/**
 * verify-diagnosis.js — 验证失败诊断抽取 / 归一 / 脱敏 / 渲染（2026-12-30-verify-failure-diagnosis）。
 *
 * 为什么需要：验证失败时 runner 已经握着完整输出与结构化断言（位置/错误/预期/实际），但旧判账只留
 * 「not ok 行」与末 4000 字符 output_tail，展示层只打 `test（failed exit 1）`——Agent 被迫翻日志目录、
 * 找 verify-runs、重跑 lint 才能定位（案例 2026-12-30-rewrite-agents-instruction-template，约 3.5 分钟）。
 *
 * 纪律：零 IO 纯函数；扫全量输出（非 tail）；缺证据字段显式 null 并入 unknowns，**绝不编造**；
 * 归属 attribution 无证据时固定 unknown；所有字符串脱敏 + 截断；解析只在失败路径调用。
 */

export const VERIFY_DIAGNOSIS_SCHEMA = 1

const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g
const MAX_MESSAGE = 200
const MAX_ROOT = 200
const MAX_EXCERPT = 400
const MAX_NAME = 200
const MAX_FAILURES = 5
const MAX_SUMMARY = 400

/** 去 ANSI。 */
function stripAnsi(s) {
  return String(s || '').replace(ANSI_RE, '')
}

/** 敏感凭据脱敏（只作用于新诊断字段，不改既有 output_tail 原文）。 */
export function redactDiagnosticText(text) {
  let s = String(text ?? '')
  if (!s) return s
  // URL 内 user:pass@
  s = s.replace(/(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1[REDACTED]@')
  // Bearer / Basic 凭据头
  s = s.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 [REDACTED]')
  // 常见 token 前缀（GitHub / OpenAI-like / Slack）
  s = s.replace(/\b(ghp_[A-Za-z0-9]{10,}|gho_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|sk-[A-Za-z0-9_-]{10,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, '[REDACTED]')
  // key=value / key: value 形态
  s = s.replace(/\b(api[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|secret|password|passwd|pwd|private[_-]?key)\s*([:=])\s*([^\s,;'"&)]+)/gi, '$1$2[REDACTED]')
  // Authorization: xxx（非 Bearer 形态的裸值）
  s = s.replace(/\b(authorization)\s*([:=])\s*(?!\[REDACTED\])[^\s,;'"&)]+/gi, '$1$2[REDACTED]')
  return s
}

function clip(text, max) {
  const s = String(text ?? '').replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim()
  if (s.length <= max) return s
  return s.slice(0, Math.max(0, max - 1)) + '…'
}

function cleanValue(text, max) {
  const s = clip(stripAnsi(redactDiagnosticText(String(text ?? ''))), max ?? MAX_MESSAGE)
  return s || null
}

function normLoc(loc) {
  if (loc == null) return null
  let s = String(loc).trim()
  if (!s) return null
  // 去引号/包裹
  s = s.replace(/^['"`]+|['"`]+$/g, '')
  // file:///C:/... 或 file:///home/...
  s = s.replace(/^file:\/\/\/?/i, '')
  // Windows 盘符前缀可能带多余 /
  if (/^\/[A-Za-z]:\//.test(s)) s = s.slice(1)
  s = s.replace(/\\/g, '/')
  return s
}

/** 把绝对路径位置尽量归一为相对 cwd 的 posix 形式（保留 :line[:col]）。 */
function relativeLoc(loc, cwd) {
  const n = normLoc(loc)
  if (!n) return null
  let s = n
  if (cwd) {
    const c = String(cwd).replace(/\\/g, '/').replace(/\/+$/, '')
    if (c && s.toLowerCase().startsWith((c + '/').toLowerCase())) {
      s = s.slice(c.length + 1)
    } else if (/^[A-Za-z]:\//.test(s) || s.startsWith('/')) {
      // 绝对路径但与 cwd 不同：保留绝对（已 posix），不臆造相对
    }
  }
  return s
}

/** 失败形态分类（确定性，不猜原因）。 */
export function classifyFailureKind({ exitCode = null, signal = null, timedOut = false, output = '', error = null } = {}) {
  if (timedOut === true) return 'timeout'
  if (signal) return 'killed'
  if (error != null && String(error).trim()) return 'spawn-error'
  const out = String(output || '')
  if (!out.trim()) return 'no-output'
  if (/(command not found|is not recognized as an internal or external command|不是内部或外部命令|'[^']+' is not recognized|sh: \d+: [^:]+: not found)/i.test(out)) return 'command-not-found'
  if (exitCode != null && String(exitCode) !== '0') return 'exit-nonzero'
  return 'unknown'
}

// ── 解析小工具 ────────────────────────────────────────────────────────────

function firstStackLocation(blockText, cwd) {
  const lines = String(blockText || '').split(/\r?\n/)
  for (const l of lines) {
    const m = l.match(/\bat\s+(?:[^\s(]+\s+\()?(.+?):(\d+):(\d+)\)?\s*$/)
    if (m && /[\\/]/.test(m[1])) return relativeLoc(`${m[1]}:${m[2]}:${m[3]}`, cwd)
  }
  return null
}

function parseErrorLine(line) {
  const m = String(line || '').match(/^\s*(AssertionError|(?:\w*Error)|\w*Exception)(?:\s*\[([A-Z0-9_]+)\])?:\s*(.*)$/)
  if (!m) return null
  return { error_type: m[1], message: m[3] || '' }
}

function pickExpectedActual(text) {
  const out = { expected: null, actual: null }
  const clipV = (v) => clip(String(v || '').replace(/^['"]|['"],?$/g, '').replace(/,$/, '').trim(), 100) || null
  // node spec 细目 / jest 风格: expected: 0 / actual: 1 / Expected: 0 / Received: 1
  const expM = String(text || '').match(/^\s*(?:expected|Expected)\s*[:=]\s*(.+?)\s*$/m)
  const actM = String(text || '').match(/^\s*(?:actual|received|Received)\s*[:=]\s*(.+?)\s*$/m)
  if (expM) out.expected = clipV(expM[1])
  if (actM) out.actual = clipV(actM[1])
  if (out.expected == null || out.actual == null) {
    // `1 !== 0` 形态（node spec）：左 actual、右 expected
    const ne = String(text || '').match(/^\s*(\S+)\s*!==\s*(\S+)\s*$/m)
    if (ne) {
      if (out.actual == null) out.actual = clipV(ne[1])
      if (out.expected == null) out.expected = clipV(ne[2])
    }
  }
  if (out.expected == null && out.actual == null) {
    // vitest: `expected 1 to be 0`
    const v = String(text || '').match(/AssertionError:\s*expected\s+(.+?)\s+to\s+(?:be|equal)\s+(.+?)\s*$/m)
    if (v) { out.actual = clipV(v[1]); out.expected = clipV(v[2]) }
  }
  return out
}

/** 从失败块里提取「底层错误」摘要：❌ 汇总行 + 其明细行 / TS 错误 / 编译式错误行。 */
function pickRootCause(blockText) {
  const lines = String(blockText || '').split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const bare = stripAnsi(lines[i])
    if (/^\s*❌/.test(bare)) {
      const header = clip(bare.replace(/^\s*❌\s*/, ''), 120)
      const details = []
      for (let j = i + 1; j < lines.length && details.length < 2; j++) {
        const l = stripAnsi(lines[j])
        if (/^\s+-\s+/.test(l)) details.push(clip(l.replace(/^\s+-\s+/, ''), 160))
        else if (l.trim() === '') continue
        else break
      }
      return cleanValue(details.length ? `${header}；${details.join('；')}` : header, MAX_ROOT)
    }
    const ts = bare.match(/^(.+?)\((\d+),(\d+)\):\s+error\s+(TS\d+):\s*(.+)$/)
    if (ts) return cleanValue(`${ts[1]}:${ts[2]}:${ts[3]} ${ts[4]} ${ts[5]}`, MAX_ROOT)
    const gc = bare.match(/^(.+?):(\d+):(\d+):\s*error:\s*(.+)$/)
    if (gc) return cleanValue(`${gc[1]}:${gc[2]}:${gc[3]}: ${gc[4]}`, MAX_ROOT)
  }
  return null
}

function makeFailure({ name = null, location = null, errorType = null, message = null, expected = null, actual = null, rootCause = null, excerpt = '' } = {}) {
  const block = String(excerpt || '')
  const raw = stripAnsi(redactDiagnosticText(block))
  const excerptOut = raw.length > MAX_EXCERPT ? raw.slice(0, MAX_EXCERPT - 1) + '…' : raw
  return {
    test_name: name ? cleanValue(name, MAX_NAME) : null,
    location: location ? relativeLoc(location, null) : null,
    error_type: errorType ? cleanValue(errorType, 80) : null,
    message: message != null && String(message).trim() ? cleanValue(message, MAX_MESSAGE) : null,
    expected: expected != null && String(expected).trim() ? cleanValue(expected, 100) : null,
    actual: actual != null && String(actual).trim() ? cleanValue(actual, 100) : null,
    root_cause: rootCause != null && String(rootCause).trim() ? cleanValue(rootCause, MAX_ROOT) : null,
    raw_excerpt: excerptOut,
  }
}

function nameKey(name) {
  return String(name || '').replace(/\s*\([\d.]+\s*m?s\)\s*$/, '').replace(/\s+/g, ' ').trim()
}

// ── 专用解析器 ─────────────────────────────────────────────────────────────

function parseNodeSpec(output, cwd) {
  const lines = stripAnsi(output).split(/\r?\n/)
  let passedCount = null
  let failCount = null
  for (const l of lines) {
    const p = l.match(/^\s*ℹ pass (\d+)\s*$/)
    if (p && passedCount == null) passedCount = Number(p[1])
    const fl = l.match(/^\s*ℹ fail (\d+)\s*$/)
    if (fl && failCount == null) failCount = Number(fl[1])
  }
  let start = lines.findIndex((l) => /^✖ failing tests:\s*$/.test(l.trim()))
  const region = start >= 0 ? lines.slice(start + 1) : lines
  const failures = []
  let pendingLoc = null
  let cur = null
  const flush = () => {
    if (!cur) return
    const blockText = cur.lines.join('\n')
    let err = null
    for (const l of cur.lines) { err = parseErrorLine(l); if (err) break }
    const ea = pickExpectedActual(blockText)
    const loc = cur.loc || firstStackLocation(blockText, cwd)
    const root = pickRootCause(blockText)
    failures.push(makeFailure({
      name: cur.name, location: loc,
      errorType: err?.error_type ?? null, message: err?.message || null,
      expected: ea.expected, actual: ea.actual,
      rootCause: root, excerpt: cur.lines.join('\n'),
    }))
    cur = null
  }
  for (const l of region) {
    const tl = l.match(/^\s*test at\s+(.+?)\s*$/)
    if (tl) { flush(); pendingLoc = tl[1]; continue }
    const st = l.match(/^✖\s+(.+?)\s*$/)
    if (st && !/^failing tests:?\s*$/.test(st[1])) {
      flush()
      cur = { name: nameKey(st[1]), loc: pendingLoc, lines: [l] }
      pendingLoc = null
      continue
    }
    if (/^\s*ℹ\s/.test(l) && cur) { flush(); continue }
    if (cur) cur.lines.push(l)
  }
  flush()
  return { failures, passed_count: passedCount, declared_failed: failCount }
}

function yamlBlockScalar(lines, startIdx, indent) {
  const collected = []
  let j = startIdx
  while (j < lines.length) {
    const l = lines[j]
    if (l.trim() === '') { collected.push(''); j++; continue }
    const lead = (l.match(/^\s*/) || [''])[0].length
    if (lead <= indent) break
    collected.push(l.replace(new RegExp(`^\\s{${indent + 2}}`), ''))
    j++
  }
  return { text: collected.join('\n'), next: j }
}

function parseNodeTap(output, cwd) {
  const lines = stripAnsi(output).split(/\r?\n/)
  let passedCount = 0
  const failures = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (/^ok \d+/.test(l)) { passedCount++; continue }
    const m = l.match(/^not ok (\d+) - (.*)$/)
    if (!m) continue
    const name = m[2]
    const blockLines = []
    // 收集诊断块（缩进 YAML 由 `---` 起，`...` 止）
    let j = i + 1
    if (j < lines.length && /^\s*---\s*$/.test(lines[j])) {
      j++
      const yamlLines = []
      while (j < lines.length && !/^\s*\.\.\.\s*$/.test(lines[j])) { yamlLines.push(lines[j]); j++ }
      const kv = {}
      for (let k = 0; k < yamlLines.length; k++) {
        const km = yamlLines[k].match(/^\s+([\w-]+):\s*(.*)$/)
        if (!km) continue
        const key = km[1]
        const val = km[2]
        if (val === '|-' || val === '|' || val === '>' || val === '|+') {
          const indent = (yamlLines[k].match(/^\s*/) || [''])[0].length
          const sc = yamlBlockScalar(yamlLines, k + 1, indent)
          kv[key] = sc.text
          k = sc.next - 1
        } else {
          kv[key] = String(val).replace(/^['"]|['"]$/g, '')
        }
      }
      const errText = kv.error || kv.stack || ''
      const errLine = errText.split(/\r?\n/).map(parseErrorLine).find(Boolean) || null
      const ea = { expected: kv.expected ?? null, actual: kv.actual ?? null }
      if (ea.expected == null && ea.actual == null) Object.assign(ea, pickExpectedActual(errText))
      const loc = kv.location ? relativeLoc(kv.location, cwd) : firstStackLocation(kv.stack || errText, cwd)
      const root = pickRootCause(errText) || pickRootCause(yamlLines.join('\n'))
      failures.push(makeFailure({
        name,
        location: loc,
        errorType: kv.name || errLine?.error_type || null,
        message: errLine?.message || (errText.split(/\r?\n/).find((x) => x.trim()) || null),
        expected: ea.expected, actual: ea.actual,
        rootCause: root,
        excerpt: [l, ...yamlLines].join('\n'),
      }))
    } else {
      failures.push(makeFailure({ name, excerpt: l }))
    }
    i = j - 1
  }
  return { failures, passed_count: passedCount > 0 ? passedCount : null }
}

function parsePytest(output, cwd) {
  const lines = stripAnsi(output).split(/\r?\n/)
  const failed = []
  let passedCount = null
  for (const l of lines) {
    const m = l.match(/^FAILED\s+(\S+)(?:\s+-\s+(.*))?$/)
    if (m) failed.push({ name: m[1].split('::').pop() || m[1], full: m[1], message: m[2] || null })
    const p = l.match(/\b(\d+)\s+passed\b/)
    if (p && passedCount == null) passedCount = Number(p[1])
    const pc = l.match(/^\s*(\d+)\s+passed\b/)
    if (pc && passedCount == null) passedCount = Number(pc[1])
  }
  // 详细区块
  const sections = []
  let cur = null
  for (const l of lines) {
    const h = l.match(/^_{3,}\s*(.+?)\s*_{3,}$/)
    if (h) { cur = { name: h[1], lines: [] }; sections.push(cur); continue }
    if (/^=+\s/.test(l)) { cur = null; continue }
    if (cur) cur.lines.push(l)
  }
  const failures = []
  const seenNames = new Set()
  for (const s of sections) {
    if (sections.length >= 2 && /^(FAILURES|ERRORS|short test summary info)$/i.test(s.name)) continue
    const txt = s.lines.join('\n')
    const eLines = s.lines.filter((l) => /^E\s{2,}\S/.test(l)).map((l) => l.replace(/^E\s{2,}/, ''))
    if (!eLines.length) continue
    const err = parseErrorLine(eLines[0])
    const locM = txt.match(/^(.+?\.py):(\d+):\s+\S/m) || txt.match(/^(.+?\.py):(\d+):\s*(?:AssertionError|Error|Exception)/m)
    const loc = locM ? relativeLoc(`${locM[1]}:${locM[2]}`, cwd) : null
    const fname = s.name
    failures.push(makeFailure({
      name: fname, location: loc,
      errorType: err?.error_type ?? null,
      message: err?.message ?? eLines[0],
      rootCause: pickRootCause(txt),
      excerpt: s.lines.join('\n'),
    }))
    seenNames.add(fname)
  }
  // FAILED 行兜底/补齐（无详细区块时）
  for (const f of failed) {
    const found = failures.find((x) => x.test_name && (x.test_name === f.name || x.test_name === f.full || (x.test_name && f.full.endsWith(x.test_name))))
    if (found) { if (!found.message && f.message) found.message = cleanValue(f.message, MAX_MESSAGE); continue }
    failures.push(makeFailure({ name: f.name, message: f.message, excerpt: `FAILED ${f.full}${f.message ? ' - ' + f.message : ''}` }))
  }
  const total = Math.max(failed.length, failures.length)
  return { failures: failures.slice(0, MAX_FAILURES), failures_total: total, passed_count: passedCount }
}

function parseVitestJest(output, cwd) {
  const lines = stripAnsi(output).split(/\r?\n/)
  const names = []
  for (const l of lines) {
    const f = l.match(/^\s*FAIL\s+(.+?)\s*$/)
    if (f) {
      const raw = f[1]
      const seg = raw.includes(' > ') ? raw.split(' > ').slice(1).join(' > ') : raw
      if (!names.includes(seg)) names.push(seg)
    }
    const x = l.match(/^\s*(?:×|✕)\s+(.+?)\s*$/)
    if (x && !/^\s*(?:failing tests|待处理)/.test(x[1])) {
      const n = nameKey(x[1].replace(/^\d+\s+/, ''))
      if (n && !names.includes(n)) names.push(n)
    }
  }
  let passedCount = null
  const p = output.match(/(\d+)\s+passed\b/)
  if (p) passedCount = Number(p[1])
  const ea = pickExpectedActual(output)
  const loc = (() => {
    const m = output.match(/(?:❯|at)\s+([^\s()]+:\d+:\d+)/)
    return m ? relativeLoc(m[1], cwd) : null
  })()
  const errLine = lines.map(parseErrorLine).find(Boolean)
  const failures = []
  const unique = names.slice(0, MAX_FAILURES)
  for (let i = 0; i < unique.length; i++) {
    failures.push(makeFailure({
      name: unique[i],
      location: i === 0 ? loc : null,
      errorType: i === 0 ? (errLine?.error_type ?? null) : null,
      message: i === 0 ? (errLine?.message ?? null) : null,
      expected: i === 0 ? ea.expected : null,
      actual: i === 0 ? ea.actual : null,
      rootCause: i === 0 ? pickRootCause(output) : null,
      excerpt: i === 0 ? lines.filter((l) => /FAIL|AssertionError|Expected|Received|Expected:|Received:/.test(l)).join('\n') : unique[i],
    }))
  }
  return { failures, failures_total: names.length, passed_count: passedCount }
}

function parseTsc(output, cwd) {
  const failures = []
  for (const l of stripAnsi(output).split(/\r?\n/)) {
    const m = l.match(/^(.+?)\((\d+),(\d+)\):\s+error\s+(TS\d+):\s*(.+)$/)
    if (!m) continue
    failures.push(makeFailure({
      name: null,
      location: relativeLoc(`${m[1]}:${m[2]}:${m[3]}`, cwd),
      errorType: m[4],
      message: `${m[4]}: ${m[5]}`,
      excerpt: l,
    }))
  }
  return { failures, failures_total: failures.length, passed_count: null }
}

function isFileLine(bare) {
  if (!bare || /^\s/.test(bare)) return false
  if (/^(?:✖|✔|ℹ|❌|⚠|Error|FAILED)/.test(bare)) return false
  return /\.(?:[cm]?[jt]sx?|py|go|rs|java|rb|php|vue|svelte|json|ya?ml)$/i.test(bare)
}

function parseEslint(output, cwd) {
  const lines = stripAnsi(output).split(/\r?\n/)
  const failures = []
  let file = null
  for (const l of lines) {
    const bare = l.trim()
    if (isFileLine(bare)) { file = bare; continue }
    const m = l.match(/^\s+(\d+):(\d+)\s+(error|warning)\s+(.+?)\s*$/)
    if (m && file) {
      failures.push(makeFailure({
        name: null,
        location: relativeLoc(`${file}:${m[1]}:${m[2]}`, cwd),
        errorType: m[3],
        message: m[4],
        excerpt: `${file}\n${l}`,
      }))
      continue
    }
    // eslint unix 格式：path:line:col: message (rule)
    const u = l.match(/^(.+?):(\d+):(\d+):\s*(.+)$/)
    if (u && /\.(?:[cm]?[jt]sx?|py)$/i.test(u[1]) && !/^(?:✖|✔|ℹ)/.test(u[1])) {
      failures.push(makeFailure({
        name: null, location: relativeLoc(`${u[1]}:${u[2]}:${u[3]}`, cwd), errorType: 'error', message: u[4], excerpt: l,
      }))
    }
  }
  return { failures, failures_total: failures.length, passed_count: null }
}

function parseGenericLintSummary(output, cwd) {
  const lines = stripAnsi(output).split(/\r?\n/)
  const failures = []
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*❌/.test(lines[i])) continue
    const header = lines[i].replace(/^\s*❌\s*/, '').trim()
    const details = []
    for (let j = i + 1; j < lines.length && details.length < 3; j++) {
      const l = lines[j]
      if (/^\s+-\s+/.test(l)) details.push(l.replace(/^\s+-\s+/, '').replace(/\s+/g, ' ').trim())
      else if (l.trim() === '') continue
      else break
    }
    const firstLoc = details.length ? (details[0].match(/^(\S+?(?::\d+)?)(?::|\s)/) || [])[1] : null
    failures.push(makeFailure({
      name: header.slice(0, 80),
      location: firstLoc && /[./\\]/.test(firstLoc) ? relativeLoc(firstLoc, cwd) : null,
      errorType: null,
      message: header,
      rootCause: details.length ? `${header}；${details.join('；')}` : header,
      excerpt: lines.slice(i, Math.min(lines.length, i + 4)).join('\n'),
    }))
  }
  return { failures, failures_total: failures.length, passed_count: null }
}

function parseHeuristic(output, cwd) {
  const lines = stripAnsi(output).split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const bare = l.replace(ANSI_RE, '')
    const hit = parseErrorLine(bare) || (/^\s*(?:FAILED|✖|❌|失败|[A-Za-z]*Error|[A-Za-z]*Exception)\b/.test(bare) ? { error_type: null, message: bare.trim() } : null)
    if (!hit) continue
    const around = lines.slice(i, i + 3).join('\n')
    const loc = firstStackLocation(around, cwd) || (() => {
      const m = around.match(/([^\s()'"`]+:\d+(?::\d+)?)/)
      return m ? relativeLoc(m[1], cwd) : null
    })()
    return {
      failures: [makeFailure({ name: null, location: loc, errorType: hit.error_type, message: hit.message, rootCause: pickRootCause(around), excerpt: lines.slice(i, i + 3).join('\n') })],
      failures_total: 1,
      passed_count: null,
    }
  }
  return { failures: [], failures_total: 0, passed_count: null }
}

// ── 对外：抽取入口 ──────────────────────────────────────────────────────────

/**
 * 扫全量输出抽取结构化失败条目。
 * @param {string} output 全量输出（非 tail）
 * @param {{ cwd?: string, runnerHint?: string|null }} [opts]
 * @returns {{ runner: string, extraction: 'structured'|'heuristic'|'raw-only', failures: Array<object>, failures_total: number, passed_count: number|null, truncated: boolean }}
 */
export function extractFailureEntries(output, { cwd = '', runnerHint = null } = {}) {
  const out = String(output || '')
  if (!out.trim()) {
    return { runner: runnerHint || 'unknown', extraction: 'raw-only', failures: [], failures_total: 0, passed_count: null, truncated: false }
  }
  const hasTap = /^TAP version \d+/m.test(out) || /^not ok \d+ - /m.test(out)
  const hasSpec = /^✖ failing tests:\s*$/m.test(out) || /^\s*ℹ (?:tests|pass|fail) \d+\s*$/m.test(out) || /^✖ .+\([\d.]+\s*m?s\)\s*$/m.test(out)
  const hasPytest = /^FAILED\s+\S+::/m.test(out) || /^=+ FAILURES =+/m.test(out) || /^E\s{2,}\S/m.test(out)
  const hasVitestJest = /^\s*FAIL\s+\S+\.(?:test|spec)\.|\n\s*FAIL\s+|^AssertionError: expected .* to (?:be|equal)\b/m.test(out) || /Tests\s+\d+\s+failed/.test(out) || /^\s*●\s+\S/m.test(out)
  const hasTsc = /^.+?\(\d+,\d+\):\s+error\s+TS\d+:/m.test(out)
  const hasEslint = /^\s+\d+:\d+\s+(?:error|warning)\s+\S/m.test(out) || /^.+?:\d+:\d+:\s*\S.*\n/m.test(out) && /\.(?:[cm]?[jt]sx?)$/m.test(out)
  const hasGenericLint = /^\s*❌/m.test(out)

  let result = null
  let runner = runnerHint || 'unknown'

  if (hasSpec || hasTap) {
    runner = hasSpec ? 'node-spec' : 'node-tap'
    const spec = hasSpec ? parseNodeSpec(out, cwd) : { failures: [], passed_count: null }
    const tap = hasTap ? parseNodeTap(out, cwd) : { failures: [], passed_count: null }
    // 两套 reporter 同时在场：按 name 合并（spec 详情优先，TAP 补缺）
    const merged = []
    const byName = new Map()
    for (const f of spec.failures) { byName.set(nameKey(f.test_name), f); merged.push(f) }
    for (const f of tap.failures) {
      const k = nameKey(f.test_name)
      const prev = byName.get(k)
      if (!prev) { byName.set(k, f); merged.push(f); continue }
      for (const key of ['location', 'error_type', 'message', 'expected', 'actual', 'root_cause']) {
        if ((prev[key] == null || prev[key] === '') && f[key] != null && f[key] !== '') prev[key] = f[key]
      }
    }
    const passed = spec.passed_count ?? tap.passed_count ?? null
    const total = Math.max(merged.length, spec.declared_failed ?? 0)
    result = { runner, failures: merged.slice(0, MAX_FAILURES), failures_total: total, passed_count: passed }
    if (merged.length === 0) result = null
  } else if (hasPytest) {
    runner = 'pytest'
    result = parsePytest(out, cwd)
  } else if (hasVitestJest) {
    runner = /vitest/i.test(out) || /❯/.test(out) ? 'vitest' : 'jest'
    result = parseVitestJest(out, cwd)
  } else if (hasTsc) {
    runner = 'tsc'
    result = parseTsc(out, cwd)
  } else if (hasEslint) {
    runner = 'eslint'
    result = parseEslint(out, cwd)
  } else if (hasGenericLint) {
    runner = 'lint'
    result = parseGenericLintSummary(out, cwd)
  }

  let extraction = 'structured'
  if (!result || !result.failures || result.failures.length === 0) {
    const h = hasPytest ? parsePytest(out, cwd) : (hasEslint ? parseEslint(out, cwd) : parseHeuristic(out, cwd))
    if (h.failures && h.failures.length > 0) {
      result = h
      extraction = 'heuristic'
      if (runner === 'unknown') runner = 'shell'
    } else {
      return { runner: runner === 'unknown' ? 'unknown' : runner, extraction: 'raw-only', failures: [], failures_total: 0, passed_count: null, truncated: false }
    }
  }

  const failures = (result.failures || []).slice(0, MAX_FAILURES)
  const total = Math.max(0, Number(result.failures_total) || failures.length)
  return {
    runner,
    extraction,
    failures,
    failures_total: total,
    passed_count: result.passed_count ?? null,
    truncated: total > failures.length,
  }
}

// ── 对外：归一诊断结构 ──────────────────────────────────────────────────────

function itemIsFailed(it) {
  if (!it || typeof it !== 'object') return false
  if (it.status === 'failed') return true
  if (it.status === 'executed' || it.status === 'passed') return typeof it.exitCode === 'number' && it.exitCode !== 0
  if (it.status === 'skipped') return false
  return typeof it.exitCode === 'number' && it.exitCode !== 0
}

/**
 * 构造归一化的诊断对象（schema 1）。缺证据字段显式 null 并登记 unknowns；attribution 无证据固定 unknown。
 * @param {{ change?: string|null, runId?: string|null, ranAt?: string|null, resultPath?: string|null, items?: Array<object>, attribution?: object|null }} opts
 */
export function buildVerifyFailureDiagnosis({ change = null, runId = null, ranAt = null, resultPath = null, items = [], attribution = null } = {}) {
  const list = Array.isArray(items) ? items.filter((x) => x && typeof x === 'object') : []
  const failed = []
  const passedItems = []
  for (const it of list) {
    const failedItem = itemIsFailed(it)
    if (!failedItem) {
      if (it.status === 'skipped') continue
      passedItems.push({
        name: it.name ?? 'unknown',
        command: it.command ?? null,
        ...(it.logPath || it.log_path ? { log_path: it.logPath ?? it.log_path } : {}),
        ...(it.passedCount != null ? { passed_count: it.passedCount } : {}),
      })
      continue
    }
    const output = typeof it.output === 'string' ? it.output : (it.outputFull || it.outputTail || '')
    const x = extractFailureEntries(output, { cwd: it.cwd || '', runnerHint: it.runnerHint || null })
    const kind = classifyFailureKind({ exitCode: it.exitCode ?? null, signal: it.signal ?? null, timedOut: !!it.timedOut, output, error: it.error || null })
    const failures = x.failures || []
    const unknowns = []
    if (!failures.length) unknowns.push('failures')
    for (const key of ['test_name', 'location', 'error_type', 'message', 'expected', 'actual', 'root_cause']) {
      if (!failures.some((f) => f[key] != null && f[key] !== '')) unknowns.push(key)
    }
    const item = {
      name: it.name ?? 'unknown',
      kind: it.kind ?? it.name ?? 'unknown',
      command: it.command ?? null,
      cwd: it.cwd ?? null,
      exit_code: it.exitCode ?? null,
      signal: it.signal ?? null,
      timed_out: !!it.timedOut,
      duration_ms: typeof it.durationMs === 'number' ? it.durationMs : null,
      failure_kind: kind,
      extraction: x.extraction,
      runner: x.runner,
      failures,
      failures_total: x.failures_total,
      passed_count: x.passed_count,
      log_path: it.logPath ?? it.log_path ?? null,
      result_path: it.resultPath ?? it.result_path ?? resultPath ?? null,
      reproduce_command: typeof it.command === 'string' && it.command.trim() ? it.command : null,
      unknowns: [...new Set(unknowns)],
      ...(Array.isArray(it.failureFiles) && it.failureFiles.length ? { failure_files: it.failureFiles.slice(0, 10) } : {}),
    }
    failed.push(item)
  }
  let summary
  if (failed.length === 0) {
    summary = '无失败项'
  } else {
    const names = failed.map((i) => `${i.name}（exit ${i.exit_code ?? 'null'}）`).join('、')
    let firstDesc = ''
    const first = failed.find((i) => i.failures && i.failures.length)
    if (first) {
      const f = first.failures[0]
      const title = f.test_name || f.message || ''
      firstDesc = `${title}${f.location ? ` @ ${f.location}` : ''}${f.message && f.test_name ? ` — ${f.message}` : ''}`
    }
    const total = failed.reduce((n, i) => n + (i.failures_total || 0), 0)
    const passDesc = passedItems.length ? `｜已通过 ${passedItems.length} 项：${passedItems.slice(0, 5).map((p) => p.name).join('、')}` : ''
    summary = clip(`${names} 失败${total ? `｜${total} 失败` : ''}${firstDesc ? `｜首错：${firstDesc}` : ''}${passDesc}`, MAX_SUMMARY)
  }
  const attr = attribution && typeof attribution === 'object'
    ? {
      verdict: typeof attribution.verdict === 'string' && attribution.verdict ? attribution.verdict : 'unknown',
      confidence: typeof attribution.confidence === 'string' && attribution.confidence ? attribution.confidence : 'unknown',
      evidence: Array.isArray(attribution.evidence) ? attribution.evidence.slice(0, 5) : [],
    }
    : { verdict: 'unknown', confidence: 'unknown', evidence: [] }
  return {
    schema: VERIFY_DIAGNOSIS_SCHEMA,
    change: change ?? null,
    run_id: runId ?? null,
    ran_at: ranAt ?? null,
    summary,
    items: failed,
    passed_items: passedItems,
    attribution: attr,
  }
}

/**
 * 人类可读诊断行（首行之外追加；≤ ~12 行）。复现命令与恢复命令分列。
 * @param {object} diagnosis
 * @param {{ change?: string|null, resumeCommand?: string|null, maxFailures?: number }} [opts]
 * @returns {string[]}
 */
export function formatVerifyFailureLines(diagnosis, { change = null, resumeCommand = null, maxFailures = 3 } = {}) {
  const diag = diagnosis && typeof diagnosis === 'object' ? diagnosis : {}
  const items = Array.isArray(diag.items) ? diag.items : []
  if (!items.length) return []
  const lines = []
  const headParts = items.map((it) => {
    const cmd = it.command ? clip(it.command, 60) : '?'
    const stats = [
      typeof it.passed_count === 'number' ? `${it.passed_count} 通过` : null,
      it.failures_total ? `${it.failures_total} 失败` : null,
    ].filter(Boolean).join(' ')
    return `${it.name}（${it.failure_kind === 'timeout' ? '超时' : it.failure_kind === 'no-output' ? '无输出' : `exit ${it.exit_code ?? '?'}`}${stats ? `，${stats}` : ''}；${cmd}）`
  })
  lines.push(`❌ 验证失败｜${headParts.join('；')}`)
  const totalFailures = items.reduce((n, it) => n + (it.failures_total || (it.failures ? it.failures.length : 0)), 0)
  let shown = 0
  for (const it of items) {
    for (const f of (it.failures || [])) {
      if (shown >= maxFailures) break
      shown++
      const title = f.test_name || f.message || it.name
      lines.push(`   失败 ${shown}/${totalFailures || shown}：${title}${f.location ? ` @ ${f.location}` : ''}`)
      const bits = []
      if (f.error_type || f.message) bits.push(`${f.error_type ? `${f.error_type}${f.message ? ': ' : ''}` : ''}${f.message || ''}`)
      if (f.expected != null || f.actual != null) bits.push(`预期 ${f.expected ?? 'unknown'} / 实际 ${f.actual ?? 'unknown'}`)
      if (bits.length) lines.push(`      断言：${bits.join('｜')}`)
      if (f.root_cause) lines.push(`      底层错误：${f.root_cause}`)
    }
    if (shown >= maxFailures) break
  }
  if (totalFailures > shown) lines.push(`   …其余 ${totalFailures - shown} 条失败见证据文件 diagnosis（failures_total=${totalFailures}）`)
  // 失败但未抽到条目的项：标明 extraction 与入口
  for (const it of items) {
    if (!it.failures || it.failures.length === 0) {
      lines.push(`   ${it.name}：未能结构化提取（${it.extraction || 'raw-only'}；failure_kind=${it.failure_kind}）——原始输出见证据文件 output_tail/raw 字段`)
    }
  }
  const passed = Array.isArray(diag.passed_items) ? diag.passed_items : []
  if (passed.length) {
    const desc = passed.slice(0, 5).map((p) => `${p.name}${p.command ? `（${clip(p.command, 60)}）` : ''}`).join('｜')
    lines.push(`   已通过：${desc}${passed.length > 5 ? ` 等 ${passed.length} 项` : ''}`)
  }
  const resultPath = (items.find((i) => i.result_path) || {}).result_path || null
  if (resultPath) {
    lines.push(`   证据：${resultPath}${diag.run_id ? `（run ${diag.run_id}${diag.ran_at ? `，${diag.ran_at}` : ''}）` : ''}`)
  } else if (diag.run_id) {
    lines.push(`   证据：run ${diag.run_id}（结果文件未落盘）`)
  }
  const repro = [...new Set(items.map((i) => i.reproduce_command).filter((x) => typeof x === 'string' && x.trim()))]
  if (repro.length) lines.push(`   复现（只读直跑，不改状态）：${repro.slice(0, 2).map((c) => clip(c, 120)).join('；')}`)
  const resume = resumeCommand || (change ? `sillyspec flow done --change ${change}` : null)
  if (resume) lines.push(`   恢复（修好后重跑）：${resume}`)
  const attr = diag.attribution && typeof diag.attribution === 'object' ? diag.attribution : { verdict: 'unknown', confidence: 'unknown', evidence: [] }
  const verdict = attr.verdict || 'unknown'
  lines.push(`   归属：${verdict}${verdict === 'unknown' ? '（无归属证据）' : `（置信 ${attr.confidence || 'unknown'}）`}`)
  return lines
}

/**
 * 给 flow-state 的紧凑摘要（单行 ≤400 字符）：失败项、run_id、at、result_path、摘要。
 * @param {object} diagnosis
 * @returns {{ run_id: string|null, at: string|null, failed_items: string[], summary: string, result_path: string|null }|null}
 */
export function summarizeVerifyFailure(diagnosis) {
  const diag = diagnosis && typeof diagnosis === 'object' ? diagnosis : null
  if (!diag || !Array.isArray(diag.items) || diag.items.length === 0) return null
  const first = diag.items[0]
  const f = (first.failures && first.failures[0]) || null
  const firstDesc = f ? `${f.test_name || f.message || ''}${f.location ? ` @ ${f.location}` : ''}${f.message && f.test_name ? ` — ${f.message}` : ''}` : ''
  const summary = clip(`${diag.summary || `${first.name} 失败`}`, MAX_SUMMARY)
  const resultPath = diag.items.find((i) => i.result_path)?.result_path || null
  return {
    run_id: diag.run_id ?? null,
    at: diag.ran_at ?? null,
    failed_items: diag.items.map((i) => i.name),
    summary,
    result_path: resultPath,
    ...(firstDesc ? { first_failure: clip(firstDesc, 200) } : {}),
  }
}
