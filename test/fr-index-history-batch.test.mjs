/**
 * 2026-11-30-fr-index-history-batch 回归：FR 覆盖面源3 改批量历史索引。
 *
 * 旧实现每个来源变更各 spawn 一次 `git log --all --grep <变更名>`；且源1/2 已有文件时
 * 仍无条件扫全历史。本变更：一次 `git log --all` 建 (message, files) 块索引，进程内按
 * refs 指纹缓存；源1/2 非空即短路。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execSync } from 'node:child_process'
import { frCoverageFiles, buildGitHistoryIndex, clearGitHistoryIndexCache } from '../src/fr-index.js'

const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'fr-hist-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function git(d, args) { return execSync(`git ${args}`, { cwd: d, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() }
function initRepo() {
  const d = mk()
  git(d, 'init -q')
  git(d, 'config user.email t@t')
  git(d, 'config user.name t')
  return d
}
function commit(d, msg, files) {
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(join(d, p, '..'), { recursive: true })
    writeFileSync(join(d, p), c)
  }
  git(d, 'add -A')
  execSync('git commit -q --allow-empty -m ' + JSON.stringify(msg), { cwd: d, stdio: 'pipe' })
}

test('H1 一次索引按变更名分桶：多变更互不串台，无匹配为空', () => {
  const repo = initRepo()
  commit(repo, 'feat: 甲实现 (2026-11-30-c1 task-01)', { 'a1.js': '1', 'src/a2.js': '2' })
  commit(repo, 'feat: 乙实现 (2026-11-30-c2 task-01)', { 'b1.js': '3' })
  commit(repo, 'chore: 杂项', { 'misc.js': '4' })
  clearGitHistoryIndexCache?.(repo)

  const c1 = frCoverageFiles({ archiveRoot: repo, changeName: '2026-11-30-c1' }).sort()
  assert.deepEqual(c1, ['a1.js', 'src/a2.js'], `c1 覆盖面（实际 ${JSON.stringify(c1)}）`)
  const c2 = frCoverageFiles({ archiveRoot: repo, changeName: '2026-11-30-c2' }).sort()
  assert.deepEqual(c2, ['b1.js'], `c2 覆盖面（实际 ${JSON.stringify(c2)}）`)
  const none = frCoverageFiles({ archiveRoot: repo, changeName: '2026-11-30-none' })
  assert.deepEqual(none, [], '无匹配为空')

  const idx = buildGitHistoryIndex(repo)
  assert.ok(Array.isArray(idx.blocks) && idx.blocks.length >= 3, '一次索引含全部提交块')
})

test('H2 源1（design 交付表）在场时短路，不并入历史面', () => {
  const repo = initRepo()
  commit(repo, 'feat: 丙实现 (2026-11-30-c3 task-01)', { 'hist.js': 'h' })
  const dir = join(repo, '2026-11-30-c3')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'design.md'), '| 操作 | 路径 | 说明 |\n|---|---|---|\n| 新增 | src/design-face.js | 甲 |\n')
  clearGitHistoryIndexCache?.(repo)
  const files = frCoverageFiles({ archiveRoot: repo, changeName: '2026-11-30-c3' }).sort()
  assert.deepEqual(files, ['src/design-face.js'], `源1 在场应短路（实际 ${JSON.stringify(files)}）`)
})

test('H3 新提交后指纹失效重取（缓存不陈旧）', () => {
  const repo = initRepo()
  commit(repo, 'feat: 丁实现 (2026-11-30-c4 task-01)', { 'd1.js': '1' })
  clearGitHistoryIndexCache?.(repo)
  assert.deepEqual(frCoverageFiles({ archiveRoot: repo, changeName: '2026-11-30-c4' }).sort(), ['d1.js'])
  commit(repo, 'fix: 丁补充 (2026-11-30-c4 task-02)', { 'd2.js': '2' })
  const after = frCoverageFiles({ archiveRoot: repo, changeName: '2026-11-30-c4' }).sort()
  assert.deepEqual(after, ['d1.js', 'd2.js'], `新提交后应重取（实际 ${JSON.stringify(after)}）`)
})
