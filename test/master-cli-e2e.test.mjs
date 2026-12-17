/**
 * T1 / task-05：真实 CLI E2E（FR-06 / D-002@v3 / D-003@v3 / D-010@v1 / D-011@v3）。
 * 真实 git 仓 + 真实 CLI 子进程（node src/index.js --dir <repo>）：master status / branch create / start-child。
 * 覆盖：main / master 两种默认分支、local.yaml 多仓、并发只一条分支、主仓 dirty 不进 clean baseline、main 工作区零改动、
 * 真实 git 历史 ancestry 判定与 main 改写 fail-closed、事件 history 可追溯。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { seedChildBrainstormCompleted } from './_master-test-helpers.mjs'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const DIGEST = 'a'.repeat(64)
const PROJECT = 'root:testproject'
const PARENT = '2026-12-10-parent'
const ROUND = 'r1-aaaaaaaa'

function gitExec(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}
function sha256(content) { return createHash('sha256').update(Buffer.isBuffer(content) ? content : Buffer.from(content)).digest('hex') }

function initRepo(prefix = 'master-cli-e2e-', defaultBranch = 'main') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitExec(cwd, ['init', '-q', '-b', defaultBranch])
  gitExec(cwd, ['config', 'user.email', 'e2e@example.com'])
  gitExec(cwd, ['config', 'user.name', 'e2e'])
  gitExec(cwd, ['config', 'commit.gpgsign', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(cwd, 'README.md'), 'init\n')
  gitExec(cwd, ['add', '.'])
  gitExec(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'project: test-proj\n')
  return { cwd, specBase, defaultBranch }
}
function cleanup(repo) { try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* Windows */ } }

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

function writeParent(repo, { children = [], dependencies = [] } = {}) {
  const dir = join(repo.specBase, 'changes', PARENT)
  mkdirSync(join(dir, 'approvals'), { recursive: true })
  const master = {
    schemaVersion: 1, project: PROJECT, parentId: PARENT, revision: 1, maxSeenRevision: 1,
    active: {
      project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, approvalRef: 'approvals/r1.json',
      items: children.map((c) => ({ id: `i-${c.id}`, sourceRef: `sr-${c.id}`, acceptance: '验收', disposition: 'split-child', targetChildId: c.id })),
      children: children.map((c) => ({ id: c.id, dir: c.dir, required: true, responsibility: '责任', acceptanceRefs: [`i-${c.id}`] })),
      dependencies, contracts: [],
    },
    pending: null, intent: null, history: [],
  }
  writeFileSync(join(dir, 'master.json'), JSON.stringify(master, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
  return dir
}

function writeChild(repo, child, { delivered = false } = {}) {
  const dir = join(repo.specBase, 'changes', child.dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'master-ownership.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: child.id, publishedRevision: 1,
    roundSeq: delivered ? 1 : 0, deliveryRoundId: delivered ? ROUND : null,
    roundState: delivered ? 'delivered' : 'pending', deliveredAt: delivered ? '2026-12-16T00:00:00.000Z' : null, invalidatedAt: null,
  }, null, 2))
  return dir
}

function runCli(repo, args) {
  const r = spawnSync(process.execPath, [CLI, '--dir', repo.cwd, ...args], {
    cwd: repo.cwd, encoding: 'utf8', timeout: 120000,
    env: { ...process.env, SILLYSPEC_SESSION_ID: 'master-cli-e2e-test', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
  })
  let json = null
  try { json = JSON.parse(r.stdout || '') } catch { /* ok */ }
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', json }
}

function runCliAsync(repo, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, '--dir', repo.cwd, ...args], {
      cwd: repo.cwd,
      env: { ...process.env, SILLYSPEC_SESSION_ID: 'master-cli-e2e-test', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
    })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { err += d })
    child.on('close', (code) => resolve({ status: code, stdout: out, stderr: err }))
  })
}

test('E2E 全链路（main 默认分支 + 跨仓 local.yaml 多仓）：branch create → start-child(clean baseline) → status(codeAvailable/evidence)', async () => {
  const repo = initRepo('master-cli-e2e-main-')
  const cross = initRepo('master-cli-e2e-cross-')
  try {
    const A = gitExec(repo.cwd, ['rev-parse', 'HEAD'])
    const u = { id: 'u', dir: '2026-12-10-u' }
    const c = { id: 'c', dir: '2026-12-10-c' }
    const pdir = writeParent(repo, { children: [u, c], dependencies: [{ from: 'u', to: 'c', phase: 'execute' }] })
    writeChild(repo, u, { delivered: true })
    writeChild(repo, c)
    await seedChildBrainstormCompleted(repo.specBase, c.dir)
    writeFileSync(join(repo.specBase, 'local.yaml'), 'project: test-proj\nrepos:\n  sillyspec: ' + cross.cwd.replace(/\\/g, '/') + '\n')
    writeFileSync(join(pdir, 'master-repos.json'), JSON.stringify({
      schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect: ['u'], childRepos: { u: ['main'], c: ['main'] },
    }, null, 2))
    // u 的交付：manifest（真实口径 deliveryRoundId + sha256）+ main 上 commit M
    const content = 'u-code\n'
    writeFileSync(join(repo.specBase, 'changes', u.dir, 'apply-manifest.json'), JSON.stringify({
      schemaVersion: 1, change: u.dir, appliedAt: new Date().toISOString(), baseHash: A, deliveryRoundId: ROUND,
      files: [{ path: 'shared.txt', sha256: sha256(content) }], deleted: [],
    }, null, 2))
    const M = commit(repo.cwd, { 'shared.txt': content }, `deliver u (${u.dir})`)

    // 主仓 dirty 改动（start-child 建 clean baseline 时不得携带）
    writeFileSync(join(repo.cwd, 'README.md'), 'dirty local edit\n')
    writeFileSync(join(repo.cwd, 'untracked.txt'), 'untracked\n')
    const dirtyBefore = gitExec(repo.cwd, ['status', '--porcelain'])

    // ① branch create：main + 跨仓 sillyspec 两仓都建集成分支
    const bc = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(bc.status, 0, bc.stderr + bc.stdout)
    assert.deepEqual(bc.json.branches.map((b) => b.repo).sort(), ['main', 'sillyspec'])
    const mainB = bc.json.branches.find((b) => b.repo === 'main')
    assert.equal(mainB.baseBindings.length, 1)
    assert.equal(mainB.baseBindings[0].evidence.commit, M)
    assert.equal(gitExec(cross.cwd, ['rev-parse', '--verify', `refs/heads/sillyspec/master/${PARENT}`]), gitExec(cross.cwd, ['rev-parse', 'HEAD']))

    // ② start-child：clean baseline 建树（main 仓子包）
    const sc = runCli(repo, ['master', 'start-child', c.dir, '--json'])
    assert.equal(sc.status, 0, sc.stderr + sc.stdout)
    assert.equal(sc.json.ok, true)
    assert.equal(sc.json.binding.revision, 1)
    assert.equal(sc.json.worktree.base, `sillyspec/master/${PARENT}`)
    const wtPath = sc.json.worktree.path
    assert.equal(readFileSync(join(wtPath, 'README.md'), 'utf8').replace(/\r\n/g, '\n'), 'init\n', '主仓 dirty 改动不得进 clean baseline')
    assert.equal(readdirSync(wtPath).includes('untracked.txt'), false, '未跟踪文件不得进 clean baseline')
    const meta = JSON.parse(readFileSync(join(repo.specBase, '.runtime', 'worktrees', c.dir, 'meta.json'), 'utf8'))
    assert.equal(meta.baselineCommit, null)
    assert.deepEqual(meta.baselineFiles, [])
    // main 工作区零改动（dirty 保持原样）
    assert.equal(gitExec(repo.cwd, ['status', '--porcelain']), dirtyBefore)

    // ③ status --json：c.codeAvailable=true（by-base + 存活核验）；integrationBranches 两仓
    const st = runCli(repo, ['master', 'status', '--json'])
    assert.equal(st.status, 0, st.stderr)
    const cj = st.json.children.find((x) => x.id === 'c')
    assert.equal(cj.codeAvailable, true, JSON.stringify(cj.codeAvailableDetail))
    assert.equal(cj.codeAvailableDetail.by, 'by-base')
    assert.equal(st.json.integrationBranches.length, 2)
    assert.ok(st.json.integrationBranches.find((b) => b.repo === 'main').owned === true)
    // 事件 history 可追溯且 active/digest 不变
    const mh = JSON.parse(readFileSync(join(pdir, 'master.json'), 'utf8'))
    const types = mh.history.map((e) => e.type)
    for (const t of ['child_start_requested', 'child_start_admitted', 'integration_branch_created']) {
      assert.ok(types.includes(t), `history 缺 ${t}: ${JSON.stringify(types)}`)
    }
    assert.equal(mh.active.digest, DIGEST)
    assert.equal(mh.active.revision, 1)

    // ④ main 历史被改写（orphan squash：M 不再是 main 祖先）→ 真实 git 历史 ancestry fail-closed
    const tree = gitExec(repo.cwd, ['rev-parse', 'HEAD^{tree}'])
    const newHead = gitExec(repo.cwd, ['commit-tree', tree, '-m', 'squash rewrite main'])
    gitExec(repo.cwd, ['update-ref', 'refs/heads/main', newHead])
    const st2 = runCli(repo, ['master', 'status', '--json'])
    assert.equal(st2.status, 0, st2.stderr)
    const cj2 = st2.json.children.find((x) => x.id === 'c')
    assert.equal(cj2.codeAvailable, false, 'main 改写后 ancestry 失效 → fail-closed')
    assert.ok((st2.json.warnings || []).includes('upstream_main_rewritten'), JSON.stringify(st2.json.warnings))
  } finally { cleanup(repo); cleanup(cross) }
})

test('E2E 默认分支为 master 的仓：可建集成分支 + start-child 建 clean baseline 树', async () => {
  const repo = initRepo('master-cli-e2e-master-', 'master')
  try {
    const c = { id: 'c', dir: '2026-12-10-child-m' }
    const pdir = writeParent(repo, { children: [c] })
    writeChild(repo, c)
    writeFileSync(join(pdir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect: [], childRepos: { c: ['main'] } }, null, 2))
    const head = gitExec(repo.cwd, ['rev-parse', 'HEAD'])
    const bc = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(bc.status, 0, bc.stderr + bc.stdout)
    assert.equal(gitExec(repo.cwd, ['rev-parse', '--verify', `refs/heads/sillyspec/master/${PARENT}`]), head)
    const sc = runCli(repo, ['master', 'start-child', c.dir, '--json'])
    assert.equal(sc.status, 0, sc.stderr + sc.stdout)
    assert.equal(sc.json.worktree.base, `sillyspec/master/${PARENT}`)
    const meta = JSON.parse(readFileSync(join(repo.specBase, '.runtime', 'worktrees', c.dir, 'meta.json'), 'utf8'))
    assert.equal(meta.baseBranch, `sillyspec/master/${PARENT}`)
    assert.equal(meta.baselineCommit, null)
    assert.equal(meta.baseHash, head)
    // 默认分支为 master 的仓里状态查询：集成分支已归属
    const st = runCli(repo, ['master', 'status', '--json'])
    assert.equal(st.status, 0, st.stderr)
    assert.ok(st.json.integrationBranches.some((b) => b.repo === 'main' && b.name === `sillyspec/master/${PARENT}` && b.owned === true))
  } finally { cleanup(repo) }
})

test('E2E 并发：两个真实 CLI 进程同时 branch create 只产生一条分支与一份记录', async () => {
  const repo = initRepo('master-cli-e2e-conc-')
  try {
    const c = { id: 'c', dir: '2026-12-10-child-c' }
    const pdir = writeParent(repo, { children: [c] })
    writeChild(repo, c)
    writeFileSync(join(pdir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect: [], childRepos: { c: ['main'] } }, null, 2))
    const [r1, r2] = await Promise.all([
      runCliAsync(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']),
      runCliAsync(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']),
    ])
    assert.equal(r1.status, 0, r1.stderr + r1.stdout)
    assert.equal(r2.status, 0, r2.stderr + r2.stdout)
    const j1 = JSON.parse(r1.stdout)
    const j2 = JSON.parse(r2.stdout)
    assert.equal(j1.ok, true)
    assert.equal(j2.ok, true)
    // 一条分支
    const refs = gitExec(repo.cwd, ['for-each-ref', '--format=%(refname)', 'refs/heads']).split(/\r?\n/).filter((x) => x === `refs/heads/sillyspec/master/${PARENT}`)
    assert.equal(refs.length, 1)
    // 一份账本记录
    const mb = JSON.parse(readFileSync(join(pdir, 'master-branch.json'), 'utf8'))
    assert.equal(mb.branches.length, 1)
    // 一 created 一 reused
    const created = [j1, j2].filter((j) => j.branches[0].reused === false).length
    const reused = [j1, j2].filter((j) => j.branches[0].reused === true).length
    assert.equal(created, 1)
    assert.equal(reused, 1)
  } finally { cleanup(repo) }
})
