/**
 * 2026-11-30-docs-refs-linear 回归：按行/token 锚定提取 与 旧全文正则 等价（金标准）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { collectDocRefs } from '../src/docs-check.js'

// 金标准：旧实现（全文全局扫描 + slice 行号）——只用于小语料对拍
const REF_SRC = /(?:repo:\/\/([A-Za-z0-9_.\-]+)\/)?([A-Za-z0-9_.\-\/]{0,256}(?:(?:\([A-Za-z0-9_.\-\/]{1,256}\)|\[[A-Za-z0-9_.\-\/]{1,256}\])[A-Za-z0-9_.\-\/]{0,256})*\.(?:js|mjs|cjs|ts|tsx|jsx|py|java|go)):(\d+)(?:-(\d+))?(\?)?/g
const SYM_SRC = /(?:repo:\/\/([A-Za-z0-9_.\-]+)\/)?([A-Za-z0-9_.\-\/]{0,256}(?:(?:\([A-Za-z0-9_.\-\/]{1,256}\)|\[[A-Za-z0-9_.\-\/]{1,256}\])[A-Za-z0-9_.\-\/]{0,256})*\.(?:js|mjs|cjs|ts|tsx|jsx|py|java|go))::([A-Za-z_$][A-Za-z0-9_$]*)/g

function golden(md) {
  const refs = []
  for (const m of md.matchAll(REF_SRC)) {
    refs.push({ ref: m[0], repo: m[1] ?? null, file: m[2], start: Number(m[3]), end: Number(m[4] ?? m[3]), kwSkip: m[5] === '?', docLine: md.slice(0, m.index).split('\n').length })
  }
  for (const m of md.matchAll(SYM_SRC)) {
    refs.push({ ref: m[0], repo: m[1] ?? null, file: m[2], symbol: m[3], kind: 'symbol', start: null, end: null, docLine: md.slice(0, m.index).split('\n').length })
  }
  return refs
}
const norm = (arr) => arr.map((r) => JSON.stringify({ ...r })).sort()

const CORPUS = [
  '裸引用 src/a.js:12 与范围 src/b.ts:3-9? 与仓库限定 repo://hub/backend/app/x.py:5',
  '路由 src/app/[slug]/page.tsx:10 与 src/lib/(group)/y.tsx:2 与 [[...slug]]/z.tsx:3',
  'markdown 链接 [t](foo.js:12) 与反引号 `src/c.go::Handler` 与 repo://hub/src/w.java::run',
  '相邻标点：见（src/d.js:7），另见「src/e.ts::fn」；还有 src/f.py:9。',
  'CRLF 行尾\r\nsrc/g.js:1\r\n`src/h.ts::boot`\r\n',
  '同行两个 a.js:1 b.py:2 与紧凑 a.js:1b.py:2 与伪命名 subtask.js:3 不算 base.js:4',
  '超长路径 ' + 'a'.repeat(300) + '.js:1',
]

test('L1 金标准等价：多形态语料逐项一致（含行号/范围/?/repo/括号路由/markdown/CRLF/相邻/长路径）', () => {
  for (const md of CORPUS) {
    assert.deepEqual(norm(collectDocRefs(md)), norm(golden(md)), `语料不等价：${md.slice(0, 40)}`)
  }
})

test('L2 2000 符号锚长行线性化（<500ms；旧全文扫描 ~2.5s）', () => {
  const pad = 'x'.repeat(400)
  const lines = []
  for (let i = 0; i < 2000; i++) lines.push(`${pad} \`src/m${i}.ts::fn${i}\``)
  const md = lines.join('\n')
  const t0 = Date.now()
  const refs = collectDocRefs(md).filter((r) => r.kind === 'symbol')
  const ms = Date.now() - t0
  assert.equal(refs.length, 2000)
  assert.equal(refs[0].docLine, 1)
  assert.equal(refs[1999].docLine, 2000)
  assert.ok(ms < 500, `应线性完成（实际 ${ms}ms）`)
})

test('L3 长行行号式同样有界（2000 条 <500ms）', () => {
  const pad = 'y'.repeat(400)
  const lines = []
  for (let i = 0; i < 2000; i++) lines.push(`${pad} \`src/n${i}.ts:${i + 1}\``)
  const t0 = Date.now()
  const refs = collectDocRefs(lines.join('\n'))
  const ms = Date.now() - t0
  assert.equal(refs.length, 2000)
  assert.equal(refs[1999].docLine, 2000)
  assert.ok(ms < 500, `应线性完成（实际 ${ms}ms）`)
})
