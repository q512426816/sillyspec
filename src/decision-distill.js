/**
 * 蒸馏异态判定（2026-10-20-distill-abnormal-upgrade-fix）：needsWait 非空是唯一异态信号——
 * 与 needsWait 产出（distillIntoKnowledge）单一源同处，返回值契约变化时两处同文件可见不漂移。
 * 历史：flow done 曾内联 `res.rejected > 0 || res.needsWait > 0`——前半引用返回值不存在的字段
 * （幽灵引用恒 undefined），后半字符串与 >0 比较恒 false，「异态升厚留人工裁决」从未生效。
 * @param {{ written?: unknown[], skipped?: string|null, needsWait?: string|null }} res distillIntoKnowledge 返回值（容错 null/undefined）
 * @returns {boolean} needsWait 为非空字符串时 true
 */
export function isDistillAbnormal(res) {
  return Boolean(res && typeof res.needsWait === 'string' && res.needsWait.length > 0)
}

/**
 * decision-distill — 决策提炼纯函数（change: 2026-08-23-adopt-harness-practices，FR-02/03/04，D-007@v1）
 *
 * 职责：把变更 decisions.md 中「有实现影响」的决策幂等提炼进 knowledge/decisions/<模块域>.md，
 * 并幂等维护 knowledge/INDEX.md 的 decisions 路由行。写入责任全部在本模块——task-03（archive
 * 接线）只调用，task-04（knowledge-match）只消费，本模块不 import 它们（也不接 DB/网络）。
 *
 * 入选规则（FR-02，rejected 优先）：任意 type 的 status=rejected → rejected（留痕防复潮）；
 *   type∈{architecture,compatibility,boundary,definition,process} 且 status∈{confirmed,accepted}
 *   → implemented；type=scope 与 status=superseded 等其余组合不入选（解析保留在 entries 里）。
 * 域三级兜底（FR-03）：条目「模块域」字段优先 → 缺失按 impacts 文本中的路径与 _module-map.yaml
 *   paths/core_files 前缀匹配（moduleIndex 由调用方注入；未注入时按 knowledgeRoot 同级
 *   docs/<项目>/modules/_module-map.yaml 尽力发现）→ 仍未中归 unmapped 域。
 * 条目契约（FR-04，provides decisions_entry 八字段）：id/status/anchor/domains/last_confirmed/
 *   rationale/reject_reason/revisit_when——implemented/rejected 条目逐字落「状态：/锚点：/最近确认：/
 *   理由：」字段行（rejected 追加「否决理由：/复潮条件：」），domains 由条目所在文件
 *   decisions/<域>.md 编码（多域 = 条目扇出到多个域文件）。
 * 幂等：同 ID 同版本重写该条目段落不重复追加；@vN+1 整段替换旧版本段并注 supersedes；旧版本段
 *   散落在其他域文件时同步移除（同号全局只留最高版本；高版本已落库时迟到的低版本不降级）。
 * needsWait：rejected 条目缺否决理由/复潮条件 → 该条目不写盘，needsWait 返回缺失描述
 *   （其余条目照常提炼；步骤层把 needsWait 转 --wait 请用户裁决）。
 * 零输出：无 decisions.md 或无入选条目 → skipped 带原因，不写任何文件、不动 INDEX。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { modulePathMatches } from './modules.js'
import { basename, dirname, join, relative } from 'node:path'
import { KNOWLEDGE_STATUSES, KNOWLEDGE_TYPES } from './decision-values.js'
import { writeAtomicSync, withSyncFileLock } from './fs-atomic.js'
import { withReceipt } from './write-claims.js'
import { buildDecisionSectionRegex, buildDecisionOriginPrefixRegex, buildDecisionNumericTailScanRegex, mintHashId } from './knowledge-id.js'

// 入选集=正典单一源派生（2026-10-20-decision-caliber-unify）。历史：五类集漏选 8 条
// feasibility+accepted 决策（2026-09-11 驾驭第十二批，2026-08-08-concurrent-write-preflight
// 实证）后扩为 7 值字面集；scope 排除是刻意设计（范围裁决不入库）。现改 KNOWLEDGE_TYPES 派生
// （恰等于历史 7 值零漂移）。状态集纳入 implemented：知识库入选输出值本就是「状态：implemented」，
// 输入侧声明 implemented 却永不入选是白名单后加未同步蒸馏的遗留缺陷。
const IMPLEMENTED_TYPES = new Set(KNOWLEDGE_TYPES)
/** FR-02：implemented 入选的 status（proposed/draft/superseded 等其余状态不入选） */
const IMPLEMENTED_STATUSES = new Set(KNOWLEDGE_STATUSES)
/** 三级兜底终点域（仍不中归此；域文件由本模块自管） */
const UNMAPPED_DOMAIN = 'unmapped'
/** 旧格式容错占位值（FR-01：缺锚点/缺 headHash 不阻断） */
const NOT_RECORDED = '未记录'

/**
 * 锚点自动回填候选（2026-10-15-decision-anchor-backfill 单一源；收割端 flow-parity 与
 * 蒸馏渲染端共用）。条目正文（答案/理由散文）中的路径形态 token——「恰一个唯一」即高置信
 * 落点，返回该 token；多候选/无 token 返回 null（保守：错锚比无锚更误导 impact 查询与
 * 悬空检查）。收益率探针（2026-10-15）：恰一路径口径救 28%（本仓 174/616、平台 150/543）。
 * 过滤黑名单（存量干跑实测坏锚类）：知识治理面（.sillyspec/）、运行时面（.runtime/）、
 * 归档与变更工件（changes/、allowed_paths 段）、知识互引（knowledge/、decisions/、fr/）、
 * 消费仓坑文档目录（docs/sillyspec/）、前导 / 路径碎片、遥测日志扩展（.jsonl/.log）、
 * repo:// 跨仓协议前缀剥除。token 须带扩展名收尾（:行号 形态锚点契约原生支持）。
 * @param {string} text 条目正文拼接（答案/理由/question 等）
 * @returns {string|null}
 */
export function anchorBackfillCandidate(text) {
  const raw = String(text || '').match(/[A-Za-z0-9_\-.\\/:]+/g) || []
  const pathed = [...new Set(raw
    .map((t) => t.replace(/\\/g, '/').replace(/^repo:\/\//, '').replace(/\/+$/, '').replace(/:$/, ''))
    .filter((t) => t.includes('/')
      && /\.[A-Za-z0-9]{1,10}(:\d+)?$/.test(t)
      && !/^(\.sillyspec|\.runtime|changes|knowledge|decisions|fr|docs\/sillyspec|allowed_paths)(\/|$)/.test(t)
      && !t.startsWith('/')
      && !/\.(jsonl|log)$/i.test(t)))]
  return pathed.length === 1 ? pathed[0] : null
}/** 多行/带空白值压成单行字段值（条目行是单行契约） */
function oneLine(s) {
  return String(s ?? '').replace(/\s*\r?\n\s*/g, ' ').trim()
}

/** 取列表字段首 token：`superseded（被 D-005@v2 取代…）` → `superseded` */
function firstToken(value) {
  return value.split(/[\s（(]/)[0] || ''
}

/** 模块域值解析：`[a, b]` / `a、b` / `a b` → ['a','b'] */
function parseListValue(v) {
  return v.replace(/^\[/, '').replace(/\]$/, '')
    .split(/[,，、\s]+/)
    .map(s => s.trim())
    .filter(Boolean)
}

/** 域名净化为安全文件名段（防路径注入；空值归 unmapped） */
function sanitizeDomain(d) {
  const s = String(d || '').trim().replace(/\.md$/i, '').replace(/[^A-Za-z0-9_\-\u4e00-\u9fff]/g, '-')
  return s || UNMAPPED_DOMAIN
}

/** FR-02 入选裁决：'implemented' | 'rejected' | null（null = 解析保留但不入选） */
function dispositionOf(entry) {
  const t = (entry.type || '').toLowerCase()
  const s = (entry.status || '').toLowerCase()
  if (s === 'rejected') return 'rejected' // 任意 type（含 scope）的 rejected 都留痕
  if (IMPLEMENTED_TYPES.has(t) && IMPLEMENTED_STATUSES.has(s)) return 'implemented'
  // 复潮条件第二判据（2026-11-12-freeze-decision-recall D-001@v1）：复潮条件是决策者主动
  // 声明的「未来重启条件」，信号强于类型分类——任何 type 写了它都必须可召回（type=scope
  // 被整体排除的设计在此让位于该信号）。status 门排除已失效/未定案（superseded/proposed/
  // draft）；空 status 视同定案（存量手写条目常见形态）。有否决理由 → 实为否决，走
  // rejected 通道；否则按 implemented 入库。
  if (entry.revisitWhen && (s === '' || IMPLEMENTED_STATUSES.has(s))) {
    return entry.rejectReason ? 'rejected' : 'implemented'
  }
  return null
}

/** decisions.md 列表字段标签 → entry 字段（兼容中英标签与中英冒号；其余字段仅留在 raw） */
function applyField(entry, label, value) {
  switch (label) {
    case 'type': case '类型': entry.type = firstToken(value); break
    case 'status': case '状态': entry.status = firstToken(value); break
    case 'question': case '问题': entry.question = value; break
    case 'answer': case '答案': entry.answer = value; break
    case '锚点': case 'anchor': entry.anchor = value; break
    case '模块域': case '模块': case 'domains': case 'domain': entry.domains = parseListValue(value); break
    // 文件字段（FR-01/D-001@v1，2026-09-11-cross-change-decision-guard）：列表语义同模块域 + 逐项反斜杠归一 POSIX
    case '文件': case 'files': entry.files = parseListValue(value).map(s => s.replace(/\\/g, '/')); break
    // 故障面/退役判据（FR-01/D-001@v1，2026-09-15-tax-governance）：自维护税治理字段——本决策
    // 引入的新失败模式 / 出现什么信号时简化或删除本机制；单值语义，仅中文标签（模板同源）
    case '故障面': entry.failureMode = value; break
    case '退役判据': entry.retireWhen = value; break
    case '否决理由': case 'reject_reason': case 'rejectreason': entry.rejectReason = value; break
    case '复潮条件': case 'revisit_when': case 'revisitwhen': entry.revisitWhen = value; break
    case 'supersedes': entry.supersedes = value; break
    case 'impacts': case '影响': entry.impacts = value; break
    case 'normalized_requirement': entry.normalizedRequirement = value; break
    default: break
  }
}

/**
 * 纯函数：解析变更 decisions.md 的 D-xxx@vN 决策条目（FR-01 四字段全可选容旧格式）。
 * @param {string} changeDir 变更目录（含 decisions.md）
 * @returns {{ entries: Array<{
 *   id: string, number: string, version: number, title: string,
 *   type?: string, status?: string, question?: string, answer?: string,
 *   anchor?: string, domains?: string[], files?: string[], failureMode?: string, retireWhen?: string,
 *   rejectReason?: string, revisitWhen?: string,
 *   supersedes?: string, impacts?: string, normalizedRequirement?: string,
 *   selected: 'implemented'|'rejected'|null, raw: string }>, missing: boolean }}
 *   missing=true = decisions.md 不存在；selected = FR-02 入选裁决，null 表示解析保留但不入选。
 */
export function parseDecisions(changeDir) {
  const filePath = join(changeDir, 'decisions.md')
  if (!existsSync(filePath)) return { entries: [], missing: true }
  let content
  try { content = readFileSync(filePath, 'utf8') } catch { return { entries: [], missing: true } }

  const entries = []
  let cur = null
  const flush = () => {
    if (!cur) return
    cur.selected = dispositionOf(cur)
    cur.raw = cur.rawLines.join('\n')
    delete cur.rawLines
    entries.push(cur)
  }
  for (const line of content.replace(/\r\n/g, '\n').split('\n')) {
    // 条目开头两形态（坑 decision-flat-list-silent-zero，2026-09-10 驾驭小结第四批②，用户实证：
    // 扁平列表格式 decisions.md 解析 0 条静默放行）：
    //   ①标题式（模板正统）：`## D-001@v2 标题`，正文行 `- 字段：值`
    //   ②扁平列表式（agent 实际产出）：`- D-001@v2：标题` 或 `- D-001@v2 | 状态：implemented | 模块域：x`
    //     ——行内 ｜ 分段即字段；后续缩进子项 `  - 字段：值` 同样进字段
    // 标题级放宽 ^#{2,4}（坑 decision-heading-h3-colon-variant，2026-09-11 驾驭第十二批，
    // 本仓 2026-08-08-concurrent-write-preflight 实证：### D-001@v1: 标题 形态 8 条 accepted
    // 决策未入知识库）——agent 落盘的标题级漂移（##/###/####）与标题前导冒号均容收
    const h = line.match(/^#{2,4}\s+(D-\d+)(?:@v(\d+))?\s*[:：]?\s*(.*)$/)
    if (h) {
      flush()
      const version = h[2] ? parseInt(h[2], 10) : 1
      cur = { id: `${h[1]}@v${version}`, number: h[1], version, title: h[3].trim(), rawLines: [line] }
      continue
    }
    const b = line.match(/^[-*]\s+(D-\d+)(?:@v(\d+))?\s*(?:[：:]\s*|\s+—\s*|\s*——\s*|\s*\|\s*)?\s*(.*)$/)
    if (b) {
      flush()
      const version = b[2] ? parseInt(b[2], 10) : 1
      cur = { id: `${b[1]}@v${version}`, number: b[1], version, title: '', rawLines: [line] }
      // 行内 ｜ 分段字段：`- D-001@v1 标题 ｜ 状态：implemented ｜ 模块域：core`
      // 首个非「字段：值」形态的分段为标题；每段独立过 applyField（未知标签忽略）。
      const rest = (b[3] || '').trim()
      const segs = rest.split(/[｜|]/).map(s => s.trim()).filter(Boolean)
      const nonFieldSegs = []
      for (const seg of segs) {
        const inline = seg.match(/^([^：:]{1,20})[：:]\s*(.*)$/)
        if (inline && FIELD_LABEL_RE.test(inline[1].trim())) {
          applyField(cur, inline[1].trim().toLowerCase(), inline[2].trim())
        } else {
          nonFieldSegs.push(seg)
        }
      }
      cur.title = nonFieldSegs.join(' ｜ ')
      continue
    }
    if (!cur) continue
    cur.rawLines.push(line)
    // 字段行：标题式条目的顶格 `- 字段：值` + 扁平式条目的缩进子项 `  - 字段：值`（缩进至多 4 空格，
    // 不吞正文嵌套散文——字段标签白名单外的行不进字段，见 applyField default 忽略）
    const f = line.match(/^(?: {1,4})?[-*]\s+([^\s：:]{1,20})\s*[：:]\s*(.*)$/)
    if (f && FIELD_LABEL_RE.test(f[1])) applyField(cur, f[1].toLowerCase(), f[2].trim())
  }
  flush()
  // 0 条告警素材（消费方 distillIntoKnowledge 据此显式 warn，不再静默放行）：
  // 文件非空、正文出现 D-xxx 形态却一条都没解析出 = 格式两种都不匹配，必须可见
  const hasDecisionLike = /D-\d+/.test(content)
  return { entries, missing: false, zeroWithContent: hasDecisionLike && entries.length === 0 }
}

/** applyField 认识的字段标签白名单（行内 ｜ 分段与缩进子项只按白名单进字段，散文误伤为零）。
 *  故障面/退役判据（2026-09-15-tax-governance FR-01）：白名单双触点之二——缺收录则两标签
 *  永远留 raw 静默丢弃（applyField case 缺一不可）。 */
const FIELD_LABEL_RE = /^(type|types|status|question|问题|answer|答案|锚点|anchor|模块域|模块|domains|domain|否决理由|reject_reason|rejectreason|复潮条件|revisit_when|revisitwhen|supersedes|impacts|影响|文件|files|normalized_requirement|状态|类型|故障面|退役判据)$/i

// ---------------------------------------------------------------------------
// 域三级兜底（FR-03）
// ---------------------------------------------------------------------------

/** moduleIndex 形状归一：parseModuleMapSimple 平铺 {id:{paths}} 或包裹 {modules:{id:{paths}}} */
function normalizeModules(moduleIndex) {
  if (!moduleIndex) return {}
  return moduleIndex.modules ? moduleIndex.modules : moduleIndex
}

/** _module-map.yaml 子集解析（仅模块 id → paths/core_files/doc；不复用 modules.js 以保零依赖纯函数）。
 *  2026-09-23 资产三小件③：增 doc 标量捕获（`    doc: modules/<id>.md`——模块卡路径，归档文档
 *  认领 advisory 消费）+ 导出（complete-handlers 复用同解析源，跨项目扫描需项目归属故不走
 *  discoverModuleIndex 的合并口径）。既有消费方只读 paths/core_files，增字段零行为差。 */
export function parseModulePathsSubset(content) {
  const modules = {}
  let cur = null
  let key = null
  for (const line of content.replace(/\r\n/g, '\n').split('\n')) {
    // 空行/注释行：保状态（列表块内允许空行与注释穿插）
    if (line.trim() === '' || line.trim().startsWith('#')) continue
    const mm = line.match(/^  ([a-zA-Z0-9_-]+):$/)
    if (mm) { cur = mm[1]; modules[cur] = { paths: [] }; key = null; continue }
    if (!cur) continue
    const item = line.match(/^      - (.+)$/)
    if (item && key) { modules[cur][key].push(item[1].trim().replace(/^['"]|['"]$/g, '')); continue }
    const inline = line.match(/^    (paths|core_files): \[(.*)\]$/)
    if (inline) {
      modules[cur][inline[1]] = inline[2].split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
      key = null; continue
    }
    const block = line.match(/^    (paths|core_files):\s*$/)
    if (block) { key = block[1]; modules[cur][key] = modules[cur][key] || []; continue }
    const doc = line.match(/^    doc: (.+)$/)
    if (doc) { modules[cur].doc = doc[1].trim().replace(/^['"]|['"]$/g, ''); key = null; continue }
    // 结构守卫（坑 module-map-list-leak，2026-10-06-wallclock-entry 实测发现）：list 收集只在
    // 「6 缩进项行 / 空行 / 注释」上存活，其余任何行——字段头（字段名开放集不枚举）、顶层段
    // （span_risk:/blast:）、异缩进项（2 缩进 "- prefixes:"）——终结收集。此前 paths: 块后的
    // tags/aliases/entrypoints/depends_on 字段项与顶层 blast prefixes 全部漏进 paths（8 项目
    // map 500 实声明 vs 1375 泄漏项；散文斜杠词 git/DB/JSON 前缀命中 tag 'git' 误路由触达域、
    // bin 模块双重归属 src/db.js）。
    key = null
  }
  return modules
}

/** 未注入 moduleIndex 时的尽力发现：knowledgeRoot 同级 docs/<项目>/modules/_module-map.yaml。
 * 多子项目仓（如本仓 sillyspec+dashboard）各项目有自己的 map——dogfood 实证（2026-08-24）：
 * 只取首个命中会把主项目条目全部误落 unmapped（dashboard 的 map 按字母序先命中）。
 * 改为合并全部项目的 map（同名模块合并 paths/core_files 去重），失败归 null → 全部 unmapped。
 * 2026-09-18-fr-index-l1：导出供 fr-index 域解析复用。 */
export function discoverModuleIndex(knowledgeRoot) {
  try {
    const docsDir = join(dirname(knowledgeRoot), 'docs')
    if (!existsSync(docsDir)) return null
    const merged = {}
    for (const d of readdirSync(docsDir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue
      const mapPath = join(docsDir, d.name, 'modules', '_module-map.yaml')
      if (!existsSync(mapPath)) continue
      const sub = parseModulePathsSubset(readFileSync(mapPath, 'utf8'))
      for (const [id, m] of Object.entries(sub)) {
        if (!merged[id]) merged[id] = { paths: m.paths || [], core_files: m.core_files || [], ...(m.doc ? { doc: m.doc } : {}) }
        else {
          merged[id].paths = [...new Set([...(merged[id].paths || []), ...(m.paths || [])])]
          merged[id].core_files = [...new Set([...(merged[id].core_files || []), ...(m.core_files || [])])]
          if (!merged[id].doc && m.doc) merged[id].doc = m.doc
        }
      }
    }
    return Object.keys(merged).length > 0 ? merged : null
  } catch { /* 尽力而为，失败归 null */ }
  return null
}

/** impacts 文本中的路径 token：含 / 或带扩展名的词（`src/stages/archive.js、quicklog.js:486` → 前者 + `quicklog.js`） */
function extractPathTokens(text) {
  if (!text) return []
  const tokens = String(text).match(/[A-Za-z0-9_\-.\\/]+/g) || []
  return tokens
    .map(t => t.replace(/\\/g, '/').replace(/\/+$/, ''))
    .filter(t => t && (t.includes('/') || /\.[A-Za-z0-9]+$/.test(t)) && t !== '.' && t !== '..')
}

/** impacts 路径 token × module paths 前缀匹配（全路径优先，基名兜底——卡内裸文件名引用先例） */
function matchImpactsToModules(impacts, moduleIndex) {
  const flat = normalizeModules(moduleIndex)
  const modPaths = []
  for (const [id, m] of Object.entries(flat)) {
    for (const p of [...(m.paths || []), ...(m.core_files || [])]) {
      const ps = String(p).replace(/\\/g, '/').replace(/\/+$/, '')
      if (ps) modPaths.push({ id, p: ps })
    }
  }
  const tokens = extractPathTokens(impacts)
  const hits = []
  for (const t of tokens) {
    for (const { id, p } of modPaths) {
      if (modulePathMatches(t, p)) { if (!hits.includes(id)) hits.push(id); break }
    }
  }
  if (hits.length === 0) {
    for (const t of tokens) {
      const base = t.slice(t.lastIndexOf('/') + 1)
      for (const { id, p } of modPaths) {
        if (p.slice(p.lastIndexOf('/') + 1) === base && !hits.includes(id)) hits.push(id)
      }
    }
  }
  return hits
}

/** 三级兜底：模块域字段 → impacts × moduleIndex 前缀 → unmapped */
function resolveDomains(entry, moduleIndex) {
  if (entry.domains && entry.domains.length > 0) return entry.domains.map(sanitizeDomain)
  const matched = moduleIndex ? matchImpactsToModules(entry.impacts, moduleIndex) : []
  if (matched.length > 0) return matched.map(sanitizeDomain)
  return [UNMAPPED_DOMAIN]
}

// ---------------------------------------------------------------------------
// knowledge/decisions/<域>.md 条目读写（FR-04 契约条目，幂等）
// ---------------------------------------------------------------------------

/** 新域文件头（preamble） */
function newDomainPreamble(domain) {
  return [
    `# 决策知识 — ${domain}`,
    '',
    '> decision-distill 从变更 decisions.md 幂等提炼（「最近确认」= 归档时 HEAD）。条目字段行为 docs-check 机械解析契约，勿手改。',
  ]
}

/** 单条目段落渲染（design 接口定义的条目格式，逐字对齐：状态/锚点/最近确认/理由 + rejected 专属两行）。
 * 变更：行（2026-08-28，坑 distill-cross-change-supersede）：D-xxx 编号是变更内局部序号，
 * 跨变更同号（两个 D-002）互不相干——条目必须携带变更名限定，消费方（knowledge-match/
 * docs-check 的字段行解析）只认各自标签，新增字段行是增量安全。 */
function renderBlockLines(entry, headHash, supersedesNote, changeName, sectionNumber, originId) {
  const lines = [`## ${sectionNumber}@v${entry.version} ${oneLine(entry.title)}`.replace(/\s+$/, '')]
  lines.push(`状态：${entry.selected}`)
  if (changeName) lines.push(`变更：${oneLine(changeName)}`)
  // 原编号（2026-10-14-decision-global-id-epoch）：epoch 形态溯源字段——变更行后/锚点行前
  // （不破「文件：紧跟锚点」行序红线）；legacy 复用段（originId=null）不渲染，形态零变化
  if (originId) lines.push(`原编号：${oneLine(originId)}`)
  // 锚点自动回填（2026-10-15-decision-anchor-backfill）：源条目未填锚点时，从条目正文
  // （答案/理由）提取路径形态 token——「恰一个唯一」即高置信落点（正文明确只谈一个文件），
  // 多候选/无 token 保持未记录（保守：错锚比无锚更误导 impact 查询与悬空检查）。
  lines.push(`锚点：${oneLine(entry.anchor) || anchorBackfillCandidate([entry.answer, entry.reason, entry.normalizedRequirement, entry.question].join('\n')) || NOT_RECORDED}`)
  // 文件行（FR-01/D-001@v1）：仅非空渲染——存量条目零迁移，幂等重归档不添空行
  if (entry.files && entry.files.length > 0) lines.push(`文件：${entry.files.join(', ')}`)
  lines.push(`最近确认：${oneLine(headHash) || NOT_RECORDED}`)
  lines.push(`理由：${oneLine(entry.answer || entry.normalizedRequirement || entry.question)}`)
  if (supersedesNote) lines.push(`supersedes：${oneLine(supersedesNote)}`)
  // 故障面/退役判据行（FR-01/D-001@v1，2026-09-15-tax-governance）：仅非空渲染——存量条目零迁移、
  // 幂等重归档不添空行（先例 :298-299 文件行）；位置在「理由：/supersedes：」之后、rejected 专属行
  // 之前——绝不插在「锚点：」与「文件：」行之间（decision-file-field.test 行序断言红线）
  if (entry.failureMode) lines.push(`故障面：${oneLine(entry.failureMode)}`)
  if (entry.retireWhen) lines.push(`退役判据：${oneLine(entry.retireWhen)}`)
  if (entry.selected === 'rejected') {
    lines.push(`否决理由：${oneLine(entry.rejectReason)}`)
    lines.push(`复潮条件：${oneLine(entry.revisitWhen)}`)
  } else if (entry.revisitWhen) {
    // implemented 条目的复潮条件（2026-11-12-freeze-decision-recall FR-02）：此前只有 rejected
    // 写这行，导致「带复潮条件的 scope 决策」入库后召回信号丢失——knowledge-match.js 按行
    // 解析该字段（DECISION_FIELD_RE），写入即被读回，无需改解析侧。
    lines.push(`复潮条件：${oneLine(entry.revisitWhen)}`)
  }
  return lines
}

/** 知识文件切段：preamble 行 + 条目段（段边界 = 下一节头）。
 * 段的变更归属取段内 `变更：<name>` 行，「来源：<name>` 兜底（2026-10-14-decision-id-p2-hardening：
 * 08-24 首修形态残留——读出后带来源的 legacy 段参与同变更同号匹配/supersede，重蒸馏在位更新收敛）；
 * 无任何限定行的历史条目 → change=null（legacy：升级前落库的条目，不参与新条目的同号匹配——只共存不误删）。
 * 2026-09-18-fr-index-l1 参数化：sectionRegex/buildId 经参（decisions 缺省不变；fr 侧传 FR 节头
 * 正则与恒等 id），decisions 调用点零改动。 */
export function splitKnowledgeSections(content, opts = {}) {
  // 节头号双形态（2026-10-14-decision-global-id-epoch）：局部 D-011@v1 与全局 D-<域>-042@v1 并存
  const sectionRegex = opts.sectionRegex || buildDecisionSectionRegex() // 双形态尾段 + 结束边界（knowledge-id 单一源，D-002/D-014）
  const buildId = opts.buildId || ((n, v) => `${n}@v${v}`)
  const sections = []
  const preamble = []
  let cur = null
  for (const line of content.replace(/\r\n/g, '\n').split('\n')) {
    const m = line.match(sectionRegex)
    if (m) {
      if (cur) sections.push(cur)
      cur = { number: m[1], version: parseInt(m[2], 10), title: m[3].trim(), lines: [line] }
      continue
    }
    if (cur) cur.lines.push(line)
    else preamble.push(line)
  }
  if (cur) sections.push(cur)
  for (const s of sections) {
    s.id = buildId(s.number, s.version)
    // 「变更：」优先、「来源：」兜底（行内前缀按命中行剥除；无任何限定行 → null 不互认）
    const cm = s.lines.find(l => /^变更[：:]/.test(l)) || s.lines.find(l => /^来源[：:]/.test(l))
    s.change = cm ? cm.replace(/^(变更|来源)[：:]\s*/, '').trim() || null : null
    // 原编号（2026-10-14-decision-global-id-epoch 溯源字段）：「原编号：D-011@v1」→ origin/originNumber；
    // legacy 段无该行 → null（幂等匹配谓词按号兜底）
    const oi = s.lines.find(l => /^原编号[：:]/.test(l))
    s.origin = oi ? oi.replace(/^原编号[：:]\s*/, '').trim() || null : null
    const on = s.origin ? buildDecisionOriginPrefixRegex().exec(s.origin) : null // 原编号可为局部号 / 旧全局号（含哈希尾）
    s.originNumber = on ? on[1] : null
  }
  return { preamble, sections }
}

/** 段落重组落盘文本（幂等归一：段间恰好一个空行 + 文件单一尾换行） */
export function joinKnowledgeFile(preamble, sections) {
  const parts = []
  const pre = preamble.join('\n').replace(/\s+$/, '')
  if (pre) parts.push(pre)
  for (const s of sections) {
    const block = s.lines.join('\n').replace(/\s+$/, '')
    if (block) parts.push(block)
  }
  return parts.join('\n\n') + '\n'
}

/**
 * 单条目写入一个域文件的段落集（就地修改 sections）。
 * 坑 distill-cross-change-supersede（2026-08-28 用户实证：跨变更同号 D-002 在 knowledge
 * 里互相 supersede）：幂等键从「号」改为「号+变更」——同号匹配、版本守卫、旧版本段清除
 * 全部限定在 entry.change 内；他者变更的同号段不参与（共存）。legacy 段（change=null，
 * 升级前落库）不与任何新条目互认，只共存不误删。
 * @returns {{ action: 'append'|'update'|'supersede' }|null} null = 同变更同号高版本已落库，迟到低版本不降级。
 */
/** 同变更同段匹配谓词（2026-10-14-decision-global-id-epoch 扩展）：变更一致 且
 *  （段号==条目局部号 或 段.原编号号段==条目局部号）——legacy 段按号匹配、epoch 段按原编号匹配。
 * @returns {{action: 'append'|'update'|'supersede'}|null} null = 同变更同段高版本已落库，迟到低版本不降级。 */
function sameDecisionNumber(s, entry) {
  return (s.change || null) === (entry.change || null) && (s.number === entry.number || s.originNumber === entry.number)
}

// ---------------------------------------------------------------------------
// 叙事基线条目（2026-11-04-archive-baseline-entry）——事故复盘叙事入知识面
// ---------------------------------------------------------------------------

/** design.md「做法概述」段提取（剥模板问题行与机器草稿注释，空段返回 null）。
 *  段边界 = ##/### 节头（做法概述 起，下一节头止）；问题钉死行（「本变更怎么解决问题…」）
 *  剥除——答案才是叙事；HTML 注释（`<!-- MACHINE-DRAFT:… -->` 草稿溯源标记等）整行剥除、
 *  行内片段剥除（平台仓实证：归档 design 概述段首行常为草稿标记，混入即污染标题首句）。
 *  正文折单行（oneLine 同口径，检索面词面命中吃的是字符序列非段落结构）。 */
export function parseDesignOverview(changeDir) {
  let content
  try { content = readFileSync(join(changeDir, 'design.md'), 'utf8') } catch { return null }
  const body = []
  let inside = false
  for (const line of content.replace(/\r\n/g, '\n').split('\n')) {
    if (/^#{2,3}\s/.test(line)) {
      if (inside) break
      inside = /^#{2,3}\s*做法概述\s*$/.test(line.trim())
      continue
    }
    if (inside) body.push(line.trim())
  }
  const text = body
    .filter(l => l && !/^本变更怎么解决问题/.test(l) && !/^<!--.*-->$/.test(l))
    .map(l => l.replace(/<!--.*?-->/g, '').trim())
    .filter(Boolean)
    .join(' ')
  return text || null
}

/** 基线资格与构造：合格返回可直接进 distill batch 的条目对象，否则 null。
 *  资格四门（FR-01）：做法概述段非平凡（≥50 字）；交付面（剥 .sillyspec/ 内部路径）×
 *  模块匹配 ≥1 域（docs-only 变更无叙事锚点，跳）；decisions.md 未占用 D-000；标题可派生。
 *  幂等键 = D-000@v1 + 变更名（与人工条目同机器：sameDecisionNumber 原编号匹配原位更新）。
 *  锚点 = relative(仓根, changeDir)/design.md——蒸馏时点在归档前则指活跃目录，归档后
 *  重蒸幂等更新收敛到归档路径（自愈，无需双形态）。 */
export function buildBaselineEntry(changeDir, knowledgeRoot, parsedEntries, moduleIndex) {
  const overview = parseDesignOverview(changeDir)
  if (!overview || overview.length < 50) return null
  if ((parsedEntries || []).some(e => e.number === 'D-000')) return null
  let patchFiles = []
  try {
    const patchPath = join(changeDir, 'change-patch.json')
    if (existsSync(patchPath)) {
      const patch = JSON.parse(readFileSync(patchPath, 'utf8'))
      patchFiles = (Array.isArray(patch.files) ? patch.files : [])
        .map(f => String(f).replace(/\\/g, '/')).filter(f => f && !f.startsWith('.sillyspec/'))
    }
  } catch { /* 坏 patch 按无交付面处理 */ }
  if (patchFiles.length === 0) return null
  // 主域单落（不做多域扇出）：交付面逐文件模块计票取 argmax（平票取首遇）。理由：基线是
  // 叙事补充而非域裁决——跨模块交付面扇出会让同一条基线重复占据各域文件（平台仓首放实证
  // 227 条×均值 3 域=703 块），且长叙事灌满多文件后挤占词片回退的「≤5% 条目复现上限」，
  // 反而把症状词查询挤出命中面。主域由多数交付文件的归属决定，语义即「这个变更主要动哪」。
  const tally = new Map()
  for (const f of patchFiles) {
    for (const id of matchImpactsToModules(f, moduleIndex)) tally.set(id, (tally.get(id) || 0) + 1)
  }
  const primary = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]
  if (!primary) return null
  const domains = [sanitizeDomain(primary[0])]
  const changeName = basename(changeDir)
  let changeTitle = ''
  try {
    const fs = readFileSync(join(changeDir, 'flow-state.yaml'), 'utf8')
    changeTitle = ((fs.match(/^title:\s*(.+)$/m) || [])[1] || '').trim().replace(/^['"]|['"]$/g, '')
  } catch { /* 无 flow-state 落变更名 */ }
  const firstSentence = (() => {
    const m = overview.match(/^[^。]*。/)
    const s = (m ? m[0] : overview.slice(0, 40)).trim()
    return s.length > 80 ? s.slice(0, 80) : s
  })()
  let anchor = ''
  try {
    const repoRoot = dirname(dirname(knowledgeRoot))
    anchor = relative(repoRoot, changeDir).replace(/\\/g, '/') + '/design.md'
  } catch { /* 相对化失败按未记录 */ }
  return {
    id: 'D-000@v1', number: 'D-000', version: 1,
    title: `${changeTitle || changeName}——${firstSentence}`,
    type: 'process', status: 'implemented', selected: 'implemented',
    answer: overview,
    domains,
    files: patchFiles.slice(0, 20),
    anchor: anchor || undefined,
  }
}

function applyEntryToSections(sections, entry, headHash, sectionNumber, originId) {
  const change = entry.change || null
  const sameNumber = sections.filter(s => sameDecisionNumber(s, entry))
  if (sameNumber.some(s => s.version > entry.version)) return null
  let action
  let supersedesNote = oneLine(entry.supersedes) || null
  const sectionId = `${sectionNumber}@v${entry.version}`
  const originNumber = originId ? (buildDecisionOriginPrefixRegex().exec(originId) || [])[1] || null : null
  if (sameNumber.length === 0) {
    sections.push({ number: sectionNumber, version: entry.version, id: sectionId, title: entry.title, change, origin: originId, originNumber, lines: renderBlockLines(entry, headHash, supersedesNote, change || undefined, sectionNumber, originId) })
    action = 'append'
  } else {
    const same = sameNumber.find(s => s.version === entry.version)
    const slot = same || sameNumber[0]
    const prev = { version: slot.version, title: slot.title, number: slot.number, id: slot.id, origin: slot.origin, originNumber: slot.originNumber, lines: slot.lines }
    if (!same && !supersedesNote) supersedesNote = `${slot.number}@v${slot.version}`
    slot.version = entry.version
    slot.title = entry.title
    slot.number = sectionNumber
    slot.id = sectionId
    slot.origin = originId
    slot.originNumber = originNumber
    slot.lines = renderBlockLines(entry, headHash, supersedesNote, change || undefined, sectionNumber, originId)
    // 2026-11-30-knowledge-write-atomic：同版本同内容 → 零变更（幂等重跑不再报 update/重写文件）
    // 文件级幂等判据：渲染行逐字相等即零变更（其余元字段不影响落盘内容）
    const unchanged = Boolean(same) && JSON.stringify(prev.lines) === JSON.stringify(slot.lines)
    if (unchanged) {
      Object.assign(slot, prev)
      return null
    }
    // 同变更同段（号或原编号匹配）旧版本就地清除——同文件内同变更同段只留一个段
    for (let i = sections.length - 1; i >= 0; i--) {
      if (sameDecisionNumber(sections[i], entry) && sections[i] !== slot) sections.splice(i, 1)
    }
    action = same ? 'update' : 'supersede'
  }
  return { action }
}

// ---------------------------------------------------------------------------
// INDEX.md decisions 路由行幂等维护（FR-05：写入责任在本模块；只动 ## Decisions 段内指向 decisions/ 的行）
// ---------------------------------------------------------------------------

/** 路由行共享泛词（FR-02，2026-10-21-knowledge-tier-denoise）：decisions 面 decision|决策 /
 *  FR 面 FR|需求|承接 曾是全体域共享关键词——查询含泛词即命中全部路由行，注入席位退化为
 *  INDEX 行序抽签（本仓 Decisions 段 30 行全带泛词实证）。模板侧已删；存量行由
 *  syncIndexRoutingLines(stripTokens) 幂等剥离。 */
export const DECISIONS_ROUTE_STRIP_TOKENS = ['decision', '决策']
export const FR_ROUTE_STRIP_TOKENS = ['FR', '需求', '承接']

/** 路由行关键词表剥泛词：`- kw1|kw2 → [..](..)` 关键词段剔除 tokens（精确等值，trim 后判），
 *  域名与其余关键词保留；关键词表剥空则整行原样保留（不造坏行）。幂等：已剥行再剥零漂移。 */
function stripRouteTokens(line, tokens) {
  if (!Array.isArray(tokens) || tokens.length === 0) return line
  const m = String(line).match(/^(\s*-\s+)([^→]+?)(\s*→[\s\S]*)$/)
  if (!m) return line
  const kept = m[2].split('|').map((k) => k.trim()).filter(Boolean).filter((k) => !tokens.includes(k))
  if (kept.length === 0) return line
  return `${m[1]}${kept.join('|')}${m[3]}`
}

/**
 * 域文件实况 ↔ INDEX 段路由行对账：缺行补、失效行删、重复行去重；不动其他类别行。
 * 2026-09-18-fr-index-l1 参数化：section/subdir/makeLine/matchTarget 经参（decisions 缺省不变），
 * fr 侧传 'FR 需求索引' 段与 fr/ 子目录——两类路由行各守各段互不干扰。
 * stripTokens（FR-02）：对保留行与新行关键词表幂等剥离共享泛词（缺省 [] 行为不变）。
 */
export function syncIndexRoutingLines(knowledgeRoot, opts = {}) {
  const sectionName = opts.section || 'Decisions'
  const subdir = opts.subdir || 'decisions'
  const stripTokens = Array.isArray(opts.stripTokens) ? opts.stripTokens : []
  // 路由键=域名（FR-02 泛词退役后的唯一共享形态）；makeLine 传参者自定（fr 面 auto- 伪域附裸段关键词）
  const makeLine = opts.makeLine || ((d) => `- ${d} → [${subdir}/${d}.md](${subdir}/${d}.md)`)
  const esc = subdir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const targetRe = opts.matchTarget || new RegExp(`^-\\s+.*→\\s*\\[[^\\]]*\\]\\(${esc}/([^)#]+?)(?:\\.md)?(?:#[^)]*)?\\)\\s*$`)
  const domainDir = join(knowledgeRoot, subdir)
  let domains
  try {
    domains = readdirSync(domainDir).filter(f => f.endsWith('.md')).map(f => f.replace(/\.md$/, ''))
  } catch { return false }
  if (domains.length === 0) return false

  const indexPath = join(knowledgeRoot, 'INDEX.md')
  let original = null
  if (existsSync(indexPath)) {
    try { original = readFileSync(indexPath, 'utf8') } catch { return false }
  }
  const lines = original ? original.replace(/\r\n/g, '\n').split('\n') : ['# Knowledge Index', '']

  // 定位段边界（参数化段名）
  let secStart = -1
  let secEnd = lines.length
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].match(/^##\s+(.+?)\s*$/)
    if (!h) continue
    if (secStart === -1) {
      if (h[1] === sectionName) secStart = i + 1
    } else { secEnd = i; break }
  }

  const desired = domains.map(makeLine)
  if (secStart === -1) {
    // 无段则追加（保留原文件其余内容）
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop()
    lines.push('', `## ${sectionName}`, ...desired)
  } else {
    const body = lines.slice(secStart, secEnd)
    const kept = []
    const seen = new Set()
    const domainSet = new Set(domains)
    for (const l of body) {
      const m = l.match(targetRe)
      if (!m) { kept.push(l); continue } // 非路由行（注释/空行）原样保留
      // 目标域文件仍存在的路由行保留（关键词可能被人工扩充——剥共享泛词，其余原样）；失效行（文件已不存在）与重复行删
      if (domainSet.has(m[1]) && !seen.has(m[1])) { seen.add(m[1]); kept.push(stripRouteTokens(l, stripTokens)) }
    }
    // 补行插在段尾空行之前（段尾空行是与下一 `## ` 的分隔，新行追加其后会出现行间空洞）
    const tail = []
    while (kept.length > 0 && kept[kept.length - 1].trim() === '') tail.unshift(kept.pop())
    for (const d of desired) {
      const m = d.match(targetRe)
      if (m && !seen.has(m[1])) kept.push(stripRouteTokens(d, stripTokens)) // 缺行补（新模板本无泛词，剥是对旧式 makeLine 的防御）
    }
    kept.push(...tail)
    const sepNeeded = secEnd < lines.length && kept.length > 0 && kept[kept.length - 1].trim() !== ''
    lines.splice(secStart, secEnd - secStart, ...kept, ...(sepNeeded ? [''] : []))
  }

  let next = lines.join('\n').replace(/\n{3,}$/, '\n')
  if (!next.endsWith('\n')) next += '\n'
  if (next === original) return false
  // 实际物理写入点凭证（2026-12-18-shared-repo-change-ownership task-04 / T39）：INDEX 路由更新也是蒸馏产物，
  // 调用方传入 opts.receipts 时经 withReceipt 记录仓根相对路径 beforeHash/afterHash（cli-claims 台账口径）
  if (Array.isArray(opts.receipts)) {
    withReceipt(indexPath, () => { writeAtomicSync(indexPath, next); return next }, opts.receipts).path = relative(dirname(dirname(knowledgeRoot)), indexPath).split('\\').join('/')
  } else {
    writeAtomicSync(indexPath, next)
  }
  return true
}

// ---------------------------------------------------------------------------
// IO 入口：提炼（FR-03）
// ---------------------------------------------------------------------------

/**
 * 纯函数入口：把 changeDir/decisions.md 的入选决策幂等提炼进 knowledgeRoot/decisions/<域>.md，
 * 并幂等维护 knowledgeRoot/INDEX.md 的 decisions 路由行（仅在有实际写入时）。
 * @param {string} changeDir 变更目录（含 decisions.md）
 * @param {string} knowledgeRoot knowledge 目录（如 <specBase>/knowledge）
 * @param {string} headHash 归档时 HEAD hash（落「最近确认」；空值容错为 未记录）
 * @param {object|null} [moduleIndex] 域兜底用模块索引（{modules:{id:{paths,core_files}}} 或平铺形；
 *   缺省时按 knowledgeRoot 同级 docs/<项目>/modules/_module-map.yaml 尽力发现）
 * @returns {{ written: Array<{file: string, id: string, action: 'append'|'update'|'supersede'}>,
 *   skipped: string|null, needsWait: string|null }}
 *   file 为 knowledgeRoot 相对 POSIX 路径（decisions/<域>.md）；跨文件旧版本移除记
 *   { file: 所在文件, id: 被替换旧版本, action: 'supersede' }。
 *   skipped 非空 = 无 decisions.md / 无入选条目（零输出）；needsWait 非空 = 有 rejected 条目
 *   缺否决理由/复潮条件被拦下（该条目未写盘，其余条目照常提炼）。
 */
/**
 * 蒸馏默认落层守卫（2026-12-03-knowledge-layering FR-04）：
 * 归档蒸馏与任何自动落点路径禁止写入 shared/global/（通用层必须经 propose 待审区人工合并）。
 * 统一归一反斜杠为 POSIX 斜杠后判定，兼容 Windows / Linux / macOS。
 */
export function assertNotSharedGlobalTarget(targetPath) {
  const norm = String(targetPath || '').replace(/\\/g, '/')
  if (/(^|\/)shared\/global(\/|$)/i.test(norm)) {
    throw new Error(`禁止自动蒸馏写入 shared/global/（目标路径：${targetPath}）——通用层仅允许经 knowledge propose 进待审区人工合并`)
  }
}

/**
 * 读 local.yaml `knowledge.mint_scheme`（D-008，2026-12-14-sillyspec-c1-c3-knowledge）：发号方案开关。
 * 'hash' = 确定性哈希尾（mintHashId）；'numeric' / 缺省 / 非法值 = 现状数字尾（numeric 分支逐字节同现状，
 * 非法值归 numeric——config-validate 负责报错）。local.yaml 位于 knowledgeRoot 的上级（spec 根），
 * 平台模式下 spec 根 local.yaml 同样在场。只读 fail-soft：无文件 = 未表态 = numeric。
 * @param {string} knowledgeRoot knowledge 目录绝对路径
 * @returns {'numeric'|'hash'}
 */
export function readMintScheme(knowledgeRoot) {
  try {
    const lines = readFileSync(join(knowledgeRoot, '..', 'local.yaml'), 'utf8').split(/\r?\n/)
    let inKnowledge = false
    for (const line of lines) {
      const top = line.match(/^([A-Za-z_][\w-]*):\s*$/)
      if (top) { inKnowledge = top[1] === 'knowledge'; continue }
      if (!inKnowledge) continue
      const kv = line.match(/^\s+mint_scheme\s*:\s*(\S+)/)
      if (kv) return kv[1].replace(/^["']|["']$/g, '').toLowerCase() === 'hash' ? 'hash' : 'numeric' // 剥 YAML 引号（Wave 3 复核 gap）
    }
  } catch { /* 无 local.yaml = 未表态 = numeric */ }
  return 'numeric'
}

export function distillIntoKnowledge(changeDir, knowledgeRoot, headHash, moduleIndex = null, opts = {}) {
  assertNotSharedGlobalTarget(knowledgeRoot)
  // 2026-11-30-knowledge-write-atomic：读-改-写临界区套同步文件锁（并发归档丢条目/撞号防护）
  // 锁置于 knowledgeRoot 根（不入 decisions/——空库/零输出路径不得凭空建子目录，幂等测试钉）
  return withSyncFileLock(join(knowledgeRoot, '.distill.lock'),
    () => distillIntoKnowledgeCore(changeDir, knowledgeRoot, headHash, moduleIndex, opts));
}

function distillIntoKnowledgeCore(changeDir, knowledgeRoot, headHash, moduleIndex = null, opts = {}) {
  // 变更名限定（坑 distill-cross-change-supersede）：条目幂等键 = 号+变更。changeDir 末段
  // 即变更名（changes/<name> 与 archive 后的 changes/archive/<name> 同为 <name>）。
  const changeName = basename(changeDir)
  const parsed = parseDecisions(changeDir)
  const idx = moduleIndex || discoverModuleIndex(knowledgeRoot)
  // 叙事基线条目（2026-11-04-archive-baseline-entry）：design 做法概述的背景叙事（事故复盘/
  // 实证取舍）此前只活在归档与代码头注释——蒸馏源面不含该段，症状词查询结构性零命中。
  // 合格变更机械产出恰好一条 D-000@v1 基线（资格门/字段构造见 buildBaselineEntry），与人工
  // 条目同机器入库（幂等键 号+原编号+变更）。baselineOnly（存量回放）：只写基线、丢弃人工
  // 条目面——同变更人工存量「最近确认」等字段零触碰。
  const baseline = buildBaselineEntry(changeDir, knowledgeRoot, parsed.entries, idx)
  if (opts.baselineOnly) {
    if (!baseline) return { written: [], skipped: 'baselineOnly：变更不合格产基线（无做法概述段/无可匹配模块交付面/D-000 被占用），零输出', needsWait: null, receipts: [] }
    parsed.entries = [baseline]
  } else if (baseline) {
    parsed.entries.push(baseline)
  }
  if (parsed.missing) {
    if (!baseline) {
      return { written: [], skipped: `decisions.md 不存在（${join(changeDir, 'decisions.md')}），零输出`, needsWait: null, receipts: [] }
    }
  }
  // 0 条告警（坑 decision-flat-list-silent-zero，2026-09-10 驾驭小结第四批②）：文件有内容、
  // 正文含 D-xxx 形态却 0 条可解析 = 标题式/扁平列表式两种格式都不匹配——此前静默放行
  // （skipped 文案还误导成「解析 0 条，0 条入选」），决策知识凭空丢失不可见。显式 warn 留痕。
  if (parsed.zeroWithContent) {
    console.warn(`⚠️ decisions.md 存在且含 D-xxx 条目形态，但 0 条可解析（既非「## D-xxx」标题式、也非「- D-xxx@vN」扁平列表式）——格式不识别，本次提炼零输出；请核对格式（标题式 \`## D-001@v1 标题\` + 正文 \`- 字段：值\`，或扁平式 \`- D-001@v1：标题 ｜ 状态：implemented\`）`)
  }
  const selected = parsed.entries.filter(e => e.selected)
  if (selected.length === 0) {
    return { written: [], skipped: `无入选条目（解析 ${parsed.entries.length} 条，0 条入选：scope/非五类 type/非 confirmed|accepted|rejected 状态均不入选），零输出`, needsWait: null, receipts: [] }
  }

  // needsWait：rejected 缺否决理由/复潮条件 → 该条目不写盘（其余照常）
  const waitParts = []
  const distillable = []
  for (const e of selected) {
    // 标题必填（2026-09-29-decision-route-vocab：裸号条目检索面不可见——路由词形派生与回显
    // 排序都吃标题，缺标题=知识入库即隐身）；rejected 缺否决理由/复潮条件 → 不写盘（其余照常）
    const missing = []
    if (!e.title) missing.push('标题（## D-xxx@vN 后接短标题——检索词形来源，裸号条目入库即隐身）')
    if (e.selected === 'rejected' && !e.rejectReason) missing.push('否决理由')
    if (e.selected === 'rejected' && !e.revisitWhen) missing.push('复潮条件')
    if (missing.length > 0) waitParts.push(`${e.id} 缺${missing.join('、')}`)
    else distillable.push(e)
  }
  const needsWait = waitParts.length > 0
    ? `${waitParts.join('；')}——条目必填字段缺失，补齐后重跑提炼`
    : null
  if (distillable.length === 0) return { written: [], skipped: null, needsWait, receipts: [] }

  // 同批同号只提炼最高可写版本（decisions.md 里 v1+v2 并存时 v1 不先落后清——落了也会被 v2
  // 整段替换，跳过避免空转写与日志抖动；v2 被 needsWait 拦下时 v1 仍是最高可写版，照常提炼）
  const highestByNumber = new Map()
  for (const e of distillable) {
    const prev = highestByNumber.get(e.number)
    if (!prev || e.version > prev.version) highestByNumber.set(e.number, e)
  }
  const batch = []
  const taken = new Set()
  for (const e of distillable) {
    const keep = highestByNumber.get(e.number)
    if (keep && !taken.has(e.number)) { taken.add(e.number); keep.change = changeName; batch.push(keep) }
  }

  // 文件字段自动填充（2026-11-03-decision-files-autofill）：变更交付面 → 无关联条目的「文件：」字段。
  // 策略：① 条目已有文件字段或有有效锚点 → 不动；② 单决策变更 → 全部交付文件填入（语义成立：
  // 该变更只做了一个决策，交付面即影响面）；③ 多决策变更 → 仅填条目正文（答案/理由）中实际
  // 提到的交付文件（信号匹配，防过度关联——方法论决策不对应单一代码位置）。
  // 数据源：change-patch.json 的 files 列表（归档时生成，蒸馏在归档后跑——时序正确）。
  const deliverableFiles = (() => {
    try {
      const patchPath = join(changeDir, 'change-patch.json')
      if (!existsSync(patchPath)) return []
      const patch = JSON.parse(readFileSync(patchPath, 'utf8'))
      return (Array.isArray(patch.files) ? patch.files : []).map(f => String(f).replace(/\\/g, '/')).filter(Boolean)
    } catch { return [] }
  })()
  const noAssociation = batch.filter(e =>
    !(e.files && e.files.length > 0) &&
    !(e.anchor && e.anchor.trim() && e.anchor.trim() !== NOT_RECORDED)
  )
  if (deliverableFiles.length > 0 && noAssociation.length > 0) {
    // 单决策判定按非基线计数（评审 P2 修正，2026-11-04-archive-baseline-entry）：基线恒在批内，
    // batch.length===1 会被恰一条人工决策+基线的变更误判成多决策——人工条目文件填充从全量
    // 交付面降级为正文信号匹配。基线自身恒有 files，不进 noAssociation，计数只看人工条目。
    const manualCount = batch.filter(e => e.number !== 'D-000').length
    if (manualCount === 1) {
      // 单决策：全部交付文件
      noAssociation[0].files = deliverableFiles.slice(0, 20)
      console.log(`  📎 文件字段自动填充：单决策变更 ← 交付面 ${deliverableFiles.length} 个文件`)
    } else {
      // 多决策：仅填正文实际提到的
      for (const e of noAssociation) {
        const text = [e.answer, e.reason, e.normalizedRequirement, e.question].join('\n')
        const matched = deliverableFiles.filter(f => text.includes(f))
        if (matched.length > 0) e.files = matched.slice(0, 10)
      }
      const filled = noAssociation.filter(e => e.files && e.files.length > 0).length
      if (filled > 0) console.log(`  📎 文件字段自动填充：${filled}/${noAssociation.length} 条从交付面信号匹配`)
    }
    const still = noAssociation.filter(e => !(e.files && e.files.length > 0))
    if (still.length > 0) {
      console.log(`  ⚠️ ${still.length} 条决策无代码关联（无锚点无文件，多决策但正文未提及交付文件）——decisions add 时带 --files 可显式指定`)
    }
  }

  const decisionsDir = join(knowledgeRoot, 'decisions')
  mkdirSync(decisionsDir, { recursive: true })

  // 域文件 store：域 → { preamble, sections, dirty }（按需加载，批量写盘）
  const store = new Map()
  const loadDomain = (domain) => {
    let st = store.get(domain)
    if (st) return st
    const p = join(decisionsDir, `${domain}.md`)
    if (existsSync(p)) {
      let parsedFile = { preamble: [], sections: [] }
      try { parsedFile = splitKnowledgeSections(readFileSync(p, 'utf8')) } catch { /* 按新文件处理 */ }
      st = { ...parsedFile, dirty: false }
    } else {
      st = { preamble: newDomainPreamble(domain), sections: [], dirty: false }
    }
    store.set(domain, st)
    return st
  }

  const written = []
  // 域全集（跨文件清理与复用扫描共用；磁盘 ∪ 本批已加载）
  let onDisk = []
  try { onDisk = readdirSync(decisionsDir).filter(f => f.endsWith('.md')).map(f => f.replace(/\.md$/, '')) } catch { /* 刚创建，走 store */ }
  let allDomains = [...new Set([...onDisk, ...store.keys()])]
  // 发号器（2026-10-14-decision-global-id-epoch）：域前缀全域 max+1 只增不复用；mintMax 批内会话
  // 计数防同批撞号（磁盘扫描只做初值）；并发蒸馏撞号窗口与 FR 侧发号同病（接受，doctor 可见）。
  const mintMax = new Map()
  // 发号方案分派（D-008 / D-009 / D-013@v2，2026-12-14-sillyspec-c1-c3-knowledge）：numeric 分支逐字节同现状；
  // hash 分支 = mintHashId(变更名, 'decision', 局部号)——同输入跨机器同号、写前全域在场查重（撞到即拒写 fail-closed）。
  // 批内已发号入 issued 防 N 条同时蒸馏互撞（确定性函数下不同局部号必异号，仍防御性校验）。
  const mintScheme = readMintScheme(knowledgeRoot)
  const issued = new Set()
  const assertNotPresent = (id) => {
    if (issued.has(id)) throw new Error(`哈希发号批内撞号 ${id}（同变更同局部号重复入批）——拒绝写入`)
    for (const d of onDisk) {
      const st = loadDomain(d)
      if (st.sections.some((s) => s.number === id)) throw new Error(`哈希发号 ${id} 已在场（他变更同号或真哈希碰撞）——拒绝写入，请 doctor 复核`)
    }
    issued.add(id)
  }
  const mintFor = (domain, entry) => {
    if (mintScheme === 'hash') {
      const tail = mintHashId(changeName, 'decision', entry.number)
      const id = `D-${domain}-${tail}`
      assertNotPresent(id)
      return id
    }
    if (!mintMax.has(domain)) {
      let max = 0
      for (const f of onDisk) {
        let c; try { c = readFileSync(join(decisionsDir, f.endsWith('.md') ? f : `${f}.md`), 'utf8') } catch { continue }
        const re = buildDecisionNumericTailScanRegex() // numeric 发号 max 扫描只认数字尾（哈希尾不参与 max）
        let m
        while ((m = re.exec(c)) !== null) if (m[1] === domain) max = Math.max(max, parseInt(m[2], 10))
      }
      mintMax.set(domain, max)
    }
    const next = mintMax.get(domain) + 1
    mintMax.set(domain, next)
    return `D-${domain}-${String(next).padStart(3, '0')}`
  }
  const targetSets = new Map() // entry → Set(域)（跨文件清理时排除目标文件）
  for (const entry of batch) {
    // 号决策（2026-10-14-decision-global-id-epoch）：同变更同段存量（全域文件扫描，号或原编号匹配）
    // 复用其号——legacy 段保持局部形态（不补原编号不改前缀，存量零触碰）；epoch 段原编号随版本更新；
    // 无匹配 → 发号域=首域（resolveDomains 已 sanitize）批内 max+1，扇出多文件同一号（单一身份）。
    let reuse = null
    let reuseDomain = null
    for (const d of allDomains) {
      const st = loadDomain(d)
      reuse = st.sections.find(s => sameDecisionNumber(s, entry)) || null
      if (reuse) { reuseDomain = d; break }
    }
    // 域稳定性（2026-11-12-freeze-decision-recall R-03 实证）：存量条目所在域优先于重新判定
    // ——否则经 redomain 治理过的条目（如 D-unmapped-435 迁到 docs-consistency）会被回填/重跑
    // 拉回 unmapped，破坏人工治理成果。域迁移是 knowledge redomain-unmapped 的显式职责，
    // 不是蒸馏的副作用；仅新条目才走 resolveDomains。
    const domains = reuseDomain ? [reuseDomain] : resolveDomains(entry, idx)
    targetSets.set(entry, new Set(domains))
    const sectionNumber = reuse ? reuse.number : mintFor(domains[0], entry)
    const originId = reuse && !reuse.origin ? null : `${entry.number}@v${entry.version}`
    for (const d of domains) {
      const st = loadDomain(d)
      const res = applyEntryToSections(st.sections, entry, headHash, sectionNumber, originId)
      if (res) {
        st.dirty = true
        written.push({ file: `decisions/${d}.md`, id: `${sectionNumber}@v${entry.version}`, action: res.action })
      }
    }
    allDomains = [...new Set([...allDomains, ...domains])]
  }

  // 跨文件清理：同变更同段（号或原编号匹配）≤ 新版本的旧段散落其他域文件时移除（同变更同段
  // 全局只留最高版本/目标文件）；他者变更的同号段不参与（共存，坑 distill-cross-change-supersede）
  for (const entry of batch) {
    const targets = targetSets.get(entry)
    for (const d of allDomains) {
      if (targets.has(d)) continue
      const st = loadDomain(d)
      const removed = st.sections.filter(s => s.version <= entry.version && sameDecisionNumber(s, entry))
      if (removed.length === 0) continue
      st.sections = st.sections.filter(s => !removed.includes(s))
      st.dirty = true
      for (const r of removed) written.push({ file: `decisions/${d}.md`, id: r.id, action: 'supersede' })
    }
  }

  const receipts = [] // 实际物理写入凭证（task-04 / T39）：域文件 + INDEX 路由更新全部入账，与业务 written 列表独立
  for (const [domain, st] of store) {
    if (!st.dirty) continue
    const file = join(decisionsDir, `${domain}.md`)
    const nextText = joinKnowledgeFile(st.preamble, st.sections)
    // 2026-11-30-knowledge-write-atomic：文件级幂等——渲染结果与盘面一致则不写、不计 written
    let prevText = null
    try { prevText = readFileSync(file, 'utf8') } catch { /* 新文件 */ }
    if (prevText === nextText) {
      const tag = `decisions/${domain}.md`
      for (let i = written.length - 1; i >= 0; i--) if (written[i].file === tag) written.splice(i, 1)
      continue
    }
    withReceipt(file, () => { writeAtomicSync(file, nextText); return nextText }, receipts).path = relative(dirname(dirname(knowledgeRoot)), file).split('\\').join('/')
  }

  // INDEX 路由行对账（仅在实际有条目写入时；零输出场景不动 INDEX）
  if (written.length > 0) syncIndexRoutingLines(knowledgeRoot, { stripTokens: DECISIONS_ROUTE_STRIP_TOKENS, receipts })

  return { written, skipped: null, needsWait, receipts }
}
