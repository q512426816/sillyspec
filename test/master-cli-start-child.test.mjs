/**
 * T1 / task-04：`master start-child` 与 clean baseline / 事件单测（FR-03 / FR-04 / D-003@v3 / D-008@v1 / D-010@v1）。
 * 覆盖：master-repos 归属权威（未登记/多仓/冲突/跨仓）、child-start 准入、集成分支懒创建、任务书绑定 active（pendingRevision/TOCTOU 字段）、
 * clean baseline 建树与自检（main dirty 不进树 / policy adopt 屏蔽 / 遗留同名分支 / 已存在树校验）、事件 append 不改 active/digest。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const DIGEST = 'a'.repeat(64)
const DIGEST2 = 'b'.repeat(64)
const PROJECT = 'root:testproject'
const PARENT = '2026-12-10-parent'

function gitExec(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function initRepo(prefix = 'master-cli-sc-') {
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
  // 先尽力清 rationale worktree 注册避免残留
  try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* Windows 句柄占用 */ }
}

function writeParent(repo, { children = [], parentId = PARENT, contracts = [], pending = null } = {}) {
  const dir = join(repo.specBase, 'changes', parentId)
  mkdirSync(join(dir, 'approvals'), { recursive: true })
  const active = {
    project: PROJECT, parentId, revision: 1, digest: DIGEST, approvalRef: 'approvals/r1.json',
    items: children.map((c) => ({ id: `i-${c.id}`, sourceRef: `sr-${c.id}`, acceptance: '验收', disposition: 'split-child', targetChildId: c.id })),
    children: children.map((c) => ({ id: c.id, dir: c.dir, required: true, responsibility: '责任', acceptanceRefs: [`i-${c.id}`] })),
    dependencies: [],
    contracts,
  }
  const master = { schemaVersion: 1, project: PROJECT, parentId, revision: 1, maxSeenRevision: pending ? 2 : 1, active, pending, intent: null, history: [] }
  writeFileSync(join(dir, 'master.json'), JSON.stringify(master, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId, revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
  if (pending) {
    writeFileSync(join(dir, 'approvals', 'r2.json'), JSON.stringify({ project: PROJECT, parentId, revision: 2, digest: DIGEST2, questionId: 'q2', answerRef: 'a2' }, null, 2))
  }
  writeFileSync(join(dir, 'design.md'), '---\nauthor: t\ncreated_at: 2026-12-10 00:00:00\n---\n# 父包 design\n## 设计目标\n父包目标示例\n')
  writeFileSync(join(dir, 'decisions.md'), '---\nauthor: t\ncreated_at: 2026-12-10 00:00:00\n---\n# 决策\n## D-001@v1: 示例\n- status: confirmed\n')
  writeFileSync(join(dir, 'MASTER.md'), '# MASTER\n## 7. 授权边界\n- 只读：子包不得写父包账本\n- 写：子包代码落各自仓\n## 8. 其它\n')
  return dir
}

function writeChild(repo, parentId, child, { parentOwnership = true } = {}) {
  const dir = join(repo.specBase, 'changes', child.dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'master-ownership.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId, childId: child.id, publishedRevision: 1,
    roundSeq: 0, deliveryRoundId: null, roundState: 'pending', deliveredAt: null, invalidatedAt: null,
  }, null, 2))
  return dir
}

function writeMasterRepos(pdir, childRepos, bootstrapDirect = []) {
  writeFileSync(join(pdir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect, childRepos }, null, 2))
}

function runCli(repo, args) {
  const r = spawnSync(process.execPath, [CLI, '--dir', repo.cwd, ...args], {
    cwd: repo.cwd, encoding: 'utf8', timeout: 120000,
    env: { ...process.env, SILLYSPEC_SESSION_ID: 'master-cli-start-child-test', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
  })
  let json = null
  try { json = JSON.parse(r.stdout || '') } catch { /* 断言里看 stdout */ }
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', json }
}

function readMaster(repo) {
  return JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master.json'), 'utf8'))
}

function readWorktreeMeta(repo, childDir) {
  const p = join(repo.specBase, '.runtime', 'worktrees', childDir, 'meta.json')
  if (!existsSync(p)) return null
  return JSON.parse(readFileSync(p, 'utf8'))
}

function setup({ contracts = [], pending = null } = {}) {
  const repo = initRepo()
  const child = { id: 'c-a', dir: '2026-12-10-child-a' }
  const pdir = writeParent(repo, { children: [child], contracts, pending })
  writeChild(repo, PARENT, child)
  writeMasterRepos(pdir, { 'c-a': ['main'] }, [])
  return { repo, child, pdir }
}

test('start-child 正常路径：归属/准入/懒创建集成分支/任务书绑定 active/注入/clean baseline 建树+自检/事件', () => {
  const contracts = [{ id: 'master-status-json', version: 'v1', provider: 'T1', consumer: 'P2', summary: '契约摘要' }]
  const { repo, child } = setup({ contracts })
  try {
    // 主仓 dirty 未提交改动（不该进 clean baseline）
    writeFileSync(join(repo.cwd, 'README.md'), 'dirty edit\n')
    writeFileSync(join(repo.cwd, 'untracked.txt'), 'untracked\n')
    const beforeMaster = JSON.stringify(readMaster(repo).active)
    const r = runCli(repo, ['master', 'start-child', child.dir, '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    const j = r.json
    assert.ok(j, r.stdout)
    assert.equal(j.ok, true)
    assert.equal(j.admitted, true)
    assert.equal(j.child.id, 'c-a')
    assert.equal(j.child.dir, child.dir)
    // 绑定 active
    assert.equal(j.binding.revision, 1)
    assert.equal(j.binding.digest, DIGEST)
    assert.equal(j.binding.approvalRef, 'approvals/r1.json')
    assert.equal(j.binding.pendingRevision, undefined)
    // 集成分支懒创建
    const branchName = `sillyspec/master/${PARENT}`
    const tip = gitExec(repo.cwd, ['rev-parse', '--verify', `refs/heads/${branchName}`])
    assert.equal(j.integrationBranch.name, branchName)
    assert.equal(j.integrationBranch.tip, tip)
    // 注入
    assert.equal(j.injection.contracts.length, 1)
    assert.equal(j.injection.contracts[0].id, 'master-status-json')
    assert.equal(j.injection.design.path, `changes/${PARENT}/design.md`)
    assert.match(j.injection.design.sha256, /^[0-9a-f]{64}$/)
    assert.ok(j.injection.authorizationBoundary && /子包不得写父包账本/.test(j.injection.authorizationBoundary.section || ''), JSON.stringify(j.injection.authorizationBoundary))
    assert.ok(Array.isArray(j.constraints) && j.constraints.length === 4)
    assert.equal(j.taskPrompt, `sillyspec run brainstorm --change ${child.dir}`)
    // clean baseline 建树与自检
    assert.equal(j.worktree.base, branchName)
    assert.equal(j.worktree.baselineCommit, null)
    const meta = readWorktreeMeta(repo, child.dir)
    assert.ok(meta, 'worktree meta 应存在')
    assert.equal(meta.baselineCommit, null)
    assert.deepEqual(meta.baselineFiles, [])
    assert.equal(meta.baseHash, tip)
    assert.equal(meta.baseBranch, branchName)
    // 主仓 dirty 未提交改动不进 clean baseline
    const wtPath = meta.worktreePath
    assert.equal(readFileSync(join(wtPath, 'README.md'), 'utf8').replace(/\r\n/g, '\n'), 'init\n', '主仓 dirty 改动不进 clean baseline')
    assert.equal(existsSync(join(wtPath, 'untracked.txt')), false)
    // 主仓工作区保持原样（零改动）
    assert.ok(readFileSync(join(repo.cwd, 'README.md'), 'utf8').includes('dirty edit'))
    // 事件：requested + admitted；branch create 事件；active 不变
    const mh = readMaster(repo)
    assert.equal(JSON.stringify(mh.active), beforeMaster)
    const types = mh.history.map((e) => e.type)
    for (const t of ['child_start_requested', 'child_start_admitted', 'integration_branch_created']) {
      assert.ok(types.includes(t), `history 缺事件 ${t}: ${JSON.stringify(types)}`)
    }
    // 幂等复用已有 clean 树
    const r2 = runCli(repo, ['master', 'start-child', child.dir, '--json'])
    assert.equal(r2.status, 0, r2.stderr)
    assert.equal(r2.json.worktree.reused, true)
  } finally { cleanup(repo) }
})

test('start-child 归属拒绝：未登记 / 多仓 / 声明冲突 / 跨仓', () => {
  // 未登记（master-repos 缺失）
  {
    const { repo, child } = setup()
    try {
      rmSync(join(repo.specBase, 'changes', PARENT, 'master-repos.json'), { force: true })
      const r = runCli(repo, ['master', 'start-child', child.dir, '--json'])
      assert.equal(r.status, 1)
      assert.equal(r.json.error.code, 'child_repos_unregistered')
    } finally { cleanup(repo) }
  }
  // 多仓
  {
    const { repo, child, pdir } = setup()
    try {
      writeMasterRepos(pdir, { 'c-a': ['main', 'sillyspec'] }, [])
      const r = runCli(repo, ['master', 'start-child', child.dir, '--json'])
      assert.equal(r.status, 1)
      assert.equal(r.json.error.code, 'multi_repo_child_unsupported', r.stdout)
    } finally { cleanup(repo) }
  }
  // 声明冲突（design frontmatter repo: 与登记不等）
  {
    const { repo, child } = setup()
    try {
      writeFileSync(join(repo.specBase, 'changes', child.dir, 'design.md'), '---\nauthor: t\nrepo: other\n---\n# d\n')
      const r = runCli(repo, ['master', 'start-child', child.dir, '--json'])
      assert.equal(r.status, 1)
      assert.equal(r.json.error.code, 'repo_declaration_conflict', r.stdout)
    } finally { cleanup(repo) }
  }
  // 跨仓登记（repoKey ≠ main）：T2 task-04 / R10-c-T2 —— 以 R′ 集成分支 tip 为基线在 R′ 建 <child>--<repoKey> 树（clean baseline）
  {
    const { repo, child, pdir } = setup()
    try {
      const cross = initRepo('master-cli-sc-cross-')
      try {
        writeFileSync(join(repo.specBase, 'local.yaml'), 'project: test-proj\nrepos:\n  sillyspec: ' + cross.cwd.replace(/\\/g, '/') + '\n')
        writeMasterRepos(pdir, { 'c-a': ['sillyspec'] }, [])
        const r = runCli(repo, ['master', 'start-child', child.dir, '--json'])
        assert.equal(r.status, 0, r.stdout + r.stderr)
        assert.equal(r.json.ok, true)
        assert.equal(r.json.admitted, true)
        assert.equal(r.json.integrationBranch.repo, 'sillyspec')
        // 集成分支在 R′ 建（T1 branch create 逐仓）
        const branchName = `sillyspec/master/${PARENT}`
        assert.equal(r.json.integrationBranch.name, branchName)
        assert.ok(gitExec(cross.cwd, ['rev-parse', '--verify', `refs/heads/${branchName}`]))
        // R′ worktree：<child>--sillyspec 树，base=集成分支 tip，clean baseline 自检通过
        const wtPath = r.json.worktree.path
        assert.ok(wtPath.includes(`${child.dir}--sillyspec`), wtPath)
        const meta = JSON.parse(readFileSync(join(wtPath, 'meta.json'), 'utf8'))
        assert.equal(meta.baseBranch, branchName)
        assert.equal(meta.baselineCommit, null)
        assert.deepEqual(meta.baselineFiles, [])
        assert.equal(meta.baseHash, r.json.integrationBranch.tip)
        assert.equal(existsSync(join(repo.cwd, '.sillyspec', '.runtime', 'worktrees', child.dir, 'meta.json')), false, '主仓不建树（跨仓子包树在 R′）')
      } finally { cleanup(cross) }
    } finally { cleanup(repo) }
  }
})

test('start-child 准入拒绝：待决复评冻结命中本子包 → admission_rejected + child_start_rejected 事件', () => {
  const { repo, child, pdir } = setup()
  try {
    writeFileSync(join(pdir, 'delivery-boundary.json'), JSON.stringify({
      mode: null, handoff: null,
      reassessment: { status: 'pending_review', targetRevision: 2, affectedChildIds: ['c-a'] },
    }, null, 2))
    const r = runCli(repo, ['master', 'start-child', child.dir, '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.error.code, 'admission_rejected')
    assert.ok((r.json.reasons || []).some((x) => String(x).startsWith('delivery_freeze:')), JSON.stringify(r.json.reasons))
    assert.ok(readMaster(repo).history.some((e) => e.type === 'child_start_rejected'))
    // 未建树
    assert.equal(readWorktreeMeta(repo, child.dir), null)
  } finally { cleanup(repo) }
})

test('start-child 建树拒绝：遗留同名分支 / 已存在树非 clean', () => {
  // 遗留同名分支（无树）
  {
    const { repo, child } = setup()
    try {
      gitExec(repo.cwd, ['branch', `sillyspec/${child.dir}`, 'HEAD'])
      const r = runCli(repo, ['master', 'start-child', child.dir, '--json'])
      assert.equal(r.status, 1)
      assert.equal(r.json.error.code, 'leftover_branch_conflict', r.stdout)
      assert.equal(readWorktreeMeta(repo, child.dir), null)
    } finally { cleanup(repo) }
  }
  // 已存在树非 clean（meta.baselineCommit 非 null）→ existing_tree_not_clean
  {
    const { repo, child } = setup()
    try {
      let r = runCli(repo, ['master', 'start-child', child.dir, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      const metaPath = join(repo.specBase, '.runtime', 'worktrees', child.dir, 'meta.json')
      const meta = JSON.parse(readFileSync(metaPath, 'utf8'))
      meta.baselineCommit = 'c'.repeat(40)
      writeFileSync(metaPath, JSON.stringify(meta, null, 2))
      r = runCli(repo, ['master', 'start-child', child.dir, '--json'])
      assert.equal(r.status, 1)
      assert.equal(r.json.error.code, 'existing_tree_not_clean', r.stdout)
    } finally { cleanup(repo) }
  }
})

test('任务书绑定 pendingRevision（active r1 + pending r2 已获批待应用）', () => {
  const { repo, child } = setup({ pending: { project: PROJECT, parentId: PARENT, revision: 2, digest: DIGEST2, items: [], children: [], dependencies: [], contracts: [] } })
  try {
    const r = runCli(repo, ['master', 'start-child', child.dir, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.binding.revision, 1, '仍绑定当前有效 active 版本')
    assert.equal(r.json.binding.pendingRevision, 2)
    assert.ok((r.json.warnings || []).includes('pending_revision_pending_apply'), JSON.stringify(r.json.warnings))
  } finally { cleanup(repo) }
})

test('非受管子包：缺 master-ownership.json → not_managed_child 拒绝', () => {
  const { repo } = setup()
  try {
    mkdirSync(join(repo.specBase, 'changes', '2026-12-10-unmanaged'), { recursive: true })
    const r = runCli(repo, ['master', 'start-child', '2026-12-10-unmanaged', '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.error.code, 'not_managed_child')
  } finally { cleanup(repo) }
})

test('worktree create --clean-baseline CLI：严格参数解析 / 互斥 / policy adopt 屏蔽 / 默认行为不变', () => {
  const repo = initRepo('master-cli-wt-cli-')
  const run = (args) => spawnSync(process.execPath, [CLI, '--dir', repo.cwd, ...args], { cwd: repo.cwd, encoding: 'utf8', env: { ...process.env, SILLYSPEC_SESSION_ID: 'wt-cli-test' } })
  try {
    const base = gitExec(repo.cwd, ['rev-parse', 'HEAD'])
    // 未知 --xxx flag 直接报错（不再静默忽略）
    let r = run(['worktree', 'create', '2026-12-10-wt-a', '--bogus-flag'])
    assert.notEqual(r.status, 0)
    assert.ok((r.stderr || '').includes('未知参数'), r.stderr + r.stdout)
    // --clean-baseline 与 --adopt-branch 互斥
    r = run(['worktree', 'create', '2026-12-10-wt-a', '--base', 'main', '--clean-baseline', '--adopt-branch'])
    assert.notEqual(r.status, 0)
    assert.ok((r.stderr || '').includes('互斥'), r.stderr + r.stdout)
    // clean baseline：跳过 dirty overlay，baselineCommit=null / baselineFiles=[] / baseHash=base
    writeFileSync(join(repo.cwd, 'dirty.txt'), 'dirty\n')
    r = run(['worktree', 'create', '2026-12-10-wt-a', '--base', 'main', '--clean-baseline'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    const meta = readWorktreeMeta(repo, '2026-12-10-wt-a')
    assert.ok(meta)
    assert.equal(meta.baselineCommit, null)
    assert.deepEqual(meta.baselineFiles, [])
    assert.equal(meta.baseHash, base)
    assert.equal(existsSync(join(meta.worktreePath, 'dirty.txt')), false, 'clean baseline 不含主仓 dirty 改动')
    // policy adopt_branch=true 被 clean 路径屏蔽：同名分支存在 → fail-closed「分支已存在」而非静默收编
    gitExec(repo.cwd, ['branch', 'sillyspec/2026-12-10-wt-b', 'HEAD'])
    writeFileSync(join(repo.specBase, 'local.yaml'), 'project: test-proj\nworktree:\n  policy:\n    adopt_branch: true\n')
    r = run(['worktree', 'create', '2026-12-10-wt-b', '--base', 'main', '--clean-baseline'])
    assert.notEqual(r.status, 0)
    assert.ok((r.stderr || '').includes('分支已存在'), r.stderr + r.stdout)
    // 不传 --clean-baseline 时既有 dirty overlay/checkpoint 语义不变
    writeFileSync(join(repo.cwd, 'dirty2.txt'), 'dirty2\n')
    r = run(['worktree', 'create', '2026-12-10-wt-c', '--base', 'main'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    const meta2 = readWorktreeMeta(repo, '2026-12-10-wt-c')
    assert.ok(meta2 && meta2.baselineCommit !== null, '非 clean 路径仍做 dirty overlay/checkpoint')
  } finally { cleanup(repo) }
})
