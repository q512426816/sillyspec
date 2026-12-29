/**
 * route-hindsight.test.mjs — 轻量道事后闭环指标（2026-09-28-unclear-req-to-brainstorm task-01 / FR-02）
 *
 * 覆盖验收面：
 *   ① 指标计算正反例：首版快照→终稿行级 diff 比例（正例）；agent 只填槽/轻微编辑的
 *      真实形态回放 FP=0（反例）；无快照=零信号；CRLF/LF 归一不虚增比例；
 *   ② 阈值边界：designRewriteRatio >0.5（等于不过）/ blindDims ≥2 / testFailures ≥2 三路
 *      常量边界；tasksRewriteRatio 判定退役（2026-11-08-hindsight-tasks-ratio-retire）——
 *      单路任意值不标记、组合超阈 reasons 不含 tasks 字样；
 *   ③ 落库幂等：超阈整文件覆盖（per-repo 单条），无超阈不落库（marked:false）；
 *   ④ readHindsightHint：无文件/损坏 JSON → null；有标记 → 含变更名与形态计数的「疑似」提示；
 *      旧格式标记（reasons 含 tasks 改写率、metrics 含 tasksRewriteRatio）读取渲染不崩。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  computeHindsightMetrics, markHindsight, readHindsightHint, readHindsightMark, snapshotBaseline, HINDSIGHT_THRESHOLDS,
  evaluateRoutingHindsight, markRoutingHindsight, consumeRoutingHindsightReminder, rewriteHindsightMarkIfUnchanged, ROUTING_HINDSIGHT_REASON,
} from '../src/route-hindsight.js'

const CHANGE = '2026-09-28-c-x'

/** root 即 specBase 角色（.runtime/ 与 changes/ 的父目录——与 flow.js 真实布局同构）。 */
function makeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'rh-'))
  const changeDir = join(root, 'changes', CHANGE)
  mkdirSync(changeDir, { recursive: true })
  return { root, changeDir, runtime: join(root, '.runtime') }
}

function writeBaseline(root, { design = null, tasks = null } = {}) {
  mkdirSync(join(root, '.runtime'), { recursive: true })
  mkdirSync(join(root, 'state'), { recursive: true })
  mkdirSync(join(root, '.runtime', 'state'), { recursive: true })
  writeFileSync(join(root, '.runtime', 'state', `route-hindsight-baseline-${CHANGE}.json`), JSON.stringify({
    schemaVersion: 1, change: CHANGE, capturedAt: '2026-09-28T00:00:00.000Z', design, tasks,
  }))
}

function writeRun(root, dir, fields) {
  const d = join(root, '.runtime', 'verify-runs', dir)
  mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'test-result.json'), JSON.stringify({ command: 'npm test', exit_code: 1, ...fields }))
}

const REVIEW_OK = { dimensionNotes: { 乱序: 'ok', 并发: 'ok', 切换: 'n/a', 作用域: 'n/a' } }
const REVIEW_2FINDING = { dimensionNotes: { 乱序: 'finding', 并发: 'finding', 切换: 'ok', 作用域: 'n/a' } }

test('① 快照：首写捕获＋首写者胜（幂等，R-04）', () => {
  const { root, changeDir } = makeRepo()
  writeFileSync(join(changeDir, 'design.md'), '# 设计\nv1\n')
  writeFileSync(join(changeDir, 'tasks.md'), '# 任务\nv1\n')
  const r1 = snapshotBaseline({ specBase: root, change: CHANGE, changeDir })
  assert.equal(r1.captured, true, `首次捕获: ${JSON.stringify(r1)}`)
  const r2 = snapshotBaseline({ specBase: root, change: CHANGE, changeDir })
  assert.equal(r2.captured, false, '二次调用不覆盖（首写者胜）')
  const j = JSON.parse(readFileSync(join(root, '.runtime', 'state', `route-hindsight-baseline-${CHANGE}.json`), 'utf8'))
  assert.equal(j.design, '# 设计\nv1\n')
  rmSync(root, { recursive: true, force: true })
})

test('① 指标计算正例：四元组各就各位', () => {
  const { root, changeDir } = makeRepo()
  // design：4 行改 3 行 → LCS=1 → (4-1)/4 = 0.75
  writeBaseline(root, { design: 'a\nb\nc\nd', tasks: 't1\nt2\nt3\nt4\nt5' })
  writeFileSync(join(changeDir, 'design.md'), 'a\nx\ny\nz')
  writeFileSync(join(changeDir, 'tasks.md'), 't1\nt2\nT3\nt4\nt5') // 5 行改 1 行 → 0.2
  writeRun(root, '20260928T000001', { change: CHANGE, status: 'failed' })
  writeRun(root, '20260928T000002', { change: CHANGE, status: 'failed' })
  writeRun(root, '20260928T000003', { change: CHANGE, status: 'passed' }) // 通过不计
  writeRun(root, '20260928T000004', { change: '别的变更', status: 'failed' }) // 他变更不计
  const m = computeHindsightMetrics({ changeDir, reviewJson: REVIEW_2FINDING, flowState: { tier: 'thin' } })
  assert.equal(m.designRewriteRatio, 0.75)
  assert.equal(m.tasksRewriteRatio, 0.2)
  assert.equal(m.blindDims, 2)
  assert.equal(m.testFailures, 2)
  assert.equal(m.raw.baselinePresent, true)
  assert.equal(m.raw.flowTier, 'thin')
  rmSync(root, { recursive: true, force: true })
})

test('① 反例（真实形态回放 FP=0）：agent 只填 AGENT 槽（纯增行）＋评审全 ok＋零实测失败 → 不标记', () => {
  const { root, changeDir } = makeRepo()
  const designV1 = [
    '# 设计记录',
    '<!--AGENT:槽1 做法 -->',
    '<!--AGENT:槽2 接口契约 -->',
    '<!--AGENT:槽3 盲维四问作答 -->',
    '<!--AGENT:槽4 风险 -->',
  ].join('\n')
  // 终稿＝首版逐字保留＋槽下追加作答行（computeEditRatio 口径：纯增行不改写原文不计入）
  const designFinal = designV1 + '\n复用既有模块，无新接口。\n不适用：单仓单进程\n不适用：无并发面\n风险低'
  const tasksV1 = '- [ ] task-01: 初始草稿'
  writeBaseline(root, { design: designV1, tasks: tasksV1 })
  writeFileSync(join(changeDir, 'design.md'), designFinal)
  writeFileSync(join(changeDir, 'tasks.md'), tasksV1 + '\n- [x] task-01: 已完成')
  writeRun(root, '20260928T000009', { change: CHANGE, status: 'passed' })
  const m = computeHindsightMetrics({ changeDir, reviewJson: REVIEW_OK, flowState: { tier: 'thin' } })
  assert.equal(m.designRewriteRatio, 0)
  assert.equal(m.tasksRewriteRatio, 0)
  assert.equal(m.blindDims, 0)
  assert.equal(m.testFailures, 0)
  const mk = markHindsight({ cwd: root, specBase: root, change: CHANGE, metrics: m })
  assert.equal(mk.marked, false)
  assert.equal(existsSync(join(root, '.runtime', 'route-hindsight.json')), false, '无超阈不落库')
  rmSync(root, { recursive: true, force: true })
})

test('① 无快照（旧变更/起草失败）→ 比例零信号，不误标', () => {
  const { root, changeDir } = makeRepo()
  writeFileSync(join(changeDir, 'design.md'), 'x\n')
  const m = computeHindsightMetrics({ changeDir, reviewJson: null, flowState: null })
  assert.equal(m.designRewriteRatio, 0)
  assert.equal(m.tasksRewriteRatio, 0)
  assert.equal(m.blindDims, 0)
  assert.equal(m.raw.baselinePresent, false)
  rmSync(root, { recursive: true, force: true })
})

test('① CRLF 归一：首版 LF、终稿 CRLF，内容相同 → 比例 0（跨平台不虚增）', () => {
  const { root, changeDir } = makeRepo()
  writeBaseline(root, { design: 'l1\nl2\nl3' })
  writeFileSync(join(changeDir, 'design.md'), 'l1\r\nl2\r\nl3')
  const m = computeHindsightMetrics({ changeDir, reviewJson: null, flowState: null })
  assert.equal(m.designRewriteRatio, 0)
  rmSync(root, { recursive: true, force: true })
})

test('② 阈值边界：等于不过（> 口径）／超过即过——三路常量；tasks 改写率判定退役', () => {
  assert.equal(HINDSIGHT_THRESHOLDS.designRewriteRatio, 0.5)
  assert.equal('tasksRewriteRatio' in HINDSIGHT_THRESHOLDS, false, 'tasksRewriteRatio 判定键已退役（2026-11-08-hindsight-tasks-ratio-retire）')
  assert.equal(HINDSIGHT_THRESHOLDS.blindDims, 2)
  assert.equal(HINDSIGHT_THRESHOLDS.testFailures, 2)
  const mk = (root, metrics) => markHindsight({ cwd: root, specBase: root, change: CHANGE, metrics })
  const cases = [
    [{ designRewriteRatio: 0.5 }, false], [{ designRewriteRatio: 0.51 }, true],
    [{ blindDims: 1 }, false], [{ blindDims: 2 }, true],
    [{ testFailures: 1 }, false], [{ testFailures: 2 }, true],
    [{ tasksRewriteRatio: 0.61 }, false], [{ tasksRewriteRatio: 1 }, false],
  ]
  for (const [metrics, expect] of cases) {
    const root = mkdtempSync(join(tmpdir(), 'rh-b-'))
    const r = mk(root, metrics)
    assert.equal(r.marked, expect, `边界 ${JSON.stringify(metrics)} 应 ${expect ? '标记' : '不标记'}`)
    assert.equal(existsSync(join(root, '.runtime', 'route-hindsight.json')), expect)
    rmSync(root, { recursive: true, force: true })
  }
})

test('② tasks 改写率判定退役：与 design 组合超阈时 reasons 只含 design 一路', () => {
  const root = mkdtempSync(join(tmpdir(), 'rh-r-'))
  const r = markHindsight({ cwd: root, specBase: root, change: CHANGE, metrics: { designRewriteRatio: 0.8, tasksRewriteRatio: 0.9, blindDims: 0, testFailures: 0 } })
  assert.equal(r.marked, true, 'design 超阈仍标记')
  assert.equal(r.reasons.length, 1, `reasons 只含一路（实测 ${JSON.stringify(r.reasons)}）`)
  assert.ok(r.reasons[0].includes('design') && !r.reasons.join('').includes('tasks'), `reasons 不含 tasks 字样: ${JSON.stringify(r.reasons)}`)
  const j = JSON.parse(readFileSync(join(root, '.runtime', 'route-hindsight.json'), 'utf8'))
  assert.equal(j.metrics.tasksRewriteRatio, 0.9, 'metrics 字段照写（观测面保留）')
  rmSync(root, { recursive: true, force: true })
})

test('③ 落库幂等：重复 mark 同内容整文件覆盖，字段齐全（per-repo 单条）', () => {
  const root = mkdtempSync(join(tmpdir(), 'rh-m-'))
  const metrics = { designRewriteRatio: 0.8, tasksRewriteRatio: 0.1, blindDims: 0, testFailures: 0, raw: {} }
  const r1 = markHindsight({ cwd: root, specBase: root, change: CHANGE, metrics })
  assert.equal(r1.marked, true)
  const p = join(root, '.runtime', 'route-hindsight.json')
  const j1 = JSON.parse(readFileSync(p, 'utf8'))
  assert.equal(j1.change, CHANGE)
  assert.ok(j1.marked_at)
  assert.deepEqual(j1.metrics, { designRewriteRatio: 0.8, tasksRewriteRatio: 0.1, blindDims: 0, testFailures: 0 })
  assert.ok(Array.isArray(j1.reasons) && j1.reasons.length === 1 && j1.reasons[0].includes('design'), `reasons: ${JSON.stringify(j1.reasons)}`)
  const r2 = markHindsight({ cwd: root, specBase: root, change: CHANGE, metrics })
  assert.equal(r2.marked, true)
  const j2 = JSON.parse(readFileSync(p, 'utf8'))
  assert.equal(j2.change, CHANGE, '整文件覆盖仍单条')
  rmSync(root, { recursive: true, force: true })
})

test('④ readHindsightHint：无文件/损坏 JSON → null；有标记 → 疑似提示含变更名与计数', () => {
  const root = mkdtempSync(join(tmpdir(), 'rh-h-'))
  assert.equal(readHindsightHint({ specBase: root }), null, '无文件 → null')
  mkdirSync(join(root, '.runtime'), { recursive: true })
  writeFileSync(join(root, '.runtime', 'route-hindsight.json'), '{not json')
  assert.equal(readHindsightHint({ specBase: root }), null, '损坏 JSON → null')
  markHindsight({ cwd: root, specBase: root, change: CHANGE, metrics: { designRewriteRatio: 0.9, tasksRewriteRatio: 0.2, blindDims: 3, testFailures: 2 } })
  const hint = readHindsightHint({ specBase: root })
  assert.ok(typeof hint === 'string' && hint.length > 0, '有标记 → 文案')
  assert.ok(hint.includes(CHANGE), `含变更名: ${hint}`)
  assert.ok(hint.includes('疑似'), '措辞「疑似」非定罪')
  assert.ok(hint.includes('90%'), `含 design 比例: ${hint}`)
  assert.ok(hint.includes('盲维') && hint.includes('3'), `含盲维计数: ${hint}`)
  assert.ok(hint.includes('2'), `含实测失败计数: ${hint}`)
  rmSync(root, { recursive: true, force: true })
})

test('④ 旧标记兼容：存量标记（reasons 含 tasks 改写率、metrics 含 tasksRewriteRatio）读取渲染不崩', () => {
  const root = mkdtempSync(join(tmpdir(), 'rh-legacy-'))
  mkdirSync(join(root, '.runtime'), { recursive: true })
  writeFileSync(join(root, '.runtime', 'route-hindsight.json'), JSON.stringify({
    change: CHANGE, marked_at: '2026-11-08T00:00:00.000Z',
    metrics: { designRewriteRatio: 0, tasksRewriteRatio: 0.8, blindDims: 0, testFailures: 0 },
    reasons: ['tasks 机器预填稿改写率 0.8 > 0.6'],
  }))
  const hint = readHindsightHint({ specBase: root })
  assert.ok(typeof hint === 'string' && hint.includes(CHANGE), `旧标记 hint 正常渲染: ${hint}`)
  assert.ok(hint.includes('疑似'), '措辞「疑似」非定罪')
  const mark = readHindsightMark({ specBase: root })
  assert.equal(mark.change, CHANGE)
  assert.equal(mark.metrics.tasksRewriteRatio, 0.8, '额外字段不破坏结构化读取')
  rmSync(root, { recursive: true, force: true })
})

// ── ⑤ 勾选翻格归一（2026-10-05-hindsight-checkbox-noise）：v2 镜像任务行翻格=簿记非改写 ──
const TASKS_BASE = [
  '# 任务注册表（Tasks）— 2026-10-05-c-x',
  '',
  '- [ ] task-01: 甲需求文本',
  '- [ ] task-02: 乙需求文本',
  '- [ ] task-03: 丙需求文本',
].join('\n')

test('⑤ 纯勾选翻格零信号：全勾零改写 → tasksRewriteRatio=0 且不标记', () => {
  const { root, changeDir } = makeRepo()
  writeBaseline(root, { design: '# 设计\n原文', tasks: TASKS_BASE })
  writeFileSync(join(changeDir, 'design.md'), '# 设计\n原文')
  writeFileSync(join(changeDir, 'tasks.md'), [
    '# 任务注册表（Tasks）— 2026-10-05-c-x',
    '- [x] task-01: 甲需求文本',
    '- [x] task-02: 乙需求文本',
    '- [x] task-03: 丙需求文本',
  ].join('\n'))
  const m = computeHindsightMetrics({ changeDir, reviewJson: null, flowState: null })
  assert.equal(m.tasksRewriteRatio, 0, `纯翻格改写比 0（实测 ${m.tasksRewriteRatio}——修复前 0.75）`)
  const mk = markHindsight({ cwd: root, specBase: root, change: CHANGE, metrics: m })
  assert.equal(mk.marked, false, '四路指标全零信号 → 不落标记')
  rmSync(root, { recursive: true, force: true })
})

test('⑤ 翻格+真实改写：只按文本改写行计（3 任务改 1 条 → 0.25）', () => {
  const { root, changeDir } = makeRepo()
  writeBaseline(root, { design: '# 设计\n原文', tasks: TASKS_BASE })
  writeFileSync(join(changeDir, 'design.md'), '# 设计\n原文')
  writeFileSync(join(changeDir, 'tasks.md'), [
    '# 任务注册表（Tasks）— 2026-10-05-c-x',
    '- [x] task-01: 甲需求文本被真实改写',
    '- [x] task-02: 乙需求文本',
    '- [X] task-03: 丙需求文本',  // 大写 X 同归一
  ].join('\n'))
  const m = computeHindsightMetrics({ changeDir, reviewJson: null, flowState: null })
  assert.equal(m.tasksRewriteRatio, 0.25, `只计文本改写行 1/4（实测 ${m.tasksRewriteRatio}）`)
  rmSync(root, { recursive: true, force: true })
})

test('⑤ design 面不归一：checkbox 形态差异仍计改写（口径与修复前一致）', () => {
  const { root, changeDir } = makeRepo()
  writeBaseline(root, { design: '# 设计\n- [x] 旧文本', tasks: TASKS_BASE })
  writeFileSync(join(changeDir, 'design.md'), '# 设计\n- [ ] 旧文本')
  writeFileSync(join(changeDir, 'tasks.md'), TASKS_BASE)
  const m = computeHindsightMetrics({ changeDir, reviewJson: null, flowState: null })
  assert.equal(m.designRewriteRatio, 0.5, `design checkbox 行差异照计 1/2（实测 ${m.designRewriteRatio}）`)
  rmSync(root, { recursive: true, force: true })
})

// ── 2026-12-29-minimum-sufficient-routing task-03：事后信号 thin-but-micro-shaped（八条件 + 写入规则 + 提醒 + 乐观并发） ──

const RT_SEG = (p, body) => `diff --git a/${p} b/${p}\nindex 1111111..2222222 100644\n--- a/${p}\n+++ b/${p}\n${body}`
const RT_SMALL_PATCH = RT_SEG('src/a.js', '@@ -1 +1 @@\n-const a = 1\n+const a = 2\n')
const rtState = (over = {}) => ({
  tier: 'thin',
  routing: { decided_by: 'auto', selected: 'thin', basis: null, authorization: 'auto-default', recorded_at: 't' },
  ...over,
})

test('FR-04 八条件正例：auto thin 无 basis + 小 diff（非测试 ≤2 文件 ≤80 行且无信号）→ 匹配', () => {
  const r = evaluateRoutingHindsight({ flowState: rtState(), routingMode: 'auto', patchText: RT_SMALL_PATCH, frozenFiles: ['src/a.js'] })
  assert.equal(r.match, true, JSON.stringify(r))
  assert.equal(ROUTING_HINDSIGHT_REASON, 'thin-but-micro-shaped')
})

test('FR-04 六则排除反例 + selected/escalated/basis 排除：全部不匹配', () => {
  const base = { routingMode: 'auto', patchText: RT_SMALL_PATCH, frozenFiles: ['src/a.js'] }
  const cases = [
    ['mode: micro 在场', { flowState: rtState({ mode: 'micro' }) }],
    ['escalated_from_micro 非空', { flowState: rtState({ escalated_from_micro: '2026-12-29T00:00:00Z' }) }],
    ['decided_by 为 user', { flowState: rtState({ routing: { decided_by: 'user', selected: 'thin', basis: null } }) }],
    ['routing: manual 配置', { flowState: rtState(), routingMode: 'manual' }],
    ['patch unavailable', { flowState: rtState(), patchText: '', frozenFiles: null }],
    ['routing 块缺失', { flowState: rtState({ routing: undefined }) }],
    ['selected: thick 不标', { flowState: rtState({ routing: { decided_by: 'auto', selected: 'thick', basis: null } }) }],
    ['escalated_to: thick 不标', { flowState: rtState({ escalated_to: 'thick' }) }],
    ['basis 非空不标', { flowState: rtState({ routing: { decided_by: 'auto', selected: 'thin', basis: '需求已含决策' } }) }],
  ]
  for (const [label, override] of cases) {
    const r = evaluateRoutingHindsight({ ...base, ...override })
    assert.equal(r.match, false, `排除反例应不匹配：${label}`)
  }
})

test('FR-04 diff 形态反例：>2 非测试文件 / >80 行 / 契约信号 / 路径信号 → 不匹配；测试文件行不计', () => {
  const p2 = RT_SEG('src/a.js', '@@ -1 +1 @@\n-const a = 1\n+const a = 2\n') + RT_SEG('src/b.js', '@@ -1 +1 @@\n-const b = 1\n+const b = 2\n') + RT_SEG('src/c.js', '@@ -1 +1 @@\n-const c = 1\n+const c = 2\n')
  assert.equal(evaluateRoutingHindsight({ flowState: rtState(), patchText: p2, frozenFiles: ['src/a.js', 'src/b.js', 'src/c.js'] }).match, false, '3 个非测试文件不匹配')
  const many = RT_SEG('src/a.js', '@@ -1 +1,81 @@\n' + Array.from({ length: 81 }, (_, i) => `+const x${i} = ${i}`).join('\n') + '\n')
  assert.equal(evaluateRoutingHindsight({ flowState: rtState(), patchText: many, frozenFiles: ['src/a.js'] }).match, false, '>80 行不匹配')
  const contract = RT_SEG('src/a.js', '@@ -1 +1 @@\n-const a = 1\n+export function f() {}\n')
  assert.equal(evaluateRoutingHindsight({ flowState: rtState(), patchText: contract, frozenFiles: ['src/a.js'] }).match, false, '契约信号命中不匹配')
  const pathSig = RT_SEG('migrations/001.sql', '@@ -1 +1 @@\n-a\n+b\n')
  assert.equal(evaluateRoutingHindsight({ flowState: rtState(), patchText: pathSig, frozenFiles: ['migrations/001.sql'] }).match, false, '路径信号命中不匹配')
  // 测试文件行不计入非测试 diff（大测试夹具 + 小业务改动仍匹配）
  const withTest = RT_SMALL_PATCH + RT_SEG('test/a.test.mjs', '@@ -1 +1,100 @@\n' + Array.from({ length: 100 }, (_, i) => `+const t${i} = ${i}`).join('\n') + '\n')
  assert.equal(evaluateRoutingHindsight({ flowState: rtState(), patchText: withTest, frozenFiles: ['src/a.js', 'test/a.test.mjs'] }).match, true, '测试文件行不计入非测试 diff')
})

function makeRoutingChangeDir({ change = '2026-12-29-rt-sig', patch = RT_SMALL_PATCH, files = ['src/a.js'], flowState = rtState() } = {}) {
  const specBase = mkdtempSync(join(tmpdir(), 'rh-route-'))
  const changeDir = join(specBase, 'changes', change)
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(changeDir, 'flow-state.yaml'), JSON.stringify(flowState))
  writeFileSync(join(changeDir, 'change.patch'), patch)
  writeFileSync(join(changeDir, 'change-patch.json'), JSON.stringify({ files }))
  return { specBase, changeDir, change }
}

test('markRoutingHindsight：八条件成立落盘标记（reasons 含 thin-but-micro-shaped）；单槽写入规则三则', () => {
  const { specBase, change } = makeRoutingChangeDir()
  const r = markRoutingHindsight({ specBase, change, routingMode: 'auto', flowState: rtState(), patchText: RT_SMALL_PATCH, frozenFiles: ['src/a.js'] })
  assert.equal(r.marked, true, JSON.stringify(r))
  const mark = readHindsightMark({ specBase })
  assert.equal(mark.change, change)
  assert.ok(mark.reasons.includes(ROUTING_HINDSIGHT_REASON), 'reasons 含 thin-but-micro-shaped')
  assert.equal(readHindsightHint({ specBase }), null, '仅 micro 类标记不渲染「疑似该走预段未走」提示')

  // 规则①：pending brainstorm 类标记（他变更）在场 → 跳过写入
  markHindsight({ cwd: specBase, specBase, change: 'other-change', metrics: { designRewriteRatio: 0.8 } })
  const skipped = markRoutingHindsight({ specBase, change, routingMode: 'auto', flowState: rtState(), patchText: RT_SMALL_PATCH, frozenFiles: ['src/a.js'] })
  assert.equal(skipped.marked, false)
  assert.equal(skipped.skipped, 'pending-brainstorm')
  assert.equal(readHindsightMark({ specBase }).change, 'other-change', 'pending brainstorm 标记不被覆盖')

  // 规则②：micro 槽正常写（覆盖他变更 micro 槽）
  writeFileSync(join(specBase, '.runtime', 'route-hindsight.json'), JSON.stringify({ change: 'prev-micro', marked_at: 't', metrics: {}, reasons: [ROUTING_HINDSIGHT_REASON] }, null, 2) + '\n')
  const over = markRoutingHindsight({ specBase, change, routingMode: 'auto', flowState: rtState(), patchText: RT_SMALL_PATCH, frozenFiles: ['src/a.js'] })
  assert.equal(over.marked, true)
  assert.equal(readHindsightMark({ specBase }).change, change, 'micro 槽被新 micro 标记覆盖')

  // 规则③：同一变更双信号 reasons 合并（micro 先写 → markHindsight 合并）
  markHindsight({ cwd: specBase, specBase, change, metrics: { designRewriteRatio: 0.8 } })
  const merged = readHindsightMark({ specBase })
  assert.equal(merged.change, change)
  assert.ok(merged.reasons.includes(ROUTING_HINDSIGHT_REASON), '保留 micro reason')
  assert.ok(merged.reasons.some((x) => String(x).includes('design')), '含 brainstorm reason')
  rmSync(specBase, { recursive: true, force: true })
})

test('一次性提醒：首次 consume 返回含变更名与 --micro 的行并写 reminded_at，二次 null', () => {
  const { specBase, change } = makeRoutingChangeDir()
  markRoutingHindsight({ specBase, change, routingMode: 'auto', flowState: rtState(), patchText: RT_SMALL_PATCH, frozenFiles: ['src/a.js'] })
  const first = consumeRoutingHindsightReminder({ specBase })
  assert.ok(typeof first === 'string' && first.includes(change) && first.includes('--micro'), `首次提醒: ${first}`)
  assert.ok(readHindsightMark({ specBase }).reminded_at, 'reminded_at 持久化')
  assert.equal(consumeRoutingHindsightReminder({ specBase }), null, '二次不重复提醒')
  rmSync(specBase, { recursive: true, force: true })
})

test('混合标记分流：brainstorm+micro 双 reasons → 提醒通道不消费（走同意门 brainstorm 类优先）', () => {
  const { specBase } = makeRoutingChangeDir()
  mkdirSync(join(specBase, '.runtime'), { recursive: true })
  writeFileSync(join(specBase, '.runtime', 'route-hindsight.json'), JSON.stringify({
    change: 'mix', marked_at: 't',
    metrics: { designRewriteRatio: 0.8 }, reasons: ['design 机器稿改写比 0.8 > 0.5', ROUTING_HINDSIGHT_REASON],
  }))
  assert.equal(consumeRoutingHindsightReminder({ specBase }), null, '混合标记不走提醒通道')
  const hint = readHindsightHint({ specBase })
  assert.ok(hint && hint.includes('设计') === false && hint.includes('micro'), '提示文案渲染 micro 原因')
  rmSync(specBase, { recursive: true, force: true })
})

test('确定性并发回归：消费间隙槽位被改写成 brainstorm 标记 → reminded_at 更新放弃，brainstorm 标记保留', () => {
  const { specBase } = makeRoutingChangeDir()
  const markPath = join(specBase, '.runtime', 'route-hindsight.json')
  mkdirSync(join(specBase, '.runtime'), { recursive: true })
  const microMark = { change: 'm1', marked_at: 't', metrics: {}, reasons: [ROUTING_HINDSIGHT_REASON] }
  writeFileSync(markPath, JSON.stringify(microMark, null, 2) + '\n')
  const rawBefore = readFileSync(markPath, 'utf8')
  // 模拟并行会话在读取与写入间隙写入新 brainstorm 标记
  const brainstormMark = { change: 'b2', marked_at: 't2', metrics: { designRewriteRatio: 0.9 }, reasons: ['design 机器稿改写比 0.9 > 0.5'] }
  writeFileSync(markPath, JSON.stringify(brainstormMark, null, 2) + '\n')
  const ok = rewriteHindsightMarkIfUnchanged({ markPath, rawBefore, next: { ...microMark, reminded_at: 'now' } })
  assert.equal(ok, false, '槽位变化放弃本次写')
  const after = JSON.parse(readFileSync(markPath, 'utf8'))
  assert.equal(after.change, 'b2', 'brainstorm 标记保留')
  assert.equal(after.reminded_at, undefined, '未写入 reminded_at')
  rmSync(specBase, { recursive: true, force: true })
})
