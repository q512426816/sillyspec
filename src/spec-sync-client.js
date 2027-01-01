/**
 * spec-sync-client.js — 客户端确认基线状态机 + P2 协议适配层
 * （2026-12-28-mm-t4-sync-client / B2T-T4）
 *
 * 职责（纯函数 + 一次持久化边界，不引入网络与文件遍历）：
 * - 确认基线持久化：`.runtime/state/spec-sync-confirmed-baseline.json`，逐路径
 *   `{ hash, version, confirmed_at, source }`，原子写；仅按服务端回执前移，
 *   远端 manifest 只用于比较（reconcileVersionsFromManifest 仅在同 hash 时补 version）。
 * - 三方差异判定（确认基线 × 本地 × 服务器清单）与带证据的 op 生成；
 * - 逐项回执应用（幂等、单调、部分成功前移）；
 * - 冲突条目（可恢复共同基线）与 P2 严格写协议适配 （toProtocolPayload /
 *   parseReceipt / legacyReceipt——字段映射唯一收口，见 decisions D-014@v1）。
 *
 * 与既有 `spec-sync-base.json`（local-at-last-sync 本地改动快照）语义独立：
 * 本模块只管服务端已确认状态与三方判定；旧快照仍归 spec-sync.js 的 legacy 链路。
 */

import { createHash, randomUUID } from 'crypto'
import { copyFileSync, existsSync, readFileSync } from 'fs'
import { join } from 'path'

import { runtimeStatePath, runtimeTempPath } from './runtime-paths.js'
import { writeAtomicSync } from './fs-atomic.js'

export const CONFIRMED_BASELINE_FILENAME = 'spec-sync-confirmed-baseline.json'
export const CONFIRMED_BASELINE_SCHEMA_VERSION = 1

// 上传排除面文件名（与 spec-sync.js UPLOAD_EXCLUDE_FILENAMES 同源；本模块不 import
// spec-sync.js 以免循环依赖，常量单点声明在此处仅供本模块判定 local.yaml 排除残留例外）。
const EXCLUDE_FILENAMES = new Set(['local.yaml'])

function _sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function _sha256OfBase64(content) {
  if (typeof content !== 'string') return null
  try {
    return _sha256Buffer(Buffer.from(content, 'base64'))
  } catch {
    return null
  }
}

function _baselinePath(specRoot) {
  return runtimeStatePath(join(specRoot, '.runtime'), CONFIRMED_BASELINE_FILENAME)
}

/** 归一化 baseline 输入（兼容 { entries, updated_at } 与裸 entries map 两种形态）。 */
function _normalizeBaseline(baseline) {
  if (baseline && typeof baseline === 'object' && baseline.entries && typeof baseline.entries === 'object') {
    return { entries: { ...baseline.entries }, updated_at: baseline.updated_at ?? null }
  }
  if (baseline && typeof baseline === 'object') {
    return { entries: { ...baseline }, updated_at: null }
  }
  return { entries: {}, updated_at: null }
}

/**
 * 读取确认基线。缺失/损坏 → valid:false（调用方走 legacy 路径且本次不改写旧文件）。
 * 损坏原文留证（复制到 temp/corrupt-<ts>.json）在下次成功写入前由 saveConfirmedBaseline 完成。
 * @param {string} specRoot .sillyspec 树根
 * @returns {{ valid: boolean, reason?: string, entries: Record<string, {hash:string,version:number|null,confirmed_at:string|null,source:string}>, updated_at: string|null }}
 */
export function loadConfirmedBaseline(specRoot) {
  const p = _baselinePath(specRoot)
  let raw
  try {
    raw = readFileSync(p, 'utf8')
  } catch {
    return { valid: false, reason: 'missing', entries: {}, updated_at: null }
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { valid: false, reason: 'corrupt', entries: {}, updated_at: null }
  }
  if (!parsed || typeof parsed !== 'object' || !parsed.entries || typeof parsed.entries !== 'object' || Array.isArray(parsed.entries)) {
    return { valid: false, reason: 'corrupt', entries: {}, updated_at: null }
  }
  const entries = {}
  for (const [path, e] of Object.entries(parsed.entries)) {
    if (!e || typeof e !== 'object' || typeof e.hash !== 'string' || e.hash.length === 0) {
      return { valid: false, reason: 'corrupt', entries: {}, updated_at: null }
    }
    entries[path] = {
      hash: e.hash,
      version: Number.isInteger(e.version) ? e.version : null,
      confirmed_at: typeof e.confirmed_at === 'string' ? e.confirmed_at : null,
      source: typeof e.source === 'string' ? e.source : 'receipt',
    }
  }
  return {
    valid: true,
    entries,
    updated_at: typeof parsed.updated_at === 'string' ? parsed.updated_at : null,
  }
}

/**
 * 原子保存确认基线（写失败抛错，由调用方决定不前进内存态）。
 * 若现有文件已损坏，先把损坏原文 best-effort 复制到
 * `.runtime/temp/spec-sync-confirmed-baseline.corrupt-<ts>.json` 留证再覆写（D-012）。
 * @param {string} specRoot
 * @param {{entries: object, updated_at?: string|null}|object} baseline
 */
export function saveConfirmedBaseline(specRoot, baseline) {
  const cur = _normalizeBaseline(baseline)
  const p = _baselinePath(specRoot)
  let priorCorrupt = false
  if (existsSync(p)) {
    try {
      JSON.parse(readFileSync(p, 'utf8'))
    } catch {
      priorCorrupt = true
    }
  }
  if (priorCorrupt) {
    try {
      const dst = runtimeTempPath(
        join(specRoot, '.runtime'),
        `spec-sync-confirmed-baseline.corrupt-${Date.now()}.json`
      )
      copyFileSync(p, dst)
    } catch { /* 留证 best-effort：不影响覆写主流程 */ }
  }
  const payload = {
    schemaVersion: CONFIRMED_BASELINE_SCHEMA_VERSION,
    entries: cur.entries,
    updated_at: new Date().toISOString(),
  }
  writeAtomicSync(p, JSON.stringify(payload, null, 2) + '\n')
}

/**
 * 三方差异分类（纯函数）。
 * @param {{ base?: {hash:string}|null, local?: {hash:string}|null, server?: {hash?:string,exists?:boolean}|null }} input
 * @returns {{ kind: string, reason?: string }}
 *   kind ∈ noop|local-only|remote-only|both-same|divergence|local-add|local-delete|remote-delete|unknown-base
 */
export function classifyPathChange({ base = null, local = null, server = null } = {}) {
  const baseHash = base && typeof base.hash === 'string' ? base.hash : null
  const localHash = local && typeof local.hash === 'string' ? local.hash : null
  const serverExists = !!server && server.exists !== false
  const serverHash = serverExists && typeof server.hash === 'string' ? server.hash : null

  if (baseHash === null) {
    // 无基线条目 → 兼容 legacy（交编排层分流）
    if (localHash !== null && serverExists) {
      return localHash === serverHash
        ? { kind: 'noop' }
        : { kind: 'unknown-base', reason: 'both-present-no-baseline' }
    }
    if (localHash !== null && !serverExists) return { kind: 'local-add' }
    if (localHash === null && serverExists) return { kind: 'unknown-base', reason: 'server-only-no-baseline' }
    return { kind: 'noop' }
  }

  if (localHash !== null && serverExists) {
    if (localHash === baseHash && serverHash === baseHash) return { kind: 'noop' }
    if (localHash !== baseHash && serverHash === baseHash) return { kind: 'local-only' }
    if (localHash === baseHash && serverHash !== baseHash) return { kind: 'remote-only' }
    if (localHash === serverHash) return { kind: 'both-same' }
    return { kind: 'divergence', reason: 'both-modified' }
  }
  if (localHash !== null && !serverExists) {
    if (localHash === baseHash) return { kind: 'remote-delete' }
    return { kind: 'divergence', reason: 'local-modified-server-deleted' }
  }
  if (localHash === null && serverExists) {
    if (serverHash === baseHash) return { kind: 'local-delete' }
    return { kind: 'divergence', reason: 'local-deleted-server-modified' }
  }
  // 双方均无（base 可能仍在）→ 无动作
  return { kind: 'noop' }
}

/**
 * 冲突条目（可恢复共同基线：冲突裁决前不被覆写）。
 * @param {string} path
 * @param {{base?: object|null, local?: object|null, server?: object|null}} input
 */
export function buildConflictEntry(path, { base = null, local = null, server = null } = {}) {
  const serverExists = !!server && server.exists !== false
  return {
    path,
    common_baseline: {
      base_hash: base && typeof base.hash === 'string' ? base.hash : null,
      base_version: base && Number.isInteger(base.version) ? base.version : null,
    },
    local_hash: local && typeof local.hash === 'string' ? local.hash : null,
    server_hash: serverExists && typeof server.hash === 'string' ? server.hash : null,
    server_version: serverExists && Number.isInteger(server.version) ? server.version : null,
    reason: 'divergence',
  }
}

function _readContent(localEntry, path) {
  if (localEntry && localEntry.buf) return localEntry.buf.toString('base64')
  if (localEntry && localEntry.absPath) return readFileSync(localEntry.absPath).toString('base64')
  return readFileSync(join('.', path)).toString('base64')
}

/**
 * 以确认基线做三方差异并生成带证据的 FileOp[]。
 * 两道 fail-closed 护栏与 computeSpecOps 同口径（空树 / changes/ 整删）。
 *
 * @param {object} args
 * @param {object} args.confirmedBaseline 确认基线 entries（或 {entries}）
 * @param {object} args.serverManifest 服务器清单 { [path]: { hash, version, exists } }
 * @param {Array} args.localFiles hashFiles 结果 { path, hash, mtime, absPath, buf }
 * @param {{ forcePush?: boolean }} [options]
 * @returns {{ ops: Array, decisions: Array, conflicts: Array }}
 */
export function computeClientOps({ confirmedBaseline, serverManifest, localFiles, options = {} } = {}) {
  const baseEntries = _normalizeBaseline(confirmedBaseline).entries
  const server = serverManifest || {}
  const localArr = Array.isArray(localFiles) ? localFiles : []
  const localMap = new Map(localArr.map((f) => [f.path, f]))
  const localSet = new Set(localMap.keys())

  const serverPaths = Object.keys(server).filter((p) => server[p]?.exists !== false)
  const serverSet = new Set(serverPaths)

  // ── 两道 fail-closed 护栏（与 computeSpecOps 同口径，D-013 ①）──
  const nonTrivialServer = serverPaths.filter((p) => p !== 'local.yaml')
  if (localArr.length === 0 && nonTrivialServer.length > 0) {
    console.warn(
      `[spec-sync] 本地 spec 树为空但服务器有 ${serverPaths.length} 个文件，跳过同步（防误清空；请检查 spec 目录锚点）`
    )
    return { ops: [], decisions: [], conflicts: [] }
  }
  const serverChanges = serverPaths.filter((p) => p.startsWith('changes/'))
  const localChanges = localArr.filter((f) => f.path.startsWith('changes/'))
  if (localArr.length > 0 && serverChanges.length > 0 && localChanges.length === 0) {
    console.warn(
      `[spec-sync] 本地 spec 树无 changes/ 文件但服务器有 ${serverChanges.length} 个，跳过同步（防并行会话/错锚整删 changes/；请检查 spec 目录锚点，新环境先完成平台侧文件落地）`
    )
    return { ops: [], decisions: [], conflicts: [] }
  }

  // ── rename 检测（旧路径服务器有、本地无；新路径本地有、服务器无；hash 相同）──
  const newByHash = new Map()
  for (const [newPath, entry] of localMap) {
    if (serverSet.has(newPath)) continue
    const list = newByHash.get(entry.hash)
    if (list) list.push(newPath)
    else newByHash.set(entry.hash, [newPath])
  }
  const renames = []
  for (const oldPath of serverPaths) {
    if (localSet.has(oldPath)) continue
    const candidates = newByHash.get(server[oldPath].hash)
    if (candidates && candidates.length > 0) {
      const newPath = candidates.shift()
      renames.push({ oldPath, newPath })
      if (candidates.length === 0) newByHash.delete(server[oldPath].hash)
    }
  }
  const renamedOld = new Set(renames.map((r) => r.oldPath))
  const renamedNew = new Set(renames.map((r) => r.newPath))

  const ops = []
  const decisions = []
  const conflicts = []

  for (const r of renames) {
    const localEntry = localMap.get(r.newPath)
    const base = baseEntries[r.oldPath] ?? null
    ops.push({
      op: 'rename',
      path: r.oldPath,
      new_path: r.newPath,
      base_version: (base && Number.isInteger(base.version)) ? base.version : server[r.oldPath].version,
      base_hash: (base && typeof base.hash === 'string') ? base.hash : (server[r.oldPath].hash ?? null),
      hash: localEntry.hash,
      content: _readContent(localEntry, r.newPath),
    })
    decisions.push({ path: r.oldPath, kind: 'rename', new_path: r.newPath, base, local: null, server: server[r.oldPath] })
    decisions.push({ path: r.newPath, kind: 'rename-new', new_path: r.oldPath, base: baseEntries[r.newPath] ?? null, local: localEntry, server: null })
  }

  // ── 逐路径三方分类 ──
  const allPaths = new Set([...Object.keys(baseEntries), ...localSet, ...Object.keys(server)])
  for (const p of allPaths) {
    if (renamedOld.has(p) || renamedNew.has(p)) continue
    const base = baseEntries[p] ?? null
    const local = localMap.get(p) ?? null
    const srv = server[p] ?? null
    let { kind, reason } = classifyPathChange({ base, local, server: srv })

    // 平台已审候选不复活（与 computeSpecOps 同口径）：本地有、服务器软删的 knowledge/proposed 不 add
    if (kind === 'local-add' && p.startsWith('knowledge/proposed/') && srv && srv.exists === false) {
      decisions.push({ path: p, kind: 'local-add-skipped', reason: 'platform-disposed-proposed', base, local, server: srv })
      continue
    }
    // local.yaml 排除残留例外：server 有行、本地永不上传 → delete 清服务器存量
    if (
      kind === 'unknown-base' &&
      !local &&
      srv &&
      srv.exists !== false &&
      !base &&
      EXCLUDE_FILENAMES.has(p.split('/').pop())
    ) {
      decisions.push({ path: p, kind, reason, base, local, server: srv })
      ops.push({ op: 'delete', path: p, base_version: srv.version ?? 0, base_hash: srv.hash ?? null })
      continue
    }
    // forcePush（resolve --keep-local 用户显式裁决）：divergence / 他端推进以本地为准覆盖/删除/新增
    if (options.forcePush && (kind === 'divergence' || kind === 'remote-only' || kind === 'remote-delete')) {
      if (local) {
        decisions.push({ path: p, kind: 'force-local', reason, base, local, server: srv })
        if (srv && srv.exists !== false) {
          ops.push({
            op: 'update',
            path: p,
            hash: local.hash,
            base_hash: srv.hash ?? null,
            content: _readContent(local, p),
            base_version: srv.version ?? 0,
            mtime: local.mtime,
          })
        } else {
          ops.push({
            op: 'add',
            path: p,
            hash: local.hash,
            base_hash: null,
            content: _readContent(local, p),
            base_version: 0,
            mtime: local.mtime,
          })
        }
      } else if (srv && srv.exists !== false) {
        decisions.push({ path: p, kind: 'force-local', reason, base, local, server: srv })
        ops.push({ op: 'delete', path: p, base_version: srv.version ?? 0, base_hash: srv.hash ?? null })
      }
      continue
    }

    decisions.push({ path: p, kind, reason, base, local, server: srv })

    if (kind === 'local-only') {
      const baseHash = (base && typeof base.hash === 'string') ? base.hash : (local.hash === srv?.hash ? srv.hash : null)
      ops.push({
        op: 'update',
        path: p,
        hash: local.hash,
        base_hash: baseHash,
        content: _readContent(local, p),
        base_version: (base && Number.isInteger(base.version)) ? base.version : (Number.isInteger(srv?.version) ? srv.version : 0),
        mtime: local.mtime,
      })
    } else if (kind === 'local-add') {
      ops.push({
        op: 'add',
        path: p,
        hash: local.hash,
        base_hash: null,
        content: _readContent(local, p),
        base_version: 0,
        mtime: local.mtime,
      })
    } else if (kind === 'local-delete') {
      // delete 仅当确认基线含该路径（local-delete 定义即基线存在）
      ops.push({
        op: 'delete',
        path: p,
        base_version: (base && Number.isInteger(base.version)) ? base.version : (Number.isInteger(srv?.version) ? srv.version : 0),
        base_hash: (base && typeof base.hash === 'string') ? base.hash : (srv?.hash ?? null),
      })
    } else if (kind === 'divergence') {
      conflicts.push(buildConflictEntry(p, { base, local, server: srv }))
    }
    // remote-only / both-same / remote-delete / unknown-base / noop → 不生成 op
  }

  return { ops, decisions, conflicts }
}

/**
 * 版本补全（比较观察）：仅当服务器同路径 hash === 条目 hash 时补/更新 version。
 * 不新增未确认条目、不改 hash。
 * @returns {{ baseline: {entries: object, updated_at: string|null}, updated: string[] }}
 */
export function reconcileVersionsFromManifest(baseline, serverManifest) {
  const cur = _normalizeBaseline(baseline)
  const server = serverManifest || {}
  const entries = { ...cur.entries }
  const updated = []
  for (const [p, entry] of Object.entries(cur.entries)) {
    const row = server[p]
    if (!row || row.exists === false) continue
    if (typeof row.hash !== 'string' || row.hash !== entry.hash) continue
    if (Number.isInteger(row.version) && entry.version !== row.version) {
      entries[p] = {
        ...entry,
        version: row.version,
        source: entry.version == null ? 'reconcile' : entry.source,
      }
      updated.push(p)
    }
  }
  return { baseline: { entries, updated_at: cur.updated_at }, updated }
}

/**
 * 应用逐项回执：confirmed 前移、conflict/rejected/skipped 保持；幂等、单调（低 version 忽略）。
 * delete 确认 → 移除该路径条目；rename 确认 → 移除旧路径、写入新路径。
 *
 * @param {object} baseline
 * @param {{ items: Array, conflict?: boolean, platform_deleted?: string[] }} receipt
 * @param {Array} sentOps 本次发送的 FileOp[]
 * @param {{ at?: string }} [opts]
 * @returns {{ baseline: object, advanced: string[], conflicts: Array, unchanged: string[], errors: Array }}
 */
export function applyReceipt(baseline, receipt, sentOps = [], { at } = {}) {
  const cur = _normalizeBaseline(baseline)
  const stamp = at || new Date().toISOString()
  const opsArr = Array.isArray(sentOps) ? sentOps : []
  const opsByPath = new Map(opsArr.map((op) => [op.path, op]))
  const entries = { ...cur.entries }
  const advanced = []
  const conflicts = []
  const unchanged = []
  const errors = []
  const items = Array.isArray(receipt?.items) ? receipt.items : []

  for (const item of items) {
    if (!item || typeof item.path !== 'string') {
      errors.push({ path: null, reason: 'invalid-item' })
      continue
    }
    const op = opsByPath.get(item.path) || null

    if (item.status === 'confirmed') {
      if (op && op.op === 'delete') {
        if (Object.prototype.hasOwnProperty.call(entries, op.path)) {
          delete entries[op.path]
          advanced.push(op.path)
        } else {
          unchanged.push(op.path)
        }
        continue
      }
      const isRename = item.op === 'rename' || (op && op.op === 'rename')
      const targetPath = isRename ? (op?.new_path || item.new_path || item.path) : item.path
      const hash = item.hash || op?.hash || _sha256OfBase64(op?.content)
      if (!hash) {
        errors.push({ path: item.path, reason: 'missing-hash' })
        continue
      }
      const incomingVersion = Number.isInteger(item.version) ? item.version : null
      const prev = entries[targetPath]
      if (prev && Number.isInteger(prev.version) && incomingVersion !== null && incomingVersion < prev.version) {
        unchanged.push(targetPath)
        continue
      }
      if (prev && prev.hash === hash && (incomingVersion === null || prev.version === incomingVersion)) {
        unchanged.push(targetPath)
        continue
      }
      const nextVersion = incomingVersion !== null
        ? incomingVersion
        : (prev && prev.hash === hash ? prev.version : null)
      entries[targetPath] = { hash, version: nextVersion, confirmed_at: stamp, source: 'receipt' }
      if (isRename && op?.path && op.path !== targetPath) delete entries[op.path]
      advanced.push(targetPath)
      continue
    }

    if (item.status === 'conflict') {
      conflicts.push({
        path: item.path,
        common_baseline: {
          base_hash: item.base_hash ?? op?.base_hash ?? null,
          base_version: Number.isInteger(op?.base_version) ? op.base_version : null,
        },
        local_hash: item.hash ?? op?.hash ?? null,
        server_hash: item.server_hash ?? null,
        server_version: Number.isInteger(item.version) ? item.version : null,
        reason: item.reason || 'conflict',
      })
      continue
    }

    if (item.status === 'rejected' || item.status === 'skipped') {
      unchanged.push(item.path)
      continue
    }

    errors.push({ path: item.path, reason: `unknown-status:${item.status}` })
  }

  return {
    baseline: { entries, updated_at: cur.updated_at },
    advanced,
    conflicts,
    unchanged,
    errors,
  }
}

/**
 * P2 严格写协议请求映射（唯一字段映射点）。
 * 生成每块唯一的 operation_id（同块重试复用由调用方传入同一 meta.operationId）。
 * @param {Array} ops
 * @param {{ operationId?: string, changeDirs?: string[], lease?: string }} [meta]
 * @returns {{ body: object, headers: object }}
 */
export function toProtocolPayload(ops, meta = {}) {
  const body = {
    ops: Array.isArray(ops) ? ops : [],
    operation_id: meta.operationId || `chunk-${randomUUID()}`,
  }
  if (Array.isArray(meta.changeDirs) && meta.changeDirs.length > 0) body.change_dirs = meta.changeDirs
  const headers = {}
  if (meta.lease) headers['X-SillySpec-Sync-Lease'] = meta.lease
  return { body, headers }
}

/**
 * 解析 P2 严格回执为内部 NormalizedReceipt；无逐项回执的旧响应返回 null（交 legacyReceipt）。
 * 判定新协议：出现 conflicts 数组或 applied_ops/skipped_conflict/skipped_tombstone 任一数值字段。
 * @param {object} body 响应体
 * @param {Array} sentOps 本块发送的 FileOp[]
 * @returns {{ items: Array, conflict: boolean, platform_deleted: string[] } | null}
 */
export function parseReceipt(body, sentOps = []) {
  if (!body || typeof body !== 'object') return null
  const hasConflicts = Array.isArray(body.conflicts)
  const hasStrictMeta = typeof body.applied_ops === 'number'
    || typeof body.skipped_conflict === 'number'
    || typeof body.skipped_tombstone === 'number'
  if (!hasConflicts && !hasStrictMeta) return null

  const conflictByPath = new Map()
  for (const c of (Array.isArray(body.conflicts) ? body.conflicts : [])) {
    if (c && typeof c.path === 'string') conflictByPath.set(c.path, c)
  }
  const tombstoned = Array.isArray(body.platform_deleted)
    ? body.platform_deleted.filter((x) => typeof x === 'string')
    : []
  const tombSet = new Set(tombstoned)
  const newVersions = body.new_versions && typeof body.new_versions === 'object' ? body.new_versions : {}
  const serverVersions = body.server_versions && typeof body.server_versions === 'object' ? body.server_versions : {}

  const items = []
  for (const op of (Array.isArray(sentOps) ? sentOps : [])) {
    const c = conflictByPath.get(op.path)
    if (c) {
      items.push({
        path: op.path,
        op: op.op,
        status: 'conflict',
        hash: c.client_hash ?? op.hash ?? null,
        version: Number.isInteger(c.server_version) ? c.server_version : null,
        base_hash: c.base_hash ?? op.base_hash ?? null,
        server_hash: c.server_hash ?? null,
        reason: c.reason || 'conflict',
        conflict_id: c.conflict_id ?? null,
      })
      continue
    }
    if (tombSet.has(op.path)) {
      items.push({
        path: op.path,
        op: op.op,
        status: 'rejected',
        hash: op.hash ?? null,
        version: null,
        base_hash: op.base_hash ?? null,
        server_hash: null,
        reason: 'platform_deleted',
      })
      continue
    }
    const rawVer = newVersions[op.path] ?? (op.new_path ? newVersions[op.new_path] : undefined)
      ?? serverVersions[op.path]
    items.push({
      path: op.path,
      op: op.op,
      status: 'confirmed',
      hash: op.hash ?? null,
      version: Number.isInteger(rawVer) ? rawVer : null,
      base_hash: op.base_hash ?? null,
      server_hash: null,
      reason: null,
    })
  }
  return {
    items,
    conflict: body.conflict === true || (Array.isArray(body.conflicts) && body.conflicts.length > 0),
    platform_deleted: tombstoned,
  }
}

/**
 * 旧服务端响应（无逐项回执）降级为整批语义：
 * - 无 conflict → 已发送 ops 视为整批确认（version 取 new_versions[path] 或暂记 null）；
 * - conflict=true → server_versions 键路径标 conflict、platform_deleted 标 rejected、其余 confirmed；
 * - 未确认项不误前移（conflict/rejected 均不进 confirmed）。
 * @param {object} body 旧响应体
 * @param {Array} sentOps
 * @returns {{ items: Array, conflict: boolean, platform_deleted: string[] }}
 */
export function legacyReceipt(body, sentOps = []) {
  const b = body || {}
  const conflict = b.conflict === true
  const serverVersions = b.server_versions && typeof b.server_versions === 'object' ? b.server_versions : {}
  const newVersions = b.new_versions && typeof b.new_versions === 'object' ? b.new_versions : {}
  const tombstoned = Array.isArray(b.platform_deleted)
    ? b.platform_deleted.filter((x) => typeof x === 'string')
    : []
  const tombSet = new Set(tombstoned)

  const items = []
  for (const op of (Array.isArray(sentOps) ? sentOps : [])) {
    if (tombSet.has(op.path)) {
      items.push({
        path: op.path,
        op: op.op,
        status: 'rejected',
        hash: op.hash ?? null,
        version: null,
        base_hash: op.base_hash ?? null,
        server_hash: null,
        reason: 'platform_deleted',
      })
      continue
    }
    if (conflict && Object.prototype.hasOwnProperty.call(serverVersions, op.path)) {
      items.push({
        path: op.path,
        op: op.op,
        status: 'conflict',
        hash: op.hash ?? null,
        version: Number.isInteger(serverVersions[op.path]) ? serverVersions[op.path] : null,
        base_hash: op.base_hash ?? null,
        server_hash: null,
        reason: 'server_conflict',
      })
      continue
    }
    const rawVer = newVersions[op.path] ?? (op.new_path ? newVersions[op.new_path] : undefined)
    items.push({
      path: op.path,
      op: op.op,
      status: 'confirmed',
      hash: op.hash ?? null,
      version: Number.isInteger(rawVer) ? rawVer : null,
      base_hash: op.base_hash ?? null,
      server_hash: null,
      reason: null,
    })
  }
  return { items, conflict, platform_deleted: tombstoned }
}

export default {
  CONFIRMED_BASELINE_FILENAME,
  CONFIRMED_BASELINE_SCHEMA_VERSION,
  loadConfirmedBaseline,
  saveConfirmedBaseline,
  classifyPathChange,
  buildConflictEntry,
  computeClientOps,
  reconcileVersionsFromManifest,
  applyReceipt,
  toProtocolPayload,
  parseReceipt,
  legacyReceipt,
}
