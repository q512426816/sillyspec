import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { designSectionsFilled } from '../src/flow-review.js'
import { parseEntryTable, isEntryTableGeneration } from '../src/entry-table.js'
import { reconcileContract } from '../src/contract-reconcile.js'
import { DESIGN_QUESTIONS } from '../src/flow-draft.js'

const DESIGN_V3 = `---
author: t
---
# 设计记录
## 做法概述
采用精简协议。
## 风险自判
全部不相关：纯文档
## 文件变更清单
| 操作 | 文件路径 | 说明 |
|---|---|---|
| 修改 | src/x.js | x |
`

test('designSectionsFilled v3：全不相关简写已答即就绪；缺风险自判不就绪', () => {
  assert.equal(designSectionsFilled(DESIGN_V3, { st: { doc_protocol: 'v3', risk_recheck: { supplemented: [] } } }), true)
  assert.equal(designSectionsFilled('# 设计记录\n## 做法概述\n答\n', { st: { doc_protocol: 'v3' } }), false)
  // 相关维度未答（table 相关）→ 不就绪
  const rel = DESIGN_V3.replace('全部不相关：纯文档', '| 维度 | 相关性 | 依据 |\n|---|---|---|\n| 接口契约 | 相关 | 新增导出 |\n| 边界与并发（盲维四问——每问必答，答不了即设计缺口） | 不相关 | 无 |\n| 风险与死路 | 不相关 | 无 |\n| 入口与边界 | 不相关 | 无 |')
  assert.equal(designSectionsFilled(rel, { st: { doc_protocol: 'v3' } }), false)
})

test('v3 未展开 entries/contract 时消费面无误报；anchor 快照仍保持代别判定', () => {
  const anchor = { designQuestions: { sections: DESIGN_QUESTIONS.sections } }
  assert.equal(isEntryTableGeneration(anchor), true)
  const { rows, invalid } = parseEntryTable(DESIGN_V3)
  assert.equal(rows.length, 0)
  assert.deepEqual(invalid, [])
  const c = reconcileContract({ designText: DESIGN_V3, anchor, cwd: process.cwd() })
  assert.ok(c && Array.isArray(c.items))
  // 未展开契约节 → 不产生 drift 误报
  assert.equal((c.items || []).filter((i) => i.verdict === 'drift').length, 0)
})
