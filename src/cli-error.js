/**
 * 主入口致命错误归类（2026-12-04-cli-defect-fixes / FR-01）
 *
 * 缺陷①：shim 入口下 `--step` 业务错误被 ESM SyntaxError 栈「伪装」——加载类错误经
 * `main().catch` 以 `❌ SillySpec 发生错误：` + 原始 ESM loader 栈原样打印，读起来像业务
 * 错误。本模块把加载类错误归为「模块加载失败」并附入口/包根诊断；业务错误原样输出。
 *
 * 纯函数无副作用，供 index.js 主入口与回归测试共用。
 */
import { realpathSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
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

/**
 * 生成主入口失败时的输出描述。
 *
 * - module-load：headline 为「模块加载失败」，detailLines 附入口 realpath、模块包根、
 *   副本不一致提示、以及诊断用加载栈；业务错误不会出现这些行。
 * - business：headline 保持既有「发生错误」形态，detailLines 仅原始 stack（逐字对齐）。
 *
 * @param {Error} err
 * @param {{ argv1?: string|null, moduleUrl?: string }} [opts] 测试可注入入口/模块 URL
 * @returns {{ kind: 'module-load'|'business', headline: string, detailLines: string[] }}
 */
export function describeFatalError(err, { argv1 = process.argv[1], moduleUrl = import.meta.url } = {}) {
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
