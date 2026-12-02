/**
 * knowledge-graph-warm.test.mjs — 图谱缓存归档后预构建
 * （2026-12-02-knowledge-graph-cache-no-ttl FR-02）
 *
 * 覆盖验收面：
 *   ① 父侧 spawnGraphCacheWarm：detached+unref+`node -e` bootstrap 参数契约、specRoot 经 env 透传；
 *   ② 逃生阀 SILLYSPEC_GRAPH_WARM_BG=0 / SILLYSPEC_HOT_CACHE=off / 空 specRoot → skipped 零 spawn；
 *   ③ spawnImpl 抛异常 → status=failed 不抛出（fail-soft 契约）；
 *   ④ runArchiveChain 接线：归档成功后 graphWarmImpl 恰调用一次且参数=specBase；实现抛异常归档照常成功；
 *      缺省（不注入）路径真实 spawn——marker 落盘 + 「已触发」日志（接线首版漏 await 的回归钉）；
 *   ⑤ 真子进程冒烟：bootstrap 真能跑——marker 落盘 + 缓存落盘 + 后续 buildKnowledgeGraph 命中不重写。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'

const { spawnGraphCacheWarm, WARM_MARKER_FILENAME } = await import('../src/knowledge-graph-warm.js')
const { runArchiveChain } = await import('../src/run/complete-handlers.js')
const { buildKnowledgeGraph } = await import('../src/knowledge-graph.js')

/** 最小 child 形态：无 once（awaitSpawnSettled 直接放行）、记录 unref 调用。 */
function fakeChild() {
  const c = new EventEmitter()
  c.pid = 4242
  c.unref = () => { c._unrefed = true }
  return c
}
function capturingSpawn(child) {
  const impl = (cmd, args, opts) => { impl.calls.push({ cmd, args, opts }); return child }
  impl.calls = []
  return impl
}
/** 逃生阀全清的 env 副本（宿主进程可能带 off）。 */
function cleanEnv() {
  const e = { ...process.env }
  delete e.SILLYSPEC_GRAPH_WARM_BG
  delete e.SILLYSPEC_HOT_CACHE
  return e
}

function makeArchiveFixture() {
  const root = mkdtempSync(join(tmpdir(), 'gw-'))
  const specBase = join(root, '.sillyspec')
  const srcDir = join(specBase, 'changes', 'c1')
  mkdirSync(srcDir, { recursive: true })
  writeFileSync(join(srcDir, 'plan.md'), '# plan\n')
  const destDir = join(specBase, 'changes', 'archive', '2026-12-02-c1')
  const pm = { unregisterChange() {} }
  return { root, specBase, srcDir, destDir, pm }
}

test('spawnGraphCacheWarm: detached + unref + node -e bootstrap 参数契约', async () => {
  const child = fakeChild()
  const sp = capturingSpawn(child)
  const r = await spawnGraphCacheWarm(join(tmpdir(), 'x', '.sillyspec'), { spawnImpl: sp, env: cleanEnv() })
  assert.equal(r.status, 'spawned')
  assert.equal(r.pid, 4242)
  assert.equal(sp.calls.length, 1, '恰 spawn 一次')
  const { cmd, args, opts } = sp.calls[0]
  assert.equal(cmd, process.execPath, '用当前 node 可执行文件（不依赖 CLI 安装形态）')
  assert.equal(args[0], '-e')
  assert.match(args[1], /knowledge-graph-warm\.js/, 'bootstrap 动态 import 本模块（file URL）')
  assert.match(args[1], /warmGraphCacheFromEnv/, 'bootstrap 进入子侧入口')
  assert.equal(opts.detached, true, 'detached（父进程退出不带走子进程）')
  assert.equal(opts.stdio, 'ignore', '子进程输出不进父进程')
  assert.equal(opts.windowsHide, true)
  assert.equal(opts.env.SILLYSPEC_GRAPH_WARM_SPEC_ROOT, join(tmpdir(), 'x', '.sillyspec'), 'specRoot 经 env 透传')
  assert.equal(child._unrefed, true, 'unref 已调用')
})

test('逃生阀 → skipped 零 spawn（GRAPH_WARM_BG=0 / HOT_CACHE=off / 空 specRoot）', async () => {
  const sp = capturingSpawn(fakeChild())
  const r1 = await spawnGraphCacheWarm('/x', { spawnImpl: sp, env: { ...cleanEnv(), SILLYSPEC_GRAPH_WARM_BG: '0' } })
  assert.equal(r1.status, 'skipped')
  assert.equal(r1.reason, 'SILLYSPEC_GRAPH_WARM_BG=0')
  const r2 = await spawnGraphCacheWarm('/x', { spawnImpl: sp, env: { ...cleanEnv(), SILLYSPEC_HOT_CACHE: 'off' } })
  assert.equal(r2.status, 'skipped')
  assert.equal(r2.reason, 'SILLYSPEC_HOT_CACHE=off')
  const r3 = await spawnGraphCacheWarm('', { spawnImpl: sp, env: cleanEnv() })
  assert.equal(r3.status, 'skipped')
  assert.equal(sp.calls.length, 0, '三种 skipped 形态均不 spawn')
})

test('spawnImpl 抛异常 → status=failed 不抛出（fail-soft）', async () => {
  const r = await spawnGraphCacheWarm('/x', { spawnImpl: () => { throw new Error('EPERM spawn') }, env: cleanEnv() })
  assert.equal(r.status, 'failed')
  assert.match(r.error, /EPERM/)
})

test('runArchiveChain 归档成功后 graphWarmImpl 恰调用一次（参数=specBase）', async () => {
  const { root, specBase, srcDir, destDir, pm } = makeArchiveFixture()
  try {
    const calls = []
    await runArchiveChain({
      pm, cwd: root, specBase, changeName: 'c1', srcDir, destDir,
      graphWarmImpl: async (s) => { calls.push(s); return { status: 'spawned', pid: 1 } },
    })
    assert.equal(existsSync(srcDir), false, '源目录已搬走（归档不受预构建影响）')
    assert.equal(existsSync(join(destDir, 'plan.md')), true, '归档目录就位')
    assert.deepEqual(calls, [specBase], 'graphWarmImpl 恰调用一次且参数=specBase（归档写盘后）')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('graphWarmImpl 抛异常 / 返回 failed → 归档照常成功、不抛出', async () => {
  for (const impl of [async () => { throw new Error('boom') }, async () => ({ status: 'failed', error: 'spawn ENOENT' })]) {
    const { root, specBase, srcDir, destDir, pm } = makeArchiveFixture()
    try {
      await runArchiveChain({ pm, cwd: root, specBase, changeName: 'c1', srcDir, destDir, graphWarmImpl: impl })
      assert.equal(existsSync(srcDir), false, '源目录已搬走')
      assert.equal(existsSync(join(destDir, 'plan.md')), true, '归档目录就位（预构建失败不阻断归档）')
    } finally { rmSync(root, { recursive: true, force: true }) }
  }
})

test('runArchiveChain 不注入 graphWarmImpl → 真实路径 spawn（marker 落盘 + 「已触发」日志）', async () => {
  // 缺省路径必须真触发：实证坑——接线首版三元 else 分支漏 await，返回 Promise 使 status 恒
  // undefined 走静默分支，注入用例全绿却从未真正 spawn；本用例是缺省路径的唯一客观证据。
  const { root, specBase, srcDir, destDir, pm } = makeArchiveFixture()
  try {
    mkdirSync(join(specBase, 'knowledge'), { recursive: true })
    writeFileSync(join(specBase, 'knowledge', 'INDEX.md'), '# I\n')
    const lines = []
    const origLog = console.log
    console.log = (...a) => lines.push(a.join(' '))
    try {
      await runArchiveChain({ pm, cwd: root, specBase, changeName: 'c1', srcDir, destDir })
    } finally { console.log = origLog }
    assert.ok(lines.some((l) => l.includes('图谱缓存后台预构建已触发')), '归档链打了「已触发」日志（status=spawned）')
    const markerPath = join(specBase, '.runtime', 'cache', WARM_MARKER_FILENAME)
    const deadline = Date.now() + 30000
    while (!existsSync(markerPath) && Date.now() < deadline) await new Promise((res) => setTimeout(res, 100))
    assert.ok(existsSync(markerPath), '缺省路径子进程 marker 落盘（真实 spawn 发生）')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('真子进程冒烟：marker 落盘 + 缓存落盘 + 后续 build 命中不重写', async () => {
  const specBase = mkdtempSync(join(tmpdir(), 'gw-real-'))
  try {
    mkdirSync(join(specBase, 'knowledge', 'decisions'), { recursive: true })
    writeFileSync(join(specBase, 'knowledge', 'INDEX.md'), '# I\n\n## Decisions\n- d → [d](decisions/x.md)\n')
    writeFileSync(join(specBase, 'knowledge', 'decisions', 'x.md'), '## D-0001@v1 x\n状态：implemented\n')
    const cacheDir = join(specBase, '.runtime', 'cache')
    assert.equal(existsSync(join(cacheDir, 'knowledge-graph.json')), false, '前置：缓存目录为空（冷）')
    const r = await spawnGraphCacheWarm(specBase, { env: cleanEnv() })
    assert.equal(r.status, 'spawned')
    const markerPath = join(cacheDir, WARM_MARKER_FILENAME)
    const deadline = Date.now() + 30000
    while (!existsSync(markerPath) && Date.now() < deadline) await new Promise((res) => setTimeout(res, 100))
    assert.ok(existsSync(markerPath), 'marker 在限时内落盘（bootstrap 真能跑）')
    const m = JSON.parse(readFileSync(markerPath, 'utf-8'))
    assert.equal(m.specRoot, specBase, 'marker 记录 specRoot')
    assert.ok(m.nodeCount > 0, `marker 记录 nodeCount>0（实得 ${m.nodeCount}）`)
    assert.equal(typeof m.durationMs, 'number')
    assert.ok(typeof m.warmedAt === 'string' && m.warmedAt.length > 0)
    const cachePath = join(cacheDir, 'knowledge-graph.json')
    assert.ok(existsSync(cachePath), '缓存文件落盘')
    const savedAt = JSON.parse(readFileSync(cachePath, 'utf-8')).savedAt
    const g = buildKnowledgeGraph(specBase)
    assert.equal(g.stats.nodeCount, m.nodeCount, '后续 build 命中缓存（节点数与子进程重建一致）')
    assert.equal(JSON.parse(readFileSync(cachePath, 'utf-8')).savedAt, savedAt, '命中未重写（savedAt 不变）')
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})
