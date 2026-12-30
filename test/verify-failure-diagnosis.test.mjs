/**
 * verify-failure-diagnosis.test.mjs — FR-04 / FR-02 纯函数单测：
 * 抽取矩阵（Node TAP/spec、pytest、vitest/jest、ESLint、tsc、shell 兜底、首错在日志开头、
 * 多失败、Windows/中文路径、非 UTF-8）、超时/无输出/被杀分类、脱敏截断与结构化字段。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  VERIFY_DIAGNOSIS_SCHEMA,
  extractFailureEntries,
  buildVerifyFailureDiagnosis,
  formatVerifyFailureLines,
  classifyFailureKind,
  redactDiagnosticText,
  summarizeVerifyFailure,
} from '../src/verify-diagnosis.js'

// 真实案例（2026-12-30-rewrite-agents-instruction-template 二次 flow done）output_tail 摘录
const CASE_SPEC_OUTPUT = `ℹ tests 18
ℹ suites 0
ℹ pass 17
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 20275.5839

✖ failing tests:

test at test\\lint-parallel.test.mjs:22:1
✖ L2 实际运行：lint 全绿且单次 <120s（旧串行 124s） (20164.8227ms)
  AssertionError [ERR_ASSERTION]: lint exit 0（实际 1）

  ❌ 未引用导出 1 项（src/ 死码：src+test 其余文件零引用，见 22e-b 裁决）：
    - src/flow-draft.js: export \`repairDesignStructure\` 在 src/+test/ 其余文件零引用


  1 !== 0

      at TestContext.<anonymous> (file:///C:/Users/qinyi/IdeaProjects/sillyspec/test/lint-parallel.test.mjs:26:10)
      at Test.runInAsyncScope (node:async_hooks:227:14)
`

const CASE_TAP_OUTPUT = `TAP version 13
# Subtest: L2 实际运行：lint 全绿且单次 <120s（旧串行 124s）
not ok 12 - L2 实际运行：lint 全绿且单次 <120s（旧串行 124s）
  ---
  duration_ms: 123
  type: 'test'
  location: 'test/lint-parallel.test.mjs:22:1'
  error: |-
    lint exit 0（实际 1）
    ❌ 未引用导出 2 项（src/ 死码）：
      - src/flow-validity.js: export \`DECLARATION_HEADING\` 在 src/+test/ 其余文件零引用
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 0
  actual: 1
  operator: 'strictEqual'
  ...
ok 13 - FR-01：模板选道表完整流程行与 AGENTS.md 逐字同款
ok 14 - FR-01：模板全文不含五阶段
1..14
`

test('抽取矩阵：Node spec reporter 案例输出——位置、断言、预期/实际、底层错误与已通过数', () => {
  const r = extractFailureEntries(CASE_SPEC_OUTPUT)
  assert.equal(r.runner, 'node-spec')
  assert.equal(r.extraction, 'structured')
  assert.equal(r.failures_total, 1)
  assert.equal(r.failures.length, 1)
  const f = r.failures[0]
  assert.match(f.test_name, /L2 实际运行/)
  assert.equal(f.location, 'test/lint-parallel.test.mjs:22:1', '位置归一为正斜杠相对路径')
  assert.equal(f.error_type, 'AssertionError')
  assert.match(f.message, /lint exit 0（实际 1）/)
  assert.equal(f.expected, '0')
  assert.equal(f.actual, '1')
  assert.match(f.root_cause, /未引用导出/)
  assert.match(f.root_cause, /src\/flow-draft\.js/)
  assert.match(f.root_cause, /repairDesignStructure/)
  assert.equal(r.passed_count, 17)
  assert.ok(f.raw_excerpt.includes('AssertionError'))
})

test('抽取矩阵：Node TAP reporter 失败块解析（location/error/expected/actual/ok 计数）', () => {
  const r = extractFailureEntries(CASE_TAP_OUTPUT)
  assert.equal(r.runner, 'node-tap')
  assert.equal(r.extraction, 'structured')
  assert.equal(r.failures_total, 1)
  const f = r.failures[0]
  assert.match(f.test_name, /L2 实际运行/)
  assert.equal(f.location, 'test/lint-parallel.test.mjs:22:1')
  assert.equal(f.error_type, 'AssertionError')
  assert.match(f.message, /lint exit 0（实际 1）/)
  assert.equal(f.expected, '0')
  assert.equal(f.actual, '1')
  assert.match(f.root_cause, /未引用导出 2 项/)
  assert.equal(r.passed_count, 2, 'ok 13/ok 14 两条')
})

test('抽取矩阵：pytest FAILED + E 行 + 断言位置', () => {
  const out = `============================= test session starts ==============================
tests/test_math.py::test_add PASSED
=================================== FAILURES ===================================
_________________________________ test_sub _________________________________
tests/test_math.py:12: in test_sub
    assert add(2, 2) == 5
E   AssertionError: assert 4 == 5
E    +  where 4 = add(2, 2)
tests/test_math.py:10: AssertionError
=========================== short test summary info ============================
FAILED tests/test_math.py::test_sub - AssertionError: assert 4 == 5
1 failed, 1 passed in 0.12s
`
  const r = extractFailureEntries(out)
  assert.equal(r.runner, 'pytest')
  assert.equal(r.extraction, 'structured')
  assert.equal(r.failures_total, 1)
  const f = r.failures[0]
  assert.match(f.test_name, /test_sub/)
  assert.ok(f.location && /test_math\.py:12/.test(f.location), `location: ${f.location}`)
  assert.equal(f.error_type, 'AssertionError')
  assert.match(f.message, /assert 4 == 5/)
  assert.match(f.raw_excerpt, /test_sub/)
  assert.equal(r.passed_count, 1)
})

test('抽取矩阵：vitest/jest FAIL + 断言消息（expected/received）', () => {
  const vitest = ` FAIL  test/foo.test.ts > suite > renders title
AssertionError: expected 1 to be 0
 ❯ test/foo.test.ts:8:12
 Test Files  1 failed (1)
      Tests  1 failed | 3 passed (4)
`
  const r = extractFailureEntries(vitest)
  assert.equal(r.extraction, 'structured')
  assert.equal(r.failures_total, 1)
  const f = r.failures[0]
  assert.match(f.test_name, /renders title/)
  assert.equal(f.location, 'test/foo.test.ts:8:12')
  assert.equal(f.error_type, 'AssertionError')
  assert.equal(f.actual, '1')
  assert.equal(f.expected, '0')
  assert.equal(r.passed_count, 3)

  const jest = `FAIL src/a.test.js
  ● suite › case
    Expected: 0
    Received: 1
`
  const r2 = extractFailureEntries(jest)
  assert.equal(r2.failures_total, 1)
  assert.equal(r2.failures[0].expected, '0')
  assert.equal(r2.failures[0].actual, '1')
})

test('抽取矩阵：ESLint 默认格式与 tsc 错误行', () => {
  const eslint = `
C:\\repo\\src\\work.js
  1:1  error  'x' is assigned a value but never used  no-unused-vars
  2:5  warning  unexpected console statement  no-console

✖ 2 problems (1 error, 1 warning)
`
  const r = extractFailureEntries(eslint)
  assert.equal(r.runner, 'eslint')
  assert.equal(r.extraction, 'structured')
  assert.equal(r.failures_total, 2)
  const f = r.failures[0]
  assert.equal(f.location, 'C:/repo/src/work.js:1:1')
  assert.match(f.message, /never used/)
  assert.match(f.message, /no-unused-vars/)
  assert.equal(f.expected, null)

  const tsc = `src/a.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.
src/b.ts(3,1): error TS2304: Cannot find name 'foo'.
`
  const r2 = extractFailureEntries(tsc)
  assert.equal(r2.runner, 'tsc')
  assert.equal(r2.failures_total, 2)
  assert.equal(r2.failures[0].location, 'src/a.ts:12:5')
  assert.match(r2.failures[0].message, /TS2322/)
  assert.equal(r2.failures[0].error_type, 'TS2322')
})

test('抽取矩阵：本仓 lint 死导出汇总输出与 shell 通用兜底', () => {
  const lint = `❌ 未引用导出 2 项（src/ 死码：src+test 其余文件零引用，见 22e-b 裁决）：
  - src/flow-validity.js: export \`DECLARATION_HEADING\` 在 src/+test/ 其余文件零引用
  - src/flow-validity.js: export \`protocolOf\` 在 src/+test/ 其余文件零引用
`
  const r = extractFailureEntries(lint)
  assert.equal(r.extraction, 'structured')
  assert.equal(r.failures_total, 1)
  assert.match(r.failures[0].message, /未引用导出 2 项/)
  assert.match(r.failures[0].root_cause, /src\/flow-validity\.js/)

  const shell = `some info line
Error: db connection refused
  at connect (src/db.js:44:9)
`
  const r2 = extractFailureEntries(shell)
  assert.equal(r2.extraction, 'heuristic')
  assert.equal(r2.failures_total, 1)
  assert.match(r2.failures[0].message, /db connection refused/)
  assert.equal(r2.failures[0].error_type, 'Error')
})

test('首错在日志开头：长输出/尾部全绿也能拿到首个真实失败，不靠 tail', () => {
  const head = `✖ failing tests:\n\n✖ 首个失败用例 (5ms)\n  AssertionError: boom\n      at Context.<anonymous> (test/first.test.mjs:3:7)\n`
  const tail = Array.from({ length: 200 }, (_, i) => `✔ 通过用例 ${i} (1ms)`).join('\n')
  const r = extractFailureEntries(head + tail)
  assert.equal(r.failures_total, 1)
  assert.equal(r.failures[0].location, 'test/first.test.mjs:3:7')
  assert.match(r.failures[0].message, /boom/)

  // 多失败：保留首错、计数全量、条数封顶
  const multi = head + Array.from({ length: 8 }, (_, i) => `\n✖ 失败 ${i} (1ms)\n  AssertionError: e${i}\n      at Context.<anonymous> (test/f${i}.test.mjs:${i + 1}:1)\n`).join('')
  const rm = extractFailureEntries(multi)
  assert.equal(rm.failures_total, 9)
  assert.equal(rm.failures.length, 5, '失败条目列表封顶 5 条（首错保留）')
  assert.match(rm.failures[0].test_name, /首个失败用例/)
})

test('Windows 路径、中文路径、非 UTF-8 替换符与无输出/超时/被杀/命令不存在分类', () => {
  const win = `✖ failing tests:\n\ntest at test\\中文\\失败.test.mjs:12:3\n✖ 中文用例 (3ms)\n  AssertionError: 失败消息\n`
  const r = extractFailureEntries(win, { cwd: 'C:\\Users\\qinyi\\repo' })
  assert.equal(r.failures[0].location, 'test/中文/失败.test.mjs:12:3')
  assert.match(r.failures[0].message, /失败消息/)

  const nonUtf8 = `Error: bad bytes �� end`
  const r2 = extractFailureEntries(nonUtf8)
  assert.equal(r2.failures_total, 1)
  assert.match(r2.failures[0].message, /bad bytes/)

  assert.equal(classifyFailureKind({ exitCode: 1, output: 'Error: x' }), 'exit-nonzero')
  assert.equal(classifyFailureKind({ exitCode: null, timedOut: true, output: '' }), 'timeout')
  assert.equal(classifyFailureKind({ exitCode: null, signal: 'SIGKILL', output: '' }), 'killed')
  assert.equal(classifyFailureKind({ exitCode: 1, output: '   ' }), 'no-output')
  assert.equal(classifyFailureKind({ exitCode: 1, output: "'foo' is not recognized as an internal or external command" }), 'command-not-found')
  assert.equal(classifyFailureKind({ exitCode: null, error: 'spawn ENOENT' }), 'spawn-error')

  const empty = extractFailureEntries('')
  assert.equal(empty.extraction, 'raw-only')
  assert.equal(empty.failures_total, 0)
})

test('脱敏、截断与结构化字段：凭据打码、未知显式 null、attribution 默认 unknown', () => {
  const red = redactDiagnosticText('api_key=sk-secret123 password: hunter2 Authorization: Bearer eyJabc.def ghp_abcdefghijklmnopqrstuvwxyz0123456789 https://user:pass@example.com/x')
  assert.ok(!red.includes('sk-secret123'), red)
  assert.ok(!red.includes('hunter2'), red)
  assert.ok(!red.includes('eyJabc.def'), red)
  assert.ok(!red.includes('ghp_abcdefghijklm'), red)
  assert.ok(!red.includes('user:pass@'), red)
  assert.ok(red.includes('[REDACTED]'))

  const longMsg = 'AssertionError: ' + 'x'.repeat(600)
  const r = extractFailureEntries(`Error: ${longMsg}`)
  assert.ok(r.failures[0].message.length <= 200, `message 截断：${r.failures[0].message.length}`)
  assert.ok(r.failures[0].raw_excerpt.length <= 400, `raw_excerpt 截断：${r.failures[0].raw_excerpt.length}`)

  const diag = buildVerifyFailureDiagnosis({
    change: '2026-12-30-demo',
    runId: '20261230023527',
    ranAt: '2026-12-30T02:35:27.019Z',
    resultPath: 'C:/repo/.sillyspec/.runtime/verify-runs/20261230023527/test-result.json',
    items: [
      { name: 'test', kind: 'test', status: 'failed', command: 'node --test a.test.mjs', cwd: 'C:/repo', exitCode: 1, durationMs: 21311, output: CASE_SPEC_OUTPUT },
      { name: 'lint', kind: 'lint', status: 'passed', command: 'node test/check-syntax.mjs', exitCode: 0 },
    ],
  })
  assert.equal(diag.schema, VERIFY_DIAGNOSIS_SCHEMA)
  assert.equal(diag.change, '2026-12-30-demo')
  assert.equal(diag.run_id, '20261230023527')
  assert.equal(diag.items.length, 1)
  assert.equal(diag.items[0].name, 'test')
  assert.equal(diag.items[0].exit_code, 1)
  assert.equal(diag.items[0].failure_kind, 'exit-nonzero')
  assert.equal(diag.items[0].extraction, 'structured')
  assert.equal(diag.items[0].command, 'node --test a.test.mjs')
  assert.equal(diag.items[0].cwd, 'C:/repo')
  assert.deepEqual(diag.passed_items.map((p) => p.name), ['lint'])
  assert.deepEqual(diag.attribution, { verdict: 'unknown', confidence: 'unknown', evidence: [] })
  assert.ok(diag.summary.length > 0 && diag.summary.length <= 400)
  // 缺证据字段必须显式为 null 并登记 unknowns
  assert.ok('signal' in diag.items[0] && diag.items[0].signal === null)
  assert.ok('location' in diag.items[0].failures[0])
  const unknownDiag = buildVerifyFailureDiagnosis({
    change: 'x', items: [{ name: 'test', kind: 'test', status: 'failed', exitCode: 1, output: '', command: 'node x.js' }],
  })
  assert.equal(unknownDiag.items[0].extraction, 'raw-only')
  assert.equal(unknownDiag.items[0].failure_kind, 'no-output')
  assert.ok(unknownDiag.items[0].unknowns.includes('failures'))
  assert.equal(unknownDiag.attribution.verdict, 'unknown')

  // 摘要与渲染：含失败项/位置/根因/证据/复现/恢复，且不编造归属
  const lines = formatVerifyFailureLines(diag, { change: '2026-12-30-demo', resumeCommand: 'sillyspec flow done --change 2026-12-30-demo' })
  const text = lines.join('\n')
  assert.match(text, /验证失败/)
  assert.match(text, /L2 实际运行/)
  assert.match(text, /test\/lint-parallel\.test\.mjs:22:1/)
  assert.match(text, /lint exit 0/)
  assert.match(text, /未引用导出/)
  assert.match(text, /已通过/)
  assert.match(text, /lint/)
  assert.match(text, /证据/)
  assert.match(text, /20261230023527/)
  assert.match(text, /复现/)
  assert.match(text, /node --test a\.test\.mjs/)
  assert.match(text, /恢复/)
  assert.match(text, /sillyspec flow done --change 2026-12-30-demo/)
  assert.match(text, /归属.*unknown/)
  assert.ok(lines.length <= 16, `渲染行数受控：${lines.length}`)

  const sum = summarizeVerifyFailure(diag)
  assert.equal(sum.run_id, '20261230023527')
  assert.deepEqual(sum.failed_items, ['test'])
  assert.ok(sum.summary.length <= 400)
  assert.equal(sum.result_path, 'C:/repo/.sillyspec/.runtime/verify-runs/20261230023527/test-result.json')
})
