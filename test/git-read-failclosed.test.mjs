/**
 * 2026-11-30-git-read-failclosed 回归：门禁读侧 git 失败 fail-closed。
 *
 * 覆盖（FR-05 / FR-01）：
 *  ① gitRead：真仓干净 → ok:true value ''（空=干净，与失败可区分）
 *  ② gitRead：非 git 目录 → ok:false，error 含 git 错误行
 *  ③ gitRead：超时 → ok:false（POSIX 假 git 脚本 sleep + PATH 前置；Windows 下 execFileSync
 *     无法经 PATH 派生 .cmd/.bat（Node ≥18 安全限制），等价失败面由 ② 覆盖——超时与
 *     非零退出同走 safeGit 的 catch → {ok:false} 路径，仅触发源不同）
 *  ④ readApplyDirtyGate：非 git 目录 → ok:false（脏面不可判定，调用方拒绝 apply 的判定源）
 *  ⑤ readApplyDirtyGate：真仓无脏 → ok:true false；有未提交改动 → ok:true true
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, delimiter } from 'node:path'
import { execFileSync } from 'node:child_process'
import { gitRead, GIT_READ_TIMEOUT_MS } from '../src/git-helper.js'
import { readApplyDirtyGate } from '../src/worktree-apply.js'

const tmpRoots = []
function mkTmp(prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix))
  tmpRoots.push(d)
  return d
}
function cleanup() {
  for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows 句柄 */ } }
}
function git(dir, args) {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}
function makeRepo() {
  const d = mkTmp('grfc-')
  git(d, ['init', '-q'])
  git(d, ['config', 'user.email', 't@t'])
  git(d, ['config', 'user.name', 't'])
  writeFileSync(join(d, 'base.txt'), 'base\n')
  git(d, ['add', 'base.txt'])
  git(d, ['commit', '-qm', 'chore: base'])
  return d
}

test('① gitRead：真仓无改动 → ok:true 且空串（空=干净，与失败可区分）', () => {
  const d = makeRepo()
  const r = gitRead(d, ['diff', '--name-only', 'HEAD'])
  assert.equal(r.ok, true)
  assert.equal(r.value, '')
})

test('② gitRead：非 git 目录 → ok:false 且 error 含 git 错误行', () => {
  const d = mkTmp('grfc-norepo-')
  const r = gitRead(d, ['status', '--porcelain'])
  assert.equal(r.ok, false)
  assert.ok(typeof r.error === 'string' && r.error.length > 0, `error 应有 git 错误首行（实得 ${JSON.stringify(r.error)}）`)
})

test('③ gitRead：超时 → ok:false（POSIX 假 git；Windows 等价面见 ②）', { skip: process.platform === 'win32' }, async () => {
  const fakeDir = mkTmp('grfc-fakegit-')
  const fake = join(fakeDir, 'git')
  writeFileSync(fake, '#!/bin/sh\nsleep 5\n')
  chmodSync(fake, 0o755)
  const d = mkTmp('grfc-slow-')
  const savedPath = process.env.PATH
  process.env.PATH = fakeDir + delimiter + savedPath
  try {
    const t0 = Date.now()
    const r = gitRead(d, ['status', '--porcelain'], { timeout: 300 })
    const elapsed = Date.now() - t0
    assert.equal(r.ok, false, '超时应返回 ok:false')
    assert.ok(elapsed < 4000, `应在超时档位返回而非等满 sleep（elapsed=${elapsed}ms）`)
  } finally {
    process.env.PATH = savedPath
  }
})

test('④ readApplyDirtyGate：非 git 目录 → ok:false（脏面不可判定）', () => {
  const d = mkTmp('grfc-gate-norepo-')
  const r = readApplyDirtyGate(d)
  assert.equal(r.ok, false)
  assert.ok(!('hasUncommittedDirty' in r), '失败形态不得带 hasUncommittedDirty（防调用方误读）')
})

test('⑤ readApplyDirtyGate：真仓干净→false；有未提交改动→true', () => {
  const clean = makeRepo()
  assert.deepEqual(readApplyDirtyGate(clean), { ok: true, hasUncommittedDirty: false })

  const dirty = makeRepo()
  writeFileSync(join(dirty, 'src.ts'), 'export const x = 1\n')
  const r = readApplyDirtyGate(dirty)
  assert.equal(r.ok, true)
  assert.equal(r.hasUncommittedDirty, true, 'untracked 文件应计入脏面')
})

test('⑥ GIT_READ_TIMEOUT_MS 读档缺省为 30s（提档锚定）', () => {
  assert.equal(GIT_READ_TIMEOUT_MS, 30_000)
})

process.on('exit', cleanup)
