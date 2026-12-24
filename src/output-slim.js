/**
 * output-slim.js — 全阶段输出精简与业务源码阅读顺序单源（2026-12-24-agent-output-slim，父包 I4/I5）
 *
 * 为什么需要：Agent 在 7 种变更形态（Micro / 普通轻量 v3 / Brainstorm / Plan / Execute / Archive / MASTER）下
 * 需要的信息量与规则不同——此前只有「全量规则同时给出」一种形态，导致正常小变更也被大段规则淹没、
 * 业务源码无顺序扫读。本模块以最小可测面落「按阶段给该给的信息」与「读码顺序」两条原则：
 *   - STAGE_OUTPUT_RULES：7 形态 → 该形态的精简输出规则句（提示词/文档引用单源）；
 *   - stageOutputHint(key)：未知形态回落 default，不抛错（防新形态忘登记导致提示消失）；
 *   - readOrderHint()：业务源码阅读顺序唯一措辞。
 * 不改既有阶段输出渲染（零回归，D-002@v1 否决改渲染）。
 */

/** 7 形态 + default 的精简输出规则（每形态一句可读判据；形态键即 _module-map/提示词同源词） */
export const STAGE_OUTPUT_RULES = Object.freeze({
  micro: '输出精简（micro）：只给本次极简的当前操作与验证结果，不展开规格文档四节；一条命令可达的收口流程直接照做。',
  v3: '输出精简（普通轻量 v3）：只给当前阶段/子步所需的 FR 绑定、design 风险槽与收口动作，不展开完整四阶段长规则。',
  brainstorm: '输出精简（Brainstorm）：只给澄清问题、方案对比与设计产物槽位；其余阶段规则按需展开。',
  plan: '输出精简（Plan）：只给 Wave 编排、TaskCard 与依赖契约；不重述需求全文。',
  execute: '输出精简（Execute）：只给当前任务卡与验证命令；不重述设计全文与已读上下文。',
  archive: '输出精简（Archive）：只给完成度、模块影响与归档动作；不重述实现细节。',
  master: '输出精简（MASTER）：只给子包状态、下一可启动子包与联合验收事实；不重述单子包内容。',
  default: '输出精简：只给当前阶段该给的信息，其他详细规则按需展开（sillyspec help / 提示词全文可查）。',
})

/**
 * 取某形态的精简输出规则；未知形态回落 default（不抛错）。
 * @param {string|null|undefined} key
 * @returns {string}
 */
export function stageOutputHint(key) {
  if (typeof key === 'string' && Object.prototype.hasOwnProperty.call(STAGE_OUTPUT_RULES, key)) {
    return STAGE_OUTPUT_RULES[key]
  }
  return STAGE_OUTPUT_RULES.default
}

/** 业务源码阅读顺序（父包 I5）：从最便宜的信息面逐层扩大到源码，禁止无目的全仓扫读 */
export function readOrderHint() {
  return '业务源码阅读顺序：任务卡/用户需求 → 模块知识与已有事实 → 相关符号/接口/调用关系 → 目标代码片段 → 必要时扩大；禁止无目的全仓扫读（先列范围再读）。'
}
