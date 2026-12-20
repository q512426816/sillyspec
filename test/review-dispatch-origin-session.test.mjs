/**
 * review-dispatch-origin-session.test.mjs — 会话展示锚点接线（2026-11-13-review-dispatch-origin-session）
 *
 * 主仓跨仓契约（multi-agent-platform 2026-11-12-review-dispatch-session-display）：
 * 派发侧读 env SILLYHUB_SESSION_ID → create_mission 传 origin_session_id + origin_kind；
 * 回收成功后 best-effort 调 converge_mission 纯置位；影子链路同样传 origin
 * （2026-12-20-shadow-review-origin-anchor D-001 推翻 2026-11-13 FR-06，objective 另加
 * 「[影子审查] 」前缀）；execute 路径A 指令模板含 origin 指引但维持 D-004（不调 converge）。
 *
 * 覆盖：
 *   ① 厚道 create：env 非空 → createMission 收到 originSessionId/originKind='review'
 *   ② 厚道 create：env 缺失 → 不传两键（零回归）
 *   ③ 厚道 status 回收成功 → convergeMission 调用一次（参数 missionId）
 *   ④ 厚道 status 提取失败（completed-no-artifact）→ 不调 converge
 *   ⑤ 薄道 inline：传参 + 校验通过落盘后 converge
 *   ⑥ execute 路径A指令模板：env 非空含 origin 行 / env 空无该行
 *   ⑦ client：origin 成对透传 snake_case；单值不传；convergeMission 封装
 *   ⑧ 影子 create：env 非空 → originSessionId/originKind=review 透传 + objective「[影子审查] 」前缀
 *   ⑨ 影子 create：env 缺失 → 不传两键（零回归）
 *   ⑩ 注释同步：review-dispatch.js 不再含「影子链路刻意不调用」表述
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  runReviewDispatch,
  runThinReviewInline,
  dispatchShadowReview,
} from '../src/review-dispatch.js'
import { renderSillyHubInstruction } from '../src/dispatch/backends/sillyhub-mcp.js'
import { SillyHubMcpClient } from '../src/sillyhub-mcp/client.js'

const CHANGE = 'c1'

function makeSpecBase() {
  const d = mkdtempSync(join(tmpdir(), 'rvdo-'))
  mkdirSync(join(d, '.runtime'), { recursive: true })
  mkdirSync(join(d, 'changes', CHANGE), { recursive: true })
  writeFileSync(join(d, 'changes', CHANGE, 'design.md'), '# d\n\n## 文件变更清单\n\n| 操作 | 文件路径 |\n | --- | --- |\n| 新增 | src/a.js |\n| 新增 | src/b.js |\n| 新增 | src/c.js |\n| 新增 | src/d.js |\n')
  writeFileSync(join(d, 'changes', CHANGE, 'plan.md'), '---\nplan_level: full\n---\n# p\n')
  return d
}

const REVIEW_OBJ = {
  schemaVersion: 1, reviewType: 'design', specVerdict: 'pass', qualityVerdict: 'pass',
  reviewedFiles: [`changes/${CHANGE}/design.md`], docHash: 'PLACEHOLDER',
  checklist: [{ item: '定义层', result: 'pass', note: '可测试定义齐' }],
  reviewerNotes: '平台 worker 审查通过',
}

/** 厚道 mock client：记录 createMission/convergeMission 调用。 */
function mockThickClient({ finalStatus = 'completed', review = REVIEW_OBJ, reviewRaw } = {}) {
  const calls = { createMission: [], convergeMission: [] }
  return {
    calls,
    probeDaemon: async () => true,
    createMission: async (args) => { calls.createMission.push(args); return { missionId: 'm-1' } },
    dispatchWorker: async () => ({ workerId: 'w-1', status: 'queued' }),
    listWorkers: async () => [{ id: 'w-1', status: finalStatus }],
    getWorkerResult: async () => ({
      workerId: 'w-1', status: finalStatus,
      artifacts: [{ kind: 'review_json', content: reviewRaw ?? JSON.stringify(review) }],
    }),
    convergeMission: async (args) => { calls.convergeMission.push(args); return { ok: true } },
  }
}

/** 薄道 mock client（同 review-inline-dispatch 形态 + 调用记录）。 */
function mockThinClient(result) {
  const calls = { createMission: [], convergeMission: [] }
  return {
    calls,
    createMission: async (args) => { calls.createMission.push(args); return { missionId: 'mission-abc12345' } },
    dispatchWorker: async () => ({ workerId: 'worker-xyz98765' }),
    listWorkers: async () => [{ id: 'worker-xyz98765', status: 'completed' }],
    getWorkerResult: async () => result,
    convergeMission: async (args) => { calls.convergeMission.push(args); return { ok: true } },
  }
}
const OK_PROBE = async () => ({ available: true, daemonOnline: true })

const withEnv = (v, fn) => async () => {
  const prev = process.env.SILLYHUB_SESSION_ID
  try {
    if (v === undefined) delete process.env.SILLYHUB_SESSION_ID
    else process.env.SILLYHUB_SESSION_ID = v
    await fn()
  } finally {
    if (prev === undefined) delete process.env.SILLYHUB_SESSION_ID
    else process.env.SILLYHUB_SESSION_ID = prev
  }
}

test('① 厚道 create：env 非空 → originSessionId/originKind=review 透传', withEnv('sess-123', async () => {
  const sb = makeSpecBase()
  try {
    const client = mockThickClient()
    const r = await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: CHANGE, stage: 'brainstorm', client, probe: OK_PROBE })
    assert.equal(r.ok, true, `应派发成功（${JSON.stringify(r).slice(0, 200)}）`)
    assert.equal(client.calls.createMission.length, 1)
    const args = client.calls.createMission[0]
    assert.equal(args.originSessionId, 'sess-123', 'originSessionId 透传')
    assert.equal(args.originKind, 'review', '厚道评审 kind=review')
    assert.equal(args.orchestrationMode, 'external')
  } finally { rmSync(sb, { recursive: true, force: true, maxRetries: 3 }) }
}))

test('② 厚道 create：env 缺失 → 不传两键（零回归）', withEnv(undefined, async () => {
  const sb = makeSpecBase()
  try {
    const client = mockThickClient()
    const r = await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: CHANGE, stage: 'brainstorm', client, probe: OK_PROBE })
    assert.equal(r.ok, true)
    const args = client.calls.createMission[0]
    assert.equal(args.originSessionId, undefined, 'env 缺失不传 originSessionId')
    assert.equal(args.originKind, undefined, 'env 缺失不传 originKind')
  } finally { rmSync(sb, { recursive: true, force: true, maxRetries: 3 }) }
}))

test('③ 厚道 status 回收成功 → convergeMission 收口一次', withEnv('sess-123', async () => {
  const sb = makeSpecBase()
  try {
    const client = mockThickClient()
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: CHANGE, stage: 'brainstorm', client, probe: OK_PROBE })
    const r = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: CHANGE, client })
    assert.equal(r.ok, true, `回收应成功（${JSON.stringify(r).slice(0, 200)}）`)
    assert.equal(client.calls.convergeMission.length, 1, '回收成功后 converge 一次')
    assert.equal(client.calls.convergeMission[0].missionId, 'm-1')
  } finally { rmSync(sb, { recursive: true, force: true, maxRetries: 3 }) }
}))

test('④ 厚道 status 提取失败（completed-no-artifact）→ 不调 converge', withEnv('sess-123', async () => {
  const sb = makeSpecBase()
  // 出口形态用例：关闭宽限窗保持既有断言面（2026-11-30-review-dispatch-extract-grace）。
  const prevGrace = process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS
  process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS = '0'
  try {
    const client = mockThickClient({ reviewRaw: '前导噪声非 JSON' })
    await runReviewDispatch({ mode: 'create', cwd: sb, specBase: sb, changeName: CHANGE, stage: 'brainstorm', client, probe: OK_PROBE })
    const r = await runReviewDispatch({ mode: 'status', cwd: sb, specBase: sb, changeName: CHANGE, client })
    assert.equal(r.ok, false)
    assert.equal(r.state, 'completed-no-artifact')
    assert.equal(client.calls.convergeMission.length, 0, '提取失败不收口（mission 留在途供 salvage/人工）')
  } finally {
    rmSync(sb, { recursive: true, force: true, maxRetries: 3 })
    if (prevGrace === undefined) delete process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS
    else process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS = prevGrace
  }
}))

test('⑤ 薄道 inline：传参 + 校验通过落盘后 converge', withEnv('sess-456', async () => {
  const specBase = mkdtempSync(join(tmpdir(), 'rvdo-t-'))
  mkdirSync(specBase, { recursive: true })
  const changeDir = join(specBase, 'changes', CHANGE)
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'project:\n  type: generic\n')
  const goodReview = JSON.stringify({
    schemaVersion: 1, change: CHANGE, reviewer: 'subagent', verdict: 'PASS',
    reviewedAgainst: 'a'.repeat(40), findings: [],
    dimensionNotes: { 乱序: 'ok', 并发: 'ok', 切换: 'ok', 作用域: 'ok' },
    reviewedAt: '2026-11-13T00:00:00.000Z',
  })
  try {
    const client = mockThinClient({ answer: goodReview })
    const r = await runThinReviewInline({
      cwd: specBase, specBase, change: CHANGE, changeDir,
      taskbookText: '⚖️ 任务书正文（夹具）',
      waitMs: 3_000, pollIntervalMs: 10,
      client, probe: OK_PROBE,
    })
    assert.equal(r.ok, true, `薄道应成功（${JSON.stringify(r).slice(0, 300)}）`)
    const args = client.calls.createMission[0]
    assert.equal(args.originSessionId, 'sess-456')
    assert.equal(args.originKind, 'review')
    assert.equal(client.calls.convergeMission.length, 1, '落盘成功后 converge 一次')
    assert.equal(client.calls.convergeMission[0].missionId, 'mission-abc12345')
  } finally { rmSync(specBase, { recursive: true, force: true, maxRetries: 3 }) }
}))

test('⑥ execute 路径A指令模板：env 非空含 origin 行 / env 空无该行', async () => {
  const contract = { brief: 'b', worktreePath: 'C:/w', branch: 'sillyspec/x', runId: 'r1' }
  const prev = process.env.SILLYHUB_SESSION_ID
  try {
    process.env.SILLYHUB_SESSION_ID = 'sess-exec-9'
    const withAnchor = renderSillyHubInstruction(contract)
    assert.ok(withAnchor.includes('origin_session_id'), 'env 非空 → 指令含 origin_session_id 指引')
    assert.ok(withAnchor.includes('`sess-exec-9`'), '指令内嵌 env 值')
    assert.ok(withAnchor.includes("'execute'") || withAnchor.includes('`execute`'), 'kind=execute 指引')
    assert.ok(!withAnchor.includes('converge_mission'), '指令模板维持 D-004：不出现 converge 调用指引')
    delete process.env.SILLYHUB_SESSION_ID
    const withoutAnchor = renderSillyHubInstruction(contract)
    assert.ok(!withoutAnchor.includes('origin_session_id'), 'env 缺失 → 无 origin 行（零回归）')
  } finally {
    if (prev === undefined) delete process.env.SILLYHUB_SESSION_ID
    else process.env.SILLYHUB_SESSION_ID = prev
  }
})

test('⑦ client：origin 成对透传 snake_case / 单值不传 / convergeMission 封装', async () => {
  const cli = new SillyHubMcpClient({ url: 'http://127.0.0.1:9999', token: 'shmcp_t' })
  const seen = []
  cli._callTool = async (toolName, args) => {
    seen.push([toolName, args])
    return { content: [{ type: 'text', text: JSON.stringify({ mission_id: 'm-9', ok: true }) }] }
  }
  // 成对 → snake_case 两键
  await cli.createMission({ objective: 'o', orchestrationMode: 'external', originSessionId: 's1', originKind: 'review' })
  let [, args] = seen[0]
  assert.equal(args.origin_session_id, 's1')
  assert.equal(args.origin_kind, 'review')
  // 单值（缺 kind）→ 整体不传（平台参数对约束）
  await cli.createMission({ objective: 'o', orchestrationMode: 'external', originSessionId: 's2' })
  ;[, args] = seen[1]
  assert.equal(args.origin_session_id, undefined, '单值不传')
  assert.equal(args.origin_kind, undefined)
  // convergeMission 封装
  const r = await cli.convergeMission({ missionId: 'm-9' })
  assert.equal(r.ok, true)
  const [toolName, cArgs] = seen[2]
  assert.equal(toolName, 'converge_mission')
  assert.equal(cArgs.mission_id, 'm-9')
})

// ── ⑧⑨ 影子链路（2026-12-20-shadow-review-origin-anchor：推翻 2026-11-13 FR-06，
//    影子 create 同样携带会话展示锚点；objective「[影子审查] 」前缀供会话页卡片区分）──

/** 影子 mock client：记录 createMission / dispatchWorker 入参（成功路径）。 */
function mockShadowClient() {
  const calls = { createMission: [], dispatchWorker: [] }
  return {
    calls,
    probeDaemon: async () => true,
    createMission: async (args) => { calls.createMission.push(args); return { missionId: 'sm-1' } },
    dispatchWorker: async (args) => { calls.dispatchWorker.push(args); return { workerId: 'sw-1', status: 'queued' } },
    listWorkers: async () => [],
    getWorkerResult: async () => ({}),
  }
}

/** 影子 create fixture：specBase + S1 档位文件（.runtime/state/ceremony-tier-<change>.json）；
 *  不写 flow-state.yaml → 形态门不命中（走既有链）。 */
function makeShadowSpecBase() {
  const sb = makeSpecBase()
  mkdirSync(join(sb, '.runtime', 'state'), { recursive: true })
  writeFileSync(
    join(sb, '.runtime', 'state', `ceremony-tier-${CHANGE}.json`),
    JSON.stringify({ tier: 'S1', components: {}, reasons: [], transitions: [] }),
    'utf8',
  )
  return sb
}

test('⑧ 影子 create：env 非空 → originSessionId/originKind=review 透传 + objective 前缀', withEnv('sess-789', async () => {
  const sb = makeShadowSpecBase()
  try {
    const client = mockShadowClient()
    const r = await dispatchShadowReview({ mode: 'create', cwd: sb, specBase: sb, changeName: CHANGE, stage: 'brainstorm', client, probe: OK_PROBE })
    assert.equal(r.ok, true, `影子派发应成功（${JSON.stringify(r).slice(0, 300)}）`)
    assert.equal(r.shadow, true)
    assert.equal(r.missionId, 'sm-1')
    assert.equal(r.workerId, 'sw-1')
    assert.equal(client.calls.createMission.length, 1)
    const args = client.calls.createMission[0]
    assert.equal(args.originSessionId, 'sess-789', '影子链路同样透传 originSessionId（D-001 推翻 FR-06）')
    assert.equal(args.originKind, 'review', '影子 kind 复用 review（平台不新增枚举）')
    assert.equal(args.orchestrationMode, 'external')
    // FR-02：objective「[影子审查] 」前缀（卡片名称取 objective，前缀区分影子/正式评审）
    assert.ok(args.objective.startsWith('[影子审查] '), `objective 须以「[影子审查] 」开头（实际 ${args.objective}）`)
    assert.ok(args.objective.includes('独立审查 design.md（stage=brainstorm'), '前缀后保留 book.objective 原文')
    // createMission 与 dispatchWorker 的 objective 同值
    assert.equal(client.calls.dispatchWorker.length, 1)
    assert.equal(client.calls.dispatchWorker[0].objective, args.objective, 'dispatchWorker objective 与 createMission 同值')
    // workerPrompt 不变：不带前缀、保留既有末尾影子说明行
    const prompt = client.calls.dispatchWorker[0].workerPrompt
    assert.ok(!prompt.startsWith('[影子审查]'), 'workerPrompt 不加前缀（FR-02 禁止改动）')
    assert.ok(prompt.includes('（影子审查：本结论将由 CLI 回收到 stage-reviews-shadow/ 独立命名空间做轻/重对照记账，不影响主线任何判定。）'), 'workerPrompt 末尾影子说明行原样保留')
    assert.equal(client.calls.dispatchWorker[0].readOnly, true)
  } finally { rmSync(sb, { recursive: true, force: true, maxRetries: 3 }) }
}))

test('⑨ 影子 create：env 缺失 → 不传两键（零回归）', withEnv(undefined, async () => {
  const sb = makeShadowSpecBase()
  try {
    const client = mockShadowClient()
    const r = await dispatchShadowReview({ mode: 'create', cwd: sb, specBase: sb, changeName: CHANGE, stage: 'brainstorm', client, probe: OK_PROBE })
    assert.equal(r.ok, true, `影子派发应成功（${JSON.stringify(r).slice(0, 300)}）`)
    const args = client.calls.createMission[0]
    assert.equal(args.originSessionId, undefined, 'env 缺失不传 originSessionId（手工终端回退现状）')
    assert.equal(args.originKind, undefined, 'env 缺失不传 originKind')
    assert.ok(args.objective.startsWith('[影子审查] '), 'objective 前缀与 env 无关恒在')
  } finally { rmSync(sb, { recursive: true, force: true, maxRetries: 3 }) }
}))

test('⑩ 注释同步：review-dispatch.js 不再含「影子链路刻意不调用」表述', () => {
  // FR-05：注释与实现不一致是万恶之源——源码结构断言钉住 D-001 后的三链路口径。
  const src = readFileSync(fileURLToPath(new URL('../src/review-dispatch.js', import.meta.url)), 'utf8')
  assert.ok(!src.includes('影子链路（dispatchShadowReview）刻意不调用本函数'), '旧「刻意不调用」表述须移除')
  assert.ok(src.includes('影子链路（dispatchShadowReview）同样调用本函数'), '新「同样调用」表述在场')
  // 影子 create 段的 createMission 确实走 originAnchorFromEnv（与注释一致）
  assert.ok(/const origin = originAnchorFromEnv\('review'\)\s*\n\s*const mission = await client\.createMission\(\{ objective, orchestrationMode: 'external', budgetUsd: budget, \.\.\.\(origin \|\| \{\}\) \}\)/.test(src), 'dispatchShadowReview createMission 透传 origin')
})
