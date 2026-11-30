/**
 * 2026-11-30-design-facts-close-index 回归：相近路径建议一次索引共享。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { validateDesignFileList } from '../src/design-facts.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'df-close-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })
const P = (...segs) => segs.join('/')

function treeFixture() {
  const cwd = mk()
  mkdirSync(join(cwd, 'src', 'deep', 'nested'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'widget.js'), 'x')
  writeFileSync(join(cwd, 'src', 'deep', 'nested', 'widget.js'), 'x')
  writeFileSync(join(cwd, 'src', 'deep', 'nested', 'helper.ts'), 'x')
  const changeDir = join(cwd, '.sillyspec', 'changes', 'c1')
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(changeDir, 'design.md'), [
    '# 设计',
    '## 文件变更清单',
    '| 操作 | 路径 | 说明 |',
    '|---|---|---|',
    '| 修改 | missing/prefix/widget.js | 幻觉 |',
    '| 修改 | missing/prefix/helper.ts | 幻觉 |',
    '| 修改 | dat/another/lost-file.js | 幻觉（无相近） |',
    '', '## 做法概述', 'x',
  ].join('\n'))
  return { cwd, changeDir }
}

test('D1 相近建议命中：同一索引服务多条失效路径，无相近则不附建议', () => {
  const { cwd, changeDir } = treeFixture()
  const r = validateDesignFileList({ changeDir, cwd })
  assert.equal(r.errors.length, 3, `3 条失效（实际 ${r.errors.length}）`)
  const msgs = r.errors.map((e) => e.message)
  const shortest = P('src', 'widget.js')
  const helper = P('src', 'deep', 'nested', 'helper.ts')
  assert.ok(msgs.some((m) => m.includes(shortest)), `widget 建议最短匹配 ${shortest}`)
  assert.ok(msgs.some((m) => m.includes(helper)), 'helper.ts 建议命中')
  assert.ok(!msgs[2].includes('相近既有路径'), '无相近不附建议段')
})

test('D2 源码契约：一次索引共享（无逐路径全树 BFS）', () => {
  const src = readFileSync(join(ROOT, 'src', 'design-facts.js'), 'utf8')
  assert.ok(src.includes('buildBasenameIndex'), '索引构建器存在')
  assert.ok(src.includes('closeIndexCache.get(root)'), '按根缓存复用')
  assert.ok(!src.includes('function suggestClosePaths'), '旧逐路径 BFS 已移除')
})

test('D3 多条失效路径性能：300 目录 × 8 失效 < 2500ms', () => {
  const cwd = mk()
  for (let i = 0; i < 300; i++) {
    const d = join(cwd, 'pkg', `m${i}`, 'nested')
    mkdirSync(d, { recursive: true })
    writeFileSync(join(d, `file-${i}.js`), 'x')
  }
  const changeDir = join(cwd, '.sillyspec', 'changes', 'c2')
  mkdirSync(changeDir, { recursive: true })
  const rows = []
  for (let i = 0; i < 8; i++) rows.push(`| 修改 | wrong/prefix/file-${i * 7}.js | x |`)
  writeFileSync(join(changeDir, 'design.md'), ['## 文件变更清单', '| 操作 | 路径 | 说明 |', '|---|---|---|', ...rows].join('\n'))
  const t0 = Date.now()
  const r = validateDesignFileList({ changeDir, cwd })
  const ms = Date.now() - t0
  assert.equal(r.errors.length, 8)
  assert.ok(r.errors.every((e) => e.message.includes('相近既有路径')), '每条均有建议（索引一次共享）')
  assert.ok(ms < 2500, `8 条失效应一次索引内完成（实际 ${ms}ms）`)
})
