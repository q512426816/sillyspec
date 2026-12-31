/**
 * flow-review.js — 轻量变更独立评审（2026-09-25-thin-review-slice；2026-12-30 按需化）。
 *
 * 定档哲学（按需独立评审，2026-12-30-review-on-demand-simplification）：独立评审是可选能力，
 * 默认不要求——正常收口走确定性检查（实测门 / 验证证据一致性 / 交付归属对账 / risk-recheck）。
 *   ① 显式声明通道（唯一要求入口）——`flow start --review`（flow-state review_force=true）
 *      一票要求完整评审（L2）；`--no-review` 兼容保留（默认已豁免）。
 *   ② 风险提示信号（非阻断，仅提示用户可按需要求独立评审，不再自动升级）：
 *      高危交付语义词（承诺词）/ 盲维四问实质作答 / 不可逆面 / 交付 diff 原语 / 决策密度 /
 *      交付边界结构载体（delivery-boundary.json / delivery-proposal.json）。
 *   ③ 1/4 抽查采样已关闭（sampled 恒 false；sampleBucket 保留导出兼容，不再参与定档）。
 *
 * 豁免 ≠ 免责：确定性检查（实测门/证据一致性/交付归属/risk-recheck）仍是收口硬门。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DESIGN_QUESTIONS as DESIGN_QUESTIONS_FALLBACK } from './flow-draft.js'
import { PRIMITIVE_RE, IRREVERSIBLE_PATH_RE, IRREVERSIBLE_DDL_RE } from './risk-signals.js'
import { RISK_DIMENSIONS, parseRiskTriage, computeEffectiveRelevant } from './risk-triage.js'
export { PRIMITIVE_RE, IRREVERSIBLE_PATH_RE, IRREVERSIBLE_DDL_RE } from './risk-signals.js'

/** 高危交付语义承诺词（按需评审风险提示信号——命中入 riskHints，不再自动要求评审）。
 * 2026-09-25-platform-feedback-batch2 D 收敛：移除「幂等」
 * （实现手段非交付语义，由 diff 原语面覆盖）；保留的七个词均为面向用户的交付语义承诺。 */
const PROMISE_RE = /at[- ]least[- ]once|exactly[- ]once|不丢失|不重复|不丢不重|不重不漏|串台/i

/** adopted（头脑风暴预段）design 无槽时的机制词全文扫描（窄表防误报）。 */
const MECHANISM_RE = /乱序|并发写|竞态|死锁|事务隔离|AbortSignal|多实例串|游标推进/

/** 盲维四问「自述不适用」整声明变体（2026-10-12-review-na-variant）：两仓实测 12/228 实质
 *  作答误升级——整体不适用声明写成「四问全 n/a：」「均不适用」「边界并发四问：不适用：」等
 *  前缀而非「不适用」开头，被 /^不适用/ 机械判成实质作答（误伤样例：纯 CSS 变更 hover-polish
 *  起子代理评审）。窄口径只认整声明开头：可选前缀 + 可选冒号 + 可选限定词 + 不适用|n/a；
 *  逐问编号形态（「1. 乱序：n/a。…」）不聚合——该形态常含逐维实质推理，升级是设计内行为。
 *  前缀声明语义与旧 /^不适用/ 同型（「不适用，但…」旧版本就按开头豁免），加宽词表不加新
 *  语义维度；漏报兜底：承诺词/diff 原语/edit_ratio 三路风险提示信号（按需独立评审下仅非阻断提示，
 *  不再自动要求评审）。 */
const NA_ANSWER_RE = /^(?:盲维四问|边界并发四问|四问)?\s*[:：]?\s*(?:全部|均|皆|都|全)?\s*(?:不适用|n\/a\b)/i

/** design 作答面否定语境消解（2026-10-05-review-promise-negation）：盲维第 4 问作答讨论
 * 作用域风险时，「无串台面」「不会串台」「杜绝串台」等否定短语按字面命中 PROMISE_RE 触发
 * 误报（实测：两行 console.log 的变更被定档高危起子代理评审）。「串台」是名词性风险词——
 * 承诺语态必有断言修饰（与「不丢失」类「不X」形态承诺词本质不同），否定前缀 + 短距内的
 * 「串台」先替换为占位符再扫；「解决串台」「仍有串台」等非否定语境保留命中。仅 design
 * 作答面应用——input/proposal/requirements 承载用户原话，承诺口径零放松。后缀否定
 * （「串台为零」）不覆盖：中文技术作答主流为前缀否定，为此加规则的复杂度不划算。
 * 整词「不串台」追加（2026-10-06-review-anchor-and-negation 实测：词表无裸「不」形态，
 * design 作答「前缀过滤不串台」字面误报）——只加三字整词不加裸「不」前缀：
 * 「不排除串台」「不排除有串台」是风险自认（保留命中），裸前缀会把它们误消解。 */
const NEGATED_CROSSTALK_RE = /(?:不会|不存在|没有|无|零|防|杜绝|避免|不含|免)[^\n]{0,8}?串台|不串台/g

/** 风险自认形态（评审 P2 修复）：「无法杜绝串台」「难免串台」「避免不了串台」否定的是
 * 「阻止」而非风险本身——语义=承认风险在场，必须保留命中。这类形态在场时整段保守
 * 不消解（宁可多提示不可漏报）；「杜绝串台」等安全声明无引导词不受影响。 */
const RISK_ADMITTING_RE = /(?:无法|未能|没能|不可能不)[^\n]{0,8}?(?:杜绝|避免|防止|阻止|消除|防)[^\n]{0,8}?串台|(?:难免|避免不了|避不了|少不了)[^\n]{0,4}?串台/
function stripNegatedCrosstalk(text) {
  const t = String(text || '')
  if (RISK_ADMITTING_RE.test(t)) return t
  // 占位符本身禁含「串台」二字——消解产物若残留原词，PROMISE_RE 照样命中（首版实测自坑）
  return t.replace(NEGATED_CROSSTALK_RE, '〔已消解〕')
}

/** 豁免抽查采样：确定性哈希 1/4 定额（2026-12-30 按需独立评审起停用——sampleBucket 保留
 *  导出仅作兼容/夹具命名参考，不再参与定档；SALT 防碰巧连坐）。 */
const SAMPLE_SALT = 7

// ── 三档判定与机械筛（2026-12-04-review-pipeline-tiers）──
// 不可逆面信号词表已迁至 risk-signals.js（Layer 0 叶），本模块 import 后 re-export。
// 非代码面（L0 机械筛）：文档、测试、锁文件、生成物。`.sillyspec/` 为流程治理面。
const NONCODE_PATH_RE = /^(?:docs\/|test\/|tests\/|__tests__\/|\.sillyspec\/|dist\/|build\/)|(?:\.md$|\.test\.[^/]+$|\.spec\.[^/]+$|\.lock$|package-lock\.json$|pnpm-lock\.yaml$|yarn\.lock$|\.min\.js$)/i

/** 不可逆面信号（L2）：patch 路径 + DDL 关键词 + 跨仓冻结面 repos>1。 */
function detectIrreversibleSignals(patchText, changeDir) {
  const signals = []
  const text = String(patchText || '')
  const paths = [...text.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1].trim()).filter((p) => p && p !== 'dev/null')
  for (const p of paths) {
    if (IRREVERSIBLE_PATH_RE.test(p)) { signals.push(`不可逆面路径：${p}`); break }
  }
  const ddl = text.match(IRREVERSIBLE_DDL_RE)
  if (ddl) signals.push(`不可逆 DDL/数据操作：${ddl[0]}`)
  try {
    const meta = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8'))
    const repos = meta && meta.scopeAudit && Array.isArray(meta.scopeAudit.repos) ? meta.scopeAudit.repos : []
    if (repos.length > 1) signals.push(`跨仓冻结面 ${repos.length} 仓`)
  } catch { /* 单仓/不可读 → 不加信号 */ }
  return signals
}

/**
 * 文件级机械筛（L0 零 LLM）：解析 change.patch 的 `+++ b/<path>`，切代码面/非代码面。
 * fail-soft：空 patch / 非 diff 文本返回空数组，不抛错。
 * @returns {{ codeFiles: string[], nonCodeFiles: string[] }}
 */
export function filterReviewableFiles(patchText) {
  const codeFiles = []
  const nonCodeFiles = []
  for (const m of String(patchText || '').matchAll(/^\+\+\+ b\/(.+)$/gm)) {
    const p = m[1].trim()
    if (!p || p === 'dev/null') continue
    if (NONCODE_PATH_RE.test(p)) nonCodeFiles.push(p)
    else codeFiles.push(p)
  }
  return { codeFiles: [...new Set(codeFiles)], nonCodeFiles: [...new Set(nonCodeFiles)] }
}

/** 按目录挂规则集（L1 快评；通用组兜底）。match 顺序即优先级，首个命中即用。 */
export const REVIEW_RULESETS = [
  {
    match: /^src\/stages\//,
    name: 'prompt 契约',
    rules: ['step 输出文件名/步骤顺序/占位符改动须与 docs/prompt 镜像、file-lifecycle 描述一致', 'prompt 文案改动不得改变既有门禁的硬校验口径'],
  },
  {
    match: /^src\/hooks\//,
    name: '路径安全',
    rules: ['Windows/POSIX 路径与分隔符兼容', 'fail-open/fail-closed 选择须显式且与拦截目标一致', '不得拦截非目标文件'],
  },
  {
    match: /^docs\/prompt\//,
    name: '镜像一致',
    rules: ['镜像正文须与 src/stages 源逐字一致；改源后重跑 _extract/_sync/_verify'],
  },
  { match: /.*/, name: '通用行为', rules: ['行为契约与 FR 一致', '高风险行为有自动化测试或有效验证', '错误路径 fail 语义明确'] },
]

/** 预算行（effort / max_tokens / timeout）——未配置返回 null（零注入）。 */
/**
 * 「用户原始需求输入」段（L1/L2 共用，task-05 / FR-04 / D-010@v1）：originalInput = extractFlowOriginalInput(changeDir)。
 * 在场 → 原文整块（多行完整，D-010 ①）+ 四分口径（只有 (a) 类可作判据）；缺源 → 显式「无法核验、禁止假装通过」告警。
 */
function originalInputLines(originalInput, changeDir) {
  const head = '【用户原始需求输入（CLI 直采 flow-state.input——交付范围完整性的唯一判据；来源四分：只有本段原文可作「原始需求」，(b) Agent 转述/(c) 确认类回答/(d) Agent 输出不得冒充）】'
  if (!originalInput || originalInput.available !== true) {
    return ['', head, `⚠️ 原始来源缺失：${originalInput && originalInput.reason ? originalInput.reason : 'flow-state.yaml 无 input 原文'}——无法核验交付范围完整性，禁止假装通过：「交付范围完整性」项必须标 gap/cannot_verify。`]
  }
  const text = String(originalInput.text)
  const body = text.length > 2400 ? [text.slice(0, 2400), `…（原文超 2400 字符截断——需全文时 Read ${join(changeDir, 'flow-state.yaml')}）`] : text.split('\n').map((l) => '  ' + l)
  return ['', head, '  （来源通道未核验：用户亲手输入 vs agent 代传 --input 未知——按原文对照，不默认等同完整原话）', ...body]
}
// P1-2 FR-02（2026-12-30-cli-tick-hint-and-review-prompt-slim）：交付范围完整性项按信号三态裁剪。
// 核心范围检查（多独立目标/隐式缩减/遗漏/口头拆分/原来源缺失 cannot_verify）恒在；
// MASTER 防误触发与延期/architectureAssessment 细则仅在「有信号」或「不确定（null）」时保留，
// 明确无信号（false）时省略以缩短任务书。
const SCOPE_CORE_L2 = '交付范围完整性（必答）：对照上方「用户原始需求输入」独立核查是否存在多个独立验收目标、隐式缩减、遗漏交付项或口头建议拆分但未落盘 delivery-proposal.json；原始来源缺失或仅确认类回答时标 gap/cannot_verify，禁止假装通过。'
const SCOPE_MASTER_L2 = ' MASTER 防误触发——拆分建议/提案是否仅在用户明确要求或同时满足三条件（多个可独立验收的交付结果；分别交付/验收/发布/归档/回滚/独立治理的真实需要；单变更 + Wave/批量/跨仓无法合理满足）时提出，并说明了保持单变更的具体问题与拆分收益；仅因工作量/复杂度/文件数/模块数/角色数/页面数/上下文压力/并行开发需要而建议拆分，或对可单变更完整承接的多验收标准/多需求/多模块需求出现无必要拆分建议、MASTER.md、拆分提案、专属拆分确认或子包创建，应标 gap；普通单变更若被新增必填长表/必调命令/额外确认轮次或要求主动声明「不拆分」也应标 gap；'
const SCOPE_DEFER_L2 = ' 同时核查延期绕过：有 deferred/cancelled 时 architectureAssessment 在场且覆盖全部原始项、deferrals.kind 与用户原话一致、masterAlternative.viable 双向（true 须已展示 / false 须属实）；缺口标 gap。'
const SCOPE_CORE_L1 = '交付范围完整性：对照上方「用户原始需求输入」核查有无多独立验收目标/隐式缩减/遗漏交付项/口头拆分未提案；原始来源缺失标 cannot_verify，禁止假装通过。'
const SCOPE_MASTER_L1 = ' MASTER 防误触发：是否出现无必要拆分建议/MASTER.md/拆分提案/专属拆分确认/子包创建（除非用户明确要求或同时满足三条件并说明单变更具体问题与拆分获得的实际收益，仅因规模/复杂度/工作量/文件数/模块数/角色数/页面数/上下文压力/并行开发建议拆分应标 gap）；'
const SCOPE_DEFER_L1 = ' 同时核查延期绕过：有 deferred/cancelled 时 architectureAssessment 在场覆盖全部原始项、deferrals.kind 与用户原话一致、masterAlternative.viable 双向（true 须已展示 / false 须属实）缺则标 gap。'

const SPLIT_SIGNAL_RE = /拆分|MASTER|master\.md|split-child|子包|delivery-proposal|独立(?:交付|验收|目标)|多(?:个)?独立|多目标/i
const DEFER_SIGNAL_RE = /延期|延后|deferred|cancelled|architecture[\s_-]*assessment|masterAlternative/i

/**
 * 交付范围裁剪信号三态检测（FR-02）：true=有信号；false=明确无信号（可省略细则）；
 * null=信号不可判定（原来源缺失/目录不可读 → 保守保留）。纯只读。
 * @returns {{ split: boolean|null, deferral: boolean|null, uncertain: boolean, sources: string[] }}
 */
export function detectScopeSignals({ changeDir = null, originalInput = null } = {}) {
  const sources = []
  if (!originalInput || originalInput.available !== true || !String(originalInput.text || '').trim()) {
    return { split: null, deferral: null, uncertain: true, sources }
  }
  if (!changeDir || !existsSync(changeDir)) return { split: null, deferral: null, uncertain: true, sources }
  const parts = [String(originalInput.text || '')]
  sources.push('originalInput')
  try {
    for (const f of ['requirements.md', 'design.md', 'proposal.md', 'delivery-proposal.json']) {
      const p = join(changeDir, f)
      if (existsSync(p)) {
        parts.push(readFileSync(p, 'utf8'))
        sources.push(f)
      }
    }
  } catch { return { split: null, deferral: null, uncertain: true, sources } }
  const text = parts.join('\n')
  let split = SPLIT_SIGNAL_RE.test(text)
  let deferral = DEFER_SIGNAL_RE.test(text)
  try {
    if (existsSync(join(changeDir, 'delivery-proposal.json'))) split = true
    const names = readdirSync(changeDir)
    if (names.some((n) => /architecture[\s_-]*assessment/i.test(n))) deferral = true
  } catch { return { split: null, deferral: null, uncertain: true, sources } }
  return { split, deferral, uncertain: false, sources }
}

/** 按三态信号拼装交付范围完整性检查项（L1/L2）。 */
export function buildDeliveryScopeItem(level = 'L2', signals = null) {
  const isL2 = level === 'L2'
  const s = signals || {}
  const core = isL2 ? SCOPE_CORE_L2 : SCOPE_CORE_L1
  const master = isL2 ? SCOPE_MASTER_L2 : SCOPE_MASTER_L1
  const defer = isL2 ? SCOPE_DEFER_L2 : SCOPE_DEFER_L1
  let out = core
  if (s.split !== false) out += master
  if (s.deferral !== false) out += defer
  return out
}

function budgetLine(budget) {
  if (!budget) return null
  const parts = []
  if (budget.effort) parts.push(`effort=${budget.effort}`)
  if (budget.maxTokens) parts.push(`max_tokens=${budget.maxTokens}`)
  if (budget.timeoutSec) parts.push(`timeout=${budget.timeoutSec} 秒`)
  return parts.length > 0 ? `【预算】${parts.join(' / ')}（到达即止；材料不足以作答写 cannot_verify）` : null
}
export function sampleBucket(name) {
  let h = 0
  for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0
  return (((h ^ SAMPLE_SALT) >>> 0) % 4) === 0
}

/** 读 AGENT 槽作答（标记行之后到下一标记/标题之前的非空行拼接）。 */
function readSlotAnswer(text, markerRe) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  let inSlot = false
  const buf = []
  for (const line of lines) {
    if (markerRe.test(line)) { inSlot = true; continue }
    if (inSlot && (/^<!--/.test(line) || /^#{1,6}\s/.test(line))) break
    if (inSlot) buf.push(line)
  }
  return buf.join('\n').trim()
}

/**
 * design 四节已答判定（v1 AGENT 槽 / v2 节作答双格式——status 与 task tick 共享单一源，
 * 2026-10-19-approve-gate-tick-nudge FR-03 上移；判据与 flow status 原内联逻辑逐字一致：
 * v1 = 槽标记行后紧跟非空行的槽数 ≥3；v2 = DESIGN_QUESTIONS 四节实质作答（问题行剥离）≥3）。
 */
export function designSectionsFilled(dText, { st } = {}) {
  const text = String(dText || '').replace(/\r\n/g, '\n')
  if (!text) return false
  if (/<!--AGENT:槽\d+/.test(text)) {
    return Array.from(text.matchAll(/<!--AGENT:槽\d+[^\n]*-->\n(\S)/g)).length >= 3
  }
  const isV3 = st?.doc_protocol === 'v3' || (st == null && /^##\s+风险自判/m.test(text))
  if (isV3) {
    const triage = parseRiskTriage(text)
    if (triage.invalid.length > 0 || triage.missing.length > 0) return false
    const approach = readV2SectionAnswer(text, DESIGN_QUESTIONS_FALLBACK.sections[0].heading, DESIGN_QUESTIONS_FALLBACK)
    if (!approach) return false
    const eff = computeEffectiveRelevant({ triage, supplemented: st?.risk_recheck?.supplemented || [] })
    for (const key of eff) {
      const dim = RISK_DIMENSIONS.find((d) => d.key === key)
      const sec = DESIGN_QUESTIONS_FALLBACK.sections.find((s) => s.key === key)
      if (!dim || !sec) return false
      const ans = readV2SectionAnswer(text, sec.heading, DESIGN_QUESTIONS_FALLBACK)
      if (!ans) return false
    }
    return true
  }
  try {
    return DESIGN_QUESTIONS_FALLBACK.sections.filter((s) => readV2SectionAnswer(text, s.heading, DESIGN_QUESTIONS_FALLBACK)).length >= 3
  } catch { return false }
}

function readFlowStateSafe(changeDir) {
  try {
    const p = join(changeDir, 'flow-state.yaml')
    if (!existsSync(p)) return null
    return readFileSync(p, 'utf8')
  } catch { return null }
}

/**
 * micro 极简变更形态判定（评审任务书材料/检查单按形态适配）：flow-state 写有 `mode: micro`
 * （flow start --micro 落盘），或 requirements.md 与 design.md 均缺席而 tasks.md 在场
 * （micro 只起草 tasks.md + micro_anchor，无三件规格文档）。非 micro 一律 false。
 */
function detectMicroForm(changeDir) {
  if (!changeDir) return false
  const raw = readFlowStateSafe(changeDir)
  if (raw && /^mode:\s*['"]?micro['"]?\s*$/m.test(raw)) return true
  return !existsSync(join(changeDir, 'requirements.md'))
    && !existsSync(join(changeDir, 'design.md'))
    && existsSync(join(changeDir, 'tasks.md'))
}

function stateDocProtocol(changeDir, st) {
  if (st && typeof st === 'object' && st.doc_protocol) return st.doc_protocol
  const raw = readFlowStateSafe(changeDir)
  if (!raw) return null
  const m = raw.match(/^doc_protocol\s*:\s*['"]?(v\d+)['"]?\s*$/m)
  return m ? m[1] : null
}

function stateSupplemented(changeDir, st) {
  if (st && st.risk_recheck && Array.isArray(st.risk_recheck.supplemented)) return st.risk_recheck.supplemented
  try {
    const raw = readFlowStateSafe(changeDir)
    if (!raw) return []
    const block = raw.match(/risk_recheck:[\s\S]*?supplemented:\s*\[([^\]]*)\]/)
    if (block) return block[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
  } catch { /* fail-closed */ }
  return []
}

function isNaAnswerOnly(answer) {
  const lines = String(answer || '').split('\n').map((l) => l.trim()).filter(Boolean)
  if (lines.length === 0) return false
  return lines.every((l) => NA_ANSWER_RE.test(l))
}

/**
 * 读 v2 纯 markdown design 节作答（2026-10-04-thin-docs-v2）：节标题行到下一节标题之间的
 * 非空行，剥离四问原文行（DESIGN_QUESTIONS 单一源同源引入——独立字符串会被评审实证为
 * 镜像非同源）与引导行（> 开头）。空白返回 ''（调用方按未作答处理）。
 */
export function readV2SectionAnswer(text, heading, designQuestions) {
  const dq = designQuestions || DESIGN_QUESTIONS_FALLBACK
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`)
  if (start === -1) return ''
  let end = lines.findIndex((l, i) => i > start && /^##\s/.test(l))
  if (end === -1) end = lines.length
  const qLines = new Set()
  for (const sec of (dq.sections || [])) {
    if (sec.heading === heading) for (const q of sec.lines) qLines.add(q)
  }
  return lines.slice(start + 1, end)
    .filter((l) => { const t = l.trim(); return t && !t.startsWith('>') && !t.startsWith('##') && !qLines.has(t) })
    .join('\n').trim()
}

/** 剥 MACHINE-DRAFT 机器段（design.md 的问题模板自带「串台」等承诺词字样——模板自污染面，
 * 扫描只看 agent 作答面；proposal/requirements 的机器段承载用户原话不剥）。 */
function stripMachineSections(text) {
  return String(text || '')
    .replace(/<!--\s*MACHINE-DRAFT:[\w.-]+:[0-9a-f]{64}:begin[^\n]*-->[\s\S]*?<!--\s*MACHINE-DRAFT:[\w.-]+:end\s*-->/g, '')
    .replace(/<!--\s*MACHINE-DRAFT:[\w.-]+:[^\n]*:begin[^\n]*-->[\s\S]*?<!--\s*MACHINE-DRAFT:[\w.-]+:end\s*-->/g, '')
}

/**
 * 剥 v2 纯 markdown 起草的问题文本行（2026-10-04-thin-docs-v2）：四问原文含「串台」承诺词
 * 与并发机制词——v1 靠 MACHINE-DRAFT 段剥离防模板自污染，v2 无标记可剥，按行删（四问
 * 原文=DESIGN_QUESTIONS 单一源逐字；节标题/引导行一并删——作答才是扫描面）。
 */
function stripV2QuestionLines(text) {
  const drop = new Set()
  for (const sec of (DESIGN_QUESTIONS_FALLBACK.sections || [])) {
    drop.add(`## ${sec.heading}`)
    for (const q of sec.lines) drop.add(q)
  }
  return String(text || '')
    .split('\n')
    .filter((l) => { const t = l.trim(); return !(drop.has(t) || t.startsWith('>')) })
    .join('\n')
}

/**
 * 风险信号定档（按需独立评审：2026-12-30-review-on-demand-simplification）。
 * 默认不要求独立评审；仅显式声明 reviewForce===true（flow start --review）时 required:true（L2）。
 * 危险证据信号（承诺词/盲维实质作答/不可逆面/diff 原语/决策密度/交付边界载体）全部保留
 * 检测，但只作非阻断风险提示（riskHints / reasons），不阻塞收口；1/4 抽查采样已关闭
 * （sampled 恒 false）。
 * @returns {{required: boolean, reasons: string[], riskHints: string[], exemptEvidence: string[], sampled: boolean, lane: string, boundarySignal?: string}}
 */
export function classifyReviewNeed({ changeDir, input = '', patchText = null, editRatio = null, reviewForce = null, change = '', st = undefined }) {
  // 交付边界结构信号（2026-12-14-delivery-boundary-review task-05 / FR-04 / D-008@v2）：纯文件存在性——
  // 变更目录在场 delivery-boundary.json 或 delivery-proposal.json 时列为风险提示信号（按需独立评审
  // 默认不据此强制；用户可显式 --review 让评审对照原始来源复核交付范围完整性）。
  let boundarySignal = null
  try {
    if (existsSync(join(changeDir, 'delivery-boundary.json'))) boundarySignal = '交付边界账本在场（delivery-boundary.json）'
    else if (existsSync(join(changeDir, 'delivery-proposal.json'))) boundarySignal = '交付提案在场（delivery-proposal.json）'
  } catch { /* changeDir 不可判定 → 无信号（与无文件同态） */ }

  // 显式声明通道（按需独立评审唯一要求入口）：--review 一票要求完整评审（L2）。
  if (reviewForce === true) {
    return { required: true, reasons: ['显式 --review 声明（一票）'], riskHints: [], exemptEvidence: [], sampled: false, lane: 'L2' }
  }

  const reasons = []
  const exemptEvidence = []
  if (boundarySignal) reasons.push(`${boundarySignal}——按需独立评审提示：交付范围完整性可由显式评审对照原始来源核查`)
  // 不可逆面优先（L2）：迁移/DDL/权限/删除/加密/跨仓冻结。
  const irreversible = detectIrreversibleSignals(patchText, changeDir)
  if (irreversible.length > 0) reasons.push(...irreversible)

  // ① 承诺词：input + 治理工件全文（design 只扫作答面——机器问题模板含「串台」字样属模板自污染）
  const texts = [String(input || '')]
  for (const f of ['proposal.md', 'requirements.md', 'design.md']) {
    try {
      const t = readFileSync(join(changeDir, f), 'utf8').replace(/\r\n/g, '\n')
      texts.push(f === 'design.md' ? stripNegatedCrosstalk(stripV2QuestionLines(stripMachineSections(t))) : t)
    } catch { /* 缺件由 redraft/槽位门兜底 */ }
  }
  const all = texts.join('\n')
  const hit = all.match(PROMISE_RE)
  if (hit) reasons.push(`高危交付语义承诺词命中「${hit[0]}」`)
  else exemptEvidence.push('无高危承诺词')

  // ② 盲维四问作答：实质作答=风险面（adopted 无槽退化机制词扫描）
  try {
    const dText = readFileSync(join(changeDir, 'design.md'), 'utf8').replace(/\r\n/g, '\n')
    const proto = stateDocProtocol(changeDir, st)
    if (proto === 'v3') {
      const triage = parseRiskTriage(dText)
      const supp = stateSupplemented(changeDir, st)
      const eff = computeEffectiveRelevant({ triage, supplemented: supp })
      const secB = DESIGN_QUESTIONS_FALLBACK.sections.find((s) => s.key === 'boundaries')
      const boundaryPresent = dText.includes(`## ${secB.heading}`)
      const answer = boundaryPresent ? readV2SectionAnswer(dText, secB.heading, DESIGN_QUESTIONS_FALLBACK) : ''
      if (boundaryPresent && answer) {
        if (isNaAnswerOnly(answer)) exemptEvidence.push('盲维四问自述不适用')
        else reasons.push('盲维四问有实质作答（存在时序/并发/切换/作用域风险面）')
      } else if (eff.includes('boundaries')) {
        exemptEvidence.push('v3 边界维度相关但尚未展开（由 risk-recheck 补答门处理）')
      } else {
        exemptEvidence.push('v3 风险自判不相关且未展开边界节')
      }
    } else if (/<!--\s*AGENT:槽3/.test(dText)) {
      const answer = readSlotAnswer(dText, /^<!--\s*AGENT:槽3/)
      if (!answer) exemptEvidence.push('盲维四问未作答（将由槽位门拦收）')
      else if (isNaAnswerOnly(answer)) exemptEvidence.push('盲维四问自述不适用')
      else reasons.push('盲维四问有实质作答（存在时序/并发/切换/作用域风险面）')
    } else if (/^##\s*边界与并发/m.test(dText)) {
      // v2 纯 markdown（2026-10-04-thin-docs-v2）：边界节正文作答判定（同 v1 三态语义）
      const answer = readV2SectionAnswer(dText, DESIGN_QUESTIONS_FALLBACK.sections[2].heading, DESIGN_QUESTIONS_FALLBACK)
      if (!answer) exemptEvidence.push('盲维四问未作答（将由 v2 工件校验拦收）')
      else if (isNaAnswerOnly(answer)) exemptEvidence.push('盲维四问自述不适用')
      else reasons.push('盲维四问有实质作答（存在时序/并发/切换/作用域风险面）')
    } else if (MECHANISM_RE.test(dText)) {
      reasons.push('头脑风暴设计含并发/时序类机制词（adopted 扫描）')
    } else {
      exemptEvidence.push('adopted 设计无机制词命中')
    }
  } catch { /* 无 design → 槽位门/redraft 面兜底 */ }

  // ③ 交付 diff 原语
  // 分径（fr-governance-sweep 评审 P3 清偿）：null=patch 采集失败（flow.js patch 子步 fail-soft
  // 的 catch 传 null）≠ 空=真无交付 diff——前者不能作为「纯治理面变更」豁免证据（有真实交付但
  // patch 恰好失败的变更会凭误标证据整体豁免评审——防线虚焊），改判需评审。
  if (patchText != null && String(patchText).trim()) {
    if (PRIMITIVE_RE.test(patchText)) reasons.push('交付 diff 含并发/游标/取消类原语')
    else exemptEvidence.push('diff 无危险原语')
  } else if (patchText != null) {
    exemptEvidence.push('无交付 diff（纯治理面变更）')
  } else {
    reasons.push('交付 diff 不可得（patch 留档失败）——豁免证据不成立，需评审')
  }

  // ④ 决策密度
  if (typeof editRatio === 'number' && editRatio > 0.5) reasons.push(`决策密度高（edit_ratio=${editRatio}）`)
  else exemptEvidence.push('决策密度低（无 amend 或未超阈）')

  // L0 文件级机械筛：非代码面作为豁免证据（不覆盖五路信号）。
  if (patchText != null && String(patchText).trim()) {
    const { codeFiles } = filterReviewableFiles(patchText)
    if (codeFiles.length === 0) exemptEvidence.push('无非文档/测试代码面')
  }

  // 按需独立评审（2026-12-30-review-on-demand-simplification）：风险信号只作非阻断提示
  // （riskHints），不改变 required；1/4 抽查采样已关闭（sampled 恒 false，不再自动要求评审）。
  const lane = irreversible.length > 0 ? 'L2' : reasons.length > 0 ? 'L1' : 'L0'
  if (reviewForce === false) exemptEvidence.push('显式 --no-review 声明（一票）')
  if (st && st.mode === 'micro') exemptEvidence.push('micro 极简变更默认豁免（reason=micro；review_force 可强制）')
  if (reasons.length === 0) exemptEvidence.push('按需独立评审：未命中风险提示信号')
  return {
    required: false,
    reasons,
    riskHints: reasons.slice(),
    exemptEvidence,
    sampled: false,
    lane,
    ...(boundarySignal ? { boundarySignal } : {}),
  }
}

/**
 * 评审员任务书（flow done 首次命中需评审时打印——agent 起干净上下文子代理执行）。
 * 材料有界（change.patch 为冻结件；治理工件已含字节帽意识）；请求预算硬帽防失控勘察（R14 教训）。
 * head（评审对象锚，2026-10-06-review-anchor-and-negation）：调用方传当前 git HEAD——任务书
 * 印出完整 sha 并要求 review.json 的 reviewedAgainst 照抄；漂移重冻结据此区分「对着旧冻结面的
 * 过期评审」与「对着当前 HEAD 的刚完成评审」（实测竞态：复审 PASS 落盘 26 秒后被误隔离）。
 */
export function renderReviewerTaskbook({ change, changeDir, head = null, probeLines = null, packLines = null, budget = null, originalInput = null }) {
  const headFull = String(head || '').trim()
  const scopeSignals = detectScopeSignals({ changeDir, originalInput })
  const isMicro = detectMicroForm(changeDir)
  // 前轮 findings 注入（2026-10-07-wave-auto-adopt-review-dedup task-02）：复审场景（前轮 FAIL/
  // 评审隔离重评）下任务书带上前轮清单——已报项只验修复与回归，重点找新增问题，勿整轮重报
  // （postmortem 实证评审员两轮报同类问题，多跑一整轮成本）。读不到/无 findings 零注入
  // （首评任务书与现状逐字一致）。
  let priorFindingsMd = ''
  try {
    // 前轮产物读取（2026-10-10-drift-review-governance-keep，坑 drift-review-governance-loop ②）：
    // review.json 在场优先；漂移隔离后已改名 review.json.superseded-<ts>——缺席时回退字典序最新
    // 隔离件（时间戳后缀同格式可排序），否则处置重评读不到前轮 findings，「已报项只验修复+
    // 回归」复审语义丢失，退化为全量首评整轮重报（2026-10-10 用户实证）。changeDir 不存在/
    // 无隔离件 → readFileSync/readdirSync 抛错走外层 catch，首评形态零注入不变。
    let prevPath = join(changeDir, 'review.json')
    if (!existsSync(prevPath)) {
      const supers = readdirSync(changeDir).filter((f) => /^review\.json\.superseded-/.test(f)).sort()
      if (supers.length > 0) prevPath = join(changeDir, supers[supers.length - 1])
    }
    const prev = JSON.parse(readFileSync(prevPath, 'utf8'))
    if (Array.isArray(prev.findings) && prev.findings.length > 0) {
      priorFindingsMd = [
        ``,
        `【前轮评审 findings（${prev.findings.length} 项，前轮 verdict=${String(prev.verdict || '?')}）——本轮是复审】`,
        ...prev.findings.slice(0, 20).map((f, i) => `  ${i + 1}. [${f && f.severity ? f.severity : '?'}] ${f && f.title ? f.title : String(f).slice(0, 120)}`),
        ``,
        `  复审优先级：已报项只验「修复到位 + 未引入回归」（逐条给修复验证锚点），把请求预算主力投向新增问题——`,
        `  勿把前轮清单原样重报一遍（换视角有独立价值，重复报告挤占 12 次请求预算）。`,
      ].join('\n')
    }
  } catch { /* 无 review.json / 损坏 → 首评形态，零注入 */ }
  // 冻结面形态（2026-10-19-thin-empty-face-cross-repo-freeze）：JSON-only 跨仓冻结没有
  // change.patch，交付 diff 在 change-patch.json 的 scopeAudit.repos[]——任务书材料与
  // 对象表述必须指向真实在場的冻结件，否则评审员按缺失文件判 patch 失败。
  const hasMainPatchFile = existsSync(join(changeDir, 'change.patch'))
  let repoPatchKeys = []
  try {
    const meta = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8'))
    const repos = meta && meta.scopeAudit && Array.isArray(meta.scopeAudit.repos) ? meta.scopeAudit.repos : []
    repoPatchKeys = repos
      .filter((r) => r && typeof r.patch === 'string' && r.patch.length > 0)
      .map((r) => String(r.key || '?'))
  } catch { /* 无/坏 JSON → 单仓形态 */ }
  const freezeLabel = hasMainPatchFile ? 'change.patch 冻结面' : repoPatchKeys.length > 0 ? 'change-patch.json 跨仓冻结面' : '冻结面'
  const taskbook = [
    `⚖️ 独立评审任务书 — ${change}`,
    `══════════════════════════════════════`,
    // 派发纪律（2026-10-19-thin-review-dispatch-verbatim）：对齐厚道先例（stage-review.js:803 /
    // index.js:2576）——实测主会话派发时手写缩编 prompt 会把材料包整段丢掉（4 次派发零 pack）；
    // 检查单/材料包生产权在 CLI，原样复制是纪律不是建议。无条件在场（非可选注入）。
    `（派发纪律：本任务书原样复制给干净上下文子代理——检查单/材料包生产权在 CLI，勿自行改写、增删或缩编）`,
    `【角色】你是独立评审员（干净上下文，未参与实现）——拿承诺对代码，不信自述，零误报标准。`,
    ...(headFull ? [
      `【评审对象】工作区实态 + git HEAD（${headFull}）——${freezeLabel}若落后于该 HEAD，以`,
      `  工作区实态与 git log/show 核对为准；review.json 的 reviewedAgainst 字段照抄上面的完整 sha。`,
    ] : [
      `【评审对象】工作区实态 + git HEAD——review.json 的 reviewedAgainst 字段填 git rev-parse HEAD`,
      `  输出的完整 sha（评审对象锚，缺失时收口漂移检测会把本评审判为过期隔离重评）。`,
    ]),
    ``,
    `【材料（按需 Read，请求预算硬帽 12 次——超帽即止，包不足以作答写 cannot_verify）】`,
    ...(isMicro
      ? [
          `  - ${join(changeDir, 'tasks.md')}（micro 任务清单——任务与完成状态）`,
          `  - ${join(changeDir, 'flow-state.yaml')}（micro_anchor：成功标准 criteria / 原 input / scope）`,
        ]
      : [
          `  - ${join(changeDir, 'requirements.md')}（FR 承诺 + 每条 FR 的验证方式作答）`,
          `  - ${join(changeDir, 'design.md')}（设计承诺：做法/接口契约/盲维四问作答/风险）`,
        ]),
    ...(hasMainPatchFile
      ? [`  - ${join(changeDir, 'change.patch')}（交付 diff 冻结件——代码事实的唯一来源）`]
      : repoPatchKeys.length > 0
        ? [`  - ${join(changeDir, 'change-patch.json')}（跨仓交付 diff 冻结件——scopeAudit.repos[] 的 ${repoPatchKeys.join('、')} 仓 patch 正文；主仓面为空故无 change.patch，diff 在 JSON 内联）`]
        : [`  - ${join(changeDir, 'change.patch')}（若缺失按 patch 留档失败处理）`]),
    // 预消化材料包（2026-10-19-thin-review-material-pack）：CLI 机械抽取的 FR↔测试绑定表 +
    // 冻结 patch 文件级摘要（flow-review-pack.js 装配，12000 帽行级截断）——砍零上下文评审员
    // 的定位类读与大 patch 整吞 prefill；段自带基准面语义行（包=索引非证据）；缺省/空数组
    // 零注入——任务书与现状逐字一致（既有调用方/既有测试零感知）。
    ...(Array.isArray(packLines) && packLines.length > 0 ? ['', ...packLines] : []),
    ...(budgetLine(budget) ? ['', budgetLine(budget)] : []),
    ...(priorFindingsMd ? priorFindingsMd.split('\n') : []),
    ...originalInputLines(originalInput, changeDir),
    ``,
    `【检查单（逐条作答，P1=承诺被违反或有数据正确性风险）】`,
    ...(isMicro
      ? [
          `  1. 任务/成功标准↔实现↔测试一致：micro 的每条成功标准（micro_anchor.criteria）与 tasks.md 任务在实现中兑现？验证覆盖有效？（micro 无 requirements/design 三件文档）`,
          `  2. 风险面自查（micro 无 design 盲维四问作答）：直接核对 diff 代码是否存在乱序到达/并发写/切换清理/多工作区作用域风险面？`,
          `  3. 披露边界显式裁决（必答，不许默认放行）：micro 以 micro_anchor.scope 与 tasks.md 为声明面——diff 超出 scope 或含未声明的取舍逐条写明「可接受/不可接受」+一句理由；`,
          `     可接受 → dimensionNotes 对应维度写「边界已裁决：可接受」；不可接受 → 按严重度进 findings（P1=数据正确性风险）。没有任何声明边界时写「无声明边界」。未裁决=未审。`,
          `  4. 声称的防护机制（如有）：评审材料里声称的防护机制在代码里真实存在且生效？`,
        ]
      : [
          `  1. FR↔实现↔验证方式三方一致：每条 FR 的实现兑现承诺？验证方式行声称的验证是否真实成立（自动化测试真存在且断言该行为；命令验证/行为实测/人工验收如实）？`,
          `  2. 盲维四问真实性：design 作答说「不适用」的维度，diff 代码真的没有该风险面吗？（重点：乱序到达/并发写/切换清理/多工作区作用域）`,
          `  3. 披露边界显式裁决（必答，不许默认放行——R16 实证：已披露的取舍最易被放行）：design/requirements 里每条**声明的设计边界或取舍**`,
          `     （如「晚到事件不再重发，是交付语义的显式边界」），逐条写明「可接受/不可接受」+一句理由——`,
          `     可接受 → dimensionNotes 对应维度写「边界已裁决：可接受」；不可接受 → 按严重度进 findings（P1=数据正确性风险）。`,
          `     没有任何声明边界时写「无声明边界」。未裁决=未审。`,
          `  4. 作答中的防护声明（如有）：声称的防护机制在代码里真实存在且生效？`,
        ]),
    `  5. 生成物同步（如涉及）：类型/契约文件与实现对齐？`,
    // 测试有效性与根因性（2026-10-29-open-metrics-gate task-04，ub-mode「Test Behavior, Not
    // Implementation」/「Fix Root Causes」转写）：从「测试存在且绿」升级到「测试有效」——空实现
    // 判据给评审员可操作的假测试检验法，根因判据拦「吞崩溃 guard 冒充修复」。
    `  6. 测试有效性与根因性（假测试判据两问）：空实现判据——把绑定测试所测的实现改成全部返回空的空操作，若测试仍可能全绿则测试无效（断言须测可观察行为，mock 一切零断言的摆设测试按无效报）；根因判据——diff 中的修复是否只是吞崩溃/藏失败的 guard（兜底掩盖≠根因消除，须指出并按严重度裁决）。`,
    // 开放发现（2026-11-30-review-open-finding）：清单之外的独立判断——借鉴 EGM 零上下文评审的
    // 发散视角（更简单做法/既有覆盖），补清单式评审「清单外无激励」的盲区。基于已读材料作答，
    // 不新增必读材料与请求预算。
    `  7. 开放发现（清单之外的独立判断，必答不许「无」式敷衍）：基于已读材料回答三问并给依据——(a) diff 是否存在显著更简单的实现路径（重复造轮子/过度设计）？(b) 仓内是否已有可复用的实现被绕过（点名锚点）？(c) 清单之外最高风险面是什么？各项「有/无 + 一句依据」；有发现按严重度进 findings（无数据正确性风险按 P2/P3）。`,
    // 交付范围完整性（2026-12-14-delivery-boundary-review task-05 / FR-04 / D-010@v1）：独立语义审查层——对照 CLI 直采的
    // 真实用户原始来源核查多独立目标/隐式缩减/口头拆分未提案；缺源 gap/cannot_verify，禁止假装通过。
    `  8. ${buildDeliveryScopeItem('L2', scopeSignals)}`,
    // 项目评审探针（2026-10-12-review-probe-injection）：local.yaml review_probes 数据驱动注入——
    // 检查单生产权收归 CLI 的项目特有面（dogfood 实证：主代理手写清单没想到的面无人查）。
    // 未配置零注入——本段缺省时任务书与历史形态逐字一致（零回归）。
    ...(Array.isArray(probeLines) && probeLines.length > 0 ? [
      ``,
      `【项目评审探针（local.yaml review_probes 注入——CLI 单源生产，项目特有面必查）】`,
      ...probeLines.map((l) => `  - ${l}`),
      `  （逐条作答：pass 给证据锚点 / gap 给缺件 / fail 给违诺实证——与上方检查单同口径，未答=未审）`,
    ] : []),
    ``,
    `【复跑口径（与 AGENTS 自验口径同源——2026-10-21-review-rerun-scope）】`,
    `  - 评审实测按「变更测试面」复跑：新测试 + 直接受影响既有文件；多文件合并一次 node --test 跑（逐文件跑每次付 ~10s 启动税）。`,
    `  - 全量套件禁止：ledger 收口实测已跑变更面、CI test job 与 pre-push 门（lint+docs gate）已覆其余面——评审内重复跑全量是三重保险费（2026-10-20 会话画像实证：单次评审内两轮全量 8.4min）。`,
    `  - 材料包含 ledger 测试回执时以回执为基线抽验复核，勿整体重跑。`,
    `  - 长输出落 \`.sillyspec/.runtime/logs/\` 日志回看尾部（tail -50），勿整段读入上下文。`,
    ``,
    `【纪律】只读——禁止修改任何文件、禁止 git 操作；唯一产物是 review.json。`,
    // 代行惯例（坑 flow-done-sentinel-token-split ②，2026-10-08 实证）：宿主无已注册子代理
    // 通道时无法照做「起子代理」——主会话按检查单代行自审可接受，reviewer 字段如实标注
    // 降级（如 inline-self（环境无已注册子代理）），独立性承诺的折扣显式留痕。
    `【无子代理通道时】宿主 agents 目录为空 → 主会话可按检查单代行自审，reviewer 字段如实标注（如 "inline-self（环境无已注册子代理，主会话代行）"）——降级留痕，勿伪装 subagent。`,
    ``,
    `【产物 schema（写到 ${join(changeDir, 'review.json')}，UTF-8 JSON）】`,
    `{`,
    `  "schemaVersion": 1, "change": "${change}", "reviewer": "subagent",`,
    `  "verdict": "PASS" | "FAIL",`,
    // reviewedAgainst 双形态（2026-10-12-tick-evidence-multi-anchor）：跨仓冻结面在场时对象
    // 形态优先（各仓 rev-parse HEAD 可机核「对着哪个面评审」）；单仓维持单字符串形态零变化。
    ...(readCrossRepoKeys(changeDir) ? [
      `  "reviewedAgainst": { "workspace": "<主仓 HEAD 完整 sha——照抄任务书标注>", "repos": { "<仓键>": "<该仓 git rev-parse HEAD 完整 sha>" } },`,
      `  （跨仓冻结面在场——对象形态优先；仓键=change-patch.json repos 的 key，各仓 sha 在该仓根 rev-parse 取；字符串单 sha 形态仍兼容）`,
    ] : [
      `  "reviewedAgainst": "<评审对象 HEAD 完整 sha——照抄任务书标注的 sha>",`,
    ]),
    `  "findings": [ { "severity": "P1|P2|P3", "status": "open|resolved|resolved-as-accepted|accepted|false-positive", "title": "…", "evidence": "代码锚点+机理一句话", "location": "file:line" } ],`,
    `  （增量复审：已解决/接受的历史条目保留在 findings 并标 status——收口阻断只计 open 的 P1；首评可省略 status，缺省=open）`,
    `  （写入纪律（2026-10-24-flow-done-review-artifact-drift-loop）：review.json 写 ${'<changeDir>/review.json'}——目录不存在=变更已归档/被移，停止并报告，勿重建目录；评审产物保持工作区未提交态，随归档提交一次性入库（先行提交会触发审计时点漂移判定））`,
    `  "dimensionNotes": { "乱序": "ok|finding|n/a", "并发": "ok|finding|n/a", "切换": "ok|finding|n/a", "作用域": "ok|finding|n/a" },`,
    `  "reviewedAt": "<ISO 时间>"`,
    `}`,
    ``,
    `完成后由主会话重跑：sillyspec flow done --change ${change}（断点续，已完成子步幂等跳过）`,
  ].join('\n')
  return taskbook
}

/**
 * 锚 sha 词元提取（2026-10-20-closeout-roundtrip-slim）：字段含 7-40 位独立 hex 词元即通过，
 * 返回归一化纯 sha（小写）；无词元返回 null。评审代理常在 sha 后附实测注记（今晚两例被整串
 * 校验拒收，各多一轮收口往返）——词元提取容忍注记形态。归一化只发生在内存对象/返回值，
 * 不回写文件（校验器只读铁律）。误命中面（如连写分支名含 ≥7 位 hex 段）后果有限：
 * reviewedAgainst 是溯源锚非门禁比对；风险评估见变更 design 风险1。
 */
export const extractAnchorSha = (v) => {
  if (typeof v !== 'string') return null
  const m = v.match(/(?<![0-9a-fA-F])[0-9a-fA-F]{7,40}(?![0-9a-fA-F])/)
  return m ? m[0].toLowerCase() : null
}

/**
 * 变更的跨仓冻结面仓键（无 change-patch.json / 无 repos / 不可读 → null=单仓形态）。
 * 形状对齐 cross-repo patch 冻结件（repos[] 条目含 key）。
 */
function readCrossRepoKeys(changeDir) {
  try {
    const cp = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8'))
    if (cp && Array.isArray(cp.repos)) {
      const keys = cp.repos.map((x) => x && (x.key || x.repoKey)).filter(Boolean)
      return keys.length > 0 ? keys : null
    }
  } catch { /* 单仓/不可读 → null */ }
  return null
}

/**
 * finding 开放态判定（2026-10-24-flow-done-review-findings-status-blind，坑实证）：增量复审
 * （FAIL 后修复 → resume 同一评审员）天然在 findings 中保留历史条目并标 status——阻断判定
 * 只数开放项。已解决集（评审员侧语义面，大小写不敏感）：resolved / resolved-as-accepted /
 * accepted / false-positive；status 缺省/未知值=开放（fail-closed：不因新词表静默放行）。
 */
export function isOpenFinding(f) {
  const s = String((f && f.status) || '').trim().toLowerCase()
  if (!s) return true
  return !['resolved', 'resolved-as-accepted', 'accepted', 'false-positive'].includes(s)
}

/**
 * review.json 校验（三态：ok / schema 错误清单）。FAIL 或含开放 P1 由调用方拦截。
 * reviewedAgainst（评审对象锚）：可选字段——缺省容忍（旧产物向后兼容）。双形态
 * （2026-10-12-tick-evidence-multi-anchor）：字符串（既有，7-40 hex）或对象
 * {workspace: sha, repos: {<key>: sha}}——跨仓交付的「对着哪个面评审」可机核；
 * 仓键开放（local.yaml repos 注册表键空间，CLI 不枚举校验键集合）。
 * findings[].status：可选字段（isOpenFinding 词表）——校验不拒绝未知值（展示面保留），
 * 阻断语义由调用方按 isOpenFinding 收敛（fail-closed）。
 */
export function validateReviewJsonText(raw) {
  let r
  try { r = JSON.parse(raw) } catch (e) { return { ok: false, errors: [`review.json 不是合法 JSON：${e.message}`], review: null } }
  const errors = []
  if (r.schemaVersion !== 1) errors.push('schemaVersion 必须为 1')
  if (!['PASS', 'FAIL'].includes(r.verdict)) errors.push('verdict 必须为 PASS|FAIL')
  if (r.reviewedAgainst !== undefined) {
    if (typeof r.reviewedAgainst === 'string') {
      const _anchor = extractAnchorSha(r.reviewedAgainst)
      if (!_anchor) errors.push('reviewedAgainst 须为 7-40 位 hex sha（git rev-parse HEAD 输出，照抄任务书标注）')
      else r.reviewedAgainst = _anchor
    } else if (r.reviewedAgainst && typeof r.reviewedAgainst === 'object' && !Array.isArray(r.reviewedAgainst)) {
      const _ws = extractAnchorSha(r.reviewedAgainst.workspace)
      if (!_ws) errors.push('reviewedAgainst 对象形态须含 workspace: 7-40 位 hex sha（主仓评审对象锚）')
      else r.reviewedAgainst.workspace = _ws
      if (r.reviewedAgainst.repos !== undefined) {
        const repos = r.reviewedAgainst.repos
        if (!repos || typeof repos !== 'object' || Array.isArray(repos)) {
          errors.push('reviewedAgainst.repos 须为对象（仓键 → sha；仓键取 local.yaml repos 注册表键）')
        } else {
          for (const [k, v] of Object.entries(repos)) {
            const _repo = extractAnchorSha(v)
            if (!_repo) errors.push(`reviewedAgainst.repos.${k} 须为 7-40 位 hex sha（该仓 git rev-parse HEAD）`)
            else repos[k] = _repo
          }
        }
      }
    } else {
      errors.push('reviewedAgainst 须为 7-40 位 hex sha 字符串，或 {workspace: sha, repos: {<仓键>: sha}} 对象')
    }
  }
  if (!Array.isArray(r.findings)) errors.push('findings 必须为数组')
  else {
    r.findings.forEach((f, i) => {
      if (!f || typeof f !== 'object') { errors.push(`findings[${i}] 非对象`); return }
      if (!/^P[123]$/i.test(String(f.severity || ''))) errors.push(`findings[${i}].severity 必须 P1|P2|P3`)
      if (!f.title) errors.push(`findings[${i}].title 缺失`)
    })
  }
  if (!r.reviewer || typeof r.reviewer !== 'string') errors.push('reviewer 缺失')
  if (errors.length > 0) return { ok: false, errors, review: null }
  return { ok: true, errors: [], review: r }
}

export function validateReviewJson(path) {
  let raw
  try { raw = readFileSync(path, 'utf8') } catch { return { ok: false, errors: [`review.json 不可读：${path}`], review: null } }
  return validateReviewJsonText(raw)
}

/**
 * review.json 是否锚定到指定 HEAD（漂移重冻结隔离前的保留判定，
 * 2026-10-06-review-anchor-and-negation 实测竞态：复审对着当前 HEAD 做的 PASS 结论
 * 落盘 26 秒后被「重冻结时刻在场=过期」口径误隔离）。reviewedAgainst 缺省/读失败/
 * 格式非法一律 false（fail-safe：宁可多评一次，不放行无锚证据）。
 * 匹配口径：双向前缀（reviewedAgainst 允许短 sha 形态，与完整 head 任一方向前缀命中即锚定）。
 * 对象形态（2026-10-12-tick-evidence-multi-anchor）取 workspace 锚参与判定——主仓漂移
 * 判定面不变；repos 各仓锚是记录面（跨仓 HEAD 逐机不可靠 rev-parse，不参与判定），
 * workspace 缺失/非法判 false fail-safe。
 * @param {string} reviewPath - review.json 路径
 * @param {string} head - 当前完整 HEAD sha
 * @returns {boolean}
 */
export function reviewAnchoredToHead(reviewPath, head) {
  const h = String(head || '').trim().toLowerCase()
  if (!h) return false
  try {
    const r = JSON.parse(readFileSync(reviewPath, 'utf8'))
    const raRaw = r?.reviewedAgainst
    const raRawNorm = typeof raRaw === 'string' ? raRaw
      : (raRaw && typeof raRaw === 'object' && typeof raRaw.workspace === 'string' ? raRaw.workspace : '')
    const ra = extractAnchorSha(raRawNorm)
    if (!ra) return false
    return h === ra || h.startsWith(ra) || ra.startsWith(h)
  } catch { return false }
}

/** 按目录把代码面文件挂到规则集（L1 快评分组；通用组兜底）。 */
function groupFilesByRuleset(codeFiles) {
  const groups = new Map()
  for (const f of codeFiles || []) {
    const rs = REVIEW_RULESETS.find((r) => r.match.test(f)) || REVIEW_RULESETS[REVIEW_RULESETS.length - 1]
    if (!groups.has(rs.name)) groups.set(rs.name, { rs, files: [] })
    groups.get(rs.name).files.push(f)
  }
  return [...groups.values()]
}

/**
 * L1 快评任务书（2026-12-04-review-pipeline-tiers）：只查 3 条 P1 + 按目录规则集 +
 * fact-check 纪律 + 预算行。走完整任务书同一 review.json schema。
 */
export function renderQuickReviewTaskbook({ change, changeDir, head = null, codeFiles = [], budget = null, originalInput = null } = {}) {
  const headFull = String(head || '').trim()
  const scopeSignals = detectScopeSignals({ changeDir, originalInput })
  const isMicro = detectMicroForm(changeDir)
  const groups = groupFilesByRuleset(codeFiles)
  const L = [
    `⚖️ 轻量快评任务书（L1）— ${change}`,
    `══════════════════════════════════════`,
    `（派发纪律：本任务书原样复制给干净上下文子代理——检查单/材料生产权在 CLI，勿自行改写、增删或缩编）`,
    `【角色】你是独立快评员（干净上下文，未参与实现）——只查 4 条 P1 承诺面（第 4 条为交付范围完整性），零误报标准。`,
    ...(headFull
      ? [`【评审对象】工作区实态 + git HEAD（${headFull}）——review.json 的 reviewedAgainst 照抄该 sha。`]
      : [`【评审对象】工作区实态 + git HEAD——review.json 的 reviewedAgainst 填 git rev-parse HEAD 的完整 sha。`]),
    ``,
    `【材料（按需 Read，取证动作 ≤6 次；单文件整读仅限 ${isMicro ? 'tasks.md/flow-state.yaml' : 'requirements/design'}，其余用 grep/sed 批量取段）】`,
    ...(isMicro
      ? [
          `  - ${join(changeDir, 'tasks.md')}（micro 任务清单与完成状态）`,
          `  - ${join(changeDir, 'flow-state.yaml')}（micro_anchor：成功标准 criteria / 原 input / scope）`,
        ]
      : [
          `  - ${join(changeDir, 'requirements.md')}（FR 承诺 + 验证方式）`,
          `  - ${join(changeDir, 'design.md')}（做法/接口契约/盲维四问作答/声明边界）`,
        ]),
    `  - ${join(changeDir, 'change.patch')}（交付 diff 冻结件——代码事实唯一来源）`,
    ...(groups.length > 0
      ? ['', `【代码面分组（${groups.reduce((n, g) => n + g.files.length, 0)} 个文件）】`,
        ...groups.map((g) => `  - ${g.rs.name}：${g.files.slice(0, 12).join('、')}${g.files.length > 12 ? ` 等 ${g.files.length} 个` : ''}`)]
      : []),
    ...(budgetLine(budget) ? ['', budgetLine(budget)] : []),
    ...originalInputLines(originalInput, changeDir),
    ``,
    `【检查单（只查 4 条 P1，逐条作答：pass 给证据锚点 / fail 给违诺实证 / 不足以作答写 cannot_verify）】`,
    ...(isMicro
      ? [
          `  1. 成功标准兑现：micro 的每条成功标准（micro_anchor.criteria）的实现是否真实存在？承诺语义（不丢失/不重复/至少一次等）是否被违反？`,
          `  2. 风险面真实性（micro 无 design 盲维作答）：diff 代码是否存在乱序/并发/切换/作用域风险面？`,
          `  3. 声明边界显式裁决：micro 以 micro_anchor.scope 与 tasks.md 为声明面，逐条写「可接受/不可接受」+ 一句理由；未裁决=未审。`,
        ]
      : [
          `  1. FR 承诺兑现：每条 FR 的实现是否真实存在？承诺语义（不丢失/不重复/至少一次等）是否被违反？`,
          `  2. 盲维作答真实性：design 盲维四问说「不适用」的维度，diff 代码真的没有该风险面吗？`,
          `  3. 声明边界显式裁决：design/requirements 里每条显式声明的取舍，逐条写「可接受/不可接受」+ 一句理由；未裁决=未审。`,
        ]),
    `  4. ${buildDeliveryScopeItem('L1', scopeSignals)}`,
    ...(groups.length > 0
      ? ['', `【按目录规则集（命中组逐条对照）】`,
        ...groups.flatMap((g) => [`  - ${g.rs.name}：`, ...g.rs.rules.map((r) => `    · ${r}`)])]
      : []),
    ``,
    `【fact-check 纪律（硬约束）】`,
    `  - 每条 finding 必须带 location=file:line（行号必须落在 change.patch 的变更 hunk 内）+ evidence（diff 锚点 + 机理一句话）。`,
    `  - 给不出 location/evidence 的问题不得列入 findings；不确定的写进 dimensionNotes，不要凑数。`,
    `  - 只报 P1；发现 P2/P3 写 dimensionNotes 备注，不阻断收口。`,
    ``,
    `【纪律】只读——禁止修改任何文件、禁止 git 操作；唯一产物是 review.json。`,
    ``,
    `【产物 schema（写到 ${join(changeDir, 'review.json')}，UTF-8 JSON）】`,
    `{`,
    `  "schemaVersion": 1, "change": "${change}", "reviewer": "subagent",`,
    `  "verdict": "PASS" | "FAIL",`,
    `  "reviewedAgainst": "<评审对象 HEAD 完整 sha>",`,
    `  "findings": [ { "severity": "P1", "status": "open", "title": "…", "evidence": "代码锚点+机理", "location": "file:line" } ],`,
    `  "dimensionNotes": { "乱序": "ok|finding|n/a", "并发": "ok|finding|n/a", "切换": "ok|finding|n/a", "作用域": "ok|finding|n/a" },`,
    `  "reviewedAt": "<ISO 时间>"`,
    `}`,
    ``,
    `完成后由主会话重跑：sillyspec flow done --change ${change}（断点续）`,
  ]
  return L.join('\n')
}

/**
 * 解析 change.patch 每个文件的新文件侧 hunk 行号区间（fact-check / 重定位用）。
 * @returns {Map<string, Array<[number, number]>>}
 */
function parsePatchHunks(patchText) {
  const map = new Map()
  let cur = null
  for (const line of String(patchText || '').split('\n')) {
    const pm = line.match(/^\+\+\+ b\/(.+)$/)
    if (pm) { cur = pm[1].trim(); if (!map.has(cur)) map.set(cur, []); continue }
    const hm = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/)
    if (hm && cur) {
      const start = Number(hm[1])
      const count = hm[2] === undefined ? 1 : Number(hm[2])
      map.get(cur).push([start, start + Math.max(count, 1) - 1])
    }
  }
  return map
}

/**
 * 机械 fact-check（只读，不删 finding 不改 verdict）：行号漂移 + 证据不足降级为 warnings。
 */
export function factCheckFindings(review, patchText) {
  const warnings = []
  const hunks = parsePatchHunks(patchText)
  const findings = Array.isArray(review && review.findings) ? review.findings : []
  findings.forEach((f, i) => {
    const sev = String((f && f.severity) || '').toUpperCase()
    const loc = String((f && f.location) || '').trim()
    const evidence = String((f && f.evidence) || '').trim()
    const title = (f && f.title) || '(无标题)'
    if (!loc && !evidence && (sev === 'P2' || sev === 'P3')) {
      warnings.push(`findings[${i}] 证据不足可能误报：${title} 缺 location/evidence`)
    }
    if (!loc && !evidence && sev === 'P1') {
      warnings.push(`findings[${i}] P1 缺 diff 证据：${title}`)
    }
    if (loc) {
      const m = loc.match(/^(.+?):(\d+)(?:[-:]\d+)?$/)
      if (m) {
        const file = m[1].replace(/^\.\//, '')
        const line = Number(m[2])
        const ranges = hunks.get(file)
        if (!ranges) warnings.push(`findings[${i}] 行号漂移：${loc} 文件不在 change.patch`)
        else if (!ranges.some(([a, b]) => line >= a && line <= b)) {
          warnings.push(`findings[${i}] 行号漂移：${loc} 不在变更 hunk 内`)
        }
      }
    }
  })
  return { warnings, stats: { total: findings.length } }
}

export default {
  classifyReviewNeed, renderReviewerTaskbook, renderQuickReviewTaskbook, validateReviewJson,
  reviewAnchoredToHead, sampleBucket, filterReviewableFiles, factCheckFindings,
}
