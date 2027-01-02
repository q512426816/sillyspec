/**
 * knowledge-contract-sample.js — 契约样本构造（v1-draft 知识条目 / 模块索引事件 + v1-locked 证据 / 差异兼容样本）
 *
 * 纯函数（零 fs）：CLI 层读归档决策原文 / 蒸馏产物 / 模块 changelog 行 / verify_plan / 真实 git blob 后传入，
 * 本模块构造契约样本 JSON（2026-12-28-mm-t1-contract-data-format：扩 evidence 与 diff 兼容样本，D-005~D-010）。
 *   knowledge-entry: uid / kind / domain / version / status / title / summary / change / origin_id / supersedes / anchor / body_ref
 *   module-index-event: project / module / change / date / summary / target_uid
 *   evidence（契约 §4.1，snake_case，字段序即序列化序）：kind / change / repo / name / command / exit_code /
 *     status / output_sha256 / sources / required / dedup_key / anchors{baseline,head,patch_sha256} /
 *     meta{plan_hash,anchor_hash,checks_config_hash,deps_hash}
 *   diff op（契约 §4.2，与 computeSpecOps 真实输出同形）：op / path / new_path / hash / content / base_version / mtime
 * 样本由 CLI 真实输出固化，MUST NOT 手写；v1-draft 样本恒为历史层，MUST NOT 标 v1-locked。
 */
import { createHash } from 'node:crypto'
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

// ── v1-locked 证据 / 差异兼容样本（2026-12-28-mm-t1-contract-data-format，契约 §4.1 / §4.2 / §6）──

/** 差异 op 规范排序的枚举序：rename < update < delete < add（契约 §4.2）。 */
const DIFF_OP_ORDER = { rename: 0, update: 1, delete: 2, add: 3 }

/** 未知字段样本的确定性扩展字段名与取值（契约 §4.2「未知字段」兼容语义：消费方 MUST 忽略）。 */
export const UNKNOWN_FIELD_NAME = 'x_contract_ext'
export const UNKNOWN_FIELD_VALUE = 'v1-deterministic-extension'

/** SHA-256 十六进制小写 hex（64 位，契约 §3 摘要口径）。 */
export function sha256Hex(content) {
  return createHash('sha256').update(content).digest('hex')
}

/**
 * 规范排序 diff ops（纯函数，不改入参）：(path 码点升序, op 枚举序 rename<update<delete<add)。
 * path 比较用 UTF-8 字节序（== Unicode 码点序，跨 Node / Python / TS 一致；不使用 localeCompare）。
 * @param {Array<object>} ops computeSpecOps 真输出
 * @returns {Array<object>} 规范排序后的新数组
 */
export function canonicalSortDiffOps(ops) {
  const list = Array.isArray(ops) ? [...ops] : []
  return list.sort((a, b) => {
    const pa = Buffer.from(String(a && a.path != null ? a.path : ''), 'utf8')
    const pb = Buffer.from(String(b && b.path != null ? b.path : ''), 'utf8')
    const cmp = Buffer.compare(pa, pb)
    if (cmp !== 0) return cmp
    return (DIFF_OP_ORDER[a && a.op] ?? 99) - (DIFF_OP_ORDER[b && b.op] ?? 99)
  })
}

/**
 * 由真实 verify_plan 证据项 + git 锚构造证据记录样本（纯函数，契约 §4.1）。
 * 字段序即序列化序；本机字段（cwd / logPath / durationMs / presetStatus）MUST NOT 进入记录。
 * @param {{ change: string, repo?: string, verifyItem: object, meta?: object|null, anchors?: object|null }} args
 *   verifyItem 为 verify_plan.items[] 真实项（camelCase 原形），meta 为 verify_plan.meta，anchors 为 git 锚
 */
export function buildEvidenceSample({ change, repo, verifyItem, meta, anchors }) {
  const item = verifyItem || {}
  const a = anchors || {}
  const m = meta || null
  return {
    kind: 'verification',
    change: change || null,
    repo: repo || item.repo || 'main',
    name: item.name ?? null,
    command: item.command ?? null,
    exit_code: item.exitCode ?? null,
    status: item.status ?? null,
    output_sha256: item.outputSha256 ?? null,
    sources: Array.isArray(item.sources) ? [...item.sources] : [],
    required: !!item.required,
    dedup_key: item.dedupKey ?? null,
    anchors: {
      baseline: a.baseline ?? null,
      head: a.head ?? null,
      patch_sha256: a.patch_sha256 ?? null,
    },
    meta: m ? {
      plan_hash: m.planHash ?? null,
      anchor_hash: m.anchorHash ?? null,
      checks_config_hash: m.checksConfigHash ?? null,
      deps_hash: m.depsHash ?? null,
    } : null,
  }
}

/**
 * 由 computeSpecOps 真实输出构造 delete / rename / retry / unknown-field 四形态兼容样本（纯函数，契约 §4.2）。
 * - delete：真实 op 中 op=delete 的子集（规范排序）
 * - rename：真实 op 中 op=rename 的子集（规范排序）
 * - retry：全量真实 op 规范排序（同输入重算字节一致的幂等重放基线）
 * - unknownField：在规范排序首个真实 op 上附加确定性未知扩展字段（已知字段投影不变）
 * @param {{ ops: Array<object> }} args
 * @returns {{ delete: Array<object>, rename: Array<object>, retry: Array<object>, unknownField: Array<object> }}
 */
export function buildDiffSamplesFromOps({ ops }) {
  const sorted = canonicalSortDiffOps(ops)
  const del = sorted.filter((o) => o && o.op === 'delete')
  const ren = sorted.filter((o) => o && o.op === 'rename')
  const unknownField = sorted.length > 0
    ? [{ ...sorted[0], [UNKNOWN_FIELD_NAME]: UNKNOWN_FIELD_VALUE }]
    : []
  return { delete: del, rename: ren, retry: sorted, unknownField }
}

/**
 * SHA-256 清单摘要（纯函数，契约 §6）：
 * files[{path, sha256}] 按 path 码点升序 → aggregate = sha256(按序「path<TAB>sha256<LF>」行拼接)。
 * SHA256SUMS.json 自身不入 files / aggregate（调用方只传 7 个样本）。
 * @param {Array<{path: string, sha256: string}>} files
 * @returns {{ version: string, algorithm: string, files: Array<{path: string, sha256: string}>, aggregate: string }}
 */
export function sha256DigestManifest(files) {
  const entries = (Array.isArray(files) ? files : []).map((f) => ({
    path: String(f && f.path != null ? f.path : ''),
    sha256: String(f && f.sha256 != null ? f.sha256 : ''),
  }))
  entries.sort((a, b) => Buffer.compare(Buffer.from(a.path, 'utf8'), Buffer.from(b.path, 'utf8')))
  const h = createHash('sha256')
  for (const e of entries) h.update(`${e.path}\t${e.sha256}\n`, 'utf8')
  return { version: 'v1', algorithm: 'sha256', files: entries, aggregate: h.digest('hex') }
}

// ── knowledge-dual-read 双读补缺样本（2026-12-28-mm-t5-knowledge-gap，D-003@v1）──
// 独立样本组 docs/sillyspec/contracts/samples/knowledge-dual-read/ 的纯函数构造器；
// 样本由 CLI 真实输出固化（MUST NOT 手写），不改 v1-locked 已冻结 7 样本与清单。

/**
 * 未知字段往返样本：真实 knowledge-entry 样本尾部注入确定性未知字段 x_contract_ext（已知字段序不变）。
 * 消费方 MUST 忽略未知字段并按已知字段投影还原（契约 §4.2「未知字段」兼容语义）。
 * @param {{ entrySample: object }} args 真实 knowledge-entry 样本（buildKnowledgeEntrySample 输出）
 * @returns {object} 字段序 = 原样本字段序 + 尾部 [UNKNOWN_FIELD_NAME]: UNKNOWN_FIELD_VALUE
 */
export function buildUnknownFieldRoundtripSample({ entrySample }) {
  if (!entrySample || typeof entrySample !== 'object' || Array.isArray(entrySample)) {
    throw new Error('unknown-field-roundtrip: entrySample 必须是真实 knowledge-entry 样本对象')
  }
  return { ...entrySample, [UNKNOWN_FIELD_NAME]: UNKNOWN_FIELD_VALUE }
}

/**
 * 同名不同源样本：两条真实同名不同源 knowledge-entry 成对输出（同 title、不同 uid）。
 * @param {{ entries: Array<object> }} args 两条真实 knowledge-entry 样本
 * @returns {Array<object>} [条目一, 条目二]（保持入参序）
 */
export function buildSameNameDiffSourceSample({ entries }) {
  const list = Array.isArray(entries) ? entries : []
  if (list.length !== 2 || !list[0] || !list[1] || typeof list[0] !== 'object' || typeof list[1] !== 'object') {
    throw new Error('same-name-diff-source: 需要两条真实 knowledge-entry 样本')
  }
  const [a, b] = list
  if (!a.title || a.title !== b.title) throw new Error('same-name-diff-source: 两条条目必须同 title（同名）')
  if (a.uid === b.uid) throw new Error('same-name-diff-source: 两条条目 uid 必须不同（不同源）')
  return [a, b]
}

/**
 * 同键异摘要样本：两条同 (project, module, change) 键、不同 summary 的 module-index-event 成对输出。
 * @param {{ events: Array<object> }} args 两条 module-index-event 样本
 * @returns {Array<object>} [事件一, 事件二]（保持入参序）
 */
export function buildSameKeyDiffSummarySample({ events }) {
  const list = Array.isArray(events) ? events : []
  if (list.length !== 2 || !list[0] || !list[1] || typeof list[0] !== 'object' || typeof list[1] !== 'object') {
    throw new Error('same-key-diff-summary: 需要两条 module-index-event 样本')
  }
  const [a, b] = list
  const keyOf = (e) => JSON.stringify([e.project, e.module, e.change])
  if (keyOf(a) !== keyOf(b)) throw new Error('same-key-diff-summary: 两条事件必须同 (project, module, change) 键')
  if (a.summary === b.summary) throw new Error('same-key-diff-summary: 两条事件 summary 必须不同（异摘要）')
  return [a, b]
}
