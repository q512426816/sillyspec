/**
 * T1 / task-02：`master status --json` 单测（FR-01 / FR-05 / D-001@v3 / D-011@v3）。
 * 覆盖：schema 与纯 JSON 输出、lifecycle 六态派生与两门同源、codeAvailable 三路径与反例（证据三要素 + 存活核验）、
 * warnings 透传与 master-repos 降级、--push best-effort、常量导出。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildMasterSnapshot, MASTER_INTEGRATION_PREFIX, integrationBranchName } from '../src/master-cli.js'
import { seedChildBrainstormCompleted } from './_master-test-helpers.mjs'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const DIGEST = 'a'.repeat(64)
const PROJECT = 'root:testproject'
const PARENT = '2026-12-10-parent'

function gitExec(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function initRepo(prefix = 'master-cli-status-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitExec(cwd, ['init', '-q', '-b', 'main'])
  gitExec(cwd, ['config', 'user.email', 't@example.com'])
  gitExec(cwd, ['config', 'user.name', 't'])
  gitExec(cwd, ['config', 'commit.gpgsign', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(cwd, 'README.md'), 'init\n')
  gitExec(cwd, ['add', '.'])
  gitExec(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'project: test-proj\n')
  return { cwd, specBase }
}

function cleanup(repo) {
  try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* Windows 句柄占用时留痕 */ }
}

function commit(cwd, files, message) {
  for (const [rel, content] of Object.entries(files)) {
    const p = join(cwd, rel)
    mkdirSync(join(p, '..'), { recursive: true })
    if (content === null) rmSync(p, { force: true })
    else writeFileSync(p, content)
  }
  gitExec(cwd, ['add', '-A'])
  gitExec(cwd, ['commit', '-q', '-m', message])
  return gitExec(cwd, ['rev-parse', 'HEAD'])
}

function writeParent(repo, { children = [], dependencies = [], parentId = PARENT } = {}) {
  const dir = join(repo.specBase, 'changes', parentId)
  mkdirSync(join(dir, 'approvals'), { recursive: true })
  const master = {
    schemaVersion: 1, project: PROJECT, parentId, revision: 1, maxSeenRevision: 1,
    active: {
      project: PROJECT, parentId, revision: 1, digest: DIGEST,
      items: children.map((c) => ({ id: `i-${c.id}`, sourceRef: `sr-${c.id}`, acceptance: '验收', disposition: 'split-child', targetChildId: c.id })),
      children: children.map((c) => ({ id: c.id, dir: c.dir, required: true, responsibility: '责任', acceptanceRefs: [`i-${c.id}`] })),
      dependencies,
      contracts: [],
    },
    pending: null, intent: null, history: [],
  }
  writeFileSync(join(dir, 'master.json'), JSON.stringify(master, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId, revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
  return dir
}

function writeChild(repo, parentId, child, { roundState = 'pending', roundId = null, roundSeq = 0, archivedOnly = false } = {}) {
  const dir = join(repo.specBase, 'changes', archivedOnly ? 'archive' : '', child.dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'master-ownership.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId, childId: child.id, publishedRevision: 1,
    roundSeq, deliveryRoundId: roundId, roundState, deliveredAt: null, invalidatedAt: null,
  }, null, 2))
  return dir
}

function runCli(repo, args) {
  const r = spawnSync(process.execPath, [CLI, '--dir', repo.cwd, ...args], {
    cwd: repo.cwd, encoding: 'utf8',
    env: { ...process.env, SILLYSPEC_SESSION_ID: 'master-cli-status-test', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
  })
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}

test('master status --json：schema + 纯 JSON 输出 + 常量导出', async () => {
  const repo = initRepo()
  try {
    const children = [{ id: 'c-a', dir: '2026-12-10-child-a' }, { id: 'c-b', dir: '2026-12-10-child-b' }]
    writeParent(repo, { children })
    writeChild(repo, PARENT, children[0])
    writeChild(repo, PARENT, children[1])
    await seedChildBrainstormCompleted(repo.specBase, children[1].dir)
    const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
    for (const k of ['project', 'parentId', 'revision', 'digest', 'children', 'ready', 'readyForExecute', 'blocked', 'warnings', 'integrationBranches', 'repos', 'joint']) {
      assert.ok(k in snap, `snapshot 缺字段 ${k}`)
    }
    assert.equal(snap.parentId, PARENT)
    assert.equal(snap.revision, 1)
    assert.equal(snap.children.length, 2)
    const a = snap.children.find((c) => c.id === 'c-a')
    const b = snap.children.find((c) => c.id === 'c-b')
    assert.equal(a.lifecycle, 'skeleton')
    assert.equal(b.lifecycle, 'in_progress')
    assert.ok(Array.isArray(snap.ready))
    assert.ok(snap.ready.includes('c-a'))
    assert.ok(!snap.readyForExecute.includes('c-a'), '骨架不得入手 readyForExecute')
    assert.ok(snap.warnings.includes('child_repos_unregistered'), '缺 master-repos.json → warning')
    assert.equal(snap.repos.childRepos, null)

    const r = runCli(repo, ['master', 'status', '--json'])
    assert.equal(r.status, 0, r.stderr)
    const parsed = JSON.parse(r.stdout)
    assert.equal(parsed.parentId, PARENT)

    assert.equal(MASTER_INTEGRATION_PREFIX, 'sillyspec/master/')
    assert.equal(integrationBranchName('p1'), 'sillyspec/master/p1')
  } finally { cleanup(repo) }
})

test('lifecycle 六态派生 + ready/readyForExecute + blocked gates', async () => {
  const repo = initRepo()
  try {
    const ch = [
      { id: 'c-skel', dir: '2026-12-10-c-skel' },
      { id: 'c-prog', dir: '2026-12-10-c-prog' },
      { id: 'c-del', dir: '2026-12-10-c-del' },
      { id: 'c-inv', dir: '2026-12-10-c-inv' },
      { id: 'c-arch', dir: '2026-12-10-c-arch' },
      { id: 'c-frz', dir: '2026-12-10-c-frz' },
    ]
    const pdir = writeParent(repo, { children: ch })
    writeChild(repo, PARENT, ch[0])
    writeChild(repo, PARENT, ch[1])
    await seedChildBrainstormCompleted(repo.specBase, ch[1].dir)
    writeChild(repo, PARENT, ch[2], { roundState: 'delivered', roundId: 'r1-abcd1234', roundSeq: 1 })
    writeChild(repo, PARENT, ch[3], { roundState: 'invalidated', roundId: 'r1-abcd1234', roundSeq: 1 })
    writeChild(repo, PARENT, ch[4], { archivedOnly: true })
    writeChild(repo, PARENT, ch[5])
    // 冻结态：待决复评 affectedChildIds 命中 c-frz
    writeFileSync(join(pdir, 'delivery-boundary.json'), JSON.stringify({
      mode: null, handoff: null,
      reassessment: { status: 'pending_review', targetRevision: 2, affectedChildIds: ['c-frz'] },
    }, null, 2))
    const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
    const lc = Object.fromEntries(snap.children.map((c) => [c.id, c.lifecycle]))
    assert.equal(lc['c-skel'], 'skeleton')
    assert.equal(lc['c-prog'], 'in_progress')
    assert.equal(lc['c-del'], 'delivered')
    assert.equal(lc['c-inv'], 'invalidated')
    assert.equal(lc['c-arch'], 'archived')
    assert.equal(lc['c-frz'], 'frozen')
    for (const id of ['c-del', 'c-inv', 'c-arch', 'c-frz']) {
      assert.ok(!snap.ready.includes(id), `${id} 不应在 ready`)
      assert.ok(!snap.readyForExecute.includes(id), `${id} 不应在 readyForExecute`)
    }
    assert.ok(!snap.readyForExecute.includes('c-skel'))
    assert.ok(snap.ready.includes('c-skel'))
    const frzBlocked = snap.blocked.find((b) => b.id === 'c-frz')
    assert.ok(frzBlocked && frzBlocked.gates.brainstorm.some((x) => String(x).startsWith('delivery_freeze:')))
    assert.ok(snap.blocked.some((b) => b.id === 'c-del' && b.reasons.includes('lifecycle:delivered')))
  } finally { cleanup(repo) }
})

/** 按 by-base 场景构造：main 上 base 提交 → M（u 交付）→ HEAD；集成分支在 base；c 树基线 = base。 */
async function setupByBase({ evolve = null, deleteFile = false, revert = false, extraDeleted = null, deleteUndone = false } = {}) {
  const repo = initRepo('master-cli-ca-')
  writeFileSync(join(repo.cwd, 'shared.txt'), 'v1\n')
  const A = commit(repo.cwd, { 'shared.txt': 'v1\n' }, 'base A')
  gitExec(repo.cwd, ['branch', 'sillyspec/master/' + PARENT, A])
  const M = commit(repo.cwd, { 'shared.txt': 'v2\n' }, 'M: u 交付')
  const u = { id: 'u', dir: '2026-12-10-u' }
  const c = { id: 'c', dir: '2026-12-10-c' }
  const pdir = writeParent(repo, { children: [u, c], dependencies: [{ from: 'u', to: 'c', phase: 'execute' }] })
  writeChild(repo, PARENT, u, { roundState: 'delivered', roundId: 'r1-aaaaaaaa', roundSeq: 1 })
  writeChild(repo, PARENT, c)
  await seedChildBrainstormCompleted(repo.specBase, c.dir)
  writeFileSync(join(repo.specBase, 'changes', u.dir, 'apply-manifest.json'), JSON.stringify({
    schemaVersion: 1, change: u.dir, appliedAt: '2026-12-16T00:00:00.000Z', baseHash: A,
    files: [{ path: 'shared.txt', sha256: '0'.repeat(64) }, ...(extraDeleted ? [] : [])],
    deleted: extraDeleted || [],
  }, null, 2))
  writeFileSync(join(pdir, 'master-repos.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId: PARENT,
    bootstrapDirect: ['u'], childRepos: { u: ['main'], c: ['main'] },
  }, null, 2))
  let head = M
  if (evolve) head = commit(repo.cwd, { 'shared.txt': evolve }, 'evolve')
  if (deleteFile) head = commit(repo.cwd, { 'shared.txt': null }, 'delete')
  if (revert) head = commit(repo.cwd, { 'shared.txt': 'v1\n' }, 'revert')
  if (deleteUndone) head = commit(repo.cwd, { 'gone.txt': 'still\n' }, 'add gone')
  const tip = gitExec(repo.cwd, ['rev-parse', 'refs/heads/sillyspec/master/' + PARENT])
  writeFileSync(join(pdir, 'master-branch.json'), JSON.stringify({
    schemaVersion: 1, parent: PARENT,
    branches: [{
      repo: 'main', name: 'sillyspec/master/' + PARENT, base: A, tip, createdAt: '2026-12-16T00:00:00.000Z',
      baseBindings: [{ childId: 'u', deliveryRoundId: 'r1-aaaaaaaa', evidence: { commit: M, by: 'manifest+content', source: 'apply-manifest', verifiedAt: '2026-12-16T00:00:00.000Z' } }],
      baseHistory: [], baseOrphaned: false, integrated: [], lastMerge: null,
    }], lastJoint: null,
  }, null, 2))
  // c 树基线 = base A（clean baseline 建树于集成分支 tip = A）
  const cMetaDir = join(repo.specBase, '.runtime', 'worktrees', c.dir)
  mkdirSync(cMetaDir, { recursive: true })
  writeFileSync(join(cMetaDir, 'meta.json'), JSON.stringify({ changeName: c.dir, worktreePath: cMetaDir, branch: 'sillyspec/' + c.dir, baseHash: A, actualBaseHash: A, mode: 'worktree' }, null, 2))
  return { repo, A, M, pdir, u, c, head }
}

function withByBase(mutator, opts = {}) {
  return async () => {
    const s = await setupByBase(opts)
    try { await mutator(s) } finally { cleanup(s.repo) }
  }
}

test('codeAvailable by-base 正例 + 演进放行', withByBase(async ({ repo }) => {
  const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
  const c = snap.children.find((x) => x.id === 'c')
  assert.equal(c.codeAvailable, true, JSON.stringify(c.codeAvailableDetail))
  assert.equal(c.codeAvailableDetail.by, 'by-base')
  assert.equal(snap.integrationBranches.length, 1)
  assert.equal(snap.integrationBranches[0].owned, false, '未写 config 归属 → owned=false')
}))

test('codeAvailable 演进放行（HEAD:f ≠ M ∧ ≠ base → 放行）', withByBase(async ({ repo }) => {
  const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
  assert.equal(snap.children.find((x) => x.id === 'c').codeAvailable, true)
}, { evolve: 'v3\n' }))

test('存活核验 fail-closed：delivery_deleted', withByBase(async ({ repo }) => {
  const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
  const c = snap.children.find((x) => x.id === 'c')
  assert.equal(c.codeAvailable, false)
  assert.ok(snap.warnings.some((w) => w.startsWith('delivery_deleted:shared.txt')), JSON.stringify(snap.warnings))
}, { deleteFile: true }))

test('存活核验 fail-closed：delivery_reverted（== base:f）', withByBase(async ({ repo }) => {
  const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
  assert.equal(snap.children.find((x) => x.id === 'c').codeAvailable, false)
  assert.ok(snap.warnings.some((w) => w.startsWith('delivery_reverted:shared.txt')))
}, { revert: true }))

test('存活核验 fail-closed：delivery_delete_undone（删除面 HEAD 仍在）', withByBase(async ({ repo }) => {
  const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
  assert.equal(snap.children.find((x) => x.id === 'c').codeAvailable, false)
  assert.ok(snap.warnings.some((w) => w.startsWith('delivery_delete_undone:gone.txt')), JSON.stringify(snap.warnings))
}, { extraDeleted: ['gone.txt'], deleteUndone: true }))

test('codeAvailable 反例：baseOrphaned / main 改写 / 旧轮次 / 未绑定', withByBase(async ({ repo, pdir, c: ch }) => {
  // baseOrphaned：base 改为不在分支祖先链上的 commit
  const mbp = join(pdir, 'master-branch.json')
  writeFileSync(mbp, JSON.stringify({
    schemaVersion: 1, parent: PARENT,
    branches: [{ repo: 'main', name: 'sillyspec/master/' + PARENT, base: 'f'.repeat(40), tip: 'f'.repeat(40), createdAt: '2026-12-16T00:00:00.000Z',
      baseBindings: [{ childId: 'u', deliveryRoundId: 'r1-aaaaaaaa', evidence: { commit: 'f'.repeat(40), by: 'x', source: 'x' } }], baseHistory: [], integrated: [] }],
  }))
  let snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
  assert.equal(snap.children.find((x) => x.id === 'c').codeAvailable, false)
  // 恢复一份有效的但 evidence commit 非 main 祖先（随机不存在的 sha → is-ancestor false → upstream_main_rewritten）
  writeFileSync(mbp, JSON.stringify({
    schemaVersion: 1, parent: PARENT,
    branches: [{ repo: 'main', name: 'sillyspec/master/' + PARENT, base: gitExec(repo.cwd, ['rev-parse', 'HEAD']), tip: gitExec(repo.cwd, ['rev-parse', 'HEAD']), createdAt: '2026-12-16T00:00:00.000Z',
      baseBindings: [{ childId: 'u', deliveryRoundId: 'r1-aaaaaaaa', evidence: { commit: 'e'.repeat(40), by: 'x', source: 'apply-manifest' } }], baseHistory: [], integrated: [] }],
  }))
  snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
  assert.equal(snap.children.find((x) => x.id === 'c').codeAvailable, false)
  assert.ok(snap.warnings.includes('upstream_main_rewritten'), JSON.stringify(snap.warnings))
  // 旧轮次绑定（socket deliveryRoundId 不匹配当前轮次）→ binding_evidence_unresolved
  writeFileSync(mbp, JSON.stringify({
    schemaVersion: 1, parent: PARENT,
    branches: [{ repo: 'main', name: 'sillyspec/master/' + PARENT, base: gitExec(repo.cwd, ['rev-parse', 'HEAD']), tip: gitExec(repo.cwd, ['rev-parse', 'HEAD']), createdAt: '2026-12-16T00:00:00.000Z',
      baseBindings: [{ childId: 'u', deliveryRoundId: 'r1-deadbeef', evidence: { commit: gitExec(repo.cwd, ['rev-parse', 'HEAD']), by: 'x', source: 'apply-manifest' } }], baseHistory: [], integrated: [] }],
  }))
  snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
  assert.equal(snap.children.find((x) => x.id === 'c').codeAvailable, false)
  assert.ok(snap.warnings.includes('binding_evidence_unresolved:u'), JSON.stringify(snap.warnings))
  assert.ok(ch)
}))

test('codeAvailable 反例：返修签发新轮次未 apply（不是 delivered → 不满足）', withByBase(async ({ repo, pdir }) => {
  const mbp = join(pdir, 'master-branch.json')
  const mb = JSON.parse(readFileSync(mbp, 'utf8'))
  // 将 u 的 ownership 改成 invalidated（重开中）
  const ownPath = join(repo.specBase, 'changes', '2026-12-10-u', 'master-ownership.json')
  const own = JSON.parse(readFileSync(ownPath, 'utf8'))
  own.roundState = 'invalidated'
  writeFileSync(ownPath, JSON.stringify(own, null, 2))
  void mb
  const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
  assert.equal(snap.children.find((x) => x.id === 'c').codeAvailable, false)
}))

test('codeAvailable 反例：integrated 路径（commit 不在 C 树基线 → false；在基线 → true）', withByBase(async ({ repo, pdir, M }) => {
  // 把 u 从 bootstrapDirect 去掉，改走 integrated（non-bootstrap 非自举）
  const mrPath = join(pdir, 'master-repos.json')
  writeFileSync(mrPath, JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect: [], childRepos: { u: ['main'], c: ['main'] } }, null, 2))
  const mbp = join(pdir, 'master-branch.json')
  const base = JSON.parse(readFileSync(mbp, 'utf8'))
  base.branches[0].integrated = [{ childId: 'u', deliveryRoundId: 'r1-aaaaaaaa', repo: 'main', commit: M }]
  writeFileSync(mbp, JSON.stringify(base, null, 2))
  // 初始 c 树基线 = A（M 在 A 之后 → 不是 A 的祖先）→ false
  let snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
  const det = snap.children.find((x) => x.id === 'c').codeAvailableDetail
  assert.equal(det.checks[0].mode, 'integrated')
  assert.equal(det.checks[0].ok, false)
  // 树基线推进到 M → true
  const cMetaDir = join(repo.specBase, '.runtime', 'worktrees', '2026-12-10-c')
  writeFileSync(join(cMetaDir, 'meta.json'), JSON.stringify({ changeName: '2026-12-10-c', worktreePath: cMetaDir, baseHash: M, actualBaseHash: M, mode: 'worktree' }, null, 2))
  snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
  const det2 = snap.children.find((x) => x.id === 'c').codeAvailableDetail
  assert.equal(det2.checks[0].ok, true)
  assert.equal(snap.children.find((x) => x.id === 'c').codeAvailable, true)
}))

test('warnings 透传（依赖阶段诊断 + 自有码）与 master-repos 降级不报错', async () => {
  const repo = initRepo()
  try {
    const ch = [{ id: 'c-a', dir: '2026-12-10-w-a' }]
    writeParent(repo, { children: ch, dependencies: [{ from: 'x-unknown', to: 'c-a', phase: 'build' }] })
    writeChild(repo, PARENT, ch[0])
    const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
    assert.ok(snap.warnings.includes('dependency_phase_unknown:build'), JSON.stringify(snap.warnings))
    assert.ok(snap.warnings.includes('dependency_phase_invalid'))
    assert.ok(snap.warnings.includes('dependency_owner_unresolved:x-unknown'), JSON.stringify(snap.warnings))
    assert.ok(snap.warnings.includes('child_repos_unregistered'))
    assert.equal(snap.repos.childRepos, null)
    assert.ok(snap.warnings.includes('integration_branch_metadata_missing'))
  } finally { cleanup(repo) }
})

test('--push best-effort：失败不影响 JSON 输出与退出码；--push 传参', async () => {
  const repo = initRepo()
  try {
    const ch = [{ id: 'c-a', dir: '2026-12-10-p-a' }]
    writeParent(repo, { children: ch })
    writeChild(repo, PARENT, ch[0])
    const r = runCli(repo, ['master', 'status', '--json', '--push'])
    assert.equal(r.status, 0, r.stderr)
    const parsed = JSON.parse(r.stdout)
    assert.equal(parsed.parentId, PARENT)
    assert.ok(parsed.warnings.some((w) => w.startsWith('push_failed:')), JSON.stringify(parsed.warnings))
  } finally { cleanup(repo) }
})

test('warnings 自有码：binding_evidence_by_attest（attest 绑定出现）', async () => {
  const repo = initRepo()
  try {
    const ch = [{ id: 'c-a', dir: '2026-12-10-a-a' }]
    const pdir = writeParent(repo, { children: ch })
    writeChild(repo, PARENT, ch[0])
    writeFileSync(join(pdir, 'master-branch.json'), JSON.stringify({
      schemaVersion: 1, parent: PARENT,
      branches: [{ repo: 'main', name: 'sillyspec/master/' + PARENT, base: 'a'.repeat(40), tip: 'a'.repeat(40), createdAt: '2026-12-16T00:00:00.000Z',
        baseBindings: [{ childId: 'x', deliveryRoundId: 'r1-aaaaaaaa', evidence: { commit: 'a'.repeat(40), by: 'user-attest', source: 'attest' } }],
        baseHistory: [], integrated: [] }],
    }, null, 2))
    const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
    assert.ok(snap.warnings.includes('binding_evidence_by_attest'), JSON.stringify(snap.warnings))
  } finally { cleanup(repo) }
})

test('task-11 快照增量：children required/reverted/revertedAt + integrationBranches.revertedChild + lifecycle cancelled + joint stale_round', async () => {
  const repo = initRepo()
  try {
    const ch = [
      { id: 'c-a', dir: '2026-12-10-a-a' },
      { id: 'c-b', dir: '2026-12-10-b-b' },
    ]
    const pdir = writeParent(repo, { children: ch })
    writeChild(repo, PARENT, ch[0], { roundState: 'delivered', roundId: 'r1-aaaaaaaa', roundSeq: 1 })
    writeChild(repo, PARENT, ch[1], { roundState: 'delivered', roundId: 'r1-bbbbbbbb', roundSeq: 1 })
    const m = JSON.parse(readFileSync(join(pdir, 'master.json'), 'utf8'))
    m.active.children[1].required = false
    writeFileSync(join(pdir, 'master.json'), JSON.stringify(m, null, 2))
    writeFileSync(join(pdir, 'master-branch.json'), JSON.stringify({
      schemaVersion: 1, parent: PARENT,
      branches: [{
        repo: 'main', name: 'sillyspec/master/' + PARENT, base: 'a'.repeat(40), tip: 'a'.repeat(40), createdAt: '2026-12-16T00:00:00.000Z',
        baseBindings: [], baseHistory: [], integrated: [],
        revertedChild: [{ childId: 'c-a', deliveryRoundId: 'r1-aaaaaaaa', from: null, priorRounds: [], to: null, revertedRounds: 0, at: '2026-12-18T01:02:03.000Z' }],
      }],
    }, null, 2))
    let snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
    const a = snap.children.find((c) => c.id === 'c-a')
    const b = snap.children.find((c) => c.id === 'c-b')
    assert.equal(a.required, true)
    assert.equal(b.required, false)
    assert.equal(a.reverted, true)
    assert.equal(a.revertedAt, '2026-12-18T01:02:03.000Z')
    assert.equal(snap.integrationBranches[0].revertedChild.length, 1)
    // joint stale_round：childDeliveries 旧轮次（digest/revision 仍匹配）
    writeFileSync(join(pdir, 'joint-acceptance.json'), JSON.stringify({
      schemaVersion: 1, project: PROJECT, parentId: PARENT,
      current: {
        revision: 1, digest: DIGEST,
        verdict: { ok: true, status: 'accepted', requiredChildren: 1, deliveredChildren: 1 },
        parentQaRef: 'qa.json', parentQaSha256: 'a'.repeat(64),
        acceptanceReportRefs: [{ path: 'report.md', sha256: 'a'.repeat(64) }],
        childDeliveries: [
          { childId: 'c-a', childDir: ch[0].dir, lane: a.lane, deliveryRoundId: 'r0-aaaaaaaa', evidenceRefs: [{ path: 'e.md', sha256: 'a'.repeat(64) }] },
        ],
      },
      history: [],
    }))
    snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
    assert.deepEqual(snap.joint, { valid: false, reason: 'stale_round' })
    // cancelled lifecycle + codeAvailable=false
    const ownPath = join(repo.specBase, 'changes', ch[0].dir, 'master-ownership.json')
    const own = JSON.parse(readFileSync(ownPath, 'utf8'))
    own.roundState = 'cancelled'
    writeFileSync(ownPath, JSON.stringify(own, null, 2))
    snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
    const a2 = snap.children.find((c) => c.id === 'c-a')
    assert.equal(a2.lifecycle, 'cancelled')
    assert.equal(a2.codeAvailable, false)
  } finally { cleanup(repo) }
})

test('r6 task-30 status --json：integrationBranches[].delivery 透传（state/rounds/unmanagedCount/boundChildren/waiver）与 lastMerge.rounds 同源', async () => {
  const s = await setupByBase({})
  try {
    const BR = 'sillyspec/master/' + PARENT
    const gx = (args, input) => { const r = spawnSync('git', args, { cwd: s.repo.cwd, encoding: 'utf8', ...(input === undefined ? {} : { input }) }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim() }
    const tip0 = gx(['rev-parse', 'refs/heads/' + BR])
    const idx = join(s.repo.cwd, '.git', 'r6-idx')
    gx(['read-tree', tip0], undefined) // 占位：下两行用显式 env
    const envIdx = { ...process.env, GIT_INDEX_FILE: idx }
    spawnSync('git', ['read-tree', tip0], { cwd: s.repo.cwd, encoding: 'utf8', env: envIdx })
    const blob = gx(['hash-object', '-w', '--stdin'], 'r1\n')
    spawnSync('git', ['update-index', '--add', '--cacheinfo', `100644,${blob},deliver.txt`], { cwd: s.repo.cwd, encoding: 'utf8', env: envIdx })
    const tree = spawnSync('git', ['write-tree'], { cwd: s.repo.cwd, encoding: 'utf8', env: envIdx }).stdout.trim()
    const c = gx(['commit-tree', tree, '-p', tip0], 'deliver')
    gx(['update-ref', 'refs/heads/' + BR, c, tip0])
    try { rmSync(idx, { force: true }) } catch { /* ignore */ }
    const mbPath = join(s.pdir, 'master-branch.json')
    const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
    mb.branches[0].tip = c; mb.branches[0].integrated = [{ childId: 'c', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: c, at: 't' }]
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    let snap = await buildMasterSnapshot({ cwd: s.repo.cwd, specBase: s.repo.specBase })
    const ib = snap.integrationBranches[0]
    assert.equal(ib.delivery.state, 'pending', JSON.stringify(ib.delivery))
    assert.deepEqual(ib.delivery.rounds.map((r) => `${r.childId}@${r.deliveryRoundId}:${r.disposition}`), ['c@r1-abcdef12:pending'])
    assert.equal(ib.delivery.unmanagedCount, 0); assert.deepEqual(ib.delivery.boundChildren, ['u'], 'baseBindings 子包列为 boundChildren'); assert.equal(ib.delivery.waiver, null)
    // 同 SHA 合入（ff 形态）→ fully_merged；lastMerge.rounds 透传
    gx(['update-ref', 'refs/heads/main', c])
    mb.branches[0].lastMerge = { status: 'merged', commit: c, at: 't', targetTip: c, rounds: [{ childId: 'c', deliveryRoundId: 'r1-abcdef12', commit: c }] }
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    snap = await buildMasterSnapshot({ cwd: s.repo.cwd, specBase: s.repo.specBase })
    assert.equal(snap.integrationBranches[0].delivery.state, 'fully_merged')
    assert.deepEqual(snap.integrationBranches[0].lastMerge.rounds, [{ childId: 'c', deliveryRoundId: 'r1-abcdef12', commit: c }])
  } finally { cleanup(s.repo) }
})


test('r11 删除面共享口径（evaluateLiveness）：合法删除 files∩deleted 放行；change-patch deleted 限定本子包 files（其他变更删除不误判）', async () => {
  const { evaluateLiveness } = await import('../src/master-delivery-evidence.js')
  const repo = initRepo('master-cli-status-r11-')
  try {
    writeFileSync(join(repo.cwd, 'f.txt'), 'v0\n')
    writeFileSync(join(repo.cwd, 'keep.txt'), 'k\n')
    gitExec(repo.cwd, ['add', '-A'])
    gitExec(repo.cwd, ['commit', '-q', '-m', 'base'])
    const base = gitExec(repo.cwd, ['rev-parse', 'HEAD'])
    const cdir = join(repo.specBase, 'changes', 'r11-child'); mkdirSync(cdir, { recursive: true })
    const M = commit(repo.cwd, { 'boot.txt': 'b\n', 'f.txt': null }, 'deliver: add boot, delete f.txt')
    // ① files∩deleted 合法删除（change-patch files 含删除路径 f.txt）→ 放行（曾误判 delivery_deleted:f.txt）
    writeFileSync(join(cdir, 'change-patch.json'), JSON.stringify({ change: 'r11-child', baseline: base, head: M, files: ['boot.txt', 'f.txt'], deliveryRoundId: 'r1-aaaaaaaa' }))
    const lv1 = evaluateLiveness({ specBase: repo.specBase, childDir: 'r11-child', evidenceCommit: M, repoRoot: repo.cwd, defHead: M })
    assert.equal(lv1.ok, true, JSON.stringify(lv1))
    // ② 本子包删除面被恢复 → delivery_delete_undone 仍拒
    const M2 = commit(repo.cwd, { 'f.txt': 'v0\n' }, 'restore f.txt')
    const lv2 = evaluateLiveness({ specBase: repo.specBase, childDir: 'r11-child', evidenceCommit: M, repoRoot: repo.cwd, defHead: M2 })
    assert.equal(lv2.ok, false); assert.equal(lv2.reason, 'delivery_delete_undone:f.txt')
    // ③ 其他变更删后恢复、本子包 files 不含该文件 → deleted 限定 files → 不误判
    const repo2 = initRepo('master-cli-status-r11b-')
    try {
      writeFileSync(join(repo2.cwd, 'f.txt'), 'v0\n'); gitExec(repo2.cwd, ['add', '-A']); gitExec(repo2.cwd, ['commit', '-q', '-m', 'base'])
      const b2 = gitExec(repo2.cwd, ['rev-parse', 'HEAD'])
      const cdir2 = join(repo2.specBase, 'changes', 'r11-child'); mkdirSync(cdir2, { recursive: true })
      commit(repo2.cwd, { 'f.txt': null }, 'other change deletes f.txt')
      const m2 = commit(repo2.cwd, { 'boot.txt': 'b\n' }, 'deliver boot')
      const h2 = commit(repo2.cwd, { 'f.txt': 'v0\n' }, 'restore f.txt')
      writeFileSync(join(cdir2, 'change-patch.json'), JSON.stringify({ change: 'r11-child', baseline: b2, head: m2, files: ['boot.txt'], deliveryRoundId: 'r1-aaaaaaaa' }))
      const lv3 = evaluateLiveness({ specBase: repo2.specBase, childDir: 'r11-child', evidenceCommit: m2, repoRoot: repo2.cwd, defHead: h2 })
      assert.equal(lv3.ok, true, JSON.stringify(lv3))
    } finally { cleanup(repo2) }
  } finally { cleanup(repo) }
})


test('2026-12-30 增量：phase/phaseReason/resumeCommand/dispatchable/resumable/phaseSummary additive；旧字段名保持', async () => {
  const repo = initRepo('master-cli-status-inc-')
  try {
    const children = [{ id: 'c-a', dir: '2026-12-10-child-a' }, { id: 'c-b', dir: '2026-12-10-child-b' }]
    writeParent(repo, { children })
    writeChild(repo, PARENT, children[0])
    writeChild(repo, PARENT, children[1])
    await seedChildBrainstormCompleted(repo.specBase, children[1].dir)
    const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
    for (const k of ['dispatchable', 'resumable', 'phaseSummary']) assert.ok(k in snap, `缺增量顶层字段 ${k}`)
    for (const c of snap.children) {
      for (const k of ['phase', 'phaseReason', 'resumeCommand']) assert.ok(k in c, `子包缺增量字段 ${k}`)
      assert.ok(typeof c.phase === 'string')
      // 旧字段原位保持
      for (const k of ['lifecycle', 'delivered', 'codeAvailable', 'blockers']) assert.ok(k in c)
    }
    assert.equal(Object.values(snap.phaseSummary).reduce((a, b) => a + b, 0), snap.children.length)
  } finally { cleanup(repo) }
})
