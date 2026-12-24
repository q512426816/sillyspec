/**
 * verify-reuse.js — 验证证据复用五条件规则单源（2026-12-24-agent-verify-reuse，父包 I6）
 *
 * 为什么需要：同一验证重复执行是 Agent 最大的浪费面之一——当代码内容 / 命令与环境 / 输入与覆盖范围 /
 * 可信成功证据 / 依赖均未变时，已有成功证据应直接复用；漂移只重跑受影响项；独立全量门（pre-push/CI）保留。
 * 本模块只做规则单源（可查询、可测试），不改既有 src/verify-postcheck.js 实测/缓存逻辑（D-002@v1 否决）。
 */

/** 五条件单源（任一不满足即不可复用） */
export const REUSE_CONDITIONS = Object.freeze([
  { key: 'codeSame', label: '相同代码内容' },
  { key: 'commandAndEnvSame', label: '相同验证命令及运行环境' },
  { key: 'inputAndScopeSame', label: '相同验证输入与覆盖范围' },
  { key: 'trustedPassedEvidence', label: '已有可信成功证据' },
  { key: 'depsUnchanged', label: '未发生影响结果的依赖变化' },
])

/**
 * 是否可复用已有验证证据：五条件全为 true 才 true；任一为假 / 缺省 / 非法入参一律 false（不抛错）。
 * @param {Record<string, boolean>|null|undefined} checks
 * @returns {boolean}
 */
export function canReuseEvidence(checks) {
  if (!checks || typeof checks !== 'object') return false
  return REUSE_CONDITIONS.every((c) => checks[c.key] === true)
}

/** 规则句（提示词 / 文档引用单源）：复用条件 + 漂移只重跑受影响项 + 独立全量门保留 */
export function describeReuseRule() {
  return '验证证据复用：只有' + REUSE_CONDITIONS.map((c) => c.label).join(' / ') + '五条件全部成立时才复用已有成功证据；发生漂移只重跑受影响项（不得借复用跳过受影响面）；独立全量门（pre-push / CI）始终保留。'
}
