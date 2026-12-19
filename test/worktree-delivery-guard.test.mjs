/**
 * 2026-12-18-master-worktree-delivery-routing task-04：applyWorktree 交付路径守卫单测（真实 git 仓 + 真实 worktree + 手写受管账本）。
 * 覆盖：受管子包普通 apply 全 flag 组合（--force/--merge/--skip-overlap/--stash-dirty/--check-only/autoApply）拒绝且主仓三分面
 * 与 worktree 零变化 / defect 拒绝 / specBase 不可读 defect / alreadyIntegrated 文案 / hint 三态 / bootstrap_direct 放行 /
 * ordinary 零回归 / 守卫在 getMeta 之前（meta 缺失的受管子包仍报 lane 码）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { applyWorktree } from '../src/worktree-apply.js'

const DIGEST = 'a'.repeat(64)
const PROJECT = 'root:guard-test'
const PARENT = '2026-12-10-parent'
const CHILD = '2026-12-10-child'
const ROUND = 'r1-abcdef12'
const BR = `sillyspec/master/${PARENT}`

function git(cwd, args) { return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).stdout.trim() }
function gitStrict(cwd, args) { const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`); return r.stdout.trim() }
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12)
const cleanup = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows 占用 */ } }

function initRepo(prefix = 'guard-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitStrict(cwd, ['init', '-q', '-b', 'main']); gitStrict(cwd, ['config', 'user.email', 'u@t.local']); gitStrict(cwd, ['config', 'user.name', 'u']); gitStrict(cwd, ['config', 'commit.gpgsign', 'false']); gitStrict(cwd, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n'); writeFileSync(join(cwd, 'README.md'), 'init\n'); writeFileSync(join(cwd, 'app.js'), "'use strict'\nmodule.exports.add = (a, b) => a + b\n")
  gitStrict(cwd, ['add', '.']); gitStrict(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec'); mkdirSync(specBase, { recursive: true }); writeFileSync(join(specBase, 'local.yaml'), 'project: guard-test\n')
  return { cwd, specBase }
}
function writeParentLedger(repo, { bootstrapDirect = [], childRepos = { C1: ['main'] }, integrated = [] } = {}) {
  const dir = join(repo.specBase, 'changes', PARENT); mkdirSync(join(dir, 'approvals'), { recursive: true })
  writeFileSync(join(dir, 'master.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, revision: 1, maxSeenRevision: 1, active: { project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, approvalRef: 'approvals/r1.json', items: [], children: [{ id: 'C1', dir: CHILD, required: true, responsibility: 'r', acceptanceRefs: [] }], dependencies: [], contracts: [] }, pending: null, intent: null, history: [] }, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
  writeFileSync(join(dir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect, childRepos }, null, 2))
  gitStrict(repo.cwd, ['branch', BR, 'main'])
  const tip = git(repo.cwd, ['rev-parse', BR])
  writeFileSync(join(dir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: PARENT, branches: [{ repo: 'main', name: BR, base: tip, tip, integrated }], lastJoint: null }, null, 2))
  return dir
}
function writeOwnership(repo, { roundState = 'delivered', round = ROUND, raw = null } = {}) {
  const d = join(repo.specBase, 'changes', CHILD); mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'master-ownership.json'), raw !== null ? raw : JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: 'C1', publishedRevision: 1, roundSeq: 1, deliveryRoundId: round, roundState, deliveredAt: '2026-12-16T00:00:00.000Z', invalidatedAt: null }, null, 2))
  return d
}
/** 真实 worktree（在集成分支 tip 上）+ meta.json + 交付提交（改 deliver.txt 与 app.js）。 */
function makeWorktree(repo, name = CHILD, baseRef = BR) {
  const wt = join(repo.specBase, '.runtime', 'worktrees', name); mkdirSync(join(repo.specBase, '.runtime', 'worktrees'), { recursive: true })
  const base = git(repo.cwd, ['rev-parse', baseRef])
  gitStrict(repo.cwd, ['worktree', 'add', '-q', '-b', `sillyspec/${name}`, wt, base])
  writeFileSync(join(wt, 'meta.json'), JSON.stringify({ changeName: name, branch: `sillyspec/${name}`, worktreePath: wt, baseBranch: baseRef, baseHash: base, actualBaseHash: base, baselineCommit: null, baselineHash: null, baselineFiles: [], mode: 'worktree', createdAt: new Date().toISOString() }))
  writeFileSync(join(wt, 'deliver.txt'), 'delivered by C1\n'); writeFileSync(join(wt, 'app.js'), readFileSync(join(wt, 'app.js'), 'utf8') + '\nmodule.exports.p3 = () => 3\n')
  gitStrict(wt, ['add', '.']); gitStrict(wt, ['commit', '-qm', 'deliver by C1'])
  return wt
}
function snapshotMain(cwd) {
  return { head: git(cwd, ['rev-parse', 'HEAD']), porcelain: git(cwd, ['status', '--porcelain']), appSha: sha(readFileSync(join(cwd, 'app.js'))), deliver: existsSync(join(cwd, 'deliver.txt')) }
}

test('受管子包（delivered）：普通 apply 全 flag 组合与 checkOnly/autoApply 均 ok:false 零写入，worktree 保留，hint 为只读预检 argv', () => {
  const repo = initRepo(); writeParentLedger(repo); writeOwnership(repo); const wt = makeWorktree(repo)
  try {
    const before = snapshotMain(repo.cwd)
    const variants = [{}, { force: true }, { merge: true }, { skipOverlap: true }, { stashDirty: true }, { checkOnly: true }, { autoApply: true }, { force: true, merge: true, skipOverlap: true, stashDirty: true }]
    for (const v of variants) {
      const r = applyWorktree(CHILD, { cwd: repo.cwd, ...v })
      assert.equal(r.ok, false, JSON.stringify(v)); assert.equal(r.error, 'managed_child_requires_target_branch', JSON.stringify(v))
      assert.ok(r.errors[0].startsWith('managed_child_requires_target_branch：'), JSON.stringify(v))
      assert.equal(r.deliveryTarget.lane, 'integration_branch'); assert.equal(r.deliveryTarget.childId, 'C1'); assert.equal(r.deliveryTarget.readyForApply, true)
      assert.ok(Array.isArray(r.hint) && r.hint.includes('--check-only') && r.hint.at(-1) === '--json' && !r.hint.includes('--force'), 'hint 为只读预检 argv')
      assert.equal(r.changedFiles.length, 0); assert.equal(r.rescueCommands, null)
    }
    assert.deepEqual(snapshotMain(repo.cwd), before, '主仓 HEAD/工作区/暂存区三分面零变化')
    assert.ok(existsSync(wt), 'worktree 保留')
  } finally { cleanup(repo.cwd) }
})

test('alreadyIntegrated 受管子包：拒绝并注明「已集成无需 apply」，hint 为空数组', () => {
  const repo = initRepo(); writeParentLedger(repo, { integrated: [{ childId: 'C1', deliveryRoundId: ROUND, repo: 'main', commit: 'deadbeefcafe', at: '2026-12-16T00:00:00Z' }] }); writeOwnership(repo); makeWorktree(repo)
  try {
    const r = applyWorktree(CHILD, { cwd: repo.cwd, force: true })
    assert.equal(r.ok, false); assert.equal(r.error, 'managed_child_requires_target_branch')
    assert.equal(r.deliveryTarget.alreadyIntegrated, true); assert.deepEqual(r.hint, []); assert.match(r.errors[0], /已集成到 .*无需 apply/)
  } finally { cleanup(repo.cwd) }
})

test('轮次 pending / invalidated：守卫拒绝且文案注明禁止 apply 与 cleanup', () => {
  for (const st of ['pending', 'invalidated']) {
    const repo = initRepo(); writeParentLedger(repo); writeOwnership(repo, { roundState: st }); makeWorktree(repo)
    try {
      const r = applyWorktree(CHILD, { cwd: repo.cwd, force: true })
      assert.equal(r.error, 'managed_child_requires_target_branch', st); assert.equal(r.deliveryTarget.roundState, st); assert.equal(r.deliveryTarget.readyForApply, false); assert.deepEqual(r.hint, [])
      assert.match(r.errors[0], /禁止 apply 与 cleanup/, st)
    } finally { cleanup(repo.cwd) }
  }
})

test('defect：ownership 损坏 / 父 repos 缺失 / 父 master.json 不可用 → managed_relation_defect 零写入', () => {
  const cases = []
  let repo = initRepo(); writeParentLedger(repo); writeOwnership(repo, { raw: '{broken' }); makeWorktree(repo); cases.push(['child_ownership_corrupted', repo])
  repo = initRepo(); writeParentLedger(repo); writeOwnership(repo); makeWorktree(repo); rmSync(join(repo.specBase, 'changes', PARENT, 'master-repos.json')); cases.push(['master_repos_unavailable:missing', repo])
  repo = initRepo(); writeParentLedger(repo); writeOwnership(repo); makeWorktree(repo); writeFileSync(join(repo.specBase, 'changes', PARENT, 'master.json'), '{broken'); cases.push(['parent_master_unavailable', repo])
  try {
    for (const [code, r] of cases) {
      const before = snapshotMain(r.cwd)
      for (const v of [{}, { force: true }, { checkOnly: true }]) {
        const out = applyWorktree(CHILD, { cwd: r.cwd, ...v })
        assert.equal(out.error, 'managed_relation_defect', code + JSON.stringify(v)); assert.equal(out.ok, false)
        assert.ok(out.errors[0].includes(code), `${code}: ${out.errors[0]}`); assert.equal(out.deliveryTarget.lane, 'defect'); assert.deepEqual(out.hint, [])
      }
      assert.deepEqual(snapshotMain(r.cwd), before, code)
    }
  } finally { for (const [, r] of cases) cleanup(r.cwd) }
})

test('specBase 边界：平台指针指向不存在目录 → 读不到 ownership 判 ordinary（与现状一致，走原路径 not found）；识别抛错（非法变更名）→ defect fail-closed', () => {
  const repo = initRepo()
  try {
    writeFileSync(join(repo.cwd, '.sillyspec-platform.json'), JSON.stringify({ specRoot: join(repo.cwd, '__nope__') }))
    const r = applyWorktree('2026-12-10-any', { cwd: repo.cwd, force: true })
    assert.equal(r.ok, false); assert.notEqual(r.error, 'managed_relation_defect'); assert.equal(r.deliveryTarget, undefined)
    assert.ok(r.errors[0].includes('worktree not found'), r.errors[0])
    rmSync(join(repo.cwd, '.sillyspec-platform.json'))
    const r2 = applyWorktree('../evil', { cwd: repo.cwd })
    assert.equal(r2.ok, false); assert.equal(r2.error, 'managed_relation_defect'); assert.match(r2.errors[0], /identification_failed/)
  } finally { cleanup(repo.cwd) }
})

test('bootstrap_direct 自举子包：守卫放行，普通 apply 原契约落盘主仓（与普通变更同款）', () => {
  const repo = initRepo(); writeParentLedger(repo, { bootstrapDirect: ['C1'] }); writeOwnership(repo); makeWorktree(repo)
  try {
    const r = applyWorktree(CHILD, { cwd: repo.cwd })
    assert.equal(r.ok, true, r.errors.join('; ')); assert.ok(existsSync(join(repo.cwd, 'deliver.txt')), '自举子包按原契约落盘主仓')
  } finally { cleanup(repo.cwd) }
})

test('ordinary 普通变更：守卫零改动——apply 成功落盘（零回归）', () => {
  const repo = initRepo(); const wt = makeWorktree(repo, '2026-12-10-plain', 'main')
  try {
    const r = applyWorktree('2026-12-10-plain', { cwd: repo.cwd })
    assert.equal(r.ok, true, r.errors.join('; ')); assert.equal(r.error, undefined); assert.equal(r.deliveryTarget, undefined)
    assert.ok(existsSync(join(repo.cwd, 'deliver.txt')))
  } finally { cleanup(repo.cwd) }
})

test('守卫在 getMeta 之前：meta/worktree 已不在场的受管子包仍报 lane 码而非 worktree not found', () => {
  const repo = initRepo(); writeParentLedger(repo); writeOwnership(repo)
  try {
    const r = applyWorktree(CHILD, { cwd: repo.cwd })
    assert.equal(r.error, 'managed_child_requires_target_branch'); assert.ok(!r.errors[0].includes('worktree not found'))
  } finally { cleanup(repo.cwd) }
})
