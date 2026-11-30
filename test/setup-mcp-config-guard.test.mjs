/**
 * 2026-11-30-setup-mcp-config-guard 回归：setup 不得静默清空既有 mcp.json。
 *
 * 四态 + 备份：
 *  1. missing：文件不存在 → status=missing
 *  2. ok：合法 JSON → status=ok + config
 *  3. BOM：带 UTF-8 BOM 的合法 JSON → status=ok（剥离 BOM 后解析）
 *  4. invalid：注释/尾逗号等非严格 JSON → status=invalid（调用方据此拒写）
 *  5. 写入前生成 .bak 备份，原子写后既有条目保留
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { readMcpConfigStrict, writeMcpConfig } from '../src/setup.js'

const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'setup-mcp-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const REL = '.claude/mcp.json'
function put(dir, text, bom = false) {
  const abs = join(dir, REL)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, (bom ? '﻿' : '') + text)
  return abs
}

test('S1 missing：文件不存在 → status=missing', () => {
  const dir = mk()
  assert.equal(readMcpConfigStrict(dir, REL).status, 'missing')
})

test('S2 ok：合法 JSON → status=ok 且 config 完整', () => {
  const dir = mk()
  put(dir, JSON.stringify({ mcpServers: { ctx: { command: 'npx', args: ['x'] } }, other: 1 }))
  const r = readMcpConfigStrict(dir, REL)
  assert.equal(r.status, 'ok')
  assert.equal(r.config.mcpServers.ctx.command, 'npx')
  assert.equal(r.config.other, 1)
})

test('S3 BOM：带 BOM 的合法 JSON → status=ok', () => {
  const dir = mk()
  put(dir, JSON.stringify({ mcpServers: {} }), true)
  const r = readMcpConfigStrict(dir, REL)
  assert.equal(r.status, 'ok', 'BOM 应被剥离后解析')
  assert.deepEqual(r.config, { mcpServers: {} })
})

test('S4 invalid：注释/尾逗号等非严格 JSON → status=invalid（调用方拒写）', () => {
  const dir = mk()
  const abs = put(dir, '{\n  // 注释\n  "mcpServers": {}\n}\n')
  const before = readFileSync(abs, 'utf8')
  const r = readMcpConfigStrict(dir, REL)
  assert.equal(r.status, 'invalid')
  assert.ok(typeof r.error === 'string' && r.error.length > 0, '带解析错误说明')
  assert.equal(readFileSync(abs, 'utf8'), before, '读取探测不得修改原文件')

  const dir2 = mk()
  put(dir2, '{"mcpServers": {"a": {},},}\n')
  assert.equal(readMcpConfigStrict(dir2, REL).status, 'invalid', '尾逗号同样 invalid')
})

test('S5 写入前生成 .bak 且既有条目保留', () => {
  const dir = mk()
  const original = JSON.stringify({ mcpServers: { keep: { command: 'old' } } }, null, 2) + '\n'
  const abs = put(dir, original)
  writeMcpConfig(dir, REL, { mcpServers: { keep: { command: 'old' }, added: { command: 'npx' } } }, { backup: true })
  assert.ok(existsSync(abs + '.bak'), '.bak 备份存在')
  assert.equal(readFileSync(abs + '.bak', 'utf8'), original, '备份内容为写入前原文')
  const after = JSON.parse(readFileSync(abs, 'utf8'))
  assert.equal(after.mcpServers.keep.command, 'old', '既有条目保留')
  assert.equal(after.mcpServers.added.command, 'npx', '新条目写入')
})
