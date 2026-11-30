/**
 * 2026-11-30-doctor-safe-actions 回归：doctor 建议动作对象形态。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { formatDoctorJson, renderDoctorSummary } from '../src/doctor-diagnostics.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function fixtureDims() {
  return [
    { name: 'retired-verify-in-flight', label: '退役阶段在途', pass: false, severity: 'warning',
      findings: ['x'], safe_actions: ['sillyspec doctor --legacy-complete-verify --change <名>（dry-run）'] },
    { name: 'change-db-consistency', label: 'change↔db 一致性', pass: false, severity: 'warning',
      findings: ['y'], safe_actions: [{ action: 'recreate_pointer', next_step: 'sillyspec platform scan' }] },
  ]
}

test('D1 --json：字符串条目兜底为对象，无字符索引垃圾', () => {
  const json = formatDoctorJson({ dimensions: fixtureDims(), dbs_summary: [] })
  assert.ok(Array.isArray(json.safe_actions), 'safeActions 数组存在')
  assert.equal(json.safe_actions.length, 2)
  for (const a of json.safe_actions) {
    assert.equal(typeof a, 'object', `条目应为对象（实际 ${JSON.stringify(a)}）`)
    assert.equal(typeof a.action, 'string', 'action 字段可用')
    assert.ok('dimension' in a, 'dimension 归属保留')
  }
  assert.equal(json.safe_actions[0].action, 'sillyspec doctor --legacy-complete-verify --change <名>（dry-run）')
  assert.equal(json.safe_actions[1].next_step, 'sillyspec platform scan')
  // 不得出现字符索引键
  const keys = Object.keys(JSON.parse(JSON.stringify(json.safe_actions[0])))
  assert.ok(!keys.some((k) => /^\d+$/.test(k)), `不得有字符索引键（实际 ${keys.join(',')}）`)
})

test('D2 人类摘要：action 正常渲染、无 undefined', () => {
  const text = renderDoctorSummary({ dimensions: fixtureDims() })
  assert.ok(text.includes('🔧 sillyspec doctor --legacy-complete-verify'), '命令可见')
  assert.ok(!/🔧 undefined/.test(text), '无 🔧 undefined')
})

test('D3 源码契约：不再以字符串 push safe_actions', () => {
  const src = readFileSync(join(ROOT, 'src/doctor-diagnostics.js'), 'utf8')
  assert.ok(!/safe_actions\.push\('/.test(src), '无字符串 push')
  assert.ok(!/\? \['sillyspec doctor --cleanup-ghosts/.test(src), 'change↔db 维度为对象数组')
})
