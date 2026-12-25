/**
 * eval-report-platform-export.test.mjs — 合并后独立复核返修（2026-12-25-agent-efficiency-review-fix / FR-01·FR-02）
 *
 * 反例来源（用户 2026-12-25 复核清单）：
 *   P0-1 真实平台导出 ZIP 解压目录（full.json：125 条日志 / 33 次工具调用 / 86484 输入 Token / 8716 输出 Token）
 *       评估全零且 verdict=pass；空目录同样 pass。
 *   P0-2 help 正常输出含「用法:」被判参数错误；gate_failed 正常验证失败被判参数错误；
 *       手工 Vitest + flow done 同款验证重复漏报；分类依赖封闭词表。
 * 夹具：test/fixtures/eval/platform-export/full.json（真实 SillyHub 导出，内容裁剪脱敏，结构与计数保真）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'

const ROOT = dirname(fileURLToPath(import.meta.url))
const BIN = join(ROOT, '..', 'bin', 'sillyspec.js')
const FIXTURE_DIR = join(ROOT, 'fixtures', 'eval', 'platform-export')
const M = await import(pathToFileURL(join(ROOT, '..', 'src', 'eval-report.js')).href)
const {
  EVAL_REPORT_SCHEMA_VERSION, PLATFORM_EXPORT_VERSION, isPlatformExport, parseSessionInput, adaptPlatformExport, buildEvalReport,
  classifyCliResult, deriveVerificationCommands, normalizeCommand, crossCheckReports,
} = M

function tmp(name) {
  // 带 .sillyspec 骨架的临时项目根（非 init 类命令要求已初始化项目根——与 cli-result-wiring 夹具同款）
  const d = mkdtempSync(join(tmpdir(), `eval-p0-${name}-`))
  mkdirSync(join(d, '.sillyspec', 'changes'), { recursive: true })
  return d
}
function runCli(cwd, args) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, SILLYSPEC_NO_BANNER: '1' } })
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}
function parseStdoutJson(stdout) {
  // CLI 可能有前置提示行（cwd 锚定），取首个 '{' 起的 JSON 块
  const i = stdout.indexOf('{')
  assert.ok(i !== -1, `stdout 应含 JSON（实际头：${stdout.slice(0, 120)}）`)
  return JSON.parse(stdout.slice(i))
}

// ───────────────────────── FR-01：真实导出结构 + 无效输入不 pass ─────────────────────────

test('FR-01 真实平台导出夹具：parseSessionInput/adaptPlatformExport 识别 full.json，计数与 Token 保真（125/33/86484/8716）', () => {
  assert.equal(typeof parseSessionInput, 'function', 'parseSessionInput 导出在场')
  assert.equal(typeof adaptPlatformExport, 'function', 'adaptPlatformExport 导出在场')
  const parsed = parseSessionInput(FIXTURE_DIR)
  assert.ok(Array.isArray(parsed.sources) && parsed.sources.length === 1, '识别 1 个输入源')
  assert.equal(parsed.sources[0].kind, 'platform-export', '来源类型 platform-export')
  assert.equal(parsed.sources[0].logs, 125, '日志 125 条')
  const full = JSON.parse(readFileSync(join(FIXTURE_DIR, 'full.json'), 'utf8'))
  assert.equal(isPlatformExport(full), true, '平台导出识别信号 export_version+logs')
  assert.equal(isPlatformExport({ logs: [] }), false, '缺 export_version 不识别（fail-closed）')
  assert.equal(PLATFORM_EXPORT_VERSION, 1, '评估器按 export_version=1 结构解析')
  const rep = buildEvalReport({ entries: parsed.entries, inputSources: parsed.sources, tokens: parsed.tokens, ignoredLines: parsed.ignoredLines })
  assert.equal(rep.schemaVersion, 2, 'schemaVersion 升 2')
  assert.equal(rep.inputValid, true, '有效输入')
  assert.equal(rep.toolCalls, 33, 'toolCalls=33（修复前为 0）')
  assert.equal(rep.inputTokens, 86484, 'inputTokens=86484（runs 求和）')
  assert.equal(rep.outputTokens, 8716, 'outputTokens=8716')
})

test('FR-01 适配事件流形态：tool_use ↔ tool_result 按 id 配对，user_input 为真实用户轮，is_error 缺席记 null', () => {
  const full = JSON.parse(readFileSync(join(FIXTURE_DIR, 'full.json'), 'utf8'))
  const adapted = adaptPlatformExport(full)
  const entries = Array.isArray(adapted) ? adapted : adapted.entries
  const toolUses = []
  const results = new Map()
  let userTurns = 0
  for (const e of entries) {
    const content = e.message && Array.isArray(e.message.content) ? e.message.content : []
    if (e.type === 'assistant') for (const b of content) if (b.type === 'tool_use') toolUses.push(b)
    if (e.type === 'user') {
      const tr = content.filter((b) => b.type === 'tool_result')
      if (tr.length === 0 && content.length > 0) userTurns++
      for (const b of tr) results.set(b.tool_use_id, b)
    }
  }
  assert.equal(toolUses.length, 33, 'tool_use 33')
  assert.equal(userTurns, 1, '真实用户轮 1（其余 user_input 行无或仅附件标记）')
  const paired = toolUses.filter((u) => results.has(u.id)).length
  assert.equal(paired, 33, '每个 tool_use 都有 tool_result 配对')
  for (const r of results.values()) assert.equal(r.is_error, null, '平台导出不携带 is_error → null（不得伪装 false/true）')
})

test('FR-01 CLI：真实导出目录 --json 输出 toolCalls=33 且 exit 0；空目录 verdict=fail + no_valid_input + exit 2', () => {
  const ok = runCli(tmp('cwd'), ['eval-report', '--input', FIXTURE_DIR, '--json'])
  assert.equal(ok.status, 0, `有效输入 exit 0（stderr 尾：${ok.stderr.slice(-200)}）`)
  const rep = parseStdoutJson(ok.stdout)
  assert.equal(rep.toolCalls, 33)
  assert.equal(rep.inputTokens, 86484)
  assert.equal(rep.outputTokens, 8716)

  const empty = tmp('empty')
  try {
    const bad = runCli(empty, ['eval-report', '--input', empty, '--json'])
    assert.equal(bad.status, 2, `空目录 exit 2（实际 ${bad.status}；stdout 头：${bad.stdout.slice(0, 80)}）`)
    const rep2 = bad.stdout.includes('{') ? parseStdoutJson(bad.stdout) : null
    if (rep2) {
      assert.equal(rep2.verdict, 'fail', '空目录 verdict=fail（修复前 pass）')
      assert.ok(String(rep2.blockReason || '').includes('no_valid_input'), 'blockReason 含 no_valid_input')
    }
    assert.ok(bad.stderr.includes('no_valid_input') || (rep2 && rep2.blockReason), 'stderr 或 JSON 给出 no_valid_input 原因')
  } finally { rmSync(empty, { recursive: true, force: true }) }
})

test('FR-01 无 jsonl 无 full.json 的目录 / 有日志但零 tool_use 零用户轮 → 同样不得 pass（fail + exit 2）', () => {
  const junk = tmp('junk')
  try {
    writeFileSync(join(junk, 'readme.txt'), 'not a log\n')
    const r1 = runCli(junk, ['eval-report', '--input', junk, '--json'])
    assert.equal(r1.status, 2, '非日志目录 exit 2')

    const onlyThinking = {
      export_version: 1, exported_at: '2026-12-24T07:39:02Z', truncated: false, dropped_rows: 0,
      session: { id: 'x', title: 't', runtime_id: null, provider: 'p', status: 'done', created_at: null, last_active_at: null, turn_count: 1, config_snapshot: {} },
      runs: [{ id: 'r', status: 'completed', model: 'm', started_at: '2026-12-24T07:30:00Z', finished_at: '2026-12-24T07:31:00Z', input_tokens: 10, output_tokens: 5, diff_summary: null, error_code: null }],
      logs: [{ id: 'l1', run_id: 'r', timestamp: '2026-12-24T07:30:01Z', channel: 'stdout', content_redacted: '[THINKING] 想了想', tool_kind: null, parent_tool_use_id: null, subagent_type: null, depth: 0, edit_patch: null, metadata: { agent_event: { event_type: 'thinking', type: 'thinking', content: '想了想', seq: 1, session_id: 's', usage: { input_tokens: 0, output_tokens: 0 }, depth: 0 } } }],
      tasks: [], attachments: [],
    }
    const dir = join(junk, '会话_abc'); mkdirSync(dir)
    writeFileSync(join(dir, 'full.json'), JSON.stringify(onlyThinking))
    const r2 = runCli(junk, ['eval-report', '--input', junk, '--json'])
    assert.equal(r2.status, 2, '零 tool_use 零用户轮 exit 2（不得 pass）')
  } finally { rmSync(junk, { recursive: true, force: true }) }
})

test('FR-01 导出 truncated=true / dropped_rows>0 → 进人工复核（不 pass 不 fail）', () => {
  const full = JSON.parse(readFileSync(join(FIXTURE_DIR, 'full.json'), 'utf8'))
  full.truncated = true; full.dropped_rows = 7
  const adapted = adaptPlatformExport(full)
  const entries = Array.isArray(adapted) ? adapted : adapted.entries
  const rep = buildEvalReport({ entries, inputSources: [{ kind: 'platform-export', path: 'x/full.json', logs: full.logs.length, toolCalls: 33 }], tokens: { input: 86484, output: 8716, source: 'runs' }, exportMeta: { truncated: true, droppedRows: 7 } })
  assert.ok(rep.needsHumanReview.some((x) => String(x).includes('截断')), `人工复核含导出截断（实际：${JSON.stringify(rep.needsHumanReview)}）`)
})

// ───────────────────────── FR-02：分类不依赖封闭词表 / 不确定进人工复核 / 交叉验证 ─────────────────────────
// （task-02 追加：help 误判 / gate_failed 误判 / 同款重复漏报 / 派生集为空 / --cross-check）

// ───────────────────────── FR-02：分类查表 / 项目派生 / 同款判定 / 人工复核 / 交叉验证 ─────────────────────────

const T = (sec) => `2026-12-24T10:00:${String(sec).padStart(2, '0')}.000Z`
const assistant = (sec, blocks, usage) => ({ type: 'assistant', timestamp: T(sec), message: { content: blocks, ...(usage ? { usage } : {}) } })
const toolResult = (sec, id, text, isError) => ({ type: 'user', timestamp: T(sec), message: { content: [{ type: 'tool_result', tool_use_id: id, ...(isError === null ? {} : { is_error: isError }), content: text }] } })
const tu = (id, name, input) => ({ type: 'tool_use', id, name, input })
const P02 = [
  assistant(0, [tu('t1', 'Bash', { command: 'sillyspec help flow' })], { input_tokens: 1200, output_tokens: 40 }),
  toolResult(1, 't1', '用法: sillyspec flow <子命令>\n  flow start --change <名> ...\n  flow done --change <名> ...', false),
  assistant(2, [tu('t2', 'Bash', { command: 'sillyspec flow done --change demo' })], { input_tokens: 1500, output_tokens: 60 }),
  toolResult(3, 't2', '⛔ 阻断 [gate_failed]\n当前阶段  ledger\n阻断原因  验证失败（test exit 1）\n下一步    修复后重跑 flow done', true),
  assistant(4, [tu('t3', 'Bash', { command: 'npx vitest run test/x.test.mjs' })], { input_tokens: 900, output_tokens: 80 }),
  toolResult(5, 't3', '✓ test/x.test.mjs (3 tests) 12ms\nTest Files  1 passed (1)', false),
  assistant(6, [tu('t4', 'Bash', { command: 'sillyspec flow done --change demo' })], { input_tokens: 1300, output_tokens: 90 }),
  toolResult(7, 't4', '✅ ledger：验证项 executed: vitest run test/x.test.mjs（exit 0）\n✅ 已归档 demo', false),
]
const DERIVED = { commands: ['vitest run test/x.test.mjs'], plansByChange: { demo: ['vitest run test/x.test.mjs'] } }

test('FR-02 classifyCliResult：help 正常输出（含用法）→ok；gate_failed/test_failed→verification_failure；usage/change 族→usage_error；dirty/approval→blocked；不确定→unknown', () => {
  assert.equal(typeof classifyCliResult, 'function')
  assert.equal(classifyCliResult({ cmd: 'sillyspec help flow', text: '用法: sillyspec flow <子命令>\n  flow start ...', isError: false }), 'ok', 'help 用法行不得判参数错误（修复前误判）')
  assert.equal(classifyCliResult({ cmd: 'sillyspec flow done --change demo', text: '⛔ 阻断 [gate_failed]\n当前阶段 ledger', isError: true }), 'verification_failure', 'gate_failed 是验证失败不是参数错误（修复前误判）')
  assert.equal(classifyCliResult({ cmd: 'sillyspec flow done --change demo', text: '⛔ 阻断 [test_failed]\n当前阶段 ledger', isError: true }), 'verification_failure', 'test_failed 不得零披露')
  assert.equal(classifyCliResult({ cmd: 'sillyspec flow done --change demo', text: '⛔ 阻断 [verify_lint_failed]', isError: true }), 'verification_failure')
  assert.equal(classifyCliResult({ cmd: 'sillyspec flow x', text: '⛔ 阻断 [usage_error]', isError: true }), 'usage_error')
  assert.equal(classifyCliResult({ cmd: 'sillyspec bogus', text: '⛔ 阻断 [unknown_command]', isError: true }), 'usage_error')
  assert.equal(classifyCliResult({ cmd: 'sillyspec flow diff --change nope', text: '⛔ 阻断 [change_missing]', isError: true }), 'usage_error', 'change 族=用法/参数类')
  assert.equal(classifyCliResult({ cmd: 'sillyspec flow done --change demo', text: '⛔ 阻断 [dirty_gap]', isError: true }), 'blocked', 'dirty 族是非验证阻断（披露）')
  assert.equal(classifyCliResult({ cmd: 'sillyspec flow done --change demo', text: '⛔ 阻断 [acceptance_required]', isError: true }), 'blocked')
  assert.equal(classifyCliResult({ cmd: 'sillyspec flow done --change demo', text: '{"sillyspec_result":{"reason_code":"unknown_flag","status":"blocked"}}', isError: true }), 'usage_error', '--json 尾块 sillyspec_result.reason_code 同映射')
  assert.equal(classifyCliResult({ cmd: 'sillyspec flow done --change demo', text: 'Error: something exploded', isError: true }), 'unknown', 'isError 无契约标记且非 exit 2 → 不确定（人工复核）')
  assert.equal(classifyCliResult({ cmd: 'sillyspec flow done --change demo', text: 'usage text\nExit code 2', isError: true }), 'usage_error', 'exit 2 形态 → usage_error')
  assert.equal(classifyCliResult({ cmd: 'sillyspec flow done --change demo', text: '✅ done', isError: null }), 'unknown', '平台导出 is_error 缺席 ∧ sillyspec 命令 ∧ 无标记 → 不确定（人工复核，不猜测）')
  assert.equal(classifyCliResult({ cmd: 'npx vitest run test/x.test.mjs', text: 'Test Files 1 passed', isError: null }), 'ok', 'is_error 缺席但非 sillyspec/派生命令 → ok')
  assert.equal(classifyCliResult({ cmd: 'cat .sillyspec/local.yaml', text: '# m', isError: null }), 'ok', '含 .sillyspec 路径的 cat 不是 sillyspec 命令（独立评审 B-001：路径子串不误伤）')
  assert.equal(classifyCliResult({ cmd: 'cd /repo && git log -- .sillyspec/x', text: 'abc', isError: null }), 'ok', '含 .sillyspec 路径的 git 命令不误伤')
  assert.equal(classifyCliResult({ cmd: 'sillyspec flow done --change demo', text: '⛔ 阻断 [totally_new_code]', isError: true }), 'unknown', '码表外 code → 查表得 null → 不确定（不手抄子集兜底）')
})

test('FR-02 buildEvalReport：help 不计 badParams、gate_failed 计 verificationFailures、手工 vitest + flow done 同款识别重复 1 次；isError 无标记 → needs_human_review', () => {
  const rep = buildEvalReport({ entries: P02, inputSources: [{ kind: 'jsonl', path: 'p02.jsonl', logs: P02.length }], derivedVerification: DERIVED })
  assert.equal(rep.anomalies.badParams, 0, `badParams=0（修复前 2：help 用法行 + gate_failed 误判；实际 ${rep.anomalies.badParams}）`)
  assert.equal(rep.verificationFailures, 1, 'gate_failed 计 verificationFailures 披露')
  assert.equal(rep.anomalies.duplicateVerifications, 1, `手工 vitest 后 flow done 内部同款 → 重复 1 次（修复前 0 漏报；实际 ${rep.anomalies.duplicateVerifications}）`)
  // 其间有代码变更（Edit）→ 合理重测不计重复
  const withEdit = [
    ...P02.slice(0, 6),
    assistant(55, [tu('e1', 'Edit', { file_path: 'test/x.test.mjs' })]),
    toolResult(56, 'e1', 'ok', false),
    ...P02.slice(6),
  ]
  const rep2 = buildEvalReport({ entries: withEdit, inputSources: [{ kind: 'jsonl', path: 'p02.jsonl', logs: withEdit.length }], derivedVerification: DERIVED })
  assert.equal(rep2.anomalies.duplicateVerifications, 0, 'Edit 介入后的同款验证不计重复')
  // 同工具族且计划目标集 ⊇ 手工目标集 → 同款；同族但目标集不含 → 人工复核
  const rep3 = buildEvalReport({ entries: P02, inputSources: [{ kind: 'jsonl', path: 'p02.jsonl', logs: P02.length }], derivedVerification: { commands: ['vitest run'], plansByChange: { demo: ['vitest run test/x.test.mjs test/y.test.mjs'] } } })
  assert.equal(rep3.anomalies.duplicateVerifications, 1, '计划文件集 ⊇ 手工文件集 → 同款计重复')
  const rep4 = buildEvalReport({ entries: P02, inputSources: [{ kind: 'jsonl', path: 'p02.jsonl', logs: P02.length }], derivedVerification: { commands: ['vitest run'], plansByChange: { demo: ['vitest run test/z.test.mjs'] } } })
  assert.equal(rep4.anomalies.duplicateVerifications, 0)
  assert.ok(rep4.needsHumanReview.some((x) => String(x).includes('同款')), '同族参数不同 → 人工复核「疑似同款」')
  // 不确定行为：isError 无契约标记
  const unknownEntries = [
    assistant(0, [tu('u1', 'Bash', { command: 'sillyspec flow done --change demo' })], { input_tokens: 10, output_tokens: 1 }),
    toolResult(1, 'u1', 'Error: exploded', true),
  ]
  const rep5 = buildEvalReport({ entries: unknownEntries, inputSources: [{ kind: 'jsonl', path: 'u.jsonl', logs: 2 }] })
  assert.equal(rep5.verdict, 'needs_human_review', '不确定行为既不 pass 也不 fail')
  assert.ok(rep5.needsHumanReview.some((x) => String(x).includes('无法归类')), '人工复核清单列出无法归类项')
})

test('FR-02 重复验证逐对区间判定：两次同款之间有代码变更即合理重测（多 Edit 序列不误报）——独立复核 task-02 阻断项反例', () => {
  const cmd = 'npx vitest run test/x.test.mjs'
  const run = (sec, id) => [assistant(sec, [tu(id, 'Bash', { command: cmd })], { input_tokens: 5, output_tokens: 1 }), toolResult(sec + 1, id, 'Test Files  1 passed (1)', false)]
  const edit = (sec, id) => [assistant(sec, [tu(id, 'Edit', { file_path: 'src/a.js' })]), toolResult(sec + 1, id, 'ok', false)]
  const DV = { commands: ['vitest run test/x.test.mjs'], plansByChange: {} }
  // A,Edit,A,Edit,A → 每对相邻同款之间都有 Edit → 0 重复（修复前用全局最后一个变更点 → 误报 1）
  const e1 = [...run(0, 'r1'), ...edit(2, 'e1'), ...run(4, 'r2'), ...edit(6, 'e2'), ...run(8, 'r3')]
  const r1 = buildEvalReport({ entries: e1, inputSources: [{ kind: 'jsonl', path: 'x', logs: e1.length }], derivedVerification: DV })
  assert.equal(r1.anomalies.duplicateVerifications, 0, `A,Edit,A,Edit,A → 0（实际 ${r1.anomalies.duplicateVerifications}）`)
  assert.notEqual(r1.verdict, 'fail', '多 Edit 回路不得误判 fail')
  // A,Edit,A,Edit,A,A → 末尾连续两次同款之间无变更 → 1 重复
  const e2 = [...e1, ...run(20, 'r4')]
  const r2 = buildEvalReport({ entries: e2, inputSources: [{ kind: 'jsonl', path: 'x', logs: e2.length }], derivedVerification: DV })
  assert.equal(r2.anomalies.duplicateVerifications, 1, `A,Edit,A,Edit,A,A → 1（实际 ${r2.anomalies.duplicateVerifications}）`)
  // A,A,Edit,A → 首对相邻同款无变更 → 1（既有语义保持）
  const e3 = [...run(0, 'q1'), ...run(2, 'q2'), ...edit(4, 'f1'), ...run(6, 'q3')]
  const r3 = buildEvalReport({ entries: e3, inputSources: [{ kind: 'jsonl', path: 'x', logs: e3.length }], derivedVerification: DV })
  assert.equal(r3.anomalies.duplicateVerifications, 1, `A,A,Edit,A → 1（实际 ${r3.anomalies.duplicateVerifications}）`)
})

test('FR-02 deriveVerificationCommands：只认项目自声明源（local.yaml commands/checks ∪ package.json 生命周期脚本 ∪ verify_plan 记录），不含 build；normalizeCommand 归一', () => {
  assert.equal(typeof deriveVerificationCommands, 'function')
  assert.equal(typeof normalizeCommand, 'function')
  const root = tmp('derive')
  try {
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run', lint: 'eslint .', 'check:types': 'tsc --noEmit', build: 'vite build', start: 'node server.js' } }))
    mkdirSync(join(root, '.sillyspec', 'changes', 'demo'), { recursive: true })
    writeFileSync(join(root, '.sillyspec', 'local.yaml'), 'commands:\n  test: "node --test"\n  lint: "node test/check-syntax.mjs"\nchecks:\n  syntax:\n    command: "node test/check-syntax.mjs"\n')
    writeFileSync(join(root, '.sillyspec', 'changes', 'demo', 'flow-state.yaml'), 'mode: micro\nverify_plan:\n  items:\n    - name: ad-hoc-1\n      command: "cd /x && node A.js 2>&1 | tail -5"\n      status: executed\n      exitCode: 0\n')
    const d = deriveVerificationCommands({ projectRoot: root, specDir: join(root, '.sillyspec') })
    const set = new Set((d.commands || []).map(normalizeCommand))
    for (const c of ['vitest run', 'eslint .', 'tsc --noEmit', 'node --test', 'node test/check-syntax.mjs', 'node A.js']) assert.ok(set.has(normalizeCommand(c)), `派生集含 ${c}`)
    assert.ok(!set.has(normalizeCommand('vite build')) && !set.has(normalizeCommand('node server.js')), 'build/start 非验证脚本不入派生集')
    assert.deepEqual(d.plansByChange.demo.map(normalizeCommand), [normalizeCommand('node A.js')], 'verify_plan 记录按变更名归集')
    assert.equal(normalizeCommand('cd /repo && npx vitest run test/a.test.mjs 2>&1 | tail -20'), normalizeCommand('vitest run test/a.test.mjs'), '规范化：去 cd 前缀/重定向管道/折叠空白/剥 npx')
  } finally { rmSync(root, { recursive: true, force: true }) }
  // 派生集为空：结果含测试统计行 → 人工复核不判 fail
  const noDerive = [
    assistant(0, [tu('v1', 'Bash', { command: 'some-runner test' })], { input_tokens: 5, output_tokens: 1 }),
    toolResult(1, 'v1', 'Test Files  2 passed (2)', false),
    assistant(2, [tu('v2', 'Bash', { command: 'some-runner test' })]),
    toolResult(3, 'v2', 'Test Files  2 passed (2)', false),
  ]
  const r = buildEvalReport({ entries: noDerive, inputSources: [{ kind: 'jsonl', path: 'x.jsonl', logs: 4 }], derivedVerification: { commands: [], plansByChange: {} } })
  assert.notEqual(r.verdict, 'fail', '派生集为空不得凭词表判 fail')
  assert.ok(r.needsHumanReview.some((x) => String(x).includes('疑似验证')), '给出疑似验证人工复核项')
})

test('FR-02 crossCheckReports：导出↔JSONL 一致 agree=true；不一致报告 diffs；CLI --cross-check 落 crossCheck 字段', () => {
  assert.equal(typeof crossCheckReports, 'function')
  const parsed = parseSessionInput(FIXTURE_DIR)
  const a = buildEvalReport({ entries: parsed.entries, inputSources: parsed.sources, tokens: parsed.tokens })
  const b = buildEvalReport({ entries: parsed.entries, inputSources: parsed.sources, tokens: parsed.tokens })
  const same = crossCheckReports(a, b)
  assert.equal(same.agree, true, `同源一致 agree（diffs：${JSON.stringify(same.diffs)}）`)
  const c = buildEvalReport({ entries: P02, inputSources: [{ kind: 'jsonl', path: 'p02.jsonl', logs: 8 }] })
  const diff = crossCheckReports(a, c)
  assert.equal(diff.agree, false)
  assert.ok(diff.diffs.some((x) => String(x).includes('toolCalls')), '差异含 toolCalls')
  const d = tmp('xcc')
  try {
    const ok = runCli(d, ['eval-report', '--input', FIXTURE_DIR, '--cross-check', FIXTURE_DIR, '--json'])
    assert.equal(ok.status, 0)
    const rep = parseStdoutJson(ok.stdout)
    assert.equal(rep.crossCheck && rep.crossCheck.agree, true, 'CLI --cross-check 同源 agree')
    const jdir = join(d, 'cc'); mkdirSync(jdir)
    writeFileSync(join(jdir, 'other.jsonl'), P02.map((e) => JSON.stringify(e)).join('\n') + '\n')
    const bad = runCli(d, ['eval-report', '--input', FIXTURE_DIR, '--cross-check', jdir, '--json'])
    const rep2 = parseStdoutJson(bad.stdout)
    assert.equal(rep2.crossCheck.agree, false, '不一致 agree=false')
    assert.ok(Array.isArray(rep2.crossCheck.diffs) && rep2.crossCheck.diffs.length > 0, 'diffs 非空')
    assert.ok(rep2.needsHumanReview.some((x) => String(x).includes('交叉')), '交叉不一致进人工复核')
  } finally { rmSync(d, { recursive: true, force: true }) }
})
