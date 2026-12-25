/**
 * eval-report.js — Agent 工作流效率评估工具（2026-12-24-agent-eval-harness C1；2026-12-25 合并后复核返修 FR-01/FR-02）
 *
 * 读会话日志 → 生成《Agent 工作流效率评估报告》。两类输入（parseSessionInput 统一分发）：
 *   - 本地 JSONL（Claude Code transcript 形态：message.content 的 tool_use / tool_result / usage）；
 *   - SillyHub 平台会话导出 full 档（`<标题>_<id8>/full.json`：logs[].channel=tool_call|stdout|user_input + runs[] token）。
 * 项目 / 语言 / 框架无关；判定不了的行为标「待人工复核」，不直接判 fail；无有效输入不得判 pass（fail + exit 2）。
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, resolve, basename } from 'node:path'
import yaml from 'js-yaml'
import { REASON_CODES } from './cli-result.js'

export const EVAL_REPORT_SCHEMA_VERSION = 2

/** SillyHub 会话导出 full JSON 的 export_version（识别信号之一；其他版本进人工复核） */
export const PLATFORM_EXPORT_VERSION = 1
const PLATFORM_EXPORT_LABEL = `export_version=${PLATFORM_EXPORT_VERSION}`

export const EVAL_REPORT_USAGE = [
  '用法: sillyspec eval-report --input <会话日志文件或目录> [--type <micro|v3|full|master>] [--baseline <json>] [--source-root <dir>] [--project-root <dir>] [--cross-check <jsonl|dir>] [--json]',
  '',
  '  --input <path>        必填：会话日志 JSONL 文件，或含 JSONL / 平台导出 full.json 的目录（导出 ZIP 解压后目录）',
  '  --type <类型>        变更类型标签（默认 unknown）',
  '  --baseline <json>    优化前基线 JSON（toolCalls / tokens 等）',
  '  --source-root <dir>  SillySpec 实现源码根（用于判定「工具源码读取」）',
  '  --project-root <dir> 项目根（派生验证命令：package.json scripts / .sillyspec/local.yaml；缺省 cwd）',
  '  --cross-check <path> 交叉验证输入（另一份 JSONL 或导出目录）：toolCalls / 工具名 / Token / 时间范围比对',
  '  --json               输出 EvalReport JSON（默认输出 Markdown 报告）',
  '  退出码：0=评估完成（verdict 见报告）；2=用法错 / 无有效输入（verdict=fail，blockReason=no_valid_input）',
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

// ───────────────────────────── 分类与派生（2026-12-25 FR-02，D-004@v2） ─────────────────────────────

/** 用法/参数族（REASON_CODES 真实码表的 family；不手抄码子集） */
const USAGE_FAMILIES = new Set(['usage', 'change'])
/** 代码变更工具：两次同款验证之间出现即视为合理重测（不计重复） */
const CODE_CHANGE_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit'])
const TEST_SUMMARY_RE = /Test Files|tests?\s+(?:passed|failed)|✓ .*test|\d+\s+passing|\d+\s+tests?\s+passed/i
const FLOW_DONE_RE = /\bsillyspec\s+flow\s+done\b(?:.*?--change\s+(\S+))?/i
/** 是否 sillyspec CLI 命令：规范化后以 `sillyspec` 为命令首词（`.sillyspec/` 路径子串不算——独立评审 B-001，防 cat/ls/git 误伤进人工复核） */
function isSillyspecCommand(cmd) {
  return /^sillyspec\b/.test(normalizeCommand(cmd))
}

/**
 * 单条 CLI 结果分类：ok | usage_error | verification_failure | blocked | unknown。
 * 只认结构化信号：① 契约首行「⛔ 阻断 [code]」查 REASON_CODES；② --json 尾块 sillyspec_result.reason_code 同映射；
 * ③ isError ∧ 进程 exit 2 形态 → usage_error；④ isError 无信号 → unknown（人工复核）；
 * ⑤ is_error 缺席（平台导出）∧ sillyspec/派生验证命令 ∧ 无标记 → unknown；其余 → ok。
 * help 正常输出（含「用法:」）不再命中。
 */
export function classifyCliResult({ cmd = '', text = '', isError = false, verificationSet = null } = {}) {
  const t = String(text || '')
  let code = null
  const m = /^\s*⛔ 阻断 \[(\w+)\]/m.exec(t)
  if (m) code = m[1]
  if (!code) {
    const j = /^\{"sillyspec_result":.*\}\s*$/m.exec(t)
    if (j) { try { code = (JSON.parse(j[0]).sillyspec_result || {}).reason_code || null } catch { /* 尾块损坏按无码 */ } }
  }
  if (code) {
    const meta = REASON_CODES[code]
    if (!meta) return 'unknown'
    if (USAGE_FAMILIES.has(meta.family)) return 'usage_error'
    // gate 族（gate_failed / test_failed / verify_*）= 阶段门与实测失败——披露为验证失败，不计参数错误
    if (meta.family === 'gate') return 'verification_failure'
    return 'blocked'
  }
  if (isError === true) return /(Exit code|exit code|退出码)\s*[:：]?\s*2\b/.test(t) ? 'usage_error' : 'unknown'
  if (isError === null) {
    const c = String(cmd || '')
    const derived = verificationSet instanceof Set && verificationSet.has(normalizeCommand(c))
    return (isSillyspecCommand(c) || derived) ? 'unknown' : 'ok'
  }
  return 'ok'
}

/** 命令规范化：去 cd 前缀 / 尾部重定向与管道 / 折叠空白 / 剥 npx·npm exec·yarn 前缀 */
export function normalizeCommand(cmd) {
  let s = String(cmd == null ? '' : cmd).replace(/\r?\n/g, ' ').trim()
  s = s.replace(/^cd\s+(?:"[^"]*"|'[^']*'|[^\s&|]+)\s*&&\s*/, '')
  s = s.replace(/\s+2>&1/g, '')
  for (let i = 0; i < 3; i++) s = s.replace(/\s*\|\s*(?:tail|head|grep|tee|sort|wc)\b[^|]*$/i, '')
  s = s.replace(/\s*(?:>>?|2>)\s*\S+\s*$/, '')
  s = s.replace(/^(?:npx|npm\s+exec|yarn)\s+/, '')
  return s.replace(/\s+/g, ' ').trim()
}

/** 工具族：首个可执行词；解释器族带第二词（node --test / python -m … / npm test） */
function toolFamilyOf(normalizedCmd) {
  const toks = String(normalizedCmd || '').split(' ').filter(Boolean)
  if (toks.length === 0) return ''
  const head = toks[0]
  if (['node', 'python', 'python3', 'uv', 'npm', 'yarn', 'pnpm', 'bun', 'deno', 'go', 'cargo'].includes(head)) return `${head} ${toks[1] || ''}`.trim()
  return head
}

/** 命令中的文件目标集（含路径分隔或扩展名的 token） */
function fileTargetsOf(normalizedCmd) {
  const out = new Set()
  for (const t of String(normalizedCmd || '').split(' ')) {
    if (/[\\/]|\.[A-Za-z0-9]{1,6}$/.test(t) && !/^--?/.test(t)) out.add(t)
  }
  return out
}

function readYamlSafe(p) {
  try { return yaml.load(readFileSync(p, 'utf8')) } catch { return null }
}

/**
 * 项目自声明验证命令派生（非工具词表）：
 *   .sillyspec/local.yaml commands.{test,lint,metrics}.command ∪ checks.*.command
 *   ∪ package.json scripts 名为 test / test:* / lint* / check*（npm 生命周期约定）
 *   ∪ <specDir>/changes 递归目录下各 flow-state.yaml 的 verify_plan.items[].command（SillySpec 记录源，按变更名归集）。
 * @returns {{ commands: string[], plansByChange: Record<string, string[]> }}
 */
export function deriveVerificationCommands({ projectRoot = null, specDir = null } = {}) {
  const commands = new Set()
  const plansByChange = {}
  const root = projectRoot ? resolve(String(projectRoot)) : null
  const spec = specDir ? resolve(String(specDir)) : (root ? join(root, '.sillyspec') : null)
  if (root) {
    try {
      const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
      const scripts = pkg && pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {}
      for (const [name, cmd] of Object.entries(scripts)) {
        if (typeof cmd !== 'string' || !cmd.trim()) continue
        if (name === 'test' || /^test:/.test(name) || /^lint/.test(name) || /^check/.test(name)) commands.add(normalizeCommand(cmd))
      }
    } catch { /* 无 package.json */ }
  }
  if (spec && existsSync(join(spec, 'local.yaml'))) {
    const ly = readYamlSafe(join(spec, 'local.yaml'))
    const cmds = ly && ly.commands && typeof ly.commands === 'object' ? ly.commands : {}
    for (const k of ['test', 'lint', 'metrics']) {
      const c = cmds[k]
      const cmd = c && typeof c === 'object' ? c.command : c
      if (typeof cmd === 'string' && cmd.trim() && c && c.available !== 'unavailable') commands.add(normalizeCommand(cmd))
    }
    const checks = ly && ly.checks && typeof ly.checks === 'object' ? ly.checks : {}
    for (const v of Object.values(checks)) {
      if (v && typeof v === 'object' && typeof v.command === 'string' && v.command.trim()) commands.add(normalizeCommand(v.command))
    }
  }
  if (spec && existsSync(join(spec, 'changes'))) {
    const walk = (dir) => {
      let names = []
      try { names = readdirSync(dir) } catch { return }
      for (const name of names) {
        if (name.startsWith('.')) continue
        const child = join(dir, name)
        let st = null
        try { st = statSync(child) } catch { continue }
        if (st.isDirectory()) { walk(child); continue }
        if (name !== 'flow-state.yaml') continue
        const y = readYamlSafe(child)
        const items = y && y.verify_plan && Array.isArray(y.verify_plan.items) ? y.verify_plan.items : []
        const change = basename(dir)
        for (const it of items) {
          if (!it || typeof it.command !== 'string' || !it.command.trim()) continue
          const n = normalizeCommand(it.command)
          commands.add(n)
          ;(plansByChange[change] ||= []).push(n)
        }
      }
    }
    walk(join(spec, 'changes'))
  }
  return { commands: [...commands], plansByChange }
}

/** 两份报告交叉验证（toolCalls / 工具名多重集 / Token / 首末时间范围） */
export function crossCheckReports(a, b) {
  const diffs = []
  const A = a || {}
  const B = b || {}
  if ((A.toolCalls ?? 0) !== (B.toolCalls ?? 0)) diffs.push(`toolCalls: ${A.toolCalls ?? 0} vs ${B.toolCalls ?? 0}`)
  const namesA = A.toolNames || {}
  const namesB = B.toolNames || {}
  for (const k of new Set([...Object.keys(namesA), ...Object.keys(namesB)])) {
    if ((namesA[k] || 0) !== (namesB[k] || 0)) diffs.push(`toolNames.${k}: ${namesA[k] || 0} vs ${namesB[k] || 0}`)
  }
  if ((A.inputTokens ?? 0) !== (B.inputTokens ?? 0)) diffs.push(`inputTokens: ${A.inputTokens ?? 0} vs ${B.inputTokens ?? 0}`)
  if ((A.outputTokens ?? 0) !== (B.outputTokens ?? 0)) diffs.push(`outputTokens: ${A.outputTokens ?? 0} vs ${B.outputTokens ?? 0}`)
  const ra = Array.isArray(A.timeRangeMs) ? A.timeRangeMs : null
  const rb = Array.isArray(B.timeRangeMs) ? B.timeRangeMs : null
  if (JSON.stringify(ra) !== JSON.stringify(rb)) diffs.push(`timeRangeMs: ${JSON.stringify(ra)} vs ${JSON.stringify(rb)}`)
  return { agree: diffs.length === 0, diffs }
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

// ───────────────────────────── 平台导出适配（2026-12-25 FR-01） ─────────────────────────────

/** 平台导出 full.json 识别信号：export_version 为整数 ∧ logs 为数组（fail-closed：不识别→不是导出） */
export function isPlatformExport(obj) {
  return !!obj && typeof obj === 'object' && !Array.isArray(obj)
    && Number.isInteger(obj.export_version) && Array.isArray(obj.logs)
}

function parseToolCallContent(text) {
  try {
    const c = JSON.parse(text)
    return c && typeof c === 'object' && !Array.isArray(c) ? c : null
  } catch {
    return null
  }
}

/**
 * SillyHub 平台导出 full.json → 通用事件流（与本地 JSONL 同形：assistant/tool_use、user/tool_result、user/text）。
 *   - channel=tool_call：content_redacted 为 JSON {tool,args,tool_use_id,timestamp,status,success} → assistant/tool_use；
 *     success===false 映射为该工具结果 isError=true（平台不另给结果行时仍可判失败）；
 *   - channel=stdout ∧ metadata.agent_event.event_type==='tool_result'：call_id ↔ tool_use_id，content 为结果文本，
 *     is_error 平台不携带 → null（评估器据此走「不确定→人工复核」而非猜测）；
 *   - channel=user_input：真实用户轮（附件标记行原样保留为文本）；
 *   - 其余 stdout（thinking/text）/stderr/system：只贡献时间范围，不产事件；
 *   - Token：runs[].input_tokens/output_tokens 求和（agent_event.usage 非零和另记，供双源交叉）。
 * @param {object} json
 * @returns {{ entries: object[], logs: number, toolCalls: number, userTurns: number, tokens: {input:number,output:number,source:'runs'}, agentEventUsage: {input:number,output:number,nonzero:boolean}, timeRange: {min:number|null,max:number|null}, truncated: boolean, droppedRows: number, exportVersion: number|null, unparsedToolCalls: number }}
 */
export function adaptPlatformExport(json) {
  const entries = []
  const logs = Array.isArray(json && json.logs) ? json.logs : []
  const runs = Array.isArray(json && json.runs) ? json.runs : []
  let toolCalls = 0
  let userTurns = 0
  let unparsedToolCalls = 0
  let minTs = null
  let maxTs = null
  let evIn = 0
  let evOut = 0
  let evNonzero = false
  const successById = new Map()
  const order = []
  const pushEntry = (e) => { entries.push(e); order.push(e) }
  for (const row of logs) {
    if (!row || typeof row !== 'object') continue
    const ts = timestampOf(row)
    if (ts !== null) {
      if (minTs === null || ts < minTs) minTs = ts
      if (maxTs === null || ts > maxTs) maxTs = ts
    }
    const md = row.metadata
    const ae = md && typeof md === 'object' && md.agent_event && typeof md.agent_event === 'object' ? md.agent_event : null
    if (ae && ae.usage && typeof ae.usage === 'object') {
      const i = Number(ae.usage.input_tokens) || 0
      const o = Number(ae.usage.output_tokens) || 0
      evIn += i; evOut += o
      if (i || o) evNonzero = true
    }
    const channel = row.channel
    if (channel === 'tool_call') {
      const c = parseToolCallContent(String(row.content_redacted || ''))
      if (!c) { unparsedToolCalls += 1; continue }
      const name = typeof c.tool === 'string' && c.tool ? c.tool : (typeof row.tool_kind === 'string' ? row.tool_kind : 'unknown')
      const id = typeof c.tool_use_id === 'string' && c.tool_use_id ? c.tool_use_id : (typeof ae?.call_id === 'string' ? ae.call_id : null)
      const input = c.args && typeof c.args === 'object' && !Array.isArray(c.args) ? c.args : {}
      toolCalls += 1
      if (id) successById.set(id, c.success !== false)
      pushEntry({ type: 'assistant', timestamp: ts, message: { content: [{ type: 'tool_use', id, name, input }] }, __platform: true })
    } else if (channel === 'stdout' && ae && ae.event_type === 'tool_result') {
      const text = typeof ae.content === 'string' ? ae.content : String(row.content_redacted || '').replace(/^\[TOOL_RESULT\]\s?/, '')
      pushEntry({ type: 'user', timestamp: ts, message: { content: [{ type: 'tool_result', tool_use_id: typeof ae.call_id === 'string' ? ae.call_id : null, content: text, is_error: null }] }, __platform: true })
    } else if (channel === 'user_input') {
      const text = String(row.content_redacted || '')
      if (text.trim()) {
        userTurns += 1
        pushEntry({ type: 'user', timestamp: ts, message: { content: [{ type: 'text', text }] }, __platform: true })
      }
    }
    // 其余 channel（thinking/text stdout、stderr、system、session_header、first_token…）：只贡献时间范围
  }
  // success:false 的 tool_call 若无对应结果行标记，补一条 isError 结果（有结果行时以结果行优先——下面不覆盖已有）
  const resultIds = new Set()
  for (const e of entries) {
    if (e.type !== 'user') continue
    for (const b of e.message.content) if (b.type === 'tool_result' && b.tool_use_id) resultIds.add(b.tool_use_id)
  }
  for (const e of entries) {
    if (e.type !== 'assistant') continue
    for (const b of e.message.content) {
      if (b.type === 'tool_use' && b.id && successById.get(b.id) === false && !resultIds.has(b.id)) {
        pushEntry({ type: 'user', timestamp: e.timestamp, message: { content: [{ type: 'tool_result', tool_use_id: b.id, content: '', is_error: true }] }, __platform: true })
        resultIds.add(b.id)
      }
    }
  }
  let inTok = 0
  let outTok = 0
  for (const r of runs) {
    if (!r || typeof r !== 'object') continue
    inTok += Number(r.input_tokens) || 0
    outTok += Number(r.output_tokens) || 0
  }
  return {
    entries,
    logs: logs.length,
    toolCalls,
    userTurns,
    tokens: { input: inTok, output: outTok, source: 'runs' },
    agentEventUsage: { input: evIn, output: evOut, nonzero: evNonzero },
    timeRange: { min: minTs, max: maxTs },
    truncated: json?.truncated === true,
    droppedRows: Number(json?.dropped_rows) || 0,
    exportVersion: Number.isInteger(json?.export_version) ? json.export_version : null,
    unparsedToolCalls,
  }
}

/**
 * 统一输入分发：文件 .jsonl → 本地 JSONL；文件/目录内 full.json（或任何 .json 命中平台导出信号）→ 平台导出；
 * 目录递归（跳过 `.` 前缀与 attachments/）收集两类。零可识别输入由调用方按 inputValid=false 处理。
 * @param {string} inputPath
 */
export function parseSessionInput(inputPath) {
  const sources = []
  const entries = []
  const files = []
  let ignoredLines = 0
  const tokens = { input: 0, output: 0, source: null }
  const exportMeta = { truncated: false, droppedRows: 0, versions: [], unparsedToolCalls: 0, agentEventUsage: { input: 0, output: 0, nonzero: false } }
  const timeRange = { min: null, max: null }
  const absorbRange = (r) => {
    if (!r) return
    if (r.min !== null && r.min !== undefined) timeRange.min = timeRange.min === null ? r.min : Math.min(timeRange.min, r.min)
    if (r.max !== null && r.max !== undefined) timeRange.max = timeRange.max === null ? r.max : Math.max(timeRange.max, r.max)
  }
  const addJsonl = (filePath) => {
    const one = parseSessionLogFile(filePath)
    files.push(String(filePath))
    sources.push({ kind: 'jsonl', path: String(filePath), logs: one.entries.length, toolCalls: null })
    entries.push(...one.entries)
    ignoredLines += one.ignoredLines
  }
  const addPlatform = (filePath) => {
    let json = null
    try {
      // 大文件帽（代码审查 R-12）：>64MB 的 .json 不读（误指巨型 JSON 时防内存/耗时失控；按不可解析计）
      if (statSync(filePath).size > 64 * 1024 * 1024) { ignoredLines += 1; files.push(String(filePath)); sources.push({ kind: 'oversize', path: String(filePath), logs: 0, toolCalls: 0 }); return }
      json = JSON.parse(readFileSync(filePath, 'utf8'))
    } catch { ignoredLines += 1; files.push(String(filePath)); return }
    if (!isPlatformExport(json)) { ignoredLines += 1; files.push(String(filePath)); sources.push({ kind: 'unrecognized', path: String(filePath), logs: 0, toolCalls: 0 }); return }
    const adapted = adaptPlatformExport(json)
    files.push(String(filePath))
    sources.push({ kind: 'platform-export', path: String(filePath), logs: adapted.logs, toolCalls: adapted.toolCalls })
    entries.push(...adapted.entries)
    tokens.input += adapted.tokens.input
    tokens.output += adapted.tokens.output
    tokens.source = tokens.source === null ? 'runs' : 'runs+jsonl'
    exportMeta.truncated = exportMeta.truncated || adapted.truncated
    exportMeta.droppedRows += adapted.droppedRows
    if (adapted.exportVersion !== null) exportMeta.versions.push(adapted.exportVersion)
    exportMeta.unparsedToolCalls += adapted.unparsedToolCalls
    exportMeta.agentEventUsage.input += adapted.agentEventUsage.input
    exportMeta.agentEventUsage.output += adapted.agentEventUsage.output
    exportMeta.agentEventUsage.nonzero = exportMeta.agentEventUsage.nonzero || adapted.agentEventUsage.nonzero
    absorbRange(adapted.timeRange)
  }
  let st = null
  try { st = statSync(inputPath) } catch { st = null }
  if (st && st.isFile()) {
    if (/\.jsonl$/i.test(inputPath)) addJsonl(inputPath)
    else addPlatform(inputPath)
  } else if (st && st.isDirectory()) {
    const walk = (p) => {
      let names = []
      try { names = readdirSync(p) } catch { return }
      for (const name of names.slice().sort()) {
        if (name.startsWith('.') || name === 'attachments') continue
        const child = join(p, name)
        let cst
        try { cst = statSync(child) } catch { continue }
        if (cst.isDirectory()) walk(child)
        else if (/\.jsonl$/i.test(name)) addJsonl(child)
        else if (/\.json$/i.test(name)) addPlatform(child)
      }
    }
    walk(inputPath)
  }
  // JSONL 侧 usage 也计入 token（有平台源时合并）
  for (const e of entries) {
    if (e.__platform) continue
    const usage = e && e.message && e.message.usage ? e.message.usage : e && e.usage
    if (usage && typeof usage === 'object') {
      tokens.input += Number(usage.input_tokens) || 0
      tokens.output += Number(usage.output_tokens) || 0
      if (tokens.source === null && ((Number(usage.input_tokens) || 0) || (Number(usage.output_tokens) || 0))) tokens.source = 'jsonl-usage'
    }
  }
  if (tokens.source === null) tokens.source = 'none'
  return { entries, ignoredLines, files, sources, tokens, exportMeta, timeRange, exists: !!st }
}

/**
 * 从会话日志条目构建 EvalReport（纯函数）。
 * @param {{ entries?: object[], changeType?: string, baseline?: object|null, sourceRoot?: string|null, ignoredLines?: number, inputSources?: object[], tokens?: object|null, exportMeta?: object|null, timeRange?: object|null }} opts
 */
export function buildEvalReport({ entries = [], changeType = 'unknown', baseline = null, sourceRoot = null, ignoredLines = 0, inputSources = null, tokens = null, exportMeta = null, timeRange = null, derivedVerification = null, crossCheck = null } = {}) {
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
  let realUserTurns = 0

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
    if (isRealUserTurn(entry)) realUserTurns += 1
    for (const b of contentBlocks(entry)) {
      if (!b || typeof b !== 'object') continue
      if (b.type === 'tool_use' && typeof b.name === 'string') {
        const u = { id: b.id ?? null, name: b.name, input: b.input && typeof b.input === 'object' ? b.input : {}, ts }
        toolUses.push(u)
        if (u.id) usesById.set(u.id, u)
      } else if (b.type === 'tool_result') {
        const id = b.tool_use_id ?? null
        const text = blockText(b.content)
        toolResults.set(id, { isError: b.is_error === true || (entry && entry.is_error === true), isErrorKnown: b.is_error === true || b.is_error === false || (entry && entry.is_error === true), text })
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

  // Token：平台导出 runs 求和优先（tokens 覆盖）；本地 JSONL 仍走上方 usage 累加（parseSessionInput 的 tokens 已含两侧）
  if (tokens && typeof tokens === 'object' && (tokens.source === 'runs' || tokens.source === 'runs+jsonl' || tokens.source === 'jsonl-usage')) {
    inputTokens = Number(tokens.input) || 0
    outputTokens = Number(tokens.output) || 0
  }
  if (timeRange && typeof timeRange === 'object') {
    if (timeRange.min !== null && timeRange.min !== undefined) minTs = minTs === null ? timeRange.min : Math.min(minTs, timeRange.min)
    if (timeRange.max !== null && timeRange.max !== undefined) maxTs = maxTs === null ? timeRange.max : Math.max(maxTs, timeRange.max)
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

  // 分类（2026-12-25 FR-02，D-004@v2）：只认结构化信号（契约标记 / sillyspec_result / exit 2 形态），
  // 不再依赖「用法:/参数错误」等封闭词表与 isError 一刀切；不确定进人工复核。
  const dv = derivedVerification && typeof derivedVerification === 'object' ? derivedVerification : { commands: [], plansByChange: {} }
  const verificationSet = new Set((dv.commands || []).map(normalizeCommand))
  const plansByChange = dv.plansByChange && typeof dv.plansByChange === 'object' ? dv.plansByChange : {}
  let badParams = 0
  let verificationFailures = 0
  let blockedCount = 0
  const unknownResults = []
  const flowDoneClasses = new Map()
  for (const u of toolUses) {
    if (u.name !== 'Bash' || !u.id) continue
    const cmd = typeof u.input.command === 'string' ? u.input.command : ''
    const r = toolResults.get(u.id)
    if (!r) continue
    const cls = classifyCliResult({ cmd, text: r.text, isError: r.isErrorKnown ? r.isError : null, verificationSet })
    const fd = FLOW_DONE_RE.exec(cmd)
    if (fd) flowDoneClasses.set(u.id, { cls, change: fd[1] || null })
    if (!isSillyspecCommand(cmd) && !verificationSet.has(normalizeCommand(cmd))) continue
    if (cls === 'usage_error') badParams += 1
    else if (cls === 'verification_failure') verificationFailures += 1
    else if (cls === 'blocked') blockedCount += 1
    else if (cls === 'unknown') unknownResults.push(String(cmd).slice(0, 80))
  }

  // 重复验证（项目派生 ∪ SillySpec verify_plan 记录；代码变更工具介入不计；同族参数不同进人工复核）
  let duplicateVerifications = 0
  const sameFamilyNotes = new Set()
  {
    const events = [] // { key, family, files:Set, idx }
    // 同族候选：项目派生命令 ∪ 各变更 verify_plan 命令的工具族（手工命令同族即纳入比对；参数不同进人工复核）
    const derivedFamilies = new Set([...verificationSet, ...Object.values(plansByChange).flat().map((c) => normalizeCommand(c))].map(toolFamilyOf).filter(Boolean))
    let order = 0
    const codeChangeIdxs = [] // 全部代码变更序号（逐对区间判定：两次同款之间「任一」变更即合理重测——独立复核 task-02 返修）
    for (const u of toolUses) {
      order += 1
      if (u.name !== 'Bash') {
        if (CODE_CHANGE_TOOLS.has(u.name)) codeChangeIdxs.push(order)
        continue
      }
      const raw = typeof u.input.command === 'string' ? u.input.command : ''
      if (/\bgit apply\b|\bapply_patch\b/.test(raw)) { codeChangeIdxs.push(order); continue }
      const n = normalizeCommand(raw)
      const fd = FLOW_DONE_RE.exec(raw)
      if (fd) {
        // flow done 内部执行面：仅结果为 ok（验证通过）时注入其 verify_plan 命令为验证事件
        const fc = flowDoneClasses.get(u.id)
        const change = (fc && fc.change) || fd[1] || null
        if (fc && fc.cls === 'ok' && change && Array.isArray(plansByChange[change])) {
          for (const pc of plansByChange[change]) events.push({ key: pc, family: toolFamilyOf(pc), files: fileTargetsOf(pc), idx: order, plan: true })
        }
        continue
      }
      if (verificationSet.has(n) || derivedFamilies.has(toolFamilyOf(n))) events.push({ key: n, family: toolFamilyOf(n), files: fileTargetsOf(n), idx: order, plan: false })
      else if (TEST_SUMMARY_RE.test((toolResults.get(u.id) || {}).text || '')) sameFamilyNotes.add(`疑似验证命令（未在项目派生集，结果含测试统计行）：${n.slice(0, 80)}——请人工确认是否为验证`)
    }
    for (let i = 0; i < events.length; i++) {
      const e = events[i]
      let dup = false
      for (let j = 0; j < i; j++) {
        const p = events[j]
        // 逐对区间判定：(p.idx, e.idx] 内存在任一代码变更 → 合理重测不计重复（全局单点会在多轮回路误报）
        if (codeChangeIdxs.some((c) => c > p.idx && c <= e.idx)) continue
        if (p.key === e.key) { dup = true; break }
        if (p.family && p.family === e.family && e.files.size > 0 && p.files.size > 0 && (p.plan || e.plan)) {
          // 同款：计划目标集 ⊇ 手工目标集（计划覆盖手工面，方向按谁是 plan 事件判定）
          const manual = p.plan ? e : p
          const plan = p.plan ? p : e
          const covered = [...manual.files].every((f) => plan.files.has(f))
          if (covered) { dup = true; break }
          sameFamilyNotes.add(`疑似同款验证（同工具族「${e.family}」参数不同）：${manual.key.slice(0, 60)} vs ${plan.key.slice(0, 60)}——请人工确认`)
        }
      }
      if (dup) duplicateVerifications += 1
    }
  }

  const wastedQuestions = 0
  const askCount = toolUses.filter((u) => u.name === 'AskUserQuestion').length
  const needsHumanReview = []
  if (ignoredLines > 0) needsHumanReview.push(`有 ${ignoredLines} 行会话日志无法解析，已忽略`)
  if (askCount > 0) needsHumanReview.push(`AskUserQuestion ${askCount} 次——是否属无决策价值问询需人工复核`)
  if (sourceReads > 0) needsHumanReview.push(`工具源码读取 ${sourceReads} 次——请确认是否为必要阅读`)
  if (duplicateVerifications > 0) needsHumanReview.push(`重复验证 ${duplicateVerifications} 次——请确认是否为失败后必要重测`)
  for (const n of sameFamilyNotes) needsHumanReview.push(n)
  for (const c of unknownResults) needsHumanReview.push(`CLI 结果无法归类（isError 无契约标记 / 平台导出缺 is_error）：${c}——请人工确认是参数错误还是验证失败`)

  // 输入有效性（2026-12-25 FR-01）：零 tool_use 且零真实用户轮 = 无有效输入（空目录 / 非日志目录 / 仅 thinking 导出）
  const srcList = Array.isArray(inputSources) ? inputSources : []
  const recognizable = srcList.length === 0 || srcList.some((s) => s && (s.kind === 'jsonl' || s.kind === 'platform-export'))
  const inputValid = recognizable && (toolUses.length > 0 || realUserTurns > 0)
  const exportNotes = []
  if (exportMeta && typeof exportMeta === 'object') {
    if (exportMeta.truncated || Number(exportMeta.droppedRows) > 0) exportNotes.push(`导出截断（truncated=${exportMeta.truncated ? 'true' : 'false'}，dropped_rows=${Number(exportMeta.droppedRows) || 0}）——评估基于截断后的日志`)
    if (Number(exportMeta.unparsedToolCalls) > 0) exportNotes.push(`${exportMeta.unparsedToolCalls} 条 tool_call 行内容不可解析，已跳过`)
    for (const v of exportMeta.versions || []) if (v !== PLATFORM_EXPORT_VERSION) exportNotes.push(`导出 export_version=${v}（评估器按 ${PLATFORM_EXPORT_LABEL} 结构解析）——结构可能不匹配`)
    const ae = exportMeta.agentEventUsage
    if (ae && ae.nonzero && ((ae.input !== inputTokens) || (ae.output !== outputTokens))) exportNotes.push(`Token 双源不一致（runs=${inputTokens}/${outputTokens}，agent_event.usage=${ae.input}/${ae.output}）——以 runs 为准，请人工核对`)
  }
  for (const n of exportNotes) needsHumanReview.push(n)

  const anomalyCount = sourceReads + duplicateVerifications + badParams + wastedQuestions
  let verdict = 'pass'
  let blockReason = null
  if (!inputValid) {
    verdict = 'fail'
    blockReason = `no_valid_input: ${srcList.length === 0 ? '未识别到任何会话日志（.jsonl 或平台导出 full.json）' : '有日志但零 tool_use 且零用户轮（无可评估的 Agent 行为）'}`
  } else if (anomalyCount > 0) {
    verdict = 'fail'
    blockReason = `异常行为合计 ${anomalyCount} 次（工具源码读取 ${sourceReads} / 重复验证 ${duplicateVerifications} / 错误参数 ${badParams} / 无效询问 ${wastedQuestions}）`
  } else if (needsHumanReview.length > 0) {
    verdict = 'needs_human_review'
  }

  const toolNames = {}
  for (const u of toolUses) toolNames[u.name] = (toolNames[u.name] || 0) + 1
  const cross = crossCheck && typeof crossCheck === 'object' && typeof crossCheck.agree === 'boolean' ? crossCheck : null
  if (cross && !cross.agree) needsHumanReview.push(`交叉验证不一致（${(cross.diffs || []).length} 项差异）——请人工核对两份日志来源是否同一会话/同一时段`)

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
    inputValid,
    inputSources: srcList,
    durationMs: minTs !== null && maxTs !== null ? Math.max(0, maxTs - minTs) : null,
    userWaitMs: userWaitAny ? userWaitTotal : null,
    cliMs: cliAny ? cliTotal : null,
    toolCalls: toolUses.length,
    inputTokens,
    outputTokens,
    anomalies: { sourceReads, duplicateVerifications, badParams, wastedQuestions },
    verificationFailures,
    blockedCli: blockedCount,
    toolNames,
    timeRangeMs: minTs !== null && maxTs !== null ? [minTs, maxTs] : null,
    baselineComparison,
    crossCheck: cross,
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
  const srcs = Array.isArray(r.inputSources) ? r.inputSources : []
  lines.push(`- 输入来源：${srcs.length === 0 ? '（未声明）' : srcs.map((s) => `${s.kind}:${s.path}（${s.logs ?? '?'} 行）`).join('；')}`)
  lines.push(`- 输入有效：${r.inputValid === false ? '否（无可评估的 Agent 行为）' : '是'}`)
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
  lines.push('## 验证失败（披露，不计异常）')
  lines.push(`- 验证失败阻断：${r.verificationFailures ?? 0} 次`)
  lines.push(`- 非验证阻断（dirty/acceptance/risk 等）：${r.blockedCli ?? 0} 次`)
  lines.push('')
  if (r.crossCheck) {
    lines.push('## 交叉验证')
    lines.push(`- 一致：${r.crossCheck.agree ? '是' : '否'}`)
    for (const d of r.crossCheck.diffs || []) lines.push(`- 差异：${d}`)
    lines.push('')
  }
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
  const projectRoot = valueOf('--project-root')
  const crossCheckPath = valueOf('--cross-check')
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
  const parsed = parseSessionInput(input)
  let baseline = null
  if (baselinePath) {
    try {
      baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
    } catch {
      console.error(`❌ eval-report 基线 JSON 读取/解析失败: ${baselinePath}`)
      return 2
    }
  }
  // 派生验证命令（项目自声明源；--project-root 缺省 cwd；specDir = <projectRoot>/.sillyspec 或输入目录内的 .sillyspec）
  let derived = { commands: [], plansByChange: {} }
  try {
    const pr = projectRoot ? resolve(projectRoot) : process.cwd()
    derived = deriveVerificationCommands({ projectRoot: pr, specDir: join(pr, '.sillyspec') })
  } catch { /* 派生失败按空集（只出人工复核项） */ }
  let cross = null
  if (crossCheckPath) {
    try {
      const cp = parseSessionInput(crossCheckPath)
      const other = buildEvalReport({ entries: cp.entries, inputSources: cp.sources, tokens: cp.tokens, timeRange: cp.timeRange, exportMeta: cp.exportMeta, ignoredLines: cp.ignoredLines })
      cross = crossCheckReports(null, other) // 占位：主报告字段在下方构建后再比
      cross = { ...cross, _other: other }
    } catch (e) {
      console.error(`❌ eval-report --cross-check 输入解析失败: ${crossCheckPath}（${e && e.message ? e.message : e}）`)
      return 2
    }
  }
  const report = buildEvalReport({
    entries: parsed.entries,
    changeType,
    baseline,
    sourceRoot,
    ignoredLines: parsed.ignoredLines,
    inputSources: parsed.sources,
    tokens: parsed.tokens,
    exportMeta: parsed.exportMeta,
    timeRange: parsed.timeRange,
    derivedVerification: derived,
  })
  if (cross && cross._other) {
    const cmp = crossCheckReports(report, cross._other)
    report.crossCheck = { agree: cmp.agree, diffs: cmp.diffs, other: { inputSources: cross._other.inputSources, toolCalls: cross._other.toolCalls, inputTokens: cross._other.inputTokens, outputTokens: cross._other.outputTokens } }
    if (!cmp.agree) report.needsHumanReview.push(`交叉验证不一致（${cmp.diffs.length} 项差异）——请人工核对两份日志来源是否同一会话/同一时段`)
    if (report.verdict === 'pass' && !cmp.agree) report.verdict = 'needs_human_review'
  }
  if (opts.json) process.stdout.write(renderEvalReportJson(report) + '\n')
  else console.log(renderEvalReportMarkdown(report))
  if (!report.inputValid) {
    console.error(`❌ ${report.blockReason}——无有效输入不得判 pass；请提供含 Agent 工具调用/用户轮的 JSONL 或 SillyHub 导出 full.json`)
    return 2
  }
  return 0
}
