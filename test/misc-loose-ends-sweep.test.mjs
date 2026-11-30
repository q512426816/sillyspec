/**
 * 2026-11-30-misc-loose-ends-sweep：runDecisionRules 未接线状态留痕。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runDecisionRules } from '../src/docs-check.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('M1 未接线状态与接线注意有显式标注', () => {
  const src = readFileSync(join(ROOT, 'src', 'docs-check.js'), 'utf8')
  assert.ok(src.includes('未接线'), '标注未接线')
  assert.ok(src.includes('3 个 git 子进程'), '标注接线热点（批量取时间戳/按域缓存）')
})

test('M2 未接线函数行为不变：缺库零信号返回 empty', async () => {
  const r = await runDecisionRules({ projectRoot: ROOT, specBase: join(ROOT, '.sillyspec-no-such') })
  assert.equal(typeof r, 'object')
  assert.equal(r.empty, true)
})
