/**
 * command-registry.js — 命令→变更名参数形态单源（2026-11-30-command-registry）
 *
 * 背景：--change/位置参数的消毒散落在各命令 case（漏网反复：task/fourpiece-init/taskcard
 * 先后补丁），退出码靠 assertSafeChangeName 的 usage 标记统一到 2 但缺跨命令矩阵快照。
 * 本模块描述「哪些命令的变更名从哪来」（flag 或第几个位置参数），main 在分发前统一消毒；
 * 命令内既有断言保留（幂等双保险，防未来新增分支绕开中央门）。
 *
 * 纪律：只登记「参数确为变更名」的形态——stage/facet/子命令等位置参数不在此列。
 */
import { assertSafeChangeName } from './run/shared.js'

/**
 * command → { flag: true } | { positional: number[] }（0-based；filteredArgs[0]=命令名）
 * 两个可同时给（如 worktree 子命令名在 idx1、变更名在 idx2 且无 --change）。
 */
export const COMMAND_CHANGE_ARGS = {
  'task': { flag: true },
  'taskcard': { positional: [1] },
  'change-rename': { positional: [1, 2] },
  'change-delete': { positional: [1] },
  'checkpoint': { flag: true },
  'design-init': { flag: true },
  'fourpiece-init': { flag: true },
  'delta': { flag: true },
  'symbol-impact': { flag: true },
  'prefill-refresh': { flag: true },
  'backfill-reviews': { flag: true },
  'register-stage-review': { flag: true },
  'module-impact': { flag: true },
  'scope-audit': { flag: true },
  'endpoints': { flag: true },
  'derive': { flag: true },
  'gate': { flag: true },
  'master': { flag: true, positional: [2] }, // master status / branch create 走 --change；master start-child <child> 的位置参数在 idx2
  'worktree': { positional: [2] }, // worktree <sub> <name>；list/meta/doctor 的 idx2 非变更名时不存在/以 - 开头则跳过
}

/** 从 argv（filteredArgs）按注册表抽取可能的变更名值（不校验）。 */
export function extractRegistryChanges(command, argv) {
  const spec = COMMAND_CHANGE_ARGS[command]
  if (!spec) return []
  const out = []
  if (spec.flag) {
    const i = argv.indexOf('--change')
    if (i !== -1 && argv[i + 1] && !String(argv[i + 1]).startsWith('-')) out.push(String(argv[i + 1]))
    // --change=value 形态
    for (const t of argv) {
      if (typeof t === 'string' && t.startsWith('--change=')) out.push(t.slice('--change='.length))
    }
  }
  for (const idx of spec.positional || []) {
    const v = argv[idx]
    if (v && !String(v).startsWith('-')) out.push(String(v))
  }
  return out
}

/**
 * 中央前置校验：注册表命令的变更名一律过 assertSafeChangeName（拒绝 → 抛 usage 错误，
 * main catch 统一 exit 2）。缺值不在此报（各命令用法门自管）。
 */
export function validateRegistryCommand(command, argv) {
  for (const v of extractRegistryChanges(command, argv)) assertSafeChangeName(v, '变更名')
}

// ── 命令自描述单源（2026-12-24-agent-blackbox-contract task-03 / FR-04）──
// 为什么：Agent 遇到用法错只能去读 index.js 源码查参数（父包 41 会话 11 读源码）——`sillyspec help <命令>`
// 从本表渲染用途/用法/示例/常见阻断码；parity 测试钉死「顶层 switch case 经别名归并后的规范命令集合 ==
// COMMAND_HELP 键集合」——新增顶层命令不登记 help 即红，自描述永不落后于实现。

/** fall-through 别名归并表（alias → 规范命令）；嵌套子命令（progress/worktree/master/flow…）不在此列 */
export const COMMAND_ALIASES = Object.freeze({
  status: 'run', quick: 'run', explore: 'run', brainstorm: 'run', plan: 'run', execute: 'run', auto: 'run', archive: 'run',
})

/** 规范命令集合（Object 键序即 help 列表序） */
export function canonicalCommands() {
  return Object.keys(COMMAND_HELP)
}

/**
 * 顶层命令卡：summary（一句用途）/ usage（用法骨架）/ example（可照抄示例）/ codes（常见阻断码，可省）。
 * 文案中文；usage 只给形态不给全部 flag（细节以命令自身 --help/用法错误输出为准）。
 */
export const COMMAND_HELP = Object.freeze({
  help: { summary: '命令自描述：无参列全部顶层命令；带命令名渲染用途/用法/示例/常见阻断码', usage: 'sillyspec help [<命令>]', example: 'sillyspec help flow', codes: ['unknown_command'] },
  init: { summary: '初始化 SillySpec（生成 .sillyspec 与 AGENTS.md / CLAUDE.md / skills / 命令卡）；--refresh-instructions 刷新指引', usage: 'sillyspec init [--tool <工具>] [--refresh-instructions] [--no-skills]', example: 'sillyspec init --refresh-instructions' },
  setup: { summary: '环境探测与安装', usage: 'sillyspec setup [--list]', example: 'sillyspec setup --list' },
  map: { summary: '项目地图：build 输出路由表+端点 JSON（零写入）；diff 判定地图是否过期', usage: 'sillyspec map <build|diff> [--json] [--dry-run]', example: 'sillyspec map build --json' },
  progress: { summary: '进度库：show/status 总览（--json 走 machine-interface 信封）、dump、init 等', usage: 'sillyspec progress <show|status|dump|init|reset> [--change <名>] [--json]', example: 'sillyspec progress show --json', codes: ['db_missing'] },
  gate: { summary: '聚合门控：该阶段此刻能否标记完成（一次调用出综合结论 + checks）', usage: 'sillyspec gate <stage> --change <名> [--full] [--json]', example: 'sillyspec gate execute --change 2026-12-24-demo --json', codes: ['change_not_found', 'artifacts_invalid', 'transition_blocked', 'task_reviews_invalid', 'db_missing'] },
  derive: { summary: '单项事实核验（facet ∈ execute-evidence / verify-test / task-reviews / artifacts）', usage: 'sillyspec derive <facet> --change <名> [--json]', example: 'sillyspec derive artifacts --change 2026-12-24-demo --json', codes: ['unknown_facet', 'change_not_found'] },
  review: { summary: '评审派发/回收（同 review-dispatch）', usage: 'sillyspec review-dispatch --change <名> --stage <stage> | --status', example: 'sillyspec review-dispatch --status' },
  task: { summary: '任务面：tick 勾选 / done 四合一收尾 / list', usage: 'sillyspec task <tick|done|list> --change <名> --task task-NN [...]', example: 'sillyspec task tick --change 2026-12-24-demo --task task-01', codes: ['usage_error', 'change_archived'] },
  'backfill-reviews': { summary: '补登记既有评审产物', usage: 'sillyspec backfill-reviews --change <名> [--adopt]', example: 'sillyspec backfill-reviews --change 2026-12-24-demo' },
  workspace: { summary: '工作区注册/列表', usage: 'sillyspec workspace <register|list> [...]', example: 'sillyspec workspace list' },
  'scan-fix-leak': { summary: 'scan 修复面（跨仓知识泄漏）', usage: 'sillyspec scan-fix-leak [--dry-run]', example: 'sillyspec scan-fix-leak --dry-run' },
  'eval-report': { summary: 'Agent 工作流效率评估报告：读会话 JSONL 或 SillyHub 导出 full.json 目录，输出 toolCalls/Token/异常行为/人工复核/交叉验证；无有效输入 verdict=fail exit 2', usage: 'sillyspec eval-report --input <会话日志文件或目录> [--type <类型>] [--baseline <json>] [--source-root <dir>] [--project-root <dir>] [--cross-check <jsonl|dir>] [--json]', example: 'sillyspec eval-report --input <导出目录> --json', codes: ['usage_error'] },
  next: { summary: '状态探测与下一步：输出状态 + 下一步命令 + 依据；--json 含 next_actions / resume_command', usage: 'sillyspec next [--change <名>] [--apply] [--json]', example: 'sillyspec next --change 2026-12-24-demo --json', codes: ['change_not_found', 'ownership_invalid', 'dependency_blocked'] },
  commit: { summary: '提交建议（只建议不执行）', usage: 'sillyspec commit [--change <名>]', example: 'sillyspec commit' },
  'verify-probes': { summary: '探针核验', usage: 'sillyspec verify-probes --change <名>', example: 'sillyspec verify-probes --change 2026-12-24-demo' },
  'review-dispatch': { summary: '评审派发与回收（--status 轮询）', usage: 'sillyspec review-dispatch --change <名> --stage <stage> | --status', example: 'sillyspec review-dispatch --status' },
  'module-docs-sync': { summary: '模块文档同步', usage: 'sillyspec module-docs-sync --change <名>', example: 'sillyspec module-docs-sync --change 2026-12-24-demo' },
  'plan-adopt-waves': { summary: 'plan.md Wave 段按 depends_on 拓扑一键重排', usage: 'sillyspec plan-adopt-waves --change <名> [--dry-run]', example: 'sillyspec plan-adopt-waves --change 2026-12-24-demo --dry-run' },
  'module-impact': { summary: '生成 module-impact.md 骨架 / 回填更新结果', usage: 'sillyspec module-impact --change <名> [--fill-skipped]', example: 'sillyspec module-impact --change 2026-12-24-demo' },
  'scope-audit': { summary: '收口范围审计（表格 + --json 可重放）', usage: 'sillyspec scope-audit --change <名> [--json]', example: 'sillyspec scope-audit --change 2026-12-24-demo' },
  endpoints: { summary: '端点基线与提取（baseline / extract）', usage: 'sillyspec endpoints <baseline|extract> --change <名> [...]', example: 'sillyspec endpoints extract --change 2026-12-24-demo --all-tasks' },
  'scan-fix-headers': { summary: 'scan 修复面（文档头）', usage: 'sillyspec scan-fix-headers [--dry-run]', example: 'sillyspec scan-fix-headers --dry-run' },
  'symbol-impact': { summary: '生成符号影响面报告骨架', usage: 'sillyspec symbol-impact --change <名>', example: 'sillyspec symbol-impact --change 2026-12-24-demo' },
  'fourpiece-init': { summary: '生成 proposal/requirements/decisions 骨架', usage: 'sillyspec fourpiece-init --change <名>', example: 'sillyspec fourpiece-init --change 2026-12-24-demo' },
  'design-init': { summary: '生成 design.md 骨架', usage: 'sillyspec design-init --change <名>', example: 'sillyspec design-init --change 2026-12-24-demo' },
  'prefill-refresh': { summary: '刷新 TaskCard 预填', usage: 'sillyspec prefill-refresh --change <名>', example: 'sillyspec prefill-refresh --change 2026-12-24-demo' },
  delta: { summary: '归档 delta 生成', usage: 'sillyspec delta --change <名>', example: 'sillyspec delta --change 2026-12-24-demo' },
  'register-stage-review': { summary: '登记阶段评审（生成骨架 / --from 过继 / --refresh-hash）', usage: 'sillyspec register-stage-review --change <名> (--stage <stage> | --all) [--from <review.json>] [--refresh-hash]', example: 'sillyspec register-stage-review --change 2026-12-24-demo --stage execute --refresh-hash', codes: ['stage_review_missing'] },
  docs: { summary: '文档一致性检查（check --fix 可写回）', usage: 'sillyspec docs check [--fix] [--dry-run]', example: 'sillyspec docs check' },
  run: { summary: '完整流程阶段执行（brainstorm → plan → execute → archive）；status/quick/explore/brainstorm/plan/execute/auto/archive 为别名', usage: 'sillyspec run <stage> --change <名> [--done|--wait|--continue --answer "..."]', example: 'sillyspec run execute --change 2026-12-24-demo', codes: ['usage_error', 'transition_blocked', 'gate_failed', 'stage_review_missing'] },
  doctor: { summary: '自检与修复建议', usage: 'sillyspec doctor [--json]', example: 'sillyspec doctor' },
  scan: { summary: '代码/文档扫描', usage: 'sillyspec scan [--force-rescan]', example: 'sillyspec scan' },
  'merge-driver': { summary: '安装 git merge driver', usage: 'sillyspec merge-driver install', example: 'sillyspec merge-driver install' },
  knowledge: { summary: '知识库：search / stats / propose / classify / inbox 等', usage: 'sillyspec knowledge <search|stats|propose|...> "<关键词>"', example: 'sillyspec knowledge search "退出码"', codes: ['usage_error'] },
  tests: { summary: 'FR 测试绑定（--bind / --unbind）', usage: 'sillyspec tests --change <名> --bind ...', example: 'sillyspec tests --change 2026-12-24-demo' },
  dashboard: { summary: '面板', usage: 'sillyspec dashboard [--open]', example: 'sillyspec dashboard' },
  'wt-commit': { summary: 'worktree 内提交（显式 pathspec，自动处理分支切换与序列化）', usage: 'sillyspec wt-commit [--change <名>] -m <信息> -- <路径...>', example: 'sillyspec wt-commit --change 2026-12-24-demo -m "feat: x" -- src/a.js test/a.test.mjs' },
  master: { summary: 'MASTER 编排：status / start-child / branch / sync-children-bases 等', usage: 'sillyspec master <status|branch|sync-children-bases|...> [--change <名>] [--json]', example: 'sillyspec master status --json', codes: ['admission_blocked', 'dependency_blocked', 'ownership_invalid', 'required_child_not_delivered'] },
  worktree: { summary: 'worktree 隔离：apply / assess / cleanup / list / doctor 等', usage: 'sillyspec worktree <apply|assess|cleanup|list|doctor> [<变更名>] [...]', example: 'sillyspec worktree apply 2026-12-24-demo --check-only', codes: ['ownership_invalid', 'change_missing'] },
  'agent-log': { summary: '会话日志（只读取证）', usage: 'sillyspec agent-log <子命令>', example: 'sillyspec agent-log' },
  diagnose: { summary: '会话取证（对照 CLI 输出排查卡点）', usage: 'sillyspec diagnose --change <名>', example: 'sillyspec diagnose --change 2026-12-24-demo' },
  'patch-reanchor': { summary: '补丁重锚', usage: 'sillyspec patch-reanchor --change <名>', example: 'sillyspec patch-reanchor --change 2026-12-24-demo' },
  handoff: { summary: '跨会话交接块（新会话启动块 + 下一阶段建议；--json 含 resume_command）', usage: 'sillyspec handoff [--change <名>] [--json]', example: 'sillyspec handoff --change 2026-12-24-demo', codes: ['change_not_found', 'usage_error'] },
  'fr-backfill': { summary: 'FR 回填', usage: 'sillyspec fr-backfill --change <名>', example: 'sillyspec fr-backfill --change 2026-12-24-demo' },
  dispatch: { summary: '任务派发', usage: 'sillyspec dispatch <子命令>', example: 'sillyspec dispatch' },
  platform: { summary: '平台同步：sync / status / pull / resolve', usage: 'sillyspec platform <sync|status|pull|resolve> [--change <名>]', example: 'sillyspec platform sync --change 2026-12-24-demo' },
  mcp: { summary: 'MCP 只读接口', usage: 'sillyspec mcp', example: 'sillyspec mcp' },
  validate: { summary: '配置校验', usage: 'sillyspec validate [--spec-dir <路径>]', example: 'sillyspec validate' },
  decisions: { summary: '决策记录：add / list', usage: 'sillyspec decisions <add|list> --change <名> [...]', example: 'sillyspec decisions list --change 2026-12-24-demo' },
  taskcard: { summary: 'TaskCard 骨架生成与校验', usage: 'sillyspec taskcard <变更名> --task task-01[,task-02] | --all [--force] | --validate', example: 'sillyspec taskcard 2026-12-24-demo --validate' },
  'change-rename': { summary: '变更改名（保留进度库引用）', usage: 'sillyspec change-rename <旧名> <新名>', example: 'sillyspec change-rename 2026-12-24-a 2026-12-24-b', codes: ['invalid_change_name'] },
  'change-delete': { summary: '删除变更', usage: 'sillyspec change-delete <名>', example: 'sillyspec change-delete 2026-12-24-demo' },
  checkpoint: { summary: '任务勾选影子存档与回滚', usage: 'sillyspec checkpoint <list|restore|...> --change <名>', example: 'sillyspec checkpoint list --change 2026-12-24-demo' },
  overlap: { summary: 'target-file 重叠检测与分流提示', usage: 'sillyspec overlap --change <名>', example: 'sillyspec overlap --change 2026-12-24-demo' },
  flow: { summary: '轻量变更（2 调用协议）：start / status / approve / reject / done；verify-drafts / diff 辅助面', usage: 'sillyspec flow <start|status|approve|reject|done|verify-drafts|diff> --change <名> [...]', example: 'sillyspec flow status --change 2026-12-24-demo --json', codes: ['spec_not_approved', 'baseline_drift', 'dirty_gap', 'change_missing', 'change_archived', 'escalated_v3'] },
  workflow: { summary: 'workflow 引擎', usage: 'sillyspec workflow <子命令>', example: 'sillyspec workflow' },
  modules: { summary: '模块索引：resolve / rebuild / split-changelog', usage: 'sillyspec modules <resolve|rebuild|split-changelog> [...]', example: 'sillyspec modules resolve --change 2026-12-24-demo' },
  local: { summary: '本地配置：register-repo / detect 等', usage: 'sillyspec local <register-repo|detect> [...]', example: 'sillyspec local register-repo main <仓根>' },
  config: { summary: '配置：cat / validate / known-failures', usage: 'sillyspec config <cat|validate|known-failures>', example: 'sillyspec config validate' },
  runtime: { summary: '运行时目录分层与归档回收', usage: 'sillyspec runtime <子命令>', example: 'sillyspec runtime' },
  pull: { summary: '平台拉取（下行同步）', usage: 'sillyspec pull [--change <名>]', example: 'sillyspec pull' },
  watcher: { summary: '观察者（文件事件推断进度）', usage: 'sillyspec watcher <子命令>', example: 'sillyspec watcher' },
  push: { summary: '推送前按变更压扁本地未推送提交并推送（禁止直接 git push）', usage: 'sillyspec push [--mode one] [...]', example: 'sillyspec push', codes: ['usage_error'] },
})

/**
 * 渲染命令卡：无参 → 全部顶层命令一行用途；有参 → 单卡（别名归并到主命令）。
 * @returns {string[]} 输出行（调用方决定写到哪条流）
 */
export function renderHelp(command = null) {
  if (!command) {
    return ['用法: sillyspec help [<命令>]——顶层命令（详细：sillyspec help <命令>）：',
      ...Object.entries(COMMAND_HELP).map(([name, c]) => `  ${name.padEnd(22)}${c.summary}`),
      '', '退出码约定：0 通过 / 1 阻断或运行错 / 2 用法错或无法核验；阻断时 stderr 尾部带下一步（--json 为 sillyspec_result 单行）。']
  }
  const canonical = COMMAND_ALIASES[command] || command
  const card = COMMAND_HELP[canonical]
  if (!card) return [`❌ 未知命令: ${command}`, '   运行 sillyspec help 查看全部顶层命令']
  const lines = [`sillyspec ${canonical}${canonical !== command ? `（别名 ${command}）` : ''}`]
  lines.push(`  用途：${card.summary}`)
  lines.push(`  用法：${card.usage}`)
  if (card.example) lines.push(`  示例：${card.example}`)
  if (card.codes && card.codes.length) lines.push(`  常见阻断码：${card.codes.join(' / ')}（阻断输出含下一步；--json 为统一结构）`)
  if (canonical === 'flow') lines.push('  子命令：start / status / approve / reject / done / verify-drafts / diff')
  if (canonical === 'run') lines.push('  阶段：brainstorm / plan / execute / archive；别名 status / quick / explore / auto')
  return lines
}
