/**
 * 2026-11-30-deps-symbol-batch-diff 回归：依赖符号收集改批量 diff。
 *
 * 旧实现逐文件 git diff anchor..HEAD / diff HEAD / ls-files（2N~3N spawn）。新实现两次
 * 无 pathspec diff 按 `diff --git` 头切分 + ls-files 一次兜底——注入 gitFn 计数断言子进程数。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { collectTouchedExportSymbols } from '../src/deps-symbol-narrow.js'

const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'deps-sym-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function git(d, args) { return execFileSync('git', args, { cwd: d, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
function initRepo() {
  const d = mk()
  git(d, ['init', '-q']); git(d, ['config', 'user.email', 't@t']); git(d, ['config', 'user.name', 't'])
  return d
}

test('B1 脏面两文件：一次 diff HEAD 完成（子进程 ≤3），符号正确', () => {
  const repo = initRepo()
  mkdirSync(join(repo, 'src'), { recursive: true })
  writeFileSync(join(repo, 'src', 'a.js'), 'export const alpha = 1\n')
  writeFileSync(join(repo, 'src', 'b.js'), 'export const beta = 2\n')
  git(repo, ['add', '.']); git(repo, ['commit', '-q', '-m', 'base'])
  // 脏面：改两份源文件（同路径、内容变化）
  writeFileSync(join(repo, 'src', 'a.js'), 'export const alpha = 10\nexport const gamma = 3\n')
  writeFileSync(join(repo, 'src', 'b.js'), 'export const beta = 20\n')

  let calls = 0
  const gitFn = (cwd, args) => { calls++; return git(cwd, args) }
  const out = collectTouchedExportSymbols({
    cwd: repo, changeName: 'c-b1', specBase: null,
    changedFiles: ['src/a.js', 'src/b.js'], gitFn,
  })
  assert.ok(out && out['src/a.js'] && out['src/b.js'], `两文件均有符号结果（实际 ${JSON.stringify(out)}）`)
  assert.ok(calls <= 3, `子进程数应 ≤3（实际 ${calls}）`)
})

test('B2 anchor 提交面：diff anchor..HEAD 批量切分，符号正确且调用数 ≤3', () => {
  const repo = initRepo()
  mkdirSync(join(repo, 'src'), { recursive: true })
  writeFileSync(join(repo, 'src', 'x.js'), 'export const x1 = 1\n')
  writeFileSync(join(repo, 'src', 'y.js'), 'export const y1 = 1\n')
  git(repo, ['add', '.']); git(repo, ['commit', '-q', '-m', 'base'])
  const base = git(repo, ['rev-parse', 'HEAD']).trim()
  writeFileSync(join(repo, 'src', 'x.js'), 'export const x1 = 2\nexport function x2() {}\n')
  writeFileSync(join(repo, 'src', 'y.js'), 'export const y1 = 2\nexport const y2 = 3\n')
  git(repo, ['add', '.']); git(repo, ['commit', '-q', '-m', 'change'])

  // flow-state baseline anchor（未锚定时退脏面；这里直接用 anchor 参数路径：伪造 flow-state）
  const changeDir = join(repo, '.sillyspec', 'changes', 'c-b2')
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(changeDir, 'flow-state.yaml'), `baseline_commit: ${base}\n`)

  let calls = 0
  const gitFn = (cwd, args) => { calls++; return git(cwd, args) }
  const out = collectTouchedExportSymbols({
    cwd: repo, changeName: 'c-b2', specBase: join(repo, '.sillyspec'),
    changedFiles: ['src/x.js', 'src/y.js'], gitFn,
  })
  assert.ok(out && out['src/x.js'] && out['src/y.js'], `提交面两文件均有符号（实际 ${JSON.stringify(out)}）`)
  assert.ok(calls <= 3, `子进程数应 ≤3（实际 ${calls}）`)
})

test('B3 未跟踪新文件：ls-files 兜底后全文件符号（一次调用）', () => {
  const repo = initRepo()
  mkdirSync(join(repo, 'src'), { recursive: true })
  writeFileSync(join(repo, 'seed.js'), 'x\n')
  git(repo, ['add', '.']); git(repo, ['commit', '-q', '-m', 'base'])
  writeFileSync(join(repo, 'src', 'new.js'), 'export const n1 = 1\nexport const n2 = 2\n')
  let calls = 0
  const gitFn = (cwd, args) => { calls++; return git(cwd, args) }
  const out = collectTouchedExportSymbols({
    cwd: repo, changeName: 'c-b3', specBase: null, changedFiles: ['src/new.js'], gitFn,
  })
  assert.ok(out && Array.isArray(out['src/new.js']) && out['src/new.js'].length >= 2, `未跟踪新文件全符号（实际 ${JSON.stringify(out)}）`)
  assert.ok(calls <= 3, `子进程数应 ≤3（实际 ${calls}）`)
})
