/**
 * master-lifecycle-e2e.test.mjs — 完整生命周期真实 CLI e2e（2026-12-14-master-lifecycle task-12）
 *
 * 隔离临时 git 仓 + 真实 CLI 子进程：批准拆分 → 自动建包 → 子包独立选道（flow 轻量 / run 完整）→ 正式交付
 * （flow done / run execute --done 签发轮次）→ 父包 run execute --done 自动生成 joint-acceptance.json →
 * run archive 归档重验 → 成功归档；负例：清单缺失 / 双灭失 / 身份错误 / 轻量升厚 / 联验缺失 / 重开失效 / 证据替换 / 归档证据路径恢复。
 * 禁止手造最终交付状态、QA 通过记录、联合验收 JSON：全部由 CLI 写出（测试只写 agent 产物面）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync, rmSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  makeTempRepo, cli, buildParentViaRealCli, deliverChildFull, deliverChildLightweight,
  writeJointReport, seedParentExecute, seedParentExecuteCompleted, parentExecuteDone, driveArchive, cleanupRepo,
  readStage, registerStageReview, openPm, seedStage, parentArtifacts, parentProposal, simulateLegacyPhase, driveRunStage, writeChildCode, git, fillChildBrainstormSpec, CLI_SELF, commitAll,
  prepareChildLightweightSpec, runSmokeEvidence,
} from './_master-e2e-harness.mjs'

test('E2E-1 完整生命周期真实 CLI：批准拆分→自动建包→子包独立选道（flow 自动升厚 / run 完整）→交付→父 execute --done 自动联验→归档重验→归档成功（含 E2E-4/6/7/8/9 负例）', async () => {
  const repo = makeTempRepo('master-e2e-chain-')
  const parent = '2026-12-15-e2e-parent', prefix = '2026-12-15-e2e'
  const childA = `${prefix}-child-a`, childB = `${prefix}-child-b`
  const pd = () => join(repo.specBase, 'changes', parent)
  try {
    const built = await buildParentViaRealCli(repo, { parent, prefix, twoChildren: true })
    const pm = built.pm
    assert.equal(built.childDirs.length, 2)
    assert.equal(existsSync(join(repo.specBase, 'changes', childA, 'master-ownership.json')), true, '自动建包写出归属凭据')
    // 子包 B：run 完整路径交付
    const ownB = await deliverChildFull(repo, pm, childB)
    assert.equal(ownB.roundState, 'delivered'); assert.match(ownB.deliveryRoundId, /^r1-[a-f0-9]{8}$/)
    // 父包：plan/execute 进度种子 + 真实 register-stage-review 登记 execute QA（先于子包 A，以便升厚未完成态做父包侧负例）
    await seedParentExecute(repo, pm, parent)
    // 子包 A：轻量路径 + 真实自动升厚（先提交失败测试 → flow done 实测失败 → CLI 升厚 tier thick → 修复后完成）
    // E2E-5 负例（父包侧真实 CLI）：升厚未完成（子步未齐）期间父包 execute --done 不得计入交付
    let thickenBlocked = null
    const ownA = await deliverChildLightweight(repo, childA, { autoThicken: true, logDir: repo.cwd, afterAutoThicken: async () => {
      thickenBlocked = parentExecuteDone(repo, parent)
    } })
    assert.notEqual(thickenBlocked.status, 0, '升厚未完成的子包不得被父包联验计入')
    assert.ok(thickenBlocked.out.includes(`child_not_delivered:${childA}`), thickenBlocked.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    assert.ok(/子步未全部 done/.test(thickenBlocked.out), '阻断原因点名 flow-state 子步未齐：' + thickenBlocked.out.split('\n').filter((l) => /❌|原因|未交付|未齐/.test(l)).slice(0, 6).join(' | '))
    assert.equal(existsSync(join(pd(), 'joint-acceptance.json')), false)
    const archivedFlow = readFileSync(join(repo.specBase, 'changes', 'archive', childA, 'flow-state.yaml'), 'utf8')
    assert.match(archivedFlow, /^tier: thick$/m, '真实自动升厚后 tier=thick')
    assert.match(archivedFlow, /^upgrade_reason:/m)
    assert.match(archivedFlow, /^born_face: thin$/m)
    assert.equal(ownA.roundState, 'delivered')
    // E2E-6 负例：无结构化联验报告 → execute --done 回滚并打印绑定模板
    let r = parentExecuteDone(repo, parent)
    assert.notEqual(r.status, 0)
    assert.ok(r.out.includes('joint_acceptance_report_missing'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    assert.match(r.out, /kind: joint-acceptance-report/)
    assert.ok(r.out.includes('c-a') && r.out.includes(ownA.deliveryRoundId), '模板含子包 c-a 当前轮次')
    assert.equal(existsSync(join(pd(), 'joint-acceptance.json')), false, '缺报告不得落盘联验')
    // 正例：agent 写结构化报告 → execute --done 自动生成 joint-acceptance.json（含自动升厚的轻量子包）
    writeJointReport(repo, parent)
    r = parentExecuteDone(repo, parent)
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
    assert.ok(existsSync(join(pd(), 'joint-acceptance.json')), '真实 CLI 自动生成 joint-acceptance.json')
    const joint = JSON.parse(readFileSync(join(pd(), 'joint-acceptance.json'), 'utf8'))
    assert.deepEqual(joint.current.acceptanceReportRefs.map((x) => x.path), [`changes/${parent}/joint-acceptance-report.md`])
    const lanes = Object.fromEntries(joint.current.childDeliveries.map((c) => [c.childId, c]))
    assert.equal(lanes['c-a'].lane, 'lightweight', 'thick 自动升厚轻量子包按 flow 路径计入联验（P1-1）')
    assert.equal(lanes['c-b'].lane, 'full')
    assert.equal(lanes['c-a'].deliveryRoundId, ownA.deliveryRoundId); assert.equal(lanes['c-b'].deliveryRoundId, ownB.deliveryRoundId)
    assert.ok((joint.current.designBasisRefs || []).some((x) => x.path === `changes/${parent}/design.md`), '四件套另记 designBasisRefs')
    // E2E-4 负例：篡改已归档子包 A 归属身份（childId）→ run archive 入口准入阻断（child_identity_conflict），目录不动
    const ownAPath = join(repo.specBase, 'changes', 'archive', childA, 'master-ownership.json')
    const ownABackup = readFileSync(ownAPath, 'utf8')
    writeFileSync(ownAPath, JSON.stringify({ ...JSON.parse(ownABackup), childId: 'c-ghost' }, null, 2) + '\n')
    r = cli(repo.cwd, ['run', 'archive', '--change', parent])
    assert.notEqual(r.status, 0); assert.ok(r.out.includes('child_identity_conflict'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    assert.equal(existsSync(pd()), true)
    writeFileSync(ownAPath, ownABackup)
    // E2E-8 负例：子包证据内容被替换（close-receipt.md）→ run archive 入口全量证据重验阻断（evidence_sha_mismatch）
    const receipt = join(repo.specBase, 'changes', 'archive', childA, 'close-receipt.md')
    const receiptBackup = readFileSync(receipt, 'utf8')
    writeFileSync(receipt, '# 被替换的回执\n')
    r = cli(repo.cwd, ['run', 'archive', '--change', parent])
    assert.notEqual(r.status, 0); assert.ok(r.out.includes('evidence_sha_mismatch'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    assert.equal(existsSync(pd()), true)
    writeFileSync(receipt, receiptBackup)
    // E2E-7 负例：子包 B 真实 CLI 重开 execute → 轮次 invalidated → 父包归档阻断；重新交付新轮次 → 旧报告/旧联验失效 → 重验后方可
    r = cli(repo.cwd, ['run', 'execute', '--reopen', '--from-step', '完成确认', '--change', childB])
    assert.equal(r.status, 0, r.out.slice(-400))
    const ownB2 = JSON.parse(readFileSync(join(repo.specBase, 'changes', childB, 'master-ownership.json'), 'utf8'))
    assert.equal(ownB2.roundState, 'invalidated', '重开同步失效轮次')
    r = cli(repo.cwd, ['run', 'archive', '--change', parent])
    assert.notEqual(r.status, 0); assert.ok(r.out.includes('child_not_delivered'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    // 子包 B 重达标签发新轮次（真实 execute --done）
    r = cli(repo.cwd, ['run', 'execute', '--done', '--output', '重开后再完成（测试扮演 agent）', '--change', childB])
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
    const ownB3 = JSON.parse(readFileSync(join(repo.specBase, 'changes', childB, 'master-ownership.json'), 'utf8'))
    assert.equal(ownB3.roundState, 'delivered'); assert.notEqual(ownB3.deliveryRoundId, ownB.deliveryRoundId); assert.equal(ownB3.roundSeq, 2)
    // 旧报告绑定旧轮次 → 父包 --reopen 末步后 --done 阻断（joint_acceptance_report_stale/mismatch），不得用旧联验盖章
    r = cli(repo.cwd, ['run', 'execute', '--reopen', '--from-step', '完成确认', '--change', parent])
    assert.equal(r.status, 0, r.out.slice(-400))
    r = parentExecuteDone(repo, parent)
    assert.notEqual(r.status, 0); assert.ok(/joint_acceptance_report_(stale|mismatch)/.test(r.out), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    // 重写报告（绑定新轮次）→ 联验刷新
    writeJointReport(repo, parent)
    r = parentExecuteDone(repo, parent)
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
    const joint2 = JSON.parse(readFileSync(join(pd(), 'joint-acceptance.json'), 'utf8'))
    assert.equal(joint2.current.childDeliveries.find((c) => c.childId === 'c-b').deliveryRoundId, ownB3.deliveryRoundId)
    assert.ok(Array.isArray(joint2.history) && joint2.history.length >= 1, '旧联验留档 history')
    // E2E-9：子包 B 先于父独立归档（真实 CLI）→ 证据路径 changes/<child>/ 迁至 archive/ 后父包归档重映射放行
    const archB = driveArchive(repo, childB)
    assert.equal(archB.ok, true, `stage=${archB.stage} ||| ` + archB.out.slice(-1200))
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', childB)), true, '子包 B 独立归档（子包先于父）')
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', childB, 'execute-qa-review.json')), true, '完整子包 execute QA 留档副本随归档')
    assert.equal(existsSync(join(repo.specBase, 'changes', childB)), false)
    // 父包真实 run archive 全链：入口准入 + 全量证据重验（归档子包路径重映射）→ 实测门 → distill → 确认归档 → 移动注销
    const arch = driveArchive(repo, parent)
    assert.equal(arch.ok, true, `stage=${arch.stage} ||| ` + arch.out.slice(-1500))
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', parent)), true, '父包归档成功')
    assert.equal(existsSync(pd()), false)
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', parent, 'joint-acceptance.json')), true, '联验记录随父包留档')
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', parent, 'approvals', 'r1.json')), true, '独立批准回执随父包留档')
    // 归档后进度库注销（真实 CLI status 不再列该变更）
    r = cli(repo.cwd, ['status'])
    assert.equal(r.out.includes(parent), false, '归档后变更已注销')
  } finally { cleanupRepo(repo) }
})

test('E2E-2/3 负例：全部子包归档后父包清单缺失（保留回执）/ 清单与回执双灭失 → 归档与推进全部阻断（P0-1 真实 CLI 复现封堵）', async () => {
  const repo = makeTempRepo('master-e2e-p01-')
  const parent = '2026-12-15-e2e-p01-parent', prefix = '2026-12-15-e2e-p01'
  const childA = `${prefix}-child-a`
  const pd = () => join(repo.specBase, 'changes', parent)
  try {
    const built = await buildParentViaRealCli(repo, { parent, prefix, twoChildren: false })
    await deliverChildLightweight(repo, childA, { logDir: repo.cwd })
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', childA, 'master-ownership.json')), true, '唯一子包已归档')
    // 外部复现形态：父包 execute 已完成（尚无 joint-acceptance.json）→ 归档入口可达，终写守卫须阻断
    await seedParentExecuteCompleted(repo, built.pm, parent)
    // 清单缺失、回执保留：run archive（含 --done --confirm 直通形态）全部阻断、目录不动
    renameSync(join(pd(), 'master.json'), join(repo.cwd, 'master.json.bak'))
    let r = cli(repo.cwd, ['run', 'archive', '--change', parent])
    assert.notEqual(r.status, 0); assert.ok(r.out.includes('approval_without_master'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    // --done --confirm 直通形态：逐子步推进至「确认归档」时终写守卫必须阻断，目录不得被移动
    r = { status: 0 }
    for (let i = 0; i < 6 && r.status === 0; i++) r = cli(repo.cwd, ['run', 'archive', '--done', '--confirm', '--change', parent])
    assert.notEqual(r.status, 0, '终写守卫必须阻断：' + r.out.split('\n').filter((l) => /✅|📦/.test(l)).join(' | '))
    assert.ok(r.out.includes('approval_without_master'), r.out.split('\n').filter((l) => /❌|archive_guard/.test(l)).join(' | '))
    assert.equal(existsSync(pd()), true); assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', parent)), false)
    // 推进入口同判：progress 旁路（complete-stage --force，非 execute 阶段走 checkAdmission）阻断并点名识别码
    r = cli(repo.cwd, ['progress', 'complete-stage', 'plan', '--force', '--change', parent])
    assert.notEqual(r.status, 0); assert.ok(/approval_without_master/.test(r.out), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    // 清单与回执双灭失：归档子包归属为证据 → parent_relation_lost
    rmSync(join(pd(), 'approvals'), { recursive: true, force: true })
    r = cli(repo.cwd, ['run', 'archive', '--change', parent])
    assert.notEqual(r.status, 0); assert.ok(r.out.includes('parent_relation_lost'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    assert.ok(r.out.includes(`archive/${childA}`), '阻断信息点名归档子包归属证据')
    r = { status: 0 }
    for (let i = 0; i < 6 && r.status === 0; i++) r = cli(repo.cwd, ['run', 'archive', '--done', '--confirm', '--change', parent])
    assert.notEqual(r.status, 0); assert.ok(r.out.includes('parent_relation_lost'), r.out.split('\n').filter((l) => /❌|archive_guard/.test(l)).join(' | '))
    assert.equal(existsSync(pd()), true, '父包目录不得被移动')
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', parent)), false)
    // 自愈#2 形态（父目录被手工搬进 archive/ 后 run archive --done --confirm）禁止补注销
    mkdirSync(join(repo.specBase, 'changes', 'archive'), { recursive: true })
    renameSync(pd(), join(repo.specBase, 'changes', 'archive', parent))
    r = cli(repo.cwd, ['run', 'archive', '--done', '--confirm', '--change', parent])
    assert.notEqual(r.status, 0, '自愈补注销必须阻断')
    // 普通单变更零干预对照：无关系目录照常归档
    const plain = join(repo.specBase, 'changes', '2026-12-15-e2e-plain')
    mkdirSync(plain, { recursive: true }); writeFileSync(join(plain, 'plan.md'), '# plan\n')
    r = cli(repo.cwd, ['run', 'archive', '--change', '2026-12-15-e2e-plain'])
    assert.equal(r.status, 0, '普通单变更归档入口零干预：' + r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
  } finally { cleanupRepo(repo) }
})

test('E2E-10 对抗审查返修：父包先于完整子包归档后子包仍可独立归档（P1-B）；混合角色目录归档阻断（P0-A）', async () => {
  const repo = makeTempRepo('master-e2e-p1b-')
  const parent = '2026-12-15-e2e-p1b-parent', prefix = '2026-12-15-e2e-p1b'
  const childA = `${prefix}-child-a`
  const pd = () => join(repo.specBase, 'changes', parent)
  try {
    const built = await buildParentViaRealCli(repo, { parent, prefix, twoChildren: false })
    await deliverChildFull(repo, built.pm, childA)
    await seedParentExecute(repo, built.pm, parent)
    writeJointReport(repo, parent)
    let r = parentExecuteDone(repo, parent)
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
    assert.equal(existsSync(join(pd(), 'joint-acceptance.json')), true)
    // 父包先归档（子包仍活动且已交付）：守卫允许
    const archP = driveArchive(repo, parent)
    assert.equal(archP.ok, true, `stage=${archP.stage} ||| ` + archP.out.slice(-1200))
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', parent, 'master.json')), true)
    assert.equal(existsSync(join(repo.specBase, 'changes', childA, 'master-ownership.json')), true, '子包仍活动')
    // 子包随后独立归档：父包身份回退 changes/archive/<parent>/ 解析，不再误判 parent_relation_lost
    const archC = driveArchive(repo, childA)
    assert.equal(archC.ok, true, `stage=${archC.stage} ||| ` + archC.out.slice(-1200))
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', childA, 'master-ownership.json')), true, '子包归档成功')
  } finally { cleanupRepo(repo) }
  // P0-A：向已联验父包目录植入 master-ownership.json → run archive 入口 mixed_role 阻断、目录不动
  const repo2 = makeTempRepo('master-e2e-mixed-')
  const parent2 = '2026-12-15-e2e-mix-parent', prefix2 = '2026-12-15-e2e-mix'
  try {
    const built = await buildParentViaRealCli(repo2, { parent: parent2, prefix: prefix2, twoChildren: false })
    await deliverChildLightweight(repo2, `${prefix2}-child-a`, {})
    await seedParentExecute(repo2, built.pm, parent2)
    writeJointReport(repo2, parent2)
    let r = parentExecuteDone(repo2, parent2)
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
    const master = JSON.parse(readFileSync(join(repo2.specBase, 'changes', parent2, 'master.json'), 'utf8'))
    // 先初始化 archive 阶段（渲染通过：此刻联验有效），确保后续 --done --confirm 直通真正触达终写守卫而非「无阶段数据」假失败
    r = cli(repo2.cwd, ['run', 'archive', '--change', parent2])
    assert.equal(r.status, 0, 'archive 阶段初始化：' + r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    writeFileSync(join(repo2.specBase, 'changes', parent2, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: master.project, parentId: parent2, childId: parent2, publishedRevision: 1, roundSeq: 1, deliveryRoundId: 'r1-00112233', roundState: 'delivered' }, null, 2) + '\n')
    r = cli(repo2.cwd, ['run', 'archive', '--change', parent2])
    assert.notEqual(r.status, 0); assert.ok(r.out.includes('mixed_role'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    // 删除联验记录后混合目录仍不得以子包分支绕过父包联验重验（终写守卫；阶段已初始化，直通真正到达守卫）
    rmSync(join(repo2.specBase, 'changes', parent2, 'joint-acceptance.json'), { force: true })
    r = { status: 0 }
    for (let i = 0; i < 6 && r.status === 0; i++) r = cli(repo2.cwd, ['run', 'archive', '--done', '--confirm', '--change', parent2])
    assert.notEqual(r.status, 0)
    assert.ok(/mixed_role|archive_guard/.test(r.out), '终写守卫以 mixed_role 阻断：' + r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    assert.equal(existsSync(join(repo2.specBase, 'changes', parent2)), true, '混合目录不得被归档')
    assert.equal(existsSync(join(repo2.specBase, 'changes', 'archive', parent2)), false)
    // 终轮审查 P1-1 洗白变体：双灭失后植入归属（指向不存在父包）→ 渲染 mixed_role；--done --confirm 直通不得移动目录
    rmSync(join(repo2.specBase, 'changes', parent2, 'master.json'), { force: true })
    rmSync(join(repo2.specBase, 'changes', parent2, 'approvals'), { recursive: true, force: true })
    writeFileSync(join(repo2.specBase, 'changes', parent2, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: master.project, parentId: '2026-12-14-nonexistent-parent', childId: 'c-ghost', publishedRevision: 1, roundSeq: 1, deliveryRoundId: 'r1-00112233', roundState: 'delivered' }, null, 2) + '\n')
    r = cli(repo2.cwd, ['run', 'archive', '--change', parent2])
    assert.notEqual(r.status, 0); assert.ok(r.out.includes('mixed_role'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    r = { status: 0 }
    for (let i = 0; i < 6 && r.status === 0; i++) r = cli(repo2.cwd, ['run', 'archive', '--done', '--confirm', '--change', parent2])
    assert.notEqual(r.status, 0)
    assert.equal(existsSync(join(repo2.specBase, 'changes', parent2)), true, '洗白为子包的父包目录不得被归档')
    assert.equal(existsSync(join(repo2.specBase, 'changes', 'archive', parent2)), false)
  } finally { cleanupRepo(repo2) }
})

// ============ Wave 7（2026-12-16 外部核查返修：D-013@v1～D-015@v1）真实 CLI 正负例 ============

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const jointBytes = (repo, parent) => readFileSync(join(repo.specBase, 'changes', parent, 'joint-acceptance.json'), 'utf8')

test('E2E-11 真实 CLI（D-013@v1）：QA pass→联验→新登记 QA fail→run archive 硬阻断（目录未移动/进度未注销/原 joint 字节保留）→reopen 重验被拦→再登记 pass→新 joint（history 含旧结论）→归档成功', async () => {
  const repo = makeTempRepo('master-e2e-w7qa-')
  const parent = '2026-12-16-e2e-parent', prefix = '2026-12-16-e2e'
  const pd = () => join(repo.specBase, 'changes', parent)
  try {
    const built = await buildParentViaRealCli(repo, { parent, prefix, twoChildren: false })
    const pm = built.pm
    const child = built.childDirs[0]
    await deliverChildFull(repo, pm, child, { fn: 'sub', testFile: 'test/sub.test.mjs', expr: 'a - b', expected: -1 })
    await seedParentExecute(repo, pm, parent)
    writeJointReport(repo, parent)
    let r = parentExecuteDone(repo, parent)
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
    const joint0 = jointBytes(repo, parent)
    const j0 = JSON.parse(joint0)
    // 先初始化 archive 阶段（渲染通过：此刻 QA 与联验有效），确保后续 --done --confirm 直通真正触达终写守卫而非「无阶段数据」假失败
    r = cli(repo.cwd, ['run', 'archive', '--change', parent])
    assert.equal(r.status, 0, 'archive 阶段初始化：' + r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    // 追加新的 execute QA fail 登记（真实 CLI：新 run 目录 + marker 重写；旧 QA 文件仍在场且 SHA 不变）
    await sleep(1100)
    const rr = registerStageReview(repo, parent, 'execute', { specVerdict: 'fail', qualityVerdict: 'pass' })
    assert.equal(rr.status, 0, rr.out.slice(-300))
    assert.notEqual(jointBytes(repo, parent), undefined)
    assert.equal(JSON.parse(joint0).current.parentQaSha256, j0.current.parentQaSha256)
    r = cli(repo.cwd, ['run', 'archive', '--change', parent])
    assert.notEqual(r.status, 0, '最新 QA fail 后 run archive 必须 exit≠0（修复前 exit 0 并归档）')
    assert.ok(r.out.includes('parent_qa_not_pass'), r.out.split('\n').filter((l) => /❌|⛔/.test(l)).join(' | '))
    assert.ok(r.out.includes('parent_qa_superseded'), '须同时指出旧联合结论被更新登记取代')
    assert.equal(existsSync(pd()), true, '父包目录未移动')
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', parent)), false)
    assert.equal(jointBytes(repo, parent), joint0, '原联合证据字节保留')
    assert.ok(cli(repo.cwd, ['status']).out.includes(parent), '进度未注销（status 仍列父包）')
    // --done --confirm 直通终写守卫（阶段已初始化，逐步推进直至确认归档步触达守卫）：锁内同判阻断，目录不动、不注销
    let guardHit = null
    for (let i = 0; i < 6; i++) {
      r = cli(repo.cwd, ['run', 'archive', '--done', '--confirm', '--output', '尝试归档（测试扮演 agent）', '--change', parent])
      if (r.status !== 0) { guardHit = r; break }
    }
    assert.ok(guardHit, '--done --confirm 必须在某步被阻断而非走完归档')
    assert.ok(guardHit.out.includes('parent_qa_not_pass'), guardHit.out.split('\n').filter((l) => /❌|⛔/.test(l)).join(' | '))
    assert.equal(existsSync(pd()), true, '终写守卫阻断：父包目录未移动')
    assert.ok(cli(repo.cwd, ['status']).out.includes(parent), '进度未注销')
    // 重验：父包 execute --reopen 末步 → --done：当前 QA fail → 采集阻断
    r = cli(repo.cwd, ['run', 'execute', '--reopen', '--from-step', '完成确认', '--change', parent])
    assert.equal(r.status, 0, r.out.slice(-400))
    r = parentExecuteDone(repo, parent)
    assert.notEqual(r.status, 0)
    assert.ok(r.out.includes('parent_qa_not_pass'), r.out.split('\n').filter((l) => /❌|⛔/.test(l)).join(' | '))
    assert.equal(jointBytes(repo, parent), joint0, '重验被拦时旧 joint 不被改写')
    // 再登记 QA pass（真实 CLI）→ 旧联合结论仍失效（superseded）→ --done 以当前登记重新采集：新 joint，history 保留旧结论
    await sleep(1100)
    const rp = registerStageReview(repo, parent, 'execute')
    assert.equal(rp.status, 0, rp.out.slice(-300))
    r = cli(repo.cwd, ['run', 'archive', '--change', parent])
    assert.notEqual(r.status, 0); assert.ok(r.out.includes('parent_qa_superseded'), '新登记 pass 亦须重验：' + r.out.split('\n').filter((l) => /❌|⛔/.test(l)).join(' | '))
    r = parentExecuteDone(repo, parent)
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
    const j2 = JSON.parse(jointBytes(repo, parent))
    assert.equal(j2.history.length, 1); assert.equal(j2.history[0].parentQaRef, j0.current.parentQaRef)
    assert.notEqual(j2.current.parentQaRef, j0.current.parentQaRef)
    // generateStageReviewRunId 按当前系统日期拼 runId——不得写死测试编写当天日期（2026-12-21-master-e2e-fixture-drift）
    assert.match(String(j2.current.parentQaRef), /review-\d{4}-\d{2}-\d{2}-\d{6}/)
    const arch = driveArchive(repo, parent)
    assert.equal(arch.ok, true, `stage=${arch.stage} ||| ` + arch.out.slice(-1500))
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', parent)), true, '重验后归档成功')
  } finally { cleanupRepo(repo) }
})

test('E2E-12 真实 CLI（D-014@v1）：父归档后子包 execute --reopen / progress complete-stage plan --force 阻断且 ownership 与进度零变化；子包 run archive 兼容通过', async () => {
  const repo = makeTempRepo('master-e2e-w7frozen-')
  const parent = '2026-12-16-e2e-parent', prefix = '2026-12-16-e2e'
  const pd = () => join(repo.specBase, 'changes', parent)
  try {
    const built = await buildParentViaRealCli(repo, { parent, prefix, twoChildren: false })
    const pm = built.pm
    const child = built.childDirs[0]
    const own1 = await deliverChildFull(repo, pm, child, { fn: 'sub', testFile: 'test/sub.test.mjs', expr: 'a - b', expected: -1 })
    await seedParentExecute(repo, pm, parent)
    writeJointReport(repo, parent)
    let r = parentExecuteDone(repo, parent)
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
    const arch = driveArchive(repo, parent)
    assert.equal(arch.ok, true, `stage=${arch.stage} ||| ` + arch.out.slice(-1500))
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', parent)), true, '父包归档')
    assert.equal(existsSync(join(repo.specBase, 'changes', child)), true, '完整子包仍在 changes/（子包后归档形态）')
    const ownPath = join(repo.specBase, 'changes', child, 'master-ownership.json')
    const ownBefore = readFileSync(ownPath, 'utf8')
    const execBefore = await readStage(pm, repo.cwd, child, 'execute')
    assert.equal(execBefore.status, 'completed')
    // 重开 execute → 阻断（修复前 exit 0 → invalidated → 再 --done 签发 r2）
    r = cli(repo.cwd, ['run', 'execute', '--reopen', '--from-step', '完成确认', '--change', child])
    assert.notEqual(r.status, 0, '父归档后子包重开必须 exit≠0')
    assert.ok(r.out.includes('child_delivery_frozen_parent_archived'), r.out.split('\n').filter((l) => /❌|⛔/.test(l)).join(' | '))
    assert.ok(/另立/.test(r.out), '给恢复指引：后续需求另立变更')
    assert.equal(readFileSync(ownPath, 'utf8'), ownBefore, 'ownership 字节不变（roundState 保持 delivered r1）')
    assert.equal(JSON.parse(readFileSync(ownPath, 'utf8')).deliveryRoundId, own1.deliveryRoundId)
    const execAfter = await readStage(pm, repo.cwd, child, 'execute')
    assert.equal(execAfter.status, 'completed'); assert.equal(execAfter.revision, execBefore.revision, '进度零变化（未重开）')
    // 强制推进旁路：progress complete-stage plan --force → 拒
    r = cli(repo.cwd, ['progress', 'complete-stage', 'plan', '--force', '--change', child])
    assert.notEqual(r.status, 0)
    assert.ok(r.out.includes('child_delivery_frozen_parent_archived'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    // 独立对抗审查返修（P1-1/P2-1）：父包名目录复活不击穿冻结；progress reset / run --reset 对冻结子包零写入
    mkdirSync(pd(), { recursive: true })
    r = cli(repo.cwd, ['run', 'execute', '--reopen', '--from-step', '完成确认', '--change', child])
    assert.notEqual(r.status, 0, '父包名空目录复活不得击穿冻结'); assert.ok(r.out.includes('child_delivery_frozen_parent_archived'), r.out.split('\n').filter((l) => /❌|⛔/.test(l)).join(' | '))
    rmSync(pd(), { recursive: true, force: true })
    writeFileSync(join(repo.specBase, 'local.yaml'), '# 测试最小配置（flow start 全新路径前置）' + String.fromCharCode(10))
    r = cli(repo.cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', parent, '--no-prestage', '--input', '复活已归档父包名验证\n\n成功标准：\n- 标准一\n- 标准二'])
    assert.equal(r.status, 2, '已归档变更名不得被 flow start 复活：' + r.out.slice(-300))
    assert.ok(r.out.includes('已归档'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    assert.equal(existsSync(pd()), false, 'flow start 复活零写盘')
    r = cli(repo.cwd, ['progress', 'reset', '--stage', 'execute', '--change', child])
    assert.notEqual(r.status, 0, 'progress reset 对冻结子包必须 exit≠0')
    assert.ok(r.out.includes('child_delivery_frozen_parent_archived'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    r = cli(repo.cwd, ['run', 'execute', '--reset', '--change', child])
    assert.notEqual(r.status, 0, 'run execute --reset 对冻结子包必须 exit≠0')
    assert.ok(r.out.includes('child_delivery_frozen_parent_archived'), r.out.split('\n').filter((l) => /❌|⛔/.test(l)).join(' | '))
    assert.equal((await readStage(pm, repo.cwd, child, 'execute')).status, 'completed', 'reset 被拒后进度零变化')
    assert.equal(readFileSync(ownPath, 'utf8'), ownBefore, 'ownership 字节不变')
    // 受管父包 archive 阶段禁止经 progress complete-stage 旁路标完成（P2-5，DB-only 假终态）
    r = cli(repo.cwd, ['progress', 'complete-stage', 'archive', '--force', '--change', child])
    assert.notEqual(r.status, 0, '受管子包 archive 阶段不得被 progress 旁路标完成'); assert.ok(r.out.includes('禁止经旁路标记完成'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    // 兼容：父归档后子包继续正常归档
    const archChild = driveArchive(repo, child)
    assert.equal(archChild.ok, true, `stage=${archChild.stage} ||| ` + archChild.out.slice(-1500))
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', child)), true, '子包归档成功（父归档后兼容）')
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', child, 'execute-qa-review.json')), true)
  } finally { cleanupRepo(repo) }
})

test('E2E-13 真实 CLI（D-015@v1）：已交付完整子包 flow start / flow approve exit 2 零写盘；未交付兄弟子包 flow start 收编与轻量交付不受影响', async () => {
  const repo = makeTempRepo('master-e2e-w7flow-')
  const parent = '2026-12-16-e2e-parent', prefix = '2026-12-16-e2e'
  try {
    const built = await buildParentViaRealCli(repo, { parent, prefix, twoChildren: true })
    const pm = built.pm
    const [childA, childB] = built.childDirs
    const ownA = await deliverChildFull(repo, pm, childA, { fn: 'sub', testFile: 'test/sub.test.mjs', expr: 'a - b', expected: -1 })
    assert.equal(ownA.roundState, 'delivered')
    const cdA = join(repo.specBase, 'changes', childA)
    const ownBefore = readFileSync(join(cdA, 'master-ownership.json'), 'utf8')
    let r = cli(repo.cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', childA, '--no-prestage'])
    assert.equal(r.status, 2, `已交付完整子包 flow start 必须 exit 2（修复前 exit 0 收编）：${r.out.slice(-300)}`)
    assert.ok(r.out.includes('child_delivered_lane_frozen'), r.out.split('\n').filter((l) => /❌/.test(l)).join(' | '))
    assert.equal(existsSync(join(cdA, 'flow-state.yaml')), false, '不得写入 flow-state.yaml')
    r = cli(repo.cwd, ['flow', 'approve', '--change', childA, '--user-confirmed'])
    assert.equal(r.status, 2, r.out.slice(-300))
    assert.equal(existsSync(join(cdA, 'flow-state.yaml')), false, 'flow approve 不得旁路创建 flow-state')
    assert.equal(readFileSync(join(cdA, 'master-ownership.json'), 'utf8'), ownBefore, 'ownership 零变化')
    // 未交付兄弟子包：flow start 收编骨架 + 轻量交付不受影响
    const ownB = await deliverChildLightweight(repo, childB, { fn: 'multiply', testFile: 'test/multiply.test.mjs', expr: 'a * b', expected: 6, fr: { title: 'multiply 导出', then: '必须返回乘积', testName: 'multiply 返回乘积' } })
    assert.equal(ownB.roundState, 'delivered')
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', childB, 'flow-state.yaml')), true)
    // 父包视角：子包 A 仍按 run 路径计入交付（flow start 零污染）
    await seedParentExecute(repo, pm, parent)
    writeJointReport(repo, parent)
    r = parentExecuteDone(repo, parent)
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
    const joint = JSON.parse(readFileSync(join(repo.specBase, 'changes', parent, 'joint-acceptance.json'), 'utf8'))
    const lanes = Object.fromEntries(joint.current.childDeliveries.map((c) => [c.childDir, c]))
    assert.equal(lanes[childA].lane, 'full'); assert.equal(lanes[childA].deliveryRoundId, ownA.deliveryRoundId)
    assert.equal(lanes[childB].lane, 'lightweight')
  } finally { cleanupRepo(repo) }
})

test('E2E-14 真实 CLI（D-013@v1）：手造自洽 joint（parentQaRef 指向自造文件 / evidenceRefs 指向非派生文件）经 run archive --done --confirm 在终写守卫阻断，目录不动、不注销', async () => {
  const repo = makeTempRepo('master-e2e-w7forge-')
  const parent = '2026-12-16-e2e-parent', prefix = '2026-12-16-e2e'
  const pd = () => join(repo.specBase, 'changes', parent)
  try {
    const built = await buildParentViaRealCli(repo, { parent, prefix, twoChildren: false })
    const pm = built.pm
    const child = built.childDirs[0]
    await deliverChildLightweight(repo, child)
    await seedParentExecute(repo, pm, parent)
    writeJointReport(repo, parent)
    let r = parentExecuteDone(repo, parent)
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
    const jointPath = join(pd(), 'joint-acceptance.json')
    const j = JSON.parse(readFileSync(jointPath, 'utf8'))
    // ① parentQaRef 改为自造文件（内容自洽、SHA 吻合）——当前登记仍是 runtime 评审 → superseded
    const { createHash } = await import('node:crypto')
    const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
    const fakeQa = join(pd(), 'fake-qa.json')
    writeFileSync(fakeQa, JSON.stringify({ ...j.current, note: '自造' }, null, 2) + '\n')
    const j1 = structuredClone(j)
    j1.current.parentQaRef = `changes/${parent}/fake-qa.json`
    j1.current.parentQaSha256 = sha(fakeQa)
    writeFileSync(jointPath, JSON.stringify(j1, null, 2) + '\n')
    r = cli(repo.cwd, ['run', 'archive', '--change', parent])
    assert.notEqual(r.status, 0); assert.ok(/parent_qa_superseded|parent_qa_registration/.test(r.out), r.out.split('\n').filter((l) => /❌|⛔/.test(l)).join(' | '))
    // ② evidenceRefs 替换为非派生文件（README.md，SHA 自洽）→ child_evidence_unexpected + incomplete
    const j2 = structuredClone(j)
    const readme = join(repo.cwd, 'README.md')
    j2.current.childDeliveries[0].evidenceRefs = [{ path: 'README.md', sha256: sha(readme) }]
    writeFileSync(jointPath, JSON.stringify(j2, null, 2) + '\n')
    // 初始化 archive 阶段（渲染入口准入会先拦）后 --done --confirm 直通终写守卫：锁内同判
    r = cli(repo.cwd, ['run', 'archive', '--change', parent])
    assert.notEqual(r.status, 0); assert.ok(r.out.includes('child_evidence_unexpected'), r.out.split('\n').filter((l) => /❌|⛔/.test(l)).join(' | '))
    assert.equal(existsSync(pd()), true, '父包目录不动')
    assert.ok(cli(repo.cwd, ['status']).out.includes(parent), '进度未注销')
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', parent)), false)
    // 恢复真实 joint → 归档放行（证明阻断来自证据核验而非其他面）
    writeFileSync(jointPath, JSON.stringify(j, null, 2) + '\n')
    const arch = driveArchive(repo, parent)
    assert.equal(arch.ok, true, `stage=${arch.stage} ||| ` + arch.out.slice(-1500))
  } finally { cleanupRepo(repo) }
})

// ============ Wave 8（2026-12-16 外部核查追加：D-016@v1 依赖阶段协议）真实 CLI ============

test('E2E-15 真实 CLI（D-016@v1）：phase=build 已批准依赖（真实案例形态）→ 下游 brainstorm/flow 入口全阶段阻断并列未交付上游 → 合法 phase=execute 时 brainstorm/plan 放行、execute 受约束 → 部分上游仍阻断 → 上游重开后重新约束 → 全部上游放行签发轮次；新提案 phase=build 在确认拆分前被结构校验拦；next 与准入一致', async () => {
  const parent = '2026-12-16-e2e-parent', prefix = '2026-12-16-e2e'
  const repo = makeTempRepo('master-e2e-w8dep-')
  try {
    // 真实 CLI 建包（确认拆分批准）时依赖用合法 phase=execute 通过新校验；随后模拟历史形态（旧规则下已批准的 phase=build）
    const built = await buildParentViaRealCli(repo, { parent, prefix, threeChildren: true, deps: [{ from: 'c-a', to: 'c-c', phase: 'execute' }, { from: 'c-b', to: 'c-c', phase: 'execute' }] })
    const pm = built.pm
    const [A, B, C] = built.childDirs
    await simulateLegacyPhase(repo, parent, [{ from: 'c-a', to: 'c-c', phase: 'build' }, { from: 'c-b', to: 'c-c', phase: 'build' }])
    const errLines = (out) => out.split('\n').filter((l) => /❌|⛔/.test(l)).join(' | ')
    // ① 真实案例形态：T1/P1 均未交付 → P2（C）brainstorm 推进、flow start 全部阻断并给诊断与重提案指引
    // 阶段完成门在末步 --done 触发准入（中间探索步可推进，阶段不得完成）：brainstorm 全步驱动须在末步被依赖阻断
    const dBr = await driveRunStage(repo, pm, C, 'brainstorm')
    assert.equal(dBr.ok, false, '下游 brainstorm 阶段完成必须被依赖阻断（修复前放行）')
    assert.ok(dBr.out.includes('dependency_unmet:c-a') && dBr.out.includes('dependency_unmet:c-b'), '阻断并列全部未交付上游：' + errLines(dBr.out))
    assert.ok(dBr.out.includes('dependency_phase_unknown:build') && /重提案/.test(dBr.out), '诊断与重提案指引：' + dBr.out.split('\n').filter((l) => /phase|重提案/.test(l)).slice(0, 3).join(' | '))
    let r = { status: 0, out: '' }
    r = cli(repo.cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', C, '--no-prestage'])
    assert.equal(r.status, 2, 'flow 入口按 plan 核依赖须阻断：' + r.out.slice(-300))
    assert.ok(r.out.includes('dependency_unmet:c-a'), errLines(r.out))
    r = cli(repo.cwd, ['next'])
    assert.ok(!new RegExp(`run brainstorm --change ${C}\\b`).test(r.out), 'next 不得推荐受阻子包：' + r.out.slice(0, 400))
    assert.ok(/受阻/.test(r.out) && /child-a|child-b/.test(r.out), 'next 列受阻与上游：' + r.out.split('\n').filter((l) => /受阻/.test(l)).join(' | '))
    // ② 合法 phase=execute（模拟 r2 修订批准落地后的清单形态）：下游 brainstorm/plan 可提前推进，execute 受约束
    await simulateLegacyPhase(repo, parent, [{ from: 'c-a', to: 'c-c', phase: 'execute' }, { from: 'c-b', to: 'c-c', phase: 'execute' }])
    let errMsg = null
    try { await deliverChildFull(repo, pm, C, { fn: 'sub', testFile: 'test/sub.test.mjs', expr: 'a - b', expected: -1 }) } catch (e) { errMsg = e.message }
    assert.ok(errMsg && /execute 驱动失败/.test(errMsg) && /dependency_unmet:c-a/.test(errMsg) && /dependency_unmet:c-b/.test(errMsg), 'execute 依赖不拦 brainstorm/plan、只拦 execute：' + String(errMsg).slice(0, 400))
    assert.equal(existsSync(join(repo.specBase, 'changes', C, 'master-ownership.json')), true)
    assert.notEqual(JSON.parse(readFileSync(join(repo.specBase, 'changes', C, 'master-ownership.json'), 'utf8')).roundState, 'delivered', 'execute 未放行不得签发交付轮次')
    // ③ 交付 T1（真实 run 完整路径）→ P2 仍阻断并准确列剩余 P1
    await deliverChildFull(repo, pm, A, { fn: 'sub', testFile: 'test/sub.test.mjs', expr: 'a - b', expected: -1 })
    r = cli(repo.cwd, ['run', 'execute', '--done', '--output', '上游部分交付后再试', '--change', C])
    assert.ok(r.status !== 0 && r.out.includes('dependency_unmet:c-b') && !r.out.includes('dependency_unmet:c-a'), '部分上游交付后仍阻断并列剩余：' + errLines(r.out))
    // ④ 上游 T1 真实重开 → 轮次 invalidated → 下游 execute 重新受约束（列 c-a 与 c-b）
    r = cli(repo.cwd, ['run', 'execute', '--reopen', '--from-step', '完成确认', '--change', A])
    assert.equal(r.status, 0, r.out.slice(-300))
    r = cli(repo.cwd, ['run', 'execute', '--done', '--output', '上游重开后再试', '--change', C])
    assert.ok(r.status !== 0 && r.out.includes('dependency_unmet:c-a') && r.out.includes('dependency_unmet:c-b'), '上游轮次失效后下游重新受约束：' + errLines(r.out))
    // ⑤ 上游重新交付 + 另一上游轻量交付 → 下游 execute 放行并签发轮次
    r = cli(repo.cwd, ['run', 'execute', '--done', '--output', '上游重新完成', '--change', A])
    assert.equal(r.status, 0, errLines(r.out))
    r = cli(repo.cwd, ['run', 'execute', '--done', '--output', '仍缺 P1', '--change', C])
    assert.ok(r.status !== 0 && r.out.includes('dependency_unmet:c-b'), errLines(r.out))
    await deliverChildLightweight(repo, B, { fn: 'multiply', testFile: 'test/multiply.test.mjs', expr: 'a * b', expected: 6, fr: { title: 'multiply 导出', then: '必须返回乘积', testName: 'multiply 返回乘积' } })
    r = cli(repo.cwd, ['run', 'execute', '--done', '--output', '上游齐备后完成', '--change', C])
    assert.equal(r.status, 0, '全部上游有效交付后放行：' + errLines(r.out))
    assert.equal(JSON.parse(readFileSync(join(repo.specBase, 'changes', C, 'master-ownership.json'), 'utf8')).roundState, 'delivered')
    r = cli(repo.cwd, ['next'])
    assert.ok(!/受阻/.test(r.out.split('\n').filter((l) => /child-c/.test(l)).join(' | ')), '上游交付后 next 不再标受阻：' + r.out.slice(0, 300))
    // ⑥ 新提案 phase=build 在确认拆分前被结构校验拦截（新承诺面；平台仓真实案例形态不可再经新 CLI 产生）
    const repo2 = makeTempRepo('master-e2e-w8bad-')
    try {
      const parent2 = '2026-12-16-e2e-parent'
      const pm2 = await openPm(repo2.specBase)
      await pm2.init(repo2.cwd); await pm2.initChange(repo2.cwd, parent2)
      let q = cli(repo2.cwd, ['run', 'brainstorm', '--change', parent2])
      assert.equal(q.status, 0)
      const prog = await pm2.read(repo2.cwd, parent2)
      const names = prog.stages.brainstorm.steps.map((s) => s.name)
      await seedStage(pm2, repo2.cwd, parent2, 'brainstorm', [
        { name: names[0], status: 'completed', completedAt: '2026/12/15 00:00:00' },
        { name: names[1], status: 'completed', completedAt: '2026/12/15 00:00:00' },
        { name: names[2], status: 'waiting', waitReason: '确认拆分', waitRound: 1 },
        ...names.slice(3).map((n) => ({ name: n, status: 'pending' })),
      ])
      const cd2 = join(repo2.specBase, 'changes', parent2); mkdirSync(cd2, { recursive: true })
      writeFileSync(join(cd2, 'delivery-proposal.json'), JSON.stringify(parentProposal('2026-12-16-bad', true, { deps: [{ from: 'c-a', to: 'c-b', phase: 'build' }] }), null, 2))
      parentArtifacts(cd2, parent2)
      q = cli(repo2.cwd, ['run', 'brainstorm', '--continue', '--answer', '确认拆分', '--change', parent2])
      assert.notEqual(q.status, 0, 'phase=build 新提案必须被结构校验拦截')
      assert.ok(/作用阶段非法.*build/.test(q.out), q.out.split('\n').filter((l) => /❌|⛔|非法/.test(l)).join(' | '))
      assert.equal(existsSync(join(cd2, 'master.json')), false, '非法 phase 不得建包/发布 active')
    } finally { cleanupRepo(repo2) }
  } finally { cleanupRepo(repo) }
})

test('E2E-16 真实 CLI（D-016@v1 审查返修）：轻量跑道对 archive 阶段依赖在 flow done 入口/归档子步阻断（零副作用不签轮次不归档），上游交付后放行；brainstorm 阶段依赖阻断 flow start', async () => {
  const parent = '2026-12-16-e2e-parent', prefix = '2026-12-16-e2e'
  const errLines = (out) => out.split('\n').filter((l) => /❌|⛔/.test(l)).join(' | ')
  // ① archive 阶段依赖：A→B phase=archive，A 未交付 → flow start B 放行（探索/设计/实施允许）、flow done B 入口阻断、不签轮次不归档；交付 A 后放行
  {
    const repo = makeTempRepo('master-e2e-w8arch-')
    try {
      const built = await buildParentViaRealCli(repo, { parent, prefix, deps: [{ from: 'c-a', to: 'c-b', phase: 'archive' }] })
      const pm = built.pm
      const [A, B] = built.childDirs
      let r = cli(repo.cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', B, '--no-prestage'])
      assert.equal(r.status, 0, 'archive 依赖不拦 flow 入口：' + r.out.slice(-300))
      // 推进到 flow done（补 Design Record/FR/approve/改码）——用 deliverChildLightweight 的前置步骤但期望 done 被拦
      const cd = join(repo.specBase, 'changes', B)
      let d = readFileSync(join(cd, 'design.md'), 'utf8')
      d = d.replace(/(## 做法概述\n\n(?:[^\n]*\n)*?\n)/, `$1新增 multiply 并导出，附单测。\n\n`)
        .replace(/(## 接口契约\n\n(?:[^\n]*\n)*?\n)/, `$1- 新增 \`multiply\` @app.js\n`)
        .replace(/(## 边界与并发[^\n]*\n\n(?:[^\n]*\n)*?\n)/, '$1四问均不适用：纯函数无状态。\n\n')
        .replace(/(## 风险与死路\n\n(?:[^\n]*\n)*?\n)/, '$1风险：无；未尝试其他方案。\n\n')
      d = d.replace(/\s*$/, `\n| 调用 multiply | 必须返回乘积 | 高 | FR-01 | — |\n`)
      writeFileSync(join(cd, 'design.md'), d)
      let q = readFileSync(join(cd, 'requirements.md'), 'utf8')
      q = q.replace(/<!--SKELETON:TODO[\s\S]*?-->\n/, '').replace('| 待子包 brainstorm 明确 | 待补充 |', '| 开发者 | 使用新函数 |')
      q = q.replace(/### FR-01: 待子包 brainstorm 完善[^\n]*\nGiven[^\n]*\nWhen[^\n]*\nThen[^\n]*/, '### FR-01: multiply 导出\nGiven 两个数字\nWhen 调用 multiply\nThen 必须返回乘积')
      q = q.replace('- 兼容性：待子包 brainstorm 明确', '- 兼容性：既有导出不变')
      q = q.replace(/FR-01: （待填[^\n]*/, 'FR-01: test/multiply.test.mjs「multiply 返回乘积」')
      writeFileSync(join(cd, 'requirements.md'), q)
      writeFileSync(join(cd, 'tasks.md'), readFileSync(join(cd, 'tasks.md'), 'utf8').replace(/<!--SKELETON:TODO[\s\S]*?-->\n/, '').replace(/- \[ \] task-01: 待 plan 阶段展开[^\n]*/, '- [x] task-01: 新增 multiply 导出与单测'))
      r = cli(repo.cwd, ['flow', 'verify-drafts', '--change', B]); assert.equal(r.status, 0, r.out.slice(-500))
      r = cli(repo.cwd, ['flow', 'approve', '--change', B, '--user-confirmed']); assert.equal(r.status, 0, r.out.slice(-300))
      writeChildCode(repo, { fn: 'multiply', testFile: 'test/multiply.test.mjs', expr: 'a * b', expected: 6, testName: 'multiply 返回乘积', change: B })
      const smoke = join(tmpdir(), `smoke-${B}-${process.pid}.log`)
      try { execFileSync(process.execPath, ['--test', 'test/multiply.test.mjs'], { cwd: repo.cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } catch { /* 记录用 */ }
      writeFileSync(smoke, `node --test test/multiply.test.mjs\nexit=0\n`)
      r = cli(repo.cwd, ['flow', 'done', '--change', B, '--acceptance', 'agent', '--evidence', smoke])
      assert.notEqual(r.status, 0, 'archive 阶段依赖未满足时 flow done 必须阻断（修复前放行并归档签发轮次）')
      assert.ok(r.out.includes('dependency_unmet:c-a'), errLines(r.out))
      assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', B)), false, '不得归档')
      const own = JSON.parse(readFileSync(join(cd, 'master-ownership.json'), 'utf8'))
      assert.notEqual(own.roundState, 'delivered', '不得签发交付轮次')
      // 上游 A 轻量交付 → flow done B 放行
      await deliverChildLightweight(repo, A, { fn: 'sub', testFile: 'test/sub.test.mjs', expr: 'a - b', expected: -1, fr: { title: 'sub 导出', then: '必须返回差值', testName: 'sub 返回差值' } })
      r = cli(repo.cwd, ['flow', 'done', '--change', B, '--acceptance', 'agent', '--evidence', smoke])
      if (r.status !== 0 && /review\.json/.test(r.out)) {
        const head = git(repo.cwd, ['rev-parse', 'HEAD'])
        writeFileSync(join(cd, 'review.json'), JSON.stringify({ schemaVersion: 1, change: B, reviewer: 'subagent', verdict: 'PASS', reviewedAgainst: head, findings: [], dimensionNotes: { 乱序: 'n/a', 并发: 'n/a', 切换: 'n/a', 作用域: 'n/a' }, reviewedAt: new Date().toISOString() }, null, 2) + '\n')
        r = cli(repo.cwd, ['flow', 'done', '--change', B, '--acceptance', 'agent', '--evidence', smoke])
      }
      assert.equal(r.status, 0, '上游交付后 flow done 放行：' + errLines(r.out))
      assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', B)), true)
    } finally { cleanupRepo(repo) }
  }
  // ② brainstorm 阶段依赖：A→B phase=brainstorm，A 未交付 → flow start B 入口阻断（零写盘）
  {
    const repo = makeTempRepo('master-e2e-w8bs-')
    try {
      const built = await buildParentViaRealCli(repo, { parent, prefix, deps: [{ from: 'c-a', to: 'c-b', phase: 'brainstorm' }] })
      const [, B] = built.childDirs
      const r = cli(repo.cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', B, '--no-prestage'])
      assert.equal(r.status, 2, 'brainstorm 阶段依赖须阻断 flow 入口：' + r.out.slice(-300))
      assert.ok(r.out.includes('dependency_unmet:c-a'), errLines(r.out))
      assert.equal(existsSync(join(repo.specBase, 'changes', B, 'flow-state.yaml')), false, '零写盘')
    } finally { cleanupRepo(repo) }
  }
})

test('E2E-17 Wave 9 真实 CLI：next 目标归属/阶段推荐/--change/--apply 与目录排序无关、多活跃歧义拒绝代跑、依赖/轻量回归（D-017@v1；Wave 10 / D-018@v1 校准：父包 plan=pending 时推荐父包自身 plan 而非子包）', async () => {
  for (const [tag, parent, prefix] of [
    ['子包字典序在父包前', '2026-12-16-w9z-e2e17-parent', '2026-12-16-w9a'],
    ['父包字典序在子包前', '2026-12-16-w9a-e2e17-parent', '2026-12-16-w9z'],
  ]) {
    const repo = makeTempRepo('master-e2e-w9next-')
    try {
      let ini = cli(repo.cwd, ['init', '--tool', 'claude'])
      assert.equal(ini.status, 0, 'init 失败：' + ini.out.slice(-300))
      ini = cli(repo.cwd, ['local', 'detect'])
      assert.equal(ini.status, 0, 'local detect 失败：' + ini.out.slice(-300))
      const built = await buildParentViaRealCli(repo, { parent, prefix, twoChildren: true })
      const pm = built.pm
      const [A, B] = built.childDirs
      // 无 --change：顶层下一步来自父包 MASTER 分支。Wave 10 / D-018@v1 校准：父包经 brainstorm 真实建包后 plan=pending，
      // 父包自身阶段优先——推荐继续父包 plan，不转入子包（子包推荐在 plan 完成后恢复，见 E2E-20 ④；骨架子包推荐 brainstorm 的
      // 覆盖保留在 C-E26 ① 无进度行兼容路径与 E2E-20 ④）
      let r = cli(repo.cwd, ['next'])
      assert.equal(r.status, 0, tag + ': ' + r.out.slice(-300))
      assert.match(r.out, /MASTER 父包/, tag + ': ' + r.out.slice(0, 400))
      assert.ok(new RegExp(`sillyspec run plan --change ${parent}\\b`).test(r.out), tag + ' 父包 plan=pending 推荐父包 plan：' + r.out.slice(0, 500))
      assert.ok(!new RegExp(`run (brainstorm|execute) --change ${A}\\b`).test(r.out), tag + ' 父包 plan 未完成不得转入子包：' + r.out.slice(0, 500))
      // 显式 --change 父包 / 子包 / 不存在
      r = cli(repo.cwd, ['next', '--change', parent])
      assert.ok(new RegExp(`sillyspec run plan --change ${parent}\\b`).test(r.out) && /MASTER 父包/.test(r.out), tag + ' --change 父包推荐自身 plan：' + r.out.slice(0, 400))
      r = cli(repo.cwd, ['next', '--change', A])
      assert.ok(new RegExp(`run brainstorm --change ${A}\\b`).test(r.out) && r.out.includes('受管子包'), tag + ' --change 子包显式提前探索保留：' + r.out.slice(0, 400))
      r = cli(repo.cwd, ['next', '--change', '2026-12-16-no-such-e2e17'])
      assert.equal(r.status, 2, tag + ' 不存在变更 exit 2：' + r.out.slice(0, 200))
      assert.ok(/未找到变更/.test(r.out), tag + ' 不存在变更报错：' + r.out.slice(0, 200))
      r = cli(repo.cwd, ['next', '--change', '2026-12-16-no-such-e2e17', '--json'])
      assert.equal(r.status, 2, tag + ' --json 不存在变更仍 exit 2：' + r.out.slice(0, 200))
      let jm = null; try { jm = JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1)) } catch { /* ignore */ }
      assert.ok(jm && jm.targetMissing === true && jm.nextCommand === null, tag + ' --json targetMissing 结构：' + r.out.slice(0, 300))
      r = cli(repo.cwd, ['next', `--change=${parent}`])
      assert.equal(r.status, 0, tag + ' --change=<名> 形态：' + r.out.slice(0, 300))
      assert.ok(new RegExp(`sillyspec run plan --change ${parent}\\b`).test(r.out), tag + ' --change=<名> 精准定位：' + r.out.slice(0, 300))
      // --json 暴露结构化 nextCommand（与展示文本分离）
      r = cli(repo.cwd, ['next', '--json'])
      let j = null; try { j = JSON.parse(r.out) } catch { /* fallthrough */ }
      assert.ok(j && j.nextCommand && Array.isArray(j.nextCommand.argv), tag + ' --json 含 nextCommand')
      assert.deepEqual(j.nextCommand.argv, ['run', 'plan', '--change', parent])
      // 多无关活跃并存（普通轻量变更）→ 无 --change 判目标不明确；--apply 拒绝且不推进任何变更
      const plain = '2026-12-16-w9plain-e2e17'
      r = cli(repo.cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', plain, '--no-prestage', '--input', '给 app.js 增加注释说明\n\n动机：验证多活跃并存。\n\n成功标准：\n- 文件含注释'])
      assert.equal(r.status, 0, '普通轻量变更 flow start 零回归：' + r.out.slice(-400))
      assert.equal(existsSync(join(repo.specBase, 'changes', plain, 'delivery-proposal.json')), false, '轻量变更无交付边界文件')
      r = cli(repo.cwd, ['next'])
      assert.match(r.out, /目标不明确/, tag + ' 多活跃歧义：' + r.out.slice(0, 300))
      r = cli(repo.cwd, ['next', '--apply'])
      assert.notEqual(r.status, 0, tag + ' 歧义时 --apply 必须拒绝')
      assert.ok(/拒绝代跑/.test(r.out), tag + ' 拒绝文案：' + r.out.slice(0, 300))
      assert.equal(await readStage(pm, repo.cwd, A, 'brainstorm'), null, tag + ' 拒绝代跑后不得推进任一变更（A 无进度）')
      assert.equal(await readStage(pm, repo.cwd, B, 'brainstorm'), null, tag + ' 拒绝代跑后不得推进任一变更（B 无进度）')
      // 显式父包 --apply：按结构化 argv 代跑（不切分含中文展示串）——Wave 10 / D-018@v1：代跑的是父包 plan（非子包），子包零进度行
      r = cli(repo.cwd, ['next', '--change', parent, '--apply'])
      assert.equal(r.status, 0, tag + ' 指定父包 --apply：' + r.out.slice(-400))
      assert.ok(new RegExp(`代跑：sillyspec run plan --change ${parent}\\b`).test(r.out), tag + ' 代跑命令=父包 plan，不含中文展示串：' + r.out.slice(0, 300))
      assert.ok(!/代跑：sillyspec run brainstorm/.test(r.out), tag + ' 不得代跑子包：' + r.out.slice(0, 300))
      assert.ok(/Step 1\/|进度确认|复杂度分类/.test(r.out), tag + ' 真实进入父包 plan 渲染：' + r.out.slice(-300))
      assert.equal(await readStage(pm, repo.cwd, A, 'brainstorm'), null, tag + ' 父包 plan 未完成：--apply 不得推进子包 A')
      assert.equal(await readStage(pm, repo.cwd, B, 'brainstorm'), null, tag + ' 父包 plan 未完成：--apply 不得推进子包 B')
      // 父包 plan in-progress（代跑渲染后）仍推荐继续父包 plan，不转入子包
      r = cli(repo.cwd, ['next', '--change', parent])
      assert.ok(new RegExp(`sillyspec run plan --change ${parent}\\b`).test(r.out), tag + ' plan in-progress 仍推荐父包 plan：' + r.out.slice(0, 400))
      assert.ok(!new RegExp(`run brainstorm --change ${A}\\b`).test(r.out), tag + ' plan in-progress 不得转入子包：' + r.out.slice(0, 400))
    } finally { cleanupRepo(repo) }
  }
})

test('E2E-18 Wave 9 真实 CLI：受管骨架子包阶段准入写前拦截（plan/execute/archive/progress 旁路）与误入 plan 安全恢复、正常 brainstorm→plan、轻量收编合法（D-017@v1）', async () => {
  const repo = makeTempRepo('master-e2e-w9skel-')
  const parent = '2026-12-16-w9-skel-parent'
  const prefix = '2026-12-16-w9skel'
  try {
    const built = await buildParentViaRealCli(repo, { parent, prefix, threeChildren: true })
    const pm = built.pm
    const [A, B, C] = built.childDirs
    // ① 骨架子包 run plan / execute / archive 写前阻断：exit≠0、含 child_brainstorm_incomplete、零 DB 新行、零 plan 产物
    let r = cli(repo.cwd, ['run', 'plan', '--change', A])
    assert.notEqual(r.status, 0, '骨架子包 run plan 必须阻断（修复前 exit 0 并写 currentStage=plan）')
    assert.ok(r.out.includes(`child_brainstorm_incomplete:${A}`) && r.out.includes(`run brainstorm --change ${A}`), r.out.slice(-500))
    assert.equal(existsSync(join(repo.specBase, 'changes', A, 'plan.md')), false)
    assert.equal(await pm.read(repo.cwd, A), null, '拦截发生在写库前：不新建进度行')
    r = cli(repo.cwd, ['run', 'execute', '--change', A])
    assert.notEqual(r.status, 0, '骨架子包 run execute 必须阻断')
    assert.ok(r.out.includes(`child_brainstorm_incomplete:${A}`), r.out.slice(-400))
    assert.equal(await pm.read(repo.cwd, A), null)
    r = cli(repo.cwd, ['run', 'archive', '--change', A])
    assert.notEqual(r.status, 0, '骨架子包 run archive 必须阻断')
    assert.ok(r.out.includes(`child_brainstorm_incomplete:${A}`), r.out.slice(-400))
    assert.equal(await pm.read(repo.cwd, A), null)
    // ② progress 旁路同源拒绝（update-step / complete-stage --force）
    r = cli(repo.cwd, ['progress', 'update-step', 'plan', 's1', '--status', 'completed', '--change', A])
    assert.notEqual(r.status, 0, 'progress update-step 旁路必须拒绝')
    assert.ok(r.out.includes(`child_brainstorm_incomplete:${A}`), r.out.slice(-400))
    r = cli(repo.cwd, ['progress', 'complete-stage', 'plan', '--force', '--change', A])
    assert.notEqual(r.status, 0, 'progress complete-stage --force 旁路必须拒绝')
    assert.ok(r.out.includes(`child_brainstorm_incomplete:${A}`), r.out.slice(-400))
    // 恢复/重开/重置/完成/burst 入口同源拦截
    for (const args of [
      ['run', 'plan', '--done', '--change', A],
      ['run', 'plan', '--reopen', '--from-step', '1', '--change', A],
      ['run', 'plan', '--reset', '--change', A],
      ['run', 'plan', '--continue', '--answer', 'x', '--change', A],
    ]) {
      r = cli(repo.cwd, args)
      assert.notEqual(r.status, 0, `骨架子包 ${args.join(' ')} 必须阻断：` + r.out.slice(-300))
      assert.ok(r.out.includes(`child_brainstorm_incomplete:${A}`), `${args.join(' ')} 原因：` + r.out.slice(-300))
    }
    const br = spawnSync(process.execPath, [CLI_SELF, '--dir', repo.cwd, 'run', 'plan', '--done', '--change', A], { cwd: repo.cwd, encoding: 'utf8', env: { ...process.env, SILLYSPEC_SESSION_ID: 'master-e2e', SILLYSPEC_STAGE_BURST: '1' } })
    const brOut = (br.stdout || '') + (br.stderr || '')
    assert.notEqual(br.status, 0, 'burst 入口骨架子包 run plan 必须阻断')
    assert.ok(brOut.includes(`child_brainstorm_incomplete:${A}`), brOut.slice(-300))
    assert.equal(await pm.read(repo.cwd, A), null, '旁路拒绝后仍零进度行')
    // auto 入口：骨架子包 auto 以 brainstorm 开始，不得跳过 brainstorm 进入 plan
    r = cli(repo.cwd, ['run', 'auto', '--change', A])
    assert.equal(r.status, 0, 'run auto 骨架子包应从 brainstorm 开始：' + r.out.slice(-500))
    assert.ok(/stage: brainstorm|Step 1\/8/.test(r.out), 'auto 首阶段为 brainstorm：' + r.out.slice(-500))
    assert.ok(!/stage: plan/.test(r.out), 'auto 不得直接进入 plan：' + r.out.slice(-500))
    // ③ run brainstorm 正常放行（骨架子包合法第一步）
    r = cli(repo.cwd, ['run', 'brainstorm', '--change', A])
    assert.equal(r.status, 0, '骨架子包 run brainstorm 放行：' + r.out.slice(-400))
    assert.ok(/Step 1\/8/.test(r.out), '渲染 brainstorm 首步：' + r.out.slice(-300))
    // ④ 误入 plan 安全恢复：模拟旧行为产生的空 plan 误入（currentStage=plan、plan 无已完成步骤）→ run brainstorm 自动回退
    let progA = await pm.read(repo.cwd, A)
    progA.currentStage = 'plan'
    progA.stages = progA.stages || {}
    progA.stages.brainstorm = { status: 'pending', steps: [] }
    progA.stages.plan = { status: 'in-progress', startedAt: '2026/12/16 00:00:00', completedAt: null, steps: [{ name: '复杂度分类与上下文加载', status: 'pending' }] }
    await pm._write(repo.cwd, progA, A)
    r = cli(repo.cwd, ['run', 'brainstorm', '--change', A])
    assert.equal(r.status, 0, '误入空 plan 后 run brainstorm 自动安全恢复：' + r.out.slice(-400))
    assert.ok(r.out.includes('自动回退误入阶段') && r.out.includes('无需手动 reset 真实变更'), '恢复文案：' + r.out.slice(-400))
    progA = await pm.read(repo.cwd, A)
    assert.equal(progA.currentStage, 'brainstorm'); assert.equal(progA.stages.plan.status, 'pending')
    // ⑤ 误入阶段已有已完成步骤 → 不自动清除，输出核实指引（不得要求直接 reset 真实变更）
    progA.currentStage = 'plan'
    progA.stages.plan = { status: 'in-progress', startedAt: '2026/12/16 00:00:00', completedAt: null, steps: [{ name: '复杂度分类与上下文加载', status: 'completed' }] }
    await pm._write(repo.cwd, progA, A)
    r = cli(repo.cwd, ['run', 'brainstorm', '--change', A])
    assert.notEqual(r.status, 0, '误入阶段已有已完成步骤时不自动回退')
    assert.ok(r.out.includes('不自动清除') && !/--reset/.test(r.out), '核实指引且不要求直接 reset：' + r.out.slice(-400))
    progA = await pm.read(repo.cwd, A)
    assert.equal(progA.stages.plan.steps[0].status, 'completed', '已有已完成步骤不被自动清除')
    // ⑥ 合法轻量收编保留：骨架子包 flow start 正常
    r = cli(repo.cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', B, '--no-prestage'])
    assert.equal(r.status, 0, '骨架子包合法轻量收编 flow start 放行：' + r.out.slice(-300))
    assert.equal(existsSync(join(repo.specBase, 'changes', B, 'flow-state.yaml')), true)
    // ⑦ 正常 brainstorm 完成后进入 plan：C 真实 CLI 完成 brainstorm → run plan 渲染放行
    fillChildBrainstormSpec(repo, C, { fn: 'cplan', testFile: 'test/cplan.test.mjs', fr: { title: 'cplan 导出', then: '必须返回 cplan 值', testName: 'cplan 返回固定值' } })
    const d = await driveRunStage(repo, pm, C, 'brainstorm')
    assert.equal(d.ok, true, 'C brainstorm 真实 CLI 完成：' + String(d.reason || '') + ' | ' + String(d.out || '').slice(-500))
    r = cli(repo.cwd, ['run', 'plan', '--change', C])
    assert.equal(r.status, 0, 'brainstorm 完成后 run plan 放行：' + r.out.slice(-400))
    assert.ok(/复杂度分类与上下文加载|Step 1\/5/.test(r.out), '渲染 plan 首步：' + r.out.slice(-300))
    assert.ok(!r.out.includes('child_brainstorm_incomplete'), '不得再命中骨架闸')
    // ⑧ 归属异常写前 fail-closed：C ownership 损坏 / 缺失 → run plan 入口阻断（非 admin 篡改防线，仅归属凭据自洽）
    rmSync(join(repo.specBase, 'changes', C, 'master-ownership.json'), { force: true })
    r = cli(repo.cwd, ['run', 'plan', '--change', C])
    assert.notEqual(r.status, 0, '缺 ownership 的受管子包 run plan 必须 fail-closed 阻断')
    assert.ok(/child_ownership_missing/.test(r.out), r.out.slice(-400))
    writeFileSync(join(repo.specBase, 'changes', C, 'master-ownership.json'), '{bad-json')
    r = cli(repo.cwd, ['run', 'plan', '--change', C])
    assert.notEqual(r.status, 0, '损坏 ownership 的受管子包 run plan 必须 fail-closed 阻断')
    assert.ok(/ownership_corrupted|受管子包阶段准入/.test(r.out), r.out.slice(-400))
    // ⑨ 无 ownership 的受管骨架（design 含 CLI 生成标记）run plan → 写前 fail-closed，不回落普通变更
    const orphan = '2026-12-16-w9-orphan-skel'
    const od = join(repo.specBase, 'changes', orphan); mkdirSync(od, { recursive: true })
    writeFileSync(join(od, 'design.md'), '---\nauthor: t\ngenerated_by: sillyspec-master-apply\n---\n<!--SKELETON:TODO-->\n')
    writeFileSync(join(od, 'tasks.md'), '- [ ] task-01: x\n')
    r = cli(repo.cwd, ['run', 'plan', '--change', orphan])
    assert.notEqual(r.status, 0, '无归属受管骨架 run plan 必须 fail-closed 阻断')
    assert.ok(/child_ownership_missing|受管子包阶段准入/.test(r.out), r.out.slice(-400))
    assert.equal(await pm.read(repo.cwd, orphan), null, '无归属受管骨架阻断零进度行')
  } finally { cleanupRepo(repo) }
})

test('E2E-19 Wave 9 真实 CLI：平台 r2 五子包形态隔离副本（子包字典序在父包前、四条 execute 依赖）——PL-7b / PL-8 转为真实可失败断言（D-017@v1；Wave 10 / D-018@v1 校准：父包 plan=pending 推荐父包 plan，plan 完成后恢复子包推荐）', async () => {
  const repo = makeTempRepo('master-e2e-w9plat-')
  const parent = '2026-12-16-w9z-master-orchestration'
  const prefix = '2026-12-16-w9a' // 五子包目录 2026-12-16-w9a-* < 父包 2026-12-16-w9z-*（真实案例排序形态）
  const ids = ['t1', 'p1', 't2', 'p2', 'p3']
  const dirs = ids.map((id) => `${prefix}-${id}`)
  const proposal = {
    schemaVersion: 1, mode: 'split-proposal',
    sourceRefs: ids.map((id) => ({ id: `S-${id}`, text: `原始目标 ${id}` })),
    items: ids.map((id) => ({ id: `i-${id}`, sourceRef: `S-${id}`, acceptance: `${id} 独立验收`, disposition: 'split-child', targetChildId: `c-${id}` })),
    children: ids.map((id, i) => ({ id: `c-${id}`, dir: dirs[i], required: true, responsibility: `交付 ${id}`, acceptanceRefs: [`i-${id}`] })),
    dependencies: [
      { from: 'c-t1', to: 'c-p2', phase: 'execute' },
      { from: 'c-p1', to: 'c-p2', phase: 'execute' },
      { from: 'c-t2', to: 'c-p3', phase: 'execute' },
      { from: 'c-p2', to: 'c-p3', phase: 'execute' },
    ],
    contracts: [],
  }
  try {
    const built = await buildParentViaRealCli(repo, { parent, prefix, proposal })
    const pm = built.pm
    // canonicalizeManifest 按 id 排序 children：manifest 顺序 c-p1,c-p2,c-p3,c-t1,c-t2（顺序不取目录字典序）
    const dirById = Object.fromEntries(built.master.active.children.map((c) => [c.id, c.dir]))
    const dT1 = dirById['c-t1'], dP1 = dirById['c-p1'], dT2 = dirById['c-t2'], dP2 = dirById['c-p2'], dP3 = dirById['c-p3']
    // PL-7b 真实断言（修复前 FAIL）：父包目录排序在子包之后时，顶层 next 不得被字典序最前骨架子包劫持为 run plan
    // Wave 10 / D-018@v1 校准：父包经真实建包后 plan=pending，父包自身阶段优先——推荐父包 plan（子包推荐在 plan 完成后恢复，见下方 seed plan 后断言）
    let r = cli(repo.cwd, ['next'])
    assert.equal(r.status, 0, r.out.slice(-300))
    assert.match(r.out, /MASTER 父包/, r.out.slice(0, 400))
    assert.ok(new RegExp(`sillyspec run plan --change ${parent}\\b`).test(r.out), '顶层下一步应为父包自身 plan（plan=pending）：' + r.out.split('\n').slice(0, 12).join(' | '))
    for (const d of [dP1, dP2, dP3, dT1, dT2]) assert.ok(!new RegExp(`run (plan|brainstorm|execute) --change ${d}\\b`).test(r.out), `顶层不得被骨架子包 ${d} 劫持：` + r.out.split('\n').slice(0, 12).join(' | '))
    // phase=execute 的依赖不阻断子包提前 brainstorm/plan（Wave 8 合法并行），故五子包启动期均不标受阻（明细行在 plan 分支同样下发）
    for (const [label, dir] of [['T1', dT1], ['P1', dP1], ['T2', dT2], ['P2', dP2], ['P3', dP3]]) {
      const line = r.out.split('\n').find((l) => l.includes(`${dir}（子包`)) || ''
      assert.ok(line.length > 0, `明细行覆盖 ${label}/${dir}`)
      assert.ok(!/受阻/.test(line), `${label} 启动期不应受阻（execute 阶段依赖不拦 brainstorm）：${line}`)
    }
    // next --change 父包 / 子包 精准定位：父包推荐自身 plan；显式子包仍按真实阶段推荐 brainstorm（提前探索能力保留）
    r = cli(repo.cwd, ['next', '--change', parent])
    assert.ok(new RegExp(`sillyspec run plan --change ${parent}\\b`).test(r.out) && /MASTER 父包/.test(r.out), r.out.slice(0, 400))
    r = cli(repo.cwd, ['next', '--change', dP1])
    assert.ok(new RegExp(`run brainstorm --change ${dP1}\\b`).test(r.out) && r.out.includes('受管子包'), r.out.slice(0, 400))
    // PL-8 真实断言（修复前 FAIL）：骨架子包 run plan 必须写前阻断（exit≠0、含 child_brainstorm_incomplete、零进度行）→ run brainstorm 放行
    r = cli(repo.cwd, ['run', 'plan', '--change', dP1])
    assert.notEqual(r.status, 0, 'PL-8：骨架子包 run plan 必须被阻断（不可固定 true）')
    assert.ok(r.out.includes(`child_brainstorm_incomplete:${dP1}`), r.out.slice(-400))
    assert.equal(await pm.read(repo.cwd, dP1), null, 'PL-8：零进度行写入')
    r = cli(repo.cwd, ['run', 'brainstorm', '--change', dP1])
    assert.equal(r.status, 0, '骨架子包 run brainstorm 放行：' + r.out.slice(-300))
    // 实施依赖阻断：P2 真实 CLI 推进 brainstorm/plan 后 execute 被 T1/P1 依赖阻断（修前无阶段消费）；next 同源不推荐
    let p2Err = null
    try { await deliverChildFull(repo, pm, dP2, { fn: 'fnP2', testFile: 'test/fnp2.test.mjs', expr: 'a - b', expected: -1, fr: { title: 'fnP2 导出', then: '必须返回 -1', testName: 'fnP2 返回 -1' } }) } catch (e) { p2Err = e.message }
    assert.ok(p2Err && /execute 驱动失败/.test(p2Err) && /dependency_unmet:c-t1/.test(p2Err) && /dependency_unmet:c-p1/.test(p2Err), 'P2 execute 必须被 T1/P1 依赖阻断：' + String(p2Err).slice(0, 400))
    r = cli(repo.cwd, ['next', '--change', dP2])
    assert.equal(r.status, 0, r.out.slice(-200))
    assert.ok(/受阻/.test(r.out) && /c-t1/.test(r.out) && /c-p1/.test(r.out), 'next --change P2：' + r.out.slice(0, 500))
    assert.ok(!new RegExp(`run execute --change ${dP2}\\b`).test(r.out), 'next 不得推荐受阻子包 execute：' + r.out.slice(0, 500))
    r = cli(repo.cwd, ['next', '--change', dP2, '--apply'])
    assert.notEqual(r.status, 0, '受阻子包 next --apply 必须拒绝代跑')
    assert.ok(/拒绝代跑/.test(r.out), '受阻 --apply 文案：' + r.out.slice(0, 300))
    assert.equal(existsSync(join(repo.specBase, 'changes', dP2, 'plan.md')), true, '拒绝代跑不得推进任何阶段产物')
    // 依赖解除：T1/P1/T2 真实轻量交付（各自独立 fn）→ P2 execute 解除并进入推荐
    const fns = [
      [dT1, 'fnT1', 'test/fnt1.test.mjs', 'a + b', 5, 'fnT1 导出'],
      [dP1, 'fnP1', 'test/fnp1.test.mjs', 'a - b', -1, 'fnP1 导出'],
      [dT2, 'fnT2', 'test/fnt2.test.mjs', 'a * b', 6, 'fnT2 导出'],
    ]
    for (const [dir, fn, testFile, expr, expected, title] of fns) {
      await deliverChildLightweight(repo, dir, { fn, testFile, expr, expected, fr: { title, then: `必须返回 ${expected}`, testName: `${fn} 返回 ${expected}` } })
    }
    r = cli(repo.cwd, ['next', '--change', dP2])
    assert.ok(new RegExp(`run execute --change ${dP2}\\b`).test(r.out), '上游（T1/P1）交付后 P2 execute 解除受阻并被推荐：' + r.out.slice(0, 500))
    // Wave 10 / D-018@v1：父包 plan 完成后才恢复子包推荐——真实渲染 plan + 写 plan.md + 种入 completed（与 seedParentExecute 同款夹具）
    {
      const pd = join(repo.specBase, 'changes', parent)
      r = cli(repo.cwd, ['run', 'plan', '--change', parent]); assert.equal(r.status, 0, '父包 plan 渲染：' + r.out.slice(-300))
      writeFileSync(join(pd, 'plan.md'), '---\nauthor: t\ncreated_at: 2026-12-15 00:00:00\nplan_level: light\n---\n# 实现计划（Plan）— 测试父包\n\n## 任务总表\n\n| 编号 | 任务 | Wave | 优先级 | 依赖 | 覆盖 FR/D | 说明 |\n|---|---|---|---|---|---|---|\n| task-01 | 父包自身任务 | W1 | P1 | — | FR-01 | 无代码 |\n')
      const planSteps = (await readStage(pm, repo.cwd, parent, 'plan')).steps.map((s) => s.name)
      await seedStage(pm, repo.cwd, parent, 'plan', planSteps.map((n) => ({ name: n, status: 'completed', completedAt: '2026/12/15 00:00:00' })), 'completed')
    }
    r = cli(repo.cwd, ['next', '--change', parent])
    assert.ok(new RegExp(`run execute --change ${dP2}\\b`).test(r.out), '父包 plan 完成后按 manifest 顺序推荐解除受阻的 P2 execute：' + r.out.split('\n').slice(0, 14).join(' | '))
    // 错位孤儿子包（ownership 指向父包但不在 active.children）→ next/run 均 fail-closed
    const orphan = '2026-12-16-w9a-orphan'
    const od = join(repo.specBase, 'changes', orphan); mkdirSync(od, { recursive: true })
    const ownSrc = JSON.parse(readFileSync(join(repo.specBase, 'changes', dP3, 'master-ownership.json'), 'utf8'))
    writeFileSync(join(od, 'master-ownership.json'), JSON.stringify({ ...ownSrc, childId: 'c-orphan' }))
    writeFileSync(join(od, 'design.md'), '# d\n')
    r = cli(repo.cwd, ['next', '--change', orphan])
    assert.equal(r.status, 0, r.out.slice(-200))
    assert.ok(/归属异常|child_not_in_active|未列入/.test(r.out) && !/run (plan|brainstorm) --change/.test(r.out), '错位孤儿子包 next：' + r.out.slice(0, 400))
    r = cli(repo.cwd, ['run', 'plan', '--change', orphan])
    assert.notEqual(r.status, 0, '错位孤儿子包 run plan 必须阻断')
    assert.ok(/child_not_in_active|orphan_child_ownership/.test(r.out), r.out.slice(-400))
    assert.equal(await pm.read(repo.cwd, orphan), null, '错位孤儿阻断零进度行')
    // 父包 master.json+approvals 双灭失（C-E6 形态）→ 受管骨架子包 run plan 不得放行（写前 fail-closed）
    const untouched = '2026-12-16-w9a-untouched'
    const ud = join(repo.specBase, 'changes', untouched); mkdirSync(ud, { recursive: true })
    const ownU = JSON.parse(readFileSync(join(repo.specBase, 'changes', dP3, 'master-ownership.json'), 'utf8'))
    writeFileSync(join(ud, 'master-ownership.json'), JSON.stringify({ ...ownU, childId: 'c-untouched' }))
    writeFileSync(join(ud, 'design.md'), '# d\n')
    rmSync(join(repo.specBase, 'changes', parent, 'master.json'), { force: true })
    rmSync(join(repo.specBase, 'changes', parent, 'approvals'), { recursive: true, force: true })
    r = cli(repo.cwd, ['run', 'plan', '--change', untouched])
    assert.notEqual(r.status, 0, '父包清单/回执双灭失时子包 run plan 必须 fail-closed 阻断')
    assert.ok(/parent_relation_lost|child_not_in_active|受管子包阶段准入/.test(r.out), r.out.slice(-400))
    assert.equal(await pm.read(repo.cwd, untouched), null, '父清单双灭失阻断零进度行')
  } finally { cleanupRepo(repo) }
})

test('E2E-20 Wave 10 真实 CLI：父包自身阶段优先——brainstorm 真实建包后 plan=pending 时 next --change 父包推荐父包 plan（--apply 启动父包 plan 零子包进度）、plan 完成后子包推荐回归、plan reopen 回到父包 plan、必需子包全交付推荐联验、execute 完成推荐归档、显式子包提前探索保留（D-018@v1）', async () => {
  const repo = makeTempRepo('master-e2e-w10parent-')
  const parent = '2026-12-16-w10-e2e20-parent', prefix = '2026-12-16-w10p'
  try {
    let ini = cli(repo.cwd, ['init', '--tool', 'claude'])
    assert.equal(ini.status, 0, 'init 失败：' + ini.out.slice(-300))
    ini = cli(repo.cwd, ['local', 'detect'])
    assert.equal(ini.status, 0, 'local detect 失败：' + ini.out.slice(-300))
    // init 产物（.gitignore / AGENTS.md / CLAUDE.md / .claude / .gitattributes）视同真实项目的初始提交——否则子包 flow done 的 dirty-gap 门
    // 会把工具治理产物列为「未入冻结面的交付缺口」阻断（与 E2E-13/19 不走 init 的 fixture 差异，非本测试对象）
    // .gitattributes 自知识库 merge driver 交付（ee6fb458）起由 init 落盘，按存在性入列（2026-12-21-master-e2e-fixture-drift）
    const initFiles = ['.gitignore', 'AGENTS.md', 'CLAUDE.md', '.claude']
    if (existsSync(join(repo.cwd, '.gitattributes'))) initFiles.push('.gitattributes')
    commitAll(repo.cwd, 'init: sillyspec 脚手架', initFiles)
    const built = await buildParentViaRealCli(repo, { parent, prefix, twoChildren: true })
    const pm = built.pm
    const [A, B] = built.childDirs
    // 真实初态：brainstorm completed（自动建包）→ plan=pending
    let prog = await pm.read(repo.cwd, parent)
    assert.equal(prog.stages.plan.status, 'pending', '前置：父包 plan 应为 pending（自动建包后真实初态）：' + JSON.stringify(prog.stages.plan).slice(0, 120))
    // ① next --change 父包 / 顶层 / --json：推荐继续父包 plan，不转入子包
    let r = cli(repo.cwd, ['next', '--change', parent])
    assert.equal(r.status, 0, r.out.slice(-300))
    assert.ok(new RegExp(`sillyspec run plan --change ${parent}\\b`).test(r.out), '① plan=pending 应推荐父包 plan：' + r.out.slice(0, 500))
    assert.ok(!/run (brainstorm|execute) --change/.test(r.out), '① 不得转入子包/联验：' + r.out.slice(0, 500))
    r = cli(repo.cwd, ['next'])
    assert.ok(new RegExp(`sillyspec run plan --change ${parent}\\b`).test(r.out), '① 顶层同源：' + r.out.slice(0, 400))
    r = cli(repo.cwd, ['next', '--change', parent, '--json'])
    let j = null; try { j = JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1)) } catch { /* ignore */ }
    assert.ok(j && Array.isArray(j.nextCommand?.argv), '① --json 结构化 nextCommand：' + r.out.slice(0, 300))
    assert.deepEqual(j.nextCommand.argv, ['run', 'plan', '--change', parent], '① --json argv')
    // ③ 显式子包提前探索能力保留：next --change <子包> 仍按子包真实阶段推荐 brainstorm
    r = cli(repo.cwd, ['next', '--change', A])
    assert.ok(new RegExp(`sillyspec run brainstorm --change ${A}\\b`).test(r.out), '③ 显式子包仍推荐 brainstorm：' + r.out.slice(0, 400))
    // ② next --change 父包 --apply：代跑的是父包 plan（与展示同源），子包零进度行
    r = cli(repo.cwd, ['next', '--change', parent, '--apply'])
    assert.equal(r.status, 0, '② --apply：' + r.out.slice(-400))
    assert.ok(new RegExp(`代跑：sillyspec run plan --change ${parent}\\b`).test(r.out), '② 代跑命令=父包 plan：' + r.out.slice(0, 300))
    assert.ok(!/代跑：sillyspec run brainstorm/.test(r.out), '② 不得代跑子包：' + r.out.slice(0, 300))
    prog = await pm.read(repo.cwd, parent)
    assert.equal(prog.stages.plan.status, 'in-progress', '② 父包 plan 已真实进入 in-progress：' + prog.stages.plan.status)
    assert.equal(await pm.read(repo.cwd, A), null, '② 子包 A 零进度行（未被 --apply 推进）')
    assert.equal(await pm.read(repo.cwd, B), null, '② 子包 B 零进度行')
    // plan in-progress 中途：仍推荐继续父包 plan
    r = cli(repo.cwd, ['next', '--change', parent])
    assert.ok(new RegExp(`sillyspec run plan --change ${parent}\\b`).test(r.out), '② in-progress 仍推荐父包 plan：' + r.out.slice(0, 400))
    // ④ plan 完成 → 恢复子包推荐（manifest 顺序 A）；父包 execute in-progress 不影响
    const pd = join(repo.specBase, 'changes', parent)
    writeFileSync(join(pd, 'plan.md'), '---\nauthor: t\ncreated_at: 2026-12-15 00:00:00\nplan_level: light\n---\n# 实现计划（Plan）— 测试父包\n\n## 任务总表\n\n| 编号 | 任务 | Wave | 优先级 | 依赖 | 覆盖 FR/D | 说明 |\n|---|---|---|---|---|---|---|---|\n| task-01 | 父包自身任务 | W1 | P1 | — | FR-01 | 无代码 |\n')
    const planSteps = (await readStage(pm, repo.cwd, parent, 'plan')).steps.map((s) => s.name)
    await seedStage(pm, repo.cwd, parent, 'plan', planSteps.map((n) => ({ name: n, status: 'completed', completedAt: '2026/12/15 00:00:00' })), 'completed')
    r = cli(repo.cwd, ['run', 'execute', '--change', parent])
    assert.equal(r.status, 0, '④ execute 渲染：' + r.out.slice(-300))
    const exSteps = (await readStage(pm, repo.cwd, parent, 'execute')).steps.map((s) => s.name)
    await seedStage(pm, repo.cwd, parent, 'execute', exSteps.map((n, i) => i < exSteps.length - 1 ? { name: n, status: 'completed', completedAt: '2026/12/15 00:00:00' } : { name: n, status: 'pending' }))
    r = cli(repo.cwd, ['next', '--change', parent])
    assert.ok(!/run plan --change/.test(r.out), '④ plan 已完成不得再推荐父包 plan：' + r.out.slice(0, 400))
    assert.ok(new RegExp(`sillyspec run brainstorm --change ${A}\\b`).test(r.out), '④ 子包推荐回归：' + r.out.slice(0, 500))
    r = cli(repo.cwd, ['next', '--change', parent, '--json'])
    try { j = JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1)) } catch { /* ignore */ }
    assert.deepEqual(j?.nextCommand?.argv, ['run', 'brainstorm', '--change', A], '④ argv=子包 A')
    // ⑤ plan reopen 修订（真实 CLI）→ 回到推荐父包 plan；再次完成后恢复子包推荐
    r = cli(repo.cwd, ['run', 'plan', '--reopen', '--from-step', '1', '--change', parent])
    assert.equal(r.status, 0, '⑤ reopen plan：' + r.out.slice(-400))
    prog = await pm.read(repo.cwd, parent)
    assert.notEqual(prog.stages.plan.status, 'completed', '⑤ reopen 后 plan 非 completed：' + prog.stages.plan.status)
    r = cli(repo.cwd, ['next', '--change', parent])
    assert.ok(new RegExp(`sillyspec run plan --change ${parent}\\b`).test(r.out), '⑤ reopen 后推荐父包 plan：' + r.out.slice(0, 400))
    assert.ok(!/run brainstorm --change/.test(r.out), '⑤ reopen 后不得转入子包：' + r.out.slice(0, 400))
    const planSteps2 = (await readStage(pm, repo.cwd, parent, 'plan')).steps.map((s) => s.name)
    await seedStage(pm, repo.cwd, parent, 'plan', planSteps2.map((n) => ({ name: n, status: 'completed', completedAt: '2026/12/15 00:00:00' })), 'completed')
    r = cli(repo.cwd, ['next', '--change', parent])
    assert.ok(new RegExp(`sillyspec run brainstorm --change ${A}\\b`).test(r.out), '⑤ 再次完成后子包推荐恢复：' + r.out.slice(0, 400))
    // ⑥ 全部必需子包真实交付（flow 轻量收编 + 冒烟证据）→ 推荐父包联验；execute 完成 → 推荐归档不重复联验
    await deliverChildLightweight(repo, A, { logDir: repo.cwd })
    await deliverChildLightweight(repo, B, { fn: 'sub', testFile: 'test/sub.test.mjs', expr: 'a - b', expected: -1, fr: { title: 'sub 导出', then: '必须返回差值', testName: 'sub 返回差值' } })
    r = cli(repo.cwd, ['next', '--change', parent])
    assert.ok(new RegExp(`sillyspec run execute --change ${parent}\\b`).test(r.out), '⑥ 必需子包全交付推荐联验：' + r.out.slice(0, 500))
    assert.ok(!/run (brainstorm|plan) --change/.test(r.out), '⑥ 不得再推荐子包：' + r.out.slice(0, 400))
    const st = await readStage(pm, repo.cwd, parent, 'execute')
    await seedStage(pm, repo.cwd, parent, 'execute', (st?.steps || []).map((s) => ({ name: s.name, status: 'completed', completedAt: '2026/12/15 00:00:00' })), 'completed')
    r = cli(repo.cwd, ['next', '--change', parent])
    assert.ok(new RegExp(`sillyspec run archive --change ${parent}\\b`).test(r.out), '⑥ execute 完成推荐归档：' + r.out.slice(0, 500))
    assert.ok(!/run execute --change/.test(r.out), '⑥ 不得重复推荐联验：' + r.out.slice(0, 400))
    r = cli(repo.cwd, ['next', '--change', parent, '--json'])
    try { j = JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1)) } catch { /* ignore */ }
    assert.deepEqual(j?.nextCommand?.argv, ['run', 'archive', '--change', parent], '⑥ argv=归档')
  } finally { cleanupRepo(repo) }
})

test('E2E-21 P0-16 真实 CLI（2026-12-31-verify-own-test-attribution-guard）：轻量子包错实现 + 新增验收测试失败 → flow done 阻断判 A 本变更、不签发 delivered 轮次、不归档（原被「B 基线存量」放行）；修复后同路径交付成功', async () => {
  const repo = makeTempRepo('master-e2e-p016-')
  const parent = '2026-12-31-p016-parent', prefix = '2026-12-31-p016'
  const child = `${prefix}-child-a`
  const ownPath = join(repo.specBase, 'changes', child, 'master-ownership.json')
  try {
    // 仓级 test 命令（归属判定需真实单元测试面；makeTempRepo 不走 init 无 local.yaml）
    mkdirSync(repo.specBase, { recursive: true })
    writeFileSync(join(repo.specBase, 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node --test"\n')
    await buildParentViaRealCli(repo, { parent, prefix, twoChildren: false })
    prepareChildLightweightSpec(repo, child)
    // 用户复现一形态：新增乘法功能故意写错（a*b + 1），新增验收测试期望 6 → 真实单元测试失败
    writeChildCode(repo, { fn: 'multiply', testFile: 'test/multiply.test.mjs', expr: 'a * b', expected: 6, testName: 'multiply 返回乘积', change: child, failFirst: true })
    const r = cli(repo.cwd, ['flow', 'done', '--change', child, '--acceptance', 'skip'])
    const attrLines = r.out.split('\n').filter((l) => /归属|失败由本变更|交付面|阻断 \[/.test(l)).join(' | ')
    assert.notEqual(r.status, 0, `错实现下子包 flow done 不得成功：${attrLines}`)
    assert.match(r.out, /A 本变更引入/, `归属必须判 A：${attrLines}`)
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', child)), false, '不得归档')
    if (existsSync(ownPath)) assert.notEqual(JSON.parse(readFileSync(ownPath, 'utf8')).roundState, 'delivered', '不得签发 delivered 轮次')
    // 闭环：修复实现后同一条 flow done 路径交付成功（修复不误伤正常交付）
    git(repo.cwd, ['checkout', '--', 'app.js', 'test/multiply.test.mjs'])
    writeChildCode(repo, { fn: 'multiply', testFile: 'test/multiply.test.mjs', expr: 'a * b', expected: 6, testName: 'multiply 返回乘积', change: child })
    const smoke = runSmokeEvidence(repo, { testFile: 'test/multiply.test.mjs', child })
    let d2 = cli(repo.cwd, ['flow', 'done', '--change', child, '--acceptance', 'agent', '--evidence', smoke])
    if (d2.status !== 0 && /review\.json/.test(d2.out)) {
      writeFileSync(join(repo.specBase, 'changes', child, 'review.json'), JSON.stringify({ schemaVersion: 1, change: child, reviewer: 'subagent', verdict: 'PASS', reviewedAgainst: git(repo.cwd, ['rev-parse', 'HEAD']), findings: [], dimensionNotes: { 乱序: 'n/a', 并发: 'n/a', 切换: 'n/a', 作用域: 'n/a' }, reviewedAt: new Date().toISOString() }, null, 2) + '\n')
      d2 = cli(repo.cwd, ['flow', 'done', '--change', child, '--acceptance', 'agent', '--evidence', smoke])
    }
    assert.equal(d2.status, 0, `修复后应正常交付：${d2.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | ')}`)
    const own = JSON.parse(readFileSync(join(repo.specBase, 'changes', 'archive', child, 'master-ownership.json'), 'utf8'))
    assert.equal(own.roundState, 'delivered')
  } finally { cleanupRepo(repo) }
})
