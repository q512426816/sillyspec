/**
 * master-relations.js — 活动/归档子包归属只读扫描与目录名指纹缓存（2026-12-14-master-lifecycle task-09，D-009@v1）。
 *
 * 职责（design.md §7.1）：
 *   - 扫描 `changes/<child>/master-ownership.json` 与 `changes/archive/<child>/master-ownership.json`，逐条区分
 *     missing / corrupted（非法 JSON 或 schema）/ unreadable（EACCES、EISDIR 等读取异常）三态；
 *   - 以 `changes/` 与 `changes/archive/` 的目录名集合指纹缓存扫描结果（<runtimeRoot>/state/master-relations.cache.json），
 *     指纹不变直接复用、变了重扫回写——普通单变更识别不全量扫描历史归档；手工 mv 子目录亦改变目录名集合→必重扫；
 *   - 纯 fs 只读（缓存文件写失败 fail-open），不导入 master-manifest.js / master-status.js（防环）；
 *     唯一识别语义源是 master-manifest.js:identifyManagedRelation，本模块只提供证据。
 */
import { existsSync, readFileSync, readdirSync, mkdirSync, unlinkSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { writeAtomicSync } from './fs-atomic.js'
import { runtimeStatePath } from './runtime-paths.js'

const CACHE_SCHEMA_VERSION = 1
const CACHE_FILENAME = 'master-relations.cache.json'
const now = () => new Date().toISOString()

/** 单份归属凭据三态读取（只读；missing=确实不存在，corrupted=在场但非法，unreadable=读取异常）。 */
export function readOwnershipEvidence(p) {
  if (!existsSync(p)) return { state: 'missing', record: null, reason: 'missing' }
  let raw
  try { raw = readFileSync(p, 'utf8') } catch (e) { return { state: 'unreadable', record: null, reason: `unreadable:${(e && e.code) || e}` } }
  let j
  try { j = JSON.parse(raw) } catch { return { state: 'corrupted', record: null, reason: 'invalid_json' } }
  if (!j || typeof j !== 'object' || Array.isArray(j) || j.schemaVersion !== 1) return { state: 'corrupted', record: null, reason: 'invalid_schema' }
  for (const k of ['project', 'parentId', 'childId']) if (typeof j[k] !== 'string' || !j[k]) return { state: 'corrupted', record: null, reason: `missing_${k}` }
  if (!Number.isInteger(j.publishedRevision) || j.publishedRevision <= 0) return { state: 'corrupted', record: null, reason: 'invalid_publishedRevision' }
  if (!Number.isInteger(j.roundSeq) || j.roundSeq < 0) return { state: 'corrupted', record: null, reason: 'invalid_roundSeq' }
  if (!['pending', 'delivered', 'invalidated', 'cancelled'].includes(j.roundState)) return { state: 'corrupted', record: null, reason: 'invalid_roundState' }
  return { state: 'ok', record: j, reason: null }
}

/** 目录子目录名列表三态：missing / unreadable / ok（只取目录项；exclude 内名字跳过）。 */
function listSubdirNames(dir, { exclude = [] } = {}) {
  if (!existsSync(dir)) return { state: 'missing', names: [] }
  let entries
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return { state: 'unreadable', names: [] } }
  const names = entries.filter((e) => e.isDirectory() && !exclude.includes(e.name)).map((e) => e.name).sort()
  return { state: 'ok', names }
}

/** 目录名集合 + 各子目录 mtime 指纹：子目录新增/删除/移入移出（含手工 mv）或任一子目录内文件新增/删除/改名
 *  （如归属文件被暂移走再放回、手工写入）都会改变 mtime → 指纹变化触发重扫；仅目录内既有文件的内容原地改写不改变
 *  目录 mtime——该形态由 findChildOwnershipForParent 的逐条重读 parentId 复核兜底（对抗审查 P0-B 缓存投毒封堵）。 */
function relationsFingerprint(specBase) {
  const active = listSubdirNames(join(specBase, 'changes'), { exclude: ['archive'] })
  const archived = listSubdirNames(join(specBase, 'changes', 'archive'))
  const h = createHash('sha256')
  const feed = (tag, root, listed) => {
    h.update(`${tag}|${listed.state}|${listed.names.length}\n`)
    for (const name of listed.names) {
      let mt = 'x'
      try { mt = String(Math.trunc(statSync(join(root, name)).mtimeMs)) } catch { /* 不可 stat → 保持 x（下次仍重算） */ }
      h.update(`${name}@${mt}\n`)
    }
  }
  feed('A', join(specBase, 'changes'), active)
  feed('R', join(specBase, 'changes', 'archive'), archived)
  return h.digest('hex')
}

function cachePathFor(specBase) {
  return runtimeStatePath(join(specBase, '.runtime'), CACHE_FILENAME)
}

// 进程内 memo（同一 CLI 调用内多次识别零重复 readdir/读缓存）
const memo = { key: null, value: null, at: 0 }

function readDiskCache(specBase) {
  const p = cachePathFor(specBase)
  if (!existsSync(p)) return null
  try {
    const j = JSON.parse(readFileSync(p, 'utf8'))
    if (!j || typeof j !== 'object' || j.schemaVersion !== CACHE_SCHEMA_VERSION || typeof j.fingerprint !== 'string' || !Array.isArray(j.children)) return null
    return j
  } catch { return null } // 缓存损坏视同缺失
}

function writeDiskCache(specBase, value) {
  try {
    const p = cachePathFor(specBase)
    mkdirSync(join(p, '..'), { recursive: true })
    writeAtomicSync(p, JSON.stringify({ schemaVersion: CACHE_SCHEMA_VERSION, ...value }, null, 2) + '\n')
  } catch { /* 缓存写失败 fail-open：下次重扫 */ }
}

/**
 * 全量扫描（带指纹缓存）：返回 { fingerprint, scannedAt, children: [{ dir, archived, state, childId, parentId, reason }], cacheHit }。
 * 扫描范围：活动 changes/<child>/ 与 changes/archive/<child>/ 下的 master-ownership.json。
 * fresh=true 强制重扫并回写缓存。
 */
export function scanChildOwnership(specBase, { fresh = false } = {}) {
  if (!specBase) throw Object.assign(new Error('scanChildOwnership 缺 specBase'), { code: 'invalid_payload' })
  const fingerprint = relationsFingerprint(specBase)
  const memoKey = `${specBase}|${fingerprint}` // 进程内 memo 须含 specBase：同进程多 specBase（测试/平台）指纹同值不串用
  if (!fresh && memo.key === memoKey && memo.value) return { ...memo.value, cacheHit: true }
  if (!fresh) {
    const disk = readDiskCache(specBase)
    if (disk && disk.fingerprint === fingerprint) {
      const value = { fingerprint, scannedAt: disk.scannedAt, children: disk.children, unreadableDirs: Boolean(disk.unreadableDirs) }
      memo.key = memoKey; memo.value = value
      return { ...value, cacheHit: true }
    }
  }
  const children = []
  const scanDir = (root, archived) => {
    const listed = listSubdirNames(root)
    if (listed.state === 'unreadable') return { unreadable: true }
    for (const name of listed.names) {
      const ev = readOwnershipEvidence(join(root, name, 'master-ownership.json'))
      if (ev.state === 'missing') continue
      children.push({ dir: name, archived, state: ev.state, childId: ev.record?.childId ?? null, parentId: ev.record?.parentId ?? null, reason: ev.reason })
    }
    return { unreadable: false }
  }
  const a = scanDir(join(specBase, 'changes'), false)
  const r = scanDir(join(specBase, 'changes', 'archive'), true)
  const value = { fingerprint, scannedAt: now(), children, unreadableDirs: Boolean(a.unreadable || r.unreadable) }
  memo.key = memoKey; memo.value = value
  // 目录不可读时不落缓存（否则下一进程命中缓存把 unreadable 当 none 放行）；可读时连 unreadableDirs=false 一起持久化
  if (!value.unreadableDirs) writeDiskCache(specBase, { fingerprint, scannedAt: value.scannedAt, children, unreadableDirs: false })
  return { ...value, cacheHit: false }
}

/**
 * 指向指定父包的全部子包归属（活动 + 归档），逐条重读文件取当前记录（索引只定位、内容以文件为准）。
 * 返回 [{ dir, archived, state, record, reason }]；目录列表不可读 → unreadable: true。
 */
export function findChildOwnershipForParent(specBase, parentId, { excludeDir = null } = {}) {
  if (!specBase || !parentId) return []
  let scan = scanChildOwnership(specBase)
  const collect = (s) => s.children.filter((c) => c.parentId === parentId && c.dir !== excludeDir && c.dir !== parentId)
  let hits = collect(scan)
  const resolve = (list) => list.map((c) => {
    const ev = readOwnershipEvidence(c.archived ? join(specBase, 'changes', 'archive', c.dir, 'master-ownership.json') : join(specBase, 'changes', c.dir, 'master-ownership.json'))
    return { dir: c.dir, archived: c.archived, state: ev.state, record: ev.record, reason: ev.reason }
  })
  let out = resolve(hits)
  // 索引过期（文件已不在该位置 / 原地改写使 parentId 不再指向本父包）→ 强制重扫一次
  if (out.some((o) => o.state === 'missing' || (o.state === 'ok' && o.record.parentId !== parentId)) || scan.unreadableDirs) {
    scan = scanChildOwnership(specBase, { fresh: true })
    out = resolve(collect(scan))
  }
  out.unreadable = Boolean(scan.unreadableDirs)
  return out
}

/** 归属写点（master-apply 建包/续建）落盘后调用：清 memo 与磁盘缓存（目录名不变但归属文件新增/变更的场景）。 */
export function invalidateRelationsCache(specBase) {
  memo.key = null; memo.value = null
  try { const p = cachePathFor(specBase); if (existsSync(p)) unlinkSync(p) } catch { /* ignore */ }
}
