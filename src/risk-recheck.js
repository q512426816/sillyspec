/**
 * risk-recheck.js — v3 动码后冻结 diff 结构化信号复核（纯函数；只 import Layer 0）。
 * 只加严不放宽：命中的信号只用于触发 missed，绝不作为免检依据。
 */
import { createHash } from 'node:crypto'
import { RISK_DIMENSIONS } from './risk-triage.js'
import {
  PRIMITIVE_RE, IRREVERSIBLE_PATH_RE, IRREVERSIBLE_DDL_RE,
  DECLARATION_RE, ENTRY_RE, PERMISSION_RE,
} from './risk-signals.js'
import { scopeEntryMatches } from './change-list.js'

const normalizeLf = (s) => String(s || '').replace(/\r\n/g, '\n')
const sha256 = (s) => createHash('sha256').update(normalizeLf(s), 'utf8').digest('hex')

function diffFiles(patchText) {
  const files = new Set()
  const added = new Set()
  const deleted = new Set()
  const lines = normalizeLf(patchText).split('\n')
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\+\+\+ b\/(.+)$/)
    if (m) files.add(m[1].trim())
    const n = lines[i].match(/^--- a\/(.+)$/)
    if (n) files.add(n[1].trim())
    if (/^\+\+\+ \/dev\/null$/.test(lines[i])) added.add('__new__')
    if (/^--- \/dev\/null$/.test(lines[i])) deleted.add('__del__')
  }
  // 以 diff --git a/x b/y 捕捉新增/删除文件名，避免只靠 /dev/null 丢路径
  for (const m of normalizeLf(patchText).matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)) {
    if (m[1] === '/dev/null' || m[2] === '/dev/null') continue
    files.add(m[1]); files.add(m[2])
  }
  const newFiles = []
  const delFiles = []
  for (let i = 0; i < lines.length; i++) {
    const plus = lines[i].match(/^\+\+\+ b\/(.+)$/)
    if (plus && i > 0 && /^--- \/dev\/null$/.test(lines[i - 1])) newFiles.push(plus[1].trim())
    const minus = lines[i].match(/^--- a\/(.+)$/)
    if (minus && i + 1 < lines.length && /^\+\+\+ \/dev\/null$/.test(lines[i + 1])) delFiles.push(minus[1].trim())
  }
  return { files: [...files], newFiles, delFiles }
}

// 目录条目形态（2026-12-24-micro-scope-delivery-governance D-011@v1 矩阵）：`src/` / `src/cmd/` / `src/cmd`
// （升档回填经 normalizePath 剥尾斜杠）——最后段不含扩展名点；裸单词（`src`）不认，防说明列英文词误收。
const DIR_ENTRY_RE = /^(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_-]*$/

function declaredPaths(designText) {
  const lines = normalizeLf(designText).split('\n')
  const start = lines.findIndex((l) => /^##\s+文件变更清单/.test(l.trim()))
  if (start === -1) return []
  const out = new Set()
  for (let i = start + 1; i < lines.length && !/^##\s/.test(lines[i]); i++) {
    const row = lines[i].trim()
    if (!row.startsWith('|')) continue
    const cells = row.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
    for (let ci = 0; ci < cells.length; ci++) {
      const p = cells[ci].replace(/`/g, '').replace(/^NEW:/, '').trim()
      if (/^(?:src\/|test\/|docs\/|assets\/|\.claude\/|templates\/|[A-Za-z0-9_.-]+\/).+\.[A-Za-z0-9]+$/.test(p)) out.add(p)
      // 目录条目只在路径列（brainstorm 模板第 2 列）认——说明列的目录样文本不入声明面
      else if (ci === 1 && DIR_ENTRY_RE.test(p)) out.add(p)
    }
  }
  return [...out]
}

function canonFreezeMeta(meta) {
  if (!meta || typeof meta !== 'object') return null
  const repos = (meta.scopeAudit && Array.isArray(meta.scopeAudit.repos) ? meta.scopeAudit.repos : [])
    .filter((r) => r && r.key !== 'main')
    .map((r) => ({
      key: r.key ?? null,
      anchor: r.anchor ?? null,
      degraded: Boolean(r.degraded),
      degradedReason: r.degradedReason ?? null,
      patchSha256: r.patchSha256 ?? null,
      contentSha256: typeof r.patch === 'string' ? sha256(r.patch) : null,
    }))
    .sort((a, b) => String(a.key).localeCompare(String(b.key)))
  const fields = ['savedAt', 'head', 'baseline', 'patchStatus', 'patchSha256']
  const out = {}
  for (const f of fields) out[f] = meta[f] ?? null
  out.repos = repos
  return out
}

/**
 * 复核冻结 diff 的结构化信号并计算冻结指纹。
 * @param {{designText?:string, anchor?:object, patchTexts?:string|string[], changePatchMeta?:object, effectiveExpanded?:string[]}} input
 */
export function recheckRiskTriage({ designText = '', anchor = null, patchTexts = '', changePatchMeta = null, effectiveExpanded = [] } = {}) {
  const texts = Array.isArray(patchTexts) ? patchTexts.filter((t) => typeof t === 'string' && t) : (typeof patchTexts === 'string' && patchTexts ? [patchTexts] : [])
  const mainText = texts.join('\n')
  const metaWrap = changePatchMeta && typeof changePatchMeta === 'object' ? changePatchMeta : null
  const wrappedShape = Boolean(metaWrap && (Object.prototype.hasOwnProperty.call(metaWrap, 'meta') || Object.prototype.hasOwnProperty.call(metaWrap, 'substepsPatch')))
  const meta = wrappedShape
    ? (metaWrap.meta && typeof metaWrap.meta === 'object' ? metaWrap.meta : null)
    : (metaWrap || null)
  const repos = meta && meta.scopeAudit && Array.isArray(meta.scopeAudit.repos) ? meta.scopeAudit.repos.filter((r) => r && r.key !== 'main') : []
  const substepsPatch = wrappedShape ? metaWrap.substepsPatch : (metaWrap && metaWrap.__substepsPatch)
  const forcedUnavailable = Boolean(metaWrap && (metaWrap.patchUnavailable === true || metaWrap.__patchUnavailable === true))
    || substepsPatch === 'pending'
    || Boolean(meta && meta.__patchUnavailable === true)
  // 任意外仓缺正文或缺摘要（或 degraded）都不可用；主仓 patch 可空但必须由完整外仓冻结补足
  const repoBroken = repos.some((r) => r.degraded === true
    || typeof r.patch !== 'string' || r.patch.length === 0
    || typeof r.patchSha256 !== 'string' || r.patchSha256.length === 0)
  const metaMissing = !meta || Object.keys(meta).length === 0
  const metaFailed = Boolean(meta && meta.patchStatus === 'failed')
  const mainPresent = texts.some((t) => typeof t === 'string' && t.length > 0)
  const outerPresent = repos.some((r) => typeof r.patch === 'string' && r.patch.length > 0)
  const patchUnavailable = Boolean(forcedUnavailable || metaMissing || metaFailed || repoBroken || (!mainPresent && !outerPresent))
  const freeze = canonFreezeMeta(meta)
  const freezeRound = freeze
    ? { savedAt: freeze.savedAt, head: freeze.head, baseline: freeze.baseline, patchStatus: freeze.patchStatus, repoKeys: (freeze.repos || []).map((r) => r.key) }
    : { savedAt: null, head: null, baseline: null, patchStatus: null, repoKeys: [] }
  const patchIdentityReusable = Boolean(freeze && !patchUnavailable && (freeze.savedAt || freeze.head || freeze.patchStatus || (freeze.repos && freeze.repos.length > 0)))
  const patchFingerprint = sha256(JSON.stringify({
    schemaVersion: 1,
    mainContent: mainText ? sha256(mainText) : null,
    patchMeta: freeze,
    patchUnavailable,
    substepsPatch: substepsPatch ?? null,
  }))

  const signals = { contract: [], boundaries: [], risks: [], entries: [] }
  const add = (key, reason) => { if (!signals[key].includes(reason)) signals[key].push(reason) }
  const { files, newFiles, delFiles } = diffFiles(mainText)
  const declared = declaredPaths(designText)
  // 清单外信号匹配（2026-12-24-micro-scope-delivery-governance D-011@v1 矩阵）：Set.has 精确 → scopeEntryMatches
  // ——design 目录条目（含 micro 升档回填 `src/`）下目录内文件不误报「清单外文件」、不多拦一轮 --accept-risk-gap
  const isDeclaredFile = (f) => declared.some((d) => scopeEntryMatches(f, d))
  if (newFiles.length > 0) add('contract', `新增文件：${newFiles.slice(0, 3).join('、')}`)
  if (delFiles.length > 0) add('contract', `删除文件：${delFiles.slice(0, 3).join('、')}`)
  if (repos.length > 0) {
    add('contract', `外仓冻结面 ${repos.length} 仓`)
    add('entries', `外仓冻结面 ${repos.length} 仓`)
  }
  if (PRIMITIVE_RE.test(mainText)) add('boundaries', 'diff 命中并发/游标/取消原语')
  const changed = normalizeLf(mainText).split('\n').filter((l) => /^[+-]/.test(l) && !/^(?:\+\+\+|---)/.test(l))
  const changedText = changed.join('\n')
  if (DECLARATION_RE.test(changedText)) add('contract', '已有文件内声明/签名变化')
  if (ENTRY_RE.test(changedText)) add('entries', '已有文件内入口/路由/命令变化')
  if (PERMISSION_RE.test(changedText) || PERMISSION_RE.test(mainText)) add('risks', '权限/鉴权标识变化')
  if (files.some((p) => IRREVERSIBLE_PATH_RE.test(p)) || IRREVERSIBLE_PATH_RE.test(mainText)) add('risks', '不可逆面路径命中')
  if (IRREVERSIBLE_DDL_RE.test(mainText)) add('risks', '不可逆 DDL 命中')
  if (patchUnavailable) add('risks', '冻结 patch 不可得（fail-closed）')
  for (const f of files) {
    if (declared.length > 0 && !isDeclaredFile(f) && !f.startsWith('.sillyspec/')) add('entries', `diff 触达文件清单外文件：${f}`)
  }
  for (const r of repos) {
    const text = typeof r.patch === 'string' ? r.patch : ''
    if (text) {
      if (PRIMITIVE_RE.test(text)) add('boundaries', `外仓 ${r.key} diff 命中并发原语`)
      if (DECLARATION_RE.test(text)) add('contract', `外仓 ${r.key} 声明变化`)
      if (ENTRY_RE.test(text)) add('entries', `外仓 ${r.key} 入口变化`)
      if (PERMISSION_RE.test(text) || IRREVERSIBLE_DDL_RE.test(text)) add('risks', `外仓 ${r.key} 权限/DDL 变化`)
    }
  }
  const expanded = new Set(Array.isArray(effectiveExpanded) ? effectiveExpanded : [])
  const missed = RISK_DIMENSIONS
    .filter((d) => !expanded.has(d.key) && signals[d.key].length > 0)
    .map((d) => ({ key: d.key, heading: d.heading, signals: signals[d.key] }))
  const checkedSignals = RISK_DIMENSIONS.flatMap((d) => signals[d.key].map((s) => `${d.key}:${s}`))
  return { missed, checkedSignals, patchFingerprint, patchIdentityReusable, patchUnavailable, freezeRound }
}

export default { recheckRiskTriage }
