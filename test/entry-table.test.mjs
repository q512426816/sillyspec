/**
 * entry-table.test.mjs — parseEntryTable / isEntryTableGeneration 单测
 * （2026-11-29-flow-entry-table-acceptance task-01，D-006@v2 / D-008@v1 / D-011@v1）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseEntryTable, isEntryTableGeneration, ENTRY_TABLE_EXAMPLE_ROW } from '../src/entry-table.js'

const design = (sectionBody) => `# 设计记录\n\n## 做法概述\n\n答。\n\n## 入口与边界\n\n${sectionBody}\n\n## 风险与死路\n\n答。\n`
// P1-15 起首管道行按表头校验——数据行校验用例统一带标准表头前缀（夹具形态与真实文档一致）
const HDR = '| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |\n|---|---|---|---|---|\n'

test('有效行解析：5 列返回 rows 且字段名与形态一致', () => {
  const r = parseEntryTable(design('| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |\n|---|---|---|---|---|\n| 新建会话 | 分屏组保持 | 高 | FR-01 | — |\n| 右键菜单 | 只跳所属组 | 低 | D-003 | — |'))
  assert.equal(r.applicable, true)
  assert.equal(r.invalid.length, 0)
  assert.equal(r.rows.length, 2)
  assert.deepEqual(Object.keys(r.rows[0]), ['entry', 'behavior', 'certainty', 'basis', 'counterparty'])
  assert.equal(r.rows[0].entry, '新建会话')
  assert.equal(r.rows[1].certainty, '低')
  assert.equal(r.rows[1].basis, 'D-003')
})

test('列数≠5 的行进 invalid 且文案含示例行', () => {
  const r = parseEntryTable(design(`${HDR}| 新建 | 保持 | 高 | FR-01 |`))
  assert.equal(r.applicable, true)
  assert.equal(r.rows.length, 0)
  assert.equal(r.invalid.length, 1)
  assert.ok(r.invalid[0].includes('列数为 4≠5'))
  assert.ok(r.invalid[0].includes(ENTRY_TABLE_EXAMPLE_ROW))
})

test('确定性枚举外的行进 invalid', () => {
  const r = parseEntryTable(design(`${HDR}| a | b | 中 | FR-01 | — |`))
  assert.equal(r.rows.length, 0)
  assert.ok(r.invalid[0].includes('∉ {高, 低}'))
})

test('确定性=高 且依据空 → 无效（防全填高逃逸）', () => {
  const r = parseEntryTable(design(`${HDR}| a | b | 高 |  | — |`))
  assert.equal(r.rows.length, 0)
  assert.ok(r.invalid[0].includes('依据列为空'))
})

test('全不适用：非表格文本行 → applicable=false', () => {
  const r = parseEntryTable(design('不适用：纯文档变更，无行为入口'))
  assert.equal(r.applicable, false)
  assert.deepEqual(r.rows, [])
  assert.deepEqual(r.invalid, [])
})

test('表格数据行单元格内「不适用」字样不算豁免行（盲区 1）', () => {
  const r = parseEntryTable(design('| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |\n|---|---|---|---|---|\n| 不适用场景 | 无行为 | 高 | FR-02 | — |'))
  assert.equal(r.applicable, true)
  assert.equal(r.rows.length, 1)
  assert.equal(r.rows[0].entry, '不适用场景')
})

test('CRLF 归一：\\r\\n 行尾可解析', () => {
  const text = '# d\r\n\r\n## 入口与边界\r\n\r\n| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |\r\n|---|---|---|---|---|\r\n| a | b | 高 | FR-01 | — |\r\n'
  const r = parseEntryTable(text)
  assert.equal(r.rows.length, 1)
  assert.equal(r.rows[0].certainty, '高')
})

test('转义竖线还原：单元格内 \\| 不裂列', () => {
  const r = parseEntryTable(design(`${HDR}| a\\|b | 行为含竖线 | 高 | FR-01 | — |`))
  assert.equal(r.rows.length, 1)
  assert.equal(r.rows[0].entry, 'a|b')
})

test('节缺失 → applicable=false 零行零无效（节存在性由调用方判）', () => {
  const r = parseEntryTable('# d\n\n## 做法概述\n\n答。\n')
  assert.equal(r.applicable, false)
  assert.deepEqual(r.rows, [])
  assert.deepEqual(r.invalid, [])
})

test('分隔行与表头行不计入数据行', () => {
  const r = parseEntryTable(design('| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |\n| --- | --- | --- | --- | --- |\n|:-|:-|:-|:-|:-|\n| a | b | 高 | FR-01 | — |'))
  assert.equal(r.rows.length, 1)
  assert.equal(r.invalid.length, 0)
})

test('isEntryTableGeneration：anchor 含 entries=true', () => {
  assert.equal(isEntryTableGeneration({ designQuestions: { sections: [{ key: 'approach' }, { key: 'entries' }] } }), true)
})

test('isEntryTableGeneration：无 anchor / 空对象 / sections 无 entries 均 false（盲区 2 / D-011 fail-closed）', () => {
  assert.equal(isEntryTableGeneration(null), false)
  assert.equal(isEntryTableGeneration(undefined), false)
  assert.equal(isEntryTableGeneration({}), false)
  assert.equal(isEntryTableGeneration({ designQuestions: {} }), false)
  assert.equal(isEntryTableGeneration({ designQuestions: { sections: [{ key: 'approach' }, { key: 'contract' }] } }), false)
  assert.equal(isEntryTableGeneration({ designQuestions: { sections: [] } }), false)
})

// ── P1-15（2027-01-02-micro-escalation-false-positives FR-05）：表头模板校验 ──
// 用户实测坑：自拟表头（| 操作入口 | 行为 | …）被当数据行校验，报「确定性列『确定性』∉ {高,低}」
// 完全不提表头格式——翻归档样例才知道必须是固定五列。

test('首个管道行非标准表头 → 报表头模板并指出当前表头；不再当数据行报枚举错（P1-15 坑3）', () => {
  const r = parseEntryTable(design('| 操作入口 | 行为 | 确定性 | 依据 | 约束 |\n|---|---|---|---|---|\n| 新建会话 | 分屏保持 | 高 | FR-01 | — |\n'))
  assert.equal(r.applicable, true)
  assert.ok(r.invalid.length >= 1)
  assert.ok(r.invalid[0].includes('表头须为'), `报表头模板：${r.invalid[0]}`)
  assert.ok(r.invalid[0].includes('| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |'), '文案含固定五列表头')
  assert.ok(r.invalid[0].includes('操作入口'), '指出当前表头')
  assert.ok(!r.invalid.some((x) => x.includes('∉ {高, 低}')), '不再把歪表头当数据行校验')
})

test('首个管道行为分隔行 / 纯数据行开头（存量无表头形态）→ 不误报表头，照旧解析', () => {
  // 分隔行开头：照旧跳过（只补歪表头报错语义，不收紧存量无表头形态）
  const r = parseEntryTable(design('|---|---|---|---|---|\n| 新建会话 | 分屏保持 | 高 | FR-01 | — |\n'))
  assert.equal(r.invalid.length, 0, `分隔行开头不误报：${JSON.stringify(r.invalid)}`)
  assert.equal(r.rows.length, 1)
  // 纯数据行开头（单元格无列名词全等命中）：按数据行解析，不当表头报错
  const r2 = parseEntryTable(design('| flow start | 自检提示 | 高 | 既有命令 | 无 |\n| 入口守卫 | 按依据列校验 | 高 | FR-01 | — |\n'))
  assert.equal(r2.invalid.length, 0, `数据行含列名词子串不误判表头：${JSON.stringify(r2.invalid)}`)
  assert.equal(r2.rows.length, 2)
})

test('歪表头含列名词整格 → 报表头模板（近义表头全覆盖）', () => {
  const r = parseEntryTable(design('| 操作 | 行为 | 确定性 | 出处 | 限制 |\n|---|---|---|---|---|\n| 新建会话 | 分屏保持 | 高 | FR-01 | — |\n'))
  assert.ok(r.invalid[0].includes('表头须为'), `确定性列格全等命中列名词即判表头：${r.invalid[0]}`)
  assert.ok(r.invalid[0].includes('操作'))
})

test('标准表头空格变体与既有合法表零变化', () => {
  const r = parseEntryTable(design('|  入口  | 预期行为 | 确定性 | 依据 | 对端约束 |\n| --- | --- | --- | --- | --- |\n| 新建会话 | 分屏保持 | 高 | FR-01 | — |\n'))
  assert.equal(r.invalid.length, 0)
  assert.equal(r.rows.length, 1)
})
