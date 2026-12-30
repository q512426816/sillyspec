/**
 * master-stage-routing.test.mjs — C 完成门固定序/自动应用/双保险防误签（task-04）与路由（task-06 追加）
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, renameSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes, createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { makeRepo, initChange, seedStage, cleanup } from './_complete-step-harness.mjs'
import { ensureDeliveryPendingQuestion, consumeDeliveryAnswer } from '../src/run/complete.js'
import { submitApprovedPending, readMaster, approvalPathFor } from '../src/master-manifest.js'
import { applyApproved } from '../src/master-apply.js'

// D-024：CLI 子进程 stdin 非 TTY——按平台通路写一次性确认凭证（daemon 签发形态）供合法裁决消费；证据门语义归 test/confirm-evidence.test.mjs
async function writeGrantFor(cwd, specBase, changeName) {
  const ledgerPath = join(specBase, 'changes', changeName, 'delivery-boundary.json')
  if (!existsSync(ledgerPath)) return null
  const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
  const pq = ledger.pendingQuestion
  if (!pq) return null
  const token = `approve:${pq.questionId}:${pq.revision}:${String(pq.digest).slice(0, 8)}`
  const gdir = join(cwd, '.sillyspec', '.runtime', 'confirm-grants')
  mkdirSync(gdir, { recursive: true })
  writeFileSync(join(gdir, `${pq.questionId}-r${pq.revision}.json`), JSON.stringify({ questionId: pq.questionId, revision: pq.revision, digest: pq.digest, grantedAt: new Date(Date.parse(pq.createdAt) + 1000).toISOString(), match: token }), 'utf8')
  return token
}

import { issueChildDeliveryRound, inspectMaster, readChildOwnership } from '../src/master-status.js'
import { resolveCanonicalProjectIdentity, computeManifestDigest } from '../src/delivery-canonical.js'
import { runtimeStatePath } from '../src/runtime-paths.js'
import {
  runMasterApplyOnCompletion, runMasterAdmission, collectJointOnExecuteDone,
} from '../src/run/gates.js'
import { validateMasterSync } from '../src/stage-contract.js'
import { detectNextStep } from '../src/run/next.js'
import { writeJointReport, seedChildBrainstormCompleted } from './_master-test-helpers.mjs'

let seq = 0
function tmpSpec() { return mkdtempSync(join(tmpdir(), `master-rt-${randomBytes(4).toString('hex')}-`)) }
function nextParent() { seq++; return `2026-12-14-route-parent-${seq}` }
function manifestFor(project, parentId, revision, dirs) {
  const children = dirs.map((d, i) => ({ id: `c-${i + 1}`, dir: d, required: true, responsibility: `子包 ${i + 1}`, acceptanceRefs: [`i-${i + 1}`] }))
  const items = dirs.map((_, i) => ({ id: `i-${i + 1}`, sourceRef: `S-${i + 1}`, acceptance: `验收 ${i + 1}`, disposition: 'split-child', targetChildId: `c-${i + 1}` }))
  return { project, parentId, revision, items, children, dependencies: [], contracts: [] }
}
function approvalPayloadFor(project, parentId, revision, m, specBase) {
  const digest = computeManifestDigest(m)
  return {
    project, parentId, revision, digest, manifest: m,
    approval: { project, parentId, questionId: `dq-r${revision}-${digest.slice(0, 8)}`, revision, digest, answerRef: 'u-a' },
    expectedRevision: revision - 1, specBase,
  }
}
function sha256(p) { return createHash('sha256').update(readFileSync(p)).digest('hex') }

function writeQaReview(specBase, parentId, { generatedAt = '2099-01-01T00:00:00.000Z', masterRevision = null } = {}) {
  const pDir = join(specBase, 'changes', parentId)
  mkdirSync(pDir, { recursive: true })
  writeFileSync(join(pDir, 'design.md'), '# 设计文档\n')
  writeFileSync(join(pDir, 'regression-samples.md'), '# 样本\n')
  const runId = 'review-2026-12-15-020202'
  const rDir = join(specBase, '.runtime', 'stage-reviews', `execute-${runId}`)
  mkdirSync(rDir, { recursive: true })
  const review = {
    schemaVersion: 1, reviewType: 'acceptance', specVerdict: 'pass', qualityVerdict: 'pass',
    reviewedFiles: [`changes/${parentId}/design.md`, `changes/${parentId}/regression-samples.md`],
    docHash: '0'.repeat(64), generatedAt, reviewerNotes: 'fixture',
    ...(masterRevision != null ? { masterRevision } : {}),
  }
  const reviewPath = join(rDir, 'review.json')
  writeFileSync(reviewPath, JSON.stringify(review, null, 2) + '\n')
  const marker = runtimeStatePath(join(specBase, '.runtime'), `current-stage-review-run-id-execute-${parentId}`)
  mkdirSync(join(specBase, '.runtime', 'state'), { recursive: true })
  writeFileSync(marker, runId + '\n')
  return { reviewPath, review }
}

async function setupActive(specBase, parentId, project, dirs) {
  const m = manifestFor(project, parentId, 1, dirs)
  const a = approvalPayloadFor(project, parentId, 1, m, specBase)
  const sub = await submitApprovedPending(a)
  assert.equal(sub.ok, true, JSON.stringify(sub))
  const ap = await applyApproved(m, a.approval, 0, { specBase })
  assert.equal(ap.ok, true, JSON.stringify(ap.conflicts || ap))
  return { m, a }
}

function archiveLightweightChild(specBase, parentId, dir, childId, project) {
  const cd = join(specBase, 'changes', dir)
  writeFileSync(join(cd, 'flow-state.yaml'), 'tier: thin\nsubsteps:\n  artifacts: done\n  contract: done\n  acceptance: done\n  ledger: done\n  patch: done\n  review: done\n  probes: done\n  distill: done\n  archive: done\n  events: done\n')
  writeFileSync(join(cd, 'close-receipt.md'), '# 回执\n')
  writeFileSync(join(cd, 'change-patch.json'), JSON.stringify({ files: [] }) + '\n')
  const round = issueChildDeliveryRound({ childDir: cd, specBase, project, parentId, childId })
  mkdirSync(join(specBase, 'changes', 'archive'), { recursive: true })
  renameSync(cd, join(specBase, 'changes', 'archive', dir))
  return round
}

test('C-R1 完成门 C 自动应用：B 迁移后调 runMasterApplyOnCompletion 发布 active；缺回执 fail-closed', async () => {
  const specBase = tmpSpec()
  try {
    const project = resolveCanonicalProjectIdentity({ cwd: specBase, specBase })
    const parentId = nextParent()
    const m = manifestFor(project, parentId, 1, ['2026-12-15-child-a'])
    const a = approvalPayloadFor(project, parentId, 1, m, specBase)
    assert.equal((await submitApprovedPending(a)).ok, true)
    // 尚未应用：pending 在场、无子包目录；完成门 C 自动应用
    assert.equal(existsSync(join(specBase, 'changes', '2026-12-15-child-a')), false)
    const r = await runMasterApplyOnCompletion({ stageName: 'brainstorm', cwd: specBase, changeName: parentId, specBase })
    assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.applied, true); assert.equal(r.appliedNewRevision, true)
    assert.equal(existsSync(join(specBase, 'changes', '2026-12-15-child-a')), true)
    assert.equal(readMaster({ specBase, parentId }).active.revision, 1)
    assert.equal(readMaster({ specBase, parentId }).pending, null)
    // 已应用后重入零动作
    const r2 = await runMasterApplyOnCompletion({ stageName: 'plan', cwd: specBase, changeName: parentId, specBase })
    assert.equal(r2.ok, true); assert.equal(r2.applied, false)
    // 普通变更无 master/approvals → skipped 零干预
    const ordinary = await runMasterApplyOnCompletion({ stageName: 'brainstorm', cwd: specBase, changeName: '2026-12-15-ordinary', specBase })
    assert.equal(ordinary.ok, true); assert.equal(ordinary.skipped, true)
  } finally { rmSync(specBase, { recursive: true, force: true }) }
  // pending 缺匹配回执 → 阻断
  {
    const specBase = tmpSpec()
    try {
      const project = resolveCanonicalProjectIdentity({ cwd: specBase, specBase })
      const parentId = nextParent()
      const m = manifestFor(project, parentId, 1, ['2026-12-15-child-a'])
      const a = approvalPayloadFor(project, parentId, 1, m, specBase)
      assert.equal((await submitApprovedPending(a)).ok, true)
      unlinkSync(approvalPathFor(specBase, parentId, 1))
      const r = await runMasterApplyOnCompletion({ stageName: 'brainstorm', cwd: specBase, changeName: parentId, specBase })
      assert.equal(r.ok, false)
      assert.ok(['pending_without_approval', 'approval_receipt_missing'].includes(r.errorCode), r.errorCode)
      assert.equal(existsSync(join(specBase, 'changes', '2026-12-15-child-a')), false)
    } finally { rmSync(specBase, { recursive: true, force: true }) }
  }
})

test('C-R2 双保险防 r1 联验误签 r2：同调用标记/门内刚升版/QA 早于 active 均阻断；正常自动落盘联合验收', async () => {
  const specBase = tmpSpec()
  try {
    const project = resolveCanonicalProjectIdentity({ cwd: specBase, specBase })
    const parentId = nextParent()
    const dir = '2026-12-15-child-light'
    const { a } = await setupActive(specBase, parentId, project, [dir])
    const round = archiveLightweightChild(specBase, parentId, dir, 'c-1', project)
    const { reviewPath, review } = writeQaReview(specBase, parentId, { generatedAt: '2099-01-01T00:00:00.000Z' })
    // D-012@v1：结构化联验报告（绑定当前 active 与子包轮次）——父包 execute 期间的 agent 产物
    writeJointReport(specBase, parentId, { project })
    const active = readMaster({ specBase, parentId }).active
    // 守卫 (a)：同调用标记
    const blockedMark = await collectJointOnExecuteDone({ cwd: specBase, changeName: parentId, specBase, appliedNewRevision: false, ctx: { masterAppliedNewRevision: true } })
    assert.equal(blockedMark.ok, false); assert.equal(blockedMark.errorCode, 'master_applied_new_revision')
    const blockedMark2 = await collectJointOnExecuteDone({ cwd: specBase, changeName: parentId, specBase, appliedNewRevision: true })
    assert.equal(blockedMark2.ok, false); assert.equal(blockedMark2.errorCode, 'master_applied_new_revision')
    // 守卫 (b)：QA 时间早于 active.publishedAt
    writeFileSync(reviewPath, JSON.stringify({ ...review, generatedAt: '2000-01-01T00:00:00.000Z' }, null, 2) + '\n')
    const blockedOld = await collectJointOnExecuteDone({ cwd: specBase, changeName: parentId, specBase })
    assert.equal(blockedOld.ok, false); assert.equal(blockedOld.errorCode, 'parent_qa_older_than_active')
    // 显式绑定 revision 失配
    writeFileSync(reviewPath, JSON.stringify({ ...review, generatedAt: '2099-01-01T00:00:00.000Z', masterRevision: 2 }, null, 2) + '\n')
    const blockedBind = await collectJointOnExecuteDone({ cwd: specBase, changeName: parentId, specBase })
    assert.equal(blockedBind.ok, false); assert.equal(blockedBind.errorCode, 'review_binds_other_revision')
    // 正常路径：自动 collectAndAcceptJoint 落盘 joint-acceptance.json
    writeFileSync(reviewPath, JSON.stringify({ ...review, generatedAt: '2099-01-01T00:00:00.000Z', masterRevision: 1 }, null, 2) + '\n')
    const acc = await collectJointOnExecuteDone({ cwd: specBase, changeName: parentId, specBase })
    assert.equal(acc.ok, true, JSON.stringify(acc))
    assert.equal(acc.verdict, 'accepted')
    assert.equal(existsSync(join(specBase, 'changes', parentId, 'joint-acceptance.json')), true)
    const joint = JSON.parse(readFileSync(join(specBase, 'changes', parentId, 'joint-acceptance.json'), 'utf8'))
    assert.equal(joint.current.revision, active.revision)
    assert.equal(joint.current.childDeliveries[0].deliveryRoundId, round.deliveryRoundId)
    // 修订 r2 获批 pending 存在时不得以旧版联验
    const m2 = manifestFor(project, parentId, 2, [dir, '2026-12-15-child-b'])
    const a2 = approvalPayloadFor(project, parentId, 2, m2, specBase)
    assert.equal((await submitApprovedPending(a2)).ok, true)
    const blockedPending = await collectJointOnExecuteDone({ cwd: specBase, changeName: parentId, specBase })
    assert.equal(blockedPending.ok, false)
    assert.ok(['pending_revision_unconfirmed'].includes(blockedPending.errorCode) || /pending/.test(blockedPending.errorCode))
    // 同次 C 自动应用 r2 后（gates 第③步返回 appliedNewRevision=true）必须阻断旧 QA 盖章 r2
    const applyRes = await runMasterApplyOnCompletion({ stageName: 'plan', cwd: specBase, changeName: parentId, specBase })
    assert.equal(applyRes.ok, true, JSON.stringify(applyRes)); assert.equal(applyRes.appliedNewRevision, true)
    const blockedR2 = await collectJointOnExecuteDone({ cwd: specBase, changeName: parentId, specBase, appliedNewRevision: applyRes.appliedNewRevision })
    assert.equal(blockedR2.ok, false); assert.equal(blockedR2.errorCode, 'master_applied_new_revision')
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-R3 只读 master validator：普通变更零干预；active/pending 回执申请前/写后条件与子包归属 fail-closed', async () => {
  const specBase = tmpSpec()
  try {
    // 普通变更（无 master/approvals/ownership）→ ok 零干预
    mkdirSync(join(specBase, 'changes', '2026-12-15-plain'), { recursive: true })
    const plain = validateMasterSync(specBase, '2026-12-15-plain', { specRoot: specBase })
    assert.equal(plain.ok, true, JSON.stringify(plain))
    const project = resolveCanonicalProjectIdentity({ cwd: specBase, specBase })
    const parentId = nextParent()
    const dir = '2026-12-15-child-a'
    const m = manifestFor(project, parentId, 1, [dir])
    const a = approvalPayloadFor(project, parentId, 1, m, specBase)
    assert.equal((await submitApprovedPending(a)).ok, true)
    // 申请前：pending + 匹配回执 → ok
    const pendOk = validateMasterSync(specBase, parentId, { specRoot: specBase })
    assert.equal(pendOk.ok, true, JSON.stringify(pendOk))
    // 申请前：pending 缺回执 → 错误
    unlinkSync(approvalPathFor(specBase, parentId, 1))
    const pendMissing = validateMasterSync(specBase, parentId, { specRoot: specBase })
    assert.equal(pendMissing.ok, false)
    assert.ok(pendMissing.errors.some((e) => /pending_without_approval|pending_receipt/.test(e)))
    // 恢复回执并应用
    assert.equal((await submitApprovedPending(a)).ok, true)
    assert.equal((await applyApproved(m, a.approval, 0, { specBase })).ok, true)
    const activeOk = validateMasterSync(specBase, parentId, { specRoot: specBase })
    assert.equal(activeOk.ok, true, JSON.stringify(activeOk))
    // 子包归属校验：active 包含子包 → ok
    const childOk = validateMasterSync(specBase, dir, { specRoot: specBase })
    assert.equal(childOk.ok, true, JSON.stringify(childOk))
    // 写后条件：active 回执缺失 → 错误
    unlinkSync(approvalPathFor(specBase, parentId, 1))
    const activeMissing = validateMasterSync(specBase, parentId, { specRoot: specBase })
    assert.equal(activeMissing.ok, false)
    assert.ok(activeMissing.errors.some((e) => /active_without_approval|active_receipt/.test(e)))
    // 子包归属指向不存在父包 active 成员 → 子包校验错误
    const fakeDir = join(specBase, 'changes', '2026-12-15-orphan-child')
    mkdirSync(fakeDir, { recursive: true })
    writeFileSync(join(fakeDir, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project, parentId, childId: 'c-404', publishedRevision: 1, roundSeq: 0, deliveryRoundId: null, roundState: 'pending', deliveredAt: null, invalidatedAt: null }))
    const orphan = validateMasterSync(specBase, '2026-12-15-orphan-child', { specRoot: specBase })
    assert.equal(orphan.ok, false)
    assert.ok(orphan.errors.some((e) => /master_child_not_in_active/.test(e)))
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-R4 runMasterAdmission 识别父子/冻结与普通零干预', async () => {
  const specBase = tmpSpec()
  try {
    const plain = await runMasterAdmission({ cwd: specBase, changeName: '2026-12-15-plain', specBase, action: 'child-step', phase: 'execute' })
    assert.equal(plain.managed, false); assert.equal(plain.allowed, true)
    const project = resolveCanonicalProjectIdentity({ cwd: specBase, specBase })
    const parentId = nextParent()
    const dir = '2026-12-15-child-a'
    await setupActive(specBase, parentId, project, [dir])
    const parentAdm = await runMasterAdmission({ cwd: specBase, changeName: parentId, specBase, action: 'parent-step', phase: 'plan' })
    assert.equal(parentAdm.managed, true); assert.equal(parentAdm.allowed, true, JSON.stringify(parentAdm))
    // Wave 9 / D-017@v1：受管骨架子包未完成 brainstorm → run 入口准入写前同源阻断
    const childAdm0 = await runMasterAdmission({ cwd: specBase, changeName: dir, specBase, action: 'child-step', phase: 'execute' })
    assert.equal(childAdm0.managed, true); assert.equal(childAdm0.allowed, false)
    assert.ok(childAdm0.reasons.includes(`child_brainstorm_incomplete:${dir}`), JSON.stringify(childAdm0.reasons))
    await seedChildBrainstormCompleted(specBase, dir)
    const childAdm = await runMasterAdmission({ cwd: specBase, changeName: dir, specBase, action: 'child-step', phase: 'execute' })
    assert.equal(childAdm.managed, true); assert.equal(childAdm.allowed, true, JSON.stringify(childAdm))
    // 冻结命中子包 c-1
    writeFileSync(join(specBase, 'changes', parentId, 'delivery-boundary.json'), JSON.stringify({
      schemaVersion: 1, mode: 'split-approved', handoff: null,
      reassessment: { status: 'pending_review', targetRevision: 2, affectedIds: [], affectedChildIds: ['c-1'], affectedContracts: [] },
    }))
    const blocked = await runMasterAdmission({ cwd: specBase, changeName: dir, specBase, action: 'child-step', phase: 'plan' })
    assert.equal(blocked.managed, true); assert.equal(blocked.allowed, false)
    assert.ok(blocked.reasons.some((r) => r.startsWith('delivery_freeze:')))
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

test('C-R5 父包 plan 后 next 指向子包 brainstorm 不自动进父 execute；父 execute 准入要求子包交付', async () => {
  const specBase = tmpSpec()
  try {
    const project = resolveCanonicalProjectIdentity({ cwd: specBase, specBase })
    const parentId = nextParent()
    const dirs = ['2026-12-15-child-a', '2026-12-15-child-b']
    await setupActive(specBase, parentId, project, dirs)
    // 父包 plan 完成产物在场（父包自身 plan.md），子包仍为骨架
    writeFileSync(join(specBase, 'changes', parentId, 'plan.md'), '# Plan\n\n- [x] task-01\n')
    const n = detectNextStep({ cwd: specBase, specDir: specBase })
    assert.match(n.state, /MASTER 父包/)
    assert.match(n.next, /run brainstorm --change 2026-12-15-child-a/)
    assert.match(n.next, /不自动进入父包 execute/)
    assert.ok(Array.isArray(n.detailLines) && n.detailLines.length === 2)
    // 父包 execute 准入：必需子包未交付 → blocked 并列子包/缺件
    const adm = await runMasterAdmission({ cwd: specBase, changeName: parentId, specBase, action: 'parent-execute', phase: 'execute' })
    assert.equal(adm.managed, true); assert.equal(adm.allowed, false)
    assert.ok(adm.reasons.some((r) => r.startsWith('required_child_not_delivered:')))
    assert.match(adm.next, /子包/)
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

const CLI_SELF = fileURLToPath(new URL('../src/index.js', import.meta.url))
function runCliReal(cwd, args) {
  const r = spawnSync(process.execPath, [CLI_SELF, '--dir', cwd, ...args], { cwd, encoding: 'utf8', timeout: 120000, env: { ...process.env, SILLYSPEC_SESSION_ID: 'c-test-cli' } })
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
}
function cliDesignMd() {
  return '---\nauthor: tester\ncreated_at: 2026-12-15 00:00:00\nscale: small\n---\n# 设计文档（Design）— 测试父包\n\n## 背景\n集成验证。\n\n## 设计目标\n验证 CLI 建包。\n\n## 非目标\n无。\n\n## 拆分判断\n独立交付。\n\n## 总体方案\nB→C 交接。\n\n## 文件变更清单\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 新增 | NEW:docs/a.md | 占位 |\n\n## 接口定义\n无接口变更。\n\n## 生命周期契约表\n不适用：生命周期契约不涉及。\n\n## 数据模型\n无 schema 变更。\n\n## 测试 seam 约定\n不涉及测试 seam。\n\n## 兼容策略（brownfield 必填）\n普通单变更不变。\n\n## 风险登记\n| 编号 | 风险 | 等级 | 应对策略 |\n|---|---|---|---|\n| R-01 | 风险 | P1 | 接受 |\n\n## 决策追踪\n| 决策 | 覆盖点 | 状态 |\n|---|---|---|\n\n## 自审\n- [x] 自审通过\n'
}
function cliProposal(prefix, extra = false) {
  const items = [{ id: 'i-a0', sourceRef: 'A0', acceptance: 'A0 独立验收', disposition: 'split-child', targetChildId: 'c-a' }]
  const children = [{ id: 'c-a', dir: `${prefix}-child-a`, required: true, responsibility: '交付 A', acceptanceRefs: ['i-a0'] }]
  const sourceRefs = [{ id: 'A0', text: '独立交付一' }]
  if (extra) {
    items.push({ id: 'i-b0', sourceRef: 'B0', acceptance: 'B0 独立验收', disposition: 'split-child', targetChildId: 'c-b' })
    children.push({ id: 'c-b', dir: `${prefix}-child-b`, required: true, responsibility: '交付 B', acceptanceRefs: ['i-b0'] })
    sourceRefs.push({ id: 'B0', text: '独立交付二' })
  }
  return { schemaVersion: 1, mode: 'split-proposal', sourceRefs, items, children, dependencies: [], contracts: [] }
}
function writeCliArtifacts(cd, cn) {
  writeFileSync(join(cd, 'proposal.md'), `---\nauthor: tester\ncreated_at: 2026-12-15 00:00:00\n---\n# 提案书（Proposal）— ${cn}\n\n## 动机\n集成验证\n\n## 关键问题\n无\n\n## 变更范围\n验证\n\n## 不在范围内（显式清单）\n- 无\n\n## 成功标准（可验证）\n- 自动建包成功\n`)
  writeFileSync(join(cd, 'requirements.md'), `---\nauthor: tester\ncreated_at: 2026-12-15 00:00:00\n---\n# 需求规格（Requirements）— ${cn}\n\n## 角色\n| 角色 | 说明 |\n|---|---|\n| 测试 | 验证 |\n\n## 功能需求\n\n### FR-01: 自动建包\nGiven 前提\nWhen 运行\nThen 自动建包\n\n## 非功能需求\n- 兼容性：不变\n`)
  writeFileSync(join(cd, 'tasks.md'), `---\nauthor: tester\ncreated_at: 2026-12-15 00:00:00\n---\n# 任务清单（Tasks）— ${cn}\n\n- [x] task-01: 验证\n`)
  writeFileSync(join(cd, 'decisions.md'), `---\nauthor: tester\ncreated_at: 2026-12-15 00:00:00\n---\n# 决策记录（Decisions）\n\n## D-001@v1: 拆分\n- type: scope\n- priority: P0\n- status: accepted\n- source: user\n- question: 是否拆分\n- answer: 是\n`)
  writeFileSync(join(cd, 'design.md'), cliDesignMd())
}

test('C-CLI-1 真实 CLI：多独立交付→专属确认→C pending 回执→brainstorm 完成门自动建包 active；拒拆零建包；复杂单变更零 MASTER', async () => {
  try {
    // 正例：审批→回执→完成门固定序 C 自动建包
    {
      const { cwd, specBase } = makeRepo('ccli-build-')
      const cn = '2026-12-15-ccli-build-parent'
      const prefix = '2026-12-15-ccli'
      const pm = await initChange(cwd, specBase, cn)
      runCliReal(cwd, ['run', 'brainstorm', '--change', cn])
      const prog = await pm.read(cwd, cn)
      const names = prog.stages.brainstorm.steps.map((s) => s.name)
      await seedStage(pm, cwd, cn, 'brainstorm', [
        { name: names[0], status: 'completed', completedAt: '2026/12/15 00:00:00' },
        { name: names[1], status: 'completed', completedAt: '2026/12/15 00:00:00' },
        { name: names[2], status: 'waiting', waitReason: '确认拆分', waitRound: 1 },
        ...names.slice(3).map((n) => ({ name: n, status: 'pending' })),
      ])
      const cd = join(specBase, 'changes', cn)
      mkdirSync(cd, { recursive: true })
      writeFileSync(join(cd, 'delivery-proposal.json'), JSON.stringify(cliProposal(prefix, true), null, 2))
      writeCliArtifacts(cd, cn)
      let r = runCliReal(cwd, ['run', 'brainstorm', '--continue', '--answer', '确认拆分', '--change', cn])
      // D-024：首次消费因无真实回复证据被拒（CLI 子进程非 TTY、无凭证）→ 按平台通路写一次性凭证后再消费
      assert.notEqual(r.status, 0, '无证据裁决被拒（confirm_evidence_missing）')
      await writeGrantFor(cwd, specBase, cn)
      r = runCliReal(cwd, ['run', 'brainstorm', '--continue', '--answer', '确认拆分', '--change', cn])
      assert.equal(r.status, 0, r.out.slice(-400))
      assert.equal(existsSync(join(cd, 'master.json')), true, 'B approve 后 C 已登记 pending')
      assert.equal(existsSync(join(cd, 'approvals', 'r1.json')), true, '独立批准回执在场')
      const prog2 = await pm.read(cwd, cn)
      const allNames = prog2.stages.brainstorm.steps.map((s) => s.name)
      await seedStage(pm, cwd, cn, 'brainstorm', allNames.map((n, i) => i < allNames.length - 1 ? { name: n, status: 'completed', completedAt: '2026/12/15 00:00:00' } : { name: n, status: 'pending' }))
      r = runCliReal(cwd, ['run', 'brainstorm', '--done', '--output', '完成', '--change', cn])
      assert.equal(r.status, 0, r.out.slice(-600))
      const master = readMaster({ specBase, parentId: cn })
      assert.equal(master.active.revision, 1); assert.equal(master.pending, null)
      assert.equal(existsSync(join(specBase, 'changes', `${prefix}-child-a`)), true)
      assert.equal(existsSync(join(specBase, 'changes', `${prefix}-child-b`)), true)
      const parentMaster = readFileSync(join(cd, 'MASTER.md'), 'utf8')
      assert.match(parentMaster, /^master_schema:\s*v1$/m)
    }
    // 拒拆：真实 CLI 回答「不拆」零 master/回执/子包
    {
      const { cwd, specBase } = makeRepo('ccli-reject-')
      const cn = '2026-12-15-ccli-reject-parent'
      const pm = await initChange(cwd, specBase, cn)
      runCliReal(cwd, ['run', 'brainstorm', '--change', cn])
      const prog = await pm.read(cwd, cn)
      const names = prog.stages.brainstorm.steps.map((s) => s.name)
      await seedStage(pm, cwd, cn, 'brainstorm', [
        { name: names[0], status: 'completed', completedAt: '2026/12/15 00:00:00' },
        { name: names[1], status: 'completed', completedAt: '2026/12/15 00:00:00' },
        { name: names[2], status: 'waiting', waitReason: '确认拆分', waitRound: 1 },
        ...names.slice(3).map((n) => ({ name: n, status: 'pending' })),
      ])
      const cd = join(specBase, 'changes', cn)
      mkdirSync(cd, { recursive: true })
      writeFileSync(join(cd, 'delivery-proposal.json'), JSON.stringify(cliProposal('2026-12-15-ccli-r', true), null, 2))
      writeCliArtifacts(cd, cn)
      await writeGrantFor(cwd, specBase, cn)
      let rr = runCliReal(cwd, ['run', 'brainstorm', '--continue', '--answer', '不拆', '--change', cn])
      assert.notEqual(rr.status, 0, '拒拆同样须真实用户回复证据')
      await writeGrantFor(cwd, specBase, cn)
      rr = runCliReal(cwd, ['run', 'brainstorm', '--continue', '--answer', '不拆', '--change', cn])
      assert.equal(rr.status, 0, rr.out.slice(-400))
      assert.equal(existsSync(join(cd, 'master.json')), false)
      assert.equal(existsSync(join(cd, 'approvals')), false)
      assert.equal(existsSync(join(specBase, 'changes', '2026-12-15-ccli-r-child-a')), false)
    }
    // 复杂单变更：多条成功标准不触发 MASTER/额外确认
    {
      const { cwd, specBase } = makeRepo('ccli-single-')
      mkdirSync(specBase, { recursive: true })
      writeFileSync(join(specBase, 'local.yaml'), 'project: ccli-single\n')
      const cn = '2026-12-15-ccli-single'
      const r = runCliReal(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--input', '复杂单变更统一交付验证；多模块多角色多页面统一一个工程目标\n\n成功标准：\n- 标准一\n- 标准二\n- 标准三', '--no-prestage'])
      assert.equal(r.status, 0, r.out.slice(-400))
      const cd = join(specBase, 'changes', cn)
      assert.equal(existsSync(join(cd, 'delivery-proposal.json')), false)
      assert.equal(existsSync(join(cd, 'MASTER.md')), false)
      assert.equal(existsSync(join(cd, 'master.json')), false)
    }
  } finally { cleanup() }
})

test('C-CLI-2 真实 CLI D-015 旧批准恢复：C 旧 pending 发布 active 保留 r2 草案问题，重答 r2 增量发布 active', async () => {
  try {
    const { cwd, specBase } = makeRepo('ccli-d015-')
    const cn = '2026-12-15-ccli-d015-parent'
    const prefix = '2026-12-15-ccli-d015'
    const pm = await initChange(cwd, specBase, cn)
    const cd = join(specBase, 'changes', cn)
    mkdirSync(cd, { recursive: true })
    writeFileSync(join(cd, 'delivery-proposal.json'), JSON.stringify(cliProposal(prefix, false), null, 2))
    await ensureDeliveryPendingQuestion({ stageName: 'brainstorm', stepName: 's', changeName: cn, specBase, cwd })
    const absentUrl = pathToFileURL(join(specBase, 'absent-master.js'))
    const prevLog = console.log
    console.log = () => {}
    let a1
    try {
      a1 = await consumeDeliveryAnswer({ stageName: 'brainstorm', stepName: 's', changeName: cn, specBase, cwd, answer: '确认拆分', moduleUrl: absentUrl, isTTY: true })
    } finally { console.log = prevLog }
    assert.equal(a1.blocked, false)
    let L = JSON.parse(readFileSync(join(cd, 'delivery-boundary.json'), 'utf8'))
    assert.equal(L.handoff.status, 'pending_c_apply')
    assert.equal(existsSync(join(cd, 'master.json')), false, '无 C 时不产生 master')
    // r2 草案问题（真实 CLI wait 挂起）
    writeFileSync(join(cd, 'delivery-proposal.json'), JSON.stringify(cliProposal(prefix, true), null, 2))
    await seedStage(pm, cwd, cn, 'execute', [{ name: '确认交付范围', status: 'pending', requiresWait: true }])
    let r = runCliReal(cwd, ['run', 'execute', '--wait', '--reason', '确认交付修订', '--change', cn])
    assert.equal(r.status, 0, r.out.slice(-500))
    L = JSON.parse(readFileSync(join(cd, 'delivery-boundary.json'), 'utf8'))
    const pq = L.pendingQuestion
    assert.equal(pq.kind, 'delivery-reassessment'); assert.equal(pq.revision, 2)
    const token = `approve:${pq.questionId}:${pq.revision}:${pq.digest.slice(0, 8)}`
    // 首次接入 C：C 侧已有旧 r1 pending + 回执（模拟 B 已交接旧批准）
    const sub = await submitApprovedPending({ project: L.project, parentId: cn, revision: 1, digest: L.handoff.digest, manifest: L.handoff.pendingManifest, approval: L.handoff.pendingApproval, expectedRevision: 0, specBase })
    assert.equal(sub.ok, true, JSON.stringify(sub))
    await writeGrantFor(cwd, specBase, cn)
    await writeGrantFor(cwd, specBase, cn)
    r = runCliReal(cwd, ['run', 'execute', '--continue', '--answer', token, '--change', cn])
    assert.notEqual(r.status, 0, '旧版 pending 时新修订确认被阻断')
    let master = readMaster({ specBase, parentId: cn })
    assert.equal(master.active.revision, 1, '旧批准 r1 已自动发布 active'); assert.equal(master.pending, null)
    assert.equal(existsSync(join(specBase, 'changes', `${prefix}-child-a`)), true)
    assert.equal(existsSync(join(specBase, 'changes', `${prefix}-child-b`)), false)
    L = JSON.parse(readFileSync(join(cd, 'delivery-boundary.json'), 'utf8'))
    assert.equal(L.pendingQuestion?.questionId, pq.questionId, 'r2 待确认问题保留')
    assert.equal(L.decisions.some((d) => d.outcome === 'approved' && d.revision === 2), false, '不自动批准 r2')
    // 重答 r2：独立确认 → 增量发布 active r2（首次消费被阻断未焚毁 grant；重写幂等）
    await writeGrantFor(cwd, specBase, cn)
    // 重答 r2：独立确认 → 增量发布 active r2（首次消费被阻断未焚毁 grant；重写幂等）
    await writeGrantFor(cwd, specBase, cn)
    // 重答 r2：独立确认 → 增量发布 active r2
    r = runCliReal(cwd, ['run', 'execute', '--continue', '--answer', token, '--change', cn])
    assert.equal(r.status, 0, r.out.slice(-600))
    master = readMaster({ specBase, parentId: cn })
    assert.equal(master.active.revision, 2); assert.equal(master.pending, null)
    assert.equal(existsSync(join(specBase, 'changes', `${prefix}-child-b`)), true)
    const ownA = JSON.parse(readFileSync(join(specBase, 'changes', `${prefix}-child-a`, 'master-ownership.json'), 'utf8'))
    assert.equal(ownA.publishedRevision, 1)
    L = JSON.parse(readFileSync(join(cd, 'delivery-boundary.json'), 'utf8'))
    assert.equal(L.baseline.revision, 2); assert.equal(L.pendingQuestion, null)
  } finally { cleanup() }
})
