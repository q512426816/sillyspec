#!/usr/bin/env node

/**
 * SillySpec CLI — 安装工具
 *
 * 只负责两件事：init（安装命令模板）和 setup（安装 MCP 工具）。
 * 状态管理通过 sillyspec.db（SQLite）完成，使用 `sillyspec progress` 命令。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync, writeSync, unlinkSync } from 'fs';
import { runtimeStatePath } from './runtime-paths.js'
import { writeAtomicSync } from './fs-atomic.js';
import { basename, dirname, extname, join, resolve, isAbsolute, sep, relative } from 'path';
import { safeGit, git, gitQuiet } from './git-helper.js';
import { getVersion } from './version.js';
// 主入口错误归类（2026-12-04-cli-defect-fixes / FR-01）：纯 node 内置依赖，静态 import 不增重路径。
import { describeFatalError, fatalReasonCode } from './cli-error.js';
// 统一返回契约层（2026-12-24-agent-blackbox-contract task-03）：兜底安装 / --json 面统一 emitResult / 未知命令与 main catch 结构化
import { buildResult, emitResult, installResultFallback, resolveRecovery, ACTION_SKELETONS } from './cli-result.js';
// main catch 尾块用的进程级上下文（task-03）：main() 解析后回填；catch 阶段拿不到 main 局部变量
let mainCommand = null;
let mainJson = false;
let mainChange = null;
import { buildFrHeaderRegex } from './knowledge-id.js'

// E22（性能#2）：progress.js（拖 db.js→node:sqlite 链 ~48ms）与 run/shared.js（拖 stages 全家
// ~30ms）原先为顶层静态 import——最轻命令（--version/help）白付 ~78ms 启动税。两条链无模块级
// 使用点（printUsage 纯文本），改在 main() 早退之后动态加载，轻路径零加载；重路径首个使用点
// 之前完成加载，行为零变化。

// ── CLI 入口 ──

// did-you-mean 从 ./run/shared.js 复用（命令级 + flag 级 typo 建议）。E22：同上改惰性动态加载。
function printUsage() {
  console.log(`
SillySpec CLI — 规范驱动开发工具包

用法:
  sillyspec init [--tool <name>] [--interactive] [--dir <path>] [--spec-dir <path>]
                                      初始化（零交互，自动检测工具并安装命令模板）
  sillyspec setup [--list]            安装推荐 MCP 工具（--list 查看已安装状态）
  sillyspec help [<命令>]             命令自描述：无参列全部命令；带命令名看用途/用法/示例/常见阻断码

  sillyspec run <stage> [options]     执行阶段步骤（核心命令）
  sillyspec <stage> [options]         顶层别名，等同 run <stage>
    stage: scan | brainstorm | plan | execute | archive |
           quick | explore | status | doctor | auto

  run 通用参数（所有 stage 适用）:
    --done --output "摘要" [--input "用户原话"]   完成当前步骤
    --status                           查看阶段进度
    --skip                             跳过可选步骤
    --reset                            重置阶段（从头开始）
    --reopen --from-step <序号|名称>   重新打开已完成阶段进入修订
    --wait --reason "..." --options "A,B"          暂停等用户决策
    --wait --inherit-from <D-xxx@vN>               决策继承盖章：答案轮由 decisions.md 既有决策盖印
                                                    （仅 --wait 场景合法；ID 不存在则 exit 2 fail-closed）
    --continue --answer "..."                      恢复等待中的步骤
    --done --answer "..." --output "..."           一步完成 wait+done
    --change <名>                      指定变更名（多活跃变更必填，单变更可省）
    --spec-dir <path>                  指定规范目录（默认 <项目>/.sillyspec）
    --non-interactive                  CI/脚本：禁用交互式 prompt
    --interactive                      强制交互（即便 stdin 非 TTY）
    --skip-approval                    跳过审批/校验门控（需明确意图）
    --json                             输出 JSON（程序化读取）

  阶段特有参数:
    quick:   （通道已退役 v3.30.0——仅收尾升级前在途会话：--done/--cancel/--change <会话ID>；新工作走 flow start）
    scan:    --quick | --standard | --deep   显式选择 profile（优先于规模自动判定；三档互斥）
             --force-rescan              覆盖已有 scan 文档保护
             --diff [--base <commit>] [--full] [--report]   scan 文档 vs 源码漂移清单（纯只读）
             （子命令: sillyspec scan diff 等价 --diff）
             refresh [--project <名>] [--force] [--json]   增量刷新①拍：门控+受影响文档手术工单
             refresh --done [--docs a.md,b.md] [--force]    增量刷新②拍：内容比对+per-doc 基线推进+postcheck
             （检出极限：refresh 只覆盖带 file:line 引用的检出项，不声称文档与源码一致）
    archive: --confirm                   归档确认（必须）
    auto:    --mode <模式>               显式指定流程模式
    平台:    --runtime-root <path> / --workspace-id <id> / --scan-run-id <id>

  sillyspec progress <cmd>     进度记录（轻量，不强制顺序）
    init | show | set-stage <stage> | add-step <stage> <name> |
    update-step <stage> <name> --status <st> [--output <t>] [--force] | complete-stage <stage> [--force] |
    check | repair [--apply] | validate | reset [--stage X] |
    batch --total N --completed M [--failed F] [--skipped K] | batch --status

  sillyspec wt-commit [--change <名>] -m <信息> [--pathspec-from-file <f>] -- <path...>
                                      worktree 内 per-task 串行化提交（文件锁排队 + 强制显式 pathspec，
                                      防 add -A 卷入并行兄弟 WIP；worktree 内可省 --change，从 cwd 推断）
  sillyspec quicklog commit [--change <quick会话ID>] -m <信息> [--ql <ql-id>]... [-- <额外pathspec...>]
                                      一键收编本会话 QUICKLOG 条目（切片提交：HEAD 基线+本会话条目块，
                                      patches sidecar 一并带上；并行会话条目恢复为工作区未提交态，不夹带）
  sillyspec map <build|diff>        项目地图静态底图：build 产路由表+import 素材 JSON（stdout，
                                     零写入）；diff 按契约 §4 判定 stale 四态写 MAP-INDEX 派生块
  sillyspec eval-report --input <日志> [--type <类型>] [--baseline <json>] [--source-root <dir>] [--json]
                                      评估报告：读会话 JSONL 日志 → 《Agent 工作流效率评估报告》
  sillyspec worktree <cmd>     git worktree 隔离管理（execute 阶段相关）
    create <change> [--base <branch>]   创建隔离 worktree
    apply <change> [--check-only]       校验并应用变更到主工作区
    assess <change>                     风险审计 + 自动 apply
    list | meta <change>                列出 / 读取 meta.json
    cleanup <change> [--force]          清理 worktree
    doctor [--fix] [--stale-hours N]    健康检查 + 修复
        --cleanup-ghosts [--confirm]     归档幽灵 active 记录（db 有行无目录 / 空壳目录 0 文件超 7 天，SS-2/2b）
        --legacy-complete-verify [--change <名>] [--confirm]  verify 阶段已退役（四阶段流转）——为停在 verify 的存量变更一次性盖完成戳（dry-run 默认）
        --prune-cross-worktrees [--confirm]  清跨仓仓幽灵 worktree 注册（目录已删注册残留——dry-run 预览，--confirm 执行 prune；locked 条目只提示）

  sillyspec master <status|branch|start-child|sync-children-bases>   MASTER 编排命令（业务在独立模块 src/master-cli.js / src/master-branch-ops.js）
    status [--change <父包>] [--json] [--push]           MASTER 感知快照（两门同源 + lifecycle + codeAvailable）
    branch create --change <父包> [--repo <key>] [--rebind] [--attest-child <childId>]
                                                         创建/复用集成分支 sillyspec/master/<parentId>（写 base/baseBindings）
    branch sync-main|merge-to-main|drop --change <父包> [--repo <key>] [--force]
                                                         集成分支生命周期：并入 main 增量（线性重放）/ 四元组重验后线性合入 main / 丢弃（--force 打 tag 锚）
    sync-children-bases --change <父包> [--child <id>…]  批量刷新下游子包树基线（sync-base 同路径）
    start-child <child> [--json]                          子包启动准入 + 任务书（绑定 active 版本）+ clean baseline 建树

  sillyspec patch-reanchor --change <名>   归档收口留痕锚点回写主仓（worktree 收口后 apply 重放致 baseline/head 悬空的修复；幂等，doctor 检出时指路至此）

  sillyspec local detect [--dir <path>]   生成本地配置 local.yaml（纯 fs 嗅探，零 token、不跑 scan）
  sillyspec local register-repo <key> <path>  注册跨仓仓到 local.yaml repos: 段（外科手术式写入，其余内容保留）
  sillyspec config [schema] [--json]      打印 local.yaml 全部已知键 + 生效状态 + 读取点（堵外部 agent 配置发现缺口）
  sillyspec config cat [--json]           读取 local.yaml 实际内容（自动定位真实路径，worktree 内解析到主仓）
  sillyspec runtime list [--json]         枚举 .sillyspec/.runtime/ 运行时产物（只读，看手上有哪些证据/状态文件）
  sillyspec watcher alerts --change <名> [--all] [--follow] [--runtime-root <路径>]
                                      哨兵告警查询（watcher 事件流只读可视化；--all 全事件、--follow 2s 轮询持续打印）
  sillyspec watcher timeline --change <名> [--runtime-root <路径>]
                                      变更合成时间线（事件流 × tasks.md × git 提交锚三源真实留痕渲染；活跃/归档变更均可）
  sillyspec dispatch <probe | hint>       SillyHub 派发能力探测 + 策略生成（agent 调用桥，仅渲染不执行 tool）
  sillyspec agent-log [--detect] [--json]  本地 agent 会话日志查询/现场探测（run 命令自动上报平台 POST /api/agent-logs 并本地留底）
  sillyspec diagnose --change <名> [--detect] [--json]
                                      会话取证：只读装配证据包（flow 态/会话日志/摩擦账本/verify-runs/评审轮次）+ 取证任务书（path:line 铁律；报告由执行任务书的 agent 产出）

  sillyspec workflow check <name> [--project <p>] [--change <c>] [--json] [--save]
                                      全局 workflow 校验（--save 归档到 .sillyspec/.runtime/workflow-runs/）
  sillyspec workflow list
  sillyspec gate <stage> --change <name> [--json]      机器门控：阶段能否标记完成（只读）
  sillyspec derive <facet> --change <name> [--json]    单项事实核验（facet: execute-evidence|verify-test|task-reviews|artifacts）
  sillyspec backfill-reviews --change <name> [--adopt] [--json]  缺 review.json 的 task 生成草稿；--adopt 重算代填已有 review 的 base/head 等机械字段（verdict 保留）
  sillyspec review write --change <name> --task task-NN --spec <verdict> --quality <verdict>
                                      [--notes ...] [--evidence ...] [--changed-files a,b] [--force]
                                      单 task review.json 命令式写入：verdict/notes 你给，base/head/changedFiles/diffPaths CLI 代算
  sillyspec symbol-impact --change <name>      生成 symbol-impact.md 逐 task <!--TODO--> 骨架（gate 拒绝未替换占位，防骨架直接过门）
  sillyspec design-init --change <name> [--force]  从 decisions.md 生成 design.md 十四章节骨架（决策追踪表预填；已存在不覆盖）
  sillyspec prefill-refresh --change <name> [--json]  重放三槽预填（design 文件清单/决策追踪表 + task 卡 ids；已确认槽不覆盖，幂等）
  sillyspec fourpiece-init --change <name>     生成 proposal/requirements/decisions 骨架（frontmatter+章节+模板占位；已存在不覆盖）
  sillyspec delta --change <name> [--json]   生成变更 delta.md（Before/Delta/After 三段式聚合；幂等覆盖重跑即刷新）
  sillyspec next                            项目状态探测：输出当前状态 + 下一步命令 + 依据（吸收 continue/resume 手工探测表）
  sillyspec commit [--json]                 智能提交建议：收集 QUICKLOG/已勾 task/阶段产出语义，生成建议 message（只建议不执行）；sillyspec push [--dry-run] [--mode by-change|one|none] [--change <名>] [--no-push] [--undo] [--json]  推送前压扁本地未推送提交并快进推送（默认按变更分段；不改写已推送历史、不 force）
  sillyspec module-impact --change <name>       生成 module-impact.md 骨架（文件×模块归属按 module-map 预填 + 未匹配清单）
  sillyspec scope-audit --change <name> [--json]  变更范围对账：计划×实际三态全表 + 行数（✓ 计划内/⚠️ 计划外/⚠️ 计划未动；quick 会话传 quick-<id> 出归属表；跨仓条目按 local.yaml repos 分仓真实对账——--json 出 repos[] 仓库维度汇总；已归档变更可查——快照记录态；advisory 只读不设门禁）
  sillyspec module-docs-sync --change <name> [--note ...]  diff 归属模块 → sidecar 追加变更索引行 + 卡 updated_at 戳（幂等）
  sillyspec endpoints extract --change <name> [--task task-NN | --all-tasks] [--dir <dir>|--files <a.py,b.js>]  静态扫描路由装饰器生成 endpoints.json
  sillyspec endpoints baseline --change <name> [--spec-dir <path>] [--json]  拍变更前端点基线（幂等不覆盖；worktree 内跑自动锚主仓；归档 delta 端点增删 before 侧）
  sillyspec scan-fix-headers [--project <名>]   scan 文档补 author/created_at header（幂等）
  sillyspec plan-adopt-waves --change <名> [--dry-run]   plan.md Wave 段一键重排为 depends_on 拓扑分组（同步任务总表 W 列，幂等）
  sillyspec workspace add <名> <路径> [--role] [--repo] | remove <名> | status   多项目工作区登记与状态探测
  sillyspec scan-fix-leak --spec-dir <specRoot>  source_root 误写产物搬到平台 specRoot（污染一键修复）
  sillyspec run quick --cancel --change <会话ID> [--ql <ql-id>]  取消误启动的 quick 会话（QUICKLOG 翻已取消 + 挂载行移除）
  sillyspec register-stage-review --change <name> (--stage <brainstorm|plan|execute> | --all) [--from <review.json>] [--refresh-hash] [--json]
                                      生成/adopt stage 级 review.json（docHash 自动算 + 写 marker，治 tier=independent marker 死锁）

  sillyspec doctor [子命令]            进度库健康检查 + 修复（顶层命令，非 worktree doctor）
    （无子命令）                       跑诊断，列出问题
    --align-execute-progress [--change <名>] [--confirm]   基于 plan.md 对齐 execute 派生戳（默认 dry-run）
    --cleanup-remnant [--confirm]      删除 0 字节空占位 db（默认 dry-run，仅 --confirm 落盘）
    --gc-unstamped-runs [--confirm]    回收已归档变更留下的无 change 戳 execute-runs（默认 dry-run）
    --dump-db --path <db 路径>         dump 指定 db 内容到文件（取证用）
    --json                             结构化诊断 + 落盘 .sillyspec/.runtime/doctor-diagnosis.json
  sillyspec modules <rebuild | status | migrate>
  sillyspec taskcard <change> --task task-01[,task-02...] | --all [--force]
                                      生成 Windows 安全 TaskCard 骨架（LF 行尾 + frontmatter 闭合 +
                                      硬校验 9 字段齐全，标题自动取自 plan.md，Edit 填占位符即可）
  sillyspec change-rename <旧变更名> <新变更名>
  sillyspec change-delete <变更名> [--confirm]  删除变更（DB status='deleted' 与归档语义分离 +
                                      移目录 + 清 worktree + 推平台墓碑；默认 dry-run）
  sillyspec checkpoint --change <名> [--diff <sha> [--path <p>]] [--restore <sha>
                                      [--path <p>|--all] --yes] [--delete-ref]
                                      影子存档面：列出 task tick 自动落的存档链，预览/按路径读档
  sillyspec overlap                  查询活跃变更 target-file 声明重叠（advisory——检出即附
                                      worktree 分流与落地序列指引）
  sillyspec knowledge <search "<关键词>" [--limit N] [--include-resolved]（--query 等效）
                        | inspect --id "..."
                        | validate | refresh
                        | propose --title "..." [--body-file <路径>|--body <文本>] --category <name>
                        | inbox [--json]  （知识收件箱：uncategorized 待审清单+基线态）>
  sillyspec platform <connect <url> [--token <t>]
                      | disconnect
                      | sync [--change <name>] | sync-docs [--change <name>]
                      | status | pointer [--cleanup]
                      | approve <change> | reject <change> [--reason <r>]>
  sillyspec pull --spec [--force]         拉取服务器 spec 快照到本地 .sillyspec（打包时刻
                                          快照非实时、无自动同步；进度六表拉取用 platform pull）
  sillyspec docs migrate
  sillyspec dashboard [--port <N>] [--no-open]

全局选项:
  --json              输出 JSON
  --dir <path>        指定项目目录（默认当前目录）
  --spec-dir <path>   指定规范目录（默认 <项目目录>/.sillyspec）
  --tool <name>       指定工具（init 用）
  --no-skills         init：跳过 skills 复制段
  --refresh-instructions  init：只刷新 Agent 指引（全入口：AGENTS.md 节级合并 / CLAUDE.md 旧完整态迁移 / skills / 命令卡；自动备份；不触发安装流程）
  --prune-retired        init 配合 --refresh-instructions：包内已不存在的受管 skill 目录 / 命令卡先备份再删除（默认只报告）
  --interactive, -i   交互式引导
  --version, -v       查看版本

示例:
  sillyspec init
  sillyspec run brainstorm --change 2026-07-03-add-login
  sillyspec flow start --change 2026-07-03-my-fix --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）＋动机与背景详述＋独立一行『成功标准：』＋每行一条『- 可验证标准』>"   # 轻量变更（默认快道，2 次调用；变更名须 YYYY-MM-DD-<简短描述> 日期前缀)
  sillyspec run archive --done --confirm --output "归档完成"   # execute 完成后直接归档（verify 阶段已退役）
  sillyspec run plan --reopen --from-step 2          # 修订 plan，从第 2 步重做
  sillyspec progress show
  sillyspec progress show --all         # 多变更汇总时无信号变更全量单行列出（默认折叠超 8 个）
  sillyspec progress show --json        # 全局总览 envelope（面板/脚本消费）
  sillyspec worktree apply 2026-07-03-add-login
`);
}

// --json 模式输出纪律（design §8 风险表）：machine-interface 的 runGate/runDerive 执行期间，
// 被调模块（validators/task-review/verify-postcheck）的人类可读 console.log 会污染 stdout 破坏 JSON。
// 在整个调用期间把 console.log/info 重定向到 stderr，stdout 留给最终 JSON envelope（D-005@v1）。
async function withJsonOutput(json, fn) {
  if (!json) return fn();
  const origLog = console.log;
  const origInfo = console.info;
  console.log = (...a) => process.stderr.write(a.map(String).join(' ') + '\n');
  console.info = (...a) => process.stderr.write(a.map(String).join(' ') + '\n');
  try {
    return await fn();
  } finally {
    console.log = origLog;
    console.info = origInfo;
  }
}

/**
 * 统一 --json 出口（2026-12-24-agent-blackbox-contract task-03 / FR-01）：gate / derive / progress show / next / handoff
 * 的 --json 结果经 resolveRecovery 补齐 next_actions / resume_command / required_reads / requires_user 后走 emitResult
 * （stdout 唯一 JSON + emitted 标记，兜底不再重复追加）。旧字段经 extra 原位保留；退出码仍以调用方既有 exitCode
 * 为准（D-013@v1：语义不变——码表 exit 只做缺省，调用方显式码优先）。
 */
async function emitJsonResult(resultObj, exitCode, { change = null, stage = null, command = null, cwd = process.cwd() } = {}) {
  const reasonCode = resultObj?.reason_code ?? resultObj?.reasonCode ?? null;
  let recovery = null;
  try {
    recovery = await resolveRecovery({ changeName: change || resultObj?.change || null, stage: stage || resultObj?.stage || null, reasonCode, command: command || resultObj?.command || null, cwd });
  } catch { /* 恢复现算失败不阻塞输出：字段回落空值 */ }
  const status = resultObj?.status || (resultObj?.ok === false ? 'blocked' : 'ok');
  const full = buildResult({
    command: command || resultObj?.command || null,
    change: change || resultObj?.change || null,
    stage: stage || resultObj?.stage || null,
    status,
    reasonCode: status === 'ok' ? null : (reasonCode || 'unclassified_blocked'),
    reason: (Array.isArray(resultObj?.errors) && resultObj.errors[0]) || resultObj?.reason || '',
    nextActions: (Array.isArray(resultObj?.next_actions) && resultObj.next_actions.length) ? resultObj.next_actions : (recovery?.next_actions || []),
    resumeCommand: resultObj?.resume_command || recovery?.resume_command || null,
    requiredReads: (Array.isArray(resultObj?.required_reads) && resultObj.required_reads.length) ? resultObj.required_reads : (recovery?.required_reads || []),
    requiresUser: resultObj?.requires_user ?? recovery?.requires_user ?? null,
    errors: Array.isArray(resultObj?.errors) ? resultObj.errors : [],
    warnings: Array.isArray(resultObj?.warnings) ? resultObj.warnings : [],
    extra: { ...resultObj },
  });
  emitResult(full, { json: true });
  if (exitCode !== undefined && exitCode !== null) process.exitCode = exitCode;
  return full;
}

// quick 通道直接退役（2026-09-25-quick-channel-retire）：CLI 入口预门——拦「新会话启动形态」的
// quick 调用。必须在 process entry 层拒绝：run/command.js 对新会话的 id 生成 / owner.json 落盘 /
// 「📌 已建立」公告都发生在 runStage 之前，晚于此处拒绝会留幻影会话残留（违背零副作用承诺）。
// 放行面（在途收尾与校验路径，全部先于 command.js 会话建立、零副作用）：
//   ① --done/--cancel/--status/--skip/--reset/--reopen/--help——收尾/只读/帮助
//   ② --change quick-<8hex>——在途续跑（指向不存在会话的由 stage.js 第二道网拒绝）
//   ③ 含「新启合法集」之外旗标的形态——未知旗标由 command.js 未知参数校验 exit 2（该校验
//      2026-09-19 已上移至会话建立之前），放行不产生副作用；漏放行的合法收尾形态同理被
//      stage.js 兜底网拒绝。进程内直调 runCommand 的入口不经此门，亦由 stage.js 兜底。
const QUICK_FRESH_START_FLAGS = new Set([
  '--input', '--linked-changes', '--files', '--file-notes',
  '--allow-new', '--allow-delete', '--force-baseline',
  '--non-interactive', '--interactive', '--session',
  '--json', '--dir', '--spec-dir', '--spec-root', '--runtime-root', '--workspace-id',
  '--skip-approval', '--no-docs', '--confirm-mode',
])
function refuseRetiredQuickFreshStart(stageArgs) {
  const flags = stageArgs.slice(1).filter((a) => String(a).startsWith('-'))
  const passThrough = flags.some((f) => !QUICK_FRESH_START_FLAGS.has(f))
    || (() => {
      const i = stageArgs.indexOf('--change')
      return i !== -1 && /^quick-[0-9a-f]{8}$/.test(String(stageArgs[i + 1] || ''))
    })()
  if (passThrough) return false
  console.error('❌ quick 通道已退役，不再接受新会话（v3.30.0 起）。')
  // 可照抄实例（2026-10-05-input-teach-copyable）：引号内换行合法，行级 trim 容忍缩进
  console.error('   新工作请走轻量变更（--input 引号内换行合法，下例可照抄）：')
  console.error('   sillyspec flow start --change <YYYY-MM-DD-名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景')
  console.error('')
  console.error('   成功标准：')
  console.error('   - <可验证标准>"')
  console.error('   升级前进行中的 quick 会话仍可收尾：sillyspec run quick --change <会话ID> 续跑 / --done 收口 / --cancel 取消。')
  process.exit(1)
}

/**
 * 全局输出收集器（2026-10-21-protocol-tax FR-03）。
 *
 * 收编会话考古（z1）发现的 agent 自发模式：44/48 次把 CLI 输出重定向进日志再 tail 尾部——
 * 工具精心生成的规则大半没进上下文，且 shell 包装会掩蔽真实退出码。内建后：全文落
 * --out-file 文件、stdout 只回提示行+尾 N 行（--tail，默认 40），退出码零拦截（失败信息
 * 进尾行或全文件，不丢）。
 *
 * 实现要点：
 * - 拦截点选 process.stdout.write/process.stderr.write（console.log/error 底层同路，
 *   JSON envelope 直写 process.stdout 的命令也被覆盖；stdio:'inherit' 的子进程直写 fd
 *   不经此层——已知豁免面，退出码不受影响）。
 * - exit 钩子同步落盘+尾行输出用 fs.writeSync 直写 fd（exit 期 pipe 异步写会丢）。
 * - 观测面优先、绝不改变命令成败：写文件失败退化为全量打印；收集器任何异常不影响退出码。
 */
function installOutFileRedirect(outFile, tailN) {
  const entries = [];
  const push = (chunk) => { entries.push(typeof chunk === 'string' ? chunk : chunk.toString()); return true; };
  process.stdout.write = push;
  process.stderr.write = push;
  process.on('exit', () => {
    const full = entries.join('');
    let wrote = true;
    try { writeFileSync(outFile, full); } catch { wrote = false; }
    if (!wrote) {
      try {
        writeSync(2, `⚠️ --out-file 写入失败（${outFile}）——改为全量打印：\n`);
        writeSync(1, full);
      } catch { /* exit 期 best-effort */ }
      return;
    }
    const lines = full.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const tail = lines.slice(-tailN);
    try {
      writeSync(1, `📄 全文已写 ${outFile}（${lines.length} 行，尾 ${tail.length} 行）：\n`);
      if (tail.length) writeSync(1, tail.join('\n') + '\n');
    } catch { /* exit 期 best-effort */ }
  });
}

/**
 * session-pin 写入白名单单一源（2026-12-18-shared-repo-change-ownership task-04 / FR-03）：
 * 变更写入类命令 → { change, command }；只读查询 → null（禁写 pin，防只读命令误切 pin）。
 * 白名单：flow start|done|approve|reject|amend-draft；run <stage> --done/--answer 与顶层 stage 别名同形态；
 * task tick|done；review write；decisions add；worktree apply|cleanup；module-impact 带 --change（写文件形态）。
 * @param {string} command
 * @param {string[]} argv filteredArgs（全局旗标已剥出；--change 仍在其中）
 */
function sessionPinTarget(command, argv) {
  const changeOf = () => {
    const i = argv.indexOf('--change')
    if (i !== -1 && argv[i + 1] && !String(argv[i + 1]).startsWith('-')) return String(argv[i + 1])
    const eq = argv.find((a) => String(a).startsWith('--change='))
    return eq ? String(eq).slice('--change='.length) : null
  }
  const sub = argv[1]
  const STAGES = new Set(['brainstorm', 'plan', 'execute', 'archive', 'auto', 'verify'])
  const mutatingFlag = argv.includes('--done') || argv.includes('--answer')
  let mutating = false
  if (command === 'flow' && ['start', 'done', 'approve', 'reject', 'amend-draft'].includes(sub)) mutating = true
  else if (command === 'run' && STAGES.has(sub) && mutatingFlag) mutating = true
  else if (STAGES.has(command) && mutatingFlag) mutating = true
  else if (command === 'task' && ['tick', 'done'].includes(sub)) mutating = true
  else if (command === 'review' && sub === 'write') mutating = true
  else if (command === 'decisions' && sub === 'add') mutating = true
  else if (command === 'worktree' && ['apply', 'cleanup'].includes(sub)) mutating = true
  else if (command === 'module-impact' && changeOf()) mutating = true
  if (!mutating) return null
  const change = changeOf()
  return change ? { change, command: [command, sub].filter(Boolean).join(' ') } : null
}

async function main() {
  const args = process.argv.slice(2);

  if (args[0] === '--version' || args[0] === '-v') {
    console.log(getVersion());
    process.exit(0);
  }

  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    printUsage();
    process.exit(0);
  }
  // 命令自描述轻路径（2026-12-24-agent-blackbox-contract task-03 / FR-04）：`sillyspec help [<命令>] [--json]`
  // 从 COMMAND_HELP 单源渲染；在未初始化目录硬拦与重路径加载之前处理——纯静态表零副作用，哪都能跑。
  // 未知命令 exit 1 + unknown_command + 指向无参 help（与 default 分支同款语义，D-013@v1）。
  if (args[0] === 'help') {
    const { renderHelp, COMMAND_HELP, COMMAND_ALIASES } = await import('./command-registry.js');
    const helpJson = args.includes('--json');
    const helpTarget = args[1] && !String(args[1]).startsWith('-') ? String(args[1]) : null;
    const helpCanonical = helpTarget ? (COMMAND_ALIASES[helpTarget] || helpTarget) : null;
    const helpKnown = !helpTarget || Boolean(COMMAND_HELP[helpCanonical]);
    const helpUnknown = () => buildResult({
      command: 'help', change: null, reasonCode: 'unknown_command', reason: `未知命令: ${helpTarget}`,
      nextActions: [{ description: '列出全部顶层命令', command: 'sillyspec help', requires_user: false }],
      resumeCommand: 'sillyspec help', errors: [`未知命令: ${helpTarget}`],
    });
    if (helpJson) {
      if (helpKnown) {
        const card = helpCanonical ? COMMAND_HELP[helpCanonical] : null;
        emitResult({ ...buildResult({ command: 'help' }), target: helpCanonical, card: card || null, commands: card ? undefined : Object.entries(COMMAND_HELP).map(([n, c]) => ({ name: n, summary: c.summary })) }, { json: true });
      } else {
        emitResult(helpUnknown(), { json: true });
      }
      process.exit(helpKnown ? 0 : 1);
    }
    if (!helpKnown) {
      for (const l of renderHelp(helpTarget)) console.error(l);
      emitResult(helpUnknown(), { json: false });
      process.exit(1);
    }
    for (const l of renderHelp(helpTarget)) console.log(l);
    process.exit(0);
  }

  // E22：重路径统一加载（轻路径 --version/help 已早退，未付此税）。
  const { ProgressManager, resolvePlatformSpecDir, resolvePlatformOpts } = await import('./progress.js');
  const { didYouMean, assertSafeChangeName, assertDatedChangeName, resolveSpecDir, detectWorktreeSpecDrift, detectCwdInsideWorktree, ancestorSpecDirs, resolveUninitCwdGate } = await import('./run/shared.js');

  // 解析全局选项
  let json = false;
  let saveWorkflowRunFlag = false;
  let targetDir = process.cwd();
  let specDir = null;
  let tool = null;
  // --tool 多值收集（逗号分隔 + 重复 flag）；空数组 = 未提供，cmdInit 侧自动检测
  const toolValues = [];
  let interactive = false;
  let forceCards = false;
  // init 专属：--no-skills 跳过 skills 复制段（platform init 勿污染项目内工具目录）
  let noSkills = false;
  // init 专属：--refresh-instructions 只刷新 Agent 指引文件（2026-12-24-agent-instructions-refresh）
  let refreshInstructions = false;
  // init 专属：--prune-retired 配合 refresh 把退役受管件备份后删除（2026-12-24-instruction-capability-sync，D-006@v1）
  let pruneRetired = false;
  // 平台模式 flag（init 落平台指针用；非 init 命令时忽略——runCommand 自行解析 filteredArgs）
  let platformWorkspaceId = null;
  let platformRuntimeRoot = null;
  // 全局输出收集器（2026-10-21-protocol-tax FR-03）：--out-file <路径> / --tail N
  let outFileRedirect = null;
  let outFileTailLines = null;
  const filteredArgs = [];

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') {
      json = true;
    } else if (args[i] === '--save') {
      saveWorkflowRunFlag = true;
    } else if (args[i] === '--dir' && args[i + 1] && !args[i + 1].startsWith('--')) {
      targetDir = resolve(args[i + 1]);
      i++;
    } else if (args[i] === '--spec-dir' && args[i + 1] && !args[i + 1].startsWith('--')) {
      specDir = resolve(args[i + 1]);
      i++;
    } else if (args[i] === '--tool' && args[i + 1] && !args[i + 1].startsWith('--')) {
      // 多值支持：逗号分隔（--tool claude,codex）与重复 flag（--tool a --tool b）都收集进数组
      for (const v of args[i + 1].split(',')) {
        const t = v.trim();
        if (t) toolValues.push(t);
      }
      i++;
    } else if (args[i] === '--force-cards') {
      // 流程命令卡强制覆盖（2026-09-21-flow-command-cards）：跳过手改保护分支
      forceCards = true;
    } else if (args[i] === '--no-skills') {
      // init 专属：跳过 skills 复制段（吞进变量，不透传 filteredArgs）
      noSkills = true;
    } else if (args[i] === '--refresh-instructions') {
      // init 专属：只刷新 Agent 指引文件（专用路径，不走安装流程）
      refreshInstructions = true;
    } else if (args[i] === '--prune-retired') {
      // init 专属：退役受管件备份后删除（吞进变量，不透传 filteredArgs；键名 pruneRetired 跨任务钉死）
      pruneRetired = true;
    } else if (args[i] === '--workspace-id' && args[i + 1] && !args[i + 1].startsWith('--')) {
      // 平台模式专属 flag（init 落平台指针用；--runtime-root/--scan-run-id 保持在
      // filteredArgs 由 runCommand 解析，init 侧只需要 workspaceId 作为平台信号 + runtimeRoot）
      platformWorkspaceId = args[i + 1];
      filteredArgs.push(args[i], args[i + 1]);
      i++;
    } else if (args[i] === '--runtime-root' && args[i + 1] && !args[i + 1].startsWith('--')) {
      platformRuntimeRoot = resolve(args[i + 1]);
      filteredArgs.push(args[i], args[i + 1]);
      i++;
    } else if (args[i] === '--out-file' && args[i + 1] && !args[i + 1].startsWith('--')) {
      // 全局输出收集器（2026-10-21-protocol-tax FR-03）：全文落文件、stdout 只回尾 N 行
      outFileRedirect = resolve(args[i + 1]);
      i++;
    } else if (args[i] === '--tail' && args[i + 1] && /^\d+$/.test(args[i + 1]) && parseInt(args[i + 1], 10) > 0) {
      outFileTailLines = parseInt(args[i + 1], 10);
      i++;
    } else if (args[i] === '--interactive' || args[i] === '-i') {
      interactive = true;
    } else if (args[i] === '--allow-worktree-cwd') {
      // worktree cwd 硬拦逃生门：默认阻止在 .sillyspec/.runtime/worktrees/* 内跑 CLI，
      // 此 flag 显式放行（坑 worktree-cwd-silent-split）
    } else if (args[i] === '--list' || args[i] === '-l') {
      filteredArgs.push('--list');
    } else {
      filteredArgs.push(args[i]);
    }
  }

  // F3：--interactive（全局 flag，被上面吞进 interactive 变量）与 --non-interactive（透传到 filteredArgs）
  // 语义相反，同时给是矛盾。在此层检测（command.js 看不到 --interactive）。
  if (interactive && filteredArgs.includes('--non-interactive')) {
    console.error('❌ --non-interactive 与 --interactive 互斥（一个禁用交互、一个强制交互），请只保留一个。');
    process.exit(2);
  }

  // --out-file/--tail 校验与安装（2026-10-21-protocol-tax FR-03）：必须在任何命令输出之前装好
  if (outFileTailLines !== null && outFileRedirect === null) {
    console.error('❌ --tail 需与 --out-file 同用（控制 --out-file 模式下 stdout 尾部行数，默认 40）。');
    process.exit(2);
  }
  if (outFileRedirect) installOutFileRedirect(outFileRedirect, outFileTailLines ?? 40);

  // ── 旧布局迁移（2026-10-18 runtime-relayout）：per-change 散文件入 state/、可删产物入 temp/。
  // 每次入口跑一遍（幂等：已收敛后 readdir 一轮零写入）；fail-open 绝不阻断命令。
  // init 除外——目标仓尚无 .sillyspec 可迁。resolveEffectiveDir 是函数声明（提升后可调）。
  if (filteredArgs[0] !== 'init') {
    try {
      const { migrateRuntimeLayout } = await import('./runtime-paths.js')
      const roots = new Set()
      const direct = join(specDir || join(targetDir, '.sillyspec'), '.runtime')
      roots.add(direct)
      if (!existsSync(direct)) {
        try { roots.add(join(resolveEffectiveDir(targetDir), '.sillyspec', '.runtime')) } catch { /* cwd 无仓 = 无可迁 */ }
      }
      try {
        const po = resolvePlatformOpts(targetDir)
        if (po && po.runtimeRoot) roots.add(po.runtimeRoot)
      } catch { /* 平台指针不可达 = 无平台侧可迁 */ }
      for (const rt of roots) migrateRuntimeLayout(rt)
    } catch { /* 迁移失败不阻断任何命令 */ }
  }

  const command = filteredArgs[0];
  // 主入口兜底（2026-12-24-agent-blackbox-contract task-03 / D-004@v1 / D-013@v1）：只注册 exit 钩子——任何非零退出且
  // 未经 emitResult 显式输出时，stderr 尾部补「下一步」（--json 为 sillyspec_result 单行，D-010@v1）；
  // --out-file 模式跳过（D-014@v1）；安装失败不影响命令本体。
  try {
    const fbIdx = filteredArgs.indexOf('--change');
    mainCommand = command || null;
    mainJson = json;
    mainChange = fbIdx >= 0 ? filteredArgs[fbIdx + 1] : null;
    installResultFallback({ json, command: mainCommand, change: mainChange, outFile: Boolean(outFileRedirect) });
  } catch { /* 兜底安装 fail-open */ }
  // 2026-11-30-command-registry：命令→变更名参数形态单源，分发前统一消毒（命令内既有断言保留，
  // 幂等双保险；拒绝经 usage 标记由 main catch 统一 exit 2）。
  {
    const { validateRegistryCommand } = await import('./command-registry.js')
    validateRegistryCommand(command, filteredArgs)
  }
  // 支持 sillyspec init /path/to/project 语法：如果第二个参数看起来像路径，当作 targetDir
  if (command === 'init' && filteredArgs[1] && !filteredArgs[1].startsWith('-')) {
    targetDir = resolve(filteredArgs[1]);
    filteredArgs.splice(1, 1);
  }
  // ── 自动纠正 cwd ──
  // 当 agent 在 worktree 内跑 pnpm 等工具后 shell cwd 可能被改变，
  // 导致 sillyspec 命令找不到 .sillyspec。此函数尝试从 git root 解析。
  function resolveEffectiveDir(baseDir) {
    if (existsSync(join(baseDir, '.sillyspec'))) return baseDir
    // QUAL-01 收口：原 execSync 字符串拼接（经 shell）→ git-helper 数组形式
    const r = safeGit(baseDir, ['rev-parse', '--show-toplevel'])
    if (r.value && existsSync(join(r.value, '.sillyspec'))) return r.value
    // P1-1 第四层锚定（2026-09-02 跨 agent 工单）：.sillyspec 被 gitignore 的仓，linked worktree
    // 内无 .sillyspec 副本 → 上面两级全 miss，返回 baseDir 会在 worktree 里新建分裂进度库
    // （run 链路的 D-03 守卫只覆盖「有副本」场景、quick drift 守卫只覆盖「已有 session guard」
    // 场景，均拦不住新会话）。判据与 worktree.js detectIsolation/_resolveMainRepoRoot 同源：
    // --git-dir ≠ --git-common-dir 且非 submodule = linked worktree → common-dir 父目录即主仓根。
    const gd = safeGit(baseDir, ['rev-parse', '--git-dir'])
    const gcd = safeGit(baseDir, ['rev-parse', '--git-common-dir'])
    const superProj = safeGit(baseDir, ['rev-parse', '--show-superproject-working-tree'])
    if (gd.value && gcd.value && gd.value !== gcd.value && !superProj.value) {
      // common-dir 可能是相对路径，须相对 baseDir 绝对化（与 worktree.js _resolveMainRepoRoot 同坑同解）
      const absCommonDir = resolve(baseDir, gcd.value)
      if (existsSync(absCommonDir)) {
        const mainRoot = dirname(absCommonDir)
        if (mainRoot !== baseDir && existsSync(join(mainRoot, '.sillyspec'))) {
          console.warn(`⚠️ cwd 位于 linked worktree，进度库已自动锚定主仓：${mainRoot}（治 worktree 分裂进度库，P1-1）。如确要在 worktree 内独立建进度库，请显式 --spec-dir。`)
          return mainRoot
        }
      }
    }
    return baseDir
  }

  // let：下方未初始化目录硬拦命中祖先链时重锚定到 spec 根（治裸 join(dir,'.sillyspec')
  // 调用点如 review status rsSpecBase 的子目录漂移；resolveEffectiveDir 系本就上溯，变为无操作）
  let dir = targetDir;

  if (command === 'init' && !existsSync(dir)) {
    const { mkdirSync } = await import('fs');
    mkdirSync(dir, { recursive: true });
  }

  if (!existsSync(dir)) {
    console.error(`❌ 目录不存在: ${dir}`);
    process.exit(1);
  }

  // ── worktree cwd 锚定（坑 worktree-cwd-silent-split 硬拦 → 坑 cli-cwd-coupling 拦→导，
  // 2026-10-20-cli-worktree-cwd-anchor）──
  // Bash cwd 残留让 agent 误在 worktree 内跑 sillyspec（生产实证会话 47e2ff1a 三次被拦、每次
  // 1-2 个交互来回）。守卫建议的事（cd 回主仓根重跑）自动做掉：⚠️警告 + 重锚定主仓根执行——
  // 写入恒落主仓（单源不变量延续，worktree 副本零 CLI 写入）；刻意以本 worktree 作独立实例跑
  // 的显式路径（--allow-worktree-cwd --spec-dir）在警告中原样保留；wt-commit 豁免不变。
  if (!args.includes('--allow-worktree-cwd') && command !== 'wt-commit' && command !== 'push') {
    const guardDir = args.includes('--dir') ? dir : process.cwd();
    const wtInfo = detectCwdInsideWorktree(guardDir);
    if (wtInfo) {
      const wtSpecDir = (ancestorSpecDirs(guardDir)[0]) || join(guardDir, '.sillyspec');
      console.warn(`\n⚠️ cwd 在隔离 worktree 内（${wtInfo.changeName}）：${guardDir}`);
      console.warn(`   已自动锚定主仓根执行：${wtInfo.mainRepoRoot}（进度库/变更状态以主仓单源为准——坑 worktree-cwd-silent-split / cli-cwd-coupling 拦→导）。`);
      console.warn(`   如确需以本 worktree 作独立实例跑（整行照贴）：`);
      console.warn(`   sillyspec ${args.join(' ')} --allow-worktree-cwd --spec-dir "${wtSpecDir}"`);
      dir = wtInfo.mainRepoRoot;
      // 评审 P2 清偿：显式 --spec-dir 指进同一 worktree（无逃生 flag）时一并锚定——否则警告
      // 「已锚定主仓根」半真，写入仍可落 worktree 副本 .sillyspec（旧硬拦对该组合是全拦的，
      // 锚定语义必须覆盖同款面）；刻意独立实例跑走 --allow-worktree-cwd（跳过整个守卫）。
      if (specDir) {
        const sdInfo = detectCwdInsideWorktree(specDir);
        if (sdInfo && sdInfo.worktreeRoot === wtInfo.worktreeRoot) {
          console.warn(`   ⚠️ --spec-dir 指向同一 worktree（${specDir}）——已一并锚定主仓 spec 根。`);
          specDir = join(wtInfo.mainRepoRoot, '.sillyspec');
        }
      }
    }
  }

  // ── 未初始化目录硬拦（坑：agent 在未初始化/错误目录跑非 init 命令，fail-soft 散点报错不说
  //    正确 cwd——实测 status 在未初始化目录提示可开变更、flow start 到 local.yaml 才报错、
  //    knowledge 只报参数错，agent 多轮试错）──
  //    判定与豁免清单收敛在 run/shared.js resolveUninitCwdGate（单一真相源，测试直测）；
  //    平台 pointer/接管声明/显式 --spec-dir/平台 flag 由其判 skip（平台项目不受本门误拦）。
  //    未初始化目录无 ground truth——文案只给锚点（git root）与三条出路，不断言唯一正确 cwd。
  // flow 帮助请求（2026-11-26-flow-help-flag-shortcircuit）：flow 族的帮助请求（子命令带 --help/-h、
  // flow 自身带、裸词 help）在 cmdFlow 入口零副作用短路（先于平台指针解析与任何落盘），未初始化
  // 目录下也放行到命令层打印用法。判定复用 flow.js 的 isFlowHelpInvocation——与命令层短路同一
  // 谓词（评审 P2：此前此处另写一份只认旗标，漏了裸词 help 形态）。只对已具备该短路的命令族
  // 声明——其余命令的帮助分支按子命令位判定，在此放行会让它们在未初始化目录走进真实执行路径。
  let flowHelpRequest = false;
  if (command === 'flow') {
    const { isFlowHelpInvocation } = await import('./flow.js');
    flowHelpRequest = isFlowHelpInvocation(filteredArgs[1] || '', filteredArgs.slice(2));
  }
  const uninitGate = resolveUninitCwdGate(command, {
    dir,
    specDir,
    // --spec-root 同为平台显式意图（平台模式首扫 run scan --spec-root 在无 pointer 的新目录
    // 合法运行，spec 恒在仓外）——与 --workspace-id/--runtime-root 一并越过本门
    platformFlags: platformWorkspaceId || platformRuntimeRoot || filteredArgs.includes('--spec-root'),
    helpRequest: flowHelpRequest,
  });
  if (uninitGate.verdict === 'block') {
    console.error(`\n❌ 当前目录未初始化（${dir}）：${uninitGate.gitRoot
      ? `已上溯祖先链至 git root（${uninitGate.gitRoot}）`
      : '已上溯祖先链（当前不在 git 仓内）'}未找到 .sillyspec，平台指针亦无。`);
    console.error('   非 init/scan 类命令需要已初始化的项目根。');
    console.error('   修复：① cd 回项目根（含 .sillyspec 的目录）再跑；② 新项目先 sillyspec init（棕地项目 sillyspec scan）；③ 或 --spec-dir <路径> 显式指定 .sillyspec 位置。');
    console.error('   查询/诊断类命令（status/doctor/progress/next/knowledge 等）不受此拦。');
    // 跨仓精确指路（2026-10-12-cli-friction-signal）：register-repo 登记过的子仓跑 CLI——
    // 通用三出路之上叠加登记事实与工作区路径（dogfood：三连跑错目录靠人工发现）。无标记零变化。
    if (uninitGate.crossRepo) {
      console.error(`   🎯 此仓已登记为 SillySpec 工作区的跨仓${uninitGate.crossRepo.key ? `「${uninitGate.crossRepo.key}」` : ''}——工作区根：${uninitGate.crossRepo.workspace}`);
      console.error(`      请回工作区根运行本命令，或 --dir "${uninitGate.crossRepo.workspace}" 显式指定。（标记：${uninitGate.gitRoot}/.git/sillyspec-crossrepo.json）`);
    }
    process.exit(2);
  }
  if (uninitGate.verdict === 'pass' && uninitGate.anchor && resolve(dir) !== uninitGate.anchor) {
    console.log(`ℹ️ cwd 在子目录（${dir}），已锚定到项目根：${uninitGate.anchor}（spec 解析与产物落点以项目根为准）`);
    dir = uninitGate.anchor;
  }

  // ── 指引新鲜度全局提示（2026-12-24-instruction-capability-sync，D-012@v1）──
  // 非 init 命令在 dir 完成 cwd/worktree 锚定后、分发前：指引落后（AGENTS.md 旧版 / CLAUDE.md 旧完整态 /
  // skills 无锚或旧版 / 命令卡旧版）→ stderr 恰一行指向刷新命令——发现点从 flow start 单点前移到每条命令。
  // --out-file 模式整体静默：其收集器接管 stdout/stderr，催修行会混入平台消费产物。任何异常吞掉不阻断。
  if (command !== 'init' && !outFileRedirect) {
    try {
      const { instructionFreshnessHint } = await import('./instruction-freshness.js');
      const { getVersion: _gv } = await import('./version.js');
      const _hint = instructionFreshnessHint(dir, { currentVersion: _gv() });
      if (_hint) console.error(_hint);
    } catch { /* 提示面不阻断命令 */ }
  }

  // ── session-pin 写入白名单（2026-12-18-shared-repo-change-ownership task-04 / FR-03 / D-003@v4）──
  // 仅「变更写入类命令」把本会话最近操作的变更写入 session-pin（PreToolUse 钩子据此绑定 claim.change，
  // resolver 仅在 change 绑定成立或唯一声明者时认领）；只读查询（status / progress show / flow status|diff /
  // gate / handoff / knowledge search / map / doctor / platform status…）禁止写 pin——否则只读命令会把 pin
  // 切到别的变更，让后续 claim 绑错变更。TTL 30min（读侧判）；claimSessionId 解析链与 resolver 同序。
  try {
    const pin = sessionPinTarget(command, filteredArgs)
    if (pin) {
      const claimSessionId = process.env.CLAUDE_CODE_SESSION_ID || process.env.SILLYSPEC_SESSION_ID || null
      if (claimSessionId) {
        const { writeSessionPin } = await import('./write-claims.js')
        const pinSpecBase = resolveSpecDir(dir, specDir && typeof specDir === 'string' ? { specDir } : undefined)
        writeSessionPin({ specBase: pinSpecBase, claimSessionId, change: pin.change, command: pin.command })
      }
    }
  } catch { /* pin 写入 fail-open：不得影响命令本体 */ }

  switch (command) {
    case 'init': {
      // 帮助短路（2026-12-25-workspace-bootstrap-consistency FR-02）：`init --help/-h` 此前落入
      // cmdInit 真实执行初始化（改写 AGENTS.md/CLAUDE.md/skills）——纯查询意图不得带写盘副作用。
      // 与 `sillyspec help init` 同卡输出后退出，不进入 cmdInit。
      if (filteredArgs.slice(1).some((a) => a === '--help' || a === '-h')) {
        const { renderHelp } = await import('./command-registry.js');
        for (const l of renderHelp('init')) console.log(l);
        break;
      }
      await (await import('./init.js')).cmdInit(dir, { tool, tools: toolValues.length > 0 ? toolValues : null, interactive, specDir, noSkills, forceCards, refreshInstructions, pruneRetired, platformOpts: (platformWorkspaceId || platformRuntimeRoot) ? { workspaceId: platformWorkspaceId, runtimeRoot: platformRuntimeRoot } : null });
      break;
    }
    case 'setup':
      const setupList = filteredArgs.includes('--list') || filteredArgs.includes('-l');
      await (await import('./setup.js')).cmdSetup(dir, { json, list: setupList });
      break;
    case 'map': {
      // 2026-11-10-map-cli-basemap task-03：项目地图静态底图（MASTER 子变更 2）。
      // build=素材生成器（stdout JSON，零写入 D-001@v1）；diff=stale 四态判定写派生块。
      const mapSub = filteredArgs[1];
      const mapDirIdx = filteredArgs.indexOf('--dir');
      const mapDir = mapDirIdx >= 0 && filteredArgs[mapDirIdx + 1] && !String(filteredArgs[mapDirIdx + 1]).startsWith('--') ? filteredArgs[mapDirIdx + 1] : dir;
      if (mapSub === 'build') {
        const { runMapBuild } = await import('./map-build.js');
        process.exit(await runMapBuild(mapDir, { json: filteredArgs.includes('--json') }));
      } else if (mapSub === 'diff') {
        const { runMapDiff } = await import('./map-diff.js');
        const baseIdx = filteredArgs.indexOf('--base');
        const base = baseIdx >= 0 && filteredArgs[baseIdx + 1] && !String(filteredArgs[baseIdx + 1]).startsWith('--') ? filteredArgs[baseIdx + 1] : undefined;
        process.exit(await runMapDiff(mapDir, { base, dryRun: filteredArgs.includes('--dry-run') }));
      } else {
        console.error("用法: sillyspec map build [--dir <项目根>] [--json] | sillyspec map diff [--dir <项目根>] [--base <commit>] [--dry-run]");
        process.exit(2);
      }
      break;
    }
    case 'eval-report': {
      const { cmdEvalReport } = await import('./eval-report.js');
      process.exit(await cmdEvalReport(dir, filteredArgs.slice(1), { json }));
      break;
    }
    case 'progress': {
      const pm = new ProgressManager({ specDir: resolvePlatformSpecDir(dir, specDir) });
      const progDir = specDir ? dir : resolveEffectiveDir(dir);
      const subCommand = filteredArgs[1];
      const stageIdx = filteredArgs.indexOf('--stage');
      const stage = stageIdx >= 0 && filteredArgs[stageIdx + 1] && !String(filteredArgs[stageIdx + 1]).startsWith("--") ? filteredArgs[stageIdx + 1] : null;
      // 解析 --change 参数
      const progChangeIdx = args.indexOf('--change');
      const progChangeName = progChangeIdx >= 0 && args[progChangeIdx + 1] && !String(args[progChangeIdx + 1]).startsWith("--") ? args[progChangeIdx + 1] : null;
      // 与 run 入口同源消毒（防路径穿越；progress 下游 completeStage 写 history 文件名拼 change 名）
      if (progChangeName) assertSafeChangeName(progChangeName, '--change 变更名');

      switch (subCommand) {
        case 'init':
          pm.init(progDir);
          break;
        case 'status':
        case 'show': {
          // --json：全局总览 envelope（machine-interface，2026-09-02 单一状态源）——多变更
          // 列表 + 进度/ghost/stall 标记，供 SillyHub 面板 / 跨 agent 程序化消费（与 dump 的
          // 单变更视角互补）。overview 是纯数据方法不发 console，stdout 直接留 JSON，无需劫持。
          if (json) {
            const { runStatusOverview } = await import('./machine-interface.js');
            const { envelope, exitCode } = runStatusOverview({ cwd: progDir, specBase: resolvePlatformSpecDir(dir, specDir) });
            // 统一 --json 出口（task-03）：旧 envelope 字段原位 + CliResult 字段经 resolveRecovery 补齐，退出码不变
            await emitJsonResult(envelope, exitCode, { command: 'progress show', cwd: progDir });
            break;
          }
          pm.show(progDir, progChangeName, { all: filteredArgs.includes('--all') });
          // 预览出口（2026-09-23-watcher-preview-progress task-03 / FR-04）：--preview 在默认
          // 输出后追加 watcher 预览段（带「预览」徽标与证据引用）；缺省零行为变化（保险丝外显式通道）。
          if (filteredArgs.includes('--preview') && progChangeName) {
            const { readPreviewProgress } = await import('./progress.js');
            const pv = readPreviewProgress(resolvePlatformSpecDir(dir, specDir) || join(progDir, '.sillyspec'), progChangeName);
            console.log('');
            if (!pv.exists || pv.stages.length === 0) {
              console.log('👀 预览：无 watcher 预览行（变更未注册/库缺失/尚无投影）');
            } else {
              console.log(`👀 预览（watcher 推断，authority='watcher'——非流程真相，CLI --done 才是）：${pv.stages.length} 行`);
              for (const r of pv.stages) {
                const files = r.evidence && Array.isArray(r.evidence.files) ? r.evidence.files.join('/') : '';
                console.log(`   [预览] ${r.stage} → ${r.status}${files ? `（依据：${files}${r.evidence && r.evidence.changed ? ' 本拍有变化' : ''}）` : ''}`);
              }
            }
          }
          break;
        }
        case 'check': {
          const result = pm.checkConsistency(progDir, progChangeName);
          // checkConsistency 只返回 {ok, issues, warnings}，不打印——必须在此输出，
          // 否则 agent 跑只读健康检查得到一片寂静，无法分辨「正常」还是「已损坏」。
          if (!result || result.ok) {
            console.log(`✅ 状态一致性检查通过${progChangeName ? `（变更 ${progChangeName}）` : '（所有变更）'}`);
          } else {
            console.error(`❌ 状态一致性检查发现问题（${result.issues?.length || 0} 项）：`);
            for (const issue of (result.issues || [])) console.error(`   - ${issue}`);
            console.error(`   修复：sillyspec progress repair${progChangeName ? ` --change ${progChangeName}` : ''}（先 dry-run 看可修项，加 --apply 执行）`);
          }
          break;
        }
        case 'repair': {
          const repairApply = filteredArgs.includes('--apply');
          pm.repairConsistency(progDir, { apply: repairApply, changeName: progChangeName });
          break;
        }
        case 'validate':
          pm.validate(dir, progChangeName);
          break;
        case 'reset':
          pm.reset(dir, stage, progChangeName);
          break;
        case 'set-stage': {
          const setStageName = filteredArgs[2];
          if (!setStageName) { console.log('❌ 用法: sillyspec progress set-stage <stage> [--change <name>]'); process.exit(2); }
          pm.setStage(dir, setStageName, progChangeName);
          break;
        }
        case 'add-step': {
          const addStepStage = filteredArgs[2];
          const addStepName = filteredArgs[3];
          if (!addStepStage || !addStepName) { console.log('❌ 用法: sillyspec progress add-step <stage> <step-name> [--change <name>]'); process.exit(2); }
          pm.addStep(dir, addStepStage, addStepName, progChangeName);
          break;
        }
        case 'update-step': {
          const updStepStage = filteredArgs[2];
          const updStepName = filteredArgs[3];
          if (!updStepStage || !updStepName) { console.log('❌ 用法: sillyspec progress update-step <stage> <step-name> --status <status> [--output <text>] [--change <name>]'); process.exit(2); }
          let updStatus = null, updOutput = undefined;
          for (let ai = 0; ai < args.length; ai++) {
            if (args[ai] === '--status' && args[ai + 1]) { updStatus = args[ai + 1]; ai++; }
            if (args[ai] === '--output' && args[ai + 1]) { updOutput = args[ai + 1]; ai++; }
          }
          const updForce = args.includes('--force');
          {
            const { assertProgressAdmission } = await import('./progress/step-store.js');
            let _admChange = progChangeName;
            if (!_admChange) { try { const _cs = pm.listChanges(progDir); if (_cs.length === 1) _admChange = _cs[0]; } catch { /* 沿用 null */ } }
            const _admSb = resolvePlatformSpecDir(dir, specDir) || join(progDir, '.sillyspec');
            const _adm = assertProgressAdmission({ cwd: progDir, specBase: _admSb, changeName: _admChange, stageName: updStepStage, attemptComplete: updStatus === 'completed' });
            if (!_adm.allowed) { console.error(`❌ progress update-step 被拒绝（${(_adm.reasons || []).join('、')}）：${_adm.next || '关联准入未满足'}`); process.exit(1); }
          }
          pm.updateStep(progDir, updStepStage, updStepName, { status: updStatus, output: updOutput, force: updForce }, progChangeName);
          break;
        }
        case 'complete-stage': {
          const compStageName = filteredArgs[2];
          if (!compStageName) { console.log('❌ 用法: sillyspec progress complete-stage <stage> [--force]'); process.exit(2); }
          {
            const { assertProgressAdmission } = await import('./progress/step-store.js');
            let _admChange = progChangeName;
            if (!_admChange) { try { const _cs = pm.listChanges(progDir); if (_cs.length === 1) _admChange = _cs[0]; } catch { /* 沿用 null */ } }
            const _admSb = resolvePlatformSpecDir(dir, specDir) || join(progDir, '.sillyspec');
            const _adm = assertProgressAdmission({ cwd: progDir, specBase: _admSb, changeName: _admChange, stageName: compStageName, attemptComplete: true });
            if (!_adm.allowed) { console.error(`❌ progress complete-stage 被拒绝（${(_adm.reasons || []).join('、')}）：${_adm.next || '关联准入未满足'}`); process.exit(1); }
          }
          pm.completeStage(progDir, compStageName, progChangeName, { force: args.includes('--force') });
          break;
        }
        case 'batch': {
          if (filteredArgs.includes('--status')) {
            const bp = pm.readBatchProgress(dir, progChangeName);
            if (!bp) { console.log('📭 无批量进度数据'); break; }
            const line = pm._renderBatchProgress(bp);
            console.log(line || '📭 无批量进度数据');
            console.log(JSON.stringify(bp, null, 2));
          } else {
            let batchData = {};
            const a = args;
            for (let i = 0; i < a.length; i++) {
              if (a[i] === '--total' && a[i + 1]) { batchData.total = parseInt(a[i + 1]); i++; }
              if (a[i] === '--completed' && a[i + 1]) { batchData.completed = parseInt(a[i + 1]); i++; }
              if (a[i] === '--failed' && a[i + 1]) { batchData.failed = parseInt(a[i + 1]); i++; }
              if (a[i] === '--skipped' && a[i + 1]) { batchData.skipped = parseInt(a[i + 1]); i++; }
            }
            if (Object.keys(batchData).length === 0) {
              console.log('用法: sillyspec progress batch --total 100 --completed 73');
              console.log('     sillyspec progress batch --status');
              process.exit(2);
            }
            pm.updateBatchProgress(dir, batchData, progChangeName);
            console.log('✅ 批量进度已更新');
          }
          break;
        }
        case 'dump': {
          // 只读进度导出（design §6.2）：daemon 消费的机器接口 JSON。
          // --json 模式下劫持 console.log 到 stderr，stdout 留给纯 JSON（与 gate/derive 同纪律）。
          const dumpData = pm.dump(progDir);
          if (json) {
            const { buildEnvelope } = await import('./machine-interface.js');
            const envelope = buildEnvelope({
              command: 'progress dump',
              ok: dumpData !== null,
              data: dumpData,
              errors: dumpData === null ? ['无活跃变更或进度数据不存在'] : [],
            });
            console.log(JSON.stringify(envelope));
          } else {
            if (!dumpData) {
              console.log('📭 无活跃变更或进度数据不存在');
            } else {
              console.log(`项目: ${dumpData.project}`);
              console.log(`当前变更: ${dumpData.current_change || '(无)'}`);
              console.log(`当前阶段: ${dumpData.current_stage || '(无)'}`);
              console.log(`最后活跃: ${dumpData.last_active || '(无)'}`);
              console.log(`产物数: ${dumpData.artifacts?.length || 0}`);
            }
          }
          break;
        }
        default:
          console.log('用法: sillyspec progress <init|show|validate|reset|set-stage|add-step|update-step|complete-stage|dump>\n  show 支持 --json：全局总览 envelope（活跃变更列表 + 进度 + ghost/stall，面板/脚本消费）');
          process.exit(2);
      }
      break;
    }
    case 'gate': {
      // 机器门控（machine-interface v1）：聚合「变更的 <stage> 阶段此刻能否标记完成」的综合结论。
      // 只读查询，不依赖 worktree、不写状态（D-002@v1）。
      const gateStage = filteredArgs[1];
      const gateChangeIdx = args.indexOf('--change');
      const gateChange = gateChangeIdx >= 0 && args[gateChangeIdx + 1] && !String(args[gateChangeIdx + 1]).startsWith("--") ? args[gateChangeIdx + 1] : null;
      if (!gateStage || gateStage.startsWith('-') || !gateChange) {
        console.error('用法: sillyspec gate <stage|last> --change <name> [--json] [--full|--docs-only]\n  stage: brainstorm | plan | execute | archive | ...\n  --full 覆盖 --done 独有贵检查（reconcile/stage review 预检）；--docs-only 轻量档跳过 test/lint 执行只核文档契约面；两者互斥\n  gate last --change <name>：读上轮收口门（archive --done / flow done）阻断稳定锚点（gate-last-<change>.json）并打印 blocked 明细，不重跑检查');
        process.exit(2);
      }
      // 与 run 入口同源消毒（防路径穿越；gate 下游拼 marker/changes 路径）
      assertSafeChangeName(gateChange, '--change 变更名');
      const { runGate } = await import('./machine-interface.js');
      // --spec-dir 透传 runGate.specBase（gate CLI 接线修复，P3 坑 3 sillyspec 侧）。
      // runGate 已分离 cwd(跑测试) + specBase(读 local.yaml/spec)，但 gate case 之前
      // 只传 cwd 致 --spec-dir 对 gate verify 无效。不传 --spec-dir 时 specBase 走默认
      // resolveSpecDir(cwd)，向后兼容。
      const gateOpts = { cwd: dir };
      // P1 --full 只读预检档（batch3 task-03）：覆盖 --done 独有检查面（reconcile/stage review）——
      // 预检过=必过（同因），省一轮 gate 失败重跑的整 agent 回合
      if (args.includes('--full')) gateOpts.full = true;
      // --docs-only 轻量预检档（2026-10-06-verify-docs-prefill task-01）：跳过 verify-test/lint
      // 执行只核文档契约面（毫秒级）——纯文档缺项（visual-evidence/结论槽/移交项）一次列清再
      // --done，免逐轮撞门。与 --full 互斥（一个减执行检查一个加检查面，并存语义矛盾）。
      if (args.includes('--docs-only')) {
        if (args.includes('--full')) {
          console.error('❌ --docs-only 与 --full 互斥——docs-only 跳过 test/lint 执行只核文档契约面，full 追加 --done 独有的贵检查；两者并存语义矛盾，按需择一。');
          process.exit(2);
        }
        gateOpts.docsOnly = true;
      }
      // stage 白名单（2026-11-30-index-arg-sanitize）：下游按 <stage> 拼结果文件名
      // （verify-runs/gate-<stage>-<change>.json）——含 ../ 的 stage 会穿出 .runtime。
      // 置于档位互斥检查之后（D3 契约：互斥错先于其它前置检查报出）。
      {
        const { VALID_STAGES } = await import('./progress/shared.js');
        const allowed = [...VALID_STAGES, 'last'];
        if (!allowed.includes(gateStage)) {
          console.error(`❌ 未知阶段: ${gateStage}（允许: ${allowed.join(' | ')}）`);
          process.exit(2);
        }
      }
      // A4：平台指针 / 显式 --spec-dir / 本地 fallback 三合一解析 specBase——平台模式（指针指向外部
      // specDir）下 gate 也能核验（原只传 cwd 致 runGate 的 resolveSpecDir 指向本地孤儿库，恒
      // 「无法核验」exit 2）。resolvePlatformSpecDir 指针失效时抛 PointerUnreachableError，由顶层 catch 优雅 fail-closed。
      const gateSpecBase = resolvePlatformSpecDir(dir, specDir);
      if (gateSpecBase) gateOpts.specBase = gateSpecBase;
      // drift 锚定（坑 execute-runs-isolation，对齐 command.js execute drift 守卫 + machine-interface
      // runGate 已扩展的 specDriftAnchor 入参）：gate 是顶层命令不走 runCommand/drift 守卫，worktree cwd
      // 下 execute 段 marker 读取会落副本 .runtime。仅在未显式 --spec-dir 时算（对齐守卫条件 !specDir），
      // 命中则 specDriftAnchor 锚主仓——runGate execute 段的 resolveRuntimeRoot 读主仓
      // current-execute-run-id marker，不读 worktree 副本（副本随 cleanup 整目录删消失）。
      if (!specDir) {
        const wt = detectWorktreeSpecDrift(resolveSpecDir(dir));
        if (wt) gateOpts.specDriftAnchor = wt.mainSpecBase;
      }
      // W3 task-09：gate 是只读查询命令，best-effort 构造 ctx（D-013）。失败降级 null（不阻断只读命令）——
      // ctx 让 validateTaskReviews/runVerifyTestCheck 正确切跨仓 gitDir；配置错时单仓降级会让两函数
      // 自然报「跨仓 commit 找不到」等错误进入 check.errors，gate 结论仍如实反映问题（D-002@v1 只读契约不破）。
      try {
        const { getOrCreateMultiRepoContext } = await import('./run/shared.js');
        const _ctx = await getOrCreateMultiRepoContext({ cwd: dir, changeName: gateChange, platformOpts: { specRoot: gateSpecBase } });
        if (_ctx) gateOpts.ctx = _ctx;
      } catch (e) {
        console.warn(`⚠️ gate ctx 构造失败，降级单仓核验（${e.message}）`);
      }
      // ── gate last（2026-10-06-verify-friction-fix task-02）── 读 verify-runs 稳定锚点：
      // writeVerifyGatePointer（quick-D）只写不读，看上轮 blocked 原因只能重跑全量 gate
      // （postmortem 实证 --json 超时转后台 + task id 抄错绕 3 轮）或手翻两层 JSON。此处
      // 直读指针 + 其指向取证目录的 reconcile/probe-consistency 明细；exit code 反映是否存在
      // 阻断（无记录/未阻断=0，blocked=1），只读不写不重跑。
      if (gateStage === 'last') {
        const { summarizeVerifyGatePointer } = await import('./machine-interface.js');
        const summary = summarizeVerifyGatePointer({ specBase: gateSpecBase || gateOpts.specBase || dir, changeName: gateChange });
        if (json) {
          console.log(JSON.stringify(summary, null, 2));
        } else if (!summary.found) {
          console.log(`📭 无 gate-last 记录（${summary.pointerPath}）——该变更尚未发生收口门（archive --done / flow done）阻断落锚。`);
        } else if (summary.unreadable) {
          console.error(`❌ gate-last 指针不可读: ${summary.pointerPath}（${summary.error || 'JSON 损坏'}）——删除该文件后重跑一次收口门（archive --done / flow done）重建锚点。`);
        } else {
          console.log(`📌 gate-last [${gateChange}] blocked=${summary.blocked}${summary.note ? `（${summary.note}）` : ''}  written_at=${summary.written_at || '?'}`);
          console.log(`   最新取证目录: ${summary.run_dir_resolved || summary.latest_run_dir || '?'}`);
          if (summary.reconcile) {
            const rc = summary.reconcile;
            console.log(`   target_files 对账: status=${rc.status} missing=${(rc.missing || []).length} undeclared=${(rc.undeclared || []).length} matched=${(rc.matched || []).length}`);
            for (const m of (rc.missing || []).slice(0, 10)) console.log(`     ✗ missing: ${typeof m === 'string' ? m : JSON.stringify(m)}`);
            for (const u of (rc.undeclared || []).slice(0, 10)) console.log(`     ⚠ undeclared: ${typeof u === 'string' ? u : JSON.stringify(u)}`);
            if ((rc.missing || []).length > 10) console.log(`     …另有 ${rc.missing.length - 10} 条 missing，直读 ${summary.run_dir_resolved || summary.latest_run_dir}`);
          }
          if (summary.probeConsistency) {
            const pc = summary.probeConsistency;
            const mm = pc.mismatches || [];
            console.log(`   探针一致性抽查: status=${pc.status} severity=${pc.result_severity || pc.severity || '?'} mismatches=${mm.length}`);
            for (const m of mm.slice(0, 10)) console.log(`     ✗ 探针${m && m.probe ? m.probe : '?'}: ${(m && (m.note || m.expected)) ? String(m.note || m.expected) : JSON.stringify(m)}`);
            if (pc.skip_reason) console.log(`     skip: ${pc.skip_reason}`);
          }
        }
        process.exitCode = summary.found && !summary.unreadable && summary.blocked ? 1 : 0;
        break;
      }
      const { envelope, exitCode } = await withJsonOutput(json, () => runGate(gateStage, gateChange, gateOpts));
      if (json) {
        // 统一 --json 出口（task-03）：stdout 唯一 CliResult 超集（旧 envelope 字段原位），退出码沿用 gate 既有码
        await emitJsonResult(envelope, exitCode, { change: gateChange, stage: gateStage, command: 'gate', cwd: dir });
      } else {
        const icon = envelope.ok ? '✅' : '❌';
        console.log(`${icon} gate ${gateStage} [${gateChange}]: ${envelope.ok ? '通过' : '未通过'} (exit ${exitCode})`);
        for (const c of (envelope.checks || [])) {
          const ci = c.ok ? '✅' : '❌';
          const tag = c.informational ? ' (informational)' : '';
          console.log(`  ${ci} ${c.id}${tag}`);
          for (const e of (c.errors || [])) console.log(`     ✗ ${e}`);
          for (const w of (c.warnings || [])) console.log(`     ⚠ ${w}`);
        }
        // 顶层 errors/warnings 是各 check 的聚合，已在上面按 check 分组显示；不再重复打印——
        // 非 json 是 agent 默认消费路径，重复文本纯耗 context（W1-J）。
      }
      // quick-D（2026-09-20 报告问题 D）：gate 信封落稳定路径——失败明细只活在 stdout 时，宿主
      // 转后台截断即丢（实证 agent 靠推断绕 3 轮）。fail-soft；runGate 只读契约不动（落盘归 CLI 层）。
      try {
        const { writeGateResultArtifact } = await import('./machine-interface.js');
        const gateArtifact = writeGateResultArtifact({ specBase: gateSpecBase || gateOpts.specBase || dir, stage: gateStage, changeName: gateChange, envelope });
        if (gateArtifact && !envelope.ok) console.error(`\n📄 gate 失败明细已落盘（稳定路径，stdout 被截断时直读）: ${gateArtifact}`);
      } catch { /* fail-soft：落盘失败不影响 gate 结论 */ }
      process.exitCode = exitCode;
      break;
    }
    case 'derive': {
      // 单项事实核验（machine-interface v1）：查询变更某一 facet 的真实状态，返回结构化 data。
      const facet = filteredArgs[1];
      const deriveChangeIdx = args.indexOf('--change');
      const deriveChange = deriveChangeIdx >= 0 && args[deriveChangeIdx + 1] && !String(args[deriveChangeIdx + 1]).startsWith("--") ? args[deriveChangeIdx + 1] : null;
      if (!facet || facet.startsWith('-') || !deriveChange) {
        console.error('用法: sillyspec derive <facet> --change <name> [--json]\n  facet: execute-evidence | verify-test | task-reviews | artifacts');
        process.exit(2);
      }
      // 与 run 入口同源消毒（防路径穿越；derive 下游拼 marker/changes 路径）
      assertSafeChangeName(deriveChange, '--change 变更名');
      const { runDerive } = await import('./machine-interface.js');
      // --spec-dir 透传 runDerive.specBase（与 gate case 对称，P3 坑 3 sillyspec 侧）。
      // derive verify-test facet 内部同样调 runVerifyTestCheck 依赖 specBase，平台模式
      // 下需透传；不传 --spec-dir 时走默认 resolveSpecDir(cwd)，向后兼容。
      const deriveOpts = { cwd: dir };
      // A4：同 gate case——平台指针/--spec-dir/本地 fallback 三合一解析 specBase。
      const deriveSpecBase = resolvePlatformSpecDir(dir, specDir);
      if (deriveSpecBase) deriveOpts.specBase = deriveSpecBase;
      // drift 锚定（同 gate case，对齐 command.js drift 守卫 + machine-interface runDerive 的 specDriftAnchor
      // 入参）：derive 顶层命令不走 drift 守卫，worktree cwd 下 task-reviews facet 的 execute-run-id marker
      // 读取会落副本。未显式 --spec-dir 时算 anchor，runDerive task-reviews 的 resolveRuntimeRoot 读主仓 marker。
      if (!specDir) {
        const wt = detectWorktreeSpecDrift(resolveSpecDir(dir));
        if (wt) deriveOpts.specDriftAnchor = wt.mainSpecBase;
      }
      // W3 task-09：derive 同 gate，best-effort 构造 ctx 透传给 verify-test/task-reviews facet（D-013）。
      try {
        const { getOrCreateMultiRepoContext } = await import('./run/shared.js');
        const _ctx = await getOrCreateMultiRepoContext({ cwd: dir, changeName: deriveChange, platformOpts: { specRoot: deriveSpecBase } });
        if (_ctx) deriveOpts.ctx = _ctx;
      } catch (e) {
        console.warn(`⚠️ derive ctx 构造失败，降级单仓核验（${e.message}）`);
      }
      const { envelope, exitCode } = await withJsonOutput(json, () => runDerive(facet, deriveChange, deriveOpts));
      if (json) {
        // 统一 --json 出口（task-03）：stdout 唯一 CliResult 超集，退出码沿用 derive 既有码
        await emitJsonResult(envelope, exitCode, { change: deriveChange, command: 'derive', cwd: dir });
      } else {
        const icon = envelope.ok ? '✅' : '❌';
        console.log(`${icon} derive ${facet} [${deriveChange}]: ${envelope.ok ? '通过' : '未通过'} (exit ${exitCode})`);
        if (envelope.data) console.log(`  data: ${JSON.stringify(envelope.data, null, 2)}`);
        for (const e of (envelope.errors || [])) console.log(`  ✗ ${e}`);
        for (const w of (envelope.warnings || [])) console.log(`  ⚠ ${w}`);
      }
      process.exitCode = exitCode;
      break;
    }
    case 'review': {
      // 单 task review.json 命令式写入（2026-09-07 noAI 主流程批次 T2-4）：agent 只给判断字段
      // （verdict/notes/evidence），mechanics（executeRunId/base/head/changedFiles/diffPaths）全由
      // CLI 代算——消灭「手拼 JSON→gate 拒→重写」循环与手算 hash 错误面。
      //   sillyspec review write --change <名> --task task-NN --spec pass --quality pass
      //     [--notes "..."] [--evidence "..."]（cannot_verify 必填）
      //     [--changed-files a,b]（归属切片为空或纯验证任务时显式给出；""=空覆盖）
      //     [--base <rev> --head <rev>]（无 worktree meta 时显式锡点）[--force]
      const rwSub = filteredArgs[1];
      // ── review status（C1 轻量硬机制，坑 review-liveness-opaque，2026-09-15 wp EHS 实证：
      // 独立审查 94 分钟无收敛、用户三催——宿主/agent 无只读探针可查「审查到哪了、审完没有、
      // 审完之后文档又改过几版」。agent-tool 通道的子代理进程归宿主管（CLI 无 kill 面），但
      // 「状态可见」这一半可以闭环：各 stage review 的 verdict/通道/刷新序数/代落盘·降级标记/
      // docHash 现势一行可见，供催问时一查即答、也供派发前查前序审查复用（C2 互补）。──
      if (rwSub === 'status') {
        const rsVal = (flag) => {
          const i = filteredArgs.indexOf(flag);
          return i >= 0 && filteredArgs[i + 1] && !String(filteredArgs[i + 1]).startsWith("--") ? filteredArgs[i + 1] : null;
        };
        const rsChange = rsVal('--change');
        if (!rsChange) {
          console.error('用法: sillyspec review status --change <名> [--json]\n  只读查询各阶段 stage review 状态：verdict/执行通道/刷新序数/代落盘·降级标记/docHash 现势（主文档改版未刷新时提示）');
          process.exit(2);
        }
        assertSafeChangeName(rsChange, '--change 变更名');
        const { getLatestStageReviewRunId, computeDocHash, isDegradedSelfReview, hasDelegatedWriteDisclosure, classifyReviewerChannel } = await import('./stage-review.js');
        const { resolveRuntimeRoot } = await import('./run/shared.js');
        const rsPlatformOpts = {};
        const rsResolved = resolvePlatformOpts(dir, specDir);
        if (rsResolved) {
          rsPlatformOpts.specRoot = rsResolved.specRoot;
          if (rsResolved.runtimeRoot) rsPlatformOpts.runtimeRoot = rsResolved.runtimeRoot;
        }
        const rsSpecBase = rsPlatformOpts.specRoot || join(dir, '.sillyspec');
        const rsRuntimeRoot = resolveRuntimeRoot(rsPlatformOpts, rsSpecBase);
        const rows = [];
        for (const st of ['brainstorm', 'plan', 'execute']) {
          let runId = null;
          try { runId = getLatestStageReviewRunId(rsRuntimeRoot, st, rsChange) } catch {}
          if (!runId) { rows.push({ stage: st, status: 'none' }); continue }
          const rjPath = join(rsRuntimeRoot, 'stage-reviews', `${st}-${runId}`, 'review.json');
          let rev = null;
          try { rev = JSON.parse(readFileSync(rjPath, 'utf8')) } catch {
            rows.push({ stage: st, status: 'unreadable', runId, reviewPath: rjPath }); continue
          }
          const notes = typeof rev.reviewerNotes === 'string' ? rev.reviewerNotes : '';
          const refreshCount = (notes.match(/docHash auto-refreshed at /g) || []).length;
          // docHash 现势：主文档在 [specBase, changeDir, cwd] 基准解析后重算对比
          let docState = 'unknown';
          const primaryRel = Array.isArray(rev.reviewedFiles) ? rev.reviewedFiles[0] : null;
          if (primaryRel) {
            for (const base of [rsSpecBase, join(rsSpecBase, 'changes', rsChange), dir]) {
              const abs = join(base, primaryRel);
              if (existsSync(abs)) {
                docState = computeDocHash(abs) === rev.docHash ? 'match' : 'stale(改版未刷新——gate 将自动重算放行，verdict 续用需人工确认)';
                break
              }
            }
            if (docState === 'unknown') docState = '主文档缺失';
          }
          rows.push({
            stage: st, status: 'present', runId, reviewPath: rjPath,
            specVerdict: rev.specVerdict, qualityVerdict: rev.qualityVerdict,
            channel: classifyReviewerChannel(rev),
            degradedSelf: isDegradedSelfReview(rev), delegatedWrite: hasDelegatedWriteDisclosure(rev),
            refreshCount, docState,
          });
        }
        if (json) {
          process.stdout.write(JSON.stringify({ ok: true, command: 'review status', change: rsChange, stages: rows }) + '\n');
        } else {
          console.log(`📋 stage review 状态 [${rsChange}]：`);
          for (const r of rows) {
            if (r.status === 'none') { console.log(`  ⬜ ${r.stage}: 无 review 记录`); continue }
            if (r.status === 'unreadable') { console.log(`  ⚠️ ${r.stage}: review.json 不可读（${r.reviewPath}）`); continue }
            const flags = [
              r.channel !== 'agent-tool' && r.channel !== 'platform' ? `通道=${r.channel}` : null,
              r.degradedSelf ? '⚠️降级自审' : null,
              r.delegatedWrite ? '⚠️代落盘' : null,
              r.refreshCount > 0 ? `已刷新×${r.refreshCount}${r.refreshCount >= 2 ? '（反复改版，人工确认结论续用）' : ''}` : null,
              r.docState !== 'match' && r.docState !== 'unknown' ? `docHash=${r.docState}` : null,
            ].filter(Boolean).join('，');
            console.log(`  ${r.specVerdict === 'pass' && r.qualityVerdict === 'pass' ? '✅' : '❌'} ${r.stage}: spec=${r.specVerdict} quality=${r.qualityVerdict}（${r.channel}${flags ? '；' + flags : ''}）`);
          }
        }
        break;
      }
      if (rwSub !== 'write') {
        console.error('用法: sillyspec review write --change <名> --task task-NN --spec <pass|fail|cannot_verify> --quality <verdict>\n  [--notes "评审备注"] [--evidence "cannot_verify 证据说明"] [--changed-files a,b] [--base <rev> --head <rev>] [--force] [--json]\n  单 task review.json 命令式写入：verdict/notes 由你给，executeRunId/base/head/changedFiles/diffPaths 由 CLI 从 git + task 卡代算；已存在默认拒覆盖（--force 越过）');
        process.exit(2);
      }
      const rwVal = (flag) => {
        const i = filteredArgs.indexOf(flag);
        return i >= 0 && filteredArgs[i + 1] && !String(filteredArgs[i + 1]).startsWith("--") ? filteredArgs[i + 1] : null;
      };
      const rwChange = rwVal('--change');
      const rwTask = rwVal('--task');
      const rwSpec = rwVal('--spec');
      const rwQuality = rwVal('--quality');
      const rwNotes = rwVal('--notes');
      const rwEvidence = rwVal('--evidence');
      const rwBase = rwVal('--base');
      const rwHead = rwVal('--head');
      const rwFilesIdx = filteredArgs.indexOf('--changed-files');
      // --changed-files 存在即视为显式覆盖（含空串=纯验证任务零 diff 声明）；不存在传 null 走归属切片
      const rwFilesOverride = rwFilesIdx >= 0
        ? (filteredArgs[rwFilesIdx + 1] || '').split(',').map(s => s.trim()).filter(Boolean)
        : null;
      if (!rwChange || !rwTask || !rwSpec || !rwQuality) {
        console.error('用法: sillyspec review write --change <名> --task task-NN --spec <verdict> --quality <verdict> [--notes ...] [--evidence ...] [--changed-files a,b] [--base <rev> --head <rev>] [--force]');
        process.exit(2);
      }
      assertSafeChangeName(rwChange, '--change 变更名');
      const { writeTaskReview } = await import('./task-review.js');
      const rwPlatformOpts = {};
      const rwResolved = resolvePlatformOpts(dir, specDir);
      if (rwResolved) {
        rwPlatformOpts.specRoot = rwResolved.specRoot;
        if (rwResolved.runtimeRoot) rwPlatformOpts.runtimeRoot = rwResolved.runtimeRoot;
      }
      const rwResult = await writeTaskReview({
        changeName: rwChange, cwd: dir, taskId: rwTask,
        specVerdict: rwSpec, qualityVerdict: rwQuality,
        reviewerNotes: rwNotes || '',
        requiredEvidence: rwEvidence ? [rwEvidence] : [],
        baseOverride: rwBase, headOverride: rwHead,
        changedFilesOverride: rwFilesOverride,
        force: filteredArgs.includes('--force'),
        platformOpts: rwPlatformOpts,
      });
      if (json) {
        console.log(JSON.stringify({ ok: rwResult.ok, ...rwResult }, null, 2));
      } else if (rwResult.ok) {
        console.log(`✅ review.json 已写入：${rwResult.reviewPath}`);
        console.log(`   executeRunId: ${rwResult.executeRunId}`);
        // P2-f（noai-ir-roadmap §5）task 真源归一：review 落盘即由 CLI 渲染 checkbox——
        // agent 永不手勾（review.json verdict 是唯一真源，tasks.md 勾选是它的显示态）。
        try {
          const { autoCheckPlanFromReviews } = await import('./run/complete.js');
          const ac = await autoCheckPlanFromReviews({ stageName: 'execute', changeName: rwChange, cwd: dir, platformOpts: rwPlatformOpts });
          if (ac.autoChecked && ac.checkedCount > 0) console.log(`   ✅ tasks.md checkbox 已按 review verdict 自动勾选（${ac.checkedCount} 个；task 真源 = review.json，CLI 唯一勾选者——勿手动勾选）`);
        } catch { /* 勾选 fail-soft：--done 时 autoCheck 兜底 */ }
        for (const w of rwResult.warnings) console.log(`⚠️  ${w}`);
      } else {
        console.error('❌ review write 失败：');
        for (const e of rwResult.errors) console.error(`   - ${e}`);
        for (const w of rwResult.warnings) console.error(`⚠️  ${w}`);
        process.exit(1);
      }
      break;
    }
    case 'task': {
      // task 级进行中状态标记（2026-09-12 驾驭第十四批②，用户实证「中断续跑时半成品无主，
      // 主代理接管审查负担重」）：开工/完工各一条命令落 .runtime/task-progress/<change>/<task-NN>.json
      // （startedAt + note），list 带陈旧标红（>2h 视为中断遗留——续跑时主代理据此点名接管审查，
      // 不再靠翻 git 工作区猜半成品）。轻量 marker：不进 DB、不设门禁（状态可见性工具，非流程卡点）。
      const taskSub = filteredArgs[1];
      if (!taskSub || ['help', '--help', '-h'].includes(taskSub)) {
        console.log(`用法:
  sillyspec task start --change <名> --task task-NN [--note "一句话在做什么"]
  sillyspec task done --change <名> --task task-NN --verdict <pass|fail|cannot_verify> [--notes "评审备注"]
                     [--evidence "..."] [--commit -m "提交信息"] [-- <精确路径...>] [--force]
  sillyspec task finish --change <名> --task task-NN
  sillyspec task list --change <名>
task done 四合一（r5l 方案1）：review write（落 review.json+自动勾选）→ finish（清标记）→ 可选 wt-commit，
子步幂等可断点重入；task 进行中状态标记：开工/完工落 .runtime/task-progress/，list 标红 >2h 中断遗留`);
        break;
      }
      const tChangeIdx = filteredArgs.indexOf('--change');
      const tChange = tChangeIdx >= 0 && filteredArgs[tChangeIdx + 1] && !String(filteredArgs[tChangeIdx + 1]).startsWith("--") ? filteredArgs[tChangeIdx + 1] : null;
      const tTaskIdx = filteredArgs.indexOf('--task');
      const tTask = tTaskIdx >= 0 && filteredArgs[tTaskIdx + 1] && !String(filteredArgs[tTaskIdx + 1]).startsWith("--") ? filteredArgs[tTaskIdx + 1] : null;
      const tNoteIdx = filteredArgs.indexOf('--note');
      const tNote = tNoteIdx >= 0 && filteredArgs[tNoteIdx + 1] && !String(filteredArgs[tNoteIdx + 1]).startsWith("--") ? filteredArgs[tNoteIdx + 1] : null;
      // --evidence（2026-10-12-tick-evidence-multi-anchor）：tick 自愿证据补录（自由文本，@路径 读文件）
      const tEvidenceIdx = filteredArgs.indexOf('--evidence');
      const tEvidence = tEvidenceIdx >= 0 && filteredArgs[tEvidenceIdx + 1] && !String(filteredArgs[tEvidenceIdx + 1]).startsWith("--") ? filteredArgs[tEvidenceIdx + 1] : null;
      if (!tChange) { console.error('❌ 缺 --change <变更名>'); process.exit(2); }
      // 2026-11-30-index-arg-sanitize：--change 直入 join（task-progress/<name>），穿越名可越权写盘
      assertSafeChangeName(tChange, '--change 变更名');
      if (taskSub !== 'list') {
        if (!tTask || !/^task-\d+$/.test(tTask)) { console.error('❌ --task 格式应为 task-NN'); process.exit(2); }
      }
      const tSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const tRuntime = join(tSpecBase, '.runtime');
      const tDir = join(tRuntime, 'task-progress', tChange);
      if (taskSub === 'start') {
        mkdirSync(tDir, { recursive: true });
        writeFileSync(join(tDir, `${tTask}.json`), JSON.stringify({
          task: tTask, change: tChange, note: tNote || '', startedAt: new Date().toISOString(),
        }, null, 2) + '\n');
        console.log(`📌 ${tTask} 已标记进行中${tNote ? '（' + tNote + '）' : ''}——完工时 sillyspec task finish --change ${tChange} --task ${tTask}`);
        // ── 受影响测试族前移注入（2026-09-21 R5 接线 ql-20260921-007，②）──
        // deps(auto) 同源计算（verify-postcheck discoverModuleDependentTests）从 quick 收尾门
        // 前移到任务开工：30 秒定向定位替代 100 秒全量轰炸+混合归因（W1 实证全量当首验多跑
        // 2 轮+triage 三轮）。按 task 卡 allowed_paths 声明面计算；best-effort：卡片缺失/
        // 解析失败/零命中零输出零阻断。
        try {
          const tCardPath = join(tSpecBase, 'changes', tChange, 'tasks', `${tTask}.md`);
          if (existsSync(tCardPath)) {
            const { parseAllowedPaths } = await import('./stages/plan-postcheck.js');
            const { discoverModuleDependentTests } = await import('./verify-postcheck.js');
            const tAllowed = parseAllowedPaths(readFileSync(tCardPath, 'utf8'));
            if (tAllowed.length > 0) {
              // 枢纽符号收敛（2026-11-11-deps-hub-symbol-narrow）：best-effort，收集失败 → null → 回落模块级
              let tSymbols = null
              try {
                const { collectTouchedExportSymbols } = await import('./deps-symbol-narrow.js')
                tSymbols = collectTouchedExportSymbols({ cwd: dir, changeName: tChange, specBase: tSpecBase, changedFiles: tAllowed })
              } catch { tSymbols = null }
              const tDeps = discoverModuleDependentTests({ cwd: dir, changedFiles: tAllowed, coveredCommands: [], touchedExportSymbols: tSymbols });
              if (tDeps.length > 0) {
                console.log(`🎯 受影响测试族（deps(auto) 同源 ${tDeps.length} 个）——写完先跑定向再全量（30s 定位 < 100s 全量+归因）：`);
                console.log(`   node --test ${tDeps.slice(0, 10).join(' ')}${tDeps.length > 10 ? `  …等共 ${tDeps.length} 个` : ''}`);
              }
            }
          }
        } catch { /* 注入 best-effort */ }
      } else if (taskSub === 'tick') {
        // ── 轻量勾选动词（2026-10-03-voluntary-task-tick）：翻格+进度回显+下一任务指针——
        // 纯反馈闭环（watcher task-done 事件自动上平台），自愿使用；幂等，无 review/verdict 仪式。──
        const { runTaskTick } = await import('./task-tick.js')
        await runTaskTick({ changeName: tChange, cwd: dir, taskId: tTask, specBase: tSpecBase, evidence: tEvidence })
      } else if (taskSub === 'done') {
        // ── task done 四合一（r5l-forensic-verdict 方案 1 / 评审护栏#3）：13 任务 × 4 连收尾
        // 往返（review write+勾选 / finish / wt-commit）合并为单进程串行 + 合并输出——每次省
        // 一次 ~300K 全量上下文重发。原子性：子步幂等跳过 / 中断精确报告已完成子步 / 重入断点
        // 续；ownership 与拒覆盖语义继承 writeTaskReview / runWtCommit 既有判定（编排零旁路）。──
        const tdVal = (flag) => {
          const i = filteredArgs.indexOf(flag);
          return i >= 0 && filteredArgs[i + 1] && !String(filteredArgs[i + 1]).startsWith("--") ? filteredArgs[i + 1] : null;
        };
        const tdVerdict = tdVal('--verdict');
        const tdNotes = tdVal('--notes');
        const tdEvidence = tdVal('--evidence');
        const tdCommit = filteredArgs.includes('--commit');
        const tdMessage = tdVal('-m') || tdVal('--message');
        const tdBase = tdVal('--base');
        const tdHead = tdVal('--head');
        const tdCfIdx = filteredArgs.indexOf('--changed-files');
        // 存在即显式覆盖（含空串=纯验证任务零 diff 声明）——与 review write 同语义
        const tdFilesOverride = tdCfIdx >= 0
          ? (filteredArgs[tdCfIdx + 1] || '').split(',').map((x) => x.trim()).filter(Boolean)
          : null;
        const tdPsIdx = filteredArgs.indexOf('--pathspec-from-file');
        const tdPsFile = tdPsIdx >= 0 && filteredArgs[tdPsIdx + 1] ? filteredArgs[tdPsIdx + 1] : null;
        const tdDd = filteredArgs.indexOf('--');
        const tdPaths = tdDd === -1 ? [] : filteredArgs.slice(tdDd + 1);
        if (!tdVerdict || (tdCommit && !tdMessage)) {
          console.error('用法: sillyspec task done --change <名> --task task-NN --verdict <pass|fail|cannot_verify> [--notes "评审备注"] [--evidence "cannot_verify 证据"]\n  [--commit -m "提交信息"] [--pathspec-from-file <f>] [-- <精确路径...>] [--force]\n  四合一收尾：review write（落 review.json+自动勾选）→ task finish（清进行中标记）→ 可选 wt-commit；\n  子步幂等可断点重入；verdict 改判已存在 review 需 --force（与 review write 拒覆盖同款）');
          process.exit(2);
        }
        if (tdCommit && tdPaths.length === 0 && !tdPsFile) {
          console.error('❌ --commit 需要提交路径：`--` 后逐个给出本 task 的精确路径（或 --pathspec-from-file <f>）——wt-commit 刻意不支持空 pathspec（同 Wave 兄弟 WIP 防卷入）');
          process.exit(2);
        }
        const tdPlatformOpts = {};
        const tdResolved = resolvePlatformOpts(dir, specDir);
        if (tdResolved) {
          tdPlatformOpts.specRoot = tdResolved.specRoot;
          if (tdResolved.runtimeRoot) tdPlatformOpts.runtimeRoot = tdResolved.runtimeRoot;
        }
        const { runTaskDone } = await import('./task-done.js');
        const tdResult = await runTaskDone({
          changeName: tChange, cwd: dir, taskId: tTask, verdict: tdVerdict,
          notes: tdNotes || '', evidence: tdEvidence,
          commitMessage: tdCommit ? tdMessage : null,
          pathspecs: tdPaths, pathspecFile: tdPsFile,
          markerDir: tDir, platformOpts: tdPlatformOpts,
          baseOverride: tdBase, headOverride: tdHead, changedFilesOverride: tdFilesOverride,
          force: filteredArgs.includes('--force'),
        });
        if (!tdResult.ok) process.exit(1);
      } else if (taskSub === 'finish') {
        try { unlinkSync(join(tDir, `${tTask}.json`)); console.log(`✅ ${tTask} 进行中标记已清除（完工）`); }
        catch { console.log(`ℹ️ ${tTask} 无进行中标记（已完工或从未 start）`); }
      } else if (taskSub === 'list') {
        if (!existsSync(tDir)) { console.log(`ℹ️ 无 ${tChange} 的进行中 task 标记`); break; }
        const entries = readdirSync(tDir).filter(f => f.endsWith('.json'));
        if (entries.length === 0) { console.log(`ℹ️ 无进行中标记（全部完工）`); break; }
        console.log(`📋 ${tChange} 进行中 task（${entries.length} 个）——中断遗留接管审查点名用：`);
        let stale = 0;
        for (const f of entries.sort()) {
          try {
            const m = JSON.parse(readFileSync(join(tDir, f), 'utf8'));
            const ageMin = Math.round((Date.now() - new Date(m.startedAt).getTime()) / 60000);
            const isStale = ageMin > 120;
            if (isStale) stale++;
            console.log(`   ${isStale ? '🔴' : '🟢'} ${m.task}: 开始于 ${m.startedAt}（${ageMin >= 60 ? Math.floor(ageMin / 60) + 'h' + ageMin % 60 + 'm' : ageMin + 'm'} 前）${m.note ? '——' + m.note : ''}${isStale ? ' ⚠️ 超过 2h，疑似中断遗留（接管者：对照 task 卡 + git 工作区半成品审查）' : ''}`);
          } catch { console.log(`   ⚠️ ${f} 标记损坏（忽略）`); }
        }
        if (stale > 0) console.log(`   共 ${stale} 个疑似中断遗留——主代理接管时逐一审查（半成品无主的痛点出口）`);
      } else {
        console.error(`❌ 未知子命令「${taskSub}」（start | done | finish | list）`); process.exit(2);
      }
      break;
    }
    case 'backfill-reviews': {
      // 手动补 task 缺 review.json 的兼容入口（2027-01-01-archive-taskreview-legacy：Task Review 层已退役，
      // execute 批量完成不再自动补草稿，归档完成度也不再要求 review.json——本命令仅保留作手动兼容读侧）。
      // 复用 generateTaskReviewDrafts（幂等、fail-open）：据 git diff base..head + working-tree
      // 按 task allowed_paths 归属生成 cannot_verify 草稿，agent 复核后升级 pass/fail。缺数据（无 tasks/ 目录 /
      // 改动未 commit / 无 worktree meta）时 generateTaskReviewDrafts 提前返回 reason，如实打印不报错。
      // --adopt（2026-08-21 agent-手工产出审计项①）：已存在 review.json 的 mechanics 字段
      // （schemaVersion/task/base/head/changedFiles/diffPaths/repo）一键重算代填，agent/子代理只写
      // verdict——手算 hash、手抄 diff 清单是纯错误面，gate 校验的恰是这些字段。与草稿互补：
      // 草稿补「缺失」，adopt 修「已存在但 mechanics 错/缺」，verdict 原样保留。
      const brChangeIdx = args.indexOf('--change');
      const brChange = brChangeIdx >= 0 && args[brChangeIdx + 1] && !String(args[brChangeIdx + 1]).startsWith("--") ? args[brChangeIdx + 1] : null;
      const brAdopt = args.includes('--adopt');
      if (!brChange) {
        console.error('用法: sillyspec backfill-reviews --change <name> [--adopt] [--json] [--spec-dir <path>]\n  缺失 review.json → 生成 cannot_verify 草稿（兼容读侧；归档完成度已不依赖 review.json）\n  --adopt → 已存在 review.json 的 base/head/changedFiles/diffPaths 等 mechanics 字段一键重算代填（verdict 保留；统一 commit 模式 diffPaths=task 卡 allowed_paths）');
        process.exit(2);
      }
      // 与 run 入口同源消毒（防路径穿越；backfill 下游拼 marker/changes/review 路径）
      assertSafeChangeName(brChange, '--change 变更名');
      const { generateTaskReviewDrafts } = await import('./task-review.js');
      // --spec-dir / 平台指针二合一解析（A4 同族，与 register-stage-review case 对称）：此前
      // 只认显式 --spec-dir，平台模式下 specRoot 缺失 → 草稿/adopt 落本地 join(cwd,'.sillyspec')。
      const brPlatformOpts = {};
      const brResolved = resolvePlatformOpts(dir, specDir);
      if (brResolved) {
        brPlatformOpts.specRoot = brResolved.specRoot;
        if (brResolved.runtimeRoot) brPlatformOpts.runtimeRoot = brResolved.runtimeRoot;
      }
      // W3 task-09：best-effort 构造 ctx 透传（D-013），让 task-04 generateTaskReviewDrafts 跨仓 task
      // 用跨仓 gitDir 取 base..head diff。失败降级 null（与 gate/derive 同语义，辅助修复命令不阻断）。
      let _brCtx = null;
      try {
        const { getOrCreateMultiRepoContext } = await import('./run/shared.js');
        _brCtx = await getOrCreateMultiRepoContext({ cwd: dir, changeName: brChange, platformOpts: brPlatformOpts });
      } catch (e) {
        console.warn(`⚠️ backfill-reviews ctx 构造失败，降级单仓草稿（${e.message}）`);
      }
      const result = await generateTaskReviewDrafts({ changeName: brChange, cwd: dir, platformOpts: brPlatformOpts, ctx: _brCtx });
      if (json) {
        process.stdout.write(JSON.stringify({ ok: true, command: 'backfill-reviews', change: brChange, ...result }));
      } else {
        if (result.generated > 0) {
          console.log('📄 已补写 ' + result.generated + ' 个 per-task review.json 草稿（cannot_verify，需 agent 复核后升级 pass/fail） [' + brChange + ']');
        } else {
          console.log('ℹ️ 无草稿可补 [' + brChange + ']' + (result.reason ? '：' + result.reason : ''));
        }
        if (result.skipped > 0) {
          console.log('   跳过 ' + result.skipped + ' 个 task（review.json 已存在 / 空 diff 无从归属）');
        }
        if (result.unattributed && result.unattributed.length > 0) {
          console.warn('   ⚠️ ' + result.unattributed.length + ' 个变更文件未归属任何 task（顺带修复/非源码），草稿未覆盖：' + result.unattributed.join(', '));
        }
        if (result.executeRunId) {
          console.log('   execute run id: ' + result.executeRunId);
        }
      }
      if (brAdopt) {
        const { adoptTaskReviewMechanics } = await import('./task-review.js');
        const adoptResult = await adoptTaskReviewMechanics({ changeName: brChange, cwd: dir, platformOpts: brPlatformOpts, ctx: _brCtx });
        if (json) {
          process.stdout.write(JSON.stringify({ ok: true, command: 'backfill-reviews --adopt', change: brChange, ...adoptResult }));
        } else {
          if (adoptResult.adopted > 0) {
            console.log('🔁 adopt: 重算代填 ' + adoptResult.adopted + ' 个已存在 review.json 的 mechanics 字段（verdict 原样保留） [' + brChange + ']');
          }
          if (adoptResult.unchanged > 0) {
            console.log('   ' + adoptResult.unchanged + ' 个 mechanics 已一致，无需改写');
          }
          if (adoptResult.missing > 0) {
            console.log('   ' + adoptResult.missing + ' 个 task 无 review.json（由上方草稿生成负责，adopt 不覆盖）');
          }
          if (adoptResult.downgraded.length > 0) {
            console.warn('   ⚠️ ' + adoptResult.downgraded.join(', ') + ' 原 verdict 非法/缺失，已降级 cannot_verify（不猜本意，待人工复核升级）');
          }
          if (adoptResult.skipped > 0 || adoptResult.reasons.length > 0) {
            console.log('   跳过 ' + adoptResult.skipped + ' 个：' + (adoptResult.reasons.join('；') || '原因见上'));
          }
          if (adoptResult.adopted === 0 && adoptResult.unchanged === 0 && adoptResult.skipped === 0 && adoptResult.missing === 0) {
            console.log('ℹ️ adopt 无对象 [' + brChange + ']' + (adoptResult.reasons[0] ? '：' + adoptResult.reasons[0] : ''));
          }
        }
      }
      break;
    }
    case 'workspace': {
      // 多项目工作区管理命令化（2026-08-21 审计第四批 C-1）：workspace skill 此前纯手写
      // projects/*.yaml + bash for-loop 探测（skill 明言「CLI 无 workspace 命令」）。
      // 机械面全命令化：add 外科写入（init 三字段 + role/repo 追加，已有值保留）、
      // remove 删登记、status 三态探测表。
      const wsSub = filteredArgs[1];
      const wsArgs = filteredArgs.slice(2);
      const wsFlag = (name) => {
        const i = wsArgs.indexOf(name);
        return i >= 0 && wsArgs[i + 1] && !String(wsArgs[i + 1]).startsWith("--") ? wsArgs[i + 1] : null;
      };
      const { workspaceAdd, workspaceRemove, workspaceStatus } = await import('./workspace.js');
      if (wsSub === 'add') {
        const name = wsFlag('--name') || wsArgs[0];
        const projPath = wsFlag('--path') || wsArgs[1];
        if (!name || !projPath) {
          console.error('用法: sillyspec workspace add <name> <相对路径> [--role <角色>] [--repo <仓库地址>]\n  登记子项目到 .sillyspec/projects/<name>.yaml（外科写入，已有字段保留；路径须存在）');
          process.exit(2);
        }
        try {
          const r = workspaceAdd({ cwd: dir, name, path: projPath, role: wsFlag('--role'), repo: wsFlag('--repo'), specDir });
          console.log(`✅ ${r.created ? '已登记' : '已更新'}子项目 ${name}: ${r.file}`);
          console.log(`   下一步：cd ${projPath} && sillyspec init（或 scan）`);
        } catch (e) {
          console.error(`❌ ${e.message}`);
          process.exit(1);
        }
      } else if (wsSub === 'remove') {
        const name = wsFlag('--name') || wsArgs[0];
        if (!name) {
          console.error('用法: sillyspec workspace remove <name>\n  删除子项目登记（.sillyspec/projects/<name>.yaml；不删项目本体）');
          process.exit(2);
        }
        try {
          const r = workspaceRemove({ cwd: dir, name, specDir });
          console.log(`🗑️  已移除子项目登记 ${name}: ${r.file}（项目本体未动）`);
          console.log('   记得 git add 该删除');
        } catch (e) {
          console.error(`❌ ${e.message}`);
          process.exit(1);
        }
      } else if (!wsSub || wsSub === 'status') {
        const r = workspaceStatus({ cwd: dir, specDir });
        if (json) {
          console.log(JSON.stringify({ command: 'workspace status', ...r }, null, 2));
          break;
        }
        if (r.projects.length === 0) {
          console.log('📭 无子项目登记（.sillyspec/projects/ 为空）——sillyspec workspace add <name> <路径> 登记后管理');
          break;
        }
        console.log(`🏢 工作区（${r.projects.length} 个子项目）：`);
        const icon = { scanned: '✅', initialized: '⚠️', unregistered: '❌', missing: '❌' };
        for (const p of r.projects) {
          console.log(`  ${icon[p.state] || '•'} ${p.name.padEnd(16)} ${(p.path || '').padEnd(18)} ${(p.role || '').padEnd(14)} ${p.detail}`);
        }
        if (r.sharedDocs.length > 0) {
          console.log(`📄 共享规范：${r.sharedDocs.length} 份（${r.sharedDocs.join('、')}）`);
        }
        console.log('💡 操作：workspace add/remove <name> <路径>');
      } else {
        console.error('用法: sillyspec workspace add <name> <路径> [--role] [--repo] | remove <name> | status');
        process.exit(2);
      }
      break;
    }
    case 'scan-fix-leak': {
      // source_root 污染一键修复（2026-08-21 审计第四批 C-3）：平台模式 scan-postcheck 对
      // 「agent 把产物写到 <source_root>/.sillyspec/ 而非 specRoot」只报 FAILED 不修，agent 手工
      // 搬常搬错。本命令按检查同款清单搬到 specRoot（已存在不覆盖，报告 skipped）。
      const sflSpecDir = specDir || (await import('./progress.js')).resolvePlatformSpecDir(dir, null);
      if (!sflSpecDir || !existsSync(sflSpecDir)) {
        console.error('❌ 缺 --spec-dir <specRoot>（平台模式 spec 根）——scan-fix-leak 把 <cwd>/.sillyspec/ 误写产物搬到 specRoot');
        process.exit(2);
      }
      const { fixSourceRootLeak } = await import('./scan-postcheck.js');
      const r = fixSourceRootLeak({ cwd: dir, specDir: sflSpecDir });
      if (json) {
        console.log(JSON.stringify({ command: 'scan-fix-leak', ...r }, null, 2));
        break;
      }
      if (r.moved.length === 0 && r.skipped.length === 0) {
        console.log('📭 无污染（<cwd>/.sillyspec/ 下无 docs/projects/workflows/knowledge/manifest/local 产物）');
        break;
      }
      for (const m of r.moved) console.log(`📦 已搬移: ${m}`);
      for (const d of r.removedDirs) console.log(`🧹 已清空目录: ${d}`);
      for (const s of r.skipped) console.log(`⏭️  ${s}`);
      if (r.moved.length > 0) console.log('   搬完重跑 sillyspec scan 的 postcheck 应转绿');
      break;
    }
    case 'next': {
      // 项目状态探测（2026-08-21 审计第二批 G7/G8）：吸收 continue/resume 两个 skill 的
      // 手工探测表（文件存在性状态机），一条命令输出「状态 + 下一步命令 + 依据」。
      // Wave 9 / D-017@v1：--change 精准定位指定变更；结构化 nextCommand.argv 与展示文本分离；
      // --apply 仅按结构化参数代跑（禁止切分含中文解释的展示串），目标不明确/不存在/准入未满足时拒绝代跑。
      const nxEqArg = args.find((a) => typeof a === 'string' && a.startsWith('--change='));
      const nxCi = args.indexOf('--change');
      const nxChangeRaw = nxEqArg
        ? String(nxEqArg.slice('--change='.length)).trim() || null
        : (nxCi >= 0 && args[nxCi + 1] && !String(args[nxCi + 1]).startsWith('--') ? String(args[nxCi + 1]).trim() : null);
      if ((nxCi >= 0 || nxEqArg) && !nxChangeRaw) {
        console.error('用法: sillyspec next [--change <变更名>] [--apply] [--json]');
        process.exit(2);
      }
      if (nxChangeRaw) assertSafeChangeName(nxChangeRaw, '--change 变更名');
      const { detectNextStep } = await import('./run/next.js');
      const nxResult = detectNextStep({ cwd: dir, specDir, change: nxChangeRaw });
      if (args.includes('--apply')) {
        if (nxResult.targetMissing) {
          console.error(`❌ next --apply 拒绝代跑：${nxResult.state}——不自动执行任意变更`);
          process.exit(2);
        }
        if (nxResult.ambiguous) {
          console.error(`❌ next --apply 拒绝代跑：${nxResult.state}——${nxResult.next}`);
          process.exit(2);
        }
        const nxArgv = nxResult.nextCommand && Array.isArray(nxResult.nextCommand.argv) ? nxResult.nextCommand.argv : null;
        if (!nxArgv || nxArgv.length === 0) {
          console.error(`❌ next --apply 拒绝代跑（${nxResult.applyBlockedReason || 'no_structured_command'}）：${nxResult.next}`);
          process.exit(2);
        }
        console.log(`🤖 next --apply 代跑：sillyspec ${nxArgv.join(' ')}\n`);
        const { spawnSync } = await import('node:child_process');
        const { fileURLToPath } = await import('node:url');
        // ESM 无 __dirname（ql-20260911-029：此处曾直接引用，--apply 常态路径必 ReferenceError）
        const r = spawnSync(process.execPath, [fileURLToPath(new URL('../bin/sillyspec.js', import.meta.url)), '--dir', dir, ...nxArgv], { stdio: 'inherit', windowsHide: true });
        process.exit(r.status === null ? 1 : r.status);
      }
      if (json) {
        // 统一 --json 出口（task-03）：旧字段原位（state/next/evidence/nextCommand/applyBlockedReason…）+ CliResult 字段；
        // 目标缺失沿用既有 exit 2（next 面 change_not_found=2，D-015@v1），其余沿用既有 exit 0；待批准推荐 → needs_user
        const { applyBlockedReasonCode } = await import('./run/next.js');
        const nxCode = nxResult.targetMissing || nxResult.applyBlockedReason
          ? applyBlockedReasonCode(nxResult.applyBlockedReason)
          : (nxResult.requiresUser && nxResult.reasonCode) ? nxResult.reasonCode : null;
        const nxStatus = nxResult.requiresUser ? 'needs_user' : (nxResult.targetMissing || nxResult.ambiguous || (!nxResult.nextCommand && nxResult.applyBlockedReason)) ? 'blocked' : 'ok';
        await emitJsonResult(
          { ...nxResult, status: nxStatus, reason_code: nxCode, reason: nxStatus === 'ok' ? '' : nxResult.next },
          nxResult.targetMissing ? 2 : 0,
          { change: nxChangeRaw, command: 'next', cwd: dir },
        );
        break;
      }
      if (nxResult.targetMissing) {
        console.error(`❌ ${nxResult.state}`);
        console.error(`   ${nxResult.next}`);
        process.exit(2);
      }
      console.log('🤖 SillySpec 状态探测');
      console.log(`   状态：${nxResult.state}`);
      if (nxResult.activeChanges.length > 0) {
        for (const c of nxResult.activeChanges) {
          console.log(`   - ${c.name}（task ${c.checked}/${c.total}）`);
        }
      }
      console.log(`   👉 下一步：${nxResult.next}`);
      if (Array.isArray(nxResult.allowedActions) && nxResult.allowedActions.length > 0) {
        console.log(`   ✅ 允许动作：${nxResult.allowedActions.map((a) => `${a.id || a.action || a.command}${a.command ? `（${a.command}）` : ''}${a.allowed === false ? '（当前不可用）' : ''}`).join('；')}`);
      }
      if (Array.isArray(nxResult.preconditions) && nxResult.preconditions.length > 0) {
        console.log(`   ⛔ 尚未满足前提：${nxResult.preconditions.map((p) => `${p.code}${p.met ? '（已满足）' : ''}`).join('；')}`);
      }
      if (Array.isArray(nxResult.masterCoordinationRequired) && nxResult.masterCoordinationRequired.length > 0) {
        console.log(`   🎛️ 需主控协调：${nxResult.masterCoordinationRequired.map((m) => `${m.action}${m.command ? `（${m.command}）` : ''}`).join('；')}`);
      }
      if (Array.isArray(nxResult.detailLines) && nxResult.detailLines.length > 0) {
        for (const l of nxResult.detailLines) console.log(`   ${l}`);
      }
      if (nxResult.evidence.length > 0) {
        console.log(`   依据：${nxResult.evidence.join('、')}`);
      }
      break;
    }
    case 'commit': {
      // 智能提交建议（2026-08-21 审计第二批 G1-G3）：commit skill 此前让 agent 手工收集
      // 语义（LAST_COMMIT_TIME / cat QUICKLOG / 扫变更目录 / 按路径模式分类）——进度库、
      // quicklog、git 全在 CLI 手里。一条命令产出统计 + 语义来源 + conventional 建议 +
      // 可照抄的 git 命令。**默认只建议不执行**（确认权在人，对齐 skill 绝对规则「不要自动提交」）；
      // --apply（P1-6，noai-ir-roadmap §4）唯一例外且只限归档语境（文件已验收 + pathspec
      // 显式 + pathspec 限定 commit 不扫并行会话暂存）——agent 上下文「需人确认」是伪约束，
      // 通用自动 git 在多会话仓是历史重灾区，故收窄到这一处。
      if (args.includes('--apply')) {
        const apChangeIdx = args.indexOf('--change');
        const apChange = apChangeIdx >= 0 && args[apChangeIdx + 1] && !String(args[apChangeIdx + 1]).startsWith("--") ? args[apChangeIdx + 1] : null;
        if (!apChange) {
          console.error('用法: sillyspec commit --apply --change <名>\n  只限归档语境（changes.status=archived 或 current_stage=archive）执行归档产物提交');
          process.exit(2);
        }
        assertSafeChangeName(apChange, '--change 变更名');
        const { applyArchiveCommit } = await import('./commit-suggest.js');
        const r = applyArchiveCommit({ cwd: dir, specDir, changeName: apChange });
        if (!r.ok) {
          console.error(`❌ commit --apply 拒绝: ${r.reason}`);
          process.exit(1);
        }
        console.log(`✅ 归档提交完成（pathspec 限定 ${r.paths.length} 个路径，不含并行会话暂存）：`);
        for (const p of r.paths) console.log(`   - ${p}`);
        console.log(`\n💬 ${r.subject}`);
        if (r.output) console.log(r.output.split('\n').map(l => '   ' + l).join('\n'));
        break;
      }
      const { collectCommitContext } = await import('./commit-suggest.js');
      const cc = collectCommitContext({ cwd: dir, specDir });
      if (json) {
        console.log(JSON.stringify({ command: 'commit', ...cc }, null, 2));
        break;
      }
      if (!cc.hasChanges) {
        console.log('📭 没有需要提交的修改（工作区干净）');
        break;
      }
      console.log(`📦 待提交变更（${cc.changedCount} 个文件${cc.untrackedCount > 0 ? `，其中未跟踪 ${cc.untrackedCount} 个` : ''}；上方 stat 仅列已跟踪文件的改动）`);
      if (cc.stat) console.log(cc.stat.split('\n').map(l => '   ' + l).join('\n'));
      // 暂存区快照（坑 same-main-staging-pollution，2026-08-28 实证：同 main 双会话共享暂存区，
      // A 的 commit 扫入 B 暂存的文件）：git commit 只含暂存内容——提交前把快照亮出来供核对。
      {
        const { collectStagedArea } = await import('./commit-suggest.js');
        const staged = collectStagedArea({ cwd: dir });
        if (staged.available && staged.staged.length > 0) {
          console.log(`\n📌 暂存区快照（git diff --cached --name-only，你的下一次 git commit 将恰好含这 ${staged.staged.length} 个文件）：`);
          for (const f of staged.staged.slice(0, 15)) console.log(`   - ${f}`);
          if (staged.staged.length > 15) console.log(`   … 共 ${staged.staged.length} 个`);
          console.log(`   ⚠️ 同 main 并行会话共享同一暂存区——快照里非本会话的文件请先 git restore --staged <file> 剔除，否则会被你的 commit 扫入`);
        } else if (staged.available) {
          console.log(`\n📌 暂存区为空（git commit 前需先 git add；用 pathspec 级 add 防扫入无关文件）`);
        }
      }
      if (cc.quickEntries.length > 0) {
        console.log(`\n📝 QUICKLOG（上次提交 ${cc.lastCommitTime || '（无）'} 之后 ${cc.quickEntries.length} 条）：`);
        for (const q of cc.quickEntries) {
          console.log(`   ${q.status === '已完成' ? '✅' : '⏳'} ${q.qlId} | ${q.title}${q.status === '已完成' ? '' : '（进行中，不进 commit 语义）'}`);
        }
      }
      if (cc.checkedTasks.length > 0) {
        console.log(`\n✅ execute 已勾 task：`);
        for (const t of cc.checkedTasks) console.log(`   - [${t.change}] ${t.item}`);
      }
      if (cc.stageArtifacts.length > 0) {
        console.log(`\n📁 阶段产出：${cc.stageArtifacts.join(' / ')}`);
      }
      if (cc.suggestion) {
        console.log(`\n💡 建议 commit message：`);
        console.log(`   ${cc.suggestion.subject}`);
        if (cc.suggestion.body) {
          console.log(cc.suggestion.body.split('\n').map(l => '   ' + l).join('\n'));
        }
        const bodyArgs = cc.suggestion.body ? ` -m "${cc.suggestion.body.replace(/"/g, '\\"').replace(/\n/g, ' ')}"` : '';
        // 规则 18（2026-09-10 目录级 git add 事故）：建议命令用显式 pathspec，不再教 git add -A
        console.log(`\n   执行：git add -- <本次文件…> && git commit -m "${cc.suggestion.subject.replace(/"/g, '\\"')}"${bodyArgs} -- <本次文件…>`);
      } else {
        console.log('\n💡 无语义来源匹配——请结合上方 diff stat 手写 message');
      }
      console.log('\n（本命令只建议不提交；确认后执行上面的命令）');
      break;
    }
    case 'verify-probes': {
      // verify-probes 命令族随 verify 阶段退役（2026-11-26-verify-stage-retire）
      console.error('❌ verify-probes 已退役：verify 阶段删除，探针/骨架/draft 机制一并下线。')
      console.error('   完整流程现为 brainstorm → plan → execute → archive；收口实测门随 run archive 执行。')
      process.exit(2)
    }
    case 'review-dispatch': {
      // tier=independent 独立审查的平台派发命令（2026-09-10-review-dispatch FR-01~04 / D-001~003@1）：
      // 三形态——缺省=create（probe 三层前置 + createMission(external) + dispatchWorker(read_only)，
      // 异步立即返回）、--status=轮询+停滞检测+终态回收（artifacts→schema/docHash 校验→落盘既有
      // stage-reviews 路径）、--kill=清在途记录+平台处置指引（处置权在人）。薄壳：全部逻辑在
      // src/review-dispatch.js（可测核心），此处只做 flag 解析与退出码。
      const rdChangeIdx = args.indexOf('--change');
      const rdChange = rdChangeIdx >= 0 && args[rdChangeIdx + 1] && !String(args[rdChangeIdx + 1]).startsWith("--") ? args[rdChangeIdx + 1] : null;
      const rdStageIdx = args.indexOf('--stage');
      const rdStage = rdStageIdx >= 0 && args[rdStageIdx + 1] && !String(args[rdStageIdx + 1]).startsWith("--") ? args[rdStageIdx + 1] : null;
      const rdStatus = args.includes('--status');
      const rdKill = args.includes('--kill');
      const rdSalvage = args.includes('--salvage');
      const rdMode = rdKill ? 'kill' : rdStatus ? 'status' : 'create';
      const rdUsage = '用法: sillyspec review-dispatch --change <名> --stage <brainstorm|plan|execute> [--status] [--kill] [--status --salvage]\n' +
        '  缺省=派发（probe 前置→create_mission(external)→dispatch_worker(read_only)，异步返回 missionId）\n' +
        '  --status=轮询状态+停滞提示；worker completed 自动回收落盘 review.json（reviewer.channel=platform）\n' +
        '  --status --salvage=终态原文兜底：worker-answer.md 落盘 + register-stage-review --from 回收指引（提取失败时用）\n' +
        '  --kill=清本地在途记录+平台处置指引（不自动 kill，处置权在人）';
      if (!rdChange) { console.error(rdUsage); process.exit(2); }
      if (rdSalvage && !rdStatus) {
        console.error(`❌ --salvage 仅与 --status 组合使用（completed 提取失败后的终态原文兜底回收）\n${rdUsage}`);
        process.exit(2);
      }
      assertSafeChangeName(rdChange, '--change 变更名');
      if (rdMode === 'create' && !['brainstorm', 'plan', 'execute'].includes(rdStage)) {
        console.error(`❌ create 形态必须 --stage ∈ brainstorm|plan|execute（实际：${rdStage || '缺'}）\n${rdUsage}`);
        process.exit(2);
      }
      const { runReviewDispatch, readReviewDispatchConfig } = await import('./review-dispatch.js');
      const rdCfg = readReviewDispatchConfig(dir);
      // MCP client：kill 不需要网络；create/status 需要（未配置时核心层 probe no-config 退出并给降级指引）
      let rdClient = null;
      if (rdMode !== 'kill') {
        const { SillyHubMcpClient } = await import('./sillyhub-mcp/client.js');
        rdClient = new SillyHubMcpClient({ cwd: dir });
      }
      // specBase：与其他顶级命令同口径（平台接管优先；无 pointer 回退本地 .sillyspec）
      const rdSpecBase = resolvePlatformSpecDir(dir, specDir);
      const r = await runReviewDispatch({
        mode: rdMode, cwd: dir, specBase: rdSpecBase, changeName: rdChange, stage: rdStage,
        client: rdClient, budgetUsd: rdCfg.budget_usd, stallMs: rdCfg.stall_ms, salvage: rdSalvage,
      });
      if (r.ok) {
        if (r.statusLine) console.log(`🛰️ ${r.statusLine}`);
        if (r.state === 'completed') {
          console.log(`✅ 平台审查回收完成：review.json 已落 ${r.reviewPath}（verdict ${r.verdict}）——重跑阶段 --done 走 Stage Review Gate`);
        } else if (rdMode === 'create') {
          console.log(`✅ 已派发：mission ${r.missionId} / worker ${r.workerId}（reviewRunId ${r.reviewRunId}）`);
        }
        if (r.stalled) console.warn(`⚠️ ${r.stallHint}`);
        if (r.nextStep && rdMode !== 'kill') console.log(`👉 ${r.nextStep}`);
        if (rdMode === 'kill') console.log(`👉 ${r.platformHint}`);
      } else {
        console.error(`❌ review-dispatch（${rdMode}）: ${r.reason}`);
        if (r.statusLine) console.error(`   ${r.statusLine}`);
        if (r.salvagePath) console.error(`   📄 worker 终态原文：${r.salvagePath}`);
        if (r.errors) for (const e of r.errors) console.error(`   - ${e}`);
        if (r.guidance) console.error(`   下一步：\n${r.guidance}`);
        process.exitCode = 1;
      }
      break;
    }
    case 'module-docs-sync': {
      // 模块文档 sidecar 同步命令化（2026-09-09 刀批）：diff 归属模块 → sidecar 追加变更索引行 +
      // 卡 updated_at 戳——机械部分 CLI 代算，卡片正文语义更新仍归 agent/归档流程。幂等。
      const mdsChangeIdx = args.indexOf('--change');
      const mdsChange = mdsChangeIdx >= 0 && args[mdsChangeIdx + 1] && !String(args[mdsChangeIdx + 1]).startsWith("--") ? args[mdsChangeIdx + 1] : null;
      const mdsNoteIdx = args.indexOf('--note');
      const mdsNote = mdsNoteIdx >= 0 && args[mdsNoteIdx + 1] && !String(args[mdsNoteIdx + 1]).startsWith("--") ? args[mdsNoteIdx + 1] : null;
      if (!mdsChange) {
        console.error('用法: sillyspec module-docs-sync --change <name> [--note "一句话"] [--json]\n  diff 归属模块 → sidecar 追加变更索引行 + 卡 updated_at 戳（幂等；卡片正文语义更新仍归 agent）');
        process.exit(2);
      }
      const { syncModuleDocSidecars } = await import('./module-impact.js');
      const mdsResult = syncModuleDocSidecars({ cwd: dir, changeName: mdsChange, note: mdsNote, specDir });
      if (json) {
        console.log(JSON.stringify({ command: 'module-docs-sync', change: mdsChange, ...mdsResult }, null, 2));
        break;
      }
      if (mdsResult.reason) console.log(mdsResult.reason);
      if (mdsResult.synced.length > 0) {
        console.log(String.fromCharCode(9989) + ' sidecar 已同步 ' + mdsResult.synced.length + ' 个模块: ' + mdsResult.synced.join(', '));
        console.log('   卡 updated_at 已戳；卡片正文语义更新（如需要）仍归归档流程/agent。');
      }
      if (mdsResult.skipped.length > 0) console.log(String.fromCharCode(8505) + ' 已含本变更行跳过: ' + mdsResult.skipped.join(', '));
      if (mdsResult.unmatched.length > 0) console.log(String.fromCharCode(9888) + ' 未匹配模块的文件 ' + mdsResult.unmatched.length + ' 个（不入 sidecar）: ' + mdsResult.unmatched.slice(0, 5).join(', '));
      break;
    }
    case 'plan-adopt-waves': {
      // plan.md Wave 段一键重排（坑 wave-manual-mismatch-noise，2026-08-24 用户反馈二期）：
      // 手排 Wave 与拓扑比对不一致需手改；依赖方向硬拦（plan-postcheck）落地后给一条零手写出路。
      // depMap 与 postcheck 同源（collectTaskDepMap）→ topoSortWaves → 重写 Wave 段 + 同步任务总表 W 列。
      const pawChangeIdx = args.indexOf('--change');
      const pawChange = pawChangeIdx >= 0 && args[pawChangeIdx + 1] && !String(args[pawChangeIdx + 1]).startsWith("--") ? args[pawChangeIdx + 1] : null;
      const pawDryRun = args.includes('--dry-run');
      if (!pawChange) {
        console.error('用法: sillyspec plan-adopt-waves --change <name> [--dry-run] [--json] [--spec-dir <path>]\n  把 plan.md 的 Wave 段一键重排为 depends_on 拓扑分组（同步任务总表 W 列；--dry-run 只看不写）');
        process.exit(2);
      }
      assertSafeChangeName(pawChange, '--change 变更名');
      const { adoptPlanWaves } = await import('./plan-adopt-waves.js');
      const pawSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const pawResult = adoptPlanWaves({ changeDir: join(pawSpecBase, 'changes', pawChange), dryRun: pawDryRun });
      if (json) {
        console.log(JSON.stringify({ command: 'plan-adopt-waves', change: pawChange, ...pawResult }, null, 2));
        break;
      }
      if (!pawResult.ok) {
        console.error(`❌ ${pawResult.error}`);
        process.exit(1);
      }
      console.log('📊 拓扑分组（depends_on）：');
      pawResult.waves.forEach((wave, i) => {
        console.log(`   Wave ${i + 1}: ${wave.join(', ')}`);
      });
      if (pawDryRun) {
        console.log(`\n👁️ dry-run——将写入 ${pawResult.planPath} 的 Wave 段预览：`);
        for (const l of pawResult.waveBlock) console.log(`   ${l}`);
      } else {
        console.log(`\n✅ plan.md Wave 段已重排: ${pawResult.planPath}（任务总表 W 列更新 ${pawResult.tableRowsUpdated} 行${pawResult.tableRowsSkipped > 0 ? `，${pawResult.tableRowsSkipped} 行非模板格式未改` : ''}；行尾统一 LF）`);
      }
      if (pawResult.postcheck) {
        const pc = pawResult.postcheck;
        if ((pc.errors || []).length > 0) {
          console.warn(`⚠️ 重排后 blueprint 一致性问题（topo 只看依赖不看文件重叠——同 Wave 共享路径需手动拆分或补 depends_on）：`);
          for (const e of pc.errors.slice(0, 10)) console.warn(`   ${e}`);
          if (pc.errors.length > 10) console.warn(`   …等共 ${pc.errors.length} 条`);
        } else {
          console.log('✅ 重排后 blueprint 一致性校验通过（无同 Wave 共享路径冲突）');
        }
        for (const w of (pc.warnings || []).slice(0, 5)) console.warn(`⚠️ ${w}`);
      }
      break;
    }
    case 'module-impact': {
      // archive 模块影响矩阵骨架（2026-08-21 审计第三批 D3）：文件×模块归属按 _module-map.yaml
      // paths 前缀匹配预填（机械），影响类型/review 标记留 <!--TODO-->（语义）。已存在不覆盖。
      // --fill-skipped（2026-10-07-flow-friction-batch3 task-04）：pending 死信一键回填——verify
      // 硬拦「更新结果」pending/待办行后 agent 实测写一次性脚本批量回填，CLI 化（与门禁
      // extractPendingDocSyncRows 同源解析口径）。
      const miChangeIdx = args.indexOf('--change');
      const miChange = miChangeIdx >= 0 && args[miChangeIdx + 1] && !String(args[miChangeIdx + 1]).startsWith("--") ? args[miChangeIdx + 1] : null;
      if (!miChange) {
        console.error('用法: sillyspec module-impact --change <name> [--json] [--spec-dir <path>]\n  生成 module-impact.md 骨架（模块影响矩阵按 module-map 预填 + 未匹配文件清单；已存在不覆盖）\n  sillyspec module-impact --change <name> --fill-skipped [--reason "<一句话原因>"]\n    「更新结果」表 pending/待办行一键回填 skipped（--reason 追加进操作列——对齐文件内规则「确定不同步的行改 skipped 并在操作列写明原因」）；done 行与其余内容逐字不动，幂等');
        process.exit(2);
      }
      assertSafeChangeName(miChange, '--change 变更名');
      if (args.includes('--fill-skipped')) {
        const miSpecBase0 = resolvePlatformSpecDir(dir, specDir) || specDir || join(dir, '.sillyspec');
        const miPath0 = join(miSpecBase0, 'changes', miChange, 'module-impact.md');
        const miReasonIdx = args.indexOf('--reason');
        const miReason = miReasonIdx >= 0 && args[miReasonIdx + 1] && !String(args[miReasonIdx + 1]).startsWith("--") ? args[miReasonIdx + 1] : '';
        const { fillModuleImpactSkipped } = await import('./run/complete-handlers.js');
        const miRes = fillModuleImpactSkipped(miPath0, { reason: miReason });
        if (!miRes.ok) {
          console.error(`❌ ${miRes.error}`);
          process.exit(2);
        }
        if (miRes.filled === 0) {
          console.log(`ℹ️ 无 pending/待办行可回填（幂等零改动）: ${miPath0}`);
        } else {
          console.log(`✅ 已回填 ${miRes.filled} 行 pending/待办 → skipped${miReason ? `（操作列追加——skipped：${miReason}）` : '（未给 --reason 只翻状态——建议补真实原因）'}: ${miPath0}`);
          console.log(`   archive 前置死信校验（extractPendingDocSyncRows 同源口径）将不再拦这些行；reason 是审计面，请确认真实。`);
        }
        break;
      }
      const { generateModuleImpactSkeleton } = await import('./module-impact.js');
      const miResult = generateModuleImpactSkeleton({ cwd: dir, changeName: miChange, specDir });
      if (!miResult) {
        console.log('ℹ️ 无 module-map 或无 diff 文件可归类——骨架无从生成，agent 全手写（模块索引缺失可先跑 sillyspec modules rebuild）');
        break;
      }
      const miSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const miPath = join(miSpecBase, 'changes', miChange, 'module-impact.md');
      if (json) {
        console.log(JSON.stringify({ command: 'module-impact', change: miChange, path: miPath, ...miResult }, null, 2));
        break;
      }
      if (existsSync(miPath)) {
        console.log(`ℹ️  module-impact.md 已存在，不覆盖: ${miPath}`);
        break;
      }
      writeFileSync(miPath, miResult.markdown);
      console.log(`✅ 已生成 module-impact.md 骨架: ${miPath}`);
      console.log(`   归类 ${miResult.matchedCount} 个文件，未匹配 ${miResult.unmatchedCount} 个；影响类型列逐行替换 <!--TODO-->。`);
      break;
    }
    case 'scope-audit': {
      // 变更范围对账命令化（2026-09-10-change-scope-audit task-03，FR-02）：Wave 1 纯函数
      // computeChangeScopeAudit 的 CLI 形态——用户与 agent 不依赖阶段 --done 时点，随时查
      // 「计划改动 × 实际改动」三态全表（✓ 计划内 / ⚠️ 计划外 / ⚠️ 计划未动；quick 会话出
      // 归属表）。advisory only（D-006）：只读不落盘、不写门禁状态、既有命令行为零变化；
      // 路由形态对齐 verify-probes（:897）/ module-impact（:1041）先例——--change 必填缺参
      // 用法错 exit 2、assertSafeChangeName 消毒、动态 import、--json 结构化输出、运行错
      // fail-soft 出错误摘要 exit 1 不抛栈。
      // 画像双出口（2026-09-14-quick-exit-tiered-gates task-03，FR-04 / D-008）：quick 会话的
      // gateProfile 由 computeChangeScopeAudit 结果对象携带——--json 出口经 ...saResult 展开
      // 自动透出（gateProfile-json）、表格出口经 renderScopeAuditTable 按存在性追加 [gate]
      // 画像段（gate-table-section），本层零分支零新解析；--file 子命令行为不变。
      const saChangeIdx = args.indexOf('--change');
      const saChange = saChangeIdx >= 0 && args[saChangeIdx + 1] && !String(args[saChangeIdx + 1]).startsWith("--") ? args[saChangeIdx + 1] : null;
      if (!saChange) {
        console.error('用法: sillyspec scope-audit --change <name> [--file <path>] [--json] [--spec-dir <path>]\n  变更范围对账：计划×实际三态全表 + 行数（quick 会话传 quick-<8hex> 出归属表，附 [gate] 分级门禁画像——表格画像段与 --json gateProfile 字段；跨仓条目按 local.yaml repos 分仓真实对账——--json 出 repos[] 仓库维度汇总；已归档变更可查——快照冻结记录态）；--file <path> 看单文件变化内容（对账同源锚点的 git diff，跨仓行路由该仓锚点区间）；advisory 只读展示，不构成门禁');
        process.exit(2);
      }
      assertSafeChangeName(saChange, '--change 变更名');
      // --file（quick-63776328）：单文件 diff 内容查看——锚点与表格行数同源（getFileDiff 内部
      // 复用 computeChangeScopeAudit 锚 + resolveDiffRoot），用户无需手记基点/worktree 路径。
      const saFileIdx = args.indexOf('--file');
      const saFile = saFileIdx >= 0 && args[saFileIdx + 1] && !String(args[saFileIdx + 1]).startsWith('--') ? args[saFileIdx + 1] : null;
      const { computeChangeScopeAudit, renderScopeAuditTable, getFileDiff } = await import('./scope-audit.js');
      // specBase 解析对齐 verify-probes 的 worktree 锚定主仓口径（坑 worktree-spec-artifact-misplace）：
      // resolvePlatformSpecDir 仍先调（保留平台接管 fail-closed 检查副作用），但仅 pointer 存在时才把
      // 返回值当平台根——无 pointer 时它回退 resolveSpecDir(cwd) 会返回 worktree 副本根，误当
      // platformBase 会让锚定被跳过。无显式 --spec-dir 时 detectWorktreeSpecDrift 锚回主仓
      // （worktree 副本里查不到主仓 change 目录——dogfood 自测即此形态）。
      const saResolved = resolvePlatformSpecDir(dir, specDir);
      const saPlatformBase = existsSync(join(dir, '.sillyspec-platform.json')) ? saResolved : null;
      let saSpecBase = saPlatformBase || resolveSpecDir(dir, { specDir: specDir || undefined });
      let saDriftAnchor = null;
      if (!saPlatformBase && !specDir) {
        const saWt = detectWorktreeSpecDrift(saSpecBase);
        if (saWt) {
          console.warn(`⚠️ 已自动锚定主仓 spec：${saWt.mainSpecBase}（原 cwd 命中 worktree 副本 ${saWt.changeName}，scope-audit 对账读主仓，流程继续）`);
          saSpecBase = saWt.mainSpecBase;
          saDriftAnchor = saWt.mainSpecBase;
        }
      }
      // full-flow 变更目录存在性预检（endpoints baseline 先例同款）：post-apply 形态下实际侧三源
      // 对「变更不存在」不敏感（status 成功即 ok=true，会把主仓脏区误当实际侧），靠预检给明确
      // 错误摘要 exit 1；quick 会话 id 无 changes/ 目录（guard 祖先链定位），不预检；ql-xxx
      // 条目号同 quick 会话 id（ql-xxx 反查走 quicklog/patches，亦无 changes/ 目录）不预检。
      // 归档形态兼容（quick-8aa52289）：changes/<名> 不在 → 接受 changes/archive/<名>（scope-audit
      // 内部走快照记录态/HEAD 未提交窗口兜底）。
      if (!/^quick-[0-9a-f]{8}$/.test(saChange)
        && !/^ql-\d{8}-\d{3}-[0-9a-f]{4}$/.test(saChange)
        && !existsSync(join(saSpecBase, 'changes', saChange))
        && !existsSync(join(saSpecBase, 'changes', 'archive', saChange))) {
        console.error(`❌ 变更目录不存在（活跃与归档区均未找到）: ${join(saSpecBase, 'changes', saChange)}（确认 --change 名，或 --spec-dir 指向主仓 .sillyspec）`);
        process.exit(1);
      }
      // --file 分支：单文件 diff（预检同表模式——锚点依赖变更上下文；json 面出结构化）
      if (saFile) {
        let fd;
        try {
          fd = await getFileDiff({ cwd: dir, specBase: saSpecBase, changeName: saChange, platformOpts: saDriftAnchor ? { specDriftAnchor: saDriftAnchor } : null, filePath: saFile });
        } catch (e) {
          console.error(`❌ scope-audit --file 执行失败: ${e && e.message ? String(e.message).split('\n')[0] : e}`);
          process.exit(1);
        }
        if (json) {
          console.log(JSON.stringify({ command: 'scope-audit', change: saChange, file: saFile, ...fd }, null, 2));
        } else if (fd.ok && fd.diff) {
          console.log(`📄 ${saFile}（${fd.mode}｜锚点 ${fd.anchorLabel}｜git diff 原生格式）`);
          console.log(fd.diff);
        } else {
          console.log(`ℹ️ ${saFile}（${fd.mode}｜锚点 ${fd.anchorLabel || '—'}）：${fd.note || '无 diff'}`);
        }
        if (!fd.ok) process.exitCode = 1;
        break;
      }
      // 计算包在 withJsonOutput 内（gate/derive 先例同款）：quick 模式重跑 auditQuickCompletion
      // 的既有 console 输出（并发 warn 等，R-07）不污染 --json 的 stdout。
      let saResult;
      try {
        saResult = await withJsonOutput(json, () => computeChangeScopeAudit({ cwd: dir, specBase: saSpecBase, changeName: saChange, platformOpts: saDriftAnchor ? { specDriftAnchor: saDriftAnchor } : null }));
      } catch (e) {
        console.error(`❌ scope-audit 计算失败: ${e && e.message ? String(e.message).split('\n')[0] : e}`);
        process.exit(1);
      }
      if (json) {
        console.log(JSON.stringify({ command: 'scope-audit', change: saChange, ...saResult }, null, 2));
      } else {
        console.log(renderScopeAuditTable(saResult));
      }
      // ok=false（quick 会话不存在 / 实际侧整体失败）→ 明确错误摘要 + exit 1（json 面摘要走
      // stderr，stdout 保持合法 JSON）
      if (saResult && saResult.ok === false) {
        console.error(`❌ scope-audit 对账不可用: ${saResult.degradedReason || '未知原因'}`);
        process.exitCode = 1;
      }
      break;
    }
    case 'endpoints': {
      // endpoints artifact 生成（2026-08-21 审计第三批 H6）：后端 router task 的 endpoints.json
      // 此前靠 agent 手扫装饰器手写（易漏 endpoint）。CLI 复用 endpoint-extractor 全套提取器
      // （FastAPI @router.* / Express router.* / Spring @*Mapping）静态扫描生成，
      // sillyspec validate-artifacts 契约面校验消费该产物（原 verify 探针 5 已随阶段退役）。
      // --all-tasks（坑 probe5-single-task-artifact-scope，2026-08-28 实证：单 task 产物对账
      // 产生大量假 missing）：聚合模式——逐 task 卡提取，各自落 contract-artifacts/<change>/<task>/，
      // 聚合形态与原 verifyApiParity 聚合读侧同构（contract-artifacts/<change>/*/endpoints.json 全量并集）。
      const epSub = filteredArgs[1];
      // 子分发（变更 2026-09-07-endpoint-baseline task-02）：baseline（变更前基线）+ extract（原样）。
      if (epSub === 'baseline') {
        // 端点基线（D-002 gap-1）：变更起点全仓现扫端点集快照 → .runtime/endpoint-baselines/
        // <change>.json（幂等，已拍过不覆盖——首次跑即变更前状态，重跑保持原快照）。归档 delta
        // 端点增删的 before 侧；扫描/落盘在 endpoint-baseline.js 纯函数，此处只做参数解析 +
        // worktree 主仓锚定 + 输出。
        const ebChangeIdx = args.indexOf('--change');
        const ebChange = ebChangeIdx >= 0 && args[ebChangeIdx + 1] && !String(args[ebChangeIdx + 1]).startsWith("--") ? args[ebChangeIdx + 1] : null;
        if (!ebChange) {
          console.error('用法: sillyspec endpoints baseline --change <name> [--spec-dir <path>] [--json]\n  拍变更前端点基线（全仓现扫，幂等已拍过不覆盖）→ .runtime/endpoint-baselines/<change>.json；归档 delta 端点增删的 before 侧。\n  execute worktree 内跑：扫描根与落点自动锚定主仓（变更前代码在主仓；worktree 内是交付态且其 .runtime 随清理丢失）');
          process.exit(2);
        }
        assertSafeChangeName(ebChange, '--change 变更名');
        // worktree 主仓锚定（D-002 gap-1 关键）：cwd 在 execute worktree 内时——
        // ① 扫描 cwd 若保持 worktree：扫到的是 baseline 检出 + 本变更改动（非「变更前」端点集）；
        // ② runtimeRoot 若随 cwd 落 worktree 副本 .runtime：基线随 worktree 清理静默丢失。
        // 判据同 resolveEffectiveDir（P1-1）/ worktree.js _resolveMainRepoRoot：--git-dir ≠
        // --git-common-dir 且非 submodule = linked worktree，common-dir（可能是相对路径，须相对
        // dir 绝对化）父目录即主仓根 → 扫描根与 spec 解析都锚过去（--spec-dir 显式指定仍优先）。
        let ebScanCwd = dir;
        let ebSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
        // --json 纪律（design §8）：机器输出模式下人类提示走 stderr，stdout 只留最终 JSON
        const ebNote = (msg) => { (json ? console.error : console.log)(msg); };
        try {
          const gd = git(dir, ['rev-parse', '--git-dir']);
          const gcd = git(dir, ['rev-parse', '--git-common-dir']);
          const superProj = git(dir, ['rev-parse', '--show-superproject-working-tree']);
          if (gd && gcd && gd !== gcd && !superProj) {
            const ebMainRoot = dirname(resolve(dir, gcd));
            if (ebMainRoot !== dir && existsSync(ebMainRoot)) {
              ebNote(`⚠️ cwd 在 linked worktree 内，基线扫描根与落点已锚定主仓: ${ebMainRoot}（变更前代码在主仓；worktree 内是交付态且其 .runtime 随清理丢失，防基线静默失效）`);
              ebScanCwd = ebMainRoot;
              ebSpecBase = resolvePlatformSpecDir(ebMainRoot, specDir) || join(ebMainRoot, '.sillyspec');
              // 显式 --spec-dir 指向 worktree 副本（任意形态——手建目录/检出副本；下方 drift 只认
              // .runtime/worktrees 检出形态，覆盖不了手建副本）→ 重算结果仍在 worktree 内时锚回主仓
              if (!resolve(ebSpecBase).toLowerCase().startsWith(resolve(ebMainRoot).toLowerCase() + sep)) {
                ebNote(`⚠️ 显式 spec 命中 worktree 副本（${ebSpecBase}），基线落点一并锚定主仓: ${join(ebMainRoot, '.sillyspec')}`);
                ebSpecBase = join(ebMainRoot, '.sillyspec');
              }
            }
          }
        } catch { /* git 不可用/非仓库 → 不锚定，按原 cwd 继续 */ }
        // 终局兜底（同下方 extract 分支 detectWorktreeSpecDrift 用法，无论上面是否已锚定都跑：
        // --spec-dir 显式指向 worktree 副本 spec 时，上面重算 resolvePlatformSpecDir 仍原样
        // 返回该显式路径）——spec 命中副本 → 锚回主仓，防 runtimeRoot 落副本 .runtime。
        const ebDrift = detectWorktreeSpecDrift(ebSpecBase);
        if (ebDrift) {
          ebNote(`⚠️ 已自动锚定主仓 spec: ${ebDrift.mainSpecBase}（基线落主仓；当前 spec 命中 worktree 副本 ${ebDrift.changeName}，流程继续）`);
          ebSpecBase = ebDrift.mainSpecBase;
        }
        const ebRuntimeRoot = (await import('./run/shared.js')).resolveRuntimeRoot({ specRoot: specDir }, ebSpecBase);
        const { captureEndpointBaseline } = await import('./endpoint-baseline.js');
        const ebResult = captureEndpointBaseline({ cwd: ebScanCwd, changeName: ebChange, runtimeRoot: ebRuntimeRoot });
        if (json) {
          console.log(JSON.stringify({ command: 'endpoints-baseline', change: ebChange, ok: !ebResult.error, ...ebResult }, null, 2));
          if (ebResult.error) process.exit(1);
          break;
        }
        if (ebResult.error) {
          console.error(`❌ 端点基线拍摄失败: ${ebResult.error}`);
          process.exit(1);
        }
        if (!ebResult.written) {
          console.log(`ℹ️  端点基线已存在，跳过（幂等不覆盖）: ${join(ebRuntimeRoot, 'endpoint-baselines', `${ebChange}.json`)}`);
          break;
        }
        console.log(`✅ 已拍变更前端点基线（${ebResult.count} 个端点）→ ${ebResult.path}`);
        console.log('   幂等：已拍过不覆盖（重跑保持首次快照）；归档 delta 用它计算端点增删（before 侧）。');
        break;
      }
      if (epSub !== 'extract') {
        console.error('用法: sillyspec endpoints extract --change <name> [--task task-NN | --all-tasks] [--dir <backendRoot> | --files <a.py,b.js...>] [--spec-dir <path>]\n  静态扫描后端路由装饰器生成 endpoints.json（FastAPI/Express/Spring）；sillyspec validate-artifacts 契约面校验消费（verify 探针 5 已随阶段退役）。\n  --all-tasks：聚合逐 task 卡 allowed_paths 各自提取（推荐）。\n  execute worktree 模式：allowed_paths 自动按 worktree 根解析，产物恒落主仓 spec（坑 endpoints-extract-worktree-pitfalls）\nsillyspec endpoints baseline --change <name> [--spec-dir <path>] [--json]\n  拍变更前端点基线（全仓现扫，幂等已拍过不覆盖）→ .runtime/endpoint-baselines/<change>.json；归档 delta 端点增删的 before 侧。worktree 内跑自动锚定主仓。');
        process.exit(2);
      }
      const epChangeIdx = args.indexOf('--change');
      const epChange = epChangeIdx >= 0 && args[epChangeIdx + 1] && !String(args[epChangeIdx + 1]).startsWith("--") ? args[epChangeIdx + 1] : null;
      const epTaskIdx = args.indexOf('--task');
      const epTask = epTaskIdx >= 0 && args[epTaskIdx + 1] && !String(args[epTaskIdx + 1]).startsWith("--") ? args[epTaskIdx + 1] : null;
      const epAllTasks = args.includes('--all-tasks');
      const epDirIdx = args.indexOf('--dir');
      const epDir = epDirIdx >= 0 && args[epDirIdx + 1] && !String(args[epDirIdx + 1]).startsWith("--") ? args[epDirIdx + 1] : null;
      const epFilesIdx = args.indexOf('--files');
      const epFilesRaw = epFilesIdx >= 0 && args[epFilesIdx + 1] && !String(args[epFilesIdx + 1]).startsWith("--") ? args[epFilesIdx + 1] : null;
      if (!epChange) {
        console.error('❌ 缺 --change <变更名>');
        process.exit(2);
      }
      if (epAllTasks && (epTask || epDir || epFilesRaw)) {
        console.error('❌ --all-tasks 与 --task/--dir/--files 互斥（聚合模式逐 task 卡自动取 allowed_paths）');
        process.exit(2);
      }
      assertSafeChangeName(epChange, '--change 变更名');
      const { extractFastApiEndpoints, extractExpressEndpoints, extractSpringEndpoints, scanBackendEndpoints } = await import('./endpoint-extractor.js');
      const endpoints = [];
      let epSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      // 坑 endpoints-extract-worktree-pitfalls ②（2026-08-29 实测）：CLI 在 execute worktree 内跑时
      // spec 命中副本（worktree 内 checkout 出来的 .sillyspec）→ 产物落 worktree 自己的
      // contract-artifacts/，主仓 validate-artifacts 读不到。复用 detectWorktreeSpecDrift 判据锚回
      // 主仓 spec：产物落点恒主仓，扫描面（--dir/--files 绝对路径）不受影响。
      const epDrift = (await import('./run/shared.js')).detectWorktreeSpecDrift(epSpecBase);
      if (epDrift) {
        console.log(`⚠️ 已自动锚定主仓 spec：${epDrift.mainSpecBase}（endpoints 产物落主仓；当前 cwd 命中 worktree 副本 ${epDrift.changeName}，流程继续）`);
        epSpecBase = epDrift.mainSpecBase;
      }
      const epChangeDir = join(epSpecBase, 'changes', epChange);
      if (!existsSync(epChangeDir)) {
        console.error(`❌ 变更目录不存在: ${epChangeDir}`);
        process.exit(1);
      }
      // 坑 endpoints-extract-worktree-pitfalls ①（2026-08-29 实测 13 task 全 0 端点）：
      // execute worktree 模式下变更代码只在 worktree 里，allowed_paths 按主仓（cwd）相对
      // 解析 0 命中。活跃 worktree meta 存在时相对路径优先按 worktree 根解析——worktree =
      // baseline 检出 + 本变更改动，扫描结果即交付态；不在 worktree 的文件回落主仓（显式
      // --files 绝对路径原样通过）。WorktreeManager 从 worktree 内跑也会经 git-common-dir
      // 锚定主仓 meta（构造器注释），meta 读取失败按无 worktree 处理不阻断。
      let epWorktreeRoot = null;
      try {
        const { WorktreeManager } = await import('./worktree.js');
        const epWtMeta = new WorktreeManager(dir).getMeta(epChange);
        if (epWtMeta?.worktreePath && existsSync(epWtMeta.worktreePath)) epWorktreeRoot = epWtMeta.worktreePath;
      } catch { /* meta 读取失败按无 worktree 处理 */ }
      const resolveScoped = (p) => {
        if (isAbsolute(p)) return p;
        if (epWorktreeRoot) {
          const inWt = join(epWorktreeRoot, p);
          if (existsSync(inWt)) return inWt;
        }
        return resolve(p);
      };
      if (epWorktreeRoot) console.log(`ℹ️  变更有活跃 worktree，扫描面优先按其根解析：${epWorktreeRoot}`);
      const collectFile = (f) => {
        const abs = resolveScoped(f)
        if (!existsSync(abs)) return
        const ext = extname(abs).toLowerCase()
        try {
          if (ext === '.py') endpoints.push(...extractFastApiEndpoints(abs))
          else if (ext === '.js' || ext === '.ts') endpoints.push(...extractExpressEndpoints(abs))
          else if (ext === '.java') endpoints.push(...extractSpringEndpoints(abs))
        } catch { /* 单文件解析失败不阻断整体 */ }
      }
      // 单 task 产物写盘（taskName 归属目录）；返回提取数
      const epRuntimeRoot = (await import('./run/shared.js')).resolveRuntimeRoot({ specRoot: specDir }, epSpecBase);
      const writeArtifact = (taskName, eps) => {
        const artifact = {
          generated_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
          generator: 'sillyspec endpoints extract',
          endpoints: eps.map(e => ({ method: e.method, path: e.path, source: e.source })),
        }
        const epOutDir = join(epRuntimeRoot, 'contract-artifacts', epChange, taskName);
        mkdirSync(epOutDir, { recursive: true });
        const epOutPath = join(epOutDir, 'endpoints.json');
        writeFileSync(epOutPath, JSON.stringify(artifact, null, 2) + '\n');
        return epOutPath;
      }
      if (epDir) {
        endpoints.push(...scanBackendEndpoints(resolve(epDir)));
      } else if (epFilesRaw) {
        for (const f of epFilesRaw.split(',').map(s => s.trim()).filter(Boolean)) collectFile(f)
      } else if (epAllTasks) {
        // 聚合模式：逐 task 卡 allowed_paths 提取，各自落产物目录（聚合读侧形态与原 verifyApiParity 同构）
        const { parseAllowedPaths } = await import('./stages/plan-postcheck.js')
        const tasksDir = join(epChangeDir, 'tasks')
        const taskCards = existsSync(tasksDir)
          ? readdirSync(tasksDir).filter(f => /^task-[\w.-]+\.md$/.test(f)).sort()
          : []
        if (taskCards.length === 0) {
          console.error(`❌ --all-tasks 无 task 卡（${tasksDir} 不存在或无 task-*.md）——先跑 plan 生成 TaskCard`);
          process.exit(1);
        }
        let total = 0
        for (const card of taskCards) {
          const taskName = card.replace(/\.md$/, '')
          const eps = []
          const perFile = (f) => {
            const abs = resolveScoped(f)
            if (!existsSync(abs)) return
            const ext = extname(abs).toLowerCase()
            try {
              if (ext === '.py') eps.push(...extractFastApiEndpoints(abs))
              else if (ext === '.js' || ext === '.ts') eps.push(...extractExpressEndpoints(abs))
              else if (ext === '.java') eps.push(...extractSpringEndpoints(abs))
            } catch { /* 单文件解析失败不阻断整体 */ }
          }
          for (const p of parseAllowedPaths(readFileSync(join(tasksDir, card), 'utf8'))) perFile(p)
          const outPath = writeArtifact(taskName, eps)
          total += eps.length
          console.log(`ℹ️  ${taskName}: ${eps.length} 个端点 → ${outPath}`)
        }
        console.log(`✅ 聚合提取完成：${taskCards.length} 个 task 卡共 ${total} 个端点（探针 5 对账时全量并集消费）`);
        break;
      } else {
        // 默认扫描面：task 卡 allowed_paths ∪ design §6 清单里的具体源码文件
        const { parseFileChangeListDetailed } = await import('./change-list.js')
        const candidates = new Set()
        if (epTask) {
          const cardPath = join(epChangeDir, 'tasks', `${epTask}.md`)
          if (existsSync(cardPath)) {
            const { parseAllowedPaths } = await import('./stages/plan-postcheck.js')
            for (const p of parseAllowedPaths(readFileSync(cardPath, 'utf8'))) candidates.add(p)
          }
        }
        const designPath = join(epChangeDir, 'design.md')
        if (existsSync(designPath)) {
          for (const e of parseFileChangeListDetailed(designPath)) {
            if (!e.path.startsWith('.sillyspec/') && !/[*?[\]]/.test(e.path)) candidates.add(e.path)
          }
        }
        let scanned = 0
        for (const p of candidates) {
          const abs = resolveScoped(p)
          if (!existsSync(abs)) continue
          scanned++
          collectFile(abs)
        }
        if (candidates.size === 0) {
          console.error('❌ 无扫描面：--task 卡无 allowed_paths 且 design.md 无具体文件清单——显式传 --dir <backendRoot> 或 --files <a.py,b.js>，或用 --all-tasks 聚合逐卡提取');
          process.exit(1);
        }
        console.log(`ℹ️  扫描 ${scanned}/${candidates.size} 个清单文件（不存在的跳过）`);
      }
      const outPath = writeArtifact(epTask || 'scan', endpoints);
      console.log(`✅ 提取 ${endpoints.length} 个端点 → ${outPath}`);
      console.log(`   sillyspec validate-artifacts 契约面校验自动消费该产物；FastAPI/Express/Spring 装饰器均支持。`);
      break;
    }
    case 'scan-fix-headers': {
      // scan 文档 header 幂等补填（2026-08-21 审计第三批 E3）：scan-postcheck 对缺
      // author/created_at 只 warning，agent 手改还常忘。本命令补齐（git user + 当前时间），
      // 已有两键的文件不动；有 frontmatter 就地插入，无则补一段。
      const sfhProjectIdx = args.indexOf('--project');
      const sfhProject = sfhProjectIdx >= 0 && args[sfhProjectIdx + 1] && !String(args[sfhProjectIdx + 1]).startsWith("--") ? args[sfhProjectIdx + 1] : null;
      const { fixScanDocHeaders } = await import('./scan-postcheck.js');
      const sfhResult = fixScanDocHeaders({ cwd: dir, specDir, project: sfhProject });
      if (json) {
        console.log(JSON.stringify({ command: 'scan-fix-headers', ...sfhResult }, null, 2));
        break;
      }
      if (sfhResult.fixed.length > 0) {
        for (const f of sfhResult.fixed) console.log(`✅ 已补 header: ${f}`);
      }
      if (sfhResult.skipped.length > 0) console.log(`ℹ️  ${sfhResult.skipped.length} 份已含 author/created_at，未动`);
      if (sfhResult.fixed.length === 0 && sfhResult.skipped.length === 0) console.log('📭 未找到 scan 文档（无 docs/<project>/scan/ 目录）');
      break;
    }
    case 'symbol-impact': {
      // symbol-impact.md 骨架生成（2026-08-21 审计项⑤「报错即生成」的命令入口）：gate 此前
      // 只报错不代填 → agent 从零手写整份报告，忘一个 task 就被拦。本命令从 tasks.md（回退
      // plan.md）注册表生成逐 task <!--TODO--> 骨架；gate 拒绝未替换的占位（防骨架直接过门），
      // agent 只需逐行填结论。已存在不覆盖（幂等，agent 产出优先）。
      const siChangeIdx = args.indexOf('--change');
      const siChange = siChangeIdx >= 0 && args[siChangeIdx + 1] && !String(args[siChangeIdx + 1]).startsWith("--") ? args[siChangeIdx + 1] : null;
      if (!siChange) {
        console.error('用法: sillyspec symbol-impact --change <name> [--spec-dir <path>]\n  生成 symbol-impact.md 逐 task <!--TODO--> 骨架（已存在不覆盖）；gate 拒绝未替换的占位行');
        process.exit(2);
      }
      assertSafeChangeName(siChange, '--change 变更名');
      const siSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const siChangeDir = join(siSpecBase, 'changes', siChange);
      const siTasksPath = join(siChangeDir, 'tasks.md');
      const siPlanPath = join(siChangeDir, 'plan.md');
      const siRegistryPath = existsSync(siTasksPath) ? siTasksPath : (existsSync(siPlanPath) ? siPlanPath : null);
      if (!siRegistryPath) {
        console.error(`❌ 变更目录缺 tasks.md/plan.md: ${siChangeDir}`);
        process.exit(1);
      }
      const { generateSymbolImpactSkeleton } = await import('./run/gates.js');
      const siSkeleton = generateSymbolImpactSkeleton(readFileSync(siRegistryPath, 'utf8'));
      if (!siSkeleton) {
        console.error(`❌ 任务清单无 checkbox task 行: ${siRegistryPath}`);
        process.exit(1);
      }
      const siReportPath = join(siChangeDir, 'symbol-impact.md');
      if (existsSync(siReportPath)) {
        console.log(`ℹ️  symbol-impact.md 已存在，不覆盖: ${siReportPath}`);
        break;
      }
      writeFileSync(siReportPath, siSkeleton);
      console.log(`✅ 已生成逐 task 骨架: ${siReportPath}`);
      console.log('   逐行替换 <!--TODO--> 为结论（无签名级变更也显式写「无」）；gate 拒绝未替换的占位行。');
      break;
    }
    case 'fourpiece-init': {
      // 四件套骨架预生成（2026-09-09 ql-20260909-003，轮次经济学 §3.2）：brainstorm 期 agent
      // 手写 proposal/requirements/decisions 的 frontmatter/章节骨架是格式返工根源——本命令
      // 逐文件生成骨架（已存在不覆盖），agent 只填语义。与 design-init 同族（幂等）。
      const fpChangeIdx = args.indexOf('--change');
      const fpChange = fpChangeIdx >= 0 && args[fpChangeIdx + 1] && !String(args[fpChangeIdx + 1]).startsWith("--") ? args[fpChangeIdx + 1] : null;
      if (!fpChange) {
        console.error('用法: sillyspec fourpiece-init --change <name> [--json] [--spec-dir <path>]\n  生成 proposal.md/requirements.md/decisions.md 骨架（frontmatter+章节标题+模板占位；已存在不覆盖；design.md 归 design-init）');
        process.exit(2);
      }
      // 2026-11-30-index-arg-sanitize：--change 直入 join（changes/<name>/），穿越名可越权建目录写骨架
      assertSafeChangeName(fpChange, '--change 变更名');
      const fpSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const fpDir = join(fpSpecBase, 'changes', fpChange);
      mkdirSync(fpDir, { recursive: true });
      // 本地墙钟（datetime.js 坑 taskcard-created-at-utc 同族：frontmatter 人读时间禁
      // toISOString 写 UTC 裸形状——无时区标记被读取端按本地解析，2026-10-09 平台时间线 born 锚偏 8h 实证）
      const { nowWallClock } = await import('./datetime.js');
      const fpStamp = nowWallClock();
      const generated = [];
      const mk = (fname, body) => {
        const p = join(fpDir, fname);
        if (existsSync(p)) { console.log(`ℹ️  ${fname} 已存在，不覆盖`); return; }
        writeFileSync(p, body);
        generated.push(fname);
        console.log(`✅ 已生成 ${fname} 骨架: ${p}`);
      };
      const { fourpieceSkeletons } = await import('./change-scaffold.js');
      const fourSkeletons = fourpieceSkeletons({ change: fpChange, stamp: fpStamp });
      for (const [fname, body] of Object.entries(fourSkeletons)) mk(fname, body);
      if (json) {
        console.log(JSON.stringify({ command: 'fourpiece-init', change: fpChange, generated }, null, 2));
      } else if (generated.length > 0) {
        console.log(`
${generated.length} 个骨架已就绪——逐节把 <!--TODO--> 替换为语义内容（骨架勿手删章节）；design.md 用 sillyspec design-init。`);
      }
      break;
    }
    case 'design-init': {
      // design.md 十四章节骨架生成（change: 2026-09-07-ir-stage-p3c，task-02，FR-03）：agent 此前
      // 从零手写整份设计文档，章节漏项到 stage-contract/plan 门禁才暴露。本命令从 decisions.md
      // 当前版本 D 条目预填决策追踪表，章节标题逐字取自 brainstorm Step 6 模板（R-03，渲染本体在
      // design-facts.js generateDesignSkeleton——本 case 只负责读盘/幂等保护/落盘）。已存在不覆盖
      // （幂等，agent 产出优先），--force 覆盖重生成。task-02（2026-09-18-artifact-prefill）：追踪
      // 表行落盘前经 prefill.js prefillDecisionTable 替换为带来源注的预填行（见下方接线块）。
      const diChangeIdx = args.indexOf('--change');
      const diChange = diChangeIdx >= 0 && args[diChangeIdx + 1] && !String(args[diChangeIdx + 1]).startsWith("--") ? args[diChangeIdx + 1] : null;
      const diForce = args.includes('--force');
      if (!diChange) {
        console.error('用法: sillyspec design-init --change <name> [--force] [--json] [--spec-dir <path>]\n  从变更 decisions.md 生成 design.md 十四章节骨架（决策追踪表按 D 条目预填、行带来源注；已存在不覆盖，--force 覆盖）');
        process.exit(2);
      }
      assertSafeChangeName(diChange, '--change 变更名');
      const diSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const diChangeDir = join(diSpecBase, 'changes', diChange);
      const diDecisionsPath = join(diChangeDir, 'decisions.md');
      if (!existsSync(diDecisionsPath)) {
        console.error(`❌ decisions.md 不存在: ${diDecisionsPath}`);
        console.error('   先跑 sillyspec run brainstorm 推进决策环节（形成技术决策落盘 decisions.md），再生成 design 骨架。');
        if (json) console.log(JSON.stringify({ command: 'design-init', change: diChange, ok: false, error: `decisions.md 不存在: ${diDecisionsPath}` }, null, 2));
        process.exit(1);
      }
      const { generateDesignSkeleton } = await import('./design-facts.js');
      // author/created_at 与 taskcard/scan-postcheck 同口径：git user.name（回退 unknown）+ 本地墙钟
      let diAuthor = 'unknown';
      try { diAuthor = git(dir, ['config', 'user.name']) || 'unknown' } catch { /* git 不可用 → unknown */ }
      const { nowWallClock } = await import('./datetime.js');
      const diSkeletonBase = generateDesignSkeleton({
        changeName: diChange,
        decisionsText: readFileSync(diDecisionsPath, 'utf8'),
        author: diAuthor,
        now: nowWallClock(),
      });
      // task-02（2026-09-18-artifact-prefill）决策追踪表接线：design-facts 骨架行（无注）替换为
      // prefillDecisionTable 预填行（状态列带来源注——D-003 预填≠结论，agent 逐行核对后删注=确认）。
      // 推导单点在 prefill.js（与 prefill-refresh 重放同源，两处不各自重写防漂移）。decisions.md
      // 无 canonical「## D-xxx@vN」条目时返回 [] → 骨架原样落盘（design-facts 自带「未解析出条目」
      // 注释行，现状不变）。段定位对齐 prefill.js DECISION_SECTION_RE 同义词集；骨架十四章节形态
      // 固定（表头|分隔行|内容行），定位失败 fail-soft 回退原骨架——预填是 advisory 能力不阻断。
      const { prefillDecisionTable } = await import('./prefill.js');
      const diDecisionRows = prefillDecisionTable({ changeDir: diChangeDir });
      let diSkeleton = diSkeletonBase;
      if (diDecisionRows.length > 0) {
        const diLines = diSkeletonBase.split('\n');
        const diSecIdx = diLines.findIndex((l) => /^#{2,3}\s*(?:\d+[.)]\s*)?决策追踪/.test(l));
        if (diSecIdx !== -1) {
          let diSepIdx = diSecIdx + 1;
          while (diSepIdx < diLines.length && !(diLines[diSepIdx].startsWith('|') && /^\|[-:\s|]+\|$/.test(diLines[diSepIdx]))) diSepIdx++;
          if (diSepIdx < diLines.length) {
            let diRowEnd = diSepIdx + 1;
            while (diRowEnd < diLines.length && diLines[diRowEnd].startsWith('|') && !/^\|[-:\s|]+\|$/.test(diLines[diRowEnd])) diRowEnd++;
            diLines.splice(diSepIdx + 1, diRowEnd - diSepIdx - 1, ...diDecisionRows);
            diSkeleton = diLines.join('\n');
          }
        }
      }
      const diDesignPath = join(diChangeDir, 'design.md');
      const diExisted = existsSync(diDesignPath);
      if (diExisted && !diForce) {
        if (json) {
          console.log(JSON.stringify({ command: 'design-init', change: diChange, ok: true, path: diDesignPath, written: false, reason: 'exists' }, null, 2));
        } else {
          console.log(`ℹ️  design.md 已存在，不覆盖: ${diDesignPath}（确要重新生成骨架加 --force）`);
        }
        break;
      }
      writeFileSync(diDesignPath, diSkeleton);
      // 平台模式双写镜像（坑 platform-init-artifact-daemon-dir-only，2026-09-10 驾驭小结第三批②）：
      // agent 本地（pointer 态、非显式 --spec-dir）跑 design-init 时 design.md 同时镜像主仓
      // changeDir——不再单点依赖 spec-sync 回程（两次实锤产物落 daemon specs 同步目录）。
      try {
        const { mirrorPlatformArtifactToMainRepo } = await import('./run/shared.js');
        mirrorPlatformArtifactToMainRepo({
          cwd: dir, changeName: diChange, file: 'design.md', content: diSkeleton,
          platformBase: existsSync(join(dir, '.sillyspec-platform.json')) ? diSpecBase : null,
          specDirExplicit: Boolean(specDir),
        });
      } catch { /* 镜像失败不阻断主写入 */ }
      if (json) {
        console.log(JSON.stringify({ command: 'design-init', change: diChange, ok: true, path: diDesignPath, written: true, overwritten: diExisted }, null, 2));
        break;
      }
      console.log(`✅ 已生成 design.md 骨架: ${diDesignPath}${diExisted ? '（--force 覆盖既有文件）' : ''}`);
      console.log('   决策追踪表已按 decisions.md D 条目预填（状态列带「(预填：核对后删本注)」来源注——预填≠结论，逐行核对后删注确认）；回到 brainstorm Step 6（写设计文档并自审）逐节填散文，填毕删除生成注释。');
      break;
    }
    case 'prefill-refresh': {
      // Phase 3（2026-09-18-artifact-prefill task-02，D-005）：三槽预填重放——design.md 文件变更
      // 清单/决策追踪两表槽 + tasks/*.md 的 requirement_ids/decision_ids。仅白名单槽（D-001）；
      // 已确认槽（预填注已删/人工内容）跳过不覆盖；幂等可重跑。骨架生成时源未就绪（task 卡先于
      // requirements/decisions 落盘等）的槽由此命令补齐——plan 阶段后主通道。CLI 单一写入方
      // 不变（D-002）：本路由只透传 runPrefillRefresh 的结果与计数，不自建写盘逻辑。
      const prChangeIdx = args.indexOf('--change');
      const prChange = prChangeIdx >= 0 && args[prChangeIdx + 1] && !String(args[prChangeIdx + 1]).startsWith("--") ? args[prChangeIdx + 1] : null;
      if (!prChange) {
        console.error('用法: sillyspec prefill-refresh --change <name> [--spec-dir <path>] [--json]\n  重放三槽预填（design 文件变更清单/决策追踪表行 + task 卡 requirement_ids/decision_ids）；已确认槽（预填注已删）跳过不覆盖；幂等可重跑');
        process.exit(2);
      }
      assertSafeChangeName(prChange, '--change 变更名');
      const prSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      if (!existsSync(join(prSpecBase, 'changes', prChange))) {
        console.error(`❌ 变更目录不存在: ${join(prSpecBase, 'changes', prChange)}`);
        process.exit(1);
      }
      const { runPrefillRefresh } = await import('./prefill.js');
      const prResult = await runPrefillRefresh({ cwd: dir, specBase: prSpecBase, changeName: prChange });
      if (json) {
        console.log(JSON.stringify({ command: 'prefill-refresh', change: prChange, ok: true, ...prResult }, null, 2));
        break;
      }
      for (const l of prResult.lines) console.log(l);
      console.log(`📊 预填重放完成：filled ${prResult.filled} / skipped ${prResult.skipped} / confirmed ${prResult.confirmed}（已确认跳过）`);
      break;
    }
    case 'delta': {
      // delta.md 生成（change: 2026-09-07-ir-stage-p3d，task-02）：task-01 buildDeltaReport
      // 四源 fail-soft 聚合（reconcile/verify-facts/module-map/decisions）的 CLI 落盘入口——
      // 归档确认步（handleArchiveConfirmStep）自动生成失败时的手动补跑通道。幂等覆盖
      // （重跑即刷新）：与 design-init「agent 产出优先不覆盖」语义相反——delta 是源数据
      // （verify-runs/module-map）时点快照，旧报告天然过期，重新生成即对齐。
      const dlChangeIdx = args.indexOf('--change');
      const dlChange = dlChangeIdx >= 0 && args[dlChangeIdx + 1] && !String(args[dlChangeIdx + 1]).startsWith("--") ? args[dlChangeIdx + 1] : null;
      if (!dlChange) {
        console.error('用法: sillyspec delta --change <name> [--spec-dir <path>] [--json]\n  生成变更 delta.md（Before/Delta/After 三段式；四源 fail-soft，缺源逐段降级注记；幂等覆盖重跑即刷新）');
        process.exit(2);
      }
      assertSafeChangeName(dlChange, '--change 变更名');
      const dlSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const dlChangeDir = join(dlSpecBase, 'changes', dlChange);
      if (!existsSync(dlChangeDir)) {
        console.error(`❌ 变更目录不存在: ${dlChangeDir}`);
        if (json) console.log(JSON.stringify({ command: 'delta', change: dlChange, ok: false, error: `变更目录不存在: ${dlChangeDir}` }, null, 2));
        process.exit(1);
      }
      // runtimeRoot 解析同 register-stage-review 先例（resolvePlatformOpts > resolveRuntimeRoot）：
      // reconcile（verify-runs/<ts>/reconcile-result.json）与 apply-pathspec 兜底清单都在 runtime 下。
      const dlPlatformOpts = {};
      const dlResolved = resolvePlatformOpts(dir, specDir);
      if (dlResolved) {
        dlPlatformOpts.specRoot = dlResolved.specRoot;
        if (dlResolved.runtimeRoot) dlPlatformOpts.runtimeRoot = dlResolved.runtimeRoot;
      }
      const { resolveRuntimeRoot } = await import('./run/shared.js');
      const dlRuntimeRoot = resolveRuntimeRoot(dlPlatformOpts, dlSpecBase);
      const { buildDeltaReport } = await import('./archive-delta.js');
      // project 同口径修复（change: 2026-09-07-ir-hardening D-005@v1）：此前硬编码 null →
      // 手动补跑恒走 loadModuleMap 降级（报告恒「无 module-map」注记）。改从 progress.project
      // 取值（与归档确认步自动生成同源），null 兜底降级不变。
      let dlProject = null;
      try {
        const { ProgressManager } = await import('./progress.js');
        const dlPm = new ProgressManager({ specDir: dlSpecBase });
        // dir 而非 cwd（2026-11-30-failsoft-undef-fixes）：本分支作用域只有 dir（--dir 目标
        // 项目目录），未定义的 cwd 让 ReferenceError 恒进 catch → project 恒 null → 报告恒
        // 「无 module-map」降级（2026-09-07-ir-hardening D-005@v1 的修复意图从未生效）。
        const dlProgress = dlPm.read(dir, dlChange);
        dlProject = dlProgress?.project || null;
      } catch { /* 读 progress 失败 → null 兜底降级（fail-soft） */ }
      const dlResult = buildDeltaReport({
        changeDir: dlChangeDir,
        specRoot: dlSpecBase,
        project: dlProject,
        runtimeRoot: dlRuntimeRoot,
        withSummary: true,
      });
      const dlMarkdown = dlResult.markdown;
      const dlPath = join(dlChangeDir, 'delta.md');
      writeFileSync(dlPath, dlMarkdown);
      // 回灌 sidecar（2026-09-07-ir-hardening D-006）：fail-soft，写失败不阻断 delta 输出
      const { writeLastDeltaSidecar } = await import('./archive-delta.js');
      writeLastDeltaSidecar(dlRuntimeRoot, dlResult);
      if (json) {
        console.log(JSON.stringify({ command: 'delta', change: dlChange, ok: true, path: dlPath, written: true }, null, 2));
        break;
      }
      console.log(`✅ 已生成 delta.md: ${dlPath}（幂等覆盖，重跑即刷新）`);
      console.log('   Before/Delta/After 三段式快照；归档确认步自动生成失败时可用本命令手动补。');
      break;
    }
    case 'register-stage-review': {
      // 手动注册 stage 级 review（brainstorm/plan/execute-acceptance）的确定性 writer ——
      // 生成 run 目录 + review.json 骨架（cannot_verify，待独立审查子代理填 verdict）或 adopt
      // agent 草稿（--from，保留 verdict/checklist 重算 docHash）+ 写 marker。治 tier=independent 时
      // 调度者手动派独立子代理不写 marker 的死锁。docHash 由 CLI computeDocHash 算（部分实现 P6.1b defer）。
      // 纯新增，不改 gate 语义。与 task 级 backfill-reviews 对称（stage 级等价物）。
      const rsrChangeIdx = args.indexOf('--change');
      const rsrChange = rsrChangeIdx >= 0 && args[rsrChangeIdx + 1] && !String(args[rsrChangeIdx + 1]).startsWith("--") ? args[rsrChangeIdx + 1] : null;
      const rsrStageIdx = args.indexOf('--stage');
      const rsrStage = rsrStageIdx >= 0 && args[rsrStageIdx + 1] && !String(args[rsrStageIdx + 1]).startsWith("--") ? args[rsrStageIdx + 1] : null;
      const rsrFromIdx = args.indexOf('--from');
      const rsrFrom = rsrFromIdx >= 0 && args[rsrFromIdx + 1] && !String(args[rsrFromIdx + 1]).startsWith("--") ? args[rsrFromIdx + 1] : null;
      // docHash 联动（坑 stage-review-dochash-manual-resync，2026-08-21 实证）：改一版 design 要
      // 重算 2-3 个 stage review 的 docHash，手工易漏、gate 报错才补。--refresh-hash 就地刷新单个
      // 既有 review 的 hash（保留结论）；--all 一次处理三个 stage（有 review 刷 hash，无 review
      // 生成骨架——改版后一条命令完成全部联动）。
      const rsrRefreshHash = filteredArgs.includes('--refresh-hash');
      const rsrAll = filteredArgs.includes('--all');
      if (!rsrChange || (!rsrStage && !rsrAll) || (rsrAll && rsrStage)) {
        console.error('用法: sillyspec register-stage-review --change <名> (--stage <brainstorm|plan|execute> | --all) [--from <review.json>] [--refresh-hash] [--spec-dir <path>] [--json]\n  生成/adopt/刷新 stage 级 review.json（docHash 自动算 + 写 marker）；--all 一次处理三个 stage（有 review 刷新 hash、无 review 生成骨架）；--refresh-hash 就地刷新既有 review 的 docHash（保留 verdict 待确认续用）');
        process.exit(2);
      }
      // 与 run 入口同源消毒（防路径穿越；register 下游写 marker、拼 changes/review 路径）
      assertSafeChangeName(rsrChange, '--change 变更名');
      const { registerStageReview } = await import('./stage-review.js');
      // A4 同族修复（2026-08-26 实证）：此前只认显式 --spec-dir 拼 platformOpts，平台模式
      // （cwd/.sillyspec-platform.json 指针存在）下 specRoot 缺失 → registerStageReview 落
      // join(cwd,'.sillyspec')/changes/... 找主审查文档 → 「主审查文档不存在，无法算 docHash」
      // → 逼 agent 手算 sha256 兜底。改走 resolvePlatformOpts（--spec-dir > 指针 specRoot+
      // runtimeRoot > 纯本地 null），指针失效 fail-closed 由顶层 catch 优雅引导。
      const rsrPlatformOpts = {};
      const rsrResolved = resolvePlatformOpts(dir, specDir);
      if (rsrResolved) {
        rsrPlatformOpts.specRoot = rsrResolved.specRoot;
        if (rsrResolved.runtimeRoot) rsrPlatformOpts.runtimeRoot = rsrResolved.runtimeRoot;
      }
      const rsrStages = rsrAll ? ['brainstorm', 'plan', 'execute'] : [rsrStage];
      const rsrResults = [];
      let rsrFailed = 0;
      for (const st of rsrStages) {
        try {
          // --all 的单 stage 语义：有既有 review → refresh-hash；无 → 骨架。显式 --refresh-hash
          // 则强制 refresh（无既有 review 时报错，提示先生成骨架）
          const { getLatestStageReviewRunId, stageReviewMarkerPath } = await import('./stage-review.js');
          const { resolveRuntimeRoot } = await import('./run/shared.js');
          const rsrRuntimeRoot = resolveRuntimeRoot(rsrPlatformOpts, rsrPlatformOpts.specRoot || join(dir, '.sillyspec'));
          const hasExisting = !!getLatestStageReviewRunId(rsrRuntimeRoot, st, rsrChange);
          const wantRefresh = rsrRefreshHash || (rsrAll && hasExisting);
          const result = registerStageReview({ changeName: rsrChange, stage: st, fromFile: rsrFrom, cwd: dir, platformOpts: rsrPlatformOpts, refreshHash: wantRefresh });
          rsrResults.push({ stage: st, ...result });
          if (json) {
            process.stdout.write(JSON.stringify({ ok: true, command: 'register-stage-review', change: rsrChange, stage: st, ...result }) + '\n');
          } else {
            console.log(`✅ 已注册 ${st} stage review [${result.reviewRunId}] → ${result.reviewPath}（mode: ${result.mode}）`);
            console.log(`   marker → ${result.markerPath}`);
            if (result.mode === 'refreshed') {
              console.log(`   docHash 已按当前 ${result.mainDoc} 重算（verdict 结论是否仍适用需人工确认）`);
            } else if (result.mode === 'noop-unchanged') {
              console.log(`   docHash 已与当前 ${result.mainDoc} 一致，跳过重写（幂等 no-op，不动文件）`);
            } else {
              console.log(`   下一步：独立审查子代理对照 ${result.mainDoc} 填 verdict/checklist 后重跑 --done`);
              // 派发前任务书出口（2026-10-12-thick-taskbook-cli）：新生成骨架 = 待派发形态——打印
              // 可原样粘贴的完整评审任务书（检查单生产权在 CLI，治主代理手写 leading prompt）。
              // 条件性：--from adopt（评审已产）与 --refresh-hash（刷新既有）不打印；--json 面不混文案。
              if (!rsrFrom && !wantRefresh) {
                try {
                  const { renderStageReviewerTaskbook } = await import('./stage-review.js');
                  const { assembleProbeLinesForScope } = await import('./review-probes.js');
                  const rsrSpecBase = rsrPlatformOpts.specRoot || join(dir, '.sillyspec');
                  const _probeAsm = assembleProbeLinesForScope(rsrSpecBase, 'thick');
                  for (const _w of _probeAsm.warnings) console.warn(`⚠️ review_probes：${_w}`);
                  console.log(`\n📋 评审员任务书（原样复制给干净上下文子代理——检查单生产权在 CLI，勿手写改写）：`);
                  console.log(renderStageReviewerTaskbook({
                    stage: st,
                    changeDir: join(rsrSpecBase, 'changes', rsrChange),
                    changeName: rsrChange,
                    reviewRunId: result.reviewRunId,
                    reviewPath: result.reviewPath,
                    probeLines: _probeAsm.lines.length > 0 ? _probeAsm.lines : null,
                  }));
                } catch { /* 任务书打印 best-effort：失败不影响注册主流程 */ }
              }
            }
          }
        } catch (e) {
          rsrFailed++;
          if (json) process.stdout.write(JSON.stringify({ ok: false, command: 'register-stage-review', change: rsrChange, stage: st, error: e.message }) + '\n');
          else console.error(`❌ [${st}] ` + e.message);
        }
      }
      if (rsrFailed > 0) process.exitCode = 1;
      break;
    }
    case 'docs': {
      const docsSubCmd = filteredArgs[1];
      if (docsSubCmd === 'migrate') {
        // docs migrate 双形态（2026-09-08-docs-fix-capability / D-002+D-004）：
        //   有 --from/--to → 新语义（路径引用前缀迁移，薄模块 docs-migrate.js）
        //   无 flag → 旧语义（.sillyspec 结构一次性迁移 migrateDocs，兼容保留）
        const rawMigrateArgs = filteredArgs.slice(2);
        let mFrom = null, mTo = null, mApply = false;
        for (let i = 0; i < rawMigrateArgs.length; i++) {
          const a = rawMigrateArgs[i];
          if (a === '--from' && rawMigrateArgs[i + 1] !== undefined) { mFrom = rawMigrateArgs[i + 1]; i++; }
          else if (a === '--to' && rawMigrateArgs[i + 1] !== undefined) { mTo = rawMigrateArgs[i + 1]; i++; }
          else if (a === '--apply') { mApply = true; }
          else if (a === '--from' || a === '--to') {
            console.error(`❌ docs migrate: ${a} 缺值（如 --from "modules/" --to "backend/app/modules/"）`);
            process.exit(2);
          } else if (a.startsWith('--')) {
            console.error(`❌ docs migrate: 未知 flag「${a}」。已知 flag：--from --to --apply`);
            process.exit(2);
          }
        }
        if (mFrom !== null || mTo !== null) {
          if (mFrom === null || mTo === null) {
            console.error('❌ docs migrate: --from 与 --to 必须成对提供');
            process.exit(2);
          }
          const { runDocsMigrate } = await import('./docs-migrate.js');
          const result = runDocsMigrate({ projectRoot: dir, from: mFrom, to: mTo, apply: mApply });
          // exit code 契约：0=dry-run 零计划或 --apply 后 postCheck 全绿；1=--apply 后仍失效或
          // unverified>0；dry-run 有计划恒 0（预览不判成败）
          if (!mApply) { process.exit(0); }
          const fail = result.unverified > 0 || (result.postCheck && result.postCheck.invalid > 0);
          process.exit(fail ? 1 : 0);
        } else {
          const { migrateDocs } = await import('./migrate.js');
          migrateDocs(dir);
        }
      } else if (docsSubCmd === 'check') {
        // docs check（2026-08-15 docs-check-productize D-6）：文档 file:line 引用校验。
        // exit code 三档（D-003）：0 全绿 / 1 存在无效引用 / 2 配置/IO 错误（DocsCheckConfigError）。
        // ⚠ flag 解析（F-1 白名单化，docs-signals-o12 D-003 治模式）：--json 由全局解析器吞进
        // json 变量（filteredArgs 不含）；分支内 BARE_FLAGS（无值）置位剔除、PAIRED_FLAGS（带值）
        // 成对剔除；未知 --xxx 显式 exit 2——不再静默落入文档路径误报"不存在"
        // （历史两次踩坑：--json 恒失效、--suggest 被当文档路径）。
        // task-03（2026-08-18 platform-map-auto-anchors）：白名单加 --fix / --dry-run——
        // --fix 对 fixable 失效引用自动重锚（消费 task-01 的 inv.fix 分类 + task-02 的 applyFixes
        // 写回）；--dry-run 预览不写盘，单独传（无 --fix）也走预览路径——design §5.2 行为矩阵
        // --dry-run 列独立存在（「报告修复预览 + exit 1」），即 dryRun 置位 = fix 语义自动生效
        // 但零写盘（本口径记录于此，防歧义）。
        const BARE_FLAGS = ['--fix', '--dry-run', '--no-exempt'];
        const PAIRED_FLAGS = ['--paths', '--against'];
        const rawDocsArgs = filteredArgs.slice(2);
        const docsCheckFlags = [];
        let cliPaths = null;
        let fix = false;
        let dryRun = false;
        let noExempt = false;
        let againstRef = null;
        for (let i = 0; i < rawDocsArgs.length; i++) {
          const a = rawDocsArgs[i];
          if (a === '--paths' && rawDocsArgs[i + 1] !== undefined) {
            cliPaths = rawDocsArgs[i + 1].split(',').map(s => s.trim()).filter(Boolean);
            i++; // 跳过值
          } else if (a === '--paths') {
            console.error('❌ docs check: --paths 缺值（逗号分隔 glob，如 --paths "docs/**/*.md"）');
            process.exit(2);
          } else if (a === '--against' && rawDocsArgs[i + 1] !== undefined && !rawDocsArgs[i + 1].startsWith('--')) {
            // 坑 docs-gate-shared-worktree-parallel-block：按提交树校验，隔离并行在途编辑（移动靶）
            againstRef = rawDocsArgs[i + 1];
            i++;
          } else if (a === '--against') {
            console.error('❌ docs check: --against 缺值（如 --against HEAD）');
            process.exit(2);
          } else if (BARE_FLAGS.includes(a)) {
            if (a === '--fix') fix = true;
            else if (a === '--dry-run') dryRun = true;
            else if (a === '--no-exempt') noExempt = true;
          } else if (a.startsWith('--')) {
            console.error(`❌ docs check: 未知 flag「${a}」。已知 flag：${[...BARE_FLAGS, ...PAIRED_FLAGS].join(' ')}（--json 为全局 flag）`);
            process.exit(2);
          } else {
            docsCheckFlags.push(a);
          }
        }
        if ((fix || dryRun) && againstRef) {
          // --fix 操作工作区磁盘内容，against 语义与其矛盾（修的是未提交文本、校验的是提交树）
          console.error('❌ docs check: --fix/--dry-run 与 --against 互斥（fix 恒操作工作区，against 恒校验提交树）');
          process.exit(2);
        }
        const { runDocsCheck, readDocsCheckConfig, DocsCheckConfigError, applyFixes, runChangeNameAdvisory } = await import('./docs-check.js');
        try {
          // 配置优先级：--paths > local.yaml docs-check.paths > 缺省 docs/**/*.md
          const cfg = readDocsCheckConfig(dir);
          const result = runDocsCheck({
            projectRoot: dir,
            docs: docsCheckFlags.length > 0 ? docsCheckFlags : null,
            paths: cliPaths || cfg.paths,
            skip: cfg.skip,
            keywordAssert: cfg.keywordAssert,
            crossRepoRoots: cfg.crossRepoRoots,
            exempt: !noExempt,
            against: againstRef,
          });
          // task-03 修复链路（FR-04，platform-map-auto-anchors）：fixActive 才构造 fixes——
          // 仅 fix.fixable===true 且 newLine 为整数的条目可重锚；newRef = ref 的行号部分替换为
          // newLine（文件名原样保留；范围引用 src/a.js:3-8 重锚后收窄为单行语义，design §5.1
          // 「自动改写为该行号」）。多命中/零命中（needs-manual）只报告不修（D-006），无 --force 逃生口。
          // applyFixes 空列表零 IO 直返 {0,[]}，全绿时调用无副作用；fixes 与 invalid 条目一一对应，
          // needs-manual 数 = invalid.length - fixes.length。
          const fixActive = fix || dryRun;
          const fixes = [];
          const newRefByInv = new Map();
          if (fixActive && !result.ok) {
            for (const inv of result.invalid) {
              if (inv.fix && inv.fix.fixable === true && Number.isInteger(inv.fix.newLine)) {
                const newRef = inv.ref.replace(/(\d+)(?:-\d+)?$/, String(inv.fix.newLine));
                fixes.push({ doc: inv.doc, docLine: inv.docLine, ref: inv.ref, newRef });
                newRefByInv.set(inv, newRef);
              }
            }
          }
          const fixResult = fixActive ? applyFixes(dir, fixes, dryRun ? { dryRun: true } : {}) : null;
          // 修复回执（change: 2026-09-07-ir-hardening D-007@v1，FR-04）：--fix 落盘后用与首查
          // 完全相同的口径重跑一次失效收集，得 after 计数——「前 N → 重锚 M → 后 K（消除 N-K）」
          // 即修复建议被机器证明消除了多少诊断（acceptsFix 最小件）。仅 --fix（写盘）路径；
          // --dry-run 不写盘重跑无意义，receipt 为 null；非 fix 路径零变化。
          let fixReceipt = null;
          if (fix && !dryRun && fixResult && fixResult.applied > 0) {
            try {
              const after = runDocsCheck({
                projectRoot: dir,
                docs: docsCheckFlags.length > 0 ? docsCheckFlags : null,
                paths: cliPaths || cfg.paths,
                skip: cfg.skip,
                keywordAssert: cfg.keywordAssert,
                crossRepoRoots: cfg.crossRepoRoots,
              });
              fixReceipt = {
                invalidBefore: result.invalid.length,
                reAnchored: fixResult.applied,
                invalidAfter: after.invalid.length,
                eliminated: result.invalid.length - after.invalid.length,
              };
            } catch (e) {
              console.warn(`⚠️ 修复回执重算失败（不影响修复本身）：${e && e.message ? e.message : e}`);
            }
          }
          // 变更名提名 advisory（2026-08-31 变更关联审计 P2）：铁律同决策规则族——只 warn，
          // 不进 invalid、不影响下方 exit code 与 docs gate。降级容错：advisory 自身异常
          // 不拖垮主检查（try-catch 吞并提示）。
          let changeNameReport = null;
          try {
            changeNameReport = runChangeNameAdvisory({ projectRoot: dir });
          } catch (e) {
            console.warn(`⚠️ 变更名提名检查执行失败（advisory 降级跳过）：${e.message}`);
          }
          if (json) {
            // --fix 与 --json 组合保持 stdout 纯 JSON 可解析（constraints）：修复统计作 result.fixReport
            // 附加后整体 stringify，主体仍是 runDocsCheck 返回（invalid[].fix 是 task-01 设计内增量）
            if (fixResult) result.fixReport = { applied: fixResult.applied, skipped: fixResult.skipped.length, dryRun, ...(fixReceipt ? { receipt: fixReceipt } : {}) };
            if (changeNameReport) result.changeNameReport = changeNameReport;
            console.log(JSON.stringify(result, null, 2));
          } else {
            for (const w of result.warnings) console.warn(`⚠️  ${w}`);
            if (result.crossRepoSkipped > 0) {
              console.log(`ℹ️ 跨仓 repo:// 引用跳过 ${result.crossRepoSkipped} 处（未配 docs-check.cross_repo_roots 映射；配置后走同款行号+关键词校验）`);
            }
            if (result.ok) {
              console.log(`✅ docs check: ${result.total} 处引用全通过（其中 ${result.kwChecked} 处带关键词断言）`);
            } else {
              // FR-5（D-005，2026-09-08-docs-fix-capability）：报告内容统一 stdout（脚本 capture_output
              // 只读 stdout 可捕获）；stderr 仅留 ⚠️ 诊断（console.warn）与配置错误（exit 2 路径）。
              // 文本逐字不变，只改通道。
              console.log(`\n❌ docs check: ${result.invalid.length}/${result.total} 处引用失效：`);
              // 显示去重（2026-09-10 驾驭小结第二批③）：同 doc+docLine+ref 的重复 invalid（同一
              // 引用在行内多次出现时逐条收集）只显示一次、带 ×N 次数——invalid 集与 exit code
              // 不动，纯渲染降噪。
              const shownInvalid = [];
              const dupCountByIdentity = new Map();
              for (const inv of result.invalid) {
                const key = `${inv.doc}#${inv.docLine}#${inv.ref}`;
                dupCountByIdentity.set(key, (dupCountByIdentity.get(key) || 0) + 1);
                if (dupCountByIdentity.get(key) === 1) shownInvalid.push(inv);
              }
              const dupTotal = result.invalid.length - shownInvalid.length;
              let appliedLeft = fixResult ? fixResult.applied : 0;
              const skippedQueue = fixResult ? [...fixResult.skipped] : [];
              for (const inv of shownInvalid) {
                const dupN = dupCountByIdentity.get(`${inv.doc}#${inv.docLine}#${inv.ref}`);
                const dupTag = dupN > 1 ? `（同引用重复 ×${dupN}）` : '';
                const newRef = newRefByInv.get(inv);
                if (newRef !== undefined && appliedLeft > 0) {
                  // 已应用（dry-run 为将应用）：归因按构造顺序消耗 applied 计数——写回 skipped 仅
                  // 防御路径（文档消失/行内失配）触发，CLI 正常流 fixable 必然落位
                  console.log(`  ✅ [${inv.doc}:L${inv.docLine}] ${inv.ref} → ${newRef}${dryRun ? '（dry-run 未写盘）' : ''}${dupTag}`);
                  appliedLeft--;
                } else if (newRef !== undefined) {
                  const s = skippedQueue.shift();
                  console.log(`  ⚠️ [${inv.doc}:L${inv.docLine}] ${inv.ref} → 写回跳过：${s ? s.reason : '未知原因'}${dupTag}`);
                } else if (fixResult) {
                  // needs-manual：多命中歧义/零命中/无 token——fix.reason 含候选行号，交人工
                  console.log(`  ❌ [${inv.doc}:L${inv.docLine}] ${inv.ref} → ${(inv.fix && inv.fix.reason) || inv.reason}（待人工）${dupTag}`);
                } else {
                  console.log(`  ❌ [${inv.doc}:L${inv.docLine}] ${inv.ref} → ${inv.reason}${dupTag}`);
                }
                if (inv.suggest && inv.suggest.length > 0) {
                  // 2026-09-07-ir-hardening task-08：原 --suggest 旗标删除（no-op 首选路径退役），
                  // 候选行号提示改为 needs-manual 默认输出——旗标唯一用途，默认开更有信息量
                  console.log(`     💡 候选行号: ${inv.suggest.join(', ')}（token 命中行，人工确认后更新文档锚）`);
                }
              }
              if (dupTotal > 0) {
                console.log(`  ℹ️ 已折叠 ${dupTotal} 条同文档行同引用的重复条目（计数 ×N 已并入上文）。`);
              }
              if (fixResult) {
                console.log(`\n🔧 重锚报告：${fixResult.applied} 处已${dryRun ? '预览' : '改写'}${dryRun ? '（dry-run 未写盘）' : ''}、${result.invalid.length - fixes.length} 处待人工${fixResult.skipped.length > 0 ? `、${fixResult.skipped.length} 处写回跳过` : ''}。`);
              if (fixReceipt) {
                console.log(`🔁 修复回执（机器复跑证明）：修复前 ${fixReceipt.invalidBefore} 处失效 → 重锚 ${fixReceipt.reAnchored} 处 → 修复后 ${fixReceipt.invalidAfter} 处（消除 ${fixReceipt.eliminated} 处）。`);
              }
              }
              console.log(`\n修复指引：行号漂移 → 更新文档行号到当前源码；文件删改名 → 更新引用路径；`);
              console.log(`关键词缺失但行号正确 → 确认符号是否改名，改文档 token 或行号。`);
              console.log(`裸文件名引用（foo.js:<行号> 形态）→ 改写为仓根相对全路径（src/foo.js:<行号>）——裸名靠 basename 全仓扫描找候选，找不到候选或关键词窗口不匹配即失效；变更文档写作期就写全路径可免此返工。`);
            }
            // 变更名提名 advisory 段（主结果之后、exit 之前；不参与 ok/invalid 与 exit code）。
            // 零输出原则（docs-check-fix 契约：无新 flag 时 stdout 逐字节一致；决策规则族同款
            // 「无信号零输出」）：仅 findings 非空才输出——悬空即信号，无悬空不打扰。
            // 输出降噪（2026-09-10 驾驭小结第二批③）：①advisory 固定尾部分区（硬失效区块与
            // 修复指引之后），标题明示「不阻断、不进 exit code」，与硬失效 ❌ 视觉分离；②同一
            // 悬空名多处提名按名聚合一行（名 + 提及处数 + 首处定位），不再逐处刷屏。
            if (changeNameReport && changeNameReport.findings.length > 0) {
              console.log(`\n⚠️ ── 变更名提名悬空（advisory：不阻断、不进 exit code / docs gate）──`);
              const byName = new Map(); // name -> { count, first }
              for (const f of changeNameReport.findings) {
                const e = byName.get(f.name) || { count: 0, first: f };
                e.count++;
                byName.set(f.name, e);
              }
              for (const [name, e] of byName) {
                console.log(`   - 「${name}」${e.count} 处提及悬空（活跃∪归档变更名单中不存在；首处 ${e.first.doc}:L${e.first.docLine}）——拼错 / 改名未同步 / 他仓变更？修正后复跑，或 local.yaml known_failures 加 "change-name.${name}" 豁免`);
              }
              console.log(`   （共 ${changeNameReport.findings.length} 处 / ${changeNameReport.uniqueNames} 个名字，全文提及 ${changeNameReport.mentions} 处）`);
              if (changeNameReport.exempted.length > 0) {
                console.log(`ℹ️ 另有 ${changeNameReport.exempted.length} 处经 known_failures change-name.* 键豁免`);
              }
            }
          }
          // exit code（design §5.2 行为矩阵逐字对齐）：全绿 → 0（--fix 无操作）；--fix 后全部
          // fixable 修复完且无 needs-manual 残留 → 0；仍有 needs-manual 或写回 skipped → 1；
          // 配置错误 → 2（上方 catch DocsCheckConfigError 维持现状）。判定不重跑 runDocsCheck：
          // fixable 条目数 === applied 且 needs-manual 数为 0 即全修（定点替换确定性成功，复查无
          // 增量信息）。无 --fix/--dry-run 时维持 result.ok ? 0 : 1 现状（D-004 逐字节一致）。
          if (result.ok) {
            process.exit(0);
          } else if (fixActive) {
            const allFixed = fixResult.applied === fixes.length &&
              fixResult.skipped.length === 0 &&
              result.invalid.length - fixes.length === 0;
            process.exit(allFixed ? 0 : 1);
          } else {
            process.exit(1);
          }
        } catch (e) {
          if (e instanceof DocsCheckConfigError) {
            console.error(`❌ docs check 配置错误：${e.message}`);
            process.exit(2);
          }
          throw e;
        }
      } else if (docsSubCmd === 'gate') {
        // docs gate ratchet（docs-signals-o12 cff7479 产品化，pre-push 第三道关）：docs check
        // 失效数 ≤ 基线放行，超基线拦。基线 .sillyspec/docs-check-baseline 首次须显式
        // --init-baseline 立线（fail-closed，不悄悄合法化存量）。
        // ⚠ 2026-08-16 补接线：cff7479 落地时漏了本 CLI 分支，.husky/pre-push 一直在跑
        // usage 输出且 exit 0——gate 形同虚设（docs-signals 范围内文件+hook 已就位，仅此分支缺）。
        // B9（2026-08-16）：flag 白名单化（对齐 docs check 分支）——未知 --xxx 显式 exit 2
        // （interface-contract §1.3b 宣称），并接线 --paths 透传 runDocsGate.checkOpts（原被忽略）。
        // 坑 docs-gate-stale-baseline（ql-20260915-004）：超基线分支实测 origin/main 兜底——
        // 未劣于远端放行 + 提示重锚；--json 输出含 originCount 字段（null=未实测/快路径）。
        const GATE_BARE_FLAGS = ['--init-baseline'];
        const GATE_PAIRED_FLAGS = ['--paths', '--against'];
        const rawGateArgs = filteredArgs.slice(2);
        let initBaseline = false;
        let cliGatePaths = null;
        let gateAgainst = null;
        for (let i = 0; i < rawGateArgs.length; i++) {
          const a = rawGateArgs[i];
          if (a === '--paths' && rawGateArgs[i + 1] !== undefined) {
            cliGatePaths = rawGateArgs[i + 1].split(',').map(s => s.trim()).filter(Boolean);
            i++;
          } else if (a === '--paths') {
            console.error('❌ docs gate: --paths 缺值（逗号分隔 glob，如 --paths "docs/**/*.md"）');
            process.exit(2);
          } else if (a === '--against' && rawGateArgs[i + 1] !== undefined && !rawGateArgs[i + 1].startsWith('--')) {
            // 坑 docs-gate-shared-worktree-parallel-block：按提交树校验（pre-push 语义——推的
            // 是提交不是工作区），隔离并行会话在途编辑造成的锚点瞬时漂移（移动靶）
            gateAgainst = rawGateArgs[i + 1];
            i++;
          } else if (a === '--against') {
            console.error('❌ docs gate: --against 缺值（如 --against HEAD）');
            process.exit(2);
          } else if (GATE_BARE_FLAGS.includes(a)) {
            if (a === '--init-baseline') initBaseline = true;
          } else if (a.startsWith('--')) {
            console.error(`❌ docs gate: 未知 flag「${a}」。已知 flag：${[...GATE_BARE_FLAGS, ...GATE_PAIRED_FLAGS].join(' ')}（--json 为全局 flag）`);
            process.exit(2);
          } else {
            console.error(`❌ docs gate: 多余位置参数「${a}」。用法：sillyspec docs gate [--init-baseline] [--paths <glob,...>] [--against HEAD] [--json]`);
            process.exit(2);
          }
        }
        const { runDocsGate } = await import('./docs-gate.js');
        // specBase：平台指针 / 显式 --spec-dir / 本地 fallback 三合一（A4 同族）——基线文件锚定
        // 进度库根（与 .runtime 同级），跨命令稳定。
        const gateSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
        const g = await runDocsGate(
          { projectRoot: dir, specBase: gateSpecBase, initBaseline },
          { ...(cliGatePaths ? { paths: cliGatePaths } : {}), ...(gateAgainst ? { against: gateAgainst } : {}) }
        );
        if (json) {
          console.log(JSON.stringify(g, null, 2));
        } else {
          console.log(g.message);
        }
        process.exit(g.exitCode);
      } else {
        console.log('用法: sillyspec docs migrate [--from <旧前缀> --to <新前缀> [--apply]] | sillyspec docs check [--paths <glob,...>] [--json] [--fix] [--dry-run] [--no-exempt] | sillyspec docs gate [--init-baseline] [--json]');
        console.log('  docs migrate：--from/--to 路径前缀迁移（默认 dry-run，--apply 写盘+自动复核）；无 flag = 旧 .sillyspec 结构迁移');
        console.log('  docs check --no-exempt：archive/finished 与 doc_type: snapshot 文档照常校验（缺省豁免）');
        process.exit(2);
      }
      break;
    }
    case 'run': {
      // doctor --json 等价 doctor 顶层 --json（结构化诊断），与 case 'doctor' 行为一致——
      // 否则 sillyspec doctor --json 走 runDoctorDiagnostics，sillyspec run doctor --json 走 runCommand
      // prompt 自检，两者输出不等价（违反"顶层别名 == run <stage>"契约）。
      if (filteredArgs[1] === 'doctor' && json) {
        const doctorEffectiveDir = specDir ? dir : resolveEffectiveDir(dir)
        const { runDoctorDiagnostics, formatDoctorJson, writeDoctorDiagnosis } = await import('./doctor-diagnostics.js')
        const result = await runDoctorDiagnostics({ cwd: doctorEffectiveDir })
        const output = formatDoctorJson(result, { source_root: dir })
        const written = writeDoctorDiagnosis(output, result.authoritySpecDir)
        if (written) console.error(`📁 诊断结果已写入: ${written}`)
        console.log(JSON.stringify(output, null, 2))
        process.exitCode = output.overall_status === 'pass' ? 0 : 1
        break
      }
      const { runCommand } = await import('./run.js')
      // quick 通道退役预门（2026-09-25-quick-channel-retire）：`run quick` 新会话形态在进
      // runCommand（及其前置副作用：sid 生成/owner.json/已建立公告）之前拒绝
      if (filteredArgs[1] === 'quick') refuseRetiredQuickFreshStart(filteredArgs.slice(1))
      // 平台模式（--spec-dir 已指定）时，--dir 是明确的 source_root，不应被 resolveEffectiveDir 纠正
      const effectiveDir = specDir ? dir : resolveEffectiveDir(dir)
      // 下行 pull：对齐顶层 stage 别名块（task-10 / D-009 / FR-04）。修复前 case 'run' 漏接，
      // sillyspec run <stage>（含 --done）从不 pull，与别名路径行为分裂（ql-20260818-008）。
      // 未连接平台静默跳过；本地脏时 pull 内部 skipIfLocalDirty 保守跳过，不覆盖本地进度。
      const { triggerPullActiveChange } = await import('./run/shared.js')
      await triggerPullActiveChange(effectiveDir)
      await runCommand(filteredArgs.slice(1), effectiveDir, specDir, { json })
      break
    }
    // 顶层命令别名：转发 runCommand，与 case 'run': 路径行为一致。
    // printUsage 宣称所有 stage 都可直接使用，这里补齐全部路由避免落 default 分支。
    // 注意：filteredArgs[0] === command，直接透传 filteredArgs 即可让 runCommand
    // 从 args[0] 取到 stage 名。与 case 'run': 的 filteredArgs.slice(1) 区别只在于
    // slice(1) 去掉的是 'run' 字面量，这里 command 本身就是 stage 名不能丢。
    case 'doctor': {
      const doctorEffectiveDir = specDir ? dir : resolveEffectiveDir(dir);
      // 执行流：--cleanup-remnant / --cleanup-ghosts / --gc-unstamped-runs / --dump-db（结构化诊断之外的修复/取证动作）
      const cleanupRemnant = filteredArgs.includes('--cleanup-remnant');
      const cleanupGhosts = filteredArgs.includes('--cleanup-ghosts');
      const pruneCrossWts = filteredArgs.includes('--prune-cross-worktrees');
      const gcUnstampedRuns = filteredArgs.includes('--gc-unstamped-runs');
      const dumpDbFlag = filteredArgs.includes('--dump-db');
      const doctorConfirm = filteredArgs.includes('--confirm');
      const pathIdx = filteredArgs.indexOf('--path');
      const dbPath = pathIdx >= 0 && filteredArgs[pathIdx + 1] && !String(filteredArgs[pathIdx + 1]).startsWith("--") ? filteredArgs[pathIdx + 1] : null;

      // --align-execute-progress：基于 plan.md 声明对齐 execute 派生戳（仿 --cleanup-remnant 范式）
      // 默认 dry-run（只报告将补哪些 step），加 --confirm 才写。命中即 break，绝不 fall-through。
      // --legacy-complete-verify（2026-11-26-verify-stage-retire task-09 / D-004）：verify 阶段
      // 已从阶段机注销，存量在途变更（stages.verify 未 completed）按新四阶段流转无法继续。
      // 默认 dry-run 只报状态，--confirm 走 ProgressManager.legacyCompleteRetiredStage 一次写两态
      // （verify completed + current_stage→archive，绕 VALID_STAGES 拦截，不加 TRANSITION 幽灵边）。
      if (filteredArgs.includes('--legacy-complete-verify')) {
        const chIdx = filteredArgs.indexOf('--change');
        let legacyChange = chIdx >= 0 && filteredArgs[chIdx + 1] && !String(filteredArgs[chIdx + 1]).startsWith('--') ? filteredArgs[chIdx + 1] : null;
        const legacySpecBase = resolvePlatformSpecDir(doctorEffectiveDir, specDir) || join(doctorEffectiveDir, '.sillyspec');
        if (!legacyChange) {
          const changesDir = join(legacySpecBase, 'changes');
          if (existsSync(changesDir)) {
            const active = readdirSync(changesDir, { withFileTypes: true })
              .filter(e => e.isDirectory() && e.name !== 'archive').map(e => e.name);
            if (active.length === 1) legacyChange = active[0];
          }
        }
        if (!legacyChange) {
          console.error('❌ 无法确定变更名：请用 --change <name>，或确保仅有一个活跃变更');
          process.exitCode = 2;
          break;
        }
        const legacyPm = new ProgressManager({ specDir: resolvePlatformSpecDir(doctorEffectiveDir, specDir) });
        if (!doctorConfirm) {
          let prog = null;
          try { prog = legacyPm.read(doctorEffectiveDir, legacyChange); } catch { /* 读失败按未知 */ }
          const vStage = prog && prog.stages ? prog.stages.verify : null;
          if (!vStage) {
            console.log(`ℹ️  ${legacyChange} 无 verify 阶段行——无需 legacy 盖戳（新变更按四阶段流转）`);
            process.exitCode = 0;
            break;
          }
          if (vStage.status === 'completed') {
            console.log(`ℹ️  ${legacyChange} 的 verify 阶段已 completed——无需重复盖戳`);
            process.exitCode = 0;
            break;
          }
          console.log(`🔎 ${legacyChange}：verify 阶段 status=${vStage.status}（${(vStage.steps || []).length} 步）——dry-run，未写盘。`);
          console.log(`   加 --confirm 执行 legacy 盖戳（verify completed + current_stage → archive），随后 run archive。`);
          process.exitCode = 0;
          break;
        }
        let r;
        try {
          r = legacyPm.legacyCompleteRetiredStage(doctorEffectiveDir, legacyChange);
        } catch (e) {
          console.error(`❌ legacy 盖戳失败：${e.message}`);
          process.exitCode = 1;
          break;
        }
        if (json) console.log(JSON.stringify(r, null, 2));
        else if (!r.applied) console.error(`❌ 未盖戳：${r.reason}`);
        process.exitCode = r.applied ? 0 : 1;
        break;
      }

      const alignFlag = filteredArgs.includes('--align-execute-progress');
      if (alignFlag) {
        // --change 解析：显式优先，缺省用单活跃变更自动兜底（与 run.js resolveChangeNameAuto 同逻辑）
        const alignChangeIdx = filteredArgs.indexOf('--change');
        let alignChange = alignChangeIdx >= 0 && filteredArgs[alignChangeIdx + 1] && !String(filteredArgs[alignChangeIdx + 1]).startsWith("--") ? filteredArgs[alignChangeIdx + 1] : null;
        if (!alignChange) {
          const changesDir = join(resolvePlatformSpecDir(doctorEffectiveDir, specDir) || join(doctorEffectiveDir, '.sillyspec'), 'changes');
          if (existsSync(changesDir)) {
            const activeChanges = readdirSync(changesDir, { withFileTypes: true })
              .filter(e => e.isDirectory() && e.name !== 'archive')
              .map(e => e.name);
            if (activeChanges.length === 1) alignChange = activeChanges[0];
          }
        }
        if (!alignChange) {
          console.error('❌ 无法确定变更名：请用 --change <name>，或确保仅有一个活跃变更');
          process.exitCode = 2;
          break;
        }

        // 复用顶层静态 import（line 12），不动态 await import
        const pm = new ProgressManager({ specDir: resolvePlatformSpecDir(doctorEffectiveDir, specDir) });
        const specBase = resolvePlatformSpecDir(doctorEffectiveDir, specDir) || join(doctorEffectiveDir, '.sillyspec');
        // 坑 doctor-align-bypass-review-gate（2026-08-20 实证）：align 直写 completed 绕过
        // completeStep，此前 execute 的 Stage/Task Review Gate 被整体跳过——worktree 清理后的
        // 恢复场景恰是最需要审计的时刻。confirm 落盘前跑同源只读校验（dry-run 不拦，保持只读语义）。
        if (doctorConfirm) {
          const { enforceAlignExecuteReviewGate } = await import('./run/gates.js');
          const gateBlocked = await enforceAlignExecuteReviewGate({
            cwd: doctorEffectiveDir, changeName: alignChange, specBase,
          });
          if (gateBlocked) {
            console.error('   对齐未执行（review 校验未过）。补齐 review 后重跑本命令。');
            process.exitCode = 1;
            break;
          }
        }
        let r;
        try {
          r = pm.alignExecuteToPlan(doctorEffectiveDir, alignChange, specBase, { confirm: doctorConfirm });
        } catch (e) {
          console.error(`❌ 对齐失败：${e.message}`);
          process.exitCode = 1;
          break;
        }

        if (json) {
          console.log(JSON.stringify(r, null, 2));
        } else if (r.ok === false) {
          console.error(`❌ ${r.reason || '对齐未执行'}`);
        } else {
          console.log(`✅ 已基于 plan.md 声明对齐 ${r.aligned} 个 step（plan: ${r.planChecked}/${r.planTotal}）。`);
          if (!doctorConfirm) {
            console.log(`   （dry-run：未写盘。加 --confirm 实际落盘，并置 execute 阶段 status=completed。）`);
          } else {
            console.log(`   已落盘，execute 阶段 status=completed。请确认 verify 通过。`);
          }
        }
        // ok=false 或 reason 非空 → 1；否则 0（与 --cleanup-remnant 的 r.errors 逻辑同构）
        process.exitCode = (r.ok === false || r.reason) ? 1 : 0;
        break;
      }

      if (cleanupRemnant) {
        const { cleanupRemnantDbs } = await import('./doctor-diagnostics.js');
        const r = await cleanupRemnantDbs({ cwd: doctorEffectiveDir, confirm: doctorConfirm });
        if (json) {
          console.log(JSON.stringify(r, null, 2));
        } else {
          const list = doctorConfirm ? r.deleted : r.would_delete.map((x) => x.path);
          console.log(`🗑️  空占位 db ${doctorConfirm ? '已删除' : '待清理（dry-run）'}：${r.count} 个`);
          for (const p of list) console.log(`   ${doctorConfirm ? '✅' : '-'} ${p}`);
          for (const e of r.errors) console.log(`   ❌ ${e.path}: ${e.error}`);
          if (!doctorConfirm && r.count > 0) console.log(`\n加 --confirm 执行删除（仅删 0 字节占位，不动有内容的 db）。`);
        }
        process.exitCode = r.errors.length > 0 ? 1 : 0;
        break;
      }
      if (cleanupGhosts) {
        // SS-2（2026-08-20）：归档幽灵行（db active 无目录）。默认 dry-run，--confirm 才写。
        // SS-2b：扩空壳目录（active + 目录 0 文件 + last_active 超 7 天），归档行并移除空目录。
        const { cleanupGhostChanges } = await import('./doctor-diagnostics.js');
        const r = await cleanupGhostChanges({ cwd: doctorEffectiveDir, specDir, confirm: doctorConfirm });
        if (json) {
          console.log(JSON.stringify(r, null, 2));
        } else {
          console.log(`👻 幽灵 active 记录（db active 无目录 / 空壳目录超 7 天）${doctorConfirm ? '已归档' : '待清理（dry-run）'}：${r.count} 个  [db: ${r.db_path || '(未找到)'}]`);
          for (const n of r.ghosts) console.log(`   ${doctorConfirm ? '✅' : '-'} ${n}`);
          for (const n of (r.empty_shells || [])) console.log(`   ${doctorConfirm ? '✅' : '🫙'} ${n}（空壳目录${doctorConfirm ? '，空目录已移除' : ''}）`);
          for (const n of (r.skipped_nonempty || [])) console.log(`   ⏭️  ${n}（复查时目录已非空，已放过——可能是活跃变更）`);
          for (const e of r.errors) console.log(`   ❌ ${e.name || ''}: ${e.error}`);
          if (!doctorConfirm && r.count > 0) console.log(`
加 --confirm 执行归档（仅改 status=archived，可逆；空壳同时移除 0 文件空目录，不删任何有内容的目录）。`);
          if (r.reason) console.log(`ℹ️ ${r.reason}`);
        }
        process.exitCode = r.errors.length > 0 ? 1 : 0;
        break;
      }
      if (pruneCrossWts) {
        // 坑 cross-wt-ghost-metadata 缺口③（fire-equipment 2026-10-10 实证）：跨仓仓 .git/worktrees/
        // 幽灵注册（目录已删、注册残留占分支）对 cleanup/归档链隐身（meta.json 随目录同亡）——
        // 本动作从注册面反扫清理。默认 dry-run，--confirm 才 prune；locked 条目只提示 unlock
        // 不自动解除（用户显式保护意图）。
        const { pruneCrossWorktreeGhosts } = await import('./worktree-cross.js');
        const r = pruneCrossWorktreeGhosts({ cwd: doctorEffectiveDir, confirm: doctorConfirm });
        if (json) {
          console.log(JSON.stringify(r, null, 2));
        } else {
          console.log(
            doctorConfirm
              ? `👻 跨仓幽灵 worktree 注册清理（repos: ${r.repos_scanned ?? '—'}）：${(r.pruned || []).length} 已 prune / ${(r.skipped_locked || []).length} locked 跳过 / ${(r.remaining || []).length} 残留`
              : `👻 跨仓幽灵 worktree 注册扫描（repos: ${r.repos_scanned ?? '—'}）：待清理 ${r.count} 个（dry-run）`,
          );
          for (const g of (doctorConfirm ? r.pruned : r.ghosts) || []) console.log(`   ${doctorConfirm ? '✅' : '-'} ${g.repoKey}: ${g.worktreePath}`);
          for (const g of (r.skipped_locked || [])) console.log(`   🔒 ${g.repoKey}: ${g.worktreePath}（locked——先 git -C ${g.repoRoot} worktree unlock ${g.worktreePath} 后重跑）`);
          const lockedPaths = new Set((r.skipped_locked || []).map((s) => s.worktreePath));
          for (const g of (r.remaining || []).filter((x) => !lockedPaths.has(x.worktreePath))) console.log(`   ⚠️  ${g.repoKey}: ${g.worktreePath}（prune 后复扫仍在）`);
          for (const e of (r.errors || [])) console.log(`   ❌ ${e.repoKey || ''}${e.repoRoot ? `（${e.repoRoot}）` : ''}: ${e.error}`);
          if (!doctorConfirm && r.count > 0) console.log(`\n加 --confirm 执行 prune（git 只清指向不存在路径的注册，不动活 worktree、不碰分支）。`);
        }
        process.exitCode = (r.errors && r.errors.length > 0) ? 1 : 0;
        break;
      }
      if (gcUnstampedRuns) {
        // ql-20260908-006-5f04：无戳 execute-runs 一次性清扫。默认 dry-run，--confirm 才删。
        // 不进 archive 热路径（pruneArchivedChangeRuntime 故意不猜无戳 run）。
        const { gcUnstampedExecuteRuns } = await import('./doctor-diagnostics.js');
        const r = await gcUnstampedExecuteRuns({ cwd: doctorEffectiveDir, specDir, confirm: doctorConfirm });
        if (json) {
          console.log(JSON.stringify(r, null, 2));
        } else {
          const verb = doctorConfirm ? '已删除' : '待删除（dry-run）';
          console.log(`🧹 无戳 execute-runs（仅已归档变更、交叉核验通过）${verb}：${r.count} 个  [runtime: ${r.runtime_root || '(无)'}]`);
          for (const c of r.candidates || []) {
            console.log(`   ${doctorConfirm ? '✅' : '-'} ${c.runId} ← ${c.owner}（via ${c.via}）`);
          }
          for (const s of r.skipped || []) console.log(`   ⏭️  ${s.runId}（${s.reason}）`);
          for (const e of r.errors || []) console.log(`   ❌ ${e.runId || ''}: ${e.error}`);
          if (!doctorConfirm && r.count > 0) {
            console.log(`\n加 --confirm 执行删除（只删上面列出的无戳 run，有 change 戳 / 命中活跃变更 / 归属不明一律不动）。`);
          }
          if (r.reason) console.log(`ℹ️ ${r.reason}`);
        }
        process.exitCode = (r.errors && r.errors.length > 0) ? 1 : 0;
        break;
      }
      if (dumpDbFlag) {
        if (!dbPath) { console.error('❌ --dump-db 需要 --path <db 路径>'); process.exitCode = 2; break; }
        const { dumpDb } = await import('./doctor-diagnostics.js');
        const r = await dumpDb({ dbPath, cwd: doctorEffectiveDir });
        if (json) {
          console.log(JSON.stringify(r, null, 2));
        } else if (r.ok === false && r.error) {
          console.error(`❌ ${r.error}`);
        } else {
          console.log(`📦 dump ${dbPath} (${r.meta?.size}B)：${r.changes?.length || 0} changes, ${r.stages?.length || 0} stages`);
          if (r.written_to) console.log(`   写入：${r.written_to}`);
        }
        process.exitCode = r.ok === false ? 1 : 0;
        break;
      }
      // --json：走结构化诊断（doctor-diagnostics.js），输出 JSON + 落盘 doctor-diagnosis.json
      if (json) {
        const { runDoctorDiagnostics, formatDoctorJson, writeDoctorDiagnosis } = await import('./doctor-diagnostics.js');
        const result = await runDoctorDiagnostics({ cwd: doctorEffectiveDir });
        const output = formatDoctorJson(result, { source_root: dir });
        const written = writeDoctorDiagnosis(output, result.authoritySpecDir);
        if (written) console.error(`📁 诊断结果已写入: ${written}`);
        console.log(JSON.stringify(output, null, 2));
        process.exitCode = output.overall_status === 'pass' ? 0 : 1;
        break;
      }
      // 2026-09-09-doctor-noai：--status 拦截（审查 B-03：等价只读渲染——阶段进度视图，
      // 零副作用）；非 --json 其余形态改道直跑诊断 + renderDoctorSummary（不走
      // runCommand/initChange/不刷 lastActive——只读零副作用承诺保真）。
      if (filteredArgs.includes('--status')) {
        // 等价只读渲染：复用 progress show（cwd 无活跃变更时提示无——与原只读短路视图同语义级）
        const pm = new ProgressManager({ specDir: resolvePlatformSpecDir(dir, specDir) });
        pm.show(doctorEffectiveDir);
        break;
      }
      {
        const { runDoctorDiagnostics, renderDoctorSummary, writeDoctorDiagnosis } = await import('./doctor-diagnostics.js')
        const diag = await runDoctorDiagnostics({ cwd: doctorEffectiveDir })
        console.log(renderDoctorSummary(diag))
        try { writeDoctorDiagnosis(diag, resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec')) } catch { /* fail-soft */ }
      }
      break;
    }
    case 'scan': {
      // scan facts 子命令（archify 借鉴：机械事实预咀嚼，2026-09-05）。
      // CLI 确定性抽取端点/依赖/规模/git 基线 → docs/<project>/scan/_facts.md，
      // 供 scan 步骤 3/5 的子代理共享（禁止各自 grep 重复发现）。与 diff 同为纯只读旁路。
      if (filteredArgs[1] === 'facts') {
        const { buildAndWriteScanFacts } = await import('./scan-facts.js')
        const factsEffectiveDir = specDir ? dir : resolveEffectiveDir(dir)
        const projIdx = filteredArgs.indexOf('--project')
        const pathIdx = filteredArgs.indexOf('--path')
        const r = buildAndWriteScanFacts({
          cwd: factsEffectiveDir,
          specDir: resolvePlatformSpecDir(dir, specDir) || join(factsEffectiveDir, '.sillyspec'),
          projectName: projIdx >= 0 && filteredArgs[projIdx + 1] && !String(filteredArgs[projIdx + 1]).startsWith("--") ? filteredArgs[projIdx + 1] : basename(factsEffectiveDir),
          projectPath: pathIdx >= 0 && filteredArgs[pathIdx + 1] && !String(filteredArgs[pathIdx + 1]).startsWith("--") ? filteredArgs[pathIdx + 1] : null,
        })
        const f = r.facts
        console.log(`scan facts 已写入: ${r.outPath}`)
        console.log(`  类型 ${f.type} · 依赖 ${f.deps.length} · 端点 ${f.endpoints.backendTotal}（后端）/ ${f.endpoints.frontendTotal}（前端调用）· 源文件 ${f.size.fileCount}`)
        break
      }
      // scan diff 子命令（D-001@v1：接线唯一入口 index.js，非 command.js 裸 token 静默吞）。
      // 纯只读比较命令：跳过下方共享块的 triggerPullActiveChange（不触发网络 pull），
      // 也不走 scan 主流程（--standard/--deep 分支不动）。解析 --base/--full/--report 后转发 scan-diff。
      if (filteredArgs[1] === 'diff') {
        const { runScanDiff } = await import('./scan-diff.js')
        const diffBaseIdx = filteredArgs.indexOf('--base')
        const diffBase = diffBaseIdx >= 0 && filteredArgs[diffBaseIdx + 1] && !String(filteredArgs[diffBaseIdx + 1]).startsWith("--") ? filteredArgs[diffBaseIdx + 1] : null
        // specBase/projectName 与 scan 主流程同口径（scan-profile.js：specBase=进度库根，projectName=仓库根 basename）。
        // A4 同族：平台指针 / 显式 --spec-dir / 本地 fallback 三合一，平台模式下 diff 不落本地孤儿库。
        const diffEffectiveDir = specDir ? dir : resolveEffectiveDir(dir)
        process.exitCode = runScanDiff({
          projectRoot: diffEffectiveDir,
          specBase: resolvePlatformSpecDir(dir, specDir) || join(diffEffectiveDir, '.sillyspec'),
          projectName: basename(diffEffectiveDir),
          base: diffBase,
          full: filteredArgs.includes('--full'),
          report: filteredArgs.includes('--report'),
        })
        break
      }
      // scan refresh 子命令（2026-09-14-scan-incremental-refresh D-002@v1：增量刷新两拍交互）。
      // ①拍纯读出工单（含 guard 握手写）；②拍 --done 盖章收尾。与 diff 同为旁路：跳过
      // triggerPullActiveChange、不走 scan 主流程。--project 支持子项目（缺省仓库根 basename，
      // 与 scan facts 同口径）。
      if (filteredArgs[1] === 'refresh') {
        const { runRefresh, finalizeRefresh } = await import('./scan-refresh.js')
        const refreshEffectiveDir = specDir ? dir : resolveEffectiveDir(dir)
        const refreshSpecBase = resolvePlatformSpecDir(dir, specDir) || join(refreshEffectiveDir, '.sillyspec')
        const projIdxR = filteredArgs.indexOf('--project')
        const refreshProjectName = projIdxR >= 0 && filteredArgs[projIdxR + 1] && !String(filteredArgs[projIdxR + 1]).startsWith("--") ? filteredArgs[projIdxR + 1] : basename(refreshEffectiveDir)
        if (filteredArgs.includes('--done')) {
          const docsIdx = filteredArgs.indexOf('--docs')
          const docsList = docsIdx >= 0 && filteredArgs[docsIdx + 1] && !String(filteredArgs[docsIdx + 1]).startsWith("--")
            ? filteredArgs[docsIdx + 1].split(',').map(s => s.trim()).filter(Boolean) : null
          const r = await finalizeRefresh({
            projectRoot: refreshEffectiveDir,
            specBase: refreshSpecBase,
            projectName: refreshProjectName,
            docs: docsList,
            force: filteredArgs.includes('--force'),
            platformOpts: platformWorkspaceId || platformRuntimeRoot ? { workspaceId: platformWorkspaceId, runtimeRoot: platformRuntimeRoot, specRoot: resolvePlatformSpecDir(dir, specDir) } : null,
          })
          process.exitCode = r.code
        } else {
          process.exitCode = await runRefresh({
            projectRoot: refreshEffectiveDir,
            specBase: refreshSpecBase,
            projectName: refreshProjectName,
            force: filteredArgs.includes('--force'),
            json: filteredArgs.includes('--json'),
          })
        }
        break
      }
    }
    case 'status':
    case 'quick':
    case 'explore':
    case 'brainstorm':
    case 'plan':
    case 'execute':
    case 'auto':
    case 'archive': {
      const stageArgs = [command, ...filteredArgs.slice(1)]
      // quick 通道退役预门（2026-09-25-quick-channel-retire）：顶层 quick 别名的新会话形态
      // 在进 runCommand（及其前置副作用）之前拒绝
      if (command === 'quick') refuseRetiredQuickFreshStart(stageArgs)
      const { runCommand } = await import('./run.js')
      const effectiveDir = specDir ? dir : resolveEffectiveDir(dir)
      // 下行 pull：stage 命令（run/--done，含 archive）启动时拉一次（task-10 / D-009 / FR-04）
      // 不在每步 pull，仅低频边界点；未连接平台静默跳过
      // 例外（2026-10-21-protocol-tax task-06 / FR-06）：status 只读查看不 pull——消费仓实测
      // pull 占 status 6.3s 的大头（profile 71% idle 等网络）；本地 DB 是查看态事实源
      //（progress show 同款语义——它从不 pull），新鲜度交给写命令与 daemon/bg-sync。
      if (command !== 'status') {
        const { triggerPullActiveChange } = await import('./run/shared.js')
        await triggerPullActiveChange(effectiveDir)
      }
      await runCommand(stageArgs, effectiveDir, specDir, { json })
      break
    }
    // ── 知识库 merge driver（2026-12-14-sillyspec-c1-c3-knowledge task-05 / D-003 / D-009）：
    //    `.gitattributes` 的 sillyspec-knowledge 一条 driver 覆盖 decisions 与 fr 两 kind——命令串传
    //    kind=knowledge，此处按 %P 路径（/decisions/ → decision，/fr/ → fr）分派到 runMergeDriver 对应 kind；
    //    其余 kind（index / changelog）直传。退出码透传（0 干净 / 1 冲突 / 255 错误）。──
    case 'merge-driver': {
      const mdArgs = filteredArgs.slice(1)
      let kind = mdArgs[0]
      const VALID_KINDS = ['decision', 'fr', 'index', 'changelog', 'knowledge']
      if (!VALID_KINDS.includes(kind)) {
        console.error(`❌ merge-driver: 未知 kind「${kind || ''}」（合法：${VALID_KINDS.join('|')}）`)
        process.exit(2)
      }
      if (kind === 'knowledge') {
        const pathHint = mdArgs.slice(4).join(' ')
        const p = String(pathHint || '').replace(/\\/g, '/')
        if (/(^|\/)fr\//.test(p)) kind = 'fr'
        else if (/(^|\/)decisions\//.test(p)) kind = 'decision'
        else {
          // 路径不可判定时回退读 %A 首段节头（`## FR-` vs `## D-`）
          try {
            const { readFileSync } = await import('node:fs')
            const head = readFileSync(mdArgs[2], 'utf8').slice(0, 4096)
            kind = /^## FR-/m.test(head) ? 'fr' : 'decision'
          } catch { kind = 'decision' }
        }
      }
      const { runMergeDriver } = await import('./merge-driver.js')
      process.exitCode = runMergeDriver({ kind, argv: mdArgs.slice(1), cwd: process.cwd() })
      break
    }
    case 'knowledge': {
      const { cmdKnowledge } = await import('./stages/knowledge.js')
      await cmdKnowledge(filteredArgs.slice(1), specDir ? dir : resolveEffectiveDir(dir), { specDir, json })
      break
    }
    // ── sillyspec tests（2026-09-24-fr-test-bindings task-02，fr-test-binding §3.2/§5）：
    //    绑定面视图 + 唯一合法修理工。锚可解析+路径存在硬校验——修理工不得制造悬空。──
    case 'tests': {
      const {
        queryByAnchor, queryByChange, upsertFrBindings, upsertQlBindings,
        unbindFrRows, unbindQlRows, anchorResolvable, normalizeRow, testAnchorFile,
        readFrBindings, upsertFrBindingsRaw, resolveTestFileRel,
      } = await import('./test-bindings.js')
      const effDir = specDir ? dir : resolveEffectiveDir(dir)
      const specBase = specDir || join(effDir, '.sillyspec')
      const knowledgeRoot = join(specBase, 'knowledge')
      // ── repair-paths（2026-09-26-dynamic-test-inference）：存量绑定路径错形修复 ──
      // 三形态混杂（根相对 ✓ / 丢子项目前缀的 cwd 相对 / 裸文件名——平台仓实证）统一归一为
      // 仓根相对。缺省干跑预览，--write 落盘（upsertFrBindingsRaw 权威重写，路径级修复不触
      // 行语义）。逐条经硬校验（resolveTestFileRel 只认磁盘在场文件），修复工不得制造悬空。
      if (filteredArgs.slice(1).includes('repair-paths')) {
        const write = filteredArgs.includes('--write')
        const frDir = join(knowledgeRoot, 'fr')
        if (!existsSync(frDir)) { console.error(`❌ knowledge/fr 不存在（${frDir}）——本仓无 FR 绑定面`); process.exitCode = 1; break }
        let plannedRows = 0, plannedPaths = 0, unresolvable = []
        const filePlan = []
        for (const f of readdirSync(frDir).filter(x => x.endsWith('.md')).sort()) {
          const p = join(frDir, f)
          const lines = readFileSync(p, 'utf8').split(/\r?\n/)
          const frHeadRe = buildFrHeaderRegex({ domainClass: '[\\w-]' })
          const frIds = [...new Set(lines.map((l) => frHeadRe.exec(l)?.[1]).filter(Boolean))]
          for (const frId of frIds) {
            const rows = readFrBindings({ knowledgeRoot, frId })
            let rowChanged = 0
            const fixedRows = rows.map(r => {
              const fixedTests = (r.tests || []).map(t => {
                const filePart = testAnchorFile(String(t))
                const anchorPart = String(t).slice(filePart.length)
                if (existsSync(resolve(effDir, filePart.replace(/\\/g, '/')))) return String(t) // 已是仓根相对
                const rel = resolveTestFileRel(filePart, { projectRoot: effDir })
                if (rel) { plannedPaths++; return rel + anchorPart }
                unresolvable.push(`${frId}:${t}`)
                return String(t)
              })
              if (JSON.stringify(fixedTests) !== JSON.stringify(r.tests || [])) { rowChanged++; return { ...r, tests: fixedTests } }
              return r
            })
            if (rowChanged > 0) { plannedRows += rowChanged; filePlan.push({ file: f, frId, rows: fixedRows }) }
          }
        }
        if (plannedPaths === 0) {
          console.log(`✅ 绑定路径无需修复（fr/*.md 全部条目 tests 均可自仓根解析${unresolvable.length ? `；${unresolvable.length} 个无法定位需人工核（--write 也只保留原值）：${unresolvable.slice(0, 5).join('、')}${unresolvable.length > 5 ? ' 等' : ''}` : ''}）`)
          break
        }
        console.log(`🔧 绑定路径修复${write ? '' : '预览（--write 落盘）'}：${plannedRows} 行 / ${plannedPaths} 个路径归一为仓根相对，涉及 ${filePlan.length} 个条目`)
        for (const fp of filePlan.slice(0, 10)) console.log(`   ${fp.file} :: ${fp.frId}`)
        if (filePlan.length > 10) console.log(`   … 共 ${filePlan.length} 个条目`)
        if (unresolvable.length > 0) console.warn(`⚠️ ${unresolvable.length} 个路径无法自仓根定位（保留原值，人工核）：${unresolvable.slice(0, 5).join('、')}${unresolvable.length > 5 ? ' 等' : ''}`)
        if (!write) break
        for (const fp of filePlan) upsertFrBindingsRaw({ knowledgeRoot, frId: fp.frId, rows: fp.rows })
        console.log(`✅ 已写入 ${filePlan.length} 个条目的归一路径`)
        break
      }
      const flag = (name) => { const i = filteredArgs.indexOf(name); return i !== -1 && i + 1 < filteredArgs.length ? filteredArgs[i + 1] : null }
      const has = (name) => filteredArgs.includes(name)
      const anchor = flag('--anchor')
      const change = flag('--change')
      const rowId = flag('--row-id')
      const testsArg = flag('--tests')
      const reason = flag('--reason') || 'spec'
      const fail = (msg) => { console.error(`❌ ${msg}`); process.exitCode = 1 }
      // repair-paths/--redomain 自带用法门，不走 anchor/change 前置守卫
      if (!anchor && !change && !has('--repair-paths') && !filteredArgs.slice(1).includes('repair-paths') && !has('--redomain')) { fail('用法: sillyspec tests --anchor <FR-…|ql-…> | --change <名> [--bind|--unbind] [--tests <p1,p2>] [--row-id <id>] [--reason spec|capability|regression] | repair-paths | --redomain --from <域> --to <域>\n  语义：--bind 追加一条新绑定行（不替换旧行；row_id 缺省自动生成 manual:*）；--unbind 按 --row-id <id> 删行（或 --tests 路径反查）；不带 bind/unbind 只读展示'); break }
      // 变更期局部锚（FR-NN 未铸全局）只读拒绝修改——修理工仅面向提升后行
      const isLocalAnchor = anchor && /^FR-\d+$/.test(anchor)
      if ((has('--bind') || has('--unbind')) && isLocalAnchor) { fail(`变更期局部锚「${anchor}」只读——修理工仅面向提升后的全局锚（FR-<域>-NNN / ql-…）`); break }
      if (has('--bind') || has('--unbind')) {
        if (!anchor) { fail('--bind/--unbind 须配 --anchor'); break }
        if (!anchorResolvable({ specBase, knowledgeRoot, anchor })) { fail(`锚不可解析「${anchor}」（FR=活库条目 / ql=QUICKLOG 在册）——修理工不得制造悬空锚`); break }
      }
      if (has('--bind')) {
        const tests = (testsArg || '').split(',').map(s => s.trim()).filter(Boolean)
        if (tests.length === 0) { fail('--bind 须配 --tests <p1,p2>（仓根相对路径）'); break }
        const missing = tests.filter(p => !existsSync(resolve(effDir, p)))
        if (missing.length > 0) { fail(`tests 路径不存在：${missing.join('、')}（相对 ${effDir}）——修理工不得制造悬空路径`); break }
        const head = (() => { try { return gitQuiet(effDir, ['rev-parse', 'HEAD']) || null } catch { return null } })()
        const row = { anchor, row_id: rowId || `manual:${Date.now().toString(36)}:${tests[0]}`, tests, reason, state: 'active', discovery: 'agent', confirmed_by: 'agent', confirmed_at: head, source_change: change || 'manual' }
        try {
          normalizeRow(row)
          if (/^FR-/.test(anchor)) upsertFrBindings({ knowledgeRoot, frId: anchor, rows: [row], projectRoot: effDir })
          else upsertQlBindings({ specBase, qlId: anchor, rows: [row] })
          console.log(`✅ 绑定写入：${anchor} ← ${tests.join(', ')}（confirmed_by=agent${head ? ` @${head.slice(0, 8)}` : ''}）`)
        } catch (e) { fail(`绑定写入被拒：${e && e.message ? e.message : e}`) }
        break
      }
      if (has('--unbind')) {
        const ids = rowId ? [rowId] : (testsArg || '').split(',').map(s => s.trim()).filter(Boolean)
        if (ids.length === 0) { fail('--unbind 须配 --row-id <id> 或 --tests <p1,…>'); break }
        if (/^FR-/.test(anchor)) {
          const cur = queryByAnchor({ specBase, knowledgeRoot, anchor })
          // tests 条目可携带用例锚（2026-09-26-binding-anchor-fidelity）——给路径也能命中带锚行
          const del = cur.filter(r => ids.includes(r.row_id) || (testsArg && ids.length === 1 && r.tests.some(t => ids.includes(t) || ids.includes(testAnchorFile(t))))).map(r => r.row_id)
          if (del.length === 0) { fail(`未命中可解绑行（anchor=${anchor}，给=${ids.join(',')}）`); break }
          unbindFrRows({ knowledgeRoot, frId: anchor, rowIds: del })
          console.log(`✅ 解绑 ${del.length} 行（${anchor}）`)
        } else {
          const cur = queryByAnchor({ specBase, knowledgeRoot, anchor })
          const del = cur.filter(r => ids.includes(r.row_id)).map(r => r.row_id)
          if (del.length === 0) { fail(`未命中可解绑行（anchor=${anchor}）`); break }
          unbindQlRows({ specBase, qlId: anchor, rowIds: del })
          console.log(`✅ 解绑 ${del.length} 行（${anchor}）`)
        }
        break
      }
      // ── confirm（2026-09-27-confirm-on-use 三层治理①层）：消费时确认翻牌 ──
      // candidate 机器行（confirmed_by=null）批量翻 active（confirmed_by=agent）——抽查式
      // 确认的写回通道。机械防橡皮图章：--evidence 必须是可自仓根解析的真实测试路径
      // （resolveTestFileRel 单源），解析失败拒绝 exit 1。
      if (has('--confirm')) {
        if (!anchor || !/^FR-/.test(anchor)) { fail('用法: sillyspec tests --confirm --anchor FR-<域>-NNN --evidence <真实测试路径>'); break }
        const evidenceRaw = flag('--evidence')
        if (!evidenceRaw) { fail('--confirm 须配 --evidence <真实测试路径>（防橡皮图章：证据必须是盘上文件）'); break }
        const { resolveTestFileRel: _rtf2 } = await import('./test-bindings.js')
        const evRel = _rtf2(testAnchorFile(evidenceRaw), { projectRoot: effDir }) || (existsSync(resolve(effDir, evidenceRaw.replace(/\\/g, '/'))) ? evidenceRaw.replace(/\\/g, '/') : null)
        // 评审 P2-1 清偿：证据须为测试形态文件（*.test.* / *.spec.* / test_*.py / *_test.*）——
        // resolveTestFileRel 直取分支无形态检查（package.json/win.ini 实证可绕），此处收口
        const evBase = evRel ? evRel.split('/').pop() : ''
        const EV_TEST_SHAPE_RE = new RegExp('\\.(test|spec)\\.[cm]?[jt]sx?$')
        const evShaped = !!evRel && (EV_TEST_SHAPE_RE.test(evBase) || /^test_[\w.]+\.py$/.test(evBase) || /_test\.(go|py)$/.test(evBase))
        if (!evShaped) { fail(`证据必须是盘上真实测试文件（*.test.* / test_*.py 等形态）：${evidenceRaw}——不收口头相符，不收非测试文件`); break }
        const rows = readFrBindings({ knowledgeRoot, frId: anchor })
        if (rows.length === 0) { fail(`${anchor} 无绑定行——确认对象不存在（先 --bind 或经归档提升）`); break }
        const head2 = (() => { try { return gitQuiet(effDir, ['rev-parse', 'HEAD']) || null } catch { return null } })()
        const confirmed = rows.map((r) => r.confirmed_by === 'agent' ? r : { ...r, state: 'active', confirmed_by: 'agent', confirmed_at: head2 })
        const flipped = confirmed.filter((r, i) => rows[i].confirmed_by !== 'agent').length
        if (flipped === 0) { console.log(`ℹ️ ${anchor} 全部绑定行已 active（幂等，无需确认）`); break }
        upsertFrBindingsRaw({ knowledgeRoot, frId: anchor, rows: confirmed, projectRoot: effDir })
        console.log(`✅ 确认翻牌：${anchor} ${flipped}/${rows.length} 行 candidate→active（confirmed_by=agent${head2 ? ` @${head2.slice(0, 8)}` : ''}；证据=${evRel}）`)
        break
      }
      // ── redomain（2026-09-27-redomain，三层治理 v2 ③）：伪域条目机器迁移 ──
      // --from <域> --to <域> [--anchor <FR-id> 可重复]；干跑缺省列条目，--write 落盘。
      // 身份铁律：迁域不换号（绑定/supersede 链靠 ID 寻址）；平台伪域卡「一键迁移」的 CLI 端。
      if (has('--redomain')) {
        const { planRedomain, redomainFrEntries, normalizeDomainArg } = await import('./redomain.js')
        // 入参归一化（2026-10-14-redomain-domain-arg-normalize）：--from/--to 容忍
        // flow done 提示语原样形态（fr/auto-backend、auto-backend.md），回显/报错统一裸域名。
        const fromD = normalizeDomainArg(flag('--from'))
        const toD = normalizeDomainArg(flag('--to'))
        // --by-change（坑 fr-domain-suggest-typo-and-no-split-migration 缺陷2）：unmapped 等
        // 混合池按「变更：<名>」字段分批迁移——整域迁移会错置大部分条目，来源变更才是分批键。
        const byChangeD = flag('--by-change')
        if (!fromD || !toD) { fail('用法: sillyspec tests --redomain --from <源域> --to <目标域> [--anchor <FR-id>] [--by-change <变更名>] [--decisions] [--write]\n  --decisions 切 decisions/ 面（默认 fr/ 面）；域名可带前缀与 .md 后缀（fr/auto-backend ≍ auto-backend.md ≍ auto-backend）'); break }
        // 多 --anchor 收集
        const anchorList = []
        for (let i = 0; i < filteredArgs.length - 1; i++) if (filteredArgs[i] === '--anchor') anchorList.push(filteredArgs[i + 1])
        // --decisions（2026-10-15-decision-redomain）：切 decisions/ 面的孪生迁移实现——
        // 同 flag 族（--from/--to/--anchor/--by-change/--write），段字节整体搬运、迁域不换号、
        // 跨变更同号不冲突（双键防）；平台仓 unmapped 442 条存量清偿的机器通道。
        const useDecisions = has('--decisions')
        try {
          if (useDecisions) {
            const { planDecisionRedomain, redomainDecisionEntries } = await import('./decision-redomain.js')
            if (!has('--write')) {
              const plan = planDecisionRedomain({ knowledgeRoot, from: fromD, to: toD, anchors: anchorList.length ? anchorList : null, byChange: byChangeD || null })
              console.log(`🔧 决策域迁移预览（--write 落盘）：decisions/${fromD}.md → decisions/${toD}.md，${plan.entries.length} 条${byChangeD ? `（仅「变更：${byChangeD}」）` : ''}`)
              for (const e of plan.entries.slice(0, 10)) console.log(`   ${e.id} ${e.title}`)
              if (plan.entries.length > 10) console.log(`   … 共 ${plan.entries.length} 条`)
              console.log(`   目标域文件${plan.targetExists ? '在场' : '将新建'}；源域${plan.sourceWillDelete ? '将删空壳' : '保留余条'}；ID 不变（身份保持）`)
              break
            }
            const r = redomainDecisionEntries({ knowledgeRoot, from: fromD, to: toD, anchors: anchorList.length ? anchorList : null, byChange: byChangeD || null })
            console.log(`✅ 决策域迁移完成：${r.moved.length} 条 decisions/${fromD}.md → decisions/${toD}.md（ID 不变${byChangeD ? `，仅「变更：${byChangeD}」` : ''}）`)
            for (const m of r.moved.slice(0, 10)) console.log(`   ${m.id} ${m.title}`)
            if (r.skippedConflicts.length > 0) console.log(`   ⚠️ 目标域同 id 同变更段冲突跳过 ${r.skippedConflicts.length} 条（${r.skippedConflicts.slice(0, 5).join('、')}）`)
            if (r.sourceDeleted) console.log(`   源域空壳已删：decisions/${fromD}.md`)
            if (r.targetCreated) console.log(`   目标域文件新建：decisions/${toD}.md`)
            if (r.indexLineAdded) console.log(`   INDEX 路由行已补：${toD}`)
            break
          }
          if (!has('--write')) {
            // 预览与落盘同口径透传 byChange（坑 redomain-plan-preview-by-change-ignored，
            // 2026-10-02 实证：76338b4d 收编在途工作时此行漏透传——预览列整域、落盘只迁
            // 分批子集，用户按预览理解会误判整域迁移）。planRedomain 侧过滤本就在场。
            const plan = planRedomain({ knowledgeRoot, from: fromD, to: toD, anchors: anchorList.length ? anchorList : null, byChange: byChangeD || null })
            console.log(`🔧 域迁移预览（--write 落盘）：fr/${fromD}.md → fr/${toD}.md，${plan.entries.length} 条${byChangeD ? `（仅「变更：${byChangeD}」）` : ''}`)
            for (const e of plan.entries.slice(0, 10)) console.log(`   ${e.id} ${e.title}`)
            if (plan.entries.length > 10) console.log(`   … 共 ${plan.entries.length} 条`)
            console.log(`   目标域文件${plan.targetExists ? '在场' : '将新建'}；源域${plan.sourceWillDelete ? '将删空壳' : '保留余条'}；ID 不变（身份保持）`)
            break
          }
          const r = redomainFrEntries({ knowledgeRoot, from: fromD, to: toD, anchors: anchorList.length ? anchorList : null, byChange: byChangeD || null })
          console.log(`✅ 域迁移完成：${r.moved.length} 条 fr/${fromD}.md → fr/${toD}.md（ID 不变${byChangeD ? `，仅「变更：${byChangeD}」` : ''}）`)
          for (const m of r.moved.slice(0, 10)) console.log(`   ${m.id} ${m.title}`)
          if (r.sourceDeleted) console.log(`   源域空壳已删：fr/${fromD}.md`)
          if (r.targetCreated) console.log(`   目标域文件新建：fr/${toD}.md`)
          if (r.indexLineAdded) console.log(`   INDEX 路由行已补：${toD}`)
        } catch (e) { fail(`域迁移被拒：${(e && e.message) || e}`) }
        break
      }
      // 视图
      const rows = anchor
        ? queryByAnchor({ specBase, knowledgeRoot, anchor })
        : queryByChange({ specBase, knowledgeRoot, sourceChange: change })
      if (rows.length === 0) { console.log(`（无绑定行：${anchor || change}）`); break }
      console.log(`${anchor || change} — ${rows.length} 行`)
      for (const r of rows) {
        console.log(`  ${r.state === 'active' ? '🟢' : '⚪'} ${r.tests.join(', ')}｜reason=${r.reason}｜discovery=${r.discovery}｜confirmed_by=${r.confirmed_by || '-'}${r.confirmed_at ? '@' + String(r.confirmed_at).slice(0, 8) : ''}｜status=${r.status}`)
        console.log(`     row=${r.row_id}｜source=${r.source_change || '-'}`)
      }
      break
    }
    case 'dashboard': {
      // Parse dashboard options
      let port = 3456;
      let openBrowser = true;

      for (let i = 1; i < args.length; i++) {
        if (args[i] === '--port' && args[i + 1]) {
          port = parseInt(args[i + 1], 10);
          if (!Number.isInteger(port) || port < 1 || port > 65535) {
            console.error(`❌ 无效端口: ${args[i + 1]}（应为 1-65535 整数）`);
            process.exit(2);
          }
          i++;
        } else if (args[i] === '--no-open') {
          openBrowser = false;
        }
      }

      // Import and start dashboard server
      const { startServer } = await import('../packages/dashboard/server/index.js');
      startServer({ port, open: openBrowser });

      // Keep process alive
      console.log('按 Ctrl+C 停止服务器');
      break;
    }
    case 'wt-commit': {
      // 坑 wt-commit-ghost-dispatch：runWtCommit 模块自 bd1cb91 存在但 dispatch 从未接线——
      // execute Wave prompt 指示的 `sillyspec wt-commit` 一直报「未知命令」（2026-09-14
      // knowledge-loop-close execute W1 实证，ql-20260914-016-8786 根治）。参数面见模块头：
      // wt-commit [--change <名>] -m <信息> [--pathspec-from-file <f>] -- <path...>；
      // worktree 内可省 --change（从 cwd 的 worktrees/<名> 段推断）。
      const wtCommitRest = filteredArgs.slice(1);
      const wtCommitDd = wtCommitRest.indexOf('--');
      const wtCommitFlags = wtCommitDd === -1 ? wtCommitRest : wtCommitRest.slice(0, wtCommitDd);
      const wtCommitPaths = wtCommitDd === -1 ? [] : wtCommitRest.slice(wtCommitDd + 1);
      let wtCommitChange = null;
      let wtCommitMessage = null;
      let wtCommitPathspecFile = null;
      for (let i = 0; i < wtCommitFlags.length; i++) {
        if (wtCommitFlags[i] === '--change' && wtCommitFlags[i + 1]) wtCommitChange = wtCommitFlags[++i];
        else if ((wtCommitFlags[i] === '-m' || wtCommitFlags[i] === '--message') && wtCommitFlags[i + 1]) wtCommitMessage = wtCommitFlags[++i];
        else if (wtCommitFlags[i] === '--pathspec-from-file' && wtCommitFlags[i + 1]) wtCommitPathspecFile = wtCommitFlags[++i];
      }
      if (!wtCommitChange) {
        // FR-08（2026-10-09-verify-reuse-friction / D-006@v1）：跨仓 <change>--<repoKey>
        // 注册表校验剥后缀——逻辑单点在 wt-commit.js（导出 inferChangeFromWorktreeCwd
        // 供三态回归直测，index.js dispatch 不留内联逻辑）
        const { inferChangeFromWorktreeCwd } = await import('./wt-commit.js')
        wtCommitChange = await inferChangeFromWorktreeCwd(dir)
      }
      try {
        const { runWtCommit } = await import('./wt-commit.js');
        const r = await runWtCommit({
          changeName: wtCommitChange,
          message: wtCommitMessage,
          pathspecs: wtCommitPaths,
          pathspecFile: wtCommitPathspecFile,
          cwd: dir,
        });
        if (json) console.log(JSON.stringify({ command: 'wt-commit', ...r }, null, 2));
        else if (r.skipped) console.log(`⏭️  wt-commit 无变更跳过（HEAD 不动）：${r.shortHead}`);
        else console.log(`✅ wt-commit 完成：${r.shortHead}（${r.files.length} 文件，worktree=${r.worktreePath}）`);
      } catch (e) {
        console.error(`❌ wt-commit 失败：${e.message}`);
        try {
          const msg = String(e && e.message || e)
          const rc = /缺少|不支持/.test(msg) ? 'usage_error' : (/pathspec|不存在/.test(msg) ? 'change_missing' : 'gate_failed')
          const { block } = await import('./cli-result.js')
          await block({ command: 'wt-commit', change: wtCommitChange || null, stage: 'worktree', reasonCode: rc, reason: msg, missing: [msg] }, { json: false })
        } catch { /* 尾块失败不改变退出码 */ }
        process.exit(1);
      }
      break;
    }
    // quicklog CLI 子命令已下线（2026-11-03-quicklog-business-retire）：
    // quicklog 业务面（QUICKLOG 日志系统）用户已停用；工具函数（withFileLock/标题推导等）
    // 保留在 quicklog.js 供其他模块消费。knowledge-quicklog.js 解析层同批删除。
    case 'master': {
      // T1（D-006@v1）：业务在独立模块 src/master-cli.js，index.js 只做参数透传与退出码映射，不内联业务逻辑。
      const masterCli = await import('./master-cli.js');
      const code = await masterCli.runMasterCli({
        args: filteredArgs.slice(1),
        dir,
        specDir,
        json,
      });
      if (typeof code === 'number' && code !== 0) process.exitCode = code;
      break;
    }
    case 'worktree': {
      const { WorktreeManager } = await import('./worktree.js');
      const { ProgressManager, resolveSessionIdentity } = await import('./progress.js');
      const wtSubCmd = filteredArgs[1];
      const wtName = filteredArgs.slice(2).find(a => !a.startsWith('-'));
      const wm = new WorktreeManager({ cwd: dir });
      const pm = new ProgressManager({ specDir: resolvePlatformSpecDir(dir, specDir) });

      // ── 所有权护栏公共件（2026-09-14-change-ownership-guards task-02 / FR-01 / D-001@v1）──
      // 接管类操作（apply / cleanup / assess 自动 apply）改主仓前校验 change 归属：
      // 他人且活跃（活跃窗内，heartbeat_minutes 缺省 15min）→ 拒绝；无主 / 窗口外 / 本会话
      // 自有 / --takeover → 放行，接管分支重写 owner=本会话（setChangeOwner 含 last_active
      // 心跳起算）。调用点必须在 withMainRepoLock 锁内（判定与执行无 TOCTOU）；只读路径
      // （diff/list/meta/doctor/--check-only）不接。会话标识三级解析：--session flag >
      // env SILLYSPEC_SESSION_ID > anon@host 机器级降级（同机并行不设防是 R-01 明示局限）。
      const sessionFlagIdx = args.indexOf('--session');
      const sessionFlagValue = (sessionFlagIdx !== -1 && args[sessionFlagIdx + 1]
        && !String(args[sessionFlagIdx + 1]).startsWith('--')) ? String(args[sessionFlagIdx + 1]).trim() : null;
      // soft=true：assess 自动路径拒绝语义（跳过自动落盘 + warning 不抛错，同 overlapSkipped 软跳）；
      // soft=false：显式 apply/cleanup 拒绝（结构化错误，调用方 exit 非零）。
      function _guardChangeOwnership(changeName, { forced = false, soft = false } = {}) {
        const { session } = resolveSessionIdentity({ flagSession: sessionFlagValue, cwd: dir });
        const check = pm.assertChangeOwnership(dir, changeName, { selfSession: session, nowMs: Date.now(), forced });
        if (check.allowed) {
          if (check.action !== 'self') pm.setChangeOwner(dir, changeName, session);
          return { allowed: true, action: check.action };
        }
        const lines = [
          `变更 ${changeName} 正被其他会话持有（owner: ${check.owner}，最后活跃: ${check.lastActive || '未知'}），活跃窗口 ${Math.round(check.heartbeatMs / 60000)} 分钟内拒绝接管类操作`,
          `确认对方已放弃且本会话应接管：加 --takeover 显式强制接管（重写 owner 并留痕）；或等对方会话收尾后重试`,
        ];
        if (soft) { for (const l of lines) console.warn(`⚠️  ${l}`); }
        else { for (const l of lines) console.error(`🚫 ${l}`); }
        return { allowed: false, action: check.action, owner: check.owner ?? null, lastActive: check.lastActive ?? null, heartbeatMs: check.heartbeatMs ?? null }; // r4：结构化字段供 apply --json 回执
      }

      // isolation 写入 DB 的辅助函数
      function _writeIsolationToDB(cwd, changeName, info) {
        if (info.blocked) {
          pm.updateChangeIsolation(cwd, changeName, {
            status: 'blocked',
            mode: null,
            reason: info.reason,
          });
        } else {
          const mode = info.mode || 'worktree';
          const statusMap = { 'worktree': 'verified', 'native-worktree': 'verified', 'in-place-fallback': 'degraded' };
          pm.updateChangeIsolation(cwd, changeName, {
            status: statusMap[mode] || 'verified',
            mode,
          });
        }
      }

      if (!wtSubCmd || wtSubCmd === 'help' || wtSubCmd === '--help' || wtSubCmd === '-h') {
        console.log(`
SillySpec worktree — git worktree 隔离管理

用法:
  sillyspec worktree create <change-name> [--base <branch>] [--adopt-branch] [--clean-baseline]   创建隔离 worktree（--adopt-branch：收编既有同名分支为工作分支，分支现状作 baseline；--clean-baseline：跳过 dirty overlay、baselineCommit=null、屏蔽 policy adopt、与 --adopt-branch 互斥）
  sillyspec worktree apply <change-name> [--check-only] [--base merge-base|baseline] [--merge] [--skip-overlap] [--stash-dirty] [--force] [--takeover] [--target-branch <branch>] [--repo <key>] [--expect-tip <sha>] [--expect-round <rN-xxxxxxxx>]   校验并应用变更到主工作区（--stash-dirty：主仓在途改动自动 stash→apply→恢复，SHA 兜底可审计；--force：越过活跃 quick 会话 guard 相交预检，overlapForced 留痕；--takeover：越过所有权护栏显式强制接管，owner 重写留痕；--target-branch：把交付以 plumbing 落到集成分支 sillyspec/master/<parentId>，不切主仓 checkout、不写主仓 index/工作区；--repo：多仓同名集成分支显式仓键；--expect-tip/--expect-round：锁内执行前置条件）
  sillyspec worktree sync-base <change-name> --from <branch> [--repo <key>] [--expect-tip <sha>]  把集成分支增量 merge 进下游子包树并刷新基线（前置 baselineCommit=null；--repo 多仓同名必填；--expect-tip 锁内前置；冲突保留现场非零退出；成功记 syncedFrom）
  sillyspec worktree assess <change-name>                     风险审计 + 自动 apply（自动路径受所有权护栏约束：他人活跃 change 跳过自动落盘并 warning）；MASTER 受管子包只做集成分支预检不写入（integration_branch 不自动 apply）；--json 只读结构化输出不自动 apply
  sillyspec worktree diff <change-name> [--base <commit>]      查看 worktree 相对 base 的变更
  sillyspec worktree list                                      列出所有活跃 worktree
  sillyspec worktree meta <change-name> [--set-base <rev> --reason <理由> [--operator <操作者>] | --set-evidence-base <rev> --reason <理由> [--operator <操作者>]]   读取 worktree meta.json / 改写基线锚点或证据起点（--reason 必填；--set-base 与 --set-evidence-base 互斥；写前校验归属/HEAD 漂移/分支祖先）
  sillyspec worktree cleanup <change-name> [--force] [--takeover]   强制清理 worktree（受所有权护栏约束：他人活跃 change 拒绝，--takeover 显式接管）
  sillyspec worktree doctor [--fix] [--stale-hours N] [--change <name>]   健康检查 + 修复（--change 仅扫指定 change）

选项:
  --base <branch>       create: 指定基础分支（默认当前 HEAD）
  --clean-baseline      create: 严格 clean baseline（跳过 dirty overlay；baselineCommit=null/baselineFiles=[]/baselineHash=null；屏蔽 worktree.policy.adopt_branch；与 --adopt-branch 互斥）
  --adopt-branch        create: 收编既有同名分支为工作分支（与 --clean-baseline 互斥）
  （create 严格参数解析：未知 --xxx flag 直接报错，不再静默忽略）
  --check-only          apply: 只输出检查结果，不实际 apply
  --target-branch <b>   apply: 交付落集成分支（plumbing，不切主仓 checkout；L1 单子包集成，写 integrated[]）
  --from <branch>       sync-base: 集成分支名（须 sillyspec/master/<parentId> 命名空间并命中账本）
  --takeover            apply/cleanup: 所有权护栏拒绝时的显式强制接管口（owner 他人且活跃时解锁，重写 owner 留痕）
  --session <id>        显式会话标识（所有权三级解析最高优先级；缺省 env SILLYSPEC_SESSION_ID，再缺省 anon@<host> 机器级降级——同机并行不设防）
  --reason <理由>       meta --set-base/--set-evidence-base: 必填，理由落 .audit.json 与 meta 审计数组
  --operator <操作者>   meta --set-base/--set-evidence-base: 操作者（缺省 git config user.name / 环境用户名）
  --set-evidence-base <rev>  meta: 设置证据起点（与 --set-base 互斥；只写 meta.evidenceBase/evidenceBaseAudit，不动交付基线）
`);
        break;
      }

      switch (wtSubCmd) {
        case 'create': {
          // 严格参数解析（D-010@v1）：未知 --xxx flag / 缺值 / 多余位置参数直接报错（此前未知 flag 被静默忽略）。
          // 基于 filteredArgs（全局 flag 已由 main 过滤）解析，允许的 flag 仅下方集合。
          const tokens = filteredArgs.slice(2);
          const valueFlags = new Set(['--base', '--session', '--workspace-id', '--runtime-root']);
          const boolFlags = new Set(['--adopt-branch', '--clean-baseline', '--non-interactive', '--save']);
          let nameArg = null;
          let base;
          let adoptBranch = false;
          let cleanBaseline = false;
          let parseError = null;
          for (let i = 0; i < tokens.length; i++) {
            const tk = tokens[i];
            if (tk.startsWith('-')) {
              if (boolFlags.has(tk)) {
                if (tk === '--adopt-branch') adoptBranch = true;
                if (tk === '--clean-baseline') cleanBaseline = true;
                continue;
              }
              if (valueFlags.has(tk)) {
                const v = tokens[i + 1];
                if (!v || v.startsWith('-')) { parseError = `${tk} 缺少值`; break; }
                if (tk === '--base') base = v;
                i++;
                continue;
              }
              parseError = `未知参数 ${tk}`;
              break;
            }
            if (nameArg === null) { nameArg = tk; continue; }
            parseError = `多余的位置参数 ${tk}`;
            break;
          }
          if (parseError) {
            console.error(`❌ worktree create 参数错误：${parseError}`);
            console.error('   用法: sillyspec worktree create <change-name> [--base <branch>] [--adopt-branch] [--clean-baseline]');
            process.exit(1);
          }
          if (!nameArg) {
            console.error('❌ 用法: sillyspec worktree create <change-name> [--base <branch>] [--adopt-branch] [--clean-baseline]');
            process.exit(1);
          }
          // F6 路径穿越消毒：worktree 名用于分支名 + worktree 目录，含 ../ 会逃出 .sillyspec/worktrees/。
          try { assertSafeChangeName(nameArg, 'worktree 变更名'); }
          catch (e) { console.error(`❌ ${e.message}`); process.exit(2); }
          try {
            const info = wm.create(nameArg, { base, adoptBranch, cleanBaseline });
            console.log(`✅ worktree 已创建`);
            console.log(`   分支: ${info.branch}`);
            console.log(`   路径: ${info.worktreePath}`);
            console.log(`   基准: ${info.baseHash.slice(0, 8)}`);
            if (info.mode) {
              console.log(`   模式: ${info.mode}`);
            }
            // 写入 isolation 信息到 sillyspec.db（_writeIsolationToDB）
            await _writeIsolationToDB(dir, nameArg, info);
          } catch (e) {
            console.error(`❌ ${e.message}`);
            // 写入 blocked 状态到 sillyspec.db（_writeIsolationToDB）
            await _writeIsolationToDB(dir, nameArg, { blocked: true, reason: e.message });
            process.exit(1);
          }
          break;
        }
        case 'apply': {
          // r4 D-023@v1（2026-12-18 P3 联调返修）：--json 全路径单一结构化回执——成功/失败同一出口
          // （参数错误 invalid_argument / ctx 构造失败 multi_repo_context_failed / 锁失败 apply_lock_failed /
          // 所有权拒绝 change_ownership_denied / 结果面 ok:false+error 机器码 / 未捕获异常 apply_exception），
          // stdout 在 --json 模式只含一个 JSON 文档（内部 console.log 改道 stderr），退出码语义不变（失败 1/成功 0）。
          // 此前 errors 非空在 JSON 输出前 process.exit(1)，平台只能靠中文 stderr 正则识别业务错误。
          const emitApplyJson = (payload, code) => {
            // CliResult 超集（2026-12-24-agent-blackbox-contract task-06 / FR-02）：失败回执追加 status / reason_code /
            // next_actions / resume_command / required_reads / requires_user（旧 ok/error/errors[] 字段原位，D-unmapped-590 形态不变）
            let out = payload;
            try {
              if (payload && payload.ok === false) {
                const ch = payload.changeName || wtName || null;
                const rcMap = { change_ownership_denied: 'ownership_invalid', invalid_argument: 'usage_error', apply_lock_failed: 'gate_failed', multi_repo_context_failed: 'internal_error', target_branch_path_unavailable: 'admission_blocked', apply_exception: 'internal_error' };
                const rc = rcMap[payload.error] || 'unclassified_blocked';
                const resume = `sillyspec next${ch ? ` --change ${ch}` : ''}`;
                const res = buildResult({
                  command: 'worktree apply', change: ch, stage: 'worktree', reasonCode: rc, reason: String(payload.error || (payload.errors && payload.errors[0]) || 'apply 失败'),
                  nextActions: [{ description: '查看当前进度', command: resume, requires_user: false }, { description: '查看命令用法', command: 'sillyspec help worktree', requires_user: false }],
                  resumeCommand: resume, requiresUser: rc === 'ownership_invalid', errors: payload.errors || [],
                });
                out = { ...payload, status: res.status, reason_code: res.reason_code, next_actions: res.next_actions, resume_command: res.resume_command, required_reads: res.required_reads, requires_user: res.requires_user };
              }
            } catch { /* 字段派生失败不改变既有回执 */ }
            process.stdout.write(JSON.stringify(out, null, 2) + '\n'); process.exit(code);
          }
          const applyJsonBase = () => ({ ok: false, error: null, errors: [], warnings: [], conflicts: [], overlaps: [], changedFiles: [], deletedFiles: [], changeName: wtName || null, targetBranch: null, checkOnly: args.includes('--check-only') })
          /** 仅 --json 模式输出结构化失败并退出；非 --json 走调用处既有文本+exit 1（零变化）。契约：失败回执 errors[] 至少一条（命令级失败由 message 合成 `<error>：<message>`）。 */
          const applyJsonFail = (error, extra = {}) => {
            if (!json) return
            const errors = Array.isArray(extra.errors) && extra.errors.length > 0 ? extra.errors : [`${error}${extra.message ? `：${extra.message}` : ''}`]
            emitApplyJson({ ...applyJsonBase(), ...extra, errors, ok: false, error }, 1)
          }
          /** 结果面 → 回执 payload：result.error 优先，缺省从 errors[0] 的 `<code>：` 前缀派生（applyToTargetBranch 全路径已显式写 error，此处兜底）。 */
          const applyResultPayload = (result, extra = {}) => {
            const first = Array.isArray(result.errors) && result.errors[0] ? String(result.errors[0]) : ''
            const derived = /^[a-z_]+(?=[：:])/.exec(first)?.[0] || null
            const { warnings, ...rest } = result
            return { ...applyJsonBase(), ...rest, warnings: warnings || [], ok: !!result.ok, error: result.error || derived || (result.ok ? undefined : 'apply_failed'), ...extra }
          }
          /** --json 模式下把 apply 期间内部 console.log 进度输出改道 stderr（stdout 纯 JSON）。 */
          const withJsonStdoutGuard = async (fn) => {
            if (!json) return fn()
            const origLog = console.log
            console.log = (...a) => console.error(...a)
            try { return await fn() } finally { console.log = origLog }
          }
          if (!wtName) {
            applyJsonFail('invalid_argument', { flag: '<change-name>', message: '缺少 change-name' });
            console.error('❌ 用法: sillyspec worktree apply <change-name> [--check-only] [--base merge-base|baseline] [--merge] [--skip-overlap] [--stash-dirty] [--force] [--takeover] [--target-branch <branch>]');
            process.exit(1);
          }
          const checkOnly = args.includes('--check-only');
          const merge = args.includes('--merge');
          const skipOverlap = args.includes('--skip-overlap');
          const stashDirty = args.includes('--stash-dirty');
          const force = args.includes('--force'); // guard 相交预检显式解锁（task-02 / FR-03；人工 flag，自动路径永不带）
          const takeover = args.includes('--takeover'); // 所有权护栏显式强制接管（2026-09-14-change-ownership-guards task-02 / FR-01；人工 flag，自动路径永不带）
          // --target-branch（T2 2026-12-16-sillyspec-worktree-target-branch task-01 接线 / task-03 落地）：
          // 交付以 plumbing 落到集成分支 tip 之上（不切主仓 checkout、不写主仓 index/工作区）。
          // 接线中间态：applyWorktree.supportsTargetBranch 由 task-03 置 true；未落地前调用报错而非静默走主仓路径。
          let targetBranch = null;
          const tbIdx = args.indexOf('--target-branch');
          if (tbIdx !== -1) {
            const tbVal = args[tbIdx + 1];
            if (!tbVal || tbVal.startsWith('--')) {
              applyJsonFail('invalid_argument', { flag: '--target-branch', message: '--target-branch 参数缺失（应为 sillyspec/master/<parentId> 形态的分支名）' });
              console.error('❌ --target-branch 参数缺失（应为 sillyspec/master/<parentId> 形态的分支名）');
              process.exit(1);
            }
            targetBranch = tbVal;
          }

          // 解析 --repo / --expect-tip / --expect-round（repo 二元组与锁内前置条件；target-branch 路径透传）
          let repoKey = null;
          const repoIdx = args.indexOf('--repo');
          if (repoIdx !== -1) {
            const rv = args[repoIdx + 1];
            if (!rv || rv.startsWith('--')) { applyJsonFail('invalid_argument', { flag: '--repo', targetBranch, message: '--repo 缺少值' }); console.error('❌ --repo 缺少值'); process.exit(1); }
            repoKey = rv;
          }
          let expectTip = null;
          const etIdx = args.indexOf('--expect-tip');
          if (etIdx !== -1) {
            const ev = args[etIdx + 1];
            if (!ev || ev.startsWith('--')) { applyJsonFail('invalid_argument', { flag: '--expect-tip', targetBranch, message: '--expect-tip 缺少值' }); console.error('❌ --expect-tip 缺少值'); process.exit(1); }
            if (!/^[0-9a-f]{7,40}$/.test(String(ev))) { applyJsonFail('invalid_argument', { flag: '--expect-tip', targetBranch, message: `--expect-tip 形态非法（期望 7-40 位小写十六进制 SHA）：${ev}`, actual: String(ev) }); console.error(`❌ --expect-tip 形态非法（期望 7-40 位小写十六进制 SHA）：${ev}`); process.exit(1); }
            expectTip = ev;
          }
          let expectRound = null;
          const erIdx = args.indexOf('--expect-round');
          if (erIdx !== -1) {
            const ev = args[erIdx + 1];
            if (!ev || ev.startsWith('--')) { applyJsonFail('invalid_argument', { flag: '--expect-round', targetBranch, message: '--expect-round 缺少值' }); console.error('❌ --expect-round 缺少值'); process.exit(1); }
            if (!/^r([1-9]\d*)-[a-f0-9]{8}$/.test(String(ev))) { applyJsonFail('invalid_argument', { flag: '--expect-round', targetBranch, message: `--expect-round 形态非法（期望 rN-xxxxxxxx）：${ev}`, actual: String(ev) }); console.error(`❌ --expect-round 形态非法（期望 rN-xxxxxxxx）：${ev}`); process.exit(1); }
            expectRound = ev;
          }

          // 解析 --base 参数（默认 merge-base）
          let base = 'merge-base';
          const baseIdx = args.indexOf('--base');
          if (baseIdx !== -1) {
            const baseVal = args[baseIdx + 1];
            if (!baseVal || (!['merge-base', 'baseline'].includes(baseVal))) {
              applyJsonFail('invalid_argument', { flag: '--base', targetBranch, message: '--base 参数值非法，必须是 merge-base 或 baseline', actual: baseVal || null });
              console.error('❌ --base 参数值非法，必须是 merge-base 或 baseline');
              process.exit(1);
            }
            base = baseVal;
          }

          const { applyWorktree, withMainRepoLock } = await import('./worktree-apply.js');
          if (targetBranch && applyWorktree.supportsTargetBranch !== true) {
            applyJsonFail('target_branch_path_unavailable', { targetBranch, message: '--target-branch 路径尚未落地（applyWorktree 未声明 supportsTargetBranch）' });
            console.error('❌ --target-branch 路径尚未落地（applyWorktree 未声明 supportsTargetBranch）——拒绝静默走主仓 apply 路径');
            process.exit(1);
          }
          // W3 task-09：apply 链路构造 ctx（D-013），让 task-05 applyWorktree 按 ctx 区分主仓 A5 / 跨仓 no-op。
          // 跨仓 apply=no-op（G1 D-009）：校验 review.head 是跨仓真实 commit + 跳过 wm.cleanup。
          // ctx 构造 fail-closed（约束②）——跨仓配置错时 apply 必须阻断（走错仓=数据所有权事故），不降级。
          let _applyCtx = null;
          try {
            const { getOrCreateMultiRepoContext } = await import('./run/shared.js');
            _applyCtx = await getOrCreateMultiRepoContext({ cwd: dir, changeName: wtName, platformOpts: { specRoot: resolvePlatformSpecDir(dir, specDir) } });
          } catch (e) {
            applyJsonFail('multi_repo_context_failed', { targetBranch, message: `跨仓 MultiRepoContext 构造失败：${e.message}` });
            console.error(`❌ apply 失败：跨仓 MultiRepoContext 构造失败（${e.message}）`);
            process.exit(1);
          }
          // 主仓 apply 互斥锁（坑 main-apply-no-mutex）：真 apply（非 checkOnly）在锁内跑——
          // apply 链（rollback/merge/cleanup）直接改主仓工作区，两会话并发互踩会互相清文件。
          // 所有权护栏（2026-09-14-change-ownership-guards task-02 / FR-01）：锁内、实际 apply 前
          // 判归属——他人且活跃（活跃窗内）拒绝；--check-only 是只读路径不校验（铁律：只读命令不接）。
          // 拒绝时结构化错误已在护栏内打印，经哨兵返回值带出锁外统一 exit 1（不进结果展示分支）。
          let result;
          try {
            // target-branch 路径：锁与归属校验由 worktree-target-apply.js 在 applyWorktree 内自理（不在此套主仓 apply 锁/所有权护栏）
            await withJsonStdoutGuard(async () => {
            if (targetBranch) {
              result = await applyWorktree(wtName, { cwd: dir, checkOnly, merge, base, ctx: _applyCtx, skipOverlap, stashDirty, force, targetBranch, repoKey, expectTip, expectRound });
            } else {
              result = checkOnly
                ? applyWorktree(wtName, { cwd: dir, checkOnly, merge, base, ctx: _applyCtx, skipOverlap, stashDirty, force })
                : await withMainRepoLock(dir, wtName, 'apply', () => {
                  const _own = _guardChangeOwnership(wtName, { forced: takeover });
                  if (!_own.allowed) return { __ownershipDenied: true, __ownership: _own };
                  return applyWorktree(wtName, { cwd: dir, checkOnly, merge, base, ctx: _applyCtx, skipOverlap, stashDirty, force });
                });
            }
            });
          } catch (lockErr) {
            // 锁类失败按 LockError.code 精确枚举（r4 独立审查 P3-4：编程错误 invalid_lock_spec 归 apply_exception 呈用户，不让 P3 空转重试）
            const lockCode = String(lockErr && lockErr.code || '')
            const isLock = /^(lock_timeout|lock_acquire_failed|remote_lock_active|lock_recover_conflict|unknown_lock_holder|reclaim_guard_[a-z_]+)$/.test(lockCode)
            applyJsonFail(isLock ? 'apply_lock_failed' : 'apply_exception', { targetBranch, ...(lockCode ? { code: lockCode } : {}), message: lockErr && lockErr.message ? lockErr.message : String(lockErr) });
            console.error(`❌ ${lockErr.message}`);
            process.exit(1);
          }
          if (result && result.__ownershipDenied) {
            const o = result.__ownership || {};
            applyJsonFail('change_ownership_denied', { owner: o.owner || null, lastActive: o.lastActive || null, heartbeatMs: o.heartbeatMs ?? null, action: o.action || 'blocked-active-owner', message: `变更 ${wtName} 正被其他会话持有（owner: ${o.owner || '未知'}，最后活跃: ${o.lastActive || '未知'}）` });
            process.exit(1);
          }

          if (result.errors.length > 0) {
            // r4：--json 模式先输出结构化失败回执（error 机器码 + expected/actual/mismatches + conflicts + warnings + commit 等）再 exit 1
            applyJsonFail(result.error || /^[a-z_]+(?=[：:])/.exec(String(result.errors[0] || ''))?.[0] || 'apply_failed', {
              targetBranch, errors: result.errors, expected: result.expected, actual: result.actual, mismatches: result.mismatches,
              conflicts: result.conflicts || [], overlaps: result.overlaps || [], warnings: result.warnings || [], changedFiles: result.changedFiles || [],
              deletedFiles: result.deletedFiles || [], commit: result.commit, integrated: result.integrated ?? null, noop: result.noop, hint: result.hint, deliveryTarget: result.deliveryTarget || null,
              rescueCommands: result.rescueCommands ?? null,
            });
            console.error(`❌ 校验失败:`);
            for (const err of result.errors) {
              console.error(`   ${err}`);
            }
            if (result.rescueCommands) {
              console.error('');
              console.error(`🆘 Rescue commands (${result.rescueCommands.cpFileCount} safe / ${result.rescueCommands.excludedCount} excluded，旁路 git apply，cp 后需手动 sillyspec worktree cleanup ${wtName}):`);
              for (const c of result.rescueCommands.commands) console.error(`   ${c}`);
              for (const w of result.rescueCommands.warnings) console.error(`   ⚠️  ${w}`);
            }
            process.exit(1);
          }

          // target-branch 结果面（T2 task-03，契约 worktree-target-branch v1）：输出 integrated/commit/overlaps/conflicts，退出码按 ok
          if (targetBranch) {
            for (const w of result.warnings || []) console.warn(`⚠️  ${w}`);
            // r4 独立审查 P1-1：--json 模式 overlap 文本不得进 stdout（契约：stdout 单一 JSON；overlaps 已在 JSON 内）
            if (!json && (result.overlaps || []).length > 0) {
              console.log(`⚠️  overlap --against ${targetBranch}：${result.overlaps.length} 个文件与集成分支已交付面重叠（兄弟冲突地带）：`);
              for (const o of result.overlaps) console.log(`   ${o.path} ← ${(o.children || []).join('、')}`);
            }
            if (json) {
              emitApplyJson(applyResultPayload(result, { targetBranch }), result.ok ? 0 : 1);
            } else if (checkOnly) {
              if (result.ok) console.log(`✅ 检查通过（${(result.changedFiles || []).length} 个文件可落到 ${targetBranch}，未写盘）：`);
              for (const f of result.changedFiles || []) console.log(`   ${f}`);
            } else if (result.ok) {
              console.log(`✅ 已把 ${wtName} 交付落到集成分支 ${targetBranch}（commit ${String(result.commit).slice(0, 8)}；${(result.changedFiles || []).length} 个文件；integrated 轮次 ${result.integrated?.deliveryRoundId}）：`);
              for (const f of result.changedFiles || []) console.log(`   ${f}`);
              for (const f of result.deletedFiles || []) console.log(`   ${f}（删除）`);
              console.log(`   ℹ️  主仓工作区/暂存区零触碰；apply-manifest.json 已记 deliveryRoundId/deleted[]；master-branch.json integrated[] 已更新。worktree 保留（不清理）。`);
            }
            process.exit(result.ok ? 0 : 1);
          }

          if (json) emitApplyJson(applyResultPayload(result), result.ok ? 0 : 1); // r4：主仓路径 --json 成功/幂等回执
          if (result.alreadyApplied) {
            // FR-03：apply-manifest 判定已 apply（分支已删/tip 未前进）——幂等输出「无待 apply 面」。
            const why = result.alreadyAppliedReason === 'branch-deleted' ? '，分支已清理' : '';
            console.log(`📭 无待 apply 面（已 apply 于 ${result.appliedAt || '此前'}${why}）`);
            break;
          }

          if (result.changedFiles.length === 0) {
            console.log('📭 无变更需要应用');
            break;
          }

          if (checkOnly) {
            console.log(`✅ 检查通过 (${result.changedFiles.length} 个文件):`);
            for (const f of result.changedFiles) {
              console.log(`   ${f}`);
            }
          } else if (result.merged) {
            console.log(`✅ 已通过 git merge 应用变更（baseline 漂移降级，引入合并提交）${result.mergeSummary ? '：' + result.mergeSummary : ''}`);
          } else {
            console.log(`✅ 已应用 ${result.changedFiles.length} 个文件变更：`);
            for (const f of result.changedFiles) {
              console.log(`   ${f}`);
            }
            // 跨仓 worktree 回落报告（坑 cross-repo-no-worktree-isolation）：跨仓文件不进主仓
            // changedFiles（在其所属仓的 diff 里），单独列出防漏看
            if (Array.isArray(result.crossRepoApplied) && result.crossRepoApplied.length > 0) {
              for (const c of result.crossRepoApplied) {
                if (c.changedFiles.length > 0) {
                  console.log(`✅ 跨仓 repo ${c.repoKey} 已回落 ${c.changedFiles.length} 个文件变更（worktree 已清理，分支保留作 review 锚点）:`);
                  for (const f of c.changedFiles.slice(0, 20)) console.log(`   ${f}`);
                  if (c.changedFiles.length > 20) console.log(`   … 共 ${c.changedFiles.length} 个`);
                } else {
                  console.log(`ℹ️ 跨仓 repo ${c.repoKey} 无交付变更（worktree 已清理）`);
                }
              }
            }
            // filterDeliverableFiles 精细化排除（保留 .sillyspec/docs/，排 changes/+.runtime/+quicklog/ + meta.json）：
            // 模块文档（.sillyspec/docs/）= 交付物，会 auto-apply 到主工作区；变更文档/运行时/quicklog 不 apply。
            // 须告知 agent 哪些未落地，否则它期望这些文件落地却找不到（memory: worktree-apply-excludes-module-docs）。
            console.log(`   ℹ️  注：.sillyspec/changes、.sillyspec/.runtime、.sillyspec/quicklog 下的文件按规则不自动 apply（模块文档 .sillyspec/docs/ 会自动 apply），如需请手动从 worktree 分支或 dangling commit 取（git show sillyspec/${wtName}:<path>）。`);
            // 提交复用 pathspec（坑 apply-commit-pathspec-sweep）：主仓无关未提交文件易被目录级
            // git add 误扫——给精确清单，勿用 git add <目录>/ 全扫
            if (Array.isArray(result.commitPathspec) && result.commitPathspec.length > 0) {
              // 2026-12-04-cli-defect-fixes / FR-02：只给逐文件级命令——代提交通道（D-002）不收
              // --pathspec-from-file，目录级 pathspec 会误卷并行会话文件。完整清单文件仅供核对。
              const { renderExplicitCommitCommands } = await import('./commit-hint.js');
              const hint = renderExplicitCommitCommands(result.commitPathspec);
              console.log(`\n📌 提交时用本变更精确 pathspec（逐文件，勿目录级 add 误扫无关文件）：`);
              for (const line of hint.addLines) console.log(`   ${line}`);
              console.log(`   ${hint.commitLine}`);
              if (result.pathspecFile) {
                console.log(`   （完整清单 ${result.commitPathspec.length} 个文件已存 ${result.pathspecFile}，仅供核对；代提交通道不收 --pathspec-from-file）`);
              }
              // 他者暂存差集（坑 same-main-staging-pollution）：暂存区已有非本变更文件时，
              // 普通 git commit 会把它们一并扫入——提交前亮出来。pathspec 级 commit
              // （git commit -m <msg> -- <paths>）只提交指定路径、不动他者暂存，双出口都给。
              try {
                const { collectStagedArea } = await import('./commit-suggest.js');
                const stagedNow = collectStagedArea({ cwd: dir, ownFiles: result.commitPathspec });
                if (stagedNow.available && stagedNow.foreign.length > 0) {
                  console.warn(`\n⚠️  暂存区已有 ${stagedNow.foreign.length} 个非本变更文件（很可能为他者并行会话暂存，普通 git commit 会扫入）：`);
                  for (const f of stagedNow.foreign.slice(0, 10)) console.warn(`   - ${f}`);
                  if (stagedNow.foreign.length > 10) console.warn(`   … 共 ${stagedNow.foreign.length} 个`);
                  console.warn(`   推荐用 pathspec 级 commit（不动他者暂存）：${hint.commitLine}`);
                  console.warn(`   或先剔除：git restore --staged -- <文件>（工作区内容不丢，对方可重新 add）`);
                }
              } catch { /* 暂存区快照失败不影响 apply 结果展示 */ }
            }
          }
          if (result.warnings && result.warnings.length > 0) {
            for (const w of result.warnings) {
              console.log(`⚠️  ${w}`);
            }
          }
          break;
        }
        case 'assess': {
          if (!wtName) {
            console.error('❌ 用法: sillyspec worktree assess <change-name> [--json]');
            process.exit(1);
          }
          const { assessApplyRisk } = await import('./worktree-apply.js');
          const assessment = assessApplyRisk(wtName, { cwd: dir });
          // 交付路径分流（2026-12-18-master-worktree-delivery-routing task-05 / D-003@v1）：
          // ① lane 由 assessApplyRisk 内部单源判定并随 deliveryTarget 透出；自动 apply 只按 isAutoApplyLane(lane)
          //    （ordinary / bootstrap_direct）——绝不按 decision 枚举：受管子包预检通过 decision=SAFE 仍不写入。
          // ② integration_branch 且 ready：命令层（async 上下文）执行目标分支预检 applyToTargetBranch(checkOnly)
          //    ——只读不写 ref/账本；errors/conflicts → decision 升级 BLOCKED；warnings 并入；预检抛异常 → BLOCKED
          //    precheck_exception（fail-closed）；结果合并进 deliveryTarget.precheck。
          // ③ --json 模式只输出结构化结果不自动 apply（机器消费方拿 decision 自行决定）——与普通模式「SAFE/WARNING
          //    自动 apply」语义区分：预检/审计与正式写入分离。
          const { isAutoApplyLane } = await import('./worktree-delivery-routing.js');
          // 对抗审查返修（A gap3）：deliveryTarget 为 null（判定抛错）时按 reasons 前缀回退 defect，避免落入通用 blocked 建议 cleanup
          const assessLane = assessment.deliveryTarget?.lane ?? (/^managed_relation_defect/.test(String(assessment.reasons[0] || '')) ? 'defect' : 'ordinary');
          if (assessLane === 'integration_branch' && assessment.deliveryTarget?.precheckRequired && assessment.deliveryTarget?.targetBranch) {
            const dt = assessment.deliveryTarget;
            try {
              const { applyToTargetBranch } = await import('./worktree-target-apply.js');
              const pre = await applyToTargetBranch(wtName, { cwd: dir, checkOnly: true, targetBranch: dt.targetBranch.name, repoKey: dt.targetBranch.repo, expectTip: dt.targetBranch.tip, expectRound: dt.deliveryRoundId });
              const precheck = { ok: pre.ok === true, error: pre.error || null, errors: pre.errors || [], conflicts: pre.conflicts || [], warnings: pre.warnings || [], changedFiles: pre.changedFiles || [], deletedFiles: pre.deletedFiles || [] };
              assessment.deliveryTarget.precheck = precheck;
              if (!precheck.ok) {
                assessment.decision = 'BLOCKED';
                assessment.reasons.push(...(precheck.errors.length ? precheck.errors : [`${precheck.error || 'target_branch_precheck_failed'}：目标分支预检未通过`]));
              } else {
                assessment.decision = 'WARNING';
                assessment.warnings.push(...precheck.warnings);
                if (precheck.warnings.length === 0) assessment.decision = 'SAFE';
              }
            } catch (e) {
              assessment.decision = 'BLOCKED';
              assessment.deliveryTarget.precheck = { ok: false, error: 'precheck_exception', errors: [String(e && e.message ? e.message : e)], conflicts: [], warnings: [], changedFiles: [], deletedFiles: [] };
              assessment.reasons.push(`precheck_exception：目标分支预检执行失败（${e && e.message ? e.message : e}）——fail-closed，不自动 apply、不输出正式命令`);
            }
          }
          if (json) {
            // 只读结构化输出（不自动 apply）：P3/平台按 decision 与 deliveryTarget 自行决定下一步
            console.log(JSON.stringify({ command: 'assess', changeName: wtName, decision: assessment.decision, changedFiles: assessment.changedFiles, stats: assessment.stats, reasons: assessment.reasons, warnings: assessment.warnings, rescueCommands: assessment.rescueCommands || null, deliveryTarget: assessment.deliveryTarget || null, scale: assessment.scale || null, autoApplied: false }, null, 2));
            if (assessment.decision === 'BLOCKED') process.exit(1);
            break;
          }

          // W3 task-09：assess 自动 apply 路径构造 ctx（D-013），自动 apply 时透传给 applyWorktree。
          // 构造 fail-closed（跨仓配置错阻断，与显式 apply case 同语义）。
          const autoApplyAllowed = isAutoApplyLane({ lane: assessLane }) && (assessment.decision === 'SAFE' || assessment.decision === 'WARNING');
          let _assessCtx = null;
          if (autoApplyAllowed) {
            try {
              const { getOrCreateMultiRepoContext } = await import('./run/shared.js');
              _assessCtx = await getOrCreateMultiRepoContext({ cwd: dir, changeName: wtName, platformOpts: { specRoot: resolvePlatformSpecDir(dir, specDir) } });
            } catch (e) {
              console.error(`❌ assess 自动 apply 失败：跨仓 MultiRepoContext 构造失败（${e.message}）`);
              process.exit(1);
            }
          }
          const SEPARATOR = '─'.repeat(32);
          console.log('Worktree Apply Decision');
          console.log(SEPARATOR);
          const decisionIcon = assessment.decision === 'SAFE' ? '✅' : assessment.decision === 'WARNING' ? '⚠️ ' : '🚫';
          console.log(`Decision:    ${decisionIcon} ${assessment.decision}`);
          if (assessment.deliveryTarget && assessLane !== 'ordinary') {
            const dt = assessment.deliveryTarget;
            console.log(`Delivery:    ${dt.lane}${dt.childId ? ` (${dt.childId}` + (dt.parentId ? ` → ${dt.parentId}` : '') + ')' : ''}${dt.targetBranch ? ` → ${dt.targetBranch.name} [${dt.targetBranch.repo}]` : ''}${dt.roundState ? ` round=${dt.roundState}:${dt.deliveryRoundId || '无'}` : ''}`);
          }
          console.log(`Changed files: ${assessment.changedFiles.length}`);
          if (assessment.stats.additions > 0 || assessment.stats.deletions > 0) {
            console.log(`Additions:   +${assessment.stats.additions}  Deletions: -${assessment.stats.deletions}`);
          }
          if (assessment.scale) {
            const sc = assessment.scale; const ln = (b) => (b ? `${b.files} 文件/+${b.additions}/-${b.deletions}` : '-');
            console.log(`Scale:       ${sc.files} 文件 +${sc.additions}/-${sc.deletions}｜测试 ${ln(sc.test)}｜生成物 ${ln(sc.generated)}｜其他 ${ln(sc.other)}｜未分类 ${ln(sc.unclassified)}｜依据 ${sc.sources.join('+') || 'none'}`);
          }

          if (assessment.reasons.length > 0) {
            console.log('');
            console.log('Blocked reasons:');
            for (const r of assessment.reasons) r.split('\n').forEach(l => console.log(`   ${l}`));
          }
          if (assessment.warnings.length > 0) {
            console.log('');
            console.log('Warnings:');
            for (const w of assessment.warnings) console.log(`   ⚠️  ${w}`);
          }

          if (assessment.rescueCommands) {
            console.log('');
            console.log(`🆘 Rescue commands (${assessment.rescueCommands.cpFileCount} safe / ${assessment.rescueCommands.excludedCount} excluded，旁路 git apply，cp 后需手动 sillyspec worktree cleanup ${wtName}):`);
            for (const c of assessment.rescueCommands.commands) console.log(`   ${c}`);
            for (const w of assessment.rescueCommands.warnings) console.log(`   ⚠️  ${w}`);
          }
          console.log('');
          if (assessLane === 'integration_branch') {
            // 受管子包：只预检不写入（预检已在上方执行并合并）
            const dt = assessment.deliveryTarget;
            if (dt.precheck) {
              console.log(`Precheck:    ${dt.precheck.ok ? '✅ 通过（只读，未写入）' : '🚫 未通过'}`);
              for (const c of dt.precheck.conflicts || []) console.log(`   冲突: ${c}`);
              for (const w of dt.precheck.warnings || []) console.log(`   ⚠️  ${w}`);
            }
            console.log('Action: target-branch precheck（只读，不写入）');
            if (dt.precheckCommand) console.log(`   → 预检: sillyspec ${dt.precheckCommand.join(' ')}`);
            if (dt.formalCommand && dt.precheck?.ok) console.log(`   → 正式交付（需轮次已签发；写入集成分支与 integrated[]）: sillyspec ${dt.formalCommand.join(' ')}`);
            if (dt.alreadyIntegrated) console.log('   → 已集成：后续走父包 sync-main / merge-to-main；工作树可回收');
            if (!dt.readyForApply && !dt.alreadyIntegrated) console.log('   → 轮次未就绪：先完成 run execute --done 由父包签发 deliveryRoundId；禁止 apply 与 cleanup');
            console.log('   → 丢弃/清理：受管子包未集成前禁止 cleanup（显式人工决策用 cleanup --force 并留痕）');
          } else if (autoApplyAllowed) {
            console.log('Action: auto-applying...');
            const { applyWorktree, withMainRepoLock } = await import('./worktree-apply.js');
            // 主仓互斥锁（与手动 apply 同款）：自动 apply 同样改主仓工作区，必须互斥。
            // 所有权护栏（2026-09-14-change-ownership-guards task-02 / FR-01）：assess 自动 apply
            // 是护栏①最可能的旁路（SAFE/WARNING 即自动改主仓+链内 cleanup）——锁内、实际动作前
            // 判归属。自动路径永不带 --takeover；他人活跃 change 拒绝 = 跳过自动落盘 + warning
            // 不抛错（同 overlapSkipped 软跳语义：无人值守不越权也不阻断审计流）。
            let applyResult;
            try {
              applyResult = await withMainRepoLock(dir, wtName, 'assess-auto-apply', () => {
                if (!_guardChangeOwnership(wtName, { soft: true }).allowed) return { ownershipSkipped: true };
                return applyWorktree(wtName, { cwd: dir, ctx: _assessCtx, autoApply: true });
              });
            } catch (lockErr) {
              console.error(`❌ 自动 apply 未执行：${lockErr.message}`);
              break;
            }
            if (applyResult.ownershipSkipped) {
              // 所有权拒绝（结构化 warning 已在护栏内打印）：跳过自动落盘，指引人工显式接管
              console.log('   → 确认对方会话已放弃：人工评估后显式接管 sillyspec worktree apply ' + wtName + ' --takeover（或等对方收尾后重跑 assess）');
            } else if (applyResult.overlapSkipped) {
              // guard 相交软跳过（task-02 / FR-03）：无人值守不越权也不阻断审计流——不落盘，亮 warning 指引人工评估
              for (const w of applyResult.warnings || []) console.log(`⚠️  ${w}`);
              console.log('   → 人工评估后显式 apply: sillyspec worktree apply ' + wtName + '（确认与活跃 quick 会话无冲突；或等对方 --done 后重跑 assess）');
            } else if (applyResult.errors.length > 0) {
              console.error('❌ apply 失败:', applyResult.errors.join('; '));
            } else {
              console.log(`✅ 已自动应用 ${applyResult.changedFiles.length} 个文件变更：`);
              for (const f of applyResult.changedFiles) console.log(`   ${f}`);
              console.log(`   ℹ️  注：.sillyspec/changes、.sillyspec/.runtime、.sillyspec/quicklog 下的文件按规则不自动 apply（模块文档 .sillyspec/docs/ 会自动 apply），如需请手动从分支取（git show sillyspec/${wtName}:<path>）。`);
            }
          } else if (assessLane === 'defect') {
            console.log('Action: blocked（归属/目标账本异常）');
            console.log(`   → ${assessment.deliveryTarget?.next || '人工核实 master-ownership.json 与父包 master.json / master-repos.json / master-branch.json'}`);
            console.log('   → 禁止 apply 与 cleanup（修复账本后重跑 assess）');
          } else {
            console.log('Action: blocked');
            console.log('   → 检查变更: sillyspec worktree diff ' + wtName);
            console.log('   → 丢弃变更: sillyspec worktree cleanup ' + wtName);
            console.log('   → baseline 漂移降级: sillyspec worktree apply ' + wtName + ' --merge');
          }
          break;
        }
        case 'sync-base': {
          // T2 2026-12-16-sillyspec-worktree-target-branch task-01 接线 / task-05 落地（D-006@v1 / 父包 D-026@v1）：
          // 下游子包树内 merge 集成分支 → 冲突 fail-closed 保留现场 → 成功 set-base + syncedFrom（codeAvailable 事实）。
          // 接线中间态：WorktreeManager.syncBase 由 task-05 落地；未落地前调用报错（不计缺陷）。
          if (!wtName) {
            console.error('❌ 用法: sillyspec worktree sync-base <change-name> --from sillyspec/master/<parentId>');
            process.exit(1);
          }
          const fromIdx = filteredArgs.indexOf('--from');
          const fromBranch = fromIdx !== -1 ? filteredArgs[fromIdx + 1] : null;
          if (!fromBranch || String(fromBranch).startsWith('--')) {
            console.error('❌ --from <branch> 必填（集成分支 sillyspec/master/<parentId>）');
            process.exit(1);
          }
          let sbRepoKey = null;
          const sbRepoIdx = filteredArgs.indexOf('--repo');
          if (sbRepoIdx !== -1) {
            const rv = filteredArgs[sbRepoIdx + 1];
            if (!rv || String(rv).startsWith('--')) { console.error('❌ --repo 缺少值'); process.exit(1); }
            sbRepoKey = rv;
          }
          let sbExpectTip = null;
          const sbEtIdx = filteredArgs.indexOf('--expect-tip');
          if (sbEtIdx !== -1) {
            const ev = filteredArgs[sbEtIdx + 1];
            if (!ev || String(ev).startsWith('--')) { console.error('❌ --expect-tip 缺少值'); process.exit(1); }
            if (!/^[0-9a-f]{7,40}$/.test(String(ev))) { console.error(`❌ --expect-tip 形态非法（期望 7-40 位小写十六进制 SHA）：${ev}`); process.exit(1); }
            sbExpectTip = ev;
          }
          if (typeof wm.syncBase !== 'function') {
            console.error('❌ sync-base 尚未落地（WorktreeManager.syncBase 不可用）');
            process.exit(1);
          }
          let syncRes;
          try {
            const _sbSync = (await import('./progress.js')).resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
            const { withMainRepoLock } = await import('./worktree-apply.js');
            const sbParent = String(fromBranch).slice('sillyspec/master/'.length).split('/')[0] || wtName;
            syncRes = await withMainRepoLock(dir, sbParent, 'worktree-sync-base', () => wm.syncBase(wtName, { from: fromBranch, specBase: _sbSync, repoKey: sbRepoKey, expectTip: sbExpectTip }));
          } catch (e) {
            if (json) {
              console.log(JSON.stringify({
                ok: false, merged: false, conflicts: [], code: e && e.code ? e.code : 'sync_base_failed',
                error: e && e.message ? e.message : String(e),
                ...(e && e.expected !== undefined ? { expected: e.expected, actual: e.actual } : {}),
              }, null, 2));
            } else console.error(`❌ sync-base 失败：${e.message}`);
            process.exit(1);
          }
          if (json) {
            console.log(JSON.stringify(syncRes, null, 2));
          } else if (syncRes.merged) {
            console.log(`✅ ${wtName} 基线已刷新：${fromBranch} → ${String(syncRes.syncedFrom?.tip || '').slice(0, 8)}（codeAvailable=${syncRes.codeAvailable === true}）`);
          } else {
            console.error('❌ sync-base 冲突，现场已保留（未自动 abort）：');
            for (const c of syncRes.conflicts || []) console.error(`   ${c}`);
            console.error('   处置：进 worktree 手动解决后 git add + git commit，或 git merge --abort 回到同步前');
          }
          process.exit(syncRes.merged ? 0 : 1);
          break;
        }
        case 'meta': {
          if (!wtName) {
            console.error('❌ 用法: sillyspec worktree meta <change-name> [--set-base <rev> --reason <理由> [--operator <操作者>] | --set-evidence-base <rev> --reason <理由> [--operator <操作者>]]');
            process.exit(1);
          }
          // --set-base / --set-evidence-base：显式改写基线锚点 / 证据起点（task-02 /
          // 2026-12-28-mm-t3-worktree-evidence：--reason 必填、--operator 可选、两参数互斥）
          const sbIdx = filteredArgs.indexOf('--set-base');
          const ebIdx = filteredArgs.indexOf('--set-evidence-base');
          const flagVal = (flag) => {
            const i = filteredArgs.indexOf(flag);
            if (i === -1) return null;
            const v = filteredArgs[i + 1];
            return (v === undefined || String(v).startsWith('--')) ? '' : String(v);
          };
          if (sbIdx !== -1 && ebIdx !== -1) {
            console.error('❌ --set-base 与 --set-evidence-base 互斥，只能二选一');
            process.exit(1);
          }
          if (sbIdx !== -1 || ebIdx !== -1) {
            const isEvidence = ebIdx !== -1;
            const flag = isEvidence ? '--set-evidence-base' : '--set-base';
            const rev = filteredArgs[(isEvidence ? ebIdx : sbIdx) + 1];
            if (!rev || String(rev).startsWith('-')) {
              console.error(`❌ 用法: sillyspec worktree meta <change-name> ${flag} <rev> --reason "<理由>" [--operator <操作者>]（rev 建议=首个实现提交的父提交）`);
              process.exit(1);
            }
            const scReason = flagVal('--reason');
            if (!scReason) {
              console.error(`❌ ${flag} 需要 --reason <理由>（必填，落审计留痕）`);
              console.error(`   用法: sillyspec worktree meta ${wtName} ${flag} ${rev} --reason "<理由>" [--operator <操作者>]`);
              process.exit(1);
            }
            const scOperator = flagVal('--operator') || undefined;
            try {
              if (isEvidence) {
                const r = await wm.setEvidenceBase(wtName, rev, { reason: scReason, operator: scOperator });
                console.log(`✅ 证据起点已设置: ${String(r.previousEvidenceBase || '(空)').slice(0, 10)} → ${String(r.evidenceBase).slice(0, 10)}`);
                console.log(`   备份: ${r.backupPath}`);
                console.log(`   审计: ${r.auditPath}`);
                console.log(`   只写 meta.evidenceBase/evidenceBaseAudit；baseHash/actualBaseHash/baselineCommit 未动；仅白名单证据消费者（verify-postcheck）授权读取`);
              } else {
                const r = await wm.setBase(wtName, rev, { reason: scReason, operator: scOperator });
                console.log(`✅ 基线已改写: ${String(r.previousBaseHash).slice(0, 10) || '(空)'} → ${r.baseHash.slice(0, 10)}`);
                console.log(`   备份: ${r.backupPath}`);
                console.log(`   审计: ${r.auditPath}`);
                console.log(`   baseHash 与 actualBaseHash 已同步更新；evidence/diff/gate 窗口自此以新基线计算`);
              }
            } catch (e) {
              console.error(`❌ ${flag} 失败：${e.message}`);
              process.exit(1);
            }
            break;
          }
          const meta = wm.getMeta(wtName);
          if (!meta) {
            console.error(`❌ 未找到 worktree meta: ${wtName}（可能未创建或已被清理）`);
            process.exit(1);
          }
          console.log(`change:       ${wtName}`);
          console.log(`worktreePath: ${meta.worktreePath || '(未设置)'}`);
          console.log(`branch:       ${meta.branch || '(未设置)'}`);
          console.log(`mode:         ${meta.mode || '(未设置)'}`);
          if (meta.baseBranch) console.log(`baseBranch:   ${meta.baseBranch}`);
          if (meta.baseHash) console.log(`baseHash:     ${String(meta.baseHash).slice(0, 8)}`);
          console.log('');
          console.log('JSON:');
          console.log(JSON.stringify(meta, null, 2));
          break;
        }
        case 'diff': {
          if (!wtName) {
            console.error('❌ 用法: sillyspec worktree diff <change-name> [--base <commit>]');
            process.exit(1);
          }
          const meta = wm.getMeta(wtName);
          if (!meta) {
            console.error(`❌ 未找到 worktree meta: ${wtName}（可能未创建或已被清理）`);
            process.exit(1);
          }
          if (!meta.worktreePath || !existsSync(meta.worktreePath)) {
            console.error(`❌ worktree 目录不存在: ${meta.worktreePath || '(未设置)'}（可能已被清理，可跑 sillyspec worktree doctor）`);
            process.exit(1);
          }
          // base 优先级：显式 --base > meta.baseHash（create 时锚的主仓 HEAD）> 当前 HEAD。
          // diff 比较 worktree 工作区（含未提交）vs base，与 _changesAlreadyOnMain 同口径。
          const baseIdx = filteredArgs.indexOf('--base');
          const explicitBase = baseIdx >= 0 ? filteredArgs[baseIdx + 1] : null;
          const base = explicitBase || meta.baseHash || 'HEAD';
          let out = '';
          try {
            // base 作为独立 argv 元素传入，不经 shell 拆词/注入；worktreePath 经 cwd，不插值。
            // trim:false 保留 git diff 原始输出（含尾换行）供 stdout.write；空检查靠临时 .trim()。
            // timeout 30s：diff 属潜在长操作（对齐 design R3 与 verify-postcheck 口径）。
            out = git(meta.worktreePath, ['--no-pager', 'diff', '--no-renames', base], { trim: false, timeout: 30000 });
          } catch (e) {
            console.error(`❌ git diff 失败（base=${String(base).slice(0, 8)}）: ${e.message}`);
            process.exit(1);
          }
          if (!out.trim()) {
            console.log(`（无变更：worktree 工作区与 base ${String(base).slice(0, 8)} 一致）`);
          } else {
            process.stdout.write(out);
          }
          break;
        }
        case 'list': {
          const items = wm.list();
          if (items.length === 0) {
            console.log('📭 无活跃 worktree');
            break;
          }
          // 计算列宽
          const maxName = Math.max('Change Name'.length, ...items.map(i => i.changeName.length));
          const maxBranch = Math.max('Branch'.length, ...items.map(i => i.branch.length));
          const header = `  ${'Change Name'.padEnd(maxName)}  ${'Branch'.padEnd(maxBranch)}  Created`;
          const sep = `  ${'─'.repeat(maxName)}  ${'─'.repeat(maxBranch)}  ${'─'.repeat(19)}`;
          console.log(header);
          console.log(sep);
          for (const item of items) {
            const created = item.createdAt ? item.createdAt.replace('T', ' ').replace('Z', '').slice(0, 19) : '-';
            console.log(`  ${item.changeName.padEnd(maxName)}  ${item.branch.padEnd(maxBranch)}  ${created}`);
          }
          break;
        }
        case 'cleanup': {
          if (!wtName) {
            console.error('❌ 用法: sillyspec worktree cleanup <change-name> [--force] [--takeover]');
            process.exit(1);
          }
          const forceFlag = args.includes('--force');
          const takeover = args.includes('--takeover'); // 所有权护栏显式强制接管（task-02 / FR-01）
          try {
            // 主仓互斥锁（坑 main-repo-no-mutex 二批）：cleanup 删 worktree 注册表/分支/目录，
            // 与并行会话的 apply/cleanup 互踩会互相清——与其他写主仓操作共用一把 main-repo.lock。
            // 所有权护栏（2026-09-14-change-ownership-guards task-02 / FR-01）：锁内、实际清理前
            // 判归属——他人且活跃拒绝（结构化错误在护栏内打印，哨兵带出统一 exit 1，跨仓清理
            // 同步跳过）；--takeover 显式强制接管放行。
            const { withMainRepoLock } = await import('./worktree-apply.js');
            const result = await withMainRepoLock(dir, wtName, 'worktree-cleanup', () => {
              if (!_guardChangeOwnership(wtName, { forced: takeover }).allowed) return { __ownershipDenied: true };
              return wm.cleanup(wtName, { force: forceFlag });
            });
            if (result && result.__ownershipDenied) {
              try {
                const { block } = await import('./cli-result.js');
                await block({ command: 'worktree cleanup', change: wtName, stage: 'worktree', reasonCode: 'ownership_invalid', reason: `变更 ${wtName} 正被其他会话持有——cleanup 拒绝（加 --takeover 显式接管）`, missing: ['--takeover 显式强制接管（重写 owner 并留痕）', '或等对方会话收尾后重试'] }, { json: false });
              } catch { /* 尾块失败不改变退出码 */ }
              process.exit(1);
            }
            // 跨仓 worktree（坑 cross-repo-no-worktree-isolation）：与主仓同锁清理——跨仓 worktree
            // 注册在各跨仓仓 .git 内，但目录/meta 在主仓 .sillyspec 运行时区，同样怕并发互踩
            const { cleanupCrossWorktrees } = await import('./worktree-cross.js');
            const crossResult = cleanupCrossWorktrees({ cwd: dir, changeName: wtName, specBase: resolvePlatformSpecDir(dir, specDir), force: forceFlag });
            for (const cr of crossResult.results) {
              if (cr.result === 'cleaned') {
                console.log(`✅ 跨仓 worktree 已清理: repo=${cr.repoKey}（${(cr.details || []).filter(d => d.startsWith('分支')).join('；') || '详情见上'}）`);
              } else if (cr.result === 'partial') {
                console.error(`🚫 跨仓 repo=${cr.repoKey} 清理受阻：${(cr.details || []).join('; ')}`);
                for (const r of cr.residual || []) console.error(`   残留: ${r}`);
              }
            }
            if (result.result === 'cleaned' || result.result === 'force-cleaned') {
              console.log(`✅ worktree 已清理: ${wtName} (mode: ${result.mode})`);
              if (result.details?.length > 0) {
                for (const d of result.details) {
                  if (d.startsWith('⚠️')) console.log(`   ${d}`);
                }
              }
            } else if (result.result === 'skipped') {
              console.log(`⏭️  worktree 跳过清理: ${wtName} (mode: ${result.mode})`);
              // ql-20260915-003 修复②（坑 cleanup-meta-fallback，2026-09-15 实证「mode: null
              // 跳过清理」但 worktree 实际创建过）：早退跳过（meta/目录/git 注册三路探针全未
              // 命中）时，误导性的「in-place 模式」文案升级为诊断式——列三路探针路径 + meta
              // 丢失可能原因 + doctor 指引。probePaths 由 cleanup 兜底探测带回。
              if (Array.isArray(result.probePaths) && result.probePaths.length > 0) {
                for (const p of result.probePaths) console.log(`   探针: ${p}`);
                console.log(`   meta 丢失可能原因：apply/cleanup 后随目录删除、并行会话已清理、cwd/specDir 漂移。可用 sillyspec worktree doctor 检查 git 注册与分支残留。`);
              } else {
                console.log(`   原因: in-place 模式没有隔离目录需要清理`);
              }
            } else if (result.result === 'blocked') {
              console.error(`🚫 拒绝清理：有未落主仓交付变更，请先 sillyspec worktree apply ${wtName} 或 --force`);
              try {
                // 结构化七段尾块（2026-12-24-agent-blackbox-contract task-06 / FR-02）：managed vs uncommitted 分码
                const { block } = await import('./cli-result.js');
                const detailsNow = Array.isArray(result.details) ? result.details : [];
                const managed = detailsNow.some((d) => String(d).includes('managed child not integrated'));
                await block({ command: 'worktree cleanup', change: wtName, stage: 'worktree', reasonCode: managed ? 'admission_blocked' : 'dirty_gap', reason: managed ? 'worktree cleanup 拒绝：受管子包未集成（显式人工决策用 cleanup --force，会留痕 warning）' : 'worktree cleanup 拒绝：有未落主仓交付变更（清理即蒸发）', missing: managed ? ['先完成 execute 交付并把子包集成到集成分支', '或显式 cleanup --force（用户决策，会留痕 warning）'] : [`先落地 sillyspec worktree apply ${wtName} 或 commit 到分支`, '或显式 --force 强制清理'], requiresUser: managed }, { json: false });
              } catch { /* 尾块失败不改变退出码 */ }
            } else if (result.result === 'partial') {
              // 坑 ghost-dir-junction-pierce：partial 残留此前落进 else 打成「未找到」，用户误以为
              // 干净、人工 rm -rf 穿透 junction——必须明示残留 + 安全清理指引
              console.warn(`⚠️ 部分清理（残留：${(result.residual || []).join('; ') || 'worktree 目录'}）`);
              console.warn(`   Windows 手动清理勿 rm -rf（穿透 node_modules junction 删主仓依赖）：先 cmd /c rmdir "<worktree>\\node_modules" 解链再删，或 sillyspec worktree doctor --fix`);
            } else {
              console.log(`ℹ️  worktree 未找到: ${wtName}`);
            }
          } catch (e) {
            console.error(`❌ ${e.message}`);
            process.exit(1);
          }
          break;
        }
        case 'doctor': {
          const fixFlag = args.includes('--fix');
          const doctorJson = args.includes('--json');
          const staleIdx = args.indexOf('--stale-hours');
          const staleHours = staleIdx !== -1 && args[staleIdx + 1] ? parseInt(args[staleIdx + 1], 10) : 24;
          const changeIdx = args.indexOf('--change');
          const changeName = changeIdx !== -1 && args[changeIdx + 1] && !String(args[changeIdx + 1]).startsWith("--") ? args[changeIdx + 1] : null;
          const diag = await wm.doctor({ fix: fixFlag, staleHours, changeName });
          if (doctorJson) {
            process.stdout.write(JSON.stringify({ issues: diag.issues, fixed: diag.fixed, unfixable: diag.unfixable }, null, 2) + '\n');
          } else if (diag.issues.length === 0) {
            console.log('✅ worktree 健康检查通过，无异常');
          } else {
            console.log(`🔍 发现 ${diag.issues.length} 个问题：\n`);
            for (const issue of diag.issues) {
              const icon = issue.fixable ? '⚠️' : '❌';
              console.log(`  ${icon} [${issue.type}] ${issue.name}: ${issue.detail}`);
            }
            if (fixFlag) {
              console.log(`\n🔧 修复完成：`);
              for (const f of diag.fixed) console.log(`  ✅ ${f}`);
              if (diag.unfixable.length > 0) {
                for (const u of diag.unfixable) console.log(`  ❌ ${u}`);
              }
              if (diag.fixed.length === 0 && diag.unfixable.length === 0) {
                console.log('  无需修复');
              }
            } else {
              console.log(`\n💡 运行 sillyspec worktree doctor --fix 自动修复`);
            }
          }
          // T2 task-06（R10-i-T2）：--fix 非交互退出码稳定——0=修复成功/无问题，非 0=存在未修复问题（编排层可判定）
          if (fixFlag && Array.isArray(diag.unfixable) && diag.unfixable.length > 0) process.exitCode = 1;
          break;
        }
        case 'deps': {
          // deps 状态显式覆写（坑 deps-gate-offline-fragile，2026-10-12 实证：离线环境
          // npm ci 必败 + lockfile 本地改动致链接快路径失效，agent 被迫手改 meta.json 绕过
          // ——未定义行为且零留痕。本命令把绕过通道 CLI 化：--set 显式值 + --reason 强制
          // 留痕（写 depsOverrideNote / depsOverrideAt），审计面可对账。合法值收敛工具
          // 认知集（n/a/linked/installed/failed）。
          const setIdx = filteredArgs.indexOf('--set')
          const setVal = setIdx !== -1 && filteredArgs[setIdx + 1] && !String(filteredArgs[setIdx + 1]).startsWith('--') ? String(filteredArgs[setIdx + 1]).trim() : null
          const rIdx = filteredArgs.indexOf('--reason')
          const reason = rIdx !== -1 && filteredArgs[rIdx + 1] ? String(filteredArgs[rIdx + 1]).trim() : null
          if (!wtName || !setVal || !reason) {
            console.error('用法: sillyspec worktree deps --change <变更名> --set <n/a|linked|installed|failed> --reason "<事实依据——必填留痕>"')
            console.error('   离线/内网环境供给链失败时的显式覆写通道（写 meta.json + 覆写留痕）；先确认 node_modules 确实可用再 set linked')
            process.exit(2)
          }
          if (!['n/a', 'linked', 'installed', 'failed'].includes(setVal)) {
            console.error(`❌ --set 值非法 "${setVal}"（合法：n/a | linked | installed | failed）`)
            process.exit(2)
          }
          try {
            const specBaseWd = resolvePlatformSpecDir(dir, specDir)
            const wtBase = join(specBaseWd, '.runtime', 'worktrees')
            const wtDir = join(wtBase, wtName)
            const metaPath = join(wtDir, 'meta.json')
            // 跨仓 worktree：主 specBase 下无实体时扫各注册仓（简化：本命令聚焦主仓 worktree，
            // 跨仓路径用 --spec-dir 指到对应 specBase；两形态 meta.json 同款）
            if (!existsSync(metaPath)) {
              console.error(`❌ 找不到 worktree meta：${metaPath}`)
              console.error('   跨仓 worktree 用 --spec-dir 指向其 specBase 后重跑；变更名核对 sillyspec worktree list')
              process.exit(1)
            }
            const meta = JSON.parse(String(readFileSync(metaPath, 'utf8')).replace(/^\uFEFF/, ''))
            const prev = meta.depsStatus
            meta.depsStatus = setVal
            meta.depsOverrideNote = `手工覆写: ${reason}（前值 ${prev ?? 'null'}）`
            meta.depsOverrideAt = new Date().toISOString()
            const { writeAtomicSync } = await import('./fs-atomic.js')
            writeAtomicSync(metaPath, JSON.stringify(meta, null, 2) + '\n')
            console.log(`✅ deps 状态已覆写：${wtName} depsStatus ${prev ?? 'null'} → ${setVal}`)
            console.log(`   留痕：${meta.depsOverrideNote}`)
            console.log('   verify/archive 对账时以 depsOverrideNote 为审计锚——事实依据不实属未定义行为')
          } catch (e) {
            console.error(`❌ 覆写失败: ${e.message}`)
            process.exit(1)
          }
          break;
        }
        default:
          console.error(`❌ 未知子命令: worktree ${wtSubCmd}`);
          console.log('   运行 sillyspec worktree --help 查看帮助');
          process.exit(1);
      }
      break;
    }
    case 'agent-log': {
      // 本地 agent 会话日志路径查询/探测（平台会话解析入口）：读 <runtimeRoot>/agent-session-log.json
      //（run 命令在 agent 环境内自动登记），--detect 现场探测不落盘。协议见 docs/platform-agent-log-protocol.md。
      const { cmdAgentLog } = await import('./agent-session-log.js');
      await cmdAgentLog(filteredArgs.slice(1), { json, cwd: dir, specDir });
      break;
    }
    case 'diagnose': {
      // 会话取证（2026-10-15-session-forensics）：只读装配证据包六面（flow 态/会话日志/摩擦账本/
      // verify-runs/评审轮次/任务书）+ 取证任务书（path:line 铁律，唯一可写产物 diagnosis-report.md
      // 由执行任务书的 agent 产出）。零状态写入，不进 run 状态机——诊断是随时可调用的查询动作。
      const { cmdForensics } = await import('./forensics.js');
      await cmdForensics(filteredArgs.slice(1), { json, cwd: dir, specDir });
      break;
    }
    case 'patch-reanchor': {
      // 收口留痕锚点回写（2026-10-12-close-trace-freeze-integrity FR-03）：worktree 内收口的
      // change-patch.json 记 worktree 本地 SHA，apply 重放回主仓后悬空——按提交主题归属推导
      // 主仓锚点区间回写 + change.patch 重冻结（幂等；doctor 检出悬空时指路本命令）。
      const prChangeIdx = filteredArgs.indexOf('--change');
      const prChange = prChangeIdx >= 0 && filteredArgs[prChangeIdx + 1] && !String(filteredArgs[prChangeIdx + 1]).startsWith('--') ? filteredArgs[prChangeIdx + 1] : null;
      if (!prChange) {
        console.error('用法: sillyspec patch-reanchor --change <名> [--spec-dir <路径>] [--json]');
        process.exit(2);
      }
      const specRootPr = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const { locateChangeDir, reAnchorChangePatch } = await import('./patch-reanchor.js');
      const changeDirPr = locateChangeDir(specRootPr, prChange);
      if (!changeDirPr) {
        console.error(`❌ 变更目录未找到（活跃区与归档区均无）：${prChange}`);
        process.exit(1);
      }
      const r = reAnchorChangePatch({ projectRoot: dir, changeDir: changeDirPr, changeName: prChange });
      if (!r.ok) {
        console.error(`❌ 锚点回写未执行：${r.reason}`);
        process.exit(1);
      }
      if (json) {
        console.log(JSON.stringify({ schema_version: 1, change: prChange, noop: r.noop === true, baseline: r.baseline || null, head: r.head || null, rewritten: r.rewritten || [] }, null, 2));
      } else if (r.noop) {
        console.log(`✅ 锚点已可解析，无需回写（幂等 no-op）：${prChange}`);
      } else {
        console.log(`📦 锚点已回写主仓：${prChange}`);
        console.log(`   baseline → ${r.baseline.slice(0, 10)}（原 worktree 锚留档 worktreeBaseline）`);
        console.log(`   head     → ${r.head.slice(0, 10)}（原 worktree 锚留档 worktreeHead）`);
        console.log(`   change.patch 已按主仓区间重冻结，patchSha256 重锚（${(r.rewritten || []).join('、')}）`);
      }
      break;
    }
    case 'handoff': {
      // 阶段跑者瘦会话交接块（P1-5 v1，2026-09-20 对撞实验驱动）：打印下一阶段新会话
      // 启动块（保持 SILLYSPEC_SESSION_ID）+ 状态摘要。纯只读。CLI prompt 自足——
      // 新会话零背景可续跑，主会话按阶段收尾省肥上下文重发税。
      const hoChangeIdx = filteredArgs.indexOf('--change');
      const hoChange = hoChangeIdx >= 0 ? filteredArgs[hoChangeIdx + 1] : undefined;
      const hoShellIdx = filteredArgs.indexOf('--shell');
      let hoShell = 'auto';
      if (hoShellIdx >= 0) {
        const v = filteredArgs[hoShellIdx + 1];
        if (!v || String(v).startsWith('--')) {
          console.error('❌ --shell 缺少值；用法: sillyspec handoff [--change <名>] [--shell auto|bash|powershell|cmd] [--json]');
          process.exit(2);
        }
        const lv = String(v).toLowerCase();
        if (!['auto', 'bash', 'powershell', 'pwsh', 'cmd'].includes(lv)) {
          console.error(`❌ --shell 仅支持 auto|bash|powershell|cmd，收到：${v}`);
          process.exit(2);
        }
        hoShell = lv;
      }
      const { buildHandoff } = await import('./handoff.js');
      const specRootHo = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const ho = await buildHandoff({ cwd: dir, specBase: specRootHo, changeName: hoChange, shell: hoShell });
      if (!ho.ok) {
        console.error(`❌ ${ho.error}`);
        process.exit(2);
      }
      if (json) {
        // 统一 --json 出口（task-03）：旧 snake_case 字段原位 + handoff 返回面的 CliResult 字段（task-02 已加），退出码沿用 0
        await emitJsonResult({
          schema_version: 1,
          change: ho.change,
          auto_picked: ho.autoPicked,
          current_stage: ho.currentStage,
          stage_completed: ho.stageCompleted,
          next_stage: ho.suggestion.next,
          mode: ho.suggestion.mode,
          session_id: ho.sessionId,
          shell: ho.shell,
          recommended_command: ho.recommendedCommand,
          change_kind: ho.changeKind,
          allowed_actions: ho.allowedActions,
          preconditions: ho.preconditions,
          master_coordination_required: ho.masterCoordinationRequired,
          ...(Object.prototype.hasOwnProperty.call(ho, 'reviewPending') ? { reviewPending: ho.reviewPending } : {}),
          status: ho.status, reason_code: ho.reason_code, next_actions: ho.next_actions,
          resume_command: ho.resume_command, required_reads: ho.required_reads, requires_user: ho.requires_user,
        }, 0, { change: ho.change, stage: ho.currentStage, command: 'handoff', cwd: dir });
      } else {
        for (const l of ho.lines) console.log(l);
      }
      break;
    }
    case 'fr-backfill': {
      // L2 厚版（2026-09-20-fr-index-l2 / D-003@v2 / FR-04）：存量 FR 条目场景正文回填——
      // active 条目缺「场景正文：」块 → 从来源变更归档 requirements.md 按标题匹配补齐
      //（幂等；superseded 不回填；来源缺失警告不阻断）。一次性/手动命令，归档管线不挂载。
      const specRootFb = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const { backfillScenarioBodies } = await import('./fr-index.js');
      const r = backfillScenarioBodies({
        knowledgeRoot: join(specRootFb, 'knowledge'),
        archiveRoot: join(specRootFb, 'changes', 'archive'),
      });
      if (json) {
        console.log(JSON.stringify({ schema_version: 1, backfilled: r.backfilled, skipped: r.skipped, warnings: r.warnings }, null, 2));
      } else {
        if (r.backfilled.length === 0) {
          console.log(`✅ 无待回填条目（已有正文或无来源可回填 ${r.skipped} 条跳过）`);
        } else {
          console.log(`📦 回填 ${r.backfilled.length} 条：`);
          for (const b of r.backfilled) console.log(`   - ${b.id} ${b.title}（${b.file}）`);
        }
        for (const w of r.warnings) console.warn(`   ⚠️ ${w}`);
      }
      break;
    }
    case 'dispatch': {
      // SillyHub 派发抽象层的 agent 调用桥（design.md §Phase2 / D-007@v1）：
      // 仅做能力探测（probe）与派发策略生成（hint），**不执行任何 tool 调用**——
      // 实际 tool 调用（本机 Agent tool / SillyHub MCP tool）由 agent 据指令执行。
      // 仿 worktree 子命令的参数解析（filteredArgs[1] 取子命令）与错误处理模式。
      const dispatchSubCmd = filteredArgs[1];
      const dispatchSubs = ['probe', 'hint'];

      if (!dispatchSubCmd || dispatchSubCmd === 'help' || dispatchSubCmd === '--help' || dispatchSubCmd === '-h') {
        console.log(`
SillySpec dispatch — SillyHub 派发能力探测与策略生成（agent 调用桥，仅渲染与探测）

用法:
  sillyspec dispatch probe [--json]                   能力探测，输出 ProbeResult
  sillyspec dispatch hint --contract <json> [--json]  派发策略，输出 {instruction, backend}

子命令:
  probe   探测 SillyHub MCP 是否可用（无配置返回 available=false，正常降级不报错）
  hint    据 contract + probe 结果生成派发指令文本（agent 拿指令后执行实际 tool 调用）

选项:
  --contract <json>   hint 必填：DispatchContract（brief/worktreePath/branch/allowedPaths/readOnly/...）
  --json              程序化输出（probe → ProbeResult；hint → {backend, instruction}）
`);
        break;
      }

      if (dispatchSubCmd === 'probe') {
        const { probeSillyHub } = await import('./dispatch/probe.js');
        const result = await probeSillyHub();
        // result = { available, reason? }；无配置时 {available:false,reason:'no-config'} 不报错（正常降级）
        if (json) {
          process.stdout.write(JSON.stringify(result));
        } else if (result.available) {
          console.log('✅ SillyHub 可用');
        } else {
          console.log(`⚠️ SillyHub 不可用：${result.reason || 'unknown'}`);
        }
        break;
      }

      if (dispatchSubCmd === 'hint') {
        // 解析 --contract <json>（仿 worktree 用 args.indexOf 取 flag 后一个值）
        const contractIdx = args.indexOf('--contract');
        const contractRaw = contractIdx >= 0 && args[contractIdx + 1] && !String(args[contractIdx + 1]).startsWith("--") ? args[contractIdx + 1] : null;
        if (!contractRaw) {
          console.error('用法: sillyspec dispatch hint --contract <json> [--json]\n  生成派发指令（DispatchContract：brief/worktreePath/branch/allowedPaths/readOnly/...）');
          process.exit(2);
        }
        let contract;
        try {
          contract = JSON.parse(contractRaw);
        } catch (e) {
          console.error(`❌ --contract JSON 解析失败: ${e.message}`);
          process.exit(2);
        }
        const { probeSillyHub } = await import('./dispatch/probe.js');
        const { renderDispatchInstruction } = await import('./dispatch/strategy.js');
        const probe = await probeSillyHub();
        const { instruction, backend } = renderDispatchInstruction(contract, probe);
        if (json) {
          process.stdout.write(JSON.stringify({ backend, instruction }));
        } else {
          console.log(`Backend: ${backend}`);
          console.log(instruction);
        }
        break;
      }

      // 未知子命令 → did-you-mean 建议 + 退出 1（仿 worktree default）
      const sug = didYouMean(dispatchSubCmd, dispatchSubs);
      console.error(`❌ 未知子命令: dispatch ${dispatchSubCmd}`);
      if (sug) console.error(`   你是想输入「dispatch ${sug}」吗？`);
      console.error(`   可用子命令：${dispatchSubs.join(' | ')}（运行 sillyspec dispatch 查看用法）`);
      process.exit(1);
      break;
    }
    case 'platform': {
      const platformSub = filteredArgs[1];
      const platformArgs = filteredArgs.slice(2);

      if (!platformSub || platformSub === 'help' || platformSub === '--help' || platformSub === '-h') {
        console.log(`
SillySpec platform — SillyHub 平台同步

用法:
  sillyspec platform connect <url> [--token <token>]
  sillyspec platform disconnect
  sillyspec platform sync [--change <name>]   带 --change 同步该变更进度六表+spec 树；
                                             不带 --change 全树 spec 文件同步
  sillyspec platform sync-docs [--change <name>]
  sillyspec platform pull [--change <name>]
  sillyspec platform resolve <change-name> <--keep-local|--take-platform|--abort> [--force]
  sillyspec platform status
  sillyspec platform pointer [--cleanup]
  sillyspec platform approve <change-name>
  sillyspec platform reject <change-name> [--reason <reason>]

注: platform pull 拉的是进度六表（多机进度同步）；拉取 spec 文件整树快照请用
    sillyspec pull --spec（X2，打包时刻快照非实时）。
`);
        break;
      }

      let syncModule;
      try {
        syncModule = await import('./sync.js');
      } catch {
        console.error('❌ 平台同步功能不可用（sync.js 未实现）');
        process.exit(1);
      }

      // 体检 SEC-05：platform 子命令族统一校验 --change 值——此前只有 run 命令族走
      // assertSafeChangeName，platform sync/pull/resolve 直接透传，冲突文件名
      // join(runtimeDir, `sync-conflict-${changeName}.json`) 可被 ../ 穿越出 .runtime
      {
        const pChangeIdx = args.indexOf('--change');
        const pChangeVal = pChangeIdx >= 0 && args[pChangeIdx + 1] && !String(args[pChangeIdx + 1]).startsWith("--") ? args[pChangeIdx + 1] : null;
        if (pChangeVal) assertSafeChangeName(pChangeVal, 'platform --change 变更名');
      }

      switch (platformSub) {
        case 'pointer': {
          // 指针状态检查（不依赖 sync 模块）
          const { readFileSync, existsSync } = await import('fs')
          const { join } = await import('path')
          const { POINTER_STATUS, isPointerStale, isPointerCorrupted } = await import('./constants.js')
          const pointerPath = join(dir, '.sillyspec-platform.json')

          if (!existsSync(pointerPath)) {
            console.log('ℹ️  无平台指针文件。当前不在平台模式或未进行过平台 scan。')
            break
          }

          try {
            const pointer = JSON.parse(readFileSync(pointerPath, 'utf8'))
            console.log(`📄 指针文件: ${pointerPath}`)
            console.log(`   specRoot: ${pointer.specRoot || '(缺失 ❌)'}`)
            console.log(`   runtimeRoot: ${pointer.runtimeRoot || '(未设置)'}`)
            console.log(`   workspaceId: ${pointer.workspaceId || '(未设置)'}`)
            console.log(`   scanRunId: ${pointer.scanRunId || '(未设置)'}`)
            console.log(`   savedAt: ${pointer.savedAt || '(未知)'}`)

            if (isPointerCorrupted(pointer)) {
              console.log(`   状态: ${POINTER_STATUS.CORRUPTED} ❌`) 
              console.log(`   ⚠️ 指针损坏（缺少 specRoot），建议删除后重新运行平台 scan。`)
              if (platformArgs.includes('--cleanup')) {
                const { unlinkSync } = await import('fs')
                unlinkSync(pointerPath)
                console.log(`   🗑️ 已清理损坏指针。`)
                console.log(`   ℹ️  如需彻底脱离平台（含接管声明 .sillyspec-platform-managed），请使用 sillyspec platform disconnect。`)
              }
            } else if (pointer.status === POINTER_STATUS.SCAN_COMPLETED) {
              if (isPointerStale(pointer)) {
                console.log(`   状态: ${POINTER_STATUS.STALE} ⚠️`)
                console.log(`   completedAt: ${pointer.completedAt}`)
                console.log(`   scanStatus: ${pointer.scanStatus || '(未知)'}`)
                console.log(`   ⚠️ 指针已过时（完成超过 24h），可以安全删除。`)
                if (platformArgs.includes('--cleanup')) {
                  const { unlinkSync } = await import('fs')
                  unlinkSync(pointerPath)
                  console.log(`   🗑️ 已清理过时指针。`)
                  console.log(`   ℹ️  如需彻底脱离平台（含接管声明 .sillyspec-platform-managed），请使用 sillyspec platform disconnect。`)
                }
              } else {
                console.log(`   状态: ${pointer.status} ✅`)
                console.log(`   completedAt: ${pointer.completedAt}`)
                console.log(`   scanStatus: ${pointer.scanStatus || '(未知)'}`)
              }
            } else {
              console.log(`   状态: ${POINTER_STATUS.ACTIVE} 🔄`)
            }
          } catch (e) {
            console.log(`   状态: ${POINTER_STATUS.CORRUPTED} ❌`)
            console.log(`   ⚠️ 指针文件损坏: ${e.message}`)
          }
          break;
        }
        case 'connect': {
          const url = platformArgs[0];
          if (!url) {
            console.error('❌ 用法: sillyspec platform connect <url> [--token <token>]');
            process.exit(1);
          }
          const tokenIdx = args.indexOf('--token');
          const token = tokenIdx >= 0 && args[tokenIdx + 1] && !String(args[tokenIdx + 1]).startsWith("--") ? args[tokenIdx + 1] : undefined;
          if (!token) {
            // 缺 token 直接终止（体检 HUB-02）：交互式输入尚未实现（task-11），此前
            // 继续执行会把 undefined 序列化成字符串 "undefined" 写入 local.yaml，
            // 报"连接成功"后所有同步持续 401（Bearer undefined）
            console.error('❌ 缺少 --token <token>（交互式输入暂未实现）；请在 SillyHub 平台获取 token 后重试');
            process.exit(1);
          }
          await syncModule.connect(url, token, dir);
          break;
        }
        case 'disconnect':
          // --keep-pointer（坑 platform-sync-progress-rollback-and-db-corruption 坑1③）：只清
          // local.yaml platform 段，保留指针/声明给 daemon 内嵌 CLI——回滚环恢复序列正规出口
          await syncModule.disconnect(dir, { keepPointer: filteredArgs.includes('--keep-pointer') });
          break;
        case 'sync': {
          const syncChangeIdx = args.indexOf('--change');
          const syncChangeName = syncChangeIdx >= 0 && args[syncChangeIdx + 1] && !String(args[syncChangeIdx + 1]).startsWith("--") ? args[syncChangeIdx + 1] : null;
          if (syncChangeName) {
            // manual：用户显式同步，change_deleted 回执噪音闸旁路（显式动作的回执必须可见）
            // 失败必须 exit 1（2026-10-13-sync-ledger-tombstone，事故 2026-10-13-new-change-e5a27813）：
            // 此前忽略返回值恒 exit 0——变更不存在/未连接平台都「假成功」，daemon RPC
            // （sillyspec.sync_change）据退出码回执，假成功掩盖行缺失。成功路径（含
            // change_deleted 预期回执、台账墓碑补推）errors 为空，exit 0 语义不变。
            const syncResult = await syncModule.sync(syncChangeName, dir, { manual: true });
            if (syncResult && Array.isArray(syncResult.errors) && syncResult.errors.length > 0) {
              console.error(`❌ platform sync 失败（${syncChangeName}）: ${syncResult.errors.join('；')}`);
              process.exit(1);
            }
          } else {
            // 全树 spec 文件同步（2026-10-11-sync-conflict-tri-fix FR-03）：不带 --change
            // 此前报「需要指定变更名称」——归档/历史变更无活跃会话标签时无从下手。现走
            // syncSpecTreeOnly(null) 全树 diff（以服务器清单为锚）；进度六表仍按变更
            // 粒度走 --change。未连接明确报错不静默（对齐 platform pull 口径）。
            const smForCheck = new syncModule.SyncManager(dir);
            if (!smForCheck._getPlatform()) {
              console.error('❌ 未连接平台，请先 sillyspec platform connect');
              process.exit(1);
            }
            const r = await syncModule.syncSpecTreeOnly(null, dir, {});
            if (r && r.conflict) {
              console.error(`⚠️ 全树同步检测到冲突（${(r.serverVersions && Object.keys(r.serverVersions).length) || 0} 个文件待裁决），处理：sillyspec platform status 查看 / platform resolve <变更名> 处置`);
              process.exit(1);
            }
            // ok:false 失败可见（2026-11-04-sync-fail-silent-fix FR-01）：拉清单超时/POST 422、
            // 5xx 等失败此前照打成功横幅退出 0——生产实证缓存漂移+慢链路+422 连坐叠加时用户
            // 只见「0 个文件差异」，228 条知识漏推全程不可见。失败原因链已由 spec-sync 内部
            // warn 输出，此处补结果语义与退出码。
            if (r && r.ok === false) {
              console.error('❌ 全树 spec 同步失败（原因见上方 warn；文件树本次未同步，下次自动重试）');
              process.exit(1);
            }
            console.log(`✅ 全树 spec 同步完成（${r ? r.synced : 0} 个文件差异）`);
          }
          break;
        }
        case 'sync-docs': {
          const syncDocsChangeIdx = args.indexOf('--change');
          const syncDocsChangeName = syncDocsChangeIdx >= 0 && args[syncDocsChangeIdx + 1] && !String(args[syncDocsChangeIdx + 1]).startsWith("--") ? args[syncDocsChangeIdx + 1] : null;
          await syncModule.syncDocuments(syncDocsChangeName, dir);
          break;
        }
        case 'status': {
          // task-14 / FR-05：扩展 status（落后标记 + 未决冲突列表）；未连接输出与现状一致
          const st = await syncModule.collectStatus(dir);
          if (!st.connected) {
            console.log('平台: 未连接');
            break;
          }
          console.log(`平台: ${st.url}`);
          console.log(`上次连接: ${st.lastSync || '未知'}`);
          if (st.listFailed) {
            console.log('ℹ️  无法连接平台获取落后状态');
          } else if (st.behind.length > 0) {
            console.log(`⚠️ 本地可能落后（${st.behind.length} 个变更平台有更新）:`);
            for (const b of st.behind) {
              console.log(`   - ${b.name}: 平台 ${b.platform_pushed_at} > 本地 ${b.local_synced}`);
            }
          } else {
            console.log('✅ 本地与平台进度同步');
          }
          if (st.conflicts.length > 0) {
            console.log(`⚠️ 未决冲突（${st.conflicts.length} 个，请 platform resolve 处理）:`);
            for (const c of st.conflicts) {
              console.log(`   - ${c.change}${c.created_at ? ` (创建于 ${c.created_at})` : ''}`);
            }
          }
          break;
        }
        case 'pull': {
          // task-11 / D-006 / D-009 / FR-03：手动下行拉取平台进度到本地。
          // 与自动 triggerPull 共用 syncModule.pull（SyncManager.pull 实例方法），行为一致。
          const pullChangeIdx = args.indexOf('--change');
          const pullChangeName = pullChangeIdx >= 0 && args[pullChangeIdx + 1] && !String(args[pullChangeIdx + 1]).startsWith("--") ? args[pullChangeIdx + 1] : null;
          // 未连接明确提示不崩（acceptance：未连接平台输出明确提示）
          const smForCheck = new syncModule.SyncManager(dir);
          if (!smForCheck._getPlatform()) {
            console.error('❌ 未连接平台，请先 sillyspec platform connect');
            process.exit(1);
          }
          if (pullChangeName) {
            // 单变更完整 pull（两级 pull 第二级）
            const r = await syncModule.pull(pullChangeName, {}, dir);
            if (r.conflict) {
              console.log(`⚠️ ${pullChangeName}: 冲突（已写 sync-conflict 文件），请 sillyspec platform resolve 处理`);
            } else if (r.imported) {
              console.log(`✅ ${pullChangeName}: 已拉取并 import`);
            } else {
              console.log(`⏭️ ${pullChangeName}: 未 import（${r.reason || '无变更'}）`);
            }
          } else {
            // 无 --change：先拉轻量列表（两级 pull 第一级），再对每个 change 按需完整 pull
            const list = await syncModule.pullList(dir);
            if (!list.ok) {
              console.error(`❌ 拉取变更列表失败: ${list.reason || '未知'}`);
              process.exit(1);
            }
            console.log(`平台变更 ${list.changes.length} 个：`);
            let importedCount = 0, conflictCount = 0;
            for (const ch of list.changes) {
              const name = typeof ch === 'string' ? ch : ch.name;
              if (!name) continue;
              const r = await syncModule.pull(name, {}, dir);
              if (r.imported) { importedCount++; console.log(`  ✅ ${name}: 已 import`); }
              else if (r.conflict) { conflictCount++; console.log(`  ⚠️ ${name}: 冲突，请 platform resolve`); }
              else { console.log(`  ⏭️ ${name}: ${r.reason || '未 import'}`); }
            }
            console.log(`拉取完成：imported ${importedCount}，冲突 ${conflictCount}`);
          }
          break;
        }
        case 'resolve': {
          // task-13 / D-002 / D-010 / D-013 / FR-05：冲突解决三选一（绝不字段级 auto-merge）
          // 变更名解析（顺序）：--change <name>（与 pull/sync 兄弟命令写法一致）→ platformArgs 中
          // 第一个非 flag 位置参数 → 唯一未决冲突自动选中。修复：旧实现盲取 platformArgs[0]，
          // flag 放前面时（resolve --keep-local --change x）把 '--keep-local' 当变更名去读冲突文件。
          const changeIdx = args.indexOf('--change');
          let resolveName = changeIdx >= 0 && args[changeIdx + 1] && !String(args[changeIdx + 1]).startsWith("--") ? args[changeIdx + 1] : null;
          if (!resolveName) {
            resolveName = platformArgs.find((a) => a && !a.startsWith('--')) || null;
          }
          if (!resolveName) {
            // 无变更名：恰有一个未决冲突时自动选中，多个/零个则列出候选
            const pendingConflicts = syncModule.listConflictFiles(dir);
            if (pendingConflicts.length === 1) {
              resolveName = pendingConflicts[0].change;
              console.log(`ℹ️ 自动选中唯一未决冲突: ${resolveName}`);
            } else {
              console.error('❌ 用法: sillyspec platform resolve <change-name> <--keep-local|--take-platform|--abort> [--force]');
              console.error('   或: sillyspec platform resolve --change <name> <--keep-local|--take-platform|--abort> [--force]');
              console.error('   --take-platform 默认保留本地未同步改动（加 --force 强制以服务器为准）');
              if (pendingConflicts.length > 1) {
                console.error(`   现有 ${pendingConflicts.length} 个未决冲突，请指定变更名:`);
                for (const c of pendingConflicts) console.error(`   - ${c.change}`);
              } else {
                console.error('   当前无 sync-conflict 文件（可先运行 sillyspec platform status 查看）');
              }
              process.exit(1);
            }
          }
          // 解析 mode flag（三选一互斥，多传/不传均报错）
          const resolveFlags = ['--keep-local', '--take-platform', '--abort'].filter((f) => args.includes(f));
          if (resolveFlags.length !== 1) {
            console.error('❌ 必须恰好指定 --keep-local / --take-platform / --abort 之一');
            process.exit(1);
          }
          // 位置参数变更名与 --change 同规格校验（SEC-05：resolve 会按该名重推/删冲突文件）
          assertSafeChangeName(resolveName, 'platform resolve 变更名');
          const modeMap = { '--keep-local': 'keep-local', '--take-platform': 'take-platform', '--abort': 'abort' };
          const resolveMode = modeMap[resolveFlags[0]];
          // 2026-11-28-spec-downstream-write-arbitration FR-02：--force 让 take-platform 跳过
          // 本地优先仲裁（用户显式裁决「以服务器为准」，覆盖本地未同步改动）。
          const resolveForce = args.includes('--force');
          const r = await syncModule.resolve(resolveName, resolveMode, dir, { force: resolveForce });
          if (r.ok && r.resolved) {
            console.log(`✅ ${resolveName} [${resolveMode}]: ${r.reason}`);
          } else {
            console.error(`❌ ${resolveName}: ${r.reason}`);
            // 报错兜底：指定变更名无冲突文件时，列出 .runtime 下实际存在的冲突文件（防 flag 误当变更名再次误导）
            const pendingConflicts = syncModule.listConflictFiles(dir);
            if (pendingConflicts.length > 0 && !pendingConflicts.some((c) => c.change === resolveName)) {
              console.error('   当前未决冲突:');
              for (const c of pendingConflicts) console.error(`   - ${c.change}`);
            }
            process.exit(1);
          }
          break;
        }
        case 'approve': {
          const approveName = platformArgs[0];
          if (!approveName) {
            console.error('❌ 用法: sillyspec platform approve <change-name>');
            process.exit(1);
          }
          // 审批前下行 pull（task-10 / D-009 / FR-06）：拉最新进度避免基于过期状态审批；未连接跳过
          const { triggerPull } = await import('./run/shared.js');
          await triggerPull(dir, approveName);
          await syncModule.approve(approveName, dir);
          break;
        }
        case 'reject': {
          const rejectName = platformArgs[0];
          if (!rejectName) {
            console.error('❌ 用法: sillyspec platform reject <change-name> [--reason <reason>]');
            process.exit(1);
          }
          const reasonIdx = args.indexOf('--reason');
          const reason = reasonIdx >= 0 && args[reasonIdx + 1] && !String(args[reasonIdx + 1]).startsWith("--") ? args[reasonIdx + 1] : undefined;
          await syncModule.reject(rejectName, reason, dir);
          break;
        }
        default:
          console.error(`❌ 未知子命令: platform ${platformSub}`);
          console.log('   运行 sillyspec platform --help 查看帮助');
          process.exit(1);
      }
      break;
    }
    case 'mcp': {
      // MCP Phase 2（P2-g，noai-ir-roadmap §5）：最小 stdio MCP server——只读 tools
      //（next/gate/derive/progress）经子进程 --json 隔离执行，schema 化参数锁死 flag 幻觉面。
      // hosts 配 command=sillyspec args=[mcp]。Phase 3（--done 状态推进走 MCP）另计。
      const { startMcpServer } = await import('./mcp-server.js');
      await startMcpServer();
      break;
    }
    case 'validate': {
      // 产物 schema 校验总命令（P2-d，noai-ir-roadmap §5）：聚合既有校验器（verify-facts /
      // task review / stage review / module-map）+ 轻形状检查（required-evidence / endpoints）
      // 为一把伞——「新解析器写之前先过 schema」的统一落点。skip = 未生成不算失败。
      const vaChangeIdx = args.indexOf('--change');
      const vaChange = vaChangeIdx >= 0 && args[vaChangeIdx + 1] && !String(args[vaChangeIdx + 1]).startsWith("--") ? args[vaChangeIdx + 1] : null;
      if (!vaChange) {
        console.error('用法: sillyspec validate --change <名> [--json]');
        console.error('  校验该变更的全部结构化产物（verify-facts/required-evidence/task reviews/stage reviews/endpoints + module-map）');
        process.exit(2);
      }
      assertSafeChangeName(vaChange, '--change 变更名');
      const { validateChangeArtifacts, renderValidateReport } = await import('./validate-artifacts.js');
      const vaSpecBase = resolveSpecDir(dir, specDir && typeof specDir === 'string' ? { specDir } : undefined);
      const vaResult = await validateChangeArtifacts({ cwd: dir, specBase: vaSpecBase, changeName: vaChange });
      if (json) {
        console.log(JSON.stringify({ command: 'validate', change: vaChange, ok: vaResult.ok, checks: vaResult.checks }, null, 2));
      } else {
        console.log(renderValidateReport(vaResult));
      }
      if (!vaResult.ok) process.exit(1);
      break;
    }
    case 'decisions': {
      // P1-5（noai-ir-roadmap §4）：decisions.md 单一写入者——canonical 格式只此一家（标题式
      // 条目 + applyField 白名单中文标签），agent 不再手拼自由 markdown（扁平列表静默 0 条 /
      // 字段拼写漂移事故族退役；读取侧 parseDecisions 零改动双向兼容）。
      //   decisions add --change <c> --id D-001 [--version N] --title "…" [--status confirmed]
      //     [--type architecture] [--domain a（可重复）] [--question/--answer/--anchor]
      //     [--reject-reason/--revisit-when/--supersedes/--impacts] [--note "散文行（可重复）"]
      //     同 id@v 整块替换（幂等）；新 id/version 追加。
      //   decisions list --change <c>——parseDecisions 只读视图（id/状态/类型/模块域/标题）。
      const decSub = filteredArgs[1];
      const decChangeIdx = args.indexOf('--change');
      const decChange = decChangeIdx >= 0 && args[decChangeIdx + 1] && !String(args[decChangeIdx + 1]).startsWith("--") ? args[decChangeIdx + 1] : null;
      if (!decChange || !['add', 'list'].includes(decSub)) {
        console.error('用法: sillyspec decisions add --change <名> --id D-001 --title "…" [--version N] [--status confirmed] [--type architecture] [--domain x（可重复）] [--question/--answer/--anchor/--files <逗号分隔路径>/--reject-reason/--revisit-when/--supersedes/--impacts/--note]\n  sillyspec decisions list --change <名>');
        process.exit(2);
      }
      assertSafeChangeName(decChange, '--change 变更名');
      const decChangeDir = join(resolveSpecDir(dir), 'changes', decChange);
      if (decSub === 'list') {
        const { parseDecisions } = await import('./decision-distill.js');
        const parsed = parseDecisions(decChangeDir);
        if (parsed.missing) { console.error(`❌ decisions.md 不存在: ${join(decChangeDir, 'decisions.md')}`); process.exit(1); }
        for (const e of parsed.entries) {
          console.log(`${e.id}  [${e.status || '?'}${e.type ? '/' + e.type : ''}]${(e.domains || []).length ? `[${e.domains.join(',')}]` : ''}  ${e.title || '(无标题)'}`);
        }
        console.log(`共 ${parsed.entries.length} 条`);
        break;
      }
      // add：flag 收集（多值 --domain/--note 重复收集）
      const decFlag = (name) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] && !String(args[i + 1]).startsWith('--') ? args[i + 1] : null; };
      const decMulti = (name) => { const out = []; for (let i = 0; i < args.length; i++) if (args[i] === name && args[i + 1] && !String(args[i + 1]).startsWith('--')) out.push(args[i + 1]); return out; };
      const decId = decFlag('--id');
      const decTitle = decFlag('--title');
      if (!decId || !decTitle) { console.error('❌ decisions add 需要 --id D-xxx 与 --title'); process.exit(2); }
      if (!/^D-\d+$/.test(decId)) { console.error(`❌ --id 形态非法（期望 D-xxx，实得 ${decId}）`); process.exit(2); }
      const decVersionRaw = decFlag('--version');
      const decVersion = decVersionRaw === null ? null : parseInt(decVersionRaw, 10);
      const { parseDecisions } = await import('./decision-distill.js');
      const decParsed = parseDecisions(decChangeDir);
      let version = decVersion;
      if (!Number.isInteger(version) || version < 1) {
        const maxV = decParsed.entries.filter(e => e.number === decId).reduce((m, e) => Math.max(m, e.version), 0);
        version = maxV + 1;
      }
      const decision = {
        number: decId,
        version,
        title: decTitle,
        status: decFlag('--status') || undefined,
        type: decFlag('--type') || undefined,
        domains: decMulti('--domain'),
        question: decFlag('--question') || undefined,
        answer: decFlag('--answer') || undefined,
        anchor: decFlag('--anchor') || undefined,
        // 文件字段（2026-11-03-decision-files-autofill）：逗号分隔路径 → 数组 + POSIX 归一
        files: decFlag('--files') ? decFlag('--files').split(/[,，、]/).map(s => s.trim().replace(/\\/g, '/')).filter(Boolean) : undefined,
        rejectReason: decFlag('--reject-reason') || undefined,
        revisitWhen: decFlag('--revisit-when') || undefined,
        supersedes: decFlag('--supersedes') || undefined,
        impacts: decFlag('--impacts') || undefined,
        body: decMulti('--note'),
      };
      const { upsertDecision } = await import('./decisions-io.js');
      try {
        const r = upsertDecision(decChangeDir, decision);
        console.log(`📝 决策 ${decId}@v${version} 已${r.action === 'replaced' ? '整块替换（幂等）' : '追加'}: ${r.path}`);
        if (!decVersionRaw) console.log(`   版本缺省 → 既有最高 v${version - 1} + 1（显式版本用 --version）`);
      } catch (e) {
        console.error(`❌ 决策写入被拒: ${e.message}`);
        process.exit(1);
      }
      break;
    }
    case 'taskcard': {
      const tcName = filteredArgs.slice(1).find(a => !a.startsWith('-'));
      if (!tcName || tcName === 'help' || tcName === '--help' || tcName === '-h') {
        console.log(`
SillySpec taskcard — 生成 Windows 安全的 TaskCard 骨架

用法:
  sillyspec taskcard <change-name> --task task-01[,task-02...] [--title <t>] [--title-zh <t>] [--set key=value]... [--force]
  sillyspec taskcard <change-name> --all [--set key=value]... [--force]
  sillyspec taskcard <change-name> --validate
    校验全部任务卡（plan 门禁同源规则：frontmatter YAML 合法性含分诊、必要字段、占位符、
    target_files 严格形态），失败 exit 1——填卡后先自检，免 plan Step 4 门禁批量报错返工。

骨架由 CLI 直写（LF 行尾 + frontmatter 闭合 + 硬校验 9 字段齐全），标题自动取自 tasks.md
checkbox 行；depends_on 自动反填行内注解 "(depends_on: task-01,02)"；--set 批量注入 design
提炼的字段值（priority 等，yamlScalar 转义）。之后用 Edit 填充占位符即可，勿手写整卡。
`);
        break;
      }
      try { assertSafeChangeName(tcName, '变更名'); }
      catch (e) { console.error(`❌ ${e.message}`); process.exit(2); }

      const force = filteredArgs.includes('--force');
      const all = filteredArgs.includes('--all');
      const getVal = (flag) => {
        const idx = filteredArgs.indexOf(flag);
        return idx !== -1 && filteredArgs[idx + 1] && !filteredArgs[idx + 1].startsWith('-')
          ? filteredArgs[idx + 1] : null;
      };
      const taskVal = getVal('--task');
      const titleVal = getVal('--title');
      const titleZhVal = getVal('--title-zh');
      // --set key=value（可重复，坑 taskcard-design-field-conflicts）：批量生成时从 design/
      // plan 提炼的字段值直接注入骨架（yamlScalar 转义、白名单键校验在 buildTaskcardSkeleton），
      // 省主代理逐卡 Edit 裁决
      const sets = {};
      for (let i = 0; i < filteredArgs.length; i++) {
        if (filteredArgs[i] === '--set' && filteredArgs[i + 1]) {
          const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(filteredArgs[i + 1]);
          if (!m) {
            console.error(`❌ --set 格式非法：${filteredArgs[i + 1]}（应为 key=value，可重复）`);
            process.exit(2);
          }
          sets[m[1]] = m[2];
        }
      }

      if (all && taskVal) {
        console.error('❌ --all 与 --task 互斥（--all 取 plan.md 全部任务，--task 显式指定）');
        process.exit(1);
      }
      // ── --validate（2026-10-06-verify-friction-fix task-03）── plan 门禁同源规则的零成本自检：
      // 填卡后、plan Step 4 门禁前先跑，把「门禁时一次撞一批」前移成「提交前自检」（厚流程
      // 实证 6 轮 YAML 门禁试错）。规则同源 plan-postcheck（frontmatter 合法性/必要字段/占位符
      // /target_files 严格形态），失败 exit 1——此处报的错 --done 门禁同样会拦。
      if (filteredArgs.includes('--validate')) {
        if (all || taskVal) {
          console.error('❌ --validate 与 --all/--task 互斥（--validate 校验变更下全部任务卡）');
          process.exit(2);
        }
        const tcValSpecDir = resolvePlatformSpecDir(dir, specDir) || specDir;
        const tcValChangeDir = join(tcValSpecDir, 'changes', tcName);
        if (!existsSync(tcValChangeDir)) {
          console.error(`❌ 变更目录不存在: ${tcValChangeDir}`);
          process.exit(2);
        }
        const { validateTaskcardsCli } = await import('./stages/plan-postcheck.js');
        const tcVal = validateTaskcardsCli({ changeDir: tcValChangeDir, projectRoot: dir });
        if (tcVal.ok) {
          console.log(`✅ 任务卡校验通过（${tcVal.files} 张卡${tcVal.files === 0 ? '——无 tasks/ 目录（thin 变更无可校验卡）' : tcVal.warnings.length > 0 ? `，${tcVal.warnings.length} 条 warning（不阻断，供审查线索）` : ''}）`);
          for (const w of tcVal.warnings) console.log(`  ⚠ ${w}`);
        } else {
          console.error(`❌ 任务卡校验失败（${tcVal.files} 张卡，${tcVal.errors.length} 项 error）：`);
          for (const e of tcVal.errors) console.error(`  ✗ ${e}`);
          for (const w of tcVal.warnings) console.error(`  ⚠ ${w}`);
          console.error(`修复后重跑: sillyspec taskcard ${tcName} --validate（这些错误在 plan Step 4 门禁同样会拦——同源规则）。`);
          process.exitCode = 1;
        }
        break;
      }
      if (!all && !taskVal) {
        console.error('❌ 用法: sillyspec taskcard <change-name> --task task-01[,task-02...] | --all [--force]');
        process.exit(1);
      }

      let taskIds;
      if (all) {
        taskIds = 'all';
      } else {
        const { normalizeTaskId } = await import('./taskcard.js');
        try {
          taskIds = taskVal.split(',').map(s => s.trim()).filter(Boolean).map(normalizeTaskId);
        } catch (e) {
          console.error(`❌ ${e.message}`);
          process.exit(1);
        }
      }

      const { cmdTaskcard } = await import('./taskcard.js');
      try {
        // 坑 platform-sync-progress-rollback-and-db-corruption 坑4：taskcard 此前只走
        // resolveSpecDir（祖先遍历本地 .sillyspec），不感知平台接管指针——平台模式下
        // 仓库根裸跑报「变更目录不存在」，需显式 --spec-dir（与 run/plan 系列不一致）。
        // 对齐 endpoints 等命令：先 resolvePlatformSpecDir（指针 fail-closed 语义同源）。
        const tcPlatformSpecDir = resolvePlatformSpecDir(dir, specDir) || specDir;
        const result = cmdTaskcard(tcName, { cwd: dir, specDir: tcPlatformSpecDir, taskIds, title: titleVal, titleZh: titleZhVal, force, sets });
        // task-02（2026-09-18-artifact-prefill）taskcard ids 直填接线：本次 created 的骨架卡，
        // 占位行「requirement_ids: [FR-XX] / decision_ids: [D-XXX@vN]」立即改写为 prefillCardIds
        // 推导值——行格式与 runPrefillRefresh 重放逐字一致（后续 refresh 幂等零改写）。源文件在场
        // → 直填+来源注（D-003 预填≠结论，核对后删注=确认）；源缺/推导为空 → 空数组+提示行
        // （D-005：plan 阶段源就绪后跑 prefill-refresh 重放补齐）。只整行替换占位字面量：
        // --set 显式覆盖过的行已非占位形态天然不动；skipped（已存在）卡不触碰，幂等纪律不变。
        // 须在下方平台镜像块之前完成——镜像 readFileSync 回读的是改写后的终稿。
        const { prefillCardIds, PREFILL_NOTE } = await import('./prefill.js');
        const tcPrefillIds = prefillCardIds({ changeDir: join(tcPlatformSpecDir, 'changes', tcName) });
        const tcIdLine = (field, ids) => ids.length > 0
          ? `${field}: [${ids.join(', ')}]  # ${PREFILL_NOTE}`
          : `${field}: []  # (预填源未就绪：plan 阶段后跑 prefill-refresh)`;
        for (const f of result.created) {
          try {
            const tcRaw = readFileSync(f, 'utf8');
            // 替换值经函数返回：避免 String.replace 替换串里 $ 序列的转义歧义
            const tcNext = tcRaw
              .replace('requirement_ids: [FR-XX]', () => tcIdLine('requirement_ids', tcPrefillIds.requirementIds))
              .replace('decision_ids: [D-XXX@vN]', () => tcIdLine('decision_ids', tcPrefillIds.decisionIds));
            if (tcNext !== tcRaw) writeFileSync(f, tcNext);
          } catch { /* 单卡预填改写失败不连坐（骨架已落盘，prefill-refresh 可补） */ }
        }
        if (result.created.length > 0) {
          const tcSetKeys = new Set(Object.keys(sets));
          const tcIdSummary = (field, ids) => {
            if (tcSetKeys.has(field)) return '（--set 显式覆盖，预填不碰）';
            return ids.length > 0 ? `[${ids.join(', ')}]` : '（源未就绪留 [] + 提示行）';
          };
          console.log(`   ids 预填：requirement_ids ${tcIdSummary('requirement_ids', tcPrefillIds.requirementIds)} / decision_ids ${tcIdSummary('decision_ids', tcPrefillIds.decisionIds)}——预填≠结论，核对后删注。`);
        }
        // 平台模式产物双写镜像（坑 platform-init-artifact-daemon-dir-only 同族，2026-09-10 驾驭
        // 小结第六批①，用户实证 taskcard --all 落 daemon 镜像「中间一度两份副本」）：agent 本地
        // （pointer 态、非显式 --spec-dir）生成的卡片即时镜像主仓 changeDir——不再等 spec-sync
        // 回程。镜像失败不阻断（镜像根照写，spec-sync 仍是兜底）。
        if (result.created.length > 0 && existsSync(join(dir, '.sillyspec-platform.json')) && !specDir) {
          try {
            const { mirrorPlatformArtifactToMainRepo } = await import('./run/shared.js');
            const changesAbs = join(tcPlatformSpecDir, 'changes', tcName);
            for (const created of result.created) {
              const rel = relative(changesAbs, created).split('\\').join('/');
              if (!rel || rel.startsWith('..')) continue;
              try {
                mirrorPlatformArtifactToMainRepo({
                  cwd: dir, changeName: tcName, file: rel,
                  content: readFileSync(created, 'utf8'),
                  platformBase: tcPlatformSpecDir, ensureParentDir: true,
                });
              } catch { /* 单卡镜像失败不连坐 */ }
            }
          } catch { /* 镜像链路异常不阻断主命令 */ }
        }
        for (const f of result.created) console.log(`✅ 已生成: ${f}`);
        for (const f of result.skipped) console.log(`⏭️  已存在，跳过（--force 覆盖）: ${f}`);
        if (result.created.length > 0) {
          console.log(`   下一步：用 Edit tool 填充占位符（allowed_paths/goal/implementation/acceptance/verify/constraints），勿用 Write 整文件重写。`);
        }
      } catch (e) {
        console.error(`❌ ${e.message}`);
        process.exit(1);
      }
      break;
    }
    case 'change-rename': {
      const oldName = filteredArgs[1];
      const newName = filteredArgs[2];
      if (!oldName || !newName) {
        console.error('❌ 用法: sillyspec change-rename <旧变更名> <新变更名>');
        process.exit(1);
      }
      // F6 路径穿越消毒：renameChange 会 mv changes/<old> → changes/<new>，名含 ../ 会逃出 changes/。
      // 日期前缀门禁（brainstorm step6 规则 CLI 化）：改名产生的新名必须 YYYY-MM-DD-<描述>
      // （2026-09-11 实证：friction-signal-hint 重命名丢前缀被静默物化）。
      try {
        assertSafeChangeName(oldName, '旧变更名');
        assertSafeChangeName(newName, '新变更名');
        assertDatedChangeName(newName, '新变更名');
      } catch (e) {
        console.error(`❌ ${e.message}`);
        process.exit(2);
      }
      const pm = new ProgressManager({ specDir: resolvePlatformSpecDir(dir, specDir) });
      pm.renameChange(dir, oldName, newName);
      break;
    }
    case 'change-delete': {
      // 2026-08-30 用户反馈①：一等删除路径——此前删变更靠 git rm + 借道幽灵清理，
      // 且幽灵清理把删除行写成 archived，DB 无法区分归档与删除。两段式（默认 dry-run）。
      // 变更名：位置参数（对齐 change-rename）或 --change（对齐 gate/derive）二选一。
      let delName = filteredArgs[1];
      if (!delName || delName.startsWith('-')) {
        const idx = filteredArgs.indexOf('--change');
        if (idx >= 0 && filteredArgs[idx + 1]) delName = filteredArgs[idx + 1];
      }
      if (!delName || delName.startsWith('-')) {
        console.error('❌ 用法: sillyspec change-delete <变更名> [--confirm]（或 --change <变更名>）');
        process.exitCode = 2;
        break;
      }
      const delConfirm = filteredArgs.includes('--confirm');
      const { deleteChange } = await import('./change-delete.js');
      const r = await deleteChange({
        cwd: dir,
        specDir: resolvePlatformSpecDir(dir, specDir),
        changeName: delName,
        confirm: delConfirm,
      });
      if (json) {
        console.log(JSON.stringify(r, null, 2));
      } else if (!r.ok) {
        console.error(`❌ ${r.reason}`);
      } else if (r.action === 'dry_run') {
        console.log(`🗑️  变更 ${delName} 待删除（dry-run，未执行）：`);
        if (r.db_row) console.log(`   DB 行：status=${r.db_row.status}${r.already_deleted ? '（已删除，本次仅清残留）' : ` → deleted（与 archived 语义分离，审计可直接区分）`}`);
        else console.log('   DB 行：无（孤儿目录，仅删目录）');
        if (r.dir) console.log(`   目录：${r.dir.path}（${r.dir.files} 个文件，git tracked 文件可从历史回溯）`);
        else console.log('   目录：不存在（仅 DB 行翻 deleted——取代 git rm 后借道幽灵清理的老路径）');
        if (r.worktree) {
          console.log(`   worktree：${r.worktree.mode}${r.worktree.unappliedChanges > 0
            ? `（⚠️ ${r.worktree.unappliedChanges} 个未 apply 变更——删除时保留 worktree 不丢代码，确认废弃后手动 cleanup）`
            : '（将一并清理）'}`);
        }
        if (r.delivery) {
          if (r.delivery.ok) console.log(`   集成交付：${r.delivery.skipped ? '无 master-branch.json（历史 MASTER / 普通变更，不受归档硬门约束）' : '已全部处置（none / fully_merged / waived）'}`);
          else {
            console.log(`   ⛔ 集成交付未处置（--confirm 将拒绝删除，防账本随目录丢失）：${r.delivery.reasons.join('；')}`);
            for (const b of r.delivery.blockers || []) console.log(`      · ${b.repo}: state=${b.state}${(b.pending || []).length ? ` pending=${b.pending.join(',')}` : ''}${(b.reasons || []).length ? `（${b.reasons.join('、')}）` : ''}`);
            console.log('      → 先 sync-main + merge-to-main 合入默认分支，或经正式放弃审批 waive-delivery（审批文件随父包留存）');
          }
        }
        console.log(`\n加 --confirm 执行删除（DB status='deleted' + 移除目录 + 清理 worktree + 暂存 git 删除 + 推平台墓碑）。`);
      } else {
        console.log(`🗑️  变更 ${delName} 已删除：`);
        if (r.db_updated) console.log(`   ✅ DB status='deleted'（与 archived 语义分离，审计可直接区分）`);
        if (r.dir_removed) console.log(`   ✅ 目录已移除（${r.files_removed} 个文件，git 历史可回溯）`);
        for (const w of r.warnings || []) console.log(`   ⚠️ ${w}`);
      }
      process.exitCode = r.ok ? 0 : 1;
      break;
    }
    case 'checkpoint': {
      // 2026-10-28-shadow-checkpoint：影子存档面——task tick 自动落档（refs/sillyspec/
      // checkpoints/<change>），本动词提供列出/预览/读档/清 ref 的人工面。恢复纪律（FR-03）：
      // --restore 必须显式 --yes；先 --diff 同参预览再执行是推荐路径。
      const cpVal = (flag) => {
        const i = filteredArgs.indexOf(flag);
        return i >= 0 && filteredArgs[i + 1] && !String(filteredArgs[i + 1]).startsWith('--')
          ? filteredArgs[i + 1] : null;
      };
      const cpChange = cpVal('--change');
      if (!cpChange) {
        console.error('❌ 用法: sillyspec checkpoint --change <名> [--diff <sha> [--path <p>]] [--restore <sha> [--path <p>|--all] --yes] [--delete-ref]');
        process.exitCode = 2;
        break;
      }
      const { listCheckpoints, previewRestore, restoreCheckpoint, deleteCheckpointRef } = await import('./checkpoint.js');
      const cpDiffSha = cpVal('--diff');
      const cpRestoreSha = cpVal('--restore');
      const pathArgs = [];
      for (let i = 0; i < filteredArgs.length - 1; i++) {
        if (filteredArgs[i] === '--path' && !String(filteredArgs[i + 1]).startsWith('--')) pathArgs.push(filteredArgs[i + 1]);
      }
      const cpAll = filteredArgs.includes('--all');
      const cpYes = filteredArgs.includes('--yes');
      const cpDeleteRef = filteredArgs.includes('--delete-ref');
      if (cpDeleteRef) {
        const okDel = deleteCheckpointRef(dir, cpChange);
        console.log(okDel ? `🗑️  已删除 refs/sillyspec/checkpoints/${cpChange}` : `ℹ️  无 refs/sillyspec/checkpoints/${cpChange}（无可删）`);
        break;
      }
      if (cpDiffSha) {
        try {
          const pv = await previewRestore({ repoRoot: dir, sha: cpDiffSha, paths: pathArgs });
          console.log(pv.stat || '（无差异）');
          if (pv.patch) console.log(pv.patch);
        } catch (e) {
          console.error(`❌ 预览失败：${e && e.message ? e.message : e}`);
          process.exitCode = 1;
        }
        break;
      }
      if (cpRestoreSha) {
        if (!cpYes) {
          console.error(`❌ 恢复需显式 --yes（建议先 --diff 同参预览）：sillyspec checkpoint --change ${cpChange} --diff <sha> [--path p] 再 --restore <sha> --path <p> --yes`);
          process.exitCode = 2;
          break;
        }
        if (!cpAll && pathArgs.length === 0) {
          console.error('❌ 整树恢复需 --all（按路径恢复用 --path <p>，可多次）');
          process.exitCode = 2;
          break;
        }
        const rr = await restoreCheckpoint({ repoRoot: dir, sha: cpRestoreSha, changeName: cpChange, paths: pathArgs, all: cpAll });
        if (rr.ok) console.log(`🗂️  已读档 ${cpRestoreSha.slice(0, 8)} → ${(cpAll ? ['.'] : pathArgs).join(' ')}（仅写工作区，共享暂存区未动）`);
        else { console.error(`❌ ${rr.reason}`); process.exitCode = 1; }
        break;
      }
      const list = await listCheckpoints({ repoRoot: dir, changeName: cpChange });
      if (!list.length) {
        console.log(`ℹ️  变更 ${cpChange} 暂无影子存档（task tick 成功勾选时自动落档；checkpoint.enabled=false 时关闭）`);
        break;
      }
      console.log(`🗂️  变更 ${cpChange} 影子存档链（${list.length} 档，新→旧）：`);
      for (const c of list) {
        const when = new Date(c.ts).toISOString().replace('T', ' ').slice(0, 19);
        console.log(`   ${c.sha.slice(0, 8)}  ${when}  ${c.taskId || '-'}  ${c.files} 文件`);
      }
      console.log(`\n预览：sillyspec checkpoint --change ${cpChange} --diff <sha> [--path p]｜读档：--restore <sha> --path <p> --yes${list.length >= 200 ? '\nℹ️  列表显示截 200 档（仅展示面）——全量走 git：git log --format="%H %s" refs/sillyspec/checkpoints/' + cpChange : ''}`);
      break;
    }
    case 'overlap': {
      // 2026-10-28-overlap-route：target-file 声明重叠仓级查询（advisory 恒 exit 0）——
      // 事前路由信号：检出重叠附 worktree 分流与落地序列指引（不是禁止是分流）。
      const { detectDeclaredOverlaps } = await import('./overlap-detect.js');
      const _specBaseOverlap = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      // T2 2026-12-16-sillyspec-worktree-target-branch task-01 接线 / task-05 落地（R10-e-T2 / D-014@v1）：
      // --against <branch> = 活跃受管子包 design 清单 × 集成分支已交付面（git diff --name-only <base>..<branch>）求交。
      const againstIdx = filteredArgs.indexOf('--against');
      if (againstIdx !== -1) {
        const against = filteredArgs[againstIdx + 1];
        if (!against || String(against).startsWith('--')) {
          console.error('❌ --against <branch> 参数缺失（应为 sillyspec/master/<parentId> 形态的分支名）');
          process.exit(1);
        }
        const mod = await import('./overlap-detect.js');
        if (typeof mod.detectOverlapsAgainstBranch !== 'function') {
          console.error('❌ overlap --against 尚未落地（overlap-detect.js 未导出 detectOverlapsAgainstBranch）');
          process.exit(1);
        }
        let againstRes;
        try {
          againstRes = mod.detectOverlapsAgainstBranch({ cwd: dir, specBase: _specBaseOverlap, branch: against });
        } catch (e) {
          console.error(`❌ overlap --against 失败：${e.message}`);
          process.exit(1);
        }
        const overlaps = Array.isArray(againstRes?.overlaps) ? againstRes.overlaps : [];
        if (json) {
          console.log(JSON.stringify({ overlaps, warnings: againstRes?.warnings || [] }, null, 2));
        } else if (!overlaps.length) {
          console.log(`✅ 活跃子包 design 清单与 ${against} 已交付面无重叠`);
        } else {
          console.log(`⚠️  ${overlaps.length} 个文件既在活跃子包 design 清单、又在 ${against} 已交付面：`);
          for (const o of overlaps) console.log(`   ${o.path} ← ${(o.children || []).join('、')}`);
          console.log('\n分流建议：按依赖顺序排队 apply --target-branch，或先 overlap 裁决后再 apply；apply --check-only --target-branch 会复用同一检测。');
        }
        for (const w of againstRes?.warnings || []) console.warn(`⚠️  ${w}`);
        break;
      }
      let overlaps = [];
      try { overlaps = detectDeclaredOverlaps({ cwd: dir, specBase: resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec') }); }
      catch (e) { console.log(`ℹ️  重叠检测不可用（advisory 面静默退化）：${e && e.message ? e.message : e}`); break; }
      if (!overlaps.length) {
        console.log(`✅ 无 target-file 声明重叠——各活跃变更声明面互不相交（落地零冲突预期）`);
        break;
      }
      console.log(`⚠️  ${overlaps.length} 个文件被多个活跃变更声明（并行改同一文件是冲突地带）：`);
      for (const o of overlaps) {
        console.log(`   ${o.file} ← ${o.changes.join('、')}`);
      }
      console.log(`\n🔀 分流建议：其一转 worktree 形态并行——sillyspec worktree apply <后到变更名>（隔离干活，互不可见互不干扰）。`);
      console.log(`   落地序列（既有机器）：先落地者干净进主线；后落地者 apply --3way 三方合并（同文件不同区域自动过，同段冲突摆出裁决）；并发落地由 main-repo.lock 串行。`);
      console.log(`   确认某方已死：归档后其声明自动退出重叠判定（归档件只读）。`);
      break;
    }
    case 'flow': {
      // R7 切片二：2-调用轻量协议命令族（start/done/amend-draft）——协议必需交互=2。
      // --json 全局透传（2026-10-06-flow-status-json）：该 flag 在上方全局解析段被剥出
      // filteredArgs，flow 族经此收到 {json} 才在真实入口下生效（status 机器可读输出 /
      // start JSON 信封同门，与 gate/derive 族「index 消费全局 flag、显式传子命令」同款形状）
      const flowMod = await import('./flow.js');
      // 2026-12-21-micro-spec-core：flow 族参数（含 --micro / --verify / --check / --authorized / --auto-name
      // 等）经 filteredArgs 原样透传给 cmdFlow（参数解析与文案统一在 src/flow.js cmdFlow）。
      await flowMod.cmdFlow(filteredArgs.slice(1), dir, specDir, { json });
      break;
    }
    case 'workflow': {
      const wfSub = filteredArgs[1];
      if (!wfSub || wfSub === 'help' || wfSub === '--help') {
        console.log(`
SillySpec workflow — 工作流管理

用法:
  sillyspec workflow check <name> [--project <project>] [--json]
  sillyspec workflow list
`);
        break;
      }
      if (wfSub === 'list') {
        const { listWorkflows } = await import('./workflow.js');
        const names = listWorkflows(dir);
        if (names.length === 0) {
          console.log('未找到 workflow 定义（.sillyspec/workflows/*.yaml）');
        } else {
          console.log(`可用 workflow：`);
          for (const name of names) {
            const { loadWorkflow } = await import('./workflow.js');
            const wf = loadWorkflow(dir, name);
            const specVer = wf?.spec_version || wf?.version || '?';
            const mode = wf?.orchestration?.mode || '?';
            const roles = wf?.roles?.length || 0;
            console.log(`  ${name} (spec v${specVer}, ${mode}, ${roles} roles)`);
          }
        }
        break;
      }
      if (wfSub === 'check') {
        const { loadWorkflow, runPostCheck, listWorkflows, saveWorkflowRun } = await import('./workflow.js');
        const wfName = filteredArgs[2];
        if (!wfName) {
          console.error('❌ 请指定 workflow 名称，例如：sillyspec workflow check scan-docs --project sillyspec');
          process.exit(2);
        }
        const wf = loadWorkflow(dir, wfName);
        if (!wf) {
          console.error(`❌ 未找到 workflow: ${wfName}`);
          console.error(`可用 workflow：${listWorkflows(dir).join(', ') || '无'}`);
          process.exit(2);
        }
        // depends_on 校验
        if (wf._validationErrors && wf._validationErrors.length > 0) {
          console.error('❌ workflow YAML 校验失败：');
          for (const err of wf._validationErrors) {
            console.error(`   ${err}`);
          }
          process.exit(2);
        }
        // spec_version 校验
        const specVer = wf.spec_version || wf.version;
        if (!specVer) {
          console.error('❌ workflow YAML 缺少 spec_version 字段');
          process.exit(2);
        }
        const SUPPORTED_SPECS = [1];
        if (!SUPPORTED_SPECS.includes(specVer)) {
          console.error(`❌ 不支持的 spec_version: ${specVer}（支持: ${SUPPORTED_SPECS.join(', ')}）`);
          process.exit(2);
        }
        // 解析 --project
        const projectIdx = filteredArgs.indexOf('--project');
        const project = projectIdx !== -1 && filteredArgs[projectIdx + 1] && !String(filteredArgs[projectIdx + 1]).startsWith("--") ? filteredArgs[projectIdx + 1] : null;
        // 解析 --json（已在顶层解析）
        const isJson = json;
        // 解析 --change
        const changeIdx = filteredArgs.indexOf('--change');
        const changeName = changeIdx !== -1 && filteredArgs[changeIdx + 1] && !String(filteredArgs[changeIdx + 1]).startsWith("--") ? filteredArgs[changeIdx + 1] : null;

        if (!project && wfName !== 'archive-impact') {
          console.error('❌ 请指定 --project，例如：--project sillyspec');
          process.exit(2);
        }

        // 执行检查
        let resolvedWf = wf;
        const placeholders = {};
        if (changeName) placeholders['change-name'] = changeName;
        // 替换占位符
        let jsonStr = JSON.stringify(resolvedWf);
        if (changeName) jsonStr = jsonStr.replace(/<change-name>/g, changeName);
        resolvedWf = JSON.parse(jsonStr);

        const projectName = project || 'sillyspec';
        const result = runPostCheck(resolvedWf, dir, projectName, placeholders);

        if (isJson) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          // 带项目维度前缀的输出（从统一结果对象格式化）
          const lines = [`\n📋 Workflow Post-Check: ${result.workflow} (project: ${result.project})\n`];
          for (const r of (result.roles || [])) {
            const icon = r.status === 'pass' ? '✅' : '❌';
            lines.push(`${icon} [${result.project}] ${r.name} (${r.id})`);
            const roleFailures = (result.failures || []).filter(f => f.role_id === r.id);
            for (const f of roleFailures) {
              lines.push(`   └─ ${f.message}`);
            }
          }
          const wfFailures = (result.workflow_checks || []).filter(c => c.status === 'fail');
          if (wfFailures.length > 0) {
            lines.push('');
            for (const f of wfFailures) {
              lines.push(`❌ [${result.project}] 全局: ${f.detail}`);
            }
          }
          lines.push('');
          if (result.status === 'pass') {
            lines.push('✅ 全部检查通过');
          } else {
            lines.push('❌ 存在失败项');
          }
          console.log(lines.join('\n'));
        }

        // exit code: 0=通过, 1=检查失败, 2=参数/YAML错误
        if (saveWorkflowRunFlag) {
          const saved = saveWorkflowRun(result, { cwd: dir, source: 'cli' });
          if (saved) {
            if (!isJson) console.log(`\n📁 结果已归档：${saved}`);
          }
        }
        process.exit(result.status === 'pass' ? 0 : 1);
      } else {
        const wfSubs = ['check', 'list'];
        const sug = didYouMean(wfSub, wfSubs);
        console.error(`❌ 未知子命令: workflow ${wfSub}`);
        if (sug) console.error(`   你是想输入「workflow ${sug}」吗？`);
        console.error(`   可用子命令：${wfSubs.join(' | ')}（运行 sillyspec workflow 查看用法）`);
        process.exit(1);
      }
      break;
    }
    case 'modules': {
      const modulesSub = filteredArgs[1];
      if (!modulesSub || modulesSub === 'help' || modulesSub === '--help') {
        console.log(`
SillySpec modules — 模块文档管理

用法:
  sillyspec modules rebuild [--force]  从模块卡片 + 源码重建 _module-map.yaml（默认 dry-run 预览，--force 才覆盖）
  sillyspec modules status         显示模块索引状态
  sillyspec modules migrate        旧格式模块文档迁移到新格式
  sillyspec modules resolve --change <名> [--spec-dir <path>] [--json]
                                   per-task 模块卡级联解析（跨全部 _module-map.yaml 最长前缀匹配，
                                   子项目细卡优先于根层大卡）——execute 加载上下文同源注入
  sillyspec modules split-changelog [--force]
                                   把模块卡「变更索引」历史段迁出到 <module>.changelog.md sidecar
                                   （默认 dry-run 预览，--force 才写入；治大卡单调膨胀）
`);
        break;
      }
      if (modulesSub === 'rebuild') {
        const { rebuildModuleMap } = await import('./modules.js');
        const isForce = filteredArgs.includes('--force');
        await rebuildModuleMap(dir, { force: isForce });
      } else if (modulesSub === 'status') {
        const { showModuleStatus } = await import('./modules.js');
        await showModuleStatus(dir);
      } else if (modulesSub === 'migrate') {
        const { migrateModuleDocs } = await import('./modules.js');
        await migrateModuleDocs(dir);
      } else if (modulesSub === 'split-changelog') {
        const { splitChangelog } = await import('./modules.js');
        const scForce = filteredArgs.includes('--force');
        splitChangelog(dir, { force: scForce });
      } else if (modulesSub === 'resolve') {
        // per-task 模块卡级联解析（token 成本优化 P0a）：execute「加载上下文」步的
        // {MODULE_RESOLVE_TABLE} 注入同源；独立命令供 agent/人随时查（细卡优先，防整读大卡）
        const mrChangeIdx = args.indexOf('--change');
        const mrChange = mrChangeIdx >= 0 && args[mrChangeIdx + 1] && !String(args[mrChangeIdx + 1]).startsWith("--") ? args[mrChangeIdx + 1] : null;
        if (!mrChange) {
          console.error('用法: sillyspec modules resolve --change <名> [--spec-dir <path>] [--json]\n  输出 per-task 最优模块卡表（跨全部 _module-map.yaml 最长前缀匹配，细卡优先）');
          process.exit(2);
        }
        assertSafeChangeName(mrChange, '--change 变更名');
        const mrSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
        const { resolveChangeModuleCards, renderModuleResolveTable } = await import('./module-resolve.js');
        if (json) {
          // 全局解析器把 --json 收进顶层 json 变量、不进 filteredArgs——查 filteredArgs 恒 false（ql-20260911-029）
          const r = resolveChangeModuleCards({ cwd: dir, specBase: mrSpecBase, changeName: mrChange });
          console.log(JSON.stringify(r, null, 2));
        } else {
          console.log(renderModuleResolveTable({ cwd: dir, specBase: mrSpecBase, changeName: mrChange }));
        }
      } else {
        const modSubs = ['rebuild', 'status', 'migrate', 'resolve', 'split-changelog'];
        const sug = didYouMean(modulesSub, modSubs);
        console.error(`❌ 未知子命令: modules ${modulesSub}`);
        if (sug) console.error(`   你是想输入「modules ${sug}」吗？`);
        console.error(`   可用子命令：${modSubs.join(' | ')}（运行 sillyspec modules 查看用法）`);
        process.exit(1);
      }
      break;
    }
    case 'local': {
      // 本地配置探测（task-04 / D-001@v1）：纯 fs 嗅探项目类型 → 生成 local.yaml。
      // 轻量独立路由，不跑 scan、不消耗 token。探测逻辑归属 local-detect.js（task-02）。
      const localSubCmd = filteredArgs[1];
      // register-repo（2026-08-21 审计项④）：跨仓 repo key 注册命令化。此前靠 agent 手编
      // local.yaml repos: 段（正是 agent 满目录找/根目录乱建 local.yaml 的上游）；execute
      // 启动 fail-closed 报错已列出缺的 key，本命令外科手术式写入——只动 repos: 段，
      // 注释/凭据段逐行保留。写目标解析 worktree→主仓（config-cat.js 同源候选链）。
      if (localSubCmd === 'register-repo') {
        const rrKey = filteredArgs[2];
        const rrPath = filteredArgs[3];
        if (!rrKey || !rrPath || rrPath.startsWith('-')) {
          console.error('用法: sillyspec local register-repo <key> <path>\n  注册跨仓仓到 local.yaml repos: 段（跨仓 task 卡 repo: 的 key 必须先注册，execute 启动 fail-closed 校验）\n  key 限字母数字._-；path 为跨仓仓根目录（相对路径按当前 cwd 解析，须是 git 仓）；main 隐式不用注册');
          process.exit(2);
        }
        let rrSpecBase = null;
        try {
          rrSpecBase = resolvePlatformSpecDir(dir, specDir);
        } catch (e) {
          // fail-closed：平台 pointer 异常时不盲写（写错 local.yaml 比不写更糟），报修复引导
          console.error(`❌ 无法解析 local.yaml 目标路径（平台指针异常）: ${e.message}`);
          process.exit(1);
        }
        const absRepo = resolve(rrPath);
        if (!existsSync(absRepo)) {
          console.error(`❌ 路径不存在: ${absRepo}`);
          process.exit(1);
        }
        if (!(await import('./git-helper.js')).gitQuiet(absRepo, ['rev-parse', '--git-dir'])) {
          console.error(`❌ 不是 git 仓库: ${absRepo}（repos: 段注册的跨仓仓必须可 rev-parse，MultiRepoContext 会在其中跑 git）`);
          process.exit(1);
        }
        const { resolveLocalYamlWriteTarget } = await import('./config-cat.js');
        // 坑 register-repo-specbase-split-brain（2026-09-15 wp 平台模式会话实证）：specBase
        // 优先的写候选链在平台模式下命中平台 spec 根 local.yaml，而 repos: 段的全部读侧
        // （execute MultiRepoContext / worktree-cross / run shared）恒读 <cwd>/.sillyspec/local.yaml
        // ——注册写进 spec 根 = 死配置，execute 启动 fail-closed 报未注册，agent 只能试出
        // --spec-dir 指向项目 .sillyspec 才能绕过。修复：默认（无显式 --spec-dir）写目标走
        // 读侧对齐链（不喂 specBase，cwd 祖先链命中项目 local.yaml，worktree 自动反推主仓）；
        // 显式 --spec-dir 是用户明示选择，仍尊重。
        const target = resolveLocalYamlWriteTarget(dir, specDir ? { specBase: rrSpecBase } : {});
        const { registerRepoInLocalYaml } = await import('./local-register.js');
        let rrResult;
        try {
          rrResult = await registerRepoInLocalYaml(target.path, rrKey, absRepo);
        } catch (e) {
          console.error(`❌ 注册失败: ${e.message}`);
          process.exit(1);
        }
        const verb = rrResult.replaced ? '已更新（覆盖旧路径）' : '已注册';
        console.log(`✅ repos.${rrKey} ${verb}: ${absRepo.replace(/\\/g, '/')}`);
        console.log(`   写入: ${target.path}${rrResult.fileCreated ? '（新建文件）' : ''}${rrResult.sectionCreated ? '（新建 repos: 段）' : ''}`);
        // 同坑提醒：平台 spec 根也躺着一份 local.yaml 时，其 repos: 段不生效（读侧只读项目侧）
        // ——不Dual写（两份各自演化=再分裂），只提示用户那份是死配置可清理
        if (!specDir && rrSpecBase) {
          const altYaml = join(rrSpecBase, 'local.yaml');
          try {
            if (existsSync(altYaml) && resolve(altYaml) !== resolve(target.path)) {
              console.warn(`⚠️  平台 spec 根另有一份 local.yaml（${altYaml}）——repos: 注册只在项目 local.yaml 生效（execute 等读侧只读项目侧），spec 根那份的 repos: 段是死配置`);
            }
          } catch { /* 提醒失败不影响注册结果 */ }
        }
        console.log('   查看: sillyspec config cat（真实配置）; main 隐式=主仓不用注册');
        break;
      }
      if (localSubCmd !== 'detect') {
        console.error('用法: sillyspec local detect [--dir <path>]\n       sillyspec local register-repo <key> <path>\n  detect: 纯 fs 嗅探项目类型并生成 local.yaml（不跑 scan、零 token）\n  register-repo: 注册跨仓仓到 local.yaml repos: 段（外科手术式写入，其余内容保留）');
        process.exit(2);
      }

      const detected = (await import('./local-detect.js')).detectLocalYaml(dir);
      const specRoot = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const localYamlPath = join(specRoot, 'local.yaml');

      if (existsSync(localYamlPath)) {
        console.log(`ℹ️  local.yaml 已存在，跳过: ${localYamlPath}`);
        break;
      }

      // 序列化单源 = local-detect.renderLocalYamlSkeleton（与 init 缺省生成共用，防两处模板漂移）
      const yamlText = (await import('./local-detect.js')).renderLocalYamlSkeleton(detected);

      // 原子写（tmp + rename + Windows EPERM 重试），避免半截 local.yaml
      mkdirSync(specRoot, { recursive: true });
      writeAtomicSync(localYamlPath, yamlText);

      console.log(`✅ 已生成 local.yaml (type: ${detected.project.type})`);
      console.log(`   路径: ${localYamlPath}`);
      break;
    }
    case 'config': {
      // local.yaml 键发现缺口（2026-08-11）：键散落 ~10 个 reader，外部项目 agent 无从得知。
      // config schema 把全部已知键 + 生效状态 + 读取点打印出来，堵住发现缺口。
      // 数据源唯一 = src/config-schema.js（与 init 落盘的 local.yaml.example 同源）。
      const configSub = filteredArgs[1];
      const wantHelp = configSub === 'help' || configSub === '--help' || configSub === '-h';
      const isSchema = !configSub || configSub === 'schema';
      if (wantHelp) {
        console.log(`
SillySpec config — local.yaml 配置键速查

用法:
  sillyspec config                打印 local.yaml 全部已知键（人类可读树，默认）
  sillyspec config schema         同上（显式子命令）
  sillyspec config --json         机读 JSON（程序化消费）
  sillyspec config schema --json  同上
  sillyspec config cat            读取 local.yaml 实际内容（候选链：spec 根 → cwd 祖先链 →
                                  git common-dir 主仓根；worktree 内 .sillyspec 是 checkout
                                  副本无此文件，cat 自动解析到主仓）
  sillyspec config cat --json     机读 JSON（dir/path/source/content；未找到退出 1）
  sillyspec config known-failures list           列 known_failures 豁免键
  sillyspec config known-failures add <key…>     增豁免键（行级手术保注释、原子写；坏 YAML 拒改）
  sillyspec config known-failures remove <key…>  删豁免键（未命中静默忽略）
  sillyspec config validate [--json]             逐键校验 local.yaml（错误 exit 1；缺文件=零配置可用 exit 0）

说明:
  - 数据源：src/config-schema.js（唯一真相；reader 见各键「读取点」）
  - 键分两类：【生效】配了即生效；【声明但未接线】代码/JSDoc 提及但无 reader，配了不生效
  - 脱敏示例文件：sillyspec init 生成 local.yaml.example（可提交；真实 local.yaml 是 gitignored）
  - local.yaml 恒在 .sillyspec/ 下——项目根目录没有这个文件，别去那里找（写 .sillyspec/
    之外的同名文件会被 hook 拦截）
`);
        break;
      }
      // config cat（2026-08-21 root-local-yaml 治理）：schema 只列键不含值，agent 拿实际配置
      // 只能翻文件——worktree 内 .sillyspec 是 checkout 副本（gitignored 的 local.yaml 不随
      // checkout 出现），找不到就漂去项目根乱找/乱建。cat = 唯一权威读取口，按「文件存在」
      // 解析真实路径（config-cat.js：spec 根 → cwd 祖先链 → git common-dir 主仓根）。
      // agent 本就有 shell 权限可自行 cat，CLI 回显明文不增加暴露面。
      if (configSub === 'cat') {
        let specBase = null
        try { specBase = resolvePlatformSpecDir(dir, specDir) } catch { /* 平台 pointer 异常 → 走祖先链（真实 reader 各自 fail-closed，cat 只读不加重） */ }
        const { resolveLocalYaml, redactLocalYaml } = await import('./config-cat.js')
        const r = resolveLocalYaml(dir, { specBase })
        if (json) {
          const payload = { cmd: 'config cat', dir: resolve(dir), exists: r.exists, path: r.path, source: r.source, searched: r.searched }
          if (r.exists) payload.content = redactLocalYaml(readFileSync(r.path, 'utf8'))
          console.log(JSON.stringify(payload, null, 2))
          if (!r.exists) process.exitCode = 1
          break
        }
        if (!r.exists) {
          console.error(`📭 未找到 local.yaml（候选链均无此文件：${r.searched.slice(0, 3).join(' ; ')} …）`)
          console.error('   注意：local.yaml 恒在 .sillyspec/ 下，项目根目录没有这个文件。')
          console.error('   生成：sillyspec local detect（本地嗅探）/ sillyspec platform connect（平台凭据）')
          console.error('   可用键清单：sillyspec config schema')
          process.exitCode = 1
          break
        }
        console.log(`📄 ${r.path}（来源：${r.source}）`)
        const content = redactLocalYaml(readFileSync(r.path, 'utf8'))
        process.stdout.write(content)
        if (!content.endsWith('\n')) process.stdout.write('\n')
        break;
      }
      // config validate（2026-10-23-config-validate-skill）：逐键校验（schema 单一源；YAML/
      // 类型/枚举/段内必填凭据闭合，未知键警告）——agent 写完配置的硬验证门（技能末步=本命令
      // exit 0 才算完成）；缺文件=零配置可用 info exit 0（69 键仅凭据族真必填）。
      if (configSub === 'validate') {
        let specBase = null
        try { specBase = resolvePlatformSpecDir(dir, specDir) } catch { /* 同 cat：pointer 异常走祖先链 */ }
        const { cmdConfigValidate } = await import('./config-validate.js')
        const exitCode = cmdConfigValidate({ dir, specBase, json })
        process.exitCode = exitCode
        break;
      }
      // config known-failures（2026-10-21-p0-p1-hardening FR-07 / dsh z2 实证：known_failures
      // 无 CLI 管理面 → agent 手改 local.yaml，PS5.1 编码把 50KB 文件写成 mojibake 等用户
      // 2h13m）。行级增删查：保注释、原子写、坏 YAML 拒改——消灭手改场景。
      if (configSub === 'known-failures') {
        let specBase = null
        try { specBase = resolvePlatformSpecDir(dir, specDir) } catch { /* 同 cat：pointer 异常走祖先链 */ }
        const { resolveLocalYaml } = await import('./config-cat.js')
        const located = resolveLocalYaml(dir, { specBase })
        const { runKnownFailuresCommand } = await import('./config-known-failures.js')
        const verb = filteredArgs[2];
        const keys = filteredArgs.slice(3).filter((a) => a && !a.startsWith('--'));
        const exitCode = runKnownFailuresCommand({
          yamlPath: located.exists ? located.path : join(dir, '.sillyspec', 'local.yaml'),
          exists: located.exists,
          verb, keys, json,
        });
        process.exitCode = exitCode;
        break;
      }
      if (!isSchema) {
        const sug = didYouMean(configSub, ['schema', 'cat', 'validate', 'known-failures']);
        console.error(`❌ 未知子命令: config ${configSub}`);
        if (sug) console.error(`   你是想输入「config ${sug}」吗？`);
        console.error('用法: sillyspec config [schema|cat|validate|known-failures] [--json]   打印配置键 / 读内容 / 校验 / 管理 known_failures 键');
        process.exit(2);
      }
      const { renderSchemaHuman, renderSchemaJson } = await import('./config-schema.js');
      if (json) console.log(renderSchemaJson());
      else console.log(renderSchemaHuman());
      break;
    }
    case 'runtime': {
      // D2：.runtime/ 产物索引。CLI 往 .runtime/ 写各种证据/状态文件（db、doctor-diagnosis、
      // workflow-runs、user-inputs…），却没有命令让 agent 一眼看到「我手上有哪些产物」。
      // 多会话/压缩后尤其痛：上轮写的证据文件，下轮不知去哪找。纯只读枚举，不写盘。
      const runtimeSubCmd = filteredArgs[1];
      if (runtimeSubCmd && runtimeSubCmd !== 'list') {
        const sug = didYouMean(runtimeSubCmd, ['list']);
        console.error(`❌ 未知子命令: runtime ${runtimeSubCmd}`);
        if (sug) console.error(`   你是想输入「runtime ${sug}」吗？`);
        console.error('用法: sillyspec runtime list   枚举 .sillyspec/.runtime/ 产物（只读）');
        process.exit(2);
      }
      const specRoot = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const runtimeDir = join(specRoot, '.runtime');
      if (!existsSync(runtimeDir)) {
        if (json) { console.log(JSON.stringify({ runtimeDir, exists: false, artifacts: [] }, null, 2)); break; }
        console.log(`📭 无 .runtime/ 目录（${runtimeDir}）——尚未产生任何运行时产物。`);
        break;
      }
      // 已知产物 → 用途说明。agent 据此判断每份产物能否作为证据/该读哪个。
      const KNOWN = {
        'sillyspec.db': '进度库 SQLite（stages/steps/changes 表）',
        'sillyspec.db.bak': '进度库备份（sql.js 时代写前快照遗留，node:sqlite 不再写入，仅 _openWithFallback 向后兼容恢复用）',
        'sillyspec.db.schema-version': '进度库 schema 版本标记',
        'doctor-diagnosis.json': 'doctor --json 结构化诊断快照（可再生，落 temp/ 子目录）',
        'doctor-dumps': 'doctor --dump-db 取证输出目录',
        'workflow-runs': 'workflow check --save 归档目录',
        'scan-guard.json': 'scan 覆盖保护记录（2026-10-18 起落 state/ 子目录）',
        'quick-sessions': 'quick 会话记录目录',
        'quick-guard.json': 'quick baseline 守卫（旧位置）',
        'worktrees': 'worktree meta（hooks 侧）',
        'user-inputs.md': '步骤输出/输入历史追加日志',
        'agent-session-log.json': '本地 agent 会话日志登记留底（run 命令自动 REST 上报平台 POST /api/agent-logs，见 docs/platform-agent-log-protocol.md）',
        'current-quick-run-id': '当前 quick sessionId 指针（--done 无 --change 时 fallback）',
        'scan-runs': '平台模式 scan/workflow 取证目录',
        'artifacts': '派生产物目录（init 预建）',
        'contract-artifacts': 'execute endpoint 契约产物（sillyspec validate-artifacts 读取；verify 阶段已退役）',
        'verify-runs': '收口门禁取证目录（目录名保留历史兼容——verify 阶段已退役）：archive 首步收口实测 test-result.json + gate-last-<change>.json 稳定锚点；sillyspec gate last --change <名> 直读锚点与 blocked 明细',
        'history': '历史记录目录（init 预建）',
        'logs': '日志目录（init 预建）',
        'templates': '工作流模板目录（init 预建）',
        'state': '按 change 命名的派生状态目录（watcher 事件流/账本/冲突标记等，归档时随变更精确回收）',
        'temp': '可随时整体删除的临时产物（日志/db 备份/锁残留 tmp——删后自动重建，无状态语义）',
      };
      let entries;
      try {
        entries = readdirSync(runtimeDir, { withFileTypes: true });
      } catch (e) {
        console.error(`❌ 读取 .runtime/ 失败: ${e.message}`);
        process.exit(1);
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      if (json) {
        console.log(JSON.stringify({
          runtimeDir, exists: true,
          artifacts: entries.map(e => ({ name: e.name, type: e.isDirectory() ? 'dir' : 'file', desc: KNOWN[e.name] || null })),
        }, null, 2));
        break;
      }
      console.log(`📂 .runtime/ 产物（${runtimeDir}）`);
      if (entries.length === 0) { console.log('   （空目录）'); break; }
      for (const e of entries) {
        const kind = e.isDirectory() ? '📁' : '📄';
        const desc = KNOWN[e.name] ? `  — ${KNOWN[e.name]}` : '';
        console.log(`   ${kind} ${e.name}${desc}`);
      }
      const unknown = entries.filter(e => !KNOWN[e.name]);
      if (unknown.length > 0) {
        console.log(`\n   （${unknown.length} 项未登记：${unknown.map(e => e.name).join(', ')}）`);
      }
      break;
    }
    case 'pull': {
      // X2（task-14 / design §7.1 §7.4 / FR-07 / FR-08）：拉取服务器 spec 整树快照。
      // 注意与 platform pull（进度六表 DB import，多机进度同步）语义正交——本命令操作
      // .sillyspec 文件树；命名 pull --spec 显式区分，防误用。
      const pullSpecArgs = filteredArgs.slice(1);
      const pullWantsHelp = pullSpecArgs.length === 0
        || pullSpecArgs.includes('help') || pullSpecArgs.includes('--help') || pullSpecArgs.includes('-h');
      const pullWantsSpec = pullSpecArgs.includes('--spec');
      const printPullSpecHelp = () => console.log(`
SillySpec pull — 拉取服务器 spec 快照到本地（X2 / FR-07）

用法:
  sillyspec pull --spec [--force] [--restore-deleted]

说明:
  从 SillyHub 平台拉取当前工作区的 .sillyspec 整树快照（tar 解压到 specDir，
  含 tar 顶层 PLATFORM-BUNDLE.json 快照元数据，可离线辨认快照新旧）。
  覆盖语义：specDir 为空 → 直接解压；非空 → 必须加 --force 整树替换
  （先删除本地整棵 .sillyspec 再解包——.runtime（进度 DB）等本地文件会一并丢失；
  --force 保留连接凭据 local.yaml（服务端 bundle 恒排除它），覆盖后无需重新 connect；
  崩溃安全：覆盖前凭据先备份为 .sillyspec.local.yaml.bak，成功后自动清理，
  中途失败可从该备份文件恢复）。

  ⚠️ 快照语义：拉取的是服务器「打包时刻」的快照，非实时镜像——
     本命令不自动同步、不在会话中自动刷新；拉取后本地的改动仍需正常推送。
     daemon 模式下任务/会话开始时会按 spec_version 自动取新，无需手动跑本命令。

  防复活抑制（默认开启）：本地已删除、但删除尚未同步到服务器的文件（基线快照有、
     盘面无），不会从快照写回本地（防「同步失败窗口内删除的任务卡被服务器旧文件复活」）；
     确要从快照恢复这类文件用 --restore-deleted（纯快照回放语义）。

  拉取进度六表（多机进度同步）请用：sillyspec platform pull [--change <name>]
`);
      if (pullWantsHelp || !pullWantsSpec) {
        printPullSpecHelp();
        if (!pullWantsHelp) {
          console.error('❌ 缺少 --spec（本命令拉取 spec 整树快照；进度六表拉取用 sillyspec platform pull）');
          process.exit(1);
        }
        break;
      }

      const pullSpecForce = pullSpecArgs.includes('--force');
      // 防复活抑制（坑 spec-tree-file-resurrect）的显式恢复通道：默认把「基线有、盘面无」的
      // 本地已删文件挡在快照回放外（删除 op 未上行成功时不被服务器旧文件复活）；
      // --restore-deleted = 用户显式意志优先，恢复纯快照回放语义。
      const pullSpecRestoreDeleted = pullSpecArgs.includes('--restore-deleted');
      // FR-02 / D-001：--force 只确认整树替换，本地改动仲裁保持生效；放弃仲裁需显式 --overwrite-local。
      const pullSpecOverwriteLocal = pullSpecArgs.includes('--overwrite-local');
      const syncModule = await import('./sync.js');
      // 未连接明确提示不崩（对齐 platform pull :2289 先例）
      const smForSpecPull = new syncModule.SyncManager(dir);
      if (!smForSpecPull._getPlatform()) {
        console.error('❌ 未连接平台，请先 sillyspec platform connect');
        process.exit(1);
      }
      const specR = await syncModule.pullSpecBundle(dir, { force: pullSpecForce, specDir, restoreDeleted: pullSpecRestoreDeleted, overwriteLocal: pullSpecOverwriteLocal });
      if (specR.ok && specR.pulled) {
        console.log(`✅ 已拉取 spec 快照 → ${specR.specDir}${specR.specVersion ? `（平台 spec_version: ${specR.specVersion}）` : ''}`);
        console.log('   快照语义：打包时刻快照非实时，无自动同步；本地后续改动仍需正常推送。');
        if (Array.isArray(specR.resurrectSkipped) && specR.resurrectSkipped.length > 0) {
          console.log('   防复活抑制已生效：本地已删除文件未从快照恢复（基线有、盘面无=本地删除尚未上行成功，抑制防被服务器旧文件复活）；确要从快照恢复用 --restore-deleted。');
        }
        if (Array.isArray(specR.keptLocal) && specR.keptLocal.length > 0) {
          const names = specR.keptLocal.slice(0, 5).map((k) => k.path).join('、');
          console.log(`   ⚠️ 本地有未同步改动已保留 ${specR.keptLocal.length} 个文件（未被快照覆盖）：${names}${specR.keptLocal.length > 5 ? ' 等' : ''}`);
          console.log('   如确认以服务器快照为准：加 --force 重跑；或先提交/推送本地改动。');
        }
      } else if (/非空/.test(specR.reason || '')) {
        console.error(`❌ ${specR.reason}`);
        console.error('   确认整树替换请加 --force（先删除本地 .sillyspec 整树再解包，进度 DB 等本地文件一并丢失；连接凭据 local.yaml 保留，无需重新 connect）');
        process.exit(1);
      } else {
        console.error(`❌ 拉取 spec 快照失败: ${specR.reason || '未知'}`);
        process.exit(1);
      }
      break;
    }
    case 'watcher': {
      // 哨兵告警可视化出口（2026-09-23 quick / 1a91587c 后续件）：watcher 落的
      // watcher-events-<change>.jsonl 是事件唯一真相源，此前只能人肉 grep。纯只读查询 +
      // 可选 --follow 轮询；不改 applySentinelRules、不做平台推送、不加新事件类型。
      // 子命令面：alerts；预留名（勿占）：events（原始流格式化）/ tail（时间窗过滤）。
      const watcherSub = filteredArgs[1];
      if (watcherSub !== 'alerts' && watcherSub !== 'timeline') {
        const sug = didYouMean(watcherSub || '', ['alerts', 'timeline']);
        console.error(`❌ 未知子命令: watcher ${watcherSub || '(空)'}`);
        if (sug) console.error(`   你是想输入「watcher ${sug}」吗？`);
        console.error('用法: sillyspec watcher alerts --change <名> [--all] [--follow] [--runtime-root <路径>]');
        console.error('      sillyspec watcher timeline --change <名> [--runtime-root <路径>]');
        process.exit(2);
      }
      // ── timeline 子命令（2026-09-26-watcher-timeline）：变更合成时间线只读出口 ──
      // 三源 join（事件流 × tasks.md × git 提交锚）在 src/timeline.js 纯函数层；此处只做
      // I/O 接线（runtimeRoot 解析与 alerts 同源；change 目录活跃>归档双路径探测）。
      if (watcherSub === 'timeline') {
        const tRest = filteredArgs.slice(2);
        let tChange = null;
        let tRuntimeRootFlag = null;
        for (let i = 0; i < tRest.length; i++) {
          if (tRest[i] === '--change' && tRest[i + 1]) tChange = tRest[++i];
          else if (tRest[i] === '--runtime-root' && tRest[i + 1]) tRuntimeRootFlag = resolve(tRest[++i]);
        }
        if (!tChange) {
          console.error('❌ watcher timeline 需要 --change <变更名>');
          console.error('用法: sillyspec watcher timeline --change <名> [--runtime-root <路径>]');
          process.exit(2);
        }
        assertSafeChangeName(tChange, '变更名');
        const { resolveRuntimeRoot } = await import('./run/shared.js');
        const { readWatcherEvents } = await import('./watcher.js');
        const { loadChangeTasks, readBirthTs, resolveCommitAnchors, parseTaskLines, renderTimeline } = await import('./timeline.js');
        const tSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
        const tPlatformOpts = resolvePlatformOpts(dir, specDir);
        const tRuntimeRoot = resolveRuntimeRoot({ runtimeRoot: tRuntimeRootFlag || (tPlatformOpts && tPlatformOpts.runtimeRoot) || null }, tSpecBase);
        let tRes = readWatcherEvents({ runtimeRoot: tRuntimeRoot, change: tChange });
        let tSourceNote = '';
        if (!tRes.exists) {
          // 归档包烤制副本回退（2026-09-28-archive-timeline-bake）：本机 .runtime 无事件流（跨机
          // clone / 机本位清理）时读归档包内 watcher-events.jsonl 副本——时间线不随 .runtime 存活消失；
          // 副本也缺失时保持既有 exit 2 提示语义。
          const tBakedPath = join(tSpecBase, 'changes', 'archive', tChange, 'watcher-events.jsonl');
          const tBaked = readWatcherEvents({ path: tBakedPath });
          if (tBaked.exists) {
            tRes = tBaked;
            tSourceNote = `（事件源：归档包烤制快照 ${tBakedPath}——本机 .runtime 无事件流）`;
          }
        }
        if (!tRes.exists) {
          console.error(`📭 ${tChange} 无事件流（未跑过 watcher），无从合成时间线`);
          console.error(`   事件流路径：${runtimeStatePath(tRuntimeRoot, `watcher-events-${tChange}.jsonl`)}；活跃变更跑任意 flow/run 命令会拉起 watcher`);
          process.exit(2);
        }
        const { changeDir, tasksMd, tickLog } = loadChangeTasks(tSpecBase, tChange);
        const tasks = tasksMd ? parseTaskLines(tasksMd) : null;
        let tier = null;
        if (changeDir) {
          try {
            const m = /^tier:\s*(\S+)/m.exec(readFileSync(join(changeDir, 'flow-state.yaml'), 'utf8'));
            if (m) tier = m[1];
          } catch { /* 缺 flow-state（头脑风暴预段等）按未知 */ }
        }
        const { gitQuiet } = await import('./git-helper.js');
        // 锚收敛（2026-10-14-timeline-ticktime-anchor-scope）：change 参进锚解析——消息不含本变更
        // 名的提交不参与任务行锚定（跨变更 token 撞车防线）；事件时间轴不受影响。
        const anchors = resolveCommitAnchors(tRes.events, (hash) => {
          const out = gitQuiet(dir, ['log', '-1', '--format=%h%x1f%aI%x1f%B', hash]);
          if (typeof out !== 'string' || !out.trim()) return null;
          const sep = out.indexOf('\x1f');
          const rest = out.slice(sep + 1);
          const sep2 = rest.indexOf('\x1f');
          return { hash: out.slice(0, sep), dateISO: rest.slice(0, sep2), message: rest.slice(sep2 + 1) };
        }, tChange);
        console.log(renderTimeline({ change: tChange, events: tRes.events, tasks, anchors, birthTs: readBirthTs(changeDir), tier, tickLog }));
        if (tSourceNote) console.log(tSourceNote);
        break;
      }
      const wRest = filteredArgs.slice(2);
      let wChange = null;
      let wRuntimeRootFlag = null;
      let wAll = false;
      let wFollow = false;
      for (let i = 0; i < wRest.length; i++) {
        if (wRest[i] === '--change' && wRest[i + 1]) wChange = wRest[++i];
        else if (wRest[i] === '--runtime-root' && wRest[i + 1]) wRuntimeRootFlag = resolve(wRest[++i]);
        else if (wRest[i] === '--all') wAll = true;
        else if (wRest[i] === '--follow') wFollow = true;
      }
      if (!wChange) {
        console.error('❌ watcher alerts 需要 --change <变更名>（事件流按变更名分文件）');
        console.error('用法: sillyspec watcher alerts --change <名> [--all] [--follow] [--runtime-root <路径>]');
        process.exit(2);
      }
      assertSafeChangeName(wChange, '变更名');
      const { resolveRuntimeRoot } = await import('./run/shared.js');
      const { readWatcherEvents, watcherEventsPath } = await import('./watcher.js');
      // runtimeRoot 解析与 watcher.js spawnWatcher 同源：--runtime-root flag > 平台指针
      // runtimeRoot > specBase/.runtime（resolveRuntimeRoot 单点收敛）。
      const wSpecBase = resolvePlatformSpecDir(dir, specDir) || join(dir, '.sillyspec');
      const wPlatformOpts = resolvePlatformOpts(dir, specDir);
      const wRuntimeRoot = resolveRuntimeRoot({ runtimeRoot: wRuntimeRootFlag || (wPlatformOpts && wPlatformOpts.runtimeRoot) || null }, wSpecBase);

      const ALERTS_POLL_MS = 2000;
      const fmtLocal = (ts) => {
        const d = new Date(Number(ts));
        if (Number.isNaN(d.getTime())) return String(ts);
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
      };
      // detail 截 80：超长取前 79 列 + 省略号恰好 80 列
      const clip80 = (s) => {
        const t = String(s ?? '');
        return t.length > 80 ? t.slice(0, 79) + '…' : t;
      };
      const fmtRow = (e) => `${fmtLocal(e.ts)} | ${String(e.rule ?? e.kind ?? '').padEnd(12)} | ${clip80(e.detail)}`;
      const fmtStats = (warnN, evN, badN) => `📊 ${warnN} 条告警 / ${evN} 条事件${badN > 0 ? `（跳过 ${badN} 坏行）` : ''}`;

      let wRes = readWatcherEvents({ runtimeRoot: wRuntimeRoot, change: wChange });
      if (!wRes.exists) {
        console.log(`📭 ${wChange} 无事件流（未跑过 watcher）: ${watcherEventsPath(wRuntimeRoot, wChange)}`);
        break;
      }
      console.log(`🕒 watcher alerts — ${wChange}（${wRuntimeRoot}）`);
      console.log(`${'本地时间'.padEnd(19)} | ${wAll ? 'rule/kind' : 'rule'.padEnd(12)} | detail`);
      const shown = wAll ? wRes.events : wRes.warnings;
      for (const e of shown) console.log(fmtRow(e));
      console.log(fmtStats(wRes.warnings.length, wRes.events.length, wRes.badLines));
      if (!wFollow) break;

      // --follow：2s 轮询增量打印（jsonl 单写者 append-only，按 events 序号单调锚定已打印
      // 水位；坏行不产事件不干扰锚——残行下一轮解析成功后自然补打）。Ctrl-C 打印末次统计退出。
      console.log('\n⏳ 持续监听中（2s 轮询，Ctrl-C 退出）');
      const printNew = (from) => {
        const rows = (wAll ? wRes.events : wRes.warnings).slice(from);
        for (const e of rows) console.log(fmtRow(e));
      };
      let printed = shown.length;
      process.on('SIGINT', () => {
        console.log(`\n${fmtStats(wRes.warnings.length, wRes.events.length, wRes.badLines)}（已停止监听）`);
        process.exit(0);
      });
      // eslint-disable-next-line no-constant-condition
      while (true) {
        await new Promise((r) => setTimeout(r, ALERTS_POLL_MS));
        wRes = readWatcherEvents({ runtimeRoot: wRuntimeRoot, change: wChange });
        if (!wRes.exists) continue; // 文件中途被删：继续等（watcher 重启会重建）
        printNew(printed);
        printed = wAll ? wRes.events.length : wRes.warnings.length;
      }
    }
    case 'push': {
      // 推送前压扁（2026-10-23-push-squash）：显式命令，不接 pre-push hook 自动改写。
      // 默认 by-change，只处理 base..HEAD 本地未推送段；commit-tree + update-ref 保 index/工作区
      // 零变化，pre/post 备份 ref 可 undo；绝不 force / 不 --no-verify。--json 已由全局层剥离。
      // 放在 switch 末尾：避免插行造成 docs 里 index.js:N 的行号引用整体漂移。
      const { parsePushArgs, runPush, PUSH_USAGE } = await import('./push.js');
      const parsed = parsePushArgs(filteredArgs.slice(1));
      // 代执行环境残留的 shell token 容忍告警（2026-11-11-push-shell-token-tolerance）：
      // 解析成功时也能看到「忽略了什么」，便于定位平台层不解析 shell 的根因。
      for (const w of parsed.warnings || []) console.error(`⚠️ ${w}`);
      if (!parsed.ok) {
        for (const e of parsed.errors) console.error(`❌ ${e}`);
        console.error(PUSH_USAGE);
        process.exit(2);
      }
      if (parsed.options.help) {
        console.log(PUSH_USAGE);
        break;
      }
      const r = await runPush({ cwd: dir, specDir, ...parsed.options, json });
      if (json) {
        console.log(JSON.stringify(r.envelope, null, 2));
        for (const w of r.warnings || []) console.error(`⚠️ ${w}`);
        process.exitCode = r.exitCode;
        break;
      }
      for (const line of r.humanLines || []) console.log(line);
      for (const w of r.warnings || []) console.warn(`⚠️ ${w}`);
      if (!r.ok) {
        for (const e of r.errors || []) console.error(`❌ ${e}`);
        process.exitCode = r.exitCode || 1;
      }
      break;
    }
    default: {
      // 未知命令（task-03）：建议清单改从 COMMAND_HELP 单源派生（替换硬编码 37 项）；退出码保持既有 1（D-013@v1）；
      // 结构化尾块经 emitResult（--json 为 stdout 唯一 JSON；非 json 为 stderr 七段）并置 emitted 防兜底重复
      const { canonicalCommands } = await import('./command-registry.js');
      const suggestion = didYouMean(command, canonicalCommands());
      const unknownResult = buildResult({
        command, change: null, reasonCode: 'unknown_command', reason: `未知命令: ${command}${suggestion ? `（你是想输入「${suggestion}」吗？）` : ''}`,
        nextActions: [{ description: '列出全部顶层命令', command: 'sillyspec help', requires_user: false }],
        resumeCommand: 'sillyspec help', errors: [`未知命令: ${command}`],
      });
      if (json) {
        await emitJsonResult({ ...unknownResult }, 1, { command, cwd: dir });
        process.exit(1);
      }
      console.error(`❌ 未知命令: ${command}`);
      if (command === '--status') {
        // --status 是阶段内 flag（sillyspec run <stage> --status），裸用会落到 default
        console.error('   --status 是阶段内 flag。查看进度请用：sillyspec status 或 sillyspec progress show');
      } else if (suggestion) {
        console.error(`   你是想输入「${suggestion}」吗？`);
      }
      printUsage();
      emitResult(unknownResult, { json: false });
      process.exit(1);
    }
  }
}

/**
 * main catch 结构化尾块（task-03 / FR-03）：既有输出与退出码规则逐字保留，尾块按 json 形态写 stderr
 * （--json 消费方读 stderr 尾行 sillyspec_result；非 json 七段）。退出码以既有规则为准：usage 2 / 其余 1——
 * module_load_failed / internal_error 的码表 exit=2 为 gate/derive 面语义（复用 DIAGNOSTIC），main catch 面保持 1（D-017@v1）。
 */
function emitFatalTail(code, exitCode, err) {
  try {
    const skeleton = ACTION_SKELETONS[code];
    const actions = skeleton ? skeleton({ change: mainChange, command: mainCommand, stage: null, resume: null }) : [];
    const result = buildResult({
      command: mainCommand, change: mainChange, reasonCode: code, reason: String(err?.message || err || ''),
      nextActions: actions,
      resumeCommand: code === 'usage_error' ? `sillyspec help ${mainCommand || ''}`.trim() : `sillyspec next${mainChange ? ` --change ${mainChange}` : ''}`,
      errors: [String(err?.message || err || '')],
    });
    if (mainJson) emitResult(result, { json: true, out: (s) => writeSync(2, '{"sillyspec_result":' + s.trim() + '}\n'), err: (s) => writeSync(2, s) });
    else emitResult(result, { json: false, out: () => {}, err: (s) => writeSync(2, s) });
  } catch { /* 尾块失败不影响既有输出与退出码 */ }
  process.exitCode = exitCode;
}

main().catch((err) => {
  // 平台指针失效：fail-closed，打印修复引导而非静默回退/stack trace
  if (err?.name === 'PointerUnreachableError') {
    console.error(`❌ ${err.message}`);
    emitFatalTail(fatalReasonCode(err), 1, err);
    process.exit(1);
  }
  // message 提首行（Agent 可直接解析 stderr 首行判断成败），堆栈降级为附件；
  // 用 exitCode 而非 exit(1) 让事件循环自然 drain，缓解 Windows libuv teardown
  // 把退出码污染成 127（与 shell "command not found" 撞码）的问题。
  // 2026-12-04-cli-defect-fixes / FR-01：加载类错误（SyntaxError / 模块解析）归为「模块加载失败」
  // 并附入口/包根诊断，不再以「发生错误」+ ESM 栈伪装业务错误；业务错误输出逐字保持既有形态。
  const fatal = describeFatalError(err);
  console.error(fatal.headline);
  for (const line of fatal.detailLines) console.error(line);
  // 2026-11-30-cli-rejection-matrix：用法错误（assertSafeChangeName 等标记 usage）统一 exit 2，
  // 与显式用法错站点同码；其余运行错保持 1。
  emitFatalTail(fatalReasonCode(err), err?.usage ? 2 : 1, err);
});
