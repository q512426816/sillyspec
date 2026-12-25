/**
 * r6（2026-12-19 P0 返修 / D-028@v1 / FR-14）：父包归档硬门——存在受管集成交付事实的 MASTER 须「当前交付全部处置」方可归档。
 * 真实临时 git 仓 + 真实 CLI（harness 父包链）：入口 verifyJointBeforeArchive / 准入 checkAdmission / run archive / 终写守卫与自愈 /
 * 旁路 change-delete 同源；waive-delivery 正式放弃审批正反例；历史 MASTER 与普通变更零约束；多仓部分合入。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, renameSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { makeTempRepo, buildParentViaRealCli, deliverChildLightweight, deliverChildFull, seedParentExecute, writeJointReport, parentExecuteDone, driveArchive, openPm, cleanupRepo, cli, git, writeChildCode, runSmokeEvidence } from './_master-e2e-harness.mjs'
import { verifyJointBeforeArchive, checkAdmission, inspectMaster } from '../src/master-status.js'
import { verifyDeliveriesDisposed, assessBranchDelivery, pendingKeyOf, loadMasterBranch, writeMasterBranch } from '../src/master-branch-ops.js'
import { verifyAndExecuteProtectedArchive, closeSingleQuickLinkedChange } from '../src/run/complete-handlers.js'
import { readFlowState } from '../src/flow.js'
import { DESIGN_QUESTIONS } from '../src/flow-draft.js'

const PARENT = '2026-12-19-gate-parent', PREFIX = '2026-12-19-gate'
const BR = `sillyspec/master/${PARENT}`
const sha256 = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const ledgerPath = (repo) => join(repo.specBase, 'changes', PARENT, 'master-branch.json')

const gsp = (cwd, args, { env = process.env, input = undefined } = {}) => { const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env, ...(input === undefined ? {} : { input }) }); if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`); return r.stdout.trim() }
/** 在集成分支上基于 parent 造一个交付提交（对象库造，不动主仓检出）。 */
function commitOnIntegration(repo, parent, content, message) {
  const idx = join(repo.cwd, '.git', 'r6-gate-idx')
  const env = { ...process.env, GIT_INDEX_FILE: idx }
  try {
    gsp(repo.cwd, ['read-tree', parent], { env })
    const blob = gsp(repo.cwd, ['hash-object', '-w', '--stdin'], { input: content })
    gsp(repo.cwd, ['update-index', '--add', '--cacheinfo', `100644,${blob},deliver.txt`], { env })
    const tree = gsp(repo.cwd, ['write-tree'], { env })
    const c = gsp(repo.cwd, ['commit-tree', tree, '-p', parent], { input: message })
    gsp(repo.cwd, ['update-ref', `refs/heads/${BR}`, c, parent])
    return c
  } finally { try { rmSync(idx, { force: true }) } catch { /* ignore */ } }
}
/** 在 harness 父包上预置集成分支账本 + 真实集成分支（含一轮未合入交付提交 X）。 */
function seedIntegrationBranch(repo, own) {
  const head = git(repo.cwd, ['rev-parse', 'HEAD'])
  git(repo.cwd, ['branch', BR, head])
  const X = commitOnIntegration(repo, head, 'delivered-r1\n', 'deliver r1')
  mkdirSync(join(repo.specBase, 'changes', PARENT), { recursive: true })
  writeFileSync(ledgerPath(repo), JSON.stringify({
    schemaVersion: 1, parent: PARENT,
    branches: [{
      repo: 'main', name: BR, base: head, tip: X, createdAt: 'x', ownershipConfigKey: `branch.${BR}.sillyspec-master-parent`,
      baseBindings: [], baseHistory: [], baseOrphaned: false,
      integrated: [{ childId: own.childId, deliveryRoundId: own.deliveryRoundId, repo: 'main', commit: X, at: 'x' }],
      revertedChild: [], lastMerge: null,
    }], lastJoint: null,
  }, null, 2))
  return { head, X }
}

async function pendingParent() {
  const repo = makeTempRepo('r6-gate-')
  const built = await buildParentViaRealCli(repo, { parent: PARENT, prefix: PREFIX, twoChildren: false })
  const child = built.childDirs[0]
  const own = await deliverChildLightweight(repo, child)
  const { head, X } = seedIntegrationBranch(repo, own)
  const pm = built.pm
  await seedParentExecute(repo, pm, PARENT)
  writeJointReport(repo, PARENT)
  return { repo, pm, own, child, head, X }
}

test('r6 task-31 归档硬门：pending 阻断（入口/准入/run archive/终写守卫/自愈同原因码）；parent-close 仅提示；merge-to-main 后放行', async () => {
  const { repo, pm, own, X, head } = await pendingParent()
  try {
    const done = parentExecuteDone(repo, PARENT)
    assert.equal(done.status, 0, done.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 5).join(' | '))
    assert.ok(/未处置|delivery_pending/.test(done.out), `完成门仅 advisory 提示（实际输出片段：${done.out.split('\n').filter((l) => /未处置|delivery/.test(l)).slice(0, 3).join(' || ') || '无提示'}）`)
    const expected = `delivery_pending:main:${own.childId}@${own.deliveryRoundId}`
    // 入口
    const v = verifyJointBeforeArchive({ specBase: repo.specBase, parentId: PARENT, changeDir: join(repo.specBase, 'changes', PARENT) })
    assert.equal(v.ok, false); assert.ok(v.reasons.includes(expected), JSON.stringify(v.reasons))
    assert.deepEqual(v.reasons.filter((r) => r.startsWith('delivery_')), [expected], '其余联验/QA/证据门不受影响')
    // 准入：archive 阻断同原因码；parent-close 仅提示
    const summary = inspectMaster(PARENT, null, { specBase: repo.specBase, cwd: repo.cwd })
    const adm = checkAdmission(summary, 'archive', { specBase: repo.specBase })
    assert.equal(adm.allowed, false); assert.ok(adm.reasons.includes(expected), JSON.stringify(adm.reasons))
    const admClose = checkAdmission(summary, 'parent-close', { specBase: repo.specBase })
    assert.equal(admClose.allowed, true, '联验必须先于合入：parent-close 不阻断——' + JSON.stringify(admClose.reasons))
    assert.ok(/未处置|合入|waive/.test(admClose.next), 'parent-close 给出提示：' + admClose.next)
    // 真实 run archive：渲染准入即拒
    const arch = cli(repo.cwd, ['run', 'archive', '--change', PARENT])
    assert.equal(arch.status, 1); assert.ok(arch.out.includes('delivery_pending'), arch.out.slice(-600))
    assert.ok(!existsSync(join(repo.specBase, 'changes', 'archive', PARENT)), '目录未移动')
    // 终写守卫同源（锁内 rename 前重验）
    const srcDir = join(repo.specBase, 'changes', PARENT), destDir = join(repo.specBase, 'changes', 'archive', PARENT)
    await assert.rejects(
      () => verifyAndExecuteProtectedArchive({ pm, cwd: repo.cwd, specBase: repo.specBase, changeName: PARENT, srcDir, destDir }),
      (e) => Array.isArray(e.reasons) && e.reasons.some((r) => r === `archive_guard:${expected}`),
      '终写守卫 reasons 含 archive_guard:delivery_pending',
    )
    assert.ok(existsSync(srcDir), '终写守卫拒绝：目录零移动')
    // 自愈路径同源：模拟「目录已在 archive/」（已搬未注销）→ 补注销被同一门拒绝
    renameSync(srcDir, destDir)
    await assert.rejects(
      () => verifyAndExecuteProtectedArchive({ pm, cwd: repo.cwd, specBase: repo.specBase, changeName: PARENT, srcDir: destDir, destDir, archivedDir: destDir, selfHeal: true }),
      (e) => Array.isArray(e.reasons) && e.reasons.some((r) => /archive_guard:delivery_pending/.test(r)),
    )
    renameSync(destDir, srcDir)
    // 合入后放行：模拟同 SHA 合入事实（main ff 到 X + 账本 mergeHistory/lastSuccessfulMerge）——判定源 fully_merged → 硬门放行
    // （r7 起本 harness 形态亦可走真实 merge-to-main CLI——见下方「r7 真实闭环」用例；此处保留模拟路径以隔离硬门本体语义）
    const defBr = git(repo.cwd, ['symbolic-ref', '--short', 'HEAD'])
    git(repo.cwd, ['update-ref', `refs/heads/${defBr}`, X, git(repo.cwd, ['rev-parse', 'HEAD'])])
    const facts = { commit: X, at: 't', defBranch: defBr, defHeadBefore: head, targetTip: X, rounds: [{ childId: own.childId, deliveryRoundId: own.deliveryRoundId, commit: X }], priorRoundsCount: 0 }
    const mb = loadMasterBranch(join(repo.specBase, 'changes', PARENT), PARENT)
    mb.branches[0].lastMerge = { status: 'merged', ...facts }; mb.branches[0].lastSuccessfulMerge = facts; mb.branches[0].mergeHistory = [facts]
    writeMasterBranch(join(repo.specBase, 'changes', PARENT), mb)
    const a2 = assessBranchDelivery({ repoRoot: repo.cwd, specBase: repo.specBase, rec: mb.branches[0] })
    assert.equal(a2.state, 'fully_merged', '合入事实后当前交付 fully_merged')
    const v2 = verifyJointBeforeArchive({ specBase: repo.specBase, parentId: PARENT, changeDir: join(repo.specBase, 'changes', PARENT) })
    assert.ok(!v2.reasons.some((r) => r.startsWith('delivery_')), '交付门已放行：' + JSON.stringify(v2.reasons))
    assert.equal(v2.ok, true, '合入后归档入口整体放行：' + JSON.stringify(v2.reasons))
    const adm2 = checkAdmission(inspectMaster(PARENT, null, { specBase: repo.specBase, cwd: repo.cwd }), 'archive', { specBase: repo.specBase })
    assert.equal(adm2.allowed, true, '准入放行：' + JSON.stringify(adm2.reasons))
    const drv = driveArchive(repo, PARENT)
    assert.equal(drv.ok, true, '合入后真实归档成功：' + drv.out.slice(-600))
    assert.ok(existsSync(join(repo.specBase, 'changes', 'archive', PARENT, 'master-branch.json')), '账本随目录归档留存')
    assert.ok(X)
  } finally { cleanupRepo(repo) }
})

test('r6 task-31 waive-delivery 正反例：审批缺失/目录外/decision 不符/pending 漂移均零写拒绝；有效 → 放行并可归档；--revoke；旧审批不授权新轮次', async () => {
  const { repo, pm, own, X } = await pendingParent()
  try {
    parentExecuteDone(repo, PARENT)
    const pdir = join(repo.specBase, 'changes', PARENT)
    const pending = assessBranchDelivery({ repoRoot: repo.cwd, specBase: repo.specBase, rec: loadMasterBranch(pdir, PARENT).branches[0] }).pending
    const key = pendingKeyOf(pending)
    assert.equal(pending.length, 1)
    const project = JSON.parse(readFileSync(join(pdir, 'master.json'), 'utf8')).project
    const appr = (over = {}) => JSON.stringify({ decision: 'waive_delivery', project, parentId: PARENT, repo: 'main', approver: 'user', pending: pending.map((r) => ({ childId: r.childId, deliveryRoundId: r.deliveryRoundId, commit: r.commit })), ...over })
    const waive = (args) => cli(repo.cwd, ['master', 'branch', 'waive-delivery', '--change', PARENT, '--repo', 'main', '--reason', '放弃 r1', '--json', ...args])
    const noWrite = () => assert.equal(loadMasterBranch(pdir, PARENT).branches[0].deliveryWaiver, undefined, '零写')
    // 审批缺失
    let r = waive(['--approval', join(pdir, 'approvals', 'none.json')])
    assert.equal(r.status, 1); assert.equal(JSON.parse(r.out).code, 'waiver_approval_missing'); noWrite()
    // 目录外
    const outside = join(repo.cwd, 'outside-waiver.json'); writeFileSync(outside, appr())
    r = waive(['--approval', outside])
    assert.equal(r.status, 1); assert.equal(JSON.parse(r.out).code, 'waiver_approval_outside_parent'); noWrite()
    // decision/project 不符
    const bad = join(pdir, 'approvals', 'w-bad.json'); mkdirSync(join(pdir, 'approvals'), { recursive: true }); writeFileSync(bad, appr({ decision: 'approve_merge' }))
    r = waive(['--approval', bad])
    assert.equal(r.status, 1); assert.equal(JSON.parse(r.out).code, 'waiver_approval_invalid'); noWrite()
    writeFileSync(bad, appr({ project: 'other' }))
    r = waive(['--approval', bad])
    assert.equal(r.status, 1); assert.equal(JSON.parse(r.out).code, 'waiver_approval_invalid'); noWrite()
    // pending 漂移：审批只列「不存在的轮次」
    writeFileSync(bad, appr({ pending: [{ childId: own.childId, deliveryRoundId: 'r9-zzzzzzzz', commit: X }] }))
    r = waive(['--approval', bad])
    assert.equal(r.status, 1); assert.equal(JSON.parse(r.out).code, 'waiver_pending_drift'); noWrite()
    // 有效 → 写 deliveryWaiver（含审批 sha256 与 pendingKey）
    const good = join(pdir, 'approvals', 'w-good.json'); writeFileSync(good, appr())
    r = waive(['--approval', good])
    assert.equal(r.status, 0, r.out)
    const rj = JSON.parse(r.out)
    assert.equal(rj.ok, true); assert.deepEqual(rj.pending, [`${own.childId}@${own.deliveryRoundId}`]); assert.equal(rj.waiver.pendingKey, key)
    const rec = loadMasterBranch(pdir, PARENT).branches[0]
    assert.equal(rec.deliveryWaiver.approvalSha256, sha256(good)); assert.equal(rec.deliveryWaiver.pendingKey, key)
    assert.equal(rec.deliveryWaiver.approvalRef, `changes/${PARENT}/approvals/w-good.json`)
    // 评估 waived → 入口放行 → 真实归档成功
    assert.equal(assessBranchDelivery({ repoRoot: repo.cwd, specBase: repo.specBase, rec }).state, 'waived')
    const v = verifyJointBeforeArchive({ specBase: repo.specBase, parentId: PARENT, changeDir: pdir })
    assert.ok(!v.reasons.some((x) => x.startsWith('delivery_')), JSON.stringify(v.reasons))
    const drv = driveArchive(repo, PARENT)
    assert.equal(drv.ok, true, drv.out.slice(-800))
    assert.ok(existsSync(join(repo.specBase, 'changes', 'archive', PARENT, 'master-branch.json')), '账本随目录归档留存（审批可追溯）')
  } finally { cleanupRepo(repo) }
  // --revoke 与「旧审批不授权新轮次」
  {
    const { repo, pm, own, X } = await pendingParent()
    try {
      const pdir = join(repo.specBase, 'changes', PARENT)
      const rec0 = loadMasterBranch(pdir, PARENT).branches[0]
      const pending = assessBranchDelivery({ repoRoot: repo.cwd, specBase: repo.specBase, rec: rec0 }).pending
      const good = join(pdir, 'approvals', 'w.json'); mkdirSync(join(pdir, 'approvals'), { recursive: true })
      writeFileSync(good, JSON.stringify({ decision: 'waive_delivery', project: JSON.parse(readFileSync(join(pdir, 'master.json'), 'utf8')).project, parentId: PARENT, repo: 'main', approver: 'user', pending: pending.map((r) => ({ childId: r.childId, deliveryRoundId: r.deliveryRoundId, commit: r.commit })) }))
      let r = cli(repo.cwd, ['master', 'branch', 'waive-delivery', '--change', PARENT, '--repo', 'main', '--approval', good, '--reason', 'x', '--json'])
      assert.equal(r.status, 0, r.out)
      // 新轮次再 apply（新提交 Y 在 X 之上）→ pendingKey 失配 → 旧审批失效
      const Y = commitOnIntegration(repo, X, 'delivered-r1\ndelivered-r2\n', 'deliver r2')
      const mb = loadMasterBranch(pdir, PARENT); mb.branches[0].tip = Y
      mb.branches[0].integrated = [{ childId: own.childId, deliveryRoundId: 'r2-abcdef22', repo: 'main', commit: Y, at: 'y', priorRounds: [{ deliveryRoundId: own.deliveryRoundId, commit: X, at: 'x' }] }]
      writeMasterBranch(pdir, mb)
      const a = assessBranchDelivery({ repoRoot: repo.cwd, specBase: repo.specBase, rec: mb.branches[0] })
      assert.equal(a.state, 'pending'); assert.equal(a.waiverInvalid, 'pending_key_mismatch', '旧审批不得授权新轮次')
      // --revoke 显式删除
      r = cli(repo.cwd, ['master', 'branch', 'waive-delivery', '--change', PARENT, '--repo', 'main', '--revoke', '--json'])
      assert.equal(r.status, 0, r.out); assert.equal(loadMasterBranch(pdir, PARENT).branches[0].deliveryWaiver, undefined)
      r = cli(repo.cwd, ['master', 'branch', 'waive-delivery', '--change', PARENT, '--repo', 'main', '--revoke', '--json'])
      assert.equal(r.status, 1); assert.equal(JSON.parse(r.out).code, 'waiver_record_missing')
    } finally { cleanupRepo(repo) }
  }
})

test('r6 task-31 边界：空交付放行；多仓部分合入阻断（列未合入仓）；历史 MASTER 与普通变更零约束；change-delete 旁路 dry-run 面板与 --confirm 拒绝', async () => {
  // 空交付放行 + 历史 MASTER 零约束（同一夹具：先把 integrated 改为 empty）
  {
    const { repo, own } = await pendingParent()
    try {
      const pdir = join(repo.specBase, 'changes', PARENT)
      const mb = loadMasterBranch(pdir, PARENT)
      // 空交付：integrated 仅 empty:true 且集成分支无独有提交（真实 empty_delivery 不产生提交）→ tip 回到 base
      mb.branches[0].integrated = [{ childId: own.childId, deliveryRoundId: own.deliveryRoundId, repo: 'main', commit: null, empty: true, at: 'x' }]
      mb.branches[0].tip = git(repo.cwd, ['rev-parse', 'HEAD'])
      git(repo.cwd, ['update-ref', `refs/heads/${BR}`, mb.branches[0].tip])
      writeMasterBranch(pdir, mb)
      let v = verifyDeliveriesDisposed({ specBase: repo.specBase, parentId: PARENT, cwd: repo.cwd })
      assert.equal(v.ok, true, JSON.stringify(v.reasons), '空交付不阻断——不按 lastMerge 机械判定')
      // 多仓部分合入：第二仓账本（仓不可达 → unknown 阻断）
      const mb2 = loadMasterBranch(pdir, PARENT)
      mb2.branches.push({ ...mb2.branches[0], repo: 'other', name: BR, base: '0'.repeat(40), tip: '1'.repeat(40), integrated: [{ childId: 'U', deliveryRoundId: 'r1-abcdef12', repo: 'other', commit: '1'.repeat(40), at: 'x' }], lastMerge: null })
      writeMasterBranch(pdir, mb2)
      v = verifyDeliveriesDisposed({ specBase: repo.specBase, parentId: PARENT, cwd: repo.cwd })
      assert.equal(v.ok, false); assert.deepEqual(v.reasons, ['delivery_unknown:other:repo_unavailable'])
      const vj = verifyJointBeforeArchive({ specBase: repo.specBase, parentId: PARENT, changeDir: pdir })
      assert.ok(vj.reasons.includes('delivery_unknown:other:repo_unavailable'))
      // change-delete 旁路：dry-run 面板 + --confirm 拒绝零写
      const dry = cli(repo.cwd, ['change-delete', '--change', PARENT])
      assert.equal(dry.status, 0, dry.out); assert.ok(dry.out.includes('delivery_unknown'), 'dry-run 面板列出未处置仓：' + dry.out.slice(-300))
      const del = cli(repo.cwd, ['change-delete', '--change', PARENT, '--confirm', '--json'])
      assert.equal(del.status, 1); assert.equal(JSON.parse(del.out).code, 'delivery_undisposed', del.out.slice(-300))
      assert.ok(existsSync(pdir), '目录零删除'); assert.ok(existsSync(ledgerPath(repo)), '账本零删除')
      // 历史 MASTER：无 master-branch.json → 零约束
      rmSync(ledgerPath(repo))
      v = verifyDeliveriesDisposed({ specBase: repo.specBase, parentId: PARENT, cwd: repo.cwd })
      assert.equal(v.ok, true); assert.equal(v.skipped, 'no_integration_ledger')
      const vj2 = verifyJointBeforeArchive({ specBase: repo.specBase, parentId: PARENT, changeDir: pdir })
      assert.ok(!vj2.reasons.some((r) => r.startsWith('delivery_')), JSON.stringify(vj2.reasons))
      const del2 = cli(repo.cwd, ['change-delete', '--change', PARENT, '--confirm'])
      assert.equal(del2.status, 0, '无账本 → change-delete 既有行为不变：' + del2.out.slice(-300)); assert.ok(!/未处置的集成交付/.test(del2.out), '无账本不再经交付门：' + del2.out.slice(-200))
    } finally { cleanupRepo(repo) }
  }
  // 普通变更（非受管）零约束
  {
    const repo = makeTempRepo('r6-gate-plain-')
    try {
      const dir = join(repo.specBase, 'changes', '2026-12-19-plain'); mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'design.md'), '# x\n')
      const v = verifyDeliveriesDisposed({ specBase: repo.specBase, parentId: '2026-12-19-plain', cwd: repo.cwd })
      assert.equal(v.ok, true); assert.equal(v.skipped, 'no_integration_ledger')
    } finally { cleanupRepo(repo) }
  }
})

test('r6 task-34 审查返修 P2-3：quick linked 旁路同源——受管父包（master-branch.json pending）拒绝直接 rename 归档；无账本放行；waived 放行', async () => {
  const { repo, pm } = await pendingParent()
  try {
    parentExecuteDone(repo, PARENT)
    const pdir = join(repo.specBase, 'changes', PARENT)
    let r = await closeSingleQuickLinkedChange({ pm, cwd: repo.cwd, specBase: repo.specBase, changeName: PARENT })
    assert.equal(r.closed, false, JSON.stringify(r)); assert.ok(/未处置/.test(r.reason), r.reason)
    assert.ok(Array.isArray(r.delivery) && r.delivery.some((x) => x.startsWith('delivery_pending:main:')), JSON.stringify(r.delivery))
    assert.ok(existsSync(pdir), '目录零移动')
    // 无账本（历史 MASTER / 普通变更）→ 既有行为放行
    rmSync(ledgerPath(repo))
    r = await closeSingleQuickLinkedChange({ pm, cwd: repo.cwd, specBase: repo.specBase, changeName: PARENT })
    assert.equal(r.closed, true, JSON.stringify(r)); assert.ok(existsSync(join(repo.specBase, 'changes', 'archive', PARENT)), '无账本放行归档')
  } finally { cleanupRepo(repo) }
})

test('r7 真实闭环（FR-16 / D-030 / D-031）：轻量子包归档交付 → 真实联验（execute --done 完成门）→ 篡改 joint 拒零推进 → 还原 → 真实 merge-to-main → 父包 run archive 放行', async () => {
  const repo = makeTempRepo('r7-closed-')
  try {
    const built = await buildParentViaRealCli(repo, { parent: PARENT, prefix: PREFIX, twoChildren: false })
    const child = built.childDirs[0]
    const own = await deliverChildLightweight(repo, child) // 真实 flow 全链：交付签发 + 归档（P0-1 真实形态——子包已在 changes/archive/）
    const { head, X } = seedIntegrationBranch(repo, own)
    const pm = built.pm
    await seedParentExecute(repo, pm, PARENT)
    writeJointReport(repo, PARENT)
    // 真实联验：run execute --done 完成门固定序第④步 → collectAndAcceptJoint（锁内重验落盘，四元组按账本仓集合锚定）
    const done = parentExecuteDone(repo, PARENT)
    assert.equal(done.status, 0, done.out.slice(-600))
    const jointPath = join(repo.specBase, 'changes', PARENT, 'joint-acceptance.json')
    assert.ok(existsSync(jointPath), '真实联验落盘')
    const jointRaw = readFileSync(jointPath, 'utf8')
    const joint = JSON.parse(jointRaw)
    assert.equal(joint.current.verdict.status, 'accepted')
    assert.deepEqual(joint.current.childDeliveryRounds, [{ childId: own.childId, deliveryRoundId: own.deliveryRoundId }])
    assert.equal(joint.current.integrationTipAtJoint.main, X, '四元组锚定集成分支 tip')
    assert.equal(joint.current.mainHeadAtJoint.main, head, '四元组锚定默认分支 HEAD')
    // 负例（真实 CLI）：篡改 verdict → merge_joint_invalid、main 零推进、lastMerge 不覆写
    writeFileSync(jointPath, JSON.stringify({ ...joint, current: { ...joint.current, verdict: { ...joint.current.verdict, ok: false, status: 'rejected' } } }, null, 2))
    let r = cli(repo.cwd, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1, r.out)
    const neg = JSON.parse(r.out)
    assert.equal(neg.ok, false); assert.equal(neg.errors[0].code, 'merge_joint_invalid')
    assert.ok(neg.errors[0].reasons.includes('joint_acceptance_verdict_invalid'), JSON.stringify(neg.errors[0].reasons))
    assert.equal(git(repo.cwd, ['rev-parse', 'HEAD']), head, '默认分支零推进')
    assert.equal(loadMasterBranch(join(repo.specBase, 'changes', PARENT), PARENT).branches[0].lastMerge, null, '联验无效不覆写 lastMerge')
    // 还原 joint（原字节）→ 真实 merge-to-main：已归档子包不再阻断（P0-1）
    writeFileSync(jointPath, jointRaw)
    r = cli(repo.cwd, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.out)
    const pos = JSON.parse(r.out)
    assert.equal(pos.ok, true); assert.equal(pos.merged[0].status, 'merged')
    assert.equal(git(repo.cwd, ['rev-parse', 'HEAD']), pos.merged[0].commit)
    assert.equal(git(repo.cwd, ['show', 'HEAD:deliver.txt']), 'delivered-r1', '子包交付内容真实进入默认分支')
    assert.equal(pos.merged[0].evidence.assessed, 'fully_merged')
    // 父包真实归档：delivery 已处置（fully_merged）→ 放行（r6 硬门与 r7 判定源同源收口）
    const arch = driveArchive(repo, PARENT)
    assert.equal(arch.ok, true, JSON.stringify(arch))
    assert.ok(existsSync(join(repo.specBase, 'changes', 'archive', PARENT, 'master-branch.json')), '账本随目录归档留存')
    assert.ok(existsSync(join(repo.specBase, 'changes', 'archive', PARENT, 'joint-acceptance.json')), '联验记录随目录归档留存')
  } finally { cleanupRepo(repo) }
})

test('r7 闭环矩阵：混合子包（完整 c-a 活动目录 + 轻量 c-b 归档）+ 可选子包未交付不阻断 → 真实联验 → 真实 merge-to-main', async () => {
  const repo = makeTempRepo('r7-mixed-')
  try {
    const proposal = {
      schemaVersion: 1, mode: 'split-proposal', sourceRefs: [{ id: 'S-a', text: '独立交付 A' }, { id: 'S-b', text: '独立交付 B' }, { id: 'S-o', text: '独立交付 O' }],
      items: [
        { id: 'i-a0', sourceRef: 'S-a', acceptance: '验收 A', disposition: 'split-child', targetChildId: 'c-a' },
        { id: 'i-b0', sourceRef: 'S-b', acceptance: '验收 B', disposition: 'split-child', targetChildId: 'c-b' },
        { id: 'i-o0', sourceRef: 'S-o', acceptance: '验收 O（可选）', disposition: 'split-child', targetChildId: 'c-o' },
      ],
      children: [
        { id: 'c-a', dir: `${PREFIX}-child-a`, required: true, responsibility: '交付 A', acceptanceRefs: ['i-a0'] },
        { id: 'c-b', dir: `${PREFIX}-child-b`, required: true, responsibility: '交付 B', acceptanceRefs: ['i-b0'] },
        { id: 'c-o', dir: `${PREFIX}-child-o`, required: false, responsibility: '可选交付 O', acceptanceRefs: ['i-o0'] },
      ], dependencies: [], contracts: [],
    }
    const built = await buildParentViaRealCli(repo, { parent: PARENT, prefix: PREFIX, proposal })
    const pm = built.pm
    const ownA = await deliverChildFull(repo, pm, `${PREFIX}-child-a`) // 完整流程（活动目录交付）
    const ownB = await deliverChildLightweight(repo, `${PREFIX}-child-b`) // 轻量（归档交付）
    // 集成分支：两轮交付提交 + 账本（可选 c-o 不交付、不进 integrated）
    const head = git(repo.cwd, ['rev-parse', 'HEAD'])
    git(repo.cwd, ['branch', BR, head])
    const X1 = commitOnIntegration(repo, head, 'delivered-a\n', 'deliver c-a r1')
    const X2 = commitOnIntegration(repo, X1, 'delivered-b\n', 'deliver c-b r1')
    writeFileSync(ledgerPath(repo), JSON.stringify({ schemaVersion: 1, parent: PARENT, branches: [{ repo: 'main', name: BR, base: head, tip: X2, createdAt: 'x', ownershipConfigKey: `branch.${BR}.sillyspec-master-parent`, baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [
      { childId: 'c-a', deliveryRoundId: ownA.deliveryRoundId, repo: 'main', commit: X1, at: 'x' },
      { childId: 'c-b', deliveryRoundId: ownB.deliveryRoundId, repo: 'main', commit: X2, at: 'x' },
    ], revertedChild: [], lastMerge: null }], lastJoint: null }, null, 2))
    await seedParentExecute(repo, pm, PARENT)
    writeJointReport(repo, PARENT)
    const done = parentExecuteDone(repo, PARENT)
    assert.equal(done.status, 0, done.out.slice(-600))
    const joint = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'joint-acceptance.json'), 'utf8'))
    assert.deepEqual(joint.current.childDeliveryRounds.map((r) => r.childId).sort(), ['c-a', 'c-b'], '可选子包不进联验轮次集合')
    assert.equal(joint.current.verdict.requiredChildren, 2)
    const r = cli(repo.cwd, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.out)
    const m = JSON.parse(r.out)
    assert.equal(m.merged[0].status, 'merged')
    assert.equal(git(repo.cwd, ['show', 'HEAD:deliver.txt']), 'delivered-b', '集成分支内容（含完整子包 r1 与轻量子包 r1）真实进入默认分支')
    assert.equal(m.merged[0].evidence.rounds.length, 2)
  } finally { cleanupRepo(repo) }
})

test('r7/r8 子包重开：已联验子包轮次失效 → 旧 joint 拒（joint_round_stale）→ 新轮次重联验 → 未 apply 拒（round_delivery_missing，D-032）→ 补当前轮次交付证据（reusedContent）→ 合入', async () => {
  const repo = makeTempRepo('r7-reopen-')
  try {
    const built = await buildParentViaRealCli(repo, { parent: PARENT, prefix: PREFIX, twoChildren: false })
    const child = built.childDirs[0]
    const own1 = await deliverChildLightweight(repo, child)
    const { head, X } = seedIntegrationBranch(repo, own1)
    const pm = built.pm
    await seedParentExecute(repo, pm, PARENT)
    writeJointReport(repo, PARENT)
    assert.equal(parentExecuteDone(repo, PARENT).status, 0)
    // 子包重开（归档子包轮次失效——真实 invalidate 写者；归档目录内 ownership 被 CLI 失效即为重开信号）
    const { invalidateChildDeliveryRound } = await import('../src/master-status.js')
    const archivedChild = join(repo.specBase, 'changes', 'archive', child)
    const inv = invalidateChildDeliveryRound({ childDir: archivedChild, specBase: repo.specBase, project: built.master.project, parentId: PARENT, childId: own1.childId })
    assert.equal(inv.changed, true)
    let r = cli(repo.cwd, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1, r.out)
    const stale = JSON.parse(r.out)
    assert.equal(stale.errors[0].code, 'merge_joint_invalid')
    assert.ok(stale.errors[0].reasons.some((x) => x.startsWith('child_not_delivered:') || x.startsWith('joint_round_')), JSON.stringify(stale.errors[0].reasons))
    assert.equal(git(repo.cwd, ['rev-parse', 'HEAD']), head, '默认分支零推进')
    // 新轮次交付（重新签发 r2，内容沿用集成分支已交付的 r1——真实形态：重开后重交付同内容）+ 重联验 → 合入
    const { issueChildDeliveryRound } = await import('../src/master-status.js')
    const own2 = issueChildDeliveryRound({ childDir: archivedChild, specBase: repo.specBase, project: built.master.project, parentId: PARENT, childId: own1.childId })
    assert.equal(own2.roundSeq, 2)
    writeJointReport(repo, PARENT)
    // 父包 execute 已完成：重跑联验走真实完成门需 reopen——此处直接调真实 collectAndAcceptJoint（同 acceptJoint 锁内重验落盘）
    const { collectAndAcceptJoint } = await import('../src/master-status.js')
    const acc = await collectAndAcceptJoint({ specBase: repo.specBase, cwd: repo.cwd, parentId: PARENT, project: built.master.project })
    assert.equal(acc.ok, true, JSON.stringify(acc))
    assert.equal(acc.current.childDeliveryRounds[0].deliveryRoundId, own2.deliveryRoundId, '重联验绑定新轮次')
    // r8 D-032（语义修正——r7 此处断言 merged 为 P0 漏洞实例）：r2 已签发但未 apply，集成分支只有 r1 →
    // 重联验虽 accepted，merge-to-main MUST 拒 round_delivery_missing 零推进（联验轮次 ≠ 实际集成轮次）
    r = cli(repo.cwd, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1, r.out)
    const r8neg = JSON.parse(r.out)
    assert.equal(r8neg.errors[0].code, 'merge_joint_invalid')
    assert.ok(r8neg.errors[0].reasons.some((x) => x.startsWith(`round_delivery_missing:${own1.childId}@${own2.deliveryRoundId}:main`)), JSON.stringify(r8neg.errors[0].reasons))
    assert.equal(git(repo.cwd, ['rev-parse', 'HEAD']), head, 'r2 未 apply：默认分支零推进')
    // 同根因旁路（真实 CLI）：归档渲染准入拒同 reason、目录未移动；归档门/处置硬门函数层同源
    r = cli(repo.cwd, ['run', 'archive', '--change', PARENT])
    assert.equal(r.status, 1); assert.ok(/round_delivery_missing/.test(r.out), r.out.slice(-500))
    assert.ok(!existsSync(join(repo.specBase, 'changes', 'archive', PARENT)), '归档拒绝：目录未移动')
    const { verifyJointBeforeArchive: vjba } = await import('../src/master-status.js')
    const archNeg = vjba({ specBase: repo.specBase, parentId: PARENT, changeDir: join(repo.specBase, 'changes', PARENT) })
    assert.equal(archNeg.ok, false); assert.ok(archNeg.reasons.some((x) => x.startsWith('round_delivery_missing:')), JSON.stringify(archNeg.reasons))
    const { verifyDeliveriesDisposed: vdd } = await import('../src/master-branch-ops.js')
    const dispNeg = vdd({ specBase: repo.specBase, parentId: PARENT, parentDir: join(repo.specBase, 'changes', PARENT), cwd: repo.cwd })
    assert.equal(dispNeg.ok, false); assert.ok(dispNeg.reasons.some((x) => x.startsWith('delivery_round_unintegrated:')), JSON.stringify(dispNeg.reasons))
    // 补当前轮次交付证据——同内容重交付（r2 内容沿用集成分支已有的 r1）：apply 的真实产物为 reusedContent 复用记录
    // （task-41 自动产生；此处账本层模拟该产物形态），当前条目轮次 = r2
    const { loadMasterBranch, writeMasterBranch } = await import('../src/master-branch-ops.js')
    const pdir = join(repo.specBase, 'changes', PARENT)
    const mb = loadMasterBranch(pdir, PARENT)
    const prev = mb.branches[0].integrated.find((i) => i.childId === own1.childId)
    mb.branches[0].integrated = mb.branches[0].integrated.filter((i) => i.childId !== own1.childId)
    mb.branches[0].integrated.push({ childId: own1.childId, deliveryRoundId: own2.deliveryRoundId, repo: 'main', commit: prev.commit, at: 'x', reusedContent: true, reusedFrom: { deliveryRoundId: prev.deliveryRoundId, commit: prev.commit }, priorRounds: [{ deliveryRoundId: prev.deliveryRoundId, commit: prev.commit, at: 'y' }] })
    writeMasterBranch(pdir, mb)
    r = cli(repo.cwd, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.out)
    assert.equal(JSON.parse(r.out).merged[0].status, 'merged')
    assert.equal(git(repo.cwd, ['show', 'HEAD:deliver.txt']), 'delivered-r1', '同内容重交付：合入的是集成分支已有内容')
  } finally { cleanupRepo(repo) }
})

// ── 2026-12-25-thin-managed-skip-apply（FR-01/FR-02/FR-03）：轻量受管子包收口死路修复 ──
// 死路实证（2026-12-21-micro-sample-eval r1）：内容已他路进集成分支 → apply 零前轮 fail-closed、
// run archive 被轻量跑道门拒、flow done 无旗标、归档被拦，且已签发未交付轮次毒化父包 merge 门。
// 修复：flow done --skip-apply → cancel 当轮 + runArchiveChain(skipApply) 既有留痕；提示双通道化。

// 轻量子包推进到 flow done 之前（与 deliverChildLightweight 同款 v2 薄文档面 + 冒烟证据 + 评审）
async function prepareThinChildForDone(repo, child, { fn = 'multiply', testFile = 'test/multiply.test.mjs', expr = 'a * b', expected = 6, fr = { title: 'multiply 导出', then: '必须返回乘积', testName: 'multiply 返回乘积' } } = {}) {
  const { cwd, specBase } = repo
  const cd = join(specBase, 'changes', child)
  let r = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', child, '--no-prestage'])
  if (r.status !== 0) throw new Error('flow start failed: ' + r.out.slice(-500))
  let d = readFileSync(join(cd, 'design.md'), 'utf8')
  d = d.replace(/(## 做法概述\n\n(?:[^\n]*\n)*?\n)/, `$1新增 ${fn} 并导出，附单测。\n\n`)
    .replace(/(## 接口契约\n\n(?:[^\n]*\n)*?\n)/, `$1- 新增 \`${fn}\` @app.js\n`)
    .replace(/(## 边界与并发[^\n]*\n\n(?:[^\n]*\n)*?\n)/, '$1四问均不适用：纯函数无状态。\n\n')
    .replace(/(## 风险与死路\n\n(?:[^\n]*\n)*?\n)/, '$1风险：无；未尝试其他方案。\n\n')
  d = d.replace(/\s*$/, `\n| 调用 ${fn} | ${fr.then} | 高 | FR-01 | — |\n`)
  writeFileSync(join(cd, 'design.md'), d)
  let q = readFileSync(join(cd, 'requirements.md'), 'utf8')
  q = q.replace(/<!--SKELETON:TODO[\s\S]*?-->\n/, '').replace('| 待子包 brainstorm 明确 | 待补充 |', '| 开发者 | 使用新函数 |')
  q = q.replace(/### FR-01: 待子包 brainstorm 完善[^\n]*\nGiven[^\n]*\nWhen[^\n]*\nThen[^\n]*/, `### FR-01: ${fr.title}\nGiven 两个数字\nWhen 调用 ${fn}\nThen ${fr.then}`)
  q = q.replace('- 兼容性：待子包 brainstorm 明确', '- 兼容性：既有导出不变')
  q = q.replace(/FR-01: （待填[^\n]*/, `FR-01: ${testFile}「${fr.testName}」`)
  writeFileSync(join(cd, 'requirements.md'), q)
  writeFileSync(join(cd, 'tasks.md'), readFileSync(join(cd, 'tasks.md'), 'utf8').replace(/<!--SKELETON:TODO[\s\S]*?-->\n/, '').replace(/- \[ \] task-01: 待 plan 阶段展开[^\n]*/, `- [x] task-01: 新增 ${fn} 导出与单测`))
  r = cli(cwd, ['flow', 'verify-drafts', '--change', child]); if (r.status !== 0) throw new Error('verify-drafts failed: ' + r.out.slice(-1500))
  r = cli(cwd, ['flow', 'approve', '--change', child, '--user-confirmed']); if (r.status !== 0) throw new Error('flow approve failed: ' + r.out.slice(-300))
  writeChildCode(repo, { fn, testFile, expr, expected, testName: fr.testName, change: child })
  const smoke = runSmokeEvidence(repo, { testFile, child })
  // review.json（评审子步产物；避免 review 子步先行阻断——本测试焦点=归档门）
  const head = git(cwd, ['rev-parse', 'HEAD'])
  writeFileSync(join(cd, 'review.json'), JSON.stringify({ schemaVersion: 1, change: child, reviewer: 'subagent', verdict: 'PASS', reviewedAgainst: head, findings: [], dimensionNotes: { 乱序: 'n/a', 并发: 'n/a', 切换: 'n/a', 作用域: 'n/a' }, reviewedAt: new Date().toISOString() }, null, 2) + '\n')
  return smoke
}

test('轻量受管子包他路集成收口死路修复：无旗标阻断（提示含 flow done --skip-apply 通道）→ --skip-apply 归档留痕 + 轮次 cancelled → master status 无毒化', async () => {
  const repo = makeTempRepo('thin-skip-apply-')
  try {
    // 单可选子包（required:false——C3 形态；cancelled 不毒化可选子包的父包门）
    const proposal = {
      schemaVersion: 1, mode: 'split-proposal',
      sourceRefs: [{ id: 'A0', text: '评估交付' }],
      items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: 'A0 独立验收', disposition: 'split-child', targetChildId: 'c-a' }],
      children: [{ id: 'c-a', dir: `${PREFIX}-child-a`, required: false, responsibility: '评估', acceptanceRefs: ['i-a0'] }],
      dependencies: [], contracts: [],
    }
    const built = await buildParentViaRealCli(repo, { parent: PARENT, prefix: PREFIX, proposal })
    const child = built.childDirs[0]
    const { cwd, specBase } = repo
    // 集成分支在场（死路前置：INTEGRATION_BRANCH lane；子包未集成 → 归档阻断）
    const bc = cli(cwd, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(bc.status, 0, bc.out.slice(-400))
    // worktree meta 在场（真实形态：master start-child 为轻量子包建 worktree；归档门按 meta.json 触发）
    const wtDir = join(specBase, '.runtime', 'worktrees', child)
    mkdirSync(wtDir, { recursive: true })
    const head = git(cwd, ['rev-parse', 'HEAD'])
    writeFileSync(join(wtDir, 'meta.json'), JSON.stringify({ changeName: child, branch: `sillyspec/${child}`, worktreePath: wtDir, baseBranch: 'main', baseHash: head, actualBaseHash: head, baselineCommit: null, baselineHash: null, baselineFiles: [], mode: 'worktree', createdAt: new Date().toISOString() }))

    const smoke = await prepareThinChildForDone(repo, child)

    // ① 无旗标：归档门阻断（尚未集成），提示含轻量跑道可执行通道（flow done --skip-apply）
    let r = cli(cwd, ['flow', 'done', '--change', child, '--acceptance', 'agent', '--evidence', smoke])
    assert.notEqual(r.status, 0, '未集成受管子包必须阻断归档')
    assert.match(r.out, /尚未集成到/)
    assert.match(r.out, /flow done --change [^\n]*--skip-apply/, '提示必须含轻量跑道可执行通道（run archive 处方被轻量跑道门拒——r1 死路）')
    assert.ok(existsSync(join(specBase, 'changes', child)), '阻断时留在 changes/（未搬走）')

    // ② --skip-apply：归档留痕 + 轮次终态冻结 cancelled（不毒化父包门）
    r = cli(cwd, ['flow', 'done', '--change', child, '--acceptance', 'agent', '--evidence', smoke, '--skip-apply'])
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 8).join(' | ') || r.out.slice(-800))
    const archDir = join(specBase, 'changes', 'archive', child)
    assert.ok(existsSync(archDir), '已归档')
    const rec = JSON.parse(readFileSync(join(archDir, 'skip-apply.record.json'), 'utf8'))
    assert.equal(rec.flag, '--skip-apply')
    assert.equal(rec.managedChild.childId, 'c-a', '留痕绑定受管子包')
    const own = JSON.parse(readFileSync(join(archDir, 'master-ownership.json'), 'utf8'))
    assert.equal(own.roundState, 'cancelled', '未交付轮次终态冻结')
    assert.match(String(own.cancelReason || ''), /skip-apply/, 'cancel 原因留痕指向 skip-apply')

    // ③ 父包门无毒化：master status 可用且无 round_delivery_missing
    const ms = cli(cwd, ['master', 'status', '--change', PARENT, '--json'])
    assert.equal(ms.status, 0, ms.out.slice(-400))
    assert.doesNotMatch(ms.out, /round_delivery_missing/, 'cancelled 轮次被联验轮检查跳过')
  } finally { cleanupRepo(repo) }
})

// 评审 P1 恢复反例（2026-12-25 快评 finding）：归档搬迁完成但 cancel 前中断的窄窗口——
// 归档 flow-state 带 skip_apply 标记 + 归档 ownership 仍 delivered + archive/events 未标 done
// → 重入 flow done 走归档在场恢复分支补做 cancelChildDeliveryRound（幂等）并补标子步 done。
test('轻量受管子包 --skip-apply 恢复：搬迁后 cancel 前中断 → 重入 flow done 按 skip_apply 标记补做 cancel 并补标 done', async () => {
  const repo = makeTempRepo('thin-skip-apply-recover-')
  try {
    const proposal = {
      schemaVersion: 1, mode: 'split-proposal',
      sourceRefs: [{ id: 'A0', text: '评估交付' }],
      items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: 'A0 独立验收', disposition: 'split-child', targetChildId: 'c-a' }],
      children: [{ id: 'c-a', dir: `${PREFIX}-child-a`, required: false, responsibility: '评估', acceptanceRefs: ['i-a0'] }],
      dependencies: [], contracts: [],
    }
    const built = await buildParentViaRealCli(repo, { parent: PARENT, prefix: PREFIX, proposal })
    const child = built.childDirs[0]
    const { cwd, specBase } = repo
    const bc = cli(cwd, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(bc.status, 0, bc.out.slice(-400))
    const wtDir = join(specBase, '.runtime', 'worktrees', child)
    mkdirSync(wtDir, { recursive: true })
    const head = git(cwd, ['rev-parse', 'HEAD'])
    writeFileSync(join(wtDir, 'meta.json'), JSON.stringify({ changeName: child, branch: `sillyspec/${child}`, worktreePath: wtDir, baseBranch: 'main', baseHash: head, actualBaseHash: head, baselineCommit: null, baselineHash: null, baselineFiles: [], mode: 'worktree', createdAt: new Date().toISOString() }))
    const smoke = await prepareThinChildForDone(repo, child)
    let r = cli(cwd, ['flow', 'done', '--change', child, '--acceptance', 'agent', '--evidence', smoke, '--skip-apply'])
    assert.equal(r.status, 0, r.out.slice(-800))
    const archDir = join(specBase, 'changes', 'archive', child)
    const fsPath = join(archDir, 'flow-state.yaml')
    // 模拟崩溃窗口状态：archive/events 未标 done（标记在 cancel 之后才写）；ownership 回 delivered（cancel 未执行）
    const fsText = readFileSync(fsPath, 'utf8')
    assert.match(fsText, /^(skip_apply|skip-apply): true$/m, 'skip_apply 恢复标记随归档 flow-state 落盘')
    writeFileSync(fsPath, fsText.replace(/^(\s+)archive: done$/m, '$1archive: pending').replace(/^(\s+)events: done$/m, '$1events: pending'))
    const ownP = join(archDir, 'master-ownership.json')
    const ownBack = JSON.parse(readFileSync(ownP, 'utf8'))
    delete ownBack.cancelledAt; delete ownBack.cancelReason
    ownBack.roundState = 'delivered'
    writeFileSync(ownP, JSON.stringify(ownBack, null, 2) + '\n')

    // 重入（不需要再带 --skip-apply：按归档 flow-state 的 skip_apply 标记恢复）
    r = cli(cwd, ['flow', 'done', '--change', child])
    assert.equal(r.status, 0, r.out.slice(-800))
    assert.match(r.out, /补做 --skip-apply 轮次冻结/, '恢复输出应含补做留痕')
    const own2 = JSON.parse(readFileSync(ownP, 'utf8'))
    assert.equal(own2.roundState, 'cancelled', '恢复补做 cancel：roundState=cancelled')
    assert.match(String(own2.cancelReason || ''), /skip-apply/, 'cancel 原因留痕指向 skip-apply')
    const fsAfter = readFileSync(fsPath, 'utf8')
    assert.match(fsAfter, /^(\s+)archive: done$/m); assert.match(fsAfter, /^(\s+)events: done$/m)
  } finally { cleanupRepo(repo) }
})

// ── 2026-12-25-thin-managed-skip-apply 五轮评审 P1 补测：v3 真实评审 + --skip-apply 终裁恢复分支 ──
// 五轮 P1：pend.ok 终裁恢复分支（src/flow.js:2390 按归档 flow-state 派生 skipApply、src/flow.js:2397-2401
// 消费 recoverSkipApplyRound 返回值 fail-closed）与 resumeFinalize 闸门派生（src/run/complete-handlers.js:1556-1561
// 按归档侧 skip-apply.record.json 派生 _gateSkipApply、留痕落 destDir 且已存在不重写）无任何用例覆盖——
// 旧用例 --doc-protocol v2，identifyPendingFinalize（doc_protocol==='v3' 前置）恒 ok:false，pend.ok 恒不可达。
// 以下以 v3 真实评审轻量子包覆盖三条：① pend.ok 恢复补做轮次冻结；② 闸门按归档 record 派生放行；
// ③ 轮次冻结失败 fail-closed 且人工处置后可重入收敛。

const V3_INPUT = '轻量受管子包终裁恢复测试\n\n动机说明\n\n成功标准：\n- 新增 multiply 导出必须返回两参数乘积'

/** v3 轻量受管子包：真实评审绑定 + --skip-apply 归档留痕 + 轮次 cancelled（返回 archDir 供恢复态构造）。 */
async function archiveV3ManagedChildSkipApply(repo, { fn = 'multiply', testFile = 'test/multiply.test.mjs', expr = 'a * b', expected = 6, testName = 'multiply 返回乘积' } = {}) {
  const { cwd, specBase } = repo
  const proposal = {
    schemaVersion: 1, mode: 'split-proposal',
    sourceRefs: [{ id: 'A0', text: '评估交付' }],
    items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: 'A0 独立验收', disposition: 'split-child', targetChildId: 'c-a' }],
    children: [{ id: 'c-a', dir: `${PREFIX}-child-a`, required: false, responsibility: '评估', acceptanceRefs: ['i-a0'] }],
    dependencies: [], contracts: [],
  }
  const built = await buildParentViaRealCli(repo, { parent: PARENT, prefix: PREFIX, proposal })
  const child = built.childDirs[0]
  const cd = join(specBase, 'changes', child)
  // 集成分支账本 + worktree meta（归档门触发前置：INTEGRATION_BRANCH lane + worktree 在场）
  let r = cli(cwd, ['master', 'branch', 'create', '--change', PARENT])
  assert.equal(r.status, 0, r.out.slice(-400))
  const wtDir = join(specBase, '.runtime', 'worktrees', child)
  mkdirSync(wtDir, { recursive: true })
  const head0 = git(cwd, ['rev-parse', 'HEAD'])
  writeFileSync(join(wtDir, 'meta.json'), JSON.stringify({ changeName: child, branch: `sillyspec/${child}`, worktreePath: wtDir, baseBranch: 'main', baseHash: head0, actualBaseHash: head0, baselineCommit: null, baselineHash: null, baselineFiles: [], mode: 'worktree', createdAt: new Date().toISOString() }))
  // master 子包占位骨架无 doc_protocol（adopt 轨按 v2 起草）→ 清掉骨架以 fresh start 立 v3（保留 CLI 写出的归属凭据）
  const ownRaw = readFileSync(join(cd, 'master-ownership.json'), 'utf8')
  writeFileSync(join(specBase, 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: node -e 0\nflow:\n  mode: thin\n')
  rmSync(cd, { recursive: true, force: true })
  r = cli(cwd, ['flow', 'start', '--change', child, '--input', V3_INPUT, '--review'])
  assert.equal(r.status, 0, r.out.slice(-500))
  mkdirSync(cd, { recursive: true })
  writeFileSync(join(cd, 'master-ownership.json'), ownRaw)
  const contractQ = DESIGN_QUESTIONS.sections.find((s) => s.key === 'contract').lines[0]
  writeFileSync(join(cd, 'design.md'), `---
author: test-fixture
---
# 设计记录（Design Record）— ${child}

## 做法概述

新增 ${fn} 导出并附单测。

## 风险自判

| 维度 | 相关性 | 依据 |
|---|---|---|
| 接口契约 | 相关 | 新增 ${fn} 导出（app.js 声明变化）+ 新增测试文件 |
| 边界与并发（盲维四问——每问必答，答不了即设计缺口） | 不相关 | 纯乘法函数无并发/状态 |
| 风险与死路 | 不相关 | 无不可逆/权限/DDL 面 |
| 入口与边界 | 相关 | 新增可调用导出入口，声明路径覆盖 |

## 文件变更清单

| 操作 | 文件路径 | 说明 |
|---|---|---|
| 修改 | app.js | 新增 ${fn} 导出 |
| 新增 | ${testFile} | 单测 |

## 接口契约

${contractQ}

- 新增 \`${fn}\` @app.js

## 入口与边界

| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |
|---|---|---|---|---|
| require('../app.js').${fn} | 返回两参数乘积 | 高 | FR-01；app.js 导出 | 无 |
`)
  writeFileSync(join(cd, 'requirements.md'), `---
author: test-fixture
---
# 需求规格（Requirements）— ${child}

## 功能需求

### FR-01: 新增 ${fn} 导出必须返回两参数乘积

- 行为规定：新增 ${fn} 导出必须返回两参数乘积

## 测试绑定（每条 FR 至少一行——\`FR-NN: test/路径「用例名」\`；空行/待填在 flow done 拒收）

FR-01: ${testFile}「${testName}」
`)
  writeFileSync(join(cd, 'tasks.md'), `---
author: test-fixture
---
# 任务注册表（Tasks）— ${child}

- [x] task-01: 新增 ${fn} 导出与单测
`)
  r = cli(cwd, ['flow', 'approve', '--change', child, '--user-confirmed'])
  assert.equal(r.status, 0, 'v3 flow approve：' + r.out.slice(-800))
  writeChildCode(repo, { fn, testFile, expr, expected, testName, change: child })
  // 首跑：评审子步派发（v3 真实评审须回写 reviewDispatchId）
  r = cli(cwd, ['flow', 'done', '--change', child, '--acceptance', 'skip'])
  const dispatch = readFlowState(cd)?.review_dispatch
  assert.ok(dispatch?.id, 'v3 真实评审必须派发：' + r.out.slice(-600))
  writeFileSync(join(cd, 'review.json'), JSON.stringify({ schemaVersion: 1, change: child, reviewer: 'test-fixture', verdict: 'PASS', findings: [], reviewDispatchId: dispatch.id }, null, 2) + '\n')
  // 第二跑：评审登记（review_binding real PASS + review-evidence.json）→ 归档门未集成阻断
  r = cli(cwd, ['flow', 'done', '--change', child, '--acceptance', 'skip'])
  assert.equal(r.status, 1, '未集成受管子包必须阻断：' + r.out.slice(-500))
  assert.match(r.out, /尚未集成到/)
  assert.match(r.out, /flow done --change \S+ --skip-apply/, '提示必须含轻量跑道执行通道')
  // 第三跑：--skip-apply → 归档留痕 + 轮次终态冻结 cancelled
  r = cli(cwd, ['flow', 'done', '--change', child, '--acceptance', 'skip', '--skip-apply'])
  assert.equal(r.status, 0, r.out.slice(-800))
  const archDir = join(specBase, 'changes', 'archive', child)
  assert.ok(existsSync(archDir), '已归档')
  const ownA = JSON.parse(readFileSync(join(archDir, 'master-ownership.json'), 'utf8'))
  assert.equal(ownA.roundState, 'cancelled', 'skip-apply 归档后轮次终态冻结')
  assert.ok(existsSync(join(archDir, 'skip-apply.record.json')), '留痕记录随归档包')
  assert.equal(readFlowState(archDir)?.review_binding?.review_kind, 'real', 'v3 真实评审绑定随归档')
  return { child, cd, archDir }
}

/** 模拟「已搬迁但终裁未完成」pend 可恢复态：archive/events 未标 done + ownership 回 delivered（cancel 未执行）。 */
function rewindArchivedToPendingFinalize(archDir) {
  const fsPath = join(archDir, 'flow-state.yaml')
  const raw = readFileSync(fsPath, 'utf8')
  assert.match(raw, /^skip_apply: true$/m, '归档 flow-state 带 skip_apply 恢复标记')
  writeFileSync(fsPath, raw.replace(/^(\s+)archive: done$/m, '$1archive: pending').replace(/^(\s+)events: done$/m, '$1events: pending'))
  const ownP = join(archDir, 'master-ownership.json')
  const own = JSON.parse(readFileSync(ownP, 'utf8'))
  assert.equal(own.roundState, 'cancelled')
  delete own.cancelledAt; delete own.cancelReason
  own.roundState = 'delivered'
  writeFileSync(ownP, JSON.stringify(own, null, 2) + '\n')
  return { fsPath, ownP, own }
}

test('轻量受管子包 v3 终裁恢复（pend.ok）：重入 flow done 按归档 skip_apply 补做轮次冻结、过闸且归档留痕不重写', async () => {
  const repo = makeTempRepo('thin-v3-pend-')
  try {
    const { child, archDir } = await archiveV3ManagedChildSkipApply(repo)
    const recPath = join(archDir, 'skip-apply.record.json')
    const recRaw = readFileSync(recPath, 'utf8')
    const { ownP, own } = rewindArchivedToPendingFinalize(archDir)
    // 重入（不带 --skip-apply）：归档在场 + 终裁未完 → pend.ok 自动恢复终裁 → 补做轮次冻结
    const r = cli(repo.cwd, ['flow', 'done', '--change', child])
    assert.equal(r.status, 0, r.out.slice(-1200))
    assert.match(r.out, /自动恢复终裁/, '必须走 pend.ok 终裁恢复分支')
    assert.match(r.out, /补做 --skip-apply 轮次冻结/, 'pend 分支消费 recoverSkipApplyRound 并补做 cancel')
    const own2 = JSON.parse(readFileSync(ownP, 'utf8'))
    assert.equal(own2.roundState, 'cancelled', '补做轮次冻结：roundState=cancelled')
    assert.equal(own2.deliveryRoundId, own.deliveryRoundId, '冻结对象为同一轮次')
    const fsAfter = readFileSync(join(archDir, 'flow-state.yaml'), 'utf8')
    assert.match(fsAfter, /^\s+archive: done$/m); assert.match(fsAfter, /^\s+events: done$/m)
    assert.equal(readFileSync(recPath, 'utf8'), recRaw, 'resumeFinalize 既有留痕不重写（冻结件原字节）')
    // 父包门无毒化：cancelled 轮次不进 round_delivery_missing
    const ms = cli(repo.cwd, ['master', 'status', '--change', PARENT, '--json'])
    assert.equal(ms.status, 0, ms.out.slice(-400))
    assert.doesNotMatch(ms.out, /round_delivery_missing/)
  } finally { cleanupRepo(repo) }
})

test('轻量受管子包 v3 终裁恢复：skip_apply 标记缺失时闸门按归档侧 skip-apply.record.json 派生放行且留痕不重写', async () => {
  const repo = makeTempRepo('thin-v3-pend-gate-')
  try {
    const { child, archDir } = await archiveV3ManagedChildSkipApply(repo)
    const recPath = join(archDir, 'skip-apply.record.json')
    const recRaw = readFileSync(recPath, 'utf8')
    const { fsPath } = rewindArchivedToPendingFinalize(archDir)
    // 去掉归档 flow-state 的 skip_apply 标记 → flow.js 派生 skipApply=false，闸门必须按归档侧 record 派生
    writeFileSync(fsPath, readFileSync(fsPath, 'utf8').replace(/^skip_apply: true\n/m, ''))
    const r = cli(repo.cwd, ['flow', 'done', '--change', child])
    assert.equal(r.status, 0, '闸门必须按归档侧 skip-apply.record.json 派生 skipApply：' + r.out.slice(-1200))
    assert.doesNotMatch(r.out, /尚未集成到/, '派生生效：不得以未集成阻断')
    assert.match(r.out, /自动恢复终裁/, '走 pend.ok 终裁恢复分支')
    assert.match(readFileSync(fsPath, 'utf8'), /^\s+archive: done$/m, '恢复分支补标 archive done')
    assert.equal(readFileSync(recPath, 'utf8'), recRaw, 'resumeFinalize 不重写既有 skip-apply 留痕')
  } finally { cleanupRepo(repo) }
})

test('轻量受管子包 v3 终裁恢复 fail-closed：轮次冻结失败 exit 1 不标 done；消除已集成拦截后重入补做收敛', async () => {
  const repo = makeTempRepo('thin-v3-pend-fail-')
  try {
    const { child, archDir } = await archiveV3ManagedChildSkipApply(repo)
    const { fsPath, ownP, own } = rewindArchivedToPendingFinalize(archDir)
    // 注入「当前轮次已集成」→ cancelChildDeliveryRound 必拒 cancel_child_integrated
    const pdir = join(repo.specBase, 'changes', PARENT)
    const head = git(repo.cwd, ['rev-parse', 'HEAD'])
    const mb = loadMasterBranch(pdir, PARENT)
    mb.branches[0].integrated.push({ childId: 'c-a', deliveryRoundId: own.deliveryRoundId, repo: 'main', commit: head, at: 'x' })
    writeMasterBranch(pdir, mb)
    let r = cli(repo.cwd, ['flow', 'done', '--change', child])
    assert.equal(r.status, 1, '轮次冻结失败必须 fail-closed exit 1：' + r.out.slice(-800))
    assert.match(r.out, /轮次冻结失败/)
    assert.equal(JSON.parse(readFileSync(ownP, 'utf8')).roundState, 'delivered', '冻结失败不得假称 cancelled')
    const fsFail = readFileSync(fsPath, 'utf8')
    assert.doesNotMatch(fsFail, /^\s+archive: done$/m, '失败不得标 archive done')
    assert.doesNotMatch(fsFail, /^\s+events: done$/m, '失败不得标 events done')
    // 人工处置（回退集成记录）后重入：同一状态可收敛，幂等补做
    const mb2 = loadMasterBranch(pdir, PARENT)
    mb2.branches[0].integrated = mb2.branches[0].integrated.filter((i) => !(i.childId === 'c-a' && i.deliveryRoundId === own.deliveryRoundId))
    writeMasterBranch(pdir, mb2)
    r = cli(repo.cwd, ['flow', 'done', '--change', child])
    assert.equal(r.status, 0, r.out.slice(-1200))
    assert.match(r.out, /补做 --skip-apply 轮次冻结/)
    assert.equal(JSON.parse(readFileSync(ownP, 'utf8')).roundState, 'cancelled')
    assert.match(readFileSync(fsPath, 'utf8'), /^\s+archive: done$/m)
  } finally { cleanupRepo(repo) }
})

// ── 2026-12-25-thin-skip-apply-pre-cancelled（FR-01/02/03）：cancel-child 先行处置、再补归档 ──
// 死路实证（C3 2026-12-21-micro-sample-eval，2026-12-25 实测）：轮次已 cancelled 后 flow done --skip-apply
// 被归档子步 issueChildDeliveryRound 拒（child_cancelled_terminal 签发失败中止归档），且终写守卫只认 delivered
// ——上一变更只覆盖「归档时才 cancel」。修复：--skip-apply 对已 cancelled 轮次不重签发直接留痕归档；
// 守卫仅 archiveCtx.skipApply 显式在场时接受 cancelled（其余路径零放宽）。
test('轻量受管子包 --skip-apply 先 cancel 后归档：不重签发直接留痕归档，守卫仅旗标下接受 cancelled', async () => {
  const repo = makeTempRepo('thin-skip-pre-cancel-')
  try {
    const proposal = {
      schemaVersion: 1, mode: 'split-proposal',
      sourceRefs: [{ id: 'A0', text: '评估交付' }],
      items: [{ id: 'i-a0', sourceRef: 'A0', acceptance: 'A0 独立验收', disposition: 'split-child', targetChildId: 'c-a' }],
      children: [{ id: 'c-a', dir: `${PREFIX}-child-a`, required: false, responsibility: '评估', acceptanceRefs: ['i-a0'] }],
      dependencies: [], contracts: [],
    }
    const built = await buildParentViaRealCli(repo, { parent: PARENT, prefix: PREFIX, proposal })
    const child = built.childDirs[0]
    const { cwd, specBase } = repo
    const bc = cli(cwd, ['master', 'branch', 'create', '--change', PARENT])
    assert.equal(bc.status, 0, bc.out.slice(-400))
    const wtDir = join(specBase, '.runtime', 'worktrees', child)
    mkdirSync(wtDir, { recursive: true })
    const head = git(cwd, ['rev-parse', 'HEAD'])
    writeFileSync(join(wtDir, 'meta.json'), JSON.stringify({ changeName: child, branch: `sillyspec/${child}`, worktreePath: wtDir, baseBranch: 'main', baseHash: head, actualBaseHash: head, baselineCommit: null, baselineHash: null, baselineFiles: [], mode: 'worktree', createdAt: new Date().toISOString() }))
    const smoke = await prepareThinChildForDone(repo, child)
    // 首跑无旗标：归档门阻断（未集成），轮次已签发 delivered
    let r = cli(cwd, ['flow', 'done', '--change', child, '--acceptance', 'agent', '--evidence', smoke])
    assert.notEqual(r.status, 0); assert.match(r.out, /尚未集成到/)
    const ownP = join(specBase, 'changes', child, 'master-ownership.json')
    const own1 = JSON.parse(readFileSync(ownP, 'utf8'))
    assert.equal(own1.roundState, 'delivered', '归档门阻断前轮次已签发')
    // cancel-child 先行处置（真实 CLI）：终态冻结
    r = cli(cwd, ['master', 'cancel-child', child, '--change', PARENT, '--reason', '他路集成先行冻结（测试）', '--expect-round', own1.deliveryRoundId, '--json'])
    assert.equal(r.status, 0, r.out.slice(-400))
    const own2 = JSON.parse(readFileSync(ownP, 'utf8'))
    assert.equal(own2.roundState, 'cancelled')
    // 无旗标重入：签发仍拒（零放宽），并新增一行 --skip-apply 处方
    r = cli(cwd, ['flow', 'done', '--change', child, '--acceptance', 'agent', '--evidence', smoke])
    assert.equal(r.status, 1, r.out.slice(-600))
    assert.match(r.out, /child_cancelled_terminal/)
    assert.match(r.out, /flow done --change \S+ --skip-apply/, '签发被拒须指路 --skip-apply 留痕归档')
    assert.ok(existsSync(join(specBase, 'changes', child)), '未带旗标不得归档')
    // 守卫直调负例：archiveCtx 无 skipApply → cancelled 仍拒（其余归档路径零放宽）
    const srcDir = join(specBase, 'changes', child), destDir = join(specBase, 'changes', 'archive', child)
    await assert.rejects(
      () => verifyAndExecuteProtectedArchive({ pm: built.pm, cwd, specBase, changeName: child, srcDir, destDir, archiveCtx: { parentId: PARENT, childId: 'c-a', project: own2.project, deliveryRoundId: own2.deliveryRoundId, lane: 'lightweight' } }),
      (e) => Array.isArray(e.reasons) && e.reasons.includes('child_round_not_delivered'),
      '守卫无 skipApply 时仍只认 delivered',
    )
    assert.ok(existsSync(srcDir), '守卫拒绝：目录零移动')
    // 守卫负例（评审 P3）：pending/invalidated 即便带 skipApply:true 仍拒——放宽只认 cancelled
    const ownRaw2 = readFileSync(ownP, 'utf8')
    for (const rs of ['pending', 'invalidated']) {
      writeFileSync(ownP, JSON.stringify({ ...own2, roundState: rs }, null, 2) + '\n')
      await assert.rejects(
        () => verifyAndExecuteProtectedArchive({ pm: built.pm, cwd, specBase, changeName: child, srcDir, destDir, archiveCtx: { parentId: PARENT, childId: 'c-a', project: own2.project, deliveryRoundId: own2.deliveryRoundId, lane: 'lightweight', skipApply: true } }),
        (e) => Array.isArray(e.reasons) && e.reasons.includes('child_round_not_delivered'),
        `守卫对 ${rs} 即便带 skipApply 仍拒`,
      )
    }
    writeFileSync(ownP, ownRaw2)
    assert.ok(existsSync(srcDir), '负例全程零移动')
    // --skip-apply：不重签发直接留痕归档；cancel 幂等确认不覆写既有 cancelReason/cancelledAt
    r = cli(cwd, ['flow', 'done', '--change', child, '--acceptance', 'agent', '--evidence', smoke, '--skip-apply'])
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 8).join(' | ') || r.out.slice(-800))
    assert.match(r.out, /已终态冻结/, '归档子步须声明不重新签发（沿用既有轮次）')
    assert.doesNotMatch(r.out, /交付轮次签发：/, '不得签发新轮次')
    assert.ok(existsSync(destDir), '已归档')
    const rec = JSON.parse(readFileSync(join(destDir, 'skip-apply.record.json'), 'utf8'))
    assert.equal(rec.managedChild.childId, 'c-a')
    assert.equal(rec.managedChild.round, own2.deliveryRoundId, '留痕绑定既有轮次')
    const own3 = JSON.parse(readFileSync(join(destDir, 'master-ownership.json'), 'utf8'))
    assert.equal(own3.roundState, 'cancelled')
    assert.equal(own3.deliveryRoundId, own2.deliveryRoundId, '同一轮次（不重签发）')
    assert.equal(own3.cancelReason, own2.cancelReason, '幂等确认不覆写原 cancelReason')
    assert.equal(own3.cancelledAt, own2.cancelledAt, 'cancelledAt 不被刷新')
    const ms = cli(cwd, ['master', 'status', '--change', PARENT, '--json'])
    assert.equal(ms.status, 0, ms.out.slice(-400))
    assert.doesNotMatch(ms.out, /round_delivery_missing/, 'cancelled 轮次不毒化父包门')
    // 恢复反例（评审 P3）：preCancelled 归档搬迁后、子步补标前中断 → 重入按 skip_apply 标记 + cancelled 轮次幂等补标 done
    const fsPath = join(destDir, 'flow-state.yaml')
    const fsRaw = readFileSync(fsPath, 'utf8')
    assert.match(fsRaw, /^skip_apply: true$/m)
    writeFileSync(fsPath, fsRaw.replace(/^(\s+)archive: done$/m, '$1archive: pending').replace(/^(\s+)events: done$/m, '$1events: pending'))
    r = cli(cwd, ['flow', 'done', '--change', child])
    assert.equal(r.status, 0, r.out.slice(-800))
    assert.match(r.out, /归档恢复完成（--skip-apply）/, '恢复分支识别 cancelled 轮次直接补标 done')
    assert.match(readFileSync(fsPath, 'utf8'), /^\s+archive: done$/m)
    assert.equal(JSON.parse(readFileSync(join(destDir, 'master-ownership.json'), 'utf8')).cancelReason, own2.cancelReason, '恢复不覆写 cancelReason')
  } finally { cleanupRepo(repo) }
})
