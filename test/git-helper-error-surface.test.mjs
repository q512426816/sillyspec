/**
 * 2026-11-30-git-helper-error-surface 回归：safeGit 失败时 error 必须携带 stderr 真实原因。
 *
 * 旧实现只返回 `Command failed: git …` 命令行首行（stderr 丢弃）→ wt-commit / quicklog 的
 * `/index\.lock|HEAD\.lock|cannot lock ref/i` 退避重试永不命中（死代码），锁冲突直接失败。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execSync } from 'node:child_process'
import { safeGit } from '../src/git-helper.js'

const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'git-helper-err-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function initRepo() {
  const dir = mk()
  execSync('git init -q', { cwd: dir })
  execSync('git config user.email t@t', { cwd: dir })
  execSync('git config user.name t', { cwd: dir })
  writeFileSync(join(dir, 'a.txt'), 'a\n')
  execSync('git add a.txt && git commit -qm init', { cwd: dir })
  return dir
}

test('E1 index.lock 占用 → error 文本含 index.lock（退避重试可识别）', () => {
  const repo = initRepo()
  writeFileSync(join(repo, '.git', 'index.lock'), '')
  writeFileSync(join(repo, 'b.txt'), 'b\n')
  const r = safeGit(repo, ['add', 'b.txt'])
  assert.equal(r.value, null)
  assert.ok(typeof r.error === 'string' && r.error.length > 0, '有错误文本')
  assert.match(r.error, /index\.lock/i, `错误文本须含 index.lock（实际：${r.error}）`)
  assert.ok(!/^Command failed:/i.test(r.error), `不应以命令行首行开头（实际：${r.error}）`)
})

test('E2 成功路径：error=null 且 value 为 commit hash（零回归）', () => {
  const repo = initRepo()
  const r = safeGit(repo, ['rev-parse', 'HEAD'])
  assert.equal(r.error, null)
  assert.match(String(r.value).trim(), /^[0-9a-f]{40}$/i)
})

test('E3 非 git 目录错误取自 stderr/fatal 行而非命令行（一次给全原因）', () => {
  const plain = mk()
  const r = safeGit(plain, ['status'])
  assert.equal(r.value, null)
  assert.ok(typeof r.error === 'string' && r.error.length > 0, '有错误文本')
  assert.ok(!/^Command failed:/i.test(r.error), `不应以命令行首行开头（实际：${r.error}）`)
  assert.match(r.error, /(fatal|error|not a git repository)/i, `错误文本应含真实原因（实际：${r.error}）`)
})
