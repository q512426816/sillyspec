/**
 * 2026-11-30-test-ledger-content-ttl 回归：账本假绿复用（N1）与陈旧复用。
 *
 * 两态 + 零回归：
 *  1. 同一脏文件（porcelain 行不变）内容变化 → 必须换键、不复用（此前恒复用=假绿）
 *  2. 未跟踪文件内容变化（porcelain 行不变）→ 必须换键
 *  3. 账本结果超过 TTL（默认 30 分钟）→ 不复用
 *  4. 干净态同码同环境 → 仍然复用（零回归）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execSync } from 'node:child_process'
import { consultTestLedger, recordTestLedger, testLedgerPath, LEDGER_TTL_MS } from '../src/run/test-ledger.js'

const roots = []
function mk(p) { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function makeFixture() {
  const repo = mk('ledger-ttl-')
  execSync('git init -q', { cwd: repo })
  execSync('git config user.email t@t', { cwd: repo })
  execSync('git config user.name t', { cwd: repo })
  mkdirSync(join(repo, 'test'), { recursive: true })
  writeFileSync(join(repo, 'src-app.js'), 'export const a = 1\n')
  writeFileSync(join(repo, 'test', 't.test.mjs'), 'import { test } from "node:test"\ntest("x", () => {})\n')
  execSync('git add -A && git commit -qm base', { cwd: repo })
  const runtimeRoot = join(repo, '.rt')
  mkdirSync(join(runtimeRoot, 'state'), { recursive: true })
  return { repo, runtimeRoot }
}
const makeArgs = (repo, runtimeRoot, change) => ({
  runtimeRoot, changeName: change, projectRoot: repo, testRoot: join(repo, 'test'),
  specBase: join(repo, '.sillyspec'), cwd: repo, env: {},
})

test('C1 同一脏文件内容变化 → 换键不复用（N1 假绿回归）', () => {
  const { repo, runtimeRoot } = makeFixture()
  const args = makeArgs(repo, runtimeRoot, 'c-c1')
  // 脏态（未提交）先记录一次通过的账本
  writeFileSync(join(repo, 'src-app.js'), 'export const a = 2\n')
  assert.equal(recordTestLedger({ ...args, result: { pass: true } }), true, 'C1: 脏态通过落账')
  assert.equal(consultTestLedger(args).reuse, true, 'C1: 同内容同脏行复用')
  // porcelain 行不变（仍是 ` M src-app.js`），只改内容
  writeFileSync(join(repo, 'src-app.js'), 'export const a = 3\n')
  const miss = consultTestLedger(args)
  assert.equal(miss.reuse, false, 'C1: 同路径内容变化必须换键（旧实现恒复用=假绿）')
})

test('C2 未跟踪文件内容变化 → 换键不复用', () => {
  const { repo, runtimeRoot } = makeFixture()
  const args = makeArgs(repo, runtimeRoot, 'c-c2')
  writeFileSync(join(repo, 'untracked.js'), 'v1\n')
  assert.equal(recordTestLedger({ ...args, result: { pass: true } }), true)
  assert.equal(consultTestLedger(args).reuse, true, 'C2: 同内容复用')
  writeFileSync(join(repo, 'untracked.js'), 'v2\n') // porcelain 仍为 `?? untracked.js`
  assert.equal(consultTestLedger(args).reuse, false, 'C2: 未跟踪文件内容变化必须换键')
})

test('C3 超 TTL 账本不复用', () => {
  const { repo, runtimeRoot } = makeFixture()
  const args = makeArgs(repo, runtimeRoot, 'c-c3')
  assert.equal(recordTestLedger({ ...args, result: { pass: true } }), true)
  assert.equal(consultTestLedger(args).reuse, true, 'C3: 新鲜账本复用')
  // 把 ranAt 改成 2 小时前（键不变，仅时间戳过期）
  const p = testLedgerPath(runtimeRoot, 'c-c3')
  const j = JSON.parse(readFileSync(p, 'utf8'))
  j.result.ranAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
  writeFileSync(p, JSON.stringify(j, null, 2) + '\n')
  const miss = consultTestLedger(args)
  assert.equal(miss.reuse, false, 'C3: 超 TTL 必须不复用')
  assert.equal(miss.reason, 'ledger-expired', `C3: 过期原因（实际 ${miss.reason}）`)
})

test('C3b 默认 TTL 常量存在（30 分钟）', () => {
  assert.equal(LEDGER_TTL_MS, 30 * 60 * 1000)
})

test('C4 干净态同码同环境仍复用（零回归）', () => {
  const { repo, runtimeRoot } = makeFixture()
  const args = makeArgs(repo, runtimeRoot, 'c-c4')
  assert.equal(recordTestLedger({ ...args, result: { pass: true } }), true)
  const hit = consultTestLedger(args)
  assert.equal(hit.reuse, true, 'C4: 干净态复用零回归')
  assert.equal(hit.reason, 'match')
})
