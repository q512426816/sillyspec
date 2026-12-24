/**
 * ask-resume.js — 无决策价值问询判定与跨会话恢复指引单源（2026-12-24-agent-ask-resume，父包 I7）
 *
 * 为什么需要：Agent 在已批准任务完成后、已授权归档后、既定计划的下一张任务卡、已明确授权的下一阶段操作等
 * 场景继续询问用户「要不要继续」，属无决策价值问询（用户等待 + 轮次浪费）。本模块以最小可测面落判定单源：
 *   - NO_QUESTION_CASES：4 类无需询问场景（key 稳定）；
 *   - needsUserQuestion(caseKey)：命中 4 类返回 false；其余 / 未知返回 true（保守询问，不抛错）；
 *   - resumeHint(changeName)：跨会话恢复/续跑命令单源。
 * 不改既有 wait / AskUserQuestion 判定逻辑（D-002@v1 否决）。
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
export function needsUserQuestion(caseKey) {
  if (typeof caseKey !== 'string') return true
  return !NO_QUESTION_CASES.some((c) => c.key === caseKey)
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
