/**
 * delivery-canonical.js — B/C 唯一共享纯函数内核（2026-12-14-delivery-boundary-review task-01，D-008@v2）。
 *
 * 职责（design.md §3.2）：
 *   1. `resolveCanonicalProjectIdentity({cwd,specBase})`：跨平台规范化项目根身份。优先按
 *      `<specBase>/projects/*.yaml` 的 path 精确匹配唯一项目取 `project:<name>`；未命中/冲突回退
 *      执行侧 cwd 经 `git rev-parse --git-common-dir` 还原的主仓公共根（主仓与所有 worktree 同值）
 *      → realpathSync.native → POSIX → 盘符小写 → `root:<sha256前16>`。
 *   2. `canonicalizeManifest(manifest)`：7 顶层语义字段严格白名单投影（天然免疫 observedAt/
 *      updatedAt 等任意时间/排版元字段漂移）；可选标量归一 null、缺失数组 []、LF、POSIX 相对路径；
 *      对象键码点递归排序，items/children/contracts 按 id 稳定排序，children[].acceptanceRefs
 *      排序去重，**dependencies 保留声明顺序**（有序依赖语义）。
 *   3. `computeManifestDigest(manifest)`：确定性 UTF-8 JSON 的 SHA-256 小写 hex——B 与 C 禁止
 *      各自实现第二套（同清单在两处算出不同摘要会让合法批准被 C 拒收）。
 *   4. `validateDeliveryStructure(manifest, sourceRefs, mode)`：集中拦截可证伪结构矛盾（含空壳子包与 mode=split-proposal 零 children 空拆分）。
 *   5. `readBoundaryFreezeState(changeDir)`：**纯同步无锁只读**——供 C 的同步进度方法
 *      （src/progress/step-store.js:117、src/progress/stage-machine.js:79,690）零 await 消费；
 *      文件缺失返回 `{present:false}`，JSON 损坏或字段非法 fail-closed 抛 `boundary_file_corrupted`
 *      （绝不静默降级为零冻结放行）。
 *
 * 零依赖：仅 node:crypto / node:fs / node:path / node:child_process 与同目录 change-name-guard.js。
 * 禁止 import src/run/shared.js（其顶层静态 import stages/ 子树，ESM 环风险）。
 */
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { assertDatedChangeName, assertSafeChangeName } from './change-name-guard.js'

export const DELIVERY_DISPOSITIONS = Object.freeze(['in-scope', 'split-child', 'deferred', 'cancelled', 'tbd'])
export const BOUNDARY_MODES = Object.freeze(['single-change-with-triage', 'single-change-rejected-split', 'split-proposal', 'split-approved'])

/** 规范化 JSON 字符串：CRLF/CR → LF，修剪首尾空白；空白串归 null；非字符串原样（数组/对象/数字）。 */
function normScalar(v) {
  if (v === undefined || v === null) return null
  if (typeof v === 'string') {
    const s = v.replace(/\r\n?/g, '\n').trim()
    return s === '' ? null : s
  }
  return v
}

/** 仓根相对路径归一：反斜杠 → POSIX、去前导 ./、去尾斜杠；非字符串按标量归一。 */
function normRelPath(v) {
  const s = normScalar(v)
  if (s === null || typeof s !== 'string') return s
  return s.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+$/, '')
}

function normArray(v) {
  return Array.isArray(v) ? v : []
}

/** 递归按 UTF-16 码点字典序排列对象键（数组保序）。 */
function sortKeysDeep(v) {
  if (Array.isArray(v)) return v.map(sortKeysDeep)
  if (v && typeof v === 'object') {
    const out = {}
    for (const k of Object.keys(v).sort()) out[k] = sortKeysDeep(v[k])
    return out
  }
  return v
}

function byId(a, b) {
  const ia = String((a && a.id) ?? ''), ib = String((b && b.id) ?? '')
  return ia < ib ? -1 : ia > ib ? 1 : 0
}

/** 主仓公共根：cwd 经 git-common-dir 还原（主仓与所有 worktree 同值）；bare 仓取自身；非 git 回退 cwd。 */
export function resolveCanonicalRoot(cwd) {
  const base = resolve(String(cwd))
  let root = base
  try {
    const out = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: base, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 }).trim()
    if (out) {
      const commonDir = resolve(base, out)
      root = basename(commonDir) === '.git' ? dirname(commonDir) : commonDir
    }
  } catch { /* 非 git 仓 / git 不可用 → 回退 cwd */ }
  let real = root
  try { real = realpathSync.native(root) } catch { /* 路径不可达 → 用 resolve 结果 */ }
  return real.replace(/\\/g, '/').replace(/\/+$/, '').replace(/^[A-Z]:/, (m) => m.toLowerCase())
}

function sha16(s) {
  return createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16)
}

function readProjectEntries(specBase) {
  const dir = join(specBase, 'projects')
  if (!existsSync(dir)) return []
  const out = []
  let files = []
  try { files = readdirSync(dir) } catch { return [] }
  for (const f of files) {
    if (!/\.ya?ml$/i.test(f)) continue
    let text = ''
    try { text = readFileSync(join(dir, f), 'utf8') } catch { continue }
    const name = /^name:\s*['"]?([^'"\n#]+?)['"]?\s*(?:#.*)?$/m.exec(text)?.[1]?.trim()
    const rel = /^path:\s*['"]?([^'"\n#]+?)['"]?\s*(?:#.*)?$/m.exec(text)?.[1]?.trim()
    if (!name || !rel) continue
    let abs = null
    try {
      const cand = isAbsolute(rel) ? rel : resolve(dirname(specBase), rel)
      abs = realpathSync.native(cand).replace(/\\/g, '/').replace(/\/+$/, '').replace(/^[A-Z]:/, (m) => m.toLowerCase())
    } catch { continue }
    out.push({ name, root: abs, file: f })
  }
  return out
}

/**
 * 跨平台规范化项目身份。优先 `<specBase>/projects/*.yaml` 按 path 精确匹配唯一项目 → `project:<name>`；
 * 未命中或多个命中（冲突）→ 回退执行侧 cwd 主仓公共根 → `root:<sha256前16>`。
 */
export function resolveCanonicalProjectIdentity({ cwd, specBase } = {}) {
  const root = resolveCanonicalRoot(cwd)
  if (specBase && existsSync(specBase)) {
    const hits = readProjectEntries(specBase).filter((e) => e.root === root)
    if (hits.length === 1) return `project:${hits[0].name}`
  }
  return `root:${sha16(root)}`
}

/** 7 顶层语义字段白名单投影 + 归一化 + 确定性排序。 */
export function canonicalizeManifest(manifest) {
  const m = manifest && typeof manifest === 'object' ? manifest : {}
  const project = normScalar(m.project)
  const parentId = normScalar(m.parentId)
  const revision = Number.isInteger(m.revision) && m.revision > 0 ? m.revision : null

  const items = normArray(m.items).map((it) => sortKeysDeep({
    id: normScalar(it?.id),
    sourceRef: normScalar(it?.sourceRef),
    acceptance: normScalar(it?.acceptance),
    disposition: normScalar(it?.disposition),
    targetChildId: normScalar(it?.targetChildId),
    milestone: normScalar(it?.milestone),
    deferTargetOrReviewCondition: normScalar(it?.deferTargetOrReviewCondition),
    cancelEvidence: normScalar(it?.cancelEvidence),
  })).sort(byId)

  const children = normArray(m.children).map((ch) => sortKeysDeep({
    id: normScalar(ch?.id),
    dir: normRelPath(ch?.dir),
    required: ch?.required === undefined || ch?.required === null ? null : Boolean(ch.required),
    responsibility: normScalar(ch?.responsibility),
    acceptanceRefs: [...new Set(normArray(ch?.acceptanceRefs).map(normScalar).filter((x) => x !== null).map(String).sort())],
  })).sort(byId)

  const dependencies = normArray(m.dependencies).map((d) => sortKeysDeep({
    from: normScalar(d?.from),
    to: normScalar(d?.to),
    phase: normScalar(d?.phase),
  })) // 有序依赖：保留声明顺序，不排序

  const contracts = normArray(m.contracts).map((c) => sortKeysDeep({
    id: normScalar(c?.id),
    provider: normScalar(c?.provider),
    consumer: normScalar(c?.consumer),
    version: normScalar(c?.version),
    summary: normScalar(c?.summary),
  })).sort(byId)

  return { project, parentId, revision, items, children, dependencies, contracts }
}

/** 确定性 UTF-8 JSON 的 SHA-256 小写 hex。 */
export function computeManifestDigest(manifest) {
  const c = canonicalizeManifest(manifest)
  return createHash('sha256').update(JSON.stringify(c), 'utf8').digest('hex')
}

function detectCycle(nodes, edges) {
  const adj = new Map(nodes.map((n) => [n, []]))
  for (const e of edges) if (adj.has(e.from)) adj.get(e.from).push(e.to)
  const state = new Map() // 0=未访问 1=访问中 2=完成
  let cyclic = false
  const dfs = (n) => {
    if (!adj.has(n) || cyclic) return
    state.set(n, 1)
    for (const nx of adj.get(n)) {
      const st = state.get(nx) ?? 0
      if (st === 1) { cyclic = true; return }
      if (st === 0) dfs(nx)
    }
    state.set(n, 2)
  }
  for (const n of nodes) if ((state.get(n) ?? 0) === 0) dfs(n)
  return cyclic
}

/**
 * 结构校验：返回 { ok, errors, warnings }。errors 非空即不得批准/建包。
 * 拦截：sourceRefs 丢失、disposition 非五态、tbd 未决不得通过、deferred 缺承接/复查、
 * cancelled 缺用户依据、split-child 悬空、children[].dir 重复/非法、dependencies 悬空/成环、
 * 契约版本缺失、project/parentId/revision 缺失。
 */
export function validateDeliveryStructure(manifest, sourceRefs = [], mode = null) {
  const errors = []
  const warnings = []
  const m = manifest && typeof manifest === 'object' ? manifest : {}
  if (!normScalar(m.project)) errors.push('清单缺 project（规范化项目身份）')
  if (!normScalar(m.parentId)) errors.push('清单缺 parentId')
  if (!(Number.isInteger(m.revision) && m.revision > 0)) errors.push('清单缺 revision 或非正整数')

  const items = normArray(m.items)
  const children = normArray(m.children)
  const itemIds = new Set(items.map((it) => String(it?.id ?? '')))
  const childIds = new Set(children.map((ch) => String(ch?.id ?? '')))
  const referencedSourceIds = new Set(items.map((it) => String(it?.sourceRef ?? '')))

  for (const ref of normArray(sourceRefs)) {
    const rid = String(ref?.id ?? '')
    if (!rid) { errors.push('sourceRefs 含缺 id 的来源条目'); continue }
    if (!referencedSourceIds.has(rid) && !itemIds.has(rid)) errors.push(`原始来源「${rid}」在 items 中无去向（禁止静默缩减）`)
  }

  const seenItemIds = new Set()
  for (const it of items) {
    const id = String(it?.id ?? '')
    if (!id) { errors.push('items 含缺 id 的交付项'); continue }
    if (seenItemIds.has(id)) errors.push(`交付项 id 重复：${id}`)
    seenItemIds.add(id)
    const disp = normScalar(it?.disposition)
    if (!DELIVERY_DISPOSITIONS.includes(disp)) errors.push(`交付项「${id}」disposition 非法或缺失：${String(disp)}（合法：${DELIVERY_DISPOSITIONS.join(' | ')}）`)
    if (disp === 'tbd') errors.push(`交付项「${id}」仍为待决（tbd）——未决项不得视作已覆盖或据以批准`)
    if (disp === 'deferred' && !normScalar(it?.deferTargetOrReviewCondition)) errors.push(`交付项「${id}」延期但缺承接点或复查条件`)
    if (disp === 'cancelled' && !normScalar(it?.cancelEvidence)) errors.push(`交付项「${id}」取消但缺用户依据`)
    if (disp === 'split-child') {
      const t = normScalar(it?.targetChildId)
      if (!t || !childIds.has(String(t))) errors.push(`交付项「${id}」指向不存在的子包：${String(t)}`)
    }
  }

  const seenDirs = new Map()
  const referencedChildIds = new Set(items.filter((it) => normScalar(it?.disposition) === 'split-child' && normScalar(it?.targetChildId)).map((it) => String(it.targetChildId)))
  for (const ch of children) {
    const id = String(ch?.id ?? '')
    if (!id) { errors.push('children 含缺 id 的子包'); continue }
    if (!referencedChildIds.has(id)) errors.push(`子包「${id}」无任何 split-child 交付项指向（空壳子包——拆分须有真实可分别验收的交付结果，禁止为拆而拆）`)
    const dir = normRelPath(ch?.dir)
    if (!dir || typeof dir !== 'string') { errors.push(`子包「${id}」缺目录名`); continue }
    try { assertSafeChangeName(dir, `子包「${id}」目录`) } catch (e) { errors.push(e.message) }
    try { assertDatedChangeName(dir, `子包「${id}」目录`) } catch (e) { errors.push(e.message) }
    if (seenDirs.has(dir)) errors.push(`子包目录重复：「${dir}」（${seenDirs.get(dir)} 与 ${id}）`)
    else seenDirs.set(dir, id)
  }
  if (children.length > 0 && referencedChildIds.size === 0) {
    errors.push('children 非空但无任何 split-child 交付项指向——拆分须有真实可分别验收的交付结果（禁止空壳拆分提案）')
  }
  if (normScalar(mode) === 'split-proposal' && children.length === 0) {
    errors.push('mode=split-proposal 但 children 为空——空拆分提案应保持单变更（禁止无拆分内容的拆分提案）')
  }

  const nodeIds = new Set([...itemIds, ...childIds])
  const edges = []
  for (const d of normArray(m.dependencies)) {
    const from = normScalar(d?.from), to = normScalar(d?.to)
    if (!from || !nodeIds.has(String(from))) { errors.push(`依赖悬空：from「${String(from)}」不是交付项或子包`); continue }
    if (!to || !nodeIds.has(String(to))) { errors.push(`依赖悬空：to「${String(to)}」不是交付项或子包`); continue }
    if (!normScalar(d?.phase)) warnings.push(`依赖 ${from}→${to} 未声明作用阶段（phase）`)
    edges.push({ from: String(from), to: String(to) })
  }
  if (edges.length > 0 && detectCycle([...nodeIds], edges)) errors.push('dependencies 存在循环依赖')

  for (const c of normArray(m.contracts)) {
    const id = String(c?.id ?? '')
    if (!id) { errors.push('contracts 含缺 id 的契约'); continue }
    if (!normScalar(c?.version)) errors.push(`契约「${id}」缺版本`)
  }

  return { ok: errors.length === 0, errors, warnings }
}

function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) }

function corrupted(detail) {
  const e = new Error(`交付边界账本损坏或字段非法：${detail}——fail-closed 阻断，请从备份恢复或人工核实后重试`)
  e.code = 'boundary_file_corrupted'
  return e
}

/**
 * 纯同步无锁只读局部冻结态。文件缺失 → present:false；损坏/字段非法 → 抛 code=boundary_file_corrupted。
 * 返回 { present, mode, handoffStatus, hasPendingReassessment, targetRevision, affectedIds, affectedChildIds, affectedContracts }。
 */
export function readBoundaryFreezeState(changeDir) {
  const absent = { present: false, mode: null, handoffStatus: null, hasPendingReassessment: false, targetRevision: null, affectedIds: [], affectedChildIds: [], affectedContracts: [] }
  if (!changeDir) return absent
  const p = join(changeDir, 'delivery-boundary.json')
  if (!existsSync(p)) return absent
  let raw
  try { raw = readFileSync(p, 'utf8') } catch (e) { throw corrupted(`读取失败（${e.code || e.message}）`) }
  if (!raw.trim()) throw corrupted('文件为空')
  let j
  try { j = JSON.parse(raw) } catch { throw corrupted('非法 JSON') }
  if (!isPlainObject(j)) throw corrupted('顶层非对象')
  const mode = j.mode ?? null
  if (mode !== null && !BOUNDARY_MODES.includes(mode)) throw corrupted(`mode 非法：${String(mode)}`)
  const handoff = j.handoff ?? null
  if (handoff !== null && !isPlainObject(handoff)) throw corrupted('handoff 非对象')
  const reassessment = j.reassessment ?? null
  if (reassessment !== null && !isPlainObject(reassessment)) throw corrupted('reassessment 非对象')
  const strArr = (v, name) => {
    if (v === undefined || v === null) return []
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw corrupted(`${name} 非字符串数组`)
    return v
  }
  return {
    present: true,
    mode,
    handoffStatus: handoff ? (handoff.status ?? null) : null,
    hasPendingReassessment: reassessment?.status === 'pending_review',
    targetRevision: reassessment && Number.isInteger(reassessment.targetRevision) ? reassessment.targetRevision : null,
    affectedIds: reassessment ? strArr(reassessment.affectedIds, 'reassessment.affectedIds') : [],
    affectedChildIds: reassessment ? strArr(reassessment.affectedChildIds, 'reassessment.affectedChildIds') : [],
    affectedContracts: reassessment ? strArr(reassessment.affectedContracts, 'reassessment.affectedContracts') : [],
  }
}
