/**
 * delivery-authorization-round3.test.mjs — 外部核查第三轮回归（D-015@v1）：
 *   P0-1 严格授权协议（整段精确 token/短语；否定/疑问/条件/引用 token/跨类型回答不授权；真实 CLI 四路径）
 *   P0-2 裁决类型合法性 + 状态一致性（复评问题「不拆」阻断零改写；拒修保留旧基线/交付；孤儿 pending_review 可恢复或 fail-closed）
 *   P1 pending_c_apply + 新草案四形态 C 恢复生产序（回答消费 → 旧批准恢复 → 同步 validator 不放宽 → 异步门）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const load = (rel) => import(new URL('../' + rel, import.meta.url).href)
const db = await load('src/delivery-boundary.js')
const { computeManifestDigest, validateDeliveryStructure } = await load('src/delivery-canonical.js')
const { ensureDeliveryPendingQuestion, consumeDeliveryAnswer, deliveryControlledOptions, checkBrainstormDeliveryUnresolved } = await load('src/run/complete.js')
const consumeWithTty = (o) => consumeDeliveryAnswer({ ...o, isTTY: true })
// round3 测裁决解析与 B/C 交接：证据门以 isTTY 注入放行；无证据拒绝/凭证校验归 test/confirm-evidence.test.mjs
const { validateDeliveryBoundarySync, runValidators } = await load('src/stage-contract.js')
const { runBoundaryStageGate } = await load('src/run/gates.js')
const { makeRepo, initChange, seedStage, runCLI, cleanup: cleanupCli } = await import('./_cli-step-harness.mjs')
test.after(() => cleanupCli())

const mk = () => mkdtempSync(join(tmpdir(), 'dar3-'))
const rm = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* ignore */ } }
const silence = async (fn) => { const oe = console.error, ol = console.log, ow = console.warn; console.error = () => {}; console.log = () => {}; console.warn = () => {}; try { return await fn() } finally { console.error = oe; console.log = ol; console.warn = ow } }
function ctxFor(d) {
  const specBase = join(d, '.sillyspec'); const changeId = '2026-12-14-parent'; const changeDir = join(specBase, 'changes', changeId)
  mkdirSync(changeDir, { recursive: true })
  return { specBase, changeId, parentId: changeId, changeDir, cwd: d }
}
const proposal = (over = {}) => ({ mode: 'split-proposal', sourceRefs: [{ id: 'A0', text: '平台侧事实' }, { id: 'D1', text: '内核建包' }, { id: 'E2', text: '状态查询' }],
  items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: '事实读取可用', disposition: 'in-scope' }, { id: 'i-d1', sourceRef: 'D1', acceptance: '按修订建包', disposition: 'split-child', targetChildId: 'c-kernel' }, { id: 'i-e2', sourceRef: 'E2', acceptance: '只读状态', disposition: 'split-child', targetChildId: 'c-status' }],
  children: [{ id: 'c-kernel', dir: '2026-12-14-child-kernel', required: true, acceptanceRefs: ['i-d1'] }, { id: 'c-status', dir: '2026-12-14-child-status', required: false, acceptanceRefs: ['i-e2'] }],
  dependencies: [{ from: 'i-a0', to: 'i-d1', phase: 'execute' }], contracts: [{ id: 'k-submit', provider: 'c-kernel', consumer: 'p', version: 'v1' }], ...over })
const writeProposal = (ctx, p) => writeFileSync(join(ctx.changeDir, 'delivery-proposal.json'), JSON.stringify(p))
const readLedger = (ctx) => db.readBoundaryLedger(ctx.changeDir)
const absent = (d) => pathToFileURL(join(d, 'absent-master.js'))

function fakeMaster() {
  const s = { active: null, pending: null, maxSeenRevision: 0, history: [], approvals: new Map(), calls: [] }
  const activeRevision = () => (s.active ? s.active.revision : 0)
  const ref = (rev) => `approvals/r${rev}.json`
  const receiptOf = (rev) => (s.approvals.has(rev) ? ref(rev) : null)
  return { state: s, submitter: {
    async submitApprovedPending(a) {
      s.calls.push(['submit', a.revision, a.expectedRevision]); const ms = s.maxSeenRevision
      if (!a.approval || a.approval.digest !== a.digest || !a.manifest) return { ok: false, errorCode: 'invalid_payload', maxSeenRevision: ms }
      if (s.active && s.active.revision === a.revision) return { ok: true, status: 'already_applied', approvalRef: ref(a.revision), masterRevision: a.revision, maxSeenRevision: ms }
      if (s.pending && s.pending.revision === a.revision && s.pending.digest === a.digest) {
        if (s.approvals.has(a.revision)) return { ok: true, status: 'already_submitted', approvalRef: ref(a.revision), masterRevision: a.revision, maxSeenRevision: ms }
        s.approvals.set(a.revision, a.approval); s.history.push({ type: 'receipt_backfilled', revision: a.revision })
        return { ok: true, status: 'written', approvalRef: ref(a.revision), masterRevision: a.revision, maxSeenRevision: ms }
      }
      if (ms === 0 && !s.active && !s.pending) { if (a.expectedRevision !== 0 || a.revision !== 1) return { ok: false, errorCode: 'revision_conflict', maxSeenRevision: ms } }
      else if (a.expectedRevision !== activeRevision()) return { ok: false, errorCode: 'revision_conflict', maxSeenRevision: ms }
      else if (a.revision <= ms) return { ok: false, errorCode: 'revision_abandoned_aba', maxSeenRevision: ms }
      if (s.pending) return { ok: false, errorCode: 'pending_already_exists', maxSeenRevision: ms }
      s.pending = { project: a.project, parentId: a.parentId, revision: a.revision, digest: a.digest }; s.maxSeenRevision = Math.max(ms, a.revision); s.approvals.set(a.revision, a.approval)
      return { ok: true, status: 'written', approvalRef: ref(a.revision), masterRevision: a.revision, maxSeenRevision: s.maxSeenRevision }
    },
    async inspectMasterRevision(a) {
      s.calls.push(['inspect', a.revision])
      const base = { ok: true, activeRevision: activeRevision(), pendingRevision: s.pending ? s.pending.revision : null, maxSeenRevision: s.maxSeenRevision }
      if (s.active && s.active.revision === a.revision) return s.active.digest === a.digest ? { ...base, state: 'active_match', approvalRef: receiptOf(a.revision) } : { ...base, state: 'active_digest_conflict', approvalRef: null }
      if (s.pending && s.pending.revision === a.revision) return s.pending.digest === a.digest ? { ...base, state: 'pending_match', approvalRef: receiptOf(a.revision) } : { ...base, state: 'pending_digest_conflict', approvalRef: null }
      return { ...base, state: 'not_found', approvalRef: null }
    },
    async cancelPendingRevision() { return { ok: true, status: 'not_found', maxSeenRevision: s.maxSeenRevision } },
  } }
}
const fakePm = () => { const calls = []; return { calls, _write: (cwd, progress, changeName) => { calls.push(['_write', changeName]) }, readChangeModifiedTs: () => null } }
const gateArgs = (ctx, pm, extra = {}, stageName = 'execute') => ({ stageName, cwd: ctx.cwd, changeName: ctx.changeId, platformOpts: {}, specBase: ctx.specBase, progress: { stages: {}, currentChange: ctx.changeId }, pm, stageData: { status: 'in-progress', steps: [{ name: 'x', status: 'completed' }] }, steps: [{ name: 'x', status: 'completed' }], currentIdx: 0, ...extra })

// ═════════════════════════════════════════════════════════════════════════════════════════════
// P0-1 严格授权协议
// ═════════════════════════════════════════════════════════════════════════════════════════════

test('R3-1. P0-1 严格授权解析与类型限制：整段精确匹配；否定/疑问/条件/引用 token/跨类型一律 revise；受控选项按问题类型渲染', () => {
  const qSplit = { questionId: 'q-001', revision: 1, digest: 'abcdef0123456789', kind: 'delivery-split' }
  const qRe = { ...qSplit, kind: 'delivery-reassessment' }
  const tokS = 'approve:q-001:1:abcdef01'
  assert.equal(db.parseDeliveryDecision(tokS, qSplit).decisionKind, 'approve', 'token 整段精确匹配 → approve')
  assert.equal(db.parseDeliveryDecision(` ${tokS} `, qSplit).decisionKind, 'approve', '外围空白 trim 后精确匹配')
  assert.equal(db.parseDeliveryDecision('确认拆分', qSplit).decisionKind, 'approve', '首次拆分完整确认短语')
  assert.equal(db.parseDeliveryDecision('确认按此清单拆分', qSplit).decisionKind, 'approve', '既有完整确认短语保留')
  assert.equal(db.parseDeliveryDecision('确认修订', qRe).decisionKind, 'approve', '复评完整确认短语')
  assert.equal(db.parseDeliveryDecision('不拆', qSplit).decisionKind, 'reject_split')
  assert.equal(db.parseDeliveryDecision('拒绝修订', qRe).decisionKind, 'reject_revision')
  // 外部五复现 + 变体：均不得批准
  for (const t of ['确认不拆分', '确认拆分吗？', '同意不建包，保持单变更', `不批准 ${tokS}`, `${tokS} 吗`, `请按 ${tokS} 处理`, '确认拒绝修订', '确认拆分，但先改一下目录', '确认拆分！', '批准拆分', '同意拆分', '先确认拆分', '我确认拆分', '确认拆分或拒绝拆分', '确认拆分\n不拆']) {
    const d = db.parseDeliveryDecision(t, qSplit)
    assert.equal(d.decisionKind, 'revise', `「${t.replace(/\n/g, '\\n')}」不得批准（归 revise）`)
  }
  for (const t of ['确认修订吗？', `不批准 ${'approve:q-001:1:abcdef01'}`, '确认不修订', '确认拒绝修订', '同意修订但延期', '确认修订，但先改', '确认修订！']) {
    assert.equal(db.parseDeliveryDecision(t, qRe).decisionKind, 'revise', `复评「${t}」不得批准`)
  }
  assert.equal(db.parseDeliveryDecision('不拆', qRe).reason, 'decision_kind_mismatch', '复评问题回答「不拆」跨类型 -> revise')
  assert.equal(db.parseDeliveryDecision('拒绝修订', qSplit).reason, 'decision_kind_mismatch', '首次拆分问题回答「拒绝修订」跨类型 -> revise')
  assert.equal(db.parseDeliveryDecision('确认修订', qSplit).reason, 'decision_kind_mismatch', '拆分问题回答「确认修订」跨类型 reason 统一')
  assert.equal(db.parseDeliveryDecision('确认拆分', qRe).reason, 'decision_kind_mismatch', '复评问题回答「确认拆分」跨类型 reason 统一')
  // 受控选项仅渲染当前问题类型合法裁决
  assert.deepEqual(deliveryControlledOptions(qSplit), [tokS, '不拆'])
  assert.deepEqual(deliveryControlledOptions(qRe), [tokS, '拒绝修订'])
  assert.throws(() => deliveryControlledOptions({ ...qSplit, kind: 'unknown-kind' }), /未知问题类型/)
  assert.throws(() => deliveryControlledOptions({ kind: 'delivery-split' }), /字段不全/)
  assert.throws(() => deliveryControlledOptions(null), /需要 pendingQuestion/)
})

test('R3-2. P0-1 生产消费路径：恶意回答不写 approved 证据、不调 C submit、不产生新回执；合法受控确认/拒拆/拒修保留', async () => {
  // ① 生产函数 consumeDeliveryAnswer + C 在场：5 类恶意回答均不得提交
  for (const makeAnswer of [(tok) => '确认不拆分', () => '确认拆分吗？', () => '同意不建包，保持单变更', (tok) => `不批准 ${tok}`, (tok) => `${tok} 吗`]) {
    const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
    try {
      writeProposal(ctx, proposal())
      const q = (await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })).question
      const tok = deliveryControlledOptions(q)[0]
      const before = readFileSync(join(ctx.changeDir, 'delivery-boundary.json'), 'utf8')
      const r = await silence(async () => consumeWithTty({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: makeAnswer(tok), masterSubmitter: c.submitter }))
      assert.equal(r.blocked, true); assert.equal(r.decisionKind, 'revise')
      assert.equal(c.state.calls.length, 0, '恶意回答零调 C（无 submit/无新回执）')
      const after = readFileSync(join(ctx.changeDir, 'delivery-boundary.json'), 'utf8')
      assert.equal(after, before, '账本逐字节不变（未写 approved 证据）')
      const L = readLedger(ctx); assert.equal(L.decisions.length, 0); assert.equal(L.baseline, null); assert.equal(L.pendingQuestion.questionId, q.questionId)
    } finally { rm(d) }
  }
  // ② 真实 CLI 回答消费路径（四路径）：恶意回答均 exit≠0、waitAnswer 不落盘、账本无批准证据；合法「确认拆分」短语仍可用
  const splitFlowProposal = () => ({ schemaVersion: 1, mode: 'split-proposal', sourceRefs: [{ id: 'A0', text: '目标一' }, { id: 'D1', text: '目标二' }],
    items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: '一', disposition: 'in-scope' }, { id: 'i-d1', sourceRef: 'D1', acceptance: '二', disposition: 'split-child', targetChildId: 'c-k' }],
    children: [{ id: 'c-k', dir: '2026-12-14-child-k', required: true, acceptanceRefs: ['i-d1'] }], dependencies: [], contracts: [] })
  async function cliRepo(prefix, stepsSpec) {
    const { cwd, specBase } = makeRepo(prefix)
    const cn = '2026-12-14-cli-delivery-r3'
    const pm = await initChange(cwd, specBase, cn)
    runCLI(['--dir', cwd, 'run', 'brainstorm', '--change', cn], { cwd })
    const names = (await pm.read(cwd, cn)).stages.brainstorm.steps.map((s) => s.name)
    await seedStage(pm, cwd, cn, 'brainstorm', stepsSpec(names))
    const changeDir = join(specBase, 'changes', cn)
    mkdirSync(changeDir, { recursive: true })
    writeFileSync(join(changeDir, 'delivery-proposal.json'), JSON.stringify(splitFlowProposal()))
    return { cwd, specBase, cn, pm, names, changeDir }
  }
  const run = (cwd, args, env) => runCLI(['--dir', cwd, 'run', 'brainstorm', ...args], { cwd, env, timeout: 90000 })
  const done3 = (names) => [{ name: names[0], status: 'completed' }, { name: names[1], status: 'completed' }, { name: names[2], status: 'waiting', waitReason: '等待用户回答需求问题', waitRound: 1 }]
  {
    const R = await cliRepo('r3-cli-c-', done3)
    try {
      for (const bad of ['确认不拆分', '确认拆分吗？', '同意不建包，保持单变更', '确认拒绝修订']) {
        const r = await run(R.cwd, ['--continue', '--answer', bad, '--change', R.cn])
        assert.notEqual(r.status, 0, `路径③ --continue：「${bad}」被拦`)
        assert.match(r.combined, /不授权|不构成裁决|不匹配/)
        const p = await R.pm.read(R.cwd, R.cn); assert.equal(p.stages.brainstorm.steps[2].status, 'waiting'); assert.equal(p.stages.brainstorm.steps[2].waitAnswer, undefined, `「${bad}」waitAnswer 未落盘`)
        const L = readLedger({ changeDir: R.changeDir }); assert.equal(L.decisions.some((x) => x.outcome === 'approved' || x.outcome === 'rejected_split' || x.outcome === 'rejected_revision'), false, `「${bad}」无裁决落盘`)
        assert.equal(existsSync(join(R.changeDir, 'master.json')), false); assert.equal(existsSync(join(R.changeDir, 'approvals')), false)
      }
      const tok = deliveryControlledOptions(readLedger({ changeDir: R.changeDir }).pendingQuestion)[0]
      const rBad = await run(R.cwd, ['--continue', '--answer', `不批准 ${tok}`, '--change', R.cn])
      assert.notEqual(rBad.status, 0, '路径③：引用 token 的否定回答被拦')
      // D-024：CLI 子进程 stdin 非 TTY——按平台通路写一次性确认凭证（daemon 签发形态）后合法消费放行，顺带验证 grant 端到端
      const pqPre = readLedger({ changeDir: R.changeDir }).pendingQuestion
      const gdir = join(R.cwd, '.sillyspec', '.runtime', 'confirm-grants'); mkdirSync(gdir, { recursive: true })
      writeFileSync(join(gdir, `dq`), '') // 占位防目录断言误判
      rmSync(join(gdir, 'dq'), { force: true })
      writeFileSync(join(gdir, `${pqPre.questionId}-r${pqPre.revision}.json`), JSON.stringify({ questionId: pqPre.questionId, revision: pqPre.revision, digest: pqPre.digest, grantedAt: new Date(Date.parse(pqPre.createdAt) + 1000).toISOString(), match: tok }), 'utf8')
      const rOk = await run(R.cwd, ['--continue', '--answer', '确认拆分', '--change', R.cn])
      assert.equal(rOk.status, 0, `路径③：合法完整确认「确认拆分」放行：${rOk.combined.slice(-300)}`)
      const L = readLedger({ changeDir: R.changeDir }); assert.equal(L.baseline.revision, 1); assert.equal(L.pendingQuestion, null)
      assert.equal(L.decisions[0].confirmedVia, 'platform-user-message', 'approved 决策诚实记录凭证来源')
      assert.equal(existsSync(join(R.cwd, '.sillyspec', '.runtime', 'confirm-grants', `${pqPre.questionId}-r${pqPre.revision}.json`)), false, 'grant 消费即焚（一次性）')
      assert.equal(existsSync(join(R.cwd, '.sillyspec', '.runtime', 'confirm-pending', `${pqPre.questionId}-r${pqPre.revision}.json`)), false, '待答清单随消费清理')
      // C（master-manifest）落地后真实 CLI 子进程可见三契约：合法确认 → submitted_to_master + C 真实回执（approvalRef 只来自 C）；
      // 无 C 诚实降级（pending_c_apply）形态由 moduleUrl 隔离用例覆盖（2026-12-14-master-lifecycle 落地后校准）
      assert.ok(['pending_c_apply', 'submitted_to_master'].includes(L.handoff.status), `handoff 状态：${L.handoff.status}`)
      if (L.handoff.status === 'submitted_to_master') { assert.equal(L.handoff.approvalRef, 'approvals/r1.json'); assert.equal(existsSync(join(R.changeDir, 'approvals', 'r1.json')), true) }
    } finally { rm(R.cwd) }
  }
  {
    const R = await cliRepo('r3-cli-d-', done3)
    try {
      const r = await run(R.cwd, ['--done', '--answer', '确认拆分吗？', '--output', '摘要', '--change', R.cn])
      assert.notEqual(r.status, 0, '路径① --done --answer 恶意回答被拦')
      const p = await R.pm.read(R.cwd, R.cn); assert.equal(p.stages.brainstorm.steps[2].status, 'waiting'); assert.equal(p.stages.brainstorm.steps[2].waitAnswer, undefined)
      assert.equal(readLedger({ changeDir: R.changeDir }).decisions.length, 0)
    } finally { rm(R.cwd) }
  }
  {
    const R = await cliRepo('r3-cli-b-', done3)
    try {
      const r = await run(R.cwd, ['--done', '--answer', '同意不建包，保持单变更', '--change', R.cn], { ...process.env, SILLYSPEC_STAGE_BURST: '1' })
      assert.notEqual(r.status, 0, '路径④ burst 恶意回答被拦')
      const p = await R.pm.read(R.cwd, R.cn); assert.equal(p.stages.brainstorm.steps[2].status, 'waiting')
      assert.equal(readLedger({ changeDir: R.changeDir }).decisions.length, 0)
    } finally { rm(R.cwd) }
  }
})

// ═════════════════════════════════════════════════════════════════════════════════════════════
// P0-2 裁决类型与状态一致性
// ═════════════════════════════════════════════════════════════════════════════════════════════

test('R3-3. P0-2 裁决类型与状态一致性：复评问题回答「不拆」跨类型阻断零改写；拒修保留旧基线/旧交付；孤儿 pending_review 可重建或 fail-closed', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    writeProposal(ctx, proposal())
    const q1 = (await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })).question
    const a1 = await silence(async () => consumeWithTty({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: '确认拆分', masterSubmitter: c.submitter }))
    assert.equal(a1.blocked, false); assert.equal(readLedger(ctx).baseline.revision, 1)
    writeProposal(ctx, proposal({ items: [...proposal().items, { id: 'i-new', sourceRef: 'A0', acceptance: '新增交付项', disposition: 'in-scope' }] }))
    const q2 = (await ensureDeliveryPendingQuestion({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })).question
    assert.equal(q2.kind, 'delivery-reassessment')
    const before = JSON.stringify(readLedger(ctx))
    const beforeFile = readFileSync(join(ctx.changeDir, 'delivery-boundary.json'), 'utf8')
    const r = await silence(async () => consumeWithTty({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: '不拆', masterSubmitter: c.submitter }))
    assert.equal(r.blocked, true, '复评问题回答「不拆」不得形成裁决'); assert.equal(r.reason, 'decision_kind_mismatch')
    assert.equal(JSON.stringify(readLedger(ctx)), before, '跨类型回答零改写（mode/baseline/revision/handoff/reassessment/pendingQuestion 原样）')
    const Lnow = readLedger(ctx)
    assert.equal(Lnow.mode, 'split-approved'); assert.equal(Lnow.baseline.revision, 1); assert.equal(Lnow.reassessment.status, 'pending_review'); assert.notEqual(Lnow.pendingQuestion, null)
    assert.equal(c.state.calls.filter((x) => x[0] === 'submit').length, 1, '跨类型回答未触发新 C submit')
    // 直调 recordRejectedSplit 跨类型 → 抛错零写盘
    const pNow = JSON.parse(readFileSync(join(ctx.changeDir, 'delivery-proposal.json'), 'utf8'))
    const manifestNow = { project: Lnow.project, parentId: ctx.changeId, revision: 2, items: pNow.items, children: pNow.children, dependencies: pNow.dependencies, contracts: pNow.contracts }
    await assert.rejects(() => db.recordRejectedSplit({ changeDir: ctx.changeDir, specBase: ctx.specBase, project: Lnow.project, changeId: ctx.changeId, sourceRefs: pNow.sourceRefs, manifest: manifestNow, answerRef: '不拆' }), (e) => e.code === 'decision_kind_mismatch')
    assert.equal(readFileSync(join(ctx.changeDir, 'delivery-boundary.json'), 'utf8'), beforeFile, '跨类型直调零写盘')
    // 合法拒修：保留旧批准基线、旧交付状态与已完成证据；清问题；新增项留 pendingRequests
    const revisionsBefore = Lnow.revisions.length
    const handoffBefore = JSON.stringify(Lnow.handoff)
    const rj = await silence(async () => consumeWithTty({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: '拒绝修订', masterSubmitter: c.submitter }))
    assert.equal(rj.blocked, false); assert.equal(rj.decisionKind, 'reject_revision')
    const L = readLedger(ctx)
    assert.equal(L.reassessment.status, 'rejected'); assert.equal(L.pendingQuestion, null); assert.equal(L.activeDraft, null)
    assert.equal(L.baseline.revision, 1, '旧批准基线保留'); assert.equal(JSON.stringify(L.handoff), handoffBefore, '旧交付状态保留'); assert.equal(L.revisions.length, revisionsBefore, '已完成批准证据保留')
    assert.ok(L.pendingRequests.some((x) => x.id === 'i-new'), '新草案项留 pendingRequests 不吞需求')
    assert.deepEqual(db.deliveryStateIssues(L), [], '拒修持久化后状态一致')
    assert.equal(validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName: 'execute' }).ok, true, '拒修后旧版继续有效、validator 放行')
    // 孤儿 pending_review 可经 ensure 重建对应问题
    writeProposal(ctx, proposal({ items: [...proposal().items, { id: 'i-new2', sourceRef: 'A0', acceptance: '再新增', disposition: 'in-scope' }] }))
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...L, reassessment: { ...L.reassessment, status: 'pending_review' }, pendingQuestion: null, activeDraft: null }))
    const orphanVal = validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName: 'execute' })
    assert.equal(orphanVal.ok, false); assert.ok(orphanVal.errors.some((e) => e.startsWith('delivery_state_inconsistent') && /孤儿待复评/.test(e)), 'validator 点名孤儿 pending_review')
    const repaired = await ensureDeliveryPendingQuestion({ stageName: 'execute', stepName: 'W3', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    assert.equal(repaired.created, true, '孤儿 pending_review 经 ensure 重算提案差异重建对应问题')
    assert.deepEqual(db.deliveryStateIssues(readLedger(ctx)), [], '重建后问题/草案/复评绑定齐全')
    // 无可重建差异的孤儿 → fail-closed
    writeProposal(ctx, proposal())
    const Lr = readLedger(ctx)
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...Lr, reassessment: { ...Lr.reassessment, status: 'pending_review' }, pendingQuestion: null, activeDraft: null }))
    await assert.rejects(() => ensureDeliveryPendingQuestion({ stageName: 'execute', stepName: 'W4', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd }), (e) => e.code === 'boundary_state_inconsistent')
  } finally { rm(d) }
})

// ═════════════════════════════════════════════════════════════════════════════════════════════
// P1 pending_c_apply + 新草案恢复（C 四形态 × 生产调用顺序）
// ═════════════════════════════════════════════════════════════════════════════════════════════

async function pendingWithR2(ctx, d) {
  writeProposal(ctx, proposal())
  const q1 = (await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })).question
  const a1 = await silence(async () => consumeWithTty({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: '确认拆分', moduleUrl: absent(d) }))
  assert.equal(a1.blocked, false); assert.equal(readLedger(ctx).handoff.status, 'pending_c_apply')
  writeProposal(ctx, proposal({ items: [...proposal().items, { id: 'i-new', sourceRef: 'A0', acceptance: '新增交付项', disposition: 'in-scope' }] }))
  const q2 = (await ensureDeliveryPendingQuestion({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })).question
  assert.equal(q2.kind, 'delivery-reassessment'); assert.equal(q2.revision, 2)
  return { q1, q2, r2Token: deliveryControlledOptions(q2)[0] }
}

for (const st of ['not_found', 'pending_no_receipt', 'pending_with_receipt', 'active']) {
  test(`R3-4[${st}]. P1 旧批准恢复生产序：回答消费 → 恢复验证 → 同步 validator 不放宽 → 异步门（C 形态=${st}）`, async () => {
    const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
    try {
      const { q1, r2Token } = await pendingWithR2(ctx, d)
      const L0 = readLedger(ctx)
      const approval1 = { project: L0.project, parentId: ctx.changeId, questionId: q1.questionId, revision: 1, digest: q1.digest, answerRef: '确认拆分' }
      if (st === 'pending_no_receipt') { c.state.pending = { project: L0.project, parentId: ctx.changeId, revision: 1, digest: q1.digest }; c.state.maxSeenRevision = 1 }
      if (st === 'pending_with_receipt') { c.state.pending = { project: L0.project, parentId: ctx.changeId, revision: 1, digest: q1.digest }; c.state.maxSeenRevision = 1; c.state.approvals.set(1, approval1) }
      if (st === 'active') { c.state.active = { project: L0.project, parentId: ctx.changeId, revision: 1, digest: q1.digest }; c.state.maxSeenRevision = 1; c.state.approvals.set(1, approval1) }
      // 恢复前：同步 validator 不放宽（r2 待确认仍未裁决）
      const vBefore = validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName: 'execute' })
      assert.equal(vBefore.ok, false, '恢复/确认前阶段不得收口')
      assert.ok(vBefore.errors.some((e) => e.startsWith('delivery_question_pending')))
      // 回答消费 r2 token（生产路径）
      const a1 = await silence(async () => consumeWithTty({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: r2Token, masterSubmitter: c.submitter }))
      if (st === 'active') {
        assert.equal(a1.blocked, false, '旧批准已 active → 恢复后直接确认 r2'); assert.equal(a1.decisionKind, 'approve')
        const L = readLedger(ctx)
        assert.equal(L.handoff.status, 'submitted_to_master'); assert.equal(L.handoff.revision, 2); assert.equal(L.baseline.revision, 2)
        assert.equal(L.pendingQuestion, null); assert.equal(L.reassessment.status, 'none')
        assert.equal(c.state.pending?.revision, 2); assert.equal(c.state.approvals.has(2), true)
      } else {
        assert.equal(a1.blocked, true, '旧批准恢复为 pending 后 r2 待旧版 active；不自动批准新版'); assert.equal(a1.reason, 'old_revision_pending_activation')
        const L = readLedger(ctx)
        assert.equal(L.handoff.status, 'submitted_to_master', '旧批准 r1 已恢复到 C'); assert.equal(L.handoff.revision, 1); assert.equal(L.handoff.approvalRef, 'approvals/r1.json')
        assert.equal(L.baseline.revision, 1, 'baseline 仍 r1（旧批准不授权新版）'); assert.equal(L.pendingQuestion?.revision, 2, 'r2 问题保留'); assert.equal(L.activeDraft?.revision, 2, 'r2 草案保留')
        assert.equal(L.decisions.some((x) => x.outcome === 'approved' && x.revision === 2), false, '未写 r2 批准证据')
        assert.equal(c.state.pending?.revision, 1, 'C 侧仅旧 r1 pending'); assert.equal(c.state.approvals.has(2), false)
        assert.equal(c.state.approvals.get(1)?.questionId, q1.questionId, st === 'pending_with_receipt' ? '沿用原回执' : '补写/持有的为旧 r1 批准证据')
        // 同步 validator：仍因 r2 待确认阻断（不放宽），且不再误报 payload_mismatch/state_inconsistent
        const sv = validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName: 'execute' })
        assert.equal(sv.ok, false, 'r2 待确认 → 阶段门仍阻断')
        assert.ok(sv.errors.some((e) => e.startsWith('delivery_question_pending')))
        assert.equal(sv.errors.some((e) => /delivery_handoff_payload_mismatch|delivery_state_inconsistent/.test(e)), false, `合法恢复现场不误报载荷失配：${JSON.stringify(sv.errors)}`)
        // C 侧旧 r1 升为 active 后再确认 r2 → 成功
        c.state.active = { ...c.state.pending }; c.state.pending = null
        const a2 = await silence(async () => consumeWithTty({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: r2Token, masterSubmitter: c.submitter }))
        assert.equal(a2.blocked, false, '旧版 active 后确认 r2 成功'); assert.equal(a2.decisionKind, 'approve')
        const L2 = readLedger(ctx)
        assert.equal(L2.baseline.revision, 2); assert.equal(L2.handoff.revision, 2); assert.equal(L2.handoff.status, 'submitted_to_master')
        assert.equal(L2.pendingQuestion, null); assert.equal(L2.reassessment.status, 'none'); assert.deepEqual(db.deliveryStateIssues(L2), [])
        assert.equal(c.state.pending?.revision, 2); assert.equal(c.state.approvals.get(2)?.revision, 2)
      }
      const sv2 = validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName: 'execute' })
      assert.equal(sv2.ok, true, `确认后同步 validator 放行：${JSON.stringify(sv2.errors)}`)
      const pm = fakePm(); const g = await silence(async () => runBoundaryStageGate(gateArgs(ctx, pm, { masterSubmitter: c.submitter })))
      assert.equal(g, null, '异步阶段门放行')
    } finally { rm(d) }
  })
}

test('R3-5. P1 旧批准恢复严格核验：篡改旧证据/旧载荷/旧版本在调 C 前拒绝；r2 草案与问题原样保留、不自动批准', async () => {
  const variants = ['approval_project', 'approval_digest', 'manifest_digest', 'evidence_missing']
  for (const v of variants) {
    const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
    try {
      const { r2Token } = await pendingWithR2(ctx, d)
      const L = readLedger(ctx)
      if (v === 'approval_project') writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...L, handoff: { ...L.handoff, pendingApproval: { ...L.handoff.pendingApproval, project: 'project:other' } } }))
      if (v === 'approval_digest') writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...L, handoff: { ...L.handoff, pendingApproval: { ...L.handoff.pendingApproval, digest: 'f'.repeat(64) } } }))
      if (v === 'manifest_digest') writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...L, handoff: { ...L.handoff, pendingManifest: { ...L.handoff.pendingManifest, children: L.handoff.pendingManifest.children.map((ch) => ch.id === 'c-kernel' ? { ...ch, dir: '2026-12-14-tampered' } : ch) } } }))
      if (v === 'evidence_missing') writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...L, handoff: { ...L.handoff, pendingApproval: null }, decisions: L.decisions.filter((x) => x.outcome !== 'approved') }))
      const beforeLedger = readFileSync(join(ctx.changeDir, 'delivery-boundary.json'), 'utf8')
      const r = await silence(async () => consumeWithTty({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: r2Token, masterSubmitter: c.submitter }))
      assert.equal(r.blocked, true, `[${v}] 旧批准核验失败 → 不批准 r2`); assert.equal(r.decisionKind, 'approve')
      assert.equal(c.state.calls.length, 0, `[${v}] 失配在本地核验拦截，零调 C`)
      assert.equal(readFileSync(join(ctx.changeDir, 'delivery-boundary.json'), 'utf8'), beforeLedger, `[${v}] 账本原样（r2 草案/问题保留）`)
      assert.equal(readLedger(ctx).pendingQuestion?.revision, 2)
      assert.equal(readLedger(ctx).decisions.some((x) => x.outcome === 'approved' && x.revision === 2), false)
    } finally { rm(d) }
  }
})

test('R3-6. 重复回答与旧回答重放：旧 r1 token 重放到 r2 问题被拒；批准后同 token 重放零副作用零重复 submit；拒拆重复回答零副作用', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    writeProposal(ctx, proposal())
    const q1 = (await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })).question
    const tok1 = deliveryControlledOptions(q1)[0]
    const a1 = await silence(async () => consumeWithTty({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: tok1, masterSubmitter: c.submitter }))
    assert.equal(a1.blocked, false); const submits1 = c.state.calls.filter((x) => x[0] === 'submit').length
    // 批准后同 token 重放：pendingQuestion 已清，不重复消费/提交
    const replay = await silence(async () => consumeWithTty({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: tok1, masterSubmitter: c.submitter }))
    assert.equal(replay, null, '批准后重放旧回答不重复拦截/提交')
    assert.equal(c.state.calls.filter((x) => x[0] === 'submit').length, submits1, '零重复 submit')
    // 承诺级变动挂 r2；旧 r1 token 重放到 r2 问题 → 不构成裁决（问题/账本不变）
    writeProposal(ctx, proposal({ items: [...proposal().items, { id: 'i-new', sourceRef: 'A0', acceptance: '新增', disposition: 'in-scope' }] }))
    const q2 = (await ensureDeliveryPendingQuestion({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })).question
    assert.equal(q2.kind, 'delivery-reassessment'); assert.notEqual(q2.questionId, q1.questionId)
    const before = JSON.stringify(readLedger(ctx))
    const r = await silence(async () => consumeWithTty({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: tok1, masterSubmitter: c.submitter }))
    assert.equal(r.blocked, true, '旧版本 token 重放不得批准新修订'); assert.equal(r.decisionKind, 'revise')
    assert.equal(JSON.stringify(readLedger(ctx)), before, '旧 token 重放零改写'); assert.equal(c.state.calls.filter((x) => x[0] === 'submit').length, submits1, '零 C submit')
    // 旧版 r1 仍为 C pending：新 r2 token 不提交（old_revision_pending_activation），问题/草案原样
    const tok2 = deliveryControlledOptions(q2)[0]
    const beforePend = JSON.stringify(readLedger(ctx))
    const rPend = await silence(async () => consumeWithTty({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: tok2, masterSubmitter: c.submitter }))
    assert.equal(rPend.blocked, true, '已交接旧版仍 pending → 新修订不提交'); assert.equal(rPend.reason, 'old_revision_pending_activation')
    assert.equal(JSON.stringify(readLedger(ctx)), beforePend, '账本原样（未写 r2 批准证据/问题保留）')
    assert.equal(c.state.calls.filter((x) => x[0] === 'submit').length, submits1, '零 r2 submit')
    // 旧版 r1 升 active 后再答 r2 → 成功；r2 重放零重复 submit
    c.state.active = { ...c.state.pending }; c.state.pending = null
    const a2 = await silence(async () => consumeWithTty({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: tok2, masterSubmitter: c.submitter }))
    assert.equal(a2.blocked, false); const submits2 = c.state.calls.filter((x) => x[0] === 'submit').length
    const replay2 = await silence(async () => consumeWithTty({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: tok2, masterSubmitter: c.submitter }))
    assert.equal(replay2, null); assert.equal(c.state.calls.filter((x) => x[0] === 'submit').length, submits2, 'r2 重放零重复 submit')
  } finally { rm(d) }
  // 拒拆重复回答零副作用
  const d2 = mk(); const ctx2 = ctxFor(d2)
  try {
    writeProposal(ctx2, proposal())
    await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx2.changeId, specBase: ctx2.specBase, cwd: ctx2.cwd })
    const r1 = await silence(async () => consumeWithTty({ stageName: 'brainstorm', stepName: 's', changeName: ctx2.changeId, specBase: ctx2.specBase, cwd: ctx2.cwd, answer: '不拆' }))
    assert.equal(r1.blocked, false); assert.equal(r1.decisionKind, 'reject_split')
    const led = JSON.stringify(readLedger(ctx2))
    const r2 = await silence(async () => consumeWithTty({ stageName: 'brainstorm', stepName: 's', changeName: ctx2.changeId, specBase: ctx2.specBase, cwd: ctx2.cwd, answer: '不拆' }))
    assert.equal(r2, null, '拒拆后重复回答不重复落账')
    assert.equal(JSON.stringify(readLedger(ctx2)), led, '账本不变')
  } finally { rm(d2) }
})

test('R3-7. 拒修后 rejectedDraft 跨入口同源：ensure/check/validator/gates 均不重复挂起或阻断；pending_c_apply 旧批准可经门迁移且保留已拒草案', async () => {
  // A. 无 pending_c_apply：拒修后同提案不重挂问题，正常回答不被拦；改提案才重新挂起
  {
    const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
    try {
      writeProposal(ctx, proposal())
      const q1 = (await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })).question
      const a1 = await silence(async () => consumeWithTty({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: '确认拆分', masterSubmitter: c.submitter }))
      assert.equal(a1.blocked, false)
      writeProposal(ctx, proposal({ items: [...proposal().items, { id: 'i-new', sourceRef: 'A0', acceptance: '新增', disposition: 'in-scope' }] }))
      const q2 = (await ensureDeliveryPendingQuestion({ stageName: 'plan', stepName: 'P2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })).question
      assert.equal(q2.kind, 'delivery-reassessment')
      const rj = await silence(async () => consumeWithTty({ stageName: 'plan', stepName: 'P2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: '拒绝修订', masterSubmitter: c.submitter }))
      assert.equal(rj.blocked, false); assert.equal(rj.decisionKind, 'reject_revision')
      const v = validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName: 'plan' })
      assert.equal(v.ok, true, `拒修后 validator 放行：${JSON.stringify(v.errors)}`)
      const again = await ensureDeliveryPendingQuestion({ stageName: 'plan', stepName: '审查计划确认', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
      assert.equal(again.question, null, '同一被拒草案不重复挂起复评问题')
      assert.equal(await checkBrainstormDeliveryUnresolved({ changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd }), null, 'brainstorm 收口守卫同样放行被拒草案')
      const normal = await silence(async () => consumeWithTty({ stageName: 'plan', stepName: '审查计划确认', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: '确认', masterSubmitter: c.submitter }))
      assert.equal(normal, null, '正常回答不被重复问题拦截')
      const g = await silence(async () => runBoundaryStageGate(gateArgs(ctx, fakePm(), { masterSubmitter: c.submitter }, 'plan')))
      assert.equal(g, null, '阶段门放行')
      // 拒后再改提案 → 重新挂起
      writeProposal(ctx, proposal({ items: [...proposal().items, { id: 'i-new', sourceRef: 'A0', acceptance: '新增', disposition: 'in-scope' }, { id: 'i-new2', sourceRef: 'A0', acceptance: '再新增', disposition: 'in-scope' }] }))
      const q3 = await ensureDeliveryPendingQuestion({ stageName: 'plan', stepName: 'P3', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
      assert.equal(q3.created, true, '拒修后再改提案重新挂起复评')
    } finally { rm(d) }
  }
  // B. pending_c_apply + 新草案 + 拒修：validator 不误报 payload_mismatch，gates 迁移旧批准 r1 且保留已拒草案
  {
    const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
    try {
      const { q1 } = await pendingWithR2(ctx, d)
      const rj = await silence(async () => consumeWithTty({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: '拒绝修订', masterSubmitter: c.submitter }))
      assert.equal(rj.blocked, false); assert.equal(rj.decisionKind, 'reject_revision')
      const L = readLedger(ctx)
      assert.equal(L.reassessment.status, 'rejected'); assert.equal(L.pendingQuestion, null); assert.equal(L.handoff.status, 'pending_c_apply'); assert.equal(L.baseline.revision, 1)
      const v = validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName: 'execute' })
      assert.equal(v.ok, true, `拒修后 pending_c_apply 现场 validator 放行：${JSON.stringify(v.errors)}`)
      assert.ok(v.warnings.some((w) => w.startsWith('delivery_handoff_pending_recovery')), 'warning 明示旧批准待恢复/已拒草案保留')
      // C 已有同版 pending+回执 → 阶段门迁移旧批准 r1，保留已拒草案与原提案
      c.state.pending = { project: L.project, parentId: ctx.changeId, revision: 1, digest: q1.digest }
      c.state.approvals.set(1, { project: L.project, parentId: ctx.changeId, questionId: q1.questionId, revision: 1, digest: q1.digest, answerRef: '确认拆分' })
      c.state.maxSeenRevision = 1
      const g = await silence(async () => runBoundaryStageGate(gateArgs(ctx, fakePm(), { masterSubmitter: c.submitter })))
      assert.equal(g, null, '阶段门迁移旧批准 r1 后放行')
      const L2 = readLedger(ctx)
      assert.equal(L2.handoff.status, 'submitted_to_master'); assert.equal(L2.handoff.revision, 1); assert.equal(L2.baseline.revision, 1)
      assert.equal(L2.reassessment.status, 'rejected'); assert.equal(L2.pendingQuestion, null)
      assert.deepEqual(db.deliveryStateIssues(L2), [])
    } finally { rm(d) }
  }
})

test('R3-8. 旧批准证据 parentId 严格核验：缺失/他变更在迁移、对账、validator、阶段门均本地拒绝零调 C', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    const { r2Token } = await pendingWithR2(ctx, d)
    const L = readLedger(ctx)
    const stripped = { ...L, handoff: { ...L.handoff, pendingApproval: { ...L.handoff.pendingApproval } } }
    delete stripped.handoff.pendingApproval.parentId
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify(stripped))
    const before = readFileSync(join(ctx.changeDir, 'delivery-boundary.json'), 'utf8')
    // 回答消费 r2：旧批准恢复先于确认，parentId 缺失本地拒绝零 C
    const r = await silence(async () => consumeWithTty({ stageName: 'execute', stepName: 'W2', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: r2Token, masterSubmitter: c.submitter }))
    assert.equal(r.blocked, true); assert.equal(c.state.calls.length, 0, '回答消费本地拒绝零调 C')
    assert.equal(readFileSync(join(ctx.changeDir, 'delivery-boundary.json'), 'utf8'), before, '账本原样')
    // 直调迁移/对账同样拒绝零 C
    const m = await silence(async () => db.tryMigratePendingHandoff({ changeDir: ctx.changeDir, cwd: ctx.cwd, specBase: ctx.specBase, changeId: ctx.changeId, parentId: ctx.changeId, masterSubmitter: c.submitter }))
    assert.equal(m.ok, false); assert.deepEqual(m.errors, ['approval_evidence_mismatch'])
    const rc = await silence(async () => db.reconcileHandoffWithMaster({ changeDir: ctx.changeDir, cwd: ctx.cwd, specBase: ctx.specBase, changeId: ctx.changeId, parentId: ctx.changeId, revision: 1, digest: L.handoff.digest, masterSubmitter: c.submitter }))
    assert.equal(rc.ok, false); assert.equal(rc.state, 'approval_evidence_mismatch')
    assert.equal(c.state.calls.length, 0, '迁移/对账均未调 C')
    const v = validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName: 'execute' })
    assert.equal(v.ok, false); assert.ok(v.errors.some((e) => /delivery_handoff_payload_mismatch/.test(e) && /parentId/.test(e)), `validator 点名 parentId 失配：${JSON.stringify(v.errors)}`)
    const g = await silence(async () => runBoundaryStageGate(gateArgs(ctx, fakePm(), { masterSubmitter: c.submitter })))
    assert.ok(g && g.stageCompleted === false, '阶段门阻断'); assert.equal(c.state.calls.length, 0, '阶段门同样本地拦截')
  } finally { rm(d) }
})

test('R3-9. P2 状态一致性/空拆分结构门：无批准上下文的 reassessment 问题持久化/validator/阶段门同源拒绝；空拆分提案结构拦截', async () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    writeProposal(ctx, proposal())
    const q = (await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })).question
    const qDup = { ...q, kind: 'delivery-reassessment', questionId: 'q-bad' }
    await assert.rejects(() => db.upsertPendingQuestion({ changeDir: ctx.changeDir, specBase: ctx.specBase, project: readLedger(ctx).project, changeId: ctx.changeId, question: qDup }), (e) => e.code === 'boundary_state_inconsistent', '持久化拒绝无批准上下文的 reassessment 问题')
    // 手写非法账本（无 baseline/批准证据却挂 reassessment 问题）→ validator 与阶段门同源阻断
    const L = readLedger(ctx)
    const bad = { ...L, baseline: null, reassessment: { status: 'pending_review', baseRevision: null, targetRevision: 1, digest: q.digest, affectedIds: [], affectedChildIds: [], affectedContracts: [], pendingQuestionId: q.questionId, recordedAt: 't' }, pendingQuestion: { ...q, kind: 'delivery-reassessment' }, activeDraft: { manifest: q.manifest, digest: q.digest, revision: 1 } }
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify(bad))
    assert.ok(db.deliveryStateIssues(bad).some((x) => /缺少已批准基线/.test(x)), '共享状态判据点名缺批准上下文')
    const v = validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName: 'execute' })
    assert.equal(v.ok, false); assert.ok(v.errors.some((e) => e.startsWith('delivery_state_inconsistent') && /缺少已批准基线/.test(e)))
    const g = await silence(async () => runBoundaryStageGate(gateArgs(ctx, fakePm())))
    assert.ok(g && g.stageCompleted === false, '阶段门同源阻断（不再仅靠临时补丁）')
  } finally { rm(d) }
  // 空拆分 mode split-proposal + children:[] → 结构门拒绝（assess/ensure 亦 proposal_invalid）
  const d2 = mk(); const ctx2 = ctxFor(d2)
  try {
    const emptySplit = { mode: 'split-proposal', sourceRefs: [{ id: 'A0', text: '唯一目标' }], items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: '一', disposition: 'in-scope' }], children: [], dependencies: [], contracts: [] }
    const m = { project: 'project:t', parentId: ctx2.changeId, revision: 1, items: emptySplit.items, children: [], dependencies: [], contracts: [] }
    assert.equal(validateDeliveryStructure(m, emptySplit.sourceRefs).ok, true, '不传 mode 的纯结构校验不受影响')
    const rr = validateDeliveryStructure(m, emptySplit.sourceRefs, 'split-proposal')
    assert.equal(rr.ok, false); assert.ok(rr.errors.some((e) => /空拆分提案/.test(e)))
    writeProposal(ctx2, emptySplit)
    await assert.rejects(() => ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx2.changeId, specBase: ctx2.specBase, cwd: ctx2.cwd }), (e) => e.code === 'proposal_invalid' && /空拆分提案/.test(String(e.issues || e.message)), '空拆分提案 ensure fail-closed 不挂起确认')
  } finally { rm(d2) }
})

test('16. 三留痕字段不参与裁决解析与账本一致性核验（D-011@v1）：含 / 不含字段 → 输出逐字一致', async () => {
  const digest = 'a'.repeat(64)
  const base = { questionId: 'q-x', kind: 'delivery-split', revision: 1, digest }
  const withFields = { ...base, project: 'project:t', parentId: 'c', masterAlternativeShown: true, masterAlternativeSummary: 'MASTER 备选摘要', masterAlternativeCardPresented: false }
  // deliveryControlledOptions：两态逐字一致（受控选项不变，无新裁决 token——D-008@v1 rejected）
  assert.deepEqual(deliveryControlledOptions(withFields), deliveryControlledOptions(base))
  assert.deepEqual(deliveryControlledOptions(withFields), ['approve:q-x:1:aaaaaaaa', '不拆'])
  // parseDeliveryDecision：两态对同一回答裁决一致
  for (const pq of [base, withFields]) {
    assert.equal(db.parseDeliveryDecision('approve:q-x:1:aaaaaaaa', pq).decisionKind, 'approve')
    assert.equal(db.parseDeliveryDecision('确认拆分', pq).decisionKind, 'approve')
    assert.equal(db.parseDeliveryDecision('确认', pq).decisionKind, 'revise')
    assert.equal(db.parseDeliveryDecision('不拆', pq).decisionKind, 'reject_split')
  }
  // deliveryStateIssues：三留痕字段不触发不一致（两态都返回空数组且逐字一致）
  const mkLedger = (pq) => ({ schemaVersion: 1, project: 'project:t', changeId: 'c', mode: 'split-proposal', sourceRefs: [], currentRevision: 0, maxSeenRevision: 1, baseline: null,
    activeDraft: { manifest: { revision: 1, digest }, digest, revision: 1 }, pendingQuestion: { ...pq, project: 'project:t', parentId: 'c' }, reassessment: { status: 'none' }, pendingRequests: [], handoff: { status: 'none' }, revisions: [], decisions: [] })
  assert.deepEqual(db.deliveryStateIssues(mkLedger(base)), [])
  assert.deepEqual(db.deliveryStateIssues(mkLedger(withFields)), db.deliveryStateIssues(mkLedger(base)))
})
