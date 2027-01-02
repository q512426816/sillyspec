/**
 * flow-draft.js — 轻量道工件起草器（双代并存：指纹 v1 / 纯 markdown v2）。
 *
 * v2（2026-10-04-thin-docs-v2，OpenSpec 对照 + 厚道结构门禁经验）：文档=纯 markdown 人类
 * 可读正文——零 MACHINE-DRAFT 指纹标记、零 AGENT 槽注释；FR 骨架只到标题锚（### FR-NN:
 * <成功标准原文>），SHALL 正文与 Scenario 场景块由 agent 撰写（空答/缺强度词在 flow done
 * 拒收）；防篡改锚点（成功标准原文 + design 四问文本）搬进 draft ledger 机器态
 * （schemaVersion:2 的 anchor 字段），flow done 做文档↔锚对比——问题被删/节被清空拒收，
 * 成功标准在 requirements 面消失出漂移 advisory。四问文本单一源=DESIGN_QUESTIONS
 * 常量（起草端与验收端同源，防镜像漂移）。tasks.md：成功标准逐条转写的工作分解种子
 * （2026-10-07-thin-tasks-v3——镜像锚契约退役，agent 自由增删改；文件内零指令）。
 *
 * v1（存量在途变更，冻结不改）：全件机器起草 + MACHINE-DRAFT 指纹标记 + AGENT 槽书写面；
 *   - proposal：--input 机械转写；requirements：GWT 骨架预填；tasks：成功标准→checkbox 镜像；
 *   - 机器段经 machine-draft.wrapSection 包裹（sha256 指纹），draft-ledger 记段哈希+首版原文；
 *   - 守卫在验收侧：flow done verifyMarkers 三态拒收；flow amend-draft 唯一留痕修改通道。
 *   v1 判据=ledger.schemaVersion 缺省（1）；redraft/verify 按 ledger 代别自动选轨（双轨）。
 */
import { existsSync, readFileSync, mkdirSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { RISK_DIMENSIONS, parseRiskTriage, computeEffectiveRelevant, dimensionKeyOfLabel } from './risk-triage.js'
import { writeAtomicSync } from './fs-atomic.js'
import { wrapSection, verifyMarkers, reanchorText, bodyHash, parseMarkerBlocks } from './machine-draft.js'
// 占位句常量真同源（2026-10-03-fr-skeleton-gate 评审 P3 清偿）：起草端 Then 兜底与骨架判据
// （fr-index.isThinSkeletonBodies）共用同一字面量——两处独立字符串会被评审实证为「镜像非同源」。
import { SKELETON_THEN_PLACEHOLDER } from './fr-index.js'
import { runtimeStatePath } from './runtime-paths.js'
// 2026-11-28-design-file-list-h1-heading：清单节「在场但解析为空」提前拦截。
import { detectFileListSectionIssue } from './change-list.js'
// 2026-11-29-flow-entry-table-acceptance：第五节入口表解析单一源（D-006@v2/D-008@v1/D-011@v1）。
import { parseEntryTable, isEntryTableGeneration, ENTRY_TABLE_EXAMPLE_ROW, ENTRY_TABLE_HEADER_ROW } from './entry-table.js'
import { verifyMicro } from './flow-micro.js'

/** 节内「不适用：」豁免行判定（entries 节专用——非表格文本行以「不适用：」开头；半角冒号同等有效，2026-12-30 FR-04）。 */
function hasNaExemptionLine(lines, start, end) {
  for (let i = start + 1; i < end; i++) {
    const t = lines[i].trim()
    if (/^不适用[：:]/.test(t) && !t.startsWith('|')) return true
  }
  return false
}

/** v3 三个固定受管章节（骨架/校验/受管标题集合单一来源，2026-12-30 FR-04）。 */
const V3_MANAGED = Object.freeze({
  approach: '做法概述',
  risk: '风险自判',
  fileList: '文件变更清单',
})
const V3_FILELIST_HEADING = V3_MANAGED.fileList

/** 读文件并归一化 CRLF→LF（2026-09-25-feedback-fixes④：Python/编辑器写盘 CRLF 会破坏 
 锚定的槽位识别 regex）。 */
function readText(path) { return readFileSync(path, 'utf8').replace(/\r\n/g, '\n') }

const AMEND_CMD = (change) => `sillyspec flow amend-draft --change ${change}`
const GUARD_NOTE = '整段改写会被 flow done 拒收'

/** v2 ledger 代别标记（draft ledger schemaVersion === 2 → 纯 markdown 轨；缺省=1 指纹轨）。 */
export const DRAFT_SCHEMA_V2 = 2
export const DRAFT_SCHEMA_V3 = 3
/** v4：micro 极简变更代别（仅 tasks.md + micro_anchor；2026-12-21-micro-spec-core）。 */
export const DRAFT_SCHEMA_V4 = 4

/**
 * design 四问单一源常量（v2）：起草端逐字写入 design.md，验收端（verifyThinDocsV2）对
 * ledger.anchor.designQuestions 逐字比对——两处独立字符串会被评审实证为「镜像非同源」。
 * v1 指纹稿的问题文本冻结在其 wrapped 段内（存量在途变更零影响），不回读本常量。
 */
export const DESIGN_QUESTIONS = {
  sections: [
    { key: 'approach', heading: '做法概述', lines: ['本变更怎么解决问题？改哪里、为什么选这个方案（一两段）。'] },
    { key: 'contract', heading: '接口契约', lines: [
      // 动词前缀格式（2026-11-29-flow-entry-table-acceptance D-002@v2）——「动词前缀」字样是
      // isContractFormatGeneration 的代别锚（anchor contract 节 lines 含此字样才做 done 契约对账）。
      '动哪些函数/端点/命令/文件格式？动词前缀格式逐行写（done 时按行 git grep 对账）：- 新增 `sym` @src/path.js、- 删除 `sym` @src/path.js、- 改签名 `old(params)` → `new(params)` @src/path.js、- 行为：<自由文本>；无契约变更写「无接口变更」。',
    ] },
    {
      key: 'boundaries',
      heading: '边界与并发（盲维四问——每问必答，答不了即设计缺口）',
      lines: [
        '1. 乱序/迟到到达：输入或事件乱序时，本设计的假设还成立吗？',
        '2. 并发写：两个执行体同时操作同一数据/文件会发生什么？',
        '3. 切换/生命周期：会话、请求或变更中途切换/中断时状态是否安全？',
        '4. 作用域：跨工作区/跨仓/多实例时数据会不会串台？',
      ],
    },
    { key: 'risks', heading: '风险与死路', lines: ['本方案最大的风险是什么？试过但放弃的方案及放弃理由？'] },
    // 第五节（2026-11-29-flow-entry-table-acceptance D-006@v2/D-008@v1）：入口与边界表——从抽象盲维落到具体
    // 操作入口，低确定性行逼 agent 在 approve 前问用户（D-007@v1）。表格由 draftDesignRecordV2 预填表头；
    // answered 判定走 parseEntryTable 有效行（骨架表头/分隔行不算作答——X-4 实证通用判定恒真的缺口）。
    { key: 'entries', heading: '入口与边界', lines: [
      '逐行列出本功能的所有操作入口（新建/右键/拖拽/快捷键/刷新/切换/多实例/移动端/并行会话——开放集，按实际枚举）及其改动后预期行为。确定性：高=有既有 FR/文档/代码依据并在依据列注明；低=待用户裁决（approve 前用 AskUserQuestion 问用户落 decisions.md D-xxx 并在依据列引用，或确认无歧义改高填依据）。表格至少一行数据，纯文档/无行为入口的变更写「不适用：<理由>」单行。',
    ] },
  ],
}

/** FR 行为句强度词判据（v2 验收端与模板指引共用）：正文行含任一 → 视为已撰写行为句。
 *  词表=SHALL/MUST/SHOULD（2026-10-04-strength-should P2 清偿：模板指引列 SHOULD 为合法
 *  强度，SHOULD NOT 由 SHOULD\b 前缀覆盖）+中文 必须/禁止。
 *  位置中英同构（2026-10-05-wordpos：anchor-triggerpull 收口实证——旧版英文被行首锚定
 *  （须「- 系统 MUST」形态）而中文任意命中，句中写英文强度词的合法行为句被误拒收；
 *  占位句自带词表字样的误放行由 pending 检查（（待撰写 前缀）独立拦截，不依赖本判据）。 */
const FR_STRENGTH_RE = /\b(SHALL|MUST|SHOULD)\b|必须|禁止/

/** 去 whitespace 字符 bigram Jaccard 相似度（design 问题行回填定位——2026-10-13-design-question-autorepair）。
 *  改述行由锚问题衍生、共享绝大多数字符对，天然高于任何答案行；≥0.5 视为可原位替换。 */
function charBigramSimilarity(a, b) {
  const grams = (s) => {
    const t = String(s || '').replace(/\s+/g, '')
    const set = new Set()
    for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2))
    return set
  }
  const A = grams(a), B = grams(b)
  let inter = 0
  for (const g of A) if (B.has(g)) inter++
  const union = A.size + B.size - inter
  return union === 0 ? 0 : inter / union
}

/** design 问题行回填阈值：bigram 相似度 ≥ 此值定位到改述行（插入点=其上方），低于则节首插入。
 *  回填只插入永不删除（评审 P1 清偿：引用问题原文的作答行相似度可胜过真改述行，任何替换式
 *  回填都有静默销毁 agent 内容的面——插入式把「绝不删除」做成结构不变量，不再依赖阈值甄别）。 */
const QUESTION_REPAIR_SIM_THRESHOLD = 0.5

/** sidecar 台账路径（.runtime 下，verify-draft sidecar 同族；命名空间=文件:段键）。 */
export function draftLedgerPath(runtimeRoot, changeName) {
  return runtimeStatePath(runtimeRoot, `draft-ledger-${changeName}.json`)
}

const AGENT_SLOT = (n, hint) => `<!--AGENT:槽${n} ${hint}——例外裁决书写面（机器段之外合法） -->`

/**
 * 复合标准拆分 v2 起退役（2026-10-04-thin-docs-v2 FR-03）：「A/B」「A；B」保持整条——
 * 拆分是静默变形（谓词词表误判成对短名词/路径形态的历史坑全在同链），一条标准一行是
 * --input 书写者的责任，机器不做语义猜测。v1 在途变更的 redraft 同享本口径（摘录端
 * 单一实现，双轨差异只在文档形态不在摘录语义）。
 */

/**
 * 从任务原话摘「成功标准」条目（行级机械提取：「成功标准/验收」节下的条目行；无节则回退列表行）。
 * 编号劫持通道 v2 起退役（2026-10-04-thin-docs-v2 FR-03）：正文「1. …」编号条目不再取代成功
 * 标准节（动机/背景节的编号列点被误劫持为 FR 是实证变形）——条目只认「成功标准」节与无节时的
 * 列表行。opts.numberedChannel 参数保留兼容（redraft 调用面）但恒无效。
 */
/**
 * 续行合并判定（cli-protocol-trust，R17 实证）：括号/引号未闭合，或行尾悬空连接符
 * （冒号/顿号/逗号/开括号）→ 该行与下一行本是一条标准（--input 手写换行拆散）。
 * 节标题行（成功标准：/动机：等）不参与合并——它们必须独立成行才能被节检测正则命中。
 */
const SECTION_HEAD_RE = /^(?:#+\s*)?(成功标准|验收标准|验收|acceptance|动机|背景|关键问题|变更范围|需求|非目标)[：:]?$/i
function needsContinuationMerge(line) {
  if (SECTION_HEAD_RE.test(line)) return false
  if (/[：:、，,（(【\[「『]$/u.test(line)) return true // 行尾悬空连接符/开括号收尾
  const pairs = [['(', ')'], ['（', '）'], ['【', '】'], ['[', ']'], ['「', '」'], ['『', '』']]
  for (const [o, c] of pairs) {
    const open = (line.match(new RegExp('\\' + o, 'g')) || []).length
    const close = (line.match(new RegExp('\\' + c, 'g')) || []).length
    if (open > close) return true
  }
  return false
}

/** 碎片特征检测（cli-protocol-trust）：括号不平衡/开括号收尾/闭括号开头——只警告不阻断
 * （句子级强切与「完整标点收尾」自检经方案评审否决：误伤复合条目/无标点短条目）。 */
function detectFragmentedCriteria(criteria, context) {
  for (const c of criteria || []) {
    const open = (c.match(/[（(【\[「『]/g) || []).length
    const close = (c.match(/[）)】\]」』]/g) || []).length
    if (open !== close || /[（(【\[「『]$/u.test(c) || /^[）)】\]」』]/.test(c)) {
      console.warn(`⚠️ 摘录碎片特征：条目「${String(c).slice(0, 50)}${String(c).length > 50 ? '…' : ''}」括号不平衡（${open} 开/${close} 闭）——疑为切分残留，请核对 ${context || 'requirements/tasks'} 机器段`)
    }
  }
}

/** tasks 行截断（cli-protocol-trust）：60 字硬切改句界感知（窗内取末个句读，无则硬切），
 * 带省略号收尾。下游消费按 `- [ ] task-NN` 前缀锚（complete.js 勾选正则/--step 断言），
 * 不依赖截断长度——放宽安全（方案评审确认）。导出供 test/draft-continuation 直测。 */
export function clipTaskText(s) {
  const str = String(s || '')
  if (str.length <= 80) return str
  const win = str.slice(0, 80)
  const m = win.match(/[。；;！!？?，,][^。；;！!？?，,]*$/)
  const cut = m ? win.slice(0, win.length - m[0].length + 1) : win
  return cut.replace(/[,，、;；\s]+$/, '') + '…'
}

/**
 * 轻量起草范围指引（2026-12-14-delivery-boundary-review task-05 / FR-01 / D-003@v1、D-010@v1）：复用
 * extractSuccessCriteria 只回显 --input 原文的成功标准**机械计数**（不作规模判断、不用关键词/散文正则），
 * 附多独立目标/取舍的出路指引——轻量道不承载拆分审批，须回头脑风暴预段落 delivery-proposal.json 经 CLI
 * 专属确认；单一验收目标（含跨仓单目标）直接继续。纯文本行，不往 Markdown 注入机器态 Markup（D-unmapped-525@v1）。
 * @returns {string[]} 指引行（无 --input 时计数为 0，仍输出出路行）
 */
export function draftScopeGuidanceLines({ input }) {
  const crit = input ? extractSuccessCriteria(input) : []
  return [
    `📦 交付范围提示：--input 原文含 ${crit.length} 条成功标准（机械计数，非规模判断）——多条验收标准/多需求/多模块可单变更完整承接，不因数量/复杂度/文件数/模块数/角色数/页面数被要求拆分或强制进 MASTER；仅当存在延期/取消/待定等范围取舍，或同时满足三条拆分条件（多个独立价值可分别验收的交付结果＋确需分别交付/验收/发布/归档/回滚/独立治理＋单变更与 Wave/批量/跨仓机制无法合理满足），或用户明确要求 MASTER 时，才先走头脑风暴预段（sillyspec run brainstorm --change <名>）落 delivery-proposal.json 经 CLI 专属确认；否则直接继续，零新文件零新命令。`,
  ]
}

export function extractSuccessCriteria(input, opts = {}) {
  if (!input) return []
  const NL = /\r\n|\r|\n/
  const rawLines = String(input).split(NL).map((l) => l.trim()).filter(Boolean)
  // 续行合并（R17 实证：括号换行的单条标准被行级切分拆成两条碎片）
  const lines = []
  for (const l of rawLines) {
    const prev = lines[lines.length - 1]
    // 节标题合并守卫（2026-10-13-extract-head-guard 实证：动机行尾未闭合左括号 → 续行合并把
    // 「成功标准：」并入动机、合并行以冒号收尾继续触发合并雪崩吞并全部条目行、提取 0 条。
    // 节标题是结构边界——即使 prev 残缺也无条件独立成行。守卫只判当前行属性，不改
    // needsContinuationMerge 本体（其括号判定是 R17 括号跨行并回的承重面）。
    if (SECTION_HEAD_RE.test(l)) { lines.push(l); continue }
    if (prev != null && needsContinuationMerge(prev)) lines[lines.length - 1] = prev + l
    else lines.push(l)
  }
  const criteria = []
  let inSection = false
  let sawSection = false
  for (const raw of lines) {
    const line = raw.replace(/^#+\s*/, '')
    if (/^(成功标准|验收标准|验收|acceptance)\s*[：:]?$/i.test(line)) { inSection = true; sawSection = true; continue }
    if (/^(动机|背景|关键问题|变更范围|需求|非目标)/i.test(line)) { inSection = false; continue }
    if (!sawSection && /^[-*•]\s+\S/.test(raw)) { criteria.push(raw.replace(/^[-*•]\s+/, '')); continue }
    if (inSection) {
      const item = raw.replace(/^[-*•\d.)、]+\s*/, '')
      if (item && !/^#/.test(item)) criteria.push(item)
    }
  }
  return criteria
}

/** proposal 机器稿（--input 转写：动机/关键问题/变更范围/成功标准四机器段+AGENT 槽）。 */
function draftProposal({ change, input, criteria }) {
  const crit = criteria || extractSuccessCriteria(input)
  const wrapped = (key, body) => wrapSection({ key, body, amendCmd: AMEND_CMD(change), guardNote: GUARD_NOTE })
  const text = [
    '---',
    `author: flow-machine-draft`,
    `created_at: ${new Date().toISOString()}`,
    '---',
    `# 提案书（Proposal）— ${change}`,
    '',
    '## 动机',
    wrapped('proposal-motivation', `任务原话转写：${input || '（未提供 --input）'}`),
    AGENT_SLOT(1, '动机例外裁决'),
    '',
    '## 变更范围',
    wrapped('proposal-scope', crit.length > 0
      ? ['按成功标准机械推导，共 ' + crit.length + ' 条验收面：', ...crit.map((c, i) => `${i + 1}. ${c}`)].join('\n')
      : '（--input 未含成功标准条目——flow done 测试门与工件校验为默认验收面）'),
    '',
    '## 成功标准（可验证）',
    wrapped('proposal-criteria', crit.length > 0
      ? crit.map((c, i) => `${i + 1}. ${c}`).join('\n')
      : '1. flow done 六子步全绿（测试门实测通过+工件指纹校验通过）'),
    AGENT_SLOT(2, '成功标准例外裁决（增删条目在此书写）'),
    '',
  ].join('\n')
  return { text, sections: collectSections(text) }
}

// ════════════════════════════ v2 纯 markdown 起草族（2026-10-04-thin-docs-v2）════════════════════════════
// 文档=人类可读正文（零指纹标记零 AGENT 槽注释）；FR 只给标题锚（成功标准原文逐字），
// SHALL 正文/Scenario 场景块/绑定行由 agent 撰写，空答在验收端拒收（护栏#2：守卫在验收侧）。

/** proposal v2：动机原话转写 + 范围/成功标准纯文本清单。 */
function draftProposalV2({ change, input, criteria }) {
  const crit = criteria || []
  const lines = [
    '---',
    `author: flow-machine-draft`,
    `created_at: ${new Date().toISOString()}`,
    '---',
    `# 提案书（Proposal）— ${change}`,
    '',
    '## 动机',
    '',
    `任务原话转写：${input || '（未提供 --input）'}`,
    '',
    '## 变更范围',
    '',
    ...(crit.length > 0
      ? [`按成功标准机械推导，共 ${crit.length} 条验收面：`, ...crit.map((c, i) => `${i + 1}. ${c}`)]
      : ['（--input 未含成功标准条目——flow done 测试门与工件校验为默认验收面）']),
    '',
    '## 成功标准（可验证）',
    '',
    ...(crit.length > 0
      ? crit.map((c, i) => `${i + 1}. ${c}`)
      : ['1. flow done 六子步全绿（测试门实测通过+工件校验通过）']),
    '',
  ]
  return lines.join('\n')
}

/** requirements v2：FR 标题锚（成功标准原文逐字、不截断）+ SHALL/Scenario 撰写指引 + 纯文本绑定行。 */
function draftRequirementsV2({ change, criteria }) {
  const crit = criteria && criteria.length > 0 ? criteria : null
  const n = crit ? crit.length : 1
  const frBlocks = (crit || ['（按任务语义撰写）']).map((c, i) => {
    const id = `FR-${String(i + 1).padStart(2, '0')}`
    return [
      `### ${id}: ${c}`,
      '',
      `- （待撰写：把本条成功标准改写为一句可判定的行为规定并标约束强度——必须/禁止/SHOULD/可以）`,
      '',
      '#### 场景：主路径',
      '',
      '（按需保留或改写：Given 前提 / When 触发 / Then 可判定预期——每边界情形一个场景块，归档索引用场景名作摘要）',
    ].join('\n')
  })
  const bindingRows = Array.from({ length: n }, (_, i) =>
    `FR-${String(i + 1).padStart(2, '0')}: （待填——写验证方式：自动化测试 / 复用已有测试 / 命令验证 / 行为实测 / 人工验收 / 共享验证 / 无需独立验证）`)
  return [
    '---',
    `author: flow-machine-draft`,
    `created_at: ${new Date().toISOString()}`,
    '---',
    `# 需求规格（Requirements）— ${change}`,
    '',
    '## 功能需求',
    '',
    ...frBlocks.flatMap((b) => [b, '']),
    '## 验证方式（每条 FR 至少一行——`FR-NN: <验证方式>`；低风险可写一行 `统一：<验证方式>`；空行/待填在 flow done 拒收）',
    '',
    ...bindingRows.join('\n').split('\n'),
    '',
  ].join('\n')
}

/** design v2：四节问题文本（DESIGN_QUESTIONS 单一源逐字）+ 作答区（答案写在问题下方）。 */
function draftDesignRecordV2({ change }) {
  const secs = DESIGN_QUESTIONS.sections.map((s) => [
    `## ${s.heading}`,
    '',
    ...s.lines,
    '',
    // entries 节（D-006@v2）：预填五列表头+分隔行，不预填数据行——示例放横幅与拒收文案（防示例被计为有效行）
    ...(s.key === 'entries' ? ['| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |', '|---|---|---|---|---|', ''] : []),
  ])
  return [
    '---',
    `author: flow-machine-draft`,
    `created_at: ${new Date().toISOString()}`,
    '---',
    `# 设计记录（Design Record）— ${change}`,
    '',
    ...secs.flat(),
  ].join('\n')
}

/** tasks v2：工作分解种子（2026-10-07-thin-tasks-v3，镜像锚契约退役）——成功标准逐条转写为
 * `- [ ] task-NN:` 工作行（多数成功标准本就是祈使工作语句），agent 按真实实现路径自由增删改；
 * 零文件内指令（书写规则由 flow start 横幅与命令卡承载——文件里只剩任务本体）。 */
function draftTasksV2({ change, criteria, withTasks }) {
  const crit = criteria || []
  const rows = crit.length > 0
    ? crit.map((c, i) => `- [ ] task-${String(i + 1).padStart(2, '0')}: ${c}`)
    : ['- [ ] task-01: 完成实现并使 flow done 六子步全绿']
  return [
    '---',
    `author: flow-machine-draft`,
    `created_at: ${new Date().toISOString()}`,
    '---',
    `# 任务注册表（Tasks）— ${change}`,
    '',
    ...rows,
    '',
  ].join('\n')
}

/**
 * v2 工件校验（flow done artifacts 子步消费面；ledger.schemaVersion===2 时取代指纹三态+槽位门）。
 * 拒收项（violations）：四问被删/节空答、FR 未撰写行为句（缺强度词）、绑定行空/待填、
 * 四件缺失/结构缺失、tasks 工作队列空。漂移 advisory：锚内成功标准在 requirements FR 标题中
 * 失踪（门柱漂移嫌疑——agent 改写是合法例外，advisory 提示审核面核对，不阻断；tasks 侧
 * 零 advisory——工作分解归 agent，2026-10-07-thin-tasks-v3）。
 * adopted brainstorm 变更（opts.skipDesign）豁免 design 四节门（设计承诺以 brainstorm design 为准）。
 */
/** v3：去重成功标准节前的动机截断 + 纯文本生成。 */
function stripCriteriaSection(input) {
  const t = String(input || '')
  const lines = t.split('\n')
  const idx = lines.findIndex((l) => /^(?:#+\s*)?(?:成功标准|验收标准|验收|acceptance)(?:（[^）]*）|\([^)]*\))?[：:]?\s*$/i.test(l.trim()))
  return (idx >= 0 ? lines.slice(0, idx).join('\n') : t).trim()
}

function draftProposalV3({ change, input, criteria }) {
  const crit = criteria || []
  const motive = stripCriteriaSection(input) || '（未提供 --input）'
  const lines = [
    '---', 'author: flow-machine-draft', `created_at: ${new Date().toISOString()}`, '---',
    `# 提案书（Proposal）— ${change}`, '',
    '## 动机', '', `任务原话转写：${motive}`, '',
    '## 变更范围', '', `共 ${crit.length || 1} 条验收面，见下。`, '',
    '## 成功标准（可验证）', '',
    ...(crit.length > 0 ? crit.map((c, i) => `${i + 1}. ${c}`) : ['1. flow done 六子步全绿（测试门实测通过+工件校验通过）']),
    '',
  ]
  return lines.join('\n')
}

function draftRequirementsV3({ change, criteria }) {
  const crit = criteria && criteria.length > 0 ? criteria : null
  const list = crit || ['（按任务语义撰写）']
  const blocks = list.map((c, i) => {
    const id = `FR-${String(i + 1).padStart(2, '0')}`
    return [`### ${id}: ${c}`, '', '- 行为规定：复用成功标准原文', '']
  })
  const rows = list.map((_, i) => `FR-${String(i + 1).padStart(2, '0')}: （待填——写验证方式：自动化测试 / 复用已有测试 / 命令验证 / 行为实测 / 人工验收 / 共享验证 / 无需独立验证）`)
  return [
    '---', 'author: flow-machine-draft', `created_at: ${new Date().toISOString()}`, '---',
    `# 需求规格（Requirements）— ${change}`, '', '## 功能需求', '',
    ...blocks.flatMap((b) => b),
    '## 验证方式（每条 FR 至少一行——`FR-NN: <验证方式>`；低风险可写一行 `统一：<验证方式>`；空行/待填在 flow done 拒收）', '',
    ...rows,
    '',
  ].join('\n')
}

function draftDesignRecordV3({ change }) {
  const rows = RISK_DIMENSIONS.map((d) => `| ${d.heading} |  |  |`)
  return [
    '---', 'author: flow-machine-draft', `created_at: ${new Date().toISOString()}`, '---',
    `# 设计记录（Design Record）— ${change}`, '',
    `## ${V3_MANAGED.approach}`, '本变更怎么解决问题？改哪里、为什么选这个方案（一两段）。', '',
    `## ${V3_MANAGED.risk}`, '',
    '> 四维全不相关时可单行写「全部不相关：<共享依据>」；表格与简写不得混用。', '',
    '| 维度 | 相关性 | 依据 |', '|---|---|---|', ...rows, '',
    `## ${V3_FILELIST_HEADING}`, '',
    '| 操作 | 文件路径 | 说明 |', '|---|---|---|',
    '',
  ].join('\n')
}

/**
 * 升档骨架回填（2026-12-24-micro-escalation-governance，FR-03）：micro 自动升档时 micro_anchor 已有
 * title/input/criteria/scope/approach/risk，v3 骨架不该是空模板。在 draftDesignRecordV3 骨架上：
 *   - 做法概述：写入 approach（普通行=实质作答，带升档继承注记）；
 *   - 风险自判表：「风险与死路」预填「相关 | micro 风险声明升档继承」，其余三行留空待 agent 判定；
 *   - 文件变更清单：按 scope 填 `| 修改 | <path> | micro scope 声明 |`；
 *   - 追加四维节骨架（标题 + `>` 逐字问题原文 + `>` 引导），「风险与死路」写入 risk 文本（普通行=实质作答）。
 * verifyThinDocsV3 对回填骨架：问题原文/维度节/实质作答均在场，只剩「相关性未填/依据为空」三类待 agent 决策。
 * 纯函数（同输入同输出），ledger 首版即回填版（不污染 editRatio）；本模块内由 redraftMissingArtifacts 消费。
 * @param {string} skeletonText draftDesignRecordV3 产出
 * @param {{ approach?: string, risk?: string, scope?: string[] }} anchor flow-state.micro_anchor
 * @returns {string}
 */
function applyMicroAnchorToDesignV3(skeletonText, anchor) {
  const a = anchor && typeof anchor === 'object' ? anchor : {}
  let text = String(skeletonText || '')
  const approach = typeof a.approach === 'string' ? a.approach.trim() : ''
  const risk = typeof a.risk === 'string' ? a.risk.trim() : ''
  const scope = Array.isArray(a.scope) ? a.scope.map((p) => String(p).trim()).filter(Boolean) : []
  // 做法概述：引导行之后插入 approach
  const guide = '本变更怎么解决问题？改哪里、为什么选这个方案（一两段）。'
  if (approach && text.includes(guide)) {
    text = text.replace(guide, `${guide}\n\n升档继承（micro 做法声明）：${approach}`)
  }
  // 风险自判表：风险与死路预填相关
  text = text.replace('| 风险与死路 |  |  |', '| 风险与死路 | 相关 | micro 风险声明升档继承（下方「风险与死路」节已预填，请复核展开） |')
  // 文件变更清单：scope 行
  if (scope.length > 0) {
    const rows = scope.map((p) => `| 修改 | ${p} | micro scope 声明 |`).join('\n')
    text = text.replace('| 操作 | 文件路径 | 说明 |\n|---|---|---|\n', `| 操作 | 文件路径 | 说明 |\n|---|---|---|\n${rows}\n`)
  }
  // 四维节骨架（逐字问题原文来自 DESIGN_QUESTIONS 单一源）
  const sections = DESIGN_QUESTIONS.sections.filter((s) => s.key !== 'approach')
  const tail = []
  for (const s of sections) {
    tail.push(`## ${s.heading}`, '')
    for (const q of s.lines) tail.push(`> ${q}`)
    tail.push('')
    if (s.key === 'risks') {
      tail.push(risk ? `${risk}（升档继承自 micro 风险声明，请复核展开）` : '（升档继承：micro 风险声明为空，请作答最大风险与放弃的方案）', '')
    } else if (s.key === 'contract') {
      tail.push('> （升档继承：按上方文件变更清单补动词前缀契约行，或写「无接口变更」）', '')
    } else if (s.key === 'boundaries') {
      tail.push('> （升档继承：逐问作答；答不了即设计缺口）', '')
    } else if (s.key === 'entries') {
      tail.push('> （升档继承：按实际操作入口逐行列出，或写「不适用：<理由>」单行）', '')
    }
  }
  return text.replace(/\n+$/, '\n') + tail.join('\n')
}

function draftTasksV3({ change, criteria, withTasks }) {
  return draftTasksV2({ change, criteria, withTasks })
}

function normalizeLf(s) { return String(s || '').replace(/\r\n/g, '\n') }
function sha256Hex(s) { return createHash('sha256').update(normalizeLf(s), 'utf8').digest('hex') }

/** 把 design 按 frontmatter/preamble + 每个 `## ` 节切块（v3 spec_baseline 用）。 */
export function splitDesignBlocks(designText) {
  const lines = normalizeLf(designText).split('\n')
  const blocks = {}
  const order = []
  const duplicates = []
  let curKey = 'preamble'
  let buf = []
  const flush = () => {
    blocks[curKey] = sha256Hex(buf.join('\n').replace(/\n+$/, ''))
    if (!order.includes(curKey)) order.push(curKey)
  }
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      flush()
      curKey = line.trim()
      if (order.includes(curKey)) duplicates.push(curKey)
      buf = [line]
    } else buf.push(line)
  }
  flush()
  return { blocks, order, duplicates }
}

function managedHeadings(designQuestions = [], baseline = null) {
  const set = new Set([`## ${V3_MANAGED.approach}`, `## ${V3_MANAGED.risk}`, `## ${V3_FILELIST_HEADING}`])
  for (const d of RISK_DIMENSIONS) set.add(`## ${d.heading}`)
  for (const s of DESIGN_QUESTIONS.sections) set.add(`## ${s.heading}`)
  for (const s of (Array.isArray(designQuestions) ? designQuestions : [])) {
    if (s && s.heading) set.add(`## ${s.heading}`)
  }
  if (baseline && baseline.blocks && typeof baseline.blocks === 'object') {
    for (const k of Object.keys(baseline.blocks)) set.add(k)
  }
  return set
}

function dimensionHeadingMap(designQuestions = []) {
  const map = new Map()
  for (const d of RISK_DIMENSIONS) map.set(`## ${d.heading}`, d.key)
  for (const s of (Array.isArray(designQuestions) ? designQuestions : [])) {
    if (!s || !s.heading) continue
    const hit = RISK_DIMENSIONS.find((d) => d.key === s.key || d.heading === s.heading)
    if (hit) map.set(`## ${s.heading}`, hit.key)
  }
  return map
}

/** 重复受管标题检查（v3 design：同一受管节只允许出现一次，防同名块覆盖哈希）。 */
function findDuplicateManagedHeadings(designText, designQuestions = []) {
  const split = splitDesignBlocks(designText)
  const managed = managedHeadings(designQuestions)
  return split.duplicates.filter((k) => managed.has(k))
}

/**
 * v3 基线完整性校验：逐块核对既有正文不缺失/不修改/不重排，新增块仅允许追加维度节。
 * supplemented 为数组时追加校验新增维度节必须已登记补答；null 时仅做结构校验（补答候选登记前）。
 */
export function validateSpecBaselineIntegrity({ designText, specBaseline, designQuestions = [], supplemented = null } = {}) {
  const violations = []
  const extraDimensions = []
  if (!specBaseline || typeof specBaseline !== 'object' || !specBaseline.blocks || typeof specBaseline.blocks !== 'object') {
    violations.push('spec_baseline 缺失')
    return { violations, extraDimensions }
  }
  const cur = splitDesignBlocks(designText)
  const managed = managedHeadings(designQuestions, specBaseline)
  for (const k of cur.duplicates) {
    if (managed.has(k)) violations.push(`design 重复受管标题（spec_baseline 完整性失败）：${k}`)
  }
  const baseKeys = (Array.isArray(specBaseline.order) && specBaseline.order.length > 0)
    ? specBaseline.order.filter((k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(specBaseline.blocks, k))
    : Object.keys(specBaseline.blocks)
  const baseSet = new Set(baseKeys)
  for (let i = 0; i < baseKeys.length; i++) {
    const k = baseKeys[i]
    if (!Object.prototype.hasOwnProperty.call(cur.blocks, k)) {
      violations.push(`spec_baseline 块缺失：${k}`)
      continue
    }
    if (cur.blocks[k] !== specBaseline.blocks[k]) violations.push(`spec_baseline 块被修改：${k}`)
    if (cur.order[i] !== k) violations.push(`spec_baseline 块顺序被重排：${k}`)
  }
  const dimMap = dimensionHeadingMap(designQuestions)
  for (let i = 0; i < cur.order.length; i++) {
    const k = cur.order[i]
    if (k === 'preamble' || baseSet.has(k)) continue
    const dimKey = dimMap.get(k)
    if (!dimKey) {
      violations.push(`spec_baseline 新增非法块：${k}（仅允许追加维度节）`)
      continue
    }
    if (i < baseKeys.length) violations.push(`spec_baseline 新增维度节位置非法：${k}（仅允许追加在基线之后）`)
    extraDimensions.push(dimKey)
    if (Array.isArray(supplemented) && !supplemented.includes(dimKey)) {
      violations.push(`spec_baseline 新增维度节未登记补答：${k}`)
    }
  }
  return { violations, extraDimensions: [...new Set(extraDimensions)] }
}

/**
 * v3 补答内容摘要：对基线之外的维度节（supplemented 面）逐块取哈希并按出现顺序聚合。
 * 任一补答节新增/删除/改写/重排都会改变 digest，供缓存子步与 review 结果失效判定。
 */
export function computeSupplementDigest({ designText, specBaseline, designQuestions = [] } = {}) {
  if (!specBaseline || typeof specBaseline !== 'object' || !specBaseline.blocks || typeof specBaseline.blocks !== 'object') {
    return { digest: sha256Hex('[]'), keys: [], headings: [] }
  }
  const cur = splitDesignBlocks(designText)
  const baseKeys = (Array.isArray(specBaseline.order) && specBaseline.order.length > 0)
    ? specBaseline.order.filter((k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(specBaseline.blocks, k))
    : Object.keys(specBaseline.blocks)
  const baseSet = new Set(baseKeys)
  const dimMap = dimensionHeadingMap(designQuestions)
  const extras = []
  for (const k of cur.order) {
    if (k === 'preamble' || baseSet.has(k)) continue
    const dimKey = dimMap.get(k)
    if (!dimKey) continue
    extras.push({ heading: k, key: dimKey, hash: cur.blocks[k] })
  }
  return {
    digest: sha256Hex(JSON.stringify(extras)),
    keys: extras.map((e) => e.key),
    headings: extras.map((e) => e.heading),
  }
}

/**
 * 维度节定位（2026-12-30 FR-04）：先按锚/常量完整标题逐字匹配，再按别名等价（`## 边界与并发`
 * 等短标题或带注记标题）兜底——别名只对维度节的标题行生效，受管章节（做法/风险自判/清单）不受影响。
 * @returns {number} 命中行下标；-1 未找到
 */
function findDimensionSectionIndex(lines, d, anchorSections) {
  const sec = (Array.isArray(anchorSections) ? anchorSections : []).find((s) => s && s.key === d.key)
  const exact = new Set([`## ${d.heading}`])
  if (sec && sec.heading) exact.add(`## ${sec.heading}`)
  for (let i = 0; i < lines.length; i++) {
    if (exact.has(lines[i].trim())) return i
  }
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim()
    // 受管章节优先于别名（`## 风险自判` 含「风险」不得被误认成「风险与死路」维度节）
    if (t === `## ${V3_MANAGED.approach}` || t === `## ${V3_MANAGED.risk}` || new RegExp(`^##\\s+${V3_FILELIST_HEADING}`).test(t)) continue
    const m = /^##\s+(.+)$/.exec(t)
    if (m && dimensionKeyOfLabel(m[1]) === d.key) return i
  }
  return -1
}

// ── 验证方式节解析与引用链（2026-12-31-test-policy-consistency-fixes P1-2）──
// 节名双匹配（新「## 验证方式」兼容旧「## 测试绑定」）；`统一：<验证方式>` 一行覆盖无独立行的低风险 FR；
// `复用/共享 FR-NN`、`复用/共享 变更级` 为引用——沿引用链求实际依据（visited 防环），引用不存在 /
// 变更级缺失 / 循环引用三类无实际依据在校验门拒收；extract 按解析后的实际依据产测试锚（共享自动化测试
// 的关联传播）。命令验证/行为实测/人工验收天然无测试路径 token，不产锚、不要求伪造。
const VERIFY_HEAD_LINE_RE = /^##\s*(验证方式|测试绑定)/m
const VERIFY_ROW_LINE_RE = /^(FR-\d{2})[：:]\s*(.*)$/
const UNIFIED_ROW_RE = /^统一[：:]\s*(\S.*)$/
const REF_FR_RE = /(?:复用|共享)\s*(FR-\d{2})/
const REF_UNIFIED_RE = /(?:复用|共享)\s*(?:变更级|统一)/

/** 解析 requirements「## 验证方式」（兼容旧「## 测试绑定」）节：FR 行表 + 统一行（低风险共享）。 */
export function parseVerificationSection(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const start = lines.findIndex((l) => VERIFY_HEAD_LINE_RE.test(l))
  const rows = new Map()
  let unified = null
  if (start !== -1) {
    for (let i = start + 1; i < lines.length && !/^##\s/.test(lines[i]); i++) {
      const t = lines[i].trim()
      const um = UNIFIED_ROW_RE.exec(t)
      if (um) { if (unified == null) unified = um[1].trim(); continue }
      const bm = VERIFY_ROW_LINE_RE.exec(t)
      if (bm && !rows.has(bm[1])) rows.set(bm[1], bm[2].trim())
    }
  }
  return { present: start !== -1, rows, unified }
}

/**
 * 沿「复用/共享」引用链解析某 FR 的实际验证依据。
 * @returns {{ basis: 'own'|'unified'|'none', content: string, refChain: string[], problem: string|null }}
 *  problem：'missing-fr:<id>'（引用的 FR 不存在）| 'missing-unified'（引用变更级但无统一行）| 'cycle'
 */
export function resolveVerificationBasis(frId, rows, unified, frIds) {
  const refChain = [frId]
  const seen = new Set(refChain)
  let cur = frId
  for (;;) {
    const content = rows.get(cur)
    if (content === undefined) {
      return unified != null
        ? { basis: 'unified', content: unified, refChain, problem: null }
        : { basis: 'none', content: '', refChain, problem: null }
    }
    const rm = REF_FR_RE.exec(content)
    if (rm) {
      const target = rm[1]
      if (!frIds.includes(target)) return { basis: 'none', content, refChain, problem: `missing-fr:${target}` }
      if (seen.has(target)) { refChain.push(target); return { basis: 'none', content, refChain, problem: 'cycle' } }
      seen.add(target); refChain.push(target); cur = target; continue
    }
    if (REF_UNIFIED_RE.test(content)) {
      return unified != null
        ? { basis: 'unified', content: unified, refChain, problem: null }
        : { basis: 'none', content, refChain, problem: 'missing-unified' }
    }
    return { basis: 'own', content, refChain, problem: null }
  }
}

/** 校验（verifyThinDocsV3 / verifyThinDocsV2 / verifyRequirementBindings 共用）：空槽、缺行、无依据引用。 */
export function verifyVerificationRows(frIds, rows, unified) {
  const out = []
  for (const id of frIds) {
    const v = rows.get(id)
    if (v !== undefined && (!v || v.startsWith('（待填'))) { out.push({ id, kind: 'unanswered', message: `${id} 验证方式未作答——空行/待填在收口拒收` }); continue }
    if (v === undefined && unified == null) { out.push({ id, kind: 'missing', message: `${id} 验证方式行缺失——格式 \`FR-NN: <验证方式>\`（低风险可写一行 \`统一：<验证方式>\`）` }); continue }
    const r = resolveVerificationBasis(id, rows, unified, frIds)
    if (r.problem === 'cycle') out.push({ id, kind: 'cycle', message: `${id} 验证方式循环引用（${r.refChain.join('→')}），无实际验证依据——至少一条 FR 须写实际验证手段` })
    else if (typeof r.problem === 'string' && r.problem.startsWith('missing-fr:')) out.push({ id, kind: 'missing-ref', message: `${id} 验证方式引用的 ${r.problem.slice('missing-fr:'.length)} 不存在——只能复用/共享本变更内已有 FR 的验证` })
    else if (r.problem === 'missing-unified') out.push({ id, kind: 'missing-unified', message: `${id} 验证方式引用变更级验证，但节内无「统一：<验证方式>」行` })
  }
  return out
}

/** v3 工件校验（design 2026-12-18-thin-flow-doc-protocol）。 */
export function verifyThinDocsV3({ changeDir, ledger, skipDesign = false, repair = true, specBaseline = null, effectiveRelevant = [] }) {
  const violations = []
  const advisories = []
  const repairs = []
  const read = (f) => { try { return normalizeLf(readFileSync(join(changeDir, f), 'utf8')) } catch { return null } }
  const dText = read('design.md')
  if (!skipDesign) {
    if (dText === null) violations.push('design.md 缺失——删除后重入 flow start 补生成')
    else {
      const lines = dText.split('\n')
      const approachHead = lines.findIndex((l) => l.trim() === `## ${V3_MANAGED.approach}`)
      if (approachHead === -1) violations.push(`design「## ${V3_MANAGED.approach}」节缺失`)
      else {
        let end = lines.findIndex((l, i) => i > approachHead && /^##\s/.test(l))
        if (end === -1) end = lines.length
        const ans = lines.slice(approachHead + 1, end).some((l) => { const t = l.trim(); return t && !t.startsWith('>') && !/^本变更怎么解决问题/.test(t) })
        if (!ans) violations.push(`design「${V3_MANAGED.approach}」未作答`)
      }
      const triage = parseRiskTriage(dText)
      if (triage.invalid.length > 0) violations.push(`design「${V3_MANAGED.risk}」无效：${triage.invalid.join('；')}`)
      if (triage.missing.length > 0) violations.push(`design「${V3_MANAGED.risk}」缺维度：${triage.missing.join('、')}`)
      const baseRel = computeEffectiveRelevant({ triage, supplemented: [] })
      const eff = [...new Set([...baseRel, ...(Array.isArray(effectiveRelevant) ? effectiveRelevant : [])])]
      const anchorSections = ledger?.anchor?.designQuestions?.sections || DESIGN_QUESTIONS.sections
      for (const d of RISK_DIMENSIONS) {
        const sec = anchorSections.find((s) => s.key === d.key)
        const heading = sec ? sec.heading : d.heading
        const hIdx = findDimensionSectionIndex(lines, d, anchorSections)
        if (hIdx === -1) {
          if (eff.includes(d.key)) violations.push(`design 缺少相关维度节「${heading}」（effectiveRelevant 强制应存）`)
          continue
        }
        let end = lines.findIndex((l, i) => i > hIdx && /^##\s/.test(l))
        if (end === -1) end = lines.length
        const secLines = lines.slice(hIdx + 1, end)
        if (d.key === 'entries') {
          // 以定位到的节内容构造规范标题子文本喂单源解析器（别名标题 `## 入口` 也能解析）
          const entriesText = `## ${d.heading}\n${lines.slice(hIdx + 1, end).join('\n')}`
          const { rows, invalid } = parseEntryTable(entriesText)
          for (const inv of invalid) violations.push(`design「${heading}」入口表无效行：${inv}`)
          // 「未作答」只对有效相关维度判（2026-12-24-micro-escalation-governance）：风险自判表判「不相关」的预置节
          // 无需作答；「相关性未填」已由风险自判 invalid 独立拦截——不放松任何门
          if (rows.length === 0 && eff.includes(d.key) && !hasNaExemptionLine(lines, hIdx, end)) violations.push(`design「${heading}」未作答——至少一行有效入口表或「不适用：<理由>」`)
        } else {
          // 2026-12-30 FR-04：v3 不再强制问题原文逐字在场（问句是引导模板非语义契约；实质作答判定仍在下方）
          const qSet = new Set(sec ? sec.lines : [])
          const substantive = secLines.some((l) => { const t = l.trim(); return t && !qSet.has(t) && !t.startsWith('>') && !/^\d+[.、)]\s.*[？?]/.test(t) })
          if (!substantive && eff.includes(d.key)) violations.push(`design「${heading}」未作答——问题原文下方至少一行实质作答`) // 同上：仅有效相关维度要求实质作答
        }
      }
      const flHead = lines.findIndex((l) => new RegExp(`^##\\s+${V3_FILELIST_HEADING}`).test(l.trim()))
      if (flHead === -1) violations.push(`design「## ${V3_FILELIST_HEADING}」节缺失`)
      else {
        const issue = detectFileListSectionIssue(join(changeDir, 'design.md'))
        if (issue) violations.push(`design 文件变更清单节未解析出有效路径（标题「${issue.headingLine}」在场）`)
      }
      if (specBaseline && specBaseline.blocks && typeof specBaseline.blocks === 'object') {
        const integ = validateSpecBaselineIntegrity({ designText: dText, specBaseline, designQuestions: anchorSections })
        for (const v of integ.violations) violations.push(v)
      } else {
        for (const k of findDuplicateManagedHeadings(dText, anchorSections)) {
          violations.push(`design 重复受管标题（spec_baseline 完整性失败）：${k}`)
        }
      }
    }
  }

  const rText = read('requirements.md')
  if (rText === null) violations.push('requirements.md 缺失——删除后重入 flow start 补生成')
  else {
    const rLines = rText.split('\n')
    const frHeadRe = /^### (FR-\d{2}):\s*(.*)$/
    const frIds = []
    const criteria = Array.isArray(ledger?.anchor?.criteria) ? ledger.anchor.criteria : []
    for (let i = 0; i < rLines.length; i++) {
      const m = rLines[i].match(frHeadRe)
      if (!m) continue
      frIds.push(m[1])
      let j = i + 1
      const body = []
      while (j < rLines.length && !/^(###|##)\s/.test(rLines[j])) { body.push(rLines[j]); j++ }
      const actLine = body.find((l) => /^\s*-\s*行为规定[：:]/.test(l))
      if (!actLine) violations.push(`${m[1]} 行为规定行缺失——写「- 行为规定：复用成功标准原文」或含强度词的补充行为句`)
      else {
        const val = actLine.replace(/^\s*-\s*行为规定[：:]\s*/, '').trim()
        if (!val) violations.push(`${m[1]} 行为规定为空`)
        else if (/复用成功标准原文/.test(val)) {
          const idx = Number(m[1].slice(3)) - 1
          const expect = criteria[idx]
          if (expect != null && m[2].trim() !== String(expect).trim()) violations.push(`${m[1]} 复用成功标准原文要求 FR 标题与成功标准逐字一致`)
        } else if (!FR_STRENGTH_RE.test(actLine)) violations.push(`${m[1]} 补充行为规定缺少强度词（必须/禁止/SHOULD/MUST）`)
      }
      i = j - 1
    }
    if (frIds.length === 0) violations.push('requirements 功能需求区为空——至少一条 `### FR-NN: 标题` + 行为规定')
    const bindStart = rLines.findIndex((l) => VERIFY_HEAD_LINE_RE.test(l))
    if (bindStart === -1) violations.push('requirements「## 验证方式」节缺失——每条 FR 至少一行验证方式（兼容旧「## 测试绑定」）')
    else {
      const { rows: bindRows, unified } = parseVerificationSection(rText)
      for (const v of verifyVerificationRows(frIds, bindRows, unified)) violations.push(v.message)
    }
  }
  const tText = read('tasks.md')
  if (tText === null) violations.push('tasks.md 缺失')
  else if (!/^- \[[ xX]\] task-\d+:/m.test(tText)) violations.push('tasks.md 至少一条任务行 `- [ ] task-NN:`')
  const pText = read('proposal.md')
  if (pText === null) violations.push('proposal.md 缺失')
  else if (!/^##\s+成功标准/m.test(pText)) violations.push('proposal「## 成功标准」节缺失')
  return { violations, advisories, repairs, triage: dText != null ? parseRiskTriage(dText) : null }
}

/**
 * v3 design 结构补齐（2026-12-30 FR-04；verify-drafts --fix 专用，批准前才调用）：只对当前
 * design.md **插入**缺失结构件，绝不改写/删除已有正文、不填相关性/依据/任何答案：
 *   - 缺受管章节（做法概述 / 风险自判 / 文件变更清单）→ 补标题与模板表头/引导问句；
 *   - 风险自判表缺维度行 → 补空行（`| 维度 |  |  |`；「全部不相关」简写在场则不补表）；
 *   - effectiveRelevant 中缺节的相关维度 → 追加 `## <heading>` + 逐字问题原文（`> ` 引用行）；
 *   - 已有维度节完全无问题原文 → 标题行后插入 `> <q>` 行（其下答案原样不动）。
 * 纯计算返回新文本，写盘由调用方执行（已批准/有 spec_baseline 的文档调用方须拒绝调用）。
 * @returns {{ changed: boolean, inserted: string[], text: string|null }}
 */
export function repairDesignStructure({ changeDir, ledger, effectiveRelevant = [] }) {
  const inserted = []
  const p = join(changeDir, 'design.md')
  let orig = ''
  try { orig = normalizeLf(readFileSync(p, 'utf8')) } catch { return { changed: false, inserted, text: null } }
  const anchorSections = ledger?.anchor?.designQuestions?.sections || DESIGN_QUESTIONS.sections
  const secSpec = (key) => anchorSections.find((s) => s && s.key === key) || DESIGN_QUESTIONS.sections.find((s) => s.key === key)
  const lines = orig.split('\n')
  const sectionEnd = (hIdx) => {
    let end = lines.findIndex((l, i) => i > hIdx && /^##\s/.test(l))
    if (end === -1) end = lines.length
    return end
  }
  const appendBlock = (block) => {
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop()
    lines.push('', ...block)
  }

  // 1) 受管章节：做法概述 / 风险自判
  if (!lines.some((l) => l.trim() === `## ${V3_MANAGED.approach}`)) {
    const q = (DESIGN_QUESTIONS.sections.find((s) => s.key === 'approach') || {}).lines || []
    const block = [`## ${V3_MANAGED.approach}`, ...q.map((x) => `> ${x}`), '']
    const riskAt = lines.findIndex((l) => l.trim() === `## ${V3_MANAGED.risk}`)
    if (riskAt !== -1) lines.splice(riskAt, 0, ...block)
    else appendBlock(block)
    inserted.push(`section:${V3_MANAGED.approach}`)
  }
  const riskIdx = lines.findIndex((l) => l.trim() === `## ${V3_MANAGED.risk}`)
  if (riskIdx === -1) {
    const rows = RISK_DIMENSIONS.map((d) => `| ${d.heading} |  |  |`)
    appendBlock([`## ${V3_MANAGED.risk}`, '', '> 四维全不相关时可单行写「全部不相关：<共享依据>」；表格与简写不得混用。', '', '| 维度 | 相关性 | 依据 |', '|---|---|---|', ...rows, ''])
    inserted.push(`section:${V3_MANAGED.risk}`)
  } else {
    const riskEnd = sectionEnd(riskIdx)
    const secLines = lines.slice(riskIdx + 1, riskEnd)
    const hasShorthand = secLines.some((l) => /^\s*全部不相关\s*[：:]\s*\S/.test(l))
    if (!hasShorthand) {
      const present = new Set()
      for (const l of secLines) {
        if (!l.trim().startsWith('|')) continue
        const cells = l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((s) => s.trim())
        if (cells.length < 3 || cells.every((c) => /^:?-{2,}:?$/.test(c))) continue
        const key = dimensionKeyOfLabel(cells[0].replace(/[*`]/g, ''))
        if (key) present.add(key)
      }
      const missing = RISK_DIMENSIONS.filter((d) => !present.has(d.key))
      if (missing.length > 0) {
        let lastTable = -1
        for (let i = riskIdx + 1; i < riskEnd; i++) { if (lines[i].trim().startsWith('|')) lastTable = i }
        const ins = missing.map((d) => `| ${d.heading} |  |  |`)
        lines.splice(lastTable !== -1 ? lastTable + 1 : riskEnd, 0, ...ins)
        for (const d of missing) inserted.push(`risk-row:${d.key}`)
      }
    }
  }

  // 2) 维度节：相关维度缺节补模板；已有节缺问题原文在标题行后补 `> <q>`
  for (const d of RISK_DIMENSIONS) {
    const hIdx = findDimensionSectionIndex(lines, d, anchorSections)
    const spec = secSpec(d.key)
    const qs = (spec && Array.isArray(spec.lines)) ? spec.lines : []
    // P1-15（2027-01-02-micro-escalation-false-positives FR-05）：entries 节补齐带固定五列表头
    // + 分隔行（此前只插 blockquote 说明不插表头，自拟表头被校验器当数据行报错）。
    const entryHeader = d.key === 'entries'
      ? [ENTRY_TABLE_HEADER_ROW, '|---|---|---|---|---|', '']
      : []
    if (hIdx === -1) {
      if (!Array.isArray(effectiveRelevant) || !effectiveRelevant.includes(d.key)) continue
      appendBlock([`## ${(spec && spec.heading) || d.heading}`, ...qs.map((q) => `> ${q}`), ...entryHeader])
      inserted.push(`dimension-section:${d.key}`)
      continue
    }
    if (qs.length > 0) {
      const end = sectionEnd(hIdx)
      const body = lines.slice(hIdx + 1, end)
      const hasAny = qs.some((q) => body.some((l) => l.trim() === q || l.trim().includes(q)))
      if (!hasAny) {
        lines.splice(hIdx + 1, 0, ...qs.map((q) => `> ${q}`))
        inserted.push(`questions:${d.key}`)
      }
    }
    // entries 节在场但全无管道行 → 补表头模板（只插入不改写；节内已有管道行时不插——
    // 歪表头由校验器报「表头须为」指引，自动混插会制造新噪音）
    if (d.key === 'entries') {
      const end = sectionEnd(hIdx)
      const secLines = lines.slice(hIdx + 1, end)
      const hasPipe = secLines.some((l) => l.trim().startsWith('|'))
      const hasNa = secLines.some((l) => /^\s*不适用\s*[：:]\s*\S/.test(l))
      if (!hasPipe && !hasNa) {
        let insertAt = end
        while (insertAt > hIdx + 1 && lines[insertAt - 1].trim() === '') insertAt--
        lines.splice(insertAt, 0, ...entryHeader)
        inserted.push('entry-table-header')
      }
    }
  }

  // 3) 文件变更清单节（缺节补标题与表头；已有节不重写其行）
  if (!lines.some((l) => new RegExp(`^##\\s+${V3_FILELIST_HEADING}`).test(l.trim()))) {
    appendBlock([`## ${V3_FILELIST_HEADING}`, '', '| 操作 | 文件路径 | 说明 |', '|---|---|---|', ''])
    inserted.push(`section:${V3_FILELIST_HEADING}`)
  }

  const changed = inserted.length > 0
  const text = changed ? lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n*$/, '\n') : orig
  return { changed, inserted, text }
}

export function verifyThinDocsV2({ changeDir, ledger, skipDesign = false, repair = true }) {
  const violations = []
  const advisories = []
  const repairs = []
  const anchorCriteria = Array.isArray(ledger?.anchor?.criteria) ? ledger.anchor.criteria : []
  const read = (f) => {
    try { return readFileSync(join(changeDir, f), 'utf8').replace(/\r\n/g, '\n') } catch { return null }
  }

  // design 四节：问题在场（对锚逐字）+ 实质作答。问题行漂移（节标题在场）→ 机器按锚回填
  // （2026-10-13-design-question-autorepair：sess_dcb57f25 实证 Write 整文件重写滑误——原文
  // 3 秒前刚 Read 过仍被整段改述，事前提示是概率性防护；确定防线=锚对比，修被拦后的恢复面：
  // 高相似改述原位替换、低相似/删除节首插入，agent 作答零丢失，repairs 留痕交 flow.js 渲染）。
  if (!skipDesign) {
    const dText = read('design.md')
    if (dText === null) violations.push('design.md 缺失（v2 起草件在案）——删除后重入 flow start 补生成')
    else {
      // 回退仅作四问节文本源（存量无 ledger 降级路径）；entries 节（第五节）在回退形态下剔除——
      // 代别判定 fail-closed（D-011@v1：无 anchor 不校验第五节，防回退常量把存量变更误判新代别被新门拦）。
      const fallbackSections = DESIGN_QUESTIONS.sections.filter((s) => s.key !== 'entries')
      const anchorSections = ledger?.anchor?.designQuestions?.sections || fallbackSections
      let dLines = dText.split('\n')
      // 回填通道：改写先到不了归档（回填后进归档的就是锚文本，与人工恢复等价），写盘失败降级
      // 回带全文的拒收文案（不抛异常阻断 CLI）。
      // 问句在场判定（坑 flow-done-design-question-line-injection，2026-10-13 实证）：回答行
      // 前缀形态「N. <问句>：<答>」/「- <问句>：…」——问句锚保留在行内时视为在场，不注入
      // 不拒收。此前只认整行相等：锚折进回答行 → 相似度低于阈值 → 四条全走节首兜底插入，
      // 同位反复 splice 产出倒序重复问句块。改写形态（行内无锚原文）仍走既有回填/拒收链。
      const questionPresent = (lines, q) => lines.some((raw) => {
        const t = String(raw || '').trim()
        if (!t || t === q) return t === q
        // 包含判定只对自带编号的锚生效（四问节「N. 问句」形态——回答行「N. 问句：答」折叠
        // 是惯例书写面，注入即倒序重复块，坑 flow-done-design-question-line-injection）。
        // 无编号锚（做法/契约/风险节单行问句）不做包含判定：⑦c 契约要求引用原文的作答行
        // 仍注入锚在引用行上方（锚独立成行是审计面）——包含跳过会吃掉该注入。
        if (!/^\d+[.、)]\s/.test(q)) return false
        // 只剥一层编号/列表前缀（锚自带「N.」编号，多层剥会把锚的编号也吃掉致包含
        // 判定假阴性——① 用例实证）
        const stripped = t.replace(/^(?:\d+[.、)]\s*|[-*•]\s*)/, '')
        return stripped.includes(q)
      })
      const allQuestionLines = new Set(anchorSections.flatMap((s) => s.lines))
      const repairedLines = [...dLines]
      const repairEntries = []
      for (const sec of anchorSections) {
        for (const q of sec.lines) {
          if (questionPresent(repairedLines, q)) continue
          const hIdx = repairedLines.findIndex((l) => l.trim() === `## ${sec.heading}`)
          if (hIdx === -1) continue // 节整删 → 下方校验环拒收（文案带全文）
          let end = repairedLines.findIndex((l, i) => i > hIdx && /^##\s/.test(l))
          if (end === -1) end = repairedLines.length
          let bestIdx = -1, bestSim = 0
          for (let i = hIdx + 1; i < end; i++) {
            const t = repairedLines[i].trim()
            if (!t || allQuestionLines.has(t)) continue
            const sim = charBigramSimilarity(t, q)
            if (sim > bestSim) { bestSim = sim; bestIdx = i }
          }
          // 只插入不替换（评审 P1 清偿）：高相似定位 → 插在改述行上方（原文与改述相邻、可读性
          // 最好）；未定位 → 节首。任何路径都不改动既有行——误定位的最坏结果是插入位置欠佳。
          const insertAt = bestIdx >= 0 && bestSim >= QUESTION_REPAIR_SIM_THRESHOLD
            ? bestIdx
            : (repairedLines[hIdx + 1] === '' ? hIdx + 2 : hIdx + 1)
          repairedLines.splice(insertAt, 0, q, '')
          repairEntries.push({ heading: sec.heading, q })
        }
      }
      if (repairEntries.length > 0) {
        // repair:false 只读轨（2026-10-19-approve-gate-tick-nudge）：approve 批准面不做自动
        // 回填（写盘修复属 flow done 面）——违规照报，design.md 字节不动。
        if (repair === false) {
          for (const e of repairEntries) violations.push(`design「${e.heading}」问题文本被改写——原文：${e.q}（批准校验只读不自动回填，手工恢复此行后重试）`)
        } else {
          try {
            writeAtomicSync(join(changeDir, 'design.md'), repairedLines.join('\n'))
            dLines = repairedLines
            for (const e of repairEntries) repairs.push(`design「${e.heading}」问题行曾被改写——已按锚回填原文（agent 作答保留）：${e.q}`)
          } catch {
            for (const e of repairEntries) violations.push(`design「${e.heading}」问题文本被改写——原文：${e.q}（机器回填写盘失败，请手工恢复此行，答案写在下方）`)
          }
        }
      }
      for (const sec of anchorSections) {
        if (!dLines.some((l) => l.trim() === `## ${sec.heading}`)) {
          violations.push(`design「${sec.heading}」节被删（标题缺失）——恢复小节与四问原文后作答；问题原文：${sec.lines.join('／')}`)
          continue
        }
        for (const q of sec.lines) {
          if (!questionPresent(dLines, q)) violations.push(`design「${sec.heading}」问题文本被改写——原文：${q}（问题钉死，答案写在下方；折进回答行前缀亦算在场）`)
        }
        // 实质作答：节内非空行 - 标题行 - 问题行 - 引导行（> 开头）≥1。
        // entries 节（2026-11-29-flow-entry-table-acceptance D-006@v2 / Design Grill X-4）例外：
        // 通用判定对骨架自带的表头/分隔行恒真（agent 零作答也能过）——仅替换 answered 判定为
        // parseEntryTable 有效行（标题在场/指引句在场检查保留，与其他节同款）。
        const start = dLines.findIndex((l) => l.trim() === `## ${sec.heading}`)
        let end = dLines.findIndex((l, i) => i > start && /^##\s/.test(l))
        if (end === -1) end = dLines.length
        if (sec.key === 'entries') {
          const { rows, invalid } = parseEntryTable(dText)
          for (const inv of invalid) violations.push(`design「${sec.heading}」入口表无效行：${inv}`)
          // 零数据行且无「不适用：」豁免行 = 未作答（骨架表头/分隔行不算作答——D-006@v2/X-4；
          // parseEntryTable 的 applicable 只表达「节在场且非全豁免」，零行判定以 rows 为准）。
          if (rows.length === 0 && !hasNaExemptionLine(dLines, start, end)) {
            violations.push(`design「${sec.heading}」未作答——表格至少一行数据或写「不适用：<理由>」单行（有效行 0）；可照抄：${ENTRY_TABLE_EXAMPLE_ROW}`)
          }
          continue
        }
        const qSet = new Set(sec.lines)
        const answered = dLines.slice(start + 1, end).some((l) => {
          const t = l.trim()
          return t && !qSet.has(t) && !t.startsWith('>') && !t.startsWith('##')
        })
        if (!answered) violations.push(`design「${sec.heading}」未作答——每节至少一行（小改动可写「不适用：<理由>」）；问题原文：${sec.lines.join('／')}`)
      }
    }
  }

  // 文件变更清单节（2026-11-28-design-file-list-h1-heading）：标题在场但解析不出任何
  // 有效路径 → 提前拦截（否则问题推迟到 flow done 才以「交付文件未归因」暴露，归档后
  // 无法补救）。未写清单节的 design 返回 null，存量变更零影响；adopted design 同样检查
  // （hunk 归因读的是同一份 design.md）。
  {
    const issue = detectFileListSectionIssue(join(changeDir, 'design.md'))
    if (issue) {
      violations.push(`design 文件变更清单节未解析出有效路径（标题「${issue.headingLine}」在场）——标题 1～6 级均可（推荐 ##），表格需含文件列（可选操作列），且至少一个合法路径；否则 flow done 会报交付文件未归因`)
    }
  }

  // requirements：FR 行为句 + 绑定行
  const rText = read('requirements.md')
  const frIds = []
  if (rText === null) violations.push('requirements.md 缺失——删除后重入 flow start 补生成')
  else {
    const rLines = rText.split('\n')
    const frHeadRe = /^### (FR-\d{2}):\s*(.*)$/
    for (let i = 0; i < rLines.length; i++) {
      const m = rLines[i].match(frHeadRe)
      if (!m) continue
      frIds.push(m[1])
      // 块体：到下一 ### / ## 或文尾
      let j = i + 1
      const body = []
      while (j < rLines.length && !/^(###|##)\s/.test(rLines[j])) { body.push(rLines[j]); j++ }
      const hasStrength = body.some((l) => FR_STRENGTH_RE.test(l))
      const pending = body.some((l) => /^\s*-?\s*（待撰写/.test(l.trim()))
      if (!hasStrength || pending) violations.push(`${m[1]} 行为句未撰写——正文须含强度词（必须/禁止/SHOULD/SHOULD NOT/MUST）的一句可判定行为规定`)
      i = j - 1
    }
    if (frIds.length === 0) violations.push('requirements 功能需求区为空——至少一条 `### FR-NN: 标题` + 行为句')
    // 绑定行：## 测试绑定 节内 `FR-NN: 内容`
    const bindStart = rLines.findIndex((l) => VERIFY_HEAD_LINE_RE.test(l))
    if (bindStart === -1) violations.push('requirements「## 验证方式」节缺失——每条 FR 至少一行验证方式（兼容旧「## 测试绑定」）')
    else {
      const { rows: bindRows, unified } = parseVerificationSection(rText)
      for (const v of verifyVerificationRows(frIds, bindRows, unified)) violations.push(v.message)
    }
  }

  // tasks：工作队列非空（零任务行 → 拒收）。镜像锚契约退役（2026-10-07-thin-tasks-v3）：
  // 任务面归 agent 自由改写，成功标准对账面只在 requirements FR 标题锚——tasks 侧零 advisory。
  const tText = read('tasks.md')
  if (tText === null) violations.push('tasks.md 缺失——删除后重入 flow start 补生成')
  else {
    const taskRows = [...tText.matchAll(/^- \[([ xX])\] (task-\d+):/gm)]
    if (taskRows.length === 0) violations.push('tasks.md 无任何 task-NN 行——工作队列不可为空（至少一条 `- [ ] task-NN:` 实现步骤）')
  }

  // proposal：在场 + 成功标准节非空
  const pText = read('proposal.md')
  if (pText === null) violations.push('proposal.md 缺失——删除后重入 flow start 补生成')
  else if (!/^##\s*成功标准/m.test(pText)) violations.push('proposal「## 成功标准」节缺失——门柱锚（删除会致漂移判定失真）')

  // 漂移 advisory：requirements 的 FR 标题锚是对账面（归档索引用它）——锚文本从 requirements
  // 消失即 advisory（子字包含语义：轻改写保留原文不误报；agent 合法改写是书写面权利，advisory
  // 交审核面核对语义未失真，不阻断）。tasks 不参与（2026-10-07-thin-tasks-v3：工作分解归 agent，
  // 成功标准对账只看 FR 标题锚）。proposal 不参与（成功标准节=--input 转写件，非对账面）。
  for (let i = 0; i < anchorCriteria.length; i++) {
    const c = String(anchorCriteria[i] || '').trim()
    if (!c) continue
    const inFr = rText !== null && rText.includes(c)
    if (!inFr) advisories.push(`成功标准第 ${i + 1} 条原文未在 requirements 见到（FR 标题锚漂移嫌疑——若属有意改写请核对语义未失真）：${c.slice(0, 40)}${c.length > 40 ? '…' : ''}`)
  }
  return { violations, advisories, repairs }
}


/**
 * 成功标准 → GWT 骨架预填（governance-autopilot，R20 实证：agent 手写 FR +12 轮 Edit）——
 * 从标准文本机械推导三段。骨架进场 agent 可覆盖（消灭空槽冷启动，agent 只需改错的不需从零写）。
 */
/** When/Then 分隔符扫描（2026-10-03-fr-inject-relevance-rank）：只在括号深度 0 处生效——
 * 括号内箭头/「则/使得」不切（实证：平台仓 2026-09-30-breadcrumb-dedupe-zh FR-03 的
 * 「（changes→变更中心 等）」被当分隔符，When=半截括号、Then=后半截）。返回 [when, then] 或
 * null（无深度 0 切分点）。导出供 test 直测。 */
export function splitGwtSeparator(criterion) {
  const OPEN = new Set(['（', '(', '【', '[', '「', '『'])
  const CLOSE = new Set(['）', ')', '】', ']', '」', '』'])
  const s = String(criterion || '')
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (OPEN.has(ch)) { depth++; continue }
    if (CLOSE.has(ch)) { if (depth > 0) depth--; continue }
    if (depth > 0) continue
    if (ch === '→' || ch === '➜') return [s.slice(0, i), s.slice(i + 1)]
    if (ch === '则') return [s.slice(0, i), s.slice(i + 1)]
    if (ch === '使' && s.startsWith('使得', i)) return [s.slice(0, i), s.slice(i + 2)]
  }
  return null
}

function draftGwtSkeleton(criterion, index) {
  const c = String(criterion || '').trim()
  const id = `FR-${String(index + 1).padStart(2, '0')}`
  if (!c) return `### ${id}: （待描述）\nGiven 系统就绪\nWhen 执行目标行为\nThen 达成预期`
  const kw = c.match(/(api|端点|接口|存储|迁移|鉴权|幂等|上限|正序|增量|append-only|前端|组件|折叠|高亮|徽标|轮询|测试|E2E|curl)/gi)
  const given = kw && kw.length > 0 ? `Given ${[...new Set(kw.map(k => k.toLowerCase()))].slice(0, 3).join(' / ')} 相关模块就绪` : 'Given 系统就绪'
  const parts = splitGwtSeparator(c)
  const when = (parts && parts[0] ? parts[0] : c).trim().slice(0, 80)
  const then = (parts && parts[1] ? parts[1] : SKELETON_THEN_PLACEHOLDER).trim().slice(0, 80)
  // 标题不截断（2026-10-03-fr-inject-relevance-rank）：旧 slice(0,50) 硬切留永久残句（平台仓
  // FR-components-shared-038「…专业术语除」实证）且随归档固化进知识索引——标题全量保留。
  return `### ${id}: ${c}\n${given}\nWhen ${when}\nThen ${then}`
}

/** requirements 机器稿 v1（指纹代，存量在途变更 redraft 专用；新生成走 draftRequirementsV2）。 */
function draftRequirements({ change, criteria, input }) {
  const crit = criteria || []
  // GWT 骨架预填（governance-autopilot）：FR 区直接生成完整 Given/When/Then 块——agent 可覆盖
  const frBlocks = crit.length > 0
    ? crit.map((c, i) => draftGwtSkeleton(c, i)).join('\n\n')
    : '### FR-01: （按任务语义填写）\nGiven 系统就绪\nWhen 执行目标行为\nThen 达成预期'
  const n = crit.length > 0 ? crit.length : 1
  const bindingSlots = Array.from({ length: n }, (_, i) => {
    const id = `FR-${String(i + 1).padStart(2, '0')}`
    return `<!--AGENT:测试绑定${id} 哪个测试文件/用例覆盖这条 FR（项目相对全路径＋用例名；空槽将在 flow done 自动从测试结果补全——预填可加速）——例外裁决书写面（机器段之外合法） -->`
  }).join('\n\n')
  const text = [
    '---',
    `author: flow-machine-draft`,
    `created_at: ${new Date().toISOString()}`,
    '---',
    `# 需求规格（Requirements）— ${change}`,
    '',
    '## 功能需求（GWT 骨架已机器预填——可编辑覆盖；FR 进知识索引）',
    '',
    `<!--AGENT:FR区 agent 填写功能需求（GWT 骨架已预填——覆盖/修改/保留均可） -->`,
    frBlocks,
    '',
    '## 测试绑定（每条 FR 至少一行——空槽将在 flow done 时自动从测试结果补全）',
    '',
    bindingSlots,
    '',
  ].join('\n')
  return { text, sections: collectSections(text) }
}

/**
 * requirements「测试绑定」槽位门（flow done artifacts 子步消费面）：每条 FR 的绑定行非空
 * （「不适用：理由」=已答）。双格式：v2 纯文本行（`## 测试绑定` 节内 `FR-NN: 内容`——
 * 空行/（待填=未答）；v1 AGENT 槽标记（<!--AGENT:测试绑定FR-NN → 下一段非空=已答）。
 * FR 机器段在场但零绑定面 = 骨架早于本机制的旧版——修复路径是删 requirements.md 重入
 * flow start。纯读盘面；无 requirements.md → not-applicable（redraft 补生成）。
 */
export function verifyRequirementBindings({ changeDir }) {
  const path = join(changeDir, 'requirements.md')
  if (!existsSync(path)) return { applicable: false, emptySlots: [] }
  const text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
  // v2 纯文本验证方式（兼容旧 `## 测试绑定`）：文档含节点且无 AGENT 绑定槽 → 走行级校验
  if (VERIFY_HEAD_LINE_RE.test(text) && !/<!--\s*AGENT:测试绑定/.test(text)) {
    const frIds = [...text.matchAll(/^### (FR-\d{2}):/gm)].map((m) => m[1])
    const { rows, unified } = parseVerificationSection(text)
    const ids = frIds.length > 0 ? frIds : ['FR-01']
    const emptySlots = []
    for (const v of verifyVerificationRows(ids, rows, unified)) {
      // 缺行沿用历史「测试绑定FR-NN（行缺失）」文案（flow done ledger 消费面/既有断言锚）；其余按新口径
      emptySlots.push(v.kind === 'missing' ? `测试绑定${v.id}（行缺失）` : (v.kind === 'unanswered' ? `测试绑定${v.id}` : v.message))
    }
    if (frIds.length === 0) emptySlots.push('FR区（agent 未填写功能需求——每条 FR 格式 ### FR-NN: 标题 + 强度词行为句）')
    return { applicable: true, emptySlots }
  }
  const lines = text.split('\n')
  const emptySlots = []
  let current = null
  let hasContent = false
  let slotCount = 0
  let frAreaFilled = false
  let inFrArea = false
  let inHtmlComment = false
  const flush = () => { if (current && !hasContent) emptySlots.push(current) }
  for (const line of lines) {
    if (/^<!--\s*AGENT:FR区/.test(line)) { inFrArea = true; continue }
    // HTML 注释跳过（参考摘录里的 FR 行不算 agent 填写）：<!-- 开非 AGENT 行入注释态，--> 出
    if (/^<!--(?!.*AGENT)/.test(line.trim())) { inHtmlComment = !/-->/.test(line); continue }
    if (inHtmlComment) { if (/-->/.test(line)) inHtmlComment = false; continue }
    if (inFrArea && (/^<!--\s*AGENT:测试绑定/.test(line) || /^##\s/.test(line))) {
      inFrArea = false
      // FR 区内容检查：至少一行非注释非空的实质内容（### FR- 开头的行为需求）
      if (!frAreaFilled) emptySlots.push('FR区（agent 未填写功能需求——每条 FR 格式 ### FR-NN: 标题 + Given/When/Then）')
    }
    if (inFrArea && /^###\s+FR-/.test(line)) frAreaFilled = true
    if (/^<!--\s*AGENT:测试绑定/.test(line)) {
      flush()
      current = (line.match(/AGENT:(测试绑定\S+)/) || [])[1] || '测试绑定'
      hasContent = false
      slotCount++
      continue
    }
    if (/^<!--/.test(line) || /^#{1,6}\s/.test(line)) { flush(); current = null; continue }
    if (current && line.trim()) hasContent = true
  }
  flush()
  // FR 区在文件尾的情况（无后续节）
  if (inFrArea && !frAreaFilled) emptySlots.push('FR区（agent 未填写功能需求）')
  if (slotCount === 0 && !/AGENT:FR区/.test(text) && !/MACHINE-DRAFT:requirements-frs/.test(text)) {
    // 无 FR 区标记也无绑定槽 = 骨架过旧或异常
    return { applicable: true, emptySlots: ['（requirements 结构异常——无 FR 区标记也无绑定槽；修复：删除 requirements.md 后重入 flow start 补生成）'] }
  }
  return { applicable: true, emptySlots }
}

/**
 * 从「测试绑定」槽提取绑定行（flow done distill 子步消费面 → writeChangeTrace →
 * indexRequirements 归档提升铸全局）。锚=FR 局部编号（FR-01…，与机器 FR 序一致）；
 * 「不适用」/无路径 token 的作答不产行；tests=作答文本里的测试文件路径（去重）。
 *
 * 2026-09-26-binding-anchor-fidelity：tests 条目从纯路径扩为「路径＋可选用例锚」——
 * 用例锚只在路径 token 后的紧邻窗口（到下一路径 token 或文本尾）捕获，四形态任一：
 * 「X」＋可选 组/用例 后缀、#id、::id、> name（书写原形只摘不译，「：」后是描述不捕）；
 * 裸文件名/残缺路径段解析为项目相对全路径（直取存在优先，仓内唯一后缀命中，歧义原样保留）。
 */
// 扩展名交替按长度降序（tsx 先于 ts——坑 fr-domain-suggest 同链实证：2026-09-28 归档绑定行
// governance-cards.test.tsx 被截成 .test.ts，test-bindings 的 .ts→.tsx 变体兜底正是本序的
// 历史代偿；正则交替贪心取首个命中，短扩展名在前吃掉长扩展名的尾字符）
const TEST_PATH_TOKEN_RE = /[A-Za-z0-9_/.-]+\.(?:mjs|cjs|tsx|ts|js|py)/g
// 用例锚四形态（「X」＋可选 组/用例 后缀、#id、::id、> name）——字符类排除竖线：锚条目
// 在 FR 机器子块按 `tests: a | b` 序列化、split('|') 回读（评审 P2），带竖线的锚在竖线处
// 截断（诚实降级），不产出裂格式幻影条目。
const CASE_ANCHOR_RE = /^\s*(?:(#[^\s：；;，。\n|]+)|(::[^\s：；;，。\n|]+)|(>\s*[^：；;，。\n|]+)|(「[^」\n|]+」(?:组|用例)?))/
const isTestPathToken = (p) => /(^|\/)(test|tests)\//.test(p) || /\.(test|spec)\./.test(p) || /_test\b/.test(p) || /_spec\b/.test(p)

/** 仓内文件索引（懒建：首个直取未命中的 token 才扫描；单次提取调用内缓存）。
 *  排除依赖/生成物/治理面目录（点目录全跳）；条目上限熔断防病态大仓。 */
function buildRepoFileIndex(root) {
  const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'out', 'target', 'vendor', 'venv', '.venv', '__pycache__'])
  const files = []
  const walk = (dir) => {
    if (files.length >= 100000) return
    let ents
    try { ents = readdirSync(dir, { withFileTypes: true }) } catch { return }
    ents.sort((a, b) => (a.name < b.name ? -1 : 1))
    for (const e of ents) {
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(join(dir, e.name)) }
      else files.push(join(dir, e.name))
    }
  }
  walk(root)
  return files
}

/** 裸文件名/路径段 → 项目相对全路径：直取命中原样返回；否则仓内唯一命中（rel===p /
 *  rel 以 /p 结尾 / 基名相等）解析；零/多命中原样保留（诚实——dangling 校验自然暴露）。 */
function resolveTestPathRel(p, root, indexRef) {
  if (!root || existsSync(join(root, p))) return p
  if (!indexRef.files) indexRef.files = buildRepoFileIndex(root)
  const want = p.replace(/\\/g, '/')
  const hits = []
  for (const abs of indexRef.files) {
    const rel = abs.slice(root.length + 1).replace(/\\/g, '/')
    if (rel === want || rel.endsWith('/' + want) || rel.split('/').pop() === want) hits.push(rel)
    if (hits.length > 1) break
  }
  return hits.length === 1 ? hits[0] : p
}

function extractTestAnchors(content, root, indexRef) {
  const matches = [...content.matchAll(TEST_PATH_TOKEN_RE)]
  const out = []
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i]
    const raw = m[0].replace(/^[./\\]+/, '').replace(/\\/g, '/')
    if (!isTestPathToken(raw)) continue
    const winEnd = i + 1 < matches.length ? matches[i + 1].index : content.length
    const file = resolveTestPathRel(raw, root, indexRef)
    // 连续锚段全收（坑 test-trace-tests-glue-bracket-note 边角，2026-09-27 实证：`path「a」「b」`
    // 只粘首段、「b」静默丢弃）：路径后紧跟的每一段用例锚（四形态任意序列）各产一条
    // 书写原形条目；无锚产纯路径条目（原行为零变化）。
    let rest = content.slice(m.index + m[0].length, winEnd)
    let anchored = false
    for (;;) {
      const cm = rest.match(CASE_ANCHOR_RE)
      if (!cm) break
      out.push(file + cm[0].trim().replace(/^>\s*/, ' > '))
      rest = rest.slice(cm[0].length)
      anchored = true
    }
    if (!anchored) out.push(file)
  }
  return [...new Set(out)]
}

export function extractRequirementBindings({ changeDir, change }) {
  const path = join(changeDir, 'requirements.md')
  if (!existsSync(path)) return []
  const text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
  // v2 纯文本验证方式/测试绑定行（`## 验证方式` 兼容旧 `## 测试绑定` 节内 `FR-NN: 内容`）——tests 锚与 v1 同规则
  // （extractTestAnchors：路径 token＋可选用例锚；「不适用」/「（待填」/「无需独立验证」不产行）。
  if (VERIFY_HEAD_LINE_RE.test(text) && !/<!--\s*AGENT:测试绑定/.test(text)) {
    let root = null
    try {
      const r = dirname(dirname(dirname(changeDir)))
      root = existsSync(join(r, '.sillyspec')) ? r : process.cwd()
    } catch { root = process.cwd() }
    const indexRef = { files: null }
    const frIds = [...text.matchAll(/^### (FR-\d{2}):/gm)].map((m) => m[1])
    const { rows: vrows, unified } = parseVerificationSection(text)
    // 覆盖面 = 功能需求区 FR ∪ 节内出现的 FR 行（无 ### 标题的旧骨架仍可提取）
    const ids = [...new Set([...frIds, ...[...vrows.keys()].filter((k) => /^FR-\d{2}$/.test(k))])]
    const rows = []
    for (const id of ids) {
      // 2026-12-31 P1-2：按引用链解析后的**实际依据**产锚——统一行锚传播给无独立行的 FR，
      // `复用/共享 FR-NN` 传播目标锚；悬空/循环引用无依据不产行。
      const r = resolveVerificationBasis(id, vrows, unified, frIds)
      if (r.problem || !r.content) continue
      if (/^不适用|^无需独立验证/.test(r.content)) continue
      const tests = extractTestAnchors(r.content, root, indexRef)
      if (tests.length === 0) continue
      rows.push({ anchor: id, row_id: `${change}:flow:测试绑定${id}`, tests, reason: 'spec', state: 'candidate', discovery: 'machine', confirmed_by: null, source_change: change })
    }
    return rows
  }
  const lines = text.split('\n')
  // 仓根推导：changeDir 形如 <root>/.sillyspec/changes/<名>（主仓/worktree 同构，三层上溯）；
  // 推导失效（目录形态异构）回退 cwd
  let root = null
  try {
    const r = dirname(dirname(dirname(changeDir)))
    root = existsSync(join(r, '.sillyspec')) ? r : process.cwd()
  } catch { root = process.cwd() }
  const indexRef = { files: null }
  const rows = []
  let current = null
  let buf = []
  const flush = () => {
    if (!current) return
    const content = buf.join('\n').trim()
    buf = []
    if (!content || /^不适用/.test(content)) return
    const tests = extractTestAnchors(content, root, indexRef)
    if (tests.length === 0) return
    rows.push({ anchor: current.replace(/^测试绑定/, ''), row_id: `${change}:flow:${current.replace(/^测试绑定/, '')}`, tests, reason: 'spec', state: 'candidate', discovery: 'machine', confirmed_by: null, source_change: change })
  }
  for (const line of lines) {
    if (/^<!--\s*AGENT:测试绑定\S/.test(line)) {
      flush()
      current = (line.match(/AGENT:(测试绑定\S+)/) || [])[1] || null
      buf = []
      continue
    }
    if (/^<!--/.test(line) || /^#{1,6}\s/.test(line)) { flush(); current = null; continue }
    if (current) buf.push(line)
  }
  flush()
  return rows
}

/**
 * design.md 机器骨架（2026-09-24 v3 设计记录全档化第一片）：机器段=固定问题模板（指纹保护，
 * 问题不可被删改），AGENT 槽=作答面。盲维四问钉死在「边界与并发」节——对撞实验 5 个 P1 全落在
 * 乱序/并发/切换/作用域四维且全是承诺未落盘形态，问题模板化让危险问题每跑必被问；小改动槽里
 * 一行「不适用：<理由>」即合规（档位伸缩后续片）。
 */
export function draftDesignRecord({ change }) {
  const wrapped = (key, body) => wrapSection({ key, body, amendCmd: AMEND_CMD(change), guardNote: GUARD_NOTE })
  const text = [
    '---',
    `author: flow-machine-draft`,
    `created_at: ${new Date().toISOString()}`,
    '---',
    `# 设计记录（Design Record）— ${change}`,
    '',
    '> 四节的「问题」是机器段（指纹保护，勿改）；你的回答写在每节问题下方的 AGENT 槽里。',
    '> 每节至少一行——小改动可写「不适用：<理由>」；flow done 空槽拒收。',
    '',
    '## 做法概述',
    wrapped('design-approach', '本变更怎么解决问题？改哪里、为什么选这个方案（一两段）。'),
    AGENT_SLOT(1, '做法概述作答'),
    '',
    '## 接口契约',
    wrapped('design-contract', '动了哪些函数/端点/命令/文件格式？对外可见的签名或行为变化是什么（含「无」的说明）？'),
    AGENT_SLOT(2, '接口契约作答'),
    '',
    '## 边界与并发（盲维四问——每问必答，答不了即设计缺口）',
    wrapped('design-boundaries', [
      '1. 乱序/迟到到达：输入或事件乱序时，本设计的假设还成立吗？',
      '2. 并发写：两个执行体同时操作同一数据/文件会发生什么？',
      '3. 切换/生命周期：会话、请求或变更中途切换/中断时状态是否安全？',
      '4. 作用域：跨工作区/跨仓/多实例时数据会不会串台？',
    ].join('\n')),
    AGENT_SLOT(3, '盲维四问作答'),
    '',
    '## 风险与死路',
    wrapped('design-risks', '本方案最大的风险是什么？试过但放弃的方案及放弃理由？'),
    AGENT_SLOT(4, '风险与死路作答'),
    '',
  ].join('\n')
  return { text, sections: collectSections(text) }
}

/** tasks 机器稿（成功标准 → 逐条 checkbox 预填草稿）。计划面归 agent（2026-09-26-thin-agent-tasks，
 * 用户否决 thin-workunits 的域关键词聚类——开放世界任务形态不可穷举，枚举分类表是错误方向）：
 * 预填只是零冷启动兜底，简报明示可按实际实现路径覆写（保持 `- [ ] task-NN:` 行形态）——
 * 验收面锚定在 requirements FR（指纹保护），任务面不做机器分类。任务卡分岔：withTasks 才生成 tasks/task-NN.md。 */
function draftTasks({ change, criteria, withTasks }) {
  const crit = criteria || []
  const wrapped = (key, body) => wrapSection({ key, body, amendCmd: AMEND_CMD(change), guardNote: GUARD_NOTE })
  const rows = crit.length > 0
    ? crit.map((c, i) => `- [ ] task-${String(i + 1).padStart(2, '0')}: ${clipTaskText(c)}`)
    : ['- [ ] task-01: 完成实现并使 flow done 六子步全绿']
  const text = [
    '---',
    `author: flow-machine-draft`,
    `created_at: ${new Date().toISOString()}`,
    '---',
    `# 任务注册表（Tasks）— ${change}`,
    '',
    // tasks-rows 去指纹化（2026-09-25-feedback-fixes，平台狗粮反馈①）：勾选行在指纹段内导致
    // 勾一条就失配 → 必走 amend → editRatio=1 被判该走厚档——勾选纪律与指纹门自相矛盾。
    // 改为裸 markdown，agent 直接勾；哨兵的防假勾逻辑独立于指纹（按提交 token 判据）。
    // 2026-10-07-thin-tasks-v3：文件内指令块移除（v1 backfill 轨同 v2 契约——规则在横幅/命令卡）。
    rows.join('\n'),
    '',
  ].join('\n')
  return { text, sections: collectSections(text) }
}

/** 任务卡（--with-tasks/--thick 分岔产物，最小合规 frontmatter）。 */
function draftTaskCards({ change, criteria }) {
  const crit = (criteria && criteria.length > 0) ? criteria : ['完成实现并使 flow done 六子步全绿']
  return crit.map((c, i) => {
    const id = `task-${String(i + 1).padStart(2, '0')}`
    return {
      id,
      text: [
        '---',
        `id: ${id}`,
        `title: 'machine-drafted task ${i + 1}'`,
        `title_zh: '${c.slice(0, 30).replace(/'/g, '')}'`,
        `author: flow-machine-draft`,
        `created_at: ${new Date().toISOString()}`,
        'priority: P1',
        'depends_on: []',
        'blocks: []',
        'requirement_ids: []',
        'decision_ids: []',
        `goal: >`,
        `  ${c}`,
        '---',
        '',
      ].join('\n'),
    }
  })
}

/** decisions：只记真实新增（无真实决策=不落文件，转写任务通常为零）。 */
export function draftDecisions({ change, decisions }) {
  if (!decisions || decisions.length === 0) return null
  const wrapped = (key, body) => wrapSection({ key, body, amendCmd: AMEND_CMD(change), guardNote: GUARD_NOTE })
  const text = [
    '---',
    `author: flow-machine-draft`,
    `created_at: ${new Date().toISOString()}`,
    '---',
    `# 决策记录（Decisions）— ${change}`,
    '',
    wrapped('decisions-entries', decisions.map((d, i) => `## D-${String(i + 1).padStart(3, '0')}@v1: ${d.title}\n- 决策：${d.body}`).join('\n\n')),
    '',
  ].join('\n')
  return { text, sections: collectSections(text) }
}

/** 从稿文本收集段哈希+首版原文（ledger 记账面）。 */
function collectSections(text) {
  const blocks = []
  const re = /MACHINE-DRAFT:([\w.-]+):([0-9a-f]{64}):begin/g
  const lines = text.split('\n')
  let m
  // 按 wrapSection 结构回溯：begin 标记行下一段直到 end 标记
  let current = null
  for (const line of lines) {
    const b = line.match(/<!--\s*MACHINE-DRAFT:([\w.-]+):([0-9a-f]{64}):begin/)
    if (b) { current = { key: b[1], hash: b[2], body: [] }; blocks.push(current); continue }
    if (/<!--\s*MACHINE-DRAFT:[\w.-]+:end/.test(line)) { current = null; continue }
    if (current) current.body.push(line)
  }
  const sections = {}
  for (const b of blocks) {
    sections[b.key] = { hash: b.hash, body: b.body.join('\n') }
  }
  return sections
}

/**
 * 起草全件落盘 + draft-ledger 记账（flow start 消费面）。
 * v2（新生成）：纯 markdown 文档 + 锚入 ledger（criteria 原文 + 四问文本 + 首版全文——
 * 漂移对比与 editRatio 的基准）；文档正文零机器标记。
 * @returns {{written: string[], ledgerPath: string, criteria: string[], schema: number}}
 */
export function draftAll({ changeDir, change, input, withTasks = false, runtimeRoot, protocol = 'v2' }) {
  const criteria = extractSuccessCriteria(input)
  detectFragmentedCriteria(criteria, `flow start --input 摘录（change=${change}）`)
  const isV3 = protocol === 'v3'
  const texts = isV3
    ? {
        'proposal.md': draftProposalV3({ change, input, criteria }),
        'requirements.md': draftRequirementsV3({ change, criteria }),
        'design.md': draftDesignRecordV3({ change }),
        'tasks.md': draftTasksV3({ change, criteria, withTasks }),
      }
    : {
        'proposal.md': draftProposalV2({ change, input, criteria }),
        'requirements.md': draftRequirementsV2({ change, criteria }),
        'design.md': draftDesignRecordV2({ change }),
        'tasks.md': draftTasksV2({ change, criteria, withTasks }),
      }
  const written = []
  const schema = isV3 ? DRAFT_SCHEMA_V3 : DRAFT_SCHEMA_V2
  const ledger = {
    schemaVersion: schema,
    change,
    generatedAt: new Date().toISOString(),
    anchor: { criteria, designQuestions: DESIGN_QUESTIONS },
    files: {},
    amendments: [],
  }
  for (const [file, text] of Object.entries(texts)) {
    writeAtomicSync(join(changeDir, file), text)
    ledger.files[file] = { text }
    written.push(file)
  }
  if (withTasks) {
    const cards = draftTaskCards({ change, criteria })
    mkdirSync(join(changeDir, 'tasks'), { recursive: true })
    for (const c of cards) writeAtomicSync(join(changeDir, 'tasks', `${c.id}.md`), c.text)
    written.push(`tasks/（${cards.length} 卡）`)
  }
  const ledgerPath = draftLedgerPath(runtimeRoot, change)
  writeAtomicSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
  return { written, ledgerPath, criteria, schema }
}

/**
 * computeEditRatio——机器稿改写比例（R7 切片四 / D-005 / FR-09）：决策覆盖度机械代理。
 * LCS 行 diff：改写行数 / 首版总行数（首版为 ledger body 永存基准；AGENT 槽不属机器段
 * 天然不计入）。纯函数。
 */
export function computeEditRatio(originalBody, currentBody) {
  const a = String(originalBody || '').split('\n')
  const b = String(currentBody || '').split('\n')
  if (a.length === 0 || (a.length === 1 && !a[0])) return 0
  // LCS 长度 DP（机器段行数小，O(n·m) 足够）
  const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const lcs = dp[0][0]
  // 改写比例口径=原文被改行占比（a.length - lcs)/a.length——del+ins 双计会把「替换」算两倍
  // （2 行体改 1 行得 1.0 失真）；纯增行不改写原文不计入。
  return Math.min(1, Math.max(0, (a.length - lcs) / a.length))
}

/**
 * flow amend-draft：机器稿留痕重锚（唯一合法修改通道）。
 * 对 ledger 在案的每文件 reanchorText 重锚 + ledger 追加 amendment 审计（首版 body 不动）。
 * 切片四：amend 时对首版原文计算 editRatio（改写比例=决策覆盖度机械代理，AGENT 槽不计入）。
 * @returns {{reanchored: string[], files: string[], editRatio: number, sectionRatios: Object}}
 */
export function amendFlowDraft({ changeDir, change, runtimeRoot }) {
  const ledgerPath = draftLedgerPath(runtimeRoot, change)
  if (!existsSync(ledgerPath)) return { reanchored: [], files: [], editRatio: 0, sectionRatios: {} }
  let ledger
  try { ledger = JSON.parse(readFileSync(ledgerPath, 'utf8')) } catch { return { reanchored: [], files: [], editRatio: 0, sectionRatios: {} } }
  // v2（2026-10-04-thin-docs-v2）：无指纹段可重锚——editRatio 改对「首版全文↔当前全文」算
  // （决策密度代理延续，基准=ledger.files[].text；口径=内容行——剥空行/frontmatter/标题/引导行，
  // 结构行会把比例稀释到阈值下失真）。路由信号（返回的 sectionRatios→CLI 取段级最大）只含
  // 决策载体 proposal/design：requirements 的 FR 撰写=需求澄清、tasks 的勾选/细化=合法日常动作，
  // 计入会把每个 v2 变更都误报 route_hint:thick（与 v1「FR 段不进决策密度/tasks 去指纹」同裁）
  // ——审计面在 ledger amendment 全量记录。
  if (ledger.schemaVersion === DRAFT_SCHEMA_V2 || ledger.schemaVersion === DRAFT_SCHEMA_V3) {
    const contentLines = (t) => String(t || '').split('\n').filter((l) => {
      const s = l.trim()
      return s && s !== '---' && !s.startsWith('#') && !s.startsWith('>')
    })
    const reanchored = []
    const sectionRatios = {}
    const auditRatios = {}
    let totalOrig = 0
    let totalChanged = 0
    for (const [file, rec] of Object.entries(ledger.files || {})) {
      if (!rec || typeof rec.text !== 'string') continue
      let cur
      try { cur = readText(join(changeDir, file)) } catch { continue }
      const ratio = Math.round(computeEditRatio(contentLines(rec.text).join('\n'), contentLines(cur).join('\n')) * 1000) / 1000
      auditRatios[file] = ratio
      if (cur !== rec.text) reanchored.push(file)
      if (file === 'proposal.md' || file === 'design.md') {
        sectionRatios[file] = ratio
        const aLines = contentLines(rec.text).length
        totalOrig += aLines
        totalChanged += Math.round(ratio * aLines)
      }
    }
    if (reanchored.length > 0) {
      ledger.amendments = [...(ledger.amendments || []), { at: new Date().toISOString(), files: reanchored, schema: ledger.schemaVersion, sectionRatios: auditRatios }]
      writeAtomicSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
    }
    const editRatio = totalOrig > 0 ? Math.round((totalChanged / totalOrig) * 1000) / 1000 : 0
    return { reanchored, files: Object.keys(ledger.files || {}), editRatio, sectionRatios }
  }
  const reanchored = []
  const sectionRatios = {}
  let totalOrig = 0
  let totalChanged = 0
  for (const file of Object.keys(ledger.files || {})) {
    const mdPath = join(changeDir, file)
    let text
    try { text = readText(mdPath) } catch { continue }
    const r = reanchorText({ text, amendCmd: AMEND_CMD(change), guardNote: GUARD_NOTE })
    if (r.keys.length === 0) continue
    writeAtomicSync(mdPath, r.text)
    for (const k of r.keys) {
      const firstBody = ledger.files[file][k] && ledger.files[file][k].body
      const ratio = firstBody != null ? computeEditRatio(firstBody, r.contentByKey[k]) : 0
      sectionRatios[`${file}:${k}`] = Math.round(ratio * 1000) / 1000
      // FR 段不进决策密度（2026-09-25-fr-quality-fix，平台狗粮驱动）：agent 丰富 FR 文本=需求
      // 澄清非设计决策，计入 edit_ratio 会触发 route_hint:thick 误报，打击 FR 改善积极性。
      // sectionRatios 照记（审计可见），只是不计入 totalOrig/totalChanged 的汇总。
      const isFrSection = k === 'requirements-frs'
      if (!isFrSection) {
        const aLines = String(firstBody || '').split('\n').length
        totalOrig += aLines
        totalChanged += Math.round(ratio * aLines)
      }
      ledger.files[file][k] = { ...ledger.files[file][k], hash: bodyHash(r.contentByKey[k]) }
    }
    reanchored.push(`${file}（${r.keys.join('/')}）`)
  }
  if (reanchored.length > 0) {
    ledger.amendments = [...(ledger.amendments || []), { at: new Date().toISOString(), files: reanchored, sectionRatios }]
    writeAtomicSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
  }
  const editRatio = totalOrig > 0 ? Math.round((totalChanged / totalOrig) * 1000) / 1000 : 0
  return { reanchored, files: Object.keys(ledger.files || {}), editRatio, sectionRatios }
}

/** 三态拒收校验（flow done 工件子步消费面；无 ledger=not-applicable）。双轨：
 *  schemaVersion===2 → verifyThinDocsV2（文档↔锚对比：问题/节/FR/绑定拒收 + 漂移 advisory）；
 *  v1（缺省）→ verifyMarkers 指纹三态（存量在途变更零影响）。
 *  opts.skipDesign：adopted brainstorm 变更豁免 design 四节门（flow.js 判定后透传）。 */
export function verifyFlowDrafts({ changeDir, change, runtimeRoot, skipDesign = false, repair = true, specBaseline = null, effectiveRelevant = [] }) {
  const ledgerPath = draftLedgerPath(runtimeRoot, change)
  if (!existsSync(ledgerPath)) return { applicable: false, violations: [] }
  let ledger
  try { ledger = JSON.parse(readFileSync(ledgerPath, 'utf8')) } catch { return { applicable: false, violations: [] } }
  if (ledger.schemaVersion === DRAFT_SCHEMA_V4) {
    // micro 代别（2026-12-21-micro-spec-core）：只做结构校验（tasks.md 在场 / 任务行 / micro_anchor 齐全）
    const r = verifyMicro({ changeDir, anchor: ledger.anchor || null })
    return { applicable: true, schema: DRAFT_SCHEMA_V4, violations: r.violations || [], advisories: [] }
  }
  if (ledger.schemaVersion === DRAFT_SCHEMA_V3) {
    const r = verifyThinDocsV3({ changeDir, ledger, skipDesign, repair, specBaseline, effectiveRelevant })
    return { applicable: true, schema: DRAFT_SCHEMA_V3, ...r }
  }
  if (ledger.schemaVersion === DRAFT_SCHEMA_V2) {
    const r = verifyThinDocsV2({ changeDir, ledger, skipDesign, repair })
    return { applicable: true, schema: DRAFT_SCHEMA_V2, ...r }
  }
  const violations = []
  for (const [file, sections] of Object.entries(ledger.files || {})) {
    const mdPath = join(changeDir, file)
    let text
    try { text = readText(mdPath) } catch {
      violations.push(`机器稿「${file}」不可读（draft ledger 在案）`)
      continue
    }
    violations.push(...verifyMarkers({ text, sections, amendCmd: AMEND_CMD(change) }))
  }
  return { applicable: true, schema: 1, violations, advisories: [] }
}

/**
 * design.md AGENT 槽空槽判定（flow done 工件子步消费面）。槽内容 = 槽标记行之后到下一个
 * 标记/标题之前的非空行；「不适用：<理由>」是非空行，天然视作已答（档位伸缩的 S0 出口）。
 * 纯读盘面；无 design.md → not-applicable（存量变更/混跑回退面）。
 */
export function verifyDesignRecordFilled({ changeDir }) {
  const path = join(changeDir, 'design.md')
  if (!existsSync(path)) return { applicable: false, emptySlots: [] }
  const lines = readFileSync(path, 'utf8').replace(/\r\n/g, '\n').split('\n')
  const emptySlots = []
  let current = null
  let hasContent = false
  let slotCount = 0
  const flush = () => {
    if (current && !hasContent) emptySlots.push(current)
  }
  for (const line of lines) {
    if (/^<!--\s*AGENT:/.test(line)) {
      flush()
      current = (line.match(/AGENT:(\S+)/) || [])[1] || '槽'
      hasContent = false
      slotCount++
      continue
    }
    if (/^<!--\s*MACHINE-DRAFT:/.test(line) || /^#{1,6}\s/.test(line)) {
      flush()
      current = null
      continue
    }
    if (current && line.trim()) hasContent = true
  }
  flush()
  // 防绕过：design.md 在场但零 AGENT 槽（骨架被整删/手写替代）——机器段指纹只护 ledger 在案
  // 变更，非在案面（如工具升级前的在途变更）唯一的守卫就是这里
  if (slotCount === 0) return { applicable: true, emptySlots: ['（骨架缺失——design.md 无任何 AGENT 作答槽，被整删或手写替代；恢复机器骨架后作答）'] }
  return { applicable: true, emptySlots }
}

/**
 * 幂等补起草（2026-09-25-thin-dogfood-fixes 修复①）：draft 谱系是 flow start 时点快照——
 * 工具升级新增工件（如 design.md）后，在途变更重入 start 拿不到新稿。缺哪补哪、已存在不碰
 * （agent 已填槽/已 amend 段零影响）、ledger 合并（新文件段落入账，既有段与 amendments 原样）。
 * criteria 来源：input 显式 > 既有 proposal 的 proposal-criteria 机器段回提（input 缺省不退化
 * 为兜底单行）> 空（draft 各自兜底）。
 * microAnchor（2026-12-24-micro-escalation-governance）：micro 自动升档时传入 flow-state.micro_anchor，
 * v3 design 骨架经 applyMicroAnchorToDesignV3 回填（首版即回填版，ledger 不被 editRatio 污染）；缺省 null 零影响。
 */
export function redraftMissingArtifacts({ changeDir, change, input, runtimeRoot, microAnchor = null }) {
  // criteria 回提：input 显式 > 既有 proposal 机器段（轻量变更自产，指纹保证原文可信）> proposal
  // 手写「成功标准」节（brainstorm 预段产物，adopt 路径）> 空（draft 各自兜底）
  let criteria = input ? extractSuccessCriteria(input) : null
  if (criteria === null || (Array.isArray(criteria) && criteria.length === 0)) {
    try {
      const pText = readText(join(changeDir, 'proposal.md'))
      const block = parseMarkerBlocks(pText).find((b) => b.key === 'proposal-criteria')
      if (block) {
        criteria = block.contentLines
          .map((l) => l.trim())
          .filter((l) => /^\d+[.、]\s+/.test(l))
          .map((l) => l.replace(/^\d+[.、]\s+/, ''))
      } else {
        // adopt 回提关闭编号通道：proposal 其他节（变更范围/非目标）的编号列表会误劫持
        criteria = extractSuccessCriteria(pText, { numberedChannel: false })
      }
    } catch { /* 无 proposal 可回提 → 空，draft 各自兜底 */ }
  }
  const crit = Array.isArray(criteria) && criteria.length > 0 ? criteria : null
  const withTasks = existsSync(join(changeDir, 'tasks'))
  const ledgerPath = draftLedgerPath(runtimeRoot, change)
  let ledger = null
  try { ledger = JSON.parse(readFileSync(ledgerPath, 'utf8')) } catch { ledger = null }
  // micro 代别 4 恒 no-op（D-030@v1）：不补三件、防 legacy 判定（!==V2 && !==V3）落 v1 指纹轨覆盖 tasks.md。
  if (ledger && ledger.schemaVersion === DRAFT_SCHEMA_V4) return { drafted: [], skipped: 'micro-schema-4-noop' }
  // 双轨/三轨：v1 在途变更（ledger.schemaVersion 缺省=1）补指纹稿；v3 → v3 骨架；无 ledger 时读
  // flow-state.yaml 的 doc_protocol（仅 v3 时新建 v3），否则 v2 原路径（brainstorm 收编走旧路）。
  let flowProto = 'v2'
  let flowIsMicro = false
  try {
    const fsText = readText(join(changeDir, 'flow-state.yaml'))
    if (/^doc_protocol\s*:\s*['"]?v3['"]?\s*$/m.test(fsText)) flowProto = 'v3'
    if (/^mode\s*:\s*['"]?micro['"]?\s*$/m.test(fsText)) flowIsMicro = true
  } catch { /* 无 flow-state → v2 */ }
  if (!ledger && flowIsMicro) return { drafted: [], skipped: 'micro-mode-noop' }
  const isV3 = (ledger && ledger.schemaVersion === DRAFT_SCHEMA_V3) || (!ledger && flowProto === 'v3')
  const legacy = ledger != null && ledger.schemaVersion !== DRAFT_SCHEMA_V2 && ledger.schemaVersion !== DRAFT_SCHEMA_V3
  const drafts = legacy
    ? [
        { file: 'proposal.md', make: () => draftProposal({ change, input, criteria: crit }) },
        { file: 'requirements.md', make: () => draftRequirements({ change, criteria: crit, input }) },
        { file: 'design.md', make: () => draftDesignRecord({ change }) },
        { file: 'tasks.md', make: () => draftTasks({ change, criteria: crit, withTasks }) },
      ]
    : isV3
      ? [
          { file: 'proposal.md', make: () => ({ text: draftProposalV3({ change, input, criteria: crit }) }) },
          { file: 'requirements.md', make: () => ({ text: draftRequirementsV3({ change, criteria: crit }) }) },
          { file: 'design.md', make: () => ({ text: microAnchor ? applyMicroAnchorToDesignV3(draftDesignRecordV3({ change }), microAnchor) : draftDesignRecordV3({ change }) }) },
          { file: 'tasks.md', make: () => ({ text: draftTasksV3({ change, criteria: crit, withTasks }) }) },
        ]
      : [
          { file: 'proposal.md', make: () => ({ text: draftProposalV2({ change, input, criteria: crit }) }) },
          { file: 'requirements.md', make: () => ({ text: draftRequirementsV2({ change, criteria: crit }) }) },
          { file: 'design.md', make: () => ({ text: draftDesignRecordV2({ change }) }) },
          { file: 'tasks.md', make: () => ({ text: draftTasksV2({ change, criteria: crit, withTasks }) }) },
        ]
  const drafted = []
  const criteriaForAnchor = crit || []
  // 已发布 MASTER 子骨架的 design.md 是「待子包独立完善」占位（非真实设计承诺）：轻量收编时视为缺件，
  // 补起草 Design Record 让 agent 在机器槽位作答（否则 flow done 的设计记录门无槽可答，骨架子包无法走轻量交付；
  // 2026-12-14-master-lifecycle task-12 真实 CLI e2e 实证）。父包回链从骨架 frontmatter 回提到记录抬头。
  const masterSkeletonDesign = (p) => {
    try {
      const t = readText(p)
      const head = t.slice(0, Math.max(0, t.indexOf('-->', 3) + 3))
      if (!/generated_by:\s*sillyspec-master-apply/.test(head) || !/<!--SKELETON:TODO/.test(t)) return null
      const parent = (head.match(/^parent_change:\s*(\S+)\s*$/m) || [])[1] || null
      const childId = (head.match(/^master_child_id:\s*(\S+)\s*$/m) || [])[1] || null
      return { parent, childId }
    } catch { return null }
  }
  for (const { file, make } of drafts) {
    let skeletonPtr = null
    if (existsSync(join(changeDir, file))) {
      if (file !== 'design.md') continue
      skeletonPtr = masterSkeletonDesign(join(changeDir, file))
      if (!skeletonPtr) continue
    }
    const d = make()
    let text = d.text
    if (skeletonPtr) {
      const ptrLine = `> 父包：${skeletonPtr.parent ?? '（未知）'}（MASTER 子包 ${skeletonPtr.childId ?? ''}；批准清单与关系权威在父包 master.json，本记录由子包独立作答）`
      text = text.replace(/^(# [^\n]*\n)/m, `$1\n${ptrLine}\n`)
    }
    writeAtomicSync(join(changeDir, file), text)
    drafted.push(file)
    if (!ledger) ledger = { schemaVersion: isV3 ? DRAFT_SCHEMA_V3 : DRAFT_SCHEMA_V2, change, generatedAt: new Date().toISOString(), anchor: { criteria: criteriaForAnchor, designQuestions: DESIGN_QUESTIONS }, files: {}, amendments: [] }
    ledger.files[file] = legacy ? d.sections : { text }
  }
  if (drafted.length > 0) writeAtomicSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
  return { drafted }
}

/**
 * 收编追加测试绑定槽（2026-09-25-thin-brainstorm-prestage adopt 路径消费面）：头脑风暴产物
 * requirements 是 agent 手写、无绑定面——按文中实际 FR 编号（###/## FR-NN 标题）追加机器
 * 绑定节（纯 AGENT 槽面，不指纹）；已有绑定槽/无 requirements → no-op（redraft 先产新稿自带槽）。
 */
export function ensureBindingSlots({ changeDir }) {
  const path = join(changeDir, 'requirements.md')
  if (!existsSync(path)) return { appended: false, slots: 0 }
  let text = readText(path)
  // 双格式在场即 no-op：v1 AGENT 槽或 v2 纯文本节任一在场（redraft 先产新稿自带绑定面）
  if (/<!--\s*AGENT:测试绑定/.test(text) || /^##\s*(验证方式|测试绑定)/m.test(text)) return { appended: false, slots: 0 }
  const ids = []
  for (const m of text.matchAll(/(?:^|\n)#{2,4}\s*(FR-\d+)[^\n]*/g)) {
    const id = m[1]
    if (!ids.includes(id)) ids.push(id)
  }
  const list = ids.length > 0 ? ids : ['FR-01']
  // v2 纯文本绑定节（2026-10-04-thin-docs-v2）：行式 `FR-NN: （待填…）`——与 draftRequirementsV2
  // 及 verifyRequirementBindings/extractRequirementBindings 的 v2 分支同格式
  const slots = list.map((id) => `${id}: （待填——写验证方式：自动化测试 / 复用已有测试 / 命令验证 / 行为实测 / 人工验收 / 共享验证 / 无需独立验证）`)
  const section = `\n## 验证方式（每条 FR 至少一行：\`FR-NN: <验证方式>\`；低风险可写一行 \`统一：<验证方式>\`；flow done 空行拒收）\n\n${slots.join('\n')}\n`
  writeAtomicSync(path, text.endsWith('\n') ? text + section : text + '\n' + section)
  return { appended: true, slots: list.length }
}

export default { draftAll, amendFlowDraft, verifyFlowDrafts, verifyDesignRecordFilled, verifyRequirementBindings, verifyThinDocsV2, verifyThinDocsV3, extractRequirementBindings, ensureBindingSlots, draftDesignRecord, redraftMissingArtifacts, draftDecisions, extractSuccessCriteria, draftLedgerPath, DESIGN_QUESTIONS, DRAFT_SCHEMA_V2, DRAFT_SCHEMA_V3, splitDesignBlocks, validateSpecBaselineIntegrity, computeSupplementDigest, draftScopeGuidanceLines, parseVerificationSection, resolveVerificationBasis, verifyVerificationRows }
