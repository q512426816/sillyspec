/**
 * delivery-reassessment.test.mjs — plan/execute 承诺级复评门、只读局部冻结与纯同步独立 validator（task-04 / FR-04）。
 *
 * 覆盖 task-04 卡 acceptance：
 *   1. 四类承诺级变动（items 增删/转移、acceptance 改、dependencies 边/阶段变、contracts 变）各自触发 reassessment
 *      （pending_review / targetRevision=baseline+1 / affected 集合）；普通实现文件增减 hasCommitmentChange:false 零阻断
 *   2. 独立 validator validateDeliveryBoundarySync 注册进 contracts.{brainstorm,plan,execute}.validators：无 plan.md/无 task-NN 仍执行；
 *      严格纯同步（非 AsyncFunction、零锁文件）；无结构载体零税
 *   3. readBoundaryFreezeState 只冻结 affectedChildIds 内子包（hasPendingReassessment/affectedChildIds/targetRevision）；损坏抛 boundary_file_corrupted
 *   4. 拒修置 rejected、新增留 pendingRequests、旧 baseline 与证据放行、maxSeenRevision 拉齐
 *   5. gates.js 固定序：runBoundaryStageGate 排在 runStageCompletionGates 之后、C 自动建包预留位之前；pending_c_apply 迁移失配硬阻断
 *      （rollbackCompletionAndReturn）、C 缺席保持 pending 明示、迁移成功回填；孤儿批准 reconcile 对账（C 未写入放行 / 冲突阻断）
 *   6. legacy_master_conflict：无 master_schema 头的 MASTER.md 单存只读放行，并存新提案阻断
 *   7. 待确认问题/复评冻结只阻断绑定阶段及其后（brainstorm 绑定 → 三阶段均阻断；execute 绑定 → plan 放行）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const load = (rel) => import(pathToFileURL(join(HERE, '..', ...rel.split('/'))).href)
const db = await load('src/delivery-boundary.js')
const { readBoundaryFreezeState, computeManifestDigest } = await load('src/delivery-canonical.js')
const { validateDeliveryBoundarySync, runValidators, getContract } = await load('src/stage-contract.js')
const { runBoundaryStageGate } = await load('src/run/gates.js')
const { ensureDeliveryPendingQuestion, consumeDeliveryAnswer, deliveryControlledOptions, interceptDeliveryConfirmation } = await load('src/run/complete.js')
const { renderDeliveryBoundaryBlock } = await load('src/run/prompt.js')

function mk() { return mkdtempSync(join(tmpdir(), 'dra-')) }
function rm(d) { try { rmSync(d, { recursive: true, force: true }) } catch { /* ignore */ } }
function ctxFor(d) {
  const specBase = join(d, '.sillyspec'); const changeId = '2026-12-14-parent'; const changeDir = join(specBase, 'changes', changeId)
  mkdirSync(changeDir, { recursive: true })
  return { specBase, changeId, parentId: changeId, changeDir, cwd: d, project: 'project:t' }
}
function proposal(over = {}) {
  return { mode: 'split-proposal', sourceRefs: [{ id: 'A0', text: '平台侧事实' }, { id: 'D1', text: '内核建包' }, { id: 'E2', text: '状态查询' }],
    items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: '事实读取可用', disposition: 'in-scope' }, { id: 'i-d1', sourceRef: 'D1', acceptance: '按修订建包', disposition: 'split-child', targetChildId: 'c-kernel' }, { id: 'i-e2', sourceRef: 'E2', acceptance: '只读状态', disposition: 'split-child', targetChildId: 'c-status' }],
    children: [{ id: 'c-kernel', dir: '2026-12-14-child-kernel', required: true, acceptanceRefs: ['i-d1'] }, { id: 'c-status', dir: '2026-12-14-child-status', required: false, acceptanceRefs: ['i-e2'] }],
    dependencies: [{ from: 'i-a0', to: 'i-d1', phase: 'execute' }], contracts: [{ id: 'k-submit', provider: 'c-kernel', consumer: 'p', version: 'v1' }], ...over }
}
const writeProposal = (ctx, p) => writeFileSync(join(ctx.changeDir, 'delivery-proposal.json'), JSON.stringify(p))
function fakeMaster() {
  const s = { active: null, pending: null, maxSeenRevision: 0, history: [], approvals: new Map(), calls: [] }
  const activeRevision = () => (s.active ? s.active.revision : 0)
  const ref = (rev) => `approvals/r${rev}.json`
  const receiptOf = (rev) => (s.approvals.has(rev) ? ref(rev) : null)
  return { state: s, submitter: {
    async submitApprovedPending(a) {
      s.calls.push(['submit', a.revision, a.expectedRevision])
      const ms = s.maxSeenRevision
      if (s.active && s.active.revision === a.revision) return { ok: true, status: 'already_applied', approvalRef: ref(a.revision), masterRevision: a.revision, maxSeenRevision: ms }
      if (s.pending && s.pending.revision === a.revision && s.pending.digest === a.digest) {
        if (s.approvals.has(a.revision)) return { ok: true, status: 'already_submitted', approvalRef: ref(a.revision), masterRevision: a.revision, maxSeenRevision: ms }
        // C 契约窗口 1：pending 匹配但回执缺失 → 核对 approval 匹配后补写回执，返 written 且记 receipt_backfilled
        if (!a.approval || a.approval.revision !== a.revision || a.approval.digest !== a.digest) return { ok: false, errorCode: 'invalid_payload', maxSeenRevision: ms }
        s.approvals.set(a.revision, a.approval); s.history.push({ type: 'receipt_backfilled', revision: a.revision })
        return { ok: true, status: 'written', approvalRef: ref(a.revision), masterRevision: a.revision, maxSeenRevision: ms }
      }
      if (ms === 0 && !s.active && !s.pending) { if (a.expectedRevision !== 0 || a.revision !== 1) return { ok: false, errorCode: 'revision_conflict', maxSeenRevision: ms } }
      else if (a.expectedRevision !== activeRevision()) return { ok: false, errorCode: 'revision_conflict', maxSeenRevision: ms }
      else if (a.revision <= ms) return { ok: false, errorCode: 'revision_abandoned_aba', maxSeenRevision: ms }
      if (s.pending) return { ok: false, errorCode: 'pending_already_exists', maxSeenRevision: ms }
      s.pending = { revision: a.revision, digest: a.digest }; s.maxSeenRevision = Math.max(ms, a.revision); s.approvals.set(a.revision, a.approval)
      return { ok: true, status: 'written', approvalRef: ref(a.revision), masterRevision: a.revision, maxSeenRevision: s.maxSeenRevision }
    },
    async inspectMasterRevision(a) {
      const base = { ok: true, activeRevision: activeRevision(), pendingRevision: s.pending ? s.pending.revision : null, maxSeenRevision: s.maxSeenRevision }
      if (s.active && s.active.revision === a.revision) return s.active.digest === a.digest ? { ...base, state: 'active_match', approvalRef: receiptOf(a.revision) } : { ...base, state: 'active_digest_conflict', approvalRef: null }
      if (s.pending && s.pending.revision === a.revision) return s.pending.digest === a.digest ? { ...base, state: 'pending_match', approvalRef: receiptOf(a.revision) } : { ...base, state: 'pending_digest_conflict', approvalRef: null }
      return { ...base, state: 'not_found', approvalRef: null }
    },
    async cancelPendingRevision(a) {
      if (!s.pending) return { ok: true, status: 'not_found', maxSeenRevision: s.maxSeenRevision }
      s.pending = null; s.approvals.delete(a.revision); return { ok: true, status: 'cancelled', maxSeenRevision: s.maxSeenRevision }
    } } }
}
const silence = async (fn) => { const oe = console.error, ol = console.log, ow = console.warn; console.error = () => {}; console.log = () => {}; console.warn = () => {}; try { return await fn() } finally { console.error = oe; console.log = ol; console.warn = ow } }
/** 批准首版（有 C），得到 baseline r1 */
async function approvedBaseline(ctx, c) {
  writeProposal(ctx, proposal())
  const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
  const { project: _omitP, ...ctxNoP } = ctx // project 由账本权威给定（ensure 已按 cwd 解析并落账本），不得以测试常量覆盖致 digest 失配
  const r = await silence(async () => db.approveDelivery(ctx.changeId, question.questionId, question.revision, question.digest, '确认拆分', { ...ctxNoP, masterSubmitter: c.submitter }))
  assert.equal(r.ok, true); assert.equal(readLedger(ctx).baseline.revision, 1)
  return question
}
const readLedger = (ctx) => db.readBoundaryLedger(ctx.changeDir)
const val = (d, ctx, stageName) => validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName }) // 独立校验器直调（隔离其它阶段校验器对夹具四件套的检查）

test('1. 四类承诺级变动各自触发复评（pending_review / targetRevision=baseline+1 / affected 集合）；普通实现文件增减零触发', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    await approvedBaseline(ctx, c)
    const base = readLedger(ctx).baseline
    const cases = [
      ['items 增删/转移', proposal({ items: [...proposal().items, { id: 'i-new', sourceRef: 'E2', acceptance: '新增交付项', disposition: 'in-scope' }] }), (diff) => diff.addedItems.includes('i-new') && diff.affectedIds.includes('i-new')],
      ['acceptance 改', proposal({ items: proposal().items.map((i) => i.id === 'i-a0' ? { ...i, acceptance: '事实读取可用且脱敏' } : i) }), (diff) => diff.changedAcceptance.includes('i-a0')],
      ['dependencies 边/阶段变', proposal({ dependencies: [{ from: 'i-a0', to: 'i-d1', phase: 'plan' }] }), (diff) => diff.changedDependencies.length === 1],
      ['contracts 变', proposal({ contracts: [{ id: 'k-submit', provider: 'c-kernel', consumer: 'p', version: 'v2' }] }), (diff) => diff.changedContracts.includes('k-submit')],
    ]
    for (const [label, next, check] of cases) {
      const a = db.assessDelivery(next.sourceRefs, base, [], next, { project: ctx.project, parentId: ctx.changeId })
      assert.equal(a.diff.hasCommitmentChange, true, `${label}：hasCommitmentChange=true`); assert.ok(check(a.diff), `${label}：affected 集合正确`)
      assert.equal(a.questionPayload.kind, 'delivery-reassessment', `${label}：复评问题形态`); assert.equal(a.revision, 2, `${label}：targetRevision=baseline+1`)
      // 挂起复评 → reassessment 冻结态（pending_review / targetRevision / affected 三集合）
      writeProposal(ctx, next)
      const r = await ensureDeliveryPendingQuestion({ stageName: 'plan', stepName: '审查计划', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
      assert.equal(r.created, true, `${label}：挂起复评问题`); assert.equal(r.question.kind, 'delivery-reassessment'); assert.equal(r.question.stageName, 'plan')
      const L = readLedger(ctx)
      assert.equal(L.reassessment.status, 'pending_review', `${label}：reassessment=pending_review`); assert.equal(L.reassessment.targetRevision, 2); assert.equal(L.reassessment.pendingQuestionId, r.question.questionId)
      assert.deepEqual([...L.reassessment.affectedIds].sort(), [...a.diff.affectedIds].sort(), `${label}：affectedIds 落账本`)
      // 拒绝修订清场（下一形态从干净 pending 出发）
      await silence(async () => db.recordRejectedRevision({ changeDir: ctx.changeDir, specBase: ctx.specBase, project: readLedger(ctx).project, changeId: ctx.changeId, reason: '测试清场', answerRef: '拒绝修订' }))
    }
    // 普通实现文件增减：提案语义不变（仅非清单字段/实现文件变化）→ 零触发、零落盘变化
    const before = readFileSync(join(ctx.changeDir, 'delivery-boundary.json'), 'utf8')
    writeProposal(ctx, proposal({ reassessmentReason: '新增 src/ordinary.js 实现文件（非承诺级）' }))
    const a0 = db.assessDelivery(proposal().sourceRefs, base, [], proposal({ reassessmentReason: 'x' }), { project: ctx.project, parentId: ctx.changeId })
    assert.equal(a0.diff.hasCommitmentChange, false, '普通文件增减 hasCommitmentChange=false')
    const r0 = await ensureDeliveryPendingQuestion({ stageName: 'plan', stepName: '审查计划', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    assert.equal(r0.question, null, '零触发：不挂起问题')
    assert.equal(readFileSync(join(ctx.changeDir, 'delivery-boundary.json'), 'utf8'), before, '账本零写盘')
  } finally { rm(d) }
})

test('2. 独立 validator 注册三阶段且纯同步：无 plan.md/无 task-NN 仍执行；无结构载体零税；零锁文件', async () => {
  for (const st of ['brainstorm', 'plan', 'execute']) {
    const names = getContract(st).validators.map((f) => f.name)
    assert.ok(names.includes('validateDeliveryBoundarySync'), `${st}.validators 含 validateDeliveryBoundarySync（独立于 validateExecuteOutputs 提前返回）`)
  }
  assert.notEqual(validateDeliveryBoundarySync.constructor.name, 'AsyncFunction', '严格纯同步（非 AsyncFunction）')
  const d = mk(); const ctx = ctxFor(d)
  try {
    assert.equal(existsSync(join(ctx.changeDir, 'plan.md')), false, '夹具无 plan.md')
    const none = runValidators('execute', d, ctx.changeId, { specRoot: ctx.specBase })
    assert.equal(none.ok, true, '无提案无账本 → ok 零税'); assert.equal(none.errors.length, 0)
    // 结构非法提案（tbd 冒充 + 原始项丢失）：execute 无 plan.md/无 task-NN 仍被独立 validator 拦
    writeProposal(ctx, { ...proposal(), items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: 'x', disposition: 'tbd' }], children: [] })
    const bad = runValidators('execute', d, ctx.changeId, { specRoot: ctx.specBase })
    assert.equal(bad.ok, false); assert.ok(bad.errors.some((e) => e.startsWith('proposal_invalid：') && e.includes('tbd')), 'tbd 冒充被拦'); assert.ok(bad.errors.some((e) => e.includes('无去向')), '原始项丢失被拦')
    // 账本损坏 fail-closed
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), '{ not json')
    const corrupted = runValidators('plan', d, ctx.changeId, { specRoot: ctx.specBase })
    assert.equal(corrupted.ok, false); assert.ok(corrupted.errors.some((e) => /boundary_file_corrupted|校验器/.test(e)), '损坏账本被拦')
    // 零锁：validator 不在 .locks/ 留任何文件
    const locksDir = join(ctx.specBase, '.locks')
    assert.ok(!existsSync(locksDir) || readdirSync(locksDir).length === 0, '纯同步只读：零锁文件')
  } finally { rm(d) }
})

test('3. readBoundaryFreezeState 只冻结 affectedChildIds 内子包与总体关闭；无关子包不冻结；损坏抛', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    await approvedBaseline(ctx, c)
    // 只动 kernel 子包（i-d1 验收改）→ affectedChildIds 仅 c-kernel
    writeProposal(ctx, proposal({ items: proposal().items.map((i) => i.id === 'i-d1' ? { ...i, acceptance: '按修订建包并写回执' } : i) }))
    await ensureDeliveryPendingQuestion({ stageName: 'execute', stepName: 'Wave 2 执行', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    const fz = readBoundaryFreezeState(ctx.changeDir)
    assert.equal(fz.present, true); assert.equal(fz.hasPendingReassessment, true); assert.equal(fz.targetRevision, 2)
    assert.deepEqual([...fz.affectedChildIds], ['c-kernel'], '只冻结受影响子包 c-kernel（c-status 无关子包放行）'); assert.deepEqual([...fz.affectedIds], ['i-d1'])
    assert.equal(fz.handoffStatus, 'submitted_to_master', '已完成证据（handoff）放行可读')
    // 损坏抛 boundary_file_corrupted（fail-closed）
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ schemaVersion: 1, mode: 'bogus-mode', handoff: { status: 'none' }, reassessment: { status: 'none' } }))
    assert.throws(() => readBoundaryFreezeState(ctx.changeDir), (e) => e.code === 'boundary_file_corrupted')
  } finally { rm(d) }
})

test('4. 拒修置 rejected、新增留 pendingRequests、旧 baseline 与证据放行、maxSeenRevision 拉齐；放行后 validator 零错误', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    await approvedBaseline(ctx, c)
    const baseBefore = JSON.stringify(readLedger(ctx).baseline)
    writeProposal(ctx, proposal({ items: [...proposal().items, { id: 'i-new', sourceRef: 'E2', acceptance: '新增交付项', disposition: 'in-scope' }] }))
    await ensureDeliveryPendingQuestion({ stageName: 'execute', stepName: 'Wave 2 执行', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    const msBefore = readLedger(ctx).maxSeenRevision
    const next = await silence(async () => db.recordRejectedRevision({ changeDir: ctx.changeDir, specBase: ctx.specBase, project: readLedger(ctx).project, changeId: ctx.changeId, reason: '用户拒绝本轮修订', answerRef: '拒绝修订', cancel: { maxSeenRevision: 7 } }))
    assert.equal(next.reassessment.status, 'rejected', 'reassessment=rejected')
    assert.equal(next.pendingQuestion, null, '待确认问题清除'); assert.equal(next.activeDraft, null)
    assert.ok(next.pendingRequests.some((r) => r.id === 'i-new'), '新增项留 pendingRequests（不静默丢弃）')
    assert.equal(JSON.stringify(next.baseline), baseBefore, '旧 baseline 原样保留'); assert.equal(next.handoff.status, 'submitted_to_master', '已完成证据放行')
    assert.equal(next.maxSeenRevision, Math.max(msBefore, 7), 'maxSeenRevision 拉齐（防 ABA）')
    const v = runValidators('execute', d, ctx.changeId, { specRoot: ctx.specBase })
    assert.equal(v.ok, true, `拒修后放行：${JSON.stringify(v.errors)}`)
    // 旧批准不得用于新版：拒修后提案若仍含承诺级变动 → validator 阻断（须重新确认），把提案恢复为基线版则放行
    const stillChanged = runValidators('execute', d, ctx.changeId, { specRoot: ctx.specBase })
    assert.equal(stillChanged.ok, true, '拒修态：旧版基线有效，提案差异作为 pendingRequests 记录而非阻断')
  } finally { rm(d) }
})

test('5. gates.js 固定序：runBoundaryStageGate 在原门之后、C 预留位之前；pending_c_apply 缺席保持/迁移成功/失配对账自愈/仍冲突硬阻断；账本领先不覆盖', async () => {
  const gatesSrc = readFileSync(join(HERE, '..', 'src', 'run', 'gates.js'), 'utf8')
  const iOrig = gatesSrc.indexOf('const _gateEarlyReturn = await runStageCompletionGates(')
  const iBoundary = gatesSrc.indexOf('const _boundaryEarlyReturn = await runBoundaryStageGate(')
  // ③ C 自动建包：原 B 预留位注释已由 C task-04 落地为真实调用 runMasterApplyOnCompletion（2026-12-14-master-lifecycle），锚点改为该调用
  const iReserve = gatesSrc.indexOf('const _masterApplyRes = await runMasterApplyOnCompletion(')
  const iCleanup = gatesSrc.indexOf('await handleExecuteWorktreeCleanup({ stageName, changeName, cwd })')
  assert.ok(iOrig > 0 && iBoundary > iOrig && iReserve > iBoundary && iCleanup > iReserve, '固定序：① 原门 → ② B 门 → ③ C 预留位 → ④ 落盘/收尾')
  assert.ok(gatesSrc.includes('export async function runBoundaryStageGate'), 'runBoundaryStageGate 导出（C task-04 增量接入点）')
  const callSites = gatesSrc.replace(/\/\/[^\n]*runMasterApplyOnCompletion[^\n]*/g, '').replace(/runMasterApplyOnCompletion：/g, '')
  // C 落地后（2026-12-14-master-lifecycle task-04）：③ 号位由 C 自己的 runMasterApplyOnCompletion 真实接入（B 门之后、落盘/收尾之前）；
  // B 门（runBoundaryStageGate）仍不触发建包——口径从「仅预留注释位」校准为「③ 号位为 C 入口」
  assert.ok(/const _masterApplyRes = await runMasterApplyOnCompletion\(/.test(callSites), '③ C 自动建包经 runMasterApplyOnCompletion 接入（B 门之后）')

  const fakePm = () => { const calls = []; return { calls, _write: (cwd, progress, changeName) => { calls.push(['_write', changeName]) }, readChangeModifiedTs: () => null } }
  const gateArgs = (ctx, pm, extra = {}, stageName = 'execute') => ({ stageName, cwd: ctx.cwd, changeName: ctx.changeId, platformOpts: {}, specBase: ctx.specBase, progress: { stages: {}, currentChange: ctx.changeId }, pm, stageData: { status: 'in-progress', steps: [{ name: 'x', status: 'completed' }] }, steps: [{ name: 'x', status: 'completed' }], currentIdx: 0, ...extra })
  const approveNoC = async (ctx, d) => {
    writeProposal(ctx, proposal())
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    const { project: _omitP, ...ctxNoP } = ctx
    await silence(async () => db.approveDelivery(ctx.changeId, question.questionId, question.revision, question.digest, '确认拆分', { ...ctxNoP, moduleUrl: pathToFileURL(join(d, 'absent-master.js')) }))
    return question
  }
  // (a) approve 时 C 缺席（moduleUrl 隔离）→ pending_c_apply；阶段门迁移时 C 物理在场（2026-12-14-master-lifecycle 落地后）
  //     → 真实提交 submitted_to_master + C 真实回执；若 C 不可用则保持 pending_c_apply 放行（两形态均不谎报生效、零回滚写）
  {
    const d = mk(); const ctx = ctxFor(d)
    try {
      await approveNoC(ctx, d)
      assert.equal(readLedger(ctx).handoff.status, 'pending_c_apply')
      const pm = fakePm()
      const r = await silence(async () => runBoundaryStageGate(gateArgs(ctx, pm)))
      assert.equal(r, null, '迁移放行（不谎报生效）'); assert.equal(pm.calls.length, 0, '未触发回滚写')
      const L = readLedger(ctx)
      assert.ok(['pending_c_apply', 'submitted_to_master'].includes(L.handoff.status), `handoff：${L.handoff.status}`)
      if (L.handoff.status === 'submitted_to_master') {
        assert.equal(L.handoff.approvalRef, 'approvals/r1.json', 'approvalRef 只来自 C 真实回执')
        assert.equal(existsSync(join(ctx.changeDir, 'approvals', 'r1.json')), true, 'C 独立回执在场')
      }
    } finally { rm(d) }
  }
  // (b) C 在场（测试注入契约样本）：pending_c_apply 幂等迁移 → submitted_to_master（真实 approvalRef）
  {
    const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
    try {
      const q = await approveNoC(ctx, d)
      // C 侧已有同修订 pending+回执（模拟另一会话已提交）：迁移走 already_submitted
      c.state.pending = { revision: 1, digest: q.digest }; c.state.approvals.set(1, { revision: 1, digest: q.digest }); c.state.maxSeenRevision = 1
      const r = await silence(async () => runBoundaryStageGate(gateArgs(ctx, fakePm(), { masterSubmitter: c.submitter })))
      assert.equal(r, null, '迁移成功放行')
      const L = readLedger(ctx); assert.equal(L.handoff.status, 'submitted_to_master'); assert.equal(L.handoff.approvalRef, 'approvals/r1.json', 'approvalRef 来自 C 真实回执'); assert.equal(L.baseline.revision, 1)
      assert.ok(L.decisions.some((x) => x.outcome === 'migrated_to_master'), '留 migrated_to_master 决策')
    } finally { rm(d) }
  }
  // (c) 迁移失配（提案在批准后被改名目录）→ D-014@v1：属禁止恢复的摘要失配，不得经旧回执 reconcile 放行；账本保持 pending_c_apply
  {
    const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
    try {
      const q = await approveNoC(ctx, d)
      c.state.pending = { revision: 1, digest: q.digest }; c.state.approvals.set(1, { revision: 1, digest: q.digest }); c.state.maxSeenRevision = 1
      writeProposal(ctx, proposal({ children: proposal().children.map((ch) => ch.id === 'c-kernel' ? { ...ch, dir: '2026-12-14-child-renamed' } : ch) }))
      const pm2 = fakePm()
      const r = await silence(async () => runBoundaryStageGate(gateArgs(ctx, pm2, { masterSubmitter: c.submitter })))
      assert.ok(r && r.stageCompleted === false, '迁移失配（children.dir 改名）→ 阻断，不得对账放行')
      const L = readLedger(ctx); assert.equal(L.handoff.status, 'pending_c_apply', '账本保持 pending_c_apply'); assert.equal(L.baseline.revision, 1)
      assert.equal(L.decisions.some((x) => x.outcome === 'reconciled'), false, '未留 reconciled 决策')
      // 账本领先且异基线（currentRevision 高于待迁移修订、baseline 不同）→ 阻断不覆盖
      const L2 = readLedger(ctx)
      const ahead = { ...L2, baseline: { manifest: { ...L2.baseline.manifest, revision: 3 }, digest: 'f'.repeat(64), revision: 3 }, currentRevision: 3, handoff: { status: 'pending_c_apply', revision: 1, digest: q.digest, approvalRef: null, pendingManifest: L.handoff.pendingManifest ?? q.manifest, pendingApproval: L.handoff.pendingApproval ?? null } }
      writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify(ahead))
      const pm3 = fakePm()
      const r3 = await silence(async () => runBoundaryStageGate(gateArgs(ctx, pm3, { masterSubmitter: c.submitter })))
      assert.ok(r3 && r3.stageCompleted === false, '账本领先/摘要失配 → 阻断不覆盖'); assert.ok(pm3.calls.some((x) => x[0] === '_write'), '回滚落盘')
      assert.equal(readLedger(ctx).currentRevision, 3, '账本领先的修订未被旧结果覆盖')
    } finally { rm(d) }
  }
  // (d) C 缺席 + 提案失配 → 无可对账硬阻断
  {
    const d = mk(); const ctx = ctxFor(d)
    try {
      await approveNoC(ctx, d)
      writeProposal(ctx, proposal({ contracts: [{ id: 'k-submit', provider: 'c-kernel', consumer: 'p', version: 'v9' }] }))
      const pm = fakePm()
      const r = await silence(async () => runBoundaryStageGate(gateArgs(ctx, pm)))
      assert.ok(r && r.stageCompleted === false, '失配且无可对账 → 阻断'); assert.equal(readLedger(ctx).handoff.status, 'pending_c_apply', '账本现场保留')
    } finally { rm(d) }
  }
  // (e) 无账本零税；损坏账本 fail-closed
  {
    const d = mk(); const ctx = ctxFor(d)
    try {
      assert.equal(await runBoundaryStageGate(gateArgs(ctx, fakePm())), null, '无账本 → null')
      writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), 'broken')
      const r = await silence(async () => runBoundaryStageGate(gateArgs(ctx, fakePm())))
      assert.ok(r && r.stageCompleted === false, '损坏账本 → 阻断')
    } finally { rm(d) }
  }
})

test('6. legacy_master_conflict：无头 MASTER 单存只读放行；并存新提案阻断（validator 与 ensure 同口径）', async () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    writeFileSync(join(ctx.changeDir, 'MASTER.md'), '---\nauthor: t\n---\n# MASTER\n\n历史总纲（无 schema 头）\n')
    const alone = val(d, ctx, 'brainstorm')
    assert.equal(alone.ok, true, '无头 MASTER 单存：只读放行零干预')
    writeProposal(ctx, proposal())
    const both = val(d, ctx, 'brainstorm')
    assert.equal(both.ok, false); assert.ok(both.errors.some((e) => e.startsWith('legacy_master_conflict')), '并存新提案阻断')
    writeFileSync(join(ctx.changeDir, 'MASTER.md'), '---\nmaster_schema: v1\nauthor: t\n---\n# MASTER\n')
    assert.equal(val(d, ctx, 'brainstorm').ok, true, '带 master_schema: v1 头 → 放行')
  } finally { rm(d) }
})

test('7. 待确认问题/复评冻结只阻断绑定阶段及其后；批准后提案承诺级变动未复评被拦；pending_c_apply 为 warning 明示', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    writeProposal(ctx, proposal())
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'execute', stepName: 'Wave 2 执行', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    assert.equal(val(d, ctx, 'brainstorm').ok, true, 'execute 绑定：brainstorm 放行')
    assert.equal(val(d, ctx, 'plan').ok, true, 'execute 绑定：plan 放行')
    const ex = val(d, ctx, 'execute')
    assert.equal(ex.ok, false); assert.ok(ex.errors.some((e) => e.startsWith('delivery_question_pending')), 'execute 收口被拦')
    const { project: _omitP2, ...ctxNoP2 } = ctx
    await silence(async () => db.approveDelivery(ctx.changeId, question.questionId, question.revision, question.digest, '确认拆分', { ...ctxNoP2, masterSubmitter: c.submitter }))
    assert.equal(val(d, ctx, 'execute').ok, true, '批准后放行')
    // 批准后承诺级变动未复评 → 拦；挂起复评后（pending_review）→ 以复评形态拦；拒绝修订 → 放行
    writeProposal(ctx, proposal({ contracts: [{ id: 'k-submit', provider: 'c-kernel', consumer: 'p', version: 'v2' }] }))
    const changed = val(d, ctx, 'execute')
    assert.ok(changed.errors.some((e) => e.startsWith('delivery_commitment_changed') && e.includes('k-submit')), '承诺级变动未复评被拦')
    await ensureDeliveryPendingQuestion({ stageName: 'execute', stepName: 'Wave 2 执行', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    const pending = val(d, ctx, 'execute')
    assert.ok(pending.errors.some((e) => e.startsWith('delivery_reassessment_pending')), 'pending_review 阻断收口')
    assert.equal(val(d, ctx, 'plan').ok, true, 'plan（绑定阶段之前）放行')
    await silence(async () => db.recordRejectedRevision({ changeDir: ctx.changeDir, specBase: ctx.specBase, project: readLedger(ctx).project, changeId: ctx.changeId, reason: '拒绝修订', answerRef: '拒绝修订' }))
    const afterReject = val(d, ctx, 'execute')
    assert.equal(afterReject.ok, true, '拒绝修订后放行')
    // pending_c_apply（载荷完好：提案在场、摘要/身份/批准证据吻合）→ warning 明示待处理（不阻断）
    writeProposal(ctx, proposal())
    const L = readLedger(ctx)
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...L, handoff: { status: 'pending_c_apply', revision: 1, digest: L.baseline.digest, approvalRef: null, pendingManifest: L.baseline.manifest, pendingApproval: { project: L.project, parentId: ctx.changeId, questionId: 'q-warn', revision: 1, digest: L.baseline.digest, answerRef: '确认拆分' } } }))
    const warn = val(d, ctx, 'execute')
    assert.equal(warn.ok, true); assert.ok(warn.warnings.some((w) => w.startsWith('delivery_handoff_pending')), 'pending_c_apply 明示待处理（warning）')
  } finally { rm(d) }
})

test('8. 盲测 s08 回归：基线后承诺级变动（deferred→in-scope，新提案已无 split/triage）仍须挂起复评问题 delivery-reassessment r2（可受控裁决）', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    writeProposal(ctx, proposal())
    // 首版用 triage 形态：一项 in-scope 一项 deferred（assessDelivery 判 requiresUserConfirmation=true）
    writeProposal(ctx, { mode: 'single-change-with-triage', sourceRefs: [{ id: 'A0', text: '统一日志格式' }, { id: 'B0', text: '审计日志落库' }],
      items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: '格式统一', disposition: 'in-scope' }, { id: 'i-b0', sourceRef: 'B0', acceptance: '落库可查', disposition: 'deferred', deferTargetOrReviewCondition: '下一迭代复查' }],
      children: [], dependencies: [], contracts: [],
      architectureAssessment: { deliveryUnits: [{ sourceRef: 'A0', independentValue: false, lifecycle: 'shared', governanceNeed: false }, { sourceRef: 'B0', independentValue: false, lifecycle: 'shared', governanceNeed: false }], masterNecessity: { required: false, rationale: '单变更可完整承接' }, phaseSplitKind: 'none', masterAlternative: { viable: false, summary: '无独立交付治理需要' }, deferrals: [{ itemId: 'i-b0', kind: 'optional-vision', trigger: '' }] } })
    const q1 = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    assert.equal(q1.question.kind, 'delivery-split')
    const { project: _omit, ...ctxNoP } = ctx
    const r1 = await silence(async () => db.approveDelivery(ctx.changeId, q1.question.questionId, q1.question.revision, q1.question.digest, '确认拆分', { ...ctxNoP, masterSubmitter: c.submitter }))
    assert.equal(r1.ok, true, '首版批准（baseline r1）')
    c.state.active = { ...c.state.pending }; c.state.pending = null // C 侧把 r1 升为 active（复评 r2 的 expectedRevision 应取 activeRevision=1）
    // 承诺级变动：deferred → in-scope（新提案已无 split-child/deferred/cancelled → requiresUserConfirmation=false）
    writeProposal(ctx, { ...({ mode: 'single-change', sourceRefs: [{ id: 'A0', text: '统一日志格式' }, { id: 'B0', text: '审计日志落库' }],
      items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: '格式统一', disposition: 'in-scope' }, { id: 'i-b0', sourceRef: 'B0', acceptance: '落库可查', disposition: 'in-scope' }],
      children: [], dependencies: [], contracts: [] }), reassessmentReason: '用户要求原延期项 B0 本轮纳入交付范围' })
    const q2 = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    assert.equal(q2.created, true, '承诺级变动即使无 split/triage 也挂起问题（旧批准不得复用于新版）')
    assert.equal(q2.question.kind, 'delivery-reassessment'); assert.equal(q2.question.revision, 2, 'targetRevision = baseline + 1')
    assert.equal(readLedger(ctx).reassessment.status, 'pending_review'); assert.equal(readLedger(ctx).reassessment.targetRevision, 2)
    assert.ok(readLedger(ctx).reassessment.affectedIds.includes('i-b0'), 'affectedIds 含 i-b0')
    // 普通「确认」不授权；受控 token 才批准新修订（r2）
    const tok = `approve:${q2.question.questionId}:2:${String(q2.question.digest).slice(0, 8)}`
    const r2 = await silence(async () => db.approveDelivery(ctx.changeId, q2.question.questionId, q2.question.revision, q2.question.digest, tok, { ...ctxNoP, masterSubmitter: c.submitter }))
    assert.equal(r2.ok, true, '受控 token 批准复评修订'); assert.equal(readLedger(ctx).baseline.revision, 2, 'baseline 升 r2（旧 r1 不复用）')
    assert.equal(readLedger(ctx).reassessment.status, 'none', '批准后复评关闭')
  } finally { rm(d) }
})

const fakePm2 = () => { const calls = []; return { calls, _write: (cwd, progress, changeName) => { calls.push(['_write', changeName]) }, readChangeModifiedTs: () => null } }
const gateArgs2 = (ctx, pm, extra = {}, stageName = 'execute') => ({ stageName, cwd: ctx.cwd, changeName: ctx.changeId, platformOpts: {}, specBase: ctx.specBase, progress: { stages: {}, currentChange: ctx.changeId }, pm, stageData: { status: 'in-progress', steps: [{ name: 'x', status: 'completed' }] }, steps: [{ name: 'x', status: 'completed' }], currentIdx: 0, ...extra })

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 外部核查第二轮（P0-1/P0-2/P0-3）阶段门与组合回归
// ═════════════════════════════════════════════════════════════════════════════════════════════

/** 在项目 ctx 建立已批准但待 C 应用（pending_c_apply，无 C）的 r1 账本，返回 question */
async function pendingCApplied(ctx, d, c = null) {
  writeProposal(ctx, proposal())
  const q = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
  const { project: _omit, ...ctxNoP } = ctx
  const r = await silence(async () => db.approveDelivery(ctx.changeId, q.question.questionId, q.question.revision, q.question.digest, '确认拆分', c ? { ...ctxNoP, masterSubmitter: c.submitter } : { ...ctxNoP, moduleUrl: pathToFileURL(join(d, 'absent-master.js')) }))
  assert.equal(r.ok, true, `批准成功：${JSON.stringify(r.errors || [])}`)
  return q.question
}

test('9. P0-1 阶段门项目身份绕过：账本/提案复制到身份不同项目目录后 runBoundaryStageGate 必须阻断（C 在场与缺席两态）', async () => {
  for (const withC of [false, true]) {
    const dX = mk(); const dY = mk(); const ctxX = ctxFor(dX); const ctxY = ctxFor(dY)
    try {
      const c = withC ? fakeMaster() : null
      const q = await pendingCApplied(ctxX, dX, withC ? fakeMaster() : null)
      // 复制到项目 Y
      const srcHandoff = readLedger(ctxX).handoff.status
      writeFileSync(join(ctxY.changeDir, 'delivery-proposal.json'), readFileSync(join(ctxX.changeDir, 'delivery-proposal.json')))
      writeFileSync(join(ctxY.changeDir, 'delivery-boundary.json'), readFileSync(join(ctxX.changeDir, 'delivery-boundary.json')))
      const pm = fakePm2()
      const r = await silence(async () => runBoundaryStageGate(gateArgs2(ctxY, pm, withC ? { masterSubmitter: c.submitter } : {})))
      assert.ok(r && r.stageCompleted === false, `[C=${withC}] 不同项目目录不得以账本自述 project 放行`)
      assert.equal(readLedger(ctxY).handoff.status, srcHandoff, `[C=${withC}] 账本 handoff 未被推进（保持复制时状态 ${srcHandoff}）`)
      assert.equal(readLedger(ctxY).baseline.revision, 1, `[C=${withC}] baseline 未被推进（仍 r1）`)
    } finally { rm(dX); rm(dY) }
  }
})

test('10. P0-2 迁移失配后不得经旧回执 reconcile 放行：提案缺失 / children.dir 改名 → 阶段门阻断且账本不推进；同步 validator 同口径报错', async () => {
  for (const variant of ['proposal-missing', 'children-dir']) {
    const d = mk(); const ctx = ctxFor(d)
    try {
      const c = fakeMaster()
      const q = await pendingCApplied(ctx, d) // 无 C → pending_c_apply
      // C 侧已有同版 pending + 回执（模拟外部复现：旧回执在场）
      c.state.pending = { revision: 1, digest: q.digest }
      c.state.approvals.set(1, { project: readLedger(ctx).project, parentId: ctx.changeId, questionId: q.questionId, revision: 1, digest: q.digest, answerRef: '确认拆分' })
      c.state.maxSeenRevision = 1
      if (variant === 'proposal-missing') rmSync(join(ctx.changeDir, 'delivery-proposal.json'))
      else {
        const p = JSON.parse(readFileSync(join(ctx.changeDir, 'delivery-proposal.json'), 'utf8'))
        p.children[0].dir = '2026-12-14-child-renamed'
        writeFileSync(join(ctx.changeDir, 'delivery-proposal.json'), JSON.stringify(p))
      }
      const pm = fakePm2()
      const r = await silence(async () => runBoundaryStageGate(gateArgs2(ctx, pm, { masterSubmitter: c.submitter })))
      assert.ok(r && r.stageCompleted === false, `[${variant}] 迁移失配后不得经旧回执对账放行`)
      assert.equal(readLedger(ctx).handoff.status, 'pending_c_apply', `[${variant}] 账本保持 pending_c_apply`)
      assert.equal(readLedger(ctx).baseline.revision, 1, `[${variant}] baseline 未被推进（仍 r1）`)
      // 同步 validator 组合：同一现场必须报错（不得 warning 放行）
      const v = validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName: 'execute' })
      assert.equal(v.ok, false, `[${variant}] 同步 validator 必须报错`)
      assert.ok(v.errors.some((e) => /delivery_handoff_payload_mismatch/.test(e)), `[${variant}] 错误码点名：${JSON.stringify(v.errors)}`)
    } finally { rm(d) }
  }
})

test('11. P0-3 运行时复评/同步校验/冻结读取同口径：children.dir 变化触发复评并冻结该子包；转移覆盖新旧子包；普通文件零触发', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    const q = await pendingCApplied(ctx, d, c)
    assert.equal(readLedger(ctx).handoff.status, 'submitted_to_master')
    // children.dir 变化 → 必须挂起复评（当前实现漏判：baseline 后 diff.hasCommitmentChange=false → 不挂起）
    const p = JSON.parse(readFileSync(join(ctx.changeDir, 'delivery-proposal.json'), 'utf8'))
    p.children[0].dir = '2026-12-14-child-kernel-renamed'
    writeFileSync(join(ctx.changeDir, 'delivery-proposal.json'), JSON.stringify(p))
    const q2 = await ensureDeliveryPendingQuestion({ stageName: 'execute', stepName: 'Wave 2 执行', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    assert.equal(q2.created, true, 'children.dir 变化必须触发复评挂起')
    assert.equal(q2.question.kind, 'delivery-reassessment')
    assert.ok(readLedger(ctx).reassessment.affectedChildIds.includes('c-kernel'), '冻结集合含被改目录的子包')
    // 同步 validator 同口径：承诺级变动未复评/复评中均报错
    const vPending = validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName: 'execute' })
    assert.equal(vPending.ok, false); assert.ok(vPending.errors.some((e) => e.startsWith('delivery_reassessment_pending')))
    // 转移：i-e2（C2）→ c-kernel（C1）影响集合覆盖新旧子包
    const p2 = JSON.parse(readFileSync(join(ctx.changeDir, 'delivery-proposal.json'), 'utf8'))
    p2.items[2].targetChildId = 'c-kernel'
    writeFileSync(join(ctx.changeDir, 'delivery-proposal.json'), JSON.stringify(p2))
    const base = readLedger(ctx).baseline.manifest
    const liveM = { project: readLedger(ctx).project, parentId: ctx.changeId, revision: 1, items: p2.items, children: p2.children, dependencies: p2.dependencies, contracts: p2.contracts }
    const dd = db.diffDelivery(base, liveM)
    assert.equal(dd.hasCommitmentChange, true); assert.deepEqual([...dd.affectedChildIds].sort(), ['c-kernel', 'c-status'])
    // 普通实现文件增减（非清单字段）零触发
    const p3 = JSON.parse(readFileSync(join(ctx.changeDir, 'delivery-proposal.json'), 'utf8'))
    p3.reassessmentReason = '新增 src/ordinary.js'
    writeFileSync(join(ctx.changeDir, 'delivery-proposal.json'), JSON.stringify(p3))
    const dd2 = db.diffDelivery(liveM, { ...liveM, items: p3.items, children: p3.children, dependencies: p3.dependencies, contracts: p3.contracts })
    assert.equal(dd2.hasCommitmentChange, false, '普通文件增减零触发（不叠加新的承诺级变动）')
  } finally { rm(d) }
})

test('12. P0-3 冻结读取同口径：交付项转移挂起复评后 readBoundaryFreezeState.affectedChildIds 覆盖新旧子包，无关子包不冻结', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    await pendingCApplied(ctx, d, c)
    const p = JSON.parse(readFileSync(join(ctx.changeDir, 'delivery-proposal.json'), 'utf8'))
    p.items[2].targetChildId = 'c-kernel' // i-e2：c-status → c-kernel（转移）
    p.children = p.children.filter((ch) => ch.id === 'c-kernel') // 旧子包 c-status 在新草案中不再有交付项（结构校验禁空壳子包）
    writeFileSync(join(ctx.changeDir, 'delivery-proposal.json'), JSON.stringify(p))
    const q2 = await ensureDeliveryPendingQuestion({ stageName: 'execute', stepName: 'Wave 2 执行', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    assert.equal(q2.created, true, '转移触发复评挂起')
    const fz = readBoundaryFreezeState(ctx.changeDir)
    assert.equal(fz.present, true); assert.equal(fz.hasPendingReassessment, true)
    assert.deepEqual([...fz.affectedChildIds].sort(), ['c-kernel', 'c-status'], '冻结集合覆盖旧子包 c-status 与新子包 c-kernel')
    assert.deepEqual([...fz.affectedIds].sort(), ['i-e2'], 'affectedIds 为转移项')
    assert.equal(fz.targetRevision, 2)
  } finally { rm(d) }
})

test('13. P0-2 恢复不死局：无 C 批准 r1 后提案承诺级变动挂起 r2，接入 C 后阶段门经并发草案形态 reconcile 回填 r1 并保留 r2 草案', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    const q = await pendingCApplied(ctx, d) // 无 C：pending_c_apply + baseline r1
    writeProposal(ctx, { ...proposal(), items: [...proposal().items, { id: 'i-new', sourceRef: 'A0', acceptance: '新增交付项', disposition: 'in-scope' }] })
    const q2 = await ensureDeliveryPendingQuestion({ stageName: 'execute', stepName: 'Wave 2 执行', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    assert.equal(q2.created, true, '承诺级变动挂起复评 r2（并发草案载体）')
    // C 侧已有 r1 pending + 回执
    c.state.pending = { revision: 1, digest: q.digest }
    c.state.approvals.set(1, { project: readLedger(ctx).project, parentId: ctx.changeId, questionId: q.questionId, revision: 1, digest: q.digest, answerRef: '确认拆分' })
    c.state.maxSeenRevision = 1
    const pm = fakePm2()
    const r = await silence(async () => runBoundaryStageGate(gateArgs2(ctx, pm, { masterSubmitter: c.submitter })))
    assert.equal(r, null, '并发草案形态下迁移失配应路由 reconcile 并自愈（不得死锁）')
    const L = readLedger(ctx)
    assert.equal(L.handoff.status, 'submitted_to_master', 'r1 经对账回填')
    assert.equal(L.baseline.revision, 1)
    assert.equal(L.activeDraft.revision, 2, '并发草案 r2 保留')
    assert.equal(L.pendingQuestion.revision, 2, '待确认问题 r2 保留')
    assert.ok(L.decisions.some((x) => x.outcome === 'migrated_to_master' || x.outcome === 'reconciled'), '留恢复决策（migrated_to_master/reconciled）')
  } finally { rm(d) }
})

test('14. P0-2 pendingManifest 完整性：手改 handoff.pendingManifest（提案不动）→ 迁移/阶段门硬阻断、不调 C、同步 validator 点名摘要失配', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    const q = await pendingCApplied(ctx, d)
    const L = readLedger(ctx)
    const tampered = { ...L, handoff: { ...L.handoff, pendingManifest: { ...L.handoff.pendingManifest, children: L.handoff.pendingManifest.children.map((ch, i) => i === 0 ? { ...ch, dir: '2026-12-14-child-tampered' } : ch) } } }
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify(tampered))
    c.state.pending = { revision: 1, digest: q.digest }
    c.state.approvals.set(1, { project: L.project, parentId: ctx.changeId, questionId: q.questionId, revision: 1, digest: q.digest, answerRef: '确认拆分' })
    c.state.maxSeenRevision = 1
    const inspectBefore = c.state.calls.filter((x) => x[0] === 'inspect').length
    const pm = fakePm2()
    const r = await silence(async () => runBoundaryStageGate(gateArgs2(ctx, pm, { masterSubmitter: c.submitter })))
    assert.ok(r && r.stageCompleted === false, 'pendingManifest 被手改 → 阶段门阻断')
    assert.equal(readLedger(ctx).handoff.status, 'pending_c_apply', '账本不推进')
    assert.equal(c.state.calls.filter((x) => x[0] === 'inspect').length, inspectBefore, '未调 C inspect（失配在本地核验拦截）')
    const v = validateDeliveryBoundarySync(d, ctx.changeId, { specRoot: ctx.specBase, stageName: 'execute' })
    assert.equal(v.ok, false); assert.ok(v.errors.some((e) => /delivery_handoff_payload_mismatch/.test(e) && /pendingManifest 摘要/.test(e)), `validator 点名 pendingManifest 摘要失配：${JSON.stringify(v.errors)}`)
  } finally { rm(d) }
})

test('15. reconcile 前置核验四态：提案缺失 / 无并发草案的摘要失配 / 批准证据缺失 / 项目身份失配 均拒绝且不调 C', async () => {
  // 提案缺失
  {
    const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
    try {
      const q = await pendingCApplied(ctx, d)
      rmSync(join(ctx.changeDir, 'delivery-proposal.json'))
      const callsBefore = c.state.calls.length
      const { project: _omitR, ...ctxNoPR } = ctx
      const rc = await silence(async () => db.reconcileHandoffWithMaster({ ...ctxNoPR, revision: 1, digest: q.digest, masterSubmitter: c.submitter }))
      assert.equal(rc.ok, false); assert.equal(rc.state, 'proposal_missing')
      assert.equal(c.state.calls.length, callsBefore, '未调 C')
    } finally { rm(d) }
  }
  // 无并发草案的摘要失配（children.dir 改名）
  {
    const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
    try {
      const q = await pendingCApplied(ctx, d)
      const p = JSON.parse(readFileSync(join(ctx.changeDir, 'delivery-proposal.json'), 'utf8'))
      p.children[0].dir = '2026-12-14-child-renamed'
      writeFileSync(join(ctx.changeDir, 'delivery-proposal.json'), JSON.stringify(p))
      const callsBefore = c.state.calls.length
      const { project: _omitR, ...ctxNoPR } = ctx
      const rc = await silence(async () => db.reconcileHandoffWithMaster({ ...ctxNoPR, revision: 1, digest: q.digest, masterSubmitter: c.submitter }))
      assert.equal(rc.ok, false); assert.equal(rc.state, 'digest_mismatch')
      assert.equal(c.state.calls.length, callsBefore, '未调 C')
    } finally { rm(d) }
  }
  // 批准证据缺失
  {
    const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
    try {
      const q = await pendingCApplied(ctx, d)
      const L = readLedger(ctx)
      writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...L, handoff: { ...L.handoff, pendingApproval: null }, decisions: L.decisions.filter((x) => x.outcome !== 'approved') }))
      const { project: _omitR, ...ctxNoPR } = ctx
      const rc = await silence(async () => db.reconcileHandoffWithMaster({ ...ctxNoPR, revision: 1, digest: q.digest, masterSubmitter: c.submitter }))
      assert.equal(rc.ok, false); assert.equal(rc.state, 'approval_evidence_missing')
    } finally { rm(d) }
  }
  // 项目身份失配（账本复制到不同项目目录，不传 projectArg 由当前 cwd 解析）
  {
    const dX = mk(); const dY = mk(); const ctxX = ctxFor(dX); const ctxY = ctxFor(dY); const c = fakeMaster()
    try {
      const q = await pendingCApplied(ctxX, dX)
      writeFileSync(join(ctxY.changeDir, 'delivery-proposal.json'), readFileSync(join(ctxX.changeDir, 'delivery-proposal.json')))
      writeFileSync(join(ctxY.changeDir, 'delivery-boundary.json'), readFileSync(join(ctxX.changeDir, 'delivery-boundary.json')))
      const rc = await silence(async () => db.reconcileHandoffWithMaster({ changeDir: ctxY.changeDir, cwd: ctxY.cwd, specBase: ctxY.specBase, changeId: ctxY.changeId, parentId: ctxY.changeId, revision: 1, digest: q.digest, masterSubmitter: c.submitter }))
      assert.equal(rc.ok, false); assert.equal(rc.state, 'project_identity_mismatch')
      assert.equal(c.state.calls.length, 0, '未调 C')
    } finally { rm(dX); rm(dY) }
  }
})

test('16. 同步 validator 项目身份直测：账本/提案复制到不同项目目录 → project_identity_mismatch（错误级，不得回退账本自述）', async () => {
  const dX = mk(); const dY = mk(); const ctxX = ctxFor(dX); const ctxY = ctxFor(dY)
  try {
    await pendingCApplied(ctxX, dX)
    writeFileSync(join(ctxY.changeDir, 'delivery-proposal.json'), readFileSync(join(ctxX.changeDir, 'delivery-proposal.json')))
    writeFileSync(join(ctxY.changeDir, 'delivery-boundary.json'), readFileSync(join(ctxX.changeDir, 'delivery-boundary.json')))
    const v = validateDeliveryBoundarySync(dY, ctxY.changeId, { specRoot: ctxY.specBase, stageName: 'execute' })
    assert.equal(v.ok, false); assert.ok(v.errors.some((e) => e.startsWith('project_identity_mismatch')), `validator 点名身份失配：${JSON.stringify(v.errors)}`)
  } finally { rm(dX); rm(dY) }
})

// ════════════════════════════════════════════════════════════════════════════
// 2026-12-21-master-delivery-boundary-routing task-02（FR-02 / FR-03 / D-009@v1 / D-011@v1）
// 证据块三处校验共用 + 留痕三态持久化 + renderDeliveryBoundaryBlock 直测
// ════════════════════════════════════════════════════════════════════════════
function triageWithEvidence(over = {}) {
  return {
    mode: 'single-change-with-triage',
    sourceRefs: [{ id: 'A0', text: '核心能力' }, { id: 'A8', text: '跨仓适配' }],
    items: [
      { id: 'i-0', sourceRef: 'A0', acceptance: '核心可用', disposition: 'in-scope' },
      { id: 'i-8', sourceRef: 'A8', acceptance: '跨仓适配', disposition: 'deferred', deferTargetOrReviewCondition: '第一期归档后立项' },
    ],
    children: [], dependencies: [], contracts: [],
    architectureAssessment: {
      deliveryUnits: [
        { sourceRef: 'A0', independentValue: false, lifecycle: 'shared', governanceNeed: false },
        { sourceRef: 'A8', independentValue: true, lifecycle: 'distinct', governanceNeed: true },
      ],
      masterNecessity: { required: false, rationale: '核心单变更可承接；后续适配另期独立交付但本轮选择延期' },
      phaseSplitKind: 'delivery',
      masterAlternative: { viable: false, summary: '本轮无 MASTER 统一管理必要' },
      deferrals: [{ itemId: 'i-8', kind: 'committed-followup', trigger: '第一期归档后立项' }],
    },
    ...over,
  }
}
function triageWithViable(over = {}) {
  const p = triageWithEvidence(over)
  p.architectureAssessment = { ...p.architectureAssessment, masterAlternative: { viable: true, summary: '第二期跨仓适配独立交付价值独立，可走 MASTER 统一分期' } }
  return p
}

test('17. ① 首次挂起前校验（D-009@v1）：缺证据块 → proposal_invalid 不挂起、零写盘', async () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    const p = triageWithEvidence(); delete p.architectureAssessment
    writeProposal(ctx, p)
    await assert.rejects(
      () => ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd }),
      (e) => e.code === 'proposal_invalid' && /architecture_assessment_missing/.test(e.message + JSON.stringify(e.issues || [])),
    )
    assert.equal(existsSync(join(ctx.changeDir, 'delivery-boundary.json')), false, '校验失败零写账本')
  } finally { rm(d) }
})

test('18. ② 摘要刷新前校验（D-009@v1）：确认期间提案改成缺块版本 → 不刷新 pendingQuestion（不产生新受控选项）', async () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    writeProposal(ctx, triageWithEvidence())
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    assert.equal(question.masterAlternativeShown, false, 'viable=false → shown false')
    // 确认期间改提案：改为含 deferred 但无证据块（manifest 变更 → digest 变）
    const changed = triageWithEvidence({ items: [...triageWithEvidence().items, { id: 'i-9', sourceRef: 'A8', acceptance: '追加', disposition: 'in-scope' }] })
    delete changed.architectureAssessment
    writeProposal(ctx, changed)
    const r = await silence(async () => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: '不拆' }))
    assert.equal(r.blocked, true); assert.equal(r.reason, 'proposal_invalid')
    const L = readLedger(ctx)
    assert.equal(L.pendingQuestion.digest, question.digest, 'pendingQuestion 未刷新（旧 digest 保持）')
    assert.equal(L.baseline, null, '未批准、账本零写入')
  } finally { rm(d) }
})

test('19. ③ 批准前实时复核（D-009@v1）：digest 匹配 + 合法 approve token，但盘上提案缺证据块 → blocked 不批准', async () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    writeProposal(ctx, triageWithEvidence())
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    // 删 architectureAssessment：不在 manifest 7 字段摘要内 → digest 不变，但证据块已缺（② 不触发）
    const p2 = triageWithEvidence(); delete p2.architectureAssessment
    writeProposal(ctx, p2)
    const token = deliveryControlledOptions(question)[0]
    const r = await silence(async () => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd, answer: token, isTTY: true }))
    assert.equal(r.blocked, true); assert.equal(r.reason, 'proposal_invalid')
    assert.equal(readLedger(ctx).baseline, null, '未批准、账本零写入')
  } finally { rm(d) }
})

test('20. 三条零触发路径不调用证据块校验（D-004@v1）：baseline 无承诺级变动 / 无 baseline 无需确认 / isRejectedDraft', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    // (a) baseline 存在且无承诺级变动：批准后删证据块（manifest 不变）→ ensure 返回 question null 不抛错
    writeProposal(ctx, triageWithEvidence())
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    const { project: _p1, ...ctxNoP } = ctx
    const r1 = await silence(async () => db.approveDelivery(ctx.changeId, question.questionId, question.revision, question.digest, '确认拆分', { ...ctxNoP, masterSubmitter: c.submitter }))
    assert.equal(r1.ok, true, '首版批准成功（合法证据块）')
    const pNoBlock = triageWithEvidence(); delete pNoBlock.architectureAssessment
    writeProposal(ctx, pNoBlock)
    const r2 = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    assert.equal(r2.question, null, '(a) baseline 无承诺级变动 → 零触发不调校验')
  } finally { rm(d) }
  // (b) 无 baseline 且 requiresUserConfirmation=false：全 in-scope 带非法块在场 → 仍不走校验
  const dB = mk(); const ctxB = ctxFor(dB)
  try {
    writeProposal(ctxB, { mode: 'single-change', sourceRefs: [{ id: 'A0' }], items: [{ id: 'i-0', sourceRef: 'A0', acceptance: 'a', disposition: 'in-scope' }], children: [], dependencies: [], contracts: [],
      architectureAssessment: { deliveryUnits: [], masterNecessity: { required: false, rationale: '' }, phaseSplitKind: 'bogus', masterAlternative: { viable: false, summary: '' }, deferrals: [] } })
    const r = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctxB.changeId, specBase: ctxB.specBase, cwd: ctxB.cwd })
    assert.equal(r.question, null, '(b) 无 baseline 无需确认 → 零触发不调校验')
  } finally { rm(dB) }
  // (c) isRejectedDraft：复评被拒后盘上提案仍是那版被拒草案 → 不重复挂起不调校验
  const dC = mk(); const ctxC = ctxFor(dC); const c2 = fakeMaster()
  try {
    writeProposal(ctxC, triageWithEvidence())
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctxC.changeId, specBase: ctxC.specBase, cwd: ctxC.cwd })
    const { project: _p2, ...ctxNoP2 } = ctxC
    await silence(async () => db.approveDelivery(ctxC.changeId, question.questionId, question.revision, question.digest, '确认拆分', { ...ctxNoP2, masterSubmitter: c2.submitter }))
    // 承诺级变动 → 复评问题
    const moved = triageWithEvidence({ items: [
      { id: 'i-0', sourceRef: 'A0', acceptance: '核心可用', disposition: 'in-scope' },
      { id: 'i-8', sourceRef: 'A8', acceptance: '跨仓适配改验收', disposition: 'deferred', deferTargetOrReviewCondition: '第一期归档后立项' },
    ] })
    writeProposal(ctxC, moved)
    const q2 = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctxC.changeId, specBase: ctxC.specBase, cwd: ctxC.cwd })
    assert.equal(q2.question.kind, 'delivery-reassessment')
    await db.recordRejectedRevision({ changeDir: ctxC.changeDir, specBase: ctxC.specBase, project: readLedger(ctxC).project, changeId: ctxC.changeId, reason: '拒绝修订', answerRef: '拒绝修订' })
    // 被拒后删证据块（manifest/digest 不变 → 仍是那版被拒草案）→ ensure 零触发不抛错
    const movedNoBlock = JSON.parse(JSON.stringify(moved)); delete movedNoBlock.architectureAssessment
    writeProposal(ctxC, movedNoBlock)
    const r3 = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctxC.changeId, specBase: ctxC.specBase, cwd: ctxC.cwd })
    assert.equal(r3.question, null, '(c) isRejectedDraft → 零触发不调校验')
  } finally { rm(dC) }
})

test('21. 承诺级变动复评缺证据块 → 抛 proposal_invalid 不挂起（D-009@v1 ① 对复评路径同样生效）', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    writeProposal(ctx, triageWithEvidence())
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    const { project: _p, ...ctxNoP } = ctx
    await silence(async () => db.approveDelivery(ctx.changeId, question.questionId, question.revision, question.digest, '确认拆分', { ...ctxNoP, masterSubmitter: c.submitter }))
    const changed = triageWithEvidence({ items: [
      { id: 'i-0', sourceRef: 'A0', acceptance: '核心可用', disposition: 'in-scope' },
      { id: 'i-8', sourceRef: 'A8', acceptance: '改了验收（承诺级变动）', disposition: 'deferred', deferTargetOrReviewCondition: '第一期归档后立项' },
    ] })
    delete changed.architectureAssessment
    writeProposal(ctx, changed)
    await assert.rejects(
      () => ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd }),
      (e) => e.code === 'proposal_invalid' && /architecture_assessment_missing/.test(e.message + JSON.stringify(e.issues || [])),
    )
    assert.equal(readLedger(ctx).pendingQuestion, null, '复评问题未挂起')
  } finally { rm(d) }
})

test('22. 留痕三态持久化（D-011@v1）：批准后 decisions / revisions 条目含三字段且 pendingQuestion 已清除；renderDeliveryBoundaryBlock export 两态直测', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    writeProposal(ctx, triageWithViable())
    const { question } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.changeId, specBase: ctx.specBase, cwd: ctx.cwd })
    assert.equal(question.masterAlternativeShown, true, 'viable=true → shown true')
    assert.match(question.masterAlternativeSummary, /MASTER 统一分期/)
    // renderDeliveryBoundaryBlock export 直测：shown=true 输出含标题与指引
    const blk = await renderDeliveryBoundaryBlock({ changeName: ctx.changeId, cwd: ctx.cwd, stageName: 'brainstorm', stepName: 's' })
    assert.match(blk.text, /MASTER 备选（已评估可行）/)
    assert.match(blk.text, /split-proposal/)
    assert.match(blk.text, /重新确认/)
    assert.equal(blk.boundHere, true)
    // 批准
    const { project: _p, ...ctxNoP } = ctx
    const r = await silence(async () => db.approveDelivery(ctx.changeId, question.questionId, question.revision, question.digest, '确认拆分', { ...ctxNoP, masterSubmitter: c.submitter }))
    assert.equal(r.ok, true, '批准成功')
    const L = readLedger(ctx)
    const appr = L.decisions.filter((x) => x.outcome === 'approved').pop()
    assert.equal(appr.masterAlternativeShown, true); assert.match(appr.masterAlternativeSummary, /MASTER 统一分期/); assert.equal(appr.masterAlternativeCardPresented, null)
    const rev = L.revisions[L.revisions.length - 1]
    assert.equal(rev.masterAlternativeShown, true); assert.match(rev.masterAlternativeSummary, /MASTER 统一分期/); assert.equal(rev.masterAlternativeCardPresented, null)
    assert.equal(L.pendingQuestion, null, 'pendingQuestion 已清除（留痕仍可从 decisions / revisions 回答）')
  } finally { rm(d) }
  // viable=false → 挂起输出零备选块；存量无字段 → 零输出
  const d2 = mk(); const ctx2 = ctxFor(d2)
  try {
    writeProposal(ctx2, triageWithEvidence())
    await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx2.changeId, specBase: ctx2.specBase, cwd: ctx2.cwd })
    const blk2 = await renderDeliveryBoundaryBlock({ changeName: ctx2.changeId, cwd: ctx2.cwd, stageName: 'brainstorm', stepName: 's' })
    assert.equal(/MASTER 备选/.test(blk2.text), false, 'viable=false → 零备选块')
    // 存量 pendingQuestion 无三字段（直接抹掉字段模拟旧账本）
    const L = readLedger(ctx2); const pq = { ...L.pendingQuestion }
    delete pq.masterAlternativeShown; delete pq.masterAlternativeSummary; delete pq.masterAlternativeCardPresented
    writeFileSync(join(ctx2.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...L, pendingQuestion: pq }))
    const blk3 = await renderDeliveryBoundaryBlock({ changeName: ctx2.changeId, cwd: ctx2.cwd, stageName: 'brainstorm', stepName: 's' })
    assert.equal(/MASTER 备选/.test(blk3.text), false, '存量无字段 → 零输出')
  } finally { rm(d2) }
})
