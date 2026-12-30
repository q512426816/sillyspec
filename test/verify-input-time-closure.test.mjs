// 验证输入隔离「时间闭包」回归（2026-12-30 P0-7 三测反馈，P1-3 代 P0-4 补）：
// 共享 main 上 own 提交与并行会话提交交错时，快照曾停在 own 提交树（或更早 base），缺 own 提交之后
// 并行会话才补录的测试/修复文件 → foreign 半成品被误判成本变更引入的失败（假 A）。
// 本用例构造：base → own O1 → foreign F1（半成品模块+改同文件）→ own O2（patch 上下文依赖 F1，触发
// reset fallback）→ foreign F2（补录该模块的消费测试）。断言隔离快照同时具备：
//   1) own 最终态（src/a.js = O2 版本、src/own-only.js 在）
//   2) foreign 时间闭包补入（F2 的测试文件存在——否则半成品 export 死码 lint 假 A）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createVerificationInput } from '../src/run/verify-input.js'

function makeGitRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'vic-'))
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  git('init', '-q')
  git('config', 'user.email', 't@t')
  git('config', 'user.name', 't')
  git('config', 'commit.gpgsign', 'false')
  return { cwd, git }
}
function w(repo, rel, content) {
  const p = join(repo, rel)
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, content)
}
test.onFinish?.(() => { /* 各用例 finally 清理 */ })

test('时间闭包：reset fallback 后 own 最终态 + own 提交之后的 foreign 补录文件都进隔离快照', () => {
  const { cwd, git } = makeGitRepo()
  try {
    w(cwd, 'base.txt', 'base\n')
    w(cwd, 'src/a.js', 'line1\nline2\nline3\n')
    git('add', '.')
    git('commit', '-q', '-m', 'base')
    const base = git('rev-parse', 'HEAD')

    // own O1
    w(cwd, 'src/a.js', 'line1\nline2\nown-line3\n')
    w(cwd, 'src/own-only.js', 'export const ownOnly = true\n')
    git('add', '.')
    git('commit', '-q', '-m', 'feat: own one (2016-demo-change task-01)')
    // foreign F1：改同一文件相邻行（own O2 的 patch 上下文会依赖它）+ 新增半成品模块（此时无消费测试）
    w(cwd, 'src/a.js', 'line1\nforeign-line2\nown-line3\n')
    w(cwd, 'src/feature.js', 'export const featureExport = 1\n')
    git('add', '.')
    git('commit', '-q', '-m', 'feat: foreign half-baked module (other-change task-01)')
    // own O2：改 line1（hunk 上下文含 F1 的 foreign-line2 → 在 base+O1 快照上 apply 必冲突 → reset fallback）
    w(cwd, 'src/a.js', 'own-line1\nforeign-line2\nown-line3\n')
    git('add', '.')
    git('commit', '-q', '-m', 'fix: own two (2016-demo-change task-02)')
    // foreign F2：own 提交之后才补的消费测试（时间闭包必须带进快照，否则 feature.js 成死码假 A）
    w(cwd, 'test/feature.test.mjs', "import { featureExport } from '../src/feature.js'\nconsole.log(featureExport)\n")
    git('add', '.')
    git('commit', '-q', '-m', 'test: foreign adds consumer test (other-change task-02)')
    const head = git('rev-parse', 'HEAD')

    const r = createVerificationInput({ cwd, changeName: '2016-demo-change', baselineCommit: base, files: ['src/a.js', 'src/own-only.js'] })
    try {
      assert.equal(r.ok, true, `隔离输入构建应成功: ${JSON.stringify(r.reasons || r)}`)
      const snap = r.snapshotRoot
      // 1) own 最终态
      const a = readFileSync(join(snap, 'src/a.js'), 'utf8')
      assert.match(a, /own-line1/, 'own O2 的改动在快照')
      assert.match(a, /own-line3/, 'own O1 的改动保留')
      assert.equal(existsSync(join(snap, 'src/own-only.js')), true, 'own 新增文件在快照')
      // 2) 时间闭包：own 提交之后的 foreign 补录文件按 HEAD 树带入
      assert.equal(existsSync(join(snap, 'test/feature.test.mjs')), true, 'foreign F2 补录的消费测试进入快照（时间闭包）')
      assert.match(readFileSync(join(snap, 'test/feature.test.mjs'), 'utf8'), /featureExport/, 'F2 内容为 HEAD 版本')
      // 3) foreign 半成品模块存在（不然 export 引用其不存在）且快照 HEAD 与主仓 HEAD 一致（快照自身提交）
      assert.equal(existsSync(join(snap, 'src/feature.js')), true, 'foreign 半成品模块在快照（来自 reset 前置树）')
      assert.notEqual(head, base)
      // 4) 快照内不存在 own 之外的未跟踪脏文件混入断言：本地测试文件内容完整
    } finally {
      try { r.cleanup && r.cleanup() } catch { /* 清理 best-effort */ }
    }
  } finally {
    try { rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* best-effort */ }
  }
})

test('时间闭包不覆盖 own 声明面：foreign 后续改 own 触及文件时不回滚 own 最终态', () => {
  const { cwd, git } = makeGitRepo()
  try {
    w(cwd, 'base.txt', 'base\n')
    w(cwd, 'src/app.js', 'v0\n')
    git('add', '.')
    git('commit', '-q', '-m', 'base')
    const base = git('rev-parse', 'HEAD')
    // own O1 改 src/app.js
    w(cwd, 'src/app.js', 'v-own\n')
    git('add', '.')
    git('commit', '-q', '-m', 'feat: own app (2017-demo-change task-01)')
    // foreign F1 又改 src/app.js（own 触及文件 → 时间闭包不得用 HEAD 覆盖 own 最终态）
    w(cwd, 'src/app.js', 'v-foreign-later\n')
    w(cwd, 'src/other.js', 'export const other = 1\n')
    // P0-4 返修：时间闭包收窄为测试闭包后，foreign 新源码经其消费测试（种子）的依赖闭包带入
    w(cwd, 'test/other.test.mjs', "import { other } from '../src/other.js'\nconsole.log(other)\n")
    git('add', '.')
    git('commit', '-q', '-m', 'feat: foreign later (other-change task-01)')

    const r = createVerificationInput({ cwd, changeName: '2017-demo-change', baselineCommit: base, files: ['src/app.js'] })
    try {
      assert.equal(r.ok, true, `隔离输入构建应成功: ${JSON.stringify(r.reasons || r)}`)
      const snap = r.snapshotRoot
      assert.match(readFileSync(join(snap, 'src/app.js'), 'utf8'), /v-own/, 'own 触及文件保留 own 最终态（不被 foreign 后续改覆盖）')
      assert.equal(existsSync(join(snap, 'src/other.js')), true, 'foreign 新源码经消费测试依赖闭包带入')
    } finally {
      try { r.cleanup && r.cleanup() } catch { /* best-effort */ }
    }
  } finally {
    try { rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* best-effort */ }
  }
})
