/**
 * micro-contract.js — micro 升档「对外契约 vs 内部模块共享」分类器（2026-12-30-micro-contract-and-hunk-noise）。
 *
 * 背景：MICRO_CONTRACT_RE 命中任何 `export function/const/...` 即触发 content_signal:DECLARATION_RE 升档，
 * 把模块内部跨文件共享（前端组件 helper 等）误判为对外契约变更——业务仓 2026-12-30-progress-tool-running-indicator
 * 与 2026-12-30-dialog-active-turn-tool-revive 两个归档变更均因此自动升档 v3。
 *
 * 判定口径（低成本公开面模型，只读少量文件、零写盘、单次评估内按 cwd 缓存）：
 *   - 公开面文件（isPublic）：
 *       1) 最近 package.json 的 exports/main/module/types/bin 入口文件，及其沿 `export … from` 可达的模块链；
 *       2) 包根入口 index 约定（`index.*` / `src/index.*`）；
 *       3) 约定契约路径：路由（Next.js app 下 route/page 文件、pages 目录）、api/dto/sdk/contracts/openapi/schema/proto
 *          目录、`*.d.ts` / api-types / schema 文件；
 *       4) 被同仓其他 package.json 依赖（跨包消费）的整包。
 *   - 显式 re-export / CJS 导出赋值（`export {…}` / `export * from` / `module.exports` / `exports.x =`）
 *     无论文件位置恒升档（契约面导出式变化）。
 *   - 非公开面文件的声明（新增/签名修改/删除）判「内部模块共享」不升档，但留 checkedSignals 痕迹。
 *   - 无法可靠判定（无 cwd / 无 package.json / package.json 解析失败 / 入口声明了但源文件不可解析 /
 *     可达链超帽 / 文件缺失导致语言结构不可读 / 未知语言声明形态）→ 保守回退旧口径（升档）。
 * 不按「patch 内出现 import」判安全（公开 API 同样可能被内部调用）。
 *
 * 语言适配：JS/TS 走公开面模型；Python（模块级 def 非缩进 + 有包结构标记时才启用，`__init__.py` 的
 * `__all__`/re-export 视为公开）；Go（`package main` 或 `internal/` 路径下的导出 func 视为内部，其余保守）。
 * 权限语境与文档豁免：maskNonCodeLine 剥离注释与字符串/模板字面量内容（文案 `"Runtime Policy 拒绝"`
 * 不再误判，标识符/对象键/函数名仍命中）；isDocLikeFile 排除 markdown 等文档文件的内容信号扫描。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve, relative, sep } from 'node:path'
import { MICRO_CONTRACT_RE } from './risk-signals.js'
import { splitUnifiedDiffByFile } from './diff-split.js'

const toPosix = (p) => String(p || '').replace(/\\/g, '/')

const MAX_REACH_FILES = 64
const MAX_REACH_DEPTH = 6
const MAX_PKG_SCAN = 64
const MAX_WALK_DIRS = 800
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', 'coverage', 'vendor', '__pycache__', '.venv', 'venv', '.tox', '.idea', '.vscode', '.pytest_cache'])

const JS_TS_EXT_RE = /\.(?:[cm]?[jt]sx?|mts|cts)$/i
const DOC_FILE_RE = /\.(?:md|mdx|markdown|txt|rst)$/i
const PY_LIKE_EXT = new Set(['py', 'sh', 'bash', 'zsh', 'yaml', 'yml', 'toml'])

// 契约层路径约定（通用；命中即公开面，导致保守升档）
const CONTRACT_DIR_RE = /(^|\/)(apis?|dtos?|sdks?|contracts?|openapi|schemas?|protos?|routes?|controllers?)(\/|$)/i
const CONTRACT_FILE_RE = /(\.d\.ts$|(^|\/)(openapi|swagger)\.[A-Za-z0-9]+$|\.proto$|(^|\/)api-types\.[A-Za-z0-9]+$|\.schema\.[A-Za-z0-9]+$)/i
// 路由约定：Next.js App Router（app/**/route|page.*）/ Pages Router（pages/**/*.*）
const ROUTE_FILE_RE = /(^|\/)(app|pages)\/(?:.*\/)?(?:route|page)\.[cm]?[jt]sx?$|(^|\/)pages\/.*\.[cm]?[jt]sx?$/i
// 包根/入口 index 约定（相对包根）
const ENTRY_INDEX_RE = /^(?:src\/)?index\.[cm]?[jt]sx?$/i

const RE_EXPORT_RE = /\bexport\s*\{|\bexport\s*\*(?:\s+as\s+[A-Za-z_$][\w$]*)?\s+from\b|\bexport\s+\{[^}]*\}\s+from\b|\bmodule\.exports\s*=|\bexports\s*=/
const DECL_SYMBOL_RES = [
  /\bexport\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/,
  /\bexports\.([A-Za-z_$][\w$]*)\s*=/,
  /\bmodule\.exports\.([A-Za-z_$][\w$]*)\s*=/,
]
const PUBLIC_DECL_RE = /\b(?:public|protected)\s+(?:class|interface|enum)\s+[A-Za-z_]/
const PY_DEF_RE = /\bdef\s+([A-Za-z]\w*)\s*\(/
const GO_FUNC_RE = /^\s*func\s+([A-Z]\w*)\s*\(/

const extOf = (f) => { const m = /\.([A-Za-z0-9]+)$/.exec(String(f || '')); return m ? m[1].toLowerCase() : '' }

/** 文档类文件（markdown/纯文本）不参与内容信号扫描。 */
export function isDocLikeFile(relPath) {
  return DOC_FILE_RE.test(toPosix(relPath))
}

/**
 * 剥离单行注释与字符串/模板字面量内容（保留引号占位）——恢复「代码语境」。
 * 限定单行（diff 逐行），块注释同行的 `/* … *\/` 一并剔除，未闭合的块注释到行尾视为注释。
 * 已知边界：跨行 docstring / 模板插值 ${…} 内的代码也会被掩蔽（保守方向=可能漏命中，见 design 风险）。
 */
export function maskNonCodeLine(line, file = '') {
  const ext = extOf(file)
  const hashComment = PY_LIKE_EXT.has(ext) || /(^|\/)(?:Dockerfile|Makefile|Rakefile)$/.test(toPosix(file))
  const s = String(line || '')
  // JSDoc/块注释续行（` * ...` / ` */`）整行视为注释
  if (/^\s*\*(?=\s|\/|$)/.test(s)) return ''
  let out = ''
  let i = 0
  while (i < s.length) {
    const ch = s[i]
    if (ch === '/' && s[i + 1] === '/') break
    if (ch === '/' && s[i + 1] === '*') {
      const end = s.indexOf('*/', i + 2)
      if (end === -1) break
      i = end + 2
      continue
    }
    if (hashComment && ch === '#') break
    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch
      let j = i + 1
      while (j < s.length) {
        if (s[j] === '\\') { j += 2; continue }
        if (s[j] === q) break
        j++
      }
      out += q + q
      i = j < s.length ? j + 1 : s.length
      continue
    }
    out += ch
    i++
  }
  return out
}

/** 单次评估的公开面缓存（同一 cwd 内复用；不跨进程共享）。 */
export function createFaceCache() {
  return { pkgDirEntries: new Map(), pkgInfo: new Map(), externals: null, pyMarkers: null, pyPublic: null, walkDirs: null }
}

/** 有界枚举仓内 package.json 路径（跳过 node_modules/dist 等；上限保护性能）。 */
function listPackageJsons(cwd, cache) {
  if (cache && cache.pkgDirEntries.has('__all__')) return cache.pkgDirEntries.get('__all__')
  const out = []
  let visited = 0
  if (!cwd || !existsSync(cwd)) { if (cache) cache.pkgDirEntries.set('__all__', out); return out }
  const stack = [{ dir: cwd, depth: 0 }]
  while (stack.length > 0 && out.length < MAX_PKG_SCAN && visited < MAX_WALK_DIRS) {
    const { dir, depth } = stack.pop()
    visited++
    let ents
    try { ents = readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const e of ents) {
      if (e.isFile() && e.name === 'package.json') out.push(join(dir, 'package.json'))
      else if (e.isDirectory() && depth < 6 && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) stack.push({ dir: join(dir, e.name), depth: depth + 1 })
    }
  }
  if (cache) cache.pkgDirEntries.set('__all__', out)
  return out
}

function collectEntryTargets(pkg) {
  const out = []
  const push = (v) => {
    if (typeof v === 'string') out.push(v)
    else if (Array.isArray(v)) v.forEach(push)
    else if (v && typeof v === 'object') for (const vv of Object.values(v)) push(vv)
  }
  push(pkg && pkg.exports)
  for (const k of ['main', 'module', 'types', 'typings', 'browser']) if (typeof pkg?.[k] === 'string') out.push(pkg[k])
  if (typeof pkg?.bin === 'string') out.push(pkg.bin)
  else if (pkg?.bin && typeof pkg.bin === 'object') for (const v of Object.values(pkg.bin)) push(v)
  return out.map((t) => String(t).trim()).filter((t) => t && t !== '.' && t !== './')
}

/** 候选源文件路径（code 导出目标 → 源码候选：剥产物目录前缀 + 扩展名替换 + index 补全）。 */
function sourceCandidates(absBase) {
  const cands = new Set([absBase])
  const norm = toPosix(absBase)
  const mBuild = /^(.*\/)(?:dist|build|lib|out)\/(.+)$/.exec(norm)
  if (mBuild) {
    for (const p of [`${mBuild[1]}${mBuild[2]}`, `${mBuild[1]}src/${mBuild[2]}`]) cands.add(p)
  }
  if (!/\/src\//.test(norm)) cands.add(`${absBase.replace(/[\\/][^\\/]+$/, '')}/src/${absBase.split(/[\\/]/).pop()}`)
  for (const c of [...cands]) {
    const m = /^(.*)\.(?:[cm]?js|d\.ts|mts|cts)$/.exec(c)
    if (m) for (const ext of ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']) cands.add(`${m[1]}${ext}`)
    if (!/\.[A-Za-z0-9]+$/.test(c)) {
      for (const ext of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']) cands.add(`${c}${ext}`)
      for (const ext of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']) cands.add(`${c}/index${ext}`)
    }
  }
  return [...cands].map((c) => (sep === '/' ? c : c.replace(/\//g, sep)))
}

function firstExisting(cands) {
  for (const c of cands) {
    try { if (existsSync(c)) return c } catch { /* ignore */ }
  }
  return null
}

/** 读 package.json 并构建公开面信息（入口可达链 + 跨包依赖）；缓存。 */
function getPkgInfo({ cwd, pkgRoot, cache }) {
  const cached = cache?.pkgInfo?.get(pkgRoot)
  if (cached) return cached
  let pkg = null
  let parseFailed = false
  try { pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')) } catch { parseFailed = true }
  const info = { parseFailed, packageName: typeof pkg?.name === 'string' ? pkg.name : null, reachable: new Set(), unresolved: false, externalDependents: false, why: '' }
  if (!parseFailed && pkg && typeof pkg === 'object') {
    const targets = collectEntryTargets(pkg)
    if (targets.some((t) => t.includes('*'))) info.unresolved = true
    const entryFiles = []
    for (const t of targets) {
      if (t.includes('*')) continue
      const abs = resolve(pkgRoot, t)
      const hit = firstExisting(sourceCandidates(abs))
      if (hit) { info.reachable.add(hit); entryFiles.push(hit) }
    }
    if (targets.length > 0 && entryFiles.length === 0) info.unresolved = true
    if (!info.unresolved && entryFiles.length > 0) {
      // 沿 re-export 链 BFS 可达模块（export * / export {..} from），只跟相对路径
      const RE_EXPORT_FROM = /\bexport\s+(?:\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[^}]*\})\s+from\s*['"]([^'"]+)['"]/g
      const queue = entryFiles.map((f) => ({ file: f, depth: 0 }))
      const seen = new Set(entryFiles)
      while (queue.length > 0) {
        if (seen.size > MAX_REACH_FILES) { info.unresolved = true; break }
        const { file, depth } = queue.shift()
        if (depth >= MAX_REACH_DEPTH) continue
        let text = ''
        try { text = readFileSync(file, 'utf8') } catch { continue }
        for (const m of text.matchAll(RE_EXPORT_FROM)) {
          const spec = m[1]
          if (!spec.startsWith('.')) continue
          const base = resolve(dirname(file), spec)
          const hit = firstExisting(sourceCandidates(base))
          if (hit && !seen.has(hit)) { seen.add(hit); info.reachable.add(hit); queue.push({ file: hit, depth: depth + 1 }) }
        }
      }
    }
    // 跨包消费：同仓其他 package.json 依赖本包名 → 整包公开（保守）
    if (info.packageName) {
      if (cache && cache.externals === null) cache.externals = scanExternalDeps(cwd, cache)
      const deps = cache ? cache.externals : scanExternalDeps(cwd, cache)
      info.externalDependents = deps.get(info.packageName) === true
    }
  }
  if (cache?.pkgInfo) cache.pkgInfo.set(pkgRoot, info)
  return info
}

/** 扫描仓内其他 package.json 的依赖表（依赖名 → 是否被依赖）。 */
function scanExternalDeps(cwd, cache) {
  const map = new Map()
  const files = listPackageJsons(cwd, cache)
  for (const p of files) {
    let pkg
    try { pkg = JSON.parse(readFileSync(p, 'utf8')) } catch { continue }
    if (!pkg || typeof pkg !== 'object') continue
    for (const k of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      const d = pkg[k]
      if (d && typeof d === 'object') for (const name of Object.keys(d)) map.set(name, true)
    }
  }
  return map
}

function findPkgRoot(cwd, absFile) {
  const root = resolve(cwd)
  let dir = dirname(absFile)
  for (let i = 0; i < 32; i++) {
    if (existsSync(join(dir, 'package.json'))) return dir
    if (dir === root) break
    const up = dirname(dir)
    if (up === dir) break
    if (!toPosix(dir).startsWith(toPosix(root)) && dir !== root) break
    dir = up
  }
  return null
}

/** Python 包公开面：仓内是否存在包结构标记；`__init__.py` 的 `__all__` 与 `from .x import y` 视为公开符号。 */
function getPythonFace(cwd, cache) {
  if (cache && cache.pyMarkers !== null) return { markers: cache.pyMarkers, symbols: cache.pyPublic }
  let markers = false
  const symbols = new Set()
  const initFiles = []
  let visited = 0
  if (cwd && existsSync(cwd)) {
    for (const f of ['pyproject.toml', 'setup.py', 'setup.cfg']) {
      try { if (existsSync(join(cwd, f))) markers = true } catch { /* ignore */ }
    }
    const stack = [{ dir: cwd, depth: 0 }]
    while (stack.length > 0 && visited < MAX_WALK_DIRS && initFiles.length < 64) {
      const { dir, depth } = stack.pop()
      visited++
      let ents
      try { ents = readdirSync(dir, { withFileTypes: true }) } catch { continue }
      for (const e of ents) {
        if (e.isFile() && e.name === '__init__.py') { initFiles.push(join(dir, e.name)); markers = true }
        else if (e.isDirectory() && depth < 6 && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) stack.push({ dir: join(dir, e.name), depth: depth + 1 })
      }
    }
  }
  for (const f of initFiles) {
    let text = ''
    try { text = readFileSync(f, 'utf8') } catch { continue }
    for (const m of text.matchAll(/__all__\s*=\s*[\[(]([\s\S]*?)[\])]/g)) {
      for (const nm of m[1].matchAll(/['"]([A-Za-z_]\w*)['"]/g)) symbols.add(nm[1])
    }
    for (const m of text.matchAll(/from\s+[\w.]+\s+import\s+([^\n#]+)/g)) {
      for (const part of m[1].replace(/[()]/g, '').split(',')) {
        const nm = part.trim().split(/\s+as\s+/)[0].trim()
        if (/^[A-Za-z_]\w*$/.test(nm)) symbols.add(nm)
      }
    }
  }
  if (cache) { cache.pyMarkers = markers; cache.pyPublic = symbols }
  return { markers, symbols }
}

/**
 * 判定某文件是否公开面。
 * @returns {{ determined: boolean, isPublic: boolean, why: string }}
 */
export function classifyFilePublic({ cwd, relFile, cache = null } = {}) {
  const rel = toPosix(relFile)
  if (!cwd) return { determined: false, isPublic: false, why: 'no-cwd' }
  if (CONTRACT_FILE_RE.test(rel) || CONTRACT_DIR_RE.test(rel) || ROUTE_FILE_RE.test(rel)) {
    return { determined: true, isPublic: true, why: 'contract-path' }
  }
  const ext = extOf(rel)
  const abs = resolve(cwd, rel)

  if (ext === 'py') {
    const py = getPythonFace(cwd, cache)
    if (!py.markers) return { determined: false, isPublic: false, why: 'no-python-package-marker' }
    if (/__init__\.py$/.test(rel)) return { determined: true, isPublic: true, why: 'python-init' }
    return { determined: true, isPublic: false, why: 'python-module-symbol-check', _py: py }
  }
  if (ext === 'go') {
    if (/(^|\/)internal(\/|$)/.test(rel)) return { determined: true, isPublic: false, why: 'go-internal-path' }
    let head = ''
    try { head = readFileSync(abs, 'utf8').slice(0, 4096) } catch { return { determined: false, isPublic: false, why: 'go-file-unreadable' } }
    const m = /^\s*package\s+([A-Za-z_]\w*)/m.exec(head)
    if (!m) return { determined: false, isPublic: false, why: 'go-package-unresolved' }
    if (m[1] === 'main') return { determined: true, isPublic: false, why: 'go-main-package' }
    return { determined: true, isPublic: true, why: 'go-exported-func' }
  }
  if (!JS_TS_EXT_RE.test(rel)) return { determined: false, isPublic: false, why: 'unsupported-language' }

  const pkgRoot = findPkgRoot(cwd, abs)
  if (!pkgRoot) return { determined: false, isPublic: false, why: 'no-package-json' }
  const info = getPkgInfo({ cwd, pkgRoot, cache })
  if (info.parseFailed) return { determined: false, isPublic: false, why: 'package-json-unparsable' }
  if (info.unresolved) return { determined: true, isPublic: true, why: 'entry-unresolved-conservative' }
  if (info.externalDependents) return { determined: true, isPublic: true, why: 'external-dependents' }
  const pkgRel = toPosix(relative(pkgRoot, abs))
  if (ENTRY_INDEX_RE.test(pkgRel)) return { determined: true, isPublic: true, why: 'entry-index' }
  if (info.reachable.has(abs)) return { determined: true, isPublic: true, why: 'entry-reachable' }
  return { determined: true, isPublic: false, why: 'not-in-public-face' }
}

/** 拆分 diff 段为带行号的增删行（+ 行给新行号，- 行给旧行号）。 */
function parseChangedLines(seg) {
  const out = []
  let oldNo = 0
  let newNo = 0
  for (const line of String(seg || '').split('\n')) {
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (m) { oldNo = Number(m[1]); newNo = Number(m[2]); continue }
    if (/^\+\+\+|^---/.test(line)) continue
    if (line[0] === '+') { out.push({ sign: '+', lineNo: newNo, text: line.slice(1) }); newNo++; continue }
    if (line[0] === '-') { out.push({ sign: '-', lineNo: oldNo, text: line.slice(1) }); oldNo++; continue }
    if (line[0] === '\\') continue
    if (line.length > 0) { newNo++; oldNo++ }
  }
  return out
}

function snippetOf(s) {
  return String(s || '').trim().slice(0, 140)
}

/**
 * 分类冻结 patch 中命中 MICRO_CONTRACT_RE 的声明行：哪些仍须升档（公开面/契约 re-export/无法判定），
 * 哪些属内部模块共享（不升档，留痕）。
 * @param {{ cwd?: string|null, patchText?: string, files?: string[], split?: Map<string,string>|null, cleared?: Set<string>|string[] }} p
 * @returns {{ escalate: boolean, hits: Array, internal: Array, checkedSignals: string[] }}
 *   hits：升档命中 [{ file, line, sign, kind, symbol, snippet }]
 *   internal：内部共享命中 [{ file, line, sign, symbol, snippet }]
 */
export function classifyDeclarationEscalation({ cwd = null, patchText = '', files = [], split = undefined, cleared = null } = {}) {
  const out = { escalate: false, hits: [], internal: [], checkedSignals: [] }
  const text = String(patchText || '')
  const all = Array.isArray(files) ? files.map(toPosix) : []
  let map = split
  if (map === undefined) map = text.includes('diff --git ') ? splitUnifiedDiffByFile(text, { knownPaths: all }) : null
  const clearedSet = cleared instanceof Set ? cleared : new Set(Array.isArray(cleared) ? cleared.map(toPosix) : [])
  const cache = createFaceCache()
  const signal = (s) => { if (!out.checkedSignals.includes(s)) out.checkedSignals.push(s) }
  const seenHitKey = new Set()

  const entries = map ? [...map.entries()] : (text ? [['(patch)', text]] : [])
  for (const [fRaw, seg] of entries) {
    const f = toPosix(fRaw)
    if (clearedSet.has(f)) continue
    if (isDocLikeFile(f)) { signal(`doc_exempt:${f}`); continue }
    for (const { sign, lineNo, text: rawText } of parseChangedLines(seg)) {
      const masked = maskNonCodeLine(rawText, f)
      if (!MICRO_CONTRACT_RE.test(masked)) continue
      const snippet = snippetOf(rawText)
      const addHit = (kind, symbol = '') => {
        out.escalate = true
        const key = `${f}:${sign}:${lineNo}:${kind}:${symbol}`
        if (seenHitKey.has(key)) return
        seenHitKey.add(key)
        out.hits.push({ file: f, line: lineNo, sign, kind, symbol, snippet })
        signal(`DECLARATION_RE:${kind}:${f}${symbol ? `:${symbol}` : ''}`)
      }
      const addInternal = (symbol, kind = 'internal-share') => {
        out.internal.push({ file: f, line: lineNo, sign, symbol, snippet })
        signal(`DECLARATION_RE:${kind}:${f}${symbol ? `:${symbol}` : ''}`)
      }

      // 1) 显式 re-export / CJS 导出赋值：无论位置恒升档
      if (RE_EXPORT_RE.test(masked)) { addHit('re-export'); continue }

      // 2) 语言专属声明
      const ext = extOf(f)
      const pyM = PY_DEF_RE.exec(masked)
      if (ext === 'py' && pyM) {
        const symbol = pyM[1]
        if (/^\s/.test(rawText)) { addInternal(symbol, 'python-method'); continue } // 缩进 def = 方法/嵌套函数
        const pub = classifyFilePublic({ cwd, relFile: f, cache })
        if (!pub.determined) { addHit('unresolved-public-face', symbol); continue }
        if (pub.isPublic) { addHit('public-face', symbol); continue }
        const py = pub._py || { markers: false, symbols: new Set() }
        if (!py.markers) { addHit('unresolved-public-face', symbol); continue }
        if (py.symbols.has(symbol)) { addHit('public-face', symbol); continue }
        addInternal(symbol)
        continue
      }
      const goM = GO_FUNC_RE.exec(masked)
      if (ext === 'go' && goM) {
        const symbol = goM[1]
        const pub = classifyFilePublic({ cwd, relFile: f, cache })
        if (!pub.determined) { addHit('unresolved-public-face', symbol); continue }
        if (pub.isPublic) { addHit('public-face', symbol); continue }
        addInternal(symbol)
        continue
      }

      // 3) public/protected 类声明（Java/C# 等）：保守升档
      if (PUBLIC_DECL_RE.test(masked)) { addHit('public-decl', ''); continue }

      // 4) JS/TS 导出声明：按文件公开面分类
      let symbol = ''
      for (const re of DECL_SYMBOL_RES) {
        const m = re.exec(masked)
        if (m) { symbol = m[1]; break }
      }
      if (!symbol) { addHit('unclassified-decl', ''); continue }
      const pub = classifyFilePublic({ cwd, relFile: f, cache })
      if (!pub.determined) { addHit('unresolved-public-face', symbol); continue }
      if (pub.isPublic) { addHit('public-face', symbol); continue }
      addInternal(symbol)
    }
  }
  return out
}
