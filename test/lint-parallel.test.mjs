/**
 * 2026-11-30-lint-parallel 回归：语法检查并发池 + 导出扫描 token 集合判定。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { recordPrecheckEvidence } from '../src/verify-precheck.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('L1 源码契约：并发池 spawn + tokenSets 判定（无串行 loop / 无逐符号正则）', () => {
  const src = readFileSync(join(ROOT, 'test/check-syntax.mjs'), 'utf8')
  assert.ok(/spawn\(process\.execPath, \['--check'/.test(src), '语法检查经 spawn 并发')
  assert.ok(/CHECK_LIMIT/.test(src), '并发上限常量')
  assert.ok(!/for \(const file of allFiles\) \{\s*execFileSync/.test(src), '旧串行 loop 已移除')
  assert.ok(/tokenSets\s*=\s*allContent\.map/.test(src), '导出扫描用一次 tokenize 集合')
  assert.ok(!/new RegExp\(`\\\\b\$\{sym\}/.test(src), '逐符号新建正则已移除')
})

test('L2 实际运行：lint 全绿且单次 <120s（旧串行 124s）', () => {
  const t0 = Date.now()
  const r = spawnSync(process.execPath, [join(ROOT, 'test/check-syntax.mjs')], { cwd: ROOT, encoding: 'utf8', timeout: 180_000 })
  const ms = Date.now() - t0
  assert.equal(r.status, 0, `lint exit 0（实际 ${r.status}）\n${(r.stdout || '') + (r.stderr || '')}`.slice(0, 1200))
  assert.ok(/Checked \d+ JavaScript files/.test(r.stdout || ''), '输出含检查统计')
  assert.ok(ms < 120_000, `单次 <120s（实际 ${ms}ms）`)
  // 2026-12-30-verify-plan-dedup-and-reuse FR-02：真实运行通过后记录结构化外供证据——同轮独立
  // lint 门同命令同 cwd 时据此复用（避免同轮二次完整 lint）；断言逐字保留，单跑/CI 真实运行不受影响。
  try {
    recordPrecheckEvidence({
      specBase: join(ROOT, '.sillyspec'), name: 'lint',
      command: 'node test/check-syntax.mjs', cwd: ROOT,
      exitCode: r.status, durationMs: ms, stdout: r.stdout, stderr: r.stderr,
    })
  } catch { /* 记录 best-effort，不影响测试断言 */ }
})
