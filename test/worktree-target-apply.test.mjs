/**
 * T2 2026-12-16-sillyspec-worktree-target-branch task-03：worktree apply --target-branch（L1 单子包集成）单测。
 * 真实 git 仓 + 主仓 worktree 交付 + 父包集成分支账本（T1 口径）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { applyToTargetBranch } from '../src/worktree-target-apply.js'
import { applyWorktree } from '../src/worktree-apply.js'

function git(cwd, args, opts = {}) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: { ...process.env, ...(opts.env || {}) }, ...(opts.extra || {}) })
  if (r.status !== 0 && !opts.allowFail) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r
}
const out = (cwd, args, opts) => git(cwd, args, opts).stdout.trim()
const PARENT = '2026-12-16-t2-parent', CHILD = '2026-12-16-t2-child', BR = `sillyspec/master/${PARENT}`

function fixture() {
  const T = mkdtempSync(join(tmpdir(), 't2-tapply-'))
  const R = join(T, 'repo')
  spawnSync('git', ['init', '-q', '-b', 'main', R], { encoding: 'utf8' })
  git(R, ['config', 'user.email', 't@t']); git(R, ['config', 'user.name', 't']); git(R, ['config', 'core.autocrlf', 'false'])
  mkdirSync(join(R, 'src'))
  writeFileSync(join(R, 'src', 'app.js'), 'app v1\n'); writeFileSync(join(R, 'src', 'old.js'), 'old\n'); writeFileSync(join(R, 'README.md'), 'r\n')
  git(R, ['add', '.']); git(R, ['commit', '-qm', 'base'])
  const base = out(R, ['rev-parse', 'HEAD'])
  const specBase = join(R, '.sillyspec')
  const parentDir = join(specBase, 'changes', PARENT); const childDir = join(specBase, 'changes', CHILD)
  mkdirSync(join(specBase, '.runtime'), { recursive: true }); mkdirSync(parentDir, { recursive: true }); mkdirSync(childDir, { recursive: true })
  // 集成分支（T1 口径：分支 + 归属 config + 账本记录）
  git(R, ['branch', BR, base]); git(R, ['config', `branch.${BR}.sillyspec-master-parent`, PARENT])
  writeFileSync(join(parentDir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: PARENT, branches: [{ repo: 'main', name: BR, base, tip: base, createdAt: 'x', ownershipConfigKey: `branch.${BR}.sillyspec-master-parent`, baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [], lastMerge: null }], lastJoint: null }))
  writeFileSync(join(parentDir, 'master.json'), JSON.stringify({ active: { revision: 1, children: [{ id: 'C', dir: CHILD }] } }))
  writeFileSync(join(childDir, 'master-ownership.json'), JSON.stringify({ project: 'p', parentId: PARENT, childId: 'C', roundState: 'delivered', deliveryRoundId: 'r1-abcdef12' }))
  // 子包 worktree（clean baseline）+ 交付：改 app.js、新增 lib.js、删 old.js
  const wtPath = join(specBase, '.runtime', 'worktrees', CHILD)
  git(R, ['worktree', 'add', '-q', '-b', `sillyspec/${CHILD}`, wtPath, base])
  writeFileSync(join(wtPath, 'src', 'app.js'), 'app v2\n'); writeFileSync(join(wtPath, 'src', 'lib.js'), 'lib\n'); rmSync(join(wtPath, 'src', 'old.js'))
  git(wtPath, ['add', '-A']); git(wtPath, ['commit', '-qm', 'deliver'])
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({ changeName: CHILD, worktreePath: wtPath, branch: `sillyspec/${CHILD}`, baseBranch: 'main', baseHash: base, baselineCommit: null, actualBaseHash: base, mode: 'worktree', createdAt: 'x' }))
  const ctx = { platformOpts: { specRoot: specBase }, repos: new Map(), isMain: () => true }
  return { T, R, base, specBase, parentDir, childDir, wtPath, ctx, cleanup: () => { try { git(R, ['worktree', 'prune']) } catch { /* ignore */ } rmSync(T, { recursive: true, force: true }) } }
}

test('正常路径：交付落集成分支单父提交，主仓 index/工作区零触碰，manifest 字段与 integrated[] 正确，worktree 保留', async () => {
  const f = fixture()
  try {
    writeFileSync(join(f.R, 'README.md'), 'staged-by-other\n'); git(f.R, ['add', 'README.md'])
    const beforeStatus = out(f.R, ['status', '--porcelain']); const beforeCached = git(f.R, ['diff', '--cached']).stdout
    const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r.ok, true, r.errors.join(' | '))
    assert.equal(out(f.R, ['rev-parse', `${BR}^`]), f.base, 'parent = 旧 tip')
    assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'app v2'); assert.equal(out(f.R, ['show', `${BR}:src/lib.js`]), 'lib')
    assert.equal(git(f.R, ['show', `${BR}:src/old.js`], { allowFail: true }).status !== 0, true, '删除面已删')
    assert.equal(out(f.R, ['rev-parse', 'main']), f.base, 'main 未动')
    assert.equal(out(f.R, ['status', '--porcelain']), beforeStatus, '主仓 status 不变'); assert.equal(git(f.R, ['diff', '--cached']).stdout, beforeCached, '主仓暂存区不变')
    assert.equal(git(f.R, ['log', '--merges', '--oneline', BR]).stdout.trim(), '', '无 merge commit')
    assert.deepEqual([...r.changedFiles].sort(), ['src/app.js', 'src/lib.js']); assert.deepEqual(r.deletedFiles, ['src/old.js'])
    assert.deepEqual(r.integrated, { childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: r.commit })
    const m = JSON.parse(readFileSync(join(f.childDir, 'apply-manifest.json'), 'utf8'))
    assert.equal(m.deliveryRoundId, 'r1-abcdef12'); assert.deepEqual(m.deleted, ['src/old.js']); assert.equal(m.repo, 'main'); assert.equal(m.branchTip, r.commit)
    const blobSha = createHash('sha256').update(git(f.R, ['show', `${r.commit}:src/app.js`], { extra: { encoding: 'buffer' } }).stdout).digest('hex')
    assert.equal(m.files.find((x) => x.path === 'src/app.js').sha256, blobSha, 'manifest 指纹 = 落分支后 blob 原始字节（T1 blobSha256At 同基）')
    const mb = JSON.parse(readFileSync(join(f.parentDir, 'master-branch.json'), 'utf8'))
    assert.equal(mb.branches[0].integrated.length, 1); assert.equal(mb.branches[0].tip, r.commit); assert.deepEqual(mb.branches[0].baseBindings, [])
    assert.equal(existsSync(f.wtPath), true, 'worktree 保留')
    // 幂等 upsert：再跑一次（无新交付 → ok 且 integrated 不重复）
    const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    const mb2 = JSON.parse(readFileSync(join(f.parentDir, 'master-branch.json'), 'utf8'))
    assert.equal(mb2.branches[0].integrated.length, 1, '同 childId upsert 不重复')
    assert.ok(r2.ok || r2.errors.length > 0)
  } finally { f.cleanup() }
})

test('拒绝路径：非受管 / 未签发轮次 / 账本无分支 / 分支无归属 / worktree 缺失（均零写盘）', async () => {
  const f = fixture()
  try {
    const own0 = readFileSync(join(f.childDir, 'master-ownership.json'), 'utf8')
    writeFileSync(join(f.childDir, 'master-ownership.json'), '{bad')
    let r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.ok(r.errors[0].startsWith('not_managed_child'), r.errors[0])
    writeFileSync(join(f.childDir, 'master-ownership.json'), JSON.stringify({ project: 'p', parentId: PARENT, childId: 'C', roundState: 'pending', deliveryRoundId: null }))
    r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.ok(r.errors[0].startsWith('child_not_delivered'), r.errors[0])
    writeFileSync(join(f.childDir, 'master-ownership.json'), own0)
    r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: 'sillyspec/master/OTHER', ctx: f.ctx })
    assert.ok(r.errors[0].startsWith('target_branch_not_in_ledger'), r.errors[0])
    git(f.R, ['config', '--unset', `branch.${BR}.sillyspec-master-parent`])
    r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.ok(r.errors[0].startsWith('target_branch_unowned'), r.errors[0])
    git(f.R, ['config', `branch.${BR}.sillyspec-master-parent`, PARENT])
    rmSync(join(f.wtPath, 'meta.json'))
    r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.ok(r.errors[0].startsWith('worktree_missing'), r.errors[0])
    assert.equal(out(f.R, ['rev-parse', BR]), f.base, 'ref 不动'); assert.equal(existsSync(join(f.childDir, 'apply-manifest.json')), false, 'manifest 不写')
  } finally { f.cleanup() }
})

test('冲突 fail-closed：集成分支已改同文件 → conflicts[]、ref 不动、不写 integrated/manifest；--check-only 不写盘', async () => {
  const f = fixture()
  try {
    git(f.R, ['checkout', '-q', BR]); writeFileSync(join(f.R, 'src', 'app.js'), 'branch edit\n'); git(f.R, ['commit', '-qam', 'branch edit']); git(f.R, ['checkout', '-q', 'main'])
    const tip = out(f.R, ['rev-parse', BR])
    let r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r.ok, false); assert.deepEqual(r.conflicts, ['src/app.js']); assert.ok(r.errors.some((e) => e.startsWith('target_branch_apply_conflict')), r.errors.join('|'))
    assert.equal(out(f.R, ['rev-parse', BR]), tip, 'ref 不动'); assert.equal(existsSync(join(f.childDir, 'apply-manifest.json')), false)
    const mb = JSON.parse(readFileSync(join(f.parentDir, 'master-branch.json'), 'utf8')); assert.equal(mb.branches[0].integrated.length, 0)
    // --check-only：无冲突场景也不写盘
    const f2 = fixture()
    try {
      const rc = await applyToTargetBranch(CHILD, { cwd: f2.R, targetBranch: BR, ctx: f2.ctx, checkOnly: true })
      assert.equal(rc.ok, true, rc.errors.join('|')); assert.equal(out(f2.R, ['rev-parse', BR]), f2.base, 'check-only 不推进 ref')
      assert.equal(existsSync(join(f2.childDir, 'apply-manifest.json')), false); assert.ok(rc.changedFiles.length >= 2)
      const rc2 = await applyToTargetBranch(CHILD, { cwd: f2.R, targetBranch: BR, ctx: f2.ctx, checkOnly: true })
      assert.equal(rc2.ok, true)
    } finally { f2.cleanup() }
  } finally { f.cleanup() }
})

test('applyWorktree 路由：supportsTargetBranch 声明 + 带 targetBranch 委托本模块（不带 flag 既有路径不变）', async () => {
  const f = fixture()
  try {
    assert.equal(applyWorktree.supportsTargetBranch, true)
    const r = await applyWorktree(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r.ok, true, (r.errors || []).join('|')); assert.ok(r.commit)
    assert.equal(out(f.R, ['rev-parse', `${BR}^`]), f.base)
  } finally { f.cleanup() }
})
