/**
 * run/complete.js（W6 Step7b 从 run.js 抽出）。
 *
 * step 完成处理核心：completeStep（调度主干——WAIT/requiresWait 门控 + 各 handler 调用 +
 * completion path 收尾 + single-step path）+ skipStep/waitStep/continueStep（W6 Step7b-2 续搬）。
 * 本 commit（7b-1）先搬 completeStep + 2 独占 helper（validateMetadata/validateFileLocations）。
 *
 * 安全锚：run.js 始终 barrel。completeStep 由 run/command.js 在 --done 路径调用，无测试专用导出
 * （曾以 `_completeStepForTest` 别名 re-export 供 characterization 测试直驱动，2026-08-13 这些测试
 * 全部迁到 CLI 子进程 `sillyspec run <stage> --done`，导出已移除——见 run.js barrel 注释）。
 *
 * 依赖（completeStep 仅用已抽叶子 + 随搬 helper，零 run.js 闭包，零动态 import）：
 *   - shared.js: triggerSync/WAIT_MARKER_RE/getStageSteps；prompt.js: outputStep；gates.js: enforceDepsGate/runStageCompletionGates
 *   - complete-handlers.js: 8 handler；stages/index.js: stageRegistry；worktree-apply.js: formatExecuteSummary
 *   - scan-profile.js: executeScanPreflight/executeScanPostcheck/computeScanProfile（noAI 硬门）
 *   - stages/plan-postcheck.js: executePlanPostcheck（noAI 硬门）
 *   - node: join(path) + existsSync/readdirSync/readFileSync/mkdirSync/writeFileSync/appendFileSync/statSync(fs)
 */
import { join, isAbsolute, resolve } from 'node:path'
import { runtimeStatePath } from '../runtime-paths.js'
import { existsSync, readFileSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs'
import { writeAtomicSync } from '../fs-atomic.js'
import { gitQuiet } from '../git-helper.js'
import { writeCloseTraceArtifacts, projectTraceFaceRows } from '../flow-parity.js'
import { withFileLock } from '../quicklog.js'
import { triggerSync, triggerSyncTerminalStrict, WAIT_MARKER_RE, getStageSteps, formatWaitOptions, resolveRuntimeRoot, getOrCreateMultiRepoContext, resolveChangeDir, writePlatformDocsPointer, isRetiredAutoBrainstormTable, printRetiredAutoBrainstormRefusal } from './shared.js'
import { isExplicitReviewWrite, collectWorktreeChangedFiles } from '../task-review.js'

// 退役自动道守门（2026-10-14-brainstorm-auto-retire）：brainstorm-auto 4 步表已随自动道删除。
// 2026-09-08 双轨互踩 bug 的兼容面（complete 路径感知 auto 表用 auto 定义推进）就此退役——
// 存量 auto 表变更在此明确拒绝（不静默重种清零进度）；--reset/--reopen 走 resetStage 内联
// 重种主模式表 = 恢复出路。
async function getStageStepsAutoAware(stageName, cwd, progress, specDir, changeName = null) {
  if (stageName === 'brainstorm' && isRetiredAutoBrainstormTable(progress?.stages?.brainstorm?.steps)) {
    printRetiredAutoBrainstormRefusal(changeName)
    process.exit(2)
  }
  return getStageSteps(stageName, cwd, progress, specDir)
}

import { executeScanPreflight, executeScanPostcheck, computeScanProfile, executeScanDetectProjects, executeScanResumeCheck, executeScanFinalize } from './scan-profile.js'
import { executeProgressConfirm } from './progress-confirm.js'
import { AUXILIARY_STAGES } from '../constants.js'
import { executePlanPostcheck as runPlanPostcheckLib, parseRepoRegistry } from '../stages/plan-postcheck.js'
import { outputStep, collectStageWaitHistory } from './prompt.js'
import { enforceDepsGate, enforceSymbolImpactGate, warnMissingUiPrototype, completeStageGates, readDesignScale } from './gates.js'
import { handleArchiveConfirmStep, handlePlanGeneratePlanStep, handleScanProjectListStep, handleWorkflowPostCheck, handleQuickStageCompletion, handleExecuteWaveArtifact, assertWaveTasksComplete } from './complete-handlers.js'
import { formatExecuteSummary } from '../worktree-apply.js'
import { validateDecisionModuleRefs } from '../design-facts.js'
import { isEndToEndTaskText } from '../change-risk-profile.js'
import { deriveTitleFromLinkedChange } from '../quicklog.js'
import { validateArchitectureAssessment, renderMasterAlternative } from '../delivery-architecture.js'
import { stageRegistry } from '../stages/index.js' // hasPendingVerifyScanStep 判定面（cli-protocol-trust；缺 import 时 ReferenceError 被 fail-open catch 吞成恒 false——本行即其修复）

// validateMetadata / readDesignScale / validateFileLocations 已迁至 ./gates.js（completeStageGates
// 共享收尾管线，消除 noAI 末步 / continueStep 完成分支绕过 gate 的 S1/S2/S3 不对称）。
// completeStep 阶段完成分支（task-02 接入 completeStageGates）+ brainstorm 下一步提示改 import 自 gates.js。

// 完整流程 change title 刷新：从 proposal/design 首个 # 标题提取中文描述写 changes.title（人类可读
// 展示元信息）。proposal/design 落盘后的**任意步骤持久化点**都调用——单步 --done（brainstorm
// step6 design.md 已落盘但阶段未完）与阶段完成同样刷新，治「brainstorm 全程 title 存英文 autoName
// 兜底」。quick-<hex> 无 proposal/design 目录，deriveTitleFromLinkedChange 返回 '' 不刷新
// （quick 走 handleQuickStageCompletion 的 extractTitleFromResult）。失败静默（不阻断流程）。
// ── Wave 边界 handoff 纪律（2026-09-21 R5 接线 ql-20260921-007）──
// rollout 实证（sess_418fc2bb，2026-09-21）：单会话跨 4 Wave 背 ~130K 上下文 ×176 请求，
// ≈1/4 墙钟是肥上下文结构税（缓存 99% 救账单不救墙钟）。B4a 交接块已在场，缺的只是纪律——
// 本 helper 维护「变更 × 会话 → 已完成 Wave 步计数」账本，同会话跨 ≥2 Wave 时升级提示语气。
// 纯函数（IO 由调用方做）：返回更新后的账本 + 是否达 advisory 阈值。
export function updateWaveSessionLedger(ledger, sessionId, waveName) {
  const sid = String(sessionId || 'anon')
  const prev = ledger && ledger.sessionId === sid ? (ledger.waveCount || 0) : 0
  const next = { sessionId: sid, waveCount: prev + 1, lastWave: waveName || null, at: new Date().toISOString() }
  return { ledger: next, crossWaveAdvisory: next.waveCount >= 2 }
}

/**
 * 阶段-会话账本（token 减负④，2026-09-23 R9 实证后）：同一 SILLYSPEC_SESSION_ID 连续完成
 * ≥2 个流程阶段 → 升级告警（同 Wave 账本的阶段粒度版）。R9 数据：单会话五阶段 53.5M 输入、
 * 尾段单轮 30 万+、archive 3 分钟 7.2M——肥上下文税随会话内阶段数单调累积。架构约束
 * （conventions 钉）：CLI 只产信号与接力载荷，不做会话编排——新会话创建者是用户或平台
 * （session-fork 基建），升级块动作主体必须写明。纯函数（IO 由调用方做）。
 */
export function updateStageSessionLedger(ledger, sessionId, stageName) {
  const sid = String(sessionId || 'anon')
  const prev = ledger && ledger.sessionId === sid ? (ledger.stageCount || 0) : 0
  const stages = ledger && ledger.sessionId === sid && Array.isArray(ledger.stages) ? [...ledger.stages] : []
  stages.push(String(stageName || ''))
  const next = { sessionId: sid, stageCount: prev + 1, stages: stages.slice(-8), lastStage: stageName || null, at: new Date().toISOString() }
  return { ledger: next, crossStageAdvisory: next.stageCount >= 2 }
}

function refreshChangeTitleFromArtifacts(pm, cwd, specBase, changeName) {
  if (!changeName || /^quick-[0-9a-f]{8}$/.test(changeName)) return
  try {
    const refinedTitle = deriveTitleFromLinkedChange(specBase, changeName)
    if (refinedTitle) pm.updateChangeMeta(cwd, changeName, { title: refinedTitle })
  } catch { /* title 刷新失败不阻断 */ }
}

/**
 * 坑1：用 --done --answer 解掉「已 waiting 的步骤」。
 *
 * completeStep 的 currentIdx 选择（findIndex pending||in-progress）排除 waiting，导致
 * --done --answer 落到已 --wait 暂停的 requiresWait 步骤时跳过它、--answer 静默丢失、步骤永久
 * 卡 WAITING、末步报「Step N 等待用户输入」无法 finish。本函数把首个 waiting 步骤拉回 pending
 * + 补 waitAnswer（对齐 continueStep 对 requiresWait 的 shouldReturnToCurrentStep=回 pending 语义），
 * 让主流程 requiresWait 门控见 waitAnswer 已置→不阻断→正常 completed。
 *
 * @param {object[]} steps - stageData.steps（原地修改）
 * @param {string|null|undefined} doneAnswer - --answer 值；空则不触发（返回 -1）
 * @param {string} nowStr - 时间戳字符串（用于 waitAnswers[].answeredAt）
 * @returns {number} 被解的 waiting 步骤 idx；无 waiting 或无 answer 返回 -1
 */
export function resolveWaitingStepWithAnswer(steps, doneAnswer, nowStr) {
  if (!doneAnswer) return -1
  const waitIdx = steps.findIndex(s => s && s.status === 'waiting')
  if (waitIdx === -1) return -1
  const ws = steps[waitIdx]
  ws.waitAnswer = doneAnswer
  ws.waitAnswers = Array.isArray(ws.waitAnswers) ? ws.waitAnswers : []
  ws.waitAnswers.push({ round: (ws.waitRound || 0) + 1, answer: doneAnswer, answeredAt: nowStr })
  delete ws.waitReason
  delete ws.waitOptions
  delete ws.waitedAt
  ws.status = 'pending'
  ws.completedAt = null
  return waitIdx
}

// ══ 交付边界专属确认：4 条回答消费路径统一拦截（2026-12-14-delivery-boundary-review task-03 / FR-02 / D-002@v2、D-007@v1）════
// pendingQuestion 零 SQLite schema：绑定关系只存 CLI 独占维护的 delivery-boundary.json（stageName/stepName 精确匹配，
// 不误伤无关普通 wait 步）。挂起时机＝完整道 --wait / --done --answer / --continue 首次检测到需确认的提案（本模块
// ensureDeliveryPendingQuestion，持边界短锁写盘）；消费时机＝本文件 4 条路径（resolveWaitingStepWithAnswer 调用点 /
// requiresWait+--answer 强制 priorConfirmed=false / continueStep / completeStepBurst 经 completeStep）统一经
// interceptDeliveryConfirmation 做 parseDeliveryDecision 确定性裁决——普通「继续/好/选实现方式/含条件修改」归 revise 不授权，
// approve/reject_split/reject_revision 才落账本。渲染（prompt.js {DELIVERY_BOUNDARY}）严格只读零写盘。

const DELIVERY_STAGES = new Set(['brainstorm', 'plan', 'execute'])

/** 与 delivery-boundary.js manifestOf 同口径的 7 字段白名单投影（project/parentId/revision 由账本权威给定，不信提案自述）。 */
function deliveryManifestOf(proposal, project, parentId, revision) {
  return { project, parentId, revision, items: proposal.items ?? [], children: proposal.children ?? [], dependencies: proposal.dependencies ?? [], contracts: proposal.contracts ?? [] }
}

/** 受控选项（与 parseDeliveryDecision 的 approve token 同口径；D-015@v1 按问题类型只渲染合法裁决，整段精确匹配）。 */
export function deliveryControlledOptions(question) {
  if (!question || typeof question !== 'object') {
    throw new Error('deliveryControlledOptions 需要 pendingQuestion 对象（状态一致性强校验：空/非对象 fail-closed）')
  }
  const kind = question.kind
  const digest8 = String(question.digest || '').slice(0, 8)
  if (!question.questionId || !Number.isInteger(question.revision) || !digest8) {
    throw new Error(`deliveryControlledOptions 待确认问题字段不全（questionId/revision/digest）：${JSON.stringify({ questionId: question.questionId, revision: question.revision, digest: question.digest })}`)
  }
  if (kind === 'delivery-split') return [`approve:${question.questionId}:${question.revision}:${digest8}`, '不拆']
  if (kind === 'delivery-reassessment') return [`approve:${question.questionId}:${question.revision}:${digest8}`, '拒绝修订']
  throw new Error(`deliveryControlledOptions 未知问题类型 ${String(kind)}——合法的受控选项不存在（fail-closed）`)
}

/** 孤儿 pending_review 的识别（仅此一类可经 ensure 重算提案差异重建对应问题；其余状态问题 fail-closed）。 */
function issuesOnlyOrphanReassessment(issues) {
  return issues.length === 1 && /孤儿待复评/.test(issues[0])
}

/**
 * 首次检测到需确认的交付提案 → 挂起 pendingQuestion（绑定 stageName/stepName）；已挂起则原样返回。
 * 零提案 / 单目标无取舍 → question:null 且零写盘（普通单目标零税）；提案结构非法或 legacy_master_conflict → 抛错（调用方 fail-closed）。
 * @returns {Promise<{question: object|null, created: boolean, assessment: object|null}|null>} 无提案 → null
 */
export async function ensureDeliveryPendingQuestion({ stageName, stepName, changeName, specBase, cwd, factsContext = null, project: projectArg = null }) {
  if (!changeName || !specBase || !DELIVERY_STAGES.has(stageName)) return null
  const changeDir = join(specBase, 'changes', changeName)
  const db = await import('../delivery-boundary.js')
  const proposal = db.readProposal(changeDir)
  if (!proposal) return null
  if (db.detectLegacyMasterConflict(changeDir, proposal)) {
    throw new db.BoundaryError('legacy_master_conflict', `历史 MASTER.md（无 master_schema: v1 头）与新 delivery-proposal.json 并存于 ${changeDir}——历史 MASTER 只读不自动迁移；请移出提案或单立迁移方案交用户决定`)
  }
  const ledger = db.readBoundaryLedger(changeDir)
  // D-014@v1：项目身份独立解析——账本自述 project 不得充当当前运行环境证明（历史账本可被复制到其他项目目录）。
  const project = projectArg ?? (await import('../delivery-canonical.js')).resolveCanonicalProjectIdentity({ cwd, specBase })
  if (ledger && ledger.project !== project) {
    throw new db.BoundaryError('project_identity_mismatch', `账本 project=${ledger.project} ≠ 当前项目 ${project}（${changeDir}）——历史账本不得充当当前运行环境身份证明；请在原项目目录操作或人工核实账本归属`)
  }
  // D-015@v1：状态一致性断言——孤儿 pending_review（有基线但无对应问题/草案）可由本次 ensure 重算提案差异重建问题；其余不一致 fail-closed。
  const stateIssues = ledger ? db.deliveryStateIssues(ledger) : []
  const recoverableOrphan = stateIssues.length > 0 && issuesOnlyOrphanReassessment(stateIssues) && ledger?.baseline && !ledger?.pendingQuestion && !ledger?.activeDraft
  if (stateIssues.length > 0 && !recoverableOrphan) {
    throw new db.BoundaryError('boundary_state_inconsistent', `交付边界账本状态不一致（${changeDir}）：${stateIssues.join('；')}——fail-closed，请人工核实账本或重跑 --wait 重建确认问题`)
  }
  if (ledger?.pendingQuestion) return { question: ledger.pendingQuestion, created: false, assessment: null }
  const parentId = changeName // 拆分父包＝本变更（MASTER.md 所在变更目录；C 的 master.json 落父变更目录）
  // 能力事实只在「有提案」时读取（A/B 参数纪律：readFacts(cwd, { cwd, specBase, factsContext })，单目标零读盘）
  const facts = (await import('../runtime-capability-facts.js')).readFacts(cwd, { cwd, specBase, factsContext })
  const assessment = db.assessDelivery(proposal.sourceRefs, ledger?.baseline ?? null, facts, proposal, { project, parentId })
  // 提案在场即须结构合法（FR-01 硬校验：原始项丢失 / tbd 冒充 / deferred-cancelled 缺依据 / 悬空引用一律 fail-closed），
  // 不因 requiresUserConfirmation 为假而放行——无效提案不得被当成「单目标零税」静默通过
  if (!assessment.valid) {
    throw new db.BoundaryError('proposal_invalid', `delivery-proposal.json 结构校验失败：${(assessment.issues || []).join('；')}`, { issues: assessment.issues })
  }
  // 已有批准基线：仅承诺级变动才需复评确认（普通实现文件增减/非清单字段变化零触发——diffDelivery 四类之外恒 false）。
  // 承诺级变动即使新提案已无 split-child/deferred/cancelled（requiresUserConfirmation 为假，例如 deferred→in-scope）也须挂起
  // 复评问题（delivery-reassessment）——旧批准不得复用于新版（盲测 s08 暴露：无挂起点则 --wait 不生成 pendingQuestion、修改无从确认）
  if (ledger?.baseline) {
    // 基线后无承诺级变动 → 旧批准仍有效，零触发（即便提案含 split-child 形态项）
    if (!assessment.diff.hasCommitmentChange) {
      if (recoverableOrphan) {
        throw new db.BoundaryError('boundary_state_inconsistent', `账本 reassessment=pending_review 但无对应 pendingQuestion，且当前提案相对基线无承诺级变动可重建（${changeDir}）——fail-closed，请人工核实账本`)
      }
      return { question: null, created: false, assessment }
    }
  } else if (recoverableOrphan) {
    throw new db.BoundaryError('boundary_state_inconsistent', `账本 reassessment=pending_review 但无已批准基线可重建对应问题（${changeDir}）——fail-closed，请人工核实账本`)
  } else if (!assessment.requiresUserConfirmation) {
    return { question: null, created: false, assessment }
  }
  // D-015@v1：盘上提案仍是用户已拒绝修订的那版草案 → 旧基线继续有效，不重复挂起复评问题（与 validator/gates 同源）
  if (ledger?.baseline && db.isRejectedDraft(ledger, proposal, { project, parentId })) {
    return { question: null, created: false, assessment }
  }
  // 校验点 ①（D-009@v1）：即将挂起新问题前校验整体交付架构评估证据块；三条零触发路径均已在此前 return
  // （baseline 无承诺级变动 / 无需确认 / isRejectedDraft）——普通单目标零触及。
  const archCheck = validateArchitectureAssessment(proposal)
  if (!archCheck.ok) {
    throw new db.BoundaryError('proposal_invalid', `delivery-proposal.json 整体交付架构评估证据块校验失败：${archCheck.errors.join('；')}`, { issues: archCheck.errors })
  }
  const question = {
    questionId: `dq-r${assessment.revision}-${String(assessment.digest).slice(0, 8)}`, kind: assessment.questionPayload.kind,
    stageName, stepName, parentId, revision: assessment.revision, digest: assessment.digest, manifest: assessment.questionPayload.manifest,
    sourceRefs: proposal.sourceRefs, affectedIds: assessment.diff.affectedIds, affectedChildIds: assessment.diff.affectedChildIds, affectedContracts: assessment.diff.affectedContracts,
    masterAlternativeShown: proposal.architectureAssessment?.masterAlternative?.viable === true,
    masterAlternativeSummary: proposal.architectureAssessment?.masterAlternative?.viable === true ? (proposal.architectureAssessment.masterAlternative.summary ?? null) : null,
    masterAlternativeCardPresented: null,
  }
  await db.upsertPendingQuestion({ changeDir, specBase, project, changeId: changeName, question })
  // D-024@v1：挂起时落「待答问题清单」（.sillyspec/.runtime/confirm-pending/）——平台 daemon 据此对真实用户消息
  // 做整段精确匹配后签发一次性确认凭证；以 ledger 内已落盘形态为准（含 createdAt，供 grant 时序校验）。
  const savedPq = db.readBoundaryLedger(changeDir)?.pendingQuestion
  if (savedPq) {
    const { writeConfirmPending } = await import('../confirm-evidence.js')
    writeConfirmPending({ cwd, changeName, question: savedPq })
  }
  return { question, created: true, assessment }
}

/**
 * 专属确认裁决消费（4 条路径共用）。未命中（无账本/无 pendingQuestion/绑定步骤不匹配）→ null 不干预；
 * 命中 → 实时重算 digest（提案补改 → 刷新 pendingQuestion 使旧回答失效并阻断）→ parseDeliveryDecision 分派：
 * approve → approveDelivery（无嵌套锁序交接 C / 无 C 诚实 pending_c_apply）；reject_split → recordRejectedSplit；
 * reject_revision → recordRejectedRevision；revise → 阻断不授权。返回 { blocked, decisionKind, reason, result?, question }。
 */
export async function interceptDeliveryConfirmation({ stageName, stepName, changeName, specBase, cwd, answer, masterSubmitter = undefined, moduleUrl = undefined, project: projectArg = null, isTTY = undefined }) {
  if (!changeName || !specBase || !answer || !DELIVERY_STAGES.has(stageName)) return null
  const changeDir = join(specBase, 'changes', changeName)
  const db = await import('../delivery-boundary.js')
  const ledger = db.readBoundaryLedger(changeDir)
  const pq = ledger?.pendingQuestion
  if (!pq || pq.stageName !== stageName || pq.stepName !== stepName) return null
  // D-014@v1：项目身份独立解析（禁止 ledger.project 自证）——账本/提案复制到身份不同项目目录时回答不得放行
  const project = projectArg ?? (await import('../delivery-canonical.js')).resolveCanonicalProjectIdentity({ cwd, specBase })
  if (ledger.project !== project) {
    console.error(`❌ 交付边界项目身份失配：账本 project=${ledger.project} ≠ 当前项目 ${project}——历史账本不得充当当前运行环境身份证明，回答不消费、账本不推进。`)
    return { blocked: true, decisionKind: 'revise', reason: 'project_identity_mismatch', question: pq }
  }
  // D-015@v1：消费前状态一致性断言——账本问题/草案/复评冻结态必须自洽；不一致拒绝消费（零写盘）。
  const stateIssues = db.deliveryStateIssues(ledger)
  if (stateIssues.length > 0) {
    console.error(`❌ 交付边界账本状态不一致（${stateIssues.join('；')}）——fail-closed 拒绝消费回答、不推进账本；请人工核实或重跑 --wait 重建确认问题。`)
    return { blocked: true, decisionKind: 'revise', reason: 'boundary_state_inconsistent', question: pq }
  }
  const proposal = db.readProposal(changeDir)
  const { computeManifestDigest } = await import('../delivery-canonical.js')
  const live = proposal ? computeManifestDigest(deliveryManifestOf(proposal, project, pq.parentId, pq.revision)) : null
  if (live !== pq.digest) {
    // 校验点 ②（D-009@v1）：摘要刷新前先校验证据块——不通过 MUST NOT 刷新 pendingQuestion（否则产生可批准的新受控选项）
    if (proposal) {
      const archCheck = validateArchitectureAssessment(proposal)
      if (!archCheck.ok) {
        console.error(`❌ 交付提案在确认期间已被修改，且整体交付架构评估证据块校验失败：${archCheck.errors.join('；')}`)
        console.error('   已拒绝刷新待确认问题、不生成新受控选项；请修正 delivery-proposal.json 的 architectureAssessment（字段口径见 brainstorm「交付边界前置核对」落盘节）后重试。')
        return { blocked: true, decisionKind: 'revise', reason: 'proposal_invalid', question: pq }
      }
    }
    // 提案在确认期间被补改（目录名/清单/承诺）：刷新 pendingQuestion 绑定新摘要——旧回答按 digest 变化失效
    // 并同步重算 MASTER 备选留痕三字段（D-011@v1：备选信息与提案同步，不得陈旧）
    if (live) {
      const arch = proposal?.architectureAssessment
      const shownAfter = arch?.masterAlternative?.viable === true
      await db.upsertPendingQuestion({ changeDir, specBase, project, changeId: changeName, question: { ...pq, digest: live, manifest: deliveryManifestOf(proposal, project, pq.parentId, pq.revision), sourceRefs: proposal.sourceRefs,
        masterAlternativeShown: shownAfter,
        masterAlternativeSummary: shownAfter ? (arch.masterAlternative.summary ?? null) : null,
        masterAlternativeCardPresented: null } })
      const refreshedPq = db.readBoundaryLedger(changeDir)?.pendingQuestion
      if (refreshedPq) {
        const { writeConfirmPending } = await import('../confirm-evidence.js')
        writeConfirmPending({ cwd, changeName, question: refreshedPq })
      }
    }
    console.error(`❌ 交付提案在确认期间已被修改（摘要 ${String(pq.digest).slice(0, 8)} → ${live ? live.slice(0, 8) : '提案已删除'}）：旧回答失效，pendingQuestion 已刷新——请对照最新提案重新确认。`)
    if (live) console.error(`   最新受控选项：${deliveryControlledOptions({ ...pq, digest: live }).join(' ｜ ')}`)
    return { blocked: true, decisionKind: 'revise', reason: 'digest_changed', question: pq }
  }
  const decision = db.parseDeliveryDecision(answer, pq)
  if (decision.decisionKind === 'revise') {
    if (decision.reason === 'decision_kind_mismatch') {
      console.error(`❌ 回答「${String(answer ?? '').trim()}」与当前问题类型（${pq.kind}）不匹配——跨类型回答不构成裁决，不修改 mode/revision/既有批准。`)
    } else {
      console.error(`❌ 回答未构成对交付边界专属确认的明确裁决（归 revise，不授权）：否定/疑问/条件/引用 token/矛盾含混回答、普通「继续/好/可以」、含条件修改（如「同意但延期」）均不得替代本版拆分/修订批准。`)
    }
    console.error(`   待确认问题 ${pq.questionId}（${pq.kind}）r${pq.revision} 摘要 ${String(pq.digest).slice(0, 8)}，绑定 ${pq.stageName}: ${pq.stepName}`)
    const opts = deliveryControlledOptions(pq)
    console.error(`   受控选项（整段精确匹配；${pq.kind === 'delivery-split' ? '首次拆分 → token 或「确认拆分」；拒绝拆分 → 「不拆」' : '承诺级修订复评 → token 或「确认修订」；拒绝修订 → 「拒绝修订」'}）：${opts.map((x) => `--answer "${x}"`).join(' ｜ ')}；先修改 delivery-proposal.json 再重新确认会令旧回答自动失效。`)
    if (pq.masterAlternativeShown === true) {
      const alt = renderMasterAlternative({ masterAlternative: { viable: true, summary: pq.masterAlternativeSummary } })
      if (alt) console.error(`   ${alt}`)
    }
    return { blocked: true, decisionKind: 'revise', reason: decision.reason || 'not_a_decision', question: pq }
  }
  // 防御性类型合法性双保险（parseDeliveryDecision 已限制；禁止跨类型切换 mode/推进 revision/清空问题/覆盖批准）
  if ((decision.decisionKind === 'reject_split' && pq.kind !== 'delivery-split') || (decision.decisionKind === 'reject_revision' && pq.kind !== 'delivery-reassessment')) {
    console.error(`❌ 裁决类型 ${decision.decisionKind} 与当前问题类型 ${pq.kind} 不匹配——不落盘、不推进。`)
    return { blocked: true, decisionKind: 'revise', reason: 'decision_kind_mismatch', question: pq }
  }
  // D-024@v1 裁决回答证据门（task-32）：approve/reject 是本来就需要用户确认的裁决节点，答案形态正确不等于回答来自真实用户。
  // 受控 token 印在 CLI 输出里，执行侧复读即「形态正确」——故裁决类消费须叠加真实用户回复证据：
  // stdin 为 TTY（用户亲自在终端消费）或平台 daemon 按真实用户消息签发的一次性凭证（confirm-grants）。
  // 无证据 → 拒绝消费、零写入、待确认问题与草案原样保留（保持等待；禁止 sleep 重试、禁止以需求原文推断代答）。
  let evidence = null
  if (decision.decisionKind !== 'revise') {
    const { checkDecisionEvidence } = await import('../confirm-evidence.js')
    evidence = checkDecisionEvidence({ cwd, pendingQuestion: pq, isTTY })
    if (!evidence.ok) {
      console.error(`❌ 裁决类回答缺少真实用户回复证据（${evidence.reason}）——拒绝消费、零写入；待确认问题 ${pq.questionId}（${pq.kind}）r${pq.revision} 与草案原样保留。`)
      console.error('   专属确认的批准/拒绝必须由真实用户回复驱动：执行侧不得以需求原文推断、复读受控 token、代填裁决或自批。')
      console.error('   • 交互终端：由用户亲自运行 sillyspec run <stage> --continue --answer "<裁决>"（stdin 为 TTY 时放行）')
      console.error('   • 平台会话：用户回复消息命中受控答案集后，由平台 daemon 签发 .sillyspec/.runtime/confirm-grants/ 一次性凭证')
      console.error('   • 无真实回复证据：本轮到此结束并如实告知用户待确认问题；等待期间保持现状，不推进、不归档、不手改账本。')
      return { blocked: true, decisionKind: decision.decisionKind, reason: 'confirm_evidence_missing', evidenceReason: evidence.reason, question: pq }
    }
  }
  const ctx = { changeDir, specBase, cwd, changeId: changeName, project, ...(evidence ? { confirmedVia: evidence.via } : {}), ...(masterSubmitter !== undefined ? { masterSubmitter } : {}), ...(moduleUrl !== undefined ? { moduleUrl } : {}) }
  if (decision.decisionKind === 'approve') {
    // 校验点 ③（D-009@v1）：批准前实时复核——兜底 ①② 与批准之间的 TOCTOU（盘上提案此刻缺证据块则 blocked）
    if (proposal) {
      const archCheck = validateArchitectureAssessment(proposal)
      if (!archCheck.ok) {
        console.error(`❌ 交付提案在批准前整体交付架构评估证据块校验失败：${archCheck.errors.join('；')}`)
        console.error('   未批准、账本零写入；请修正 delivery-proposal.json 的 architectureAssessment 后重新确认。')
        return { blocked: true, decisionKind: 'approve', reason: 'proposal_invalid', question: pq }
      }
    }
    // D-015@v1 旧批准恢复必须先于新修订确认：旧 handoff（更早 revision）仍在 pending_c_apply 时，
    // 先用账本内旧批准载荷/证据/版本恢复到 C（旧批准不得授权新版）；旧版仍 pending 时保留新草案与问题，待 active 后再确认。
    const inFlight = ledger.handoff?.status === 'pending_c_apply' ? ledger.handoff : null
    if (inFlight && Number(inFlight.revision) < Number(pq.revision)) {
      let m
      try {
        m = await db.tryMigratePendingHandoff({ changeDir, cwd, specBase, changeId: changeName, parentId: pq.parentId ?? changeName, project, ...(masterSubmitter !== undefined ? { masterSubmitter } : {}), ...(moduleUrl !== undefined ? { moduleUrl } : {}) })
      } catch (e) {
        console.error(`❌ 旧批准 r${inFlight.revision} 恢复异常（${e.code || e.message}）——fail-closed 不批准新修订；r${pq.revision} 草案与待确认问题保留。`)
        return { blocked: true, decisionKind: 'approve', reason: e.code || 'recovery_failed', question: pq }
      }
      if (m.ok && m.reason === 'master_absent') {
        console.error(`❌ 旧批准 r${inFlight.revision} 仍待 C 应用（pending_c_apply）且子包 C 缺席——先接入 C 完成旧批准恢复，再确认 r${pq.revision}；草案与待确认问题保留。`)
        return { blocked: true, decisionKind: 'approve', reason: 'pending_handoff_in_flight', question: pq }
      }
      if (!m.ok) {
        console.error(`❌ 旧批准 r${inFlight.revision} 恢复失败（${(m.errors || []).join('、')}${m.detail ? `——${m.detail}` : ''}）——不得以旧批准授权新版，r${pq.revision} 不批准、问题保留。`)
        return { blocked: true, decisionKind: 'approve', reason: (m.errors || [])[0] || 'old_revision_recovery_failed', recovery: m, question: pq }
      }
      if (m.migrated) {
        console.log(`🔄 旧批准恢复：pending_c_apply r${inFlight.revision} → submitted_to_master（C 侧 ${m.state}/${m.status}，approvalRef=${m.approvalRef}）${m.oldRevisionActive ? '；旧版已在 C active' : '；旧版仍在 C pending（尚未 active）'}`)
        if (!m.oldRevisionActive) {
          console.error(`❌ 旧批准 r${inFlight.revision} 已恢复到子包 C（pending，尚未 active）——新修订 r${pq.revision} 须待旧版 active 后再确认（C 契约同一时刻仅允许一个 pending）；r${pq.revision} 草案与待确认问题保留，不吞需求、不自动批准，也可回答「拒绝修订」放弃本轮草案。`)
          return { blocked: true, decisionKind: 'approve', reason: 'old_revision_pending_activation', recovery: m, question: pq }
        }
      }
    }
    // D-015@v1：旧修订已交接（submitted_to_master）但仍小于当前修订时，同样先核对 C 侧旧版形态——
    // 旧版仍 pending 时不得尝试提交新修订（C 契约 pending_already_exists），保留问题与草案待旧版 active；
    // 旧版已 active 且回执在场才继续确认新修订（不产生新批准证据前先在本地短路）。
    const handedOld = ledger.handoff?.status === 'submitted_to_master' && Number(ledger.handoff.revision) < Number(pq.revision) ? ledger.handoff : null
    if (handedOld) {
      let st
      try {
        st = await db.inspectHandoffRevision({ project, parentId: pq.parentId ?? changeName, revision: handedOld.revision, digest: handedOld.digest, specBase, ...(masterSubmitter !== undefined ? { masterSubmitter } : {}), ...(moduleUrl !== undefined ? { moduleUrl } : {}) })
      } catch (e) {
        console.error(`❌ 旧修订 r${handedOld.revision} 状态查询异常（${e.code || e.message}）——fail-closed 不批准新修订；r${pq.revision} 草案与待确认问题保留。`)
        return { blocked: true, decisionKind: 'approve', reason: e.code || 'old_revision_inspect_failed', question: pq }
      }
      if (st.present && st.ok === false) {
        console.error(`❌ 旧修订 r${handedOld.revision} 状态查询失败（${(st.errors || []).join('、')}）——fail-closed 不批准新修订；r${pq.revision} 草案与待确认问题保留。`)
        return { blocked: true, decisionKind: 'approve', reason: (st.errors || [])[0] || 'old_revision_inspect_failed', question: pq }
      }
      if (!st.present) {
        console.error(`❌ 旧修订 r${handedOld.revision} 已交接但子包 C 物理缺席，无法核验旧版是否生效——fail-closed 不批准新修订；r${pq.revision} 草案与待确认问题保留。`)
        return { blocked: true, decisionKind: 'approve', reason: 'master_absent_old_revision_unverified', question: pq }
      }
      if (st.state === 'pending_match') {
        console.error(`❌ 旧修订 r${handedOld.revision} 仍在子包 C pending（尚未 active）——新修订 r${pq.revision} 须待旧版 active 后再确认；r${pq.revision} 草案与待确认问题保留，不吞需求、不自动批准，也可回答「拒绝修订」放弃本轮草案。`)
        return { blocked: true, decisionKind: 'approve', reason: 'old_revision_pending_activation', question: pq }
      }
      if (st.state === 'active_match' && !st.approvalRef) {
        console.error(`❌ 旧修订 r${handedOld.revision} 已在 C active 但缺批准回执（approval_receipt_missing）——按损坏停止，不批准新修订。`)
        return { blocked: true, decisionKind: 'approve', reason: 'approval_receipt_missing', question: pq }
      }
      if (st.state !== 'active_match') {
        console.error(`❌ 旧修订 r${handedOld.revision} 在 C 侧状态异常（${st.state}）——fail-closed 不批准新修订；r${pq.revision} 问题保留。`)
        return { blocked: true, decisionKind: 'approve', reason: st.state || 'old_revision_state_conflict', question: pq }
      }
    }
    let r
    try { r = await db.approveDelivery(pq.parentId, pq.questionId, pq.revision, pq.digest, answer, ctx) } catch (e) {
      console.error(`❌ 交付边界批准交接异常（${e.code || e.message}）——fail-closed 未授权推进；锁层保守停止类请按提示人工核实后重试。`)
      return { blocked: true, decisionKind: 'approve', reason: e.code || 'approve_failed', question: pq }
    }
    if (!r.ok) {
      console.error(`❌ 交付边界批准未通过（${(r.errors || []).join('、')}）——未授权推进。`)
      if ((r.errors || []).includes('digest_mismatch')) console.error('   提案与待确认问题摘要失配：pendingQuestion 已刷新，请对照最新提案重新确认。')
      if ((r.errors || []).includes('pending_handoff_in_flight')) console.error(`   另一修订仍待 C 应用（pending_c_apply r${r.inFlight?.revision}）：先迁移（gates 自动/重跑）或撤销后再批准新修订。`)
      if (r.handoffStatus === 'pending_c_apply') console.error('   账本保持 pending_c_apply（锁层/缺件类保守停止）：保留现场，按上方错误码处置后重跑迁移。')
      return { blocked: true, decisionKind: 'approve', reason: (r.errors || [])[0], result: r, question: pq }
    }
    console.log(`✅ 交付边界已批准：r${pq.revision} → handoff=${r.handoffStatus}${r.approvalRef ? `（approvalRef=${r.approvalRef}，C 真实回执）` : '（待 C 应用——未建包、未谎报生效）'}；maxSeenRevision=${r.maxSeenRevision}；确认证据=${evidence.via}`)
    {
      const { consumeGrant, clearConfirmEvidence } = await import('../confirm-evidence.js')
      consumeGrant({ cwd, questionId: pq.questionId, revision: pq.revision })
      clearConfirmEvidence({ cwd, questionId: pq.questionId, revision: pq.revision })
    }
    return { blocked: false, decisionKind: 'approve', result: r, question: pq }
  }
  const manifest = deliveryManifestOf(proposal ?? { items: pq.manifest?.items ?? [], children: pq.manifest?.children ?? [], dependencies: pq.manifest?.dependencies ?? [], contracts: pq.manifest?.contracts ?? [] }, project, pq.parentId, pq.revision)
  if (decision.decisionKind === 'reject_split') {
    try {
      const next = await db.recordRejectedSplit({ changeDir, specBase, project, changeId: changeName, sourceRefs: ledger.sourceRefs?.length ? ledger.sourceRefs : (proposal?.sourceRefs ?? []), manifest, answerRef: answer, confirmedVia: evidence.via })
      console.log(`✅ 已记录拒拆（确认证据=${evidence.via}）：保留单变更（mode=single-change-rejected-split，r${next.currentRevision}）——零触碰 master.json 与 approvals/。`)
      {
        const { consumeGrant, clearConfirmEvidence } = await import('../confirm-evidence.js')
        consumeGrant({ cwd, questionId: pq.questionId, revision: pq.revision })
        clearConfirmEvidence({ cwd, questionId: pq.questionId, revision: pq.revision })
      }
      return { blocked: false, decisionKind: 'reject_split', question: pq }
    } catch (e) {
      console.error(`❌ 拒拆未记录（${e.code || e.message}）——账本未改写、待确认问题与既有批准保持原样。`)
      return { blocked: true, decisionKind: 'reject_split', reason: e.code || 'reject_split_failed', question: pq }
    }
  }
  try {
    await db.recordRejectedRevision({ changeDir, specBase, project, changeId: changeName, reason: answer, answerRef: answer, confirmedVia: evidence.via })
    console.log(`✅ 已记录拒绝修订（确认证据=${evidence.via}）：保留旧版基线、旧交付状态与已完成证据（reassessment=rejected，旧批准不用于新版）。`)
    {
      const { consumeGrant, clearConfirmEvidence } = await import('../confirm-evidence.js')
      consumeGrant({ cwd, questionId: pq.questionId, revision: pq.revision })
      clearConfirmEvidence({ cwd, questionId: pq.questionId, revision: pq.revision })
    }
    return { blocked: false, decisionKind: 'reject_revision', question: pq }
  } catch (e) {
    console.error(`❌ 拒绝修订未记录（${e.code || e.message}）——账本未改写、待确认问题与既有批准保持原样。`)
    return { blocked: true, decisionKind: 'reject_revision', reason: e.code || 'reject_revision_failed', question: pq }
  }
}

/** 4 条路径共用：首次检测（ensure）→ 裁决消费（intercept）。抛错（legacy_master_conflict/proposal_invalid/账本损坏）由调用方 fail-closed。 */
export async function consumeDeliveryAnswer({ stageName, stepName, changeName, specBase, cwd, answer, factsContext = null, masterSubmitter = undefined, moduleUrl = undefined, project = null, isTTY = undefined }) {
  await ensureDeliveryPendingQuestion({ stageName, stepName, changeName, specBase, cwd, factsContext, project })
  return interceptDeliveryConfirmation({ stageName, stepName, changeName, specBase, cwd, answer, masterSubmitter, moduleUrl, project, isTTY })
}

/**
 * C 侧即时应用接线（task-04 / D-007@v2 / D-015@v1）：
 *   - B approveDelivery 返回 submitted_to_master 后，plan/execute 审批当步立即 applyApproved 增量应用；
 *   - B 返回 old_revision_pending_activation（旧批准已恢复到 C pending）时，立即把旧 pending 发布 active，
 *     保留 r2 草案与待确认问题，不自动批准新版（回答仍按 blocked 退出，用户随后重新回答新版）。
 * 失败不吞：返回 blocked 交调用方 fail-closed（保留现场，gates 兜底可再试）。
 */
async function activatePendingMasterRevision({ changeName, specBase, cwd, project = null }) {
  try {
    const { readMaster, readApprovalRecord } = await import('../master-manifest.js')
    const { applyApproved } = await import('../master-apply.js')
    let master
    try { master = readMaster({ specBase, parentId: changeName }) } catch (e) {
      return { ok: false, errorCode: e.code || 'master_corrupted', message: e.message }
    }
    if (!master) return { ok: true, applied: false, reason: 'master_missing' }
    if (!master.pending) return { ok: true, applied: false, reason: 'no_pending' }
    if (project && master.project !== project) return { ok: false, errorCode: 'root_mismatch', message: `master.project=${master.project} ≠ 当前项目 ${project}` }
    const p = master.pending
    let receipt
    try { receipt = readApprovalRecord({ specBase, parentId: changeName, revision: p.revision }) } catch (e) {
      return { ok: false, errorCode: e.code || 'master_corrupted', message: e.message }
    }
    if (!receipt) return { ok: false, errorCode: 'approval_receipt_missing', message: `缺批准回执 approvals/r${p.revision}.json` }
    const manifest = { project: p.project, parentId: p.parentId, revision: p.revision, items: p.items, children: p.children, dependencies: p.dependencies, contracts: p.contracts }
    const expectedRevision = master.active?.revision ?? 0
    const res = await applyApproved(manifest, receipt, expectedRevision, { specBase, cwd, project: p.project })
    if (!res.ok) {
      return { ok: false, errorCode: res.errorCode || 'apply_failed', message: (res.conflicts || []).map((c) => c.message).join('；') || res.errorCode }
    }
    return { ok: true, applied: res.status !== 'already_applied', revision: p.revision, status: res.status, created: res.created, reused: res.reused }
  } catch (e) {
    return { ok: false, errorCode: e && e.code ? e.code : 'apply_failed', message: e && e.message ? e.message : String(e) }
  }
}

/** 回答消费后 C 侧动作统一封装（4 条生产路径共用；不改变 B 裁决语义）。 */
async function handleMasterAfterAnswer({ stageName, hit, changeName, specBase, cwd }) {
  if (!hit || !changeName || !specBase) return { hit, masterAppliedNewRevision: false }
  if (hit.blocked && hit.reason === 'old_revision_pending_activation') {
    const act = await activatePendingMasterRevision({ changeName, specBase, cwd })
    if (act.ok && act.applied) {
      console.log(`✅ 旧批准恢复生效：C master pending r${act.revision} 已自动发布 active（新修订草案与待确认问题保留，不自动批准新版；请重新回答新修订）。`)
    } else if (!act.ok) {
      console.error(`❌ 旧批准在 C 侧发布 active 失败（${act.errorCode}）：${act.message || ''}——新修订草案与待确认问题保留，旧版仍待恢复。`)
    } else if (act.reason === 'no_pending' || act.reason === 'master_missing') {
      console.error('❌ 旧批准待恢复但 C 侧未找到 pending（或 master 未登记）——保留现场，请按迁移门/人工核实处理。')
    }
    return { hit, masterAppliedNewRevision: false }
  }
  if (!hit.blocked && hit.decisionKind === 'approve' && hit.result?.handoffStatus === 'submitted_to_master' && (stageName === 'plan' || stageName === 'execute')) {
    const act = await activatePendingMasterRevision({ changeName, specBase, cwd })
    if (!act.ok) {
      console.error(`❌ 修订批准已交接但 C 即时增量应用失败（${act.errorCode}）：${act.message || ''}——保留现场，修复后重跑 --done 由完成门兜底应用。`)
      return { hit: { ...hit, blocked: true, reason: act.errorCode || 'master_apply_failed' }, masterAppliedNewRevision: false }
    }
    if (act.applied) console.log(`✅ 修订 r${act.revision} 已即时增量应用（active 已更新；旧子包与证据保留，联验需基于新版重验）`)
    else if (act.reason === 'no_pending') console.error('❌ 修订已交接但 C master 无 pending——保留现场，请人工核实 master.json。')
    return { hit, masterAppliedNewRevision: Boolean(act.applied) }
  }
  return { hit, masterAppliedNewRevision: false }
}

/**
 * brainstorm 收口/早退守卫（FR-01 / D-003@v1）：存在需确认的拆分/取舍提案且账本既无已批基线也非拒拆态 → 禁止 --done 推进
 * （含 Step 2 早退转单包 flow 与 Step 8 收编轻量道）。无提案 → null 零干预；legacy_master_conflict/结构非法 → 抛错。
 */
export async function checkBrainstormDeliveryUnresolved({ changeName, specBase, cwd, factsContext = null }) {
  if (!changeName || !specBase) return null
  const changeDir = join(specBase, 'changes', changeName)
  const db = await import('../delivery-boundary.js')
  const proposal = db.readProposal(changeDir)
  if (!proposal) return null
  if (db.detectLegacyMasterConflict(changeDir, proposal)) {
    throw new db.BoundaryError('legacy_master_conflict', `历史 MASTER.md（无 master_schema: v1 头）与新 delivery-proposal.json 并存于 ${changeDir}——历史 MASTER 只读不自动迁移；请移出提案或单立迁移方案交用户决定`)
  }
  const ledger = db.readBoundaryLedger(changeDir)
  // D-014@v1：brainstorm 收口/早退守卫同样独立解析项目身份（拒拆态也不得以账本自述放行）
  const project = (await import('../delivery-canonical.js')).resolveCanonicalProjectIdentity({ cwd, specBase })
  if (ledger && ledger.project !== project) {
    throw new db.BoundaryError('project_identity_mismatch', `账本 project=${ledger.project} ≠ 当前项目 ${project}（${changeDir}）——历史账本不得充当当前运行环境身份证明；请在原项目目录操作或人工核实账本归属`)
  }
  if (ledger?.mode === 'single-change-rejected-split' && !ledger?.pendingQuestion) return null
  const facts = (await import('../runtime-capability-facts.js')).readFacts(cwd, { cwd, specBase, factsContext })
  const assessment = db.assessDelivery(proposal.sourceRefs, ledger?.baseline ?? null, facts, proposal, { project, parentId: changeName })
  if (!assessment.valid) {
    throw new db.BoundaryError('proposal_invalid', `delivery-proposal.json 结构校验失败：${(assessment.issues || []).join('；')}`, { issues: assessment.issues })
  }
  const pq = ledger?.pendingQuestion
  // 已有批准基线：盘上提案等于已拒草案或未发生承诺级变动 → 放行（旧批准有效、不重复挂起）；
  // 发生承诺级变动 → 旧批准不得复用于新版，须复评确认。
  if (ledger?.baseline) {
    if (!pq) {
      if (db.isRejectedDraft(ledger, proposal, { project, parentId: changeName })) return null
      if (!assessment.diff.hasCommitmentChange) return null
      return { kind: 'commitment_changed', message: `❌ 已批准基线 r${ledger.baseline.revision} 后 delivery-proposal.json 发生承诺级变动（${[...assessment.diff.addedItems, ...assessment.diff.removedItems, ...assessment.diff.movedItems, ...assessment.diff.changedAcceptance, ...assessment.diff.changedItemFields, ...assessment.diff.changedDependencies, ...assessment.diff.changedContracts, ...assessment.diff.changedChildren].join('、') || '清单变化'}）——旧批准不得用于新版，brainstorm 不得推进。\n   出路：sillyspec run brainstorm --wait --reason "确认交付修订" --change ${changeName}（CLI 挂起复评确认 pendingQuestion 并打印受控选项）→ 用户回答经 --continue/--answer 裁决；或「拒绝修订」保留旧版基线。` }
    }
  } else if (!pq && !assessment.requiresUserConfirmation) {
    return null
  }
  const altGate = pq && pq.masterAlternativeShown === true ? renderMasterAlternative({ masterAlternative: { viable: true, summary: pq.masterAlternativeSummary } }) : null
  return {
    kind: pq ? 'pending_question' : 'unresolved_proposal',
    message: pq
      ? `❌ 存在待确认的交付边界问题 ${pq.questionId}（${pq.kind} r${pq.revision}，绑定 ${pq.stageName}: ${pq.stepName}）且尚未裁决——brainstorm 不得推进/早退。\n   出路：sillyspec run brainstorm --done --answer "<裁决>" --change ${changeName}（受控选项：${deliveryControlledOptions(pq).join(' ｜ ')}；问题类型对应合法裁决见受控选项）${altGate ? `\n   ${altGate}` : ''}`
      : `❌ 存在未确认的交付拆分/取舍提案（${proposal.mode ?? assessment.mode}：${proposal.items.length} 项 → ${proposal.children.length} 个子包）——禁止早退转单包 flow 或收编轻量道（口头建议拆分未形成专属批准即沉默缩减的漏触发防线）。\n   出路：① 向用户提出专属确认：sillyspec run brainstorm --wait --reason "确认交付拆分" --change ${changeName}（CLI 挂起 pendingQuestion 并打印受控选项）→ 用户回答经 --continue/--answer 消费；② 用户明确不拆 → 记录拒拆后继续；③ 提案确属误写 → 在对话中向用户说明后移除 delivery-proposal.json。`,
  }
}

/** fail-closed 统一出口：交付边界核对异常（损坏/结构非法/历史 MASTER 冲突）→ 打印并 exit 1，不推进。 */
function failClosedDelivery(e, what) {
  const code = e?.code || 'boundary_check_failed'
  console.error(`❌ ${what}失败（${code}）：${e?.message || e}`)
  console.error('   fail-closed 不推进——账本/提案为 CLI 独占维护的结构载体，损坏即阻断；请人工核实后重试。')
  process.exit(1)
}

/**
 * 事实性步骤摘要合成（P0-2，noai-ir-roadmap §3）：--output 省略时由 CLI 按既有事实合成
 * ——步骤名 + 变更窗口（git porcelain 计数与前几个路径）+ 门禁以 CLI 校验输出为准。
 * 纯事实零编造（无「通过/成功」等判断词——判断在 gate，不在摘要）；语义性说明（方案
 * 取舍/用户反馈）不合成，摘要自带手写指引。长度控制在 MAX_OUTPUT(200) 截断线内。
 */
export function synthesizeStepOutput({ stageName, stepName, cwd, platformOpts = {} }) {
  // 窗口归属性判定（坑 stage-burst-timeline-quality-collapse ②，2026-09-24 实证）：
  // git 窗口只在能归属到本变更文件根时给出——worktree 内执行（specDriftAnchor 锚定）
  // 时 git 向上发现 worktree 根，窗口本就归属正确；平台模式（specRoot 锚定 daemon spec
  // 根，变更文件不在 cwd 仓——常为主仓根）取不到可归属根，窗口段整体缺省：错误窗口
  // （列出主仓无关文件）比没有更误导。纯本地模式 cwd 即变更仓，维持原行为。
  const windowAttributable = platformOpts.specDriftAnchor ? true : !platformOpts.specRoot
  let windowNote = ''
  if (windowAttributable) {
    try {
      const porcelain = gitQuiet(cwd, ['status', '--porcelain'])
      if (porcelain !== null) {
        const paths = porcelain.split('\n').filter(Boolean).map((l) => (l.slice(3) || '').trim()).filter(Boolean)
        if (paths.length === 0) {
          windowNote = '；工作区无未提交变更'
        } else {
          // basename 在 pop 之后再过滤（坑 stage-burst ②）：未跟踪目录条目 `?? dir/` 尾段
          // 为空串，pop 得 ''，join 出「（、）」空名——先取后滤，全空时只报计数不报名单。
          const names = paths.slice(0, 3).map((p) => p.split(/[\\/]/).pop()).filter(Boolean)
          windowNote = names.length === 0
            ? `；变更窗口 ${paths.length} 文件`
            : `；变更窗口 ${paths.length} 文件（${names.join('、')}${paths.length > 3 ? ' 等' : ''}）`
        }
      }
    } catch { /* git 不可读 → 窗口段缺省（摘要仍成立） */ }
  }
  return `【CLI 合成】步骤「${stepName}」完成${windowNote}；门禁以本次 CLI 校验输出为准（方案取舍等语义说明需 --output 手写）`
}

/**
 * --done 心跳可观测 wrapper（FR-03 / dsh z2 实证：verify 纯文档步骤 --done 静默挂起 >5 分钟，
 * agent 无从分辨在跑还是死锁）：收口链（单步 --done 与阶段完成门全链）超过 60s 时每 60s 打一行
 * stderr 进度行——stdout 保持纯净（--json envelope 消费方 JSON.parse(stdout) 不被污染）；结束
 * （任意 return/throw）finally 清理，interval unref（命令中断不残留定时器）。常规 <60s 路径
 * 零输出零行为变化；intervalMs 可注入供测试。
 */
export async function withDoneHeartbeat(label, fn, { intervalMs = 60_000 } = {}) {
  let beats = 0
  const hb = setInterval(() => {
    beats += 1
    console.error(`⏳ ${label} 收口链仍在执行（已约 ${Math.round((beats * intervalMs) / 1000)}s）——实测门/探针/同步可能较慢；持续超 5 分钟可用 sillyspec flow status / progress show 旁路核对状态（非死锁判定）`)
  }, intervalMs)
  hb.unref?.()
  try {
    return await fn()
  } finally {
    clearInterval(hb)
  }
}

export async function completeStep(pm, progress, stageName, cwd, outputText, inputText = null, options = {}) {
  return withDoneHeartbeat(`${stageName} --done`,
    () => _completeStepInner(pm, progress, stageName, cwd, outputText, inputText, options),
    { intervalMs: options.heartbeat?.intervalMs })
}

async function _completeStepInner(pm, progress, stageName, cwd, outputText, inputText = null, options = {}) {
  const { printNext = true, confirm = false, changeName, platformOpts = {}, nonInteractive = false, isForceBaseline = false, isAllowNew = false, isAllowDelete = false, isNoDocs = false, isSkipApply = false, sessionFlag = null, quickFiles = [], linkedChanges = [], linkedChangesAuto = [] } = options
  // specRoot(平台) > specDriftAnchor(worktree 漂移锚定主仓) > cwd/.sillyspec(本地)——
  // 与 prompt.js resolvePromptSpecBase 同序：--done 收尾的 user-inputs.md/超长 artifact 落盘
  // 必须与 prompt 渲染同一根，否则写进 worktree 副本目录、随 cleanup 整目录删除。
  const specBase = platformOpts.specRoot || platformOpts.specDriftAnchor || join(cwd, '.sillyspec')
  // 2026-11-30-runtime-root-passthrough：运行期产物（user-inputs/会话账本）落 resolveRuntimeRoot
  // 口径——平台模式 --runtime-root 异位时不再误写 specBase/.runtime。
  const runtimeRoot = resolveRuntimeRoot(platformOpts || {}, specBase)
  const stageData = progress.stages[stageName]

  // ── 写回版本 CAS（2026-11-30-complete-write-cas）──
  // 进入命令时锚定 changes.last_local_modified_ts；每次落盘前重读，锚变化 =（分钟级实测/评审
  // 窗口内）并行会话已推进本变更 → 拒绝旧快照全量覆盖并 exit 1（现有防护只覆盖「同一步重复完成」）。
  // 同命令内多次写以每次写后新锚续用；无锚（读库失败/缺行）退化为普通 _write。
  const _casChange = changeName || progress.currentChange
  let _writeTsAnchor = typeof pm.readChangeModifiedTs === 'function' ? pm.readChangeModifiedTs(cwd, _casChange) : null
  const _persist = () => {
    if (typeof pm._writeOptimistic === 'function') {
      const r = pm._writeOptimistic(cwd, progress, changeName, _writeTsAnchor)
      if (!r.ok) {
        console.error('❌ 写回冲突：本命令执行期间该变更已被并行会话推进（版本锚变化）——拒绝覆盖，未写入任何状态。')
        console.error(`   当前锚 ${r.currentTs} ≠ 进入锚 ${_writeTsAnchor}。排查：sillyspec progress show${changeName ? ` --change ${changeName}` : ''}`)
        console.error('   若并行会话的推进正确，无需重跑；否则确认后 --reopen 退回对应步骤再重试。')
        process.exit(1)
      }
      _writeTsAnchor = r.ts
      return
    }
    pm._write(cwd, progress, changeName)
  }

  // ── WAIT MARKER 硬校验 ──
  // 如果 output 包含等待标记，拒绝 --done 推进
  if (outputText) {
    const match = WAIT_MARKER_RE.exec(outputText)
    if (match) {
      console.error(`❌ Refused: step output contains ${match[1]} — human input required.`)
      console.error(`   使用 --wait 替代 --done，例如：`)
      console.error(`   sillyspec run ${stageName} --wait --reason "等待用户决策" --output "你的摘要"${changeName ? ` --change ${changeName}` : ''}`)
      process.exit(1)
    }
  }
  if (!stageData || !stageData.steps) {
    console.error(`❌ 阶段 ${stageName} 未初始化`)
    process.exit(1)
  }

  const steps = stageData.steps
  // blocked（deps 门控阻断标记）也视为当前步骤（坑 deps-gate-blocked-invisible，
  // 2026-08-27 实证）：门控阻断时 enforceDepsGate 把当前步置 blocked 后
  // exit(1)，若谓词漏 blocked，被阻断步骤对 findIndex 永久隐身——重试 --done 落到其后第一个
  // pending 步骤上（错步记账，DB 显示与事实脱节），且 blocked 步骤无任何恢复路径（状态机卡死，
  // 只能 --reset 丢进度）。门控本身在下方会重新校验：deps 已修复 → 正常完成；未修复 → 再次
  // 阻断同一步（幂等，不污染后续步骤）。
  let currentIdx = steps.findIndex(s => s.status === 'pending' || s.status === 'in-progress' || s.status === 'blocked')
  if (currentIdx !== -1 && steps[currentIdx].status === 'blocked') {
    console.log(`⚠️  Step "${steps[currentIdx].name}" 此前被门控阻断（blocked），本次 --done 重新校验门控后继续推进。`)
  }
  // ── 坑1：--done --answer 解「已 waiting 的步骤」──
  // findIndex 仅查 pending/in-progress，排除 waiting；故 --done --answer 落到已 --wait 暂停的
  // requiresWait 步骤时会跳过它、把 --answer 静默丢弃，步骤永久卡 WAITING、末步报「等待用户输入」。
  // 修复：带 doneAnswer 且存在 waiting 步骤时，把首个 waiting 拉回 pending + 补 waitAnswer，主流程
  // requiresWait 门控见 waitAnswer 已置→不阻断→正常 completed。仅 --answer 触发，普通 --done 零变化。
  const _doneAnswer = options && options.doneAnswer
  // C 即时增量应用标记（仅标志本次调用刚升版 active；传给 completeStageGates 的 per-call 包装 ctx）
  let _masterAppliedNewRevision = false
  // ── 多 waiting 歧义守卫（对齐 continueStep 742-751 的同名保护）──
  // resolveWaitingStepWithAnswer 只 findIndex 解「第一个」waiting；阶段内 ≥2 个 waiting 时
  // --done --answer 会静默把 answer 填给第一个，可能答错对象。与 --continue 对齐：多 waiting 时报错列出。
  if (_doneAnswer) {
    const waitingIdxs = steps.map((s, i) => (s && s.status === 'waiting') ? i : -1).filter(i => i !== -1)
    if (waitingIdxs.length > 1) {
      console.error(`❌ 检测到 ${waitingIdxs.length} 个等待中的步骤，--done --answer 无法确定解哪一个：`)
      for (const i of waitingIdxs) {
        console.error(`   Step ${i + 1}: ${steps[i].name}${steps[i].waitReason ? `（${steps[i].waitReason}）` : ''}`)
      }
      console.error(`   出路：用 --continue 逐个指定恢复（每次解一个 waiting，降到 1 个后即可 --done --answer）：`)
      console.error(`   sillyspec run ${stageName} --continue --from-step <序号|名称> --answer "..."${changeName ? ` --change ${changeName}` : ''}`)
      process.exit(1)
    }
  }
  // ── 交付边界专属确认拦截（路径①：--done --answer 解 waiting 步；task-03 / D-002@v2）──
  // 命中 pendingQuestion(stageName, stepName) 的 waiting 步不得直接填 doneAnswer 放行——先经确定性裁决
  //（approve/reject_* 落账本后才继续；普通「继续」/含条件修改归 revise 阻断）。无账本/未绑定 → 不干预。
  if (_doneAnswer && DELIVERY_STAGES.has(stageName)) {
    const _wIdx = steps.findIndex(s => s && s.status === 'waiting')
    if (_wIdx !== -1) {
      try {
        const _hitRaw = await consumeDeliveryAnswer({ stageName, stepName: steps[_wIdx].name, changeName: _casChange, specBase, cwd, answer: _doneAnswer, factsContext: platformOpts?._factsContext || null })
        const _hRes = await handleMasterAfterAnswer({ stageName, hit: _hitRaw, changeName: _casChange, specBase, cwd })
        if (_hRes.masterAppliedNewRevision) _masterAppliedNewRevision = true
        if (_hRes.hit && _hRes.hit.blocked) process.exit(1)
      } catch (e) { failClosedDelivery(e, '交付边界专属确认') }
    }
  }
  const _resolvedWaitIdx = resolveWaitingStepWithAnswer(steps, _doneAnswer, new Date().toLocaleString('zh-CN', { hour12: false }))
  if (_resolvedWaitIdx !== -1) {
    currentIdx = _resolvedWaitIdx
    console.log(`⚠️  Step "${steps[_resolvedWaitIdx].name}" 此前处于 waiting，--done --answer 已补回答并拉回待完成。`)
  }

  // ── 意图断言（坑 execute-concurrent-done-skips-next-wave 终解，2026-09-08 实证）──
  // --step <名|序号> 显式声明本次要完成的步骤；与当前待完成步不一致 → fail-closed 拒绝。
  // 防并发 --done 主形态：会话 B 先推进 Wave N，会话 A 随后的 --done 落到 Wave N+1 且用
  // Wave N 的旧摘要静默完成未实现步骤——CLI 短进程无法读心，只有显式声明能硬拦。
  // 序号 1-based；名称精确或前缀匹配（Wave 名常带「Wave 3 — xxx」长尾，前缀够用且防呆）。
  if (options.stepAssert) {
    const declared = String(options.stepAssert).trim()
    const currentName = steps[currentIdx]?.name || ''
    let match = false
    if (/^\d+$/.test(declared)) {
      match = currentIdx === parseInt(declared, 10) - 1
    } else {
      match = currentName === declared || currentName.startsWith(declared)
    }
    if (!match) {
      console.error(`❌ --step 意图断言不匹配：声明完成「${declared}」，当前待完成步骤是「${currentName}」（第 ${currentIdx + 1}/${steps.length} 步）。`)
      console.error(`   不一致的最常见原因：并行会话刚推进了本变更的步骤（你读的是旧进度）。`)
      console.error(`   核对：sillyspec progress show${changeName ? ` --change ${changeName}` : ''}；确认要做的是当前步则去掉 --step 重跑，确属误判自己想做的步则修正 --step 值。`)
      process.exit(1)
    }
    console.log(`🛡️ 意图断言通过：--step「${declared}」= 当前步骤「${currentName}」`)
  }

  // ── P0-2（noai-ir-roadmap §3）：--output 省略 → CLI 按事实合成步骤摘要 ──
  // agent 手打摘要是每步命中的幻觉源；事实面（步骤名 + 变更窗口 + 门禁以 CLI 校验为准）
  // CLI 本就持有，纯事实合成零编造（判断词留给 gate）。语义性说明（方案取舍/用户反馈）仍应
  // --output 手写——合成摘要自带该指引。quick 阶段除外（末步四字段硬契约
  // validateQuickResult，合成文本过不了四字段校验；quick 的省略提示由其阶段文案承担）。
  if (!outputText && stageName !== 'quick' && currentIdx !== -1 && steps[currentIdx]) {
    outputText = synthesizeStepOutput({ stageName, stepName: steps[currentIdx].name, cwd, platformOpts })
    console.log(`🤖 --output 未提供——CLI 已按事实合成步骤摘要（gate 校验照常；方案取舍等语义说明下次带 --output 手写）。`)
  }
  // ── waiting 前置守卫（坑 archive-step3-wait-answer-hint-late）──
  // 普通 --done（无 --answer）时若存在 waiting 步骤：currentIdx 会跳过它推进后续步骤
  //（findIndex 只查 pending/in-progress），步骤被静默越过 + --answer 要求要到别处报错才暴露。
  // fail-closed 拒绝并把「需要 --answer」的提示前置到第一次尝试 --done 的时刻。
  if (!_doneAnswer) {
    const _waitIdx = steps.findIndex(s => s.status === 'waiting')
    if (_waitIdx !== -1) {
      const _ws = steps[_waitIdx]
      console.error(`❌ Step ${_waitIdx + 1} "${_ws.name}" 处于等待用户输入状态（waiting），先恢复它再推进后续步骤。`)
      if (_ws.waitReason) console.error(`   原因：${_ws.waitReason}`)
      if (_ws.waitOptions) {
        try {
          const _opts = JSON.parse(_ws.waitOptions)
          if (Array.isArray(_opts) && _opts.length > 0) console.error(`   选项：${_opts.join(', ')}`)
        } catch { /* 兼容旧格式（逗号串）非 JSON，不额外展示 */ }
      }
      console.error(`   恢复：sillyspec run ${stageName} --continue --answer "用户回答"${changeName ? ` --change ${changeName}` : ''}`)
      console.error(`   或一步完成：sillyspec run ${stageName} --done --answer "用户回答"${changeName ? ` --change ${changeName}` : ''} --output "你的摘要"`)
      process.exit(1)
    }
  }
  if (currentIdx === -1) {
    // ── reopen stale 收尾路径（坑 reopen-done-escape-hatch-unreachable）──
    // 全 completed+stale（无 pending/in-progress）时若只有 exit(1)，--done --confirm 逃生门
    // 永远到不了下方回填门控。修复：有 stale 时——无 confirm 报拦截指引（与门控同文案）；
    // 带 confirm 把首个 stale 拉回 pending 走完整完成管线，末步后的回填门控 confirm 分支
    // 收尾其余 stale（--confirm 语义 = 全部 stale 一并确认）。
    const _staleIdx = steps.findIndex(s => s.status === 'stale')
    if (_staleIdx !== -1) {
      const _staleNames = steps.filter(s => s.status === 'stale').map(s => s.name)
      if (!confirm) {
        console.error(`\n⏸️  检测到 ${_staleNames.length} 个 stale 步骤（reopen 后未执行）：${_staleNames.join('、')}`)
        console.error(`   两条出路：`)
        console.error(`   ① sillyspec run ${stageName}${changeName ? ` --change ${changeName}` : ''} 逐个真实执行（stale 会被转为 pending）`)
        console.error(`   ② 确认方案未变，一次性回填收尾：sillyspec run ${stageName} --done --confirm${changeName ? ` --change ${changeName}` : ''} --output "..."`)
        process.exit(1)
      }
      steps[_staleIdx].status = 'pending'
      currentIdx = _staleIdx
      console.log(`⚠️  --confirm 收尾：把 stale 步骤 "${steps[_staleIdx].name}" 拉回当前步骤走完成管线，其余 stale 由回填门控一并确认。`)
    } else if (stageData?.status !== 'completed' && steps.length > 0) {
      // ── 矛盾态自愈（坑 execute-status-machine-contradiction，2026-08-23 实证：--done 报
      // 「没有待完成的步骤」而 status 显示 15 步未完成——并发进程写入竞争后 DB 步骤行停在
      // completed 但阶段 status 未推进的矛盾态，用户只能靠 verify 启动碰运气自愈）。
      // 自愈 = 重播种：ensureStageSteps 按 def 步骤名重建步骤行（保留同名完成态），矛盾行
      // （DB 有但 def 无的幽灵行/半写行）被清掉；重读后再走正常管线。自愈失败再报错给精确指引。
      console.warn(`⚠️ 检测到状态机矛盾：阶段 ${stageName} 无 pending/in-progress 步骤但 status=${stageData.status}（并发写入竞争的半写态）。自动重播种修复…`)
      try {
        const { ensureStageSteps } = await import('./command.js')
        const reseeded = await ensureStageSteps(progress, stageName, cwd, platformOpts?.specRoot || null)
        const reseedChange = changeName || progress.currentChange
        if (reseeded && reseedChange) {
          pm._write(cwd, progress, reseedChange)
          progress = pm.read(cwd, reseedChange) || progress
          // 2026-11-30-complete-write-cas：自愈写后锚续用（避免后续 _persist 误判自写为他人推进）
          _writeTsAnchor = typeof pm.readChangeModifiedTs === 'function' ? pm.readChangeModifiedTs(cwd, reseedChange) : null
        }
        const freshSteps = progress?.stages?.[stageName]?.steps || []
        const freshPending = freshSteps.findIndex(s => s.status === 'pending' || s.status === 'in-progress')
        if (freshPending !== -1) {
          console.log(`✅ 重播种成功：${freshSteps.filter(s => s.status === 'pending').length} 个待完成步骤恢复，继续完成管线`)
          currentIdx = freshPending
          steps.length = 0
          steps.push(...freshSteps)
          stageData.steps = freshSteps
        } else {
          console.error(`重播种后仍无待完成步骤（阶段 status=${progress?.stages?.[stageName]?.status ?? '未知'}）。`)
          console.error(`   手动修复：sillyspec run ${stageName} --reset${changeName ? ` --change ${changeName}` : ''} 从头重跑，或 sillyspec doctor 诊断。`)
          process.exit(1)
        }
      } catch (e) {
        console.error(`❌ 矛盾态自愈失败: ${e.message}`)
        console.error(`   手动修复：sillyspec run ${stageName} --reset${changeName ? ` --change ${changeName}` : ''}，或 sillyspec doctor`)
        process.exit(1)
      }
    } else {
      console.error(`没有待完成的步骤（阶段 ${stageName} 已无 pending/in-progress 步骤）。当前阶段状态：${stageData?.status ?? '未知'}。用 \`sillyspec run ${stageName} --status\` 查看进度，或 \`sillyspec progress show\` 看全局下一步。`)
      process.exit(1)
    }
  }

  // ── requiresWait 硬门控 ──
  const defStepsForCurrent = await getStageStepsAutoAware(stageName, cwd, progress, platformOpts?.specRoot || null, changeName)
  // def↔DB 一致性守卫（坑 execute-step-table-drift，2026-08-20 实证）：runCommand 入口已按名
  // 重播种（ensureStageSteps），但同一命令进程内 plan.md 若再次被改（或绕过 runCommand 直调
  // completeStep 的路径），def 与 DB 步数错位会让 currentIdx 的门控/prompt 施加到错误的步骤上
  // （17/12 交替报错但仍在推进）。fail-closed：中止本次 --done，重跑即自愈（入口重播种）。
  if (Array.isArray(defStepsForCurrent) && defStepsForCurrent.length > 0 && steps.length > 0
      && defStepsForCurrent.length !== steps.length) {
    console.error(`❌ 步骤表与当前阶段定义漂移（DB ${steps.length} 步 vs 定义 ${defStepsForCurrent.length} 步）——本次 --done 中止，防止错位门控/推进。`)
    console.error(`   常见原因：plan.md 的 Wave 结构在本命令执行期间又被修改（execute 步骤由 plan 动态构建）。`)
    console.error(`   解法：原样重跑本条 --done 命令——CLI 入口会先按步骤名保留完成态重播种（见 ⚠️ 漂移告警），然后正常推进。`)
    process.exit(1)
  }
  const currentStepDef = defStepsForCurrent?.[currentIdx] || {}
  const currentStep = steps[currentIdx]
  if (currentStepDef.requiresWait === true && !currentStep.waitAnswer) {
    // 检查 --done 是否带了 --answer：如果是，自动补全 waitAnswer 状态，一步完成
    const doneAnswer = typeof options !== 'undefined' && options.doneAnswer ? options.doneAnswer : null
    // ── 交付边界专属确认（路径②；task-03 / D-002@v2）：本步绑定 pendingQuestion → 强制 priorConfirmed=false ──
    // 堵死「前置步骤已对同一问题确认」的重复 wait 自动跳过把专属确认旁路掉；回答经确定性裁决后才补 waitAnswer。
    let _deliveryBound = false
    if (DELIVERY_STAGES.has(stageName) && _casChange) {
      try {
        const _dq = await ensureDeliveryPendingQuestion({ stageName, stepName: currentStep.name, changeName: _casChange, specBase, cwd, factsContext: platformOpts?._factsContext || null })
        _deliveryBound = !!(_dq && _dq.question && _dq.question.stageName === stageName && _dq.question.stepName === currentStep.name)
      } catch (e) { failClosedDelivery(e, '交付边界专属确认挂起') }
    }
    if (_deliveryBound && doneAnswer) {
      try {
        const _hitRaw = await interceptDeliveryConfirmation({ stageName, stepName: currentStep.name, changeName: _casChange, specBase, cwd, answer: doneAnswer })
        const _hRes = await handleMasterAfterAnswer({ stageName, hit: _hitRaw, changeName: _casChange, specBase, cwd })
        if (_hRes.masterAppliedNewRevision) _masterAppliedNewRevision = true
        if (_hRes.hit && _hRes.hit.blocked) process.exit(1)
      } catch (e) { failClosedDelivery(e, '交付边界专属确认') }
    }
    // B4: 前置 step 已对同一问题确认则自动跳过重复 wait。
    // 归一化去掉「最终/再次/重复」等修饰词，避免 step N「确认 X」与 step M「最终确认 X」重复打断。
    const normalizeReason = (r) => (r || '').replace(/(最终|再次|重复|最后|首|初次|首次)/g, '').trim()
    const currentReason = normalizeReason(currentStepDef.waitReason)
    const priorConfirmed = !_deliveryBound && currentReason && steps.slice(0, currentIdx).some(s =>
      s.waitAnswer && s.status === 'completed' && normalizeReason(s.waitReason) === currentReason
    )
    if (priorConfirmed) {
      currentStep.status = 'waiting'
      currentStep.waitAnswer = '前置步骤已对同一问题确认 — 自动跳过重复 wait'
      currentStep.waitReason = currentStepDef.waitReason || '等待用户输入'
      console.log(`⚠️  Step "${currentStep.name}" 的确认（${currentStepDef.waitReason}）已在前置步骤完成，自动跳过。`)
    } else if (doneAnswer) {
      currentStep.status = 'waiting'
      currentStep.waitAnswer = doneAnswer
      currentStep.waitReason = currentStepDef.waitReason || '等待用户输入'
      console.log(`⚠️  Step "${currentStep.name}" 需要 wait，但 --done 带了 --answer，自动补全 wait 状态。${_deliveryBound ? '（交付边界专属确认：回答已经 CLI 确定性裁决）' : ''}`)
    } else {
      console.error(`❌ Step "${currentStep.name}" 必须先等待用户输入，不能直接 --done。`)
      console.error(`   原因：${currentStepDef.waitReason || '该步骤需要人工确认/回答'}`)
      if (_deliveryBound) console.error(`   ⚠️ 本步绑定交付边界专属确认（普通「确认/继续」不授权）：须带 --answer "<受控裁决>"——不拆 / 拒绝修订 / approve token（见 --wait 输出或 run ${stageName} 渲染的「交付边界」块）`)
      if (currentStepDef.waitOptions) {
        console.error(`   选项：${currentStepDef.waitOptions.join(', ')}`)
      }
      console.error(`   请先执行：`)
      console.error(`   sillyspec run ${stageName} --wait --reason "${currentStepDef.waitReason || '等待用户输入'}" --options "${(currentStepDef.waitOptions || ['确认']).join(',')}"${changeName ? ` --change ${changeName}` : ''} --output "你的问题/方案摘要"`)
      console.error(`   或使用 --done --answer "用户回答" 一步完成 wait + done`)
      process.exit(1)
    }
  }

  // ── brainstorm 收口/早退守卫（task-03 / FR-01 / D-003@v1）：存在未裁决的拆分/取舍提案 → 禁止推进 ──
  // 覆盖 Step 2 早退转单包 flow 与 Step 8 收编轻量道：口头建议拆分却未形成专属批准/拒拆即沉默缩减的漏触发防线（结构硬校验层）。
  // 无提案/已批准（baseline）/拒拆态 → 零干预；legacy_master_conflict/结构非法/账本损坏 → fail-closed。
  if (stageName === 'brainstorm' && _casChange) {
    try {
      const _unresolved = await checkBrainstormDeliveryUnresolved({ changeName: _casChange, specBase, cwd, factsContext: platformOpts?._factsContext || null })
      if (_unresolved) { console.error(_unresolved.message); process.exit(1) }
    } catch (e) { failClosedDelivery(e, 'brainstorm 交付边界核对') }
  }

  // ── execute deps 验证硬门（change 2026-06-28-worktree-deps-provision）──
  // persist 回调：gate 置 step=blocked 后 exit(1) 前落库（否则 blocked 只在内存，
  // progress show/doctor 看到的仍是 pending，误导诊断）
  const persistBlocked = () => _persist()
  await enforceDepsGate(stageName, cwd, changeName, steps[currentIdx], steps, currentIdx, specBase, platformOpts, persistBlocked)
  // review.json 字段硬门（enforceReviewJsonGate）已随 Task Review 层退役删除
  // （2026-09-26-task-review-retire）——勾选回归 agent 手动（完成=实现+测试绿+wt-commit 即勾）。
  // 符号影响面报告硬门（ql-20260816-005-3d7f）：execute「加载上下文」步产出落盘核验——
  // symbol-impact.md 存在 + plan 每 task 有结论行；防前缀步被一句「上下文在会话内」盖章跳过。
  await enforceSymbolImpactGate(stageName, changeName, steps[currentIdx]?.name, specBase)
  // UI 原型软提醒（非阻断）：brainstorm 收尾步 design.md 命中前端文件但无 prototype → 提示用户可否决
  warnMissingUiPrototype(stageName, changeName, steps[currentIdx]?.name, specBase)
  // 决策模块域核验硬门（task-02 接线 design-facts，FR-02/D-002）：brainstorm「生成规范文件」步
  // --done 时核验 decisions.md 模块域引用。ERROR（decision_module_ref_invalid，消息已内嵌前缀）
  // = 模块幻觉/书写错误 → fail-closed exit 1（进度不推进，步骤保持 pending）；WARNING
  // （decision_module_domain_gap 声明×实改差异）→ warn 放行留人工裁量；skipped（无决策文件/
  // 无 _module-map.yaml 索引）→ 单行 info 放行（无索引不误拦）。fail-soft：核验自身异常 →
  // fail-open（warn 留痕后放行——门禁代码缺陷不应误拦真实完成，与「无索引跳过」同向）。
  // project 解析与 handleWorkflowPostCheck 同链：progress.project（平台模式真实项目名）>
  // steps[idx].project > null（brainstorm 非 perProject 展开，后两位常规为空）。
  if (stageName === 'brainstorm' && steps[currentIdx]?.name?.includes('生成规范文件') && changeName) {
    try {
      const _dmProject = progress?.project || steps[currentIdx]?.project || null
      const _dmResult = validateDecisionModuleRefs({
        changeDir: join(specBase, 'changes', changeName),
        specRoot: specBase,
        project: _dmProject,
      })
      if ((_dmResult.errors || []).length > 0) {
        console.error(`❌ ── 决策模块域核验阻断（本次 --done 未完成，进度未推进）──`)
        for (const _dmErr of _dmResult.errors) console.error(`   • ${_dmErr}`)
        console.error(`   修复：更正 decisions.md 对应条目的「模块域」字段（模块 ID 取自 docs/${_dmProject || '<项目>'}/modules/_module-map.yaml），或以 NEW:<名> 前缀声明新模块后重跑：`)
        console.error(`   sillyspec run brainstorm --done${changeName ? ` --change ${changeName}` : ''} --output "修复说明"`)
        process.exit(1)
      }
      for (const _dmWarn of (_dmResult.warnings || [])) console.warn(`   ⚠️ ${_dmWarn}`)
      if (_dmResult.skipped) {
        console.log(`ℹ️  [decision_module_check_skipped] ${_dmResult.skipped}`)
      }
    } catch (_dmEx) {
      console.warn(`   ⚠️ 决策模块域核验自身异常，fail-open 放行（不误拦本次完成）：${_dmEx && _dmEx.message ? _dmEx.message : _dmEx}`)
    }
  }

  // ── design.md 文件清单行级核验（2026-09-07-ir-hardening D-004@v1，FR-02）──
  // 幻觉路径 ERROR（design_file_ref_invalid，与 plan 侧 validateTargetFiles 同语义先例）；
  // NEW: 前缀豁免 / glob 跳过 / 清单缺失 WARNING。挂点与决策模块域核验同点位（brainstorm 末步）。
  if (stageName === 'brainstorm' && steps[currentIdx]?.name?.includes('生成规范文件') && changeName) {
    try {
      const { validateDesignFileList } = await import('../design-facts.js')
      const _dflResult = validateDesignFileList({
        changeDir: join(specBase, 'changes', changeName),
        cwd,
      })
      if ((_dflResult.errors || []).length > 0) {
        console.error(`❌ ── design 文件清单核验阻断（本次 --done 未完成，进度未推进）──`)
        for (const _dflErr of _dflResult.errors) console.error(`   • ${_dflErr.message}`)
        console.error(`   修复：更正 design.md「文件变更清单」对应行路径，或计划新建文件加 NEW: 前缀后重跑：`)
        console.error(`   sillyspec run brainstorm --done${changeName ? ` --change ${changeName}` : ''} --output "修复说明"`)
        process.exit(1)
      }
      for (const _dflWarn of (_dflResult.warnings || [])) console.warn(`   ⚠️ ${_dflWarn}`)
    } catch (_dflEx) {
      console.warn(`   ⚠️ design 清单核验自身异常，fail-open 放行（不误拦本次完成）：${_dflEx && _dflEx.message ? _dflEx.message : _dflEx}`)
    }
  }

  // ── 方案步 --done 知识检索命中回显（FR-03/D-004，2026-09-28-unclear-req-to-brainstorm）──
  // 设计时点此前零检索面（自动注入只锚变更入口）——方案步 --done 对 --output 与 decisions.md
  // 当前条目（D-xxx 标题+question 拼串；执行期裁决 D-007：条目无时间戳，「自上次 --done 新增」
  // 无机械锚点，取全部条目为超集）跑既有检索匹配器 matchKnowledge（复用不另写）；命中 → warn
  // 回显（decisionHits rejected 优先排序为匹配器既有行为）+ evidence 回应提示；v1 只 warn 不
  // 阻断（D-004 故障面自留退路）。逃生阀 local.yaml commands.knowledge-gate: false/off 关回显
  // （缺省开，config-schema 已登记）；无命中输出与现状一致。fail-open：检索异常静默放行。
  if (stageName === 'brainstorm' && steps[currentIdx]?.name?.includes('提出 2-3 种方案') && changeName) {
    try {
      let _kgOn = true
      try {
        const _ly = readFileSync(join(specBase, 'local.yaml'), 'utf8')
        const _kgm = _ly.match(/^\s*knowledge-gate\s*:\s*(true|false|on|off)\s*$/m)
        if (_kgm && (_kgm[1] === 'false' || _kgm[1] === 'off')) _kgOn = false
      } catch { /* 无 local.yaml = 缺省开 */ }
      if (_kgOn) {
        let _kgQuery = String(outputText || '')
        let _dm = ''
        try {
          _dm = readFileSync(join(specBase, 'changes', changeName, 'decisions.md'), 'utf8')
          const _parts = []
          for (const m of _dm.matchAll(/^##\s+(D-\d+@v\d+):\s*(.+)$/gm)) _parts.push(`${m[1]} ${m[2]}`)
          for (const m of _dm.matchAll(/^- question:\s*(.+)$/gm)) _parts.push(m[1])
          if (_parts.length > 0) _kgQuery += '\n' + _parts.join('\n')
        } catch { /* 无 decisions.md = 仅 --output */ }
        _kgQuery = _kgQuery.slice(0, 4000)
        if (_kgQuery.trim()) {
          const { matchKnowledgeHybrid } = await import('../knowledge-vector.js')
          const { scopeFromDecisionsMd } = await import('../knowledge-graph.js')
          // scope 键=机器算（D-004 需求期入口）：decisions.md「锚点：」字段路径提取——方案步的
          // 结构化声明面，不解析自由文本。词面零命中时沿强边保底防复潮（FR-04）。
          const km = await matchKnowledgeHybrid(join(specBase, 'knowledge'), _kgQuery, { cwd, scopeFiles: scopeFromDecisionsMd(_dm) })
          // 零分不弹（2026-09-28-knowledge-gate-denoise）：score 零且非死路的 rejected 与查询零主题
          // 重叠——空标题条目靠状态蹭进回显是行为实测三例的噪音源；死路条目不受限（防复潮先验）。
          const _hits = (km.decisionHits || []).filter((h) => h.deathPath || (h.status === 'rejected' && h.score > 0))
          // impact 防复潮可达集（2026-10-09-brainstorm-impact-antirevival）：锚点+模块域双结构键
          // → graphImpact 闭包内 rejected/死路保底进场——方案步锚点常空（confirmed 才必填），
          // 模块域是生成规范文件步硬校验的在场键；viaImpact 条目绕过 score 门槛（结构可达即
          // 防复潮先验，与死路同待遇）。图构建 fail-soft（失败不阻断门）。
          try {
            const { buildKnowledgeGraph, impactFromDecisionsMd } = await import('../knowledge-graph.js')
            const _viaImpact = impactFromDecisionsMd(buildKnowledgeGraph(specBase), _dm)
              .filter((h) => !_hits.some((x) => x.file === h.file && x.id === h.id && (x.change || '') === (h.change || '')))
            _hits.push(..._viaImpact)
          } catch { /* 图构建/键解析 fail-soft——词面命中面不受影响 */ }
          // 已回应不重弹：decisions.md 某行同时含「命中 id＋域文件名（或命中条目变更名）」（小白鼠
          // 回应形态「unmapped.md D-001@v1」）→ 视为已甄别过，静默。行级共现（2026-10-14-decision-id-p2-hardening
          // 收紧：文件级共现时本变更自身同号 id + 正文常见词 backend/unmapped 撞车会静默吞掉他变更命中）。
          const _answered = _dm
            ? (h) => {
                const _dom = String(h.file || '').replace(/^decisions\//, '').replace(/\.md$/, '')
                return _dm.split(/\r?\n/).some((line) => line.includes(h.id) && (line.includes(_dom) || (h.change && line.includes(h.change))))
              }
            : () => false
          const _echoHits = _hits.filter((h) => !_answered(h))
          const _entries = km.matched ? (km.entries || []) : []
          const _routeHits = km.matched ? (km.routeHits || []) : []
          const _scopeHitsAll = km.matched ? (km.scopeDecisionHits || []) : []
          const _scopeHits = _scopeHitsAll.filter((h) => h.deathPath || h.status === 'rejected').slice(0, 3)
          if (_echoHits.length > 0 || _entries.length > 0 || _routeHits.length > 0 || _scopeHits.length > 0) {
            const { deathPathNote, decisionChangeQualifier } = await import('../knowledge-match.js')
            console.warn(`\n⚠️ [knowledge-gate] 方案/决策知识命中（设计时点防复潮提示，warn 不阻断）：`)
            for (const h of _echoHits.slice(0, 5)) {
              const _note = h.status === 'rejected'
                ? ` 否决理由：${h.reason || '（未记录）'}`
                : h.deathPath ? ` ⚰️死路注记：${deathPathNote(h.reason)}` : ''
              const _via = h.viaImpact ? ` 🧭impact 可达（键：${h.impactKey}）` : ''
              console.warn(`   - ${h.id} ${h.title}（${h.file}｜${decisionChangeQualifier(h.change)}）status=${h.status || '?'}${_note}${_via}`)
            }
            for (const e of _entries.slice(0, 3)) {
              const _base = e.anchor ? `${e.file}#${e.anchor}` : e.file
              console.warn(`   - 知识条目 ${_base}${e.display ? `（${e.display}）` : ''}`)
            }
            for (const e of _routeHits.slice(0, 3)) {
              const _base = e.anchor ? `${e.file}#${e.anchor}` : e.file
              console.warn(`   - 路由命中 ${_base}（按需 Read）`)
            }
            // 融合增量（2026-11-02-knowledge-fusion FR-03）：scope 否决独立小节（≤3，已回应过滤同源）
            for (const h of _scopeHits.filter((h) => !_answered(h))) {
              const _via = h.via === 'two-hop' ? '两跳' : '直连'
              console.warn(`   - 触达文件关联否决 ${h.id} ${h.title}（${h.file}｜${decisionChangeQualifier(h.change)}｜${_via}）${h.status === 'rejected' ? `否决理由：${h.reason || '（未记录）'}` : `⚰️死路：${deathPathNote(h.reason)}`}`)
            }
            console.warn(`   须在对应决策的 evidence 回应或说明不复潮（v1 提示级；local.yaml commands.knowledge-gate: false 可关本回显）`)
            // 用户纠正转写自检（2026-11-02-constraint-mechanize FR-02）：本变更 decisions.md 有
            // 「用户原话保留」事故类条目时提示转写层——点火器转写纪律（用户纠正是生成时刻约束力
            // 最强的力量，跨会话零存续，最强用法是当场转写进测试/门/接口/规约）
            const _hasUserCorrection = _dm && /用户原话保留|落地层[：:]/.test(_dm)
            if (_hasUserCorrection) {
              console.warn(`   🔥 用户纠正转写自检：本变更记录了用户纠正——原话转写进了哪一层（测试/门/接口/规约）？未转写则在对应决策补「落地层：」字段（D-002 先例）`)
            }
          }
        }
      }
    } catch (_kgEx) {
      console.warn(`   ⚠️ knowledge-gate 检索自身异常，fail-open 放行（不误拦本次完成）：${_kgEx && _kgEx.message ? _kgEx.message : _kgEx}`)
    }
  }

  // ── noAI 步骤硬门（坑 noai-done-bypass）：noAI 步骤的确定性校验不可被 --done 绕过 ──
  // 正常路径 agent 跑 `run <stage>` 推进到 noAI step 时，runStage 自动执行 _cliAction
  // （stage.js noAI 分支，不写 step output）；若 agent 对 noAI step 直接 --done，此前
  // completeStep 无 noAI 检测直接标 completed，executePlanPostcheck 等 CLI 确定性校验被
  // 静默跳过（实证：multi-agent-platform 2026-08-13-spec-sync-visibility tasks/ 从未
  // 生成但 plan 阶段 completed——step4 output 为 agent 口吻 178 字符而非 CLI 自动路径的
  // 空 output）。修复：--done 落到 noAI step 时同样执行 _cliAction，校验 throw →
  // completeStep 不推进（step 保持 pending）。分支对齐 stage.js 的 noAI 自动执行。
  const _isNoAIStep = currentStepDef.noAI === true || currentStep?.noAI === true
  if (_isNoAIStep) {
    const _cliAction = currentStepDef._cliAction || currentStep?._cliAction
    console.log(`⚙️ Step ${currentIdx + 1}/${steps.length}: ${steps[currentIdx].name}（noAI，--done 路径执行 CLI 校验）`)
    if (_cliAction === 'scanPreflight') {
      await executeScanPreflight(cwd, platformOpts, stageData.scanProfile || computeScanProfile(cwd, platformOpts))
    } else if (_cliAction === 'scanPostcheck') {
      await executeScanPostcheck(cwd, platformOpts, stageData.scanProfile || computeScanProfile(cwd, platformOpts))
    } else if (_cliAction === 'scanDetectProjects') {
      await executeScanDetectProjects(cwd, platformOpts)
    } else if (_cliAction === 'scanResumeCheck') {
      await executeScanResumeCheck(cwd, platformOpts)
    } else if (_cliAction === 'scanFinalize') {
      await executeScanFinalize(cwd, platformOpts, stageData?.scanMeta?.projectNames || null)
    } else if (_cliAction === 'planPostcheck') {
      await runPlanPostcheckLib({ cwd, specRoot: platformOpts?.specRoot, resolveChangeDir, progress })
    } else if (_cliAction === 'progressConfirm') {
      // 与 stage.js noAI 分支同语义（brainstorm/execute/verify step1 进度确认）
      executeProgressConfirm({ stageName, cwd, stageData, changeName, pm })
    } else if (_cliAction === 'archiveCloseGate') {
      // 与 stage.js noAI 分支同语义（archive 收口实测门：测试实测 + 指纹复用；
      // 失败 throw → completeStep 不推进，步骤保持 pending = 归档被阻断）
      const { runArchiveCloseGate } = await import('./archive-quality-scan.js')
      await runArchiveCloseGate({ cwd, specBase, changeName, platformOpts })
    } else if (_cliAction === 'archiveDistill') {
      // 与 stage.js noAI 分支同语义（P0-4 安全变体：distill 提炼 CLI 机械执行，needsWait 裁决
      // 收敛到「确认归档 --confirm」；全路径不抛）
      const { executeArchiveDistill } = await import('./archive-distill.js')
      await executeArchiveDistill({ cwd, specBase, changeName })
    } else if (_cliAction === 'doctorRunDiagnostics') {
      // 2026-09-09-doctor-noai：与 stage.js 分支同语义（诊断+渲染+落盘）
      const { runDoctorDiagnostics, renderDoctorSummary, writeDoctorDiagnosis } = await import('../doctor-diagnostics.js')
      const diag = await runDoctorDiagnostics({ cwd })
      console.log(renderDoctorSummary(diag))
      try { writeDoctorDiagnosis(diag, (platformOpts?.specRoot || join(cwd, '.sillyspec'))) } catch { /* 落盘 fail-soft */ }
    } else {
      throw new Error(`noAI 步骤 ${steps[currentIdx].name} 的未知 _cliAction: ${_cliAction}——请在 complete.js 注册对应分支`)
    }
  }

  // ── 并发 --done 防护（坑 execute-concurrent-done-skips-next-wave，2026-09-08 实证）──
  // 会话 B 先 --done 推进了 Wave N，会话 A 随后的 --done 会落到**新的当前步 = Wave N+1**，
  // 用 Wave N 的摘要静默完成 Wave N+1（产物未落地却标完成）。CLI 短进程无法读心，两层防护：
  // ① 醒目前置横幅（邻步 60s 内刚被完成 = 疑似并行会话刚推进）——操作者在看到「✅ Step N
  //    完成：Wave X」与自己所做不符时可立即 --reopen，不静默；
  // ② 写前重读校验（本命令读库→落盘窗口内的真实竞态）：重读 DB，若本命令要完成的步骤
  //    已被并行进程标 completed/skipped，拒绝覆盖式推进（防双写交错把状态机写花）。
  if (stageName === 'execute' && currentIdx > 0) {
    const prev = steps[currentIdx - 1]
    const _prevDoneAgoSec = prev?.completedAt ? Math.round((Date.now() - new Date(prev.completedAt.replace(/(\d{4})\/(\d{2})\/(\d{2})/, '$1-$2-$3')).getTime()) / 1000) : null
    if (_prevDoneAgoSec !== null && Number.isFinite(_prevDoneAgoSec) && _prevDoneAgoSec >= 0 && _prevDoneAgoSec <= 60) {
      console.warn('')
      console.warn(`⚠️ 并发防护：上一步「${prev.name}」${_prevDoneAgoSec}s 前刚被（可能另一会话的）--done 完成——本次将完成的是「${steps[currentIdx].name}」。`)
      console.warn(`   若与你刚做完的 Wave 不符，立即停手：sillyspec run ${stageName} --reopen --from-step ${currentIdx + 1}${changeName ? ` --change ${changeName}` : ''} 退回本步，勿继续下一 Wave。`)
      console.warn('')
    }
  }
  let _dupCompletedByPeer = false
  try {
    const _fresh = pm.read(cwd, changeName)
    const _freshSteps = _fresh?.stages?.[stageName]?.steps
    if (Array.isArray(_freshSteps) && _freshSteps[currentIdx] && _freshSteps[currentIdx].name === steps[currentIdx].name
        && (_freshSteps[currentIdx].status === 'completed' || _freshSteps[currentIdx].status === 'skipped')) {
      _dupCompletedByPeer = true
    }
  } catch { /* 重读失败（平台模式瞬态等）不阻断——横幅防护仍在 */ }
  if (_dupCompletedByPeer) {
    console.error(`❌ 步骤「${steps[currentIdx].name}」刚被并行会话完成（本命令读库后被推进），拒绝重复推进——防把下一步误标完成。`)
    console.error(`   排查：sillyspec progress show${changeName ? ` --change ${changeName}` : ''} 确认当前步；你若也完成了同一 Wave，无需再次 --done；若要完成的是下一步，重跑 --done（此时它会落在正确的当前步）。`)
    process.exit(1)
  }

  // ── Wave 步骤完成度门（2026-09-17-pass-cap-semantics task-08 / FR-12 / D-013@v1）──
  // 动机锚：2026-09-17 本变更执行中 Wave 2 越位实证——review write 退出码被 shell 管道吞掉后
  // --done 落在下一 Wave，步骤被静默标 completed；既有防护（--step 可选断言 / 60s 并发横幅）
  // 均非阻断。本门 fail-closed：名为「Wave N 执行」的步骤 --done 时本 Wave 任一 task 的
  // tasks.md checkbox 未勾 → exit 1（先 autoCheckPlanFromReviews 幂等补勾再核对，见
  // complete-handlers.js assertWaveTasksComplete）。门自身异常 fail-open warn——门 bug 不
  // 锁死完成路径，正常判定路径硬拦；exit 时 status 尚未赋 completed，DB 不落假完成态。
  try {
    await assertWaveTasksComplete({ steps, currentIdx, changeName, cwd, specBase, platformOpts })
  } catch (e) {
    console.warn(`⚠️ Wave 完成度门异常，fail-open 放行（不阻断本次完成）: ${(e && e.message) || e}`)
  }

  steps[currentIdx].status = 'completed'
  // burst 单调时钟（坑 stage-burst-timeline-quality-collapse ①，2026-09-24 实证）：
  // completeStepBurst 毫秒级循环收口 + 秒级时间串会把剩余步骤全部戳成同一秒——平台
  // 步骤时间线九步同秒不可读。burst 每轮传 completedAtOverride（轮间严格递增）；
  // 单步路径不传，落真实时刻不变。
  const _completedStamp = options.completedAtOverride instanceof Date ? options.completedAtOverride : new Date()
  steps[currentIdx].completedAt = _completedStamp.toLocaleString('zh-CN',{hour12:false})
  if (outputText) {
    const MAX_OUTPUT = 200
    if (outputText.length > MAX_OUTPUT) {
      steps[currentIdx].output = outputText.slice(0, MAX_OUTPUT) + '…'
      steps[currentIdx].output_truncated = true
      steps[currentIdx].output_original_length = outputText.length
      // 平台模式：artifact 写入 runtime-root，否则写 .sillyspec/.runtime/artifacts
      const artifactBase = platformOpts?.runtimeRoot
        ? join(platformOpts.runtimeRoot, 'scan-runs', platformOpts.scanRunId || 'unknown')
        : join(specBase, '.runtime', 'artifacts')
      mkdirSync(artifactBase, { recursive: true })
      const ts = new Date().toISOString().slice(0,19).replace(/[-T:]/g, '')
      writeFileSync(join(artifactBase, `${changeName || 'unknown'}-${stageName}-step${currentIdx + 1}-${ts}.txt`), outputText)
      // 写入侧滚动裁剪（runtime-hygiene.js，2026-09-08 系统性回收）：artifacts/ 只写不收，
      // 实证本仓 534 份累积。文件名时间戳在尾部、前缀是变更名（长变更晚收尾会乱序）→ 按
      // mtime 排序（write-once 本地审计文件，mtime 可靠）。fail-open 静默。
      try {
        const { pruneTimestampedEntries } = await import('../runtime-hygiene.js')
        pruneTimestampedEntries({ dir: artifactBase, keep: 100, orderBy: 'mtime' })
      } catch { /* 卫生动作 fail-open */ }
    } else {
      steps[currentIdx].output = outputText
    }
  }

  // archive「确认归档」收尾：--confirm 门控 + archiveChangeDirectory 移动 + 推荐文档校验
  // （抽成 handleArchiveConfirmStep；缺 --confirm 时返回 early-return 对象，completeStep 透传）
  {
    const _archiveEarlyReturn = await handleArchiveConfirmStep({ stageName, steps, currentIdx, confirm, outputText, pm, cwd, progress, changeName, specBase, platformOpts, isSkipApply, sessionFlag })
    if (_archiveEarlyReturn) return _archiveEarlyReturn
  }

  // plan 阶段 "generate_plan" 完成后，动态插入任务蓝图 + postcheck 步骤（抽成 handlePlanGeneratePlanStep）
  await handlePlanGeneratePlanStep({ stageName, steps, currentIdx, defStepsForCurrent, cwd, progress })

  // scan 阶段 step 2「构建扫描项目列表」完成后注册扫描项目（抽成 handleScanProjectListStep）
  await handleScanProjectListStep({ stageName, steps, currentIdx, outputText, stageData, specBase, cwd, platformOpts })

  // execute Wave artifact（W6 Step6c 抽至 complete-handlers.js handleExecuteWaveArtifact）
  await handleExecuteWaveArtifact({ stageName, steps, currentIdx, changeName, specBase, cwd, platformOpts })

  // execute 批量完成检测：plan 全勾 + 代码客观核验通过 → 剩余 step 一次性标 completed，
  // 使本次 --done 直接进入阶段完成分支（治"3 Wave 做完仍逐次 +1、需重走 7 次 --done"）。
  // per-task 自动勾选与 review 草稿兜底已随 Task Review 层退役（2026-09-26-task-review-retire）：
  // 勾选回归 agent 手动（完成=实现+测试绿+wt-commit 即勾，同 thin 工作单元语义），假勾防线由
  // detectExecuteBatchFinish 内 checkExecuteCodeEvidence 代码证据核验 + verify 测试对账承担。
  if (stageName === 'execute' && changeName) {
    // 自动勾选（full-autopilot-parity，R21 thin 实证迁移）：代勾判据/实现见
    // autoTickTasksFromCommitSubjects（2026-12-15-autotick-change-attribution 起三层核验：窗口锚 →
    // 提交级归属只认 own → 任务级配对 × 同笔提交 allowed_paths 交叠）。progress 透传供 reopen
    // 轮次锚（stageData.revision/reopenHead）。
    await autoTickTasksFromCommitSubjects({ changeName, cwd, specBase, platformOpts, progress })
    const _bf = await detectExecuteBatchFinish({ pm, stageName, changeName, cwd, specBase, platformOpts, steps })
    if (_bf.batched && _bf.aligned > 0) {
      console.log(`\n🚀 execute 批量完成：plan 全勾 + 代码核验通过，一次性补完 ${_bf.aligned} 个剩余 step → 进入阶段完成分支`)
    }
  }

  const nextPendingIdx = steps.findIndex(s => s.status === 'pending' || s.status === 'in-progress')

  if (nextPendingIdx === -1) {
    // 也检查是否有 waiting 的步骤
    const hasWaiting = steps.some(s => s.status === 'waiting')
    if (hasWaiting) {
      // 有等待中的步骤，阶段未完成
      progress.lastActive = new Date().toLocaleString('zh-CN',{hour12:false})
      _persist()
      const wsIdx = steps.findIndex(s => s.status === 'waiting')
      console.log(`\n⏸️  阶段暂停：Step ${wsIdx + 1} 等待用户输入`)
      if (steps[wsIdx].waitReason) console.log(`   原因：${steps[wsIdx].waitReason}`)
      // 前置恢复指引（坑 archive-step3-wait-answer-hint-late）：暂停点直接给出 --answer 恢复命令，
      // 不等用户撞 --done 报错才知道需要 --answer
      console.log(`   恢复：sillyspec run ${stageName} --continue --answer "用户回答"${changeName ? ` --change ${changeName}` : ''}`)
      return { stageCompleted: false, currentIdx, nextPendingIdx: -1 }
    }
    // quick 收尾（W6 Step6b 抽至 complete-handlers.js handleQuickStageCompletion）；
    // isNoDocs（task-02）--no-docs 豁免随链透传进 auditQuickCompletion options；
    // sessionFlag（task-03）--session 随链透传进 quick 轻量归档链所有权校验；
    // linkedChanges/linkedChangesAuto（R4-S-Q 缺陷 B）：--done 时显式 --linked-changes 随链透传——
    // 完成侧 guard 从落盘文件读，不接 opts 会静默丢弃 --done 时声明的关联（蒸馏尾/quicklog
    // 关联变更行/closeQuickLinkedChanges 三处消费同断）
    await handleQuickStageCompletion({ stageName, steps, currentIdx, cwd, progress, changeName, specBase, outputText, confirm, isForceBaseline, isAllowNew, isAllowDelete, isNoDocs, sessionFlag, platformOpts, pm, quickFiles, linkedChanges, linkedChangesAuto })

    // ── reopen --done 回填（坑 brainstorm-reopen-step-state-desync）──
    // nextPendingIdx === -1 且无 waiting，说明要进阶段完成分支。此时若存在 stale 步骤
    // （reopen --from-step N 把 N+1..end 置 stale，但方案未变、无需重跑），需同步回填为
    // completed，否则进度数字与实际步骤明细矛盾（阶段已完成 + 6/8）。
    // 安全边界：仅进入阶段完成分支时才回填（stale 本就被跳过、不回填也照常标 completed），
    // 不改变单步推进行为；stale 若确需重跑，运行流（stage.js:141-148）会先于本分支转 pending 执行。
    // FR-01 门控：无 --confirm 时不回填，阻断并给两条出路；带 --confirm 时回填并审计。
    const staleSteps = steps.filter(s => s.status === 'stale')
    if (staleSteps.length > 0) {
      if (!confirm) {
        // 无 confirm：不回填，阶段不完成，返回 staleBlocked 标记
        const staleNames = staleSteps.map(s => `Step ${steps.indexOf(s) + 1}(${s.name})`).join(', ')
        console.error(`⏸️  检测到 ${staleSteps.length} 个 stale 步骤（reopen 后未执行）——两条出路：`)
        console.error(`   ① sillyspec run ${stageName} 逐个真实执行（首个 stale 自动转 pending）`)
        console.error(`   ② 确认方案未变用 --done --confirm 一次性回填收尾`)
        console.error(`   stale 步骤：${staleNames}`)
        progress.lastActive = new Date().toLocaleString('zh-CN',{hour12:false})
        _persist()
        return { stageCompleted: false, currentIdx, nextPendingIdx: -1, staleBlocked: true }
      }
      // 带 confirm：按现行回填逻辑 + 审计记录
      const nowStr = new Date().toLocaleString('zh-CN',{hour12:false})
      for (const st of staleSteps) {
        st.status = 'completed'
        st.completedAt = st.completedAt || nowStr
      }
      _persist()
      console.log(`  ⚠️ 同步回填 ${staleSteps.length} 个 stale 步骤为 completed（reopen --from-step N 后 --done --confirm，方案未变）`)
      // 审计记录 reopen-stale-backfill
      try {
        pm._appendAuditLog(cwd, {
          action: 'reopen-stale-backfill',
          stage: stageName,
          change: changeName,
          steps: staleSteps.map(s => s.name),
          confirmedAt: nowStr
        })
      } catch (e) {
        console.warn('⚠️ 回填审计日志写入失败（不阻断）:', e.message)
      }
    }

    // 主阶段完成钉 currentStage（troubleshooting #56 根因修复，2026-09-08）：
    // `run <stage> --done` 直达完成不经过裸 run 入口（唯一写点 stage.js:227），
    // currentStage 停留旧阶段 → 下游 checkTransition 用 stale prevStage 误拦
    // （实证：verify 全 --done 完成后归档报 execute→archive）。与入口写点同语义：辅助阶段不写。
    if (!AUXILIARY_STAGES.includes(stageName)) progress.currentStage = stageName
    stageData.status = 'completed'
    stageData.completedAt = new Date().toLocaleString('zh-CN',{hour12:false})
    progress.lastActive = new Date().toLocaleString('zh-CN',{hour12:false})
    // persist（_write + triggerSync）移到 completeStageGates 成功之后（task-01 / review-2026-08-09 #2）：
    // gate 任一段异常/失败 → rollbackCompletionAndReturn 回 in-progress 并落盘；此处未到 _write，DB 不留假 completed。

    // Append to user-inputs.md（task-03 / D-010@v1：--input 原话无 --output 也落「- 输入：」行——独立审查原始需求采集源）
    if (outputText || inputText) {
      const inputsPath = join(runtimeRoot, 'user-inputs.md')
      const entry = `\n## ${new Date().toLocaleString('zh-CN',{hour12:false})} | ${changeName || '?'} | ${stageName}: ${steps[currentIdx].name}\n${inputText ? "- 输入：" + inputText + "\n" : ""}${outputText ? "- 输出：" + outputText + "\n" : ""}\n`
      try {
        appendFileSync(inputsPath, entry)
      } catch (e) {
        // best-effort：Windows AV/索引占用偶发 EPERM，历史日志写失败不阻断主流程（review-2026-08-09 #7，对齐 shared.js triggerSync）
        console.warn('⚠️ user-inputs.md 追加失败（不阻断）:', e.message)
      }
    }

    // 阶段完成收尾共享管线（handleScan manifest + validateMetadata/FileLocations + auxiliary 重置 +
    // runStageCompletionGates + execute worktree cleanup），消除 S1/S2/S3 三处收尾不对称（task-01 抽出）。
    // gate 失败已 rollback，early-return 跳过下方"阶段已完成/下一步"提示（合理收紧：回滚不该打完成提示）。
    // W3 task-09：best-effort 构造 ctx 透传给 completeStageGates（D-013），让 task-07 gate 跨仓 task
    // 切 gitDir + per-repo verify。execute 启动期已 fail-closed 过一次，此处命中缓存或单仓退化。
    let _completeCtx = null
    try {
      _completeCtx = await getOrCreateMultiRepoContext({ cwd, changeName, platformOpts })
    } catch (e) {
      console.warn('⚠️ 阶段完成 ctx 构造失败，降级单仓 gate（' + (e && e.message ? e.message : e) + '）')
    }
    // 2026-11-30-knowledge-write-atomic：gates 前吸收本命令此前各步自身的合法写（handler/回填等）；
    // 长门 CAS 只覆盖 gates 窗口内的外部推进（gates 内部写经 onPersist 续锚）。
    if (typeof pm.readChangeModifiedTs === 'function') _writeTsAnchor = pm.readChangeModifiedTs(cwd, changeName)
    // 2026-11-30-knowledge-write-atomic：gates 内部的合法写走同一乐观锚（防长门 CAS 自伤）
    const _gateCtx = _masterAppliedNewRevision ? { ...(_completeCtx || {}), masterAppliedNewRevision: true } : _completeCtx
    const _stageGatesResult = await completeStageGates({ stageName, cwd, changeName, platformOpts, specBase, progress, pm, stageData, steps, currentIdx, outputText, ctx: _gateCtx, onPersist: () => _persist() })
    // task-04 / A5：gate 失败（stageCompleted===false）设进程退出码 1，对齐 quick 审计 blocked→exit 1 惯例。
    // 用 process.exitCode 而非 process.exit(1)：让回滚 pm._write + triggerSync 落盘完成后自然退出，保留失败现场。
    if (_stageGatesResult?.stageCompleted === false) {
      process.exitCode = 1
      // gates 失败回执的结构化尾块（2026-12-24-agent-blackbox-contract task-05 / FR-02 / D-005@v1）：三处失败路径
      // 经返回值可选 result 字段透传，既有逐门散文已打——七段经 block 同流追加 stderr（resume_command 现算）。
      if (_stageGatesResult.result && _stageGatesResult.result.reason_code) {
        try {
          const { block } = await import('../cli-result.js')
          await block({
            command: `run ${stageName}`, change: changeName || null, stage: stageName,
            reasonCode: _stageGatesResult.result.reason_code, reason: _stageGatesResult.result.reason || '',
            missing: _stageGatesResult.result.missing || [], cwd,
          }, { json: false })
        } catch { /* 尾块失败不改变回滚结果与退出码 */ }
      }
    }
    if (_stageGatesResult) return _stageGatesResult

    // 完整流程 change title 刷新（阶段完成时；proposal/design 已落盘，机制见 refreshChangeTitleFromArtifacts）
    refreshChangeTitleFromArtifacts(pm, cwd, specBase, changeName)

    // gate 全过：persist completed（task-01 移后）。此处到 _write 之间若崩，DB 仍 in-progress（内存已 completed 但未落盘），下次进 CLI 读 DB 即 in-progress，不产生"假 completed"。
    _persist()
    // 终态强校验（2026-10-17-archive-half-state-location-stuck-active）：状态机驱动——仅
    // DB status 已达 archived/deleted（archive 阶段完成即此态）走内联强校验，其余阶段
    // 原样委托 triggerSync（后台化不变，非终态零行为变化）。见 run/shared.js 契约注释。
    await triggerSyncTerminalStrict(cwd, changeName, platformOpts, { completion: true })

    const total = steps.length
    console.log(`✅ ${stageName} 阶段已完成（${total}/${total} 步）`)

    // 瘦会话交接提示（P1-5 v1，2026-09-20 对撞实验驱动）：主流程阶段完成时点提示
    // 「下一阶段可新会话续跑」——CLI prompt 自足（进度/上下文全由进度库与注入提供），
    // 每阶段一个瘦会话省掉肥上下文 × N 请求的重发税。advisory 一行，不强制。
    // ④（2026-09-23 R9 实证后）升级：同一会话连续完成 ≥2 阶段 → 肥上下文税升级告警
    // （带实测数据 + handoff 机器预览态接力段引用 + 动作主体写明用户/平台——CLI 只产信号
    // 不做编排，conventions 钉死的架构约束）。账本仿 wave-session-ledger（best-effort）。
    if (['brainstorm', 'plan', 'execute'].includes(stageName) && changeName) {
      let stageLedger = null
      let crossStage = false
      try {
        const ledgerPath = runtimeStatePath(runtimeRoot, `stage-session-ledger-${changeName}.json`)
        try { stageLedger = JSON.parse(readFileSync(ledgerPath, 'utf8')) } catch { /* 首阶段 */ }
        const r = updateStageSessionLedger(stageLedger, process.env.SILLYSPEC_SESSION_ID, stageName)
        stageLedger = r.ledger
        crossStage = r.crossStageAdvisory
        try { mkdirSync(runtimeRoot, { recursive: true }); writeFileSync(ledgerPath, JSON.stringify(stageLedger, null, 1) + '\n', 'utf8') } catch { /* 账本 best-effort */ }
      } catch { /* ④ 升级提示 best-effort 零副作用 */ }
      // R16-b 修正（2026-09-25）：plan ⛔ 优先于 crossStage 升级告警——plan+brainstorm 同会话
      // 完成时（stageCount=2）此前走告警分支把 ⛔ 压掉了，agent 只见建议不见断崖动作。
      if (stageName === 'plan') {
        // 阶段断崖 B（R16 减负批次 A 相位，2026-09-24）：plan→execute 是第二大跳变——
        // execute 是最大单段（R15 45.6M/173r/均轮 263K，占全流程 53%），带着 brainstorm+plan
        // 的 14-16M 历史跑 execute 每轮都在重放。⛔ directive 级（同 execute→archive 模板）。
        console.log(``)
        console.log(`⛔ 阶段断崖：plan 已收口，execute 建议在新的瘦会话执行。`)
        console.log(`   本会话上下文已含 brainstorm+plan 全部历史（R15 实测 execute 段 45.6M/173 轮/均轮 263K——大头是历史重放税，活只有十几 M）。`)
        console.log(`   execute 的全部输入在盘上（design.md/plan.md/tasks/task-*.md），新会话零背景可续跑。`)
        console.log(`   动作：`)
        console.log(`   1. sillyspec handoff --change ${changeName}   # 生成交接块（即切割凭证，stage.wall=hard 下生成后墙自动放行）`)
        console.log(`   2. 新会话/子代理：粘贴交接块 → run execute --change ${changeName}`)
        console.log(`   同会话硬续会被 stage.wall=hard 在 run 入口拒（--same-session 逃生口）。`)
      } else if (stageName === 'execute') {
        // 阶段断崖（2026-09-24 第一性原理落地；2026-11-26-verify-stage-retire 起入口改 archive）：
        // execute→archive 是上下文最贵的跳变（R11 实测旧 verify 段 71 轮 × 300K/轮 = 21.3M，
        // 其中 ~17M 是 execute 历史重放税；archive 收口同理）。archive 的全部输入在盘上
        // （design/tasks/review.json/change-patch），零对话依赖——建议换瘦会话续跑。
        // ⛔ directive 级——agent 看到应当执行 handoff 而非硬续。
        console.log(``)
        console.log(`⛔ 阶段断崖：execute 已收口，archive 建议在新的瘦会话执行。`)
        console.log(`   本会话上下文已含 execute 全部历史（历史重放税实测占总 token 约 24%）。`)
        console.log(`   archive 的全部输入在盘上（design.md/tasks/review.json/change-patch.json），新会话零背景可续跑。`)
        console.log(`   动作：`)
        console.log(`   1. sillyspec handoff --change ${changeName}   # 生成交接块（即切割凭证，stage.wall=hard 下生成后墙自动放行）`)
        console.log(`   2. 新会话/子代理：粘贴交接块 → run archive --change ${changeName}`)
        console.log(`   同会话硬续会被 stage.wall=hard 在 run 入口拒（--same-session 应急逃生口）。`)
      } else if (crossStage && stageLedger) {
        console.log(`\n⚠️ 肥上下文税升级告警：本会话（${stageLedger.sessionId}）已连续完成 ${stageLedger.stageCount} 个阶段（${(stageLedger.stages || []).join(' → ')}）——单上下文历史重放实测在累积（R9：五阶段 53.5M 输入、尾段单轮 30 万+、归档 3 分钟烧 7.2M）。`)
        console.log(`   建议现在换会话：sillyspec handoff --change ${changeName}（交接块含机器预览态接力段——watcher 投影的进行态参考）→ 由**用户新开会话**（或平台 session-fork）续跑下一阶段；保持 SILLYSPEC_SESSION_ID 不变。`)
        console.log(`   会话不能自建会话——编排权在用户/平台，CLI 只产信号与接力载荷（conventions 架构约束）。同会话硬续不阻断。`)
      } else {
        console.log(`💡 瘦会话模式：下一阶段可在新会话/子代理续跑（sillyspec handoff --change ${changeName} 生成交接块；保持 SILLYSPEC_SESSION_ID 不变）——CLI prompt 自足`)
      }
    }

    // 平台模式产物落点指针（platform-docs-dual-location，2026-09-15 EHS 实证）：完成时点在
    // 工作树 .sillyspec/ 刷新人类可读指针（本地模式零行为，fail-soft 内部全兜）。
    writePlatformDocsPointer(cwd, changeName, platformOpts, stageName)

    // task-04（2026-09-10-change-scope-audit）：execute 完成打范围对账全表+落 .runtime 快照 /
    // archive 完成出一行漂移确认（原 verify 完成出，阶段退役后归 archive）。advisory fail-soft
    // （D-006）——helper 内部全兜，绝不阻断完成。
    await printStageCompletionScopeAudit({ stageName, cwd, changeName, specBase, platformOpts })

    // 摩擦信号消费（friction-signal-hint task-03；2026-11-26 D-010 由 verify 收尾迁 archive 收尾）：读一次 friction tally，非零打
    // 一行 advisory 引导补 postmortem（consume 内部提示后清零）；全零/读失败零输出——
    // 摩擦提示失败不影响收尾。
    if (stageName === 'archive') {
      try {
        const { consumeFrictionHint } = await import('../friction-tally.js')
        const r = await consumeFrictionHint({ cwd, changeName, platformOpts })
        if (r && r.hint) console.log(`\n${r.hint}`)
        // 台账滚动（2026-09-15-tax-governance FR-02 主滚动点）：consume 得到的非零 counts 按
        // change 滚动合并进 <runtimeRoot>/friction-ledger.json 幸存台账（merge-by-change——
        // --reopen 重跑二次 consume 累加非双计）；空 counts 跳过写（防干净收尾落空文件）；
        // archivedAt 此时不落（prune 侧落定）；runtimeRoot 与 consume 同源（specBase 同变量
        // + resolveRuntimeRoot 单点）。台账写失败 fail-soft 在既有 try/catch 内，绝不阻断收尾。
        if (changeName && r && r.counts && Object.keys(r.counts).length > 0) {
          const { mergeFrictionEntry } = await import('../friction-ledger.js')
          await mergeFrictionEntry(resolveRuntimeRoot(platformOpts, specBase), { change: changeName, counts: r.counts })
        }
      } catch { /* 摩擦提示/台账失败不影响收尾 */ }
    }

    if (stageName === 'execute') {
      // execute run summary：展示真实可得的结构化信息
      try {
        const lastOutput = steps[steps.length - 1]?.output || ''
        const summary = formatExecuteSummary({
          changeName,
          stepsCompleted: total,
          stepsTotal: total,
          agentSummary: lastOutput,
          cwd,
        })
        console.log(`\n${summary}`)
      } catch (e) {
        // summary 失败不影响主流程
        console.log(`\n👉 下一步：sillyspec run archive${changeName ? ` --change ${changeName}` : ''}（execute 完成后直接归档——verify 已退役）`)
      }
    } else if (stageName === 'archive') {
      // 机械暂存 CLI 化（2026-09-05 全流程审计）：原步骤 6 的 3 条固定路径 git add agent 指令
      // 改为完成时 CLI 直做（未变更路径 git add 是无害 no-op）。平台模式跳过（specRoot 在源码仓外）。
      if (!platformOpts?.specRoot && !platformOpts?.runtimeRoot) {
        const { stageArchiveArtifacts } = await import('../git-helper.js')
        const r = stageArchiveArtifacts(cwd)
        if (r.staged.length > 0) console.log(`  📦 已暂存归档产物（${r.staged.length} 个路径，未提交，由统一提交工具处理）`)
      }
      console.log('\n👉 归档完成！现在可以提交了：git commit -m "..."')
    } else if (stageName === 'brainstorm') {
      // brainstorm 下一步按 design.md 的 scale 分叉（2026-09-29-brainstorm-exit-thin-default：large→plan；small/未标→flow start 收编），
      // 不走下方 _getNextSuggestion —— 后者按全局状态机「第一个未完成且上游就绪的阶段」推荐，
      // 当 scan 未完成时会误推 scan（回头路），与 brainstorm 已完成、应进入 plan/quick 矛盾。
      // 历史教训：曾因此让 agent 在 brainstorm 完成后被误导去跑 scan。
      const _bscale = readDesignScale(specBase, changeName)
      if (_bscale === 'large') {
        console.log(`\n👉 brainstorm 已完成（large）。下一步：sillyspec run plan${changeName ? ` --change ${changeName}` : ''}（完整流程四阶段）`)
      } else {
        // 未标/small 默认收编轻量道（2026-09-29-brainstorm-exit-thin-default：此前「未标走完整 plan」
        // 是缺省即厚；翻转与 thin-default-flip 同哲学——升厚留运行时证据＋用户决策）
        console.log(`\n👉 brainstorm 已完成（scale=${_bscale || '未标，默认 small'}）。下一步：sillyspec flow start --change ${changeName}（轻量变更收编头脑风暴产物，2 调用收口；实测失败自动升厚 / --upgrade-thick 用户决策）`)
      }
    } else if (stageName === 'quick') {
      // quick 是收尾阶段（辅助流程，不走主链 scan→archive），完成后该提交，而非推 scan。
      // 走下方 _getNextSuggestion 会因 scan 是 STAGE_ORDER 首位、永未完成而误推 scan（回头路），
      // 与 brainstorm 同类问题（见上注释），故给 quick 专属分支。
      console.log('\n👉 quick 已完成。下一步：提交本次改动（git commit / sillyspec-commit），或 sillyspec run <stage> 继续其他阶段。')
      console.log('   ⚠️ 多会话共享仓禁目录级 git add / git add -A（会夹带并行会话文件，2026-09-10 实证误删已提交文档）：用显式 pathspec（git add -- 文件…），提交前 git status 核对暂存面。')
    } else {
      // D1 暗衔接修：阶段刚完成，CLI 本就知道状态机下一步是哪个阶段（_getNextSuggestion），
      // 却只丢一句「下一步由你决定」让 agent 自己猜命令。改为按 progress 实际状态给出精确命令。
      let next = null
      try { next = pm._getNextSuggestion(progress) } catch { /* 读建议失败不阻断完成 */ }
      if (next && next.command) {
        console.log(`\n👉 ${next.text}`)
        console.log(`   下一步命令：${next.command}`)
      } else {
        console.log(`\n下一步由你决定：sillyspec run <stage>（brainstorm/plan/execute/archive 等）`)
      }
    }

    return { stageCompleted: true, currentIdx, nextPendingIdx: -1 }
  }

  progress.lastActive = new Date().toLocaleString('zh-CN',{hour12:false})
  _persist()
  triggerSync(cwd, changeName, platformOpts, { completion: true })
  // 单步完成也刷新 change title：design.md 在 brainstorm step6 落盘，此后每次 --done 都该让
  // changes.title 反映中文描述，不等阶段收尾（机制见 refreshChangeTitleFromArtifacts）。
  refreshChangeTitleFromArtifacts(pm, cwd, specBase, changeName)

  // Append to user-inputs.md（task-03 / D-010@v1：--input 原话无 --output 也落「- 输入：」行——独立审查原始需求采集源）
  if (outputText || inputText) {
    const inputsPath = join(runtimeRoot, 'user-inputs.md')
    const entry = `\n## ${new Date().toLocaleString('zh-CN',{hour12:false})} | ${changeName || '?'} | ${stageName}: ${steps[currentIdx].name}\n${inputText ? "- 输入：" + inputText + "\n" : ""}${outputText ? "- 输出：" + outputText + "\n" : ""}\n`
    try {
      appendFileSync(inputsPath, entry)
    } catch (e) {
      console.warn('⚠️ user-inputs.md 追加失败（不阻断）:', e.message)
    }
  }

  const defSteps = await getStageStepsAutoAware(stageName, cwd, progress, platformOpts?.specRoot || null, changeName)
  console.log(`✅ Step ${currentIdx + 1}/${steps.length} 完成：${steps[currentIdx].name}\n`)

  // Workflow post_check（W6 Step6 抽至 complete-handlers.js handleWorkflowPostCheck）
  const _wfResult = await handleWorkflowPostCheck({ stageName, steps, currentIdx, cwd, specBase, progress, platformOpts, changeName })
  if (_wfResult) return _wfResult

  if (printNext) {
    await outputStep(stageName, nextPendingIdx, defSteps, cwd, changeName, progress.project || null, platformOpts, null, collectStageWaitHistory(progress, stageName))
    // task-08：底部锚定行——outputStep 渲染的长 prompt 易被 tail 截断，末尾再打一行推进位置，
    // 让 agent 只看末几行也能知道「推进到第几步」。仅单步推进分支（阶段完成分支已有 ✅ 阶段已完成）。
    // defSteps 越界防御：平台模式 buildPlanSteps 长度漂移时 nextPendingIdx 可能越界
    // （参照 prompt.js:174-179 越界降级先例），越界时静默跳过，不崩。
    if (defSteps && defSteps[nextPendingIdx]) {
      console.log(`\n🚀 advanced to step ${nextPendingIdx + 1}/${steps.length}: ${defSteps[nextPendingIdx].name}`)
    }
    // ── Wave 边界 handoff 默认动作（2026-09-21 R5 接线 ql-20260921-007，①）──
    // 刚完成的步是 Wave 步且下一步也是 Wave 步 = Wave 边界：把「换瘦会话」从建议升为默认动作
    // （同会话硬续不阻断——advisory 语义）。账本：同会话跨 ≥2 Wave 时提示语气升级（肥上下文税
    // 累积实证见 updateWaveSessionLedger 注释）。best-effort：账本读写失败零输出不阻断。
    if (stageName === 'execute' && changeName && defSteps && defSteps[currentIdx] && defSteps[nextPendingIdx] &&
        /Wave \d+ 执行/.test(defSteps[currentIdx].name || '') && /Wave \d+ 执行/.test(defSteps[nextPendingIdx].name || '')) {
      try {
        const ledgerPath = runtimeStatePath(runtimeRoot, `wave-session-ledger-${changeName}.json`)
        let ledger = null
        try { ledger = JSON.parse(readFileSync(ledgerPath, 'utf8')) } catch { /* 首 Wave */ }
        const { ledger: nextLedger, crossWaveAdvisory } = updateWaveSessionLedger(ledger, process.env.SILLYSPEC_SESSION_ID, defSteps[currentIdx].name)
        try { mkdirSync(runtimeRoot, { recursive: true }); writeFileSync(ledgerPath, JSON.stringify(nextLedger, null, 1) + '\n', 'utf8') } catch { /* 账本 best-effort */ }
        console.log(`\n🔄 Wave 边界——默认动作：下一 Wave 换瘦会话续跑（每请求背全量历史，130K 上下文 ×每步重发≈1/4 墙钟，实测 2026-09-21）：`)
        console.log(`   1. sillyspec handoff --change ${changeName}   # 生成交接块（含任务面/未决阻断/决策 ID 回源）`)
        console.log(`   2. 新会话（SILLYSPEC_SESSION_ID 不变）粘贴交接块 → sillyspec run execute --change ${changeName}`)
        console.log(`   同会话硬续不阻断；上下文已压缩过（Read 旧工件可回源）则续跑无妨。`)
        if (crossWaveAdvisory) {
          console.log(`   ⚠️ 本会话已完成 ${nextLedger.waveCount} 个 Wave——肥上下文税在累积（缓存救账单不救墙钟），强烈建议 handoff。`)
        }
      } catch { /* 边界提示 best-effort */ }
    }
    // quick 末步四字段前置预告（坑 quick-step3-four-fields-late）：末步 --done 的 --output 四字段
    // 是硬校验（缺任一项被拒 + 回滚），但模板藏在 step3 长 prompt 中段——task-08 同因（长 prompt
    // 易被 tail 截断），agent 常到 --done 被拦才第一次见到模板。推进到末步的此刻用底部短块预告
    // 模板 + 可照抄命令，省一轮拦截往返（拦截路径保留兜底）。
    if (stageName === 'quick' && nextPendingIdx === steps.length - 1) {
      console.log(`\n📌 本步是 quick 末步：--done 必须给全四字段（CLI 硬校验，缺任一项会被拒、补全重跑不丢进度）。推荐四参数形式（CLI 自动合成，无格式事故面）：`)
      console.log(`   sillyspec run quick --done${changeName ? ` --change ${changeName}` : ''} --req "一句话语义化短标题（即 QUICKLOG 条目标题）" --cause "为什么这样改（纯新增/样式则写「无，纯新增/纯样式」）" --solution "怎么改的" --result "验证情况（测试数 / lint / typecheck / 部署状态）"`)
      console.log(`   兼容旧形式：--output "需求：… 根因：… 方案：… 结果：…"（四字段逐项一句话、不可「见前述」，正文内禁嵌套全角冒号）；可选 --file-notes "path::括注 || path2" 落多行文件括注`)
    }
  }
  return { stageCompleted: false, currentIdx, nextPendingIdx }
}

// ── 变更范围对账 advisory 注入（2026-09-10-change-scope-audit task-04，FR-03）──
// execute 完成打全表+落快照、verify 完成出一行漂移确认；completeStep 与 continueStep（wait
// 解除完成）两路径收敛点同调 printStageCompletionScopeAudit（Grill G-2：单锚 completeStep 会漏
// wait 解除路径致 verify 假报无快照）。全程 fail-soft（D-006）：任何异常只打单行 ⚠️，不阻断
// 阶段完成、不进任何门禁判定。scope-audit.js 经动态 import 接入（本文件 runtime-hygiene /
// design-facts 等同款先例）——只读纯函数模块，模块缓存下零重复加载。
//   - execute：renderScopeAuditTable 全表（maxRows 60 截断 + 完整表跑 scope-audit 指引 +
//     ⚠️ 出口指引行——计划外补 design.md 声明或 --output 注明原因，均 renderer 内置）+ 落
//     .runtime/scope-audit-<change>.json 快照（结构即 ScopeAuditResult + savedAt 落盘时间戳，
//     只写 .runtime 运行时产物区不动 git 状态）。
//   - verify：读快照对比文件集差集出一行「变更范围：N 文件 +X/-Y（vs execute 时点：一致|漂移
//     M 文件：<列表截断>）」。漂移过滤面 = filterDeliverableFiles 结果（resolveReconcileActualFiles
//     已过、本就保留 docs 子树）再排除 .sillyspec/docs/**——archive 阶段合法文档同步不计漂移
//     （Grill C-5/P2-②：组合过滤在本侧做，不动 worktree-apply.js 过滤器本体）。快照缺失/降级 →
//     跳过对比只打当前 totals 一行。

/** 漂移对比排除面：archive 阶段合法文档同步子树（posix 归一后前缀匹配） */
const SCOPE_DRIFT_EXCLUDE_RE = /^\.sillyspec\/docs\//

/** 快照/当前结果 → 漂移对比用文件集（posix 归一 + docs 子树排除）；畸形结构防御式得空集 */
function scopeAuditPathSet(result) {
  const rows = Array.isArray(result?.rows) ? result.rows : []
  const set = new Set()
  for (const r of rows) {
    const p = r && typeof r.path === 'string' ? r.path.replace(/\\/g, '/') : ''
    if (p && !SCOPE_DRIFT_EXCLUDE_RE.test(p)) set.add(p)
  }
  return set
}

/** execute 完成路径：全表 + 审计级快照/patch 落盘（quick-359a48f1：changes/<变更名>/ 随归档
 *  入库；patch 为收尾时点全量冻结——--file 真·当时内容比对的数据源。写失败只提示，verify
 *  对比按无快照降级。审查修复：freshActual 绕过 settled 快照捷径防陈旧回写（execute 重跑
 *  场景 C-F01）；落盘 note 换冻结措辞防「自述漂移」污染（C-F06）；patchSha256/patchStatus
 *  留防篡改锚与失败痕（A-F01/C-F07） */
async function printExecuteScopeAudit({ cwd, changeName, specBase, platformOpts, computeChangeScopeAudit, renderScopeAuditTable }) {
  const result = await computeChangeScopeAudit({ cwd, specBase, changeName, platformOpts, collectPatch: true, freshActual: true })
  console.log(`\n${renderScopeAuditTable(result, { maxRows: 60 })}`)
  try {
    // 归档竞态（审查 C-F10）：目录已被并行归档移动 → 写归档侧，不在活跃区重建假目录
    const activeDir = join(specBase, 'changes', changeName)
    const changeDir = existsSync(activeDir) ? activeDir : join(specBase, 'changes', 'archive', changeName)
    mkdirSync(changeDir, { recursive: true })
    const { frozenPatch, ...snap } = result
    snap.note = 'execute --done 时点冻结（本文件落盘时采集）'
    snap.closedBy = 'execute --done'
    // 沉淀资产面投影（2026-10-07-unify-close-trace）：files/totals = 主仓实改行（planned+
    // unplanned；untouched 0/0 是声明不是改动、crossRepo 行 patch 不在主仓——均不入）。
    // 经共用 writeCloseTraceArtifacts 与 thin flow done 同一处单套写两件（2026-10-09-
    // close-trace-single-set：对账面并入 change-patch.json 的 scopeAudit 子对象）；
    // 投影口径抽 flow-parity.projectTraceFaceRows 纯函数（排除路径有单测钉住）。
    const face = projectTraceFaceRows(snap.rows)
    const closeTrace = writeCloseTraceArtifacts({
      changeDir,
      change: changeName,
      baseline: typeof snap.baseAnchor === 'string' ? snap.baseAnchor : null,
      head: String(gitQuiet(cwd, ['rev-parse', 'HEAD']) || '').trim() || null,
      files: face.files,
      metaTotals: face.totals,
      patchText: typeof frozenPatch === 'string' && frozenPatch ? frozenPatch : null,
      savedAt: new Date().toISOString(),
      snapObj: snap,
      meta: {
        note: 'execute --done 时点冻结（沉淀资产面：主仓实改行投影——thin flow done 对等；治理工件目录与其后 verify/archive 演进不在内）',
      },
    })
    console.log(`   📦 范围快照落盘（单套）：change-patch.json${closeTrace.patchStatus === 'ok' ? ' + change.patch' : ''}（对账面并入 scopeAudit 子对象${closeTrace.patchStatus === 'ok' ? '，收尾时点冻结 sha256 已锚' : '——patch 采集失败已留痕'}）`)
  } catch (e) {
    console.warn(`   ⚠️ 范围对账快照写入失败（不阻断，verify 漂移对比将按无快照降级）：${e && e.message ? String(e.message).split('\n')[0] : e}`)
  }
}

/** 两完成路径公共入口（stage 派发 + 动态 import + fail-soft 兜底，D-006） */
async function printStageCompletionScopeAudit({ stageName, cwd, changeName, specBase, platformOpts }) {
  try {
    if (!changeName || stageName !== 'execute') return
    const { computeChangeScopeAudit, renderScopeAuditTable } = await import('../scope-audit.js')
    await printExecuteScopeAudit({ cwd, changeName, specBase, platformOpts, computeChangeScopeAudit, renderScopeAuditTable })
  } catch (e) {
    console.warn(`⚠️ 变更范围对账输出异常（advisory，不阻断 ${stageName} 阶段完成）：${e && e.message ? String(e.message).split('\n')[0] : e}`)
  }
}

// ── Step 调度兄弟函数（W6 Step7b-2 从 run.js 搬入：skip/wait/continue + formatWaitHistory）──
/**
 * plan.md checkbox 自动勾选：execute 完成 + 各 task review.json 双 verdict 非 fail → 自动勾选。
 * 治本于"plan 全靠手动勾、易遗漏"——以 review.json pass 为客观依据勾选。供 continueStep 完成段
 * 与 completeStep 的 execute 批量完成检测复用（避免两处复制）。
 *
 * @returns {{autoChecked:boolean, checkedCount:number, skippedCount:number, planTotal:number, planChecked:number}}
 *   planTotal/planChecked 在调用方于本函数之后用 readPlanCheckboxStatus 重读（勾选已落盘）。
 */
/**
 * 读 task 卡片文本（plan.md task 行外的详细描述/allowed_paths），用于端到端 task 判定。
 * 卡片缺失返回空串（仅靠 plan.md task 行文本判）。
 */
function readTaskCardText(changeDir, taskNum) {
  try { return readFileSync(join(changeDir, 'tasks', `task-${taskNum}.md`), 'utf8') } catch { return '' }
}

/**
 * W2 task-04/05 共用 helper：构造草稿零 diff 校验用的 ctx（与 task-review.js generateTaskReviewDrafts 同源）。
 * 用于 autoCheckPlanFromReviews（勾选层）和 detectExecuteBatchFinish（批量层）。
 * 失败返回 null（调用方降级：勾选层不勾、批量层不过滤——向后兼容）。
 *
 * 2026-09-15-worktree-dual-truth-gates task-04（坑④/D-004@v1）：ctx 增透传 cwd/changeName/meta/
 * baselineFiles——prefetchDiffFileSet 消费 collectWorktreeChangedFiles（与草稿归因同口径）并剔
 * baseline 夹带。扩展字段对 shouldAutoCheckTask 只读 gitDir/base/head/diffFileSet 零影响。
 *
 * @returns {Promise<{gitDir:string, base:string, head:string, cwd:string, changeName:string, meta:object|null, baselineFiles:string[]}|null>}
 */
async function buildDraftContext(cwd, changeName) {
  try {
    const { WorktreeManager } = await import('../worktree.js')
    const meta = new WorktreeManager({ cwd }).getMeta(changeName)
    const base = meta?.baselineCommit || meta?.baseHash || null
    let gitDir = cwd
    let head = null
    if (meta?.worktreePath && meta.mode !== 'in-place-fallback' && existsSync(meta.worktreePath)) {
      gitDir = meta.worktreePath
    }
    if (base) {
      try {
        head = gitQuiet(gitDir, ['rev-parse', 'HEAD'])
      } catch (e) {
        console.warn(`⚠️ ctx 构造失败（git rev-parse HEAD 失败：${e && e.message ? e.message : e}），跳过草稿 diff 校验`)
        return null
      }
    }
    if (base && head && gitDir) {
      return {
        gitDir, base, head,
        cwd, changeName,
        meta: meta || null,
        // baselineFiles 缺失/非数组按 [] 容错（prefetchDiffFileSet 剔除夹带用）
        baselineFiles: Array.isArray(meta?.baselineFiles) ? meta.baselineFiles : [],
      }
    }
    return null
  } catch (e) {
    console.warn(`⚠️ ctx 构造失败（${e && e.message ? e.message : e}），跳过草稿 diff 校验`)
    return null
  }
}

/**
 * 预取草稿零 diff 守卫用的全量 diff 文件集，供 shouldAutoCheckTask 按 task 内存归属判定。
 * 此前每草稿 task 一次 `git diff --name-only base..head -- <files>`（同一对 base..head 查 N 次，
 * 8 task ≈ 8-16 次串行 spawn）。失败返回 ctx 原样 → 调用方回退逐 task 实测路径。
 *
 * 2026-09-15-worktree-dual-truth-gates task-04（坑④ worktree-tick-guard-commit-only / D-004@v1）：
 * 单算 base..head（已提交）在子代理默认不 commit 时恒空/缺文件 → 守卫全跳过勾选。现并入
 * collectWorktreeChangedFiles（task-review.js 单一真相：porcelain 未提交 ∪ committed
 * merge-base 补齐，与草稿归因同口径），再剔 meta.baselineFiles（R-07 防伪底线：merge-base..
 * wtHEAD 含 baseline checkpoint 提交，夹带文件=非本变更改动，不剔则「声明未做恰被夹带」的
 * task 误勾）。全空时仍不设 diffFileSet（退回逐 task 实测路径，原语义）。
 *
 * task-05 FR-08：另并入跨仓仓根双源（diff HEAD~1..HEAD ∪ status porcelain，见函数体
 * collectCrossRepoDiffRoots 注记）——跨仓 task 的 changedFiles 按其仓根相对路径命中。
 */
/**
 * 跨仓仓根收集（task-05 / FR-08 diff 源层）：读侧口径 = <cwd>/.sillyspec/local.yaml 的
 * parseRepoRegistry（与 design-facts.js 有段头分支 / execute MultiRepoContext 同款）；相对
 * 注册路径按 cwd resolve，绝对路径原样，根不存在跳过。local.yaml 不可读/解析失败 fail-open
 * 返回 []（不炸勾选主流程、不放大勾选面）。
 */
function collectCrossRepoDiffRoots(cwd) {
  const roots = []
  try {
    if (!cwd) return roots
    const localYamlPath = join(cwd, '.sillyspec', 'local.yaml')
    if (!existsSync(localYamlPath)) return roots
    const registry = parseRepoRegistry(readFileSync(localYamlPath, 'utf8'))
    if (!registry) return roots
    for (const raw of registry.values()) {
      if (!raw) continue
      const root = isAbsolute(raw) ? raw : resolve(cwd, raw)
      if (root && existsSync(root)) roots.push(root)
    }
  } catch { /* registry 不可读 → 空表（fail-open） */ }
  return roots
}

function prefetchDiffFileSet(ctx) {
  if (!ctx?.gitDir || !ctx.base || !ctx.head) return ctx
  try {
    const out = gitQuiet(ctx.gitDir, ['diff', '--name-only', `${ctx.base}..${ctx.head}`], { trim: true })
    const diffFileSet = new Set(out ? out.split('\n').filter(Boolean) : [])
    // D-004@v1 并入：porcelain 未提交 ∪ committed 补齐（helper 自身 fail-open，git 失败返 []
    // → 退回 base..head 现状，不放大勾选面）；独立 try 防 helper 意外拖垮既有 base..head 集
    try {
      if (ctx.cwd && ctx.changeName) {
        for (const f of collectWorktreeChangedFiles(ctx.cwd, ctx.changeName, ctx.meta)) {
          if (f) diffFileSet.add(f)
        }
      }
    } catch { /* helper 异常 → 退回 base..head 现状（fail-open） */ }
    // 剔 baseline 夹带：按正斜杠归一 exact 匹配（两侧同 git 口径路径）；baselineFiles 缺失按 [] 容错
    const baselineFiles = Array.isArray(ctx.baselineFiles) ? ctx.baselineFiles : []
    for (const b of baselineFiles) {
      const n = String(b).replace(/\\/g, '/').trim()
      if (n) diffFileSet.delete(n)
    }
    // task-05 FR-08：跨仓仓根 diff 双源并入（adopt 通道跨仓 review 的 changedFiles 是其仓根
    // 相对路径，只算主仓源时 shouldAutoCheckTask 的 ctx.diffFileSet.has(f) 恒 miss → 跨仓
    // task 自动勾选断链）。双源 = git diff --name-only HEAD~1..HEAD ∪ git status --porcelain
    // --untracked-files=all（cross-repo-reconcile.js:94-106 双源口径只读复用，数组参数防
    // shell 拆词），产物正斜杠归一；置于剔 baseline 之后（跨仓仓不含主仓 baseline checkpoint
    // 提交，不被主仓夹带清单误剔）。git 失败/registry 不可读 fail-open 跳过该仓不炸主流程。
    try {
      for (const root of collectCrossRepoDiffRoots(ctx.cwd)) {
        let anySource = false
        const diffOut = gitQuiet(root, ['diff', '--name-only', 'HEAD~1..HEAD'], { timeout: 30 * 1000 })
        if (diffOut !== null) {
          anySource = true
          for (const f of String(diffOut).split('\n')) {
            const n = String(f || '').trim().replace(/^\.\//, '').replace(/\\/g, '/')
            if (n) diffFileSet.add(n)
          }
        }
        const statusOut = gitQuiet(root, ['status', '--porcelain', '--untracked-files=all'], { timeout: 30 * 1000, trim: false })
        if (statusOut !== null) {
          anySource = true
          for (const line of String(statusOut).split('\n')) {
            // porcelain 行 = XY<space>path（剥前 3 列）；rename 取 -> 后新路径；剥引号、正斜杠归一
            let p = line.slice(3).trim()
            if (p.includes(' -> ')) p = p.slice(p.lastIndexOf(' -> ') + 4).trim()
            p = p.replace(/^"|"$/g, '').replace(/\\/g, '/')
            if (p) diffFileSet.add(p)
          }
        }
        if (!anySource) console.warn(`⚠️ 跨仓仓根 ${root} git 不可用/非仓库（diff 与 status 双失败），跳过该仓 diff 源（fail-open，不阻断勾选主流程）`)
      }
    } catch { /* 跨仓源异常 → 不炸主流程（fail-open） */ }
    if (diffFileSet.size === 0) return ctx
    return { ...ctx, diffFileSet }
  } catch {
    return ctx
  }
}

/**
 * burst 完成侧循环包装（2026-09-22-stage-burst-fold D-003@v2/D-004@v2/D-005/D-009，FR-03）：
 * burst 模式下一次 --done 收口全部剩余步——循环调既有 completeStep（**本体零改动**，全部守卫
 * ——WAIT 硬校验/waiting 前置/requiresWait 门控/意图断言/门禁/并发防护——逐轮原样生效）。
 *
 * 循环语义（每轮）：
 * 1. **轮首：尾随 stale 拉回**（D-003@v2，钉死先于退出判定——「仅剩尾随 stale、无 pending」的轮
 *    必须先拉回再判退出，否则 --reopen 中途开 burst 时渲染集合与完成集合发散、stale 尾残留阶梯）：
 *    首个非 completed/skipped 步为 stale → 拉回 pending + pm._write（与 runStage 单步路径同语义）。
 * 2. 重算 pending（谓词 pending|in-progress|blocked，与 completeStep 内部一致）；无 → 退出循环。
 * 3. 调 completeStep(pm, progress, stageName, cwd, **null**, inputText, {...roundOptions, printNext:false})
 *    ——每轮 outputText=null 走 P0-2 事实合成（per-step 摘要 CLI 合成，agent 只给一次整体 --output）。
 *    completeStep 遇守卫失败 process.exit 即 burst 天然断点（agent 修复后重跑 --done 从断点幂等续推）；
 *    续推/停轮以每轮后重读 DB 态为准（正常完成也返回 truthy 进度对象——真值性不代表失败）：
 *    无 pending → 收口透传；pending 未前进（失败步保持/重拦）→ 停断点 + exitCode=1。
 * 4. 每轮后 pm.read 重读（null=并发归档删除 → 报错 exitCode=1，对齐 command.js auto 路径 BUG-05 语义）。
 * 5. **--answer 单次消费**（D-004@v2）：轮前快照全部步 waitAnswer、轮后比对——任一步 waitAnswer
 *    新变为 === doneAnswer → 已消费，后续轮剥离（防 brainstorm 双 requiresWait 步〔选方案/确认设计〕
 *    把步4答案错填步5；快照比对防 waiting 解析重定向漏检）。
 * 6. **--step 断言仅首轮**（D-005）：第二轮起当前步已推进、断言必然 mismatch，首轮后剥离。
 *
 * 循环上限 50 轮（单阶段步数不可能超），耗尽仍有 pending → 报错防死循环。
 * agent 的整体 --output 只打一行横幅（D-009：不落步记录——语义错归属会污染步骤审计面）。
 *
 * @param {import('./shared.js').ProgressManagerLike} pm
 * @param {object} progress
 * @param {string} stageName
 * @param {string} cwd
 * @param {string|null} outputText agent 整体摘要（仅横幅展示，不落步记录）
 * @param {string|null} [inputText]
 * @param {object} [options] 透传 completeStep 全量字段（printNext 强制 false、每轮 outputText 强制 null）
 * @returns {Promise<object|undefined>} 末轮 completeStep 返回值
 */
export async function completeStepBurst(pm, progress, stageName, cwd, outputText, inputText = null, options = {}) {
  return withDoneHeartbeat(`${stageName} --done(burst)`,
    () => _completeStepBurstInner(pm, progress, stageName, cwd, outputText, inputText, options),
    { intervalMs: options.heartbeat?.intervalMs })
}

async function _completeStepBurstInner(pm, progress, stageName, cwd, outputText, inputText = null, options = {}) {
  if (outputText) console.log(`📦 burst 收口摘要：${outputText}`)
  let roundOptions = { ...options, printNext: false }
  // burst 单调时钟基准（坑 stage-burst ①）：null=首轮（用真实时刻），此后每轮保严格递增
  let burstClock = null
  const MAX_ROUNDS = 50
  let lastResult
  for (let round = 0; round < MAX_ROUNDS; round++) {
    // ① 轮首尾随 stale 拉回（先于退出判定）
    const stepsNow = progress?.stages?.[stageName]?.steps
    if (Array.isArray(stepsNow) && stepsNow.length > 0) {
      const firstOpenIdx = stepsNow.findIndex(s => s && s.status !== 'completed' && s.status !== 'skipped')
      if (firstOpenIdx !== -1 && stepsNow[firstOpenIdx].status === 'stale') {
        console.log(`⚠️  Step "${stepsNow[firstOpenIdx].name}" 处于 stale，burst 轮首拉回待执行。`)
        stepsNow[firstOpenIdx].status = 'pending'
        // 拉回清残留（坑 stage-burst-timeline-quality-collapse ③，2026-09-24 实证）：拉回
        // 仅改 status 不清 output/completedAt → 平台时间线出现「pending 步挂着已完成合成
        // 文案」的矛盾态行。与 reopenStage fromStep 步口径一致（pending 必不带完成面）。
        delete stepsNow[firstOpenIdx].output
        delete stepsNow[firstOpenIdx].output_truncated
        delete stepsNow[firstOpenIdx].output_original_length
        delete stepsNow[firstOpenIdx].completedAt
        pm._write(cwd, progress, options.changeName)
      }
    }
    // ② 重算 pending（谓词与 completeStep 内部一致）
    const stepsForPending = progress?.stages?.[stageName]?.steps
    const pendingIdx = Array.isArray(stepsForPending)
      ? stepsForPending.findIndex(s => s && (s.status === 'pending' || s.status === 'in-progress' || s.status === 'blocked'))
      : -1
    if (pendingIdx === -1) {
      if (round === 0) {
        // 退化场景对齐（execute 轮 Grill P2-2）：无任何待完成步的 --done 委托 completeStep 走
        // 既有 no-pending 处理（「没有待完成的步骤」报错 / --confirm stale 回填 / 矛盾态自愈）
        // ——burst 不静默吞掉该信号（静默 break 会让 auto 路径跳过 nextInFlow 推进）。
        return await completeStep(pm, progress, stageName, cwd, outputText ?? null, inputText, roundOptions)
      }
      break
    }
    // ③ 轮前 waitAnswer 快照（D-004@v2 消费检测基准）
    const answerSnapshot = roundOptions.doneAnswer != null && Array.isArray(stepsForPending)
      ? stepsForPending.map(s => (s && s.waitAnswer) || null)
      : null
    // 单调时钟（坑 stage-burst-timeline-quality-collapse ①）：completedAt 是秒级字符串——
    // 比较必须取秒粒度（毫秒级真实推进落在同一秒内仍会产出相同字符串），同秒或追不上
    // 上一轮戳 → +1s 递增，保轮间 completedAt 字符串严格互异且递增（平台时间线可读）。
    const _now = new Date()
    const _stamped = (!burstClock || Math.floor(_now.getTime() / 1000) > Math.floor(burstClock.getTime() / 1000))
      ? _now
      : new Date(burstClock.getTime() + 1000)
    burstClock = _stamped
    const result = await completeStep(pm, progress, stageName, cwd, null, inputText, {
      ...roundOptions,
      completedAtOverride: _stamped,
    })
    lastResult = result
    // ④ 每轮后重读（completeStep 内部已落库；重读后下一轮谓词基于真实 DB 态）。
    // 注意 completeStep 正常完成单步也返回 truthy 进度对象（{stageCompleted:false, nextPendingIdx}）
    // ——续推/停轮判定以重读 DB 态为准，不以返回值真值性为准（探针实证：步 7 正常完成返回
    // {stageCompleted:false,currentIdx:6,nextPendingIdx:7}）。
    const fresh = pm.read(cwd, options.changeName)
    if (!fresh) {
      console.error(`❌ burst 收口推进后进度数据消失（变更 ${options.changeName} 可能被并发归档/删除），请用 sillyspec progress show 核对当前状态`)
      process.exitCode = 1
      return lastResult
    }
    progress = fresh
    // 停轮判定：重读后无 pending → 阶段收口（gate 返回态由 lastResult 透传）；pending 未前进
    //（门禁失败步保持 pending / blocked 重拦 / 前置步被重置）→ 停在断点防同步锤击（重跑幂等续推）。
    const stepsAfterRound = progress?.stages?.[stageName]?.steps
    const nextPendingIdx = Array.isArray(stepsAfterRound)
      ? stepsAfterRound.findIndex(s => s && (s.status === 'pending' || s.status === 'in-progress' || s.status === 'blocked'))
      : -1
    if (nextPendingIdx === -1) break
    if (nextPendingIdx <= pendingIdx) {
      if (!process.exitCode) process.exitCode = 1
      break
    }
    // ⑤ --answer 单次消费：快照比对（任一步 waitAnswer 新变为 === doneAnswer 即已消费）
    if (roundOptions.doneAnswer != null && answerSnapshot) {
      const stepsAfter = progress?.stages?.[stageName]?.steps || []
      const consumed = stepsAfter.some((s, i) => s && s.waitAnswer === roundOptions.doneAnswer
        && (answerSnapshot[i] == null || answerSnapshot[i] !== roundOptions.doneAnswer))
      if (consumed) roundOptions = { ...roundOptions, doneAnswer: undefined }
    }
    // ⑥ --step 断言仅首轮
    if (round === 0 && roundOptions.stepAssert !== undefined) roundOptions = { ...roundOptions, stepAssert: undefined }
  }
  // 防死循环：耗尽仍有 pending
  const stepsFinal = progress?.stages?.[stageName]?.steps
  const stillOpenIdx = Array.isArray(stepsFinal)
    ? stepsFinal.findIndex(s => s && (s.status === 'pending' || s.status === 'in-progress' || s.status === 'blocked'))
    : -1
  if (stillOpenIdx !== -1) {
    console.error(`❌ burst 收口循环达到上限（${MAX_ROUNDS} 轮）仍有待完成步骤「${stepsFinal[stillOpenIdx].name}」——疑似状态推进异常，请 sillyspec progress show 核对后重跑。`)
    process.exitCode = 1
  }
  return lastResult
}

/**
 * 判定 task 是否该被 autoCheckPlanFromReviews 自动勾选。
 * 端到端/deployment-critical task 要求 review spec+quality 双 pass（cannot_verify 不算，防批量完成
 * 放行未真验的端到端 task）；普通 task 非 fail 即可（保主 agent 直接实现模式体验，其 cannot_verify
 * 草稿仍可批量收尾）。坑 execute-batch-complete-endtoend-checkbox。
 *
 * W2 task-04 FR-03：草稿勾选层零 diff 守卫——review 为自动草稿且 ctx 给定时，额外要求
 * changedFiles 非空且 git diff 实测非空。防 allowed_paths 误归属他人 diff 或陈旧 review.json 导致
 * 空任务被自动勾选/批量放行。ctx 缺省时保持现行判定（向后兼容）。
 *
 * ql-20260915-001 修复②（坑 review-write-draft-marker-stuck，2026-09-14 用户实证：文档面任务
 * 反复「草稿 changedFiles 为空，跳过自动勾选」断链）：显式 CLI 写入（writeTaskReview 通道，
 * writtenBy 锚定，带 agent 供给 verdict）一律按非草稿处理——不受 changedFiles 空/实测 diff 空
 * 限制（.sillyspec/ 文档面任务归因被滤、纯验证任务零 diff 是合法形态；agent 已用
 * review write --force --changed-files 显式表态，verdict 即结论）。草稿守卫警告同步改为
 * 可行动：含 task 名与解锁命令示例，不再只报现象。
 *
 * @param {{ok?:boolean, review?:{specVerdict?:string, qualityVerdict?:string, reviewerNotes?:string, changedFiles?:string[], task?:string, writtenBy?:string}}} r readReview 结果
 * @param {boolean} endToEnd 是否端到端/deployment-critical task
 * @param {{gitDir?:string, base?:string, head?:string}|null} [ctx] 实测 diff 上下文；缺省保持现行判定
 * @param {string} [changeName] 变更名（草稿守卫警告里解锁命令示例用）
 * @returns {boolean}
 */
export function shouldAutoCheckTask(r, endToEnd, ctx = null, changeName = '') {
  if (!r?.ok) return false
  const spec = r.review?.specVerdict
  const quality = r.review?.qualityVerdict
  if (spec === 'fail' || quality === 'fail') return false
  if (endToEnd) return spec === 'pass' && quality === 'pass'

  // ql-20260915-001 修复②：显式 CLI 写入（review write 通道）按非草稿处理，直接勾——
  // verdict 非 fail 已过上面守卫，文档面/纯验证任务的空 changedFiles 不再拦截
  if (isExplicitReviewWrite(r.review)) return true

  // W2 task-04 草稿零 diff 守卫（FR-03）
  // review 为自动草稿时，要求 changedFiles 非空且实测 diff 非空。ctx 缺席（直写/主仓形态
  // buildDraftContext 返 null）同样保守不勾——原「ctx=null 直接放行」使 cannot_verify 草稿
  // 无任何实现核验即被代勾（坑 wt-commit-auto-tick-unimplemented-tasks 连带，2026-10-15）。
  if (r.review?.reviewerNotes && r.review.reviewerNotes.includes('auto-generated draft')) {
    const taskId = r.review.task || 'task-NN'
    const unlockCmd = `sillyspec review write${changeName ? ` --change ${changeName}` : ' --change <变更名>'} --task ${taskId} --spec pass --quality pass --force --changed-files <文件>`
    const changedFiles = r.review.changedFiles || []
    if (changedFiles.length === 0) {
      console.warn(`⚠️ 草稿 review changedFiles 为空，跳过自动勾选（task=${taskId}）——解锁：${unlockCmd}（纯验证任务用 --changed-files "" + --evidence "<验证说明>"）`)
      return false
    }
    if (!ctx || !ctx.gitDir || !ctx.base || !ctx.head) {
      console.warn(`⚠️ ctx 缺席或不完整（gitDir=${ctx && ctx.gitDir}, base=${ctx && ctx.base}, head=${ctx && ctx.head}），跳过草稿 diff 校验，保守不勾（task=${taskId}）——解锁：${unlockCmd}`)
      return false
    }
    // 预取路径：一次全量 diff 文件集内存归属（autoCheckPlanFromReviews/批量路径已 prefetch）
    if (ctx.diffFileSet) {
      const hit = changedFiles.filter(f => ctx.diffFileSet.has(f))
      if (hit.length === 0) {
        console.warn(`⚠️ 草稿 review 实测 diff 为空（task=${taskId}, base=${ctx.base.slice(0, 8)}, head=${ctx.head.slice(0, 8)}, files=${changedFiles.length}），跳过自动勾选——解锁：${unlockCmd}`)
        return false
      }
      console.log(`   ✓ 草稿 diff 校验通过（实测 ${hit.length}/${changedFiles.length} 个声明文件有改动）`)
      return true
    }
    try {
      // 实测 diff：git diff --name-only <base>..<head> -- <changedFiles>
      // 用数组参数避免 shell 拆词，复用 git-helper 安全模式
      const diffResult = gitQuiet(ctx.gitDir, ['diff', '--name-only', `${ctx.base}..${ctx.head}`, '--', ...changedFiles], { trim: true })
      if (!diffResult || diffResult.trim() === '') {
        console.warn(`⚠️ 草稿 review 实测 diff 为空（task=${taskId}, base=${ctx.base.slice(0,8)}, head=${ctx.head.slice(0,8)}, files=${changedFiles.length}），跳过自动勾选——解锁：${unlockCmd}`)
        return false
      }
      console.log(`   ✓ 草稿 diff 校验通过（${diffResult.trim().split('\n').length} 个文件有改动）`)
    } catch (e) {
      console.warn(`⚠️ 草稿 diff 校验失败（task=${taskId}: ${e && e.message ? e.message : e}），保守不勾——解锁：${unlockCmd}`)
      return false
    }
  }

  return true
}
/**
 * 自动代勾窗口锚解析（2026-12-15-autotick-change-attribution D-003/D-004@v1，用户约束 1）。
 * 优先级：reopen 轮次锚 reopenHead > worktree meta baselineCommit||baseHash > flow-state baseline_commit。
 * 已 reopen（progress.stages.execute.revision>0）时必用轮次锚——缺失/不可解析/非 HEAD 祖先 → fail
 * （不降级到更早基线：旧轮次提交会重新进窗口、复勾新轮次任务，正是要防的假完成）。
 * 禁止「最近 N 笔」窗口（无基线语义，跨变更污染源）。基线不可解析 → 视为无锚。
 * @returns {Promise<{status:'ok',base:string,kind:string}|{status:'fail',reason:string}>}
 */
async function resolveAutoTickWindowAnchor({ cwd, changeName, specBase, progress }) {
  const _rev = Number(progress?.stages?.execute?.revision || 0)
  if (_rev > 0) {
    const _head = String(progress?.stages?.execute?.reopenHead || '').trim()
    if (!_head) return { status: 'fail', reason: `reopen 轮次锚缺失（execute revision=${_rev} 但 reopen_head 未落库——平台 pull 重建 stages 或旧版本库迁移前已 reopen），按修订纪律不降级到更早基线` }
    const _resolved = gitQuiet(cwd, ['rev-parse', '--verify', '-q', `${_head}^{commit}`])
    if (!_resolved) return { status: 'fail', reason: `reopen 轮次锚不可解析（reopen_head=${_head.slice(0, 12)}），不降级到更早基线` }
    const _rh = String(_resolved).trim()
    // merge-base --is-ancestor：exit 0 无输出（''）= 祖先；exit 1 → gitQuiet null
    if (gitQuiet(cwd, ['merge-base', '--is-ancestor', _rh, 'HEAD']) === null) {
      return { status: 'fail', reason: `reopen 轮次锚 ${_rh.slice(0, 8)} 不再是 HEAD 祖先（历史被改写），不降级到更早基线` }
    }
    return { status: 'ok', base: _rh, kind: 'reopenHead' }
  }
  try {
    const { WorktreeManager } = await import('../worktree.js')
    const _meta = new WorktreeManager({ cwd }).getMeta(changeName)
    const _base = String(_meta?.baselineCommit || _meta?.baseHash || '').trim()
    if (_base && gitQuiet(cwd, ['rev-parse', '--verify', '-q', `${_base}^{commit}`])) return { status: 'ok', base: _base, kind: 'worktree-meta' }
  } catch { /* meta 不可读 → 退 flow-state */ }
  try {
    const _st = readFileSync(join(specBase, 'changes', changeName, 'flow-state.yaml'), 'utf8')
    const _m = /^baseline_commit:\s*(\S+)/m.exec(_st)
    if (_m && gitQuiet(cwd, ['rev-parse', '--verify', '-q', `${_m[1]}^{commit}`])) return { status: 'ok', base: _m[1], kind: 'flow-state' }
  } catch { /* 无 flow-state → 无锚 */ }
  return { status: 'fail', reason: '无窗口锚（无 worktree meta 基线、无 flow-state baseline_commit）' }
}

/**
 * execute --done 的 full-autopilot 代勾（独立函数供测试直驱；completeStep execute 分支调用）。
 *
 * 实现事实锚（坑 wt-commit-auto-tick-unimplemented-tasks，2026-10-15 消费仓两次实证：原按
 * %B 提交全文提 token——task-01 提交正文提及 task-02/03/04 即全被误勾，批量完成判定与续跑
 * 跳过双失真）。
 *
 * 归属与配对核验（2026-12-15-autotick-change-attribution，delivery-boundary-review D-013@v1：
 * A 包提交 72e75804/5d6001ff 因同号 task × allowed_paths 交叠误勾 B 包 task-02/03）。原实现扫
 * 最近 20 笔、只凭 subject token × 文件交叠——不核验提交属于哪个变更、token 属于哪个变更，且把
 * 多笔提交的文件集合并后与卡面交叠（跨提交拼凑）。现三层核验，缺一不勾：
 *   ① 窗口锚（resolveAutoTickWindowAnchor）：基线锚 base..HEAD，已 reopen 锚失效停止不降级；
 *   ② 提交级归属（partitionCommitsByOwnership）：只认 own——括号内变更名精确等于本变更，或无名
 *      task 提交触及本变更目录；foreign/ambiguous 不计并点名（代勾面 fail-closed，D-001@v1）；
 *   ③ 任务级配对 × 实现事实锚（pairTaskTokensToChange，同一笔提交）：括号段内「变更名 ∧ token」
 *      配对（无名段须单目录触及；散文段外 token 不计，D-002@v1）× 该笔提交触及文件与卡面
 *      allowed_paths 交叠（无卡面退化仅配对 token）。不跨提交拼凑。
 * fail-soft（异常零行为）。
 * @param {{ changeName: string, cwd: string, specBase: string, platformOpts?: object, progress?: object|null }} opts
 *   progress：进度库对象（读 execute stageData 的 revision/reopenHead）；缺省按未 reopen 处理。
 * @returns {Promise<{ticked:number, skippedNoAnchor:number, skippedForeign:number, skippedAmbiguous:number, skippedUnpaired:number, noWindowAnchor:boolean, windowBase:string|null}>}
 */
export async function autoTickTasksFromCommitSubjects({ changeName, cwd, specBase, platformOpts = {}, progress = null }) {
  const _empty = { ticked: 0, skippedNoAnchor: 0, skippedForeign: 0, skippedAmbiguous: 0, skippedUnpaired: 0, noWindowAnchor: false, windowBase: null }
  try {
    const _tasksMdPath = join(specBase, 'changes', changeName, 'tasks.md')
    if (!existsSync(_tasksMdPath)) return _empty
    // ① 窗口锚
    const _anchor = await resolveAutoTickWindowAnchor({ cwd, changeName, specBase, progress })
    if (_anchor.status !== 'ok') {
      console.log(`ℹ️ [自动勾选] ${_anchor.reason}——不扫描提交、不代勾；完成时请人工核对勾选（sillyspec task tick --change ${changeName} --task <task-NN>）`)
      return { ..._empty, noWindowAnchor: true }
    }
    const { COMMIT_LOG_ARGS, parseCommitLog, partitionCommitsByOwnership, changesDirPrefixFor, commitHasTaskToken, formatCommitForDiag } = await import('../foreign-declared.js')
    const { pairTaskTokensToChange } = await import('../sentinel-assertions.js')
    const _log = gitQuiet(cwd, [...COMMIT_LOG_ARGS, `${_anchor.base}..HEAD`], { trim: false })
    if (!_log) return { ..._empty, windowBase: _anchor.base } // 窗口零提交 / git 不可用
    const _commits = parseCommitLog(_log)
    if (_commits.length === 0) return { ..._empty, windowBase: _anchor.base }
    // ② 提交级归属：只认 own；他变更 / 归属不明点名留痕（formatCommitForDiag 保留尾部变更名段）
    const _prefix = changesDirPrefixFor(cwd, specBase)
    const { own, foreign, ambiguous } = partitionCommitsByOwnership(_commits, changeName, _prefix)
    const _fmt = formatCommitForDiag
    const _foreignTok = foreign.filter(commitHasTaskToken)
    const _ambiguousTok = ambiguous.filter(commitHasTaskToken)
    if (_foreignTok.length > 0) console.log(`ℹ️ [自动勾选] ${_foreignTok.length} 笔带 task token 的提交归属其他变更，不计入证据：${_foreignTok.map(_fmt).join('；')}`)
    if (_ambiguousTok.length > 0) console.log(`ℹ️ [自动勾选] ${_ambiguousTok.length} 笔带 task token 的提交归属不明（未写变更名且未触及变更目录），不代勾——解锁：提交标题带变更名 (<${changeName} task-NN>)：${_ambiguousTok.map(_fmt).join('；')}`)
    const _result = { ..._empty, skippedForeign: _foreignTok.length, skippedAmbiguous: _ambiguousTok.length, windowBase: _anchor.base }
    if (own.length === 0) return _result
    // ③ 任务级配对 + 实现事实锚（同一笔提交判定，禁止跨提交拼凑文件集）
    // 任务卡 allowed_paths 索引（卡面读取失败 → 无卡面口径：仅配对 token）
    const _allowedByTask = new Map()
    let _pathMatches = null
    try {
      const { parseAllowedPaths } = await import('../stages/plan-postcheck.js')
      ;({ pathMatches: _pathMatches } = await import('../change-list.js'))
      const _tasksDir = join(specBase, 'changes', changeName, 'tasks')
      const _seen = new Set()
      for (const c of own) {
        for (const nn of pairTaskTokensToChange(c, changeName, _prefix)) {
          if (_seen.has(nn)) continue
          _seen.add(nn)
          const _cardPath = join(_tasksDir, `${nn}.md`)
          if (existsSync(_cardPath)) {
            const _paths = parseAllowedPaths(readFileSync(_cardPath, 'utf8'))
              .map(p => String(p).replace(/^NEW:\s*/, '').trim()).filter(Boolean)
            if (_paths.length > 0) _allowedByTask.set(nn, _paths)
          }
        }
      }
    } catch { /* 卡面读取失败 → 无锚退化为仅配对 token（与无卡面同口径） */ }
    const _tickable = new Map() // nn → 首笔满足者短 sha
    const _noAnchor = new Set()
    let _unpaired = 0
    for (const c of own) {
      const _toks = pairTaskTokensToChange(c, changeName, _prefix)
      if (_toks.size === 0) { if (commitHasTaskToken(c)) _unpaired++; continue }
      for (const nn of _toks) {
        if (_tickable.has(nn)) continue
        const _allowed = _allowedByTask.get(nn)
        if (_allowed && _pathMatches && !c.files.some(f => _allowed.some(p => _pathMatches(f, p)))) { _noAnchor.add(nn); continue }
        _tickable.set(nn, String(c.sha || '').slice(0, 8))
        _noAnchor.delete(nn)
      }
    }
    // 翻格复用 task tick 命令的生产解析器 tickTasksMd（2026-12-15-autotick-task-identity-hardening FR-03）：
    // 只按 checkbox 后紧邻的正式任务 ID 定位（`] task-NN:` 精确、围栏感知、行内只动 checkbox 字符、CRLF
    // 保留、已勾幂等 already）——此前「行内任意位置含 task-NN」正则会把描述引用其他任务的行勾错
    // （实证：`- [ ] task-01: see task-02: followup` 被 task-02 的证据勾成 task-01）。两入口同源不再各维护正则。
    let _md = readFileSync(_tasksMdPath, 'utf8')
    let _ticked = 0
    const { tickTasksMd } = await import('../task-tick.js')
    for (const nn of _tickable.keys()) {
      const _r = tickTasksMd({ tasksMd: _md, taskId: nn })
      if (_r.kind === 'ticked') { _md = _r.tasksMd; _ticked++ }
    }
    if (_ticked > 0) {
      const { writeAtomicSync } = await import('../fs-atomic.js')
      writeAtomicSync(_tasksMdPath, _md)
      const _shas = [...new Set(_tickable.values())].slice(0, 3).join('/')
      console.log(`✅ [自动勾选] ${_ticked} 个任务有实现证据（本变更配对提交 ${_shas}${_allowedByTask.size > 0 ? ' × allowed_paths 交叠' : ''}）但未勾——已机器代勾（full-autopilot-parity）`)
    }
    if (_noAnchor.size > 0) console.log(`ℹ️ [自动勾选] ${_noAnchor.size} 个 task 号有本变更配对提交但触及面与 allowed_paths 零交叠——不代勾（无实现事实锚），完成时请人工核对勾选：${[..._noAnchor].join('、')}`)
    if (_unpaired > 0) console.log(`ℹ️ [自动勾选] ${_unpaired} 笔本变更提交带 task token 但未与变更名配对（段外/多名段）——不代勾；解锁：提交标题带变更名 (<${changeName} task-NN>)`)
    return { ..._result, ticked: _ticked, skippedNoAnchor: _noAnchor.size, skippedUnpaired: _unpaired }
  } catch { /* auto-tick fail-soft */ }
  return _empty
}

export async function autoCheckPlanFromReviews({ stageName, changeName, cwd, platformOpts }) {
  if (stageName !== 'execute' || !changeName) {
    return { autoChecked: false, checkedCount: 0, skippedCount: 0 }
  }
  try {
    // 勾选写入目标漂移锚定（坑 autocheck-worktree-tasks-lost，2026-08-23 实证：agent 在
    // worktree 内跑 execute --done 且 drift 守卫未拦（非平台模式+无 specDriftAnchor 透传的
    // 直调路径）时，tasks.md 勾选写进 worktree 的 .sillyspec/changes/ 副本——worktree 被
    // cleanup 整目录删除后勾选丢失，主仓 tasks.md 停在未勾态需手动补。runtimeRoot 已走
    // resolveRuntimeRoot（drift-aware），changeDir 同步对齐：specDriftAnchor > specRoot > cwd。
    const specBaseLc = platformOpts?.specDriftAnchor || platformOpts?.specRoot || join(cwd, '.sillyspec')
    const changeDir = join(specBaseLc, 'changes', changeName)
    // 2026-08-20-task-truth-unify D-001@v1：勾选写入目标从 plan.md 迁 tasks.md（任务唯一真相；
    // plan.md Wave 引用行无 checkbox，无处可勾）。tasks.md 存在性作前置。
    const tasksMdPath = join(changeDir, 'tasks.md')
    const runtimeRoot = resolveRuntimeRoot(platformOpts, specBaseLc)
    const runIdFile = runtimeStatePath(runtimeRoot, `current-execute-run-id-${changeName}`)
    if (!existsSync(tasksMdPath) || !existsSync(runIdFile)) {
      return { autoChecked: false, checkedCount: 0, skippedCount: 0 }
    }
    const c = readFileSync(runIdFile, 'utf8').trim()
    const { readReview, isValidExecuteRunId } = await import('../task-review.js')
    // marker 是 agent 可写内容：格式校验防注入/穿越，非法视为缺失（跳过 autoCheck，不误勾）
    if (c && !isValidExecuteRunId(c)) {
      console.warn(`⚠️ execute run marker 内容非法（期望 exec-YYYY-MM-DD-HHMMSS，实得 ${JSON.stringify(c.slice(0, 60))}），跳过 review 自动勾选`)
      return { autoChecked: false, checkedCount: 0, skippedCount: 0 }
    }
    const executeRunId = c

    // W2 task-04 FR-03：构造 ctx 供草稿零 diff 守卫用（与 task-review.js generateTaskReviewDrafts 同源）
    const ctx = prefetchDiffFileSet(await buildDraftContext(cwd, changeName))

    // tasks.md 是 agent 与 CLI 都会写的共享文件（agent 勾 checkbox、此处 autoCheck 也勾选）。
    // 读-改-写必须整体持锁（withFileLock 串行化多进程），否则并发 execute --done / 手动勾选互相覆盖
    // （后到者覆盖先到者）；写入用 writeAtomicSync（tmp+rename 原子），防 Windows 整文件覆盖被读半截
    // （fs-atomic.js 头注明的 reader-writer 竞态坑）。锁文件放 changeDir，与 QUICKLOG 同机制。
    const lockPath = join(changeDir, '.tasks.md.lock')
    return await withFileLock(lockPath, async () => {
      const tasksContent = readFileSync(tasksMdPath, 'utf8')
      let checkedCount = 0
      let skippedCount = 0
      const updated = tasksContent.replace(/^(\s*[-*]\s*\[)\s(\]\s*task-\d+)/gim, (match, p1, p2) => {
        const taskNum = match.match(/task-(\d+)/)[1].padStart(2, '0')
        const reviewPath = join(runtimeRoot, 'execute-runs', executeRunId, 'tasks', `task-${taskNum}`, 'review.json')
        const r = readReview(reviewPath)
        // 变更归属校验（坑 execute-runs-orphan-review-false-check 建议②）：review 带 change
        // 戳且与当前变更不符 → 拒用（跨变更遗物/复用 runId 混入在字段面不可认领）；存量件无
        // 字段 → 放行（向后兼容）。主防线仍是上方 runId 锚定（marker 缺失 fail-closed +
        // reviewPath 恒含 runId 段，顶层遗物结构性不可达），此为纵深防御。
        if (r?.ok && typeof r.review?.change === 'string' && r.review.change !== changeName) {
          console.warn(`⚠️ review 归属校验拒用：task-${taskNum} 的 review.json change=${r.review.change} ≠ 当前变更 ${changeName}——不自动勾选`)
          skippedCount++
          return match
        }
        // 卡片读取延后到 verdict 可用之后（2026-09-11 审查性能包③）：review 缺失或 spec/quality
        // 已 fail 时 endToEnd 取值不影响 shouldAutoCheckTask 结果（恒 false），先读卡片是纯浪费
        // ——持 tasks 锁期间每 task 省一次 readFileSync。
        const verdictUsable = r?.ok
          && r.review?.specVerdict !== 'fail'
          && r.review?.qualityVerdict !== 'fail'
        const endToEnd = verdictUsable
          && isEndToEndTaskText(match + ' ' + readTaskCardText(changeDir, taskNum))
        if (shouldAutoCheckTask(r, endToEnd, ctx, changeName)) {
          checkedCount++
          return `${p1}x${p2}`   // 勾选
        }
        skippedCount++
        return match              // 不勾
      })
      if (checkedCount > 0) {
        writeAtomicSync(tasksMdPath, updated)
      }
      return { autoChecked: checkedCount > 0, checkedCount, skippedCount }
    })
  } catch (err) {
    console.warn(`⚠️ autoCheckPlanFromReviews 异常（跳过自动勾选）: ${err && err.message ? err.message : err}`);
    return { autoChecked: false, checkedCount: 0, skippedCount: 0 }
  }
}

/**
 * execute 批量完成检测：tasks.md 所有 task checkbox 已勾 + 代码客观核验非零变更 →
 * 把剩余 pending/in-progress step 一次性标 completed，使 completeStep 本次 --done 即进入阶段完成
 * 分支（而非逐次 +1）。治"3 Wave 全做完仍显示未开工、需重走 7 次 --done"。
 * 复用现成能力：readPlanCheckboxStatus（勾选状态，2026-08-20-task-truth-unify 起读 tasks.md）
 * + checkExecuteCodeEvidence（代码客观核验，与 doctor --align-execute-progress 同源，D-002/D-004）。
 * 仅在 stageName==='execute' && changeName 触发。
 *
 * W2 task-05 FR-04：全勾后逐 task 复核——review 缺失或草稿零 diff → 阻断批量，
 * 返回 blockedTasks 列表（task id 数组），调用方打印 reason。
 *
 * 安全门：注册表零 checkbox / 未全勾 / 代码零变更（unchanged）均不批量——信任声明但用代码核验兜底。
 * @returns {Promise<{batched:boolean, aligned:number, reason?:string, blockedTasks?:string[]}>}
 */
export async function detectExecuteBatchFinish({ pm, stageName, changeName, cwd, specBase, platformOpts, steps }) {  if (stageName !== 'execute' || !changeName) return { batched: false, aligned: 0 }
  try {
    const changeDir = join(specBase, 'changes', changeName)
    const { total: planTotal, checked: planChecked } = pm.readPlanCheckboxStatus(changeDir)
    if (planTotal === 0) return { batched: false, aligned: 0, reason: 'tasks.md 无 task checkbox' }
    if (planChecked < planTotal) {
      return { batched: false, aligned: 0, reason: `tasks.md 未全勾（${planChecked}/${planTotal}）` }
    }
    // 全勾 → 代码客观核验（防手动勾伪造导致空完成）
    const { checkExecuteCodeEvidence } = await import('../stage-contract.js')
    const evidence = checkExecuteCodeEvidence(cwd, changeName)
    if (evidence.status === 'unchanged') {
      return { batched: false, aligned: 0, reason: `代码零变更（${evidence.detail}）` }
    }

    // W2 task-05 FR-04：逐 task 复核（草稿零 diff 守卫——批量层）
    // 读取 tasks.md 提取已勾 task id 列表（正则 `- [x] task-NN`；勾选唯一落点 tasks.md）
    const tasksMdPath = join(changeDir, 'tasks.md')
    const tasksContent = readFileSync(tasksMdPath, 'utf8')
    const taskCheckboxRegex = /-\s\[x\]\s+task-(\d+)/gi
    const taskMatches = [...tasksContent.matchAll(taskCheckboxRegex)]
    const taskIds = taskMatches.map(m => `task-${m[1].padStart(2, '0')}`)

    if (taskIds.length === 0) {
      return { batched: false, aligned: 0, reason: 'tasks.md 无已勾 task checkbox' }
    }

    // 构造 ctx 供草稿零 diff 校验用（与 task-04 同源）
    const ctx = prefetchDiffFileSet(await buildDraftContext(cwd, changeName))
    // runtimeRoot 走 platformOpts 感知解析（与 autoCheckPlanFromReviews 同口径）：
    // 平台模式 runtimeRoot / worktree 漂移 specDriftAnchor 不透传时 marker 恒读不到
    // → 每个 task 进 blockedTasks → 批量完成静默失效
    const runtimeRoot = resolveRuntimeRoot(platformOpts, specBase)
    const runIdFile = runtimeStatePath(runtimeRoot, `current-execute-run-id-${changeName}`)
    // ── 缺席草稿自动补齐（坑 task-review-retired-archive-mismatch，2026-10-15 归档门口实证）──
    // Task Review 层退役（2026-09-26）后 execute 批量完成不再产 per-task review.json，但本函数
    // 下方复核循环与 archive step2 完成度判定（真相源=review.json verdict）仍以它在场为前提——
    // 正常走完完整流程的变更到归档门口必然全量「review.json 缺失」。退役时 generateTaskReviewDrafts
    // 只摘了调用点（函数本体与 backfill-reviews 手动通道都在）：此处对缺失面重新接线——机械
    // 幂等（已存在不覆盖人工/子代理 verdict），失败 fail-open 不阻断批量（最坏退回修复前形态，
    // 下方复核循环照旧拦）。挂在 runId marker 读取之前：run 缺失时生成器建 run + 写 marker，
    // 下方循环一次读盘即见。
    try {
      const { generateTaskReviewDrafts } = await import('../task-review.js')
      const draftOut = await generateTaskReviewDrafts({ changeName, cwd, platformOpts })
      if (draftOut && draftOut.generated > 0) {
        console.log(`📝 [批量完成前置] 自动补 ${draftOut.generated} 份 per-task review 草稿（机械幂等；archive 完成度真相源在场——草稿 verdict=cannot_verify 仍由 verify 兑证/人工复核升级，summarizeTaskCompletion 单列可见）`)
      }
    } catch (e) {
      console.warn(`⚠️ per-task 草稿自动补齐异常（fail-open，批量完成继续走既有复核循环）: ${(e && e.message) || e}`)
    }
    const blockedTasks = []
    const { readReview, isValidExecuteRunId } = await import('../task-review.js')
    // runId marker 对全部 task 恒定：循环外一次读盘（原实现逐 task 重复 readFileSync 同一文件）
    let executeRunId = null
    try {
      const c = readFileSync(runIdFile, 'utf8').trim()
      if (c && isValidExecuteRunId(c)) executeRunId = c
    } catch {}

    for (const taskId of taskIds) {
      let review = null
      if (!executeRunId) {
        blockedTasks.push(taskId)
        continue
      }
      try {
        const reviewPath = join(runtimeRoot, 'execute-runs', executeRunId, 'tasks', taskId, 'review.json')
        const r = readReview(reviewPath)
        if (!r?.ok) {
          blockedTasks.push(taskId)
          continue
        }
        review = r.review
      } catch {
        blockedTasks.push(taskId)
        continue
      }

      // review 存在：判定是否为自动草稿且零 diff
      // （ql-20260915-001 修复②：显式 CLI 写入（writeTaskReview 通道）按非草稿处理——不阻断
      // 批量，与勾选层 shouldAutoCheckTask 同口径；agent 已显式给 verdict 的 review 不该因
      // notes 字面残留 'auto-generated draft' 被当草稿拦截）
      if (!isExplicitReviewWrite(review) && review?.reviewerNotes && review.reviewerNotes.includes('auto-generated draft')) {
        const changedFiles = review.changedFiles || []
        // 草稿且 changedFiles 为空 → 阻断
        if (changedFiles.length === 0) {
          blockedTasks.push(taskId)
          continue
        }
        // 草稿且有 changedFiles → 实测 diff 校验（ctx 与 task-04 同源；优先用预取全量集，
        // 免去每 task 一次 spawn——与 shouldAutoCheckTask 同口径）
        if (ctx && ctx.gitDir && ctx.base && ctx.head) {
          try {
            let hit = null
            if (ctx.diffFileSet) {
              hit = changedFiles.filter(f => ctx.diffFileSet.has(f))
            } else {
              const diffResult = gitQuiet(ctx.gitDir, ['diff', '--name-only', `${ctx.base}..${ctx.head}`, '--', ...changedFiles], { trim: true })
              hit = diffResult && diffResult.trim() !== '' ? changedFiles : []
            }
            if (hit.length === 0) {
              blockedTasks.push(taskId)
            }
          } catch (e) {
            // diff 校验失败保守处理：阻断（避免误批量）
            blockedTasks.push(taskId)
          }
        }
      }
    }

    // blockedTasks 非空 → 阻断批量
    if (blockedTasks.length > 0) {
      const reason = `以下 task 复核未过（review 缺失或草稿零 diff）：${blockedTasks.join(', ')}`
      console.warn(`⚠️ 批量完成被阻断：${reason}`)
      return { batched: false, aligned: 0, reason, blockedTasks }
    }

    // 全部复核通过 → 批量标 completed
    const now = new Date().toLocaleString('zh-CN', { hour12: false })
    let aligned = 0
    for (const step of steps) {
      if (step.status === 'pending' || step.status === 'in-progress') {
        step.status = 'completed'
        step.completedAt = now
        // 乐观预标戳：这是本次 --done 的批量乐观标记而非逐步验证的完成。任一收尾 gate 失败时
        // rollbackStageCompletion 据此一并回滚（坑 execute-batch-rollback-half-state：只回滚
        // currentIdx 会落库「步骤 11 pending + 12-16 completed」半套状态）。内存字段，_write 只写
        // 固定列不落库。
        step._batchAligned = true
        aligned++
      }
    }
    return { batched: true, aligned }
  } catch (e) {
    // 异常 fail-open：不批量，reason 带错误信息
    return { batched: false, aligned: 0, reason: `批量完成检测异常：${e && e.message ? e.message : e}` }
  }
}

function formatWaitHistory(step) {
  const answers = Array.isArray(step.waitAnswers) ? step.waitAnswers : []
  if (answers.length === 0) return null
  let text = `本步骤历史用户回答（共 ${answers.length} 轮）：\n`
  for (const item of answers) {
    text += `\n${item.round}. ${item.answer}`
    if (item.question) {
      text += `\n   对应问题/摘要：${item.question}`
    }
  }
  const maxRounds = step.maxWaitRounds || null
  if (maxRounds && answers.length >= maxRounds) {
    text += `\n\n已达到 maxWaitRounds=${maxRounds}。请基于以上回答总结需求；除非仍有阻塞问题，否则完成本步骤并进入方案讨论。`
  } else {
    text += `\n\n请判断信息是否足够：如果足够，完成本步骤；如果仍缺关键约束，再提出一个问题并 --wait。`
  }
  return text
}

export async function waitStep(pm, progress, stageName, cwd, outputText, waitReason, waitOptions, options = {}) {
  const { changeName, nonInteractive = false, platformOpts = {}, inheritFrom = null } = options
  const specBase = platformOpts.specRoot || join(cwd, '.sillyspec')
  const stageData = progress.stages[stageName]

  if (!stageData || !stageData.steps) {
    console.error(`❌ 阶段 ${stageName} 未初始化`)
    process.exit(1)
  }

  // 查找下一个 pending / in-progress / blocked 的步骤（blocked 同为当前步——与 completeStep
  // 的 findIndex 口径对齐，否则 blocked 后 --wait 落到其后第一个 pending 步上错步记账）
  const currentIdx = stageData.steps.findIndex(s => s.status === 'pending' || s.status === 'in-progress' || s.status === 'blocked')
  if (currentIdx === -1) {
    console.error(`没有可以等待的步骤（阶段 ${stageName} 已无 pending/in-progress/blocked 步骤）。当前阶段状态：${stageData?.status ?? '未知'}。用 \`sillyspec run ${stageName} --status\` 查看进度，或 \`sillyspec progress show\` 看全局下一步。`)
    process.exit(1)
  }

  // 前置检查：不允许已有 waiting 步骤时再 --wait
  const existingWaitingIdx = stageData.steps.findIndex(s => s.status === 'waiting')
  if (existingWaitingIdx !== -1) {
    const ws = stageData.steps[existingWaitingIdx]
    console.error(`❌ 已有步骤处于等待状态：Step ${existingWaitingIdx + 1} "${ws.name}"`)
    console.error(`   请先 --continue 或 --reset 该步骤，再开始新的 --wait`)
    process.exit(1)
  }

  // maxWaitRounds 硬上限：达到后拒绝继续 --wait
  const currentStep = stageData.steps[currentIdx]
  const defSteps = await getStageStepsAutoAware(stageName, cwd, progress, platformOpts?.specRoot || null, changeName)
  const stepDef = defSteps?.[currentIdx] || {}
  const maxWaitRounds = currentStep.maxWaitRounds ?? stepDef.maxWaitRounds
  const currentWaitRound = currentStep.waitRound || 0
  if (maxWaitRounds && currentWaitRound >= maxWaitRounds) {
    console.error(`❌ Step "${currentStep.name}" 已达到最大等待轮次（maxWaitRounds=${maxWaitRounds}）`) 
    console.error(`   请基于已有回答完成本步骤：`)
    console.error(`   sillyspec run ${stageName} --done${changeName ? ` --change ${changeName}` : ''} --output "需求理解摘要"`)
    process.exit(1)
  }

  // 非交互模式下拒绝等待
  if (nonInteractive) {
    console.error(`❌ Human decision required in non-interactive mode.`)
    console.error(`   Reason: ${waitReason || '(unknown)'}`)
    if (waitOptions) console.error(`   Options: ${formatWaitOptions(waitOptions)}`)
    console.error(`   Fix: rerun with --interactive or provide decision via sillyspec run ${stageName} --continue --answer "..."`)
    process.exit(2)
  }

  // ── 交付边界专属确认挂起（task-03 / FR-02 / D-002@v2）：首次检测到需确认的拆分/取舍提案 → ──
  // 持边界短锁写 pendingQuestion(stageName, stepName) 并把等待原因/选项换成受控确认形态（approve token 绑定
  // questionId/revision/digest8）；无提案/单目标 → 零写盘零干预。legacy_master_conflict/结构非法 → fail-closed。
  let deliveryQuestion = null, deliveryAssessment = null
  if (DELIVERY_STAGES.has(stageName) && changeName) {
    try {
      const _dqSpecBase = platformOpts?.specRoot || platformOpts?.specDriftAnchor || specBase // 账本/提案在主仓 changes/（worktree 漂移锚定口径）
      const _dq = await ensureDeliveryPendingQuestion({ stageName, stepName: currentStep.name, changeName, specBase: _dqSpecBase, cwd, factsContext: platformOpts?._factsContext || null })
      deliveryAssessment = _dq && _dq.assessment
      deliveryQuestion = _dq && _dq.question && _dq.question.stageName === stageName && _dq.question.stepName === currentStep.name ? _dq.question : null
    } catch (e) { failClosedDelivery(e, '交付边界专属确认挂起') }
  }
  if (deliveryQuestion) {
    const cls = deliveryAssessment ? `；能力事实：可用仓 ${deliveryAssessment.availableRepos.length}、受阻仓 ${deliveryAssessment.blockedRegisteredRepos.length}、未知 ${deliveryAssessment.unknownFacts.length}（未知不等于工具不支持）` : ''
    waitReason = `交付边界专属确认（${deliveryQuestion.kind} r${deliveryQuestion.revision}，摘要 ${String(deliveryQuestion.digest).slice(0, 8)}）${waitReason ? '——' + waitReason : ''}`
    const _opts = deliveryControlledOptions(deliveryQuestion)
    waitOptions = JSON.stringify(_opts) // waitStep 既有形态：JSON 数组文本或逗号串
    console.log(`📋 交付边界专属确认已挂起：${deliveryQuestion.questionId}（${deliveryQuestion.kind}）r${deliveryQuestion.revision}${cls}`)
    console.log(`   受控选项（普通「继续/确认」不授权）：${_opts.join(' ｜ ')}`)
    console.log(`   ⚠ 裁决须真实用户回复（D-024）：执行侧无真实回复证据（TTY 交互或平台确认凭证）时消费将被拒绝——请向用户原文转述本问题并等待回复，不得以需求原文推断、复读 token 或代填裁决`)
    if (deliveryQuestion.masterAlternativeShown === true) {
      const alt = renderMasterAlternative({ masterAlternative: { viable: true, summary: deliveryQuestion.masterAlternativeSummary } })
      if (alt) console.log(alt)
    }
    console.log(`   消费：sillyspec run ${stageName} --continue --answer "<裁决>"${changeName ? ` --change ${changeName}` : ''}`)
  }

  const now = new Date().toLocaleString('zh-CN', { hour12: false })
  stageData.steps[currentIdx].status = 'waiting'
  stageData.steps[currentIdx].waitedAt = now
  if (outputText) {
    const MAX_OUTPUT = 200
    stageData.steps[currentIdx].output = outputText.length > MAX_OUTPUT
      ? outputText.slice(0, MAX_OUTPUT) + '…' : outputText
  }
  if (waitReason) stageData.steps[currentIdx].waitReason = waitReason
  if (waitOptions) {
    // 统一存为 JSON 数组
    try {
      const parsed = JSON.parse(waitOptions)
      if (Array.isArray(parsed)) {
        stageData.steps[currentIdx].waitOptions = JSON.stringify(parsed)
      } else {
        stageData.steps[currentIdx].waitOptions = JSON.stringify(waitOptions.split(',').map(o => o.trim()))
      }
    } catch {
      stageData.steps[currentIdx].waitOptions = JSON.stringify(waitOptions.split(',').map(o => o.trim()))
    }
  }

  // ── wait 继承盖章（2026-09-18-preflight-slimming task-03 / D-003@v2 / FR-03）──
  // --wait --inherit-from <D-xxx@vN>：wait 记录（上方 waiting 字段）落成后，同命令追加盖章
  // 答案轮进 waitAnswers（照 continueStep 既有答案轮数据形态 {round, answer, question,
  // answeredAt}——协议通道不改结构，回放链照常回放），wait 语义从「等待用户」翻转为
  // 「已盖章待续跑」：清 waiting 标记字段 + 回 pending（照 continueStep 对 waiting 态的
  // 清理形态）。消费路径最小侵入：completeStep 的 waiting 前置守卫见无 waiting 步骤直过、
  // requiresWait 硬门见 waitAnswer 已置不阻断——后续普通 --done 不再要求 --answer。
  // 锚点存在性已由 command.js --wait 分发点 hasDecisionId fail-closed 校验（此处收到的
  // inheritFrom 必为 decisions.md 内真实存在的 ID），答案文本自带来源标注（R-04 可审计）。
  if (inheritFrom) {
    const step = stageData.steps[currentIdx]
    const prevOutput = step.output || ''
    const stampRound = (step.waitRound || 0) + 1
    const stampAnswer = `由 ${inheritFrom} 继承确认（CLI 盖章）`
    step.waitRound = stampRound
    step.waitAnswer = stampAnswer
    step.waitAnswers = Array.isArray(step.waitAnswers) ? step.waitAnswers : []
    step.waitAnswers.push({ round: stampRound, answer: stampAnswer, question: prevOutput || null, answeredAt: now })
    step.maxWaitRounds = stepDef.maxWaitRounds ?? step.maxWaitRounds
    step.output = prevOutput ? `${prevOutput} | ${stampAnswer}` : stampAnswer
    delete step.waitReason
    delete step.waitOptions
    delete step.waitedAt
    step.status = 'pending'
    step.completedAt = null
  }

  progress.lastActive = now
  pm._write(cwd, progress, changeName)
  triggerSync(cwd, changeName, platformOpts, { completion: true })

  // 盖章路径的收尾提示独立分叉：wait 已在记录态完成（非等待用户），提示 --done 直接收尾；
  // 无 --inherit-from 路径输出与现状逐字节一致（兼容红线）。
  if (inheritFrom) {
    console.log(`✅ Step ${currentIdx + 1}/${stageData.steps.length} wait 已由决策继承盖章：${stageData.steps[currentIdx].name}`)
    console.log(`   盖章轮：由 ${inheritFrom} 继承确认（CLI 盖章）——wait 已完成记录，本步回到待执行`)
    console.log(`   后续 --done 不再要求 --answer，直接收尾：sillyspec run ${stageName} --done${changeName ? ` --change ${changeName}` : ''} --output "你的摘要"`)
    return
  }

  // ── --wait --json（2026-10-21-protocol-tax task-04 / FR-04）──
  // stdout 输出唯一一个可 JSON.parse 的对象（问询+选项结构化，agent 直连 ask_user_question，
  // 免解析长文本）；退出码与文本模式一致（成功 0）。仅非盖章路径——--inherit-from 保持文本契约
  //（盖章路径无问询语义，JSON 化无对象可给）。
  if (options.waitJson && !inheritFrom) {
    let waitOptionList = []
    try {
      const raw = stageData.steps[currentIdx].waitOptions
      if (raw) waitOptionList = JSON.parse(raw)
    } catch { /* 解析失败按无选项处理——JSON 面宁缺勿错 */ }
    const waitResume = `sillyspec run ${stageName} --continue --answer "你的选择"${changeName ? ` --change ${changeName}` : ''}`
    console.log(JSON.stringify({
      ok: true,
      command: 'wait',
      change: changeName || null,
      stage: stageName,
      step: currentIdx + 1,
      stepName: stageData.steps[currentIdx].name,
      question: outputText || waitReason || null,
      reason: waitReason || null,
      options: (Array.isArray(waitOptionList) ? waitOptionList : []).map((o) => ({ label: String(o), description: '' })),
      resumeCommand: waitResume,
      // CliResult 加法字段（2026-12-24-agent-blackbox-contract task-02）：暂停场景 status=paused、
      // 恢复命令与下一步同源（旧 resumeCommand 原位保留）；required_reads 指向变更目录 tasks.md
      status: 'paused',
      reason_code: 'user_decision_required',
      next_actions: [{ description: '回答挂起问题后继续', command: waitResume, requires_user: true }],
      resume_command: waitResume,
      required_reads: changeName ? [join(specBase, 'changes', changeName, 'tasks.md')] : [],
      requires_user: true,
    }))
    return
  }

  console.log(`⏸️  Step ${currentIdx + 1}/${stageData.steps.length} 已暂停等待：${stageData.steps[currentIdx].name}`)
  if (waitReason) console.log(`   原因：${waitReason}`)
  if (waitOptions) console.log(`   选项：${formatWaitOptions(waitOptions)}`)
  console.log(`   继续时执行：sillyspec run ${stageName} --continue --answer "你的选择"${changeName ? ` --change ${changeName}` : ''}`)
  // requiresWait 语义前置（坑 archive-step3-wait-answer-hint-late）：--continue --answer 只是中继回答，
  // 本步会回到待执行（回答后还需执行动作再 --done 收尾）；不想两段式可用 --done --answer 一步完成。
  // 提示落在标记 --wait 的此刻，而非等 agent 撞 --done 报错才知道。
  // conditionalWait（坑 archive-subconfirm-redundant 后 archive step3 降级软门）+ repeatableWait 的
  // --wait 同样回 pending（continueStep shouldReturnToCurrentStep），提示同样适用。
  if (stepDef.requiresWait === true || currentStep.requiresWait === true
    || stepDef.conditionalWait === true || currentStep.conditionalWait === true) {
    console.log(`   注：本步为需回执的等待步骤（requiresWait/conditionalWait）——--continue --answer 后本步回到待执行，完成动作后需再 --done 收尾`)
    console.log(`   或一步完成：sillyspec run ${stageName} --done --answer "你的选择"${changeName ? ` --change ${changeName}` : ''} --output "你的摘要"`)
  }
}

/**
 * --answers 批量回填键值解析（2026-10-21-protocol-tax task-04 / FR-04）。
 * 形态：k1=v1,k2=v2；值含逗号用引号 k="v,含逗号"（引号包裹段内逗号不切分，引号字符本身不保留）。
 * 纯函数：解析失败返回 null（调用方 exit 2）；空键/空值/无等号 token 均视为格式错。
 */
function parseAnswersSpec(spec) {
  const parts = []
  let cur = ''
  let inQuote = false
  for (const ch of String(spec)) {
    if (ch === '"') { inQuote = !inQuote; continue }
    if (ch === ',' && !inQuote) { parts.push(cur); cur = ''; continue }
    cur += ch
  }
  parts.push(cur)
  const pairs = []
  for (const p of parts) {
    const t = p.trim()
    const eq = t.indexOf('=')
    if (!t || eq <= 0) return null
    const key = t.slice(0, eq).trim()
    const value = t.slice(eq + 1).trim()
    if (!key || !value) return null
    pairs.push({ key, value })
  }
  return pairs.length > 0 ? pairs : null
}

export async function continueStep(pm, progress, stageName, cwd, answer, options = {}) {
  const { changeName, platformOpts = {}, fromStep, answersSpec = null } = options
  const specBase = platformOpts.specRoot || join(cwd, '.sillyspec')
  let _masterAppliedNewRevision = false
  // 2026-11-30-runtime-root-passthrough：同 _completeStepInner 口径
  const runtimeRoot = resolveRuntimeRoot(platformOpts || {}, specBase)
  const stageData = progress.stages[stageName]

  if (!stageData || !stageData.steps) {
    console.error(`❌ 阶段 ${stageName} 未初始化`)
    process.exit(1)
  }

  // --answers 格式错 fail-fast（先于幂等分支：格式错是用法错误，与等待态无关——
  // 幂等放行的是「合法调用但无等待对象」，不是「任何调用都吞」）
  if (answersSpec != null && parseAnswersSpec(answersSpec) == null) {
    console.error('❌ --answers 格式无法解析（期望 k1=v1,k2=v2 形态，值含逗号用引号 k="v,含逗号"）')
    process.exit(2) // 用法错 → exit 2
  }

  // 查找 waiting 的步骤
  const waitingSteps = stageData.steps.map((s, i) => ({ ...s, idx: i })).filter(s => s.status === 'waiting')
  // ── 幂等 no-op（2026-10-21-protocol-tax task-05 / FR-05）──
  // 无 waiting 步骤时 --continue 从 exit=1 报错改为 exit 0 + 指引行：会话考古（z1）实证
  // 4 次「无等待步骤」失败全部来自 agent 在两次 --wait 之间干活后的链式防御写法误撞——
  // 等待态不存在本身不是协议错误，失败化只迫使 agent 多一轮试错。答案不落盘（无对象可回填）。
  if (waitingSteps.length === 0) {
    console.log(`ℹ️ 当前无等待中的步骤，--continue 幂等跳过（${answersSpec != null ? '--answers 未回填任何答案' : '--answer 未落盘'}）。用 \`sillyspec run ${stageName} --status\` 查看进度，或 \`sillyspec progress show\` 看全局下一步。`)
    const firstActive = stageData.steps.findIndex(s => s.status === 'pending' || s.status === 'in-progress' || s.status === 'blocked')
    const firstPending = stageData.steps.findIndex(s => s.status === 'pending')
    return { stageCompleted: false, currentIdx: firstActive, nextPendingIdx: firstPending }
  }

  // 有 waiting 步骤时 answer 仍是必填（用法错 exit 2）——放在幂等分支之后：裸 --continue
  // 无等待对象时幂等放行（FR-05），有等待对象时缺答案照旧硬拦（回填语义不容空答案）。
  if (!answer && answersSpec == null) {
    console.error('❌ --continue 需要 --answer 参数（批量回填用 --answers k1=v1,k2=v2）')
    process.exit(2) // 用法错 → exit 2
  }

  // ── --answers 批量回填（2026-10-21-protocol-tax task-04 / FR-04）──
  // 一次调用回填多个 waiting 步骤：k=步骤名或 1-based 序号，值含逗号用引号 k="v,含逗号"。
  // 契约：全键命中才动状态——任一键未命中/重复命中同一 步骤，整单拒绝 exit 1 并列出可用键
  //（禁止部分回填：半程状态比一次可重试的失败更难收拾）。
  // 实现：校验通过后按序号升序逐个递归单答路径（--from-step <序号> + --answer），记录/回当前步
  // 语义/收尾 gate/回放全部复用单答实现——批路径不复制状态机逻辑。
  if (answersSpec != null) {
    const pairs = parseAnswersSpec(answersSpec)
    if (!pairs) {
      console.error('❌ --answers 格式无法解析（期望 k1=v1,k2=v2 形态，值含逗号用引号 k="v,含逗号"）')
      process.exit(2) // 用法错 → exit 2
    }
    if (answer) {
      console.error('❌ --answers 与 --answer 互斥（批量回填与单步回答是两条路径，不要同时给）')
      process.exit(2)
    }
    const targets = []
    const unmatched = []
    for (const { key, value } of pairs) {
      const idx = /^\d+$/.test(key)
        ? parseInt(key, 10) - 1
        : stageData.steps.findIndex(s => s.name === key)
      const step = idx >= 0 ? stageData.steps[idx] : null
      if (!step || step.status !== 'waiting' || targets.some(t => t.idx === idx)) unmatched.push(key)
      else targets.push({ idx, value })
    }
    if (unmatched.length > 0) {
      console.error(`❌ --answers 键未命中等待中的步骤：${unmatched.join('、')}——整单拒绝，未回填任何步骤。`)
      console.error(`   可用键（步骤名或 1-based 序号）：${waitingSteps.map(ws => `${ws.idx + 1}="${ws.name}"`).join('、')}`)
      process.exit(1)
    }
    console.log(`📦 --answers 批量回填开始：${targets.length} 个等待步骤（升序逐个回填）`)
    let lastResult = null
    for (const t of [...targets].sort((a, b) => a.idx - b.idx)) {
      lastResult = await continueStep(pm, progress, stageName, cwd, t.value, {
        ...options,
        answersSpec: null,
        fromStep: String(t.idx + 1),
      })
    }
    console.log(`📦 --answers 批量回填完成：${targets.length} 步`)
    return lastResult
  }

  // --from-step 支持在多个 waiting 时指定恢复哪一个（避免被迫 --reset 破坏性重置）。
  let currentIdx
  if (fromStep != null) {
    let targetIdx
    if (/^\d+$/.test(String(fromStep))) {
      targetIdx = parseInt(String(fromStep), 10) - 1 // 1-based → 0-based
    } else {
      targetIdx = stageData.steps.findIndex(s => s.name === fromStep)
    }
    const target = targetIdx >= 0 ? stageData.steps[targetIdx] : null
    if (!target || target.status !== 'waiting') {
      console.error(`❌ --from-step 指定的步骤「${fromStep}」不处于等待状态。当前 waiting：`)
      for (const ws of waitingSteps) console.error(`   Step ${ws.idx + 1}: ${ws.name}`)
      process.exit(1)
    }
    currentIdx = targetIdx
  } else if (waitingSteps.length > 1) {
    // 多 waiting 且未指定 fromStep：给出渐进出路（逐个 continue），而非只建议破坏性 reset。
    console.error(`❌ 检测到 ${waitingSteps.length} 个等待中的步骤，无法确定恢复目标：`)
    for (const ws of waitingSteps) {
      console.error(`   Step ${ws.idx + 1}: ${ws.name}${ws.waitReason ? `（${ws.waitReason}）` : ''}`)
    }
    console.error(`   出路（二选一）：`)
    console.error(`   ① 逐个恢复（推荐，非破坏性）：sillyspec run ${stageName} --continue --from-step <序号|名称> --answer "..."${changeName ? ` --change ${changeName}` : ''}，每次解一个 waiting，降到 1 个后即可不带 --from-step 继续`)
    console.error(`   ② 全部重来（破坏性、不可逆）：sillyspec run ${stageName} --reset${changeName ? ` --change ${changeName}` : ''}`)
    process.exit(1)
  } else {
    currentIdx = waitingSteps[0].idx
  }
  const defSteps = await getStageStepsAutoAware(stageName, cwd, progress, platformOpts?.specRoot || null, changeName)
  const currentStepDef = defSteps?.[currentIdx] || {}
  const currentStep = stageData.steps[currentIdx]
  // ── 交付边界专属确认拦截（路径③：--continue --answer；task-03 / D-002@v2）──
  // 首次检测到需确认提案 → 挂起 pendingQuestion 绑定本 waiting 步；命中绑定的回答经确定性裁决——
  // revise（普通「继续」/含条件修改）阻断不落盘答案；approve/reject_* 落账本后才继续写 waitAnswer。
  if (DELIVERY_STAGES.has(stageName) && answer && changeName) {
    try {
      const _dqSpecBase = platformOpts?.specRoot || platformOpts?.specDriftAnchor || specBase // 账本/提案在主仓 changes/（worktree 漂移锚定口径）
      const _hitRaw = await consumeDeliveryAnswer({ stageName, stepName: currentStep.name, changeName, specBase: _dqSpecBase, cwd, answer, factsContext: platformOpts?._factsContext || null })
      const _hRes = await handleMasterAfterAnswer({ stageName, hit: _hitRaw, changeName, specBase: _dqSpecBase, cwd })
      if (_hRes.masterAppliedNewRevision) _masterAppliedNewRevision = true
      if (_hRes.hit && _hRes.hit.blocked) process.exit(1)
    } catch (e) { failClosedDelivery(e, '交付边界专属确认') }
  }
  const isRepeatableWait = currentStepDef.repeatableWait === true || currentStep.repeatableWait === true
  const requiresWait = currentStepDef.requiresWait === true || currentStep.requiresWait === true
  // conditionalWait 并入「回当前步」（坑 continue-conditionalwait-premature-complete，2026-09-01
  // 实证）：waitStep 的提示对 requiresWait/conditionalWait 两类同文——「--continue --answer 后本步
  // 回到待执行，完成动作后需再 --done 收尾」，但此处谓词漏了 conditionalWait。审查计划
  // （conditionalWait、无 repeatableWait）被 --answer 直接收尾 completed，agent 手里已备好的
  // --done（本步真实产出摘要）随即落到下一步上：multi-agent-platform 2026-09-01-session-group-chat
  // plan 阶段 --continue 后 2 秒 --done 把「生成 TaskCard」假完成（08-31 两变更同形态 ×2），
  // 靠 --reopen --from-step 4 重做浪费一轮。对齐提示语义：conditionalWait 同样回 pending。
  const isConditionalWait = currentStepDef.conditionalWait === true || currentStep.conditionalWait === true
  const shouldReturnToCurrentStep = isRepeatableWait || requiresWait || isConditionalWait

  const now = new Date().toLocaleString('zh-CN', { hour12: false })
  const prevOutput = currentStep.output || ''
  const waitRound = (currentStep.waitRound || 0) + 1
  currentStep.waitRound = waitRound
  currentStep.waitAnswer = answer
  currentStep.waitAnswers = Array.isArray(currentStep.waitAnswers) ? currentStep.waitAnswers : []
  currentStep.waitAnswers.push({
    round: waitRound,
    answer,
    question: prevOutput || null,
    answeredAt: now,
  })
  currentStep.maxWaitRounds = currentStepDef.maxWaitRounds ?? currentStep.maxWaitRounds

  // 合并 waiting 信息到 output
  const waitInfo = currentStep.waitReason || ''
  if (waitInfo) {
    currentStep.output = prevOutput
      ? `${prevOutput} | 用户回答#${waitRound}：${answer}`
      : `用户回答#${waitRound}：${answer}`
  }

  // 清除等待状态
  delete currentStep.waitReason
  delete currentStep.waitOptions
  delete currentStep.waitedAt

  if (shouldReturnToCurrentStep) {
    currentStep.status = 'pending'
    currentStep.completedAt = null
  } else {
    currentStep.status = 'completed'
    currentStep.completedAt = now
  }

  progress.lastActive = now
  pm._write(cwd, progress, changeName)
  triggerSync(cwd, changeName, platformOpts, { completion: true })
  // wait 解除持久化点（含 repeatable 多轮）同样刷新 change title——多轮确认期间 design.md 已存在
  refreshChangeTitleFromArtifacts(pm, cwd, specBase, changeName)

  console.log(`✅ Step ${currentIdx + 1}/${stageData.steps.length} 已继续：${currentStep.name}`)
  console.log(`   回答：${answer}`)

  // Append to user-inputs.md
  const inputsPath = join(runtimeRoot, 'user-inputs.md')
  const entry = `\n## ${now} | ${changeName || '?'} | ${stageName}: ${currentStep.name} [CONTINUED]\n- 回答：${answer}\n`
  try {
    appendFileSync(inputsPath, entry)
  } catch (e) {
    console.warn('⚠️ user-inputs.md 追加失败（不阻断）:', e.message)
  }

  // shouldReturnToCurrentStep: 回到当前步骤继续执行（repeatable=多轮探索，requiresWait/conditionalWait=确认后执行动作）
  if (shouldReturnToCurrentStep) {
    console.log(`\n🔁 Step ${currentIdx + 1}/${stageData.steps.length} 已收到用户输入，回到当前步骤继续执行。`)
    if (isRepeatableWait) {
      console.log(`   已收集回答轮次：${waitRound}${currentStep.maxWaitRounds ? `/${currentStep.maxWaitRounds}` : ''}`)
    }
    if (defSteps && defSteps[currentIdx]) {
      console.log('')
      await outputStep(
        stageName,
        currentIdx,
        defSteps,
        cwd,
        changeName,
        progress.project || null,
        platformOpts,
        formatWaitHistory(currentStep),
        // 跨会话 --continue（新会话直接带回答恢复 waiting 步）时，其他步骤的历史回答同样要回放
        collectStageWaitHistory(progress, stageName)
      )
    }
    return { stageCompleted: false, currentIdx, nextPendingIdx: currentIdx }
  }

  // 检查阶段是否全部完成
  const nextPendingIdx = stageData.steps.findIndex(s => s.status === 'pending')
  const nextWaitingIdx = stageData.steps.findIndex(s => s.status === 'waiting')
  if (nextPendingIdx === -1 && nextWaitingIdx === -1) {
    stageData.status = 'completed'
    stageData.completedAt = now
    // 主阶段完成钉 currentStage（troubleshooting #56 根因修复，2026-09-08）：
    // `run <stage> --done` 直达完成不经过裸 run 入口（唯一写点 stage.js:227），
    // currentStage 停留旧阶段 → 下游 checkTransition 用 stale prevStage 误拦
    // （实证：verify 全 --done 完成后归档报 execute→archive）。与入口写点同语义：辅助阶段不写。
    if (!AUXILIARY_STAGES.includes(stageName)) progress.currentStage = stageName
    // persist _write 移到 completeStageGates 成功之后（task-03 / review-2026-08-09 #2）：gate 异常/失败 → rollback 回 in-progress 落盘，此处未到 _write，DB 不留假 completed。
    // 阶段完成收尾共享管线（含 execute worktree cleanup），消除 continueStep 完成分支绕过 gate 的 S2（task-01 抽出）。
    // gate 失败已 rollback，early-return 跳过下方"阶段已完成/下一步"提示（与 completeStep 同语义）。
    // W3 task-09：best-effort 构造 ctx 透传（D-013），与 completeStep 完成分支同语义。
    let _contCtx = null
    try {
      _contCtx = await getOrCreateMultiRepoContext({ cwd, changeName, platformOpts })
    } catch (e) {
      console.warn('⚠️ 阶段完成 ctx 构造失败，降级单仓 gate（' + (e && e.message ? e.message : e) + '）')
    }
    const _gateCtx = _masterAppliedNewRevision ? { ...(_contCtx || {}), masterAppliedNewRevision: true } : _contCtx
    const _stageGatesResult = await completeStageGates({ stageName, cwd, changeName, platformOpts, specBase, progress, pm, stageData, steps: stageData.steps, currentIdx, outputText: null, ctx: _gateCtx })
    // task-04 / A5：gate 失败（stageCompleted===false）设进程退出码 1（与 completeStep 完成分支同语义）。
    if (_stageGatesResult?.stageCompleted === false) {
      process.exitCode = 1
      // gates 失败回执的结构化尾块（2026-12-24-agent-blackbox-contract task-05 / FR-02 / D-005@v1）：三处失败路径
      // 经返回值可选 result 字段透传，既有逐门散文已打——七段经 block 同流追加 stderr（resume_command 现算）。
      if (_stageGatesResult.result && _stageGatesResult.result.reason_code) {
        try {
          const { block } = await import('../cli-result.js')
          await block({
            command: `run ${stageName}`, change: changeName || null, stage: stageName,
            reasonCode: _stageGatesResult.result.reason_code, reason: _stageGatesResult.result.reason || '',
            missing: _stageGatesResult.result.missing || [], cwd,
          }, { json: false })
        } catch { /* 尾块失败不改变回滚结果与退出码 */ }
      }
    }
    if (_stageGatesResult) return _stageGatesResult
    // 完整流程 change title 刷新（同 completeStep 完成分支，wait 解除后阶段完成也刷新）。
    refreshChangeTitleFromArtifacts(pm, cwd, specBase, changeName)
    // gate 全过：persist completed（task-03 移后；此处无 triggerSync）。
    pm._write(cwd, progress, changeName)
    console.log(`\n✅ ${stageName} 阶段已完成（${stageData.steps.length}/${stageData.steps.length} 步）`)
    // 平台模式产物落点指针：与 completeStep 完成分支同款（本路径不漏）。
    writePlatformDocsPointer(cwd, changeName, platformOpts, stageName)
    // task-04：wait 解除完成路径与 completeStep 完成分支同源注入（Grill G-2：本路径不漏，
    // 否则 execute 快照缺失 → verify 假报「无快照可对比」）。
    await printStageCompletionScopeAudit({ stageName, cwd, changeName, specBase, platformOpts })
    // 摩擦信号消费（friction-signal-hint task-03）：与 completeStep 完成分支同款（Grill CC-03：
    // 漏此则 --continue 收尾丢提示丢清零）。全零/读失败零输出，摩擦提示失败不影响收尾。
    if (stageName === 'archive') {
      try {
        const { consumeFrictionHint } = await import('../friction-tally.js')
        const r = await consumeFrictionHint({ cwd, changeName, platformOpts })
        if (r && r.hint) console.log(`\n${r.hint}`)
        // 台账滚动（2026-09-15-tax-governance FR-02 主滚动点）：consume 得到的非零 counts 按
        // change 滚动合并进 <runtimeRoot>/friction-ledger.json 幸存台账（merge-by-change——
        // --reopen 重跑二次 consume 累加非双计）；空 counts 跳过写（防干净收尾落空文件）；
        // archivedAt 此时不落（prune 侧落定）；runtimeRoot 与 consume 同源（specBase 同变量
        // + resolveRuntimeRoot 单点）。台账写失败 fail-soft 在既有 try/catch 内，绝不阻断收尾。
        if (changeName && r && r.counts && Object.keys(r.counts).length > 0) {
          const { mergeFrictionEntry } = await import('../friction-ledger.js')
          await mergeFrictionEntry(resolveRuntimeRoot(platformOpts, specBase), { change: changeName, counts: r.counts })
        }
      } catch { /* 摩擦提示/台账失败不影响收尾 */ }
    }
    // 阶段完成后明确下一步（agent 常卡：stageData completed 但不知要 run <下一阶段> 推进 currentStage）
    const nextStageHint = { brainstorm: 'plan', plan: 'execute', execute: 'archive' }[stageName]
    if (nextStageHint) {
      // brainstorm 按 design.md frontmatter 的 scale 分叉（2026-09-29-brainstorm-exit-thin-default
      // 与 completeStep 主路径同口径）：large → run plan（完整流程四阶段）；small/未标 → flow start
      // 收编轻量道（此前 small→quick --linked-changes 是旧收编通道、未标→plan 是缺省即厚，均已退役）。
      let hintStage = nextStageHint
      let hintChangeFlag = changeName ? ` --change ${changeName}` : ''
      if (stageName === 'brainstorm' && changeName && readDesignScale(specBase, changeName) !== 'large') {
        console.log(`\n👉 ${stageName} 已完成。下一步：sillyspec flow start --change ${changeName}（轻量变更收编头脑风暴产物，2 调用收口）`)
      } else {
        console.log(`\n👉 ${stageName} 已完成。下一步：sillyspec run ${hintStage}${hintChangeFlag}`)
      }
      if (stageName === 'execute') {
        // 交付路径分流（2026-12-18-master-worktree-delivery-routing task-08）：受管子包的「先 apply」是目标分支预检/正式交付，不是普通 apply
        let _applyHint = `   ⚠️ 若 worktree 改动还没 apply 到主工作区，先：sillyspec worktree apply ${changeName}\n   （apply 不需要先 commit，支持 working tree 未提交改动）`
        try {
          const { resolveDeliveryRouting, resolveRoutingSpecBase, DELIVERY_LANE } = await import('../worktree-delivery-routing.js')
          const _r = resolveDeliveryRouting({ specBase: resolveRoutingSpecBase({ cwd }), cwd, changeName })
          if (_r.lane === DELIVERY_LANE.INTEGRATION_BRANCH) {
            _applyHint = _r.alreadyIntegrated
              ? `   ℹ️ 受管子包 ${_r.childId} 已集成到 ${_r.targetBranch?.name}（轮次 ${_r.deliveryRoundId}）——无需 apply；后续走父包 sync-main/merge-to-main，工作树可回收`
              : _r.readyForApply
                ? `   👉 受管子包 ${_r.childId} 待集成到 ${_r.targetBranch?.name}：先预检 sillyspec worktree apply ${changeName} --target-branch ${_r.targetBranch.name} --repo ${_r.targetBranch.repo} --expect-tip ${_r.targetBranch.tip} --expect-round ${_r.deliveryRoundId} --check-only --json；预检通过后去掉 --check-only 正式交付（不要 cleanup）`
                : `   ⚠️ 受管子包 ${_r.childId} 轮次 roundState=${_r.roundState ?? 'none'} 不可 apply --target-branch——先完成 run execute --done 由父包签发 deliveryRoundId；禁止 apply 与 cleanup`
          } else if (_r.lane === DELIVERY_LANE.DEFECT) {
            _applyHint = `   ⚠️ 受管关系/交付目标账本异常（${_r.defects.join('、')}）——禁止 apply 与 cleanup，人工核实 master-ownership.json 与父包账本`
          }
        } catch { /* 判定异常回退普通 apply 指引 */ }
        console.log(_applyHint)
      }
    }
    return { stageCompleted: true, currentIdx, nextPendingIdx: -1 }
  }

  // 输出下一步
    if (nextPendingIdx !== -1 && defSteps) {
      console.log('')
    await outputStep(stageName, nextPendingIdx, defSteps, cwd, changeName, progress.project || null, platformOpts, answer, collectStageWaitHistory(progress, stageName))
  } else if (nextWaitingIdx !== -1 && defSteps) {
    // 下一个步骤也在等待状态
    const ws = stageData.steps[nextWaitingIdx]
    console.log(`\n⏸️  Step ${nextWaitingIdx + 1}/${stageData.steps.length} 仍在等待：${ws.name}`)
    if (ws.waitReason) console.log(`   原因：${ws.waitReason}`)
    console.log(`   继续：sillyspec run ${stageName} --continue --answer "..."${changeName ? ` --change ${changeName}` : ''}`)
  }

  return { stageCompleted: false, currentIdx, nextPendingIdx: nextPendingIdx }
}

export async function skipStep(pm, progress, stageName, cwd, changeName, platformOpts = {}) {
  const stageData = progress.stages[stageName]
  if (!stageData || !stageData.steps) {
    console.error(`❌ 阶段 ${stageName} 未初始化`)
    process.exit(1)
  }

  const steps = stageData.steps
  // blocked 同为当前步——与 completeStep 的 findIndex 口径对齐（坑 deps-gate-blocked-invisible
  // 在 completeStep 修过但此处漏同步：blocked 后 --skip 落到其后第一个 pending 步上，错步跳过
  // 且 blocked 步永久卡死只能 --reset）
  const currentIdx = steps.findIndex(s => s.status === 'pending' || s.status === 'in-progress' || s.status === 'blocked')

  if (currentIdx === -1) {
    const wsIdx = steps.findIndex(s => s.status === 'waiting')
    if (wsIdx !== -1) {
      console.error(`⏸️  Step ${wsIdx + 1} 正在等待用户输入，不能跳过。`)
      console.error(`   请先使用 --continue --answer "..." 继续，或用 --reset 重置。`)
    } else {
      console.error(`没有待跳过的步骤（阶段 ${stageName} 已无 pending/in-progress/blocked 步骤）。当前阶段状态：${stageData?.status ?? '未知'}。用 \`sillyspec run ${stageName} --status\` 查看进度，或 \`sillyspec progress show\` 看全局下一步。`)
    }
    process.exit(1)
  }

  if (steps[currentIdx].status === 'blocked') {
    console.log(`⚠️  Step "${steps[currentIdx].name}" 此前被门控阻断（blocked），本次 --skip 将跳过该步——若门控条件已修复，更宜直接 --done 推进。`)
  }

  const defSteps = await getStageStepsAutoAware(stageName, cwd, progress, platformOpts?.specRoot || null, changeName)
  const stepDef = defSteps ? defSteps[currentIdx] : null
  if (stepDef && !stepDef.optional) {
    console.error(`❌ 步骤 "${steps[currentIdx].name}" 不可跳过`)
    process.exit(1)
  }

  steps[currentIdx].status = 'skipped'
  steps[currentIdx].skippedAt = new Date().toLocaleString('zh-CN',{hour12:false})
  progress.lastActive = new Date().toLocaleString('zh-CN',{hour12:false})
  pm._write(cwd, progress, changeName)
  triggerSync(cwd, changeName, platformOpts, { completion: true })

  console.log(`⏭️ Step ${currentIdx + 1}/${steps.length} 已跳过：${steps[currentIdx].name}`)

  const nextPendingIdx = steps.findIndex(s => s.status === 'pending' || s.status === 'in-progress')
  if (nextPendingIdx !== -1 && defSteps) {
    console.log('')
    await outputStep(stageName, nextPendingIdx, defSteps, cwd, changeName, progress.project || null, platformOpts, null, collectStageWaitHistory(progress, stageName))
  } else {
    const wsIdx = steps.findIndex(s => s.status === 'waiting')
    if (wsIdx !== -1) {
      console.log(`\n⏸️  Step ${wsIdx + 1}/${steps.length} 正在等待：${steps[wsIdx].name}`)
      if (steps[wsIdx].waitReason) console.log(`   原因：${steps[wsIdx].waitReason}`)
      console.log(`   继续：sillyspec run ${stageName} --continue --answer "..."${changeName ? ` --change ${changeName}` : ''}`)
    }
  }
}

