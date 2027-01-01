/**
 * 测试账本 fail-closed 原因细分与门禁三态证据投影测试
 * （2026-12-28-mm-t3-worktree-evidence task-05 / FR-05）
 *
 * 锁死契约：
 *   1. 同路径脏文件内容改变（porcelain 行不变）→ 复算键不等 → 不复用（key-mismatch）
 *   2. 运行环境 probe 变化（env）→ 不复用
 *   3. 测试范围变化（local.yaml configDigest/runner）→ 不复用
 *   4. 测试面摘要读取失败（computeTestFaceDigest 返回 null）→ 不复用且 reason 标明 test-face-unreadable
 *   5. 门禁证据三态（reused / executed / skipped）可区分，且按变更过滤
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execSync } from 'node:child_process'
import { consultTestLedger, recordTestLedger } from '../src/run/test-ledger.js'
import { projectTestGateEvidence, filterTestGateEvidenceByChange } from '../src/run/gates.js'

const roots = []
function mk(p) { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function makeFixture() {
  const repo = mk('ledger-fc-')
  execSync('git init -q', { cwd: repo })
  execSync('git config user.email t@t', { cwd: repo })
  execSync('git config user.name t', { cwd: repo })
  execSync('git config commit.gpgsign false', { cwd: repo })
  writeFileSync(join(repo, '.gitignore'), '.sillyspec/\n')
  mkdirSync(join(repo, 'test'), { recursive: true })
  writeFileSync(join(repo, 'src-app.js'), 'export const a = 1\n')
  writeFileSync(join(repo, 'test', 't.test.mjs'), 'import { test } from "node:test"\ntest("x", () => {})\n')
  execSync('git add -A && git commit -qm base', { cwd: repo })
  const runtimeRoot = join(repo, '.rt')
  mkdirSync(join(runtimeRoot, 'state'), { recursive: true })
  return {
    repo, runtimeRoot,
    args: { runtimeRoot, changeName: 'c-fc', projectRoot: repo, testRoot: join(repo, 'test'), specBase: join(repo, '.sillyspec'), cwd: repo, env: {} },
  }
}

test('同路径脏文件内容改变（porcelain 行不变）→ 不复用（key-mismatch）', () => {
  const { repo, args } = makeFixture()
  writeFileSync(join(repo, 'src-app.js'), 'export const a = 2\n') // 已跟踪脏文件 content-v1
  assert.equal(recordTestLedger({ ...args, result: { pass: true } }), true, '脏态通过结果落账')
  const hit = consultTestLedger(args)
  assert.equal(hit.reuse, true, '同态复用')
  assert.equal(hit.status, 'reused', '命中 status=reused')

  writeFileSync(join(repo, 'src-app.js'), 'export const a = 3\n') // 同路径内容改（porcelain 行不变）
  const miss = consultTestLedger(args)
  assert.equal(miss.reuse, false, '同路径内容改变 → 不复用')
  assert.equal(miss.reason, 'key-mismatch', '失因 key-mismatch')
  assert.equal(miss.status, 'skipped', '未命中 status=skipped')
})

test('运行环境 probe 变化（env）→ 不复用', () => {
  const { args } = makeFixture()
  assert.equal(recordTestLedger({ ...args, result: { pass: true } }), true)
  const miss = consultTestLedger({ ...args, env: { SILLYSPEC_STEP_GUIDE: '0' } })
  assert.equal(miss.reuse, false, '环境 probe 变化 → 不复用')
  assert.equal(miss.reason, 'key-mismatch', '失因 key-mismatch（环境摘要进键）')
})

test('测试范围变化（local.yaml configDigest/runner 变更）→ 不复用', () => {
  const { repo, args } = makeFixture()
  assert.equal(recordTestLedger({ ...args, result: { pass: true } }), true)
  mkdirSync(join(repo, '.sillyspec'), { recursive: true })
  writeFileSync(join(repo, '.sillyspec', 'local.yaml'), 'commands:\n  test: node test/run-tests.mjs --smoke\n')
  const miss = consultTestLedger(args)
  assert.equal(miss.reuse, false, '测试范围/配置变化 → 不复用')
  assert.equal(miss.reason, 'key-mismatch', '失因 key-mismatch（configDigest 进键）')
})

test('测试面摘要读取失败 → 不复用且 reason 标明 test-face-unreadable', () => {
  const { repo, runtimeRoot } = makeFixture()
  const args = {
    runtimeRoot, changeName: 'c-fc-face', projectRoot: repo,
    testRoot: join(repo, 'no-such-test-dir'), // 测试面不可读 → computeTestFaceDigest 返回 null
    specBase: join(repo, '.sillyspec'), cwd: repo, env: {},
  }
  const miss = consultTestLedger(args)
  assert.equal(miss.reuse, false, '摘要读取失败 → 不复用')
  assert.match(String(miss.reason), /test-face-unreadable/, 'reason 标明 test-face-unreadable')
  assert.match(String(miss.reason), /fail-closed/, '保持 fail-closed 前缀')
  assert.equal(miss.keyReason, 'test-face-unreadable', 'keyReason 细分')
  assert.equal(miss.status, 'skipped', '未命中 status=skipped')
  assert.equal(recordTestLedger({ ...args, result: { pass: true } }), false, '键不可得 → 不记账')
})

test('门禁证据三态投影可区分（reused / executed / skipped）且按变更过滤', () => {
  const { repo, args } = makeFixture()
  assert.equal(recordTestLedger({ ...args, result: { pass: true } }), true)
  const hit = consultTestLedger(args)
  const evReused = projectTestGateEvidence({ changeName: 'c-fc', consult: hit, executed: false })
  assert.equal(evReused.status, 'reused', '账本命中 → reused')
  assert.equal(evReused.change, 'c-fc', '证据带变更归属')
  assert.ok(evReused.ranAt, 'reused 证据回放 ranAt')

  // 未命中 + 实际执行通过 → executed
  writeFileSync(join(repo, 'src-app.js'), 'export const a = 9\n')
  const miss = consultTestLedger(args)
  assert.equal(miss.reuse, false)
  const evExecuted = projectTestGateEvidence({ changeName: 'c-fc', consult: miss, executed: true })
  assert.equal(evExecuted.status, 'executed', '未命中但实跑通过 → executed')
  assert.match(evExecuted.reason, /key-mismatch/, 'executed 证据保留账本失因')

  // 未命中且未执行 → skipped
  const evSkipped = projectTestGateEvidence({ changeName: 'c-fc', consult: miss, executed: false })
  assert.equal(evSkipped.status, 'skipped', '未命中未执行 → skipped')
  // 无变更上下文 → skipped
  assert.equal(projectTestGateEvidence({ changeName: null, consult: null }).status, 'skipped', '无变更上下文 → skipped')

  // 三态互斥可区分
  assert.equal(new Set([evReused.status, evExecuted.status, evSkipped.status]).size, 3, '三态互不相同')

  // 按变更过滤
  const entries = [
    evReused,
    { ...evExecuted, change: 'other-change' },
    { ...evSkipped, change: 'c-fc' },
  ]
  const mine = filterTestGateEvidenceByChange(entries, 'c-fc')
  assert.equal(mine.length, 2, '按变更过滤只留本变更证据')
  assert.ok(mine.every((e) => e.change === 'c-fc'), '全部行 change === c-fc')
  assert.deepEqual(filterTestGateEvidenceByChange(entries, ''), [], '空变更名 → 空')
})
