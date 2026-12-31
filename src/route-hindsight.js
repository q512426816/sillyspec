/**
 * route-hindsight.js — 轻量道「疑似该走预段未走」事后闭环（2026-09-28-unclear-req-to-brainstorm FR-02）。
 *
 * 三层分工中的后门层：前门盘问（flow.js 渲染）管入口弱信号，本模块管收口事后指标——
 * flow done 收口时计算过程形态指标，任一超阈即标记落库，下次 flow start 点名提示
 * （「疑似」非定罪、可无视），形成 per-repo 自校准回路。
 *
 * D-003 禁区（rejected 决策，逐字遵守）：全部指标为封闭面——行级 diff 比例与记录计数，
 * 零关键词/词表语义判定。需求清不清晰的判定归 agent，机器只产过程形态信号（D-005 弱信号）。
 *
 * 数据面（均 .runtime 下，跨平台 join + 原子写）：
 *   - 首版快照 route-hindsight-baseline-<change>.json：start/adopt 机器稿首次落盘后由
 *     flow.js 调 snapshotBaseline 存 design.md/tasks.md 全文副本；首写者胜（幂等，R-04：
 *     快照锚定起草时点，重入不覆盖）。
 *   - 标记文件 route-hindsight.json：per-repo 单条，每次标记整文件覆盖——提示语义即
 *     「上个轻量变更」。
 *
 * 指标口径（判定三元组 + 观测一路）：
 *   designRewriteRatio（判定 >0.5）/ tasksRewriteRatio（仅观测，判定已退役
 *     2026-11-08-hindsight-tasks-ratio-retire——种子=v3 成功标准转写，横幅明文要求改写，
 *     正常与不清不可分离）：终稿 vs 首版快照的行级改写比——复用
 *     flow-draft.computeEditRatio 同款 LCS 口径（改写行/首版行数，纯增行不计入；CRLF/LF
 *     归一后比对）。diff 面先做结构归一：剔 frontmatter 块、HTML 注释标记行（<!--）、空行
 *     ——惰性脚手架行（机器稿里约占半数）会把真实换血稀释到阈值以下（实测整写机器段仅得
 *     0.175-0.275，0.5 阈值永不可达=闭环失效面）；归一是纯结构过滤零语义判定（D-003）。
 *     tasks 面另做勾选框状态归一（normalizeTaskCheckbox：[x]/[X]→[ ]——v2 镜像任务行
 *     翻格是进度簿记非内容改写，2026-10-05-hindsight-checkbox-noise 修复前全勾即 N/(N+1)
 *     恒超阈）；design 面不归一。无快照（旧变更/起草失败）= 0（零信号，不是「实测 0% 改写」）。
 *   blindDims：收口评审 review.json 的 dimensionNotes 中值为 'finding' 的维数——枚举值
 *     计数（评审员已按任务书 schema 判定的结构化面），非机器语义判定；无 review.json
 *     （评审豁免）= 0。
 *   testFailures：.runtime/verify-runs/<ts>/test-result.json 记录面中 change 归属本变更且
 *     status='failed' 的实测失败次数——每次失败收口尝试各落一条（writeRunResult 既有面）。
 *     flow-state substeps 无失败计数面（执行期裁决 D-006：数据源从卡面所述「flow-state
 *     substeps」改读同为既有记录面的 verify-runs 时间线，封闭面语义不变）。
 */
import { existsSync, readFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, basename, dirname } from 'node:path'
import yaml from 'js-yaml'
import { writeAtomicSync } from './fs-atomic.js'
import { computeEditRatio } from './flow-draft.js'
import { runtimeStatePath } from './runtime-paths.js'
import { splitUnifiedDiffByFile } from './diff-split.js'
import { PRIMITIVE_RE, IRREVERSIBLE_DDL_RE, ENTRY_RE, MICRO_CONTRACT_RE, MICRO_PERMISSION_RE, IRREVERSIBLE_PATH_RE } from './risk-signals.js'

/** 超阈判定常量（可调；口径：比例路为严格大于——恰等于阈值不算超，保守防误标 R-01；
 * 计数两路为大于等于——2 维/2 次即系统性信号）。
 * tasksRewriteRatio 判定退役（2026-11-08-hindsight-tasks-ratio-retire）：种子自
 * 2026-10-07-thin-tasks-v3 起为成功标准逐条转写（验收句≠实现步骤，文体必然不同），
 * 且 flow start 横幅明文要求「机器种子按真实实现路径改写、增删改随意」——正常改写与
 * 需求不清的改写不可区分（0.875/0.8 两连误标实证），阈值无分离度。计算面保留为观测
 * （computeHindsightMetrics 照算照返回），未来有证据可重定口径后再恢复判定。 */
export const HINDSIGHT_THRESHOLDS = {
  designRewriteRatio: 0.5, // design 机器稿改写比 > 0.5（50% 首版行被改写）
  blindDims: 2,            // 评审盲维命中（dimensionNotes='finding'）≥ 2 维
  testFailures: 2,         // 收口实测失败记录 ≥ 2 次
}

const BASELINE_PREFIX = 'route-hindsight-baseline-'
const MARK_FILE = 'route-hindsight.json'

/** thin-but-micro-shaped 事后信号 reason 标识（2026-12-29-minimum-sufficient-routing D-003@v2）。
 * 标记 reasons 数组里含本标识的为 micro 类（不阻断），其余 reason 属 brainstorm 类（同意门 exit 2 既有行为）。 */
export const ROUTING_HINDSIGHT_REASON = 'thin-but-micro-shaped'

/** 与 flow-micro.js 同源的测试路径判定（源模块 isTestPath 未导出，此处复用同正则——单源口径）。 */
const RT_TEST_PATH_RE = /(^|\/)(tests?|__tests__)\//i
const RT_TEST_FILE_RE = /\.(test|spec)\.[A-Za-z0-9]+$/
function isTestLikePath(f) {
  return RT_TEST_PATH_RE.test(String(f)) || RT_TEST_FILE_RE.test(String(f))
}

/** 标记是否含 brainstorm 类 reasons（除 thin-but-micro-shaped 外的任何 reason；无 reasons 视为 brainstorm 类保旧行为）。 */
export function hindsightMarkHasBrainstormReason(mark) {
  if (!mark || typeof mark !== 'object') return false
  if (!Array.isArray(mark.reasons) || mark.reasons.length === 0) return true
  return mark.reasons.some((r) => r !== ROUTING_HINDSIGHT_REASON)
}

/** CRLF/LF 归一（Windows/Linux/macOS 换行兼容——未归一的行比对会把换行差异计成改写）。 */
function norm(text) {
  return String(text || '').replace(/\r\n/g, '\n')
}

/** diff 面结构归一：剔 frontmatter 块、HTML 注释标记行（<!-- 机器段/槽标记）、空行、
 *  引导行（> 起头——v2 纯 markdown 起草的头注指引是惰性脚手架，与 v1 由 MACHINE-DRAFT
 *  段剔除覆盖同职责；不剔会把改写比稀释到阈下，2026-10-04-thin-docs-v2 实证）——
 *  只留正文行（惰性脚手架行不稀释改写比；纯结构过滤，零语义判定）。 */
function contentSurface(text) {
  const lines = norm(text).split('\n')
  const out = []
  let fmOpen = false, fmDone = false
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (!fmDone) {
      if (i === 0 && l === '---') { fmOpen = true; continue }
      if (fmOpen) { if (l === '---') { fmOpen = false; fmDone = true } continue }
      fmDone = true // 首行非 ---：无 frontmatter 的裸文本，全行入面
    }
    if (l.startsWith('<!--')) continue
    if (l.startsWith('>')) continue
    if (l.trim() === '') continue
    out.push(l)
  }
  return out.join('\n')
}

/** tasks 勾选框状态归一：行首 `- [x]`/`- [X]`/`- [ ]` → `- [ ]`（仅 tasks 比对面消费——
 *  v2 镜像任务行翻格（勾选）是进度簿记不是内容改写，2026-10-05 四变更实测全勾即 N/(N+1)
 *  恒超 0.6 阈误标「疑似该走预段」；纯结构 token 替换，D-003 封闭面零语义判定）。 */
function normalizeTaskCheckbox(text) {
  return norm(text).replace(/^(\s*[-*]\s+)\[[ xX]\]/gm, '$1[ ]')
}

function readTextSafe(p) {
  try { return readFileSync(p, 'utf8') } catch { return null }
}

function round4(x) {
  return Math.round(x * 10000) / 10000
}

function num(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/**
 * 首版快照：机器稿起草时点（start 的 draftAll / adopt·resume 的 redraftMissingArtifacts
 * 首次落盘后）由 flow.js 调用。首写者胜——已存在不覆盖（重入/续跑取到的都是首版，R-04）。
 * 缺件（起草失败的文件）存 null，指标面按零信号处理。
 * @returns {{ captured: boolean, path?: string, reason?: string }}
 */
export function snapshotBaseline({ specBase, change, changeDir }) {
  try {
    const runtimeRoot = join(specBase, '.runtime')
    const p = runtimeStatePath(runtimeRoot, `${BASELINE_PREFIX}${change}.json`)
    if (existsSync(p)) return { captured: false, reason: 'already-exists（首写者胜）' }
    const payload = {
      schemaVersion: 1,
      change,
      capturedAt: new Date().toISOString(),
      design: readTextSafe(join(changeDir, 'design.md')),
      tasks: readTextSafe(join(changeDir, 'tasks.md')),
    }
    mkdirSync(runtimeRoot, { recursive: true })
    writeAtomicSync(p, JSON.stringify(payload, null, 2) + '\n')
    return { captured: true, path: p }
  } catch (e) {
    return { captured: false, reason: (e && e.message) || String(e) }
  }
}

/**
 * 基线文件 sha256（2026-09-28-sentinel-waiver-hardening：flow-state 锚定用——start/adopt 快照
 * 时点记哈希，哨兵消费时校验，防 .runtime 明文基线被事后改写伪装镜像）。缺文件 → null。
 */
export function baselineSha256({ specBase, change }) {
  try {
    const p = runtimeStatePath(join(specBase, '.runtime'), `${BASELINE_PREFIX}${change}.json`)
    if (!existsSync(p)) return null
    return createHash('sha256').update(readTextSafe(p)).digest('hex')
  } catch {
    return null
  }
}

/**
 * 机器稿基线读取面退役（2026-10-07-thin-tasks-v3）：哨兵镜像豁免与收口代勾下线后，
 * readBaselineTasks/readBaselineTasksVerified（哨兵侧判别源）零消费删除——基线快照本体
 * （snapshotBaseline/baselineSha256）保留，供 hindsight 改写比指标（computeHindsightMetrics
 * 直读快照 JSON）与 flow-state 锚定。
 */

/**
 * 收口指标计算（封闭面：只读文件与既有记录，无语义判定）。
 * @param {{ changeDir: string, reviewJson: object|null, flowState: object|null }} p
 *   changeDir 布局=<specBase>/changes/<change>（specBase 与 change 名据此派生）；
 *   reviewJson=flow done 评审子步已校验的 review.json 解析对象（豁免时 null）；
 *   flowState=flow-state 对象（仅随 raw 记录，不参与判定）。
 * @returns {{ designRewriteRatio: number, tasksRewriteRatio: number, blindDims: number, testFailures: number, raw: object }}
 */
export function computeHindsightMetrics({ changeDir, reviewJson, flowState }) {
  const raw = { baselinePresent: false }
  const change = basename(changeDir)
  const specBase = dirname(dirname(changeDir))

  // ① 首版快照 → 终稿行级改写比
  let designRewriteRatio = 0
  let tasksRewriteRatio = 0
  const baselineRaw = readTextSafe(runtimeStatePath(join(specBase, '.runtime'), `${BASELINE_PREFIX}${change}.json`))
  let baseline = null
  if (baselineRaw != null) { try { const j = JSON.parse(baselineRaw); baseline = j && typeof j === 'object' ? j : null } catch { baseline = null } }
  if (baseline) {
    raw.baselinePresent = true
    const pairs = [['design', 'designRewriteRatio'], ['tasks', 'tasksRewriteRatio']]
    for (const [key, outKey] of pairs) {
      // tasks 面比对前先勾选框归一（翻格=簿记非改写）；design 面不归一（无此形态，保原口径）
      const pre = key === 'tasks' ? normalizeTaskCheckbox : (t) => t
      const first = typeof baseline[key] === 'string' ? contentSurface(pre(baseline[key])) : null
      const finalText = readTextSafe(join(changeDir, `${key}.md`))
      if (first && finalText != null) {
        const surface = contentSurface(pre(finalText))
        const ratio = round4(computeEditRatio(first, surface))
        if (outKey === 'designRewriteRatio') designRewriteRatio = ratio
        else tasksRewriteRatio = ratio
        raw[`${key}BaselineLines`] = first.split('\n').length
        raw[`${key}FinalLines`] = surface.split('\n').length
      }
    }
  }

  // ② 评审盲维命中：dimensionNotes 枚举值计数（'finding'——评审员结构化判定面）
  let blindDims = 0
  const dims = reviewJson && typeof reviewJson === 'object' && reviewJson.dimensionNotes
    && typeof reviewJson.dimensionNotes === 'object' && !Array.isArray(reviewJson.dimensionNotes)
    ? reviewJson.dimensionNotes : null
  if (dims) {
    for (const v of Object.values(dims)) if (v === 'finding') blindDims++
    raw.dimensionNotesKeys = Object.keys(dims).length
  }

  // ③ 实测失败次数：verify-runs 记录面按 change 归属计数（status='failed' 枚举）
  let testFailures = 0
  const runsDir = join(specBase, '.runtime', 'verify-runs')
  try {
    for (const e of readdirSync(runsDir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue
      const tr = readTextSafe(join(runsDir, e.name, 'test-result.json'))
      if (tr == null) continue
      try {
        const j = JSON.parse(tr)
        if (j && typeof j === 'object' && j.change === change && j.status === 'failed') testFailures++
      } catch { /* 损坏记录不计 */ }
    }
  } catch { /* 无 verify-runs 目录 = 0 */ }
  raw.failedRunCount = testFailures

  // flowState 仅随 raw 留档（不参与判定——判定面恒为上方三个封闭面）
  raw.flowTier = flowState && flowState.tier ? String(flowState.tier) : null
  raw.adopted = Boolean(flowState && flowState.adopted_from)

  return { designRewriteRatio, tasksRewriteRatio, blindDims, testFailures, raw }
}

/**
 * 超阈判定＋标记落库（.sillyspec/.runtime/route-hindsight.json，per-repo 单条整文件覆盖）。
 * @param {{ cwd: string, specBase: string, change: string, metrics: object }} p
 * @returns {{ marked: boolean, reasons: string[] }}
 */
export function markHindsight({ cwd, specBase, change, metrics }) {
  const base = specBase || join(cwd || '.', '.sillyspec')
  const m = metrics || {}
  const reasons = []
  if (num(m.designRewriteRatio) > HINDSIGHT_THRESHOLDS.designRewriteRatio) {
    reasons.push(`design 机器稿改写比 ${num(m.designRewriteRatio)} > ${HINDSIGHT_THRESHOLDS.designRewriteRatio}`)
  }
  // tasksRewriteRatio 判定退役（2026-11-08-hindsight-tasks-ratio-retire）——metrics 字段
  // 仍随标记文件落盘（观测面，向后兼容读取），不再参与判定与 reasons。
  if (num(m.blindDims) >= HINDSIGHT_THRESHOLDS.blindDims) {
    reasons.push(`评审盲维命中 ${num(m.blindDims)} 维 ≥ ${HINDSIGHT_THRESHOLDS.blindDims}`)
  }
  if (num(m.testFailures) >= HINDSIGHT_THRESHOLDS.testFailures) {
    reasons.push(`实测失败 ${num(m.testFailures)} 次 ≥ ${HINDSIGHT_THRESHOLDS.testFailures}`)
  }
  if (reasons.length === 0) return { marked: false, reasons: [] }
  const runtimeRoot = join(base, '.runtime')
  mkdirSync(runtimeRoot, { recursive: true })
  // 同一变更双信号合并（2026-12-29-minimum-sufficient-routing task-03 写入规则③）：既有标记属同一变更时
  // reasons 合并数组（保留 micro 事后信号与既有提醒时间），不覆盖丢弃
  const markPath = join(runtimeRoot, MARK_FILE)
  let prev = null
  try {
    const raw = readTextSafe(markPath)
    if (raw) { const j = JSON.parse(raw); if (j && typeof j === 'object' && j.change === change) prev = j }
  } catch { prev = null }
  const mergedReasons = prev && Array.isArray(prev.reasons)
    ? [...new Set([...reasons, ...prev.reasons])]
    : reasons
  const payload = {
    change,
    marked_at: new Date().toISOString(),
    metrics: {
      designRewriteRatio: num(m.designRewriteRatio),
      tasksRewriteRatio: num(m.tasksRewriteRatio),
      blindDims: num(m.blindDims),
      testFailures: num(m.testFailures),
    },
    reasons: mergedReasons,
  }
  if (prev && prev.reminded_at) payload.reminded_at = prev.reminded_at
  writeAtomicSync(markPath, JSON.stringify(payload, null, 2) + '\n')
  return { marked: true, reasons: mergedReasons }
}

/**
 * 下次 flow start 的点名提示读取。无文件/无标记/损坏 → null（新装零影响——无 hindsight
 * 文件的仓 flow start 输出与现状完全一致）。
 * @returns { string | null }
 */
export function readHindsightHint({ specBase }) {
  try {
    const raw = readFileSync(join(specBase, '.runtime', MARK_FILE), 'utf8')
    const j = JSON.parse(raw)
    if (!j || typeof j !== 'object' || !j.change) return null
    // 仅 micro 类标记不属「该走预段未走」——走专用一次性提醒通道（consumeRoutingHindsightReminder）
    if (Array.isArray(j.reasons) && j.reasons.length > 0 && j.reasons.every((r) => r === ROUTING_HINDSIGHT_REASON)) return null
    const m = j.metrics || {}
    const pct = (v) => (Number.isFinite(Number(v)) ? `${Math.round(Number(v) * 100)}%` : '?')
    const why = Array.isArray(j.reasons) && j.reasons.length > 0
      ? j.reasons.map((r) => (r === ROUTING_HINDSIGHT_REASON ? '交付呈 micro 形态且未记录选道依据（事后信号）' : r)).join('；')
      : '过程形态超阈'
    return `🕰️ route-hindsight：上个轻量变更「${j.change}」疑似该走头脑风暴预段未走（${why}；形态计数——design 改写比 ${pct(m.designRewriteRatio)}、tasks 改写率 ${pct(m.tasksRewriteRatio)}、评审盲维命中 ${m.blindDims ?? '?'}、实测失败 ${m.testFailures ?? '?'} 次）。「疑似」是过程形态信号非定罪——本次需求确实已含决策可无视；若拿不准，先 run brainstorm --change <名> 再回来收编。`
  } catch {
    return null
  }
}

/**
 * 标记结构化读取（2026-10-14-prestage-consent-gate）：同意门需要 change/reasons 组文案，
 * 提示行渲染（resume 路径）仍走 readHindsightHint。无文件/损坏 → null（读不到=无门）。
 * @returns {{ change: string, marked_at?: string, metrics?: object, reasons?: string[] } | null}
 */
export function readHindsightMark({ specBase }) {
  try {
    const raw = readFileSync(join(specBase, '.runtime', MARK_FILE), 'utf8')
    const j = JSON.parse(raw)
    if (!j || typeof j !== 'object' || !j.change) return null
    return j
  } catch {
    return null
  }
}

/**
 * 事后信号判定（纯函数，2026-12-29-minimum-sufficient-routing D-003@v2 / FR-04）：八条件全成立才匹配。
 *   1. mode: micro 不在场 且 routing.selected === 'thin' 且无 escalated_to: thick
 *   2. escalated_from_micro 为空
 *   3. routing.decided_by === 'auto'
 *   4. 当前仓 routing 配置 auto（调用方按 fail-soft 解析后传入，缺省 auto）
 *   5. patch 可用且冻结面可解析（否则 fail-open 不标）
 *   6. routing 块在场（旧协议产物不标）
 *   7. routing.basis 为空
 *   8. 冻结 diff 呈 micro 形态：非测试代码文件 ≤2 且非测试文件 +/- 行 ≤80 且 micro 收窄信号集全不命中
 * 判定全部确定性；只产信号不阻断（不 exit 2）。
 */
export function evaluateRoutingHindsight({ flowState = null, routingMode = 'auto', patchText = '', frozenFiles = null } = {}) {
  const miss = (condition) => ({ match: false, condition })
  const st = flowState && typeof flowState === 'object' ? flowState : null
  if (!st) return miss(6)
  const routing = st.routing && typeof st.routing === 'object' ? st.routing : null
  if (!routing) return miss(6)
  if (st.mode === 'micro') return miss(1)
  if (routing.selected !== 'thin') return miss(1)
  if (st.escalated_to === 'thick') return miss(1)
  if (st.escalated_from_micro) return miss(2)
  if (routing.decided_by !== 'auto') return miss(3)
  if (String(routingMode || 'auto') !== 'auto') return miss(4)
  if (routing.basis != null && String(routing.basis).trim() !== '') return miss(7)
  const text = String(patchText || '')
  if (!text.trim() || !text.includes('diff --git ')) return miss(5)
  const split = splitUnifiedDiffByFile(text, { knownPaths: Array.isArray(frozenFiles) ? frozenFiles : null })
  if (!split || typeof split.get !== 'function' || split.size === 0) return miss(5)
  const face = Array.isArray(frozenFiles) && frozenFiles.length > 0 ? frozenFiles : [...split.keys()]
  const nonTest = face.filter((f) => !isTestLikePath(f))
  if (nonTest.length === 0) return miss(5)
  if (nonTest.some((f) => !split.has(f))) return miss(5)
  if (nonTest.length > 2) return { match: false, condition: 8 }
  let lines = 0
  const changed = []
  for (const f of nonTest) {
    const seg = split.get(f) || ''
    for (const line of seg.split('\n')) {
      if (/^\+\+\+|^---/.test(line)) continue
      if (line[0] === '+' || line[0] === '-') { lines++; changed.push(line.slice(1)) }
    }
  }
  if (lines > 80) return { match: false, condition: 8 }
  const contentText = changed.join('\n')
  const contentSignals = [PRIMITIVE_RE, IRREVERSIBLE_DDL_RE, ENTRY_RE, MICRO_CONTRACT_RE, MICRO_PERMISSION_RE]
  if (contentSignals.some((re) => re.test(contentText))) return { match: false, condition: 8 }
  if (face.some((f) => IRREVERSIBLE_PATH_RE.test(String(f)))) return { match: false, condition: 8 }
  return { match: true, condition: null, detail: { nonTestFiles: nonTest.length, lines } }
}

/**
 * 乐观并发写（D-011@v1）：rawBefore 为上次读到的原文（文件不存在为 null）；写前重读比对，
 * 槽位被并行会话改写（rawNow !== rawBefore）则放弃本次写返回 false（不覆盖新写入的标记）。
 */
export function rewriteHindsightMarkIfUnchanged({ markPath, rawBefore, next }) {
  try {
    const rawNow = existsSync(markPath) ? readTextSafe(markPath) : null
    if (rawNow !== rawBefore) return false
    mkdirSync(dirname(markPath), { recursive: true })
    writeAtomicSync(markPath, JSON.stringify(next, null, 2) + '\n')
    return true
  } catch {
    return false
  }
}

/**
 * 事后信号留痕（2026-12-29-minimum-sufficient-routing task-03）：八条件成立 → 写 route-hindsight.json
 * 标记 reasons 含 thin-but-micro-shaped。写入规则（单槽 latest-wins 保护）：
 *   ① pending brainstorm 类标记（他变更）在场 → 跳过写入（保同意门优先，R-12 损失已登记）；
 *   ② 空槽或 micro 类槽 → 正常写；
 *   ③ 同一变更已有标记（双信号）→ reasons 合并数组。
 * 写前重读比对乐观并发（D-011@v1）。只留痕不阻断。
 */
export function markRoutingHindsight({ cwd = null, specBase = null, change, routingMode = 'auto', flowState = null, patchText = undefined, frozenFiles = undefined } = {}) {
  try {
    const base = specBase || join(cwd || '.', '.sillyspec')
    const changeDir = join(base, 'changes', change)
    let st = flowState
    if (!st) {
      try { st = yaml.load(readFileSync(join(changeDir, 'flow-state.yaml'), 'utf8')) || null } catch { st = null }
    }
    let pt = patchText
    if (pt === undefined) { try { pt = readFileSync(join(changeDir, 'change.patch'), 'utf8') } catch { pt = '' } }
    let ff = frozenFiles
    if (ff === undefined) {
      try {
        const meta = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8'))
        ff = Array.isArray(meta.files) ? meta.files : null
      } catch { ff = null }
    }
    const ev = evaluateRoutingHindsight({ flowState: st, routingMode, patchText: pt, frozenFiles: ff })
    if (!ev.match) return { marked: false, event: ev }
    const runtimeRoot = join(base, '.runtime')
    const markPath = join(runtimeRoot, MARK_FILE)
    const rawBefore = existsSync(markPath) ? readTextSafe(markPath) : null
    let existing = null
    if (rawBefore) {
      try { const j = JSON.parse(rawBefore); if (j && typeof j === 'object' && j.change) existing = j } catch { existing = null }
    }
    if (existing && existing.change !== change && hindsightMarkHasBrainstormReason(existing)) {
      return { marked: false, skipped: 'pending-brainstorm', existingChange: existing.change }
    }
    let next
    if (existing && existing.change === change) {
      const prevReasons = Array.isArray(existing.reasons) ? existing.reasons : []
      next = {
        ...existing,
        reasons: [...new Set([...prevReasons, ROUTING_HINDSIGHT_REASON])],
        marked_at: existing.marked_at || new Date().toISOString(),
      }
    } else {
      next = {
        change,
        marked_at: new Date().toISOString(),
        metrics: {},
        reasons: [ROUTING_HINDSIGHT_REASON],
      }
    }
    const ok = rewriteHindsightMarkIfUnchanged({ markPath, rawBefore, next })
    if (!ok) return { marked: false, skipped: 'slot-changed' }
    return { marked: true, reasons: next.reasons, merged: Boolean(existing && existing.change === change) }
  } catch (e) {
    return { marked: false, error: (e && e.message) || String(e) }
  }
}

/**
 * 下一次 flow start 一次性提醒（仅 micro 类标记；混合标记走同意门 brainstorm 类优先）。
 * 返回提醒行（未提醒过时）并写 reminded_at（乐观并发：消费间隙槽位被改写则放弃本次更新、
 * 保新标记，下次 flow start 重新提醒）。无提醒需要 → null。
 */
export function consumeRoutingHindsightReminder({ specBase } = {}) {
  try {
    const markPath = join(specBase, '.runtime', MARK_FILE)
    const rawBefore = existsSync(markPath) ? readTextSafe(markPath) : null
    if (rawBefore == null) return null
    let mark = null
    try { mark = JSON.parse(rawBefore) } catch { return null }
    if (!mark || typeof mark !== 'object' || !Array.isArray(mark.reasons)) return null
    const hasMicro = mark.reasons.includes(ROUTING_HINDSIGHT_REASON)
    const hasBrainstorm = mark.reasons.some((r) => r !== ROUTING_HINDSIGHT_REASON)
    if (!hasMicro || hasBrainstorm) return null
    if (mark.reminded_at) return null
    const line = `ℹ️ 事后信号：变更「${mark.change || '?'}」自动选了 thin 但交付呈 micro 形态且未记录选道依据——如本次需求满足 micro 准入请优先 --micro`
    const next = { ...mark, reminded_at: new Date().toISOString() }
    rewriteHindsightMarkIfUnchanged({ markPath, rawBefore, next })
    return line
  } catch {
    return null
  }
}

/**
 * 消费标记（声明放行 --no-prestage / adopt 头脑风暴收编时由 flow.js 调用）：删除标记文件。
 * 一次性反馈语义——声明只豁免下一次 start，不豁免之后所有（之后再被标记会重新落盘重新拦）。
 * @returns {boolean} 是否真删（无标记/删除失败 = false，幂等零副作用）
 */
export function clearHindsightMark({ specBase }) {
  try {
    const p = join(specBase, '.runtime', MARK_FILE)
    if (!existsSync(p)) return false
    rmSync(p)
    return true
  } catch {
    return false
  }
}

export default { HINDSIGHT_THRESHOLDS, ROUTING_HINDSIGHT_REASON, snapshotBaseline, computeHindsightMetrics, markHindsight, readHindsightHint, readHindsightMark, clearHindsightMark, evaluateRoutingHindsight, markRoutingHindsight, consumeRoutingHindsightReminder, rewriteHindsightMarkIfUnchanged }
