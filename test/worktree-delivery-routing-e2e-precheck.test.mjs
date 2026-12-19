/**
 * 2026-12-18-master-worktree-delivery-routing task-11：E2E T09-T12（隔离 git 仓 + 真实 CLI）。
 * T09 预检冲突升级 BLOCKED / tip 漂移 precondition_tip_mismatch / 轮次漂移 precondition_round_mismatch（锁内重验）——均零写入；
 * T05 27000+ 行（测试 ~15000 + .gitattributes 标记生成物 ~3000 + 其他）经正式 `apply --target-branch --expect-tip --expect-round` 交付：
 *     integrated[] 新增同轮记录、回执 commit == rev-parse、git log 含交付提交、scale 四类且 sources 含 attributes；
 * T10 同场景 main HEAD / 主仓工作区 / 暂存区与运行前一致；
 * T11 execute 恢复渲染不触发 cleanup（收口保留由 archive-gate-routing 真实 handleExecuteWorktreeCleanup 用例覆盖）；
 * T12 脱敏 P3 形态账本副本 fixture（test/fixtures/master-ledger-snapshot/，目录名通用化不含平台仓路径——规则 00）判
 *     integration_branch / invalidated / readyForApply=false / alreadyIntegrated=false / targetBranch.repo=main。
 * 真实平台 P3 只读对照由主代理在 execute 期手动探针产出证据（不进测试代码）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, cpSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolveDeliveryRouting, classifyChangeScale } from '../src/worktree-delivery-routing.js'
import { initChange, seedStage, runCLI } from './_cli-step-harness.mjs'
import { ProgressManager } from '../src/progress.js'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const FIXTURE = fileURLToPath(new URL('./fixtures/master-ledger-snapshot/', import.meta.url))
const DIGEST = 'a'.repeat(64)
const PROJECT = 'root:e2e-precheck'
const PARENT = '2026-12-10-parent'
const CHILD = '2026-12-10-child'
const ROUND = 'r1-abcdef12'
const BR = `sillyspec/master/${PARENT}`

function git(cwd, args) { return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).stdout.trim() }
function gitStrict(cwd, args) { const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`); return r.stdout.trim() }
const cleanup = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows */ } }
function cli(cwd, args) {
  const r = spawnSync(process.execPath, [CLI, '--dir', cwd, ...args], { cwd, encoding: 'utf8', timeout: 180000, env: { ...process.env, SILLYSPEC_SESSION_ID: 'routing-e2e-precheck', SILLYSPEC_WATCHER: '0', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' } })
  return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), json: (() => { try { return JSON.parse(r.stdout) } catch { return null } })() }
}
function initRepo(prefix = 'e2e-pc-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitStrict(cwd, ['init', '-q', '-b', 'main']); gitStrict(cwd, ['config', 'user.email', 'u@t.local']); gitStrict(cwd, ['config', 'user.name', 'u']); gitStrict(cwd, ['config', 'commit.gpgsign', 'false']); gitStrict(cwd, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n'); writeFileSync(join(cwd, 'README.md'), 'init\n'); writeFileSync(join(cwd, 'app.js'), "'use strict'\nmodule.exports.add = (a, b) => a + b\n")
  gitStrict(cwd, ['add', '.']); gitStrict(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec'); mkdirSync(specBase, { recursive: true }); writeFileSync(join(specBase, 'local.yaml'), 'project: e2e-precheck\n')
  return { cwd, specBase }
}
function writeParent(repo) {
  const dir = join(repo.specBase, 'changes', PARENT); mkdirSync(join(dir, 'approvals'), { recursive: true })
  writeFileSync(join(dir, 'master.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, revision: 1, maxSeenRevision: 1, active: { project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, approvalRef: 'approvals/r1.json', items: [], children: [{ id: 'C1', dir: CHILD, required: true, responsibility: 'r', acceptanceRefs: [] }], dependencies: [], contracts: [] }, pending: null, intent: null, history: [] }, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
  writeFileSync(join(dir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect: [], childRepos: { C1: ['main'] } }, null, 2))
  gitStrict(repo.cwd, ['branch', BR, 'main']); gitStrict(repo.cwd, ['config', `branch.${BR}.sillyspec-master-parent`, PARENT])
  const tip = git(repo.cwd, ['rev-parse', BR])
  writeFileSync(join(dir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: PARENT, branches: [{ repo: 'main', name: BR, base: tip, tip, integrated: [] }], lastJoint: null }, null, 2))
  return dir
}
function writeOwnership(repo, { roundState = 'delivered', round = ROUND, roundSeq = 1 } = {}) {
  const d = join(repo.specBase, 'changes', CHILD); mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: 'C1', publishedRevision: 1, roundSeq, deliveryRoundId: round, roundState, deliveredAt: '2026-12-16T00:00:00.000Z', invalidatedAt: null }, null, 2))
  return d
}
/** 真实 worktree：可选生成大量测试/生成物/其他文件（T05 规模形态）。 */
function makeWorktree(repo, { name = CHILD, baseRef = BR, big = false, siblingConflict = false } = {}) {
  const wt = join(repo.specBase, '.runtime', 'worktrees', name); mkdirSync(join(repo.specBase, '.runtime', 'worktrees'), { recursive: true })
  const base = git(repo.cwd, ['rev-parse', baseRef])
  gitStrict(repo.cwd, ['worktree', 'add', '-q', '-b', `sillyspec/${name}`, wt, base])
  writeFileSync(join(wt, 'meta.json'), JSON.stringify({ changeName: name, branch: `sillyspec/${name}`, worktreePath: wt, baseBranch: baseRef, baseHash: base, actualBaseHash: base, baselineCommit: null, baselineHash: null, baselineFiles: [], mode: 'worktree', createdAt: new Date().toISOString() }))
  const files = []
  writeFileSync(join(wt, 'deliver.txt'), siblingConflict ? 'child line1\nchild line2\nchild line3\nchild line4\n' : 'delivered by C1\n'); files.push('deliver.txt')
  if (big) {
    mkdirSync(join(wt, 'tests'), { recursive: true }); mkdirSync(join(wt, 'gen'), { recursive: true }); mkdirSync(join(wt, 'src'), { recursive: true })
    const bulk = (n, prefix) => Array.from({ length: n }, (_, i) => `${prefix}${i} = ${i}`).join('\n') + '\n'
    for (let i = 0; i < 5; i++) { writeFileSync(join(wt, 'tests', `t${i}.test.js`), bulk(3000, `assert_${i}_`)); files.push(`tests/t${i}.test.js`) }     // 15000 行测试
    for (let i = 0; i < 3; i++) { writeFileSync(join(wt, 'gen', `openapi-${i}.json`), bulk(1000, `"k${i}_"`)); files.push(`gen/openapi-${i}.json`) }  // 3000 行生成物
    for (let i = 0; i < 5; i++) { writeFileSync(join(wt, 'src', `m${i}.js`), bulk(2000, `export const v${i}_`)); files.push(`src/m${i}.js`) }          // 10000 行其他
    writeFileSync(join(wt, '.gitattributes'), 'gen/** linguist-generated\n'); files.push('.gitattributes')
  }
  gitStrict(wt, ['add', '--', ...files]); gitStrict(wt, ['commit', '-qm', `deliver by ${name}`])
  return wt
}
const snapshotMain = (cwd) => ({ head: git(cwd, ['rev-parse', 'HEAD']), porcelain: git(cwd, ['status', '--porcelain']), staged: git(cwd, ['diff', '--cached', '--name-only']), deliver: existsSync(join(cwd, 'deliver.txt')) })

// ── T09 ───────────────────────────────────────────────────────────────

test('T09-a 预检冲突：兄弟先集成改同文件 → assess --json deliveryTarget.precheck.conflicts 非空、decision BLOCKED、主仓零变化（探针不落盘）', () => {
  const repo = initRepo(); writeParent(repo); writeOwnership(repo); makeWorktree(repo, { siblingConflict: true })
  try {
    const sib = join(repo.specBase, '.runtime', 'worktrees', 'sib'); gitStrict(repo.cwd, ['worktree', 'add', '-q', sib, BR])
    writeFileSync(join(sib, 'deliver.txt'), 'sib line1\nsib line2\nsib line3\nsib line4\n'); gitStrict(sib, ['add', '--', 'deliver.txt']); gitStrict(sib, ['commit', '-qm', 'sib integrate'])
    const before = snapshotMain(repo.cwd)
    const r = cli(repo.cwd, ['worktree', 'assess', CHILD, '--json'])
    assert.equal(r.status, 1, r.out); assert.equal(r.json.decision, 'BLOCKED'); assert.equal(r.json.deliveryTarget.precheck.ok, false)
    assert.ok(r.json.deliveryTarget.precheck.conflicts.includes('deliver.txt'))
    assert.deepEqual(snapshotMain(repo.cwd), before, '3way 探针在临时 worktree 内执行，主仓 index/工作区零触碰')
  } finally { cleanup(repo.cwd) }
})

test('T09-b/c tip 漂移 → precondition_tip_mismatch；轮次漂移（锁内重验）→ precondition_round_mismatch；均零写入', () => {
  // tip 漂移
  let repo = initRepo(); writeParent(repo); writeOwnership(repo); makeWorktree(repo)
  try {
    const tip = git(repo.cwd, ['rev-parse', BR])
    // 非检出分支推进：commit-tree 造新提交后 update-ref（不动 main 检出树）
    const treeSha = gitStrict(repo.cwd, ['rev-parse', `${BR}^{tree}`])
    const commitSha = gitStrict(repo.cwd, ['commit-tree', treeSha, '-p', BR, '-m', 'branch advanced'])
    gitStrict(repo.cwd, ['update-ref', `refs/heads/${BR}`, commitSha])
    const r = cli(repo.cwd, ['worktree', 'apply', CHILD, '--target-branch', BR, '--repo', 'main', '--expect-tip', tip, '--expect-round', ROUND, '--json'])
    assert.equal(r.status, 1, r.out); assert.equal(r.json.error, 'precondition_tip_mismatch'); assert.equal(r.json.ok, false)
    assert.equal(git(repo.cwd, ['rev-parse', BR]), commitSha, '集成分支未再推进（零写入）')
    assert.equal(JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8')).branches[0].integrated.length, 0, '账本零写入')
  } finally { cleanup(repo.cwd) }
  // 轮次漂移：ownership 已签发新轮 r2，apply 带旧轮 r1
  repo = initRepo(); writeParent(repo); writeOwnership(repo, { round: 'r2-11112222', roundSeq: 2 }); makeWorktree(repo)
  try {
    const tip = git(repo.cwd, ['rev-parse', BR])
    const r = cli(repo.cwd, ['worktree', 'apply', CHILD, '--target-branch', BR, '--repo', 'main', '--expect-tip', tip, '--expect-round', ROUND, '--json'])
    assert.equal(r.status, 1, r.out); assert.equal(r.json.error, 'precondition_round_mismatch'); assert.equal(r.json.ok, false)
    assert.equal(git(repo.cwd, ['rev-parse', BR]), tip, '集成分支未推进（零写入）')
  } finally { cleanup(repo.cwd) }
})

// ── T05 / T10 ─────────────────────────────────────────────────────────

test('T05+T10 27000+ 行含测试/生成物：正式 apply --target-branch 成功，integrated[]/回执/Git 三方一致；main 与主仓工作区/暂存区不受影响', async () => {
  const repo = initRepo(); writeParent(repo); writeOwnership(repo); const wt = makeWorktree(repo, { big: true })
  try {
    const numstat = git(wt, ['diff', '--numstat', '--no-renames', git(wt, ['rev-parse', BR])])
    const total = numstat.split('\n').reduce((a, l) => { const [x, y] = l.split('\t'); return a + (parseInt(x, 10) || 0) + (parseInt(y, 10) || 0) }, 0)
    assert.ok(total > 27000, `规模 ${total} 应 >27000`)
    const scale = classifyChangeScale({ worktreePath: wt, diffBase: git(wt, ['rev-parse', BR]), meta: null, scalePolicy: { testPatterns: [], generatedPatterns: [] } })
    assert.equal(scale.files, 15, 'deliver + 5 tests + 3 gen + 5 src + .gitattributes')
    assert.ok(scale.sources.includes('attributes'), 'sources 含 attributes（.gitattributes linguist-generated）')
    assert.ok(scale.generated.additions >= 3000 && scale.generated.files === 3, '生成物 3 文件经属性识别')
    assert.ok(scale.other.additions >= 10000, '其余文本归 other（仓中有依据）')
    const mainBefore = snapshotMain(repo.cwd); const tipBefore = git(repo.cwd, ['rev-parse', BR])
    const r = cli(repo.cwd, ['worktree', 'apply', CHILD, '--target-branch', BR, '--repo', 'main', '--expect-tip', tipBefore, '--expect-round', ROUND, '--json'])
    assert.equal(r.status, 0, r.out); assert.equal(r.json.ok, true); assert.equal(r.json.error ?? null, null, '成功回执无 error 码')
    const tipAfter = git(repo.cwd, ['rev-parse', BR]); assert.notEqual(tipAfter, tipBefore, '集成分支推进')
    assert.equal(r.json.commit, tipAfter, '回执 commit == 实际 tip')
    const mb = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
    const rec = mb.branches[0].integrated.find((i) => i.childId === 'C1' && i.deliveryRoundId === ROUND)
    assert.ok(rec, 'integrated[] 新增同轮记录'); assert.equal(rec.repo, 'main'); assert.equal(rec.commit, tipAfter)
    assert.match(git(repo.cwd, ['log', '-1', '--format=%s', BR]), new RegExp(`C1 L1 integrate → .*${ROUND}.*${CHILD}`), 'git log 含 L1 集成提交消息')
    assert.deepEqual(snapshotMain(repo.cwd), mainBefore, 'main HEAD / 主仓工作区 / 暂存区不受影响')
    assert.equal(git(repo.cwd, ['rev-parse', 'main']), mainBefore.head, 'main 未推进')
    // 幂等：同轮次重复 apply 零 git
    const again = cli(repo.cwd, ['worktree', 'apply', CHILD, '--target-branch', BR, '--repo', 'main', '--expect-tip', tipAfter, '--expect-round', ROUND, '--json'])
    assert.equal(again.json.ok, true); assert.equal(again.json.noop, 'already_integrated', '同轮次幂等早退'); assert.equal(git(repo.cwd, ['rev-parse', BR]), tipAfter, '幂等零 git')
  } finally { cleanup(repo.cwd) }
})

// ── T11 ───────────────────────────────────────────────────────────────

test('T11 execute 恢复渲染不触发 cleanup（未交付受管工作树保留）；收口保留由 archive-gate-routing 真实 handleExecuteWorktreeCleanup 覆盖', async () => {
  const repo = initRepo(); writeParent(repo); writeOwnership(repo); const wt = makeWorktree(repo)
  try {
    // 最小变更目录（execute 阶段 in-progress，步 1 completed 其余 pending）驱动真实 `run execute` 渲染
    const cd = join(repo.specBase, 'changes', CHILD)
    for (const f of ['proposal.md', 'design.md', 'requirements.md', 'plan.md', 'tasks.md']) writeFileSync(join(cd, f), '---\nauthor: t\ncreated_at: 2026-12-16 00:00:00\n---\n# x\n')
    const pm = new ProgressManager({ specDir: repo.specBase }); await pm.init(repo.cwd); await initChange(repo.cwd, repo.specBase, CHILD)
    // 先渲染一次让阶段机种入 execute 真实步名，再回拨为「步 1 completed 其余 pending」模拟恢复态
    const first = runCLI(['run', 'execute', '--change', CHILD], { cwd: repo.cwd })
    assert.equal(first.status, 0, String(first.combined || '').slice(-400))
    const realSteps = (await pm.read(repo.cwd, CHILD)).stages.execute.steps
    assert.ok(realSteps.length >= 3, 'execute 步骤已种')
    await seedStage(pm, repo.cwd, CHILD, 'execute', realSteps.map((s, i) => ({ name: s.name, status: i === 0 ? 'completed' : 'pending' })), 'in-progress')
    const r = runCLI(['run', 'execute', '--change', CHILD], { cwd: repo.cwd })
    assert.equal(r.status, 0, String(r.combined || '').slice(-400))
    assert.ok(existsSync(wt), '渲染不清理 worktree'); assert.ok(!/cleaned|force-cleaned/.test(String(r.combined || '')), '无 cleanup 动作')
    // 重渲染（恢复）再次确认
    const r2 = runCLI(['run', 'execute', '--change', CHILD], { cwd: repo.cwd })
    assert.equal(r2.status, 0); assert.ok(existsSync(wt))
  } finally { cleanup(repo.cwd) }
})

// ── T12 ───────────────────────────────────────────────────────────────

test('T12 脱敏 P3 形态账本副本：integration_branch / invalidated / readyForApply=false / alreadyIntegrated=false / targetBranch.repo=main（兄弟 P2 已集成不影响本包）', () => {
  const repo = initRepo('e2e-fx-')
  try {
    // 复制 fixture 到临时 specBase 对应目录（父包目录名与 fixture 一致；集成分支物理在场）
    const parentDir = join(repo.specBase, 'changes', '2026-12-10-fixture-parent'); mkdirSync(join(parentDir, 'approvals'), { recursive: true })
    // fixture 文件为脱敏快照名，落到临时 specBase 时按真实账本名（master-repos.json / master-branch.json）
    writeFileSync(join(parentDir, 'master-repos.json'), readFileSync(join(FIXTURE, 'repos.json')))
    writeFileSync(join(parentDir, 'master-branch.json'), readFileSync(join(FIXTURE, 'branch.json')))
    writeFileSync(join(parentDir, 'master.json'), JSON.stringify({ schemaVersion: 1, project: 'root:fixture', parentId: '2026-12-10-fixture-parent', revision: 1, maxSeenRevision: 1, active: { project: 'root:fixture', parentId: '2026-12-10-fixture-parent', revision: 1, digest: DIGEST, approvalRef: 'approvals/r1.json', items: [], children: [{ id: 'P3', dir: CHILD, required: true, responsibility: 'r', acceptanceRefs: [] }, { id: 'P2', dir: '2026-12-10-sibling', required: true, responsibility: 'r', acceptanceRefs: [] }], dependencies: [], contracts: [] }, pending: null, intent: null, history: [] }, null, 2))
    writeFileSync(join(parentDir, 'approvals', 'r1.json'), JSON.stringify({ project: 'root:fixture', parentId: '2026-12-10-fixture-parent', revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
    const childDir = join(repo.specBase, 'changes', CHILD); mkdirSync(childDir, { recursive: true })
    writeFileSync(join(childDir, 'master-ownership.json'), readFileSync(join(FIXTURE, 'ownership.json')))
    gitStrict(repo.cwd, ['branch', 'sillyspec/master/2026-12-10-fixture-parent', 'main'])
    const r = resolveDeliveryRouting({ specBase: repo.specBase, cwd: repo.cwd, changeName: CHILD })
    assert.equal(r.lane, 'integration_branch'); assert.equal(r.childId, 'P3'); assert.equal(r.roundState, 'invalidated')
    assert.equal(r.readyForApply, false); assert.equal(r.alreadyIntegrated, false, '兄弟 P2 的 integrated 记录不算本包')
    assert.equal(r.targetBranch.repo, 'main'); assert.equal(r.targetBranch.name, 'sillyspec/master/2026-12-10-fixture-parent')
    assert.equal(r.deliveryRoundId, 'r1-abcdef12'); assert.equal(r.nextCommand, null, 'invalidated 不产预检命令')
    assert.match(r.next, /invalidated/)
    // fixture 不含任何平台仓路径（规则 00）
    for (const f of ['ownership.json', 'repos.json', 'branch.json']) assert.ok(!/multi-agent-platform|IdeaProjects/.test(readFileSync(join(FIXTURE, f), 'utf8')), f)
  } finally { cleanup(repo.cwd) }
})
