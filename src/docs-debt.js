/**
 * docs-debt — 模块文档欠账事实计算（change: 2026-08-15-docs-debt-inject，债单第六节）
 *
 * 原则："CLI 算事实注入"——git 事实算出本变更触及模块的文档欠账，注入 Wave prompt 的是
 * 结论不是要求（advisory 不阻断，无债零输出，D-005）。
 *
 * 归属三级（D-003）：module.paths || module.core_files（读端口径同 prompt.js loadModuleContextIndex）
 *   → 模块卡 doc 内容中的文件路径字面量（v1 map 兼容）→ 未匹配归 unmapped。
 * behind 口径（D-004）：每模块两次 git log -1 --format="%h %ct" 取时间戳判方向，
 *   behind = rev-list --count docCommit..srcCommit；untracked 卡 behind=null 显式"卡片从未提交"；
 *   git 失败/超时 5s → 该模块 behind=null + 降级注记，不抛。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { spawn } from 'node:child_process'
import { safeGit } from './git-helper.js'
import { modulePathMatches, parseModuleMapSimple } from './modules.js'
import { runDocsCheck, readDocsCheckConfig, parseDecisionEntries, anchorFilePath } from './docs-check.js'
import { decisionChangeQualifier } from './knowledge-match.js'
import { writeAtomicSync } from './fs-atomic.js'
import { awaitSpawnSettled } from './spawn-settle.js'

/** safeGit 超时（大仓 git log 慢时降级该模块，不挂起 Wave 渲染） */
const GIT_TIMEOUT_MS = 5000

/** realpath 归一（失败回退原值——路径不可及时保持调用方原有行为） */
function realpathSafe(p) {
  try { return realpathSync(p) } catch { return p }
}

// ── behind 结果缓存与后台预热（2026-12-31-flow-start-knowledge-perf FR-04）──────────────
// 背景：平台仓 flow start 的 renderThinDocsDebt 实测 23s——15 个模块逐个 2 次
// `git log -1 -- <path>`（1.4-1.6s/次）+ `rev-list --count`（0.35s/次）。
// 方案：computeDocsDebt 按「模块 + 源码路径集 + 文档路径」缓存 behind 结果到
// .runtime/cache/docs-debt-cache.json；条目带计算时 repo HEAD（src/doc 两侧）：
//   - HEAD 未变 → 直接复用（零 git log）；
//   - HEAD 前进 → 一次 `git merge-base --is-ancestor` + 一次 `git diff --name-only old..new`
//     判定受影响模块（精确路径交集），仅重算受影响者；非祖先（rebase/amend）则全量重算；
//   - 预算（renderThinDocsDebt 传 budgetMs）：超预算的未算模块 deferred 跳过（本次不出行）、
//     写 docs-debt.degrade.json 留痕，并由 renderThinDocsDebt 触发后台预热子进程
//     （spawnDocsDebtWarm → warmDocsDebtCache 全量算完落缓存；O_EXCL 单飞锁）。
// 缓存/留痕均锚定 specBase/.runtime/cache；SILLYSPEC_HOT_CACHE=off 关闭缓存读写；fail-soft。

const DOCS_DEBT_CACHE_FILENAME = 'docs-debt-cache.json'
const DOCS_DEBT_CACHE_SCHEMA = 1
const DOCS_DEBT_DEFER_TRACE_FILENAME = 'docs-debt.degrade.json'
const DOCS_DEBT_WARM_MARKER_FILENAME = 'docs-debt.warm.json'
export const DOCS_DEBT_WARM_LOCK_FILENAME = 'docs-debt.warm.lock'
const DOCS_DEBT_WARM_LOCK_STALE_MS = 15 * 60 * 1000
const ENV_WARM_SPEC = 'SILLYSPEC_DOCS_DEBT_WARM_SPEC'
const ENV_WARM_ROOT = 'SILLYSPEC_DOCS_DEBT_WARM_ROOT'
const ENV_WARM_FILES = 'SILLYSPEC_DOCS_DEBT_WARM_FILES'
const ENV_WARM_LOCK_OWNED = 'SILLYSPEC_DOCS_DEBT_WARM_LOCKED'

function docsDebtCachePath(specBase) {
  return join(specBase, '.runtime', 'cache', DOCS_DEBT_CACHE_FILENAME)
}
function docsDebtWarmLockPath(specBase) {
  return join(specBase, '.runtime', 'cache', DOCS_DEBT_WARM_LOCK_FILENAME)
}
function readDocsDebtCache(specBase) {
  if (process.env.SILLYSPEC_HOT_CACHE === 'off') return null
  try {
    const j = JSON.parse(readFileSync(docsDebtCachePath(specBase), 'utf8'))
    if (!j || j.schemaVersion !== DOCS_DEBT_CACHE_SCHEMA) return null
    if (!j.projects || typeof j.projects !== 'object' || Array.isArray(j.projects)) return null
    return j
  } catch { return null }
}
function writeDocsDebtCache(specBase, obj) {
  if (process.env.SILLYSPEC_HOT_CACHE === 'off') return
  try { writeAtomicSync(docsDebtCachePath(specBase), JSON.stringify(obj)) } catch { /* 写失败 fail-soft */ }
}
function docsDebtProjectKey(projectName, projectRoot, docGitRoot) {
  return `${String(projectName || '')}|${String(projectRoot || '')}|${String(docGitRoot || '')}`
}
function moduleEntryKey(files, docGitPath) {
  const norm = [...new Set((Array.isArray(files) ? files : []).map((f) => String(f || '').replace(/\\/g, '/')))].sort()
  return `${norm.join('\n')}|${String(docGitPath || '')}`
}
function repoHeadOf(gitRoot, memo = null) {
  if (!gitRoot) return null
  if (memo && memo.has(`head:${gitRoot}`)) return memo.get(`head:${gitRoot}`)
  const r = safeGit(gitRoot, ['rev-parse', 'HEAD'], { timeout: GIT_TIMEOUT_MS })
  const sha = (!r.error && r.value) ? String(r.value).trim() || null : null
  if (memo) memo.set(`head:${gitRoot}`, sha)
  return sha
}
/** old..new 间变更文件集；非祖先/失败 → null（调用方按全量重算）。 */
function changedFilesBetween(gitRoot, oldHead, newHead, memo = null) {
  if (!oldHead || !newHead) return null
  if (oldHead === newHead) return new Set()
  const key = `diff:${gitRoot}|${oldHead}..${newHead}`
  if (memo && memo.has(key)) return memo.get(key)
  let out = null
  const anc = safeGit(gitRoot, ['merge-base', '--is-ancestor', oldHead, newHead], { timeout: GIT_TIMEOUT_MS })
  if (!anc.error) {
    const diff = safeGit(gitRoot, ['diff', '--name-only', `${oldHead}..${newHead}`], { timeout: GIT_TIMEOUT_MS, trim: false })
    if (!diff.error) {
      out = new Set()
      for (const line of String(diff.value || '').split(/\r?\n/)) {
        const v = line.trim().replace(/\\/g, '/')
        if (v) out.add(v)
      }
    }
  }
  if (memo) memo.set(key, out)
  return out
}
function recordDocsDebtDefer(specBase, deferredCount) {
  try {
    const p = join(specBase, '.runtime', 'cache', DOCS_DEBT_DEFER_TRACE_FILENAME)
    let prev = null
    try { prev = JSON.parse(readFileSync(p, 'utf8')) } catch { /* 首次/坏文件 */ }
    const next = {
      schemaVersion: 1,
      count: (prev && Number.isFinite(prev.count) ? prev.count : 0) + 1,
      last: { at: new Date().toISOString(), specBase: String(specBase || ''), deferred: Number(deferredCount) || 0, reason: 'budget-exceeded' },
    }
    writeAtomicSync(p, JSON.stringify(next, null, 2) + '\n')
  } catch { /* 留痕失败不阻断 */ }
}
function buildWarmBootstrap() {
  const selfUrl = new URL('./docs-debt.js', import.meta.url).href
  return `import(${JSON.stringify(selfUrl)}).then(m=>m.warmDocsDebtFromEnv()).catch(e=>{console.error('[docs-debt-warm] 预热进程异常退出:',(e&&e.message)||e);process.exit(1)});`
}
/**
 * 父侧单飞预热：O_EXCL 锁（>15min 陈旧回收）+ detached 子进程全量算 docs-debt 缓存写盘。
 * fail-soft 永不 reject。
 */
export async function spawnDocsDebtWarm(specBase, projectRoot, changedFiles = [], { spawnImpl = spawn, env = process.env, now = Date.now } = {}) {
  try {
    if (!specBase) return { status: 'skipped', reason: 'no-spec-base' }
    if (env.SILLYSPEC_DOCS_DEBT_WARM_BG === '0') return { status: 'skipped', reason: 'SILLYSPEC_DOCS_DEBT_WARM_BG=0' }
    if (env.SILLYSPEC_HOT_CACHE === 'off') return { status: 'skipped', reason: 'SILLYSPEC_HOT_CACHE=off' }
    const lockPath = docsDebtWarmLockPath(specBase)
    let acquired = false
    try {
      mkdirSync(join(specBase, '.runtime', 'cache'), { recursive: true })
      writeFileSync(lockPath, JSON.stringify({ pid: process.pid, at: new Date(now()).toISOString() }), { flag: 'wx' })
      acquired = true
    } catch (e) {
      if (e && e.code === 'EEXIST') {
        try {
          if (now() - statSync(lockPath).mtimeMs > DOCS_DEBT_WARM_LOCK_STALE_MS) {
            try { unlinkSync(lockPath) } catch { /* 竞态 */ }
            writeFileSync(lockPath, JSON.stringify({ pid: process.pid, at: new Date(now()).toISOString() }), { flag: 'wx' })
            acquired = true
          }
        } catch { /* 竞态按占用处理 */ }
      } else {
        return { status: 'failed', error: (e && e.message) || String(e) }
      }
    }
    if (!acquired) return { status: 'skipped', reason: 'refresh-in-flight', lock: lockPath }
    const child = spawnImpl(process.execPath, ['-e', buildWarmBootstrap()], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...env,
        [ENV_WARM_SPEC]: String(specBase),
        [ENV_WARM_ROOT]: String(projectRoot || ''),
        [ENV_WARM_FILES]: JSON.stringify(Array.isArray(changedFiles) ? changedFiles.map(String) : []),
        [ENV_WARM_LOCK_OWNED]: '1',
      },
    })
    child.unref?.()
    await awaitSpawnSettled(child)
    return { status: 'spawned', pid: child?.pid ?? null }
  } catch (e) {
    try { unlinkSync(docsDebtWarmLockPath(specBase)) } catch { /* ignore */ }
    return { status: 'failed', error: (e && e.message) || String(e) }
  }
}
/** 全量算命中模块的 behind 并落缓存（无预算；预热子侧与测试用）。 */
export async function warmDocsDebtCache({ specBase, projectRoot, changedFiles = [] } = {}) {
  if (!specBase) return { ok: false, error: 'missing specBase', modules: 0 }
  let maps = []
  try {
    // 动态 import 防静态环（module-resolve → stages/execute → docs-debt）
    const { collectModuleMaps } = await import('./module-resolve.js')
    maps = collectModuleMaps({ cwd: projectRoot || specBase, specBase })
  } catch (e) { return { ok: false, error: (e && e.message) || String(e), modules: 0 } }
  let modules = 0
  const headMemo = new Map()
  for (const map of maps) {
    try {
      const r = computeDocsDebt({ projectRoot: projectRoot || specBase, specBase, projectName: map.project, changedFiles, _headMemo: headMemo })
      if (Array.isArray(r && r.entries)) modules += r.entries.length
    } catch { /* 单项目失败跳过 */ }
  }
  return { ok: true, modules, projects: maps.length }
}
/** 子侧入口（bootstrap 调用）：全量预热 + marker + 删锁。永不 reject。 */
export async function warmDocsDebtFromEnv(env = process.env) {
  const specBase = env[ENV_WARM_SPEC]
  const projectRoot = env[ENV_WARM_ROOT] || ''
  if (!specBase) return { ok: false, error: `missing ${ENV_WARM_SPEC}` }
  let changedFiles = []
  try { changedFiles = JSON.parse(env[ENV_WARM_FILES] || '[]') } catch { changedFiles = [] }
  if (!Array.isArray(changedFiles)) changedFiles = []
  const t0 = Date.now()
  try {
    const r = await warmDocsDebtCache({ specBase, projectRoot, changedFiles })
    const result = { warmedAt: new Date(t0).toISOString(), durationMs: Date.now() - t0, specBase: String(specBase), projectRoot: String(projectRoot), modules: r.modules || 0, ok: !!r.ok }
    try {
      writeAtomicSync(join(specBase, '.runtime', 'cache', DOCS_DEBT_WARM_MARKER_FILENAME), JSON.stringify(result) + '\n')
    } catch { /* marker 写失败静默 */ }
    return { ...result, ...(r.ok ? {} : { error: r.error }) }
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) }
  } finally {
    if (env[ENV_WARM_LOCK_OWNED] === '1') {
      try { unlinkSync(docsDebtWarmLockPath(specBase)) } catch { /* 已被回收 */ }
    }
  }
}

/**
 * 纯函数：把 changedFiles 归属到模块。
 * @param {string[]} changedFiles 变更文件（POSIX 相对路径）
 * @param {object} moduleIndex parseModuleMapSimple 返回值（{ modules: { id: { paths?, core_files?, doc? } } }）
 * @param {{ cardsDir: string }} opts cardsDir = <specBase>/docs/<project>/modules
 * @returns {{ byModule: Map<string, { doc: string, files: string[] }>, unmapped: string[] }}
 */
export function matchFilesToModules(changedFiles, moduleIndex, opts = {}) {
  const byModule = new Map()
  const unmapped = []
  // parseModuleMapSimple 返回扁平模块对象（{ id: {paths?, core_files?, doc?} }，无 .modules 包层）
  const modules = moduleIndex && !moduleIndex.modules ? moduleIndex : (moduleIndex?.modules || {})
  const cardsDir = opts.cardsDir

  // 模块 → 候选路径集合（一级：paths || core_files；同时预载卡片内容供二级）
  const modulePaths = new Map() // moduleId → string[]
  const cardContents = new Map() // moduleId → string
  for (const [id, m] of Object.entries(modules)) {
    const ps = [...(Array.isArray(m.paths) ? m.paths : []), ...(Array.isArray(m.core_files) ? m.core_files : [])]
    modulePaths.set(id, ps)
    if (cardsDir && m.doc) {
      const cardPath = join(cardsDir, m.doc.replace(/^modules\//, ''))
      if (existsSync(cardPath)) {
        try { cardContents.set(id, readFileSync(cardPath, 'utf8')) } catch { /* 降级二级 */ }
      }
    }
  }

  for (const f of changedFiles) {
    let matched = null
    // 一级：paths/core_files 前缀或字面量命中（含 glob 形态——modulePathMatches 统一入口）
    for (const [id, ps] of modulePaths) {
      if (ps.some((p) => modulePathMatches(f, p))) {
        matched = id; break
      }
    }
    // 二级：卡片 doc 内容中的文件路径字面量（精确子串）
    if (!matched) {
      for (const [id, content] of cardContents) {
        if (content && content.includes(f)) { matched = id; break }
      }
    }
    // 二级b：裸文件名匹配——卡片引用习惯是裸名（`execute.js` 而非 `src/stages/execute.js`，
    // 本仓 stages.md 实证），全路径 includes 对这类卡永远落空 → 归属 unmapped（假"无归属"）。
    // 规则：基名在卡内存在"独立出现"（两侧均非路径/标识符字符），防 a.js 误配 xa.js.txt 等。
    // 全路径命中（上面循环）优先，裸名仅在未命中时兜底。
    if (!matched) {
      const base = f.slice(f.lastIndexOf('/') + 1)
      if (base && !base.startsWith('.')) {
        outer: for (const [id, content] of cardContents) {
          if (!content) continue
          let pos = content.indexOf(base)
          while (pos !== -1) {
            const before = pos > 0 ? content[pos - 1] : ''
            const after = content[pos + base.length] || ''
            const beforeOk = before === '' || !/[A-Za-z0-9_\/.\-]/.test(before)
            const afterOk = after === '' || !/[A-Za-z0-9_\-./]/.test(after)
            if (beforeOk && afterOk) { matched = id; break outer }
            pos = content.indexOf(base, pos + 1)
          }
        }
      }
    }
    if (!matched) { unmapped.push(f); continue }
    const entry = byModule.get(matched) || { doc: modules[matched].doc || '', files: [] }
    entry.files.push(f)
    byModule.set(matched, entry)
  }
  return { byModule, unmapped }
}

/** "h ct" 输出解析（git log -1 --format=%h %ct 的单行值）→ { h, ct }；空输出 → null。
 *  刻意不额外校验 ct 可析性——与 moduleDebt 原内联解析逐字等价（含畸形输出 NaN ct 形态），
 *  保证公共抽取零行为漂移。 */
function parseHct(out) {
  if (!out || !out.trim()) return null
  const [h, ct] = out.trim().split(' ')
  return { h, ct: parseInt(ct, 10) }
}

/** behind 公共口径（D-004；2026-08-23-adopt-harness-practices task-05 抽公共实现）：双 commit
 *  时间戳判方向 + rev-list 计数。src.ct >= ref.ct → rev-list --count ref..src（git 失败 →
 *  behind=null + degraded=true，不抛）；src 时间戳落后 ref → behind=0。ct 相等也进对账
 *  （同一秒内的提交——测试/快速序列场景），由 rev-list count 分晓。
 *  moduleDebt 与 computeModuleBehind 共用——behind 口径单一真相源。 */
function behindWithDirection(gitRoot, srcCommit, refCommit) {
  if (srcCommit.ct >= refCommit.ct) {
    const cnt = safeGit(gitRoot, ['rev-list', '--count', `${refCommit.h}..${srcCommit.h}`], { timeout: GIT_TIMEOUT_MS })
    const behind = cnt.error ? null : parseInt(cnt.value, 10)
    return { behind, degraded: behind === null }
  }
  return { behind: 0, degraded: false }
}

/** 单模块欠账：双 commit 时间戳判方向 + rev-list 计数（复用 parseHct/behindWithDirection 公共
 * 实现，抽取前后逐字等价，C-10）。全失败 → behind null + 注记。
 * docGitPath：模块卡的 git 相对路径（specBase 相对 projectRoot 换算——specBase 在项目内时
 * 是 .sillyspec/docs/<p>/modules/<id>.md；平台模式 specBase 在仓外时卡片不在 git 内 →
 * docLog 恒失败 → 走"从未提交"形态，如实呈现）。 */
function moduleDebt(projectRoot, moduleId, entry, docGitPath, docGitRoot) {
  const notes = []
  const srcPaths = entry.files
  const srcLog = safeGit(projectRoot, ['log', '-1', '--format=%h %ct', '--', ...srcPaths], { timeout: GIT_TIMEOUT_MS })
  let behind = null
  let srcCommit = null
  let docCommit = null
  let neverCommitted = false
  srcCommit = (!srcLog.error && srcLog.value) ? parseHct(srcLog.value) : null
  if (!srcCommit) notes.push('源码 commit 历史不可得（新文件或 git 失败）')
  if (docGitPath) {
    // 卡片历史在卡片所在 git 仓查（docGitRoot；linked worktree 场景 = 主仓根），
    // 源码历史在 projectRoot 查——两侧 commit 同属一个仓库历史可 rev-list 对账
    const docGitCwd = docGitRoot || projectRoot
    const docLog = safeGit(docGitCwd, ['log', '-1', '--format=%h %ct', '--', docGitPath], { timeout: GIT_TIMEOUT_MS })
    docCommit = (!docLog.error && docLog.value) ? parseHct(docLog.value) : null
    if (!docCommit) neverCommitted = true
  }
  if (srcCommit && !docCommit) {
    // 有源码历史但卡片从未提交 → 欠账最重形态
    return { module: moduleId, ...entry, srcCommit: srcCommit.h, docCommit: null, behind: null, neverCommitted: true, notes }
  }
  if (srcCommit && docCommit) {
    behind = behindWithDirection(docGitRoot || projectRoot, srcCommit, docCommit).behind
    if (behind === null) notes.push('rev-list 失败降级')
  }
  return { module: moduleId, ...entry, srcCommit: srcCommit?.h || null, docCommit: docCommit?.h || null, behind, neverCommitted, notes }
}

/**
 * 公共导出（C-10，2026-08-23-adopt-harness-practices task-05）：模块源码在参考 commit 后的
 * 前进数（behind）。口径同 moduleDebt（D-004：双 commit 时间戳判方向 + rev-list 计数，复用
 * behindWithDirection；git 失败/输入缺失 → behind=null + degraded=true，不抛）。
 * 消费方：docs-check 决策规则 behind 复核（决策锚定模块源码在「最近确认」commit 后的前进数）。
 * 不改 moduleDebt 对外行为与既有返回结构（computeDocsDebt / matchFilesToModules 输出不变）。
 * @param {string} moduleId 模块 id（_module-map.yaml 键；决策规则里 = 条目所在域文件名）
 * @param {string} lastConfirmedCommit 参考 commit（决策「最近确认」hash；空/「未记录」/非 hash 串 → degraded）
 * @param {{ projectRoot?: string, srcPaths?: string[], moduleIndex?: object }} [opts]
 *   projectRoot git 锚（缺省 process.cwd()）；srcPaths 显式源码路径集（优先）；
 *   moduleIndex _module-map 解析结果（平铺或 {modules} 包裹均可，取该模块 paths∪core_files 兜底）
 * @returns {{ behind: number|null, degraded: boolean }} degraded=true = behind 不可得
 *   （路径集为空 / 参考 commit 不可解析 / git 失败），调用方降级呈现不阻断
 */
export function computeModuleBehind(moduleId, lastConfirmedCommit, opts = {}) {
  const projectRoot = opts.projectRoot || process.cwd()
  let srcPaths = Array.isArray(opts.srcPaths) ? opts.srcPaths.filter(Boolean).map(p => String(p)) : null
  if ((!srcPaths || srcPaths.length === 0) && opts.moduleIndex) {
    const flat = opts.moduleIndex.modules ? opts.moduleIndex.modules : opts.moduleIndex
    const m = flat && typeof flat === 'object' ? flat[moduleId] : null
    if (m) srcPaths = [...(Array.isArray(m.paths) ? m.paths : []), ...(Array.isArray(m.core_files) ? m.core_files : [])]
  }
  if (!srcPaths || srcPaths.length === 0) return { behind: null, degraded: true }
  const ref = String(lastConfirmedCommit || '').trim()
  if (!/^[0-9a-f]{4,40}$/i.test(ref)) return { behind: null, degraded: true }
  const srcCommit = parseHct(safeGit(projectRoot, ['log', '-1', '--format=%h %ct', '--', ...srcPaths], { timeout: GIT_TIMEOUT_MS }).value)
  const refCommit = parseHct(safeGit(projectRoot, ['log', '-1', '--format=%h %ct', ref], { timeout: GIT_TIMEOUT_MS }).value)
  if (!srcCommit || !refCommit) return { behind: null, degraded: true }
  return behindWithDirection(projectRoot, srcCommit, refCommit)
}

/**
 * IO 入口：算模块文档欠账事实。
 * @param {{ projectRoot: string, specBase: string, projectName: string, changedFiles: string[],
 *   budgetMs?: number, includeInline?: boolean, _headMemo?: Map }} opts
 *   projectRoot：git 锚（worktree 根或 cwd）；specBase/projectName：module-map 与卡片定位；
 *   budgetMs（可选）：给定则超预算的未命中模块 deferred 跳过（{ deferred: string[] } 返回）；
 *   includeInline（默认 true）：false 时跳过卡内失效引用检查（不展示该行的 thin 渲染用）
 * @returns {{ ok: boolean, facts: string, entries: object[], unmapped: string[], deferred: string[] }}
 *   ok=false = 归属数据缺失（map 不存在/解析空）→ facts 为单行说明
 *   facts 空 = 无债（调用方零输出）
 */
export function computeDocsDebt(opts) {
  const { projectRoot, specBase, projectName, changedFiles = [], budgetMs, includeInline = true, _headMemo = null } = opts || {}
  const cardsDir = specBase && projectName ? join(specBase, 'docs', projectName, 'modules') : null
  const mapPath = cardsDir ? join(cardsDir, '_module-map.yaml') : null
  if (!mapPath || !existsSync(mapPath)) {
    return { ok: false, facts: '[docs-debt] 无 _module-map.yaml，模块归属数据缺失（跑 sillyspec modules rebuild 生成）', entries: [], unmapped: changedFiles, deferred: [] }
  }
  let moduleIndex
  try {
    moduleIndex = parseModuleMapSimple(readFileSync(mapPath, 'utf8'))
  } catch (e) {
    return { ok: false, facts: `[docs-debt] module-map 解析失败（${e.message}），跳过欠账计算`, entries: [], unmapped: changedFiles, deferred: [] }
  }
  if (!moduleIndex || Object.keys(moduleIndex.modules ? moduleIndex.modules : moduleIndex).length === 0) {
    return { ok: false, facts: '[docs-debt] module-map 解析为空（0 模块），归属数据缺失', entries: [], unmapped: changedFiles, deferred: [] }
  }
  const { byModule, unmapped } = matchFilesToModules(changedFiles, moduleIndex, { cardsDir })
  if (byModule.size === 0) {
    return { ok: true, facts: '', entries: [], unmapped, deferred: [] }
  }
  const entries = []
  const deferred = []
  // doc 的 git 锚定（execute 审查 FAIL-1 修复）：卡片查询按 specBase 所在 git 仓根算相对路径，
  // 不按 projectRoot——dogfood execute 场景 projectRoot=worktree 而 specBase=主仓/.sillyspec，
  // linked worktree 共享 git 历史，git -C <worktree> log -- <主仓相对路径> 查得到卡片真实历史；
  // 若按 projectRoot relative 判 null 会把"卡片在主仓 git 内"误报为"从未提交"（假事实）。
  // 平台模式 specRoot 在仓外（git -C specBase 失败/无 git）→ docGitPath=null 走"从未提交"如实呈现。
  let docGitRoot = null
  let docPathPrefix = null
  try {
    const specTop = safeGit(specBase, ['rev-parse', '--show-toplevel'], { timeout: GIT_TIMEOUT_MS })
    if (!specTop.error && specTop.value) {
      docGitRoot = specTop.value.trim()
      // macOS 坑：git 返回 realpath（/var → /private/var 的 symlink 解析），cardsDir 可能是
      // symlink 形态（tmpdir/用户项目路径经符号链接）——两侧不归一时 relative() 产出 ../..
      // 前缀 → 卡片被误判"从未提交"（假账）。两侧 realpathSync 归一后再算（失败回退原值）。
      const rel = relative(realpathSafe(docGitRoot), realpathSafe(cardsDir))
      if (rel && !rel.startsWith('..')) docPathPrefix = rel.replace(/\\/g, '/')
    }
  } catch { /* 保持 null */ }
  // ── behind 缓存与预算（2026-12-31-flow-start-knowledge-perf FR-04）──
  const headMemo = _headMemo instanceof Map ? _headMemo : new Map()
  const deadline = Number.isFinite(budgetMs) ? Date.now() + Math.max(0, budgetMs) : null
  const budgetExhausted = () => deadline !== null && Date.now() >= deadline
  const canUseCache = !!specBase && process.env.SILLYSPEC_HOT_CACHE !== 'off'
  const cacheObj = canUseCache ? (readDocsDebtCache(specBase) || { schemaVersion: DOCS_DEBT_CACHE_SCHEMA, projects: {} }) : null
  const projectKey = canUseCache ? docsDebtProjectKey(projectName, projectRoot, docGitRoot) : null
  let projectEntry = null
  if (cacheObj) {
    const cur = cacheObj.projects[projectKey]
    projectEntry = (cur && typeof cur === 'object') ? cur : { modules: {} }
    if (!projectEntry.modules || typeof projectEntry.modules !== 'object' || Array.isArray(projectEntry.modules)) projectEntry.modules = {}
    cacheObj.projects[projectKey] = projectEntry
  }
  const headSrc = repoHeadOf(projectRoot, headMemo)
  const docRoot = docGitRoot || projectRoot
  const headDoc = repoHeadOf(docRoot, headMemo)
  let cacheDirty = false
  for (const [id, entry] of byModule) {
    const docGitPath = docPathPrefix && entry.doc ? `${docPathPrefix}/${entry.doc.replace(/^modules\//, '')}` : null
    const key = moduleEntryKey(entry.files, docGitPath)
    const cached = canUseCache ? projectEntry.modules[id] : null
    const cacheValid = !!(cached && cached.key === key)
    const reuseEntry = () => ({
      module: id, ...entry,
      srcCommit: cached.srcCommit, docCommit: cached.docCommit,
      behind: cached.behind, neverCommitted: cached.neverCommitted,
      notes: Array.isArray(cached.notes) ? cached.notes : [],
    })
    if (cacheValid && cached.head === headSrc && cached.docHead === headDoc) {
      entries.push(reuseEntry())
      continue
    }
    if (budgetExhausted()) { deferred.push(id); continue }
    let srcReuse = false
    let docReuse = false
    if (cacheValid) {
      if (cached.head === headSrc) srcReuse = true
      else if (cached.head && headSrc) {
        const ch = changedFilesBetween(projectRoot, cached.head, headSrc, headMemo)
        if (ch) srcReuse = !entry.files.some((f) => ch.has(String(f || '').replace(/\\/g, '/')))
      }
      if (docGitPath) {
        if (cached.docHead === headDoc) docReuse = true
        else if (cached.docHead && headDoc) {
          const ch = changedFilesBetween(docRoot, cached.docHead, headDoc, headMemo)
          if (ch) docReuse = !ch.has(String(docGitPath).replace(/\\/g, '/'))
        }
      } else {
        docReuse = cached.docHead === headDoc
      }
    }
    if (cacheValid && srcReuse && docReuse) {
      entries.push(reuseEntry())
      if (cached.head !== headSrc || cached.docHead !== headDoc) {
        cached.head = headSrc
        cached.docHead = headDoc
        cacheDirty = true
      }
      continue
    }
    if (budgetExhausted()) { deferred.push(id); continue }
    const computed = moduleDebt(projectRoot, id, entry, docGitPath, docGitPath ? docGitRoot : null)
    entries.push(computed)
    if (canUseCache) {
      const cacheable = !(computed.behind === null && !computed.neverCommitted)
      if (cacheable) {
        projectEntry.modules[id] = {
          key, head: headSrc, docHead: headDoc,
          srcCommit: computed.srcCommit, docCommit: computed.docCommit,
          behind: computed.behind, neverCommitted: computed.neverCommitted,
          notes: Array.isArray(computed.notes) ? computed.notes : [],
        }
        cacheDirty = true
      } else if (cacheValid) {
        // 降级结果（behind=null 且非 neverCommitted）不缓存：移除旧条目避免下次按旧 HEAD 误复用
        delete projectEntry.modules[id]
        cacheDirty = true
      }
    }
  }
  if (canUseCache && cacheDirty) {
    try {
      const latest = readDocsDebtCache(specBase) || { schemaVersion: DOCS_DEBT_CACHE_SCHEMA, projects: {} }
      if (!latest.projects || typeof latest.projects !== 'object') latest.projects = {}
      latest.projects[projectKey] = projectEntry
      writeDocsDebtCache(specBase, latest)
    } catch { /* 缓存写失败 fail-soft */ }
  }
  if (deferred.length > 0 && specBase) recordDocsDebtDefer(specBase, deferred.length)
  // 只报欠账（behind>0 / neverCommitted / behind=null 降级注记）；behind=0 不出（无债零输出）
  const debtEntries = entries.filter(e => e.neverCommitted || (e.behind !== null && e.behind > 0) || (e.behind === null && !e.neverCommitted))
  if (debtEntries.length === 0) return { ok: true, facts: '', entries, unmapped, deferred }
  const lines = ['[docs-debt] 本变更已触及以下模块（CLI 算，diff × _module-map.yaml，累计）：']
  for (const e of debtEntries) {
    if (e.neverCommitted) {
      lines.push(`  - ${e.module}：模块卡 ${e.doc} 从未提交（欠账最重）`)
    } else if (e.behind === null) {
      lines.push(`  - ${e.module}：欠账数不可得（${(e.notes || []).join('；') || 'git 降级'}）`)
    } else {
      lines.push(`  - ${e.module}：源码 ${e.behind} commit 未同步卡（卡停 ${e.docCommit}，源码到 ${e.srcCommit}）`)
    }
    // O-2（docs-signals-o12）：内联卡片失效引用 + 建议行号——agent 从"知道欠账"到"知道改哪行"。
    // 守卫 docGitPath && docGitRoot（D-004 同锚；平台模式仓外跳过）；每模块上限 3 条（D-002）；
    // 异常整块降级跳过（advisory 链不因增强而脆）。thin 渲染 includeInline=false 跳过。
    if (includeInline) {
      const inline = inlineCardInvalidRefs(e, docGitRoot, docPathPrefix)
      if (inline) lines.push(inline)
    }
    lines.push(`    涉及文件：${e.files.join(', ')}`)
  }
  return { ok: true, facts: lines.join('\n'), entries, unmapped, deferred }
}

/** O-2：欠账模块卡片的失效引用内联行（docs check 层1 单文档）。无失效/不可跑 → null。 */
function inlineCardInvalidRefs(entry, docGitRoot, docPathPrefix) {
  if (!docGitRoot || !docPathPrefix || !entry.doc) return null
  try {
    const docGitPath = `${docPathPrefix}/${entry.doc.replace(/^modules\//, '')}`
    // HUB-06：补传 crossRepoRoots（与 docs gate 同口径），repo:// 跨仓引用不再恒跳过；
    // 配置读取失败（无 local.yaml 段等）→ 不启用跨仓，与原行为一致
    let crossRepoRoots
    try { crossRepoRoots = readDocsCheckConfig(docGitRoot)?.crossRepoRoots } catch { crossRepoRoots = undefined }
    const check = runDocsCheck({ projectRoot: docGitRoot, docs: [docGitPath], crossRepoRoots })
    if (check.ok || !Array.isArray(check.invalid) || check.invalid.length === 0) return null
    const parts = check.invalid.slice(0, 3).map((inv) => {
      const sug = Array.isArray(inv.suggest) && inv.suggest.length > 0 ? `→建议 L${inv.suggest.join('/L')}` : ''
      return `${inv.ref || inv.doc}${sug}`
    })
    const more = check.invalid.length > 3 ? ` · 等 ${check.invalid.length} 处` : ''
    return `    卡内失效引用 ${check.invalid.length} 处：${parts.join(' · ')}${more}`
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// 决策锚点触碰事实（change: 2026-08-24-decision-touch-cli-drift task-01，W-A）
// 同「CLI 算事实注入」原则：execute 期改到决策锚定文件时立即呈现「触碰 N 条决策锚点」
// 事实（advisory 不阻断，无触碰零输出）。条目解析/锚点剥离复用 docs-check 口径
// （parseDecisionEntries + anchorFilePath 静态 import，本文件已 import docs-check 无环），
// 勿复刻正则防两处口径漂移。
// ---------------------------------------------------------------------------

/** 触碰事实行条数上限（R-05 prompt 体积）：超出截断 +「…另有 N 条」 */
export const DECISION_TOUCH_RENDER_LIMIT = 5

/**
 * 纯事实计算：变更文件 × 决策锚点前缀匹配 → 触碰事实（唯一真相形态）。
 * @param {string[]} changedFiles 变更文件（入口统一 POSIX 化——调用方不重复处理）
 * @param {string} knowledgeRoot 知识库根（<specBase>/knowledge；decisions 库在其 decisions/ 子目录，
 *   与 docs-check runDecisionRules 的 <specBase>/knowledge/decisions 同布局）
 * @returns {{ touches: Array<{ id: string, title: string, anchorFile: string, touchedFile: string, file: string }>, empty: boolean }}
 *   touches 每项 = 一条 implemented 决策 × 一个命中变更文件（file = 条目来源域文件
 *   knowledge/decisions/<域>.md）；empty=true = decisions 库不存在（冷启动）；
 *   无触碰 → touches=[] 且 empty=false（零输出由渲染层保证）
 */
export function computeDecisionTouches(changedFiles, knowledgeRoot) {
  const emptyResult = { touches: [], empty: true }
  if (!knowledgeRoot) return emptyResult
  const decisionsDir = join(knowledgeRoot, 'decisions')
  let domainFiles = []
  try {
    domainFiles = readdirSync(decisionsDir).filter(f => f.endsWith('.md')).sort()
  } catch {
    return emptyResult // decisions 库不存在 → 零信号（与 runDecisionRules 冷启动同语义）
  }
  const changed = (Array.isArray(changedFiles) ? changedFiles : [])
    .filter(Boolean).map(f => String(f).replace(/\\/g, '/'))
  const touches = []
  for (const f of domainFiles) {
    const file = `knowledge/decisions/${f}`
    let entries
    try { entries = parseDecisionEntries(readFileSync(join(decisionsDir, f), 'utf8')) } catch { continue }
    for (const e of entries) {
      if ((e.status || '').toLowerCase() !== 'implemented') continue // 仅 implemented（对齐 docs-check.js:793 先例，rejected 不提示）
      const anchorPath = anchorFilePath(e.anchor) // 剥 :行号/:行号-行号/:符号 后缀 + POSIX 化；「未记录」/空 → null 跳过
      if (!anchorPath) continue
      for (const c of changed) {
        // 前缀匹配粒度 = 文件或其子路径（R-03：锚点是文件级非目录级，防同前缀不同文件误报）
        if (c === anchorPath || c.startsWith(anchorPath + '/')) {
          touches.push({ id: e.id, title: e.title, anchorFile: anchorPath, touchedFile: c, file, change: e.change || '' })
        }
      }
    }
  }
  touches.sort((a, b) => a.file.localeCompare(b.file) || a.id.localeCompare(b.id) || a.touchedFile.localeCompare(b.touchedFile))
  return { touches, empty: false }
}

/**
 * 触碰事实 → 事实行文本（advisory）：无触碰返回 ''（零输出）；≤DECISION_TOUCH_RENDER_LIMIT 条
 * 逐条呈现，超出截断加「…另有 N 条」（R-05）。双渲染点（run/prompt.js {DOCS_DEBT} 注入处 +
 * stages/execute.js buildWavePrompt）共用同一渲染实现，防两处文案漂移。
 * @param {Array<{ id: string, title: string, anchorFile: string, touchedFile: string, file: string }>} touches
 * @returns {string}
 */
export function renderDecisionTouchFacts(touches) {
  if (!Array.isArray(touches) || touches.length === 0) return ''
  const shown = touches.slice(0, DECISION_TOUCH_RENDER_LIMIT)
  const lines = [`[decision-touch] 本次变更触碰 ${touches.length} 条决策锚点（改动可能使该决策需复核）：`]
  for (const t of shown) {
    lines.push(`  - ${t.id}（${t.title || '无标题'}，锚点 ${t.anchorFile}）← 触碰文件 ${t.touchedFile}（${t.file}｜${decisionChangeQualifier(t.change)}）`)
  }
  if (touches.length > DECISION_TOUCH_RENDER_LIMIT) {
    lines.push(`  …另有 ${touches.length - DECISION_TOUCH_RENDER_LIMIT} 条`)
  }
  return lines.join('\n')
}

/**
 * execute 期事实注入的 changedFiles 公共口径（D-003 主/次渲染点同源，勿双写）：
 * worktree 根解析（changeName → <specBase>/.runtime/worktrees/<changeName>/ 存在即锚，
 * 否则 cwd/显式 projectRoot）+ porcelain 未提交（剥 .sillyspec/ 前缀、rename 取新路径）∪
 * worktree meta.json baselineCommit..HEAD 已提交并集，POSIX 化。从 run/prompt.js {DOCS_DEBT}
 * 内联实现抽取（行为逐字等价）；execute.js buildWavePrompt（主渲染点）同源复用。
 * git 失败/meta 读失败 → 只用可用集合，不抛。
 * @param {{ specBase?: string, changeName?: string|null, cwd?: string|null, projectRoot?: string|null }} opts
 * @returns {{ root: string, changedFiles: string[] }} root = 实际 git 锚（computeDocsDebt 的 projectRoot 同值）
 */
export function collectExecuteChangedFiles({ specBase, changeName, cwd, projectRoot } = {}) {
  // 双候选 worktree 根（坑 platform-dual-root-fourth-consumer，2026-09-16 hunt 实证）：平台模式
  // specBase=specRoot 时主仓 worktree 在项目侧 <cwd>/.sillyspec——单查 specBase 必落空 → root 退
  // cwd → 收进的是主仓脏集而非 worktree 交付集，docs-debt 事实面错。对齐 contract-matrix 双候选。
  const wtCandidates = [...new Set([specBase, join(cwd || process.cwd(), '.sillyspec')].filter(Boolean))]
    .map(b => join(b, '.runtime', 'worktrees', changeName || ''))
  const wtRoot = changeName ? (wtCandidates.find(p => existsSync(p)) || null) : null
  const root = projectRoot || (wtRoot ? wtRoot : cwd) || process.cwd()
  const changed = new Set()
  const statusRes = safeGit(root, ['status', '--porcelain'], { trim: false })
  if (!statusRes.error && statusRes.value) {
    for (const line of statusRes.value.split('\n')) {
      if (!line.trim()) continue
      // "XY path" / rename "R  old -> new" 取 new
      const pathPart = line.slice(3).split('->').pop().trim().replace(/"/g, '')
      if (pathPart && !pathPart.startsWith('.sillyspec/')) changed.add(pathPart.replace(/\\/g, '/'))
    }
  }
  const metaPath = wtRoot ? join(wtRoot, 'meta.json') : null
  if (metaPath && changeName && existsSync(metaPath)) {
    try {
      const meta = JSON.parse(readFileSync(metaPath, 'utf8'))
      if (meta.baselineCommit) {
        const diffRes = safeGit(root, ['diff', '--name-only', `${meta.baselineCommit}..HEAD`], { trim: false })
        if (!diffRes.error && diffRes.value) {
          for (const f of diffRes.value.split('\n')) {
            if (f.trim() && !f.trim().startsWith('.sillyspec/')) changed.add(f.trim().replace(/\\/g, '/'))
          }
        }
      }
    } catch { /* meta 读失败只用未提交集 */ }
  }
  return { root, changedFiles: [...changed] }
}
