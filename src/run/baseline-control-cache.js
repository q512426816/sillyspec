/**
 * baseline-control-cache.js — 基线-only 对照结果缓存（2026-12-30-closeout-verify-cost FR-03）。
 *
 * 背景：失败归属（P0-4）在隔离输入失败时构建「基线-only 对照快照」重跑对照项（test/lint）做
 * 失败签名集合差分。基线不变的多轮 flow done（重试/修复重跑）反复重跑同一对照（本仓实测一轮
 * 基线 test 对照 ~200s）。本模块按内容指纹缓存对照结果：命中直接复用，不建快照不跑命令。
 *
 * key 覆盖：基线 tree sha + 对照项集合 + 文件面（gateFaceFiles）摘要 + local.yaml 全文摘要
 * （命令/检查配置）+ lockfile 内容摘要——任一变化即 miss 真跑。
 * 值：仅结构化可复用结果（passed，或 failed 且 parseable 且有签名）；unavailable 等不缓存。
 * revert-own 对照不缓存（依赖 own 面逐轮内容，由调用方保证不走本缓存）。
 * 位置：<runtimeRoot>/cache/baseline-control/<key16>.json；TTL 7 天懒清理（best-effort）。
 * 纯 ESM；缓存读写全部 fail-open（异常按 miss 处理，不阻断归属）。
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

// v2（2026-12-31-verify-own-test-attribution-guard）：v1 条目是「基线对照快照含本变更 own 测试文件」的污染结果
//（own 验收测试同名失败 → added=0 → 误判 B 放行）；修后同 key 的基线对照语义变化（own 面排除），升版令旧条目自然 miss。
const CACHE_VERSION = 2
const STALE_MS = 7 * 24 * 60 * 60 * 1000
const LOCKFILE_NAMES = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lockb', 'bun.lock']

const sha256 = (s) => createHash('sha256').update(s).digest('hex')

/** 缓存开关：SILLYSPEC_BASELINE_CONTROL_CACHE=off/0/false 显式关闭（回退逐轮真跑）。 */
export function baselineControlCacheEnabled(env = process.env) {
  const v = String((env && env.SILLYSPEC_BASELINE_CONTROL_CACHE) || '').toLowerCase()
  return !(v === 'off' || v === '0' || v === 'false')
}

/** 缓存根：<runtimeRoot>/cache/baseline-control；runtimeRoot 不可用回退 tmpdir。 */
export function baselineControlCacheRoot(runtimeRoot) {
  const base = runtimeRoot ? join(runtimeRoot, 'cache') : join(tmpdir(), 'sillyspec-runtime-cache')
  return join(base, 'baseline-control')
}

function digestFile(p) {
  try { return sha256(readFileSync(p)) } catch { return '<absent>' }
}

/**
 * 计算基线对照缓存 key。
 * @param {{ baselineCommit:string, kinds:string[], faceFiles?:string[], specBase?:string, cwd?:string }} opts
 * @returns {string} 64 位 hex sha256
 */
export function computeBaselineControlKey({ baselineCommit, kinds = [], faceFiles = [], specBase = null, cwd = null } = {}) {
  const face = (Array.isArray(faceFiles) ? faceFiles : []).map((f) => String(f).replace(/\\/g, '/')).slice().sort()
  const yamlSha = specBase ? digestFile(join(specBase, 'local.yaml')) : '<nospecbase>'
  let lockSha = '<nolock>'
  if (cwd) {
    const parts = []
    for (const name of LOCKFILE_NAMES) {
      const p = join(cwd, name)
      try { if (statSync(p).isFile()) parts.push(`${name}:${sha256(readFileSync(p))}`) } catch { /* 无此锁文件 */ }
    }
    if (parts.length > 0) lockSha = sha256(parts.join('|'))
  }
  const parts = [
    `v${CACHE_VERSION}`,
    `base:${String(baselineCommit || '')}`,
    `kinds:${[...new Set((Array.isArray(kinds) ? kinds : []).map(String))].sort().join(',')}`,
    `face:${sha256(face.join('\n'))}`,
    `yaml:${yamlSha}`,
    `lock:${lockSha}`,
  ]
  return sha256(parts.join('|'))
}

function entryPaths(runtimeRoot, key) {
  const root = baselineControlCacheRoot(runtimeRoot)
  const name = String(key || '').slice(0, 16)
  return { root, file: join(root, `${name}.json`) }
}

/**
 * 读缓存：命中返回 result（{status, signatures, parseable, reason, parts?}）；坏文件/key 失配/过期 → miss。
 * @returns {{ hit:true, result:object, recordedAt?:string } | { hit:false, reason?:string }}
 */
export function readBaselineControlCache({ runtimeRoot = null, key, now = Date.now() } = {}) {
  try {
    if (!key) return { hit: false, reason: '无 key' }
    const { file } = entryPaths(runtimeRoot, key)
    if (!existsSync(file)) return { hit: false, reason: '无缓存条目' }
    let entry = null
    try { entry = JSON.parse(readFileSync(file, 'utf8')) } catch { return { hit: false, reason: '缓存文件损坏' } }
    if (!entry || entry.v !== CACHE_VERSION || entry.key !== key) return { hit: false, reason: 'key/版本失配' }
    if (typeof entry.recordedAtMs === 'number' && now - entry.recordedAtMs > STALE_MS) return { hit: false, reason: '条目过期' }
    const r = entry.result
    if (!r || typeof r !== 'object') return { hit: false, reason: '结果缺失' }
    if (!(r.status === 'passed' || (r.status === 'failed' && r.parseable === true && Array.isArray(r.signatures) && r.signatures.length > 0))) {
      return { hit: false, reason: '结果不可复用' }
    }
    return {
      hit: true,
      result: {
        status: r.status, signatures: Array.isArray(r.signatures) ? r.signatures : [], parseable: r.parseable !== false, reason: r.reason || '',
        ...(Array.isArray(r.ownContamination) ? { ownContamination: r.ownContamination } : {}),
      },
      recordedAt: entry.recordedAt || null,
    }
  } catch (e) {
    return { hit: false, reason: `读缓存异常：${e && e.message ? e.message : e}` }
  }
}

/**
 * 写缓存（fail-open）：仅 passed / failed+parseable 有签名 可写；原子写（tmp + rename）；同时懒清理过期条目。
 * @returns {{ written:boolean, reason?:string }}
 */
export function writeBaselineControlCache({ runtimeRoot = null, key, result, now = Date.now() } = {}) {
  try {
    if (!key || !result || typeof result !== 'object') return { written: false, reason: '参数缺失' }
    const ok = result.status === 'passed'
      || (result.status === 'failed' && result.parseable === true && Array.isArray(result.signatures) && result.signatures.length > 0)
    if (!ok) return { written: false, reason: '结果不可复用不缓存' }
    const { root, file } = entryPaths(runtimeRoot, key)
    mkdirSync(root, { recursive: true })
    const entry = {
      v: CACHE_VERSION,
      key,
      recordedAt: new Date(now).toISOString(),
      recordedAtMs: now,
      result: {
        status: result.status,
        signatures: Array.isArray(result.signatures) ? result.signatures : [],
        parseable: result.parseable !== false,
        reason: result.reason || '',
        // v2：基线对照快照混入的 own 面文件（归属守卫兜底入参）随条目缓存，命中时不丢
        ...(Array.isArray(result.ownContamination) ? { ownContamination: result.ownContamination } : {}),
      },
    }
    const tmp = `${file}.tmp-${process.pid}-${now.toString(36)}`
    writeFileSync(tmp, JSON.stringify(entry), 'utf8')
    try { renameSync(tmp, file) } catch { try { rmSync(tmp, { force: true }) } catch { /* ignore */ } }
    // TTL 懒清理（best-effort）
    try {
      for (const name of readdirSync(root)) {
        if (!name.endsWith('.json')) continue
        const abs = join(root, name)
        try { if (now - statSync(abs).mtimeMs > STALE_MS) rmSync(abs, { force: true }) } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
    return { written: true }
  } catch (e) {
    return { written: false, reason: `写缓存异常：${e && e.message ? e.message : e}` }
  }
}

export default {
  baselineControlCacheEnabled,
  baselineControlCacheRoot,
  computeBaselineControlKey,
  readBaselineControlCache,
  writeBaselineControlCache,
}
