/**
 * 2026-11-30-archive-commit-untracked-selfadd 回归：归档提交命令自包含未跟踪文件
 *
 * 背景（平台仓反馈）：flow done 打印的归档提交命令是纯 pathspec `git commit -- <路径>`，
 * 而 git 对未跟踪路径直接 fatal（`error: pathspec ... did not match any file(s) known to git`，
 * 本仓实证）。归档目录若磁盘在场但未暂存，打印命令既不含归档面、执行也失败——agent 只能手动
 * `git add` 再重跑（连续两轮手补）。修复：终态回执检测到未暂存归档目录/未跟踪蒸馏文件时，
 * 命令前置 `git add`，自包含一条、照抄一次即落库。
 *
 * 覆盖：
 *   [1] resolve 纯函数：归档目录在场未暂存 → untrackedArchive=true 且 pathspecs 含目录
 *   [2] resolve：归档目录已暂存 → untrackedArchive=false（回归）
 *   [3] resolve：无归档无暂存 → 空 pathspecs
 *   [4] computeArchiveLanding 真仓：归档目录未暂存 → 命令含前置 git add 且执行后落库
 *   [5] computeArchiveLanding：归档已暂存 → 纯 commit 无 add（回归）
 *   [6] computeArchiveLanding：未跟踪 knowledge 蒸馏文件纳入命令
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'

const ROOT = dirname(fileURLToPath(import.meta.url))
const { resolveArchiveCommitPathspecs, computeArchiveLanding } = await import(
  pathToFileURL(join(ROOT, '..', 'src', 'run', 'complete-handlers.js')).href
)

const CHANGE = '2026-11-30-untracked-x'
const ARCHIVE_DIR = `.sillyspec/changes/archive/${CHANGE}/`

function git(dir, args) {
  return execFileSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}
function cleanup(dir) {
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* 句柄占用留待系统清理 */ }
}
function buildRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'acus-'))
  git(cwd, ['init', '-q'])
  git(cwd, ['config', 'user.email', 't@t'])
  git(cwd, ['config', 'user.name', 't'])
  writeFileSync(join(cwd, 'README.md'), 'base\n')
  git(cwd, ['add', '-A'])
  git(cwd, ['commit', '-qm', 'base'])
  return cwd
}

test('[1] resolve：归档目录磁盘在场未暂存 → untrackedArchive=true 且 pathspecs 含目录', () => {
  const r = resolveArchiveCommitPathspecs({
    changeName: CHANGE,
    stagedNameStatus: '',            // 暂存区空（归档目录未暂存）
    headTreeFiles: '',               // 未落库
    existsFn: (p) => p === `.sillyspec/changes/archive/${CHANGE}`,
  })
  assert.equal(r.untrackedArchive, true, '归档目录在场未暂存 → untrackedArchive=true')
  assert.ok(r.pathspecs.includes(ARCHIVE_DIR), 'pathspecs 应含归档目录 pathspec')
})

test('[2] resolve：归档目录已暂存 → untrackedArchive=false（回归）', () => {
  const staged = `A\t.sillyspec/changes/archive/${CHANGE}/tasks.md`
  const r = resolveArchiveCommitPathspecs({
    changeName: CHANGE,
    stagedNameStatus: staged,
    headTreeFiles: '',
    existsFn: (p) => p === `.sillyspec/changes/archive/${CHANGE}`,
  })
  assert.equal(r.untrackedArchive, false, '已暂存归档 → untrackedArchive=false')
  assert.ok(r.pathspecs.includes(ARCHIVE_DIR), 'pathspecs 仍含归档目录（与既有行为一致）')
})

test('[3] resolve：无归档、无暂存 → 空 pathspecs', () => {
  const r = resolveArchiveCommitPathspecs({
    changeName: CHANGE,
    stagedNameStatus: '',
    headTreeFiles: '',
    existsFn: () => false,
  })
  assert.deepEqual(r.pathspecs, [], '无任何面 → pathspecs 为空')
  assert.equal(r.untrackedArchive, false)
})

test('[4] computeArchiveLanding 真仓：归档目录未暂存 → 命令前置信 git add 且执行后落库', { timeout: 60000 }, () => {
  const cwd = buildRepo()
  try {
    const archDir = join(cwd, '.sillyspec', 'changes', 'archive', CHANGE)
    mkdirSync(archDir, { recursive: true })
    writeFileSync(join(archDir, 'tasks.md'), '- [x] task-01\n')

    const { landed, commitCommand } = computeArchiveLanding({ cwd, changeName: CHANGE })
    assert.equal(landed, false, '未落库')
    assert.ok(
      commitCommand && commitCommand.includes(`git add -- .sillyspec/changes/archive/${CHANGE}/`),
      `命令应含前置 git add，实际：${commitCommand}`
    )

    // 解析并执行（add 段 + commit 段，不用 shell 链）
    const m = commitCommand.match(/^git add -- (.+?) && git commit -m "([^"]+)" -- (.+)$/)
    assert.ok(m, `命令形态应为 add && commit，实际：${commitCommand}`)
    const addPaths = m[1].split(/\s+/).filter(Boolean)
    const msg = m[2]
    const commitPaths = m[3].split(/\s+/).filter(Boolean)
    assert.equal(spawnSync('git', ['-C', cwd, 'add', '--', ...addPaths], { encoding: 'utf8' }).status, 0, 'add 段应 exit 0')
    assert.equal(spawnSync('git', ['-C', cwd, 'commit', '-m', msg, '--', ...commitPaths], { encoding: 'utf8' }).status, 0, 'commit 段应 exit 0')

    const again = computeArchiveLanding({ cwd, changeName: CHANGE })
    assert.equal(again.landed, true, '执行命令后应落库（landed=true）')
    assert.equal(again.commitCommand, null, '落库后不再给命令')
  } finally { cleanup(cwd) }
})

test('[5] computeArchiveLanding：归档已暂存 → 纯 commit 无 add（回归）', { timeout: 60000 }, () => {
  const cwd = buildRepo()
  try {
    const archDir = join(cwd, '.sillyspec', 'changes', 'archive', CHANGE)
    mkdirSync(archDir, { recursive: true })
    writeFileSync(join(archDir, 'tasks.md'), 'x\n')
    git(cwd, ['add', '--', `.sillyspec/changes/archive/${CHANGE}`])

    const { landed, commitCommand } = computeArchiveLanding({ cwd, changeName: CHANGE })
    assert.equal(landed, false)
    assert.ok(commitCommand && !commitCommand.includes('git add'), `已暂存不应有 agent add，实际：${commitCommand}`)
    assert.ok(commitCommand.startsWith('git commit -m '), '应为纯 commit')
  } finally { cleanup(cwd) }
})

test('[6] computeArchiveLanding：未跟踪 knowledge 蒸馏文件纳入命令', { timeout: 60000 }, () => {
  const cwd = buildRepo()
  try {
    const archDir = join(cwd, '.sillyspec', 'changes', 'archive', CHANGE)
    mkdirSync(archDir, { recursive: true })
    writeFileSync(join(archDir, 'tasks.md'), 'x\n')
    const frDir = join(cwd, '.sillyspec', 'knowledge', 'fr')
    mkdirSync(frDir, { recursive: true })
    writeFileSync(join(frDir, 'docs.md'), '# fr\n')

    const { commitCommand } = computeArchiveLanding({ cwd, changeName: CHANGE })
    assert.ok(
      commitCommand && commitCommand.includes('.sillyspec/knowledge/fr/docs.md'),
      `未跟踪 knowledge 应进命令（含 add），实际：${commitCommand}`
    )
  } finally { cleanup(cwd) }
})
