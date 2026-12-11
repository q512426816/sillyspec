/**
 * 2026-11-30-checkpoint-tick-scope 回归：临时索引名唯一 + 显式 pathspec 快照。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createCheckpoint, tmpIndexPathFor } from '../src/checkpoint.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'cp-scope-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function repo() {
  const d = mk()
  const g = (args) => execFileSync('git', args, { cwd: d, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't']); g(['config', 'commit.gpgsign', 'false'])
  writeFileSync(join(d, '.gitignore'), 'ignored-dir/\n')
  writeFileSync(join(d, 'a.txt'), 'base\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'base'])
  return d
}

test('C1 临时索引名：pid + 随机段，两次不同（并发匿名会话不互删）', () => {
  const gitDir = join(mk(), '.git')
  const p1 = tmpIndexPathFor(gitDir, 'anon')
  const p2 = tmpIndexPathFor(gitDir, 'anon')
  assert.notEqual(p1, p2)
  assert.ok(p1.includes(String(process.pid)), '含 pid')
  assert.ok(p1.startsWith(join(gitDir, 'sillyspec-cp-index-anon.')), '前缀形态')
})

test('C2 显式 pathspec 快照：改+未跟踪入快照、ignored 排除、源码无裸 add -A', async () => {
  const d = repo()
  writeFileSync(join(d, 'a.txt'), 'changed\n')
  writeFileSync(join(d, 'b.txt'), 'new\n')
  mkdirSync(join(d, 'ignored-dir'), { recursive: true })
  writeFileSync(join(d, 'ignored-dir', 'c.txt'), 'ignored\n')
  const r = await createCheckpoint({ repoRoot: d, changeName: '2026-11-30-cp', session: 's1', taskId: 'task-01' })
  assert.equal(r.kind, 'created', `应创建（实际 ${JSON.stringify(r)}）`)
  assert.equal(r.files, 2, `快照应含 a.txt + b.txt（实际 ${r.files}）`)
  const changed = execFileSync('git', ['diff-tree', '--no-commit-id', '--name-only', '-r', r.sha], { cwd: d, encoding: 'utf8' })
  assert.ok(changed.includes('a.txt') && changed.includes('b.txt'))
  assert.ok(!changed.includes('ignored-dir'), 'ignored 不入快照')
  const src = readFileSync(join(ROOT, 'src', 'checkpoint.js'), 'utf8')
  assert.ok(!src.includes("['add', '-A'],"), '裸 add -A 已移除')
  assert.ok(src.includes('collectSnapshotPaths'), '显式路径收集器')
})

test('C3 tracked-under-ignored：忽略目录下已跟踪文件的修改入快照（add -f，不再 git-error 跳过）', async () => {
  const d = repo()
  // 先以 -f 把文件提交进 ignored-dir（模拟 .zcode 等「命中 gitignore 但已跟踪」形态）
  mkdirSync(join(d, 'ignored-dir'), { recursive: true })
  writeFileSync(join(d, 'ignored-dir', 'tracked.txt'), 'v1\n')
  execFileSync('git', ['add', '-f', 'ignored-dir/tracked.txt'], { cwd: d })
  execFileSync('git', ['commit', '-qm', 'track tracked under ignored dir'], { cwd: d })
  // 修改它，并放一个未跟踪 ignored 文件（应仍不入快照）
  writeFileSync(join(d, 'ignored-dir', 'tracked.txt'), 'v2\n')
  writeFileSync(join(d, 'ignored-dir', 'untracked.txt'), 'ignored\n')
  const r = await createCheckpoint({ repoRoot: d, changeName: '2026-12-11-cp3', session: 's3', taskId: 'task-03' })
  assert.equal(r.kind, 'created', `应创建（实际 ${JSON.stringify(r)}）`)
  const changed = execFileSync('git', ['diff-tree', '--no-commit-id', '--name-only', '-r', r.sha], { cwd: d, encoding: 'utf8' })
  assert.ok(changed.includes('ignored-dir/tracked.txt'), '已跟踪修改入快照')
  assert.ok(!changed.includes('ignored-dir/untracked.txt'), '未跟踪 ignored 不入快照')
})
