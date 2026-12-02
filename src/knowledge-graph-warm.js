/**
 * knowledge-graph-warm.js — 图谱缓存归档后预构建（2026-12-02-knowledge-graph-cache-no-ttl FR-02）
 *
 * 背景：图谱缓存去 TTL 后只在指纹变化时失效，而指纹含 dirStamp(changes/archive)——每次归档
 * 都让下一读者（平台图谱页 / daemon SILLYSPEC_TIMEOUT_MS 30s）付 ~40s 全量重建。本模块把这次
 * 重建挪到归档之后立刻后台做：detached 子进程 fresh 全量重建 + 写缓存 + 写 marker，父进程零等待。
 *
 * 架构（父子同模块，bg-sync.js 同款纪律；父侧/子侧职责分开）：
 * - 父侧 spawnGraphCacheWarm(specRoot, { spawnImpl, env })：逃生阀判定（SILLYSPEC_GRAPH_WARM_BG=0 /
 *   SILLYSPEC_HOT_CACHE=off / 空 specRoot → skipped）→ `node -e` bootstrap（file URL 动态 import 本模块）
 *   → detached + stdio ignore + unref + awaitSpawnSettled（压 libuv 退出竞态，spawn-settle.js）。
 *   返回 { status: 'spawned'|'skipped'|'failed', reason?, error?, pid? }——spawn 异常内部转 failed，
 *   调用方只看状态打日志（fail-soft：预构建失败绝不影响归档）。
 * - 子侧 warmGraphCacheFromEnv()：读 SILLYSPEC_GRAPH_WARM_SPEC_ROOT → rebuildKnowledgeCache（强制
 *   全量，不读热缓存——顺带收敛指纹盲区的深层陈旧）→ 写 <specRoot>/.runtime/cache/knowledge-graph.warm.json
 *   （warmedAt/durationMs/nodeCount/edgeCount/specRoot，WARM_MARKER_FILENAME）。marker 写失败静默。
 *
 * 接线点：run/complete-handlers.js runArchiveChain 归档 rename 成功路径末尾——flow done 归档子步与
 * `run archive --done` 两入口都经它，单点全覆盖。不设单飞锁：CPU 型本地任务并发重复只浪费后台
 * CPU，writeAtomicSync 原子写最后写者胜、载荷按各自指纹自洽（design 并发问②）。
 */
import { spawn } from 'child_process'
import { join } from 'path'
import { writeAtomicSync } from './fs-atomic.js'
import { awaitSpawnSettled } from './spawn-settle.js'

export const WARM_MARKER_FILENAME = 'knowledge-graph.warm.json'
const ENV_SPEC_ROOT = 'SILLYSPEC_GRAPH_WARM_SPEC_ROOT'

/** 子进程 bootstrap：node -e 动态 import 本模块（file URL 精确定位，不依赖 CLI 安装形态）。 */
function buildChildBootstrap() {
  const selfUrl = new URL('./knowledge-graph-warm.js', import.meta.url).href
  return `import(${JSON.stringify(selfUrl)}).then(m=>m.warmGraphCacheFromEnv()).catch(e=>{console.error('[graph-warm] 预构建进程异常退出:',(e&&e.message)||e);process.exit(1)});`
}

/**
 * 父侧入口：spawn detached 子进程预构建图谱缓存。
 * @returns {Promise<{status:'spawned'|'skipped'|'failed', reason?:string, error?:string, pid?:number|null}>} 永不 reject
 */
export async function spawnGraphCacheWarm(specRoot, { spawnImpl = spawn, env = process.env } = {}) {
  try {
    if (!specRoot) return { status: 'skipped', reason: 'no-spec-root' }
    if (env.SILLYSPEC_GRAPH_WARM_BG === '0') return { status: 'skipped', reason: 'SILLYSPEC_GRAPH_WARM_BG=0' }
    if (env.SILLYSPEC_HOT_CACHE === 'off') return { status: 'skipped', reason: 'SILLYSPEC_HOT_CACHE=off' }
    const child = spawnImpl(process.execPath, ['-e', buildChildBootstrap()], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...env, [ENV_SPEC_ROOT]: String(specRoot) },
    })
    child.unref?.()
    await awaitSpawnSettled(child)
    return { status: 'spawned', pid: child?.pid ?? null }
  } catch (e) {
    return { status: 'failed', error: (e && e.message) || String(e) }
  }
}

/**
 * 子侧入口（bootstrap 调用）：按 env 的 specRoot 强制重建并写 marker。
 * @returns {Promise<{ok:boolean, warmedAt?:string, durationMs?:number, nodeCount?:number, edgeCount?:number, specRoot?:string, error?:string}>} 永不 reject
 */
export async function warmGraphCacheFromEnv(env = process.env) {
  const specRoot = env[ENV_SPEC_ROOT]
  if (!specRoot) return { ok: false, error: `missing ${ENV_SPEC_ROOT}` }
  const t0 = Date.now()
  try {
    const { rebuildKnowledgeCache } = await import('./knowledge-graph.js')
    const graph = rebuildKnowledgeCache(specRoot)
    const result = {
      warmedAt: new Date(t0).toISOString(),
      durationMs: Date.now() - t0,
      nodeCount: graph.stats.nodeCount,
      edgeCount: graph.stats.edgeCount,
      specRoot: String(specRoot),
    }
    try {
      writeAtomicSync(join(specRoot, '.runtime', 'cache', WARM_MARKER_FILENAME), JSON.stringify(result) + '\n')
    } catch { /* marker 写失败静默（best-effort 可观测面，缓存已落盘） */ }
    return { ok: true, ...result }
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) }
  }
}
