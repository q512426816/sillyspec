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
import { execFileSync } from 'node:child_process'
import {
  makeTempRepo, cli, buildParentViaRealCli, deliverChildFull, deliverChildLightweight,
  writeJointReport, seedParentExecute, seedParentExecuteCompleted, parentExecuteDone, driveArchive, cleanupRepo,
  readStage, registerStageReview, openPm, seedStage, parentArtifacts, parentProposal, simulateLegacyPhase, driveRunStage, writeChildCode, git,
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
    assert.match(String(j2.current.parentQaRef), /review-2026-12-16-\d{6}/)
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
    r = cli(repo.cwd, ['flow', 'start', '--change', parent, '--no-prestage', '--input', '复活已归档父包名验证\n\n成功标准：\n- 标准一\n- 标准二'])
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
    let r = cli(repo.cwd, ['flow', 'start', '--change', childA, '--no-prestage'])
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
    r = cli(repo.cwd, ['flow', 'start', '--change', C, '--no-prestage'])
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
      let r = cli(repo.cwd, ['flow', 'start', '--change', B, '--no-prestage'])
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
      const r = cli(repo.cwd, ['flow', 'start', '--change', B, '--no-prestage'])
      assert.equal(r.status, 2, 'brainstorm 阶段依赖须阻断 flow 入口：' + r.out.slice(-300))
      assert.ok(r.out.includes('dependency_unmet:c-a'), errLines(r.out))
      assert.equal(existsSync(join(repo.specBase, 'changes', B, 'flow-state.yaml')), false, '零写盘')
    } finally { cleanupRepo(repo) }
  }
})
