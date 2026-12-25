/**
 * agent-efficiency.test.mjs — eval-report 评估工具单测（2026-12-24-agent-eval-harness task-05）
 *
 * 覆盖：JSONL 解析与未知行忽略、EvalReport 字段、异常行为计数、基线比较、待人工复核、Markdown/JSON 渲染。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const {
  parseSessionLogFile,
  parseSessionLogDir,
  buildEvalReport,
  renderEvalReportJson,
  renderEvalReportMarkdown,
  EVAL_REPORT_SCHEMA_VERSION,
  EVAL_REPORT_USAGE,
} = await import(pathToFileURL(join(ROOT, '..', 'src', 'eval-report.js')).href)

const T = (sec) => `2026-12-24T10:00:${String(sec).padStart(2, '0')}.000Z`

function assistant(sec, blocks, usage) {
  return {
    type: 'assistant',
    timestamp: T(sec),
    message: { content: blocks, ...(usage ? { usage } : {}) },
  }
}

function toolResult(sec, toolUseId, text, isError = false) {
  return {
    type: 'user',
    timestamp: T(sec),
    message: { content: [{ type: 'tool_result', tool_use_id: toolUseId, is_error: isError, content: text }] },
  }
}

function sampleEntries() {
  return [
    assistant(0, [{ type: 'tool_use', id: 'u1', name: 'Read', input: { file_path: '/repo/sillyspec/src/flow.js' } }], { input_tokens: 100, output_tokens: 10 }),
    toolResult(1, 'u1', 'source'),
    assistant(2, [{ type: 'tool_use', id: 'u2', name: 'Bash', input: { command: 'node --test test/a.test.mjs' } }], { input_tokens: 200, output_tokens: 20 }),
    toolResult(3, 'u2', 'pass'),
    assistant(4, [{ type: 'tool_use', id: 'u3', name: 'Bash', input: { command: 'node --test test/a.test.mjs' } }], { input_tokens: 100, output_tokens: 10 }),
    toolResult(5, 'u3', 'pass'),
    assistant(6, [{ type: 'tool_use', id: 'u4', name: 'Bash', input: { command: 'sillyspec bogus --x' } }], { input_tokens: 50, output_tokens: 5 }),
    toolResult(7, 'u4', '⛔ 阻断 [usage_error]\n当前阶段 —\n阻断原因 参数形态错误', true),
    { type: 'assistant', timestamp: T(8), message: { content: [{ type: 'text', text: 'done' }] } },
    { type: 'user', timestamp: T(9), message: { content: 'thanks' } },
  ]
}

test('parseSessionLogFile：合法行入 entries，非法行计入 ignoredLines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eval-report-'))
  try {
    const f = join(dir, 's.jsonl')
    writeFileSync(f, ['{"a":1}', 'not-json', '', '{"b":2}'].join('\n') + '\n')
    const r = parseSessionLogFile(f)
    assert.equal(r.entries.length, 2)
    assert.equal(r.ignoredLines, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('parseSessionLogDir：递归读取 .jsonl 并合并', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eval-report-dir-'))
  try {
    mkdirSync(join(dir, 'sub'))
    writeFileSync(join(dir, 'a.jsonl'), '{"a":1}\n')
    writeFileSync(join(dir, 'sub', 'b.jsonl'), '{"b":2}\n')
    writeFileSync(join(dir, 'skip.txt'), 'x\n')
    const r = parseSessionLogDir(dir)
    assert.equal(r.entries.length, 2)
    assert.equal(r.files.length, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('buildEvalReport：字段汇总与异常行为计数', () => {
  // 2026-12-25 FR-02：验证命令识别改为项目派生（不再内置词表）——本用例显式提供派生集；badParams 素材改为契约标记信号
  const report = buildEvalReport({ entries: sampleEntries(), changeType: 'v3', derivedVerification: { commands: ['node --test test/a.test.mjs'], plansByChange: {} } })
  assert.equal(report.schemaVersion, 2)
  assert.equal(report.changeType, 'v3')
  assert.equal(report.durationMs, 9000)
  assert.equal(report.userWaitMs, 1000)
  assert.equal(report.cliMs, 1000)
  assert.equal(report.toolCalls, 4)
  assert.equal(report.inputTokens, 450)
  assert.equal(report.outputTokens, 45)
  assert.equal(report.anomalies.sourceReads, 1)
  assert.equal(report.anomalies.duplicateVerifications, 1)
  assert.equal(report.anomalies.badParams, 1)
  assert.equal(report.anomalies.wastedQuestions, 0)
  assert.equal(report.verdict, 'fail')
  assert.match(report.blockReason, /异常行为合计 3 次/)
  assert.ok(report.needsHumanReview.some((s) => s.includes('工具源码读取')))
})

test('buildEvalReport：无异常 + 无复核项 → pass；未知行 → needs_human_review', () => {
  const clean = [
    assistant(0, [{ type: 'tool_use', id: 'u1', name: 'Bash', input: { command: 'echo hi' } }], { input_tokens: 3, output_tokens: 2 }),
    toolResult(1, 'u1', 'hi'),
  ]
  const r1 = buildEvalReport({ entries: clean })
  assert.equal(r1.verdict, 'pass')
  assert.equal(r1.needsHumanReview.length, 0)

  const r2 = buildEvalReport({ entries: clean, ignoredLines: 2 })
  assert.equal(r2.verdict, 'needs_human_review')
  assert.ok(r2.needsHumanReview.some((s) => s.includes('2 行')))
})

test('buildEvalReport：Baseline 比较给出 delta', () => {
  const report = buildEvalReport({
    entries: sampleEntries(),
    baseline: { toolCalls: 8, tokens: 900 },
  })
  assert.deepEqual(report.baselineComparison, { toolCallsDelta: -50, tokenDelta: -45 })
})

test('renderEvalReportJson / Markdown：输出可读且 JSON 可解析', () => {
  const report = buildEvalReport({ entries: sampleEntries(), changeType: 'micro' })
  const json = renderEvalReportJson(report)
  assert.deepEqual(JSON.parse(json), report)
  const md = renderEvalReportMarkdown(report)
  assert.ok(md.includes('# Agent 工作流效率评估报告'))
  assert.ok(md.includes('变更类型：micro'))
  assert.ok(md.includes('异常行为'))
})

test('导出常量契约：EvalReport schemaVersion=2（2026-12-25 FR-01 升版）与 EVAL_REPORT_USAGE 非空（引用方：tests）', () => {
  assert.equal(EVAL_REPORT_SCHEMA_VERSION, 2)
  assert.ok(typeof EVAL_REPORT_USAGE === 'string' && EVAL_REPORT_USAGE.length > 0)
})
