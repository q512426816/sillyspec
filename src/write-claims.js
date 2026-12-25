/**
 * write-claims.js — 写入声明（write-claims）核心（2026-12-18-shared-repo-change-ownership）。
 *
 * 定位：未提交改动的归属不能靠「观察文件变了」推断，必须记录可验证的写入事实：
 *   - PreToolUse 落写前快照（tool_use_id + 路径为键）；
 *   - PostToolUse 由 tool_input 推导期望写后内容，与磁盘一致才生成 verified claim；
 *   - claim 携带位置增强行锚（contentKey + contextKey + lineNo），防同内容异位碰撞；
 *   - promoteSessionClaims 以 claimId 为跨进程锁依据，锁内读写统一绑定记录 claim-bindings.json；
 *   - 蒸馏/模块索引等 CLI 写入通过 withReceipt 在实际物理写入点产生凭证，
 *     appendCliClaimReceipts 递归判定 preStateTrusted（不可信不得经第二次写入洗白）。
 *
 * 约束：纯 ESM、无新运行时依赖；所有写入 fail-open（调用方多为 hook，异常不得阻断工具）。
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, appendFileSync, writeFileSync, unlinkSync, openSync, closeSync, renameSync, statSync, readdirSync, readSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { execFileSync } from 'node:child_process'

/** 文本归一：CRLF/CR → LF（锚点与哈希计算统一口径）。 */
export function normalizeLF(text) {
  return String(text == null ? '' : text).replace(/\r\n?/g, '\n')
}

/** sha256 hex（字符串按 utf8；Buffer 原样）。 */
export function sha256Text(data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data == null ? '' : data), 'utf8')
  return createHash('sha256').update(buf).digest('hex')
}

/** 字节级换行归一（CRLF / 孤立 CR → LF），不触碰其它字节——有损 UTF-8 内容的字节比较用。 */
function normalizeLFBytes(buf) {
  const out = Buffer.allocUnsafe(buf.length)
  let n = 0
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i]
    if (b === 0x0d) { out[n++] = 0x0a; if (buf[i + 1] === 0x0a) i++ } else out[n++] = b
  }
  return out.subarray(0, n)
}

/** 无损 UTF-8 判定：utf8 解码再编码能还原原始字节（非法字节被 U+FFFD 替换即有损）。 */
export function isLosslessUtf8(buf) {
  if (!Buffer.isBuffer(buf)) return false
  return Buffer.from(buf.toString('utf8'), 'utf8').equals(buf)
}

/**
 * 写后验证（字节身份，task-02 第四次返修第 19 条）：
 * 磁盘内容无损 UTF-8 时按归一文本比较（保留 CRLF/CR 容忍）；有损（非法 UTF-8 字节被替换字符合并）时
 * 必须原始字节一致（换行归一后）——不同字节不得经有损解码合并后通过验证生成 verified claim。
 */
export function verifyPostContent({ diskBuffer, expectedPostText }) {
  if (!Buffer.isBuffer(diskBuffer)) return false
  const expected = Buffer.from(String(expectedPostText == null ? '' : expectedPostText), 'utf8')
  if (isLosslessUtf8(diskBuffer)) return normalizeLF(diskBuffer.toString('utf8')) === normalizeLF(expected.toString('utf8'))
  return normalizeLFBytes(diskBuffer).equals(normalizeLFBytes(expected))
}

/** 行内容键：同一文件同一行内容恒等（不含行号/上下文）。 */
export function lineKey(path, line) {
  return sha256Text(`${path}|${normalizeLF(line)}`)
}

function contextKeyOf(path, prevLine, line, nextLine) {
  return sha256Text(`${path}|${normalizeLF(prevLine)}|${normalizeLF(line)}|${normalizeLF(nextLine)}`)
}

/** 位置增强行锚：contentKey + contextKey + lineNo + change。 */
export function anchorFor({ path, line, prevLine = '', nextLine = '', lineNo = 0, change = 'added' }) {
  return {
    contentKey: lineKey(path, line),
    contextKey: contextKeyOf(path, prevLine, line, nextLine),
    lineNo: Number(lineNo) || 0,
    change,
  }
}

/** 行数组：去 CRLF，并去掉末尾换行产生的空串（行号从 1 起）。 */
function toLines(text) {
  const t = normalizeLF(text)
  const arr = t.split('\n')
  if (arr.length > 0 && arr[arr.length - 1] === '') arr.pop()
  return arr
}

/** LCS 行 diff（DP），返回 ops（行号为入参数组内 1 基）。 */
function lcsOps(a, b) {
  const n = a.length
  const m = b.length
  const width = m + 1
  const dp = new Int32Array((n + 1) * (m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * width + j] = a[i] === b[j]
        ? dp[(i + 1) * width + j + 1] + 1
        : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1])
    }
  }
  const ops = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push({ type: 'same', text: a[i], aNo: i + 1, bNo: j + 1 }); i++; j++ }
    else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) { ops.push({ type: 'del', text: a[i], aNo: i + 1 }); i++ }
    else { ops.push({ type: 'add', text: b[j], bNo: j + 1 }); j++ }
  }
  while (i < n) { ops.push({ type: 'del', text: a[i], aNo: i + 1 }); i++ }
  while (j < m) { ops.push({ type: 'add', text: b[j], bNo: j + 1 }); j++ }
  return ops
}

/**
 * 裁剪边界的位置歧义检查（在原始完整行序列上，而非裁剪后的中间块内计数）。
 * 公共前后缀裁剪会把连续重复行跑道的一部分吸进前后缀，中间块内计数看不到这些重复行；
 * 删除行 a[i] / 新增行 b[j] 若在完整序列中紧邻同内容行（跑道跨过裁剪边界），且该邻行
 * 未被删除/新增（幸存），则存在把删除/插入位置滑过裁剪边界的等价 diff → 位置不可唯一确定。
 * 跑道整体被删/被增（无幸存行）时位置仍然确定，不误报。
 */
function boundaryRunAmbiguous(a, b, midOps, prefix) {
  const delA = new Set()
  const addB = new Set()
  for (const op of midOps) {
    if (op.type === 'del') delA.add(op.aNo - 1 + prefix)
    else if (op.type === 'add') addB.add(op.bNo - 1 + prefix)
  }
  const hasSurvivingRunMate = (lines, index, changed) => {
    const text = lines[index]
    for (let u = index - 1; u >= 0 && lines[u] === text; u--) { if (!changed.has(u)) return true }
    for (let v = index + 1; v < lines.length && lines[v] === text; v++) { if (!changed.has(v)) return true }
    return false
  }
  for (const op of midOps) {
    if (op.type === 'del' && hasSurvivingRunMate(a, op.aNo - 1 + prefix, delA)) return true
    if (op.type === 'add' && hasSurvivingRunMate(b, op.bNo - 1 + prefix, addB)) return true
  }
  return false
}

/** 行 diff：小文件 DP；大文件前后缀裁剪后对中间块 DP，无法定位则保守 ambiguous。 */
function diffLines(preText, postText, cap = 2000) {
  const a = toLines(preText)
  const b = toLines(postText)
  if (a.length <= cap && b.length <= cap) {
    return { a, b, ops: lcsOps(a, b), degraded: false, positionAmbiguous: false }
  }
  const n = a.length
  const m = b.length
  // 前后缀独立计算（不受对方限制），才能发现重复行跑道造成的重叠
  let prefix = 0
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++
  let suffix = 0
  while (suffix < n && suffix < m && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++
  if (prefix + suffix > n || prefix + suffix > m) {
    return { a, b, ops: [], degraded: true, positionAmbiguous: true }
  }
  const aMid = a.slice(prefix, n - suffix)
  const bMid = b.slice(prefix, m - suffix)
  // 中间块过大 → 无法精确DP，保守不给锚点
  if (aMid.length > cap || bMid.length > cap) {
    return { a, b, ops: [], degraded: true, positionAmbiguous: true }
  }
  const midOps = lcsOps(aMid, bMid)
  // 中间块内重复内容删除/新增：位置不可唯一确定 → 丢弃对应锚点
  const delCounts = new Map()
  for (const line of aMid) delCounts.set(line, (delCounts.get(line) || 0) + 1)
  const addCounts = new Map()
  for (const line of bMid) addCounts.set(line, (addCounts.get(line) || 0) + 1)
  const dupDel = new Set(midOps.filter((op) => op.type === 'del' && (delCounts.get(op.text) || 0) > 1).map((op) => op.text))
  const dupAdd = new Set(midOps.filter((op) => op.type === 'add' && (addCounts.get(op.text) || 0) > 1).map((op) => op.text))
  // 中间块内计数 + 原始完整序列上的裁剪边界跑道检查，任一命中即位置歧义
  const positionAmbiguous = dupDel.size > 0 || dupAdd.size > 0 || boundaryRunAmbiguous(a, b, midOps, prefix)
  const ops = midOps
    .map((op) => op.type === 'del'
      ? { ...op, aNo: op.aNo + prefix }
      : (op.type === 'add' ? { ...op, bNo: op.bNo + prefix } : op))
    .filter((op) => !(op.type === 'del' && dupDel.has(op.text)))
    .filter((op) => !(op.type === 'add' && dupAdd.has(op.text)))
  return { a, b, ops, degraded: true, positionAmbiguous }
}

/** 计算写前→写后的 added/removed 行锚（钩子与 resolver 共用）。 */
export function computeChangedAnchors(preText, postText, path) {
  const { a, b, ops, degraded, positionAmbiguous } = diffLines(preText, postText)
  const addedAnchors = []
  const removedAnchors = []
  const contentCount = new Map()
  for (const line of a) contentCount.set(line, (contentCount.get(line) || 0) + 1)
  const addedCount = new Map()
  for (const line of b) addedCount.set(line, (addedCount.get(line) || 0) + 1)
  let ambiguous = positionAmbiguous === true
  for (const op of ops) {
    if (op.type === 'add') {
      // 插入重复内容：插入位置无法唯一确定（前后重复行皆可），不得给错误锚点
      if (!degraded && (addedCount.get(op.text) || 0) > 1) { ambiguous = true; continue }
      const idx = op.bNo - 1
      addedAnchors.push(anchorFor({
        path, line: b[idx], prevLine: b[idx - 1] || '', nextLine: b[idx + 1] || '', lineNo: op.bNo, change: 'added',
      }))
    } else if (op.type === 'del') {
      // 小文件 LCS 回溯在重复内容行上可能选任意一处：无位置证据时不得给错误锚点；
      // 大文件退化路径已在 diffLines 内按中间块重复判定并过滤。
      if (!degraded && (contentCount.get(op.text) || 0) > 1) { ambiguous = true; continue }
      const idx = op.aNo - 1
      removedAnchors.push(anchorFor({
        path, line: a[idx], prevLine: a[idx - 1] || '', nextLine: a[idx + 1] || '', lineNo: op.aNo, change: 'removed',
      }))
    }
  }
  if (ambiguous) {
    // 位置歧义时整组锚点不可信：禁止部分错误锚点进入账本
    return { addedAnchors: [], removedAnchors: [], degraded: true, positionAmbiguous: true }
  }
  return { addedAnchors, removedAnchors, degraded: degraded === true, positionAmbiguous: false }
}

/** 由 tool_input 推导期望写后内容；无法推导返回 ok:false。 */
export function deriveExpectedPostText({ toolName, toolInput = {}, preText = '' }) {
  try {
    if (toolName === 'Write') {
      if (typeof toolInput.content !== 'string') return { ok: false, reason: 'write-content-missing' }
      return { ok: true, expectedPostText: toolInput.content }
    }
    if (toolName === 'Edit') {
      return applyEdit(preText, toolInput)
    }
    if (toolName === 'MultiEdit') {
      let cur = preText
      const edits = Array.isArray(toolInput.edits) ? toolInput.edits : []
      if (edits.length === 0) return { ok: false, reason: 'multiedit-empty' }
      for (const e of edits) {
        const r = applyEdit(cur, e || {})
        if (!r.ok) return r
        cur = r.expectedPostText
      }
      return { ok: true, expectedPostText: cur }
    }
    return { ok: false, reason: 'unsupported-tool' }
  } catch (e) {
    return { ok: false, reason: `error:${e && e.message}` }
  }
}

function applyEdit(text, input) {
  const oldString = input.old_string
  const newString = input.new_string
  if (typeof oldString !== 'string' || typeof newString !== 'string' || oldString === '') {
    return { ok: false, reason: 'edit-args-invalid' }
  }
  const count = text.split(oldString).length - 1
  if (count === 0) return { ok: false, reason: 'old-string-not-found' }
  if (input.replace_all === true) {
    return { ok: true, expectedPostText: text.split(oldString).join(newString) }
  }
  if (count !== 1) return { ok: false, reason: 'old-string-ambiguous' }
  return { ok: true, expectedPostText: text.replace(oldString, () => newString) }
}

/** claimId：会话 + tool_use_id + 路径 + 写后哈希（重新编辑产生新 id）。 */
export function makeClaimId({ sessionId, toolUseId, path, postHash }) {
  return sha256Text(`${sessionId}|${toolUseId}|${path}|${postHash}`)
}

function safeId(value) {
  return String(value == null ? 'unknown' : value).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80)
}

function stateDir(specBase) {
  const dir = join(specBase, '.runtime', 'state')
  mkdirSync(dir, { recursive: true })
  return dir
}

function tempDir(specBase) {
  const dir = join(specBase, '.runtime', 'temp')
  mkdirSync(dir, { recursive: true })
  return dir
}

// ── session-pin：写入期 change 绑定（仅变更写入类命令调用；只读查询禁止） ──
const SESSION_PIN_TTL_MS = 30 * 60 * 1000

export function writeSessionPin({ specBase, claimSessionId, change, command = '', pid = process.pid, now = Date.now() }) {
  try {
    if (!specBase || !claimSessionId || !change) return false
    const p = join(stateDir(specBase), `session-pin-${safeId(claimSessionId)}.json`)
    writeFileSync(p, JSON.stringify({ change, at: now, command, pid }) + '\n', 'utf8')
    return true
  } catch { return false }
}

export function readSessionPin({ specBase, claimSessionId, now = Date.now() }) {
  try {
    if (!specBase || !claimSessionId) return null
    const p = join(specBase, '.runtime', 'state', `session-pin-${safeId(claimSessionId)}.json`)
    if (!existsSync(p)) return null
    const obj = JSON.parse(readFileSync(p, 'utf8'))
    if (!obj || !obj.change) return null
    if (typeof obj.at === 'number' && now - obj.at > SESSION_PIN_TTL_MS) return null
    // 指向的变更目录不存在（已归档/删除/拼错）→ pin 失效
    if (!existsSync(join(specBase, 'changes', obj.change))) return null
    return { change: obj.change, at: obj.at, command: obj.command || '' }
  } catch { return null }
}

// ── 写前预快照（tool_use_id + 路径为键，1h TTL 由 consume/启动清理保证） ──
export function savePreWriteSnapshot({ specBase, sessionId, toolUseId, relPath, preText = '', toolInput = {}, changePin = null }) {
  try {
    if (!specBase || !sessionId || !toolUseId || !relPath) return null
    const pathHash = sha256Text(relPath).slice(0, 12)
    const p = join(tempDir(specBase), `write-pre-${safeId(sessionId)}-${safeId(toolUseId)}-${pathHash}.snapshot`)
    writeFileSync(p, JSON.stringify({
      path: relPath, preText, preHash: sha256Text(preText), toolInput, changePin, at: Date.now(),
    }), 'utf8')
    return p
  } catch { return null }
}

/** 清理过期写前预快照（Post 未触发/工具被拒时防孤儿；默认 1h）。 */
export function cleanupStaleSnapshots(specBase, { maxAgeMs = 60 * 60 * 1000, now = Date.now() } = {}) {
  const removed = []
  try {
    const dir = join(specBase, '.runtime', 'temp')
    if (!existsSync(dir)) return removed
    for (const name of readdirSync(dir)) {
      if (!name.startsWith('write-pre-') || !name.endsWith('.snapshot')) continue
      const p = join(dir, name)
      try {
        const st = statSync(p)
        if (now - st.mtimeMs > maxAgeMs) { unlinkSync(p); removed.push(name) }
      } catch { /* 单个清理失败跳过 */ }
    }
  } catch { /* fail-open */ }
  return removed
}

export function consumePreWriteSnapshot({ specBase, sessionId, toolUseId, relPath }) {
  try {
    if (!specBase || !sessionId || !toolUseId || !relPath) return null
    const pathHash = sha256Text(relPath).slice(0, 12)
    const p = join(specBase, '.runtime', 'temp', `write-pre-${safeId(sessionId)}-${safeId(toolUseId)}-${pathHash}.snapshot`)
    if (!existsSync(p)) return null
    const obj = JSON.parse(readFileSync(p, 'utf8'))
    try { unlinkSync(p) } catch { /* 用后即删失败不影响返回 */ }
    return obj
  } catch { return null }
}

// ── write-claims 账本 ──
export function appendWriteClaim(specBase, claim) {
  try {
    if (!specBase || !claim || !claim.claimId) return false
    const p = join(stateDir(specBase), `write-claims-${safeId(claim.sessionId)}.jsonl`)
    appendFileSync(p, JSON.stringify(claim) + '\n', 'utf8')
    return true
  } catch { return false }
}

function readJsonl(p) {
  try {
    if (!existsSync(p)) return []
    return readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  } catch { return [] }
}

/**
 * 变更账本读取：区分缺失/可读/损坏。
 * - 缺失 → ok:true, entries:[]
 * - 仅尾行损坏（半截写入）→ 备份原文件后截断修复，ok:true, repaired:true
 * - 中间损坏 → ok:false（禁止盲目追加）
 */
function readLedger(p, { repair = false } = {}) {
  if (!existsSync(p)) return { ok: true, entries: [], repaired: false }
  let text
  try { text = readFileSync(p, 'utf8') } catch { return { ok: false, reason: 'unreadable' } }
  const rawLines = text.split('\n')
  const entries = []
  const bad = []
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]
    if (!line.trim()) continue
    try { entries.push(JSON.parse(line)) } catch { bad.push(i) }
  }
  if (bad.length === 0) return { ok: true, entries, repaired: false }
  const lastNonEmpty = rawLines.reduce((acc, l, i) => (l.trim() ? i : acc), -1)
  const onlyTail = bad.every((i) => i >= lastNonEmpty)
  if (!onlyTail) return { ok: false, reason: 'corrupt-middle' }
  if (!repair) return { ok: false, reason: 'corrupt-tail' }
  const backup = `${p}.corrupt-${Date.now()}`
  try { writeFileSync(backup, text, 'utf8') } catch { /* 备份失败不阻断修复 */ }
  const tmp = `${p}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(tmp, entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : ''), 'utf8')
  renameSync(tmp, p) // 原子替换，避免并发读看到半截文件
  return { ok: true, entries, repaired: true, backup }
}

/** 本变更可见 claims：当前会话账本 ∪ claims-<change> 提升账本（仅 verified）。 */
export function readWriteClaims({ specBase, sessionId, change = null }) {
  const out = []
  const seen = new Set()
  if (specBase && sessionId) {
    for (const c of readJsonl(join(specBase, '.runtime', 'state', `write-claims-${safeId(sessionId)}.jsonl`))) {
      if (c && c.verified === true && !seen.has(c.claimId)) { seen.add(c.claimId); out.push(c) }
    }
  }
  if (specBase && change) {
    const ledger = readLedger(join(specBase, '.runtime', 'state', `claims-${safeId(change)}.jsonl`))
    if (ledger.ok) {
      for (const c of ledger.entries) {
        if (c && c.verified === true && !seen.has(c.claimId)) { seen.add(c.claimId); out.push(c) }
      }
    }
  }
  return out
}

// ── claim 提升：以 claimId 为跨进程锁依据，锁内读写统一绑定记录 ──
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function acquireClaimLock(specBase, claimId, timeoutMs = 2000) {
  const dir = join(stateDir(specBase), 'claim-locks')
  mkdirSync(dir, { recursive: true })
  const p = join(dir, `${sha256Text(claimId)}.lock`)
  const start = Date.now()
  for (;;) {
    try {
      const fd = openSync(p, 'wx')
      return { fd, path: p }
    } catch (e) {
      if (e && e.code !== 'EEXIST') throw e
      // 陈旧锁恢复：持锁进程崩溃残留（>10 分钟）视为死锁，删除后重试
      try {
        const st = statSync(p)
        if (Date.now() - st.mtimeMs > 10 * 60 * 1000) { unlinkSync(p); continue }
      } catch { /* 锁刚被释放，重试 */ }
      if (Date.now() - start > timeoutMs) return null
      sleepSync(25)
    }
  }
}

function releaseClaimLock(lock) {
  if (!lock) return
  try { closeSync(lock.fd) } catch { /* ignore */ }
  try { unlinkSync(lock.path) } catch { /* ignore */ }
}

function readClaimBindings(specBase) {
  const p = join(specBase, '.runtime', 'state', 'claim-bindings.json')
  if (!existsSync(p)) return { ok: true, bindings: {} }
  try {
    const obj = JSON.parse(readFileSync(p, 'utf8'))
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false }
    return { ok: true, bindings: obj }
  } catch { return { ok: false } }
}

function writeClaimBindings(specBase, bindings) {
  const p = join(specBase, '.runtime', 'state', 'claim-bindings.json')
  const tmp = `${p}.tmp-${process.pid}`
  writeFileSync(tmp, JSON.stringify(bindings, null, 0) + '\n', 'utf8')
  renameSync(tmp, p)
}

function pathMatches(path, declared) {
  const p = String(path || '').replace(/\\/g, '/')
  for (const d of declared || []) {
    const dd = String(d).replace(/\\/g, '/').replace(/^NEW:/, '')
    if (dd.endsWith('/')) { if (p.startsWith(dd)) return true }
    else if (p === dd) return true
  }
  return false
}

/**
 * 提升当前会话 claims 到变更账本。
 * 规则：仅 verified；claim.change 必须等于当前 change（且 path ∈ declaredPaths），或
 * claim.change 为空且 path 同时 ∈ declaredPaths 与 uniqueDeclaredPaths（多声明者保守不提升）。
 * 互斥：按 claimId 加跨进程锁；锁内读 claim-bindings.json，已绑定他变更则跳过。
 */
export function promoteSessionClaims({ specBase, change, claimSessionId, declaredPaths = [], uniqueDeclaredPaths = null, declarationsByChange = null, lockHoldMs = 0, lockTimeoutMs = 2000 }) {
  const promoted = []
  const skipped = []
  try {
    if (!specBase || !change || !claimSessionId) return { promoted, skipped: [{ reason: 'bad-args' }] }
    const uniqueProvided = Array.isArray(uniqueDeclaredPaths)
    const unique = uniqueProvided ? uniqueDeclaredPaths : []
    const claims = readJsonl(join(specBase, '.runtime', 'state', `write-claims-${safeId(claimSessionId)}.jsonl`))
      .filter((c) => c && c.sessionId === claimSessionId && c.verified === true)
    for (const claim of claims) {
      // pin 指向的变更未声明该路径 → claim.change 按 null 处理（走唯一声明者规则）
      let effectiveChange = claim.change || null
      if (effectiveChange && declarationsByChange && !pathMatches(claim.path, declarationsByChange[effectiveChange] || [])) {
        effectiveChange = null
      }
      if (effectiveChange) {
        if (effectiveChange !== change) { skipped.push({ claimId: claim.claimId, reason: 'bound-other' }); continue }
        if (!pathMatches(claim.path, declaredPaths)) { skipped.push({ claimId: claim.claimId, reason: 'path-not-declared' }); continue }
      } else {
        if (!pathMatches(claim.path, declaredPaths)) { skipped.push({ claimId: claim.claimId, reason: 'path-not-declared' }); continue }
        if (!uniqueProvided) { skipped.push({ claimId: claim.claimId, reason: 'unique-not-provided' }); continue }
        if (!pathMatches(claim.path, unique)) { skipped.push({ claimId: claim.claimId, reason: 'ambiguous-multiple-declarers' }); continue }
      }
      const lock = acquireClaimLock(specBase, claim.claimId, lockTimeoutMs)
      if (!lock) { skipped.push({ claimId: claim.claimId, reason: 'lock-timeout' }); continue }
      try {
        if (lockHoldMs > 0) sleepSync(lockHoldMs)
        // bindings 全局单例：不同 claimId 并发也要串行写，防丢更新；无锁禁止进入临界区
        const bindingsLock = acquireClaimLock(specBase, '__claim-bindings__', lockTimeoutMs)
        if (!bindingsLock) { skipped.push({ claimId: claim.claimId, reason: 'bindings-lock-timeout' }); continue }
        try {
          const read = readClaimBindings(specBase)
          if (!read.ok) { skipped.push({ claimId: claim.claimId, reason: 'bindings-unreadable' }); continue }
          const bindings = read.bindings
          const prior = bindings[claim.claimId]
          const ledgerPath = join(specBase, '.runtime', 'state', `claims-${safeId(change)}.jsonl`)
          const appendLedger = () => {
            // 末行缺换行时先补换行，防跨会话追加把两条 JSON 拼成一行
            try {
              const st = statSync(ledgerPath)
              if (st.size > 0) {
                const fd = openSync(ledgerPath, 'r')
                try {
                  const buf = Buffer.alloc(1)
                  readSync(fd, buf, 0, 1, st.size - 1)
                  if (buf[0] !== 0x0a) appendFileSync(ledgerPath, '\n', 'utf8')
                } finally { closeSync(fd) }
              }
            } catch { /* 文件不存在/读取失败按 append 处理 */ }
            // preHash/postHash 随条目保存：新会话仅凭账本也要能延续写前可信链（task-02 第二次返修第 11 条）
            appendFileSync(ledgerPath, JSON.stringify({
              claimId: claim.claimId, sessionId: claimSessionId, path: claim.path,
              promotedTo: change, promotedAt: Date.now(), anchors: claim.anchors || [],
              preHash: claim.preHash ?? null, postHash: claim.postHash ?? null,
              degraded: claim.degraded === true, positionAmbiguous: claim.positionAmbiguous === true, verified: true,
            }) + '\n', 'utf8')
            // 补写后核验可读性（防半截写入/并发覆盖）
            const verify = readLedger(ledgerPath, { repair: false })
            if (!verify.ok || !verify.entries.some((x) => x.claimId === claim.claimId)) {
              throw new Error('ledger-verify-failed')
            }
          }
          if (prior) {
            if (prior.change !== change) { skipped.push({ claimId: claim.claimId, reason: 'bound-other' }); continue }
            const ledgerLock = acquireClaimLock(specBase, `__ledger__${change}`, lockTimeoutMs)
            if (!ledgerLock) { skipped.push({ claimId: claim.claimId, reason: 'ledger-lock-timeout' }); continue }
            try {
              const ledgerStatus = readLedger(ledgerPath, { repair: true })
              if (!ledgerStatus.ok) { skipped.push({ claimId: claim.claimId, reason: 'ledger-corrupt' }); continue }
              // 同 change 重试：绑定已成功但账本可能缺失 → 自动补齐
              const already = ledgerStatus.entries.some((x) => x.claimId === claim.claimId)
              if (!already) {
                try { appendLedger(); promoted.push(claim.claimId) } catch { skipped.push({ claimId: claim.claimId, reason: 'ledger-append-failed' }) }
              } else {
                skipped.push({ claimId: claim.claimId, reason: 'already-promoted' })
              }
            } finally {
              releaseClaimLock(ledgerLock)
            }
            continue
          }
          // 权威绑定先落盘；账本损坏/追加失败不回滚绑定，重试时补齐账本
          bindings[claim.claimId] = {
            change, at: Date.now(), sessionId: claimSessionId, path: claim.path,
            anchors: claim.anchors || [], degraded: claim.degraded === true,
            positionAmbiguous: claim.positionAmbiguous === true,
          }
          writeClaimBindings(specBase, bindings)
          const ledgerLock = acquireClaimLock(specBase, `__ledger__${change}`, lockTimeoutMs)
          if (!ledgerLock) { skipped.push({ claimId: claim.claimId, reason: 'ledger-lock-timeout' }); continue }
          try {
            const ledgerStatus = readLedger(ledgerPath, { repair: true })
            if (!ledgerStatus.ok) { skipped.push({ claimId: claim.claimId, reason: 'ledger-corrupt' }); continue }
            const already = ledgerStatus.entries.some((x) => x.claimId === claim.claimId)
            if (!already) {
              try { appendLedger(); promoted.push(claim.claimId) } catch { skipped.push({ claimId: claim.claimId, reason: 'ledger-append-failed' }) }
            } else {
              promoted.push(claim.claimId)
            }
          } finally {
            releaseClaimLock(ledgerLock)
          }
        } finally {
          releaseClaimLock(bindingsLock)
        }
      } finally {
        releaseClaimLock(lock)
      }
    }
    return { promoted, skipped }
  } catch (e) {
    return { promoted, skipped: [...skipped, { reason: `error:${e && e.message}` }] }
  }
}

// ── CLI 写入凭证（实际物理写入点采集） ──
/** 在实际写入点记录 {path, beforeHash, afterHash, diskHash, writeVerified}；writeFn 返回实际写入内容。 */
export function withReceipt(path, writeFn, sink = []) {
  let beforeHash = null
  let beforeNormHash = null
  let beforeReadError = false
  try {
    const preBuf = readFileSync(path)
    beforeHash = sha256Text(preBuf)
    beforeNormHash = sha256Text(normalizeLF(preBuf.toString('utf8')))
  } catch (e) {
    if (!e || e.code !== 'ENOENT') beforeReadError = true // EACCES/EISDIR 等不得当作新文件
    beforeHash = null; beforeNormHash = null
  }
  const result = writeFn()
  let diskHash = null
  try { diskHash = sha256Text(readFileSync(path)) } catch { diskHash = null }
  let afterHash = null
  if (typeof result === 'string') afterHash = sha256Text(Buffer.from(result, 'utf8'))
  else if (Buffer.isBuffer(result)) afterHash = sha256Text(result)
  // writeFn 未返回实际写入内容 → 无法证明 afterHash，保守判 writeVerified:false（不回退 diskHash）。
  const receipt = {
    path, beforeHash, beforeNormHash, beforeReadError, afterHash, diskHash,
    writeVerified: afterHash !== null && afterHash === diskHash,
  }
  sink.push(receipt)
  return receipt
}

function headHashOf(repoRoot, relPath, fallback) {
  if (fallback !== undefined) return fallback
  try {
    const out = execFileSync('git', ['show', `HEAD:${relPath}`], { cwd: repoRoot, encoding: 'buffer', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    return sha256Text(out)
  } catch { return null }
}

function headNormHashOf(repoRoot, relPath, fallback) {
  if (fallback !== undefined) return fallback
  try {
    const out = execFileSync('git', ['show', `HEAD:${relPath}`], { cwd: repoRoot, encoding: 'buffer', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    return sha256Text(normalizeLF(out.toString('utf8')))
  } catch { return null }
}

/**
 * 追加 CLI 写入凭证并递归判定 preStateTrusted：
 * trusted = (beforeHash==null 或 ==HEAD) 或 (同路径更早 trusted 条目 afterHash == beforeHash)。
 * 不可信条目的 afterHash 不得使后续条目变为 trusted；afterHash 与磁盘不一致 → writeVerified=false。
 */
export function appendCliClaimReceipts({ specBase, change, entries = [], repoRoot = null, now = Date.now() }) {
  try {
    if (!specBase || !change) return false
    const p = join(stateDir(specBase), `cli-claims-${safeId(change)}.json`)
    let doc = { schemaVersion: 1, change, at: now, entries: [] }
    if (existsSync(p)) {
      try { doc = JSON.parse(readFileSync(p, 'utf8')) } catch { doc = { schemaVersion: 1, change, at: now, entries: [] } }
    }
    const list = Array.isArray(doc.entries) ? doc.entries : []
    for (const entry of entries) {
      if (!entry || !entry.path) continue
      const prevTrusted = list.filter((x) => x.path === entry.path && x.preStateTrusted === true && x.writeVerified === true)
      const root = repoRoot || dirname(specBase)
      const head = headHashOf(root, entry.path, entry.headHash)
      const headNorm = headNormHashOf(root, entry.path, entry.headNormHash)
      let trusted = entry.beforeReadError !== true && entry.beforeHash == null
      if (!trusted && entry.beforeReadError !== true && entry.beforeNormHash && headNorm) trusted = entry.beforeNormHash === headNorm
      if (!trusted && entry.beforeReadError !== true) trusted = entry.beforeHash === head
      if (!trusted) trusted = prevTrusted.some((x) => x.afterHash === entry.beforeHash)
      let diskHash = entry.diskHash
      if (diskHash === undefined) {
        try { diskHash = sha256Text(readFileSync(join(root, entry.path))) } catch { diskHash = null }
      }
      const writeVerified = entry.writeVerified !== false && entry.afterHash != null && entry.afterHash === diskHash
      list.push({
        path: entry.path, beforeHash: entry.beforeHash ?? null, afterHash: entry.afterHash ?? null,
        preStateTrusted: trusted === true, writeVerified: writeVerified === true,
        beforeReadError: entry.beforeReadError === true,
        source: entry.source || 'unknown', at: entry.at || now,
      })
    }
    doc.entries = list
    const tmp = `${p}.tmp-${process.pid}`
    writeFileSync(tmp, JSON.stringify(doc, null, 0) + '\n', 'utf8')
    renameSync(tmp, p)
    return true
  } catch { return false }
}

export function readCliClaimReceipts({ specBase, change }) {
  try {
    if (!specBase || !change) return null
    const p = join(specBase, '.runtime', 'state', `cli-claims-${safeId(change)}.json`)
    if (!existsSync(p)) return null
    const obj = JSON.parse(readFileSync(p, 'utf8'))
    return obj && Array.isArray(obj.entries) ? obj : { schemaVersion: 1, change, at: obj && obj.at, entries: [] }
  } catch { return null }
}

/**
 * 蒸馏台账 → 可自动暂存/提交的 own 路径（task-04 / FR-05）：
 * 条目须同时满足 preStateTrusted===true（写前=HEAD 或本变更可信链上一条 afterHash，递归继承）、
 * writeVerified===true、afterHash 与**当前磁盘**内容一致——任一不满足排除并给出原因（不自动暂存，只保留修改提示手工处理）。
 * @returns {{ ok: boolean, paths: string[], excluded: Array<{path, reason}> }} ok=false 表示台账缺失（调用方输出「无归属蒸馏台账」，不得回退前缀扫描）
 */
export function ownedDistillPathsFromLedger({ specBase, change, repoRoot = null }) {
  const doc = readCliClaimReceipts({ specBase, change })
  if (!doc) return { ok: false, paths: [], excluded: [] }
  const root = repoRoot || dirname(specBase)
  const paths = new Set()
  const excluded = []
  for (const e of doc.entries || []) {
    if (!e || !e.path) continue
    const p = String(e.path).replace(/\\/g, '/')
    if (e.preStateTrusted !== true) { excluded.push({ path: p, reason: 'preStateTrusted=false（写前已含归属不明修改，不可信链不洗白）' }); continue }
    if (e.writeVerified !== true) { excluded.push({ path: p, reason: 'writeVerified=false（写入内容与磁盘不一致）' }); continue }
    let diskOk = false
    try { diskOk = typeof e.afterHash === 'string' && sha256Text(readFileSync(join(root, p))) === e.afterHash } catch { diskOk = false }
    if (!diskOk) { excluded.push({ path: p, reason: 'afterHash 与当前磁盘不一致（写后有他方/手工改动）' }); continue }
    paths.add(p)
  }
  return { ok: true, paths: [...paths].sort(), excluded }
}

export default {
  normalizeLF, sha256Text, lineKey, anchorFor, computeChangedAnchors, deriveExpectedPostText,
  makeClaimId, writeSessionPin, readSessionPin, savePreWriteSnapshot, consumePreWriteSnapshot, cleanupStaleSnapshots,
  appendWriteClaim, readWriteClaims, promoteSessionClaims, withReceipt, appendCliClaimReceipts, readCliClaimReceipts,
  isLosslessUtf8, verifyPostContent, ownedDistillPathsFromLedger,
}
