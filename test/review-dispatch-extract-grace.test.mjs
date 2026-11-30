/**
 * 2026-11-30-review-dispatch-extract-grace —— completed 产出空窗宽限重试用例。
 *
 * 背景：平台 get_worker_result 的 artifacts/answer 在 worker status=completed 后异步可见
 * （2026-11-30 实证：14:41 首查为空判 completed-no-artifact，15:07 同一 worker 可读完整 summary）。
 * 旧实现立即判终态并引导降级 → 真独立审查被误降级 self 自审。本用例锁定：
 * ① 宽限窗内返回 ok=true / completed-extracting 且不引导降级；
 * ② 超窗仍空 → completed-no-artifact；
 * ③ 产出就绪 → 正常回收落 review.json；
 * ④ inline 轮询产出延迟不提前失败；
 * ⑤ env 调窗（0 = 恢复旧行为）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

import {
  runReviewDispatch,
  runThinReviewInline,
  createDispatchRecord,
  readDispatchRecord,
  resolveExtractGraceMs,
} from '../src/review-dispatch.js'

const CHANGE = 'ch-grace'

function makeSpecBase() {
  const specBase = mkdtempSync(join(tmpdir(), 'sillyspec-grace-'))
  mkdirSync(join(specBase, 'changes', CHANGE), { recursive: true })
  writeFileSync(join(specBase, 'changes', CHANGE, 'plan.md'), '# Plan\n\ncontent\n', 'utf8')
  return specBase
}

function makeReview(changeDirRel = `changes/${CHANGE}/plan.md`) {
  const docPath = changeDirRel
  return {
    schemaVersion: 1,
    reviewType: 'plan',
    specVerdict: 'pass',
    qualityVerdict: 'pass',
    reviewedFiles: [docPath],
    docHash: 'TODO',
    requiredEvidence: ['evidence'],
    checklist: [{ item: 'x', result: 'pass', note: 'n' }],
    reviewer: { channel: 'platform', missionId: null, model: null },
    reviewerNotes: 'notes',
  }
}

function seedRecord(specBase, extra = {}) {
  createDispatchRecord(specBase, CHANGE, {
    change: CHANGE, stage: 'plan', missionId: 'm1', workerId: 'w1', state: 'in-flight',
    createdAt: new Date().toISOString(), lastState: 'in-flight', lastStateAt: Date.now(), reviewRunId: 'review-test',
    ...extra,
  })
}

function fakeClient(overrides = {}) {
  return {
    listWorkers: async () => [{ id: 'w1', status: 'completed' }],
    getWorkerResult: async () => ({ workerId: 'w1', status: 'completed', artifacts: [], answer: null }),
    convergeMission: async () => ({ ok: true }),
    ...overrides,
  }
}

test('resolveExtractGraceMs：默认 180s / env 可调 / 非法回退', () => {
  assert.equal(resolveExtractGraceMs({}), 180_000)
  assert.equal(resolveExtractGraceMs({ SILLYSPEC_REVIEW_EXTRACT_GRACE_MS: '0' }), 0)
  assert.equal(resolveExtractGraceMs({ SILLYSPEC_REVIEW_EXTRACT_GRACE_MS: '90000' }), 90_000)
  assert.equal(resolveExtractGraceMs({ SILLYSPEC_REVIEW_EXTRACT_GRACE_MS: 'abc' }), 180_000)
  assert.equal(resolveExtractGraceMs({ SILLYSPEC_REVIEW_EXTRACT_GRACE_MS: '-5' }), 180_000)
})

test('status 宽限内：completed 但产出空 → ok=true / completed-extracting，不引导降级，completedAt 落记录', async () => {
  const specBase = makeSpecBase()
  seedRecord(specBase)
  const prevEnv = process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS
  process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS = '180000'
  try {
    const r = await runReviewDispatch({
      mode: 'status', cwd: specBase, specBase, changeName: CHANGE, client: fakeClient(),
    })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(r.state, 'completed-extracting')
    assert.match(r.nextStep, /稍后重试|重试 --status/)
    assert.doesNotMatch(r.guidance || '', /降级/)
    const rec = readDispatchRecord(specBase, CHANGE)
    assert.equal(typeof rec.completedAt, 'number')
    // 第二次轮询窗口未重置
    const firstAt = rec.completedAt
    const r2 = await runReviewDispatch({
      mode: 'status', cwd: specBase, specBase, changeName: CHANGE, client: fakeClient(),
    })
    assert.equal(r2.state, 'completed-extracting')
    assert.equal(readDispatchRecord(specBase, CHANGE).completedAt, firstAt)
  } finally {
    if (prevEnv === undefined) delete process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS
    else process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS = prevEnv
  }
})

test('status 超窗仍空：completed 但产出空且 completedAt 已过期 → completed-no-artifact', async () => {
  const specBase = makeSpecBase()
  seedRecord(specBase, { completedAt: Date.now() - 10 * 60_000 })
  const prevEnv = process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS
  process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS = '180000'
  try {
    const r = await runReviewDispatch({
      mode: 'status', cwd: specBase, specBase, changeName: CHANGE, client: fakeClient(),
    })
    assert.equal(r.ok, false)
    assert.equal(r.state, 'completed-no-artifact')
    assert.match(r.guidance, /降级/)
  } finally {
    if (prevEnv === undefined) delete process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS
    else process.env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS = prevEnv
  }
})

test('status 产出就绪：completed 且有 summary → 回收落 review.json 并清记录', async () => {
  const specBase = makeSpecBase()
  seedRecord(specBase)
  const review = makeReview()
  const client = fakeClient({
    getWorkerResult: async () => ({
      workerId: 'w1', status: 'completed',
      artifacts: [{ kind: 'summary', content_ref: JSON.stringify(review) }], answer: null,
    }),
  })
  const r = await runReviewDispatch({
    mode: 'status', cwd: specBase, specBase, changeName: CHANGE, client,
  })
  assert.equal(r.ok, true, JSON.stringify(r))
  assert.equal(r.state, 'completed')
  assert.equal(existsSync(r.reviewPath), true)
  assert.equal(readDispatchRecord(specBase, CHANGE), null)
})

test('inline 轮询：第 1 轮产出空、第 2 轮可读 → 不提前失败', async () => {
  const changeDir = mkdtempSync(join(tmpdir(), 'sillyspec-grace-inline-'))
  // 薄道 review schema（flow-review.validateReviewJson）：schemaVersion/verdict/findings/reviewer
  const review = { schemaVersion: 1, verdict: 'PASS', findings: [], reviewer: 'platform-inline', notes: 'ok' }
  let calls = 0
  const cl = {
    createMission: async () => ({ missionId: 'm-inline' }),
    dispatchWorker: async () => ({ workerId: 'w-inline' }),
    listWorkers: async () => [{ id: 'w-inline', status: 'completed' }],
    getWorkerResult: async () => {
      calls += 1
      if (calls < 2) return { workerId: 'w-inline', status: 'completed', artifacts: [], answer: null }
      return { workerId: 'w-inline', status: 'completed', artifacts: [{ kind: 'summary', content_ref: JSON.stringify(review) }], answer: null }
    },
    convergeMission: async () => ({ ok: true }),
  }
  const r = await runThinReviewInline({
    client: cl, specBase: changeDir, change: CHANGE, changeDir, taskbookText: '任务书：审 plan',
    probe: async () => ({ available: true }),
    waitMs: 5000, pollIntervalMs: 50, log: () => {},
  })
  assert.equal(r.ok, true, JSON.stringify(r))
  assert.ok(calls >= 2, `应至少轮询两轮，实际 ${calls}`)
})
