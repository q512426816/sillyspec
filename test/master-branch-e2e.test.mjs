/**
 * T2 2026-12-16-sillyspec-worktree-target-branch task-07：真实 CLI 端到端
 * （apply --target-branch → sync-base → sync-main → merge-to-main 四元组 → drop）。
 * 真实 git 仓（main / master 两种默认分支）+ local.yaml 多仓 + 真实 CLI 子进程。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const DIGEST = 'a'.repeat(64)
const PROJECT = 'root:testproject'
const PARENT = '2026-12-10-parent'
const ROUND = 'r1-abcdef12'
const BR = `sillyspec/master/${PARENT}`
const C1 = { id: 'C', dir: '2026-12-10-child-c' }
const C2 = { id: 'U', dir: '2026-12-10-child-u' }

function gitExec(cwd, args) {
  return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).stdout.trim()
}
function gitStrict(cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r.stdout.trim()
}
const sha256 = (s) => createHash('sha256').update(s).digest('hex')

function initRepo(prefix, defaultBranch = 'main') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitStrict(cwd, ['init', '-q', '-b', defaultBranch])
  gitStrict(cwd, ['config', 'user.email', 'e2e@example.com'])
  gitStrict(cwd, ['config', 'user.name', 'e2e'])
  gitStrict(cwd, ['config', 'commit.gpgsign', 'false'])
  gitStrict(cwd, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(cwd, 'README.md'), 'init\n')
  gitStrict(cwd, ['add', '.'])
  gitStrict(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'project: test-proj\n')
  return { cwd, specBase, defaultBranch }
}
const cleanup = (repo) => { try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* Windows */ } }

function runCli(repo, args) {
  const r = spawnSync(process.execPath, [CLI, '--dir', repo.cwd, ...args], {
    cwd: repo.cwd, encoding: 'utf8', timeout: 120000,
    env: { ...process.env, SILLYSPEC_SESSION_ID: 't2-e2e-test', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
  })
  let json = null
  try { json = JSON.parse(r.stdout || '') } catch { /* 保留 stdout 观察 */ }
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', json }
}

function writeParent(repo, children = [C1], dependencies = []) {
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
  writeFileSync(join(dir, 'evidence.md'), 'evidence\n')
  return dir
}

function writeChild(repo, child, { delivered = true, round = ROUND } = {}) {
  const dir = join(repo.specBase, 'changes', child.dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'master-ownership.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: child.id, publishedRevision: 1,
    roundSeq: delivered ? 1 : 0, deliveryRoundId: delivered ? round : null,
    roundState: delivered ? 'delivered' : 'pending', deliveredAt: delivered ? '2026-12-16T00:00:00.000Z' : null, invalidatedAt: null,
  }, null, 2))
  return dir
}

/** 造真实 worktree（clean baseline 形态 meta）+ 交付提交（修改 src.txt 并 commit）。 */
function makeChildWorktree(repo, child, base, { edit = 'delivered\n' } = {}) {
  const wtPath = join(repo.specBase, '.runtime', 'worktrees', child.dir)
  mkdirSync(join(repo.specBase, '.runtime', 'worktrees'), { recursive: true })
  gitStrict(repo.cwd, ['worktree', 'add', '-q', '-b', `sillyspec/${child.dir}`, wtPath, base])
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    changeName: child.dir, branch: `sillyspec/${child.dir}`, worktreePath: wtPath,
    baseBranch: repo.defaultBranch, baseHash: base, actualBaseHash: base, baselineCommit: null, baselineHash: null, baselineFiles: [],
    mode: 'worktree', createdAt: new Date().toISOString(),
  }))
  if (edit !== null) {
    writeFileSync(join(wtPath, 'deliver.txt'), edit)
    gitStrict(wtPath, ['add', 'deliver.txt'])
    gitStrict(wtPath, ['commit', '-qm', `deliver by ${child.id}`])
  }
  return wtPath
}

function jointJson(repo, { mainHead, tip, extraRepoSha = null, mainHeadSilly = null, dropFourTuple = false } = {}) {
  const current = dropFourTuple
    ? { revision: 1, digest: DIGEST, acceptedAt: new Date().toISOString() }
    : {
        revision: 1, digest: DIGEST, acceptedAt: new Date().toISOString(),
        mainHeadAtJoint: { main: mainHead, ...(mainHeadSilly ? { sillyspec: mainHeadSilly } : {}) },
        integrationTipAtJoint: { main: tip, ...(extraRepoSha ? { sillyspec: extraRepoSha } : {}) },
        childDeliveryRounds: [{ childId: C1.id, deliveryRoundId: ROUND }],
        evidenceRefs: [{ path: `changes/${PARENT}/evidence.md`, sha256: sha256(readFileSync(join(repo.specBase, 'changes', PARENT, 'evidence.md'))) }],
      }
  writeFileSync(join(repo.specBase, 'changes', PARENT, 'joint-acceptance.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, current, history: [] }, null, 2))
}

test('E2E-A（main 默认分支）：branch create → apply --target-branch（主仓零触碰）→ sync-base → sync-main → merge-to-main 四元组 → drop --force', () => {
  const repo = initRepo('t2-e2e-main-')
  try {
    writeParent(repo, [C1, C2], [{ from: C1.id, to: C2.id, phase: 'execute' }])
    writeChild(repo, C1)
    writeChild(repo, C2)
    writeFileSync(join(repo.specBase, 'changes', PARENT, 'master-repos.json'), JSON.stringify({
      schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect: [], childRepos: { [C1.id]: ['main'], [C2.id]: ['main'] },
    }, null, 2))
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.branches[0].name, BR)
    assert.equal(typeof r.json.branches[0].behindMain, 'number', 'branch create 输出 behindMain')
    // 子包 worktree + 交付
    const wt1 = makeChildWorktree(repo, C1, base)
    // 主仓在途脏改动（他人在途）
    writeFileSync(join(repo.cwd, 'README.md'), 'dirty by other\n')
    const beforeStatus = gitExec(repo.cwd, ['status', '--porcelain'])
    // --check-only 不写盘
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--check-only', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true); assert.equal(r.json.checkOnly, true)
    assert.equal(gitStrict(repo.cwd, ['rev-parse', BR]), base, 'check-only 不推进 ref')
    // 真实 apply --target-branch
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true)
    const applyCommit = r.json.commit
    assert.equal(gitStrict(repo.cwd, ['rev-parse', `${BR}^`]), base, '集成分支单父提交')
    assert.equal(gitExec(repo.cwd, ['status', '--porcelain']), beforeStatus, '主仓 status 零变化')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', BR]), '', '集成分支无 merge commit')
    // integrated[] + manifest 证据字段
    const mb1 = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
    assert.equal(mb1.branches[0].integrated.length, 1)
    assert.equal(mb1.branches[0].integrated[0].commit, applyCommit)
    assert.equal(mb1.branches[0].integrated[0].deliveryRoundId, ROUND)
    const mf1 = JSON.parse(readFileSync(join(repo.specBase, 'changes', C1.dir, 'apply-manifest.json'), 'utf8'))
    assert.equal(mf1.deliveryRoundId, ROUND); assert.deepEqual(mf1.deleted, [])
    // sync-base（下游子包树 = 另一个 clean baseline 树，指向集成分支合并）
    const wt2 = makeChildWorktree(repo, C2, base, { edit: null })
    r = runCli(repo, ['worktree', 'sync-base', C2.dir, '--from', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.merged, true); assert.equal(r.json.codeAvailable, true)
    assert.equal(r.json.syncedFrom.branch, BR); assert.equal(r.json.syncedFrom.tip, applyCommit)
    const meta2 = JSON.parse(readFileSync(join(wt2, 'meta.json'), 'utf8'))
    assert.equal(meta2.baseHash, applyCommit); assert.equal(meta2.syncedFrom.tip, applyCommit); assert.equal(meta2.baselineCommit, null)
    // main 推进 → sync-main 线性重放 + integrated 锚重映射
    writeFileSync(join(repo.cwd, 'main-advance.txt'), 'adv\n'); gitStrict(repo.cwd, ['add', 'main-advance.txt']); gitStrict(repo.cwd, ['commit', '-qm', 'main advance'])
    const mHead = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true, JSON.stringify(r.json.errors || r.json))
    const b = r.json.branches[0]
    assert.ok(b.behindMain >= 1); assert.ok(b.diverged)
    assert.ok(Array.isArray(b.replayed) && b.replayed.length >= 1, 'sync-main 输出 replayed 在场')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', BR]), '', '重放后仍无 merge commit')
    assert.equal(gitStrict(repo.cwd, ['merge-base', '--is-ancestor', mHead, b.tip]) === '', true)
    const mb2 = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
    assert.equal(mb2.branches[0].tip, b.tip)
    assert.notEqual(mb2.branches[0].integrated[0].commit, applyCommit, 'integrated 锚已重映射')
    assert.deepEqual(mb2.branches[0].integrated[0].rebasedFrom, [applyCommit], 'rebasedFrom[0]=原 apply commit')
    // T1 status --json 仍能读（codeAvailable 无上游依赖 → true）
    r = runCli(repo, ['master', 'status', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const cSnap = r.json.children.find((c) => c.id === C1.id)
    assert.equal(cSnap.codeAvailable, true, 'status 可读 + codeAvailable')
    // T18 信号：sync-main 重映射后，未再 sync-base 的下游树（U）基线不含新 integrated commit → codeAvailable=false
    const uSnap = r.json.children.find((c) => c.id === C2.id)
    assert.equal(uSnap.codeAvailable, false, '未 sync-base 旧树 codeAvailable=false（T18 信号）')
    // 下游树 sync-base 到新 tip 后 → codeAvailable=true（integrated 路径）
    r = runCli(repo, ['worktree', 'sync-base', C2.dir, '--from', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.merged, true)
    r = runCli(repo, ['master', 'status', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const uSnap2 = r.json.children.find((c) => c.id === C2.id)
    assert.equal(uSnap2.codeAvailable, true, 'sync-base 后下游 codeAvailable=true（integrated 路径）')
    // 旧 joint 缺四元组 → merge-to-main fail-closed
    jointJson(repo, { dropFourTuple: true })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.errors[0].code, 'joint_four_tuple_missing')
    // 四元组不等（main 已推进而 joint 仍记旧 mainHead）→ mergeBaseDrifted 拒（T17）
    jointJson(repo, { mainHead: base, tip: b.tip })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.equal(r.json.ok, false); assert.equal(r.json.mergeBaseDrifted, true, 'mergeBaseDrifted=true（main 已推进）')
    assert.equal(r.json.errors[0].code, 'merge_four_tuple_mismatch')
    // 正确 joint（四元组全等）→ merge-to-main 线性合入
    jointJson(repo, { mainHead: mHead, tip: b.tip })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true); assert.equal(r.json.merged[0].status, 'merged')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', 'main']), '', 'main 无 merge commit')
    assert.equal(gitStrict(repo.cwd, ['rev-list', '--parents', '-n', '1', 'HEAD']).split(' ').length, 2, '单父提交')
    assert.equal(gitStrict(repo.cwd, ['show', 'HEAD:deliver.txt']), 'delivered')
    // drop --force：打 tag + 删分支 + 删条目
    r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--force', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.json.dropped[0].tag, /^sillyspec-drop-.*-main-\d{8}T\d{6}Z$/)
    assert.equal(gitExec(repo.cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${BR}`]), '', '分支已删')
    assert.equal(JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8')).branches.length, 0)
    // 全程无临时 worktree（只应有我们造的两棵树）
    const wtDirs = readdirSync(join(repo.specBase, '.runtime', 'worktrees')).sort()
    assert.deepEqual(wtDirs, [C1.dir, C2.dir].sort(), '无额外临时 worktree')
    void wt1
  } finally { cleanup(repo) }
})

test('E2E-B（master 默认分支 + 多仓）：branch create → main 推进会拒 merge（mergeBaseDrifted）→ 多仓部分失败 partialMerge；drop 未合入拒删；旧路径不变', () => {
  const repo = initRepo('t2-e2e-master-', 'master')
  const cross = initRepo('t2-e2e-cross-')
  try {
    writeFileSync(join(repo.specBase, 'local.yaml'), 'project: test-proj\nrepos:\n  sillyspec: ' + cross.cwd.replace(/\\/g, '/') + '\n')
    writeParent(repo)
    writeChild(repo, C1)
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.branches.length, 2, '逐仓建分支（main + sillyspec）')
    assert.ok(r.json.branches.every((b) => b.name === BR))
    assert.ok(gitExec(cross.cwd, ['rev-parse', '--verify', `refs/heads/${BR}`]), '跨仓仓内同名分支已建')
    // 集成分支在 main 仓集成一个交付
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    makeChildWorktree(repo, C1, base)
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const tipMain = r.json.commit
    // 未合入 → drop 拒删（--repo main 定向；sillyspec 仓无 integrated 不在此列）
    r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.refused.length, 1)
    assert.ok(gitExec(repo.cwd, ['rev-parse', '--verify', `refs/heads/${BR}`]), '拒删后分支仍在')
    // 多仓部分失败：main 四元组匹配；sillyspec 仓四元组不匹配（integrationTip 故意写错）→ 该仓拒、main 合入 → partialMerge
    const mHead = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    const crossHead = gitStrict(cross.cwd, ['rev-parse', 'HEAD'])
    jointJson(repo, { mainHead: mHead, tip: tipMain, mainHeadSilly: crossHead, extraRepoSha: '0'.repeat(40) })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.equal(r.json.ok, false)
    assert.deepEqual((r.json.partialMerge || []).map((p) => p.repo).sort(), ['main', 'sillyspec'], 'partialMerge 列两仓状态')
    assert.equal(gitStrict(repo.cwd, ['show', 'HEAD:deliver.txt']), 'delivered', '成功仓（main）已合入且不回滚')
    // 旧路径零回归：overlap（无 --against）输出不变
    r = runCli(repo, ['overlap'])
    assert.equal(r.status, 0); assert.match(r.stdout, /无 target-file 声明重叠|个文件被多个活跃变更声明/)
  } finally { cleanup(repo); cleanup(cross) }
})

test('E2E-C（master 默认分支全链路）：branch create → apply --target-branch → sync-base → sync-main → merge-to-main → drop', () => {
  const repo = initRepo('t2-e2e-master-full-', 'master')
  try {
    writeParent(repo)
    writeChild(repo, C1)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.branches[0].name, BR)
    const wt1 = makeChildWorktree(repo, C1, base)
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true)
    const applyCommit = r.json.commit
    assert.equal(gitStrict(repo.cwd, ['rev-parse', `${BR}^`]), base, '集成分支单父提交')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', BR]), '', '集成分支无 merge commit')
    const wt2 = makeChildWorktree(repo, C2, base, { edit: null })
    r = runCli(repo, ['worktree', 'sync-base', C2.dir, '--from', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.merged, true); assert.equal(r.json.codeAvailable, true)
    assert.equal(r.json.syncedFrom.tip, applyCommit)
    // master（默认分支）推进 → sync-main 线性重放
    writeFileSync(join(repo.cwd, 'advance.txt'), 'adv\n'); gitStrict(repo.cwd, ['add', 'advance.txt']); gitStrict(repo.cwd, ['commit', '-qm', 'advance master'])
    const mHead = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true, JSON.stringify(r.json.errors || r.json))
    const b = r.json.branches[0]
    assert.ok(b.behindMain >= 1)
    assert.ok(Array.isArray(b.replayed) && b.replayed.length >= 1, 'sync-main 输出 replayed 在场')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', BR]), '', '重放后无 merge commit')
    assert.equal(gitStrict(repo.cwd, ['merge-base', '--is-ancestor', mHead, b.tip]) === '', true)
    jointJson(repo, { mainHead: mHead, tip: b.tip })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true); assert.equal(r.json.merged[0].status, 'merged')
    assert.equal(gitStrict(repo.cwd, ['rev-parse', '--abbrev-ref', 'HEAD']), 'master')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', 'master']), '', 'master 无 merge commit')
    assert.equal(gitStrict(repo.cwd, ['rev-list', '--parents', '-n', '1', 'HEAD']).split(' ').length, 2, '单父提交')
    assert.equal(gitStrict(repo.cwd, ['show', 'HEAD:deliver.txt']), 'delivered')
    r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--force', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.json.dropped[0].tag, /^sillyspec-drop-.*-main-\d{8}T\d{6}Z$/)
    assert.equal(gitExec(repo.cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${BR}`]), '', '分支已删')
    void wt1; void wt2
  } finally { cleanup(repo) }
})
