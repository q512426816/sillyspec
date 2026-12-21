/**
 * knowledge-match.js — knowledge 关键词匹配引擎
 * 从 INDEX.md 解析知识条目，按任务上下文匹配并生成 hit report；
 * 扫描范围含 decisions 决策库（knowledge/decisions/<域>.md，经 INDEX.md ## Decisions 段
 * 路由行发现——路由行由 decision-distill 幂等写入，本引擎只消费不写）——命中路由行的
 * 决策文件解析为 decisionHits（rejected 优先），供 brainstorm Step2 防复潮注入（task-04，FR-05）。
 * decisions 库不存在时（INDEX 无 Decisions 段/文件不存在）一切行为与无 decisions 库时一致。
 * 另导出 matchDecisionsByFiles（task-02，FR-02）：决策条目按代码文件路径反查——条目
 * 「文件：」字段精确命中 ∪「锚点：」路径形态 token 提取兜底（quick 语义护栏的文件键引擎）。
 */

import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { frTitleOverlap } from './fr-index.js'
import { buildDecisionIdVersionHeaderRegex } from './knowledge-id.js'

/**
 * 从 INDEX.md 解析所有知识条目
 * @param {string} indexDir - knowledge 目录路径
 * @returns {{ category: string, keywords: string[], file: string, anchor: string, display: string, line: string }[]}
 */
export function parseKnowledgeIndex(indexDir) {
  const indexPath = join(indexDir, 'INDEX.md')
  if (!existsSync(indexPath)) return []

  const content = readFileSync(indexPath, 'utf8')
  const entries = []
  let currentCategory = ''

  for (const line of content.split('\n')) {
    // 匹配 ## Category 行
    const catMatch = line.match(/^##\s+(.+)/)
    if (catMatch) {
      currentCategory = catMatch[1].trim()
      continue
    }

    // 匹配条目行：- 关键词1|关键词2 → [显示名](文件名#锚点)
    const entryMatch = line.match(/^-\s+(.+?)\s*→\s*\[(.+?)\]\(([^#)]+)(?:#([^)]+))?\)/)
    if (entryMatch) {
      const keywords = entryMatch[1].split('|').map(k => k.trim()).filter(Boolean)
      const display = entryMatch[2].trim()
      const file = entryMatch[3].trim()
      const anchor = entryMatch[4] ? entryMatch[4].trim() : ''
      entries.push({ category: currentCategory, keywords, file, anchor, display, line })
    }
  }

  return entries
}

// ---------------------------------------------------------------------------
// decisions 决策库扫描（task-04，FR-05）：经 INDEX.md ## Decisions 段路由行发现
// knowledge/decisions/<域>.md 并解析 D-xxx@vN 条目。条目格式与 decision-distill 的
// renderBlockLines 逐字对齐（字段行是机械解析契约）：`## D-xxx@vN <短标题>` +
// `状态：implemented|rejected` / `锚点：` / `最近确认：` / `理由：`（rejected 追加
// `否决理由：` / `复潮条件：`）。
// ---------------------------------------------------------------------------

/** INDEX 条目是否为 decisions 库路由行（目标文件在 decisions/ 下） */
function isDecisionRoute(entry) {
  return /^decisions\//.test(String(entry.file || '').replace(/\\/g, '/'))
}

const DECISION_HEADER_RE = buildDecisionIdVersionHeaderRegex()

/** 底稿模板标题特征词（与 4A provenance 分类同源单一口径）：harvestSlot4Decision 产的
 *  process 级流程取舍框架词——不是具体方案否决，deathPath 不应赋予（2026-11-02-series-final-cleanup）。 */
const TEMPLATE_TITLE_RE = /设计期风险与放弃方案|风险与死路|design\s*槽\s*4\s*收割|底稿/
// 叙事基线条目识别（2026-11-04-archive-baseline-entry）：原编号 D-000@ 是基线保留号
// （buildBaselineEntry 恒用 D-000@v1）——排序降位/回放幂等预扫共用此约定。
const BASELINE_ORIGIN_RE = /^D-000@/
const DECISION_FIELD_RE = /^(状态|文件|理由|否决理由|复潮条件|supersedes)\s*[：:]\s*(.*)$/
// 「锚点：」单独标签精确匹配读入（仿 docs-check.js parseDecisionEntries 先例）——绝不并入
// DECISION_FIELD_RE：其 else-if 链末尾的 reason 回填（else if (!cur.reason)）会把锚点值
// 误吞进 reason（Grill X-002 隐性回归）。
const DECISION_ANCHOR_RE = /^锚点\s*[：:]\s*(.*)$/
// 变更：单独标签（变更名限定——D-xxx 是变更内局部序号，跨变更同号互不相干，去重键依赖它）
const DECISION_CHANGE_RE = /^变更\s*[：:]\s*(.*)$/
// 来源：兜底标签（2026-10-14-decision-id-p2-hardening）：2026-08-24 首修形态残留（后被「变更：」
// 取代，现存 20 行）——变更行无条件覆盖在前，来源仅补缺（任意行序下变更优先）
const DECISION_ORIGIN_RE = /^来源\s*[：:]\s*(.*)$/
// 原编号：溯源标签（2026-10-14-decision-global-id-epoch）：epoch 形态条目的局部号——graph
// supersedes 经它把「supersedes：D-011@v1」解析到同变更全局号段
const DECISION_ORIGINID_RE = /^原编号\s*[：:]\s*(.*)$/

/** 「文件：」值切分 + 逐项反斜杠归一 POSIX（与 decision-distill 的 entry.files 契约对齐：
 *  split /[,，、\s]+/ + replace(/\\/g,'/')）。 */
function splitDecisionFiles(value) {
  return String(value || '')
    .split(/[,，、\s]+/)
    .map(s => s.replace(/\\/g, '/'))
    .filter(Boolean)
}

// 锚点路径 token 提取：路径形态 token + 扩展名白名单（扩展名按长度降序排列——
// (js|…|jsx) 短前缀在前会把 foo.jsx 截断成 foo.js）。
const ANCHOR_FILE_TOKEN_RE = /[\w./-]+\.(?:mjs|cjs|jsx|tsx|js|ts|py|go|java|rs)/g

/**
 * 锚点值 → 代码文件路径集（条目无「文件：」字段时的兜底命中源）。
 * 真实先例：D-905 形态「锚点：src/quicklog.js:493」→ 提取 src/quicklog.js
 * （token 字符类不含 : 故止于行号前，再防御性剥 :line/:line-line/:符号 后缀）。
 * 「未记录」/无路径形态 token → []。导出供 knowledge-graph.js 采集 anchors 边复用。
 */
export function anchorFilePaths(anchor) {
  const a = String(anchor || '').trim().replace(/\\/g, '/')
  if (!a || a === '未记录') return []
  const out = new Set()
  for (const token of a.match(ANCHOR_FILE_TOKEN_RE) || []) {
    // 前导斜杠剥除（2026-10-09-graph-docrefs-noise）：repo:// URL 被正则吃成 //sillyhub/... 碎片，
    // 剥后 sillyhub/ 顶级由图侧按跨仓口径处理；纯数字/裸扩展段丢弃（解析噪声）
    const p = token
      .replace(/:(?:\d+(?:-\d+)?|[A-Za-z_$][A-Za-z0-9_$]*)$/, '')
      .replace(/^\/+/, '')
    if (p && !/^\d+$/.test(p)) out.add(p)
  }
  return [...out]
}

/**
 * 解析单个 decisions/<域>.md 的 D-xxx@vN 条目。
 * reason 语义：rejected 条目取「否决理由」（expects_from task-02 的 reject_reason），
 * 其余条目回退「理由」一句话；revisitWhen 仅 rejected 条目非空（复潮条件）。
 * files =「文件：」字段切分归一（task-02，FR-02）；anchor =「锚点：」行原值（单独标签读入，
 * 不进 reason 回填链——Grill X-002）。
 * @param {string} filePath 决策文件绝对路径
 * @param {string} file INDEX 相对路径（decisions/<域>.md），原样进 decisionHits.file
 * @returns {{ file: string, id: string, title: string, status: string, reason: string, revisitWhen: string, files: string[], anchor: string }[]}
 */
function parseDecisionFile(filePath, file) {
  let content
  try { content = readFileSync(filePath, 'utf-8') } catch { return [] }
  const hits = []
  let cur = null
  const flush = () => {
    if (cur) {
      // 死路注记识别（2026-09-28-knowledge-inject-ranking）：「理由」含「死路：」字面标记的教训型
      // 条目——记录它的决策本体是 accepted/implemented（死路只是理由里的注记），按状态过滤会被
      // 压制到组外，恰丢最该防复潮的（实测：D-001@v1 枚举开放世界排 148/188 位永不回显）。
      // 底稿资格门（2026-11-02-series-final-cleanup）：模板标题条目（设计期风险与放弃方案/风险
      // 与死路/底稿——harvestSlot4Decision 产的 process 级流程取舍）不获 deathPath——它们不是真
      // 否决，标 deathPath 会占防复潮席位且使停车场清零条件永不可满足（终审实证 4C/5/6 归档蒸馏
      // 又产出 4 条底稿 D-485~488）
      cur.deathPath = /死路[：:]/.test(cur.reason || '') && !TEMPLATE_TITLE_RE.test(cur.title || '')
      hits.push(cur)
    }
    cur = null
  }
  for (const line of content.replace(/\r\n/g, '\n').split('\n')) {
    const h = line.match(DECISION_HEADER_RE)
    if (h) {
      flush()
      cur = { file, id: h[1], title: h[2].trim(), status: '', reason: '', revisitWhen: '', files: [], anchor: '', change: '', supersedesText: '', originId: '' }
      continue
    }
    if (!cur) continue
    // 锚点：单独标签先于字段链匹配（不在 DECISION_FIELD_RE 内，见常量处注释）
    const a = line.match(DECISION_ANCHOR_RE)
    if (a) { cur.anchor = a[1].trim(); continue }
    // 变更：单独标签读入（坑 decision-cross-change-id-shadow，2026-09-11 语义护栏 dogfood 首跑实证：
    // 域文件跨变更同号条目常见（D-xxx 是变更内局部序号），去重键须含变更名否则先到条目遮蔽后来者）
    const c = line.match(DECISION_CHANGE_RE)
    if (c) { cur.change = c[1].trim(); continue }
    const o = line.match(DECISION_ORIGIN_RE)
    if (o) { if (!cur.change) cur.change = o[1].trim(); continue }
    const oi = line.match(DECISION_ORIGINID_RE)
    if (oi) { cur.originId = oi[1].trim(); continue }
    const f = line.match(DECISION_FIELD_RE)
    if (!f) continue
    const value = f[2].trim()
    if (f[1] === '状态') cur.status = value.toLowerCase()
    else if (f[1] === '文件') cur.files = splitDecisionFiles(value)
    else if (f[1] === 'supersedes') cur.supersedesText = value
    else if (f[1] === '否决理由') cur.reason = value
    else if (f[1] === '复潮条件') cur.revisitWhen = value
    else if (!cur.reason) cur.reason = value // 理由：仅作 implemented（或否决理由缺失）时的回填
  }
  flush()
  return hits
}

/**
 * 解析 knowledge/decisions/ 决策库——扫描范围扩到 decisions/*.md，但只经 INDEX.md
 * Decisions 段路由行发现目标文件（路由行由 decision-distill 幂等维护）。
 * @param {string} indexDir knowledge 目录路径
 * @param {Array} [indexEntries] parseKnowledgeIndex 输出（缺省时自行解析 INDEX；传入时
 *   只解析这些条目中指向 decisions/ 的路由行，matchKnowledge 用它做「路由行已命中」过滤）
 * @returns {{ file: string, id: string, title: string, status: string, reason: string, revisitWhen: string }[]}
 *   路由行不存在/目标文件不存在/解析失败 → []（与无 decisions 库时行为完全一致）
 */
export function parseDecisionEntries(indexDir, indexEntries = null) {
  const routes = (indexEntries || parseKnowledgeIndex(indexDir)).filter(isDecisionRoute)
  const hits = []
  // 路由行按文件去重单解析（2026-10-14-decision-id-p2-hardening）：多条路由行指向同一域文件只解析
  // 一次——此前靠条目级折叠兜完全重复，legacy 不折叠后从源头消除重复
  const parsed = new Set()
  for (const route of routes) {
    const fileKey = String(route.file || '').replace(/\\/g, '/')
    if (parsed.has(fileKey)) continue
    parsed.add(fileKey)
    const filePath = join(indexDir, route.file)
    if (!existsSync(filePath)) continue // 路由行失效（域文件已删）→ 跳过不阻断
    hits.push(...parseDecisionFile(filePath, route.file))
  }
  // 带 change 条目按 file+id+change 去重（坑 decision-cross-change-id-shadow，2026-09-11 dogfood 实证：
  // 域文件跨变更同号条目常见，键须含变更名否则先到遮蔽——runtime.md 七个 D-001@v1 分属七变更）。
  // 无「变更：/来源：」行的 legacy 条目不再互折叠（2026-10-14-decision-id-p2-hardening：旧互折叠致
  // 同号 legacy 互相遮蔽——实测 2 条 implemented 条目永久隐身；路由单解析后完全重复已从源头消除）。
  const seen = new Set()
  return hits.filter(h => {
    if (!h.change) return true
    const key = `${h.file}#${h.id}#${h.change}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * 决策条目按代码文件路径反查（task-02，FR-02）——quick 语义护栏（task-03/05/06）的
 * 文件键引擎。条目命中源 = 「文件：」字段（cur.files）∪「锚点：」路径形态 token 提取
 * （anchorFilePaths 兜底）；查询侧与条目侧路径统一 POSIX 归一。
 * @param {string} indexDir knowledge 目录路径
 * @param {string[]} files 查询代码文件路径列表
 * @returns {{ [file: string]: Array<{ id: string, title: string, status: string, reason: string, file: string }> }}
 *   键 = 归一后的查询路径（结果键 ⊆ 查询集）；条目 file 字段沿 parseDecisionFile 既有
 *   口径（INDEX 相对 decisions/<域>.md 路径）；rejected 条目同样进结果（status 透传，
 *   消费方按需过滤）；无 decisions 库 / 路由失效 / 空查询 → {}。
 */
export function matchDecisionsByFiles(indexDir, files) {
  const queries = [...new Set(
    (Array.isArray(files) ? files : [files])
      .map(f => String(f || '').trim().replace(/\\/g, '/'))
      .filter(Boolean)
  )]
  if (queries.length === 0) return {}
  const querySet = new Set(queries)
  const result = {}
  for (const hit of parseDecisionEntries(indexDir)) {
    const sources = new Set([...(hit.files || []), ...anchorFilePaths(hit.anchor)])
    for (const src of sources) {
      if (!querySet.has(src)) continue
      if (!result[src]) result[src] = []
      result[src].push({ id: hit.id, title: hit.title, status: hit.status, reason: hit.reason, file: hit.file })
    }
  }
  return result
}

/** 决策展示行变更名限定词（2026-10-14-supersedes-mislink-and-change-display）：D-xxx 是变更内
 *  局部序号，跨变更同号条目常见（知识库 D-001@v1 ×296、其中 192 条同题）——四处展示面
 *  （{DECISION_HITS}/轻量道防复潮/knowledge-gate/decision-touch）经本函数统一渲染限定词消歧；
 *  change 缺失（legacy 无「变更：」行）固定降级「变更未记录」——不编造、不省略。
 *  单一源防四处文案漂移（与 deathPathNote 同址同规约）。 */
export function decisionChangeQualifier(change) {
  const c = String(change || '').trim()
  return c ? `变更 ${c}` : '变更未记录'
}

/** 死路注记短句提取（消费方渲染用）：理由里「死路：…」到首个句读为止；无标记时截前 60 字。
 *  单一源供 flow 知识注入段与 complete.js knowledge-gate 回显共用（2026-09-28-knowledge-inject-ranking）。 */
export function deathPathNote(reason) {
  const r = String(reason || '')
  const m = r.match(/死路[：:]\s*([^。；;，,\n]+)/)
  if (m) return m[1].trim()
  return r.slice(0, 60)
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 单个关键词是否命中上下文。
 * - 过短关键词（<2 字符）视为噪音，不参与匹配
 * - 非 ASCII（中文等）用子串匹配
 * - ASCII 关键词用词边界匹配，避免子串误命中（如 "DB" 不命中 "dashboard"）
 * 词边界口径（2026-11-02-knowledge-rank-denoise FR-02）：`_` 是词字符、`-` 是边界——
 * node 不命中 node_modules，但 worktree 仍命中 kebab-case 变更名（2026-05-29-worktree-*）。
 * 导出供评测适配层（eval/knowledge）复用同一判定——零行为变化。
 */
export function keywordMatchesContext(keyword, contextLower) {
  const kw = keyword.toLowerCase().trim()
  if (kw.length < 2) return false
  if (/[^\x00-\x7f]/.test(kw)) return contextLower.includes(kw)
  return new RegExp(`(^|[^a-z0-9_])${escapeRegex(kw)}([^a-z0-9_]|$)`).test(contextLower)
}

/** 检索结果 → 命中通道单源判定（routing/vector/fallback/scope，2026-11-05-knowledge-search-
 *  observability FR-04）：注入遥测 channel 字段与 search 面通道行同口径。放本叶子模块（而非
 *  knowledge-vector.js）——stages/execute.js 静态导入本函数，若从 knowledge-vector 导入会形成
 *  stages/index→execute→knowledge-vector→…→stages/index 的 TDZ 环（execute.js 头注释 2026-09-14
 *  实证同型坑）。json 判别键与各层构造方一致（fallbackByQueryShingles/buildResultFromPlatform/
 *  buildScopeRecallResult 的 json 标记）。 */
export function resultChannel(result) {
  const json = result && result.json
  if (!json) return 'routing'
  if (json.fallback) return 'fallback'
  if (json.vector) return 'vector'
  if (json.scope) return 'scope'
  return 'routing'
}

/** 查询词片抽取：CJK 连续段 bigram ＋ ≥4 字符 ASCII 词（小写；短词与标点数字不参与；
 *  纯 ASCII 查询不产词片——中文知识库，英文查询维持既有零命中行为）。
 *  snake/kebab 复合词保留整词并额外产出 ≥4 字符拆分片段（FR-02：查询 worktree_apply 时
 *  worktree、apply 仍可命中正文只写 worktree 的条目）。导出供评测与单测（零行为变化）。 */
export function queryShingles(taskContext) {
  const raw = String(taskContext || '')
  const shingles = new Set()
  if (/[\u4e00-\u9fff]/.test(raw)) {
    for (const w of raw.toLowerCase().match(/[a-z][a-z0-9_-]{3,}/g) || []) {
      shingles.add(w)
      if (/[_-]/.test(w)) {
        for (const part of w.split(/[_-]/)) if (part.length >= 4) shingles.add(part)
      }
    }
  }
  for (const seg of raw.match(/[\u4e00-\u9fff]+/g) || []) {
    for (let i = 0; i < seg.length - 1; i++) shingles.add(seg.slice(i, i + 2))
  }
  return [...shingles]
}

/** ASCII 词片词边界命中（CJK 词片 includes 即可）；转义防正则注入。
 *  边界口径与 keywordMatchesContext 统一：`_` 词字符、`-` 边界（FR-02）。 */
function asciiWordHit(sh, text) {
  if (!/^[a-z]/.test(sh)) return text.includes(sh)
  return new RegExp(`(^|[^a-z0-9_])${sh.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9_]|$)`, 'i').test(text)
}

/** 停车场文件（未归类 unmapped 域——decisions 与 fr 两面）：检索核心零返回，文件本身
 *  保留在盘上供人工直查（search 面以 parkingFiltered 披露指路）。2026-10-21-knowledge-tier-denoise
 *  FR-01，对齐 FR 注入面 2026-09-29-rot-retire-inject-cap 的 unmapped 过滤口径（停车场非行为域）。 */
const PARKING_FILES = new Set(['decisions/unmapped.md', 'fr/unmapped.md'])

/** file 是否停车场文件（decisions/fr unmapped；Windows 反斜杠归一后判等）。 */
export function isParkingFile(file) {
  return PARKING_FILES.has(String(file || '').replace(/\\/g, '/'))
}

/** 防复潮条目判定·无 score 门（2026-11-12-freeze-decision-recall FR-03 单一源）：
 *  死路 ∪ 否决 ∪ 带复潮条件。四处注入面（flow.js rejectedDecisions/scopeRejected、
 *  run/prompt.js {DECISION_HITS}、knowledge-graph.js scopeDecisionHits 遥测）共用，
 *  防「改了三处漏一处」的口径漂移（该处注释明写遥测须与实际渲染面对齐）。
 *  带复潮条件的 implemented 条目（能力冻结裁决）此前恒不进该集合——正是本变更的缺口。 */
export function isRecallRelevant(h) {
  return Boolean(h && (h.deathPath || h.status === 'rejected' || h.revisitWhen))
}

/** 防复潮条目判定·带主题重叠 score 门（2026-09-28-knowledge-gate-denoise 收紧口径）：
 *  rejected 与带复潮条件条目须 score>0（零主题重叠的靠状态蹭进回显是噪音源）；
 *  deathPath 不受 score 门约束（既有行为不变）。给 flow start 主段与 brainstorm 渲染段用。 */
export function isRecallRelevantScored(h) {
  return Boolean(h && (h.deathPath || ((h.status === 'rejected' || h.revisitWhen) && h.score > 0)))
}

/** 已修复条目显式词（FR-03，2026-11-02-knowledge-rank-denoise）：只认 INDEX display/anchor
 *  的显式词，不读正文 heading（锚点→heading 归一脆弱）；绿色标记不作唯一键（平台实测
 *  6 条绿色非词条目中 4 条是现行事实/债务，误杀代价高于漏 2 条已解决项）。 */
const RESOLVED_WORDS = /已修复|已解决|已退役/

/** 锚点/标题容错归一（坑 knowledge-hits-anchor-drift T4）：锚点三代规则并存（CLI slug /
 *  INDEX 手写 / 平台 slugify_anchor）对 emoji 前缀、点号、斜杠、首尾中划线的处理互不一致
 *  ——归一到「仅字母数字 + 小写」后比对，三代产物归一相等；截断（60 字符）由调用方前缀
 *  容忍处理。单一源：knowledge 命令校验与图谱 section 匹配（2026-11-02-scope-recall）共用。 */
export function normalizeAnchorForCompare(s) {
  return String(s || '').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase()
}

/** 条目是否「已知问题-已修复」类（默认注入/检索排除；--include-resolved 才返回）。
 *  双源判定（2026-11-03 接线）：① INDEX display/anchor 标题词（既有——覆盖未迁移到状态行格式的条目）
 *  ② 目标文件正文状态行（`- 状态：已修复/已解决/已退役`——4C 落盘后主判据）。任一命中即 resolved。 */
function isResolvedRoute(entry, knowledgeRoot) {
  const file = String(entry.file || '').replace(/\\/g, '/')
  const isKnownIssues = entry.category === 'Known Issues' || /(^|\/)known-issues\.md$/.test(file)
  if (!isKnownIssues) return false
  if (RESOLVED_WORDS.test(`${entry.display || ''} ${entry.anchor || ''}`)) return true
  // 正文状态行判据：读目标文件，按 anchor 匹配 heading 后查段内状态行
  if (knowledgeRoot && entry.anchor) {
    try {
      const content = readFileSync(join(knowledgeRoot, file), 'utf8')
      const key = normalizeAnchorForCompare(entry.anchor)
      const blocks = content.replace(/\r\n?/g, '\n').split(/^## /m).slice(1)
      for (const b of blocks) {
        const hn = normalizeAnchorForCompare(b.split('\n')[0])
        if (hn === key || (hn.length >= 6 && key.length >= 6 && (hn.startsWith(key) || key.startsWith(hn)))) {
          return /^\s*-\s*状态[：:]\s*(已修复|已解决|已退役)/m.test(b)
        }
      }
    } catch { /* 文件不可读回退标题词 */ }
  }
  return false
}

/**
 * 零命中查询侧词片回退（2026-09-29-decision-route-vocab）：路由行零命中时，只测「查询自己的
 * 词片」——逐 decisions 域文件数词片在条目文本（标题∪理由）的出现次数，落在「跨条目复现但
 * 非泛在」窗（count ∈ [2, max(2, floor(5%·条目数))]）→ 文件级命中（合成路由条目进 entries，CLI
 * search／digest 知识命中／门条目行三面共享）；条目级命中 = 该文件内含 ≥1 复现词片的条目
 * （score=复现词片数，消费方 score>0 资格判定兼容）。
 * 设计依据：入库侧词表派生死于「同窗词片按序截断=抽签」（unmapped n∈[2,3] 窗 1176 个、
 * 目标词排 759）；查询侧只测自身几十词片，无挑选无 cap。机制词栖息在理由文本（模板标题不
 * 含词形——Mouse B 实测四查全零的根因）。无可回退返回 null（保持既有零命中行为）。
 */
export function fallbackByQueryShingles(indexDir, taskContext) {
  const shingles = queryShingles(taskContext)
  if (shingles.length === 0) return null
  const all = parseDecisionEntries(indexDir)
  if (all.length === 0) return null
  const byFile = new Map()
  for (const h of all) {
    if (isParkingFile(h.file)) continue // 停车场文件不参与常规词片回退（FR-01）
    let st = byFile.get(h.file)
    if (!st) { st = { entries: [], texts: [] }; byFile.set(h.file, st) }
    st.entries.push(h)
    st.texts.push(`${h.title} ${h.reason || ''}`)
  }
  const corroborated = new Map()
  for (const [file, st] of byFile) {
    const text = st.texts.join('\n')
    const ceil = Math.max(2, Math.floor(st.entries.length * 0.05))
    const hits = new Set()
    for (const sh of shingles) {
      if (!asciiWordHit(sh, text)) continue
      const n = text.split(sh).length - 1
      if (n >= 2 && n <= ceil) hits.add(sh)
    }
    if (hits.size > 0) corroborated.set(file, hits)
  }
  if (corroborated.size === 0) return null
  const fbEntries = [...corroborated.entries()].slice(0, 3).map(([file, hits]) => ({
    category: 'Decisions',
    keywords: [...hits].slice(0, 5),
    file,
    anchor: '',
    display: `${file}（查询词片复现命中）`,
  }))
  const decisionHits = []
  for (const [file, hits] of corroborated) {
    for (const h of byFile.get(file).entries) {
      const text = `${h.title} ${h.reason || ''}`
      let mc = 0
      for (const sh of hits) if (asciiWordHit(sh, text)) mc++
      if (mc > 0) decisionHits.push({ ...h, score: mc })
    }
  }
  decisionHits.sort((a, b) =>
    (b.score - a.score) ||
    (((b.status === 'rejected' || b.deathPath) ? 1 : 0) - ((a.status === 'rejected' || a.deathPath) ? 1 : 0))
  )
  return {
    matched: true,
    entries: fbEntries,
    report: `Status: fallback matched (${[...corroborated.keys()].join(', ')} by query shingles)`,
    json: {
      matched: true, entry_count: fbEntries.length, fallback: true,
      entries: fbEntries.map((e) => ({ file: e.file, anchor: e.anchor, keywords: e.keywords, category: e.category })),
    },
    decisionHits,
  }
}

/**
 * 正文词片兜底（2026-11-06-knowledge-body-recall FR-01）：普通知识文件 `##` 段落语料的
 * 查询词片召回——四层检索既有语料均不含普通文件正文（根因见该变更 design），本通道补位。
 *
 * - 语料：INDEX 引用的普通知识文件（排除 decisions/fr 路由行——各有专用通道；排除停车场
 *   文件），按 `## ` 切段，段落=锚点级命中单元。
 * - 词片：复用 queryShingles（无新分词逻辑；纯 ASCII 查询零词片=零产出，既有语义边界）。
 * - 窗判定（D-002 段落覆盖数口径，非 decisions 通道的绝对次数窗）：词片**覆盖的段落数**
 *   n_segs ∈ [2, max(2, ceil(8% × 该文件段落总数))] 才算「跨段复现且非泛在」——绝对次数
 *   窗在正文语料会误杀稀有词（实测 5% 次数窗上限恒 2，正文出现 3-5 次的稀有词被误判泛在，
 *   依据 .sillyspec/.runtime/logs/bigram-stats.log：泛在词「目录」段覆盖 19.3%、「会话」
 *   11.9% vs 稀有词「重开」1.8%、「问题」3.7%，8% 取分界带）。
 * - 已修复段落过滤（FR-04）：段落含 `- 状态：已修复/已解决/已退役` 状态行时跳过（口径对齐
 *   isResolvedRoute 的正文状态行判据）。
 * - 无可命中段落返回 null（保持调用方零命中语义，对齐 fallbackByQueryShingles 契约）。
 */
export function fallbackByBodyShingles(indexDir, taskContext) {
  const shingles = queryShingles(taskContext)
  if (shingles.length === 0) return null
  const entries = parseKnowledgeIndex(indexDir)
  if (entries.length === 0) return null

  const byFile = new Map()
  for (const e of entries) {
    const file = String(e.file || '').replace(/\\/g, '/')
    // 专用通道文件（decisions/fr 路由行）与停车场不入正文语料
    if (/^decisions\//.test(file) || /^fr\//.test(file) || isParkingFile(file)) continue
    if (!byFile.has(file)) byFile.set(file, [])
    byFile.get(file).push(e)
  }

  const hits = []
  for (const [file] of byFile) {
    let content
    try {
      content = readFileSync(join(indexDir, file), 'utf8').replace(/\r\n?/g, '\n')
    } catch { continue /* 文件不可读跳过（fail-soft，对齐 isResolvedRoute 读取容错） */ }
    // `## ` 切段；段头之后的正文参与词片判定
    const blocks = content.split(/^## /m).slice(1)
    if (blocks.length === 0) continue
    const segs = blocks.map((b) => {
      const lines = b.split('\n')
      return { heading: lines[0].trim(), text: b.toLowerCase() }
    })
    // 已修复段落过滤（FR-04）
    const active = segs.filter((s) => !/^\s*-\s*状态[：:]\s*(已修复|已解决|已退役)/m.test(s.text))
    const ceil = Math.max(2, Math.ceil(active.length * 0.08))
    // 词片 → 覆盖段落数（段落覆盖口径）；窗内词片按段落聚合
    const segHitCount = new Map()
    const inWindow = new Set()
    for (const sh of shingles) {
      let n = 0
      for (const s of active) if (s.text.includes(sh)) n++
      if (n >= 2 && n <= ceil) {
        inWindow.add(sh)
        for (const s of active) if (s.text.includes(sh)) segHitCount.set(s, (segHitCount.get(s) || 0) + 1)
      }
    }
    if (inWindow.size === 0) continue
    const entry = byFile.get(file)[0]
    for (const s of active) {
      const score = segHitCount.get(s) || 0
      if (score === 0) continue
      hits.push({
        file,
        anchor: s.heading,
        keywords: [...inWindow].filter((sh) => s.text.includes(sh)),
        display: `${s.heading}（正文词片命中）`,
        category: entry.category || '',
        score,
      })
    }
  }
  if (hits.length === 0) return null
  hits.sort((a, b) => b.score - a.score)
  const top = hits.slice(0, 10)
  return {
    matched: true,
    entries: top,
    report: `Status: body fallback matched (${top.length} segments in ${byFile.size} files)`,
    json: {
      matched: true, entry_count: top.length, fallback: true, bodyFallback: true,
      entries: top.map((e) => ({ file: e.file, anchor: e.anchor, keywords: e.keywords, category: e.category })),
    },
  }
}

/**
 * 用任务上下文匹配知识条目
 * @param {string} indexDir - knowledge 目录路径
 * @param {string} taskContext - 任务上下文（task 名称 + 描述，用于关键词匹配）
 * @returns {{ matched: boolean, entries: Array, report: string, json: object,
 *   decisionHits: Array<{ file: string, id: string, title: string, status: string, reason: string, revisitWhen: string, deathPath?: boolean, score?: number }}> }}
 *   matched/entries/report/json 既有四字段结构与语义不变；decisionHits（task-04 新增）= 任务上下文
 *   命中的 Decisions 路由行所指向 decisions/<域>.md 内的全部 D-xxx@vN 条目，rejected 优先排序；
 *   无 decisions 库 / 路由行未命中 → decisionHits: []（其余字段行为与现状一致）。
 */
export function matchByRouting(indexDir, taskContext, opts = {}) {
  const indexPath = join(indexDir, 'INDEX.md')

  // INDEX.md 不存在
  if (!existsSync(indexPath)) {
    return {
      matched: false,
      entries: [],
      report: 'Status: no matches (INDEX.md not found)',
      json: { matched: false, entry_count: 0, entries: [] },
      decisionHits: []
    }
  }

  const allEntries = parseKnowledgeIndex(indexDir)
  if (allEntries.length === 0 || !taskContext) {
    return {
      matched: false,
      entries: [],
      report: 'Status: no matches',
      json: { matched: false, entry_count: 0, entries: [] },
      decisionHits: []
    }
  }

  const contextLower = taskContext.toLowerCase()
  const matchedRaw = allEntries.filter(entry => {
    return entry.keywords.some(kw => keywordMatchesContext(kw, contextLower))
  })
  // 停车场过滤（FR-01，2026-10-21-knowledge-tier-denoise）：unmapped 路由行不进命中集；
  // 只命中停车场行 → 按零命中处理（hybrid 链继续走向量/图/词片层），json.parkingFiltered
  // 披露被滤文件供 search 面提示人工直查（可见性不因去噪丢失）。
  const parkingFiltered = [...new Set(matchedRaw.filter((e) => isParkingFile(e.file)).map((e) => e.file))]
  const parkingExcluded = matchedRaw.filter((e) => !isParkingFile(e.file))
  // 已修复过滤（FR-03，2026-11-02-knowledge-rank-denoise）：known-issues 显式词条目默认排除，
  // includeResolved 才返回；json.resolvedFiltered 披露（仿 parkingFiltered）。
  const resolvedFiltered = opts.includeResolved ? [] : parkingExcluded.filter((e) => isResolvedRoute(e, indexDir))
  const resolvedFiles = [...new Set(resolvedFiltered.map((e) => e.file))]
  const resolvedNote = resolvedFiles.length > 0
    ? { resolvedFiltered: resolvedFiles, resolvedNote: '已修复条目已过滤——需查看加 --include-resolved' }
    : {}
  const matchedAll = parkingExcluded.filter((e) => !resolvedFiltered.includes(e))

  // 路由行分离（FR-04，2026-11-02-knowledge-rank-denoise）：fr/decisions 路由行不进面向人的
  // entries（各有 decisionHits / readActiveFrDigest 专用通道），改走条件式 routeHits——
  // 消费面据此出指针行，避免静默丢失 implemented 决策与 FR 的可见性；顶层键仅在非空时出现
  // （无路由行命中的场景保持旧四键+decisionHits 结构不变）。
  const isRouteRow = (e) => isDecisionRoute(e) || /^fr\//.test(String(e.file || '').replace(/\\/g, '/'))
  const humanEntries = matchedAll.filter((e) => !isRouteRow(e))
  const routeHits = matchedAll.filter(isRouteRow)

  // DF 相关度排序（FR-05，2026-11-02-knowledge-rank-denoise）：分母 = entries 可展示语料
  // （排除 fr/decisions 路由行、停车场、已修复条目）；命中数优先 → Σ(1/DF) 破平 → INDEX 行序兜底。
  // 泛词（出现在大量路由行的流程词）权重被压缩，长尾具体词上浮；同分顺序确定（重复运行一致）。
  const humanCorpus = allEntries.filter((e) => !isRouteRow(e) && !isParkingFile(e.file) && !isResolvedRoute(e, indexDir))
  const dfMap = new Map()
  for (const e of humanCorpus) {
    const seenKw = new Set()
    for (const kw of e.keywords) {
      const k = String(kw).toLowerCase()
      if (seenKw.has(k)) continue
      seenKw.add(k)
      dfMap.set(k, (dfMap.get(k) || 0) + 1)
    }
  }
  const scoredHuman = humanEntries.map((e, i) => {
    const matchedKws = [...new Set(e.keywords.map((k) => String(k).toLowerCase()))]
      .filter((k) => keywordMatchesContext(k, contextLower))
    const hits = matchedKws.length
    const rarity = matchedKws.reduce((s, k) => s + 1 / Math.max(1, dfMap.get(k) || 1), 0)
    return { e, i, hits, rarity }
  })
  scoredHuman.sort((a, b) => (b.hits - a.hits) || (b.rarity - a.rarity) || (a.i - b.i))
  const rankedHuman = scoredHuman.map((x) => x.e)

  if (rankedHuman.length === 0 && routeHits.length === 0) {
    return {
      matched: false,
      entries: [],
      report: 'Status: no matches',
      json: { matched: false, entry_count: 0, entries: [], ...(parkingFiltered.length > 0 ? { parkingFiltered } : {}), ...resolvedNote },
      decisionHits: []
    }
  }

  const sources = [...rankedHuman, ...routeHits].map(e => {
    const base = e.anchor ? `${e.file}#${e.anchor}` : e.file
    return ` - ${base}`
  }).join('\n')

  const report = [
    'Knowledge Context',
    '─────────────────',
    `Status: matched`,
    `Entries: ${rankedHuman.length}`,
    ...(routeHits.length > 0 ? [`Route hits: ${routeHits.length}`] : []),
    'Sources:',
    sources
  ].join('\n')

  const json = {
    matched: true,
    entry_count: rankedHuman.length,
    entries: rankedHuman.map(e => ({
      file: e.file,
      anchor: e.anchor,
      keywords: e.keywords,
      category: e.category
    })),
    ...(routeHits.length > 0 ? {
      routeHits: routeHits.map(e => ({ file: e.file, anchor: e.anchor, keywords: e.keywords, category: e.category })),
    } : {}),
    ...resolvedNote
  }

  // decisionHits（task-04）：任务上下文命中的 Decisions 路由行 → 解析其指向的
  // decisions/<域>.md 内全部条目；防复潮优先（rejected ∪ 死路注记）＋组内按查询×标题
  // bigram 重叠率降序（2026-09-28-knowledge-inject-ranking：此前 rejected 优先＋文件序，
  // 空标题无关条目以文件序霸占回显前 N、相关条目沉底——实测 枚举/开放世界 查询下
  // D-001@v1 排 148/188 位）。重叠判据复用 fr-index frTitleOverlap（字符 bigram，
  // 封闭面非语义判定）。
  // 不引入新顶层 hits 字段，不改 matched/entries/report/json 四个既有键。
  const decisionRoutes = routeHits.filter(isDecisionRoute)
  const allDecisionHits = decisionRoutes.length > 0 ? parseDecisionEntries(indexDir, decisionRoutes) : []
  // 评分文本 = id＋标题；评分前剥除数字与标点（2026-09-28-knowledge-score-denoise：{DECISION_HITS}
  // 场景 taskContext=ASCII 变更名，日期「2026-09-28」与 id「D-009@v1」共享 -0/09 数字 bigram 即
  // 反超死路条目——数字噪音在无内容词场景主导排序；只计内容字符后该场景全零分 → 平局 →
  // 死路先验接管）。近义措辞（查询词只在理由不在标题）同样由零分平局裁决兜底。
  // 刻意不把理由并进评分文本：Jaccard 比率偏爱短文本——短理由无关条目（「与需求直接冲突」共享
  // 一个 bigram 即得高比率）会压过长理由被稀释的相关条目，实测复现；宁用零分平局先验。
  const contentChars = (s) => String(s || '').replace(/[\d\p{P}\s_]+/gu, ' ')
  const relScore = (h) => frTitleOverlap(contentChars(taskContext), contentChars(`${h.id} ${h.title}`))
  // 基线降位（2026-11-04-archive-baseline-entry，FR-03）：同文件内叙事基线（原编号 D-000@）
  // 排在人工条目之后——基线是补充叙事（标题=变更标题+首句，bigram 天然富集，relScore 常
  // 虚高），人工条目才是检索正主；跨文件保持既有得分序（降位仅在同文件双条目竞争时生效）。
  const isBaselineEntry = (h) => BASELINE_ORIGIN_RE.test(h.originId || '')
  const byOverlapDesc = (a, b) => {
    if (a.file === b.file) {
      const ab = isBaselineEntry(a), bb = isBaselineEntry(b)
      if (ab !== bb) return ab ? 1 : -1
    }
    return (relScore(b) - relScore(a)) || ((b.deathPath ? 1 : 0) - (a.deathPath ? 1 : 0))
  }
  const decisionHits = [
    ...allDecisionHits.filter((h) => h.status === 'rejected' || h.deathPath).sort(byOverlapDesc),
    ...allDecisionHits.filter((h) => h.status !== 'rejected' && !h.deathPath).sort(byOverlapDesc),
  ].map((h) => ({ ...h, score: relScore(h) }))

  return {
    matched: true,
    entries: rankedHuman,
    ...(routeHits.length > 0 ? { routeHits } : {}),
    report,
    json,
    decisionHits,
  }
}

/**
 * 同步检索入口（既有行为不变）：路由 tag 命中 →（零命中）本地词片复现回退 → 空。
 * 异步三层入口（平台向量优先于本地回退）见 knowledge-vector.js matchKnowledgeHybrid
 * （2026-09-29-knowledge-vector-recall）——同步调用方与既有测试全部走本函数。
 */
export function matchKnowledge(indexDir, taskContext, opts = {}) {
  const r = matchByRouting(indexDir, taskContext, opts)
  if (r.matched) return r
  const fb = fallbackByQueryShingles(indexDir, taskContext)
  if (fb) return fb
  // 停车场兜底通道（4D 解禁，2026-11-03）：非停车场全部零命中时逐条匹配停车场 rejected/死路
  // ——cap 3，标记 parking:true（不进 DF 分母、不解禁路由行）；底稿资格门已确保模板不获 deathPath。
  // 保留 parkingFiltered 披露（tier-denoise FR-01 契约）。
  const shingles = queryShingles(taskContext)
  if (shingles.length > 0) {
    const all = parseDecisionEntries(indexDir)
    const parkingHits = all.filter(h =>
      isParkingFile(h.file) && (h.status === 'rejected' || h.deathPath) &&
      shingles.some(sh => asciiWordHit(sh, `${h.title} ${h.reason || ''}`))
    ).slice(0, 3)
    if (parkingHits.length > 0) {
      const parkingFiles = [...new Set(all.filter(h => isParkingFile(h.file)).map(h => h.file))]
      return {
        matched: true,
        entries: [{
          category: 'Decisions',
          keywords: ['parking'],
          file: 'decisions/unmapped.md',
          anchor: '',
          display: `decisions/unmapped.md（停车场兜底命中 ${parkingHits.length} 条 rejected/死路）`,
        }],
        report: 'Status: parking-fallback matched',
        json: { matched: true, entry_count: 1, parking_fallback: true, parking: true, ...(parkingFiles.length > 0 ? { parkingFiltered: parkingFiles } : {}) },
        decisionHits: parkingHits.map(h => ({ ...h, parking: true })),
      }
    }
  }
  return r
}
