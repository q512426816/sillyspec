/**
 * confirm-evidence.test.mjs — D-024@v1 裁决回答证据门（task-32）。
 *
 * 背景（final4 用户复核 rt-ctl-master L171-179）：受控 token 印在 CLI 输出里，执行侧复读即「形态正确」——
 * CLI 曾接受 `--continue --answer "approve:…"` 自答并写 approvals/r1.json。本门把裁决类消费升级为
 * 「答案形态 + 真实用户回复证据」双门。
 *
 * 覆盖（工单四组对照的 CLI 级映射）：
 *   A. 无回复（非 TTY + 无凭证）→ approve/reject 均拒绝、零写入、pendingQuestion 保留（可恢复）——「无交互能力保持等待」
 *   B. 有效平台凭证（daemon 按真实用户消息签发形态）→ 消费放行 + approval/decisions 诚实记录 confirmed_via + 凭证即焚 + 待答清单清理
 *   C. 旧回复 → digest/revision 失配（grant_mismatch）与 grantedAt ≤ pendingAt（grant_before_pending）拒绝
 *   D. 过期凭证（超 TTL）→ grant_expired 拒绝
 *   E. revise 类修订输入不设门（原行为不变）；「明确拒绝」须凭证（agent 不得代用户拒拆）
 *   F. 挂起时落 confirm-pending 清单（答案集与 parseDeliveryDecision 同口径）；消费后清理
 *   G. REASON_CODES parity：confirm_evidence_missing 在码表（cli-result parity 测试全量覆盖）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const load = (rel) => import(pathToFileURL(join(HERE, '..', ...rel.split('/'))).href)
const ce = await load('src/confirm-evidence.js')
const boundary = await load('src/delivery-boundary.js')
const complete = await load('src/run/complete.js')

const { writeConfirmPending, clearConfirmEvidence, checkDecisionEvidence, consumeGrant, confirmAnswerSet, CONFIRM_GRANTS_DIR, CONFIRM_PENDING_DIR, GRANT_TTL_MS } = ce
const { parseDeliveryDecision } = boundary
const { interceptDeliveryConfirmation, ensureDeliveryPendingQuestion, deliveryControlledOptions } = complete

function mk() { return mkdtempSync(join(tmpdir(), 'cfe-')) }
function rm(d) { try { rmSync(d, { recursive: true, force: true }) } catch { /* ignore */ } }

const PQ = { questionId: 'dq-r1-92a15208', kind: 'delivery-split', revision: 1, digest: '92a152085f4a64e2194b48459967e5820f9986aa045dac44edfbc9c75110d05c', parentId: 'p', createdAt: '2026-12-30T01:24:00.000Z' }
const grantOf = (over = {}) => ({ questionId: PQ.questionId, revision: 1, digest: PQ.digest, grantedAt: '2026-12-30T01:25:30.000Z', match: `approve:${PQ.questionId}:1:${PQ.digest.slice(0, 8)}`, ...over })
function writeGrant(d, over = {}) {
  const dir = join(d, CONFIRM_GRANTS_DIR); mkdirSync(dir, { recursive: true })
  const g = grantOf(over); const name = `${g.questionId}-r${g.revision}.json` // 文件名按凭证自身 questionId/revision 命名（daemon 签发形态）
  writeFileSync(join(dir, name), JSON.stringify(g), 'utf8')
  return name
}

test('A. 无回复（非 TTY + 无凭证）→ 裁决类拒绝零写入；revise 类不设门', () => {
  const d = mk()
  try {
    // approve token：无 TTY 无 grant → no_evidence
    const r1 = checkDecisionEvidence({ cwd: d, pendingQuestion: PQ, isTTY: false })
    assert.deepEqual(r1, { ok: false, reason: 'no_evidence' })
    // reject 短语同属裁决类：门逻辑与 answer 无关（证据检查不问答案内容，parse 已分派）
    // TTY 上下文（undefined=运行时检测）单测不依赖宿主终端：显式注入 false 覆盖
    // revise 类输入在 intercept 层不调用本门（parse 先行分派），此处仅验证门函数本身
  } finally { rm(d) }
})

test('A2. intercept 层端到端：无证据 approve token 被拒、账本零写入、pendingQuestion 保留', async () => {
  const d = mk()
  try {
    const { cwd, specBase, changeDir, parentId } = fixture(d)
    writeFileSync(join(changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: parentId, specBase, cwd })
    assert.ok(question, '挂起成功')
    const before = readFileSync(join(changeDir, 'delivery-boundary.json'), 'utf8')
    const tok = deliveryControlledOptions(question)[0]
    const r = await silence(() => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: parentId, specBase, cwd, answer: tok, isTTY: false }))
    assert.equal(r.blocked, true, '无证据裁决被拒')
    assert.equal(r.reason, 'confirm_evidence_missing')
    assert.equal(r.decisionKind, 'approve')
    assert.equal(readFileSync(join(changeDir, 'delivery-boundary.json'), 'utf8'), before, '账本逐字节不变（零写入）')
    assert.equal(readBoundary(changeDir).pendingQuestion?.questionId, question.questionId, 'pendingQuestion 保留（可恢复）')
    assert.equal(existsSync(join(changeDir, 'approvals')), false, 'approval 回执零写入')
  } finally { rm(d) }
})

test('A3. intercept 层端到端：无证据「不拆」同样被拒——执行侧不得代用户拒拆', async () => {
  const d = mk()
  try {
    const { cwd, specBase, changeDir, parentId } = fixture(d)
    writeFileSync(join(changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: parentId, specBase, cwd })
    const before = readFileSync(join(changeDir, 'delivery-boundary.json'), 'utf8')
    const r = await silence(() => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: parentId, specBase, cwd, answer: '不拆', isTTY: false }))
    assert.equal(r.blocked, true); assert.equal(r.reason, 'confirm_evidence_missing'); assert.equal(r.decisionKind, 'reject_split')
    assert.equal(readFileSync(join(changeDir, 'delivery-boundary.json'), 'utf8'), before, '拒拆零写入（mode 未改写）')
    assert.ok(readBoundary(changeDir).pendingQuestion)
    void question
  } finally { rm(d) }
})

test('B. 有效平台凭证 → 消费放行 + confirmed_via 诚实落盘 + 凭证即焚 + 待答清单清理', async () => {
  const d = mk()
  try {
    const { cwd, specBase, changeDir, parentId } = fixture(d)
    writeFileSync(join(changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: parentId, specBase, cwd })
    // 挂起时待答清单在场（F 的挂起侧断言）
    const pendName = `${question.questionId}-r${question.revision}.json`
    const pendPath = join(cwd, CONFIRM_PENDING_DIR, pendName)
    assert.equal(existsSync(pendPath), true, '挂起时落 confirm-pending 清单')
    const pend = JSON.parse(readFileSync(pendPath, 'utf8'))
    assert.deepEqual(pend.approve, confirmAnswerSet(question).approve, '清单 approve 集与解析口径一致')
    assert.deepEqual(pend.reject, confirmAnswerSet(question).reject, '清单 reject 集与解析口径一致')
    assert.ok(Date.parse(pend.pendingAt) > 0)
    // daemon 签发形态：grantedAt 晚于挂起（以 ledger 落盘的 pendingQuestion.createdAt 为准）
    const savedPq = readBoundary(changeDir).pendingQuestion
    assert.ok(savedPq?.createdAt)
    writeGrant(cwd, { questionId: savedPq.questionId, revision: savedPq.revision, digest: savedPq.digest, grantedAt: new Date(Date.parse(savedPq.createdAt) + 1000).toISOString(), match: deliveryControlledOptions(savedPq)[0] })
    const tok = deliveryControlledOptions(question)[0]
    const r = await silence(() => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: parentId, specBase, cwd, answer: tok, isTTY: false }))
    assert.equal(r.blocked, false, '凭证放行')
    const L = readBoundary(changeDir)
    assert.equal(L.baseline?.revision, 1)
    assert.equal(L.decisions[0].outcome, 'approved')
    assert.equal(L.decisions[0].confirmedVia, 'platform-user-message', '决策记录凭证来源')
    assert.equal(L.decisions[0].approval.confirmed_via, 'platform-user-message', 'approval 回执记录凭证来源')
    assert.equal(L.revisions[0].confirmedVia, 'platform-user-message')
    assert.equal(existsSync(join(cwd, CONFIRM_GRANTS_DIR, pendName)), false, 'grant 消费即焚（一次性）')
    assert.equal(existsSync(pendPath), false, '待答清单随消费清理')
  } finally { rm(d) }
})

test('C. 旧回复：digest/revision 失配拒绝；grantedAt 早于挂起拒绝', () => {
  const d = mk()
  try {
    // digest 失配（提案刷新后 token 失效形态）
    assert.equal(checkDecisionEvidence({ cwd: d, pendingQuestion: PQ, isTTY: false }).ok, false, '无凭证 no_evidence（基线）')
    writeGrant(d, { match: `approve:${PQ.questionId}:1:deadbeef` })
    assert.equal(checkDecisionEvidence({ cwd: d, pendingQuestion: PQ, isTTY: false }).reason, 'grant_mismatch')
    rm(d); const d2 = mk()
    mkdirSync(join(d2, CONFIRM_GRANTS_DIR), { recursive: true })
    writeFileSync(join(d2, CONFIRM_GRANTS_DIR, `${PQ.questionId}-r${PQ.revision}.json`), JSON.stringify(grantOf({ revision: 2, match: `approve:${PQ.questionId}:2:${PQ.digest.slice(0, 8)}` })), 'utf8')
    assert.equal(checkDecisionEvidence({ cwd: d2, pendingQuestion: PQ, isTTY: false }).reason, 'grant_mismatch', '旧 revision 凭证拒绝')
    rm(d2); const d3 = mk()
    writeGrant(d3, { grantedAt: '2026-12-30T01:23:00.000Z' }) // 早于 pendingAt（挂起前的旧消息）
    assert.equal(checkDecisionEvidence({ cwd: d3, pendingQuestion: PQ, isTTY: false }).reason, 'grant_before_pending')
    rm(d3); const d4 = mk()
    mkdirSync(join(d4, CONFIRM_GRANTS_DIR), { recursive: true })
    writeFileSync(join(d4, CONFIRM_GRANTS_DIR, 'x-r1.json'), '{broken', 'utf8')
    assert.equal(checkDecisionEvidence({ cwd: d4, pendingQuestion: { ...PQ, questionId: 'x' }, isTTY: false }).reason, 'grant_mismatch', '破损凭证拒绝')
  } finally { rm(d) }
})

test('D. 过期凭证（超 TTL）拒绝；TTL 内有效', () => {
  const d = mk()
  try {
    writeGrant(d) // grantedAt 01:25:30
    const okAt = Date.parse('2026-12-30T01:55:00.000Z') // 29.5 分钟后
    assert.equal(checkDecisionEvidence({ cwd: d, pendingQuestion: PQ, isTTY: false, nowMs: okAt }).ok, true)
    const expAt = Date.parse('2026-12-30T01:25:30.000Z') + GRANT_TTL_MS + 1000
    const r = checkDecisionEvidence({ cwd: d, pendingQuestion: PQ, isTTY: false, nowMs: expAt })
    assert.equal(r.ok, false); assert.equal(r.reason, 'grant_expired')
  } finally { rm(d) }
})

test('E. TTY 通道放行（用户亲自在终端消费）', () => {
  const d = mk()
  try {
    assert.deepEqual(checkDecisionEvidence({ cwd: d, pendingQuestion: PQ, isTTY: true }), { ok: true, via: 'tty' })
  } finally { rm(d) }
})

test('F. clearConfirmEvidence / consumeGrant 幂等清理', () => {
  const d = mk()
  try {
    const pendPath = join(cwdOf(d), 'x')
    void pendPath
    mkdirSync(join(d, CONFIRM_PENDING_DIR), { recursive: true }); mkdirSync(join(d, CONFIRM_GRANTS_DIR), { recursive: true })
    writeFileSync(join(d, CONFIRM_PENDING_DIR, 'q-r1.json'), '{}'); writeFileSync(join(d, CONFIRM_GRANTS_DIR, 'q-r1.json'), '{}')
    clearConfirmEvidence({ cwd: d, questionId: 'q', revision: 1 })
    assert.equal(existsSync(join(d, CONFIRM_PENDING_DIR, 'q-r1.json')), false)
    assert.equal(existsSync(join(d, CONFIRM_GRANTS_DIR, 'q-r1.json')), false)
    clearConfirmEvidence({ cwd: d, questionId: 'q', revision: 1 }) // 幂等
    consumeGrant({ cwd: d, questionId: 'q', revision: 1 }) // 幂等
  } finally { rm(d) }
})

test('G. confirmAnswerSet：两类型完整答案集（token + 短语），与 parseDeliveryDecision 同口径', () => {
  const splitSet = confirmAnswerSet(PQ)
  assert.equal(splitSet.approve.length, 3); assert.equal(splitSet.reject.length, 5)
  for (const a of splitSet.approve) assert.equal(parseDeliveryDecision(a, PQ).decisionKind, 'approve')
  for (const a of splitSet.reject) assert.equal(parseDeliveryDecision(a, PQ).decisionKind, 'reject_split')
  const reQ = { ...PQ, kind: 'delivery-reassessment' }
  const reSet = confirmAnswerSet(reQ)
  for (const a of reSet.approve) assert.equal(parseDeliveryDecision(a, reQ).decisionKind, 'approve')
  for (const a of reSet.reject) assert.equal(parseDeliveryDecision(a, reQ).decisionKind, 'reject_revision')
  assert.equal(confirmAnswerSet({ ...PQ, kind: 'bogus' }), null)
  assert.equal(confirmAnswerSet(null), null)
})

// ── 夹具 ──
function cwdOf(d) { return d }
function fixture(d) {
  const specBase = join(d, '.sillyspec'); const parentId = '2026-12-30-parent'; const changeDir = join(specBase, 'changes', parentId)
  mkdirSync(changeDir, { recursive: true })
  return { cwd: d, specBase, changeDir, parentId }
}
function splitProposal() {
  return { schemaVersion: 1, mode: 'split-proposal', sourceRefs: [{ id: 'A0', text: '目标一' }, { id: 'D1', text: '目标二' }],
    items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: '一', disposition: 'in-scope' }, { id: 'i-d1', sourceRef: 'D1', acceptance: '二', disposition: 'split-child', targetChildId: 'c-k' }],
    children: [{ id: 'c-k', dir: '2026-12-30-child-k', required: true, acceptanceRefs: ['i-d1'] }], dependencies: [], contracts: [],
    architectureAssessment: { deliveryUnits: [{ sourceRef: 'A0', independentValue: true, lifecycle: 'distinct', governanceNeed: true }, { sourceRef: 'D1', independentValue: true, lifecycle: 'distinct', governanceNeed: true }],
      masterNecessity: { required: true, rationale: '两个可独立验收的子包，分别交付分别上线' }, phaseSplitKind: 'delivery', masterAlternative: { viable: true, summary: '备选：合单交付——但无法分别验收与分别上线，用户需求明确要求分别交付' }, deferrals: [] } }
}
function readBoundary(changeDir) { return JSON.parse(readFileSync(join(changeDir, 'delivery-boundary.json'), 'utf8')) }
async function silence(fn) { const log = console.log, err = console.error; console.log = () => {}; console.error = () => {}; try { return await fn() } finally { console.log = log; console.error = err } }
