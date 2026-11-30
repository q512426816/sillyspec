/**
 * 2026-11-30-scan-codegraph-chunk 回归：affected 参数按命令行预算分块，结果并集。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { affectedTests } from '../src/scan-codegraph.js'

test('C1 长清单分块：多块 spawn、结果并集、截断标记正确', async () => {
  const files = []
  for (let i = 0; i < 200; i++) files.push(`src/very-long-module-name-${String(i).padStart(3, '0')}/file-${i}.ts`)
  const calls = []
  const deps = {
    execFile: async (_cmd, args) => {
      calls.push(args)
      // 每块返回该块文件的伪造受影响测试（并附加一个共享条目）
      const chunk = args.slice(args.indexOf('-j') + 1)
      return { stdout: JSON.stringify({ affectedTests: ['shared.test.ts', ...chunk.map((f) => `t:${f}`)] }) }
    },
  }
  const r = await affectedTests('/repo', files, deps)
  assert.ok(r, '有结果')
  assert.ok(calls.length >= 2, `长清单应分多块（实际 ${calls.length} 块）`)
  for (const args of calls) {
    const chunk = args.slice(args.indexOf('-j') + 1)
    assert.ok(chunk.length > 0 && chunk.join(' ').length <= 6000, '每块字符预算内')
  }
  assert.equal(r.affectedTests[0], 'shared.test.ts', '并集去重（shared 只出现一次）')
  assert.equal(r.truncated, true, '并集超过 limit → truncated')
})

test('C2 短清单单块：行为与旧实现一致', async () => {
  const calls = []
  const deps = { execFile: async (_c, args) => { calls.push(args); return { stdout: JSON.stringify({ affectedTests: ['a.test.ts'] }) } } }
  const r = await affectedTests('/repo', ['src/a.ts'], deps)
  assert.deepEqual(r, { affectedTests: ['a.test.ts'], truncated: false })
  assert.equal(calls.length, 1)
})

test('C3 任一块无效 → null（fail-soft 语义不变）', async () => {
  const files = []
  for (let i = 0; i < 400; i++) files.push(`src/very-long-module-name-${i}/component-file-${i}.ts`)
  let n = 0
  const deps = { execFile: async () => ({ stdout: ++n === 1 ? JSON.stringify({ affectedTests: ['x'] }) : 'not-json' }) }
  assert.equal(await affectedTests('/repo', files, deps), null)
})
