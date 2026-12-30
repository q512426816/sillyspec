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
  copyFileSync, unlinkSync, rmSync, symlinkSync, realpathSync, statSync, writeFileSync,
} from 'node:fs'
import { join, dirname, basename, posix } from 'node:path'
import { tmpdir } from 'node:os'
import {
  discoverEnvDirs, cleanupSnapshot, applyGateSnapshotCopy,
  parseGateSnapshotCommands, runGateSnapshotCommands, resolvePinnedCacheLinks,
} from './gate-snapshot.js'
import { registerGateSnapshot, unregisterGateSnapshot } from './gate-snapshot-ledger.js'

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

/** 依赖供给：flat/venv → 整体 junction；symlink-store → link-farm（实体目录 + 逐项指向 realpath）。 */
function materializeEnvironmentDirs({ cwd, snapshotRoot, layout }) {
  const failures = []
  let linked = 0
  for (const d of layout.envDirs) {
    const src = join(cwd, d.rel)
    const dst = join(snapshotRoot, d.rel)
    try {
      if (!existsSync(src)) continue
      mkdirSync(dirname(dst), { recursive: true })
      if (d.kind === 'symlink-store') {
        mkdirSync(dst, { recursive: true })
        for (const name of readdirSync(src)) {
          const s = join(src, name)
          const t = join(dst, name)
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
            failures.push(`${d.rel}/${name}: ${e && e.message ? e.message : e}`)
          }
        }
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

function overlayOwnFileWithBaseline({ cwd, snapshotRoot, file, ownership, baselineCommit }) {
  const existsSrc = existsSync(join(cwd, file))
  const dstAbs = join(snapshotRoot, file)
  if (!existsSrc) {
    if (existsSync(dstAbs)) { try { unlinkSync(dstAbs) } catch { /* 忽略 */ } }
    return { mode: 'delete' }
  }
  const fe = ownership && Array.isArray(ownership.files) ? ownership.files.find((x) => x && x.path === file) : null
  const hunks = fe && Array.isArray(fe.hunks) ? fe.hunks : []
  if (!fe || hunks.length === 0) {
    try { mkdirSync(dirname(dstAbs), { recursive: true }); copyFileSync(join(cwd, file), dstAbs); return { mode: 'copy' } }
    catch (e) { return { mode: 'baseline', unseparable: true, reason: `拷贝失败：${e && e.message ? e.message : e}` } }
  }
  const ownHashes = new Set()
  const dropHashes = new Set()
  const mixedHashes = new Set()
  for (const h of hunks) {
    if (!h || !h.patchHash) continue
    const ao = Array.isArray(h.anchorOwnership) ? h.anchorOwnership : []
    const hasOwn = h.attribution === 'own' || ao.includes('own')
    const hasNonOwn = h.attribution === 'foreign' || h.attribution === 'ambiguous'
      || ao.some((o) => o !== 'own')
    if (hasOwn && !hasNonOwn) ownHashes.add(h.patchHash)
    else if (!hasOwn) dropHashes.add(h.patchHash)
    else mixedHashes.add(h.patchHash)
  }
  const foreignish = dropHashes.size > 0 || mixedHashes.size > 0
  if (!foreignish) {
    try { mkdirSync(dirname(dstAbs), { recursive: true }); copyFileSync(join(cwd, file), dstAbs); return { mode: 'copy' } }
    catch (e) { return { mode: 'baseline', unseparable: true, reason: `拷贝失败：${e && e.message ? e.message : e}` } }
  }
  // 混合：对「基线 → 工作区最终态」做 -U0 切 hunk，只保留 own 块
  const diffRes = safeGit(cwd, ['-c', 'core.quotepath=false', 'diff', '-U0', '--no-color', '--no-renames', '--no-ext-diff', baselineCommit, '--', file])
  if (!diffRes.ok) return { mode: 'baseline', unseparable: true, reason: `工作区 diff 失败：${diffRes.err}` }
  const diffText = diffRes.out
  if (!diffText || !diffText.trim()) return { mode: 'copy' } // 最终内容与基线一致（如他侧 hunk 已被还原）→ 直接拷同内容
  if (/\bBinary files\b/.test(diffText)) return { mode: 'baseline', unseparable: true, reason: '二进制文件无法按 hunk 切分' }
  const { header, blocks } = splitDiffBlocks(diffText)
  if (blocks.length === 0) return { mode: 'baseline', unseparable: true, reason: 'diff 无 hunk 块' }
  const keep = []
  let unseparable = null
  for (const blk of blocks) {
    const h = hunkPatchHash(blk)
    if (mixedHashes.has(h)) { unseparable = '存在 own 与他侧混合 hunk（无法按行再切分）'; break }
    if (ownHashes.has(h)) { keep.push(blk); continue }
    if (dropHashes.has(h)) continue
    unseparable = 'hunk 与归属快照对不上（基线或内容已漂移）'
    break
  }
  if (unseparable) return { mode: 'baseline', unseparable: true, reason: unseparable }
  if (keep.length === 0) return { mode: 'baseline' } // 该文件最终 diff 全是他侧 hunk（本变更 own 变更已被覆盖）→ 基线版
  if (keep.length === blocks.length) {
    try { mkdirSync(dirname(dstAbs), { recursive: true }); copyFileSync(join(cwd, file), dstAbs); return { mode: 'copy' } }
    catch (e) { return { mode: 'baseline', unseparable: true, reason: `拷贝失败：${e && e.message ? e.message : e}` } }
  }
  const patchText = [...header, ...keep.flat()].join('\n') + '\n'
  const apply = spawnSync('git', ['apply', '--unidiff-zero', '--whitespace=nowarn', '-'], {
    cwd: snapshotRoot, input: patchText, encoding: 'utf8', timeout: 30000, windowsHide: true,
  })
  if (apply.status !== 0) {
    return { mode: 'baseline', unseparable: true, reason: `own hunk 补丁 apply 失败：${String(apply.stderr || '').slice(0, 200)}` }
  }
  return { mode: 'patch' }
}

/** 本变更 own 提交（提交消息含 `(changeName` 前缀）：用于确定可信隔离基线。 */
function collectOwnCommits(cwd, baselineCommit, changeName) {
  if (!changeName) return []
  const r = safeGit(cwd, ['log', '--reverse', '--format=%H%x09%s', `${baselineCommit}..HEAD`])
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
function overlayUncommittedOwnChanges({ cwd, snapshotRoot, file, ownership }) {
  const fe = ownership && Array.isArray(ownership.files) ? ownership.files.find((x) => x && x.path === file) : null
  if (!fe || !Array.isArray(fe.hunks) || fe.hunks.length === 0) return { mode: 'none' }
  const ownHashes = new Set()
  const dropHashes = new Set()
  const mixedHashes = new Set()
  for (const h of fe.hunks) {
    if (!h || !h.patchHash) continue
    if (h.side !== 'staged' && h.side !== 'unstaged') continue
    const ao = Array.isArray(h.anchorOwnership) ? h.anchorOwnership : []
    const hasOwn = h.attribution === 'own' || ao.includes('own')
    const hasNonOwn = h.attribution === 'foreign' || h.attribution === 'ambiguous' || ao.some((o) => o !== 'own')
    if (hasOwn && !hasNonOwn) ownHashes.add(h.patchHash)
    else if (!hasOwn) dropHashes.add(h.patchHash)
    else mixedHashes.add(h.patchHash)
  }
  if (ownHashes.size === 0 && mixedHashes.size === 0) return { mode: 'none' }
  const d = safeGit(cwd, ['-c', 'core.quotepath=false', 'diff', '-U0', '--no-color', '--no-ext-diff', 'HEAD', '--', file])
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
function overlayHeadForeignClosure({ cwd, snapshotRoot, base, headSha, ownTouched, ownFilesSet }) {
  const skipRuntime = (p) => p.startsWith('.sillyspec/.runtime/') || p.startsWith('.sillyspec/quicklog/')
    || p === '.sillyspec/local.yaml' || p === '.sillyspec/.sillyspec-platform.json'
  const isTestLike = (p) => /(^|\/)(?:test|tests|__tests__)\//.test(p) || /\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(p)
  const r = safeGit(cwd, ['-c', 'core.quotepath=false', 'diff', '--name-only', '-z', base, headSha])
  if (!r.ok) return []
  const paths = String(r.out || '').split('\0').map((x) => x.trim()).filter(Boolean)
  const copied = []
  for (const p of paths) {
    if (skipRuntime(p) || ownTouched.has(p) || ownFilesSet.has(p) || !isTestLike(p)) continue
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
function closeOwnLocalDependencies({ cwd, snapshotRoot, seedFiles }) {
  const headRes = safeGit(cwd, ['ls-tree', '-r', '--name-only', '-z', 'HEAD'])
  const headFiles = new Set(headRes.ok ? String(headRes.out || '').split('\0').map((x) => x.trim()).filter(Boolean) : [])
  const existsInSnapshot = (rel) => {
    try { return statSync(join(snapshotRoot, rel)).isFile() } catch { return false }
  }
  const detectSource = (rel) => {
    if (existsInSnapshot(rel)) return 'snapshot'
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
          const buf = execFileSync('git', ['-c', 'core.quotepath=false', 'show', `HEAD:${found}`], {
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
 * 构造隔离验证输入：基线 commit worktree + 本变更 own 交付 overlay + 依赖供给 + 变更文档。
 * @param {{ cwd:string, specBase?:string, changeName?:string|null, baselineCommit:string, files?:string[],
 *   ownership?:object|null, runtimeRoot?:string|null, failRef?:object|null }} opts
 * @returns {{ ok:true, snapshotRoot:string, cleanup:()=>void, baselineCommit:string, files:string[],
 *   unseparableFiles:string[], manifestSha:string, layout:string, changeName:string|null }
 *   | { ok:false, kind:'D', reasons:string[] }}
 */
export function createVerificationInput({
  cwd, specBase = null, changeName = null, baselineCommit, files = [], ownership = null,
  runtimeRoot = null, failRef = null,
}) {
  const fail = (reasons) => {
    const rs = Array.isArray(reasons) ? reasons : [String(reasons)]
    if (failRef && typeof failRef === 'object') failRef.reason = rs.join('；')
    return { ok: false, kind: 'D', reasons: rs }
  }
  let snapshotRoot = null
  let registered = false
  try {
    if (!baselineCommit || !/^[0-9a-f]{7,40}$/i.test(String(baselineCommit))) return fail(`基线 commit 不可用（${baselineCommit || '空'}）`)
    const revRes = safeGit(cwd, ['rev-parse', `${baselineCommit}^{commit}`])
    if (!revRes.ok) return fail(`基线 commit 解析失败：${revRes.err}`)
    const flowBase = String(revRes.out).trim()
    const ownFiles = (Array.isArray(files) ? files : [])
      .map((f) => String(f).replace(/\\/g, '/'))
      .filter((f) => f && !f.startsWith('.sillyspec/.runtime/') && !f.startsWith('.sillyspec/quicklog/')
        && f !== '.sillyspec/local.yaml' && f !== '.sillyspec/.sillyspec-platform.json')
    // 可信隔离基线（P0-4 返修）：共享主仓线性提交下，本变更 own 提交若建立在并行会话已提交代码之上
    // （own 提交父提交 ≠ flow 立项 baseline），以最早 own 提交的父提交为可信基线 + own 提交补丁构造
    // 验证输入——否则把 own hunk 硬套到旧 baseline 会缺失依赖代码（半成品输入→假 A）。无 own 提交时
    // 退回 flow baseline + 工作区 own hunk overlay。
    const ownCommits = ownFiles.length > 0 ? collectOwnCommits(cwd, flowBase, changeName) : []
    let base = flowBase
    if (ownCommits.length > 0) {
      const par = safeGit(cwd, ['rev-parse', `${ownCommits[0]}^`])
      if (par.ok && String(par.out).trim()) base = String(par.out).trim()
    }
    snapshotRoot = mkdtempSync(join(tmpdir(), 'sillyspec-gate-'))
    const add = safeGit(cwd, ['worktree', 'add', '--detach', '--quiet', snapshotRoot, base])
    if (!add.ok) return fail(`基线 worktree 创建失败：${add.err}`)
    registerGateSnapshot({ runtimeRoot, snapshotRoot })
    registered = true

    // 本变更 own 交付进入快照（跳过运行时面）
    const unseparableFiles = []
    const touchedSet = new Set()
    if (ownCommits.length > 0) {
      // own 提交最终态重建（P0-4 返修：共享 main 交错提交下 own 提交的 diff 上下文可能依赖中间他侧
      // 提交，逐提交 git apply 到快照必冲突被误归 D）：按文件记录最后一次触及它的 own 提交 sha，
      // 直接 git show <sha>:<path> 物化该文件在 own 最终提交树中的完整版本（删除则从快照移除）；
      // 不依赖逐提交 patch 上下文，也不把整棵树 reset 到某 own 提交（避免带入他侧提交内容）。
      const lastOwnShaByFile = new Map()
      for (const sha of ownCommits) {
        const d = safeGit(cwd, ['-c', 'core.quotepath=false', 'diff-tree', '--no-commit-id', '--name-only', '-r', sha])
        // own 提交触及的文件全部进入快照（不以调用方 files 面再收窄——声明面遗漏/他侧竞争
        // 声明不得让 own 提交的真实交付在隔离验证中丢失；运行时面跳过）
        const touched = d.ok ? String(d.out || '').split('\n').map((x) => x.trim()).filter((x) => x
          && !x.startsWith('.sillyspec/.runtime/') && !x.startsWith('.sillyspec/quicklog/')
          && x !== '.sillyspec/local.yaml' && x !== '.sillyspec/.sillyspec-platform.json') : []
        if (touched.length === 0) continue
        for (const f of touched) { touchedSet.add(f); lastOwnShaByFile.set(f, sha) }
      }
      for (const [f, sha] of lastOwnShaByFile) {
        const dst = join(snapshotRoot, f)
        try {
          const inCommit = safeGit(cwd, ['cat-file', '-e', `${sha}:${f}`])
          if (inCommit.ok) {
            const buf = execFileSync('git', ['-c', 'core.quotepath=false', 'show', `${sha}:${f}`], {
              cwd, maxBuffer: 64 * 1024 * 1024, timeout: 60000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
            })
            mkdirSync(dirname(dst), { recursive: true })
            writeFileSync(dst, buf)
          } else {
            try { rmSync(dst, { force: true }) } catch { /* 删除同步失败忽略 */ }
          }
        } catch (e) {
          return fail(`own 提交最终态物化失败（${sha.slice(0, 8)}:${f}）：${e && e.message ? e.message : e}`)
        }
      }
      // 未提交 own 面（FR-01 已提交 + 未提交）：own hunk 过滤后应用进快照；未由 own 提交触及的
      // own 声明文件（新增未跟踪 own 文件）按 own 归属拷贝；他侧未提交 hunk 不进入快照。
      for (const f of ownFiles) {
        if (touchedSet.has(f)) {
          const r = overlayUncommittedOwnChanges({ cwd, snapshotRoot, file: f, ownership })
          if (r && r.unseparable) unseparableFiles.push(f)
        } else {
          const fe = ownership && Array.isArray(ownership.files) ? ownership.files.find((x) => x && x.path === f) : null
          const foreignDeclared = fe && (fe.attribution === 'foreign'
            || (Array.isArray(fe.hunks) && fe.hunks.some((h) => h && h.attribution === 'foreign' && !(Array.isArray(h.anchorOwnership) && h.anchorOwnership.includes('own')))))
          if (foreignDeclared) continue
          if (existsSync(join(cwd, f))) {
            try {
              mkdirSync(dirname(join(snapshotRoot, f)), { recursive: true })
              copyFileSync(join(cwd, f), join(snapshotRoot, f))
            } catch { unseparableFiles.push(f) }
          }
        }
      }
    } else {
      for (const f of ownFiles) {
        const r = overlayOwnFileWithBaseline({ cwd, snapshotRoot, file: f, ownership, baselineCommit: base })
        if (r && r.unseparable) unseparableFiles.push(f)
      }
    }
    // 时间闭包（收窄为测试闭包）：把 own 提交之后 foreign 补录的测试文件按 HEAD 树补入快照，
    // 避免 foreign 中途提交的半成品造成假 A；其导入的缺失源码由下列依赖闭包按需补入。
    let foreignTestFiles = []
    try {
      const headRes = safeGit(cwd, ['rev-parse', 'HEAD'])
      const headSha = headRes.ok ? String(headRes.out).trim() : ''
      if (headSha && headSha !== base) {
        foreignTestFiles = overlayHeadForeignClosure({ cwd, snapshotRoot, base, headSha, ownTouched: touchedSet, ownFilesSet: new Set(ownFiles) })
      }
    } catch { /* fail-soft：闭包失败不中断（隔离输入仍按 own 面判定） */ }

    // own 文件本地依赖闭包（P0-6 返修）：补齐 own 可达的 baseline 后新增本地模块（HEAD/工作区），
    // 无法解析 → fail-closed 返回 D（不以 module not found 在测试里崩成假 A/F）；补入的 foreign
    // 测试作为种子递归补齐其导入依赖。
    const seedFiles = [...new Set([...ownFiles, ...touchedSet, ...foreignTestFiles])]
    const depClosure = closeOwnLocalDependencies({ cwd, snapshotRoot, seedFiles })
    if (depClosure.unresolved.length > 0) {
      const sample = depClosure.unresolved.slice(0, 5).map((u) => `${u.from} → ${u.specifier}（${u.reason}）`)
      return fail([`own 文件本地依赖无法解析（${depClosure.unresolved.length} 项）：${sample.join('；')}`])
    }

    // 依赖供给 + 解析冒烟（真实布局）
    const layout = detectDependencyLayout(cwd)
    if (layout.kind === 'unreadable') return fail('依赖目录不可读（环境目录存在但无法扫描）')
    if (layout.kind !== 'none') {
      const mat = materializeEnvironmentDirs({ cwd, snapshotRoot, layout })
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

    // 清单/指纹按隔离快照内容计算（快照=实际验证输入；共享主仓工作区其后被并行会话改动不影响本输入）
    const fp = computeVerificationFingerprint({ cwd: snapshotRoot, files: ownFiles, baselineCommit: base, selection: { changeName, unseparableFiles: [...unseparableFiles].sort() } })
    const cleanup = () => {
      try {
        const { dirRemoved, worktreeCleaned } = cleanupSnapshot({ snapshotRoot, cwd })
        if (dirRemoved && worktreeCleaned) unregisterGateSnapshot({ runtimeRoot, snapshotRoot })
      } catch { /* 清理失败留账本待回收 */ }
    }
    return {
      ok: true, snapshotRoot, cleanup, baselineCommit: base, files: ownFiles,
      unseparableFiles, manifestSha: fp.composite, layout: layout.kind, changeName,
      overlaid: ownFiles.length, sourceRoot: null, carriedFiles: [], carried: 0,
      dependencyClosure: { copied: depClosure.copied.map((x) => x.path), checked: depClosure.checked },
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
  computeVerificationFingerprint,
  compareVerificationFingerprints,
  runControlCommand,
}
