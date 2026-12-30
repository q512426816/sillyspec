/**
 * delivery-boundary-entry.test.mjs — 账本层段（task-02 创建；brainstorm/flow 段由 task-03/05 串行追加）。
 *
 * 覆盖 task-02 卡 acceptance（FR-02/FR-03）：
 *   1. 事实分类：真实 A readFacts(cwd) 结果 → availableRepos 仅 registered+visible；registered 非 visible → blockedRegisteredRepos 透传 unknowns；
 *      spec-only/anomaly 不计可用仓；unknowns 原样透传
 *   2. diffDelivery：四类承诺级变动各自触发；普通实现文件增减恒 false
 *   3. parseDeliveryDecision：受控 token / 完整确认 / 普通「继续」/ 含条件修改 / 拒拆 / 拒修 全形态
 *   4. loadMasterContract：物理缺失 → present:false；文件在场但语法错 → master_contract_broken；缺导出 → master_contract_incompatible；注入缺函数 → incompatible
 *   5. approveDelivery：首版 expectedRevision=0 / revision=1；digest 失配刷新 pendingQuestion 且旧回答失效；
 *      无 C 停留 pending_c_apply 零建包（无 master.json/approvals/子目录）；有 C 三步交接写 submitted_to_master；全程无 applied 字段
 *   6. approveDelivery 有 C：先 inspect 取 activeRevision 再 submit；窗口 2 重入幂等；全程 approvalRef 只来自 C 真实回执
 *   7. 步骤 3 跨锁身份核验：并发草案 → revision_conflict → reconcile 保留草案与问题；并发拒拆推进 → reconcile ledger_ahead_conflict 不覆盖
 *   8. 撤销后再提不死锁；tryMigrate pending_c_apply 吻合迁移/失配阻断；拒拆/拒修零触碰 master
 *   9. legacy_master_conflict：无头历史 MASTER.md 并存新提案 → 冲突；有 master_schema: v1 或单存 → 放行
 *  10. expectedRevision 恒等 C activeRevision 六形态（首版 / 首版撤销再提 / active=r1 且 r2 撤销再提 r3 / 同版同摘要幂等 / 同版异摘要冲突 / 旧版重放与并发修订）
 *      ——2026-12-15 外部核查 P0-2 回归（契约严格样本会拒绝错误 expectedRevision）
 *  11. 回执缺失合法恢复（P0-3）：pending_match 缺回执持证据重提交由 C 补写；无证据 approval_evidence_missing；active_match 缺回执 approval_receipt_missing；禁止拼接 approvalRef
 *  12. 迁移期间并发推进（P0-4）：并发基线 / 并发草案 / 延迟返回 / 同版异摘要——身份核验拒绝旧结果覆盖，不回退不丢失
 *  13. 契约校验：inspect 缺 activeRevision / submit 缺 approvalRef → master_contract_incompatible，账本不被推进
 *  14. 修复后独立审查修正回归：并发复评冻结态不被清空且随重编号刷新（B-1）、取消再提拒绝覆盖、单槽 handoff 禁覆写（pending_handoff_in_flight）、
 *      reconcile 空壳基线拒绝（manifest_unavailable）、被 C 拒绝的批准标记 superseded 不作补回执证据
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const load = (rel) => import(pathToFileURL(join(HERE, '..', ...rel.split('/'))).href)
const { REASSESSMENT_STATUSES, DECISION_KINDS, assessDelivery, classifyFacts, initLedgerFromProposal, diffDelivery, parseDeliveryDecision, loadMasterContract, approveDelivery, reconcileHandoffWithMaster, tryMigratePendingHandoff, readBoundaryLedger, readProposal, upsertPendingQuestion, recordRejectedSplit, recordRejectedRevision, detectLegacyMasterConflict, BoundaryError } = await load('src/delivery-boundary.js')

// D-024：CLI 子进程 stdin 非 TTY——按平台通路写一次性确认凭证（daemon 签发形态）供合法裁决消费；证据门语义归 test/confirm-evidence.test.mjs
async function writeGrantFor(cwd, specBase, changeName) {
  const ledger = JSON.parse(readFileSync(join(specBase, 'changes', changeName, 'delivery-boundary.json'), 'utf8'))
  const pq = ledger.pendingQuestion
  if (!pq) return null
  const token = `approve:${pq.questionId}:${pq.revision}:${String(pq.digest).slice(0, 8)}`
  const gdir = join(cwd, '.sillyspec', '.runtime', 'confirm-grants')
  mkdirSync(gdir, { recursive: true })
  writeFileSync(join(gdir, `${pq.questionId}-r${pq.revision}.json`), JSON.stringify({ questionId: pq.questionId, revision: pq.revision, digest: pq.digest, grantedAt: new Date(Date.parse(pq.createdAt) + 1000).toISOString(), match: token }), 'utf8')
  return token
}
const { readFacts } = await load('src/runtime-capability-facts.js')

function mk() { return mkdtempSync(join(tmpdir(), 'dlb-')) }
function rm(d) { try { rmSync(d, { recursive: true, force: true }) } catch { /* ignore */ } }
function ctxFor(d, over = {}) {
  const specBase = join(d, '.sillyspec'); const parentId = '2026-12-14-parent'; const changeDir = join(specBase, 'changes', parentId)
  mkdirSync(changeDir, { recursive: true })
  return { specBase, parentId, changeDir, changeId: parentId, cwd: d, project: 'project:t', ...over }
}
const P = 'project:t'
function proposalFixture(over = {}) {
  return { mode: 'split-proposal', sourceRefs: [{ id: 'src-1' }, { id: 'src-2' }], reassessmentReason: null,
    items: [{ id: 'i-a', sourceRef: 'src-1', acceptance: 'A', disposition: 'in-scope' }, { id: 'i-b', sourceRef: 'src-2', acceptance: 'B', disposition: 'split-child', targetChildId: 'c-1' }],
    children: [{ id: 'c-1', dir: '2026-12-14-child-a', required: true }], dependencies: [{ from: 'i-a', to: 'i-b', phase: 'execute' }], contracts: [{ id: 'k-1', provider: 'c-1', consumer: 'p', version: 'v1' }], ...over }
}
function writeProposal(ctx, p) { writeFileSync(join(ctx.changeDir, 'delivery-proposal.json'), JSON.stringify(p)) }
function absent(d) { return pathToFileURL(join(d, 'absent-master.js')) }
/**
 * 契约严格参考样本 C（逐条按 B/C design.md「三契约」建模：expectedRevision 守卫、幂等三态、ABA、窗口 1 补写须核对 approval 吻合、
 * inspect 返回 activeRevision/pendingRevision 且 approvalRef 仅真实持有时非空）。**仅契约样本**——真实 C 联调归总体联合验收，
 * 本样本不得被引用为「B/C 已联通」证据。hooks：submitHook(args, state) / inspectHook(args, state, base) 返回非 null 则替代默认行为。
 */
function fakeMaster() {
  const s = { active: null, pending: null, maxSeenRevision: 0, history: [], approvals: new Map(), calls: [], submitHook: null, inspectHook: null }
  const activeRevision = () => (s.active ? s.active.revision : 0)
  const ref = (rev) => `approvals/r${rev}.json`
  const receiptOf = (rev) => (s.approvals.has(rev) ? ref(rev) : null)
  const submitter = {
    async submitApprovedPending(a) {
      s.calls.push(['submit', a.revision, a.expectedRevision])
      if (!a.approval || a.approval.digest !== a.digest || !a.manifest) return { ok: false, errorCode: 'invalid_payload', maxSeenRevision: s.maxSeenRevision }
      if (s.submitHook) { const r = await s.submitHook(a, s); if (r) return r }
      const ms = s.maxSeenRevision
      const expectOk = a.expectedRevision === activeRevision() // 幂等路径同样校验 expectedRevision===activeRevision
      // 幂等分支先于守卫判定
      if (s.active && s.active.revision === a.revision) {
        if (!expectOk) return { ok: false, errorCode: 'revision_conflict', maxSeenRevision: ms }
        if (s.active.digest !== a.digest) return { ok: false, errorCode: 'revision_abandoned_aba', maxSeenRevision: ms }
        if (!s.approvals.has(a.revision)) return { ok: false, errorCode: 'master_corrupted', maxSeenRevision: ms } // 已生效却缺回执＝损坏
        return { ok: true, status: 'already_applied', approvalRef: ref(a.revision), masterRevision: a.revision, maxSeenRevision: ms }
      }
      if (s.pending && s.pending.revision === a.revision && s.pending.digest === a.digest) {
        if (!expectOk) return { ok: false, errorCode: 'revision_conflict', maxSeenRevision: ms }
        if (s.approvals.has(a.revision)) return { ok: true, status: 'already_submitted', approvalRef: ref(a.revision), masterRevision: a.revision, maxSeenRevision: ms }
        s.approvals.set(a.revision, a.approval); s.history.push({ type: 'receipt_backfilled', revision: a.revision }) // ③ 窗口 1：核对 approval 吻合后补写
        return { ok: true, status: 'written', approvalRef: ref(a.revision), masterRevision: a.revision, maxSeenRevision: ms }
      }
      if (s.pending && s.pending.revision === a.revision) return { ok: false, errorCode: 'pending_digest_conflict', maxSeenRevision: ms }
      // 守卫：expectedRevision 必须等于当前 activeRevision；revision 必须大于 maxSeenRevision（防 ABA）
      if (ms === 0 && !s.active && !s.pending) { if (a.expectedRevision !== 0 || a.revision !== 1) return { ok: false, errorCode: 'revision_conflict', maxSeenRevision: ms } }
      else if (a.expectedRevision !== activeRevision()) return { ok: false, errorCode: 'revision_conflict', maxSeenRevision: ms }
      else if (a.revision <= ms) return { ok: false, errorCode: 'revision_abandoned_aba', maxSeenRevision: ms }
      if (s.pending) return { ok: false, errorCode: 'pending_already_exists', maxSeenRevision: ms }
      s.pending = { project: a.project, parentId: a.parentId, revision: a.revision, digest: a.digest, manifest: a.manifest, approvalRef: ref(a.revision), submittedAt: new Date().toISOString() }
      s.maxSeenRevision = Math.max(ms, a.revision)
      s.approvals.set(a.revision, a.approval)
      return { ok: true, status: 'written', approvalRef: ref(a.revision), masterRevision: a.revision, maxSeenRevision: s.maxSeenRevision }
    },
    async inspectMasterRevision(a) {
      s.calls.push(['inspect', a.revision])
      const base = { ok: true, activeRevision: activeRevision(), pendingRevision: s.pending ? s.pending.revision : null, maxSeenRevision: s.maxSeenRevision }
      if (s.inspectHook) { const r = await s.inspectHook(a, s, base); if (r) return r }
      if (s.active && s.active.revision === a.revision) return s.active.digest === a.digest ? { ...base, state: 'active_match', approvalRef: receiptOf(a.revision) } : { ...base, state: 'active_digest_conflict', approvalRef: null }
      if (s.pending && s.pending.revision === a.revision) return s.pending.digest === a.digest ? { ...base, state: 'pending_match', approvalRef: receiptOf(a.revision) } : { ...base, state: 'pending_digest_conflict', approvalRef: null }
      return { ...base, state: 'not_found', approvalRef: null }
    },
    async cancelPendingRevision(a) {
      s.calls.push(['cancel', a.revision])
      if (s.active && s.active.revision === a.revision && s.active.digest === a.digest) return { ok: false, errorCode: 'already_applied', maxSeenRevision: s.maxSeenRevision }
      if (!s.pending) return { ok: true, status: 'not_found', maxSeenRevision: s.maxSeenRevision }
      if (s.pending.revision !== a.revision || s.pending.digest !== a.digest) return { ok: false, errorCode: 'pending_digest_conflict', maxSeenRevision: s.maxSeenRevision }
      s.history.push({ type: 'cancelled', revision: a.revision, digest: a.digest, reason: a.reason }); s.pending = null; s.approvals.delete(a.revision)
      return { ok: true, status: 'cancelled', maxSeenRevision: s.maxSeenRevision }
    },
  }
  return { submitter, state: s }
}
const submits = (c) => c.state.calls.filter((x) => x[0] === 'submit')
const { computeManifestDigest, readBoundaryFreezeState } = await load('src/delivery-canonical.js')
async function armQuestion(ctx, p, baseline = null, extra = {}) {
  writeProposal(ctx, p)
  const cls = assessDelivery(p.sourceRefs, baseline, [], p, { project: P, parentId: ctx.parentId })
  // 覆写 revision 时 digest 必须按覆写后的 revision 重算（manifest.revision 参与 7 字段白名单摘要）
  const rev = extra.revision ?? cls.revision
  const manifest = rev === cls.revision ? cls.manifest : { ...cls.manifest, revision: rev }
  const digest = rev === cls.revision ? cls.digest : computeManifestDigest(manifest)
  const q = { questionId: 'q-001', kind: baseline ? 'delivery-reassessment' : 'delivery-split', stageName: 'brainstorm', stepName: 'x', parentId: ctx.parentId, revision: rev, digest, manifest, sourceRefs: p.sourceRefs, ...extra }
  await upsertPendingQuestion({ changeDir: ctx.changeDir, specBase: ctx.specBase, project: P, changeId: ctx.changeId, question: q })
  return q
}

test('1. 事实分类：真实 A readFacts(cwd) 结果——registered+visible 才可用；registered 非 visible 受阻并透传 unknowns；spec-only/anomaly 不计可用', async () => {
  // 契约锚冻结：复评三态与裁决四态为 B/C 及 flow/complete 共用的确定性枚举（task-03/05 接线消费）
  assert.deepEqual([...REASSESSMENT_STATUSES], ['none', 'pending_review', 'rejected']); assert.equal(Object.isFrozen(REASSESSMENT_STATUSES), true)
  assert.deepEqual([...DECISION_KINDS], ['approve', 'reject_split', 'reject_revision', 'revise']); assert.equal(Object.isFrozen(DECISION_KINDS), true)
  // classifyFacts 独立可测（task-03/05 入口自检直接消费）
  const cf = classifyFacts([{ capability: 'cross-repo-task', subject: 'tool', status: 'supported', unknowns: [] }, { capability: 'cross-repo-entry', subject: 'r', status: 'registered', pathState: 'missing', unknowns: ['写权限未核验'] }])
  assert.equal(cf.toolSupported, true); assert.deepEqual(cf.availableRepos, []); assert.equal(cf.blockedRegisteredRepos[0].key, 'r')
  // initLedgerFromProposal 建空账本（单目标零落盘由调用方判定；有提案才初始化）
  const d0 = mk(); const ctx0 = ctxFor(d0)
  try { await initLedgerFromProposal({ ...ctx0, sourceRefs: [{ id: 's0' }] }); const l0 = readBoundaryLedger(ctx0.changeDir); assert.equal(l0.currentRevision, 0); assert.deepEqual(l0.sourceRefs, [{ id: 's0' }]) } finally { rm(d0) }
  const d = mk()
  try {
    const specBase = join(d, '.sillyspec'); mkdirSync(specBase, { recursive: true })
    const ok = join(d, 'ok'); mkdirSync(ok); const gone = join(d, 'gone')
    writeFileSync(join(specBase, 'local.yaml'), [`repos:`, `  ok: ${ok.replace(/\\/g, '/')}`, `  gone: ${gone.replace(/\\/g, '/')}`, `  dup: ${ok.replace(/\\/g, '/')}`, `  dup: ${ok.replace(/\\/g, '/')}`, ``].join('\n'))
    // 参数纪律：第 1 参固定传执行侧 cwd（本测试直接以 cwd 调用；传逻辑身份串会解析失败——由 task-03 入口测试覆盖反例）
    const facts = readFacts(d, { cwd: d, specBase })
    const review = assessDelivery([], null, facts, proposalFixture(), { project: P, parentId: '2026-12-14-parent' })
    assert.deepEqual(review.availableRepos.map((r) => r.key), ['ok'])
    assert.deepEqual(review.blockedRegisteredRepos.map((r) => r.key), ['gone'])
    assert.ok(review.blockedRegisteredRepos[0].unknowns.length > 0, '受阻仓透传 unknowns')
    assert.ok(review.unknownFacts.some((u) => u.key === 'dup' && u.status === 'anomaly'), 'anomaly 不计可用且入 unknownFacts')
    assert.equal(review.toolSupported, true)
    assert.equal(review.valid, true); assert.match(review.digest, /^[0-9a-f]{64}$/); assert.equal(review.requiresUserConfirmation, true)
    assert.equal(review.questionPayload.kind, 'delivery-split')
  } finally { rm(d) }
})

test('2. diffDelivery：四类承诺级变动各自触发；普通实现文件增减恒 false', () => {
  const base = proposalFixture()
  const same = structuredClone(base)
  assert.equal(diffDelivery(base, same).hasCommitmentChange, false, '同清单零变动（普通文件增减不在 manifest 内，天然零触发）')
  const add = structuredClone(base); add.items.push({ id: 'i-c', sourceRef: 'src-3', acceptance: 'C', disposition: 'in-scope' })
  const r1 = diffDelivery(base, add); assert.equal(r1.hasCommitmentChange, true); assert.deepEqual(r1.addedItems, ['i-c'])
  const mv = structuredClone(base); mv.items[0].disposition = 'split-child'; mv.items[0].targetChildId = 'c-1'
  assert.deepEqual(diffDelivery(base, mv).movedItems, ['i-a']); assert.deepEqual(diffDelivery(base, mv).affectedChildIds, ['c-1'])
  const ac = structuredClone(base); ac.items[1].acceptance = 'B2'
  assert.deepEqual(diffDelivery(base, ac).changedAcceptance, ['i-b'])
  const dp = structuredClone(base); dp.dependencies[0].phase = 'design'
  assert.equal(diffDelivery(base, dp).changedDependencies.length, 1)
  const ct = structuredClone(base); ct.contracts[0].version = 'v2'
  assert.deepEqual(diffDelivery(base, ct).changedContracts, ['k-1'])
  assert.equal(diffDelivery(base, add).nextRevision === undefined, true, 'nextRevision 由调用方按 current/maxSeen 计算')
})

test('3. parseDeliveryDecision：受控 token / 完整确认 / 普通「继续」/ 含条件修改 / 拒拆 / 拒修', () => {
  const pq = { questionId: 'q-001', revision: 1, digest: 'abcdef0123456789', kind: 'delivery-split' }
  assert.equal(parseDeliveryDecision('approve:q-001:1:abcdef01', pq).decisionKind, 'approve', '受控 token 精确匹配')
  assert.equal(parseDeliveryDecision('approve:q-001:1:ffffffff', pq).decisionKind, 'revise', 'token digest 不匹配')
  assert.equal(parseDeliveryDecision('确认按此清单拆分', pq).decisionKind, 'approve', '完整确认语义（拆分）')
  assert.equal(parseDeliveryDecision('确认', pq).decisionKind, 'revise', '裸「确认」无拆分词 → revise')
  for (const t of ['继续', '好', '可以', '同意但延期', '同意，不过先去掉 B', '按方案二执行']) assert.equal(parseDeliveryDecision(t, pq).decisionKind, 'revise', `「${t}」→ revise`)
  assert.equal(parseDeliveryDecision('确认拆分，但先改一下目录', pq).decisionKind, 'revise', '含条件修改 → revise')
  assert.equal(parseDeliveryDecision('不拆', pq).decisionKind, 'reject_split')
  assert.equal(parseDeliveryDecision('拒绝拆分，保留单变更', pq).decisionKind, 'reject_split')
  const pr = { ...pq, kind: 'delivery-reassessment' }
  assert.equal(parseDeliveryDecision('确认修订', pr).decisionKind, 'approve', '复评完整确认')
  assert.equal(parseDeliveryDecision('拒绝修订', pr).decisionKind, 'reject_revision')
  assert.equal(parseDeliveryDecision('保持旧版', pr).decisionKind, 'reject_revision')
  assert.equal(parseDeliveryDecision('', pq).decisionKind, 'revise'); assert.equal(parseDeliveryDecision('确认按此清单拆分', null).decisionKind, 'revise')
})

test('4. loadMasterContract：物理缺失降级；文件在场语法错 → broken；缺导出 → incompatible；注入缺函数 → incompatible', async () => {
  const d = mk()
  try {
    const absentMod = await loadMasterContract({ moduleUrl: pathToFileURL(join(d, 'no-such-master-manifest.js')) })
    assert.deepEqual(absentMod, { present: false, submitter: null })
    const brokenPath = join(d, 'master-manifest.js'); writeFileSync(brokenPath, 'export const x = {{{')
    await assert.rejects(loadMasterContract({ moduleUrl: pathToFileURL(brokenPath) }), (e) => e.code === 'master_contract_broken' && /不得降级/.test(e.message))
    writeFileSync(brokenPath, 'export const submitApprovedPending = () => {}')
    await assert.rejects(loadMasterContract({ moduleUrl: pathToFileURL(brokenPath) }), (e) => e.code === 'master_contract_incompatible' && /inspectMasterRevision/.test(e.message))
    await assert.rejects(loadMasterContract({ masterSubmitter: { submitApprovedPending() {} } }), (e) => e.code === 'master_contract_incompatible')
    const ok = await loadMasterContract({ masterSubmitter: fakeMaster().submitter }); assert.equal(ok.present, true)
  } finally { rm(d) }
})

test('5. approveDelivery 无 C：首版停留 pending_c_apply（含完整批准载荷），零建包零回执，全程无 applied 字段；digest 失配旧回答失效', async () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    const q = await armQuestion(ctx, proposalFixture())
    const r = await approveDelivery(ctx.parentId, q.questionId, q.revision, q.digest, 'user-1', { ...ctx, moduleUrl: absent(d) })
    assert.equal(r.ok, true); assert.equal(r.handoffStatus, 'pending_c_apply'); assert.equal(r.approvalRef, null)
    assert.equal(existsSync(join(ctx.changeDir, 'master.json')), false, '零 master.json'); assert.equal(existsSync(join(ctx.changeDir, 'approvals')), false, '零回执')
    assert.deepEqual(readdirSync(ctx.changeDir).filter((x) => x.startsWith('2026-')), [], '零子包目录')
    const led = readBoundaryLedger(ctx.changeDir)
    assert.equal(led.currentRevision, 1); assert.equal(led.maxSeenRevision, 1); assert.equal(led.baseline.revision, 1); assert.equal(led.pendingQuestion, null)
    assert.equal(led.handoff.pendingApproval.questionId, q.questionId, '降级期保留完整批准载荷（后续迁移的原始证据）')
    assert.equal('applied' in led, false); assert.equal('applied' in led.handoff, false, 'handoff 无 applied 字段')
    assert.equal(JSON.stringify(led).includes('"applied"'), false, '全程无 applied 字段')
    // digest 失配：旧回答失效
    const q2 = await armQuestion(ctx, proposalFixture(), { revision: 1, manifest: led.baseline.manifest }, { questionId: 'q-002' })
    writeProposal(ctx, proposalFixture({ children: [{ id: 'c-1', dir: '2026-12-14-child-b', required: true }] }))
    const r2 = await approveDelivery(ctx.parentId, q2.questionId, q2.revision, q2.digest, 'user-1', { ...ctx, moduleUrl: absent(d) })
    assert.equal(r2.ok, false); assert.deepEqual(r2.errors, ['digest_mismatch'])
    const led2 = readBoundaryLedger(ctx.changeDir)
    assert.notEqual(led2.pendingQuestion.digest, q2.digest, 'pendingQuestion 已刷新'); assert.equal(led2.decisions.at(-1).outcome, 'stale_answer')
  } finally { rm(d) }
})

test('6. approveDelivery 有 C：先 inspect 取 activeRevision 再 submit；三步交接写 submitted_to_master；窗口 2 重入幂等；approvalRef 只来自 C 真实回执', async () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    const c = fakeMaster()
    const q = await armQuestion(ctx, proposalFixture())
    const r = await approveDelivery(ctx.parentId, q.questionId, q.revision, q.digest, 'user-1', { ...ctx, masterSubmitter: c.submitter })
    assert.equal(r.ok, true); assert.equal(r.handoffStatus, 'submitted_to_master'); assert.equal(r.approvalRef, 'approvals/r1.json'); assert.equal(r.maxSeenRevision, 1)
    assert.deepEqual(c.state.calls[0], ['inspect', 1], '先 inspect 取 activeRevision'); assert.deepEqual(submits(c), [['submit', 1, 0]], 'C 侧 expectedRevision=0 首版（=inspect.activeRevision）')
    assert.equal(c.state.approvals.has(1), true, 'approvalRef 非拼接——C 真实持有回执')
    assert.equal(readBoundaryLedger(ctx.changeDir).handoff.approvalRef, 'approvals/r1.json')
    // 窗口 2：模拟 B 未回写步骤 ③（手工还原账本到批准前）→ 重入走 inspect pending_match 幂等补齐，不再 submit
    const led = readBoundaryLedger(ctx.changeDir)
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...led, baseline: null, currentRevision: 0, activeDraft: { manifest: q.manifest, digest: q.digest, revision: q.revision }, pendingQuestion: { questionId: q.questionId, kind: 'delivery-split', stageName: 'brainstorm', stepName: 'x', project: P, parentId: ctx.parentId, revision: q.revision, digest: q.digest, createdAt: 't' }, handoff: { status: 'none', revision: null, digest: null, approvalRef: null } }))
    const callsBefore = submits(c).length
    const r2 = await approveDelivery(ctx.parentId, q.questionId, q.revision, q.digest, 'user-1', { ...ctx, masterSubmitter: c.submitter })
    assert.equal(r2.ok, true, '窗口 2 重入幂等成功'); assert.equal(r2.approvalRef, 'approvals/r1.json')
    assert.equal(submits(c).length, callsBefore, 'pending_match 且回执在场 → 不重复 submit')
    // 账本无 pendingQuestion → no_pending_question（幂等不重复批准）；handoff 丢失走 reconcile 补齐
    const led2 = readBoundaryLedger(ctx.changeDir)
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...led2, handoff: { status: 'none', revision: null, digest: null, approvalRef: null } }))
    const r3 = await approveDelivery(ctx.parentId, q.questionId, q.revision, q.digest, 'user-1', { ...ctx, masterSubmitter: c.submitter })
    assert.deepEqual(r3.errors, ['no_pending_question'])
    const rc = await reconcileHandoffWithMaster({ ...ctx, revision: q.revision, digest: q.digest, masterSubmitter: c.submitter })
    assert.equal(rc.ok, true); assert.equal(rc.state, 'pending_match'); assert.equal(rc.handoffStatus, 'submitted_to_master', '窗口 2 经对账补齐 handoff.status')
    assert.equal(readBoundaryLedger(ctx.changeDir).handoff.approvalRef, 'approvals/r1.json')
  } finally { rm(d) }
})

test('7. 步骤 3 跨锁身份核验：并发草案 → revision_conflict → reconcile 保留草案与问题且 maxSeen 不回退；并发拒拆推进 → reconcile ledger_ahead_conflict 不覆盖', async () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    const c = fakeMaster()
    const q = await armQuestion(ctx, proposalFixture())
    // 在步骤 ② 调 C 期间（B 锁已放）另一写者登记新草案 r2 与待确认问题（真实 API）
    let q2 = null
    c.state.submitHook = async () => { q2 = await armQuestion(ctx, proposalFixture({ contracts: [{ id: 'k-1', provider: 'c-1', consumer: 'p', version: 'v9' }] }), { revision: 1, manifest: q.manifest }, { questionId: 'q-002' }); return null }
    await assert.rejects(approveDelivery(ctx.parentId, q.questionId, q.revision, q.digest, 'u', { ...ctx, masterSubmitter: c.submitter }), (e) => e.code === 'revision_conflict' && /步骤 3/.test(e.message))
    assert.equal(q2.questionId, 'q-002')
    c.state.submitHook = null
    const rc = await reconcileHandoffWithMaster({ ...ctx, revision: q.revision, digest: q.digest, masterSubmitter: c.submitter })
    assert.equal(rc.ok, true); assert.equal(rc.state, 'pending_match')
    const led = readBoundaryLedger(ctx.changeDir)
    assert.equal(led.handoff.status, 'submitted_to_master'); assert.equal(led.baseline.digest, q.digest); assert.equal(led.handoff.approvalRef, 'approvals/r1.json')
    assert.equal(led.currentRevision, 1); assert.equal(led.maxSeenRevision, 2, 'maxSeen 取 max 不回退')
    assert.equal(led.activeDraft.digest, q2.digest, '并发草案保留'); assert.equal(led.activeDraft.revision, 2)
    assert.equal(led.pendingQuestion?.questionId, 'q-002', '并发待确认问题保留（不因批准 r1 被清空）')
    // 并发拒拆推进：另一写者在步骤 ② 期间记录拒拆（currentRevision→2、baseline=M2）→ 步骤 3 冲突，reconcile 不得用 r1 覆盖 r2
    const d2 = mk(); const ctx2 = ctxFor(d2); const c2 = fakeMaster()
    const qb = await armQuestion(ctx2, proposalFixture())
    const m2 = { ...qb.manifest, items: qb.manifest.items.map((i) => ({ ...i, disposition: 'in-scope', targetChildId: undefined })), children: [] }
    c2.state.submitHook = async () => { await recordRejectedSplit({ ...ctx2, sourceRefs: qb.sourceRefs, manifest: m2, answerRef: 'concurrent-no-split' }); return null }
    await assert.rejects(approveDelivery(ctx2.parentId, qb.questionId, qb.revision, qb.digest, 'u', { ...ctx2, masterSubmitter: c2.submitter }), (e) => e.code === 'revision_conflict')
    const rc2 = await reconcileHandoffWithMaster({ ...ctx2, revision: qb.revision, digest: qb.digest, masterSubmitter: c2.submitter })
    // 并发拒拆从 r0 起算得 r1/M2，与对账 r1/X 构成「同版异摘要」→ revision_conflict；若账本已推进到更高修订则 ledger_ahead_conflict——两者都是拒绝覆盖
    assert.equal(rc2.ok, false, '账本已被并发拒拆改写 → 对账不得以 r1/X 覆盖'); assert.ok(['ledger_ahead_conflict', 'revision_conflict'].includes(rc2.state), `state=${rc2.state}`)
    assert.match(String(rc2.detail ?? ''), /不同摘要|推进/)
    const led2 = readBoundaryLedger(ctx2.changeDir)
    assert.equal(led2.currentRevision, 1); assert.equal(led2.mode, 'single-change-rejected-split'); assert.equal(led2.baseline.digest !== qb.digest, true, '并发结果保留')
    rm(d2)
  } finally { rm(d) }
})

test('8. 撤销后再提不死锁（expectedRevision=activeRevision=0）；tryMigrate pending_c_apply 吻合迁移/失配阻断；拒拆/拒修零触碰 master', async () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    const c = fakeMaster()
    const q = await armQuestion(ctx, proposalFixture())
    const r1 = await approveDelivery(ctx.parentId, q.questionId, q.revision, q.digest, 'u', { ...ctx, masterSubmitter: c.submitter })
    assert.equal(r1.ok, true)
    // 用户拒修：B 按流程撤回 C 侧 pending 并记录 rejected（maxSeen 拉齐），baseline 保持 r1
    await c.submitter.cancelPendingRevision({ project: P, parentId: ctx.parentId, revision: 1, digest: q.digest, reason: 'keep old', answerRef: 'u', specBase: ctx.specBase })
    await recordRejectedRevision({ ...ctx, reason: 'keep old', answerRef: 'no', cancel: { maxSeenRevision: 1 } })
    const q2 = await armQuestion(ctx, proposalFixture({ contracts: [{ id: 'k-1', provider: 'c-1', consumer: 'p', version: 'v2' }] }), { revision: 1, manifest: q.manifest }, { questionId: 'q-002' })
    assert.equal(q2.revision, 2, '撤销后再提 revision = maxSeen+1')
    const r2 = await approveDelivery(ctx.parentId, 'q-002', 2, q2.digest, 'u', { ...ctx, masterSubmitter: c.submitter })
    assert.equal(r2.ok, true, '撤销后再提不死锁'); assert.equal(r2.maxSeenRevision, 2); assert.deepEqual(submits(c).at(-1), ['submit', 2, 0], 'expectedRevision=C activeRevision（无 active → 0），非 B 侧 baseline.revision=1')
    // 拒拆：零触碰
    const d3 = mk(); const ctx3 = ctxFor(d3)
    const q3 = await armQuestion(ctx3, proposalFixture())
    await recordRejectedSplit({ ...ctx3, sourceRefs: q3.sourceRefs, manifest: q3.manifest, answerRef: 'no-split' })
    const ledR = readBoundaryLedger(ctx3.changeDir)
    assert.equal(ledR.mode, 'single-change-rejected-split'); assert.equal(existsSync(join(ctx3.changeDir, 'master.json')), false); assert.equal(existsSync(join(ctx3.changeDir, 'approvals')), false)
    assert.equal(ledR.decisions.at(-1).outcome, 'rejected_split')
    // 拒修：置 rejected、拉齐 maxSeen、零 master.json
    await recordRejectedRevision({ ...ctx3, reason: 'keep old', answerRef: 'no', cancel: { maxSeenRevision: 7 } })
    const ledJ = readBoundaryLedger(ctx3.changeDir); assert.equal(ledJ.reassessment.status, 'rejected'); assert.equal(ledJ.maxSeenRevision, 7); assert.equal(existsSync(join(ctx3.changeDir, 'master.json')), false)
    rm(d3)
    // tryMigrate：pending_c_apply 吻合迁移（C 空：activeRevision 0）
    const d4 = mk(); const ctx4 = ctxFor(d4); const c4 = fakeMaster()
    const q4 = await armQuestion(ctx4, proposalFixture())
    await approveDelivery(ctx4.parentId, q4.questionId, q4.revision, q4.digest, 'u', { ...ctx4, moduleUrl: absent(d4) })
    assert.equal(readBoundaryLedger(ctx4.changeDir).handoff.status, 'pending_c_apply')
    const m = await tryMigratePendingHandoff({ ...ctx4, masterSubmitter: c4.submitter })
    assert.equal(m.ok, true); assert.equal(m.migrated, true); assert.equal(m.handoffStatus, 'submitted_to_master')
    assert.deepEqual(c4.state.calls[0], ['inspect', 1]); assert.deepEqual(c4.state.calls[1], ['submit', 1, 0], 'expectedRevision 取 inspect.activeRevision')
    assert.equal(readBoundaryLedger(ctx4.changeDir).handoff.approvalRef, 'approvals/r1.json'); assert.equal(c4.state.approvals.has(1), true)
    // 失配：改提案后 digest 不再吻合
    const d5 = mk(); const ctx5 = ctxFor(d5)
    const q5 = await armQuestion(ctx5, proposalFixture())
    await approveDelivery(ctx5.parentId, q5.questionId, q5.revision, q5.digest, 'u', { ...ctx5, moduleUrl: absent(d5) })
    writeProposal(ctx5, proposalFixture({ contracts: [{ id: 'k-1', provider: 'c-1', consumer: 'p', version: 'v9' }] }))
    const m2 = await tryMigratePendingHandoff({ ...ctx5, masterSubmitter: c4.submitter })
    assert.equal(m2.ok, false); assert.deepEqual(m2.errors, ['digest_or_project_mismatch'])
    rm(d4); rm(d5)
  } finally { rm(d) }
})

test('9. legacy_master_conflict：无头历史 MASTER.md 并存新提案 → 冲突；master_schema v1 或单存 → 放行；损坏账本 fail-closed', () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    const p = proposalFixture()
    assert.equal(detectLegacyMasterConflict(ctx.changeDir, p), false, '单存提案放行')
    writeFileSync(join(ctx.changeDir, 'MASTER.md'), '# 历史总纲\n\n人工建立\n')
    assert.equal(detectLegacyMasterConflict(ctx.changeDir, p), true, '无头历史 MASTER 并存提案 → 冲突')
    writeFileSync(join(ctx.changeDir, 'MASTER.md'), '---\nmaster_schema: v1\n---\n# 新总纲\n')
    assert.equal(detectLegacyMasterConflict(ctx.changeDir, p), false, 'master_schema v1 放行')
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), '{broken')
    assert.throws(() => readBoundaryLedger(ctx.changeDir), (e) => e.code === 'boundary_file_corrupted')
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ schemaVersion: 1 }))
    assert.throws(() => readBoundaryLedger(ctx.changeDir), (e) => e.code === 'boundary_file_corrupted' && /handoff/.test(e.message))
    writeFileSync(join(ctx.changeDir, 'delivery-proposal.json'), '[]')
    assert.throws(() => readProposal(ctx.changeDir), (e) => e.code === 'proposal_file_corrupted')
  } finally { rm(d) }
})

test('10. expectedRevision 恒等 C activeRevision 六形态（P0-2 回归）：首版 / 首版撤销再提 / active=r1 且 r2 撤销再提 r3 / 同版同摘要幂等 / 同版异摘要冲突 / 旧版重放与并发修订', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    // (1) 首版：activeRevision 0
    const q1 = await armQuestion(ctx, proposalFixture('1'))
    assert.equal((await approveDelivery(ctx.parentId, q1.questionId, q1.revision, q1.digest, 'u', { ...ctx, masterSubmitter: c.submitter })).ok, true)
    assert.deepEqual(submits(c).at(-1), ['submit', 1, 0])
    // (2) 首版 pending 撤销后重新提交 r2：active 空 → expectedRevision 0（不是 maxSeen=1）
    await c.submitter.cancelPendingRevision({ project: P, parentId: ctx.parentId, revision: 1, digest: q1.digest, reason: 're-plan', answerRef: 'u', specBase: ctx.specBase })
    await recordRejectedRevision({ ...ctx, reason: 're-plan', answerRef: 'u', cancel: { maxSeenRevision: 1 } })
    const q2 = await armQuestion(ctx, proposalFixture('2'), { revision: 1, manifest: q1.manifest }, { questionId: 'q-002' })
    assert.equal((await approveDelivery(ctx.parentId, q2.questionId, q2.revision, q2.digest, 'u', { ...ctx, masterSubmitter: c.submitter })).ok, true)
    assert.deepEqual(submits(c).at(-1), ['submit', 2, 0], '首版撤销再提：expectedRevision=activeRevision=0')
    // (3) active=r1、r2 已撤销 → 重新提交 r3：expectedRevision 1（不是 maxSeen=2）
    c.state.active = { ...c.state.pending }; c.state.pending = null // r2 已应用为 active
    c.state.maxSeenRevision = 3; c.state.history.push({ type: 'cancelled', revision: 3 }) // r3 曾提交后撤销
    const led3 = readBoundaryLedger(ctx.changeDir)
    const q4 = await armQuestion(ctx, proposalFixture('4'), { revision: 2, manifest: led3.baseline.manifest }, { questionId: 'q-004', revision: 4 })
    assert.equal((await approveDelivery(ctx.parentId, q4.questionId, 4, q4.digest, 'u', { ...ctx, masterSubmitter: c.submitter })).ok, true)
    assert.deepEqual(submits(c).at(-1), ['submit', 4, 2], 'active=r2、r3 已撤销 → expectedRevision=activeRevision=2')
    // (4) 同版同摘要幂等：账本回退到未写步骤 ③ 的形态，重入不再 submit
    const led4 = readBoundaryLedger(ctx.changeDir)
    writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...led4, baseline: { revision: 2, manifest: q4.manifest, digest: c.state.active.digest }, currentRevision: 2, activeDraft: { manifest: q4.manifest, digest: q4.digest, revision: q4.revision }, reassessment: { ...led4.reassessment, status: 'pending_review', baseRevision: 2, targetRevision: q4.revision, digest: q4.digest, pendingQuestionId: q4.questionId }, pendingQuestion: { questionId: q4.questionId, kind: 'delivery-reassessment', stageName: 'plan', stepName: 'y', project: P, parentId: ctx.parentId, revision: 4, digest: q4.digest, createdAt: 't' }, handoff: { status: 'submitted_to_master', revision: 2, digest: c.state.active.digest, approvalRef: 'approvals/r2.json' } }))
    const n = submits(c).length
    const r4 = await approveDelivery(ctx.parentId, q4.questionId, 4, q4.digest, 'u', { ...ctx, masterSubmitter: c.submitter })
    assert.equal(r4.ok, true); assert.equal(r4.approvalRef, 'approvals/r4.json'); assert.equal(submits(c).length, n, '同版同摘要 → already_submitted，零 submit')
    // (5) 同版异摘要冲突：C pending r4(X)，B 以 r4(Y) 再提 → pending_digest_conflict，零 submit
    const q5 = await armQuestion(ctx, proposalFixture({ contracts: [{ id: 'k-1', provider: 'c-1', consumer: 'p', version: 'v7' }] }), { revision: 4, manifest: q4.manifest }, { questionId: 'q-005', revision: 4 })
    const n5 = submits(c).length
    const r5 = await approveDelivery(ctx.parentId, q5.questionId, 4, q5.digest, 'u', { ...ctx, masterSubmitter: c.submitter })
    assert.equal(r5.ok, false); assert.deepEqual(r5.errors, ['pending_digest_conflict']); assert.equal(submits(c).length, n5, '异摘要不 submit')
    const led5 = readBoundaryLedger(ctx.changeDir)
    assert.equal(led5.currentRevision, 4, '异摘要冲突被拒后账本不推进')
    assert.equal(led5.handoff.status, 'submitted_to_master', 'C 明确拒绝 → handoff 回退到步骤 ① 之前，不毒化迁移门')
    assert.equal(led5.decisions.at(-1).outcome, 'submit_rejected'); assert.equal(led5.decisions.at(-1).errorCode, 'pending_digest_conflict')
    assert.equal(led5.pendingQuestion?.questionId, 'q-005', '冲突后待确认问题保留供用户改提案')
    // (6) 旧版重放与并发修订：C active=r4（maxSeen 4），B 重放 r2 → revision_abandoned_aba；pending r5 在场时再提 r6 → pending_already_exists
    c.state.active = { ...c.state.pending }; c.state.pending = null
    const led6 = readBoundaryLedger(ctx.changeDir)
    const qOld = await armQuestion(ctx, proposalFixture('old'), { revision: 1, manifest: q1.manifest }, { questionId: 'q-old', revision: 2 })
    const rOld = await approveDelivery(ctx.parentId, qOld.questionId, 2, qOld.digest, 'u', { ...ctx, masterSubmitter: c.submitter })
    assert.equal(rOld.ok, false); assert.deepEqual(rOld.errors, ['revision_abandoned_aba']); assert.equal(rOld.maxSeenRevision, 4, '冲突回传 maxSeen 供 B 单调拉齐')
    assert.deepEqual(submits(c).at(-1), ['submit', 2, 4], '旧版重放仍以真实 activeRevision=4 作 expectedRevision，由 C 判 ABA')
    const cur = readBoundaryLedger(ctx.changeDir); assert.equal(cur.currentRevision, led6.currentRevision, '重放被拒后账本不推进')
    const q6 = await armQuestion(ctx, proposalFixture('6'), { revision: 4, manifest: q4.manifest }, { questionId: 'q-006', revision: 5 })
    assert.equal((await approveDelivery(ctx.parentId, q6.questionId, 5, q6.digest, 'u', { ...ctx, masterSubmitter: c.submitter })).ok, true)
    // 并发修订：另一会话已把 r6 提交为 C 侧 pending（B 账本不知情），本会话再提 r7 → pending_already_exists
    c.state.pending = { project: P, parentId: ctx.parentId, revision: 6, digest: 'e'.repeat(64), manifest: q4.manifest, approvalRef: 'approvals/r6.json', submittedAt: 't' }; c.state.approvals.set(6, {}); c.state.maxSeenRevision = 6
    const q7 = await armQuestion(ctx, proposalFixture('7'), { revision: 5, manifest: readBoundaryLedger(ctx.changeDir).baseline.manifest }, { questionId: 'q-007', revision: 7 })
    const r7 = await approveDelivery(ctx.parentId, q7.questionId, 7, q7.digest, 'u', { ...ctx, masterSubmitter: c.submitter })
    assert.equal(r7.ok, false); assert.deepEqual(r7.errors, ['pending_already_exists'])
    assert.equal(readBoundaryLedger(ctx.changeDir).handoff.revision, 5, '并发修订被拒后 handoff 不被改写')
  } finally { rm(d) }
})

test('11. 回执缺失合法恢复（P0-3 回归）：pending_match 缺回执持证据重提交由 C 补写；无证据 approval_evidence_missing；active_match 缺回执 approval_receipt_missing；禁止拼接 approvalRef', async () => {
  const d = mk()
  try {
    // (a) pending_match + 回执缺失 + B 持批准证据 → 重提交由 C 补写回执后才继续
    const ctx = ctxFor(join(d, 'a')); const c = fakeMaster()
    const q = await armQuestion(ctx, proposalFixture())
    await approveDelivery(ctx.parentId, q.questionId, q.revision, q.digest, 'u', { ...ctx, moduleUrl: absent(d) })
    c.state.pending = { project: P, parentId: ctx.parentId, revision: 1, digest: q.digest, manifest: q.manifest, approvalRef: 'approvals/r1.json', submittedAt: 't' }; c.state.maxSeenRevision = 1 // 窗口 1 崩溃：回执未落
    const m = await tryMigratePendingHandoff({ ...ctx, masterSubmitter: c.submitter })
    assert.equal(m.ok, true); assert.equal(m.migrated, true); assert.equal(m.status, 'written', '由 C 补写回执返 written，而非伪称 already_submitted')
    assert.equal(c.state.approvals.has(1), true, 'C 侧回执已补写'); assert.deepEqual(c.state.calls, [['inspect', 1], ['submit', 1, 0]])
    const led = readBoundaryLedger(ctx.changeDir)
    assert.equal(led.handoff.status, 'submitted_to_master'); assert.equal(led.handoff.approvalRef, 'approvals/r1.json', 'approvalRef 为 C 返回的真实引用')
    // (b) pending_match + 回执缺失 + B 无批准证据 → 停止并明确缺件，账本保持 pending_c_apply
    const ctx2 = ctxFor(join(d, 'b')); const c2 = fakeMaster()
    const q2 = await armQuestion(ctx2, proposalFixture())
    await approveDelivery(ctx2.parentId, q2.questionId, q2.revision, q2.digest, 'u', { ...ctx2, moduleUrl: absent(d) })
    const ledB = readBoundaryLedger(ctx2.changeDir)
    writeFileSync(join(ctx2.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...ledB, handoff: { ...ledB.handoff, pendingApproval: null }, decisions: ledB.decisions.filter((x) => x.outcome !== 'approved') }))
    c2.state.pending = { project: P, parentId: ctx2.parentId, revision: 1, digest: q2.digest, manifest: q2.manifest, approvalRef: 'approvals/r1.json', submittedAt: 't' }; c2.state.maxSeenRevision = 1
    const m2 = await tryMigratePendingHandoff({ ...ctx2, masterSubmitter: c2.submitter })
    assert.equal(m2.ok, false); assert.deepEqual(m2.errors, ['approval_evidence_missing']); assert.equal(m2.migrated, false)
    assert.deepEqual(c2.state.calls, [], '无证据零调 C（证据核验前置拦截）')
    const led2 = readBoundaryLedger(ctx2.changeDir)
    assert.equal(led2.handoff.status, 'pending_c_apply'); assert.equal(led2.handoff.approvalRef, null, '禁止拼接 approvals/r1.json')
    // (c) pending_match + 回执在场 → already_submitted 用 C 的真实引用，零 submit
    const ctx3 = ctxFor(join(d, 'c')); const c3 = fakeMaster()
    const q3 = await armQuestion(ctx3, proposalFixture())
    await approveDelivery(ctx3.parentId, q3.questionId, q3.revision, q3.digest, 'u', { ...ctx3, moduleUrl: absent(d) })
    c3.state.pending = { project: P, parentId: ctx3.parentId, revision: 1, digest: q3.digest, manifest: q3.manifest, approvalRef: 'approvals/r1.json', submittedAt: 't' }; c3.state.maxSeenRevision = 1; c3.state.approvals.set(1, { questionId: q3.questionId, revision: 1, digest: q3.digest, answerRef: 'u' })
    const m3 = await tryMigratePendingHandoff({ ...ctx3, masterSubmitter: c3.submitter })
    assert.equal(m3.ok, true); assert.equal(m3.status, 'already_submitted'); assert.equal(readBoundaryLedger(ctx3.changeDir).handoff.approvalRef, 'approvals/r1.json'); assert.equal(submits(c3).length, 0)
    // (d) active_match + 回执缺失 → 按损坏处理（migrate 与 reconcile 两路径）
    const ctx4 = ctxFor(join(d, 'd')); const c4 = fakeMaster()
    const q4 = await armQuestion(ctx4, proposalFixture())
    await approveDelivery(ctx4.parentId, q4.questionId, q4.revision, q4.digest, 'u', { ...ctx4, moduleUrl: absent(d) })
    c4.state.active = { project: P, parentId: ctx4.parentId, revision: 1, digest: q4.digest, manifest: q4.manifest, approvalRef: 'approvals/r1.json', publishedAt: 't' }; c4.state.maxSeenRevision = 1 // 回执缺
    const m4 = await tryMigratePendingHandoff({ ...ctx4, masterSubmitter: c4.submitter })
    assert.equal(m4.ok, false); assert.deepEqual(m4.errors, ['approval_receipt_missing'])
    const led4 = readBoundaryLedger(ctx4.changeDir)
    writeFileSync(join(ctx4.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...led4, handoff: { status: 'submitted_to_master', revision: 1, digest: q4.digest, approvalRef: null } }))
    const rc4 = await reconcileHandoffWithMaster({ ...ctx4, revision: 1, digest: q4.digest, masterSubmitter: c4.submitter })
    assert.equal(rc4.ok, false); assert.deepEqual(rc4.errors, ['approval_receipt_missing'])
    assert.equal(readBoundaryLedger(ctx4.changeDir).handoff.approvalRef, null, '损坏态不得拼接 approvalRef')
    assert.equal(submits(c4).length, 0, '损坏态零 submit')
  } finally { rm(d) }
})

test('12. 迁移期间并发推进（P0-4 回归）：并发基线 / 并发草案 / 延迟返回 / 同版异摘要——身份核验拒绝旧结果覆盖，不回退不丢失', async () => {
  const d = mk()
  try {
    // (a) 并发拒拆推进至 r2：迁移结果不得用旧 r1 覆盖
    const ctx = ctxFor(join(d, 'a')); const c = fakeMaster()
    const q = await armQuestion(ctx, proposalFixture())
    await approveDelivery(ctx.parentId, q.questionId, q.revision, q.digest, 'u', { ...ctx, moduleUrl: absent(d) })
    const m2 = { ...q.manifest, items: q.manifest.items.map((i) => ({ ...i, disposition: 'in-scope', targetChildId: undefined })), children: [] }
    // 并发推进模拟（直接落盘等价另一写者已提交的合法账本态：单变更拒拆 r2）
    const commitNoSplit = (cctx, mm) => {
      const L = readBoundaryLedger(cctx.changeDir); const dg = computeManifestDigest(mm)
      writeFileSync(join(cctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...L, mode: 'single-change-rejected-split', baseline: { manifest: mm, digest: dg, revision: 2 }, currentRevision: 2, maxSeenRevision: Math.max(L.maxSeenRevision, 2), activeDraft: null, pendingQuestion: null, reassessment: { ...L.reassessment, status: 'none', baseRevision: null, targetRevision: null, digest: null, affectedIds: [], affectedChildIds: [], affectedContracts: [], pendingQuestionId: null } }))
    }
    c.state.submitHook = async () => { commitNoSplit(ctx, m2); return null }
    const m = await tryMigratePendingHandoff({ ...ctx, masterSubmitter: c.submitter })
    assert.equal(m.ok, false); assert.deepEqual(m.errors, ['revision_conflict']); assert.match(String(m.detail), /currentRevision|handoff|baseline/)
    const led = readBoundaryLedger(ctx.changeDir)
    assert.equal(led.currentRevision, 2, '不回退至 1'); assert.equal(led.mode, 'single-change-rejected-split', '并发结果不被旧 r1 覆盖'); assert.equal(led.baseline.digest !== q.digest, true)
    assert.equal(led.handoff.status, 'pending_c_apply', '迁移未写回，账本如实保持待迁移')
    // (b) 并发草案 + 待确认问题：首次迁移冲突，重跑后完成且草案/问题保留、maxSeen 不回退
    const ctx2 = ctxFor(join(d, 'b')); const c2 = fakeMaster()
    const q2 = await armQuestion(ctx2, proposalFixture())
    await approveDelivery(ctx2.parentId, q2.questionId, q2.revision, q2.digest, 'u', { ...ctx2, moduleUrl: absent(d) })
    c2.state.submitHook = async () => {
      // 并发草案只登记账本（不覆写提案文件——提案失配属既有「阻断要求重新确认」设计，另行覆盖）
      const dm = { ...q2.manifest, revision: 2, contracts: [{ id: 'k-1', provider: 'c-1', consumer: 'p', version: 'v3' }] }
      const dd = computeManifestDigest(dm)
      await upsertPendingQuestion({ ...ctx2, question: { questionId: 'q-draft', kind: 'delivery-reassessment', stageName: 'plan', stepName: 'y', parentId: ctx2.parentId, revision: 2, digest: dd, manifest: dm } })
      return null
    }
    const m2r = await tryMigratePendingHandoff({ ...ctx2, masterSubmitter: c2.submitter })
    assert.equal(m2r.ok, false); assert.deepEqual(m2r.errors, ['revision_conflict'])
    let led2 = readBoundaryLedger(ctx2.changeDir)
    assert.equal(led2.maxSeenRevision, 2, 'maxSeen 不回退'); assert.equal(led2.pendingQuestion?.questionId, 'q-draft', '待确认问题保留'); assert.equal(led2.activeDraft?.revision, 2)
    c2.state.submitHook = null
    const m2r2 = await tryMigratePendingHandoff({ ...ctx2, masterSubmitter: c2.submitter })
    assert.equal(m2r2.ok, true); assert.equal(m2r2.status, 'already_submitted')
    led2 = readBoundaryLedger(ctx2.changeDir)
    assert.equal(led2.currentRevision, 1); assert.equal(led2.maxSeenRevision, 2); assert.equal(led2.pendingQuestion?.questionId, 'q-draft'); assert.equal(led2.activeDraft?.digest, led2.pendingQuestion.digest)
    assert.equal(led2.handoff.approvalRef, 'approvals/r1.json')
    // (c) 延迟返回：C 调用挂起期间并发推进，返回后同样拒绝覆盖
    const ctx3 = ctxFor(join(d, 'c')); const c3 = fakeMaster()
    const q3 = await armQuestion(ctx3, proposalFixture())
    await approveDelivery(ctx3.parentId, q3.questionId, q3.revision, q3.digest, 'u', { ...ctx3, moduleUrl: absent(d) })
    let release = null
    c3.state.submitHook = () => new Promise((r) => { release = () => r(null) })
    const pending = tryMigratePendingHandoff({ ...ctx3, masterSubmitter: c3.submitter })
    const dl = Date.now() + 5000; while (!release) { if (Date.now() > dl) throw new Error('submit 未被调用'); await new Promise((r) => setTimeout(r, 5)) }
    const m3 = { ...q3.manifest, items: q3.manifest.items.map((i) => ({ ...i, disposition: 'in-scope', targetChildId: undefined })), children: [] }
    commitNoSplit(ctx3, m3)
    release()
    const m3r = await pending
    assert.equal(m3r.ok, false); assert.deepEqual(m3r.errors, ['revision_conflict'])
    assert.equal(readBoundaryLedger(ctx3.changeDir).currentRevision, 2)
    // (d) 同版异摘要：C 侧 pending r1 摘要与 handoff 不同 → master_state_mismatch，零 submit
    const ctx4 = ctxFor(join(d, 'd')); const c4 = fakeMaster()
    const q4 = await armQuestion(ctx4, proposalFixture())
    await approveDelivery(ctx4.parentId, q4.questionId, q4.revision, q4.digest, 'u', { ...ctx4, moduleUrl: absent(d) })
    c4.state.pending = { project: P, parentId: ctx4.parentId, revision: 1, digest: 'f'.repeat(64), manifest: q4.manifest, approvalRef: 'approvals/r1.json', submittedAt: 't' }; c4.state.maxSeenRevision = 1; c4.state.approvals.set(1, {})
    const m4 = await tryMigratePendingHandoff({ ...ctx4, masterSubmitter: c4.submitter })
    assert.equal(m4.ok, false); assert.equal(m4.state, 'pending_digest_conflict'); assert.deepEqual(m4.errors, ['pending_digest_conflict'], '错误码即 C 的 state，不折叠成泛化码'); assert.equal(submits(c4).length, 0)
  } finally { rm(d) }
})

test('13. 契约校验：inspect 缺 activeRevision / submit 缺 approvalRef → master_contract_incompatible，账本不被推进、不拼接 approvalRef', async () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    const c = fakeMaster()
    const q = await armQuestion(ctx, proposalFixture())
    c.state.inspectHook = (a, s, base) => ({ ok: true, state: 'not_found', approvalRef: null, maxSeenRevision: 0 }) // 旧形态：缺 activeRevision/pendingRevision
    const r = await approveDelivery(ctx.parentId, q.questionId, q.revision, q.digest, 'u', { ...ctx, masterSubmitter: c.submitter })
    assert.equal(r.ok, false); assert.deepEqual(r.errors, ['master_contract_incompatible']); assert.equal(submits(c).length, 0)
    let led = readBoundaryLedger(ctx.changeDir)
    assert.equal(led.currentRevision, 0); assert.equal(led.handoff.status, 'none'); assert.equal(led.pendingQuestion?.questionId, q.questionId, '问题保留供修复 C 后重试')
    c.state.inspectHook = null
    c.state.submitHook = () => ({ ok: true, status: 'written', masterRevision: 1, maxSeenRevision: 1 }) // 缺 approvalRef
    const r2 = await approveDelivery(ctx.parentId, q.questionId, q.revision, q.digest, 'u', { ...ctx, masterSubmitter: c.submitter })
    assert.equal(r2.ok, false); assert.deepEqual(r2.errors, ['master_contract_incompatible'])
    led = readBoundaryLedger(ctx.changeDir)
    assert.equal(led.handoff.status, 'none'); assert.equal(led.handoff.approvalRef, null, '缺回执引用时不得拼接')
  } finally { rm(d) }
})

test('14. 修复后独立审查修正回归：并发复评冻结态不被清空且随重编号刷新；取消再提拒绝覆盖；单槽 handoff 禁覆写；空壳基线拒绝；被拒批准不算证据', async () => {
  const d = mk()
  try {
    // (a) B-1：批准 split r1 期间另一写者登记复评 q-002（撞号 r1、maxSeen 不变 → 身份快照不变 → 步骤 ③ 放行）——复评冻结态须保留并随重编号刷新
    const ctx = ctxFor(join(d, 'a')); const c = fakeMaster()
    const q = await armQuestion(ctx, proposalFixture())
    c.state.submitHook = async () => { await armQuestion(ctx, proposalFixture({ contracts: [{ id: 'k-1', provider: 'c-1', consumer: 'p', version: 'v7' }] }), { revision: 0, manifest: q.manifest }, { questionId: 'q-002' }); return null } // 复评取号 baseline.revision+1=1 → 撞号、maxSeen 不变
    const r = await approveDelivery(ctx.parentId, q.questionId, q.revision, q.digest, 'u', { ...ctx, masterSubmitter: c.submitter })
    assert.equal(r.ok, true)
    const led = readBoundaryLedger(ctx.changeDir)
    assert.equal(led.pendingQuestion?.questionId, 'q-002', '并发复评问题保留'); assert.equal(led.pendingQuestion.revision, 2, '撞号草案重编号为 maxSeen+1')
    assert.equal(led.activeDraft.revision, 2); assert.equal(led.activeDraft.digest, led.pendingQuestion.digest)
    assert.equal(led.reassessment.status, 'pending_review', '并发复评冻结态不被批准 split 的步骤 ③ 清空（只看被批准问题的 kind）')
    assert.equal(led.reassessment.targetRevision, 2, 'targetRevision 随重编号刷新'); assert.equal(led.reassessment.digest, led.pendingQuestion.digest, 'digest 随重编号刷新')
    const fz = readBoundaryFreezeState(ctx.changeDir)
    assert.equal(fz.present, true); assert.equal(fz.hasPendingReassessment, true, 'C 侧同步消费的冻结态为真'); assert.equal(fz.targetRevision, 2)
    // (b) 取消再提：迁移等待 C 返回期间用户拒修取消并再提 r2 → 迁移拒绝以旧 r1 覆盖
    const ctx2 = ctxFor(join(d, 'b')); const c2 = fakeMaster()
    const q2 = await armQuestion(ctx2, proposalFixture())
    await approveDelivery(ctx2.parentId, q2.questionId, q2.revision, q2.digest, 'u', { ...ctx2, moduleUrl: absent(d) })
    c2.state.submitHook = async () => { await recordRejectedRevision({ ...ctx2, reason: 'user cancel', answerRef: 'u', cancel: { maxSeenRevision: 1 } }); await armQuestion(ctx2, proposalFixture({ contracts: [{ id: 'k-1', provider: 'c-1', consumer: 'p', version: 'v8' }] }), { revision: 1, manifest: q2.manifest }, { questionId: 'q-cancel' }); return null }
    const m = await tryMigratePendingHandoff({ ...ctx2, masterSubmitter: c2.submitter })
    assert.equal(m.ok, false); assert.deepEqual(m.errors, ['revision_conflict'])
    const led2 = readBoundaryLedger(ctx2.changeDir)
    assert.equal(led2.pendingQuestion?.questionId, 'q-cancel', '取消再提的新问题保留'); assert.equal(led2.maxSeenRevision, 2, 'maxSeen 不回退'); assert.equal(led2.currentRevision, 1)
    assert.equal(led2.handoff.status, 'pending_c_apply'); assert.equal(led2.handoff.revision, 1, '旧 r1 交接未被覆盖也未被伪称迁移')
    // (c) 单槽 handoff：r1 待迁移期间再批准 r2 → pending_handoff_in_flight，r1 载荷不被覆写
    const ctx3 = ctxFor(join(d, 'c'))
    const q3 = await armQuestion(ctx3, proposalFixture())
    await approveDelivery(ctx3.parentId, q3.questionId, q3.revision, q3.digest, 'u', { ...ctx3, moduleUrl: absent(d) })
    const q3b = await armQuestion(ctx3, proposalFixture({ contracts: [{ id: 'k-1', provider: 'c-1', consumer: 'p', version: 'v9' }] }), { revision: 1, manifest: q3.manifest }, { questionId: 'q-3b' })
    const r3b = await approveDelivery(ctx3.parentId, q3b.questionId, q3b.revision, q3b.digest, 'u', { ...ctx3, moduleUrl: absent(d) })
    assert.equal(r3b.ok, false); assert.deepEqual(r3b.errors, ['pending_handoff_in_flight']); assert.equal(r3b.inFlight.revision, 1)
    const led3 = readBoundaryLedger(ctx3.changeDir)
    assert.equal(led3.handoff.revision, 1); assert.equal(led3.handoff.pendingManifest.revision, 1, 'r1 交接载荷未被覆写'); assert.equal(led3.pendingQuestion?.questionId, 'q-3b', '新问题保留待迁移后重批')
    // (d) 空壳基线拒绝：账本既无吻合 pendingManifest 也无匹配基线时 reconcile → manifest_unavailable，零写入
    const ctx4 = ctxFor(join(d, 'd')); const c4 = fakeMaster()
    const q4 = await armQuestion(ctx4, proposalFixture())
    await approveDelivery(ctx4.parentId, q4.questionId, q4.revision, q4.digest, 'u', { ...ctx4, masterSubmitter: c4.submitter })
    const led4 = readBoundaryLedger(ctx4.changeDir)
    writeFileSync(join(ctx4.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...led4, baseline: null, currentRevision: 0, handoff: { status: 'none', revision: null, digest: null, approvalRef: null } }))
    const rc4 = await reconcileHandoffWithMaster({ ...ctx4, revision: q4.revision, digest: q4.digest, masterSubmitter: c4.submitter })
    assert.equal(rc4.ok, false); assert.equal(rc4.state, 'manifest_unavailable')
    const led4b = readBoundaryLedger(ctx4.changeDir)
    assert.equal(led4b.baseline, null, '拒绝写入摘要与清单不一致的空壳基线'); assert.equal(led4b.currentRevision, 0)
    // (e) 被 C 拒绝后的批准标记 superseded，不再作为补回执证据
    const ctx5 = ctxFor(join(d, 'e')); const c5 = fakeMaster()
    const q5 = await armQuestion(ctx5, proposalFixture())
    c5.state.pending = { project: P, parentId: ctx5.parentId, revision: 1, digest: 'f'.repeat(64), manifest: q5.manifest, approvalRef: 'approvals/r1.json', submittedAt: 't' }; c5.state.maxSeenRevision = 1; c5.state.approvals.set(1, {})
    const r5 = await approveDelivery(ctx5.parentId, q5.questionId, q5.revision, q5.digest, 'u', { ...ctx5, masterSubmitter: c5.submitter })
    assert.equal(r5.ok, false); assert.deepEqual(r5.errors, ['pending_digest_conflict'])
    const led5 = readBoundaryLedger(ctx5.changeDir)
    assert.equal(led5.handoff.status, 'none', 'C 明确拒绝 → 回退 handoff')
    assert.equal(led5.decisions.find((x) => x.outcome === 'approved').superseded, true, '被拒批准标记 superseded')
    // 把 C 侧改为同摘要但回执缺失，账本 handoff 手工置回 pending_c_apply（pendingApproval 为空）→ 不得把被拒批准当证据补回执
    c5.state.pending = { project: P, parentId: ctx5.parentId, revision: 1, digest: q5.digest, manifest: q5.manifest, approvalRef: 'approvals/r1.json', submittedAt: 't' }; c5.state.approvals.delete(1)
    writeFileSync(join(ctx5.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...led5, handoff: { status: 'pending_c_apply', revision: 1, digest: q5.digest, approvalRef: null, pendingManifest: q5.manifest, pendingApproval: null } }))
    const submitsBefore = submits(c5).length
    const m5 = await tryMigratePendingHandoff({ ...ctx5, masterSubmitter: c5.submitter })
    assert.equal(m5.ok, false); assert.deepEqual(m5.errors, ['approval_evidence_missing'], '被拒批准不得作为补回执证据'); assert.equal(submits(c5).length, submitsBefore, '零 submit')
  } finally { rm(d) }
})

// ═════════════════════════════════════════════════════════════════════════════════════════════
// brainstorm 段（task-03 追加）：早退前置核对、4 条回答消费路径拦截与确定性裁决、pendingQuestion 精确绑定、
// 后补目录重绑、恢复展示一致且零写盘、user-inputs 仅采「- 输入：」、legacy_master_conflict、无提案零拦截
// ═════════════════════════════════════════════════════════════════════════════════════════════
const { ensureDeliveryPendingQuestion, interceptDeliveryConfirmation, consumeDeliveryAnswer, checkBrainstormDeliveryUnresolved, deliveryControlledOptions } = await load('src/run/complete.js')
const { recordRunInputToUserInputs } = await load('src/run/stage.js')
const { makeRepo, initChange, seedStage, runCLI, cleanup: cleanupCli } = await import('./_cli-step-harness.mjs')
test.after(() => cleanupCli())

function splitProposal(childrenDir = '2026-12-14-child-a') {
  return { schemaVersion: 1, mode: 'split-proposal', sourceRefs: [{ id: 'A0', text: '平台侧事实读取' }, { id: 'D1', text: '内核建包' }],
    items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: '事实读取可用', disposition: 'in-scope' }, { id: 'i-d1', sourceRef: 'D1', acceptance: '子包按修订建包', disposition: 'split-child', targetChildId: 'c-kernel' }],
    children: [{ id: 'c-kernel', dir: childrenDir, required: true, acceptanceRefs: ['i-d1'] }], dependencies: [{ from: 'i-a0', to: 'i-d1', phase: 'execute' }], contracts: [{ id: 'k-submit', provider: 'c-kernel', consumer: 'parent', version: 'v1' }] }
}
const singleProposal = { schemaVersion: 1, mode: 'single-change-with-triage', sourceRefs: [{ id: 'A0', text: '唯一目标' }], items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: '唯一验收', disposition: 'in-scope' }], children: [], dependencies: [], contracts: [] }
const silence = (fn) => { const oe = console.error, ol = console.log; console.error = () => {}; console.log = () => {}; try { return fn() } finally { console.error = oe; console.log = ol } }

test('15. ensureDeliveryPendingQuestion：首次检测挂起绑定 (brainstorm, stepName)、幂等复用、单目标零落盘、结构非法/历史 MASTER 冲突 fail-closed', async () => {
  const d = mk(); const ctx = ctxFor(d); writeProposal(ctx, splitProposal())
  const r1 = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: '对话式探索与需求澄清', changeName: ctx.parentId, specBase: ctx.specBase, cwd: d })
  assert.equal(r1.created, true); assert.equal(r1.question.kind, 'delivery-split'); assert.equal(r1.question.stageName, 'brainstorm'); assert.equal(r1.question.stepName, '对话式探索与需求澄清')
  assert.ok(/^dq-r1-[0-9a-f]{8}$/.test(r1.question.questionId), 'questionId 形态 dq-r<revision>-<digest8>')
  const led = readBoundaryLedger(ctx.changeDir); assert.equal(led.pendingQuestion.questionId, r1.question.questionId); assert.equal(led.activeDraft.revision, 1); assert.equal(led.mode, 'split-proposal')
  const r2 = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: '其他步骤', changeName: ctx.parentId, specBase: ctx.specBase, cwd: d })
  assert.equal(r2.created, false); assert.equal(r2.question.stepName, '对话式探索与需求澄清', '已挂起则原样返回（不改绑）')
  assert.equal(await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 'x', changeName: '2026-12-14-no-proposal', specBase: ctx.specBase, cwd: d }), null, '无提案文件 → null')
  // 单目标：零落盘
  const d3 = mk(); const ctx3 = ctxFor(d3); writeProposal(ctx3, singleProposal)
  const r4 = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 'x', changeName: ctx3.parentId, specBase: ctx3.specBase, cwd: d3 })
  assert.equal(r4.question, null); assert.equal(existsSync(join(ctx3.changeDir, 'delivery-boundary.json')), false, '单目标无取舍 → 零写盘零文件')
  // 结构非法（tbd 冒充）→ proposal_invalid；历史无头 MASTER 并存 → legacy_master_conflict
  const d4 = mk(); const ctx4 = ctxFor(d4); writeProposal(ctx4, { ...splitProposal(), items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: 'x', disposition: 'tbd' }, { id: 'i-d1', sourceRef: 'D1', acceptance: 'y', disposition: 'in-scope' }] })
  await assert.rejects(() => ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 'x', changeName: ctx4.parentId, specBase: ctx4.specBase, cwd: d4 }), (e) => e.code === 'proposal_invalid' && /tbd/.test(e.message))
  const d5 = mk(); const ctx5 = ctxFor(d5); writeProposal(ctx5, splitProposal()); writeFileSync(join(ctx5.changeDir, 'MASTER.md'), '# MASTER\n历史总纲（无 schema 头）\n')
  await assert.rejects(() => ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 'x', changeName: ctx5.parentId, specBase: ctx5.specBase, cwd: d5 }), (e) => e.code === 'legacy_master_conflict')
  // A 缺席/unknowns 透传：assess 产物带 availableRepos/blockedRegisteredRepos/unknownFacts（不推「不支持」）
  assert.ok(Array.isArray(r1.assessment.availableRepos) && Array.isArray(r1.assessment.unknownFacts) && r1.assessment.toolSupported === false || typeof r1.assessment.toolSupported === 'boolean', '能力事实分类字段在场')
  for (const x of [d, d3, d4, d5]) rm(x)
})

test('16. interceptDeliveryConfirmation：revise 不授权；approve 无 C 诚实 pending_c_apply / 有 C 真实回执；拒拆/拒修落账本；步骤不匹配 → null；后补目录重绑', async () => {
  const d = mk(); const ctx = ctxFor(d)
  writeProposal(ctx, splitProposal())
  const { question: pq } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: '分段展示设计', changeName: ctx.parentId, specBase: ctx.specBase, cwd: d })
  const base = { stageName: 'brainstorm', stepName: '分段展示设计', changeName: ctx.parentId, specBase: ctx.specBase, cwd: d }
  assert.equal(await interceptDeliveryConfirmation({ ...base, stageName: 'plan', answer: '继续' }), null, '阶段不匹配不干预')
  assert.equal(await interceptDeliveryConfirmation({ ...base, stepName: '提出 2-3 种方案', answer: '继续' }), null, '步骤不匹配不干预（不误伤无关 wait 步）')
  for (const a of ['继续', '好', '方案A', '同意但 D1 延期', '确认']) {
    const r = await silence(async () => interceptDeliveryConfirmation({ ...base, answer: a }))
    assert.equal(r.blocked, true); assert.equal(r.decisionKind, 'revise'); assert.equal(r.reason, 'not_a_decision', `「${a}」归 revise 不授权`)
  }
  assert.equal(readBoundaryLedger(ctx.changeDir).decisions.length, 0, 'revise 不写任何决策')
  // approve 无 C：pending_c_apply、零 master.json/approvals
  const tok = deliveryControlledOptions(pq)[0]
  const ra = await silence(async () => interceptDeliveryConfirmation({ ...base, answer: tok, moduleUrl: absent(d), isTTY: true }))
  assert.equal(ra.blocked, false); assert.equal(ra.decisionKind, 'approve'); assert.equal(ra.result.handoffStatus, 'pending_c_apply'); assert.equal(ra.result.approvalRef, null)
  const la = readBoundaryLedger(ctx.changeDir); assert.equal(la.baseline.revision, 1); assert.equal(la.pendingQuestion, null); assert.equal(la.handoff.status, 'pending_c_apply')
  assert.equal(existsSync(join(ctx.changeDir, 'master.json')), false); assert.equal(existsSync(join(ctx.changeDir, 'approvals')), false)
  assert.equal(await interceptDeliveryConfirmation({ ...base, answer: tok }), null, '批准后 pendingQuestion 已清 → 不再拦截')
  // 有 C：submitted_to_master + 真实 approvalRef（expectedRevision=0 首版）
  const d2 = mk(); const ctx2 = ctxFor(d2); writeProposal(ctx2, splitProposal()); const c2 = fakeMaster()
  await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx2.parentId, specBase: ctx2.specBase, cwd: d2 })
  const ra2 = await silence(async () => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: ctx2.parentId, specBase: ctx2.specBase, cwd: d2, answer: '确认拆分', masterSubmitter: c2.submitter, isTTY: true }))
  assert.equal(ra2.blocked, false); assert.equal(ra2.result.handoffStatus, 'submitted_to_master'); assert.equal(ra2.result.approvalRef, 'approvals/r1.json'); assert.deepEqual(submits(c2)[0], ['submit', 1, 0], 'expectedRevision=activeRevision=0 首版')
  // 拒拆
  const d3 = mk(); const ctx3 = ctxFor(d3); writeProposal(ctx3, splitProposal())
  await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx3.parentId, specBase: ctx3.specBase, cwd: d3 })
  const rs = await silence(async () => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: ctx3.parentId, specBase: ctx3.specBase, cwd: d3, answer: '不拆', isTTY: true }))
  assert.equal(rs.blocked, false); assert.equal(rs.decisionKind, 'reject_split')
  const ls = readBoundaryLedger(ctx3.changeDir); assert.equal(ls.mode, 'single-change-rejected-split'); assert.equal(ls.pendingQuestion, null); assert.equal(ls.baseline.revision, 1); assert.equal(existsSync(join(ctx3.changeDir, 'approvals')), false)
  // 拒修（须针对已有批准基线的 delivery-reassessment 问题；首次拆分问题回答「拒绝修订」属跨类型必须阻断）
  const d4 = mk(); const ctx4 = ctxFor(d4); const c4 = fakeMaster(); writeProposal(ctx4, splitProposal())
  const q4split = (await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx4.parentId, specBase: ctx4.specBase, cwd: d4 })).question
  const crossReject = await silence(async () => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: ctx4.parentId, specBase: ctx4.specBase, cwd: d4, answer: '拒绝修订' }))
  assert.equal(crossReject.blocked, true); assert.equal(crossReject.reason, 'decision_kind_mismatch', '首次拆分问题回答「拒绝修订」不构成合法裁决')
  assert.equal(readBoundaryLedger(ctx4.changeDir).pendingQuestion.questionId, q4split.questionId, '跨类型回答不清空问题')
  await silence(async () => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: ctx4.parentId, specBase: ctx4.specBase, cwd: d4, answer: '确认拆分', masterSubmitter: c4.submitter, isTTY: true }))
  writeProposal(ctx4, { ...splitProposal(), items: [...splitProposal().items, { id: 'i-new', sourceRef: 'D1', acceptance: '新增交付项', disposition: 'in-scope' }] })
  await ensureDeliveryPendingQuestion({ stageName: 'plan', stepName: 'p', changeName: ctx4.parentId, specBase: ctx4.specBase, cwd: d4 })
  const rr = await silence(async () => interceptDeliveryConfirmation({ stageName: 'plan', stepName: 'p', changeName: ctx4.parentId, specBase: ctx4.specBase, cwd: d4, answer: '拒绝修订', isTTY: true }))
  assert.equal(rr.blocked, false); assert.equal(rr.decisionKind, 'reject_revision'); assert.equal(readBoundaryLedger(ctx4.changeDir).reassessment.status, 'rejected')
  assert.equal(readBoundaryLedger(ctx4.changeDir).baseline.revision, 1, '拒修保留旧批准基线'); assert.equal(readBoundaryLedger(ctx4.changeDir).handoff.status, 'submitted_to_master', '拒修保留旧交付状态/已完成证据')
  // 后补目录致 digest 变化：刷新 pendingQuestion + 旧 token 失效
  const d5 = mk(); const ctx5 = ctxFor(d5); writeProposal(ctx5, splitProposal())
  const { question: pq5 } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx5.parentId, specBase: ctx5.specBase, cwd: d5 })
  writeProposal(ctx5, splitProposal('2026-12-14-child-renamed'))
  const rc = await silence(async () => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: ctx5.parentId, specBase: ctx5.specBase, cwd: d5, answer: deliveryControlledOptions(pq5)[0] }))
  assert.equal(rc.blocked, true); assert.equal(rc.reason, 'digest_changed')
  const l5 = readBoundaryLedger(ctx5.changeDir); assert.notEqual(l5.pendingQuestion.digest, pq5.digest, 'pendingQuestion 已刷新为新摘要'); assert.equal(l5.pendingQuestion.stepName, 's'); assert.equal(l5.baseline, null, '旧 token 未授权任何推进')
  // consumeDeliveryAnswer = ensure + intercept 一体
  const d6 = mk(); const ctx6 = ctxFor(d6); writeProposal(ctx6, splitProposal())
  const r6 = await silence(async () => consumeDeliveryAnswer({ stageName: 'brainstorm', stepName: 's6', changeName: ctx6.parentId, specBase: ctx6.specBase, cwd: d6, answer: '继续' }))
  assert.equal(r6.blocked, true); assert.equal(readBoundaryLedger(ctx6.changeDir).pendingQuestion.stepName, 's6', '首次检测即挂起并绑定本步')
  for (const x of [d, d2, d3, d4, d5, d6]) rm(x)
})

test('17. checkBrainstormDeliveryUnresolved：未决拆分提案 → 阻断早退/收口；已批准或拒拆 → 放行；无提案 → null', async () => {
  const d = mk(); const ctx = ctxFor(d)
  assert.equal(await checkBrainstormDeliveryUnresolved({ changeName: ctx.parentId, specBase: ctx.specBase, cwd: d }), null, '无提案零干预')
  writeProposal(ctx, splitProposal())
  const b1 = await checkBrainstormDeliveryUnresolved({ changeName: ctx.parentId, specBase: ctx.specBase, cwd: d })
  assert.equal(b1.kind, 'unresolved_proposal'); assert.match(b1.message, /禁止早退转单包 flow/)
  await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx.parentId, specBase: ctx.specBase, cwd: d })
  const b2 = await checkBrainstormDeliveryUnresolved({ changeName: ctx.parentId, specBase: ctx.specBase, cwd: d })
  assert.equal(b2.kind, 'pending_question'); assert.match(b2.message, /受控选项/)
  await silence(async () => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: ctx.parentId, specBase: ctx.specBase, cwd: d, answer: '不拆', isTTY: true }))
  assert.equal(await checkBrainstormDeliveryUnresolved({ changeName: ctx.parentId, specBase: ctx.specBase, cwd: d }), null, '拒拆后放行')
  const d2 = mk(); const ctx2 = ctxFor(d2); writeProposal(ctx2, singleProposal)
  assert.equal(await checkBrainstormDeliveryUnresolved({ changeName: ctx2.parentId, specBase: ctx2.specBase, cwd: d2 }), null, '单目标无取舍放行')
  // 批准后：提案未发生承诺级变动（仅 acceptance 文案外的普通变化＝摘要同）→ 放行；承诺级变动（新增交付项）→ 旧批准不得复用于新版
  const d3 = mk(); const ctx3 = ctxFor(d3); writeProposal(ctx3, splitProposal())
  await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx3.parentId, specBase: ctx3.specBase, cwd: d3 })
  await silence(async () => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: ctx3.parentId, specBase: ctx3.specBase, cwd: d3, answer: '不拆', isTTY: true }))
  const d4 = mk(); const ctx4 = ctxFor(d4); writeProposal(ctx4, splitProposal())
  const { question: pq4 } = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx4.parentId, specBase: ctx4.specBase, cwd: d4 })
  await silence(async () => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: ctx4.parentId, specBase: ctx4.specBase, cwd: d4, answer: deliveryControlledOptions(pq4)[0], isTTY: true }))
  assert.equal(await checkBrainstormDeliveryUnresolved({ changeName: ctx4.parentId, specBase: ctx4.specBase, cwd: d4 }), null, '批准后提案未变 → 放行（旧批准有效）')
  writeProposal(ctx4, { ...splitProposal(), items: [...splitProposal().items, { id: 'i-new', sourceRef: 'D1', acceptance: '新增交付项', disposition: 'in-scope' }] })
  const b4 = await checkBrainstormDeliveryUnresolved({ changeName: ctx4.parentId, specBase: ctx4.specBase, cwd: d4 })
  assert.equal(b4.kind, 'commitment_changed'); assert.match(b4.message, /旧批准不得用于新版/)
  // 复评挂起后：pendingQuestion 形态阻断，受控选项指向复评确认
  const r4 = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctx4.parentId, specBase: ctx4.specBase, cwd: d4 })
  assert.equal(r4.question.kind, 'delivery-reassessment', '基线后承诺变动 → 复评问题'); assert.equal(r4.question.revision, 2, 'targetRevision=baseline+1')
  const b5 = await checkBrainstormDeliveryUnresolved({ changeName: ctx4.parentId, specBase: ctx4.specBase, cwd: d4 })
  assert.equal(b5.kind, 'pending_question')
  for (const x of [d, d2, d3, d4]) rm(x)
})

/** CLI 夹具：真实 git 临时仓 + 真实 brainstorm 步骤 schema（先让 CLI 初始化再 seed） */
async function cliBrainstormRepo(prefix, stepsSpec) {
  const { cwd, specBase } = makeRepo(prefix)
  const cn = '2026-12-14-cli-delivery'
  const pm = await initChange(cwd, specBase, cn)
  runCLI(['--dir', cwd, 'run', 'brainstorm', '--change', cn], { cwd })
  const names = (await pm.read(cwd, cn)).stages.brainstorm.steps.map((s) => s.name)
  await seedStage(pm, cwd, cn, 'brainstorm', stepsSpec(names))
  const changeDir = join(specBase, 'changes', cn)
  mkdirSync(changeDir, { recursive: true })
  return { cwd, specBase, cn, pm, names, changeDir }
}
const done3 = (names) => [{ name: names[0], status: 'completed' }, { name: names[1], status: 'completed' }, { name: names[2], status: 'waiting', waitReason: '等待用户回答需求问题', waitRound: 1 }]
const run = (cwd, args, env) => runCLI(['--dir', cwd, 'run', 'brainstorm', ...args], { cwd, env, timeout: 90000 })

test('18. 路径③ --continue --answer：绑定步骤「继续」被拦（不落盘答案、保持 waiting）；受控 token 放行并记账；不误伤无关 waiting 步', async () => {
  const R = await cliBrainstormRepo('cli-dlv-c-', done3)
  try {
    writeFileSync(join(R.changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
    const r1 = await run(R.cwd, ['--continue', '--answer', '继续', '--change', R.cn])
    assert.notEqual(r1.status, 0, '「继续」归 revise → exit≠0')
    assert.match(r1.combined, /不授权/); assert.match(r1.combined, /受控选项/)
    let p = await R.pm.read(R.cwd, R.cn); const st = p.stages.brainstorm.steps[2]
    assert.equal(st.status, 'waiting', '步骤保持 waiting'); assert.equal(st.waitAnswer, undefined, '答案未落盘')
    const led = readBoundaryLedger(R.changeDir); assert.equal(led.pendingQuestion.stepName, R.names[2], 'pendingQuestion 精确绑定当前 waiting 步')
    const tok = deliveryControlledOptions(led.pendingQuestion)[0]
    await writeGrantFor(R.cwd, R.specBase, R.cn)
    const r2 = await run(R.cwd, ['--continue', '--answer', tok, '--change', R.cn])
    assert.equal(r2.status, 0, `受控 token 放行：${r2.combined.slice(-400)}`)
    p = await R.pm.read(R.cwd, R.cn); assert.equal(p.stages.brainstorm.steps[2].waitAnswer, tok, 'waitAnswer=受控 token')
    const led2 = readBoundaryLedger(R.changeDir); assert.equal(led2.baseline.revision, 1)
    // C（master-manifest）落地后真实 CLI 子进程可见三契约：handoff=submitted_to_master 且 C 真实回执在场；
    // 无 C 诚实降级（pending_c_apply 零建包）形态由 16/17 等用例经 moduleUrl 隔离覆盖（2026-12-14-master-lifecycle 落地后校准）
    assert.ok(['pending_c_apply', 'submitted_to_master'].includes(led2.handoff.status), `handoff 三步交接状态：${led2.handoff.status}`)
    if (led2.handoff.status === 'submitted_to_master') {
      assert.equal(led2.handoff.approvalRef, 'approvals/r1.json', 'approvalRef 只来自 C 真实回执')
      assert.equal(existsSync(join(R.changeDir, 'approvals', 'r1.json')), true, '独立批准回执由 CLI 写出')
    } else {
      assert.equal(existsSync(join(R.changeDir, 'master.json')), false)
    }
    // 不误伤：新问题绑定步骤 4（pending，经 --wait 挂起）；步骤 3 处于普通 waiting → 回答步骤 3 不被拦截
    await seedStage(R.pm, R.cwd, R.cn, 'brainstorm', [{ name: R.names[0], status: 'completed' }, { name: R.names[1], status: 'completed' }, { name: R.names[2], status: 'completed' }, { name: R.names[3], status: 'pending' }])
    const rr = await run(R.cwd, ['--wait', '--reason', '请选择方案', '--change', R.cn])
    assert.equal(rr.status, 0, `步骤 4 --wait 挂起：${rr.combined.slice(-300)}`)
    const led3 = readBoundaryLedger(R.changeDir)
    // 上一轮已批准 r1 → 账本有 baseline；对当前提案重算 → 需再确认（复评形态）才绑定；若无需确认则 pendingQuestion 为空——两种形态均须「不误伤」
    await seedStage(R.pm, R.cwd, R.cn, 'brainstorm', [{ name: R.names[0], status: 'completed' }, { name: R.names[1], status: 'completed' }, { name: R.names[2], status: 'waiting', waitReason: '普通澄清' }, { name: R.names[3], status: 'pending' }])
    const pqBefore = readBoundaryLedger(R.changeDir)?.pendingQuestion?.stepName ?? null
    const r3 = await run(R.cwd, ['--continue', '--answer', '子包 B 负责账本', '--change', R.cn])
    assert.equal(r3.status, 0, `绑定其他步骤的 pendingQuestion 不拦截本步普通回答：${r3.combined.slice(-300)}`)
    assert.equal(readBoundaryLedger(R.changeDir)?.pendingQuestion?.stepName ?? null, pqBefore, 'pendingQuestion 不变（未被本步消费）')
  } finally { rm(R.cwd) }
})

test('19. 路径① --done --answer 解 waiting 步 + 路径② priorConfirmed 屏蔽 + 路径④ burst + 早退守卫 + 零提案零拦截 + legacy 冲突 + --input 落盘 + 渲染零写盘', async () => {
  // 路径①：--done --answer 对已 waiting 的绑定步
  {
    const R = await cliBrainstormRepo('cli-dlv-d1-', done3)
    try {
      writeFileSync(join(R.changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
      const r1 = await run(R.cwd, ['--done', '--answer', '确认', '--output', '摘要', '--change', R.cn])
      assert.notEqual(r1.status, 0, '路径①「确认」被拦'); assert.match(r1.combined, /不授权/)
      let p = await R.pm.read(R.cwd, R.cn); assert.equal(p.stages.brainstorm.steps[2].status, 'waiting', '仍 waiting')
      const tok = deliveryControlledOptions(readBoundaryLedger(R.changeDir).pendingQuestion)[0]
      await writeGrantFor(R.cwd, R.specBase, R.cn)
      const r2 = await run(R.cwd, ['--done', '--answer', tok, '--output', '摘要', '--change', R.cn])
      assert.equal(r2.status, 0, `路径① token 放行 --done：${r2.combined.slice(-500)}`)
      p = await R.pm.read(R.cwd, R.cn); assert.equal(p.stages.brainstorm.steps[2].status, 'completed', '步骤 completed'); assert.equal(readBoundaryLedger(R.changeDir).baseline.revision, 1)
    } finally { rm(R.cwd) }
  }
  // 路径②：未 waiting + requiresWait + --answer；前置步同 waitReason 已确认 → 旧码自动跳过，现须屏蔽
  {
    const R = await cliBrainstormRepo('cli-dlv-d2-', (n) => [{ name: n[0], status: 'completed' }, { name: n[1], status: 'completed' }, { name: n[2], status: 'completed', waitReason: '等待用户选择方案', waitAnswer: '确认' }, { name: n[3], status: 'pending' }])
    try {
      writeFileSync(join(R.changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
      const { upsertPendingQuestion: up, assessDelivery: asd } = await load('src/delivery-boundary.js')
      const { resolveCanonicalProjectIdentity: resolveProj } = await load('src/delivery-canonical.js')
      const projX = resolveProj({ cwd: R.cwd, specBase: R.specBase })
      const a = asd(splitProposal().sourceRefs, null, [], splitProposal(), { project: projX, parentId: R.cn })
      await up({ changeDir: R.changeDir, specBase: R.specBase, project: projX, changeId: R.cn, question: { questionId: 'q-cli', kind: 'delivery-split', stageName: 'brainstorm', stepName: R.names[3], parentId: R.cn, revision: a.revision, digest: a.digest, manifest: a.questionPayload.manifest, sourceRefs: splitProposal().sourceRefs } })
      // 渲染/恢复路径读取 pendingQuestion 展示受控选项（与 --wait 同口径）且严格零写盘
      const ledBytes = readFileSync(join(R.changeDir, 'delivery-boundary.json'), 'utf8')
      const rRen = await run(R.cwd, ['--change', R.cn])
      assert.match(rRen.stdout, /待确认问题/); assert.match(rRen.stdout, /受控选项：approve:/, '渲染展示受控选项（与 --wait 同口径）')
      assert.equal(readFileSync(join(R.changeDir, 'delivery-boundary.json'), 'utf8'), ledBytes, '渲染前后账本逐字节一致（零写盘）')
      const r1 = await run(R.cwd, ['--done', '--answer', '继续', '--output', '摘要', '--change', R.cn])
      assert.notEqual(r1.status, 0, '路径② priorConfirmed 不再自动跳过：「继续」被拦'); assert.match(r1.combined, /不授权/)
      const p = await R.pm.read(R.cwd, R.cn); assert.equal(p.stages.brainstorm.steps[3].status, 'pending'); assert.equal(p.stages.brainstorm.steps[3].waitAnswer, undefined, '未写入自动跳过的 waitAnswer')
    } finally { rm(R.cwd) }
  }
  // 路径④ burst：--done --answer 经 completeStepBurst → completeStep 同口径拦截
  {
    const R = await cliBrainstormRepo('cli-dlv-d4-', done3)
    try {
      writeFileSync(join(R.changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
      const r1 = await run(R.cwd, ['--done', '--answer', '好', '--change', R.cn], { ...process.env, SILLYSPEC_STAGE_BURST: '1' })
      assert.notEqual(r1.status, 0, 'burst 路径「好」被拦'); assert.match(r1.combined, /不授权/)
      const p = await R.pm.read(R.cwd, R.cn); assert.equal(p.stages.brainstorm.steps[2].status, 'waiting')
    } finally { rm(R.cwd) }
  }
  // 早退守卫：Step 2 --done 时存在未决拆分提案 → 阻断；无提案零拦截；--wait 挂起受控确认 → 不拆 → 放行
  {
    const R = await cliBrainstormRepo('cli-dlv-e-', (n) => [{ name: n[0], status: 'completed' }, { name: n[1], status: 'pending' }])
    try {
      const r0 = await run(R.cwd, ['--done', '--output', '规模较小建议走轻量', '--change', R.cn])
      assert.equal(r0.status, 0, `无提案 --done 零拦截：${r0.combined.slice(-300)}`)
    } finally { rm(R.cwd) }
    const R2 = await cliBrainstormRepo('cli-dlv-e2-', (n) => [{ name: n[0], status: 'completed' }, { name: n[1], status: 'pending' }])
    try {
      writeFileSync(join(R2.changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
      const r1 = await run(R2.cwd, ['--done', '--output', '规模较小建议走轻量', '--change', R2.cn])
      assert.notEqual(r1.status, 0, '存在未决拆分提案禁止早退'); assert.match(r1.combined, /禁止早退转单包 flow/)
      const p = await R2.pm.read(R2.cwd, R2.cn); assert.equal(p.stages.brainstorm.steps[1].status, 'pending', '未推进')
      const rw = await run(R2.cwd, ['--wait', '--reason', '确认交付拆分', '--change', R2.cn])
      assert.equal(rw.status, 0, `--wait 挂起：${rw.combined.slice(-300)}`); assert.match(rw.combined, /交付边界专属确认已挂起/)
      const pw = await R2.pm.read(R2.cwd, R2.cn); assert.deepEqual(JSON.parse(pw.stages.brainstorm.steps[1].waitOptions), deliveryControlledOptions(readBoundaryLedger(R2.changeDir).pendingQuestion), 'waitOptions = 受控选项（approve token/不拆/拒绝修订）')
      await writeGrantFor(R2.cwd, R2.specBase, R2.cn)
      const r2 = await run(R2.cwd, ['--continue', '--answer', '不拆', '--change', R2.cn])
      assert.equal(r2.status, 0, `「不拆」消费：${r2.combined.slice(-300)}`)
      const r3 = await run(R2.cwd, ['--done', '--output', '用户不拆，按单变更走轻量', '--change', R2.cn])
      assert.equal(r3.status, 0, `拒拆后 --done 放行：${r3.combined.slice(-300)}`)
    } finally { rm(R2.cwd) }
  }
  // legacy_master_conflict：无头 MASTER + 提案 → --done fail-closed
  {
    const R = await cliBrainstormRepo('cli-dlv-lm-', (n) => [{ name: n[0], status: 'completed' }, { name: n[1], status: 'pending' }])
    try {
      writeFileSync(join(R.changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
      writeFileSync(join(R.changeDir, 'MASTER.md'), '# MASTER\n历史总纲\n')
      const r1 = await run(R.cwd, ['--done', '--output', 'x', '--change', R.cn])
      assert.notEqual(r1.status, 0); assert.match(r1.combined, /legacy_master_conflict/)
    } finally { rm(R.cwd) }
  }
  // --input 原话落盘（首次启动，多行整块）+ 续跑去重；渲染含「交付边界」只读块且零写盘；恢复渲染展示受控选项
  {
    const R = await cliBrainstormRepo('cli-dlv-in-', (n) => [{ name: n[0], status: 'completed' }, { name: n[1], status: 'pending' }])
    try {
      const inputText = '多行原话第一行；动机\n\n成功标准：\n- 标准一\n- 标准二'
      const rIn = await run(R.cwd, ['--change', R.cn, '--input', inputText])
      assert.equal(rIn.status, 0, `首次启动 --input：${rIn.combined.slice(-200)}`)
      const uip = join(R.specBase, '.runtime', 'user-inputs.md')
      assert.ok(existsSync(uip), 'user-inputs.md 已落盘'); const md = readFileSync(uip, 'utf8')
      assert.ok(md.includes('- 输入：' + inputText), '多行输入块完整落盘（非仅首行）')
      const before = readFileSync(uip, 'utf8')
      await run(R.cwd, ['--change', R.cn, '--input', inputText])
      assert.equal(readFileSync(uip, 'utf8'), before, '续跑同文去重')
      // recordRunInputToUserInputs 纯函数：同根同形态条目头
      const r2 = recordRunInputToUserInputs({ stageName: 'brainstorm', changeName: R.cn, inputText: '另一条原话', platformOpts: {}, specBase: R.specBase })
      assert.equal(r2.recorded, true); assert.match(readFileSync(uip, 'utf8'), new RegExp(`\\| ${R.cn} \\| brainstorm: --input（run 启动）\\n- 输入：另一条原话`))
      // 提案在场时渲染含「交付边界」只读块且零写盘
      writeFileSync(join(R.changeDir, 'delivery-proposal.json'), JSON.stringify(splitProposal()))
      const rRen = await run(R.cwd, ['--change', R.cn])
      assert.match(rRen.stdout, /交付边界/); assert.match(rRen.stdout, /提案在场/)
      assert.equal(existsSync(join(R.changeDir, 'delivery-boundary.json')), false, '渲染零写盘：无账本生成')
      assert.match(rRen.stdout, /提案尚未经专属确认/, '无账本时提示禁止早退与挂起确认出路')
      assert.equal(existsSync(join(R.changeDir, 'delivery-boundary.json')), false, '再次渲染仍零写盘')
    } finally { rm(R.cwd) }
  }
})

// ═════════════════════════════════════════════════════════════════════════════════════════════
// flow 段（task-05 追加）：三分支自检与零落盘、adopt 拒收拆分态、verify-drafts/approve/done 拆分前门（--upgrade-thick 引导）、
// approve 随批写账本（single-change-with-triage 基线）、autopilot/续跑不跳过 done 复核
// ═════════════════════════════════════════════════════════════════════════════════════════════
const { spawnSync, execFileSync } = await import('node:child_process')
const CLI_ROOT = join(HERE, '..')
const CLI_BIN = join(CLI_ROOT, 'src', 'index.js')

function flowRepo(prefix) {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  const cli = (args) => spawnSync(process.execPath, [CLI_BIN, ...args], { cwd, encoding: 'utf8', timeout: 120000, env: { ...process.env, SILLYSPEC_WATCHER: '0', SILLYSPEC_SESSION_ID: 'b-entry-flow-test' } })
  return { cwd, cli, specBase: join(cwd, '.sillyspec') }
}
const FLOW_INPUT = '交付范围提示与轻量道前门验证\n动机：验证 flow 三分支接线\n\n成功标准：\n- 行为 X\n- 行为 Y'

/** 把 v2 骨架工件答齐（与 flow-verify-drafts.test 同款变换） */
function answerFlowDocs(dir) {
  const d = readFileSync(join(dir, 'design.md'), 'utf8')
  writeFileSync(join(dir, 'design.md'), d
    .replace(/(## 做法概述\n)/, '$1接入交付边界前门，普通单目标零影响。\n')
    .replace(/(## 接口契约\n)/, '$1无接口变更。\n')
    .replace(/(## 边界与并发（盲维四问——每问必答，答不了即设计缺口）\n)/, '$11. 乱序：时点快照。\n2. 并发：账本短锁。\n3. 切换：账本机本位。\n4. 作用域：project 身份隔离。\n')
    .replace(/(## 风险与死路\n)/, '$1最大风险是前门漏拦，回归锚保底。\n')
    .replace(/(## 入口与边界\n)/, '$1| flow start | 自检提示 | 高 | 既有命令 | 无 |\n'))
  const r = readFileSync(join(dir, 'requirements.md'), 'utf8')
  writeFileSync(join(dir, 'requirements.md'), r
    .replace(/- （待撰写[^）]*）/g, '- 变更落地后必须满足行为 X。')
    .replace(/^(FR-\d{2}): （待填[^）]*）$/gm, (m, n) => `${n}: test/delivery-boundary-entry.test.mjs「flow 段」`))
}
const splitFlowProposal = (dir = '2026-12-14-child-a') => ({ schemaVersion: 1, mode: 'split-proposal', sourceRefs: [{ id: 'A0', text: '目标一' }, { id: 'D1', text: '目标二' }],
  items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: '一', disposition: 'in-scope' }, { id: 'i-d1', sourceRef: 'D1', acceptance: '二', disposition: 'split-child', targetChildId: 'c-k' }],
  children: [{ id: 'c-k', dir, required: true, acceptanceRefs: ['i-d1'] }], dependencies: [], contracts: [] })
const triageFlowProposal = () => ({ schemaVersion: 1, mode: 'single-change-with-triage', sourceRefs: [{ id: 'A0', text: '唯一目标' }],
  items: [{ id: 'i-a', sourceRef: 'A0', acceptance: '验收一', disposition: 'in-scope' }, { id: 'i-b', sourceRef: 'A0', acceptance: '延期项', disposition: 'deferred', deferTargetOrReviewCondition: '下一迭代复查' }],
  children: [], dependencies: [], contracts: [],
  // 证据块（D-001@v2 / D-006@v1）：items 含 deferred 时必填（task-02 起 ensure/前门校验）
  architectureAssessment: { deliveryUnits: [{ sourceRef: 'A0', independentValue: false, lifecycle: 'shared', governanceNeed: false }], masterNecessity: { required: false, rationale: '完整原始范围仅一个交付单元，单变更可完整承接' }, phaseSplitKind: 'none', masterAlternative: { viable: false, summary: '无独立交付治理需要' }, deferrals: [{ itemId: 'i-b', kind: 'optional-vision', trigger: '' }] } })

test('20. flow start fresh：交付范围提示输出 + 普通单目标零交付文件零拦截；verify-drafts --json boundaryViolations=[]', async () => {
  const R = flowRepo('flow-fresh-')
  try {
    const r = R.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', '2026-12-14-t5-fresh', '--input', FLOW_INPUT])
    assert.equal(r.status, 0, `flow start 成功：${(r.stdout + r.stderr).slice(-400)}`)
    assert.match(r.stdout, /📦 交付范围提示：--input 原文含 2 条成功标准/, '复用 extractSuccessCriteria 机械计数输出')
    assert.match(r.stdout, /多条验收标准\/多需求\/多模块可单变更完整承接/, '多目标/取舍出路指引在场（D-016@v1 口径：多条验收/多模块可单变更，仅取舍或三条件才预段）')
    assert.ok(!r.stdout.includes('交付边界自检'), '无结构载体 → 自检行零输出（普通单目标零税）')
    const dir = join(R.specBase, 'changes', '2026-12-14-t5-fresh')
    assert.equal(existsSync(join(dir, 'delivery-proposal.json')), false, '单目标零 proposal')
    assert.equal(existsSync(join(dir, 'delivery-boundary.json')), false, '单目标零 ledger')
    const vd = R.cli(['flow', 'verify-drafts', '--change', '2026-12-14-t5-fresh', '--json'])
    const j = JSON.parse(vd.stdout)
    assert.deepEqual(j.boundaryViolations, [], '普通单目标 boundaryViolations=[]')
    // 重入（resume）零异常：不带 --input 仍恢复成功、零交付文件
    const r2 = R.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', '2026-12-14-t5-fresh'])
    assert.equal(r2.status, 0, 'resume 恢复成功')
    assert.equal(existsSync(join(dir, 'delivery-boundary.json')), false, 'resume 零交付文件')
  } finally { rm(R.cwd) }
})

test('21. adopt 拒收拆分态；轻量道 split 前门：verify-drafts/approve/done 贯穿硬拦并引导 --upgrade-thick（autopilot 不绕过）', async () => {
  // adopt 拒收拆分态（头脑风暴产物 + split proposal）
  {
    const R = flowRepo('flow-adopt-split-')
    try {
      const cn = '2026-12-14-adopt-split'
      const dir = join(R.specBase, 'changes', cn)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'proposal.md'), '# 提案\n\n## 动机\nx\n')
      writeFileSync(join(dir, 'design.md'), '# 设计\n')
      writeFileSync(join(dir, 'delivery-proposal.json'), JSON.stringify(splitFlowProposal()))
      const r = R.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cn])
      assert.equal(r.status, 2, `adopt 拆分态拒收 exit 2（实际 ${r.status}）`)
      assert.match(r.stdout + r.stderr, /轻量道不承载拆分审批/, '拒收文案')
      assert.match(r.stdout + r.stderr, /--upgrade-thick/, '引导 --upgrade-thick')
      assert.equal(existsSync(join(dir, 'flow-state.yaml')), false, '拒收零写 flow-state')
    } finally { rm(R.cwd) }
  }
  // adopt 放行拒拆态（single-change-rejected-split 账本）并输出自检行
  {
    const R = flowRepo('flow-adopt-rej-')
    try {
      const cn = '2026-12-14-adopt-rej'
      const dir = join(R.specBase, 'changes', cn)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'proposal.md'), '# 提案\n\n## 动机\nx\n')
      writeFileSync(join(dir, 'design.md'), '# 设计\n')
      const { resolveCanonicalProjectIdentity: resolveProj2 } = await load('src/delivery-canonical.js')
      const projR = resolveProj2({ cwd: R.cwd, specBase: R.specBase })
      const m = { project: projR, parentId: cn, revision: 1, items: [], children: [], dependencies: [], contracts: [] }
      writeFileSync(join(dir, 'delivery-boundary.json'), JSON.stringify({ schemaVersion: 1, project: projR, changeId: cn, mode: 'single-change-rejected-split', sourceRefs: [], currentRevision: 1, maxSeenRevision: 1, baseline: { manifest: m, digest: computeManifestDigest(m), revision: 1 }, activeDraft: null, pendingQuestion: null, reassessment: { status: 'none', baseRevision: null, targetRevision: null, digest: null, affectedIds: [], affectedChildIds: [], affectedContracts: [], pendingQuestionId: null, recordedAt: null }, pendingRequests: [], handoff: { status: 'none', revision: null, digest: null, approvalRef: null }, revisions: [], decisions: [] }))
      const r = R.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cn])
      assert.equal(r.status, 0, `adopt 拒拆态放行：${(r.stdout + r.stderr).slice(-400)}`)
      assert.match(r.stdout, /用户已明确不拆/, '自检行输出拒拆态')
      assert.equal(existsSync(join(dir, 'flow-state.yaml')), true, 'adopt 写入 flow-state')
    } finally { rm(R.cwd) }
  }
  // 轻量道 split 前门：verify-drafts / approve / done 全程硬拦
  {
    const R = flowRepo('flow-split-gate-')
    try {
      const cn = '2026-12-14-t5-split'
      const r0 = R.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--input', FLOW_INPUT, '--autopilot'])
      assert.equal(r0.status, 0, `flow start --autopilot：${(r0.stdout + r0.stderr).slice(-300)}`)
      const dir = join(R.specBase, 'changes', cn)
      answerFlowDocs(dir)
      writeFileSync(join(dir, 'delivery-proposal.json'), JSON.stringify(splitFlowProposal()))
      const vd = R.cli(['flow', 'verify-drafts', '--change', cn])
      assert.equal(vd.status, 1, 'verify-drafts 拆分态 exit 1'); assert.match(vd.stdout + vd.stderr, /交付边界拆分态/, 'verify-drafts 点位拆分态'); assert.match(vd.stdout + vd.stderr, /--upgrade-thick/)
      const ap = R.cli(['flow', 'approve', '--change', cn, '--user-confirmed'])
      assert.equal(ap.status, 1, 'approve 拆分态 exit 1'); assert.match(ap.stdout + ap.stderr, /轻量道不承载拆分审批/); assert.match(ap.stdout + ap.stderr, /--upgrade-thick/)
      const dn = R.cli(['flow', 'done', '--change', cn])
      assert.equal(dn.status, 1, 'flow done 拆分态 exit 1（autopilot 不绕过）'); assert.match(dn.stdout + dn.stderr, /交付边界复核拒收/, 'done 前置拒收点位'); assert.match(dn.stdout + dn.stderr, /--upgrade-thick/)
    } finally { rm(R.cwd) }
  }
})

test('22. approve 单变更取舍提案随 spec_approved 同批写账本基线（single-change-with-triage r1，thin_approved）；拆分歧义不存在于账本路径', async () => {
  const R = flowRepo('flow-triage-')
  try {
    const cn = '2026-12-14-t5-triage'
    const r0 = R.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--input', FLOW_INPUT])
    assert.equal(r0.status, 0)
    const dir = join(R.specBase, 'changes', cn)
    answerFlowDocs(dir)
    writeFileSync(join(dir, 'delivery-proposal.json'), JSON.stringify(triageFlowProposal()))
    // 结构合法 + triage advisory 不阻断 verify-drafts
    const vd = R.cli(['flow', 'verify-drafts', '--change', cn, '--json'])
    const j = JSON.parse(vd.stdout)
    assert.equal(j.passed, true, `triage 提案通过 verify-drafts：${JSON.stringify(j.violations)}`)
    assert.deepEqual(j.boundaryViolations, [], 'boundaryViolations 空')
    assert.ok((j.advisories || []).some((a) => /交付取舍/.test(a)), 'triage advisory 在场')
    const ap = R.cli(['flow', 'approve', '--change', cn, '--user-confirmed'])
    assert.equal(ap.status, 0, `approve 成功：${(ap.stdout + ap.stderr).slice(-400)}`)
    assert.match(ap.stdout, /单变更取舍\/拒拆映射已随批准记入 delivery-boundary\.json/, '批准同批写账本回显')
    const led = readBoundaryLedger(dir)
    assert.equal(led.mode, 'single-change-with-triage'); assert.equal(led.baseline.revision, 1); assert.equal(led.handoff.status, 'none')
    assert.equal(led.decisions.some((d) => d.outcome === 'thin_approved'), true, 'thin_approved 决策留痕')
    assert.equal(existsSync(join(dir, 'master.json')), false, '零触碰 master.json')
    assert.equal(existsSync(join(dir, 'approvals')), false, '零触碰 approvals/')
  } finally { rm(R.cwd) }
})

test('23. reconcile 跨锁身份核验（D-012@v1 补齐）：跨 C inspect 期间账本交接身份变化（handoff/mode）→ revision_conflict 拒绝以旧结果覆盖', async () => {
  const d = mk(); const ctx = ctxFor(d); const c = fakeMaster()
  try {
    const q = await armQuestion(ctx, proposalFixture())
    const r0 = await silence(async () => approveDelivery(ctx.parentId, q.questionId, q.revision, q.digest, 'u1', { ...ctx, moduleUrl: absent(d) }))
    assert.equal(r0.ok, true); assert.equal(readBoundaryLedger(ctx.changeDir).handoff.status, 'pending_c_apply')
    // C 侧已有同修订 pending + 回执；在 reconcile 的无 B 锁 inspect 窗口，另一写者改账本 handoff（身份字段变化）
    c.state.pending = { revision: 1, digest: q.digest }; c.state.approvals.set(1, { project: readBoundaryLedger(ctx.changeDir).project, parentId: ctx.parentId, questionId: q.questionId, revision: 1, digest: q.digest, answerRef: 'u1' }); c.state.maxSeenRevision = 1
    c.state.inspectHook = async () => {
      const L = readBoundaryLedger(ctx.changeDir)
      writeFileSync(join(ctx.changeDir, 'delivery-boundary.json'), JSON.stringify({ ...L, handoff: { status: 'none', revision: null, digest: null, approvalRef: null } }))
      return null
    }
    const rc = await silence(async () => reconcileHandoffWithMaster({ ...ctx, revision: q.revision, digest: q.digest, masterSubmitter: c.submitter }))
    assert.equal(rc.ok, false, '身份变化 → 拒绝覆盖')
    assert.equal(rc.state, 'revision_conflict'); assert.match(rc.detail || '', /handoffStatus/, 'detail 列出变化字段')
    assert.equal(readBoundaryLedger(ctx.changeDir).handoff.status, 'none', '账本未被旧结果覆盖')
  } finally { rm(d) }
})

// ═════════════════════════════════════════════════════════════════════════════════════════════
// 外部核查第二轮（P0-1/P0-3）回归：项目身份绕过（回答路径）、diffDelivery 影响集合补齐
// ═════════════════════════════════════════════════════════════════════════════════════════════

test('24. P0-1 回答消费路径项目身份绕过：账本/提案复制到身份不同项目后，approve token 不得以账本自述 project 放行', async () => {
  const dX = mk(); const dY = mk(); const ctxX = ctxFor(dX); const ctxY = ctxFor(dY)
  try {
    writeProposal(ctxX, proposalFixture())
    const q = await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: ctxX.changeId, specBase: ctxX.specBase, cwd: dX })
    assert.equal(q.created, true)
    // 复制提案与账本到项目 Y（身份不同：非 git 目录按 realpath 哈希，X/Y 必不同）
    writeFileSync(join(ctxY.changeDir, 'delivery-proposal.json'), readFileSync(join(ctxX.changeDir, 'delivery-proposal.json')))
    writeFileSync(join(ctxY.changeDir, 'delivery-boundary.json'), readFileSync(join(ctxX.changeDir, 'delivery-boundary.json')))
    const tok = deliveryControlledOptions(q.question)[0]
    const r = await silence(async () => interceptDeliveryConfirmation({ stageName: 'brainstorm', stepName: 's', changeName: ctxY.changeId, specBase: ctxY.specBase, cwd: dY, answer: tok, moduleUrl: absent(dY) }))
    assert.equal(r.blocked, true, '不同项目目录不得以账本自述身份放行')
    assert.equal(r.reason, 'project_identity_mismatch')
    assert.equal(readBoundaryLedger(ctxY.changeDir).handoff.status, 'none', '账本未被推进')
    assert.equal(readBoundaryLedger(ctxY.changeDir).decisions.length, 0, '零决策写入')
  } finally { rm(dX); rm(dY) }
})

test('25. P0-3 diffDelivery 影响集合补齐：转移覆盖新旧子包、依赖端点归属、契约新增/删除/provider/consumer/version、children 语义字段；普通文件零触发', () => {
  const base = { project: 'project:t', parentId: 'p', revision: 1,
    items: [
      { id: 'i-1', sourceRef: 'A', acceptance: 'a', disposition: 'split-child', targetChildId: 'C1' },
      { id: 'i-2', sourceRef: 'B', acceptance: 'b', disposition: 'split-child', targetChildId: 'C2' },
      { id: 'i-3', sourceRef: 'C', acceptance: 'c', disposition: 'in-scope' },
    ],
    children: [{ id: 'C1', dir: '2026-12-14-c1', required: true, acceptanceRefs: ['i-1'] }, { id: 'C2', dir: '2026-12-14-c2', required: true, acceptanceRefs: ['i-2'] }, { id: 'C3', dir: '2026-12-14-c3', required: false, acceptanceRefs: [] }],
    dependencies: [{ from: 'i-1', to: 'i-2', phase: 'execute' }],
    contracts: [{ id: 'k-1', provider: 'C1', consumer: 'C2', version: 'v1' }],
  }
  const sort = (xs) => [...xs].sort()
  assert.equal(diffDelivery(base, structuredClone(base)).hasCommitmentChange, false, '同清单零变动')
  // ① 交付项转移 C1→C3：影响集合须同时覆盖旧子包 C1 与新子包 C3
  const transfer = structuredClone(base); transfer.items[0].targetChildId = 'C3'
  const dT = diffDelivery(base, transfer)
  assert.equal(dT.hasCommitmentChange, true); assert.deepEqual(dT.movedItems, ['i-1']); assert.deepEqual(sort(dT.affectedChildIds), ['C1', 'C3'])
  // ② 依赖 phase 变更：按新旧依赖端点及其交付归属计算影响集合（i-1→C1、i-2→C2）
  const dep = structuredClone(base); dep.dependencies[0].phase = 'plan'
  const dD = diffDelivery(base, dep)
  assert.equal(dD.hasCommitmentChange, true); assert.deepEqual(dD.changedDependencies, ['i-1→i-2']); assert.deepEqual(sort(dD.affectedChildIds), ['C1', 'C2'])
  // ③ 契约版本变更：覆盖 provider 与 consumer 所属子包
  const ver = structuredClone(base); ver.contracts[0].version = 'v2'
  const dV = diffDelivery(base, ver)
  assert.equal(dV.hasCommitmentChange, true); assert.deepEqual(dV.changedContracts, ['k-1']); assert.deepEqual(sort(dV.affectedChildIds), ['C1', 'C2'])
  // ④ 新增契约：触发复评并覆盖新旧相关子包
  const add = structuredClone(base); add.contracts.push({ id: 'k-2', provider: 'C2', consumer: 'C3', version: 'v1' })
  const dA = diffDelivery(base, add)
  assert.equal(dA.hasCommitmentChange, true, '新增契约属承诺级变动'); assert.ok(dA.changedContracts.includes('k-2')); assert.deepEqual(sort(dA.affectedChildIds), ['C2', 'C3'])
  // ⑤ 修改契约 consumer：语义变化触发并覆盖新旧 consumer 子包
  const cons = structuredClone(base); cons.contracts[0].consumer = 'C3'
  const dC = diffDelivery(base, cons)
  assert.equal(dC.hasCommitmentChange, true, '契约 consumer 变化属承诺级变动'); assert.deepEqual(dC.changedContracts, ['k-1']); assert.deepEqual(sort(dC.affectedChildIds), ['C1', 'C2', 'C3'])
  // ⑥ children[].dir 变化：批准摘要已变，必须触发复评并影响该子包
  const dir = structuredClone(base); dir.children[0].dir = '2026-12-14-c1-renamed'
  const dR = diffDelivery(base, dir)
  assert.equal(dR.hasCommitmentChange, true, 'children.dir 变化属承诺级变动'); assert.deepEqual(sort(dR.affectedChildIds), ['C1'])
  // ⑦ children required/acceptanceRefs 变化同样触发；新增/删除子包覆盖新旧
  const req = structuredClone(base); req.children[0].required = false
  assert.equal(diffDelivery(base, req).hasCommitmentChange, true, 'children.required 变化触发')
  const refs = structuredClone(base); refs.children[0].acceptanceRefs = ['i-1', 'i-2']
  assert.equal(diffDelivery(base, refs).hasCommitmentChange, true, 'children.acceptanceRefs 变化触发')
  const childAdd = structuredClone(base); childAdd.children.push({ id: 'C4', dir: '2026-12-14-c4', required: true, acceptanceRefs: [] })
  const dCA = diffDelivery(base, childAdd)
  assert.equal(dCA.hasCommitmentChange, true, '新增子包触发'); assert.ok(sort(dCA.affectedChildIds).includes('C4'))
  const childDel = structuredClone(base); childDel.children = childDel.children.filter((c) => c.id !== 'C3')
  assert.equal(diffDelivery(base, childDel).hasCommitmentChange, true, '删除子包触发')
  // ⑧ 普通实现文件增减（非清单字段）零触发，不得简单冻结全部子包
  const ordinary = structuredClone(base); ordinary.reassessmentReason = '新增 src/ordinary.js'
  const dO = diffDelivery(base, ordinary)
  assert.equal(dO.hasCommitmentChange, false); assert.deepEqual(dO.affectedChildIds, [])
})

test('26. P0-1 轻量道项目身份绕过：复制到身份不同项目目录的账本/提案在 adopt 与 verify-drafts/approve/done 均硬拦 project_identity_mismatch', async () => {
  // 源项目 X：真实 ensure 产生账本（project=当前项目身份）
  const RX = flowRepo('flow-id-x-')
  const cnX = '2026-12-14-id-source'
  try {
    const r0 = RX.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cnX, '--input', FLOW_INPUT])
    assert.equal(r0.status, 0)
    const dirX = join(RX.specBase, 'changes', cnX)
    writeFileSync(join(dirX, 'delivery-proposal.json'), JSON.stringify(triageFlowProposal()))
    const { ensureDeliveryPendingQuestion: ensure2 } = await load('src/run/complete.js')
    const { resolveCanonicalProjectIdentity: resolveP } = await load('src/delivery-canonical.js')
    const q = await ensure2({ stageName: 'brainstorm', stepName: 's', changeName: cnX, specBase: RX.specBase, cwd: RX.cwd })
    assert.equal(q.created, true)
    const projX = resolveP({ cwd: RX.cwd, specBase: RX.specBase })
    assert.equal(readBoundaryLedger(dirX).project, projX, '源项目账本身份=当前项目')
    // 目标项目 Y：adopt 收编入口
    const RY = flowRepo('flow-id-y-')
    const cnY = '2026-12-14-id-target'
    const dirY = join(RY.specBase, 'changes', cnY)
    mkdirSync(dirY, { recursive: true })
    writeFileSync(join(dirY, 'proposal.md'), '# 提案\n')
    writeFileSync(join(dirY, 'design.md'), '# 设计\n')
    writeFileSync(join(dirY, 'delivery-proposal.json'), readFileSync(join(dirX, 'delivery-proposal.json')))
    writeFileSync(join(dirY, 'delivery-boundary.json'), readFileSync(join(dirX, 'delivery-boundary.json')))
    const ra = RY.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cnY])
    assert.equal(ra.status, 2, `adopt 身份失配拒收：${(ra.stdout + ra.stderr).slice(-300)}`)
    assert.match(ra.stdout + ra.stderr, /身份失配|project_identity_mismatch/)
    assert.equal(existsSync(join(dirY, 'flow-state.yaml')), false, '拒收零写 flow-state')
    // 目标项目 Y2：已立项轻量变更后复制账本 → verify-drafts/approve/done 同源硬拦
    const RZ = flowRepo('flow-id-z-')
    const cnZ = '2026-12-14-id-fresh'
    const rz = RZ.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cnZ, '--input', FLOW_INPUT, '--autopilot'])
    assert.equal(rz.status, 0)
    const dirZ = join(RZ.specBase, 'changes', cnZ)
    answerFlowDocs(dirZ)
    writeFileSync(join(dirZ, 'delivery-proposal.json'), readFileSync(join(dirX, 'delivery-proposal.json')))
    writeFileSync(join(dirZ, 'delivery-boundary.json'), readFileSync(join(dirX, 'delivery-boundary.json')))
    const vd = RZ.cli(['flow', 'verify-drafts', '--change', cnZ, '--json'])
    const j = JSON.parse(vd.stdout)
    assert.ok((j.boundaryViolations || []).some((v) => /project_identity_mismatch/.test(v)), `verify-drafts 点名身份失配：${JSON.stringify(j.boundaryViolations)}`)
    const ap = RZ.cli(['flow', 'approve', '--change', cnZ, '--user-confirmed'])
    assert.equal(ap.status, 1); assert.match(ap.stdout + ap.stderr, /project_identity_mismatch/)
    const dn = RZ.cli(['flow', 'done', '--change', cnZ])
    assert.equal(dn.status, 1); assert.match(dn.stdout + dn.stderr, /project_identity_mismatch/)
    assert.equal(readBoundaryLedger(dirZ).project, projX, '账本未被改写为他项目身份')
  } finally { rm(RX.cwd) }
})

test('27. P0-3 diffDelivery 批准语义字段补齐：items 来源/延期条件/取消依据/里程碑、children responsibility、contracts summary 变化触发；普通字段零触发', () => {
  const base = { project: 'project:t', parentId: 'p', revision: 1,
    items: [
      { id: 'i-1', sourceRef: 'A', acceptance: 'a', disposition: 'split-child', targetChildId: 'C1', milestone: 'M1' },
      { id: 'i-2', sourceRef: 'B', acceptance: 'b', disposition: 'deferred', deferTargetOrReviewCondition: '下一轮复查' },
      { id: 'i-3', sourceRef: 'C', acceptance: 'c', disposition: 'cancelled', cancelEvidence: '用户 2026-12-15 裁决' },
    ],
    children: [{ id: 'C1', dir: '2026-12-14-c1', required: true, acceptanceRefs: ['i-1'], responsibility: '内核' }],
    dependencies: [], contracts: [{ id: 'k-1', provider: 'C1', consumer: 'p', version: 'v1', summary: '提交契约' }] }
  const clone = () => structuredClone(base)
  const mut = (fn) => { const x = clone(); fn(x); return x }
  const cases = [
    ['sourceRef', mut((x) => { x.items[0].sourceRef = 'A2' })],
    ['deferTargetOrReviewCondition', mut((x) => { x.items[1].deferTargetOrReviewCondition = '下季度复查' })],
    ['cancelEvidence', mut((x) => { x.items[2].cancelEvidence = '用户改口' })],
    ['milestone', mut((x) => { x.items[0].milestone = 'M2' })],
    ['children.responsibility', mut((x) => { x.children[0].responsibility = '账本' })],
    ['contracts.summary', mut((x) => { x.contracts[0].summary = '新契约摘要' })],
  ]
  for (const [label, next] of cases) {
    const d = diffDelivery(base, next)
    assert.equal(d.hasCommitmentChange, true, `${label} 变化属承诺级变动`)
    assert.ok(d.affectedIds.length > 0 || d.affectedChildIds.length > 0, `${label} 影响集合非空`)
  }
  assert.equal(diffDelivery(base, { ...clone(), reassessmentReason: '普通实现文件' }).hasCommitmentChange, false, '非清单字段零触发')
})

test('28. readProposal 显式增加 architectureAssessment 字段（在场原样透出 / 缺失 null）', () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    const block = { deliveryUnits: [{ sourceRef: 'src-1', independentValue: true, lifecycle: 'distinct', governanceNeed: true }], masterNecessity: { required: false, rationale: 'x' }, phaseSplitKind: 'delivery', masterAlternative: { viable: false, summary: 'y' }, deferrals: [] }
    writeProposal(ctx, { mode: 'split-proposal', sourceRefs: [{ id: 'src-1' }], items: [{ id: 'i-a', sourceRef: 'src-1', acceptance: 'A', disposition: 'in-scope' }], architectureAssessment: block })
    assert.deepEqual(readProposal(ctx.changeDir).architectureAssessment, block)
    writeProposal(ctx, { mode: 'single-change', sourceRefs: [], items: [] })
    assert.equal(readProposal(ctx.changeDir).architectureAssessment, null)
  } finally { rm(d) }
})

test('29. upsertPendingQuestion 显式写入三留痕字段（shown / summary / cardPresented）且 deliveryStateIssues 返回空数组', async () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    const { deliveryStateIssues } = await load('src/delivery-boundary.js')
    const manifest = { project: P, parentId: ctx.parentId, revision: 1, items: [], children: [], dependencies: [], contracts: [] }
    await upsertPendingQuestion({ changeDir: ctx.changeDir, specBase: ctx.specBase, project: P, changeId: ctx.changeId,
      question: { questionId: 'q-001', kind: 'delivery-split', stageName: 'brainstorm', stepName: 'x', parentId: ctx.parentId, revision: 1, digest: 'abc', manifest, sourceRefs: [],
        masterAlternativeShown: true, masterAlternativeSummary: '第二期跨仓适配独立交付', masterAlternativeCardPresented: false } })
    const pq = readBoundaryLedger(ctx.changeDir).pendingQuestion
    assert.equal(pq.masterAlternativeShown, true)
    assert.equal(pq.masterAlternativeSummary, '第二期跨仓适配独立交付')
    assert.equal(pq.masterAlternativeCardPresented, false)
    assert.equal(pq.questionId, 'q-001')
    assert.deepEqual(deliveryStateIssues(readBoundaryLedger(ctx.changeDir)), [])
  } finally { rm(d) }
})

test('30. 存量 question 无三留痕字段 → 写入 shown=false / summary=null / cardPresented=null（缺省兜底），账本仍一致', async () => {
  const d = mk(); const ctx = ctxFor(d)
  try {
    const { deliveryStateIssues } = await load('src/delivery-boundary.js')
    const manifest = { project: P, parentId: ctx.parentId, revision: 1, items: [], children: [], dependencies: [], contracts: [] }
    await upsertPendingQuestion({ changeDir: ctx.changeDir, specBase: ctx.specBase, project: P, changeId: ctx.changeId,
      question: { questionId: 'q-002', kind: 'delivery-split', stageName: 'brainstorm', stepName: 'x', parentId: ctx.parentId, revision: 1, digest: 'def', manifest, sourceRefs: [] } })
    const pq = readBoundaryLedger(ctx.changeDir).pendingQuestion
    assert.equal(pq.masterAlternativeShown, false)
    assert.equal(pq.masterAlternativeSummary, null)
    assert.equal(pq.masterAlternativeCardPresented, null)
    assert.deepEqual(deliveryStateIssues(readBoundaryLedger(ctx.changeDir)), [])
  } finally { rm(d) }
})

test('31. 轻量道统一前门（D-010@v1）：含 deferred 缺证据块 → verify-drafts boundaryViolations 含 architecture_assessment_invalid、flow approve 拒且零写账本', async () => {
  const R = flowRepo('flow-arch-gate-')
  try {
    const cn = '2026-12-14-t5-arch-gate'
    const r0 = R.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--input', FLOW_INPUT])
    assert.equal(r0.status, 0)
    const dir = join(R.specBase, 'changes', cn)
    answerFlowDocs(dir)
    const p = triageFlowProposal(); delete p.architectureAssessment
    writeFileSync(join(dir, 'delivery-proposal.json'), JSON.stringify(p))
    const vd = R.cli(['flow', 'verify-drafts', '--change', cn, '--json'])
    const j = JSON.parse(vd.stdout)
    assert.equal(j.passed, false, '缺证据块 verify-drafts 不全过')
    assert.ok((j.boundaryViolations || []).some((v) => /architecture_assessment_invalid/.test(v)), `boundaryViolations 点名证据块：${JSON.stringify(j.boundaryViolations)}`)
    const ap = R.cli(['flow', 'approve', '--change', cn, '--user-confirmed'])
    assert.notEqual(ap.status, 0, 'approve 被前门拦')
    assert.equal(existsSync(join(dir, 'delivery-boundary.json')), false, '零写账本（recordThinLaneBoundaryOnApprove 未写 thin_approved 基线）')
  } finally { rm(R.cwd) }
})

test('32. 轻量道 approve 输出 MASTER 备选（viable=true）+ thin_approved 三留痕字段（D-011@v1 / R-10）', async () => {
  const R = flowRepo('flow-arch-alt-')
  try {
    const cn = '2026-12-14-t5-arch-alt'
    const r0 = R.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--input', FLOW_INPUT])
    assert.equal(r0.status, 0)
    const dir = join(R.specBase, 'changes', cn)
    answerFlowDocs(dir)
    const p = triageFlowProposal()
    p.architectureAssessment.masterAlternative = { viable: true, summary: '第二期跨仓适配独立交付，可走 MASTER 统一分期' }
    writeFileSync(join(dir, 'delivery-proposal.json'), JSON.stringify(p))
    const vd = R.cli(['flow', 'verify-drafts', '--change', cn, '--json'])
    assert.equal(JSON.parse(vd.stdout).passed, true, `带合法证据块 verify-drafts 通过：${vd.stdout.slice(-300)}`)
    const ap = R.cli(['flow', 'approve', '--change', cn, '--user-confirmed'])
    assert.equal(ap.status, 0, `approve 成功：${(ap.stdout + ap.stderr).slice(-300)}`)
    assert.match(ap.stdout, /MASTER 备选（已评估可行）/, '轻量道 approve 输出含备选块（R-3 gap 闭合）')
    assert.match(ap.stdout, /第二期跨仓适配独立交付/)
    const led = readBoundaryLedger(dir)
    const d = led.decisions.find((x) => x.outcome === 'thin_approved')
    assert.equal(d.masterAlternativeShown, true, 'thin_approved 记 shown=true')
    assert.match(d.masterAlternativeSummary, /MASTER 统一分期/)
    assert.equal(d.masterAlternativeCardPresented, null, 'autopilot/无确认卡 → cardPresented 恒 null')
    assert.match(d.reason, /channel=user-confirmed/, 'reason 注明 channel')
  } finally { rm(R.cwd) }
})
