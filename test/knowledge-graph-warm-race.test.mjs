/**
 * knowledge-graph-warm-race.test.mjs — 图谱 warm 单飞锁与子进程收尾
 * （2026-12-31-flow-start-knowledge-perf FR-01/FR-02）
 *
 * 覆盖：
 *   ① ensureGraphRefresh 单飞锁：首调 spawn + 落锁，并发第二调 skipped(refresh-in-flight) 不重复 spawn；
 *   ② 陈旧锁回收（>15min 可回收）后重新 spawn；spawn 失败自动删锁（下轮可重试）；
 *      逃生阀（GRAPH_WARM_BG=0 / HOT_CACHE=off）skipped 不落锁；
 *   ③ 子侧 warmGraphCacheFromEnv：持有锁标记时 finally 删锁；marker 增 attempts/converged/fingerprint 字段；
 *   ④ 竞态语义：rebuildKnowledgeCache 指纹不稳定不覆盖既有缓存（主测试文件另有注入式用例）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'

const {
  ensureGraphRefresh, warmGraphCacheFromEnv,
  WARM_MARKER_FILENAME, WARM_LOCK_FILENAME,
} = await import('../src/knowledge-graph-warm.js')

function fakeChild() {
  const c = new EventEmitter()
  c.pid = 5555
  c.unref = () => {}
  return c
}
function capturingSpawn(child = fakeChild()) {
  const impl = (cmd, args, opts) => { impl.calls.push({ cmd, args, opts }); return child }
  impl.calls = []
  return impl
}
function cleanEnv() {
  const e = { ...process.env }
  delete e.SILLYSPEC_GRAPH_WARM_BG
  delete e.SILLYSPEC_HOT_CACHE
  return e
}
function mkSpec() {
  const spec = mkdtempSync(join(tmpdir(), 'gw-race-'))
  mkdirSync(join(spec, 'knowledge', 'decisions'), { recursive: true })
  writeFileSync(join(spec, 'knowledge', 'INDEX.md'), '# I\n\n## Decisions\n- d → [d](decisions/x.md)\n')
  writeFileSync(join(spec, 'knowledge', 'decisions', 'x.md'), '## D-0001@v1 x\n状态：implemented\n')
  return spec
}

test('ensureGraphRefresh 单飞锁：首调 spawn 落锁，并发第二调 skipped(refresh-in-flight) 不重复 spawn', async () => {
  const spec = mkSpec()
  try {
    const sp = capturingSpawn()
    const r1 = await ensureGraphRefresh(spec, { spawnImpl: sp, env: cleanEnv() })
    assert.equal(r1.status, 'spawned')
    assert.equal(sp.calls.length, 1)
    assert.equal(sp.calls[0].opts.env.SILLYSPEC_GRAPH_WARM_LOCKED, '1', '锁持有标记经 env 传给子进程')
    const lockPath = join(spec, '.runtime', 'cache', WARM_LOCK_FILENAME)
    assert.ok(existsSync(lockPath), '单飞锁文件已落盘')
    const r2 = await ensureGraphRefresh(spec, { spawnImpl: sp, env: cleanEnv() })
    assert.equal(r2.status, 'skipped')
    assert.equal(r2.reason, 'refresh-in-flight')
    assert.equal(sp.calls.length, 1, '锁占用期不重复 spawn')
  } finally { rmSync(spec, { recursive: true, force: true }) }
})

test('ensureGraphRefresh 陈旧锁（>15min）可回收并重新 spawn', async () => {
  const spec = mkSpec()
  try {
    const sp = capturingSpawn()
    await ensureGraphRefresh(spec, { spawnImpl: sp, env: cleanEnv() })
    const lockPath = join(spec, '.runtime', 'cache', WARM_LOCK_FILENAME)
    const old = new Date(Date.now() - 20 * 60 * 1000)
    utimesSync(lockPath, old, old)
    const r2 = await ensureGraphRefresh(spec, { spawnImpl: sp, env: cleanEnv() })
    assert.equal(r2.status, 'spawned', '陈旧锁回收后重新 spawn')
    assert.equal(sp.calls.length, 2)
  } finally { rmSync(spec, { recursive: true, force: true }) }
})

test('ensureGraphRefresh spawn 失败自动删锁（下次可重试）', async () => {
  const spec = mkSpec()
  try {
    const failSpawn = () => { throw new Error('EPERM spawn') }
    const r1 = await ensureGraphRefresh(spec, { spawnImpl: failSpawn, env: cleanEnv() })
    assert.equal(r1.status, 'failed')
    const lockPath = join(spec, '.runtime', 'cache', WARM_LOCK_FILENAME)
    assert.equal(existsSync(lockPath), false, 'spawn 失败不遗留锁')
    const sp = capturingSpawn()
    const r2 = await ensureGraphRefresh(spec, { spawnImpl: sp, env: cleanEnv() })
    assert.equal(r2.status, 'spawned', '无锁残留可再次 spawn')
  } finally { rmSync(spec, { recursive: true, force: true }) }
})

test('ensureGraphRefresh 逃生阀 skipped 且不落锁', async () => {
  const spec = mkSpec()
  try {
    const sp = capturingSpawn()
    const r1 = await ensureGraphRefresh(spec, { spawnImpl: sp, env: { ...cleanEnv(), SILLYSPEC_GRAPH_WARM_BG: '0' } })
    assert.equal(r1.status, 'skipped')
    assert.equal(r1.reason, 'SILLYSPEC_GRAPH_WARM_BG=0')
    const r2 = await ensureGraphRefresh(spec, { spawnImpl: sp, env: { ...cleanEnv(), SILLYSPEC_HOT_CACHE: 'off' } })
    assert.equal(r2.status, 'skipped')
    assert.equal(r2.reason, 'SILLYSPEC_HOT_CACHE=off')
    assert.equal(sp.calls.length, 0)
    assert.equal(existsSync(join(spec, '.runtime', 'cache', WARM_LOCK_FILENAME)), false, 'skipped 不落锁')
  } finally { rmSync(spec, { recursive: true, force: true }) }
})

test('warmGraphCacheFromEnv 持锁子侧：标记收尾删锁 + marker 增 attempts/converged/fingerprint', async () => {
  const spec = mkSpec()
  try {
    const lockPath = join(spec, '.runtime', 'cache', WARM_LOCK_FILENAME)
    mkdirSync(join(spec, '.runtime', 'cache'), { recursive: true })
    writeFileSync(lockPath, JSON.stringify({ pid: 1, at: new Date().toISOString() }))
    const r = await warmGraphCacheFromEnv({ SILLYSPEC_GRAPH_WARM_SPEC_ROOT: spec, SILLYSPEC_GRAPH_WARM_LOCKED: '1' })
    assert.equal(r.ok, true, `warm 成功（${r.error || ''}）`)
    assert.equal(r.attempts, 1, '稳定输入一次收敛')
    assert.equal(r.converged, true)
    assert.match(String(r.fingerprint), /^[0-9a-f]{16}$/, 'marker 记指纹 sha256 前 16 位')
    assert.equal(existsSync(lockPath), false, '持锁子进程 finally 删锁')
    const marker = JSON.parse(readFileSync(join(spec, '.runtime', 'cache', WARM_MARKER_FILENAME), 'utf-8'))
    assert.equal(marker.attempts, 1)
    assert.equal(marker.converged, true)
    assert.match(String(marker.fingerprint), /^[0-9a-f]{16}$/)
    assert.ok(marker.nodeCount > 0)
  } finally { rmSync(spec, { recursive: true, force: true }) }
})

test('warmGraphCacheFromEnv 非持锁（归档链直调）不误删他人锁', async () => {
  const spec = mkSpec()
  try {
    const lockPath = join(spec, '.runtime', 'cache', WARM_LOCK_FILENAME)
    mkdirSync(join(spec, '.runtime', 'cache'), { recursive: true })
    writeFileSync(lockPath, JSON.stringify({ pid: 1, at: new Date().toISOString() }))
    const r = await warmGraphCacheFromEnv({ SILLYSPEC_GRAPH_WARM_SPEC_ROOT: spec })
    assert.equal(r.ok, true)
    assert.ok(existsSync(lockPath), '无 SILLYSPEC_GRAPH_WARM_LOCKED 标记不删锁（不误删他人单飞锁）')
  } finally { rmSync(spec, { recursive: true, force: true }) }
})

test('warm 子进程真实链路：spawn 后缓存落盘且锁被清理', async () => {
  const spec = mkSpec()
  try {
    const r = await ensureGraphRefresh(spec)
    assert.equal(r.status, 'spawned')
    const cachePath = join(spec, '.runtime', 'cache', 'knowledge-graph.json')
    const lockPath = join(spec, '.runtime', 'cache', WARM_LOCK_FILENAME)
    const deadline = Date.now() + 30000
    while ((!existsSync(cachePath) || existsSync(lockPath)) && Date.now() < deadline) {
      await new Promise((res) => setTimeout(res, 100))
    }
    assert.ok(existsSync(cachePath), '真实子进程写缓存落盘')
    assert.equal(existsSync(lockPath), false, '真实子进程收尾删锁')
  } finally { rmSync(spec, { recursive: true, force: true, maxRetries: 5 }) }
})
