/**
 * 2026-12-18-master-worktree-delivery-routing task-01：交付路径判定单源 resolveDeliveryRouting 单测。
 * 真实 git 仓（临时目录）+ 手写父账本三文件 + master-ownership.json + 物理集成分支。
 * 覆盖：四态 / defect 边界矩阵逐码 / parent_active→ordinary 与 mixed_role→defect（D-001@v2）/
 * alreadyIntegrated 口径 / 多仓 childRepos / nextCommand 只读预检形态 / isAutoApplyLane / 环检测。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { resolveDeliveryRouting, isAutoApplyLane, deliveryTargetView, DELIVERY_LANE } from '../src/worktree-delivery-routing.js'

const DIGEST = 'a'.repeat(64)
const PROJECT = 'root:routing-test'
const PARENT = '2026-12-10-parent'
const CHILD_DIR = '2026-12-10-child'
const CHILD_ID = 'C1'
const ROUND = 'r1-abcdef12'
const BR = `sillyspec/master/${PARENT}`

function gitStrict(cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r.stdout.trim()
}
const cleanup = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows 占用 */ } }

function initRepo(prefix = 'routing-unit-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitStrict(cwd, ['init', '-q', '-b', 'main']); gitStrict(cwd, ['config', 'user.email', 'u@t.local']); gitStrict(cwd, ['config', 'user.name', 'u']); gitStrict(cwd, ['config', 'commit.gpgsign', 'false']); gitStrict(cwd, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n'); writeFileSync(join(cwd, 'app.js'), "'use strict'\nmodule.exports.add = (a, b) => a + b\n")
  gitStrict(cwd, ['add', '.']); gitStrict(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec'); mkdirSync(specBase, { recursive: true }); writeFileSync(join(specBase, 'local.yaml'), 'project: routing-test\n')
  return { cwd, specBase }
}

function parentDir(repo) { return join(repo.specBase, 'changes', PARENT) }

function writeParent(repo, { children = [{ id: CHILD_ID, dir: CHILD_DIR }], masterOverride = null } = {}) {
  const dir = parentDir(repo); mkdirSync(join(dir, 'approvals'), { recursive: true })
  const master = { schemaVersion: 1, project: PROJECT, parentId: PARENT, revision: 1, maxSeenRevision: 1, active: { project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, approvalRef: 'approvals/r1.json', items: [], children, dependencies: [], contracts: [] }, pending: null, intent: null, history: [], ...(masterOverride || {}) }
  writeFileSync(join(dir, 'master.json'), JSON.stringify(master, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
  writeFileSync(join(dir, 'evidence.md'), 'evidence\n')
  return dir
}

function writeRepos(repo, { bootstrapDirect = [], childRepos = { [CHILD_ID]: ['main'] }, raw = null } = {}) {
  writeFileSync(join(parentDir(repo), 'master-repos.json'), raw !== null ? raw : JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect, childRepos }, null, 2))
}

function writeOwnership(repo, { roundState = 'delivered', roundSeq = 1, round = ROUND, childId = CHILD_ID, dir = CHILD_DIR, raw = null, parentId = PARENT } = {}) {
  const d = join(repo.specBase, 'changes', dir); mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'master-ownership.json'), raw !== null ? raw : JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId, childId, publishedRevision: 1, roundSeq, deliveryRoundId: roundState === 'pending' ? null : round, roundState, deliveredAt: roundState === 'delivered' ? '2026-12-16T00:00:00.000Z' : null, invalidatedAt: null }, null, 2))
  return d
}

function createBranch(repo, { name = BR, on = 'main' } = {}) { gitStrict(repo.cwd, ['branch', name, on]) }

function writeBranchLedger(repo, { branches = null, raw = null } = {}) {
  const tip = gitStrict(repo.cwd, ['rev-parse', BR])
  const data = raw !== null ? raw : { schemaVersion: 1, parent: PARENT, branches: branches || [{ repo: 'main', name: BR, base: tip, tip, createdAt: '2026-12-16T00:00:00.000Z', integrated: [] }], lastJoint: null }
  writeFileSync(join(parentDir(repo), 'master-branch.json'), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}

/** 标准 ready 形态夹具：父账本 + delivered ownership + 集成分支记录 + 物理分支。 */
function readyFixture(prefix) {
  const repo = initRepo(prefix)
  writeParent(repo); writeRepos(repo); writeOwnership(repo); createBranch(repo); writeBranchLedger(repo)
  return repo
}

const resolve = (repo, name = CHILD_DIR) => resolveDeliveryRouting({ specBase: repo.specBase, cwd: repo.cwd, changeName: name })

// ── 四态 ─────────────────────────────────────────────────────────────

test('ordinary：无 master-ownership.json 的普通变更判 lane=ordinary、managed=false、targetBranch=null', () => {
  const repo = initRepo(); try {
    mkdirSync(join(repo.specBase, 'changes', '2026-12-10-plain'), { recursive: true })
    const r = resolve(repo, '2026-12-10-plain')
    assert.equal(r.lane, DELIVERY_LANE.ORDINARY); assert.equal(r.managed, false); assert.equal(r.targetBranch, null)
    assert.equal(r.readyForApply, false); assert.equal(r.nextCommand, null); assert.equal(r.defects.length, 0)
    assert.equal(isAutoApplyLane(r), true)
  } finally { cleanup(repo.cwd) }
})

test('integration_branch ready：delivered 子包判 readyForApply，nextCommand 只读预检、formalCommand 独立', () => {
  const repo = readyFixture(); try {
    const r = resolve(repo)
    assert.equal(r.lane, DELIVERY_LANE.INTEGRATION_BRANCH); assert.equal(r.managed, true); assert.equal(r.parentId, PARENT); assert.equal(r.childId, CHILD_ID)
    assert.equal(r.readyForApply, true); assert.equal(r.alreadyIntegrated, false); assert.equal(r.deliveryRoundId, ROUND); assert.equal(r.roundState, 'delivered')
    assert.deepEqual(r.repos, ['main']); assert.equal(r.bootstrapDirect, false)
    assert.equal(r.targetBranch.repo, 'main'); assert.equal(r.targetBranch.name, BR); assert.equal(r.targetBranch.tip, gitStrict(repo.cwd, ['rev-parse', BR]))
    assert.ok(r.nextCommand.argv.indexOf('--check-only') !== -1 && r.nextCommand.argv.at(-2) === '--check-only' && r.nextCommand.argv.at(-1) === '--json', 'nextCommand 以 --check-only --json 结尾')
    assert.ok(r.nextCommand.argv.includes('--target-branch') && r.nextCommand.argv.includes('--repo') && r.nextCommand.argv.includes('--expect-tip') && r.nextCommand.argv.includes('--expect-round'))
    assert.ok(Array.isArray(r.formalCommand) && !r.formalCommand.includes('--check-only') && r.formalCommand.at(-1) === '--json')
    assert.equal(isAutoApplyLane(r), false)
  } finally { cleanup(repo.cwd) }
})

test('bootstrap_direct：bootstrapDirect 子包走普通契约，next 注明自举', () => {
  const repo = initRepo(); try {
    writeParent(repo); writeRepos(repo, { bootstrapDirect: [CHILD_ID] }); writeOwnership(repo)
    const r = resolve(repo)
    assert.equal(r.lane, DELIVERY_LANE.BOOTSTRAP_DIRECT); assert.equal(r.bootstrapDirect, true); assert.equal(r.targetBranch, null)
    assert.match(r.next, /自举/); assert.equal(isAutoApplyLane(r), true)
  } finally { cleanup(repo.cwd) }
})

test('defect：父 master-repos.json 缺失 → master_repos_unavailable，nextCommand/formalCommand 皆 null', () => {
  const repo = initRepo(); try {
    writeParent(repo); writeOwnership(repo)
    const r = resolve(repo)
    assert.equal(r.lane, DELIVERY_LANE.DEFECT); assert.deepEqual(r.defects, ['master_repos_unavailable:missing'])
    assert.equal(r.readyForApply, false); assert.equal(r.nextCommand, null); assert.equal(r.formalCommand, null); assert.equal(isAutoApplyLane(r), false)
    assert.match(r.next, /禁止 apply 与 cleanup/)
  } finally { cleanup(repo.cwd) }
})

// ── D-001@v2 两形态 ──────────────────────────────────────────────────

test('parent_active：MASTER 父包自身（持 master.json、无自身 ownership）判 ordinary 并注明父包身份', () => {
  const repo = initRepo(); try {
    writeParent(repo)
    const r = resolve(repo, PARENT)
    assert.equal(r.lane, DELIVERY_LANE.ORDINARY); assert.equal(r.code, 'parent_active'); assert.match(r.next, /父包自身变更/); assert.equal(isAutoApplyLane(r), true)
  } finally { cleanup(repo.cwd) }
})

test('mixed_role：同目录持 master.json 与 master-ownership.json → defect（洗白形态兜底）', () => {
  const repo = initRepo(); try {
    writeParent(repo)
    // 父包目录同时植入 ownership → mixed_role
    writeOwnership(repo, { dir: PARENT, parentId: '2026-12-10-other', childId: 'X' })
    const r = resolve(repo, PARENT)
    assert.equal(r.lane, DELIVERY_LANE.DEFECT); assert.deepEqual(r.defects, ['mixed_role']); assert.equal(isAutoApplyLane(r), false)
  } finally { cleanup(repo.cwd) }
})

// ── 轮次与集成状态 ───────────────────────────────────────────────────

test('alreadyIntegrated：delivered 且 integrated[] 同轮配对 → alreadyIntegrated=true，两者皆 null，指路 sync-main', () => {
  const repo = initRepo(); try {
    writeParent(repo); writeRepos(repo); writeOwnership(repo); createBranch(repo)
    writeBranchLedger(repo, { branches: [{ repo: 'main', name: BR, tip: gitStrict(repo.cwd, ['rev-parse', BR]), integrated: [{ childId: CHILD_ID, deliveryRoundId: ROUND, repo: 'main', commit: 'deadbeef', at: '2026-12-16T00:00:00Z' }] }] })
    const r = resolve(repo)
    assert.equal(r.lane, DELIVERY_LANE.INTEGRATION_BRANCH); assert.equal(r.alreadyIntegrated, true); assert.equal(r.readyForApply, false)
    assert.equal(r.nextCommand, null); assert.equal(r.formalCommand, null); assert.match(r.next, /已集成到/); assert.match(r.next, /无需 apply/)
  } finally { cleanup(repo.cwd) }
})

test('alreadyIntegrated 口径：兄弟已集成而本包未集成 → false；roundState 非 delivered 时同轮配对亦不算', () => {
  const repo = initRepo(); try {
    writeParent(repo); writeRepos(repo); writeOwnership(repo); createBranch(repo)
    writeBranchLedger(repo, { branches: [{ repo: 'main', name: BR, tip: gitStrict(repo.cwd, ['rev-parse', BR]), integrated: [{ childId: 'SIB', deliveryRoundId: 'r1-sibling1', repo: 'main', commit: 'cafebabe', at: '2026-12-16T00:00:00Z' }] }] })
    assert.equal(resolve(repo).alreadyIntegrated, false)
    // 同轮配对在场但 roundState=invalidated → 不算 alreadyIntegrated（与 hasUnappliedChanges 短路同口径）
    writeOwnership(repo, { roundState: 'invalidated' })
    writeBranchLedger(repo, { branches: [{ repo: 'main', name: BR, tip: gitStrict(repo.cwd, ['rev-parse', BR]), integrated: [{ childId: CHILD_ID, deliveryRoundId: ROUND, repo: 'main', commit: 'deadbeef', at: '2026-12-16T00:00:00Z' }] }] })
    const r2 = resolve(repo)
    assert.equal(r2.alreadyIntegrated, false); assert.equal(r2.readyForApply, false); assert.equal(r2.nextCommand, null); assert.match(r2.next, /invalidated/)
  } finally { cleanup(repo.cwd) }
})

test('轮次 pending / invalidated / cancelled：不 ready、无预检命令、next 指引完成 execute 或终态', () => {
  for (const [state, re] of [['pending', /签发/], ['invalidated', /签发/], ['cancelled', /取消/]]) {
    const repo = initRepo(); try {
      writeParent(repo); writeRepos(repo); writeOwnership(repo, { roundState: state }); createBranch(repo); writeBranchLedger(repo)
      const r = resolve(repo)
      assert.equal(r.lane, DELIVERY_LANE.INTEGRATION_BRANCH, state); assert.equal(r.readyForApply, false, state)
      assert.equal(r.nextCommand, null, state); assert.equal(r.formalCommand, null, state); assert.match(r.next, re, state)
      if (state !== 'cancelled') assert.match(r.next, /禁止 apply 与 cleanup/, state)
    } finally { cleanup(repo.cwd) }
  }
})

// ── defect 边界矩阵逐码 ──────────────────────────────────────────────

test('defect 矩阵：child_repos_unregistered / target_branch_not_in_ledger / repo_ambiguous_for_branch / repo_unavailable / integration_branch_missing / master_branch_corrupted / parent_master_unavailable / child_not_in_active / delivery_round_invalid', () => {
  const cases = []
  // child_repos_unregistered：childRepos 缺本子包
  let repo = initRepo(); writeParent(repo); writeRepos(repo, { childRepos: { OTHER: ['main'] } }); writeOwnership(repo); createBranch(repo); writeBranchLedger(repo); cases.push(['child_repos_unregistered', repo])
  // target_branch_not_in_ledger：账本无记录
  repo = initRepo(); writeParent(repo); writeRepos(repo); writeOwnership(repo); createBranch(repo); writeBranchLedger(repo, { branches: [] }); cases.push(['target_branch_not_in_ledger', repo])
  // repo_ambiguous_for_branch：同仓两条同名记录
  repo = initRepo(); writeParent(repo); writeRepos(repo); writeOwnership(repo); createBranch(repo)
  { const tip = gitStrict(repo.cwd, ['rev-parse', BR]); writeBranchLedger(repo, { branches: [{ repo: 'main', name: BR, tip }, { repo: 'main', name: BR, tip }] }) }
  cases.push(['repo_ambiguous_for_branch', repo])
  // repo_unavailable：childRepos 含未注册仓
  repo = initRepo(); writeParent(repo); writeRepos(repo, { childRepos: { [CHILD_ID]: ['main', 'sub'] } }); writeOwnership(repo); createBranch(repo)
  { const tip = gitStrict(repo.cwd, ['rev-parse', BR]); writeBranchLedger(repo, { branches: [{ repo: 'main', name: BR, tip }, { repo: 'sub', name: BR, tip }] }) }
  cases.push(['repo_unavailable', repo])
  // integration_branch_missing：账本有记录但分支物理不存在（建账本后删分支）
  repo = initRepo(); writeParent(repo); writeRepos(repo); writeOwnership(repo); createBranch(repo); writeBranchLedger(repo); gitStrict(repo.cwd, ['branch', '-D', BR]); cases.push(['integration_branch_missing', repo])
  // master_branch_corrupted：branch.json 非法 JSON
  repo = initRepo(); writeParent(repo); writeRepos(repo); writeOwnership(repo); createBranch(repo); writeBranchLedger(repo, { raw: '{not json' }); cases.push(['master_branch_corrupted', repo])
  // parent_master_unavailable：父 master.json 损坏
  repo = initRepo(); writeParent(repo); writeRepos(repo); writeOwnership(repo); createBranch(repo); writeBranchLedger(repo); writeFileSync(join(parentDir(repo), 'master.json'), '{broken'); cases.push(['parent_master_unavailable', repo])
  // child_not_in_active：active.children 不含本子包
  repo = initRepo(); writeParent(repo, { children: [{ id: 'OTHER', dir: '2026-12-10-other' }] }); writeRepos(repo); writeOwnership(repo); createBranch(repo); writeBranchLedger(repo); cases.push(['child_not_in_active', repo])
  // delivery_round_invalid：delivered 但 roundId 不合正则
  repo = initRepo(); writeParent(repo); writeRepos(repo); writeOwnership(repo, { round: 'bad-round' }); createBranch(repo); writeBranchLedger(repo); cases.push(['delivery_round_invalid', repo])
  try {
    for (const [code, r] of cases) {
      const out = resolve(r)
      assert.equal(out.lane, DELIVERY_LANE.DEFECT, code); assert.equal(out.code, code, code); assert.ok(out.defects.some((d) => String(d).startsWith(code)), `${code}: ${out.defects}`)
      assert.equal(out.readyForApply, false, code); assert.equal(out.nextCommand, null, code); assert.equal(out.formalCommand, null, code); assert.equal(isAutoApplyLane(out), false, code)
    }
  } finally { for (const [, r] of cases) cleanup(r.cwd) }
})

test('defect：ownership 损坏（非法 JSON）与识别抛错（非法变更名）均 fail-closed', () => {
  let repo = initRepo(); try {
    writeParent(repo); writeOwnership(repo, { raw: '{broken' })
    const r = resolve(repo)
    assert.equal(r.lane, DELIVERY_LANE.DEFECT); assert.equal(r.code, 'child_ownership_corrupted')
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); try {
    const r = resolveDeliveryRouting({ specBase: repo.specBase, cwd: repo.cwd, changeName: '../evil' })
    assert.equal(r.lane, DELIVERY_LANE.DEFECT); assert.equal(r.code, 'identification_failed')
  } finally { cleanup(repo.cwd) }
})

// ── 多仓 childRepos ───────────────────────────────────────────────────

test('多仓 childRepos：两仓各一条记录不判 repo_ambiguous；targetBranch 取首仓、next 列出全部仓', () => {
  const repo = initRepo(); const sub = initRepo('routing-sub-')
  try {
    writeFileSync(join(repo.specBase, 'local.yaml'), `project: routing-test\nrepos:\n  sub:\n    path: ${join(sub.cwd).replace(/\\/g, '/')}\n`)
    writeParent(repo); writeRepos(repo, { childRepos: { [CHILD_ID]: ['main', 'sub'] } }); writeOwnership(repo); createBranch(repo)
    gitStrict(sub.cwd, ['branch', BR, 'main'])
    const tipMain = gitStrict(repo.cwd, ['rev-parse', BR]); const tipSub = gitStrict(sub.cwd, ['rev-parse', BR])
    writeBranchLedger(repo, { branches: [{ repo: 'main', name: BR, tip: tipMain }, { repo: 'sub', name: BR, tip: tipSub }] })
    const r = resolve(repo)
    assert.equal(r.lane, DELIVERY_LANE.INTEGRATION_BRANCH, JSON.stringify(r.defects)); assert.equal(r.readyForApply, true)
    assert.equal(r.targetBranch.repo, 'main'); assert.equal(r.targetBranches.length, 2); assert.equal(r.targetBranches[1].repo, 'sub'); assert.equal(r.targetBranches[1].tip, tipSub)
    assert.equal(r.nextCommand.argv[r.nextCommand.argv.indexOf('--repo') + 1], 'main'); assert.match(r.next, /多仓交付/)
  } finally { cleanup(repo.cwd); cleanup(sub.cwd) }
})

// ── 投影与环检测 ─────────────────────────────────────────────────────

test('deliveryTargetView：公共投影含契约字段且不含 next 长文本；isAutoApplyLane 四态', () => {
  const repo = readyFixture(); try {
    const r = resolve(repo); const v = deliveryTargetView(r)
    for (const k of ['lane', 'code', 'parentId', 'childId', 'repos', 'bootstrapDirect', 'targetBranch', 'deliveryRoundId', 'roundState', 'readyForApply', 'alreadyIntegrated', 'defects', 'nextCommand', 'formalCommand']) assert.ok(k in v, k)
    assert.equal('next' in v, false); assert.equal('message' in v, false)
    assert.equal(isAutoApplyLane({ lane: 'ordinary' }), true); assert.equal(isAutoApplyLane({ lane: 'bootstrap_direct' }), true)
    assert.equal(isAutoApplyLane({ lane: 'integration_branch' }), false); assert.equal(isAutoApplyLane({ lane: 'defect' }), false); assert.equal(isAutoApplyLane(null), false)
  } finally { cleanup(repo.cwd) }
})

test('环检测：先加载 worktree-apply.js 后判定模块可解析（无静态模块级环），readMasterReposFile 自 master-branch-ops 导出', async () => {
  const wa = await import('../src/worktree-apply.js')
  assert.equal(typeof wa.applyWorktree, 'function')
  const m = await import('../src/worktree-delivery-routing.js')
  assert.equal(typeof m.resolveDeliveryRouting, 'function')
  const ops = await import('../src/master-branch-ops.js')
  assert.equal(typeof ops.readMasterReposFile, 'function')
  const cli = await import('../src/master-cli.js')
  assert.equal(typeof cli.runMasterCli, 'function')
})
