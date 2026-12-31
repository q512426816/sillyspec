/**
 * 2026-12-30-master-status-consistency：MASTER 状态一致性测试。
 * 覆盖测试矩阵十项（design.md 测试 seam 约定）：
 *  1 十子包真实样本复刻（隔离双仓）  2 本仓/跨仓 phase 一致  3 正在设计不误判未启动
 *  4 plan_completed 不建议重新 brainstorm  5 三面（status/next/handoff）同源一致
 *  6 缺库/不可读/权限不足 → unknown  7 生命周期与准入分离  8 重开/取消/归档/历史 MASTER
 *  9 普通/micro/轻量/全量变化零额外负担  10 交付/联验/归档保护零退化（既有 master-* 回归）
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  classifyChildPhase,
  CHILD_PHASES,
  PHASE_BUCKETS,
  PHASE_LABELS,
  RESUMABLE_PHASES,
  verifyChildOwnershipIdentity,
  checkAdmission,
  inspectMaster,
} from '../src/master-status.js'
import { resolveReviewHostMode, renderReviewHostGuidance, stageReviewMarkerPath } from '../src/stage-review.js'
import { buildMasterSnapshot } from '../src/master-cli.js'
import { detectNextStep } from '../src/run/next.js'
import { buildHandoff } from '../src/handoff.js'
import { seedChildStageCompleted } from './_master-test-helpers.mjs'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const PROJECT = 'root:testproject'
const PARENT = '2026-12-10-parent'
const DIGEST = 'a'.repeat(64)

function gitExec(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function initRepo(prefix = 'master-consistency-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitExec(cwd, ['init', '-q', '-b', 'main'])
  gitExec(cwd, ['config', 'user.email', 't@example.com'])
  gitExec(cwd, ['config', 'user.name', 't'])
  gitExec(cwd, ['config', 'commit.gpgsign', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(cwd, 'README.md'), 'init\n')
  gitExec(cwd, ['add', '.'])
  gitExec(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'project: test-proj\n')
  return { cwd, specBase }
}

function writeParent(repo, { children = [], childRepos = null, reposYaml = null } = {}) {
  const dir = join(repo.specBase, 'changes', PARENT)
  mkdirSync(join(dir, 'approvals'), { recursive: true })
  const master = {
    schemaVersion: 1, project: PROJECT, parentId: PARENT, revision: 1, maxSeenRevision: 1,
    active: {
      project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST,
      items: children.map((c) => ({ id: `i-${c.id}`, sourceRef: `sr-${c.id}`, acceptance: '验收', disposition: 'split-child', targetChildId: c.id })),
      children: children.map((c) => ({ id: c.id, dir: c.dir, required: true, responsibility: '责任', acceptanceRefs: [`i-${c.id}`] })),
      dependencies: [], contracts: [],
    },
    pending: null, intent: null, history: [],
  }
  writeFileSync(join(dir, 'master.json'), JSON.stringify(master, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
  if (reposYaml) writeFileSync(join(repo.specBase, 'local.yaml'), 'project: test-proj\nrepos:\n' + reposYaml)
  if (childRepos) writeFileSync(join(dir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect: [], childRepos }, null, 2))
  return dir
}

function writeOwnership(specBase, child, { roundState = 'pending', roundId = null, roundSeq = 0 } = {}) {
  const d = join(specBase, 'changes', child.dir)
  mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'master-ownership.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: child.id, publishedRevision: 1,
    roundSeq, deliveryRoundId: roundId, roundState, deliveredAt: null, invalidatedAt: null,
  }, null, 2))
  return d
}

const stagesOf = (map) => Object.entries(map).map(([stage, status]) => ({ stage, status, completed_at: null }))

test('classifyChildPhase 10 态判定序与边界', () => {
  // 枚举与常量基础不变量
  assert.equal(CHILD_PHASES.length, 10)
  assert.equal(new Set(CHILD_PHASES).size, 10)
  for (const p of CHILD_PHASES) assert.ok(PHASE_LABELS[p], `PHASE_LABELS 缺 ${p}`)
  // PHASE_BUCKETS 10 态全覆盖且每态恰属一桶（桶和 = 子包总数）
  const covered = PHASE_BUCKETS.flatMap((b) => b.phases)
  assert.deepEqual([...covered].sort(), [...CHILD_PHASES].sort())
  assert.equal(new Set(covered).size, covered.length)
  // RESUMABLE_PHASES 是子集且不含 unknown / 终态
  for (const p of RESUMABLE_PHASES) assert.ok(CHILD_PHASES.includes(p))
  for (const p of ['unknown', 'delivered', 'archived', 'cancelled', 'skeleton_pending']) assert.ok(!RESUMABLE_PHASES.includes(p))

  // 终态优先：archived > cancelled > delivered
  assert.deepEqual(classifyChildPhase({ archivedExists: true, activeExists: false, roundState: 'cancelled', delivered: true }), { phase: 'archived', phaseReason: null })
  assert.deepEqual(classifyChildPhase({ activeExists: true, roundState: 'cancelled', delivered: true }), { phase: 'cancelled', phaseReason: null })
  assert.deepEqual(classifyChildPhase({ activeExists: true, delivered: true }), { phase: 'delivered', phaseReason: null })

  // 快捷骨架（纯 CLI 骨架目录且无进度行）优先于 unknown——即使 no_db 也判未启动
  assert.deepEqual(classifyChildPhase({ activeExists: true, scaffold: true, progressStatus: 'no_db' }), { phase: 'skeleton_pending', phaseReason: 'scaffold_no_progress' })
  assert.deepEqual(classifyChildPhase({ activeExists: true, scaffold: true, progressStatus: 'no_row' }), { phase: 'skeleton_pending', phaseReason: 'scaffold_no_progress' })

  // 非骨架且进度不可核验 → unknown（机器可读原因）
  assert.deepEqual(classifyChildPhase({ activeExists: true, progressStatus: 'no_db' }), { phase: 'unknown', phaseReason: 'progress_db_missing' })
  assert.deepEqual(classifyChildPhase({ activeExists: true, progressStatus: 'read_error', progressError: 'EPERM: operation not permitted' }), { phase: 'unknown', phaseReason: 'read_error:EPERM: operation not permitted' })
  assert.deepEqual(classifyChildPhase({ activeExists: true, progressStatus: 'no_row' }), { phase: 'unknown', phaseReason: 'unregistered' })
  assert.deepEqual(classifyChildPhase({ activeExists: true, crossRepo: { available: false } }), { phase: 'unknown', phaseReason: 'cross_repo_specbase_unavailable' })
  // 纯骨架 + read_error 不当作未启动（读异常信息不可用）
  assert.equal(classifyChildPhase({ activeExists: true, scaffold: true, progressStatus: 'read_error', progressError: 'EACCES' }).phase, 'unknown')

  // 流程态：flow → brainstorm → plan → plan_completed → executing
  assert.deepEqual(classifyChildPhase({ activeExists: true, flowStatePresent: true, progressStatus: 'ok', progress: { stages: [] } }), { phase: 'flow_in_progress', phaseReason: null })
  assert.deepEqual(classifyChildPhase({ activeExists: true, progressStatus: 'ok', progress: { stages: stagesOf({ brainstorm: 'in-progress' }) } }), { phase: 'brainstorming', phaseReason: null })
  assert.deepEqual(classifyChildPhase({ activeExists: true, progressStatus: 'ok', progress: { stages: stagesOf({ brainstorm: 'completed', plan: 'in-progress' }) } }), { phase: 'planning', phaseReason: null })
  // brainstorm completed 而 plan 尚未开始（pending）同样属 planning（介于 brainstorm 与 plan 之间）
  assert.deepEqual(classifyChildPhase({ activeExists: true, progressStatus: 'ok', progress: { stages: stagesOf({ brainstorm: 'completed', plan: 'pending' }) } }), { phase: 'planning', phaseReason: null })
  assert.deepEqual(classifyChildPhase({ activeExists: true, progressStatus: 'ok', progress: { stages: stagesOf({ brainstorm: 'completed', plan: 'completed', execute: 'pending' }) } }), { phase: 'plan_completed', phaseReason: null })
  assert.deepEqual(classifyChildPhase({ activeExists: true, progressStatus: 'ok', progress: { stages: stagesOf({ brainstorm: 'completed', plan: 'completed', execute: 'in-progress' }) } }), { phase: 'executing', phaseReason: null })
  // execute completed 但未交付 → executing（不落 delivered：轮次签发≠交付）
  assert.deepEqual(classifyChildPhase({ activeExists: true, progressStatus: 'ok', progress: { stages: stagesOf({ brainstorm: 'completed', plan: 'completed', execute: 'completed' }) } }), { phase: 'executing', phaseReason: null })

  // 初始化未开跑（进度行全 pending）→ skeleton_pending all_pending
  assert.deepEqual(classifyChildPhase({ activeExists: true, progressStatus: 'ok', progress: { stages: stagesOf({ brainstorm: 'pending', plan: 'pending' }) } }), { phase: 'skeleton_pending', phaseReason: 'all_pending' })

  // 目录缺失（未派发）且无轮次记录 → skeleton_pending dir_missing（与已派发骨架两形态 phaseReason 不同）
  assert.deepEqual(classifyChildPhase({ activeExists: false, archivedExists: false }), { phase: 'skeleton_pending', phaseReason: 'dir_missing' })
  // 有轮次记录而目录缺失 → 不判未启动（fail-closed unknown）
  assert.equal(classifyChildPhase({ activeExists: false, roundState: 'delivered', deliveryRoundId: 'r1-abcd1234' }).phase, 'unknown')

  // invalidated（交付失效重开中）按真实流程态，不占 phase 位
  const inv = classifyChildPhase({ activeExists: true, roundState: 'invalidated', progressStatus: 'ok', progress: { stages: stagesOf({ brainstorm: 'in-progress' }) } })
  assert.equal(inv.phase, 'brainstorming')

  // 所有返回值必为 10 态之一（互斥完备）
  for (const out of [
    classifyChildPhase({}),
    classifyChildPhase({ activeExists: true, progressStatus: 'ok', progress: { stages: stagesOf({ brainstorm: 'completed', plan: 'completed' }) } }),
  ]) assert.ok(CHILD_PHASES.includes(out.phase), `非法 phase: ${out.phase}`)
})

test('verifyChildOwnershipIdentity 未启动形态双码一并豁免与 fail-closed 边界', () => {
  // 目录缺失 ∧ 无轮次记录 → 双码豁免、ok:true
  const exempt = verifyChildOwnershipIdentity('/spec', { dir: '2026-12-10-x' }, { exists: false, record: null }, { activeExists: false, archivedExists: false })
  assert.deepEqual(exempt, { ok: true, conflicts: [] })
  // 有轮次记录而目录缺失 → 保留双冲突码（fail-closed）
  const ownRec = { exists: true, record: { childId: 'T9', roundState: 'delivered', deliveryRoundId: 'r1-abcd1234', publishedRevision: 1, roundSeq: 1 } }
  const recWithRound = verifyChildOwnershipIdentity('/spec', { dir: '2026-12-10-y', id: 'T9' }, ownRec, { activeExists: false, archivedExists: false })
  assert.equal(recWithRound.ok, false)
  assert.ok(recWithRound.conflicts.includes('identity_conflict:dir_missing'))
  // 目录在场但无归属文件 → 仍报 ownership_unavailable（既有行为不变）
  const activeNoOwn = verifyChildOwnershipIdentity('/spec', { dir: '2026-12-10-z' }, { exists: false, record: null }, { activeExists: true, archivedExists: false })
  assert.equal(activeNoOwn.ok, false)
  assert.ok(activeNoOwn.conflicts.includes('identity_conflict:ownership_unavailable'))
})

test('master status --json 六增量字段 additive 与旧字段回归', async () => {
  const repo = initRepo()
  try {
    const children = [
      { id: 'T1', dir: '2026-12-10-t1-brainstorm' },
      { id: 'T2', dir: '2026-12-10-t2-plan-completed' },
      { id: 'T3', dir: '2026-12-10-t3-flow' },
      { id: 'T5', dir: '2026-12-10-t5-dir-missing' },
      { id: 'P1', dir: '2026-12-10-p1-archived' },
    ]
    writeParent(repo, { children })
    for (const c of children) { if (c.id !== 'P1') writeOwnership(repo.specBase, c) }
    // T1: brainstorm in-progress
    await seedChildStageCompleted(repo.specBase, children[0].dir, 'brainstorm', 'in-progress')
    // T2: brainstorm + plan completed → plan_completed
    await seedChildStageCompleted(repo.specBase, children[1].dir, ['brainstorm', 'plan'], 'completed')
    // T3: flow-state present（flow start 会 initChange 登记进度库行，同真实）→ flow_in_progress
    writeFileSync(join(repo.specBase, 'changes', children[2].dir, 'flow-state.yaml'), 'tier: thin\nsubsteps: {}\n')
    await seedChildStageCompleted(repo.specBase, children[2].dir, 'brainstorm', 'in-progress')
    // T5: 目录缺失且无轮次记录 → skeleton_pending/dir_missing（不删 ownership 骨架目录？删整目录）
    rmSync(join(repo.specBase, 'changes', children[3].dir), { recursive: true, force: true })
    // P1: 仅归档目录在场（活动目录不在场）→ archived
    const arch = join(repo.specBase, 'changes', 'archive', children[4].dir)
    mkdirSync(arch, { recursive: true })
    writeFileSync(join(arch, 'master-ownership.json'), JSON.stringify({
      schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: 'P1', publishedRevision: 1,
      roundSeq: 0, deliveryRoundId: null, roundState: 'pending', deliveredAt: null, invalidatedAt: null,
    }, null, 2))
    writeFileSync(join(arch, 'flow-state.yaml'), 'tier: thin\nsubsteps: {}\n')

    const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
    const byId = Object.fromEntries(snap.children.map((c) => [c.id, c]))

    assert.equal(byId.T1.phase, 'brainstorming')
    assert.equal(byId.T1.phaseReason, null)
    assert.equal(byId.T1.resumeCommand, `sillyspec run brainstorm --change ${children[0].dir}`)
    assert.equal(byId.T2.phase, 'plan_completed')
    assert.equal(byId.T2.resumeCommand, `sillyspec run execute --change ${children[1].dir}`)
    assert.equal(byId.T3.phase, 'flow_in_progress')
    assert.equal(byId.T3.resumeCommand, `sillyspec flow start --change ${children[2].dir}`)
    assert.equal(byId.T5.phase, 'skeleton_pending')
    assert.equal(byId.T5.phaseReason, 'dir_missing')
    assert.equal(byId.T5.resumeCommand, null, 'dir_missing 未派发无续跑命令')
    assert.equal(byId.P1.phase, 'archived')
    assert.equal(byId.P1.resumeCommand, null)

    // 顶层增量字段：dispatchable = ready ∩ skeleton_pending；resumable ⊆ RESUMABLE_PHASES；phaseSummary 10 态全量
    assert.deepEqual(snap.dispatchable, snap.ready.filter((id) => byId[id].phase === 'skeleton_pending'))
    assert.ok(Array.isArray(snap.resumable))
    for (const id of snap.resumable) assert.ok(RESUMABLE_PHASES.includes(byId[id].phase), `resumable 收录非法态 ${id}:${byId[id].phase}`)
    assert.ok(snap.resumable.includes('T1') && snap.resumable.includes('T2') && snap.resumable.includes('T3'))
    assert.ok(!snap.resumable.includes('T5') && !snap.resumable.includes('P1'))
    assert.deepEqual(Object.keys(snap.phaseSummary).sort(), [...CHILD_PHASES].sort())
    assert.equal(Object.values(snap.phaseSummary).reduce((a, b) => a + b, 0), snap.children.length, '桶和 = 子包总数')
    assert.equal(snap.phaseSummary.archived, 1)
    assert.equal(snap.phaseSummary.brainstorming, 1)
    assert.equal(snap.phaseSummary.plan_completed, 1)
    assert.equal(snap.phaseSummary.flow_in_progress, 1)
    assert.equal(snap.phaseSummary.skeleton_pending, 1)

    // 旧字段零变化：既有顶层与子包字段仍在
    for (const k of ['ready', 'readyForExecute', 'blocked', 'warnings', 'integrationBranches', 'repos', 'joint']) assert.ok(k in snap, `缺旧字段 ${k}`)
    for (const k of ['lifecycle', 'delivered', 'codeAvailable', 'codeAvailableDetail', 'blockers', 'dependsOn']) assert.ok(k in byId.T1, `子包缺旧字段 ${k}`)
  } finally {
    try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('master status 文本渲染：分桶摘要 + 可派发/可续跑分列 + 行尾 phase 文案', async () => {
  const repo = initRepo()
  try {
    const children = [
      { id: 'T1', dir: '2026-12-10-t1-brainstorm' },
      { id: 'T5', dir: '2026-12-10-t5-dir-missing' },
    ]
    writeParent(repo, { children })
    writeOwnership(repo.specBase, children[0])
    await seedChildStageCompleted(repo.specBase, children[0].dir, 'brainstorm', 'in-progress')
    rmSync(join(repo.specBase, 'changes', children[1].dir), { recursive: true, force: true })
    const r = spawnSync(process.execPath, [CLI, '--dir', repo.cwd, 'master', 'status'], {
      cwd: repo.cwd, encoding: 'utf8',
      env: { ...process.env, SILLYSPEC_SESSION_ID: 'master-consistency-test', SILLYSPEC_WATCHER: '0', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
    })
    assert.equal(r.status, 0, r.stderr)
    const out = `${r.stdout || ''}${r.stderr || ''}`
    assert.ok(/2 子包 = /.test(out), `缺分桶摘要行: ${out.slice(-500)}`)
    assert.ok(out.includes('设计中 1'), '分桶 设计中 1 缺失')
    assert.ok(out.includes('未启动 1'))
    assert.ok(out.includes('可派发：'), '缺可派发分列')
    assert.ok(out.includes('可续跑：'), '缺可续跑分列')
    assert.ok(out.includes('brainstorm 进行中'), '缺 phase 文案行尾')
  } finally {
    try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('next/handoff/master status 三面同源一致', async () => {
  const repo = initRepo()
  try {
    const children = [
      { id: 'T1', dir: '2026-12-10-t1-brainstorm' },
      { id: 'T2', dir: '2026-12-10-t2-plan-completed' },
      { id: 'T5', dir: '2026-12-10-t5-dir-missing' },
    ]
    writeParent(repo, { children })
    for (const c of children) writeOwnership(repo.specBase, c)
    await seedChildStageCompleted(repo.specBase, children[0].dir, 'brainstorm', 'in-progress')
    await seedChildStageCompleted(repo.specBase, children[1].dir, ['brainstorm', 'plan'], 'completed')
    rmSync(join(repo.specBase, 'changes', children[2].dir), { recursive: true, force: true })
    // 父包进度行（handoff 的 pm.read 需要变更行在场；父包自身 brainstorm/plan 已完 → 落到待子包推进分支）
    await seedChildStageCompleted(repo.specBase, PARENT, ['brainstorm', 'plan'], 'completed')

    const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
    const byId = Object.fromEntries(snap.children.map((c) => [c.id, c]))
    assert.equal(byId.T1.phase, 'brainstorming')
    assert.equal(byId.T2.phase, 'plan_completed')
    assert.equal(byId.T5.phase, 'skeleton_pending')

    const next = detectNextStep({ cwd: repo.cwd, specDir: repo.specBase, change: PARENT })
    const linesText = (next.detailLines || []).join('\n')
    assert.ok(linesText.includes(children[0].dir) && linesText.includes('brainstorm 进行中'), `next 明细与 status phase 不一致: ${linesText}`)
    assert.ok(linesText.includes(children[1].dir) && linesText.includes('plan 已完成，待执行'), `next 明细与 status phase 不一致: ${linesText}`)
    assert.ok(linesText.includes(children[2].dir) && linesText.includes('骨架未启动'), `next 明细与 status phase 不一致: ${linesText}`)
    // 摘要按桶（已交付/进行中/未启动/不可核验）而非旧「N 个未启动」
    assert.ok(/进行中 2/.test(next.state) && /未启动 1/.test(next.state), `next 摘要分桶缺失: ${next.state}`)
    assert.ok(!/个未启动/.test(next.state), `旧「个未启动」计数残留: ${next.state}`)

    const handoff = await buildHandoff({ cwd: repo.cwd, specBase: repo.specBase, changeName: PARENT })
    assert.equal(handoff.ok, true, handoff.error)
    const handoffText = handoff.lines.join('\n')
    assert.ok(handoffText.includes(next.next), `handoff 建议与 next 不同源: next=${next.next}`)
    assert.equal(handoff.suggestion.reason, next.next, 'handoff suggestion.reason 应复用 detectNextStep 同源输出')
  } finally {
    try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('plan_completed 不建议重新 brainstorm；dir_missing 未启动推荐 master start-child 非 run brainstorm', async () => {
  // 子夹具 A：仅 plan_completed 子包 → next 推荐 run execute（不是 run brainstorm）
  {
    const repo = initRepo()
    try {
      const children = [{ id: 'P4', dir: '2026-12-10-p4-plan-completed' }]
      writeParent(repo, { children })
      writeOwnership(repo.specBase, children[0])
      await seedChildStageCompleted(repo.specBase, children[0].dir, ['brainstorm', 'plan'], 'completed')
      const next = detectNextStep({ cwd: repo.cwd, specDir: repo.specBase, change: PARENT })
      const argv = next.nextCommand && next.nextCommand.argv ? next.nextCommand.argv.join(' ') : ''
      assert.ok(argv.includes('run execute'), `plan_completed 应推荐 run execute: ${argv}`)
      assert.ok(!argv.includes('run brainstorm'), `plan_completed 不得建议重新 brainstorm: ${argv}`)
    } finally {
      try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }
  // 子夹具 B：仅 dir_missing 未启动子包 → next 推荐 master start-child，不推荐 run brainstorm
  {
    const repo = initRepo()
    try {
      const children = [{ id: 'P3', dir: '2026-12-10-p3-unscheduled' }]
      writeParent(repo, { children })
      const next = detectNextStep({ cwd: repo.cwd, specDir: repo.specBase, change: PARENT })
      assert.ok(next.next.includes('master start-child'), `未启动形态应推荐主控协调 start-child: ${next.next}`)
      assert.ok(!/sillyspec run brainstorm/.test(next.next), `未启动形态不得推荐对不存在目录 run brainstorm: ${next.next}`)
      assert.equal(next.nextCommand, null, '未启动形态 nextCommand 应为 null（主控协调动作）')
      assert.ok(!next.state.includes('个未启动'), `摘要不得用旧未启动计数: ${next.state}`)
    } finally {
      try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }
})

async function seedStageWithSteps(specBase, changeName, stage, status, steps) {
  const { ProgressManager } = await import('../src/progress.js')
  const pm = new ProgressManager({ specDir: specBase })
  let prog = pm.read(specBase, changeName)
  if (!prog) prog = await pm.initChange(specBase, changeName)
  prog.stages = prog.stages || {}
  prog.stages[stage] = { status, startedAt: '2026-09-01 00:00:00', completedAt: status === 'completed' ? '2026-09-01 00:01:00' : null, steps }
  pm._write(specBase, prog, changeName)
  try {
    const dbPath = pm._runtimePath(specBase, 'sillyspec.db')
    try { pm._ensureDB(specBase).close() } catch { /* ignore */ }
    ProgressManager._dbPool.delete(dbPath)
  } catch { /* ignore */ }
}

test('评审指引宿主能力四支分流：受管标记>能力声明>宿主自识别>无信号缺省同步', () => {
  assert.equal(resolveReviewHostMode({}), 'unknown')
  assert.equal(resolveReviewHostMode({ SILLYSPEC_MANAGED_CHILD: '1' }), 'managed_child')
  assert.equal(resolveReviewHostMode({ SILLYSPEC_BG_TASK_AWARE: '1' }), 'bg_task_aware')
  assert.equal(resolveReviewHostMode({ CLAUDECODE: '1' }), 'local_interactive')
  assert.equal(resolveReviewHostMode({ CLAUDE_CODE_ENTRYPOINT: 'cli' }), 'local_interactive')
  // 优先级：受管标记覆盖一切
  assert.equal(resolveReviewHostMode({ SILLYSPEC_MANAGED_CHILD: '1', SILLYSPEC_BG_TASK_AWARE: '1', CLAUDECODE: '1' }), 'managed_child')
  assert.equal(resolveReviewHostMode({ SILLYSPEC_BG_TASK_AWARE: '1', CLAUDECODE: '1' }), 'bg_task_aware')

  const managed = renderReviewHostGuidance({ SILLYSPEC_MANAGED_CHILD: '1' })
  assert.ok(managed.includes('禁止 run_in_background') && managed.includes('同步'))
  const aware = renderReviewHostGuidance({ SILLYSPEC_BG_TASK_AWARE: '1' })
  assert.ok(aware.includes('后台') && !aware.includes('禁止 run_in_background'))
  const local = renderReviewHostGuidance({ CLAUDECODE: '1' })
  assert.ok(local.includes('后台'))
  const unknown = renderReviewHostGuidance({})
  assert.ok(unknown.includes('缺省') && unknown.includes('禁止 run_in_background'), '无信号缺省必须同步等待')
})

test('brainstorm Grill 评审指引含宿主能力槽与条件化后台前提', async () => {
  const { definition } = await import('../src/stages/brainstorm.js')
  const grill = (definition.steps || []).find((s) => s && s.name === 'Design Grill 交叉审查')
  assert.ok(grill, '应存在 Design Grill 交叉审查 步骤')
  const p = String(grill.prompt || '')
  assert.ok(p.includes('{REVIEW_HOST_GUIDANCE}'), '评审指引应含宿主能力注入槽')
  assert.ok(p.includes('仅宿主能力允许后台时'), 'Grill 并行化须条件化（非无条件 run_in_background: true）')
})

test('handoff 评审恢复三形态检测（A/B/C）与已消费不提示', async () => {
  const repo = initRepo()
  try {
    const cn = '2026-12-10-review-pending'
    await seedStageWithSteps(repo.specBase, cn, 'brainstorm', 'in-progress', [{ name: 'Design Grill 交叉审查', status: 'pending' }])
    // 评审恢复检测仅对受管目标生效（FR-05 受管会话评审恢复；FR-04 普通变更零新字段零行为变化）
    writeFileSync(join(repo.specBase, 'changes', cn, 'master-ownership.json'), JSON.stringify({
      schemaVersion: 1, project: PROJECT, parentId: '2026-12-10-parent-x', childId: 'c-x', publishedRevision: 1,
      roundSeq: 0, deliveryRoundId: null, roundState: 'pending', deliveredAt: null, invalidatedAt: null,
    }, null, 2))
    const runtimeRoot = join(repo.specBase, '.runtime')
    const runId = 'review-2026-12-30-120000'
    const markerPath = stageReviewMarkerPath(runtimeRoot, 'brainstorm', cn)
    mkdirSync(dirname(markerPath), { recursive: true })
    writeFileSync(markerPath, runId + '\n')
    const reviewDir = join(runtimeRoot, 'stage-reviews', `brainstorm-${runId}`)
    mkdirSync(reviewDir, { recursive: true })
    const reviewPath = join(reviewDir, 'review.json')

    // 形态 A：登记在场但 review.json 缺失
    let ho = await buildHandoff({ cwd: repo.cwd, specBase: repo.specBase, changeName: cn })
    assert.equal(ho.ok, true, ho.error)
    assert.equal(ho.reviewPending && ho.reviewPending.form, 'A')
    assert.equal(ho.reviewPending.runId, runId)
    let text = ho.lines.join('\n')
    assert.ok(text.includes('独立评审未完成') && text.includes('恢复命令'), '形态 A 应提示未完成与恢复命令')
    assert.ok(!text.includes('待消费'), '形态 A 不得提示待消费')

    // 形态 B：骨架占位（双 cannot_verify + 骨架 notes）→ 必须归 B 不得误判 C
    writeFileSync(reviewPath, JSON.stringify({
      schemaVersion: 1, reviewType: 'design', specVerdict: 'cannot_verify', qualityVerdict: 'cannot_verify',
      reviewedFiles: [`changes/${cn}/design.md`], docHash: '0'.repeat(64),
      reviewerNotes: '骨架由 register-stage-review 生成，verdict 待独立审查子代理填写',
    }))
    ho = await buildHandoff({ cwd: repo.cwd, specBase: repo.specBase, changeName: cn })
    assert.equal(ho.reviewPending.form, 'B')
    text = ho.lines.join('\n')
    assert.ok(text.includes('独立评审未完成') && !text.includes('待消费'), '骨架占位应归形态 B（未完成）而非 C')

    // 形态 C：verdict 已落（fail）但评审步未 --done 消费
    writeFileSync(reviewPath, JSON.stringify({
      schemaVersion: 1, reviewType: 'design', specVerdict: 'fail', qualityVerdict: 'pass',
      reviewedFiles: [`changes/${cn}/design.md`], docHash: '0'.repeat(64),
      requiredEvidence: ['x'], reviewerNotes: 'review findings',
    }))
    ho = await buildHandoff({ cwd: repo.cwd, specBase: repo.specBase, changeName: cn })
    assert.equal(ho.reviewPending.form, 'C')
    assert.equal(ho.reviewPending.verdict, 'fail')
    text = ho.lines.join('\n')
    assert.ok(text.includes('评审结论已出') && text.includes('specVerdict=fail') && text.includes('待消费'))
    assert.ok(text.includes('修复闭环'), 'fail 形态 C 指引修复闭环')

    // 已消费：评审步 completed → 不提示
    await seedStageWithSteps(repo.specBase, cn, 'brainstorm', 'in-progress', [{ name: 'Design Grill 交叉审查', status: 'completed' }])
    ho = await buildHandoff({ cwd: repo.cwd, specBase: repo.specBase, changeName: cn })
    assert.equal(ho.reviewPending, null, '评审步已 --done 消费则不再提示')
    assert.ok(!ho.lines.join('\n').includes('独立评审未完成'))

    // 无 marker（无登记）→ 不提示
    rmSync(markerPath, { force: true })
    ho = await buildHandoff({ cwd: repo.cwd, specBase: repo.specBase, changeName: cn })
    assert.equal(ho.reviewPending, null)
  } finally {
    try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('十子包真实样本复刻（隔离双仓）逐子包 phase 断言 + 本仓/跨仓阶段识别一致', async () => {
  const repo = initRepo('master-consistency-ten-')
  const childRepo = initRepo('master-consistency-ten-child-')
  try {
    const defs = [
      ['P1', '2026-12-28-mm-p1', false, 'archived'],
      ['P2', '2026-12-28-mm-p2', false, 'brainstorming'],
      ['P3', '2026-12-28-mm-p3', false, 'skeleton_pending'],
      ['P4', '2026-12-28-mm-p4', false, 'plan_completed'],
      ['T0', '2026-12-28-mm-t0', true, 'archived'],
      ['T1', '2026-12-28-mm-t1', true, 'brainstorming'],
      ['T2', '2026-12-28-mm-t2', true, 'brainstorming'],
      ['T3', '2026-12-28-mm-t3', true, 'brainstorming'],
      ['T4', '2026-12-28-mm-t4', true, 'flow_in_progress'],
      ['T5', '2026-12-28-mm-t5', true, 'skeleton_pending'],
    ]
    const children = defs.map(([id, dir]) => ({ id, dir }))
    writeParent(repo, {
      children,
      childRepos: Object.fromEntries(defs.map(([id, , cross]) => [id, [cross ? 'sillyspec' : 'main']])),
      reposYaml: `  sillyspec: ${childRepo.cwd.replace(/\\/g, '/')}\n`,
    })
    for (const [id, dir, cross, expect] of defs) {
      if (expect === 'archived') {
        if (cross) {
          writeOwnership(repo.specBase, { id, dir })
          mkdirSync(join(childRepo.specBase, 'changes', 'archive', dir), { recursive: true })
        } else {
          const arch = join(repo.specBase, 'changes', 'archive', dir)
          mkdirSync(arch, { recursive: true })
          writeFileSync(join(arch, 'master-ownership.json'), JSON.stringify({
            schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: id, publishedRevision: 1,
            roundSeq: 0, deliveryRoundId: null, roundState: 'pending', deliveredAt: null, invalidatedAt: null,
          }, null, 2))
        }
        continue
      }
      if (expect === 'skeleton_pending') continue // 未派发：无目录无轮次
      writeOwnership(repo.specBase, { id, dir })
      const stateSpecBase = cross ? childRepo.specBase : repo.specBase
      const activeDir = join(stateSpecBase, 'changes', dir)
      mkdirSync(activeDir, { recursive: true })
      if (expect === 'brainstorming') {
        await seedChildStageCompleted(stateSpecBase, dir, 'brainstorm', 'in-progress')
      } else if (expect === 'plan_completed') {
        await seedChildStageCompleted(stateSpecBase, dir, ['brainstorm', 'plan'], 'completed')
      } else if (expect === 'flow_in_progress') {
        writeFileSync(join(activeDir, 'flow-state.yaml'), 'tier: thin\nsubsteps: {}\n')
        await seedChildStageCompleted(stateSpecBase, dir, 'brainstorm', 'in-progress')
      }
    }
    const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
    for (const [id, , , expect] of defs) {
      const c = snap.children.find((x) => x.id === id)
      assert.equal(c.phase, expect, `${id} phase 期望 ${expect}，实际 ${c.phase} (${c.phaseReason})`)
    }
    assert.deepEqual(snap.phaseSummary, {
      archived: 2, cancelled: 0, delivered: 0, skeleton_pending: 2, unknown: 0,
      flow_in_progress: 1, brainstorming: 4, planning: 0, plan_completed: 1, executing: 0,
    })
    // 本仓/跨仓同态同 phase
    const p2 = snap.children.find((x) => x.id === 'P2')
    for (const id of ['T1', 'T2', 'T3']) assert.equal(snap.children.find((x) => x.id === id).phase, p2.phase)
    // 未启动两形态 phaseReason=dir_missing
    for (const id of ['P3', 'T5']) assert.equal(snap.children.find((x) => x.id === id).phaseReason, 'dir_missing')
  } finally {
    try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* ignore */ }
    try { rmSync(childRepo.cwd, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('缺库 / 不可读 → unknown + 机器可读 phaseReason（经 buildMasterSnapshot E2E）', async () => {
  // 缺库：目录在场非骨架 + 无进度库 → progress_db_missing
  {
    const repo = initRepo()
    try {
      const children = [{ id: 'T1', dir: '2026-12-10-t1-nodb' }]
      writeParent(repo, { children })
      writeOwnership(repo.specBase, children[0])
      const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
      const c = snap.children.find((x) => x.id === 'T1')
      assert.equal(c.phase, 'unknown', `缺库应为 unknown，实际 ${c.phase}`)
      assert.equal(c.phaseReason, 'progress_db_missing')
      assert.equal(c.resumeCommand, null)
    } finally {
      try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }
  // 不可读：进度库路径被占为目录（模拟 read_error）→ unknown + read_error:<摘要>
  {
    const repo = initRepo()
    try {
      const children = [{ id: 'T2', dir: '2026-12-10-t2-unreadable' }]
      writeParent(repo, { children })
      writeOwnership(repo.specBase, children[0])
      mkdirSync(join(repo.specBase, '.runtime', 'sillyspec.db'), { recursive: true })
      const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
      const c = snap.children.find((x) => x.id === 'T2')
      assert.equal(c.phase, 'unknown', `不可读应为 unknown，实际 ${c.phase}`)
      assert.ok(String(c.phaseReason).startsWith('read_error:'), `phaseReason 应为 read_error:<摘要>，实际 ${c.phaseReason}`)
    } finally {
      try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }
})

test('生命周期与准入分离：cancelled 不入 ready/dispatchable/resumable；未启动身份豁免不放行交付门', async () => {
  const repo = initRepo()
  try {
    const children = [{ id: 'C1', dir: '2026-12-10-c1-cancelled' }, { id: 'T5', dir: '2026-12-10-t5-dir-missing' }]
    writeParent(repo, { children })
    writeOwnership(repo.specBase, children[0], { roundState: 'cancelled', roundId: null, roundSeq: 0 })
    // T5 无目录无轮次（未启动形态）
    const snap = await buildMasterSnapshot({ cwd: repo.cwd, specBase: repo.specBase })
    const c1 = snap.children.find((x) => x.id === 'C1')
    const t5 = snap.children.find((x) => x.id === 'T5')
    assert.equal(c1.phase, 'cancelled')
    assert.equal(c1.lifecycle, 'cancelled')
    assert.ok(!snap.ready.includes('C1') && !snap.dispatchable.includes('C1') && !snap.resumable.includes('C1'))
    assert.equal(t5.phase, 'skeleton_pending')
    // 身份豁免已生效：identityOk true 且无冲突码
    const summary = inspectMaster(PARENT, null, { specBase: repo.specBase, cwd: repo.cwd })
    const t5c = summary.children.find((c) => c.childId === 'T5')
    assert.equal(t5c.identityOk, true)
    assert.deepEqual(t5c.identityConflicts, [])
    // 但交付类门禁仍被骨架门恒拦（豁免不放行）
    const deliver = checkAdmission(summary, 'child-deliver', { childId: 'T5', phase: 'execute', enforceSkeletonGate: true })
    assert.equal(deliver.allowed, false, '未启动身份豁免不得放行 child-deliver')
    assert.ok(deliver.reasons.includes('child_brainstorm_incomplete:2026-12-10-t5-dir-missing'), JSON.stringify(deliver.reasons))
    const archive = checkAdmission(summary, 'child-archive', { childId: 'T5', phase: 'archive', enforceSkeletonGate: true })
    assert.equal(archive.allowed, false, '未启动身份豁免不得放行 child-archive')
    assert.ok(archive.reasons.includes('child_brainstorm_incomplete:2026-12-10-t5-dir-missing'), JSON.stringify(archive.reasons))
  } finally {
    try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})

test('普通变更零额外负担（无 MASTER 关系零新字段）', async () => {
  const repo = initRepo()
  try {
    const cn = '2026-12-10-plain-change'
    const dir = join(repo.specBase, 'changes', cn)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'design.md'), '# design\n')
    writeFileSync(join(dir, 'requirements.md'), '# req\n')
    writeFileSync(join(dir, 'tasks.md'), '- [ ] task-01: x\n')
    const r = detectNextStep({ cwd: repo.cwd, specDir: repo.specBase, change: cn })
    assert.ok(r && typeof r.state === 'string')
    for (const k of ['phase', 'phaseSummary', 'dispatchable', 'resumable', 'reviewPending']) {
      assert.ok(!(k in r), `普通变更输出不应新增 master 字段 ${k}`)
    }
    assert.notEqual(r.changeKind, 'master_parent')
    assert.notEqual(r.changeKind, 'master_child')
    // 即使 stage 有评审 marker 登记，普通（非受管）变更的 handoff 也不得新增 reviewPending 字段/提示（FR-04 零变化）
    const runtimeRoot = join(repo.specBase, '.runtime')
    const runId = 'review-2026-12-30-130000'
    const markerPath = stageReviewMarkerPath(runtimeRoot, 'brainstorm', cn)
    mkdirSync(dirname(markerPath), { recursive: true })
    writeFileSync(markerPath, runId + '\n')
    await seedChildStageCompleted(repo.specBase, cn, 'brainstorm', 'in-progress')
    const ho = await buildHandoff({ cwd: repo.cwd, specBase: repo.specBase, changeName: cn })
    assert.equal(ho.ok, true, ho.error)
    assert.ok(!Object.prototype.hasOwnProperty.call(ho, 'reviewPending'), '普通变更 handoff 不得新增 reviewPending 字段')
    assert.ok(!ho.lines.join('\n').includes('独立评审未完成'), '普通变更 handoff 不得新增评审提示行')
  } finally {
    try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})
