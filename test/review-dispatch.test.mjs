// review-dispatch 核心单测（task-03 / FR-01~04 / D-001~003@1）——全 mock 零网络。
// 覆盖：任务书四要素 / 在途记录幂等与 O_EXCL / detectStall 三态（queued 不计时）/
// artifacts 双通道提取 / persistStageReview（schema 校验 + reviewer 落款 + docHash 机械重算）/
// create-status-kill 三链 / 中断分支。端到端全链路（task-07）同文件追加。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import {
  buildReviewerTaskBook, readDispatchRecord, createDispatchRecord, clearDispatchRecord,
  detectStall, extractReviewFromArtifacts, persistStageReview, renderFallbackGuidance,
  runReviewDispatch, readReviewDispatchConfig,
} from '../src/review-dispatch.js'
import { validateStageReview } from '../src/stage-review.js'

function makeSpecBase() {
  const d = mkdtempSync(join(tmpdir(), 'rvd-'))
  mkdirSync(join(d, '.runtime'), { recursive: true })
  mkdirSync(join(d, 'changes', 'c1'), { recursive: true })
  writeFileSync(join(d, 'changes', 'c1', 'design.md'), '# d\n\n## 文件变更清单\n\n| 操作 | 文件路径 |\n| --- | --- |\n| 新增 | src/a.js |\n| 新增 | src/b.js |\n| 新增 | src/c.js |\n| 新增 | src/d.js |\n')
  writeFileSync(join(d, 'changes', 'c1', 'plan.md'), '---\nplan_level: full\n---\n# p\n')
  return d
}

const REVIEW_OBJ = {
  schemaVersion: 1, reviewType: 'design', specVerdict: 'pass', qualityVerdict: 'pass',
  reviewedFiles: ['changes/c1/design.md'], docHash: 'PLACEHOLDER',
  checklist: [{ item: '定义层', result: 'pass', note: '可测试定义齐' }],
  reviewerNotes: '平台 worker 审查通过',
}

function makeMockClient({ finalStatus = 'completed', review = REVIEW_OBJ } = {}) {
  const calls = { createMission: [], dispatchWorker: [], listWorkers: 0, getWorkerResult: 0 }
  return {
    calls,
    probeDaemon: async () => true,
    listToolsWithMeta: async () => ({ tools: [{ name: 'dispatch_worker', inputSchema: { properties: { worktree_path: {}, worker_prompt: {} } } }] }),
    getDaemonStatus: async () => ({ online: true }),
    createMission: async (args) => { calls.createMission.push(args); return { missionId: 'm-1' } },
    dispatchWorker: async (args) => { calls.dispatchWorker.push(args); return { workerId: 'w-1', status: 'queued' } },
    listWorkers: async () => { calls.listWorkers++; return [{ id: 'w-1', status: finalStatus }] },
    getWorkerResult: async () => { calls.getWorkerResult++; return { workerId: 'w-1', status: finalStatus, artifacts: [{ kind: 'review_json', content: JSON.stringify(review) }] } },
  }
}
const OK_PROBE = async () => ({ available: true, daemonOnline: true })

test('任务书四要素：清单/契约/产出方式/铁律', () => {
  const sb = makeSpecBase()
  try {
    const book = buildReviewerTaskBook({ stage: 'plan', changeDir: join(sb, 'changes', 'c1'), reviewRunId: 'review-t1' })
    assert.ok(book.workerPrompt.includes('task 编号与 Wave checkbox 格式正确'), '① 单源清单条目字面在任务书')
    assert.ok(book.workerPrompt.includes('review.json 产物契约'), '② 契约段在任务书')
    assert.ok(book.workerPrompt.includes('禁止修改任何文件、禁止 git commit、禁止写盘'), '④ 铁律段在任务书')
    assert.ok(book.workerPrompt.includes('artifacts'), '③ 产出方式（经 artifacts 返回）在任务书')
    assert.ok(book.objective.includes('plan'), 'objective 摘要含 stage')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('在途记录：O_EXCL 幂等拒双开；清记录即删文件', () => {
  const sb = makeSpecBase()
  try {
    const r1 = createDispatchRecord(sb, 'c1', { change: 'c1', stage: 'plan', missionId: 'm-1', workerId: null, state: 'dispatching', createdAt: 't', lastState: 'dispatching', lastStateAt: 1 })
    assert.equal(r1.created, true, '首建成功')
    const r2 = createDispatchRecord(sb, 'c1', { change: 'c1', missionId: 'm-2' })
    assert.equal(r2.created, false, '重复创建被拒（O_EXCL）')
    assert.equal(r2.existing.missionId, 'm-1', '带出既有记录供指引')
    assert.ok(readDispatchRecord(sb, 'c1').missionId === 'm-1')
    clearDispatchRecord(sb, 'c1')
    assert.equal(readDispatchRecord(sb, 'c1'), null, '清记录后无在途')
    assert.equal(clearDispatchRecord(sb, 'c1'), false, '再清 no-op')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('detectStall 三态：queued 不计时 / 超窗 stalled / 未超窗通过', () => {
  const base = { lastState: 'queued', lastStateAt: 1 }
  assert.deepEqual(detectStall(base, 9_999_999, 60_000), { stalled: false, queuedWait: true, hint: '' }, 'queued 不计时')
  assert.equal(detectStall({ lastState: 'running', lastStateAt: 0 }, 120_000, 60_000).stalled, true, 'running 超窗 → stalled')
  const r = detectStall({ lastState: 'running', lastStateAt: 100_000 }, 120_000, 60_000)
  assert.equal(r.stalled, false, '未超窗通过')
  assert.ok(detectStall({ lastState: 'running', lastStateAt: 0 }, 120_000, 60_000).hint.includes('--kill'), '停滞 hint 含三选项')
})

test('artifacts 双通道提取：kind 命中 / 文本兜底 / 全失败 null', () => {
  const obj = { schemaVersion: 1, specVerdict: 'pass' }
  assert.deepEqual(extractReviewFromArtifacts([{ kind: 'review_json', content: JSON.stringify(obj) }]), obj, 'kind 命中通道')
  assert.deepEqual(extractReviewFromArtifacts([{ kind: 'summary', text: `前置噪声 {\"schemaVersion\":1,\"specVerdict\":\"pass\"} 后置` }]), obj, '文本兜底提取首个平衡对象')
  assert.equal(extractReviewFromArtifacts([{ kind: 'other', text: 'no json here' }]), null, '无 JSON → null')
  assert.equal(extractReviewFromArtifacts(null), null, '非数组 → null')
  // 字符串内假 } 不截断
  const tricky = { note: 'a } b', specVerdict: 'pass' }
  assert.deepEqual(extractReviewFromArtifacts([{ kind: 'review', content: JSON.stringify(tricky) }]), tricky, '字符串字面量内 } 不误判')
})

// ── 坑 2026-11-09-review-dispatch-summary-json-extractor：summary.content_ref 代码块 JSON ──
// read_only worker 不能写文件——LLM 自然产出形态是 ```json 围栏包裹；原实现裸平衡扫描
// 且首段解析失败即放弃，实证三通道全空 → 误降级自审（verdict 反转漏 3 个 P1）。
test('通道④：summary.content_ref 围栏代码块 JSON / 噪声后续扫 / 形态标记优先', () => {
  const review = { schemaVersion: 1, reviewType: 'design', specVerdict: 'fail' }
  // 坑实证形态：summary 的 content_ref 承载 ```json 围栏包裹的完整评审 JSON
  const summaryRef = `评审完成，要点如下：\n\n\`\`\`json\n${JSON.stringify(review, null, 2)}\n\`\`\`\n\n请按结论处置。`
  assert.deepEqual(extractReviewFromArtifacts([{ kind: 'summary', content_ref: summaryRef }]), review, 'summary.content_ref 围栏 JSON 命中（坑实证形态）')
  // 前导噪声段（不可解析的 {...} 占位）不再一票否决——后续真 JSON 续扫命中
  const noisy = `先看示例占位 {placeholder} 不是 JSON，以下是真结论：\n\`\`\`json\n${JSON.stringify(review)}\n\`\`\``
  assert.deepEqual(extractReviewFromArtifacts([{ kind: 'summary', text: noisy }]), review, '前导噪声平衡段失败后继续扫描（旧实现此处返回 null）')
  // 形态标记优先：围栏里的 review 形态对象胜过更早出现的无标记示例对象
  const decoy = { example: true, a: 1 }
  const both = `示例 \`\`\`json\n${JSON.stringify(decoy)}\n\`\`\` 之后才是评审 \`\`\`json\n${JSON.stringify(review)}\n\`\`\``
  assert.deepEqual(extractReviewFromArtifacts([{ kind: 'summary', text: both }]), review, 'review 形态标记优先于首个无标记对象')
  // 裸 ``` 围栏（无 json 语言标注）同样识别
  const bareFence = `结论：\n\`\`\`\n${JSON.stringify(review)}\n\`\`\``
  assert.deepEqual(extractReviewFromArtifacts([{ kind: 'other', text: bareFence }]), review, '裸 ``` 围栏同样命中')
  // answer 正文围栏形态（通道③同享通道④逻辑）
  assert.deepEqual(extractReviewFromArtifacts([], summaryRef), review, 'answer 正文围栏 JSON 命中')
  // 全噪声（占位段不可解析且无其他候选）→ 仍 null（不虚造）
  assert.equal(extractReviewFromArtifacts([{ kind: 'summary', text: '占位 {not-json} 完' }]), null, '无可解析候选 → null')
})

test('persistStageReview：schema 校验 + reviewer 落款 + docHash 机械重算 + 产物过 validateStageReview', () => {
  const sb = makeSpecBase()
  try {
    const r = persistStageReview({
      runtimeRoot: join(sb, '.runtime'), stage: 'brainstorm', changeName: 'c1',
      reviewRunId: 'review-p1', reviewObj: { ...REVIEW_OBJ }, missionId: 'm-9',
      mainDocPath: join(sb, 'changes', 'c1', 'design.md'),
    })
    assert.equal(r.ok, true, '落盘成功')
    const onDisk = JSON.parse(readFileSync(r.reviewPath, 'utf8'))
    assert.deepEqual(onDisk.reviewer, { channel: 'platform', missionId: 'm-9', model: null }, 'reviewer 落款')
    assert.notEqual(onDisk.docHash, 'PLACEHOLDER', 'docHash 已按主文档机械重算')
    const v = validateStageReview({ stage: 'brainstorm', reviewType: 'design', runtimeRoot: join(sb, '.runtime'), reviewRunId: 'review-p1', searchDirs: [sb], verifyDocHash: true })
    assert.equal(v.ok, true, `落盘产物过 gate 同款校验（errors: ${JSON.stringify(v.errors)}）`)
    // 坏 review（缺 verdict）不落盘
    const bad = persistStageReview({
      runtimeRoot: join(sb, '.runtime'), stage: 'plan', changeName: 'c1',
      reviewRunId: 'review-p2', reviewObj: { schemaVersion: 1, reviewType: 'plan' }, missionId: 'm',
      mainDocPath: join(sb, 'changes', 'c1', 'design.md'),
    })
    assert.equal(bad.ok, false, 'schema 不过 → 拒落盘')
    assert.ok(Array.isArray(bad.errors) && bad.errors.length > 0)
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('create 链：probe 前置/external 参数/read_only+workerPrompt 派发/在途记录/异步返回', async () => {
  const sb = makeSpecBase()
  try {
    const cli = makeMockClient()
    const r = await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'brainstorm', client: cli, probe: OK_PROBE })
    assert.equal(r.ok, true, 'create 成功')
    assert.equal(r.missionId, 'm-1')
    assert.ok(r.nextStep.includes('--status'), '返回值带 --status 指引（异步不阻塞）')
    assert.equal(cli.calls.createMission[0].orchestrationMode, 'external', 'orchestration_mode=external（关 orchestrator）')
    assert.equal(cli.calls.createMission[0].budgetUsd, 1.0, '预算上限默认')
    assert.equal(cli.calls.dispatchWorker[0].readOnly, true, 'read_only 派发')
    assert.ok(cli.calls.dispatchWorker[0].workerPrompt.includes('review.json 产物契约'), 'workerPrompt 含契约')
    const rec = readDispatchRecord(sb, 'c1')
    assert.equal(rec.state, 'in-flight', '在途记录 in-flight')
    assert.equal(rec.workerId, 'w-1')
    // 幂等：in-flight 重复 create 拒
    const r2 = await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'brainstorm', client: cli, probe: OK_PROBE })
    assert.equal(r2.ok, false)
    assert.ok(r2.reason.includes('已有在途'))
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('create 链：probe 不可用 → 非零语义 + 降级指引（channel_priority 去 platform）', async () => {
  const sb = makeSpecBase()
  try {
    const r = await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: makeMockClient(), probe: async () => ({ available: false, reason: 'daemon-offline' }) })
    assert.equal(r.ok, false)
    assert.ok(r.reason.includes('daemon-offline'), 'reason 透传')
    assert.ok(r.guidance.includes('agent-tool') && !r.guidance.includes('platform ——'), '指引为剩余通道（无 platform 项）')
    assert.ok(r.guidance.includes('self'), '兜底 self 在指引内')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('create 链中断分支：dispatch_worker 抛错/无 workerId → abandoned + 处置文案', async () => {
  const sb = makeSpecBase()
  try {
    const cli = makeMockClient()
    cli.dispatchWorker = async () => { throw new Error('daemon rpc down') }
    const r = await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli, probe: OK_PROBE })
    assert.equal(r.ok, false)
    assert.ok(r.reason.includes('dispatch_worker 异常'), '异常转结果不抛')
    assert.ok(r.guidance.includes('abandoned') || r.reason.includes('abandoned') || r.guidance.includes('重派'), '处置文案')
    // 无 workerId 形态
    clearDispatchRecord(sb, 'c1')
    const cli2 = makeMockClient()
    cli2.dispatchWorker = async () => ({ workerId: null, status: 'failed' })
    const r2 = await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli2, probe: OK_PROBE })
    assert.equal(r2.ok, false)
    assert.ok(r2.reason.includes('workerId'), '无 workerId 报错')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('status 链：completed → 回收落盘 + 清记录 + verdict；failed → 清记录 + 降级指引', async () => {
  const sb = makeSpecBase()
  try {
    const cli = makeMockClient({ finalStatus: 'completed' })
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'brainstorm', client: cli, probe: OK_PROBE })
    const st = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli, stallMs: 60_000_000 })
    assert.equal(st.ok, true, 'status completed 回收成功')
    assert.equal(st.state, 'completed')
    assert.ok(st.reviewPath && st.reviewPath.includes('stage-reviews'), 'review.json 落既有路径')
    assert.equal(st.verdict, 'pass/pass')
    assert.equal(readDispatchRecord(sb, 'c1'), null, '终态清记录（设计口径）')
    // failed 形态
    const cli2 = makeMockClient({ finalStatus: 'failed' })
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli2, probe: OK_PROBE })
    const st2 = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli2 })
    assert.equal(st2.ok, false)
    assert.equal(st2.state, 'failed')
    assert.ok(st2.guidance.includes('self'), '失败降级指引')
    assert.equal(readDispatchRecord(sb, 'c1'), null, '失败终态清记录')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('kill 链：清本地记录 + 平台处置指引（不自动 kill）', async () => {
  const sb = makeSpecBase()
  try {
    const cli = makeMockClient()
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli, probe: OK_PROBE })
    const k = await runReviewDispatch({ mode: 'kill', cwd: sb, specBase: sb, changeName: 'c1' })
    assert.equal(k.ok, true)
    assert.ok(k.platformHint.includes('平台 UI'), '平台侧处置指引（人处置，不自动 kill）')
    assert.equal(readDispatchRecord(sb, 'c1'), null)
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('readReviewDispatchConfig：缺省/合法/坏 YAML 三态（task-06 契约预验）', () => {
  const d1 = mkdtempSync(join(tmpdir(), 'rvd-cfg-'))
  try {
    assert.deepEqual(readReviewDispatchConfig(d1), { budget_usd: 1.0, stall_ms: 900_000, timeout_ms: 0 }, '无配置 → 缺省')
    mkdirSync(join(d1, '.sillyspec'), { recursive: true })
    writeFileSync(join(d1, '.sillyspec', 'local.yaml'), 'review_dispatch:\n  budget_usd: 0.5\n  stall_ms: 300000\n  timeout_ms: 0\n')
    assert.deepEqual(readReviewDispatchConfig(d1), { budget_usd: 0.5, stall_ms: 300_000, timeout_ms: 0 }, '合法配置生效')
    writeFileSync(join(d1, '.sillyspec', 'local.yaml'), ':\n  broken: [\n')
    assert.deepEqual(readReviewDispatchConfig(d1), { budget_usd: 1.0, stall_ms: 900_000, timeout_ms: 0 }, '坏 YAML → 缺省不抛')
  } finally { rmSync(d1, { recursive: true, force: true }) }
})

// ── task-07：端到端全链路补充形态（生命周期契约表逐条对齐；全 mock 零网络）──

test('e2e：状态迁移序列 queued→running→completed + 停滞注入（lastStateAt 回拨）', async () => {
  const sb = makeSpecBase()
  try {
    // 演进型 mock：listWorkers 每次调用推进一态
    const seq = ['running', 'running', 'completed']
    let i = 0
    const cli = makeMockClient()
    cli.listWorkers = async () => { const st = seq[Math.min(i++, seq.length - 1)]; return [{ id: 'w-1', status: st }] }
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'brainstorm', client: cli, probe: OK_PROBE })
    const s1 = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli, stallMs: 60_000_000 })
    assert.equal(s1.state, 'running', '第一次轮询：queued→running（迁移更新记录）')
    const rec = readDispatchRecord(sb, 'c1')
    assert.equal(rec.lastState, 'running', '状态迁移已写入在途记录')
    // 停滞注入：回拨 lastStateAt 超窗 → stalled 提示三选项
    const { writeFileSync: wf } = await import('node:fs')
    wf(join(sb, '.runtime', 'state', 'review-dispatch-c1.json'), JSON.stringify({ ...rec, lastStateAt: Date.now() - 16 * 60_000 }))
    const s2 = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli, stallMs: 15 * 60_000 })
    assert.equal(s2.stalled, true, 'running 超 15 分钟无迁移 → stalled')
    assert.ok(s2.stallHint.includes('--kill') && s2.stallHint.includes('继续等'), '停滞提示三选项（继续等/kill/降级）')
    const s3 = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli, stallMs: 60_000_000 })
    assert.equal(s3.state, 'completed', '第三次轮询：completed → 回收')
    assert.ok(s3.reviewPath, 'review.json 落盘')
    assert.equal(readDispatchRecord(sb, 'c1'), null, '终态清记录')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('e2e：dispatching 中断恢复——status 对中断记录给处置指引', async () => {
  const sb = makeSpecBase()
  try {
    createDispatchRecord(sb, 'c1', {
      change: 'c1', stage: 'plan', missionId: 'm-x', workerId: null, state: 'dispatching',
      createdAt: new Date().toISOString(), lastState: 'dispatching', lastStateAt: Date.now(), reviewRunId: 'review-r9',
    })
    const cli = makeMockClient()
    cli.listWorkers = async () => []  // 无 workerId 可查（dispatch 中断形态）
    const st = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli, stallMs: 60_000_000 })
    assert.equal(st.ok, true, '不抛不阻断')
    assert.equal(st.state, 'unknown', '无 worker 状态 unknown')
    // 中断处置出口：--kill 清记录后可重派
    await runReviewDispatch({ mode: 'kill', cwd: sb, specBase: sb, changeName: 'c1' })
    assert.equal(readDispatchRecord(sb, 'c1'), null)
    const r2 = await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli, probe: OK_PROBE })
    assert.equal(r2.ok, true, 'kill 后重派成功（abandoned 不阻塞新派发）')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

// ── 2026-10-21-review-dispatch-answer-salvage：answer 正文回收链（dsh 会话实证形态）──
// 根因：worker 把完整 review JSON 放回答正文（平台 UI 可见），传输层丢 answer、提取层只扫
// artifacts → --status 误判 completed-no-artifact，旧文案「--kill 降级」混写误导 agent 降级 self 自审。

test('extractReviewFromArtifacts 第三通道：answer 文本扫首个平衡 JSON（裸 JSON/```json 块/缺省参数向后兼容）', () => {
  const obj = { schemaVersion: 1, specVerdict: 'pass' }
  assert.deepEqual(extractReviewFromArtifacts([], JSON.stringify(obj)), obj, '裸 JSON 正文命中通道③')
  assert.deepEqual(extractReviewFromArtifacts([], `前文说明\n\`\`\`json\n${JSON.stringify(obj)}\n\`\`\`\n后记`), obj, '```json 块形态（dsh 实证）')
  assert.deepEqual(extractReviewFromArtifacts(null, JSON.stringify(obj)), obj, 'artifacts 非数组不再短路（answer 可回收）')
  assert.deepEqual(extractReviewFromArtifacts([{ kind: 'review_json', content: JSON.stringify(obj) }], `噪声 ${JSON.stringify({ wrong: 1 })}`), obj, 'artifacts 通道①优先于 answer 通道③')
  assert.deepEqual(extractReviewFromArtifacts([{ kind: 'other', text: '噪声文本' }], JSON.stringify(obj)), obj, '通道②失败后通道③接管')
  assert.equal(extractReviewFromArtifacts([{ kind: 'other', text: 'no json' }], '正文也无 JSON'), null, '三通道全失败 → null')
  assert.equal(extractReviewFromArtifacts([{ kind: 'other', text: 'no json' }]), null, '缺省第二参：与改前行为逐字一致')
  const tricky = { note: 'a } b', specVerdict: 'pass' }
  assert.deepEqual(extractReviewFromArtifacts([], '说明 ' + JSON.stringify(tricky) + ' 收尾'), tricky, '字符串字面量内 } 不误判')
})

test('任务书产出段含 ```json 块兜底指引（既有 artifacts 指引不丢）', () => {
  const sb = makeSpecBase()
  try {
    const book = buildReviewerTaskBook({ stage: 'plan', changeDir: join(sb, 'changes', 'c1'), reviewRunId: 'review-t2' })
    assert.ok(book.workerPrompt.includes('首个 ```json 代码块'), '回答正文 json 块兜底指引在场（FR-05）')
    assert.ok(book.workerPrompt.includes('artifacts 里的 content 字段放纯 JSON 文本'), '既有 artifacts 通道指引不丢')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('status 链 e2e：artifacts 空 + answer 正文带 JSON → 第三通道回收落盘 review.json（channel=platform）', async () => {
  const sb = makeSpecBase()
  try {
    const cli = makeMockClient()
    cli.getWorkerResult = async () => ({ workerId: 'w-1', status: 'completed', artifacts: [], answer: `独立审查完成，结论如下：\n\`\`\`json\n${JSON.stringify(REVIEW_OBJ)}\n\`\`\`\n以上逐条结论附源码锚点。` })
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli, probe: OK_PROBE })
    const st = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli, stallMs: 60_000_000 })
    assert.equal(st.ok, true, '第三通道回收成功（改前此处误判 completed-no-artifact）')
    assert.equal(st.state, 'completed')
    assert.equal(st.verdict, 'pass/pass')
    assert.ok(st.reviewPath.includes(join('stage-reviews', 'plan-review-')), 'review.json 落既有 run 目录')
    const persisted = JSON.parse(readFileSync(st.reviewPath, 'utf8'))
    assert.equal(persisted.reviewer.channel, 'platform', 'channel=platform 落款不变')
    assert.equal(readDispatchRecord(sb, 'c1'), null, '回收成功清记录')
    // FR-04 正常回收路径亦留原文：worker-answer.md 与 review.json 同 run 目录在场
    const raw = readFileSync(join(dirname(st.reviewPath), 'worker-answer.md'), 'utf8')
    assert.ok(raw.includes('```json') && raw.includes('"specVerdict"'), '终态原文在场且含 JSON 正文')
    assert.ok(st.nextStep && st.nextStep.includes('worker-answer.md'), '回收返回值提示原文留存路径')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('completed-no-artifact 文案：含 --salvage/--from 两步指引、不含 --kill、含降级兜底', async () => {
  const sb = makeSpecBase()
  // 本用例测「提取失败后的出口形态」，与宽限窗正交——关闭宽限窗保持既有断言面
  // （2026-11-30-review-dispatch-extract-grace 契约演进同步）。
  const prevGrace = process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS
  process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS = '0'
  try {
    const cli = makeMockClient()
    cli.getWorkerResult = async () => ({ workerId: 'w-1', status: 'completed', artifacts: [], answer: 'worker 只回了散文结论，没有可解析 JSON' })
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli, probe: OK_PROBE })
    const st = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli })
    assert.equal(st.ok, false)
    assert.equal(st.state, 'completed-no-artifact')
    assert.ok(st.reason.includes('三通道'), 'reason 点明三通道均失败')
    assert.ok(st.guidance.includes('--salvage') && st.guidance.includes('--from'), '①含 --salvage 与 --from')
    assert.ok(st.guidance.includes('self'), '②降级兜底（确无结果才降级）在场')
    assert.ok(!st.guidance.includes('--kill'), '无「--kill 降级」混写（dsh 复盘：误导 agent 跳过回收直接自审）')
    assert.ok(readDispatchRecord(sb, 'c1'), '失败不清在途记录（--salvage 可重试）')
  } finally {
    rmSync(sb, { recursive: true, force: true })
    if (prevGrace === undefined) delete process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS
    else process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS = prevGrace
  }
})

test('--salvage：worker-answer.md 落盘 run 目录 + salvagePath/--from 指引；确无结果形态走②', async () => {
  const sb = makeSpecBase()
  // 同上：出口形态用例，关闭宽限窗（2026-11-30-review-dispatch-extract-grace）。
  const prevGrace = process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS
  process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS = '0'
  try {
    const cli = makeMockClient()
    cli.getWorkerResult = async () => ({ workerId: 'w-1', status: 'completed', artifacts: [], answer: '散文结论原文（供人工核对）' })
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli, probe: OK_PROBE })
    const sv = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli, salvage: true })
    assert.equal(sv.ok, false, '仍提取不到 JSON（散文无 JSON）')
    assert.ok(sv.salvagePath && sv.salvagePath.includes('worker-answer.md'), '返回 salvagePath')
    assert.ok(sv.salvagePath.includes(join('stage-reviews', 'plan-review-')), '落 stage-reviews run 目录（与 review.json 同根）')
    assert.ok(existsSync(sv.salvagePath), 'worker-answer.md 已落盘')
    assert.ok(readFileSync(sv.salvagePath, 'utf8').includes('散文结论原文'), '原文内容即 answer 正文')
    assert.ok(sv.guidance.includes('register-stage-review') && sv.guidance.includes('--from'), '--from 回收指引')
    assert.ok(!sv.guidance.includes('--kill'), 'salvage 指引亦无 --kill')
    assert.ok(readDispatchRecord(sb, 'c1'), 'salvage 失败不清记录（幂等可重试）')
    // 确无结果形态：answer 与 artifacts 全空 → 无原文可落，指引走平台 UI 核对 + ②降级
    clearDispatchRecord(sb, 'c1')
    const cli2 = makeMockClient()
    cli2.getWorkerResult = async () => ({ workerId: 'w-1', status: 'completed', artifacts: [], answer: null })
    createDispatchRecord(sb, 'c1', { change: 'c1', stage: 'plan', missionId: 'm-1', workerId: 'w-1', state: 'in-flight', createdAt: 't', lastState: 'running', lastStateAt: Date.now(), reviewRunId: 'review-sv2' })
    const sv2 = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli2, salvage: true })
    assert.equal(sv2.ok, false)
    assert.equal(sv2.salvagePath, null, '无原文可落 → salvagePath null')
    assert.ok(sv2.guidance.includes('平台 UI'), '指引平台 UI 核对')
    assert.ok(sv2.guidance.includes('self'), '②降级兜底在场')
  } finally {
    rmSync(sb, { recursive: true, force: true })
    if (prevGrace === undefined) delete process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS
    else process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS = prevGrace
  }
})

test('bad-review 分支：schema 不过走修整回收指引，无 --kill 混写', async () => {
  const sb = makeSpecBase()
  try {
    const cli = makeMockClient()
    // 可提取但缺 verdict/checklist → persistStageReview schema 拒绝
    cli.getWorkerResult = async () => ({ workerId: 'w-1', status: 'completed', artifacts: [{ kind: 'review_json', content: JSON.stringify({ schemaVersion: 1, reviewType: 'design' }) }], answer: null })
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'brainstorm', client: cli, probe: OK_PROBE })
    const st = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli })
    assert.equal(st.ok, false)
    assert.equal(st.state, 'bad-review')
    assert.ok(st.guidance.includes('register-stage-review') && st.guidance.includes('--from'), '修整后 --from 回收指引')
    assert.ok(!st.guidance.includes('--kill'), '无 --kill 混写')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

// ── 2026-12-22-review-dispatch-retry-on-provider-error：provider_error 失败自动重派 1 次 ──

test('provider_error 失败 → 自动重派 1 次（新 mission/worker，retryCount=1，state retrying）；再次失败耗尽走降级', async () => {
  const sb = makeSpecBase()
  try {
    const cli = makeMockClient()
    let missionSeq = 0
    cli.createMission = async () => ({ missionId: `m-${++missionSeq}` })
    const dispatched = []
    cli.dispatchWorker = async (args) => { dispatched.push(args); return { workerId: `w-${dispatched.length}`, status: 'queued' } }
    // w-1（首派）与 w-2（重派）都因 provider_error 失败
    cli.listWorkers = async () => [
      { id: 'w-1', status: 'failed', error_type: 'provider_error', error_code: 'interactive_interrupted' },
      { id: 'w-2', status: 'failed', error_type: 'provider_error', error_code: 'interactive_interrupted' },
    ]
    const created = await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli, probe: OK_PROBE })
    assert.equal(created.workerId, 'w-1')
    assert.equal(dispatched.length, 1)
    const rec0 = readDispatchRecord(sb, 'c1')

    const st = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli, stallMs: 60_000_000 })
    assert.equal(st.ok, true, '自动重派返回 ok=true（继续轮询）')
    assert.equal(st.state, 'retrying')
    assert.ok(st.nextStep.includes('已自动重派'), 'nextStep 提示已自动重派')
    assert.equal(dispatched.length, 2, 'create 1 次 + 自动重派 1 次')
    const rec = readDispatchRecord(sb, 'c1')
    assert.equal(rec.retryCount, 1)
    assert.equal(rec.workerId, 'w-2')
    assert.equal(rec.retriedFrom, 'w-1')
    assert.equal(rec.state, 'in-flight')
    assert.notEqual(rec.missionId, rec0.missionId, '重派用新 mission（避免同 mission 多 run 污染统计）')
    assert.equal(rec.missionId, 'm-2')
    assert.ok(dispatched[1].objective.includes('plan'), '重派 objective 同 stage 任务书')
    assert.equal(dispatched[1].readOnly, true)

    // 重试耗尽：重派后的 w-2 再次 provider_error 失败 → 不再重派，清记录走既有降级指引
    const st2 = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli, stallMs: 60_000_000 })
    assert.equal(st2.ok, false)
    assert.equal(st2.state, 'failed')
    assert.ok(st2.guidance.includes('self'), '既有降级指引')
    assert.equal(dispatched.length, 2, 'retryCount>=1 不再重派')
    assert.equal(readDispatchRecord(sb, 'c1'), null, '失败终态清记录')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('非 provider_error 失败（error_type 缺失或其它）→ 不重派，既有一轮降级指引不变', async () => {
  const sb = makeSpecBase()
  try {
    // 缺 error_type（旧平台/无 detail）→ 不重派
    const cli = makeMockClient({ finalStatus: 'failed' })
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli, probe: OK_PROBE })
    const st = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli })
    assert.equal(st.ok, false)
    assert.equal(st.state, 'failed')
    assert.equal(cli.calls.dispatchWorker.length, 1, 'error_type 缺失不重派')
    assert.ok(st.guidance.includes('self'), '既有降级指引')
    assert.equal(readDispatchRecord(sb, 'c1'), null)
    // 其它 error_type（如 timeout）→ 也不重派
    const cli2 = makeMockClient({ finalStatus: 'failed' })
    cli2.listWorkers = async () => [{ id: 'w-1', status: 'failed', error_type: 'timeout' }]
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli2, probe: OK_PROBE })
    const st2 = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli2 })
    assert.equal(st2.state, 'failed')
    assert.equal(cli2.calls.dispatchWorker.length, 1, 'error_type=timeout 不重派')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('重派 dispatchWorker 抛错 → 不抛穿，回落 failed + 降级指引且记录已清', async () => {
  const sb = makeSpecBase()
  try {
    const cli = makeMockClient()
    cli.listWorkers = async () => [{ id: 'w-1', status: 'failed', error_type: 'provider_error' }]
    let n = 0
    cli.dispatchWorker = async () => {
      n += 1
      if (n === 1) return { workerId: 'w-1', status: 'queued' }
      throw new Error('dispatch boom')
    }
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli, probe: OK_PROBE })
    const st = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli })
    assert.equal(st.ok, false)
    assert.equal(st.state, 'failed')
    assert.ok(st.guidance.includes('self'), '既有降级指引')
    assert.equal(readDispatchRecord(sb, 'c1'), null, '不残留半重派记录')
  } finally { rmSync(sb, { recursive: true, force: true }) }
})

test('重派未返回 workerId → 不抛穿，回落 failed + 降级指引且记录已清', async () => {
  const sb = makeSpecBase()
  try {
    const cli = makeMockClient()
    cli.listWorkers = async () => [{ id: 'w-1', status: 'failed', error_type: 'provider_error' }]
    let n = 0
    cli.dispatchWorker = async () => {
      n += 1
      return n === 1 ? { workerId: 'w-1', status: 'queued' } : {}
    }
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: 'c1', stage: 'plan', client: cli, probe: OK_PROBE })
    const st = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: 'c1', client: cli })
    assert.equal(st.ok, false)
    assert.equal(st.state, 'failed')
    assert.ok(st.guidance.includes('self'))
    assert.equal(readDispatchRecord(sb, 'c1'), null)
  } finally { rmSync(sb, { recursive: true, force: true }) }
})
