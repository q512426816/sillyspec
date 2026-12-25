/**
 * stage-output-slim-render.test.mjs — 阶段输出精简落真实渲染（2026-12-25-agent-efficiency-review-fix / FR-04·FR-05）
 *
 * 反例来源（用户 2026-12-25 复核清单 P1-1/P1-2）：
 *   C3 的 stageOutputHint(null) 恒用通用规则、既有阶段输出渲染未修改；七形态真实输出未按阶段精简。
 *   C5 的归档结束问询豁免仅限已授权 micro，普通轻量 v3 授权态仍无条件要求 AskUserQuestion。
 * 七形态 = micro / v3（flow start 横幅，真实 CLI）+ brainstorm/plan/execute/archive（outputStep 真实渲染）+ master（真实 CLI）。
 * 硬规则九条全形态恒在（HARD_RULE_ANCHORS）；阶段相关栏按 stageRuleLines 分栏。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, appendFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'

const ROOT = dirname(fileURLToPath(import.meta.url))
const BIN = join(ROOT, '..', 'bin', 'sillyspec.js')
const S = await import(pathToFileURL(join(ROOT, '..', 'src', 'output-slim.js')).href)
const { HARD_RULE_ANCHORS, hardRuleLines, stageRuleLines, estimateTokens, stageOutputHint, inquiryRuleLine } = S
const { outputStep } = await import(pathToFileURL(join(ROOT, '..', 'src', 'run', 'prompt.js')).href)
const M_ask = await import(pathToFileURL(join(ROOT, '..', 'src', 'ask-resume.js')).href)

function fixture(prefix) {
  const d = mkdtempSync(join(tmpdir(), `slim-${prefix}-`))
  writeFileSync(join(d, '.gitignore'), '.sillyspec/\n')
  mkdirSync(join(d, '.sillyspec', 'changes'), { recursive: true })
  writeFileSync(join(d, '.sillyspec', 'local.yaml'), '# minimal fixture local.yaml\n')
  return d
}
function runCli(cwd, args, env = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, SILLYSPEC_STEP_GUIDE: '0', ...env }, timeout: 120000 })
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}
async function captureConsole(fn) {
  const origLog = console.log
  const origErr = console.error
  const out = []
  console.log = (...a) => { out.push(a.map(String).join(' ')) }
  console.error = (...a) => { out.push(a.map(String).join(' ')) }
  try { await fn() } finally { console.log = origLog; console.error = origErr }
  return out.join('\n')
}
const INPUT = (title) => `${title}；动机与背景说明。\n\n成功标准：\n- 标准一可验证`

/** 把 flow-state 的 substeps 置为 { ledger: done }（归档相夹具；替换既有 substeps 键防 YAML 重复键） */
function setSubstepsLedgerDone(root, change) {
  const p = join(root, '.sillyspec', 'changes', change, 'flow-state.yaml')
  const t = readFileSync(p, 'utf8').replace(/^substeps:.*$/m, 'substeps:\n  ledger: done')
  writeFileSync(p, t)
}

const anchorsIn = (text, label) => {
  for (const a of HARD_RULE_ANCHORS) assert.ok(text.includes(a), `${label}：硬规则锚「${a}」在场`)
}

// ───────────────────────── 单源：分栏 / 真键 / 估算 ─────────────────────────

test('FR-04 单源：HARD_RULE_ANCHORS 九条；hardRuleLines 全在场（注入三行）；stageRuleLines 按阶段分栏且未知阶段回落全集', () => {
  assert.equal(HARD_RULE_ANCHORS.length, 9, '九条硬规则（含路径规则锚）')
  const lines = hardRuleLines({ inquiryLine: inquiryRuleLine({ resumeHintText: 'sillyspec next --change x' }), slimLine: '- **输出精简与读码顺序**：x', pathLine: '- **路径规则**：x' })
  const text = lines.join('\n')
  anchorsIn(text, 'hardRuleLines')
  const b = stageRuleLines('brainstorm').join('\n')
  assert.ok(b.includes('fourpiece-init'), 'brainstorm 含骨架命令')
  assert.ok(!b.includes('验证证据复用'), 'brainstorm 不含验证证据复用')
  const p = stageRuleLines('plan').join('\n')
  assert.ok(p.includes('fourpiece-init') && p.includes('输出纪律') && !p.includes('验证证据复用'), 'plan=骨架命令+输出纪律')
  const e = stageRuleLines('execute').join('\n')
  assert.ok(e.includes('local.yaml') && e.includes('验证证据复用') && e.includes('输出纪律') && !e.includes('fourpiece-init'), 'execute=local.yaml+验证复用+输出纪律')
  assert.equal(stageRuleLines('archive').join('\n'), e, 'archive 与 execute 同栏')
  assert.equal(stageRuleLines('<未知阶段>').length, 4, '未知阶段回落全集保守')
  for (const k of ['micro', 'v3', 'brainstorm', 'plan', 'execute', 'archive', 'master']) assert.notEqual(stageOutputHint(k), stageOutputHint('default'), `${k} 真键句非通用句`)
  assert.equal(estimateTokens('中文abc'), 2 + 1, '估算口径：CJK 1 字≈1 token，其余 4 字符≈1 token')
})

// ───────────────────────── run 四形态：outputStep 真实渲染 ─────────────────────────

for (const stage of ['brainstorm', 'plan', 'execute', 'archive']) {
  test(`FR-04 ${stage} 首步渲染：九条硬规则全在场 + 真键 hint + 阶段栏分栏`, async () => {
    const d = fixture(stage)
    try {
      const steps = [{ name: '示例步', prompt: '示例 prompt {CHANGE_DIR}', requiresWait: false }]
      const text = await captureConsole(() => outputStep(stage, 0, steps, d, '2026-12-25-demo', null, {}, null))
      anchorsIn(text, `${stage} 渲染`)
      assert.ok(text.includes(stageOutputHint(stage)), `${stage}：stageOutputHint 真键句在场（修复前恒通用句）`)
      assert.ok(text.includes('业务源码阅读顺序'), '读码顺序在场')
      const stageText = stageRuleLines(stage).join('\n')
      if (stage === 'brainstorm') {
        assert.ok(text.includes('fourpiece-init') && !text.includes('**验证证据复用**'), 'brainstorm 栏：骨架命令在场、验证复用不在')
      } else if (stage === 'execute' || stage === 'archive') {
        assert.ok(text.includes('**验证证据复用**') && text.includes('local.yaml'), `${stage} 栏：验证复用 + local.yaml 在场`)
      }
      assert.ok(text.includes(stageText.split('\n')[0].slice(0, 30)), `${stage}：阶段栏首行在场`)
    } finally { rmSync(d, { recursive: true, force: true }) }
  })
}

// ───────────────────────── v3 / micro 形态：flow start 真实横幅 ─────────────────────────

test('FR-04 v3 首进横幅：spec 相只给断点①与任务面，执行相规则移出并给指针；九条硬规则恒在；真键 hint', () => {
  const d = fixture('v3')
  try {
    const r = runCli(d, ['flow', 'start', '--change', '2026-12-25-slimdemo', '--input', INPUT('阶段输出精简渲染反例验证'), '--no-prestage'])
    assert.equal(r.status, 0, `flow start exit 0（stderr 尾：${r.stderr.slice(-300)}）`)
    const text = r.stdout
    anchorsIn(text, 'v3 横幅')
    assert.ok(text.includes(stageOutputHint('v3')), 'v3 真键 hint 句在场（修复前恒通用句）')
    assert.ok(text.includes('① spec 断点'), 'spec 相：断点①在场')
    assert.ok(text.includes('任务面归你'), 'spec 相：任务面规则在场（tasks.md 在 spec 相起草）')
    assert.ok(!text.includes('写完代码跑完测试后，用 AskUserQuestion'), 'spec 相：断点②展开行移出（修复前在场）')
    assert.ok(!text.includes('🫸 验收门预告'), 'spec 相：验收门预告移出')
    assert.ok(!text.includes('⚠️ 交付纪律'), 'spec 相：交付纪律移出')
    assert.ok(!text.includes('冻结面在 flow done 时点采集'), 'spec 相：冻结面移出')
    assert.ok(text.includes('执行相规则'), 'spec 相：给执行相规则指针')
    // execute 相块三落点之三：首次 flow done 入口
    const first = runCli(d, ['flow', 'done', '--change', '2026-12-25-slimdemo'])
    assert.ok(first.stdout.includes('📋 执行相规则'), `首次 flow done 入口渲染执行相块（stdout 头：${first.stdout.slice(0, 120)}）`)
    assert.ok(first.stdout.includes('② 执行断点') && first.stdout.includes('⚠️ 交付纪律') && first.stdout.includes('🫸 验收门预告') && first.stdout.includes('冻结面在 flow done 时点采集'), '执行相块含断点②/交付纪律/验收门预告/冻结面')
    // 重入（substeps 非空）不重印
    appendFileSync(join(d, '.sillyspec', 'changes', '2026-12-25-slimdemo', 'flow-state.yaml'), 'substeps:\n  artifacts: done\n')
    const second = runCli(d, ['flow', 'done', '--change', '2026-12-25-slimdemo'])
    assert.ok(!second.stdout.includes('📋 执行相规则'), 'substeps 非空重入不重印执行相块')
    // flow status 执行/归档相位指针（spec 相不给）
    const st = runCli(d, ['flow', 'status', '--change', '2026-12-25-slimdemo'])
    assert.ok(st.status === 0, 'flow status exit 0')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('FR-04 micro 横幅：九条硬规则恒在 + micro 真键 hint（既有精简形态不回退）', () => {
  const d = fixture('micro')
  try {
    const r = runCli(d, ['flow', 'start', '--micro', '--auto-name', '--authorized', '走极简变更做渲染反例验证', '--input', INPUT('极简变更渲染反例验证用例')])
    assert.equal(r.status, 0, `micro start exit 0（stderr 尾：${r.stderr.slice(-300)}）`)
    anchorsIn(r.stdout, 'micro 横幅')
    assert.ok(r.stdout.includes(stageOutputHint('micro')), 'micro 真键 hint 句在场')
    assert.ok(r.stdout.includes('三步收口'), '既有 micro 精简指引在场')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

// ───────────────────────── task tick 首勾回显 ─────────────────────────

test('FR-04 首次 task tick（0→1）回显交付纪律三行 + 指针；第二勾不重印', () => {
  const d = fixture('tick')
  try {
    const cd = join(d, '.sillyspec', 'changes', '2026-12-25-tickdemo')
    mkdirSync(cd, { recursive: true })
    writeFileSync(join(cd, 'tasks.md'), '# 任务清单（Tasks）\n\n- [ ] task-01: 甲\n- [ ] task-02: 乙\n')
    writeFileSync(join(cd, 'flow-state.yaml'), 'tier: thin\n')
    const t1 = runCli(d, ['task', 'tick', '--change', '2026-12-25-tickdemo', '--task', 'task-01'])
    assert.equal(t1.status, 0, `tick task-01 exit 0（stderr 尾：${t1.stderr.slice(-200)}）`)
    assert.ok(t1.stdout.includes('⚠️ 交付纪律'), '首勾回显交付纪律（修复前无）')
    assert.ok(t1.stdout.includes('首次 flow done 入口按相位渲染'), '首勾回显执行相块指针')
    const t2 = runCli(d, ['task', 'tick', '--change', '2026-12-25-tickdemo', '--task', 'task-02'])
    assert.equal(t2.status, 0)
    assert.ok(!t2.stdout.includes('⚠️ 交付纪律'), '第二勾不重印交付纪律')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

// ───────────────────────── master 形态 ─────────────────────────

test('FR-04 master status：九条硬规则恒在 + master 真键 hint（人类可读面，快照成功/失败路径皆渲染）', () => {
  const d = fixture('master')
  try {
    const r = runCli(d, ['master', 'status', '--change', '2026-12-25-mslim'])
    assert.ok(r.status === 0 || r.status === 1, `master status 退出码 0/1（实际 ${r.status}；stderr：${r.stderr.slice(-200)}）`)
    anchorsIn(r.stdout, 'master status')
    assert.ok(r.stdout.includes(stageOutputHint('master')), 'master 真键 hint 句在场')
    const j = runCli(d, ['master', 'status', '--change', '2026-12-25-mslim', '--json'])
    assert.ok(!j.stdout.includes('铁律（全形态恒在）'), '--json 面不渲染人类可读规则块')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

// ───────────────────────── FR-05：归档结束问询按授权态走真实路径（D-007@v2） ─────────────────────────

const FLOW = await import(pathToFileURL(join(ROOT, '..', 'src', 'flow.js')).href)
const LEGACY_ARCHIVE_LINE = '📦 归档断点：全部子步完成，即将归档——agent 用 AskUserQuestion 把收口结果（子步清单+评审结论+验证回执）与选项（结束/处理遗留问题）呈现给用户。'

test('FR-05 renderArchiveBreakpointLine：v3 autopilot / user-instruction 不含 AskUserQuestion；未授权逐字=现状；micro 授权句不变', () => {
  for (const st of [{ mode: 'v3', autopilot: true }, { mode: 'v3', approval: { channel: 'user-instruction' } }, { autopilot: true }]) {
    const l = FLOW.renderArchiveBreakpointLine({ st })
    assert.ok(!l.includes('AskUserQuestion'), `授权态不要求结束问询（st=${JSON.stringify(st)}）`)
    assert.ok(l.includes('无需结束问询'), '授权态直接汇报')
  }
  assert.equal(FLOW.renderArchiveBreakpointLine({ st: { mode: 'v3' } }), LEGACY_ARCHIVE_LINE, '未授权 v3 逐字不变')
  assert.equal(FLOW.renderArchiveBreakpointLine({ st: { mode: 'v3', approval: { channel: 'confirm' } } }), LEGACY_ARCHIVE_LINE, 'confirm 非归档授权')
  assert.equal(FLOW.renderArchiveBreakpointLine({ st: { mode: 'micro', approval: { channel: 'user-instruction' } } }), '📦 已按用户授权直接归档（micro + user-instruction/autopilot）——无需结束问询，直接向用户汇报收口结果。', 'micro 既有授权句不变')
})

test('FR-05 真实路径三处：autopilot v3 首进横幅人审全免 / 首次 flow done 执行相块③不问 / flow status 归档相授权提示行；未授权三处文案在场', () => {
  // 已授权 v3
  const d = fixture('auth')
  try {
    const s1 = runCli(d, ['flow', 'start', '--change', '2026-12-25-authdemo', '--autopilot', '--input', INPUT('授权态归档问询反例验证'), '--no-prestage'])
    assert.equal(s1.status, 0, `autopilot start exit 0（stderr 尾：${s1.stderr.slice(-300)}）`)
    assert.ok(s1.stdout.includes('autopilot'), '横幅标注 autopilot 声明')
    assert.ok(s1.stdout.includes('人审全免'), '横幅：①②③人审全免（授权态）')
    assert.ok(!s1.stdout.includes('到点必须汇报并等确认'), '授权态横幅不再要求到点汇报等确认')
    const fd = runCli(d, ['flow', 'done', '--change', '2026-12-25-authdemo'])
    assert.ok(fd.stdout.includes('归档断点③') && fd.stdout.includes('无需结束问询'), `执行相块③行按授权态（stdout 片：${fd.stdout.slice(0, 200)}）`)
    assert.ok(!fd.stdout.includes('AskUserQuestion 呈现结果与选项'), '授权态执行相块不要求结束问询')
  } finally { rmSync(d, { recursive: true, force: true }) }
  // 归档相（resolveFlowPhase：substeps.ledger=done → ③ 归档，即归档失败后恢复的真实态）→ status 给授权提示行（独立夹具，防 flow done 推进状态）
  const d2 = fixture('auth-archive')
  try {
    const s1b = runCli(d2, ['flow', 'start', '--change', '2026-12-25-authdemo2', '--autopilot', '--input', INPUT('授权态归档问询反例验证二'), '--no-prestage'])
    assert.equal(s1b.status, 0)
    setSubstepsLedgerDone(d2, '2026-12-25-authdemo2')
    const st = runCli(d2, ['flow', 'status', '--change', '2026-12-25-authdemo2'])
    assert.equal(st.status, 0, 'status exit 0')
    assert.ok(st.stdout.includes('③'), `status 归档相（stdout：${st.stdout.slice(0, 300)}）`)
    assert.ok(st.stdout.includes('归档后无需结束问询'), `status 归档相授权提示行（stdout：${st.stdout.slice(0, 300)}）`)
  } finally { rmSync(d2, { recursive: true, force: true }) }
  // 未授权 v3：三处保持既有问询文案
  const u = fixture('unauth')
  try {
    const s2 = runCli(u, ['flow', 'start', '--change', '2026-12-25-unauthdemo', '--input', INPUT('未授权归档问询反例验证'), '--no-prestage'])
    assert.equal(s2.status, 0)
    assert.ok(s2.stdout.includes('断点①') && s2.stdout.includes('AskUserQuestion'), '未授权：断点①审批问询在场')
    assert.ok(!s2.stdout.includes('人审全免（agent 自主跑到底）') || s2.stdout.includes('用户明确说'), '未授权：autopilot 仅作为可选声明说明出现')
    const fd2 = runCli(u, ['flow', 'done', '--change', '2026-12-25-unauthdemo'])
    assert.ok(fd2.stdout.includes('AskUserQuestion 呈现结果与选项'), '未授权：执行相块③行要求结束问询')
    assert.ok(fd2.stdout.includes('🫸 验收门预告'), '未授权：验收门（用户决策点）文案在场')
    assert.ok(fd2.stdout.includes('--accept-dirty-gap'), '未授权：交付纪律三选一（含缺口签收通道）在场')
    assert.equal(M_ask.needsUserQuestion('risk-waiver', { authorized: true }), true, '风险豁免属用户决策点：授权态不豁免（needsUserQuestion 单源）')
    setSubstepsLedgerDone(u, '2026-12-25-unauthdemo')
    const st2 = runCli(u, ['flow', 'status', '--change', '2026-12-25-unauthdemo'])
    assert.ok(!st2.stdout.includes('归档后无需结束问询'), '未授权：status 不出授权提示行')
  } finally { rmSync(u, { recursive: true, force: true }) }
})
