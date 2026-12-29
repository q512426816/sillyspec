/**
 * ask-resume.js — 无决策价值问询判定与跨会话恢复指引单源（2026-12-24-agent-ask-resume，父包 I7）
 *
 * 为什么需要：Agent 在已批准任务完成后、已授权归档后、既定计划的下一张任务卡、已明确授权的下一阶段操作等
 * 场景继续询问用户「要不要继续」，属无决策价值问询（用户等待 + 轮次浪费）。本模块以最小可测面落判定单源：
 *   - NO_QUESTION_CASES：4 类无需询问场景（key 稳定）；
 *   - needsUserQuestion(caseKey)：命中 4 类返回 false；其余 / 未知返回 true（保守询问，不抛错）；
 *   - resumeHint(changeName)：跨会话恢复/续跑命令单源。
 * 2026-12-25-agent-efficiency-review-fix FR-05（D-007@v2，复潮 D-002@v1）：新增 archiveEndAuthorized(st) 授权谓词——
 * 真实问询路径（flow done 归档断点行 / 执行相块③行 / flow status 归档相）经 needsUserQuestion('authorized-archive-end', { authorized })
 * 单源分岔：已授权（autopilot ∨ approval.channel=user-instruction）无需结束问询；未授权保持既有问询；
 * 需求澄清 / 设计审批 / 风险豁免 / 验收门等用户决策点不豁免。
 */

/** 4 类无需询问场景（父包 I7 原话转写） */
export const NO_QUESTION_CASES = Object.freeze([
  { key: 'approved-task-done', label: '已批准任务执行完成' },
  { key: 'authorized-archive-end', label: '已授权归档后是否结束' },
  { key: 'planned-next-task', label: '既定计划中的下一张任务卡' },
  { key: 'authorized-next-stage', label: '已明确授权的下一阶段操作' },
])

/**
 * 是否需要询问用户：仅上述 4 类无需询问；其余（含未知 key）保守返回 true。
 * @param {string|null|undefined} caseKey
 * @returns {boolean}
 */
export function needsUserQuestion(caseKey, { authorized = null } = {}) {
  if (typeof caseKey !== 'string') return true
  // authorized-archive-end 的「无需询问」以真实授权态为准（谓词单源 archiveEndAuthorized）；未传 authorized 保持既有语义
  if (caseKey === 'authorized-archive-end' && authorized === false) return true
  return !NO_QUESTION_CASES.some((c) => c.key === caseKey)
}

/**
 * 归档结束是否已获用户授权（无需再问「是否结束」）：
 *   st.autopilot === true（用户显式「直接跑完/不用问我」）∨ approval.channel === 'user-instruction'（--authorized 原话授权）。
 * approval.channel 封闭集 user-instruction / confirm——confirm 是 spec 批准通道，不算归档授权。
 * @param {object|null|undefined} st flow-state
 * @returns {boolean}
 */
export function archiveEndAuthorized(st) {
  if (!st || typeof st !== 'object') return false
  if (st.autopilot === true) return true
  // 2026-12-29 D-017@v1：Micro 免规格审批直接执行——未升档 micro 默认已授权自动归档汇报
  if (st.mode === 'micro' && !st.escalated_from_micro) return true
  return Boolean(st.approval && typeof st.approval === 'object' && st.approval.channel === 'user-instruction')
}

/**
 * 跨会话恢复 / 续跑命令单源。
 * @param {string|null|undefined} changeName
 * @returns {string}
 */
export function resumeHint(changeName) {
  return typeof changeName === 'string' && changeName.trim()
    ? `sillyspec next --change ${changeName.trim()}`
    : 'sillyspec next'
}
