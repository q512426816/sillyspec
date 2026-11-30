/**
 * endpoint-extractor.js — 从代码中提取 HTTP 端点定义和调用
 *
 * provider 端：扫描 router 文件，提取注册的 API 路径
 * consumer 端：扫描前端文件，提取 apiFetch/request 调用路径
 *
 * 契约对账时：provider 产出 ≠ consumer 消费 → gap
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'fs'
import { join, extname, basename, dirname, resolve } from 'path'
import { execSync } from 'child_process'

// ─── Provider: 扫描后端 router 注册的端点 ───────────────────────────────

/**
 * matchIndex → 装饰器/路由起始行号（全文匹配配套；1-based）。
 * 坑 endpoint-multiline-decorator-miss（2026-08-24 用户实证）：三框架提取器原为逐行匹配，
 * 多行装饰器（`@router.get(\n  "/path",\n  response_model=…)` 等）路径不在装饰器行 → 端点
 * 静默漏 → endpoints.json artifact 与 live 扫描双失真 → probe5 missingBackend 误报（11 个
 * 存量端点）。装饰器匹配改为全文正则（`\s*` 天然跨换行），行号取起始行。
 */
export function makeLineCounter(content) {
  // 2026-11-30-endpoint-scan-fixes：一次扫描换行位置后 O(log n) 查询——旧实现每个匹配
  // slice(0,index).split('\n') 全文切片，匹配数×文件长为二次方。每文件建一次计数器。
  const nl = []
  for (let i = 0; i < content.length; i++) if (content.charCodeAt(i) === 10) nl.push(i)
  return (idx) => {
    let lo = 0
    let hi = nl.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (nl[mid] < idx) lo = mid + 1
      else hi = mid
    }
    return lo + 1
  }
}

/**
 * 注释掩码（坑 endpoint-extractor-selfdoc-noise，2026-09-16 E 变更 verify 实证）：JS/Java 的
 * // 与 /* *\/ 注释区替换为等长空格（换行保留）——注释里的 `app.use("/api", router)`、
 * `router.get("/api/xxx")`、`@GetMapping("/x")` 文档示例不再被全文正则当真路由（探针5 曾报
 * 「GET /api/path、GET /api unused」假 advisory）。字符串字面量（' " `）原样保留（真路由在
 * 字符串里）；正则字面量按字符串近似处理（端点正则里出现路由字符串形态极罕见，误掩概率低）。
 * 保长度 = 索引/行号零漂移，lineOfIndex 与全部既有正则兼容。
 * @param {string} content
 * @returns {string} 等长掩码后内容
 */
function stripCommentsKeepLength(content) {
  const src = String(content || '')
  const out = src.split('')
  let st = 'normal' // normal | block | sq | dq | tick
  for (let i = 0; i < src.length; i++) {
    const c = src[i], n = src[i + 1]
    if (st === 'normal') {
      if (c === '/' && n === '/') {
        // 行注释：掩到行尾（保留换行符本身）
        let j = i
        while (j < src.length && src[j] !== '\n') { out[j] = ' '; j++ }
        i = j - 1
      } else if (c === '/' && n === '*') {
        out[i] = ' '; out[i + 1] = ' '
        st = 'block'; i++
      } else if (c === "'") st = 'sq'
      else if (c === '"') st = 'dq'
      else if (c === '`') st = 'tick'
    } else if (st === 'block') {
      if (c === '*' && n === '/') { out[i] = ' '; out[i + 1] = ' '; st = 'normal'; i++ }
      else if (c !== '\n') out[i] = ' '
    } else {
      // 字符串内：转义跳过；闭合引号回 normal（内容原样保留）
      if (c === '\\') i++
      else if ((st === 'sq' && c === "'") || (st === 'dq' && c === '"') || (st === 'tick' && c === '`')) st = 'normal'
    }
  }
  return out.join('')
}

/**
 * 从单个文件提取 FastAPI router 端点
 * 支持 APIRouter(prefix=...) 和 @router.get/post/put/delete/patch("/path")
 *
 * @param {string} filePath - 文件绝对路径
 * @returns {Array<{ method: string, path: string, source: string, line: number }>}
 */
export function extractFastApiEndpoints(filePath) {
  const content = readFileSync(filePath, 'utf8')
  const lineAt = makeLineCounter(content)
  const lines = content.split('\n')
  const endpoints = []

  // 1. 提取 router prefix（逐行，同文件近似——维持原行为）
  let routerPrefix = ''
  for (const line of lines) {
    const prefixMatch = line.match(/(?:APIRouter|router)\s*\(\s*(?:prefix\s*=\s*)?["'`]([^"'`]+)["'`]/)
      || line.match(/\.include_router\s*\([^)]*prefix\s*=\s*["'`]([^"'`]+)["'`]/)
    if (prefixMatch) {
      routerPrefix = prefixMatch[1]
    }
  }

  // 2. 装饰器全文匹配：单行 `@router.get("/path")`、分散式 `@router.get\n("/path")`、
  //    多行参数 `@router.get(\n  "/path",\n  response_model=…)` 三态合一（\s* 跨换行）。
  //    路径组 `[^"'`]*` 允许空串（坑 endpoints-extract-worktree-pitfalls ③：`@router.get("")`
  //    空路径装饰器 = 前缀本身即路由，`+` 量词静默漏扫——GET /notifications 实证丢失）。
  const decoratorRe = /@(?:router|api_router)\.(get|post|put|delete|patch)\s*\(\s*["'`]([^"'`]*)["'`]/g
  let m
  while ((m = decoratorRe.exec(content)) !== null) {
    endpoints.push({
      method: m[1].toUpperCase(),
      path: routerPrefix + m[2],
      source: filePath,
      line: lineAt(m.index),
    })
  }

  return endpoints
}

/**
 * 从单个文件提取 Express（Node）路由端点。
 * 支持 router/app.get|post|put|delete|patch("path") 与链式 router.route("path").<method>()。
 * app.use("prefix", router) 的前缀只做同文件近似（跨文件追踪不在首版范围）。
 *
 * @param {string} filePath - 文件绝对路径
 * @returns {Array<{ method: string, path: string, source: string, line: number }>}
 */
export function extractExpressEndpoints(filePath) {
  const rawContent = readFileSync(filePath, 'utf8')
  // 注释掩码（坑 endpoint-extractor-selfdoc-noise，2026-09-16 E 变更 verify 实证：本模块自身
  // JSDoc 示例 `app.use("/api", router)` / `router.get("/api/xxx")` 被全文正则当真路由——
  // 探针5 报「GET /api/path、GET /api unused」假 advisory，agent 逐条裁定纯耗损）。掩码保长度
  // 替换注释区为空格（换行保留）：字符串字面量不动（真路由在字符串里），索引/行号零漂移，
  // 下游 lineOfIndex/正则全兼容。
  const content = stripCommentsKeepLength(rawContent)
  const lineAt = makeLineCounter(content) // 2026-11-30-endpoint-scan-fixes：每文件一次换行扫描
  const lines = content.split('\n')
  const endpoints = []

  // 同文件内最后一个 app.use("prefix", ...) 作为前缀近似
  let routerPrefix = ''
  for (const line of lines) {
    const useMatch = line.match(/\bapp\.use\s*\(\s*["'`]([^"'`]+)["'`]/)
    if (useMatch) routerPrefix = useMatch[1]
  }

  // 路由全文匹配（坑 endpoint-multiline-decorator-miss：`router.get(\n  "/path",\n  handler)` 同病；
  // 空串路径与 FastAPI 同理允许——`router.get("")` = use 前缀本身）
  const routeRe = /\b(?:app|router)\.(get|post|put|delete|patch)\s*\(\s*["'`]([^"'`]*)["'`]/gi
  let m
  while ((m = routeRe.exec(content)) !== null) {
    endpoints.push({ method: m[1].toUpperCase(), path: routerPrefix + m[2], source: filePath, line: lineAt(m.index) })
  }

  // 链式 .route(path).get(h).put(h) —— 同行所有 method 配上 path（跨行链式不扩面，维持逐行）
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const routeChain = line.match(/\.route\s*\(\s*["'`]([^"'`]+)["'`]/)
    if (routeChain) {
      const chainPath = routerPrefix + routeChain[1]
      for (const mm of line.matchAll(/\.(get|post|put|delete|patch)\s*\(/gi)) {
        endpoints.push({ method: mm[1].toUpperCase(), path: chainPath, source: filePath, line: i + 1 })
      }
    }
  }

  return endpoints
}

/**
 * 从单个文件提取 Spring（Java）端点。
 * 支持 @GetMapping/@PostMapping/.../@PatchMapping 与旧式 @RequestMapping(value="path", method=RequestMethod.X)；
 * 类级 @RequestMapping("api") 前缀合并（取文件内第一个作类前缀，近似）。
 *
 * @param {string} filePath - 文件绝对路径
 * @returns {Array<{ method: string, path: string, source: string, line: number }>}
 */
export function extractSpringEndpoints(filePath) {
  // 注释掩码同 Express（坑 endpoint-extractor-selfdoc-noise；Java 与 JS 注释语法同族 // /* */
  // ——掩码器共用。注解本体不在注释内，掩码零影响；注释里的 @GetMapping 示例不再入面）
  const content = stripCommentsKeepLength(readFileSync(filePath, 'utf8'))
  const lineAt = makeLineCounter(content) // 2026-11-30-endpoint-scan-fixes：每文件一次换行扫描
  const lines = content.split('\n')
  const endpoints = []

  let classPrefix = ''
  for (const line of lines) {
    const cm = line.match(/@RequestMapping\s*\(\s*(?:value\s*=\s*)?["'`]([^"'`]+)["'`]/)
    if (cm) { classPrefix = cm[1]; break }
  }

  const methodMap = { get: 'GET', post: 'POST', put: 'PUT', delete: 'DELETE', patch: 'PATCH' }

  // 短形式全文匹配（坑 endpoint-multiline-decorator-miss：`@GetMapping(\n  "/path"\n)` 同病）
  const shortRe = /@(Get|Post|Put|Delete|Patch)Mapping\s*\(\s*(?:value\s*=\s*)?["'`]([^"'`]+)["'`]/gi
  let m
  while ((m = shortRe.exec(content)) !== null) {
    endpoints.push({ method: methodMap[m[1].toLowerCase()], path: classPrefix + m[2], source: filePath, line: lineAt(m.index) })
  }
  // 旧形式全文匹配（[^)]*? 字符类可跨行，`@RequestMapping(\n value="/p",\n method=…)` 随全文化一并覆盖）
  const oldRe = /@RequestMapping\s*\(\s*(?:value\s*=\s*)?["'`]([^"'`]+)["'`][^)]*?method\s*=\s*RequestMethod\.(\w+)/gi
  while ((m = oldRe.exec(content)) !== null) {
    endpoints.push({ method: m[2].toUpperCase(), path: classPrefix + m[1], source: filePath, line: lineAt(m.index) })
  }

  return endpoints
}

/**
 * 从单个文件提取路由挂载前缀（挂载点侧，与 router 文件分离）。
 * - FastAPI：`app.include_router(xxx_router, prefix="/api")`（含多行形态，`[^)]*?` 跨参数/换行）
 * - Express：`app.use("/api", router)`
 * 跨文件前缀无法在提取端点时合并（挂载点与 router 文件分离，静态扫描不做导入图关联），
 * 收集为前缀集合供对账端剥除对齐（坑 endpoints-mount-prefix-gap）。
 *
 * @param {string} filePath - 文件绝对路径
 * @returns {string[]} 挂载前缀列表
 */
export function extractMountPrefixes(filePath) {
  const content = readFileSync(filePath, 'utf8')
  const lineAt = makeLineCounter(content)
  const prefixes = []
  for (const m of content.matchAll(/\.include_router\s*\([^)]*?prefix\s*=\s*["'`]([^"'`]+)["'`]/g)) {
    prefixes.push(m[1])
  }
  for (const m of content.matchAll(/\bapp\.use\s*\(\s*["'`]([^"'`]+)["'`]/g)) {
    prefixes.push(m[1])
  }
  return prefixes
}

// backend 扫描目录排除清单（端点提取与挂载前缀收集共用）。
// 对齐 scanFrontendApiCalls（坑 parity-scan-stale-dirs：.claude/worktrees 陈旧检出
// 与各类 build 产物混入端点扫描全是噪音）——backend 侧另含 __pycache__/.gradle/maven target
const BACKEND_DIR_EXCLUDE = [
  /^__pycache__$/, /^node_modules$/, /^\.venv$/, /^venv$/, /^\.git$/, /^\.gradle$/,
  /^\.claude$/, /^\.vscode$/, /^\.idea$/, /^\.cursor$/, /^\.next$/, /^\.nuxt$/,
  /^\.output$/, /^\.turbo$/, /^\.parcel-cache$/, /^coverage$/,
  /^\.sillyspec$/, /^\.worktrees$/,
  /^(dist|build|target|out)$/i,
  // 2026-11-30-endpoint-scan-fixes：/test/i 误排 latest/attestation/contest 等整目录——改整段全等
  /^(test|tests|__tests__|e2e)$/,
]

/**
 * 递归扫描目录收集路由挂载前缀集合（include_router prefix / app.use 路径）。
 * @param {string} dir
 * @param {{ excludePatterns?: RegExp[] }} opts
 * @returns {string[]} 去重后的挂载前缀列表
 */
export function scanMountPrefixes(dir, opts = {}) {
  const excludePatterns = opts.excludePatterns || BACKEND_DIR_EXCLUDE
  const prefixes = new Set()
  if (!existsSync(dir)) return [...prefixes]
  function walk(d) {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name)
      if (entry.isDirectory()) {
        if (excludePatterns.some(p => p.test(entry.name))) continue
        walk(full)
      } else if (entry.isFile()) {
        const ext = extname(entry.name).toLowerCase()
        if (entry.name.endsWith('.d.ts')) continue // 2026-11-30-endpoint-scan-fixes：声明文件不是路由实现
        if (ext !== '.py' && ext !== '.js' && ext !== '.ts') continue
        try {
          for (const p of extractMountPrefixes(full)) prefixes.add(p)
        } catch {}
      }
    }
  }
  walk(dir)
  return [...prefixes]
}

/**
 * 从目录递归扫描后端端点（多框架）。
 * 按扩展名分派：.py→FastAPI / .js,.ts→Express / .java→Spring。
 * 保留 excludePatterns（向后兼容 opts）；filePattern 在多框架分派下不再适用。
 * @param {string} dir
 * @param {{ excludePatterns?: RegExp[] }} opts
 * @returns {Array<{ method: string, path: string, source: string, line: number }>}
 */
export function scanBackendEndpoints(dir, opts = {}) {
  const excludePatterns = opts.excludePatterns || BACKEND_DIR_EXCLUDE

  const results = []
  if (!existsSync(dir)) return results

  function walk(d) {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name)
      if (entry.isDirectory()) {
        if (excludePatterns.some(p => p.test(entry.name))) continue
        walk(full)
      } else if (entry.isFile()) {
        const ext = extname(entry.name).toLowerCase()
        try {
          if (ext === '.py') results.push(...extractFastApiEndpoints(full))
          else if ((ext === '.js' || ext === '.ts') && !entry.name.endsWith('.d.ts')) results.push(...extractExpressEndpoints(full))
          else if (ext === '.java') results.push(...extractSpringEndpoints(full))
        } catch {}
      }
    }
  }
  walk(dir)
  return results
}

// ─── Consumer: 扫描前端 API 调用路径 ─────────────────────────────────────

/**
 * 从前端文件提取 API 调用路径
 * 支持：
 *   apiFetch("/api/xxx")
 *   request("/api/xxx")
 *   axios.get("/api/xxx")
 *   axios.post("/api/xxx")
 *   fetch("/api/xxx")
 *
 * @param {string} filePath
 * @returns {Array<{ method: string, path: string, source: string, line: number, raw: string }>}
 */
export function extractFrontendApiCalls(filePath) {
  const content = readFileSync(filePath, 'utf8')
  const lineAt = makeLineCounter(content)
  const lines = content.split('\n')
  const results = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    // Pattern 1: apiFetch<T>("/path", { method: "POST" }) — default GET
    const apiFetchMatch = line.match(/apiFetch\s*(?:<[^>]*>)?\s*\(\s*["'`]([^"'`]+)["'`]/)
    if (apiFetchMatch) {
      // 检查是否有 method 字段（在后续行或同一行）
      let method = 'GET'
      const snippet = lines.slice(i, Math.min(i + 3, lines.length)).join(' ')
      const methodMatch = snippet.match(/method\s*:\s*["'`](GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)["'`]/i)
      if (methodMatch) method = methodMatch[1].toUpperCase()

      results.push({
        method,
        path: normalizePath(apiFetchMatch[1]),
        source: filePath,
        line: i + 1,
        raw: apiFetchMatch[1],
      })
      continue
    }

    // Pattern 2: axios.get/post/put/delete("/path")
    const axiosMatch = line.match(/axios\.(get|post|put|delete|patch)\s*\(\s*["'`]([^"'`]+)["'`]/i)
    if (axiosMatch) {
      results.push({
        method: axiosMatch[1].toUpperCase(),
        path: normalizePath(axiosMatch[2]),
        source: filePath,
        line: i + 1,
        raw: axiosMatch[2],
      })
      continue
    }

    // Pattern 3: fetch("/api/xxx", { method: "POST" })
    const fetchMatch = line.match(/(?:api_?)?fetch\s*\(\s*["'`]([^"'`]+)["'`]/)
    if (fetchMatch && !apiFetchMatch) {
      let method = 'GET'
      const snippet = lines.slice(i, Math.min(i + 3, lines.length)).join(' ')
      const methodMatch = snippet.match(/method\s*:\s*["'`](GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)["'`]/i)
      if (methodMatch) method = methodMatch[1].toUpperCase()

      results.push({
        method,
        path: normalizePath(fetchMatch[1]),
        source: filePath,
        line: i + 1,
        raw: fetchMatch[1],
      })
      continue
    }
  }

  return results
}

/**
 * 递归扫描前端目录的 API 调用
 * @param {string} dir
 * @param {{ filePattern?: RegExp, excludePatterns?: RegExp[] }} opts
 * @returns {Array<{ method: string, path: string, source: string, line: number, raw: string }>}
 */
export function scanFrontendApiCalls(dir, opts = {}) {
  const filePattern = opts.filePattern || /\.(ts|tsx|js|jsx)$/
  // 排除清单（坑 parity-scan-stale-dirs，2026-08-21 实证：扫进 .claude/worktrees/agent-* 陈旧
  // 检出与 build 产物，872 条调用全是噪音）——目录名匹配，覆盖：
  //   版本控制/编辑器：.git .claude（含 worktrees/agent-* 陈旧检出）.vscode .idea .cursor
  //   构建产物：dist build out .next .nuxt .output .turbo .parcel-cache coverage
  //   依赖/运行时：node_modules .venv venv target（rust/java）__pycache__
  //   本工具自身：.sillyspec .sillyspec-platform.json 所在 .worktrees
  // 文件级：.d.ts 声明、*.min.js / *.bundle.js 压缩产物（正则命中即跳）
  const excludePatterns = opts.excludePatterns || [
    /^node_modules$/, /^\.git$/, /^\.claude$/, /^\.vscode$/, /^\.idea$/, /^\.cursor$/,
    /^dist$/, /^build$/, /^out$/, /^\.next$/, /^\.nuxt$/, /^\.output$/, /^\.turbo$/,
    /^\.parcel-cache$/, /^coverage$/, /^\.venv$/, /^venv$/, /^target$/, /^__pycache__$/,
    /^\.sillyspec$/, /^\.worktrees$/, /^__tests__$/, /^\.d\.ts$/,
  ]

  const results = []
  if (!existsSync(dir)) return results

  function walk(d) {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name)
      if (entry.isDirectory()) {
        if (excludePatterns.some(p => p.test(entry.name))) continue
        walk(full)
      } else if (entry.isFile() && filePattern.test(entry.name)) {
        if (/\.d\.ts$/.test(entry.name)) continue
        if (/\.min\.(js|ts)$/.test(entry.name) || /\.bundle\.(js|ts)$/.test(entry.name)) continue
        try {
          results.push(...extractFrontendApiCalls(full))
        } catch {}
      }
    }
  }
  walk(dir)
  return results
}

// ─── 路径归一化 ─────────────────────────────────────────────────────────

/**
 * 将动态路径归一化为参数占位符
 * /api/ppm/project-plan/${id}/plan-nodes → /api/ppm/project-plan/{param}/plan-nodes
 * /api/ppm/project-plan/:planId/plan-nodes → /api/ppm/project-plan/{param}/plan-nodes
 * @param {string} rawPath
 * @returns {string}
 */
export function normalizePath(rawPath) {
  return rawPath
    .replace(/\$\{[^}]+\}/g, '{param}')
    .replace(/:\w+/g, '{param}')
    .replace(/\$\w+/g, '{param}')
    .replace(/\{[^}]+\}/g, '{param}')   // Spring {planId} / FastAPI {plan_id} → {param}
}

// ─── 对账 ───────────────────────────────────────────────────────────────

/**
 * 比较前端调用的路径和后端注册的端点，返回差异。
 *
 * 挂载前缀对齐（坑 endpoints-mount-prefix-gap，2026-08-31 用户实证）：后端提取到的是
 * 「router 自身前缀 + 装饰器路径」，不含挂载点前缀（main.py 的 include_router(prefix=)/
 * app.use 与 router 文件分离，静态扫描不做导入图关联）→ 前端全路径调用（/api/xxx）对不上
 * 欠前缀端点（/xxx）→ probe5 全量假 missing（17 个实证，人工定性成本高）。传入
 * mountPrefixes 时前端调用路径按前缀集合逐个剥除生成候选，任一候选命中即匹配；原始路径
 * 恒在候选集首位——装饰器自带全路径的仓（提取路径=真实路径）行为不变。
 *
 * @param {Array<{ path: string, method: string, source: string }>} frontendCalls
 * @param {Array<{ path: string, method: string, source: string }>} backendEndpoints
 * @param {string[]} [mountPrefixes] 挂载前缀集合（scanMountPrefixes 收集）
 * @returns {{
 *   missingBackend: Array<{ path: string, method: string, consumerFile: string, consumerLine: number }>,
 *   unusedBackend: Array<{ path: string, method: string, providerFile: string }>,
 *   prefixAlignedCount: number,
 *   ok: boolean
 * }}
 */
export function diffApiParity(frontendCalls, backendEndpoints, mountPrefixes = []) {
  // 前缀降序（长的先剥）：/api/ppm 先于 /api，避免剥短前缀后路径失配
  const prefixes = [...new Set((mountPrefixes || []).filter(p => p && p !== '/'))]
    .sort((a, b) => b.length - a.length)

  // 构建 backend 注册表：归一化 path + method → endpoint
  const backendMap = new Map()
  for (const ep of backendEndpoints) {
    const key = `${ep.method}:${normalizePath(ep.path)}`
    if (!backendMap.has(key)) backendMap.set(key, ep)
  }

  const missingBackend = []
  const frontendKeySet = new Set()
  let prefixAlignedCount = 0
  for (const call of frontendCalls) {
    const base = normalizePath(call.path)
    const candidates = [base]
    for (const p of prefixes) {
      if (base.startsWith(p + '/')) candidates.push(base.slice(p.length))
    }
    for (const c of candidates) frontendKeySet.add(`${call.method}:${c}`)
    const matched = candidates.find(c => backendMap.has(`${call.method}:${c}`))
    if (!matched) {
      missingBackend.push({
        path: base,
        method: call.method,
        consumerFile: call.source,
        consumerLine: call.line,
      })
    } else if (matched !== base) {
      prefixAlignedCount++
    }
  }

  const unusedBackend = []
  for (const ep of backendEndpoints) {
    const key = `${ep.method}:${normalizePath(ep.path)}`
    if (!frontendKeySet.has(key)) {
      unusedBackend.push({
        path: normalizePath(ep.path),
        method: ep.method,
        providerFile: ep.source,
      })
    }
  }

  return { missingBackend, unusedBackend, prefixAlignedCount, ok: missingBackend.length === 0 }
}

// ─── CLI 入口 ────────────────────────────────────────────────────────────

/**
 * CLI 子命令入口：sillyspec contract scan [--backend dir] [--frontend dir]
 * 输出 JSON 格式的端点清单和对账结果
 */
export async function contractScan(args, cwd) {
  const backendIdx = args.indexOf('--backend')
  const frontendIdx = args.indexOf('--frontend')
  const backendDir = backendIdx !== -1 && args[backendIdx + 1]
    ? resolve(cwd, args[backendIdx + 1])
    : resolve(cwd, 'backend')
  const frontendDir = frontendIdx !== -1 && args[frontendIdx + 1]
    ? resolve(cwd, args[frontendIdx + 1])
    : resolve(cwd, 'frontend')

  const backendEndpoints = scanBackendEndpoints(backendDir)
  const frontendCalls = scanFrontendApiCalls(frontendDir)
  // 挂载前缀收集（坑 endpoints-mount-prefix-gap）：backend 根的挂载点（include_router/app.use）
  const mountPrefixes = scanMountPrefixes(backendDir)
  const { missingBackend, unusedBackend, prefixAlignedCount } = diffApiParity(frontendCalls, backendEndpoints, mountPrefixes)

  return {
    backend: backendEndpoints.map(e => ({ method: e.method, path: normalizePath(e.path), file: e.source })),
    frontend: frontendCalls.map(c => ({ method: c.method, path: normalizePath(c.path), file: c.source })),
    missingBackend,
    unusedBackend,
    summary: {
      backendEndpointCount: backendEndpoints.length,
      frontendCallCount: frontendCalls.length,
      missingBackendCount: missingBackend.length,
      unusedBackendCount: unusedBackend.length,
      prefixAlignedCount,
      ok: missingBackend.length === 0,
    },
  }
}
