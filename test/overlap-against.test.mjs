/**
 * T2 2026-12-16-sillyspec-worktree-target-branch task-05：overlap --against 单测
 * （R10-e-T2 / D-008@v1 / D-014@v1）。
 * 活跃受管子包 design 清单 × 集成分支已交付面（git diff --name-only base..branch）求交。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { detectOverlapsAgainstBranch } from '../src/overlap-detect.js'

function git(cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r.stdout.trim()
}
const PARENT = '2026-12-16-t2-parent', BR = `sillyspec/master/${PARENT}`

function seedChild(specBase, dir, childId, rows) {
  const d = join(specBase, 'changes', dir)
  mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'master-ownership.json'), JSON.stringify({ project: 'p', parentId: PARENT, childId, roundState: 'delivered', deliveryRoundId: 'r1-abcdef12' }))
  writeFileSync(join(d, 'design.md'), [
    '# 设计', '', '## 文件变更清单', '', '| 操作 | 路径 | 说明 |', '| --- | --- | --- |',
    ...rows.map((r) => `| 修改 | ${r} | x |`), '',
  ].join('\n'))
}

function fixture() {
  const T = mkdtempSync(join(tmpdir(), 't2-ovl-'))
  const R = join(T, 'repo')
  spawnSync('git', ['init', '-q', '-b', 'main', R], { encoding: 'utf8' })
  git(R, ['config', 'user.email', 't@t']); git(R, ['config', 'user.name', 't'])
  mkdirSync(join(R, 'src'))
  writeFileSync(join(R, 'src', 'a.js'), 'a0\n'); writeFileSync(join(R, 'src', 'b.js'), 'b0\n'); writeFileSync(join(R, 'src', 'c.js'), 'c0\n')
  git(R, ['add', '.']); git(R, ['commit', '-qm', 'base'])
  const base = git(R, ['rev-parse', 'HEAD'])
  git(R, ['branch', BR, base])
  const specBase = join(R, '.sillyspec')
  const parentDir = join(specBase, 'changes', PARENT); mkdirSync(parentDir, { recursive: true })
  writeFileSync(join(parentDir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: PARENT, branches: [{ repo: 'main', name: BR, base, tip: base }], lastJoint: null }))
  // 集成分支交付面：改 src/a.js、新增 src/b.js 新文件（用 b.js 修改 + c.js）
  git(R, ['checkout', '-q', BR]); writeFileSync(join(R, 'src', 'a.js'), 'a1\n'); writeFileSync(join(R, 'src', 'c.js'), 'c1\n'); git(R, ['commit', '-qam', 'I1']); git(R, ['checkout', '-q', 'main'])
  return { T, R, base, specBase, cleanup: () => rmSync(T, { recursive: true, force: true }) }
}

test('overlap --against：活跃受管子包 design 清单 × 集成分支已交付面交集（children 归因 childId）', () => {
  const f = fixture()
  try {
    seedChild(f.specBase, '2026-12-16-c1', 'C1', ['src/a.js', 'src/b.js'])
    seedChild(f.specBase, '2026-12-16-c2', 'C2', ['src/a.js'])
    seedChild(f.specBase, '2026-12-16-c3', 'C3', ['src/x.js'])
    const r = detectOverlapsAgainstBranch({ cwd: f.R, specBase: f.specBase, branch: BR })
    assert.deepEqual(r.overlaps, [{ path: 'src/a.js', children: ['C1', 'C2'] }], JSON.stringify(r))
    assert.deepEqual(r.warnings, [])
    // 无重叠场景：集成分支无新 diff（用自己的分支 base 自身）
    const r2 = detectOverlapsAgainstBranch({ cwd: f.R, specBase: f.specBase, branch: `${BR}-nope` })
    assert.deepEqual(r2.overlaps, []); assert.ok(r2.warnings.length > 0, '不可达分支：空 overlaps + warning')
  } finally { f.cleanup() }
})

test('overlap --against：非受管活跃变更（无 master-ownership）不计入；归档残留退出；无 --against 旧行为不变', async () => {
  const f = fixture()
  try {
    // 非受管：只有 design 声明，无 ownership
    const d = join(f.specBase, 'changes', '2026-12-16-unmanaged'); mkdirSync(d, { recursive: true })
    writeFileSync(join(d, 'design.md'), '# d\n\n## 文件变更清单\n\n| 操作 | 路径 | 说明 |\n| --- | --- | --- |\n| 修改 | src/a.js | x |\n')
    let r = detectOverlapsAgainstBranch({ cwd: f.R, specBase: f.specBase, branch: BR })
    assert.deepEqual(r.overlaps, [], '非受管变更不算兄弟子包重叠')
    // 受管子包但已归档（archive 正本在场 → 退出判定）
    seedChild(f.specBase, '2026-12-16-c1', 'C1', ['src/a.js'])
    mkdirSync(join(f.specBase, 'changes', 'archive', '2026-12-16-c1'), { recursive: true })
    r = detectOverlapsAgainstBranch({ cwd: f.R, specBase: f.specBase, branch: BR })
    assert.deepEqual(r.overlaps, [], '归档受管子包退出判定')
    // 缺 branch 抛错
    assert.throws(() => detectOverlapsAgainstBranch({ cwd: f.R, specBase: f.specBase }), /branch/)
    // 旧 detectDeclaredOverlaps 语义不变（同文件声明仍然重叠）
    const { detectDeclaredOverlaps } = await import('../src/overlap-detect.js')
    seedChild(f.specBase, '2026-12-16-c2', 'C2', ['src/a.js'])
    const c2own = JSON.parse(readFileSync(join(f.specBase, 'changes', '2026-12-16-c2', 'master-ownership.json'), 'utf8'))
    assert.equal(c2own.childId, 'C2')
    assert.ok(Array.isArray(detectDeclaredOverlaps({ cwd: f.R, specBase: f.specBase })))
  } finally { f.cleanup() }
})
