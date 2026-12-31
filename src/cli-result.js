/**
 * cli-result.js — CLI 统一返回契约层单源（2026-12-24-agent-blackbox-contract task-01，方案 A / D-001@v1）
 *
 * 为什么需要：盘点实证机器可读面分裂为 ≥6 种信封、恢复命令 4 处独立生产者、码表 ≥5 套、阻断出口
 * ~1317 处 console.error 散文且无一处输出 next_actions / resume_command / required_reads——Agent 遇到
 * 阻断只能去读 flow.js / master-cli.js 找出路（父包 41 会话 11 读源码 / 99 次）。本模块是 CliResult 结构、
 * REASON_CODES 码表、七段人类可读渲染、emitResult（内建 emitted 标记）与 exit 钩子兜底的唯一源；
 * 恢复命令由 resolveRecovery 按当前真实状态现算（不走声明式表，D-003@v1）。
 *
 * 纪律：
 *   - 零依赖叶子（只静态 import src/diagnostic-codes.js；src/run/next.js 走动态 import 防启动税）。
 *   - 退出码以码表 exit 为准且不改既有语义（D-013@v1）；同义阻断跨命令面退出码不同时按命令面分码
 *     （change_not_found 2 / change_missing 1，D-015@v1）。
 *   - 兜底只用 process.on('exit') 钩子、永不写 stdout、--out-file 模式跳过（D-010@v1 / D-013@v1 / D-014@v1）。
 *   - required_reads 解析后绝对路径不得落在 SillySpec 包根内的实现目录（src/、bin/、packages/）——
 *     按包根 ∩ 实现目录判，不按裸相对前缀判（避免误杀消费仓业务源码），也不按整包根判（dogfood 下
 *     包根＝仓根会误杀变更目录/docs）。
 *   - renderBlockedHuman 写 stderr（与既有 flow 阻断 console.error 同流，D-012@v1）；renderOkTail 写 stdout
 *     （与既有 complete.js 👉 尾提示同流）。
 *   - 本任务只落骨架：接线归 task-03~06，flow/micro 态的骨架 Map 补齐归 task-02。
 */
import { writeSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DIAGNOSTIC_CODES } from './diagnostic-codes.js'

export const CLI_RESULT_SCHEMA_VERSION = 1

/** status 枚举（D-011@v1 四条可测规则：ok / paused=--wait 挂起 / needs_user=解除条件是用户动作 / failed=工具环境验证失败需先改代码 / blocked=其余可直接推进） */
export const RESULT_STATUS = Object.freeze({
  OK: 'ok',
  BLOCKED: 'blocked',
  PAUSED: 'paused',
  NEEDS_USER: 'needs_user',
  FAILED: 'failed',
})

const S = RESULT_STATUS

/**
 * REASON_CODES — snake_case 身份码唯一源。每条 { family, exit, status, trigger, reuse }。
 * reuse=true 表示复用 DIAGNOSTIC_CODES 同名码（exit 必须与该表一致，parity ①钉死）；
 * verify_lint_failed 为 src/diagnostic-codes.js CHECK_ID_TO_CODE 已发射但未入该表的码，按同名复用。
 */
export const REASON_CODES = Object.freeze({
  // ── usage_：用法错（exit 2）；unknown_command 保持既有 exit 1（src/index.js default 分支现状，D-013@v1）
  usage_error: { family: 'usage', exit: 2, status: S.BLOCKED, trigger: '参数形态/取值错误（--help 可解）' },
  unknown_flag: { family: 'usage', exit: 2, status: S.BLOCKED, trigger: '未识别的 flag' },
  missing_argument: { family: 'usage', exit: 2, status: S.BLOCKED, trigger: '必填参数缺失' },
  invalid_change_name: { family: 'usage', exit: 2, status: S.BLOCKED, trigger: '变更名不合法（assertSafeChangeName）' },
  unknown_command: { family: 'usage', exit: 1, status: S.BLOCKED, trigger: '顶层命令未登记（既有 exit 1 不变）' },
  // ── change_：变更定位（按命令面分码，D-015@v1）
  change_not_found: { family: 'change', exit: 2, status: S.BLOCKED, trigger: 'gate / derive / next / handoff 面：变更名在进度库无记录', reuse: true },
  change_missing: { family: 'change', exit: 1, status: S.BLOCKED, trigger: 'flow / task-tick / master 面：变更不存在（活跃 flow-state 与归档均未找到，既有 exit 1）' },
  change_archived: { family: 'change', exit: 1, status: S.BLOCKED, trigger: '变更已归档，归档件只读' },
  // ── approval_：解除条件是用户动作
  spec_not_approved: { family: 'approval', exit: 1, status: S.NEEDS_USER, trigger: 'spec 断点未批准（批准是动码前置义务）' },
  baseline_drift: { family: 'approval', exit: 1, status: S.NEEDS_USER, trigger: 'spec_baseline 漂移，已清空 spec_approved' },
  acceptance_required: { family: 'approval', exit: 1, status: S.NEEDS_USER, trigger: '收口验收门待用户签收' },
  // ── gate_：阶段门与评审
  gate_failed: { family: 'gate', exit: 1, status: S.BLOCKED, trigger: '阶段收口被文档门拦截' },
  stage_review_missing: { family: 'gate', exit: 1, status: S.BLOCKED, trigger: '阶段评审结果未登记' },
  task_reviews_invalid: { family: 'gate', exit: 1, status: S.BLOCKED, trigger: 'task review.json 缺失/schema/verdict 不合格', reuse: true },
  test_failed: { family: 'gate', exit: 1, status: S.FAILED, trigger: 'commands.test 实测失败（先改代码再重跑）' },
  verify_lint_failed: { family: 'gate', exit: 1, status: S.FAILED, trigger: 'lint 实测失败（先改代码再重跑）', reuse: true },
  verify_test_failed: { family: 'gate', exit: 1, status: S.FAILED, trigger: 'verify-test 实测失败', reuse: true },
  transition_blocked: { family: 'gate', exit: 1, status: S.BLOCKED, trigger: '阶段转换不允许（checkTransition）', reuse: true },
  artifacts_invalid: { family: 'gate', exit: 1, status: S.BLOCKED, trigger: '产物校验失败（runValidators）', reuse: true },
  execute_evidence_unchanged: { family: 'gate', exit: 1, status: S.BLOCKED, trigger: 'base..head 无代码变更（checkbox ≠ implementation）', reuse: true },
  design_file_ref_invalid: { family: 'gate', exit: 1, status: S.BLOCKED, trigger: 'design 文件清单行级核验失败', reuse: true },
  // ── dirty_：收口缺口
  dirty_gap: { family: 'dirty', exit: 1, status: S.NEEDS_USER, trigger: '未提交交付缺口未显式处置（签收归用户）' },
  risk_gap: { family: 'dirty', exit: 1, status: S.BLOCKED, trigger: 'risk-recheck 发现未展开的风险维度' },
  // ── admission_：MASTER 准入
  admission_blocked: { family: 'admission', exit: 1, status: S.BLOCKED, trigger: '子包阶段准入阻断' },
  dependency_blocked: { family: 'admission', exit: 1, status: S.BLOCKED, trigger: '上游子包未交付（execute 阶段依赖）' },
  ownership_invalid: { family: 'admission', exit: 1, status: S.NEEDS_USER, trigger: '变更所有权归属他会话（接管需用户裁决）' },
  required_child_not_delivered: { family: 'admission', exit: 1, status: S.BLOCKED, trigger: '必需子包尚未交付' },
  // ── escalation_：升档后须重新批准
  escalated_v3: { family: 'escalation', exit: 1, status: S.NEEDS_USER, trigger: 'micro 升档 v3（补 design 四节后重新 approve）' },
  escalated_full: { family: 'escalation', exit: 1, status: S.NEEDS_USER, trigger: '轻量升厚（恢复全量仪式含评审）' },
  // ── interaction_：等待与指针
  user_decision_required: { family: 'interaction', exit: 1, status: S.PAUSED, trigger: '--wait 挂起等待用户决策' },
  confirm_evidence_missing: { family: 'interaction', exit: 1, status: S.NEEDS_USER, trigger: '裁决类专属确认缺少真实用户回复证据（非 TTY 且无平台签发的裁决回执——拒绝消费零写入保持等待，D-024@v2）' },
  pointer_unreachable: { family: 'interaction', exit: 1, status: S.FAILED, trigger: '指针不可达（PointerUnreachableError）' },
  // ── internal_：工具自身
  internal_error: { family: 'internal', exit: 2, status: S.FAILED, trigger: '内部异常兜底', reuse: true },
  module_load_failed: { family: 'internal', exit: 2, status: S.FAILED, trigger: '模块加载失败（classifyFatalError）' },
  db_missing: { family: 'internal', exit: 2, status: S.FAILED, trigger: '进度库不存在（只读契约 fail-closed）', reuse: true },
  unknown_facet: { family: 'internal', exit: 2, status: S.BLOCKED, trigger: 'facet 不在白名单（用法错）', reuse: true },
  unclassified_blocked: { family: 'internal', exit: 1, status: S.BLOCKED, trigger: '兜底专用：未经显式接线的非零退出' },
})

/** 包根 = 本文件所在包的根（消费仓形态 node_modules/sillyspec；dogfood 形态＝仓根） */
export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** 实现目录前缀（相对包根）——required_reads 黑名单只认这些，变更目录 / docs / 知识库不受影响 */
const IMPLEMENTATION_DIRS = Object.freeze(['src', 'bin', 'packages'])

/** @param {string} code @returns {boolean} code ∈ REASON_CODES ∪ DIAGNOSTIC_CODES */
export function isKnownReasonCode(code) {
  return typeof code === 'string' && (code in REASON_CODES || code in DIAGNOSTIC_CODES)
}

/** @param {string} code @returns {{ exit: number, status: string }|null} */
export function reasonMeta(code) {
  const e = REASON_CODES[code]
  if (!e) return null
  return { exit: e.exit, status: e.status }
}

/** 退出码：ok→0；其余按码表 exit；未知码按 1（保守阻断） */
export function exitCodeFor(result) {
  if (!result || result.status === S.OK) return 0
  const m = reasonMeta(result.reason_code)
  return m ? m.exit : 1
}

function normalizeAbs(p) {
  const abs = resolve(String(p))
  return process.platform === 'win32' ? abs.toLowerCase() : abs
}

function implPrefixes(packageRoot) {
  const root = normalizeAbs(packageRoot) + sep
  return IMPLEMENTATION_DIRS.map((d) => root + d + sep)
}

/**
 * required_reads 过滤：解析后绝对路径落在「包根 ∩ 实现目录」内的剔除并记 warning。
 * @param {string[]} paths
 * @param {{ packageRoot?: string }} [opts] 测试可注入假包根模拟消费仓形态
 * @returns {{ kept: string[], dropped: string[], warnings: string[] }}
 */
export function filterRequiredReads(paths, { packageRoot = PACKAGE_ROOT } = {}) {
  const prefixes = implPrefixes(packageRoot)
  const kept = []
  const dropped = []
  const warnings = []
  for (const p of Array.isArray(paths) ? paths : []) {
    if (typeof p !== 'string' || !p) continue
    const abs = normalizeAbs(p)
    if (prefixes.some((pre) => abs.startsWith(pre))) {
      dropped.push(p)
      warnings.push(`required_reads 剔除实现路径（黑盒原则）：${p}`)
    } else {
      kept.push(p)
    }
  }
  return { kept, dropped, warnings }
}

/**
 * 组装 CliResult（旧字段超集：ok / error / errors[] / warnings[]；专有字段由调用方经 extra 透传原位保留）。
 * status 缺省取码表；reason_code 在 ok 时归一为 null。
 */
export function buildResult({
  command = null, change = null, status = null, stage = null, task = null,
  reasonCode = null, reason = '', missing = [], nextActions = [], resumeCommand = null,
  requiredReads = [], requiresUser = null, errors = [], warnings = [], extra = null,
} = {}) {
  const meta = reasonCode ? reasonMeta(reasonCode) : null
  const st = status || (meta ? meta.status : (reasonCode ? S.BLOCKED : S.OK))
  const isOk = st === S.OK
  const rr = filterRequiredReads(requiredReads)
  const result = {
    schema_version: CLI_RESULT_SCHEMA_VERSION,
    command,
    change,
    status: st,
    stage,
    task,
    reason_code: isOk ? null : reasonCode,
    reason: isOk ? '' : String(reason || (reasonCode ? REASON_CODES[reasonCode]?.trigger : '') || ''),
    missing: Array.isArray(missing) ? [...missing] : [],
    next_actions: Array.isArray(nextActions) ? nextActions.map((a) => ({ ...a })) : [],
    resume_command: resumeCommand,
    required_reads: rr.kept,
    requires_user: requiresUser === null ? (st === S.NEEDS_USER || st === S.PAUSED) : Boolean(requiresUser),
    ok: isOk,
    error: isOk ? null : (reasonCode || 'unknown'),
    errors: Array.isArray(errors) ? [...errors] : [],
    warnings: [...(Array.isArray(warnings) ? warnings : []), ...rr.warnings],
  }
  if (extra && typeof extra === 'object') Object.assign(result, extra)
  return result
}

const LABEL = {
  stage: '当前阶段',
  task: '当前任务',
  reason: '阻断原因',
  missing: '缺失条件',
  next: '下一步',
  after: '完成后',
  user: '是否需要用户决策',
}

function pad(label) {
  return label.padEnd(10, '　')
}

/** 七段人类可读渲染（⛔ 阻断码 + 当前阶段 / 当前任务 / 阻断原因 / 缺失条件 / 下一步 / 完成后 / 是否需要用户决策） */
export function renderBlockedHuman(result) {
  const lines = []
  lines.push(`⛔ 阻断 [${result.reason_code || 'unknown'}]`)
  lines.push(`${pad(LABEL.stage)}${result.stage || '—'}`)
  if (result.task) lines.push(`${pad(LABEL.task)}${result.task}`)
  lines.push(`${pad(LABEL.reason)}${result.reason || '—'}`)
  if (result.missing && result.missing.length) {
    lines.push(pad(LABEL.missing))
    for (const m of result.missing) lines.push(`  · ${m}`)
  }
  const actions = result.next_actions || []
  if (actions.length) {
    lines.push(pad(LABEL.next))
    for (const a of actions) lines.push(`  ${a.command}${a.requires_user ? '（需用户决策）' : ''}`)
  }
  lines.push(`${pad(LABEL.after)}${result.resume_command || '—'}`)
  lines.push(`${pad(LABEL.user)}${result.requires_user ? '是' : '否'}`)
  return lines.join('\n')
}

/** 成功路径尾行（与既有 complete.js 👉 下一步 尾提示同流同形态） */
export function renderOkTail(result) {
  const cmd = result.resume_command || result.next_actions?.[0]?.command
  return cmd ? `👉 下一步：${cmd}` : ''
}

let emitted = false

/** @returns {boolean} 本进程是否已经 emitResult 显式输出过（兜底钩子查询） */
export function hasEmittedResult() {
  return emitted
}

/** 测试复位用；生产路径不调用 */
export function _resetEmittedForTest() {
  emitted = false
}

function writeErr(text) {
  writeSync(2, text.endsWith('\n') ? text : text + '\n')
}

function withConsoleToStderr(fn) {
  const orig = { log: console.log, info: console.info, warn: console.warn, debug: console.debug }
  const redirect = (...args) => writeErr(args.map(String).join(' '))
  console.log = redirect; console.info = redirect; console.warn = redirect; console.debug = redirect
  try {
    return fn()
  } finally {
    console.log = orig.log; console.info = orig.info; console.warn = orig.warn; console.debug = orig.debug
  }
}

/**
 * 统一出口：json→stdout 唯一 JSON（期间 console 改道 stderr）；非 json→按 status 渲染（阻断七段 stderr /
 * ok 尾行 stdout）。按码表 exit 设 process.exitCode；置 emitted 标记；整体 try/catch 回退原文案 + 退出码。
 * @param {ReturnType<typeof buildResult>} result
 * @param {{ json?: boolean, out?: (s: string) => void, err?: (s: string) => void }} [opts]
 */
export function emitResult(result, { json = false, out = null, err = null } = {}) {
  try {
    const writeOut = out || ((s) => process.stdout.write(s))
    const writeStderr = err || writeErr
    if (json) {
      // 输出期间 console.* 改道 stderr，保证 stdout 只有这一个 JSON（与 withJsonOutput 同款纪律）
      withConsoleToStderr(() => writeOut(JSON.stringify(result, null, 2) + '\n'))
    } else if (result.status === S.OK) {
      const tail = renderOkTail(result)
      if (tail) writeOut(tail + '\n')
    } else {
      writeStderr(renderBlockedHuman(result))
    }
    process.exitCode = exitCodeFor(result)
    emitted = true
  } catch (e) {
    // 回退：原始散文 + 退出码（D-001 故障面：契约层自身抛错不得让阻断路径二次失败）
    emitted = true
    try {
      (err || writeErr)(`❌ ${result?.reason || 'SillySpec 阻断'}${result?.reason_code ? ` [${result.reason_code}]` : ''}`)
    } catch { /* stderr 不可写时静默 */ }
    process.exitCode = exitCodeFor(result)
  }
}

// ── 恢复单源：reason_code → 命令骨架（代码常量 Map，非声明式资产；参数由状态填充，D-003@v1） ──

function q(name) {
  return name ? ` --change ${name}` : ''
}

const act = (description, command, requiresUser = false) => ({ description, command, requires_user: requiresUser })

/**
 * 命令骨架 Map：parity ③ 要求每个 status ∈ blocked|needs_user|paused 的码在此有条目；
 * failed 码无专属骨架时回落通用动作（next + help）。
 * 每条 builder 收 ctx = { change, command, resume }，返回 actions 数组。
 */
export const ACTION_SKELETONS = Object.freeze({
  usage_error: (c) => [act('查看命令用法', `sillyspec help ${c.command || ''}`.trim()), act('查看当前进度', `sillyspec next${q(c.change)}`)],
  unknown_flag: (c) => [act('查看命令用法与参数', `sillyspec help ${c.command || ''}`.trim())],
  missing_argument: (c) => [act('查看命令用法与参数', `sillyspec help ${c.command || ''}`.trim())],
  invalid_change_name: (c) => [act('列出变更核对名称/日期前缀', 'sillyspec status'), act('查看当前进度', `sillyspec next${q(c.change)}`)],
  unknown_command: () => [act('列出全部命令', 'sillyspec help')],
  change_not_found: (c) => [act('列出变更核对拼写', 'sillyspec status'), act('查看全局下一步', 'sillyspec next')],
  change_missing: (c) => [act('列出变更核对拼写/日期前缀', 'sillyspec status'), ...(c.change ? [act('重新立项（确认需求已含决策）', `sillyspec flow start --change ${c.change}`)] : [])],
  change_archived: (c) => [act('查看归档件', `sillyspec flow diff --change ${c.change || '<归档变更名>'}`), act('查看全局下一步', 'sillyspec next')],
  spec_not_approved: (c) => [act('批准 spec 断点（用户动作）', `sillyspec flow approve --change ${c.change}`, true), act('查看断点详情', `sillyspec flow status${q(c.change)}`)],
  baseline_drift: (c) => (c.microReanchor
    ? [act('重跑 flow start 重锚 Micro 基线（免审批）', `sillyspec flow start --change ${c.change}`), act('查看断点详情', `sillyspec flow status${q(c.change)}`)]
    : [act('按当前正文重新批准（用户动作）', `sillyspec flow approve --change ${c.change}`, true), act('查看断点详情', `sillyspec flow status${q(c.change)}`)]),
  acceptance_required: (c) => [act('照验收清单自验后记录（用户签收）', `${c.resume || `sillyspec flow done${q(c.change)}`} --acceptance self`, true)],
  gate_failed: (c) => [act('按上方逐门失败项修复后重跑', c.resume || `sillyspec next${q(c.change)}`)],
  stage_review_missing: (c) => [act('登记阶段评审结果', `sillyspec register-stage-review${q(c.change)} --stage ${c.stage || '<stage>'}`), act('重跑当前阶段收口', c.resume || `sillyspec next${q(c.change)}`)],
  task_reviews_invalid: (c) => [act('补齐 task review.json 后重跑', c.resume || `sillyspec next${q(c.change)}`)],
  transition_blocked: (c) => [act('按当前真实阶段推进', c.resume || `sillyspec next${q(c.change)}`)],
  artifacts_invalid: (c) => [act('按门禁点名补齐产物后重跑', c.resume || `sillyspec next${q(c.change)}`)],
  execute_evidence_unchanged: (c) => [act('完成实现并提交后再收口', c.resume || `sillyspec next${q(c.change)}`)],
  design_file_ref_invalid: (c) => [act('修正 design 文件清单路径（NEW: 前缀/真实路径）后重跑', c.resume || `sillyspec next${q(c.change)}`)],
  dirty_gap: (c) => [act('核对缺口归属后签收（用户确认）', `sillyspec flow done${q(c.change)} --accept-dirty-gap`, true), act('或提交/清理缺口文件后重跑', `sillyspec commit`)],
  risk_gap: (c) => [act('补答 design 风险自判表对应维度后重跑', c.resume || `sillyspec flow done${q(c.change)}`)],
  admission_blocked: (c) => [act('查看 MASTER 快照与子包准入原因', `sillyspec master status${q(c.change)}`), act('查看全局下一步', 'sillyspec next')],
  dependency_blocked: (c) => [act('先推进上游子包交付', 'sillyspec next'), act('查看 MASTER 快照', `sillyspec master status${q(c.change)}`)],
  ownership_invalid: (c) => [act('与持有会话对齐或由用户裁决接管', `sillyspec handoff${q(c.change)}`, true)],
  required_child_not_delivered: (c) => [act('先交付必需子包', 'sillyspec next'), act('查看 MASTER 快照', `sillyspec master status${q(c.change)}`)],
  escalated_v3: (c) => [act('查看升档状态与恢复路径', `sillyspec flow status${q(c.change)}`), act('自查并补齐 design/requirements 缺口', `sillyspec flow verify-drafts --change ${c.change}`), act('用户确认升档与规格（重新批准）', `sillyspec flow approve --change ${c.change} --user-confirmed`, true)],
  escalated_full: (c) => [act('按全量仪式补齐评审与产物', `sillyspec gate <stage>${q(c.change)}`), act('重新批准（用户动作）', `sillyspec flow approve --change ${c.change}`, true)],
  user_decision_required: (c) => [act('回答挂起问题后继续', `${c.resume || `sillyspec run <stage>${q(c.change)}`} --continue --answer "<回答>"`, true)],
  confirm_evidence_missing: (c) => [act('由真实用户回复裁决（本会话无交互能力时结束本轮等待，不得代答）', `sillyspec run <stage>${q(c.change)} --continue --answer "<用户回复的裁决>"`, true), act('查看挂起问题与受控选项', `sillyspec gate <stage>${q(c.change)}`)],
  unknown_facet: (c) => [act('查看 derive 用法与 facet 白名单', 'sillyspec help derive')],
  unclassified_blocked: (c) => [act('查看当前进度', `sillyspec next${q(c.change)}`), act('查看命令用法', `sillyspec help ${c.command || ''}`.trim())],
})

/** 兜底通用动作（failed 码 / 无专属骨架时回落） */
function genericActions(c) {
  return [act('查看当前进度', `sillyspec next${q(c.change)}`), act('查看命令用法', `sillyspec help ${c.command || ''}`.trim())]
}

/** 按 stage 推断恢复命令（detectNextStep 不可用时的回落） */
function fallbackResume(change, stage) {
  if (!change) return 'sillyspec next'
  if (stage === 'flow' || stage === 'micro') return `sillyspec flow status --change ${change}`
  if (stage && stage !== 'master') return `sillyspec run ${stage} --change ${change}`
  return `sillyspec next --change ${change}`
}

/**
 * 恢复单源：next_actions / resume_command / required_reads 按当前真实状态现算。
 * 状态探测走 src/run/next.js detectNextStep（本任务透传既有覆盖面；flow/micro/MASTER 态扩展归 task-02）。
 * @returns {Promise<{ next_actions: Array<{description:string,command:string,requires_user:boolean}>, resume_command: string|null, required_reads: string[] }>}
 */
export async function resolveRecovery({ changeName = null, stage = null, reasonCode = null, command = null, cwd = process.cwd() } = {}) {
  let resume = null
  let detectedStage = stage
  let reasonOverride = null
  let requiresUser = null
  let microReanchor = false
  try {
    const { detectNextStep, applyBlockedReasonCode } = await import('./run/next.js')
    const nx = detectNextStep({ cwd, change: changeName })
    if (nx && nx.reasonCode === 'baseline_drift' && Array.isArray(nx.nextCommand?.argv)
      && nx.nextCommand.argv[0] === 'flow' && nx.nextCommand.argv[1] === 'start') microReanchor = true
    if (nx && Array.isArray(nx.nextCommand?.argv) && nx.nextCommand.argv.length) {
      resume = `sillyspec ${nx.nextCommand.argv.join(' ')}`
      // 轻量态推荐可携带「需用户动作」（如 spec 待批准 → flow approve）与身份码（next.js 扩展，task-02）
      if (nx.requiresUser === true) requiresUser = true
      if (typeof nx.reasonCode === 'string') reasonOverride = nx.reasonCode
    } else if (nx && nx.applyBlockedReason) {
      // applyBlockedReason 词表经 next.js 同源映射到 REASON_CODES（表外回落 unclassified_blocked，D-008@v2）
      reasonOverride = applyBlockedReasonCode(nx.applyBlockedReason)
    }
  } catch { /* 状态探测失败回落按 stage 推断（恢复指引不因探测失败而消失） */ }
  const effReason = reasonCode || reasonOverride
  const ctx = { change: changeName, command, stage: detectedStage, resume: resume || fallbackResume(changeName, stage), microReanchor }
  const builder = ACTION_SKELETONS[effReason]
  const actions = builder ? builder(ctx) : genericActions(ctx)
  const required_reads = []
  if (changeName) {
    if (effReason === 'spec_not_approved' || effReason === 'baseline_drift' || effReason === 'escalated_v3') {
      required_reads.push(`.sillyspec/changes/${changeName}/design.md`, `.sillyspec/changes/${changeName}/requirements.md`)
    } else {
      required_reads.push(`.sillyspec/changes/${changeName}/tasks.md`)
    }
  }
  return {
    next_actions: actions,
    resume_command: ctx.resume,
    required_reads: filterRequiredReads(required_reads.map((p) => resolve(cwd, p))).kept,
    reason_code: effReason,
    requires_user: requiresUser,
  }
}

/** 阻断点一步：buildResult + resolveRecovery + emitResult（接线点用；await 后由调用方 return / exit） */
export async function block(opts, { json = false, out = null, err = null } = {}) {
  const recovery = await resolveRecovery({
    changeName: opts.change || null, stage: opts.stage || null,
    reasonCode: opts.reasonCode || null, command: opts.command || null, cwd: opts.cwd || process.cwd(),
  })
  const result = buildResult({
    command: opts.command || null, change: opts.change || null, stage: opts.stage || null, task: opts.task || null,
    reasonCode: opts.reasonCode || recovery.reason_code || 'unclassified_blocked', reason: opts.reason || '', missing: opts.missing || [],
    nextActions: opts.nextActions || recovery.next_actions, resumeCommand: opts.resumeCommand || recovery.resume_command,
    requiredReads: opts.requiredReads || recovery.required_reads, requiresUser: opts.requiresUser ?? recovery.requires_user,
    errors: opts.errors || [], warnings: opts.warnings || [], extra: opts.extra || null,
  })
  emitResult(result, { json, out, err })
  return result
}

/**
 * 主入口兜底（D-004@v1 全量兜底面）：仅注册 process.on('exit') 钩子——process.exit(N) 本身触发 exit 事件，
 * 480 处 exit 与 78 处 exitCode 单钩子全覆盖；不包装 process.exit（D-013@v1）。
 * code!==0 且未经 emitResult 且非 --out-file 时：非 json→stderr 尾块；json→stderr 单行 {"sillyspec_result":{…}}（D-010@v1）。
 * 钩子整体 try/catch，任何异常不得改变退出码。
 */
export function installResultFallback({ json = false, command = null, change = null, outFile = false } = {}) {
  if (outFile) return () => {} // --out-file 模式：writeSync(2) 会逃逸 out 文件劫持，直接跳过（D-014@v1）
  const handler = (code) => {
    try {
      if (code === 0 || emitted) return
      const resume = fallbackResume(change, null)
      const result = buildResult({
        command, change, reasonCode: 'unclassified_blocked',
        reason: `命令以退出码 ${code} 结束，未经显式结构化输出`,
        nextActions: [act('查看当前进度', `sillyspec next${q(change)}`), act('查看命令用法', `sillyspec help ${command || ''}`.trim())],
        resumeCommand: resume,
      })
      if (json) {
        writeSync(2, JSON.stringify({ sillyspec_result: result }) + '\n')
      } else {
        writeErr(`👉 下一步：${resume}\n   更多：sillyspec help ${command || ''}`.trimEnd() + '\n')
      }
    } catch { /* 钩子异常静默，不改退出码 */ }
  }
  process.on('exit', handler)
  return () => process.off('exit', handler)
}
