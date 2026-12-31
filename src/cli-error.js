/**
 * 主入口致命错误归类（2026-12-04-cli-defect-fixes / FR-01）
 *
 * 缺陷①：shim 入口下 `--step` 业务错误被 ESM SyntaxError 栈「伪装」——加载类错误经
 * `main().catch` 以 `❌ SillySpec 发生错误：` + 原始 ESM loader 栈原样打印，读起来像业务
 * 错误。本模块把加载类错误归为「模块加载失败」并附入口/包根诊断；业务错误原样输出。
 *
 * 缺陷②（2026-12-31-syntax-error-locate）：ESM import 编译失败的 SyntaxError 不携带
 * 文件路径（url/fileName 均空、stack 只有 Node 内部帧）——全局 sillyspec 经 npm link
 * 直指源码仓时，并行会话写坏 src 半写态文件会让任何命令炸「模块加载失败」却查不到
 * 坏文件，实诊被误读为「--input 污染进度库」（坑 2026-12-31-flow-start-input-regex-
 * poisons-change-record）。describeFatalError 对 SyntaxError 增「语法错误定位」行：
 * node --check 探测包根 src/bin 下最近修改的 js 文件（半写态文件必然刚被改）。
 *
 * 除默认 syntaxProbe（子进程探测，仅错误路径触发）外纯函数，供 index.js 主入口与
 * 回归测试共用；测试可注入 stub probe。
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Node ESM / 模块解析失败类错误码（命中即「模块加载」而非业务错误）。 */
const MODULE_LOAD_CODES = new Set([
  'ERR_MODULE_NOT_FOUND',
  'ERR_UNSUPPORTED_DIR_IMPORT',
  'ERR_UNSUPPORTED_ESM_URL_SCHEME',
  'ERR_INVALID_MODULE_SPECIFIER',
  'ERR_UNKNOWN_FILE_EXTENSION',
  'ERR_INVALID_PACKAGE_CONFIG',
  'ERR_INVALID_PACKAGE_TARGET',
])

/**
 * 归类致命错误：'module-load'（模块解析/语法）或 'business'（其余业务错误）。
 * @param {Error} err
 * @returns {'module-load'|'business'}
 */
export function classifyFatalError(err) {
  if (!err) return 'business'
  if (err.name === 'SyntaxError') return 'module-load'
  if (err.code && MODULE_LOAD_CODES.has(err.code)) return 'module-load'
  return 'business'
}

/**
 * 主入口致命错误 → CliResult reason_code（2026-12-24-agent-blackbox-contract task-03 / FR-03）：
 * usage 标记 → usage_error；PointerUnreachableError → pointer_unreachable；加载类 → module_load_failed；
 * 其余业务异常 → internal_error。退出码仍由 main catch 既有规则决定（usage 2 / 其余 1，D-013@v1 语义不变）。
 * @returns {'usage_error'|'pointer_unreachable'|'module_load_failed'|'internal_error'}
 */
export function fatalReasonCode(err) {
  if (!err) return 'internal_error'
  if (err.usage) return 'usage_error'
  if (err.name === 'PointerUnreachableError') return 'pointer_unreachable'
  if (classifyFatalError(err) === 'module-load') return 'module_load_failed'
  return 'internal_error'
}

function tryRealpath(p) {
  try { return realpathSync(p) } catch { return null }
}

function pkgRootOf(filePath) {
  // 包根 = <pkg>/bin/sillyspec.js 或 <pkg>/src/cli-error.js 的上两级
  return resolve(dirname(filePath), '..')
}

function samePath(a, b) {
  return String(a).replace(/\\/g, '/').toLowerCase() === String(b).replace(/\\/g, '/').toLowerCase()
}

function readModuleFile(moduleUrl) {
  try { return fileURLToPath(moduleUrl) } catch { return null }
}

/** 收集 root 下最近 windowMs 内修改的 js/cjs/mjs 文件（mtime 降序；跳过 node_modules）。 */
function collectRecentJsFiles(root, now, windowMs, out, depth = 0) {
  if (depth > 8 || out.length > 200) return
  let entries
  try { entries = readdirSync(root, { withFileTypes: true }) } catch { return }
  for (const ent of entries) {
    if (ent.name === 'node_modules' || ent.name === '.git') continue
    const p = join(root, ent.name)
    if (ent.isDirectory()) { collectRecentJsFiles(p, now, windowMs, out, depth + 1); continue }
    if (!ent.isFile() || !/\.(js|cjs|mjs)$/.test(ent.name)) continue
    try {
      const mtime = statSync(p).mtimeMs
      if (now - mtime <= windowMs) out.push({ path: p, mtime })
    } catch { /* 文件刚被删/占用：跳过 */
    }
  }
}

/**
 * 语法错误定位探测（2026-12-31-syntax-error-locate）：对包根 src/bin 下最近修改的
 * js 文件逐个 `node --check`（只查语法不执行模块），返回命中坏文件的 `path:line` 首行。
 * best-effort：任何探测异常吞掉返回空（错误处理路径上不允许再抛错）；无最近修改文件
 * 返回空（半写态文件必然 mtime 新，窗口外不扫控成本）。
 * @param {string|null} pkgRoot 模块包根（describeFatalError 的 modulePkgRoot）
 * @param {{windowMs?: number, maxCandidates?: number, now?: number}} [opts] 测试可注入
 * @returns {string[]} 命中的 `<path>:<line>` 列表（每文件至多一条）
 */
export function locateSyntaxErrors(pkgRoot, { windowMs = 15 * 60 * 1000, maxCandidates = 6, now = Date.now() } = {}) {
  if (!pkgRoot) return []
  try {
    const recent = []
    for (const sub of ['src', 'bin']) collectRecentJsFiles(join(pkgRoot, sub), now, windowMs, recent)
    recent.sort((a, b) => b.mtime - a.mtime)
    const hits = []
    for (const { path: p } of recent.slice(0, maxCandidates)) {
      try {
        execFileSync(process.execPath, ['--check', p], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'pipe'] })
      } catch (e) {
        // node --check 失败：stderr 首行即 `<path>:<line>`（V8 checkSyntax 定位行）
        const firstLine = String(e?.stderr || '').split(/\r?\n/).find(l => l.trim()) || p
        hits.push(firstLine.trim())
        if (hits.length >= 3) break
      }
    }
    return hits
  } catch { return [] }
}

/**
 * 生成主入口失败时的输出描述。
 *
 * - module-load：headline 为「模块加载失败」，detailLines 附入口 realpath、模块包根、
 *   副本不一致提示、以及诊断用加载栈；业务错误不会出现这些行。
 * - business：headline 保持既有「发生错误」形态，detailLines 仅原始 stack（逐字对齐）。
 *
 * @param {Error} err
 * @param {{ argv1?: string|null, moduleUrl?: string, syntaxProbe?: (pkgRoot: string|null) => string[] }} [opts]
 *   测试可注入入口/模块 URL 与 stub probe（默认 locateSyntaxErrors 真探测）
 * @returns {{ kind: 'module-load'|'business', headline: string, detailLines: string[] }}
 */
export function describeFatalError(err, { argv1 = process.argv[1], moduleUrl = import.meta.url, syntaxProbe = locateSyntaxErrors } = {}) {
  const message = err?.message || String(err)
  if (classifyFatalError(err) !== 'module-load') {
    return {
      kind: 'business',
      headline: `❌ SillySpec 发生错误：${message}`,
      detailLines: err?.stack ? [err.stack] : [],
    }
  }
  const moduleFile = readModuleFile(moduleUrl)
  const modulePkgRoot = moduleFile ? pkgRootOf(moduleFile) : null
  const entryPath = argv1 ? tryRealpath(argv1) : null
  const entryPkgRoot = entryPath ? pkgRootOf(entryPath) : null
  const detailLines = [
    `   入口进程：${entryPath || '(未知)'}`,
    `   模块包根：${modulePkgRoot || '(未知)'}`,
  ]
  // SyntaxError 专项定位（2026-12-31-syntax-error-locate）：ESM 编译错不携带坏文件路径，
  // 不探测时观察者只能自建错误理论（实证误诊为 --input 污染进度库）。非 SyntaxError 的
  // 模块加载错（ERR_MODULE_NOT_FOUND 等自带路径）不探测。
  if (err?.name === 'SyntaxError') {
    let located = []
    try { located = syntaxProbe(modulePkgRoot) || [] } catch { located = [] }
    for (const loc of located) {
      detailLines.push(`   🎯 语法错误定位：${loc} —— 该文件可能正被并行会话写入（半写态），等待写完或修复后重试即可；与本条命令参数、变更名、--input 内容无关`)
    }
  }
  if (entryPkgRoot && modulePkgRoot && !samePath(entryPkgRoot, modulePkgRoot)) {
    detailLines.push('   ⚠️ 入口包根与模块包根不一致——疑似运行了另一份 sillyspec 副本，请重装或重新 link')
  }
  detailLines.push('   提示：这通常是安装损坏或多会话并发写入源码导致的模块解析失败；重试通常即可恢复。')
  if (err?.stack) {
    detailLines.push('   ── 加载栈（诊断用，非业务错误）──')
    detailLines.push(...String(err.stack).split('\n'))
  }
  return {
    kind: 'module-load',
    headline: `❌ SillySpec 模块加载失败：${message}`,
    detailLines,
  }
}
