/**
 * 2026-12-01-flow-done-archive-landing-semantics 回归：flow done 终态行按落库实态条件渲染。
 *
 * 动机：repo 模式归档未落库时，flow.js 仍无条件打印「✅ flow done 完成……change 已归档注销」，
 * 尾部 epilogue 的 🚨 补救发生在 ✅ 之后——tail 消费（agent tail / 人扫尾行）得到假成功。
 * renderFlowDoneTerminalLine 把「✅ 假成功」从终态行根除：repo 未落库降级为「📦 已归档（半态）」，
 * 其余（repo 已落库 / 状态未知 / platform / never）保持成功行。
 *
 * 覆盖：
 *   ① repo 未落库（landed=false）→ 「📦 已归档（半态）」，不含「✅ flow done 完成」，指向末尾 🚨
 *   ② repo 已落库（landed=true）→ 「✅ flow done 完成」，无「半态」
 *   ③ repo 状态未知（null）→ 成功行（不误降级）
 *   ④ platform/never（landed=false）→ 成功行（changes 不入库为设计态，不判半态）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const { renderFlowDoneTerminalLine } = await import(
  pathToFileURL(join(ROOT, '..', 'src', 'run', 'flow-done-terminal.js')).href
)

const CHANGE = '2026-12-01-demo-x'
const LABEL = '5 子步 收口、patch、distill'

test('① repo 未落库 → 半态措辞，不含 ✅ 完成', () => {
  const line = renderFlowDoneTerminalLine({ change: CHANGE, subStepsLabel: LABEL, docTracking: 'repo', archiveLanded: false })
  assert.ok(line.includes('半态'), `含「半态」，实际：${line}`)
  assert.ok(!line.includes('✅ flow done 完成'), `不得含「✅ flow done 完成」（根除假成功），实际：${line}`)
  assert.ok(line.includes(CHANGE) && line.includes(LABEL), '含变更名与子步标签')
  assert.ok(line.includes('末尾') && line.includes('🚨'), '指向末尾 🚨 提交指引')
})

test('② repo 已落库 → 成功行，无半态', () => {
  const line = renderFlowDoneTerminalLine({ change: CHANGE, subStepsLabel: LABEL, docTracking: 'repo', archiveLanded: true })
  assert.ok(line.includes('✅ flow done 完成'), `成功行，实际：${line}`)
  assert.ok(!line.includes('半态'), '无半态')
})

test('③ repo 状态未知 null → 成功行（不误降级）', () => {
  const line = renderFlowDoneTerminalLine({ change: CHANGE, subStepsLabel: LABEL, docTracking: 'repo', archiveLanded: null })
  assert.ok(line.includes('✅ flow done 完成'), `null 不判未落库，走成功行，实际：${line}`)
  assert.ok(!line.includes('半态'), '无半态')
})

test('④ platform/never → 成功行（不入库为设计态）', () => {
  for (const dt of ['platform', 'never']) {
    const line = renderFlowDoneTerminalLine({ change: CHANGE, subStepsLabel: LABEL, docTracking: dt, archiveLanded: false })
    assert.ok(line.includes('✅ flow done 完成'), `${dt} 不判半态，实际：${line}`)
    assert.ok(!line.includes('半态'), `${dt} 无半态`)
  }
})

test('⑤ 归档断点行按授权态分岔（D-017@v1)：Micro 免审批免问询，升档后仍需问询，非 micro 按授权态', async () => {
  const { renderArchiveBreakpointLine } = await import('../src/flow.js')
  assert.equal(typeof renderArchiveBreakpointLine, 'function', 'renderArchiveBreakpointLine 导出在场')
  const ask = 'AskUserQuestion'
  // 未升档 micro（无 approval/spec_approved，D-017 新语义）→ 免规格审批直接归档，免结束问询
  const l1 = renderArchiveBreakpointLine({ st: { mode: 'micro' } })
  assert.ok(l1.includes('已按用户授权直接归档') || l1.includes('直接归档'), `Micro 免审批免问询，实际：${l1}`)
  assert.ok(!l1.includes(ask), 'Micro 输出无问询指令')
  const l2 = renderArchiveBreakpointLine({ st: { mode: 'micro', approval: { channel: 'user-instruction' } } })
  assert.ok(!l2.includes(ask))
  const l3 = renderArchiveBreakpointLine({ st: { mode: 'micro', approval: { channel: 'confirm' } } })
  assert.ok(!l3.includes(ask), '旧 confirm 记录不改变 Micro 免审批')
  // 升档后（mode 已删 + escalated_from_micro）→ 仍需归档断点问询/确认
  const l4 = renderArchiveBreakpointLine({ st: { tier: 'thin', escalated_from_micro: '2026-12-29T00:00:00Z' } })
  assert.ok(l4.includes(ask) && l4.includes('归档断点：全部子步完成'), `升档后需按 v3 问询，实际：${l4}`)
  // 非 micro autopilot → 已授权免问询；普通 thin 未授权 → 问询
  const l5 = renderArchiveBreakpointLine({ st: { mode: 'thin', autopilot: true } })
  assert.ok(!l5.includes(ask), 'autopilot 已授权免问询')
  const l6 = renderArchiveBreakpointLine({ st: { mode: 'thin' } })
  assert.ok(l6.includes(ask), '普通 thin 未授权仍需问询')
})
