/**
 * 2026-11-30-refs-length-cap 回归：file:line / file::symbol 引用正则加长度帽。
 *
 * 旧正则文件段字符类含 "."，长 run 必须逐字符回退找 \. → 二次方（32k 连续字符实测 ~1.4s）。
 * 长度帽后每位置成本变常数；既有引用形态（行号/范围/? 锚/仓库限定/方括号路由）零变化。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { collectDocRefs } from '../src/docs-check.js'

test('C1 既有引用形态零变化', () => {
  const md = [
    '见 `src/a.js:12` 与 `src/b.ts:3-9?`',
    '仓库限定 `repo://hub/backend/app/x.py:5`',
    '路由 `src/app/[slug]/page.tsx:10` 与 `src/lib/(group)/y.tsx:2`',
    '符号 `src/z.go::Handler` 与 `repo://hub/src/w.java::run`',
  ].join('\n')
  const refs = collectDocRefs(md)
  const lineRefs = refs.filter((r) => !r.symbol)
  const symRefs = refs.filter((r) => r.symbol)
  assert.equal(lineRefs.length, 5, `行号式 5 条（实际 ${JSON.stringify(lineRefs)}）`)
  assert.equal(symRefs.length, 2, `符号式 2 条（实际 ${JSON.stringify(symRefs)}）`)
  assert.ok(lineRefs.some((r) => r.file === 'src/b.ts' && r.start === 3 && r.end === 9))
  assert.ok(symRefs.some((r) => r.file === 'src/z.go' && r.symbol === 'Handler'))
})

test('C2 超长病理行：32k 连续字符不再二次方（<500ms）', () => {
  const path = 'a'.repeat(32768) + '.js:1'
  const md = '`' + path + '`'
  const t0 = Date.now()
  collectDocRefs(md)
  const ms = Date.now() - t0
  assert.ok(ms < 500, `病理行处理应 <500ms（实际 ${ms}ms）`)
})

test('C3 符号式病理行同样有界', () => {
  const md = '`' + 'b'.repeat(32768) + '.ts::x`'
  const t0 = Date.now()
  collectDocRefs(md)
  assert.ok(Date.now() - t0 < 500, '符号式病理行 <500ms')
})
