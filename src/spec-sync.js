/**
 * CLI 直跑 spec 文件增量同步模块。
 *
 * Change 2026-08-17-spec-file-incremental-sync：daemon↔后端已有增量同步协议，但 CLI
 * 直跑场景（本地 agent 直接跑 sillyspec 无 daemon）只有四件套直推到 documents 列。
 * 本模块补齐 CLI 直跑的文件树增量同步：以服务器清单为锚，walk/hash/diff 后只推送
 * 变化文件（add/update/delete/rename），无差异时短路不发请求。
 *
 * 复用 daemon 已验证的排除口径（UPLOAD_EXCLUDE_TOP_BASE / UPLOAD_PRUNE_NAMES_BASE），
 * 与 daemon 共用同一套清单语义（base_version 乐观锁、conflict 提示但不阻塞）。
 *
 * 并行会话 fail-closed 护栏（computeSpecOps 空树/changes 整删守卫 + filterStaleUpdates
 * 旧副本回推守卫）：共享同一平台工作空间的多会话/多机场景下，错锚或滞后本地的破坏性
 * ops（整删 changes/、旧版内容回推）在发出前拦下——服务器侧一旦被破坏会经同步链路
 * 落地回各端本地（2026-08-26/27 两次实证）。
 */

import { createHash, randomUUID } from 'crypto';
import { timedAsync } from './timing.js';
import { existsSync, readdirSync, readFileSync, statSync, mkdirSync, writeFileSync, unlinkSync, rmSync } from 'fs';
import { join, relative, sep } from 'path';
import { bindSyncNoiseRoot, syncConnectionWarn, isConnectionClassStatus, noteSyncSuccess } from './sync-noise.js';
import { runtimeStatePath } from './runtime-paths.js';
import { writeAtomicSync } from './fs-atomic.js';
// 客户端确认基线状态机（2026-12-28-mm-t4-sync-client）：确认基线三方路径 + 逐项回执 + 协议 seam
import {
  loadConfirmedBaseline,
  saveConfirmedBaseline,
  computeClientOps,
  reconcileVersionsFromManifest,
  applyReceipt,
  parseReceipt,
  legacyReceipt,
  toProtocolPayload,
} from './spec-sync-client.js';

// 与 sillyhub-daemon/src/spec-sync.ts 共用排除口径（task-07 / FR-06 / D-008@v2）：
// .runtime（有点）/ runtime（无点）/ projects（本地环境文件）在顶层排除；
// worktrees 在任意深度按 basename 剪枝（可能嵌在 .runtime/worktrees 下）。
const UPLOAD_EXCLUDE_TOP_BASE = new Set(['.runtime', 'runtime', 'projects']);
const UPLOAD_PRUNE_NAMES_BASE = new Set(['worktrees']);
// ql-20260818-002：local.yaml 是本机连接配置（platform/mcp 段含 shpsync_ token），
// 不上传——与服务器侧过滤（backend spec_workspace SERVER_EXCLUDED_FILENAMES）双侧
// 对齐。服务器清单残留 local.yaml 行时，本地 walk 不含它 → 生成 delete op，
// 服务器放行 delete 清存量（token 不落 landing 树、不随 bundle 跨机分发）。
const UPLOAD_EXCLUDE_FILENAMES = new Set(['local.yaml']);

function isUploadExcludedPath(relPath) {
  const segs = relPath.split('/');
  if (UPLOAD_EXCLUDE_TOP_BASE.has(segs[0] ?? '')) return true;
  if (UPLOAD_EXCLUDE_FILENAMES.has(segs[segs.length - 1] ?? '')) return true;
  return segs.some((s) => UPLOAD_PRUNE_NAMES_BASE.has(s));
}

function toPosix(p) {
  return p.replace(/\\/g, '/');
}

// 全量清单拉取超时（2026-11-04-sync-fail-silent-fix FR-02）：全量清单是唯一稳定大响应
// （生产实测 2.7MB；~1Mbps 入口链路需 ~25s），10s 硬编码使首拉/对账轮/倒退对账在慢链路
// 恒熔断——缓存漂移后无收敛通道（228 条知识漏推事故的叠加因之二）。对齐 bundle 端点
// 大超时档（sync.js PULL_BUNDLE_TIMEOUT_MS 同思路：大响应体独立口径）；增量（带 since）
// 小响应维持 10s 噪音闸门不变。
const MANIFEST_FULL_TIMEOUT_MS = 120_000;

// 推送分批（2026-11-04-sync-push-chunking）：大积压单批 POST 在单请求预算内必死——
// 生产实证 multi-agent-platform 工作区 15 天积压 2436 ops/45.7MB（base64 后 ~60MB），
// 上传+服务端 apply 双超（客户端 30s 掐线、服务器 16-34s 处理后 400/中断），37 连败
// 零落地。切块顺序推送：每块独立提交，已落地块推进服务器清单，失败即停由下轮 diff
// 断点续传（锚点刷新后已落地路径自动出 diff）。env 仅调优，缺省零回归（小批量一块直发）。
const PUSH_TIMEOUT_DEFAULT_MS = 30_000;
const CHUNK_OPS_DEFAULT = 128;
// 2026-11-28-spec-sync-push-adaptive-timeout FR-03：缺省块 2MB → 1MB。生产实证
// （multi-agent-platform 连续 13 轮超时）单块失败成本与块大小成正比，1MB 块在
// 劣化链路上把「必超」缩成「可拆可重试」。
const CHUNK_BYTES_DEFAULT = 1 * 1024 * 1024;
// 自适应超时基线（FR-01）：握手 + 服务端 apply 的固定开销（历史实测 apply 数秒级），
// 加上块字节按保守底速率折算的传输时间——固定 30s 与块大小无关是「宽带上行必超」的根因。
const PUSH_TIMEOUT_BASE_MS = 15_000;
// 保守底速率 32KB/s（约 256Kbps）：覆盖劣化宽带/弱网；2MB 块 → 15s+64s=79s。
const PUSH_MIN_BYTES_PER_SEC = 32 * 1024;
// 二分降级深度上限（FR-02）：128 ops 块最细拆到 8 ops/块；再细下去请求数收益递减。
const PUSH_SPLIT_MAX_DEPTH = 4;

/**
 * 单块推送超时（FR-01）：按块字节自适应；env 显式值只作「下限」——返回
 * `max(env, 自适应值)`，不得把预算压到按块字节算出的自适应值之下
 * （2026-12-29 实证：持久 env=90000 把 35MB 块约 1108s 的自适应预算压成 90s，
 * 巨型单 op 块永远推不完；见 2026-12-29-spec-sync-scope-and-adaptive-timeout）。
 * 无参调用 = 纯基线（等同旧 30s 缺省语义，仓内既有调用/测试零回归）。
 */
export function resolvePushTimeoutMs(chunkBytes = 0) {
  const transferMs = chunkBytes > 0
    ? Math.ceil((chunkBytes / PUSH_MIN_BYTES_PER_SEC) * 1000)
    : 0;
  const adaptive = Math.max(PUSH_TIMEOUT_DEFAULT_MS, PUSH_TIMEOUT_BASE_MS + transferMs);
  const raw = Number(process.env.SILLYSPEC_SPEC_SYNC_PUSH_TIMEOUT_MS);
  if (Number.isFinite(raw) && raw >= 1000) return Math.max(Math.floor(raw), adaptive);
  return adaptive;
}

function resolveChunkOps() {
  const raw = Number(process.env.SILLYSPEC_SPEC_SYNC_CHUNK_OPS);
  if (Number.isInteger(raw) && raw >= 1) return raw;
  return CHUNK_OPS_DEFAULT;
}

function resolveChunkBytes() {
  const raw = Number(process.env.SILLYSPEC_SPEC_SYNC_CHUNK_BYTES);
  if (Number.isFinite(raw) && raw >= 1024) return Math.floor(raw);
  return CHUNK_BYTES_DEFAULT;
}

/** 单 op 上线字节估算（行宽粗估：base64 content + 路径两份 + 包裹；仅作分块比例）。 */
function estimateOpBytes(op) {
  return (op.content ? op.content.length : 0) + op.path.length * 2 + 96;
}

/** 块字节估算（FR-01 超时折算与 FR-02 拆分阈值共用同一公式，防两处漂移）。 */
function estimateChunkBytes(chunk) {
  let total = 0;
  for (const op of chunk) total += estimateOpBytes(op);
  return total;
}

/**
 * 按 op 数与 base64 字节数双约束切块（顺序保序；单 op 超任一上限独占一块——
 * 4.7MB 级 change.patch 单文件不切不丢弃）。行宽为粗估（content + path×2 + 包裹），
 * 只为分块比例，无需精确。
 */
export function chunkOpsForPush(ops, opts = {}) {
  const maxOps = opts.maxOps ?? resolveChunkOps();
  const maxBytes = opts.maxBytes ?? resolveChunkBytes();
  if (!Array.isArray(ops) || ops.length === 0) return [];
  if (maxOps < 1 || maxBytes < 1) return [ops.slice()];
  const chunks = [];
  let cur = [];
  let curBytes = 0;
  for (const op of ops) {
    const size = estimateOpBytes(op);
    if (cur.length > 0 && (cur.length >= maxOps || curBytes + size > maxBytes)) {
      chunks.push(cur);
      cur = [];
      curBytes = 0;
    }
    cur.push(op);
    curBytes += size;
  }
  if (cur.length > 0) chunks.push(cur);
  return chunks;
}

/**
 * 推送块异常分类（FR-02）：HTTP 非 2xx 是「服务端明确拒绝」——不重试不拆，
 * 维持既有失败即停语义（防放大服务端错误）；超时与网络类可降级重试。
 */
class PushHttpError extends Error {
  constructor(status, raw) {
    super(`HTTP ${status}`);
    this.name = 'PushHttpError';
    this.status = status;
    this.raw = raw;
  }
}

function isRetriablePushError(err) {
  if (!err) return false;
  // TimeoutError = AbortSignal.timeout 到期；TypeError = fetch 网络层失败。
  // AbortError 是外部总熔断（opts.signal）——不重试（熔断即整体让路）。
  return err.name === 'TimeoutError' || err instanceof TypeError;
}

/**
 * 单块推送 + 二分降级（FR-02）：超时/网络失败时把块拆半递归重试，
 * 深度上限 PUSH_SPLIT_MAX_DEPTH、单 op 不拆。返回 {ok, bodies[], err}——
 * bodies 为各落地子块的响应体（外层合并 server_versions/platform_deleted）。
 */
async function pushChunkWithFallback(sendChunk, chunk, depth = 0) {
  try {
    const sentBody = await sendChunk(chunk);
    // pairs：逐子块对应的回执响应（逐项回执应用需要「哪块响应对应哪些 ops」）
    return { ok: true, bodies: [sentBody], pairs: [{ ops: chunk, body: sentBody }] };
  } catch (err) {
    if (isRetriablePushError(err) && chunk.length > 1 && depth < PUSH_SPLIT_MAX_DEPTH) {
      const mid = Math.ceil(chunk.length / 2);
      const left = await pushChunkWithFallback(sendChunk, chunk.slice(0, mid), depth + 1);
      if (!left.ok) return left;
      const right = await pushChunkWithFallback(sendChunk, chunk.slice(mid), depth + 1);
      if (!right.ok) return right;
      return {
        ok: true,
        bodies: [...left.bodies, ...right.bodies],
        pairs: [...(left.pairs || []), ...(right.pairs || [])],
        split: (left.split || 0) + (right.split || 0) + 1,
      };
    }
    return { ok: false, err };
  }
}

function debugLog(msg) {
  if (process.env.SILLYSPEC_DEBUG_SYNC) console.warn(msg);
}

// 同步失败分类文案（坑 spec-sync-aborted-looks-exception，2026-09-07 平台执行环境实证）：
// undici 被取消时 err.message 是英文原始串（AbortError=「This operation was aborted」、
// TimeoutError=「The operation was aborted due to timeout」），原样拼进 warn 看起来像未知
// 异常。按 err.name 翻译：AbortError=外部总熔断取消（run/shared.js raceWithAbort，预算经
// SILLYSPEC_SYNC_TIMEOUT_MS 可调，故不写死秒数）；TimeoutError=单请求超时（清单 10s /
// 推送 30s 口径）；其余错误维持原样。判别口径同 sync.js fetchJson 的 AbortError/
// TimeoutError 先例（外部 signal abort 抛 AbortError、AbortSignal.timeout 到期抛 TimeoutError）。
export function describeSyncError(err) {
  if (err && err.name === 'AbortError') {
    return '平台响应慢，本轮同步被总预算熔断让路（best-effort，下一条命令自动重试）';
  }
  if (err && err.name === 'TimeoutError') {
    return '单请求超时（清单增量 10s/全量 120s；推送默认 30s，SILLYSPEC_SPEC_SYNC_PUSH_TIMEOUT_MS 可调；分批尺寸 SILLYSPEC_SPEC_SYNC_CHUNK_*；best-effort，下次自动重试）';
  }
  return err && err.message ? err.message : String(err);
}

// ── 同步失败连续计数与响应体摘要（2026-10-16 生产索引损坏事故可观测性加固）──
// 事故：平台 422 业务错误只打状态码（真因 HTTP_422_SPEC_BUNDLE_INVALID+路径要手动重放请求
// 才拿到），且失败走「下次自动重试」无限静默循环——归档半态（本地已归档、平台仍「进行中」）
// 挂数小时无人知晓。两道护栏：①非 2xx 响应体解析进告警行；②按 label 连续失败计数持久化，
// 连续 ≥3 次升级 🚨 显式告警，任一次成功清零。
const FAIL_STREAK_FILE = join('.runtime', 'state', 'spec-sync-fail-streak.json');
const FAIL_STREAK_ESCALATE_AT = 3;

export function describeErrorBody(status, rawBody) {
  if (!rawBody) return '';
  try {
    const j = JSON.parse(rawBody);
    const code = j.code || `HTTP_${status}`;
    const p = j.details && j.details.path ? ` path=${j.details.path}` : '';
    return j.message ? `${code}${p}: ${j.message}` : rawBody.slice(0, 200);
  } catch {
    return rawBody.slice(0, 200);
  }
}

export function readFailStreak(specRoot) {
  try {
    return JSON.parse(readFileSync(join(specRoot, FAIL_STREAK_FILE), 'utf8')) || {};
  } catch {
    return {};
  }
}

export function bumpFailStreak(specRoot, label, detail) {
  const all = readFailStreak(specRoot);
  const cur = all[label] || { count: 0 };
  cur.count += 1;
  cur.lastAt = new Date().toISOString();
  if (detail) cur.lastError = String(detail).slice(0, 300);
  all[label] = cur;
  try {
    mkdirSync(join(specRoot, '.runtime'), { recursive: true });
    writeAtomicSync(join(specRoot, FAIL_STREAK_FILE), JSON.stringify(all, null, 2) + '\n');
  } catch {
    // fail-soft：计数落盘失败只影响告警升级，不阻断同步主流程
  }
  return cur.count;
}

export function clearFailStreak(specRoot, label) {
  const all = readFailStreak(specRoot);
  if (!all[label]) return;
  delete all[label];
  try {
    writeAtomicSync(join(specRoot, FAIL_STREAK_FILE), JSON.stringify(all, null, 2) + '\n');
  } catch {
    // fail-soft：残留计数只是少清一次，下次成功再清
  }
}

/**
 * 按标签前缀清空全部类别计数（2026-11-28-spec-sync-push-adaptive-timeout FR-04）：
 * 分键后键形如 `<label>:timeout|http|net`，成功时须清该标签下所有类别；同时兼容
 * 历史遗留的无类别单键（旧版写入的 `<label>`）——两形态一并删除。
 */
export function clearFailStreakPrefix(specRoot, labelPrefix) {
  const all = readFailStreak(specRoot);
  let changed = false;
  for (const key of Object.keys(all)) {
    if (key === labelPrefix || key.startsWith(`${labelPrefix}:`)) {
      delete all[key];
      changed = true;
    }
  }
  if (!changed) return;
  try {
    writeAtomicSync(join(specRoot, FAIL_STREAK_FILE), JSON.stringify(all, null, 2) + '\n');
  } catch {
    // fail-soft：同上
  }
}

function _hashBuffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

/**
 * 单遍 walk 本地 .sillyspec 树。
 *
 * 返回 { path, absPath, mtimeMs } 列表；path 已统一为 POSIX。
 * 不收集目录项（只关心文件）；命中排除规则的路径直接跳过不递归。
 */
// 2026-12-21-micro-spec-core：micro 极简变更（只产 tasks.md + close-receipt.md，无三件规格文档）同样经
// 本通用树遍历同步——无四件套前置假设（缺三件容错：同步 tasks.md / close-receipt.md / flow-state）。
export function walkSpecTree(specRoot) {
  const out = [];
  if (!existsSync(specRoot)) return out;

  function recurse(dir) {
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const abs = join(dir, name);
      let st;
      try {
        st = statSync(abs);
      } catch {
        continue;
      }
      const relToRoot = toPosix(relative(specRoot, abs));
      if (isUploadExcludedPath(relToRoot)) continue;
      // pruneNames：任意深度按 basename 命中即不收集/不递归
      if (UPLOAD_PRUNE_NAMES_BASE.has(name)) continue;

      if (st.isDirectory()) {
        recurse(abs);
      } else if (st.isFile()) {
        out.push({ path: relToRoot, absPath: abs, mtimeMs: st.mtimeMs });
      }
      // symlink / 其他：跳过
    }
  }

  recurse(specRoot);
  return out;
}

/**
 * 计算本地文件哈希。
 *
 * 返回 { path, hash, mtime, absPath }（mtime 为 Unix 秒，供 os.utime；absPath
 * 保留给 computeSpecOps 读 content 用，避免按相对路径回退错位）。
 */
export function hashFiles(entries) {
  return entries.map((e) => {
    const buf = readFileSync(e.absPath);
    return {
      path: e.path,
      hash: _hashBuffer(buf),
      mtime: Math.floor(e.mtimeMs / 1000),
      absPath: e.absPath,
      // 批 E-①：buf 随行携带（computeSpecOps 的 update/add 直接取用）——消除变更文件二次
      // readFileSync（大文件双读）。docs 树为文本内容、量级有限，整批驻留可接受。
      buf,
    };
  });
}

/**
 * 根据服务器清单与本地文件差异生成 FileOp[]。
 *
 * 服务器清单格式：{ [path]: { hash, version, exists } }
 * 本地文件格式：hashFiles 结果 { path, hash, mtime }
 *
 * 规则（与 daemon computeIncrementalOps 对齐）：
 * - 本地有、服务器无 → add（base_version=0）
 * - 服务器有 exists=true、本地无、基线含该路径 → delete（base_version=服务器 version）
 * - 服务器有 exists=false、本地无 → 不生成 delete（已软删）
 * - 同路径 hash 不同 → update（base_version=服务器 version）
 * - 服务器旧路径有、本地新路径有且 hash 相同 → rename（base_version=服务器旧路径 version）
 *
 * @param {object} serverManifest 服务器清单 { [path]: { hash, version, exists } }
 * @param {Array} localFiles hashFiles 结果 { path, hash, mtime }
 * @param {object|null} baseHashes 基线快照（上次成功同步的本地盘点）{ [path]: hash }；null=无基线
 */
export function computeSpecOps(serverManifest, localFiles, baseHashes = null) {
  const server = serverManifest || {};
  const localMap = new Map(localFiles.map((f) => [f.path, f]));
  const localSet = new Set(localMap.keys());

  // 只拿服务器 exists=true 的行参与 diff；exists=false 视为已删除，不生成 delete
  const serverPaths = Object.keys(server).filter((p) => server[p]?.exists !== false);
  const serverSet = new Set(serverPaths);

  // fail-closed 护栏（2026-08-20 全量体检 BUG-01）：本地树为空而服务器非空时，
  // 全量 delete 几乎必然是「锚错了目录」（如平台模式 cwd/.sillyspec 只剩 local.yaml
  // 被 walk 排除），而不是用户真的删光了所有文件——一旦发出就是服务器整树清空。
  // 唯一放行：服务器只剩 local.yaml 存量（顶层单文件），保留「delete 清 token 存量」
  // 的既定语义（见 UPLOAD_EXCLUDE_FILENAMES 注释）。真实清空需求需本地树非空逐轮收敛。
  const nonTrivialServer = serverPaths.filter((p) => p !== 'local.yaml');
  if (localFiles.length === 0 && nonTrivialServer.length > 0) {
    console.warn(
      `[spec-sync] 本地 spec 树为空但服务器有 ${serverPaths.length} 个文件，跳过同步（防误清空；请检查 spec 目录锚点）`
    );
    return [];
  }

  // 并行会话护栏（坑 spec-sync-parallel-changes-wipe，2026-08-26/27 两次实证：平台同步
  // 删整个 changes 目录）：本地树非空但 changes/ 子树一个文件都没有、服务器却有——
  // 几乎必然是错锚/新机未先落地，而非用户真删光了所有变更（archive 是移动不是清空）。
  // 放行即服务器 changes/ 整树清空，再经 daemon/对端同步落地回本地（破坏本地）。
  // 逐个变更目录的合法删除不受影响（本地仍有其他 changes/ 文件时不触发本护栏）。
  const serverChanges = serverPaths.filter((p) => p.startsWith('changes/'));
  const localChanges = localFiles.filter((f) => f.path.startsWith('changes/'));
  if (localFiles.length > 0 && serverChanges.length > 0 && localChanges.length === 0) {
    console.warn(
      `[spec-sync] 本地 spec 树无 changes/ 文件但服务器有 ${serverChanges.length} 个，跳过同步（防并行会话/错锚整删 changes/；请检查 spec 目录锚点，新环境先完成平台侧文件落地）`
    );
    return [];
  }

  // rename 检测：旧路径（服务器有、本地无）↔ 新路径（本地有、服务器无）hash 相同。
  // 批 E-①：候选新路径按 hash 建索引 O(N+M)——旧双重循环 O(N×M)，万级文件树明显变慢。
  const renames = [];
  const newByHash = new Map(); // hash → 未被服务器收录且未被消费的新路径队列
  for (const [newPath, entry] of localMap) {
    if (serverSet.has(newPath)) continue
    const list = newByHash.get(entry.hash)
    if (list) list.push(newPath); else newByHash.set(entry.hash, [newPath])
  }
  for (const oldPath of serverPaths) {
    if (localSet.has(oldPath)) continue
    const candidates = newByHash.get(server[oldPath].hash)
    if (candidates && candidates.length > 0) {
      const newPath = candidates.shift()
      renames.push({ oldPath, newPath })
      if (candidates.length === 0) newByHash.delete(server[oldPath].hash)
    }
  }
  const renamedOld = new Set(renames.map((r) => r.oldPath));
  const renamedNew = new Set(renames.map((r) => r.newPath));

  const ops = [];

  for (const r of renames) {
    const localEntry = localMap.get(r.newPath);
    ops.push({
      op: 'rename',
      path: r.oldPath,
      new_path: r.newPath,
      base_version: server[r.oldPath].version,
      // 内容随行（2026-11-04-junction-guard-rename-content FR-02）：服务端源行缺失（跨工作区
      // 错绑/对端已清行）时无内容 rename 必被 422「源文件缺失的重命名操作必须携带文件内容」
      // 拒收整批（生产实证文件树同步 5 连败卡死）；带 content 后服务端可直接物化目标路径，
      // 源行在则照常移动语义。编码与 add/update 同款 base64。
      content: (localEntry?.buf ?? readFileSync(localEntry?.absPath ?? join('.', r.newPath))).toString('base64'),
    });
  }

  for (const p of serverPaths) {
    if (renamedOld.has(p)) continue;
    if (localSet.has(p)) {
      const localEntry = localMap.get(p);
      if (localEntry.hash !== server[p].hash) {
        const content = (localEntry.buf ?? readFileSync(localEntry.absPath ?? join('.', p))).toString('base64');
        ops.push({
          op: 'update',
          path: p,
          hash: localEntry.hash,
          content,
          base_version: server[p].version,
          mtime: localEntry.mtime,
        });
      }
    } else {
      // 基线守卫（2026-11-30-spec-sync-delete-baseline-guard）：delete 是「本机确已删除」的
      // 上行证据，只有基线快照（上次成功同步的本地盘点）显式含该路径才成立。基线缺失时
      // （新克隆——changes/ 不入库、旧分支 worktree、未 pull 落地的新机）本地树只是服务器
      // 子集，无条件 delete 即整树清空平台并回传他端。上传排除面（local.yaml）例外：从不上传
      // 故基线永不含它，保留「清服务器 token 存量」语义。forcePush 不豁免——「本机从未见过」
      // 不是删除证据。
      const isExcludeResidue = UPLOAD_EXCLUDE_FILENAMES.has(p.split('/').pop());
      if (isExcludeResidue || (baseHashes && Object.prototype.hasOwnProperty.call(baseHashes, p))) {
        ops.push({
          op: 'delete',
          path: p,
          base_version: server[p].version,
        });
      }
    }
  }

  for (const p of localMap.keys()) {
    if (renamedNew.has(p)) continue;
    if (!serverSet.has(p)) {
      // 平台已审候选不复活（2026-11-07-sync-proposed-no-revive）：平台知识页 merge/reject
      // 待审候选后服务器软删（manifest 行 exists=false，不置墓碑）——此处若照常 add 会走
      // 平台复活分支把已审条目推回待审区（2026-11-07 平台侧核查实证）。窄化判定：仅
      // knowledge/proposed/ 前缀 + 软删行在场（平台处置的唯一可信证据；manifest 无行 =
      // 从未同步的新提议，照常 add）。本地残留清理由 cleanupPlatformDisposedProposed 负责。
      if (p.startsWith('knowledge/proposed/') && server[p]?.exists === false) continue;
      const localEntry = localMap.get(p);
      const content = (localEntry.buf ?? readFileSync(localEntry.absPath ?? join('.', p))).toString('base64');
      ops.push({
        op: 'add',
        path: p,
        hash: localEntry.hash,
        content,
        base_version: 0,
        mtime: localEntry.mtime,
      });
    }
  }

  return ops;
}

/**
 * 平台已审候选的本地残留清理（2026-11-07-sync-proposed-no-revive FR-02）：
 * 「本地 knowledge/proposed/ 文件 ∩ 服务器 manifest exists=false 行」= 平台侧已
 * merge/reject 处置过的候选在本地留下的残件（computeSpecOps 已拦其 add 复活）——
 * 此处删除本地文件并提示，防止残留永久滞留（每次 sync 重算，幂等；无残留零输出）。
 * 删除安全性：服务器侧该路径已无活文件（软删行），删本地不产生两端不一致；误删窗口
 * 仅「同 slug 复写新内容 + 平台恰已处置同路径」（发生率极低，见变更 design R-02）。
 * @returns {string[]} 已清理的 spec 相对路径列表
 */
export function cleanupPlatformDisposedProposed(specRoot, serverManifest) {
  const server = serverManifest || {};
  const disposed = Object.keys(server).filter(
    (p) => p.startsWith('knowledge/proposed/') && server[p]?.exists === false
  );
  if (disposed.length === 0) return [];
  const removed = [];
  for (const p of disposed) {
    // spec 相对路径 → 本地绝对路径（walkSpecTree 同源根；路径来自服务器清单为 POSIX 形态）
    const abs = join(specRoot, ...p.split('/'));
    if (!existsSync(abs)) continue; // 本地不在场的处置行零动作零上报（只清真残件）
    try {
      rmSync(abs, { force: true });
      removed.push(p);
    } catch { /* 删除失败不阻断同步——下轮重算重试（幂等） */ }
  }
  if (removed.length > 0) {
    console.log(
      `[spec-sync] 已清理 ${removed.length} 个平台已审核（合并/拒绝）的本地待审候选残留（不再回推复活）: ${removed.slice(0, 5).join(', ')}${removed.length > 5 ? ' 等' : ''}`
    );
  }
  return removed;
}

/**
 * 从 ops 提取本次涉及的变更目录名集合（change_dirs 标注，D-005@v1）。
 *
 * 对每个 op 的 path（rename 含新旧 path），取 `changes/<name>/` 或
 * `changes/archive/<name>/` 前缀分组的 key（去掉前缀、取第一段目录名），去重。
 * 非 changes 前缀路径不进结果。best-effort，失败降级 []。
 */
export function extractChangeDirs(ops) {
  const dirs = new Set();
  for (const op of ops) {
    collectChangeDir(dirs, op.path);
    if (op.new_path) collectChangeDir(dirs, op.new_path);
  }
  return [...dirs];
}

function collectChangeDir(dirs, p) {
  const norm = p.split(/[\\/]/).join('/');
  let rest = null;
  if (norm.startsWith('changes/')) {
    rest = norm.slice('changes/'.length);
  } else if (norm.startsWith('changes\\')) {
    rest = norm.slice('changes\\'.length).replace(/\\/g, '/');
  }
  if (!rest) return;

  if (rest.startsWith('archive/')) {
    rest = rest.slice('archive/'.length);
  }
  const first = rest.split('/', 1)[0];
  if (first && first !== 'archive' && !first.includes('/')) {
    dirs.add(first);
  }
}

/**
 * 过滤「旧副本回推」型 update op（坑 spec-sync-parallel-stale-overwrite，2026-08-26/27
 * 两次实证：平台同步把本地文件覆盖回旧版）。
 *
 * 判据：本地文件 mtime 早于上次成功同步（mtime + 1s 缓冲）= 该文件自上次同步后本地从未
 * 改动——此刻服务器 hash 却不同，只可能是他者会话/他机推进了服务器内容。本地这份是旧
 * 副本，照推 update 就是把服务器内容回退到旧版（再经 daemon/对端落地破坏各端本地）。
 * 本地改过的文件（mtime 晚于上次同步）不受影响，正常 last-writer-wins。
 *
 * 被滤掉的文件如确需以本地为准覆盖服务器：本地重存（touch/再编辑）后重推。
 *
 * @param {Array} ops computeSpecOps 产物
 * @param {Array} localFiles hashFiles 产物（含 mtime，Unix 秒）
 * @param {number|null} lastSyncTs 上次成功同步完成时刻（ms）；null/0 → 不过滤
 * @returns {{ ops: Array, stale: string[] }} 过滤后 ops + 被拦下的路径
 */
export function filterStaleUpdates(ops, localFiles, lastSyncTs) {
  if (!lastSyncTs || !Array.isArray(ops) || ops.length === 0) {
    return { ops, stale: [] };
  }
  const mtimeByPath = new Map(localFiles.map((f) => [f.path, f.mtime]));
  const stale = [];
  const kept = [];
  for (const op of ops) {
    if (op.op === 'update') {
      const mtime = mtimeByPath.get(op.path);
      if (mtime !== undefined && mtime * 1000 + 1000 <= lastSyncTs) {
        stale.push(op.path);
        continue;
      }
    }
    kept.push(op);
  }
  return { ops: kept, stale };
}

// 上次成功同步标记（本地 .runtime 下，walk 排除不上传）：filterStaleUpdates 的时间锚。
const LAST_SUCCESS_MARKER = 'spec-sync-last-success.json';

function readLastSyncTs(specRoot) {
  try {
    const raw = readFileSync(runtimeStatePath(join(specRoot, '.runtime'), LAST_SUCCESS_MARKER), 'utf8');
    const ts = JSON.parse(raw).ts;
    return Number.isFinite(ts) ? ts : null;
  } catch {
    return null;
  }
}

function writeLastSyncTs(specRoot) {
  try {
    mkdirSync(join(specRoot, '.runtime'), { recursive: true });
    writeFileSync(runtimeStatePath(join(specRoot, '.runtime'), LAST_SUCCESS_MARKER), JSON.stringify({ ts: Date.now() }) + '\n', 'utf8');
  } catch { /* 标记失败只损失下次的防回推过滤，不影响本次同步结果 */ }
}

// 本地内容基线快照（坑 quicksync-conflict-granularity，2026-09-03 实证）：
// 上次成功同步时刻的**本地文件 hash 全集**。「本地未改动」的内容级判据——
// filterStaleUpdates 的 mtime 启发式会被 git 操作（pull/checkout/归档重写）刷新
// mtime 击穿（本地 164 个旧归档全部伪装成「刚改过」，重试路径把陈旧副本静默
// 推上服务器=回退）。hash 基线免疫 mtime 刷新：内容没变就是没改，服务器前进
// 属正常多端演进 → 跟随服务器（不发 op、冲突时自动消解），只有内容真变了的
// 文件才进冲突人工裁决。语义锚定「local at last sync」而非「server at last sync」：
// 判据只回答「本地是否改过」，与服务器无关（bundle 拉回的新内容与快照不同 →
// 视为本地改动照推，服务器同内容豁免兜底，无副作用）。
const BASE_SNAPSHOT = 'spec-sync-base.json';

function readBaseSnapshot(specRoot) {
  try {
    const raw = readFileSync(runtimeStatePath(join(specRoot, '.runtime'), BASE_SNAPSHOT), 'utf8');
    const hashes = JSON.parse(raw).hashes;
    return hashes && typeof hashes === 'object' ? hashes : null;
  } catch {
    return null;
  }
}

function writeBaseSnapshot(specRoot, localFiles) {
  try {
    const hashes = {};
    for (const f of localFiles) hashes[f.path] = f.hash;
    mkdirSync(join(specRoot, '.runtime'), { recursive: true });
    writeFileSync(runtimeStatePath(join(specRoot, '.runtime'), BASE_SNAPSHOT), JSON.stringify({ ts: Date.now(), hashes }, null, 2) + '\n', 'utf8');
  } catch { /* 快照失败只损失下次的内容级防回推，不影响本次同步结果 */ }
}

// ── spec-manifest 增量游标缓存（2026-10-21-cli-manifest-since-cache）──
// 平台 spec-manifest 支持 ?since=<spec_version> 增量返回（multi-agent-platform
// 2026-10-21-spec-manifest-incremental）。缓存 = 上次消费的整份清单 + 游标 +
// 连续增量计数：稳态拉取只传变化行（生产实测全量 2.2MB/13145 行、5.5s@~400KBps
// 链路——单请求吃掉 CLI 同步 8s 总预算七成；增量后 <10KB/亚秒）。
// 形态 {spec_version:int, files:{path:{hash,version,exists}}, inc_count:int}；
// .runtime 在上传排除面，缓存不进同步树。fail-soft：读写任何失败都退化为
// 全量拉取（与无缓存同路径，行为不劣于现状）。
const MANIFEST_CACHE = 'spec-manifest-cache.json';

// 定期全量对账阈值：连续增量 N 轮后强制不带 since 全量（缓存与服务器脱钩的
// 幻影行防线，design 风险节）。env SILLYSPEC_SPEC_SYNC_RECONCILE_EVERY 可调。
function resolveReconcileEvery() {
  const raw = Number(process.env.SILLYSPEC_SPEC_SYNC_RECONCILE_EVERY);
  if (Number.isInteger(raw) && raw >= 1 && raw <= 10000) return raw;
  return 50;
}

function readManifestCache(specRoot) {
  try {
    const c = JSON.parse(readFileSync(runtimeStatePath(join(specRoot, '.runtime'), MANIFEST_CACHE), 'utf8'));
    if (
      c && Number.isInteger(c.spec_version) && c.files && typeof c.files === 'object'
      && Number.isInteger(c.inc_count)
    ) return c;
    return null;
  } catch {
    return null;
  }
}

function writeManifestCache(specRoot, cache) {
  try {
    mkdirSync(join(specRoot, '.runtime', 'state'), { recursive: true });
    writeAtomicSync(runtimeStatePath(join(specRoot, '.runtime'), MANIFEST_CACHE), JSON.stringify(cache));
  } catch { /* 缓存写失败只损失增量优化，下轮全量（fail-soft） */ }
}

function clearManifestCache(specRoot) {
  try { unlinkSync(runtimeStatePath(join(specRoot, '.runtime'), MANIFEST_CACHE)); } catch { /* 不存在即无事 */ }
}

/**
 * 丢弃「跟随服务器」型 update op（坑 quicksync-conflict-granularity ①）。
 *
 * 判据：本地文件 hash 与基线快照一致 = 自上次同步内容未变——此刻与服务器 hash
 * 不同只可能是他端会话推进了服务器，本地是陈旧副本，推送即回退（spec-sync-
 * parallel-stale-overwrite 同族，但 mtime 免疫）。与 filterStaleUpdates 互补：
 * 快照覆盖内容级判定，mtime 兜底快照缺失（首次同步/快照损坏）的过渡期。
 * 快照无该路径（新文件/过渡期）→ 保留 op 维持旧行为。
 *
 * @param {Array} ops computeSpecOps 产物
 * @param {Array} localFiles hashFiles 产物
 * @param {object|null} baseHashes 基线快照 { [path]: hash }；null → 不过滤
 * @returns {{ ops: Array, followed: string[] }}
 */
export function dropFollowServerUpdates(ops, localFiles, baseHashes) {
  if (!baseHashes || !Array.isArray(ops) || ops.length === 0) {
    return { ops, followed: [] };
  }
  const hashByPath = new Map(localFiles.map((f) => [f.path, f.hash]));
  const followed = [];
  const kept = [];
  for (const op of ops) {
    if (op.op === 'update') {
      const base = baseHashes[op.path];
      const loc = hashByPath.get(op.path);
      if (base !== undefined && loc !== undefined && base === loc) {
        followed.push(op.path);
        continue;
      }
    }
    kept.push(op);
  }
  return { ops: kept, followed };
}

/**
 * 冲突路径分流（坑 quicksync-conflict-granularity ②）：服务器 conflict 回告的路径里，
 * 区分「本地未改动 → 自动跟随服务器」与「本地真改动 → 需人工裁决」。
 * follower 判据 = 内容基线命中（hash 级）或 mtime 兜底（filterStaleUpdates 同款）。
 * @returns {{ followers: string[], real: object }} real = { [path]: server_version }
 */
export function partitionConflictPaths(serverVersions, localFiles, baseHashes, lastSyncTs) {
  const hashByPath = new Map(localFiles.map((f) => [f.path, f.hash]));
  const mtimeByPath = new Map(localFiles.map((f) => [f.path, f.mtime]));
  const followers = [];
  const real = {};
  for (const [path, version] of Object.entries(serverVersions || {})) {
    const base = baseHashes?.[path];
    const loc = hashByPath.get(path);
    const mtime = mtimeByPath.get(path);
    const contentUnchanged = base !== undefined && loc !== undefined && base === loc;
    const mtimeStale = mtime !== undefined && lastSyncTs && mtime * 1000 + 1000 <= lastSyncTs;
    if (contentUnchanged || mtimeStale) followers.push(path);
    else real[path] = version;
  }
  return { followers, real };
}

/**
 * 未决 spec 树冲突同集判定（坑 spec-sync-conflict-banner-spam）：读 .runtime 下该变更的
 * 冲突文件，conflicting_paths 与本轮真冲突集完全一致 → 重复轮次（横幅单行降噪依据）。
 * 文件缺失/损坏/集合增减 → false（按首报或集变化处理，全幅横幅+重写文件）。
 */
function isSamePendingSpecConflict(specRoot, changeName, realPaths) {
  try {
    const raw = readFileSync(runtimeStatePath(join(specRoot, '.runtime'), `spec-sync-conflict-${changeName}.json`), 'utf8');
    const prev = JSON.parse(raw).conflicting_paths;
    if (!Array.isArray(prev) || prev.length !== realPaths.length) return false;
    const prevSet = new Set(prev);
    return realPaths.every((p) => prevSet.has(p));
  } catch {
    return false;
  }
}

/**
 * 清残留未决冲突标记（坑 spec-sync-conflict-banner-spam）：本轮同步无冲突 = 此前的
 * spec 树冲突已不存在（对端停推后 last-writer-wins 收敛/本地覆盖成功），残留文件会让
 * status 永久红标、每轮横幅去重单行提示不消。best-effort，失败只影响下一轮横幅形态。
 */
function clearSpecConflictMarker(specRoot, changeName) {
  try {
    const p = runtimeStatePath(join(specRoot, '.runtime'), `spec-sync-conflict-${changeName}.json`);
    if (existsSync(p)) unlinkSync(p);
  } catch { /* 清理失败不影响同步结果 */ }
}

// ── 2026-10-09-tombstone-conflict-root-fix FR-01：纯墓碑拒收按被删变更归因记账 ──
// 背景（91 条实证）：整树同步被墓碑整批拒收时按「当轮同步标签」落冲突文件——一个
// 根因（changes/salv 两路径）伪装成 91 个变更的冲突；该批变更归档后永不再以同名
// 同步成功，clearSpecConflictMarker 永远轮不到 → 记录单调累积。归因记账：从
// platform_deleted 路径剥被删变更名（真凶），每被删变更一条记录幂等维护。

/**
 * 从 platform_deleted 路径剥被删变更名：活跃区 changes/<name>/… 与归档区
 * changes/archive/<name>/… 两前缀；剥不出的路径归 __unattributed__ 聚合桶
 * （正常不出现——守卫只对 changes/ 前缀写墓碑；出现即提示人工核查）。
 */
export function extractTombstonedChanges(platformDeleted) {
  const byChange = new Map();
  for (const p of platformDeleted) {
    let name = '__unattributed__';
    const m = typeof p === 'string' ? p.match(/^changes\/(?:archive\/)?([^/]+)\//) : null;
    if (m) name = m[1];
    const list = byChange.get(name) || [];
    list.push(p);
    byChange.set(name, list);
  }
  return byChange;
}

/**
 * 归因记账落盘（幂等合并）：spec-sync-conflict-<被删变更>.json，created_at 首见
 * 保持、platform_deleted 路径并集、last_seen 每轮刷新；kind='tombstone' 供
 * progress show / daemon 摘要按形态区分（stage-machine 优先读 kind 透传 type）。
 * 返回 { byChange, written } 供横幅单根因叙事。
 */
export function writeTombstoneAttribution(specRoot, platformDeleted) {
  const byChange = extractTombstonedChanges(platformDeleted);
  const written = [];
  for (const [name, paths] of byChange) {
    const filePath = runtimeStatePath(join(specRoot, '.runtime'), `spec-sync-conflict-${name}.json`);
    let prev = null;
    try { prev = JSON.parse(readFileSync(filePath, 'utf8')); } catch { /* 首见 */ }
    const record = {
      change: name,
      kind: 'tombstone',
      created_at: (prev && prev.created_at) || new Date().toISOString(),
      last_seen: new Date().toISOString(),
      server_versions: {},
      conflicting_paths: [],
      platform_deleted: [...new Set([...((prev && prev.platform_deleted) || []), ...paths])],
      note: '路径被平台删除墓碑拒收（非版本冲突，resolve 重推无效）。恢复通道：平台 manifest-heal 清墓碑后重推；或平台删除变更时 tombstone_cleanup 收敛本机目录（.runtime/tombstone-quarantine/ 隔离区）。',
    };
    try {
      mkdirSync(join(specRoot, '.runtime'), { recursive: true });
      writeFileSync(filePath, JSON.stringify(record, null, 2) + '\n', 'utf8');
      written.push(filePath);
    } catch (e) {
      console.warn(`[spec-sync] 墓碑冲突文件写入失败（信息仅打印）: ${e.message}`);
    }
  }
  return { byChange, written };
}

/**
 * 全绿同步清陈旧纯墓碑记录（2026-10-09 FR-01）：判定式 = conflicting_paths 为空
 * 且 platform_deleted 非空（kind 无关——覆盖 kind:'tombstone'、现行 kind:'spec-tree'
 * 纯墓碑与存量旧格式 91 条）；混合形态（conflicting_paths 非空）永不清理。返回
 * 清理条数。挂在两个全绿点：POST 成功无冲突分支与无差异跳过分支。
 */
export function clearStaleTombstoneMarkers(specRoot) {
  // 2026-10-18 布局分层：冲突文件落 state/；根目录扫描保留旧布局兜底
  const runtimeDir = join(specRoot, '.runtime');
  let files = [];
  const conflictDirs = [join(runtimeDir, 'state'), runtimeDir]
  let cleared = 0;
  for (const dir of conflictDirs) {
  let dirFiles = [];
  try { dirFiles = readdirSync(dir); } catch { continue; }
  for (const f of dirFiles) {
    if (!f.startsWith('spec-sync-conflict-') || !f.endsWith('.json')) continue;
    const p = join(dir, f);
    try {
      const j = JSON.parse(readFileSync(p, 'utf8'));
      const cp = Array.isArray(j.conflicting_paths) ? j.conflicting_paths : null;
      const pd = Array.isArray(j.platform_deleted) ? j.platform_deleted : null;
      if (cp !== null && cp.length === 0 && pd !== null && pd.length > 0) {
        unlinkSync(p);
        cleared++;
      }
    } catch { /* 损坏文件不动 */ }
  }
  }
  if (cleared > 0) {
    console.log(`[spec-sync] 全绿同步清理 ${cleared} 条陈旧墓碑冲突记录（被删变更已收敛）`);
  }
  return cleared;
}

// follower/stale 提示的跨轮去重（坑 spec-sync-follow-banner-spam，2026-09-08 用户反馈③）：
// 「N 个本地未改动文件自动跟随服务器」的信息只在集合**首次出现/变化**时有价值。基线快照锚定
// local-at-last-sync（见 writeBaseSnapshot 注释），本地落后于服务器的文件每轮都重新算出同样的
// follower 集合（computeSpecOps 生成 op → dropFollowServerUpdates 再丢掉），平台未就绪 POST
// 失败时基线还不落盘 → 同一集合每步重刷，实证 57 文件跟随逐条命令刷屏。marker 记上次已报集合，
// 未变则降 debugLog；集合清空时清 key（此后同集合再现算「变化」重新报）。
const FOLLOW_REPORT_MARKER = 'spec-sync-follow-reported.json';

/**
 * 判定 follower/stale 集合相对上次已报告是否变化（变化时更新 marker）。
 * @param {string} specRoot
 * @param {'follow'|'stale'} key
 * @param {string[]} list 本轮集合
 * @returns {boolean} true=有变化应报告；false=与上次相同应静默
 */
export function isFollowerSetChanged(specRoot, key, list) {
  const sorted = [...(list || [])].sort();
  const p = runtimeStatePath(join(specRoot, '.runtime'), FOLLOW_REPORT_MARKER);
  let cur = {};
  try { cur = JSON.parse(readFileSync(p, 'utf8')) || {}; } catch { /* 无 marker = 首报 */ }
  const prev = Array.isArray(cur[key]) ? cur[key] : [];
  const same = prev.length === sorted.length && prev.every((v, i) => v === sorted[i]);
  if (same) return false;
  try {
    if (sorted.length === 0) delete cur[key];
    else cur[key] = sorted;
    if (Object.keys(cur).length === 0) { try { unlinkSync(p) } catch {} }
    else {
      mkdirSync(join(specRoot, '.runtime'), { recursive: true });
      writeFileSync(p, JSON.stringify(cur) + '\n', 'utf8');
    }
  } catch { /* marker 失败 = 退化为逐轮报告（只损失降噪） */ }
  return sorted.length > 0;
}

/**
 * 同步本地 .sillyspec 树到平台（CLI 直跑增量同步入口）。
 *
 * @param {string} specRoot - 本地 .sillyspec 目录绝对路径
 * @param {object} platform - { url, token }
 * @param {string} changeName - 当前变更名
 * @returns {Promise<{synced: number, conflict?: boolean, serverVersions?: object}>}
 */
/**
 * 冲突路径 → 变更名归因标签（2026-10-11-sync-conflict-tri-fix FR-03 全树同步入口用）：
 * changes/(archive/)?<名>/ 前缀提取，全部路径归因到同一变更 → 用该变更名（冲突文件
 * spec-sync-conflict-<名>.json 与 per-change 流程兼容，resolve/status UX 不变）；
 * 跨多变更或无可归因路径 → 'full-tree'（单文件合并裁决，resolve 整体 force-push）。
 */
function attributeChangeLabel(paths) {
  const names = new Set()
  for (const p of paths) {
    const m = p.match(/^changes\/(?:archive\/)?([^/]+)\//)
    if (m) names.add(m[1])
  }
  return names.size === 1 ? [...names][0] : 'full-tree'
}

/**
 * changeName 范围判定（2026-12-29-spec-sync-scope-and-adaptive-timeout FR-02）：
 * 带 --change 的 spec 树同步只保留该变更自有目录（`changes/<名>/...` 与
 * `changes/archive/<名>/...`）以及非 `changes/` 顶层共享路径（knowledge/docs/
 * quicklog/…）；其它变更目录的 ops 丢弃——否则一个变更的同步会被其它变更的
 * 超大 change.patch 拖死（2026-12-29 生产实证：一个 27MB 归档 patch 卡死全树 73 ops）。
 * changeName=null（platform sync 无 --change 全树入口）不做范围过滤。
 */
function isChangeScopedPath(relPath, changeName) {
  if (!changeName) return true;
  const segs = String(relPath).replace(/\\/g, '/').split('/');
  if (segs[0] !== 'changes') return true; // 非 changes 共享路径保留
  if (segs[1] === 'archive') return segs[2] === changeName;
  return segs[1] === changeName;
}

/** 单条 op 是否在变更范围内：path 或 new_path 任一落入范围即保留（覆盖归档移动 rename）。 */
function isOpInChangeScope(op, changeName) {
  if (!changeName) return true;
  if (isChangeScopedPath(op.path, changeName)) return true;
  if (op.new_path && isChangeScopedPath(op.new_path, changeName)) return true;
  return false;
}

/**
 * spec 树增量同步（以服务器清单为锚做全树 diff → POST ops）。
 *
 * 返回契约（2026-10-17-archive-half-state-location-stuck-active）：`ok` 字段表达
 * 「本轮文件树通道是否确认收敛」——ok:true = 确认（无差异 no-op / 推送成功 / 冲突自愈
 * / 未连接本地合法态）；ok:false = 确认失败（清单/推送 HTTP 失败、异常）；**无 ok 字段
 * = 未确认**（未决冲突待人裁等，fail-closed）。终态强校验消费方
 * （run/shared.js triggerSyncTerminalStrict）按 `ok === true` 判收敛——历史调用方
 * （syncSpecTreeOnly / resolve forcePush 等）不消费该字段，向后兼容。
 */
export async function syncSpecTree(specRoot, platform, changeName, opts = {}) {
  return timedAsync('sync', () => syncSpecTreeImpl(specRoot, platform, changeName, opts))
}

async function syncSpecTreeImpl(specRoot, platform, changeName, opts = {}) {
  if (!platform || !platform.url || !platform.token) {
    debugLog('[spec-sync] 未连接平台（本地合法状态）；跳过 spec 树增量同步');
    return { synced: 0, ok: true };
  }
  // 全树入口（platform sync 无 --change，2026-10-11-sync-conflict-tri-fix FR-03）
  // changeName=null：日志用 full-tree 标签，冲突归因见下方 conflictLabel。
  const logLabel = changeName || 'full-tree';
  // 绑定连接类失败噪音闸（sync-noise.js）：本目录所有 [spec-sync]/[sync] 失败 warn 的
  // 跨进程静默窗口 marker 落这里（与 SyncManager 构造器绑定同目录）。
  try { bindSyncNoiseRoot(join(specRoot, '.runtime')); } catch { /* 直通降级 */ }
  // HUB-09：单请求超时与外部熔断 signal 合并——trigger* 熔断时在飞请求被真实取消
  const withSignal = (timeoutMs) => (opts.signal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), opts.signal]) : AbortSignal.timeout(timeoutMs));

  const manifestUrl = `${platform.url.replace(/\/$/, '')}/api/changes/-/spec-manifest`;
  const syncUrl = `${platform.url.replace(/\/$/, '')}/api/changes/-/spec-sync`;

  // 1. GET 服务器清单（2026-10-21-cli-manifest-since-cache：缓存感知——有可用
  //    缓存带 ?since=<游标> 拉增量行合并；无缓存/对账轮/SILLYSPEC_SPEC_SYNC_FULL=1
  //    走全量并落缓存；旧平台响应无 spec_version → 作废缓存回退现状行为；服务端
  //    spec_version 倒退（重建）→ 一次性全量对账）
  let serverManifest = {};
  const manifestCache = process.env.SILLYSPEC_SPEC_SYNC_FULL ? null : readManifestCache(specRoot);
  const cacheUsable = manifestCache && manifestCache.inc_count < resolveReconcileEvery();
  try {
    const res = await fetch(cacheUsable ? `${manifestUrl}?since=${manifestCache.spec_version}` : manifestUrl, {
      headers: { Authorization: `Bearer ${platform.token}` },
      // 超时分档（FR-02）：增量（带 since）小响应 10s；全量大响应 120s（慢链路全量对账可达）
      signal: withSignal(cacheUsable ? 10000 : MANIFEST_FULL_TIMEOUT_MS),
    });
    if (!res.ok) {
      // ql-20260818-008：debugLog → console.warn。树同步失败原本完全静默（要
      // SILLYSPEC_DEBUG_SYNC=1 才可见），文件迟到平台且无任何线索（multi-agent-platform
      // 2026-08-18-workspace-file-browser 实证：design/decisions 迟到 27 分钟、plan.md 迟到
      // 8 分钟才被后续步骤的同步补上）。失败可见、成功不打扰。
      // 连接类失败（404=端点未就绪 / 5xx）走噪音闸（sync-noise.js）：平台未就绪期每步
      // 自动同步重刷同一行，淹没门禁输出；其余状态码（4xx 业务态）每轮该看见。
      const raw = await res.text().catch(() => '');
      const detail = describeErrorBody(res.status, raw);
      // FR-04：清单拉取失败按 http 类分键（与推送超时/网络错互不掩盖）。
      const failCount = bumpFailStreak(specRoot, `${logLabel}:http`, detail);
      const line = `[spec-sync] 拉取清单失败 HTTP ${res.status}（文件树本次未同步，下次自动重试）: ${logLabel}${detail ? ` —— ${detail}` : ''}`;
      if (isConnectionClassStatus(res.status)) syncConnectionWarn(line);
      else console.warn(line);
      if (failCount >= FAIL_STREAK_ESCALATE_AT) {
        console.warn(`🚨 [spec-sync] 已连续 ${failCount} 次 HTTP 同步失败——平台文件树可能持续落后（变更中心或仍显示「进行中」/旧内容）: ${logLabel}`);
      }
      return { synced: 0, ok: false };
    }
    const body = await res.json().catch(() => ({}));
    if (cacheUsable && typeof body.spec_version === 'number' && body.spec_version >= manifestCache.spec_version) {
      // 增量合并：响应行（含 exists=false 墓碑行）逐行覆盖进缓存——与拉全量等价
      const merged = { ...manifestCache.files, ...(body.files || {}) };
      writeManifestCache(specRoot, { spec_version: body.spec_version, files: merged, inc_count: manifestCache.inc_count + 1 });
      serverManifest = merged;
    } else if (cacheUsable && typeof body.spec_version === 'number') {
      // 服务端 spec_version 倒退（重建/回滚）——缓存脱离服务端纪元，一次性全量对账。
      // 对账失败按拉取失败 fail-closed（ok:false）：空锚会触发全量 add 风暴，禁用。
      debugLog(`[spec-sync] spec_version 倒退（${manifestCache.spec_version} → ${body.spec_version}，服务端重建？）——回退全量清单对账`);
      const full = await fetch(manifestUrl, {
        headers: { Authorization: `Bearer ${platform.token}` },
        signal: withSignal(MANIFEST_FULL_TIMEOUT_MS), // 倒退对账=全量大响应（FR-02 同档）
      });
      if (!full.ok) {
        const failCount = bumpFailStreak(specRoot, `${logLabel}:http`, `倒退对账全量 HTTP ${full.status}`);
        console.warn(`[spec-sync] 倒退对账全量拉取失败 HTTP ${full.status}（文件树本次未同步，下次自动重试）: ${logLabel}`);
        if (failCount >= FAIL_STREAK_ESCALATE_AT) {
          console.warn(`🚨 [spec-sync] 已连续 ${failCount} 次 HTTP 同步失败——平台文件树可能持续落后（变更中心或仍显示「进行中」/旧内容）: ${logLabel}`);
        }
        return { synced: 0, ok: false };
      }
      const fullBody = await full.json().catch(() => ({}));
      serverManifest = fullBody.files || {};
      if (typeof fullBody.spec_version === 'number') writeManifestCache(specRoot, { spec_version: fullBody.spec_version, files: serverManifest, inc_count: 0 });
      else clearManifestCache(specRoot);
    } else if (typeof body.spec_version === 'number') {
      // 全量响应（首拉/对账轮/强制全量）：整份落缓存
      writeManifestCache(specRoot, { spec_version: body.spec_version, files: body.files || {}, inc_count: 0 });
      serverManifest = body.files || {};
    } else {
      // 旧平台（响应无 spec_version 字段）：忽略 since 参数恒回全量——作废缓存，
      // 未部署窗口内行为与现状完全一致
      serverManifest = body.files || {};
      clearManifestCache(specRoot);
    }
  } catch (err) {
    // FR-04：清单拉取异常按 timeout/net 类分键。
    const manifestCategory = err && err.name === 'TimeoutError' ? 'timeout' : 'net';
    const failCount = bumpFailStreak(specRoot, `${logLabel}:${manifestCategory}`, describeSyncError(err));
    const line = `[spec-sync] 拉取清单异常（文件树本次未同步，下次自动重试）: ${logLabel}: ${describeSyncError(err)}`;
    syncConnectionWarn(line); // 网络/超时/熔断均连接类
    if (failCount >= FAIL_STREAK_ESCALATE_AT) {
      console.warn(`🚨 [spec-sync] 已连续 ${failCount} 次同步失败——平台文件树可能持续落后（变更中心或仍显示「进行中」/旧内容）: ${logLabel}`);
    }
    return { synced: 0, ok: false };
  }

  // 2. walk/hash/diff
  const entries = walkSpecTree(specRoot);
  const localFiles = hashFiles(entries);
  // 平台已审候选残留清理（2026-11-07-sync-proposed-no-revive FR-02）：computeSpecOps 已拦
  // 其 add 复活，此处删本地残件+提示（幂等；walk 已完成，删除不影响本轮 diff 结果）。
  try {
    cleanupPlatformDisposedProposed(specRoot, serverManifest);
  } catch { /* 清理 fail-soft——不阻断文件树同步 */ }
  // 基线快照在 ops 生成前读取：delete 的基线守卫（2026-11-30-spec-sync-delete-baseline-guard，
  // 「本机确已删除」证据）与下方旧副本回推防护共用同一份快照。
  const lastSyncTs = readLastSyncTs(specRoot);
  const baseHashes = readBaseSnapshot(specRoot);
  // 确认基线（2026-12-28-mm-t4-sync-client）：有效 → 三方差异路径；缺失/损坏 → 既有 legacy 路径零回归
  const confirmed = loadConfirmedBaseline(specRoot);
  // 空清单退化：服务器无任何 active 行（新工作区/被重置）而本地非空时退 legacy——空锚全按
  // remote-delete 会静默零 ops，与既有「空清单 → add 上传（承接服务器冲突判定）」行为不符
  const serverLiveCount = Object.keys(serverManifest || {}).filter((p) => serverManifest[p]?.exists !== false).length;
  const usingConfirmed = confirmed.valid === true && !(serverLiveCount === 0 && localFiles.length > 0);
  let baselineState = {
    entries: confirmed.valid ? { ...confirmed.entries } : {},
    updated_at: confirmed.updated_at ?? null,
  };
  let ops;
  let followedPaths = [];
  let divergenceConflicts = [];
  let baselineDirty = false;

  if (usingConfirmed) {
    const clientRes = computeClientOps({
      confirmedBaseline: confirmed.entries,
      serverManifest,
      localFiles,
      options: { forcePush: opts.forcePush === true },
    });
    // 弱基线（legacy 确认的 version:null 条目）走 legacy 兼容分流：无版本锚不可作三方严格判定；
    // 与 unknown-base 同组交 computeSpecOps 子集 + 既有 follower/stale 过滤（既有测试零回归）
    const fallbackPaths = new Set();
    for (const d of clientRes.decisions) {
      if (d.kind === 'unknown-base') fallbackPaths.add(d.path);
      else if (d.base && typeof d.base.hash === 'string' && !Number.isInteger(d.base.version)) fallbackPaths.add(d.path);
    }
    ops = clientRes.ops.filter((op) => !fallbackPaths.has(op.path) && !(op.new_path && fallbackPaths.has(op.new_path)));
    divergenceConflicts = (clientRes.conflicts || []).filter((c) => !fallbackPaths.has(c.path));
    followedPaths = clientRes.decisions
      .filter((d) => d.kind === 'remote-only' && !fallbackPaths.has(d.path))
      .map((d) => d.path);
    const at = new Date().toISOString();
    // both-same 收敛基线（source=converge）
    for (const d of clientRes.decisions) {
      if (d.kind === 'both-same' && d.server && typeof d.server.hash === 'string') {
        baselineState.entries[d.path] = {
          hash: d.server.hash,
          version: Number.isInteger(d.server.version) ? d.server.version : (baselineState.entries[d.path]?.version ?? null),
          confirmed_at: at,
          source: 'converge',
        };
        baselineDirty = true;
      }
    }
    // 版本补全（仅同 hash 时补 version，比较观察不改 hash）
    const rec = reconcileVersionsFromManifest(baselineState, serverManifest);
    if (rec.updated.length > 0) { baselineState = rec.baseline; baselineDirty = true; }
    // unknown-base / 弱基线路径 → 兼容 legacy（computeSpecOps 子集 + 既有 follower/stale 逐层过滤）
    if (fallbackPaths.size > 0) {
      const subManifest = {};
      for (const p of fallbackPaths) if (serverManifest[p]) subManifest[p] = serverManifest[p];
      const subLocal = localFiles.filter((f) => fallbackPaths.has(f.path));
      let legacyOps = computeSpecOps(subManifest, subLocal, baseHashes);
      for (const op of legacyOps) {
        if ((op.op === 'update' || op.op === 'rename') && op.base_hash === undefined) {
          op.base_hash = serverManifest[op.path]?.hash ?? null;
        }
      }
      if (!opts.forcePush) {
        legacyOps = dropFollowServerUpdates(legacyOps, localFiles, baseHashes).ops;
        legacyOps = filterStaleUpdates(legacyOps, localFiles, lastSyncTs).ops;
      }
      ops = ops.concat(legacyOps);
    }
    // follower 日志（保留既有去重 marker 口径）
    if (followedPaths.length > 0) {
      if (isFollowerSetChanged(specRoot, 'follow', followedPaths)) {
        console.log(
          `[spec-sync] ${followedPaths.length} 个本地未改动文件自动跟随服务器（他端推进，内容未变不回推）: ${followedPaths.slice(0, 5).join(', ')}${followedPaths.length > 5 ? ' 等' : ''}`
        );
      } else {
        debugLog(`[spec-sync] ${followedPaths.length} 个本地未改动文件自动跟随服务器（集合与上次相同，不重报）`);
      }
    }
  } else {
    ops = computeSpecOps(serverManifest, localFiles, baseHashes);
    // 旧副本回推防护（并行会话一致性）：上次同步后本地从未改动的文件不回推覆盖服务器新内容。
    // 双层判据（坑 quicksync-conflict-granularity）：内容基线快照（hash 级，免疫 git 操作刷新
    // mtime——pull/checkout/归档重写后的旧文件内容未变即「未改动」）为主，mtime 启发式兜底
    // 快照缺失的过渡期/新文件。forcePush（resolve --keep-local 强制重推）全旁路——用户显式
    // 裁决「以本地为准」时本地意志高于跟随服务器语义，不得被防回推削掉。
    if (!opts.forcePush) {
      const dropped = dropFollowServerUpdates(ops, localFiles, baseHashes);
      if (dropped.followed.length > 0) {
        // 集合未变不重报（坑 spec-sync-follow-banner-spam）：本地落后集合每轮都重算出，
        // 平台未就绪期同一批文件逐条命令刷屏。集合变化（新增漂移/清空后再现）才报。
        if (isFollowerSetChanged(specRoot, 'follow', dropped.followed)) {
          console.log(
            `[spec-sync] ${dropped.followed.length} 个本地未改动文件自动跟随服务器（他端推进，内容未变不回推）: ${dropped.followed.slice(0, 5).join(', ')}${dropped.followed.length > 5 ? ' 等' : ''}`
          );
        } else {
          debugLog(`[spec-sync] ${dropped.followed.length} 个本地未改动文件自动跟随服务器（集合与上次相同，不重报）`);
        }
      }
      ops = dropped.ops;
      const filtered = filterStaleUpdates(ops, localFiles, lastSyncTs);
      if (filtered.stale.length > 0 && isFollowerSetChanged(specRoot, 'stale', filtered.stale)) {
        console.warn(
          `[spec-sync] 拦下 ${filtered.stale.length} 个旧副本回推（本地自上次同步未改动而服务器已前进，如确需以本地为准：重存后重推）: ${filtered.stale.slice(0, 5).join(', ')}${filtered.stale.length > 5 ? ' 等' : ''}`
        );
      }
      ops = filtered.ops;
    }
  }

  // changeName 范围过滤（2026-12-29-spec-sync-scope-and-adaptive-timeout FR-02）：
  // 带变更名的同步只推该变更自有目录 + 非 changes 共享路径；全树入口（changeName=null）不滤。
  if (changeName) {
    const beforeScope = ops.length;
    ops = ops.filter((op) => isOpInChangeScope(op, changeName));
    if (ops.length !== beforeScope) {
      debugLog(`[spec-sync] change 范围过滤: ${beforeScope} → ${ops.length} ops（只保该变更目录与非 changes 共享路径）: ${logLabel}`);
    }
  }

  const hasDivergence = divergenceConflicts.length > 0;
  if (ops.length === 0 && !hasDivergence) {
    if (usingConfirmed && baselineDirty) {
      try { saveConfirmedBaseline(specRoot, baselineState); } catch { /* fail-soft：下次重算 */ }
    }
    debugLog(`[spec-sync] 无差异，跳过同步: ${logLabel}`);
    clearStaleTombstoneMarkers(specRoot);
    clearFailStreakPrefix(specRoot, logLabel);
    return { synced: 0, ok: true };
  }

  // 3. POST ops（2026-11-04-sync-push-chunking：分批顺序推送——单批大积压在单请求
  //    预算内上传+服务端 apply 双超零落地；切块后每块独立提交，失败即停下轮续传）
  try {
    const chunks = chunkOpsForPush(ops);
    if (chunks.length > 1) {
      console.log(`[spec-sync] 推送分批：${ops.length} ops 切 ${chunks.length} 块顺序提交（块上限 ${resolveChunkOps()} ops / ${Math.round(resolveChunkBytes() / 1024)}KB 估算）: ${logLabel}`);
    }
    let landedChunks = 0;
    // 每块唯一 operation_id（同块重试复用同一 id——P2 幂等键语义；协议字段映射收口 toProtocolPayload）
    const opIdByChunk = new WeakMap();
    const opIdForChunk = (chunk) => {
      let id = opIdByChunk.get(chunk);
      if (!id) { id = `chunk-${randomUUID()}`; opIdByChunk.set(chunk, id); }
      return id;
    };
    // 2026-11-28-spec-sync-push-adaptive-timeout：单块发送器（超时按块字节自适应，FR-01）；
    // 失败分两类——HTTP 非 2xx 抛 PushHttpError（不降级），超时/网络抛原生错误（可降级）。
    const sendChunk = async (subChunk) => {
      const payload = toProtocolPayload(subChunk, {
        operationId: opIdForChunk(subChunk),
        changeDirs: extractChangeDirs(subChunk),
        lease: opts.lease,
      });
      const res = await fetch(syncUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${platform.token}`,
          ...payload.headers,
        },
        body: JSON.stringify(payload.body),
        signal: withSignal(resolvePushTimeoutMs(estimateChunkBytes(subChunk))),
      });
      if (!res.ok) {
        const raw = await res.text().catch(() => '');
        throw new PushHttpError(res.status, raw);
      }
      return await res.json().catch(() => ({}));
    };
    const body = { conflict: false, server_versions: {}, platform_deleted: [] };
    const receiptConflicts = [];
    for (let ci = 0; ci < chunks.length; ci++) {
      const result = await pushChunkWithFallback(sendChunk, chunks[ci]);
      if (!result.ok) {
        const err = result.err;
        const landedNote = landedChunks > 0 ? `（前 ${landedChunks}/${chunks.length} 块已落地，下轮自动续传未落地部分）` : '';
        if (err instanceof PushHttpError) {
          const detail = describeErrorBody(err.status, err.raw);
          // FR-04：失败计数按类别分键（http），超时/网络错误不掩盖服务端业务错误。
          const failCount = bumpFailStreak(specRoot, `${logLabel}:http`, detail);
          const line = `[spec-sync] 同步请求失败 HTTP ${err.status}（文件树本次未同步，下次自动重试）${landedNote}: ${logLabel}${detail ? ` —— ${detail}` : ''}`;
          if (isConnectionClassStatus(err.status)) syncConnectionWarn(line);
          else console.warn(line);
          if (failCount >= FAIL_STREAK_ESCALATE_AT) {
            console.warn(`🚨 [spec-sync] 已连续 ${failCount} 次 HTTP 同步失败——平台文件树可能持续落后（变更中心或仍显示「进行中」/旧内容）: ${logLabel}`);
          }
        } else {
          const category = err && err.name === 'TimeoutError' ? 'timeout' : 'net';
          const failCount = bumpFailStreak(specRoot, `${logLabel}:${category}`, describeSyncError(err));
          const line = `[spec-sync] 同步异常（文件树本次未同步，下次自动重试）${landedNote}: ${logLabel}: ${describeSyncError(err)}`;
          syncConnectionWarn(line);
          if (failCount >= FAIL_STREAK_ESCALATE_AT) {
            console.warn(`🚨 [spec-sync] 已连续 ${failCount} 次${category === 'timeout' ? '超时' : '网络'}同步失败——平台文件树可能持续落后（变更中心或仍显示「进行中」/旧内容）: ${logLabel}`);
          }
        }
        return { synced: 0, ok: false };
      }
      landedChunks += 1;
      if (result.split > 0) debugLog(`[spec-sync] 第 ${ci + 1} 块经 ${result.split} 次二分降级后落地（${chunks[ci].length} ops）`);
      // 块响应合并成单批等价形状：conflict 任一块命中即真；server_versions /
      // platform_deleted 逐块累积（块间路径互斥——computeSpecOps 每 path 至多一 op）。
      for (const chunkBody of result.bodies) {
        if (chunkBody.conflict) body.conflict = true;
        Object.assign(body.server_versions, chunkBody.server_versions || {});
        if (Array.isArray(chunkBody.platform_deleted)) body.platform_deleted.push(...chunkBody.platform_deleted);
      }
      // 逐项回执 → 确认基线前移并立即原子落盘（部分成功后前块确认不回退，下轮按确认基线续传）
      const pairs = result.pairs || result.bodies.map((b) => ({ ops: chunks[ci], body: b }));
      for (const pair of pairs) {
        const sentOps = pair.ops || chunks[ci];
        const receipt = parseReceipt(pair.body, sentOps) || legacyReceipt(pair.body, sentOps);
        const applied = applyReceipt(baselineState, receipt, sentOps, { at: new Date().toISOString() });
        baselineState = applied.baseline;
        if (Array.isArray(applied.conflicts) && applied.conflicts.length > 0) receiptConflicts.push(...applied.conflicts);
        try {
          // legacy 路径只有真产生确认条目（整批成功/部分成功）才建立确认基线文件；
          // 全冲突响应（无 confirmed 项）不落空基线，避免下一轮被误当「有确认基线」改道。
          if (usingConfirmed || Object.keys(baselineState.entries).length > 0) {
            saveConfirmedBaseline(specRoot, baselineState);
          }
        } catch (err) {
          // R-05 fail-closed：回执落盘失败不继续发送下一块（下轮按磁盘确认基线重算）
          console.warn(`[spec-sync] 确认基线落盘失败（停止后续块发送，下轮按磁盘确认基线重算）: ${err.message}`);
          return { synced: 0, ok: false };
        }
      }
      if (chunks.length > 1) debugLog(`[spec-sync] 分批 ${ci + 1}/${chunks.length} 落地（${chunks[ci].length} ops）`);
    }
    if (body.conflict || hasDivergence || (usingConfirmed && receiptConflicts.length > 0)) {
      // HUB-08 冲突闭环：落 spec-sync-conflict-<change>.json（与进度 sync-conflict-* 同目录），
      // 供 platform status 列出 + platform resolve 三态处置。此前只 warn 返回，下次 sync 用
      // 同一 base_version 继续冲突循环，无人工裁决入口。
      //
      // 坑 quicksync-conflict-granularity（2026-09-03 实证 164 个旧归档整树冲突）：GET 清单
      // → 全树 hash → POST 的竞态窗内他端推进，base_version 过期引发大规模「假冲突」——
      // 这些文件本地根本没改（与本次 quick 零交集），却把冲突文件坐实、后续自动同步进
      // resolve 流程。冲突粒度收窄：follower（本地未改动，内容基线/mtime 判定）自动跟随
      // 服务器、不进冲突文件；服务器「冲突 op 跳过、其余照常 apply」语义下本会话真改动
      // 已落——follower 清空即视为本轮同步成功（写基线，下次起 pre-POST 即拦）。
      const serverVersions = body.server_versions || {};
      // 墓碑拒收通道（runbook spec-push-conflict-recovery 待修①，2026-09-25 实证）：平台
      // apply_ops 对带 platform_deleted 墓碑的路径**无条件拒收**（与版本无关，update 的
      // base=version 完全匹配仍拒）。此前 CLI 只消费 server_versions → 墓碑拒收被译成
      // 「又有更新/版本冲突」，resolve --keep-local 重推永远无效（转圈）。墓碑路径从版本
      // 冲突叙事中分离：恢复走平台 manifest-heal 通道（2026-09-26-manifest-heal-endpoint）。
      const tombstoned = Array.isArray(body.platform_deleted)
        ? body.platform_deleted.filter((p) => typeof p === 'string')
        : [];
      const tombSet = new Set(tombstoned);
      // 冲突条目（确认基线路径：divergence 本地判定 + 回执逐项冲突；legacy 路径无该映射）
      const conflictEntryByPath = new Map();
      let followers;
      let real;
      if (usingConfirmed) {
        real = {};
        for (const e of [...divergenceConflicts, ...receiptConflicts]) {
          if (!e || !e.path) continue;
          if (!conflictEntryByPath.has(e.path)) conflictEntryByPath.set(e.path, e);
          real[e.path] = Number.isInteger(e.server_version)
            ? e.server_version
            : (serverVersions[e.path] ?? null);
        }
        followers = followedPaths;
      } else {
        const partitioned = opts.forcePush
          ? { followers: [], real: serverVersions }
          : partitionConflictPaths(serverVersions, localFiles, baseHashes, lastSyncTs);
        followers = partitioned.followers;
        real = partitioned.real;
      }
      const realPaths = Object.keys(real).filter((p) => !tombSet.has(p));
      // 全树入口（changeName=null）冲突归因：单一变更 → 该变更名（冲突文件/markers 与
      // per-change 流程同名兼容）；跨变更 → 'full-tree' 单文件合并裁决。
      const conflictLabel = changeName || attributeChangeLabel(realPaths);

      // 纯墓碑形态：版本冲突面为空、拒收全是墓碑 → 不写/不清通用冲突标记（clear 会把
      // 状态洗成「已消解」误导 status），单独落冲突文件 + 正确恢复指引。
      if (realPaths.length === 0 && tombstoned.length > 0) {
        // 归因记账（2026-10-09 FR-01）：按被删变更落 spec-sync-conflict-<被删变更>.json
        // （不再用当轮同步标签——91 条累积根因），幂等合并；横幅按被删变更单根因叙事。
        const { byChange, written } = writeTombstoneAttribution(specRoot, tombstoned);
        console.warn('');
        for (const [name, paths] of byChange) {
          console.warn(`⚠️ [spec-sync] 变更 ${name} 被平台删除墓碑拒收（${paths.length} 个路径，非版本冲突，resolve --keep-local 重推无效）: ${paths.slice(0, 5).join(', ')}${paths.length > 5 ? ' 等' : ''}`);
        }
        console.warn(`⚠️ 恢复通道：平台 manifest-heal（清墓碑后重推即闭环）或 tombstone_cleanup 收敛本机目录；详情: ${written.join(', ') || '(写入失败)'}`);
        return { synced: 0, conflict: true, serverVersions: {}, tombstoned, conflictPath: written[0] || null, tombstonedChanges: [...byChange.keys()] };
      }
      const tombNote = tombstoned.length > 0
        ? `\n⚠️ 另有 ${tombstoned.length} 个路径被平台删除墓碑拒收（非版本冲突，resolve 无效；恢复走平台 manifest-heal）: ${tombstoned.slice(0, 5).join(', ')}${tombstoned.length > 5 ? ' 等' : ''}`
        : '';

      // 冲突横幅降噪（坑 spec-sync-conflict-banner-spam，与 sync() 进度侧 2026-08-23 修法同族）：
      // 未决 spec 树冲突存在期间，每步自动同步都会对同一批真冲突路径再撞一次——此前每轮
      // 重写冲突文件 + 空行+全幅双线横幅（含整包 server_versions JSON dump），「已卡死不会
      // 自愈」连环刷屏。冲突文件在且冲突集未变 = 用户已被告知：重复轮次单行提示（可见但不
      // 吓人），不重写文件（created_at 稳定，status 红标语义不变）；冲突集变化才重写+全幅。
      // forcePush（resolve --keep-local 刚裁决完重推）不参与去重——需真实判定与文件刷新。
      const pendingSame = !opts.forcePush && realPaths.length > 0 && isSamePendingSpecConflict(specRoot, conflictLabel, realPaths);
      if (pendingSame) {
        if (followers.length > 0) {
          debugLog(`[spec-sync] ${followers.length} 个本地未改动文件自动跟随服务器: ${followers.slice(0, 5).join(', ')}${followers.length > 5 ? ' 等' : ''}`);
        }
        console.warn(`⚠️ [spec-sync] 变更 ${conflictLabel} 存在未决 spec 树冲突（${realPaths.length} 个文件待裁决，本轮非冲突改动已照常同步）。处理：sillyspec platform resolve ${conflictLabel} --keep-local | --take-platform | --abort`);
        return { synced: 0, conflict: true, serverVersions: real, autoResolved: followers.length, conflictPath: runtimeStatePath(join(specRoot, '.runtime'), `spec-sync-conflict-${conflictLabel}.json`), suppressed: true };
      }
      if (followers.length > 0) {
        console.warn(`[spec-sync] ${followers.length} 个本地未改动文件自动跟随服务器（正常多端前进，无需人工裁决）: ${followers.slice(0, 5).join(', ')}${followers.length > 5 ? ' 等' : ''}`);
      }
      if (realPaths.length === 0) {
        writeLastSyncTs(specRoot);
        writeBaseSnapshot(specRoot, localFiles);
        clearSpecConflictMarker(specRoot, conflictLabel);
        noteSyncSuccess();
        clearFailStreakPrefix(specRoot, logLabel);
        console.log(`[spec-sync] 冲突已自动消解（0 个需人工裁决；本会话改动 ${ops.length - followers.length > 0 ? '已同步' : '无差异'}）: ${conflictLabel}`);
        return { synced: Math.max(ops.length - followers.length, 0), ok: true, conflict: false, autoResolved: followers.length };
      }
      // 冲突记录扩展字段（确认基线路径）：common_baseline / local_hashes / server_hashes 三映射
      // （单条 buildConflictEntry 结果按 path 聚合；既有 server_versions/conflicting_paths 语义不变）
      const conflictMapping = (() => {
        if (!usingConfirmed || conflictEntryByPath.size === 0) return {};
        const common_baseline = {};
        const local_hashes = {};
        const server_hashes = {};
        let any = false;
        for (const p of realPaths) {
          const e = conflictEntryByPath.get(p);
          if (!e) continue;
          any = true;
          common_baseline[p] = e.common_baseline;
          local_hashes[p] = e.local_hash;
          server_hashes[p] = e.server_hash;
        }
        return any ? { common_baseline, local_hashes, server_hashes } : {};
      })();
      let conflictPath = null;
      try {
        const runtimeDir = join(specRoot, '.runtime');
        mkdirSync(runtimeDir, { recursive: true });
        conflictPath = runtimeStatePath(runtimeDir, `spec-sync-conflict-${conflictLabel}.json`);
        writeFileSync(conflictPath, JSON.stringify({
          change: conflictLabel,
          kind: 'spec-tree',
          created_at: new Date().toISOString(),
          server_versions: real,
          conflicting_paths: realPaths,
          ...(tombstoned.length > 0 ? { platform_deleted: tombstoned } : {}),
          auto_followed: followers,
          ...conflictMapping,
          note: 'spec 树文件冲突（仅列本地真改动文件；本地未改动文件已自动跟随服务器）。resolve --keep-local 以本地为准重推；--take-platform 拉平台 bundle 覆盖冲突文件（接受服务器版本，2026-09-03 起支持）',
        }, null, 2) + '\n', 'utf8');
      } catch (e) {
        console.warn(`[spec-sync] 冲突文件写入失败（冲突信息仅打印）: ${e.message}`);
      }
      // 横幅只列前 5 个路径（截断防刷屏，坑 spec-sync-conflict-banner-spam）：逐文件服务器
      // 版本在冲突详情文件里，不再整包 JSON.stringify dump 到终端。
      const shownPaths = realPaths.slice(0, 5).join(', ') + (realPaths.length > 5 ? ' 等' : '');
      console.warn('');
      console.warn(`⚠️ [spec-sync] 检测到 spec 树冲突（${realPaths.length} 个文件: ${shownPaths}；逐文件服务器版本见冲突详情文件）`);
      if (tombNote) console.warn(`⚠️ [spec-sync]${tombNote.trim()}`);
      console.warn(`⚠️ 处置：sillyspec platform resolve ${conflictLabel} --keep-local | --take-platform | --abort（冲突详情: ${conflictPath || '(写入失败)'}）`);
      return { synced: 0, conflict: true, serverVersions: real, autoResolved: followers.length, conflictPath };
    }
    noteSyncSuccess();
    clearFailStreakPrefix(specRoot, logLabel);
    console.log(`[spec-sync] 已同步 ${ops.length} 个文件变更: ${logLabel}`);
    // 本轮无冲突 = 此前的未决 spec 树冲突已不存在，清残留标记（否则 status 永久红标、
    // 横幅去重单行提示不消——坑 spec-sync-conflict-banner-spam）。全树入口
    // （changeName=null，2026-10-11-sync-conflict-tri-fix FR-03）按归因清：只清本轮
    // ops 触及变更的标记——未触及变更的未决冲突不因全树绿而误清。
    if (changeName) {
      clearSpecConflictMarker(specRoot, changeName);
    } else {
      for (const name of new Set(ops.map((o) => attributeChangeLabel([o.path])))) {
        if (name !== 'full-tree') clearSpecConflictMarker(specRoot, name);
      }
    }
    clearStaleTombstoneMarkers(specRoot);
    writeLastSyncTs(specRoot);
    writeBaseSnapshot(specRoot, localFiles);
    return { synced: ops.length, ok: true };
  } catch (err) {
    const outerCategory = err && err.name === 'TimeoutError' ? 'timeout' : 'net';
    const failCount = bumpFailStreak(specRoot, `${logLabel}:${outerCategory}`, describeSyncError(err));
    const line = `[spec-sync] 同步异常（文件树本次未同步，下次自动重试）: ${logLabel}: ${describeSyncError(err)}`;
    syncConnectionWarn(line); // 网络/超时/熔断均连接类
    if (failCount >= FAIL_STREAK_ESCALATE_AT) {
      console.warn(`🚨 [spec-sync] 已连续 ${failCount} 次${outerCategory === 'timeout' ? '超时' : '网络'}同步失败——平台文件树可能持续落后（变更中心或仍显示「进行中」/旧内容）: ${logLabel}`);
    }
    return { synced: 0, ok: false };
  }
}

export default {
  walkSpecTree,
  hashFiles,
  computeSpecOps,
  extractChangeDirs,
  filterStaleUpdates,
  dropFollowServerUpdates,
  partitionConflictPaths,
  chunkOpsForPush,
  syncSpecTree,
};
