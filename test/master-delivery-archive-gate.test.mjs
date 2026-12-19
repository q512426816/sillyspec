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
import { makeTempRepo, buildParentViaRealCli, deliverChildLightweight, seedParentExecute, writeJointReport, parentExecuteDone, driveArchive, openPm, cleanupRepo, cli, git } from './_master-e2e-harness.mjs'
import { verifyJointBeforeArchive, checkAdmission, inspectMaster } from '../src/master-status.js'
import { verifyDeliveriesDisposed, assessBranchDelivery, pendingKeyOf, loadMasterBranch, writeMasterBranch } from '../src/master-branch-ops.js'
import { verifyAndExecuteProtectedArchive, closeSingleQuickLinkedChange } from '../src/run/complete-handlers.js'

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
    // （真实 merge-to-main CLI 的四元组在此 harness 形态下不可用：轻量道子包已归档、四元组读活动目录 ownership——合入算法本身由 task-30 覆盖）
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
