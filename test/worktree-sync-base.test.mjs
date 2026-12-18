/**
 * T2 2026-12-16-sillyspec-worktree-target-branch task-05：WorktreeManager.syncBase 单测
 * （D-006@v1 / 父包 D-026@v1 / D-017@v1）。
 * 真实 git 仓：clean-baseline 下游树 + 集成分支账本（master-branch.json）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WorktreeManager } from '../src/worktree.js'

function git(cwd, args, opts = {}) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', ...opts })
  if (r.status !== 0 && !opts.allowFail) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r
}
const out = (cwd, args, opts) => git(cwd, args, opts).stdout.trim()
const PARENT = '2026-12-16-t2-parent', CHILD = '2026-12-16-t2-child', BR = `sillyspec/master/${PARENT}`

function fixture() {
  const T = mkdtempSync(join(tmpdir(), 't2-syncbase-'))
  const R = join(T, 'repo')
  spawnSync('git', ['init', '-q', '-b', 'main', R], { encoding: 'utf8' })
  git(R, ['config', 'user.email', 't@t']); git(R, ['config', 'user.name', 't']); git(R, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(R, 'f.txt'), 'v0\n'); writeFileSync(join(R, 'g.txt'), 'g0\n')
  git(R, ['add', '.']); git(R, ['commit', '-qm', 'base'])
  const base = out(R, ['rev-parse', 'HEAD'])
  git(R, ['branch', BR, base]); git(R, ['config', `branch.${BR}.sillyspec-master-parent`, PARENT])
  const specBase = join(R, '.sillyspec')
  const parentDir = join(specBase, 'changes', PARENT); mkdirSync(parentDir, { recursive: true })
  writeFileSync(join(parentDir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: PARENT, branches: [{ repo: 'main', name: BR, base, tip: base, createdAt: 'x', ownershipConfigKey: `branch.${BR}.sillyspec-master-parent`, baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [], lastMerge: null }], lastJoint: null }))
  const wtPath = join(specBase, '.runtime', 'worktrees', CHILD)
  mkdirSync(join(specBase, '.runtime', 'worktrees'), { recursive: true })
  git(R, ['worktree', 'add', '-q', '-b', `sillyspec/${CHILD}`, wtPath, base])
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    changeName: CHILD, branch: `sillyspec/${CHILD}`, worktreePath: wtPath,
    baseBranch: 'main', baseHash: base, actualBaseHash: base, baselineCommit: null, baselineHash: null, baselineFiles: [],
    mode: 'worktree', createdAt: 'x',
  }))
  const wm = new WorktreeManager({ cwd: R })
  const readMeta = () => JSON.parse(readFileSync(join(wtPath, 'meta.json'), 'utf8'))
  /** 在集成分支上造提交（切 main 仓 checkout 后回来）。 */
  const commitOnBranch = (files, message) => {
    git(R, ['checkout', '-q', BR])
    for (const [p, c] of Object.entries(files)) writeFileSync(join(R, p), c)
    git(R, ['add', '--', ...Object.keys(files)]); git(R, ['commit', '-qm', message])
    const tip = out(R, ['rev-parse', 'HEAD'])
    git(R, ['checkout', '-q', 'main'])
    return tip
  }
  return { T, R, base, wtPath, wm, readMeta, commitOnBranch, cleanup: () => { try { git(R, ['worktree', 'prune']) } catch { /* ignore */ } rmSync(T, { recursive: true, force: true }) } }
}

test('sync-base 正常：树内 merge 集成分支 → base 推进到 tip、记 syncedFrom（覆盖最新）、codeAvailable:true、PRE 校验通过', () => {
  const f = fixture()
  try {
    const tip1 = f.commitOnBranch({ 'b.txt': 'from-integration\n' }, 'I1')
    const r1 = f.wm.syncBase(CHILD, { from: BR })
    assert.equal(r1.merged, true); assert.deepEqual(r1.conflicts, []); assert.equal(r1.codeAvailable, true)
    assert.deepEqual(r1.syncedFrom, { branch: BR, tip: tip1, at: r1.syncedFrom.at })
    assert.ok(r1.syncedFrom.at)
    const m1 = f.readMeta()
    assert.equal(m1.baseBranch, BR); assert.equal(m1.baseHash, tip1); assert.equal(m1.actualBaseHash, out(f.wtPath, ['rev-parse', 'HEAD']))
    assert.equal(m1.baselineCommit, null, 'clean baseline 标记保留')
    assert.equal(out(f.wtPath, ['show', 'HEAD:b.txt']), 'from-integration', '树内已含上游交付')
    // 二次 sync-base：新提交 → syncedFrom 覆盖为最新
    const tip2 = f.commitOnBranch({ 'c.txt': 'I2\n' }, 'I2')
    const r2 = f.wm.syncBase(CHILD, { from: BR })
    assert.equal(r2.merged, true); assert.equal(r2.syncedFrom.tip, tip2)
    const m2 = f.readMeta(); assert.equal(m2.baseHash, tip2); assert.equal(m2.syncedFrom.tip, tip2)
    assert.equal(out(f.wtPath, ['show', 'HEAD:c.txt']), 'I2')
  } finally { f.cleanup() }
})

test('sync-base 前置拒绝：baselineCommit 非 null → sync_base_not_clean_baseline；--from 非命名空间/未命中账本 → 拒绝且零改动', () => {
  const f = fixture()
  try {
    assert.throws(() => f.wm.syncBase(CHILD, { from: 'main' }), (e) => e.code === 'sync_base_from_invalid')
    assert.throws(() => f.wm.syncBase(CHILD, { from: 'sillyspec/master/UNKNOWN' }), (e) => e.code === 'sync_base_from_not_in_ledger')
    const meta = f.readMeta(); meta.baselineCommit = f.base
    writeFileSync(join(f.wtPath, 'meta.json'), JSON.stringify(meta))
    assert.throws(() => f.wm.syncBase(CHILD, { from: BR }), (e) => e.code === 'sync_base_not_clean_baseline')
    assert.notEqual(out(f.wtPath, ['rev-parse', 'HEAD']), undefined)
    assert.equal(f.readMeta().baselineCommit, f.base, '拒绝零改动')
  } finally { f.cleanup() }
})

test('sync-base 冲突 fail-closed：保留现场（不自动 abort）、返回 conflicts[]、meta 不更新', () => {
  const f = fixture()
  try {
    // 下游树改 f.txt 并提交
    writeFileSync(join(f.wtPath, 'f.txt'), 'child-version\n')
    git(f.wtPath, ['add', 'f.txt']); git(f.wtPath, ['commit', '-qm', 'child edit'])
    // 集成分支同文件同区域改动
    f.commitOnBranch({ 'f.txt': 'integration-version\n' }, 'I conflict')
    const r = f.wm.syncBase(CHILD, { from: BR })
    assert.equal(r.merged, false); assert.deepEqual(r.conflicts, ['f.txt'])
    const st = out(f.wtPath, ['status', '--porcelain'])
    assert.ok(st.split('\n').some((l) => /^UU f\.txt/.test(l)), '冲突现场保留（UU f.txt）: ' + st)
    assert.ok(execFileQ(f.wtPath, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']), 'MERGE_HEAD 仍在（未自动 abort）')
    const m = f.readMeta(); assert.equal(m.baseHash, f.base, '冲突不改 meta 基线'); assert.equal(m.syncedFrom, undefined)
    // 手动 abort 恢复
    git(f.wtPath, ['merge', '--abort'])
  } finally { f.cleanup() }
})

function execFileQ(cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : ''
}

test('task-10 sync-base 仓库二元组与 expectTip 前置条件', () => {
  const f = fixture()
  try {
    const tip = f.commitOnBranch({ 'b.txt': 'B\n' }, 'I1')
    assert.throws(() => f.wm.syncBase(CHILD, { from: BR, expectTip: '0'.repeat(40) }), (e) => e.code === 'precondition_tip_mismatch' && e.expected === '0'.repeat(40) && e.actual === tip)
    const ok = f.wm.syncBase(CHILD, { from: BR, repoKey: 'main', expectTip: tip })
    assert.equal(ok.merged, true)
    const p = join(f.R, '.sillyspec', 'changes', PARENT, 'master-branch.json')
    const j = JSON.parse(readFileSync(p, 'utf8'))
    j.branches.push({ ...j.branches[0], repo: 'other' })
    writeFileSync(p, JSON.stringify(j))
    assert.throws(() => f.wm.syncBase(CHILD, { from: BR }), (e) => e.code === 'repo_ambiguous_for_branch')
    assert.equal(f.wm.syncBase(CHILD, { from: BR, repoKey: 'main' }).merged, true)
  } finally { f.cleanup() }
})
