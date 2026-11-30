/**
 * 2026-11-30-docs-symbol-cursor 回归：符号锚 docLine 游标（与行号式同源）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectDocRefs } from '../src/docs-check.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('S1 符号锚行号正确（含与行号式混排）', () => {
  const md = ['第一行', '见 `src/a.js:12` 与 `src/a.js::Handler`', '', '尾行 `src/b.go::run`'].join('\n')
  const refs = collectDocRefs(md)
  const sym = refs.filter((r) => r.kind === 'symbol')
  assert.equal(sym.length, 2)
  assert.equal(sym[0].docLine, 2)
  assert.equal(sym[1].docLine, 4)
})

test('S2 多条符号锚行号逐条正确（游标累计，不依赖 slice）', () => {
  const lines = []
  for (let i = 0; i < 60; i++) lines.push(`第 ${i + 1} 行 \`src/m${i}.ts::fn${i}\``)
  const refs = collectDocRefs(lines.join('\n')).filter((r) => r.kind === 'symbol')
  assert.equal(refs.length, 60)
  for (let i = 0; i < 60; i++) assert.equal(refs[i].docLine, i + 1)
})

test('S3 源码契约：行号不再逐条 slice（token 线性化为最终形态）', () => {
  const src = readFileSync(join(ROOT, 'src', 'docs-check.js'), 'utf8')
  assert.ok(src.includes('docs-refs-linear'), 'token 线性化实现标记存在')
  assert.ok(!src.includes('docLine: md.slice'), '旧逐条切片已移除')
})
