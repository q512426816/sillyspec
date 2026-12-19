/**
 * 2026-12-18-master-worktree-delivery-routing task-05：assessApplyRisk 同步分流 + formatExecuteSummary Apply 行 +
 * index.js assess 命令层预检合并（真实 CLI）。覆盖：ordinary 零回归（SAFE / >5000 BLOCKED / 2000~5000 WARNING）/
 * bootstrap_direct 原契约 + 自举 warning / integration_branch ready 静态 WARNING + precheckRequired / alreadyIntegrated SAFE /
 * 轮次三态 BLOCKED 禁 apply/cleanup 无 rescue / defect BLOCKED / worktree 不在场 / 命令层预检冲突升级 BLOCKED、
 * 预检通过 SAFE 仍不自动 apply（isAutoApplyLane 分流，主仓三分面零变化）/ --json 结构化只读 / formatExecuteSummary Apply 三态。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { assessApplyRisk, formatExecuteSummary } from '../src/worktree-apply.js'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const DIGEST = 'a'.repeat(64)
const PROJECT = 'root:assess-test'
const PARENT = '2026-12-10-parent'
const CHILD = '2026-12-10-child'
const ROUND = 'r1-abcdef12'
const BR = `sillyspec/master/${PARENT}`
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12)

function git(cwd, args) { return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).stdout.trim() }
function gitStrict(cwd, args) { const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`); return r.stdout.trim() }
const cleanup = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows */ } }
function cli(cwd, args) {
  const r = spawnSync(process.execPath, [CLI, '--dir', cwd, ...args], { cwd, encoding: 'utf8', timeout: 120000, env: { ...process.env, SILLYSPEC_SESSION_ID: 'assess-routing-test', SILLYSPEC_WATCHER: '0', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' } })
  return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), json: (() => { try { return JSON.parse(r.stdout) } catch { return null } })() }
}
function initRepo(prefix = 'assess-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitStrict(cwd, ['init', '-q', '-b', 'main']); gitStrict(cwd, ['config', 'user.email', 'u@t.local']); gitStrict(cwd, ['config', 'user.name', 'u']); gitStrict(cwd, ['config', 'commit.gpgsign', 'false']); gitStrict(cwd, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n'); writeFileSync(join(cwd, 'README.md'), 'init\n'); writeFileSync(join(cwd, 'app.js'), "'use strict'\nmodule.exports.add = (a, b) => a + b\n")
  gitStrict(cwd, ['add', '.']); gitStrict(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec'); mkdirSync(specBase, { recursive: true }); writeFileSync(join(specBase, 'local.yaml'), 'project: assess-test\n')
  return { cwd, specBase }
}
function writeParentLedger(repo, { bootstrapDirect = [], integrated = [], branch = true } = {}) {
  const dir = join(repo.specBase, 'changes', PARENT); mkdirSync(join(dir, 'approvals'), { recursive: true })
  writeFileSync(join(dir, 'master.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, revision: 1, maxSeenRevision: 1, active: { project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, approvalRef: 'approvals/r1.json', items: [], children: [{ id: 'C1', dir: CHILD, required: true, responsibility: 'r', acceptanceRefs: [] }], dependencies: [], contracts: [] }, pending: null, intent: null, history: [] }, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
  writeFileSync(join(dir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect, childRepos: { C1: ['main'] } }, null, 2))
  if (branch) {
    gitStrict(repo.cwd, ['branch', BR, 'main'])
    gitStrict(repo.cwd, ['config', `branch.${BR}.sillyspec-master-parent`, PARENT])   // applyToTargetBranch 归属互证前置
    const tip = git(repo.cwd, ['rev-parse', BR])
    writeFileSync(join(dir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: PARENT, branches: [{ repo: 'main', name: BR, base: tip, tip, integrated }], lastJoint: null }, null, 2))
  }
  return dir
}
function writeOwnership(repo, { roundState = 'delivered', raw = null } = {}) {
  const d = join(repo.specBase, 'changes', CHILD); mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'master-ownership.json'), raw !== null ? raw : JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: 'C1', publishedRevision: 1, roundSeq: 1, deliveryRoundId: ROUND, roundState, deliveredAt: '2026-12-16T00:00:00.000Z', invalidatedAt: null }, null, 2))
  return d
}
function makeWorktree(repo, name = CHILD, baseRef = BR, { lines = 1, edit = null } = {}) {
  const wt = join(repo.specBase, '.runtime', 'worktrees', name); mkdirSync(join(repo.specBase, '.runtime', 'worktrees'), { recursive: true })
  const base = git(repo.cwd, ['rev-parse', baseRef])
  gitStrict(repo.cwd, ['worktree', 'add', '-q', '-b', `sillyspec/${name}`, wt, base])
  writeFileSync(join(wt, 'meta.json'), JSON.stringify({ changeName: name, branch: `sillyspec/${name}`, worktreePath: wt, baseBranch: baseRef, baseHash: base, actualBaseHash: base, baselineCommit: null, baselineHash: null, baselineFiles: [], mode: 'worktree', createdAt: new Date().toISOString() }))
  writeFileSync(join(wt, 'deliver.txt'), Array.from({ length: lines }, (_, i) => `line${i + 1}`).join('\n') + '\n')
  gitStrict(wt, ['add', '--', 'deliver.txt'])   // 只提交交付文件，meta.json 不进交付面（与 master-branch-e2e 同款）
  if (edit) edit(wt)
  gitStrict(wt, ['commit', '-qm', `deliver by ${name}`])
  return wt
}
function snapshotMain(cwd) { return { head: git(cwd, ['rev-parse', 'HEAD']), porcelain: git(cwd, ['status', '--porcelain']), deliver: existsSync(join(cwd, 'deliver.txt')) } }

// ── assessApplyRisk 同步分流 ─────────────────────────────────────────

test('ordinary 零回归：小规模 SAFE（stats 原 shortstat 口径）/ >5000 BLOCKED 含硬上限 / 2000~5000 WARNING；附加 scale 与 deliveryTarget(lane=ordinary)', () => {
  let repo = initRepo(); makeWorktree(repo, '2026-12-10-plain', 'main'); try {
    const r = assessApplyRisk('2026-12-10-plain', { cwd: repo.cwd })
    assert.equal(r.decision, 'SAFE', r.reasons.join('; ')); assert.equal(r.changedFiles.length, 1); assert.equal(r.stats.additions, 1)
    assert.equal(r.deliveryTarget.lane, 'ordinary'); assert.ok(r.scale && r.scale.files === 1); assert.equal(r.rescueCommands, null)
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); makeWorktree(repo, '2026-12-10-big', 'main', { lines: 5001 }); try {
    const r = assessApplyRisk('2026-12-10-big', { cwd: repo.cwd })
    assert.equal(r.decision, 'BLOCKED'); assert.ok(r.reasons.some((x) => x.includes('超过 5000 硬上限'))); assert.equal(r.deliveryTarget.lane, 'ordinary')
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); makeWorktree(repo, '2026-12-10-mid', 'main', { lines: 2500 }); try {
    const r = assessApplyRisk('2026-12-10-mid', { cwd: repo.cwd })
    assert.equal(r.decision, 'WARNING'); assert.ok(r.warnings.some((x) => x.includes('2000~5000')))
  } finally { cleanup(repo.cwd) }
})

test('bootstrap_direct：原契约 SAFE + warning 注明自举；>5000 仍 BLOCKED（保护不豁免）', () => {
  let repo = initRepo(); writeParentLedger(repo, { bootstrapDirect: ['C1'] }); writeOwnership(repo); makeWorktree(repo); try {
    const r = assessApplyRisk(CHILD, { cwd: repo.cwd })
    assert.equal(r.decision, 'SAFE', r.reasons.join('; ')); assert.equal(r.deliveryTarget.lane, 'bootstrap_direct'); assert.ok(r.warnings.some((w) => w.includes('自举')))
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); writeParentLedger(repo, { bootstrapDirect: ['C1'] }); writeOwnership(repo); makeWorktree(repo, CHILD, BR, { lines: 5001 }); try {
    assert.equal(assessApplyRisk(CHILD, { cwd: repo.cwd }).decision, 'BLOCKED')
  } finally { cleanup(repo.cwd) }
})

test('integration_branch ready：静态 WARNING + precheckRequired + precheckCommand（只读 argv）；>5000 行仅 WARNING 不 BLOCKED', () => {
  let repo = initRepo(); writeParentLedger(repo); writeOwnership(repo); makeWorktree(repo); try {
    const r = assessApplyRisk(CHILD, { cwd: repo.cwd })
    assert.equal(r.decision, 'WARNING'); assert.equal(r.changedFiles.length, 0); assert.equal(r.rescueCommands, null)
    assert.equal(r.deliveryTarget.lane, 'integration_branch'); assert.equal(r.deliveryTarget.precheckRequired, true)
    assert.ok(r.deliveryTarget.precheckCommand.includes('--check-only')); assert.ok(r.deliveryTarget.formalCommand && !r.deliveryTarget.formalCommand.includes('--check-only'))
    assert.ok(r.reasons.length === 0)
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); writeParentLedger(repo); writeOwnership(repo); makeWorktree(repo, CHILD, BR, { lines: 6000 }); try {
    const r = assessApplyRisk(CHILD, { cwd: repo.cwd })
    assert.equal(r.decision, 'WARNING', '受管子包不因行数 BLOCKED'); assert.ok(r.warnings.some((w) => w.includes('变更规模') && w.includes('行'))); assert.equal(r.reasons.length, 0)
    assert.ok(r.scale && r.scale.unclassified.files === 1, '零分类依据归 unclassified')
  } finally { cleanup(repo.cwd) }
})

test('alreadyIntegrated → SAFE 无需 apply；pending/invalidated/cancelled → BLOCKED 禁 apply 与 cleanup 且无 rescue；defect → BLOCKED 含码', () => {
  let repo = initRepo(); writeParentLedger(repo, { integrated: [{ childId: 'C1', deliveryRoundId: ROUND, repo: 'main', commit: 'deadbeef', at: '2026-12-16T00:00:00Z' }] }); writeOwnership(repo); makeWorktree(repo); try {
    const r = assessApplyRisk(CHILD, { cwd: repo.cwd })
    assert.equal(r.decision, 'SAFE'); assert.equal(r.deliveryTarget.alreadyIntegrated, true); assert.equal(r.deliveryTarget.precheckRequired, false); assert.ok(r.reasons[0].includes('无需 apply'))
  } finally { cleanup(repo.cwd) }
  for (const st of ['pending', 'invalidated', 'cancelled']) {
    repo = initRepo(); writeParentLedger(repo); writeOwnership(repo, { roundState: st }); makeWorktree(repo); try {
      const r = assessApplyRisk(CHILD, { cwd: repo.cwd })
      assert.equal(r.decision, 'BLOCKED', st); assert.equal(r.deliveryTarget.precheckRequired, false, st); assert.equal(r.rescueCommands, null, st)
      assert.ok(r.reasons.some((x) => x.includes(`roundState=${st}`)), st); assert.ok(r.reasons.some((x) => x.includes('禁止 apply 与 cleanup')), st)
    } finally { cleanup(repo.cwd) }
  }
  repo = initRepo(); writeParentLedger(repo); writeOwnership(repo, { raw: '{broken' }); makeWorktree(repo); try {
    const r = assessApplyRisk(CHILD, { cwd: repo.cwd })
    assert.equal(r.decision, 'BLOCKED'); assert.ok(r.reasons[0].startsWith('managed_relation_defect')); assert.ok(r.reasons[0].includes('child_ownership_corrupted'))
  } finally { cleanup(repo.cwd) }
})

test('worktree 不在场的 delivered 受管子包：BLOCKED not-ready 文案（不崩）', () => {
  const repo = initRepo(); writeParentLedger(repo); writeOwnership(repo)
  try {
    const r = assessApplyRisk(CHILD, { cwd: repo.cwd })
    assert.equal(r.decision, 'BLOCKED'); assert.ok(r.reasons[0].includes('worktree 不在场')); assert.equal(r.rescueCommands, null)
  } finally { cleanup(repo.cwd) }
})

test('formatExecuteSummary Apply 行三态：ordinary 原样 pending / 已集成 integrated / 待集成 pending target-branch', () => {
  let repo = initRepo(); makeWorktree(repo, '2026-12-10-plain', 'main'); try {
    const s = formatExecuteSummary({ changeName: '2026-12-10-plain', stepsCompleted: 1, stepsTotal: 1, agentSummary: '', cwd: repo.cwd })
    assert.match(s, /Apply:\s+pending/)
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); writeParentLedger(repo, { integrated: [{ childId: 'C1', deliveryRoundId: ROUND, repo: 'main', commit: 'deadbeef', at: '2026-12-16T00:00:00Z' }] }); writeOwnership(repo); makeWorktree(repo); try {
    assert.match(formatExecuteSummary({ changeName: CHILD, stepsCompleted: 1, stepsTotal: 1, agentSummary: '', cwd: repo.cwd }), new RegExp(`Apply:\\s+integrated \\(${BR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`))
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); writeParentLedger(repo); writeOwnership(repo); makeWorktree(repo); try {
    assert.match(formatExecuteSummary({ changeName: CHILD, stepsCompleted: 1, stepsTotal: 1, agentSummary: '', cwd: repo.cwd }), /Apply:\s+pending target-branch/)
  } finally { cleanup(repo.cwd) }
})

// ── 命令层（真实 CLI）────────────────────────────────────────────────

test('CLI：受管 ready 子包预检通过 → 不自动 apply（isAutoApplyLane 分流，decision SAFE 或 WARNING 均不写入），主仓三分面零变化、worktree 保留，输出预检与正式命令', () => {
  const repo = initRepo(); writeParentLedger(repo); writeOwnership(repo); const wt = makeWorktree(repo)
  try {
    const before = snapshotMain(repo.cwd)
    const r = cli(repo.cwd, ['worktree', 'assess', CHILD])
    assert.equal(r.status, 0, r.out); assert.match(r.out, /Precheck:\s+✅ 通过（只读，未写入）/, r.out); assert.match(r.out, /target-branch precheck（只读，不写入）/)
    assert.match(r.out, /--check-only --json/); assert.match(r.out, /正式交付/); assert.ok(!r.out.includes('auto-applying'))
    assert.deepEqual(snapshotMain(repo.cwd), before, '预检（含 3way 探针）主仓三分面零变化'); assert.ok(existsSync(wt))
  } finally { cleanup(repo.cwd) }
})

test('CLI：受管 ready 子包预检冲突 → decision BLOCKED + 冲突清单，不自动 apply', () => {
  const repo = initRepo(); writeParentLedger(repo); writeOwnership(repo); makeWorktree(repo, CHILD, BR, { lines: 3 })
  try {
    // 兄弟子包先集成：在集成分支上改同一文件 deliver.txt（制造冲突）
    const wtSib = join(repo.specBase, '.runtime', 'worktrees', 'sib'); gitStrict(repo.cwd, ['worktree', 'add', '-q', wtSib, BR])
    writeFileSync(join(wtSib, 'deliver.txt'), 'sibling lines\nthat conflict\nwith child\n'); gitStrict(wtSib, ['add', '.']); gitStrict(wtSib, ['commit', '-qm', 'sib integrate'])
    const before = snapshotMain(repo.cwd)
    const r = cli(repo.cwd, ['worktree', 'assess', CHILD, '--json'])
    assert.equal(r.status, 1, r.out); assert.equal(r.json.decision, 'BLOCKED'); assert.equal(r.json.deliveryTarget.precheck.ok, false)
    assert.ok(r.json.deliveryTarget.precheck.conflicts.includes('deliver.txt'), JSON.stringify(r.json.deliveryTarget.precheck))
    assert.equal(r.json.autoApplied, false); assert.deepEqual(snapshotMain(repo.cwd), before)
  } finally { cleanup(repo.cwd) }
})

test('CLI：assess --json 对普通变更只读结构化（不自动 apply）；非 --json 普通变更 SAFE 仍自动 apply（零回归）', () => {
  let repo = initRepo(); makeWorktree(repo, '2026-12-10-plain', 'main'); try {
    const r = cli(repo.cwd, ['worktree', 'assess', '2026-12-10-plain', '--json'])
    assert.equal(r.status, 0, r.out); assert.equal(r.json.decision, 'SAFE'); assert.equal(r.json.autoApplied, false); assert.equal(r.json.deliveryTarget.lane, 'ordinary')
    assert.ok(!existsSync(join(repo.cwd, 'deliver.txt')), '--json 只读不落盘')
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); makeWorktree(repo, '2026-12-10-plain', 'main'); try {
    const r = cli(repo.cwd, ['worktree', 'assess', '2026-12-10-plain'])
    assert.equal(r.status, 0, r.out); assert.match(r.out, /auto-applying/); assert.ok(existsSync(join(repo.cwd, 'deliver.txt')), '普通变更非 --json 仍自动 apply')
  } finally { cleanup(repo.cwd) }
})

test('CLI：受管 invalidated 子包 assess BLOCKED（含 roundState 与禁止 cleanup 文案，不含 rescue 与 cleanup 建议）；apply --json 回执透传 deliveryTarget 与 hint', () => {
  const repo = initRepo(); writeParentLedger(repo); writeOwnership(repo, { roundState: 'invalidated' }); const wt = makeWorktree(repo)
  try {
    const r = cli(repo.cwd, ['worktree', 'assess', CHILD])
    assert.equal(r.status, 0, '非 --json 的 BLOCKED 退出码沿用现状 0（' + r.out.slice(0, 80) + '）'); assert.match(r.out, /roundState=invalidated/); assert.match(r.out, /禁止 apply 与 cleanup/)
    assert.ok(!/丢弃变更: sillyspec worktree cleanup/.test(r.out)); assert.ok(!/Rescue commands/.test(r.out)); assert.ok(existsSync(wt))
    const a = cli(repo.cwd, ['worktree', 'apply', CHILD, '--force', '--json'])
    assert.equal(a.status, 1); assert.equal(a.json.error, 'managed_child_requires_target_branch'); assert.equal(a.json.deliveryTarget.roundState, 'invalidated'); assert.deepEqual(a.json.hint, [])
  } finally { cleanup(repo.cwd) }
})
