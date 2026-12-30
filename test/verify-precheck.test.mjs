/**
 * verify-precheck.test.mjs — FR-02（2026-12-30-verify-plan-dedup-and-reuse）
 *
 * 覆盖：record → consume 命中（同命令同 cwd exit0 未过期）并一次性消费；
 * 缺文件/损坏/schema 不符/命令不等/cwd 不等/失败结果/过期 → 一律不消费（fail-closed）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  recordPrecheckEvidence, consumePrecheckEvidence, precheckFilePath, PRECHECK_SCHEMA,
} from '../src/verify-precheck.js'
import { runVerifyLintCheck } from '../src/verify-postcheck.js'

const CMD = 'node test/check-syntax.mjs'

function mkSpec() {
  const root = mkdtempSync(join(tmpdir(), 'vpc-'))
  const specBase = join(root, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  const g = (a) => {
    const r = spawnSync('git', a, { cwd: root, encoding: 'utf8' })
    assert.equal(r.status, 0, `git ${a.join(' ')} 失败：${(r.stderr || r.stdout || '').slice(0, 200)}`)
  }
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  writeFileSync(join(root, 'a.txt'), '1\n')
  g(['add', 'a.txt']); g(['commit', '-q', '-m', 'init'])
  return { root, specBase, cleanup: () => { try { rmSync(root, { recursive: true, force: true }) } catch { /* Windows 句柄延迟 */ } } }
}

test('FR-02 外供证据命中：同命令同 cwd exit0 未过期 → 消费并一次性删除', () => {
  const { root, specBase, cleanup } = mkSpec()
  try {
    const fp = recordPrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, exitCode: 0, durationMs: 24733, stdout: 'Checked 1349 JavaScript files\n', now: 1000 })
    assert.ok(fp && existsSync(fp), '证据文件落盘')
    const r1 = consumePrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, now: 2000 })
    assert.equal(r1.hit, true, `命中（reason=${r1.reason || ''}）`)
    assert.equal(r1.evidence.exitCode, 0)
    assert.equal(r1.evidence.durationMs, 24733)
    assert.match(r1.evidence.stdoutTail, /Checked 1349 JavaScript files/)
    assert.equal(existsSync(fp), false, '一次性消费：读完即删')
    const r2 = consumePrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, now: 3000 })
    assert.equal(r2.hit, false, '同证据不二次消费')
    assert.equal(r2.reason, 'no_evidence')
  } finally { cleanup() }
})

test('FR-02 命令归一相等命中；命令不等不消费', () => {
  const { root, specBase, cleanup } = mkSpec()
  try {
    recordPrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, exitCode: 0, durationMs: 100, stdout: 'ok', now: 1000 })
    const hit = consumePrecheckEvidence({ specBase, name: 'lint', command: 'node  test/check-syntax.mjs', cwd: root, now: 2000 })
    assert.equal(hit.hit, true, '空白归一后同命令 → 命中')
    recordPrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, exitCode: 0, durationMs: 100, stdout: 'ok', now: 1000 })
    const miss = consumePrecheckEvidence({ specBase, name: 'lint', command: 'node test/other-lint.mjs', cwd: root, now: 2000 })
    assert.equal(miss.hit, false)
    assert.equal(miss.reason, 'command_mismatch')
    assert.ok(existsSync(precheckFilePath({ specBase, name: 'lint' })), '不命中不删除证据')
  } finally { cleanup() }
})

test('FR-02 fail-closed：cwd 不等 / 过期 / 失败结果 / 损坏 / schema 不符 / 缺文件', () => {
  const { root, specBase, cleanup } = mkSpec()
  try {
    // 缺文件
    assert.equal(consumePrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, now: 1 }).reason, 'no_evidence')
    // cwd 不等
    recordPrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, exitCode: 0, durationMs: 1, stdout: 'ok', now: 1000 })
    const cwdMiss = consumePrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: join(root, 'other'), now: 2000 })
    assert.equal(cwdMiss.hit, false)
    assert.equal(cwdMiss.reason, 'cwd_mismatch')
    // 过期（默认 10 分钟）
    const expired = consumePrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, now: 1000 + 10 * 60 * 1000 + 1 })
    assert.equal(expired.hit, false)
    assert.equal(expired.reason, 'expired')
    // 失败结果
    recordPrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, exitCode: 1, durationMs: 1, stdout: '', now: 1000 })
    const failMiss = consumePrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, now: 2000 })
    assert.equal(failMiss.hit, false)
    assert.equal(failMiss.reason, 'not_passed')
    // 损坏 JSON
    const fp = precheckFilePath({ specBase, name: 'lint' })
    writeFileSync(fp, '{not-json')
    const corrupt = consumePrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, now: 2000 })
    assert.equal(corrupt.hit, false)
    assert.equal(corrupt.reason, 'corrupt_evidence')
    // schema 不符
    writeFileSync(fp, JSON.stringify({ schema: 'other-v0', name: 'lint', commandNorm: CMD, cwdNorm: root, exitCode: 0, createdAt: 1000 }))
    const schemaMiss = consumePrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, now: 2000 })
    assert.equal(schemaMiss.hit, false)
    assert.equal(schemaMiss.reason, 'schema_mismatch')
    // name 不符
    recordPrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, exitCode: 0, durationMs: 1, stdout: 'ok', now: 1000 })
    const nameMiss = consumePrecheckEvidence({ specBase, name: 'metrics', command: CMD, cwd: root, now: 2000 })
    assert.equal(nameMiss.hit, false)
    assert.equal(nameMiss.reason, 'no_evidence')
    assert.equal(PRECHECK_SCHEMA, 'sillyspec-verify-precheck-v1')
  } finally { cleanup() }
})

test('FR-02 未来时间戳（超容忍）不消费；Windows 反斜杠 cwd 变体归一相等命中', () => {
  const { root, specBase, cleanup } = mkSpec()
  try {
    recordPrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, exitCode: 0, durationMs: 1, stdout: 'ok', now: 100_000_000 })
    const future = consumePrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, now: 1000 })
    assert.equal(future.hit, false)
    assert.equal(future.reason, 'expired')
    recordPrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, exitCode: 0, durationMs: 1, stdout: 'ok', now: 1000 })
    const slashVariant = root.replace(/\//g, '\\')
    const hit = consumePrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: slashVariant, now: 2000 })
    assert.equal(hit.hit, true, `cwd 路径分隔符变体归一后命中（reason=${hit.reason || ''}）`)
  } finally { cleanup() }
})

test('FR-02 代码面漂移不消费（face 一致性）：改代码文件后旧外供证据失效', () => {
  const { root, specBase, cleanup } = mkSpec()
  try {
    recordPrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, exitCode: 0, durationMs: 100, stdout: 'ok', now: 1000 })
    writeFileSync(join(root, 'a.txt'), '2\n') // 改代码内容（dirty 面指纹变）
    const miss = consumePrecheckEvidence({ specBase, name: 'lint', command: CMD, cwd: root, now: 2000 })
    assert.equal(miss.hit, false)
    assert.equal(miss.reason, 'face_mismatch')
    assert.ok(existsSync(precheckFilePath({ specBase, name: 'lint' })), '不命中不删除证据')
  } finally { cleanup() }
})

test('FR-02 runVerifyLintCheck 消费同轮外供证据：命中返回 passed（不 spawn）；消费后走原路真跑', () => {
  const { root, specBase, cleanup } = mkSpec()
  try {
    const lintCmd = 'node should-not-run.js'
    writeFileSync(join(specBase, 'local.yaml'), `commands:\n  lint: "${lintCmd}"\n`)
    recordPrecheckEvidence({ specBase, name: 'lint', command: lintCmd, cwd: root, exitCode: 0, durationMs: 12345, stdout: 'Checked 10 JavaScript files\n', now: Date.now() })
    const r = runVerifyLintCheck({ cwd: root, specBase })
    assert.equal(r.status, 'passed', `预检命中 passed（实际 ${r.status} / ${r.reason || ''}）`)
    assert.equal(r.reusedFrom, 'precheck')
    assert.equal(r.durationMs, 12345, '真实 durationMs 保留')
    assert.match(r.outputTail || '', /Checked 10 JavaScript files/, '输出尾部保留')
    assert.ok(r.tally && typeof r.tally.totalRuns === 'number', 'tally 照常记')
    const r2 = runVerifyLintCheck({ cwd: root, specBase })
    assert.notEqual(r2.status, 'passed', '证据已一次性消费 → 走原路真跑（命令不存在 → 非 passed）')
  } finally { cleanup() }
})
