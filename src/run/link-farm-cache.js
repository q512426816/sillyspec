/**
 * link-farm-cache.js — symlink-store 依赖布局的 link-farm 快照缓存（2026-12-30-closeout-verify-cost FR-01）。
 *
 * 背景：verify-input 的 symlink-store 分支每轮在快照里逐顶层条目建 junction（link-farm）。
 * 依赖未变时多次 flow done（重试/多轮收口）反复重建同一份 link-farm。本模块按内容指纹缓存
 * 已建成的 link-farm 目录：命中时对缓存目录整体 junction 一次复用；miss 时现场构建后原子
 * 落位（临时目录 + rename，并发同 key 输家校验复用赢家）；损坏/失配自动废弃重建。
 *
 * 缓存 key 覆盖：仓根 realpath + 环境目录 rel + 布局种类 + lockfile 内容摘要 + package.json
 * 依赖摘要 + 顶层条目名摘要——任一变化即 miss（行为与逐条现场构建一致）。
 * 缓存位置：<runtimeRoot>/cache/link-farm/<key16>/（runtimeRoot 缺省回退 tmpdir）。
 * 纯 ESM、无新依赖；全部缓存读写 fail-open（失败回退现场构建，绝不阻断验证输入构造）。
 */
import { createHash } from 'node:crypto'
import {
  existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync,
  renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { join, posix } from 'node:path'
import { tmpdir } from 'node:os'

const META_VERSION = 1
const STALE_MS = 7 * 24 * 60 * 60 * 1000
const TMP_STALE_MS = 60 * 60 * 1000
const LOCKFILE_NAMES = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lockb', 'bun.lock']
const SAMPLE_CHECK_MAX = 8
let tmpCounter = 0

const sha256 = (s) => createHash('sha256').update(s).digest('hex')

/** 缓存开关：SILLYSPEC_LINKFARM_CACHE=off/0/false 显式关闭（回退逐条现场构建的原行为）。 */
export function linkFarmCacheEnabled(env = process.env) {
  const v = String((env && env.SILLYSPEC_LINKFARM_CACHE) || '').toLowerCase()
  return !(v === 'off' || v === '0' || v === 'false')
}

/** 缓存根目录：<runtimeRoot>/cache/link-farm；runtimeRoot 不可用时回退系统临时目录。 */
export function linkFarmCacheRoot(runtimeRoot) {
  const base = runtimeRoot ? join(runtimeRoot, 'cache') : join(tmpdir(), 'sillyspec-runtime-cache')
  return join(base, 'link-farm')
}

function realRoot(cwd) {
  try { return realpathSync(cwd) } catch { return String(cwd || '') }
}

function relatedDirs(cwd, envRel) {
  const dirs = [cwd]
  const parentRel = posix.dirname(String(envRel || '').replace(/\\/g, '/'))
  if (parentRel && parentRel !== '.') {
    const p = join(cwd, parentRel)
    if (p !== cwd) dirs.push(p)
  }
  return dirs
}

/** lockfile 内容摘要：仓根及 envRel 上级目录的已知锁文件（name + 内容 sha）。 */
function lockfileDigest(cwd, envRel) {
  const parts = []
  for (const d of relatedDirs(cwd, envRel)) {
    for (const name of LOCKFILE_NAMES) {
      try {
        const p = join(d, name)
        if (statSync(p).isFile()) parts.push(`${name}:${sha256(readFileSync(p))}`)
      } catch { /* 无此锁文件 */ }
    }
  }
  return parts.length > 0 ? sha256(parts.join('|')) : '<nolock>'
}

/** package.json 依赖段摘要（dependencies/dev/optional/peer/pnpm 排序键值）。 */
function packageDepsDigest(cwd, envRel) {
  const parts = []
  for (const d of relatedDirs(cwd, envRel)) {
    try {
      const pkg = JSON.parse(readFileSync(join(d, 'package.json'), 'utf8'))
      const deps = {
        ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}),
        ...(pkg.optionalDependencies || {}), ...(pkg.peerDependencies || {}), ...(pkg.pnpm || {}),
      }
      const keys = Object.keys(deps).sort()
      parts.push(sha256(keys.map((k) => `${k}@${JSON.stringify(deps[k])}`).join('\n')))
    } catch { /* 无/坏 package.json */ }
  }
  return parts.length > 0 ? sha256(parts.join('|')) : '<nopkg>'
}

/**
 * 计算 link-farm 缓存 key：仓根 realpath + 环境目录 rel + 布局种类 + lockfile 摘要 +
 * 依赖摘要 + 顶层条目名摘要。任一变化 → key 变化 → 不命中（现场重建）。
 * @param {{ cwd:string, envRel:string, layoutKind?:string, env?:object }} opts
 * @returns {string} 64 位 hex sha256
 */
export function computeLinkFarmCacheKey({ cwd, envRel, layoutKind = 'symlink-store', env = process.env }) {
  void env
  let entriesDigest = '<unreadable>'
  try {
    const src = join(cwd, envRel)
    entriesDigest = sha256(readdirSync(src).slice().sort().join('\n'))
  } catch { /* 不可读 → 不可读占位（lookup 校验会拒） */ }
  const parts = [
    `v${META_VERSION}`,
    `root:${realRoot(cwd)}`,
    `env:${String(envRel || '').replace(/\\/g, '/')}`,
    `kind:${layoutKind}`,
    `lock:${lockfileDigest(cwd, envRel)}`,
    `pkg:${packageDepsDigest(cwd, envRel)}`,
    `entries:${entriesDigest}`,
  ]
  return sha256(parts.join('|'))
}

function entryDirName(key) { return String(key || '').slice(0, 16) }

/** 校验缓存条目：meta 存在且 key 匹配、目录存在、条目名集合与源一致、抽样条目存在。 */
function validateEntry({ runtimeRoot, key, srcDir, entryDir, metaPath }) {
  if (!existsSync(entryDir)) return { ok: false, reason: '缓存目录缺失' }
  let meta = null
  try { meta = JSON.parse(readFileSync(metaPath, 'utf8')) } catch { return { ok: false, reason: '元数据不可读/损坏' } }
  if (!meta || meta.key !== key) return { ok: false, reason: 'key 失配' }
  if (!Array.isArray(meta.entries)) return { ok: false, reason: '元数据条目清单缺失' }
  let current = null
  try { current = readdirSync(srcDir).slice().sort() } catch { return { ok: false, reason: '源目录不可读' } }
  const cached = meta.entries.slice().sort()
  if (current.length !== cached.length || current.some((x, i) => x !== cached[i])) {
    return { ok: false, reason: '顶层条目清单与源不一致' }
  }
  const step = Math.max(1, Math.floor(cached.length / SAMPLE_CHECK_MAX))
  for (let i = 0; i < cached.length && i / step < SAMPLE_CHECK_MAX; i += step) {
    try { lstatSync(join(entryDir, cached[i])) } catch { return { ok: false, reason: `抽样条目缺失：${cached[i]}` } }
  }
  return { ok: true, entries: cached }
}

/**
 * 查询缓存：命中返回可整体 junction 复用的目录；未命中/损坏/失配返回 miss 原因（调用方重建）。
 * @param {{ runtimeRoot?:string|null, key:string, srcDir:string }} opts
 * @returns {{ hit:true, dir:string } | { hit:false, reason:string }}
 */
export function lookupLinkFarmCache({ runtimeRoot = null, key, srcDir }) {
  try {
    if (!key || !srcDir) return { hit: false, reason: '参数缺失' }
    const root = linkFarmCacheRoot(runtimeRoot)
    const entryDir = join(root, entryDirName(key))
    const metaPath = join(root, `${entryDirName(key)}.json`)
    const v = validateEntry({ runtimeRoot, key, srcDir, entryDir, metaPath })
    if (!v.ok) return { hit: false, reason: v.reason }
    return { hit: true, dir: entryDir }
  } catch (e) {
    return { hit: false, reason: `查询异常：${e && e.message ? e.message : e}` }
  }
}

/** 新建缓存构建临时目录（同卷供 rename 原子落位）。 */
export function makeLinkFarmBuildDir(runtimeRoot) {
  const root = linkFarmCacheRoot(runtimeRoot)
  mkdirSync(root, { recursive: true })
  const stamp = `${process.pid}-${Date.now().toString(36)}-${tmpCounter++}`
  const dir = join(root, `.tmp-${stamp}`)
  mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * 原子落位：builtDir → <root>/<key16>/（+ 元数据 .json）。并发同 key：目标已存在且校验通过 →
 * 复用已落位者（删除 builtDir）；校验不过 → 废弃旧条目后重试 rename。任一失败返回 ok:false/reused
 * 均携带 dir（调用方 junction 到该 dir；失败由调用方回退现场构建）。
 * @param {{ runtimeRoot?:string|null, key:string, builtDir:string, entries:string[], srcDir:string }} opts
 * @returns {{ ok:true, dir:string, reused:boolean } | { ok:false, reason:string }}
 */
export function commitLinkFarmCache({ runtimeRoot = null, key, builtDir, entries, srcDir }) {
  const root = linkFarmCacheRoot(runtimeRoot)
  const name = entryDirName(key)
  const target = join(root, name)
  const metaPath = join(root, `${name}.json`)
  const dropBuilt = () => { try { rmSync(builtDir, { recursive: true, force: true }) } catch { /* 残端由 TTL 清理 */ } }
  try {
    mkdirSync(root, { recursive: true })
    if (existsSync(target)) {
      const v = validateEntry({ runtimeRoot, key, srcDir, entryDir: target, metaPath })
      if (v.ok) { dropBuilt(); return { ok: true, dir: target, reused: true } }
      // 已有条目损坏/失配 → 废弃后重试落位
      try { rmSync(target, { recursive: true, force: true }) } catch { /* 删除失败则走 rename 失败分支 */ }
    }
    try {
      renameSync(builtDir, target)
    } catch {
      // Windows 上并发 rename 到已存在目标会失败：再校验一次已落位者
      const v = validateEntry({ runtimeRoot, key, srcDir, entryDir: target, metaPath })
      if (v.ok) { dropBuilt(); return { ok: true, dir: target, reused: true } }
      dropBuilt()
      return { ok: false, reason: '落位 rename 失败' }
    }
    const meta = { v: META_VERSION, key, entries: entries.slice().sort(), createdAt: new Date().toISOString() }
    const tmpMeta = `${metaPath}.tmp-${process.pid}-${Date.now().toString(36)}`
    try {
      writeFileSync(tmpMeta, JSON.stringify(meta), 'utf8')
      renameSync(tmpMeta, metaPath)
    } catch {
      try { rmSync(tmpMeta, { force: true }) } catch { /* ignore */ }
      // 元数据写失败：缓存条目留作无 meta（下次 lookup 按损坏重建），本次仍可使用刚建好的目录
    }
    return { ok: true, dir: target, reused: false }
  } catch (e) {
    dropBuilt()
    return { ok: false, reason: `落位异常：${e && e.message ? e.message : e}` }
  }
}

/**
 * 过期清理（best-effort）：删除超 7 天且非当前 key 的条目、超 1 小时的 .tmp-* 残端。
 * @returns {{ removed:number }}
 */
export function pruneStaleLinkFarmCache({ runtimeRoot = null, currentKey = null, now = Date.now() } = {}) {
  let removed = 0
  try {
    const root = linkFarmCacheRoot(runtimeRoot)
    if (!existsSync(root)) return { removed: 0 }
    const cur = currentKey ? entryDirName(currentKey) : null
    for (const name of readdirSync(root)) {
      const abs = join(root, name)
      let st = null
      try { st = statSync(abs) } catch { continue }
      const age = now - st.mtimeMs
      if (name.startsWith('.tmp-')) {
        if (age > TMP_STALE_MS) {
          try { rmSync(abs, { recursive: true, force: true }); removed++ } catch { /* ignore */ }
        }
        continue
      }
      const base = name.endsWith('.json') ? name.slice(0, -5) : name
      if (cur && base === cur) continue
      if (age > STALE_MS) {
        try { rmSync(abs, { recursive: true, force: true }); removed++ } catch { /* ignore */ }
      }
    }
  } catch { /* 清理失败不影响主流程 */ }
  return { removed }
}

export default {
  linkFarmCacheEnabled,
  linkFarmCacheRoot,
  computeLinkFarmCacheKey,
  lookupLinkFarmCache,
  makeLinkFarmBuildDir,
  commitLinkFarmCache,
  pruneStaleLinkFarmCache,
}
