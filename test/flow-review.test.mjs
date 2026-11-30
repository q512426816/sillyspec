/**
 * flow-review.test.mjs — 轻量变更独立评审（2026-09-25-thin-review-slice）
 *
 * 覆盖验收面：
 *   ① 危险证据定档矩阵：承诺词一票/盲维实质作答/diff 原语/决策密度/声明一票/全静豁免/采样桶；
 *   ② 评审任务书渲染：材料路径/预算帽/只读纪律/schema 契约；
 *   ③ review.json 校验三态：合法 PASS / 字段错误清单 / FAIL+P1 形状。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  classifyReviewNeed, renderReviewerTaskbook, validateReviewJson, reviewAnchoredToHead, sampleBucket, isOpenFinding,
} from '../src/flow-review.js'

function makeChangeDir(designText, requirementsText) {
  const root = mkdtempSync(join(tmpdir(), 'frv-'))
  const changeDir = join(root, 'changes', 'c-x')
  mkdirSync(changeDir, { recursive: true })
  if (designText) writeFileSync(join(changeDir, 'design.md'), designText)
  if (requirementsText) writeFileSync(join(changeDir, 'requirements.md'), requirementsText)
  return { root, changeDir }
}

const DESIGN_SLOTS = [
  '# 设计记录',
  '<!-- MACHINE-DRAFT:design-boundaries:0000000000000000000000000000000000000000000000000000000000000000:begin x -->',
  '1. 乱序……',
  '<!-- MACHINE-DRAFT:design-boundaries:end -->',
  '<!--AGENT:槽3 盲维四问作答 -->',
  '__ANSWER__',
  '',
].join('\n')

test('① 定档矩阵：五路信号与豁免举证', () => {
  // 承诺词一票（requirements 命中「不丢失」——D 收敛后幂等已移除，用交付语义词）
  let { root, changeDir } = makeChangeDir(DESIGN_SLOTS.replace('__ANSWER__', '不适用：无'), '# 需求\n写入不丢失\n')
  let t = classifyReviewNeed({ changeDir, patchText: '', change: 'q1' })
  assert.equal(t.required, true)
  assert.ok(t.reasons.some((r) => /承诺词/.test(r)), `承诺词一票: ${t.reasons}`)
  rmSync(root, { recursive: true, force: true })

  // 盲维实质作答（非「不适用」开头）
  ;({ root, changeDir } = makeChangeDir(DESIGN_SLOTS.replace('__ANSWER__', '1. 乱序：用队列缓冲晚到事件'), '# 需求\n普通\n'))
  t = classifyReviewNeed({ changeDir, patchText: '', change: 'q2' })
  assert.ok(t.reasons.some((r) => /盲维四问有实质作答/.test(r)), `盲维信号: ${t.reasons}`)
  rmSync(root, { recursive: true, force: true })

  // diff 危险原语（物证）
  t = classifyReviewNeed({ changeDir: mkdtempSync(join(tmpdir(), 'frv-')), patchText: '+++ x\n+asyncio.Lock()', change: 'q3' })
  assert.ok(t.reasons.some((r) => /原语/.test(r)), `原语信号: ${t.reasons}`)

  // cursor 收窄两向（2026-10-06-litest-p1-fixes 实测：原 \bcursor\b 意图抓 DB 游标却撞本仓
  // harness 名 cursor——纯文案变更因断言 includes('cursor') 被判危险原语起子代理评审）：
  // 纯名词/harness 名不触发；DB-API 调用 db.cursor() / 分页协议词 next_cursor 用法形态仍触发
  {
    const offBucket1 = 'name-off-bucket-c1'
    const offBucket2 = 'name-off-bucket-c2'
    assert.equal(sampleBucket(offBucket1), false, '夹具名 c1 在桶外')
    assert.equal(sampleBucket(offBucket2), false, '夹具名 c2 在桶外')
    const quietC = makeChangeDir(DESIGN_SLOTS.replace('__ANSWER__', '不适用：无'), '# 需求\n普通\n')
    t = classifyReviewNeed({
      changeDir: quietC.changeDir, change: offBucket1,
      patchText: "+++ a\n+assert(out.includes('cursor') && harness === 'cursor-agent')\n+const cur = detectCursor(ctx)",
    })
    assert.equal(t.required, false, `cursor 纯名词/harness 名不再触发原语: ${t.reasons}`)
    t = classifyReviewNeed({
      changeDir: quietC.changeDir, change: offBucket2,
      patchText: '+++ a\n+const cur = db.cursor()\n+const page = res.next_cursor',
    })
    assert.ok(t.reasons.some((r) => /原语/.test(r)), `db.cursor()/next_cursor 用法形态仍触发: ${t.reasons}`)
    rmSync(quietC.root, { recursive: true, force: true })
  }

  // 决策密度
  t = classifyReviewNeed({ changeDir: mkdtempSync(join(tmpdir(), 'frv-')), patchText: '', editRatio: 0.75, change: 'q4' })
  assert.ok(t.reasons.some((r) => /决策密度/.test(r)), `密度信号: ${t.reasons}`)

  // 声明一票（双向）
  t = classifyReviewNeed({ changeDir: mkdtempSync(join(tmpdir(), 'frv-')), patchText: 'x', reviewForce: true, change: 'q5' })
  assert.equal(t.required, true)
  t = classifyReviewNeed({ changeDir: mkdtempSync(join(tmpdir(), 'frv-')), patchText: '+++ a\n+asyncio.Lock()', reviewForce: false, change: 'q6' })
  assert.equal(t.required, false, '--no-review 压过原语命中')

  // 全静 + 非采样桶名 → 豁免且证据可列
  const quiet = makeChangeDir(DESIGN_SLOTS.replace('__ANSWER__', '不适用：无风险面'), '# 需求\n普通\n')
  const offBucket = 'name-off-bucket'
  assert.equal(sampleBucket(offBucket), false, '夹具名确在桶外（若改 SALT 请重选）')
  t = classifyReviewNeed({ changeDir: quiet.changeDir, patchText: '+++ a\n+let x = 1', change: offBucket })
  assert.equal(t.required, false)
  assert.ok(t.exemptEvidence.length >= 3, `豁免证据齐全: ${t.exemptEvidence}`)
  rmSync(quiet.root, { recursive: true, force: true })

  // 全静 + 采样桶名 → 抽查必评
  let bucket0 = 'b0'
  for (let i = 0; !sampleBucket(bucket0); i++) bucket0 = `b0-${i}`
  t = classifyReviewNeed({ changeDir: mkdtempSync(join(tmpdir(), 'frv-')), patchText: '', change: bucket0 })
  assert.equal(t.required, true)
  assert.equal(t.sampled, true)
  assert.ok(t.reasons.some((r) => /抽查采样/.test(r)))
})

// ── 否定语境消解（2026-10-05-review-promise-negation）：盲维第4问作答的否定式「串台」
// 不再一票升级；用户原话与非否定语境口径不变。v2 纯 markdown 夹具（四问原文行逐字同源，
// stripV2QuestionLines 才能剥掉——夹具自污染防护）。──
const DESIGN_V2_BND = [
  '# 设计记录',
  '## 做法概述',
  '纯文本变换。',
  '## 边界与并发（盲维四问——每问必答，答不了即设计缺口）',
  '1. 乱序/迟到到达：输入或事件乱序时，本设计的假设还成立吗？',
  '2. 并发写：两个执行体同时操作同一数据/文件会发生什么？',
  '3. 切换/生命周期：会话、请求或变更中途切换/中断时状态是否安全？',
  '4. 作用域：跨工作区/跨仓/多实例时数据会不会串台？',
  '__ANSWER__',
  '## 风险与死路',
  '见上。',
].join('\n')

test('④ 否定语境消解：design 作答否定式「串台」不再一票升级', () => {
  // 桶外名先钉（在桶内就换名直到桶外；若改 SALT 夹具自适应——同既有采样纪律）
  let quietName = 'neg-off-bucket'
  for (let i = 0; sampleBucket(quietName); i++) quietName = `neg-off-${i}`
  assert.equal(sampleBucket(quietName), false)

  // 三种否定形态逐一：不适用开头（避盲维信号）+ 否定串台短语
  for (const [label, answer] of [
    ['无串台面', '不适用：纯输出层追加，无串台面。'],
    ['不会串台', '不适用：单进程同步变换，不会串台。'],
    ['杜绝串台', '不适用：零共享状态，杜绝串台与误伤。'],
    ['不串台（整词，2026-10-06-review-anchor-and-negation）', '不适用：前缀按 changeName 过滤不串台。'],
  ]) {
    const { root, changeDir } = makeChangeDir(DESIGN_V2_BND.replace('__ANSWER__', answer), '# 需求\n普通需求文本\n')
    const t = classifyReviewNeed({ changeDir, patchText: '+++ a\n+let x = 1', change: quietName })
    assert.equal(t.required, false, `${label}：不再升级（reasons=${t.reasons}）`)
    assert.ok(!t.reasons.some((r) => /承诺词/.test(r)), `${label}：承诺词条不在 reasons`)
    assert.ok(t.exemptEvidence.some((e) => /无高危承诺词/.test(e)), `${label}：豁免证据含无承诺词`)
    rmSync(root, { recursive: true, force: true })
  }
})

test('⑤ 用户原话口径：requirements 非否定「串台」仍一票升级', () => {
  const { root, changeDir } = makeChangeDir(
    DESIGN_V2_BND.replace('__ANSWER__', '不适用：无。'),
    '# 需求\n修复跨实例数据串台问题\n',
  )
  const t = classifyReviewNeed({ changeDir, patchText: '+++ a\n+let x = 1', change: 'neg-req-hit' })
  assert.equal(t.required, true, 'requirements 非否定串台升级')
  assert.ok(t.reasons.some((r) => /承诺词命中「串台」/.test(r)), `承诺词条在场: ${t.reasons}`)
  rmSync(root, { recursive: true, force: true })
})

test('⑥ 非否定语境保留：design 作答「解决串台」照常升级', () => {
  for (const [label, answer] of [
    ['解决串台', '本设计的核心是解决多实例间的串台与误归属。'],
    ['仍存在串台', '切换中途中断时仍存在串台风险，需评审重点看。'],
    ['无法杜绝串台（风险自认）', '多实例并发下无法杜绝串台，属已知残留。'],
    ['难免串台（风险自认）', '跨仓场景难免串台，接受该边界。'],
    ['避免不了串台（风险自认）', '晚到事件下避免不了串台，文档已声明。'],
    ['不排除串台（风险自认，整词反向）', '高并发下不排除串台可能，评审需重点看。'],
  ]) {
    const { root, changeDir } = makeChangeDir(
      DESIGN_V2_BND.replace('__ANSWER__', answer),
      '# 需求\n普通需求文本\n',
    )
    const t = classifyReviewNeed({ changeDir, patchText: '+++ a\n+let x = 1', change: 'neg-keep-hit' })
    assert.ok(t.reasons.some((r) => /承诺词命中「串台」/.test(r)), `${label}：保留升级（reasons=${t.reasons}）`)
    rmSync(root, { recursive: true, force: true })
  }
})

test('② 评审任务书：材料/预算帽/只读/schema 四要素', () => {
  const book = renderReviewerTaskbook({ change: 'c1', changeDir: '/x/c1' })
  assert.match(book, /请求预算硬帽 12/)
  assert.match(book, /只读——禁止修改任何文件/)
  assert.match(book, /review\.json/)
  assert.match(book, /requirements\.md/)
  assert.match(book, /change\.patch/)
  assert.match(book, /"verdict": "PASS" \| "FAIL"/)
  assert.match(book, /盲维四问真实性/)
  assert.match(book, /披露边界显式裁决（必答，不许默认放行/, '边界裁决条款在场')
  assert.match(book, /未裁决=未审/);
  // 评审对象锚（2026-10-06-review-anchor-and-negation）：head 传入 → 任务书印 sha + schema
  // 含 reviewedAgainst；缺省 → 引导评审员自填（git rev-parse HEAD）
  const sha = 'a'.repeat(40)
  const bookHead = renderReviewerTaskbook({ change: 'c1', changeDir: '/x/c1', head: sha })
  assert.match(bookHead, new RegExp(sha), '任务书印评审对象 HEAD 完整 sha')
  assert.match(bookHead, /reviewedAgainst.*照抄任务书标注/, 'schema 含 reviewedAgainst 照抄指引')
  const bookNoHead = renderReviewerTaskbook({ change: 'c1', changeDir: '/x/c1' })
  assert.match(bookNoHead, /git rev-parse HEAD/, 'head 缺省 → 引导评审员自填 rev-parse 输出')
  assert.match(bookNoHead, /reviewedAgainst/, 'head 缺省 schema 仍含 reviewedAgainst 字段')
})

test('②b 任务书前轮 findings 读取：review.json 缺席时回退最新 superseded 隔离件（复审语义不因隔离丢失）', () => {
  const mkRev = (verdict, titles) => JSON.stringify({
    schemaVersion: 1, change: 'c-x', reviewer: 'subagent', verdict,
    findings: titles.map((t) => ({ severity: 'P2', title: t, evidence: 'x', location: 'a.js:1' })),
    dimensionNotes: {}, reviewedAt: '2026',
  })
  // 隔离件在场（两个，时间戳字典序后者为最新）、review.json 缺席 → 注入最新隔离件的 findings
  {
    const { root, changeDir } = makeChangeDir('# d', '# r')
    writeFileSync(join(changeDir, 'review.json.superseded-20261009T000001'), mkRev('FAIL', ['旧隔离件发现A', '旧隔离件发现B']))
    writeFileSync(join(changeDir, 'review.json.superseded-20261010T000002'), mkRev('FAIL', ['最新隔离件发现C']))
    const book = renderReviewerTaskbook({ change: 'c-x', changeDir })
    assert.match(book, /前轮评审 findings（1 项，前轮 verdict=FAIL）——本轮是复审/, `注入最新隔离件 findings（1 项）：${book.includes('前轮评审') ? book.split('【前轮')[1]?.slice(0, 80) : '无前轮段'}`)
    assert.ok(book.includes('最新隔离件发现C'), '内容取最新隔离件')
    assert.ok(!book.includes('旧隔离件发现A'), '不取旧隔离件')
    assert.match(book, /复审优先级/, '复审指引在场')
    rmSync(root, { recursive: true, force: true })
  }
  // review.json 在场 → 优先于 superseded（既有行为不变）
  {
    const { root, changeDir } = makeChangeDir('# d', '# r')
    writeFileSync(join(changeDir, 'review.json'), mkRev('FAIL', ['在场件发现D']))
    writeFileSync(join(changeDir, 'review.json.superseded-20261010T000002'), mkRev('FAIL', ['隔离件发现C']))
    const book = renderReviewerTaskbook({ change: 'c-x', changeDir })
    assert.ok(book.includes('在场件发现D') && !book.includes('隔离件发现C'), 'review.json 优先于 superseded')
    rmSync(root, { recursive: true, force: true })
  }
  // 两者皆缺席 → 零注入（首评形态）
  {
    const { root, changeDir } = makeChangeDir('# d', '# r')
    const book = renderReviewerTaskbook({ change: 'c-x', changeDir })
    assert.ok(!book.includes('前轮评审 findings'), '无前轮产物 → 首评形态零注入')
    rmSync(root, { recursive: true, force: true })
  }
})

test('③ review.json 校验三态', () => {
  const root = mkdtempSync(join(tmpdir(), 'frv-'))
  const p = join(root, 'review.json')
  writeFileSync(p, JSON.stringify({ schemaVersion: 1, change: 'c', reviewer: 'subagent', verdict: 'PASS', findings: [], dimensionNotes: {}, reviewedAt: '2026' }))
  assert.equal(validateReviewJson(p).ok, true, '合法 PASS')
  const fail = { schemaVersion: 1, change: 'c', reviewer: 'subagent', verdict: 'FAIL', findings: [{ severity: 'P1', title: '承诺违反', evidence: 'x', location: 'a.py:1' }], dimensionNotes: {}, reviewedAt: '2026' }
  writeFileSync(p, JSON.stringify(fail))
  const v = validateReviewJson(p)
  assert.equal(v.ok, true, 'FAIL+P1 形状合法（拦截语义由调用方判）')
  assert.equal(v.review.findings.length, 1)
  writeFileSync(p, JSON.stringify({ schemaVersion: 2, verdict: 'MAYBE', findings: 'x', reviewer: '' }))
  const bad = validateReviewJson(p)
  assert.equal(bad.ok, false)
  assert.ok(bad.errors.length >= 4, `字段错误逐条列出: ${bad.errors}`)
  // reviewedAgainst（评审对象锚，2026-10-06-review-anchor-and-negation）：可选——缺省兼容旧
  // 产物；合法 hex 通过；非 hex（照抄了别的东西）报错
  writeFileSync(p, JSON.stringify({ schemaVersion: 1, change: 'c', reviewer: 'subagent', verdict: 'PASS', findings: [], dimensionNotes: {}, reviewedAt: '2026' }))
  assert.equal(validateReviewJson(p).ok, true, 'reviewedAgainst 缺省（旧产物）兼容通过')
  writeFileSync(p, JSON.stringify({ schemaVersion: 1, change: 'c', reviewer: 'subagent', verdict: 'PASS', reviewedAgainst: 'a'.repeat(40), findings: [], dimensionNotes: {}, reviewedAt: '2026' }))
  assert.equal(validateReviewJson(p).ok, true, 'reviewedAgainst 合法 40 位 hex 通过')
  writeFileSync(p, JSON.stringify({ schemaVersion: 1, change: 'c', reviewer: 'subagent', verdict: 'PASS', reviewedAgainst: 'HEAD~1', findings: [], dimensionNotes: {}, reviewedAt: '2026' }))
  const badRa = validateReviewJson(p)
  assert.equal(badRa.ok, false, 'reviewedAgainst 非 hex 报错')
  assert.ok(badRa.errors.some((e) => /reviewedAgainst/.test(e)), `错误清单点名 reviewedAgainst: ${badRa.errors}`)
  rmSync(root, { recursive: true, force: true })
})

// ── reviewAnchoredToHead（漂移隔离前的锚定保留判定，2026-10-06-review-anchor-and-negation
// 实测竞态：复审对着当前 HEAD 做的 PASS 落盘后被误隔离）──
test('⑦ 评审对象锚定：reviewedAgainst 命中 HEAD → 保留判定 true', () => {
  const root = mkdtempSync(join(tmpdir(), 'frv-anchor-'))
  const p = join(root, 'review.json')
  const headFull = '0f1e2d3c4b5a6978879665544332211f0e9d8c7b' // 40 hex
  const base = { schemaVersion: 1, change: 'c', reviewer: 'subagent', verdict: 'PASS', findings: [], dimensionNotes: {}, reviewedAt: '2026' }
  writeFileSync(p, JSON.stringify({ ...base, reviewedAgainst: headFull }))
  assert.equal(reviewAnchoredToHead(p, headFull), true, '全等命中')
  writeFileSync(p, JSON.stringify({ ...base, reviewedAgainst: headFull.slice(0, 12) }))
  assert.equal(reviewAnchoredToHead(p, headFull), true, '短 sha 前缀命中（reviewedAgainst 短于 head）')
  writeFileSync(p, JSON.stringify({ ...base, reviewedAgainst: headFull }))
  assert.equal(reviewAnchoredToHead(p, headFull.slice(0, 12)), true, 'head 短于 reviewedAgainst 反向命中')
  writeFileSync(p, JSON.stringify({ ...base, reviewedAgainst: '99d1c2b3a4f5e6d7c8b9a0f1e2d3c4b5a69788796' }))
  assert.equal(reviewAnchoredToHead(p, headFull), false, '异 sha 不命中（过期评审 → 隔离）')
  writeFileSync(p, JSON.stringify(base))
  assert.equal(reviewAnchoredToHead(p, headFull), false, 'reviewedAgainst 缺省（旧产物）按未锚定处理')
  writeFileSync(p, JSON.stringify({ ...base, reviewedAgainst: 'not-a-sha' }))
  assert.equal(reviewAnchoredToHead(p, headFull), false, '格式非法按未锚定处理（fail-safe）')
  writeFileSync(p, '{broken json')
  assert.equal(reviewAnchoredToHead(p, headFull), false, '坏 JSON 按未锚定处理（fail-safe）')
  assert.equal(reviewAnchoredToHead(join(root, 'nope.json'), headFull), false, '文件不存在 false')
  assert.equal(reviewAnchoredToHead(p, ''), false, 'head 缺省 false')
  rmSync(root, { recursive: true, force: true })
})

// ── 盲维不适用变体（2026-10-12-review-na-variant）：整体不适用声明写成「四问全 n/a：」
// 「均不适用」「边界并发四问：不适用：」等前缀而非「不适用」开头，被 /^不适用/ 机械判成
// 实质作答升级评审（两仓实测 12/228 误伤，如平台仓 2026-09-27-hover-polish 纯 CSS 变更）。
// 窄口径放宽：只认整声明开头变体；逐问编号形态不做否定聚合（该形态常含逐维实质推理，
// 升级是设计内行为）。──
test('⑧ 盲维不适用变体：整声明开头不误升级（v1 槽3 与 v2 节同口径）', () => {
  let quietName = 'na-off-bucket'
  for (let i = 0; sampleBucket(quietName); i++) quietName = `na-off-${i}`
  assert.equal(sampleBucket(quietName), false)

  const variants = [
    ['四问全 n/a：', '四问全 n/a：纯 CSS 类，无状态/写路径/作用域引入。'],
    ['边界并发四问：不适用：', '边界并发四问：不适用：纯文案/默认值改动，无状态无 IO 新面。'],
    ['均不适用', '均不适用：纯同步字符串变换，无状态无 IO 面。'],
    ['n/a：', 'n/a：静态配置数据修正，无事件流语义。'],
    ['N/A（大写）', 'N/A'],
    ['全部不适用', '全部不适用：纯展示布局，数据序不变。'],
  ]
  for (const [label, answer] of variants) {
    // v2 纯 markdown 节分支
    let c = makeChangeDir(DESIGN_V2_BND.replace('__ANSWER__', answer), '# 需求\n普通需求文本\n')
    let t = classifyReviewNeed({ changeDir: c.changeDir, patchText: '+++ a\n+let x = 1', change: quietName })
    assert.equal(t.required, false, `v2 ${label}：应豁免（reasons=${t.reasons}）`)
    assert.ok(t.exemptEvidence.some((e) => /自述不适用/.test(e)), `v2 ${label}：豁免证据含自述不适用: ${t.exemptEvidence}`)
    assert.ok(!t.reasons.some((r) => /盲维四问有实质作答/.test(r)), `v2 ${label}：不得判实质作答`)
    rmSync(c.root, { recursive: true, force: true })
    // v1 槽3 分支同口径
    c = makeChangeDir(DESIGN_SLOTS.replace('__ANSWER__', answer), '# 需求\n普通需求文本\n')
    t = classifyReviewNeed({ changeDir: c.changeDir, patchText: '+++ a\n+let x = 1', change: quietName })
    assert.equal(t.required, false, `v1 ${label}：应豁免（reasons=${t.reasons}）`)
    assert.ok(t.exemptEvidence.some((e) => /自述不适用/.test(e)), `v1 ${label}：豁免证据含自述不适用: ${t.exemptEvidence}`)
    rmSync(c.root, { recursive: true, force: true })
  }
})

test('⑨ 盲维不适用变体：逐问混合形态仍升级（窄口径不聚合）', () => {
  let quietName = 'na-mix-off-bucket'
  for (let i = 0; sampleBucket(quietName); i++) quietName = `na-mix-off-${i}`
  assert.equal(sampleBucket(quietName), false)

  for (const [label, answer] of [
    ['混合：末问实质', '1. 乱序：n/a。2. 并发写：n/a。3. 切换：n/a。4. 作用域：存在跨实例并发写窗口，需要快照读。'],
    ['逐问全否定（设计内升级）', '1. 乱序：n/a 纯展示。2. 并发：n/a 无新增写路径。3. 切换：n/a 无状态。4. 作用域：n/a 仅本组件。'],
  ]) {
    const c = makeChangeDir(DESIGN_V2_BND.replace('__ANSWER__', answer), '# 需求\n普通需求文本\n')
    const t = classifyReviewNeed({ changeDir: c.changeDir, patchText: '+++ a\n+let x = 1', change: quietName })
    assert.ok(t.reasons.some((r) => /盲维四问有实质作答/.test(r)), `${label}：逐问形态不豁免（reasons=${t.reasons}）`)
    rmSync(c.root, { recursive: true, force: true })
  }
})

test('⑩ 盲维不适用变体：既有口径回归（不适用仍豁免、实质仍升级）', () => {
  let quietName = 'na-reg-off-bucket'
  for (let i = 0; sampleBucket(quietName); i++) quietName = `na-reg-off-${i}`
  assert.equal(sampleBucket(quietName), false)

  let c = makeChangeDir(DESIGN_V2_BND.replace('__ANSWER__', '不适用：无风险面。'), '# 需求\n普通需求文本\n')
  let t = classifyReviewNeed({ changeDir: c.changeDir, patchText: '+++ a\n+let x = 1', change: quietName })
  assert.equal(t.required, false, '「不适用：」仍豁免')
  assert.ok(t.exemptEvidence.some((e) => /自述不适用/.test(e)), `豁免证据不变: ${t.exemptEvidence}`)
  rmSync(c.root, { recursive: true, force: true })

  c = makeChangeDir(DESIGN_V2_BND.replace('__ANSWER__', 'RPC 结果晚到不影响：收口按候选快照读加非终态守卫。'), '# 需求\n普通需求文本\n')
  t = classifyReviewNeed({ changeDir: c.changeDir, patchText: '+++ a\n+let x = 1', change: quietName })
  assert.ok(t.reasons.some((r) => /盲维四问有实质作答/.test(r)), `实质作答仍升级: ${t.reasons}`)
  rmSync(c.root, { recursive: true, force: true })
})

// ── 2026-10-24-flow-done-review-findings-status-blind：isOpenFinding 词表 + status 字段容忍 ──
test('isOpenFinding 词表：已解决/接受态 false，缺省与未知值 fail-closed true', () => {
  assert.equal(isOpenFinding({ severity: 'P1' }), true, '无 status=开放（首评缺省形态）')
  assert.equal(isOpenFinding({ severity: 'P1', status: '' }), true, '空 status=开放')
  for (const st of ['resolved', 'resolved-as-accepted', 'accepted', 'false-positive']) {
    assert.equal(isOpenFinding({ severity: 'P1', status: st }), false, `${st}=已解决`)
  }
  assert.equal(isOpenFinding({ severity: 'P1', status: 'RESOLVED' }), false, '大小写不敏感')
  assert.equal(isOpenFinding({ severity: 'P1', status: 'in-progress' }), true, '未知值 fail-closed 仍开放')
  assert.equal(isOpenFinding(null), true, 'null 防御=开放')
})

test('validateReviewJson：findings[].status 额外字段不拒收（PASS + resolved P1 合法）', () => {
  const { root, changeDir } = makeChangeDir(DESIGN_SLOTS.replace('__ANSWER__', '不适用：无'), '# 需求\n普通\n')
  try {
    const rp = join(changeDir, 'review.json')
    writeFileSync(rp, JSON.stringify({
      schemaVersion: 1, change: 'c-x', reviewer: 'subagent', verdict: 'PASS',
      reviewedAgainst: 'a'.repeat(40),
      findings: [
        { severity: 'P1', status: 'resolved', title: '已修复', evidence: 'e', location: 'l' },
        { severity: 'P2', status: 'false-positive', title: '误报', evidence: 'e' },
      ],
      dimensionNotes: { 乱序: 'ok', 并发: 'ok', 切换: 'ok', 作用域: 'ok' },
      reviewedAt: '2026-10-24T00:00:00.000Z',
    }))
    const v = validateReviewJson(rp)
    assert.equal(v.ok, true, `status 字段应被容忍: ${v.errors}`)
    assert.equal(v.review.findings.length, 2)
    assert.equal(isOpenFinding(v.review.findings[0]), false, 'resolved P1 非开放')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// ── 评审任务书假测试判据（2026-10-29-open-metrics-gate task-04 / FR-02）──
test('任务书检查单含空实现判据与根因判据', () => {
  const book = renderReviewerTaskbook({ change: 'c-criteria', changeDir: '/x/c-criteria' })
  assert.equal(typeof book, 'string')
  assert.ok(book.includes('空实现判据'), '检查单含空实现判据关键句')
  assert.ok(book.includes('空操作') && book.includes('仍可能全绿'), '空实现判据给出可操作检验法')
  assert.ok(book.includes('根因判据') && book.includes('guard'), '检查单含根因判据（guard 掩盖≠修复）')
  assert.ok(/6\./.test(book), '判据为编号检查项（可逐条作答）')
})

// ── 开放发现（2026-11-30-review-open-finding / FR-02）──
test('任务书检查单含开放发现项', () => {
  const book = renderReviewerTaskbook({ change: 'c-open', changeDir: '/x/c-open' })
  assert.ok(book.includes('7. 开放发现'), '检查单含编号第 7 条开放发现（清单外独立判断）')
  assert.ok(book.includes('显著更简单的实现路径') && book.includes('重复造轮子'), '开放发现含更简单路径问（重复造轮子/过度设计）')
  assert.ok(book.includes('可复用的实现被绕过'), '开放发现含既有实现被绕过问（点名锚点）')
  assert.ok(book.includes('「无」式敷衍'), '开放发现禁止「无」式敷衍（须给依据）')
  assert.ok(book.includes('基于已读材料回答三问'), '开放发现基于已读材料作答（不增请求预算）')
})
