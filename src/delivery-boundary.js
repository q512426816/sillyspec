/**
 * delivery-boundary.js — B 域交付边界权威账本（2026-12-14-delivery-boundary-review task-02，FR-02/FR-03；D-012@v1 修订）。
 *
 * 职责（design.md §2/§5，D-002@v2/D-008@v2/D-012@v1）：
 *   - `assessDelivery`：消费已归档 A 的 `readFacts(cwd, …)` 结果与 Agent 提案，纯评估产出 Review。
 *   - `diffDelivery`：仅四类承诺级变动返回 hasCommitmentChange（普通实现文件增减恒 false）。
 *   - `parseDeliveryDecision`：确定性裁决解析（唯一导出点，flow/complete 共用，禁止第二套）。
 *   - `loadMasterContract`：函数内动态 import C 单点写入口——**仅目标模块物理缺失**允许无 C 降级；
 *     加载报错/次级依赖缺失/缺导出 → fail-closed `master_contract_broken` / `master_contract_incompatible`。
 *   - `approveDelivery`：无嵌套锁序三步交接（① B 锁内核验并**同锁落盘批准证据**→放锁 → ② 先 `inspectMasterRevision`
 *     取 `activeRevision` 再 `submitApprovedPending`（C 自持 master 锁）→ ③ 重取 B 锁核验交接身份快照 + CAS 回写），
 *     **不写 applied 状态**（正式生效态唯一权威归 C master.json）。
 *   - `reconcileHandoffWithMaster`：步骤 3 CAS 失配后先无 B 锁经 C `inspectMasterRevision` 对账再取 B 锁回填；
 *     账本已推进到更高修订（不同基线）→ `ledger_ahead_conflict` 拒绝覆盖。
 *   - `tryMigratePendingHandoff`：接入 C 后将 `pending_c_apply` 重算核验幂等迁为 `submitted_to_master`。
 *
 * B→C 口径（D-012@v1，2026-12-15 外部核查 P0-2/3/4 修订）：
 *   - `expectedRevision` 恒取 C `inspectMasterRevision().activeRevision`（无 active 为 0）；`maxSeenRevision` 仅防 ABA。
 *   - `inspect` 返回须含 `activeRevision`/`pendingRevision`；`approvalRef` 仅 C 真实持有回执时非空——B **禁止拼接/推定**。
 *   - `pending_match` 且缺回执：仅持原始有效批准证据（handoff.pendingApproval / decisions[approved].approval）时重提交由 C 补写；
 *     无证据 → `approval_evidence_missing`；`active_match` 缺回执 → `approval_receipt_missing`（按损坏）。
 *   - 跨锁调用前记录交接身份快照，重取 B 锁后逐项核验且 CAS 相等才写；变化即 `revision_conflict` 拒绝旧结果覆盖；
 *     `currentRevision`/`maxSeenRevision` 取 max 不回退；并发草案/待确认问题保留（撞号草案重编号并刷新问题绑定）。
 *
 * 账本 `delivery-boundary.json` 全部写入经 task-01 的 `withStrictLock`（boundary 锁）串行化，
 * 锁内读盘校验 → writeAtomicSync → 立即释放；锁不跨用户等待、不嵌套（持 boundary 期间不调 C）。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomicSync } from './fs-atomic.js'
import { canonicalizeManifest, computeManifestDigest, validateDeliveryStructure, resolveCanonicalProjectIdentity } from './delivery-canonical.js'
import { withStrictLock, LockError } from './delivery-lock.js'

export const LEDGER_FILE = 'delivery-boundary.json'
export const REASSESSMENT_STATUSES = Object.freeze(['none', 'pending_review', 'rejected'])
export const DECISION_KINDS = Object.freeze(['approve', 'reject_split', 'reject_revision', 'revise'])
const MANIFEST_REQUIRED_EXPORTS = Object.freeze(['submitApprovedPending', 'cancelPendingRevision', 'inspectMasterRevision'])
/**
 * 保留 pending_c_apply 的失败码（供迁移/对账自愈或显式缺件停止）：锁层保守停止/等待类、缺件类、C 侧损坏类、
 * 版本冲突类与内部聚合兜底码；其余（C 明确拒绝：pending_digest_conflict / revision_abandoned_aba / pending_already_exists /
 * invalid_payload / master_state_mismatch / 契约不兼容）回退 handoff 到步骤 ① 之前。抛出与返回两路径同口径。
 */
const KEEP_PENDING_ERRORS = new Set(['lock_timeout', 'unknown_lock_holder', 'remote_lock_active', 'lock_order_violation', 'reclaim_guard_stuck', 'reclaim_guard_blocked', 'lock_recover_conflict', 'lock_acquire_failed', 'approval_evidence_missing', 'approval_receipt_missing', 'master_corrupted', 'corrupted', 'revision_conflict', 'submit_failed', 'inspect_failed'])
const INSPECT_STATES = new Set(['not_found', 'pending_match', 'active_match', 'pending_digest_conflict', 'active_digest_conflict', 'corrupted'])

export class BoundaryError extends Error {
  constructor(code, message, extra = {}) { super(message); this.name = 'BoundaryError'; this.code = code; Object.assign(this, extra) }
}

function emptyLedger(project, changeId) {
  return {
    schemaVersion: 1, project, changeId, mode: 'single-change-with-triage',
    sourceRefs: [], currentRevision: 0, maxSeenRevision: 0, baseline: null, activeDraft: null,
    pendingQuestion: null,
    reassessment: { status: 'none', baseRevision: null, targetRevision: null, digest: null, affectedIds: [], affectedChildIds: [], affectedContracts: [], pendingQuestionId: null, recordedAt: null },
    pendingRequests: [], handoff: { status: 'none', revision: null, digest: null, approvalRef: null },
    revisions: [], decisions: [],
  }
}

function ledgerPath(changeDir) { return join(changeDir, LEDGER_FILE) }
const now = () => new Date().toISOString()

/** B 域内部读（含 pendingQuestion/reassessment/decisions）；缺文件返回 null；损坏 fail-closed。 */
export function readBoundaryLedger(changeDir) {
  const p = ledgerPath(changeDir)
  if (!existsSync(p)) return null
  let j
  try { j = JSON.parse(readFileSync(p, 'utf8')) } catch { throw new BoundaryError('boundary_file_corrupted', `交付边界账本非法 JSON：${p}`) }
  if (!j || typeof j !== 'object' || Array.isArray(j) || j.schemaVersion !== 1) throw new BoundaryError('boundary_file_corrupted', `交付边界账本结构非法（schemaVersion 须为 1）：${p}`)
  if (!j.handoff || typeof j.handoff !== 'object') throw new BoundaryError('boundary_file_corrupted', `交付边界账本缺 handoff 对象：${p}`)
  if (!j.reassessment || typeof j.reassessment !== 'object') throw new BoundaryError('boundary_file_corrupted', `交付边界账本缺 reassessment 对象：${p}`)
  return j
}

function lockSpec(specBase, project, changeId) {
  return { kind: 'boundary', project, key: changeId, specBase, purpose: 'delivery-boundary' }
}

/** 锁内读→改→写（唯一写入路径）。mutate(ledger) 返回新账本或抛错；expectedRevision 非空时 CAS。 */
function writeLedger({ changeDir, specBase, project, changeId, expectedRevision = null, mutate }) {
  return withStrictLock(lockSpec(specBase, project, changeId), () => {
    const cur = readBoundaryLedger(changeDir) ?? emptyLedger(project, changeId)
    if (expectedRevision !== null && cur.currentRevision !== expectedRevision) {
      throw new BoundaryError('revision_conflict', `账本修订冲突：期望 currentRevision=${expectedRevision}，实际=${cur.currentRevision}（并发会话已推进，禁止静默覆盖；可用 reconcileHandoffWithMaster 对账）`, { expectedRevision, actualRevision: cur.currentRevision })
    }
    const next = mutate(cur)
    assertDeliveryLedgerConsistency(next, `writeLedger:${changeId}`)
    writeAtomicSync(ledgerPath(changeDir), JSON.stringify(next, null, 2) + '\n')
    return next
  })
}

/** 提案读取（design 数据模型：扁平结构 items/children/dependencies/contracts 在顶层）：Agent 非权威输入；CLI 忽略其中任何 digest/approval/handoff/baseline 字段。 */
export function readProposal(changeDir) {
  const p = join(changeDir, 'delivery-proposal.json')
  if (!existsSync(p)) return null
  let j
  try { j = JSON.parse(readFileSync(p, 'utf8')) } catch { throw new BoundaryError('proposal_file_corrupted', `交付提案非法 JSON：${p}`) }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new BoundaryError('proposal_file_corrupted', `交付提案顶层非对象：${p}`)
  const arr = (v) => (Array.isArray(v) ? v : [])
  return { mode: j.mode ?? null, sourceRefs: arr(j.sourceRefs), reassessmentReason: j.reassessmentReason ?? null,
    items: arr(j.items), children: arr(j.children), dependencies: arr(j.dependencies), contracts: arr(j.contracts),
    architectureAssessment: j.architectureAssessment ?? null }
}

/** 从扁平提案投影 7 字段清单（project/parentId/revision 由 CLI 权威给定，不信任提案自述）。 */
function manifestOf(proposal, project, parentId, revision) {
  return { project, parentId, revision, items: proposal.items ?? [], children: proposal.children ?? [], dependencies: proposal.dependencies ?? [], contracts: proposal.contracts ?? [] }
}

/** 历史无头 MASTER.md 与新提案并存 → 冲突（design §2：历史 MASTER 只读，不静默迁移）。 */
export function detectLegacyMasterConflict(changeDir, proposal) {
  const mp = join(changeDir, 'MASTER.md')
  if (!existsSync(mp) || !proposal) return false
  try {
    const head = readFileSync(mp, 'utf8').slice(0, 600)
    return !/^master_schema:\s*v1\b/m.test(head)
  } catch { return false }
}

// ── 事实分类（A/B 参数纪律：调用方固定传 readFacts(cwd, …) 的结果；本函数不解析中文 observation）──
export function classifyFacts(facts) {
  const out = { availableRepos: [], blockedRegisteredRepos: [], unknownFacts: [], toolSupported: false }
  for (const f of Array.isArray(facts) ? facts : []) {
    const status = f?.status ?? 'unknown'
    if (f?.capability === 'cross-repo-task' && status === 'supported') out.toolSupported = true
    if (f?.capability === 'cross-repo-entry') {
      if (status === 'registered' && f?.pathState === 'visible') out.availableRepos.push({ key: f.subject, source: f.source })
      else if (status === 'registered') out.blockedRegisteredRepos.push({ key: f.subject, pathState: f.pathState ?? 'unknown', unknowns: [...(f.unknowns || [])] })
      else { out.unknownFacts.push({ key: f.subject, status, unknowns: [...(f.unknowns || []), `状态 ${status} 不作为已核实可用仓`] }) }
    } else if (Array.isArray(f?.unknowns) && f.unknowns.length > 0 || (status !== 'project-registered' && status !== 'empty' && status !== 'unconfigured')) {
      out.unknownFacts.push({ key: f?.subject ?? 'project', status, unknowns: [...(f?.unknowns || [])] })
    }
  }
  return out
}

/**
 * 纯评估：结构校验 → digest → 事实分类 → 需确认判定。不写盘。
 * @returns {{ mode, valid, digest, issues, unknownFacts, availableRepos, blockedRegisteredRepos, diff, requiresUserConfirmation, questionPayload }}
 */
export function assessDelivery(sourceRefs, baseline, facts, proposal, { project, parentId } = {}) {
  const cls = classifyFacts(facts)
  if (!proposal) return { mode: 'single-change', valid: true, digest: null, issues: [], ...cls, diff: { hasCommitmentChange: false }, requiresUserConfirmation: false, questionPayload: null }
  const revision = (baseline?.revision ?? 0) + 1
  const manifest = manifestOf(proposal, project ?? null, parentId ?? null, revision)
  const struct = validateDeliveryStructure(manifest, sourceRefs?.length ? sourceRefs : proposal.sourceRefs, proposal.mode)
  const diff = baseline ? diffDelivery(baseline.manifest ?? baseline, manifest) : { hasCommitmentChange: true, addedItems: manifest.items.map((i) => i.id), removedItems: [], movedItems: [], changedAcceptance: [], changedDependencies: [], changedContracts: [], affectedIds: manifest.items.map((i) => i.id), affectedChildIds: manifest.children.map((c) => c.id), affectedContracts: [] }
  const hasSplit = manifest.items.some((i) => i.disposition === 'split-child') || proposal.mode === 'split-proposal' || manifest.children.length > 0
  const hasTriage = manifest.items.some((i) => ['deferred', 'cancelled'].includes(i.disposition))
  const mode = proposal.mode === 'single-change-rejected-split' ? 'single-change-rejected-split' : hasSplit ? 'split-proposal' : hasTriage ? 'single-change-with-triage' : 'single-change'
  return {
    mode, valid: struct.ok, digest: computeManifestDigest(manifest), issues: struct.errors, warnings: struct.warnings,
    ...cls, diff, manifest, revision,
    requiresUserConfirmation: struct.ok && (hasSplit || hasTriage),
    questionPayload: { kind: baseline ? 'delivery-reassessment' : 'delivery-split', manifest, digest: computeManifestDigest(manifest), revision },
  }
}

/**
 * 承诺级变动判定（唯一判定源：同步校验器 / 运行时复评 / pendingQuestion / 冻结读取共用；D-014@v1 补齐影响集合）。
 * 四类承诺级变动：① 交付项增删/转移（disposition 或 targetChildId 变化，影响集合覆盖旧新子包）；② 验收目标变化；
 * ③ 依赖边增删或 phase 变化（影响集合按新旧端点及其交付归属计算——端点为 item 取 targetChildId、为 child 取自身）；
 * ④ 跨包契约新增/删除/provider/consumer/version 变化（覆盖新旧 provider/consumer 所属子包）。
 * children[] 的 id/dir/required/acceptanceRefs 为批准语义字段：任一变化触发复评（id 变化覆盖新旧子包，其余影响该子包）。
 * 普通实现文件增减（非清单字段）恒 false，且不得简单冻结全部子包。
 */
export function diffDelivery(baselineManifest, nextManifest) {
  // 以规范化投影比较（与 computeManifestDigest 同源）：digest 绑定 ⟺ diff 追踪，避免原始值类型/空白/重复引用造成的假阴/假阳。
  const a = canonicalizeManifest(baselineManifest ?? {}), b = canonicalizeManifest(nextManifest ?? {})
  const aItems = new Map((a.items ?? []).map((i) => [i.id, i])), bItems = new Map((b.items ?? []).map((i) => [i.id, i]))
  const aChildren = new Map((a.children ?? []).map((c) => [c.id, c])), bChildren = new Map((b.children ?? []).map((c) => [c.id, c]))
  const aContracts = new Map((a.contracts ?? []).map((c) => [c.id, c])), bContracts = new Map((b.contracts ?? []).map((c) => [c.id, c]))
  const addedItems = [...bItems.keys()].filter((k) => !aItems.has(k))
  const removedItems = [...aItems.keys()].filter((k) => !bItems.has(k))
  const movedItems = [], changedAcceptance = [], changedItemFields = []
  const movedChildOwners = new Set() // 转移覆盖新旧子包（D-014@v1）
  const normScalar = (v) => (v == null ? '' : String(v))
  for (const [k, bi] of bItems) {
    const ai = aItems.get(k)
    if (!ai) continue
    if (ai.disposition !== bi.disposition || ai.targetChildId !== bi.targetChildId) {
      movedItems.push(k)
      if (ai.targetChildId) movedChildOwners.add(String(ai.targetChildId))
      if (bi.targetChildId) movedChildOwners.add(String(bi.targetChildId))
    }
    if (ai.acceptance !== bi.acceptance) changedAcceptance.push(k)
    // 批准语义字段：来源映射、延期承接/复查条件、取消依据、里程碑（任一变化均改批准摘要，须复评）
    if (normScalar(ai.sourceRef) !== normScalar(bi.sourceRef)
      || normScalar(ai.deferTargetOrReviewCondition) !== normScalar(bi.deferTargetOrReviewCondition)
      || normScalar(ai.cancelEvidence) !== normScalar(bi.cancelEvidence)
      || normScalar(ai.milestone) !== normScalar(bi.milestone)) changedItemFields.push(k)
  }
  // 端点 → 交付归属子包：child id 自身；item id 取其 targetChildId（新旧两侧并查）
  const childOwner = (id) => {
    if (id == null) return null
    if (aChildren.has(String(id)) || bChildren.has(String(id))) return String(id)
    const bi = bItems.get(String(id)), ai = aItems.get(String(id))
    return bi?.targetChildId ?? ai?.targetChildId ?? null
  }
  const ownersOf = (ids) => [...new Set((Array.isArray(ids) ? ids : [ids]).map(childOwner).filter(Boolean))]
  const affectedIdsSet = new Set([...addedItems, ...removedItems, ...movedItems, ...changedAcceptance, ...changedItemFields])
  const affectedChildSet = new Set([...ownersOf([...affectedIdsSet]), ...movedChildOwners])
  // 依赖按 (from,to) 配对：新增/删除边各一条；同边 phase 变更计一条（不双计）；影响集合按新旧端点归属
  const depMapA = new Map((a.dependencies ?? []).map((d) => [`${d.from}→${d.to}`, d])), depMapB = new Map((b.dependencies ?? []).map((d) => [`${d.from}→${d.to}`, d]))
  const changedDependencies = []
  const depEndpoints = new Set()
  for (const [k, da] of depMapA) {
    if (!depMapB.has(k)) { changedDependencies.push(k); depEndpoints.add(da.from); depEndpoints.add(da.to) }
    else if (depMapB.get(k).phase !== da.phase) { changedDependencies.push(k); depEndpoints.add(da.from); depEndpoints.add(da.to); depEndpoints.add(depMapB.get(k).from); depEndpoints.add(depMapB.get(k).to) }
  }
  for (const [k, db] of depMapB) if (!depMapA.has(k)) { changedDependencies.push(k); depEndpoints.add(db.from); depEndpoints.add(db.to) }
  for (const e of depEndpoints) { if (aItems.has(String(e)) || bItems.has(String(e))) affectedIdsSet.add(String(e)) }
  for (const c of ownersOf([...depEndpoints])) affectedChildSet.add(c)
  // 契约：新增 / 删除 / provider / consumer / version 任一语义变化均属承诺级变动；覆盖新旧 provider/consumer 所属子包
  const changedContracts = []
  const contractParties = new Set()
  for (const [k, bc] of bContracts) {
    const ac = aContracts.get(k)
    if (!ac) { changedContracts.push(k); contractParties.add(bc.provider); contractParties.add(bc.consumer); continue }
    if (ac.version !== bc.version || ac.provider !== bc.provider || ac.consumer !== bc.consumer || normScalar(ac.summary) !== normScalar(bc.summary)) {
      changedContracts.push(k)
      contractParties.add(ac.provider); contractParties.add(ac.consumer); contractParties.add(bc.provider); contractParties.add(bc.consumer)
    }
  }
  for (const [k, ac] of aContracts) if (!bContracts.has(k)) { changedContracts.push(k); contractParties.add(ac.provider); contractParties.add(ac.consumer) }
  for (const c of ownersOf([...contractParties])) affectedChildSet.add(c)
  // children 批准语义字段：id（新增/删除）、dir、required、acceptanceRefs 逐项核验
  const changedChildren = []
  const normRefs = (v) => (Array.isArray(v) ? [...v].map(String).sort().join('') : String(v ?? ''))
  for (const [k, bc] of bChildren) {
    const ac = aChildren.get(k)
    if (!ac) { changedChildren.push(k); affectedChildSet.add(k); continue }
    if (ac.dir !== bc.dir || ac.required !== bc.required || normRefs(ac.acceptanceRefs) !== normRefs(bc.acceptanceRefs) || normScalar(ac.responsibility) !== normScalar(bc.responsibility)) {
      changedChildren.push(k); affectedChildSet.add(k)
    }
  }
  for (const [k] of aChildren) if (!bChildren.has(k)) { changedChildren.push(k); affectedChildSet.add(k) }
  const hasCommitmentChange = addedItems.length + removedItems.length + movedItems.length + changedAcceptance.length + changedItemFields.length + changedDependencies.length + changedContracts.length + changedChildren.length > 0
  return {
    hasCommitmentChange, addedItems, removedItems, movedItems, changedAcceptance, changedItemFields, changedDependencies, changedContracts, changedChildren,
    affectedIds: [...affectedIdsSet], affectedChildIds: [...affectedChildSet], affectedContracts: changedContracts,
  }
}

/** 严格授权语法的有限完整答案集（D-015@v1）：只做整段精确匹配，禁止 includes/前缀/关键词黑名单推断语义。 */
export const APPROVE_PHRASES = Object.freeze({
  'delivery-split': Object.freeze(['确认拆分', '确认按此清单拆分']),
  'delivery-reassessment': Object.freeze(['确认修订']),
})
export const REJECT_SPLIT_ANSWERS = Object.freeze(['不拆', '拒绝拆分', '不要拆', '保持单变更', '拒绝拆分，保留单变更'])
export const REJECT_REVISION_ANSWERS = Object.freeze(['拒绝修订', '保持旧版', '不改范围', '拒绝变更'])
const QUESTION_KINDS = Object.freeze(['delivery-split', 'delivery-reassessment'])

/**
 * 确定性裁决解析（唯一导出点；D-015@v1 严格授权协议）。
 * 批准仅两种来源：① 受控 token（approve:<questionId>:<revision>:<digest8>）**整段精确等于**回答（禁止包含子串授权）；
 * ② 与问题类型匹配的完整确认短语整段精确等于回答（delivery-split=「确认拆分」/「确认按此清单拆分」；delivery-reassessment=「确认修订」）。
 * 否定、疑问、条件、引用 token、矛盾/含混回答一律不匹配 → revise（不授权、不落盘、不调 C）。
 * 拒拆仅 delivery-split 合法；拒修仅 delivery-reassessment 合法；跨类型回答归 revise（reason=decision_kind_mismatch）。
 */
export function parseDeliveryDecision(answer, pendingQuestion) {
  const text = String(answer ?? '').trim()
  const revise = (reason = 'not_a_decision') => ({ decisionKind: 'revise', digestMatch: false, reason })
  if (!text || !pendingQuestion) return revise()
  const kind = pendingQuestion.kind
  if (!QUESTION_KINDS.includes(kind)) return revise('invalid_question_kind')
  const digest8 = String(pendingQuestion.digest || '').slice(0, 8)
  const token = `approve:${pendingQuestion.questionId}:${pendingQuestion.revision}:${digest8}`
  if (text === token) return { decisionKind: 'approve', digestMatch: true, via: 'token' }
  if (APPROVE_PHRASES[kind].includes(text)) return { decisionKind: 'approve', digestMatch: true, via: 'phrase' }
  if (kind === 'delivery-split' && REJECT_SPLIT_ANSWERS.includes(text)) return { decisionKind: 'reject_split', digestMatch: true, via: 'phrase' }
  if (kind === 'delivery-reassessment' && REJECT_REVISION_ANSWERS.includes(text)) return { decisionKind: 'reject_revision', digestMatch: true, via: 'phrase' }
  // 跨类型完整短语/拒绝短语均归 decision_kind_mismatch（不批准、不拒错类型）
  const otherKind = kind === 'delivery-split' ? 'delivery-reassessment' : 'delivery-split'
  if (APPROVE_PHRASES[otherKind].includes(text) || REJECT_SPLIT_ANSWERS.includes(text) || REJECT_REVISION_ANSWERS.includes(text)) {
    return revise('decision_kind_mismatch')
  }
  return revise()
}

/**
 * 账本状态一致性核验（D-015@v1，纯函数）：问题类型 × 合法裁决 × 既有批准基线 × 复评态必须有可恢复绑定。
 * 返回问题列表（空＝一致）。持久化写入、回答消费、同步 validator 与受控选项渲染共用同一判定源。
 */
/** 已有批准基线上下文（已落 baseline，或批准证据已记账但 step3 尚未回写 baseline 的自洽中间态）。 */
function hasBaselineContext(ledger) {
  if (!ledger) return false
  return Boolean(ledger.baseline || ledger.handoff?.pendingApproval || (ledger.decisions ?? []).some((d) => d.outcome === 'approved' && !d.superseded))
}

export function deliveryStateIssues(ledger) {
  const issues = []
  if (!ledger || typeof ledger !== 'object' || Array.isArray(ledger)) return ['账本非对象']
  const pq = ledger.pendingQuestion ?? null
  const re = ledger.reassessment ?? {}
  const draft = ledger.activeDraft ?? null
  if (pq) {
    if (!QUESTION_KINDS.includes(pq.kind)) issues.push(`pendingQuestion.kind 非法：${String(pq.kind)}`)
    if (pq.kind === 'delivery-split' && ledger.baseline) issues.push('delivery-split 问题不得与已批准基线并存（已有批准基线的变更修订必须走 delivery-reassessment）')
    if (pq.kind === 'delivery-reassessment' && !hasBaselineContext(ledger)) issues.push('delivery-reassessment 问题缺少已批准基线/批准证据上下文')
    if (pq.project != null && pq.project !== ledger.project) issues.push(`pendingQuestion.project=${pq.project} ≠ 账本 project=${ledger.project}`)
    if (!draft || draft.revision !== pq.revision || draft.digest !== pq.digest) issues.push('pendingQuestion 与 activeDraft（revision/digest）不一致')
  } else if (draft) {
    issues.push('activeDraft 存在但无对应 pendingQuestion（草案缺少确认载体）')
  }
  if (re.status === 'pending_review') {
    if (!pq) issues.push('reassessment=pending_review 但无对应 pendingQuestion（孤儿待复评状态，无恢复问题）')
    else if (pq.kind !== 'delivery-reassessment') issues.push(`reassessment=pending_review 但 pendingQuestion.kind=${String(pq.kind)}`)
    else if (re.pendingQuestionId !== pq.questionId || re.targetRevision !== pq.revision || re.digest !== pq.digest) issues.push('reassessment 绑定（pendingQuestionId/targetRevision/digest）与 pendingQuestion 不一致')
  } else if (pq?.kind === 'delivery-reassessment') {
    issues.push(`delivery-reassessment 待确认问题存在但 reassessment.status=${String(re.status)}（应为 pending_review）`)
  }
  return issues
}

function assertDeliveryLedgerConsistency(ledger, where = '') {
  const issues = deliveryStateIssues(ledger)
  if (issues.length > 0) {
    throw new BoundaryError('boundary_state_inconsistent', `交付边界账本状态不一致${where ? `（${where}）` : ''}：${issues.join('；')}`)
  }
  return ledger
}

/**
 * 盘上提案是否仍是用户已「拒绝修订」的那版草案（D-015@v1 同源判定，供 ensure/check/validator/迁移/对账/gates 共用）：
 * reassessment.status=rejected 且最新 rejected_revision 决策的 (revision,digest) 与当前提案重算摘要吻合 → 旧基线继续有效、不重复挂起/阻断。
 */
export function isRejectedDraft(ledger, proposal, { project = null, parentId = null } = {}) {
  if (!ledger || !proposal || ledger.reassessment?.status !== 'rejected') return false
  const d = [...(ledger.decisions ?? [])].reverse().find((x) => x.outcome === 'rejected_revision' && x.digest && Number.isInteger(x.revision))
  if (!d) return false
  try {
    return computeManifestDigest(manifestOf(proposal, project ?? ledger.project, parentId ?? ledger.changeId, d.revision)) === d.digest
  } catch { return false }
}

/**
 * 严格动态装配：仅 `./master-manifest.js` 物理不存在（ERR_MODULE_NOT_FOUND + !existsSync）→ { present:false }；
 * 文件存在但加载报错 → master_contract_broken；缺导出 → master_contract_incompatible。
 */
export async function loadMasterContract({ masterSubmitter = null, moduleUrl = new URL('./master-manifest.js', import.meta.url) } = {}) {
  if (masterSubmitter) {
    const missing = MANIFEST_REQUIRED_EXPORTS.filter((k) => typeof masterSubmitter[k] !== 'function')
    if (missing.length) throw new BoundaryError('master_contract_incompatible', `注入的 masterSubmitter 缺少契约函数：${missing.join('、')}`)
    return { present: true, submitter: masterSubmitter }
  }
  let mod
  try { mod = await import(moduleUrl.href) } catch (e) {
    const physicallyAbsent = e && e.code === 'ERR_MODULE_NOT_FOUND' && !existsSync(moduleUrl)
    if (physicallyAbsent) return { present: false, submitter: null }
    throw new BoundaryError('master_contract_broken', `子包 C 模块加载失败（${e && e.code ? e.code : e.message}）——文件在场即不得降级为 pending_c_apply`, { cause: e })
  }
  const missing = MANIFEST_REQUIRED_EXPORTS.filter((k) => typeof mod[k] !== 'function')
  if (missing.length) throw new BoundaryError('master_contract_incompatible', `子包 C 模块缺少契约导出：${missing.join('、')}——不得静默降级`)
  return { present: true, submitter: mod }
}

function projectOf(ctx) { return ctx.project ?? resolveCanonicalProjectIdentity({ cwd: ctx.cwd, specBase: ctx.specBase }) }

// ── 跨锁身份快照（D-012@v1）：重取 B 锁后逐项核验，任一变化即拒绝旧结果覆盖 ──
function identityOf(cur) {
  return {
    project: cur.project, changeId: cur.changeId, mode: cur.mode,
    currentRevision: cur.currentRevision, maxSeenRevision: cur.maxSeenRevision,
    baselineRevision: cur.baseline?.revision ?? null, baselineDigest: cur.baseline?.digest ?? null,
    handoffStatus: cur.handoff?.status ?? null, handoffRevision: cur.handoff?.revision ?? null, handoffDigest: cur.handoff?.digest ?? null,
  }
}
function identityDiff(a, b) { return Object.keys(a).filter((k) => a[k] !== b[k]) }

/** 原始有效批准证据：handoff.pendingApproval 或 decisions[approved].approval，且 revision/digest 与 handoff 吻合；
 * 被 C 拒绝后标记 superseded 的批准不算证据。D-015@v1：pendingApproval 在场但与目标 revision/digest 失配时不得回落 decisions 顶替（防篡改载荷混入）。 */
function approvalEvidenceOf(cur, revision, digest, pendingApproval = null) {
  if (pendingApproval) return (pendingApproval.revision === revision && pendingApproval.digest === digest) ? pendingApproval : null
  const d = [...(cur?.decisions ?? [])].reverse().find((x) => x.outcome === 'approved' && x.revision === revision && x.digest === digest && x.approval && x.approval.digest === digest && !x.superseded)
  return d ? d.approval : null
}

/** inspect 返回契约校验：须含 activeRevision（整数≥0）/pendingRevision（null 或正整数），缺字段 → master_contract_incompatible。 */
function validateInspect(r) {
  if (!r || r.ok !== true) return { ok: false, errorCode: r?.errorCode ?? 'inspect_failed', maxSeenRevision: Number(r?.maxSeenRevision ?? 0) }
  if (!Number.isInteger(r.activeRevision) || r.activeRevision < 0) throw new BoundaryError('master_contract_incompatible', `inspectMasterRevision 返回缺 activeRevision（无 active 应为 0）——契约不兼容：${JSON.stringify(r)}`)
  if (!(r.pendingRevision === null || (Number.isInteger(r.pendingRevision) && r.pendingRevision > 0))) throw new BoundaryError('master_contract_incompatible', `inspectMasterRevision 返回 pendingRevision 非法（无 pending 应为 null）——契约不兼容：${JSON.stringify(r)}`)
  if (!INSPECT_STATES.has(r.state)) throw new BoundaryError('master_contract_incompatible', `inspectMasterRevision 返回未知 state=${String(r.state)}——契约不兼容`)
  return { ok: true, state: r.state, activeRevision: r.activeRevision, pendingRevision: r.pendingRevision, approvalRef: typeof r.approvalRef === 'string' && r.approvalRef ? r.approvalRef : null, maxSeenRevision: Number(r.maxSeenRevision ?? 0) }
}

/** submit 成功态须带真实 approvalRef（禁止拼接推定）；缺 → master_contract_incompatible。 */
function validateSubmitResult(r) {
  if (!r || r.ok !== true) return { ok: false, errorCode: r?.errorCode ?? 'submit_failed', maxSeenRevision: Number(r?.maxSeenRevision ?? 0) }
  if (typeof r.approvalRef !== 'string' || !r.approvalRef) throw new BoundaryError('master_contract_incompatible', `submitApprovedPending 成功态缺真实 approvalRef（禁止拼接或推定）——契约不兼容：${JSON.stringify(r)}`)
  return { ok: true, status: r.status ?? 'written', approvalRef: r.approvalRef, masterRevision: Number.isInteger(r.masterRevision) ? r.masterRevision : null, maxSeenRevision: Number(r.maxSeenRevision ?? 0) }
}

/**
 * 唯一 C 交接内核（approve / migrate / reconcile 三路径共用）：
 *  ① 先 inspect 取 activeRevision（禁止以 maxSeenRevision 或 B 侧 baseline.revision 代替 expectedRevision）；
 *  ② active_match → 回执须在场（缺 → approval_receipt_missing）；pending_match → 回执在场即幂等，缺回执须持证据重提交由 C 补写；
 *  ③ not_found → submitOnNotFound 时持证据/批准载荷提交（expectedRevision=activeRevision），否则 master_state_mismatch；
 *  ④ 其他 state → master_state_mismatch（附 state）。
 * @returns {Promise<{ok:boolean, status?, approvalRef?, masterRevision?, maxSeenRevision:number, errors?:string[], state?}>}
 */
async function handToMaster(contract, { project, parentId, revision, digest, manifest, approval = null, evidence = null, specBase, submitOnNotFound = true }) {
  const insp = validateInspect(await contract.submitter.inspectMasterRevision({ project, parentId, revision, digest, specBase }))
  if (!insp.ok) return { ok: false, errors: [insp.errorCode], maxSeenRevision: insp.maxSeenRevision }
  const floor = Math.max(insp.maxSeenRevision, revision)
  if (insp.state === 'active_match') {
    if (!insp.approvalRef) return { ok: false, state: 'active_match', errors: ['approval_receipt_missing'], maxSeenRevision: floor }
    return { ok: true, state: insp.state, status: 'already_applied', approvalRef: insp.approvalRef, masterRevision: revision, maxSeenRevision: floor }
  }
  if (insp.state === 'pending_match' && insp.approvalRef) {
    return { ok: true, state: insp.state, status: 'already_submitted', approvalRef: insp.approvalRef, masterRevision: revision, maxSeenRevision: floor }
  }
  // 异摘要/损坏等明确态：错误码即 C 的 state（调用方按 state 精确分派），不折叠成泛化码
  if (insp.state !== 'not_found' && insp.state !== 'pending_match') return { ok: false, errors: [insp.state], state: insp.state, maxSeenRevision: floor }
  // not_found（允许提交）或 pending_match 缺回执（窗口 1 崩溃）：须持原始有效批准载荷——无证据不提交、不伪称
  const payload = approval ?? evidence
  if (!payload || payload.revision !== revision || payload.digest !== digest) return { ok: false, errors: ['approval_evidence_missing'], state: insp.state, maxSeenRevision: floor }
  if (!submitOnNotFound && insp.state === 'not_found') return { ok: false, errors: ['master_state_mismatch'], state: 'not_found', maxSeenRevision: floor }
  if (!manifest) return { ok: false, errors: ['handoff_payload_missing'], state: insp.state, maxSeenRevision: floor }
  const sub = validateSubmitResult(await contract.submitter.submitApprovedPending({ project, parentId, revision, digest, manifest, approval: payload, expectedRevision: insp.activeRevision, specBase }))
  if (!sub.ok) return { ok: false, errors: [sub.errorCode], maxSeenRevision: Math.max(sub.maxSeenRevision, revision) }
  return { ok: true, state: insp.state, status: sub.status, approvalRef: sub.approvalRef, masterRevision: sub.masterRevision ?? revision, maxSeenRevision: Math.max(sub.maxSeenRevision, revision) }
}

/**
 * 保留并发草案/待确认问题：仅清除与被批准问题身份（questionId+revision+digest）相同者；
 * 保留的草案若撞号（revision ≤ 新 currentRevision）则重编号为 maxSeen+1 并同步刷新 pendingQuestion.revision/digest（旧回答按 digest 变化失效）；
 * 被重编号/保留的问题若是复评（kind=delivery-reassessment），同步刷新 reassessment.targetRevision/digest/pendingQuestionId，使冻结态与问题一致。
 */
function preserveConcurrentDraft(cur, approved, newCurrentRevision, maxSeen) {
  let activeDraft = cur.activeDraft ?? null
  let pendingQuestion = cur.pendingQuestion ?? null
  let reassessment = cur.reassessment ?? { status: 'none' }
  let ms = Math.max(maxSeen, cur.maxSeenRevision)
  const isApproved = (q) => Boolean(approved && q && q.questionId === approved.questionId && q.revision === approved.revision && q.digest === approved.digest)
  if (isApproved(pendingQuestion)) pendingQuestion = null
  if (approved && activeDraft && activeDraft.digest === approved.digest && isApproved(cur.pendingQuestion)) activeDraft = null
  let renumbered = null
  if (activeDraft && activeDraft.revision <= newCurrentRevision) {
    const nr = ms + 1
    const manifest = { ...activeDraft.manifest, revision: nr }
    const digest = computeManifestDigest(manifest)
    activeDraft = { ...activeDraft, manifest, digest, revision: nr }
    if (pendingQuestion) pendingQuestion = { ...pendingQuestion, revision: nr, digest, createdAt: now() }
    renumbered = { from: cur.activeDraft.revision, to: nr }
    ms = nr
  }
  if (pendingQuestion?.kind === 'delivery-reassessment') {
    reassessment = { ...cur.reassessment, status: 'pending_review', baseRevision: newCurrentRevision, targetRevision: pendingQuestion.revision, digest: pendingQuestion.digest, pendingQuestionId: pendingQuestion.questionId, recordedAt: cur.reassessment?.recordedAt ?? now() }
  }
  return { activeDraft, pendingQuestion, reassessment, renumbered, maxSeen: ms }
}

/**
 * 无嵌套锁序三步交接。返回 { ok, approval, handoffStatus, approvalRef, maxSeenRevision, errors }。
 * 步骤 ③ 身份/CAS 失配抛 revision_conflict（调用方走 reconcileHandoffWithMaster 对账恢复）。
 */
export async function approveDelivery(parentId, questionId, revision, digest, answerRef, ctx = {}) {
  const changeDir = ctx.changeDir ?? join(ctx.specBase, 'changes', parentId)
  const project = projectOf(ctx)
  const changeId = ctx.changeId ?? parentId
  const errors = []
  const approval = { project, parentId, questionId, revision, digest, answerRef, confirmed_via: typeof ctx.confirmedVia === 'string' ? ctx.confirmedVia : null }
  // ① B 锁内核验；通过即同锁落盘批准证据（approved decision + 完整 approval 载荷）并把 handoff 置 pending_c_apply
  //    （先按「待 C 应用」记账——崩于其后任一点均可凭账本内证据经迁移自愈）
  const step1 = await withStrictLock(lockSpec(ctx.specBase, project, changeId), () => {
    const cur = readBoundaryLedger(changeDir) ?? emptyLedger(project, changeId)
    const pq = cur.pendingQuestion
    if (!pq) { errors.push('no_pending_question'); return { cur, prevHandoff: null, manifest: null, snapshot: null } }
    if (!QUESTION_KINDS.includes(pq.kind)) {
      errors.push('invalid_question_kind')
      return { cur, prevHandoff: null, manifest: null, snapshot: null }
    }
    const proposal = readProposal(changeDir)
    const live = proposal ? computeManifestDigest(manifestOf(proposal, project, parentId, revision)) : null
    if (live !== pq.digest || pq.digest !== digest || pq.questionId !== questionId || pq.revision !== revision) {
      // 提案已变或回答绑错：刷新 pendingQuestion / activeDraft / 复评绑定使旧回答失效（保持账本状态自洽）
      const changedDigest = Boolean(live && live !== pq.digest)
      const liveManifest = changedDigest ? manifestOf(proposal, project, parentId, revision) : null
      const np = changedDigest ? { ...pq, digest: live, createdAt: now() } : pq
      const nd = changedDigest && cur.activeDraft ? { ...cur.activeDraft, manifest: liveManifest, digest: live } : cur.activeDraft
      const nr = changedDigest && pq.kind === 'delivery-reassessment'
        ? { ...cur.reassessment, status: 'pending_review', targetRevision: revision, digest: live, pendingQuestionId: pq.questionId, recordedAt: cur.reassessment?.recordedAt ?? now() }
        : cur.reassessment
      const next = { ...cur, pendingQuestion: np, activeDraft: nd, reassessment: nr, decisions: [...cur.decisions, { questionId, revision, digest, outcome: 'stale_answer', answerRef, reason: 'digest 失配，旧回答失效', recordedAt: now() }] }
      assertDeliveryLedgerConsistency(next, 'approveDelivery:stale_answer')
      writeAtomicSync(ledgerPath(changeDir), JSON.stringify(next, null, 2) + '\n')
      errors.push('digest_mismatch')
      return { cur: next, prevHandoff: null, manifest: null, snapshot: null }
    }
    if (pq.kind === 'delivery-reassessment' && !hasBaselineContext(cur)) {
      errors.push('invalid_question_kind')
      return { cur, prevHandoff: null, manifest: null, snapshot: null, pqKind: pq.kind }
    }
    const manifest = manifestOf(proposal, project, parentId, revision)
    const prevHandoff = cur.handoff
    // 单槽 handoff 保护：另一修订仍在待迁移（pending_c_apply）时禁止覆写其交接载荷——先迁移或撤销，再批准新修订
    if (prevHandoff?.status === 'pending_c_apply' && (prevHandoff.revision !== revision || prevHandoff.digest !== digest)) {
      errors.push('pending_handoff_in_flight')
      return { cur, prevHandoff, manifest: null, snapshot: null, pqKind: pq.kind, inFlight: { revision: prevHandoff.revision, digest: prevHandoff.digest } }
    }
    const next = { ...cur, handoff: { status: 'pending_c_apply', revision, digest, approvalRef: null, pendingManifest: manifest, pendingApproval: approval },
      decisions: [...cur.decisions, { questionId, revision, digest, outcome: 'approved', answerRef, approval, recordedAt: now(),
        confirmedVia: typeof ctx.confirmedVia === 'string' ? ctx.confirmedVia : null,
        masterAlternativeShown: pq.masterAlternativeShown === true,
        masterAlternativeSummary: typeof pq.masterAlternativeSummary === 'string' ? pq.masterAlternativeSummary : null,
        masterAlternativeCardPresented: typeof pq.masterAlternativeCardPresented === 'boolean' ? pq.masterAlternativeCardPresented : null }] }
    assertDeliveryLedgerConsistency(next, 'approveDelivery:step1')
    writeAtomicSync(ledgerPath(changeDir), JSON.stringify(next, null, 2) + '\n')
    return { cur: next, prevHandoff, manifest, snapshot: identityOf(next), pqKind: pq.kind }
  })
  if (errors.length) return { ok: false, approval: null, handoffStatus: step1.cur.handoff.status, approvalRef: step1.cur.handoff.approvalRef, maxSeenRevision: step1.cur.maxSeenRevision, errors, ...(step1.inFlight ? { inFlight: step1.inFlight } : {}) }
  const { prevHandoff, manifest, snapshot, pqKind } = step1
  // ② 放锁后：无 C → 保持 pending_c_apply（步骤 ① 已记账，零 master.json/回执/子目录）；有 C → 先 inspect 取 activeRevision 再 submit（C 内部自持 master 锁）
  let contract
  try { contract = await loadMasterContract({ masterSubmitter: ctx.masterSubmitter, moduleUrl: ctx.moduleUrl }) } catch (e) {
    await revertHandoff(changeDir, ctx, project, changeId, revision, digest, prevHandoff, e.code || 'master_contract_broken')
    return { ok: false, approval: null, handoffStatus: prevHandoff?.status ?? 'none', approvalRef: null, maxSeenRevision: step1.cur.maxSeenRevision, errors: [e.code || 'master_contract_broken'] }
  }
  let approvalRef = null, maxSeen = step1.cur.maxSeenRevision, approvalResult = null
  if (contract.present) {
    let r
    try { r = await handToMaster(contract, { project, parentId, revision, digest, manifest, approval, specBase: ctx.specBase }) } catch (e) {
      // 抛出与返回两路径同口径：保守停止/锁层/缺件类保留 pending_c_apply 供迁移门自愈；其余（含契约不兼容）回退 handoff
      const code = e.code || 'master_contract_incompatible'
      const keep = KEEP_PENDING_ERRORS.has(code)
      if (!keep) await revertHandoff(changeDir, ctx, project, changeId, revision, digest, prevHandoff, code)
      return { ok: false, approval: null, handoffStatus: keep ? 'pending_c_apply' : (prevHandoff?.status ?? 'none'), approvalRef: null, maxSeenRevision: maxSeen, errors: [code] }
    }
    if (!r.ok) {
      // C 明确拒绝（重试无益、需用户动作）→ 回退 handoff 到步骤 ① 之前，不毒化后续迁移门；其余保留 pending_c_apply 供自愈/显式缺件
      if (!KEEP_PENDING_ERRORS.has(r.errors[0])) await revertHandoff(changeDir, ctx, project, changeId, revision, digest, prevHandoff, r.errors[0])
      return { ok: false, approval: r, handoffStatus: KEEP_PENDING_ERRORS.has(r.errors[0]) ? 'pending_c_apply' : (prevHandoff?.status ?? 'none'), approvalRef: null, maxSeenRevision: Math.max(maxSeen, Number(r.maxSeenRevision ?? 0)), errors: r.errors }
    }
    approvalResult = r; approvalRef = r.approvalRef; maxSeen = Math.max(maxSeen, r.maxSeenRevision)
  }
  // ③ 重取 B 锁：核验交接身份快照 + CAS 后回写（不写 applied）
  const final = await withStrictLock(lockSpec(ctx.specBase, project, changeId), () => {
    const cur = readBoundaryLedger(changeDir)
    if (!cur) throw new BoundaryError('revision_conflict', '账本在交接期间消失')
    const changed = identityDiff(snapshot, identityOf(cur))
    if (changed.length) throw new BoundaryError('revision_conflict', `步骤 3 CAS 失配：交接期间账本已变化（${changed.join('、')}）——C 侧已写入，请用 reconcileHandoffWithMaster 对账恢复`, { changedFields: changed })
    const kept = preserveConcurrentDraft(cur, { questionId, revision, digest }, revision, maxSeen)
    // 复评态清理只看「被批准问题」的 kind（步骤 ① 的 pq.kind），且并发复评问题仍在场时保持其 pending_review 与刷新后的 target/digest
    const concurrentReassessmentRemains = kept.pendingQuestion?.kind === 'delivery-reassessment'
    const reassessment = concurrentReassessmentRemains ? kept.reassessment
      : (pqKind === 'delivery-reassessment' ? { ...kept.reassessment, status: 'none', recordedAt: now() } : kept.reassessment)
    const next = {
      ...cur,
      mode: 'split-approved',
      baseline: { manifest, digest, revision }, currentRevision: Math.max(cur.currentRevision, revision), maxSeenRevision: kept.maxSeen,
      activeDraft: kept.activeDraft, pendingQuestion: kept.pendingQuestion,
      reassessment,
      handoff: contract.present ? { status: 'submitted_to_master', revision, digest, approvalRef } : { status: 'pending_c_apply', revision, digest, approvalRef: null, pendingManifest: manifest, pendingApproval: approval },
      revisions: [...cur.revisions, { revision, digest, approvedAt: now(), answerRef,
        confirmedVia: typeof ctx.confirmedVia === 'string' ? ctx.confirmedVia : null,
        masterAlternativeShown: cur.pendingQuestion?.masterAlternativeShown === true,
        masterAlternativeSummary: typeof cur.pendingQuestion?.masterAlternativeSummary === 'string' ? cur.pendingQuestion.masterAlternativeSummary : null,
        masterAlternativeCardPresented: typeof cur.pendingQuestion?.masterAlternativeCardPresented === 'boolean' ? cur.pendingQuestion.masterAlternativeCardPresented : null }],
    }
    assertDeliveryLedgerConsistency(next, 'approveDelivery:step3')
    writeAtomicSync(ledgerPath(changeDir), JSON.stringify(next, null, 2) + '\n')
    return next
  })
  return { ok: true, approval: approvalResult, handoffStatus: final.handoff.status, approvalRef, maxSeenRevision: final.maxSeenRevision, errors: [] }
}

/** C 明确拒绝后回退 handoff 到步骤 ① 之前（仅当 handoff 仍是本次写入的 pending_c_apply 同修订同摘要），把对应 approved 决策标记 superseded（不再作为补回执证据），并留 submit_rejected 决策。 */
async function revertHandoff(changeDir, ctx, project, changeId, revision, digest, prevHandoff, errorCode) {
  await withStrictLock(lockSpec(ctx.specBase, project, changeId), () => {
    const cur = readBoundaryLedger(changeDir)
    if (!cur) return
    const mine = cur.handoff?.status === 'pending_c_apply' && cur.handoff?.revision === revision && cur.handoff?.digest === digest
    const decisions = cur.decisions.map((d) => (mine && d.outcome === 'approved' && d.revision === revision && d.digest === digest && !d.superseded ? { ...d, superseded: true } : d))
    const next = { ...cur, handoff: mine ? (prevHandoff ?? { status: 'none', revision: null, digest: null, approvalRef: null }) : cur.handoff,
      decisions: [...decisions, { questionId: cur.pendingQuestion?.questionId ?? null, revision, digest, outcome: 'submit_rejected', errorCode, recordedAt: now() }] }
    assertDeliveryLedgerConsistency(next, 'revertHandoff')
    writeAtomicSync(ledgerPath(changeDir), JSON.stringify(next, null, 2) + '\n')
    return next
  }).catch(() => { /* 回退失败不掩盖主错误；账本保持 pending_c_apply 由迁移门显式处理 */ })
}

/** 记录拒拆（零触碰 master.json/approvals；仅首次拆分问题合法，保留全部 item→targetChildId 映射于 baseline.manifest）。 */
export function recordRejectedSplit({ changeDir, specBase, project, changeId, sourceRefs, manifest, answerRef, confirmedVia = null }) {
  return writeLedger({ changeDir, specBase, project, changeId, mutate: (cur) => {
    const pq = cur.pendingQuestion
    if (!pq || pq.kind !== 'delivery-split') {
      throw new BoundaryError('decision_kind_mismatch', `拒绝拆分仅适用于首次拆分问题（delivery-split）；当前问题 ${pq ? pq.kind : '无'}（r${pq?.revision ?? '?'}）——禁止跨类型改写 mode/baseline/问题`)
    }
    if (cur.baseline) throw new BoundaryError('decision_kind_mismatch', '已有批准基线时不得记录首次拒拆——修订应走 delivery-reassessment（确认修订/拒绝修订）')
    return { ...cur, mode: 'single-change-rejected-split', sourceRefs: sourceRefs ?? cur.sourceRefs, activeDraft: null, pendingQuestion: null,
      baseline: { manifest, digest: computeManifestDigest(manifest), revision: cur.currentRevision + 1 }, currentRevision: cur.currentRevision + 1, maxSeenRevision: Math.max(cur.maxSeenRevision, cur.currentRevision + 1),
      reassessment: { ...cur.reassessment, status: 'none', baseRevision: null, targetRevision: null, digest: null, affectedIds: [], affectedChildIds: [], affectedContracts: [], pendingQuestionId: null, recordedAt: now() },
      decisions: [...cur.decisions, { questionId: pq.questionId, revision: pq.revision, digest: pq.digest, outcome: 'rejected_split', answerRef, confirmedVia: confirmedVia ?? null, recordedAt: now() }] }
  } })
}

/** 拒绝修订：置 rejected、新增留 pendingRequests、保留旧基线/handoff/已完成证据、拉齐 maxSeenRevision；仅复评问题合法；常规零触碰 master.json。 */
export function recordRejectedRevision({ changeDir, specBase, project, changeId, reason, answerRef, cancel = null, confirmedVia = null }) {
  return writeLedger({ changeDir, specBase, project, changeId, mutate: (cur) => {
    const pq = cur.pendingQuestion
    if (!cur.baseline) throw new BoundaryError('decision_kind_mismatch', '拒绝修订仅适用于已有批准基线的修订复评（当前无 baseline）')
    if (pq && pq.kind !== 'delivery-reassessment') {
      throw new BoundaryError('decision_kind_mismatch', `拒绝修订仅适用于 delivery-reassessment 问题；当前问题 ${pq.kind}（r${pq.revision}）——禁止跨类型清空问题/改写既有批准`)
    }
    return { ...cur, pendingQuestion: null, activeDraft: null,
      reassessment: { ...cur.reassessment, status: 'rejected', recordedAt: now() },
      pendingRequests: [...cur.pendingRequests, { reason, answerRef, at: now() }, ...(cur.activeDraft?.manifest?.items ?? []).filter((i) => i.disposition === 'tbd' || !cur.baseline?.manifest?.items?.some((b) => b.id === i.id)).map((i) => ({ id: i.id, acceptance: i.acceptance, sourceRef: i.sourceRef }))],
      maxSeenRevision: cancel?.maxSeenRevision != null ? Math.max(cur.maxSeenRevision, cancel.maxSeenRevision) : cur.maxSeenRevision,
      decisions: [...cur.decisions, { questionId: pq?.questionId ?? null, revision: pq?.revision ?? null, digest: pq?.digest ?? null, outcome: 'rejected_revision', answerRef, confirmedVia: confirmedVia ?? null, reason, recordedAt: now() }] }
  } })
}

/** 写入待确认问题（完整道 --wait/--done/--continue 或轻量 flow approve 调用；渲染/gate 零写盘）。 */
export function upsertPendingQuestion({ changeDir, specBase, project, changeId, question }) {
  return writeLedger({ changeDir, specBase, project, changeId, mutate: (cur) => {
    const reassessment = question.kind === 'delivery-reassessment'
      ? { status: 'pending_review', baseRevision: cur.currentRevision, targetRevision: question.revision, digest: question.digest, affectedIds: question.affectedIds ?? [], affectedChildIds: question.affectedChildIds ?? [], affectedContracts: question.affectedContracts ?? [], pendingQuestionId: question.questionId, recordedAt: now() }
      : cur.reassessment
    return { ...cur, mode: question.kind === 'delivery-reassessment' ? cur.mode : 'split-proposal', sourceRefs: question.sourceRefs ?? cur.sourceRefs,
      activeDraft: { manifest: question.manifest, digest: question.digest, revision: question.revision },
      pendingQuestion: { questionId: question.questionId, kind: question.kind, stageName: question.stageName ?? null, stepName: question.stepName ?? null, project: cur.project, parentId: question.parentId, revision: question.revision, digest: question.digest, createdAt: now(),
        masterAlternativeShown: question.masterAlternativeShown === true,
        masterAlternativeSummary: typeof question.masterAlternativeSummary === 'string' ? question.masterAlternativeSummary : null,
        masterAlternativeCardPresented: typeof question.masterAlternativeCardPresented === 'boolean' ? question.masterAlternativeCardPresented : null },
      reassessment, maxSeenRevision: Math.max(cur.maxSeenRevision, question.revision) }
  } })
}

/** 首次同步提案生成账本（单目标零落盘由调用方判定；有提案才写）。 */
export function initLedgerFromProposal({ changeDir, specBase, project, changeId, sourceRefs }) {
  return writeLedger({ changeDir, specBase, project, changeId, mutate: (cur) => ({ ...cur, sourceRefs: sourceRefs ?? cur.sourceRefs }) })
}

/**
 * 步骤 3 CAS 失配恢复：先无 B 锁经 C inspectMasterRevision 对账（覆 pending 与 active 两态；缺回执须持证据补写），
 * 再取 B 锁核验身份后回填：账本已推进到更高修订且基线不同 → ledger_ahead_conflict（拒绝以旧修订覆盖）。
 */
export async function reconcileHandoffWithMaster({ changeDir, cwd, specBase, changeId, parentId, revision, digest, masterSubmitter = null, moduleUrl, project: projectArg = null }) {
  const project = projectArg ?? resolveCanonicalProjectIdentity({ cwd, specBase })
  const contract = await loadMasterContract({ masterSubmitter, moduleUrl })
  if (!contract.present) return { ok: false, state: 'no_master_contract', errors: ['master_absent'] }
  const pre = readBoundaryLedger(changeDir)
  const snapshot = pre ? identityOf(pre) : null
  // D-014@v1：对账前置核验——旧回执只能证明历史批准，不能证明当前提案/身份/批准载荷仍一致。
  // 提案缺失、实时摘要失配、账本或 pendingManifest 身份失配、批准证据缺失/失配一律冲突，禁止经旧回执推进。
  if (pre && pre.project !== project) return { ok: false, state: 'project_identity_mismatch', errors: ['project_identity_mismatch'], detail: `账本 project=${pre.project} ≠ 当前项目 ${project}——历史账本不得充当当前运行环境身份证明` }
  const proposalNow = readProposal(changeDir)
  if (!proposalNow) return { ok: false, state: 'proposal_missing', errors: ['proposal_missing'], detail: `对账 r${revision} 需要在场 delivery-proposal.json（已删除/缺失）——禁止凭旧回执推进` }
  const liveDigest = computeManifestDigest(manifestOf(proposalNow, project, parentId, revision))
  // 允许的并发冲突形态：账本已有更高修订的并发草案/待确认问题（步骤 ③ CAS 失配现场），当前提案反映新草案——
  // 以 handoff.pendingManifest/基线清单为 r<revision> 载体对账并保留并发草案；无并发草案时的提案摘要失配属禁止恢复类。
  // 并发草案载体必须与当前提案内容吻合（按草案自身 revision 重算摘要，而非目标 revision）
  const draftLiveDigest = pre?.activeDraft ? computeManifestDigest(manifestOf(proposalNow, project, parentId, pre.activeDraft.revision)) : null
  const concurrentDraft = pre?.activeDraft && Number(pre.activeDraft.revision) > Number(revision) && draftLiveDigest === pre.activeDraft.digest
  const rejectedDraft = isRejectedDraft(pre, proposalNow, { project, parentId })
  if (liveDigest !== digest && !concurrentDraft && !rejectedDraft) return { ok: false, state: 'digest_mismatch', errors: ['digest_mismatch'], detail: `提案实时摘要 ${liveDigest.slice(0, 8)} ≠ 对账目标 ${digest.slice(0, 8)}（提案已被修改且无匹配的并发草案/已拒草案载体）——禁止凭旧回执推进` }
  const evidence = approvalEvidenceOf(pre, revision, digest, pre?.handoff?.pendingApproval)
  if (!evidence) return { ok: false, state: 'approval_evidence_missing', errors: ['approval_evidence_missing'], detail: `账本无 revision=${revision} 的原始批准证据——禁止凭旧回执推进` }
  if (evidence.project !== project || evidence.parentId !== parentId || evidence.revision !== revision || evidence.digest !== digest) return { ok: false, state: 'approval_evidence_mismatch', errors: ['approval_evidence_mismatch'], detail: `批准证据身份失配（project/parentId/revision/digest）——禁止凭旧回执推进` }
  // 清单载体只认与对账 (revision, digest) 吻合且重算摘要一致者：步骤 ① 记账的 handoff.pendingManifest 或已记录基线；否则 manifest_unavailable
  const pmOk = pre?.handoff?.status === 'pending_c_apply' && pre.handoff.digest === digest && pre.handoff.pendingManifest?.revision === revision && computeManifestDigest(pre.handoff.pendingManifest) === digest
  const bmOk = pre?.baseline?.digest === digest && pre.baseline.revision === revision && pre.baseline.manifest && computeManifestDigest(pre.baseline.manifest) === digest
  const manifest = pmOk ? pre.handoff.pendingManifest : (bmOk ? pre.baseline.manifest : null)
  let r
  try { r = await handToMaster(contract, { project, parentId, revision, digest, manifest, evidence: approvalEvidenceOf(pre, revision, digest, pre?.handoff?.pendingApproval), specBase, submitOnNotFound: false }) } catch (e) { return { ok: false, state: e.code || 'master_contract_incompatible', errors: [e.code || 'master_contract_incompatible'] } }
  if (!r.ok) return { ok: false, state: r.state ?? r.errors[0], errors: r.errors }
  const outcome = await withStrictLock(lockSpec(specBase, project, changeId), () => {
    const cur = readBoundaryLedger(changeDir)
    if (!cur) throw new BoundaryError('boundary_file_corrupted', '账本在对账期间消失')
    // 跨锁交接身份核验（D-012@v1）：跨 C inspect 调用期间账本关键身份字段变化 → 拒绝以旧结果覆盖（fail-closed，附变化字段）。
    // 版本字段（currentRevision/baseline/maxSeenRevision）语义由下方分支精确判定（ledger_ahead_conflict / 同版异摘要 / maxSeen 取 max 合并），此处校验其余交接身份。
    if (snapshot) {
      const changedAll = identityDiff(snapshot, identityOf(cur))
      const critical = changedAll.filter((k) => !['currentRevision', 'maxSeenRevision', 'baselineRevision', 'baselineDigest'].includes(k))
      if (critical.length > 0) return { conflict: 'revision_conflict', detail: `对账期间账本交接身份已变化（${critical.join('、')}）——拒绝以旧结果覆盖` }
    }
    if (cur.currentRevision > revision) {
      if (cur.baseline?.digest !== digest) return { conflict: 'ledger_ahead_conflict', currentRevision: cur.currentRevision }
      const next = { ...cur, handoff: { status: 'submitted_to_master', revision, digest, approvalRef: r.approvalRef }, decisions: [...cur.decisions, { questionId: null, revision, digest, outcome: 'reconciled', reason: `步骤 3 CAS 失配对账恢复（C 侧 ${r.status}）`, recordedAt: now() }] }
      assertDeliveryLedgerConsistency(next, 'reconcile:already-ahead')
      writeAtomicSync(ledgerPath(changeDir), JSON.stringify(next, null, 2) + '\n')
      return { next }
    }
    if (cur.currentRevision === revision) {
      if (cur.baseline?.digest !== digest) return { conflict: 'revision_conflict', detail: `同 revision=${revision} 不同摘要：账本 ${String(cur.baseline?.digest).slice(0, 8)} ≠ 对账 ${digest.slice(0, 8)}` }
      const next = { ...cur, handoff: { status: 'submitted_to_master', revision, digest, approvalRef: r.approvalRef }, decisions: [...cur.decisions, { questionId: null, revision, digest, outcome: 'reconciled', reason: `步骤 3 CAS 失配对账恢复（C 侧 ${r.status}）`, recordedAt: now() }] }
      assertDeliveryLedgerConsistency(next, 'reconcile:same-revision')
      writeAtomicSync(ledgerPath(changeDir), JSON.stringify(next, null, 2) + '\n')
      return { next }
    }
    // cur.currentRevision < revision：安全推进（取 max 不回退）；并发草案/问题保留，仅清除与对账修订身份相同者
    if (!manifest) return { conflict: 'manifest_unavailable', detail: `账本无 revision=${revision} 的清单载体（pendingManifest/baseline 均不匹配）——拒绝写入摘要与清单不一致的空壳基线，请重新确认后经 approveDelivery 交接` }
    const approvedQ = cur.pendingQuestion?.revision === revision && cur.pendingQuestion?.digest === digest ? { questionId: cur.pendingQuestion.questionId, revision, digest } : null
    const kept = preserveConcurrentDraft(cur, approvedQ, revision, r.maxSeenRevision)
    const baseManifest = manifest
    const next = { ...cur, mode: 'split-approved', baseline: { manifest: baseManifest, digest, revision }, currentRevision: revision, maxSeenRevision: kept.maxSeen,
      activeDraft: kept.activeDraft, pendingQuestion: kept.pendingQuestion, reassessment: kept.reassessment,
      handoff: { status: 'submitted_to_master', revision, digest, approvalRef: r.approvalRef },
      decisions: [...cur.decisions, { questionId: approvedQ?.questionId ?? null, revision, digest, outcome: 'reconciled', reason: `步骤 3 CAS 失配对账恢复（C 侧 ${r.status}）`, recordedAt: now() }] }
    assertDeliveryLedgerConsistency(next, 'reconcile:advance')
    writeAtomicSync(ledgerPath(changeDir), JSON.stringify(next, null, 2) + '\n')
    return { next }
  })
  if (outcome.conflict) return { ok: false, state: outcome.conflict, errors: [outcome.conflict], detail: outcome.detail, currentRevision: outcome.currentRevision }
  return { ok: true, state: r.state, status: r.status, approvalRef: r.approvalRef, maxSeenRevision: outcome.next.maxSeenRevision, handoffStatus: outcome.next.handoff.status }
}

/**
 * 接入 C 后迁移 pending_c_apply（D-015@v1：四形态 C 恢复 + 并发草案旧批准恢复）：
 *  - 严格核验旧批准载荷：账本/pendingManifest 项目身份一致、pendingManifest 自身摘要自洽且 revision 吻合、
 *    批准证据（pendingApproval / 有效 approved decision）project/revision/digest/parentId 吻合、账本状态一致；
 *    任何失配在调用 C 前拒绝（旧批准不得授权新版）。
 *  - 允许的并发冲突形态：当前提案恰是账本登记的更高修订并发草案（activeDraft.revision > h.revision 且实时摘要吻合，
 *    reassessment 问题绑定一致）——此时用 handoff.pendingManifest（旧已批准清单）提交旧修订，绝不读新草案内容；
 *    无此合法载体的提案摘要失配仍硬阻断 digest_or_project_mismatch。
 *  - C 侧四形态：not_found → 持旧批准证据 submit（expectedRevision=activeRevision）；pending_match 缺回执 → 重提交补写；
 *    pending_match 有回执 → 幂等 already_submitted；active_match → 幂等 already_applied（缺回执由 handToMaster 判损坏）。
 *  - 迁移成功保留并发草案/待确认问题/复评态与旧 baseline，重取 B 锁核验交接身份——变化即 revision_conflict 拒绝旧结果覆盖。
 */
export async function tryMigratePendingHandoff({ changeDir, cwd, specBase, changeId, parentId, masterSubmitter = null, moduleUrl, project: projectArg = null }) {
  const project = projectArg ?? resolveCanonicalProjectIdentity({ cwd, specBase })
  const cur = readBoundaryLedger(changeDir)
  if (!cur || cur.handoff?.status !== 'pending_c_apply') return { ok: true, migrated: false, reason: 'not_pending' }
  const h = cur.handoff, proposal = readProposal(changeDir)
  const stateIssues = deliveryStateIssues(cur)
  const projectMismatch = cur.project !== project || (h.pendingManifest?.project ?? null) !== project
  const manifestMismatch = !h.pendingManifest || h.pendingManifest.revision !== h.revision || computeManifestDigest(h.pendingManifest) !== h.digest
  if (projectMismatch || manifestMismatch || stateIssues.length > 0) {
    return { ok: false, migrated: false, errors: ['digest_or_project_mismatch'], detail: `handoff.project=${h.pendingManifest?.project} live=${project} stateIssues=${stateIssues.join('；') || '无'} pendingManifest=${manifestMismatch ? '失配/缺失' : '吻合'}` }
  }
  const evidence = approvalEvidenceOf(cur, h.revision, h.digest, cur.handoff?.pendingApproval)
  if (!evidence) {
    const badPending = cur.handoff?.pendingApproval && (cur.handoff.pendingApproval.revision !== h.revision || cur.handoff.pendingApproval.digest !== h.digest)
    if (badPending) return { ok: false, migrated: false, errors: ['approval_evidence_mismatch'], state: 'approval_evidence_mismatch', detail: `handoff.pendingApproval 与目标 r${h.revision} revision/digest 失配——禁止恢复` }
    return { ok: false, migrated: false, errors: ['approval_evidence_missing'], state: 'approval_evidence_missing', detail: `账本无 r${h.revision} 的原始批准证据——禁止恢复` }
  }
  if (evidence.project !== project || evidence.parentId !== parentId || evidence.revision !== h.revision || evidence.digest !== h.digest) {
    return { ok: false, migrated: false, errors: ['approval_evidence_mismatch'], state: 'approval_evidence_mismatch', detail: `批准证据身份/版本/摘要失配（project=${evidence.project} parentId=${evidence.parentId} revision=${evidence.revision} digest=${String(evidence.digest).slice(0, 8)}）——禁止恢复` }
  }
  if (cur.baseline && (cur.baseline.revision !== h.revision || cur.baseline.digest !== h.digest)) {
    return { ok: false, migrated: false, errors: ['ledger_ahead_conflict'], detail: `账本已推进到 r${cur.baseline.revision}（摘要 ${String(cur.baseline.digest).slice(0, 8)}）——禁止以旧 r${h.revision} 结果覆盖` }
  }
  const liveDigest = proposal ? computeManifestDigest(manifestOf(proposal, project, parentId, h.revision)) : null
  const draft = cur.activeDraft ?? null
  const rejectedDraft = isRejectedDraft(cur, proposal, { project, parentId })
  const concurrentDraft = !!draft && !!proposal && Number(draft.revision) > Number(h.revision)
    && computeManifestDigest(manifestOf(proposal, project, parentId, draft.revision)) === draft.digest
    && cur.pendingQuestion?.kind === 'delivery-reassessment'
    && cur.pendingQuestion?.revision === draft.revision && cur.pendingQuestion?.digest === draft.digest
  if (!proposal || (liveDigest !== h.digest && !concurrentDraft && !rejectedDraft)) {
    return { ok: false, migrated: false, errors: ['digest_or_project_mismatch'], detail: `handoff.digest=${h.digest} live=${liveDigest}（提案已被修改且无匹配的并发草案/已拒草案载体）` }
  }
  const contract = await loadMasterContract({ masterSubmitter, moduleUrl })
  if (!contract.present) return { ok: true, migrated: false, reason: 'master_absent' }
  const snapshot = identityOf(cur)
  let r
  try { r = await handToMaster(contract, { project, parentId, revision: h.revision, digest: h.digest, manifest: h.pendingManifest, evidence, specBase }) } catch (e) { return { ok: false, migrated: false, errors: [e.code || 'master_contract_incompatible'], state: e.code || 'master_contract_incompatible' } }
  if (!r.ok) return { ok: false, migrated: false, errors: r.errors, state: r.state, maxSeenRevision: r.maxSeenRevision }
  const outcome = await withStrictLock(lockSpec(specBase, project, changeId), () => {
    const c2 = readBoundaryLedger(changeDir)
    if (!c2) throw new BoundaryError('boundary_file_corrupted', '账本在迁移期间消失')
    const changed = identityDiff(snapshot, identityOf(c2))
    if (changed.length) return { conflict: changed }
    const nn = { ...c2, mode: 'split-approved', baseline: { manifest: h.pendingManifest, digest: h.digest, revision: h.revision },
      currentRevision: Math.max(c2.currentRevision, h.revision), maxSeenRevision: Math.max(c2.maxSeenRevision, r.maxSeenRevision, h.revision),
      handoff: { status: 'submitted_to_master', revision: h.revision, digest: h.digest, approvalRef: r.approvalRef },
      decisions: [...c2.decisions, { questionId: null, revision: h.revision, digest: h.digest, outcome: 'migrated_to_master', reason: `pending_c_apply 迁移（C 侧 ${r.state}/${r.status}${concurrentDraft ? '；并发草案保留' : ''}${rejectedDraft ? '；已拒草案保留' : ''}）`, recordedAt: now() }] }
    assertDeliveryLedgerConsistency(nn, 'tryMigratePendingHandoff')
    writeAtomicSync(ledgerPath(changeDir), JSON.stringify(nn, null, 2) + '\n')
    return { next: nn }
  })
  if (outcome.conflict) return { ok: false, migrated: false, errors: ['revision_conflict'], detail: `迁移期间账本已变化（${outcome.conflict.join('、')}）——拒绝以旧 r${h.revision} 结果覆盖，请重跑迁移或经 reconcileHandoffWithMaster 对账` }
  const oldRevisionActive = r.state === 'active_match' || r.status === 'already_applied'
  return { ok: true, migrated: true, status: r.status, state: r.state, oldRevisionActive, concurrentDraft, handoffStatus: outcome.next.handoff.status, maxSeenRevision: outcome.next.maxSeenRevision, approvalRef: r.approvalRef }
}

/** 只读查询旧修订在 C 侧的形态（D-015@v1：已交接旧修订 pending 时阻止新修订确认；仅复用 inspectMasterRevision 契约）。 */
export async function inspectHandoffRevision({ project, parentId, revision, digest, specBase, masterSubmitter = null, moduleUrl }) {
  const contract = await loadMasterContract({ masterSubmitter, moduleUrl })
  if (!contract.present) return { present: false, ok: true, state: 'no_master_contract', activeRevision: 0, pendingRevision: null, approvalRef: null, errors: [] }
  const insp = validateInspect(await contract.submitter.inspectMasterRevision({ project, parentId, revision, digest, specBase }))
  if (!insp.ok) return { present: true, ...insp, errors: [insp.errorCode || 'inspect_failed'] }
  return { present: true, ...insp, errors: [] }
}

export { LockError }
