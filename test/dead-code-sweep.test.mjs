/**
 * 2026-11-30-dead-code-sweep 回归：死码切片的边界钉。
 *
 * 真死（已删）：src/redlines.js（零 src 引用，verify 退役残留）+ 其测试；
 * green-cache 的死接线（machine-interface greenCachedCheck / gates 导入）已移除。
 * 非死（保留，防误删回归）：classify-change / quick-recommend 仍被 run/command 与
 * quick-audit 动态 import；green-cache 模块本身仍被 code-face-key 测试引用。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function allFiles(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) allFiles(p, out)
    else if (/\.(m?js|cjs)$/.test(e.name)) out.push(p)
  }
  return out
}

test('D1 redlines 已删除且全仓无残留引用', () => {
  assert.equal(existsSync(join(ROOT, 'src/redlines.js')), false, 'src/redlines.js 已删除')
  assert.equal(existsSync(join(ROOT, 'test/redlines.test.mjs')), false, '死代码测试已删除')
  const self = fileURLToPath(import.meta.url)
  for (const f of [...allFiles(join(ROOT, 'src')), ...allFiles(join(ROOT, 'test'))]) {
    if (f === self) continue // 本测试自身以字符串引用文件名
    const c = readFileSync(f, 'utf8')
    assert.ok(!/redlines\.js/.test(c), `${f} 不得再引用 redlines.js`)
  }
})

test('D2 green-cache 死接线已移除；模块与动态 import 消费方保留', () => {
  const mi = readFileSync(join(ROOT, 'src/machine-interface.js'), 'utf8')
  const gates = readFileSync(join(ROOT, 'src/run/gates.js'), 'utf8')
  assert.ok(!/green-cache\.js/.test(mi), 'machine-interface 无 green-cache 导入/引用')
  assert.ok(!/greenCachedCheck/.test(mi), 'greenCachedCheck 死函数已移除')
  assert.ok(!/green-cache\.js/.test(gates), 'gates 无 green-cache 导入/引用')
  // 防误删：动态 import 的消费方仍在
  assert.ok(existsSync(join(ROOT, 'src/classify-change.js')), 'classify-change 仍存（run/command 动态 import）')
  assert.ok(existsSync(join(ROOT, 'src/quick-recommend.js')), 'quick-recommend 仍存（quick-audit 动态 import）')
  assert.ok(readFileSync(join(ROOT, 'src/run/command.js'), 'utf8').includes("classify-change.js"), 'command.js 动态导入仍在')
  assert.ok(readFileSync(join(ROOT, 'src/run/quick-audit.js'), 'utf8').includes('quick-recommend.js'), 'quick-audit 动态导入仍在')
})
