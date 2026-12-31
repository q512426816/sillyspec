/**
 * next.js — `sillyspec next` 项目状态探测。
 *
 * 输出「状态描述 + 下一步命令 + 依据文件」；并新增结构化 `nextCommand`（可代跑时 `{ argv: [...] }`）
 * 与人类可读 `next` 文本分离（Wave 9 / D-017@v1）：`next --apply` 只按结构化 argv 代跑，禁止切分含中文解释的展示串。
 *
 * 目标归属（Wave 9 / D-017@v1）：
 *   - `--change <name>` 精准定位指定变更（不存在 → targetMissing，不回落全局）；父包/子包/普通变更分支各自推断。
 *   - 无 `--change`：活跃目录按 master-ownership.json + 活跃父包 master.json 区分「根」（普通变更/活跃父包）；
 *     唯一根 → 该根推断；多根 → ambiguous（不自动选择、不代跑）；MASTER 父包根按 manifest 顺序处理全部子包，
 *     不再被目录字典序劫持。
 *   - 受管子包以进度库真实 stage status / flow-state 判阶段（不得以文件存在性代替）：brainstorm 未完成 →
 *     只推荐 run brainstorm（不推荐 plan/execute/archive）；完成者按真实进度推荐后续阶段；候选下一操作经
 *     checkAdmission 同源判定，依赖受阻/冻结/归属异常/目录缺失不推荐。
 *   - 普通变更：有进度库行时按真实阶段，无进度库行（既有文件产物链场景）保持原文件推断兼容。
 *
 * 决策表（两个 skill 合并，普通变更文件兜底）：
 *   1. HANDOFF.json 存在（无 --change 时）→ 交接恢复
 *   2. 活跃变更逐个推断
 *   3. 有 docs/<p>/scan/ 无活跃变更 → brainstorm（已扫描待开变更）
 *   4. 有 REQUIREMENTS.md/ROADMAP.md 无变更 → brainstorm（绿地已有需求）
 *   5. 什么都没有 → init（新项目）或 scan（棕地项目）
 */
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { resolveSpecDir } from './shared.js'
import { inspectMaster, checkAdmission, childFlowLaneAdmission, findActiveParentChildEntry, isManagedSkeletonScaffold, PHASE_LABELS, PHASE_BUCKETS, PHASE_SUMMARY_GROUPS, childPhaseAction } from '../master-status.js'
import { identifyManagedRelation } from '../master-manifest.js'
import { openDatabase } from '../db-engine.js'
// 轻量态相位单源（2026-12-24-agent-blackbox-contract task-02）：flow status 与本模块同一状态同一判定；
// flow-review 仅取 designSectionsFilled（闭包不触及 run/，无环）
import { readFlowState, resolveFlowPhase } from '../flow-state.js'
import { evaluateSpecValidity } from '../flow-validity.js'
import { designSectionsFilled } from '../flow-review.js'

/**
 * 数 tasks.md checkbox：返回 { checked, total }（无文件 → {checked:0,total:0}）
 */
function countTasks(tasksPath) {
  if (!existsSync(tasksPath)) return { checked: 0, total: 0 }
  let checked = 0
  let total = 0
  for (const line of readFileSync(tasksPath, 'utf8').split('\n')) {
    const m = line.match(/^[-*]\s*\[([ xX])\]\s*task-\d+\b/)
    if (!m) continue
    total++
    if (m[1] !== ' ') checked++
  }
  return { checked, total }
}

/** 读取进度库真实阶段状态（只读；无库/无行 → null）。返回 { currentStage, changeStatus, stages: {stage: status} }。 */
function readProgressStages(specBase, changeName) {
  const dbPath = join(specBase, '.runtime', 'sillyspec.db')
  if (!existsSync(dbPath)) return null
  let db = null
  try {
    db = openDatabase(dbPath, { readOnly: true })
    const row = db.prepare('SELECT id, current_stage, status FROM changes WHERE name = ?').get(changeName)
    if (!row) return null
    const stages = {}
    for (const r of db.prepare('SELECT stage, status FROM stages WHERE change_id = ?').all(row.id)) stages[r.stage] = r.status
    return { currentStage: row.current_stage, changeStatus: row.status, stages }
  } catch {
    return null
  } finally {
    try { if (db && typeof db.close === 'function') db.close() } catch { /* ignore */ }
  }
}

/** 读取子包归属凭据（形如 master-ownership.json）；不存在 → null；损坏/缺字段 → { invalid: true }。 */
function readOwnership(changeDir) {
  const p = join(changeDir, 'master-ownership.json')
  if (!existsSync(p)) return null
  try {
    const j = JSON.parse(readFileSync(p, 'utf8'))
    if (!j || typeof j !== 'object' || !j.parentId || !j.childId) return { invalid: true }
    return j
  } catch {
    return { invalid: true }
  }
}

/** 归属凭据存在但损坏时统一 fail-closed 结果（不推荐、不自动推进）。 */
function ownershipInvalidResult(specBase, name) {
  return {
    state: `${name}：子包归属凭据 master-ownership.json 损坏或字段不全`,
    next: '请核实/恢复归属凭据（fail-closed，不自动推进）',
    evidence: [join(specBase, 'changes', name, 'master-ownership.json')],
    nextCommand: null,
    applyBlockedReason: 'ownership_invalid',
  }
}

function managedDefectResult(specBase, name, rel) {
  return {
    state: `${name}：受管关系异常（${rel.code}）`,
    next: `${rel.message || rel.code}——fail-closed，不自动推进`,
    evidence: [join(specBase, 'changes', name, 'master-ownership.json')],
    nextCommand: null,
    applyBlockedReason: rel.code || 'managed_defect',
  }
}

function ownedByActiveParent(specBase, changesRoot, rel, activeSet) {
  const pid = rel && rel.childOwnership && rel.childOwnership.record && rel.childOwnership.record.parentId
  return Boolean(pid && activeSet && activeSet.has(String(pid)) && existsSync(join(changesRoot, String(pid), 'master.json')))
}

/** 目标分类（唯一：identifyManagedRelation + 活跃父包 active.children 成员；mixed_role / 缺归属按受管异常 fail-closed）。 */
function classifyTarget(specBase, changesRoot, name) {
  const dir = join(changesRoot, name)
  let rel = null
  try { rel = identifyManagedRelation({ specBase, parentId: name }) } catch (e) { return { kind: 'error', message: e && e.message } }
  const member = findActiveParentChildEntry(specBase, name)
  if (rel.code === 'mixed_role' || rel.code === 'child_ownership_corrupted' || rel.code === 'child_ownership_unreadable') return { kind: 'managed_defect', rel, member }
  if (rel.code === 'child_ownership') return { kind: 'child', rel, member }
  if (member) return { kind: 'managed_child_missing_ownership', parentId: member.parentId, childId: member.childId, member }
  if (existsSync(join(dir, 'master.json')) || ['parent_active', 'approval_without_master', 'parent_relation_lost', 'joint_without_master', 'master_unreadable', 'master_corrupted', 'approvals_unreadable'].includes(rel.code)) return { kind: 'parent', rel }
  if (isManagedSkeletonScaffold(dir)) return { kind: 'orphan_skeleton', rel }
  return { kind: 'normal', rel }
}

/** 子包下一阶段（唯一判定源，供父包推荐与 `--change <子包>` 共用）。 */
function nextActionForChild(summary, child, specBase) {
  const dir = String(child.dir)
  if (child.delivered) return { delivered: true, dir }
  const phase = child.phase ?? null
  const phaseReason = child.phaseReason ?? null
  // 未启动形态（目录缺失 ∧ 无轮次记录）problems 整体豁免（D-004@v1 三面一致）：
  // 不再因目录缺失/缺归属判 blocked；唯一合法动作是主控协调 master start-child。
  const dirMissingSkeleton = phase === 'skeleton_pending' && phaseReason === 'dir_missing'
  const problems = []
  if (!dirMissingSkeleton) {
    if (!child.activeExists) problems.push(child.archivedExists ? '活动目录缺失（仅归档目录在场）' : '目录缺失')
    if (child.identityOk === false) problems.push(`归属身份冲突（${(child.identityConflicts || []).join('、') || 'identity'}）`)
    if (child.ownershipIssue) problems.push(child.ownershipIssue)
  }
  let kind = 'run'
  let stage = null
  if (child.flowStatePresent) {
    kind = 'flow'
    stage = 'flow'
  } else {
    const p = child.progress
    const sts = p && Array.isArray(p.stages) ? p.stages : []
    const statusOf = (n) => (sts.find((s) => s.stage === n) || {}).status || 'pending'
    if (statusOf('brainstorm') !== 'completed') stage = 'brainstorm'
    else if (statusOf('plan') !== 'completed') stage = 'plan'
    else if (!(child.executeCompleted || statusOf('execute') === 'completed')) stage = 'execute'
    else stage = 'archive' // execute completed 但未交付：交给 child-archive 准入给出缺件原因
  }
  let blockReasons = []
  let admNext = ''
  try {
    if (kind === 'flow') {
      const g = childFlowLaneAdmission(specBase, dir, { cwd: specBase })
      if (g && g.managed && !g.allowed) { blockReasons = g.reasons || []; admNext = g.next || '' }
    } else if (stage === 'archive') {
      const adm = checkAdmission(summary, 'child-archive', { childId: child.childId, phase: 'archive', changeDir: summary.changeDir, enforceSkeletonGate: true })
      if (!adm.allowed) { blockReasons = adm.reasons || []; admNext = adm.next || '' }
    } else {
      const action = stage === 'execute' ? 'child-deliver' : 'child-step'
      const adm = checkAdmission(summary, action, { childId: child.childId, phase: stage, changeDir: summary.changeDir, enforceSkeletonGate: true })
      if (!adm.allowed) { blockReasons = adm.reasons || []; admNext = adm.next || '' }
    }
  } catch (e) {
    blockReasons = [`admission_error:${(e && (e.code || e.message)) || 'error'}`]
    admNext = `准入核验异常（${(e && e.message) || e}）——fail-closed，不推荐该子包`
  }
  const blocked = problems.length > 0 || blockReasons.length > 0
  return { delivered: false, dir, kind, stage, phase, phaseReason, problems, blockReasons, admNext, blocked }
}

/** 子包候选的命令与展示文案（按 phase 消费 childPhaseAction 单源；dir_missing/unknown/终态 → null）。 */
function childActionCommand(child) {
  return childPhaseAction(child)
}

/** 子包阶段文案：按 phase 出（PHASE_LABELS 单源；unknown 带 phaseReason）。 */
function childStageLabel(phase, phaseReason) {
  if (!phase) return ''
  if (phase === 'unknown') return `状态不可核验（${phaseReason || 'unknown'}）`
  return PHASE_LABELS[phase] || String(phase)
}

/** 受管目标结构化字段构造（P0-1/P0-2）：四类分离——推荐/允许动作/未满足前提/需主控协调。 */
function masterAction(id, command, note, { allowed = true, requiresMasterCoordination = false } = {}) {
  return { id, action: id, command: command || null, allowed, requiresMasterCoordination, note }
}
function masterCoord(action, command, reason) {
  return { action, command: command || null, reason }
}
function masterPrecondition(code, met, detail) {
  return { code, met, detail }
}
function parentCoordinationFields({ name, requiredUndelivered = [], recommended = null, jointReady = false, admReason = null } = {}) {
  const allowedActions = []
  if (recommended) allowedActions.push(recommended)
  allowedActions.push(masterAction('parent-execute-coordination', `sillyspec run execute --change ${name}`, '父包协调期可显式进入 execute 执行协调任务并留痕；阶段收口须全部必需子包交付 + 父包 QA + 结构化联验报告', { allowed: true }))
  allowedActions.push(masterAction('start-child', 'sillyspec master start-child <child> --json', '子包派发前由主控核对授权边界并建树/建会话', { allowed: true, requiresMasterCoordination: true }))
  const preconditions = requiredUndelivered.map((x) => masterPrecondition(`required_child_not_delivered:${x.child.dir}`, false, `必需子包 ${x.child.dir} 未有效交付（${childStageLabel(x.info.phase, x.info.phaseReason)}）`))
  if (jointReady) preconditions.push(masterPrecondition('all_required_children_delivered', true, '全部必需子包已交付'))
  else preconditions.push(masterPrecondition('parent_joint_acceptance', false, `父包联合验收未完成：需全部必需子包交付、父包 execute QA pass 与结构化联验报告（${admReason || '经 run execute --done 落盘 joint-acceptance.json'}）`))
  const masterCoordinationRequired = [
    masterCoord('start-child', 'sillyspec master start-child <child> --json', '子包派发/建树/建会话由主控协调（授权边界核对与审批留痕）'),
    masterCoord('converge_master', `sillyspec master branch sync-main --change ${name}`, '子包交付合入集成分支与联验结论收敛需主控协调'),
    masterCoord('merge_to_main', `sillyspec master branch merge-to-main --change ${name}`, '集成分支合入默认分支须经主控审批卡同意'),
  ]
  return { changeKind: 'master_parent', allowedActions, preconditions, masterCoordinationRequired }
}

/** 父包推断（唯一来源：inspectMaster + checkAdmission；manifest 子包顺序，不用目录字典序/文件存在性）。 */
function inferParentChange(changeDir, name, specBase) {
  const ev = (f) => join(specBase, 'changes', name, f)
  try { JSON.parse(readFileSync(join(changeDir, 'master.json'), 'utf8')) } catch {
    return {
      state: `${name}：MASTER 清单 master.json 不可读/损坏`,
      next: '请先修复或恢复 master.json，再重试 sillyspec next（不自动推进）',
      evidence: [ev('master.json')],
      nextCommand: null,
      applyBlockedReason: 'master_unreadable',
      changeKind: 'master_parent',
      allowedActions: [],
      preconditions: [masterPrecondition('master_manifest_readable', false, 'master.json 不可读/损坏')],
      masterCoordinationRequired: [],
    }
  }
  let summary
  try {
    summary = inspectMaster(name, null, { specBase })
  } catch (e) {
    return {
      state: `${name}：MASTER 关系账本异常（${(e && e.code) || 'corrupted'}）`,
      next: '请核实关系账本与回执后重试（fail-closed，不自动推进）',
      evidence: [ev('master.json')],
      nextCommand: null,
      applyBlockedReason: 'master_defect',
      changeKind: 'master_parent',
      allowedActions: [],
      preconditions: [masterPrecondition('master_relation_readable', false, `关系账本异常：${(e && e.code) || 'corrupted'}`)],
      masterCoordinationRequired: [],
    }
  }
  if (!summary.active || !Array.isArray(summary.active.children)) {
    const defect = summary.defect?.code || 'unknown'
    return {
      state: `${name}：MASTER 父包（无有效 active 清单${defect !== 'ok' ? `，defect=${defect}` : ''}）`,
      next: `请核实 master.json/回执状态（${summary.defect?.message || defect}）；不自动推进`,
      evidence: [ev('master.json')],
      nextCommand: null,
      applyBlockedReason: 'master_not_active',
      changeKind: 'master_parent',
      allowedActions: [],
      preconditions: [masterPrecondition('master_active_manifest', false, `无有效 active 清单（defect=${defect}）`)],
      masterCoordinationRequired: [],
    }
  }
  const children = summary.children || []
  const phaseCodes = (summary.dependencyDiagnostics || []).map((d) => d.code).filter((c) => c.startsWith('dependency_phase_'))
  const phaseDiag = phaseCodes.length ? `（部分依赖 ${phaseCodes.join('、')} 按全阶段保守生效，重提案声明合法阶段后经修订批准可恢复并行）` : ''
  const ownerDiags = summary.dependencyDiagnostics || []
  const itemOwnerOf = (nodeId) => {
    const it = (summary.active.items || []).find((x) => String(x.id) === String(nodeId))
    return it && it.targetChildId ? String(it.targetChildId) : String(nodeId)
  }
  const ownerNoteOf = (childId) => {
    const hits = ownerDiags.filter((d) => d.code && d.code.startsWith('dependency_owner_unresolved:') && itemOwnerOf(d.to) === String(childId))
    return hits.length ? `；${hits.map((d) => `${d.code}（${d.from}→${d.to}）`).join('、')}：上游为父包自身交付项，无子包交付判定源（仅登记诊断，不阻断——如需强约束请以上游子包为依赖上游）` : ''
  }
  const dirOf = (id) => {
    const ch = summary.active.children.find((x) => String(x.id) === String(id))
    return ch ? String(ch.dir) : String(id)
  }
  const infos = children.map((ch) => ({ child: ch, info: nextActionForChild(summary, ch, specBase) }))
  const undelivered = infos.filter((x) => !x.info.delivered)
  const lines = []
  for (const { child, info } of undelivered) {
    let body
    if (info.blocked) {
      const deps = (info.blockReasons || []).filter((r) => r.startsWith('dependency_unmet:')).map((r) => r.slice('dependency_unmet:'.length))
      const others = (info.problems || []).concat((info.blockReasons || []).filter((r) => !r.startsWith('dependency_unmet:')))
      if (deps.length) body = `受阻（等待上游 ${deps.join('、')} 有效交付；受约束阶段 ${info.stage || '全部'}${phaseDiag}）`
      else if (others.length) body = `受阻（${others.join('；')}）`
      else body = '受阻'
    } else {
      body = childStageLabel(info.phase, info.phaseReason)
    }
    lines.push(`- ${child.dir}（子包 ${child.childId}${child.required === false ? '，可选' : ''}）：${body}${ownerNoteOf(child.childId)}`)
  }
  for (const rc of summary.relationConflicts || []) lines.push(`- 归属异常：${rc}（禁止推进，请核实父包关系账本）`)
  // Wave 10 / D-018@v1：父包自身阶段优先于子包推荐——brainstorm 自动建包后 plan=pending / in-progress（含 reopen 修订、
  // 待确认）时先完成父包自身计划，不未经判断转入子包；execute completed（或 archive 进行中）时按真实进度推荐归档，
  // 不重复推荐联验。无进度行（历史父包 / 手工建包）保持既有子包推荐（兼容）；显式 `next --change <子包>` 不受此约束。
  // 有 change 行但 stages 无对应阶段行（如 brainstorm 建包后尚未初始化 plan 行）同样按 undefined 跳过——与无进度行同口径。
  const parentProg = readProgressStages(specBase, name)
  const parentStageStatus = (n) => (parentProg && parentProg.stages ? parentProg.stages[n] : undefined)
  const brainstormStatus = parentStageStatus('brainstorm')
  const planStatus = parentStageStatus('plan')
  const executeStatus = parentStageStatus('execute')
  const archiveStatus = parentStageStatus('archive')
  const progressEvidence = join(specBase, '.runtime', 'sillyspec.db')
  // Stage Review P2-1（task-29）：父包 brainstorm 重开修订（阶段机级联置下游 stale）时先完成 brainstorm 修订，不越过它去 plan
  if (brainstormStatus && brainstormStatus !== 'completed') {
    return {
      state: `${name}：MASTER 父包（active r${summary.active.revision}）需求探索修订中——brainstorm=${brainstormStatus}（重开修订 / 待确认，下游阶段随之为 stale）`,
      next: `sillyspec run brainstorm --change ${name}（父包 brainstorm 修订未完成，先完成修订再按计划推进；不自动转入 plan/子包）`,
      evidence: [ev('master.json'), progressEvidence],
      nextCommand: { argv: ['run', 'brainstorm', '--change', name] },
      detailLines: lines,
      changeKind: 'master_parent',
      allowedActions: [masterAction('parent-brainstorm-revision', `sillyspec run brainstorm --change ${name}`, '完成父包 brainstorm 修订')],
      preconditions: [masterPrecondition('parent_brainstorm_revised', false, `父包 brainstorm=${brainstormStatus} 未完成`)],
      masterCoordinationRequired: [],
    }
  }
  if (planStatus && planStatus !== 'completed') {
    const why = planStatus === 'pending' ? 'plan=pending（brainstorm 已自动建包，计划尚未开始）' : `plan=${planStatus}（含 reopen 修订 / 待确认 / 上游修订级联 stale）`
    return {
      state: `${name}：MASTER 父包（active r${summary.active.revision}）自身计划未完成——${why}`,
      next: `sillyspec run plan --change ${name}（父包自身计划未完成，先完成计划再按计划推进子包，不自动转入子包；显式推进某子包用 next --change <子包>）`,
      evidence: [ev('master.json'), progressEvidence],
      nextCommand: { argv: ['run', 'plan', '--change', name] },
      detailLines: lines,
      changeKind: 'master_parent',
      allowedActions: [masterAction('parent-plan', `sillyspec run plan --change ${name}`, '完成父包自身计划后再按计划推进子包')],
      preconditions: [masterPrecondition('parent_plan_completed', false, `父包 plan=${planStatus} 未完成`)],
      masterCoordinationRequired: [],
    }
  }
  if (executeStatus === 'completed' || archiveStatus === 'in-progress') {
    return {
      state: `${name}：MASTER 父包（active r${summary.active.revision}）联合验收已完成（execute completed）`,
      next: `sillyspec run archive --change ${name}（父包 execute 已完成，不重复推荐联验；按真实进度进入归档）`,
      evidence: [ev('master.json'), ev('joint-acceptance.json'), progressEvidence],
      nextCommand: { argv: ['run', 'archive', '--change', name] },
      detailLines: lines,
      changeKind: 'master_parent',
      allowedActions: [masterAction('parent-archive', `sillyspec run archive --change ${name}`, '按真实进度进入归档；需有效联合验收与交付处置核验')],
      preconditions: [masterPrecondition('parent_joint_acceptance', true, '父包 execute 已完成（联合验收已落盘）')],
      masterCoordinationRequired: [masterCoord('merge_to_main', `sillyspec master branch merge-to-main --change ${name}`, '交付合入默认分支须经主控审批卡同意')],
    }
  }
  // 必需/可选分列（与 checkAdmission('parent-execute') 的 required_child_not_delivered 交付契约同源）：可选子包未交付不阻塞父包推荐
  const requiredUndelivered = undelivered.filter((x) => x.child.required !== false)
  const optionalUndelivered = undelivered.filter((x) => x.child.required === false)
  const free = infos.filter((x) => !x.info.delivered && !x.info.blocked)
  if (requiredUndelivered.length === 0) {
    let adm
    try { adm = checkAdmission(summary, 'parent-execute', { changeDir: summary.changeDir }) } catch (e) { adm = { allowed: false, reasons: [`admission_error:${e.code || e.message}`], next: e.message } }
    const state = `${name}：MASTER 父包（active r${summary.active.revision}）全部必需子包已交付${optionalUndelivered.length ? `（可选 ${optionalUndelivered.length} 个未交付，不阻塞联验）` : ''}`
    // 可选未交付明细只补一行汇总（逐子包状态行已在 lines 中带「可选」标注，避免 Stage Review P2-3 重复两行）
    const optionalLines = optionalUndelivered.length ? [`- 可选子包未交付 ${optionalUndelivered.length} 个（required:false，不阻塞父包联验；需要时 next --change <子包> 单独推进）：${optionalUndelivered.map((x) => x.child.dir).join('、')}`] : []
    if (adm.allowed) {
      return {
        state,
        next: `sillyspec run execute --change ${name}（全部必需子包已交付，可进入父包联合验收${optionalUndelivered.length ? '；可选子包未交付不影响' : ''}）`,
        evidence: [ev('master.json')],
        nextCommand: { argv: ['run', 'execute', '--change', name] },
        detailLines: [...lines, ...optionalLines],
        changeKind: 'master_parent',
        allowedActions: [masterAction('parent-joint-acceptance', `sillyspec run execute --change ${name}`, '全部必需子包已交付，可进入父包联合验收')],
        preconditions: [
          masterPrecondition('all_required_children_delivered', true, '全部必需子包已交付'),
          masterPrecondition('parent_qa_review', false, '需父包 execute QA 有效且 pass（经 register-stage-review 登记）'),
          masterPrecondition('joint_acceptance_report', false, '需结构化联验报告（kind: joint-acceptance-report）后经 run execute --done 落盘 joint-acceptance.json'),
        ],
        masterCoordinationRequired: [
          masterCoord('converge_master', `sillyspec master branch sync-main --change ${name}`, '联验后经主控进行交付收敛/集成分支同步'),
          masterCoord('merge_to_main', `sillyspec master branch merge-to-main --change ${name}`, '集成分支合入默认分支须经主控审批卡同意'),
        ],
      }
    }
    return {
      state,
      next: `全部必需子包已交付但父包联验准入未满足：${adm.next || (adm.reasons || []).join('、')}`,
      evidence: [ev('master.json')],
      nextCommand: null,
      applyBlockedReason: 'parent_admission_blocked',
      detailLines: [...lines, ...optionalLines],
      changeKind: 'master_parent',
      allowedActions: [],
      preconditions: (adm.reasons || []).map((r) => masterPrecondition(String(r), false, adm.next || '父包联验准入未满足')),
      masterCoordinationRequired: [],
    }
  }
  const blockedCount = requiredUndelivered.filter((x) => x.info.blocked).length
  // 摘要计数按 PHASE_BUCKETS → PHASE_SUMMARY_GROUPS 分桶（常量单源；不再把未交付计数标注为「未启动」）
  const bucketCounts = new Map(PHASE_BUCKETS.map((b) => [b.key, 0]))
  for (const c of summary.children) {
    const b = PHASE_BUCKETS.find((x) => x.phases.includes(c.phase))
    if (b) bucketCounts.set(b.key, bucketCounts.get(b.key) + 1)
  }
  const bucketLine = PHASE_SUMMARY_GROUPS.map((g) => `${g.label} ${g.buckets.reduce((n, k) => n + (bucketCounts.get(k) || 0), 0)}`).join(' · ')
  const state = `${name}：MASTER 父包（active r${summary.active.revision}）待子包推进（${bucketLine}${blockedCount > 0 ? `，${blockedCount} 个受阻` : ''}${optionalUndelivered.length ? `；可选 ${optionalUndelivered.length} 个未交付` : ''}）`
  if (free.length > 0) {
    // 可启动子包优先必需（required !== false），可选仅在无必需可启动时作候选（显式 --change <子包> 不受此限）
    const pick = free.find((x) => x.child.required !== false) || free[0]
    const { child, info } = pick
    if (info.phase === 'skeleton_pending' && info.phaseReason === 'dir_missing') {
      // 未启动未派发形态：唯一合法入口是主控协调 master start-child（不推荐对不存在目录 run brainstorm）
      return {
        state,
        next: `主控协调：sillyspec master start-child ${child.dir}（子包未派发，目录尚未创建；不推荐 run brainstorm）`,
        evidence: [ev('master.json'), ...undelivered.map((x) => ev(`../${x.child.dir}`))],
        nextCommand: null,
        detailLines: lines,
        ...parentCoordinationFields({
          name,
          requiredUndelivered,
          recommended: masterAction('start-child', `sillyspec master start-child ${child.dir}`, `子包 ${child.dir} 未派发（dir_missing）——派发/建树/建会话由主控协调`, { requiresMasterCoordination: true }),
        }),
      }
    }
    const cmd = childActionCommand(child)
    if (!cmd) {
      return {
        state,
        next: `子包 ${child.dir} 状态：${childStageLabel(info.phase, info.phaseReason)}——无可执行推荐命令（先按 phaseReason 核验）`,
        evidence: [ev('master.json'), ...undelivered.map((x) => ev(`../${x.child.dir}`))],
        nextCommand: null,
        detailLines: lines,
        ...parentCoordinationFields({ name, requiredUndelivered, recommended: null }),
      }
    }
    const suffix = info.phase === 'brainstorming'
      ? `（父包 plan 后先推进可启动子包，不自动进入父包 execute；受阻/缺件见 evidence）`
      : info.kind === 'flow'
        ? `（轻量子包恢复简报；干完跑 flow done 收口；不自动进入父包 execute）`
        : `（子包按真实进度推进 ${info.stage}；不自动进入父包 execute）`
    return {
      state,
      next: `${cmd.display}${suffix}`,
      evidence: [ev('master.json'), ...undelivered.map((x) => ev(`../${x.child.dir}`))],
      nextCommand: { argv: cmd.argv },
      detailLines: lines,
      ...parentCoordinationFields({
        name,
        requiredUndelivered,
        recommended: masterAction('dispatch-child', `sillyspec ${cmd.argv.join(' ')}`, `推荐先推进可启动子包 ${child.dir}（${info.phase || info.stage}）`),
      }),
    }
  }
  const blockers = undelivered.flatMap((x) => x.info.blockReasons || [])
  const depOwners = [...new Set(blockers.filter((r) => r.startsWith('dependency_unmet:')).map((r) => r.slice('dependency_unmet:'.length)))]
  const upstreamDirs = depOwners.map(dirOf)
  if (upstreamDirs.length > 0) {
    return {
      state,
      next: `先推进上游交付：${upstreamDirs.join('、') || '（见 evidence）'}（下游子包依赖其有效交付，交付后自动解除受阻；不自动进入父包 execute）`,
      evidence: [ev('master.json'), ...undelivered.map((x) => ev(`../${x.child.dir}`))],
      nextCommand: null,
      applyBlockedReason: 'dependency_blocked',
      detailLines: lines,
      ...parentCoordinationFields({
        name,
        requiredUndelivered,
        recommended: null,
      }),
      preconditions: [
        ...requiredUndelivered.map((x) => masterPrecondition(`required_child_not_delivered:${x.child.dir}`, false, `必需子包 ${x.child.dir} 未有效交付（${childStageLabel(x.info.phase, x.info.phaseReason)}）`)),
        masterPrecondition('parent_joint_acceptance', false, '父包联合验收未完成：需全部必需子包交付、父包 execute QA pass 与结构化联验报告'),
        ...(depOwners.length ? [masterPrecondition('upstream_delivery_pending', false, `等待上游有效交付：${upstreamDirs.join('、')}`)] : []),
      ],
    }
  }
  return {
    state,
    next: `待推进子包均受阻或归属异常（见明细）；请先核实关系账本/修复缺件后重试（不自动进入父包 execute）`,
    evidence: [ev('master.json'), ...undelivered.map((x) => ev(`../${x.child.dir}`))],
    nextCommand: null,
    applyBlockedReason: 'children_blocked',
    detailLines: lines,
    ...parentCoordinationFields({ name, requiredUndelivered, recommended: null }),
  }
}

/** 显式 `next --change <子包>`：按真实阶段 + 准入给出该子包下一步。 */
function inferChildChange(specBase, dir, name) {
  const ev = (f) => join(specBase, 'changes', name, f)
  const own = readOwnership(join(specBase, 'changes', name))
  if (!own || own.invalid) {
    return {
      state: `${name}：子包归属凭据 master-ownership.json 缺失或损坏`,
      next: '请核实子包归属关系（master-ownership.json）；不自动推进',
      evidence: [ev('master-ownership.json')],
      nextCommand: null,
      applyBlockedReason: 'ownership_invalid',
      changeKind: 'master_defect',
      allowedActions: [],
      preconditions: [masterPrecondition('child_ownership_valid', false, 'master-ownership.json 缺失或损坏')],
      masterCoordinationRequired: [],
    }
  }
  let summary
  try {
    summary = inspectMaster(own.parentId, null, { specBase })
  } catch (e) {
    return {
      state: `${name}：父包 ${own.parentId} 关系账本不可读（${(e && e.code) || 'error'}）`,
      next: '请先恢复父包关系账本；不自动推进',
      evidence: [ev('master-ownership.json')],
      nextCommand: null,
      applyBlockedReason: 'parent_master_unavailable',
      changeKind: 'master_defect',
      allowedActions: [],
      preconditions: [masterPrecondition('parent_master_readable', false, `父包 ${own.parentId} 关系账本不可读`)],
      masterCoordinationRequired: [],
    }
  }
  const child = (summary.children || []).find((c) => c.dir === name || c.childId === own.childId)
  if (!child) {
    return {
      state: `${name}：未列入父包 ${own.parentId} 的 active 清单（归属异常）`,
      next: '请先在父包核实子包挂载关系；不自动推进',
      evidence: [ev('master-ownership.json'), join(specBase, 'changes', own.parentId, 'master.json')],
      nextCommand: null,
      applyBlockedReason: 'child_not_in_active',
      changeKind: 'master_defect',
      allowedActions: [],
      preconditions: [masterPrecondition('child_in_active_manifest', false, `未列入父包 ${own.parentId} 的 active 清单`)],
      masterCoordinationRequired: [],
    }
  }
  const info = nextActionForChild(summary, child, specBase)
  const parentNote = `父包 ${own.parentId}`
  if (info.delivered) {
    return {
      state: `${name}：受管子包（${parentNote}）已交付（deliveryRoundId=${child.deliveryRoundId || '无'}）`,
      next: `该子包已交付；父包下一步请查看 sillyspec next --change ${own.parentId}`,
      evidence: [ev('master-ownership.json')],
      nextCommand: null,
      applyBlockedReason: 'already_delivered',
      changeKind: 'master_child',
      allowedActions: [masterAction('view-parent-next', `sillyspec next --change ${own.parentId}`, '子包已交付，下一步由父包推荐统一评估')],
      preconditions: [],
      masterCoordinationRequired: [],
    }
  }
  if (info.blocked) {
    const deps = (info.blockReasons || []).filter((r) => r.startsWith('dependency_unmet:')).map((r) => r.slice('dependency_unmet:'.length))
    const reasons = [...(info.problems || []), ...(info.blockReasons || [])]
    const why = deps.length
      ? `受阻：等待上游 ${deps.join('、')} 有效交付（下一阶段 ${info.stage || '全部'}）`
      : `受阻：${reasons.join('；') || '准入未满足'}`
    const preconditions = []
    if (deps.length) {
      for (const d of deps) preconditions.push(masterPrecondition(`dependency_unmet:${d}`, false, `等待上游 ${d} 有效交付（下一阶段 ${info.stage || '全部'}）`))
    }
    for (const p of info.problems || []) preconditions.push(masterPrecondition(String(p), false, String(p)))
    for (const r of (info.blockReasons || []).filter((x) => !x.startsWith('dependency_unmet:'))) preconditions.push(masterPrecondition(String(r), false, info.admNext || String(r)))
    if (preconditions.length === 0) preconditions.push(masterPrecondition('child_admission', false, info.admNext || '准入未满足'))
    return {
      state: `${name}：受管子包（${parentNote}，未交付）${childStageLabel(info.phase, info.phaseReason)}`,
      next: `${why}${info.admNext ? `；${info.admNext}` : ''}`,
      evidence: [ev('master-ownership.json')],
      nextCommand: null,
      applyBlockedReason: 'admission_blocked',
      changeKind: 'master_child',
      allowedActions: [],
      preconditions,
      masterCoordinationRequired: [masterCoord('start-child', `sillyspec master start-child ${name} --json`, '若尚未建树/建会话需由主控协调')],
    }
  }
  const cmd = childActionCommand(child)
  if (!cmd) {
    return {
      state: `${name}：受管子包（${parentNote}，未交付）${childStageLabel(info.phase, info.phaseReason)}`,
      next: `状态${childStageLabel(info.phase, info.phaseReason)}——无可执行推荐命令（先按 phaseReason 核验）`,
      evidence: [ev('master-ownership.json')],
      nextCommand: null,
      applyBlockedReason: 'admission_blocked',
      changeKind: 'master_child',
      allowedActions: [],
      preconditions: [masterPrecondition('child_phase_verifiable', false, `状态不可核验（${child.phaseReason || 'unknown'}）`)],
      masterCoordinationRequired: [],
    }
  }
  return {
    state: `${name}：受管子包（${parentNote}，未交付）${childStageLabel(info.phase, info.phaseReason)}`,
    next: `${cmd.display}（${info.kind === 'flow' ? '轻量子包恢复简报；干完跑 flow done 收口' : `子包真实进度下一阶段：${info.stage}`}）`,
    evidence: [ev('master-ownership.json')],
    nextCommand: { argv: cmd.argv },
    changeKind: 'master_child',
    allowedActions: [masterAction('child-next', `sillyspec ${cmd.argv.join(' ')}`, `子包按真实进度推进（${info.stage || info.kind}）`)],
    preconditions: [],
    masterCoordinationRequired: [],
  }
}

/**
 * 轻量态事实（2026-12-24-agent-blackbox-contract task-02）：与 flow status 同款槽位快检——design 四节经
 * flow-review.designSectionsFilled（判据单一源），FR / 绑定槽正则与 flow.js status 逐字一致。
 * @returns {{ designFilled: boolean, frFilled: boolean, bindingsFilled: number, bindingsTotal: number, subDone: string[], docsFilled: boolean }}
 */
function flowFacts(changeDir, st) {
  let designFilled = false, frFilled = false, bindingsFilled = 0, bindingsTotal = 0
  try {
    const dText = readFileSync(join(changeDir, 'design.md'), 'utf8')
    designFilled = designSectionsFilled(dText, { st })
  } catch { /* 无 design */ }
  try {
    const rText = readFileSync(join(changeDir, 'requirements.md'), 'utf8')
    frFilled = /### FR-\d+:/.test(rText.replace(/<!--[\s\S]*?-->/g, ''))
    if (/<!--AGENT:测试绑定FR-\d+/.test(rText)) {
      bindingsTotal = (rText.match(/<!--AGENT:测试绑定FR-\d+/g) || []).length
      bindingsFilled = (rText.match(/<!--AGENT:测试绑定FR-\d+[^\n]*-->\n\S/g) || []).length
    } else {
      const _rows = [...rText.matchAll(/^(FR-\d{2}):\s*(.*)$/gm)]
      bindingsTotal = _rows.length
      bindingsFilled = _rows.filter((m) => m[2].trim() && !m[2].trim().startsWith('（待填')).length
    }
  } catch { /* 无 requirements */ }
  const subDone = ['artifacts', 'ledger', 'patch', 'review', 'probes', 'distill', 'archive', 'events'].filter((k) => st?.substeps?.[k] === 'done')
  const docsFilled = designFilled && frFilled && bindingsFilled >= bindingsTotal && bindingsTotal > 0
  return { designFilled, frFilled, bindingsFilled, bindingsTotal, subDone, docsFilled }
}

/**
 * applyBlockedReason 词表 → REASON_CODES 身份码（2026-12-24-agent-blackbox-contract task-02 / D-008@v2）：
 * 本模块历史词表 ≥13 值，与契约层码表并存不重命名——消费侧（cli-result.resolveRecovery）经此映射，
 * 表外值回落 unclassified_blocked（parity ① 不发射表外码）。原 applyBlockedReason 字段保留。
 */
const APPLY_BLOCKED_REASON_TO_CODE = Object.freeze({
  archived: 'change_archived',
  target_missing: 'change_not_found',
  no_target: 'change_not_found',
  ownership_missing: 'ownership_invalid',
  ownership_invalid: 'ownership_invalid',
  admission_blocked: 'admission_blocked',
  parent_admission_blocked: 'admission_blocked',
  children_blocked: 'dependency_blocked',
  child_not_in_active: 'admission_blocked',
  dependency_blocked: 'dependency_blocked',
  master_defect: 'admission_blocked',
  master_not_active: 'admission_blocked',
  master_unreadable: 'admission_blocked',
  parent_master_unavailable: 'admission_blocked',
  relation_error: 'admission_blocked',
  unresolved_relation: 'admission_blocked',
  managed_defect: 'admission_blocked',
})

/** @param {string|undefined} reason @returns {string} REASON_CODES 内的码（表外回落 unclassified_blocked） */
export function applyBlockedReasonCode(reason) {
  if (!reason) return 'unclassified_blocked'
  return APPLY_BLOCKED_REASON_TO_CODE[reason] || 'unclassified_blocked'
}

/** 普通变更（非 MASTER 父子）：progress 行存在时用真实阶段，缺失时保持文件产物链兼容。 */
function inferChange(changeDir, name, specBase) {
  const has = (f) => existsSync(join(changeDir, f))
  const ev = (f) => join(specBase, 'changes', name, f)
  const t = countTasks(join(changeDir, 'tasks.md'))

  // 轻量变更（thin/flow / micro）优先分支：flow-state.yaml 在场 = 轻量变更
  // （2026-12-24-agent-blackbox-contract task-02：相位经 flow-state.resolveFlowPhase 单源，与 flow status 同判定——
  //  docs 齐但未批准 → 推荐 approve（用户动作）；执行段 → 恢复简报；全勾或归档相 → flow done。
  //  旧「无脑 flow start」把待批准/待收口两态都指回恢复简报，Agent 得再读一次输出才知道下一步）
  if (has('flow-state.yaml')) {
    const st = readFlowState(changeDir)
    const facts = flowFacts(changeDir, st)
    // 升档后被用户拒绝（2026-12-30-micro-escalation-precheck-recovery FR-04）：停止，不推荐重新批准——
    // 只有用户重新决定继续时才显式再确认（approve --user-confirmed）。
    if (st && st.escalated_from_micro && st.spec_rejected === true && !st.spec_rejected_superseded_at) {
      return {
        state: `${name}：micro 升档已被用户拒绝——已停止（不自动归档、不伪造同意）`,
        next: `按用户决定处置：如用户重新决定继续 → sillyspec flow approve --change ${name} --user-confirmed（或另开新变更）`,
        evidence: [ev('flow-state.yaml')],
        nextCommand: null,
        requiresUser: true,
        reasonCode: 'escalated_v3',
      }
    }
    // P0-2 FR-01：与 flow status / flow done 前置门共用的只读有效性判定（零写盘）。
    let validity = null
    try { validity = evaluateSpecValidity({ changeDir, change: name, st }) } catch { validity = null }
    if (validity && validity.current && !validity.current.valid) {
      const stateVal = validity.current.state
      if (stateVal === 'drifted' || stateVal === 'rejected') {
        // micro 免规格审批（D-017@v1）：未升档 micro 的基线漂移恢复入口是 flow start 重入重锚，不是 flow approve
        if (stateVal === 'drifted' && st && st.mode === 'micro' && !st.escalated_from_micro) {
          return {
            state: `${name}：Micro 基线已漂移（tasks.md 头部块或 micro_anchor 与基线不一致）`,
            next: `sillyspec flow start --change ${name}（重入重锚 Micro 基线后重跑 flow done；Micro 免审批）`,
            evidence: [ev('flow-state.yaml')],
            nextCommand: { argv: ['flow', 'start', '--change', name] },
            requiresUser: false,
            reasonCode: 'baseline_drift',
          }
        }
        return {
          state: `${name}：轻量变更 spec 基线${stateVal === 'drifted' ? '已漂移（历史批准与当前正文不一致）' : '被拒绝且未翻越'}`,
          next: `sillyspec flow approve --change ${name}（按当前正文重新批准——用户动作）`,
          evidence: [ev('design.md'), ev('flow-state.yaml')],
          nextCommand: { argv: ['flow', 'approve', '--change', name] },
          requiresUser: true,
          reasonCode: stateVal === 'drifted' ? 'baseline_drift' : 'spec_not_approved',
        }
      }
    }
    const _stForPhase = (validity && validity.current && validity.current.state === 'drifted') ? { ...st, spec_approved: false } : st
    const ph = resolveFlowPhase(_stForPhase, facts)
    const approved = (st?.spec_approved === true || st?.autopilot === true) && (!validity || validity.current.valid)
    const allChecked = t.total > 0 && t.checked >= t.total
    // micro 升档恢复路径（2026-12-30-micro-escalation-precheck-recovery FR-04）：未批准前统一指向
    // verify-drafts 自查 + 用户确认 approve --user-confirmed + 验收选择（与 flow done / status / JSON 同源）。
    if (st?.escalated_from_micro && !approved) {
      return {
        state: `${name}：micro 已升档 v3（待用户确认升档与规格；缺口自查 sillyspec flow verify-drafts --change ${name}）`,
        next: `补齐 design/requirements 待填项后由用户确认升档与规格：sillyspec flow approve --change ${name} --user-confirmed → sillyspec flow done --change ${name} --acceptance <self|agent|skip>`,
        evidence: [ev('design.md'), ev('requirements.md'), ev('flow-state.yaml')],
        nextCommand: { argv: ['flow', 'approve', '--change', name, '--user-confirmed'] },
        requiresUser: true,
        reasonCode: 'escalated_v3',
      }
    }
    // 最近一次验证失败摘要（2026-12-30-verify-failure-diagnosis）：只读 flow-state；存在时
    // state 指出失败摘要、next 指向修复后重跑 flow done（不改相位判定与 apply 语义）。
    const _vf = (st && st.verify_failure && typeof st.verify_failure === 'object') ? st.verify_failure : null
    if (_vf) {
      const _vfSummary = String(_vf.summary || '最近一次验证失败').replace(/\s+/g, ' ').slice(0, 200)
      const _vfResult = typeof _vf.result_path === 'string' && _vf.result_path ? _vf.result_path : null
      return {
        state: `${name}：轻量变更验证失败——${_vfSummary}`,
        next: `修复后重跑 sillyspec flow done --change ${name}（只读查看：sillyspec flow status --change ${name}；不重跑验证）`,
        evidence: [ev('flow-state.yaml'), ...(_vfResult ? [_vfResult] : [])],
        nextCommand: { argv: ['flow', 'done', '--change', name] },
      }
    }
    if (ph.key === 'archive' || (allChecked && approved)) {
      return {
        state: `${name}：轻量变更 ${ph.label}${allChecked ? `（task ${t.checked}/${t.total}）` : ''}`,
        next: `sillyspec flow done --change ${name}`,
        evidence: [ev('flow-state.yaml'), ev('tasks.md')],
        nextCommand: { argv: ['flow', 'done', '--change', name] },
      }
    }
    if (ph.key === 'spec' && facts.docsFilled && !approved) {
      // 2026-12-29 D-018@v2：升档后 approve 必须带 --user-confirmed（无通道/--self-approved exit 2）——next 指引照抄即可用
      const _esc = st?.escalated_from_micro != null && st?.escalated_from_micro !== false && st?.mode !== 'micro'
      return {
        state: `${name}：轻量变更 ${ph.label}`,
        next: _esc
          ? `sillyspec flow approve --change ${name} --user-confirmed（升档后须用户显式确认；禁止无通道 / --self-approved）`
          : `sillyspec flow approve --change ${name}（批准是动码前置义务——用户动作）`,
        evidence: [ev('design.md'), ev('requirements.md')],
        nextCommand: { argv: ['flow', 'approve', '--change', name, ...(_esc ? ['--user-confirmed'] : [])] },
        requiresUser: true,
        reasonCode: 'spec_not_approved',
      }
    }
    return {
      state: `${name}：轻量变更进行中（${ph.label}；task ${t.checked}/${t.total}）`,
      next: `sillyspec flow start --change ${name}（恢复简报；干完跑 flow done 收口）`,
      evidence: [ev('flow-state.yaml'), ev('tasks.md')],
      nextCommand: { argv: ['flow', 'start', '--change', name] },
    }
  }

  // 真实进度库阶段优先（Wave 9 / D-017@v1）：有进度行时不得用文件存在性代替阶段
  const prog = readProgressStages(specBase, name)
  if (prog && prog.stages) {
    const st = (s) => prog.stages[s] || 'pending'
    if (st('brainstorm') !== 'completed') {
      if (st('brainstorm') === 'pending' && !has('proposal.md') && !has('design.md') && !has('tasks.md') && !has('plan.md')) {
        return { state: `${name}：变更目录为空`, next: 'sillyspec run brainstorm（完善 proposal）或清理该空目录', evidence: [ev('（无产物）')], nextCommand: null, applyBlockedReason: 'ambiguous' }
      }
      return {
        state: `${name}：brainstorm ${st('brainstorm') === 'pending' ? '待开始' : '进行中'}`,
        next: `sillyspec run brainstorm --change ${name}（推进 brainstorm 设计产物）`,
        evidence: [ev('design.md')],
        nextCommand: { argv: ['run', 'brainstorm', '--change', name] },
      }
    }
    if (st('plan') !== 'completed') {
      return { state: `${name}：待 plan（brainstorm 已完成）`, next: `sillyspec run plan --change ${name}`, evidence: [ev('tasks.md')], nextCommand: { argv: ['run', 'plan', '--change', name] } }
    }
    if (st('execute') !== 'completed') {
      return { state: `${name}：执行中（task ${t.checked}/${t.total}）`, next: `sillyspec run execute --change ${name}`, evidence: [ev('plan.md'), ev('tasks.md')], nextCommand: { argv: ['run', 'execute', '--change', name] } }
    }
    return { state: `${name}：task 全勾，待归档`, next: `sillyspec run archive --change ${name}`, evidence: [ev('tasks.md'), ev('plan.md')], nextCommand: { argv: ['run', 'archive', '--change', name] } }
  }

  // 无进度库行（存量/文件产物链兜底）：保持既有行为
  if (!has('proposal.md') && !has('design.md') && !has('tasks.md') && !has('plan.md')) {
    return { state: `${name}：变更目录为空`, next: 'sillyspec run brainstorm（完善 proposal）或清理该空目录', evidence: [ev('（无产物）')], nextCommand: null, applyBlockedReason: 'ambiguous' }
  }
  if (!has('design.md')) {
    return { state: `${name}：有 proposal 缺 design.md`, next: `sillyspec run brainstorm --change ${name}（推进到设计产物）`, evidence: [ev('proposal.md')], nextCommand: { argv: ['run', 'brainstorm', '--change', name] } }
  }
  if (!has('tasks.md')) {
    return { state: `${name}：有 design 缺 tasks.md`, next: `sillyspec run brainstorm --change ${name}（末步生成规范文件）`, evidence: [ev('design.md')], nextCommand: { argv: ['run', 'brainstorm', '--change', name] } }
  }
  if (!has('plan.md')) {
    return { state: `${name}：有 tasks.md 缺 plan.md`, next: `sillyspec run plan --change ${name}`, evidence: [ev('tasks.md')], nextCommand: { argv: ['run', 'plan', '--change', name] } }
  }
  if (t.total > 0 && t.checked < t.total) {
    return {
      state: `${name}：执行中（task ${t.checked}/${t.total}）`,
      next: `sillyspec run execute --change ${name}`,
      evidence: [ev('plan.md'), ev('tasks.md')],
      nextCommand: { argv: ['run', 'execute', '--change', name] },
    }
  }
  // verify 阶段已退役：task 全勾即待归档
  return { state: `${name}：task 全勾，待归档`, next: `sillyspec run archive --change ${name}`, evidence: [ev('tasks.md'), ev('plan.md')], nextCommand: { argv: ['run', 'archive', '--change', name] } }
}

/**
 * 探测当前项目状态与下一步命令。
 * @param {{ cwd: string, specDir?: string|null, change?: string|null }} opts
 * @returns {{ state: string, next: string, evidence: string[], activeChanges: Array<{name,checked,total,state}>, nextCommand: {argv:string[]}|null, detailLines?: string[], targetMissing?: boolean, ambiguous?: boolean, applyBlockedReason?: string }}
 */
export function detectNextStep({ cwd, specDir = null, change = null }) {
  const specBase = resolveSpecDir(cwd, { specDir })
  const changesRoot = join(specBase, 'changes')

  // 显式目标：精准定位指定变更（不回落全局；不存在 → targetMissing）
  if (change) {
    const active = (() => {
      try {
        return readdirSync(changesRoot, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== 'archive').map((e) => e.name)
      } catch { return [] }
    })()
    if (!active.includes(change)) {
      const archived = existsSync(join(changesRoot, 'archive', change))
      return {
        state: archived ? `变更「${change}」已归档（无活跃进度）` : `未找到变更「${change}」`,
        next: archived ? `查看归档：changes/archive/${change}/；不自动推进` : '请用 sillyspec status / progress show 核对活跃变更名后重试（不自动执行任意变更）',
        evidence: [],
        activeChanges: [],
        detailLines: [],
        nextCommand: null,
        targetMissing: true,
        applyBlockedReason: archived ? 'archived' : 'target_missing',
      }
    }
    const dir = join(changesRoot, change)
    const cls = classifyTarget(specBase, changesRoot, change)
    let result
    if (cls.kind === 'child') result = inferChildChange(specBase, dir, change)
    else if (cls.kind === 'parent') result = inferParentChange(dir, change, specBase)
    else if (cls.kind === 'managed_defect') result = managedDefectResult(specBase, change, cls.rel)
    else if (cls.kind === 'managed_child_missing_ownership') {
      result = {
        state: `${change}：受管子包（父包 ${cls.parentId} active 清单成员）缺 master-ownership.json（归属异常）`,
        next: '请核实/恢复子包归属凭据（fail-closed，不自动推进）',
        evidence: [join(specBase, 'changes', change)],
        nextCommand: null,
        applyBlockedReason: 'ownership_missing',
      }
    } else if (cls.kind === 'orphan_skeleton') {
      result = {
        state: `${change}：受管骨架缺 master-ownership.json 且无活跃父包成员可归属（归属异常）`,
        next: '请核实父包 master.json / 子包归属凭据（fail-closed，不自动推进）',
        evidence: [join(specBase, 'changes', change, 'design.md')],
        nextCommand: null,
        applyBlockedReason: 'ownership_missing',
      }
    } else if (cls.kind === 'error') {
      result = { state: `${change}：受管关系识别异常`, next: `${cls.message || 'error'}——fail-closed，不自动推进`, evidence: [], nextCommand: null, applyBlockedReason: 'relation_error' }
    } else result = inferChange(dir, change, specBase)
    const t = countTasks(join(dir, 'tasks.md'))
    return { ...result, activeChanges: [{ name: change, checked: t.checked, total: t.total, state: result.state }] }
  }

  // 1. HANDOFF 交接
  for (const handoff of [join(cwd, 'HANDOFF.json'), join(specBase, 'HANDOFF.json')]) {
    if (existsSync(handoff)) {
      return { state: '存在 HANDOFF.json（上次会话交接）', next: '读 HANDOFF.json 后从交接点继续（sillyspec progress show 看活跃进度）', evidence: [handoff], activeChanges: [], nextCommand: null }
    }
  }

  // 2. 活跃变更（排除 archive）
  let active = []
  try {
    active = readdirSync(changesRoot, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== 'archive')
      .map((e) => e.name)
      .sort()
  } catch { /* 无 changes/ 目录 */ }
  if (active.length > 0) {
    // 目标归属：受管子包（ownership 指向活跃父包 / 活跃父包 active.children 列名 / 归属损坏）归属父包、不作独立目标
    const activeSet = new Set(active)
    const isChildOfActiveParent = (name) => {
      const cls = classifyTarget(specBase, changesRoot, name)
      if (cls.kind === 'managed_child_missing_ownership') return true
      if (cls.kind === 'managed_defect') return Boolean(cls.member && activeSet.has(String(cls.member.parentId)) && existsSync(join(changesRoot, String(cls.member.parentId), 'master.json')))
      if (cls.kind === 'child') return ownedByActiveParent(specBase, changesRoot, cls.rel, activeSet) || Boolean(cls.member && activeSet.has(String(cls.member.parentId)))
      return false
    }
    const roots = active.filter((n) => !isChildOfActiveParent(n))
    const progressOf = (n) => {
      const t = countTasks(join(changesRoot, n, 'tasks.md'))
      return { name: n, checked: t.checked, total: t.total }
    }
    if (roots.length === 1) {
      const name = roots[0]
      const dir = join(changesRoot, name)
      const cls = classifyTarget(specBase, changesRoot, name)
      const result = cls.kind === 'child'
        ? inferChildChange(specBase, dir, name)
        : cls.kind === 'parent'
          ? inferParentChange(dir, name, specBase)
          : cls.kind === 'managed_defect'
            ? managedDefectResult(specBase, name, cls.rel)
            : cls.kind === 'managed_child_missing_ownership'
              ? { state: `${name}：受管子包（父包 ${cls.parentId} active 清单成员）缺 master-ownership.json（归属异常）`, next: '请核实/恢复子包归属凭据（fail-closed，不自动推进）', evidence: [join(specBase, 'changes', name)], nextCommand: null, applyBlockedReason: 'ownership_missing' }
              : cls.kind === 'orphan_skeleton'
                ? { state: `${name}：受管骨架缺 master-ownership.json 且无活跃父包成员可归属（归属异常）`, next: '请核实父包 master.json / 子包归属凭据（fail-closed，不自动推进）', evidence: [join(specBase, 'changes', name, 'design.md')], nextCommand: null, applyBlockedReason: 'ownership_missing' }
                : cls.kind === 'error'
                  ? { state: `${name}：受管关系识别异常`, next: `${cls.message || 'error'}——fail-closed，不自动推进`, evidence: [], nextCommand: null, applyBlockedReason: 'relation_error' }
                  : inferChange(dir, name, specBase)
      const activeChanges = active.map((n) => {
        const p = progressOf(n)
        if (n === name) return { ...p, state: result.state }
        return { ...p, state: `${n}：MASTER 子包（父包 ${name}）` }
      })
      return { ...result, activeChanges }
    }
    if (roots.length > 1) {
      const list = roots.join('、')
      return {
        state: `存在 ${roots.length} 个活跃变更（${list}），目标不明确`,
        next: `目标不明确：请用 sillyspec next --change <变更名> 指定目标（不自动执行任意变更；候选：${list}）`,
        evidence: [join(specBase, 'changes')],
        // Stage Review P2-4（task-26）：activeChanges 条目补 state——与其余路径的 {name,checked,total,state} 形态一致（--json 消费面）
        activeChanges: active.map((n) => ({ ...progressOf(n), state: `${n}：候选（目标不明确，用 --change 指定）` })),
        detailLines: [],
        nextCommand: null,
        ambiguous: true,
        applyBlockedReason: 'ambiguous_target',
      }
    }
    return {
      state: `活跃变更均为无法归属到活跃父包的子包（${active.join('、')}）`,
      next: '请核实父包 master.json / 子包归属关系后重试（不自动执行任意变更）',
      evidence: [join(specBase, 'changes')],
      activeChanges: active.map((n) => ({ ...progressOf(n), state: `${n}：归属待核实（fail-closed，不自动推进）` })),
      detailLines: [],
      nextCommand: null,
      ambiguous: true,
      applyBlockedReason: 'unresolved_relation',
    }
  }

  // 3. 已扫描无变更
  const docsDir = join(specBase, 'docs')
  try {
    const scanned = readdirSync(docsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && existsSync(join(docsDir, e.name, 'scan')))
    if (scanned.length > 0) {
      return { state: `已扫描（${scanned.length} 个项目文档），无活跃变更`, next: 'sillyspec run brainstorm "你的想法"', evidence: [join('.sillyspec', 'docs', scanned[0].name, 'scan')], activeChanges: [], nextCommand: null, applyBlockedReason: 'no_target' }
    }
  } catch { /* 无 docs/ */ }

  // 4. 绿地已有需求
  for (const f of ['REQUIREMENTS.md', 'ROADMAP.md']) {
    if (existsSync(join(specBase, f))) {
      return { state: `绿地项目已有 ${f}，无活跃变更`, next: 'sillyspec run brainstorm "你的想法"', evidence: [join('.sillyspec', f)], activeChanges: [], nextCommand: null, applyBlockedReason: 'no_target' }
    }
  }

  // 5. 什么都没有
  return { state: '未初始化（无 .sillyspec 产物）', next: 'sillyspec init（新项目）或 sillyspec scan（棕地项目）', evidence: [], activeChanges: [], nextCommand: null, applyBlockedReason: 'ambiguous' }
}
