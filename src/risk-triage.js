/**
 * risk-triage.js — 轻量道 v3 风险自判表解析（Layer 0 叶模块，零仓内 import）。
 * 单一源：RISK_DIMENSIONS（四维度规范目录）、parseRiskTriage、computeEffectiveRelevant。
 */
export const RISK_DIMENSIONS = [
  { key: 'contract', heading: '接口契约' },
  { key: 'boundaries', heading: '边界与并发（盲维四问——每问必答，答不了即设计缺口）' },
  { key: 'risks', heading: '风险与死路' },
  { key: 'entries', heading: '入口与边界' },
]

const DIM_ALIASES = {
  contract: ['接口契约', 'contract', '接口'],
  boundaries: ['边界与并发', '边界并发', '盲维四问', 'boundaries', '边界与并发（盲维四问——每问必答，答不了即设计缺口）'],
  risks: ['风险与死路', '风险', 'risks'],
  entries: ['入口与边界', '入口', 'entries'],
}

function dimByLabel(label) {
  const t = String(label || '').trim().replace(/[*`]/g, '')
  for (const d of RISK_DIMENSIONS) {
    if (t === d.heading || DIM_ALIASES[d.key].some((a) => t === a || t.includes(a))) return d
  }
  return null
}

/** 标签 → 维度 key（别名等价识别单源；章节标题如「边界与并发」「接口契约（含契约草案）」同样适用）。 */
export function dimensionKeyOfLabel(label) {
  const d = dimByLabel(label)
  return d ? d.key : null
}

function splitTableRow(line) {
  const t = String(line || '').trim()
  if (!t.startsWith('|')) return null
  const parts = t.replace(/^\|/, '').replace(/\|$/, '').split('|').map((s) => s.trim())
  if (parts.length < 3) return null
  if (parts.every((p) => /^:?-{2,}:?$/.test(p))) return null
  return parts
}

/**
 * 解析 design.md 的「## 风险自判」节。
 * 合法形态：① 4 行维度表（维度|相关性|依据）；② 四维全不相关时单行「全部不相关：<依据>」。
 * 混用或缺失进 invalid/missing。
 */
export function parseRiskTriage(designText) {
  const text = String(designText || '').replace(/\r\n/g, '\n')
  const lines = text.split('\n')
  const start = lines.findIndex((l) => /^##\s+风险自判\s*$/.test(l.trim()))
  const rows = []
  const invalid = []
  const missing = []
  let shorthand = false
  let sharedBasis
  if (start === -1) return { rows, missing: RISK_DIMENSIONS.map((d) => d.key), invalid: ['缺少「## 风险自判」节'], shorthand: false }
  let end = lines.findIndex((l, i) => i > start && /^##\s/.test(l))
  if (end === -1) end = lines.length
  const sec = lines.slice(start + 1, end)
  const shortLine = sec.find((l) => /^\s*全部不相关\s*[：:]\s*\S/.test(l))
  const tableRows = []
  for (const line of sec) {
    const parts = splitTableRow(line)
    if (!parts) continue
    const dim = dimByLabel(parts[0])
    if (!dim) continue
    tableRows.push({ dim, rel: parts[1] || '', basis: parts[2] || '' })
  }
  const hasFilledTable = tableRows.some((r) => r.rel.trim() || r.basis.trim())
  if (shortLine) {
    if (hasFilledTable) invalid.push('风险自判简写与维度表混用无效')
    shorthand = true
    sharedBasis = String(shortLine).split(/[：:]/).slice(1).join(':').trim()
    if (!sharedBasis) invalid.push('全部不相关简写缺少共享依据')
    for (const d of RISK_DIMENSIONS) rows.push({ key: d.key, heading: d.heading, relevant: false, basis: sharedBasis })
    return { rows, missing, invalid, shorthand, sharedBasis }
  }
  const seen = new Map()
  for (const r of tableRows) {
    if (seen.has(r.dim.key)) {
      const prev = seen.get(r.dim.key)
      // 2026-12-30 FR-04：同值重复行容错（整行取值一致＝复制粘贴噪声，按一行算）；
      // 取值不一致的重复仍判无效（矛盾判断不得静默取首行）。
      if (prev.rel.trim() === r.rel.trim() && prev.basis.trim() === r.basis.trim()) continue
      invalid.push(`维度重复：${r.dim.heading}`)
      continue
    }
    seen.set(r.dim.key, r)
    const relRaw = r.rel.trim()
    let relevant = null
    if (relRaw === '相关') relevant = true
    else if (relRaw === '不相关') relevant = false
    else if (relRaw) invalid.push(`「${r.dim.heading}」相关性取值非法：${relRaw}（仅允许 相关/不相关）`)
    else invalid.push(`「${r.dim.heading}」相关性未填`)
    const basis = r.basis.trim()
    if (!basis) invalid.push(`「${r.dim.heading}」依据为空`)
    rows.push({ key: r.dim.key, heading: r.dim.heading, relevant, basis })
  }
  for (const d of RISK_DIMENSIONS) {
    if (!seen.has(d.key)) missing.push(d.key)
  }
  return { rows, missing, invalid, shorthand, sharedBasis }
}

/** effectiveRelevant = 原始判定相关 ∪ supplemented（保持 RISK_DIMENSIONS 顺序、去重）。 */
export function computeEffectiveRelevant({ triage, supplemented = [] } = {}) {
  const rel = new Set()
  for (const r of (triage && Array.isArray(triage.rows) ? triage.rows : [])) {
    if (r && r.relevant === true) rel.add(r.key)
  }
  for (const k of (Array.isArray(supplemented) ? supplemented : [])) rel.add(k)
  return RISK_DIMENSIONS.map((d) => d.key).filter((k) => rel.has(k))
}

export default { RISK_DIMENSIONS, parseRiskTriage, computeEffectiveRelevant, dimensionKeyOfLabel }
