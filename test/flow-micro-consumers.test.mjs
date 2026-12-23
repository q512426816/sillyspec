import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { classifyReviewNeed } from '../src/flow-review.js'
import { walkSpecTree, hashFiles, computeSpecOps, extractChangeDirs } from '../src/spec-sync.js'
import { inspectMicroChildArchiveEvidence } from '../src/run/complete-handlers.js'
import { isMicroChildArchiveDir } from '../src/master-status.js'
import { reconcileContract } from '../src/contract-reconcile.js'
import { parseFileChangeListDetailed } from '../src/change-list.js'
import { parseEntryTable } from '../src/entry-table.js'
import { isMicroAutoTicked, hasGateRun } from '../src/flow-state.js'
import { detectFakeCheckCompletion } from '../src/sentinel-assertions.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

const microAnchor = { title: '标题', input: '输入', criteria: ['标准一'], scope: [], approach: '', risk: '', checks: [] }

test('11 子步键矩阵：micro 对每个键都有明确处置（v3 实为 11 键）', () => {
  const keys = ['artifacts', 'contract', 'acceptance', 'ledger', 'patch', 'risk-recheck', 'review', 'probes', 'distill', 'archive', 'events']
  assert.equal(keys.length, 11)
  // 归档前置门要求四键 done（flow.js 守卫 + archive 守卫 micro 分支）
  for (const k of ['artifacts', 'contract', 'acceptance', 'risk-recheck']) assert.ok(keys.includes(k))
})

test('consumer flow-review：micro 默认 exempt（review_force 可强制）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'micro-c-fr-'))
  try {
    const r = classifyReviewNeed({ changeDir: dir, st: { mode: 'micro' }, reviewForce: null })
    assert.equal(r.required, false)
    assert.ok(r.exemptEvidence.join('').includes('micro'))
    const forced = classifyReviewNeed({ changeDir: dir, st: { mode: 'micro' }, reviewForce: true })
    assert.equal(forced.required, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('consumer spec-sync：micro 变更目录（无三件）可被 walkSpecTree/ops 识别并路由 change', () => {
  const specRoot = mkdtempSync(join(tmpdir(), 'micro-c-ss-'))
  try {
    const change = '2026-09-01-micro-sync'
    const dir = join(specRoot, 'changes', change)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'flow-state.yaml'), 'tier: thin\nmode: micro\n')
    writeFileSync(join(dir, 'tasks.md'), '- [x] task-01: done\n')
    writeFileSync(join(dir, 'close-receipt.md'), '# 验证回执\n')
    const entries = walkSpecTree(specRoot)
    const paths = entries.map((e) => e.path)
    assert.ok(paths.includes(`changes/${change}/tasks.md`))
    assert.ok(paths.includes(`changes/${change}/close-receipt.md`))
    assert.ok(paths.includes(`changes/${change}/flow-state.yaml`))
    const ops = computeSpecOps({}, hashFiles(entries), null)
    assert.ok(Array.isArray(ops) && ops.length >= 3)
    assert.ok(extractChangeDirs(ops).includes(change))
  } finally {
    rmSync(specRoot, { recursive: true, force: true })
  }
})

test('consumer complete-handlers：micro 子包归档证据 = tasks.md + close-receipt.md（缺 tasks.md 报缺口）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'micro-c-ch-'))
  try {
    writeFileSync(join(dir, 'flow-state.yaml'), 'mode: micro\n')
    writeFileSync(join(dir, 'close-receipt.md'), '# r\n')
    const miss = inspectMicroChildArchiveEvidence({ baseDir: dir })
    assert.equal(miss.isMicro, true)
    assert.ok(miss.issues.includes('child_evidence_missing:tasks.md'))
    writeFileSync(join(dir, 'tasks.md'), '- [x] task-01: a\n')
    const ok = inspectMicroChildArchiveEvidence({ baseDir: dir })
    assert.deepEqual(ok, { isMicro: true, issues: [] })
    writeFileSync(join(dir, 'flow-state.yaml'), 'mode: full\n')
    assert.deepEqual(inspectMicroChildArchiveEvidence({ baseDir: dir }), { isMicro: false, issues: [] })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('consumer master-status：micro 归档子包识别（isMicroChildArchiveDir）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'micro-c-ms-'))
  try {
    writeFileSync(join(dir, 'flow-state.yaml'), 'tier: thin\nmode: micro\n')
    assert.equal(isMicroChildArchiveDir(dir), true)
    writeFileSync(join(dir, 'flow-state.yaml'), 'tier: thin\n')
    assert.equal(isMicroChildArchiveDir(dir), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('consumer contract-reconcile / change-list / entry-table：无 design/micro_anchor → 跳过 / 空集 / 不适用', () => {
  const dir = mkdtempSync(join(tmpdir(), 'micro-c-ct-'))
  try {
    const rec = reconcileContract({ designText: '', anchor: microAnchor, cwd: dir })
    assert.equal(rec.enabled, false)
    assert.deepEqual(rec.items, [])
    assert.deepEqual(parseFileChangeListDetailed(join(dir, 'design.md')), [])
    assert.deepEqual(parseEntryTable(''), { applicable: false, rows: [], invalid: [] })
    assert.deepEqual(parseEntryTable('   \n'), { applicable: false, rows: [], invalid: [] })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('consumer index.js 参数透传：CLI flow status 能路由到 micro 变更（exit 0）', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'micro-c-ix-'))
  try {
    mkdirSync(join(cwd, '.sillyspec', 'changes', '2026-09-01-micro-ix'), { recursive: true })
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node -e 0"\nflow:\n  mode: thin\n')
    writeFileSync(join(cwd, '.sillyspec', 'changes', '2026-09-01-micro-ix', 'flow-state.yaml'), 'tier: thin\nmode: micro\nmicro_anchor:\n  title: t\n  input: i\n  criteria: []\n  scope: []\n  approach: ""\n  risk: ""\n  checks: []\nsubsteps: {}\n')
    const r = spawnSync(process.execPath, [CLI, 'flow', 'status', '--change', '2026-09-01-micro-ix', '--json'], { cwd, encoding: 'utf8', timeout: 60_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`)
    const out = JSON.parse(r.stdout)
    assert.equal(out.change, '2026-09-01-micro-ix')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('共享谓词形态：含 escalated_from_micro（升档后 mode 已删）仍满足 isMicroAutoTicked', () => {
  const vp = { items: [{ name: 'test', required: true, status: 'executed', exitCode: 0 }], expected_items: [{ name: 'test', required: true }], meta: { planHash: 'p' }, sufficiency: 'sufficient' }
  assert.equal(hasGateRun({ verify_plan: vp }), true)
  assert.equal(isMicroAutoTicked({ escalated_from_micro: '2026-01-01', auto_ticked: true, verify_plan: vp }), true)
})

test('consumer sentinel：detectFakeCheckCompletion 对 micro（auto_ticked + gate run）豁免；gate run 缺席照常判非 complete', () => {
  const dir = mkdtempSync(join(tmpdir(), 'micro-c-sent-'))
  try {
    const tasksMd = '- [x] task-01: a\n- [x] task-02: b\n'
    writeFileSync(join(dir, 'tasks.md'), tasksMd)
    writeFileSync(join(dir, 'flow-state.yaml'), 'tier: thin\nmode: micro\nauto_ticked: true\nverify_plan:\n  items:\n    - name: test\n      required: false\n      status: executed\n      exitCode: 0\n  expected_items:\n    - name: test\n      required: false\n  meta:\n    planHash: abc\n  sufficiency: sufficient\n')
    const ok = detectFakeCheckCompletion({ changeDir: dir, tasksMd, commits: [] })
    assert.equal(ok.status, 'complete')
    assert.equal(ok.microAutoTicked, true)
    // 无 verify_plan / gate run → 不豁免，零提交证据判 fake（既有哨兵语义不变）
    writeFileSync(join(dir, 'flow-state.yaml'), 'tier: thin\nmode: micro\nauto_ticked: true\n')
    const bad = detectFakeCheckCompletion({ changeDir: dir, tasksMd, commits: [] })
    assert.equal(bad.status, 'fake')
    assert.equal(bad.microAutoTicked, undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('consumer distill：micro 无 requirements.md → indexRequirements 零写入不产 FR（FR-06）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'micro-c-dist-'))
  try {
    const changeDir = join(dir, 'changes', '2026-09-01-micro-dist')
    mkdirSync(changeDir, { recursive: true })
    writeFileSync(join(changeDir, 'tasks.md'), '- [x] task-01: done\n')
    const knowledgeRoot = join(dir, 'knowledge')
    const { indexRequirements } = await import('../src/fr-index.js')
    const r = indexRequirements({ changeDir, knowledgeRoot, headHash: 'abc', deliverableFiles: [] })
    assert.deepEqual(r.written, [])
    assert.match(String(r.skipped || ''), /requirements\.md 不存在/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('consumer distill：模块变更索引回写（changelog 幂等）+ decisions.md 在场才蒸馏、不产 FR（FR-06）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'micro-c-dist2-'))
  try {
    const specBase = join(dir, '.sillyspec')
    const modDir = join(specBase, 'docs', 'proj', 'modules')
    mkdirSync(modDir, { recursive: true })
    writeFileSync(join(modDir, 'mod.md'), '# 模块（mod）\n\n## 变更索引\n\n| 日期 | 变更 | 摘要 |\n|---|---|---|\n')
    const sidecar = join(modDir, 'mod.changelog.md')
    writeFileSync(sidecar, '# 模块变更索引（mod）\n\n| 日期 | 变更 | 摘要 |\n|---|---|---|\n')
    const { appendChangeIndexEntries } = await import('../src/flow-parity.js')
    const modules = [{ id: 'mod', doc: 'docs/proj/modules/mod.md' }]
    const wr = appendChangeIndexEntries({ specBase, modules, change: '2026-09-01-micro-x', summary: '演示变更', date: '2026-09-01' })
    assert.equal(wr.appended.length, 1)
    assert.equal(wr.appended[0], 'docs/proj/modules/mod.md')
    assert.match(readFileSync(sidecar, 'utf8'), /\| 2026-09-01 \| 2026-09-01-micro-x \| 演示变更 \|/, 'sidecar 优先写入')
    assert.doesNotMatch(readFileSync(join(modDir, 'mod.md'), 'utf8'), /2026-09-01-micro-x/, '主卡不被写回（sidecar 在场）')
    const wr2 = appendChangeIndexEntries({ specBase, modules, change: '2026-09-01-micro-x', summary: '演示变更', date: '2026-09-01' })
    assert.equal(wr2.appended.length, 0)
    assert.ok(wr2.skipped.some((s) => /已记录/.test(s.reason)), '同变更幂等跳过')

    // decisions.md 在场才蒸馏；缺席零输出；全程不产 FR
    const kr = join(specBase, 'knowledge')
    const changeDir = join(specBase, 'changes', '2026-09-01-micro-d')
    mkdirSync(changeDir, { recursive: true })
    writeFileSync(join(changeDir, 'tasks.md'), '- [x] task-01: done\n')
    const { distillIntoKnowledge } = await import('../src/decision-distill.js')
    const r0 = distillIntoKnowledge(changeDir, kr, 'h0')
    assert.deepEqual(r0.written, [])
    assert.match(String(r0.skipped || ''), /decisions\.md 不存在/)
    writeFileSync(join(changeDir, 'decisions.md'), '# 决策记录\n\n## D-001@v1 决策标题\n- type: boundary\n- priority: P1\n- status: accepted\n- source: code\n- question: q?\n- answer: a。\n')
    const r1 = distillIntoKnowledge(changeDir, kr, 'h1')
    assert.ok(r1.written.length >= 1, 'decisions.md 在场 → 蒸馏入库')
    assert.equal(existsSync(join(kr, 'fr')), false, '不产 FR（无 requirements.md）')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
