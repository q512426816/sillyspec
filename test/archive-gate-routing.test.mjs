/**
 * 2026-12-18-master-worktree-delivery-routing task-07：归档前置门 / 归档就绪度 / execute 收口文案按交付路径分流（真实 git 仓 + 真实 worktree + 手写受管账本）。
 * 覆盖：就绪度 pendingTargetBranch 投影（受管未集成）/ 已集成无 pending / defect routingDefect / ordinary 原探测零回归；
 * runArchiveChain 归档门：受管未集成阻断指路 --target-branch（不出普通 apply 指引）/ --skip-apply 留痕含 managedChild /
 * 已集成放行 / defect 阻断 / ordinary 原「先 apply 再归档」零回归；handleExecuteWorktreeCleanup 收口文案三态（T11 工作树保留）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { buildArchiveReadinessReport } from '../src/run/gates.js'
import { runArchiveChain, handleExecuteWorktreeCleanup } from '../src/run/complete-handlers.js'
import { ProgressManager } from '../src/progress.js'

const DIGEST = 'a'.repeat(64)
const PROJECT = 'root:gate-test'
const PARENT = '2026-12-10-parent'
const CHILD = '2026-12-10-child'
const ROUND = 'r1-abcdef12'
const BR = `sillyspec/master/${PARENT}`

function git(cwd, args) { return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).stdout.trim() }
function gitStrict(cwd, args) { const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`); return r.stdout.trim() }
const cleanup = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows */ } }

function initRepo(prefix = 'gate-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitStrict(cwd, ['init', '-q', '-b', 'main']); gitStrict(cwd, ['config', 'user.email', 'u@t.local']); gitStrict(cwd, ['config', 'user.name', 'u']); gitStrict(cwd, ['config', 'commit.gpgsign', 'false']); gitStrict(cwd, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n'); writeFileSync(join(cwd, 'README.md'), 'init\n'); writeFileSync(join(cwd, 'app.js'), "'use strict'\nmodule.exports.add = (a, b) => a + b\n")
  gitStrict(cwd, ['add', '.']); gitStrict(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec'); mkdirSync(specBase, { recursive: true }); writeFileSync(join(specBase, 'local.yaml'), 'project: gate-test\n')
  return { cwd, specBase }
}
function writeParentLedger(repo, { integrated = [] } = {}) {
  const dir = join(repo.specBase, 'changes', PARENT); mkdirSync(join(dir, 'approvals'), { recursive: true })
  writeFileSync(join(dir, 'master.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, revision: 1, maxSeenRevision: 1, active: { project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, approvalRef: 'approvals/r1.json', items: [], children: [{ id: 'C1', dir: CHILD, required: true, responsibility: 'r', acceptanceRefs: [] }], dependencies: [], contracts: [] }, pending: null, intent: null, history: [] }, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
  writeFileSync(join(dir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect: [], childRepos: { C1: ['main'] } }, null, 2))
  gitStrict(repo.cwd, ['branch', BR, 'main']); gitStrict(repo.cwd, ['config', `branch.${BR}.sillyspec-master-parent`, PARENT])
  const tip = git(repo.cwd, ['rev-parse', BR])
  writeFileSync(join(dir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: PARENT, branches: [{ repo: 'main', name: BR, base: tip, tip, integrated }], lastJoint: null }, null, 2))
  return dir
}
function writeOwnership(repo, { roundState = 'delivered', raw = null } = {}) {
  const d = join(repo.specBase, 'changes', CHILD); mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'master-ownership.json'), raw !== null ? raw : JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: 'C1', publishedRevision: 1, roundSeq: 1, deliveryRoundId: ROUND, roundState, deliveredAt: '2026-12-16T00:00:00.000Z', invalidatedAt: null }, null, 2))
  // 归档链最小工件：plan.md（移动前硬校验）
  writeFileSync(join(d, 'plan.md'), '---\nauthor: t\ncreated_at: 2026-12-16 00:00:00\nplan_level: light\n---\n# 实现计划（Plan）— x\n')
  return d
}
function makeWorktree(repo, name = CHILD, baseRef = BR) {
  const wt = join(repo.specBase, '.runtime', 'worktrees', name); mkdirSync(join(repo.specBase, '.runtime', 'worktrees'), { recursive: true })
  const base = git(repo.cwd, ['rev-parse', baseRef])
  gitStrict(repo.cwd, ['worktree', 'add', '-q', '-b', `sillyspec/${name}`, wt, base])
  writeFileSync(join(wt, 'meta.json'), JSON.stringify({ changeName: name, branch: `sillyspec/${name}`, worktreePath: wt, baseBranch: baseRef, baseHash: base, actualBaseHash: base, baselineCommit: null, baselineHash: null, baselineFiles: [], mode: 'worktree', createdAt: new Date().toISOString() }))
  writeFileSync(join(wt, 'deliver.txt'), 'delivered by C1\n')
  gitStrict(wt, ['add', '--', 'deliver.txt']); gitStrict(wt, ['commit', '-qm', 'deliver'])
  return wt
}
/** 驱动 runArchiveChain：拦截 process.exit 为 SpecialExit，捕获 stderr。 */
async function runArchive(repo, { skipApply = false } = {}) {
  const pm = new ProgressManager({ specDir: repo.specBase }); await pm.init(repo.cwd)
  const srcDir = join(repo.specBase, 'changes', CHILD); const destDir = join(repo.specBase, 'changes', 'archive', CHILD); mkdirSync(join(repo.specBase, 'changes', 'archive'), { recursive: true })
  const origExit = process.exit; const origErr = console.error; const origWarn = console.warn; const errs = []
  let exitCode = null
  process.exit = (c) => { exitCode = c; throw new Error('__EXIT__') }
  console.error = (...a) => { errs.push(a.join(' ')) }; console.warn = (...a) => { errs.push(a.join(' ')) }
  try {
    await runArchiveChain({ pm, cwd: repo.cwd, specBase: repo.specBase, changeName: CHILD, srcDir, destDir, skipApply, skipPlanCheck: true })
  } catch (e) { if (e && e.message !== '__EXIT__') { /* 归档链后续门（非本测试焦点）抛出的异常视为「apply 门已放行」 */ } }
  finally { process.exit = origExit; console.error = origErr; console.warn = origWarn }
  return { exitCode, stderr: errs.join('\n') }
}

// ── buildArchiveReadinessReport ───────────────────────────────────────

test('就绪度：受管未集成 → face 空且 pendingTargetBranch 投影；已集成 → 无 pending；defect → routingDefect；ordinary → 原探测零回归', async () => {
  let repo = initRepo(); writeParentLedger(repo); writeOwnership(repo); makeWorktree(repo); try {
    const r = await buildArchiveReadinessReport({ cwd: repo.cwd, changeName: CHILD, progress: null, specBase: repo.specBase })
    assert.deepEqual(r.face, []); assert.equal(r.pendingTargetBranch.repo, 'main'); assert.equal(r.pendingTargetBranch.name, BR); assert.equal(r.pendingTargetBranch.round, ROUND); assert.equal(r.pendingTargetBranch.readyForApply, true); assert.equal(r.routingDefect, undefined)
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); writeParentLedger(repo, { integrated: [{ childId: 'C1', deliveryRoundId: ROUND, repo: 'main', commit: 'deadbeef', at: '2026-12-16T00:00:00Z' }] }); writeOwnership(repo); makeWorktree(repo); try {
    const r = await buildArchiveReadinessReport({ cwd: repo.cwd, changeName: CHILD, progress: null, specBase: repo.specBase })
    assert.equal(r.pendingTargetBranch, undefined); assert.deepEqual(r.face, [])
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); writeParentLedger(repo); writeOwnership(repo, { raw: '{broken' }); makeWorktree(repo); try {
    const r = await buildArchiveReadinessReport({ cwd: repo.cwd, changeName: CHILD, progress: null, specBase: repo.specBase })
    assert.equal(r.routingDefect.lane, 'defect'); assert.deepEqual(r.face, [])
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); mkdirSync(join(repo.specBase, 'changes', '2026-12-10-plain'), { recursive: true }); makeWorktree(repo, '2026-12-10-plain', 'main'); try {
    const r = await buildArchiveReadinessReport({ cwd: repo.cwd, changeName: '2026-12-10-plain', progress: null, specBase: repo.specBase })
    assert.deepEqual(r.face, ['deliver.txt']); assert.equal(r.pendingTargetBranch, undefined)
  } finally { cleanup(repo.cwd) }
})

// ── runArchiveChain 归档门 ─────────────────────────────────────────────

test('归档门：受管未集成 → exit 1 指路 apply --target-branch（不出普通 apply 指引，worktree 保留）', async () => {
  const repo = initRepo(); writeParentLedger(repo); writeOwnership(repo); const wt = makeWorktree(repo)
  try {
    const r = await runArchive(repo)
    assert.equal(r.exitCode, 1, r.stderr); assert.match(r.stderr, /尚未集成到/); assert.match(r.stderr, /--target-branch/); assert.ok(!/先 apply 再归档: sillyspec worktree apply/.test(r.stderr)); assert.ok(existsSync(wt))
  } finally { cleanup(repo.cwd) }
})

test('归档门：受管已集成 → apply 门放行（归档链继续，后续既有子包证据守卫另判）；--skip-apply 对未集成子包留痕含 managedChild', async () => {
  let repo = initRepo(); writeParentLedger(repo, { integrated: [{ childId: 'C1', deliveryRoundId: ROUND, repo: 'main', commit: 'deadbeef', at: '2026-12-16T00:00:00Z' }] }); writeOwnership(repo); makeWorktree(repo)
  try {
    const r = await runArchive(repo)
    // apply 门放行：阻断（若有）只能来自归档链后续既有的子包交付证据守卫（child_evidence_missing），不得是「尚未集成」
    assert.ok(!/尚未集成到/.test(r.stderr), r.stderr); assert.ok(!/--target-branch/.test(r.stderr))
    if (r.exitCode !== null) assert.match(r.stderr, /child_evidence_missing/, '后续阻断须为既有子包证据守卫：' + r.stderr)
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); writeParentLedger(repo); writeOwnership(repo); makeWorktree(repo)
  try {
    const r = await runArchive(repo, { skipApply: true })
    // apply 门按 --skip-apply 放行（后续既有子包证据守卫可另行阻断）
    assert.match(r.stderr, /--skip-apply 跳过受管子包未集成检查/)
    assert.ok(!/尚未集成到 .*——归档会清理/.test(r.stderr), 'apply 门不得再以未集成阻断')
    const rec = JSON.parse(readFileSync(join(repo.specBase, 'changes', CHILD, 'skip-apply.record.json'), 'utf8'))
    assert.equal(rec.managedChild.childId, 'C1'); assert.equal(rec.managedChild.targetBranch, BR)
  } finally { cleanup(repo.cwd) }
})

test('归档门：defect（ownership 损坏）→ exit 1 指路人工核实；ordinary 有未 apply 面 → 原「先 apply 再归档」零回归', async () => {
  let repo = initRepo(); writeParentLedger(repo); writeOwnership(repo, { raw: '{broken' }); makeWorktree(repo)
  try {
    const r = await runArchive(repo)
    assert.equal(r.exitCode, 1, r.stderr); assert.match(r.stderr, /受管关系\/交付目标账本异常/); assert.match(r.stderr, /child_ownership_corrupted/); assert.ok(!/--target-branch/.test(r.stderr))
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); const d = join(repo.specBase, 'changes', '2026-12-10-plain'); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'plan.md'), '---\nauthor: t\ncreated_at: 2026-12-16 00:00:00\n---\n# x\n'); makeWorktree(repo, '2026-12-10-plain', 'main')
  try {
    const pm = new ProgressManager({ specDir: repo.specBase }); await pm.init(repo.cwd)
    const destDir = join(repo.specBase, 'changes', 'archive', '2026-12-10-plain'); mkdirSync(join(repo.specBase, 'changes', 'archive'), { recursive: true })
    const origExit = process.exit; const origErr = console.error; const errs = []; let exitCode = null
    process.exit = (c) => { exitCode = c; throw new Error('__EXIT__') }; console.error = (...a) => errs.push(a.join(' '))
    try { await runArchiveChain({ pm, cwd: repo.cwd, specBase: repo.specBase, changeName: '2026-12-10-plain', srcDir: d, destDir, skipPlanCheck: true }) }
    catch (e) { if (e && e.message !== '__EXIT__') { /* 后续门异常忽略 */ } }
    finally { process.exit = origExit; console.error = origErr }
    assert.equal(exitCode, 1, errs.join('\n')); assert.match(errs.join('\n'), /先 apply 再归档: sillyspec worktree apply 2026-12-10-plain/)
  } finally { cleanup(repo.cwd) }
})

// ── execute 收口文案（handleExecuteWorktreeCleanup，T11 工作树保留）────────

test('execute 收口：受管未集成子包 worktree 保留且「下一步」指路目标分支预检（非普通 apply）；invalidated 指路签发轮次', async () => {
  for (const [state, re] of [['delivered', /--target-branch .* --check-only --json/], ['invalidated', /禁止 apply 与 cleanup/]]) {
    const repo = initRepo(); writeParentLedger(repo); writeOwnership(repo, { roundState: state }); const wt = makeWorktree(repo)
    try {
      const origLog = console.log; const logs = []
      console.log = (...a) => logs.push(a.join(' '))
      try { await handleExecuteWorktreeCleanup({ stageName: 'execute', changeName: CHILD, cwd: repo.cwd }) } finally { console.log = origLog }
      const out = logs.join('\n')
      assert.match(out, /pending apply/, state); assert.match(out, re, state); assert.ok(existsSync(wt), state + ' 工作树保留')
      if (state === 'delivered') assert.ok(!/下一步: sillyspec worktree apply 2026-12-10-child$/.test(out.trim().split('\n').at(-1)))
    } finally { cleanup(repo.cwd) }
  }
})

// ── 对抗审查返修（task-12，A/B 共同 P2）：平台指针 specRoot 在仓外时归档门口径与守卫一致 ──

test('归档门（平台模式）：.sillyspec-platform.json 指针 specRoot 指向仓外目录——受管未集成仍阻断（修复前判 ordinary 假清洁放行）', async () => {
  const repo = initRepo(); const external = mkdtempSync(join(tmpdir(), 'gate-ext-'))
  try {
    // 受管账本落在外部 specRoot（仓内 .sillyspec 无账本，仅指针）
    const ext = { specBase: join(external, '.sillyspec'), cwd: repo.cwd }
    mkdirSync(ext.specBase, { recursive: true })
    writeParentLedger(ext); writeOwnership(ext); const wt = makeWorktree(repo)   // worktree 仍在仓内 .runtime（与 P3 实态同款）
    writeFileSync(join(repo.cwd, '.sillyspec-platform.json'), JSON.stringify({ specRoot: ext.specBase }))
    const pm = new ProgressManager({ specDir: repo.specBase }); await pm.init(repo.cwd)
    const srcDir = join(repo.specBase, 'changes', CHILD); mkdirSync(srcDir, { recursive: true }); writeFileSync(join(srcDir, 'plan.md'), '---\nauthor: t\n---\n# x\n')
    const destDir = join(repo.specBase, 'changes', 'archive', CHILD); mkdirSync(join(repo.specBase, 'changes', 'archive'), { recursive: true })
    const origExit = process.exit; const origErr = console.error; const origWarn = console.warn; const errs = []; let exitCode = null
    process.exit = (c) => { exitCode = c; throw new Error('__EXIT__') }
    console.error = (...a) => errs.push(a.join(' ')); console.warn = (...a) => errs.push(a.join(' '))
    try {
      // runArchiveChain 调用方（archiveChangeDirectory）在平台模式传入 specRoot；此处显式传外部 specBase 模拟同款
      await runArchiveChain({ pm, cwd: repo.cwd, specBase: ext.specBase, changeName: CHILD, srcDir, destDir, skipPlanCheck: true })
    } catch (e) { if (e && e.message !== '__EXIT__') { /* 后续门异常忽略 */ } }
    finally { process.exit = origExit; console.error = origErr; console.warn = origWarn }
    assert.equal(exitCode, 1, '受管未集成归档阻断（非 ordinary 假清洁放行）: ' + errs.join(' | ').slice(0, 300))
    assert.match(errs.join('\n'), /尚未集成到/); assert.match(errs.join('\n'), /--target-branch/); assert.ok(existsSync(wt))
  } finally { cleanup(repo.cwd); cleanup(external) }
})

test('归档门：defect + --skip-apply 留痕（warn + skip-apply.record.json 含 routingDefect），与 integration_branch/ordinary 同款', async () => {
  const repo = initRepo(); writeParentLedger(repo); writeOwnership(repo, { raw: '{broken' }); makeWorktree(repo)
  try {
    const pm = new ProgressManager({ specDir: repo.specBase }); await pm.init(repo.cwd)
    const srcDir = join(repo.specBase, 'changes', CHILD); const destDir = join(repo.specBase, 'changes', 'archive', CHILD); mkdirSync(join(repo.specBase, 'changes', 'archive'), { recursive: true })
    const origExit = process.exit; const origErr = console.error; const origWarn = console.warn; const errs = []
    process.exit = (c) => { throw new Error('__EXIT__') }
    console.error = (...a) => errs.push(a.join(' ')); console.warn = (...a) => errs.push(a.join(' '))
    try { await runArchiveChain({ pm, cwd: repo.cwd, specBase: repo.specBase, changeName: CHILD, srcDir, destDir, skipApply: true, skipPlanCheck: true }) }
    catch (e) { if (e && e.message !== '__EXIT__') { /* 后续门 */ } }
    finally { process.exit = origExit; console.error = origErr; console.warn = origWarn }
    assert.match(errs.join('\n'), /--skip-apply 跳过受管关系异常检查/)
    const rec = JSON.parse(readFileSync(join(srcDir, 'skip-apply.record.json'), 'utf8'))
    assert.deepEqual(rec.routingDefect, ['child_ownership_corrupted']); assert.equal(rec.managedChild.childId, null)
  } finally { cleanup(repo.cwd) }
})
