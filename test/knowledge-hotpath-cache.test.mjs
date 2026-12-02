/**
 * knowledge-hotpath-cache.test.mjs — knowledge-graph 构建的跨进程缓存：
 * 命中等价 / 归档新增失效 / 坏缓存 fail-open / 超 10min 指纹不变仍命中（TTL 闸已去除）/
 * version 失配重建 / 强制重建入口 / 输入面变化失效。
 * quicklog 伪条目缓存测试已随 knowledge-quicklog.js 删除（2026-11-03-quicklog-business-retire）。
 * 2026-12-02-knowledge-graph-cache-no-ttl：原 T6「TTL 过期 → 重建」改写——旧用例 utimesSync 改
 * 文件 mtime，而 readHotCache 读的是缓存 JSON 内 savedAt 字段（机制错位），且断言 nodeCount
 * 相等命中/重建皆真，从未真正测到 TTL；新用例直接改写 savedAt 并以其「保持旧值」为命中判据。
 */

import { join } from 'path'
import { mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'fs'
import { fileURLToPath, pathToFileURL } from 'url'
import { tmpdir } from 'os'

const __filename = fileURLToPath(import.meta.url)
const __dirname = join(__filename, '..')
const root = join(__dirname, '..')

const { buildKnowledgeGraph, rebuildKnowledgeCache } = await import(pathToFileURL(join(root, 'src', 'knowledge-graph.js')).href)
const { readHotCache } = await import(pathToFileURL(join(root, 'src', 'hot-cache.js')).href)

let passed = 0, failed = 0

function assert(cond, msg) {
  if (cond) { console.log(`  ✅ PASS: ${msg}`); passed++ }
  else { console.log(`  ❌ FAIL: ${msg}`); failed++ }
}

function setup(name) {
  const dir = join(tmpdir(), `khc-test-${name}`)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  return dir
}
function clean(specBase) {
  rmSync(specBase, { recursive: true, force: true })
}

// ── knowledge-graph：命中等价 ──
console.log('\n=== T5: graph 构建——缓存命中与全量构建逐字段等价 ===')
{
  const specBase = setup('graph-equiv')
  try {
    mkdirSync(join(specBase, 'knowledge', 'decisions'), { recursive: true })
    writeFileSync(join(specBase, 'knowledge', 'INDEX.md'), '# I\n\n## Decisions\n- d → [d](decisions/x.md)\n')
    writeFileSync(join(specBase, 'knowledge', 'decisions', 'x.md'), '## D-0001@v1 x\n状态：implemented\n')
    const g1 = buildKnowledgeGraph(specBase)
    const cachePath = join(specBase, '.runtime', 'cache', 'knowledge-graph.json')
    assert(existsSync(cachePath), '缓存文件已落盘')
    const g2 = buildKnowledgeGraph(specBase) // 第二次走缓存
    assert(g2.stats.nodeCount === g1.stats.nodeCount && g2.stats.edgeCount === g1.stats.edgeCount, '缓存命中与全量构建 stats 等价')
  } finally { clean(specBase) }
}

// ── 超 10min 指纹不变仍命中（2026-12-02-knowledge-graph-cache-no-ttl FR-01：TTL 闸去除）──
console.log('\n=== T6: 缓存超过 10min 指纹不变仍命中（savedAt 不刷新=命中证据）===')
{
  const specBase = setup('graph-ttl')
  try {
    mkdirSync(join(specBase, 'knowledge'), { recursive: true })
    writeFileSync(join(specBase, 'knowledge', 'INDEX.md'), '# I\n')
    const g1 = buildKnowledgeGraph(specBase)
    const cachePath = join(specBase, '.runtime', 'cache', 'knowledge-graph.json')
    // 直接改写缓存 JSON 内 savedAt 为 11 分钟前（readHotCache 读该字段，不是文件 mtime）
    const obj = JSON.parse(readFileSync(cachePath, 'utf-8'))
    const staleSavedAt = Date.now() - 11 * 60 * 1000
    writeFileSync(cachePath, JSON.stringify({ ...obj, savedAt: staleSavedAt }))
    const g2 = buildKnowledgeGraph(specBase)
    assert(g2.stats.nodeCount === g1.stats.nodeCount && g2.stats.edgeCount === g1.stats.edgeCount, '超 10min 后 stats 等价')
    const after = JSON.parse(readFileSync(cachePath, 'utf-8'))
    assert(after.savedAt === staleSavedAt, '缓存文件 savedAt 保持旧值（命中未重写——TTL 闸已去除）')
  } finally { clean(specBase) }
}

// ── version 失配仍失效重建 ──
console.log('\n=== T6b: version 不匹配 → 失效重建（version 复位 + savedAt 刷新为证据）===')
{
  const specBase = setup('graph-version')
  try {
    mkdirSync(join(specBase, 'knowledge'), { recursive: true })
    writeFileSync(join(specBase, 'knowledge', 'INDEX.md'), '# I\n')
    const g1 = buildKnowledgeGraph(specBase)
    const cachePath = join(specBase, '.runtime', 'cache', 'knowledge-graph.json')
    const obj = JSON.parse(readFileSync(cachePath, 'utf-8'))
    const staleSavedAt = Date.now() - 11 * 60 * 1000
    writeFileSync(cachePath, JSON.stringify({ ...obj, version: 99, savedAt: staleSavedAt }))
    const g2 = buildKnowledgeGraph(specBase)
    assert(g2.stats.nodeCount === g1.stats.nodeCount, 'version 失配重建后 stats 等价')
    const after = JSON.parse(readFileSync(cachePath, 'utf-8'))
    assert(after.version !== 99 && after.savedAt > staleSavedAt, 'version 失配 → 重建（version 复位 + savedAt 刷新）')
  } finally { clean(specBase) }
}

// ── 强制重建入口（归档后预构建子侧消费）──
console.log('\n=== T6c: rebuildKnowledgeCache 强制全量重建——指纹不变也刷新缓存（savedAt 刷新）===')
{
  const specBase = setup('graph-rebuild')
  try {
    mkdirSync(join(specBase, 'knowledge'), { recursive: true })
    writeFileSync(join(specBase, 'knowledge', 'INDEX.md'), '# I\n')
    const g1 = buildKnowledgeGraph(specBase)
    const cachePath = join(specBase, '.runtime', 'cache', 'knowledge-graph.json')
    const obj = JSON.parse(readFileSync(cachePath, 'utf-8'))
    const staleSavedAt = Date.now() - 11 * 60 * 1000
    writeFileSync(cachePath, JSON.stringify({ ...obj, savedAt: staleSavedAt }))
    const before = new Date()
    const g3 = rebuildKnowledgeCache(specBase)
    assert(g3.stats.nodeCount === g1.stats.nodeCount && g3.stats.edgeCount === g1.stats.edgeCount, '强制重建 stats 与首建等价')
    const after = JSON.parse(readFileSync(cachePath, 'utf-8'))
    assert(after.savedAt > staleSavedAt && after.savedAt >= before.getTime(), '指纹未变仍重写缓存（savedAt 刷新为当前时刻）')
    assert(Array.isArray(after.payload?.nodes) && Array.isArray(after.payload?.edges), '重写后 payload 结构完整（后续读者可命中）')
    const g4 = buildKnowledgeGraph(specBase)
    assert(g4.stats.nodeCount === g3.stats.nodeCount, '强制重建后 build 命中新缓存')
  } finally { clean(specBase) }
}

// ── 输入面变化 → 指纹失效 ──
console.log('\n=== T7: 输入面变化（knowledge 文件新增）→ 指纹失效重建 ===')
{
  const specBase = setup('graph-input')
  try {
    mkdirSync(join(specBase, 'knowledge', 'decisions'), { recursive: true })
    writeFileSync(join(specBase, 'knowledge', 'INDEX.md'), '# I\n\n## Decisions\n- d → [d](decisions/x.md)\n')
    const g1 = buildKnowledgeGraph(specBase)
    const n1 = g1.stats.nodeCount
    writeFileSync(join(specBase, 'knowledge', 'decisions', 'x.md'), '## D-0001@v1 x\n状态：implemented\n')
    const g2 = buildKnowledgeGraph(specBase)
    assert(g2.stats.nodeCount !== n1 || g2.stats.edgeCount > 0, '输入变化 → 指纹失效 → 重建')
  } finally { clean(specBase) }
}

// ── 逃生阀 ──
console.log('\n=== T8: 逃生阀 SILLYSPEC_HOT_CACHE=off → 恒 miss ===')
{
  const specBase = setup('graph-off')
  try {
    mkdirSync(join(specBase, 'knowledge'), { recursive: true })
    writeFileSync(join(specBase, 'knowledge', 'INDEX.md'), '# I\n')
    const g = buildKnowledgeGraph(specBase)
    const cachePath = join(specBase, '.runtime', 'cache', 'knowledge-graph.json')
    process.env.SILLYSPEC_HOT_CACHE = 'off'
    try {
      assert(readHotCache(cachePath, { version: 1, fingerprint: {} }) === null, 'off 状态读缓存恒 null')
    } finally { delete process.env.SILLYSPEC_HOT_CACHE }
  } finally { clean(specBase) }
}

// ── 手工文档编辑触发重建 ──
console.log('\n=== T9: 手工文档编辑触发图重建 ===')
{
  const dir = setup('manual-docs')
  const specBase = join(dir, '.sillyspec')
  try {
    mkdirSync(join(specBase, 'knowledge'), { recursive: true })
    writeFileSync(join(specBase, 'knowledge', 'INDEX.md'), '# I\n\n## Gotchas\n- a → [A](gotchas.md#sec-a)\n')
    writeFileSync(join(specBase, 'knowledge', 'gotchas.md'), '# G\n\n## sec a\n\n无路径提及。\n')
    const g1 = buildKnowledgeGraph(specBase)
    const before = g1.edges.filter((e) => e.type === 'doc-refs').length
    writeFileSync(join(specBase, 'knowledge', 'gotchas.md'), '# G\n\n## sec a\n\n引用 src/new.js 的说明。\n')
    const g2 = buildKnowledgeGraph(specBase)
    const after = g2.edges.filter((e) => e.type === 'doc-refs').length
    assert(before === 0 && after === 1, '手工文档编辑触发重建（doc-refs 边 0→1）')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

console.log(`\n结果: ${passed} passed, ${failed} failed`)
process.exit(failed > 0 ? 1 : 0)
