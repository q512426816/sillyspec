/**
 * entry-table.js — design.md 第五节「入口与边界」管道表解析单一源（2026-11-29-flow-entry-table-acceptance）。
 *
 * 设计锚：D-006@v2（第五节必填+不适用豁免）、D-008@v1（机器只拦结构缺陷——列数/枚举/高且依据空）、
 * D-011@v1（isEntryTableGeneration 无 anchor 恒 false，不回退当前常量——代别判定 fail-closed，
 * 防 src/flow-draft.js:349 的 `|| DESIGN_QUESTIONS.sections` 回退把存量/跨机变更误判新代别）。
 *
 * 消费方：verifyThinDocsV2（task-03 entries 节 answered 判定）、cmdFlowApprove 低行裁决门（task-04）、
 * flow-preflight acceptanceRequired（task-05）、cmdFlowDone/status 验收清单渲染（task-07/08）。
 * 纯函数模块——禁止 import flow.js / flow-draft.js（防环）。
 */

/** 有效行形态（D-008：certainty 枚举 {高,低}；高必须带依据）。 */
const CERTAINTY_VALUES = ['高', '低']

/** 固定五列表头模板（P1-15：校验报错与 --fix 补齐共用单一源）。 */
const ENTRY_TABLE_HEADER_CELLS = ['入口', '预期行为', '确定性', '依据', '对端约束']
export const ENTRY_TABLE_HEADER_ROW = '| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |'

/** 拒收文案附带的可照抄示例行（R-01：CRLF / 转义竖线 / 列数三坑的恢复面）。 */
export const ENTRY_TABLE_EXAMPLE_ROW = '| 新建会话 | 分屏组保持，新会话单屏打开 | 高 | FR-app-sessions-pages-014 | — |'

/** 无效行判定与文案（invalid 行原文摘录 + 原因 + 示例）。 */
function invalidLine(raw, reason) {
  return `${reason}——原行：${raw.slice(0, 120)}（可照抄示例：${ENTRY_TABLE_EXAMPLE_ROW}）`
}

/**
 * 解析 design.md 第五节「入口与边界」管道表。
 *
 * 「不适用：」豁免形态 = 节内以「不适用：」开头的**非表格文本行**（表格数据行内写「不适用」不算——
 * 照常走列数与枚举校验，防把整表豁免偷渡成单元格字样）。
 *
 * @param {string} designText design.md 全文（CRLF/LF 均可——内部归一）
 * @returns {{applicable: boolean, rows: Array<{entry:string,behavior:string,certainty:string,basis:string,counterparty:string}>, invalid: string[]}}
 *   applicable=false 当且仅当节内存在「不适用：」非表格行（或节缺失）；节缺失时 rows=[] invalid=[]，
 *   节存在性 violation 由调用方判（本函数不区分「节缺失」与「全豁免」——调用方按标题在场判）。
 */
export function parseEntryTable(designText) {
  // micro 极简变更消费者分支（2026-12-21-micro-spec-core）：无 design / 空文本 → 不适用（空集）
  if (!String(designText || '').trim()) return { applicable: false, rows: [], invalid: [] }
  const text = String(designText || '').replace(/\r\n/g, '\n')
  const lines = text.split('\n')
  const hIdx = lines.findIndex((l) => l.trim() === `## ${'入口与边界'}`)
  if (hIdx === -1) return { applicable: false, rows: [], invalid: [] }
  let end = lines.findIndex((l, i) => i > hIdx && /^##\s/.test(l))
  if (end === -1) end = lines.length
  const sectionLines = lines.slice(hIdx + 1, end)

  const rows = []
  const invalid = []
  let sawFirstPipe = false
  // 「不适用：」豁免行：非表格文本行（不以 | 开头）
  const naLine = sectionLines.find((l) => {
    const t = l.trim()
    return t.startsWith('不适用：') && !t.startsWith('|')
  })
  if (naLine) return { applicable: false, rows: [], invalid: [] }

  for (const raw of sectionLines) {
    const t = raw.trim()
    if (!t || !t.startsWith('|')) continue // 空行/散文行跳过
    // 表头行与分隔行跳过（表头按首列「入口」识别；分隔行全为 -/:/空格/|）
    const cells = splitPipeRow(t)
    // P1-15（2027-01-02-micro-escalation-false-positives FR-05）：节内首个管道行含列名词单元格
    // （入口/预期行为/确定性/依据/对端约束 任一整格全等）但非固定五列表头 → 判歪表头，直接报
    // 模板并指出当前表头，不再当数据行报「确定性列∉{高,低}」（此前自拟表头 | 操作入口 | 行为 | …
    // 被当数据行，报错完全不提表头格式）。纯数据行开头（存量无表头形态）/分隔行开头不误报——
    // 照旧按数据行/分隔行解析（只补报错语义不收紧门）；标准表头与存量合法表零变化。
    if (!sawFirstPipe) {
      sawFirstPipe = true
      const normalized = cells.map((c) => c.trim())
      if (normalized.join('|') === ENTRY_TABLE_HEADER_CELLS.join('|')) continue
      if (normalized.some((c) => ENTRY_TABLE_HEADER_CELLS.includes(c))) {
        invalid.push(`表头须为 \`${ENTRY_TABLE_HEADER_ROW}\`——当前表头：${t.slice(0, 120)}`)
        continue
      }
    }
    // 表头按首列「入口」识别（不绑列数——列数写歪的表头不该被当数据行报错，否则一次歪法报两条噪音）
    if (cells[0] && cells[0].trim() === '入口') continue
    if (cells.every((c) => /^[-:\s]*$/.test(c))) continue
    if (cells.length !== 5) {
      invalid.push(invalidLine(t, `列数为 ${cells.length}≠5`))
      continue
    }
    const [entry, behavior, certainty, basis, counterparty] = cells.map((c) => c.trim())
    if (!CERTAINTY_VALUES.includes(certainty)) {
      invalid.push(invalidLine(t, `确定性列「${certainty || '（空）'}」∉ {高, 低}`))
      continue
    }
    if (certainty === '高' && !basis) {
      invalid.push(invalidLine(t, '确定性=高 但依据列为空（防全填高逃逸——填既有 FR/文档/代码依据，或降为低待用户裁决）'))
      continue
    }
    rows.push({ entry, behavior, certainty, basis, counterparty })
  }
  return { applicable: true, rows, invalid }
}

/** 管道行切分：剥首尾竖线、还原 \| 转义（R-01 转义竖线坑）。 */
function splitPipeRow(line) {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  // 先按未转义竖线切，再把 \| 还原为字面竖线
  const parts = s.split(/(?<!\\)\|/)
  return parts.map((p) => p.replace(/\\\|/g, '|'))
}

/**
 * 新代别判定单一源（D-011@v1）：anchor 非空且 designQuestions.sections 含 key='entries'。
 * 无 anchor（跨机 / 存量无 ledger）恒 false——fail-closed，禁止回退 DESIGN_QUESTIONS 常量
 * （回退会把存量变更误判新代别被新门拦）。四处门同用：verifyThinDocsV2 / approve 低行门 /
 * preflight 预判 / acceptance 权威子步。
 */
export function isEntryTableGeneration(anchor) {
  if (!anchor || typeof anchor !== 'object') return false
  const sections = anchor.designQuestions && Array.isArray(anchor.designQuestions.sections)
    ? anchor.designQuestions.sections
    : null
  if (!sections) return false
  return sections.some((s) => s && s.key === 'entries')
}
