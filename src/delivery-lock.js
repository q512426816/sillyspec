/**
 * delivery-lock.js — B/C 唯一共享严格 O_EXCL 短锁（2026-12-14-delivery-boundary-review task-01，D-008@v2 / D-011@v1）。
 *
 * 为什么不薄封装 src/quicklog.js:withFileLock（S2 首轮审查 P0-1 实证）：
 *   - quicklog 的 parseLockHolder 不解析 host，isPidAlive 仅探本机 pid；异机锁的 pid 在本机多半不存在
 *     → 0ms 即按 stale 偷锁；且超过 staleMs（30s）无条件盲偷损坏/未知锁。两者都破坏跨机互斥。
 *   - 仅 async 形态，C 的同步进度方法（step-store.js:117 / stage-machine.js:79,690）无法 await。
 * 本模块独立实现严格 O_EXCL 循环，同时导出异步 `withStrictLock`、同步 `withStrictLockSync`（Atomics.wait
 * 退避）与 `acquireDirClaim`（短期目录占用凭据）。
 *
 * 统一规则（design.md §3.3，B/C 逐字对齐）：
 *   - 锁目录 `<realpathSync.native(specBase)>/.locks/`（独立于 changes/ 与 archive/，归档移动不动锁）
 *   - 4 类锁键：boundary-<projectHash>-<key>.lock / master-<projectHash>-<key>.lock /
 *     child-<projectHash>-<key>.lock / claim-<specRootHash>-<dirKey>.claim
 *   - 持有者 JSON `{ pid, host, session, startedAt, purpose, nonce }`
 *   - 每次 EEXIST 强制核验：空内容（持有者刚创建尚未写入的瞬态）按短暂 wait 重试，至超时仍空才按
 *     `unknown_lock_holder` fail-closed；不可解析/缺字段 → 立即 `unknown_lock_holder`；host ≠ 本机 → 立即
 *     `remote_lock_active`（禁止按 staleMs 盲偷）；仅同机且 pid 已退出才进入回收
 *   - 死锁回收必须在回收守卫下重新确认身份（D-011@v1，2026-12-15 外部核查 P0-1：直接「观察→rename→事后比对」
 *     会移动并发者刚取得的活锁 → 双临界区）：每把锁配 `<lockPath>.reap-guard`（O_EXCL 独占、持有者 JSON、
 *     不参与类间锁序、**不自动抢占**——守卫持有者已退出则 `reclaim_guard_stuck` 保守停止并给恢复指引）。
 *     回收三步：① 取守卫 → ② 守卫内重新读取并重新分类，仅仍为同机死 pid 才继续 → ③ rename 到唯一副本，
 *     与守卫内读到的全文比对一致才删除。互斥论证：移除 lockPath 仅两条路径——活持有者自身 releaseLock
 *     （全文比对 myId）与守卫持有者的回收 rename；新建 lockPath 仅经 O_EXCL 且需原位为空 → 守卫内
 *     「读→rename」区间 lockPath 不可能被他人改变，被移动的必是已确认的死锁。
 *     比对失配（不变量被外力破坏）→ `lock_recover_conflict` 保守停止并保留副本（不 unlink 丢弃）。
 *   - `.reap-guard` / `.reap-<nonce>-<rand>` 为守卫/协议副本文件，非锁文件，不参与任何锁判定与同键重入表
 *   - 进程内持有栈校验：同键重入或跨类违序（持 boundary 时申请 master/child）→ `lock_order_violation`；
 *     登记锁序 withMainRepoLock ⊃ master ⊃ child（反向等待违例）
 *   - 锁仅持有于磁盘提交窗口，不跨用户等待，无长驻进程；释放前全文比对 myId 才 unlink（防误删他人锁）
 *   - `withStrictLockSync` 严禁在 db.transaction 内调用（Atomics.wait 阻塞事件循环会放大 SQLITE_BUSY）
 */
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { hostname } from 'node:os'
import { join } from 'node:path'

const KINDS = Object.freeze({ boundary: 'boundary', master: 'master', child: 'child', claim: 'claim' })
const HOLDER_KEYS = Object.freeze(['pid', 'host', 'session', 'startedAt', 'purpose', 'nonce'])
/** 类间锁序：编号小者必须更外层；持大编号者不得再申请小编号。 */
const KIND_RANK = Object.freeze({ boundary: 0, master: 1, child: 2 })
const GUARD_SUFFIX = '.reap-guard'
const TRANSIENT = new Set(['EPERM', 'EBUSY', 'ENOTEMPTY'])

const heldStack = []

export class LockError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'LockError'
    this.code = code
    Object.assign(this, extra)
  }
}

function sha16(s) { return createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16) }

/** 锁键片段消毒：仅保留 [\w.-]，其余字符替换为 ~ 并附 hash 防碰撞。 */
function keyFragment(k) {
  const s = String(k ?? '')
  if (/^[\w.\-]+$/.test(s)) return s
  return `${s.replace(/[^\w.\-]/g, '~').slice(0, 48)}-${sha16(s)}`
}

export function lockDirFor(specBase) {
  let real = String(specBase)
  try { real = realpathSync.native(specBase) } catch { /* 不存在时按原路径 */ }
  return join(real, '.locks')
}

/** 解析锁文件路径。lockSpec: { kind, project, key, specBase }；claimSpec: { kind:'claim', dirKey, specBase }。 */
export function resolveLockPath(spec) {
  if (!spec || !KINDS[spec.kind]) throw new LockError('invalid_lock_spec', `非法锁规格：kind 须为 ${Object.keys(KINDS).join(' | ')}`)
  if (!spec.specBase) throw new LockError('invalid_lock_spec', '非法锁规格：缺 specBase')
  const dir = lockDirFor(spec.specBase)
  if (spec.kind === 'claim') {
    if (!spec.dirKey) throw new LockError('invalid_lock_spec', 'claim 规格缺 dirKey')
    return join(dir, `claim-${sha16(realpathSafe(spec.specBase))}-${keyFragment(spec.dirKey)}.claim`)
  }
  if (!spec.project || !spec.key) throw new LockError('invalid_lock_spec', `${spec.kind} 规格缺 project 或 key`)
  return join(dir, `${spec.kind}-${sha16(spec.project)}-${keyFragment(spec.key)}.lock`)
}

function realpathSafe(p) { try { return realpathSync.native(p) } catch { return String(p) } }

function makeHolder(purpose, session) {
  return JSON.stringify({
    pid: process.pid,
    host: hostname(),
    session: session || null,
    startedAt: new Date().toISOString(),
    purpose: purpose || null,
    nonce: randomBytes(6).toString('hex'),
  })
}

function isPidAlive(pid) {
  try { process.kill(pid, 0); return true } catch (e) { return Boolean(e && e.code === 'EPERM') }
}

/** 解析持有者 JSON；不可解析或任一必需键缺失/类型非法 → null。 */
export function parseLockHolder(text) {
  let j
  try { j = JSON.parse(text) } catch { return null }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null
  for (const k of HOLDER_KEYS) if (!(k in j)) return null
  if (!Number.isInteger(j.pid) || j.pid <= 0) return null
  if (typeof j.host !== 'string' || !j.host) return null
  if (typeof j.nonce !== 'string' || !j.nonce) return null
  return j
}

/**
 * 对在场锁文件分类：{ action: 'reclaim', holder, text } | { action: 'wait', holder?, reason? } | { action: 'retry' } | { action: 'fail', code }。
 * 禁止按 mtime/staleMs 盲偷：未知持有者与异机锁一律 fail-closed；空内容视为写入瞬态（短暂 wait）。
 */
export function classifyExistingLock(lockPath) {
  let text
  try { text = readFileSync(lockPath, 'utf8') } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return { action: 'retry' }
    return { action: 'fail', code: 'unknown_lock_holder', message: `锁文件不可读（${e && e.code ? e.code : e}）：${lockPath}` }
  }
  if (text === '') return { action: 'wait', holder: null, reason: 'empty' }
  const holder = parseLockHolder(text)
  if (!holder) return { action: 'fail', code: 'unknown_lock_holder', message: `锁文件内容损坏或缺少必需字段（pid/host/session/startedAt/purpose/nonce）——禁止盲偷，请人工核实后处理：${lockPath}` }
  if (holder.host !== hostname()) {
    return { action: 'fail', code: 'remote_lock_active', message: `锁由其他机器持有（host=${holder.host} pid=${holder.pid}）——本机无法证实其进程已退出，禁止回收：${lockPath}`, holder }
  }
  if (!isPidAlive(holder.pid)) return { action: 'reclaim', holder, text }
  return { action: 'wait', holder }
}

function guardPathFor(lockPath) { return `${lockPath}${GUARD_SUFFIX}` }

const RECOVERY_HINT = '人工恢复指引：① 按守卫内 pid/host 核实该进程已退出；② 确认无其他进程在锁目录活跃后删除守卫文件；③ 重试原命令（死锁由回收流程自动处理）。系统活跃时禁止手删任何 .lock 文件（外力窗口下 rename 可能移走新活锁，比对失配只能保留副本无法召回）。'

/** 守卫内重分类后的回收动作（同步 fs 原语；守卫由调用方持有并在 finally 释放）。 */
function reclaimUnderGuard(lockPath, fresh) {
  if (fresh.action !== 'reclaim') return { reclaimed: false, reason: fresh.action }
  const claim = `${lockPath}.reap-${fresh.holder.nonce}-${randomBytes(4).toString('hex')}`
  try { renameSync(lockPath, claim) } catch (e) {
    return { reclaimed: false, reason: e && TRANSIENT.has(e.code) ? 'rename_busy' : 'rename_failed' }
  }
  let claimText
  try { claimText = readFileSync(claim, 'utf8') } catch { claimText = null }
  if (claimText === fresh.text) {
    try { unlinkSync(claim) } catch { /* 竞态：他人已处理 */ }
    return { reclaimed: true }
  }
  // 不变量被外力破坏（守卫内 lockPath 仍被替换）：原位空则放回；原位被占 → 保留副本保守停止（不 unlink，防双临界区）
  if (!existsSync(lockPath)) {
    try { renameSync(claim, lockPath); return { reclaimed: false, reason: 'restored' } } catch { /* 落入下方停止 */ }
  }
  throw new LockError('lock_recover_conflict', `回收竞争冲突：锁「${lockPath}」在回收守卫内被外力替换，被移出的锁副本保留于「${claim}」——保守停止，请人工核实两处后重试`, { claimPath: claim, lockPath })
}

/** O_EXCL 创建（写持有者 JSON）；成功返回 true，EEXIST 返回 false，瞬态 EPERM/EBUSY 返回 'transient'，其他抛错。 */
function tryCreate(path, text) {
  let fd = null
  try {
    fd = openSync(path, 'wx')
    writeSync(fd, text)
    closeSync(fd)
    return true
  } catch (e) {
    if (fd !== null) { try { closeSync(fd) } catch { /* ignore */ } }
    if (e && e.code === 'EEXIST') return false
    if (e && TRANSIENT.has(e.code)) return 'transient'
    throw new LockError('lock_acquire_failed', `取锁异常（${e && e.code ? e.code : e.message}）：${path}`)
  }
}

/**
 * 取回收守卫（同步）。守卫不自动抢占：损坏/异机 → reclaim_guard_blocked；持有者已退出 → reclaim_guard_stuck（保守停止）。
 * 返回 myId 供 releaseGuard 全文比对释放。
 */
function acquireGuardSync(guardPath, lockPath, { timeoutMs = 10_000, retryMs = 25 } = {}) {
  const deadline = Date.now() + timeoutMs
  const myId = makeHolder('reap-guard', null)
  for (;;) {
    const r = tryCreate(guardPath, myId)
    if (r === true) return myId
    if (r === 'transient') {
      if (Date.now() >= deadline) throw new LockError('lock_timeout', `等待回收守卫超时（${timeoutMs}ms）：${guardPath}（持续 EPERM/EBUSY）`, { guardPath, lockPath })
      sleepSync(retryMs); continue
    }
    const cls = classifyExistingLock(guardPath)
    if (cls.action === 'retry') continue
    if (cls.action === 'fail') throw new LockError('reclaim_guard_blocked', `回收守卫不可核验（${cls.code}）——禁止回收锁「${lockPath}」，请人工核实后处理：${guardPath}`, { guardPath, lockPath, holder: cls.holder })
    if (cls.action === 'reclaim') throw new LockError('reclaim_guard_stuck', `回收守卫「${guardPath}」的持有者（pid=${cls.holder.pid} host=${cls.holder.host}）已退出但守卫未释放——保守停止、不自动抢占（抢占守卫会破坏回收互斥）。${RECOVERY_HINT}`, { guardPath, lockPath, holder: cls.holder })
    if (Date.now() >= deadline) throw new LockError('lock_timeout', `等待回收守卫超时（${timeoutMs}ms）：${guardPath}${cls.holder ? `（持有者 pid=${cls.holder.pid} host=${cls.holder.host}）` : '（守卫内容为空）'}`, { guardPath, lockPath })
    sleepSync(retryMs)
  }
}

async function acquireGuardAsync(guardPath, lockPath, { timeoutMs = 10_000, retryMs = 25 } = {}) {
  const deadline = Date.now() + timeoutMs
  const myId = makeHolder('reap-guard', null)
  for (;;) {
    const r = tryCreate(guardPath, myId)
    if (r === true) return myId
    if (r === 'transient') {
      if (Date.now() >= deadline) throw new LockError('lock_timeout', `等待回收守卫超时（${timeoutMs}ms）：${guardPath}（持续 EPERM/EBUSY）`, { guardPath, lockPath })
      await sleepAsync(retryMs); continue
    }
    const cls = classifyExistingLock(guardPath)
    if (cls.action === 'retry') continue
    if (cls.action === 'fail') throw new LockError('reclaim_guard_blocked', `回收守卫不可核验（${cls.code}）——禁止回收锁「${lockPath}」，请人工核实后处理：${guardPath}`, { guardPath, lockPath, holder: cls.holder })
    if (cls.action === 'reclaim') throw new LockError('reclaim_guard_stuck', `回收守卫「${guardPath}」的持有者（pid=${cls.holder.pid} host=${cls.holder.host}）已退出但守卫未释放——保守停止、不自动抢占（抢占守卫会破坏回收互斥）。${RECOVERY_HINT}`, { guardPath, lockPath, holder: cls.holder })
    if (Date.now() >= deadline) throw new LockError('lock_timeout', `等待回收守卫超时（${timeoutMs}ms）：${guardPath}${cls.holder ? `（持有者 pid=${cls.holder.pid} host=${cls.holder.host}）` : '（守卫内容为空）'}`, { guardPath, lockPath })
    await sleepAsync(retryMs)
  }
}

function releaseGuard(guardPath, myId) { releaseLock(guardPath, myId) }

/** 守卫下回收死锁（同步）：守卫内重新分类确认仍为同机死 pid 才 rename。 */
function reclaimDeadLock(lockPath, opts) {
  const guardPath = guardPathFor(lockPath)
  const g = acquireGuardSync(guardPath, lockPath, opts)
  try { return reclaimUnderGuard(lockPath, classifyExistingLock(lockPath)) } finally { releaseGuard(guardPath, g) }
}

async function reclaimDeadLockAsync(lockPath, opts) {
  const guardPath = guardPathFor(lockPath)
  const g = await acquireGuardAsync(guardPath, lockPath, opts)
  try { return reclaimUnderGuard(lockPath, classifyExistingLock(lockPath)) } finally { releaseGuard(guardPath, g) }
}

function checkOrder(lockPath, kind) {
  if (heldStack.some((h) => h.lockPath === lockPath)) {
    throw new LockError('lock_order_violation', `同键重入：本进程已持有「${lockPath}」，禁止重复申请（嵌套取锁会自旋至超时）`)
  }
  for (const h of heldStack) {
    // boundary 独占：B 须先放 boundary 锁再调 C——持 boundary 时禁止申请任何锁；持任何锁时禁止申请 boundary
    if (h.kind === 'boundary' || kind === 'boundary') {
      throw new LockError('lock_order_violation', `跨类锁序违例：boundary 锁必须独立持有——持有 ${h.kind} 锁「${h.lockPath}」期间禁止申请 ${kind} 锁「${lockPath}」（B 须先放 boundary 再调 C）`)
    }
    // master ⊃ child：允许持 master 申请 child；禁止持 child 反向申请 master
    if (KIND_RANK[kind] < KIND_RANK[h.kind]) {
      throw new LockError('lock_order_violation', `跨类锁序违例：持有 ${h.kind} 锁「${h.lockPath}」期间禁止反向申请 ${kind} 锁「${lockPath}」（锁序 master ⊃ child，反向等待禁止）`)
    }
  }
}

function sleepSync(ms) {
  if (ms <= 0) return
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}
const sleepAsync = (ms) => new Promise((r) => setTimeout(r, ms))

function timeoutError(cls, lockPath, timeoutMs) {
  if (cls.reason === 'empty') return new LockError('unknown_lock_holder', `锁文件为空且持续至超时（${timeoutMs}ms）——可能为持有者创建后未写入即崩溃，禁止盲偷，请人工核实无活跃进程后处理：${lockPath}`, { lockPath })
  const h = cls.holder
  return new LockError('lock_timeout', `文件锁超时（${timeoutMs}ms）：${lockPath}${h ? `（持有者 pid=${h.pid} host=${h.host}${h.purpose ? ` purpose=${h.purpose}` : ''}——进程${isPidAlive(h.pid) ? '仍在运行，等它结束勿删锁' : '已退出'}）` : ''}`, { lockPath })
}

/** 同步获取循环（受 timeoutMs 退避约束；Windows 瞬态 EPERM/EBUSY 走退避而非误判）。 */
function acquireSync(lockPath, myId, { timeoutMs = 10_000, retryMs = 25 } = {}) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const r = tryCreate(lockPath, myId)
    if (r === true) return
    if (r === 'transient') {
      if (Date.now() >= deadline) throw new LockError('lock_timeout', `文件锁超时（${timeoutMs}ms）：${lockPath}（持续 EPERM/EBUSY——可能被杀毒/索引器占用）`)
      sleepSync(retryMs)
      continue
    }
    const cls = classifyExistingLock(lockPath)
    if (cls.action === 'fail') throw new LockError(cls.code, cls.message, { holder: cls.holder })
    if (cls.action === 'reclaim') {
      if (Date.now() >= deadline) throw new LockError('lock_timeout', `文件锁超时（${timeoutMs}ms）：${lockPath}（死锁回收竞争未收敛）`)
      reclaimDeadLock(lockPath, { timeoutMs: Math.max(deadline - Date.now(), 0), retryMs })
      sleepSync(retryMs)
      continue
    }
    if (Date.now() >= deadline) throw timeoutError(cls, lockPath, timeoutMs)
    sleepSync(retryMs)
  }
}

async function acquireAsync(lockPath, myId, { timeoutMs = 10_000, retryMs = 25 } = {}) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const r = tryCreate(lockPath, myId)
    if (r === true) return
    if (r === 'transient') {
      if (Date.now() >= deadline) throw new LockError('lock_timeout', `文件锁超时（${timeoutMs}ms）：${lockPath}（持续 EPERM/EBUSY）`)
      await sleepAsync(retryMs)
      continue
    }
    const cls = classifyExistingLock(lockPath)
    if (cls.action === 'fail') throw new LockError(cls.code, cls.message, { holder: cls.holder })
    if (cls.action === 'reclaim') {
      if (Date.now() >= deadline) throw new LockError('lock_timeout', `文件锁超时（${timeoutMs}ms）：${lockPath}（死锁回收竞争未收敛）`)
      await reclaimDeadLockAsync(lockPath, { timeoutMs: Math.max(deadline - Date.now(), 0), retryMs })
      await sleepAsync(retryMs)
      continue
    }
    if (Date.now() >= deadline) throw timeoutError(cls, lockPath, timeoutMs)
    await sleepAsync(retryMs)
  }
}

function releaseLock(lockPath, myId) {
  try { if (readFileSync(lockPath, 'utf8') === myId) unlinkSync(lockPath) } catch { /* 已被回收/移走，容忍 */ }
}

function ensureDir(p) { try { mkdirSync(p, { recursive: true }) } catch { /* 留给 openSync 抛真实原因 */ } }

/**
 * 同步严格短锁。⚠ 严禁在 db.transaction 内调用（Atomics.wait 阻塞会放大跨进程 SQLITE_BUSY）。
 * @param {{kind:'boundary'|'master'|'child',project:string,key:string,specBase:string,purpose?:string,session?:string}} lockSpec
 * @param {() => any} fn 临界区（同步）
 * @param {{timeoutMs?:number,retryMs?:number}} [opts]
 */
export function withStrictLockSync(lockSpec, fn, opts = {}) {
  const lockPath = resolveLockPath(lockSpec)
  checkOrder(lockPath, lockSpec.kind)
  ensureDir(join(lockPath, '..'))
  const myId = makeHolder(lockSpec.purpose, lockSpec.session)
  acquireSync(lockPath, myId, opts)
  const entry = { lockPath, kind: lockSpec.kind, myId }
  // 取锁后复核锁序：同进程 Promise.all 并发取两类锁时，两者都可能在对方入栈前通过前置校验——
  // 取锁成功再核一次，违例则释放并抛（防「boundary 独占」被并发取锁绕过）
  try { checkOrder(lockPath, lockSpec.kind) } catch (e) { releaseLock(lockPath, myId); throw e }
  heldStack.push(entry)
  try {
    return fn()
  } finally {
    heldStack.splice(heldStack.indexOf(entry), 1)
    releaseLock(lockPath, myId)
  }
}

/** 异步严格短锁。参数同 withStrictLockSync，fn 可为 async。 */
export async function withStrictLock(lockSpec, fn, opts = {}) {
  const lockPath = resolveLockPath(lockSpec)
  checkOrder(lockPath, lockSpec.kind)
  ensureDir(join(lockPath, '..'))
  const myId = makeHolder(lockSpec.purpose, lockSpec.session)
  await acquireAsync(lockPath, myId, opts)
  const entry = { lockPath, kind: lockSpec.kind, myId }
  try { checkOrder(lockPath, lockSpec.kind) } catch (e) { releaseLock(lockPath, myId); throw e } // 取锁后复核（同上）
  heldStack.push(entry)
  try {
    return await fn()
  } finally {
    heldStack.splice(heldStack.indexOf(entry), 1)
    releaseLock(lockPath, myId)
  }
}

/**
 * 短期目录占用凭据（C 建包窗口防误收编）：独占 'wx' 登记，返回 { path, release }。
 * 在场持有者同机死 pid 经回收守卫回收；未知/异机 fail-closed；不参与类间锁序（kind=claim 独立）。
 * @param {{dirKey:string,specBase:string,purpose?:string,session?:string}} claimSpec
 */
export function acquireDirClaim(claimSpec, opts = {}) {
  const lockPath = resolveLockPath({ ...claimSpec, kind: 'claim' })
  ensureDir(join(lockPath, '..'))
  const myId = makeHolder(claimSpec.purpose, claimSpec.session)
  acquireSync(lockPath, myId, opts)
  const entry = { lockPath, kind: 'claim', myId }
  heldStack.push(entry)
  let released = false
  return {
    path: lockPath,
    release() {
      if (released) return
      released = true
      heldStack.splice(heldStack.indexOf(entry), 1)
      releaseLock(lockPath, myId)
    },
  }
}

/** 测试/诊断辅助：当前进程持有的锁栈快照（只读副本）。 */
export function heldLocksSnapshot() { return heldStack.map((h) => ({ lockPath: h.lockPath, kind: h.kind })) }
