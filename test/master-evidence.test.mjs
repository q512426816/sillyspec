/**
 * master-evidence.test.mjs — C 子包同步准入/局部冻结/轮次/联合验收（task-03）与 progress/归档（task-05/07 追加）
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, renameSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes, createHash } from 'node:crypto'
import {
  submitApprovedPending, readMaster,
} from '../src/master-manifest.js'
import { applyApproved } from '../src/master-apply.js'
import {
  inspectMaster, checkAdmission, computeJointVerdict,
  issueChildDeliveryRound, invalidateChildDeliveryRound,
  acceptJoint, collectAndAcceptJoint, verifyJointBeforeArchive, readChildOwnership,
} from '../src/master-status.js'
import { computeManifestDigest } from '../src/delivery-canonical.js'
import { runtimeStatePath } from '../src/runtime-paths.js'
import { assertProgressAdmission } from '../src/progress/step-store.js'
import { invalidateReopenedRound } from '../src/progress/stage-machine.js'
import { verifyAndExecuteProtectedArchive, ArchiveGuardError } from '../src/run/complete-handlers.js'
import { jointReportMd, writeJointReport, seedChildBrainstormCompleted, seedChildStageCompleted } from './_master-test-helpers.mjs'

const P = 'project:test-status'
const PARENT = '2026-12-14-status-parent'
let parentSeq = 0
function nextParent() { parentSeq++; return `2026-12-14-status-parent-${parentSeq}` }
function tmpSpec() { return mkdtempSync(join(tmpdir(), `master-ev-${randomBytes(4).toString('hex')}-`)) }
function manifestWithChildren(project, parentId, revision, dirs, extra = {}) {
  // Wave 10 / D-018@v1：dirs 元素支持 { dir, required } 对象以覆盖可选子包（required:false）形态；字符串路径行为不变
  const dirOf = (d) => (typeof d === 'string' ? d : d.dir)
  const reqOf = (d) => (typeof d === 'string' ? true : d.required !== false)
  const children = dirs.map((d, i) => ({ id: `c-${i + 1}`, dir: dirOf(d), required: reqOf(d), responsibility: `子包 ${i + 1}`, acceptanceRefs: [`i-${i + 1}`] }))
  const items = dirs.map((_, i) => ({ id: `i-${i + 1}`, sourceRef: `S-${i + 1}`, acceptance: `验收 ${i + 1}`, disposition: 'split-child', targetChildId: `c-${i + 1}` }))
  return { project, parentId, revision, items, children, dependencies: [], contracts: [], ...extra }
}
function payloadFor(project, parentId, revision, m, specBase) {
  const digest = computeManifestDigest(m)
  return {
    project, parentId, revision, digest, manifest: m,
    approval: { project, parentId, questionId: `dq-r${revision}-${digest.slice(0, 8)}`, revision, digest, answerRef: 'u-answer' },
    expectedRevision: revision - 1, specBase,
  }
}
async function setupActiveParent(specBase, dirs, parentId = nextParent(), extra = {}) {
  const m = manifestWithChildren(P, parentId, 1, dirs, extra)
  const a = payloadFor(P, parentId, 1, m, specBase)
  const sub = await submitApprovedPending(a)
  assert.equal(sub.ok, true, JSON.stringify(sub))
  const ap = await applyApproved(m, a.approval, 0, { specBase })
  assert.equal(ap.ok, true, JSON.stringify(ap.conflicts || ap))
  return { m, a, parentId }
}

function sha256(p) { return createHash('sha256').update(readFileSync(p)).digest('hex') }
function writeParentQaReview(specBase, parentId, runId = 'review-2026-12-15-010101') {
  const pDir = join(specBase, 'changes', parentId)
  mkdirSync(pDir, { recursive: true })
  writeFileSync(join(pDir, 'design.md'), '# 设计文档（Design）— 测试父包\n\n父包设计正文。\n')
  writeFileSync(join(pDir, 'regression-samples.md'), '# 回归样本\n')
  // 同一 specBase 内子包与父包评审须各自独立 runId（登记三件自洽后，同名 run 目录互相覆盖 = 登记指向他人评审）
  const rDir = join(specBase, '.runtime', 'stage-reviews', `execute-${runId}`)
  mkdirSync(rDir, { recursive: true })
  const review = {
    schemaVersion: 1, reviewType: 'acceptance', specVerdict: 'pass', qualityVerdict: 'pass',
    reviewedFiles: [`changes/${parentId}/design.md`, `changes/${parentId}/regression-samples.md`],
    docHash: '0'.repeat(64), reviewerNotes: 'fixture',
  }
  writeFileSync(join(rDir, 'review.json'), JSON.stringify(review, null, 2) + '\n')
  const marker = runtimeStatePath(join(specBase, '.runtime'), `current-stage-review-run-id-execute-${parentId}`)
  mkdirSync(join(specBase, '.runtime', 'state'), { recursive: true })
  writeFileSync(marker, runId + '\n')
  return { rDir, reviewPath: join(rDir, 'review.json'), runId }
}

function makeDeliveredLightweightChild(specBase, parentId, dir, childId) {
  const childDir = join(specBase, 'changes', dir)
  writeFileSync(join(childDir, 'flow-state.yaml'), 'tier: thin\nsubsteps:\n  artifacts: done\n  contract: done\n  acceptance: done\n  ledger: done\n  patch: done\n  review: done\n  probes: done\n  distill: done\n  archive: done\n  events: done\n')
  writeFileSync(join(childDir, 'close-receipt.md'), '# 收口回执\n')
  writeFileSync(join(childDir, 'change-patch.json'), JSON.stringify({ change: dir, files: [] }, null, 2) + '\n')
  const round = issueChildDeliveryRound({ childDir, specBase, project: P, parentId, childId })
  assert.equal(round.roundSeq, 1); assert.equal(round.roundState, 'delivered')
  const archiveRoot = join(specBase, 'changes', 'archive')
  mkdirSync(archiveRoot, { recursive: true })
  renameSync(childDir, join(archiveRoot, dir))
  return { round, archivedDir: join(archiveRoot, dir) }
}

test('C-E1 inspectMaster + checkAdmission：骨架未交付/冻结仅命中 affectedChildIds/损坏 fail-closed/依赖 phase', async () => {
  const specBase = tmpSpec()
  try {
    const p1 = nextParent()
    const dirs = ['2026-12-15-child-a', '2026-12-15-child-b']
    await setupActiveParent(specBase, dirs, p1)
    const summary = inspectMaster(p1, 1, { specBase, cwd: specBase, project: P })
    assert.equal(summary.defect.code, 'ok')
    assert.equal(summary.active.revision, 1)
    assert.equal(summary.children.length, 2)
    assert.equal(summary.children.every((c) => c.delivered === false), true)
    const allowChild = checkAdmission(summary, 'child-step', { childId: 'c-1' })
    assert.equal(allowChild.allowed, true, JSON.stringify(allowChild))
    const close = checkAdmission(summary, 'parent-close', {})
    assert.equal(close.allowed, false)
    assert.ok(close.reasons.some((r) => r.startsWith('required_child_not_delivered:')))
    // 局部冻结：affectedChildIds 命中子包 c-1 阻断，c-2 放行；父关闭阻断
    const parentDir = join(specBase, 'changes', p1)
    writeFileSync(join(parentDir, 'delivery-boundary.json'), JSON.stringify({
      schemaVersion: 1, mode: 'split-approved', handoff: null,
      reassessment: { status: 'pending_review', targetRevision: 2, affectedIds: [], affectedChildIds: ['c-1'], affectedContracts: [] },
    }))
    const blocked1 = checkAdmission(summary, 'child-step', { changeDir: parentDir, childId: 'c-1' })
    assert.equal(blocked1.allowed, false)
    assert.ok(blocked1.reasons.some((r) => r.startsWith('delivery_freeze:')))
    const allow2 = checkAdmission(summary, 'child-step', { changeDir: parentDir, childId: 'c-2' })
    assert.equal(allow2.allowed, true, JSON.stringify(allow2))
    const parentBlocked = checkAdmission(summary, 'parent-close', { changeDir: parentDir })
    assert.equal(parentBlocked.allowed, false)
    assert.ok(parentBlocked.reasons.some((r) => r.startsWith('delivery_reassessment_pending:')))
    // 损坏账本 → 抛 boundary_file_corrupted（fail-closed，不吞）
    writeFileSync(join(parentDir, 'delivery-boundary.json'), '{bad-json')
    assert.throws(() => checkAdmission(summary, 'child-step', { changeDir: parentDir, childId: 'c-2' }), (e) => e.code === 'boundary_file_corrupted')
    // 依赖未满足（from=c-1 先决，to=c-2 execute 阶段）
    const spec2 = tmpSpec()
    try {
      const p2 = nextParent()
      await setupActiveParent(spec2, dirs, p2, { dependencies: [{ from: 'c-1', to: 'c-2', phase: 'execute' }] })
      const s2 = inspectMaster(p2, 1, { specBase: spec2, cwd: spec2, project: P })
      const depBlocked = checkAdmission(s2, 'child-step', { childId: 'c-2', phase: 'execute' })
      assert.equal(depBlocked.allowed, false)
      assert.ok(depBlocked.reasons.includes('dependency_unmet:c-1'))
      const otherPhase = checkAdmission(s2, 'child-step', { childId: 'c-2', phase: 'plan' })
      assert.equal(otherPhase.allowed, true, JSON.stringify(otherPhase))
      const c1 = checkAdmission(s2, 'child-step', { childId: 'c-1', phase: 'execute' })
      assert.equal(c1.allowed, true)
      const s2done = structuredClone(s2)
      s2done.children.find((c) => c.childId === 'c-1').delivered = true
      const depOk = checkAdmission(s2done, 'child-step', { childId: 'c-2', phase: 'execute' })
      assert.equal(depOk.allowed, true, JSON.stringify(depOk))
    } finally { rmSync(spec2, { recursive: true, force: true }) }
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-E2 轮次签发不可复用/滞留复用/重开失效与 pending 子包零写', async () => {
  const specBase = tmpSpec()
  try {
    const p = nextParent()
    const dirs = ['2026-12-15-child-a', '2026-12-15-child-b']
    await setupActiveParent(specBase, dirs, p)
    const aDir = join(specBase, 'changes', dirs[0])
    const bDir = join(specBase, 'changes', dirs[1])
    const r1 = issueChildDeliveryRound({ childDir: aDir, specBase, project: P, parentId: p, childId: 'c-1' })
    assert.equal(r1.roundSeq, 1); assert.equal(r1.roundState, 'delivered'); assert.match(r1.deliveryRoundId, /^r1-[0-9a-f]{8}$/); assert.equal(r1.reused, false)
    const r1again = issueChildDeliveryRound({ childDir: aDir, specBase, project: P, parentId: p, childId: 'c-1' })
    assert.equal(r1again.reused, true); assert.equal(r1again.deliveryRoundId, r1.deliveryRoundId); assert.equal(r1again.roundSeq, 1)
    const inv = invalidateChildDeliveryRound({ childDir: aDir, specBase, project: P, parentId: p, childId: 'c-1' })
    assert.equal(inv.changed, true); assert.equal(inv.ownership.roundState, 'invalidated'); assert.ok(inv.ownership.invalidatedAt)
    const r2 = issueChildDeliveryRound({ childDir: aDir, specBase, project: P, parentId: p, childId: 'c-1' })
    assert.equal(r2.roundSeq, 2); assert.equal(r2.roundState, 'delivered'); assert.match(r2.deliveryRoundId, /^r2-[0-9a-f]{8}$/); assert.notEqual(r2.deliveryRoundId, r1.deliveryRoundId)
    // pending 子包重开零失效写
    const invP = invalidateChildDeliveryRound({ childDir: bDir, specBase, project: P, parentId: p, childId: 'c-2' })
    assert.equal(invP.changed, false); assert.equal(invP.ownership.roundState, 'pending')
    // 归属不一致拒绝
    assert.throws(() => issueChildDeliveryRound({ childDir: aDir, specBase, project: P, parentId: p, childId: 'c-2' }), (e) => e.code === 'ownership_mismatch')
    assert.equal(readChildOwnership(aDir).record.deliveryRoundId, r2.deliveryRoundId)
    // 非法参数
    assert.throws(() => invalidateChildDeliveryRound({ childDir: aDir, specBase, project: P, parentId: p }), (e) => e.code === 'invalid_payload')
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-E3 联合验收：轻量子包归档交付→collectAndAcceptJoint 真实落盘；证据/冻结/损坏/错版阻断', async () => {
  const specBase = tmpSpec()
  try {
    const p = nextParent()
    const dir = '2026-12-15-child-light'
    await setupActiveParent(specBase, [dir], p)
    const { round, archivedDir } = makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
    writeParentQaReview(specBase, p)
    writeJointReport(specBase, p, { project: P })
    const summary0 = inspectMaster(p, 1, { specBase, cwd: specBase, project: P })
    const ch0 = summary0.children[0]
    assert.equal(ch0.lane, 'lightweight'); assert.equal(ch0.delivered, true); assert.equal(ch0.deliveryRoundId, round.deliveryRoundId)
    assert.equal(summary0.jointCurrentValid, false)
    // 纯计算：缺证据阻断
    const vEmpty = computeJointVerdict(summary0, {})
    assert.equal(vEmpty.ok, false); assert.ok(vEmpty.reasons.includes('parent_qa_missing')); assert.ok(vEmpty.reasons.includes('acceptance_report_refs_empty'))
    // 真实 collect（实际落盘 joint-acceptance.json）
    const acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
    assert.equal(acc.ok, true, JSON.stringify(acc))
    assert.equal(acc.verdict, 'accepted')
    const jointPath = join(specBase, 'changes', p, 'joint-acceptance.json')
    assert.equal(existsSync(jointPath), true)
    const joint = JSON.parse(readFileSync(jointPath, 'utf8'))
    assert.equal(joint.schemaVersion, 1); assert.equal(joint.project, P); assert.equal(joint.parentId, p)
    assert.equal(joint.current.revision, 1); assert.equal(joint.current.digest, summary0.active.digest)
    assert.ok(joint.current.parentQaRef.includes('stage-reviews')); assert.equal(joint.current.parentQaSha256.length, 64)
    assert.ok(joint.current.acceptanceReportRefs.length >= 1)
    assert.equal(joint.current.childDeliveries.length, 1)
    const cd = joint.current.childDeliveries[0]
    assert.equal(cd.childId, 'c-1'); assert.equal(cd.lane, 'lightweight'); assert.equal(cd.deliveryRoundId, round.deliveryRoundId)
    assert.ok(cd.evidenceRefs.length >= 3)
    const summary1 = inspectMaster(p, 1, { specBase, cwd: specBase, project: P })
    assert.equal(summary1.jointCurrentValid, true)
    const close = checkAdmission(summary1, 'parent-close', {})
    assert.equal(close.allowed, true, JSON.stringify(close))
    const vj = verifyJointBeforeArchive({ specBase, parentId: p })
    assert.equal(vj.ok, true, JSON.stringify(vj.reasons))
    // 证据内容被替换（原字节 SHA-256 失配）→ 归档前重验阻断；acceptJoint 同样阻断
    const closeReceipt = join(archivedDir, 'close-receipt.md')
    writeFileSync(closeReceipt, '# 被篡改的收口回执\n')
    const vjBad = verifyJointBeforeArchive({ specBase, parentId: p })
    assert.equal(vjBad.ok, false); assert.ok(vjBad.reasons.some((r) => r.includes('evidence_sha_mismatch')))
    const accOld = await acceptJoint(p, 1, summary0.active.digest, {
      project: P,
      parentQaRef: joint.current.parentQaRef,
      parentQaSha256: joint.current.parentQaSha256,
      acceptanceReportRefs: joint.current.acceptanceReportRefs,
      childDeliveries: joint.current.childDeliveries,
    }, { specBase, cwd: specBase, project: P })
    assert.equal(accOld.ok, false); assert.ok(accOld.reasons.some((r) => r.includes('evidence_sha_mismatch')))
    // 恢复证据后：待决复评冻结阻断（损坏账本 fail-closed）
    writeFileSync(closeReceipt, '# 收口回执\n')
    const parentDir = join(specBase, 'changes', p)
    writeFileSync(join(parentDir, 'delivery-boundary.json'), JSON.stringify({
      schemaVersion: 1, mode: 'split-approved', handoff: null,
      reassessment: { status: 'pending_review', targetRevision: 2, affectedIds: [], affectedChildIds: [], affectedContracts: [] },
    }))
    const accFrozen = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
    assert.equal(accFrozen.ok, false); assert.ok(accFrozen.reasons.some((r) => r.startsWith('delivery_reassessment_pending:')))
    writeFileSync(join(parentDir, 'delivery-boundary.json'), '{bad')
    const accCorrupt = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
    assert.equal(accCorrupt.ok, false); assert.ok(accCorrupt.reasons.includes('boundary_file_corrupted'))
    assert.throws(() => verifyJointBeforeArchive({ specBase, parentId: p }), (e) => e.code === 'boundary_file_corrupted')
    // 清除冻结文件后，新修订 pending 存在时旧版联验被拒
    rmSync(join(parentDir, 'delivery-boundary.json'), { force: true })
    const p2 = nextParent()
    const spec2 = tmpSpec()
    try {
      await setupActiveParent(spec2, ['2026-12-15-child-light'], p2)
      makeDeliveredLightweightChild(spec2, p2, '2026-12-15-child-light', 'c-1')
      writeParentQaReview(spec2, p2)
      writeJointReport(spec2, p2, { project: P })
      assert.equal((await collectAndAcceptJoint({ specBase: spec2, cwd: spec2, parentId: p2 })).ok, true)
      const masterOld = readMaster({ specBase: spec2, parentId: p2 })
      const m2 = manifestWithChildren(P, p2, 2, ['2026-12-15-child-light', '2026-12-15-child-new'])
      const a2 = payloadFor(P, p2, 2, m2, spec2)
      const sub2 = await submitApprovedPending(a2)
      assert.equal(sub2.ok, true, JSON.stringify(sub2))
      const accPending = await collectAndAcceptJoint({ specBase: spec2, cwd: spec2, parentId: p2 })
      assert.equal(accPending.ok, false); assert.ok(accPending.reasons.some((r) => r === 'pending_revision_unconfirmed' || r.startsWith('pending_')))
      const sPending = inspectMaster(p2, 1, { specBase: spec2, cwd: spec2, project: P })
      const cPending = checkAdmission(sPending, 'parent-close', {})
      assert.equal(cPending.allowed, false); assert.ok(cPending.reasons.includes('pending_revision_unconfirmed'))
      assert.ok(masterOld.active.revision === 1)
    } finally { rmSync(spec2, { recursive: true, force: true }) }
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-E4 progress 旁路准入（assertProgressAdmission）与重开轮次同步失效（invalidateReopenedRound）', async () => {
  const specBase = tmpSpec()
  try {
    // 普通单变更零回归
    mkdirSync(join(specBase, 'changes', '2026-12-15-plain'), { recursive: true })
    const plain = assertProgressAdmission({ cwd: specBase, specBase, changeName: '2026-12-15-plain', stageName: 'execute', attemptComplete: true })
    assert.equal(plain.managed, false); assert.equal(plain.allowed, true)
    const p = nextParent()
    const dirs = ['2026-12-15-child-a', '2026-12-15-child-b']
    await setupActiveParent(specBase, dirs, p)
    const aDir = join(specBase, 'changes', dirs[0])
    const bDir = join(specBase, 'changes', dirs[1])
    // 受管子包 execute 经 progress update-step/complete-stage 旁路完成 → 拒绝并指引 run execute --done
    const chBypass = assertProgressAdmission({ cwd: specBase, specBase, changeName: dirs[0], stageName: 'execute', attemptComplete: true })
    assert.equal(chBypass.managed, true); assert.equal(chBypass.allowed, false)
    assert.ok(chBypass.reasons.includes('managed_execute_bypass_denied'))
    assert.match(chBypass.next, /run execute --done/)
    assert.match(chBypass.next, /deliveryRoundId|轮次/)
    // 关联父包 execute 旁路同样拒绝，指引 acceptJoint/联合验收
    const paBypass = assertProgressAdmission({ cwd: specBase, specBase, changeName: p, stageName: 'execute', attemptComplete: true })
    assert.equal(paBypass.managed, true); assert.equal(paBypass.allowed, false)
    assert.ok(paBypass.reasons.includes('managed_execute_bypass_denied'))
    assert.match(paBypass.next, /acceptJoint|联合验收/)
    // 非 execute 步骤（如 brainstorm）不触发旁路拒绝，走统一准入
    const chStep = assertProgressAdmission({ cwd: specBase, specBase, changeName: dirs[0], stageName: 'brainstorm', attemptComplete: true })
    assert.equal(chStep.allowed, true, JSON.stringify(chStep))
    // 内部崩溃补盖通道（已核验正式收口依据）允许
    const verified = assertProgressAdmission({ cwd: specBase, specBase, changeName: dirs[0], stageName: 'execute', attemptComplete: true, masterVerified: true })
    assert.equal(verified.allowed, true); assert.equal(verified.verified, true)
    // 重开失效：delivered → invalidated
    const round = issueChildDeliveryRound({ childDir: aDir, specBase, project: P, parentId: p, childId: 'c-1' })
    const inv1 = invalidateReopenedRound({ cwd: specBase, specBase, changeName: dirs[0], reopenStageName: 'execute' })
    assert.equal(inv1.changed, true); assert.equal(inv1.ownership.roundState, 'invalidated')
    assert.equal(readChildOwnership(aDir).record.roundState, 'invalidated')
    // 再次重开：已 invalidated 幂等零写
    const inv1b = invalidateReopenedRound({ cwd: specBase, specBase, changeName: dirs[0], reopenStageName: 'execute' })
    assert.equal(inv1b.changed, false)
    // pending 子包重开 brainstorm/plan 不做无效失效写
    const invPending = invalidateReopenedRound({ cwd: specBase, specBase, changeName: dirs[1], reopenStageName: 'brainstorm', downstreamStages: ['plan', 'execute'], executeCompletedBefore: true })
    assert.equal(invPending.changed, false)
    assert.equal(readChildOwnership(bDir).record.roundState, 'pending')
    // 级联 stale 失效：上游重开使已完成 execute 变 stale → invalidated
    const round2 = issueChildDeliveryRound({ childDir: bDir, specBase, project: P, parentId: p, childId: 'c-2' })
    assert.equal(round2.roundState, 'delivered')
    const invCascadeNo = invalidateReopenedRound({ cwd: specBase, specBase, changeName: dirs[1], reopenStageName: 'brainstorm', downstreamStages: ['plan', 'execute'], executeCompletedBefore: false })
    assert.equal(invCascadeNo.changed, false)
    const invCascade = invalidateReopenedRound({ cwd: specBase, specBase, changeName: dirs[1], reopenStageName: 'brainstorm', downstreamStages: ['plan', 'execute'], executeCompletedBefore: true })
    assert.equal(invCascade.changed, true); assert.equal(invCascade.ownership.roundState, 'invalidated')
    assert.equal(round.deliveryRoundId !== round2.deliveryRoundId, true)
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-E5 统一归档终写重验：普通零锁快路径/父包缺联验阻断/自愈重验/子包先于父归档/锁无泄漏', async () => {
  function stubPm() { return { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } } }
  function lockFiles(specBase) {
    const p = join(specBase, '.locks'); if (!existsSync(p)) return []
    try { return readdirSync(p).filter((f) => f.endsWith('.lock') || f.includes('.claim')) } catch { return [] }
  }
  // 1) 非受管普通单变更：零加锁快路径
  {
    const specBase = tmpSpec()
    try {
      const src = join(specBase, 'changes', '2026-12-15-plain')
      mkdirSync(src, { recursive: true }); writeFileSync(join(src, 'design.md'), '# plain\n')
      const dest = join(specBase, 'changes', 'archive', '2026-12-15-plain')
      const pm = stubPm()
      const r = await verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: '2026-12-15-plain', srcDir: src, destDir: dest })
      assert.equal(r.protected, false); assert.equal(r.moved, true)
      assert.equal(existsSync(dest), true); assert.equal(existsSync(src), false)
      assert.deepEqual(pm.unregistered, ['2026-12-15-plain'])
      assert.deepEqual(lockFiles(specBase), [])
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // 2) 父包无联合验收 → 阻断且不移动、无锁残留
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      await setupActiveParent(specBase, ['2026-12-15-child-a'], p)
      const src = join(specBase, 'changes', p)
      const dest = join(specBase, 'changes', 'archive', p)
      const pm = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: p, srcDir: src, destDir: dest }),
        (e) => e instanceof ArchiveGuardError && e.reasons.some((r) => r.includes('joint_acceptance'))
      )
      assert.equal(existsSync(src), true); assert.equal(existsSync(dest), false)
      assert.deepEqual(pm.unregistered, [])
      assert.deepEqual(lockFiles(specBase), [])
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // 3) 父包联合验收齐全 → 锁内重验+移动+注销；随后从 archive 自愈终写重验（覆盖搬移后证据路径）
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-light'
      await setupActiveParent(specBase, [dir], p)
      makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
      writeParentQaReview(specBase, p)
      writeJointReport(specBase, p, { project: P })
      const acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc.ok, true, JSON.stringify(acc))
      const src = join(specBase, 'changes', p)
      const dest = join(specBase, 'changes', 'archive', p)
      const pm = stubPm()
      const r = await verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: p, srcDir: src, destDir: dest })
      assert.equal(r.protected, true); assert.equal(r.moved, true)
      assert.equal(existsSync(dest), true); assert.equal(existsSync(src), false)
      assert.deepEqual(pm.unregistered, [p])
      assert.deepEqual(lockFiles(specBase), [])
      // 自愈#2：源已缺，从 archive 目录全量重验通过才补注销
      const pm2 = stubPm()
      const heal = await verifyAndExecuteProtectedArchive({ pm: pm2, cwd: specBase, specBase, changeName: p, srcDir: src, destDir: dest, archivedDir: dest, selfHeal: true })
      assert.equal(heal.protected, true); assert.equal(heal.healed, true); assert.equal(heal.moved, false)
      assert.deepEqual(pm2.unregistered, [p])
      assert.deepEqual(lockFiles(specBase), [])
      // 证据被替换后自愈重验必须阻断、不补注销
      const childReceipt = join(specBase, 'changes', 'archive', dir, 'close-receipt.md')
      writeFileSync(childReceipt, '# 篡改\n')
      const pm3 = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm: pm3, cwd: specBase, specBase, changeName: p, srcDir: src, destDir: dest, archivedDir: dest, selfHeal: true }),
        (e) => e instanceof ArchiveGuardError && e.reasons.some((x) => x.includes('evidence_sha_mismatch'))
      )
      assert.deepEqual(pm3.unregistered, [])
      assert.deepEqual(lockFiles(specBase), [])
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // 4) 子包先于父独立归档：只校验自身归属与 deliveryRoundId，不要求父 joint；未交付阻断
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      const src = join(specBase, 'changes', dir)
      const dest = join(specBase, 'changes', 'archive', dir)
      const pm0 = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm: pm0, cwd: specBase, specBase, changeName: dir, srcDir: src, destDir: dest }),
        (e) => e instanceof ArchiveGuardError && e.code === 'child_round_not_delivered'
      )
      assert.equal(existsSync(src), true); assert.equal(existsSync(dest), false); assert.deepEqual(pm0.unregistered, [])
      writeFileSync(join(src, 'flow-state.yaml'), 'tier: thin\nsubsteps:\n  artifacts: done\n  contract: done\n  acceptance: done\n  ledger: done\n  patch: done\n  review: done\n  probes: done\n  distill: done\n  archive: done\n  events: done\n')
      writeFileSync(join(src, 'close-receipt.md'), '# 回执\n')
      writeFileSync(join(src, 'change-patch.json'), JSON.stringify({ files: [] }) + '\n')
      const round = issueChildDeliveryRound({ childDir: src, specBase, project: P, parentId: p, childId: 'c-1' })
      const pm = stubPm()
      const r = await verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: dir, srcDir: src, destDir: dest, archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId } })
      assert.equal(r.protected, true); assert.equal(r.moved, true); assert.equal(r.lane, 'child')
      assert.equal(existsSync(dest), true); assert.deepEqual(pm.unregistered, [dir])
      assert.deepEqual(lockFiles(specBase), [])
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('C-E6 父包清单与回执双灭失但子包归属在场 → parent_relation_lost 阻断核实', async () => {
  const specBase = tmpSpec()
  try {
    const p = nextParent()
    const dir = '2026-12-15-child-a'
    await setupActiveParent(specBase, [dir], p)
    const childDir = join(specBase, 'changes', dir)
    rmSync(join(specBase, 'changes', p, 'master.json'), { force: true })
    rmSync(join(specBase, 'changes', p, 'approvals'), { recursive: true, force: true })
    const summary = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
    assert.equal(summary.defect.code, 'parent_relation_lost')
    const adm = checkAdmission(summary, 'child-step', { changeId: dir, childId: 'c-1', phase: 'brainstorm' })
    assert.equal(adm.allowed, false)
    assert.ok(adm.reasons.includes('master_defect:parent_relation_lost'))
    // 真实 runMasterAdmission 路径同源 fail-closed
    const rt = await (await import('../src/run/gates.js')).runMasterAdmission({ cwd: specBase, changeName: dir, specBase, action: 'child-step', phase: 'brainstorm' })
    assert.equal(rt.managed, true); assert.equal(rt.allowed, false)
    assert.ok(rt.reasons.includes('master_defect:parent_relation_lost'))
    // 父包自身入口（无 master/approvals 但仍有子包归属指向）同源 fail-closed
    const { validateMasterSync } = await import('../src/stage-contract.js')
    const v = validateMasterSync(specBase, p, { specRoot: specBase })
    assert.equal(v.ok, false)
    assert.ok(v.errors.some((e) => e.includes('parent_relation_lost')))
    const gates = await import('../src/run/gates.js')
    const admP = await gates.runMasterAdmission({ cwd: specBase, changeName: p, specBase, action: 'parent-step', phase: 'plan' })
    assert.equal(admP.managed, true); assert.equal(admP.allowed, false)
    assert.ok(admP.reasons.includes('master_defect:parent_relation_lost'))
    const ar = await gates.runMasterApplyOnCompletion({ stageName: 'brainstorm', cwd: specBase, changeName: p, specBase })
    assert.equal(ar.ok, false); assert.equal(ar.errorCode, 'parent_relation_lost')
    const cj = await gates.collectJointOnExecuteDone({ cwd: specBase, changeName: p, specBase })
    assert.equal(cj.ok, false); assert.equal(cj.errorCode, 'parent_relation_lost')
    const pmStub = { unregisterChange() {}, archiveStepNamesForArchive() { return null } }
    await assert.rejects(
      () => verifyAndExecuteProtectedArchive({ pm: pmStub, cwd: specBase, specBase, changeName: p, srcDir: join(specBase, 'changes', p), destDir: join(specBase, 'changes', 'archive', p) }),
      (e) => e instanceof ArchiveGuardError && e.code === 'parent_relation_lost'
    )
    assert.equal(existsSync(childDir), true)
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

// ============ Wave 6（2026-12-15 外部核查返修）============

test('C-E7 受管关系识别单一来源（P0-1/D-009@v1）：全部子包归档后清单缺失/双灭失/approvals-only 阻断归档与各入口；三态区分；指纹缓存', async () => {
  const gates = await import('../src/run/gates.js')
  const { identifyManagedRelation } = await import('../src/master-manifest.js')
  const { findChildOwnershipForParent } = await import('../src/master-relations.js')
  function stubPm() { return { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } } }
  // (a) 子包经真实归档守卫移入 archive 后：移走父 master.json 保留 approvals → 归档必须阻断 approval_without_master
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      const cSrc = join(specBase, 'changes', dir)
      writeFileSync(join(cSrc, 'flow-state.yaml'), 'tier: thin\nsubsteps:\n  artifacts: done\n  contract: done\n  acceptance: done\n  ledger: done\n  patch: done\n  review: done\n  probes: done\n  distill: done\n  archive: done\n  events: done\n')
      writeFileSync(join(cSrc, 'close-receipt.md'), '# 回执\n')
      writeFileSync(join(cSrc, 'change-patch.json'), JSON.stringify({ files: [] }) + '\n')
      const round = issueChildDeliveryRound({ childDir: cSrc, specBase, project: P, parentId: p, childId: 'c-1' })
      const pmC = stubPm()
      const rc = await verifyAndExecuteProtectedArchive({ pm: pmC, cwd: specBase, specBase, changeName: dir, srcDir: cSrc, destDir: join(specBase, 'changes', 'archive', dir), archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId } })
      assert.equal(rc.lane, 'child')
      assert.equal(existsSync(join(specBase, 'changes', 'archive', dir, 'master-ownership.json')), true, '子包归属随归档留在 archive/')
      // 全部子包已归档 → 移走 master.json，保留 approvals/
      const pSrc = join(specBase, 'changes', p)
      renameSync(join(pSrc, 'master.json'), join(specBase, 'master.json.bak'))
      const rel = identifyManagedRelation({ specBase, parentId: p })
      assert.equal(rel.code, 'approval_without_master', JSON.stringify(rel))
      assert.equal(rel.master.state, 'missing'); assert.equal(rel.approvals.state, 'present')
      assert.equal(rel.relation.state, 'present'); assert.equal(rel.relation.children[0].archived, true)
      const pm = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: p, srcDir: pSrc, destDir: join(specBase, 'changes', 'archive', p) }),
        (e) => e instanceof ArchiveGuardError && e.code === 'approval_without_master'
      )
      assert.equal(existsSync(pSrc), true, '父包目录不得被移动'); assert.deepEqual(pm.unregistered, [])
      // 各入口同源
      assert.equal((await gates.collectJointOnExecuteDone({ cwd: specBase, changeName: p, specBase })).errorCode, 'approval_without_master')
      assert.equal((await gates.runMasterApplyOnCompletion({ stageName: 'brainstorm', cwd: specBase, changeName: p, specBase })).errorCode, 'approval_without_master')
      const admP = await gates.runMasterAdmission({ cwd: specBase, changeName: p, specBase, action: 'parent-step', phase: 'plan' })
      assert.equal(admP.managed, true); assert.equal(admP.allowed, false); assert.ok(admP.reasons.includes('master_defect:approval_without_master'))
      const { validateMasterSync } = await import('../src/stage-contract.js')
      assert.equal(validateMasterSync(specBase, p, { specRoot: specBase }).ok, false)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (b) 同时移走 approvals/ → parent_relation_lost（证据来自 changes/archive/<child>/master-ownership.json）
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
      const pSrc = join(specBase, 'changes', p)
      rmSync(join(pSrc, 'master.json'), { force: true })
      rmSync(join(pSrc, 'approvals'), { recursive: true, force: true })
      assert.equal(existsSync(join(specBase, 'changes', dir)), false)
      const found = findChildOwnershipForParent(specBase, p)
      assert.equal(found.length, 1); assert.equal(found[0].archived, true)
      const rel = identifyManagedRelation({ specBase, parentId: p })
      assert.equal(rel.code, 'parent_relation_lost', JSON.stringify(rel))
      assert.equal(rel.relation.children[0].dir, dir)
      const pm = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: p, srcDir: pSrc, destDir: join(specBase, 'changes', 'archive', p) }),
        (e) => e instanceof ArchiveGuardError && e.code === 'parent_relation_lost'
      )
      assert.equal(existsSync(pSrc), true); assert.deepEqual(pm.unregistered, [])
      // (c) 自愈#2 形态：父目录已被手工搬进 archive/ 且清单回执双灭失 → 禁止补注销
      const archivedP = join(specBase, 'changes', 'archive', p)
      renameSync(pSrc, archivedP)
      const pmH = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm: pmH, cwd: specBase, specBase, changeName: p, srcDir: pSrc, destDir: archivedP, archivedDir: archivedP, selfHeal: true }),
        (e) => e instanceof ArchiveGuardError && e.code === 'parent_relation_lost'
      )
      assert.deepEqual(pmH.unregistered, [])
      // 自愈#2 approvals-only 形态同判
      mkdirSync(join(archivedP, 'approvals'), { recursive: true })
      const pmH2 = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm: pmH2, cwd: specBase, specBase, changeName: p, srcDir: pSrc, destDir: archivedP, archivedDir: archivedP, selfHeal: true }),
        (e) => e instanceof ArchiveGuardError && e.code === 'approval_without_master'
      )
      assert.deepEqual(pmH2.unregistered, [])
      const admP = await gates.runMasterAdmission({ cwd: specBase, changeName: p, specBase, action: 'parent-step', phase: 'plan' })
      assert.equal(admP.allowed, false)
      // 已归档父包目录（P1-B 回退解析）：此刻归档目录内 approvals/ 空目录在场 → approval_without_master（此前双灭失态为 parent_relation_lost），两者皆 fail-closed
      assert.ok(admP.reasons.includes('master_defect:approval_without_master') || admP.reasons.includes('master_defect:parent_relation_lost'), JSON.stringify(admP.reasons))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (d) 三态区分：非法 JSON → corrupted；不可读（目录占位 → EISDIR）→ unreadable；确实不存在 → missing
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      await setupActiveParent(specBase, ['2026-12-15-child-a'], p)
      const pSrc = join(specBase, 'changes', p)
      writeFileSync(join(pSrc, 'master.json'), '{bad json')
      let rel = identifyManagedRelation({ specBase, parentId: p })
      assert.equal(rel.master.state, 'corrupted'); assert.equal(rel.code, 'master_corrupted'); assert.equal(rel.managed, true)
      rmSync(join(pSrc, 'master.json'), { force: true })
      mkdirSync(join(pSrc, 'master.json'))
      rel = identifyManagedRelation({ specBase, parentId: p })
      assert.equal(rel.master.state, 'unreadable', JSON.stringify(rel.master)); assert.equal(rel.code, 'master_unreadable')
      const pm = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: p, srcDir: pSrc, destDir: join(specBase, 'changes', 'archive', p) }),
        (e) => e instanceof ArchiveGuardError
      )
      assert.deepEqual(pm.unregistered, [])
      // 普通变更：三源皆缺 → not_managed，零加锁快路径照常
      const plainDir = join(specBase, 'changes', '2026-12-15-plain')
      mkdirSync(plainDir, { recursive: true }); writeFileSync(join(plainDir, 'design.md'), '# plain\n')
      const plain = identifyManagedRelation({ specBase, parentId: '2026-12-15-plain' })
      assert.equal(plain.code, 'not_managed'); assert.equal(plain.managed, false)
      const pmPlain = stubPm()
      const r = await verifyAndExecuteProtectedArchive({ pm: pmPlain, cwd: specBase, specBase, changeName: '2026-12-15-plain', srcDir: plainDir, destDir: join(specBase, 'changes', 'archive', '2026-12-15-plain') })
      assert.equal(r.protected, false); assert.equal(r.moved, true)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (e) 指纹缓存：目录名集合不变不重扫；子目录成员变化（手工 mv 进 archive）必重扫并识别到归档归属
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      const { scanChildOwnership } = await import('../src/master-relations.js')
      const s1 = scanChildOwnership(specBase, { fresh: true })
      assert.equal(s1.cacheHit, false)
      const s2 = scanChildOwnership(specBase)
      assert.equal(s2.cacheHit, true, '成员未变 → 命中缓存不重扫')
      assert.equal(s2.scannedAt, s1.scannedAt)
      // 手工 mv 子包进 archive（绕过 CLI）→ 目录名集合变化 → 重扫
      mkdirSync(join(specBase, 'changes', 'archive'), { recursive: true })
      renameSync(join(specBase, 'changes', dir), join(specBase, 'changes', 'archive', dir))
      const s3 = scanChildOwnership(specBase)
      assert.equal(s3.cacheHit, false)
      assert.equal(s3.children.length, 1); assert.equal(s3.children[0].archived, true)
      assert.equal(findChildOwnershipForParent(specBase, p).length, 1)
      // 缓存损坏视同缺失 → 新进程视角（无 memo）重扫并回写；再次新进程命中磁盘缓存
      const cacheP = runtimeStatePath(join(specBase, '.runtime'), 'master-relations.cache.json')
      assert.equal(existsSync(cacheP), true)
      writeFileSync(cacheP, '{corrupt')
      const corruptMod = await import(`../src/master-relations.js?memo=${randomBytes(3).toString('hex')}`)
      const s4 = corruptMod.scanChildOwnership(specBase)
      assert.equal(s4.cacheHit, false); assert.equal(s4.children.length, 1)
      const freshMod = await import(`../src/master-relations.js?memo=${randomBytes(3).toString('hex')}`)
      const s5 = freshMod.scanChildOwnership(specBase)
      assert.equal(s5.cacheHit, true); assert.equal(s5.children[0].archived, true)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

/** 结构化联验报告（D-012@v1 契约）：frontmatter 绑定 parentId/revision/digest/children[].deliveryRoundId/verdict——见 test/_master-test-helpers.mjs。 */
test('C-E9 子包交付路径按真实完成事实判定（P1-1/D-011@v1）：thick 自动升厚 flow 完成计入交付；未完成升厚阻断；run 路径与 flow 进行中区分', async () => {
  const { makeRepo, initChange, seedStage, cleanup } = await import('./_complete-step-harness.mjs')
  try {
    // ① 真实归档样本形态：tier thick + upgrade_reason + born_face thin，flow done 全子步完成 → flow 路径计入交付
    {
      const specBase = tmpSpec()
      try {
        const p = nextParent()
        const dir = '2026-12-15-child-thick'
        await setupActiveParent(specBase, [dir], p)
        const childDir = join(specBase, 'changes', dir)
        writeFileSync(join(childDir, 'flow-state.yaml'), 'tier: thick\nborn_face: thin\nupgrade_reason: "verify 实测失败——失败自动升厚"\nlegacy_fallback: false\nsubsteps:\n  artifacts: done\n  contract: done\n  acceptance: done\n  ledger: done\n  patch: done\n  review: done\n  probes: done\n  distill: done\n  archive: done\n  events: done\n')
        writeFileSync(join(childDir, 'close-receipt.md'), '# 回执\n')
        writeFileSync(join(childDir, 'change-patch.json'), '{}\n')
        const round = issueChildDeliveryRound({ childDir, specBase, project: P, parentId: p, childId: 'c-1' })
        mkdirSync(join(specBase, 'changes', 'archive'), { recursive: true })
        renameSync(childDir, join(specBase, 'changes', 'archive', dir))
        const s = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
        const c = s.children[0]
        assert.equal(c.lane, 'lightweight', JSON.stringify({ lane: c.lane, blockers: c.blockers }))
        assert.equal(c.laneReason, 'flow_completed'); assert.equal(c.path, 'flow'); assert.equal(c.governance, 'auto_thickened'); assert.equal(c.flowTier, 'thick')
        assert.match(String(c.upgradeReason), /自动升厚/)
        assert.equal(c.delivered, true, JSON.stringify(c.blockers))
        assert.equal(checkAdmission(s, 'parent-execute', {}).allowed, true, '父包联验准入不得被 thick 误判阻断')
      } finally { rmSync(specBase, { recursive: true, force: true }) }
    }
    // ② 自动升厚未完成（子步未齐）→ 不计入并列缺失子步
    {
      const specBase = tmpSpec()
      try {
        const p = nextParent()
        const dir = '2026-12-15-child-thick-wip'
        await setupActiveParent(specBase, [dir], p)
        const childDir = join(specBase, 'changes', dir)
        writeFileSync(join(childDir, 'flow-state.yaml'), 'tier: thick\nborn_face: thin\nupgrade_reason: "verify 实测失败——失败自动升厚"\nsubsteps:\n  artifacts: done\n  contract: done\n  acceptance: pending\n  patch: done\n')
        const s = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
        const c = s.children[0]
        assert.equal(c.lane, 'lightweight'); assert.equal(c.laneReason, 'flow_in_progress'); assert.equal(c.governance, 'auto_thickened')
        assert.equal(c.delivered, false)
        assert.ok(c.blockers.some((b) => b.includes('子步未全部 done') && b.includes('acceptance')), JSON.stringify(c.blockers))
      } finally { rmSync(specBase, { recursive: true, force: true }) }
    }
    // ③ 主动转完整流程：无 flow-state、进度库 execute completed + QA pass → run 路径交付
    {
      const { cwd, specBase } = makeRepo('master-lane-')
      const p = nextParent()
      const dir = '2026-12-15-child-run'
      await setupActiveParent(specBase, [dir], p)
      const pm = await initChange(cwd, specBase, dir)
      // 子包骨架目录已由建包创建；initChange 仅登记进度库
      await seedStage(pm, cwd, dir, 'brainstorm', [{ name: 's1', status: 'completed' }], 'completed')
      await seedStage(pm, cwd, dir, 'plan', [{ name: 's1', status: 'completed' }], 'completed')
      await seedStage(pm, cwd, dir, 'execute', [{ name: 's1', status: 'completed' }], 'completed')
      writeParentQaReview(specBase, dir, 'review-2026-12-15-010102')
      const round = issueChildDeliveryRound({ childDir: join(specBase, 'changes', dir), specBase, project: P, parentId: p, childId: 'c-1' })
      const s = inspectMaster(p, null, { specBase, cwd, project: P })
      const c = s.children[0]
      assert.equal(c.lane, 'full', JSON.stringify({ lane: c.lane, blockers: c.blockers }))
      assert.equal(c.laneReason, 'run_path'); assert.equal(c.path, 'run'); assert.equal(c.governance, 'run')
      assert.equal(c.delivered, true, JSON.stringify(c.blockers))
      assert.equal(c.deliveryRoundId, round.deliveryRoundId)
      // QA 审查 gap 1c 回归：活动完整子包的联验证据须含 execute QA 引用（specBase 相对路径解析），子包 QA 被 SHA 绑定
      writeParentQaReview(specBase, p)
      writeJointReport(specBase, p, { cwd, project: P })
      const accFull = await collectAndAcceptJoint({ specBase, cwd, parentId: p, project: P })
      assert.equal(accFull.ok, true, JSON.stringify(accFull))
      const qaRefs = accFull.current.childDeliveries[0].evidenceRefs.filter((e) => /^\.runtime\/stage-reviews\//.test(e.path))
      assert.equal(qaRefs.length, 1, `联验证据应含 execute QA 引用：${JSON.stringify(accFull.current.childDeliveries[0].evidenceRefs.map((e) => e.path))}`)
      assert.equal(qaRefs[0].sha256.length, 64)
    }
    // ④ flow-state 残留（子步未齐）但进度库已有 execute 阶段 → run 路径（转完整流程后），不再按 flow 进行中
    {
      const { cwd, specBase } = makeRepo('master-lane2-')
      const p = nextParent()
      const dir = '2026-12-15-child-conv'
      await setupActiveParent(specBase, [dir], p)
      const childDir = join(specBase, 'changes', dir)
      writeFileSync(join(childDir, 'flow-state.yaml'), 'tier: thin\nsubsteps:\n  artifacts: done\n  patch: pending\n')
      const pm = await initChange(cwd, specBase, dir)
      await seedStage(pm, cwd, dir, 'plan', [{ name: 's1', status: 'in-progress' }], 'in-progress')
      const s = inspectMaster(p, null, { specBase, cwd, project: P })
      const c = s.children[0]
      assert.equal(c.lane, 'full'); assert.equal(c.laneReason, 'run_path'); assert.equal(c.delivered, false)
    }
  } finally { cleanup() }
})

test('C-E10 联合验收报告结构化准入（P1-2/D-012@v1）：仅四件套不 accepted；frontmatter 绑定当前 active 与子包轮次；过期/失配/rejected 阻断；designBasisRefs 另记', async () => {
  function stubPm() { return { unregisterChange() {}, archiveStepNamesForArchive() { return null } } }
  // 契约直测：parseJointAcceptanceReport——非报告/缺字段/非法 frontmatter/.json 等效
  {
    const { parseJointAcceptanceReport } = await import('../src/master-status.js')
    const tmp = tmpSpec()
    try {
      const plain = join(tmp, 'design.md'); writeFileSync(plain, '# 设计\n')
      assert.equal(parseJointAcceptanceReport(plain).isReport, false)
      const prose = join(tmp, 'acceptance.md'); writeFileSync(prose, '# 验收\n\n全部通过 accepted joint acceptance\n')
      assert.equal(parseJointAcceptanceReport(prose).isReport, false, '散文关键词不构成报告')
      const bad = join(tmp, 'r-bad.md'); writeFileSync(bad, '---\nkind: joint-acceptance-report\nschemaVersion: 1\n---\n# x\n')
      const pb = parseJointAcceptanceReport(bad)
      assert.equal(pb.isReport, true); assert.equal(pb.ok, false); assert.ok(pb.issues.includes('parentId') && pb.issues.includes('revision'))
      const badYaml = join(tmp, 'r-yaml.md'); writeFileSync(badYaml, '---\nkind: [unclosed\n---\n')
      assert.equal(parseJointAcceptanceReport(badYaml).isReport, false)
      const asJson = join(tmp, 'r.json'); writeFileSync(asJson, JSON.stringify({ kind: 'joint-acceptance-report', schemaVersion: 1, parentId: 'p', revision: 1, digest: 'a'.repeat(64), children: [{ childId: 'c', deliveryRoundId: 'r1-aabbccdd' }], verdict: 'accepted' }))
      const pj = parseJointAcceptanceReport(asJson)
      assert.equal(pj.isReport, true); assert.equal(pj.ok, true); assert.equal(pj.binding.digest, 'a'.repeat(64))
      const unquotedDigits = join(tmp, 'r-digits.md'); writeFileSync(unquotedDigits, `---\nkind: joint-acceptance-report\nschemaVersion: 1\nparentId: p\nrevision: 1\ndigest: ${'1'.repeat(64)}\nchildren:\n  - childId: c\n    deliveryRoundId: x\nverdict: accepted\n---\n`)
      assert.equal(parseJointAcceptanceReport(unquotedDigits).ok, false, '未加引号的全数字 digest 被 YAML 解析为数值 → fail-closed')
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  }
  // ① 父 QA pass + 父目录仅四件套（design/requirements/tasks/plan）→ 禁止 accepted，打印绑定模板
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      const { round } = makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
      const pDir = join(specBase, 'changes', p)
      for (const f of ['requirements.md', 'tasks.md', 'plan.md']) writeFileSync(join(pDir, f), `# ${f}\n`)
      rmSync(join(pDir, 'regression-samples.md'), { force: true })
      writeParentQaReview(specBase, p)
      rmSync(join(pDir, 'regression-samples.md'), { force: true })
      const acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc.ok, false, '仅有四件套不得生成联合验收')
      assert.equal(acc.reasons[0], 'joint_acceptance_report_missing', JSON.stringify(acc.reasons))
      assert.equal(existsSync(join(pDir, 'joint-acceptance.json')), false)
      const master = readMaster({ specBase, parentId: p })
      assert.match(acc.message, /kind: joint-acceptance-report/)
      assert.ok(acc.message.includes(p) && acc.message.includes(String(master.active.revision)) && acc.message.includes(master.active.digest), '绑定模板含 parentId/revision/digest')
      assert.ok(acc.message.includes('c-1') && acc.message.includes(round.deliveryRoundId), '绑定模板含 childId/deliveryRoundId')
      // 2026-12-23-execute-closeout-friction-fixes task-01：缺报告消息必须给落点——建议路径 + 文件名不限说明
      assert.ok(acc.message.includes(`建议落盘：${p}/joint-acceptance-report.md`) || acc.message.includes(`建议落盘：changes/${p}/joint-acceptance-report.md`), `缺报告消息含建议落盘路径（实际：${acc.message.split('\n').find(l => l.includes('建议落盘'))}）`)
      assert.ok(acc.message.includes('文件名不限'), '缺报告消息说明文件名不限')
      // 四件套文件名含关键词也不算（如 acceptance.md 无 frontmatter）
      writeFileSync(join(pDir, 'acceptance-report.md'), '# 验收报告\n\n全部通过。\n')
      const acc2 = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc2.ok, false); assert.equal(acc2.reasons[0], 'joint_acceptance_report_missing')
      // 无 frontmatter 的报告不得被登记
      assert.equal(existsSync(join(pDir, 'joint-acceptance.json')), false)
      // ② 复用既有验收产物：加 frontmatter 绑定 → accepted；acceptanceReportRefs 仅含该报告，designBasisRefs 另记四件套
      const master2 = readMaster({ specBase, parentId: p })
      writeFileSync(join(pDir, 'acceptance-report.md'), jointReportMd(p, master2.active.revision, master2.active.digest, [{ childId: 'c-1', deliveryRoundId: round.deliveryRoundId }]))
      const acc3 = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc3.ok, true, JSON.stringify(acc3))
      const j = JSON.parse(readFileSync(join(pDir, 'joint-acceptance.json'), 'utf8'))
      assert.deepEqual(j.current.acceptanceReportRefs.map((r) => r.path), [`changes/${p}/acceptance-report.md`])
      assert.ok(j.current.designBasisRefs.some((r) => r.path === `changes/${p}/design.md`), 'designBasisRefs 另记四件套')
      assert.ok(!j.current.acceptanceReportRefs.some((r) => /design\.md|requirements\.md|tasks\.md|plan\.md/.test(r.path)), '四件套不计入 acceptanceReportRefs')
      // 归档前重验通过
      assert.equal(verifyJointBeforeArchive({ specBase, parentId: p }).ok, true)
      const r = await verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd: specBase, specBase, changeName: p, srcDir: pDir, destDir: join(specBase, 'changes', 'archive', p) })
      assert.equal(r.protected, true); assert.equal(r.moved, true)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ③ 报告绑定旧 revision（增量升版后未重验）→ stale 阻断；children 缺子包 → mismatch；verdict rejected → rejected；.json 同键等效
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dirs = ['2026-12-15-child-a', '2026-12-15-child-b']
      const { m: m1 } = await setupActiveParent(specBase, dirs, p)
      const r1 = makeDeliveredLightweightChild(specBase, p, dirs[0], 'c-1')
      const r2 = makeDeliveredLightweightChild(specBase, p, dirs[1], 'c-2')
      writeParentQaReview(specBase, p)
      const pDir = join(specBase, 'changes', p)
      const active = readMaster({ specBase, parentId: p }).active
      // children 缺一子包
      writeFileSync(join(pDir, 'acceptance-report.md'), jointReportMd(p, active.revision, active.digest, [{ childId: 'c-1', deliveryRoundId: r1.round.deliveryRoundId }]))
      let acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc.ok, false); assert.equal(acc.reasons[0], 'joint_acceptance_report_mismatch', JSON.stringify(acc.reasons))
      // verdict rejected
      writeFileSync(join(pDir, 'acceptance-report.md'), jointReportMd(p, active.revision, active.digest, [{ childId: 'c-1', deliveryRoundId: r1.round.deliveryRoundId }, { childId: 'c-2', deliveryRoundId: r2.round.deliveryRoundId }], 'rejected'))
      acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc.ok, false); assert.equal(acc.reasons[0], 'joint_acceptance_report_rejected')
      // 绑定旧 revision
      writeFileSync(join(pDir, 'acceptance-report.md'), jointReportMd(p, 99, active.digest, [{ childId: 'c-1', deliveryRoundId: r1.round.deliveryRoundId }, { childId: 'c-2', deliveryRoundId: r2.round.deliveryRoundId }]))
      acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc.ok, false); assert.equal(acc.reasons[0], 'joint_acceptance_report_stale')
      // .json 同键对象等效 → accepted
      writeFileSync(join(pDir, 'acceptance-report.md'), jointReportMd(p, active.revision, active.digest, [{ childId: 'c-1', deliveryRoundId: r1.round.deliveryRoundId }, { childId: 'c-2', deliveryRoundId: r2.round.deliveryRoundId }]))
      rmSync(join(pDir, 'acceptance-report.md'))
      writeFileSync(join(pDir, 'acceptance-report.json'), JSON.stringify({ kind: 'joint-acceptance-report', schemaVersion: 1, parentId: p, revision: active.revision, digest: active.digest, children: [{ childId: 'c-1', deliveryRoundId: r1.round.deliveryRoundId }, { childId: 'c-2', deliveryRoundId: r2.round.deliveryRoundId }], verdict: 'accepted', notes: '复用既有验收产物' }, null, 2) + '\n')
      acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc.ok, true, JSON.stringify(acc))
      assert.deepEqual(acc.current.acceptanceReportRefs.map((x) => x.path), [`changes/${p}/acceptance-report.json`])
      // 子包重开 → 轮次失效 → 旧报告绑定失配：归档前重验阻断（报告 stale），需重验
      invalidateChildDeliveryRound({ childDir: join(specBase, 'changes', 'archive', dirs[1]), specBase, project: P, parentId: p, childId: 'c-2' })
      const v = verifyJointBeforeArchive({ specBase, parentId: p })
      assert.equal(v.ok, false)
      assert.ok(v.reasons.some((r) => r.startsWith('joint_acceptance_report_')), JSON.stringify(v.reasons))
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd: specBase, specBase, changeName: p, srcDir: pDir, destDir: join(specBase, 'changes', 'archive', p) }),
        (e) => e instanceof ArchiveGuardError && e.reasons.some((x) => x.startsWith('archive_guard:joint_acceptance_report_'))
      )
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('C-E8 子包归属身份独立核验（P0-2/D-010@v1）：篡改 project/parentId/childId/publishedRevision/roundId、活动归档并存、orphan 四入口同源阻断；增量修订兼容', async () => {
  function stubPm() { return { unregisterChange() {}, archiveStepNamesForArchive() { return null } } }
  // 契约直测：verifyChildOwnershipIdentity 逐字段冲突与合法增量修订（publishedRevision 早于 active）
  {
    const { verifyChildOwnershipIdentity } = await import('../src/master-status.js')
    const child = { id: 'c-1', dir: '2026-12-15-child-x', required: true }
    const active = { revision: 3, children: [{ id: 'c-1', dir: '2026-12-15-child-x' }] }
    const good = { exists: true, record: { project: P, parentId: 'p1', childId: 'c-1', publishedRevision: 2, roundSeq: 1, deliveryRoundId: 'r1-00aabbcc', roundState: 'delivered' }, reason: null }
    assert.deepEqual(verifyChildOwnershipIdentity('sb', child, good, { project: P, parentId: 'p1', active, activeExists: false, archivedExists: true }), { ok: true, conflicts: [] })
    assert.deepEqual(verifyChildOwnershipIdentity('sb', child, { exists: true, record: { ...good.record, publishedRevision: 4 }, reason: null }, { project: P, parentId: 'p1', active, activeExists: false, archivedExists: true }).conflicts, ['identity_conflict:publishedRevision'])
    assert.deepEqual(verifyChildOwnershipIdentity('sb', child, { exists: true, record: { ...good.record, deliveryRoundId: 'r2-00aabbcc' }, reason: null }, { project: P, parentId: 'p1', active, activeExists: false, archivedExists: true }).conflicts, ['identity_conflict:roundSeq'])
    assert.deepEqual(verifyChildOwnershipIdentity('sb', child, { exists: true, record: { ...good.record, roundState: 'pending', deliveryRoundId: null, roundSeq: 0 }, reason: null }, { project: P, parentId: 'p1', active, activeExists: true, archivedExists: true }).conflicts, ['identity_conflict:dir_duplicated'])
  }
  const tamperCases = [
    ['project', (o) => { o.project = 'project:other' }],
    ['parentId', (o) => { o.parentId = '2026-12-14-other-parent' }],
    ['childId', (o) => { o.childId = 'c-9' }],
    ['publishedRevision', (o) => { o.publishedRevision = 5 }],
    ['deliveryRoundId', (o) => { o.deliveryRoundId = 'r7-deadbeef' }],
  ]
  for (const [field, mutate] of tamperCases) {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
      writeParentQaReview(specBase, p)
      const ownPath = join(specBase, 'changes', 'archive', dir, 'master-ownership.json')
      const own = JSON.parse(readFileSync(ownPath, 'utf8'))
      mutate(own)
      writeFileSync(ownPath, JSON.stringify(own, null, 2) + '\n')
      const summary = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      const c = summary.children[0]
      assert.equal(c.identityOk, false, `${field}: identityOk 应为 false`)
      assert.equal(c.delivered, false, `${field}: delivered 应为 false`)
      assert.ok(c.identityConflicts.some((x) => x.startsWith('identity_conflict:')), `${field}: ${JSON.stringify(c.identityConflicts)}`)
      assert.ok(c.blockers.some((b) => b.startsWith('identity_conflict:')), `${field}: blockers 应列 identity_conflict`)
      const adm = checkAdmission(summary, 'parent-execute', {})
      assert.equal(adm.allowed, false, `${field}: parent-execute 应阻断`)
      assert.ok(adm.reasons.some((r) => r.startsWith('child_identity_conflict:')), `${field}: ${JSON.stringify(adm.reasons)}`)
      const acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc.ok, false, `${field}: 联验不得落盘`)
      assert.ok((acc.reasons || []).some((r) => r.startsWith('child_identity_conflict:') || r.startsWith('child_not_delivered:')), `${field}: ${JSON.stringify(acc.reasons)}`)
      assert.equal(existsSync(join(specBase, 'changes', p, 'joint-acceptance.json')), false, `${field}: 不得写 joint-acceptance.json`)
      const v = verifyJointBeforeArchive({ specBase, parentId: p })
      assert.equal(v.ok, false, `${field}: 归档前重验应拒绝`)
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd: specBase, specBase, changeName: p, srcDir: join(specBase, 'changes', p), destDir: join(specBase, 'changes', 'archive', p) }),
        (e) => e instanceof ArchiveGuardError
      )
      assert.equal(existsSync(join(specBase, 'changes', p)), true, `${field}: 父包不得被归档`)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // 活动目录与归档目录并存：不拼接证据，判 child_dir_duplicated
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
      // 残留活动目录（无归属、无产物）与归档并存
      mkdirSync(join(specBase, 'changes', dir), { recursive: true })
      const summary = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      const c = summary.children[0]
      assert.equal(c.identityOk, false); assert.equal(c.delivered, false)
      assert.ok(c.identityConflicts.includes('identity_conflict:dir_duplicated'), JSON.stringify(c.identityConflicts))
      const adm = checkAdmission(summary, 'parent-execute', {})
      assert.equal(adm.allowed, false)
      // 移走残留后恢复 delivered（增量修订兼容基线）
      rmSync(join(specBase, 'changes', dir), { recursive: true, force: true })
      const s2 = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      assert.equal(s2.children[0].identityOk, true); assert.equal(s2.children[0].delivered, true)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // orphan：指向本父包却不在 active 清单的归属 → relationConflicts + 父级动作阻断
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
      const stranger = join(specBase, 'changes', 'archive', '2026-12-15-stranger')
      mkdirSync(stranger, { recursive: true })
      writeFileSync(join(stranger, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: P, parentId: p, childId: 'c-ghost', publishedRevision: 1, roundSeq: 1, deliveryRoundId: 'r1-00112233', roundState: 'delivered' }, null, 2) + '\n')
      const summary = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      assert.ok((summary.relationConflicts || []).some((x) => x.startsWith('orphan_child_ownership:')), JSON.stringify(summary.relationConflicts))
      const adm = checkAdmission(summary, 'parent-execute', {})
      assert.equal(adm.allowed, false)
      assert.ok(adm.reasons.some((r) => r.startsWith('orphan_child_ownership:')), JSON.stringify(adm.reasons))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // 合法增量修订：子包 publishedRevision=1 早于 active r2 → 保持 identityOk/delivered
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dirA = '2026-12-15-child-a', dirB = '2026-12-15-child-b'
      const { m: m1, a: a1 } = await setupActiveParent(specBase, [dirA], p)
      makeDeliveredLightweightChild(specBase, p, dirA, 'c-1')
      const m2 = manifestWithChildren(P, p, 2, [dirA, dirB])
      const a2 = payloadFor(P, p, 2, m2, specBase)
      const sub2 = await submitApprovedPending({ ...a2, expectedRevision: 1 })
      assert.equal(sub2.ok, true, JSON.stringify(sub2))
      const ap2 = await applyApproved(m2, a2.approval, 1, { specBase })
      assert.equal(ap2.ok, true, JSON.stringify(ap2.conflicts || ap2))
      const summary = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      const ca = summary.children.find((c) => c.dir === dirA)
      assert.equal(ca.identityOk, true, JSON.stringify(ca.identityConflicts))
      assert.equal(ca.delivered, true)
      assert.equal(ca.publishedRevision, 1)
      assert.equal(summary.active.revision, 2)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

// ============ Wave 6 独立对抗审查返修回归（task-13）============

test('C-E11 对抗审查返修：混合角色目录阻断（P0-A）/ 关系缓存投毒封堵（P0-B）/ 手造 joint 严格校验（P1-A）/ 父包先归档子包仍可归档（P1-B）/ 子包归档入口轮次前置（P2-1）/ 归属字段类型与前导零（P2-2）/ 报告 children 重复（P2-4）', async () => {
  const gates = await import('../src/run/gates.js')
  const { identifyManagedRelation, readMaster: readMasterM } = await import('../src/master-manifest.js')
  const { assertProgressAdmission } = await import('../src/progress/step-store.js')
  const { validateMasterSync } = await import('../src/stage-contract.js')
  const { verifyChildOwnershipIdentity, validateJointRecord } = await import('../src/master-status.js')
  function stubPm() { return { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } } }
  // (a) P0-A 混合角色：父包目录植入 master-ownership.json（自身为父、delivered）→ 各入口一律 mixed_role 阻断，归档不得走子包分支
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
      const master = readMaster({ specBase, parentId: p })
      writeFileSync(join(specBase, 'changes', p, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: P, parentId: p, childId: p, publishedRevision: 1, roundSeq: 1, deliveryRoundId: 'r1-00112233', roundState: 'delivered' }, null, 2) + '\n')
      const rel = identifyManagedRelation({ specBase, parentId: p })
      assert.equal(rel.code, 'mixed_role'); assert.equal(rel.kind, 'parent'); assert.equal(rel.mixed, true)
      const adm = await gates.runMasterAdmission({ cwd: specBase, changeName: p, specBase, action: 'archive', phase: 'archive' })
      assert.equal(adm.managed, true); assert.equal(adm.allowed, false); assert.ok(adm.reasons.includes('master_defect:mixed_role'), JSON.stringify(adm.reasons))
      const pa = assertProgressAdmission({ cwd: specBase, specBase, changeName: p, stageName: 'plan' })
      assert.equal(pa.allowed, false); assert.ok(pa.reasons.includes('master_defect:mixed_role'))
      const v = validateMasterSync(specBase, p, { specRoot: specBase })
      assert.equal(v.ok, false); assert.ok(v.errors.some((e) => e.includes('mixed_role')), JSON.stringify(v.errors))
      const pm = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: p, srcDir: join(specBase, 'changes', p), destDir: join(specBase, 'changes', 'archive', p) }),
        (e) => e instanceof ArchiveGuardError && e.code === 'mixed_role'
      )
      assert.equal(existsSync(join(specBase, 'changes', p)), true); assert.deepEqual(pm.unregistered, [])
      assert.equal(master.active.revision, 1)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (b) P0-B 缓存投毒：归属暂移走期间重扫回写空索引 → 放回后必须因目录 mtime 变化重扫（不得凭旧缓存判无关系）
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      const { scanChildOwnership, findChildOwnershipForParent } = await import('../src/master-relations.js')
      const ownP = join(specBase, 'changes', dir, 'master-ownership.json')
      const ownText = readFileSync(ownP, 'utf8')
      const bak = join(specBase, 'own.bak')
      renameSync(ownP, bak)
      const s1 = scanChildOwnership(specBase, { fresh: true })
      assert.equal(s1.children.length, 0, '归属暂离期间扫描为空（投毒窗口）')
      renameSync(bak, ownP)
      // 目录 mtime 变化 → 指纹失配 → 重扫（若仍命中旧缓存即为漏洞）
      const found = findChildOwnershipForParent(specBase, p)
      assert.equal(found.length, 1, '放回归属后必须重新发现关系')
      const rel = identifyManagedRelation({ specBase, parentId: p })
      assert.equal(rel.code, 'parent_active'); assert.equal(rel.relation.state, 'present')
      // 双灭失下仍以归档/活动子包归属判定，不受投毒缓存影响
      rmSync(join(specBase, 'changes', p, 'master.json'), { force: true })
      rmSync(join(specBase, 'changes', p, 'approvals'), { recursive: true, force: true })
      assert.equal(identifyManagedRelation({ specBase, parentId: p }).code, 'parent_relation_lost')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (c) P1-A 手造 joint：project 错/无 verdict/计数不齐/lane 不符 → 入口重验与终写重验一律拒绝
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      const { round } = makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
      writeParentQaReview(specBase, p)
      writeJointReport(specBase, p, { project: P })
      const acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc.ok, true, JSON.stringify(acc))
      const jPath = join(specBase, 'changes', p, 'joint-acceptance.json')
      const good = JSON.parse(readFileSync(jPath, 'utf8'))
      const master = readMaster({ specBase, parentId: p })
      const summary = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      // 伪造形态一：project 错 + 无 verdict/history
      const fake1 = { schemaVersion: 1, project: 'project:other', parentId: p, current: { ...good.current, verdict: undefined } }
      const r1 = validateJointRecord(fake1, summary, { parentId: p })
      assert.ok(r1.some((r) => r.startsWith('joint_acceptance_project_mismatch')), r1.join('、'))
      assert.ok(r1.includes('joint_acceptance_verdict_invalid') && r1.includes('joint_acceptance_history_invalid'), r1.join('、'))
      // 伪造形态二：lane 不符（轻量子包标 full）+ 计数不齐
      const fake2 = { schemaVersion: 1, project: master.project, parentId: p, history: [], current: { ...good.current, verdict: { ...good.current.verdict, deliveredChildren: 0 }, childDeliveries: good.current.childDeliveries.map((c) => ({ ...c, lane: 'full' })) } }
      const r2 = validateJointRecord(fake2, summary, { parentId: p })
      assert.ok(r2.some((r) => r.startsWith('joint_acceptance_lane_mismatch')) && r2.some((r) => r.startsWith('joint_acceptance_count_mismatch')), r2.join('、'))
      // 真实记录通过
      assert.deepEqual(validateJointRecord(good, summary, { parentId: p }), [])
      // 落盘手造件后：归档入口重验与终写守卫均拒绝
      writeFileSync(jPath, JSON.stringify(fake2, null, 2) + '\n')
      assert.equal(verifyJointBeforeArchive({ specBase, parentId: p }).ok, false)
      const pm = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: p, srcDir: join(specBase, 'changes', p), destDir: join(specBase, 'changes', 'archive', p) }),
        (e) => e instanceof ArchiveGuardError && e.reasons.some((x) => x.includes('joint_acceptance_lane_mismatch'))
      )
      assert.deepEqual(pm.unregistered, [])
      assert.equal(round.roundSeq, 1)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (d) P1-B 父包先于子包归档：子包侧读父包回退 changes/archive/<parent>/，子包归档入口不再误判 parent_relation_lost
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-b'
      await setupActiveParent(specBase, [dir], p)
      const cDir = join(specBase, 'changes', dir)
      writeFileSync(join(cDir, 'plan.md'), '# plan\n'); writeFileSync(join(cDir, 'design.md'), '# design\n'); writeFileSync(join(cDir, 'requirements.md'), '# req\n'); writeFileSync(join(cDir, 'tasks.md'), '- [x] task-01\n')
      const round = issueChildDeliveryRound({ childDir: cDir, specBase, project: P, parentId: p, childId: 'c-1' })
      writeParentQaReview(specBase, dir) // 完整子包 execute QA 评审（marker + review.json）
      mkdirSync(join(specBase, 'changes', 'archive'), { recursive: true })
      renameSync(join(specBase, 'changes', p), join(specBase, 'changes', 'archive', p))
      const s = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      assert.equal(s.defect.code, 'ok', JSON.stringify(s.defect))
      assert.equal(s.changeDir, join(specBase, 'changes', 'archive', p))
      assert.equal(readMasterM({ specBase, parentId: p, allowArchivedParent: true }).active.revision, 1)
      assert.equal(readMasterM({ specBase, parentId: p }), null, '默认不回退：父包视角仍以活动目录为准')
      const adm = await gates.runMasterAdmission({ cwd: specBase, changeName: dir, specBase, action: 'child-archive', phase: 'archive' })
      assert.equal(adm.managed, true); assert.equal(adm.allowed, true, JSON.stringify(adm.reasons))
      const pm = stubPm()
      const r = await verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: dir, srcDir: cDir, destDir: join(specBase, 'changes', 'archive', dir), archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId } })
      assert.equal(r.lane, 'child'); assert.equal(r.moved, true)
      const v = validateMasterSync(specBase, dir, { specRoot: specBase })
      assert.equal(v.ok, true, JSON.stringify(v.errors))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (e) P2-1 子包归档入口轮次前置：pending/invalidated 子包 child-archive 准入阻断
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      let s = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      let adm = checkAdmission(s, 'child-archive', { childId: 'c-1' })
      assert.equal(adm.allowed, false); assert.ok(adm.reasons.includes('child_round_not_delivered:2026-12-15-child-a'), JSON.stringify(adm.reasons))
      issueChildDeliveryRound({ childDir: join(specBase, 'changes', dir), specBase, project: P, parentId: p, childId: 'c-1' })
      invalidateChildDeliveryRound({ childDir: join(specBase, 'changes', dir), specBase, project: P, parentId: p, childId: 'c-1' })
      s = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      adm = checkAdmission(s, 'child-archive', { childId: 'c-1' })
      assert.equal(adm.allowed, false); assert.ok(adm.reasons.includes('child_round_not_delivered:2026-12-15-child-a'))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (f) P2-2 归属字段类型：publishedRevision 字符串/NaN/小数与前导零 roundId 均冲突；readOwnershipFrom 同口径拒绝非法 publishedRevision
  {
    const { readChildOwnership } = await import('../src/master-status.js')
    const child = { id: 'c-1', dir: '2026-12-15-child-x', required: true }
    const active = { revision: 3, children: [{ id: 'c-1', dir: '2026-12-15-child-x' }] }
    const base = { project: P, parentId: 'p1', childId: 'c-1', publishedRevision: 2, roundSeq: 1, deliveryRoundId: 'r1-00aabbcc', roundState: 'delivered' }
    const mk = (over) => ({ exists: true, record: { ...base, ...over }, reason: null })
    const ctx = { project: P, parentId: 'p1', active, activeExists: false, archivedExists: true }
    for (const bad of ['1', NaN, 1.5, 0, -1, 4, null]) {
      const r = verifyChildOwnershipIdentity('sb', child, mk({ publishedRevision: bad }), ctx)
      assert.equal(r.ok, false, `publishedRevision=${String(bad)} 应冲突`); assert.ok(r.conflicts.includes('identity_conflict:publishedRevision'), `${String(bad)}: ${r.conflicts}`)
    }
    const rz = verifyChildOwnershipIdentity('sb', child, mk({ deliveryRoundId: 'r01-00aabbcc' }), ctx)
    assert.equal(rz.ok, false); assert.ok(rz.conflicts.includes('identity_conflict:deliveryRoundId'))
    assert.equal(verifyChildOwnershipIdentity('sb', child, mk({}), ctx).ok, true)
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      await setupActiveParent(specBase, ['2026-12-15-child-a'], p)
      const ownP = join(specBase, 'changes', '2026-12-15-child-a', 'master-ownership.json')
      const own = JSON.parse(readFileSync(ownP, 'utf8'))
      writeFileSync(ownP, JSON.stringify({ ...own, publishedRevision: '1' }, null, 2) + '\n')
      assert.equal(readChildOwnership(join(specBase, 'changes', '2026-12-15-child-a')).reason, 'invalid_publishedRevision')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (g) P2-4 报告 children 重复 childId → mismatch
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      const { round } = makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
      writeParentQaReview(specBase, p)
      const master = readMaster({ specBase, parentId: p })
      writeFileSync(join(specBase, 'changes', p, 'r.md'), jointReportMd(p, master.active.revision, master.active.digest, [{ childId: 'c-1', deliveryRoundId: round.deliveryRoundId }, { childId: 'c-1', deliveryRoundId: round.deliveryRoundId }]))
      const acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc.ok, false); assert.equal(acc.reasons[0], 'joint_acceptance_report_mismatch', JSON.stringify(acc.reasons))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('C-E12 QA 审查 gap 回归：预植留档 QA 副本被 runtime 评审原字节覆盖（P2-4）；approvals 不可读终写守卫独立阻断（4b）；memo 跨 specBase 不串用', async () => {
  function stubPm() { return { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } } }
  const { identifyManagedRelation } = await import('../src/master-manifest.js')
  // (a) 预植 execute-qa-review.json（伪造 pass）→ 归档守卫以 runtime 评审原字节覆盖；无 runtime 评审时移除预植副本
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-full'
      await setupActiveParent(specBase, [dir], p)
      const cDir = join(specBase, 'changes', dir)
      for (const f of ['plan.md', 'design.md', 'requirements.md', 'tasks.md']) writeFileSync(join(cDir, f), `# ${f}\n`)
      const round = issueChildDeliveryRound({ childDir: cDir, specBase, project: P, parentId: p, childId: 'c-1' })
      writeParentQaReview(specBase, dir)
      const runtimeReview = readFileSync(join(specBase, '.runtime', 'stage-reviews', 'execute-review-2026-12-15-010101', 'review.json'), 'utf8')
      writeFileSync(join(cDir, 'execute-qa-review.json'), JSON.stringify({ schemaVersion: 1, specVerdict: 'pass', qualityVerdict: 'pass', forged: true }) + '\n')
      const r = await verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd: specBase, specBase, changeName: dir, srcDir: cDir, destDir: join(specBase, 'changes', 'archive', dir), archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId } })
      assert.equal(r.moved, true)
      assert.equal(readFileSync(join(specBase, 'changes', 'archive', dir, 'execute-qa-review.json'), 'utf8'), runtimeReview, '留档副本须为 runtime 评审原字节（预植件被覆盖）')
      assert.equal(round.roundSeq, 1)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (b) approvals/ 不可读（目录占位文件形态）而 master 在场 → 终写守卫独立阻断（不只靠入口门）
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
      writeParentQaReview(specBase, p)
      writeJointReport(specBase, p, { project: P })
      assert.equal((await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })).ok, true)
      const apprDir = join(specBase, 'changes', p, 'approvals')
      const r1 = readFileSync(join(apprDir, 'r1.json'), 'utf8')
      rmSync(apprDir, { recursive: true, force: true })
      writeFileSync(apprDir, 'not a directory') // approvals 路径被普通文件占位 → existsSync=true 但 readdir 失败 → unreadable
      const rel = identifyManagedRelation({ specBase, parentId: p })
      assert.equal(rel.approvals.state, 'unreadable', JSON.stringify(rel.approvals))
      const pm = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: p, srcDir: join(specBase, 'changes', p), destDir: join(specBase, 'changes', 'archive', p) }),
        (e) => e instanceof ArchiveGuardError && (e.code === 'approvals_unreadable' || e.reasons.some((x) => x.includes('approvals_unreadable') || x.includes('approval')))
      )
      assert.deepEqual(pm.unregistered, [])
      // 恢复后放行
      rmSync(apprDir, { force: true }); mkdirSync(apprDir); writeFileSync(join(apprDir, 'r1.json'), r1)
      const pm2 = stubPm()
      const r = await verifyAndExecuteProtectedArchive({ pm: pm2, cwd: specBase, specBase, changeName: p, srcDir: join(specBase, 'changes', p), destDir: join(specBase, 'changes', 'archive', p) })
      assert.equal(r.moved, true)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (c) 进程内 memo 含 specBase：两套 specBase 同名目录结构不串用缓存
  {
    const a = tmpSpec(), b = tmpSpec()
    try {
      const p = nextParent()
      await setupActiveParent(a, ['2026-12-15-child-a'], p)
      // b 与 a 目录名集合相同（changes/<p>/ 与 changes/<child>/），但 b 无归属文件
      mkdirSync(join(b, 'changes', p), { recursive: true }); mkdirSync(join(b, 'changes', '2026-12-15-child-a'), { recursive: true })
      assert.equal(identifyManagedRelation({ specBase: a, parentId: p }).relation.state, 'present')
      assert.equal(identifyManagedRelation({ specBase: b, parentId: p }).code, 'not_managed', 'b 无归属：不得复用 a 的缓存')
    } finally { rmSync(a, { recursive: true, force: true }); rmSync(b, { recursive: true, force: true }) }
  }
})

test('C-E13 终轮审查返修：洗白变体（删清单/回执后植入归属）仍 mixed_role 阻断（P1-1）/ 终写守卫子包分支父包侧独立核验 / orphan 子包归档入口零副作用阻断（P2-1）', async () => {
  const gates = await import('../src/run/gates.js')
  const { identifyManagedRelation } = await import('../src/master-manifest.js')
  function stubPm() { return { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } } }
  const plantOwn = (dir, over) => writeFileSync(join(dir, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: P, parentId: '2026-12-14-nonexistent-parent', childId: 'c-ghost', publishedRevision: 1, roundSeq: 1, deliveryRoundId: 'r1-00112233', roundState: 'delivered', ...over }, null, 2) + '\n')
  // (a) 洗白变体一：父包删 master.json+approvals（双灭失）后植入归属（指向不存在父包）→ 仍 mixed_role（relation 在场兜底），全入口阻断
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
      const pDir = join(specBase, 'changes', p)
      rmSync(join(pDir, 'master.json'), { force: true }); rmSync(join(pDir, 'approvals'), { recursive: true, force: true })
      plantOwn(pDir)
      const rel = identifyManagedRelation({ specBase, parentId: p })
      assert.equal(rel.code, 'mixed_role', JSON.stringify({ code: rel.code, relation: rel.relation.state }))
      const adm = await gates.runMasterAdmission({ cwd: specBase, changeName: p, specBase, action: 'archive', phase: 'archive' })
      assert.equal(adm.allowed, false); assert.ok(adm.reasons.includes('master_defect:mixed_role'), JSON.stringify(adm.reasons))
      const pm = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: p, srcDir: pDir, destDir: join(specBase, 'changes', 'archive', p) }),
        (e) => e instanceof ArchiveGuardError && e.code === 'mixed_role'
      )
      assert.equal(existsSync(pDir), true); assert.deepEqual(pm.unregistered, [])
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (b) 洗白变体二：植入归属 + 手造伪父包（master.json + 回执，parentId 改名）→ 本目录仍有子包归属指向 → mixed_role；终写守卫子包分支父包侧核验不可被伪父骗过
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
      const pDir = join(specBase, 'changes', p)
      rmSync(join(pDir, 'master.json'), { force: true }); rmSync(join(pDir, 'approvals'), { recursive: true, force: true })
      plantOwn(pDir, { parentId: '2026-12-14-fake-parent', childId: 'c-fake' })
      // 伪父包：复制真实父包形态（改名）——不重算 digest 的手造件
      const m = manifestWithChildren(P, '2026-12-14-fake-parent', 1, [p])
      const digest = computeManifestDigest(m)
      mkdirSync(join(specBase, 'changes', '2026-12-14-fake-parent', 'approvals'), { recursive: true })
      writeFileSync(join(specBase, 'changes', '2026-12-14-fake-parent', 'master.json'), JSON.stringify({ schemaVersion: 1, project: P, parentId: '2026-12-14-fake-parent', maxSeenRevision: 1, active: { ...m, digest, approvalRef: 'approvals/r1.json', publishedAt: new Date().toISOString() }, pending: null, intent: null, history: [] }, null, 2))
      writeFileSync(join(specBase, 'changes', '2026-12-14-fake-parent', 'approvals', 'r1.json'), JSON.stringify({ project: P, parentId: '2026-12-14-fake-parent', questionId: 'q', revision: 1, digest, answerRef: 'u' }))
      const rel = identifyManagedRelation({ specBase, parentId: p })
      assert.equal(rel.code, 'mixed_role', '本目录仍有子包归属指向：伪父包不能洗白为子包')
      const pm = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: p, srcDir: pDir, destDir: join(specBase, 'changes', 'archive', p) }),
        (e) => e instanceof ArchiveGuardError && e.code === 'mixed_role'
      )
      assert.deepEqual(pm.unregistered, [])
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (c) 终写守卫子包分支父包侧独立核验：归属指向不存在父包 / 父包 active 未收录（orphan）→ ownership_parent_unverified
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      // c-1：归属指向不存在父包（目录内植入），伪造成已交付
      const ghostDir = join(specBase, 'changes', '2026-12-15-ghost-child')
      mkdirSync(ghostDir, { recursive: true })
      plantOwn(ghostDir)
      const pm = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm, cwd: specBase, specBase, changeName: '2026-12-15-ghost-child', srcDir: ghostDir, destDir: join(specBase, 'changes', 'archive', '2026-12-15-ghost-child') }),
        (e) => e instanceof ArchiveGuardError && e.code === 'ownership_parent_unverified'
      )
      assert.deepEqual(pm.unregistered, [])
      // c-2：归属指向真实父包但不在 active（orphan）→ 终写守卫拒绝；归档入口零副作用阻断
      const orphanDir = join(specBase, 'changes', '2026-12-15-orphan-child')
      mkdirSync(orphanDir, { recursive: true })
      writeFileSync(join(orphanDir, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: P, parentId: p, childId: 'c-orphan', publishedRevision: 1, roundSeq: 1, deliveryRoundId: 'r1-00112233', roundState: 'delivered' }, null, 2) + '\n')
      const pm2 = stubPm()
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm: pm2, cwd: specBase, specBase, changeName: '2026-12-15-orphan-child', srcDir: orphanDir, destDir: join(specBase, 'changes', 'archive', '2026-12-15-orphan-child') }),
        (e) => e instanceof ArchiveGuardError && e.code === 'ownership_parent_unverified'
      )
      assert.deepEqual(pm2.unregistered, [])
      const adm = await gates.runMasterAdmission({ cwd: specBase, changeName: '2026-12-15-orphan-child', specBase, action: 'child-archive', phase: 'archive' })
      assert.equal(adm.managed, true); assert.equal(adm.allowed, false, JSON.stringify(adm.reasons))
      assert.ok(adm.reasons.some((r) => r.startsWith('orphan_child_ownership:') || r.startsWith('child_not_in_active:')), JSON.stringify(adm.reasons))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

// ============ Wave 7（2026-12-16 外部核查返修：D-013@v1 当前有效父 QA 登记 / D-014@v1 子包交付终态保护 / D-015@v1 flow 收编守卫）============

/** 父包 execute QA 评审 run 目录（review.json 可为字符串原文以构造损坏形态）。 */
function qaRun(specBase, changeName, runId, { specVerdict = 'pass', qualityVerdict = 'pass', reviewedFiles = null, reviewType = 'acceptance', raw = null } = {}) {
  const rDir = join(specBase, '.runtime', 'stage-reviews', `execute-${runId}`)
  mkdirSync(rDir, { recursive: true })
  const review = raw !== null ? raw : { schemaVersion: 1, reviewType, specVerdict, qualityVerdict, reviewedFiles: reviewedFiles || [`changes/${changeName}/design.md`], docHash: '0'.repeat(64), reviewerNotes: 'fixture' }
  writeFileSync(join(rDir, 'review.json'), typeof review === 'string' ? review : JSON.stringify(review, null, 2) + '\n')
  return { rDir, reviewPath: join(rDir, 'review.json') }
}
function setQaMarker(specBase, changeName, content) {
  const marker = runtimeStatePath(join(specBase, '.runtime'), `current-stage-review-run-id-execute-${changeName}`)
  mkdirSync(join(specBase, '.runtime', 'state'), { recursive: true })
  writeFileSync(marker, content + '\n')
  return marker
}
function readJoint(specBase, parentId) { return JSON.parse(readFileSync(join(specBase, 'changes', parentId, 'joint-acceptance.json'), 'utf8')) }

test('C-E14 当前有效父 QA 登记（D-013@v1）：marker 权威三件自洽——指向他人/目录丢失/非法 JSON/前缀错误/类型错误不回退扫描；marker 缺席扫描取最新归属本变更；全无 missing', async () => {
  const MS = await import('../src/master-status.js')
  assert.equal(typeof MS.resolveCurrentExecuteQa, 'function', 'resolveCurrentExecuteQa 未实现（D-013@v1）')
  const { resolveCurrentExecuteQa, findExecuteReview } = MS
  // (a) marker 在场且三件自洽 → ok / source=marker
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      qaRun(specBase, p, 'review-2026-12-16-010101')
      setQaMarker(specBase, p, 'review-2026-12-16-010101')
      const r = resolveCurrentExecuteQa(specBase, p)
      assert.equal(r.state, 'ok', JSON.stringify(r)); assert.equal(r.qa.source, 'marker'); assert.equal(r.qa.pass, true)
      assert.equal(r.qa.relPath, '.runtime/stage-reviews/execute-review-2026-12-16-010101/review.json')
      assert.equal(r.qa.reviewType, 'acceptance'); assert.deepEqual(r.reasons, [])
      // (b) marker 指向他人评审 → registration_invalid，且不回退扫描（目录里有本变更的合格评审也不认）
      qaRun(specBase, p, 'review-2026-12-16-010202')
      qaRun(specBase, 'other-change', 'review-2026-12-16-010303', { reviewedFiles: ['changes/other-change/design.md'] })
      setQaMarker(specBase, p, 'review-2026-12-16-010303')
      const r2 = resolveCurrentExecuteQa(specBase, p)
      assert.equal(r2.state, 'registration_invalid', JSON.stringify(r2)); assert.equal(r2.qa, null)
      assert.ok(r2.reasons.some((x) => x.startsWith('parent_qa_registration_invalid')), JSON.stringify(r2.reasons))
      assert.equal(findExecuteReview(specBase, p), null, 'findStageReview marker 命中路径须核归属：指向他人评审不认')
      // (c) marker 指向目录丢失 → registration_lost（不回退到在场的 010101/010202）
      setQaMarker(specBase, p, 'review-2026-12-16-010404')
      const r3 = resolveCurrentExecuteQa(specBase, p)
      assert.equal(r3.state, 'registration_lost', JSON.stringify(r3)); assert.equal(r3.qa, null)
      // (d) review.json 非法 JSON → corrupted
      qaRun(specBase, p, 'review-2026-12-16-010505', { raw: '{bad-json' })
      setQaMarker(specBase, p, 'review-2026-12-16-010505')
      const r4 = resolveCurrentExecuteQa(specBase, p)
      assert.equal(r4.state, 'corrupted', JSON.stringify(r4))
      // (e) marker 内容非 review- 前缀 → registration_invalid（不回退扫描）
      setQaMarker(specBase, p, 'exec-abc123')
      const r5 = resolveCurrentExecuteQa(specBase, p)
      assert.equal(r5.state, 'registration_invalid', JSON.stringify(r5))
      // (f) reviewType 非 acceptance → registration_invalid
      qaRun(specBase, p, 'review-2026-12-16-010606', { reviewType: 'design' })
      setQaMarker(specBase, p, 'review-2026-12-16-010606')
      const r6 = resolveCurrentExecuteQa(specBase, p)
      assert.equal(r6.state, 'registration_invalid', JSON.stringify(r6))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // (g) marker 缺席 → 目录扫描取最新归属本变更的评审（与 Stage Review Gate 读侧同源）；他变更的更新目录不认
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      qaRun(specBase, p, 'review-2026-12-16-010101')
      qaRun(specBase, p, 'review-2026-12-16-010202', { specVerdict: 'fail' })
      qaRun(specBase, 'other-change', 'review-2026-12-16-019999', { reviewedFiles: ['changes/other-change/design.md'] })
      const r = resolveCurrentExecuteQa(specBase, p)
      assert.equal(r.state, 'ok', JSON.stringify(r)); assert.equal(r.qa.source, 'scan'); assert.equal(r.qa.pass, false)
      assert.ok(r.qa.relPath.includes('010202'))
      // (h) 全无 → missing
      const r2 = resolveCurrentExecuteQa(specBase, 'no-such-change')
      assert.equal(r2.state, 'missing'); assert.equal(r2.qa, null)
      assert.ok(r2.reasons.includes('parent_qa_review_missing'), JSON.stringify(r2.reasons))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('C-E15 verifyParentQaCurrent 四入口同源（D-013@v1）：联验后新登记 fail → 预检/锁内终写/checkAdmission/采集同判 parent_qa_not_pass；新登记 pass → superseded 须重验；同路径改内容 → evidence_replaced；登记丢失/指向错误各自给码', async () => {
  const MS = await import('../src/master-status.js')
  const CH = await import('../src/run/complete-handlers.js')
  const { resolveCurrentExecuteQa, verifyParentQaCurrent, collectAndAcceptJoint, acceptJoint, verifyJointBeforeArchive, checkAdmission, inspectMaster } = MS
  assert.equal(typeof verifyParentQaCurrent, 'function', 'verifyParentQaCurrent 未实现（D-013@v1）')
  function stubPm() { return { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } } }
  const specBase = tmpSpec()
  try {
    const p = nextParent()
    const dir = '2026-12-15-child-light'
    await setupActiveParent(specBase, [dir], p)
    makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
    writeParentQaReview(specBase, p) // run 目录 execute-review-2026-12-15-010101 + marker
    writeJointReport(specBase, p, { project: P })
    const acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
    assert.equal(acc.ok, true, JSON.stringify(acc))
    const jointPath = join(specBase, 'changes', p, 'joint-acceptance.json')
    const joint0 = readFileSync(jointPath, 'utf8')
    const j0 = JSON.parse(joint0)
    assert.equal(verifyJointBeforeArchive({ specBase, parentId: p }).ok, true)
    // ① 联验后追加新登记 QA fail（新 run 目录）：旧 QA 文件仍在场且 SHA 不变——修复前据此放行归档
    qaRun(specBase, p, 'review-2026-12-16-090901', { specVerdict: 'fail' })
    setQaMarker(specBase, p, 'review-2026-12-16-090901')
    assert.equal(resolveCurrentExecuteQa(specBase, p).qa.pass, false)
    assert.equal(sha256(join(specBase, '.runtime', 'stage-reviews', 'execute-review-2026-12-15-010101', 'review.json')), j0.current.parentQaSha256)
    const v1 = verifyJointBeforeArchive({ specBase, parentId: p })
    assert.equal(v1.ok, false, '修复前：最新 QA fail 仍 ok=true')
    assert.ok(v1.reasons.some((r) => r.startsWith('parent_qa_not_pass')), JSON.stringify(v1.reasons))
    assert.ok(v1.reasons.some((r) => r.startsWith('parent_qa_superseded')), JSON.stringify(v1.reasons))
    // 终写锁内重验（自愈#1/#2 恢复补注销同经此守卫）同判：不移动、不注销
    const pm1 = stubPm()
    await assert.rejects(
      () => CH.verifyAndExecuteProtectedArchive({ pm: pm1, cwd: specBase, specBase, changeName: p, srcDir: join(specBase, 'changes', p), destDir: join(specBase, 'changes', 'archive', p) }),
      (e) => e instanceof CH.ArchiveGuardError && e.reasons.some((r) => r.includes('parent_qa_not_pass'))
    )
    assert.deepEqual(pm1.unregistered, []); assert.equal(existsSync(join(specBase, 'changes', p)), true)
    // summary 级同判：checkAdmission('archive') 列 parent_qa_*
    const s1 = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
    assert.ok(Array.isArray(s1.jointQaReasons) && s1.jointQaReasons.some((r) => r.startsWith('parent_qa_not_pass')), JSON.stringify(s1.jointQaReasons))
    const adm1 = checkAdmission(s1, 'archive', {})
    assert.equal(adm1.allowed, false); assert.ok(adm1.reasons.some((r) => r.startsWith('parent_qa_not_pass')), JSON.stringify(adm1.reasons))
    // 采集入口：当前 QA fail → 阻断
    const accFail = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
    assert.equal(accFail.ok, false); assert.ok(accFail.reasons.some((r) => r.startsWith('parent_qa_not_pass')), JSON.stringify(accFail.reasons))
    // acceptJoint 传旧 ref（锁外锁内漂移/手造引用）→ 锁内拒
    const accOld = await acceptJoint(p, 1, j0.current.digest, { project: P, parentQaRef: j0.current.parentQaRef, parentQaSha256: j0.current.parentQaSha256, acceptanceReportRefs: j0.current.acceptanceReportRefs, childDeliveries: j0.current.childDeliveries }, { specBase, cwd: specBase, project: P })
    assert.equal(accOld.ok, false); assert.ok(accOld.reasons.some((r) => r.startsWith('parent_qa_')), JSON.stringify(accOld.reasons))
    // ② 再追加新登记 QA pass → 旧结论仍失效（superseded，非 not_pass）；重验重新采集后放行，history 保留旧结论
    qaRun(specBase, p, 'review-2026-12-16-090902')
    setQaMarker(specBase, p, 'review-2026-12-16-090902')
    const v2 = verifyJointBeforeArchive({ specBase, parentId: p })
    assert.equal(v2.ok, false); assert.ok(v2.reasons.some((r) => r.startsWith('parent_qa_superseded')), JSON.stringify(v2.reasons))
    assert.ok(!v2.reasons.some((r) => r.startsWith('parent_qa_not_pass')), JSON.stringify(v2.reasons))
    const accNew = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
    assert.equal(accNew.ok, true, JSON.stringify(accNew))
    const j2 = readJoint(specBase, p)
    assert.equal(j2.history.length, 1); assert.equal(j2.history[0].parentQaRef, j0.current.parentQaRef)
    assert.notEqual(j2.current.parentQaRef, j0.current.parentQaRef)
    assert.equal(verifyJointBeforeArchive({ specBase, parentId: p }).ok, true, '重验后放行')
    // ③ 同路径内容被替换（SHA 变）→ parent_qa_evidence_replaced
    const qaPath = join(specBase, '.runtime', 'stage-reviews', 'execute-review-2026-12-16-090902', 'review.json')
    const qaText = readFileSync(qaPath, 'utf8')
    writeFileSync(qaPath, qaText.replace('"reviewerNotes": "fixture"', '"reviewerNotes": "tampered"'))
    const v3 = verifyJointBeforeArchive({ specBase, parentId: p })
    assert.equal(v3.ok, false); assert.ok(v3.reasons.some((r) => r.startsWith('parent_qa_evidence_replaced')), JSON.stringify(v3.reasons))
    // ④ 登记整体丢失（marker + run 目录）→ parent_qa_review_missing
    writeFileSync(qaPath, qaText)
    rmSync(join(specBase, '.runtime', 'stage-reviews'), { recursive: true, force: true })
    rmSync(runtimeStatePath(join(specBase, '.runtime'), `current-stage-review-run-id-execute-${p}`), { force: true })
    const v4 = verifyJointBeforeArchive({ specBase, parentId: p })
    assert.equal(v4.ok, false); assert.ok(v4.reasons.includes('parent_qa_review_missing'), JSON.stringify(v4.reasons))
    // ⑤ marker 指向他人评审 → parent_qa_registration_invalid（不回退）
    qaRun(specBase, 'other-change', 'review-2026-12-16-091001', { reviewedFiles: ['changes/other-change/design.md'] })
    setQaMarker(specBase, p, 'review-2026-12-16-091001')
    const v5 = verifyJointBeforeArchive({ specBase, parentId: p })
    assert.equal(v5.ok, false); assert.ok(v5.reasons.some((r) => r.startsWith('parent_qa_registration_invalid')), JSON.stringify(v5.reasons))
    assert.deepEqual(verifyParentQaCurrent(specBase, 'no-such-parent', null), ['parent_qa_review_missing'])
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-E16 子包证据集合派生匹配（D-013@v1）：joint evidenceRefs 替换为自造自洽文件/缺项 → 预检、锁内终写、acceptJoint 同判 unexpected/incomplete；合法归档后留档副本与归档重映射不误伤', async () => {
  const MS = await import('../src/master-status.js')
  const CH = await import('../src/run/complete-handlers.js')
  const { makeRepo, initChange, seedStage, cleanup } = await import('./_complete-step-harness.mjs')
  const { collectAndAcceptJoint, acceptJoint, verifyJointBeforeArchive } = MS
  assert.equal(typeof MS.childEvidenceCoverage, 'function', 'childEvidenceCoverage 未实现（D-013@v1）')
  function stubPm() { return { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } } }
  try {
    // ① 轻量子包：替换/缺项
    {
      const specBase = tmpSpec()
      try {
        const p = nextParent(); const dir = '2026-12-15-child-light'
        await setupActiveParent(specBase, [dir], p)
        makeDeliveredLightweightChild(specBase, p, dir, 'c-1')
        const archivedDir = join(specBase, 'changes', 'archive', dir)
        writeFileSync(join(archivedDir, 'requirements.md'), '# 需求\n'); writeFileSync(join(archivedDir, 'design.md'), '# 设计\n')
        writeParentQaReview(specBase, p)
        writeJointReport(specBase, p, { project: P })
        const acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
        assert.equal(acc.ok, true, JSON.stringify(acc))
        const jointPath = join(specBase, 'changes', p, 'joint-acceptance.json')
        const j0 = readJoint(specBase, p)
        const cd0 = j0.current.childDeliveries[0]
        assert.ok(cd0.evidenceRefs.length >= 5, JSON.stringify(cd0.evidenceRefs))
        assert.equal(verifyJointBeforeArchive({ specBase, parentId: p }).ok, true)
        // 替换：close-receipt 引用换成 README.md（真实存在、SHA 自洽）→ unexpected + incomplete
        const readme = join(specBase, 'README.md'); writeFileSync(readme, '# 自造证据\n')
        const j1 = structuredClone(j0)
        const idx = j1.current.childDeliveries[0].evidenceRefs.findIndex((e) => e.path.endsWith('close-receipt.md'))
        j1.current.childDeliveries[0].evidenceRefs[idx] = { path: 'README.md', sha256: sha256(readme) }
        writeFileSync(jointPath, JSON.stringify(j1, null, 2) + '\n')
        const v1 = verifyJointBeforeArchive({ specBase, parentId: p })
        assert.equal(v1.ok, false, '修复前：自造自洽 evidenceRefs 通过预检')
        assert.ok(v1.reasons.some((r) => r.startsWith('child_evidence_unexpected:')), JSON.stringify(v1.reasons))
        assert.ok(v1.reasons.some((r) => r.startsWith('child_evidence_incomplete:')), JSON.stringify(v1.reasons))
        const pm1 = stubPm()
        await assert.rejects(
          () => CH.verifyAndExecuteProtectedArchive({ pm: pm1, cwd: specBase, specBase, changeName: p, srcDir: join(specBase, 'changes', p), destDir: join(specBase, 'changes', 'archive', p) }),
          (e) => e instanceof CH.ArchiveGuardError && e.reasons.some((r) => r.includes('child_evidence_unexpected'))
        )
        assert.deepEqual(pm1.unregistered, [])
        // 缺项：删掉 change-patch 引用 → incomplete
        const j2 = structuredClone(j0)
        j2.current.childDeliveries[0].evidenceRefs = j2.current.childDeliveries[0].evidenceRefs.filter((e) => !e.path.endsWith('change-patch.json'))
        writeFileSync(jointPath, JSON.stringify(j2, null, 2) + '\n')
        const v2 = verifyJointBeforeArchive({ specBase, parentId: p })
        assert.equal(v2.ok, false); assert.ok(v2.reasons.some((r) => r.startsWith('child_evidence_incomplete:')), JSON.stringify(v2.reasons))
        // acceptJoint 直接传入替换后的 childDeliveries → 锁内拒
        const accBad = await acceptJoint(p, 1, j0.current.digest, { project: P, parentQaRef: j0.current.parentQaRef, parentQaSha256: j0.current.parentQaSha256, acceptanceReportRefs: j0.current.acceptanceReportRefs, childDeliveries: j1.current.childDeliveries }, { specBase, cwd: specBase, project: P })
        assert.equal(accBad.ok, false); assert.ok(accBad.reasons.some((r) => r.startsWith('child_evidence_unexpected:')), JSON.stringify(accBad.reasons))
        // 恢复原记录 → 放行
        writeFileSync(jointPath, JSON.stringify(j0, null, 2) + '\n')
        assert.equal(verifyJointBeforeArchive({ specBase, parentId: p }).ok, true)
      } finally { rmSync(specBase, { recursive: true, force: true }) }
    }
    // ② 完整子包先于父归档：joint 引用为归档前路径（changes/<child>/… + .runtime/stage-reviews/…），子包归档 + runtime 回收后须按留档副本/归档重映射匹配（不误伤）
    {
      const { cwd, specBase } = makeRepo('master-ev16-')
      const p = nextParent(); const dir = '2026-12-15-child-full'
      await setupActiveParent(specBase, [dir], p)
      const pm = await initChange(cwd, specBase, dir)
      const cDir = join(specBase, 'changes', dir)
      for (const f of ['plan.md', 'design.md', 'requirements.md', 'tasks.md']) writeFileSync(join(cDir, f), `# ${f}\n`)
      await seedStage(pm, cwd, dir, 'brainstorm', [{ name: 's1', status: 'completed' }], 'completed')
      await seedStage(pm, cwd, dir, 'plan', [{ name: 's1', status: 'completed' }], 'completed')
      await seedStage(pm, cwd, dir, 'execute', [{ name: 's1', status: 'completed' }], 'completed')
      writeParentQaReview(specBase, dir, 'review-2026-12-15-010102')
      const round = issueChildDeliveryRound({ childDir: cDir, specBase, project: P, parentId: p, childId: 'c-1' })
      writeParentQaReview(specBase, p)
      writeJointReport(specBase, p, { cwd, project: P })
      const acc = await collectAndAcceptJoint({ specBase, cwd, parentId: p, project: P })
      assert.equal(acc.ok, true, JSON.stringify(acc))
      // 子包真实归档（终写守卫子包分支：写留档副本并移动）；随后模拟 runtime 取证回收
      const r = await CH.verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd, specBase, changeName: dir, srcDir: cDir, destDir: join(specBase, 'changes', 'archive', dir), archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId } })
      assert.equal(r.moved, true)
      rmSync(join(specBase, '.runtime', 'stage-reviews', 'execute-review-2026-12-15-010102'), { recursive: true, force: true })
      const v = verifyJointBeforeArchive({ specBase, parentId: p, cwd })
      assert.equal(v.ok, true, `合法归档后留档副本/归档重映射须匹配派生集合：${JSON.stringify(v.reasons)}`)
    }
  } finally { cleanup() }
})

test('C-E17 子包交付终态冻结（D-014@v1）：父归档且收录 → reopen（含级联）/失效/重签发/complete-stage --force 阻断零写入、archive 放行；未收录/父活动不冻结；归档父包 joint 损坏 fail-closed', async () => {
  const MS = await import('../src/master-status.js')
  const CH = await import('../src/run/complete-handlers.js')
  const { makeRepo, initChange, seedStage, cleanup } = await import('./_complete-step-harness.mjs')
  const { assertProgressAdmission } = await import('../src/progress/step-store.js')
  const { invalidateReopenedRound } = await import('../src/progress/stage-machine.js')
  const { childDeliveryTerminalGuard, collectAndAcceptJoint, issueChildDeliveryRound, invalidateChildDeliveryRound } = MS
  assert.equal(typeof childDeliveryTerminalGuard, 'function', 'childDeliveryTerminalGuard 未实现（D-014@v1）')
  function stubPm() { return { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } } }
  try {
    const { cwd, specBase } = makeRepo('master-ev17-')
    const p = nextParent(); const dir = '2026-12-15-child-full'
    await setupActiveParent(specBase, [dir], p)
    const pm = await initChange(cwd, specBase, dir)
    const cDir = join(specBase, 'changes', dir)
    for (const f of ['plan.md', 'design.md', 'requirements.md', 'tasks.md']) writeFileSync(join(cDir, f), `# ${f}\n`)
    await seedStage(pm, cwd, dir, 'brainstorm', [{ name: 's1', status: 'completed' }], 'completed')
    await seedStage(pm, cwd, dir, 'plan', [{ name: 's1', status: 'completed' }], 'completed')
    await seedStage(pm, cwd, dir, 'execute', [{ name: 's1', status: 'completed' }], 'completed')
    writeParentQaReview(specBase, dir, 'review-2026-12-15-010102')
    const round = issueChildDeliveryRound({ childDir: cDir, specBase, project: P, parentId: p, childId: 'c-1' })
    writeParentQaReview(specBase, p)
    writeJointReport(specBase, p, { cwd, project: P })
    assert.equal((await collectAndAcceptJoint({ specBase, cwd, parentId: p, project: P })).ok, true)
    // 父包活动：不冻结（既有重开语义不变——失效写允许）
    assert.equal(childDeliveryTerminalGuard(specBase, dir).frozen, false)
    assert.equal(childDeliveryTerminalGuard(specBase, dir).parentArchived, false)
    // 父包真实归档（终写守卫父包分支）
    const r = await CH.verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd, specBase, changeName: p, srcDir: join(specBase, 'changes', p), destDir: join(specBase, 'changes', 'archive', p) })
    assert.equal(r.moved, true)
    // 父归档且收录 → 冻结
    const g = childDeliveryTerminalGuard(specBase, dir)
    assert.equal(g.frozen, true, JSON.stringify(g)); assert.equal(g.code, 'child_delivery_frozen_parent_archived'); assert.equal(g.jointRoundId, round.deliveryRoundId)
    assert.ok(/另立/.test(g.message), g.message)
    const ownBefore = readFileSync(join(cDir, 'master-ownership.json'), 'utf8')
    const progBefore = JSON.stringify(await pm.read(cwd, dir))
    // reopen execute / reopen plan（级联 execute）→ 抛且零写入
    assert.throws(() => invalidateReopenedRound({ cwd, specBase, changeName: dir, reopenStageName: 'execute', executeCompletedBefore: true, downstreamStages: [] }), (e) => e.code === 'child_delivery_frozen_parent_archived')
    assert.throws(() => invalidateReopenedRound({ cwd, specBase, changeName: dir, reopenStageName: 'plan', executeCompletedBefore: true, downstreamStages: ['execute'] }), (e) => e.code === 'child_delivery_frozen_parent_archived')
    // reopen archive（不触及 execute）→ 不受冻结影响
    assert.equal(invalidateReopenedRound({ cwd, specBase, changeName: dir, reopenStageName: 'archive', executeCompletedBefore: true, downstreamStages: [] }).changed, false)
    assert.throws(() => invalidateChildDeliveryRound({ childDir: cDir, specBase, project: P, parentId: p, childId: 'c-1' }), (e) => e.code === 'child_delivery_frozen_parent_archived')
    // 已 delivered 的滞留重试复用不变（不签新轮次）
    const reuse = issueChildDeliveryRound({ childDir: cDir, specBase, project: P, parentId: p, childId: 'c-1' })
    assert.equal(reuse.reused, true); assert.equal(reuse.deliveryRoundId, round.deliveryRoundId)
    // 轮次被改写为 invalidated 后再签发（绕过 reopen 的旁路）→ 拒
    const ownTampered = JSON.parse(ownBefore); ownTampered.roundState = 'invalidated'
    writeFileSync(join(cDir, 'master-ownership.json'), JSON.stringify(ownTampered, null, 2) + '\n')
    assert.throws(() => issueChildDeliveryRound({ childDir: cDir, specBase, project: P, parentId: p, childId: 'c-1' }), (e) => e.code === 'child_delivery_frozen_parent_archived')
    writeFileSync(join(cDir, 'master-ownership.json'), ownBefore)
    // progress 旁路：brainstorm/plan/execute 的 update-step / complete-stage（含 --force 语义）拒；archive 放行
    for (const st of ['brainstorm', 'plan', 'execute']) {
      const a1 = assertProgressAdmission({ cwd, specBase, changeName: dir, stageName: st, attemptComplete: true, force: true })
      assert.equal(a1.allowed, false, `${st} complete-stage 须拒：${JSON.stringify(a1)}`)
      assert.ok(a1.reasons.includes('child_delivery_frozen_parent_archived'), JSON.stringify(a1.reasons))
      const a2 = assertProgressAdmission({ cwd, specBase, changeName: dir, stageName: st, attemptComplete: false })
      assert.equal(a2.allowed, false, `${st} update-step 须拒：${JSON.stringify(a2)}`)
    }
    const aArc = assertProgressAdmission({ cwd, specBase, changeName: dir, stageName: 'archive', attemptComplete: true })
    assert.equal(aArc.allowed, true, JSON.stringify(aArc))
    // 零写入：ownership 与进度不变
    assert.equal(readFileSync(join(cDir, 'master-ownership.json'), 'utf8'), ownBefore)
    assert.equal(JSON.stringify(await pm.read(cwd, dir)), progBefore)
    // 子包自身归档兼容（父归档后子包继续正常归档）
    const r2 = await CH.verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd, specBase, changeName: dir, srcDir: cDir, destDir: join(specBase, 'changes', 'archive', dir), archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId } })
    assert.equal(r2.moved, true)
    // 归档父包 joint 损坏 → 仍 fail-closed（parent_joint_unreadable）
    const archivedJoint = join(specBase, 'changes', 'archive', p, 'joint-acceptance.json')
    writeFileSync(archivedJoint, '{bad')
    const g2 = childDeliveryTerminalGuard(specBase, dir)
    assert.equal(g2.frozen, true); assert.equal(g2.code, 'parent_joint_unreadable')
  } finally { cleanup() }
  // 未收录子包（可选）与父活动子包：不冻结
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const light = '2026-12-15-child-light'; const opt = '2026-12-15-child-opt'
      const m = manifestWithChildren(P, p, 1, [light])
      m.children.push({ id: 'c-opt', dir: opt, required: false, responsibility: '可选', acceptanceRefs: [] })
      m.items.push({ id: 'i-opt', sourceRef: 'OPT', acceptance: '可选子包独立验收', disposition: 'split-child', targetChildId: 'c-opt' })
      const a = payloadFor(P, p, 1, m, specBase)
      const sub = await submitApprovedPending(a); assert.equal(sub.ok, true, JSON.stringify(sub))
      const ap = await applyApproved(m, a.approval, 0, { specBase }); assert.equal(ap.ok, true, JSON.stringify(ap.conflicts || ap))
      makeDeliveredLightweightChild(specBase, p, light, 'c-1')
      writeParentQaReview(specBase, p)
      writeJointReport(specBase, p, { project: P })
      const acc = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc.ok, true, JSON.stringify(acc))
      await CH.verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd: specBase, specBase, changeName: p, srcDir: join(specBase, 'changes', p), destDir: join(specBase, 'changes', 'archive', p) })
      const gOpt = childDeliveryTerminalGuard(specBase, opt)
      assert.equal(gOpt.frozen, false, JSON.stringify(gOpt)); assert.equal(gOpt.parentArchived, true)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('C-E18 flow 收编守卫（D-015@v1）：已交付完整子包阻断 child_delivered_lane_frozen；execute completed 阻断 child_run_path_completed；未交付骨架/在途放行；mixed_role/归属损坏/未列入 active fail-closed；普通变更非受管', async () => {
  const MS = await import('../src/master-status.js')
  const { makeRepo, initChange, seedStage, cleanup } = await import('./_complete-step-harness.mjs')
  const { childFlowLaneAdmission, issueChildDeliveryRound } = MS
  assert.equal(typeof childFlowLaneAdmission, 'function', 'childFlowLaneAdmission 未实现（D-015@v1）')
  try {
    const { cwd, specBase } = makeRepo('master-ev18-')
    const p = nextParent(); const dir = '2026-12-15-child-full'
    await setupActiveParent(specBase, [dir], p)
    const cDir = join(specBase, 'changes', dir)
    // 未交付骨架（pending，无阶段记录）→ 放行
    const g0 = childFlowLaneAdmission(specBase, dir, { cwd })
    assert.equal(g0.managed, true); assert.equal(g0.allowed, true, JSON.stringify(g0)); assert.equal(g0.delivered, false); assert.equal(g0.runPathCompleted, false)
    // 在途 run 路径（plan in-progress）→ 仍放行（未交付可独立选道）
    const pm = await initChange(cwd, specBase, dir)
    await seedStage(pm, cwd, dir, 'plan', [{ name: 's1', status: 'in-progress' }], 'in-progress')
    const g1 = childFlowLaneAdmission(specBase, dir, { cwd })
    assert.equal(g1.allowed, true, JSON.stringify(g1)); assert.equal(g1.runPathCompleted, false)
    // execute completed 但轮次未签发（崩溃形态）→ child_run_path_completed
    await seedStage(pm, cwd, dir, 'execute', [{ name: 's1', status: 'completed' }], 'completed')
    const g2 = childFlowLaneAdmission(specBase, dir, { cwd })
    assert.equal(g2.allowed, false, JSON.stringify(g2)); assert.equal(g2.runPathCompleted, true)
    assert.ok(g2.reasons.includes('child_run_path_completed'), JSON.stringify(g2.reasons))
    assert.ok(/另立/.test(g2.next), g2.next)
    // 签发 delivered 轮次 → child_delivered_lane_frozen
    const round = issueChildDeliveryRound({ childDir: cDir, specBase, project: P, parentId: p, childId: 'c-1' })
    assert.equal(round.roundState, 'delivered')
    const g3 = childFlowLaneAdmission(specBase, dir, { cwd })
    assert.equal(g3.allowed, false); assert.equal(g3.delivered, true)
    assert.ok(g3.reasons.includes('child_delivered_lane_frozen'), JSON.stringify(g3.reasons))
    // 归属损坏 → fail-closed
    writeFileSync(join(cDir, 'master-ownership.json'), '{bad')
    const g4 = childFlowLaneAdmission(specBase, dir, { cwd })
    assert.equal(g4.allowed, false); assert.ok(g4.reasons.some((r) => /ownership_corrupted/.test(r)), JSON.stringify(g4.reasons))
    // mixed_role（子包目录植入 master.json）→ fail-closed
    writeFileSync(join(cDir, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: P, parentId: p, childId: 'c-1', publishedRevision: 1, roundSeq: 1, deliveryRoundId: round.deliveryRoundId, roundState: 'delivered' }, null, 2) + '\n')
    writeFileSync(join(cDir, 'master.json'), JSON.stringify({ schemaVersion: 1, project: P, parentId: dir, maxSeenRevision: 0, active: null, pending: null, intent: null, history: [] }))
    const g5 = childFlowLaneAdmission(specBase, dir, { cwd })
    assert.equal(g5.allowed, false); assert.ok(g5.reasons.includes('master_defect:mixed_role'), JSON.stringify(g5.reasons))
    // 普通非 MASTER 变更 → managed:false
    const g6 = childFlowLaneAdmission(specBase, '2026-12-15-plain-change', { cwd })
    assert.equal(g6.managed, false); assert.equal(g6.allowed, true)
  } finally { cleanup() }
})

test('C-E19 跨入口旁路收口（Wave 7）：quick 轻归档通道 liteArchiveChange 对受管父包（缺联验）/ 受管子包（未交付）须经统一终写守卫阻断且目录不动；普通变更零加锁归档等价', async () => {
  const CH = await import('../src/run/complete-handlers.js')
  function stubPm() { return { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null }, assertChangeOwnership() { return { allowed: true, action: 'self' } }, setChangeOwner() {} } }
  // ① 受管父包无联验 → 终写守卫阻断，目录不动、不注销
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      await setupActiveParent(specBase, ['2026-12-15-child-a'], p)
      writeFileSync(join(specBase, 'changes', p, 'requirements.md'), '# 需求\n')
      const pm = stubPm()
      await assert.rejects(
        () => CH.liteArchiveChange({ pm, cwd: specBase, specBase, changeName: p }),
        (e) => e instanceof CH.ArchiveGuardError && e.reasons.some((r) => r.includes('joint_acceptance'))
      )
      assert.equal(existsSync(join(specBase, 'changes', p)), true); assert.equal(existsSync(join(specBase, 'changes', 'archive', p)), false)
      assert.deepEqual(pm.unregistered, [])
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ② 受管子包未交付 → 终写守卫阻断（child_round_not_delivered）
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent(); const dir = '2026-12-15-child-a'
      await setupActiveParent(specBase, [dir], p)
      writeFileSync(join(specBase, 'changes', dir, 'requirements.md'), '# 需求\n')
      const pm = stubPm()
      await assert.rejects(
        () => CH.liteArchiveChange({ pm, cwd: specBase, specBase, changeName: dir }),
        (e) => e instanceof CH.ArchiveGuardError && e.code === 'child_round_not_delivered'
      )
      assert.equal(existsSync(join(specBase, 'changes', dir)), true); assert.deepEqual(pm.unregistered, [])
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ③ 普通非受管变更 → 零加锁快路径移动 + 注销（与原 lite 行为等价）
  {
    const specBase = tmpSpec()
    try {
      const src = join(specBase, 'changes', '2026-12-15-plain-lite')
      mkdirSync(src, { recursive: true }); writeFileSync(join(src, 'requirements.md'), '# 需求\n')
      const pm = stubPm()
      const r = await CH.liteArchiveChange({ pm, cwd: specBase, specBase, changeName: '2026-12-15-plain-lite' })
      assert.ok(r.archivedTo && existsSync(r.archivedTo)); assert.equal(existsSync(src), false)
      assert.deepEqual(pm.unregistered, ['2026-12-15-plain-lite'])
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('C-E20 独立对抗审查返修（Wave 7）：父包名目录复活（空目录/拷回清单）不击穿冻结 / marker 回拨检出 / 子包归档当前登记三件自洽且 pass（不删留档副本）/ 受管 archive 阶段禁 progress 旁路标完成', async () => {
  const MS = await import('../src/master-status.js')
  const CH = await import('../src/run/complete-handlers.js')
  const { makeRepo, initChange, seedStage, cleanup } = await import('./_complete-step-harness.mjs')
  const { childDeliveryTerminalGuard, resolveCurrentExecuteQa, collectAndAcceptJoint, issueChildDeliveryRound, invalidateChildDeliveryRound, checkAdmission, inspectMaster } = MS
  const { invalidateReopenedRound } = await import('../src/progress/stage-machine.js')
  function stubPm() { return { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } } }
  try {
    const { cwd, specBase } = makeRepo('master-ev20-')
    const p = nextParent(); const dir = '2026-12-15-child-full'
    await setupActiveParent(specBase, [dir], p)
    const pm = await initChange(cwd, specBase, dir)
    const cDir = join(specBase, 'changes', dir)
    for (const f of ['plan.md', 'design.md', 'requirements.md', 'tasks.md']) writeFileSync(join(cDir, f), `# ${f}\n`)
    await seedStage(pm, cwd, dir, 'brainstorm', [{ name: 's1', status: 'completed' }], 'completed')
    await seedStage(pm, cwd, dir, 'plan', [{ name: 's1', status: 'completed' }], 'completed')
    await seedStage(pm, cwd, dir, 'execute', [{ name: 's1', status: 'completed' }], 'completed')
    writeParentQaReview(specBase, dir, 'review-2026-12-15-010102')
    const round = issueChildDeliveryRound({ childDir: cDir, specBase, project: P, parentId: p, childId: 'c-1' })
    writeParentQaReview(specBase, p)
    writeJointReport(specBase, p, { cwd, project: P })
    assert.equal((await collectAndAcceptJoint({ specBase, cwd, parentId: p, project: P })).ok, true)
    const pDir = join(specBase, 'changes', p)
    const masterText = readFileSync(join(pDir, 'master.json'), 'utf8')
    assert.equal((await CH.verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd, specBase, changeName: p, srcDir: pDir, destDir: join(specBase, 'changes', 'archive', p) })).moved, true)
    // P1-1 ①：父包名空目录复活 → 仍冻结（归档目录为据）
    mkdirSync(pDir)
    assert.equal(childDeliveryTerminalGuard(specBase, dir).frozen, true, '空目录复活不得击穿冻结')
    assert.throws(() => invalidateReopenedRound({ cwd, specBase, changeName: dir, reopenStageName: 'execute', executeCompletedBefore: true, downstreamStages: [] }), (e) => e.code === 'child_delivery_frozen_parent_archived')
    assert.throws(() => invalidateChildDeliveryRound({ childDir: cDir, specBase, project: P, parentId: p, childId: 'c-1' }), (e) => e.code === 'child_delivery_frozen_parent_archived')
    // P1-1 ②：从归档拷回 master.json「修复账本」→ 仍冻结（历史联合结论不因活动清单复活而改变）
    writeFileSync(join(pDir, 'master.json'), masterText)
    assert.equal(childDeliveryTerminalGuard(specBase, dir).frozen, true, '拷回清单不得击穿冻结')
    const ownTampered = JSON.parse(readFileSync(join(cDir, 'master-ownership.json'), 'utf8')); ownTampered.roundState = 'invalidated'
    writeFileSync(join(cDir, 'master-ownership.json'), JSON.stringify(ownTampered, null, 2) + '\n')
    assert.throws(() => issueChildDeliveryRound({ childDir: cDir, specBase, project: P, parentId: p, childId: 'c-1' }), (e) => e.code === 'child_delivery_frozen_parent_archived')
    ownTampered.roundState = 'delivered'; delete ownTampered.invalidatedAt
    writeFileSync(join(cDir, 'master-ownership.json'), JSON.stringify(ownTampered, null, 2) + String.fromCharCode(10))
    rmSync(pDir, { recursive: true, force: true })
    // P2-6：marker 单文件回拨（新登记 fail 目录在场，marker 指回旧 pass）→ parent_qa_registration_rewound
    qaRun(specBase, p, 'review-2026-12-16-020202', { specVerdict: 'fail' })
    setQaMarker(specBase, p, 'review-2026-12-15-010101')
    const rw = resolveCurrentExecuteQa(specBase, p)
    assert.equal(rw.state, 'registration_invalid', JSON.stringify(rw))
    assert.ok(rw.reasons.some((r) => r.startsWith('parent_qa_registration_rewound:review-2026-12-16-020202')), JSON.stringify(rw.reasons))
    // marker 指向最新目录 → 正常（无回拨）
    setQaMarker(specBase, p, 'review-2026-12-16-020202')
    assert.equal(resolveCurrentExecuteQa(specBase, p).state, 'ok')
    rmSync(join(specBase, '.runtime', 'stage-reviews', 'execute-review-2026-12-16-020202'), { recursive: true, force: true })
    setQaMarker(specBase, p, 'review-2026-12-15-010101')
    // P2-3：子包 marker 指向丢失目录 → 归档 fail-closed 不移动、既有留档副本不被删除
    writeFileSync(join(cDir, 'execute-qa-review.json'), readFileSync(join(specBase, '.runtime', 'stage-reviews', 'execute-review-2026-12-15-010102', 'review.json'), 'utf8'))
    setQaMarker(specBase, dir, 'review-2026-12-16-999999')
    await assert.rejects(
      () => CH.verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd, specBase, changeName: dir, srcDir: cDir, destDir: join(specBase, 'changes', 'archive', dir), archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId } }),
      (e) => e instanceof CH.ArchiveGuardError && e.code === 'child_qa_registration_lost'
    )
    assert.equal(existsSync(cDir), true); assert.equal(existsSync(join(cDir, 'execute-qa-review.json')), true, '既有留档副本不得被删除')
    // 入口准入同判：marker 不解析 → 完整子包 delivered=false → child-archive 阻断
    const sLost = inspectMaster(p, null, { specBase, cwd, project: P })
    const admLost = checkAdmission(sLost, 'child-archive', { changeName: dir, childId: 'c-1', phase: 'archive' })
    assert.equal(admLost.allowed, false, JSON.stringify(admLost)); assert.ok(admLost.reasons.some((r) => r.startsWith('child_round_not_delivered:')), JSON.stringify(admLost.reasons))
    // P2-4：新登记 fail（当前 QA 非 pass）→ 子包归档入口与终写守卫同判阻断，不留失真留档
    setQaMarker(specBase, dir, 'review-2026-12-15-010102')
    qaRun(specBase, dir, 'review-2026-12-16-030303', { specVerdict: 'fail' })
    setQaMarker(specBase, dir, 'review-2026-12-16-030303')
    const sFail = inspectMaster(p, null, { specBase, cwd, project: P })
    const admFail = checkAdmission(sFail, 'child-archive', { changeName: dir, childId: 'c-1', phase: 'archive' })
    assert.equal(admFail.allowed, false); assert.ok(admFail.reasons.some((r) => r.startsWith('child_round_not_delivered:')), JSON.stringify(admFail.reasons))
    await assert.rejects(
      () => CH.verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd, specBase, changeName: dir, srcDir: cDir, destDir: join(specBase, 'changes', 'archive', dir), archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId } }),
      (e) => e instanceof CH.ArchiveGuardError && e.code === 'child_qa_not_pass'
    )
    assert.equal(existsSync(cDir), true)
    // 恢复 pass 登记 → 子包归档放行（父归档后子包继续正常归档兼容）
    setQaMarker(specBase, dir, 'review-2026-12-15-010102')
    rmSync(join(specBase, '.runtime', 'stage-reviews', 'execute-review-2026-12-16-030303'), { recursive: true, force: true })
    const rOk = await CH.verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd, specBase, changeName: dir, srcDir: cDir, destDir: join(specBase, 'changes', 'archive', dir), archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId } })
    assert.equal(rOk.moved, true)
    // P2-5：受管父包 archive 阶段禁止经 progress complete-stage（含 --force）旁路标完成；普通变更照常
    const pmA = await initChange(cwd, specBase, p) // 重新登记父包进度行（归档守卫已注销；仅为 complete-stage 用例）
    await seedStage(pmA, cwd, p, 'archive', [{ name: '确认归档', status: 'pending' }], 'in-progress')
    pmA.completeStage(cwd, 'archive', p, { force: true })
    assert.equal((await pmA.read(cwd, p)).stages.archive.status, 'in-progress', '受管父包 archive 阶段不得被 progress 旁路标完成')
    await initChange(cwd, specBase, '2026-12-15-plain-arch')
    await seedStage(pmA, cwd, '2026-12-15-plain-arch', 'archive', [{ name: '确认归档', status: 'pending' }], 'in-progress')
    pmA.completeStage(cwd, 'archive', '2026-12-15-plain-arch', { force: true })
    assert.equal((await pmA.read(cwd, '2026-12-15-plain-arch')).stages.archive.status, 'completed', '普通变更 archive 阶段 --force 照常')
  } finally { cleanup() }
})

test('C-E21 审查返修增量复核返修（Wave 7）：回拨检测目录名归一（双前缀/裸目录）/ 子包归档按 lane 判定且入口与终写同源（回拨与类型错误入口即拒）/ update-step 全步 archive 旁路拒 / 幽灵 parentId fail-closed', async () => {
  const MS = await import('../src/master-status.js')
  const CH = await import('../src/run/complete-handlers.js')
  const { makeRepo, initChange, seedStage, cleanup } = await import('./_complete-step-harness.mjs')
  const { childDeliveryTerminalGuard, resolveCurrentExecuteQa, collectAndAcceptJoint, issueChildDeliveryRound, checkAdmission, inspectMaster } = MS
  const { invalidateReopenedRound } = await import('../src/progress/stage-machine.js')
  function stubPm() { return { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } } }
  // P2-A/P2-B：回拨检测目录名归一——同 runId 的双前缀残留不算更新登记；双前缀/裸目录形态的更新登记仍检出
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      const passReview = (verdict = 'pass') => JSON.stringify({ schemaVersion: 1, reviewType: 'acceptance', specVerdict: verdict, qualityVerdict: 'pass', reviewedFiles: [`changes/${p}/design.md`], docHash: '0'.repeat(64) })
      qaRun(specBase, p, 'review-2026-12-16-010101')
      mkdirSync(join(specBase, '.runtime', 'stage-reviews', 'execute-review-review-2026-12-16-010101'), { recursive: true })
      writeFileSync(join(specBase, '.runtime', 'stage-reviews', 'execute-review-review-2026-12-16-010101', 'review.json'), passReview())
      setQaMarker(specBase, p, 'review-2026-12-16-010101')
      const r1 = resolveCurrentExecuteQa(specBase, p)
      assert.equal(r1.state, 'ok', '同 runId 双前缀残留不得被判回拨：' + JSON.stringify(r1))
      // 更新登记（fail）落在双前缀目录 → 检出
      mkdirSync(join(specBase, '.runtime', 'stage-reviews', 'execute-review-review-2026-12-16-020202'), { recursive: true })
      writeFileSync(join(specBase, '.runtime', 'stage-reviews', 'execute-review-review-2026-12-16-020202', 'review.json'), passReview('fail'))
      const r2 = resolveCurrentExecuteQa(specBase, p)
      assert.equal(r2.state, 'registration_invalid'); assert.ok(r2.reasons.some((x) => x === 'parent_qa_registration_rewound:review-2026-12-16-020202'), JSON.stringify(r2.reasons))
      rmSync(join(specBase, '.runtime', 'stage-reviews', 'execute-review-review-2026-12-16-020202'), { recursive: true, force: true })
      // 更新登记（fail）落在裸 runId 目录 → 检出
      mkdirSync(join(specBase, '.runtime', 'stage-reviews', 'review-2026-12-16-030303'), { recursive: true })
      writeFileSync(join(specBase, '.runtime', 'stage-reviews', 'review-2026-12-16-030303', 'review.json'), passReview('fail'))
      const r3 = resolveCurrentExecuteQa(specBase, p)
      assert.equal(r3.state, 'registration_invalid'); assert.ok(r3.reasons.some((x) => x === 'parent_qa_registration_rewound:review-2026-12-16-030303'), JSON.stringify(r3.reasons))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  const { cwd, specBase } = makeRepo('master-ev21-')
  const p = nextParent(); const dir = '2026-12-15-child-full'
  try {
    await setupActiveParent(specBase, [dir], p)
    const pm = await initChange(cwd, specBase, dir)
    const cDir = join(specBase, 'changes', dir)
    for (const f of ['plan.md', 'design.md', 'requirements.md', 'tasks.md']) writeFileSync(join(cDir, f), `# ${f}\n`)
    await seedStage(pm, cwd, dir, 'brainstorm', [{ name: 's1', status: 'completed' }], 'completed')
    await seedStage(pm, cwd, dir, 'plan', [{ name: 's1', status: 'completed' }], 'completed')
    await seedStage(pm, cwd, dir, 'execute', [{ name: 's1', status: 'completed' }], 'completed')
    writeParentQaReview(specBase, dir, 'review-2026-12-15-010102')
    const round = issueChildDeliveryRound({ childDir: cDir, specBase, project: P, parentId: p, childId: 'c-1' })
    writeParentQaReview(specBase, p)
    writeJointReport(specBase, p, { cwd, project: P })
    assert.equal((await collectAndAcceptJoint({ specBase, cwd, parentId: p, project: P })).ok, true)
    // P2-D：run 路径子包（lane=full）带 flow-state 残留（子步未齐）+ 轻量工件 → 仍按完整子包核验当前登记；marker 回拨 → 终写拒绝不移动
    writeFileSync(join(cDir, 'flow-state.yaml'), 'tier: thin\nsubsteps:\n  artifacts: done\n  patch: pending\n')
    writeFileSync(join(cDir, 'close-receipt.md'), '# 回执\n'); writeFileSync(join(cDir, 'change-patch.json'), '{}\n')
    qaRun(specBase, dir, 'review-2026-12-16-040404', { specVerdict: 'fail' })
    setQaMarker(specBase, dir, 'review-2026-12-15-010102') // 回拨到旧 pass（新 fail 目录在场）
    // P2-E：入口同源——inspectChild.qaReview 带 registrationState，child-archive 准入拒绝（不再等到终写）
    const s1 = inspectMaster(p, null, { specBase, cwd, project: P })
    const c1 = s1.children[0]
    assert.equal(c1.lane, 'full'); assert.equal(c1.qaReview.registrationState, 'registration_invalid', JSON.stringify(c1.qaReview))
    assert.equal(c1.delivered, false, '登记无效不计交付')
    const adm1 = checkAdmission(s1, 'child-archive', { changeName: dir, childId: 'c-1', phase: 'archive' })
    assert.equal(adm1.allowed, false, JSON.stringify(adm1)); assert.ok(adm1.reasons.some((r) => r.startsWith('child_round_not_delivered:')), JSON.stringify(adm1.reasons))
    await assert.rejects(
      () => CH.verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd, specBase, changeName: dir, srcDir: cDir, destDir: join(specBase, 'changes', 'archive', dir), archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId } }),
      (e) => e instanceof CH.ArchiveGuardError && e.code === 'child_qa_registration_invalid'
    )
    assert.equal(existsSync(cDir), true, '带 flow-state 残留的完整子包不得按轻量分支放行归档')
    // reviewType 错误登记：入口与终写同拒
    setQaMarker(specBase, dir, 'review-2026-12-16-040404')
    writeFileSync(join(specBase, '.runtime', 'stage-reviews', 'execute-review-2026-12-16-040404', 'review.json'), JSON.stringify({ schemaVersion: 1, reviewType: 'step', specVerdict: 'pass', qualityVerdict: 'pass', reviewedFiles: [`changes/${dir}/design.md`], docHash: '0'.repeat(64) }))
    const s2 = inspectMaster(p, null, { specBase, cwd, project: P })
    assert.equal(s2.children[0].qaReview.registrationState, 'registration_invalid')
    assert.equal(checkAdmission(s2, 'child-archive', { changeName: dir, childId: 'c-1', phase: 'archive' }).allowed, false)
    await assert.rejects(
      () => CH.verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd, specBase, changeName: dir, srcDir: cDir, destDir: join(specBase, 'changes', 'archive', dir), archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId } }),
      (e) => e instanceof CH.ArchiveGuardError && e.code === 'child_qa_registration_invalid'
    )
    // P2-F：活动子包 parentId 改为幽灵父 → 父身份无法独立核验 → fail-closed（parent_unresolved），重开失效写被拒
    const ownPath = join(cDir, 'master-ownership.json')
    const ownText = readFileSync(ownPath, 'utf8')
    writeFileSync(ownPath, JSON.stringify({ ...JSON.parse(ownText), parentId: '2026-12-14-ghost-parent' }, null, 2) + '\n')
    const g = childDeliveryTerminalGuard(specBase, dir)
    assert.equal(g.frozen, true, JSON.stringify(g)); assert.equal(g.code, 'parent_unresolved')
    assert.throws(() => invalidateReopenedRound({ cwd, specBase, changeName: dir, reopenStageName: 'execute', executeCompletedBefore: true, downstreamStages: [] }), (e) => e.code === 'parent_unresolved')
    writeFileSync(ownPath, ownText)
    assert.equal(childDeliveryTerminalGuard(specBase, dir).frozen, false, '父身份可核验时活动父包子包不冻结')
    // 恢复：marker 指回有效 pass 且移除 fail 目录 → 入口放行、终写按 lane=full 写留档副本并移动
    rmSync(join(specBase, '.runtime', 'stage-reviews', 'execute-review-2026-12-16-040404'), { recursive: true, force: true })
    setQaMarker(specBase, dir, 'review-2026-12-15-010102')
    assert.equal(checkAdmission(inspectMaster(p, null, { specBase, cwd, project: P }), 'child-archive', { changeName: dir, childId: 'c-1', phase: 'archive' }).allowed, true)
    const rOk = await CH.verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd, specBase, changeName: dir, srcDir: cDir, destDir: join(specBase, 'changes', 'archive', dir), archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId } })
    assert.equal(rOk.moved, true)
    assert.equal(existsSync(join(specBase, 'changes', 'archive', dir, 'execute-qa-review.json')), true, 'lane=full 须写 QA 留档副本（flow-state 残留不改路径身份）')
    // P2-C：progress update-step 全步完成不得把受管 archive 阶段自动标 completed（DB-only 假终态）；O-7：活动父包 complete-stage archive --force 由新块拒绝
    const pmP = await initChange(cwd, specBase, p)
    await seedStage(pmP, cwd, p, 'archive', [{ name: '确认归档', status: 'pending' }], 'in-progress')
    const prevExit = process.exitCode
    pmP.updateStep(cwd, 'archive', '确认归档', { status: 'completed' }, p)
    assert.equal(process.exitCode, 1, '受管 archive 阶段 update-step 旁路须非零退出'); process.exitCode = prevExit
    assert.equal((await pmP.read(cwd, p)).stages.archive.status, 'in-progress', 'archive 阶段不得被自动标 completed（步骤级更新照常，阶段级完成只走 run archive 终写守卫）')
    const errChunks = []
    const origErr = console.error; console.error = (...a) => { errChunks.push(a.join(' ')) }
    try { pmP.completeStage(cwd, 'archive', p, { force: true }) } finally { console.error = origErr }
    assert.ok(errChunks.some((l) => l.includes('禁止经旁路标记完成')), errChunks.join(' | '))
    process.exitCode = prevExit
    assert.equal((await pmP.read(cwd, p)).stages.archive.status, 'in-progress')
  } finally { cleanup() }
})

// ============ Wave 8（2026-12-16 外部核查追加：D-016@v1 依赖阶段协议）============

/** 模拟「旧规则下已批准」的历史清单形态（如 phase=build / 缺失 / 碰撞值）：改写 active.dependencies 并同步 digest 与回执（模块级 fixture，非 e2e 终态）。 */
function rewriteActiveDepsAsLegacy(specBase, parentId, deps) {
  const mp = join(specBase, 'changes', parentId, 'master.json')
  const m = JSON.parse(readFileSync(mp, 'utf8'))
  m.active.dependencies = deps
  m.active.digest = computeManifestDigest(m.active)
  writeFileSync(mp, JSON.stringify(m, null, 2) + '\n')
  const ap = join(specBase, 'changes', parentId, 'approvals', `r${m.active.revision}.json`)
  const a = JSON.parse(readFileSync(ap, 'utf8'))
  a.digest = m.active.digest
  writeFileSync(ap, JSON.stringify(a, null, 2) + '\n')
  return m
}

test('C-E22 依赖阶段消费同源（D-016@v1）：真实案例形态 A→B phase=build 且 A 未交付 → B 全阶段 dependency_unmet + 诊断；execute 只拦 execute；plan 不拦 brainstorm；漏传 phase 全阶段；部分上游列剩余；上游已归档有效交付放行；上游重开失效后重新约束；flow 入口按 plan 核依赖', async () => {
  const DC = await import('../src/delivery-canonical.js')
  const { dependencyAppliesToStage, validateDeliveryStructure } = DC
  assert.equal(typeof dependencyAppliesToStage, 'function', 'dependencyAppliesToStage 未实现（D-016@v1）')
  const MS_MOD = await import('../src/master-status.js')
  const adm = (summary, act, ctx) => checkAdmission(summary, act, ctx)
  async function setup(specBase, phase, dirs = ['2026-12-15-child-a', '2026-12-15-child-b', '2026-12-15-child-free']) {
    const p = nextParent()
    await setupActiveParent(specBase, dirs, p, { dependencies: [{ from: 'c-1', to: 'c-2', phase: 'execute' }] })
    rewriteActiveDepsAsLegacy(specBase, p, [{ from: 'c-1', to: 'c-2', phase }])
    return p
  }
  // ① build（平台仓真实案例形态）：A 未交付 → B 全阶段阻断 + 诊断 + 无依赖兄弟放行
  {
    const specBase = tmpSpec()
    try {
      const p = await setup(specBase, 'build')
      const s = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      assert.ok(Array.isArray(s.dependencyDiagnostics) && s.dependencyDiagnostics.some((d) => d.code === 'dependency_phase_unknown:build'), JSON.stringify(s.dependencyDiagnostics))
      for (const [act, ph] of [['child-step', 'brainstorm'], ['child-step', 'plan'], ['child-deliver', 'execute'], ['child-archive', 'archive']]) {
        const r = adm(s, act, { childId: 'c-2', phase: ph })
        assert.equal(r.allowed, false, `${act}@${ph}（修复前 child-deliver@execute allowed=true）`); assert.ok(r.reasons.includes('dependency_unmet:c-1'), JSON.stringify(r.reasons))
        assert.ok(/dependency_phase_unknown:build/.test(r.next), r.next)
      }
      // 调用方漏传 ctx.phase：child-deliver 推导为 execute、child-step 推导不出 → 全阶段 fail-closed
      assert.equal(adm(s, 'child-deliver', { childId: 'c-2' }).reasons.includes('dependency_unmet:c-1'), true)
      assert.equal(adm(s, 'child-step', { childId: 'c-2' }).reasons.includes('dependency_unmet:c-1'), true, 'child-step 漏传 phase → 全阶段')
      // 无依赖兄弟放行
      assert.equal(adm(s, 'child-step', { childId: 'c-3', phase: 'plan' }).allowed, true)
      // flow 入口按 plan 核依赖：build 全阶段 → flow start 受阻
      const g = MS_MOD.childFlowLaneAdmission(specBase, '2026-12-15-child-b', { cwd: specBase })
      assert.equal(g.allowed, false, JSON.stringify(g)); assert.ok(g.reasons.some((x) => x.startsWith('dependency_unmet:c-1')), JSON.stringify(g.reasons))
      // A 有效交付（轻量归档）→ B 放行；A 轮次失效 → 重新受约束
      makeDeliveredLightweightChild(specBase, p, '2026-12-15-child-a', 'c-1')
      const s2 = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      assert.equal(adm(s2, 'child-deliver', { childId: 'c-2', phase: 'execute' }).allowed, true, '上游有效交付（已归档证据完整）放行')
      const ownA = join(specBase, 'changes', 'archive', '2026-12-15-child-a', 'master-ownership.json')
      const rec = JSON.parse(readFileSync(ownA, 'utf8')); rec.roundState = 'invalidated'; writeFileSync(ownA, JSON.stringify(rec, null, 2) + '\n')
      const s3 = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      assert.equal(adm(s3, 'child-deliver', { childId: 'c-2', phase: 'execute' }).allowed, false, '上游轮次失效后下游重新受约束')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ② execute：不拦 brainstorm/plan，只拦 execute；flow 入口放行
  {
    const specBase = tmpSpec()
    try {
      const p = await setup(specBase, 'execute')
      const s = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      assert.equal(adm(s, 'child-step', { childId: 'c-2', phase: 'brainstorm' }).allowed, true)
      assert.equal(adm(s, 'child-step', { childId: 'c-2', phase: 'plan' }).allowed, true)
      const r = adm(s, 'child-deliver', { childId: 'c-2', phase: 'execute' })
      assert.equal(r.allowed, false); assert.ok(r.reasons.includes('dependency_unmet:c-1')); assert.ok(/依赖阶段 execute/.test(r.next), r.next)
      assert.equal(MS_MOD.childFlowLaneAdmission(specBase, '2026-12-15-child-b', { cwd: specBase }).allowed, true, '实施依赖不拦 flow 入口（留给 flow done）')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ③ plan：不拦 brainstorm，拦 plan；flow 入口受阻
  {
    const specBase = tmpSpec()
    try {
      const p = await setup(specBase, 'plan')
      const s = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      assert.equal(adm(s, 'child-step', { childId: 'c-2', phase: 'brainstorm' }).allowed, true)
      assert.equal(adm(s, 'child-step', { childId: 'c-2', phase: 'plan' }).allowed, false)
      const g = MS_MOD.childFlowLaneAdmission(specBase, '2026-12-15-child-b', { cwd: specBase })
      assert.equal(g.allowed, false, JSON.stringify(g)); assert.ok(g.reasons.includes('dependency_unmet:c-1'), JSON.stringify(g.reasons))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ④ 缺失（历史清单）：全阶段 + dependency_phase_missing 诊断；多上游部分交付准确列剩余；碰撞值 step 不再经 includes 误匹配
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      await setupActiveParent(specBase, ['2026-12-15-child-a', '2026-12-15-child-b', '2026-12-15-child-c'], p, { dependencies: [{ from: 'c-1', to: 'c-3', phase: 'execute' }, { from: 'c-2', to: 'c-3', phase: 'execute' }] })
      rewriteActiveDepsAsLegacy(specBase, p, [{ from: 'c-1', to: 'c-3' }, { from: 'c-2', to: 'c-3', phase: 'step' }])
      const s = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      assert.ok(s.dependencyDiagnostics.some((d) => d.code === 'dependency_phase_missing') && s.dependencyDiagnostics.some((d) => d.code === 'dependency_phase_unknown:step'), JSON.stringify(s.dependencyDiagnostics))
      for (const ph of ['brainstorm', 'plan', 'execute']) {
        const r = adm(s, ph === 'execute' ? 'child-deliver' : 'child-step', { childId: 'c-3', phase: ph })
        assert.equal(r.allowed, false, ph); assert.ok(r.reasons.includes('dependency_unmet:c-1') && r.reasons.includes('dependency_unmet:c-2'), `${ph}: ${JSON.stringify(r.reasons)}`)
      }
      makeDeliveredLightweightChild(specBase, p, '2026-12-15-child-a', 'c-1')
      const s2 = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      const r2 = adm(s2, 'child-deliver', { childId: 'c-3', phase: 'execute' })
      assert.equal(r2.allowed, false); assert.deepEqual(r2.reasons.filter((x) => x.startsWith('dependency_unmet:')), ['dependency_unmet:c-2'], '部分交付准确列剩余')
      makeDeliveredLightweightChild(specBase, p, '2026-12-15-child-b', 'c-2')
      const s3 = inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      assert.equal(adm(s3, 'child-deliver', { childId: 'c-3', phase: 'execute' }).allowed, true, '全部上游交付后放行')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ⑤ 新承诺面：提案校验对缺失/非法 error（合法 JSON 不再放行）
  {
    const m = manifestWithChildren(P, '2026-12-16-x', 1, ['2026-12-16-child-a'])
    const bad = structuredClone(m); bad.dependencies = [{ from: 'c-1', to: 'c-1', phase: 'build' }]
    const r = validateDeliveryStructure(bad)
    assert.equal(r.ok, false); assert.ok(r.errors.some((e) => /作用阶段非法.*build/.test(e)), JSON.stringify(r.errors))
  }
})

test('C-E23 next 与准入一致（D-016@v1）：受阻判定与 checkAdmission 同源（核上游真实交付）、只推荐未受阻子包、全部受阻给交付指引、上游交付后解除、无依赖兄弟不受影响', async () => {
  const NEXT = await import('../src/run/next.js')
  const MS2 = await import('../src/master-status.js')
  const specBase = tmpSpec()
  try {
    const p = nextParent()
    // T1→P2、P1→P2（真实案例形态 phase=build）；P0 无依赖兄弟
    const dirs = ['2026-12-15-child-t1', '2026-12-15-child-p1', '2026-12-15-child-p2', '2026-12-15-child-p0']
    await setupActiveParent(specBase, dirs, p, { dependencies: [{ from: 'c-1', to: 'c-3', phase: 'execute' }, { from: 'c-2', to: 'c-3', phase: 'execute' }] })
    rewriteActiveDepsAsLegacy(specBase, p, [{ from: 'c-1', to: 'c-3', phase: 'build' }, { from: 'c-2', to: 'c-3', phase: 'build' }])
    const r1 = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
    assert.ok(r1.next.includes('run brainstorm --change 2026-12-15-child-t1') || r1.next.includes('run brainstorm --change 2026-12-15-child-p1') || r1.next.includes('run brainstorm --change 2026-12-15-child-p0'), '不得推荐受阻的 P2：' + r1.next)
    assert.ok(!/run brainstorm --change 2026-12-15-child-p2\b/.test(r1.next), '受阻子包不得作为下一步：' + r1.next)
    const lineP2 = (r1.detailLines || []).find((l) => l.includes('child-p2'))
    assert.ok(lineP2 && /受阻/.test(lineP2) && /c-1|c-2|T1|P1/.test(lineP2), JSON.stringify(r1.detailLines))
    assert.ok(/全阶段保守生效/.test((r1.detailLines || []).join('\n')), '诊断提示可见')
    // Wave 9 / D-017@v1：以进度库真实阶段判定（不再以文件存在性代替）：T1/P1/P0 brainstorm 完成 → 推荐 plan；P2 仍受阻不得推荐
    for (const d of ['2026-12-15-child-t1', '2026-12-15-child-p1', '2026-12-15-child-p0']) await seedChildBrainstormCompleted(specBase, d)
    const r2 = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
    assert.ok(/run plan --change 2026-12-15-child-t1\b/.test(r2.next), '已完成 brainstorm 的子包按真实进度推荐 plan：' + r2.next)
    assert.ok(!/run (brainstorm|plan|execute) --change 2026-12-15-child-p2\b/.test(r2.next), '受阻子包不得作为下一步：' + r2.next)
    const lineP2b = (r2.detailLines || []).find((l) => l.includes('child-p2'))
    assert.ok(lineP2b && /受阻/.test(lineP2b), '受阻状态仍可见：' + JSON.stringify(r2.detailLines))
    // 上游全部有效交付 → P2 解除受阻并被推荐
    makeDeliveredLightweightChild(specBase, p, '2026-12-15-child-t1', 'c-1')
    makeDeliveredLightweightChild(specBase, p, '2026-12-15-child-p1', 'c-2')
    const r3 = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
    assert.ok(/run brainstorm --change 2026-12-15-child-p2\b/.test(r3.next), '上游交付后解除受阻：' + r3.next)
    // 与 checkAdmission 同判
    const s = MS2.inspectMaster(p, null, { specBase, cwd: specBase, project: P })
    assert.equal(MS2.checkAdmission(s, 'child-start', { childId: 'c-3', phase: 'plan' }).allowed, true)
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-E24 Wave 8 独立对抗审查返修：flow 跑道按 brainstorm+plan+execute+archive 全阶段核依赖（archive/brainstorm 阶段依赖不再静默失效）/ 非字符串 phase 一律非法 / 重复边与不可归属下游结构校验 error / 上游为父包自身交付项登记 dependency_owner_unresolved 诊断 / next 对 brainstorm 阶段依赖同判', async () => {
  const DC = await import('../src/delivery-canonical.js')
  const MS2 = await import('../src/master-status.js')
  const NEXT = await import('../src/run/next.js')
  const { validateDeliveryStructure, resolveDependencyPhase } = DC
  // ① 非字符串 phase（数组/对象/数值/布尔）一律 all:unknown（审查 P2-3）
  for (const bad of [['execute'], [['execute']], { v: 'execute' }, 1, true]) {
    const r = resolveDependencyPhase(bad)
    assert.equal(r.kind, 'all', JSON.stringify(bad)); assert.equal(r.reason, 'unknown', JSON.stringify(bad))
  }
  // ② 结构校验：重复边 error；下游不可归属到子包 error；上游为父包自身交付项允许（B 既有形态）但消费面登记诊断
  {
    const m = manifestWithChildren(P, '2026-12-16-x', 1, ['2026-12-16-child-a', '2026-12-16-child-b'])
    m.items.push({ id: 'i-inscope', sourceRef: 'S9', acceptance: '父包自身', disposition: 'in-scope' })
    m.sourceRefs = m.sourceRefs || []
    const dup = structuredClone(m); dup.dependencies = [{ from: 'c-1', to: 'c-2', phase: 'execute' }, { from: 'c-1', to: 'c-2', phase: 'plan' }]
    const rd = validateDeliveryStructure(dup); assert.equal(rd.ok, false); assert.ok(rd.errors.some((e) => /依赖重复：c-1→c-2/.test(e)), JSON.stringify(rd.errors))
    const badTo = structuredClone(m); badTo.dependencies = [{ from: 'c-1', to: 'i-inscope', phase: 'execute' }]
    const rt = validateDeliveryStructure(badTo); assert.equal(rt.ok, false); assert.ok(rt.errors.some((e) => /to「i-inscope」不可归属到子包/.test(e)), JSON.stringify(rt.errors))
    const inScopeFrom = structuredClone(m); inScopeFrom.dependencies = [{ from: 'i-inscope', to: 'c-2', phase: 'execute' }]
    const rf = validateDeliveryStructure(inScopeFrom); assert.equal(rf.ok, true, '上游为父包自身交付项沿用 B 既有允许形态：' + JSON.stringify(rf.errors))
  }
  // ③ 消费面：archive 阶段依赖（真实审查 P1-1 形态）——child-archive 阻断、execute/plan/brainstorm 放行；brainstorm 阶段依赖——flow 入口与 child-step@brainstorm 阻断
  for (const [phase, expectByStage] of [['archive', { brainstorm: true, plan: true, execute: true, archive: false }], ['brainstorm', { brainstorm: false, plan: true, execute: true, archive: true }]]) {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      await setupActiveParent(specBase, ['2026-12-15-child-a', '2026-12-15-child-b'], p, { dependencies: [{ from: 'c-1', to: 'c-2', phase }] })
      const s = MS2.inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      for (const [act, ph] of [['child-step', 'brainstorm'], ['child-step', 'plan'], ['child-deliver', 'execute']]) {
        const r = MS2.checkAdmission(s, act, { childId: 'c-2', phase: ph })
        assert.equal(r.allowed, expectByStage[ph], `${phase}: ${act}@${ph}`)
      }
      // child-archive 自带轮次前置核验（骨架未签发轮次必拦）——此处只核依赖原因是否出现
      const ra = MS2.checkAdmission(s, 'child-archive', { childId: 'c-2', phase: 'archive' })
      assert.equal(ra.reasons.some((x) => x.startsWith('dependency_unmet:c-1')), !expectByStage.archive, `${phase}: archive 依赖原因`)
      const g = MS2.childFlowLaneAdmission(specBase, '2026-12-15-child-b', { cwd: specBase })
      assert.equal(g.allowed, phase !== 'brainstorm', `${phase}: flow 入口（brainstorm+plan 并核）` + JSON.stringify(g))
      if (phase === 'brainstorm') assert.ok(g.reasons.includes('dependency_unmet:c-1'))
      // next：brainstorm 阶段依赖同样标受阻
      const nx = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      const line = (nx.detailLines || []).find((l) => l.includes('child-b'))
      if (phase === 'brainstorm') assert.ok(line && /受阻/.test(line) && /brainstorm/.test(line), JSON.stringify(nx.detailLines))
      else assert.ok(!/受阻/.test(line || ''), JSON.stringify(nx.detailLines))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ④ 上游为父包自身交付项（历史允许形态）：消费面登记 dependency_owner_unresolved 诊断（不静默），next 文案可见
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      await setupActiveParent(specBase, ['2026-12-15-child-a', '2026-12-15-child-b'], p, { dependencies: [{ from: 'c-1', to: 'c-2', phase: 'execute' }] })
      rewriteActiveDepsAsLegacy(specBase, p, [{ from: 'i-inscope-ghost', to: 'c-2', phase: 'execute' }])
      const s = MS2.inspectMaster(p, null, { specBase, cwd: specBase, project: P })
      assert.ok(s.dependencyDiagnostics.some((d) => d.code === 'dependency_owner_unresolved:i-inscope-ghost'), JSON.stringify(s.dependencyDiagnostics))
      const nx = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      assert.ok(/dependency_owner_unresolved:i-inscope-ghost/.test((nx.detailLines || []).join('\n')), JSON.stringify(nx.detailLines))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('C-E25 Wave 8 复核返修：next owner_unresolved 诊断只追加到 to 归属子包行并带 from→to；父包待决复评冻结对 flow 入口（childFlowLaneAdmission）生效；brainstorm 阶段追加依赖在 approve 时点可被同一守卫拦截（函数级）', async () => {
  const MS3 = await import('../src/master-status.js')
  const NEXT3 = await import('../src/run/next.js')
  const specBase = tmpSpec()
  try {
    const p = nextParent()
    await setupActiveParent(specBase, ['2026-12-15-child-a', '2026-12-15-child-b', '2026-12-15-child-c'], p, { dependencies: [{ from: 'c-1', to: 'c-2', phase: 'execute' }] })
    rewriteActiveDepsAsLegacy(specBase, p, [{ from: 'i-inscope-x', to: 'c-3', phase: 'execute' }])
    const nx = NEXT3.detectNextStep({ cwd: specBase, specDir: specBase })
    const lines = nx.detailLines || []
    const rowC = lines.find((l) => l.includes('child-c')) || ''
    const rowA = lines.find((l) => l.includes('child-a')) || ''
    const rowB = lines.find((l) => l.includes('child-b')) || ''
    assert.ok(/dependency_owner_unresolved:i-inscope-x（i-inscope-x→c-3）/.test(rowC), rowC)
    assert.ok(!/dependency_owner_unresolved/.test(rowA) && !/dependency_owner_unresolved/.test(rowB), '诊断只追加到 to 归属子包行：' + lines.join(' | '))
    // 父包待决复评冻结命中 c-2 → childFlowLaneAdmission 对 c-2 阻断（changeDir 透传后冻结对 flow 入口生效），c-1 不受影响
    const pDir = join(specBase, 'changes', p)
    writeFileSync(join(pDir, 'delivery-boundary.json'), JSON.stringify({ schemaVersion: 1, mode: 'split-approved', handoff: null, reassessment: { status: 'pending_review', targetRevision: 2, affectedIds: [], affectedChildIds: ['c-2'], affectedContracts: [] } }))
    const g2 = MS3.childFlowLaneAdmission(specBase, '2026-12-15-child-b', { cwd: specBase })
    assert.equal(g2.allowed, false, JSON.stringify(g2)); assert.ok(g2.reasons.some((r) => r.startsWith('delivery_freeze:')), JSON.stringify(g2.reasons))
    const g1 = MS3.childFlowLaneAdmission(specBase, '2026-12-15-child-a', { cwd: specBase })
    assert.equal(g1.allowed, true, JSON.stringify(g1))
    // brainstorm 阶段依赖（修订追加形态）：同一守卫函数对已入跑道子包（flow-state 在场）仍判阻断——approve 入口据此拦截
    rmSync(join(pDir, 'delivery-boundary.json'), { force: true })
    rewriteActiveDepsAsLegacy(specBase, p, [{ from: 'c-1', to: 'c-2', phase: 'brainstorm' }])
    writeFileSync(join(specBase, 'changes', '2026-12-15-child-b', 'flow-state.yaml'), 'tier: thin\nsubsteps:\n  artifacts: pending\n')
    const g3 = MS3.childFlowLaneAdmission(specBase, '2026-12-15-child-b', { cwd: specBase })
    assert.equal(g3.allowed, false, JSON.stringify(g3)); assert.ok(g3.reasons.includes('dependency_unmet:c-1'), 'approve 时点可据此拦截：' + JSON.stringify(g3.reasons))
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-E26 Wave 9 next 目标归属/阶段推荐/nextCommand（D-017@v1）：父/子目录排序两向均走 MASTER 分支、真实进度推荐（不靠文件存在）、多根歧义不选任一方、--change 精准定位、依赖阻断与解除、缺失子包不推荐', async () => {
  const NEXT = await import('../src/run/next.js')
  // ① 父包目录排序在子包之后 / 之前 两向 —— 顶层下一步均来自父包 MASTER 分支（不再被骨架子包 run plan 劫持）
  for (const [tag, parentId, dirs] of [
    ['child-before-parent', '2026-12-16-z-parent-a', ['2026-12-16-a-child-a', '2026-12-16-a-child-b']],
    ['parent-before-child', '2026-12-16-a-parent-b', ['2026-12-16-z-child-a', '2026-12-16-z-child-b']],
  ]) {
    const specBase = tmpSpec()
    try {
      await setupActiveParent(specBase, dirs, parentId)
      const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      assert.match(r.state, /MASTER 父包/, tag + ': ' + r.state)
      assert.ok(new RegExp(`sillyspec run brainstorm --change ${dirs[0]}\\b`).test(r.next), `${tag} 推荐 brainstorm：${r.next}`)
      assert.ok(!/run plan --change/.test(r.next), `${tag} 不得推荐 plan：${r.next}`)
      assert.deepEqual(r.nextCommand && r.nextCommand.argv, ['run', 'brainstorm', '--change', dirs[0]])
      // --change 父包精准定位；--change 子包走子包分支（真实阶段：未 brainstorm → brainstorm）
      const rp = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: parentId })
      assert.match(rp.state, /MASTER 父包/)
      assert.deepEqual(rp.nextCommand && rp.nextCommand.argv, ['run', 'brainstorm', '--change', dirs[0]])
      const rc = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: dirs[0] })
      assert.ok(rc.state.includes('受管子包') && rc.state.includes(parentId), rc.state)
      assert.deepEqual(rc.nextCommand && rc.nextCommand.argv, ['run', 'brainstorm', '--change', dirs[0]])
      // 不存在变更 → targetMissing + nextCommand null
      const rm = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: '2026-12-16-no-such-change' })
      assert.equal(rm.targetMissing, true); assert.equal(rm.nextCommand, null); assert.match(rm.state, /未找到变更/)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ② 真实进度判断：子包 brainstorm 完成后推荐 plan（不依赖文件存在性），未完成者仍 brainstorm
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-real-stage-parent'
      const dirs = ['2026-12-16-real-child-a', '2026-12-16-real-child-b']
      await setupActiveParent(specBase, dirs, p)
      await seedChildBrainstormCompleted(specBase, dirs[0])
      const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      assert.ok(new RegExp(`sillyspec run plan --change ${dirs[0]}\\b`).test(r.next), r.next)
      assert.deepEqual(r.nextCommand && r.nextCommand.argv, ['run', 'plan', '--change', dirs[0]])
      const rc0 = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: dirs[0] })
      assert.ok(new RegExp(`sillyspec run plan --change ${dirs[0]}\\b`).test(rc0.next), rc0.next)
      assert.equal(rc0.nextCommand && rc0.nextCommand.argv[1], 'plan')
      const rc1 = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: dirs[1] })
      assert.ok(new RegExp(`sillyspec run brainstorm --change ${dirs[1]}\\b`).test(rc1.next), rc1.next)
      assert.equal(rc1.nextCommand && rc1.nextCommand.argv[1], 'brainstorm')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ③ 多无关活跃根并集：无 --change → ambiguous 且无 nextCommand（不得自动选任一）；指定后精准定位
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-ambig-parent'
      const dirs = ['2026-12-16-ambig-child-a']
      await setupActiveParent(specBase, dirs, p)
      const plain = '2026-12-16-plain-other'
      const pdir = join(specBase, 'changes', plain); mkdirSync(pdir, { recursive: true })
      writeFileSync(join(pdir, 'proposal.md'), '# p\n'); writeFileSync(join(pdir, 'design.md'), '# d\n'); writeFileSync(join(pdir, 'tasks.md'), '- [ ] task-01: x\n')
      const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      assert.equal(r.ambiguous, true); assert.equal(r.nextCommand, null); assert.match(r.next, /目标不明确/)
      const rp = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p })
      assert.match(rp.state, /MASTER 父包/)
      assert.deepEqual(rp.nextCommand && rp.nextCommand.argv, ['run', 'brainstorm', '--change', dirs[0]])
      const ro = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: plain })
      assert.ok(new RegExp(`sillyspec run plan --change ${plain}\\b`).test(ro.next), ro.next)
      assert.deepEqual(ro.nextCommand && ro.nextCommand.argv, ['run', 'plan', '--change', plain])
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ④ 依赖阻断与解除：execute 阶段依赖拦 c-2 的 execute 但不拦 c-1 brainstorm；c-1 有效交付后 c-2 恢复推荐
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-dep-parent'
      const dirs = ['2026-12-16-dep-child-a', '2026-12-16-dep-child-b']
      await setupActiveParent(specBase, dirs, p, { dependencies: [{ from: 'c-1', to: 'c-2', phase: 'execute' }] })
      await seedChildStageCompleted(specBase, dirs[1], ['brainstorm', 'plan'], 'completed')
      let rc = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: dirs[1] })
      assert.equal(rc.nextCommand, null); assert.equal(rc.applyBlockedReason, 'admission_blocked'); assert.match(rc.next, /c-1/)
      let rp = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      assert.ok(new RegExp(`sillyspec run brainstorm --change ${dirs[0]}\\b`).test(rp.next), rp.next)
      const lineB = (rp.detailLines || []).find((l) => l.includes(dirs[1]))
      assert.ok(lineB && /受阻/.test(lineB) && /c-1/.test(lineB), lineB)
      makeDeliveredLightweightChild(specBase, p, dirs[0], 'c-1')
      rc = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: dirs[1] })
      assert.ok(new RegExp(`sillyspec run execute --change ${dirs[1]}\\b`).test(rc.next), rc.next)
      assert.deepEqual(rc.nextCommand && rc.nextCommand.argv, ['run', 'execute', '--change', dirs[1]])
      rp = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      assert.ok(new RegExp(`sillyspec run execute --change ${dirs[1]}\\b`).test(rp.next), rp.next)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ⑤ 目录缺失/归属异常子包不得被推荐
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-missing-parent'
      const dirs = ['2026-12-16-missing-child-a']
      await setupActiveParent(specBase, dirs, p)
      rmSync(join(specBase, 'changes', dirs[0]), { recursive: true, force: true })
      const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      assert.equal(r.nextCommand, null)
      assert.ok(!new RegExp(`run brainstorm --change ${dirs[0]}`).test(r.next), r.next)
      // 2026-12-30-master-status-consistency（D-004@v1）：目录缺失 ∧ 无轮次记录的合法未启动形态不再判 blocked/problems，
      // 明细展示 phase 文案「骨架未启动」，next 给主控协调 master start-child（仍保持 nextCommand=null 且不推荐 run brainstorm）
      assert.ok(/骨架未启动/.test((r.detailLines || []).join('\n')), JSON.stringify(r.detailLines))
      assert.ok(r.next.includes('master start-child'), r.next)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ⑦ 归属异常 fail-closed（D-017@v1 审查 P1）：ownership 损坏 / 缺失（仍在父 active 清单）/ mixed_role 不得回落普通变更推荐
  {
    // 7a ownership 损坏 → next --change 与无 --change 均不推荐
    {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-corrupt-own-parent'
      const dirs = ['2026-12-16-corrupt-own-child']
      await setupActiveParent(specBase, dirs, p)
      writeFileSync(join(specBase, 'changes', dirs[0], 'master-ownership.json'), '{bad-json')
      const rc = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: dirs[0] })
      assert.equal(rc.nextCommand, null, '损坏 ownership 不得给出可执行下一步：' + rc.next)
      assert.ok(!/run (plan|brainstorm) --change/.test(rc.next), rc.next)
      assert.ok(/受管关系异常|归属|ownership/i.test(rc.state + rc.next), rc.state + ' | ' + rc.next)
      const rp = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      assert.equal(rp.ambiguous, undefined)
      assert.equal(rp.nextCommand, null, '父包侧遇损坏归属子包不得推荐：' + rp.next)
      assert.ok(!/run (plan|brainstorm) --change/.test(rp.next), rp.next)
      assert.ok(/受阻|归属|ownership/i.test((rp.detailLines || []).join('\n')), JSON.stringify(rp.detailLines))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
    }
    // 7b ownership 缺失（仍在父 active 清单）→ 不得回落普通变更文件推断推荐 plan
    {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-missing-own-parent'
      const dirs = ['2026-12-16-missing-own-child']
      await setupActiveParent(specBase, dirs, p)
      rmSync(join(specBase, 'changes', dirs[0], 'master-ownership.json'), { force: true })
      const rc = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: dirs[0] })
      assert.equal(rc.nextCommand, null, '缺 ownership 的受管子包不得被推荐：' + rc.next)
      assert.equal(rc.applyBlockedReason, 'ownership_missing', JSON.stringify(rc))
      assert.ok(!/run plan --change/.test(rc.next), rc.next)
      const rp = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      assert.equal(rp.nextCommand, null, rp.next)
      assert.ok(!/run (plan|brainstorm) --change/.test(rp.next), rp.next)
      assert.ok(/受阻|归属|master-ownership/i.test((rp.detailLines || []).join('\n')), JSON.stringify(rp.detailLines))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
    }
    // 7c mixed_role（同目录同时持父亲证据与子包 ownership）→ fail-closed
    {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-mixed-parent'
      const dirs = ['2026-12-16-mixed-child']
      await setupActiveParent(specBase, dirs, p)
      writeFileSync(join(specBase, 'changes', p, 'master-ownership.json'), readFileSync(join(specBase, 'changes', dirs[0], 'master-ownership.json')))
      const rp = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p })
      assert.equal(rp.nextCommand, null, 'mixed_role 不得给下一步：' + rp.next)
      assert.ok(/mixed_role|受管关系异常/.test(rp.state + rp.next), rp.state + ' | ' + rp.next)
      assert.ok(!/run plan --change/.test(rp.next), rp.next)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
    }
    // 7e 错位孤儿子包（ownership 指向活跃父包但不在 active.children）→ 不得推荐
    {
      const specBase = tmpSpec()
      try {
        const p = '2026-12-16-orphan-own-parent'
        const dirs = ['2026-12-16-orphan-own-child']
        await setupActiveParent(specBase, dirs, p)
        const orphan = '2026-12-16-orphan-misplaced'
        mkdirSync(join(specBase, 'changes', orphan), { recursive: true })
        const own = JSON.parse(readFileSync(join(specBase, 'changes', dirs[0], 'master-ownership.json'), 'utf8'))
        writeFileSync(join(specBase, 'changes', orphan, 'master-ownership.json'), JSON.stringify({ ...own, childId: 'c-orphan' }))
        writeFileSync(join(specBase, 'changes', orphan, 'design.md'), '# d\n')
        const rc = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: orphan })
        assert.equal(rc.nextCommand, null, '错位孤儿子包不得给下一步：' + rc.next)
        assert.ok(/归属异常|child_not_in_active|未列入/.test(rc.state + rc.next), rc.state + ' | ' + rc.next)
      } finally { rmSync(specBase, { recursive: true, force: true }) }
    }
    // 7f 无 ownership 的受管骨架（design 含 CLI 生成标记）且无活跃父包成员 → fail-closed 不回落普通变更
    {
      const specBase = tmpSpec()
      try {
        const orphan = '2026-12-16-orphan-skeleton'
        const od = join(specBase, 'changes', orphan); mkdirSync(od, { recursive: true })
        writeFileSync(join(od, 'design.md'), '---\nauthor: t\ngenerated_by: sillyspec-master-apply\n---\n<!--SKELETON:TODO-->\n')
        writeFileSync(join(od, 'tasks.md'), '- [ ] task-01: x\n')
        const rc = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: orphan })
        assert.equal(rc.nextCommand, null, '无归属受管骨架不得推荐：' + rc.next)
        assert.equal(rc.applyBlockedReason, 'ownership_missing', JSON.stringify(rc))
        assert.ok(!/run (plan|brainstorm) --change/.test(rc.next), rc.next)
      } finally { rmSync(specBase, { recursive: true, force: true }) }
    }
    // 7g 损坏 ownership 的孤儿子包 + 普通活跃变更并存 → 目标不明确（不得静默选普通变更代跑）
    {
      const specBase = tmpSpec()
      try {
        const corrupt = '2026-12-16-corrupt-orphan'
        const cd = join(specBase, 'changes', corrupt); mkdirSync(cd, { recursive: true })
        writeFileSync(join(cd, 'master-ownership.json'), '{bad-json')
        writeFileSync(join(cd, 'design.md'), '# d\n')
        const plain = '2026-12-16-normal-other'
        const pd = join(specBase, 'changes', plain); mkdirSync(pd, { recursive: true })
        writeFileSync(join(pd, 'proposal.md'), '# p\n'); writeFileSync(join(pd, 'design.md'), '# d\n'); writeFileSync(join(pd, 'tasks.md'), '- [ ] task-01: x\n')
        const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
        assert.equal(r.ambiguous, true, '应判目标不明确：' + JSON.stringify({ state: r.state, next: r.next }))
        assert.equal(r.nextCommand, null)
        // Stage Review P2-4（task-26）：ambiguous 分支 activeChanges 条目须带 state（与其余路径 {name,checked,total,state} 形态一致）
        assert.ok(r.activeChanges.length === 2 && r.activeChanges.every((x) => typeof x.state === 'string' && x.state.length > 0), 'activeChanges 条目须带 state：' + JSON.stringify(r.activeChanges))
      } finally { rmSync(specBase, { recursive: true, force: true }) }
    }
    // 7d 未交付子包仅归档目录在场 → 不得推荐在其上 run brainstorm/plan
    {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-archonly-parent'
      const dirs = ['2026-12-16-archonly-child']
      await setupActiveParent(specBase, dirs, p)
      const arch = join(specBase, 'changes', 'archive'); mkdirSync(arch, { recursive: true })
      renameSync(join(specBase, 'changes', dirs[0]), join(arch, dirs[0]))
      const rp = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      assert.equal(rp.nextCommand, null, '仅归档未交付子包不得推荐：' + rp.next)
      assert.ok(!new RegExp(`run (brainstorm|plan) --change ${dirs[0]}`).test(rp.next), rp.next)
      assert.ok(/受阻|活动目录缺失/.test((rp.detailLines || []).join('\n')), JSON.stringify(rp.detailLines))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
    }
  }
  // ⑥ 全部必需子包交付后父包下一步为联验（parent-execute 准入同源）
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-alldone-parent'
      const dirs = ['2026-12-16-alldone-child-a']
      await setupActiveParent(specBase, dirs, p)
      makeDeliveredLightweightChild(specBase, p, dirs[0], 'c-1')
      const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      assert.ok(new RegExp(`sillyspec run execute --change ${p}\\b`).test(r.next), r.next)
      assert.deepEqual(r.nextCommand && r.nextCommand.argv, ['run', 'execute', '--change', p])
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('C-E27 Wave 9 受管骨架子包阶段准入同源（D-017@v1）：isChildBrainstormIncomplete 唯一判定 / checkAdmission enforceSkeletonGate / brainstorm 阶段与 child-start 放行 / flowStatePresent 轻量收编豁免 / 已交付轮次非骨架', async () => {
  const MS = await import('../src/master-status.js')
  const specBase = tmpSpec()
  try {
    const p = nextParent()
    const dirs = ['2026-12-16-sk-child-a']
    await setupActiveParent(specBase, dirs, p)
    let s = MS.inspectMaster(p, null, { specBase, cwd: specBase, project: P })
    let c = s.children[0]
    assert.equal(MS.isChildBrainstormIncomplete(c), true)
    for (const [act, phase] of [['child-step', 'plan'], ['child-deliver', 'execute'], ['child-archive', 'archive']]) {
      const r = MS.checkAdmission(s, act, { childId: 'c-1', phase, enforceSkeletonGate: true })
      assert.equal(r.allowed, false, `${act}@${phase}`)
      assert.ok(r.reasons.includes(`child_brainstorm_incomplete:${dirs[0]}`), JSON.stringify(r.reasons))
    }
    assert.equal(MS.checkAdmission(s, 'child-step', { childId: 'c-1', phase: 'brainstorm', enforceSkeletonGate: true }).allowed, true)
    assert.equal(MS.checkAdmission(s, 'child-start', { childId: 'c-1', phase: 'plan', enforceSkeletonGate: true }).allowed, true)
    assert.equal(MS.checkAdmission(s, 'child-step', { childId: 'c-1', phase: 'plan' }).allowed, true, '未启用 enforce 的内部调用语义保持不变')
    // flowStatePresent（合法轻量收编）不受骨架闸限制
    writeFileSync(join(specBase, 'changes', dirs[0], 'flow-state.yaml'), 'tier: thin\nsubsteps:\n  artifacts: pending\n')
    s = MS.inspectMaster(p, null, { specBase, cwd: specBase, project: P })
    c = s.children[0]
    assert.equal(c.flowStatePresent, true)
    assert.equal(MS.isChildBrainstormIncomplete(c), false)
    assert.equal(MS.checkAdmission(s, 'child-deliver', { childId: 'c-1', phase: 'execute', enforceSkeletonGate: true }).allowed, true)
    // 进度库 brainstorm completed → 非骨架、plan 放行
    rmSync(join(specBase, 'changes', dirs[0], 'flow-state.yaml'), { force: true })
    await seedChildBrainstormCompleted(specBase, dirs[0])
    s = MS.inspectMaster(p, null, { specBase, cwd: specBase, project: P })
    c = s.children[0]
    assert.equal(MS.isChildBrainstormIncomplete(c), false)
    assert.equal(MS.checkAdmission(s, 'child-step', { childId: 'c-1', phase: 'plan', enforceSkeletonGate: true }).allowed, true)
    // 已签发 delivered 轮次 → 非骨架
    const round = MS.issueChildDeliveryRound({ childDir: join(specBase, 'changes', dirs[0]), specBase, project: P, parentId: p, childId: 'c-1' })
    assert.equal(round.roundState, 'delivered')
    s = MS.inspectMaster(p, null, { specBase, cwd: specBase, project: P })
    assert.equal(MS.isChildBrainstormIncomplete(s.children[0]), false)
    // 伪造 delivered 轮次（格式非法/身份冲突）不得豁免骨架闸
    assert.equal(MS.isChildBrainstormIncomplete({ delivered: false, roundState: 'delivered', deliveryRoundId: 'fake', identityOk: true, flowStatePresent: false, progress: null }), true, '非法 roundId 不豁免')
    assert.equal(MS.isChildBrainstormIncomplete({ delivered: false, roundState: 'delivered', deliveryRoundId: 'r1-00aabbcc', identityOk: false, flowStatePresent: false, progress: null }), true, 'identityOk=false 不豁免')
    assert.equal(MS.isChildBrainstormIncomplete({ delivered: false, roundState: 'delivered', deliveryRoundId: 'r1-00aabbcc', identityOk: true, flowStatePresent: false, progress: null }), false, '合法 delivered 轮次非骨架')
    // 普通非受管 summary：无 children / 无 master → 不受影响
    const plain = MS.checkAdmission({ children: [], active: null, master: null, defect: { code: 'not_found' } }, 'child-step', { childId: 'x', phase: 'plan', enforceSkeletonGate: true })
    assert.equal(plain.allowed, true, JSON.stringify(plain))
  } finally { try { rmSync(specBase, { recursive: true, force: true }) } catch { /* Windows 句柄已关闭 */ } }
})

test('C-E28 Wave 10 父包自身阶段优先于子包推荐（D-018@v1）：plan pending/in-progress/reopen→推荐父包 plan 不转入子包、plan completed→子包推荐回归、必需全交付→联验、execute completed→归档不重复联验、可选子包未交付不阻塞、可启动优先必需、显式子包能力保留、无进度行兼容', async () => {
  const NEXT = await import('../src/run/next.js')
  const parentPlan = (r, p, childDirs, tag) => {
    assert.ok(new RegExp(`sillyspec run plan --change ${p}\\b`).test(r.next), `${tag} 应推荐父包 plan：${r.next}`)
    assert.deepEqual(r.nextCommand && r.nextCommand.argv, ['run', 'plan', '--change', p], tag)
    for (const c of childDirs) assert.ok(!r.next.includes(`--change ${c}`), `${tag} 父包 plan 未完成不得转入子包 ${c}：${r.next}`)
    assert.equal(r.applyBlockedReason, undefined, tag)
  }
  // ① 父包 brainstorm completed + plan=pending（自动建包后真实初态）→ 推荐父包 plan；--change 与顶层同源
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-w10-pending-parent'
      const dirs = ['2026-12-16-w10-pending-child-a', '2026-12-16-w10-pending-child-b']
      await setupActiveParent(specBase, dirs, p)
      await seedChildStageCompleted(specBase, p, 'brainstorm', 'completed')
      await seedChildStageCompleted(specBase, p, 'plan', 'pending')
      const rc = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p })
      assert.match(rc.state, /自身计划未完成|plan=pending/, rc.state)
      parentPlan(rc, p, dirs, '① --change')
      const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      parentPlan(r, p, dirs, '① 顶层')
      // ⑦ 显式指定子包：父包 plan 未完成时仍按子包真实阶段推荐 brainstorm（合法提前探索能力保留）
      const ra = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: dirs[0] })
      assert.deepEqual(ra.nextCommand && ra.nextCommand.argv, ['run', 'brainstorm', '--change', dirs[0]], '⑦ 显式子包：' + ra.next)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ② plan=in-progress（计划写到一半被打断）→ 推荐继续父包 plan
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-w10-inprog-parent'
      const dirs = ['2026-12-16-w10-inprog-child-a']
      await setupActiveParent(specBase, dirs, p)
      await seedChildStageCompleted(specBase, p, 'brainstorm', 'completed')
      await seedChildStageCompleted(specBase, p, 'plan', 'in-progress')
      parentPlan(NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p }), p, dirs, '② in-progress')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ③ plan completed（execute 仍 pending）→ 恢复 Wave 9 子包推荐（manifest 顺序、真实阶段）
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-w10-planok-parent'
      const dirs = ['2026-12-16-w10-planok-child-a', '2026-12-16-w10-planok-child-b']
      await setupActiveParent(specBase, dirs, p)
      await seedChildStageCompleted(specBase, p, 'brainstorm', 'completed')
      await seedChildStageCompleted(specBase, p, 'plan', 'completed')
      const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p })
      assert.ok(!/run plan --change/.test(r.next), '③ plan 已完成不得再推荐父包 plan：' + r.next)
      assert.deepEqual(r.nextCommand && r.nextCommand.argv, ['run', 'brainstorm', '--change', dirs[0]], '③ 子包推荐回归：' + r.next)
      // ④ reopen：plan 完成后重开修订（in-progress）→ 回到推荐父包 plan；子包状态不变不干扰
      await seedChildStageCompleted(specBase, p, 'plan', 'in-progress')
      parentPlan(NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p }), p, dirs, '④ reopen 修订')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ⑤ 全部必需子包交付：execute pending → 推荐联验（回归）；execute completed → 推荐归档，不重复推荐 execute
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-w10-alldone-parent'
      const dirs = ['2026-12-16-w10-alldone-child-a']
      await setupActiveParent(specBase, dirs, p)
      await seedChildStageCompleted(specBase, p, 'brainstorm', 'completed')
      await seedChildStageCompleted(specBase, p, 'plan', 'completed')
      makeDeliveredLightweightChild(specBase, p, dirs[0], 'c-1')
      const r1 = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p })
      assert.deepEqual(r1.nextCommand && r1.nextCommand.argv, ['run', 'execute', '--change', p], '⑤ execute pending 推荐联验：' + r1.next)
      await seedChildStageCompleted(specBase, p, 'execute', 'completed')
      const r2 = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p })
      assert.ok(new RegExp(`sillyspec run archive --change ${p}\\b`).test(r2.next), '⑤ execute completed 应推荐归档：' + r2.next)
      assert.deepEqual(r2.nextCommand && r2.nextCommand.argv, ['run', 'archive', '--change', p], '⑤ argv')
      assert.ok(!/run execute --change/.test(r2.next), '⑤ execute 已完成不得重复推荐联验：' + r2.next)
      const r3 = NEXT.detectNextStep({ cwd: specBase, specDir: specBase })
      assert.deepEqual(r3.nextCommand && r3.nextCommand.argv, ['run', 'archive', '--change', p], '⑤ 顶层同源')
      // archive 阶段进行中（归档被打断）→ 仍推荐继续归档
      await seedChildStageCompleted(specBase, p, 'archive', 'in-progress')
      const r4 = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p })
      assert.deepEqual(r4.nextCommand && r4.nextCommand.argv, ['run', 'archive', '--change', p], '⑤ archive in-progress')
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ⑥ 可选子包（required:false）未交付：必需子包交付后不阻塞父包联验推荐；明细标注可选未交付
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-w10-optional-parent'
      const a = '2026-12-16-w10-optional-child-a', b = '2026-12-16-w10-optional-child-b'
      await setupActiveParent(specBase, [{ dir: a, required: true }, { dir: b, required: false }], p)
      await seedChildStageCompleted(specBase, p, 'brainstorm', 'completed')
      await seedChildStageCompleted(specBase, p, 'plan', 'completed')
      makeDeliveredLightweightChild(specBase, p, a, 'c-1')
      const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p })
      assert.deepEqual(r.nextCommand && r.nextCommand.argv, ['run', 'execute', '--change', p], '⑥ 可选子包未交付不得阻塞联验推荐：' + r.next)
      assert.ok(!new RegExp(`run brainstorm --change ${b}\\b`).test(r.next), '⑥ 不得把可选子包当作父包下一步：' + r.next)
      assert.ok(/可选/.test((r.detailLines || []).join('\n')), '⑥ 明细应标注可选未交付：' + JSON.stringify(r.detailLines))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ⑥b 可选子包排在 manifest 前位且可启动、必需子包未交付 → 推荐优先必需子包
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-w10-optfirst-parent'
      const b = '2026-12-16-w10-optfirst-child-b', a = '2026-12-16-w10-optfirst-child-a'
      await setupActiveParent(specBase, [{ dir: b, required: false }, { dir: a, required: true }], p)
      await seedChildStageCompleted(specBase, p, 'brainstorm', 'completed')
      await seedChildStageCompleted(specBase, p, 'plan', 'completed')
      const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p })
      assert.deepEqual(r.nextCommand && r.nextCommand.argv, ['run', 'brainstorm', '--change', a], '⑥b 可启动子包优先必需：' + r.next)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ⑧ 无进度行（历史父包/手工建包兼容）→ 保持 Wave 9 既有子包推荐，不因缺进度行 fail-closed
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-w10-norow-parent'
      const dirs = ['2026-12-16-w10-norow-child-a']
      await setupActiveParent(specBase, dirs, p)
      const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p })
      assert.deepEqual(r.nextCommand && r.nextCommand.argv, ['run', 'brainstorm', '--change', dirs[0]], '⑧ 无进度行兼容：' + r.next)
      // （Stage Review P2-2 口径核实：pm.initChange 总是初始化全部阶段行，「有 change 行但无 plan 行」在真实进度库不会出现，
      //   代码注释保留同口径说明；一旦 seed 进度行即 plan=pending → 推荐 plan，与 ① 同形态，不另列）
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ⑨ 父包 brainstorm 重开修订（Stage Review P2-1）：brainstorm 非 completed → 推荐 run brainstorm（不越过它去 plan/子包）
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-w10-breopen-parent'
      const dirs = ['2026-12-16-w10-breopen-child-a']
      await setupActiveParent(specBase, dirs, p)
      await seedChildStageCompleted(specBase, p, 'brainstorm', 'in-progress')
      await seedChildStageCompleted(specBase, p, 'plan', 'stale')
      const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p })
      assert.ok(new RegExp(`sillyspec run brainstorm --change ${p}\\b`).test(r.next), '⑨ brainstorm 重开应推荐父包 brainstorm：' + r.next)
      assert.deepEqual(r.nextCommand && r.nextCommand.argv, ['run', 'brainstorm', '--change', p], '⑨ argv')
      assert.ok(!r.next.includes(`--change ${dirs[0]}`) && !/run plan --change/.test(r.next), '⑨ 不得越过修订转入 plan/子包：' + r.next)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
  // ⑪ 必需子包受阻（上游为未交付的可选子包）、仅可选可启动 → 回落推荐可选子包，state 如实标注必需受阻（Stage Review P2-5）
  {
    const specBase = tmpSpec()
    try {
      const p = '2026-12-16-w10-optup-parent'
      const z = '2026-12-16-w10-optup-child-z', y = '2026-12-16-w10-optup-child-y'
      await setupActiveParent(specBase, [{ dir: z, required: false }, { dir: y, required: true }], p, { dependencies: [{ from: 'c-1', to: 'c-2', phase: 'brainstorm' }] })
      await seedChildStageCompleted(specBase, p, 'brainstorm', 'completed')
      await seedChildStageCompleted(specBase, p, 'plan', 'completed')
      const r = NEXT.detectNextStep({ cwd: specBase, specDir: specBase, change: p })
      assert.deepEqual(r.nextCommand && r.nextCommand.argv, ['run', 'brainstorm', '--change', z], '⑪ 必需全受阻回落推荐可选上游：' + r.next)
      assert.match(r.state, /受阻/, '⑪ state 须标注必需受阻：' + r.state)
      assert.ok(/受阻/.test((r.detailLines || []).join('\n')), '⑪ 明细须列出必需受阻原因：' + JSON.stringify(r.detailLines))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('C-E29 Wave 10 冒烟证据真实性（D-019@v1）：runSmokeEvidence 记录真实 exit 与 tests/pass/fail——通过写 PASS 证据；失败/零测试/文件缺失 throw 且不生成成功证据', async () => {
  const H = await import('./_master-e2e-harness.mjs')
  const repo = H.makeTempRepo('smoke-ev-')
  try {
    mkdirSync(join(repo.cwd, 'test'), { recursive: true })
    const readEv = (p) => readFileSync(p, 'utf8')
    // ① 通过：exit=0 + tests 解析 + verdict=PASS
    writeFileSync(join(repo.cwd, 'test', 'ok.test.mjs'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('ok', () => { assert.equal(1 + 1, 2) })\n")
    const okPath = H.runSmokeEvidence(repo, { testFile: 'test/ok.test.mjs', child: 'smoke-ok' })
    const ok = readEv(okPath)
    assert.match(ok, /^exit=0$/m, ok); assert.match(ok, /^tests=1 /m, ok); assert.match(ok, /^verdict=PASS$/m, ok)
    assert.match(ok, /ok\.test\.mjs/, ok)
    // ② 失败：throw 不生成成功证据；证据文件 exit≠0 + verdict=FAIL + 失败输出尾部
    writeFileSync(join(repo.cwd, 'test', 'fail.test.mjs'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('boom', () => { assert.equal(1 + 1, 3, 'SENTINEL-FAIL-MARK') })\n")
    let failErr = null, failPath = null
    try { failPath = H.runSmokeEvidence(repo, { testFile: 'test/fail.test.mjs', child: 'smoke-fail' }) } catch (e) { failErr = e }
    assert.ok(failErr, '② 冒烟失败必须 throw')
    assert.match(failErr.message, /禁止生成成功证据/, failErr.message)
    const mEv = /证据：(\S+)/.exec(failErr.message)
    assert.ok(mEv, '② 错误信息应给出证据文件路径：' + failErr.message)
    const bad = readEv(mEv[1])
    assert.match(bad, /^exit=[1-9]\d*$/m, bad); assert.match(bad, /^verdict=FAIL$/m, bad); assert.match(bad, /SENTINEL-FAIL-MARK/, '② 应记录失败输出尾部：' + bad.slice(0, 300))
    assert.equal(failPath, null, '② 失败不得返回证据路径')
    // ③ 零测试（文件在场但无 test 用例）→ throw（测试未执行禁止生成成功证据）
    writeFileSync(join(repo.cwd, 'test', 'empty.test.mjs'), "// no tests here\n")
    let zeroErr = null
    try { H.runSmokeEvidence(repo, { testFile: 'test/empty.test.mjs', child: 'smoke-empty' }) } catch (e) { zeroErr = e }
    assert.ok(zeroErr, '③ 零测试必须 throw')
    assert.match(zeroErr.message, /tests=0|零测试|未执行/, zeroErr.message)
    // ③b 注释里的 test( 不得冒充用例注册（Stage Review P2-4）：块注释/行注释剥离后仍零用例 → throw
    writeFileSync(join(repo.cwd, 'test', 'commented.test.mjs'), "/* test('ghost', () => {}) */\n// it('ghost2', () => {})\n/* describe('ghost3', () => {}) */\n")
    let cmtErr = null
    try { H.runSmokeEvidence(repo, { testFile: 'test/commented.test.mjs', child: 'smoke-commented' }) } catch (e) { cmtErr = e }
    assert.ok(cmtErr, '③b 注释内 test( 不得计为用例注册')
    assert.match(cmtErr.message, /未注册任何/, cmtErr.message)
    // ④ 测试文件缺失（spawn 非零）→ throw
    let missErr = null
    try { H.runSmokeEvidence(repo, { testFile: 'test/not-exist.test.mjs', child: 'smoke-missing' }) } catch (e) { missErr = e }
    assert.ok(missErr, '④ 文件缺失必须 throw')
    assert.match(missErr.message, /不可读|exit=[1-9]/, missErr.message)
  } finally { H.cleanupRepo(repo) }
})

// ============ 九次复核返修（2026-12-19，2026-12-18-thin-flow-doc-protocol）============

test('C-E-终裁先于注销（P1-1）：受管子包评审终裁失败保持 active 不注销，恢复后终裁成功再注销', async () => {
  const specBase = tmpSpec()
  try {
    const p = nextParent()
    const dir = '2026-12-15-child-a'
    await setupActiveParent(specBase, [dir], p)
    const src = join(specBase, 'changes', dir)
    const dest = join(specBase, 'changes', 'archive', dir)
    writeFileSync(join(src, 'flow-state.yaml'), 'tier: thin\nsubsteps:\n  artifacts: done\n  contract: done\n  acceptance: done\n  ledger: done\n  patch: done\n  review: done\n  probes: done\n  distill: done\n')
    writeFileSync(join(src, 'close-receipt.md'), '# 回执\n')
    writeFileSync(join(src, 'change-patch.json'), JSON.stringify({ files: [] }) + '\n')
    // 已确认证据快照 + 被污染的 review.json（触发终裁隔离路径）
    const confirmed = JSON.stringify({ verdict: 'PASS', reviewer: 'confirmed' }, null, 2)
    const sha = createHash('sha256').update(confirmed.replace(/\r\n/g, '\n'), 'utf8').digest('hex')
    writeFileSync(join(src, 'review-evidence.json'), confirmed)
    writeFileSync(join(src, 'review.json'), JSON.stringify({ verdict: 'FAIL', findings: [{ severity: 'P1' }] }, null, 2))
    const round = issueChildDeliveryRound({ childDir: src, specBase, project: P, parentId: p, childId: 'c-1' })
    const evidence = { raw: confirmed, sha256: sha }
    // 终裁失败（注入隔离 EPERM）：目录已搬迁但不得注销（保持 active，不发布终态）
    const pm1 = { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } }
    process.env.SILLYSPEC_TEST_FAULT_INJECT = 'late-quarantine-eperm'
    try {
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm: pm1, cwd: specBase, specBase, changeName: dir, srcDir: src, destDir: dest, archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId }, finalizeEvidence: evidence }),
        (e) => e instanceof ArchiveGuardError && e.code === 'archive_finalize_failed'
      )
    } finally { delete process.env.SILLYSPEC_TEST_FAULT_INJECT }
    assert.deepEqual(pm1.unregistered, [], '终裁失败不得注销（change 保持 active，不错误发布终态）')
    assert.equal(existsSync(dest), true, '目录已搬迁（待终裁可恢复态）')
    assert.equal(existsSync(src), false)
    // 恢复（不注入）：终裁成功后才注销，归档证据来自可信快照
    const pm2 = { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } }
    const r2 = await verifyAndExecuteProtectedArchive({ pm: pm2, cwd: specBase, specBase, changeName: dir, srcDir: src, destDir: dest, archivedDir: dest, selfHeal: true, archiveCtx: { parentId: p, childId: 'c-1', deliveryRoundId: round.deliveryRoundId }, finalizeEvidence: evidence })
    assert.equal(r2.healed, true)
    assert.deepEqual(pm2.unregistered, [dir], '恢复终裁成功后注销')
    assert.equal(readFileSync(join(dest, 'review.json'), 'utf8'), confirmed, '归档 review.json 来自可信快照')
    assert.ok(readdirSync(dest).some((f) => f.startsWith('review.json.late-')), '污染件隔离留痕')
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-E30 零子包父包（single-change-with-triage）联验：children: [] 报告 accepted；伪造子包 children_extra 阻断；模板输出 children: []；归档前重验通过（2026-12-21-master-joint-gate-zero-children）', async () => {
  const { parseJointAcceptanceReport } = await import('../src/master-status.js')
  // 契约直测：children 空数组合法（零子包父包的唯一合法形态）；children: null / 非数组仍拒（须显式 []）
  {
    const tmp = tmpSpec()
    try {
      const emptyArr = join(tmp, 'r-empty.md')
      writeFileSync(emptyArr, `---\nkind: joint-acceptance-report\nschemaVersion: 1\nparentId: p\nrevision: 1\ndigest: "${'a'.repeat(64)}"\nchildren: []\nverdict: accepted\n---\n`)
      const pe = parseJointAcceptanceReport(emptyArr)
      assert.equal(pe.isReport, true); assert.equal(pe.ok, true, pe.issues.join(',')); assert.deepEqual(pe.binding.children, [])
      const nullChildren = join(tmp, 'r-null.md')
      writeFileSync(nullChildren, `---\nkind: joint-acceptance-report\nschemaVersion: 1\nparentId: p\nrevision: 1\ndigest: "${'a'.repeat(64)}"\nchildren:\nverdict: accepted\n---\n`)
      const pn = parseJointAcceptanceReport(nullChildren)
      assert.equal(pn.isReport, true); assert.equal(pn.ok, false); assert.ok(pn.issues.includes('children'), 'children: null 仍拒（须显式 []）')
    } finally { rmSync(tmp, { recursive: true, force: true }) }
  }
  // 零子包父包：缺报告 → missing 且模板输出 children: []（照抄即可通过）；伪造子包 → children_extra 阻断；children: [] → accepted + 归档前重验通过
  {
    const specBase = tmpSpec()
    try {
      const p = nextParent()
      await setupActiveParent(specBase, [], p, { items: [{ id: 'i-1', sourceRef: 'S-1', acceptance: '验收 1', disposition: 'in-scope' }] })
      assert.equal(readMaster({ specBase, parentId: p }).active.children.length, 0)
      const pDir = join(specBase, 'changes', p)
      writeFileSync(join(pDir, 'design.md'), '# 设计文档（Design）— 零子包父包\n\n正文。\n')
      writeParentQaReview(specBase, p)
      const acc0 = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc0.ok, false); assert.equal(acc0.reasons[0], 'joint_acceptance_report_missing')
      assert.match(acc0.message, /children: \[\]/, '零子包绑定模板必须输出 children: []（原渲染 children: null 照抄也过不了解析——死锁根因）')
      const master = readMaster({ specBase, parentId: p })
      writeFileSync(join(pDir, 'joint-acceptance-report.md'), jointReportMd(p, master.active.revision, master.active.digest, [{ childId: 'ghost', deliveryRoundId: 'r1-aabbccdd' }]))
      const acc1 = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc1.ok, false); assert.equal(acc1.reasons[0], 'joint_acceptance_report_mismatch', JSON.stringify(acc1.reasons))
      assert.match(acc1.message, /children_extra:ghost/, '零子包父包仍拒伪造子包条目')
      assert.equal(existsSync(join(pDir, 'joint-acceptance.json')), false)
      writeFileSync(join(pDir, 'joint-acceptance-report.md'), jointReportMd(p, master.active.revision, master.active.digest, []))
      const acc2 = await collectAndAcceptJoint({ specBase, cwd: specBase, parentId: p })
      assert.equal(acc2.ok, true, JSON.stringify(acc2))
      const j = JSON.parse(readFileSync(join(pDir, 'joint-acceptance.json'), 'utf8'))
      assert.equal(j.current.verdict.requiredChildren, 0); assert.equal(j.current.childDeliveries.length, 0)
      assert.deepEqual(j.current.acceptanceReportRefs.map((r) => r.path), [`changes/${p}/joint-acceptance-report.md`])
      const pre = verifyJointBeforeArchive({ specBase, parentId: p })
      assert.equal(pre.ok, true, JSON.stringify(pre.reasons || pre))
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('2027-01-01-master-child-delivered-gaps：非受管归档保留有效 execute QA 留档副本 / 无效登记预植件被清除', async () => {
  function stubPm() { return { unregistered: [], unregisterChange(cwd, name) { this.unregistered.push(name) }, archiveStepNamesForArchive() { return null } } }
  const specBase = tmpSpec()
  try {
    // (a) 有效 pass 登记：原字节复制到归档目录（覆盖预植伪造件）
    const dirA = '2026-12-15-plain-full-qa'
    const changeDirA = join(specBase, 'changes', dirA)
    mkdirSync(changeDirA, { recursive: true })
    writeFileSync(join(changeDirA, 'design.md'), '# design A\n')
    writeFileSync(join(changeDirA, 'execute-qa-review.json'), JSON.stringify({ specVerdict: 'pass', qualityVerdict: 'pass', forged: true }) + '\n')
    const runId = 'review-2026-12-15-010101'
    const rDir = join(specBase, '.runtime', 'stage-reviews', `execute-${runId}`)
    mkdirSync(rDir, { recursive: true })
    const review = {
      schemaVersion: 1, reviewType: 'acceptance', specVerdict: 'pass', qualityVerdict: 'pass',
      reviewedFiles: [`changes/${dirA}/design.md`], docHash: '0'.repeat(64), reviewerNotes: 'fixture',
    }
    const reviewText = JSON.stringify(review, null, 2) + '\n'
    writeFileSync(join(rDir, 'review.json'), reviewText)
    mkdirSync(join(specBase, '.runtime', 'state'), { recursive: true })
    writeFileSync(runtimeStatePath(join(specBase, '.runtime'), `current-stage-review-run-id-execute-${dirA}`), runId + '\n')
    const rA = await verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd: specBase, specBase, changeName: dirA, srcDir: changeDirA, destDir: join(specBase, 'changes', 'archive', dirA) })
    assert.equal(rA.protected, false)
    assert.equal(rA.moved, true)
    assert.equal(readFileSync(join(specBase, 'changes', 'archive', dirA, 'execute-qa-review.json'), 'utf8'), reviewText, '归档副本须为 runtime 评审原字节')
    // (b) 无有效 QA 登记：预植副本不得随包留存，目录无 execute-qa-review.json
    const dirB = '2026-12-15-plain-no-qa'
    const changeDirB = join(specBase, 'changes', dirB)
    mkdirSync(changeDirB, { recursive: true })
    writeFileSync(join(changeDirB, 'design.md'), '# design B\n')
    writeFileSync(join(changeDirB, 'execute-qa-review.json'), JSON.stringify({ specVerdict: 'pass', qualityVerdict: 'pass', forged: true }) + '\n')
    const rB = await verifyAndExecuteProtectedArchive({ pm: stubPm(), cwd: specBase, specBase, changeName: dirB, srcDir: changeDirB, destDir: join(specBase, 'changes', 'archive', dirB) })
    assert.equal(rB.moved, true)
    assert.equal(existsSync(join(specBase, 'changes', 'archive', dirB, 'execute-qa-review.json')), false, '无有效 QA 登记不得产出/留存留档副本')
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})
