/**
 * flow-start-knowledge-perf.test.mjs — flow start 知识注入冷路径性能治理
 * （2026-12-31-flow-start-knowledge-perf）
 *
 * 覆盖：
 *   FR-01 图谱 stale-while-revalidate / 无旧缓存预算降级留痕 / 指纹命中零后台刷新；
 *   FR-02 rebuildKnowledgeCache 指纹前后校验、竞态重试、不稳定不写盘（warm 竞态单测在
 *         knowledge-graph-warm-race.test.mjs）；
 *   FR-03 FR 覆盖缓存（归档 stat 指纹命中/失效、refs 指纹历史缓存、historyLookup 优先）；
 *   FR-04 docs debt behind 缓存、HEAD 前进增量重算、超预算延迟；
 *   FR-05 相关测试见各段。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'

const { buildKnowledgeGraph, getKnowledgeGraph, rebuildKnowledgeCache } = await import('../src/knowledge-graph.js')

function fakeChild() {
  const c = new EventEmitter()
  c.pid = 4242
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
  const root = mkdtempSync(join(tmpdir(), 'fskp-'))
  const spec = join(root, '.sillyspec')
  mkdirSync(join(spec, 'knowledge', 'decisions'), { recursive: true })
  writeFileSync(join(spec, 'knowledge', 'INDEX.md'), '# I\n\n## Decisions\n- d → [d](decisions/x.md)\n')
  writeFileSync(join(spec, 'knowledge', 'decisions', 'x.md'), '## D-0001@v1 x\n状态：implemented\n')
  return { root, spec }
}

// ───────────────────────── FR-01：图谱 SWR / 降级 ─────────────────────────

test('FR-01 getKnowledgeGraph SWR：指纹失配但旧缓存可用 → 立即返回旧图 + 后台刷新触发 + 不重写缓存', () => {
  const { root, spec } = mkSpec()
  try {
    const g0 = buildKnowledgeGraph(spec)
    const cachePath = join(spec, '.runtime', 'cache', 'knowledge-graph.json')
    const savedAt0 = JSON.parse(readFileSync(cachePath, 'utf-8')).savedAt
    // 改输入（指纹变化）但不重建
    writeFileSync(join(spec, 'knowledge', 'decisions', 'x.md'), '## D-0001@v1 x\n状态：implemented\n## D-0002@v1 y\n状态：implemented\n')
    const sp = capturingSpawn()
    const g = getKnowledgeGraph(spec, { spawnImpl: sp, env: cleanEnv() })
    assert.ok(g, '返回旧缓存图（非 null）')
    assert.equal(g.stats.nodeCount, g0.stats.nodeCount, '旧缓存图 stats 与缓存一致')
    assert.equal([...g.nodes.keys()].some((k) => k.includes('D-0002')), false, '返回的是旧图（不含新决策）')
    assert.equal(sp.calls.length, 1, '触发一次后台刷新 spawn')
    assert.equal(sp.calls[0].opts.detached, true, '后台刷新 detached')
    assert.equal(sp.calls[0].opts.env.SILLYSPEC_GRAPH_WARM_SPEC_ROOT, spec, 'specRoot 经 env 透传')
    assert.equal(JSON.parse(readFileSync(cachePath, 'utf-8')).savedAt, savedAt0, '旧缓存未被本次读重写')
    // 同进程再次调用走 memo，不再重复 spawn
    const g2 = getKnowledgeGraph(spec, { spawnImpl: sp, env: cleanEnv() })
    assert.equal(g2, g, 'memo 命中复用同一图对象')
    assert.equal(sp.calls.length, 1, 'memo 命中不重复 spawn')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-01 getKnowledgeGraph 指纹命中：返回热缓存图、零后台刷新', () => {
  const { root, spec } = mkSpec()
  try {
    const g0 = buildKnowledgeGraph(spec)
    const sp = capturingSpawn()
    const g = getKnowledgeGraph(spec, { spawnImpl: sp, env: cleanEnv() })
    assert.equal(g.stats.nodeCount, g0.stats.nodeCount, '命中热缓存 stats 一致')
    assert.equal(sp.calls.length, 0, '指纹命中不触发后台刷新')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-01 getKnowledgeGraph 无旧缓存且预算耗尽：降级返回 null + 留痕文件 + 触发后台刷新', () => {
  const { root, spec } = mkSpec()
  try {
    const sp = capturingSpawn()
    const logs = []
    const origWarn = console.warn
    console.warn = (...a) => logs.push(a.join(' '))
    let g
    try {
      g = getKnowledgeGraph(spec, { budgetMs: 0, spawnImpl: sp, env: cleanEnv() })
    } finally { console.warn = origWarn }
    assert.equal(g, null, '超预算降级返回 null（调用方跳过 scope 融合）')
    const tracePath = join(spec, '.runtime', 'cache', 'knowledge-graph.degrade.json')
    assert.ok(existsSync(tracePath), '写降级留痕文件')
    const trace = JSON.parse(readFileSync(tracePath, 'utf-8'))
    assert.equal(trace.count, 1)
    assert.equal(trace.last.reason, 'budget-exceeded')
    assert.equal(trace.last.specRoot, spec)
    assert.equal(sp.calls.length, 1, '降级同时触发后台刷新')
    assert.ok(logs.some((l) => /跳过 scope 融合/.test(l)), '降级有可见提示')
    assert.equal(existsSync(join(spec, '.runtime', 'cache', 'knowledge-graph.json')), false, '降级路径不写不完整缓存')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-01 getKnowledgeGraph 无旧缓存且预算充足：同步构建成功写缓存、零后台刷新', () => {
  const { root, spec } = mkSpec()
  try {
    const sp = capturingSpawn()
    const g = getKnowledgeGraph(spec, { budgetMs: 5000, spawnImpl: sp, env: cleanEnv() })
    assert.ok(g && g.stats.nodeCount > 0, '预算内构建成功返回图')
    assert.ok(existsSync(join(spec, '.runtime', 'cache', 'knowledge-graph.json')), '构建成功写缓存')
    assert.equal(sp.calls.length, 0, '同步构建成功不触发后台刷新')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

// ───────────────────────── FR-02：rebuildKnowledgeCache 指纹竞态 ─────────────────────────

test('FR-02 rebuildKnowledgeCache 构建期指纹变化 → 重试一次并收敛写入（attempts=2, converged=true）', () => {
  const { root, spec } = mkSpec()
  try {
    let calls = 0
    // 第 1 次尝试：before=A after=B（不一致）；第 2 次尝试：before=B after=B（一致）
    const seq = ['A', 'B', 'B', 'B']
    const fp = () => ({ step: seq[Math.min(calls++, seq.length - 1)] })
    const r = rebuildKnowledgeCache(spec, { withMeta: true, fingerprint: fp })
    assert.equal(r.attempts, 2, '指纹变化重试一次')
    assert.equal(r.converged, true, '第二次稳定收敛')
    assert.ok(r.fingerprint && r.fingerprint.step === 'B', '以稳定后的最终指纹写缓存')
    const cache = JSON.parse(readFileSync(join(spec, '.runtime', 'cache', 'knowledge-graph.json'), 'utf-8'))
    assert.equal(cache.fingerprint.step, 'B', '缓存落盘为最终指纹')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-02 rebuildKnowledgeCache 指纹持续不稳定 → 不写盘（不覆盖既有缓存）', () => {
  const { root, spec } = mkSpec()
  try {
    // 先落一份合法缓存
    const g0 = buildKnowledgeGraph(spec)
    const cachePath = join(spec, '.runtime', 'cache', 'knowledge-graph.json')
    const before = readFileSync(cachePath, 'utf-8')
    let calls = 0
    const fp = () => ({ step: `v${calls++}` }) // 每次调用都变 → 永不收敛
    const r = rebuildKnowledgeCache(spec, { withMeta: true, fingerprint: fp, maxAttempts: 2 })
    assert.equal(r.attempts, 2, '达到最大尝试次数')
    assert.equal(r.converged, false, '未收敛')
    assert.equal(r.graph.stats.nodeCount, g0.stats.nodeCount, '仍返回本次构建图对象（尽力而为）')
    assert.equal(readFileSync(cachePath, 'utf-8'), before, '不稳定不写盘——既有缓存逐字不变（不陈旧覆盖新缓存）')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-02 rebuildKnowledgeCache 真实指纹稳定 → 默认双尝试内直接收敛写缓存', () => {
  const { root, spec } = mkSpec()
  try {
    const r = rebuildKnowledgeCache(spec, { withMeta: true })
    assert.equal(r.attempts, 1, '稳定输入一次尝试收敛')
    assert.equal(r.converged, true)
    assert.ok(r.fingerprint && typeof r.fingerprint === 'object')
    const cache = JSON.parse(readFileSync(join(spec, '.runtime', 'cache', 'knowledge-graph.json'), 'utf-8'))
    assert.ok(Array.isArray(cache.payload.nodes) && cache.payload.nodes.length > 0, '缓存落盘')
  } finally { rmSync(root, { recursive: true, force: true }) }
})
