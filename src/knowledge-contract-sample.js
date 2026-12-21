/**
 * knowledge-contract-sample.js — 契约 v1-draft 样本构造（2026-12-14-sillyspec-c1-c3-knowledge task-08）
 *
 * 纯函数（零 fs）：CLI 层读归档决策原文 / 蒸馏产物 / 模块 changelog 行后传入，本模块构造契约样本 JSON。
 * 设计依据：D-010@v1（主本 docs/sillyspec/spec-sync-contract-data-format.md 与样本落 docs/sillyspec/contracts/samples/v1-draft/）、
 * design.md 样本字段集：
 *   knowledge-entry: uid / kind / domain / version / status / title / summary / change / origin_id / supersedes / anchor / body_ref
 *   module-index-event: project / module / change / date / summary / target_uid
 * 样本由 CLI 真实输出固化，MUST NOT 手写；状态恒为 v1-draft（未锁定）。
 */
import { splitKnowledgeSections } from './decision-distill.js'
import { buildGlobalUidFindAllRegex } from './knowledge-id.js'

const fieldOf = (lines, labels) => {
  for (const l of lines || []) {
    for (const label of labels) {
      const m = new RegExp(`^${label}[：:]\\s*(.*)$`).exec(l)
      if (m) return m[1].trim()
    }
  }
  return null
}

/**
 * 从蒸馏条目节段 + 归档原始决策文本构造 knowledge-entry 样本（纯函数）。
 * @param {{ section: object, rawDecisionsText?: string, knowledgeFile: string, projectPrefix?: string }} args
 *   knowledgeFile 为 relative to specBase 的路径，如 `knowledge/decisions/unmapped.md`
 */
export function buildKnowledgeEntrySample({ section, rawDecisionsText = '', knowledgeFile, projectPrefix = '.sillyspec' }) {
  const lines = section.lines || []
  const kind = /^FR-/.test(section.number) ? 'fr' : 'decision'
  const rel = String(knowledgeFile || '').replace(/\\/g, '/')
  const dm = /\/(?:decisions|fr)\/([^/]+)\.md$/.exec(`/${rel}`)
  const domain = dm ? dm[1] : null
  const version = Number.isFinite(section.version) ? section.version : null
  const uid = kind === 'decision' ? (section.id || `${section.number}@v${section.version}`) : section.number
  const status = fieldOf(lines, ['状态']) || 'active'
  const summary = fieldOf(lines, ['理由', '摘要', '场景正文']) || ''
  const anchorRaw = fieldOf(lines, ['锚点'])
  const anchor = anchorRaw && anchorRaw !== '未记录' ? anchorRaw : null
  // supersedes：蒸馏条目字段优先；归档原始决策（`- supersedes: ...`）兜底
  let supersedes = []
  const distSup = fieldOf(lines, ['supersedes'])
  if (distSup) supersedes = distSup.split(/[,，、]/).map((s) => s.trim()).filter(Boolean)
  if (supersedes.length === 0 && rawDecisionsText) {
    const raw = splitKnowledgeSections(String(rawDecisionsText)).sections
    const rawSec = raw.find((s) => s.id === section.origin || s.number === section.origin || s.change === section.change) || null
    if (rawSec) {
      const rs = fieldOf(rawSec.lines, ['- supersedes', 'supersedes'])
      if (rs) supersedes = rs.split(/[,，、]/).map((s) => s.trim()).filter(Boolean)
    }
  }
  return {
    uid,
    kind,
    domain,
    version,
    status,
    title: section.title || '',
    summary,
    change: section.change || null,
    origin_id: section.origin || null,
    supersedes,
    anchor,
    body_ref: `${String(projectPrefix || '.sillyspec').replace(/\\/g, '/')}/${rel}#${uid}`,
  }
}

/**
 * 从模块卡 changelog 行构造 module-index-event 样本（纯函数）。
 * 支持表格行 `| date | change | summary |` 与列表行 `- change | summary`。
 * @param {{ project: string, module: string, line: string }} args
 */
export function buildModuleIndexEventSample({ project, module, line }) {
  const raw = String(line || '').trim()
  let date = null, change = null, summary = ''
  if (raw.startsWith('|')) {
    const cells = raw.slice(1, -1).split('|').map((c) => c.trim())
    // 表头/分隔行不匹配
    if (cells.length >= 3) {
      date = /^\d{4}-\d{2}-\d{2}$/.test(cells[0]) ? cells[0] : null
      change = cells[1] || null
      summary = cells.slice(2).join(' | ')
    }
  } else {
    const m = /^-\s*(\S+)\s*\|\s*(.+)$/.exec(raw)
    if (m) { change = m[1]; summary = m[2].trim() }
  }
  if (!change) throw new Error(`module-index-event: 无法解析 changelog 行「${raw.slice(0, 80)}」`)
  if (!date) {
    const dm = /^(\d{4}-\d{2}-\d{2})-/.exec(change)
    date = dm ? dm[1] : null
  }
  const uids = summary.match(buildGlobalUidFindAllRegex())
  return {
    project: project || null,
    module: module || null,
    change,
    date,
    summary,
    target_uid: uids && uids.length > 0 ? uids[0] : null,
  }
}

export default { buildKnowledgeEntrySample, buildModuleIndexEventSample }
