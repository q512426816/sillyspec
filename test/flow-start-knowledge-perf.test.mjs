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
import { execSync } from 'node:child_process'
import { EventEmitter } from 'node:events'

const { buildKnowledgeGraph, getKnowledgeGraph, rebuildKnowledgeCache } = await import('../src/knowledge-graph.js')
const {
  resolveCoverageMap, rankFrDigestForInjection, frCoverageFiles, historyCoverageForNames,
} = await import('../src/fr-index.js')
const {
  computeDocsDebt, spawnDocsDebtWarm, warmDocsDebtCache, warmDocsDebtFromEnv,
  DOCS_DEBT_WARM_LOCK_FILENAME,
} = await import('../src/docs-debt.js')
const { renderThinDocsDebt } = await import('../src/flow-parity.js')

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

// ───────────────────────── FR-03：FR 覆盖缓存 ─────────────────────────

function gitFixture() {
  const root = mkdtempSync(join(tmpdir(), 'fskp-cov-'))
  execSync('git init -q', { cwd: root, stdio: 'pipe' })
  execSync('git config user.email t@t.com', { cwd: root, stdio: 'pipe' })
  execSync('git config user.name t', { cwd: root, stdio: 'pipe' })
  const specBase = join(root, '.sillyspec')
  const archiveRoot = join(specBase, 'changes', 'archive')
  mkdirSync(archiveRoot, { recursive: true })
  const covCachePath = join(specBase, '.runtime', 'cache', 'fr-coverage-cache.json')
  return { root, specBase, archiveRoot, covCachePath }
}
function gcommit(root, msg, files = {}) {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(join(root, rel, '..'), { recursive: true })
    writeFileSync(join(root, rel), content)
  }
  execSync('git add -A', { cwd: root, stdio: 'pipe' })
  execSync(`git commit -q --allow-empty -m "${msg.replace(/"/g, '\\"')}"`, { cwd: root, stdio: 'pipe' })
}
function mkArchiveChange(archiveRoot, name, { design, patch } = {}) {
  const dir = join(archiveRoot, name)
  mkdirSync(dir, { recursive: true })
  if (design !== undefined) writeFileSync(join(dir, 'design.md'), design)
  if (patch !== undefined) writeFileSync(join(dir, 'change-patch.json'), JSON.stringify(patch))
  return dir
}
const DESIGN_TABLE = '| 操作 | 路径 | 说明 |\n|---|---|---|\n| 新增 | src/a.js | x |\n'

test('FR-03 resolveCoverageMap 归档覆盖缓存：设计表∪patch 合并、缓存命中、归档改动/新增即失效重算', () => {
  const { root, archiveRoot, covCachePath } = gitFixture()
  try {
    gcommit(root, 'base', { 'README.md': 'x\n' })
    mkArchiveChange(archiveRoot, '2026-01-01-c1', { design: DESIGN_TABLE, patch: { files: ['src/d.js'] } })
    const r1 = resolveCoverageMap({ archiveRoot, changeNames: ['2026-01-01-c1'] })
    assert.deepEqual([...r1.get('2026-01-01-c1')].sort(), ['src/a.js', 'src/d.js'], 'design 表 ∪ change-patch files')
    assert.ok(existsSync(covCachePath), '缓存文件落盘')
    const cache1 = JSON.parse(readFileSync(covCachePath, 'utf-8'))
    assert.equal(cache1.schemaVersion, 1)
    assert.ok(cache1.archive['2026-01-01-c1'] && cache1.archive['2026-01-01-c1'].key, '归档条目含 stat 指纹 key')
    // 命中证明：篡改缓存 files 值（保留 key）→ 下次直接返回缓存值（不重读归档）
    cache1.archive['2026-01-01-c1'].files = ['sentinel/x.js']
    writeFileSync(covCachePath, JSON.stringify(cache1))
    const r2 = resolveCoverageMap({ archiveRoot, changeNames: ['2026-01-01-c1'] })
    assert.deepEqual(r2.get('2026-01-01-c1'), ['sentinel/x.js'], '缓存命中（key 未变不复算）')
    // 归档改动（design.md 追加行 → stat 指纹变化）→ 失效重算
    writeFileSync(join(archiveRoot, '2026-01-01-c1', 'design.md'), DESIGN_TABLE + '| 修改 | src/e.js | y |\n')
    const r3 = resolveCoverageMap({ archiveRoot, changeNames: ['2026-01-01-c1'] })
    assert.deepEqual([...r3.get('2026-01-01-c1')].sort(), ['src/a.js', 'src/d.js', 'src/e.js'], '归档改动后重算（含新行，无 sentinel）')
    // 归档新增（新变更目录）
    mkArchiveChange(archiveRoot, '2026-01-02-c2', { design: '| 操作 | 路径 | 说明 |\n|---|---|---|\n| 新增 | src/n.js | z |\n' })
    const r4 = resolveCoverageMap({ archiveRoot, changeNames: ['2026-01-02-c2'] })
    assert.deepEqual(r4.get('2026-01-02-c2'), ['src/n.js'], '归档新增变更被解析')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-03 resolveCoverageMap 历史覆盖：两步查询与基线等价、refs 变化失效重算、缓存命中', () => {
  const { root, archiveRoot, covCachePath } = gitFixture()
  try {
    gcommit(root, 'feat: c2 (2026-01-01-c2)', { 'src/b.js': 'export const b = 1\n' })
    gcommit(root, 'chore: misc', { 'misc.js': 'x\n' })
    const r1 = resolveCoverageMap({ archiveRoot, changeNames: ['2026-01-01-c2'] })
    assert.deepEqual([...r1.get('2026-01-01-c2')].sort(), ['src/b.js'], '空归档覆盖走历史两步查询')
    // 与基线 frCoverageFiles（全量 git 索引路径）等价
    const baseline = frCoverageFiles({ archiveRoot, changeName: '2026-01-01-c2' }).sort()
    assert.deepEqual([...r1.get('2026-01-01-c2')].sort(), baseline, '与 frCoverageFiles 历史口径等价')
    // 直接单测 historyCoverageForNames
    const direct = historyCoverageForNames(root, ['2026-01-01-c2', '2026-01-01-none'])
    assert.deepEqual([...direct.get('2026-01-01-c2')].sort(), ['src/b.js'])
    assert.deepEqual(direct.get('2026-01-01-none'), [], '无命中为空')
    // 缓存历史条目存在且带 refsSig
    const cache1 = JSON.parse(readFileSync(covCachePath, 'utf-8'))
    assert.ok(cache1.history && cache1.history.refsSig, '历史缓存带 refsSig')
    assert.deepEqual(cache1.history.coverage['2026-01-01-c2'], ['src/b.js'])
    // 命中证明：篡改缓存历史 coverage（refsSig 不变）→ 返回缓存值
    cache1.history.coverage['2026-01-01-c2'] = ['sentinel/h.js']
    writeFileSync(covCachePath, JSON.stringify(cache1))
    const r2 = resolveCoverageMap({ archiveRoot, changeNames: ['2026-01-01-c2'] })
    assert.deepEqual([...r2.get('2026-01-01-c2')], ['sentinel/h.js'], '历史缓存命中（refs 未变不复算）')
    // refs 前进（新提交含变更名）→ 历史缓存失效重算
    gcommit(root, 'fix: c2 supplement (2026-01-01-c2)', { 'src/c.js': 'export const c = 1\n' })
    const r3 = resolveCoverageMap({ archiveRoot, changeNames: ['2026-01-01-c2'] })
    assert.deepEqual([...r3.get('2026-01-01-c2')].sort(), ['src/b.js', 'src/c.js'], 'refs 变化后失效重算（含新提交文件，无 sentinel）')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-03 historyLookup 摘要优先：命中直接用、未覆盖回落缓存化冷路径、none 不回落', () => {
  const { root, archiveRoot, covCachePath } = gitFixture()
  try {
    gcommit(root, 'feat: c3 (2026-01-01-c3)', { 'src/l.js': 'export const l = 1\n' })
    const r1 = resolveCoverageMap({
      archiveRoot, changeNames: ['2026-01-01-c3'],
      historyLookup: (n) => (n === '2026-01-01-c3' ? ['lookup/x.js'] : null),
    })
    assert.deepEqual(r1.get('2026-01-01-c3'), ['lookup/x.js'], 'historyLookup 数组命中优先（不回退 git）')
    // 未覆盖（null）→ 默认 fallbackHistory='cache' 回落缓存化两步历史查询
    const r2 = resolveCoverageMap({ archiveRoot, changeNames: ['2026-01-01-c3'], historyLookup: () => null })
    assert.deepEqual([...r2.get('2026-01-01-c3')].sort(), ['src/l.js'], '摘要无条目回落缓存历史冷路径')
    // 严格模式 none：不回落
    const r3 = resolveCoverageMap({ archiveRoot, changeNames: ['2026-01-01-c3'], historyLookup: () => null, fallbackHistory: 'none' })
    assert.deepEqual(r3.get('2026-01-01-c3'), [], "fallbackHistory='none' 保持摘要严格语义")
    assert.ok(existsSync(covCachePath))
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-03 归档覆盖只含 .sillyspec/ 内部路径 → 过滤后为空但不再回退历史（与 frCoverageFiles 老口径等价）', () => {
  const { root, archiveRoot } = gitFixture()
  try {
    gcommit(root, 'feat: c4 (2026-01-01-c4)', { 'src/k.js': 'export const k = 1\n' })
    mkArchiveChange(archiveRoot, '2026-01-01-c4', { design: '| 操作 | 路径 | 说明 |\n|---|---|---|\n| 新增 | .sillyspec/foo.md | internal |\n' })
    const baseline = frCoverageFiles({ archiveRoot, changeName: '2026-01-01-c4' })
    assert.deepEqual(baseline, [], '基线 frCoverageFiles：原始 out 非空 → 不回退历史，过滤 .sillyspec/ 后为空')
    const r = resolveCoverageMap({ archiveRoot, changeNames: ['2026-01-01-c4'] })
    assert.deepEqual(r.get('2026-01-01-c4'), [], '新路径口径等价：raw 非空不触发历史回退')
    const cache = JSON.parse(readFileSync(join(root, '.sillyspec', '.runtime', 'cache', 'fr-coverage-cache.json'), 'utf-8'))
    assert.equal(cache.archive['2026-01-01-c4'].raw, true, '缓存记录 raw 标志')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-03 rankFrDigestForInjection 经覆盖缓存排序：归档覆盖与历史覆盖都能进 TierA', () => {
  const { root, archiveRoot } = gitFixture()
  try {
    gcommit(root, 'feat: c2 (2026-01-01-c2)', { 'src/b.js': 'export const b = 1\n' })
    mkArchiveChange(archiveRoot, '2026-01-01-c1', { design: DESIGN_TABLE })
    const frs = [
      { id: 'FR-x-001', change: '2026-01-01-c1', domain: 'x', title: 'A', bindings: [] },
      { id: 'FR-x-002', change: '2026-01-01-c2', domain: 'x', title: 'B', bindings: [] },
      { id: 'FR-x-003', change: '2026-01-01-c9', domain: 'x', title: 'C', bindings: [] },
    ]
    const { ranked, tierAIds } = rankFrDigestForInjection({ archiveRoot, frs, changed: ['src/b.js'] })
    assert.equal(tierAIds.has('FR-x-002'), true, '历史覆盖命中进 TierA')
    assert.equal(tierAIds.has('FR-x-001'), false, '归档覆盖无交集不入 TierA')
    assert.equal(ranked[0].id, 'FR-x-002', 'TierA 置前')
    // historyLookup 覆盖优先于历史缓存
    const frs2 = [{ id: 'FR-y-001', change: '2026-01-01-c2', domain: 'x', title: 'B', bindings: [] }]
    const r2 = rankFrDigestForInjection({ archiveRoot, frs: frs2, changed: ['src/zzz.js'], historyLookup: (n) => (n === '2026-01-01-c2' ? ['src/zzz.js'] : null) })
    assert.equal(r2.tierAIds.has('FR-y-001'), true, 'historyLookup 命中优先驱动 TierA')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

// ───────────────────────── FR-04：docs debt 缓存 / 增量 / 预算延迟 ─────────────────────────

function debtFixture() {
  const root = mkdtempSync(join(tmpdir(), 'fskp-debt-'))
  execSync('git init -q', { cwd: root, stdio: 'pipe' })
  execSync('git config user.email t@t.com', { cwd: root, stdio: 'pipe' })
  execSync('git config user.name t', { cwd: root, stdio: 'pipe' })
  const specBase = join(root, '.sillyspec')
  const cardsDir = join(specBase, 'docs', 'demo', 'modules')
  mkdirSync(cardsDir, { recursive: true })
  mkdirSync(join(root, 'src', 'core'), { recursive: true })
  writeFileSync(join(cardsDir, '_module-map.yaml'), 'schema_version: 2\nmodules:\n  core:\n    status: active\n    doc: modules/core.md\n    paths:\n      - src/core/\n')
  writeFileSync(join(cardsDir, 'core.md'), '# 核心\n')
  writeFileSync(join(root, 'src', 'core', 'a.js'), 'export const a = 1\n')
  execSync('git add -A', { cwd: root, stdio: 'pipe' })
  execSync('git commit -q -m base', { cwd: root, stdio: 'pipe' })
  const debtCachePath = join(specBase, '.runtime', 'cache', 'docs-debt-cache.json')
  return { root, specBase, cardsDir, debtCachePath }
}
function dcommit(root, msg, rel, content) {
  if (rel) {
    mkdirSync(join(root, rel, '..'), { recursive: true })
    writeFileSync(join(root, rel), content)
  }
  execSync('git add -A', { cwd: root, stdio: 'pipe' })
  execSync(`git commit -q --allow-empty -m "${msg}"`, { cwd: root, stdio: 'pipe' })
}

test('FR-04 computeDocsDebt 缓存命中、HEAD 前进受影响重算、无关提交复用', () => {
  const { root, specBase, debtCachePath } = debtFixture()
  try {
    dcommit(root, 'c1 advance src', 'src/core/b.js', 'export const b = 1\n')
    const r1 = computeDocsDebt({ projectRoot: root, specBase, projectName: 'demo', changedFiles: ['src/core/b.js'] })
    const e1 = r1.entries.find((x) => x.module === 'core')
    assert.equal(e1.behind, 1, `首次计算 behind=1（实际 ${e1.behind}）`)
    assert.ok(existsSync(debtCachePath), 'docs-debt 缓存落盘')
    const cache1 = JSON.parse(readFileSync(debtCachePath, 'utf-8'))
    assert.equal(cache1.schemaVersion, 1)
    const pk = Object.keys(cache1.projects)[0]
    assert.ok(pk.startsWith('demo|'), '项目键含 projectName')
    assert.ok(cache1.projects[pk].modules.core && cache1.projects[pk].modules.core.head, '模块条目含 head')
    // 缓存命中证明：篡改缓存 behind 值（HEAD 未变）→ 直接复用不重算
    cache1.projects[pk].modules.core.behind = 77
    writeFileSync(debtCachePath, JSON.stringify(cache1))
    const r2 = computeDocsDebt({ projectRoot: root, specBase, projectName: 'demo', changedFiles: ['src/core/b.js'] })
    assert.equal(r2.entries.find((x) => x.module === 'core').behind, 77, 'HEAD 未变 → 复用缓存（不再 git log）')
    // 无关提交（HEAD 前进但不触达模块路径）→ 增量 diff 判定不受影响，仍复用并刷新 head
    dcommit(root, 'c2 unrelated', 'unrelated/x.js', 'x\n')
    const r3 = computeDocsDebt({ projectRoot: root, specBase, projectName: 'demo', changedFiles: ['src/core/b.js'] })
    assert.equal(r3.entries.find((x) => x.module === 'core').behind, 77, '无关提交 → 增量判定未受影响，复用缓存值')
    const cache3 = JSON.parse(readFileSync(debtCachePath, 'utf-8'))
    assert.equal(cache3.projects[pk].modules.core.behind, 77, '复用同时 head 推进写回缓存')
    // 相关提交触达模块文件 → 受影响重算（真实 behind 覆盖 sentinel 77）
    dcommit(root, 'c3 touch b again', 'src/core/b.js', 'export const b = 2\n')
    const r4 = computeDocsDebt({ projectRoot: root, specBase, projectName: 'demo', changedFiles: ['src/core/b.js'] })
    const e4 = r4.entries.find((x) => x.module === 'core')
    assert.notEqual(e4.behind, 77, '受影响模块重算（不沿用篡改缓存）')
    assert.equal(e4.behind, 3, `doc base..c3 共 3 个提交（c1/c2/c3，实际 ${e4.behind}）`)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-04 computeDocsDebt 预算耗尽：未算模块 deferred 跳过 + docs-debt.degrade.json 留痕 + 不写不完整缓存', () => {
  const { root, specBase, debtCachePath } = debtFixture()
  try {
    const r = computeDocsDebt({ projectRoot: root, specBase, projectName: 'demo', changedFiles: ['src/core/b.js'], budgetMs: 0 })
    assert.deepEqual(r.deferred, ['core'], '预算 0 → 未命中模块延迟跳过')
    assert.equal(r.entries.length, 0, '本轮无条目输出（延迟计算）')
    assert.equal(r.facts, '', '无欠账行输出')
    const tracePath = join(specBase, '.runtime', 'cache', 'docs-debt.degrade.json')
    assert.ok(existsSync(tracePath), '写延迟留痕文件')
    const trace = JSON.parse(readFileSync(tracePath, 'utf-8'))
    assert.equal(trace.count, 1)
    assert.equal(trace.last.deferred, 1)
    assert.equal(trace.last.reason, 'budget-exceeded')
    assert.equal(existsSync(debtCachePath), false, '延迟路径不写不完整缓存')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-04 renderThinDocsDebt 预算内正常出欠账行 / 预算 0 延迟跳过并留痕（不阻塞）', () => {
  const { root, specBase } = debtFixture()
  try {
    dcommit(root, 'advance', 'src/core/b.js', 'export const b = 1\n')
    const prevEnv = process.env.SILLYSPEC_DOCS_DEBT_WARM_BG
    process.env.SILLYSPEC_DOCS_DEBT_WARM_BG = '0' // 禁后台预热子进程，测试只验主路径
    try {
      const deferred = renderThinDocsDebt({ specBase, projectRoot: root, changedFiles: ['src/core/b.js'], budgetMs: 0 })
      assert.deepEqual(deferred, [], '预算 0 当轮不出行（延迟计算）')
      const tracePath = join(specBase, '.runtime', 'cache', 'docs-debt.degrade.json')
      assert.ok(existsSync(tracePath), '延迟留痕落盘')
      const slow = renderThinDocsDebt({ specBase, projectRoot: root, changedFiles: ['src/core/b.js'], budgetMs: 5000 })
      assert.ok(slow.some((l) => /模块卡欠账/.test(l)), '预算充足出欠账块')
      assert.ok(slow.some((l) => /core.*落后源码 1 个提交/.test(l)), '欠账行含模块与 behind 事实')
    } finally {
      if (prevEnv === undefined) delete process.env.SILLYSPEC_DOCS_DEBT_WARM_BG
      else process.env.SILLYSPEC_DOCS_DEBT_WARM_BG = prevEnv
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-04 预热子进程与单飞锁：spawn 契约/锁占用跳过/spawn 失败删锁/子侧算完落缓存删锁', async () => {
  const { root, specBase, debtCachePath } = debtFixture()
  try {
    dcommit(root, 'advance', 'src/core/b.js', 'export const b = 1\n')
    const sp = capturingSpawn()
    const r1 = await spawnDocsDebtWarm(specBase, root, ['src/core/b.js'], { spawnImpl: sp, env: cleanEnv() })
    assert.equal(r1.status, 'spawned')
    assert.equal(sp.calls.length, 1)
    assert.equal(sp.calls[0].opts.detached, true, '预热子进程 detached')
    assert.equal(sp.calls[0].opts.stdio, 'ignore')
    assert.equal(sp.calls[0].opts.env.SILLYSPEC_DOCS_DEBT_WARM_SPEC, specBase)
    assert.equal(sp.calls[0].opts.env.SILLYSPEC_DOCS_DEBT_WARM_ROOT, root)
    assert.deepEqual(JSON.parse(sp.calls[0].opts.env.SILLYSPEC_DOCS_DEBT_WARM_FILES), ['src/core/b.js'])
    const lockPath = join(specBase, '.runtime', 'cache', DOCS_DEBT_WARM_LOCK_FILENAME)
    assert.ok(existsSync(lockPath), '单飞锁落盘')
    const r2 = await spawnDocsDebtWarm(specBase, root, ['src/core/b.js'], { spawnImpl: sp, env: cleanEnv() })
    assert.equal(r2.status, 'skipped')
    assert.equal(r2.reason, 'refresh-in-flight')
    assert.equal(sp.calls.length, 1, '锁占用期不重复 spawn')
    // 子侧入口：环境变量驱动全量计算 + marker + 删锁
    const rr = await warmDocsDebtFromEnv({
      SILLYSPEC_DOCS_DEBT_WARM_SPEC: specBase,
      SILLYSPEC_DOCS_DEBT_WARM_ROOT: root,
      SILLYSPEC_DOCS_DEBT_WARM_FILES: JSON.stringify(['src/core/b.js']),
      SILLYSPEC_DOCS_DEBT_WARM_LOCKED: '1',
    })
    assert.equal(rr.ok, true, `预热失败：${rr.error || ''}`)
    assert.equal(rr.modules, 1, '预热算出 1 个模块')
    assert.equal(existsSync(lockPath), false, '持锁子侧 finally 删锁')
    assert.ok(existsSync(debtCachePath), '预热写入 docs-debt 缓存')
    const marker = JSON.parse(readFileSync(join(specBase, '.runtime', 'cache', 'docs-debt.warm.json'), 'utf-8'))
    assert.equal(marker.modules, 1)
    assert.equal(marker.specBase, specBase)
    // spawn 失败自动删锁（可重试）
    const failSp = () => { throw new Error('EPERM spawn') }
    const rf = await spawnDocsDebtWarm(specBase, root, ['src/core/b.js'], { spawnImpl: failSp, env: cleanEnv() })
    assert.equal(rf.status, 'failed')
    assert.equal(existsSync(lockPath), false, 'spawn 失败不留锁')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('FR-04 warmDocsDebtCache 直调落缓存后 computeDocsDebt 直接命中', async () => {
  const { root, specBase } = debtFixture()
  try {
    dcommit(root, 'advance', 'src/core/b.js', 'export const b = 1\n')
    const w = await warmDocsDebtCache({ specBase, projectRoot: root, changedFiles: ['src/core/b.js'] })
    assert.equal(w.ok, true)
    assert.equal(w.modules, 1)
    // 预热后把缓存 behind 改成 sentinel：computeDocsDebt 直接复用（HEAD 未变）
    const cachePath = join(specBase, '.runtime', 'cache', 'docs-debt-cache.json')
    const c = JSON.parse(readFileSync(cachePath, 'utf-8'))
    const pk = Object.keys(c.projects)[0]
    c.projects[pk].modules.core.behind = 42
    writeFileSync(cachePath, JSON.stringify(c))
    const r = computeDocsDebt({ projectRoot: root, specBase, projectName: 'demo', changedFiles: ['src/core/b.js'] })
    assert.equal(r.entries.find((x) => x.module === 'core').behind, 42, '预热缓存被后续 computeDocsDebt 命中')
  } finally { rmSync(root, { recursive: true, force: true }) }
})
