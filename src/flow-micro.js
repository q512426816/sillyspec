/**
 * flow-micro.js — micro 极简变更协议核心（2026-12-21-micro-spec-core / 父包 2026-12-21-micro-flow-protocol）。
 *
 * 取消 AI 手写三件规格文档：flow start --micro 只起草唯一工作文档 tasks.md（标题 / 范围 / 做法 /
 * 风险 / 验收 / 任务行）与 flow-state.micro_anchor（结构化声明权威源，随归档跨机可读）；draft-ledger
 * 写 schemaVersion: 4 作代别分派标记。审批口径 A（--authorized 零点击 / 否则 flow approve 单击确认）、
 * 统一验证计划、自动勾选、自动升档（v3）等函数在本模块后续任务补齐。
 *
 * 分层：本模块只 import 叶子件（fs-atomic / runtime-paths / flow-state / js-yaml）——不被 flow-draft
 * 以外的大模块静态依赖；反向调用 flow-draft（redraftMissingArtifacts / ledger 写口）只在函数体内
 * 动态 import（单向破环，D-030@v1）。
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import yaml from 'js-yaml'
import { writeAtomicSync } from './fs-atomic.js'
import { runtimeStatePath } from './runtime-paths.js'
import { readFlowState, FLOW_STATE_FILE } from './flow-state.js'
import { tickTasksMd } from './task-tick.js'
import { PERMISSION_RE, IRREVERSIBLE_DDL_RE, PRIMITIVE_RE, DECLARATION_RE, ENTRY_RE, IRREVERSIBLE_PATH_RE } from './risk-signals.js'

const sha256Hex = (s) => createHash('sha256').update(String(s)).digest('hex')

/** 规范化 JSON（递归键排序）——micro_anchor 摘要的稳定输入（跨机器 / 跨 YAML 键序稳定）。 */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

/** micro 侧 flow-state 原子写（与 flow.js writeFlowState 同口径合并；本模块不引 flow.js 避免环）。 */
function writeFlowStatePatch(changeDir, patch) {
  const cur = readFlowState(changeDir) || {}
  writeAtomicSync(join(changeDir, FLOW_STATE_FILE), yaml.dump({
    tier: 'thin',
    legacy_fallback: false,
    ...cur,
    ...patch,
    substeps: { ...(cur.substeps || {}), ...(patch.substeps || {}) },
    updatedAt: new Date().toISOString(),
  }, { lineWidth: 120 }) + '\n')
}

function wallClockNow() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/**
 * micro 唯一工作文档 tasks.md 起草：标题 / 范围 / 做法 / 风险 / 验收 / 任务行。
 * 任务行：有成功标准则逐条一行；否则单任务取标题（criteria 允许 0 条，父包 D-006@v1）。
 */
export function draftMicroTasks({ change, anchor } = {}) {
  const a = anchor || {}
  const criteria = Array.isArray(a.criteria) ? a.criteria.map((c) => String(c || '').trim()).filter(Boolean) : []
  const scope = Array.isArray(a.scope) && a.scope.length > 0
    ? a.scope.map((s) => `  - \`${s}\``).join('\n')
    : '  - （未声明）'
  const taskSrc = criteria.length > 0 ? criteria : [a.title || change || '完成变更']
  const taskLines = taskSrc
    .map((c, i) => `- [ ] task-${String(i + 1).padStart(2, '0')}: ${String(c).replace(/\r?\n/g, ' ').trim()}`)
    .join('\n')
  const author = process.env.SILLYSPEC_SESSION_ID || 'flow'
  return [
    '---',
    `author: ${author}`,
    `created_at: ${wallClockNow()}`,
    'generated_by: sillyspec-flow-micro',
    `change: ${change}`,
    '---',
    '',
    `# 任务清单（Tasks）— ${change}`,
    '',
    '## 范围',
    scope,
    '',
    '## 做法',
    `- ${a.approach || '（未声明）'}`,
    '',
    '## 风险',
    `- ${a.risk || '（未声明）'}`,
    '',
    '## 验收',
    criteria.length > 0
      ? criteria.map((c) => `- ${c}`).join('\n')
      : `- ${a.title || change || '完成变更'}（验收依据仅推断面）`,
    '',
    taskLines,
    '',
  ].join('\n')
}

/** 写 flow-state.micro_anchor（结构化声明权威源）。 */
export function writeMicroAnchor({ changeDir, anchor } = {}) {
  writeFlowStatePatch(changeDir, { micro_anchor: anchor || {} })
}

/** draft-ledger 代别 4 分派标记（机本位缓存；随 flow-draft 代别分派消费）。 */
export function writeMicroDraftLedger({ runtimeRoot, change, anchor } = {}) {
  const p = runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`)
  writeAtomicSync(p, JSON.stringify({
    schemaVersion: 4,
    mode: 'micro',
    change,
    anchor: anchor || {},
    generatedAt: new Date().toISOString(),
  }, null, 2) + '\n')
}

/** tasks.md 头部块（frontmatter 块；无 frontmatter 时取前 512 字符）——micro 基线比对输入。 */
function tasksHeadBlock(tasksMd) {
  const text = String(tasksMd || '').replace(/\r\n/g, '\n')
  const m = /^---\n[\s\S]*?\n---\n?/.exec(text)
  return m ? m[0] : text.slice(0, 512)
}

/**
 * micro spec_baseline 对象（D-033@v1；无 blocks）：tasks_head_sha256 + anchor_sha256（规范 JSON）。
 * 漂移复算由收口序 row 0 承担（重算两 sha 对比本对象，不一致 → spec_approved 清空 + drift）。
 */
export function buildMicroSpecBaseline({ tasksMd, microAnchor, by = null, source = 'start' } = {}) {
  return {
    kind: 'micro',
    tasks_head_sha256: sha256Hex(tasksHeadBlock(tasksMd)),
    anchor_sha256: sha256Hex(canonicalJson(microAnchor || {})),
    recorded_at: new Date().toISOString(),
    recorded_by: by || 'flow',
    source: source || 'start',
  }
}

/**
 * micro 结构校验（verifyFlowDrafts 对 schemaVersion 4 的分派落点；只校验结构不校验完成态）：
 * tasks.md 在场、任务行形态、micro_anchor 字段齐全。
 */
export function verifyMicro({ changeDir, st = null, anchor = null } = {}) {
  const violations = []
  const tasksPath = join(changeDir, 'tasks.md')
  if (!existsSync(tasksPath)) {
    violations.push('micro 缺 tasks.md——flow start --micro 应自动起草唯一工作文档')
  } else {
    const text = readFileSync(tasksPath, 'utf8')
    const taskLines = text.match(/^- \[[ xX]\] task-\d+: .+$/gm) || []
    if (taskLines.length === 0) violations.push('tasks.md 缺任务行（- [ ] task-NN: <一句话>）')
  }
  const a = anchor || (st && st.micro_anchor) || null
  if (!a || typeof a !== 'object') {
    violations.push('micro_anchor 缺失（flow-state 结构化声明权威源）')
  } else {
    if (typeof a.title !== 'string' || !a.title.trim()) violations.push('micro_anchor.title 缺失')
    if (typeof a.input !== 'string') violations.push('micro_anchor.input 缺失')
    if (!Array.isArray(a.criteria)) violations.push('micro_anchor.criteria 须为数组')
    if (!Array.isArray(a.scope)) violations.push('micro_anchor.scope 须为数组')
    if (typeof a.approach !== 'string') violations.push('micro_anchor.approach 须为字符串')
    if (typeof a.risk !== 'string') violations.push('micro_anchor.risk 须为字符串')
    if (!Array.isArray(a.checks)) violations.push('micro_anchor.checks 须为数组')
  }
  return { violations }
}

/** scope 匹配（D-001@v1）：仓根相对路径、正斜杠归一；以 `/` 结尾 = 目录前缀匹配，否则精确文件路径。 */
function scopeMatchesPath(file, rule) {
  const f = String(file || '').replace(/\\/g, '/')
  const r = String(rule || '').replace(/\\/g, '/')
  if (!r) return false
  return r.endsWith('/') ? f.startsWith(r) : f === r
}

/**
 * micro 自动升档判据（父包 D-005@v2）：内容信号只扫 +/- 增删行（上下文行不命中）；路径信号扫完整
 * 冻结文件清单（含新增 / 删除 / 重命名）；测试文件 / 越界声明范围 / patch unavailable 升档；
 * 范围未声明 = advisory（不升档，显式豁免）；禁止按文件数 / 行数 / 语言 / 框架 / 业务词硬编码。
 */
export function evaluateMicroEscalation({ patchText = '', frozenFiles = [], scope = [], patchUnavailable = false } = {}) {
  const reasons = []
  const checkedSignals = []
  if (patchUnavailable) reasons.push('patch_unavailable')
  const files = Array.isArray(frozenFiles) ? frozenFiles : []
  if (!Array.isArray(frozenFiles)) reasons.push('frozen_face_unresolvable')
  const changedLines = []
  for (const line of String(patchText || '').split(/\r?\n/)) {
    if (/^\+\+\+|^---/.test(line)) continue
    if (/^[+-]/.test(line)) changedLines.push(line.slice(1))
  }
  const contentText = changedLines.join('\n')
  const contentSignals = [
    ['PERMISSION_RE', PERMISSION_RE],
    ['IRREVERSIBLE_DDL_RE', IRREVERSIBLE_DDL_RE],
    ['PRIMITIVE_RE', PRIMITIVE_RE],
    ['DECLARATION_RE', DECLARATION_RE],
    ['ENTRY_RE', ENTRY_RE],
  ]
  for (const [name, re] of contentSignals) {
    checkedSignals.push(name)
    if (re.test(contentText)) reasons.push(`content_signal:${name}`)
  }
  checkedSignals.push('IRREVERSIBLE_PATH_RE')
  for (const f of files) {
    if (IRREVERSIBLE_PATH_RE.test(String(f))) reasons.push(`path_signal:${f}`)
  }
  if (files.some((f) => /(^|\/)(tests?|__tests__)\//.test(String(f)) || /\.(test|spec)\.[A-Za-z0-9]+$/.test(String(f)))) {
    reasons.push('touches_test_files')
  }
  if (Array.isArray(scope) && scope.length > 0) {
    const outside = files.filter((f) => !scope.some((s) => scopeMatchesPath(f, s)))
    if (outside.length > 0) reasons.push(`out_of_scope:${outside.slice(0, 3).join(',')}`)
  }
  return { escalate: reasons.length > 0, reasons, checkedSignals }
}

/**
 * micro 自动翻格（D-029@v1）：复用 tickTasksMd 翻全部任务行；逐行写 task-tick 精确事件 +
 * task-ticks.jsonl 侧车逐行时戳 + 持久化 autopilot_ticked = N（节奏门认机器代勾）；写 auto_ticked。
 */
export function autoTickAfterGate({ changeName, cwd, specBase, runtimeRoot } = {}) {
  const changeDir = join(specBase, 'changes', changeName)
  const tasksPath = join(changeDir, 'tasks.md')
  let tasksMd = readFileSync(tasksPath, 'utf8')
  const pending = [...tasksMd.matchAll(/^- \[ \] (task-\d+):/gm)].map((m) => m[1])
  let checked = 0
  for (const id of pending) {
    const r = tickTasksMd({ tasksMd, taskId: id })
    if (r.kind === 'ticked') {
      tasksMd = r.tasksMd
      checked++
    }
  }
  if (checked > 0) writeAtomicSync(tasksPath, tasksMd)
  const total = (tasksMd.match(/^- \[x\] .*task-\d+:/gm) || []).length
  if (checked > 0) {
    const eventsPath = runtimeStatePath(runtimeRoot, `watcher-events-${changeName}.jsonl`)
    const sidecar = join(changeDir, 'task-ticks.jsonl')
    try { mkdirSync(dirname(eventsPath), { recursive: true }) } catch { /* best-effort */ }
    const base = total - pending.length
    for (let i = 0; i < pending.length; i++) {
      const ts = Date.now()
      const from = base + i
      const to = from + 1
      try {
        appendFileSync(eventsPath, JSON.stringify({ ts, kind: 'task-done', stage: 'tasks', detail: `checked ${from}→${to}`, provisional: true, source: 'task-tick' }) + '\n', 'utf8')
      } catch { /* best-effort */ }
      try {
        appendFileSync(sidecar, JSON.stringify({ ts, task: pending[i], source: 'task-tick' }) + '\n', 'utf8')
      } catch { /* best-effort */ }
    }
  }
  writeFlowStatePatch(changeDir, { auto_ticked: true, autopilot_ticked: total })
  return { checked, total }
}

/** 可逆翻格回滚（tickTasksMd 同族）：把 `- [x] task-NN:` 还原 `- [ ]`（taskIds 缺省=全部）。 */
export function untickTasksMd({ tasksMd, taskIds = null } = {}) {
  const ids = Array.isArray(taskIds) && taskIds.length > 0 ? new Set(taskIds) : null
  return String(tasksMd || '').split('\n').map((line) => {
    const m = /^- \[[xX]\] (task-\d+):/.exec(line)
    if (!m) return line
    if (ids && !ids.has(m[1])) return line
    return line.replace(/^- \[[xX]\]/, '- [ ]')
  }).join('\n')
}

/**
 * 升档动作（D-005@v2 / D-030@v1）：flow-state 写 escalated_from_micro、删 mode、清 spec_approved；
 * draft-ledger 4→3 并删 mode；**先迁移再补件**——redraftMissingArtifacts 按 v3 轨补 v3 骨架。
 */
export async function escalateToV3({ changeDir, runtimeRoot, change } = {}) {
  const at = new Date().toISOString()
  const cur = readFlowState(changeDir) || {}
  delete cur.mode
  const next = {
    tier: 'thin',
    ...cur,
    escalated_from_micro: at,
    spec_approved: false,
    spec_baseline_drift: false,
    risk_recheck: { ...(cur.risk_recheck || {}), status: 'escalated', mode: 'micro', at },
    updatedAt: at,
  }
  writeAtomicSync(join(changeDir, FLOW_STATE_FILE), yaml.dump(next, { lineWidth: 120 }) + '\n')
  const ledgerPath = runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`)
  if (existsSync(ledgerPath)) {
    try {
      const led = JSON.parse(readFileSync(ledgerPath, 'utf8'))
      if (led && led.schemaVersion === 4) {
        led.schemaVersion = 3
        delete led.mode
        // redraftMissingArtifacts 需 ledger.files / amendments 在场（缺则补空壳，防写口 throw）
        if (!led.files || typeof led.files !== 'object') led.files = {}
        if (!Array.isArray(led.amendments)) led.amendments = []
        writeAtomicSync(ledgerPath, JSON.stringify(led, null, 2) + '\n')
      }
    } catch { /* ledger 损坏留给后续 */ }
  }
  try {
    const { redraftMissingArtifacts } = await import('./flow-draft.js')
    redraftMissingArtifacts({ changeDir, change, input: null, runtimeRoot })
  } catch { /* best-effort */ }
  return { migrated: true, at }
}
