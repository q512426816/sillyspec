/**
 * fs-atomic.js — 原子文件写 + Windows 友好的 rename 重试
 *
 * 用于 .runtime/*.json、pointer、guard.json 等「会被其他进程 / hook 读取」的配置文件。
 * 保证读者要么看到旧完整内容、要么看到新完整内容，不会读到半截 JSON。
 *
 * 注意：DB 持久化由 node:sqlite 引擎承担（提交即落盘 sillyspec.db + WAL 侧车），
 * 不经此处的 writeAtomicSync；sillyspec.db 不走原子写改名。
 */
import { renameSync, unlinkSync, openSync, writeSync, fsyncSync, closeSync, statSync, mkdirSync, readFileSync } from 'fs';
import { randomBytes } from 'node:crypto';
import { dirname, basename, join } from 'path';

// Windows 上杀毒 / 索引 / IDE 占用文件时，rename 偶发这些错误，短退避重试即可
const RENAME_RETRY_CODES = ['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY'];

/** 同步退避：优先 Atomics.wait，不可用时退化忙等（仅在 rename 冲突的极端情况触发）。 */
function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) { /* busy wait */ }
  }
}

/**
 * rename 带退避重试，覆盖 Windows 偶发的 EPERM/EBUSY/EACCES/ENOTEMPTY。
 * 目录 rename 同样适用（归档移动目录时可复用）。
 * @param {string} from
 * @param {string} to
 * @param {number} [retries=5]
 */
export function renameSyncRetry(from, to, retries = 5) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (err) {
      lastErr = err;
      const code = err && err.code;
      // 非可重试错误码立即抛出，不浪费时间
      if (!code || !RENAME_RETRY_CODES.includes(code)) throw err;
      if (attempt < retries) sleepSync(15 * (attempt + 1));
    }
  }
  throw lastErr;
}

/**
 * 原子写文本文件：同目录 tmp 写入 → fsync → rename 覆盖目标（带 Windows 退避重试）。
 * - tmp 名含 pid，避免多进程并发写同一目标时 tmp 名碰撞（如多会话写 local.yaml）。
 * - 写入后 fsync（fd 级）：rename 只保证「读者见旧版或新版」的并发原子性，不保证崩溃持久性——
 *   tmp 数据滞留页缓存时 rename 的元数据先落盘，断电/蓝屏后目标可能是 0 字节或半截 JSON
 *   （本函数契约对象恰是 local.yaml（含明文 token）/pointer/guard.json 这类跨进程凭据文件）。
 * - 新 tmp 按目标现有 mode 创建：POSIX 下 local.yaml(0600) 重写不再有 0644 窗口
 *   （Windows 上 chmod 近似 no-op，不受影响）。
 * - rename 失败时清理 tmp，避免留下孤儿 .tmp 文件。
 * - Node 的 rename 在 Windows 上用 MoveFileEx(REPLACE_EXISTING)，可覆盖已存在目标；
 *   EPERM 仅在文件被其他进程锁定时出现，由 renameSyncRetry 退避重试。
 * @param {string} filePath - 目标文件绝对路径
 * @param {string} content - 文件内容
 */
export function writeAtomicSync(filePath, content) {
  const dir = dirname(filePath);
  // 父目录保位（坑 thin-flow-adopt-edge-cases 坑2，2026-09-25 实证）：adopt 收编补件等
  // 「目录刚建、.runtime 尚不存在」的写点直接 ENOENT——原子写的契约是「写出完整文件」，
  // 缺父目录按 mkdir -p 语义创建（已存在零成本）；权限类失败仍如实抛错。
  try { mkdirSync(dir, { recursive: true }); } catch { /* 创建失败留给 openSync 抛真实原因 */ }
  // pid + 随机段双因子：Windows PID 重用激进，两进程可能撞同 pid，tmp 名碰撞 rename 互相覆盖。
  // crypto 随机源（Math.random 可预测，tmp 名被预猜中有 symlink 预放置理论面）
  const rnd = randomBytes(6).toString('hex');
  const tmpPath = join(dir, `.${basename(filePath)}.${process.pid}.${rnd}.tmp`);
  let mode = 0o644;
  try { mode = statSync(filePath).mode & 0o777; } catch { /* 目标不存在 → 默认 */ }
  const fd = openSync(tmpPath, 'w', mode);
  try {
    const buf = Buffer.from(content, 'utf8');
    let offset = 0;
    while (offset < buf.length) {
      offset += writeSync(fd, buf, offset);
    }
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  try {
    renameSyncRetry(tmpPath, filePath);
  } catch (err) {
    try { unlinkSync(tmpPath); } catch { /* tmp 可能已被 rename 走，忽略 */ }
    throw err;
  }
}

/**
 * 同步文件锁（2026-11-30-knowledge-write-atomic）：O_EXCL 建锁 + 有限重试 + 陈旧接管，
 * fn 执行后按归属释放。供 sync 的读-改-写临界区（knowledge 域文件）使用；异步场景仍用
 * withFileLock（quicklog.js）。锁不可用/超时一律 fail-open 直接执行——锁是增强不是正确性依赖。
 * @param {string} lockPath
 * @param {() => any} fn
 * @param {{timeoutMs?: number, retryMs?: number, staleMs?: number}} [opts]
 */
export function withSyncFileLock(lockPath, fn, { timeoutMs = 5000, retryMs = 25, staleMs = 60_000 } = {}) {
  try { mkdirSync(dirname(lockPath), { recursive: true }); } catch { /* fail-open */ }
  const token = `${process.pid}:${randomBytes(6).toString('hex')}`;
  const deadline = Date.now() + timeoutMs;
  let acquired = false;
  for (;;) {
    try {
      const fd = openSync(lockPath, 'wx');
      try { writeSync(fd, token); } finally { closeSync(fd); }
      acquired = true;
      break;
    } catch (e) {
      if (e && e.code !== 'EEXIST') return fn(); // 锁不可建（权限等）→ fail-open
      try {
        const st = statSync(lockPath);
        if (Date.now() - st.mtimeMs > staleMs) { try { unlinkSync(lockPath); } catch { /* 竞态 */ } continue; }
      } catch { continue; } // 锁刚被释放 → 立即重试
      if (Date.now() >= deadline) return fn(); // 超时 fail-open（不阻塞主流程）
      sleepSync(retryMs);
    }
  }
  try {
    return fn();
  } finally {
    if (acquired) {
      try { if (readFileSync(lockPath, 'utf8').trim() === token) unlinkSync(lockPath); } catch { /* 已被接管 */ }
    }
  }
}
