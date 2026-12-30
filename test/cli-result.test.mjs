/**
 * cli-result.test.mjs — 契约层单测（2026-12-24-agent-blackbox-contract task-01；FR-01 / FR-03 单元面 / FR-06 / FR-07）
 *
 * 覆盖：status 缺省导出与四值覆盖、码表 parity ①③、复用同名码 exit 一致、七段渲染、required_reads 两形态过滤、
 * emitResult（json 唯一 stdout / 非 json 七段 stderr / 抛错回退）、exit 钩子兜底（子进程：尾块 / 单行 JSON /
 * --out-file 跳过 / 钩子抛错不改退出码）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'

const ROOT = dirname(fileURLToPath(import.meta.url))
const MODULE_PATH = join(ROOT, '..', 'src', 'cli-result.js')
const M = await import(pathToFileURL(MODULE_PATH).href)
const { DIAGNOSTIC_CODES } = await import(pathToFileURL(join(ROOT, '..', 'src', 'diagnostic-codes.js')).href)
const {
  REASON_CODES, RESULT_STATUS, ACTION_SKELETONS, PACKAGE_ROOT, CLI_RESULT_SCHEMA_VERSION, reasonMeta,
  isKnownReasonCode, exitCodeFor, filterRequiredReads, buildResult,
  renderBlockedHuman, renderOkTail, emitResult, hasEmittedResult, _resetEmittedForTest,
  resolveRecovery, block, installResultFallback,
} = M

test('status 判定规则：四值每值至少一码，buildResult 缺省由码表导出，ok 时 reason_code 归一 null', () => {
  const statuses = new Set(Object.values(REASON_CODES).map((e) => e.status))
  for (const s of [RESULT_STATUS.BLOCKED, RESULT_STATUS.PAUSED, RESULT_STATUS.NEEDS_USER, RESULT_STATUS.FAILED]) {
    assert.ok(statuses.has(s), `status ${s} 至少一码`)
  }
  const cases = [
    ['spec_not_approved', RESULT_STATUS.NEEDS_USER],
    ['test_failed', RESULT_STATUS.FAILED],
    ['user_decision_required', RESULT_STATUS.PAUSED],
    ['usage_error', RESULT_STATUS.BLOCKED],
    ['change_missing', RESULT_STATUS.BLOCKED],
  ]
  for (const [code, st] of cases) {
    const r = buildResult({ reasonCode: code })
    assert.equal(r.status, st, code)
    assert.equal(r.requires_user, st === RESULT_STATUS.NEEDS_USER || st === RESULT_STATUS.PAUSED, code)
  }
  const ok = buildResult({ resumeCommand: 'sillyspec next' })
  assert.equal(ok.status, RESULT_STATUS.OK)
  assert.equal(ok.reason_code, null)
  assert.equal(ok.ok, true)
  // 显式传入 status 可覆盖缺省
  assert.equal(buildResult({ reasonCode: 'spec_not_approved', status: RESULT_STATUS.BLOCKED }).status, RESULT_STATUS.BLOCKED)
})

test('parity ①：复用 DIAGNOSTIC 同名码 exit 一致；表外码 isKnownReasonCode=false；parity ③：blocked|needs_user|paused 码全有骨架', () => {
  for (const [code, e] of Object.entries(REASON_CODES)) {
    assert.ok(isKnownReasonCode(code), code)
    if (e.reuse && DIAGNOSTIC_CODES[code]) {
      assert.equal(e.exit, DIAGNOSTIC_CODES[code].exit, `复用码 ${code} exit 须与 DIAGNOSTIC_CODES 一致`)
    }
    if ([RESULT_STATUS.BLOCKED, RESULT_STATUS.NEEDS_USER, RESULT_STATUS.PAUSED].includes(e.status)) {
      assert.equal(typeof ACTION_SKELETONS[code], 'function', `parity ③：${code} 须有命令骨架`)
    }
  }
  assert.equal(isKnownReasonCode('not_a_code'), false)
  assert.equal(isKnownReasonCode(null), false)
  // 分码规则（D-015@v1）
  assert.equal(REASON_CODES.change_not_found.exit, 2)
  assert.equal(REASON_CODES.change_missing.exit, 1)
  assert.equal(REASON_CODES.unknown_command.exit, 1)
})

test('exitCodeFor：ok→0，usage_error→2，unknown_command→1，change_missing→1', () => {
  assert.equal(CLI_RESULT_SCHEMA_VERSION, 1)
  assert.equal(buildResult({}).schema_version, CLI_RESULT_SCHEMA_VERSION)
  assert.deepEqual(reasonMeta('usage_error'), { exit: 2, status: RESULT_STATUS.BLOCKED })
  assert.equal(reasonMeta('nope'), null)
  assert.equal(exitCodeFor({ status: 'ok' }), 0)
  assert.equal(exitCodeFor(buildResult({ reasonCode: 'usage_error' })), 2)
  assert.equal(exitCodeFor(buildResult({ reasonCode: 'unknown_command' })), 1)
  assert.equal(exitCodeFor(buildResult({ reasonCode: 'change_missing' })), 1)
  assert.equal(exitCodeFor(buildResult({ reasonCode: 'nope' })), 1)
})

test('renderBlockedHuman 七段标签写 stderr 文本；renderOkTail 写 👉 下一步', () => {
  const r = buildResult({
    command: 'flow done', change: 'demo', stage: 'execute', task: 'task-03',
    reasonCode: 'stage_review_missing', reason: '独立评审结果尚未登记',
    missing: ['review.json 未登记到当前评审轮次'],
    nextActions: [{ description: '登记评审结果', command: 'sillyspec register-stage-review --change demo --stage execute', requires_user: false }],
    resumeCommand: 'sillyspec run execute --change demo',
  })
  const text = renderBlockedHuman(r)
  for (const label of ['⛔ 阻断 [stage_review_missing]', '当前阶段', '当前任务', '阻断原因', '缺失条件', '下一步', '完成后', '是否需要用户决策']) {
    assert.ok(text.includes(label), label)
  }
  assert.ok(text.includes('sillyspec register-stage-review --change demo --stage execute'))
  assert.equal(renderOkTail(buildResult({ resumeCommand: 'sillyspec next --change demo' })), '👉 下一步：sillyspec next --change demo')
  assert.equal(renderOkTail(buildResult({})), '')
})

test('required_reads 过滤：消费仓形态（假包根 src/ 剔除、docs 保留）与 dogfood 形态（仓根 src/ 剔除、变更目录保留）', () => {
  const fakeRoot = mkdtempSync(join(tmpdir(), 'fake-sillyspec-'))
  try {
    const consumer = filterRequiredReads(
      [join(fakeRoot, 'src', 'flow.js'), join(fakeRoot, 'bin', 'sillyspec.js'), join(fakeRoot, 'docs', 'x.md'), join(tmpdir(), 'repo', '.sillyspec', 'changes', 'c', 'design.md')],
      { packageRoot: fakeRoot },
    )
    assert.equal(consumer.kept.length, 2)
    assert.equal(consumer.dropped.length, 2)
    assert.equal(consumer.warnings.length, 2)
  } finally {
    rmSync(fakeRoot, { recursive: true, force: true })
  }
  // dogfood：PACKAGE_ROOT = 本仓根；src/flow.js 剔除，.sillyspec/changes/... 与 docs/... 保留
  const dog = filterRequiredReads(['src/flow.js', '.sillyspec/changes/demo/tasks.md', 'docs/sillyspec/interface-contract.md'])
  assert.deepEqual(dog.dropped, ['src/flow.js'])
  assert.equal(dog.kept.length, 2)
  assert.ok(PACKAGE_ROOT.endsWith('sillyspec') || PACKAGE_ROOT.includes('sillyspec'))
})

test('emitResult json：stdout 仅一个 JSON、console.log 改道 stderr、exitCode 按码表、emitted 标记', () => {
  _resetEmittedForTest()
  let out = ''
  let err = ''
  const r = buildResult({ command: 'gate', change: 'demo', reasonCode: 'gate_failed', reason: 'x' })
  const prevExit = process.exitCode
  emitResult(r, { json: true, out: (s) => { out += s }, err: (s) => { err += s } })
  assert.equal(hasEmittedResult(), true)
  assert.deepEqual(JSON.parse(out), r)
  assert.equal(err, '')
  assert.equal(process.exitCode, 1)
  process.exitCode = prevExit
})

test('emitResult 非 json：阻断写 stderr 七段；ok 写 stdout 尾行；out 抛错时回退原文案且退出码不变', () => {
  _resetEmittedForTest()
  let out = ''
  let err = ''
  const prevExit = process.exitCode
  emitResult(buildResult({ reasonCode: 'spec_not_approved', change: 'demo', resumeCommand: 'sillyspec flow approve --change demo' }), { out: (s) => { out += s }, err: (s) => { err += s } })
  assert.ok(err.includes('⛔ 阻断 [spec_not_approved]'))
  assert.equal(out, '')
  assert.equal(process.exitCode, 1)
  out = ''; err = ''
  emitResult(buildResult({ resumeCommand: 'sillyspec next --change demo' }), { out: (s) => { out += s }, err: (s) => { err += s } })
  assert.ok(out.startsWith('👉 下一步：sillyspec next --change demo'))
  assert.equal(process.exitCode, 0)
  out = ''; err = ''
  emitResult(buildResult({ reasonCode: 'usage_error', reason: '参数错误' }), { json: true, out: () => { throw new Error('stdout 不可写') }, err: (s) => { err += s } })
  assert.ok(err.includes('❌ 参数错误 [usage_error]'))
  assert.equal(process.exitCode, 2)
  process.exitCode = prevExit
})

test('resolveRecovery：专属骨架产出可照抄命令；failed 码回落通用动作；required_reads 不含实现路径', async () => {
  const r1 = await resolveRecovery({ changeName: 'demo', stage: 'flow', reasonCode: 'spec_not_approved', command: 'flow done' })
  assert.ok(r1.next_actions.some((a) => a.command === 'sillyspec flow approve --change demo' && a.requires_user))
  assert.ok(r1.required_reads.every((p) => !/[\\/]src[\\/]/.test(p)))
  const r2 = await resolveRecovery({ changeName: 'demo', reasonCode: 'internal_error', command: 'gate' })
  assert.equal(r2.next_actions.length, 2)
  assert.ok(r2.next_actions[0].command.startsWith('sillyspec next'))
  assert.ok(r2.next_actions[1].command.startsWith('sillyspec help'))
  const r3 = await resolveRecovery({ reasonCode: 'unknown_command', command: 'bogus' })
  assert.deepEqual(r3.next_actions.map((a) => a.command), ['sillyspec help'])
  assert.equal(r3.resume_command, 'sillyspec next')
})

test('block：一步构造 + 恢复现算 + emit（注入流），退出码按码表、emitted 置位', async () => {
  _resetEmittedForTest()
  const prevExit = process.exitCode
  let out = ''
  let err = ''
  const r = await block(
    { command: 'flow done', change: 'demo', stage: 'flow', reasonCode: 'dirty_gap', reason: '未提交交付缺口未显式处置', missing: ['src/a.js 未归属'] },
    { json: true, out: (s) => { out += s }, err: (s) => { err += s } },
  )
  assert.equal(r.reason_code, 'dirty_gap')
  assert.equal(r.status, RESULT_STATUS.NEEDS_USER)
  assert.ok(r.next_actions.some((a) => a.command.includes('--accept-dirty-gap') && a.requires_user))
  assert.equal(JSON.parse(out).reason_code, 'dirty_gap')
  assert.equal(err, '')
  assert.equal(process.exitCode, 1)
  assert.equal(hasEmittedResult(), true)
  process.exitCode = prevExit
})

function runChild(scriptBody, { env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cli-result-fallback-'))
  try {
    const script = join(dir, 'child.mjs')
    writeFileSync(script, `import { installResultFallback } from ${JSON.stringify(pathToFileURL(MODULE_PATH).href)}\n${scriptBody}\n`)
    const r = spawnSync(process.execPath, [script], { encoding: 'utf8', env: { ...process.env, ...env }, cwd: ROOT })
    return { status: r.status, stdout: r.stdout, stderr: r.stderr }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('installResultFallback：非 json 尾块 / json 单行 sillyspec_result 可解析、stdout 零写入、退出码不变', () => {
  const a = runChild(`installResultFallback({ json: false, command: 'bogus', change: 'demo' }); process.exit(1)`)
  assert.equal(a.status, 1)
  assert.equal(a.stdout, '')
  assert.ok(a.stderr.includes('👉 下一步：sillyspec next --change demo'))
  const b = runChild(`installResultFallback({ json: true, command: 'bogus' }); process.exitCode = 2`)
  assert.equal(b.status, 2)
  assert.equal(b.stdout, '')
  const last = b.stderr.trim().split('\n').pop()
  const parsed = JSON.parse(last)
  assert.equal(parsed.sillyspec_result.reason_code, 'unclassified_blocked')
  assert.equal(parsed.sillyspec_result.status, 'blocked')
})

test('installResultFallback：--out-file 跳过；已 emitResult 不重复；钩子抛错不改退出码', () => {
  const a = runChild(`installResultFallback({ json: true, outFile: true }); process.exit(1)`)
  assert.equal(a.status, 1)
  assert.equal(a.stderr, '')
  const b = runChild(`import { emitResult, buildResult } from ${JSON.stringify(pathToFileURL(MODULE_PATH).href)}
installResultFallback({ json: false, command: 'x' })
emitResult(buildResult({ reasonCode: 'usage_error', reason: 'q' }), { json: true })
process.exit(2)`)
  assert.equal(b.status, 2)
  assert.equal((b.stderr.match(/👉 下一步/g) || []).length, 0, '已显式 emit 后兜底不再追加尾块')
  const c = runChild(`installResultFallback({ json: false, change: { toString() { throw new Error('boom') } } }); process.exit(3)`)
  assert.equal(c.status, 3, '钩子内部抛错不得改变退出码')
  assert.equal(c.stderr, '')
})

test('命令自描述 parity（task-03 / FR-04）：index.js 顶层 case 经别名归并 == COMMAND_HELP 键集合；help 渲染六要素；别名归并', async () => {
  const { COMMAND_HELP, COMMAND_ALIASES, canonicalCommands, renderHelp } = await import(pathToFileURL(join(ROOT, '..', 'src', 'command-registry.js')).href)
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(join(ROOT, '..', 'src', 'index.js'), 'utf8')
  const switchStart = src.indexOf('switch (command) {')
  assert.ok(switchStart > 0, 'index.js 顶层 switch 在场')
  // 顶层 case = 4 空格缩进的 case 标签（嵌套 switch 更深缩进）；只扫顶层 switch 之后的文本
  const cases = [...src.slice(switchStart).matchAll(/^    case '([^']+)':/gm)].map((m) => m[1])
  assert.ok(cases.length >= 60, `顶层 case 数应 ≥60（实际 ${cases.length}）`)
  const canonical = new Set([...cases.map((c) => COMMAND_ALIASES[c] || c), 'help']) // help 走 switch 前轻路径（index.js main 早段），不在 case 集合
  const helpKeys = new Set(canonicalCommands())
  const missing = [...canonical].filter((c) => !helpKeys.has(c))
  const extra = [...helpKeys].filter((c) => !canonical.has(c))
  assert.deepEqual(missing, [], `未登记 help 的顶层命令（新增命令必须登记 COMMAND_HELP）：${missing.join(',')}`)
  assert.deepEqual(extra, [], `COMMAND_HELP 多出未实现命令：${extra.join(',')}`)
  // 别名归并：status/brainstorm/plan/execute/archive → run
  for (const a of ['status', 'quick', 'explore', 'brainstorm', 'plan', 'execute', 'auto', 'archive']) {
    assert.equal(COMMAND_ALIASES[a], 'run', `别名 ${a} 应归并到 run`)
  }
  // 渲染：无参列全部命令；flow 卡含用途/用法/示例/常见阻断码/子命令；别名 status 渲染 run 卡；未知命令 ❌
  const all = renderHelp().join('\n')
  for (const c of canonicalCommands()) assert.ok(all.includes(c), `无参 help 列出 ${c}`)
  const flowCard = renderHelp('flow').join('\n')
  for (const k of ['用途：', '用法：', '示例：', '常见阻断码：', '子命令：']) assert.ok(flowCard.includes(k), `flow 卡含 ${k}`)
  assert.ok(renderHelp('status').join('\n').includes('sillyspec run（别名 status）'), '别名 status 渲染 run 卡')
  assert.ok(renderHelp('bogus')[0].includes('未知命令') && renderHelp('bogus')[1].includes('sillyspec help'), '未知命令 ❌ + 指向无参 help')
})

test('FR-05 黑盒原则在场（task-07）：agents-instruction 模板 / run/prompt.js 铁律 / 三个 SKILL.md / status 命令卡含原则句与 next/help 依据', async () => {
  const { readFileSync } = await import('node:fs')
  const files = ['templates/agents-instruction.md', 'src/run/prompt.js', '.claude/skills/sillyspec-flow/SKILL.md', '.claude/skills/sillyspec-continue/SKILL.md', '.claude/skills/sillyspec-resume/SKILL.md', 'assets/command-cards/status.md']
  for (const f of files) {
    // 2026-12-25-agent-efficiency-review-fix：铁律文案本体迁入 src/output-slim.js（hardRuleLines），prompt.js 渲染时注入——黑盒原则句口径=prompt.js ∪ output-slim.js
    const t = readFileSync(join(ROOT, '..', f), 'utf8') + (f === 'src/run/prompt.js' ? readFileSync(join(ROOT, '..', 'src/output-slim.js'), 'utf8') : '')
    assert.ok(t.includes('禁止读取 SillySpec 实现源码'), `${f} 含原则句「禁止读取 SillySpec 实现源码」`)
    assert.ok(t.includes('sillyspec help'), `${f} 含 help 依据`)
    assert.ok(t.includes('sillyspec next'), `${f} 含 next 依据`)
    if (f !== 'templates/agents-instruction.md') assert.ok(t.includes('sillyspec_result'), `${f} 含 --json 尾行 sillyspec_result 指引`)
  }
})

test('FR-07 parity ②：interface-contract.md §10.4 REASON_CODES 目录与 src/cli-result.js 双向一致', async () => {
  const { readFileSync } = await import('node:fs')
  const md = readFileSync(join(ROOT, '..', 'docs', 'sillyspec', 'interface-contract.md'), 'utf8')
  const start = md.indexOf('### 10.4 REASON_CODES 目录')
  assert.ok(start > 0, 'interface-contract.md 含 §10.4 REASON_CODES 目录章节')
  const rest = md.slice(start)
  const end = rest.indexOf('\n---\n')
  const block = end > 0 ? rest.slice(0, end) : rest
  const rows = [...block.matchAll(/^\|\s*`([a-z0-9_]+)`\s*\|\s*(\d)\s*\|\s*(ok|blocked|paused|needs_user|failed)\s*\|/gm)]
    .map((m) => ({ code: m[1], exit: Number(m[2]), status: m[3] }))
  const tableCodes = new Set(rows.map((r) => r.code))
  const tableKeys = new Set(Object.keys(REASON_CODES))
  assert.deepEqual([...tableCodes].filter((c) => !tableKeys.has(c)), [], '文档多出表外码')
  assert.deepEqual([...tableKeys].filter((c) => !tableCodes.has(c)), [], '文档缺少码表内码')
  for (const r of rows) {
    assert.equal(r.exit, REASON_CODES[r.code].exit, `${r.code} exit 与码表一致`)
    assert.equal(r.status, REASON_CODES[r.code].status, `${r.code} status 与码表一致`)
  }
})

test('FR-02 parity：ACTION_SKELETONS 全部骨架命令首词均为真实顶层命令（照抄可执行，防死路命令）', async () => {
  const { COMMAND_HELP, COMMAND_ALIASES } = await import(pathToFileURL(join(ROOT, '..', 'src', 'command-registry.js')).href)
  const known = new Set([...Object.keys(COMMAND_HELP), ...Object.keys(COMMAND_ALIASES)])
  const ctx = { change: '2026-12-24-demo', command: 'flow done', stage: 'execute', resume: 'sillyspec run execute --change 2026-12-24-demo' }
  for (const [code, builder] of Object.entries(ACTION_SKELETONS)) {
    const actions = builder(ctx)
    for (const a of actions) {
      assert.ok(typeof a.command === 'string' && a.command.startsWith('sillyspec '), `${code}: command 形如 sillyspec …（实际 ${a.command}）`)
      const verb = a.command.split(' ')[1]
      assert.ok(known.has(verb), `${code}: 顶层命令 ${verb} 必须真实存在（COMMAND_HELP/ALIASES）——实际 ${a.command}`)
    }
  }
})
