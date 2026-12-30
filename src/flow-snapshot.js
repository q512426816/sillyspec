/**
 * flow-snapshot.js — 一次收口（flow done）内的 Git 读快照（2026-12-30-flow-snapshot-dedup / P1-1）。
 *
 * 背景（前置调查 p1-1-preinvestigation.md + git-trace.csv R6）：flow done 主路径 99 次 git 子进程里
 * 大量是同参重复读取（COMMIT_LOG 基线窗口 log 11 次 / status -z 15 次 / rev-parse HEAD 8 次 /
 * diff --name-only 基线窗口 5 次 / rev-parse --git-common-dir 7 次 …），Windows spawn 开销 ≈6s。
 *
 * 本模块只做「读缓存」：给定同一快照（同归一化 cwd、同 HEAD、未失效），第一次读取某种 Git 输入时缓存
 * **原始 git 输出**，后续同参读取直接复用（不再 spawn）；无活跃快照 / cwd 不匹配 / 开关关闭 / 读取失败
 * 一律回退原逐次 git 调用（行为与改造前逐字一致）。
 *
 * 边界纪律：
 *   - 两处签名验证（ownershipSnapshotSig 预检时点/冻结前时点）保持逐次 fresh 读，不由此模块代替；
 *     签名成功后由 noteFlowSnapshotSignature 通知本模块：刷新 head 缓存（head 变更清 log/diff 缓存）
 *     并清 status 缓存（后续读取重新取值，避免拿签名前缓存冒充验证）。
 *   - 失败/异常（null 结果）不写缓存，下次重试原路径（禁止把失败缓存成空结果）。
 *   - 快照是进程内对象（模块变量）：不落盘、不跨进程、不共享；一次 cmdFlowDone 入口 begin、结束 end。
 *   - SILLYSPEC_FLOW_SNAPSHOT=off → beginFlowSnapshot 返回 null，全部共享读取走原逐次调用；
 *     SILLYSPEC_FLOW_SNAPSHOT_SHADOW=1 → 每次缓存命中额外执行原调用并比对，失配告警并返回 fresh 结果。
 */
import { resolve as resolvePath } from 'node:path'
import { gitQuiet, safeGit, readGitStatusZ, readGitNameOnlyZ, parseGitStatusZ, gitRead } from './git-helper.js'

const ENV_OFF = 'SILLYSPEC_FLOW_SNAPSHOT'
const ENV_SHADOW = 'SILLYSPEC_FLOW_SNAPSHOT_SHADOW'
const STATUS_ARGS = ['status', '--porcelain=v1', '-z', '--untracked-files=all']
const COMMIT_LOG_ARGS = ['log', '--name-only', '--format=%x00%H%x1f%an%x1f%ae%x1f%s%x1f%b%x1e']
const READ_TIMEOUT_MS = 30000

/** 快照开关：SILLYSPEC_FLOW_SNAPSHOT=off 时整条回退原逐次 git 调用。 */
export function flowSnapshotEnabled(env = process.env) {
  return String((env && env[ENV_OFF]) || '').trim().toLowerCase() !== 'off'
}

/** shadow 对照开关：SILLYSPEC_FLOW_SNAPSHOT_SHADOW=1 时命中另跑原调用比对、失配返回 fresh。 */
export function flowSnapshotShadow(env = process.env) {
  return String((env && env[ENV_SHADOW]) || '').trim() === '1'
}

function normCwd(cwd) {
  try {
    const abs = resolvePath(String(cwd || '.'))
    return process.platform === 'win32' ? abs.toLowerCase() : abs
  } catch { return String(cwd || '') }
}

/** 当前活跃快照（进程内单例；begin 建立、end 清空）。 */
let _active = null

export function getActiveFlowSnapshot() { return _active }
export function endFlowSnapshot() { _active = null }

function activeSnapshotFor(cwd) {
  if (!_active) return null
  if (!flowSnapshotEnabled()) return null
  return _active.cwdNorm === normCwd(cwd) ? _active : null
}

/**
 * 建立快照并设为活跃（cmdFlowDone 入口调用）。
 * SILLYSPEC_FLOW_SNAPSHOT=off → 清空活跃快照并返回 null（全部走原路径）。
 * @returns {object|null}
 */
export function beginFlowSnapshot({ cwd, specBase = null, change = null, baseline = null, env = process.env } = {}) {
  if (!flowSnapshotEnabled(env)) { _active = null; return null }
  try { _active = createFlowSnapshot({ cwd, specBase, change, baseline, env }) } catch { _active = null }
  return _active
}

/**
 * 创建读快照对象（不设为活跃；beginFlowSnapshot 内部使用，测试可直调）。
 * @param {{ cwd: string, specBase?: string|null, change?: string|null, baseline?: string|null, env?: object, onEvent?: Function }} opts
 */
export function createFlowSnapshot({ cwd, specBase = null, change = null, baseline = null, env = process.env, onEvent = null } = {}) {
  const absCwd = resolvePath(String(cwd || '.'))
  const state = {
    cwd: absCwd,
    cwdNorm: normCwd(absCwd),
    specBase: specBase || null,
    change: change || null,
    baseline: baseline || null,
    shadow: flowSnapshotShadow(env),
    caches: {
      head: { fetched: false, value: null },
      statusRaw: { fetched: false, value: null },
      log: new Map(),
      nameOnly: new Map(),
      nameStatus: new Map(),
    },
    telemetry: { hits: 0, misses: 0, shadowMismatch: 0, invalidations: [], events: [] },
  }
  const emit = (type, detail = {}) => {
    try { state.telemetry.events.push({ type, ...detail }) } catch { /* 观测面失败不影响本体 */ }
    try { if (typeof onEvent === 'function') onEvent({ type, ...detail }) } catch { /* 观测面失败不影响本体 */ }
  }
  const isNullish = (v) => v === null || v === undefined
  const jsonEq = (a, b) => { try { return JSON.stringify(a ?? null) === JSON.stringify(b ?? null) } catch { return false } }

  const snapshot = {
    cwd: state.cwd,
    specBase: state.specBase,
    change: state.change,
    baseline: state.baseline,
    cwdNorm: state.cwdNorm,
    get shadow() { return state.shadow },
    get telemetry() { return state.telemetry },

    /** 当前 HEAD（缓存；失败不缓存、下次重试）。 */
    head() {
      if (state.caches.head.fetched) {
        const cached = state.caches.head.value
        if (state.shadow) {
          const fresh = gitQuiet(state.cwd, ['rev-parse', 'HEAD'])
          if (fresh !== cached) {
            state.telemetry.shadowMismatch++
            try { console.warn('[flow-snapshot] shadow 对照不一致（head）——返回 fresh 结果') } catch { /* ignore */ }
            emit('shadow_mismatch', { bucket: 'head' })
            if (!isNullish(fresh)) { state.caches.head.value = fresh }
            return fresh
          }
        }
        state.telemetry.hits++
        return cached
      }
      const v = gitQuiet(state.cwd, ['rev-parse', 'HEAD'])
      state.telemetry.misses++
      if (!isNullish(v)) { state.caches.head.fetched = true; state.caches.head.value = v }
      return v
    },

    /** 从已进行的 fresh 读取（如 rev-parse 合并调用）播种 head 缓存（不覆盖已缓存值）。 */
    noteHead(head) {
      if (typeof head !== 'string' || !head.trim()) return
      if (!state.caches.head.fetched) { state.caches.head.fetched = true; state.caches.head.value = head.trim() }
    },

    /** status --porcelain=v1 -z --untracked-files=all 原始文本（缓存；失败不缓存）。 */
    statusRaw({ timeout = READ_TIMEOUT_MS } = {}) {
      if (state.caches.statusRaw.fetched) {
        const cached = state.caches.statusRaw.value
        if (state.shadow) {
          const fresh = safeGit(state.cwd, STATUS_ARGS, { trim: false, timeout }).value
          if (fresh !== cached) {
            state.telemetry.shadowMismatch++
            try { console.warn('[flow-snapshot] shadow 对照不一致（statusRaw）——返回 fresh 结果') } catch { /* ignore */ }
            emit('shadow_mismatch', { bucket: 'statusRaw' })
            if (!isNullish(fresh)) state.caches.statusRaw.value = fresh
            return fresh
          }
        }
        state.telemetry.hits++
        return cached
      }
      const r = safeGit(state.cwd, STATUS_ARGS, { trim: false, timeout })
      state.telemetry.misses++
      if (r.value !== null) { state.caches.statusRaw.fetched = true; state.caches.statusRaw.value = r.value }
      return r.value
    },

    /** 通用 Map 桶缓存（键 = range|head；shadow 命中时对照 fresh 调用，失配返回 fresh 并更新缓存）。 */
    cachedMapRead(bucket, key, fetch) {
      const map = state.caches[bucket]
      if (!map) throw new Error(`flow-snapshot: unknown bucket ${bucket}`)
      if (map.has(key)) {
        const cached = map.get(key)
        if (state.shadow) {
          let fresh
          try { fresh = fetch() } catch { fresh = null }
          if (!jsonEq(fresh, cached)) {
            state.telemetry.shadowMismatch++
            try { console.warn(`[flow-snapshot] shadow 对照不一致（${bucket}）——返回 fresh 结果`) } catch { /* ignore */ }
            emit('shadow_mismatch', { bucket })
            if (!isNullish(fresh)) map.set(key, fresh)
            return fresh
          }
        }
        state.telemetry.hits++
        return cached
      }
      let v
      try { v = fetch() } catch { v = null }
      state.telemetry.misses++
      if (!isNullish(v)) map.set(key, v)
      return v
    },

    /** 基线窗口 COMMIT_LOG 原始文本（键 = range|head）。 */
    commitLogText(range, fetch) {
      return snapshot.cachedMapRead('log', `${range}|${snapshot.head()}`, fetch)
    },

    /** 基线窗口 diff --name-only -z 解析后的路径数组（键 = range|head）。 */
    diffNameOnlyPaths(range, fetch) {
      return snapshot.cachedMapRead('nameOnly', `${range}|${snapshot.head()}`, fetch)
    },

    /** 基线窗口 diff --name-status -z -M 原始文本（键 = range|head）。 */
    nameStatusRaw(range, fetch) {
      return snapshot.cachedMapRead('nameStatus', `${range}|${snapshot.head()}`, fetch)
    },

    /**
     * 签名通过通知（noteFlowSnapshotSignature 调）：head 刷新为签名值；head 与缓存不同则清 log/diff 缓存；
     * 无论 head 是否变都清 status 缓存（签名只证明此刻状态，后续读取必须重新取值）。
     */
    noteSignature({ head } = {}) {
      const prev = state.caches.head.fetched ? state.caches.head.value : null
      const next = typeof head === 'string' && head.trim() ? head.trim() : null
      if (next !== null) { state.caches.head.fetched = true; state.caches.head.value = next }
      const headChanged = prev !== next
      const cleared = []
      if (state.caches.statusRaw.fetched) cleared.push('statusRaw')
      state.caches.statusRaw.fetched = false
      state.caches.statusRaw.value = null
      if (headChanged) {
        for (const k of ['log', 'nameOnly', 'nameStatus']) {
          if (state.caches[k].size > 0) cleared.push(k)
          state.caches[k].clear()
        }
      }
      state.telemetry.invalidations.push({ at: new Date().toISOString(), reason: 'signature', headChanged, cleared })
      emit('signature', { headChanged, cleared })
    },

    /** 整快照失效（测试/显式失效入口）。 */
    invalidate(reason = 'manual') {
      state.caches.head.fetched = false; state.caches.head.value = null
      state.caches.statusRaw.fetched = false; state.caches.statusRaw.value = null
      state.caches.log.clear(); state.caches.nameOnly.clear(); state.caches.nameStatus.clear()
      state.telemetry.invalidations.push({ at: new Date().toISOString(), reason })
      emit('invalidate', { reason })
    },
  }
  return snapshot
}

// ── 共享读取（活跃快照命中走缓存；无快照 / 关闭开关 / cwd 不匹配 → 原逐次 git 调用，逐字同旧） ──

/** rev-parse HEAD（trim 文本或 null）。 */
export function sharedHead(cwd) {
  const snap = activeSnapshotFor(cwd)
  if (!snap) return gitQuiet(cwd, ['rev-parse', 'HEAD'])
  return snap.head()
}

/** 播种快照 head 缓存（change-ownership 的 rev-parse 合并调用成功后调用；无快照/不匹配时 no-op）。 */
export function noteFlowSnapshotHead(cwd, head) {
  const snap = activeSnapshotFor(cwd)
  if (!snap) return
  try { snap.noteHead(head) } catch { /* no-op */ }
}

/** status --porcelain=v1 -z --untracked-files=all 原始文本（null=读取失败）。 */
export function sharedStatusRaw(cwd, opts = {}) {
  const snap = activeSnapshotFor(cwd)
  if (!snap) return safeGit(cwd, STATUS_ARGS, { trim: false, timeout: opts.timeout ?? READ_TIMEOUT_MS }).value
  return snap.statusRaw(opts)
}

/** status 解析后条目数组（= readGitStatusZ 语义；快照命中时解析缓存文本）。 */
export function snapshotStatusZ(cwd, opts = {}) {
  const snap = activeSnapshotFor(cwd)
  if (!snap) return readGitStatusZ(cwd, opts)
  const raw = snap.statusRaw(opts)
  if (raw === null) return null
  return parseGitStatusZ(raw)
}

/** 基线窗口 COMMIT_LOG 原始文本（null=读取失败）。opts.trim=true 时返回 trim 后文本（同 gitQuiet 缺省）。 */
export function sharedCommitLogText(cwd, range, opts = {}) {
  const r = String(range)
  const fetch = () => safeGit(cwd, [...COMMIT_LOG_ARGS, r], { trim: opts.trim === true, timeout: opts.timeout }).value
  const snap = activeSnapshotFor(cwd)
  if (!snap) return fetch()
  const v = snap.commitLogText(r, () => safeGit(cwd, [...COMMIT_LOG_ARGS, r], { trim: false, timeout: opts.timeout }).value)
  if (v === null || opts.trim !== true) return v
  return String(v).trim()
}

/** 基线窗口 diff --name-only -z → 路径数组（null=读取失败）。 */
export function sharedDiffNameOnlyPaths(cwd, range, opts = {}) {
  const r = String(range)
  const fetch = () => readGitNameOnlyZ(cwd, ['diff', '--name-only', '-z', r], { timeout: opts.timeout })
  const snap = activeSnapshotFor(cwd)
  if (!snap) return fetch()
  return snap.diffNameOnlyPaths(r, fetch)
}

/** 基线窗口 diff --name-only -z → gitRead 形态 { ok, value }（hunk 归属门 fail-closed 读侧用）。 */
export function sharedDiffNameOnlyRead(cwd, range) {
  const r = String(range)
  const snap = activeSnapshotFor(cwd)
  if (!snap) return gitRead(cwd, ['diff', '--name-only', '-z', r], { trim: false })
  const paths = snap.diffNameOnlyPaths(r, () => readGitNameOnlyZ(cwd, ['diff', '--name-only', '-z', r]))
  if (paths === null) return { ok: false, error: null }
  return { ok: true, value: paths.join('\0') }
}

/** 基线窗口 diff --name-status -z -M 原始文本（null=读取失败）。 */
export function sharedNameStatusRaw(cwd, range, opts = {}) {
  const r = String(range)
  const fetch = () => safeGit(cwd, ['diff', '--name-status', '-z', '-M', r], { trim: false, timeout: opts.timeout }).value
  const snap = activeSnapshotFor(cwd)
  if (!snap) return fetch()
  return snap.nameStatusRaw(r, fetch)
}

/**
 * 已提交删除面路径数组（collectDeletedFace 的 diff 半边）。
 * 快照开启时由同一窗口的 `--name-status -z -M` 结果按 `D` 状态派生（rename R 不计 D，与
 * `--diff-filter=D` 输出集合一致）；无快照/关闭时回退原 `--diff-filter=D` 调用。
 */
export function sharedDeletedPaths(cwd, baseline, opts = {}) {
  const range = `${baseline}..HEAD`
  const snap = activeSnapshotFor(cwd)
  if (!snap) return readGitNameOnlyZ(cwd, ['diff', '--name-only', '-z', '--diff-filter=D', range], { timeout: opts.timeout })
  const raw = sharedNameStatusRaw(cwd, range, opts)
  if (raw === null) return null
  const parts = String(raw).split('\0')
  const out = []
  for (let i = 0; i < parts.length;) {
    const st = parts[i]
    if (!st) { i++; continue }
    if ((st[0] === 'R' || st[0] === 'C') && i + 2 < parts.length) { i += 3; continue }
    if (st[0] === 'D' && i + 1 < parts.length && parts[i + 1]) out.push(parts[i + 1])
    i += 2
  }
  return out
}

/**
 * 签名通过通知（flow-preflight.ownershipSnapshotSig 成功后调用）：
 * 刷新快照 head、清 status 缓存（head 变则清 log/diff 缓存）。无快照/不匹配时 no-op。
 */
export function noteFlowSnapshotSignature({ cwd, head, entries } = {}) {
  const snap = activeSnapshotFor(cwd)
  if (!snap) return
  try { snap.noteSignature({ head, entryCount: Array.isArray(entries) ? entries.length : null }) } catch { /* no-op */ }
}

export default {
  flowSnapshotEnabled, flowSnapshotShadow, createFlowSnapshot, beginFlowSnapshot, endFlowSnapshot,
  getActiveFlowSnapshot, sharedHead, noteFlowSnapshotHead, sharedStatusRaw, snapshotStatusZ,
  sharedCommitLogText, sharedDiffNameOnlyPaths, sharedDiffNameOnlyRead, sharedNameStatusRaw,
  sharedDeletedPaths, noteFlowSnapshotSignature,
}

// 2026-12-30-cli-tick-hint-and-review-prompt-slim own 最终态刷新：本文件属 baseline 后他侧 flow-snapshot-dedup 接线面——隔离验证输入快照按本变更 own 物化时需含 HEAD 版（否则 flow-snapshot 等价性断言 A1/A2/A7 在快照内失效）。
