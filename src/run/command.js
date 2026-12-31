/**
 * run/command.js（W6 Step8c 从 run.js 抽出）。
 *
 * 命令分发层：runCommand（主入口，被 src/index.js + 6 个 test import）+ auto 模式 +
 * ensureStageSteps（被 step-migration test import）+ 4 个 runCommand 私有 helper
 * （resolveChangeName / resolveChangeNameAuto / showStatus / resetStage）。
 *
 * 调用图（单向，无环）：runCommand → { runStage(stage.js), runAutoMode, resetStage, showStatus,
 *   ensureStageSteps, completeStep/skip/wait/continue(complete.js) }；runAutoMode → { outputStep,
 *   completeStep, ensureStageSteps, checkApproval(shared) }，不调 runStage（内联 outputStep）。
 *
 * 安全锚：run.js 始终 barrel。runCommand + ensureStageSteps 被 test 直接 import → run.js barrel
 * re-export（契约保留）；其余 5 函数 runCommand 私有，无 test 直接 import。
 *
 * 路径修正（相对 src/run/）：
 *   - 动态 import './init.js' / './worktree.js' / './classify-change.js' → '../'（src/ 下退一层）
 *   - 'fs'（runCommand 内 await import('fs')）裸模块名不变
 *   - 静态 import './progress.js' / './stage-contract.js' / './stages/*' / './fs-atomic.js' → '../'
 *     './run/shared.js' / './run/quick-audit.js' / './run/prompt.js' / './run/complete.js' /
 *     './run/stage.js' → './shared.js' 等同级
 */
import { basename, join, resolve, dirname } from 'node:path'
import { runtimeStatePath } from '../runtime-paths.js'
import { existsSync, readdirSync, mkdirSync, writeFileSync, readFileSync, rmSync, unlinkSync, statSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { writeAtomicSync } from '../fs-atomic.js'
import { resolveSpecDir, countAncestorSpecDirs, ancestorSpecDirs, resolveAncestorCeiling, resolveChangeDir, triggerSync, getStageSteps, formatWaitOptions, checkApproval, warnApprovalUnknown, didYouMean, assertSafeChangeName, assertDatedChangeName, detectQuickSessionDrift, detectWorktreeSpecDrift, resolveRuntimeRoot, resolveQuickSessionsDir, writePlatformPointer, checkPlatformManaged, isSelfReferentialSpecRoot, isTempResidueSpecRoot, PLATFORM_MANAGED_FILENAME, warnSelfRefPointerOnce, readStageBurst, STAGE_BURST_STAGES, isRetiredAutoBrainstormTable, printRetiredAutoBrainstormRefusal } from './shared.js'
import { resolveQuickLinkedChanges } from './quick-audit.js'
import { outputStep, collectStageWaitHistory } from './prompt.js'
import { completeStep, completeStepBurst, skipStep, waitStep, continueStep, synthesizeStepOutput } from './complete.js'
import { runStage } from './stage.js'
import { sanitizeDesc, deriveShortChangeTitle } from '../quicklog.js'
// 变更身份行单一来源（2026-11-15-change-key-visibility）：净新建与 brainstorm 自动创建两处接线
import { renderChangeIdentityLine } from '../change-identity.js'
import { ProgressManager, resolveSessionIdentity, guardCrossRepoSpecRoot } from '../progress.js'
import { validateChangeExists, checkTransition } from '../stage-contract.js'
import { READONLY_AUXILIARY_STAGES } from '../constants.js'
import { stageRegistry, auxiliaryStages } from '../stages/index.js'

import { setQuickFileNotes } from '../quicklog.js'
import { checkQuickSessionOwner, writeQuickSessionOwner } from '../quick-session-owner.js'
import { hasDecisionId } from '../decisions-io.js'

// F2/F4: 哪些 flag 吃下一个 token 作「值」（其余 --flag 都是布尔，不吞值）。
// 校验循环只对 VALUE_FLAGS 跳下一个 token（否则 --done 后跟 typo 会被当 --done 的值吞掉）。
// getFlagValue 也据此拒收「下一个 token 是另一个 flag 名」当值。
const VALUE_FLAGS = new Set([
  '--reason', '--options', '--answer', '--confirm-mode',
  '--output', '--input', '--change', '--linked-changes',
  '--spec-dir', '--spec-root', '--runtime-root', '--workspace-id', '--scan-run-id',
  '--files', '--file-notes', '--from-step', '--mode', '--dir', '--confirm-mode',
  '--req', '--cause', '--solution', '--result', // quick 末步四字段参数（合成 --output，见 outputText 解析段）
  '--ql', // quick --cancel 显式指定 qlId（缺省读会话 guard.json）
  '--base', // scan diff 基线 commit（吃值；只在 run scan --diff 转发路径消费）
  '--session', // 显式会话标识（吃值；2026-09-14-change-ownership-guards task-02 所有权三级解析最高优先级层，启动 claim 消费）
  '--inherit-from', // wait 继承盖章锚点 <D-xxx@vN>（吃值；2026-09-18-preflight-slimming task-03 / D-003@v2：仅 --wait 场景合法，--wait 分发点校验消费）
  '--step', // --done --step <名|序号> 意图断言（吃值；:340 消费。漏登记死路同 --wait-interactive 前例：burst 说明书出示该形态却被未知参数 exit(2) 拦死，2026-09-23 执行会话实证）
  '--answers', // --continue --answers k1=v1,k2=v2 批量回填多个 waiting 步骤（吃值；2026-10-21-protocol-tax task-04/FR-04：仅 --continue 场景合法，complete.js continueStep 消费）
  '--decision-receipt', // D-024@v2（final6）：平台签发的 Ed25519 裁决回执（吃值；仅 --continue 场景合法，交付边界专属确认消费的真实用户回复证据）
])

/**
 * 检测 `--files` 是否被空格分隔误用（坑 quick-files-space-separated-silently-drops）。
 *
 * --files 是单值 flag（VALUE_FLAGS：校验循环只跳一个 token、--k=v 只展开一个值），空格分隔的
 * 多文件只有首个被当值，其余沦为位置参数被 `:482` 的 `startsWith('--')` 校验静默忽略 →
 * guard.allowedFiles 只剩首个 → --done 边界审计误拦，边界保护形同虚设。
 *
 * 返回 --files 值及其后所有连续非 flag token（疑似被丢的多文件）；length > 1 即误用，调用方
 * fail-loud（process.exit 2，同 run --json :109 显式拒绝静默吞风格）。贪婪收集多值会破坏
 * VALUE_FLAGS 单值框架（校验循环/等号展开/getFlagValue 都假设单值），故仅检测不改语义。
 *
 * 纯函数：无副作用、不读 process、不 mutate 入参，供 command.js 解析 + 单测复用。
 * @param {string[]} flags runCommand 规范化后的 flags 数组（--k=v 已展开）
 * @returns {string[]} --files 值 + 其后连续非 flag token；无 --files / 值是 flag 名 / 含逗号 → []
 */
export function detectSpaceSeparatedFiles(flags) {
  const idx = flags.indexOf('--files')
  if (idx === -1) return []
  const val = flags[idx + 1]
  // 值缺失 / 值本身是 flag 名（--files --done 漏值）/ 逗号分隔（正确用法）→ 不检测
  if (!val || val.startsWith('--') || val.includes(',')) return []
  const suspects = [val]
  for (let j = idx + 2; j < flags.length && !flags[j].startsWith('--'); j++) suspects.push(flags[j])
  return suspects
}

/**
 * 检测 prose 参数值是否疑似被 Git Bash(MSYS) 路径转换污染（坑 quick-req-msys-path-mangling）。
 *
 * MSYS2 对以 / 开头的命令行参数做 POSIX→Windows 自动转换：--req "/sessions 页修复" 到达
 * CLI 时已是 "<Git 安装目录>/sessions 页修复"（如 E:/Software/Git/sessions 页修复），无感
 * 写入 QUICKLOG 标题与「需求：」行（该标题也是平台「快速修复」列表展示标题）。启发式：
 * 盘符绝对路径开头 + 紧随空白与中文正文——人写的 Windows 路径引用不会以「盘符路径+中文
 * 句子」形态开头；纯英文正文检不出（v1 取零误报优先，本仓主流为中文文案）。
 *
 * 纯函数：无副作用，供 command.js 解析层告警 + 单测复用。只告警不阻断——无法确定性区分
 * 误报（合法值确可能以盘符路径开头），由 agent 看到 stderr 告警后自查重发。
 * @param {string|null} v 待检值
 * @returns {boolean} 疑似污染返回 true
 */
export function looksLikeMsysMangledPath(v) {
  if (typeof v !== 'string' || v.length === 0) return false
  const m = v.match(/^[A-Za-z]:[\\/]\S+/) // 盘符绝对路径 token（吃到首个空白）
  if (!m) return false
  const rest = v.slice(m[0].length)
  return /^\s/.test(rest) && /[\u4e00-\u9fff]/.test(rest)
}

/**
 * MSYS 污染告警出口：命中嗅探时向 stderr 打 flag 名 + 值前缀 + 修复指引（不阻断）。
 */
function warnMsysMangledFlag(flag, value, { block = false } = {}) {
  if (!looksLikeMsysMangledPath(value)) return
  const head = `⚠️ ${flag} 的值疑似被 Git Bash(MSYS) 路径转换污染：「${value.slice(0, 60)}${value.length > 60 ? '…' : ''}」`
  const fix = '   以 / 开头的文案在 Git Bash 下会被展开成 <Git 安装目录>/… 绝对路径后才传入 CLI。\n   非本意 → 去掉前导 / 或改写表述后重发本命令；确需原样 → 命令前加 MSYS_NO_PATHCONV=1。'
  // 2026-09-09 ql-20260909-003（轮次经济学 §3.4）：--output/--input 携带落盘语义（标题/正文
  // 会写进 QUICKLOG），warn 会被忽略继续落脏标题——升 exit 2 阻断；其余调用点维持 warn。
  if (block) {
    console.error(head + '\n' + fix + '\n   已阻断：修复后重发本命令（进度未推进，无重跑代价）。')
    process.exit(2)
  }
  console.error(head)
  console.error(fix)
}

/**
 * done-like 步骤动作（--done/--skip/--wait/--continue/--reset/--reopen）的目标 change 在当前
 * 库是否已「物化」（坑 done-phantom-change-silent-create，2026-09-04 事故元凶①）。
 *
 * 背景：接管指针切换/重建进度库后，--change 常指向旧库的变更名；新库里既无 DB 行也无
 * changes/<name>/ 目录，runCommand 的 !progress 分支却无条件 initChange 静默新建——幻影
 * 变更零进度起步，--done 被记到幻影上，原变更进度停滞（本次事故直接元凶）。
 *
 * 物化口径（progress 已知为 null，只查磁盘标记）：
 *   - 普通变更：changes/<name>/ 存在（archive 已归档目录也算——归档后 DB 行仍可读，
 *     但行被清理的恢复场景认 archive 目录物化，走 initChange 自愈是合法路径）；
 *   - quick-<8hex> 会话：无 changes/ 目录，物化标记 = 会话 guard（per-session 目录或
 *     legacy 单文件——legacy 无法归属会话，保守认物化，宁可漏拦不误杀真会话）。
 *
 * 纯函数：只读磁盘，供 command.js 守卫 + 单测复用。
 * @param {object} opts
 * @param {string|null} opts.target - 目标 change 名（--change 值或 changes/ 目录唯一推导）
 * @param {string} opts.specBase - 当前进度库根（平台 specRoot 或 cwd/.sillyspec）
 * @param {string|null} [opts.quickSessionsDir] - quick 会话 guard 目录（缺省按 specBase/.runtime 推导）
 * @returns {boolean} true = 目标已物化（可走既有 initChange 自愈），false = 幻影（应拒绝新建）
 */
export function doneLikeTargetMaterialized({ target, specBase, quickSessionsDir = null }) {
  if (!target || !specBase) return false
  if (/^quick-[0-9a-f]{8}$/.test(target)) {
    const rt = quickSessionsDir || join(specBase, '.runtime', 'quick-sessions')
    return existsSync(join(rt, target, 'guard.json'))
      || existsSync(join(specBase, '.runtime', 'quick-guard.json'))
  }
  return existsSync(join(specBase, 'changes', target))
    || existsSync(join(specBase, 'changes', 'archive', target))
}

/**
 * 从 progress 或变更目录推导变更名
 */
function resolveChangeName(cwd, progress, specDir = null) {
  if (progress.currentChange) return progress.currentChange
  const changesDir = join(specDir || resolveSpecDir(cwd), 'changes')
  if (!existsSync(changesDir)) return null
  const entries = readdirSync(changesDir, { withFileTypes: true })
    .filter(e => e.isDirectory() && e.name !== 'archive')
  if (entries.length === 1) return entries[0].name
  return null
}

/**
 * 确保阶段的 steps 已初始化到 progress
 */
export async function ensureStageSteps(progress, stageName, cwd, specDir = null) {
  if (!progress.stages) progress.stages = {}

  // 退役自动道守门（2026-10-14-brainstorm-auto-retire）：存量 brainstorm 4 步 auto 表在此明确
  // 拒绝——否则下方「步骤表与当前定义漂移」分支会把 auto 表静默重种为主模式 8 步表并清零进度。
  // --reset/--reopen 走 resetStage 内联重种（不经此函数）= 指引中的恢复出路。
  if (stageName === 'brainstorm' && isRetiredAutoBrainstormTable(progress.stages.brainstorm?.steps)) {
    printRetiredAutoBrainstormRefusal(progress?.change || null)
    process.exit(2)
  }

  const steps = await getStageSteps(stageName, cwd, progress, specDir)
  if (!steps) return false

  if (!progress.stages[stageName] || !progress.stages[stageName].steps || progress.stages[stageName].steps.length === 0) {
    progress.stages[stageName] = {
      status: 'in-progress',
      startedAt: new Date().toLocaleString('zh-CN',{hour12:false}),
      completedAt: null,
      steps: steps.map(s => ({ name: s.name, status: 'pending' }))
    }
    return true // 需要写入
  }

  // 检查步骤数量是否匹配（execute 动态步骤可能变化）
  if (progress.stages[stageName].steps.length !== steps.length) {
    const oldSteps = progress.stages[stageName].steps
    // 漂移显式化（坑 execute-step-table-drift，2026-08-20 实证）：plan.md Wave 数在 execute
    // 中途被改后 DB 步骤表与重算定义错位（17/12 交替），重播种本身按名保留完成态是对的，
    // 但此前完全静默——agent 只见各处计数打架的报错，不知道发生了什么、该不该继续
    console.warn(`⚠️ ${stageName} 步骤表与当前定义漂移（DB ${oldSteps.length} 步 → 定义 ${steps.length} 步，常见原因：execute 中途修改了 plan.md 的 Wave 结构）`)
    console.warn(`   已按步骤名保留完成态重播种（新增步骤置 pending；Wave 重编号时同名步骤继承旧状态，勾选真相以 tasks.md/review.json 为准）`)
    progress.stages[stageName].steps = steps.map(s => {
      const old = oldSteps.find(step => step.name === s.name)
      if (old) return old  // 精确名命中 → 保留旧状态
      // migratedFrom：新步骤是合并/重命名来的（如 brainstorm 13→8 折叠）。
      // 吸收的旧步骤全部 completed → 新步骤标 completed，避免 completed 丢失导致 currentIdx 回跳。
      if (Array.isArray(s.migratedFrom) && s.migratedFrom.length > 0) {
        const migrated = oldSteps.filter(step => s.migratedFrom.includes(step.name))
        if (migrated.length > 0 && migrated.every(step => step.status === 'completed')) {
          return { name: s.name, status: 'completed', migratedFrom: true }
        }
      }
      return { name: s.name, status: 'pending' }
    })
    return true
  }

  return false
}

/**
 * run <stage> --help/-h 的用法帮助（runCommand 内 --help 短路调用）。
 * 只打印不落盘：帮助查询不该有副作用（建会话/写 QUICKLOG）。
 */
/**
 * 只读空态引导文案（2026-10-05-status-empty-guide 首创；2026-10-06-status-multi-active-list
 * 抽出单一源——库不在场前置门与 read 后空分支共用一份，防两处文案漂移）。静态文案——引用
 * 通用命令形态而非本仓状态（空态定义即无数据可读）。可照抄实例（2026-10-05-input-teach-copyable）：
 * 引号内换行合法，extractSuccessCriteria 行级 trim 容忍缩进，带缩进照抄亦过门。
 */
function emitReadonlyEmptyGuide() {
  console.log('ℹ️ 未找到进度数据（只读查询不建变更）')
  console.log('   → 可开始轻量变更（--input 引号内换行合法，下例可照抄）：')
  console.log('     sillyspec flow start --change <YYYY-MM-DD-名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景')
  console.log('')
  console.log('     成功标准：')
  console.log('     - <可验证标准>"')
  console.log('   → 需求不明可 sillyspec run brainstorm --change <名> 先探索')
}

function printStageUsage(stageName) {
  const stage = stageRegistry[stageName]
  console.log(`
sillyspec run ${stageName}${stage && stage.title ? ` — ${stage.title}` : ''}${stage && stage.description ? `\n  ${stage.description}` : ''}

用法:
  sillyspec run ${stageName}                    开始/继续该阶段（输出下一步 prompt）
  sillyspec run ${stageName} --status           查看阶段进度
  sillyspec run ${stageName} --done --output "摘要" [--input "用户原话"]   完成当前步骤
  sillyspec run ${stageName} --change <名>      指定变更（多活跃变更必填）

  通用参数: --done --output --input --status --skip --reset --reopen --from-step
            --wait --continue --answer --change --spec-dir --non-interactive
            --interactive --skip-approval --json(不支持)
            --wait --inherit-from <D-xxx@vN>  决策继承盖章（仅 --wait 场景合法，ID 须存在于 decisions.md）
  quick 专属: --linked-changes none|a,b --files a.js,b.js --allow-new
             --allow-delete --force-baseline --confirm --file-notes
  scan  专属: --quick --standard --deep --force-rescan --diff [--base <commit>] [--full] [--report]
             --incremental（显式请求增量，不可行时警告+回退全量） --force-incremental（越软门）
  archive专属: --confirm
`)
}

/**
 * auto --done 推进判定（2026-11-30-auto-done-stage-completed-guard）：只有 completeStep 返回
 * 真值且未显式标记 `stageCompleted:false` 才允许推进下一阶段——stale 阻断（complete.js:776
 * 的 `{stageCompleted:false, staleBlocked:true}`）、等待中、门回滚都会返回对象，旧 `!result`
 * 判空让状态机越过未完成阶段（validators/阶段完成门整段跳过）。
 * @param {object|null|undefined} result
 * @returns {boolean}
 */
export function shouldAutoAdvance(result) {
  return Boolean(result) && result.stageCompleted !== false
}

/**
 * sillyspec run <stage> 主命令
 */

/**
 * run 族阻断/用法错结构化尾块（2026-12-24-agent-blackbox-contract task-05 / FR-02 / D-019@v1）：
 * 既有 console.error 散文原位保留，统一七段经 cli-result.block 追加 stderr（--json 模式走 stdout 唯一 JSON）；
 * next_actions / resume_command 由 resolveRecovery 按当前真实状态现算；退出码仍由调用方既有 process.exit(N) 决定。
 * 尾块失败不影响既有输出与退出码。
 */
async function emitRunBlock(opts) {
  try {
    const { block } = await import('../cli-result.js')
    await block({
      command: opts.command || 'run', change: opts.change || null, stage: opts.stage || null,
      reasonCode: opts.reasonCode, reason: opts.reason || '', missing: opts.missing || [],
      requiresUser: opts.requiresUser ?? null, cwd: opts.cwd,
    }, { json: Boolean(opts.json) })
  } catch { /* 尾块失败不影响既有用法错/阻断输出与退出码 */ }
}

export async function runCommand(args, cwd, specDir = null, opts = {}) {
  // 原始 cwd 快照（下方 cwd 纠正前）：agent 在子目录启动时，其会话 transcript 挂在子目录
  // 对应的 harness 项目目录下，agent-log 探测须用原始 cwd（纠正后的是项目根，探测会扑空）
  const invokedCwd = cwd
  // W1-B: run <stage> 暂不支持 --json。之前 --json 进 knownFlags 白名单却从不读取（静默吞），
  // agent 按 gate/derive 契约期望 envelope 实则拿到混合人类文本。显式 fail-fast 杜绝歧义；
  // 完整 run envelope 待 outputStep 重构（W6）后支持（prompt + nextAction 结构化）。
  // 例外（2026-10-21-protocol-tax task-04 / FR-04）：--wait --json 放行——waitStep 输出唯一
  // JSON 对象（问询+选项结构化，agent 直连 ask_user_question），是明确的局部契约而非静默吞。
  if (opts.json && !args.includes('--wait')) {
    console.error('❌ run <stage> 暂不支持 --json（静默吞是 bug，故显式拒绝；--wait 场景除外）。')
    console.error('   查事实用 gate/derive（支持 --json envelope）；run 输出人类可读 prompt 供 agent 直接执行。')
    await emitRunBlock({ command: 'run', reasonCode: 'usage_error', reason: 'run <stage> 暂不支持 --json（--wait 场景除外）', missing: ['去掉 --json，或改用 --wait --json / gate / derive --json'], cwd, json: false })
    process.exit(2) // 用法错 → exit 2
  }
  // 解析参数
  const stageName = args[0]
  let flags = args.slice(1) // let：下方规范化 --k=v 会改写

  // F7: 规范化 --key=value → ['--key', 'value']。许多 CLI 通用等号语法此前被整 token 当未知参数拒绝。
  // 只对值类 flag 展开（见 VALUE_FLAGS）；布尔 flag 不吃值，--skip-approval=x 这种无意义，原样进校验报错。
  flags = flags.flatMap(tok => {
    if (typeof tok === 'string' && tok.startsWith('--') && tok.includes('=')) {
      const eq = tok.indexOf('=')
      const key = tok.slice(0, eq)
      const val = tok.slice(eq + 1)
      if (VALUE_FLAGS.has(key)) return [key, val]
    }
    return [tok]
  })

  if (!stageName) {
    console.error('❌ 请指定阶段，例如: sillyspec run brainstorm')
    console.error(`可选: ${Object.keys(stageRegistry).join(', ')}, auto`)
    await emitRunBlock({ command: 'run', reasonCode: 'missing_argument', reason: '缺少阶段参数（run <stage>）', missing: [`阶段名：${Object.keys(stageRegistry).join(' / ')} / auto`], cwd })
    process.exit(2) // 用法错 → exit 2
  }

  // P1-3（noai-ir-roadmap §4）：--meta → 本次调用渲染 SS-META 机器块（prompt.js outputStep
  // 读 SILLYSPEC_RUN_META）。CLI 是短进程：env 只在本进程生命周期内有效，不跨调用泄漏；
  // auto 模式本就恒渲染（autoMeta 路径不变），--meta 对常规模式补齐同款出口。
  if (flags.includes('--meta')) {
    process.env.SILLYSPEC_RUN_META = '1'
  }

  if (stageName === 'verify') {
    // verify 阶段已退役（2026-11-26-verify-stage-retire）：完整流程四阶段，execute 完成后直接归档
    console.error('❌ verify 阶段已退役：完整流程现为 brainstorm → plan → execute → archive 四阶段。')
    console.error('   下一步：execute 完成后运行 sillyspec run archive --change <变更名>（收口实测门随归档执行）。')
    console.error('   存量在途：进度停在 verify 的旧变更请运行 sillyspec doctor --change <变更名>，走 legacy 盖戳后归档。')
    await emitRunBlock({ command: 'run', stage: stageName, reasonCode: 'usage_error', reason: 'verify 阶段已退役：完整流程现为 brainstorm → plan → execute → archive 四阶段', missing: ['改用 sillyspec run archive --change <变更名> 收口归档'], cwd })
    process.exit(2)
  }
  if (!stageRegistry[stageName] && stageName !== 'auto') {
    console.error(`❌ 未知阶段: ${stageName}`)
    console.error(`可选: ${Object.keys(stageRegistry).join(', ')}, auto`)
    await emitRunBlock({ command: 'run', stage: stageName, reasonCode: 'invalid_change_name', reason: `未知阶段: ${stageName}`, missing: [`合法阶段：${Object.keys(stageRegistry).join(' / ')} / auto`], cwd })
    process.exit(2) // 用法错 → exit 2
  }

  // ── cwd 纠正：向上查找真实项目根 ──
  // 防止多 project 工作区中 cwd 停在子目录（如 backend/）时
  // 状态写入子目录下误建的 .sillyspec，导致状态分裂
  // HUB-12c：守卫须同时查平台接管声明——指针被 cleanup、声明还在、祖先有别的 .sillyspec
  //（monorepo 嵌套）时，cwd 被上移后 checkPlatformManaged 在新 cwd 扑空 → 静默落本地库，
  // 双入口 fail-closed 被绕过（状态分裂正是它要防的）
  if (!specDir && !existsSync(join(cwd, '.sillyspec-platform.json')) && !checkPlatformManaged(cwd)) {
    // 平台模式（cwd 有 .sillyspec-platform.json 指针或接管声明）不做 cwd 纠正：指针已明确
    // specDir，向上找 .sillyspec 反而会撞到无关项目（如用户 home 的 .sillyspec），导致
    // --done 恢复读写 ~/.sillyspec-platform.json 出错的 specRoot。
    const resolvedRoot = resolveSpecDir(cwd)
    if (resolvedRoot && resolvedRoot !== join(cwd, '.sillyspec')) {
      const realRoot = dirname(resolvedRoot)
      if (realRoot !== cwd) {
        cwd = realRoot
      }
    }
  }

  // 平台模式参数（供 SillyHub 等平台调用）
  // --spec-dir 是统一参数名，--spec-root 保留为向后兼容别名
  const getFlagValue = (name) => {
    const idx = flags.indexOf(name)
    if (idx === -1) return null
    const next = flags[idx + 1]
    // F4: 下一个 token 若是另一个 flag 名（--xxx），说明本 flag 漏值，
    // 不能把 flag 名当值返回（否则 --change --done → changeName="--done" 一路污染）。
    if (!next || (typeof next === 'string' && next.startsWith('--'))) return null
    return next
  }
  const isDone = flags.includes('--done')
  const isSkip = flags.includes('--skip')
  const isStatus = flags.includes('--status')
  const isReset = flags.includes('--reset')
  const isReopen = flags.includes('--reopen')
  // --cancel（2026-08-21 审计第四批 C-2）：quick 误启动会话的官方取消口。取消 = QUICKLOG 条目
  // 翻「已取消」+ tasks.md 挂载行移除 + 会话 guard 目录清理 + db 行注销（取消 quick 会话行，
  // 非真实变更）。fail-closed：已完成/已勾选的拒绝（真实工作记录）。
  const isCancel = flags.includes('--cancel')
  if (isCancel && stageName !== 'quick') {
    console.error('❌ --cancel 仅支持 quick 阶段（sillyspec run quick --cancel --change <quick-会话ID>）')
    process.exit(2)
  }
  if (isCancel && (isDone || isSkip || isReset || isReopen || isStatus)) {
    console.error('❌ --cancel 与 --done/--skip/--reset/--reopen/--status 互斥')
    process.exit(2)
  }
  const fromStepValue = getFlagValue('--from-step')
  // 意图断言（坑 execute-concurrent-done-skips-next-wave 终解，2026-09-08 实证）：--done --step
  // <名|序号> 显式声明本次要完成的步骤——CLI 校验与当前待完成步一致才放行。并发 --done 落到
  // 错误 Wave（后到会话用旧摘要完成未实现的下一步）只有显式声明能硬拦（CLI 短进程无法读心）。
  const stepAssertValue = getFlagValue('--step')
  const isConfirm = flags.includes('--confirm')
  const isSkipApproval = flags.includes('--skip-approval')
  const isWait = flags.includes('--wait')
  const isContinue = flags.includes('--continue')
  const isNonInteractive = flags.includes('--non-interactive')
  const isInteractive = flags.includes('--interactive')
  // F3 冲突 flag 检测：步骤/阶段动作 flag 互斥——各自定义「对当前步骤做什么」，同时给 2+ 个
  // 语义矛盾。旧实现按代码里 if 顺序静默取先命中的、其余被忽略，agent 以为生效的其实没生效
  // （如 --done --reset 只 reset 不 done，agent 却以为完成了步骤）。显式报冲突让 agent 选一个。
  const STEP_ACTIONS = [
    ['--done', isDone, '完成当前步骤'],
    ['--skip', isSkip, '跳过当前步骤'],
    ['--reset', isReset, '重置整个阶段（从头开始）'],
    ['--reopen', isReopen, '重新打开已完成阶段进入修订（配 --from-step）'],
    ['--wait', isWait, '暂停等用户决策'],
    ['--continue', isContinue, '恢复等待中的步骤'],
    ['--status', isStatus, '查看进度（只读）'],
  ]
  const activeActions = STEP_ACTIONS.filter(([, v]) => v)
  if (activeActions.length >= 2) {
    console.error('❌ 步骤动作参数冲突（同时只能指定一个）：')
    for (const [name, , desc] of activeActions) console.error(`   ${name} — ${desc}`)
    console.error('   这些动作互斥，请只保留其中一个再重试。')
    process.exit(2)
  }
  // scan profile flag 互斥：--quick/--standard/--deep 同时给≥2 个语义矛盾（computeScanProfile
  // 只取首个命中、其余静默忽略 → agent 以为生效的其实没生效，与 STEP_ACTIONS 同类风险）。
  const PROFILE_FLAGS = [
    ['--quick', flags.includes('--quick'), 'quick profile（快速接入，4 份核心文档）'],
    ['--standard', flags.includes('--standard'), 'standard profile（压缩步骤）'],
    ['--deep', flags.includes('--deep'), 'deep profile（完整扫描）'],
  ]
  const activeProfiles = PROFILE_FLAGS.filter(([, v]) => v)
  if (activeProfiles.length >= 2) {
    console.error('❌ scan profile 参数冲突（同时只能指定一个）：')
    for (const [name, , desc] of activeProfiles) console.error(`   ${name} — ${desc}`)
    console.error('   这三档互斥，请只保留其中一个再重试。')
    process.exit(2)
  }
  // 注：--non-interactive 与 --interactive 的冲突在 index.js 检测（--interactive 被 index.js
  // 作为全局 flag 吞掉、不透传到此处，故 isInteractive 在此恒为 false）。
  const waitReason = getFlagValue('--reason')
  const waitOptions = getFlagValue('--options')
  // ── --inherit-from <D-xxx@vN>（2026-09-18-preflight-slimming task-03 / D-003@v2 / FR-03）──
  // wait 继承盖章锚点：照 --reason/--options 同款解析（值类 flag，getFlagValue F4 守卫）。
  // 仅 --wait 场景合法——不带 --wait 时出现即用法错 exit 2（该参数语义是给 wait 补答案轮，
  // 脱离 --wait 无消费点，静默吞会让 agent 误以为已盖章）。存在性校验（hasDecisionId
  // fail-closed）在下方 --wait 分发点做（彼时 changeDir/specRoot 才解析完）。
  const waitInheritFrom = getFlagValue('--inherit-from')
  if (waitInheritFrom !== null && !isWait) {
    console.error('❌ --inherit-from 仅在 --wait 场景合法（决策继承盖章：wait 答案轮由 decisions.md 既有决策盖印）')
    console.error(`   用法: sillyspec run ${stageName} --wait --reason "..." --inherit-from D-xxx@vN`)
    console.error('   不需要继承盖章时去掉 --inherit-from，--wait 行为与现状一致')
    process.exit(2) // 用法错 → exit 2
  }
  const continueAnswer = getFlagValue('--answer')
  // ── --answers 批量回填（2026-10-21-protocol-tax task-04 / FR-04）──
  // 仅 --continue 场景合法（同 --inherit-from 模式：脱离 --continue 无消费点，静默吞会让
  // agent 误以为已回填）；与 --answer 互斥校验在 complete.js 批路径入口（两值都解析完再判）。
  const continueAnswers = getFlagValue('--answers')
  if (continueAnswers !== null && !isContinue) {
    console.error('❌ --answers 仅在 --continue 场景合法（一次回填多个 waiting 步骤：--answers k1=v1,k2=v2）')
    console.error(`   用法: sillyspec run ${stageName} --continue --answers "1=答案A,3=答案B"`)
    process.exit(2) // 用法错 → exit 2
  }
  // D-024@v2（final6）：平台签发的可验证裁决回执（Ed25519），由本地 Daemon 核验后原样转交——
  // 交付边界专属确认（approve/reject）消费时的真实用户回复证据（取代 D-024@v1 的本地 grant 文件通道）。
  const decisionReceipt = getFlagValue('--decision-receipt')
  if (decisionReceipt !== null && !isContinue && !isDone) {
    console.error('❌ --decision-receipt 仅在 --continue 场景合法（平台裁决回执随 --continue --answer 消费）')
    process.exit(2) // 用法错 → exit 2
  }
  const resolvedSpecDir = specDir || getFlagValue('--spec-dir') || getFlagValue('--spec-root')
  const platformOpts = {
    specRoot: resolvedSpecDir ? resolve(resolvedSpecDir) : null,
    runtimeRoot: getFlagValue('--runtime-root') ? resolve(getFlagValue('--runtime-root')) : null,
    workspaceId: getFlagValue('--workspace-id'),
    scanRunId: getFlagValue('--scan-run-id'),
  }

  // 跨 --done 生命周期：从 metadata 文件恢复 platformOpts
  // 首次 scan 时写入，所有后续调用（包括 run、--done、--skip）都读取
  // 优先在 specDir 下查找，否则回退到 cwd/.sillyspec/.runtime/
  let specRoot = platformOpts.specRoot || resolveSpecDir(cwd)
  // 平台参数恢复策略：
  // 1. 优先检查 cwd/.sillyspec-platform.json（轻量指针文件，不污染 .sillyspec 结构）
  // 2. 然后检查 specRoot/.runtime/platform-scan.json（首次 scan 写入）
  const platformPointer = join(cwd, '.sillyspec-platform.json')
  const platformScanFile = join(specRoot, '.runtime', 'platform-scan.json')
  let platformOptsFile = existsSync(platformPointer) ? platformPointer : platformScanFile
  let platformFileExists = existsSync(platformOptsFile)
  // 如果命令行没传 spec-root，尝试从持久化文件恢复
  if (!platformOpts.specRoot && !platformOpts.runtimeRoot) {
    if (platformFileExists) {
      try {
        const { readFileSync } = await import('fs')
        const saved = JSON.parse(readFileSync(platformOptsFile, 'utf8'))
        // 自指指针免疫（FR-4，变更 2026-08-23-repo-native-spec-backfill）：saved.specRoot 经
        // realpath 解析回本地 .sillyspec（repo-native junction 回环，旧模板投毒残留）→ 整体
        // 忽略恢复（specRoot/runtimeRoot/workspaceId/scanRunId 全不回填，platformOpts 保持
        // 无平台参数状态），按本地模式运行——内置 sync 走本地链路，specRoot 保持本地取值链。
        if (isSelfReferentialSpecRoot(cwd, saved.specRoot)) {
          // 跨进程窗口降频（2026-09-10 驾驭小结第五批①）：daemon junction 形态下每命令命中的重复噪音
          warnSelfRefPointerOnce(cwd, saved.specRoot,
            `⚠️ 检测到自指平台指针（repo-native junction 回环，specRoot 指回本地 .sillyspec），已忽略并按本地模式运行: ${platformOptsFile}（10 分钟内不重复提示）`)
        } else {
          if (saved.specRoot) platformOpts.specRoot = saved.specRoot
          if (saved.runtimeRoot) platformOpts.runtimeRoot = saved.runtimeRoot
          if (saved.workspaceId) platformOpts.workspaceId = saved.workspaceId
          if (saved.scanRunId) platformOpts.scanRunId = saved.scanRunId
          // 平台模式 fail-fast：文件存在但缺少 specRoot
          if (!platformOpts.specRoot && !platformOpts.runtimeRoot) {
            console.error(`❌ 平台模式参数文件存在但缺少 specRoot/runtimeRoot: ${platformOptsFile}`)
            console.error('   可能原因：platform-scan.json 损坏或写入不完整')
            console.error('   解决：重新运行首次 scan 并传入 --spec-root')
            process.exit(2) // 环境错（平台文件损坏）→ exit 2
          }
          // 恢复成功：更新 specRoot（初始值可能是 cwd/.sillyspec，恢复后应为真实 specDir）
          specRoot = platformOpts.specRoot || specRoot
          // 跨仓 spec 根守卫（2026-12-01-knowledge-backflow-guard FR-02，与 resolvePlatformSpecDir
          // 入口同源单一函数）：runCommand 有独立恢复链（pointer / platform-scan.json 主文件）不经
          // progress.js，不在此封堵则错绑 specRoot 畅通无阻——2026-12-01 实证：11-04 事故窗口 daemon
          // 写进本仓的 platform-scan.json（specRoot=b97f8231 平台仓 workspace）在 pointer 被删后由本链
          // 恢复并三写重建，本仓 `status` 直接解析进平台仓 spec 根。进入本块的前提已是「命令行未传
          // 平台参数」（显式 --spec-dir/--spec-root 天然豁免，用户意志），回填值跨仓 ≠ 用户意志 → 默认
          // fail-closed；env SILLYSPEC_ALLOW_CROSS_REPO_SPEC_ROOT 真值降 warn 放行。
          guardCrossRepoSpecRoot(cwd, platformOpts.specRoot, platformPointer)
        }
      } catch (e) {
        // 跨仓守卫错误穿透（2026-12-01-knowledge-backflow-guard）：guardCrossRepoSpecRoot 在本
        // try 内抛出，属「状态保护阻断」（顶层 catch 按 PointerUnreachableError 渲染 exit 1）而非
        // 「文件读取失败」（exit 2 + 文件损坏文案）——原样上抛，不被下方通用环境错文案误导。
        if (e?.name === 'PointerUnreachableError') throw e
        console.error(`❌ 平台模式参数文件读取失败: ${platformOptsFile}`)
        console.error(`   错误: ${e.message}`)
        console.error('   可能原因：文件损坏')
        console.error('   解决：删除该文件并重新运行首次 scan 传入 --spec-root')
        process.exit(2) // 环境错（文件损坏）→ exit 2
      }
    }
  }
  // ── 平台接管声明 fail-closed（入口二，D-B@v2）──
  // runCommand 有独立指针恢复链（不经 resolvePlatformSpecDir），指针缺失时若不在此
  // 封堵，run/quick/scan 等全部 stage 命令会静默落本地库（与入口一行为分裂）。
  // 触发条件：命令行没传平台参数 + 指针与 platform-scan.json 皆未命中 + 接管声明存在。
  // 显式 --spec-dir/--spec-root 传参时 platformOpts.specRoot 已赋值，天然不进此分支（逃生口）。
  if (!platformOpts.specRoot && !platformOpts.runtimeRoot && !platformFileExists) {
    const decl = checkPlatformManaged(cwd)
    if (decl) {
      // 陈旧自指声明降级（FR-4，变更 2026-08-23-repo-native-spec-backfill）：decl.specRoot 经
      // realpath 解析回本地 .sillyspec（repo-native junction 投毒残留、指针已被清理）→ 视为
      // 陈旧声明，warn 后按本地模式继续（不 exit 1）——声明描述的"平台接管"物理上指向本地
      // .sillyspec，无跨库状态分裂风险；非自指声明维持 fail-closed 原样（状态保护阻断）。
      if (isSelfReferentialSpecRoot(cwd, decl.specRoot)) {
        console.warn(`⚠️ 检测到陈旧的自指平台接管声明（repo-native junction 回环，原 specRoot 指回本地 .sillyspec），已降级并按本地模式运行；可 sillyspec platform disconnect 清理残留声明: ${join(cwd, PLATFORM_MANAGED_FILENAME)}`)
      } else if (isTempResidueSpecRoot(cwd, decl.specRoot)) {
        // temp 残留降级（2026-09-08 temp 投毒治理，与入口一 resolvePlatformSpecDir 同源
        // 判定）：声明 specRoot 在系统 temp 且 cwd 不在 temp → 可证伪的测试/联调残留。
        // 与自指降级不同点：直接自动清理声明（自指场景 specRoot 指回本地 .sillyspec 有
        // 真实数据面，留待 disconnect 是保守正确；temp 场景声明描述的 specRoot 物理上
        // 就是临时产物，清理无损失，且不清理则每次命令重复 warn）。不用 disconnect——
        // 它会连带清 local.yaml platform 段，误伤真实平台连接。删除失败仍按本地继续。
        console.warn(`⚠️ 检测到 temp 残留平台接管声明（specRoot 指向系统 temp 目录：${decl.specRoot}，测试/联调投毒特征），已自动清理并按本地模式运行: ${join(cwd, PLATFORM_MANAGED_FILENAME)}`)
        try { unlinkSync(join(cwd, PLATFORM_MANAGED_FILENAME)) } catch { /* best effort */ }
      } else {
        console.error(`❌ 平台接管声明生效：本项目已由平台托管（原 specRoot: ${decl.specRoot || '(未记录)'}），但恢复指针缺失，拒绝静默回退本地模式。`)
        console.error(`   声明文件: ${join(cwd, PLATFORM_MANAGED_FILENAME)}`)
        console.error('   恢复：① 重跑平台 scan/init（带 --spec-root）重建指针；② 确认不再使用平台：sillyspec platform disconnect（删除接管声明）；③ 显式 --spec-dir <路径> 临时指定目录。')
        // exit(1) 而非邻近环境错的 exit(2)：这是"状态保护阻断"（对齐 PointerUnreachableError
        // 顶层 catch 语义），非"用法/环境错"——见 design.md §5.3 v2 复审观察 (a)
        process.exit(1)
      }
    }
  }
  // 持久化 platformOpts
  // 在 specRoot/.runtime/ 写主文件，同时在 cwd 下写恢复指针
  // （writePlatformPointer 收敛双写逻辑，cmdInit 平台模式共用，防两处字段漂移）
  if (platformOpts.specRoot || platformOpts.runtimeRoot) {
    writePlatformPointer(cwd, platformOpts)
  }

  // 统一规范基路径：平台模式用 specRoot，本地模式用 cwd/.sillyspec
  // runCommand 后续所有 .sillyspec/ 操作必须用 specBase
  // let：下方 worktree 副本漂移守卫命中时锚回 wt.mainSpecBase（task-05/D-03）
  let specBase = platformOpts.specRoot || join(cwd, '.sillyspec')

  // 漂移阻断:cwd 祖先链 ≥2 个 .sillyspec = monorepo 多实例,当前命中的「最近」实例
  // 可能不是用户意图的项目(如 cd 进被独立 scan 的子项目跑测试后忘回根)。
  // 平台模式 / 显式 --spec-dir 跳过(已明确指定,无歧义)。
  // 当前实例 ≠ git 顶层仓库实例 → 默认拒绝(坑 monorepo-cwd-wrong-spec-instance)。
  if (!platformOpts.specRoot && !specDir) {
    const ancestorSpecs = ancestorSpecDirs(cwd)
    if (ancestorSpecs.length >= 2) {
      // 判断当前命中的 .sillyspec 是否在 git 顶层仓库根下
      const gitRoot = resolveAncestorCeiling(resolve(cwd))
      const currentSpecParent = dirname(resolve(specBase))
      const isAtGitRoot = gitRoot && resolve(currentSpecParent) === resolve(gitRoot)
      if (!isAtGitRoot) {
        console.error(`❌ 检测到祖先链有 ${ancestorSpecs.length} 个 .sillyspec 实例(monorepo 多实例)，当前使用: ${specBase}`)
        console.error(`   当前 cwd 不在 git 顶层仓库根下，静默绑定到子项目实例会导致进度/QUICKLOG 分裂。`)
        console.error(`   修复：cd 回项目根目录，或用 --spec-dir <根>/.sillyspec 显式指定。`)
        // 一键指定整行（R4-S-Q 实证：嵌套 worktree 场景下 agent 多次试错才拼对放行组合）——
        // 意图实例即当前最近命中（specBase），直接给出可贴完整命令行。
        console.error(`   一键指定（当前最近实例，整行照贴）：`)
        console.error(`   sillyspec ${process.argv.slice(2).join(' ')} --spec-dir "${specBase}"`)
        process.exit(2)
      }
      // 在 git 根下但有多实例(子项目也有 .sillyspec)→ 仅警告(正确实例已命中)
      console.warn(`⚠️  检测到祖先链有 ${ancestorSpecs.length} 个 .sillyspec 实例(monorepo 多实例)，当前使用: ${specBase}`)
      console.warn(`    当前已绑定 git 顶层仓库实例。若意图是子项目:用 --spec-dir 显式指定。`)
    }
  }

  // scan diff 转发（D-001@v1：command.js 只认 --diff flag，等价 `sillyspec scan diff` 子命令；
  // 裸 token `run scan diff` 不在此解析——那是 index.js 子命令拦截的职责，防 command.js 静默吞）。
  // 纯只读比较：零会话/QUICKLOG 副作用，仅解析 --base/--full/--report 后转发 scan-diff 退出码。
  if (stageName === 'scan' && flags.includes('--diff')) {
    const { runScanDiff } = await import('../scan-diff.js')
    const diffBase = getFlagValue('--base')
    process.exitCode = runScanDiff({
      projectRoot: cwd,
      specBase,
      projectName: basename(cwd),
      base: diffBase,
      full: flags.includes('--full'),
      report: flags.includes('--report'),
    })
    return
  }

  // 平台模式：首次接入时清理旧版本残留的 cwd/.sillyspec/（防止源码污染）。
  // ⚠️ 同 init.js：必须保护真实资产（changes/、projects/、sillyspec.db）。
  // 只在「首次」执行一次——用 cwd 下的 .sillyspec-platform-cleaned 标记文件记录已处理，
  // 后续每次 run 直接跳过，避免重复检查 + 红叉噪声（此清理不阻塞流程、不动真实资产）。
  // 自指守卫（FR-4，变更 2026-08-23-repo-native-spec-backfill）：显式自指 --spec-root
  // （repo-native junction 回环）下 cwd/.sillyspec 与 specRoot 同物理目录——它就是平台
  // 规范目录本体，绝非"旧版本残留"；跳过整个清理决策（含 marker 写入，防后续真平台
  // 接入被误标记已清理）。否则 rmSync 会删掉 repo-native 唯一真理源并留下悬空链接。
  if (platformOpts.specRoot && !isSelfReferentialSpecRoot(cwd, platformOpts.specRoot)) {
    const legacyDir = join(cwd, '.sillyspec')
    const cleanedMarker = join(cwd, '.sillyspec-platform-cleaned')
    if (!existsSync(cleanedMarker)) {
      if (existsSync(legacyDir)) {
        // 真实资产判定单源在 init.js（2026-11-30-runtime-cleanup-blacklist：db 兼认
        // .runtime/sillyspec.db 新布局，防纯新布局库被判无资产而整删）
        const { cleanupRuntimeResidue, hasRealLocalAssets } = await import('../init.js')

        if (hasRealLocalAssets(legacyDir)) {
          // 真实资产存在：只清可重建缓存（黑名单），状态/证据/备份面保留，不整删
          cleanupRuntimeResidue(legacyDir);
          console.log('ℹ️  [sillyspec] 源码目录 .sillyspec/ 含真实资产，已跳过整删，仅清理运行时残留（仅本次首次，后续不再提示）。');
        } else {
          try { rmSync(legacyDir, { recursive: true, force: true }) } catch {}
          if (!existsSync(legacyDir)) console.log('🧹 已清理旧版本残留的源码 .sillyspec/ 目录');
        }
      }
      // 标记本 cwd 已做平台残留清理决策，后续 run 跳过（即使之后 .sillyspec/ 被重建也不误清）
      try { writeFileSync(cleanedMarker, new Date().toISOString() + '\n') } catch {}
    }
  }

  // 解析 --output
  // F4 守卫统一走 getFlagValue（坑 raw-flag-value-bypass）：裸 flags[idx+1] 会把漏值后紧跟的
  // flag 名当值（--output --input x → output="--input"），--change --done 甚至会建出名为
  // --done 的变更目录（assertSafeChangeName 的 [\w.-] 恰好放行）。getFlagValue 的 F4 注释
  // 点名过本坑，此前只有 from-step 等少数 flag 用了它。
  let outputText = null
  const outputValue = getFlagValue('--output')
  if (outputValue !== null) outputText = outputValue
  warnMsysMangledFlag('--output', outputValue, { block: true })

  // 解析 quick 末步四字段参数（2026-08-21 agent-手工产出审计第二批 F6）：--req/--cause/
  // --solution/--result 各传一项，CLI 合成单行四字段 outputText（quicklog 落盘侧
  // splitSingleLineFields 会归一为多行字段块）。消灭 agent 手拼「需求：… 根因：…」模板的
  // 格式事故面（嵌套全角冒号拆分误判 / 缺字段被 --done 拒 / 标题截断规则踩坑）。
  // 任一四参数出现即要求全四；与 --output 互斥（两路同时给说明意图不明，fail-fast）。
  {
    const FOUR = [['--req', '需求：'], ['--cause', '根因：'], ['--solution', '方案：'], ['--result', '结果：']]
    const fourVals = FOUR.map(([f]) => [f, getFlagValue(f)])
    if (fourVals.some(([, v]) => v !== null)) {
      if (outputText !== null) {
        console.error('❌ --req/--cause/--solution/--result 与 --output 互斥——四参数由 CLI 合成结构化 output，勿混用');
        process.exit(2)
      }
      const missing = fourVals.filter(([, v]) => v === null).map(([f]) => f)
      if (missing.length > 0) {
        console.error(`❌ quick 末步四字段参数缺项：${missing.join(' ')}（--req/--cause/--solution/--result 必须全给，或缺字段 --done 会被拒）`);
        process.exit(2)
      }
      for (const [f] of FOUR) warnMsysMangledFlag(f, getFlagValue(f))
      outputText = FOUR.map(([f, label]) => `${label}${getFlagValue(f)}`).join(' ')
    }
  }

  // 解析 --input
  let inputText = null
  const inputValue = getFlagValue('--input')
  if (inputValue !== null) inputText = inputValue

  // quick 位置参数 → 任务描述（与 auto 模式建议的 `sillyspec run quick "需求"` 用法一致）。
  // 旧行为静默忽略裸 token（QUICKLOG 标题回退占位）；现显式消费——跳过值类 flag 的值
  // （--files src/a.js 的 src/a.js 不是位置参数），取第一个真位置 token。配合下方
  // 「新会话必须带描述」启动门（坑 quick-no-input-placeholder-title）。
  if (stageName === 'quick' && inputText === null) {
    for (let i = 0; i < flags.length; i++) {
      const t = flags[i]
      if (typeof t !== 'string') continue
      if (t.startsWith('--')) { if (VALUE_FLAGS.has(t)) i++; continue }
      inputText = t
      break
    }
  }
  warnMsysMangledFlag('--input', inputText, { block: true })

  // 解析 --linked-changes <a,b|none>（quick 专用：显式声明关联变更，CI/脚本友好）
  // 与 --change 解耦：--linked-changes 语义清晰（关联变更），不与「指定变更名」混淆。
  // null = 未指定（走持久化/交互/兼容回退）；[] = 显式 none（不关联）；[...] = 显式列表
  let explicitLinked = null
  const linkedValue = getFlagValue('--linked-changes')
  if (linkedValue !== null) {
    const v = linkedValue.trim()
    explicitLinked = v.toLowerCase() === 'none' ? [] : v.split(',').map(s => s.trim()).filter(Boolean)
  }

  // 解析 --change <name>（quick 阶段向后兼容：逗号分隔作为「关联变更」；
  // 历史写法，语义与「指定变更名」冲突，新用法建议改用 --linked-changes）
  let changeName = null
  let linkedChanges = []
  // 机器自动关联溯源（坑 quick-single-change-auto-link）：resolveQuickLinkedChanges 单候选
  // 信号门控命中时标记，guard 落 linkedChangesAuto，--done 归档闸对这类变更不触发轻量归档
  let linkedAuto = []
  const changeValue = getFlagValue('--change')
  if (changeValue !== null) {
    changeName = changeValue
    if (stageName === 'quick') {
      linkedChanges = changeName.split(',').map(s => s.trim()).filter(Boolean)
      changeName = null
    }
  }
  // --linked-changes 优先于 --change（显式 > 隐式兼容）
  if (explicitLinked !== null) {
    linkedChanges = explicitLinked
  }
  // F6 路径穿越消毒：change 名会被 join 进 .sillyspec/changes/<name>/ 当目录名，
  // 含 ../ 或路径分隔符会逃出 changes/ 写到任意位置。quick 的 --change 复用为 sessionId
  // (quick-<8hex>，正则已约束) 或 linkedChanges，故 quick 的 changeName 不在此校验。
  try {
    if (stageName !== 'quick' && changeName) assertSafeChangeName(changeName)
    for (const lc of linkedChanges) {
      if (lc && lc !== 'none') assertSafeChangeName(lc, '关联变更名(--linked-changes)')
    }
  } catch (e) {
    console.error(`❌ ${e.message}`)
    console.error(`   合法变更名示例：2026-07-27-add-login（仅字母/数字/._-，不含 / \\ ..）`)
    process.exit(2)
  }
  // ── flag 校验 + --help 短路（2026-09-19 上移至 quick 会话生成之前）──
  // 原位置在 quick sessionId 生成之后：--input 启动门上移（坑 quick-no-input-placeholder-title）
  // 后，run quick --help 会先建会话/落 owner/上报 agent-log 再短路——run-help-shortcircuit
  // 零副作用契约破坏（幻影会话实测复现）。上移后未知 flag 校验与帮助短路均先于一切副作用，
  // 且未知 flag 先于 --input 语义门报错（用法错优先级：形态错 > 语义缺）。
  // F10b（ql-20260818-010）：语义别名定向提示。did-you-mean 按编辑距离猜形近 flag，猜中的常是
  // 形近但语义错的（--title → --files，ql-20260818-003 负面③实证）。常见「语义别名」在此登记
  // 定向指引：命中时替代 did-you-mean 打印，引导到真正承载该语义的 flag/机制。
  // 2026-09-14-change-ownership-guards task-02：原 '--session' 条目（quick 会话名提示）随
  // --session 升格为真实 flag（所有权会话标识）而移除——提示只对未知 flag 生效，已知 flag
  // 挂提示是死代码；'--session-id' 是最常见形近拼法，改挂新语义指引（所有权三级标识）。
  const FLAG_SEMANTIC_HINTS = {
    '--title': 'QUICKLOG 条目标题无独立参数——从 --output 的「需求：」字段自动提取（写成一句语义化短标题即可）',
    '--message': '结果摘要用 --output（quick 末步须含 需求：/根因：/方案：/结果： 四字段）',
    '--summary': '结果摘要用 --output（quick 末步须含 需求：/根因：/方案：/结果： 四字段）',
    '--result': '结果摘要用 --output（quick 末步须含 需求：/根因：/方案：/结果： 四字段）',
    '--name': 'quick 会话名由 CLI 自动分配（quick-<hash>），恢复会话用 --change <quick-session-id>；关联变更用 --linked-changes',
    '--session-id': '会话标识用 --session <id>（所有权三级解析最高优先级层；缺省 env SILLYSPEC_SESSION_ID，再缺省 anon@<host> 机器级降级）',
    '--note': '文件括注用 --file-notes "path::注 || path::注"；启动时任务描述用 --input',
    '--notes': '文件括注用 --file-notes "path::注 || path::注"',
    '--desc': '启动时任务描述用 --input；QUICKLOG 标题从 --output「需求：」自动提取',
    '--description': '启动时任务描述用 --input；QUICKLOG 标题从 --output「需求：」自动提取',
  }

  // 未知参数 fail-fast
  const knownFlags = new Set([
    '--done', '--skip', '--status', '--reset', '--confirm', '--skip-approval', '--cancel', '--ql',
    '--wait', '--continue', '--non-interactive', '--interactive',
    '--wait-interactive', // auto 模式 TTY 直通（带值形态 `--wait-interactive true`，autoFlagValue 消费；ql-20260911-029 补注册——此前漏登记，进命令前即被未知参数 exit(2) 拦死，FR-03 整条死路）
    '--reason', '--options', '--answer', '--confirm-mode',
    '--output', '--input', '--change', '--linked-changes',
    '--req', '--cause', '--solution', '--result',
    '--spec-dir', '--spec-root', '--runtime-root', '--workspace-id', '--scan-run-id',
    '--files', '--file-notes', '--allow-new', '--allow-delete', '--force-baseline', '--force-rescan',
    '--incremental', '--force-incremental', // scan 增量模式（2026-11-14-scan-incremental FR-07：显式请求/越软门；启动层 stage.js 消费）
    '--no-docs', // L2 门禁文档认领显式豁免（task-02：布尔 flag 不吃值，audit 链 docClaim → exempt-no-docs）
    '--json', '--dir', '--help',
    '--reopen', '--from-step', '--mode',
    '--deep', '--quick', '--standard', // scan profile 三档显式选择（scan-profile.js 从 argv 读；互斥见下方 PROFILE_FLAGS 检测）
    '--adopt-branch', // execute 显式收编既有 sillyspec/<change> 分支为 worktree 工作分支（坑 worktree-user-branch-conflict）
    '--allow-in-place', // execute 显式同意 worktree add 失败时降级 in-place（2026-11-23-worktree-fallback-consent：降级 checkout 专用分支后主仓直写；缺省 fail-closed 报错）
    '--diff', '--base', '--full', '--report', // scan diff（D-001：command.js 只补 flag，裸 token 解析归 index.js 子命令拦截）
    '--meta', // P1-3：渲染 SS-META 机器块（布尔 flag，不吃值）
    '--session', // 显式会话标识（吃值，VALUE_FLAGS 同步登记；2026-09-14-change-ownership-guards task-02：启动 claim 消费，所有权三级解析最高优先级层）
    '--takeover', // 所有权护栏显式强制接管（task-02 / FR-01：本层只注册透传，实际消费在 index.js apply/cleanup 子命令层——run 侧带上不报未知参数，语义出口在 worktree 命令）
    '--skip-apply', // 归档收口跳过 apply 校验（task-02 只注册透传不改行为，消费归 task-03 archive 接线）
    '--inherit-from', // wait 继承盖章 <D-xxx@vN>（2026-09-18-preflight-slimming task-03：仅 --wait 场景合法，hasDecisionId 校验+盖章在 --wait 分发点/complete 层）
    '--step', // --done 意图断言 <名|序号>（吃值，VALUE_FLAGS 同步登记；:340 消费——漏登记则说明书出示的 --done --step 形态进命令即被未知参数拦死，2026-09-23 执行会话实证）
    '--answers', // --continue 批量回填 k1=v1,k2=v2（吃值，VALUE_FLAGS 同步登记；2026-10-21-protocol-tax task-04：仅 --continue 场景合法，continueStep 消费）
    '--decision-receipt', // D-024@v2（final6）：平台签发的 Ed25519 裁决回执（吃值，VALUE_FLAGS 同步登记；仅 --continue 场景合法，交付边界专属确认消费的真实用户回复证据）
    '--upgrade-thick', // 轻量→完整升档用户同意门（2026-09-25-thin-upgrade-consent：布尔 flag，混跑回退写侧 :1362 消费——无 flag 拒跑，带 flag 落 legacy_fallback+同意时点留痕）
    '--same-session', // R17 实验实证死路清偿（cli-protocol-trust）：STAGE_WALL 报错指引「加 --same-session 重跑」（stage.js 硬墙文案），消费在 runStage 逃生口——此前漏登记，照指引重跑即被本白名单 exit 2（指引指向死路的自我矛盾）
    '--force', // 同族第二实例（静态扫描新发现）：quick --cancel 强清消费点与报错指引（可用 --force）在场但未登记——同死路；一致性钉 test/flag-contract.test.mjs 守护整类
    '-h',
  ])
  for (let i = 0; i < flags.length; i++) {
    const f = flags[i]
    if (f.startsWith('--')) {
      if (!knownFlags.has(f)) {
        // F10: flag 级 did-you-mean（此前只命令级有）；F10b：语义别名定向提示优先于形近猜测
        const semanticHint = FLAG_SEMANTIC_HINTS[f]
        console.error(`❌ 未知参数: ${f}`)
        if (semanticHint) {
          console.error(`   ${semanticHint}`)
        } else {
          const suggestion = didYouMean(f, [...knownFlags])
          if (suggestion) console.error(`   你是想输入「${suggestion}」吗？`)
          else console.error(`已知参数: ${[...knownFlags].sort().join(', ')}`)
        }
        await emitRunBlock({ command: 'run', stage: stageName, reasonCode: 'unknown_flag', reason: `未知参数: ${f}`, missing: [`合法参数见 sillyspec help run（当前阶段 ${stageName}）`], cwd, json: Boolean(opts.json) })
        process.exit(2) // 用法错 → exit 2
      }
      // F2: 只有吃值的 flag 才跳下一个 token。布尔 flag（--done 等）不能 i++——
      // 否则会把紧跟的 typo flag 当成 --done 的「值」吞掉，既不校验也不生效（静默忽略）。
      if (VALUE_FLAGS.has(f)) i++
    }
  }

  // ── --help/-h 短路：flag 校验通过后、任何副作用（cwd 纠正/会话创建/QUICKLOG 落盘）之前 ──
  // --help 此前在 knownFlags 白名单里被静默吞掉，run quick --help 会误开 quick 会话+写骨架
  // 条目（查询意图不该有副作用）；-h 更是被当未知参数 exit 2。帮助查询 = 用法展示 = 退出 0。
  if (flags.includes('--help') || flags.includes('-h')) {
    printStageUsage(stageName)
    process.exit(0)
  }

  // quick 会话隔离（D-001@v1 + D-003@v1 + §4.4 跨进程传递）：每会话用 sessionId 作 changeName，
  // DB 分行 progress.quick-<uuid8>，避免并行 quick 会话共享单行 progress.default.quick 互相覆盖。
  // sessionId = crypto.randomUUID 前 8 hex（摒弃旧 quick-YYYYMMDD-HHMMSS 时间戳，同秒并发撞）。
  // crypto.randomUUID 从 node:crypto import（兼容 engines node>=18，不依赖 Node 19+ 全局）。
  //
  // --done 跨进程恢复 sessionId 的优先级（§4.4）：
  //   1. --change quick-<uuid8>（单值且匹配 sessionId 形态）→ 精确指定本会话 sessionId
  //      （quick 的 --change 历史被复用为 linkedChanges 见上 1370-1377；此处对「恰好一个 quick-<8hex>」
  //       特例识别为 sessionId，多值/不匹配仍走 linkedChanges 语义，向后兼容）
  //   2. 未识别出 sessionId 且为 --done → fallback 读 .runtime/current-quick-run-id（单会话兼容；
  //      多会话时可能拿到他者，文档声明建议带 --change）
  //   3. 仍读不到 → 生成新 UUID（兼容旧行为；进度可能命中空行，由后续 pm.read 兜底）
  const QUICK_SID_RE = /^quick-[0-9a-f]{8}$/
  let quickSessionId = null
  let quickFallbackUsed = false  // Q7: --done 未带 --change 时 fallback 读 current-quick-run-id 命中（区别于显式 --change quick-<hex>）
  let quickSidFresh = false      // 本轮刚生成全新 sessionId（非 --change 精确恢复 / 非 fallback）——供下方「新会话必须带 --input」门判定
  if (stageName === 'quick') {
    // 1373-1376 已把 quick 的 --change 值清进 linkedChanges、changeName 置 null。
    // 此处回看 --change 原始值：若恰好是单个 quick-<8hex> → 识别为本会话 sessionId（精确恢复），
    // 并撤销把它当 linkedChanges 的误判。多值或不匹配 → 维持 linkedChanges 语义（旧兼容）。
    // F4 守卫同款（changeIdx 变量已随裸读清理移除，此处改 getFlagValue 复读原始值）
    const rawChangeValue = getFlagValue('--change')
    const rawChange = rawChangeValue !== null ? rawChangeValue.trim() : null
    const rawIsSingleSid = rawChange && rawChange.indexOf(',') === -1 && QUICK_SID_RE.test(rawChange)
    if (rawIsSingleSid) {
      // --done --change quick-<uuid8>：精确恢复（撤销 1373-1376 把它误当 linkedChanges）
      quickSessionId = rawChange
      changeName = rawChange
      linkedChanges = []
    } else if (!changeName) {
      // 未精确指定：非 --done 必生成新 sessionId；--done 先 fallback current-quick-run-id，读不到再生成
      const isDoneLike = isDone || isStatus || isSkip || isReset || isReopen
      if (isDoneLike) {
        try {
          const runtimeRoot = resolveRuntimeRoot(platformOpts, specRoot)
          const idFile = join(runtimeRoot, 'current-quick-run-id')
          if (existsSync(idFile)) {
            const v = readFileSync(idFile, 'utf8').trim()
            if (QUICK_SID_RE.test(v)) { quickSessionId = v; quickFallbackUsed = true }
          }
        } catch {}
      }
      if (!quickSessionId) {
        // 坑 quick-done-长静默与快照行尾假阳性 坑3（2026-09-21 实证）：`quick --status` 不带
        // --change 时缺省语义是「新建」而非「查看」——查进度忘带 --change 直接误开空壳会话
        //（需 --cancel 清理）。只读意图（--status）拦截：读 current marker 与最近 guard 目录
        // 展示最近会话状态 + 提示带 --change，零副作用退出（绝不新建）。
        if (isStatus) {
          const recentRoot = resolveRuntimeRoot(platformOpts, specRoot)
          let recent = null
          try {
            const idFile = join(recentRoot, 'current-quick-run-id')
            if (existsSync(idFile)) {
              const v = readFileSync(idFile, 'utf8').trim()
              if (QUICK_SID_RE.test(v)) recent = v
            }
          } catch { /* 读失败按无 marker 处理 */ }
          if (!recent) {
            try {
              const sessRoot = join(recentRoot, 'quick-sessions')
              if (existsSync(sessRoot)) {
                const cands = readdirSync(sessRoot, { withFileTypes: true })
                  .filter(d => d.isDirectory() && QUICK_SID_RE.test(d.name))
                  .map(d => ({ name: d.name, m: statSync(join(sessRoot, d.name, 'guard.json')).mtimeMs }))
                  .filter(x => x.m > 0)
                  .sort((a, b) => b.m - a.m)
                if (cands.length > 0) recent = cands[0].name
              }
            } catch { /* 枚举失败按无近期会话处理 */ }
          }
          console.log('ℹ️ `run quick --status` 不带 --change 查的是最近会话，不会新建（查进度请带 --change <sessionId>）')
          if (recent) {
            console.log(`   最近会话: ${recent}（本命令将展示其状态）`)
            quickSessionId = recent
            quickFallbackUsed = true
          } else {
            console.log('   本仓无近期 quick 会话记录（current marker 与 quick-sessions 均空）——新工作请走轻量变更（--input 引号内换行合法，可照抄）：')
            console.log('   sillyspec flow start --change <YYYY-MM-DD-名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景')
            console.log('')
            console.log('   成功标准：')
            console.log('   - <可验证标准>"')
            process.exit(0)
          }
        } else {
        // 坑 quick-no-input-placeholder-title（2026-08-24 二期①；2026-09-19 上移）：全新 quick 会话
        // （即将生成新 sessionId）缺 --input 且无可取标题的 --linked-changes → 拒绝启动（exit 2，
        // 零沉没成本）。原位置在 flag 校验之后，但 sessionId 生成/「已建立」公告与 agent-log 平台
        // 上报都在其之前——先宣告「已建立+续用提示」再 exit(2) 留幻影会话观感，且给平台报了一条
        // 永不启动的 agent 日志（2026-09-19 实测踩）；上移到 id 生成前，拒绝路径零输出副作用。
        // --help/-h 豁免：帮助查询不该被拦——flag 校验+--help 短路块已于 2026-09-19 上移至本块
        // 之前（见上方「flag 校验 + --help 短路」段注记），帮助路径到不了这里；本豁免保留为纵深
        // 防御。done-like（--done/--status/--skip/--reset/--reopen）与
        // --cancel 不受限（isDoneLike 含前五者）；--linked-changes 非空可从关联变更提标题。
        if (!(isDoneLike || isCancel) && !inputText
          && !(Array.isArray(linkedChanges) && linkedChanges.length > 0)
          && !flags.includes('--help') && !flags.includes('-h')) {
          console.error('❌ 新 quick 会话必须带 --input "<一句话任务描述>"（或 --linked-changes <a,b> 从关联变更取标题）。')
          console.error('   不带描述启动会落「(quick 任务)」占位标题：平台「快速修复」列表隐藏占位条目、语义标题要拖到最终 --done 才回填，长任务全程不可见。')
          console.error('   用法: sillyspec run quick --input "<一句话任务描述>" [--linked-changes <a,b>] [--files <...>]')
          process.exit(2) // 用法错（新会话无任务描述）→ exit 2
        }
        quickSessionId = 'quick-' + randomUUID().slice(0, 8)
        quickSidFresh = true
        // 归属首建（quick-shared-pointer-stomp，2026-09-19 实证修复）：创建者 agent 身份落
        // owner.json（与 guard.json 同目录，随 --cancel 目录清理销毁）。身份三级
        // flag > env > anon@host——刻意不传 quickChangeName（resolveSessionIdentity 的
        // quick 会话级会把身份解析成会话 id 本身、恒 self 失去区分度）。fail-open：
        // 落盘失败不阻断启动（核验侧 owner 缺失即放行）。
        try {
          writeQuickSessionOwner(resolveRuntimeRoot(platformOpts, specRoot), quickSessionId,
            resolveSessionIdentity({ flagSession: getFlagValue('--session'), warn: false }).session)
        } catch { /* owner 落盘失败 → 核验侧按无 owner 放行 */ }
        // 坑 quick-sync-block-filenotes-and-quicklog-mixed-commit 坑1③：新会话 ID 生成即打印
        // 第一行——后续 agent-log push / spec-sync 等 best-effort 网络动作（平台慢时分钟级）
        // 若把命令拖过 exec 超时，调用方仍能从输出头部拿到 sessionId 续用（--status / guard.json
        // 核对），不会误开空壳新会话。
        console.log(`📌 quick 会话已建立: ${quickSessionId}（后续若超时/中断，用 --change ${quickSessionId} 续用）`)
        }
      }
      changeName = quickSessionId
    } else {
      // 用户显式传了非 sessionId 形态的变更名 → 尊重，不生成 UUID（旧兼容路径）
      quickSessionId = changeName
    }
  }

  // ── quick 会话归属核验（quick-shared-pointer-stomp，2026-09-19 实证修复）──
  // 变更类操作（--done/--skip/--reset/--reopen/--cancel）在会话非本进程新建时核验 owner；
  // --status 只读豁免；fresh 会话本进程刚落 owner 恒过。异主 exit 2——接管=显式
  // --session <owner>（与 change 所有权护栏同语义；身份三级缺省 anon@host 机器级只拦他机）。
  // 无 owner 文件的存量会话放行（brownfield 兼容）。
  if (stageName === 'quick' && !quickSidFresh && quickSessionId
    && (isDone || isSkip || isReset || isReopen || isCancel)) {
    const actorSession = resolveSessionIdentity({ flagSession: getFlagValue('--session'), warn: false }).session
    const ownerVerdict = checkQuickSessionOwner(resolveRuntimeRoot(platformOpts, specRoot), quickSessionId, actorSession)
    if (!ownerVerdict.ok) {
      console.error(`\n❌ quick 会话 ${quickSessionId} 属于其他会话（owner: ${ownerVerdict.owner}），当前会话标识 ${ownerVerdict.actor}，拒绝操作。`)
      console.error('   （多 agent 并行防互踩：共享指针 current-quick-run-id 是 last-writer-wins，2026-09-19 实证异会话 --done 覆写过他人 QUICKLOG 条目）')
      console.error('   - 继续自己的会话：sillyspec run quick --status 查各会话，--change <自己的 quick-xxx> 精确指定')
      console.error(`   - 确需接管他者会话：--session ${ownerVerdict.owner}（显式接管，等同所有权护栏语义）`)
      console.error('   - 会话标识三级：--session > SILLYSPEC_SESSION_ID > anon@<host>（缺省机器级只拦他机）')
      process.exit(2)
    }
  }

  // ── 本地 agent 会话日志登记 + 上报（平台会话展示用，best-effort）──
  // 平台/daemon 模式下 SillyHub 只能看到 CLI 阶段信息，看不到本地 agent 的实际执行日志。
  // 在此探测当前 agent 环境（Claude Code / Codex / ZCode transcript / SILLYSPEC_AGENT_LOG
  // 覆盖），把日志本地路径登记进 <runtimeRoot>/agent-session-log.json（留底）并立即
  // REST 上报平台（POST /api/agent-logs，与进度上报同风格；协议见
  // docs/platform-agent-log-protocol.md）。探测不到不发不写；任何失败只 warn 一行，
  // 绝不阻断 run 主流程。
  // 位置（2026-08-23-agent-activity-sessions task-01）：必须在上方 changeName/quickSessionId
  // 解析完成之后——上报携带会话化上下文 context：entry 级 changeKey/quickId（平台按
  // (workspace, harness, entry.ctx) 聚合建会话；quick 会话 quickId 优先且与 changeKey 互斥）
  // + body 级 hubSessionId（daemon 派发平台会话时注入 env SILLYHUB_SESSION_ID，非空才带）。
  // 两段解析均在顶层作用域，此处统一算一次 context 两值皆可达。
  try {
    const isQuickSession = stageName === 'quick' && Boolean(quickSessionId)
    const hubSessionIdEnv = typeof process.env.SILLYHUB_SESSION_ID === 'string' ? process.env.SILLYHUB_SESSION_ID.trim() : ''
    const agentLogContext = {
      hubSessionId: hubSessionIdEnv || null,
      // quick 会话 → quickId（quick-<8hex> 完整原样，不剥前缀）；普通场景 → changeKey（--change 值，无则 null）
      changeKey: isQuickSession ? null : (changeName || null),
      quickId: isQuickSession ? quickSessionId : null,
    }
    const { recordAgentLogInvocation } = await import('../agent-session-log.js')
    const r = await recordAgentLogInvocation({
      cwd,
      invokedCwd,
      platformOpts,
      specBase,
      context: agentLogContext,
      // 2026-11-30-sync-tails-background：命令入口要求后台上报（本地留底已同步落盘）
      background: true,
      // 只记 flag 名不记值（--output 等 flag 值是 agent 工作文本，不进产物）
      command: [stageName, ...flags.filter(t => typeof t === 'string' && t.startsWith('--'))].join(' '),
    })
    if (r && r.isNew && r.latestLogPath) {
      const pushNote = r.pushed === true ? '已上报平台'
        : r.pushed === false ? '上报失败（本地已留底）'
        : r.reason === 'background' ? '后台上报（不阻塞）'
        : '本地留底'
      console.log(`📄 本地 agent 日志已登记（${pushNote}）: ${r.latestLogPath}`)
    }
  } catch { /* best-effort：登记失败不影响 run 主流程 */ }

  // quick 关联变更存在性守卫（坑 quick-change-phantom-linked）：quick 的 --change/--linked-changes
  // 被解析为关联变更后静默接受不存在的名字（quick 不建变更，链接幻影名必是笔误/语义误用——想给
  // 会话起名却传了 --change），后果是 QUICKLOG 挂悬空关联污染 change 关联图谱 + --done 时 sessionId
  // 走 fallback 可能命中他者会话。f70c9c3 只修了「建幻影目录」后果（appendTaskCheckbox 加
  // existsSync 守卫），本守卫把误用拦在 flag 装载层。只校验 CLI 显式装载的 linkedChanges；
  // 持久化 guard.json 复用（下方 run↔--done 之间变更可能被归档）与交互式选择（列表只列存在项）不检。
  if (stageName === 'quick' && linkedChanges.length > 0) {
    const missing = linkedChanges.filter(lc => lc !== 'none' && !existsSync(join(specRoot, 'changes', lc)))
    if (missing.length > 0) {
      console.error(`❌ quick 的 --change/--linked-changes 被当作「关联变更」处理，但以下变更不存在：${missing.join('、')}`)
      console.error('   （quick 不创建变更，关联的变更必须预先存在）')
      console.error('   - 想给会话起名：不要传 --change，sessionId 由 CLI 自动生成（后续 --done 用它）')
      console.error('   - 想关联变更：修正拼写（.sillyspec/changes/ 下已存在的目录名），显式写法 --linked-changes <名>')
      console.error('   - 想新建变更：quick 不建变更，走 brainstorm 完整流程')
      process.exit(2)
    }
  }

  // 解析 --files a.js,b.js（quick 专用：显式声明 allowedFiles）
  // --files 是单值 flag，空格分隔的多文件只取首个致其余静默丢失（坑 quick-files-space-separated-silently-drops）。
  // detectSpaceSeparatedFiles 检测误用 → fail-loud 报错指明逗号用法（同 run --json :109 风格）。
  const spaceSuspects = detectSpaceSeparatedFiles(flags)
  if (spaceSuspects.length > 1) {
    console.error('❌ --files 检测到空格分隔的多文件：CLI 只识别首个，其余会被静默丢弃（边界保护失效）。')
    console.error(`   疑似多文件：${spaceSuspects.join(' ')}`)
    console.error('   --files 是单值参数，多文件请用逗号分隔（无空格）：')
    console.error(`     --files ${spaceSuspects.join(',')}`)
    process.exit(2) // 用法错 → exit 2
  }
  let quickFiles = []
  const filesValue = getFlagValue('--files')
  if (filesValue !== null) {
    quickFiles = filesValue.split(',').map(f => f.trim()).filter(Boolean)
  }

  // 解析 --file-notes "path::括注 || path::括注"（quick 专用：QUICKLOG「文件：」行落盘多行括注）。
  // 旁路注入 quicklog.js（per-process setter），不经 complete 收尾路径透传（避碰多 agent 并发改的收尾热点）。
  // completeQuicklogEntry 读后即清；不传 → '' → 回填审计到的实际文件单行（向后兼容）。
  // 格式 fail-fast（坑 quick-file-notes-format-silent，2026-08-24）：分隔符写错（`|`/`,` 等）时
  // 整段会被静默挤进第一个文件的括注、QUICKLOG 落盘后只能手工修——解析处直接拦。
  let quickFileNotes = ''
  const fileNotesValue = getFlagValue('--file-notes')
  if (fileNotesValue !== null) {
    quickFileNotes = fileNotesValue
    const { validateFileNotesFormat } = await import('../quicklog.js')
    const fv = validateFileNotesFormat(quickFileNotes)
    if (!fv.ok) {
      console.error(`❌ --file-notes 格式不对（${fv.problems.length} 处），已拒绝执行（旧行为会静默挤错进 QUICKLOG，只能手工修）：`)
      for (const p of fv.problems.slice(0, 5)) {
        console.error(`   「${p.seg.slice(0, 80)}」${p.reason}——${p.hint}`)
      }
      if (fv.problems.length > 5) console.error(`   …等共 ${fv.problems.length} 处`)
      console.error('   正确格式: --file-notes "path1::括注1 || path2::括注2"（`||` 双竖线分隔多文件，`::` 分隔路径与括注）')
      process.exit(2) // 用法错（--file-notes 格式非法）→ exit 2
    }
  }
  setQuickFileNotes(quickFileNotes)

  const isAllowNew = flags.includes('--allow-new')
  const isAllowDelete = flags.includes('--allow-delete')
  const isForceBaseline = flags.includes('--force-baseline')
  const isForceRescan = flags.includes('--force-rescan')
  // --no-docs（2026-09-14-quick-exit-tiered-gates task-02，no-docs-flag）：L2 门禁文档认领的显式
  // 豁免布尔 flag（先例上方同款 includes 解析）——只影响 gate 画像 docClaim（exempt-no-docs）
  // 与 [gate] 落账留痕，不改 status/exit code（D-003 advisory），审计链经 completeStep options 透传。
  const isNoDocs = flags.includes('--no-docs')
  // --skip-apply（2026-09-14-change-ownership-guards task-03，D-002@v1）：归档收口门（archive
  // step3 归档移动前 applyWorktree checkOnly 探测未 apply 交付面）的显式跳过布尔 flag——
  // 语义出口在 completeStep → handleArchiveConfirmStep → archiveChangeDirectory（task-02 只
  // 注册白名单透传，本行补 includes 解析进 completeStep options，isNoDocs 同款先例）。
  const isSkipApply = flags.includes('--skip-apply')

  // （--input 启动门原在此处，2026-09-19 上移到 quick sessionId 生成/公告之前——原位置会先
  //  打印「会话已建立+续用提示」并上报 agent 日志再 exit(2)，留幻影会话观感；见上方坑注。）

  const isAuxiliary = auxiliaryStages.includes(stageName)
  // scan 元数据追踪（存储在 stageData.scanMeta 中，completeStep 通过 progress 访问）

  // let：下方 worktree 副本漂移守卫命中时用主仓 specRoot 重建 pm（task-05/D-03）
  let pm = new ProgressManager({ specDir: specRoot })

  // quick 阶段：确定关联变更
  // 优先级：--linked-changes / --change 显式 > 已持久化 quick-guard.json（--done 复用）> 交互式 > 非交互 fallback
  // 关键：--done 收尾时复用首次 run 持久化的 linkedChanges，不在管道/CI 下重复弹交互 prompt。
  // explicitLinked === null 且未传 --change 时才进入此分支（显式 --linked-changes none 不应触发交互）。
  if (stageName === 'quick' && explicitLinked === null && linkedChanges.length === 0) {
    // D-002：guard 按 session 存（.runtime/quick-sessions/<sessionId>/guard.json）。
    // sessionId == changeName == quick-<uuid8>（上面参数解析已确定）。回退读旧单文件 quick-guard.json（task-03 前兼容）。
    let persistedLinked = null
    let persistedAuto = null
    try {
      const sessionGuardFile = join(specRoot, '.runtime', 'quick-sessions', changeName, 'guard.json')
      const legacyGuardFile = join(specRoot, '.runtime', 'quick-guard.json')
      const g = existsSync(sessionGuardFile)
        ? JSON.parse(readFileSync(sessionGuardFile, 'utf8'))
        : (existsSync(legacyGuardFile) ? JSON.parse(readFileSync(legacyGuardFile, 'utf8')) : null)
      if (g && Array.isArray(g.linkedChanges)) persistedLinked = g.linkedChanges
      if (g && Array.isArray(g.linkedChangesAuto)) persistedAuto = g.linkedChangesAuto
    } catch {}
    if (persistedLinked) {
      linkedChanges = persistedLinked
      // autoLinked 溯源同步恢复（--done 复用启动 guard 的关联时，归档闸同样要看到「机器猜的」标记）
      if (persistedAuto) linkedAuto = persistedAuto
    } else {
      const resolved = await resolveQuickLinkedChanges({
        pm, cwd, specDir: specRoot, quickFiles,
        taskDescription: inputText || '',
        nonInteractive: isNonInteractive,
      })
      linkedChanges = resolved.changes
      linkedAuto = resolved.autoLinked
    }
  }

  // execute 阶段必须带 --change：不允许自动检测或默认值，变更名必须由 agent 显式传入
  // --status 豁免（纯查看不需要指定变更）
  if (stageName === 'execute' && !changeName && !isStatus) {
    console.error('❌ execute 阶段必须用 --change <变更名> 指定要操作的变更。')
    console.error('   agent 必须传参，不设默认值、不做自动检测。')
    console.error('   请加 --change <变更名> 重新执行。')
    process.exit(2) // 用法错（execute 必须显式 --change）→ exit 2
  }

  // worktree 副本漂移自动锚定守卫(坑 worktree-execute-spec-drift,D-03@v1):specBase 命中 worktree 内
  // .sillyspec checkout 副本 = agent 误 cd 进 worktree 跑 plan/execute/archive(100% 误操作场景)。
  // 不 exit:自动把 specBase 锚回主仓 wt.mainSpecBase 后继续——进度/产出落主仓,不再写分裂副本(副本随
  // 工作树清理丢失)。必须在 validateChangeExists 之前:副本里 change 目录真实存在,存在性校验会被骗
  // 放行;锚定后用主仓 specBase 复查。覆盖 plan/execute/archive(validateChangeExists 同 Set)。
  // 关键坑:连带重写 specBase/specRoot/specDir + 重建 pm——四者同源派生(pm._customSpecDir 持旧 specRoot),
  // 只改 specBase 会让下游 validateChangeExists(specBase) 与 pm.read(走 pm._customSpecDir) 仍指副本。
  // 平台模式/显式 --spec-dir 跳过(已明确指定,与 line~285 warn / quick 守卫条件对齐)。
  // 其他漂移(下方 changeMissing 守卫 / quick session drift 守卫)非副本场景,仍 exit(2) 不自动纠正。
  if (!platformOpts.specRoot && !specDir
      && ['plan', 'execute', 'archive'].includes(stageName)) {
    const wt = detectWorktreeSpecDrift(specBase)
    if (wt) {
      specBase = wt.mainSpecBase
      specRoot = wt.mainSpecBase
      specDir = wt.mainSpecBase
      pm = new ProgressManager({ specDir: specRoot })
      // 【坑 execute-runs-isolation】下游 runtimeRoot 解析（execute-runs/stage-reviews 落点）经
      // platformOpts 透传读此锚点，落主仓 .runtime，不随 worktree cleanup 整目录删消失。
      // D-02：只参与 runtimeRoot 解析（resolveRuntimeRoot），绝不设 specRoot/runtimeRoot——
      // 否则触发平台 sentinel 副作用（triggerSync/checkApproval 跳过 + prompt 误进平台渲染分支）。
      platformOpts.specDriftAnchor = wt.mainSpecBase
      console.warn(`⚠️ 已自动锚定主仓 spec：${wt.mainSpecBase}（原 cwd 命中 worktree 副本 ${wt.changeName}，已纠正，流程继续）`)
    }
  }

  // --change 变更名存在性校验（治 cwd 漂移误匹配，缺陷 execute-in-place-windows-pitfalls 坑5）：
  // 必须在 pm.read/initChange 之前——initChange 会为 --change 指定的新名字创建 changes/ 目录，
  // 校验若在其后则目录已存在、永远通过。用原始 changeName（--change 参数），覆盖 plan/execute/
  // verify/archive；quick-<8hex> sessionId 与 brainstorm 新建豁免（见 validateChangeExists）。
  const changeMissing = validateChangeExists(specBase, stageName, changeName)
  if (changeMissing) {
    console.error(`❌ ${changeMissing.message}`)
    console.error(`   可能 cwd 漂移——当前 cwd=${cwd}，命中的 spec=${specBase}。`)
    console.error(`   若意图操作别的项目，请 cd 到对应项目根，或用 --spec-dir 指定正确的 spec 目录。`)
    process.exit(2) // 环境错（cwd/spec 漂移）→ exit 2
  }

  // quick 专用 cwd 漂移 fail-fast 守卫（坑 quick-cwd-drift-splits-specdir）：
  // quick 被 validateChangeExists 的 sessionId 豁免（quick-<8hex> 不在 changes/ 下），漂移时除上方
  // countAncestorSpecDirs 的 warn 外无硬守卫 → 无声分裂（progress/artifact/QUICKLOG 落子项目、根
  // 会话停滞）。这里补：当前 specBase 无本 session guard、但祖先链别处有 = 跨 specDir 漂移 → fail-fast。
  // 平台模式/显式 --spec-dir 跳过（specBase 已明确，与 line~285 warn 条件对齐）。
  if (stageName === 'quick' && changeName && /^quick-[0-9a-f]{8}$/.test(changeName)
      && !platformOpts.specRoot && !specDir) {
    const drift = detectQuickSessionDrift(cwd, specBase, changeName)
    if (drift) {
      console.error(`❌ ${drift.message}`)
      console.error(`   当前 cwd=${cwd}，命中的 spec=${specBase}。`)
      process.exit(2) // 环境错（cwd/spec 漂移）→ exit 2
    }
  }

  // Wave 9 / D-017@v1：受管骨架子包阶段准入写前拦截（同源 checkAdmission / identifyManagedRelation）——
  // plan/execute/archive（非只读 --status）在任何 initChange / 进度写入 / worktree 副作用之前判定：
  // managed && !allowed 一律 fail-closed 阻断（含骨架闸/归属损坏/冻结/依赖等），父包清单列名而缺 ownership 亦阻断。
  if (['plan', 'execute', 'archive'].includes(stageName) && !isStatus) {
    const skeletonTarget = changeName || (() => { try { return resolveChangeNameAuto(cwd, specRoot) } catch { return null } })()
    if (skeletonTarget) {
      try {
        const { runMasterAdmission } = await import('./gates.js')
        const { findActiveParentChildEntry } = await import('../master-status.js')
        const { isManagedSkeletonScaffold } = await import('../master-status.js')
        const adm = await runMasterAdmission({ cwd, changeName: skeletonTarget, specBase: specRoot, action: stageName === 'execute' ? 'child-deliver' : 'child-step', phase: stageName })
        const member = adm.managed ? null : findActiveParentChildEntry(specRoot, skeletonTarget)
        const parentArchivedMaster = Boolean(adm.parentId && existsSync(join(specRoot, 'changes', 'archive', String(adm.parentId), 'master.json')))
        // 入口只拦骨架闸与归属/关系异常（dependency/freeze/轮次等既有门在阶段完成或后续专属守卫给精确原因与恢复语义）；
        // parent_relation_lost 仅在父包归档正本在场（terminal freeze guard 会给精确冻结码）时让行，否则同样 fail-closed。
        const isEntryBlockReason = (r) => r.startsWith('child_brainstorm_incomplete:') || r.startsWith('ownership_') || r.startsWith('child_ownership_') || r === 'master_defect:mixed_role' || r.startsWith('child_not_in_active:') || r.startsWith('orphan_child_ownership:') || (r.startsWith('master_defect:') && !(r === 'master_defect:parent_relation_lost' && parentArchivedMaster))
        const admReasons = adm.managed && !adm.allowed ? (adm.reasons || []) : []
        const entryBlockReasons = admReasons.filter(isEntryBlockReason)
        const scaffoldNoOwner = !adm.managed && !member && isManagedSkeletonScaffold(join(specRoot, 'changes', skeletonTarget))
        if (entryBlockReasons.length > 0 || member || scaffoldNoOwner) {
          const reasons = entryBlockReasons.length > 0 ? entryBlockReasons : [`child_ownership_missing:${skeletonTarget}`]
          console.error(`❌ 受管子包阶段准入未满足（${reasons.join('、')}）`)
          console.error(`   ${entryBlockReasons.length > 0 ? (adm.next || '受管子包准入未满足') : (member ? `子包「${skeletonTarget}」在父包 ${member.parentId} active 清单中但缺 master-ownership.json——归属异常，禁止推进` : `目录「${skeletonTarget}」为受管骨架（design.md 含 CLI 生成标记）但缺 master-ownership.json 且父包不可归属——归属异常，禁止推进`)}`)
          console.error(`   零状态写入（未创建进度行/未改阶段/未建 worktree）；请先运行：sillyspec run brainstorm --change ${skeletonTarget}（或核实归属凭据后重试）`)
          process.exit(1)
        }
      } catch (e) {
        console.error(`❌ 受管子包阶段准入核验异常（${(e && (e.code || e.message)) || 'error'}）：${(e && e.message) || e}——fail-closed 停止`)
        process.exit(1)
      }
    }
  }

  // 只读辅助阶段的写意图 flag 清单（下方两处只读短路共用：库不在场前置门 + read 后短路）
  const READONLY_WRITE_ACTIONS = ['--cleanup-remnant', '--align-execute-progress', '--done', '--skip', '--reset', '--reopen', '--wait', '--continue']

  // 只读前置门（2026-10-06-status-multi-active-list）：库文件不在场时不得进入 pm.read()——
  // read() 无显式 --change 先走 listChanges→_ensureDB，会凭空新建空库（只读承诺破防，实测）；
  // 空库撞残留 schema-version 戳无表可查，首个 SELECT 直接崩（no such table: changes）。
  // 库不在场=字面意义的零进度：与零活跃同款空态引导 + exit 0，零落盘。
  if (READONLY_AUXILIARY_STAGES.includes(stageName) && !flags.some(f => READONLY_WRITE_ACTIONS.includes(f))
      && !existsSync(pm._runtimePath(cwd, 'sillyspec.db'))) {
    emitReadonlyEmptyGuide()
    process.exit(0)
  }

  let progress = pm.read(cwd, changeName)

  // task-03 (D-005@v2 / FR-04): READONLY_AUXILIARY_STAGES（status；doctor 已于 2026-09-09-doctor-noai
  // 移出——阶段形态走状态机，顶层 doctor 只读语义由 index.js case 头部分流保真）查询只读短路。
  // 无显式写 flag 时在 registerChange / ensureStageSteps 之前拦截，零副作用：
  //   - 目标 progress 不存在 → 提示「只读查询不建变更」exit 0（不 initChange、不建 default 行，治 8b）
  //   - 目标 progress 存在 → 只读展示，不 seed steps、不刷新 lastActive、不 registerChange
  //     （治 B7 多 agent 并发 lastActive 互相覆盖）
  // 显式写意图不短路：doctor 写操作 flag（--cleanup-remnant / --align-execute-progress）与
  // 步骤动作 flag（--done/--skip/--reset/--reopen/--wait/--continue）走原写路径；--status 本身
  // 是只读查询，纳入短路。--fix 是 worktree doctor 的 flag 不在此列（design.md Phase 4）。
  if (READONLY_AUXILIARY_STAGES.includes(stageName) && !flags.some(f => READONLY_WRITE_ACTIONS.includes(f))) {
    if (!progress) {
      // 多活跃分流（2026-10-06-status-multi-active-list）：read() 无显式 --change 在 ≥2 活跃
      // 时同样返回 null——「有数据但需要点名」被空态文案一律误报成「无数据」（本仓实测
      // 10 行 active、2 个目录待收口却被告知未找到）。前置门保证走到这库必在场，listChanges
      // 纯读；显式 --change 未命中仍走空态引导（点名失败与未点名歧义是两件事）。
      let activeChanges = []
      try { activeChanges = pm.listChanges(cwd) || [] } catch { activeChanges = [] }
      if (!changeName && activeChanges.length >= 2) {
        console.log(`ℹ️ 进度数据存在，但有 ${activeChanges.length} 个活跃变更（未指定 --change，无法确定展示哪个）：`)
        for (const name of activeChanges) {
          // DB 行与目录是两个真相层：目录缺失的幽灵行如实标注（清幽灵走既有 doctor --cleanup-remnant）
          console.log(`   - ${name}${existsSync(pm._changePath(cwd, name)) ? '' : '（本地无目录）'}`)
        }
        console.log(`   → 指定查看其一：sillyspec status --change ${activeChanges[0]}`)
        console.log('   → 恢复面：sillyspec flow status --change <名>')
        process.exit(0)
      }
      emitReadonlyEmptyGuide()
      process.exit(0)
    }
    // 只读展示路径：复用阶段定义渲染当前步骤 prompt（outputStep 对 status/doctor 纯只读），
    // 不落盘任何 progress 改动。--status 走现有 showStatus 展示。
    const readOnlyChange = changeName || progress.currentChange || resolveChangeName(cwd, progress, specRoot)
    if (isStatus) {
      let nextSuggestion = null
      try { nextSuggestion = pm._getNextSuggestion(progress) } catch { /* 读建议失败不阻断展示 */ }
      return showStatus(progress, stageName, nextSuggestion)
    }
    const readonlySteps = await getStageSteps(stageName, cwd, progress, specRoot)
    if (readonlySteps && readonlySteps.length > 0) {
      // 已有进度（历史 seed 过）则渲染当前待办步；无进度从首步开始
      const existingSteps = progress.stages?.[stageName]?.steps
      const pendingIdx = existingSteps ? existingSteps.findIndex(s => s.status === 'pending' || s.status === 'in-progress' || s.status === 'blocked') : -1
      const stepIdx = pendingIdx !== -1 ? pendingIdx : 0
      await outputStep(stageName, stepIdx, readonlySteps, cwd, readOnlyChange, progress.project || null, platformOpts, null, collectStageWaitHistory(progress, stageName))
    }
    return
  }

  if (!progress) {
    // ── 辅助阶段 default 行亲和（坑 default-empty-dir-materialized 配套，2026-09-14 用户反馈①）──
    // default 行是辅助阶段（explore 等）不带 --change 启动时的进度容器（下方 isAuxiliary
    // 兜底 'default'）。此前「续跑也锚回 default」靠的是 changes/default/ 目录在目录计数
    // 解析里的存在感——目录停建后（initChange 对系统 key 不再物化）该隐式锚定失效，
    // 「default 在途 + 恰好一个其他变更目录」会把辅助阶段挂到别人的变更行。这里显式化：
    // 无 --change 且 default 行有在途（非 completed）的本阶段 steps → 锚回 default。
    // 显式 --change 恒优先；非辅助阶段（brainstorm/execute 等）从不落 default，不适用。
    if (!changeName && isAuxiliary) {
      const affinity = resolveAuxiliaryDefaultAffinity(pm, cwd, stageName)
      if (affinity) {
        changeName = affinity
        progress = pm.read(cwd, affinity)
      }
    }
    // ── done-like 存在性守卫（坑 done-phantom-change-silent-create，2026-09-04 事故元凶①）──
    // --done/--skip/--wait/--continue/--reset/--reopen 都预设「目标 change 已存在于当前进度库」。
    // 此前 !progress 时无条件 initChange 静默新建——接管指针切库/换库后 --change 指向旧库的
    // 变更名，新库里凭空建幻影变更再把动作记上去。目标已物化（changes/ 目录或 quick 会话
    // guard 存在）仍放行走下方 initChange 自愈（DB 重建/迁移后从目录物化是合法恢复路径）。
    // !progress 前置：上方亲和已锚到 default 行（DB 在途）时目标已确证存在，不走磁盘物化判据。
    if (!progress && (isDone || isSkip || isWait || isContinue || isReset || isReopen)) {
      const actionFlag = isDone ? '--done' : isSkip ? '--skip' : isWait ? '--wait'
        : isContinue ? '--continue' : isReset ? '--reset' : '--reopen'
      const guardTarget = changeName || resolveChangeNameAuto(cwd, specRoot)
      if (!doneLikeTargetMaterialized({
        target: guardTarget,
        specBase,
        quickSessionsDir: resolveQuickSessionsDir(platformOpts, specBase),
      })) {
        const pointerPath = join(cwd, '.sillyspec-platform.json')
        const pointerMode = existsSync(pointerPath)
        let activeList = []
        try { activeList = pm.listChanges(cwd) } catch { /* 列举失败不掩盖主报错 */ }
        console.error(`❌ ${actionFlag} 找不到目标变更的进度，拒绝静默新建（防幻影变更）。`)
        console.error(`   目标变更: ${guardTarget || '(未指定 --change，且当前库无唯一活跃变更)'}`)
        console.error(`   当前进度库: ${specBase}${pointerMode ? `（平台接管指针 ${pointerPath} 指向此库）` : '（本地模式）'}`)
        console.error(`   本库活跃变更: ${activeList.length > 0 ? activeList.join('、') : '(无)'}`)
        console.error('   排查：')
        console.error(`   ① 变更名是否打错——从上面活跃列表选，或 sillyspec progress show 查看各变更进度`)
        if (pointerMode) {
          console.error(`   ② 最近是否切换/重建过平台接管指针（重跑平台 scan 会换库）——原变更可能留在旧库：检查 ${pointerPath} 的 specRoot，或用 --spec-dir 显式指回旧库`)
        } else {
          console.error(`   ② cwd 是否漂移/切库——用 --spec-dir <路径>/.sillyspec 显式指定正确的进度库`)
        }
        if (stageName === 'quick' || /^quick-[0-9a-f]{8}$/.test(guardTarget || '')) {
          console.error(`   ③ quick 会话跨进程恢复须带 --change <quick-session-id>；本库无该会话 guard——会话可能属于旧库`)
        } else if (stageName === 'explore' && activeList.includes('default')) {
          // 坑 explore-done-change-default-hint（2026-09-14 用户反馈①）：explore 不带 --change 启动
          // 时进度按约定挂 default 变更行（isAuxiliary 兜底），多活跃变更库（多 agent 并行常态）
          // 目标解析失败被拒时，③ 只指 brainstorm 新建路径——对「进度就在 default 行」的 explore
          // 会话是误导（用户实证要靠 --status 才摸出来）。default 在活跃列表 = 有辅助阶段在途，
          // 补指向自身的 --change default 出口。
          console.error(`   ③ explore 阶段进度默认挂在 default 变更行——本库 default 在活跃列表，重试加 --change default`)
        } else {
          console.error(`   ③ 确要新建变更：先 sillyspec run brainstorm --change <名>（不带 ${actionFlag}）`)
        }
        process.exit(2) // 用法/环境错（目标变更不在当前库）→ exit 2
      }
    }
    // ── 变更名日期前缀门禁（brainstorm step6 规则 CLI 化，2026-09-11 实证 friction-signal-hint）──
    // 格式 YYYY-MM-DD-<简短描述> 此前只是 prompt 约束，agent 自拟名/重命名丢前缀时 CLI 照单
    // 全收静默物化。只拦「净新建」：DB 无行（!progress 已证）+ changes/（含 archive/）无目录；
    // 已物化存量（含归档无前缀旧名 auto-flow-optimization 等）不追诉，照常自愈初始化。
    // quick 阶段豁免：其 changeName 是会话 key（quick-<8hex>），非变更名。
    if (changeName && stageName !== 'quick' && !/^quick-[0-9a-f]{8}$/.test(changeName)
      && !existsSync(join(specBase, 'changes', changeName))
      && !existsSync(join(specBase, 'changes', 'archive', changeName))) {
      try {
        assertDatedChangeName(changeName)
      } catch (e) {
        console.error(`❌ ${e.message}`)
        console.error(`   重试：sillyspec run ${stageName} --change <YYYY-MM-DD-简短描述>`)
        process.exit(2) // 用法错（新变更名格式非法）→ exit 2
      }
    }
    // 如果指定了变更名或有变更目录，自动初始化变更的 progress
    const autoChange = changeName || resolveChangeNameAuto(cwd, specRoot)
    if (autoChange) {
      // 归档同名幽灵复活门（坑 archived-change-resurrect-by-merge，2026-10-10 实证：远端
      // merge 把已归档变更的旧四件套带回活跃路径，run <stage> 见活跃目录即自动注册新进度行、
      // 幽灵态推上平台）。活跃目录与 changes/archive/<同名>/ 并存且库内无该变更活跃行 →
      // 拒绝注册，指向两出口（认归档：清幽灵目录 / 真要重开：换新名或先恢复归档）。
      try {
        const _archiveDup = join(specBase, 'changes', 'archive', autoChange)
        if (existsSync(_archiveDup) && !progress) {
          let _activeRows = []
          try { _activeRows = pm.listChanges(cwd) } catch { /* 列举失败按无活跃行处置 */ }
          if (!_activeRows.includes(autoChange)) {
            console.error(`❌ 拒绝注册：${autoChange} 已有归档目录（changes/archive/${autoChange}/），当前活跃目录疑似 merge 带回的幽灵复活（库内无活跃行）。`)
            console.error('   两个出口：')
            console.error(`   ① 认归档（多数场景）：git rm -r .sillyspec/changes/${autoChange} 清幽灵目录后提交；归档侧工件在 changes/archive/${autoChange}/`)
            console.error('   ② 确要重开同名变更：先换新变更名（推荐），或恢复归档（mv 回活跃目录并清理库内 archived 行）后再跑')
            console.error('   核对：递归 diff 活跃 vs 归档目录确认归档侧为超集零信息损失（坑内处置实录）')
            process.exit(2)
          }
        }
      } catch { /* 守卫异常不拦正常注册（fail-open）*/ }
      // 创建时即写 title（与 name/KEY 同时落 db）：--input 首行过提炼 deriveShortChangeTitle
      // （目标 20/上限 30 自然标点截断；2026-10-16-short-change-title，50 字硬切残句淘汰）
      // 优先，长输入兜底 sanitizeDesc 压行，无则用 name 兜底。
      // proposal 还没写、无权威标题来源，这是临时值；brainstorm/plan 完成 proposal/design 落盘后由
      // complete.js 通用完成路径 deriveTitleFromLinkedChange 刷新为真实 # 标题（与 quick 启动 title 同源）。
      const _netFreshTitle = inputText ? (deriveShortChangeTitle(inputText) || sanitizeDesc(inputText)) : autoChange
      progress = pm.initChange(cwd, autoChange, { title: _netFreshTitle })
      // 变更身份行（2026-11-15-change-key-visibility）：净新建注册成功即输出 key+名称+必须转述
      // 指令——brainstorm 显式 --change 入口走此路径；title 为创建时点临时值（后续由真实标题刷新）
      console.log(renderChangeIdentityLine(autoChange, _netFreshTitle))
    } else if (isAuxiliary) {
      let autoName = changeName || resolveChangeNameAuto(cwd, specRoot) || 'default'
      // archive 特例：归档后变更从活跃列表排除（listChanges WHERE status='active'），
      // 不带 --change 回退 default 会读错变更。无活跃变更时取最新归档变更，读其现有 progress。
      // 归档目录名 = 原变更名恒等迁移（archiveDestDirName 不改名），直接原名对读——此前按
      // 「日期前缀过滤 + 剥日期」找，剥出的短名与 DB 行名（含日期）恒不符 → pm.read 返回
      // null → initChange 凭空建幻影变更再跑 archive（坑 archive-fallback-phantom-change）。
      if (stageName === 'archive' && autoName === 'default') {
        try {
          const archiveDir = join(specBase, 'changes', 'archive')
          if (existsSync(archiveDir)) {
            const latest = readdirSync(archiveDir, { withFileTypes: true })
              .filter(d => d.isDirectory())
              .map(d => d.name)
              .sort()
              .pop()
            if (latest) {
              autoName = latest
              progress = pm.read(cwd, autoName)
            }
          }
        } catch {}
      }
      changeName = autoName
      if (!progress) {
        // auxiliary 创建也写 title（--input 优先 / name 兜底），同上完整流程语义。
        progress = pm.initChange(cwd, autoName, { title: inputText ? (deriveShortChangeTitle(inputText) || sanitizeDesc(inputText)) : autoName })
        // initChange 可能因 project 表为空返回 null
        if (!progress) {
          progress = { currentStage: stageName, stages: {}, lastActive: new Date().toLocaleString('zh-CN', { hour12: false }), project: '' }
        }
      }
    } else {
      // brainstorm 作为流程入口，自动生成变更名并初始化
      if (stageName === 'brainstorm') {
        if (isDone) {
          console.error('❌ --done 找不到变更进度数据。')
          console.error('   请用 --change <变更名> 指定要完成的变更，')
          console.error('   或先运行 sillyspec run brainstorm --change <变更名> 初始化。')
          process.exit(2) // 用法错（--done 找不到变更，未传 --change）→ exit 2
        }
        // task-03 (D-006@v1 / FR-05): 无 --change 仅当无已存在活跃变更时 auto-create；
        // 多活跃变更仓强制 --change（exit 2 引导），防 B8 幽灵变更。
        // 2026-10-13-autocreate-atomic-claim：listChanges 检查 + initChange 两步非原子
        // （并行进程同过检查各建一行，2026-10-13-new-change-e5a27813 事故实证）——改
        // initChangeIfNoActive 单语句原子抢占，败者走同一引导。
        const date = new Date().toISOString().slice(0, 10)
        const autoName = `${date}-new-change-${randomBytes(4).toString('hex')}`
        const _autoTitle = inputText ? (deriveShortChangeTitle(inputText) || sanitizeDesc(inputText)) : autoName
        const claim = pm.initChangeIfNoActive(cwd, autoName, { title: _autoTitle })
        if (!claim.created) {
          const activeChanges = claim.activeChanges || []
          console.error(`❌ 已存在 ${activeChanges.length} 个活跃变更，run brainstorm 无 --change 不会自动创建新变更。`)
          console.error(`   活跃变更：${activeChanges.join('、')}`)
          console.error('   请用 --change <变更名> 指定要操作的变更，')
          console.error('   或先归档/收尾现有活跃变更后重试。')
          process.exit(2) // 用法错（多活跃变更未指定 --change）→ exit 2
        }
        console.log(`🔄 自动创建变更：${autoName}`)
        // 变更身份行（2026-11-15-change-key-visibility）：自动创建后 key+名称+必须转述指令；
        // 无 --input 时 title 兜底=autoName（名称与 key 同值，如实展示）
        console.log(renderChangeIdentityLine(autoName, _autoTitle))
        console.log(`  提示：可以用 --change <名称> 指定自定义变更名`)
        console.log(`  或事后重命名：sillyspec change-rename ${autoName} <新名称>`)
        progress = claim.progress
        changeName = autoName
      } else if (stageName === 'auto') {
        // auto 零活跃建变更（2026-09-08-auto-driver D-003@v1，Grill P1-②）：SKILL 启动命令即
        // run auto --input——此前此处 exit 2 是断头路。复用 brainstorm 命名（date-new-change-hex）。
        // pm.read 对零/多活跃都返 null——多活跃报错列候选（不隐式选择），零活跃才建。
        // 2026-10-13-autocreate-atomic-claim：同 brainstorm 改原子抢占；顺带收紧「恰好 1 个
        // 活跃也建第二个」的旧宽限（旧 >1 检查与其「零活跃才建」注释自相矛盾，且计数宽限
        // 正是并发双建的温床）——1 活跃现与多活跃同走 exit 2 引导。
        const date = new Date().toISOString().slice(0, 10)
        const autoName = `${date}-new-change-${randomBytes(4).toString('hex')}`
        const claim = pm.initChangeIfNoActive(cwd, autoName, { title: inputText ? (deriveShortChangeTitle(inputText) || sanitizeDesc(inputText)) : autoName })
        if (!claim.created) {
          const activeCount = claim.activeChanges || []
          console.error(`❌ 已存在 ${activeCount.length} 个活跃变更，run auto 无法自动定位目标。`)
          console.error('   活跃变更：' + activeCount.join('、'))
          console.error('   请用 --change <变更名> 显式指定，或先归档/收尾现有变更。')
          process.exit(2)
        }
        console.log(`🔄 auto 模式自动创建变更：${autoName}（可用 --change 指定名称，或事后 change-rename）`)
        progress = claim.progress
        changeName = autoName
      } else {
        console.error('❌ 未找到进度数据，请先运行 sillyspec init 或指定 --change <变更名>')
        // 自愈引导（坑 suggestion-command-missing-change 同族）：多活跃变更仓不带 --change 时
        // pm.read 无法自动定位（单活跃可自动），列出候选让 agent 一步补对，而非盲猜变更名
        try {
          const activeChanges = pm.listChanges(cwd)
          if (activeChanges.length > 1) {
            console.error(`   当前有 ${activeChanges.length} 个活跃变更（无法自动定位），请显式指定：`)
            for (const c of activeChanges) console.error(`   - --change ${c}`)
          }
        } catch { /* 列举失败不掩盖原报错 */ }
        process.exit(2) // 环境错（未 init / 未传 --change）→ exit 2
      }
    }
  }

  // 确保 progress 有 currentChange
  // ── 无变更归属辅助阶段豁免吸附（2026-11-15-auxiliary-scan-no-stick FR-01）──
  // scan/explore 是辅助阶段（definition.auxiliary，无变更归属）——原实现无 --change 时
  // resolveChangeName 兜底吸附仓内活跃变更，随后混跑回退块把「在轻量跑道变更上跑 run <stage>」
  // 当升厚意图拦进 --upgrade-thick 同意门：任一活跃变更在场即整仓跑不了 scan（变更越忙、
  // 文档越需要重扫的时刻通道恰好被锁死；且 currentChange 指向谁取决于并行会话推进，行为
  // 状态敏感不可预测——2026-11-14 端到端在 multi-agent-platform 实证被拦+libuv 崩溃）。
  // quick/archive 虽在 AUXILIARY_STAGES 但有变更归属语义（quick 会话/archive 收口锚定变更），
  // 不豁免；status/doctor 走 READONLY_AUXILIARY_STAGES 分流不受影响。
  const NO_CHANGE_AUXILIARY_STAGES = new Set(['scan', 'explore'])
  const effectiveChange = NO_CHANGE_AUXILIARY_STAGES.has(stageName)
    ? null
    : (changeName || progress.currentChange || resolveChangeName(cwd, progress, specRoot))

  // Wave 9 / D-017@v1：已误入空 plan/execute/archive 的受管子包经 run brainstorm 安全恢复（不要求用户手动 reset）
  if (stageName === 'brainstorm' && effectiveChange && !isDone && !isSkip && !isReset && !isReopen && !isStatus && !isWait && !isContinue) {
    try {
      const { identifyManagedRelation } = await import('../master-manifest.js')
      const rel = identifyManagedRelation({ specBase: specRoot, parentId: effectiveChange })
      if (rel.kind === 'child' && rel.childOwnership && rel.childOwnership.record) {
        const prev0 = progress.currentStage || ''
        const sd0 = progress.stages && progress.stages[prev0]
        if (['plan', 'execute', 'archive'].includes(prev0) && sd0 && sd0.status !== 'completed') {
          const steps0 = Array.isArray(sd0.steps) ? sd0.steps : []
          const anyCompleted = steps0.some((s) => s && !['pending', 'in-progress'].includes(String(s.status)))
          const bsDone = progress.stages?.brainstorm?.status === 'completed'
          if (!bsDone && !anyCompleted) {
            progress.stages[prev0] = { status: 'pending', steps: [] }
            progress.currentStage = 'brainstorm'
            pm._write(cwd, progress, effectiveChange)
            console.log(`♻️ 受管子包 ${effectiveChange} 尚未完成 brainstorm 却误入 ${prev0} 阶段（该阶段无已完成步骤）——已自动回退误入阶段并继续 brainstorm（无需手动 reset 真实变更）`)
          } else if (!bsDone && anyCompleted) {
            console.error(`❌ 受管子包 ${effectiveChange} 尚未完成 brainstorm，但 ${prev0} 阶段已有已完成步骤——不自动清除；请核实该阶段产出后决定保留或按既有修订流程回退（不要求直接 reset 真实变更）`)
            process.exit(1)
          }
        }
      }
    } catch (e) {
      console.warn(`⚠️ 误入阶段安全恢复检测异常（不阻断 brainstorm 正常路径）: ${e && e.message ? e.message : e}`)
    }
  }

  // ── Q7：quick --done 不带 --change 时 fallback 读 current-quick-run-id 可能命中他者会话 ──
  // 并发两 quick 会话：B 后启动覆盖 A 的 id（last-writer-wins），A 的 --done 不带 --change → 读到 B 的 sessionId
  // → 误操作 B 的 progress/QUICKLOG。fallback 命中的会话若已完成或无可推进步骤（id stale / 他者已收尾），
  // 拒绝推进并要求显式 --change。（live A/B race 需 per-session 锚 commit，见 review Q2/D2，本守卫只兜 stale/completed。）
  if (stageName === 'quick' && isDone && quickFallbackUsed) {
    const qs = progress.stages.quick
    const hasActionable = qs?.steps && qs.steps.some(s => s.status === 'pending' || s.status === 'waiting' || s.status === 'in-progress')
    if (!qs || qs.status === 'completed' || !hasActionable) {
      console.error(`\n❌ --done 未带 --change，回退读到的 quick 会话 ${changeName} 已不可推进（已完成或无待办步骤）。`)
      console.error(`   并发多 quick 会话时 .runtime/current-quick-run-id 可能指向他者会话（last-writer-wins）。`)
      console.error(`   请显式带 --change <quick-session-id> 指定要完成的会话（sillyspec run quick --status 查各会话进度）。`)
      process.exit(2) // 用法错（fallback 命中 stale/他者会话）→ exit 2
    }
  }

  // -- auto 模式：自动推进所有流程阶段
  if (stageName === 'auto') {
    return await runAutoMode(pm, progress, cwd, flags, effectiveChange, platformOpts)
  }

  // --change 只作为变更名标识，不再拦截流程
  // 注册变更到全局活跃列表（如果尚未注册）
  if (effectiveChange) {
    pm.registerChange(cwd, effectiveChange)
    // ── watcher 拉起（R7 切片一 / D-001：观测与协议解耦）──
    // effectiveChange 解析后无条件 spawn（不做「检测新建」——registerChange 是 INSERT OR
    // IGNORE 不返回新建信号），活锁在跑由单飞锁合并 coalesced。best-effort：失败只 warn
    // 绝不阻断主流程；未连接平台也 spawn（本地 jsonl 是事件唯一真相源）；
    // SILLYSPEC_WATCHER=0 逃生阀。default 容器行不监听（非真实变更）。
    if (effectiveChange !== 'default') {
      // ── 混跑回退写侧（R7 切片二 / FR-06 / D-002：thin change 上跑 run <stage> = 该 change
      // 回 legacy 记账——flow done 读侧拒裁并指路厚档；两套记账不叠加。一次性置位留痕。）──
      // 升厚同意门（2026-09-25-thin-upgrade-consent，R16 实测驱动）：轻量→完整是成本数倍的资源
      // 决策，归属用户——agent 不得凭 CLI 的 advisory 自行转道。混跑回退须显式 --upgrade-thick
      // （=「用户已同意」的落痕 flag，同 --force 留痕先例）；无 flag 拒跑指路。
      try {
        const flowStatePath = join(specRoot, 'changes', effectiveChange, 'flow-state.yaml')
        if (existsSync(flowStatePath)) {
          const { readFlowState, writeFlowState } = await import('../flow.js')
          const changeDir = join(specRoot, 'changes', effectiveChange)
          const st = readFlowState(changeDir)
          if (st && !st.legacy_fallback) {
            if (!flags.includes('--upgrade-thick')) {
              console.error(`⛔ 本变更在轻量跑道上（flow-state 在场）——升厚走完整流程需用户同意，agent 不得自行转道：`)
              console.error(`   · 征得用户同意后带 --upgrade-thick 重跑本命令（落痕留档，首次转厚即转）`)
              console.error(`   · 用户未确认或选择轻量跑 → 继续轻量变更：先答 spec 面并过批准再干活（未批准先 flow approve），收口 sillyspec flow done --change ${effectiveChange}`)
              process.exit(2)
            }
            writeFlowState(changeDir, { legacy_fallback: true, upgraded_by_consent: new Date().toISOString() })
            console.warn(`⚠️ [flow] thin change「${effectiveChange}」经用户同意（--upgrade-thick 落痕）升厚——已混跑回退 legacy（flow done 将按厚档拒裁并指路；两套记账不叠加）`)
          }
        }
      } catch { /* 探测失败不阻断既有 run 流程（process.exit 直出不经 catch） */ }
      try {
        const { spawnWatcher } = await import('../watcher.js')
        const r = await spawnWatcher(cwd, effectiveChange, { ...platformOpts, specBase })
        if (r.status === 'spawned') {
          console.log(`🔄 [watcher] 观测旁路已拉起（产物签名轮询，事件恒带 provisional:true）: ${effectiveChange}`)
        }
      } catch (e) {
        console.warn(`⚠️ [watcher] 拉起失败（观测旁路 best-effort，不影响主流程）: ${(e && e.message) || e}`)
      }
    }
    // ── 所有权首建 claim（2026-09-14-change-ownership-guards task-02 / FR-01 / D-001@v1）──
    // run <stage> 启动即认领 owner（claimChangeOwner 守卫语义：已有值不覆盖——他人持有不抢
    // 也不拒；拒绝语义只锁接管类操作，见 index.js apply/cleanup/assess 接线）。会话标识三级：
    // quick 会话=changeName 本身（quick-<8hex>，既有 sessionId 机制——guard 按 change 名落盘
    // 天然跨进程，selfSession==changeName 恒 self）；full-flow=--session > env
    // SILLYSPEC_SESSION_ID > anon@host 机器级降级（降级时一次性教学 warning）。
    // default 容器行不认领：辅助阶段共享容器非真实变更，挂伪所有权没有消费者还添噪声。
    // fail-open：claim 失败不阻断启动（护栏判定退回 no-owner 放行）。
    try {
      if (effectiveChange !== 'default') {
        const ident = resolveSessionIdentity({
          flagSession: getFlagValue('--session'),
          quickChangeName: stageName === 'quick' ? effectiveChange : null,
          // anon 降级教学 marker 落盘根用 dirname(specRoot)（锚定后的主仓根）而非裸 cwd：
          // worktree 副本 cwd（execute 在 .sillyspec/.runtime/worktrees/<c>/ 内跑）会把
          // marker mkdir 进副本 .runtime（worktree-execute-spec-drift AC-A6 副本零写入实证），
          // 且副本随 cleanup 删除、marker 永不跨会话去重——落到持久主仓根才是教学降频语义。
          cwd: dirname(specRoot),
        })
        pm.claimChangeOwner(cwd, effectiveChange, ident.session)
      }
    } catch { /* claim 失败不阻断启动 */ }
  }

  // ── 所有权写路径断言（2026-09-20 双写碰撞实证修复）：claim 只「不抢不拒」，写操作还须
  // assert——今晚实证两会话并行驱动同一 change（owner=zcode-fr-l2 他人活跃中，另一会话的
  // 三条 --done 直通落库，步骤槽混写）。拦截面=写 flag（--done/--reset/--reopen/--skip/
  // --answer/--confirm/--files：quick 边界追加也是写）；读路径（prompt 显示/--status）不拦
  // （index.js apply/cleanup 只读不接同款）。语义同接管类：self/no-owner 放行；
  // takeover-stale（活跃窗外）放行并自动接管重写 owner；blocked-active-owner 拒绝（结构化
  // 错误 + 指引）；--takeover 显式强制（逃生阀，重写留痕）。quick 会话身份=changeName 恒
  // self 零影响；default 容器跳过（同上方 claim）。fail-open：断言异常不拦（护栏退 no-owner）。
  if (effectiveChange && effectiveChange !== 'default') {
    const _isWriteOp = isDone || isReset || isReopen || isSkip
      || flags.includes('--answer') || flags.includes('--confirm') || flags.includes('--files');
    if (_isWriteOp) {
      try {
        const ident = resolveSessionIdentity({
          flagSession: getFlagValue('--session'),
          quickChangeName: stageName === 'quick' ? effectiveChange : null,
          cwd: dirname(specRoot),
        })
        const check = pm.assertChangeOwnership(cwd, effectiveChange, {
          selfSession: ident.session, nowMs: Date.now(), forced: flags.includes('--takeover'),
        })
        if (check.allowed) {
          if (check.action !== 'self') pm.setChangeOwner(cwd, effectiveChange, ident.session)
        } else {
          console.error(`\n🚫 变更 ${effectiveChange} 正被其他会话持有（owner: ${check.owner}，最后活跃: ${check.lastActive || '未知'}），活跃窗口 ${Math.round(check.heartbeatMs / 60000)} 分钟内拒绝写操作（--done/--reset/--reopen/--skip/--answer/--confirm/--files）`)
          console.error(`   两个会话同时驱动同一 change 会步骤槽混写（2026-09-20 实证）。确认对方已放弃：等活跃窗过期后重试（自动接管），或本条命令加 --takeover 显式强制接管（重写 owner 留痕）；或与对方会话协调归属。`)
          process.exit(1)
        }
      } catch { /* 断言异常不拦（fail-open，同 claim） */ }
    }
  }

  // 交付终态冻结前置守卫（Wave 7 对抗审查 P2-1/P2-2）：父包归档且本子包已纳入正式联合结论 → 非 archive 阶段的 --reset / --reopen
  // 在任何进度写入前拒绝（--reopen 会先按 plan.md 重解析 steps 写库再进 reopenStage；--reset 经 resetStage 不经准入）——零状态写入
  if ((isReset || isReopen) && effectiveChange && stageName !== 'archive') {
    const { childDeliveryTerminalGuard } = await import('../master-status.js')
    const g = childDeliveryTerminalGuard(specRoot || join(cwd, '.sillyspec'), effectiveChange)
    if (g.frozen) {
      console.error(`\n❌ ${isReset ? '--reset' : '--reopen'} 被拒绝（${g.code}）：${g.message}`)
      process.exit(1)
    }
  }

  // --reset
  if (isReset) {
    return await resetStage(pm, progress, stageName, cwd, effectiveChange, platformOpts)
  }

  // ── 规则 1：completed 阶段直接 run，拒绝（但 --status 放行）──
  const stageStatus = progress.stages[stageName]?.status
  if (stageStatus === 'completed' && !isReopen && !isStatus) {
    console.error(`\n❌ ${stageName} 阶段已完成。`)
    console.error(`   使用 --reopen 进行修订，或 --reset 从头开始。`)
    console.error(`   修订示例: sillyspec run ${stageName} --reopen --from-step <步骤序号或名称>`)
    process.exit(1)
  }

  // ── 规则 5：stale 阶段直接 run，拒绝（但 --status / --reset 放行）──
  if (stageStatus === 'stale' && !isReopen && !isStatus && !isReset) {
    const staleReason = progress.stages[stageName]?.staleReason || '上游阶段已修订'
    console.error(`\n⚠️ ${stageName} 阶段已失效（stale）。`)
    console.error(`   原因：${staleReason}`)
    console.error(`   使用 --reopen --from-step <步骤> 进行修订，或 --reset 从头开始。`)
    process.exit(1)
  }

  // ── --reopen 处理 ──
  if (isReopen) {
    // stale/revising 阶段可能 steps 为空，或者 execute 阶段的 steps 需要从最新 plan.md 刷新
    const stageDataPre = progress.stages[stageName]
    const needsInit = !stageDataPre || !stageDataPre.steps || stageDataPre.steps.length === 0
    // execute 阶段在 reopen 时需要从最新 plan.md 重新解析 steps（plan 可能已变更）。
    // 按名保留旧状态（坑 execute-reopen-wipes-prior-completion）：reopenStage 的语义是
    // 「i < fromStep 保持原状（completed）」，此前预置全 pending 会把 fromStep 之前已完成的
    // 步骤一并清空——CLI 打印「从步骤 N 开始修订」、prompt 注入「之前已完成不需要重做」，
    // 实际 currentIdx 却回到 0，agent 被迫从头重做，修订语义完全失效。
    if (needsInit || stageName === 'execute') {
      const freshSteps = await getStageSteps(stageName, cwd, progress, specRoot)
      if (freshSteps && freshSteps.length > 0) {
        if (!progress.stages[stageName]) progress.stages[stageName] = { status: 'stale', steps: [] }
        const oldSteps = progress.stages[stageName].steps || []
        progress.stages[stageName].steps = freshSteps.map(s => {
          const old = oldSteps.find(step => step.name === s.name)
          return old ? { ...old } : { name: s.name, status: 'pending' }
        })
        pm._write(cwd, progress, effectiveChange)
        progress = pm.read(cwd, effectiveChange) || progress
      }
    }

    const result = pm.reopenStage(cwd, stageName, {
      fromStep: fromStepValue,
      changeName: effectiveChange,
    })
    if (!result.ok) {
      console.error(`\n❌ ${result.error}`)
      if (stageStatus === 'completed') {
        console.error(`\n   提示：sillyspec run ${stageName} --reopen --from-step <步骤序号或名称>`)
      }
      process.exit(1)
    }
    console.log(`\n🔧 ${stageName} 阶段已重新打开（revision ${result.revision}）`)
    console.log(`   从步骤「${result.fromStep}」开始修订`)
    console.log(`   该步骤及之后的产出需要重新生成。`)
    if (stageName === 'execute') console.log(`   ⚡ execute 步骤已从最新 plan.md 重新解析。`)
    console.log('')

    // 重新读取 progress
    progress = pm.read(cwd, effectiveChange) || progress

    // 注入 revision context 到 platformOpts，供 outputStep 使用
    const stageData = progress.stages[stageName]
    if (stageData && stageData.revision > 0) {
      platformOpts._revision = {
        revision: stageData.revision,
        fromStep: stageData.reopenedFromStep,
      }
    }
  } else {
    // 非 reopen 的正常执行：如果阶段处于 revising 状态，也注入 revision context
    const revStageData = progress.stages[stageName]
    if (revStageData && revStageData.status === 'revising' && revStageData.revision > 0 && !platformOpts._revision) {
      platformOpts._revision = {
        revision: revStageData.revision,
        fromStep: revStageData.reopenedFromStep,
      }
    }
  }

  // ── quick --cancel：误启动会话的取消口（数据源 quicklog.js cancelQuickSession）──
  // --change 取 quick-<uuid8> 会话 ID（quick 启动时 CLI echo 的 sessionId）；qlId 从会话 guard
  // 或 --ql 显式参数解析。取消后 db 行注销（quick 会话行非真实变更，直接 unregister 安全）。
  if (stageName === 'quick' && isCancel) {
    const cancelSessionRaw = quickSessionId || changeName
    const qlFlag = getFlagValue('--ql')
    if (!cancelSessionRaw || cancelSessionRaw === 'quick-unknown') {
      console.error('用法: sillyspec run quick --cancel --change <quick-会话ID> [--ql <ql-xxx>]\n  取消误启动的 quick 会话：QUICKLOG 条目翻「已取消」+ tasks.md 挂载行移除 + 会话目录清理 + db 行注销。\n  已完成/已勾选的会话拒绝取消（真实工作记录）')
      process.exit(2)
    }
    // 平台模式对齐（坑 quick-cancel-platform-specbase，2026-09-12 审查批 B-④）：此处原用
    // resolveSpecDir 本地重建 specBase，遮蔽外层平台感知 specBase（:476 specRoot 优先）——
    // 平台模式 guard 恒读不到、QUICKLOG 翻态落错库。guard 查找同其他收敛点走
    // resolveQuickSessionsDir（runtimeRoot 可与 specBase/.runtime 异位，multi-agent-review Q4）。
    // qlId 优先 --ql 显式；否则读会话 guard.json（allocate 时 CLI 写入）；再退 current marker 旁的会话
    let qlId = qlFlag
    if (!qlId) {
      const guardPath = join(resolveQuickSessionsDir(platformOpts, specBase), cancelSessionRaw, 'guard.json')
      try {
        if (existsSync(guardPath)) {
          // 字段名 bug 修复（2026-09-09 §7-5，会话实证：guard 在场仍报「缺失/损坏」）：
          // guard 写侧字段是 quicklogId（run/stage.js quickGuard），旧读侧读 .qlId 恒 undefined
          const g = JSON.parse(readFileSync(guardPath, 'utf8'))
          qlId = g.quicklogId || g.qlId
        }
      } catch { /* guard 损坏 → 下面按找不到报错 */ }
    }
    if (!qlId) {
      // 坑 quick-cancel-blind-after-quicklog-rotation ②③（2026-09-16 实证）：空壳会话
      //（启动即被拒/未写任何条目）无 ql-ID 可传，「显式传 --ql」指引逻辑上不可执行。
      // 两层出口：① guard 缺失但进度库会话行零步骤完成 → 空壳直清（进度注销+目录清理即
      // 成功，条目定位对无条目会话本无意义）；② 仍有疑虑时 --force 跳过条目清理强清。
      const forceCancel = flags.includes('--force')
      let emptyShell = false
      try {
        const sessProgress = pm.read(cwd, cancelSessionRaw)
        const qSteps = sessProgress?.stages?.quick?.steps
        const doneCount = Array.isArray(qSteps) ? qSteps.filter(s => s?.status === 'completed' || s?.status === 'skipped').length : 0
        emptyShell = doneCount === 0
      } catch { /* 读不到进度 → 按非空壳走原报错 */ }
      if (forceCancel || emptyShell) {
        try { pm.unregisterChange(cwd, cancelSessionRaw) } catch { /* 无行可注销不算失败 */ }
        try { rmSync(join(resolveQuickSessionsDir(platformOpts, specBase), cancelSessionRaw), { recursive: true, force: true }) } catch { /* 目录不存在即无事 */ }
        console.log(`🗑️ 已${emptyShell ? '清空壳会话（零步骤完成，无 QUICKLOG 条目可清）' : '强制取消（--force，跳过条目清理）'}: ${cancelSessionRaw}`)
        console.log('   进度行注销 + 会话目录清理完成')
        return
      }
      console.error(`❌ 无法定位会话 ${cancelSessionRaw} 的 qlId（guard.json 缺失/损坏）——显式传 --ql <ql-xxx>（QUICKLOG 条目头）；确认该会话确无条目可清时可用 --force 跳过条目清理`)
      process.exit(1)
    }
    let gitUser = 'unknown'
    try { gitUser = (await import('../git-helper.js')).git(cwd, ['config', 'user.name']) || 'unknown' } catch {}
    const { cancelQuickSession } = await import('../quicklog.js')
    let result
    try {
      result = await cancelQuickSession({ specBase, gitUser, qlId, sessionId: cancelSessionRaw })
    } catch (e) {
      console.error(`❌ 取消失败: ${e.message}`)
      process.exit(1)
    }
    if (!result.ok) {
      console.error(`❌ 取消失败: ${result.reason}`)
      process.exit(1)
    }
    // db 侧：quick 会话行注销（quick-<uuid8> 是进度库里的会话行，非真实变更目录）
    try {
      pm.unregisterChange(cwd, cancelSessionRaw)
    } catch { /* 行不存在/平台模式 → 会话目录清理已完成，db 无行可注销不算失败 */ }
    console.log(`🗑️  已取消 quick 会话 ${cancelSessionRaw}（qlId ${qlId}）`)
    console.log(`   QUICKLOG 条目翻「已取消」: ${result.quicklogFile}`)
    if (result.removedTaskRows.length > 0) console.log(`   tasks.md 挂载行已移除: ${result.removedTaskRows.join('、')}`)
    console.log('   会话 guard 目录与 current marker 已清理（已完成条目不会被取消）')
    return
  }

  // quick 启动（非 --done）：reset steps + 写 current-quick-run-id（本会话 sessionId，作 --done fallback）。
  // sessionId 已在参数解析阶段生成（quickSessionId == changeName == quick-<uuid8>），
  // 这里复用同一值写 current-quick-run-id，保证两处一致。
  // 旧 quick-YYYYMMDD-HHMMSS 时间戳已摒弃（D-003@v1：同秒并发撞）。
  if (stageName === 'quick' && !isDone && !isStatus && !isSkip && !isReset && !isReopen) {
    // 不再无条件 reset steps：原逻辑把任何 quick 非 --done 启动都重置为 pending，致 in-progress
    // 的 quick 中途查 prompt（sillyspec run quick）丢已 done 的 step 进度（报告
    // quick-state-reset-platform-mode）。现保留进度——completed 重跑由 runStage 内
    // currentIdx === -1 自动重置（~1944 行）；in-progress 输出当前 step；全新由
    // ensureStageSteps 初始化；显式从头用 --reset（已由 !isReset 排除出本分支）。
    try {
      const runtimeRoot = resolveRuntimeRoot(platformOpts, specRoot)
      mkdirSync(runtimeRoot, { recursive: true })
      writeAtomicSync(join(runtimeRoot, 'current-quick-run-id'), quickSessionId + '\n')
    } catch (e) {
      // 写失败不能静默：--done 不带 --change 时靠这个文件做跨进程 fallback，写不成就必须显式带 --change
      console.warn(`⚠️ current-quick-run-id 写入失败（${e.message}），--done 必须显式带 --change ${quickSessionId}`)
    }
    // 显式告知 agent 本会话 sessionId + --done 需带 --change（CLI 短进程，run/done 独立进程，
    // sessionId 靠 --change 跨进程传递；不带 --change 时 fallback 读 current-quick-run-id，多会话不可靠）
    console.log(`📌 本 quick 会话 sessionId: ${quickSessionId}`)
    console.log(`   完成时用: sillyspec run quick --done --change ${quickSessionId} --output "..."`)
  }

  // 确保步骤已初始化
  // 坑 archive-batch-31-tool-notes ②（2026-08-30 实证）：漂移重播种（ensureStageSteps 按名
  // 保留完成态）会改变「当前待完成步骤」的身份——旧表当前步「确认归档」、重播种后首个
  // pending 变为新插入的中间步骤，带 --confirm 的 --done 被静默记到非预期步骤上（确认
  // 标志被耗），操作者只见「步骤没完成、提示让补 --confirm」。fail-closed：mutating
  // 命令（--done/--skip/--wait）在当前步身份变化时中止本次执行（重播种已落盘），指引
  // 原样重跑——与 complete.js def↔DB 守卫「原样重跑即自愈」同哲学。首播（无旧表）与
  // 按名保留后当前步不变的重播种不受影响。
  const _preReseedPending = (progress.stages?.[stageName]?.steps || [])
    .find(s => s.status === 'pending' || s.status === 'in-progress' || s.status === 'blocked')?.name || null
  const changed = await ensureStageSteps(progress, stageName, cwd, specRoot)
  if (changed && effectiveChange) {
    pm._write(cwd, progress, effectiveChange)
    // 只读查看（--status）不推平台（2026-10-21-protocol-tax task-06 / FR-06）：重播种是本地
    // 自愈写（保留），平台同步面归写命令与 bg-sync——status 的同步语义对齐 progress show。
    if (!isStatus) triggerSync(cwd, effectiveChange, platformOpts)
    progress = pm.read(cwd, effectiveChange) || progress
  }
  if (changed && _preReseedPending && (isDone || isSkip || isWait)
      && !['execute', 'plan', 'scan'].includes(stageName)) {
    // 仅静态定义阶段（brainstorm/verify/archive/quick…）适用：老表来自旧版 CLI 定义，
    // 重播种改变当前步身份属版本错位、应当显式中止。execute/plan/scan 的步骤表动态构建
    //（plan.md Wave / buildPlanSteps / scanProfile 档位），DB↔定义漂移是常态，「重播种后
    // 继续推进」是设计内自愈流（run-complete-step-validator-rollback 等测试锁住该行为），
    // 不能中止——其错位防护由 complete.js def↔DB 守卫承担。
    const _postReseedPending = (progress.stages?.[stageName]?.steps || [])
      .find(s => s.status === 'pending' || s.status === 'in-progress' || s.status === 'blocked')?.name || null
    if (_postReseedPending && _postReseedPending !== _preReseedPending) {
      const _action = isDone ? '--done' : isSkip ? '--skip' : '--wait'
      console.error(`⚠️ 步骤表漂移重播种后，当前步骤由「${_preReseedPending}」变为「${_postReseedPending}」——本次 ${_action} 未执行，防记到非预期步骤（如 --confirm 被耗在新插入的中间步骤）。`)
      console.error(`   重播种已落盘，原样重跑同一命令即可按新步骤表推进（原 flags 全部生效）。`)
      process.exit(1)
    }
  }

  // --file-notes 非末步硬拒绝（坑 quick-file-notes-nonfinal-ignored → quick-sync-block
  // 坑2 升级，2026-09-13 实证：warn 版仍「先收下再丢弃再告知」——9 条括注静默丢失需凭记忆
  // 重传）。改为 exit 2 直接拒绝：调用方立刻知道参数传错了时机，不做静默丢弃。末步 --done
  //（唯一 pending）是消费点，正常消费。
  if (quickFileNotes !== '' && stageName === 'quick' && !isStatus) {
    try {
      const qSteps = progress?.stages?.quick?.steps
      const pendingCount = Array.isArray(qSteps) ? qSteps.filter(st => ['pending', 'in-progress'].includes(st?.status)).length : 0
      if (!isDone || pendingCount > 1) {
        console.error(`❌ --file-notes 此时不生效（拒绝执行而非静默丢弃）：它只在 quick 末步 --done 时随收尾消费——CLI 是短进程，非末步注入随进程结束即丢。`)
        console.error(`   请去掉 --file-notes 重跑本条命令；括注内容留到末步 --done 时连同 --output 一起传。`)
        process.exit(2)
      }
    } catch { /* 判定失败不阻断（fail-open 维持旧行为） */ }
  }

  // --status
  if (isStatus) {
    // D9：状态展示末尾附「下一步该跑什么」。pm 持有状态机，按 progress 实际进度算出精确命令；
    // 不传则 agent 只看到一堆 step 进度条，却不知道完成后/卡住时下一条命令是什么。
    let nextSuggestion = null
    try { nextSuggestion = pm._getNextSuggestion(progress) } catch { /* 读建议失败不阻断状态展示 */ }
    return showStatus(progress, stageName, nextSuggestion)
  }

  // --skip
  if (isSkip) {
    return await skipStep(pm, progress, stageName, cwd, effectiveChange, platformOpts)
  }

  // --wait: 将 step 设为 waiting（独立于 --done）
  if (isWait) {
    // ── wait 继承盖章锚点校验（2026-09-18-preflight-slimming task-03 / D-003@v2 / FR-03）──
    // --inherit-from <D-xxx@vN> 必须字面存在于变更 decisions.md 的 ## D-xxx@vN 标题
    // （hasDecisionId——task-01 契约，机械零语义）；为假 fail-closed exit 2（R-04 防伪造
    // 锚点），且校验先于 waitStep 任何状态写入——不落任何 wait 状态。changeDir 走命令
    // 上下文既有解析（resolveChangeDir 同款：currentChange 优先、唯一目录兜底）；
    // quick 会话无 changes/ 目录 → changeDir=null → hasDecisionId 恒 false → 同样 exit 2。
    let inheritFrom = null
    if (waitInheritFrom !== null) {
      const inheritChangeDir = resolveChangeDir(cwd, progress, specRoot)
      if (!hasDecisionId(inheritChangeDir, waitInheritFrom)) {
        console.error('❌ 决策 ID 不存在于 decisions.md——继承盖章 fail-closed（防伪造锚点）')
        console.error(`   --inherit-from ${waitInheritFrom}：${inheritChangeDir ? `${join(inheritChangeDir, 'decisions.md')} 内无「## ${waitInheritFrom}」标题` : '当前上下文解析不到变更目录（quick 会话无 decisions.md，继承盖章不适用）'}`)
        console.error('   核对决策编号与版本号（查看 decisions.md 的 ## D-xxx@vN 标题，或 sillyspec derive decisions）后原样重跑本命令')
        process.exit(2) // 用法错（伪造/漂移锚点）→ exit 2
      }
      inheritFrom = waitInheritFrom
    }
        return await waitStep(pm, progress, stageName, cwd, outputText, waitReason, waitOptions, { changeName: effectiveChange, nonInteractive: isNonInteractive && !isInteractive, platformOpts, inheritFrom, waitJson: Boolean(opts.json) })
  }

  // --continue: 从 waiting 恢复
  if (isContinue) {
    return await continueStep(pm, progress, stageName, cwd, continueAnswer, { changeName: effectiveChange, nonInteractive: isNonInteractive && !isInteractive, platformOpts, fromStep: fromStepValue, answersSpec: continueAnswers, decisionReceipt })
  }

  // --done
  if (isDone) {
    // task-03 (D-004@v1 / FR-02): --done 与 runStage（stage.js:35-45）同源状态转换守卫，
    // 含 fromStageData 透传（让 scan failed_post_check 门控对 --done 同样生效）。
    // auxiliary 的 --done 不受影响（checkTransition 对 auxiliary toStage 放行，见 stage-contract.js）。
    // --skip-approval 绕过语义对齐 runStage（打错但放行）。
    const prevStage = progress.currentStage || ''
    const fromStageData = (progress.stages && prevStage && progress.stages[prevStage]) || undefined
    const transition = checkTransition(prevStage, stageName, fromStageData ? { fromStageData } : {})
    if (!transition.allowed) {
      console.error(`❌ 阶段转换不允许: ${prevStage || '(起始)'} → ${stageName}`)
      console.error(`   原因: ${transition.reason}`)
      if (stageName === 'brainstorm' && ['plan', 'execute', 'archive'].includes(prevStage)) {
        console.error(`   提示：若为受管骨架子包误入 ${prevStage}，运行 sillyspec run brainstorm --change ${effectiveChange || '<变更名>'} 将自动安全回退误入阶段（无需手动 reset 真实变更）`)
      } else {
        console.error(`   提示: 使用 --skip-approval 绕过（需明确意图）`)
      }
      await emitRunBlock({ command: 'run', change: effectiveChange || null, stage: stageName, reasonCode: 'transition_blocked', reason: `阶段转换不允许: ${prevStage || '(起始)'} → ${stageName}（${transition.reason || '前置未完成'}）`, missing: [`${stageName} 的前置阶段 ${prevStage || '(起始)'} 未完成，或转换条件未满足`], cwd, json: Boolean(opts.json) })
      if (!isSkipApproval) {
        process.exit(1)
      }
    }
    const doneAnswer = getFlagValue('--answer')
    // isSkipApply/sessionFlag（task-03）：--skip-apply 归档收口跳过 + --session 所有权会话标识，
    // 随 completeStep options 透传（isNoDocs 同款链路）——消费点 archive/quick 收尾 handler。
    // burst 分发门（2026-09-22-stage-burst-fold D-003@v2/FR-06）：白名单主阶段 + readStageBurst
    // 开启 → completeStepBurst 循环收口（completeStep 本体零改动，守卫逐轮生效）；options 原样透传。
    if (STAGE_BURST_STAGES.includes(stageName) && await readStageBurst(cwd)) {
      return await completeStepBurst(pm, progress, stageName, cwd, outputText, inputText, { confirm: isConfirm, changeName: effectiveChange, nonInteractive: isNonInteractive && !isInteractive, platformOpts, doneAnswer, isForceBaseline, isAllowNew, isAllowDelete, isNoDocs, isSkipApply, sessionFlag: getFlagValue('--session'), quickFiles, stepAssert: stepAssertValue, decisionReceipt })
    }
    return await completeStep(pm, progress, stageName, cwd, outputText, inputText, { confirm: isConfirm, changeName: effectiveChange, nonInteractive: isNonInteractive && !isInteractive, platformOpts, doneAnswer, isForceBaseline, isAllowNew, isAllowDelete, isNoDocs, isSkipApply, sessionFlag: getFlagValue('--session'), quickFiles, stepAssert: stepAssertValue, decisionReceipt })
  }

  // 默认：输出当前步骤
  return await runStage(pm, progress, stageName, cwd, effectiveChange, isSkipApproval, platformOpts, { quickFiles, isAllowNew, isAllowDelete, isForceBaseline, isForceRescan, linkedChanges, linkedChangesAuto: linkedAuto, taskDescription: inputText, adoptBranch: stageName === 'execute' && flags.includes('--adopt-branch'), allowInPlace: stageName === 'execute' && flags.includes('--allow-in-place'), sameSession: flags.includes('--same-session') })
}

/**
 * 辅助阶段 default 行亲和：default 行有在途（非 completed、steps 已物化）的本阶段时返回 'default'。
 * steps>0 门槛排除「从未跑过」的空壳行（initChange 播的 pending 空表）——那种行不是在途会话，
 * 不锚（防凭空把 --done 记上去）。只读不抛（无行/读失败 → null）。目录停建后辅助阶段续跑的
 * 显式锚定（见 !progress 块内注释）。completed 永不锚（辅助阶段收尾会 reset 回 pending 可重跑，
 * 见 gates.js auxiliary 重置——reset 后 pending+steps>0 照样锚，即「下一轮 explore 续用 default 行」）。
 */
function resolveAuxiliaryDefaultAffinity(pm, cwd, stageName) {
  try {
    const p = pm.read(cwd, 'default')
    const st = p && p.stages && p.stages[stageName]
    if (st && st.status && st.status !== 'completed' && Array.isArray(st.steps) && st.steps.length > 0) return 'default'
  } catch { /* 读失败不猜（fail-closed，走原解析链） */ }
  return null
}

/**
 * 自动推导变更名（不依赖 progress）
 */
function resolveChangeNameAuto(cwd, specDir = null) {
  const changesDir = join(specDir || resolveSpecDir(cwd), 'changes')
  if (!existsSync(changesDir)) return null
  const entries = readdirSync(changesDir, { withFileTypes: true })
    .filter(e => e.isDirectory() && e.name !== 'archive')
  if (entries.length === 1) return entries[0].name
  return null
}

function showStatus(progress, stageName, nextSuggestion = null) {
  const stageData = progress.stages[stageName]
  const stageDef = stageRegistry[stageName]

  if (!stageData || !stageData.steps || stageData.steps.length === 0) {
    console.log(`阶段：${stageName}（${stageDef?.title || stageName}）`)
    console.log(`进度：未初始化`)
    if (stageData?.status) {
      console.log(`状态：${stageData.status}`)
      if (stageData.staleReason) console.log(`⚠️ 失效原因：${stageData.staleReason}`)
    }
    return
  }

  const steps = stageData.steps
  const completed = steps.filter(s => s.status === 'completed' || s.status === 'skipped').length
  const bar = '█'.repeat(completed) + '░'.repeat(steps.length - completed)

  console.log(`阶段：${stageName}（${stageDef?.title || stageName}）`)
  console.log(`进度：[${bar}] ${completed}/${steps.length}`)

  // ── Revision v1 信息 ──
  if (stageData.status === 'revising') {
    console.log(`\n🔧 修订中 (revision ${stageData.revision || 1})`)
    if (stageData.reopenedFromStep) console.log(`   从步骤：${stageData.reopenedFromStep}`)
    if (stageData.reopenedAt) console.log(`   重开时间：${stageData.reopenedAt}`)
  }
  if (stageData.status === 'stale') {
    console.log(`\n⚠️ 已失效`)
    if (stageData.staleReason) console.log(`   原因：${stageData.staleReason}`)
    console.log(`   建议：sillyspec run ${stageName} --reopen --from-step 1`)
  }
  if (stageData.status === 'completed') {
    console.log(`\n✅ 已完成`)
  }

  console.log('')

  const firstPending = steps.findIndex(s => s.status === 'pending' || s.status === 'in-progress' || s.status === 'blocked')

  if (progress.batchProgress) {
    const bp = progress.batchProgress
    const bpTotal = bp.total || 0
    const bpCompleted = bp.completed || 0
    const bpFailed = bp.failed || 0
    const bpSkipped = bp.skipped || 0
    const bpBarLen = 20
    const bpFilled = Math.round((bpCompleted / Math.max(bpTotal, 1)) * bpBarLen)
    const bpBar = '█'.repeat(bpFilled) + '░'.repeat(bpBarLen - bpFilled)
    const bpParts = []
    if (bpFailed > 0) bpParts.push(`${bpFailed} 失败`)
    if (bpSkipped > 0) bpParts.push(`${bpSkipped} 跳过`)
    const bpSuffix = bpParts.length ? ` (${bpParts.join(', ')})` : ''
    console.log(`\n📊 批量进度: ${bpBar} ${bpCompleted}/${bpTotal}${bpSuffix}\n`)
  }

  steps.forEach((step, i) => {
    const icon = step.status === 'completed' ? '✅' : step.status === 'skipped' ? '⏭️' : step.status === 'waiting' ? '⏸️' : step.status === 'blocked' ? '🚫' : '⬜'
    const isCurrent = (step.status === 'pending' || step.status === 'in-progress' || step.status === 'blocked') && i === firstPending
    const isWaiting = step.status === 'waiting'
    console.log(`${icon} Step ${i + 1}: ${step.name}${isCurrent ? ' ← 当前' : ''}${isWaiting ? ' [WAITING]' : ''}${step.status === 'blocked' ? ' [BLOCKED]' : ''}`)
    if (step.status === 'blocked') {
      console.log(`       此前被门控阻断——${step.blockReason || 'deps 未就绪 / review.json 不完整'}；修复后重跑 --done 即恢复，无需 --reset`)
    }
    if (isWaiting) {
      if (step.waitReason) console.log(`       原因：${step.waitReason}`)
      if (step.waitOptions) console.log(`       选项：${formatWaitOptions(step.waitOptions)}`)
      if (step.waitedAt) console.log(`       等待时间：${step.waitedAt}`)
    }
  })

  // D9：本阶段进度之后，给出全局「下一步该跑什么」——
  // 否则 agent 看完进度条仍要自己推状态机（尤其阶段已完成 / 失效 / 修订中这类非线性状态）。
  if (nextSuggestion && nextSuggestion.command) {
    console.log(`\n👉 ${nextSuggestion.text}`)
    console.log(`   下一步命令：${nextSuggestion.command}`)
  }
}

async function resetStage(pm, progress, stageName, cwd, changeName, platformOpts = {}) {
  // execute 阶段 reset 时清理自建 worktree，否则下次 run execute 会因 existingMeta 存在
  // 直接复用带脏状态的旧 worktree（启动逻辑：meta 存在即复用，不查健康状态）
  if (stageName === 'execute' && changeName) {
    try {
      const { WorktreeManager } = await import('../worktree.js')
      const wm = new WorktreeManager({ cwd })
      const meta = wm.getMeta(changeName)
      if (meta) {
        const cleanResult = wm.cleanup(changeName, { force: true })
        if (cleanResult.residual?.length > 0) {
          console.warn(`⚠️  reset 清理 worktree 残留: ${cleanResult.residual.join('; ')}`)
          console.warn(`   手动处理: sillyspec worktree cleanup ${changeName} --force`)
        } else if (cleanResult.result === 'kept') {
          console.log(`🔗 旧 worktree 保留 (${cleanResult.mode}: 外部隔离环境)`)
        } else if (cleanResult.result !== 'skipped') {
          console.log(`🧹 已清理旧 worktree (${cleanResult.result}, mode: ${cleanResult.mode})，下次 execute 将重建干净环境`)
        }
      }
    } catch (e) {
      console.warn(`⚠️  reset 清理 worktree 失败（不阻断 reset）: ${e.message}`)
    }
    // 跨仓 worktree 一并清理（坑 cross-repo-no-worktree-isolation）：否则下次 execute 因 meta
    // 存在复用带脏状态的旧跨仓 worktree
    try {
      const { cleanupCrossWorktrees } = await import('../worktree-cross.js')
      const cross = cleanupCrossWorktrees({
        cwd, changeName,
        specBase: platformOpts?.specRoot || join(cwd, '.sillyspec'),
        force: true,
      })
      for (const cr of cross.results) {
        if (cr.result === 'cleaned') console.log(`🧹 已清理跨仓 worktree repo=${cr.repoKey}，下次 execute 将重建`)
        else if (cr.result === 'partial') console.warn(`⚠️ 跨仓 repo=${cr.repoKey} 清理残留: ${(cr.details || []).join('; ')} ${(cr.residual || []).join('; ')}`)
      }
    } catch (e) {
      console.warn(`⚠️  reset 清理跨仓 worktree 失败（不阻断 reset）: ${e.message}`)
    }
  }
  const defSteps = await getStageSteps(stageName, cwd, progress, platformOpts?.specRoot || null)
  progress.stages[stageName] = {
    status: 'in-progress',
    startedAt: new Date().toLocaleString('zh-CN',{hour12:false}),
    completedAt: null,
    steps: defSteps ? defSteps.map(s => ({ name: s.name, status: 'pending' })) : []
  }
  progress.lastActive = new Date().toLocaleString('zh-CN',{hour12:false})
  pm._write(cwd, progress, changeName)
  triggerSync(cwd, changeName, platformOpts)
  console.log(`🔄 ${stageName} 阶段已重置`)
}

/**
 * auto 模式：自动推进 brainstorm → plan → execute → archive（verify 已退役）
 */
async function runAutoMode(pm, progress, cwd, flags, changeName, platformOpts = {}) {
  const flowStages = ['brainstorm', 'plan', 'execute', 'archive']
  const isDone = flags.includes('--done')
  // F4 守卫（坑 raw-flag-value-bypass，与 runCommand getFlagValue 同款）：裸 flags[idx+1] 会把
  // 漏值后紧跟的 flag 名当值（--output --done → outputText="--done" 污染落盘 output）。
  const autoFlagValue = (name) => {
    const i = flags.indexOf(name)
    const next = i !== -1 ? flags[i + 1] : undefined
    return next && !String(next).startsWith('--') ? next : null
  }
  // let 而非 const（2026-11-30-failsoft-undef-fixes）：下方 --done 合成分支（:2236 附近）会在
  // 省略 --output 时对 outputText 赋合成值——const 形态（65a0dd05 防污染修复引入）让该赋值
  // 必抛 Assignment to constant variable，注释声称的「--output 可省略」实际省略即崩。
  let outputText = autoFlagValue('--output')
  const inputText = autoFlagValue('--input')
  const skipApproval = flags.includes('--skip-approval')
  const explicitMode = autoFlagValue('--mode')
  // --wait-interactive（2026-09-08-auto-driver D-004@v1，FR-03）：TTY 下 requiresUser 步 readline 直收
  const waitInteractive = autoFlagValue('--wait-interactive') === 'true'
  globalThis.__ssWaitInteractive = waitInteractive  // maybeWaitInteractive 消费（同进程直通）
  const specBase = platformOpts?.specRoot || join(cwd, '.sillyspec')
  // 自动初选与跨阶段切换写库前统一准入（task-06 / D-002@v1）：受管子包/关联父包未满足准入时
  // 停下并给缺件；父包 plan 后不得自动进入 execute（必需子包交付准入由 checkAdmission 拦截）。
  const checkAutoMasterAdmission = async (stage) => {
    if (!changeName) return true
    try {
      const { runMasterAdmission } = await import('./gates.js')
      const own = existsSync(join(specBase, 'changes', changeName, 'master-ownership.json'))
      const action = stage === 'execute' ? (own ? 'child-deliver' : 'parent-execute') : (own ? 'child-step' : 'parent-step')
      const adm = await runMasterAdmission({ cwd, changeName, specBase, action, phase: stage })
      if (adm.managed && !adm.allowed) {
        console.error(`❌ auto 准入未满足（${(adm.reasons || []).join('、')}）：${adm.next || '请先补齐缺件'}`)
        console.error(`   停下并保留现场；修复后重试 sillyspec run auto${
          stage === 'execute' && !own ? '（父包须待全部必需子包交付，走 run execute --done 正式联验）' : ''
        }`)
        return false
      }
    } catch (e) {
      console.error(`❌ auto 准入核验异常（${e.code || e.message}）：${e.message || e}——fail-closed 停止`)
      return false
    }
    return true
  }

  // 单活跃自动选中为既有行为（入口 pm.read(cwd,null)）——此处仅回显（D-003@v1；
  // 零活跃建变更已上移入口守卫层，多活跃 exit 2 由入口守卫处理）。
  if (changeName) console.log(`🎯 auto 目标变更（单活跃自动选中或显式指定）：${changeName}`)

  // ── watcher 拉起（2026-09-23-sentinel-rules task-05 / FR-09）──
  // run auto 在 runCommand 主干的 spawnWatcher 挂点（effectiveChange 解析后那处）之前
  // 早退进本函数——auto 路径是 run 族唯一观测缺口。语义同 flow start 接线：best-effort
  // 失败只 warn 不阻断，SILLYSPEC_WATCHER=0 逃生阀在 spawnWatcher 内短路，活锁合并
  // coalesced，未连接平台也 spawn（本地 jsonl 是事件唯一真相源）。
  if (changeName && changeName !== 'default') {
    try {
      const { spawnWatcher } = await import('../watcher.js')
      const r = await spawnWatcher(cwd, changeName, { ...platformOpts, specBase })
      if (r.status === 'spawned') {
        console.log(`🔄 [watcher] 观测旁路已拉起（auto 路径补挂，事件恒带 provisional:true）: ${changeName}`)
      }
    } catch (e) {
      console.warn(`⚠️ [watcher] 拉起失败（观测旁路 best-effort，不影响主流程）: ${(e && e.message) || e}`)
    }
  }

  // Helper: 在 auto 模式下获取步骤定义（brainstorm-auto 已删除 2026-10-14-brainstorm-auto-retire：
  // brainstorm 一律主模式定义，wait 步由 auto 驱动方按 SS-META requiresUser 自行推进）
  const getAutoSteps = async (stage) => {
    return getStageSteps(stage, cwd, progress, platformOpts?.specRoot || null)
  }

  const nextInFlow = (stage) => {
    const i = flowStages.indexOf(stage)
    return i >= 0 && i < flowStages.length - 1 ? flowStages[i + 1] : null
  }
  const firstOpenStage = () => flowStages.find(s => progress.stages?.[s]?.status !== 'completed')
  const ensureAutoStage = async (stage) => {
    const stageChanged = progress.currentStage !== stage
    progress.currentStage = stage
    // 退役自动道守门（2026-10-14-brainstorm-auto-retire）：存量 4 步 auto 表明确拒绝（下方通用
    // ensureStageSteps 同款拒绝兜底，此处先行给带变更名的文案）
    if (stage === 'brainstorm' && isRetiredAutoBrainstormTable(progress.stages?.brainstorm?.steps)) {
      printRetiredAutoBrainstormRefusal(changeName)
      process.exit(2)
    }
    // specRoot 必传（坑 auto-mode-specroot-miss）：平台模式 specRoot 是外部目录，漏传时
    // getStageSteps 从 cwd 推导 miss 掉 plan/execute 动态步骤（buildPlanSteps(null) 只剩
    // 2 步 fixedPrefix），种出的步骤表两次 --done 即判阶段完成，与 getAutoSteps 渲染双轨失配
    const changed = await ensureStageSteps(progress, stage, cwd, platformOpts?.specRoot || null)
    if (stageChanged || changed) {
      pm._write(cwd, progress, changeName)
      triggerSync(cwd, changeName, platformOpts)
    }
    progress = pm.read(cwd, changeName)
    return progress
  }

  // ── Classify change on first entry ──
  if (!progress.stages?.brainstorm?.status && !progress.stages?.plan?.status) {
    const { classifyChange, readAutoModeFromLocalYaml } = await import('../classify-change.js')
    // auto_mode 接线（2026-08-11）：从 local.yaml 读 auto_mode 段传 localConfig，让 force_*_patterns 真生效。
    const localConfig = readAutoModeFromLocalYaml(cwd)
    const classification = classifyChange({ description: inputText || '', explicitMode, localConfig })
    if (classification.mode === 'quick') {
      console.log(`📊 auto 模式分类：${classification.reason} 判为小变更`)
      console.log(`   小变更请走轻量变更（quick 通道已退役，v3.30.0 起拒绝新会话；--input 引号内换行合法，可照抄）：`)
      console.log('   sillyspec flow start --change <YYYY-MM-DD-名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景')
      console.log('')
      console.log('   成功标准：')
      console.log('   - <可验证标准>"')
      return
    }
    console.log(`📊 auto 模式分类：${classification.mode}（${classification.reason}）`)
  }

  let currentStage = progress.currentStage
  if (!currentStage || progress.stages?.[currentStage]?.status === 'completed') {
    currentStage = firstOpenStage()
  }
  if (!currentStage) {
      // 重进入且已全完成：复用收尾总结 helper（FR-04）
      if (changeName) printAutoCompletionSummary(pm, cwd, changeName, flowStages, specBase)
    console.log('All auto flow stages are complete.')
    return
  }
  if (!flowStages.includes(currentStage)) {
    const openStage = firstOpenStage()
    if (!openStage) {
      console.log('All auto flow stages are complete.')
      return
    }
    console.log(`⚠️  当前阶段 ${currentStage} 不在 auto 流程中，自动跳转到 ${openStage}`)
    currentStage = openStage
  }
  if (!(await checkAutoMasterAdmission(currentStage))) return
  await ensureAutoStage(currentStage)

  if (!isDone) {
    console.log('════════════════════════════════════════')
    console.log('  SillySpec Auto Mode')
    if (changeName) console.log(`  Change: ${changeName}`)
    console.log('════════════════════════════════════════')
    console.log(`  Flow: ${flowStages.join(' -> ')}`)
    console.log(`  Current: ${currentStage}`)
    for (const stage of flowStages) {
      const stageData = progress.stages?.[stage]
      const total = stageData?.steps?.length || '?'
      const completed = stageData?.steps?.filter(step => step.status === 'completed' || step.status === 'skipped').length || 0
      const marker = stageData?.status === 'completed' ? 'done' : stage === currentStage ? 'active' : 'pending'
      console.log(`  ${marker} ${stage} (${completed}/${total})`)
    }
    console.log('')

    const defSteps = await getAutoSteps(currentStage)
    const pendingIdx = progress.stages[currentStage]?.steps?.findIndex(step => step.status === 'pending' || step.status === 'in-progress' || step.status === 'blocked') ?? -1
    if (pendingIdx === -1) {
      const wsIdx = progress.stages[currentStage]?.steps?.findIndex(step => step.status === 'waiting') ?? -1
      if (wsIdx !== -1) {
        const ws = progress.stages[currentStage].steps[wsIdx]
        console.log(`⏸️  Step ${wsIdx + 1} 等待用户输入：${ws.name}`)
        if (ws.waitReason) console.log(`   原因：${ws.waitReason}`)
        console.log(`   继续：sillyspec run auto --continue --answer "..."`)
        return
      }
      const next = nextInFlow(currentStage)
      if (next) console.log(`${currentStage} is complete. Run: sillyspec run auto --done --output "${currentStage} complete"`)
      else {
        console.log('All auto flow stages are complete.')
        // 展示路径全完成（阶段已关但用户重进）——复用收尾总结（FR-04）
        printAutoCompletionSummary(pm, cwd, changeName, flowStages, specBase)
      }
      return
    }
    // execute 阶段启动前检查审批
    if (currentStage === 'execute' && !skipApproval) {
      const approval = await checkApproval(cwd, changeName, platformOpts)
      if (approval) {
        if (approval.status === 'rejected') {
          console.error(`❌ 变更 ${changeName} 的执行已被拒绝：${approval.reason || '无原因'}`)
          process.exit(1)
        }
        if (approval.status === 'pending') {
          console.log(`⏳ 变更 ${changeName} 的执行审批待处理中...`)
          console.log('  提示：使用 --skip-approval 跳过审批检查')
        }
        // HUB-07：unknown 醒目警告 + 留痕（原单行 warn 不显眼且无记录）
        if (approval.status === 'unknown') {
          warnApprovalUnknown(cwd, changeName, approval.reason)
        }
      }
    }
    await outputStep(currentStage, pendingIdx, defSteps, cwd, changeName, progress.project || null, platformOpts, null, collectStageWaitHistory(progress, currentStage), { changeName })
    // wait 直通（FR-03）：requiresUser 且 TTY 且旗标开 → readline 直收，等价 --continue --answer
    await maybeWaitInteractive(defSteps[pendingIdx], changeName, currentStage)
    return
  }

  // burst 分发门（2026-09-22-stage-burst-fold D-003@v2/X-4，FR-06）：auto 路径 burst 分支跳过
  // --output 预合成（预合成文本在 burst 下沦为横幅重复打印——burst 直接透传原始 outputText，
  // 横幅去重归 completeStepBurst 单点），循环收口后本路径既有推进逻辑（nextPendingIdx 渲染 /
  // nextInFlow 阶段推进）基于重读 progress 自然衔接。
  const _autoBurstOn = STAGE_BURST_STAGES.includes(currentStage) && await readStageBurst(cwd)

  if (!outputText && !_autoBurstOn) {
    // P0-2（noai-ir-roadmap §3）：auto --done 的 --output 同样可省略——与 completeStep 同源
    // 的事实性摘要合成（此前硬拒 exit 2 是用法守卫；SS-META 的 doneCommand 仍带 --output，
    // 照抄路径零变化，省略路径不再罚一轮）。
    const _autoStep = progress?.stages?.[currentStage]?.steps?.find((s) => s && ['pending', 'in-progress', 'blocked'].includes(s.status))
    outputText = synthesizeStepOutput({ stageName: currentStage, stepName: _autoStep?.name || currentStage, cwd, platformOpts })
    console.log(`🤖 auto --done 未带 --output——CLI 已按事实合成步骤摘要（语义说明下次带 --output 手写）。`)
  }

  const result = _autoBurstOn
    ? await completeStepBurst(pm, progress, currentStage, cwd, outputText, inputText, { printNext: false, changeName, platformOpts })
    : await completeStep(pm, progress, currentStage, cwd, outputText, inputText, { printNext: false, changeName, platformOpts })
  // 2026-11-30-auto-done-stage-completed-guard：stageCompleted:false（stale/等待/门回滚）也不推进
  if (!shouldAutoAdvance(result)) return
  progress = pm.read(cwd, changeName)
  // change 行被并发归档/删除时 read 返回 null（体检 BUG-05）：引导排查而非 TypeError 崩溃
  if (!progress) {
    console.error(`❌ 完成步骤后进度数据消失（变更 ${changeName} 可能被并发归档/删除），请用 sillyspec progress show 核对当前状态`)
    process.exitCode = 1
    return
  }

  const nextPendingIdx = progress.stages[currentStage]?.steps?.findIndex(step => step.status === 'pending' || step.status === 'in-progress' || step.status === 'blocked') ?? -1
  if (nextPendingIdx !== -1) {
    const defSteps = await getAutoSteps(currentStage)
    // execute 阶段启动前检查审批
    if (currentStage === 'execute' && !skipApproval) {
      const approval = await checkApproval(cwd, changeName, platformOpts)
      if (approval) {
        if (approval.status === 'rejected') {
          console.error(`❌ 变更 ${changeName} 的执行已被拒绝：${approval.reason || '无原因'}`)
          process.exit(1)
        }
        if (approval.status === 'pending') {
          console.log(`⏳ 变更 ${changeName} 的执行审批待处理中...`)
          console.log('  提示：使用 --skip-approval 跳过审批检查')
        }
        // HUB-07：unknown 醒目警告 + 留痕（原单行 warn 不显眼且无记录）
        if (approval.status === 'unknown') {
          warnApprovalUnknown(cwd, changeName, approval.reason)
        }
      }
    }
    await outputStep(currentStage, nextPendingIdx, defSteps, cwd, changeName, progress.project || null, platformOpts, null, collectStageWaitHistory(progress, currentStage), { changeName })
    return
  }

  const next = nextInFlow(currentStage)
  if (!next) {
    console.log('\nAll auto flow stages are complete.')
    // 自然收尾点（--done 后 next==null，FR-04）：打印收尾总结
    printAutoCompletionSummary(pm, cwd, changeName, flowStages, specBase)
    return
  }

  // ── next-action.json 驱动：brainstorm → plan 推进判断 ──
  if (currentStage === 'brainstorm' && next === 'plan') {
    const changeDir = resolveChangeDir(cwd, progress, platformOpts?.specRoot || null)
    if (changeDir) {
      const nextActionFile = join(changeDir, 'next-action.json')
      try {
        const nextAction = JSON.parse(readFileSync(nextActionFile, 'utf8'))
        if (nextAction.has_blocking_questions === true) {
          console.log(`\n⏸️  brainstorm 有阻塞问题，无法自动进入 plan：`)
          for (const q of (nextAction.questions || [])) {
            console.log(`   Q-${q.id}: ${q.question}`)
            if (q.options) console.log(`      选项：${q.options.join(' / ')}`)
            if (q.recommended) console.log(`      推荐：${q.recommended}`)
          }
          console.log(`\n   请回答阻塞问题后继续：sillyspec run auto --done --output "已回答"`)
          return
        }
        console.log(`\n✅ next-action.json: ${nextAction.status}，自动进入 plan`)
      } catch (e) {
        // next-action.json 不存在或格式错误，继续推进（向后兼容）
        console.log(`\n⚠️  next-action.json 未找到，继续进入 plan`)
      }
    }
  }

  // 跨阶段切换写库前统一准入（含父包 plan→execute 拦截：必需子包未交付时停在此处给缺件）
  if (!(await checkAutoMasterAdmission(next))) return
  progress.currentStage = next
  if (!progress.stages[next]) {
    progress.stages[next] = { status: 'pending', steps: [], startedAt: null, completedAt: null }
  }
  if (progress.stages[next].status === 'pending' || !progress.stages[next].status) {
    progress.stages[next].status = 'in-progress'
    progress.stages[next].startedAt = new Date().toLocaleString('zh-CN',{hour12:false})
  }
  progress.lastActive = new Date().toLocaleString('zh-CN',{hour12:false})
  // specRoot 同上（坑 auto-mode-specroot-miss）：平台模式动态步骤表必须从外部 specRoot 构建
  await ensureStageSteps(progress, next, cwd, platformOpts?.specRoot || null)
  pm._write(cwd, progress, changeName)
  triggerSync(cwd, changeName, platformOpts)
  progress = pm.read(cwd, changeName)
  // 同 BUG-05：写入后被并发删除的窗口，null 直接解引用会 TypeError
  if (!progress) {
    console.error(`❌ 阶段推进后进度数据消失（变更 ${changeName} 可能被并发归档/删除），请用 sillyspec progress show 核对当前状态`)
    process.exitCode = 1
    return
  }

  console.log(`\n${currentStage} complete. Auto advanced to ${next}.`)
  const nextSteps = await getAutoSteps(next)
  const firstPending = progress.stages[next]?.steps?.findIndex(step => step.status === 'pending' || step.status === 'in-progress' || step.status === 'blocked') ?? -1
  if (firstPending !== -1) {
    // execute 阶段启动前检查审批
    if (next === 'execute' && !skipApproval) {
      const approval = await checkApproval(cwd, changeName, platformOpts)
      if (approval) {
        if (approval.status === 'rejected') {
          console.error(`❌ 变更 ${changeName} 的执行已被拒绝：${approval.reason || '无原因'}`)
          process.exit(1)
        }
        if (approval.status === 'pending') {
          console.log(`⏳ 变更 ${changeName} 的执行审批待处理中...`)
          console.log('  提示：使用 --skip-approval 跳过审批检查')
        }
        // HUB-07：unknown 醒目警告 + 留痕（原单行 warn 不显眼且无记录）
        if (approval.status === 'unknown') {
          warnApprovalUnknown(cwd, changeName, approval.reason)
        }
      }
    }
    await outputStep(next, firstPending, nextSteps, cwd, changeName, progress.project || null, platformOpts, null, collectStageWaitHistory(progress, next), { changeName })
  }
}


/**
 * maybeWaitInteractive —— auto 模式 wait 用户输入直通（change: 2026-09-08-auto-driver，D-004@v1，FR-03）。
 *
 * 时序：outputStep 渲染返回后调用。条件全满足（旗标开 + requiresUser 四源 + stdin TTY）→
 * readline 直收一行，等价自动 `--continue --answer <输入>`（复用 completeStep wait→continue 状态机，
 * 无新状态）；任一不满足/异常 → 静默或提示回三段式（fail-open，Grill P2-①时序）。
 * 仅 runAutoMode 的首渲染点消费（--done 推进路径不重收）。
 */
/**
 * 本 CLI 入口（bin/sillyspec.js）的绝对路径——wait 直通子进程自调用。
 * fileURLToPath 解 URL（ql-20260911-029：旧 pathname.replace 手解百分号编码，含空格/中文
 * 路径 ENOENT；且旧相对层级 ../bin 少一级——src/run/ 到仓根 bin 应为 ../../bin）。导出供单测锁层级。
 */
export function resolveBinSelfPath() {
  return fileURLToPath(new URL('../../bin/sillyspec.js', import.meta.url))
}

export async function maybeWaitInteractive(stepDef, changeName, stageName, { rlFactory = null } = {}) {
  try {
    if (!globalThis.__ssWaitInteractive) return
    if (!stepDef) return
    const { requiresUser } = await import('./prompt.js')
    // prompt 正文在此不可得——四源三键优先（WAIT_MARKER_RE 源由 SS-META 渲染时已并入，直通用三键近似：
    // 真需 wait 的步必有标记，纯正文标记步三段式照旧）
    const needsUser = stepDef.requiresWait === true || stepDef.conditionalWait === true || stepDef.requiresConfirm === true
    if (!needsUser) return
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      console.log('ℹ️  --wait-interactive 需要 TTY（当前非交互环境）——按 prompt 的 wait 指令走三段式')
      return
    }
    // rlFactory 为测试缝（注入伪 readline）；生产路径用 node:readline/promises 真实 TTY
    const rl = rlFactory
      ? rlFactory()
      : (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout })
    console.log('')
    const answer = await rl.question('⌨️  本步需要你的输入（直通模式，回答后将自动 --continue --answer）：')
    rl.close()
    if (answer && answer.trim()) {
      console.log(`📩 已接收，自动续行：sillyspec run auto --continue --answer "${answer.trim().slice(0, 60)}${answer.trim().length > 60 ? '…' : ''}" ...`)
      // 复用既有 continue 路径：与 runCommand 的 --continue 同源（子进程自调避免递归锁）
      const { execFileSync } = await import('node:child_process')
      const binSelf = resolveBinSelfPath()
      try {
        execFileSync(process.execPath, [binSelf, 'run', 'auto', '--continue', '--answer', answer.trim(), '--change', changeName], { stdio: 'inherit', cwd: process.cwd(), windowsHide: true })
      } catch { /* continue 失败（非 waiting 态等）静默——回三段式由 agent 走 */ }
    }
  } catch (e) {
    console.log(`ℹ️  wait 直通异常回退三段式：${e && e.message ? e.message : e}`)
  }
}


/**
 * printAutoCompletionSummary —— auto 流程收尾总结（change: 2026-09-08-auto-driver，D-005@v1，FR-04）。
 * 挂点：--done 后 next==null 的自然收尾（:1726 区）+ :1616 重进入分支复用。纯 console 无新文件：
 * 变更名/各阶段状态/tasks 勾选（readPlanCheckboxStatus）/产物存在清单/last-delta 模块清单（缺失跳过）。
 */
function printAutoCompletionSummary(pm, cwd, changeName, flowStages, specBase) {
  try {
    if (!changeName) return
    const progress = pm.read(cwd, changeName)
    console.log('')
    console.log('═'.repeat(56))
    console.log(`🏁 auto 流程收尾总结 — ${changeName}`)
    for (const s of flowStages) {
      const st = progress.stages?.[s]?.status || '未开始'
      const icon = st === 'completed' ? '✅' : st === 'in-progress' ? '🔄' : '⬜'
      console.log(`   ${icon} ${s}: ${st}`)
    }
    // tasks 勾选
    try {
      const changeDirCk = join((specBase || join(cwd, '.sillyspec')), 'changes', changeName)
      const plan = pm.readPlanCheckboxStatus(changeDirCk)
      if (plan && plan.total > 0) console.log(`   📋 任务勾选：${plan.checked}/${plan.total}`)
    } catch { /* 勾选读取 fail-soft */ }
    // 产物存在清单
    const changeDirArt = join((specBase || join(cwd, '.sillyspec')), 'changes', changeName)
    const artifacts = ['proposal.md', 'design.md', 'tasks.md', 'plan.md', 'close-receipt.md', 'delta.md']
    const found = artifacts.filter(a => existsSync(join(changeDirArt, a)))
    if (found.length > 0) console.log(`   📁 产物：${found.join('、')}`)
    // last-delta 模块清单（sidecar 缺失跳过）
    try {
      const runtimeRoot = join((specBase || join(cwd, '.sillyspec')), '.runtime')
      const sidecarPath = runtimeStatePath(runtimeRoot, 'last-delta.json')
      if (existsSync(sidecarPath)) {
        const sidecar = JSON.parse(readFileSync(sidecarPath, 'utf8'))
        if (Array.isArray(sidecar.affectedModules) && sidecar.affectedModules.length > 0) {
          console.log(`   🔁 涉及模块（最近 delta）：${sidecar.affectedModules.join('、')}`)
        }
      }
    } catch { /* sidecar 读取 fail-soft */ }
    console.log('═'.repeat(56))
  } catch (e) {
    console.log(`ℹ️  收尾总结渲染降级：${e && e.message ? e.message : e}`)
  }
}
