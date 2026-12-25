import { describeReuseRule } from './verify-reuse.js'

/**
 * output-slim.js — 全阶段输出精简与业务源码阅读顺序单源（2026-12-24-agent-output-slim，父包 I4/I5；2026-12-25 合并后复核返修 FR-04 铁律分栏）
 *
 * 为什么需要：Agent 在 7 种变更形态（Micro / 普通轻量 v3 / Brainstorm / Plan / Execute / Archive / MASTER）下
 * 需要的信息量与规则不同——此前只有「全量规则同时给出」一种形态，导致正常小变更也被大段规则淹没、
 * 业务源码无顺序扫读。本模块以最小可测面落「按阶段给该给的信息」与「读码顺序」两条原则：
 *   - STAGE_OUTPUT_RULES：7 形态 → 该形态的精简输出规则句（提示词/文档引用单源）；
 *   - stageOutputHint(key)：未知形态回落 default，不抛错（防新形态忘登记导致提示消失）；
 *   - readOrderHint()：业务源码阅读顺序唯一措辞。
 * 2026-12-25 复核返修（复潮 D-002@v1）：铁律按阶段分栏落到真实渲染——HARD_RULE_LINES 全形态恒在，
 * stageRuleLines(stage) 只给该阶段该给的信息；七形态（micro/v3/brainstorm/plan/execute/archive/master）
 * 共用本单源；estimateTokens 给实测对照的估算口径。
 */

/** 九条硬规则锚句（七形态在场断言用；文案本体见 hardRuleLines / prompt.js 路径规则块 / flow.js 横幅） */
export const HARD_RULE_ANCHORS = Object.freeze([
  '文档优先',
  '聚焦本步骤',
  '已完成步骤视为只读',
  'CLI 子命令以本 prompt',
  '立即执行 prompt 末尾的 --done',
  'change-rename',
  '黑盒使用',
  '问询与恢复',
  '路径规则',
])

/** 阶段相关栏（只给该阶段该给的信息；未知阶段回落全集保守） */
export function stageRuleLines(stage) {
  const skeleton = '- 变更产物文档一律用 CLI 骨架命令生成（fourpiece-init / design-init / taskcard / module-impact）——骨架已预填 author/created_at/generated_by 元数据，勿删勿手拼 frontmatter；仅从零手写的补充文档才需手填 author（git 用户名）与 created_at（精确到秒）'
  const localYaml = '- 执行构建/测试前必须先读 local.yaml，优先使用其中配置的命令、路径和环境变量；未配置时才使用默认值'
  const reuse = '- **验证证据复用**：' + describeReuseRule()
  const discipline = '- **输出纪律（上下文卫生；R12 对撞实测均轮 134K vs 其他轮 181-234K）**：预计输出超过 ~50 行的命令（pytest / vitest / npm test / uv sync / 全量 JSON 等）一律重定向落盘 `.sillyspec/.runtime/logs/<名>.log 2>&1`，只回看 `tail -n 50` 判断结果；需要细节时 grep 该日志。禁止把命令全量输出读进上下文——长输出逐轮回放是 token 膨胀主源（CLI noAI 步的输出截断同理，勿整段复述）。'
  switch (stage) {
    case 'brainstorm': return [skeleton]
    case 'plan': return [skeleton, discipline]
    case 'execute': return [localYaml, reuse, discipline]
    case 'archive': return [localYaml, reuse, discipline]
    default: return [skeleton, localYaml, reuse, discipline]
  }
}

/**
 * 硬规则行（全形态恒在，顺序固定）：L1~L6 + 黑盒 + 问询（调用方注入含运行时判定的文案）+ 输出精简（注入）+ 路径规则（注入）。
 * @param {{ inquiryLine?: string, slimLine?: string, pathLine?: string }} opts
 */
export function hardRuleLines({ inquiryLine = '', slimLine = '', pathLine = '' } = {}) {
  const lines = [
    '- 文档优先：代码产出必须先有对应的设计/规范文档支撑。',
    '- 聚焦本步骤：只执行本步骤描述的操作并完整做完；自行扩展或跳步会破坏状态机推进，后续步骤再做后续事。',
    '- 已完成步骤视为只读：需修订用 `sillyspec run <stage> --reopen --from-step N` 回退重做，直接回头改会让进度记录与产物脱节。',
    '- CLI 子命令以本 prompt 或上一条 --done 输出的字面为准；不确定时停下问用户，猜测命令会让状态机推进到错误位置。',
    '- 本步骤产物落盘后立即执行 prompt 末尾的 --done：CLI 据此校验产出并推进状态机；不跑则进度永远停在本步。',
    '- 变更目录改名用 `sillyspec change-rename <旧名> <新名>`：mv/rename 会漏改进度库引用，导致变更失联。',
    '- **黑盒使用**：禁止读取 SillySpec 实现源码（node_modules/sillyspec/src 或工具仓 src/）查命令、门禁或恢复方式；依据只有 CLI 输出、`sillyspec help <命令>`、`sillyspec next --change <名>`；阻断按 `next_actions` / `resume_command` 执行；`--json` 下看 stderr 尾行 `sillyspec_result`。',
  ]
  if (inquiryLine) lines.push(inquiryLine)
  if (slimLine) lines.push(slimLine)
  if (pathLine) lines.push(pathLine)
  return lines
}

/** 问询与恢复规则句（与 src/run/prompt.js 铁律行同文；needsQuestion 由调用方以 needsUserQuestion('approved-task-done') 现算） */
export function inquiryRuleLine({ needsQuestion = true, resumeHintText = 'sillyspec next' } = {}) {
  return '- **问询与恢复**：仅需求不明确/方案取舍/设计审批/风险豁免才询问；已批准任务完成/已授权归档后是否结束/既定计划下一张任务卡/已明确授权下一阶段操作无需询问（已批准任务完成判定：' + (needsQuestion ? '需询问' : '无需询问') + '）；跨会话恢复跑 ' + resumeHintText + '（或 sillyspec next）'
}

/** 估算 Token（实测对照口径，标注为估算）：CJK 字符≈1 token、其余每 4 字符≈1 token */
export function estimateTokens(text) {
  const s = String(text == null ? '' : text)
  let cjk = 0
  let other = 0
  for (const ch of s) {
    if (/[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/.test(ch)) cjk += 1
    else other += 1
  }
  return cjk + Math.ceil(other / 4)
}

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
