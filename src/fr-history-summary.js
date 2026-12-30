/**
 * fr-history-summary.js — FR 历史覆盖版本化摘要（2026-12-30-fr-rot-summary-and-close-timing FR-01/FR-02）
 *
 * 背景：flow done 的 rotSuspectFlow 原先在收口前台走 frCoverageFiles 源 3（历史回溯）——
 * 来源缺归档覆盖的 active FR 逐条 historyIndexFor → 每条 git rev-parse --all（54 次）+
 * 首个触发 git log --all --name-only（全仓 12k 提交）建索引（1 次）；隔离回放 41.9s 中占 25.6s，
 * 且该输出只是非阻断 advisory。本模块把「FR 来源变更 → 历史提交覆盖文件」的结果物化为版本化摘要
 * （.runtime/cache/fr-history-summary.json）：收口热读只读该文件（零 git 历史调用）；刷新由独立
 * 诊断命令 `sillyspec knowledge fr-rot --refresh` 触发（每仓每批一次快照 + 一次索引）。
 *
 * 摘要契约（schemaVersion=1）：
 *   { schemaVersion, builtAt, head, refsSig, refsCount, names, coverage: { 变更名: string[] } }
 * - refsSig = sha256(git rev-parse --all 输出)；构建前后一致才发布（不一致重试一次，仍不一致不发布）。
 * - head = 构建时 git rev-parse HEAD（热读侧据此判陈旧，不调 rev-parse --all）。
 * - coverage：每个 FR 来源变更名 → coverageFromHistory 结果（[]=已分析无覆盖；缺键=未分析/待分析）。
 *
 * 并发/原子：刷新走 O_EXCL 锁文件（10min 陈旧可回收）+ writeAtomicSync（tmp + rename）——
 * 读者只会看到完整旧版或新版；锁争抢返回 refresh_in_progress（不阻塞不重试）；锁由 finally 释放。
 */
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { writeAtomicSync } from './fs-atomic.js'
import { gitQuiet } from './git-helper.js'
import {
  buildGitHistoryIndex,
  coverageFromHistory,
  scanFrIndex,
  activeFrCoverageHits,
  archiveDeliverableFiles,
} from './fr-index.js'

export const FR_HISTORY_SUMMARY_SCHEMA = 1
export const FR_HISTORY_SUMMARY_FILENAME = 'fr-history-summary.json'

const SUMMARY_LOCK_FILENAME = 'fr-history-summary.lock'
const SUMMARY_LOCK_STALE_MS = 10 * 60 * 1000

export function frHistorySummaryPath(specBase) {
  return join(specBase, '.runtime', 'cache', FR_HISTORY_SUMMARY_FILENAME)
}

function summaryLockPath(specBase) {
  return join(specBase, '.runtime', 'cache', SUMMARY_LOCK_FILENAME)
}

function gitAnchor(specBase, cwd = null) {
  return cwd || join(specBase, 'changes', 'archive')
}

function sha256HexStr(s) {
  return createHash('sha256').update(String(s || ''), 'utf8').digest('hex')
}

/** 一次 `git rev-parse --all` 引用快照（sha256 摘要 + 行数；失败→sig:null）。 */
function gitRefsSnapshot(gitRoot) {
  try {
    const out = execFileSync('git', ['rev-parse', '--all'], {
      cwd: gitRoot, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, windowsHide: true, timeout: 20000,
    })
    const raw = String(out || '').trim()
    return { sig: raw ? sha256HexStr(raw) : null, count: raw ? raw.split('\n').filter(Boolean).length : 0 }
  } catch { return { sig: null, count: 0 } }
}

function headSha(gitRoot) {
  try {
    const h = gitQuiet(gitRoot, ['rev-parse', 'HEAD'])
    return h ? String(h).trim() || null : null
  } catch { return null }
}

/**
 * 读取并校验版本化摘要（纯读，不写盘）。
 * 陈旧判定：summary.head 与当前 `git rev-parse HEAD` 不一致 → status='stale'（仍附 summary 供诊断展示）。
 * @returns {{ status: 'ok'|'missing'|'corrupt'|'stale', summary?: object, reason?: string, path: string }}
 */
export function readFrHistorySummary(specBase, { cwd = null } = {}) {
  const p = frHistorySummaryPath(specBase)
  if (!existsSync(p)) return { status: 'missing', reason: '摘要文件不存在', path: p }
  let raw
  try { raw = JSON.parse(readFileSync(p, 'utf8')) } catch { return { status: 'corrupt', reason: 'JSON 解析失败', path: p } }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { status: 'corrupt', reason: '顶层不是对象', path: p }
  if (raw.schemaVersion !== FR_HISTORY_SUMMARY_SCHEMA) {
    return { status: 'corrupt', reason: `schemaVersion 不匹配（期望 ${FR_HISTORY_SUMMARY_SCHEMA}，实际 ${JSON.stringify(raw.schemaVersion)}）`, path: p }
  }
  if (!raw.coverage || typeof raw.coverage !== 'object' || Array.isArray(raw.coverage)) {
    return { status: 'corrupt', reason: 'coverage 形状非法', path: p }
  }
  if (typeof raw.builtAt !== 'string' || typeof raw.refsSig !== 'string') {
    return { status: 'corrupt', reason: '缺少 builtAt/refsSig', path: p }
  }
  const nowHead = headSha(gitAnchor(specBase, cwd))
  if (nowHead && raw.head && nowHead !== raw.head) {
    return {
      status: 'stale',
      reason: `摘要 head ${String(raw.head).slice(0, 12)} 与当前 HEAD ${nowHead.slice(0, 12)} 不一致`,
      summary: raw,
      path: p,
    }
  }
  return { status: 'ok', summary: raw, path: p }
}

/**
 * 把摘要转成 fr-index 的 historyLookup：命中→数组；缺键/非法→null（=待分析，不算「已分析无覆盖」）。
 */
export function makeFrHistoryLookup(summary) {
  const cov = summary && typeof summary.coverage === 'object' && !Array.isArray(summary.coverage) ? summary.coverage : null
  if (!cov) return null
  return (changeName) => {
    if (!changeName) return null
    if (!Object.prototype.hasOwnProperty.call(cov, changeName)) return null
    const v = cov[changeName]
    return Array.isArray(v) ? v : null
  }
}

/**
 * 从 git 全历史索引构建摘要对象（不做锁/写盘；供 refresh 与测试使用）。
 * 每批：一次 refs 快照 + 一次 buildGitHistoryIndex（一次 log --all + 一次 rev-parse --all）+
 * 一次 HEAD 查询；构建前后 refs 指纹不一致重试一次，仍不一致不发布（refs_changed_during_build）。
 * @returns {{ ok: boolean, summary?: object, error?: string, attempts?: number }}
 */
export function buildFrHistorySummary({ specBase, cwd = null }) {
  const knowledgeRoot = join(specBase, 'knowledge')
  const gitRoot = gitAnchor(specBase, cwd)
  let names = []
  try {
    names = [...new Set(scanFrIndex(knowledgeRoot).map((e) => e.change).filter(Boolean))].sort()
  } catch { names = [] }
  let built = null
  let attempts = 0
  let lastError = null
  for (let i = 0; i < 2; i++) {
    attempts++
    const before = gitRefsSnapshot(gitRoot)
    const index = buildGitHistoryIndex(gitRoot)
    const afterRaw = typeof index.sig === 'string' ? index.sig.trim() : null
    const afterSig = afterRaw ? sha256HexStr(afterRaw) : null
    if (!afterSig) { lastError = 'git_unavailable'; break }
    if (!before.sig || before.sig === afterSig) {
      const afterCount = afterRaw.split('\n').filter(Boolean).length
      built = { index, sig: afterSig, count: afterCount }
      break
    }
    lastError = 'refs_changed_during_build'
  }
  if (!built) return { ok: false, error: lastError || 'refs_changed_during_build', attempts }
  const coverage = {}
  for (const n of names) {
    try { coverage[n] = [...new Set(coverageFromHistory(built.index, n))].sort() } catch { coverage[n] = [] }
  }
  const summary = {
    schemaVersion: FR_HISTORY_SUMMARY_SCHEMA,
    builtAt: new Date().toISOString(),
    head: headSha(gitRoot),
    refsSig: built.sig,
    refsCount: built.count,
    names: names.length,
    coverage,
  }
  return { ok: true, summary, attempts }
}

/**
 * 刷新摘要：O_EXCL 锁（陈旧锁 10min 可回收）+ 构建（refs 稳定校验）+ 原子写。
 * 锁争抢 → { ok:false, code:'refresh_in_progress' }（不阻塞不重试）。
 */
export function refreshFrHistorySummary({ specBase, cwd = null }) {
  const lockPath = summaryLockPath(specBase)
  let locked = false
  try {
    try { mkdirSync(join(specBase, '.runtime', 'cache'), { recursive: true }) } catch { /* writeAtomicSync 自有 mkdir */ }
    try {
      writeFileSync(lockPath, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx' })
      locked = true
    } catch (e) {
      if (e && e.code === 'EEXIST') {
        // 陈旧锁回收（>10min 视为崩溃遗留）
        try {
          const age = Date.now() - statSync(lockPath).mtimeMs
          if (age > SUMMARY_LOCK_STALE_MS) {
            try { unlinkSync(lockPath) } catch { /* 竞态 */ }
            writeFileSync(lockPath, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx' })
            locked = true
          }
        } catch { /* 锁刚被释放等竞态：按占用处理 */ }
      } else {
        return { ok: false, code: 'lock_failed', error: (e && e.message) || String(e) }
      }
    }
    if (!locked) {
      return { ok: false, code: 'refresh_in_progress', message: '另一个 FR 历史覆盖摘要刷新正在进行（锁文件存在）', lock: lockPath }
    }
    const built = buildFrHistorySummary({ specBase, cwd })
    if (!built.ok) return { ok: false, code: built.error || 'build_failed', attempts: built.attempts || 0 }
    const outPath = frHistorySummaryPath(specBase)
    writeAtomicSync(outPath, JSON.stringify(built.summary, null, 2) + '\n')
    return {
      ok: true,
      path: outPath,
      builtAt: built.summary.builtAt,
      head: built.summary.head,
      refsSig: built.summary.refsSig,
      refsCount: built.summary.refsCount,
      names: built.summary.names,
      attempts: built.attempts,
    }
  } finally {
    if (locked) { try { unlinkSync(lockPath) } catch { /* 已被回收 */ } }
  }
}

/**
 * `sillyspec knowledge fr-rot [--refresh] [--change <名>] [--files a,b]` 实现（JSON 输出，
 * 与 knowledge 命令族一致）。纯读不写盘；--refresh 为唯一写面。
 */
export function cmdFrRot(dir, args = [], opts = {}) {
  const specBase = opts.specDir || join(dir, '.sillyspec')
  const has = (f) => args.includes(f)
  const flag = (name) => { const i = args.indexOf(name); return i !== -1 && i + 1 < args.length ? args[i + 1] : null }
  const emit = (payload) => { console.log(JSON.stringify(payload, null, 2)); return payload }
  if (has('--refresh')) {
    return emit(refreshFrHistorySummary({ specBase, cwd: dir }))
  }
  const st = readFrHistorySummary(specBase, { cwd: dir })
  const out = {
    ok: st.status === 'ok',
    status: st.status,
    ...(st.reason ? { reason: st.reason } : {}),
    path: frHistorySummaryPath(specBase),
  }
  if (st.summary) {
    const cov = st.summary.coverage || {}
    const keys = Object.keys(cov)
    out.builtAt = st.summary.builtAt
    out.head = st.summary.head
    out.refsSig = st.summary.refsSig
    out.refsCount = st.summary.refsCount
    out.names = keys.length
    out.nonEmpty = keys.filter((k) => Array.isArray(cov[k]) && cov[k].length > 0).length
  }
  const changeName = flag('--change')
  if (changeName) {
    const filesFlag = flag('--files')
    let files = filesFlag ? String(filesFlag).split(',').map((s) => s.trim()).filter(Boolean) : []
    if (files.length === 0) {
      const archDir = join(specBase, 'changes', 'archive', changeName)
      const activeDir = join(specBase, 'changes', changeName)
      try { files = archiveDeliverableFiles(existsSync(archDir) ? archDir : activeDir) } catch { files = [] }
    }
    const lookup = st.status === 'ok' ? makeFrHistoryLookup(st.summary) : (() => null)
    const q = activeFrCoverageHits({
      specBase,
      change: changeName,
      changeDir: join(specBase, 'changes', changeName),
      files,
      historyLookup: lookup,
    })
    out.change = changeName
    out.files = files
    out.evaluation = {
      domains: q.domains,
      hits: q.hits.length,
      skip: q.skip || 0,
      unknown: q.unknownFrCount || 0,
      pending: q.pendingFrCount || 0,
      hitIds: q.hits.map((h) => h.id),
    }
  }
  if (st.status !== 'ok' && out.ok) out.ok = false
  if (st.status === 'missing' || st.status === 'corrupt') {
    out.hint = '运行 sillyspec knowledge fr-rot --refresh 生成/重建摘要'
  }
  return emit(out)
}
