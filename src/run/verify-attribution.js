/**
 * verify-attribution.js — 验证失败的客观归属分类（P0-4 / 2026-12-30-verify-input-isolation-attribution）。
 *
 * 背景（原案例 2026-12-30-rewrite-agents-instruction-template）：共享主仓门禁失败时，旧实现
 * 仅有 triageLintOwnership 的「失败路径 × 本变更文件集零交集 → 放行」路径猜测；失败输出
 * 形态不认识时 failureFiles 为空 → unattributable 硬拦；agent 为解阻修改他侧白名单/模块表，
 * 把别的变更问题纳入自身交付。本模块把归属判定收敛为「客观对照证据」：
 *   - 提取结构化失败签名（lint 失败行/测试失败用例名），供基线对照与隔离输入做集合差分；
 *   - classifyVerifyFailure 按固定规则输出 A–F（A 本变更 / B 基线存量 / C 他侧并行 /
 *     D 环境依赖 / E 输入漂移 / F 未决），仅 passed/B/C 允许放行，A 与 D/E/F 阻断；
 *   - 不允许「仅凭文件路径/scope/变更声明」自动放行：B 必须有基线-only 对照失败签名集合
 *     覆盖且无新增；C 必须有 revert-own 对照（去掉本变更后失败仍存在）证据——隔离分支同用
 *     revert-own 隔离对照且要求 subject 全部失败签名为可定位签名（非仅用例名的 test: 签名）；
 *     证据不足一律保持阻断（A/F）。2026-12-30-verify-snapshot-semantics-v2 起隔离分支亦启用
 *     revertOwn 入参；禁止依据失败文件位置/归属面判 C（失败位置 ≠ 失败原因）。
 *   - own 面守卫（2026-12-31-verify-own-test-attribution-guard）：kind=test 签名尽力定位到测试文件
 *     （`located`，签名本体格式不变），subject 失败用例属本变更 own 面测试文件 → 不得判 B/C（基线同名失败 /
 *     revert-own 覆盖均不豁免——本变更验收测试未通过 = 交付未达成），改判 A；基线对照混入 own 测试且不可定位 → F。
 * 纯 ESM、无新依赖；全程纯函数 + 小文件落盘，异常 fail-closed 归 F。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'

/** 归属结论代码与人类可读标签（渲染/测试共用单一源）。 */
export const ATTRIBUTION_LABELS = Object.freeze({
  passed: '验证通过',
  A: 'A 本变更引入',
  B: 'B 基线存量',
  C: 'C 他侧并行变更',
  D: 'D 环境/依赖异常',
  E: 'E 验证期间输入漂移',
  F: 'F 证据不足（未决）',
})

/** 允许放行的结论集合（A 与 D/E/F 一律阻断）。 */
export const ALLOWED_VERDICTS = Object.freeze(['passed', 'B', 'C'])

const ANSI_RE = /\x1b\[[0-9;]*m/g
const LINT_EXT_RE = '(?:js|mjs|cjs|ts|tsx|jsx|vue|svelte|py|pyw|go|rs|java|kt|kts|rb|php|cs|c|h|cpp|cc|hpp|swift|scala|css|scss)'
const FILE_TOKEN_RE = new RegExp(`((?:[A-Za-z]:[\\\\/])?[A-Za-z0-9_@./\\\\-]+\\.${LINT_EXT_RE})(?::\\d+(?::\\d+)*)?`, 'g')

function normPath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '')
}

/** 绝对路径剥仓根前缀（subject 在快照根 / 对照在基线根 → 两侧还原成仓相对路径才可比较）。 */
function relToCwd(p, cwd) {
  let out = normPath(p)
  if (!cwd) return out
  const base = normPath(cwd).replace(/\/+$/, '')
  if (process.platform === 'win32') {
    if (out.toLowerCase().startsWith((base + '/').toLowerCase())) out = out.slice(base.length + 1)
  } else if (out.startsWith(base + '/')) out = out.slice(base.length + 1)
  return out
}

function normLine(line) {
  return String(line || '').replace(ANSI_RE, '').replace(/\r/g, '').replace(/\s+/g, ' ').trim()
}

/** 从一行 lint 输出提取 {file, signature}；无路径行返回 null。 */
function lintLineSignature(line, cwd) {
  const clean = normLine(line)
  if (!clean) return null
  FILE_TOKEN_RE.lastIndex = 0
  let m
  while ((m = FILE_TOKEN_RE.exec(clean)) !== null) {
    const rawPath = m[1]
    const rel = relToCwd(rawPath, cwd)
    if (!rel) continue
    // 去掉路径本体后的行文本作为消息体（剥离行号/标点），保持两侧消息可比。
    // 2026-12-30-closeout-evidence-head-drift-immunity FR-03：tsc 形态 `file(line,col): error TSxxxx: msg`
    // 的位置前缀 `(line,col)` 一并剥除——主仓 subject 与 revert-own 对照快照的他侧文件行号可能因
    // 并行脏改错位，位置不是因果证据；消息体（错误码 + 文本）才是可比签名。
    const withoutPath = clean.slice(0, m.index) + clean.slice(m.index + m[0].length)
    const msg = normLine(withoutPath.replace(/^\(\d+(?:,\d+)*\)\s*/, '').replace(/^[-*>\s:：|]+/, '').replace(/[:：,，;；]+$/, ''))
    return { file: rel, signature: msg ? `${rel} :: ${msg}` : rel }
  }
  return null
}

/** 规范化单条测试失败用例名（剥尾部耗时/括号噪声）。 */
function testCaseSignature(rawName) {
  let name = normLine(rawName)
  name = name.replace(/\s*\(\d+(?:\.\d+)?\s*ms\)\s*$/, '').trim()
  if (!name) return null
  return `test:${name}`
}

// ── kind=test 文件上下文追踪与汇总噪声过滤（2026-12-31-verify-own-test-attribution-guard）──
// 背景：`✖ (.+)` 把 node spec reporter 汇总行 `✖ failing tests:` 抽成噪声签名；`test:<用例名>` 无文件维度，
// 归属守卫无法分辨失败用例属本变更 own 面测试还是他侧/存量测试。签名本体格式不变（兼容既有证据/缓存），
// 仅增量返回 `located: [{signature, file}]`（file 为仓相对 POSIX 路径；无上下文行时 null，不猜）。
const TEST_FILE_LIKE_RE = /(^|\/)(?:test|tests|__tests__|spec)(\/|$)|\.(?:test|spec)\.[cm]?[jt]sx?$|_test\.(?:go|py|rb)$/i
const TEST_SUMMARY_NOISE_RES = [
  /^(?:failing|passing|flaky|cancelled|skipped|todo)\s+tests?:?\s*$/i,
  /^(?:tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\s+[\d.]+\s*(?:ms)?$/i,
]
function looksLikeTestFile(s) {
  const p = normPath(s)
  return !!p && !/\s/.test(p) && TEST_FILE_LIKE_RE.test(p)
}
function isTestSummaryNoise(name) {
  const n = normLine(name)
  return TEST_SUMMARY_NOISE_RES.some((re) => re.test(n))
}

/**
 * 抽取结构化失败签名（纯函数）。exitCode === 0 → 空签名且 parseable=true；
 * 非零但无可解析签名 → parseable=false（调用方按 F 未决，不得猜测放行）。
 * kind=test 额外返回 `located`（签名 → 测试文件的尽力定位；lint/generic 契约不变不带该字段）。
 * @param {{ kind?: 'lint'|'test'|'generic', output?: string, exitCode?: number|null, cwd?: string|null }} opts
 * @returns {{ signatures: string[], parseable: boolean, located?: Array<{signature:string, file:string|null}> }}
 */
export function extractFailureSignatures({ kind = 'generic', output = '', exitCode = null, cwd = null } = {}) {
  const text = String(output || '')
  if (exitCode === 0) return kind === 'test' ? { signatures: [], parseable: true, located: [] } : { signatures: [], parseable: true }
  const seen = new Set()
  const push = (s) => { if (s && !seen.has(s)) seen.add(s) }
  const lines = text.split('\n')
  if (kind === 'lint') {
    for (const line of lines) {
      const hit = lintLineSignature(line, cwd)
      if (hit) push(hit.signature)
    }
    return { signatures: [...seen], parseable: seen.size > 0 }
  }
  if (kind === 'test') {
    const located = []
    const locatedSeen = new Set()
    let currentFile = null // 当前文件上下文（TAP 顶层 Subtest / spec `test at` / 裸文件行 / jest FAIL 头）
    const locate = (sig, file) => {
      if (!sig) return
      const key = `${file || ''}\0${sig}`
      if (locatedSeen.has(key)) return
      locatedSeen.add(key)
      located.push({ signature: sig, ...(file ? { file } : { file: null }) })
    }
    for (const raw of lines) {
      const clean = raw.replace(ANSI_RE, '').replace(/\r/g, '')
      let m = /^\s*test at\s+(\S+?):\d+(?::\d+)?\s*$/.exec(clean)
      if (m) { const f = relToCwd(m[1], cwd); if (looksLikeTestFile(f)) currentFile = f; continue }
      m = /^\s*(?:#\s*Subtest:|▶)\s*(.+?)\s*$/.exec(clean)
      if (m) { const f = relToCwd(m[1], cwd); if (looksLikeTestFile(f)) currentFile = f; continue }
      m = /^\s*(\S+?):\s*$/.exec(clean)
      if (m) { const f = relToCwd(m[1], cwd); if (looksLikeTestFile(f)) { currentFile = f; continue } }
      m = /^\s*not ok\s+\d+\s*[-–—]\s*(.+?)\s*$/.exec(clean)
      if (m) { const sig = testCaseSignature(m[1]); push(sig); locate(sig, currentFile); continue }
      m = /^\s*(?:✖|✗|×|✕)\s+(.+?)\s*$/.exec(clean)
      if (m) {
        if (isTestSummaryNoise(m[1])) continue // `✖ failing tests:` 等 reporter 汇总行不是用例
        const sig = testCaseSignature(m[1]); push(sig); locate(sig, currentFile); continue
      }
      m = /^\s*FAIL\s+(.+?)\s*$/.exec(clean)
      if (m && !/^FAIL\s*$/i.test(clean)) {
        // jest 形态：`FAIL <file>` 文件头仅作上下文（不是用例，不再抽成 `test:<file>` 噪声签名）；
        // `FAIL <file> > suite > case` 签名保持整个尾部文本（既有口径），文件头作上下文
        const parts = m[1].split(/\s*>\s*/)
        const head = relToCwd(parts[0], cwd)
        const headIsFile = looksLikeTestFile(head)
        if (headIsFile) currentFile = head
        if (headIsFile && parts.length === 1) continue
        const sig = testCaseSignature(m[1]); push(sig); locate(sig, headIsFile ? head : currentFile); continue
      }
      // pytest 简略行 `FAILED path::test - Error`（2026-12-30-closeout-evidence-head-drift-immunity FR-03）：
      // 既有 `FAIL\s+` 正则不命中 FAILED；用例名截到 ` - ` 断言消息前；文件取 `::` 前路径
      m = /^\s*FAILED\s+(.+?)\s*$/.exec(clean)
      if (m) {
        const body = m[1].split(/\s+-\s+/)[0]
        const sig = testCaseSignature(body); push(sig)
        const file = relToCwd(body.split('::')[0], cwd)
        locate(sig, looksLikeTestFile(file) ? file : currentFile); continue
      }
    }
    return { signatures: [...seen], parseable: seen.size > 0, located }
  }
  // generic：非空非汇总行归一化作为签名（仅当显式请求 generic 时）
  for (const raw of lines) {
    const s = normLine(raw)
    if (!s) continue
    if (/^(?:#\s*(?:pass|fail|tests|suites|cancelled|skipped|todo|duration_ms)|—+|=+)/i.test(s)) continue
    push(s)
  }
  return { signatures: [...seen], parseable: seen.size > 0 }
}

function sigsOf(result) {
  if (Array.isArray(result)) return [...new Set(result.map(String))]
  if (result && Array.isArray(result.signatures)) return [...new Set(result.signatures.map(String))]
  return []
}

/**
 * 失败签名集合差分（纯函数）：added = subject 有而 baseline 无（本侧新增/扩大）；
 * removed = baseline 有而 subject 无；common = 两侧相同。
 * @param {string[]|{signatures:string[]}|null} baseline
 * @param {string[]|{signatures:string[]}|null} subject
 */
export function compareFailureSets(baseline, subject) {
  const b = sigsOf(baseline)
  const s = sigsOf(subject)
  const bSet = new Set(b)
  const sSet = new Set(s)
  return {
    added: s.filter((x) => !bSet.has(x)),
    removed: b.filter((x) => !sSet.has(x)),
    common: s.filter((x) => bSet.has(x)),
    counts: { baseline: b.length, subject: s.length },
  }
}

function makeResult(verdict, allowed, reason, evidence = {}, extra = {}) {
  return {
    verdict,
    allowed: allowed === true || ALLOWED_VERDICTS.includes(verdict),
    reason: String(reason || ''),
    ...extra,
    evidence,
  }
}

function subjectFailureInfo(subject) {
  return {
    status: subject && subject.status ? subject.status : 'unavailable',
    parseable: subject ? subject.parseable !== false : false,
    signatures: sigsOf(subject),
    ...(subject && Array.isArray(subject.located) ? { located: subject.located } : {}),
    ...(subject && subject.reason ? { reason: String(subject.reason) } : {}),
  }
}

function mentionsAnyFile(signatures, files) {
  if (!Array.isArray(files) || files.length === 0) return false
  const norm = files.map((f) => normPath(f).toLowerCase()).filter(Boolean)
  return (signatures || []).some((s) => {
    const l = normLine(s).toLowerCase()
    return norm.some((f) => l.includes(f))
  })
}

const TEST_PATH_FOR_GUARD_RE = /(^|\/)(?:test|tests|__tests__|spec)(\/|$)|\.(?:test|spec)\.[cm]?[jt]sx?$|_test\.(?:go|py|rb)$/i

/**
 * own 面守卫（2026-12-31-verify-own-test-attribution-guard FR-01/FR-03）：本变更交付面（新增/修改的测试文件）
 * 内失败用例在 subject 最终态失败 = 交付未达成——无论基线-only 对照是否同名失败、无论 revert-own 对照结果，
 * 不得判 B/C 放行，改判 A 阻断。仅当 verdict 将为 B/C 时调用；非 own 面测试（他侧/存量）不受影响。
 * 兜底：基线对照快照混入 own 测试文件（层 1 排除失效）且 subject test 签名不可定位 → 存量结论不可信 → F。
 * @returns {{ verdict: 'A'|'F'|null, signatures?: string[], contaminatedTests?: string[], reason?: string }}
 */
function ownFaceGuard({ subject, ownTestFiles, baselineOwnFiles }) {
  const ownSet = new Set((Array.isArray(ownTestFiles) ? ownTestFiles : [])
    .map((f) => normPath(f).toLowerCase()).filter(Boolean))
  const contaminated = (Array.isArray(baselineOwnFiles) ? baselineOwnFiles : [])
    .map((f) => normPath(f)).filter((f) => TEST_PATH_FOR_GUARD_RE.test(f))
  if (ownSet.size === 0 && contaminated.length === 0) return { verdict: null }
  const located = Array.isArray(subject.located) ? subject.located : []
  const ownSigs = [...new Set(located
    .filter((l) => l && typeof l.file === 'string' && ownSet.has(normPath(l.file).toLowerCase()))
    .map((l) => String(l.signature)).filter((s) => /^test:/.test(s)))]
  if (ownSigs.length > 0) {
    return {
      verdict: 'A', signatures: ownSigs,
      reason: `本变更交付面测试未通过（${ownSigs.slice(0, 5).map((s) => s.replace(/^test:/, '')).join('、')}${ownSigs.length > 5 ? ' 等' : ''}）——交付未达成，不得以基线存量/他侧引入放行`,
    }
  }
  const ownContaminatedTests = contaminated.filter((f) => ownSet.has(f.toLowerCase()))
  if (ownContaminatedTests.length > 0) {
    const sigs = sigsOf(subject)
    const unlocatable = sigs.filter((s) => /^test:/.test(String(s)) && !located.some((l) => l && l.signature === s && typeof l.file === 'string'))
    if (unlocatable.length > 0) {
      return {
        verdict: 'F', signatures: unlocatable, contaminatedTests: ownContaminatedTests,
        reason: `基线-only 对照快照混入本变更 own 测试文件（${ownContaminatedTests.join('、')}）且失败签名不可定位到文件——无法确认交付面测试通过，未决（禁止伪绿）`,
      }
    }
  }
  return { verdict: null }
}

/**
 * 客观归属分类（纯函数）。规则顺序固定：环境 D / 漂移 E / 通过 / 无法解析 F / 隔离输入
 * 与基线-only 对照集合差分 → A 或 B / 隔离不可用回退主仓 → 仅凭基线对照相等判 B，
 * revert-own 对照可证 C，其余 F（禁止路径猜测放行）。
 * own 面守卫（2026-12-31-verify-own-test-attribution-guard）：将判 B/C 时若 subject 失败签名可定位到
 * `ownTestFiles`（本变更 own 面测试文件）→ 改判 A；基线对照混入 own 测试且签名不可定位 → F。
 *
 * @param {{
 *   isolated?: {status:string, signatures?:string[], parseable?:boolean, reason?:string, located?:Array<{signature:string,file:string|null}>},
 *   baseline?: {status:string, signatures?:string[], parseable?:boolean, reason?:string},
 *   main?: {status:string, signatures?:string[], parseable?:boolean, reason?:string, located?:Array<{signature:string,file:string|null}>},
 *   revertOwn?: {status:string, signatures?:string[], parseable?:boolean, reason?:string},
 *   drift?: {drifted?:boolean, changed?:string[]},
 *   env?: {failed?:boolean, reasons?:string[]},
 *   unseparableFiles?: string[],
 *   ownTestFiles?: string[],
 *   baselineOwnFiles?: string[],
 * }} input
 */
export function classifyVerifyFailure(input = {}) {
  const {
    isolated = null, baseline = null, main = null, revertOwn = null,
    drift = null, env = null, unseparableFiles = [],
    ownTestFiles = [], baselineOwnFiles = [],
  } = input || {}
  const evidence = {
    isolated: isolated ? subjectFailureInfo(isolated) : null,
    baseline: baseline ? subjectFailureInfo(baseline) : null,
    main: main ? subjectFailureInfo(main) : null,
    revertOwn: revertOwn ? subjectFailureInfo(revertOwn) : null,
    drift: drift ? { drifted: drift.drifted === true, changed: Array.isArray(drift.changed) ? drift.changed : [] } : null,
    env: env ? { failed: env.failed === true, reasons: Array.isArray(env.reasons) ? env.reasons : [] } : null,
    unseparableFiles: Array.isArray(unseparableFiles) ? unseparableFiles.slice() : [],
  }
  if (env && env.failed) {
    const rs = Array.isArray(env.reasons) ? env.reasons.join('；') : ''
    return makeResult('D', false, `环境或依赖异常：${rs || '快照/依赖供给失败'}`, evidence)
  }
  if (drift && drift.drifted) {
    const ch = Array.isArray(drift.changed) ? drift.changed.join('、') : '输入内容'
    return makeResult('E', false, `验证期间输入发生漂移（${ch}）——本轮证据失效，需在输入稳定后重跑`, evidence)
  }
  const hasIsolated = isolated && isolated.status !== 'unavailable'
  const subject = hasIsolated ? isolated : (main && main.status !== 'unavailable' ? main : null)
  const subjectRole = hasIsolated ? 'isolated' : 'main'
  evidence.subject = subjectRole
  if (!subject) {
    return makeResult('F', false, '无可用验证结果（隔离输入与主仓结果均缺失）——无法归属', evidence)
  }
  if (subject.status === 'passed') {
    return makeResult('passed', true, subjectRole === 'isolated'
      ? '隔离输入（基线 + 本变更交付）验证通过'
      : '主仓验证通过（无隔离输入；已记录使用主仓口径）', evidence, { subjectRole })
  }
  if (subject.status === 'skipped') {
    return makeResult('F', false, '验证项未实际执行（skipped）——证据不足无法归属', evidence, { subjectRole })
  }
  const subjSigs = sigsOf(subject)
  if (subject.parseable === false || subjSigs.length === 0) {
    return makeResult('F', false, '验证失败输出无可解析的结构化失败签名——证据不足，未决（禁止伪绿）', evidence, { subjectRole })
  }

  // 隔离失败的 revert-own 因果对照（2026-12-30-verify-snapshot-semantics-v2）：同 HEAD 外部输入下
  // 移除本变更 own 交付后重跑同命令。仅当对照 failed 且覆盖 subject 全部失败签名、且 subject 全部失败
  // 签名均为「可定位签名」（带 `文件 :: 消息` 的非 test: 签名；test: 仅用例名可能因缺符号/断言差异等
  // 不同原因失败，不足以作因果证据）时返回覆盖差分；否则 null（保持阻断 A）。禁止凭失败位置判 C。
  const isolatedRevertOwnCovered = () => {
    if (!revertOwn || revertOwn.status !== 'failed' || revertOwn.parseable === false) return null
    if (sigsOf(revertOwn).length === 0 || subjSigs.length === 0) return null
    if (subjSigs.some((s) => /^test:/.test(String(s)))) return null
    const cmpR = compareFailureSets(revertOwn, subjSigs)
    if (cmpR.added.length > 0) return null
    return cmpR
  }

  let verdict
  let reason
  let extra = { subjectRole }
  // 基线-only 对照 skipped（2026-12-31-verify-own-test-attribution-guard）：排除本变更 own 面后基线快照可能零测试面
  //（基线无任何相关测试可跑）→ 对照无失败签名 = 基线零失败，与 passed 等价处理（subject 为 failed 才会走到这里；
  // 对照命令不可用的情形两侧同配置不会单侧 skipped）。evidence 留痕 baselineSkippedAsPassed。
  const baselinePassed = baseline && (baseline.status === 'passed' || baseline.status === 'skipped')
  if (baseline && baseline.status === 'skipped') evidence.baselineSkippedAsPassed = true
  if (subjectRole === 'isolated') {
    // 隔离输入失败：必须拿基线-only 对照做集合差分
    if (!baseline || baseline.status === 'unavailable') {
      return makeResult('F', false, '隔离输入失败但基线-only 对照不可执行——无法区分本变更与基线存量，未决', evidence, extra)
    }
    if (baselinePassed) {
      evidence.setDiff = { added: subjSigs, removed: [], common: [], counts: { baseline: 0, subject: subjSigs.length } }
      const cmpR = isolatedRevertOwnCovered()
      if (cmpR) {
        verdict = 'C'
        reason = '隔离失败在移除本变更（revert-own 隔离对照）后同一失败仍存在（对照覆盖全部失败签名）——他侧并行变更引入'
        extra = { ...extra, revertOwnCovered: true }
      } else {
        verdict = 'A'
        reason = evidence.baselineSkippedAsPassed
          ? '隔离输入（HEAD 最终态主干 + 本变更交付）失败而基线-only 对照无相关测试面（排除本变更 own 面后基线零测试）——失败由本变更引入'
          : '隔离输入（HEAD 最终态主干 + 本变更交付）失败而基线-only 对照通过——失败由本变更引入'
        extra = { ...extra, addedSignatures: subjSigs.slice(0, 10) }
      }
    } else if (baseline.status === 'failed') {
      if (baseline.parseable === false || sigsOf(baseline).length === 0) {
        return makeResult('F', false, '基线-only 对照失败但输出无可解析签名——无法比较失败集合，未决', evidence, extra)
      }
      const cmp = compareFailureSets(baseline, subjSigs)
      evidence.setDiff = { added: cmp.added, removed: cmp.removed, common: cmp.common, counts: cmp.counts }
      if (cmp.added.length === 0) {
        verdict = 'B'
        reason = `失败签名全部已在基线-only 对照中存在（基线 ${cmp.counts.baseline} 项 / 本侧 ${cmp.counts.subject} 项，新增 0）——基线存量失败，本变更未新增或扩大`
      } else {
        const cmpR = isolatedRevertOwnCovered()
        if (cmpR) {
          verdict = 'C'
          reason = `隔离新增失败 ${cmp.added.length} 项在移除本变更（revert-own 隔离对照）后同一失败仍存在（对照覆盖全部失败签名）——他侧并行变更引入`
          extra = { ...extra, revertOwnCovered: true }
        } else {
          verdict = 'A'
          reason = `隔离输入出现基线-only 对照没有的新失败 ${cmp.added.length} 项——本变更引入或扩大失败`
          extra = { ...extra, addedSignatures: cmp.added.slice(0, 10) }
        }
      }
    } else {
      return makeResult('F', false, `基线-only 对照状态不可用（${baseline.status || 'unknown'}）——归属未决`, evidence, extra)
    }
  } else {
    // 隔离不可用、回退主仓：只能凭客观对照（基线-only / revert-own），禁止路径猜测
    if (baseline && baseline.status === 'failed' && baseline.parseable !== false && sigsOf(baseline).length > 0) {
      const cmp = compareFailureSets(baseline, subjSigs)
      evidence.setDiff = { added: cmp.added, removed: cmp.removed, common: cmp.common, counts: cmp.counts }
      if (cmp.added.length === 0) {
        verdict = 'B'
        reason = `主仓失败签名全部已在基线-only 对照中存在（新增 0）——基线存量失败`
      } else if (revertOwn && revertOwn.status === 'failed' && revertOwn.parseable !== false && sigsOf(revertOwn).length > 0) {
        const cmpR = compareFailureSets(revertOwn, subjSigs)
        if (cmpR.added.length === 0) {
          verdict = 'C'
          reason = '去掉本变更后同一失败仍存在（revert-own 对照覆盖全部失败签名）——他侧并行变更引入'
        } else {
          return makeResult('F', false, '主仓失败与基线和 revert-own 对照均不一致——无法客观归属，未决', evidence, extra)
        }
      } else {
        return makeResult('F', false, '主仓出现基线-only 对照没有的新失败且无 revert-own 对照——无法判断本变更 / 他侧，未决', evidence, extra)
      }
    } else if (baselinePassed) {
      if (revertOwn && revertOwn.status === 'passed') {
        verdict = 'A'
        reason = evidence.baselineSkippedAsPassed
          ? '主仓失败、基线对照无相关测试面（排除本变更 own 面后基线零测试）、去掉本变更后失败消失——失败由本变更引入'
          : '主仓失败、基线对照通过、去掉本变更后失败消失——失败由本变更引入'
      } else if (revertOwn && revertOwn.status === 'failed' && revertOwn.parseable !== false && sigsOf(revertOwn).length > 0) {
        const cmpR = compareFailureSets(revertOwn, subjSigs)
        evidence.setDiff = { added: cmpR.added, removed: cmpR.removed, common: cmpR.common, counts: cmpR.counts }
        if (cmpR.added.length === 0) {
          verdict = 'C'
          reason = '主仓失败在去掉本变更后仍相同（revert-own 对照覆盖全部失败签名）——他侧并行变更引入'
        } else {
          return makeResult('F', false, '主仓失败在基线/本变更/去掉本变更三态下无法归因——未决', evidence, extra)
        }
      } else {
        return makeResult('F', false, '主仓失败而基线对照通过，但隔离不可用且无 revert-own 对照——无法区分本变更与他侧，未决', evidence, extra)
      }
    } else {
      return makeResult('F', false, '主仓回退且无可用基线-only 对照——证据不足，未决（禁止伪绿）', evidence, extra)
    }
  }

  // 不可安全切分的 own 文件出现在失败签名中 → 证据不足以判 B/A，强制 F
  if (verdict !== 'passed' && mentionsAnyFile(subjSigs, unseparableFiles)) {
    return makeResult('F', false, `失败涉及无法按 hunk 安全隔离的文件（${unseparableFiles.join('、')}）——无法排除他侧 hunk 影响，未决`, evidence, extra)
  }
  // own 面守卫（2026-12-31-verify-own-test-attribution-guard FR-01/FR-03）：将判 B/C 放行前，交付面测试失败一律改判 A
  //（基线同名失败 / revert-own 覆盖均不能洗白「本变更验收测试未通过」）；基线对照混入 own 测试且不可定位 → F。
  if (verdict === 'B' || verdict === 'C') {
    const guard = ownFaceGuard({ subject, ownTestFiles, baselineOwnFiles })
    if (guard.verdict) {
      evidence.ownFaceGuard = {
        ownTestFiles: (Array.isArray(ownTestFiles) ? ownTestFiles : []).slice(),
        baselineOwnFiles: (Array.isArray(baselineOwnFiles) ? baselineOwnFiles : []).slice(),
        signatures: Array.isArray(guard.signatures) ? guard.signatures : [],
        ...(Array.isArray(guard.contaminatedTests) ? { contaminatedTests: guard.contaminatedTests } : {}),
      }
      return makeResult(guard.verdict, false, guard.reason, evidence, { ...extra, ...(Array.isArray(guard.signatures) && guard.signatures.length > 0 ? { ownFaceSignatures: guard.signatures.slice(0, 10) } : {}) })
    }
  }
  return makeResult(verdict, verdict === 'B' || verdict === 'C', reason, evidence, extra)
}

/**
 * 分 kind 归属结果合并为单一 attribution（2026-12-30-closeout-verify-cost FR-02）：
 * lint 先行 fail-fast 后 lint/test 各自判定——失败签名空间按 kind 前缀天然不交（lint `file :: msg`、
 * test `test:name`），合并规则与原「一次全量对照」等价：
 *   - 任一 kind 不允许（A/D/E/F）→ 整体不允许，verdict 取不允许者（多者按 D>E>F>A 严重度）；
 *   - 全部允许 → verdict 取非 passed 者（B/C），皆 passed 则 passed。
 * @param {Record<string, object|null>} byKind 如 { lint: attribution, test: attribution }
 * @returns {object|null} 合并后的 attribution（evidence.byKind 保留各 kind 明细）
 */
export function mergeKindAttributions(byKind) {
  const entries = Object.entries(byKind || {}).filter(([k, a]) => k && a && typeof a === 'object' && a.verdict)
  if (entries.length === 0) return null
  const byKindSummary = {}
  for (const [k, a] of entries) {
    byKindSummary[k] = { verdict: a.verdict, allowed: a.allowed === true, reason: a.reason || '' }
  }
  if (entries.length === 1) {
    const [, only] = entries[0]
    return { ...only, evidence: { ...(only.evidence || {}), byKind: byKindSummary } }
  }
  const SEVERITY = { D: 0, E: 1, F: 2, A: 3 }
  const disallowed = entries.filter(([, a]) => a.allowed !== true)
  const chosenEntry = disallowed.length > 0
    ? disallowed.slice().sort((x, y) => (SEVERITY[x[1].verdict] ?? 9) - (SEVERITY[y[1].verdict] ?? 9))[0]
    : (entries.find(([, a]) => a.verdict !== 'passed') || entries[0])
  const chosen = chosenEntry[1]
  const mergeSigBlock = (field) => {
    const blocks = entries.map(([, a]) => a.evidence && a.evidence[field]).filter(Boolean)
    if (blocks.length === 0) return null
    const sigs = [...new Set(blocks.flatMap((b) => (Array.isArray(b.signatures) ? b.signatures : [])))]
    const located = blocks.flatMap((b) => (Array.isArray(b.located) ? b.located : []))
    const status = blocks.some((b) => b.status === 'failed') ? 'failed'
      : blocks.every((b) => b.status === 'passed') ? 'passed'
        : (blocks.find((b) => b.status && b.status !== 'passed') || {}).status || 'unavailable'
    const reason = blocks.map((b) => b.reason).filter(Boolean).join('；')
    return {
      status, signatures: sigs,
      parseable: blocks.every((b) => b.parseable !== false) && (status !== 'failed' || sigs.length > 0),
      ...(located.length > 0 ? { located } : {}),
      ...(reason ? { reason } : {}),
    }
  }
  const evidence = {
    ...(chosen.evidence || {}),
    isolated: mergeSigBlock('isolated'),
    baseline: mergeSigBlock('baseline'),
    main: mergeSigBlock('main'),
    revertOwn: mergeSigBlock('revertOwn'),
    byKind: byKindSummary,
  }
  const merged = { ...chosen, evidence, mergedFrom: entries.map(([k]) => k) }
  if (disallowed.length > 1) {
    merged.reason = disallowed.map(([k, a]) => `[${k}] ${a.reason || a.verdict}`).join('；')
  } else if (disallowed.length === 0) {
    merged.reason = entries.filter(([, a]) => a.verdict !== 'passed')
      .map(([k, a]) => `[${k}] ${a.reason || a.verdict}`).join('；') || chosen.reason
  }
  return merged
}

const RECOVERY_HINT = {
  A: '修复本变更代码/测试后重跑同一条 flow done 命令；不得修改他侧文件或白名单解阻',
  B: '基线存量失败（对照证明未新增/扩大）——按既有治理规则放行；建议另立变更清偿或登记 known_failures，勿在本变更顺手改他侧规则',
  C: '他侧并行变更引入（revert-own 对照证明）——放行留痕；通知/等待他侧收口，勿修改他侧文件',
  D: '修复依赖/快照环境（安装依赖、恢复隔离快照）后重跑；不得用 QUIET 跳过门禁',
  E: '验证期间输入发生变化——停止并行写入或提交后重跑 flow done 获取新证据',
  F: '证据不足未决——按 reason 提供基线对照条件（可执行的隔离环境/修复依赖）后重跑；禁止绕过或伪绿',
  passed: null,
}

/** 渲染中文归属结论（CLI 输出与 flow status 摘要共用）。 */
export function formatAttributionLines(attribution) {
  const a = attribution || {}
  const verdict = a.verdict || 'F'
  const label = ATTRIBUTION_LABELS[verdict] || verdict
  const lines = []
  lines.push(`🔎 验证失败归属：${label}${a.allowed === true ? '（允许放行并留痕）' : '（阻断收口）'}`)
  if (a.reason) lines.push(`   原因：${a.reason}`)
  const ev = a.evidence || {}
  const sd = ev.setDiff
  if (sd && sd.counts) {
    lines.push(`   对照差分：基线 ${sd.counts.baseline} 项 / 本侧 ${sd.counts.subject} 项 / 新增 ${sd.added.length} / 相同 ${sd.common.length}`)
  }
  if (Array.isArray(a.addedSignatures) && a.addedSignatures.length > 0) {
    lines.push(`   新增失败签名（前 10）：${a.addedSignatures.map((s) => String(s).slice(0, 100)).join('；')}`)
  }
  if (Array.isArray(a.ownFaceSignatures) && a.ownFaceSignatures.length > 0) {
    lines.push(`   交付面失败用例：${a.ownFaceSignatures.map((s) => String(s).replace(/^test:/, '').slice(0, 100)).join('；')}`)
  }
  if (Array.isArray(ev.unseparableFiles) && ev.unseparableFiles.length > 0) {
    lines.push(`   不可隔离文件：${ev.unseparableFiles.join('、')}`)
  }
  if (a.evidencePath) lines.push(`   归属证据：${a.evidencePath}`)
  const hint = RECOVERY_HINT[verdict]
  if (hint) lines.push(`   处置：${hint}`)
  return lines
}

function nowStamp() {
  return new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
}

function pickRunDir(specBase, existingResultPath) {
  if (existingResultPath) {
    try {
      const d = dirname(existingResultPath)
      if (existsSync(d)) return d
    } catch { /* 回退新建 */ }
  }
  const base = join(specBase, '.runtime', 'verify-runs')
  const ts = nowStamp()
  let dir = join(base, ts)
  let n = 1
  while (existsSync(dir)) { dir = join(base, `${ts}-${n}`); n++ }
  mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * 落盘归属结果：verify-runs/<ts>/attribution.json；若已有 test-result.json（testResultPath）
 * 则把 attribution 摘要并入其顶层（保留既有字段不变）。
 * @returns {string|null} attribution.json 绝对路径（失败返回 null）
 */
export function persistAttribution({ specBase, changeName = null, testResultPath = null, attribution = null } = {}) {
  if (!specBase || !attribution || typeof attribution !== 'object') return null
  try {
    const dir = pickRunDir(specBase, testResultPath)
    const payload = {
      schema: 'verify-attribution/v1',
      change: changeName || attribution.change || null,
      recorded_at: new Date().toISOString(),
      ...attribution,
    }
    const attributionPath = join(dir, 'attribution.json')
    writeFileSync(attributionPath, JSON.stringify(payload, null, 2))
    payload.evidencePath = attributionPath
    // 重写 attribution.json 带回 evidencePath（便于 flow status / 排障直读）
    writeFileSync(attributionPath, JSON.stringify(payload, null, 2))
    if (testResultPath && existsSync(testResultPath)) {
      try {
        const tr = JSON.parse(readFileSync(testResultPath, 'utf8'))
        if (tr && typeof tr === 'object') {
          tr.attribution = payload
          writeFileSync(testResultPath, JSON.stringify(tr, null, 2))
        }
      } catch { /* test-result 损坏不连坐归属落盘 */ }
    }
    return attributionPath
  } catch {
    return null
  }
}

/** 读取某变更最近一次归属结果（flow status 只读摘要用）。runtimeRoot 优先（= .runtime 目录），缺省 specBase 推导。无记录 → null。 */
export function readLatestAttribution({ specBase = null, runtimeRoot = null, changeName = null } = {}) {
  try {
    const runsDir = runtimeRoot ? join(runtimeRoot, 'verify-runs') : (specBase ? join(specBase, '.runtime', 'verify-runs') : null)
    if (!runsDir) return null
    if (!existsSync(runsDir)) return null
    const dirs = readdirSync(runsDir).filter((d) => /^\d{14}(?:-\d+)?$/.test(d)).sort().reverse()
    for (const d of dirs) {
      const p = join(runsDir, d, 'attribution.json')
      if (!existsSync(p)) continue
      try {
        const j = JSON.parse(readFileSync(p, 'utf8'))
        if (changeName && j && j.change && j.change !== changeName) continue
        return { path: p, attribution: j }
      } catch { /* 单条损坏跳过 */ }
    }
    return null
  } catch {
    return null
  }
}

export default {
  ATTRIBUTION_LABELS,
  ALLOWED_VERDICTS,
  extractFailureSignatures,
  compareFailureSets,
  classifyVerifyFailure,
  mergeKindAttributions,
  formatAttributionLines,
  persistAttribution,
  readLatestAttribution,
}
