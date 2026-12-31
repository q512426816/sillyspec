/**
 * flow-dependency-invalidation.test.mjs — FR-03 依赖分量失效与验收适用性
 *
 * 覆盖：
 *   ① planReapprovalInvalidation 单元：无变化 carry_over / 仅声明变更(同路径集) carry_over + review 失效 /
 *      清单范围变化 acceptance 失效 / 契约变化全相关子步失效 / legacy 无分量全量兼容 / agent 证据变化失效；
 *   ② CLI 集成 flow approve：保留未受影响子步（artifacts/contract/risk-recheck）、失效受影响子步
 *      （acceptance/review）、acceptance_history 只追加保留历史（invalidated / carried_over）；
 *   ③ v2 / legacy 不变：v2 无 v3 基线走原逻辑。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const { planReapprovalInvalidation, computeSpecDependencyBasis } = await import(
  pathToFileURL(join(ROOT, 'src', 'flow-validity.js')).href
)
const yaml = (await import('js-yaml')).default

const BASIS = { contractSha: 'c1', inventorySha: 'i1', scopeSha: 's1', riskProfileSha: 'r1', requirementsSha: 'q1', designSha: 'd1' }

test('① 单元：仅声明文本变动（路径集不变）→ 验收 carried_over、仅 review 失效', () => {
  const st = { acceptance: { mode: 'skip', basis: { ...BASIS } } }
  const newBasis = { ...BASIS, designSha: 'd2' }
  const sel = planReapprovalInvalidation({ st, oldBasis: BASIS, newBasis })
  assert.equal(sel.legacyFallback, false)
  assert.equal(sel.contractChanged, false)
  assert.equal(sel.riskChanged, false)
  assert.equal(sel.designChanged, true)
  assert.equal(sel.acceptanceAction, 'carry_over')
  assert.deepEqual(sel.invalidated, ['review'])
  assert.equal(sel.clearReview, true)
  assert.equal(sel.clearRiskState, false)
})

test('①b 单元：声明清单范围变化 → acceptance 失效（scope_changed），review 失效，契约面保留', () => {
  const st = { acceptance: { mode: 'skip', basis: { ...BASIS } } }
  const newBasis = { ...BASIS, scopeSha: 's2', designSha: 'd2' }
  const sel = planReapprovalInvalidation({ st, oldBasis: BASIS, newBasis })
  assert.equal(sel.acceptanceAction, 'invalidate')
  assert.ok(sel.acceptanceReasons.some((r) => r.code === 'scope_changed'))
  assert.ok(sel.invalidated.includes('acceptance'))
  assert.ok(sel.invalidated.includes('review'))
  assert.ok(!sel.invalidated.includes('contract'))
  assert.equal(sel.contractChanged, false)
})

test('①c 单元：契约/行为变化 → artifacts/contract/risk-recheck/review/acceptance 全相关失效', () => {
  const st = { acceptance: { mode: 'skip', basis: { ...BASIS } } }
  const newBasis = { ...BASIS, contractSha: 'c2', designSha: 'd2' }
  const sel = planReapprovalInvalidation({ st, oldBasis: BASIS, newBasis })
  assert.equal(sel.contractChanged, true)
  assert.equal(sel.riskChanged, false, '风险画像分量未变（risk-recheck 因 contractChanged 失效）')
  assert.equal(sel.acceptanceAction, 'invalidate')
  assert.ok(sel.acceptanceReasons.some((r) => r.code === 'behavior_changed'))
  for (const k of ['artifacts', 'contract', 'acceptance', 'risk-recheck', 'review']) {
    assert.ok(sel.invalidated.includes(k), `应失效 ${k}`)
  }
  assert.equal(sel.clearRiskState, true)
})

test('①d 单元：legacy 无旧依赖分量 → 全量失效兼容；agent 证据变化 → 验收失效', () => {
  const st = { acceptance: { mode: 'skip', basis: { ...BASIS } } }
  const legacy = planReapprovalInvalidation({ st, oldBasis: null, newBasis: BASIS })
  assert.equal(legacy.legacyFallback, true)
  assert.equal(legacy.acceptanceAction, 'invalidate')
  assert.equal(legacy.invalidated.length, 5)

  const cwd = mkdtempSync(join(tmpdir(), 'fdi-agent-'))
  try {
    const ev = join(cwd, 'smoke.log')
    writeFileSync(ev, 'v1\n')
    const sha = createHash('sha256').update(readFileSync(ev)).digest('hex')
    const stA = { acceptance: { mode: 'agent', evidence: 'smoke.log', basis: { ...BASIS, evidenceSha256: sha } } }
    const okSel = planReapprovalInvalidation({ st: stA, oldBasis: BASIS, newBasis: BASIS, cwd })
    assert.equal(okSel.acceptanceAction, 'carry_over')
    writeFileSync(ev, 'v2 changed\n')
    const badSel = planReapprovalInvalidation({ st: stA, oldBasis: BASIS, newBasis: BASIS, cwd })
    assert.equal(badSel.acceptanceAction, 'invalidate')
    assert.ok(badSel.acceptanceReasons.some((r) => r.code === 'agent_evidence_changed'))
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

// ── CLI 集成夹具：flow start(v3) → 填面 → approve --user-confirmed ──
function setupV3Repo(change, designExtraList = '| 修改 | src/work.js | 交付 |') {
  const cwd = mkdtempSync(join(tmpdir(), 'fdi-cli-'))
  const run = (args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
  run(['init', '-q', '-b', 'main']); run(['config', 'user.email', 't@t']); run(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, '.sillyspec', '.gitignore'), '*\n')
  writeFileSync(join(cwd, 'exit0.js'), 'process.exit(0)\n')
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  run(['add', '.']); run(['commit', '-q', '-m', 'base'])
  const env = { ...process.env, SILLYSPEC_WATCHER: '0' }
  const cli = (args) => spawnSync(process.execPath, [CLI, '--dir', cwd, ...args], { cwd, encoding: 'utf8', timeout: 180_000, env })
  const s1 = cli(['flow', 'start', '--change', change, '--input', '依赖失效夹具变更面说明\n\n成功标准：\n- 夹具行为'])
  assert.equal(s1.status, 0, `start 失败：${s1.stdout}\n${s1.stderr}`)
  const dir = join(cwd, '.sillyspec', 'changes', change)
  const design = [
    '# 设计记录（Design Record）', '',
    '## 做法概述', '本变更怎么解决问题？改哪里、为什么选这个方案（一两段）。', '测试夹具做法说明。', '',
    '## 风险自判', '', '全部不相关：夹具测试（不改代码）', '',
    '## 文件变更清单', '', '| 操作 | 文件路径 | 说明 |', '|---|---|---|', designExtraList, '',
  ].join('\n')
  writeFileSync(join(dir, 'design.md'), design)
  const req = readFileSync(join(dir, 'requirements.md'), 'utf8')
    .replace(/^- 行为规定：.*$/gm, '- 行为规定：必须按夹具执行')
    .replace(/^FR-(\d+): （待填.*$/gm, (m) => `${m.split(':')[0]}: 不适用：夹具无独立测试面`)
  writeFileSync(join(dir, 'requirements.md'), req)
  const a = cli(['flow', 'approve', '--change', change, '--user-confirmed'])
  assert.equal(a.status, 0, `approve 失败：${a.stdout}\n${a.stderr}`)
  const statePath = join(dir, 'flow-state.yaml')
  const readState = () => yaml.load(readFileSync(statePath, 'utf8'))
  const writeState = (obj) => writeFileSync(statePath, yaml.dump(obj, { lineWidth: 120 }))
  return { cwd, dir, cli, statePath, readState, writeState, run }
}

function seedRecordedState(statePath) {
  const st = yaml.load(readFileSync(statePath, 'utf8'))
  const basis = computeSpecDependencyBasis({ changeDir: join(statePath, '..'), st })
  st.acceptance = {
    mode: 'skip', at: '2026-12-30T00:00:00.000Z', by: 't',
    basis: {
      contractSha: basis.contractSha, inventorySha: basis.inventorySha, scopeSha: basis.scopeSha,
      riskProfileSha: basis.riskProfileSha, requirementsSha: basis.requirementsSha,
    },
  }
  st.acceptance_history = []
  st.substeps = { artifacts: 'done', contract: 'done', acceptance: 'done', 'risk-recheck': 'done', review: 'done', ledger: 'done', patch: 'done' }
  st.review_binding = { review_kind: 'real', dispatch_id: 'disp-1', review_sha256: 'abc', review_verdict: 'PASS' }
  st.review_dispatch = { id: 'disp-1', design_sha256: st.spec_baseline.design_sha256, patch_fingerprint: 'pf', head: 'h', issued_at: '2026-12-30T00:00:00.000Z' }
  writeFileSync(statePath, yaml.dump(st, { lineWidth: 120 }))
  return st
}

test('② CLI 集成：声明追加新路径重批 → acceptance 入历史失效、review 失效、artifacts/contract/risk-recheck 保留', () => {
  const change = '2026-12-30-fdi-1'
  const { cwd, cli, readState, dir } = setupV3Repo(change)
  try {
    seedRecordedState(join(dir, 'flow-state.yaml'))
    assert.ok(readState().spec_baseline.dependency_basis, 'approve 应落 dependency_basis')
    // 编辑声明清单追加新路径（改删声明保护仍生效 → 需要重批）
    const dp = join(dir, 'design.md')
    writeFileSync(dp, readFileSync(dp, 'utf8').replace('| 修改 | src/work.js | 交付 |', '| 修改 | src/work.js | 交付 |\n| 新增 | src/new.js | 补充 |'))
    const ap = cli(['flow', 'approve', '--change', change, '--user-confirmed'])
    assert.equal(ap.status, 0, `重批失败：${ap.stdout}\n${ap.stderr}`)
    const st = readState()
    assert.equal(st.spec_approved, true)
    assert.deepEqual(st.spec_baseline.declared_paths, ['src/work.js', 'src/new.js'])
    assert.ok(st.spec_baseline.dependency_basis && st.spec_baseline.dependency_basis.scopeSha)
    // 选择性失效：未受影响子步保留
    assert.equal(st.substeps.artifacts, 'done', 'artifacts 保留')
    assert.equal(st.substeps.contract, 'done', 'contract 保留')
    assert.equal(st.substeps['risk-recheck'], 'done', 'risk-recheck 保留')
    // 受影响：acceptance / review
    assert.equal(st.acceptance, null, '验收不适用的当前记录清除')
    assert.equal(st.substeps.acceptance, null)
    assert.equal(st.substeps.review, null)
    assert.equal(st.review_binding, null)
    assert.equal(st.review_dispatch, null)
    // 历史只追加保留
    assert.equal(Array.isArray(st.acceptance_history) && st.acceptance_history.length, 1)
    assert.equal(st.acceptance_history[0].status, 'invalidated')
    assert.equal(st.acceptance_history[0].mode, 'skip')
    assert.ok(st.acceptance_history[0].reasons.some((r) => r.code === 'scope_changed'))
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('②b CLI 集成：仅改声明说明文本（路径集不变）→ 验收 carried_over 保留，仅 review 失效', () => {
  const change = '2026-12-30-fdi-2'
  const { cwd, cli, readState, dir } = setupV3Repo(change)
  try {
    seedRecordedState(join(dir, 'flow-state.yaml'))
    const dp = join(dir, 'design.md')
    writeFileSync(dp, readFileSync(dp, 'utf8').replace('| 修改 | src/work.js | 交付 |', '| 修改 | src/work.js | 交付（说明文本改动，路径集不变） |'))
    const ap = cli(['flow', 'approve', '--change', change, '--user-confirmed'])
    assert.equal(ap.status, 0, `重批失败：${ap.stdout}\n${ap.stderr}`)
    const st = readState()
    assert.ok(st.acceptance && st.acceptance.mode === 'skip', '验收选择保留（当前仍适用）')
    assert.equal(st.substeps.acceptance, 'done', 'acceptance 子步保留')
    assert.equal(st.substeps.artifacts, 'done')
    assert.equal(st.substeps.contract, 'done')
    assert.equal(st.substeps.review, null, '设计文本变化 → review 失效')
    assert.equal(st.acceptance_history.length, 1)
    assert.equal(st.acceptance_history[0].status, 'carried_over')
    assert.ok(/允许保留/.test(ap.stdout) || /仍适用/.test(ap.stdout), '输出说明验收保留')
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('③ v2 协议不变：v2 变更 approve 不写 v3 基线依赖分量（行为兼容）', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'fdi-v2-'))
  try {
    const run = (args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
    run(['init', '-q', '-b', 'main']); run(['config', 'user.email', 't@t']); run(['config', 'user.name', 't'])
    mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\nflow:\n  mode: thin\n')
    writeFileSync(join(cwd, '.sillyspec', '.gitignore'), '*\n')
    writeFileSync(join(cwd, 'base.txt'), 'base\n')
    run(['add', '.']); run(['commit', '-q', '-m', 'base'])
    const env = { ...process.env, SILLYSPEC_WATCHER: '0' }
    const cli = (args) => spawnSync(process.execPath, [CLI, '--dir', cwd, ...args], { cwd, encoding: 'utf8', timeout: 180_000, env })
    const change = '2026-12-30-fdi-v2'
    const s1 = cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--autopilot', '--no-review', '--input', 'v2 兼容夹具变更面说明\n\n成功标准：\n- v2 夹具行为'])
    assert.equal(s1.status, 0, `start 失败：${s1.stdout}\n${s1.stderr}`)
    const dir = join(cwd, '.sillyspec', 'changes', change)
    writeFileSync(join(dir, 'design.md'), readFileSync(join(dir, 'design.md'), 'utf8')
      .replace(/^(本变更怎么解决问题|动哪些函数|逐行列出|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/gm, '$&\n不适用：夹具')
      + '\n## 文件变更清单\n\n| 操作 | 路径 | 说明 |\n|---|---|---|\n| 修改 | src/work.js | 交付 |\n')
    writeFileSync(join(dir, 'requirements.md'), readFileSync(join(dir, 'requirements.md'), 'utf8')
      .replace(/^- （待撰写.*$/gm, '- 系统 MUST 达成该条标准行为（夹具）')
      .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：v2 夹具'))
    const ap = cli(['flow', 'approve', '--change', change])
    assert.equal(ap.status, 0, `v2 approve 失败：${ap.stdout}\n${ap.stderr}`)
    const st = yaml.load(readFileSync(join(dir, 'flow-state.yaml'), 'utf8'))
    assert.equal(st.spec_approved, true)
    assert.equal(st.spec_baseline, undefined, 'v2 不写 v3 spec_baseline')
    assert.equal(st.doc_protocol, 'v2')
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})
