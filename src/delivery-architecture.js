/**
 * delivery-architecture.js — 整体交付架构评估证据块纯函数（2026-12-21-master-delivery-boundary-routing task-01 / FR-01）。
 *
 * 事故溯源（2026-12-21-micro-flow-protocol）：Agent 先把后续期登记 deferred、落
 * `single-change-with-triage`（children 空），再仅对剩余 in-scope 项评 MASTER 三条件——落盘产物
 * 全程结构合法、既有审查全 pass，但没有任何一步要求先对「完整原始范围的交付单元集合」做交付单元
 * 识别与 MASTER 必要性评估。三道防线（提示词顺序 / 结构校验 / 独立审查与盲测）均未覆盖
 * 「防 deferred 绕过 MASTER 评估」方向。
 *
 * 职责（design.md Phase 1；纯函数零 I/O；ESM 无环——禁止 import src/run/shared.js）：
 *   - `validateArchitectureAssessment(proposal)`：items 含 deferred/cancelled 时要求证据块在场并校验
 *     形态；全 in-scope/split-child 且无块 → ok；块在场则只校验形态（不报缺块）。
 *   - `renderMasterAlternative(assessment)`：`masterAlternative.viable === true` 时返回
 *     「MASTER 备选（已评估可行）」固定格式文本块，否则 null（D-002@v1 信息展示型——非审批）。
 *   - 证据块不进 canonicalizeManifest 7 字段白名单、不参与 computeManifestDigest（存量摘要零影响）。
 *   - `deferrals[].kind` 四枚举只作留痕口径，不参与任何路由 / 门禁 / 选道判定（D-006@v1）。
 */
export const LIFECYCLE_VALUES = Object.freeze(['shared', 'distinct'])
export const PHASE_SPLIT_KINDS = Object.freeze(['implementation', 'delivery', 'none'])
export const DEFERRAL_KINDS = Object.freeze(['committed-followup', 'excluded', 'optional-vision', 'data-dependent'])

/** 规范化标量（与 src/delivery-canonical.js:68 同款：null/undefined/空白串归 null，CRLF/CR → LF，非字符串原样）。 */
function normScalar(v) {
  if (v === undefined || v === null) return null
  if (typeof v === 'string') {
    const s = v.replace(/\r\n?/g, '\n').trim()
    return s === '' ? null : s
  }
  return v
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * 整体交付架构评估证据块结构校验（纯函数，零 I/O）。
 * @param {{ sourceRefs?: Array, items?: Array, architectureAssessment?: object|null }} proposal
 * @returns {{ ok: boolean, errors: string[], assessment: object|null }}
 */
export function validateArchitectureAssessment(proposal) {
  const errors = []
  const p = isPlainObject(proposal) ? proposal : {}
  const items = Array.isArray(p.items) ? p.items : []
  const sourceRefs = Array.isArray(p.sourceRefs) ? p.sourceRefs : []
  const a = p.architectureAssessment
  const needsEvidence = items.some((it) => {
    const d = normScalar(it?.disposition)
    return d === 'deferred' || d === 'cancelled'
  })
  if (a === undefined || a === null) {
    if (needsEvidence) errors.push('architecture_assessment_missing：items 含 deferred/cancelled 交付项时必须提供 architectureAssessment（交付单元识别 / MASTER 必要性 / 分期类型 / MASTER 备选 / 延期四分类）')
    return { ok: errors.length === 0, errors, assessment: null }
  }
  if (!isPlainObject(a)) {
    errors.push('architecture_assessment_missing：architectureAssessment 须为对象')
    return { ok: false, errors, assessment: null }
  }

  // 交付单元识别：sourceRef 须覆盖全部 sourceRefs id 各恰一条（漏 / 重复均报；覆盖判定按 id 集合）。
  const units = Array.isArray(a.deliveryUnits) ? a.deliveryUnits : []
  const seenRefs = new Map()
  for (const u of units) {
    const sr = normScalar(u?.sourceRef)
    if (sr !== null) seenRefs.set(String(sr), (seenRefs.get(String(sr)) ?? 0) + 1)
    if (typeof u?.independentValue !== 'boolean' || typeof u?.governanceNeed !== 'boolean' || !LIFECYCLE_VALUES.includes(normScalar(u?.lifecycle))) {
      errors.push(`delivery_unit_field_invalid：deliveryUnits 条目（sourceRef=${sr ?? '缺失'}）须含 boolean 的 independentValue/governanceNeed 与 shared|distinct 的 lifecycle`)
    }
  }
  const refIds = sourceRefs.map((r) => normScalar(r?.id)).filter((x) => x !== null).map(String)
  const missing = refIds.filter((id) => !seenRefs.has(id))
  const dup = [...seenRefs.entries()].filter(([, n]) => n > 1).map(([id]) => id)
  if (missing.length > 0 || dup.length > 0) {
    errors.push(`delivery_units_incomplete：deliveryUnits 须覆盖全部 sourceRefs id 各恰一条（缺 ${missing.join('、') || '无'}；重复 ${dup.join('、') || '无'}）`)
  }

  // MASTER 编排必要性：required 严格 boolean + rationale 非空（不计入用户裁决）。
  const mn = a.masterNecessity
  if (!isPlainObject(mn) || typeof mn.required !== 'boolean' || normScalar(mn.rationale) === null) {
    errors.push('master_necessity_invalid：masterNecessity 须含 boolean 的 required 与非空 rationale')
  }
  if (!PHASE_SPLIT_KINDS.includes(normScalar(a.phaseSplitKind))) {
    errors.push('phase_split_kind_invalid：phaseSplitKind 须为 implementation | delivery | none')
  }

  // MASTER 备选判定：viable 严格 boolean（字符串 "true" 会让渲染条件 === true 静默不展示，D-012@v1）；
  // summary 无论 viable 取值均非空（D-001@v2）；required=true 与 viable=false 自相矛盾（D-012@v1）。
  const ma = a.masterAlternative
  if (!isPlainObject(ma) || typeof ma.viable !== 'boolean' || normScalar(ma.summary) === null) {
    errors.push('master_alternative_invalid：masterAlternative 须含 boolean 的 viable 与非空 summary（true 写拆分收益与保持单变更的具体问题，false 写不可行原因）')
  }
  if (isPlainObject(mn) && mn.required === true && isPlainObject(ma) && ma.viable === false) {
    errors.push('master_alternative_contradiction：masterNecessity.required=true 与 masterAlternative.viable=false 自相矛盾（Agent 判 MASTER 必要却声明备选不可行，须二选一）')
  }

  // 延期四分类：每个 deferred 项在 deferrals 恰一条；kind 四枚举；committed-followup 必带 trigger。
  const deferredIds = items.filter((it) => normScalar(it?.disposition) === 'deferred').map((it) => String(it?.id ?? '')).filter(Boolean)
  const deferrals = Array.isArray(a.deferrals) ? a.deferrals : []
  const byItem = new Map()
  for (const d of deferrals) {
    const itemId = normScalar(d?.itemId)
    if (itemId !== null) byItem.set(String(itemId), (byItem.get(String(itemId)) ?? 0) + 1)
    const kind = normScalar(d?.kind)
    if (!DEFERRAL_KINDS.includes(kind)) {
      errors.push(`deferral_kind_invalid：deferrals 条目（itemId=${itemId ?? '缺失'}）kind 须为 ${DEFERRAL_KINDS.join('|')}`)
    } else if (kind === 'committed-followup' && normScalar(d?.trigger) === null) {
      errors.push(`deferral_trigger_missing：committed-followup 条目（itemId=${itemId ?? '缺失'}）须写 trigger（重新评估 / 立项触发条件）`)
    }
  }
  const deferredSet = new Set(deferredIds)
  const extra = [...byItem.keys()].filter((id) => !deferredSet.has(id))
  const missingDef = deferredIds.filter((id) => !byItem.has(id))
  const dupDef = [...byItem.entries()].filter(([, n]) => n > 1).map(([id]) => id)
  if (missingDef.length > 0 || dupDef.length > 0 || extra.length > 0) {
    errors.push(`deferral_mapping_incomplete：每个 deferred 项须在 deferrals 恰一条（缺 ${missingDef.join('、') || '无'}；重复 ${dupDef.join('、') || '无'}；指向非 deferred ${extra.join('、') || '无'}）`)
  }

  return { ok: errors.length === 0, errors, assessment: a }
}

/**
 * MASTER 备选渲染（D-002@v1 信息展示型）：`masterAlternative.viable === true` 时输出固定格式文本块
 * ——标题「MASTER 备选（已评估可行）」+ summary + 改提案指引；`viable !== true` 或 summary 空 → null。
 * 仅信息展示——受控选项与裁决解析零改动，不构成审批。
 */
export function renderMasterAlternative(assessment) {
  const ma = isPlainObject(assessment) ? assessment.masterAlternative : null
  if (!isPlainObject(ma) || ma.viable !== true) return null
  const summary = normScalar(ma.summary)
  if (summary === null) return null
  return [
    '## MASTER 备选（已评估可行）',
    summary,
    '想走 MASTER：让 Agent 把提案改为 split-proposal 后重新确认（改即换摘要，旧回答自动失效）。',
  ].join('\n')
}
