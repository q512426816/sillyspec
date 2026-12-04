/**
 * apply 已应用判定测试（2026-12-04-cli-defect-fixes / FR-03）
 *
 * 缺陷③：apply 成功后 cleanup 删分支、目录 partial 残留；二次 apply / 归档 checkOnly 因
 * merge-base 失败回退 baseline 锚点，把主仓并行会话的新提交反向 diff 算进交付面，误报
 * 「未 apply 交付面（63/66 文件）」。修复：manifest 记 branch/branchTip；分支已删或 tip 未
 * 前进 → alreadyApplied（changedFiles 空）；分支 tip 前进时 patchBase 取 manifest.branchTip。
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execSync } from 'node:child_process'
import { applyWorktree } from '../src/worktree-apply.js'

function sh(cmd, cwd) { execSync(cmd, { cwd, stdio: 'pipe' }) }
function git(args, cwd) { return execSync('git ' + args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim() }

function setupRepo(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  sh('git init -q -b main', d)
  sh('git config user.email t@t.co && git config user.name t', d)
  fs.writeFileSync(path.join(d, 'existing.txt'), 'original\n')
  fs.writeFileSync(path.join(d, '.gitignore'), '.sillyspec/\n')
  sh('git add -A && git commit -qm init', d)
  return d
}
const wtDirOf = (d) => path.join(d, '.sillyspec', '.runtime', 'worktrees', 'tc')
function addWorktree(d) {
  const wt = wtDirOf(d)
  fs.mkdirSync(path.dirname(wt), { recursive: true })
  sh(`git worktree add "${wt}" -b sillyspec/tc`, d)
  return wt
}
function writeMeta(d, meta) {
  const dir = wtDirOf(d)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta))
}
function manifestPath(d) { return path.join(d, '.sillyspec', 'changes', 'tc', 'apply-manifest.json') }
function cleanup(d) {
  try { sh('git worktree prune', d) } catch {}
  try { fs.rmSync(d, { recursive: true, force: true }) } catch {}
}

describe('worktree apply 已应用判定（apply-manifest branchTip）', () => {
  it('真实 apply 写 manifest 含 branch/branchTip', () => {
    const d = setupRepo('wt-already-1-')
    try {
      const wt = addWorktree(d)
      fs.writeFileSync(path.join(wt, 'src.txt'), 'from worktree\n')
      sh('git add -A && git commit -qm "impl"', wt)
      const tip = git('rev-parse HEAD', wt)
      const baseHash = git('rev-parse HEAD', d)
      writeMeta(d, { changeName: 'tc', branch: 'sillyspec/tc', baseBranch: 'main', baseHash, baselineCommit: null, worktreePath: wt, mode: 'worktree', baselineFiles: [] })

      const r = applyWorktree('tc', { cwd: d })
      assert.equal(r.ok, true, r.errors.join('; '))

      const m = JSON.parse(fs.readFileSync(manifestPath(d), 'utf8'))
      assert.equal(m.branch, 'sillyspec/tc')
      assert.equal(m.branchTip, tip, 'manifest 应记录 apply 时分支 tip')
      assert.ok(Array.isArray(m.files) && m.files.some(f => f.path === 'src.txt'), 'manifest files 含交付文件')
    } finally { cleanup(d) }
  })

  it('分支已删 + 目录 partial 残留 → checkOnly 返回 alreadyApplied 且 changedFiles 空', () => {
    const d = setupRepo('wt-already-2-')
    try {
      const wt = addWorktree(d)
      fs.writeFileSync(path.join(wt, 'src.txt'), 'from worktree\n')
      sh('git add -A && git commit -qm "impl"', wt)
      const baseHash = git('rev-parse HEAD', d)
      const meta = { changeName: 'tc', branch: 'sillyspec/tc', baseBranch: 'main', baseHash, baselineCommit: null, worktreePath: wt, mode: 'worktree', baselineFiles: [] }
      writeMeta(d, meta)

      // 首次 apply（成功后自动 cleanup 删分支+目录）
      assert.equal(applyWorktree('tc', { cwd: d }).ok, true)
      // 模拟 partial 残留：目录与 meta 重建，分支保持已删状态
      fs.mkdirSync(wt, { recursive: true })
      writeMeta(d, meta)

      // 主仓并行会话新增提交（旧实现会把它的反向 diff 算进「未 apply 面」）
      fs.writeFileSync(path.join(d, 'parallel.txt'), 'other session\n')
      sh('git add -A && git commit -qm "parallel"', d)

      const r = applyWorktree('tc', { cwd: d, checkOnly: true })
      assert.equal(r.ok, true)
      assert.equal(r.alreadyApplied, true, `应判定已 apply（errors: ${(r.errors || []).join('; ')}）`)
      assert.equal(r.alreadyAppliedReason, 'branch-deleted')
      assert.deepEqual(r.changedFiles, [], '不应把并行提交算成未 apply 交付面')
    } finally { cleanup(d) }
  })

  it('分支 tip 前进时 patchBase 取 manifest.branchTip，只算增量', () => {
    const d = setupRepo('wt-already-3-')
    try {
      const wt = addWorktree(d)
      fs.writeFileSync(path.join(wt, 'file1.txt'), 'one\n')
      sh('git add -A && git commit -qm "c1"', wt)
      const c1 = git('rev-parse HEAD', wt)
      fs.writeFileSync(path.join(wt, 'file2.txt'), 'two\n')
      sh('git add -A && git commit -qm "c2"', wt)
      const baseHash = git('rev-parse HEAD', d)
      writeMeta(d, { changeName: 'tc', branch: 'sillyspec/tc', baseBranch: 'main', baseHash, baselineCommit: null, worktreePath: wt, mode: 'worktree', baselineFiles: [] })

      // 预置「已 apply 到 c1」的 manifest（file1 已落地）
      fs.mkdirSync(path.dirname(manifestPath(d)), { recursive: true })
      fs.writeFileSync(manifestPath(d), JSON.stringify({
        schemaVersion: 1, change: 'tc', appliedAt: '2026-12-04T00:00:00.000Z', baseHash,
        branch: 'sillyspec/tc', branchTip: c1, files: [{ path: 'file1.txt', sha256: 'x' }],
      }))

      const r = applyWorktree('tc', { cwd: d })
      assert.equal(r.ok, true, r.errors.join('; '))
      assert.ok(r.changedFiles.includes('file2.txt'), `增量应含 file2（实际: ${r.changedFiles.join(',')}）`)
      assert.ok(!r.changedFiles.includes('file1.txt'), `已 apply 的 file1 不应重复计入（实际: ${r.changedFiles.join(',')}）`)
    } finally { cleanup(d) }
  })
})
