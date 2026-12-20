/**
 * T1 / task-03：`master branch create` 单测（FR-02 / D-002@v3 / D-009@v1 / D-011@v3 / D-012@v1）。
 * 覆盖：命名空间/归属/幂等/并发/多仓部分失败；base/baseBindings 证据三要素（真实 git 历史：blob/删除面/空面/squash 子集重扫/跨仓）；
 * 存活核验（演进放行 / 删除/回滚/删除撤销 fail-closed）；--rebind（前置 sync-main / reverify 补绑 / 推进 base）；--attest-child；upsert 保留 T2 字段。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const DIGEST = 'a'.repeat(64)
const PROJECT = 'root:testproject'
const PARENT = '2026-12-10-parent'
const ROUND = 'r1-aaaaaaaa'

function gitExec(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function sha256(content) {
  return createHash('sha256').update(Buffer.isBuffer(content) ? content : Buffer.from(content)).digest('hex')
}

function initRepo(prefix = 'master-cli-branch-', defaultBranch = 'main') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitExec(cwd, ['init', '-q', '-b', defaultBranch])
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
  return { cwd, specBase, defaultBranch }
}

function cleanup(repo) {
  try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* Windows 句柄占用 */ }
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

function writeChild(repo, parentId, child, { roundState = 'delivered', roundId = ROUND, roundSeq = 1, deliveredAt = '2026-12-16T00:00:00.000Z' } = {}) {
  const dir = join(repo.specBase, 'changes', child.dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'master-ownership.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId, childId: child.id, publishedRevision: 1,
    roundSeq, deliveryRoundId: roundId, roundState, deliveredAt, invalidatedAt: null,
  }, null, 2))
  return dir
}

function writeMasterRepos(pdir, childRepos, bootstrapDirect = []) {
  writeFileSync(join(pdir, 'master-repos.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect, childRepos,
  }, null, 2))
}

function writeManifest(repo, child, { roundBound = ROUND, baseHash, files, deleted = null, change = null } = {}) {
  const dir = join(repo.specBase, 'changes', child.dir)
  const m = {
    schemaVersion: 1, change: change || child.dir, appliedAt: '2026-12-16T00:00:00.000Z', baseHash,
    files: files || [], ...(roundBound ? { deliveryRoundId: roundBound } : {}),
    ...(deleted !== null ? { deleted } : {}),
  }
  writeFileSync(join(dir, 'apply-manifest.json'), JSON.stringify(m, null, 2))
  return m
}

function runCli(repo, args) {
  const r = spawnSync(process.execPath, [CLI, '--dir', repo.cwd, ...args], {
    cwd: repo.cwd, encoding: 'utf8',
    env: { ...process.env, SILLYSPEC_SESSION_ID: 'master-cli-branch-test', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
  })
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}

function runCliJson(repo, args) {
  const r = runCli(repo, [...args, '--json'])
  let json = null
  try { json = JSON.parse(r.stdout) } catch { /* 留给断言 */ }
  return { ...r, json }
}

function readMb(repo) {
  return JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
}

function readMasterHistory(repo) {
  return JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master.json'), 'utf8'))
}

/** 标准夹具：commit A（base）→ 写 parent / child u(delivered) / manifest → commit M（加 file.txt 交付） */
function setupBasic({ manifestOpts = {}, defaultBranch = 'main', fileContent = 'hello\n', deps = [], extraChildren = [] } = {}) {
  const repo = initRepo('master-cli-b-,', defaultBranch)
  const A = gitExec(repo.cwd, ['rev-parse', 'HEAD'])
  const u = { id: 'u', dir: '2026-12-10-u' }
  const pdir = writeParent(repo, { children: [u, ...extraChildren], dependencies: deps })
  writeChild(repo, PARENT, u)
  writeMasterRepos(pdir, { u: ['main'], ...(extraChildren.length ? Object.fromEntries(extraChildren.map((c) => [c.id, ['main']])) : {}) }, ['u'])
  const manifest = writeManifest(repo, u, {
    roundBound: manifestOpts.roundBound === undefined ? ROUND : manifestOpts.roundBound,
    baseHash: A, files: manifestOpts.files || [{ path: 'file.txt', sha256: sha256(fileContent) }],
    deleted: manifestOpts.deleted === undefined ? null : manifestOpts.deleted,
  })
  const M = commit(repo.cwd, { 'file.txt': fileContent }, `deliver u (${u.dir})`)
  return { repo, A, M, u, pdir, manifest }
}

test('branch create：命名空间/归属/baseBindings/事件/幂等复用/upsert 保留 T2 字段（main 默认分支）', () => {
  const { repo, A, M, u, pdir } = setupBasic()
  try {
    const before = JSON.stringify(readMasterHistory(repo).active)
    const r1 = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(r1.status, 0, r1.stderr + r1.stdout)
    assert.equal(r1.json.ok, true)
    assert.equal(r1.json.branches.length, 1)
    const b = r1.json.branches[0]
    assert.equal(b.repo, 'main')
    assert.equal(b.name, `sillyspec/master/${PARENT}`)
    assert.equal(b.reused, false)
    assert.equal(b.base, M)
    assert.equal(b.baseBindings.length, 1, JSON.stringify(b))
    assert.equal(b.baseBindings[0].childId, 'u')
    assert.equal(b.baseBindings[0].deliveryRoundId, ROUND)
    assert.equal(b.baseBindings[0].evidence.commit, M)
    assert.equal(b.baseBindings[0].evidence.by, 'manifest+content')
    assert.equal(b.baseBindings[0].evidence.source, 'apply-manifest')
    // 2026-12-20-bootstrap-binding-base-field：绑定自带 base（= 写入时默认分支 HEAD）——T2 合入门 verifyCurrentRoundIntegrated 按绑定 base 判 ancestor
    assert.equal(b.baseBindings[0].base, M, '新写绑定须含 base 字段')
    // git 分支与归属 config
    assert.equal(gitExec(repo.cwd, ['rev-parse', '--verify', `refs/heads/sillyspec/master/${PARENT}`]), M)
    assert.equal(gitExec(repo.cwd, ['config', '--get', `branch.sillyspec/master/${PARENT}.sillyspec-master-parent`]), PARENT)
    // 事件写 history 且 active/digest 不变
    const mh = readMasterHistory(repo)
    assert.equal(JSON.stringify(mh.active), before, 'active 不得被事件改写')
    assert.ok(mh.history.some((e) => e.type === 'integration_branch_created' && e.repo === 'main'))
    // master-branch.json
    let mb = readMb(repo)
    assert.equal(mb.branches.length, 1)
    assert.equal(mb.branches[0].repo, 'main')
    // upsert 保留 T2 字段
    mb.branches[0].integrated = [{ childId: 'u', deliveryRoundId: ROUND, repo: 'main', commit: M }]
    mb.branches[0].lastMerge = { sha: M }
    mb.lastJoint = { valid: true }
    writeFileSync(join(pdir, 'master-branch.json'), JSON.stringify(mb, null, 2))
    const r2 = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(r2.status, 0, r2.stderr)
    assert.equal(r2.json.branches[0].reused, true)
    mb = readMb(repo)
    assert.equal(mb.branches.length, 1, '幂等复用不新增记录')
    assert.deepEqual(mb.branches[0].integrated, [{ childId: 'u', deliveryRoundId: ROUND, repo: 'main', commit: M }])
    assert.deepEqual(mb.branches[0].lastMerge, { sha: M })
    assert.deepEqual(mb.lastJoint, { valid: true })
    assert.equal(mb.branches[0].baseBindings.length, 1, '复用不丢既有绑定')
    assert.ok(readMasterHistory(repo).history.some((e) => e.type === 'integration_branch_reused'))
    assert.ok(A)
  } finally { cleanup(repo) }
})

test('branch create：默认分支为 master 的仓亦可创建', () => {
  const { repo, M, pdir } = setupBasic({ defaultBranch: 'master' })
  try {
    const r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.ok, true)
    assert.equal(gitExec(repo.cwd, ['rev-parse', '--verify', `refs/heads/sillyspec/master/${PARENT}`]), M)
    assert.equal(readMb(repo).branches[0].baseBindings.length, 1)
    assert.ok(pdir)
  } finally { cleanup(repo) }
})

test('branch create 拒绝：命名空间占用 / 同名无归属分支 / 账本记录但分支缺失', () => {
  // ① 命名空间占用
  {
    const { repo } = setupBasic()
    try {
      gitExec(repo.cwd, ['branch', 'sillyspec/master'])
      const r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
      assert.equal(r.status, 1)
      assert.ok(r.json.errors.some((e) => e.code === 'integration_branch_namespace_conflict'), JSON.stringify(r.json.errors))
      assert.equal(existsSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json')) && readMb(repo).branches.length > 0, false)
    } finally { cleanup(repo) }
  }
  // ② 同名无归属分支（不自动收编）
  {
    const { repo } = setupBasic()
    try {
      gitExec(repo.cwd, ['branch', `sillyspec/master/${PARENT}`, 'HEAD'])
      const r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
      assert.equal(r.status, 1)
      assert.ok(r.json.errors.some((e) => e.code === 'integration_branch_unowned_conflict'), JSON.stringify(r.json.errors))
    } finally { cleanup(repo) }
  }
  // ③ 账本有记录但分支缺失 → 报错不重建
  {
    const { repo, pdir } = setupBasic()
    try {
      writeFileSync(join(pdir, 'master-branch.json'), JSON.stringify({
        schemaVersion: 1, parent: PARENT,
        branches: [{ repo: 'main', name: `sillyspec/master/${PARENT}`, base: 'a'.repeat(40), tip: 'a'.repeat(40), createdAt: '2026-12-16T00:00:00.000Z', baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [], lastMerge: null }],
        lastJoint: null,
      }, null, 2))
      const r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
      assert.equal(r.status, 1)
      assert.ok(r.json.errors.some((e) => e.code === 'integration_branch_missing'), JSON.stringify(r.json.errors))
      const chk = spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/sillyspec/master/${PARENT}`], { cwd: repo.cwd })
      assert.notEqual(chk.status, 0, '账本有记录但分支缺失时不得自动重建')
    } finally { cleanup(repo) }
  }
})

test('branch create 多仓部分失败：成功仓保留 + errors[] + 非零退出', () => {
  const { repo, M } = setupBasic()
  try {
    writeFileSync(join(repo.specBase, 'local.yaml'), 'project: test-proj\nrepos:\n  badrepo: ' + join(tmpdir(), 'no-such-repo-' + Date.now()) + '\n')
    const r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(r.status, 1)
    assert.equal(r.json.branches.length, 1)
    assert.equal(r.json.branches[0].repo, 'main')
    assert.ok(r.json.errors.some((e) => e.repo === 'badrepo'), JSON.stringify(r.json.errors))
    assert.equal(gitExec(repo.cwd, ['rev-parse', '--verify', `refs/heads/sillyspec/master/${PARENT}`]), M)
  } finally { cleanup(repo) }
})

test('--rebind：reverify 补绑 → rebind_requires_sync_main → applied（推进 base + baseHistory + 旧树 codeAvailable 转 false）', () => {
  const c = { id: 'c', dir: '2026-12-10-c' }
  const { repo, A, M, u, pdir } = setupBasic({ manifestOpts: { roundBound: null }, deps: [{ from: 'u', to: 'c', phase: 'execute' }], extraChildren: [c] })
  try {
    writeChild(repo, PARENT, c, { roundState: 'pending', roundId: null, roundSeq: 0 })
    // c 树基线 = A（建树时集成分支 tip = A）
    const cMeta = join(repo.specBase, '.runtime', 'worktrees', c.dir)
    mkdirSync(cMeta, { recursive: true })
    writeFileSync(join(cMeta, 'meta.json'), JSON.stringify({ changeName: c.dir, worktreePath: cMeta, baseHash: A, actualBaseHash: A, mode: 'worktree' }, null, 2))
    // ① 首次创建：manifest 缺 deliveryRoundId → round_unbound 不绑
    let r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.json.branches[0].baseBindings.length, 0)
    assert.ok(r.json.branches[0].unresolved.some((x) => x.childId === 'u' && x.reason === 'round_unbound'), JSON.stringify(r.json.branches[0]))
    assert.equal(r.json.branches[0].base, M)
    // ② 补证据（写回 deliveryRoundId）→ --rebind 同 base ∧ 有未绑候选 → reverify 补绑
    writeManifest(repo, u, { roundBound: ROUND, baseHash: A, files: [{ path: 'file.txt', sha256: sha256('hello\n') }] })
    r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT, '--rebind'])
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.json.branches[0].rebind, 'reverify')
    assert.equal(r.json.branches[0].base, M, 'reverify 不改 base')
    assert.equal(r.json.branches[0].baseBindings.length, 1)
    assert.equal(readMb(repo).branches[0].baseHistory.at(-1).reason, 'reverify')
    // ③ main 前进（B）但集成分支未 sync-main → rebind_requires_sync_main fail-closed 不改 base 不写绑定
    const B = commit(repo.cwd, { 'other.txt': 'new\n' }, 'other commit')
    r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT, '--rebind'])
    assert.equal(r.status, 1)
    assert.ok(r.json.errors.some((e) => e.code === 'rebind_requires_sync_main'), JSON.stringify(r.json.errors))
    assert.equal(readMb(repo).branches[0].base, M)
    // ④ 模拟 T2 sync-main：集成分支 tip 包含默认分支 HEAD（B）
    const tip = gitExec(repo.cwd, ['rev-parse', `refs/heads/sillyspec/master/${PARENT}`])
    const tree = gitExec(repo.cwd, ['rev-parse', `${B}^{tree}`])
    const syncTip = gitExec(repo.cwd, ['commit-tree', tree, '-p', tip, '-p', B, '-m', 'sync-main'])
    gitExec(repo.cwd, ['update-ref', `refs/heads/sillyspec/master/${PARENT}`, syncTip])
    r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT, '--rebind'])
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.json.branches[0].rebind, 'applied')
    assert.equal(r.json.branches[0].base, B, '推进 base 为默认分支 HEAD')
    const bh = readMb(repo).branches[0].baseHistory.at(-1)
    assert.equal(bh.reason, 'rebind')
    assert.equal(bh.fromBase, M)
    assert.equal(bh.toBase, B)
  } finally { cleanup(repo) }
})

test('存活核验：绑定后删除/回滚 fail-closed（reuse 重验移除绑定）', () => {
  // 删除交付文件 → 复用重验不成立 → 绑定被移除并 warning
  {
    const { repo, u } = setupBasic()
    try {
      let r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
      assert.equal(r.json.branches[0].baseBindings.length, 1)
      commit(repo.cwd, { 'file.txt': null }, 'delete delivery file')
      r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
      assert.equal(r.status, 0)
      assert.equal(r.json.branches[0].baseBindings.length, 0, '删除后存活核验 fail-closed')
      assert.ok((r.json.warnings || []).some((w) => w.includes('delivery_deleted:file.txt')), JSON.stringify(r.json.warnings))
      void u
    } finally { cleanup(repo) }
  }
})

test('证据口径：二进制 blob / 删除面 deleted[] / 空面不绑', () => {
  // 二进制 blob 直比
  {
    const bin = Buffer.from([0, 1, 2, 3, 255, 254, 0, 65])
    const { repo } = setupBasic({ fileContent: bin })
    try {
      const r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
      assert.equal(r.status, 0, r.stderr)
      assert.equal(r.json.branches[0].baseBindings.length, 1)
    } finally { cleanup(repo) }
  }
  // 删除面 deleted[]：旧文件被删除，HEAD 不存在 → 存活；files 新文件匹配
  {
    const repo = initRepo('master-cli-b-del-')
    try {
      const A = gitExec(repo.cwd, ['rev-parse', 'HEAD'])
      const u = { id: 'u', dir: '2026-12-10-u' }
      const pdir = writeParent(repo, { children: [u] })
      writeChild(repo, PARENT, u)
      writeMasterRepos(pdir, { u: ['main'] }, ['u'])
      writeManifest(repo, u, { roundBound: ROUND, baseHash: A, files: [{ path: 'new.txt', sha256: sha256('n\n') }], deleted: ['old.txt'] })
      commit(repo.cwd, { 'new.txt': 'n\n' }, 'deliver u with rename')
      const r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
      assert.equal(r.status, 0, r.stderr)
      assert.equal(r.json.branches[0].baseBindings.length, 1, JSON.stringify(r.json.branches[0]))
    } finally { cleanup(repo) }
  }
  // 空面不绑
  {
    const repo = initRepo('master-cli-b-empty-')
    try {
      const A = gitExec(repo.cwd, ['rev-parse', 'HEAD'])
      const u = { id: 'u', dir: '2026-12-10-u' }
      const pdir = writeParent(repo, { children: [u] })
      writeChild(repo, PARENT, u)
      writeMasterRepos(pdir, { u: ['main'] }, ['u'])
      writeManifest(repo, u, { roundBound: ROUND, baseHash: A, files: [], deleted: [] })
      const r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
      assert.equal(r.status, 0, r.stderr)
      assert.equal(r.json.branches[0].baseBindings.length, 0)
      assert.ok(r.json.branches[0].unresolved.some((x) => x.childId === 'u'), JSON.stringify(r.json.branches[0]))
    } finally { cleanup(repo) }
  }
})

test('squash 失祖 → 未演进子集重扫命中 M′ 重绑（复用路径）', () => {
  const { repo } = setupBasic()
  try {
    let r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(r.json.branches[0].baseBindings.length, 1)
    const oldM = r.json.branches[0].baseBindings[0].evidence.commit
    // 改写 main 历史：orphan commit 同 tree（squash 等价）→ M 不再是 main 祖先
    const newHead = gitExec(repo.cwd, ['commit-tree', gitExec(repo.cwd, ['rev-parse', 'HEAD^{tree}']), '-m', 'squash rewrite'])
    gitExec(repo.cwd, ['update-ref', 'refs/heads/main', newHead])
    r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(r.status, 0, r.stderr)
    const b = r.json.branches[0]
    assert.equal(b.baseBindings.length, 1, JSON.stringify(b))
    assert.notEqual(b.baseBindings[0].evidence.commit, oldM, '失祖后重扫命中 M′')
    // M′ 为未演进子集指纹匹配的提交（应在新 main 历史中）
    const anc = spawnSync('git', ['merge-base', '--is-ancestor', b.baseBindings[0].evidence.commit, 'main'], { cwd: repo.cwd, stdio: 'ignore' })
    assert.equal(anc.status, 0)
  } finally { cleanup(repo) }
})

test('--attest-child：仅 bootstrapDirect / 候选定位 + 证明材料 / 无 token 不写 / 有 token 绑定 + 审计', () => {
  const v = { id: 'v', dir: '2026-12-10-v' }
  const { repo, M, pdir } = setupBasic({ manifestOpts: { roundBound: null }, extraChildren: [v] })
  try {
    writeChild(repo, PARENT, v)
    let r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.json.branches[0].baseBindings.length, 0, '旧证据 round_unbound 不绑')
    // 未带 token：证明材料 + wait，不写绑定
    r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT, '--attest-child', 'u'])
    assert.equal(r.status, 0, r.stderr)
    const at = r.json.attest
    assert.ok(at, JSON.stringify(r.json))
    assert.equal(at.wait, 'delivery-attest')
    assert.ok(Array.isArray(at.candidates) && at.candidates.length >= 1, JSON.stringify(at))
    assert.ok(at.candidates.some((c) => c.commit === M && c.liveness && c.liveness.ok === true), JSON.stringify(at.candidates))
    assert.match(String(at.evidenceDigest), /^[0-9a-f]{64}$/)
    assert.equal(readMb(repo).branches[0].baseBindings.length, 0, '无 token 不写绑定')
    // 错误 token → 不写
    r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT, '--attest-child', 'u', '--attest-answer', 'approve:delivery-attest:u:ffffffff'])
    assert.equal(r.json.attest.invalidToken, true)
    assert.equal(readMb(repo).branches[0].baseBindings.length, 0)
    // 正确 token → 写绑定 + 审计事件
    const token = `approve:delivery-attest:u:${String(at.evidenceDigest).slice(0, 8)}`
    r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT, '--attest-child', 'u', '--attest-answer', token])
    assert.equal(r.status, 0, r.stderr)
    const b = readMb(repo).branches[0]
    assert.equal(b.baseBindings.length, 1)
    assert.equal(b.baseBindings[0].evidence.by, 'user-attest')
    assert.equal(b.baseBindings[0].evidence.source, 'attest')
    assert.equal(b.baseBindings[0].evidence.commit, M)
    assert.equal(b.baseBindings[0].evidence.evidenceDigest, at.evidenceDigest)
    assert.equal(b.baseBindings[0].base, M, 'attest 绑定须含 base 字段（2026-12-20-bootstrap-binding-base-field）')
    assert.ok(readMasterHistory(repo).history.some((e) => e.type === 'binding_attested' && e.childId === 'u'), JSON.stringify(readMasterHistory(repo).history))
    // 非 bootstrapDirect → attest_not_bootstrap_child
    r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT, '--attest-child', 'v'])
    assert.equal(r.json.attest.error, 'attest_not_bootstrap_child', JSON.stringify(r.json.attest))
    assert.ok(pdir)
  } finally { cleanup(repo) }
})

test('自举绑定 base 字段 × 合入门回环：create 写出的绑定过 verifyCurrentRoundIntegrated；存量无 base 绑定仍 bound（r10 D-040@v2：CRI 不消费 base）并经复用重验回填（2026-12-20-bootstrap-binding-base-field × r10 调和）', async () => {
  const { verifyCurrentRoundIntegrated } = await import('../src/master-branch-ops.js')
  const { computeManifestDigest } = await import('../src/delivery-canonical.js')
  const { repo, A, M, u } = setupBasic()
  try {
    // 合入门对父清单做 digest 根锚核验（r8 复审 N1）：夹具假 digest 须换成真实计算值
    const masterPath = join(repo.specBase, 'changes', PARENT, 'master.json')
    const mj = JSON.parse(readFileSync(masterPath, 'utf8'))
    mj.active.digest = computeManifestDigest(mj.active)
    writeFileSync(masterPath, JSON.stringify(mj, null, 2))
    const r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(r.json.ok, true, r.stderr + r.stdout)
    assert.equal(readMb(repo).branches[0].baseBindings[0].base, M)
    // 合入门：CLI 写出的自举绑定判 bound（曾因缺 base 恒报 round_delivery_bootstrap_base_stale）
    let v = verifyCurrentRoundIntegrated({ specBase: repo.specBase, parentId: PARENT, repoRoots: { main: repo.cwd } })
    assert.equal(v.ok, true, JSON.stringify(v.reasons))
    const entry = v.entries.find((e) => e.childId === 'u')
    assert.equal(entry.perRepo[0].code, 'bound', JSON.stringify(entry))
    // r10 调和（D-040@v2）：binding.base 为信息字段（绑定时刻默认分支 HEAD），CRI 不消费——存量无 base 绑定仍 bound
    // （核验以 evidence.commit 可达 + 分支记录 rec.base + 文件面 liveness 为准；r9「缺 base 恒拒」在 r10 由统一生产契约关闭）
    const mbPath = join(repo.specBase, 'changes', PARENT, 'master-branch.json')
    const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
    const savedBinding = JSON.stringify(mb.branches[0].baseBindings[0])
    delete mb.branches[0].baseBindings[0].base
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    v = verifyCurrentRoundIntegrated({ specBase: repo.specBase, parentId: PARENT, repoRoots: { main: repo.cwd } })
    assert.equal(v.ok, true, '无 base 的存量绑定经 evidence.commit/rec.base/liveness 核验仍 bound：' + JSON.stringify(v.reasons))
    assert.equal(v.entries.find((e) => e.childId === 'u').perRepo[0].code, 'bound')
    // 真正的 fail-closed 面：evidence 缺失 → evidence_missing（bogus base 亦不影响——CRI 不读它）
    mb.branches[0].baseBindings[0] = { ...JSON.parse(savedBinding), base: '0'.repeat(40) }
    delete mb.branches[0].baseBindings[0].evidence
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    v = verifyCurrentRoundIntegrated({ specBase: repo.specBase, parentId: PARENT, repoRoots: { main: repo.cwd } })
    assert.equal(v.ok, false)
    assert.ok(v.reasons.includes('round_delivery_bootstrap_evidence_missing:u@main'), JSON.stringify(v.reasons))
    // 还原为无 base 形态：复用路径（branch create 再跑）轻量重验通过 → 回填 base = 当前默认分支 HEAD（热修行为保留）
    mb.branches[0].baseBindings[0] = JSON.parse(savedBinding)
    delete mb.branches[0].baseBindings[0].base
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    // 复用路径（branch create 再跑）：轻量重验通过 → 回填 base = 当前默认分支 HEAD
    const r2 = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(r2.json.ok, true, r2.stderr + r2.stdout)
    assert.equal(readMb(repo).branches[0].baseBindings[0].base, M, '存量无 base 绑定经重验回填')
    v = verifyCurrentRoundIntegrated({ specBase: repo.specBase, parentId: PARENT, repoRoots: { main: repo.cwd } })
    assert.equal(v.ok, true, JSON.stringify(v.reasons))
    // reverify 路径（--rebind 同 base ∧ 候选面有未绑项）：既有无 base 绑定同样经轻量重验回填
    const mb2 = JSON.parse(readFileSync(mbPath, 'utf8'))
    delete mb2.branches[0].baseBindings[0].base
    writeFileSync(mbPath, JSON.stringify(mb2, null, 2))
    writeManifest(repo, u, { roundBound: null, baseHash: A, files: [{ path: 'file.txt', sha256: sha256('hello\n') }] })
    const r3 = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT, '--rebind'])
    assert.equal(r3.json.ok, true, r3.stderr + r3.stdout)
    assert.equal(r3.json.branches[0].rebind, 'reverify', JSON.stringify(r3.json.branches[0]))
    assert.equal(readMb(repo).branches[0].baseBindings[0].base, M, 'reverify 路径回填存量绑定 base')
  } finally { cleanup(repo) }
})

test('跨仓（repo 注册 + childRepos 指向他仓）：git -C 目标仓定位证据并绑定', () => {
  const repo = initRepo('master-cli-b-main-')
  const cross = initRepo('master-cli-b-cross-')
  try {
    const A = gitExec(repo.cwd, ['rev-parse', 'HEAD'])
    const u = { id: 'u', dir: '2026-12-10-u' }
    const pdir = writeParent(repo, { children: [u] })
    writeChild(repo, PARENT, u)
    writeFileSync(join(repo.specBase, 'local.yaml'), 'project: test-proj\nrepos:\n  sillyspec: ' + cross.cwd.replace(/\\/g, '/') + '\n')
    writeMasterRepos(pdir, { u: ['sillyspec'] }, ['u'])
    writeManifest(repo, u, { roundBound: ROUND, baseHash: A, files: [{ path: 'lib.js', sha256: sha256('x=1\n') }] })
    const M = commit(cross.cwd, { 'lib.js': 'x=1\n' }, 'deliver u in cross repo (2026-12-10-u)')
    const r = runCliJson(repo, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(r.status, 0, r.stderr)
    // 两个仓都建了集成分支
    const repos = r.json.branches.map((b) => b.repo).sort()
    assert.deepEqual(repos, ['main', 'sillyspec'])
    const sil = r.json.branches.find((b) => b.repo === 'sillyspec')
    assert.equal(sil.baseBindings.length, 1, JSON.stringify(sil))
    assert.equal(sil.baseBindings[0].evidence.commit, M)
    assert.equal(gitExec(cross.cwd, ['rev-parse', '--verify', `refs/heads/sillyspec/master/${PARENT}`]), M)
    const mainB = r.json.branches.find((b) => b.repo === 'main')
    assert.equal(mainB.baseBindings.length, 0, '非本仓候选不应绑定到 main 仓')
  } finally { cleanup(repo); cleanup(cross) }
})

test('task-04 task-07 task-14 CLI：新参数解析、仓范围错误码、新子命令分发与用法行', () => {
  const repo = initRepo('master-cli-b-lifecycle-')
  try {
    const u = { id: 'u', dir: '2026-12-10-u' }
    writeParent(repo, { children: [u] })
    writeChild(repo, PARENT, u)
    let r = runCliJson(repo, ['master', 'branch', 'sync-main', '--change', PARENT])
    assert.equal(r.status, 1)
    assert.equal(r.json.errors[0].code, 'repo_scope_required')
    r = runCliJson(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--all-repos'])
    assert.equal(r.status, 1)
    assert.equal(r.json.errors[0].code, 'repo_scope_all_forbidden')
    r = runCliJson(repo, ['master', 'branch', 'drop', '--change', PARENT])
    assert.equal(r.status, 1)
    assert.equal(r.json.errors[0].code, 'repo_scope_required')
    r = runCliJson(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', 'u', '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.errors[0].code, 'repo_scope_required')
    r = runCliJson(repo, ['master', 'branch', 'reinstate-child', '--change', PARENT, '--child', 'u', '--repo', 'main'])
    assert.equal(r.status, 1)
    assert.equal(r.json.code, 'reinstate_record_missing')
    // 非法 --expect-round / --commit 形态阻断解析
    r = runCliJson(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', 'u', '--repo', 'main', '--expect-round', 'r01-abcdef12'])
    assert.equal(r.status, 1)
    r = runCliJson(repo, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', 'zzz'])
    assert.equal(r.status, 1)
    // 用法行含新命令
    const help = runCli(repo, ['master', '--help'])
    assert.equal(help.status, 0)
    assert.ok(help.stdout.includes('cancel-child'))
    assert.ok(help.stdout.includes('reinstate-child'))
    assert.ok(help.stdout.includes('revert-merge'))
  } finally { cleanup(repo) }
})
