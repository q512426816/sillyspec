/**
 * flow-validity.js — 统一只读有效性判定与依赖分量哈希单一源
 * （2026-12-30-closure-no-rework-on-declaration-drift FR-01 / FR-03）。
 *
 * 背景：flow status 不校验 spec 基线（漂移无预警）、flow done 前置门在未重批前就把
 * spec_approved 置 false 并清空 acceptance/review_dispatch、验收与评审派发各自判断失效。
 * 本模块提供唯一只读评估入口 evaluateSpecValidity（status / next / flow done 共用）与
 * 依赖分量哈希 computeSpecDependencyBasis（验收适用性、approve 选择性失效共用）：
 *   - 分列「历史批准（批准时间/通道）/ 当前有效性 / 变化原因」；
 *   - 纯只读零写盘（不改 flow-state、不隔离 review.json）；
 *   - v2 / legacy / 非 v3 走兼容分支（不判 v3 基线，沿用既有语义）；micro 按 tasks 头部块
 *     与 micro_anchor 基线判漂移。
 */
import { readFileSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import { createHash } from 'node:crypto'
import { splitDesignBlocks, validateSpecBaselineIntegrity, computeSupplementDigest } from './flow-draft.js'
import { resolveDeclaredDeliveryFace } from './change-list.js'
import { parseRiskTriage, computeEffectiveRelevant } from './risk-triage.js'
import { parseEntryTable } from './entry-table.js'
import { buildMicroSpecBaseline } from './flow-micro.js'

/** design 受管声明块标题（保留在基线中不可改删；不参与契约分量哈希）。 */
export const DECLARATION_HEADING = '## 文件变更清单'

const normalizeLf = (s) => String(s ?? '').replace(/\r\n/g, '\n')

/** 归一 LF 后取 sha256（与 flow.js sha256Text 同口径）。 */
export function sha256Hex(text) {
  return createHash('sha256').update(normalizeLf(text), 'utf8').digest('hex')
}

function readTextSafe(path) {
  try { return readFileSync(path, 'utf8') } catch { return '' }
}

function safeJson(v) {
  try { return JSON.stringify(v) } catch { return '' }
}

/** 协议代别：micro / v3 / v2 / legacy（缺省 legacy 兼容存量）。 */
export function protocolOf(st) {
  const s = st || {}
  if (s.mode === 'micro') return 'micro'
  if (s.doc_protocol === 'v3') return 'v3'
  if (s.doc_protocol === 'v2') return 'v2'
  return 'legacy'
}

/**
 * 当前声明路径集合（design 文件变更清单 ∪ micro scope），走既有单一源
 * resolveDeclaredDeliveryFace（剥 NEW:、正斜杠归一、滤 .sillyspec/）。
 * @returns {string[]}
 */
export function declaredPathsOf({ changeDir, st = null } = {}) {
  if (!changeDir) return []
  try {
    return resolveDeclaredDeliveryFace({ changeDir, st }).paths
  } catch { return [] }
}

/**
 * 依赖分量哈希（FR-03）：行为/清单/验收清单/风险画像/需求绑定各自的稳定摘要。
 * 依赖分量变更 = 依赖结果（验收选择、评审、风险复核）失效判定的唯一依据。
 * @param {{ changeDir: string, st?: object|null, designText?: string, requirementsText?: string }} args
 * @returns {{
 *   protocol: string, designSha: string, contractSha: string, declarationBlockSha: string|null,
 *   scopeSha: string, inventorySha: string, riskProfileSha: string, requirementsSha: string,
 *   declaredPaths: string[], supplementedDigest: string
 * }}
 */
export function computeSpecDependencyBasis({ changeDir, st = null, designText = undefined, requirementsText = undefined } = {}) {
  const state = st || {}
  const protocol = protocolOf(state)
  const dText = designText !== undefined ? normalizeLf(designText) : (changeDir ? readTextSafe(join(changeDir, 'design.md')) : '')
  const rText = requirementsText !== undefined ? normalizeLf(requirementsText) : (changeDir ? readTextSafe(join(changeDir, 'requirements.md')) : '')
  let split = { blocks: {}, order: [] }
  try { split = splitDesignBlocks(dText) } catch { /* 损坏文本按空块 */ }
  const contractParts = []
  for (const k of Array.isArray(split.order) ? split.order : []) {
    if (k === DECLARATION_HEADING) continue
    contractParts.push([k, split.blocks[k] ?? null])
  }
  const contractSha = sha256Hex(safeJson(contractParts))
  const declarationBlockSha = Object.prototype.hasOwnProperty.call(split.blocks, DECLARATION_HEADING)
    ? split.blocks[DECLARATION_HEADING]
    : null
  const declaredPaths = declaredPathsOf({ changeDir, st: state })
  const scopeSha = sha256Hex(safeJson([...new Set(declaredPaths)].sort()))
  let inventoryRows = []
  try {
    const t = parseEntryTable(dText)
    inventoryRows = (t.rows || []).map((r) => ({
      entry: r.entry, behavior: r.behavior, certainty: r.certainty, basis: r.basis, counterparty: r.counterparty,
    }))
  } catch { /* 入口表不可解析按空清单 */ }
  const inventorySha = sha256Hex(safeJson(inventoryRows))
  let riskProfileSha = sha256Hex('')
  try {
    const triage = parseRiskTriage(dText)
    const supplemented = Array.isArray(state.risk_recheck?.supplemented) ? state.risk_recheck.supplemented : []
    const effective = computeEffectiveRelevant({ triage, supplemented })
    const rows = (triage.rows || []).map((r) => ({ key: r.key, relevant: r.relevant, basis: r.basis }))
    riskProfileSha = sha256Hex(safeJson({ rows, shorthand: triage.shorthand === true, effective }))
  } catch { /* 风险自判不可解析 */ }
  const requirementsSha = sha256Hex(rText)
  let supplementedDigest = sha256Hex('[]')
  try {
    supplementedDigest = computeSupplementDigest({ designText: dText, specBaseline: state.spec_baseline, designQuestions: [] }).digest
  } catch { /* 补答摘要失败按固定空摘要 */ }
  return {
    protocol,
    designSha: sha256Hex(dText),
    contractSha,
    declarationBlockSha,
    scopeSha,
    inventorySha,
    riskProfileSha,
    requirementsSha,
    declaredPaths,
    supplementedDigest,
  }
}

function evidenceCheckOf({ acceptance, basisStored, cwd = null }) {
  if (!acceptance || acceptance.mode !== 'agent') return []
  const reasons = []
  const ev = typeof acceptance.evidence === 'string' ? acceptance.evidence : ''
  if (!ev) return [{ code: 'agent_evidence_missing', detail: 'agent 验收缺少证据路径' }]
  if (!basisStored || !basisStored.evidenceSha256) {
    return [{ code: 'agent_evidence_unverifiable', detail: 'agent 验收未记录证据摘要（fail-closed，需重新确认验收）' }]
  }
  let evPath = ev
  if (!isAbsolute(evPath)) {
    const base = cwd || process.env.SILLYSPEC_REPO_CWD || process.cwd()
    evPath = join(base, ev)
  }
  let sha = null
  try { sha = createHash('sha256').update(readFileSync(evPath)).digest('hex') } catch { sha = null }
  if (sha == null) reasons.push({ code: 'agent_evidence_unreadable', detail: `agent 验收证据文件不可读：${ev}` })
  else if (sha !== basisStored.evidenceSha256) reasons.push({ code: 'agent_evidence_changed', detail: 'agent 验收证据内容已变化（输入不一致）' })
  return reasons
}

/**
 * 验收选择当前适用性判定（FR-03）：
 * 行为（contractSha / inventorySha）、清单（scopeSha）、授权范围（mode 等）未变 → 仍适用；
 * agent 模式另须证据文件内容摘要与记录一致。旧档无 basis → legacy（沿用既有语义）。
 * @returns {{ recorded: boolean, applicable: boolean, state: 'none'|'legacy'|'applicable'|'stale', reasons: Array<{code:string,detail:string}> }}
 */
export function evaluateAcceptanceApplicability({ st = null, basisNow = null, cwd = null } = {}) {
  const a = st && st.acceptance ? st.acceptance : null
  if (!a) return { recorded: false, applicable: false, state: 'none', reasons: [] }
  const b = a.basis
  if (!basisNow || !b || typeof b !== 'object') return { recorded: true, applicable: true, state: 'legacy', reasons: [] }
  const reasons = []
  if (b.contractSha !== basisNow.contractSha) reasons.push({ code: 'behavior_changed', detail: '行为/契约受管块内容已变化（contractSha 不一致）' })
  if (b.inventorySha !== basisNow.inventorySha) reasons.push({ code: 'inventory_changed', detail: '验收清单已变化（inventorySha 不一致）' })
  if (b.scopeSha !== basisNow.scopeSha) reasons.push({ code: 'scope_changed', detail: '批准声明文件清单范围已变化（scopeSha 不一致）' })
  if (b.riskProfileSha !== basisNow.riskProfileSha) reasons.push({ code: 'risk_changed', detail: '风险画像已变化（riskProfileSha 不一致）' })
  reasons.push(...evidenceCheckOf({ acceptance: a, basisStored: b, cwd }))
  const applicable = reasons.length === 0
  return { recorded: true, applicable, state: applicable ? 'applicable' : 'stale', reasons }
}

/**
 * 统一只读有效性判定（FR-01 / FR-03）：status / next / flow done 前置门共用。
 * 纯只读零写盘；返回值同时给出历史批准、当前有效性、变化原因、依赖适用性与唯一下一操作。
 * @param {{ changeDir: string, change?: string|null, st?: object|null, cwd?: string|null, designQuestions?: Array, nowMs?: number }} args
 */
export function evaluateSpecValidity({ changeDir, change = null, st = null, cwd = null, designQuestions = [], nowMs = undefined } = {}) {
  const state = st || {}
  const protocol = protocolOf(state)
  const changeName = change || (changeDir ? basename(String(changeDir).replace(/[\\/]+$/, '')) : '')
  const designText = changeDir ? readTextSafe(join(changeDir, 'design.md')) : ''
  const guidelines = Array.isArray(designQuestions) ? designQuestions : []

  const historicallyApproved = state.spec_approved === true || state.autopilot === true
  const rejectedPending = state.spec_rejected === true && !state.spec_rejected_superseded_at
  // 2026-12-29-minimum-sufficient-routing（D-017@v1 用户正式裁决）：micro 免规格审批——正常 micro（未升档）
  // 不走 spec 批准门（仅核 micro 基线漂移）；升档后（escalated_from_micro）或 v3 仍须批准。
  const microExempt = protocol === 'micro' && !state.escalated_from_micro
  const channel = state.autopilot === true
    ? 'autopilot'
    : (state.spec_approved_channel ? String(state.spec_approved_channel) : (state.spec_approved === true ? 'unattested-legacy' : 'none'))
  const approval = {
    historicallyApproved,
    approvedAt: state.spec_approved_at || null,
    approvedBy: state.spec_approved_by || null,
    channel,
    rejected: rejectedPending,
    baselinePresent: Boolean(state.spec_baseline),
    baselineRecordedAt: state.spec_baseline?.recorded_at || null,
    baselineCount: Array.isArray(state.spec_baseline_history) ? state.spec_baseline_history.length + (state.spec_baseline ? 1 : 0) : (state.spec_baseline ? 1 : 0),
  }

  const reasons = []
  if (rejectedPending) {
    reasons.push({ code: 'spec_rejected', detail: 'spec 断点被拒绝且未翻越（拒绝优先于历史 autopilot）' })
  } else if (!historicallyApproved && !microExempt) {
    reasons.push({ code: 'spec_not_approved', detail: '未批准（动笔前先过断点①：用 AskUserQuestion 呈请批准 → flow approve）' })
  }

  let microDrift = false
  if (!rejectedPending && historicallyApproved && protocol === 'v3') {
    const sb = state.spec_baseline
    if (sb && sb.blocks && typeof sb.blocks === 'object') {
      const integ = validateSpecBaselineIntegrity({ designText, specBaseline: sb, designQuestions: guidelines })
      for (const v of Array.isArray(integ.violations) ? integ.violations : []) {
        const s = String(v)
        let code = 'spec_baseline_invalid'
        if (s.includes('块缺失')) code = 'spec_baseline_block_missing'
        else if (s.includes('块被修改')) code = s.includes(DECLARATION_HEADING) ? 'declaration_changed' : 'spec_baseline_block_modified'
        else if (s.includes('顺序被重排')) code = 'spec_baseline_block_reordered'
        else if (s.includes('新增维度节位置非法')) code = 'spec_baseline_block_misplaced'
        else if (s.includes('新增非法块')) code = 'spec_baseline_invalid_block'
        else if (s.includes('未登记补答')) code = 'supplement_unregistered'
        else if (s.includes('重复受管标题')) code = 'spec_baseline_duplicate_heading'
        else if (s.includes('spec_baseline 缺失')) code = 'spec_baseline_missing'
        reasons.push({ code, detail: s })
      }
    }
  }
  if (!rejectedPending && protocol === 'micro') {
    const sb = state.spec_baseline
    if (!sb) {
      microDrift = true
      reasons.push({ code: 'micro_baseline_missing', detail: 'micro spec_baseline 缺失（已批准态基线不在场——疑似手改，fail-closed）' })
    } else {
      try {
        const tasksMd = changeDir ? readTextSafe(join(changeDir, 'tasks.md')) : ''
        const now = buildMicroSpecBaseline({ tasksMd, microAnchor: state.micro_anchor || {}, by: 'guard', source: 'guard' })
        if (sb.tasks_head_sha256 !== now.tasks_head_sha256 || sb.anchor_sha256 !== now.anchor_sha256) {
          microDrift = true
          reasons.push({ code: 'micro_baseline_drift', detail: 'micro spec_baseline 漂移（tasks.md 头部块或 micro_anchor 被改动）' })
        }
      } catch (e) {
        microDrift = true
        reasons.push({ code: 'micro_baseline_unreadable', detail: `micro 基线校验失败：${(e && e.message) || e}` })
      }
    }
  }

  const valid = reasons.length === 0
  let stateLabel = 'valid'
  if (!valid) {
    if (rejectedPending) stateLabel = 'rejected'
    else if (!historicallyApproved && !microExempt) stateLabel = 'unapproved'
    else stateLabel = 'drifted'
  } else if (state.autopilot === true && state.spec_approved !== true) {
    stateLabel = 'autopilot_valid'
  }

  const basisNow = computeSpecDependencyBasis({ changeDir, st: state, designText })
  const driftReasons = reasons.filter((r) => r.code !== 'spec_not_approved' && r.code !== 'spec_rejected')
  let supplement = { changed: false, digest: null, registeredDigest: null, keys: [] }
  if (protocol === 'v3' && state.spec_baseline?.blocks) {
    try {
      const suppNow = computeSupplementDigest({ designText, specBaseline: state.spec_baseline, designQuestions: guidelines })
      const stored = state.risk_recheck?.supplemented_digest
      supplement = {
        changed: stored != null ? stored !== suppNow.digest : suppNow.keys.length > 0,
        digest: suppNow.digest,
        registeredDigest: stored ?? null,
        keys: suppNow.keys || [],
      }
    } catch { /* 补答摘要失败按未变 */ }
  }

  const acceptance = evaluateAcceptanceApplicability({ st: state, basisNow, cwd })
  const rd = state.review_dispatch && typeof state.review_dispatch === 'object' ? state.review_dispatch : null
  const now = typeof nowMs === 'number' ? nowMs : Date.now()
  let reviewStale = false
  const reviewStaleReasons = []
  if (rd && rd.id) {
    if (rd.design_sha256 && rd.design_sha256 !== basisNow.designSha) { reviewStale = true; reviewStaleReasons.push('design 摘要已变化（派发后 design 被修改）') }
    if (rd.expires_at) {
      const exp = Date.parse(rd.expires_at)
      if (Number.isFinite(exp) && exp <= now) { reviewStale = true; reviewStaleReasons.push('派发已过期') }
    }
    if (rd.state && rd.state !== 'active') {
      const consumedAndDone = rd.state === 'consumed' && state.substeps?.review === 'done'
      if (!consumedAndDone) { reviewStale = true; reviewStaleReasons.push(`派发状态=${rd.state}`) }
    }
  }
  const review = {
    recorded: state.substeps?.review === 'done' || Boolean(state.review_binding),
    binding: state.review_binding && typeof state.review_binding === 'object'
      ? { kind: state.review_binding.review_kind || null, dispatchId: state.review_binding.dispatch_id || null, verdict: state.review_binding.review_verdict || null }
      : null,
    dispatch: rd && rd.id
      ? { id: rd.id, state: rd.state || 'active', generation: rd.generation ?? 0, issuedAt: rd.issued_at || null, expiresAt: rd.expires_at || null, stale: reviewStale, staleReasons: reviewStaleReasons }
      : null,
  }

  let nextAction = null
  if (!valid) {
    // 2026-12-30-micro-escalation-precheck-recovery FR-04：升档态恢复路径与 next/resume_command 一致——
    // 用户确认通道显式 --user-confirmed；已拒绝升档时说明已停止（不自动归档），仅用户重新决定才可再批。
    if (state.escalated_from_micro) {
      nextAction = {
        description: rejectedPending
          ? '升档已被用户拒绝——已停止（不自动归档）；仅用户重新决定后才可显式确认'
          : '按当前正文重新批准并确认升档（用户确认后；agent 不得代批）',
        command: changeName ? `sillyspec flow approve --change ${changeName} --user-confirmed` : 'sillyspec flow approve --change <名> --user-confirmed',
        requiresUser: true,
      }
    } else if (protocol === 'micro' && !state.escalated_from_micro) {
      // 2026-12-31-merge-leftover-fixes：未升档 micro 免审批（D-017@v1）——漂移恢复入口是 flow start 重入重锚，不是 flow approve
      nextAction = {
        description: 'Micro 基线漂移——运行 flow start 重入重锚后重跑 flow done（Micro 免审批）',
        command: changeName ? `sillyspec flow start --change ${changeName}` : 'sillyspec flow start --change <名>',
        requiresUser: false,
      }
    } else {
      nextAction = {
        description: '按当前正文重新批准 spec 变更（用户确认后；agent 不得代批）',
        command: changeName ? `sillyspec flow approve --change ${changeName}` : 'sillyspec flow approve --change <名>',
        requiresUser: true,
      }
    }
  }

  return {
    protocol,
    change: changeName || null,
    approval,
    current: { valid, state: stateLabel, reasons },
    drift: {
      drifted: stateLabel === 'drifted',
      reasons: driftReasons,
      declarationChanged: reasons.some((r) => r.code === 'declaration_changed'),
      microDrift,
      supplement,
    },
    basis: basisNow,
    dependencies: { acceptance, review },
    nextAction,
    legacy: protocol === 'v3' || protocol === 'micro' ? false : true,
  }
}

/**
 * 重新批准 / 补答内容变化时的依赖失效计划（FR-03）：按分量比较决定哪些子步失效，
 * 替代「全量清空」。旧档无 dependency_basis → legacyFallback（沿用旧全量失效兼容）。
 * @param {{ st?: object|null, oldBasis?: object|null, newBasis?: object|null, cwd?: string|null }} args
 * @returns {{
 *   legacyFallback: boolean, contractChanged: boolean, riskChanged: boolean, designChanged: boolean,
 *   acceptanceAction: 'none'|'carry_over'|'invalidate', acceptanceApplicable: boolean,
 *   acceptanceReasons: Array<{code:string,detail:string}>, invalidated: string[],
 *   clearRiskState: boolean, clearReview: boolean,
 * }}
 */
export function planReapprovalInvalidation({ st = null, oldBasis = null, newBasis = null, cwd = null } = {}) {
  const state = st || {}
  if (!oldBasis || !newBasis) {
    const invalidated = ['artifacts', 'contract', 'acceptance', 'risk-recheck', 'review']
    return {
      legacyFallback: true,
      contractChanged: true,
      riskChanged: true,
      designChanged: true,
      acceptanceAction: state.acceptance ? 'invalidate' : 'none',
      acceptanceApplicable: false,
      acceptanceReasons: [{ code: 'basis_missing', detail: '旧依赖分量缺失，按全量失效兼容' }],
      invalidated,
      clearRiskState: true,
      clearReview: true,
    }
  }
  const contractChanged = oldBasis.contractSha !== newBasis.contractSha
    || oldBasis.requirementsSha !== newBasis.requirementsSha
  const riskChanged = oldBasis.riskProfileSha !== newBasis.riskProfileSha
  const designChanged = oldBasis.designSha !== newBasis.designSha
  let acc = { recorded: false, applicable: false, state: 'none', reasons: [] }
  if (state.acceptance) acc = evaluateAcceptanceApplicability({ st: state, basisNow: newBasis, cwd })
  const acceptanceApplicable = Boolean(state.acceptance && acc.applicable)
  const invalidated = []
  if (contractChanged) invalidated.push('artifacts', 'contract')
  if (contractChanged || riskChanged) invalidated.push('risk-recheck')
  if (state.acceptance && !acceptanceApplicable) invalidated.push('acceptance')
  if (designChanged) invalidated.push('review')
  return {
    legacyFallback: false,
    contractChanged,
    riskChanged,
    designChanged,
    acceptanceAction: !state.acceptance ? 'none' : (acceptanceApplicable ? 'carry_over' : 'invalidate'),
    acceptanceApplicable,
    acceptanceReasons: acc.reasons || [],
    invalidated,
    clearRiskState: contractChanged || riskChanged,
    clearReview: designChanged,
  }
}

/**
 * 文本渲染辅助（单一源，status / precheck 共用）：历史批准行 + 当前有效性行 + 原因行。
 * 既有 `spec 批准：…` 行由调用方保留（兼容既有测试/脚本），本函数只产出增量行。
 * @returns {{ historyLine: string|null, currentLine: string, reasonLines: string[] }}
 */
export function renderValidityLines(validity) {
  if (!validity || typeof validity !== 'object') return { historyLine: null, currentLine: '', reasonLines: [] }
  const a = validity.approval || {}
  const cur = validity.current || { valid: false, state: 'unapproved', reasons: [] }
  const historyLine = a.historicallyApproved
    ? `   历史批准：✅ 已批准（channel=${a.channel || '?'}${a.approvedAt ? `，at=${a.approvedAt}` : ''}${a.approvedBy ? `，by=${a.approvedBy}` : ''}；基线${a.baselinePresent ? `在场（${a.baselineRecordedAt || '未记时'}）` : '缺失'}）`
    : `   历史批准：⬜ 未批准（拒绝优先于历史 autopilot${a.rejected ? '；当前存在未翻越拒绝' : ''}）`
  let currentLine
  if (cur.valid) {
    currentLine = cur.state === 'autopilot_valid'
      ? '   当前有效性：✅ 有效（autopilot 显式豁免）'
      : '   当前有效性：✅ 有效（正文与批准基线一致）'
  } else if (cur.state === 'drifted') {
    currentLine = `   当前有效性：❌ 已漂移（历史批准与当前正文不一致，需重新批准）`
  } else if (cur.state === 'rejected') {
    currentLine = '   当前有效性：❌ 无效（spec 断点被拒绝且未翻越）'
  } else {
    currentLine = '   当前有效性：⬜ 未批准（动笔前先过断点①）'
  }
  const reasonLines = []
  for (const r of Array.isArray(cur.reasons) ? cur.reasons : []) {
    if (r.code === 'spec_not_approved') continue
    reasonLines.push(`     · 变化原因：${r.detail}（${r.code}）`)
  }
  if (validity.drift && validity.drift.supplement && validity.drift.supplement.changed) {
    reasonLines.push(`     · 补答内容变化：${(validity.drift.supplement.keys || []).join('、') || '无'}（依赖结果需按分量重验）`)
  }
  if (validity.dependencies && validity.dependencies.acceptance && validity.dependencies.acceptance.recorded) {
    const acc = validity.dependencies.acceptance
    if (acc.state === 'stale') {
      for (const r of acc.reasons || []) reasonLines.push(`     · 验收选择当前不适用：${r.detail}（${r.code}）`)
    }
  }
  if (validity.nextAction) reasonLines.push(`   → 下一操作：${validity.nextAction.description}：${validity.nextAction.command}`)
  return { historyLine, currentLine, reasonLines }
}

export default {
  DECLARATION_HEADING,
  sha256Hex,
  protocolOf,
  declaredPathsOf,
  computeSpecDependencyBasis,
  evaluateAcceptanceApplicability,
  evaluateSpecValidity,
  planReapprovalInvalidation,
  renderValidityLines,
}
