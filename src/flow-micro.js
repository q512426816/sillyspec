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
import { classifyDeclarationEscalation, isDocLikeFile, maskNonCodeLine } from './micro-contract.js'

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
export const isTestPath = (f) => TEST_PATH_RE.test(String(f)) || TEST_FILE_RE.test(String(f))
/**
 * 测试基础设施判定（2026-12-30-micro-escalation-precheck-recovery FR-03）：测试路径下但不是用例文件
 * （*.test.* / *.spec.*）——脚本、夹具、白名单、运行器等。改动它可能放宽全局测试约束 → 升档。
 */
export function isTestInfraPath(f) {
  return isTestPath(f) && !TEST_FILE_RE.test(String(f))
}
/** lint 豁免抑制标记（只看 + 行）：新增抑制注释视为放宽 lint 约束 → 升档。 */
const LINT_EXEMPTION_RE = /\b(?:eslint-disable(?:-next-line|-line)?|@ts-ignore|@ts-expect-error|@ts-nocheck|istanbul\s+ignore|c8\s+ignore|v8\s+ignore|pylint:\s*disable|ruff:\s*noqa|type:\s*ignore|noqa(?::|\b))/
/** lint 配置路径（修改可能放宽/改规则）：工具名级匹配，不枚举业务语言。 */
const LINT_CONFIG_PATH_RE = /(^|\/)(?:eslint[^/]*|\.eslintrc[^/]*|prettier[^/]*|\.prettierrc[^/]*|biome\.jsonc?|\.flake8|ruff\.toml|\.ruff\.toml|\.lintstagedrc[^/]*|lint-staged\.config\.[^/]+)$/i
/** 用例声明行（js 系 test/it（含 .each 等链式）/ python test_ 函数）。 */
const CASE_LINE_RE = /^\s*(?:test|it)(?:\.\w+)*\s*\(|^\s*(?:async\s+)?def\s+test_\w*\s*\(/
/** 非空断言行（expect( / assert / assert.xxx( / python assert 语句）。 */
const ASSERT_LINE_RE = /\bexpect\s*\(|^\s*assert\b|\bassert\.\w+\s*\(/
/** 弱化标记（只看 + 行）：跳过/独跑/待办/预期失败类。 */
const WEAKEN_MARK_RE = /\b(?:\.skip\b|\.only\b|\.todo\b|\.fails?\b|\.skipIf\b|\.runIf\b|\bxit\b|\bxdescribe\b|\bxtest\b|pytest\.mark\.(?:skip|skipif|xfail)|@unittest\.skip|@pytest\.mark\.skip\b|pytest\.skip\s*\()/

/**
 * 测试文件策略（2026-12-24-micro-escalation-governance 起点；2026-12-30-micro-escalation-precheck-recovery
 * FR-03 精度校准）：按文件切分冻结 patch 后——
 *   测试基础设施（测试路径下非用例文件，isTestInfraPath）→ 升档（可能放宽全局测试约束）；
 *   用例文件：段缺失 / 不可切分 / 删除 / 重命名 → 升档；
 *   新增用例文件 → 不升档（纯增量，记 clearedFiles）；
 *   修改 → 弱化判定：用例数净减少、非空断言行净减少、+ 行含 skip/only/todo/fail/xfail/skipif 标记 → 升档；
 *     其中断言净减归 decision:'user-confirm'（可能合并/等价/删除过时断言，也可能真实弱化——给证据交用户判断）；
 *   无弱化（同步既有断言值、新增用例）→ 不升档，记入 clearedFiles（其 +/- 行不再参与内容信号扫描）。
 * 留痕：checkedSignals 记 `test_file:<kind>:<path>[:<weak>]` / `test_infra_changed:<path>` / `test_edit_checked:<path>`；
 * findings 结构化（rule/type/decision/files/evidence/reason）供升档汇总渲染与测试断言。
 * @returns {{ escalate: boolean, checkedSignals: string[], clearedFiles: string[], findings: Array<object> }}
 */
export function classifyTestFileEdits({ patchText = '', files = [], split = undefined } = {}) {
  const out = { escalate: false, checkedSignals: [], clearedFiles: [], findings: [] }
  const all = Array.isArray(files) ? files : []
  const list = all.filter(isTestPath)
  if (list.length === 0) return out
  const text = String(patchText || '')
  let map = split
  if (map === undefined) map = text.includes('diff --git ') ? splitUnifiedDiffByFile(text, { knownPaths: all }) : null
  for (const f of list) {
    const seg = map ? map.get(f) : undefined
    const infra = isTestInfraPath(f)
    if (!map || seg === undefined) {
      out.escalate = true
      out.checkedSignals.push(`test_file:unresolvable:${f}`)
      out.findings.push({ rule: 'test-unresolvable', type: infra ? 'test_infra' : 'test_weakening', decision: 'auto', files: [f], evidence: ['patch 段缺失或不可切分'], reason: '测试文件改动无法可靠解析（保守升档）' })
      continue
    }
    const kind = /^new file mode /m.test(seg) ? 'added'
      : /^deleted file mode /m.test(seg) ? 'deleted'
        : /^rename from /m.test(seg) ? 'renamed' : 'modified'
    if (infra) {
      out.escalate = true
      out.checkedSignals.push(`test_infra_changed:${f}`)
      out.findings.push({ rule: 'test-infra-changed', type: 'test_infra', decision: 'auto', files: [f], evidence: [`kind=${kind}`], reason: '测试基础设施/测试脚本改动（可能放宽全局测试约束或改变测试入口）' })
      continue
    }
    if (kind === 'added') {
      // 新增用例文件 = 纯增量：不单独升档（其 + 行进 clearedFiles，不参与内容信号扫描）
      out.checkedSignals.push(`test_file:added:${f}`)
      out.clearedFiles.push(f)
      continue
    }
    if (kind === 'deleted') {
      out.escalate = true
      out.checkedSignals.push(`test_file:deleted:${f}`)
      out.findings.push({ rule: 'test-deleted', type: 'test_weakening', decision: 'auto', files: [f], evidence: ['deleted file mode'], reason: '测试文件被删除（覆盖丢失）' })
      continue
    }
    if (kind === 'renamed') {
      out.escalate = true
      out.checkedSignals.push(`test_file:renamed:${f}`)
      out.findings.push({ rule: 'test-renamed', type: 'test_weakening', decision: 'auto', files: [f], evidence: ['rename from/to'], reason: '测试文件被重命名（测试发现/路径依赖可能断裂）' })
      continue
    }
    const added = []
    const removed = []
    for (const line of seg.split('\n')) {
      if (/^\+\+\+|^---/.test(line)) continue
      if (line[0] === '+') added.push(line.slice(1))
      else if (line[0] === '-') removed.push(line.slice(1))
    }
    // 逐行出现次数计数（2027-01-01-flow-done-precheck-micro-signals 精度校准）：按行布尔计数时
    // 「同一行合并多条断言 / 拆分多条断言行」会被当成 2→1 而误报断言净减（无害修改误升档）——
    // 改为按正则出现次数计（行锚正则逐行执行，等价语义不变；同行多断言各计一次）。
    const count = (arr, re) => {
      const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`)
      let n = 0
      for (const l of arr) { const m = l.match(g); if (m) n += m.length }
      return n
    }
    const weak = []
    const casesAdd = count(added, CASE_LINE_RE)
    const casesRem = count(removed, CASE_LINE_RE)
    const assertsAdd = count(added, ASSERT_LINE_RE)
    const assertsRem = count(removed, ASSERT_LINE_RE)
    const markerHits = added.filter((l) => WEAKEN_MARK_RE.test(l))
    if (casesAdd < casesRem) {
      weak.push('cases-net-decrease')
      out.findings.push({ rule: 'test-cases-decrease', type: 'test_weakening', decision: 'auto', files: [f], evidence: [`用例数 ${casesRem} → ${casesAdd}（净减 ${casesRem - casesAdd}）`], reason: '测试用例数净减少（覆盖减少）' })
    }
    if (assertsAdd < assertsRem) {
      weak.push('asserts-net-decrease')
      const remSamples = removed.filter((l) => ASSERT_LINE_RE.test(l)).slice(0, 5).map((l) => `- ${l.trim().slice(0, 140)}`)
      const addSamples = added.filter((l) => ASSERT_LINE_RE.test(l)).slice(0, 5).map((l) => `+ ${l.trim().slice(0, 140)}`)
      out.findings.push({
        rule: 'test-asserts-decrease',
        type: 'test_weakening',
        decision: 'user-confirm',
        files: [f],
        evidence: [`断言行 ${assertsRem} → ${assertsAdd}（净减 ${assertsRem - assertsAdd}）`, ...remSamples, ...addSamples],
        reason: '断言净减：可能合并/等价替换/删除过时断言，也可能是真实弱化——需用户对照增删证据判断（禁止 Agent 自证等价）',
      })
    }
    if (markerHits.length > 0) {
      weak.push('skip-only-todo-marker')
      out.findings.push({ rule: 'test-skip-marker', type: 'test_weakening', decision: 'auto', files: [f], evidence: markerHits.slice(0, 3).map((l) => `+ ${l.trim().slice(0, 140)}`), reason: '新增 skip/only/todo/xfail 等弱化标记' })
    }
    if (weak.length > 0) {
      out.escalate = true
      out.checkedSignals.push(`test_file:weakened:${f}:${weak.join('+')}`)
    } else {
      out.clearedFiles.push(f)
      out.checkedSignals.push(`test_edit_checked:${f}`)
    }
  }
  return out
}

/**
 * micro 自动升档判据（父包 D-005@v2；2026-12-24-micro-escalation-governance 治理；2026-12-30 前置判定 + 精度校准）：
 * 内容信号只扫 +/- 增删行（上下文行不命中；已判定放行的测试文件行不参与）；路径信号扫完整冻结文件清单；
 * 测试文件按 classifyTestFileEdits 分流（弱化升档 reason 保持精确 `touches_test_files`，测试基础设施用
 * `test_infra_changed:<path>`）；越界 / patch unavailable / 他会话文件混入升档；范围未声明 = advisory；
 * 新增 lint 豁免标记或 lint 配置改动升档（`lint_exemption_added` / `lint_config_changed:<path>`）。
 * 禁止按文件数 / 行数 / 语言 / 框架 / 业务词硬编码。前置判定与最终 risk-recheck 调用本函数（同一输入定义：
 * frozenFiles + unified diff 文本）；返回结构新增 findings（结构化证据），reasons/checkedSignals 保持兼容。
 */
export function evaluateMicroEscalation({ patchText = '', frozenFiles = [], scope = [], patchUnavailable = false, foreignFiles = [], cwd = null } = {}) {
  const reasons = []
  const checkedSignals = []
  const findings = []
  const pushReason = (r) => { if (r && !reasons.includes(r)) reasons.push(r) }
  if (patchUnavailable) {
    pushReason('patch_unavailable')
    findings.push({ rule: 'patch-unavailable', type: 'patch_unavailable', decision: 'auto', files: [], evidence: ['冻结变更面不可得（patch 缺失或构建失败）'], reason: '无法取得可信变更面（不能证明无风险）' })
  }
  const files = Array.isArray(frozenFiles) ? frozenFiles : []
  if (!Array.isArray(frozenFiles)) {
    pushReason('frozen_face_unresolvable')
    findings.push({ rule: 'frozen-face-unresolvable', type: 'frozen_face_unresolvable', decision: 'auto', files: [], evidence: ['冻结文件清单缺失'], reason: '冻结文件清单不可解析' })
  }
  const text = String(patchText || '')
  const split = text.includes('diff --git ') ? splitUnifiedDiffByFile(text, { knownPaths: files }) : null
  const testPolicy = classifyTestFileEdits({ patchText: text, files, split })
  for (const f of testPolicy.findings) {
    findings.push(f)
    if (f.type === 'test_infra') for (const file of f.files || []) pushReason(`test_infra_changed:${file}`)
    else pushReason('touches_test_files')
  }
  if (testPolicy.escalate && !testPolicy.findings.some((f) => f.type === 'test_infra' || f.type === 'test_weakening')) pushReason('touches_test_files')
  checkedSignals.push(...testPolicy.checkedSignals)
  const cleared = new Set(testPolicy.clearedFiles)
  // 逐文件增删行（带行号：+ 行新行号 / - 行旧行号，按 @@ 头推算）；文档文件不参与内容信号（留痕 doc_exempt）
  const changedByFile = new Map()
  const parseHunkEntries = (seg) => {
    const arr = []
    let oldNo = 0
    let newNo = 0
    for (const line of String(seg || '').split('\n')) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
      if (m) { oldNo = Number(m[1]); newNo = Number(m[2]); continue }
      if (/^\+\+\+|^---/.test(line)) continue
      if (line[0] === '+') { arr.push({ lineNo: newNo, sign: '+', text: line.slice(1) }); newNo++; continue }
      if (line[0] === '-') { arr.push({ lineNo: oldNo, sign: '-', text: line.slice(1) }); oldNo++; continue }
      if (line[0] === '\\') continue
      if (line.length > 0) { newNo++; oldNo++ }
    }
    return arr
  }
  if (split) {
    for (const [p, seg] of split) {
      if (cleared.has(p)) continue
      if (isDocLikeFile(p)) { checkedSignals.push(`doc_exempt:${p}`); continue }
      changedByFile.set(p, parseHunkEntries(seg))
    }
  } else {
    const arr = []
    let ln = 0
    for (const line of text.split(/\r?\n/)) {
      ln++
      if (/^\+\+\+|^---/.test(line)) continue
      if (/^[+-]/.test(line)) arr.push({ lineNo: ln, sign: line[0], text: line.slice(1) })
    }
    changedByFile.set('(patch)', arr)
  }
  const hitLabel = (h) => `${h.file}${h.lineNo > 0 ? `:${h.lineNo}` : ''}`
  const scanSignal = (re, { mask = null } = {}) => {
    const hits = []
    for (const [f, entries] of changedByFile) {
      for (const e of entries) {
        const target = mask ? mask(e.text, f) : e.text
        if (re.test(target)) { hits.push({ file: f, lineNo: e.lineNo, line: e.text.trim().slice(0, 160) }); break }
      }
    }
    return hits
  }
  const contentSignals = [
    ['PERMISSION_RE', MICRO_PERMISSION_RE, 'micro-narrow', 'permission', '权限/鉴权原语改动（micro 收窄信号）'],
    ['IRREVERSIBLE_DDL_RE', IRREVERSIBLE_DDL_RE, null, 'irreversible_ddl', '不可逆 DDL 语句改动'],
    ['PRIMITIVE_RE', PRIMITIVE_RE, null, 'primitive', '并发/锁/事务回滚等原语改动'],
    ['DECLARATION_RE', MICRO_CONTRACT_RE, 'micro-narrow', 'public_contract', '公共导出/公开声明改动（micro 收窄信号：export/public/Python 公开 def/Go 导出 func）'],
    ['ENTRY_RE', ENTRY_RE, null, 'entry', '入口/路由/命令注册改动'],
  ]
  // 全部内容信号统一先剥离注释与字符串/模板字面量内容（2027-01-01-flow-done-precheck-micro-signals：
  // 此前仅 PERMISSION_RE 走 mask，DDL/PRIMITIVE/ENTRY 直接扫原行——注释/文案里的关键词误升档）。
  // 标识符/对象键/调用等代码骨架保留仍正常命中；LINT_EXEMPTION_RE（下方独立扫描）不 mask（抑制注释必须命中）。
  checkedSignals.push('comment_masked:content_signals')
  for (const [name, re, note, type, desc] of contentSignals) {
    checkedSignals.push(note ? `${name}:${note}` : name)
    if (name === 'DECLARATION_RE') continue // 对外契约 vs 内部模块共享分类器单独处理（下方；已内部 mask）
    const hits = scanSignal(re, { mask: maskNonCodeLine })
    if (hits.length > 0) {
      pushReason(`content_signal:${name}`)
      findings.push({
        rule: `content-signal:${name}`,
        type,
        decision: 'auto',
        files: [...new Set(hits.map((h) => h.file))],
        evidence: hits.slice(0, 3).map((h) => `${hitLabel(h)}: ${h.line}`),
        reason: desc,
      })
    }
  }
  // DECLARATION_RE：公开面（入口/可达链/路由/DTO/SDK/契约路径/跨包依赖）或显式 re-export 仍升档；非公开面
  // 文件的导出声明判内部模块共享（不升档，checkedSignals 留痕）；无法判定（无 cwd / 无 package.json /
  // 解析失败）保守回退旧口径（升档）。不按「patch 内有 import」判安全。
  {
    const decl = classifyDeclarationEscalation({ cwd, patchText: text, files, split: split || null, cleared })
    for (const s of decl.checkedSignals) if (!checkedSignals.includes(s)) checkedSignals.push(s)
    if (decl.escalate) {
      pushReason('content_signal:DECLARATION_RE')
      findings.push({
        rule: 'content-signal:DECLARATION_RE',
        type: 'public_contract',
        decision: 'auto',
        files: [...new Set(decl.hits.map((h) => h.file))],
        evidence: decl.hits.slice(0, 3).map((h) => `${h.file}${h.line > 0 ? `:${h.line}` : ''}: ${h.snippet}`),
        reason: '公共导出/公开声明改动（对外契约面；micro 公开面分类器判定）',
      })
    }
  }
  checkedSignals.push('IRREVERSIBLE_PATH_RE')
  for (const f of files) {
    if (IRREVERSIBLE_PATH_RE.test(String(f))) {
      pushReason(`path_signal:${f}`)
      const ev = findings.find((x) => x.rule === 'path-signal')
      if (ev) ev.files.push(f); else findings.push({ rule: 'path-signal', type: 'path', decision: 'auto', files: [f], evidence: ['路径命中不可逆/敏感目录模式'], reason: '敏感路径改动（迁移/鉴权/权限/安全/密钥）' })
    }
  }
  // lint 豁免规则改动（+ 行新增抑制注释 / lint 配置路径改动）
  {
    const lintHits = []
    const re = LINT_EXEMPTION_RE
    for (const [f, entries] of changedByFile) {
      for (const e of entries) if (re.test(e.text)) lintHits.push({ file: f, lineNo: e.lineNo, line: e.text.trim().slice(0, 160) })
    }
    if (lintHits.length > 0) {
      pushReason('lint_exemption_added')
      findings.push({ rule: 'lint-exemption-added', type: 'lint_exemption', decision: 'auto', files: [...new Set(lintHits.map((h) => h.file))], evidence: lintHits.slice(0, 3).map((h) => `${hitLabel(h)}: ${h.line}`), reason: '新增 lint 抑制注释/豁免标记（放宽静态检查约束）' })
    }
    const lintConfigs = files.filter((f) => LINT_CONFIG_PATH_RE.test(String(f)))
    if (lintConfigs.length > 0) {
      for (const f of lintConfigs) pushReason(`lint_config_changed:${f}`)
      findings.push({ rule: 'lint-config-changed', type: 'lint_exemption', decision: 'auto', files: lintConfigs, evidence: lintConfigs.slice(0, 3), reason: 'lint 配置/豁免规则文件改动' })
    }
  }
  if (Array.isArray(scope) && scope.length > 0) {
    const outside = files.filter((f) => !scope.some((s) => scopeEntryMatches(f, s)))
    if (outside.length > 0) {
      pushReason(`out_of_scope:${outside.slice(0, 3).join(',')}`)
      findings.push({ rule: 'out-of-scope', type: 'out_of_scope', decision: 'auto', files: outside, evidence: [`实际交付 ${outside.length} 个文件不在 micro_anchor.scope 声明范围`], reason: '交付范围越界' })
    }
  }
  const ff = Array.isArray(foreignFiles) ? [...new Set(foreignFiles.filter((f) => files.includes(f)))] : []
  if (ff.length > 0) {
    pushReason(`foreign_session_files:${ff.slice(0, 3).join(',')}`)
    findings.push({ rule: 'foreign-session-files', type: 'foreign_session_file', decision: 'auto', files: ff, evidence: ['归属非 own（foreign/ambiguous，可能混入他会话改动）'], reason: '交付面含归属其他会话或归属不明的文件' })
  }
  return { escalate: reasons.length > 0, reasons, checkedSignals, findings }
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
 * 升档动作（D-005@v2 / D-030@v1；2026-12-24-micro-escalation-governance 骨架回填；2026-12-30 恢复协议/幂等/审计）：
 * flow-state 写 escalated_from_micro + escalated_to + escalation 审计（reasons/findings/来源审批快照）、删 mode、
 * 清 spec_approved、risk_recheck.escalate_reasons（字段名对齐 minimum-sufficient-routing 分支）；draft-ledger 4→3、
 * 删 mode、补 v3 轨 designQuestions 锚；**先迁移再补件**——redraftMissingArtifacts 以 micro_anchor 合成 input +
 * microAnchor 回填 v3 骨架（title/input/criteria/scope/approach/risk 不再丢；已存在文档不覆盖）。已升档（mode 已删且
 * escalated_from_micro 在场）再次调用幂等：不改写既有升档记录/时间、不重建文档，返回首次结果。
 */
export async function escalateToV3({ changeDir, runtimeRoot, change, reasons = [], escalation = null } = {}) {
  const at = new Date().toISOString()
  const cur = readFlowState(changeDir) || {}
  if (cur.escalated_from_micro && cur.mode !== 'micro') {
    const prevReasons = Array.isArray(cur.escalation?.reasons) ? cur.escalation.reasons
      : (Array.isArray(cur.risk_recheck?.escalate_reasons) ? cur.risk_recheck.escalate_reasons : [])
    return { migrated: true, already: true, at: cur.escalated_from_micro, reasons: prevReasons }
  }
  const anchor = cur.micro_anchor && typeof cur.micro_anchor === 'object' ? cur.micro_anchor : null
  delete cur.mode
  const escalateReasons = Array.isArray(reasons) ? [...new Set(reasons.map((r) => String(r || '')).filter(Boolean))] : []
  const escalationRecord = {
    from: 'micro',
    to: 'v3',
    stage: escalation && escalation.stage ? String(escalation.stage) : null,
    at,
    reasons: escalateReasons,
    findings: sanitizeEscalationFindings(escalation?.findings),
    fingerprint: escalation?.fingerprint ? String(escalation.fingerprint) : null,
    source_approval: cur.approval && typeof cur.approval === 'object' ? { ...cur.approval } : null,
    source_spec_approved_at: cur.spec_approved_at || null,
    source_spec_approved_by: cur.spec_approved_by || null,
  }
  const next = {
    tier: 'thin',
    ...cur,
    escalated_from_micro: at,
    escalated_to: 'v3',
    spec_approved: false,
    spec_baseline_drift: false,
    escalation: escalationRecord,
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
  return { migrated: true, at, reasons: escalateReasons }
}

/** 升档 findings 落盘瘦身（flow-state 体积控制：每项截断条数与长度，完整证据在 CLI 输出/测试可复现）。 */
function sanitizeEscalationFindings(list) {
  if (!Array.isArray(list)) return []
  return list.slice(0, 16).map((f) => ({
    rule: String(f?.rule || '').slice(0, 80),
    type: String(f?.type || '').slice(0, 40),
    decision: f?.decision === 'user-confirm' ? 'user-confirm' : 'auto',
    files: Array.isArray(f?.files) ? f.files.slice(0, 8).map((x) => String(x).slice(0, 200)) : [],
    evidence: Array.isArray(f?.evidence) ? f.evidence.slice(0, 6).map((x) => String(x).slice(0, 300)) : [],
    reason: String(f?.reason || '').slice(0, 200),
  }))
}

/**
 * 升档汇总渲染（2026-12-30 FR-02）：八项要素——命中文件、diff/行为证据、风险类型、规则判定原因、拟升档位、
 * 升档后新增工作量、可复用已有证据、用户需要决定的事项 + 按序可直接执行的恢复命令。纯函数返回行数组。
 * @param {{ change: string, stage?: 'precheck'|'final'|string, ev?: object, anchor?: object|null, verifyPlan?: object|null, gaps?: { design?: number, bindings?: number }|null, oos?: object|null }} opts
 * @returns {string[]}
 */
export function formatMicroEscalationSummary({ change, stage = 'precheck', ev = {}, anchor = null, verifyPlan = null, gaps = null, oos = null } = {}) {
  const findings = Array.isArray(ev?.findings) ? ev.findings : []
  const reasons = Array.isArray(ev?.reasons) ? ev.reasons : []
  const lines = []
  const stageLabel = stage === 'precheck'
    ? '前置判定（ ledger 实测与 patch 冻结前命中，零验证执行）'
    : '最终冻结复核（patch 冻结后命中；已有验证证据保留）'
  lines.push(`⬆️ micro 自动升档为 v3 —— ${stageLabel}：${reasons.join('、') || '（见下）'}`)
  if (findings.length > 0) {
    lines.push('   ▸ 风险类型 / 规则判定 / 命中文件：')
    for (const f of findings.slice(0, 8)) {
      const dec = f.decision === 'user-confirm' ? '需用户判断' : '规则自动'
      const fl = Array.isArray(f.files) && f.files.length ? f.files.slice(0, 5).join('、') : '—'
      lines.push(`      · [${f.type || 'risk'}] ${f.rule || 'rule'}（${dec}）— ${f.reason || ''}｜文件：${fl}`)
      for (const e of (Array.isArray(f.evidence) ? f.evidence : []).slice(0, 3)) lines.push(`         证据：${String(e).slice(0, 220)}`)
    }
    if (findings.length > 8) lines.push(`      … 另有 ${findings.length - 8} 项（完整清单见 flow-state.escalation.findings）`)
  } else if (oos && Array.isArray(oos.files)) {
    lines.push(`   ▸ 风险类型 / 规则判定 / 命中文件：[out_of_scope] out-of-scope — 实际交付越界｜文件：${oos.files.slice(0, 5).join('、')}`)
  }
  const scopeN = Array.isArray(anchor?.scope) ? anchor.scope.length : 0
  const critN = Array.isArray(anchor?.criteria) ? anchor.criteria.length : 0
  const executed = Array.isArray(verifyPlan?.items) ? verifyPlan.items.filter((it) => it && it.status === 'executed' && it.exitCode === 0).length : 0
  const gapText = gaps && typeof gaps === 'object'
    ? `design 待补 ${gaps.design ?? 0} 项、requirements 测试绑定待填 ${gaps.bindings ?? 0} 处（micro 已自动回填 title/input/成功标准/scope 与 design 问题行；只补真正缺的设计/风险内容）`
    : 'design 待补相关性/依据/维度作答与 requirements 测试绑定（micro 已自动回填 title/input/成功标准/scope 与 design 问题行；只补真正缺的设计/风险内容）'
  lines.push('   ▸ 拟升档位：v3（轻量道文档协议；升档不可逆——mode 已删、ledger 4→3、v3 骨架已补）')
  lines.push(`   ▸ 升档后新增工作量：${gapText}；用户确认（flow approve --user-confirmed）；验收选择（flow done --acceptance <self|agent|skip>）`)
  lines.push(executed > 0
    ? `   ▸ 可复用证据：micro_anchor 已自动回填（title/input/成功标准 ${critN} 条/scope ${scopeN} 项）；已有验证证据 ${executed} 项成功执行 → 五条件满足时复用不重跑（交付未变不因流程切换重跑）`
    : `   ▸ 可复用证据：micro_anchor 已自动回填（title/input/成功标准 ${critN} 条/scope ${scopeN} 项）；前置升档未执行验证 → 批准后按统一验证计划执行一次`)
  const userConfirm = findings.filter((f) => f.decision === 'user-confirm')
  let decisionNo = 1
  lines.push('   ▸ 用户需要决定的事项：')
  lines.push(`      ${decisionNo++}. 是否同意升档：同意→按恢复路径批准；拒绝→sillyspec flow reject --change ${change} --reason "<理由>" 后停止（不自动归档、不伪造同意）`)
  if (userConfirm.length > 0) {
    lines.push(`      ${decisionNo++}. 语义歧义需你判断：${userConfirm.map((f) => `${f.rule}（${(f.files || []).slice(0, 2).join('、')}）`).join('；')}——对照上方增删证据判断等价/更严格/真实弱化`)
  }
  lines.push(`      ${decisionNo++}. 验收方式：self（用户自验）/ agent（agent 冒烟附证据）/ skip（留痕跳过）`)
  lines.push('   ▸ 恢复路径（按序，复制即用）：')
  lines.push(`      ① sillyspec flow verify-drafts --change ${change}（自查并补齐 design/requirements 待填项）`)
  lines.push(`      ② sillyspec flow approve --change ${change} --user-confirmed（用户确认升档与规格）`)
  lines.push(`      ③ sillyspec flow done --change ${change} --acceptance <self|agent|skip>`)
  lines.push('   ℹ️ 已保留：micro 原输入/范围/任务（micro_anchor 与 tasks.md 原样）；--scope 已自动转为 design「文件变更清单」（重试原命令无需改动）；--verify 原验证项继续可用')
  return lines
}
