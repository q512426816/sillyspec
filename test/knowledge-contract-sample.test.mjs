/**
 * test/knowledge-contract-sample.test.mjs — 契约 v1-draft 样本（2026-12-14-sillyspec-c1-c3-knowledge task-08 / FR-07）
 * 字段集断言 + CLI 真实输出固化 + 非归档变更拒绝 + 契约文档状态头断言
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildKnowledgeEntrySample, buildModuleIndexEventSample } from '../src/knowledge-contract-sample.js'
import { splitKnowledgeSections } from '../src/decision-distill.js'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = join(here, '..')
const CLI = join(ROOT, 'bin', 'sillyspec.js')
const roots = []
const mk = (p) => { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const KE_FIELDS = ['uid', 'kind', 'domain', 'version', 'status', 'title', 'summary', 'change', 'origin_id', 'supersedes', 'anchor', 'body_ref']
const MIE_FIELDS = ['project', 'module', 'change', 'date', 'summary', 'target_uid']

function makeSpecRoot() {
  const root = mk('kc-sample-')
  const spec = join(root, '.sillyspec')
  // 已归档变更：原始 decisions.md
  const arch = join(spec, 'changes', 'archive', '2026-12-15-demo-change')
  mkdirSync(arch, { recursive: true })
  writeFileSync(join(arch, 'decisions.md'), '# 决策记录\n\n## D-001@v1 演示决策\n- 状态：accepted\n- 答案：演示理由正文\n')
  // 蒸馏条目
  mkdirSync(join(spec, 'knowledge', 'decisions'), { recursive: true })
  writeFileSync(join(spec, 'knowledge', 'decisions', 'unmapped.md'), [
    '# 决策知识 — unmapped', '',
    '## D-unmapped-537@v1 演示决策', '状态：implemented', '变更：2026-12-15-demo-change', '原编号：D-001@v1',
    '锚点：src/demo.js', '理由：演示理由正文', '',
  ].join('\n'))
  // 模块 changelog 行
  mkdirSync(join(spec, 'docs', 'demo-proj', 'modules'), { recursive: true })
  writeFileSync(join(spec, 'docs', 'demo-proj', 'modules', 'core-engine.changelog.md'), [
    '# core-engine.changelog', '',
    '| 日期 | 变更 | 摘要 |', '|---|---|---|',
    '| 2026-12-15 | 2026-12-15-demo-change | 演示摘要；动机：演示 |',
  ].join('\n') + '\n')
  return { root, spec }
}
const runCli = (specDir, args, cwd) => spawnSync(process.execPath, [CLI, 'knowledge', 'contract-sample', ...args, '--spec-dir', specDir], { cwd, encoding: 'utf8', env: { ...process.env, SILLYSPEC_WATCHER: '0' } })

test('buildKnowledgeEntrySample：字段集与归一（supersedes 空数组 / anchor 未记录→null / body_ref）', () => {
  const sec = splitKnowledgeSections([
    '## D-core-001@v1 标题甲', '状态：implemented', '变更：chg-a', '原编号：D-007@v1', '锚点：未记录', '理由：摘要正文', '',
  ].join('\n')).sections[0]
  const s = buildKnowledgeEntrySample({ section: sec, knowledgeFile: 'knowledge/decisions/core.md' })
  assert.deepEqual(Object.keys(s), KE_FIELDS, '字段集与顺序')
  assert.equal(s.uid, 'D-core-001@v1'); assert.equal(s.kind, 'decision'); assert.equal(s.domain, 'core'); assert.equal(s.version, 1)
  assert.equal(s.status, 'implemented'); assert.equal(s.title, '标题甲'); assert.equal(s.summary, '摘要正文'); assert.equal(s.change, 'chg-a')
  assert.equal(s.origin_id, 'D-007@v1'); assert.deepEqual(s.supersedes, []); assert.equal(s.anchor, null)
  assert.equal(s.body_ref, '.sillyspec/knowledge/decisions/core.md#D-core-001@v1')
  // 归档原始决策 supersedes 兜底
  const sec2 = splitKnowledgeSections('## D-core-002@v1 乙\n状态：implemented\n变更：chg-b\n原编号：D-002@v1\n').sections[0]
  const s2 = buildKnowledgeEntrySample({ section: sec2, rawDecisionsText: '## D-002@v1 乙\n- supersedes: D-001@v1\n', knowledgeFile: 'knowledge/decisions/core.md' })
  assert.deepEqual(s2.supersedes, ['D-001@v1'], '原始决策 supersedes 兜底')
})

test('buildModuleIndexEventSample：表格行与列表行/目标 uid 提取', () => {
  const t = buildModuleIndexEventSample({ project: 'demo', module: 'core', line: '| 2026-12-15 | 2026-12-15-chg | 摘要文本 |' })
  assert.deepEqual(Object.keys(t), MIE_FIELDS)
  assert.deepEqual(t, { project: 'demo', module: 'core', change: '2026-12-15-chg', date: '2026-12-15', summary: '摘要文本', target_uid: null })
  const l = buildModuleIndexEventSample({ project: 'demo', module: 'core', line: '- 2026-12-15-chg2 | 关联 FR-core-123abcde 摘要' })
  assert.equal(l.date, '2026-12-15'); assert.equal(l.target_uid, 'FR-core-123abcde')
})

test('CLI contract-sample：knowledge-entry 真实输出含全部字段；--out 落文件；未归档变更被拒', () => {
  const { root, spec } = makeSpecRoot()
  const r = runCli(spec, ['knowledge-entry', '--change', '2026-12-15-demo-change'], root)
  assert.equal(r.status, 0, `CLI 应成功（stderr=${r.stderr}）`)
  const body = JSON.parse(r.stdout)
  assert.equal(body.ok, true)
  for (const f of KE_FIELDS) assert.ok(f in body, `stdout 含字段 ${f}`)
  assert.equal(body.uid, 'D-unmapped-537@v1')
  assert.equal(body.origin_id, 'D-001@v1')
  assert.equal(body.anchor, 'src/demo.js')
  assert.equal(body.body_ref, '.sillyspec/knowledge/decisions/unmapped.md#D-unmapped-537@v1')
  // --out 固化文件与 stdout 样本一致
  const out = join(root, 'samples', 'ke.json')
  const ro = runCli(spec, ['knowledge-entry', '--change', '2026-12-15-demo-change', '--out', out], root)
  assert.equal(ro.status, 0)
  assert.equal(existsSync(out), true)
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), Object.fromEntries(KE_FIELDS.map((f) => [f, body[f]])))
})

test('CLI contract-sample：module-index-event 真实输出字段；未归档/缺产物报错码', () => {
  const { root, spec } = makeSpecRoot()
  const r = runCli(spec, ['module-index-event', '--change', '2026-12-15-demo-change'], root)
  assert.equal(r.status, 0, r.stderr)
  const body = JSON.parse(r.stdout)
  for (const f of MIE_FIELDS) assert.ok(f in body, `stdout 含字段 ${f}`)
  assert.equal(body.project, 'demo-proj'); assert.equal(body.module, 'core-engine'); assert.equal(body.date, '2026-12-15')
  assert.equal(body.summary, '演示摘要；动机：演示')
  // 未归档变更（MUST NOT 用本变更/未归档名造样本）
  const bad = runCli(spec, ['knowledge-entry', '--change', '2026-12-20-not-archived'], root)
  assert.equal(JSON.parse(bad.stdout).error.code, 'archived_change_missing')
  // 归档存在但缺 changelog 行 → module_index_event_missing
  mkdirSync(join(spec, 'changes', 'archive', '2026-12-16-no-changelog'), { recursive: true })
  const miss = runCli(spec, ['module-index-event', '--change', '2026-12-16-no-changelog'], root)
  assert.equal(JSON.parse(miss.stdout).error.code, 'module_index_event_missing')
})

test('主本契约文档与固化样本：v1-draft 状态头 / 权威仓 / 两章 / 占位节无正文；样本无 v1-locked', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'sillyspec', 'spec-sync-contract-data-format.md'), 'utf8')
  assert.ok(doc.includes('v1-draft') && doc.includes('未锁定'), '状态头 v1-draft/未锁定')
  assert.ok(doc.includes('工具仓') && doc.includes('权威仓'), '权威仓标注')
  assert.ok(doc.includes('知识条目') && doc.includes('模块索引事件'), '两章标题在场')
  assert.ok(/证据\s*\/\s*差异结构/.test(doc) && doc.includes('T1(A1)'), '证据/差异结构占位节归 T1(A1)')
  assert.ok(!/(?:^|\n)\s*status:\s*`?v1-locked/.test(doc), '未宣称已锁定')
  const ke = JSON.parse(readFileSync(join(ROOT, 'docs', 'sillyspec', 'contracts', 'samples', 'v1-draft', 'knowledge-entry.json'), 'utf8'))
  const mie = JSON.parse(readFileSync(join(ROOT, 'docs', 'sillyspec', 'contracts', 'samples', 'v1-draft', 'module-index-event.json'), 'utf8'))
  assert.deepEqual(Object.keys(ke), KE_FIELDS, '固化样本字段集')
  assert.deepEqual(Object.keys(mie), MIE_FIELDS, '固化样本字段集')
  assert.equal(ke.uid, 'D-unmapped-537@v1', '真实来源样本（已归档变更 2026-12-15-autotick-token-right-boundary）')
  assert.equal(ke.change, '2026-12-15-autotick-token-right-boundary')
  assert.equal(mie.change, '2026-12-15-autotick-token-right-boundary')
  assert.ok(!JSON.stringify([ke, mie]).includes('v1-locked'), '样本 MUST NOT 标 v1-locked')
})
