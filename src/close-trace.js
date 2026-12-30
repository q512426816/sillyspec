/**
 * close-trace.js — 本地收口分段计时 trace（2026-12-30-fr-rot-summary-and-close-timing FR-03）
 *
 * 目的：2026-12-30 收口耗时实测只有「端到端 86s / 回放 41.9s」等外部读数，无分步计时，无法定位
 * 各步成本（P1-1 归因/去重需要基线）。本模块为每次 flow done 落一条本地 JSONL 记录：
 *   - 入口（entry）、change、attempt/reentries（同 change 既有 trace 行数 + 1）；
 *   - phases：各步骤起止相对毫秒（process.hrtime.bigint() 单调时钟，不受系统时钟回拨影响）；
 *   - wallMs（单调墙钟总耗时）、nestedMs（phase 累计，含嵌套）/ selfMs（wall - nested）；
 *   - caches：缓存复用/失效事件（name/status/reason，如 frRotSummary）；
 *   - git：Git 子命令分类次数与耗时——经 GIT_TRACE2_EVENT 临时文件聚合（只记子命令名/次数/耗时，
 *     不落参数/正文；解析后删除临时文件并恢复 env；外部调用方原已设路径形态 GIT_TRACE2_EVENT 时
 *     同步把本进程 trace2 事件追加回原路径，自身聚合不受影响）；
 *   - archived / outcome（archived | completed | interrupted | exited）/ exitCode / signal；
 *   - 超时/中断：process exit 与 SIGINT/SIGTERM 也会 flush 一条部分记录（outcome=interrupted）。
 *
 * 落盘：<runtimeRoot>/temp/flow-done-trace.jsonl（temp/ 可删产物；appendFileSync 单行原子追加）。
 * 兼容：既有 flow-telemetry.jsonl 的 protocolCalls 记录不变（独立文件、独立字段）。
 * 失败策略：一切 fail-open——trace 写失败/解析失败绝不阻断收口主流程。
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

export const CLOSE_TRACE_FILENAME = 'flow-done-trace.jsonl'
const CLOSE_TRACE_VERSION = 1

// ── 验证链分段计时/缓存事件模块级上报队列（2026-12-30-closeout-verify-cost FR-04）──
// quick-audit 的 gate 执行在 flow.js 的 close-trace 生命周期内但跨模块层——为避免改 flow.js
// 接线，用模块级 pending 队列：gate 侧 noteVerifyTiming/noteVerifyCache 入队，startCloseTrace
// 的 flush 时把队列收编进 waits/caches 后清空。无活跃 trace 时队列只做上限裁剪（fail-open）。
const _pendingVerifyTimings = []
const _pendingVerifyCaches = []
const PENDING_VERIFY_LIMIT = 200

/** 上报验证分段耗时（入队；startCloseTrace flush 时收编）。fail-open，不抛错。 */
export function noteVerifyTiming(name, durMs) {
  try {
    if (typeof durMs !== 'number' || !isFinite(durMs)) return
    if (_pendingVerifyTimings.length >= PENDING_VERIFY_LIMIT) _pendingVerifyTimings.shift()
    _pendingVerifyTimings.push({ name: String(name || 'verify'), durMs: round1(durMs) })
  } catch { /* fail-open */ }
}

/** 上报验证缓存事件（name/status/reason，如 linkFarmCache hit/miss、baselineControlCache hit/miss）。 */
export function noteVerifyCache(name, status, reason = null) {
  try {
    if (_pendingVerifyCaches.length >= PENDING_VERIFY_LIMIT) _pendingVerifyCaches.shift()
    _pendingVerifyCaches.push({ name: String(name || 'verify'), status: String(status || 'unknown'), ...(reason ? { reason: String(reason) } : {}) })
  } catch { /* fail-open */ }
}

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10
}

/**
 * GIT_TRACE2_EVENT 值是否为「文件路径」形态。
 * Git 约定：0/数字（写 stderr）与 true/false 为特殊值，其余字符串按文件路径处理。
 * @param {unknown} v
 * @returns {boolean}
 */
function isTracePathValue(v) {
  if (v == null) return false
  const s = String(v)
  if (!s) return false
  if (/^[0-9]+$/.test(s)) return false
  if (/^(true|false)$/i.test(s)) return false
  return true
}

/**
 * 聚合 GIT_TRACE2_EVENT JSONL：按 git 子命令分类统计次数与耗时（毫秒）。
 * 只取 event=start/cmd_name/exit；耗时 = exit.t_abs - start.t_abs（同进程秒表，秒→毫秒）。
 * 返回对象不含 argv/参数/正文。
 * @param {string} text
 * @returns {{ calls: number, totalMs: number, bySubcommand: Record<string, {count:number, ms:number}> }}
 */
export function parseGitTrace2EventLog(text) {
  const bySubcommand = {}
  let calls = 0
  let totalMs = 0
  const sessions = new Map()
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue
    let ev
    try { ev = JSON.parse(line) } catch { continue }
    if (!ev || !ev.sid) continue
    if (ev.event === 'start') {
      sessions.set(ev.sid, { name: null, startAbs: typeof ev.t_abs === 'number' ? ev.t_abs : null })
    } else if (ev.event === 'cmd_name') {
      const s = sessions.get(ev.sid)
      if (s && ev.name) s.name = String(ev.name)
    } else if (ev.event === 'exit') {
      const s = sessions.get(ev.sid)
      if (!s) continue
      const name = s.name || 'unknown'
      let ms = 0
      if (typeof s.startAbs === 'number' && typeof ev.t_abs === 'number' && ev.t_abs >= s.startAbs) {
        ms = (ev.t_abs - s.startAbs) * 1000
      }
      calls++
      totalMs += ms
      const rec = bySubcommand[name] || (bySubcommand[name] = { count: 0, ms: 0 })
      rec.count++
      rec.ms = round1(rec.ms + ms)
      sessions.delete(ev.sid)
    }
  }
  return { calls, totalMs: round1(totalMs), bySubcommand }
}

/**
 * 启动一次收口计时 trace。
 * @param {{ runtimeRoot: string, change: string, entry?: string, env?: object, tracePath?: string }} opts
 * @returns {{ file: string, mark: Function, cache: Function, wait: Function, finish: Function, flush: Function, elapsed: Function }}
 */
export function startCloseTrace({ runtimeRoot, change, entry = 'flow done', env = process.env, tracePath = null } = {}) {
  const startNs = process.hrtime.bigint()
  const wallStartAt = new Date().toISOString()
  const file = tracePath || join(runtimeRoot, 'temp', CLOSE_TRACE_FILENAME)
  const phases = []
  const caches = []
  const waits = []
  let prevMs = 0
  let record = null

  // GIT_TRACE2_EVENT 临时文件（仅本进程生命周期；flush 时解析 + 删除 + 恢复 env）
  // 即使 env 已带 GIT_TRACE2_EVENT（收口实测子进程继承父进程 trace env 的嵌套场景）也总是为本进程
  // 设独立临时路径并记录 prev 原值，finish 时恢复——否则父进程的 env 会「抢走」本进程的 trace 路径
  // 导致本进程 git.available 恒 false。若 prev 原值为路径形态，flush 时把本进程 trace2 事件追加回
  // 该原路径（git trace2 同路径为追加写），使外部调用方的 trace 统计仍覆盖本进程 git 调用。
  let gitTracePath = null
  let prevEnvVal
  let envWasSet = false
  try {
    if (env) {
      const dir = join(tmpdir(), 'sillyspec-trace2')
      mkdirSync(dir, { recursive: true })
      gitTracePath = join(dir, `trace2-${process.pid}-${Date.now().toString(36)}.jsonl`)
      prevEnvVal = env.GIT_TRACE2_EVENT
      env.GIT_TRACE2_EVENT = gitTracePath
      envWasSet = true
    }
  } catch { envWasSet = false; gitTracePath = null }

  const elapsed = () => Number(process.hrtime.bigint() - startNs) / 1e6

  const attemptOf = () => {
    try {
      if (!existsSync(file)) return 1
      const raw = readFileSync(file, 'utf8')
      let n = 0
      for (const l of raw.split(/\r?\n/)) {
        if (!l.trim()) continue
        try {
          const r = JSON.parse(l)
          if (r && r.change === change) n++
        } catch { /* 坏行跳过 */ }
      }
      return n + 1
    } catch { return 1 }
  }

  const removeHooks = () => {
    try {
      process.removeListener('exit', onExit)
      process.removeListener('SIGINT', onSignal)
      process.removeListener('SIGTERM', onSignal)
    } catch { /* ignore */ }
  }

  const cleanupEnv = () => {
    if (envWasSet) {
      try {
        if (prevEnvVal === undefined) delete env.GIT_TRACE2_EVENT
        else env.GIT_TRACE2_EVENT = prevEnvVal
      } catch { /* ignore */ }
    }
    if (gitTracePath) { try { unlinkSync(gitTracePath) } catch { /* 已删/未生成 */ } }
  }

  const flush = (extra = {}) => {
    if (record) return record
    try {
      // 验证链分段计时/缓存事件收编（2026-12-30-closeout-verify-cost FR-04）：gate 侧上报队列并入
      try {
        while (_pendingVerifyTimings.length > 0) waits.push(_pendingVerifyTimings.shift())
        while (_pendingVerifyCaches.length > 0) caches.push(_pendingVerifyCaches.shift())
      } catch { /* fail-open */ }
      const now = elapsed()
      if (now > prevMs) phases.push({ name: 'tail', startMs: round1(prevMs), endMs: round1(now), durMs: round1(now - prevMs) })
      const nestedMs = phases.reduce((s, p) => s + (Number(p.durMs) || 0), 0)
      let git = { available: false, calls: 0, totalMs: 0, bySubcommand: {} }
      if (envWasSet && gitTracePath && existsSync(gitTracePath)) {
        try {
          const rawTrace = readFileSync(gitTracePath, 'utf8')
          const parsed = parseGitTrace2EventLog(rawTrace)
          git = { available: true, ...parsed }
          // 外部原已设路径形态 GIT_TRACE2_EVENT（如调用方注入 trace 统计 git 调用次数）：把本进程
          // trace2 事件追加回原路径（git trace2 自身同路径亦为追加写），使外部统计仍覆盖本进程 git 调用。
          if (prevEnvVal !== undefined && isTracePathValue(prevEnvVal)) {
            try { appendFileSync(prevEnvVal, rawTrace, 'utf8') } catch { /* fail-open：追加失败不阻断收口 */ }
          }
        } catch { /* 解析失败 fail-soft（保留 available:false） */ }
      }
      const attempt = attemptOf()
      record = {
        ts: new Date().toISOString(),
        kind: 'flow-done-trace',
        version: CLOSE_TRACE_VERSION,
        change: change || null,
        entry: String(entry || 'flow done'),
        attempt,
        reentries: Math.max(0, attempt - 1),
        wallStartAt,
        wallMs: round1(now),
        nestedMs: round1(nestedMs),
        selfMs: round1(Math.max(0, now - nestedMs)),
        phases,
        caches,
        waits,
        git,
        archived: !!extra.archived,
        outcome: extra.outcome || (extra.archived ? 'archived' : 'completed'),
        exitCode: extra.exitCode == null ? null : extra.exitCode,
        ...(extra.signal ? { signal: String(extra.signal) } : {}),
      }
      try { mkdirSync(join(file, '..'), { recursive: true }) } catch { /* ignore */ }
      appendFileSync(file, JSON.stringify(record) + '\n', 'utf8')
    } catch { /* fail-open：trace 不阻断主流程 */ }
    cleanupEnv()
    removeHooks()
    return record
  }

  const onExit = (code) => {
    try { flush({ outcome: code ? 'interrupted' : 'exited', exitCode: typeof code === 'number' ? code : null }) } catch { /* ignore */ }
  }
  const onSignal = (sig) => {
    try { flush({ outcome: 'interrupted', signal: sig, exitCode: null }) } catch { /* ignore */ }
    // 还原默认处置并退出（130/143 为 shell 约定）
    process.exit(sig === 'SIGINT' ? 130 : 143)
  }

  const mark = (name) => {
    const now = elapsed()
    phases.push({ name: String(name), startMs: round1(prevMs), endMs: round1(now), durMs: round1(Math.max(0, now - prevMs)) })
    prevMs = now
  }
  const cache = (name, status, reason = null) => {
    caches.push({ name: String(name), status: String(status), ...(reason ? { reason: String(reason) } : {}) })
  }
  const wait = (name, durMs) => { waits.push({ name: String(name), durMs: round1(Number(durMs) || 0) }) }

  try {
    process.once('exit', onExit)
    process.once('SIGINT', onSignal)
    process.once('SIGTERM', onSignal)
  } catch { /* hook 安装失败不阻断 */ }

  return { file, mark, cache, wait, flush, finish: (extra = {}) => flush(extra), elapsed }
}
