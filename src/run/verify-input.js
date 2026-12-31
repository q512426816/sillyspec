/**
 * verify-input.js — 基线 + 本变更交付的隔离验证输入（P0-4 / 2026-12-30-verify-input-isolation-attribution）。
 *
 * 背景（原案例 2026-12-30-rewrite-agents-instruction-template）：
 *   1) 既有门禁快照以 `HEAD` 为基线——共享主仓多会话直接提交到 main 时，HEAD 已混入并行
 *      会话的已提交交付（原案例 lint 读到的 src/flow-validity.js 即在基线后由他侧提交）；
 *   2) 本仓有 `pnpm-lock.yaml` 就被 detectSymlinkStoreLayout 一律拒建快照回退主仓——但真实
 *      布局探测显示本机 node_modules 是扁平目录（junction 可正常解析），锁文件判据过度保守；
 *   3) 验证输入与选测/冻结/归档各自推导文件面 → 口径漂移。
 *
 * 本模块：以「基线 commit 树 + 本变更 own 交付（整文件或仅 own hunk）」构造独立验证输入；
 * 依赖按真实布局供给（flat → junction；symlink-store → link-farm + 解析冒烟）；输入指纹供
 * 验证前后漂移核验。环境/依赖构造失败归 D，不静默回退盲跑。
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  copyFileSync, rmSync, symlinkSync, realpathSync, statSync, writeFileSync,
} from 'node:fs'
import { join, dirname, basename, posix } from 'node:path'
import { tmpdir } from 'node:os'
import {
  discoverEnvDirs, cleanupSnapshot, applyGateSnapshotCopy,
  parseGateSnapshotCommands, runGateSnapshotCommands, resolvePinnedCacheLinks,
} from './gate-snapshot.js'
import { registerGateSnapshot, unregisterGateSnapshot } from './gate-snapshot-ledger.js'
import {
  linkFarmCacheEnabled, computeLinkFarmCacheKey, lookupLinkFarmCache, makeLinkFarmBuildDir,
  commitLinkFarmCache, pruneStaleLinkFarmCache,
} from './link-farm-cache.js'

const sha256 = (s) => createHash('sha256').update(s).digest('hex')
function git(cwd, args, opts = {}) {
  return execFileSync('git', args, {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: opts.timeout || 60000, windowsHide: true,
  })
}
function safeGit(cwd, args, opts = {}) {
  try { return { ok: true, out: git(cwd, args, opts) } } catch (e) { return { ok: false, err: String(e && e.message || e) } }
}

function isEnvDirName(rel) {
  const b = basename(rel)
  return b === 'node_modules' || b === '.venv' || b === 'venv' || b === 'env'
}

/**
 * 真实依赖布局探测（不再以 lockfile 存在与否判死）：逐环境目录 lstat 顶层条目是否为
 * 符号链接/junction，或 `.pnpm` 内部是否存在链接；flat = 无链接的实体目录（junction 可安全
 * 复用）；symlink-store = pnpm/yarn PnP 类链接网络（junction 整体会跨根失效 → link-farm）。
 * @param {string} cwd
 * @returns {{ kind: 'flat'|'symlink-store'|'none'|'unreadable', envDirs: Array<{rel:string, kind:string, topLinks:number}> }}
 */
export function detectDependencyLayout(cwd) {
  const envDirs = []
  try {
    for (const rel of discoverEnvDirs(cwd)) {
      const abs = join(cwd, rel)
      let kind = 'flat'
      let topLinks = 0
      try {
        const entries = readdirSync(abs)
        for (const name of entries) {
          try { if (lstatSync(join(abs, name)).isSymbolicLink()) topLinks++ } catch { /* 单条损坏跳过 */ }
        }
        if (basename(rel) === 'node_modules') {
          let nestedLinks = 0
          try {
            const pnpmDir = join(abs, '.pnpm')
            if (existsSync(pnpmDir)) {
              outer: for (const pe of readdirSync(pnpmDir)) {
                const pn = join(pnpmDir, pe, 'node_modules')
                try {
                  for (const x of readdirSync(pn)) {
                    try { if (lstatSync(join(pn, x)).isSymbolicLink()) { nestedLinks++; break outer } } catch { /* 跳过 */ }
                  }
                } catch { /* 跳过 */ }
              }
            }
          } catch { /* .pnpm 不可读按无链接 */ }
          if (topLinks > 0 || nestedLinks > 0) kind = 'symlink-store'
        } else if (isEnvDirName(rel)) {
          kind = 'venv'
        }
      } catch { kind = 'unreadable' }
      envDirs.push({ rel: rel.replace(/\\/g, '/'), kind, topLinks })
    }
  } catch { /* 发现失败 → none */ }
  let kind = 'none'
  if (envDirs.length > 0) {
    if (envDirs.some((d) => d.kind === 'unreadable')) kind = 'unreadable'
    else if (envDirs.some((d) => d.kind === 'symlink-store')) kind = 'symlink-store'
    else kind = 'flat'
  }
  return { kind, envDirs }
}

/** symlink-store 逐条 link-farm 构建（原现场路径；target 为实体目录，条目 junction 到 realpath/源目录）。 */
function buildLinkFarmEntries({ src, target }) {
  const failures = []
  for (const name of readdirSync(src)) {
    const s = join(src, name)
    const t = join(target, name)
    try {
      const st = lstatSync(s)
      if (st.isSymbolicLink()) {
        const real = realpathSync(s)
        let realStat = null
        try { realStat = statSync(real) } catch { realStat = null }
        if (realStat && realStat.isDirectory()) symlinkSync(real, t, 'junction')
        else copyFileSync(s, t)
      } else if (st.isDirectory()) {
        symlinkSync(s, t, 'junction')
      } else {
        copyFileSync(s, t)
      }
    } catch (e) {
      failures.push(`${name}: ${e && e.message ? e.message : e}`)
    }
  }
  return failures
}

/**
 * link-farm 缓存路径（2026-12-30-closeout-verify-cost FR-01）：命中 → 对缓存目录整体 junction 一次复用；
 * miss → 在缓存根临时目录现场构建后原子落位并 junction；任一环节失败返回 { used:false } 由调用方走
 * 原地逐条现场构建（缓存 fail-open，fail-closed 语义不变）。
 * @returns {{ used:boolean, hit?:boolean }}
 */
function tryCachedLinkFarm({ cwd, envRel, src, dst, runtimeRoot }) {
  try {
    if (!linkFarmCacheEnabled()) return { used: false }
    const key = computeLinkFarmCacheKey({ cwd, envRel, layoutKind: 'symlink-store' })
    const look = lookupLinkFarmCache({ runtimeRoot, key, srcDir: src })
    if (look.hit) {
      try { symlinkSync(look.dir, dst, 'junction'); return { used: true, hit: true } } catch { /* 落回现场路径 */ }
    }
    try { pruneStaleLinkFarmCache({ runtimeRoot, currentKey: key }) } catch { /* 清理 best-effort */ }
    const tmpDir = makeLinkFarmBuildDir(runtimeRoot)
    const failures = buildLinkFarmEntries({ src, target: tmpDir })
    if (failures.length > 0) {
      try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* 残端由 TTL 清理 */ }
      return { used: false, failures }
    }
    const commit = commitLinkFarmCache({ runtimeRoot, key, builtDir: tmpDir, entries: readdirSync(src), srcDir: src })
    if (!commit || !commit.ok || !commit.dir) return { used: false }
    try { symlinkSync(commit.dir, dst, 'junction'); return { used: true, hit: commit.reused === true } } catch {
      return { used: false }
    }
  } catch { return { used: false } }
}

/** 依赖供给：flat/venv → 整体 junction；symlink-store → link-farm（缓存复用，miss 逐项指向 realpath）。 */
function materializeEnvironmentDirs({ cwd, snapshotRoot, layout, runtimeRoot = null, cacheStats = null }) {
  const failures = []
  let linked = 0
  for (const d of layout.envDirs) {
    const src = join(cwd, d.rel)
    const dst = join(snapshotRoot, d.rel)
    try {
      if (!existsSync(src)) continue
      mkdirSync(dirname(dst), { recursive: true })
      if (d.kind === 'symlink-store') {
        const cached = tryCachedLinkFarm({ cwd, envRel: d.rel, src, dst, runtimeRoot })
        if (cached.used) {
          if (cacheStats) { if (cached.hit) cacheStats.hits = (cacheStats.hits || 0) + 1; else cacheStats.misses = (cacheStats.misses || 0) + 1 }
          linked++
          continue
        }
        if (cacheStats) cacheStats.misses = (cacheStats.misses || 0) + 1
        mkdirSync(dst, { recursive: true })
        for (const f of buildLinkFarmEntries({ src, target: dst })) failures.push(`${d.rel}/${f}`)
      } else {
        symlinkSync(src, dst, 'junction')
      }
      linked++
    } catch (e) {
      failures.push(`${d.rel}: ${e && e.message ? e.message : e}`)
    }
  }
  return { linked, failures }
}

/** Node 直接依赖解析冒烟（import.meta.resolve / require.resolve 双通道，不加载包体）。 */
function probeNodeDependencies({ cwd, snapshotRoot, timeoutMs = 20000 }) {
  const pkgPath = join(cwd, 'package.json')
  if (!existsSync(pkgPath)) return { ok: true, skipped: true }
  let pkg = null
  try { pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) } catch { return { ok: true, skipped: true } }
  const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) })
  if (deps.length === 0) return { ok: true, skipped: true }
  const script = [
    "import { createRequire } from 'node:module'",
    "import { join } from 'node:path'",
    `const deps = ${JSON.stringify(deps)}`,
    "const requireFromRoot = createRequire(join(process.cwd(), 'package.json'))",
    "const missing = []",
    "for (const d of deps) {",
    "  let ok = false",
    "  try { requireFromRoot.resolve(d); ok = true } catch {}",
    "  if (!ok) { try { import.meta.resolve(d); ok = true } catch {} }",
    "  if (!ok) missing.push(d)",
    "}",
    "process.stdout.write(JSON.stringify({ missing }))",
  ].join('\n')
  try {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: snapshotRoot, encoding: 'utf8', timeout: timeoutMs, windowsHide: true,
    })
    if (r.status !== 0) return { ok: false, reason: `依赖解析冒烟进程异常退出（status=${r.status}）：${String(r.stderr || '').slice(0, 200)}` }
    const parsed = JSON.parse(String(r.stdout || '{}'))
    const missing = Array.isArray(parsed.missing) ? parsed.missing : []
    if (missing.length > 0) return { ok: false, reason: `依赖解析失败（缺失 ${missing.slice(0, 6).join('、')}${missing.length > 6 ? ' 等' : ''}）`, missing }
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: `依赖解析冒烟异常：${e && e.message ? e.message : e}` }
  }
}

/** 把 git diff 文本切成 header + hunk 块（@@ 行起，到下一个 @@ 前）。 */
function splitDiffBlocks(text) {
  const lines = String(text || '').split('\n')
  const first = lines.findIndex((l) => l.startsWith('@@'))
  if (first === -1) return { header: lines.filter((l) => l !== ''), blocks: [] }
  const header = lines.slice(0, first)
  const blocks = []
  let cur = null
  for (let i = first; i < lines.length; i++) {
    if (lines[i].startsWith('@@')) { cur = [lines[i]]; blocks.push(cur) } else if (cur) cur.push(lines[i])
  }
  // 去掉块尾多余空串
  for (const b of blocks) while (b.length > 1 && b[b.length - 1] === '') b.pop()
  return { header, blocks }
}

/** 与 change-ownership buildHunk 同口径的 patchHash：- / + 体行（去 \ 行）joined('\n')。 */
function hunkPatchHash(block) {
  const body = block.slice(1).filter((l) => l.startsWith('-') || l.startsWith('+'))
  return sha256(body.join('\n'))
}

function isRuntimePath(p) {
  return p.startsWith('.sillyspec/.runtime/') || p.startsWith('.sillyspec/quicklog/')
    || p === '.sillyspec/local.yaml' || p === '.sillyspec/.sillyspec-platform.json'
}

function isTestLikePath(p) {
  return /(^|\/)(?:test|tests|__tests__)\//.test(p) || /\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(p)
}

function fileContentEquals(a, b) {
  try {
    const sa = statSync(a)
    const sb = statSync(b)
    if (sa.size !== sb.size) return false
    return readFileSync(a).equals(readFileSync(b))
  } catch { return false }
}

/** 本变更 own 提交（提交消息含 `(changeName` 前缀）：用于确定可信隔离基线。 */
function collectOwnCommits(cwd, baselineCommit, changeName, headRef = 'HEAD') {
  if (!changeName) return []
  const r = safeGit(cwd, ['log', '--reverse', '--format=%H%x09%s', `${baselineCommit}..${headRef}`])
  if (!r.ok) return []
  const out = []
  const needle = `(${changeName}`
  for (const line of String(r.out || '').split('\n')) {
    if (!line.trim()) continue
    const tab = line.indexOf('\t')
    if (tab < 0) continue
    const sha = line.slice(0, tab).trim()
    const subj = line.slice(tab + 1)
    if (sha && subj.includes(needle)) out.push(sha)
  }
  return out
}

/**
 * own 提交之外的未提交 own 改动（staged/unstaged own hunk）：按归属快照 own hunk patchHash 过滤
 * HEAD→工作区 diff 并应用进快照（FR-01「已提交 + 未提交 own 面」；他侧未提交 hunk 被丢弃）。
 */
function overlayUncommittedOwnChanges({ cwd, snapshotRoot, file, ownership, headRef = 'HEAD', treatAmbiguousAsOwn = false }) {
  const fe = ownership && Array.isArray(ownership.files)
    ? ownership.files.find((x) => x && String(x.path).replace(/\\/g, '/') === file) : null
  if (!fe || !Array.isArray(fe.hunks) || fe.hunks.length === 0) return { mode: 'none' }
  const ownHashes = new Set()
  const dropHashes = new Set()
  const mixedHashes = new Set()
  const ambiguousHashes = new Set()
  for (const h of fe.hunks) {
    if (!h || !h.patchHash) continue
    if (h.side !== 'staged' && h.side !== 'unstaged') continue
    const ao = Array.isArray(h.anchorOwnership) ? h.anchorOwnership : []
    const hasOwn = h.attribution === 'own' || ao.includes('own')
    const hasNonOwn = h.attribution === 'foreign' || h.attribution === 'ambiguous' || ao.some((o) => o !== 'own')
    if (hasOwn && !hasNonOwn) ownHashes.add(h.patchHash)
    else if (!hasOwn && h.attribution === 'foreign') dropHashes.add(h.patchHash) // 明确他侧 → 剔除
    else if (!hasOwn) {
      // 归属未决（非 own 也非明确 foreign）：--freeze-dirty 显式声明（treatAmbiguousAsOwn）时按 own 叠加
      // （2026-12-30-verify-freeze-dirty-hunk-own）；否则不得静默丢弃 → 由调用方 fail-closed 归 D
      if (treatAmbiguousAsOwn) ownHashes.add(h.patchHash)
      else ambiguousHashes.add(h.patchHash)
    } else mixedHashes.add(h.patchHash)
  }
  // 归属未决 hunk：不得静默丢弃保持 HEAD（假绿），由调用方 fail-closed 归 D（FR-01）
  if (ambiguousHashes.size > 0) return { mode: 'none', ambiguous: true }
  if (ownHashes.size === 0 && mixedHashes.size === 0) return { mode: 'none' }
  const d = safeGit(cwd, ['-c', 'core.quotepath=false', 'diff', '-U0', '--no-color', '--no-ext-diff', headRef, '--', file])
  if (!d.ok) return { mode: 'none', unseparable: true, reason: `未提交 own diff 读取失败：${d.err}` }
  if (!d.out || !d.out.trim()) return { mode: 'none' }
  if (/\bBinary files\b/.test(d.out)) return { mode: 'baseline', unseparable: true, reason: '未提交 own 二进制文件无法按 hunk 切分' }
  const { header, blocks } = splitDiffBlocks(d.out)
  if (!blocks.length) return { mode: 'none' }
  const keep = []
  for (const blk of blocks) {
    const h = hunkPatchHash(blk)
    if (mixedHashes.has(h)) return { mode: 'baseline', unseparable: true, reason: '未提交 own 与他侧混合 hunk' }
    if (ownHashes.has(h)) { keep.push(blk); continue }
    if (dropHashes.has(h)) continue
    return { mode: 'baseline', unseparable: true, reason: '未提交 hunk 与归属快照对不上' }
  }
  if (keep.length === 0) return { mode: 'none' }
  const patchText = [...header, ...keep.flat()].join('\n') + '\n'
  const ap = spawnSync('git', ['apply', '--unidiff-zero', '--whitespace=nowarn', '-'], {
    cwd: snapshotRoot, input: patchText, encoding: 'utf8', timeout: 30000, windowsHide: true,
  })
  if (ap.status !== 0) return { mode: 'none', unseparable: true, reason: `未提交 own hunk apply 失败：${String(ap.stderr || '').slice(0, 160)}` }
  return { mode: 'patch' }
}

function copyDirRecursive(srcDir, dstDir) {
  for (const e of readdirSync(srcDir, { withFileTypes: true })) {
    const s = join(srcDir, e.name)
    const d = join(dstDir, e.name)
    if (e.isDirectory()) { mkdirSync(d, { recursive: true }); copyDirRecursive(s, d) }
    else { mkdirSync(dirname(d), { recursive: true }); copyFileSync(s, d) }
  }
}

/**
 * 时间闭包补入（2026-12-30 P0-7 三测反馈；P0-4 返修收窄为测试闭包）：快照 = own 最终态快照
 * （base + own 提交，冲突时 reset --hard 到某 own 提交树），不含 own 提交之后的并行会话提交——
 * 那之后 foreign 才补录的**消费测试**缺失，会把 foreign 中途提交的半成品（如新增模块的导出无引用）
 * 误判成本变更引入的失败（假 A）。本函数只把 base..HEAD 中非 own 触及、非 own 声明面的
 * **测试文件**按 HEAD 树版本补入快照（FR-01：基线后他侧非测试提交不进入验证面；其导入的
 * 缺失源码由后续 `closeOwnLocalDependencies` 以这些测试为种子按需补入）。
 * @returns {string[]} 实际补入的测试文件路径
 */
function overlayHeadForeignClosure({ cwd, snapshotRoot, base, headSha, ownTouched, ownFilesSet, excludeSet = null, copy = true }) {
  const r = safeGit(cwd, ['-c', 'core.quotepath=false', 'diff', '--name-only', '-z', base, headSha])
  if (!r.ok) return []
  const paths = String(r.out || '').split('\0').map((x) => x.trim()).filter(Boolean)
  const copied = []
  for (const p of paths) {
    if (isRuntimePath(p) || ownTouched.has(p) || ownFilesSet.has(p) || (excludeSet && excludeSet.has(p)) || !isTestLikePath(p)) continue
    if (!copy) { copied.push(p); continue } // HEAD 主干已含该文件，仅列名单供依赖闭包作种子（无需重写）
    const dst = join(snapshotRoot, p)
    try {
      const buf = execFileSync('git', ['-c', 'core.quotepath=false', 'show', `${headSha}:${p}`], {
        cwd, maxBuffer: 64 * 1024 * 1024, timeout: 60000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      })
      mkdirSync(dirname(dst), { recursive: true })
      writeFileSync(dst, buf)
      copied.push(p)
    } catch {
      try { rmSync(dst, { force: true }) } catch { /* 删除同步失败忽略 */ }
    }
  }
  return copied
}

/**
 * 提取 JS/TS 文件里的**真实代码层**本地相对模块引用（静态 import/export from、动态 import()、
 * require()）。用轻量词法扫描区分代码/字符串/注释/正则字面量——测试夹具里以字符串形式书写的
 * `import ... from './x.js'`（如 verify-input 测试构造临时仓库源码）不算真实依赖。
 */
function extractLocalImportSpecifiers(content) {
  const text = String(content || '')
  const out = []
  const seen = new Set()
  const push = (s) => { if (s && (s.startsWith('./') || s.startsWith('../')) && !seen.has(s)) { seen.add(s); out.push(s) } }
  const n = text.length
  let i = 0
  const last = []
  const pushToken = (t) => { last.push(t); if (last.length > 8) last.shift() }
  const REGEX_PREV = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', ';', '=>', 'return', 'typeof', 'case', 'in', 'of', 'new'])
  while (i < n) {
    const ch = text[i]
    if (ch === '/' && text[i + 1] === '/') { i += 2; while (i < n && text[i] !== '\n') i++; continue }
    if (ch === '/' && text[i + 1] === '*') { i += 2; while (i < n && !(text[i] === '*' && text[i + 1] === '/')) i++; i += 2; continue }
    if (ch === '/') {
      const prev = last[last.length - 1] ?? ''
      if (REGEX_PREV.has(prev)) {
        let j = i + 1; let inClass = false
        while (j < n) {
          const c = text[j]
          if (c === '\\') { j += 2; continue }
          if (c === '[') inClass = true
          else if (c === ']') inClass = false
          else if (c === '/' && !inClass) { j++; break }
          else if (c === '\n') break
          j++
        }
        while (j < n && /[a-z]/i.test(text[j])) j++
        pushToken('<regex>'); i = j; continue
      }
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      let j = i + 1
      let val = ''
      while (j < n) {
        const c = text[j]
        if (c === '\\' && j + 1 < n) { val += text[j + 1]; j += 2; continue }
        if (c === quote) break
        if (quote === '`' && c === '$' && text[j + 1] === '{') {
          // 模板插值：跳过到配对 }（简化：按大括号深度；模板里的代码不参与 import 提取）
          let depth = 1; j += 2
          while (j < n && depth > 0) {
            if (text[j] === '{') depth++
            else if (text[j] === '}') depth--
            j++
          }
          continue
        }
        val += c; j++
      }
      const p1 = last[last.length - 1] ?? ''
      const p2 = last[last.length - 2] ?? ''
      const isImportRef = p1 === 'from' || p1 === 'import' || (p1 === '(' && (p2 === 'import' || p2 === 'require'))
      if (isImportRef) push(val)
      pushToken('<str>')
      i = Math.min(n, j + 1)
      continue
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1
      while (j < n && /[A-Za-z0-9_$]/.test(text[j])) j++
      pushToken(text.slice(i, j)); i = j; continue
    }
    if (/\s/.test(ch)) { i++; continue }
    pushToken(ch); i++
  }
  return out
}

function normalizeRelPath(rel) {
  const norm = posix.normalize(String(rel || '').replace(/\\/g, '/'))
  if (!norm || norm === '.' || norm.startsWith('../') || norm.startsWith('/')) return null
  return norm.replace(/^\.\//, '')
}

const LOCAL_DEP_SUFFIXES = ['', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '/index.js', '/index.mjs', '/index.cjs', '/index.ts', '/index.tsx']

// TypeScript NodeNext（平台仓 daemon 等 TS 工程）：源码 .ts 但 import specifier 写 .js
// （`../hub-client.js` 实际文件是 hub-client.ts）——带 JS 系扩展名的 specifier 先查去扩展名后的
// TS 映射候选，再回退字面/补全候选。
const TS_SPECIFIER_EXT_MAP = {
  '.js': ['.ts', '.tsx', '.mts', '.cts', '.d.ts'],
  '.jsx': ['.tsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
}

/** 解析本地相对 specifier → 候选仓库相对路径集合（TS 扩展名映射优先 + 字面回退 + 扩展名/index 补全）。 */
function resolveLocalDependencyCandidates(fromFile, spec) {
  const baseDir = posix.dirname(String(fromFile || '').replace(/\\/g, '/'))
  const base = normalizeRelPath(posix.join(baseDir, String(spec || '').split(/[?#]/)[0]))
  if (!base) return null
  const candidates = []
  const seen = new Set()
  const push = (p) => {
    const n = normalizeRelPath(p)
    if (n && !seen.has(n)) { seen.add(n); candidates.push(n) }
  }
  const ext = posix.extname(base).toLowerCase()
  const tsExts = TS_SPECIFIER_EXT_MAP[ext]
  if (tsExts) {
    const stem = base.slice(0, base.length - ext.length)
    for (const e of tsExts) push(stem + e)
  }
  for (const suf of LOCAL_DEP_SUFFIXES) push(base + suf)
  return { base, candidates }
}

/**
 * own 文件本地依赖闭包（P0-6 flow done 实测：own src/flow.js 引用 baseline 后他侧新增的
 * src/flow-snapshot.js，快照缺该依赖导致全部 CLI e2e Cannot find module 被误判测试失败）。
 * 从 own 文件出发沿静态 import/require 递归解析本地模块：快照已有则跳过；缺失但 HEAD 存在
 * （baseline 后已提交新增）按 HEAD 树补入；HEAD 无但工作区存在（未跟踪在途文件）按工作区补入；
 * 仍无法解析 → 记入 unresolved（调用方 fail-closed 返回 D，不构造半成品快照）。
 */
function closeOwnLocalDependencies({ cwd, snapshotRoot, seedFiles, headRef = 'HEAD', blockedPaths = null }) {
  const headRes = safeGit(cwd, ['ls-tree', '-r', '--name-only', '-z', headRef])
  const headFiles = new Set(headRes.ok ? String(headRes.out || '').split('\0').map((x) => x.trim()).filter(Boolean) : [])
  const existsInSnapshot = (rel) => {
    try { return statSync(join(snapshotRoot, rel)).isFile() } catch { return false }
  }
  const detectSource = (rel) => {
    if (existsInSnapshot(rel)) return 'snapshot'
    // revert-own 对照：own 面文件（own 触及/声明）不得从 HEAD/工作区被补回——否则把已移除的 own 交付
    // 重新写回对照快照（closed-loop 回写让 revert-own 仍复现 own 失败 → 误判 C）
    if (blockedPaths && blockedPaths.has(rel)) return null
    if (headFiles.has(rel)) return 'head'
    try { if (statSync(join(cwd, rel)).isFile()) return 'worktree' } catch { /* 不存在 */ }
    return null
  }
  const queue = []
  const visited = new Set()
  for (const f of Array.isArray(seedFiles) ? seedFiles : []) {
    const rel = normalizeRelPath(f)
    if (!rel || !existsInSnapshot(rel) || visited.has(rel)) continue
    visited.add(rel)
    queue.push(rel)
  }
  const copied = []
  const unresolved = []
  while (queue.length > 0) {
    const file = queue.shift()
    if (!/\.(?:[cm]?js|jsx|tsx?)$/i.test(file)) continue
    let content = ''
    try { content = readFileSync(join(snapshotRoot, file), 'utf8') } catch { continue }
    for (const spec of extractLocalImportSpecifiers(content)) {
      const resolved = resolveLocalDependencyCandidates(file, spec)
      if (!resolved) { unresolved.push({ from: file, specifier: spec, reason: '路径越界或非法' }); continue }
      let found = null
      let source = null
      for (const cand of resolved.candidates) {
        const s = detectSource(cand)
        if (s) { found = cand; source = s; break }
      }
      if (!found) { unresolved.push({ from: file, specifier: spec, reason: `候选不存在（${resolved.base}*）` }); continue }
      if (source === 'snapshot') continue
      try {
        mkdirSync(dirname(join(snapshotRoot, found)), { recursive: true })
        if (source === 'head') {
          const buf = execFileSync('git', ['-c', 'core.quotepath=false', 'show', `${headRef}:${found}`], {
            cwd, maxBuffer: 64 * 1024 * 1024, timeout: 60000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
          })
          writeFileSync(join(snapshotRoot, found), buf)
        } else {
          copyFileSync(join(cwd, found), join(snapshotRoot, found))
        }
        copied.push({ path: found, from: file, specifier: spec, source })
      } catch (e) {
        unresolved.push({ from: file, specifier: spec, reason: `读取/拷贝失败：${e && e.message ? e.message : e}` })
        continue
      }
      if (!visited.has(found)) { visited.add(found); queue.push(found) }
    }
  }
  return { copied, unresolved, checked: visited.size }
}

/**
 * 构造隔离验证输入（v2「HEAD 最终态主干」语义，2026-12-30-verify-snapshot-semantics-v2）：
 *   - `files` 非空（本变更有交付面）→ 以当前 HEAD 提交树为主干（锚点 headSha 入口一次固化）：
 *     own 已提交交付 / 他侧对既有文件的修改 / 他侧新增 / 重命名 / 删除一律按 HEAD 最终态进入快照
 *     （不做先验排除——动态 import、插件/配置/资源、运行时加载等无法靠静态可达性完备判定）；
 *     未提交 own 改动以 HEAD 为基按 ownership 证据过滤叠加（无归属证据且已跟踪工作区有差异 → fail-closed D）；
 *   - `revertOwn: true` → revert-own 隔离对照：同 HEAD 锚点、own 提交触及文件按 base 版本还原（base 无则删）、
 *     不叠任何未提交 overlay（供 classifyVerifyFailure 辨别「是否本变更引入」的因果对照证据）；
 *   - `files` 为空 → 基线-only 对照树（worktree at base + 既有测试/依赖闭包）。**2026-12-31-verify-own-test-attribution-guard
 *     FR-05**：基线-only 快照不得含本变更 own 交付面——`excludeOwnFiles`（调用方 own 面）∪ own 提交（提交消息含
 *     `(changeName`，changeName 非空时自动推导）触及集从测试闭包 overlay 中排除（own 新增测试不拷入、own 修改的既有测试
 *     保持 base 版）；他侧测试仍按 HEAD 补入（时间闭包不弱化）。他侧测试 import own 新增模块时依赖闭包仍必须补入该 src
 *     （否则 unresolved 假 D），此类实际写入快照的 own 面文件经 `ownContamination` 回传供归属守卫兜底。
 *   - `acceptedGapFiles` → 已签收 / 本轮将签收的 dirty 缺口排除面（--accept-dirty-gap）：命中路径在 own 面
 *     循环最前跳过——保持 HEAD（已提交）内容，不叠加未提交、不拷贝 untracked、不触发 ambiguous fail-closed；
 *     与 `freezeDirty` 语义相反（freeze 纳入 / accept 排除）；签收时效由 patch 门 acceptedGapCovers 权威判定。
 * 依赖按真实布局供给（flat → junction；symlink-store → link-farm + 解析冒烟）；`manifestSha` 覆盖
 * snapshotMode/base/headSha/HEAD tree sha/own 快照内容/依赖闭包内容/unseparableFiles（任一变化即变）。
 * 环境/依赖/归属构造失败归 D，不静默回退盲跑。
 * @param {{ cwd:string, specBase?:string, changeName?:string|null, baselineCommit:string, files?:string[],
 *   ownership?:object|null, runtimeRoot?:string|null, failRef?:object|null, revertOwn?:boolean, freezeDirty?:boolean,
 *   acceptedGapFiles?:string[], excludeOwnFiles?:string[] }} opts
 * @returns {{ ok:true, snapshotRoot:string, cleanup:()=>void, baselineCommit:string, files:string[],
 *   skippedForeignFiles:string[], snapshotMode:string, inputManifest:object,
 *   unseparableFiles:string[], manifestSha:string, layout:string, changeName:string|null,
 *   snapshotMode:'head-main'|'baseline-only'|'revert-own', inputManifest:object,
 *   excludedOwnFiles?:string[], ownContamination?:string[] }
 *   | { ok:false, kind:'D', reasons:string[] }}
 */
export function createVerificationInput({
  cwd, specBase = null, changeName = null, baselineCommit, files = [], ownership = null,
  runtimeRoot = null, failRef = null, revertOwn = false, freezeDirty = false, acceptedGapFiles = [],
  excludeOwnFiles = [],
}) {
  const fail = (reasons) => {
    const rs = Array.isArray(reasons) ? reasons : [String(reasons)]
    if (failRef && typeof failRef === 'object') failRef.reason = rs.join('；')
    return { ok: false, kind: 'D', reasons: rs }
  }
  let snapshotRoot = null
  let registered = false
  const buildStartAt = Date.now()
  try {
    if (!baselineCommit || !/^[0-9a-f]{7,40}$/i.test(String(baselineCommit))) return fail(`基线 commit 不可用（${baselineCommit || '空'}）`)
    const revRes = safeGit(cwd, ['rev-parse', `${baselineCommit}^{commit}`])
    if (!revRes.ok) return fail(`基线 commit 解析失败：${revRes.err}`)
    const flowBase = String(revRes.out).trim()
    const rawOwnFiles = (Array.isArray(files) ? files : [])
      .map((f) => String(f).replace(/\\/g, '/'))
      .filter((f) => f && !isRuntimePath(f))
    // own 文件面按 ownership 证据过滤（2026-12-30-verify-snapshot-face-sync）：flow done 的 changedFiles 来自
    // changedFilesSinceBaseline（基线 diff ∪ 全工作区 status 脏扫），会混入并行会话未提交/untracked 文件。
    // 当 ownership 快照标明 `declared === false` 且无任何 own 证据（attribution=own / own hunk）时，视为非 own
    // 脏扫文件：剔除出 own 面（不进快照 overlay、不触发 D、不进返回 files 选测面），记 skippedForeignFiles。
    // declared 字段缺失（旧/手工夹具）或 ownership 缺失 → 保持既有判定（fail-closed D / hunk 过滤等不回归）。
    // 2026-12-30-closeout-evidence-head-drift-immunity FR-04：过滤逻辑抽为 filterOwnFaceFiles 单源——快照 own 面
    // 与 flow.js computeInputManifestSha（证据 meta 绑定面）共用同一口径。
    const ownFace = filterOwnFaceFiles(rawOwnFiles, ownership)
    const ownFiles = ownFace.files
    const skippedForeignFiles = ownFace.skippedForeignFiles
    // HEAD 锚点一次固化（其后 diff/log/show/worktree 全用该 sha，构建期间主仓 HEAD 移动不影响本快照）
    const headRes = safeGit(cwd, ['rev-parse', 'HEAD'])
    const headSha = headRes.ok ? String(headRes.out).trim() : null
    // 可信隔离基线（P0-4 返修）：共享主仓线性提交下，本变更 own 提交若建立在并行会话已提交代码之上
    // （own 提交父提交 ≠ flow 立项 baseline），以最早 own 提交的父提交为可信基线。无 own 提交时退回 flow baseline。
    const ownCommits = ownFiles.length > 0 ? collectOwnCommits(cwd, flowBase, changeName, headSha || 'HEAD') : []
    let base = flowBase
    if (ownCommits.length > 0) {
      const par = safeGit(cwd, ['rev-parse', `${ownCommits[0]}^`])
      if (par.ok && String(par.out).trim()) base = String(par.out).trim()
    }
    // 基线-only 对照的 own 排除面（2026-12-31-verify-own-test-attribution-guard FR-05）：此前 files=[] 的对照构建
    // ownTouched/ownFilesSet 恒空 → base..HEAD 中本变更 own 提交的测试文件被当作他侧测试拷入基线快照（依赖闭包再
    // 补入 own src）→ own 新增验收测试在基线同名失败 → 集合差分 added=0 → 误判 B 存量放行。排除集 = 调用方显式
    // excludeOwnFiles ∪ own 提交（提交消息含 `(changeName`）触及集（内聚兜底：调用方未传时仍按提交消息识别）。
    // 仅 baseline-only 模式使用；head-main / revert-own 已各自按 own 面处理，语义不变。
    const baselineExcludeOwn = new Set((Array.isArray(excludeOwnFiles) ? excludeOwnFiles : [])
      .map((f) => String(f).replace(/\\/g, '/')).filter((f) => f && !isRuntimePath(f)))
    if (ownFiles.length === 0 && changeName && headSha && headSha !== flowBase) {
      for (const sha of collectOwnCommits(cwd, flowBase, changeName, headSha)) {
        const d = safeGit(cwd, ['-c', 'core.quotepath=false', 'diff-tree', '--no-commit-id', '--name-only', '-r', sha])
        const touched = d.ok ? String(d.out || '').split('\n').map((x) => x.trim()).filter((x) => x && !isRuntimePath(x)) : []
        for (const f of touched) baselineExcludeOwn.add(f)
      }
    }
    const headTreeRes = headSha ? safeGit(cwd, ['rev-parse', `${headSha}^{tree}`]) : null
    const headTreeSha = headTreeRes && headTreeRes.ok ? String(headTreeRes.out).trim() : null
    const baseTreeRes = safeGit(cwd, ['rev-parse', `${base}^{tree}`])
    const baseTreeSha = baseTreeRes.ok ? String(baseTreeRes.out).trim() : null
    const useHeadMain = revertOwn !== true && ownFiles.length > 0
    const useRevertOwn = revertOwn === true && ownFiles.length > 0
    if (revertOwn === true && ownFiles.length === 0) return fail('revert-own 对照需要 own 交付面（files 非空）')
    const snapshotMode = useHeadMain ? 'head-main' : useRevertOwn ? 'revert-own' : 'baseline-only'
    if ((useHeadMain || useRevertOwn) && !headSha) return fail('HEAD commit 不可解析——无法构建 HEAD 主干快照')
    const anchorSha = (useHeadMain || useRevertOwn) ? headSha : base
    snapshotRoot = mkdtempSync(join(tmpdir(), 'sillyspec-gate-'))
    const add = safeGit(cwd, ['worktree', 'add', '--detach', '--quiet', snapshotRoot, anchorSha])
    if (!add.ok) return fail(`快照 worktree 创建失败（锚点 ${String(anchorSha).slice(0, 8)}）：${add.err}`)
    registerGateSnapshot({ runtimeRoot, snapshotRoot })
    registered = true

    // own 提交触及集（仅用于 own 面界定与 revert-own 还原；HEAD 树干里已含 own 最终态，不再逐文件物化）
    const unseparableFiles = []
    const touchedSet = new Set()
    if (useHeadMain || useRevertOwn) {
      for (const sha of ownCommits) {
        const d = safeGit(cwd, ['-c', 'core.quotepath=false', 'diff-tree', '--no-commit-id', '--name-only', '-r', sha])
        const touched = d.ok ? String(d.out || '').split('\n').map((x) => x.trim()).filter((x) => x && !isRuntimePath(x)) : []
        for (const f of touched) touchedSet.add(f)
      }
    }
    const ownFaceSet = new Set([...ownFiles, ...touchedSet])

    if (useRevertOwn) {
      // revert-own 隔离对照：own 提交触及文件按 base 版本还原（base 无该文件则删）；不叠任何未提交 overlay
      for (const f of [...touchedSet].sort()) {
        const dst = join(snapshotRoot, f)
        try {
          const inBase = safeGit(cwd, ['cat-file', '-e', `${base}:${f}`])
          if (inBase.ok) {
            const buf = execFileSync('git', ['-c', 'core.quotepath=false', 'show', `${base}:${f}`], {
              cwd, maxBuffer: 64 * 1024 * 1024, timeout: 60000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
            })
            mkdirSync(dirname(dst), { recursive: true })
            writeFileSync(dst, buf)
          } else {
            try { rmSync(dst, { force: true }) } catch { /* 删除同步失败忽略 */ }
          }
        } catch (e) {
          return fail(`revert-own 还原失败（${f}）：${e && e.message ? e.message : e}`)
        }
      }
    } else if (useHeadMain) {
      // 未提交 own 改动按 ownership 证据叠加/判定（HEAD 版为底）：
      //   有 staged/unstaged hunks → 按 own hunk 过滤叠加（他侧 hunk 剔除，混合/失配 unseparable 保持 HEAD）
      //   无 hunks 但文件级 attribution=own（含降级大文件）→ 整文件按工作区口径
      //   文件级 attribution=foreign → 不叠加（他侧未提交）
      //   无归属证据（ownership 缺失/无条目/ambiguous）：own 提交已触及 → 保持 HEAD；
      //     声明面 untracked 新文件 → 拷贝；已跟踪且工作区与 HEAD 有差异 → fail-closed D（禁止静默带入无法归属的改动）
      const ownershipEntry = (f) => {
        if (!ownership || !Array.isArray(ownership.files)) return null
        return ownership.files.find((x) => x && String(x.path).replace(/\\/g, '/') === f) || null
      }
      // 已签收 / 本轮将签收的 dirty 缺口排除面（--accept-dirty-gap）：明确不进交付与验证的未提交内容——
      // 循环最前命中即跳过（保持 HEAD 已提交内容；不叠加未提交、不拷贝 untracked、不触发 ambiguous D）。
      // 与 --freeze-dirty 语义相反（freeze 纳入 / accept 排除）；签收时效（内容再改是否仍覆盖）由 patch 门
      // acceptedGapCovers 三元锚点覆盖权威判定，本处不越权。
      const acceptedGapSet = new Set((Array.isArray(acceptedGapFiles) ? acceptedGapFiles : [])
        .map((x) => normalizeRelPath(x)).filter(Boolean))
      for (const f of [...ownFaceSet].sort()) {
        if (acceptedGapSet.has(f)) continue
        const fe = ownershipEntry(f)
        const hunks = fe && Array.isArray(fe.hunks) ? fe.hunks : []
        const hasWorktreeHunks = hunks.some((h) => h && (h.side === 'staged' || h.side === 'unstaged'))
        const feAttr = fe && typeof fe.attribution === 'string' ? fe.attribution : null
        const workAbs = join(cwd, f)
        const snapAbs = join(snapshotRoot, f)
        const wExists = existsSync(workAbs)
        const sExists = existsSync(snapAbs)
        if (!sExists) {
          // HEAD 无该路径（untracked 新文件）：无 HEAD 基线可比、hunk 过滤不适用；声明面且无 foreign 证据 → 拷贝。
          // 真实 ownership 对 untracked 文件固定产出 side:'unstaged' hunk，必须先走此分支（否则被 hunk 分支吞掉漏拷贝）。
          // 拷贝门槛（2026-12-30-verify-snapshot-face-sync）：ownership 提供时仅 own 证据（declared/own 归属/own hunk）
          // 允许拷贝；declared===false 且无 own 证据的他侧 untracked 文件禁止拷入（已在 ownFiles 过滤层剔除，此处兜底）。
          if (ownership && fe && fe.declared === false) {
            const ownEv = fe.attribution === 'own'
              || hunks.some((h) => h && (h.attribution === 'own' || (Array.isArray(h.anchorOwnership) && h.anchorOwnership.includes('own'))))
            if (!ownEv) continue
          }
          if (feAttr === 'foreign') continue
          if (wExists) {
            try { mkdirSync(dirname(snapAbs), { recursive: true }); copyFileSync(workAbs, snapAbs) }
            catch { unseparableFiles.push(f) }
          }
          continue
        }
        if (hasWorktreeHunks) {
          const r = overlayUncommittedOwnChanges({ cwd, snapshotRoot, file: f, ownership, headRef: headSha, treatAmbiguousAsOwn: freezeDirty === true })
          if (r && r.ambiguous) return fail(`无法判定工作区改动的归属（ownership hunks ambiguous）：${f}`)
          if (r && r.unseparable) unseparableFiles.push(f)
          continue
        }
        if (feAttr === 'foreign') continue
        if (feAttr === 'own') {
          try {
            if (wExists) { mkdirSync(dirname(snapAbs), { recursive: true }); copyFileSync(workAbs, snapAbs) }
            else rmSync(snapAbs, { force: true })
          } catch { unseparableFiles.push(f) }
          continue
        }
        if (touchedSet.has(f)) continue // own 提交已触及且无 ownership 证据 → 保持 HEAD（不读工作区）
        if (wExists && fileContentEquals(workAbs, snapAbs)) continue
        return fail(`无法判定工作区改动的归属（ownership 缺失/无条目/ambiguous）：${f}`)
      }
    }

    // 时间闭包（测试闭包名单）：base..HEAD 中非 own 的测试文件。HEAD 主干已含其内容（copy=false 仅列名单
    // 供依赖闭包作种子）；基线-only 对照维持旧 copy 语义，但排除 own 面（FR-05：own 测试不拷入、own 修改的既有测试保持 base 版）。
    let foreignTestFiles = []
    try {
      if (headSha && headSha !== base) {
        foreignTestFiles = overlayHeadForeignClosure({
          cwd, snapshotRoot, base, headSha, ownTouched: touchedSet, ownFilesSet: new Set(ownFiles),
          excludeSet: (useHeadMain || useRevertOwn) ? null : baselineExcludeOwn,
          copy: !(useHeadMain || useRevertOwn),
        })
      }
    } catch { /* fail-soft：闭包失败不中断（隔离输入仍按 own 面判定） */ }

    // own 文件本地依赖闭包（P0-6 返修）：补齐 own 可达的缺失本地模块（按 HEAD 锚点/工作区），
    // 无法解析 → fail-closed 返回 D（不以 module not found 在测试里崩成假 A/F）；补入的 foreign
    // 测试作为种子递归补齐其导入依赖。
    const seedFiles = [...new Set([...ownFiles, ...touchedSet, ...foreignTestFiles])]
    const depClosure = closeOwnLocalDependencies({
      cwd, snapshotRoot, seedFiles, headRef: headSha || 'HEAD',
      blockedPaths: useRevertOwn ? ownFaceSet : null,
    })
    if (depClosure.unresolved.length > 0) {
      const sample = depClosure.unresolved.slice(0, 5).map((u) => `${u.from} → ${u.specifier}（${u.reason}）`)
      return fail([`own 文件本地依赖无法解析（${depClosure.unresolved.length} 项）：${sample.join('；')}`])
    }
    // 基线-only 对照：依赖闭包实际写入快照的 own 面文件（他侧测试 import own 新增模块的合法闭包）——
    // 回传供 classifyVerifyFailure own 面守卫兜底（对照快照混入 own 测试且签名不可定位 → F）；head-main/revert-own 恒空。
    const ownContamination = (useHeadMain || useRevertOwn)
      ? []
      : [...new Set(depClosure.copied.map((c) => c.path).filter((p) => baselineExcludeOwn.has(p)))].sort()

    // 依赖供给 + 解析冒烟（真实布局）
    const layout = detectDependencyLayout(cwd)
    if (layout.kind === 'unreadable') return fail('依赖目录不可读（环境目录存在但无法扫描）')
    const linkFarmCacheStats = { hits: 0, misses: 0 }
    if (layout.kind !== 'none') {
      const mat = materializeEnvironmentDirs({ cwd, snapshotRoot, layout, runtimeRoot, cacheStats: linkFarmCacheStats })
      if (mat.failures.length > 0) return fail([`依赖目录链接失败 ${mat.failures.length} 项：${mat.failures.slice(0, 3).join('；')}`])
    }
    // 依赖解析冒烟：即使未发现环境目录也执行（package.json 声明了依赖但依赖缺失 = 环境异常 D）
    const probe = probeNodeDependencies({ cwd, snapshotRoot })
    if (!probe.ok) return fail([probe.reason || '依赖解析冒烟失败'])

    // 钉定缓存 + gate_snapshot.copy/commands（复用既有机制，fail-soft）
    try {
      for (const link of resolvePinnedCacheLinks({ cwd })) {
        if (!existsSync(link.srcAbs)) continue
        try {
          const dst = join(snapshotRoot, link.rel)
          mkdirSync(dirname(dst), { recursive: true })
          symlinkSync(link.srcAbs, dst, 'junction')
        } catch { /* fail-soft 同既有 */ }
      }
    } catch { /* fail-soft */ }
    try { applyGateSnapshotCopy(cwd, snapshotRoot) } catch { /* fail-soft */ }
    try {
      const cfgPath = join(cwd, '.sillyspec', 'local.yaml')
      if (existsSync(cfgPath)) {
        const cmds = parseGateSnapshotCommands(readFileSync(cfgPath, 'utf8'))
        if (cmds.length > 0) runGateSnapshotCommands(snapshotRoot, cmds)
      }
    } catch { /* fail-soft */ }

    // local.yaml + 变更文档
    try {
      const ly = join(cwd, '.sillyspec', 'local.yaml')
      if (existsSync(ly)) {
        mkdirSync(join(snapshotRoot, '.sillyspec'), { recursive: true })
        copyFileSync(ly, join(snapshotRoot, '.sillyspec', 'local.yaml'))
      }
    } catch { /* 文档复制失败不连坐 */ }
    try {
      if (specBase && changeName) {
        const changeDir = join(specBase, 'changes', changeName)
        if (existsSync(changeDir)) copyDirRecursive(changeDir, join(snapshotRoot, '.sillyspec', 'changes', changeName))
      }
    } catch { /* 同上 */ }

    // 输入摘要（manifestSha）覆盖全部实际验证输入分量：snapshotMode / 可信基线 base / headSha 与
    // HEAD tree sha（实际参与验证的 HEAD 文件内容 O(1) 摘要）/ own 面快照内容 / 依赖闭包写入内容 /
    // unseparableFiles / changeName——任一成分变化 → manifestSha 变化（证据失效契约）。
    const manifestFiles = []
    for (const p of [...ownFaceSet].sort()) {
      let digest = '<absent>'
      try {
        const abs = join(snapshotRoot, p)
        if (statSync(abs).isFile()) digest = sha256(readFileSync(abs))
      } catch { /* 不可读按 absent */ }
      manifestFiles.push({ path: p, sha256: digest })
    }
    const closureEntries = []
    for (const c of depClosure.copied) {
      try { closureEntries.push({ path: c.path, sha256: sha256(readFileSync(join(snapshotRoot, c.path))) }) }
      catch { closureEntries.push({ path: c.path, sha256: '<absent>' }) }
    }
    closureEntries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    const inputManifest = {
      v: 2,
      snapshotMode,
      changeName: changeName || null,
      base,
      headSha: headSha || null,
      headTreeSha: headTreeSha || null,
      baseTreeSha: baseTreeSha || null,
      unseparableFiles: [...unseparableFiles].sort(),
      files: manifestFiles,
      closure: closureEntries,
    }
    const manifestSha = sha256(JSON.stringify(inputManifest))
    const cleanup = () => {
      try {
        const { dirRemoved, worktreeCleaned } = cleanupSnapshot({ snapshotRoot, cwd })
        if (dirRemoved && worktreeCleaned) unregisterGateSnapshot({ runtimeRoot, snapshotRoot })
      } catch { /* 清理失败留账本待回收 */ }
    }
    return {
      ok: true, snapshotRoot, cleanup, baselineCommit: base, files: ownFiles,
      skippedForeignFiles: [...skippedForeignFiles].sort(),
      unseparableFiles, manifestSha, snapshotMode, inputManifest, layout: layout.kind, changeName,
      excludedOwnFiles: [...baselineExcludeOwn].sort(), ownContamination,
      overlaid: ownFiles.length, sourceRoot: null, carriedFiles: [], carried: 0,
      dependencyClosure: { copied: depClosure.copied.map((x) => x.path), checked: depClosure.checked },
      linkFarmCache: linkFarmCacheStats,
      buildMs: Date.now() - buildStartAt,
    }
  } catch (e) {
    if (snapshotRoot && existsSync(snapshotRoot)) {
      try { cleanupSnapshot({ snapshotRoot, cwd }) } catch { /* 忽略 */ }
      try { rmSync(snapshotRoot, { recursive: true, force: true }) } catch { /* 忽略 */ }
      if (registered) { try { unregisterGateSnapshot({ runtimeRoot, snapshotRoot }) } catch { /* 忽略 */ } }
    }
    return fail(`验证输入快照异常：${e && e.message ? e.message : e}`)
  }
}

/**
 * own 文件面过滤（2026-12-30-verify-snapshot-face-sync 口径抽出；2026-12-30-closeout-evidence-head-drift-immunity
 * FR-04 单源化）。两种模式：
 *   - mode='snapshot'（缺省，快照 own 叠加面）：ownership 快照标明 `declared === false` 且无任何 own 证据
 *     （attribution=own / own hunk）的文件视为非 own 脏扫文件剔除（并行会话未提交/untracked/他侧提交文件），
 *     其余保留。无条目 / declared 字段缺失（旧/手工夹具）/ ownership 缺失 / files 非数组 → 保持全量（fail-closed 不回归）。
 *   - mode='evidence'（证据 meta 绑定面，inputManifestSha 文件面）：只剔「明确他侧」——attribution=foreign 且无
 *     own hunk，或文件级 claimedBy=other（他会话 claim 命中）且无 own hunk；ambiguous / 无 claim / 无条目一律
 *     保留参与（宁多失效不漏失效：dirty own 文件未经 claim 追踪时内容变化仍必使证据失效）。
 * @param {string[]} files POSIX 归一路径列表
 * @param {object|null} ownership ChangeOwnership 快照（files: [{path, declared, attribution, claimedBy, hunks}]）
 * @param {{ mode?: 'snapshot'|'evidence' }} opts
 * @returns {{ files: string[], skippedForeignFiles: string[] }}
 */
export function filterOwnFaceFiles(files = [], ownership = null, { mode = 'snapshot' } = {}) {
  const list = (Array.isArray(files) ? files : []).map((f) => String(f).replace(/\\/g, '/')).filter(Boolean)
  if (!ownership || !Array.isArray(ownership.files) || list.length === 0) return { files: list, skippedForeignFiles: [] }
  const hasOwnHunk = (fe) => (Array.isArray(fe && fe.hunks) ? fe.hunks : [])
    .some((h) => h && (h.attribution === 'own' || (Array.isArray(h.anchorOwnership) && h.anchorOwnership.includes('own'))))
  const snapshotEvidence = (fe) => {
    if (!fe) return null // 无条目 → 保持既有判定
    if (fe.declared !== false) return true // declared=true 或字段缺失 → 保持既有判定
    if (fe.attribution === 'own') return true
    return hasOwnHunk(fe)
  }
  const evidenceMode = (fe) => {
    if (!fe) return true // 无条目 → 保留参与（fail-closed）
    if (hasOwnHunk(fe)) return true
    if (fe.attribution === 'foreign') return false
    if (fe.claimedBy === 'other') return false
    if (Array.isArray(fe.competingDeclarers) && fe.competingDeclarers.length > 0) return false // 他侧变更 design 清单声明
    return true
  }
  const keep = mode === 'evidence' ? evidenceMode : snapshotEvidence
  const kept = []
  const skipped = []
  for (const f of list) {
    const fe = ownership.files.find((x) => x && String(x.path).replace(/\\/g, '/') === f) || null
    if (keep(fe) === false) skipped.push(f)
    else kept.push(f)
  }
  return { files: kept, skippedForeignFiles: skipped }
}

/**
 * 验证输入指纹（FR-03）：实际参与验证的 own 面内容 + 基线 + 选择摘要（隔离模式）；
 * includeGitState=true 时附加 HEAD/status（主仓回退模式）。
 * @returns {{ baselineCommit:string|null, ownContentSha:string, selectionSha:string,
 *   head?:string|null, statusSha?:string|null, composite:string }}
 */
export function computeVerificationFingerprint({ cwd, files = [], baselineCommit = null, selection = null, includeGitState = false } = {}) {
  const sorted = [...new Set((Array.isArray(files) ? files : []).map((f) => String(f).replace(/\\/g, '/')))].sort()
  const parts = []
  for (const f of sorted) {
    let digest = '<absent>'
    try {
      const abs = join(cwd, f)
      if (existsSync(abs)) digest = sha256(readFileSync(abs))
    } catch { /* 不可读按不存在 */ }
    parts.push(`${f}:${digest}`)
  }
  const ownContentSha = sha256(parts.join('\n'))
  const selectionSha = sha256(JSON.stringify(selection ?? null))
  const out = { baselineCommit: baselineCommit || null, ownContentSha, selectionSha }
  if (includeGitState) {
    try {
      const headRes = safeGit(cwd, ['rev-parse', 'HEAD'])
      out.head = headRes.ok ? String(headRes.out).trim() : null
      const stRes = safeGit(cwd, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { timeout: 30000 })
      out.statusSha = stRes.ok ? sha256(String(stRes.out)) : null
    } catch { out.head = null; out.statusSha = null }
  }
  const composite = sha256([
    out.baselineCommit || '', ownContentSha, selectionSha,
    includeGitState ? (out.head || '') : '', includeGitState ? (out.statusSha || '') : '',
  ].join('|'))
  return { ...out, composite }
}

/** 比对前后指纹，返回漂移判定与变化分量（用于 E 类归属）。 */
export function compareVerificationFingerprints(before, after) {
  const a = before || {}
  const b = after || {}
  const changed = []
  if ((a.baselineCommit || null) !== (b.baselineCommit || null)) changed.push('baselineCommit')
  if (a.ownContentSha !== b.ownContentSha) changed.push('本变更文件内容')
  if (a.selectionSha !== b.selectionSha) changed.push('验证选择')
  if ('head' in a || 'head' in b) { if ((a.head || null) !== (b.head || null)) changed.push('HEAD') }
  if ('statusSha' in a || 'statusSha' in b) { if ((a.statusSha || null) !== (b.statusSha || null)) changed.push('工作区状态') }
  return { drifted: changed.length > 0 || (a.composite && b.composite && a.composite !== b.composite), changed }
}

/** 在给定 cwd 执行对照命令（单一 shell 命令），返回结构化输出供失败签名提取。 */
export function runControlCommand({ command, cwd, timeoutMs = 600000 } = {}) {
  if (!command || typeof command !== 'string') return { status: 'unavailable', exitCode: null, output: '', reason: '对照命令为空' }
  try {
    const r = spawnSync(command, [], {
      cwd, shell: true, encoding: 'utf8', timeout: timeoutMs, windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024,
    })
    const output = `${r.stdout || ''}\n${r.stderr || ''}`
    if (r.error && /ETIMEDOUT|timeout/i.test(String(r.error.message || r.error))) {
      return { status: 'unavailable', exitCode: null, output, reason: '对照命令超时' }
    }
    const code = typeof r.status === 'number' ? r.status : (r.error ? null : 1)
    if (code === null) return { status: 'unavailable', exitCode: null, output, reason: String(r.error && r.error.message || '对照命令异常') }
    return { status: code === 0 ? 'passed' : 'failed', exitCode: code, output }
  } catch (e) {
    return { status: 'unavailable', exitCode: null, output: '', reason: String(e && e.message || e) }
  }
}

export default {
  detectDependencyLayout,
  createVerificationInput,
  filterOwnFaceFiles,
  computeVerificationFingerprint,
  compareVerificationFingerprints,
  runControlCommand,
}
