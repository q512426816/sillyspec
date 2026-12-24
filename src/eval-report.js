/**
 * eval-report.js — Agent 工作流效率评估工具（2026-12-24-agent-eval-harness C1）
 *
 * 读会话日志 JSONL → 生成《Agent 工作流效率评估报告》。
 * 项目 / 语言 / 框架无关：只认通用 JSONL 事件结构（message.content 的 tool_use / tool_result / usage），
 * 不内置任何项目路径、语言或框架假设。判定不了的行为标「待人工复核」，不直接判 fail。
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const EVAL_REPORT_SCHEMA_VERSION = 1

export const EVAL_REPORT_USAGE = [
  '用法: sillyspec eval-report --input <会话日志文件或目录> [--type <micro|v3|full|master>] [--baseline <json>] [--source-root <dir>] [--json]',
  '',
  '  --input <path>       必填：会话日志 JSONL 文件，或含 JSONL 的目录（平台导出 ZIP 解压后目录）',
  '  --type <类型>        变更类型标签（默认 unknown）',
  '  --baseline <json>    优化前基线 JSON（toolCalls / tokens 等）',
  '  --source-root <dir>  SillySpec 实现源码根（用于判定「工具源码读取」）',
  '  --json               输出 EvalReport JSON（默认输出 Markdown 报告）',
].join('\n')

function toPosix(p) {
  return String(p == null ? '' : p).replace(/\\/g, '/')
}

function parseJsonLine(text) {
  try {
    const obj = JSON.parse(text)
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj
  } catch {
    /* 非法行 → 调用方计入 ignoredLines */
  }
  return undefined
}

function timestampOf(entry) {
  if (!entry || typeof entry !== 'object') return null
  const raw = entry.timestamp ?? entry.ts ?? entry.time
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw)
    if (!Number.isNaN(parsed)) return parsed
  }
  return null
}

function contentBlocks(entry) {
  if (!entry || typeof entry !== 'object') return []
  const content = entry.message && typeof entry.message === 'object' ? entry.message.content : entry.content
  if (Array.isArray(content)) return content
  if (typeof content === 'string') return [{ type: 'text', text: content }]
  return []
}

function blockText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((x) => (typeof x === 'string' ? x : x && typeof x.text === 'string' ? x.text : ''))
      .join('\n')
  }
  if (content && typeof content === 'object' && typeof content.text === 'string') return content.text
  return ''
}

function isAssistantTurn(entry) {
  return !!entry && entry.type === 'assistant'
}

function isRealUserTurn(entry) {
  if (!entry || entry.type !== 'user') return false
  return !contentBlocks(entry).some((b) => b && b.type === 'tool_result')
}

function pathOfToolInput(input) {
  if (!input || typeof input !== 'object') return ''
  const p = input.file_path ?? input.path ?? ''
  return typeof p === 'string' ? p : ''
}

function isVerificationCommand(cmd) {
  return /(?:^|[\s;&|])(?:node\s+--test|npm\s+(?:run\s+)?test|npm\s+test|npx\s+(?:vitest|jest)|vitest|jest|pytest|uv\s+run\s+pytest|go\s+test|cargo\s+test|sillyspec\s+gate|test\/check-syntax\.mjs)/i.test(
    String(cmd || ''),
  )
}

function normalizeBaseline(baseline) {
  if (!baseline || typeof baseline !== 'object') return null
  const toolCalls = typeof baseline.toolCalls === 'number' ? baseline.toolCalls : null
  let tokens = null
  if (typeof baseline.tokens === 'number') tokens = baseline.tokens
  else if (typeof baseline.totalTokens === 'number') tokens = baseline.totalTokens
  else if (typeof baseline.inputTokens === 'number' || typeof baseline.outputTokens === 'number') {
    tokens = (Number(baseline.inputTokens) || 0) + (Number(baseline.outputTokens) || 0)
  }
  if (toolCalls === null && tokens === null) return null
  return { toolCalls, tokens }
}

function pctDelta(cur, base) {
  if (typeof base !== 'number' || base === 0) return null
  return Math.round(((cur - base) / base) * 100)
}

/**
 * 解析单个 JSONL 会话日志文件。
 * @param {string} filePath
 * @returns {{ entries: object[], ignoredLines: number, files: string[] }}
 */
export function parseSessionLogFile(filePath) {
  const entries = []
  let ignoredLines = 0
  let raw = ''
  try {
    raw = readFileSync(filePath, 'utf8')
  } catch {
    return { entries, ignoredLines, files: [String(filePath)] }
  }
  for (const line of raw.split(/\r?\n/)) {
    const text = line.trim()
    if (!text) continue
    const obj = parseJsonLine(text)
    if (obj !== undefined) entries.push(obj)
    else ignoredLines += 1
  }
  return { entries, ignoredLines, files: [String(filePath)] }
}

/**
 * 递归读取目录下全部 .jsonl 会话日志并合并。
 * @param {string} dirPath
 * @returns {{ entries: object[], ignoredLines: number, files: string[] }}
 */
export function parseSessionLogDir(dirPath) {
  const files = []
  const walk = (p) => {
    let st
    try {
      st = statSync(p)
    } catch {
      return
    }
    if (st.isDirectory()) {
      let names = []
      try {
        names = readdirSync(p)
      } catch {
        return
      }
      for (const name of names.slice().sort()) {
        if (name.startsWith('.')) continue
        const child = join(p, name)
        let cst
        try {
          cst = statSync(child)
        } catch {
          continue
        }
        if (cst.isDirectory()) walk(child)
        else if (/\.jsonl$/i.test(name)) files.push(child)
      }
    } else if (/\.jsonl$/i.test(p)) {
      files.push(p)
    }
  }
  walk(dirPath)
  const entries = []
  let ignoredLines = 0
  for (const f of files) {
    const one = parseSessionLogFile(f)
    entries.push(...one.entries)
    ignoredLines += one.ignoredLines
  }
  return { entries, ignoredLines, files }
}

/**
 * 从会话日志条目构建 EvalReport（纯函数）。
 * @param {{ entries?: object[], changeType?: string, baseline?: object|null, sourceRoot?: string|null, ignoredLines?: number }} opts
 */
export function buildEvalReport({ entries = [], changeType = 'unknown', baseline = null, sourceRoot = null, ignoredLines = 0 } = {}) {
  const list = Array.isArray(entries) ? entries : []
  const toolUses = []
  const usesById = new Map()
  const toolResults = new Map()
  let inputTokens = 0
  let outputTokens = 0
  let minTs = null
  let maxTs = null
  let userWaitTotal = 0
  let userWaitAny = false
  let cliTotal = 0
  let cliAny = false
  let prevEntry = null

  for (const entry of list) {
    const ts = timestampOf(entry)
    if (ts !== null) {
      if (minTs === null || ts < minTs) minTs = ts
      if (maxTs === null || ts > maxTs) maxTs = ts
    }
    const usage = entry && entry.message && entry.message.usage ? entry.message.usage : entry && entry.usage
    if (usage && typeof usage === 'object') {
      if (typeof usage.input_tokens === 'number') inputTokens += usage.input_tokens
      if (typeof usage.output_tokens === 'number') outputTokens += usage.output_tokens
    }
    if (prevEntry && isAssistantTurn(prevEntry) && isRealUserTurn(entry)) {
      const t0 = timestampOf(prevEntry)
      if (t0 !== null && ts !== null && ts >= t0) {
        userWaitTotal += ts - t0
        userWaitAny = true
      }
    }
    for (const b of contentBlocks(entry)) {
      if (!b || typeof b !== 'object') continue
      if (b.type === 'tool_use' && typeof b.name === 'string') {
        const u = { id: b.id ?? null, name: b.name, input: b.input && typeof b.input === 'object' ? b.input : {}, ts }
        toolUses.push(u)
        if (u.id) usesById.set(u.id, u)
      } else if (b.type === 'tool_result') {
        const id = b.tool_use_id ?? null
        const text = blockText(b.content)
        toolResults.set(id, { isError: b.is_error === true || (entry && entry.is_error === true), text })
        const u = id ? usesById.get(id) : null
        if (u && u.name === 'Bash' && u.ts !== null && ts !== null && ts >= u.ts) {
          const cmd = typeof u.input.command === 'string' ? u.input.command : ''
          if (/\bsillyspec\b/.test(cmd)) {
            cliTotal += ts - u.ts
            cliAny = true
          }
        }
      }
    }
    prevEntry = entry
  }

  const rootNorm = sourceRoot ? toPosix(resolve(String(sourceRoot))).replace(/\/+$/, '') : null
  let sourceReads = 0
  for (const u of toolUses) {
    if (u.name !== 'Read' && u.name !== 'Grep' && u.name !== 'Glob') continue
    const p = pathOfToolInput(u.input)
    if (!p) continue
    const np = toPosix(p)
    const hit = rootNorm
      ? np === rootNorm || np.startsWith(rootNorm + '/')
      : /(?:^|\/)sillyspec\/src\//.test(np) || /(?:^|\/)node_modules\/sillyspec\//.test(np)
    if (hit) sourceReads += 1
  }

  const verifyCounts = new Map()
  for (const u of toolUses) {
    if (u.name !== 'Bash') continue
    const cmd = typeof u.input.command === 'string' ? u.input.command.trim() : ''
    if (!cmd || !isVerificationCommand(cmd)) continue
    verifyCounts.set(cmd, (verifyCounts.get(cmd) || 0) + 1)
  }
  let duplicateVerifications = 0
  for (const n of verifyCounts.values()) if (n > 1) duplicateVerifications += n - 1

  let badParams = 0
  for (const u of toolUses) {
    if (u.name !== 'Bash' || !u.id) continue
    const cmd = typeof u.input.command === 'string' ? u.input.command : ''
    if (!/\bsillyspec\b/.test(cmd)) continue
    const r = toolResults.get(u.id)
    if (r && (r.isError || /参数错误|未知命令|unknown (?:option|command)|invalid option|unrecognized|用法[:：]/i.test(r.text))) {
      badParams += 1
    }
  }

  const wastedQuestions = 0
  const askCount = toolUses.filter((u) => u.name === 'AskUserQuestion').length
  const needsHumanReview = []
  if (ignoredLines > 0) needsHumanReview.push(`有 ${ignoredLines} 行会话日志无法解析，已忽略`)
  if (askCount > 0) needsHumanReview.push(`AskUserQuestion ${askCount} 次——是否属无决策价值问询需人工复核`)
  if (sourceReads > 0) needsHumanReview.push(`工具源码读取 ${sourceReads} 次——请确认是否为必要阅读`)
  if (duplicateVerifications > 0) needsHumanReview.push(`重复验证 ${duplicateVerifications} 次——请确认是否为失败后必要重测`)

  const anomalyCount = sourceReads + duplicateVerifications + badParams + wastedQuestions
  let verdict = 'pass'
  let blockReason = null
  if (anomalyCount > 0) {
    verdict = 'fail'
    blockReason = `异常行为合计 ${anomalyCount} 次（工具源码读取 ${sourceReads} / 重复验证 ${duplicateVerifications} / 错误参数 ${badParams} / 无效询问 ${wastedQuestions}）`
  } else if (needsHumanReview.length > 0) {
    verdict = 'needs_human_review'
  }

  const base = normalizeBaseline(baseline)
  const baselineComparison = base
    ? {
        toolCallsDelta: pctDelta(toolUses.length, base.toolCalls),
        tokenDelta: pctDelta(inputTokens + outputTokens, base.tokens),
      }
    : null

  return {
    schemaVersion: EVAL_REPORT_SCHEMA_VERSION,
    changeType: String(changeType || 'unknown'),
    durationMs: minTs !== null && maxTs !== null ? Math.max(0, maxTs - minTs) : null,
    userWaitMs: userWaitAny ? userWaitTotal : null,
    cliMs: cliAny ? cliTotal : null,
    toolCalls: toolUses.length,
    inputTokens,
    outputTokens,
    anomalies: { sourceReads, duplicateVerifications, badParams, wastedQuestions },
    baselineComparison,
    verdict,
    blockReason,
    needsHumanReview,
  }
}

/** 渲染 EvalReport JSON。 */
export function renderEvalReportJson(report) {
  return JSON.stringify(report, null, 2)
}

/** 渲染《Agent 工作流效率评估报告》Markdown。 */
export function renderEvalReportMarkdown(report) {
  const r = report || {}
  const an = r.anomalies || {}
  const lines = []
  lines.push('# Agent 工作流效率评估报告')
  lines.push('')
  lines.push(`- 变更类型：${r.changeType ?? 'unknown'}`)
  lines.push(`- 全程耗时：${r.durationMs == null ? '待人工复核' : `${r.durationMs}ms`}`)
  lines.push(`- 用户等待：${r.userWaitMs == null ? '待人工复核' : `${r.userWaitMs}ms`}`)
  lines.push(`- CLI 执行耗时：${r.cliMs == null ? '待人工复核' : `${r.cliMs}ms`}`)
  lines.push(`- AI 工具调用：${r.toolCalls ?? 0} 次`)
  lines.push(`- 输入 Token：${r.inputTokens ?? 0}`)
  lines.push(`- 输出 Token：${r.outputTokens ?? 0}`)
  lines.push('')
  lines.push('## 异常行为')
  lines.push(`- 工具源码读取：${an.sourceReads ?? 0} 次`)
  lines.push(`- 重复验证：${an.duplicateVerifications ?? 0} 次`)
  lines.push(`- 错误参数：${an.badParams ?? 0} 次`)
  lines.push(`- 无效询问：${an.wastedQuestions ?? 0} 次`)
  lines.push('')
  if (r.baselineComparison) {
    const bc = r.baselineComparison
    lines.push('## 与优化前基线比较')
    lines.push(`- 工具调用：${bc.toolCallsDelta == null ? '无基线' : `${bc.toolCallsDelta}%`}`)
    lines.push(`- Token 消耗：${bc.tokenDelta == null ? '无基线' : `${bc.tokenDelta}%`}`)
    lines.push('')
  }
  lines.push('## 验收结论')
  lines.push(`- verdict：${r.verdict ?? 'unknown'}`)
  if (r.blockReason) lines.push(`- 阻断原因：${r.blockReason}`)
  if (Array.isArray(r.needsHumanReview) && r.needsHumanReview.length > 0) {
    lines.push('- 待人工复核：')
    for (const item of r.needsHumanReview) lines.push(`  - ${item}`)
  }
  return lines.join('\n')
}

/**
 * CLI 入口：`sillyspec eval-report ...`。
 * @param {string} _dir
 * @param {string[]} args
 * @param {{ json?: boolean }} opts
 * @returns {Promise<number>}
 */
export async function cmdEvalReport(_dir, args = [], opts = {}) {
  const argv = Array.isArray(args) ? args : []
  const valueOf = (flag) => {
    const i = argv.indexOf(flag)
    if (i < 0) return null
    const v = argv[i + 1]
    return typeof v === 'string' && !v.startsWith('--') ? v : null
  }
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(EVAL_REPORT_USAGE)
    return 0
  }
  const input = valueOf('--input')
  const changeType = valueOf('--type') || 'unknown'
  const baselinePath = valueOf('--baseline')
  const sourceRoot = valueOf('--source-root')
  if (!input) {
    console.error('❌ eval-report 缺 --input <会话日志文件或目录>')
    console.error(EVAL_REPORT_USAGE)
    return 2
  }
  let st
  try {
    st = statSync(input)
  } catch {
    console.error(`❌ eval-report 输入不存在: ${input}`)
    return 2
  }
  const parsed = st.isDirectory() ? parseSessionLogDir(input) : parseSessionLogFile(input)
  let baseline = null
  if (baselinePath) {
    try {
      baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
    } catch {
      console.error(`❌ eval-report 基线 JSON 读取/解析失败: ${baselinePath}`)
      return 2
    }
  }
  const report = buildEvalReport({
    entries: parsed.entries,
    changeType,
    baseline,
    sourceRoot,
    ignoredLines: parsed.ignoredLines,
  })
  if (opts.json) process.stdout.write(renderEvalReportJson(report) + '\n')
  else console.log(renderEvalReportMarkdown(report))
  return 0
}
