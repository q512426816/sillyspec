/**
 * 2026-11-30-bindings-from-text 回归：绑定读取从已读文本切段（O(E×D)→O(E)）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { readEntryBindingsFromText, readFrBindings } from '../src/test-bindings.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'bind-text-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const TEXT = `# 域
## FR-x-1 第一条
正文说明

测试绑定：
<!-- test-bindings: 机器字段（sillyspec tests 管理），勿手改 -->
- row: r1
  tests: test/a.test.mjs「用例甲」
  reason: spec
  state: candidate
  discovery: machine

## FR-x-2 第二条
正文

## FR-x-3 第三条
无绑定段
`

test('B1 已有文本切段：命中条目返回绑定、缺失返回 null、条目间不串', () => {
  const r1 = readEntryBindingsFromText(TEXT, 'FR-x-1')
  assert.ok(Array.isArray(r1) && r1.length === 1, `FR-x-1 应 1 行（实际 ${JSON.stringify(r1)}）`)
  assert.equal(r1[0].anchor, 'FR-x-1')
  assert.ok((r1[0].tests || []).some((t) => String(t).includes('test/a.test.mjs')))
  assert.deepEqual(readEntryBindingsFromText(TEXT, 'FR-x-2'), [], '段在场但无绑定块 → 空数组')
  assert.equal(readEntryBindingsFromText(TEXT, 'FR-x-missing'), null, '段不存在 → null')
})

test('B2 readFrBindings 复用切片实现：与文本切段结果一致', () => {
  const root = mk()
  const frDir = join(root, 'fr')
  mkdirSync(frDir, { recursive: true })
  writeFileSync(join(frDir, 'dom.md'), TEXT)
  const fromFile = readFrBindings({ knowledgeRoot: root, frId: 'FR-x-1' })
  const fromText = readEntryBindingsFromText(TEXT, 'FR-x-1')
  assert.deepEqual(fromFile, fromText, '读文件定位与文本切段同源同结果')
  assert.deepEqual(readFrBindings({ knowledgeRoot: root, frId: 'FR-x-missing' }), [], '跨文件未命中 → 空数组')
})

test('B3 digest 消费面：源码从已读 text 取绑定（不再逐条目 readFrBindings）', () => {
  const src = readFileSync(join(ROOT, 'src/knowledge-digest.js'), 'utf8')
  assert.ok(/readEntryBindingsFromText\(text, e\.id\)/.test(src), 'digest 用文本切段')
  assert.ok(!/readFrBindings\(/.test(src), 'digest 不再调用 readFrBindings')
})
