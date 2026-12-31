/**
 * confirm-evidence.test.mjs — D-024@v2（final6 分机部署架构）裁决回答证据门：平台 Ed25519 裁决回执。
 *
 * 背景：final4 复核 rt-ctl-master：受控 token 印在 CLI 输出里，执行侧复读即「形态正确」→ 自答批准。
 * final5 的「平台后端写本地 grant 文件」在分机部署下是架构错误（平台服务器读不到开发者电脑文件），
 * 且本地文件可被同机执行身份伪造。final6 改为：平台签发 Ed25519 裁决回执 → Daemon 本地核验后原样
 * 转交 → CLI 用 local.yaml platform.confirm_pubkey 验签并消费（本文覆盖 CLI 侧）。
 *
 * 覆盖：
 *   A. 无证据（非 TTY、无回执）→ 裁决类拒绝零写入、pendingQuestion 保留（A2/A3 e2e 同）
 *   B. 有效平台回执 → 消费放行 + confirmedVia=platform-receipt + decisionId 消费留痕（replay 拒绝）
 *   C. 回执绑定校验：questionId/revision/digest/kind 失配、answer 不一致、decision 与答案形态矛盾
 *   D. 过期回执（expiresAt 过期）拒绝；v 错、结构坏、签名坏、无公钥拒绝
 *   E. TTY 通道放行（用户亲自在终端消费）
 *   F. readConfirmPubkey 读 local.yaml platform.confirm_pubkey
 *   G. confirmAnswerSet：两类型完整答案集（token + 短语），与 parseDeliveryDecision 同口径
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
const { testConfirmKey, buildDecisionArg } = await import('./_confirm-receipt-helper.mjs')

const {
  parseDecisionReceiptArg, readConfirmPubkey, verifyDecisionReceipt, checkDecisionEvidence,
  isDecisionConsumed, consumeDecisionReceipt, confirmAnswerSet, CONFIRM_CONSUMED_DIR,
} = ce
const { parseDeliveryDecision } = boundary
const { interceptDeliveryConfirmation, ensureDeliveryPendingQuestion, deliveryControlledOptions } = complete

function mk() { return mkdtempSync(join(tmpdir(), 'cfe6-')) }
function rm(d) { try { rmSync(d, { recursive: true, force: true }) } catch { /* ignore */ } }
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
      masterNecessity: { required: true, rationale: '两个可独立验收的子包，分别交付分别上线' }, phaseSplitKind: 'delivery', masterAlternative: { viable: true, summary: '备选：合单交付——但无法分别验收与分别上线' }, deferrals: [] } }
}
function readBoundary(changeDir) { return JSON.parse(readFileSync(join(changeDir, 'delivery-boundary.json'), 'utf8')) }
async function silence(fn) { const log = console.log, err = console.error; console.log = () => {}; console.error = () => {}; try { return await fn() } finally { console.log = log; console.error = err } }
function installPub(specBase) {
  const { pubB64 } = testConfirmKey()
  writeFileSync(join(specBase, 'local.yaml'), `project:\n  type: generic\nplatform:\n  confirm_pubkey: ${JSON.stringify(pubB64)}\n`, 'utf8')
}
const PQ = { questionId: 'dq-r1-92a15208', kind: 'delivery-split', revision: 1, digest: '92a152085f4a64e2194b48459967e5820f9986aa045dac44edfbc9c75110d05c' }

test('A. 无证据（非 TTY、无回执）→ 拒绝 no_evidence；TTY 放行', () => {
  const d = mk()
  try {
    assert.equal(checkDecisionEvidence({ cwd: d, pendingQuestion: PQ, isTTY: false }).reason, 'no_evidence')
    assert.deepEqual(checkDecisionEvidence({ cwd: d, pendingQuestion: PQ, isTTY: true }), { ok: true, via: 'tty' })
  } finally { rm(d) }
})

test('A2. e2e：无证据 approve token → blocked confirm_evidence_missing、账本逐字节不变、pendingQuestion 保留', async () => {
  const d = mk()
  try {
    const { cwd, specBase, changeDir, parentId } = fixture(d)
    writeFileSync(join(changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: parentId, specBase, cwd })
    assert.ok(question, '挂起成功')
    const before = readFileSync(join(changeDir, 'delivery-boundary.json'), 'utf8')
    const tok = deliveryControlledOptions(question)[0]
    const r = await silence(() => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: parentId, specBase, cwd, answer: tok, isTTY: false }))
    assert.equal(r.blocked, true); assert.equal(r.reason, 'confirm_evidence_missing'); assert.equal(r.decisionKind, 'approve')
    assert.equal(readFileSync(join(changeDir, 'delivery-boundary.json'), 'utf8'), before, '账本逐字节不变（零写入）')
    assert.equal(readBoundary(changeDir).pendingQuestion?.questionId, question.questionId, 'pendingQuestion 保留')
    assert.equal(existsSync(join(changeDir, 'approvals')), false, 'approval 回执零写入')
  } finally { rm(d) }
})

test('A3. e2e：无证据「不拆」同样被拒——执行侧不得代用户拒拆', async () => {
  const d = mk()
  try {
    const { cwd, specBase, changeDir, parentId } = fixture(d)
    writeFileSync(join(changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
    await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: parentId, specBase, cwd })
    const before = readFileSync(join(changeDir, 'delivery-boundary.json'), 'utf8')
    const r = await silence(() => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: parentId, specBase, cwd, answer: '不拆', isTTY: false }))
    assert.equal(r.blocked, true); assert.equal(r.reason, 'confirm_evidence_missing'); assert.equal(r.decisionKind, 'reject_split')
    assert.equal(readFileSync(join(changeDir, 'delivery-boundary.json'), 'utf8'), before, '拒拆零写入（mode 未改写）')
    assert.ok(readBoundary(changeDir).pendingQuestion)
  } finally { rm(d) }
})

test('B. e2e：有效平台回执 → 放行 + confirmedVia=platform-receipt + decisionId 消费留痕（再放同回执 → receipt_replayed）', async () => {
  const d = mk()
  try {
    const { cwd, specBase, changeDir, parentId } = fixture(d)
    installPub(specBase)
    writeFileSync(join(changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: parentId, specBase, cwd })
    const tok = deliveryControlledOptions(question)[0]
    const savedPq = readBoundary(changeDir).pendingQuestion
    const receiptArg = buildDecisionArg(savedPq, { answer: tok, decisionId: 'did-e2e-1' })
    const r = await silence(() => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: parentId, specBase, cwd, answer: tok, isTTY: false, decisionReceipt: receiptArg }))
    assert.equal(r.blocked, false, '回执放行')
    const L = readBoundary(changeDir)
    assert.equal(L.baseline?.revision, 1)
    assert.equal(L.decisions[0].outcome, 'approved')
    assert.equal(L.decisions[0].confirmedVia, 'platform-receipt', '决策记录证据来源')
    assert.equal(L.decisions[0].approval.confirmed_via, 'platform-receipt', 'approval 回执记录证据来源')
    assert.equal(isDecisionConsumed({ cwd, decisionId: 'did-e2e-1' }), true, 'decisionId 消费留痕')
    assert.equal(existsSync(join(cwd, CONFIRM_CONSUMED_DIR, 'did-e2e-1.json')), true)
    // 同回执重放：消费前检查拒绝
    const replay = checkDecisionEvidence({ cwd, pendingQuestion: savedPq, isTTY: false, decisionReceipt: receiptArg, specBase, answer: tok, decisionKind: 'approve' })
    assert.equal(replay.ok, false); assert.equal(replay.reason, 'receipt_replayed')
  } finally { rm(d) }
})

test('C. 回执绑定校验：questionId/revision/digest/kind 失配、answer 不一致、decision 与答案形态矛盾', () => {
  const d = mk()
  try {
    const { pubB64 } = testConfirmKey()
    const base = buildDecisionArg(PQ, { answer: '确认拆分' })
    assert.equal(verifyDecisionReceipt({ decisionReceipt: base, pendingQuestion: PQ, answer: '确认拆分', decisionKind: 'approve', pubkeyB64: pubB64 }).ok, true)

    const cases = [
      [{ questionId: 'dq-other' }, 'receipt_binding_mismatch'],
      [{ revision: 2 }, 'receipt_binding_mismatch'],
      [{ digest: 'ff'.repeat(32) }, 'receipt_binding_mismatch'],
      [{ kind: 'delivery-reassessment' }, 'receipt_binding_mismatch'],
      [{ answer: '不拆' }, 'receipt_answer_mismatch'],
      [{ decision: 'reject' }, 'receipt_answer_mismatch'], // 答案形态 approve 但回执 decision=reject
      [{ v: 2 }, 'receipt_invalid'],
    ]
    for (const [over, reason] of cases) {
      const arg = buildDecisionArg(PQ, { answer: '确认拆分', over })
      const r = verifyDecisionReceipt({ decisionReceipt: arg, pendingQuestion: PQ, answer: '确认拆分', decisionKind: 'approve', pubkeyB64: pubB64 })
      assert.equal(r.ok, false, JSON.stringify(over)); assert.equal(r.reason, reason, JSON.stringify(over))
    }
    // answer 参数不符
    const r2 = verifyDecisionReceipt({ decisionReceipt: base, pendingQuestion: PQ, answer: '不拆', decisionKind: 'reject_split', pubkeyB64: pubB64 })
    assert.equal(r2.ok, false); assert.equal(r2.reason, 'receipt_answer_mismatch')
  } finally { rm(d) }
})

test('D. 过期回执、坏签名、无公钥、结构坏 全部拒绝', () => {
  const d = mk()
  try {
    const { pubB64 } = testConfirmKey()
    const expired = buildDecisionArg(PQ, { answer: '确认拆分', expiresAtMs: Date.now() - 1000 })
    assert.equal(verifyDecisionReceipt({ decisionReceipt: expired, pendingQuestion: PQ, answer: '确认拆分', pubkeyB64: pubB64 }).reason, 'receipt_expired')

    const good = JSON.parse(buildDecisionArg(PQ, { answer: '确认拆分' }))
    const tampered = JSON.stringify({ receipt: good.receipt, sig: Buffer.from('x'.repeat(64)).toString('base64') })
    assert.equal(verifyDecisionReceipt({ decisionReceipt: tampered, pendingQuestion: PQ, answer: '确认拆分', pubkeyB64: pubB64 }).reason, 'receipt_sig_invalid')

    assert.equal(verifyDecisionReceipt({ decisionReceipt: good, pendingQuestion: PQ, answer: '确认拆分', pubkeyB64: null }).reason, 'pubkey_missing')
    assert.equal(verifyDecisionReceipt({ decisionReceipt: 'not-json', pendingQuestion: PQ, pubkeyB64: pubB64 }).reason, 'receipt_malformed')
    // 载荷被改但签名没变 → 验签失败（防篡改）
    const payload = JSON.parse(Buffer.from(good.receipt, 'base64').toString('utf8'))
    payload.answer = '不拆'
    const forged = JSON.stringify({ receipt: Buffer.from(JSON.stringify(payload), 'utf8').toString('base64'), sig: good.sig })
    assert.equal(verifyDecisionReceipt({ decisionReceipt: forged, pendingQuestion: PQ, answer: '不拆', pubkeyB64: pubB64 }).reason, 'receipt_sig_invalid')
    // 结构合法但字段缺失
    assert.equal(parseDecisionReceiptArg('{"receipt":""}'), null)
    assert.equal(parseDecisionReceiptArg({ receipt: 'x' }), null)
    assert.equal(parseDecisionReceiptArg(null), null)
  } finally { rm(d) }
})

test('E. readConfirmPubkey 读 local.yaml platform.confirm_pubkey（缺失 → null）', () => {
  const d = mk()
  try {
    const { specBase } = fixture(d)
    assert.equal(readConfirmPubkey({ specBase }), null)
    installPub(specBase)
    const { pubB64 } = testConfirmKey()
    assert.equal(readConfirmPubkey({ specBase }), pubB64)
  } finally { rm(d) }
})

test('F. consumeDecisionReceipt / isDecisionConsumed 的幂等与留痕（final8：留痕含回执绑定三元组）', () => {
  const d = mk()
  try {
    assert.equal(isDecisionConsumed({ cwd: d, decisionId: 'did-x' }), false)
    consumeDecisionReceipt({ cwd: d, decisionId: 'did-x', receipt: { questionId: PQ.questionId, revision: PQ.revision, digest: PQ.digest, kind: PQ.kind } })
    assert.equal(isDecisionConsumed({ cwd: d, decisionId: 'did-x' }), true)
    const marker = JSON.parse(readFileSync(join(d, CONFIRM_CONSUMED_DIR, 'did-x.json'), 'utf8'))
    // Daemon 重启后以此（decisionId + 绑定三元组吻合）作为可信已消费记录恢复原结果——任意同名文件不算消费
    assert.equal(marker.decisionId, 'did-x')
    assert.equal(marker.questionId, PQ.questionId)
    assert.equal(marker.revision, PQ.revision)
    assert.equal(marker.digest, PQ.digest)
    assert.equal(marker.kind, PQ.kind)
    assert.ok(marker.consumedAt)
    consumeDecisionReceipt({ cwd: d, decisionId: 'did-x' }) // 幂等（无 receipt 时不写绑定）
    assert.equal(existsSync(join(d, CONFIRM_CONSUMED_DIR, 'did-x.json')), true)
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
