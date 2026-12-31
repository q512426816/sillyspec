/**
 * review-fingerprint.js — 评审内容指纹（2026-12-30-review-fingerprint-idempotency FR-01）
 *
 * 背景：评审派发/过期/复用的「是否需要重评」判定此前用冻结指纹（risk-recheck.patchFingerprint，含
 * change-patch.json 的 savedAt / head）+ 任务书全文哈希 + HEAD 派生 materialKey——重冻结（savedAt
 * 变）或他侧提交（HEAD 变）都会换派发 ID 并判「评审过期」，形成「重验 → 重冻结 → 重评」循环。
 *
 * 本模块定义「评审内容指纹」= 8 个白名单内容字段的规范化哈希（只随评审员实际会看的材料变化）：
 *   patch              主仓交付补丁正文（change.patch 文本）
 *   outerPatches       外仓交付补丁正文（scopeAudit.repos[].patch 正文，按 key 排序）
 *   baseline           基线 commit（change-patch.json baseline；相关基线内容）
 *   design             设计契约（design.md 全文）
 *   requirements       需求契约（requirements.md 全文）
 *   risk               风险画像（computeSpecDependencyBasis.riskProfileSha）
 *   reviewRequirements 评审要求（lane + 探针行 + 原始需求输入文本）
 *   deps               相关依赖（computeDepsFingerprint 依赖清单指纹）
 * 排除：savedAt、change-patch.json head、派发 ID/代次、任务书纯格式（评审对象 head 行/派发一致性行/
 * 路径行/预算行）。冻结指纹（risk-recheck.patchFingerprint，含 savedAt/head）保持原严格语义不动
 * （审计/风险复核/归档完整性继续用它），两者不可互相替代。
 */
import { createHash } from 'node:crypto'

export const REVIEW_CONTENT_FP_VERSION = 1

/** 同一内容指纹被自动判失效（superseded/expired，非显式重派）累计达此次数后停止自动派发。 */
export const MAX_SAME_CONTENT_AUTO_DISPATCH = 2

export const REVIEW_CONTENT_FIELD_LABELS = Object.freeze({
  patch: '交付补丁正文',
  outerPatches: '外仓交付补丁正文',
  baseline: '基线内容',
  design: '设计契约',
  requirements: '需求契约',
  risk: '风险画像',
  reviewRequirements: '评审要求',
  deps: '相关依赖',
})

const normalizeLf = (s) => String(s ?? '').replace(/\r\n/g, '\n')
const sha256Text = (s) => createHash('sha256').update(typeof s === 'string' ? normalizeLf(s) : JSON.stringify(s), 'utf8').digest('hex')

/** 规范化「评审要求」：只取 lane / 探针行 / 原始需求输入文本（排除渲染文案/head/预算/路径行）。 */
function normalizeReviewRequirements(req) {
  if (!req || typeof req !== 'object') return null
  const lane = typeof req.lane === 'string' && req.lane ? req.lane : null
  const probeLines = Array.isArray(req.probeLines)
    ? req.probeLines.map((x) => normalizeLf(String(x ?? '')).trim()).filter(Boolean).sort()
    : []
  const originalInput = typeof req.originalInput === 'string' ? normalizeLf(req.originalInput) : ''
  if (lane == null && probeLines.length === 0 && !originalInput) return null
  return { lane, probeLines, originalInputSha: originalInput ? sha256Text(originalInput) : null }
}

/** 规范化外仓补丁列表（按 key 排序的 { key, contentSha, degraded }；仅正文内容）。 */
function normalizeOuterPatches(changePatchMeta) {
  const meta = changePatchMeta && typeof changePatchMeta === 'object' ? changePatchMeta : null
  const repos = meta && meta.scopeAudit && Array.isArray(meta.scopeAudit.repos) ? meta.scopeAudit.repos : []
  return repos
    .filter((r) => r && r.key !== 'main')
    .map((r) => ({
      key: r.key ?? null,
      contentSha: typeof r.patch === 'string' && r.patch.length > 0 ? sha256Text(r.patch) : null,
      degraded: Boolean(r.degraded),
    }))
    .sort((a, b) => String(a.key).localeCompare(String(b.key)))
}

function normalizeBaseline(changePatchMeta) {
  const meta = changePatchMeta && typeof changePatchMeta === 'object' ? changePatchMeta : null
  const b = meta && typeof meta.baseline === 'string' ? meta.baseline.trim() : ''
  return b || null
}

/**
 * 计算评审内容指纹。
 * @param {{
 *   change?: string, designText?: string, requirementsText?: string,
 *   patchText?: string, changePatchMeta?: object|null,
 *   riskProfileSha?: string|null,
 *   reviewRequirements?: { lane?: string|null, probeLines?: string[]|null, originalInput?: string|null }|null,
 *   depsHash?: string|null,
 * }} parts
 * @returns {{ fingerprint: string, fields: Record<string, string|null>, normalized: object }}
 */
export function computeReviewContentFingerprint({
  change = '',
  designText = '',
  requirementsText = '',
  patchText = '',
  changePatchMeta = null,
  riskProfileSha = null,
  reviewRequirements = null,
  depsHash = null,
} = {}) {
  const reqNorm = normalizeReviewRequirements(reviewRequirements)
  const outer = normalizeOuterPatches(changePatchMeta)
  const baseline = normalizeBaseline(changePatchMeta)
  const patch = typeof patchText === 'string' && patchText.length > 0 ? sha256Text(patchText) : null
  const fields = {
    patch,
    outerPatches: outer.length > 0 ? sha256Text(outer) : null,
    baseline,
    design: sha256Text(normalizeLf(designText)),
    requirements: sha256Text(normalizeLf(requirementsText)),
    risk: typeof riskProfileSha === 'string' && riskProfileSha ? riskProfileSha : null,
    reviewRequirements: reqNorm ? sha256Text(reqNorm) : null,
    deps: typeof depsHash === 'string' && depsHash ? depsHash : null,
  }
  const normalized = { v: REVIEW_CONTENT_FP_VERSION, change: String(change || ''), fields }
  return { fingerprint: sha256Text(JSON.stringify(normalized)), fields, normalized }
}

/**
 * 字段差异：返回变化字段（含旧值/新值）与未变化字段列表（稳定顺序按标签表键序）。
 * @returns {{ changes: Array<{field:string,label:string,before:string|null,after:string|null}>, unchanged: Array<{field:string,label:string}> }}
 */
export function diffReviewContentFields(prevFields, nextFields) {
  const prev = prevFields && typeof prevFields === 'object' ? prevFields : {}
  const next = nextFields && typeof nextFields === 'object' ? nextFields : {}
  const changes = []
  const unchanged = []
  for (const k of Object.keys(REVIEW_CONTENT_FIELD_LABELS)) {
    const a = prev[k] ?? null
    const b = next[k] ?? null
    if (String(a ?? '') !== String(b ?? '')) {
      changes.push({ field: k, label: REVIEW_CONTENT_FIELD_LABELS[k], before: a, after: b })
    } else {
      unchanged.push({ field: k, label: REVIEW_CONTENT_FIELD_LABELS[k] })
    }
  }
  return { changes, unchanged }
}

/** 差异展示用短摘要（旧值/新值）。 */
export function shortContentHash(v) {
  if (v == null || v === '') return '—'
  const s = String(v)
  return s.length > 12 ? s.slice(0, 12) : s
}

/**
 * 渲染字段差异文案：有变化列变化字段（旧值→新值）+ 未变化列表；无变化输出「评审结果可复用」说明。
 */
export function renderReviewContentDiff(prevFields, nextFields) {
  const { changes, unchanged } = diffReviewContentFields(prevFields, nextFields)
  if (changes.length === 0) {
    const list = unchanged.map((u) => `${u.label}未变化`)
    return `评审结果可复用：${list.length > 0 ? list.join(' / ') : '评审内容未变化'}；冻结时间已更新不影响评审有效性`
  }
  const parts = changes.map((c) => `${c.label}（${shortContentHash(c.before)} → ${shortContentHash(c.after)}）`)
  return `评审内容变化字段：${parts.join('、')}${unchanged.length > 0 ? `；未变化：${unchanged.map((u) => u.label).join('、')}` : ''}`
}

export default {
  REVIEW_CONTENT_FP_VERSION,
  MAX_SAME_CONTENT_AUTO_DISPATCH,
  REVIEW_CONTENT_FIELD_LABELS,
  computeReviewContentFingerprint,
  diffReviewContentFields,
  shortContentHash,
  renderReviewContentDiff,
}
