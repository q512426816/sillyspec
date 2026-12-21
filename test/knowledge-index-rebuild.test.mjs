/**
 * test/knowledge-index-rebuild.test.mjs — knowledge index rebuild（2026-12-14-sillyspec-c1-c3-knowledge task-09 / FR-08）
 * 双形态切段收集条目 + syncIndexRoutingLines 重算 INDEX 路由行（decisions + FR 需求索引）；幂等二次零 diff；失效行清理。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { cmdKnowledge } from '../src/stages/knowledge.js'

const roots = []
const mk = (p) => { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })
const capture = async (args, dir, opts) => {
  const lines = []
  const orig = console.log
  console.log = (...a) => lines.push(a.join(' '))
  try { await cmdKnowledge(args, dir, opts) } finally { console.log = orig }
  const text = lines.join('\n')
  let json = null
  for (const l of lines) { if (l.trim().startsWith('{')) { try { json = JSON.parse(l); break } catch {} } }
  return { text, json }
}

test('index rebuild：双形态条目收集 + decisions/FR 两段路由行重算 + 失效行清理 + 二次运行零 diff', async () => {
  const root = mk('kidx-rebuild-')
  const specBase = join(root, '.sillyspec')
  const kr = join(specBase, 'knowledge')
  mkdirSync(join(kr, 'decisions'), { recursive: true }); mkdirSync(join(kr, 'fr'), { recursive: true })
  writeFileSync(join(kr, 'decisions', 'core.md'), [
    '# 决策知识 — core', '',
    '## D-core-001@v1 数字尾决策', '状态：implemented', '变更：c1', '',
    '## D-core-3f9c2a12@v1 哈希尾决策', '状态：implemented', '变更：c2', '',
  ].join('\n'))
  writeFileSync(join(kr, 'fr', 'core.md'), [
    '# FR 索引 — core', '',
    '## FR-core-001 数字尾需求', '变更：c1', '状态：active', '',
    '## FR-core-3f9c2a12 哈希尾需求', '变更：c2', '状态：active', '',
  ].join('\n'))
  writeFileSync(join(kr, 'fr', 'auto-core.md'), '# FR 索引 — auto-core\n\n## FR-auto-core-001 伪域需求\n变更：c1\n状态：active\n')
  writeFileSync(join(kr, 'INDEX.md'), [
    '# Knowledge Index', '',
    '## Decisions',
    '<!-- 既有注释保留 -->',
    '- ghost → [decisions/ghost.md](decisions/ghost.md)', '',
    '## FR 需求索引', '',
  ].join('\n'))
  const r1 = await capture(['index', 'rebuild'], specBase, { specDir: specBase, json: true })
  assert.equal(r1.json.ok, true, r1.text)
  assert.deepEqual(r1.json.domains, { decisions: ['core'], fr: ['auto-core', 'core'] })
  assert.equal(r1.json.sectionCount, 5, '双形态切段计数：decisions 2 + fr 2 + auto-core 1')
  assert.equal(r1.json.changed, true)
  const idx1 = readFileSync(join(kr, 'INDEX.md'), 'utf8')
  assert.ok(idx1.includes('- core → [decisions/core.md](decisions/core.md)'), 'Decisions 路由行补上')
  assert.ok(idx1.includes('- core → [fr/core.md](fr/core.md)'), 'FR 路由行补上')
  assert.ok(idx1.includes('- auto-core|core → [fr/auto-core.md](fr/auto-core.md)'), 'auto- 伪域附裸段关键词')
  assert.ok(!idx1.includes('ghost'), '失效域路由行被清理')
  assert.ok(idx1.includes('<!-- 既有注释保留 -->'), '段内注释原样保留')
  // 二次运行：零 diff、changed=false
  const r2 = await capture(['index', 'rebuild'], specBase, { specDir: specBase, json: true })
  assert.equal(r2.json.ok, true)
  assert.equal(r2.json.changed, false)
  assert.equal(r2.json.decisionsChanged, false)
  assert.equal(r2.json.frChanged, false)
  assert.equal(readFileSync(join(kr, 'INDEX.md'), 'utf8'), idx1, '真实仓二次运行零 diff')
})

test('index rebuild：非法子命令报错码（不复用已退役 refresh 命令名）', async () => {
  const root = mk('kidx-bad-')
  const specBase = join(root, '.sillyspec')
  mkdirSync(join(specBase, 'knowledge'), { recursive: true })
  const r = await capture(['index', 'other'], specBase, { specDir: specBase, json: true })
  assert.equal(r.json.ok, false)
  assert.equal(r.json.error.code, 'unknown_subcommand')
  assert.deepEqual(r.json.error.available, ['index rebuild'])
})
