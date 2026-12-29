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
import { MICRO_PERMISSION_RE, IRREVERSIBLE_DDL_RE, PRIMITIVE_RE, MICRO_CONTRACT_RE, ENTRY_RE, IRREVERSIBLE_PATH_RE } from './risk-signals.js'
import { splitUnifiedDiffByFile } from './diff-split.js'
import { scopeEntryMatches } from './change-list.js'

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

// scope 匹配（D-001@v1）退役为 scopeEntryMatches（2026-12-24-micro-scope-delivery-governance D-004@v2）：
// 原本模块私有 scopeMatchesPath 只认「尾斜杠目录前缀 ∪ 精确」，升档回填 design 清单经 normalizePath
// 剥成无尾斜杠 `src` 后永不命中；统一走 change-list.scopeEntryMatches（精确 ∪ 尾斜杠 ∪ 无尾斜杠目录
// 前缀，glob 不参与）与 dirty 门 collectFreezeFiles.inFace 同判。

/** 测试路径判定（范围不变）：tests?/ 与 __tests__/ 目录，或 *.test.* / *.spec.* 文件。 */
const TEST_PATH_RE = /(^|\/)(tests?|__tests__)\//i
const TEST_FILE_RE = /\.(test|spec)\.[A-Za-z0-9]+$/
const isTestPath = (f) => TEST_PATH_RE.test(String(f)) || TEST_FILE_RE.test(String(f))
/** 用例声明行（js 系 test/it（含 .each 等链式）/ python test_ 函数）。 */
const CASE_LINE_RE = /^\s*(?:test|it)(?:\.\w+)*\s*\(|^\s*(?:async\s+)?def\s+test_\w*\s*\(/
/** 非空断言行（expect( / assert / assert.xxx( / python assert 语句）。 */
const ASSERT_LINE_RE = /\bexpect\s*\(|^\s*assert\b|\bassert\.\w+\s*\(/
/** 弱化标记（只看 + 行）：跳过/独跑/待办/预期失败类。 */
const WEAKEN_MARK_RE = /\b(?:\.skip\b|\.only\b|\.todo\b|\.fails?\b|\.skipIf\b|\.runIf\b|\bxit\b|\bxdescribe\b|\bxtest\b|pytest\.mark\.(?:skip|skipif|xfail)|@unittest\.skip|@pytest\.mark\.skip\b|pytest\.skip\s*\()/

/**
 * 测试文件策略（2026-12-24-micro-escalation-governance，用户裁决边界）：按文件切分冻结 patch 后——
 *   段缺失 / 新增 / 删除 / 重命名 → 升档（保守）；
 *   修改 → 弱化判定：用例数净减少、非空断言行净减少、+ 行含 skip/only/todo/fail/xfail/skipif 标记 → 升档；
 *   无弱化（如同步既有断言值、新增用例）→ 不升档，记入 clearedFiles（其 +/- 行不再参与内容信号扫描——
 *   否则 python `def test_` / 断言里的权限原语词会击穿放行）。
 * 留痕：checkedSignals 记 `test_file:<kind>:<path>[:<weak>]` 或 `test_edit_checked:<path>`。
 * @returns {{ escalate: boolean, checkedSignals: string[], clearedFiles: string[] }}
 */
export function classifyTestFileEdits({ patchText = '', files = [], split = undefined } = {}) {
  const out = { escalate: false, checkedSignals: [], clearedFiles: [] }
  const all = Array.isArray(files) ? files : []
  const list = all.filter(isTestPath)
  if (list.length === 0) return out
  const text = String(patchText || '')
  let map = split
  if (map === undefined) map = text.includes('diff --git ') ? splitUnifiedDiffByFile(text, { knownPaths: all }) : null
  for (const f of list) {
    const seg = map ? map.get(f) : undefined
    if (!map || seg === undefined) { out.escalate = true; out.checkedSignals.push(`test_file:unresolvable:${f}`); continue }
    if (/^new file mode /m.test(seg)) { out.escalate = true; out.checkedSignals.push(`test_file:added:${f}`); continue }
    if (/^deleted file mode /m.test(seg)) { out.escalate = true; out.checkedSignals.push(`test_file:deleted:${f}`); continue }
    if (/^rename from /m.test(seg)) { out.escalate = true; out.checkedSignals.push(`test_file:renamed:${f}`); continue }
    const added = []
    const removed = []
    for (const line of seg.split('\n')) {
      if (/^\+\+\+|^---/.test(line)) continue
      if (line[0] === '+') added.push(line.slice(1))
      else if (line[0] === '-') removed.push(line.slice(1))
    }
    const count = (arr, re) => arr.reduce((n, l) => n + (re.test(l) ? 1 : 0), 0)
    const weak = []
    if (count(added, CASE_LINE_RE) < count(removed, CASE_LINE_RE)) weak.push('cases-net-decrease')
    if (count(added, ASSERT_LINE_RE) < count(removed, ASSERT_LINE_RE)) weak.push('asserts-net-decrease')
    if (added.some((l) => WEAKEN_MARK_RE.test(l))) weak.push('skip-only-todo-marker')
    if (weak.length > 0) { out.escalate = true; out.checkedSignals.push(`test_file:weakened:${f}:${weak.join('+')}`) }
    else { out.clearedFiles.push(f); out.checkedSignals.push(`test_edit_checked:${f}`) }
  }
  return out
}

/**
 * micro 自动升档判据（父包 D-005@v2；2026-12-24-micro-escalation-governance 治理）：内容信号只扫 +/- 增删行
 * （上下文行不命中；已判定无弱化的测试文件行不参与）；路径信号扫完整冻结文件清单（含新增 / 删除 / 重命名）；
 * 测试文件按 classifyTestFileEdits 分流（升档时 reason 保持精确 `touches_test_files`，细节入 checkedSignals）；
 * 越界声明范围 / patch unavailable 升档；范围未声明 = advisory；禁止按文件数 / 行数 / 语言 / 框架 / 业务词硬编码。
 * 内容信号实现用 micro 收窄信号（MICRO_CONTRACT_RE / MICRO_PERMISSION_RE，D-001@v1）：reason 类别名沿用
 * DECLARATION_RE / PERMISSION_RE（消费面与既有断言按类别名匹配），checkedSignals 以 `:micro-narrow` 标注实现。
 */
export function evaluateMicroEscalation({ patchText = '', frozenFiles = [], scope = [], patchUnavailable = false } = {}) {
  const reasons = []
  const checkedSignals = []
  if (patchUnavailable) reasons.push('patch_unavailable')
  const files = Array.isArray(frozenFiles) ? frozenFiles : []
  if (!Array.isArray(frozenFiles)) reasons.push('frozen_face_unresolvable')
  const text = String(patchText || '')
  const split = text.includes('diff --git ') ? splitUnifiedDiffByFile(text, { knownPaths: files }) : null
  const testPolicy = classifyTestFileEdits({ patchText: text, files, split })
  if (testPolicy.escalate) reasons.push('touches_test_files')
  checkedSignals.push(...testPolicy.checkedSignals)
  const cleared = new Set(testPolicy.clearedFiles)
  // 2026-12-29 D-018@v1：区分新增与既有改动，避免局部 export function 误升档。
  // 声明信号：修改/删除既有导出/接口/入口声明 → 升档；新增导出仅在公共入口/barrel/API 路径升档。
  const PUBLIC_SURFACE_RE = /(^|\/)(index|public-api|barrel|api|routes?|router|__init__)\.(?:[cm]?[jt]sx?|py)$|(^|\/)(api|routes?|public)\//i
  const changedLines = []
  const removedDeclLines = []
  const addedDeclPublic = []
  const take = (line, file = '') => {
    if (/^\+\+\+|^---/.test(line)) return
    if (!/^[+-]/.test(line)) return
    const sign = line[0]
    const body = line.slice(1)
    if (file && cleared.has(file)) return
    changedLines.push(body)
    if (sign === '-') {
      if (MICRO_CONTRACT_RE.test(body)) removedDeclLines.push(body)
    } else if (PUBLIC_SURFACE_RE.test(String(file)) && MICRO_CONTRACT_RE.test(body)) {
      addedDeclPublic.push(body)
    }
  }
  if (split) {
    for (const [p, seg] of split) {
      for (const line of seg.split('\n')) take(line, p)
    }
  } else {
    for (const line of text.split(/\r?\n/)) take(line, '')
  }
  const contentText = changedLines.join('\n')
  const contentSignals = [
    ['PERMISSION_RE', MICRO_PERMISSION_RE, 'micro-narrow'],
    ['IRREVERSIBLE_DDL_RE', IRREVERSIBLE_DDL_RE, null],
    ['PRIMITIVE_RE', PRIMITIVE_RE, null],
    ['ENTRY_RE', ENTRY_RE, null],
  ]
  for (const [name, re, note] of contentSignals) {
    checkedSignals.push(note ? `${name}:${note}` : name)
    if (re.test(contentText)) reasons.push(`content_signal:${name}`)
  }
  checkedSignals.push('DECLARATION_RE:micro-narrow')
  if (removedDeclLines.length > 0 || addedDeclPublic.length > 0) reasons.push('content_signal:DECLARATION_RE')
  checkedSignals.push('IRREVERSIBLE_PATH_RE')
  for (const f of files) {
    if (IRREVERSIBLE_PATH_RE.test(String(f))) reasons.push(`path_signal:${f}`)
  }
  if (Array.isArray(scope) && scope.length > 0) {
    const outside = files.filter((f) => !scope.some((s) => scopeEntryMatches(f, s)))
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
 * 从 micro_anchor 合成 flow start --input 形态文本（2026-12-24-micro-escalation-governance FR-03）：
 * `<title>；<input 原话>` + 成功标准逐行（原话已含成功标准段则不重复追加，起草器自行提取）。
 */
function synthesizeInputFromAnchor(a) {
  const title = typeof a.title === 'string' ? a.title.trim() : ''
  const body = typeof a.input === 'string' ? a.input.trim() : ''
  const criteria = Array.isArray(a.criteria) ? a.criteria.map((c) => String(c).trim()).filter(Boolean) : []
  const head = (title && body && !body.startsWith(title)) ? `${title}；${body}` : (body || title)
  const lines = [head || '（micro 升档继承：anchor 无标题与原话）']
  if (criteria.length > 0 && !/成功标准\s*[：:]/.test(body)) lines.push('', '成功标准：', ...criteria.map((c) => `- ${c}`))
  return lines.join('\n')
}

/**
 * 升档动作（D-005@v2 / D-030@v1；2026-12-24-micro-escalation-governance 骨架回填）：flow-state 写 escalated_from_micro、
 * 删 mode、清 spec_approved；draft-ledger 4→3、删 mode、补 v3 轨 designQuestions 锚（升档后契约对账/入口表门与
 * 常规 v3 同口径）；**先迁移再补件**——redraftMissingArtifacts 以 micro_anchor 合成 input + microAnchor 回填 v3 骨架
 * （title/input/criteria/scope/approach/risk 不再丢）。anchor 缺失/损坏 → 回落空骨架（best-effort）。
 */
export async function escalateToV3({ changeDir, runtimeRoot, change, reasons = [] } = {}) {
  const at = new Date().toISOString()
  const cur = readFlowState(changeDir) || {}
  const anchor = cur.micro_anchor && typeof cur.micro_anchor === 'object' ? cur.micro_anchor : null
  delete cur.mode
  // 升档原因落盘（2026-12-29-minimum-sufficient-routing task-02 FR-03）：审计面可查为何升档；
  // routing.selected 保持立项值不改写（D-006@v1/v2）
  const escalateReasons = Array.isArray(reasons) ? reasons.map((r) => String(r)) : []
  const next = {
    tier: 'thin',
    ...cur,
    escalated_from_micro: at,
    escalated_to: 'v3',
    spec_approved: false,
    spec_baseline_drift: false,
    risk_recheck: { ...(cur.risk_recheck || {}), status: 'escalated', mode: 'micro', at, escalate_reasons: escalateReasons },
    updatedAt: at,
  }
  // 2026-12-29 D-017@v1/D-018：升档后整体失效旧审批证据，不得残留 trusted/approval 造成自相矛盾
  for (const k of ['spec_approved_at', 'spec_approved_by', 'spec_approved_channel', 'spec_approved_trusted', 'spec_attested_by', 'approval', 'approval_nonces']) delete next[k]
  writeAtomicSync(join(changeDir, FLOW_STATE_FILE), yaml.dump(next, { lineWidth: 120 }) + '\n')
  try {
    const { redraftMissingArtifacts, DESIGN_QUESTIONS } = await import('./flow-draft.js')
    // ledger 迁移需在 redraft 之前（schemaVersion 4 时 redraft 恒 no-op）；补 v3 轨 designQuestions 锚
    const ledgerPath = runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`)
    if (existsSync(ledgerPath)) {
      try {
        const led = JSON.parse(readFileSync(ledgerPath, 'utf8'))
        if (led && led.schemaVersion === 4) {
          led.schemaVersion = 3
          delete led.mode
          led.anchor = { ...(led.anchor || {}), ...(anchor ? { criteria: anchor.criteria } : {}), designQuestions: DESIGN_QUESTIONS }
          if (!led.files || typeof led.files !== 'object') led.files = {}
          if (!Array.isArray(led.amendments)) led.amendments = []
          writeAtomicSync(ledgerPath, JSON.stringify(led, null, 2) + '\n')
        }
      } catch { /* ledger 损坏留给后续 */ }
    }
    redraftMissingArtifacts({ changeDir, change, input: anchor ? synthesizeInputFromAnchor(anchor) : null, runtimeRoot, microAnchor: anchor })
  } catch { /* best-effort */ }
  return { migrated: true, at }
}
