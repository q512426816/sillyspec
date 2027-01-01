/**
 * SillySpec SyncManager — SillyHub 平台同步模块
 *
 * 独立于 ProgressManager，由 run.js 和 index.js 调用。
 * Best effort：所有网络失败 console.warn，不抛错，不阻塞主流程。
 *
 * 配置来源：.sillyspec/local.yaml 中的 platform 段
 * HTTP 请求：Node.js 原生 fetch（Node 22+）
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, unlinkSync, chmodSync, rmSync, statSync } from 'fs';
import { createHash } from 'crypto';
import { writeAtomicSync } from './fs-atomic.js';
import { runtimeStatePath } from './runtime-paths.js';
import { join, dirname, basename, isAbsolute, relative, resolve as pathResolve } from 'path';
import { homedir } from 'os';
import { resolvePlatformSpecDir } from './progress.js';
import { safeGit } from './git-helper.js';
import { shouldKeepLocal, readBaseHashes, KEEP_REASON_LABEL } from './spec-sync-guard.js';
import { openDatabase } from './db-engine.js';
import { PLATFORM_MANAGED_FILENAME, QUICK_SID_RE } from './run/shared.js';
import { syncSpecTree } from './spec-sync.js';
import { loadConfirmedBaseline, saveConfirmedBaseline } from './spec-sync-client.js';
import { lookupDeletedLedger, appendDeletedLedger } from './deleted-ledger.js';
import { bindSyncNoiseFromCwd, syncConnectionWarn, isConnectionClassStatus, noteSyncSuccess, syncChangeDeletedLog, syncChangeDeletedWarn, noteChangeDeletedResolved, syncSelfHealWarn } from './sync-noise.js';

// sync 是 best-effort（网络失败只 warn）：平台指针失效时不抛，跳过平台、回退本地。
function safePlatformSpecDir(cwd) {
  try {
    return resolvePlatformSpecDir(cwd);
  } catch (e) {
    console.warn(`[sync] 平台指针不可用，跳过平台同步：${String(e.message).split('\n')[0]}`);
    return undefined;
  }
}

const LOCAL_YAML = '.sillyspec/local.yaml';
const REQUEST_TIMEOUT_MS = 10_000;
// X2 spec bundle 整树下载（tar 流式响应体，审计 B2）：大树/慢网远超常规 JSON 轮询口径，
// 独立大超时（daemon 同端点 30s；CLI 面向交互式大仓更宽）。
const PULL_BUNDLE_TIMEOUT_MS = 120_000;

// 未连接平台是本地独立用户的合法默认状态。sync / checkApproval 由 run 流程在后台 best-effort
// 触发（每步完成、execute 阶段启动）；syncDocuments 仅由手动 `sillyspec platform sync-docs`
// 命令触发（index.js sync-docs 分支），run 流程不自动推文档。未连接时默认静默跳过——不每步
// 催连平台制造噪音（本地用户根本不需要平台）。需要排查同步行为时设 SILLYSPEC_DEBUG_SYNC=1。
function debugLog(msg) {
  if (process.env.SILLYSPEC_DEBUG_SYNC) console.warn(msg)
}

/** 四件套文档文件名 */
const DOCUMENT_FILES = ['proposal.md', 'design.md', 'requirements.md', 'tasks.md'];

// ── YAML 辅助 ──

/**
 * 简易 YAML 读取（解析为扁平 obj），供 _getPlatform / status 只读用。
 * 与 worktree-guard.js 的 parseSimpleYaml 保持一致的轻量风格。
 *
 * 写入侧（connect/disconnect）**不再**走 parse→modify→write 有损往返——
 * readLocalYaml/parseSimpleYaml 丢注释（:85 跳 # 行）、丢数组/深嵌套（只认一层 key:value），
 * round-trip 会清空用户手填的注释与其他段。改为 readLocalYamlRaw + replaceTopLevelSection
 * 文本级定向替换 platform 段，原文件注释/空行/其他段/数组/深嵌套/CRLF 字节级保留。
 */
function readLocalYaml(cwd) {
  const p = join(cwd, LOCAL_YAML);
  if (!existsSync(p)) return {};
  try {
    return parseSimpleYaml(readFileSync(p, 'utf8'));
  } catch {
    return {};
  }
}

/**
 * 平台凭据解析（含向上回退链，2026-09-24 fr-test-readside 平台断流实证修复）：
 * env（SILLYHUB_PLATFORM_URL/TOKEN）最高优先 → cwd 的 local.yaml platform 段 →
 * 向上最多 7 级父目录逐层找 <dir>/.sillyspec/local.yaml 的 platform 段。
 * 治「平台根 worktree 内跑命令」：worktree 的 local.yaml 是 gitignored 凭据不随
 * checkout 跟进 → 无 platform 段 → 判未连接 → triggerSync 静默 no-op（verify/archive
 * 瘦会话 cwd 在平台 worktree 时同步全程断流，bg 日志 13:29 后零同步轮实证）。
 * 向上回退天然覆盖「worktree → 宿主仓」布局（宿主仓 local.yaml 持有连接凭据）。
 * @returns {{url:string, token:string}|null}
 */
export function readPlatformConfig(cwd, opts = {}) {
  if (process.env.SILLYHUB_PLATFORM_URL && process.env.SILLYHUB_PLATFORM_TOKEN) {
    return { url: process.env.SILLYHUB_PLATFORM_URL, token: process.env.SILLYHUB_PLATFORM_TOKEN };
  }
  const maxDepth = Number.isInteger(opts.maxDepth) ? opts.maxDepth : 7; // opts.maxDepth 供单测隔离
  const fromDir = (d) => { const p = readLocalYaml(d).platform; return p && p.url && p.token ? p : null };
  const dir = pathResolve(cwd || process.cwd());
  // ① 定 git 顶层（worktree 的 .git 是文件，也算顶层标记）：无 git 的目录链只看本层
  //    ——回退链只在仓内有界，禁爬出仓外（家目录/祖先仓的凭据不该被任意子目录继承；
  //    坑 check-approval-status 回归：tmpdir fixture 判「未连接」曾被无界回退翻真）。
  let top = null;
  let cur = dir;
  for (let i = 0; i < maxDepth; i++) {
    if (existsSync(join(cur, '.git'))) { top = cur; break; }
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  if (!top) return fromDir(dir);
  // ② 仓内 cwd→顶层逐层查
  cur = dir;
  for (;;) {
    const hit = fromDir(cur);
    if (hit) return hit;
    if (cur === top) break;
    cur = dirname(cur);
  }
  // ③ worktree（顶层 .git 是文件）→ 宿主仓根（gitdir: <host>/.git/worktrees/<name>，
  //    从 dirname(gitdir) 再上溯两次到 <host>）
  try {
    const dotGit = join(top, '.git');
    if (statSync(dotGit).isFile()) {
      const m = readFileSync(dotGit, 'utf8').match(/^gitdir:\s*(.+)$/m);
      if (m) {
        let host = pathResolve(dirname(m[1].trim()));
        for (let k = 0; k < 2; k++) host = dirname(host);
        const hostHit = fromDir(host);
        if (hostHit) return hostHit;
      }
    }
  } catch { /* gitdir 指针损坏 → 按无宿主处理 */ }
  return null;
}

/** 读 local.yaml 原始文本（保留注释/换行/结构），不存在返回 ''。供 connect/disconnect 文本级改写。 */
function readLocalYamlRaw(cwd) {
  const p = join(cwd, LOCAL_YAML);
  if (!existsSync(p)) return '';
  try {
    return readFileSync(p, 'utf8');
  } catch {
    return '';
  }
}

/**
 * 定位顶层 YAML 段（如 platform:/mcp:）的行范围 [start, end)。
 * 段 = key 行（行首非空白 + 以 'name:' 开头）+ 后续连续缩进行（以空格/tab 开头）。
 * 遇空行/注释/下一个顶层 key 即段结束——这些行不属于本段，保留不动。
 * split('\n')/join('\n') 操作：CRLF 下 '\r' 留在行尾，重组原样还原（Windows 兼容，CLAUDE.md #13）。
 * @param {string} text
 * @param {string} name - 段名（不含冒号，如 'platform'）
 * @returns {{start: number, end: number} | null} 不存在返回 null
 */
function findTopLevelSectionRange(text, name) {
  const lines = text.split('\n');
  const prefix = `${name}:`;
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // 顶层 key 行：行首非空白（排除缩进子段）+ 以 'name:' 开头
    if (/^\S/.test(line) && line.startsWith(prefix)) {
      start = i;
      break;
    }
  }
  if (start === -1) return null;
  let end = start + 1;
  while (end < lines.length && /^[ \t]/.test(lines[end])) {
    end++;
  }
  return { start, end };
}

/**
 * 文本级定向替换/删除/追加一个顶层 YAML 段，保留文件其余所有字节
 * （注释/空行/其他段/数组/深嵌套/CRLF 全保留）。
 * @param {string} text - 原始文件文本
 * @param {string} name - 段名（不含冒号）
 * @param {string|null} body - 段体（不含 key 行）；null=删除该段；string=替换或追加
 * @returns {string} 新文本
 */
function replaceTopLevelSection(text, name, body) {
  const lines = text.split('\n');
  const range = findTopLevelSectionRange(text, name);
  if (range) {
    const before = lines.slice(0, range.start);
    const after = lines.slice(range.end);
    if (body === null) {
      return [...before, ...after].join('\n');
    }
    const sectionLines = [`${name}:`, ...body.split('\n')];
    return [...before, ...sectionLines, ...after].join('\n');
  }
  // 段不存在
  if (body === null) return text; // 删不存在的段，原样返回
  // 追加：去尾换行后加空行分隔 + 新段；空文件直接起段
  const stripped = text.replace(/(\r?\n)+$/, '');
  if (stripped === '') {
    return `${name}:\n${body}\n`;
  }
  return `${stripped}\n\n${name}:\n${body}\n`;
}

/** 文本级写 local.yaml（保留传入 text 的注释/结构）；确保 .sillyspec 目录存在。
 *  原子写（fs-atomic 契约：local.yaml 被 hook/probe 等其他进程并发读，裸 writeFileSync 的
 *  写入窗口可读到半截文件 → mcp 段解析失败回退 env → 误判 no-config 降级）。 */
function writeLocalYamlRaw(cwd, text) {
  const dir = join(cwd, '.sillyspec');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const yamlPath = join(cwd, LOCAL_YAML);
  writeAtomicSync(yamlPath, text, 'utf8');
  // 体检 SEC-04：local.yaml 含明文 token，收紧为仅属主可读写。POSIX chmod 0600 生效；
  // Windows 上 Node chmod 只映射只读位（近似 no-op），属可接受 best-effort
  try { chmodSync(yamlPath, 0o600); } catch { /* chmod 失败不阻断连接流程 */ }
}

function parseSimpleYaml(content) {
  // 剥 YAML 双/单引号包裹（connect 写侧 yamlStr 加引号防 # : 注入，读侧对称剥；无引号值零影响）
  const unquote = (v) => {
    if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) {
      return v.slice(1, -1);
    }
    return v;
  };
  const result = {};
  let currentSection = null;
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    // 用原始 line（非 trimmed）判断缩进：trimmed 已去前导空格，startsWith(' ') 恒 false
    // 会导致缩进子段（如 platform 下 url/token）被误判为 root 行、section 恒为空 {}
    if (!line.startsWith(' ')) {
      const m = trimmed.match(/^(\S+)\s*:\s*(.*)$/);
      if (m) {
        const key = m[1];
        const val = unquote(m[2].trim());
        if (val) {
          result[key] = val;
          currentSection = null;
        } else {
          result[key] = {};
          currentSection = key;
        }
      }
    } else if (currentSection) {
      const m = trimmed.match(/^(\S+)\s*:\s*(.*)$/);
      if (m && result[currentSection] && typeof result[currentSection] === 'object') {
        result[currentSection][m[1]] = unquote(m[2].trim());
      }
    }
  }
  return result;
}

/**
 * 解析推送者身份（user）：区分多用户，供 push 时 X-SillySpec-User 标识（design D-004）。
 * 优先级：显式参数 > git user.name（与 quicklog / prompt <git-user> 同口径）> process.env.USER
 * （Unix）/ USERNAME（Windows）。Best effort：全失败返回 null，调用方据此决定是否写 user 字段
 * （缺字段等价于「未知推送者」，平台侧自行兜底，不报错）。
 */
function resolvePlatformUser(cwd, explicitUser) {
  if (typeof explicitUser === 'string' && explicitUser.trim()) {
    return explicitUser.trim();
  }
  // 回退 1：git user.name（safeGit 失败返回 null，不抛）
  const gitUser = safeGit(cwd, ['config', 'user.name']).value;
  if (gitUser) return gitUser;
  // 回退 2：环境变量（USER=Unix / USERNAME=Windows；跨平台兼容 CLAUDE.md #13）
  return process.env.USER || process.env.USERNAME || null;
}

// ── HTTP 辅助 ──

// HUB-09：单请求超时与外部 signal 合并——自动同步熔断（run/shared.js trigger* 的 race）
// 触发 abort 时在飞 fetch 被真实取消，而不是熔断后任由请求自行完成（平台可能已接受，
// 客户端却当作超时放弃；spec 树推送无 base_ts 自愈兜底）。AbortSignal.any 需 Node ≥20.3。
// timeoutMs 可选：pullSpecBundle 整树下载走 PULL_BUNDLE_TIMEOUT_MS 大口径（审计 B2），
// 其余调用缺省 REQUEST_TIMEOUT_MS。
function combineSignals(external, timeoutMs = REQUEST_TIMEOUT_MS) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return external ? AbortSignal.any([timeoutSignal, external]) : timeoutSignal;
}

/**
 * 非 2xx 回显折叠（坑 probe-noise-and-commit-suggest-quality 坑C，2026-10-15 消费仓实证：
 * 409 冲突响应体含整段 platform_progress 大对象，text.slice(0,200) 密排回显挂在每条 CLI 命令
 * 尾部刷屏）。结构化冲突体折叠为一行摘要（conflict 标识 + 关键时间戳/变更字段，不回显大
 * 对象）；其他 JSON 体打键名摘要；非 JSON/解析失败退回截断原文（既有形态零回归）。
 */
export function formatSyncHttpErrorLine(method, url, status, text) {
  const raw = String(text || '');
  let body = null;
  try { body = JSON.parse(raw); } catch { body = null; }
  const m = method || 'GET';
  if (body && typeof body === 'object') {
    if (body.conflict === true) {
      const parts = ['conflict'];
      if (body.change) parts.push(`change=${body.change}`);
      if (typeof body.last_pushed_at === 'string') parts.push(`last_pushed_at=${body.last_pushed_at}`);
      if (body.base_ts !== undefined) parts.push(`base_ts=${body.base_ts}`);
      if (body.reason) parts.push(`reason=${String(body.reason).slice(0, 80)}`);
      return `[sync] ${m} ${url} → ${status} ${parts.join(' ')}（冲突响应体已折叠为一行）`;
    }
    const keys = Object.keys(body).slice(0, 6).join(',');
    return `[sync] ${m} ${url} → ${status} ${keys ? `json(${keys})` : '(空响应体)'}`;
  }
  return `[sync] ${m} ${url} → ${status} ${raw.slice(0, 200)}`;
}

async function fetchJson(url, options = {}) {
  const signal = combineSignals(options.signal);
  // noMute 是本模块的闸门开关不是 fetch 参数，先剥掉再透传
  const { noMute, ...init } = options;
  try {
    const res = await fetch(url, { ...init, signal });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const line = formatSyncHttpErrorLine(options.method, url, res.status, text);
      // 连接类失败（404=端点未就绪 / 5xx）走跨进程噪音闸：平台未就绪期每条命令的自动
      // 同步都撞同一批失败，重复刷屏淹没门禁输出（见 sync-noise.js 模块头）。409 冲突与
      // 其余 4xx 业务态每轮都该看见，不走闸。用户显式命令（connect health ping）传 noMute。
      if (!noMute && isConnectionClassStatus(res.status)) syncConnectionWarn(line);
      else console.warn(line);
      return null;
    }
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      return res.json();
    }
    return null;
  } catch (err) {
    const line = err.name === 'AbortError' || err.name === 'TimeoutError'
      ? `[sync] ${url} 请求超时/中断 (${REQUEST_TIMEOUT_MS}ms 上限或外部熔断)`
      : `[sync] ${url} 请求失败: ${err.message}`;
    if (!noMute) syncConnectionWarn(line);
    else console.warn(line);
    return null;
  }
}

/**
 * 带状态码的 fetch：不吞非 2xx（fetchJson 在 !res.ok 时返回 null 丢状态，无法区分 409 冲突）。
 * 返回 { ok, status, body }：body 尽力 JSON.parse（平台冲突响应带 progress JSON，读回给调用方）。
 * 仅 sync() 的 progress POST 使用（识别 base_ts 乐观锁冲突，D-015 / task-09）；其余调用仍走 fetchJson。
 */
async function fetchJsonWithStatus(url, options = {}) {
  const signal = combineSignals(options.signal);
  const { noMute, ...init } = options;
  try {
    const res = await fetch(url, { ...init, signal });
    const text = await res.text().catch(() => '');
    let body = null;
    if (text) {
      try { body = JSON.parse(text); } catch { body = null; }
    }
    if (!res.ok) {
      const line = formatSyncHttpErrorLine(options.method, url, res.status, text);
      if (!noMute && isConnectionClassStatus(res.status)) syncConnectionWarn(line);
      else console.warn(line);
    }
    return { ok: res.ok, status: res.status, body };
  } catch (err) {
    const line = err.name === 'AbortError' || err.name === 'TimeoutError'
      ? `[sync] ${url} 请求超时/中断 (${REQUEST_TIMEOUT_MS}ms 上限或外部熔断)`
      : `[sync] ${url} 请求失败: ${err.message}`;
    if (!noMute) syncConnectionWarn(line);
    else console.warn(line);
    return { ok: false, status: 0, body: null };
  }
}

// ── X2 spec bundle tar 解析（task-14 / design §7.1）──

// 平台 build_bundle（spec_workspace/service.py，Python tarfile mode "w"）输出未压缩 tar，
// Python 3.8+ 默认 PAX 格式：路径 ≤100 字符是纯 ustar 头，超限走 typeflag 'x' 的 PAX
// 扩展头（path 记录）+ 截断名条目；GNU tar 长名走 'L'。仓内无三方 tar 库（package.json
// deps 无 tar/zlib 需求），按 512 字节头极简自实现——tar-slip 双重校验照搬 daemon
// extractTar（sillyhub-daemon/src/spec-sync.ts:982）同款范式，两仓行为对齐。

/** tar 头字符串字段读：截到首个 NUL，去首尾空白。 */
function _readTarString(buf) {
  const end = buf.indexOf(0);
  const s = (end === -1 ? buf : buf.subarray(0, end)).toString('utf8');
  return s.replace(/\0/g, '').trim();
}

/** tar 头 size 字段（12 字节八进制）→ 字节数。 */
function _readTarSize(field) {
  const s = _readTarString(field);
  if (!s) return 0;
  return parseInt(s, 8) || 0;
}

/**
 * PAX 扩展头 data 解析为 {key: value}：记录形态 "<len> <key>=<value>\n" 重复，
 * len 十进制**字节数**且含自身位数、空格与尾部 \n。
 * 必须在 Buffer 上按字节偏移推进/切片：value 含非 ASCII（中文文件名）时 len（字节）
 * > JS 字符串长度（UTF-16 码元），按码元校验会首记录即 break、path 丢失 → 文件落
 * 实体头 name 的 ascii/replace 混淆路径并互相覆盖（与 daemon spec-sync.ts 同款修复）。
 */
function _parsePaxRecords(data) {
  const out = {};
  let pos = 0;
  while (pos < data.length) {
    const sp = data.indexOf(0x20, pos);
    if (sp === -1) break;
    const len = parseInt(data.toString('utf8', pos, sp), 10);
    if (!Number.isInteger(len) || len <= 0 || pos + len > data.length) break;
    const record = data.toString('utf8', sp + 1, pos + len - 1); // 尾部 \n 不属于 value
    const eq = record.indexOf('=');
    if (eq > 0) out[record.slice(0, eq)] = record.slice(eq + 1);
    pos += len;
  }
  return out;
}

/**
 * tar-slip 双重校验（daemon extractTar 同款）：显式穿越模式 + join 后 relative 复核。
 * 通过返回安全相对路径的原样 name；命中穿越抛 Error（调用方转为失败 reason，不落盘）。
 */
function _assertSafeTarName(name, targetDir) {
  if (name.includes('..') || isAbsolute(name) || /^[A-Za-z]:[\\/]/.test(name)) {
    throw new Error(`tar 路径越界已拦截: ${name}`);
  }
  const fullPath = join(targetDir, name);
  const rel = relative(targetDir, fullPath);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`tar 路径逃逸目标目录已拦截: ${name} -> ${fullPath}`);
  }
}

/**
 * 解析整只未压缩 tar 为条目列表 [{ name, isDir, data }]（先全量解析校验，后落盘——
 * 恶意/损坏 tar 在任何本地删除动作之前暴露，见 pullSpecBundle 覆盖顺序）。
 * 容忍并落地 tar 顶层 PLATFORM-BUNDLE.json（task-08 快照元数据，design §7.3）；
 * symlink/fifo/dev 等非常规条目跳过（spec 树不应含，daemon 同款）。
 * @param {Buffer} tarBuf
 * @returns {Array<{name: string, isDir: boolean, data: Buffer}>}
 */
function _parseSpecTar(tarBuf) {
  const entries = [];
  let offset = 0;
  let pendingPath = null; // PAX 'x' path 记录 / GNU 'L' 长名，覆盖下一实条目的 name
  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break; // 结尾 zero block → 结束
    const typeflag = String.fromCharCode(header[156] ?? 0);
    const size = _readTarSize(header.subarray(124, 136));
    offset += 512;
    const data = tarBuf.subarray(offset, offset + size);
    offset += Math.ceil(size / 512) * 512;

    let name = _readTarString(header.subarray(0, 100));
    // POSIX ustar prefix 字段（magic 'ustar\0' + version '00' 时有效）；GNU 长名走 'L' 条目
    const magic = header.subarray(257, 263).toString('latin1');
    const version = header.subarray(263, 265).toString('latin1');
    if (magic.startsWith('ustar') && version === '00') {
      const prefix = _readTarString(header.subarray(345, 500));
      if (prefix) name = `${prefix}/${name}`;
    }
    if (pendingPath) { name = pendingPath; pendingPath = null; }

    if (typeflag === 'x' || typeflag === 'X') {
      const recs = _parsePaxRecords(data);
      if (recs.path) pendingPath = recs.path;
      continue;
    }
    if (typeflag === 'L') { // GNU LongLink（长文件名）
      pendingPath = _readTarString(data);
      continue;
    }
    if (typeflag === 'K') continue; // GNU 长链接目标：spec 树无符号链接，跳过
    if (!name) continue;

    if (typeflag === '5' || name.endsWith('/')) {
      _assertSafeTarName(name.replace(/\/+$/, ''), '.'); // 目录条目同样过穿越校验（相对假根）
      entries.push({ name, isDir: true, data: Buffer.alloc(0) });
      continue;
    }
    if (typeflag === '0' || typeflag === '\0') {
      _assertSafeTarName(name, '.');
      entries.push({ name, isDir: false, data });
      continue;
    }
    debugLog(`[sync] spec bundle tar 跳过非常规条目: ${name} (typeflag ${typeflag})`);
  }
  return entries;
}

/** 目录有内容判定（daemon dirHasContent 同语义）：不存在/读失败/空均视为无内容。 */
function _dirHasContent(dir) {
  try { return readdirSync(dir).length > 0; } catch { return false }
}

// ── SyncManager ──

export class SyncManager {
  constructor(cwd) {
    this.cwd = cwd;
    // 归档尾声静默化旗标（坑 post-archive-sync-noise）：sync() 探测到已归档时置位，
    // 链内 syncDocuments 的「变更不存在」降 debug（每次 sync 调用重置）
    this._suppressDocsMissingWarn = false;
    // 绑定连接类失败噪音闸的 marker 目录（sync-noise.js）：本实例所有 fetch 失败 warn 的
    // 跨进程静默窗口落这里。bindSyncNoiseFromCwd 零副作用（只读指针 JSON，不触发
    // resolvePlatformSpecDir 的指针守卫 warn——doctor 两路字节一致契约）。
    try {
      bindSyncNoiseFromCwd(cwd);
    } catch { /* 未绑定 = 闸门直通（多一行 warn，无正确性影响） */ }
  }

  /**
   * 连接 SillyHub 平台。
   * 保存配置到 .sillyspec/local.yaml，发送 ping 验证连接。
   * @param {string} url - 平台地址
   * @param {string} token - 认证 token
   * @param {string} [user] - 推送者身份（可空，回退 git user.name / env，见 resolvePlatformUser）
   */
  async connect(url, token, user) {
    if (!token) {
      // 体检 HUB-02：falsy token 不允许 connect——health ping 无鉴权会"连接成功"，
      // 但 local.yaml 会落盘字符串 "undefined"，后续所有同步持续 401
      console.error('[sync] 缺少 token，拒绝连接（请在平台获取 token 后带 --token 重试）');
      return false;
    }
    // 验证连接
    const normalizedUrl = url.replace(/\/+$/, '');
    // 体检 SEC-04：非 https 且非本机回环时 Bearer token 明文上线——MCP client 侧
    // （sillyhub-mcp/client.js 构造器）早有同款 warn，sync 侧此前完全静默
    if (!/^https:\/\//i.test(normalizedUrl) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(normalizedUrl)) {
      console.warn(`[sync] platform.url 非 https（${normalizedUrl.slice(0, 60)}），同步 token 将明文传输——请确认为受控内网环境`);
    }
    const healthUrl = `${normalizedUrl}/api/health`;
    // noMute：connect 是用户显式命令，health ping 的失败细节不走静默闸（用户正在诊断连接）
    const result = await fetchJson(healthUrl, { noMute: true });
    if (result === null) {
      console.warn(`[sync] 平台连接验证失败: ${url}`);
      return;
    }
    console.log(`[sync] 平台连接成功: ${url}`);

    // 换发 workspace-scoped 同步 token（task-09 / D-005@v1）：用传入 user 级 token
    // （shk_live_ / JWT）作 Bearer + 本地 root_path（connect 的 cwd，与平台
    // Workspace.root_path 绑定值等值匹配）调 resolve-by-root-path。成功取 shpsync_
    // 覆盖 token 写入 platform 段；404（root_path 未绑）/403（无 WORKSPACE_WRITE）/断网
    // 均降级沿用原 token 继续（best-effort 不阻断 connect）。
    let effectiveToken = token;
    const resolveUrl = `${normalizedUrl}/api/workspaces/resolve-by-root-path`;
    const resolved = await fetchJson(resolveUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ root_path: this.cwd }),
    });
    if (resolved && resolved.token && resolved.token.startsWith('shpsync_')) {
      effectiveToken = resolved.token;
      console.log(
        `[sync] 已换发 workspace-scoped 同步 token (workspace: ${resolved.workspace_id})`
      );
    } else {
      console.warn(
        '[sync] 换发 workspace-scoped token 失败（404/403/断网），沿用原 token 继续'
      );
    }

    // mcp 段成对签发（2026-09-10 平台侧 P0-2 修复的消费侧落地，交付遗留②）：mcp-tokens
    // 签发 API 的 201 响应带 gateway_url，与 token 成对——「url 指哪、token 就在哪生效」，
    // 消 spike 实证的凭据三头分裂（mcp.url 指远端而 token 属本地部署 / 旧 token 缺 read
    // scope 致 get_daemon_status 等全挂）。scope 定 read+dispatch（P2 审查通道：get_daemon_
    // status/get_worker_result 需 read，dispatch_worker 需 dispatch；converge 按 D-004 不申请）。
    // 失败（旧 backend 无端点 / 403 / 断网）→ 降级旧行为（下方 §7.4 分支），不阻断 connect。
    let mcpIssued = null;
    if (resolved && resolved.workspace_id) {
      const issueUrl = `${normalizedUrl}/api/workspaces/${resolved.workspace_id}/mcp-tokens`;
      const issued = await fetchJson(issueUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'sillyspec-cli', scope: ['read', 'dispatch'] }),
      });
      if (issued && typeof issued.token === 'string' && issued.token.startsWith('shmcp_')) {
        mcpIssued = issued;
        console.log(`[sync] MCP token 成对签发成功 (gateway: ${issued.gateway_url || normalizedUrl})`);
      } else {
        console.warn('[sync] MCP token 签发失败（旧 backend 无端点/权限不足），mcp 段按旧口径处理');
      }
    }

    // 解析推送者身份（D-004）：显式 > git user.name > env；全失败留空不写 user 字段
    const resolvedUser = resolvePlatformUser(this.cwd, user);

    // 文本级改写 local.yaml：定向替换 platform 段，原文件注释/其他段/数组/深嵌套/CRLF 字节级保留
    // （旧 read-modify-write 经 parseSimpleYaml 丢注释+丢非扁平结构，round-trip 清空用户手填内容）。
    // YAML 值加引号：token/url 含 # : 或首尾空白时裸写会破坏段结构或注入额外键（shpsync_ token
    // 当前不含这些字符，防御性包裹零成本；parseSimpleYaml 读侧剥引号兼容）
    const yamlStr = (v) => JSON.stringify(String(v));
    // D-024@v2（final6）：拉取平台确认回执验签公钥（Ed25519 raw 32B base64）写入
    // platform.confirm_pubkey——CLI 消费 --decision-receipt 时验签用（见 confirm-evidence.js）。
    // 旧 backend 无该端点 / 失败 → 不写（不阻断 connect；无公钥时置回执消费会因 pubkey_missing 拒绝）。
    let confirmPubkey = null;
    try {
      const pkResp = await fetchJson(`${normalizedUrl}/api/platform-sync/confirm-public-key`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (pkResp && typeof pkResp.public_key === 'string' && pkResp.public_key) {
        confirmPubkey = pkResp.public_key;
      }
    } catch { /* 降级 */ }
    const platformEntries = [
      `  url: ${yamlStr(normalizedUrl)}`,
      `  token: ${yamlStr(effectiveToken)}`,
      `  last_connected: ${yamlStr(new Date().toISOString())}`,
    ];
    if (resolvedUser) {
      platformEntries.push(`  user: ${yamlStr(resolvedUser)}`);
    }
    if (confirmPubkey) {
      platformEntries.push(`  confirm_pubkey: ${yamlStr(confirmPubkey)}`);
    }
    let text = readLocalYamlRaw(this.cwd);
    text = replaceTopLevelSection(text, 'platform', platformEntries.join('\n'));
    // mcp 段写入优先级（2026-09-10 成对签发批次）：①签发成功 → 覆盖写（含手填旧段——
    // 成对值是确定性有效凭据，覆盖陈旧/错部署段是修复不是破坏，spike 实证的「旧 token
    // 永不愈合」正源于旧口径的不覆盖）；②签发失败但段缺 → §7.4 同源假设补 url + user
    // token（旧行为）；③签发失败且段在 → 手填段保留（R-09 不覆盖）。
    if (mcpIssued) {
      const gwUrl = typeof mcpIssued.gateway_url === 'string' && mcpIssued.gateway_url
        ? mcpIssued.gateway_url.replace(/\/+$/, '')
        : `${normalizedUrl}/mcp`;
      text = replaceTopLevelSection(text, 'mcp', `  url: ${yamlStr(gwUrl)}\n  token: ${yamlStr(mcpIssued.token)}`);
    } else if (findTopLevelSectionRange(text, 'mcp') === null) {
      text = replaceTopLevelSection(text, 'mcp', `  url: ${yamlStr(normalizedUrl)}\n  token: ${yamlStr(token)}`);
    }
    writeLocalYamlRaw(this.cwd, text);
  }

  /**
   * 断开平台连接（三清，D-C@v2）。
   * 1. 从 local.yaml 删除 platform 配置段；
   * 2. 删恢复指针 <cwd>/.sillyspec-platform.json；
   * 3. 删平台接管声明 <cwd>/.sillyspec-platform-managed。
   * 不删后两者则"disconnect 后恢复本地模式"不可达（指针健在时 resolvePlatformSpecDir
   * 仍解析平台 specRoot；声明健在时指针缺失会 fail-closed）。
   */
  disconnect(opts = {}) {
    const { keepPointer = false } = opts
    // 坑 platform-sync-progress-rollback-and-db-corruption 坑1③（2026-09-08 实证）：三清里的
    // 指针/声明是 daemon 内嵌 CLI 的 specDir 解析依据——指针缺席期间 daemon 心跳读仓库
    // .sillyspec（空）并把空状态推上平台，反而放大回滚。两道防线：
    //   ① keepPointer（CLI `platform disconnect --keep-pointer`）：只清 local.yaml platform
    //      段（自己 CLI 的同步断开），指针/声明保留给 daemon——回滚环恢复序列的正规化出口；
    //   ② 默认三清前检测 daemon 主目录存在 → 醒目警告（在线 daemon 会失锚）。
    const daemonHome = join(homedir(), '.sillyhub', 'daemon')
    if (!keepPointer && existsSync(daemonHome)) {
      console.warn(`⚠️ 检测到本机存在 SillyHub daemon（${daemonHome}）——三清将删除平台指针，daemon 内嵌 CLI 将失锚：`)
      console.warn(`   指针缺席期间 daemon 心跳读仓库本地 .sillyspec（可能为空）并把空状态推上平台，会放大进度回滚。`)
      console.warn(`   若只想断开自己 CLI 的同步（保留 daemon 锚点）：sillyspec platform disconnect --keep-pointer`)
    }
    const p = join(this.cwd, LOCAL_YAML);
    if (existsSync(p)) {
      const text = readFileSync(p, 'utf8');
      if (findTopLevelSectionRange(text, 'platform') !== null) {
        // 文本级删除 platform 段，保留注释/其他段/数组/深嵌套/CRLF
        const newText = replaceTopLevelSection(text, 'platform', null);
        if (newText.trim() === '') {
          // 删段后纯空白（无任何段也无注释）→ 删除整个文件；注释算内容，有注释则保留
          try { unlinkSync(p); } catch { /* best effort */ }
        } else {
          writeAtomicSync(p, newText, 'utf8');
        }
      }
    }
    if (keepPointer) {
      console.log('[sync] 已断开连接（--keep-pointer：仅清 local.yaml platform 段，指针与接管声明保留给 daemon 内嵌 CLI）');
      return;
    }
    // 三清之二/三：指针 + 接管声明（disconnect 是声明的唯一退出路径——design.md §5.4）。
    // HUB-12 有意不清 .sillyspec-platform-cleaned marker：它防的是「重新接入平台时 init
    // 重复做残留清理」——disconnect 后重连若清掉 marker，init 会对现在装着本地数据的
    // .sillyspec 再跑一次平台残留清理（误删风险）。marker 跨 disconnect 存活是保护语义。
    let cleaned = [];
    for (const f of ['.sillyspec-platform.json', PLATFORM_MANAGED_FILENAME]) {
      const fp = join(this.cwd, f);
      if (existsSync(fp)) {
        try { unlinkSync(fp); cleaned.push(f); } catch { /* best effort */ }
      }
    }
    if (cleaned.length > 0) console.log(`[sync] 已清理平台指针与接管声明: ${cleaned.join(', ')}`);
    console.log('[sync] 已断开连接');
  }

  /**
   * 增量同步变更的 progress 状态到平台。
   * 读取 ProgressManager.serializeForSync() 的六表 JSON，POST 到平台。
   * 元字段（user/base_ts/pushed_at）走 HTTP header，body 保持裸 JSON（D-015，sillyhub 老版零回归）。
   * 同步完成后更新 changes 表的 platform_last_sync 字段；409 冲突读回平台最新 JSON（task-12 完整冲突处理）。
   *
   * push 409 自竞态自愈（坑 2026-08-19-platform-sync-base-ts-silent-conflict 根治侧）：
   * 同机多进程（CLI + daemon）并发 push 时，B 进程持旧 base_ts POST 撞 A 进程刚推完的 409——
   * 但 A 的成功回填就写在本机共享 DB。409 时 fresh 重读 DB：base_ts 已 ≥ 平台 409 回执 ts
   * ⇒ 赢者是自己人 → 刷新 base_ts 重试一次即收敛，不再落冲突文件卡死人工 resolve。
   * 外来推送（他机/他用户）不可能推进本机 DB 的 base_ts → 走原冲突路径，无误放行。
   */
  async sync(changeName, opts = {}) {
    const { fromResolve = false, manual = false } = opts;
    const platform = this._getPlatform();
    if (!platform) {
      debugLog('[sync] 未连接平台（本地合法状态）；如需平台同步：sillyspec platform connect');
      return { synced: 0, errors: ['未连接平台'] };
    }

    if (!changeName) {
      console.warn('[sync] sync 需要指定变更名称 (changeName)');
      return { synced: 0, errors: ['未指定变更名称'] };
    }

    // 冲突降噪（坑 sync-conflict-banner-spam，2026-08-23 实证：push 冲突落 sync-conflict 文件后，
    // 每步完成的 triggerSync 都会再 push 再 409 再打全幅双线横幅——「已卡死不会自愈」连环刷屏，
    // 观感像致命错误。冲突文件本身就代表「待人工三选一的未决状态」，文件在 = 用户已被告知，
    // 后续自动同步单行提示即可（可见但不吓人）；resolve 后文件删除，推送自动恢复。fromResolve
    // （keep-local 自动重推）不在此列——resolve 流程刚删冲突文件，它需要真实 push 判定平台态。
    if (!fromResolve) {
      const pendingConflict = this.readConflictFile(changeName);
      if (pendingConflict) {
        // 过期自清（坑 sync-self-echo-false-conflict 附带，2026-09-14 实证 ctx-usage：base_ts 已被
        // 后续 resolve/自愈推进到 ≥ 冲突文件记录的平台 ts——冲突条件早已消散，但文件残留仍压着
        // 自动推送（「文件在即抑制」只认文件存在，永不重判）。此时清除文件继续推送是安全的：
        // base ≥ 平台 ts 意味着本地已同步到冲突点之后，重推只会更新镜像不会丢数据。判不出
        // （无平台 ts / DB 读失败）维持抑制，fail-closed。
        const stalePlatTs = pendingConflict.platform_last_pushed_at || null;
        let stale = false;
        if (stalePlatTs) {
          try {
            const { ProgressManager } = await import('./progress.js');
            const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
            const row = pm._ensureDB(this.cwd).getDb().prepare(
              'SELECT last_synced_platform_ts FROM changes WHERE name = ?'
            ).get(changeName);
            if (row && row.last_synced_platform_ts && row.last_synced_platform_ts >= stalePlatTs) stale = true;
          } catch { /* 判定失败维持抑制（fail-closed） */ }
        }
        if (stale) {
          this.clearConflictFile(changeName);
          console.warn(`⚠️ [sync] 变更 ${changeName} 的未决冲突已过期（base_ts ≥ 平台 ts=${stalePlatTs}），自动清除并恢复推送`);
        } else {
          console.warn(`⚠️ [sync] 变更 ${changeName} 存在未决平台冲突，跳过自动推送。处理：sillyspec platform resolve ${changeName} --keep-local | --take-platform | --abort`);
          // spec 树与 progress 六表是独立通道（独立端点/独立冲突文件）：progress 冲突抑制
          // 只应封锁六表上行，不应连带封锁 spec 树——否则删除 op 的唯一上行通道被冲突文件
          // 长期封锁（2026-10-16 下游实证：409 窗口内本地删除的任务卡在服务器留存，后续整树
          // 快照拉取把它们写回本地=复活，FR-01 上游成因）。补跑 best-effort：失败不改本分支
          // 既有的 conflict/suppressed 返回语义（spec 树自身有失败可见性与下轮重试）。
          let specTreeErrors = [];
          try {
            await syncSpecTree(safePlatformSpecDir(this.cwd) || join(this.cwd, '.sillyspec'), this._getPlatform(), changeName, { signal: opts.signal });
          } catch (err) {
            specTreeErrors = [`spec 树补跑失败（不影响抑制语义）: ${err.message}`];
            debugLog(`[sync] 冲突抑制期间 spec 树同步异常: ${changeName}: ${err.message}`);
          }
          return { synced: 0, errors: [`conflict pending: ${changeName}`, ...specTreeErrors], conflict: true, suppressed: true, specTreeAttempted: true };
        }
      }
    }

    // 检查变更目录是否存在（归档后目录已移走但 DB 仍有最终状态需推平台，serializeForSync 从
    // DB 读不依赖文件系统目录）。树根与 syncDocuments/spec 树同源（safePlatformSpecDir，
    // BUG-01 同族）：此前硬编码 cwd/.sillyspec/changes，平台模式（specRoot 指向外部）目录
    // 恒不存在 → 每次同步打「变更目录不存在」warn 噪音。归档终态探测（坑 post-archive-
    // sync-noise，2026-08-21 实证：归档尾声连打「目录不存在/变更不存在」warn，观感像出错）：
    // 确认已归档（changes/archive/ 有实体 或 DB status='archived'）时降为一行 info 措辞——
    // 正常时序不是告警。
    const specBase = safePlatformSpecDir(this.cwd) || join(this.cwd, '.sillyspec');
    const changeDir = join(specBase, 'changes', changeName);
    let archivedQuietly = false;
    if (!existsSync(changeDir)) {
      // change-delete（2026-08-30）：DB status='deleted' 的行目录已随删除移除，属正常时序，
      // 单行 info 提示后继续推删除终态/墓碑（不落入「目录不存在」warn）
      if (this._changeDbStatus(changeName) === 'deleted') {
        // 变更级回执噪音闸（sync-noise.js change_deleted 闸）：status=deleted 是终态，此后每步
        // 自动同步都会走到这里打同一行——首报后跨进程窗口内静默；手动 platform sync 旁路。
        syncChangeDeletedLog(changeName, `[sync] 变更已删除（DB status=deleted），继续推送删除终态/墓碑: ${changeName}`, { noMute: manual });
      } else {
        archivedQuietly = existsSync(join(specBase, 'changes', 'archive', changeName))
          || this._changeDbStatus(changeName) === 'archived';
        if (archivedQuietly) {
          console.log(`[sync] 变更已归档（目录在 archive/），继续从 DB 推送最终状态: ${changeName}`);
        } else {
          console.warn(`[sync] 变更目录不存在（可能是已归档，继续从 DB 同步最终状态）: ${changeName}`);
        }
      }
    }
    // 透传给本次 sync 链内的 syncDocuments（best-effort 四件套直推：归档后目录已移走，
    // 其「变更不存在」warn 属正常时序，静默化）
    this._suppressDocsMissingWarn = archivedQuietly;

    // X1 墓碑（design §5.5，变更 2026-08-29-change-delete-closure-and-spec-pull task-13）：
    // 触发判据见循环内 tombstoneDue（DB status='archived'|'deleted'）。
    // 常规终态推送保持原语义（archived/active 原值照推，platform-sync-archive-final-state 钉死），
    // 墓碑作为推送链成功后的追加 POST（见 _pushTombstone；终态透传，archived 链不伪装 deleted——
    // 2026-09-23 archive-tombstone 坑修复）。

    const MAX_PUSH_ATTEMPTS = 2;
    for (let attempt = 1; attempt <= MAX_PUSH_ATTEMPTS; attempt++) {
      // 读取 progress 数据（serializeForSync 六表裸 JSON，task-02 / D-005@v2，替代 read() 聚合视图）。
      // 每次 attempt 重新 serialize：自愈重试时本地 DB 可能已被并发进程推进，base_ts/内容都要刷新
      let progressData;
      try {
        const { ProgressManager } = await import('./progress.js');
        const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
        progressData = pm.serializeForSync(this.cwd, changeName);
      } catch (err) {
        console.warn(`[sync] 读取 progress 失败 (${changeName}): ${err.message}`);
        return { synced: 0, errors: [`读取 progress 失败: ${err.message}`] };
      }
      if (progressData === null) {
        // 删除台账兜底（2026-10-13-sync-ledger-tombstone，事故 2026-10-13-new-change-e5a27813）：
        // DB 行被外部物理清除（rm + 裸 SQL）后 serializeForSync 恒 null、X1 墓碑链失源，
        // 平台行永挂 active。台账里「存在过且已达终态」时合成最小载荷补推墓碑，让平台
        // _apply_cli_tombstone 收敛 location。台账无此名（从未存在，如 --change 打错字）
        // 不发——误发会把平台同名真变更软删。quick 会话豁免（与 tombstoneDue 同口径）。
        if (!QUICK_SID_RE.test(changeName)) {
          const ledgerSpecDir = safePlatformSpecDir(this.cwd) || join(this.cwd, '.sillyspec');
          const ledger = lookupDeletedLedger(ledgerSpecDir, changeName);
          if (ledger && (ledger.status === 'deleted' || ledger.status === 'archived')) {
            const pushed = await this._pushLedgerTombstone(changeName, ledger, { signal: opts.signal });
            return { synced: 0, errors: [], ledgerTombstone: pushed ? 'pushed' : 'best-effort-failed' };
          }
          // 归档目录兜底（2026-12-10-archive-dir-tombstone-fallback）：台账未命中时，归档目录
          // 在场即「已归档」的本地事实——推断 archived 终态补推并补写台账（下次直接命中台账
          // 分支，不重复推断）。目录不在则维持原错误：从未存在/打错字的变更不被误发墓碑
          // （与台账分支同护栏）。平台评审流程产生、未走本机 unregisterChange 的变更由此覆盖。
          const archivedDir = join(specBase, 'changes', 'archive', changeName);
          if (existsSync(archivedDir)) {
            let at;
            try {
              const st = statSync(archivedDir);
              const bt = st.birthtime && st.birthtime.getTime() > 0 ? st.birthtime : st.mtime;
              at = bt.toISOString();
            } catch { at = new Date().toISOString(); }
            appendDeletedLedger(ledgerSpecDir, changeName, 'archived', at);
            console.log(`[sync] 台账无记录但归档目录在场，按目录推断 archived 终态补推: ${changeName}`);
            const pushed = await this._pushLedgerTombstone(changeName, { name: changeName, status: 'archived', at }, { signal: opts.signal });
            return { synced: 0, errors: [], ledgerTombstone: pushed ? 'pushed' : 'best-effort-failed', inferredFromArchiveDir: true };
          }
        }
        console.warn(`[sync] 变更无进度数据 (无活跃进度): ${changeName}`);
        return { synced: 0, errors: [`变更无进度数据: ${changeName}`] };
      }

      // X1 墓碑判定（design §5.5 / task-13；审计 B1 收窄）：仅 DB status='archived'
      // （unregisterChange 链——归档收尾/自愈/quick 收尾均置该值）或 status='deleted'
      // （change-delete 命令，2026-08-30——载荷本身携带 deleted，平台 _apply_cli_tombstone
      // 见该值即置 location='deleted'；追加墓碑 POST 幂等兜底）触发，常规推送成功后追加
      // 一次终态墓碑（终态透传：archived 链发 status='archived'、deleted 链发 'deleted'——
      // 2026-09-23 前一律写死 'deleted' 致归档链被平台当删除软删，archive-tombstone 坑修复；
      // 平台 task-04 写路径对 'deleted' 置 location='deleted' 收敛镜像，对 'archived' 新平台
      // 置 location='archive'、旧平台读时投影零动作）。
      // 不再把「实体目录双失」当裸删发墓碑：platform pull（进度同步）只写 DB 不建目录 →
      // DB active + 目录双失是合法态，误发墓碑会让平台把活跃变更软删（全体成员生效）。
      // 真实裸删（用户手动 rm -rf 目录）由平台镜像收敛兜底（spec-sync delete ops → scoped
      // 定向删除，computeSpecOps 护栏只拦整树/changes 整删，不拦单变更 scoped 删除），
      // CLI 不发墓碑不损失收敛。quick 会话豁免：triggerSync 对 quick 已降级 syncSpecTreeOnly，
      // 直调也不给孤儿 key 造墓碑。
      const tombstoneDue = !QUICK_SID_RE.test(changeName)
        && (progressData.changes?.[0]?.status === 'archived'
          || progressData.changes?.[0]?.status === 'deleted');

      // X3 步骤开始上报（design §8.2 / task-13）：opts.stepStart 时把 current_stage 的第一个
      // 未完成步投影为 in-progress（仅载荷不写 DB；triggerStepStartSync 是唯一传该 flag 的入口）
      if (opts.stepStart) this._projectStepStart(progressData, changeName);

      // 元字段走 HTTP header（D-015 / task-09）：body 保持裸六表 JSON，sillyhub 老版忽略 header 零回归
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${platform.token}`,
      };
      const pushedAt = new Date().toISOString();
      // 推送者身份（task-08）：local.yaml platform.user 显式配置优先，缺省回退
      // resolvePlatformUser（git user.name > env USER/USERNAME，与 connect 写入侧同口径）。
      // 修 last_pusher 空：此前仅 platform.user 配置时发送，本地直跑场景 local.yaml
      // 常无 user 字段 → header 缺失 → 平台 last_pusher 恒空（2026-08-19 坑文档改进点 4）。
      const pushUser = platform.user || resolvePlatformUser(this.cwd) || null;
      if (pushUser) headers['X-SillySpec-User'] = pushUser;
      const baseTs = progressData.changes && progressData.changes[0] && progressData.changes[0].last_synced_platform_ts;
      if (baseTs) headers['X-SillySpec-Base-Ts'] = baseTs; // base_ts 乐观锁（NULL=首次同步不设，平台接受首次 push）
      headers['X-SillySpec-Pushed-At'] = pushedAt; // 平台存 last_pushed_at，作下次其他用户 push 的 base_ts 比对基准

      // POST 到平台（带状态码版本：识别 409 冲突，读回平台最新 JSON）。changeName encode 对齐 pull（:673）
      const syncUrl = `${platform.url}/api/changes/${encodeURIComponent(changeName)}/progress`;
      const res = await fetchJsonWithStatus(syncUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(progressData),
        signal: opts.signal, // HUB-09：熔断 abort 传到底层请求
      });

      // X1（task-04 契约）：409 + code='change_deleted' = 平台已删 key 拒收——不是 base_ts 冲突。
      // 不落冲突文件、不打全幅横幅：墓碑已收敛后的重复上行（归档收尾多步各推一次）、
      // 多用户下他端删除后本地仍在推进，都是可预期态，按冲突卡死人工 resolve 反而是误报。
      if (res.status === 409 && res.body && res.body.code === 'change_deleted') {
        // 预期回执分流（2026-09-10 驾驭小结第四批③，用户实锤「提示语义滞后一个动作」）：本地 DB
        // status 已是 archived/deleted（unregisterChange 链——CLI 归档/change-delete 收尾自己置的）
        // 时，本次上行本就是 CLI 主动发的墓碑，409 是平台「已删」幂等回执——本地注销早已完成，
        // 「请在平台侧确认」口吻滞后一个动作；降为 ℹ️ 单行。仅本地仍 active（他端删除）才 warn。
        const localTombstone = tombstoneDue
          || progressData?.changes?.[0]?.status === 'archived'
          || progressData?.changes?.[0]?.status === 'deleted'
        if (localTombstone) {
          syncChangeDeletedLog(changeName, `ℹ️ [sync] 平台已删除变更「${changeName}」——本地注销已由 CLI 完成，墓碑上行 409 属预期回执，无需动作`, { noMute: manual });
        } else {
          // 可行动信号（本地仍 active + 平台已删）：首报必须醒目，重复回执走变更级噪音闸
          syncChangeDeletedWarn(changeName, `⚠️ [sync] 平台已删除变更「${changeName}」，本次进度上行被拒收（change_deleted）；本地如仍需推进请在平台侧确认`, { noMute: manual });
        }
        return { synced: 0, errors: [], platformDeleted: true, reason: '平台已删除（change_deleted 拒收）' };
      }

      if (res.ok) {
        // 平台连接恢复信号（sync-noise.js）：此前静默窗口内的失败在恢复的第一笔成功时
        // 打一行提示并清 marker；之后照常「成功不打扰」。
        noteSyncSuccess();
        // 该变更推送成功 = 平台侧未删/已重建，change_deleted 回执噪音窗按变更名精清
        noteChangeDeletedResolved(changeName);
        // 更新 platform_last_sync + 推进 base_ts（ql-20260818-008：值优先平台回执 last_pushed_at，
        // 缺省用本次 pushedAt——服务器 _apply 存的就是客户端 X-SillySpec-Pushed-At 原值，回写一致。
        // 修复前该列从不写，下次 push 永不带 X-SillySpec-Base-Ts、pull 脏度检测恒 false）
        // 回填加固：共享 SQLite 并发（daemon+CLI）下 WAL 忙窗口可能偶发失败——重试一次，
        // 仍失败打醒目 warn（base_ts 停留在旧值，下次 push 会 409，届时自竞态自愈会收敛）
        let backfilled = false;
        for (let bt = 1; bt <= 2 && !backfilled; bt++) {
          try {
            const { ProgressManager } = await import('./progress.js');
            const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
            const ackTs = res.body && typeof res.body.last_pushed_at === 'string' ? res.body.last_pushed_at : pushedAt;
            pm._updatePlatformLastSync(this.cwd, changeName, ackTs);
            backfilled = true;
          } catch (err) {
            if (bt === 2) {
              console.warn(`⚠️ [sync] base_ts 回填失败（下次 push 可能 409，自愈机制会处理）: ${err.message}`);
            } else {
              await new Promise((r) => setTimeout(r, 200));
            }
          }
        }

        console.log(`[sync] 已同步变更: ${changeName}`);

        // 2026-08-16-auto-sync-from-repo：进度上行成功后顺带推四件套文档（best-effort）。
        // 根因：run 流程此前只推进度不推文档（本文件头注释），本地直跑 sillyspec 的产出
        // 文档永远不自动到平台（变更中心"进度到了文档没到"）。生产者直连，不依赖 daemon
        // 缓存链路。失败仅 debugLog——文档同步失败不得影响进度上行的返回值与流程；
        // 四件套全缺失时 syncDocuments 内部已有跳过（syncedCount===0 提前返回，不调端点）。
        try {
          await this.syncDocuments(changeName, { signal: opts.signal });
        } catch (err) {
          debugLog(`[sync] 文档同步失败（不影响进度）: ${changeName}: ${err.message}`);
        }

        // 2026-08-17-spec-file-incremental-sync：进度上行+文档直推成功后顺带推整个 spec 树
        // （plan.md、tasks/、module-impact.md 等），让变更中心文件树自动更新。
        // 无 daemon 时 CLI 短进程无本地清单缓存，以服务器清单为锚做增量 diff。
        // 树根与进度锚点同源（safePlatformSpecDir，平台模式 → specRoot）：此前硬编码
        // cwd/.sillyspec，平台模式下该目录只有 local.yaml（被 walk 排除）→ 本地树恒空
        // → 服务器清单全量 delete（BUG-01，computeSpecOps 护栏为第二道防线）。
        // treeOk 透传（2026-10-17-archive-half-state-location-stuck-active）：树通道失败
        // 不影响进度上行返回值（既有语义不变），但结果对象必须如实携带——终态强校验
        // （triggerSyncTerminalStrict）按 treeOk 判「平台 location 是否收敛」，吞进
        // debugLog 会让归档半态（status=archived + location=active）静默存活。
        let treeOk = false;
        try {
          const treeResult = await syncSpecTree(safePlatformSpecDir(this.cwd) || join(this.cwd, '.sillyspec'), this._getPlatform(), changeName, { signal: opts.signal });
          treeOk = treeResult && treeResult.ok === true;
        } catch (err) {
          debugLog(`[sync] spec 树增量同步失败（不影响进度）: ${changeName}: ${err.message}`);
        }

        // X1 墓碑上行（收敛加速器，best-effort）：常规终态 + 文档/spec 树都推完后追加一次
        // changes[].status='deleted'（顺序在后——常规推送保持 archived/active 原语义是既有
        // 契约，platform-sync-archive-final-state 钉死）。失败静默：平台闭环走方案 A 镜像驱动
        // 收敛（design §5.5），墓碑只是让收敛即时。
        if (tombstoneDue) {
          try {
            await this._pushTombstone(changeName, { signal: opts.signal });
          } catch (err) {
            debugLog(`[sync] 墓碑上行失败（不影响主推送）: ${changeName}: ${err.message}`);
          }
        }

        return { synced: 1, errors: [], treeOk };
      }

      if (res.status !== 409) {
        return { synced: 0, errors: [`同步请求失败: ${changeName}`] };
      }

      // ── 409 = base_ts 乐观锁冲突（平台已有更新）──
      // 平台 409 响应 { conflict:true, platform_progress, last_pushed_at }，platform_progress 即平台最新 progress JSON
      const platformProgress = res.body && res.body.platform_progress ? res.body.platform_progress : res.body;
      const platformLastPushedAt = (res.body && res.body.last_pushed_at) || null;
      // 身份归属（ql-20260914 第二批）：服务端 409 body 回传平台行既有 last_pusher——
      // 与本地 pushUser 同口径比对（platform.user || resolvePlatformUser，与发送侧一致）
      const platformLastPusher = (res.body && res.body.last_pusher) || null;

      // 自竞态自愈：fresh 重读本机 DB base_ts，若已被并发进程回填到 ≥ 平台 409 回执 ts，
      // 说明赢者是本机自己人——刷新 base_ts 重试一次即收敛，不落冲突文件（外来推送不可能
      // 推进本机 DB 的 base_ts，不满足条件自然落回下方真冲突分支，零误放行）
      if (attempt < MAX_PUSH_ATTEMPTS && await this._localBaseTsCovers(changeName, platformLastPushedAt)) {
        // 409 自愈键控闸（2026-09-15 复盘：自愈不阻断但每步刷屏）——首报可见、窗口内同变更
        // 同类型静默；手动 platform sync（manual）旁路
        syncSelfHealWarn(changeName, 'self-race', `⚠️ [sync] push 409 自竞态判定：本机并发推送已回填 base_ts（平台 ts=${platformLastPushedAt}），刷新后自动重试`, { noMute: manual });
        continue;
      }

      // push 侧内容一致自愈（坑 push-409-foreign-noise，2026-08-23 实证：他机/部署重推了内容
      // 相同的进度——pull 侧已有 _progressContentEquals 自愈（坑 pull-deploy-noise-conflict），
      // push 409 路径没有：外来噪声形态落真冲突 + 横幅 + 人工 resolve，而内容其实零分歧）。
      // 409 回执的 platform_progress 与本次待推内容过同一比对（忽略时间戳列），一致 → 平台
      // 「更新」只是噪声重推，本地无可丢失 → 跳过本次推送 + base_ts 推进到平台 ts（与
      // resolve --keep-local 同语义，自动闭环），不落冲突文件。内容不同 → 真分歧，维持原判。
      try {
        if (platformProgress && this._progressContentEquals(progressData, platformProgress)) {
          try {
            const { ProgressManager } = await import('./progress.js');
            const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
            pm._ensureDB(this.cwd).getDb().prepare(
              'UPDATE changes SET last_synced_platform_ts = MAX(?, COALESCE(last_synced_platform_ts, ?)) WHERE name = ?'
            ).run(platformLastPushedAt || pushedAt, platformLastPushedAt || pushedAt, changeName);
          } catch {}
          // 409 自愈键控闸同上（kind=content-equal）
          syncSelfHealWarn(changeName, 'content-equal', `⚠️ [sync] push 409 内容一致自愈: 平台 ts=${platformLastPushedAt} 为外来噪声重推（六表内容与本地一致），base_ts 已推进，不落冲突文件`, { noMute: manual });
          return { synced: 1, errors: [], selfHealed: true, reason: 'push 409 平台内容与本地一致（外来噪声重推），base_ts 已推进' };
        }
      } catch { /* 比对失败维持原判（fail-closed 到真冲突分支） */ }

      // ── 自回声归属（坑 sync-self-echo-false-conflict，2026-09-14 multi-agent-platform
      // 实证 6 个假冲突全为此形；第二批升级身份优先）：平台快照自带 changes[0].
      // last_local_modified_ts（推送方序列化时的本地脏度血统标记）。归属判定走
      // _isSelfEchoAttribution——服务端回传 last_pusher 时身份优先（≠本人一律真冲突，
      // ==本人仅保血统上界），身份缺失回退 [base_ts, local_modified] 双界窗口（窗口内
      // = 本机自推过的状态：并发推送乱序/失败回填让 base 没跟上，自家回执被当他端
      // 更新）。判为自回声 ⇒ 推进 base_ts 到平台 ts 后重试推送即收敛，不落冲突文件；
      // 判为外来 ⇒ 维持原冲突路径：本地永不覆盖血统比自己新的平台状态。
      if (!fromResolve && platformProgress && platformProgress.changes && platformProgress.changes[0]
        && platformProgress.changes[0].last_local_modified_ts) {
        const platLin = platformProgress.changes[0].last_local_modified_ts;
        try {
          const { ProgressManager } = await import('./progress.js');
          const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
          const row = pm._ensureDB(this.cwd).getDb().prepare(
            'SELECT last_local_modified_ts, last_synced_platform_ts FROM changes WHERE name = ?'
          ).get(changeName);
          const localMod = row && row.last_local_modified_ts;
          const baseNow = row && row.last_synced_platform_ts;
          if (this._isSelfEchoAttribution({
            platformPusher: platformLastPusher, myPusher: pushUser,
            platLin, baseTs: baseNow, localModified: localMod,
          })) {
            const healTs = platformLastPushedAt || pushedAt;
            pm._ensureDB(this.cwd).getDb().prepare(
              'UPDATE changes SET last_synced_platform_ts = MAX(?, COALESCE(last_synced_platform_ts, ?)) WHERE name = ?'
            ).run(healTs, healTs, changeName);
            // 409 自愈键控闸同上（kind=self-echo）
            syncSelfHealWarn(changeName, 'self-echo', `⚠️ [sync] push 409 自回声判定：平台 ts=${platformLastPushedAt} 为本机自推回声（血统 ${platLin}，推送者 ${platformLastPusher || '未回传·窗口判定'}），base_ts 已推进到 ${healTs}，自动重推`, { noMute: manual });
            if (attempt < MAX_PUSH_ATTEMPTS) continue;
            // 重试额度耗尽（attempt=2 仍进此分支，理论少见）：不落冲突文件——base 已推进，
            // 下次常规同步按新 base 直接推送收敛
            return { synced: 0, errors: [], conflict: false, selfHealed: true, reason: 'push 409 自回声判定：base_ts 已推进，重试额度耗尽，下次常规同步收敛' };
          }
        } catch { /* 归属判定失败维持原判（fail-closed 到真冲突分支） */ }
      }

      // resolve --keep-local 的自动重推再撞 409：不落新冲突文件、不打「已卡死」横幅——
      // 原 conflict 已按用户裁决处理完（base_ts 已推进），此刻的 409 只是「平台在用户裁决期间
      // 又动了」；立即落新文件会破坏「keep-local 清冲突文件回 clean」的生命周期契约（冲突文件
      // 代表待人工三选一的未决状态，而用户刚做完选择）。下次常规同步会按新 base 重新判定，
      // 真有新分歧自然再进 conflict 态。
      if (fromResolve) {
        console.warn(`⚠️ [sync] keep-local 自动重推被拒（平台又有更新，ts=${platformLastPushedAt}）；base_ts 已推进，下次常规同步将重新判定`);
        return { synced: 0, errors: [`keep-local 自动重推被拒: ${changeName}`], conflict: true, platform_progress: platformProgress, suppressedConflictFile: true };
      }

      // 醒目冲突横幅（坑 2026-08-19-platform-sync-base-ts-silent-conflict 改进点 2）：
      // 此前仅单行 warn，冲突文件静默落 .runtime——同步已卡死但 Agent/用户无从察觉，
      // 平台页面永久停在旧阶段。横幅明确告知「已卡死 + 卡死原因 + 恢复命令」，不能只落文件。
      console.warn('');
      console.warn('⚠️⚠️⚠️════════════════════════════════════════════════════');
      console.warn(`⚠️ 平台同步冲突：变更「${changeName}」推送被拒（base_ts 过期，平台已有更新）`);
      console.warn('⚠️ 该变更的自动同步已暂停，等待人工 resolve 恢复（期间不再重复刷本横幅，后续自动同步单行提示）：');
      console.warn(`⚠️   1. sillyspec platform status     # 查看未决冲突`);
      console.warn(`⚠️   2. sillyspec platform resolve ${changeName} --keep-local | --take-platform | --abort`);
      console.warn(`⚠️   3. sillyspec platform sync --change ${changeName}`);
      console.warn('⚠️⚠️⚠️════════════════════════════════════════════════════');
      // 本地脏度（progressData 是 serializeForSync 输出，changes[0] 含 last_local_modified_ts）
      const localModified = (progressData.changes && progressData.changes[0] && progressData.changes[0].last_local_modified_ts) || null;
      // 写冲突文件（task-12 / D-002）：base_ts=本次 push 的 base，强制提示走 resolve
      const conflictPath = this._writeConflictFile(changeName, {
        base_ts: baseTs || null,
        local_modified_ts: localModified,
        platform_last_pushed_at: platformLastPushedAt,
        platform_progress: platformProgress,
      });
      console.warn(`⚠️ 冲突详情已落盘: ${conflictPath}`);
      return { synced: 0, errors: [`冲突: ${changeName}`], conflict: true, platform_progress: platformProgress, conflictPath };
    }

    // 循环耗尽（自愈重试后仍 409——两次都撞且第二次非自竞态；理论上第二次会落上方真冲突分支返回，
    // 此行只作结构兜底）
    return { synced: 0, errors: [`同步重试耗尽（仍冲突）: ${changeName}`] };
  }

  /**
   * X3 步骤开始上报的载荷投影（design §8.2，变更 2026-08-29-change-delete-closure-and-spec-pull
   * task-13）：把 current_stage 下第一个未完成步（completed/skipped 之外，含 waiting——等待中
   * 的步同样「在跑」）的 status 改为 'in-progress'。
   *
   * 仅改本次上行载荷，不写 DB——步骤行 DB 种子是 pending，completeStep 的
   * findIndex(pending||in-progress) 两者等价，但保持 DB 不被推送侧污染（--done 推送路径
   * 行为不变，回归约束）。六表 steps[].status 状态机本就含 in-progress 值（step-store
   * VALID_STATUSES），平台侧裸 JSON 透传（design §8.2 已核实后端零改动）。
   * @param {object} progressData serializeForSync 输出（原地修改）
   * @param {string} changeName
   */
  _projectStepStart(progressData, changeName) {
    try {
      const row = progressData && progressData.changes && progressData.changes[0];
      if (!row || !row.current_stage || !Array.isArray(progressData.steps)) return;
      const idx = progressData.steps.findIndex(s =>
        s.change_name === changeName && s.stage === row.current_stage
        && s.status !== 'completed' && s.status !== 'skipped');
      if (idx !== -1) progressData.steps[idx].status = 'in-progress';
    } catch { /* 投影失败按原载荷推送（best-effort） */ }
  }

  /**
   * X1：把终态写进墓碑载荷——**终态透传**（2026-09-23 archive-tombstone 坑修复）：DB
   * status='deleted'（change-delete 链）透传 'deleted'，平台写路径 `_apply_cli_tombstone`
   * 见值置 Change.location='deleted' 并镜像软删（行为不变）；DB status='archived'
   * （unregisterChange 链）透传 'archived'——此前一律写死 'deleted'，归档链在平台被当
   * 删除软删、面板「已归档」tab 隐身（MP 仓 docs/sillyspec/archive-tombstone-*.md 实证：
   * 两工作区受影响，真删除历史仅 3 例且均非 archive 阶段）。'archived' 载荷旧平台走
   * 读时投影零 location 动作（天然兼容），新平台写路径置 location='archive'。
   * @param {object} progressData serializeForSync 输出（原地修改，返回同一引用）
   */
  _applyTombstoneStatus(progressData) {
    if (progressData && Array.isArray(progressData.changes) && progressData.changes[0]) {
      const terminal = progressData.changes[0].status;
      progressData.changes[0].status = terminal === 'deleted' ? 'deleted' : 'archived';
    }
    return progressData;
  }

  /**
   * X1 墓碑上行（design §5.5 / task-13）：同端点同结构的一次追加 POST（终态透传：
   * changes[].status='archived'|'deleted'，见 _applyTombstoneStatus——2026-09-23 起归档链
   * 不再伪装成 deleted）。
   *
   * 由 sync() 成功路径在常规推送 + 文档/spec 树链之后触发（CLI 单进程顺序推送，base_ts 进程内
   * 单调，无乐观锁冲突）。fresh 重读 DB 序列化——常规推送成功的 base_ts 回填已落库，本推送带上
   * 该 base_ts；重复墓碑（平台已删）收到 409 code='change_deleted' 属预期，静默返回。
   * Best-effort：任何失败只 debugLog，不影响 sync() 主结果（平台闭环走方案 A 兜底）。
   * @param {string} changeName
   * @param {{signal?: object}} [opts]
   * @returns {Promise<{synced: number}>}
   */
  async _pushTombstone(changeName, opts = {}) {
    const platform = this._getPlatform();
    if (!platform) return { synced: 0 };
    const { ProgressManager } = await import('./progress.js');
    const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
    const progressData = pm.serializeForSync(this.cwd, changeName);
    if (progressData === null) return { synced: 0 }; // DB 行已不在（彻底删除），无墓碑可推，方案 A 兜底
    this._applyTombstoneStatus(progressData);

    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${platform.token}`,
    };
    const pushedAt = new Date().toISOString();
    const pushUser = platform.user || resolvePlatformUser(this.cwd) || null;
    if (pushUser) headers['X-SillySpec-User'] = pushUser;
    const baseTs = progressData.changes?.[0]?.last_synced_platform_ts;
    if (baseTs) headers['X-SillySpec-Base-Ts'] = baseTs;
    headers['X-SillySpec-Pushed-At'] = pushedAt;

    const syncUrl = `${platform.url}/api/changes/${encodeURIComponent(changeName)}/progress`;
    const res = await fetchJsonWithStatus(syncUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(progressData),
      signal: opts.signal,
    });
    if (res.ok) {
      console.log(`[sync] 已上行终态墓碑（status=${progressData.changes?.[0]?.status || '?'}）: ${changeName}`);
      try {
        const ackTs = res.body && typeof res.body.last_pushed_at === 'string' ? res.body.last_pushed_at : pushedAt;
        pm._updatePlatformLastSync(this.cwd, changeName, ackTs);
      } catch { /* 回填失败下次 push 409 由自竞态自愈收敛 */ }
      return { synced: 1 };
    }
    debugLog(`[sync] 墓碑上行未成功: ${changeName} (status=${res.status}，平台方案 A 兜底)`);
    return { synced: 0 };
  }

  /**
   * 台账墓碑（2026-10-13-sync-ledger-tombstone）：DB 行已被外部物理清除、终态凭证只剩
   * 删除台账时的合成墓碑上行。与 _pushTombstone 的差异：不读 DB（无行可读），载荷由
   * 台账条目合成——changes[0] 携带台账 status（平台 _apply_cli_tombstone 据此收敛
   * location）+ current_stage='archive'，其余五表空数组（平台端解析容错，字段缺失即空集）。
   * base_ts 不设：平台契约「base_ts 缺失无条件接受」（platform_sync/service.py 分支 1），
   * 不与既有 last_pushed_at 比较，无 409 面。best-effort：失败 debugLog 不抛（与 X1 链
   * 语义一致——平台 7 天 reparse 兜底仍在）。
   * @param {string} changeName
   * @param {{name: string, status: string, at: string}} ledger 台账终态条目
   * @param {{signal?: AbortSignal}} [opts]
   * @returns {Promise<boolean>} 是否推送成功
   */
  async _pushLedgerTombstone(changeName, ledger, opts = {}) {
    const platform = this._getPlatform();
    if (!platform) return false; // 未连接平台：台账墓碑无从上行，行缺失也无处可回填，静默
    const payload = {
      changes: [{
        name: changeName,
        status: ledger.status,
        current_stage: 'archive',
        created_at: ledger.at,
        last_active: ledger.at,
        title: changeName,
      }],
      stages: [],
      steps: [],
      approvals: [],
      batch_progress: [],
    };
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${platform.token}`,
      'X-SillySpec-Pushed-At': new Date().toISOString(),
    };
    const pushUser = platform.user || resolvePlatformUser(this.cwd) || null;
    if (pushUser) headers['X-SillySpec-User'] = pushUser;
    const syncUrl = `${platform.url}/api/changes/${encodeURIComponent(changeName)}/progress`;
    try {
      const res = await fetchJsonWithStatus(syncUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: opts.signal,
      });
      if (res.ok) {
        console.log(`[sync] 已上行台账墓碑（行已清除，status=${ledger.status}）: ${changeName}`);
        return true;
      }
      debugLog(`[sync] 台账墓碑上行未成功: ${changeName} (status=${res.status}，平台 reparse 兜底)`);
      return false;
    } catch (err) {
      debugLog(`[sync] 台账墓碑上行失败: ${changeName}: ${(err && err.message) || err}`);
      return false;
    }
  }

  /**
   * 自竞态判定辅助：fresh 读本地 DB 的 last_synced_platform_ts（base_ts），判断它是否已覆盖
   * 平台 409 回执的 last_pushed_at（字符串字典序比较，契约 §4.2——ISO 8601 字典序 == 时间序）。
   * 已覆盖 ⇒ 打赢 409 的推送来自本机并发进程（其成功回填写的就是这个共享 DB）。
   * @param {string} changeName
   * @param {string|null} platformTs 409 回执 last_pushed_at
   * @returns {Promise<boolean>}
   */
  async _localBaseTsCovers(changeName, platformTs) {
    if (!platformTs) return false;
    try {
      const { ProgressManager } = await import('./progress.js');
      const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
      const row = pm._ensureDB(this.cwd).getDb().prepare(
        'SELECT last_synced_platform_ts FROM changes WHERE name = ?'
      ).get(changeName);
      const localTs = row && row.last_synced_platform_ts;
      if (!localTs) return false;
      return localTs >= platformTs;
    } catch {
      return false; // 读失败按非自竞态处理（fail-closed 到真冲突分支）
    }
  }

  /**
   * 同步四件套文档到平台（全量同步）。
   * POST {url}/api/changes/{changeName}/documents
   * @param {string} changeName
   * @param {{manual?: boolean}} [opts] - manual=true 手动 sync-docs 命令路径（四件套缺失打 warn）；
   *   默认自动路径（sync() 顺带推）四件套缺失是流程早期正常状态，降 debug 不噪音（ql-20260818-008）
   */
  async syncDocuments(changeName, opts = {}) {
    const { manual = false } = opts;
    const platform = this._getPlatform();
    if (!platform) {
      debugLog('[sync] 未连接平台（本地合法状态）；如需平台同步：sillyspec platform connect');
      return { synced: 0, errors: ['未连接平台'] };
    }

    if (!changeName) {
      console.warn('[sync] syncDocuments 需要指定变更名称 (changeName)');
      return { synced: 0, errors: ['未指定变更名称'] };
    }

    // 树根与进度/spec 树同源（safePlatformSpecDir，BUG-01 同族）：此前硬编码 cwd/.sillyspec/changes，
    // 平台模式（specRoot 指向外部）下路径不存在 → syncDocuments 恒报「变更不存在」且调用方不查
    // 返回值 → 文档在平台模式下静默永不同步。
    const changeDir = join(safePlatformSpecDir(this.cwd) || join(this.cwd, '.sillyspec'), 'changes', changeName);
    if (!existsSync(changeDir)) {
      // 归档尾声静默化（坑 post-archive-sync-noise）：sync() 链内调用（_suppressDocsMissingWarn
      // 置位，目录已移 archive/ 的正常时序）降为 debug；独立调用（手动 sync-docs）保留 warn
      if (this._suppressDocsMissingWarn) {
        debugLog(`[sync] 四件套目录不存在（变更已归档，跳过文档直推）: ${changeName}`);
        return { synced: 0, errors: [] };
      }
      console.warn(`[sync] 变更不存在: ${changeName}`);
      return { synced: 0, errors: [`变更不存在: ${changeName}`] };
    }

    const documents = {};
    let syncedCount = 0;
    const errors = [];

    for (const docFile of DOCUMENT_FILES) {
      const docPath = join(changeDir, docFile);
      if (existsSync(docPath)) {
        try {
          documents[docFile] = readFileSync(docPath, 'utf8');
          syncedCount++;
        } catch (err) {
          errors.push(`读取 ${docFile} 失败: ${err.message}`);
        }
      }
    }

    if (syncedCount === 0) {
      // ql-20260818-008：四件套缺失在流程早期是正常状态（brainstorm 中途 design/proposal 还没写），
      // 自动路径降 debug——原 warn「未找到可同步的文档」不说只找四件套，曾让用户误判同步逻辑错了；
      // 手动 platform sync-docs 是显式意图，保留 warn 但说清范围。
      if (manual) {
        console.warn(`[sync] 未找到可同步的四件套文档（proposal/design/requirements/tasks.md）: ${changeName}`);
      } else {
        debugLog(`[sync] 四件套尚未生成，跳过文档直推: ${changeName}`);
      }
      return { synced: 0, errors: [...errors, '无可用文档'] };
    }

    // 无变化推送去重（2026-09-17 用户反馈⑥-②，ql-20260917-005）：每条 CLI 命令的自动同步都
    // 全量 POST 四件套 + 打「已同步 N 个文档」——内容未变时的重复推送是纯噪音/流量，也放大
    // 「同步在反复回写」的干扰体感。四件套内容集合的 sha256 与上次成功推送比对，一致即跳过
    // （debug 一行）；marker 读取失败/缺失按「有变化」处理（多推一次无害，fail-open）。
    // manual 路径不去重（显式意图，允许空跑确认链路）。
    let docsFingerprint = null;
    try {
      docsFingerprint = createHash('sha256')
        .update(DOCUMENT_FILES.map(f => `${f}\u0000${documents[f] ?? ''}`).join('\u0001'))
        .digest('hex');
    } catch { /* 指纹失败按有变化处理 */ }
    if (!manual && docsFingerprint) {
      const markerPath = runtimeStatePath(join(safePlatformSpecDir(this.cwd) || join(this.cwd, '.sillyspec'), '.runtime'), `sync-docs-lastpush-${changeName}.json`);
      try {
        const prev = JSON.parse(readFileSync(markerPath, 'utf8'));
        if (prev && prev.hash === docsFingerprint) {
          debugLog(`[sync] 四件套内容与上次成功推送一致，跳过文档直推: ${changeName}`);
          return { synced: 0, errors, deduped: true };
        }
      } catch { /* 无 marker / 损坏 = 首推或按有变化处理 */ }
    }

    const docUrl = `${platform.url}/api/changes/${encodeURIComponent(changeName)}/documents`;
    const result = await fetchJson(docUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${platform.token}`,
      },
      body: JSON.stringify(documents),
      signal: opts.signal, // HUB-09：熔断 abort 传到底层请求
    });

    if (!result) {
      return { synced: 0, errors: [...errors, '文档同步请求失败'] };
    }

    // 推送成功才落指纹 marker（失败不落——下轮重推）
    if (docsFingerprint) {
      try {
        const runtimeDir = join(safePlatformSpecDir(this.cwd) || join(this.cwd, '.sillyspec'), '.runtime');
        mkdirSync(runtimeDir, { recursive: true });
        try { mkdirSync(join(runtimeDir, 'state'), { recursive: true }); } catch { /* marker fail-open */ }
        writeFileSync(runtimeStatePath(runtimeDir, `sync-docs-lastpush-${changeName}.json`), JSON.stringify({ hash: docsFingerprint, at: Date.now() }) + '\n', 'utf8');
      } catch { /* marker 失败只损失去重（下轮多推一次），不影响同步 */ }
    }
    console.log(`[sync] 已同步 ${syncedCount} 个文档: ${changeName}`);
    return { synced: syncedCount, errors };
  }

  /**
   * 检查变更的审批状态。
   * GET {url}/api/changes/{changeName}/approval
   * 返回 { status: 'pending'|'approved'|'rejected', reason?: string }
   */
  async checkApproval(changeName) {
    const platform = this._getPlatform();
    if (!platform) {
      debugLog('[sync] 未连接平台（本地合法状态）；如需平台同步：sillyspec platform connect');
      return { status: 'pending', reason: '未连接平台' };
    }

    if (!changeName) {
      console.warn('[sync] checkApproval 需要指定变更名称 (changeName)');
      return { status: 'pending', reason: '未指定变更名称' };
    }

    const approvalUrl = `${platform.url}/api/changes/${encodeURIComponent(changeName)}/approval`;
    const result = await fetchJson(approvalUrl, {
      headers: { Authorization: `Bearer ${platform.token}` },
    });

    if (!result) {
      console.warn(`[sync] 检查审批状态失败: ${changeName}`);
      return { status: 'unknown', reason: '请求失败（404/断网/超时），无法核实审批状态' };
    }

    // 更新本地 approvals 表
    try {
      const { ProgressManager } = await import('./progress.js');
      const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
      pm._updateApprovalStatus(this.cwd, changeName, result.status, result.reason);
    } catch (err) {
      console.warn(`[sync] 更新本地审批状态失败: ${err.message}`);
    }

    if (result.status === 'rejected') {
      console.warn(`[sync] 审批被拒绝 (${changeName}): ${result.reason || '无原因'}`);
    }

    return result;
  }

  /**
   * 查看同步状态。
   * 基于本实例解析出的平台配置（env 优先，见 _getPlatform）返回连接信息；
   * env 通道无 last_connected 可读，返回 null。
   */
  status() {
    const platform = this._getPlatform();
    if (!platform) {
      return { connected: false };
    }
    return {
      connected: true,
      url: platform.url,
      lastSync: readLocalYaml(this.cwd).platform?.last_connected || null,
    };
  }

  /**
   * 获取当前平台配置，未连接返回 null。
   * 优先级：env SILLYHUB_PLATFORM_URL + SILLYHUB_PLATFORM_TOKEN（两键齐全才生效——
   * 预留的外部注入通道，与链路 D readPlatformPushConfig 同款先例。⚠️ daemon 并未实现
   * 该注入（2026-09-09 核对全仓历史，见 multi-agent-platform 仓
   * docs/sillyspec/init-lease-silent-no-local-yaml.md）——env 需用户/脚本在 shell 显式
   * export，别按「daemon 会注」排障）> local.yaml platform 段。
   * env 生命周期 CLI 不管（disconnect 仍只清 local.yaml）；triggerSync 平台模式放行
   * （2026-08-26）后平台模式回传的主凭据实为 local.yaml platform 段（env 缺席时）。
   */
  _getPlatform() {
    // 凭据走 readPlatformConfig 回退链（env → 本仓 local.yaml → 向上父目录）——平台根
    // worktree cwd（gitignored 凭据不随 checkout 跟进）也能借宿主仓凭据连上（同 peek 修法）
    return readPlatformConfig(this.cwd);
  }

  /**
   * DB 侧变更状态探测（坑 post-archive-sync-noise；2026-08-30 泛化）：只读直查 changes.status，
   * 供「目录缺失」降噪分支区分 archived（归档终态照推）与 deleted（change-delete 删除终态）。
   * 只读直查（node:sqlite，不经 ProgressManager——sync 是短进程，惰性 import 无收益且
   * 本调用点在同步代码段）；DB 不存在/无行/读失败 → null（保守退回普通 warn 措辞）。
   * @param {string} changeName
   * @returns {string|null}
   */
  _changeDbStatus(changeName) {
    try {
      const dbPath = join(safePlatformSpecDir(this.cwd) || join(this.cwd, '.sillyspec'), '.runtime', 'sillyspec.db');
      if (!existsSync(dbPath)) return null;
      const db = openDatabase(dbPath, { readOnly: true });
      try {
        const row = db.prepare("SELECT status FROM changes WHERE name = ?").get(changeName);
        return row?.status || null;
      } finally { try { db.close() } catch {} }
    } catch { return null }
  }

  /**
   * 写冲突文件 .runtime/sync-conflict-<change>.json（task-12 / D-002 / D-008 / D-010 / FR-05）。
   * push 409 与 pull 本地脏度双向冲突命中时调用，强制提示用户走 platform resolve 三选一。
   * 绝不字段级 auto-merge；文件在 .runtime 下不入版本控制（gitignore）。
   * @param {string} changeName
   * @param {{base_ts?: string|null, local_modified_ts?: string|null, platform_last_pushed_at?: string|null, platform_progress?: object|null}} info
   * @returns {string|null} 冲突文件路径（specDir 不可达返回 null）
   */
  /**
   * 六表内容比对（坑 pull-deploy-noise-conflict 自愈用）：本地 serializeForSync 快照与平台
   * 拉回的 JSON 逐表深度比对，忽略时间戳/同步元数据列（last_active/last_synced_platform_ts/
   * last_local_modified_ts/started_at/completed_at/pushed_at/checked_at/completed_at 等——部署
   * 噪声重推会刷新这些列但内容不变）。任一实质差异 → false。
   * @param {object} local - serializeForSync 输出
   * @param {object} platform - 平台 GET progress JSON（serializeForSync 同构）
   * @returns {boolean}
   */
  _progressContentEquals(local, platform) {
    try {
      const IGNORE_KEYS = new Set([
        'last_active', 'last_synced_platform_ts', 'last_local_modified_ts',
        'started_at', 'completed_at', 'pushed_at', 'last_pushed_at', 'created_at',
        'deps_checked_at', 'checked_at', 'waited_at', 'completedat',
        // last_pusher：服务端 GET 顶层回传的推送者元字段（ql-20260914 第二批）——与
        // last_pushed_at 同理是同步元数据非六表内容，不忽略会让内容一致自愈恒 false。
        'last_pusher',
        // owner_session：所有权列（v6，2026-09-14-change-ownership-guards task-02）——与
        // last_pusher 同理是归属元数据非六表内容：版本切换窗口（平台旧 v5 payload × 本地 v6
        // 脏态）owner 差异会把内容一致判不等，部署噪声落人工 conflict（last_pusher 先例
        // ql-20260914-006 同款一行）。
        'owner_session',
      ]);
      const strip = (v) => {
        if (Array.isArray(v)) return v.map(strip);
        if (v && typeof v === 'object') {
          const out = {};
          // sort 必须按 key 字符串比较（坑 content-equals-sort-typeerror，2026-08-23 实证：
          // 默认比较器把 [key, value] 元素转字符串，serializeForSync 输出的 project 字段是
          // null-prototype 对象（不可转原始值）→ sort 抛 TypeError 被下方 catch 吞成恒 false
          // ——pull/push 两侧内容一致自愈形同虚设，部署噪声全部落真冲突人工 resolve）。
          const entries = Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
          for (const [k, val] of entries) {
            if (IGNORE_KEYS.has(k)) continue;
            out[k] = strip(val);
          }
          return out;
        }
        return v;
      };
      return JSON.stringify(strip(local)) === JSON.stringify(strip(platform));
    } catch { return false }
  }

  /**
   * 自回声归属判定（坑 sync-self-echo-false-conflict 身份加固，2026-09-14 第二批）。
   *
   * 身份优先——服务端回传 last_pusher（409 body / GET 顶层，服务端 ql-20260914-006-e395
   * 起；last_pushed_at 亦改存服务器权威钟）且本机 pushUser 可解析时：
   * - pusher ≠ 本人 ⇒ 一律非自回声（外来否决）——堵跨机时钟偏差把他机更新伪装进
   *   [base, local_modified] 血统窗口的盲区（慢钟他机的血统可落窗口内，但身份对不上）；
   * - pusher == 本人 ⇒ 只保血统上界 platLin ≤ local_modified（永不覆盖血统比自己新的
   *   平台状态——含本人另一台机器的新进度），下界放开（身份已证自家推送，老于 base
   *   的快照也只是自家旧态，重推无损）。
   * 任一侧身份缺失（老服务端不回传 / 本地 user 解析不出）⇒ 回退第一批双界窗口
   * [baseTs, localModified]（纯时间血统，已是当时最优）。platLin 缺失一律 false
   * （fail-closed：无血统不判自回声）。
   * @param {{platformPusher?: string|null, myPusher?: string|null, platLin?: string|null, baseTs?: string|null, localModified?: string|null}} a
   * @returns {boolean} true=判为本机自推回声（可推进 base_ts 重推本地）
   */
  _isSelfEchoAttribution({ platformPusher, myPusher, platLin, baseTs, localModified } = {}) {
    if (!platLin || !localModified) return false;
    if (platformPusher != null && myPusher != null) {
      if (platformPusher !== myPusher) return false; // 身份否决：外来更新
      return platLin <= localModified; // 本人推送：仅保上界
    }
    return !!(baseTs && platLin >= baseTs && platLin <= localModified); // 窗口回退
  }

  _writeConflictFile(changeName, info = {}) {
    const specDir = safePlatformSpecDir(this.cwd);
    if (!specDir) return null;
    const runtimeDir = join(specDir, '.runtime');
    if (!existsSync(runtimeDir)) mkdirSync(runtimeDir, { recursive: true });
    const conflictPath = runtimeStatePath(runtimeDir, `sync-conflict-${changeName}.json`);
    const payload = {
      change: changeName,
      base_ts: info.base_ts ?? null,
      local_modified_ts: info.local_modified_ts ?? null,
      platform_last_pushed_at: info.platform_last_pushed_at ?? null,
      created_at: new Date().toISOString(),
      // 额外存平台最新 progress JSON，供 resolve --take-platform 直接 import（无需再 pull）
      platform_progress: info.platform_progress ?? null,
    };
    writeFileSync(conflictPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    return conflictPath;
  }

  /**
   * 读取冲突文件（task-13 resolve / task-14 status 用）。
   * @returns {object|null} 冲突文件内容；无文件返回 null
   */
  readConflictFile(changeName) {
    const specDir = safePlatformSpecDir(this.cwd);
    if (!specDir) return null;
    const conflictPath = runtimeStatePath(join(specDir, '.runtime'), `sync-conflict-${changeName}.json`);
    if (!existsSync(conflictPath)) return null;
    try {
      return JSON.parse(readFileSync(conflictPath, 'utf8'));
    } catch {
      return null;
    }
  }

  // ── HUB-08：spec 树冲突文件（spec-sync-conflict-<change>.json，由 spec-sync.js 写入）──

  /** 读取 spec 树冲突文件；无/损坏返回 null */
  readSpecConflictFile(changeName) {
    const specDir = safePlatformSpecDir(this.cwd);
    if (!specDir) return null;
    const p = runtimeStatePath(join(specDir, '.runtime'), `spec-sync-conflict-${changeName}.json`);
    if (!existsSync(p)) return null;
    try {
      return JSON.parse(readFileSync(p, 'utf8'));
    } catch {
      return null;
    }
  }

  /** 删除 spec 树冲突文件 */
  clearSpecConflictFile(changeName) {
    const specDir = safePlatformSpecDir(this.cwd);
    if (!specDir) return false;
    const p = runtimeStatePath(join(specDir, '.runtime'), `spec-sync-conflict-${changeName}.json`);
    if (!existsSync(p)) return false;
    try { unlinkSync(p); return true; }
    catch { return false; }
  }

  /**
   * 删除冲突文件（resolve 完成后清理，task-13 用）。
   * @returns {boolean} 是否删除（文件不存在返回 false）
   */
  clearConflictFile(changeName) {
    const specDir = safePlatformSpecDir(this.cwd);
    if (!specDir) return false;
    const conflictPath = runtimeStatePath(join(specDir, '.runtime'), `sync-conflict-${changeName}.json`);
    if (!existsSync(conflictPath)) return false;
    try { unlinkSync(conflictPath); return true; }
    catch { return false; }
  }

  /**
   * 两级 pull 第一级：轻量 change 列表（design §7 / D-001 / D-006 / task-06 / FR-01 / FR-03）。
   * GET {url}/api/changes → [{ name, current_stage, last_pushed_at, last_pusher }]（兼容 { changes: [...] } 包裹）。
   * CLI 比对本地决定哪些 change 需更新，控制 pull 性能（不每次全量拉单 change JSON）。
   * Best Effort：未连接 / 网络失败 console.warn 不抛，返回 PullListResult { ok, changes, reason? }。
   * @returns {Promise<{ok: boolean, changes: Array<object>, reason?: string}>}
   */
  async pullList() {
    const platform = this._getPlatform();
    if (!platform) {
      debugLog('[sync] 未连接平台（本地合法状态）；pullList 跳过');
      return { ok: false, changes: [], reason: '未连接平台' };
    }

    const listUrl = `${platform.url}/api/changes`;
    const result = await fetchJson(listUrl, {
      headers: { Authorization: `Bearer ${platform.token}` },
    });

    if (result === null) {
      console.warn(`[sync] 拉取变更列表失败: ${listUrl}`);
      return { ok: false, changes: [], reason: '拉取变更列表失败' };
    }

    // 兼容两种响应形态：裸数组 / { changes: [...] } 包裹（sillyhub 后端实际 API 而定）
    const changes = Array.isArray(result) ? result : (Array.isArray(result.changes) ? result.changes : []);
    return { ok: true, changes, reason: undefined };
  }

  /**
   * 两级 pull 第二级：按需拉平台单 change 完整 JSON 并 import 重建本地 DB 行（design §7 / D-001 / D-006 / D-014 / task-07 / FR-01 / FR-03 / FR-09）。
   * GET {url}/api/changes/{name}/progress → 平台权威 JSON（serializeForSync 六表 + 顶层 last_pushed_at）。
   * 本地脏度比对：last_local_modified_ts > last_synced_platform_ts（本地有未同步改动）且 平台 last_pushed_at 更新 → 冲突，不 import 返回 conflict:true（task-12 负责写 sync-conflict 文件）。
   * 无冲突 → import() 重建 DB 行；import 后本地 base_ts/脏度重置为 pushed_at（D-013）。
   * Best Effort：未连接 / 网络失败 / 404 console.warn 不抛，返回 PullResult { ok, imported, conflict, reason? }。
   * @param {string} changeName
   * @param {{force?: boolean, skipIfLocalDirty?: boolean}} [opts] - force 跳过本地脏度冲突检测直接
   *   import（task-12 resolve --take-platform 用）；skipIfLocalDirty 自动注入点（triggerPull/
   *   triggerPullActiveChange）专用保守守卫——本地有未同步改动时跳过 import（ql-20260818-008）
   * @returns {Promise<{ok: boolean, imported: boolean, conflict: boolean, reason?: string}>}
   */
  async pull(changeName, opts = {}) {
    const { force = false, skipIfLocalDirty = false } = opts;
    const platform = this._getPlatform();
    if (!platform) {
      debugLog('[sync] 未连接平台（本地合法状态）；pull 跳过');
      return { ok: false, imported: false, conflict: false, reason: '未连接平台' };
    }
    if (!changeName) {
      console.warn('[sync] pull 需要指定变更名称 (changeName)');
      return { ok: false, imported: false, conflict: false, reason: '未指定变更名称' };
    }

    // 1. GET 平台完整 progress JSON
    const progressUrl = `${platform.url}/api/changes/${encodeURIComponent(changeName)}/progress`;
    const result = await fetchJson(progressUrl, {
      headers: { Authorization: `Bearer ${platform.token}` },
      signal: opts.signal, // HUB-09：熔断 abort 传到底层请求
    });
    if (result === null) {
      // sillyhub 未就绪 / 404 / 网络失败均 fetchJson 返回 null → Best Effort 降级。
      // 自动注入点（triggerPull，opts.autoPull）走噪音闸防刷屏；手动 `platform pull`
      // 是用户显式诊断动作，恒可见。
      const line = `[sync] 拉取变更进度失败: ${changeName}（sillyhub 未就绪或变更不存在）`;
      if (opts.autoPull) syncConnectionWarn(line);
      else console.warn(line);
      return { ok: false, imported: false, conflict: false, reason: '拉取变更进度失败' };
    }

    // 平台响应：serializeForSync 六表 + 顶层 last_pushed_at（兼容 { progress: {...} } 包裹）
    const platformProgress = (result && result.project && result.changes) ? result : (result.progress || result);
    const platformPushedAt = (result && result.last_pushed_at) || null;
    // 身份归属（ql-20260914 第二批）：服务端 GET 顶层回传 last_pusher（与发送侧同口径
    // 的本机用户比对——platform.user || resolvePlatformUser）
    const platformPusher = (result && result.last_pusher) || null;
    const myPusher = (platform && platform.user) || resolvePlatformUser(this.cwd) || null;

    // 2. 本地脏度比对（非 force 时）：本地脏 AND 平台更新 → 冲突
    if (!force) {
      let localLastModified = null;
      let localLastSynced = null;
      try {
        const { ProgressManager } = await import('./progress.js');
        const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
        const row = pm._ensureDB(this.cwd).getDb().prepare(
          'SELECT last_local_modified_ts, last_synced_platform_ts FROM changes WHERE name = ?'
        ).get(changeName);
        if (row) {
          localLastModified = row.last_local_modified_ts;
          localLastSynced = row.last_synced_platform_ts;
        }
      } catch (err) {
        console.warn(`[sync] 读取本地脏度失败 (${changeName}): ${err.message}`);
      }
      // 2026-11-30-sync-localdirty-null-base：脏度只回答「本地改过没有」——从未成功推送
      // （last_synced_platform_ts 为空）但有本地推进记录同样算脏；旧谓词要求 base 非空，
      // 把这类变更判「不脏」→ 自动 pull 直接 import 平台快照重建六表（已完成步骤翻 pending、
      // 审批清空）。db.js v8 迁移刷 last_local_modified_ts 的意图由此真正生效。
      let localDirty = localLastModified && (!localLastSynced || localLastModified > localLastSynced);
      let platformNewer = platformPushedAt && (!localLastSynced || platformPushedAt > localLastSynced);
      // 自竞态防御（坑 2026-08-19-platform-sync-base-ts-silent-conflict 改进点 3）：
      // 判冲突用的 localLastSynced 若落后于本进程刚完成的 push 回填（另一连接 3ms 前推完、
      // 本 pull 在其回填写库前读了旧值），会把自己刚写的 platformPushedAt 误判为「平台有更新」
      // → 卡死。重读一次 DB：期间 push 回填已落库则 base_ts 已推进（>= platformPushedAt），
      // platformNewer 翻 false，冲突自愈。重读仍旧则真冲突，维持原判。
      if (localDirty && platformNewer) {
        try {
          const { ProgressManager } = await import('./progress.js');
          const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
          const fresh = pm._ensureDB(this.cwd).getDb().prepare(
            'SELECT last_synced_platform_ts FROM changes WHERE name = ?'
          ).get(changeName);
          if (fresh && fresh.last_synced_platform_ts) {
            localLastSynced = fresh.last_synced_platform_ts;
            platformNewer = platformPushedAt && platformPushedAt > localLastSynced;
            if (!platformNewer) {
              debugLog(`[sync] pull 自竞态解除: base_ts 已被本进程 push 回填推进到 ${localLastSynced}，平台 ts ${platformPushedAt} 非更新`);
            }
          }
        } catch { /* 重读失败维持原判（fail-closed 到真冲突分支） */ }
      }
      // ── 内容一致自愈（坑 pull-deploy-noise-conflict，2026-08-22 实证：并行会话部署扰动——
      // 他机 push 了内容相同的进度（如重启/重部署触发重推），本地脏 + 平台 ts 更新 → 拉冲突落
      // sync-conflict 文件需人工 resolve，但内容其实无分歧。比对平台 JSON 与本地 serializeForSync
      // 的六表内容（忽略时间戳列），一致 → 跳过 import（本地为准）+ base_ts 推进到平台 ts——
      // 与 resolve --keep-local 同语义，自动闭环。内容不同 → 真冲突，维持原判。
      if (localDirty && platformNewer && platformProgress) {
        try {
          const { ProgressManager } = await import('./progress.js');
          const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
          const localSnapshot = pm.serializeForSync(this.cwd, changeName);
          if (localSnapshot && this._progressContentEquals(localSnapshot, platformProgress)) {
            try {
              const db = pm._ensureDB(this.cwd).getDb();
              db.prepare(
                'UPDATE changes SET last_synced_platform_ts = MAX(?, COALESCE(last_synced_platform_ts, ?)) WHERE name = ?'
              ).run(platformPushedAt, platformPushedAt, changeName);
            } catch {}
            debugLog(`[sync] pull 内容一致自愈: 平台 ts ${platformPushedAt} 为部署噪声重推（六表内容与本地一致），base_ts 已推进，不落冲突文件`);
            return { ok: true, imported: false, conflict: false, reason: '平台重推内容与本地一致（部署噪声），base_ts 已推进' };
          }
        } catch { /* 比对失败维持原判（fail-closed 到真冲突分支） */ }
      }
      // ── 自回声归属（坑 sync-self-echo-false-conflict，与 push 409 路径同族，2026-09-14；
      // 第二批升级身份优先）：平台「更新」的血统标记（changes[0].last_local_modified_ts）
      // 经 _isSelfEchoAttribution 判定——服务端回传 last_pusher 时身份优先（≠本人一律
      // 真冲突；==本人仅保血统上界 ≤ local_modified），身份缺失回退 [base, local_modified]
      // 双界窗口（本机自推回声：并发推送回填竞态窗口内读到自家回执）。判为自回声：
      // 不 import、不落冲突文件，推进 base_ts 到平台 ts——本地内容 ≥ 回声状态，下次
      // triggerSync 按新 base 正常推送，无损收敛。判为外来维持原冲突判定。
      if (localDirty && platformNewer && platformProgress && platformProgress.changes
        && platformProgress.changes[0] && platformProgress.changes[0].last_local_modified_ts) {
        const platLin = platformProgress.changes[0].last_local_modified_ts;
        if (this._isSelfEchoAttribution({
          platformPusher: platformPusher, myPusher: myPusher,
          platLin, baseTs: localLastSynced, localModified: localLastModified,
        })) {
          try {
            const { ProgressManager } = await import('./progress.js');
            const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
            pm._ensureDB(this.cwd).getDb().prepare(
              'UPDATE changes SET last_synced_platform_ts = MAX(?, COALESCE(last_synced_platform_ts, ?)) WHERE name = ?'
            ).run(platformPushedAt, platformPushedAt, changeName);
          } catch { /* 推进失败不影响判定结论：不 import 不落冲突，下次同步重判 */ }
          debugLog(`[sync] pull 自回声判定: 平台 ts ${platformPushedAt} 为本机自推回声（血统 ${platLin}，推送者 ${platformPusher || '未回传·窗口判定'}），base_ts 已推进`);
          return { ok: true, imported: false, conflict: false, reason: '平台更新为本机自推回声（归属判定：身份/血统），base_ts 已推进' };
        }
      }
      if (localDirty && platformNewer) {
        console.warn('');
        console.warn('⚠️⚠️⚠️════════════════════════════════════════════════════');
        console.warn(`⚠️ 平台同步冲突：变更「${changeName}」pull 判定冲突（本地有未同步改动且平台已更新，base_ts 过期）`);
        console.warn('⚠️ 该变更的自动同步已暂停，等待人工 resolve 恢复（推送侧后续自动同步单行提示，不再重复刷本横幅）：');
        console.warn(`⚠️   1. sillyspec platform status     # 查看未决冲突`);
        console.warn(`⚠️   2. sillyspec platform resolve ${changeName} --keep-local | --take-platform | --abort`);
        console.warn(`⚠️   3. sillyspec platform sync --change ${changeName}`);
        console.warn('⚠️⚠️⚠️════════════════════════════════════════════════════');
        // 写冲突文件（task-12 / D-002）：强制提示，绝不 auto-merge
        const conflictPath = this._writeConflictFile(changeName, {
          base_ts: localLastSynced,
          local_modified_ts: localLastModified,
          platform_last_pushed_at: platformPushedAt,
          platform_progress: platformProgress,
        });
        console.warn(`⚠️ 冲突详情已落盘: ${conflictPath}`); // HUB-12d：真实落点（平台模式在 specRoot/.runtime），勿硬编码
        return { ok: false, imported: false, conflict: true, reason: `冲突: ${changeName} 本地脏且平台更新`, conflictPath };
      }
      // ql-20260818-008：自动注入点（triggerPull/triggerPullActiveChange）保守守卫——本地有未同步
      // 改动时跳过 import。原逻辑只拦「本地脏 且 平台更新」的真冲突，「本地领先」（本地脏、平台更旧）
      // 仍会 import 平台旧快照覆盖本地新进度（数据丢失）。手动 platform pull 不传该 flag，语义不变。
      if (skipIfLocalDirty && localDirty) {
        debugLog(`[sync] pull 跳过（本地有未同步改动，防平台旧快照覆盖）: ${changeName}`);
        return { ok: false, imported: false, conflict: false, reason: '本地有未同步改动，自动 pull 跳过' };
      }
    }

    // 3. 无冲突（或 force）→ import 平台 JSON 重建本地 DB 行
    try {
      const { ProgressManager } = await import('./progress.js');
      const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
      const importInput = { ...platformProgress, pushed_at: platformPushedAt || new Date().toISOString() };
      pm.import(this.cwd, importInput, changeName);
      console.log(`[sync] 已拉取变更进度: ${changeName}`);
      return { ok: true, imported: true, conflict: false, reason: undefined };
    } catch (err) {
      console.warn(`[sync] import 失败 (${changeName}): ${err.message}`);
      return { ok: false, imported: false, conflict: false, reason: `import 失败: ${err.message}` };
    }
  }

  /**
   * X2（task-14 / design §7.1 / FR-07 / FR-08）：拉平台 spec 整树快照并解压到 specDir。
   *
   * 与既有 pull()（进度六表 DB import）正交：本方法操作的是 .sillyspec **文件树**——
   * GET {platform.url}/api/changes/-/spec-bundle（task-08 端点，Bearer shpsync token，
   * application/x-tar 流 + X-Spec-Version 响应头）下载未压缩 tar 后解包。
   *
   * 覆盖语义对齐 daemon pullSpecBundle（sillyhub-daemon/src/spec-sync.ts）：
   * - specDir 为空（或不存在）→ 直接解压；
   * - 非空且无 force → 拒绝并明确提示（fail-fast，不发网络请求）；
   * - force → rm 整树 + 解包（先下载并全量解析校验 tar，成功后才 rm——恶意/损坏
   *   bundle 不先删本地）。local.yaml 是唯一保留例外：本机连接凭据，服务端 bundle
   *   恒排除它（spec-sync.js UPLOAD_EXCLUDE_FILENAMES），rm 前读出、解包落定后
   *   原样恢复——删它零收益纯断连。崩溃安全（审计 B3）：rm 前凭据先原子备份到树外
   *   `<specDir 根名>.local.yaml.bak`，成功后自动清理；恢复失败时从 .bak 兜底复制，
   *   兜底也失败则 .bak 留在现场供手工恢复（凭据不因覆盖中断永久丢失）。
   *
   * 快照语义（design §7.4）：主动拉取服务器**打包时刻**快照，无自动同步、无会话中
   * 刷新；daemon 模式任务/会话开始时按 latest_spec_version 自动取新（本方法不涉）。
   *
   * Best Effort：未连接平台静默跳过（本地合法状态）；网络/解包失败返回 ok:false 不抛。
   * @param {{force?: boolean, specDir?: string|null, signal?: AbortSignal}} [opts]
   *   force 整树覆盖；specDir 显式覆盖树根（--spec-dir 全局选项通道；缺省与 sync()
   *   同源：平台模式锚 specRoot，本地模式 cwd/.sillyspec）；signal 外部熔断
   * @returns {Promise<{ok: boolean, pulled: boolean, specDir?: string, specVersion?: string|null, reason?: string}>}
   */
  async pullSpecBundle(opts = {}) {
    const { force = false } = opts;
    const platform = this._getPlatform();
    if (!platform) {
      debugLog('[sync] 未连接平台（本地合法状态）；pullSpecBundle 跳过');
      return { ok: false, pulled: false, reason: '未连接平台' };
    }
    // 树根与 sync()/spec 树推送同源（BUG-01：平台模式必须锚 specRoot，勿硬编码 cwd/.sillyspec）
    const specDir = opts.specDir || safePlatformSpecDir(this.cwd) || join(this.cwd, '.sillyspec');

    // 覆盖守卫（daemon 同款）：非空且无 --force 拒绝——先于网络请求，本地不可逆动作前 fail-fast
    if (_dirHasContent(specDir) && !force) {
      return {
        ok: false, pulled: false, specDir,
        reason: `specDir 非空（${specDir}），拒绝整树覆盖；确认用平台快照替换本地请加 --force`,
      };
    }

    // 下载流式 tar（spec 树小，整只缓冲与 daemon getSpecBundle 同口径）。
    // 审计 B2：下载（含响应体读取）走 PULL_BUNDLE_TIMEOUT_MS 独立大口径——大树/慢网下
    // 10s 常规轮询口径必超时；仍尊重外部熔断 signal（两者 combine）。
    const bundleUrl = `${platform.url}/api/changes/-/spec-bundle`;
    let res;
    try {
      res = await fetch(bundleUrl, {
        headers: { Authorization: `Bearer ${platform.token}` },
        signal: combineSignals(opts.signal, PULL_BUNDLE_TIMEOUT_MS),
      });
    } catch (err) {
      // AbortSignal.timeout 到期抛 TimeoutError，外部 signal abort 抛 AbortError，两者都是超时/中断口径
      const why = (err.name === 'AbortError' || err.name === 'TimeoutError')
        ? `下载超时/中断 (${PULL_BUNDLE_TIMEOUT_MS / 1000}s 上限或外部熔断)`
        : err.message;
      console.warn(`[sync] GET ${bundleUrl} 请求失败: ${why}`);
      return { ok: false, pulled: false, specDir, reason: `拉取 spec bundle 失败: ${why}` };
    }
    if (!res.ok) {
      const why = res.status === 404
        ? '平台工作区尚无 spec 内容（HTTP 404，空 bundle）'
        : `HTTP ${res.status}`;
      console.warn(`[sync] GET ${bundleUrl} → ${res.status}`);
      return { ok: false, pulled: false, specDir, reason: `拉取 spec bundle 失败: ${why}` };
    }
    const specVersion = res.headers.get('x-spec-version');
    let tarBuf;
    try {
      tarBuf = Buffer.from(await res.arrayBuffer());
    } catch (err) {
      console.warn(`[sync] 读取 spec bundle 响应体失败: ${err.message}`);
      return { ok: false, pulled: false, specDir, reason: `读取 spec bundle 失败: ${err.message}` };
    }

    // 全量解析 + 穿越校验在 rm 之前（tar-slip 命中时本地原样保留）
    let entries;
    try {
      entries = _parseSpecTar(tarBuf);
    } catch (err) {
      console.warn(`[sync] spec bundle 无效: ${err.message}`);
      return { ok: false, pulled: false, specDir, reason: `spec bundle 无效: ${err.message}` };
    }

    // 覆盖语义：rm 整树（容忍不存在）→ 逐条目落盘（join 后 relative 双重校验再走一道）
    // local.yaml 唯一豁免（rm 前校验存在性并读出，解包落定后原样恢复 + 校验回存在）：
    // 本机连接凭据（platform/mcp 段含 shpsync token），服务端 bundle 恒排除它
    // （spec-sync.js UPLOAD_EXCLUDE_FILENAMES）——rm 整树删它零收益纯断连。恢复放在
    // 条目循环之后，即便异常 bundle 携带同名条目也以本地为准（凭据永不取自服务端）。
    //
    // 审计 B3 崩溃安全（三层）：rm 整树后凭据只剩内存 Buffer，任一步失败（条目写失败/
    // 恢复写失败——Windows EPERM·AV 锁·磁盘满）或进程崩溃即凭据永久丢失。三层防护：
    // ①rm 前先把内容原子写到树外 `<specDir 根名>.local.yaml.bak`（树内会被 rm 一并删掉，
    //   故放父目录）；②恢复主路径不变，失败时从 .bak 再兜底复制一次；③成功路径末尾
    //   清理 .bak（明文 token 不留第二份；顺带清历史失败残留）。
    // 防复活抑制（坑 spec-tree-file-resurrect，2026-10-16 下游实证）：progress 冲突/熔断
    // 窗口内本地删除的文件（删除 op 未上行成功，服务器清单仍含它）会在整树快照回放时被
    // 服务器旧内容写回=复活（幽灵任务卡 + 验证误报「文件未清理」）。抑制判据无状态现算：
    // 基线快照（.runtime/spec-sync-base.json = 上次成功同步时刻的本地文件全集，语义见
    // spec-sync.js BASE_SNAPSHOT）有、当前盘面无 = 本地删除，回放时跳过这些条目；删除 op
    // 后续上行成功 → 服务器清单不再含该路径 → bundle 不再携带 → 抑制面自然衰减。
    // 基线在下方 rm 时会被连带删除（bundle 恒不含 .runtime），故必须在 rm 前读取。
    // restoreDeleted: true = 用户显式意志优先，跳过抑制（恢复纯快照回放语义）。
    const suppressResurrect = new Set();
    const resurrectSkipped = []; // 被防复活抑制挡下的条目（suppressResurrect 命中面；try 外可见供返回值携带）
    if (!opts.restoreDeleted) {
      try {
        const baseRaw = JSON.parse(readFileSync(runtimeStatePath(join(specDir, '.runtime'), 'spec-sync-base.json'), 'utf8'));
        const baseHashes = baseRaw && typeof baseRaw.hashes === 'object' ? baseRaw.hashes : null;
        if (baseHashes) {
          for (const p of Object.keys(baseHashes)) {
            const rel = String(p).replace(/\\/g, '/').replace(/^\.\//, '');
            if (!rel || rel === 'local.yaml' || rel.startsWith('.runtime/')) continue;
            if (!existsSync(join(specDir, rel))) suppressResurrect.add(rel);
          }
        }
      } catch { /* 基线缺失/损坏 = 无抑制面（全新空环境全量回放，既有行为不变） */ }
    }

    const localYamlPath = join(specDir, 'local.yaml');
    const localYamlBakPath = join(dirname(specDir), `${basename(specDir)}.local.yaml.bak`);
    let localYamlSaved = null; // null = 本无此文件，无需恢复
    if (existsSync(localYamlPath)) {
      try {
        localYamlSaved = readFileSync(localYamlPath); // Buffer 字节级：注释/CRLF 原样
      } catch (err) {
        // fail-closed：读不出就无从恢复，继续 rm = 确定性丢凭据断连，宁可整单拒绝
        console.warn(`[sync] local.yaml 存在但读取失败，拒绝 --force 整树覆盖: ${err.message}`);
        return { ok: false, pulled: false, specDir, reason: `local.yaml 读取失败，已拒绝整树覆盖（防丢连接凭据）: ${err.message}` };
      }
      try {
        writeAtomicSync(localYamlBakPath, localYamlSaved);
        try { chmodSync(localYamlBakPath, 0o600); } catch { /* best-effort，同 local.yaml SEC-04 */ }
      } catch (err) {
        // 兜底都写不进（磁盘满等）：继续 rm = 凭据只剩内存一份，恢复再失败即永久丢失，拒绝整单
        console.warn(`[sync] local.yaml 备份写入失败，拒绝 --force 整树覆盖: ${err.message}`);
        return { ok: false, pulled: false, specDir, reason: `local.yaml 备份失败，已拒绝整树覆盖（防丢连接凭据）: ${err.message}` };
      }
    }
    // 2026-11-28-spec-downstream-write-arbitration FR-01/FR-03：整树 rm 之前先识别「本地有
    // 未同步改动」的文件并把内容读进内存——rm 后本地证据不存在，事后无法仲裁。解包时跳过
    // 这些路径、解包后原样写回（字节级），基线门禁放最前：force 旁路时零开销。
    const keptLocal = []; // [{ path, reason }]
    const keptContents = new Map(); // relPath → Buffer
    const KEEP_BUDGET_BYTES = 50 * 1024 * 1024; // 脏文件内存上限（超出转告警并放弃保留，防 OOM）
    if (opts.overwriteLocal !== true) {
      const baseHashesForPull = readBaseHashes(specDir);
      if (baseHashesForPull) {
        let budget = KEEP_BUDGET_BYTES;
        for (const rel of Object.keys(baseHashesForPull)) {
          const norm = String(rel).replace(/\\/g, '/').replace(/^\.\//, '');
          if (!norm || norm === 'local.yaml' || norm.startsWith('.runtime/')) continue;
          const abs = join(specDir, norm);
          if (!existsSync(abs)) continue;
          let guard;
          try {
            guard = shouldKeepLocal({ specDir, relPath: norm, baseHashes: baseHashesForPull, force: false });
          } catch { continue; }
          if (!guard.keep) continue;
          try {
            const buf = readFileSync(abs);
            if (buf.length > budget) {
              console.warn(`[sync] 待保留文件超出内存预算（累计 >${KEEP_BUDGET_BYTES / 1024 / 1024}MB），后续本地改动不再保留；请改用 --force 或先提交本地改动: ${norm}`);
              break;
            }
            budget -= buf.length;
            keptContents.set(norm, buf);
            keptLocal.push({ path: norm, reason: guard.reason });
          } catch { /* 读失败按不保留（与现状一致：被覆盖） */ }
        }
        if (keptLocal.length > 0) {
          const names = keptLocal.slice(0, 5).map((k) => `${k.path}（${KEEP_REASON_LABEL[k.reason] ?? k.reason}）`).join('、');
          console.warn(
            `⚠️ [sync] ${keptLocal.length} 个文件本地有未同步改动，整树拉取将保留它们不被覆盖：${names}${keptLocal.length > 5 ? ' 等' : ''}\n` +
            `   如确认以服务器为准：加 --force 重跑；或先提交/推送本地改动`
          );
        }
      }
    }
    try {
      rmSync(specDir, { recursive: true, force: true });
    } catch (err) {
      // Windows EPERM/EBUSY：整树内 .runtime/sillyspec.db 被运行中 daemon/CLI 持有时 rm 必失败
      //（本地树未被删除，可安全整单退出；.bak 留待下次成功覆盖时清理）
      const holdHint = err.code === 'EBUSY' || err.code === 'EPERM'
        ? '（可能被运行中的 daemon/CLI 持有 .runtime/sillyspec.db，请先停止相关进程再 --force）' : '';
      console.warn(`[sync] 删除本地 specDir 失败${holdHint}: ${err.message}`);
      return { ok: false, pulled: false, specDir, reason: `删除本地 specDir 失败${holdHint}: ${err.message}` };
    }
    try {
      let pulledFiles = 0;
      const crlfEntries = [];
      for (const e of entries) {
        _assertSafeTarName(e.name.replace(/\/+$/, ''), specDir);
        const relName = e.name.replace(/^\.\//, '').replace(/\\/g, '/');
        if (!e.isDir && suppressResurrect.has(relName)) {
          resurrectSkipped.push(relName); // 基线有、盘面无=本地删除：不从快照复活
          continue;
        }
        if (!e.isDir && keptContents.has(relName)) {
          continue; // FR-01：本地有未同步改动 → 跳过解包，解包后原样写回
        }
        const fullPath = join(specDir, e.name);
        if (e.isDir) {
          mkdirSync(fullPath, { recursive: true });
        } else {
          mkdirSync(dirname(fullPath), { recursive: true });
          writeFileSync(fullPath, e.data);
          pulledFiles++;
          if (e.data && e.data.length < 4 * 1024 * 1024) crlfEntries.push([e.name, e.data]); // CRLF 画像采样（超 4MB 大文件跳过采样，写入不受影响）
        }
      }
      // 防复活抑制可见（宁可吵不可静默复活）：被挡路径点名（截断防刷屏），出路指 --restore-deleted
      if (resurrectSkipped.length > 0) {
        console.warn(`⚠️ [sync] 防复活抑制：${resurrectSkipped.length} 个本地已删除文件未从快照恢复（基线有、盘面无=本地删除尚未上行成功；确要从快照恢复用 --restore-deleted）: ${resurrectSkipped.slice(0, 5).join(', ')}${resurrectSkipped.length > 5 ? ' 等' : ''}`);
      }
      // 批量写入留痕（2026-09-17 反馈⑥②法证收口）：整树解包=逐字节回放，他机 CRLF 内容
      // 原样落盘——审计行记 时间/触发面/文件数/CRLF 命中数（fail-open）。
      try {
        const { appendWriteAudit, detectCrlfFiles, WRITE_AUDIT_FILE_CAP } = await import('./write-audit.js');
        const crlfPaths = detectCrlfFiles(crlfEntries);
        appendWriteAudit(specDir, {
          via: 'pull-spec-bundle',
          files: pulledFiles,
          crlfPaths: crlfPaths.slice(0, WRITE_AUDIT_FILE_CAP),
          crlfCount: crlfPaths.length,
          force: opts.force === true,
          resurrectSkippedCount: resurrectSkipped.length,
          kept: keptLocal.length,
          keptPaths: keptLocal.map((k) => k.path).slice(0, WRITE_AUDIT_FILE_CAP),
        });
      } catch { /* 审计 fail-open */ }
      if (localYamlSaved !== null) {
        mkdirSync(specDir, { recursive: true }); // 空 bundle（零条目）时树根未被条目重建
        writeAtomicSync(localYamlPath, localYamlSaved); // fs-atomic 契约：hook/probe 并发读 local.yaml
        try { chmodSync(localYamlPath, 0o600); } catch { /* SEC-04 best-effort，同 writeLocalYamlRaw */ }
        if (!existsSync(localYamlPath)) throw new Error('local.yaml 恢复后校验缺失');
      }
      // FR-01/FR-03：被仲裁保留的本地文件原样写回（字节级），并回写基线为「本地当前 hash」
      // ——基线此时被 rm 连带删除，重建时把保留路径按本地内容记入，使其在下次同步里仍是
      // 「本地未改动」（内容与基线一致）而不是「本地脏」；但这并不掩盖本地改动：改动本身
      // 仍在盘面，随下一次 sync 正常上行。不写服务器 hash，避免 FR-03 的「记成已同步」。
      if (keptContents.size > 0) {
        for (const [rel, buf] of keptContents) {
          try {
            const abs = join(specDir, rel);
            mkdirSync(dirname(abs), { recursive: true });
            writeFileSync(abs, buf);
          } catch (err) {
            console.warn(`[sync] 保留文件写回失败（本地改动可能丢失）: ${rel}: ${err.message}`);
          }
        }
        try {
          const baseFile = runtimeStatePath(join(specDir, '.runtime'), 'spec-sync-base.json');
          const hashes = {};
          for (const [rel, buf] of keptContents) {
            hashes[rel] = createHash('sha256').update(buf).digest('hex');
          }
          mkdirSync(join(specDir, '.runtime'), { recursive: true });
          let merged = hashes;
          try {
            const oldBase = JSON.parse(readFileSync(baseFile, 'utf8'));
            if (oldBase && typeof oldBase.hashes === 'object') merged = { ...oldBase.hashes, ...hashes };
          } catch { /* 旧基线缺失 → 只记保留面 */ }
          writeFileSync(baseFile, JSON.stringify({ ts: Date.now(), hashes: merged }, null, 2) + '\n', 'utf8');
        } catch { /* 基线写失败只损失下次防回推精度 */ }
      }
      // ③ 成功路径：兜底使命完成，清理 .bak（force:true 容忍本就无 .bak 的路径）
      rmSync(localYamlBakPath, { force: true });
    } catch (err) {
      // ② 恢复兜底：主路径失败（条目写失败中断恢复 / 恢复自身失败）时从 .bak 再试一次，
      // 仍失败不掩盖——.bak 留在树外原处，用户可手工复制为 local.yaml（凭据不因本次失败丢失）
      if (localYamlSaved !== null && existsSync(localYamlBakPath)) {
        try {
          mkdirSync(specDir, { recursive: true });
          writeAtomicSync(localYamlPath, readFileSync(localYamlBakPath));
          try { chmodSync(localYamlPath, 0o600); } catch { /* best-effort */ }
        } catch { /* .bak 兜底也失败：保留 .bak 现场供手工恢复 */ }
        console.warn(`[sync] 连接凭据已备份于 ${localYamlBakPath}，恢复失败可手工复制为 local.yaml`);
      }
      console.warn(`[sync] 解压 spec bundle 失败: ${err.message}`);
      return { ok: false, pulled: false, specDir, reason: `解压 spec bundle 失败: ${err.message}` };
    }
    console.log(`[sync] 已拉取 spec 快照并解压到 ${specDir}${specVersion ? `（平台 spec_version: ${specVersion}，打包时刻快照非实时）` : ''}`);
    return { ok: true, pulled: true, specDir, specVersion, ...(resurrectSkipped.length > 0 ? { resurrectSkipped } : {}), ...(keptLocal.length > 0 ? { keptLocal } : {}) };
  }

  /**
   * spec 树 take-platform 落地（坑 spec-sync-conflict-no-take-platform，2026-09-03 用户实证
   * 「冲突没有接受服务器版本选项」）：拉平台整树 bundle（GET /changes/-/spec-bundle，与
   * pullSpecBundle 同端点同鉴权），但**只覆盖冲突文件列出的路径**——不整树替换，本会话/
   * 他端的其他本地改动不动。服务器已无该路径（远端删除）→ 删本地对应文件。
   *
   * 覆盖后同步刷新内容基线快照（spec-sync-base.json）中被覆盖路径的 hash：下次
   * syncSpecTree 的 dropFollowServerUpdates 判「本地未改动」不再回推——take-platform =
   * 服务器胜出，本地内容即服务器内容，回推同值无害但走基线豁免更干净。
   *
   * fail-closed：路径越界（../、绝对路径）逐条跳过计入 skipped 不中断其余；bundle 拉取/
   * 解析失败整体 ok:false（本地不动）。
   * @param {string} specDir spec 树根
   * @param {string[]} paths 冲突路径（POSIX 相对 specDir，来自冲突文件 conflicting_paths）
   * @returns {Promise<{ok: boolean, overwritten?: number, removed?: number, skipped?: string[], reason?: string}>}
   */
  async _takePlatformSpecPaths(specDir, paths, opts = {}) {
    const platform = this._getPlatform();
    if (!platform) return { ok: false, reason: '未连接平台（take-platform 需拉平台 bundle）' };
    if (!Array.isArray(paths) || paths.length === 0) return { ok: false, reason: '冲突文件缺 conflicting_paths，无可接受路径' };

    const bundleUrl = `${platform.url}/api/changes/-/spec-bundle`;
    let res;
    try {
      res = await fetch(bundleUrl, {
        headers: { Authorization: `Bearer ${platform.token}` },
        // 大树/慢网同 pullSpecBundle 口径（审计 B2），不与外部熔断组合（resolve 是用户显式动作）
        signal: AbortSignal.timeout(PULL_BUNDLE_TIMEOUT_MS),
      });
    } catch (err) {
      const why = (err.name === 'AbortError' || err.name === 'TimeoutError') ? `下载超时/中断（${PULL_BUNDLE_TIMEOUT_MS / 1000}s 上限）` : err.message;
      return { ok: false, reason: `拉取 spec bundle 失败: ${why}` };
    }
    if (!res.ok) {
      const why = res.status === 404 ? '平台工作区尚无 spec 内容（HTTP 404）' : `HTTP ${res.status}`;
      return { ok: false, reason: `拉取 spec bundle 失败: ${why}` };
    }
    let tarBuf;
    try { tarBuf = Buffer.from(await res.arrayBuffer()); }
    catch (err) { return { ok: false, reason: `读取 spec bundle 失败: ${err.message}` }; }
    let entries;
    try { entries = _parseSpecTar(tarBuf); }
    catch (err) { return { ok: false, reason: `spec bundle 无效: ${err.message}` }; }

    const serverFiles = new Map();
    for (const e of entries) {
      if (e.isDir || e.name === 'PLATFORM-BUNDLE.json') continue;
      serverFiles.set(e.name.replace(/^\.\//, ''), e.data);
    }

    const normalized = [...new Set(paths.map((p) => String(p).replace(/\\/g, '/')).filter(Boolean))];
    let overwritten = 0;
    let removed = 0;
    const skipped = [];
    const writtenEntries = []; // [path, data] 对——写后审计 CRLF 画像用（2026-09-17 反馈⑥②法证收口）
    // 2026-11-28-spec-downstream-write-arbitration FR-01：本地优先仲裁——本地自上次同步后
    // 改过的路径不被服务器版本（可能是他端旧副本）覆盖；保留路径同时不刷基线（FR-03）。
    const baseHashes = readBaseHashes(specDir);
    const keptLocal = [];
    for (const p of normalized) {
      try {
        _assertSafeTarName(p, specDir);
        const data = serverFiles.get(p);
        if (data !== undefined) {
          const guard = shouldKeepLocal({ specDir, relPath: p, baseHashes, force: opts.force === true });
          if (guard.keep) {
            keptLocal.push({ path: p, reason: guard.reason });
            continue;
          }
          const full = join(specDir, p);
          mkdirSync(dirname(full), { recursive: true });
          writeFileSync(full, data);
          overwritten++;
          writtenEntries.push([p, data]);
        } else if (existsSync(join(specDir, p))) {
          // 服务器已无该文件（远端删除）→ 接受服务器 = 删本地
          rmSync(join(specDir, p), { force: true });
          removed++;
        }
      } catch {
        skipped.push(p);
      }
    }

    // 批量写入留痕（2026-09-17 用户反馈⑥②法证收口）：take-platform 是「单命令批量整文件
    // 重写 + 逐字节保留来源行尾」的回放面——他机 CRLF 内容会原样落盘且事后无任何日志可查
    // （console 打印即蒸发，实证只能靠 mtime 考古）。落一条审计行：时间/触发面/文件集/CRLF
    // 命中。fail-open：审计失败不影响覆盖结果。
    try {
      const { appendWriteAudit, detectCrlfFiles, WRITE_AUDIT_FILE_CAP } = await import('./write-audit.js');
      const crlfPaths = detectCrlfFiles(writtenEntries);
      if (crlfPaths.length > 0) {
        console.warn(`⚠️ [sync] take-platform 覆盖的 ${crlfPaths.length} 个文件内容为 CRLF 行尾（他机编辑器产物按字节回放，本仓自产文件一律 LF）——git add 时 autocrlf 会提示转换，属预期：${crlfPaths.slice(0, 5).join('、')}${crlfPaths.length > 5 ? ' 等' : ''}（明细见 .runtime/write-audit.jsonl）`);
      }
      appendWriteAudit(specDir, {
        via: 'platform-resolve-take-platform',
        overwritten, removed,
        kept: keptLocal.length,
        keptPaths: keptLocal.map((k) => k.path).slice(0, WRITE_AUDIT_FILE_CAP),
        files: writtenEntries.map(([p]) => p).slice(0, WRITE_AUDIT_FILE_CAP)
          .concat(writtenEntries.length > WRITE_AUDIT_FILE_CAP ? [`…+${writtenEntries.length - WRITE_AUDIT_FILE_CAP}`] : []),
        crlfPaths: crlfPaths.slice(0, WRITE_AUDIT_FILE_CAP),
        crlfCount: crlfPaths.length,
      });
    } catch { /* 审计 fail-open */ }

    if (keptLocal.length > 0) {
      const names = keptLocal.slice(0, 5).map((k) => `${k.path}（${KEEP_REASON_LABEL[k.reason] ?? k.reason}）`).join('、');
      console.warn(
        `⚠️ [sync] ${keptLocal.length} 个文件本地有未同步改动，已保留未覆盖（服务器版本可能落后于本地）：${names}${keptLocal.length > 5 ? ' 等' : ''}\n` +
        `   如确认以服务器为准：sillyspec resolve … 后带 --force 重跑，或先提交/推送本地改动` +
        `（明细: .runtime/write-audit.jsonl）`
      );
    }

    // 基线快照刷新（best-effort）：被覆盖路径回写当前盘面 hash（= 服务器内容 hash）、被删
    // 路径移除条目——下次同步这些路径按「本地未改动」豁免回推（take-platform 语义闭环）。
    // FR-03：被仲裁保留的路径**不**刷新（否则本地改动被记成「已同步」，后续同步视为未改动
    // 而永久丢失）——保留路径的基线条目维持原值；原基线无该条目则继续无条目。
    try {
      const baseFile = runtimeStatePath(join(specDir, '.runtime'), 'spec-sync-base.json');
      let base = null;
      try { base = JSON.parse(readFileSync(baseFile, 'utf8')); } catch { base = null; }
      const hashes = base && typeof base.hashes === 'object' ? base.hashes : {};
      const keptSet = new Set(keptLocal.map((k) => k.path));
      for (const p of normalized) {
        if (keptSet.has(p)) continue; // 保留路径不重置基线（FR-03）
        try { hashes[p] = createHash('sha256').update(readFileSync(join(specDir, p))).digest('hex'); }
        catch { delete hashes[p]; }
      }
      mkdirSync(join(specDir, '.runtime'), { recursive: true });
      writeFileSync(baseFile, JSON.stringify({ ts: Date.now(), hashes }, null, 2) + '\n', 'utf8');
    } catch { /* 快照失败只损失下次的防回推精度，覆盖结果本身已成立 */ }

    // 确认基线推进（2026-12-28-mm-t4-sync-client FR-07）：被覆盖路径写入确认基线
    // （hash=实际落盘内容哈希，version 优先取冲突记录 server_versions[path] 缺失 null，
    // source=take-platform）；被删路径移除条目；保留路径（keptLocal）不动基线。
    try {
      const cb = loadConfirmedBaseline(specDir);
      const entries = cb.valid ? { ...cb.entries } : {};
      const confirmedAt = new Date().toISOString();
      const serverVersions = opts.serverVersions && typeof opts.serverVersions === 'object' ? opts.serverVersions : {};
      const keptSet = new Set(keptLocal.map((k) => k.path));
      const writtenPaths = new Set(writtenEntries.map(([p]) => p));
      let changed = false;
      for (const [p] of writtenEntries) {
        let hash;
        try { hash = createHash('sha256').update(readFileSync(join(specDir, p))).digest('hex'); } catch { hash = null; }
        if (!hash) continue;
        entries[p] = {
          hash,
          version: Number.isInteger(serverVersions[p]) ? serverVersions[p] : null,
          confirmed_at: confirmedAt,
          source: 'take-platform',
        };
        changed = true;
      }
      for (const p of normalized) {
        if (keptSet.has(p) || writtenPaths.has(p)) continue;
        if (Object.prototype.hasOwnProperty.call(entries, p)) {
          delete entries[p];
          changed = true;
        }
      }
      if (changed) saveConfirmedBaseline(specDir, { entries });
    } catch { /* 基线失败只损失确认精度，覆盖结果本身已成立 */ }

    return { ok: true, overwritten, removed, skipped, keptLocal };
  }

  /**
   * 冲突解决三选一（task-13 / D-002 / D-010 / D-013 / FR-05）。
   * 读 task-12 写的 sync-conflict-<change>.json，按 mode 处理后必清冲突文件防累积（R-04 / constraints）。
   *
   * 三种语义（design 生命周期契约表）：
   * - keep-local：本地 DB 不变，仅把 last_synced_platform_ts（base_ts）推进到平台 last_pushed_at
   *   （表示「已知平台最新，本地为准」），用户后续手动 platform sync push 本地。
   * - take-platform：用冲突文件存的 platform_progress 调 import() 覆盖本地（保隔离状态，D-013 重置脏度）。
   * - abort：本地 DB 与 base_ts 均不变，仅清冲突文件（放弃本次同步）。
   *
   * 无冲突文件 → ok:false resolved:false（index.js 据此提示「无可解决冲突」）。
   * 绝不字段级 auto-merge（D-002）。
   * @param {string} changeName
   * @param {'keep-local'|'take-platform'|'abort'} mode
   * @returns {Promise<{ok: boolean, resolved: boolean, mode?: string, reason: string}>}
   */
  async resolve(changeName, mode, opts = {}) {
    const cf = this.readConflictFile(changeName);
    const specCf = this.readSpecConflictFile(changeName);
    if (!cf && !specCf) {
      // 坑 platform-sync-progress-rollback-and-db-corruption 坑1②（2026-09-08 实证）：回滚环
      // 中间态——冲突文件已被某次常规同步静默清除，但 DB 的 base_ts 仍落后，keep-local
      // 找不到裁决目标被拒（「无可解决冲突」），恢复序列被迫走人肉 SQL。显式出口：keep-local
      // 在无冲突文件时降级为「无冲突强推」——拉平台 last_pushed_at 推进 base_ts（与有冲突
      // 路径同款 MAX/COALESCE 单调 SQL）+ 自动重推闭环，等价完成裁决意图。take-platform
      // 依赖冲突文件里的 platform_progress 快照，无文件时仍拒绝（无可覆盖源）。
      if (mode !== 'keep-local') {
        return { ok: false, resolved: false, reason: `无可解决冲突: ${changeName}（无 sync-conflict / spec-sync-conflict 文件）` };
      }
      const platform = this._getPlatform();
      if (!platform) {
        return { ok: false, resolved: false, reason: `无可解决冲突且未连接平台: ${changeName}——keep-local 无冲突强推需拉平台 last_pushed_at` };
      }
      let pushedAt = null;
      try {
        const res = await fetchJson(
          `${platform.url}/api/changes/${encodeURIComponent(changeName)}/progress`,
          { headers: { Authorization: `Bearer ${platform.token}` } },
        );
        pushedAt = (res && res.last_pushed_at) || null;
      } catch { /* 拉取失败按 null：仅跳过 base_ts 推进，重推仍可尝试 */ }
      if (pushedAt) {
        try {
          const { ProgressManager } = await import('./progress.js');
          const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
          const db = pm._ensureDB(this.cwd).getDb();
          db.prepare('UPDATE changes SET last_synced_platform_ts = MAX(COALESCE(?, last_synced_platform_ts), COALESCE(last_synced_platform_ts, ?)) WHERE name = ?')
            .run(pushedAt, pushedAt, changeName);
        } catch (err) {
          return { ok: false, resolved: false, reason: `无冲突 keep-local 推进 base_ts 失败: ${err.message}` };
        }
      }
      let repush = null;
      try {
        repush = await this.sync(changeName, { fromResolve: true });
      } catch (err) {
        debugLog(`[sync] 无冲突 keep-local 重推异常: ${changeName}: ${err.message}`);
      }
      if (repush && repush.synced === 1) {
        return { ok: true, resolved: true, mode: 'keep-local-noconflict', reason: '无冲突显式 keep-local：base_ts 已对齐平台最新，本地已重推——回滚环收敛出口' };
      }
      if (repush && repush.conflict) {
        return { ok: true, resolved: true, mode: 'keep-local-noconflict', reason: '无冲突显式 keep-local：base_ts 已推进；重推被拒（平台刚又有更新，已落冲突文件）——再跑一次 resolve --keep-local 即可' };
      }
      return { ok: true, resolved: true, mode: 'keep-local-noconflict', reason: '无冲突显式 keep-local：base_ts ' + (pushedAt ? '已推进' : '未获取（平台拉取失败）') + '；重推未成功（未连接/网络），请手动 sillyspec platform sync --change ' + changeName };
    }
    const platformPushedAt = (cf && cf.platform_last_pushed_at) || null;

    // HUB-08：resolve 同时管辖进度冲突（sync-conflict-*）与 spec 树冲突（spec-sync-conflict-*），
    // 各自产出 outcome 后合并返回；abort 统一清两类标记。
    let progressOutcome = null;
    if (mode === 'keep-local' && cf) {
      // base_ts 推进到平台最新 last_pushed_at；本地 DB 不 import（用户本地为准，后续手动 push）。
      // MAX() 单调防回退（坑 2026-08-19-resolve-keep-local-base-ts-rollback）：冲突文件是历史快照，
      // 其 platform_last_pushed_at 可能早于 DB 已由后续成功 push 回填的 base_ts——无条件覆盖会把
      // base_ts 拉回过去，下次 sync 立即撞 409 再落冲突文件（恢复时实测二轮才收敛）。
      // COALESCE 防 NULL：SQLite 标量 MAX(x, NULL) 恒 NULL，首同步前 base_ts NULL 应直取平台 ts。
      try {
        const { ProgressManager } = await import('./progress.js');
        const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
        const db = pm._ensureDB(this.cwd).getDb();
        // 参数侧同样 COALESCE（坑 keep-local-base-ts-null-param）：SQLite 标量 MAX() 任一参数
        // 为 NULL 即返回 NULL——冲突文件 platform_last_pushed_at 为 null 时 MAX(NULL, 旧值)
        // 会把已回填的 base_ts 清空，恰好违背本注释的单调防回退意图。
        db.prepare('UPDATE changes SET last_synced_platform_ts = MAX(COALESCE(?, last_synced_platform_ts), COALESCE(last_synced_platform_ts, ?)) WHERE name = ?')
          .run(platformPushedAt, platformPushedAt, changeName);
      } catch (err) {
        return { ok: false, resolved: false, reason: `keep-local 更新 base_ts 失败: ${err.message}` };
      }
      this.clearConflictFile(changeName);
      // 自动重推闭环（坑 2026-08-19-platform-sync-base-ts-silent-conflict 收尾侧）：keep-local 语义 =
      // 本地为准，必然收尾是把本地推上平台。此前停在「后续请手动 platform sync」——忘了推，
      // 期间他人再推 → 下次自动同步又 409 落冲突文件（「冲突再现」的根源之一）。resolve 成功即
      // 自动 push 一次闭环；真撞上外来更新时软提示（fromResolve 抑制新冲突文件——冲突文件代表
      // 待人工三选一的未决状态，用户刚做完选择，下次常规同步按新 base 重新判定）。
      let repush = null;
      try {
        repush = await this.sync(changeName, { fromResolve: true });
      } catch (err) {
        debugLog(`[sync] keep-local 自动重推异常（不阻断 resolve 结果）: ${changeName}: ${err.message}`);
      }
      if (repush && repush.synced === 1) {
        progressOutcome = { ok: true, resolved: true, reason: '保留本地，并已自动推送平台——冲突闭环，无需再手动 sync' };
      } else if (repush && repush.conflict) {
        progressOutcome = { ok: true, resolved: true, reason: '保留本地，base_ts 已推进；自动重推被拒（平台在裁决期间又有更新），下次常规同步将重新判定' };
      } else {
        progressOutcome = { ok: true, resolved: true, reason: '保留本地，base_ts 已推进；自动重推未成功（未连接/网络），请手动 sillyspec platform sync --change ' + changeName };
      }
    }

    if (mode === 'take-platform' && cf) {
      // 用冲突文件的 platform_progress 调 import 覆盖本地（保隔离：import 不覆盖 isolation_*）。
      // fail-closed（坑 take-platform-empty-import）：缺 platform_progress 时必须直接返回——
      // { ...null } 展开为 {}，import 会照常跑完整事务（DELETE stages 后按空 JSON 重建 =
      // 清空本地进度），返回值却报 ok:false「未执行」，用户以为无事发生实则数据已丢。
      if (!cf.platform_progress) {
        return { ok: false, resolved: false, reason: '冲突文件缺 platform_progress，无法 take-platform（建议先 platform pull）' };
      }
      try {
        const { ProgressManager } = await import('./progress.js');
        const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
        pm.import(this.cwd, { ...cf.platform_progress, pushed_at: platformPushedAt || new Date().toISOString() }, changeName);
      } catch (err) {
        progressOutcome = { ok: false, resolved: false, reason: `take-platform import 失败: ${err.message}` };
      }
      if (progressOutcome === null) {
        this.clearConflictFile(changeName);
        progressOutcome = { ok: true, resolved: true, reason: '已用平台进度覆盖本地' };
      }
    }

    // ── spec 树冲突处置（HUB-08）──
    let specOutcome = null;
    if (specCf && mode === 'keep-local') {
      // keep-local = 本地胜出：重新 GET 清单重定 base 后 POST 本地内容（last-writer-wins），
      // 成功清冲突文件闭环；仍冲突（平台又有更新）保留文件待下次裁决。
      // forcePush（坑 quicksync-conflict-granularity）：用户显式裁决后本地意志高于
      // 「未改动跟随服务器」语义——强制重推不得被内容基线/mtime 防回推过滤削掉。
      try {
        const r = await syncSpecTree(safePlatformSpecDir(this.cwd) || join(this.cwd, '.sillyspec'), this._getPlatform(), changeName, { forcePush: true });
        if (!r.conflict) {
          this.clearSpecConflictFile(changeName);
          specOutcome = { ok: true, resolved: true, reason: 'spec 树已以本地为准重定基线重推，冲突闭环' };
        } else {
          specOutcome = { ok: true, resolved: false, reason: 'spec 树重推仍冲突（平台在裁决期间又有更新），冲突文件保留待下次裁决' };
        }
      } catch (err) {
        specOutcome = { ok: false, resolved: false, reason: `spec 树重推异常: ${err.message}` };
      }
    } else if (specCf && mode === 'take-platform') {
      // spec 树 take-platform（坑 spec-sync-conflict-no-take-platform，2026-09-03 用户实证反馈
      // 「冲突没有接受服务器版本选项」）：平台已有 CLI 可用的整树下载端点（GET /changes/-/
      // spec-bundle，X2 task-08）——拉 bundle 只覆盖冲突文件列出的路径（不整树替换，本地其他
      // 改动不动），基线快照同步刷新防回推，清冲突文件闭环。此前 fail-closed 报「平台无文件
      // 下载端点」是端点落地前的旧事实。
      try {
        const specDir = safePlatformSpecDir(this.cwd) || join(this.cwd, '.sillyspec');
        const paths = Array.isArray(specCf.conflicting_paths) && specCf.conflicting_paths.length > 0
          ? specCf.conflicting_paths
          : Object.keys(specCf.server_versions || {});
        const r = await this._takePlatformSpecPaths(specDir, paths, { force: opts.force === true, serverVersions: specCf.server_versions || {} });
        if (r.ok) {
          this.clearSpecConflictFile(changeName);
          const skippedNote = r.skipped && r.skipped.length > 0
            ? `，${r.skipped.length} 个路径异常跳过（${r.skipped.slice(0, 3).join(', ')}${r.skipped.length > 3 ? ' 等' : ''}）`
            : '';
          const keptNote = r.keptLocal && r.keptLocal.length > 0
            ? `，${r.keptLocal.length} 个文件因本地有未同步改动已保留未覆盖（${r.keptLocal.slice(0, 3).map((k) => k.path).join(', ')}${r.keptLocal.length > 3 ? ' 等' : ''}；确认以服务器为准请加 --force）`
            : '';
          specOutcome = {
            ok: true, resolved: true,
            reason: `spec 树已接受服务器版本：覆盖 ${r.overwritten} 个冲突文件${r.removed > 0 ? `、删除 ${r.removed} 个（服务器已删）` : ''}${skippedNote}${keptNote}`,
          };
        } else {
          specOutcome = { ok: false, resolved: false, reason: `spec 树 take-platform 失败: ${r.reason}（可重试；或手动对齐本地文件后 --keep-local）` };
        }
      } catch (err) {
        specOutcome = { ok: false, resolved: false, reason: `spec 树 take-platform 异常: ${err.message}` };
      }
    }

    // ── abort：两类标记一并清（本地 DB 与文件均不变，下次 push/pull 重新检测）──
    if (mode === 'abort') {
      if (cf) this.clearConflictFile(changeName);
      if (specCf) this.clearSpecConflictFile(changeName);
      return { ok: true, resolved: true, mode: 'abort', reason: '放弃本次同步，本地不变' };
    }

    if (mode !== 'keep-local' && mode !== 'take-platform') {
      return { ok: false, resolved: false, reason: `未知 resolve 模式: ${mode}（--keep-local / --take-platform / --abort）` };
    }

    // ── 合并两类冲突的处置结果 ──
    const outcomes = [progressOutcome, specOutcome].filter(Boolean);
    if (outcomes.length === 0) {
      return { ok: false, resolved: false, reason: `无可解决冲突: ${changeName}` };
    }
    return {
      ok: outcomes.every((o) => o.ok),
      resolved: outcomes.every((o) => o.resolved),
      mode,
      reason: outcomes.map((o) => o.reason).join('；'),
    };
  }

  /**
   * 扫描 .runtime/sync-conflict-*.json 列出未决冲突（task-14 / D-002 / D-010 / FR-05）。
   * 只读 + 容错：损坏文件跳过不崩（constraints）。供 collectStatus / platform status 展示。
   * @returns {Array<{change: string, created_at: string|null, path: string}>}
   */
  listConflictFiles() {
    const specDir = safePlatformSpecDir(this.cwd);
    if (!specDir) return [];
    const runtimeDir = join(specDir, '.runtime');
    if (!existsSync(runtimeDir)) return [];
    // 2026-10-18 布局分层：冲突文件落 state/；根目录扫描保留旧布局兜底
    let files = [];
    for (const dir of [join(runtimeDir, 'state'), runtimeDir]) {
      try { files.push(...readdirSync(dir)); } catch { /* 可选层缺失跳过 */ }
    }
    const conflicts = [];
    // HUB-08：同时扫描进度冲突（sync-conflict-*）与 spec 树冲突（spec-sync-conflict-*），
    // type 字段供 status 展示与 resolve 分流
    for (const f of files) {
      let prefix = null;
      if (f.startsWith('sync-conflict-') && f.endsWith('.json')) prefix = 'sync-conflict-';
      else if (f.startsWith('spec-sync-conflict-') && f.endsWith('.json')) prefix = 'spec-sync-conflict-';
      else continue;
      const type = prefix === 'sync-conflict-' ? 'progress' : 'spec-tree';
      const filePath = existsSync(runtimeStatePath(runtimeDir, f)) ? runtimeStatePath(runtimeDir, f) : join(runtimeDir, f);
      try {
        const cf = JSON.parse(readFileSync(filePath, 'utf8'));
        conflicts.push({
          change: cf.change || f.replace(/^spec-sync-conflict-|^sync-conflict-/, '').replace(/\.json$/, ''),
          created_at: cf.created_at || null,
          path: filePath,
          type,
        });
      } catch {
        // 损坏文件跳过不崩（constraints：容错）
      }
    }
    return conflicts;
  }

  /**
   * 扩展 status（task-14 / FR-05）：连接信息 + 落后标记 + 未决冲突列表。
   * 只读展示，不修改任何进度（constraints）。未连接返回 base.status（connected:false，behind/conflicts 空）。
   * 连接时调 pullList（轻量 GET）拿平台各 change last_pushed_at，比对本地 last_synced_platform_ts
   * 标记本地可能落后；扫描 sync-conflict-*.json 列未决冲突。网络失败 listFailed=true 不崩。
   * @returns {Promise<{connected: boolean, url?: string, lastSync?: string|null, behind: Array<object>, conflicts: Array<object>, listFailed: boolean}>}
   */
  async collectStatus() {
    const base = this.status();
    if (!base.connected) {
      return { ...base, behind: [], conflicts: [], listFailed: false };
    }
    const behind = [];
    let listFailed = false;
    const list = await this.pullList();
    if (list.ok) {
      for (const ch of list.changes) {
        const name = typeof ch === 'string' ? ch : ch.name;
        if (!name) continue;
        const platformPushedAt = (typeof ch === 'object' && (ch.last_pushed_at || ch.last_active)) || null;
        if (!platformPushedAt) continue;
        let localSynced = null;
        try {
          const { ProgressManager } = await import('./progress.js');
          const pm = new ProgressManager({ specDir: safePlatformSpecDir(this.cwd) });
          const row = pm._ensureDB(this.cwd).getDb().prepare('SELECT last_synced_platform_ts FROM changes WHERE name = ?').get(name);
          if (row) localSynced = row.last_synced_platform_ts;
        } catch {
          // 本地无该 change 记录 / DB 不可达 → 不算落后，跳过
        }
        // 仅本地有同步基准（last_synced_platform_ts）且平台更新晚于本地 → 落后
        if (localSynced && platformPushedAt > localSynced) {
          behind.push({ name, local_synced: localSynced, platform_pushed_at: platformPushedAt });
        }
      }
    } else {
      listFailed = true;
    }
    const conflicts = this.listConflictFiles();
    return { ...base, behind, conflicts, listFailed };
  }
}

// ── CLI 入口函数 ──

/**
 * 便捷函数导出 — 供 index.js 直接调用（platform 子命令分发生在 index.js case 'platform'）。
 * HUB-10：原此处另有内嵌 syncModule(args) CLI 分发死代码（全仓零调用、参数形态/子命令面与
 * index.js 实际分叉——位置参数 token、缺 pull/resolve/pointer、多余 approval/check-approval），
 * 误导维护者改错地方，已删除。
 */
export async function connect(url, token, cwd) {
  return new SyncManager(cwd).connect(url, token);
}

export async function disconnect(cwd, opts = {}) {
  return new SyncManager(cwd).disconnect(opts);
}

export async function sync(changeName, cwd, opts) {
  return new SyncManager(cwd).sync(changeName, opts);
}

// manual=true：本导出对应 CLI platform sync-docs 手动命令（index.js platform 分支唯一调用方），
// 四件套缺失打 warn；sync() 内的自动顺带推走 SyncManager 实例方法默认 auto（ql-20260818-008）
export async function syncDocuments(changeName, cwd) {
  return new SyncManager(cwd).syncDocuments(changeName, { manual: true });
}

export async function checkApproval(changeName, cwd) {
  return new SyncManager(cwd).checkApproval(changeName);
}

// task-11 / D-006 / D-009 / FR-03：手动 pull 便捷导出（index.js platform pull 子命令用，
// 与自动 triggerPull 共用 SyncManager.pull 实例方法，行为一致）
export async function pull(changeName, opts, cwd) {
  return new SyncManager(cwd).pull(changeName, opts);
}

// 两级 pull 第一级（轻量 change 列表），platform pull 无 --change 时先拉列表再按需 pull
export async function pullList(cwd) {
  return new SyncManager(cwd).pullList();
}

// X2（task-14 / FR-07 / FR-08）：spec 整树快照拉取便捷导出（index.js 顶层 pull --spec 命令用，
// 与 SyncManager.pullSpecBundle 实例方法共用实现）。快照语义见实例方法 docstring（design §7.4）。
export async function pullSpecBundle(cwd, opts) {
  return new SyncManager(cwd).pullSpecBundle(opts);
}

// task-13 / D-002 / D-010 / D-013 / FR-05：冲突解决三选一（index.js platform resolve 子命令用）
// 2026-11-28-spec-downstream-write-arbitration：透传 opts（take-platform 的 --force 仲裁旁路）。
export async function resolve(changeName, mode, cwd, opts = {}) {
  return new SyncManager(cwd).resolve(changeName, mode, opts);
}

// task-14 / FR-05：扩展 status（连接信息 + 落后标记 + 未决冲突列表），index.js platform status 用
export async function collectStatus(cwd) {
  return new SyncManager(cwd).collectStatus();
}

// 未决冲突文件列表便捷导出（index.js platform resolve 参数解析/报错兜底用，只读）
export function listConflictFiles(cwd) {
  return new SyncManager(cwd).listConflictFiles();
}

// ql-20260818-011：quick 会话专用 spec 树同步入口。quick-<hex8> 会话按设计无
// changes/<name>/ 实体目录，progress/四件套上行对它是孤儿数据（平台变更中心按磁盘
// change_key join 永不命中），但 spec 树增量（QUICKLOG/模块文档的上行通道）以服务器
// 清单为锚做全树 diff，与变更目录无关——triggerSync 对 quick 会话降级只调本函数，
// 不走 sync()（后者第二道 existsSync 门会以「变更不存在」提前 return）。
// 未连接平台 → {synced: 0} 静默（本地合法状态，与 syncSpecTree 内部口径一致）。
// 2026-10-11-sync-conflict-tri-fix FR-03：changeName=null 是合法形态——CLI 手动
// 全树同步入口（platform sync 无 --change）经此走全树 diff；冲突归由 syncSpecTree
// 内部 attributeChangeLabel 按路径归因（单一变更名或 'full-tree'）。
export async function syncSpecTreeOnly(changeName, cwd, opts = {}) {
  const sm = new SyncManager(cwd);
  const platform = sm._getPlatform();
  if (!platform) return { synced: 0 };
  // 树根与 sync() 内链式推送同源（BUG-01：平台模式必须锚 specRoot，防本地空树触发全量 delete）
  return syncSpecTree(safePlatformSpecDir(cwd) || join(cwd, '.sillyspec'), platform, changeName, { signal: opts.signal });
}

/**
 * 平台连接预判（run/bg-sync.js 父侧 spawn 前的免开销短路）：与 _getPlatform 同源判据
 * 的布尔化——env 两键齐全，或 cwd/.sillyspec/local.yaml platform 段带 url+token。
 * 未连接时不为一次注定 no-op 的同步 spawn 后台子进程（本地独立用户零开销零行为变化）。
 * 只做连接性预判不携带凭据：子进程自行经 _getPlatform 取全量配置（判据同源必一致）。
 */
export function peekPlatformConnected(cwd, opts = {}) {
  return Boolean(readPlatformConfig(cwd, opts));
}

// TBD-hub-api: approve/reject 端点路径与请求体以 SillyHub 仓库实际 API 为准；
// 对齐时只改本函数（_submitApproval），无需动 approve/reject 入口。
/**
 * 向平台提交审批决定（approve/reject 共用）。
 *
 * 显式用户/daemon 动作：网络/平台失败必须可见（decisions.md D-006@v1）——
 * 与 best-effort 的 sync 不同，此处失败打 error 并置 process.exitCode = 1。
 *
 * @param {string} cwd - 工作目录
 * @param {string} changeName - 变更名称
 * @param {'approved'|'rejected'} decision - 审批决定
 * @param {string|null} reason - rejected 时的原因（approved 时忽略）
 * @returns {Promise<boolean>} 是否成功
 */
async function _submitApproval(cwd, changeName, decision, reason = null) {
  const sm = new SyncManager(cwd);
  const platform = sm._getPlatform();
  if (!platform) {
    console.error('❌ 未连接平台，请先 sillyspec platform connect');
    process.exitCode = 1;
    return false;
  }

  if (!changeName) {
    console.error('❌ 审批需要指定变更名称 (changeName)');
    process.exitCode = 1;
    return false;
  }

  // TBD-hub-api: 端点路径/body 以 SillyHub 实际 API 为准，对齐时只改此处
  const approvalUrl = `${platform.url}/api/changes/${encodeURIComponent(changeName)}/approval`;
  const body = decision === 'rejected'
    ? { decision: 'rejected', reason }
    : { decision: 'approved' };

  const result = await fetchJson(approvalUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${platform.token}`,
    },
    body: JSON.stringify(body),
  });

  // fetchJson 在非 2xx / 网络错 / 超时 / 非 JSON 时返回 null
  if (result === null) {
    console.error(`❌ 审批请求失败 (${changeName} → ${decision})，详情见上方 [sync] 警告`);
    process.exitCode = 1;
    return false;
  }

  // HTTP 成功后更新本地 approvals 表（HTTP 已成功是主要目标，落库失败只 warn 不阻断）
  try {
    const { ProgressManager } = await import('./progress.js');
    const pm = new ProgressManager({ specDir: safePlatformSpecDir(cwd) });
    pm._updateApprovalStatus(cwd, changeName, decision, reason);
  } catch (err) {
    console.warn(`[sync] 更新本地审批状态失败 (${changeName}): ${err.message}`);
  }

  if (decision === 'approved') {
    console.log(`✅ 已批准变更 ${changeName}`);
  } else {
    console.log(`✅ 已拒绝变更 ${changeName}${reason ? `（原因: ${reason}）` : ''}`);
  }
  return true;
}

export async function approve(changeName, cwd) {
  return _submitApproval(cwd, changeName, 'approved');
}

export async function reject(changeName, reason, cwd) {
  return _submitApproval(cwd, changeName, 'rejected', reason);
}

export async function status(cwd) {
  const sm = new SyncManager(cwd);
  const st = sm.status();
  if (!st.connected) {
    console.log('平台: 未连接');
  } else {
    console.log(`平台: ${st.url}`);
    console.log(`上次连接: ${st.lastSync || '未知'}`);
  }
}
