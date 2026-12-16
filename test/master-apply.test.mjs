/**
 * master-apply.test.mjs — C 子包契约与锁单测（task-01）及建包/增量应用 e2e（task-02 追加）
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import {
  submitApprovedPending, cancelPendingRevision, inspectMasterRevision,
  readMaster, readApprovalRecord, classifyDefect,
  recordApplyIntent, publishApproved, withMasterEditContext, masterPathFor, approvalPathFor,
} from '../src/master-manifest.js'
import { computeManifestDigest } from '../src/delivery-canonical.js'
import { resolveLockPath } from '../src/delivery-lock.js'
import { applyApproved, precheckApply, generateSkeleton, patchMissing } from '../src/master-apply.js'
import { fourpieceSkeletons } from '../src/change-scaffold.js'

const P = 'project:test-master'
const PARENT = '2026-12-14-test-parent'

function tmpSpec() { return mkdtempSync(join(tmpdir(), `master-m-${randomBytes(4).toString('hex')}-`)) }
function manifest(project, parentId, revision, childId = '2026-12-15-child-a', over = {}) {
  return {
    project, parentId, revision,
    items: [{ id: 'i-a', sourceRef: 'S-1', acceptance: '交付 A', disposition: 'split-child', targetChildId: childId }],
    children: [{ id: childId, dir: childId, required: true, responsibility: '子包 A', acceptanceRefs: ['i-a'] }],
    dependencies: [], contracts: [],
    ...over,
  }
}
function payload(project, parentId, revision, m = manifest(project, parentId, revision), extra = {}) {
  const digest = computeManifestDigest(m)
  const approval = { project, parentId, questionId: `dq-r${revision}-${digest.slice(0, 8)}`, revision, digest, answerRef: 'u-answer', ...(extra.approvalOver || {}) }
  return { project, parentId, revision, digest, manifest: m, approval, expectedRevision: extra.expectedRevision ?? 0, specBase: extra.specBase }
}
function publishViaCtx(specBase, project, parentId, revision, digest) {
  return withMasterEditContext({ project, parentId, specBase }, (token) => {
    recordApplyIntent({ revision, digest, startedAt: '2026-12-15T00:00:00.000Z', expectedSkeletonDigests: {} }, { lockedContext: token })
    return publishApproved({ project, parentId, revision, digest, specBase }, { lockedContext: token })
  })
}

test('R3-C-01 首次提交/幂等/窗口1/已发布与 history 完整结构', async () => {
  const specBase = tmpSpec()
  try {
    const ins0 = await inspectMasterRevision({ project: P, parentId: PARENT, revision: 1, digest: 'a'.repeat(64), specBase })
    assert.equal(ins0.ok, true); assert.equal(ins0.state, 'not_found'); assert.equal(ins0.activeRevision, 0); assert.equal(ins0.pendingRevision, null); assert.equal(ins0.approvalRef, null); assert.equal(ins0.maxSeenRevision, 0)

    const a1 = payload(P, PARENT, 1, undefined, { specBase })
    const r1 = await submitApprovedPending(a1)
    assert.equal(r1.ok, true); assert.equal(r1.status, 'written'); assert.equal(r1.approvalRef, 'approvals/r1.json'); assert.equal(r1.masterRevision, 1); assert.equal(r1.maxSeenRevision, 1)
    assert.equal(existsSync(masterPathFor(specBase, PARENT)), true)
    assert.equal(existsSync(approvalPathFor(specBase, PARENT, 1)), true)
    const ins1 = await inspectMasterRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, specBase })
    assert.equal(ins1.state, 'pending_match'); assert.equal(ins1.activeRevision, 0); assert.equal(ins1.pendingRevision, 1); assert.equal(ins1.approvalRef, 'approvals/r1.json')
    const rec = readApprovalRecord({ specBase, parentId: PARENT, revision: 1 })
    for (const k of ['project', 'parentId', 'questionId', 'revision', 'digest', 'answerRef']) assert.ok(rec[k] != null && rec[k] !== '', `回执缺 ${k}`)
    const master = readMaster({ specBase, parentId: PARENT })
    assert.equal(master.schemaVersion, 1); assert.equal(master.maxSeenRevision, 1); assert.equal(master.pending.revision, 1); assert.equal(master.active, null)
    for (const k of ['items', 'children', 'dependencies', 'contracts', 'approvalRef', 'submittedAt']) assert.ok(k in master.pending, `pending 缺 ${k}`)
    assert.equal('publishedAt' in master.pending, false)

    const idem = await submitApprovedPending(a1)
    assert.equal(idem.ok, true); assert.equal(idem.status, 'already_submitted'); assert.equal(idem.approvalRef, 'approvals/r1.json')
    const wrongExpected = await submitApprovedPending({ ...a1, expectedRevision: 5 })
    assert.equal(wrongExpected.ok, false); assert.equal(wrongExpected.errorCode, 'revision_conflict')
    assert.equal(wrongExpected.maxSeenRevision, 1)

    // 窗口 1：删回执后同参重提 → 补写回执 + history receipt_backfilled
    unlinkSync(approvalPathFor(specBase, PARENT, 1))
    const w1 = await submitApprovedPending(a1)
    assert.equal(w1.ok, true); assert.equal(w1.status, 'written'); assert.equal(w1.approvalRef, 'approvals/r1.json')
    assert.equal(existsSync(approvalPathFor(specBase, PARENT, 1)), true)
    assert.ok(readMaster({ specBase, parentId: PARENT }).history.some((h) => h.type === 'receipt_backfilled' && h.revision === 1))
    // 窗口 1 不吻合：不得补写
    unlinkSync(approvalPathFor(specBase, PARENT, 1))
    const badW1 = await submitApprovedPending({ ...a1, approval: { ...a1.approval, questionId: 'dq-other' } })
    // 四字段吻合但 questionId 不同：allowed（仅核对四字段）——再测四字段不吻合
    assert.equal(badW1.ok, true)
    unlinkSync(approvalPathFor(specBase, PARENT, 1))
    const badW1b = await submitApprovedPending({ ...a1, approval: { ...a1.approval, parentId: 'other-parent' } })
    assert.equal(badW1b.ok, false); assert.equal(badW1b.errorCode, 'invalid_payload')
    assert.equal(existsSync(approvalPathFor(specBase, PARENT, 1)), false)
    // 重新补写后再发布
    assert.equal((await submitApprovedPending(a1)).ok, true)
    const active = await publishViaCtx(specBase, P, PARENT, 1, a1.digest)
    assert.equal(active.revision, 1); assert.equal(active.approvalRef, 'approvals/r1.json'); assert.ok(active.publishedAt)
    const insA = await inspectMasterRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, specBase })
    assert.equal(insA.state, 'active_match'); assert.equal(insA.activeRevision, 1); assert.equal(insA.pendingRevision, null); assert.equal(insA.approvalRef, 'approvals/r1.json')
    const applied = await submitApprovedPending({ ...a1, expectedRevision: 1 })
    assert.equal(applied.ok, true); assert.equal(applied.status, 'already_applied'); assert.equal(applied.approvalRef, 'approvals/r1.json')
    const appliedBadExpected = await submitApprovedPending({ ...a1, expectedRevision: 0 })
    assert.equal(appliedBadExpected.ok, false); assert.equal(appliedBadExpected.errorCode, 'revision_conflict')
    // already_applied 回执缺失 → master_corrupted
    unlinkSync(approvalPathFor(specBase, PARENT, 1))
    const missingReceipt = await submitApprovedPending({ ...a1, expectedRevision: 1 })
    assert.equal(missingReceipt.ok, false); assert.equal(missingReceipt.errorCode, 'master_corrupted')
    // inspect active_match 缺回执 → approvalRef:null
    const insMissing = await inspectMasterRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, specBase })
    assert.equal(insMissing.state, 'active_match'); assert.equal(insMissing.approvalRef, null)
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('R3-C-02 ABA/撤销再提/pending 冲突/修订版本递增', async () => {
  const specBase = tmpSpec()
  try {
    const a1 = payload(P, PARENT, 1, undefined, { specBase })
    // 首版 revision 非 1 → invalid_payload
    const m2first = manifest(P, PARENT, 2)
    const firstBad = await submitApprovedPending(payload(P, PARENT, 2, m2first, { specBase }))
    assert.equal(firstBad.ok, false); assert.equal(firstBad.errorCode, 'invalid_payload')
    // 首版 expectedRevision 错 → revision_conflict
    const firstWrongExp = await submitApprovedPending({ ...a1, expectedRevision: 1 })
    assert.equal(firstWrongExp.ok, false); assert.equal(firstWrongExp.errorCode, 'revision_conflict')

    assert.equal((await submitApprovedPending(a1)).ok, true)
    // 同版异摘要 → pending_digest_conflict
    const m1b = manifest(P, PARENT, 1, '2026-12-15-child-a', { items: [{ id: 'i-a', sourceRef: 'S-1', acceptance: '另一个验收', disposition: 'split-child', targetChildId: '2026-12-15-child-a' }] })
    const conflict = await submitApprovedPending(payload(P, PARENT, 1, m1b, { specBase }))
    assert.equal(conflict.ok, false); assert.equal(conflict.errorCode, 'pending_digest_conflict')
    // 异修订 pending → pending_already_exists
    const m2 = manifest(P, PARENT, 2)
    const pendingExists = await submitApprovedPending(payload(P, PARENT, 2, m2, { specBase }))
    assert.equal(pendingExists.ok, false); assert.equal(pendingExists.errorCode, 'pending_already_exists')

    // 撤销首版 pending（回执保留、maxSeen 不退）→ 再提 r2 不死锁
    const c1 = await cancelPendingRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, reason: '撤销首版', answerRef: 'u-cancel', specBase })
    assert.equal(c1.ok, true); assert.equal(c1.status, 'cancelled'); assert.equal(c1.maxSeenRevision, 1)
    assert.equal(existsSync(approvalPathFor(specBase, PARENT, 1)), true, '已写回执不得删除')
    assert.equal(c1.maxSeenRevision, await inspectMasterRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, specBase }).then((r) => r.maxSeenRevision))
    const again = await cancelPendingRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, reason: '再次', answerRef: 'u-cancel', specBase })
    assert.equal(again.ok, true); assert.equal(again.status, 'not_found')
    // ABA：复用撤销修订号 r1
    const aba = await submitApprovedPending(a1)
    assert.equal(aba.ok, false); assert.equal(aba.errorCode, 'revision_abandoned_aba'); assert.equal(aba.maxSeenRevision, 1)
    const r2 = await submitApprovedPending(payload(P, PARENT, 2, m2, { specBase }))
    assert.equal(r2.ok, true); assert.equal(r2.status, 'written'); assert.equal(r2.maxSeenRevision, 2)
    // 撤销 r2 后 maxSeen=2，r3 仍可提
    const c2 = await cancelPendingRevision({ project: P, parentId: PARENT, revision: 2, digest: computeManifestDigest(m2), reason: '撤销 r2', answerRef: 'u-cancel2', specBase })
    assert.equal(c2.ok, true); assert.equal(c2.status, 'cancelled')
    // 撤销态 r3 可提；提 r2 再复用必拒
    const m3 = manifest(P, PARENT, 3)
    const r3 = await submitApprovedPending(payload(P, PARENT, 3, m3, { specBase }))
    assert.equal(r3.ok, true); assert.equal(r3.status, 'written'); assert.equal(r3.maxSeenRevision, 3)
    // pending r3 在场时提交旧修订 r2 → pending_already_exists；撤销 r3 后再提 r2 → revision_abandoned_aba
    const pendingConflict = await submitApprovedPending(payload(P, PARENT, 2, m2, { specBase }))
    assert.equal(pendingConflict.ok, false); assert.equal(pendingConflict.errorCode, 'pending_already_exists')
    const c3 = await cancelPendingRevision({ project: P, parentId: PARENT, revision: 3, digest: computeManifestDigest(m3), reason: '撤销 r3', answerRef: 'u-cancel3', specBase })
    assert.equal(c3.ok, true); assert.equal(c3.status, 'cancelled')
    const aba2 = await submitApprovedPending(payload(P, PARENT, 2, m2, { specBase }))
    assert.equal(aba2.ok, false); assert.equal(aba2.errorCode, 'revision_abandoned_aba'); assert.equal(aba2.maxSeenRevision, 3)
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('R3-C-03 cancel/inspect 形态与六态、回执缺失、损坏 fail-closed', async () => {
  const specBase = tmpSpec()
  try {
    const a1 = payload(P, PARENT, 1, undefined, { specBase })
    assert.equal((await submitApprovedPending(a1)).ok, true)
    const digest2 = 'b'.repeat(64)
    // 同版异摘要 → pending_digest_conflict（cancel）
    const cx = await cancelPendingRevision({ project: P, parentId: PARENT, revision: 1, digest: digest2, reason: 'x', answerRef: 'u', specBase })
    assert.equal(cx.ok, false); assert.equal(cx.errorCode, 'pending_digest_conflict')
    // 异 revision 无 pending → not_found
    const cn = await cancelPendingRevision({ project: P, parentId: PARENT, revision: 2, digest: digest2, reason: 'x', answerRef: 'u', specBase })
    assert.equal(cn.ok, true); assert.equal(cn.status, 'not_found')
    // 入参非法 → invalid_payload
    const cbad = await cancelPendingRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, reason: '', answerRef: 'u', specBase })
    assert.equal(cbad.ok, false); assert.equal(cbad.errorCode, 'invalid_payload')
    // inspect 异摘要 → pending_digest_conflict
    assert.equal((await inspectMasterRevision({ project: P, parentId: PARENT, revision: 1, digest: digest2, specBase })).state, 'pending_digest_conflict')
    // 发布后 active_digest_conflict / cancel already_applied
    await publishViaCtx(specBase, P, PARENT, 1, a1.digest)
    assert.equal((await inspectMasterRevision({ project: P, parentId: PARENT, revision: 1, digest: digest2, specBase })).state, 'active_digest_conflict')
    const ca = await cancelPendingRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, reason: 'x', answerRef: 'u', specBase })
    assert.equal(ca.ok, false); assert.equal(ca.errorCode, 'already_applied')
    // 损坏 master.json → fail-closed
    writeFileSync(masterPathFor(specBase, PARENT), '{bad-json')
    const insCorrupt = await inspectMasterRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, specBase })
    assert.equal(insCorrupt.ok, false); assert.equal(insCorrupt.state, 'corrupted'); assert.equal(insCorrupt.errorCode, 'master_corrupted')
    const subCorrupt = await submitApprovedPending(a1)
    assert.equal(subCorrupt.ok, false); assert.equal(subCorrupt.errorCode, 'master_corrupted')
    const canCorrupt = await cancelPendingRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, reason: 'x', answerRef: 'u', specBase })
    assert.equal(canCorrupt.ok, false); assert.equal(canCorrupt.errorCode, 'master_corrupted')
    assert.throws(() => readMaster({ specBase, parentId: PARENT }), (e) => e.code === 'master_corrupted')
    // 回执损坏 → readApprovalRecord 抛 master_corrupted
    writeFileSync(approvalPathFor(specBase, PARENT, 1), '{bad')
    assert.throws(() => readApprovalRecord({ specBase, parentId: PARENT, revision: 1 }), (e) => e.code === 'master_corrupted')
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('R3-C-04 回执在但 master 缺失（approval_without_master）与 classifyDefect 全形态', async () => {
  const specBase = tmpSpec()
  try {
    assert.equal(classifyDefect({ specBase, parentId: PARENT }).code, 'not_found')
    const a1 = payload(P, PARENT, 1, undefined, { specBase })
    assert.equal((await submitApprovedPending(a1)).ok, true)
    assert.equal(classifyDefect({ specBase, parentId: PARENT }).code, 'ok')
    assert.equal(classifyDefect({ specBase, parentId: PARENT, project: 'project:other' }).code, 'root_mismatch')
    // intent 残留 → apply_interrupted
    await withMasterEditContext({ project: P, parentId: PARENT, specBase }, (token) => {
      recordApplyIntent({ revision: 1, digest: a1.digest, expectedSkeletonDigests: {} }, { lockedContext: token })
    })
    assert.equal(classifyDefect({ specBase, parentId: PARENT }).code, 'apply_interrupted')
    // pending 缺回执 → pending_without_approval
    unlinkSync(approvalPathFor(specBase, PARENT, 1))
    assert.equal(classifyDefect({ specBase, parentId: PARENT }).code, 'pending_without_approval')
    // 回执 digest 不吻合 → digest_mismatch
    writeFileSync(approvalPathFor(specBase, PARENT, 1), JSON.stringify({ ...a1.approval, digest: 'c'.repeat(64) }))
    assert.equal(classifyDefect({ specBase, parentId: PARENT }).code, 'digest_mismatch')
    // 版本回退（手工改坏 maxSeenRevision 以验证分类器）
    const m = readMaster({ specBase, parentId: PARENT })
    writeFileSync(masterPathFor(specBase, PARENT), JSON.stringify({ ...m, maxSeenRevision: 0, intent: null }, null, 2))
    assert.equal(classifyDefect({ specBase, parentId: PARENT }).code, 'version_regression')
    // 恢复合法回执后发布，再删回执 → active_without_approval
    writeFileSync(approvalPathFor(specBase, PARENT, 1), JSON.stringify({ ...a1.approval, approvedAt: 't' }))
    writeFileSync(masterPathFor(specBase, PARENT), JSON.stringify({ ...m, maxSeenRevision: 1, intent: null }, null, 2))
    await publishViaCtx(specBase, P, PARENT, 1, a1.digest)
    unlinkSync(approvalPathFor(specBase, PARENT, 1))
    assert.equal(classifyDefect({ specBase, parentId: PARENT }).code, 'active_without_approval')
    // master 丢失但回执在 → approval_without_master；inspect/submit/cancel fail-closed
    writeFileSync(approvalPathFor(specBase, PARENT, 1), JSON.stringify({ ...a1.approval, approvedAt: 't' }))
    unlinkSync(masterPathFor(specBase, PARENT))
    assert.equal(classifyDefect({ specBase, parentId: PARENT }).code, 'approval_without_master')
    const ins = await inspectMasterRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, specBase })
    assert.equal(ins.ok, false); assert.equal(ins.state, 'corrupted'); assert.equal(ins.errorCode, 'master_corrupted')
    const sub = await submitApprovedPending(a1)
    assert.equal(sub.ok, false); assert.equal(sub.errorCode, 'master_corrupted')
    const can = await cancelPendingRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, reason: 'x', answerRef: 'u', specBase })
    assert.equal(can.ok, false); assert.equal(can.errorCode, 'master_corrupted')
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('R3-C-05 lockedContext 伪造拒绝、recordApplyIntent/publishApproved 唯一写者委托', async () => {
  const specBase = tmpSpec()
  try {
    const a1 = payload(P, PARENT, 1, undefined, { specBase })
    assert.equal((await submitApprovedPending(a1)).ok, true)
    assert.throws(() => recordApplyIntent({ revision: 1, digest: a1.digest, expectedSkeletonDigests: {} }, { lockedContext: 'fake' }), (e) => e.code === 'lock_order_violation')
    assert.throws(() => publishApproved({ project: P, parentId: PARENT, revision: 1, digest: a1.digest }, { lockedContext: { parentId: PARENT } }), (e) => e.code === 'lock_order_violation')
    // 错误 parentId 的 token 不可跨父使用
    const other = await withMasterEditContext({ project: P, parentId: '2026-12-14-other-parent', specBase }, (token) => token)
    assert.throws(() => recordApplyIntent({ revision: 1, digest: a1.digest, expectedSkeletonDigests: {} }, { lockedContext: other }), (e) => e.code === 'lock_order_violation' || e.code === 'invalid_payload' || e.code === 'master_corrupted')
    // 正确上下文：intent 写入后发布 active，publish 清 pending/intent 且保留 history
    const out = await withMasterEditContext({ project: P, parentId: PARENT, specBase }, (token) => {
      const intent = recordApplyIntent({ revision: 1, digest: a1.digest, startedAt: 't0', expectedSkeletonDigests: { '2026-12-15-child-a': 'x' } }, { lockedContext: token })
      const pub = publishApproved({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, specBase, approvalRef: 'approvals/r1.json' }, { lockedContext: token })
      return { intent, pub }
    })
    assert.equal(out.intent.revision, 1); assert.equal(out.pub.revision, 1); assert.equal(out.pub.approvalRef, 'approvals/r1.json')
    const master = readMaster({ specBase, parentId: PARENT })
    assert.equal(master.pending, null); assert.equal(master.intent, null); assert.ok(master.active.publishedAt)
    assert.ok(master.history.some((h) => h.type === 'apply_intent')); assert.ok(master.history.some((h) => h.type === 'published'))
    // 已发布幂等重调 publishApproved 返回同一 active
    const again = await withMasterEditContext({ project: P, parentId: PARENT, specBase }, (token) => publishApproved({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, specBase }, { lockedContext: token }))
    assert.equal(again.revision, 1)
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('R3-C-06 锁错误码透传（unknown_lock_holder/remote_lock_active/reclaim_guard_stuck/lock_order_violation）', async () => {
  const mkSpec = () => tmpSpec()
  // unknown_lock_holder：损坏锁文件
  {
    const specBase = mkSpec()
    try {
      const lockPath = resolveLockPath({ kind: 'master', project: P, key: PARENT, specBase })
      mkdirSync(join(specBase, '.locks'), { recursive: true })
      writeFileSync(lockPath, 'not-json')
      const a1 = payload(P, PARENT, 1, undefined, { specBase })
      const r = await submitApprovedPending(a1)
      assert.equal(r.ok, false); assert.equal(r.errorCode, 'unknown_lock_holder')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // remote_lock_active：异机锁
  {
    const specBase = mkSpec()
    try {
      const lockPath = resolveLockPath({ kind: 'master', project: P, key: PARENT, specBase })
      mkdirSync(join(specBase, '.locks'), { recursive: true })
      writeFileSync(lockPath, JSON.stringify({ pid: process.pid, host: 'other-host-xyz', session: null, startedAt: 't', purpose: 'x', nonce: 'n' }))
      const a1 = payload(P, PARENT, 1, undefined, { specBase })
      const r = await submitApprovedPending(a1)
      assert.equal(r.ok, false); assert.equal(r.errorCode, 'remote_lock_active')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // reclaim_guard_stuck：同机死锁 + 死守卫
  {
    const specBase = mkSpec()
    try {
      const lockPath = resolveLockPath({ kind: 'master', project: P, key: PARENT, specBase })
      mkdirSync(join(specBase, '.locks'), { recursive: true })
      const dead = { pid: 999999, host: (await import('node:os')).hostname(), session: null, startedAt: 't', purpose: 'x', nonce: 'n' }
      writeFileSync(lockPath, JSON.stringify(dead))
      writeFileSync(lockPath + '.reap-guard', JSON.stringify(dead))
      const a1 = payload(P, PARENT, 1, undefined, { specBase })
      const r = await submitApprovedPending(a1)
      assert.equal(r.ok, false); assert.equal(r.errorCode, 'reclaim_guard_stuck')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // lock_order_violation：持 master 锁内重入 submit/cancel
  {
    const specBase = mkSpec()
    try {
      const { withStrictLock } = await import('../src/delivery-lock.js')
      const a1 = payload(P, PARENT, 1, undefined, { specBase })
      const out = await withStrictLock({ kind: 'master', project: P, key: PARENT, specBase, purpose: 'test-hold' }, async () => {
        const s = await submitApprovedPending(a1)
        const c = await cancelPendingRevision({ project: P, parentId: PARENT, revision: 1, digest: a1.digest, reason: 'x', answerRef: 'u', specBase })
        return { s, c }
      })
      assert.equal(out.s.ok, false); assert.equal(out.s.errorCode, 'lock_order_violation')
      assert.equal(out.c.ok, false); assert.equal(out.c.errorCode, 'lock_order_violation')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('R3-C-07 并发同版提交：异步短锁串行化，一写一幂等', async () => {
  const specBase = tmpSpec()
  try {
    const a1 = payload(P, PARENT, 1, undefined, { specBase })
    const [x, y] = await Promise.all([submitApprovedPending(a1), submitApprovedPending(a1)])
    const statuses = [x.status, y.status].sort()
    assert.deepEqual(statuses, ['already_submitted', 'written'])
    assert.equal(x.ok, true); assert.equal(y.ok, true)
    assert.equal(x.approvalRef, 'approvals/r1.json'); assert.equal(y.approvalRef, 'approvals/r1.json')
    const master = readMaster({ specBase, parentId: PARENT })
    assert.equal(master.maxSeenRevision, 1)
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

function manifestWithChildren(project, parentId, revision, dirs) {
  const children = dirs.map((d, i) => ({ id: `c-${i + 1}`, dir: d, required: true, responsibility: `子包 ${i + 1}`, acceptanceRefs: [`i-${i + 1}`] }))
  const items = dirs.map((_, i) => ({ id: `i-${i + 1}`, sourceRef: `S-${i + 1}`, acceptance: `验收 ${i + 1}`, disposition: 'split-child', targetChildId: `c-${i + 1}` }))
  return { project, parentId, revision, items, children, dependencies: [], contracts: [] }
}

test('C-08 applyApproved 首次建包→active、骨架/归属/MASTER v1 与重入幂等', async () => {
  const specBase = tmpSpec()
  try {
    const dirs = ['2026-12-15-child-a', '2026-12-15-child-b']
    const m = manifestWithChildren(P, PARENT, 1, dirs)
    const a = payload(P, PARENT, 1, m, { specBase })
    assert.equal((await submitApprovedPending(a)).ok, true)
    const pre = precheckApply(m, a.approval, 0, { specBase })
    assert.equal(pre.ok, true, JSON.stringify(pre.conflicts))
    const r = await applyApproved(m, a.approval, 0, { specBase })
    assert.equal(r.ok, true, JSON.stringify(r.conflicts))
    assert.equal(r.status, 'written')
    assert.deepEqual([...r.created].sort(), [...dirs].sort())
    for (const d of dirs) {
      const cd = join(specBase, 'changes', d)
      for (const f of ['proposal.md', 'design.md', 'requirements.md', 'tasks.md', 'master-ownership.json']) assert.equal(existsSync(join(cd, f)), true, `${d} 缺 ${f}`)
      const own = JSON.parse(readFileSync(join(cd, 'master-ownership.json'), 'utf8'))
      assert.equal(own.schemaVersion, 1); assert.equal(own.project, P); assert.equal(own.parentId, PARENT)
      assert.equal(own.publishedRevision, 1); assert.equal(own.roundSeq, 0); assert.equal(own.deliveryRoundId, null); assert.equal(own.roundState, 'pending')
      assert.match(readFileSync(join(cd, 'proposal.md'), 'utf8'), new RegExp(`parent_change: ${PARENT}`))
    }
    const parentMaster = readFileSync(join(specBase, 'changes', PARENT, 'MASTER.md'), 'utf8')
    assert.match(parentMaster, /^master_schema:\s*v1$/m)
    assert.ok(parentMaster.includes(dirs[0])); assert.ok(parentMaster.includes(dirs[1]))
    const master = readMaster({ specBase, parentId: PARENT })
    assert.equal(master.active.revision, 1); assert.equal(master.active.digest, a.digest); assert.equal(master.pending, null); assert.equal(master.intent, null)
    // 已发布后重入只核对不重置（子包正常编辑保留）
    const proposalPath = join(specBase, 'changes', dirs[0], 'proposal.md')
    writeFileSync(proposalPath, '子包已人工编辑\n')
    const again = await applyApproved(m, a.approval, 1, { specBase })
    assert.equal(again.ok, true, JSON.stringify(again.conflicts)); assert.equal(again.status, 'already_applied')
    assert.equal(readFileSync(proposalPath, 'utf8'), '子包已人工编辑\n')
    // generateSkeleton 确定性
    const sk1 = generateSkeleton({ manifest: m, child: m.children[0], revision: 1, digest: a.digest, createdAt: '2026-12-15T00:00:00.000Z' })
    const sk2 = generateSkeleton({ manifest: m, child: m.children[0], revision: 1, digest: a.digest, createdAt: '2026-12-15T00:00:00.000Z' })
    assert.equal(sk1.bundleDigest, sk2.bundleDigest)
    // fourpieceSkeletons 与原 CLI 模板同形
    const fp = fourpieceSkeletons({ change: '2026-12-15-x', stamp: 't' })
    assert.match(fp['proposal.md'], /# 提案书（Proposal）/); assert.match(fp['requirements.md'], /# 需求规格（Requirements）/); assert.match(fp['decisions.md'], /change: 2026-12-15-x/)
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-09 未批准/错版/结构非法/占用/历史 MASTER/归档重名冲突零建包', async () => {
  // 错版 expectedRevision → revision_conflict
  {
    const specBase = tmpSpec()
    try {
      const m = manifestWithChildren(P, PARENT, 1, ['2026-12-15-child-a'])
      const a = payload(P, PARENT, 1, m, { specBase })
      await submitApprovedPending(a)
      const bad = await applyApproved(m, a.approval, 5, { specBase })
      assert.equal(bad.ok, false); assert.equal(bad.errorCode, 'revision_conflict')
      assert.equal(existsSync(join(specBase, 'changes', '2026-12-15-child-a')), false)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // 无 pending/未提交 master → 零建包
  {
    const specBase = tmpSpec()
    try {
      const m = manifestWithChildren(P, PARENT, 1, ['2026-12-15-child-a'])
      const digest = computeManifestDigest(m)
      const approval = { project: P, parentId: PARENT, questionId: 'dq', revision: 1, digest, answerRef: 'u' }
      const pre = precheckApply(m, approval, 0, { specBase })
      assert.equal(pre.ok, false)
      assert.ok(pre.conflicts.some((c) => ['approval_receipt_missing', 'master_pending_missing', 'parent_change_missing'].includes(c.code)))
      const r = await applyApproved(m, approval, 0, { specBase })
      assert.equal(r.ok, false)
      assert.equal(existsSync(join(specBase, 'changes', '2026-12-15-child-a')), false)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // 依赖成环 → invalid_structure 预检拒绝
  {
    const specBase = tmpSpec()
    try {
      const m = manifestWithChildren(P, PARENT, 1, ['2026-12-15-child-a'])
      m.dependencies = [{ from: 'i-1', to: 'c-1', phase: 'execute' }, { from: 'c-1', to: 'i-1', phase: 'execute' }]
      const digest = computeManifestDigest(m)
      const approval = { project: P, parentId: PARENT, questionId: 'dq', revision: 1, digest, answerRef: 'u' }
      const pre = precheckApply(m, approval, 0, { specBase })
      assert.equal(pre.ok, false); assert.ok(pre.conflicts.some((c) => c.code === 'invalid_structure'))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // 目录已存在无归属 → directory_exists_without_ownership；归档同名 → archive_name_collision
  {
    const specBase = tmpSpec()
    try {
      mkdirSync(join(specBase, 'changes', '2026-12-15-child-a'), { recursive: true })
      const m = manifestWithChildren(P, PARENT, 1, ['2026-12-15-child-a'])
      const a = payload(P, PARENT, 1, m, { specBase })
      await submitApprovedPending(a)
      const r = await applyApproved(m, a.approval, 0, { specBase })
      assert.equal(r.ok, false); assert.equal(r.errorCode, 'directory_exists_without_ownership')
      assert.equal(readMaster({ specBase, parentId: PARENT }).pending.revision, 1)
      assert.equal(existsSync(join(specBase, 'changes', '2026-12-15-child-a', 'proposal.md')), false)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  {
    const specBase = tmpSpec()
    try {
      mkdirSync(join(specBase, 'changes', 'archive', '2026-12-15-child-a'), { recursive: true })
      const m = manifestWithChildren(P, PARENT, 1, ['2026-12-15-child-a'])
      const a = payload(P, PARENT, 1, m, { specBase })
      await submitApprovedPending(a)
      const r = await applyApproved(m, a.approval, 0, { specBase })
      assert.equal(r.ok, false); assert.equal(r.errorCode, 'archive_name_collision')
      assert.equal(existsSync(join(specBase, 'changes', '2026-12-15-child-a')), false)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // 历史 MASTER.md（无 master_schema）→ legacy_master_conflict
  {
    const specBase = tmpSpec()
    try {
      mkdirSync(join(specBase, 'changes', PARENT), { recursive: true })
      writeFileSync(join(specBase, 'changes', PARENT, 'MASTER.md'), '# 历史总纲\n无 schema 头\n')
      const m = manifestWithChildren(P, PARENT, 1, ['2026-12-15-child-a'])
      const a = payload(P, PARENT, 1, m, { specBase })
      await submitApprovedPending(a)
      const r = await applyApproved(m, a.approval, 0, { specBase })
      assert.equal(r.ok, false); assert.equal(r.errorCode, 'legacy_master_conflict')
      assert.equal(existsSync(join(specBase, 'changes', '2026-12-15-child-a')), false)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('C-10 中断建包恢复只补缺、人工修改在建骨架停止、不同父包争同名目录仅一成功', async () => {
  // 中断：intent + 目录 + 归属已写、部分文件缺失 → 重入补缺发布
  {
    const specBase = tmpSpec()
    try {
      const childDir = '2026-12-15-child-a'
      const m = manifestWithChildren(P, PARENT, 1, [childDir])
      const a = payload(P, PARENT, 1, m, { specBase })
      await submitApprovedPending(a)
      const startedAt = '2026-12-15T00:00:00.000Z'
      const sk = generateSkeleton({ manifest: m, child: m.children[0], revision: 1, digest: a.digest, createdAt: startedAt })
      await withMasterEditContext({ project: P, parentId: PARENT, specBase }, (token) => recordApplyIntent({ revision: 1, digest: a.digest, startedAt, expectedSkeletonDigests: { [m.children[0].id]: sk.bundleDigest } }, { lockedContext: token }))
      const target = join(specBase, 'changes', childDir)
      mkdirSync(target, { recursive: true })
      writeFileSync(join(target, 'master-ownership.json'), JSON.stringify(sk.ownership, null, 2) + '\n')
      writeFileSync(join(target, 'proposal.md'), sk.files['proposal.md'])
      const r = await applyApproved(m, a.approval, 0, { specBase })
      assert.equal(r.ok, true, JSON.stringify(r.conflicts)); assert.equal(r.status, 'resumed_published')
      for (const f of ['proposal.md', 'design.md', 'requirements.md', 'tasks.md']) assert.equal(existsSync(join(target, f)), true)
      assert.equal(readMaster({ specBase, parentId: PARENT }).active.revision, 1)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // 人工修改在建骨架 → skeleton_modified 停止保留现场
  {
    const specBase = tmpSpec()
    try {
      const childDir = '2026-12-15-child-a'
      const m = manifestWithChildren(P, PARENT, 1, [childDir])
      const a = payload(P, PARENT, 1, m, { specBase })
      await submitApprovedPending(a)
      const startedAt = '2026-12-15T00:00:00.000Z'
      const sk = generateSkeleton({ manifest: m, child: m.children[0], revision: 1, digest: a.digest, createdAt: startedAt })
      await withMasterEditContext({ project: P, parentId: PARENT, specBase }, (token) => recordApplyIntent({ revision: 1, digest: a.digest, startedAt, expectedSkeletonDigests: { [m.children[0].id]: sk.bundleDigest } }, { lockedContext: token }))
      const target = join(specBase, 'changes', childDir)
      mkdirSync(target, { recursive: true })
      writeFileSync(join(target, 'master-ownership.json'), JSON.stringify(sk.ownership, null, 2) + '\n')
      writeFileSync(join(target, 'proposal.md'), '人工篡改的在建骨架\n')
      const r = await applyApproved(m, a.approval, 0, { specBase })
      assert.equal(r.ok, false); assert.equal(r.errorCode, 'skeleton_modified')
      assert.equal(readMaster({ specBase, parentId: PARENT }).active, null)
      assert.equal(readMaster({ specBase, parentId: PARENT }).pending.revision, 1)
      assert.equal(existsSync(join(target, 'design.md')), false)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // 不同父包争用同名子目录：仅一个成功，另一个 directory_occupied
  {
    const specBase = tmpSpec()
    try {
      const P2 = '2026-12-15-other-parent'
      const childDir = '2026-12-15-shared-child'
      const m1 = manifestWithChildren(P, PARENT, 1, [childDir])
      const m2 = manifestWithChildren(P, P2, 1, [childDir])
      const a1 = payload(P, PARENT, 1, m1, { specBase })
      const a2 = payload(P, P2, 1, m2, { specBase })
      await submitApprovedPending(a1); await submitApprovedPending(a2)
      const r1 = await applyApproved(m1, a1.approval, 0, { specBase })
      assert.equal(r1.ok, true, JSON.stringify(r1.conflicts))
      const r2 = await applyApproved(m2, a2.approval, 0, { specBase })
      assert.equal(r2.ok, false); assert.equal(r2.errorCode, 'directory_occupied')
      assert.equal(readMaster({ specBase, parentId: P2 }).active, null)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('C-11 修订增量应用仅建新增子包、保留旧子包内容与证据、lock 内重校 expectedRevision', async () => {
  const specBase = tmpSpec()
  try {
    const dirs = ['2026-12-15-child-a']
    const m1 = manifestWithChildren(P, PARENT, 1, dirs)
    const a1 = payload(P, PARENT, 1, m1, { specBase })
    await submitApprovedPending(a1)
    assert.equal((await applyApproved(m1, a1.approval, 0, { specBase })).ok, true)
    const aDir = join(specBase, 'changes', dirs[0])
    writeFileSync(join(aDir, 'proposal.md'), '旧子包已被完善\n')
    const m2 = manifestWithChildren(P, PARENT, 2, [...dirs, '2026-12-15-child-b'])
    const a2 = payload(P, PARENT, 2, m2, { specBase, expectedRevision: 1 })
    assert.equal((await submitApprovedPending(a2)).ok, true)
    const pre = precheckApply(m2, a2.approval, 1, { specBase })
    assert.equal(pre.ok, true, JSON.stringify(pre.conflicts))
    const r2 = await applyApproved(m2, a2.approval, 1, { specBase })
    assert.equal(r2.ok, true, JSON.stringify(r2.conflicts))
    assert.deepEqual(r2.created, ['2026-12-15-child-b']); assert.deepEqual(r2.reused, [dirs[0]])
    assert.equal(readFileSync(join(aDir, 'proposal.md'), 'utf8'), '旧子包已被完善\n', '不得改已开工旧子包')
    assert.equal(JSON.parse(readFileSync(join(aDir, 'master-ownership.json'), 'utf8')).publishedRevision, 1)
    assert.equal(JSON.parse(readFileSync(join(specBase, 'changes', '2026-12-15-child-b', 'master-ownership.json'), 'utf8')).publishedRevision, 2)
    const master = readMaster({ specBase, parentId: PARENT })
    assert.equal(master.active.revision, 2); assert.equal(master.pending, null)
    // 已发布重入（expectedRevision=2）幂等
    const again = await applyApproved(m2, a2.approval, 2, { specBase })
    assert.equal(again.ok, true); assert.equal(again.status, 'already_applied')
    // 持 master 锁调用 applyApproved → lock_order_violation 且零改动
    const m3 = manifestWithChildren(P, PARENT, 3, [...dirs, '2026-12-15-child-b', '2026-12-15-child-c'])
    const a3 = payload(P, PARENT, 3, m3, { specBase, expectedRevision: 2 })
    assert.equal((await submitApprovedPending(a3)).ok, true)
    const { withStrictLock } = await import('../src/delivery-lock.js')
    const locked = await withStrictLock({ kind: 'master', project: P, key: PARENT, specBase, purpose: 'test' }, async () => applyApproved(m3, a3.approval, 2, { specBase }))
    assert.equal(locked.ok, false); assert.equal(locked.errorCode, 'lock_order_violation')
    assert.equal(existsSync(join(specBase, 'changes', '2026-12-15-child-c')), false)
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-12 patchMissing 直接补缺与人工修改停止', () => {
  const specBase = tmpSpec()
  try {
    mkdirSync(join(specBase, 'changes'), { recursive: true })
    const m = manifestWithChildren(P, PARENT, 1, ['2026-12-15-child-a'])
    const child = m.children[0]
    const sk = generateSkeleton({ manifest: m, child, revision: 1, digest: computeManifestDigest(m), createdAt: 't' })
    const r = patchMissing({ specBase, project: P, parentId: PARENT, revision: 1, manifest: m, child, createdAt: 't', expectedDigest: sk.bundleDigest })
    assert.equal(r.status, 'created'); assert.deepEqual(r.conflicts, [])
    writeFileSync(join(specBase, 'changes', child.dir, 'design.md'), '人工修改')
    const r2 = patchMissing({ specBase, project: P, parentId: PARENT, revision: 1, manifest: m, child, createdAt: 't', expectedDigest: sk.bundleDigest })
    assert.equal(r2.status, 'conflict'); assert.equal(r2.conflicts[0].code, 'skeleton_modified')
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})
