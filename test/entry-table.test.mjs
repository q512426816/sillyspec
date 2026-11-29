/**
 * entry-table.test.mjs — parseEntryTable / isEntryTableGeneration 单测
 * （2026-11-29-flow-entry-table-acceptance task-01，D-006@v2 / D-008@v1 / D-011@v1）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseEntryTable, isEntryTableGeneration, ENTRY_TABLE_EXAMPLE_ROW } from '../src/entry-table.js'

const design = (sectionBody) => `# 设计记录\n\n## 做法概述\n\n答。\n\n## 入口与边界\n\n${sectionBody}\n\n## 风险与死路\n\n答。\n`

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
  const r = parseEntryTable(design('| 入口 | 预期行为 | 确定性 | 依据 |\n|---|---|---|---|\n| 新建 | 保持 | 高 | FR-01 |'))
  assert.equal(r.applicable, true)
  assert.equal(r.rows.length, 0)
  assert.equal(r.invalid.length, 1)
  assert.ok(r.invalid[0].includes('列数为 4≠5'))
  assert.ok(r.invalid[0].includes(ENTRY_TABLE_EXAMPLE_ROW))
})

test('确定性枚举外的行进 invalid', () => {
  const r = parseEntryTable(design('| a | b | 中 | FR-01 | — |'))
  assert.equal(r.rows.length, 0)
  assert.ok(r.invalid[0].includes('∉ {高, 低}'))
})

test('确定性=高 且依据空 → 无效（防全填高逃逸）', () => {
  const r = parseEntryTable(design('| a | b | 高 |  | — |'))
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

test('CRLF 归一：\r\n 行尾可解析', () => {
  const text = '# d\r\n\r\n## 入口与边界\r\n\r\n| a | b | 高 | FR-01 | — |\r\n'
  const r = parseEntryTable(text)
  assert.equal(r.rows.length, 1)
  assert.equal(r.rows[0].certainty, '高')
})

test('转义竖线还原：单元格内 \\| 不裂列', () => {
  const r = parseEntryTable(design('| a\\|b | 行为含竖线 | 高 | FR-01 | — |'))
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
