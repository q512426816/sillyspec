/**
 * test/knowledge-gap-shared-samples.test.mjs — 共享样本驱动工具侧消费者验证
 * （2026-12-28-mm-t5-knowledge-gap task-04 / FR-03 / D-002@v1 / D-004@v1）
 *
 * 以 knowledge-dual-read 与 v1-locked 共享样本驱动工具侧消费者，断言身份与引用目标一致（不只比数量）：
 * 1. 迁域（decision-redomain / redomain 不换号，INDEX 与绑定随条目迁移后引用目标仍一致）
 * 2. 停用（FR superseded_by 解析与 resolved「已退役」默认过滤 / --include-resolved 回流）
 * 3. 图谱边（supersedes / test-binding / changelog-of 在双形态 UID 下成立）
 * 4. 绑定（test-bindings FR 绑定解析与 frEntryExists 双形态命中）
 * 5. index rebuild 幂等 + 导出与旧端往返（search / inspect payload 字段稳定、numeric 旧条目读回不改写）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { planDecisionRedomain, redomainDecisionEntries } from '../src/decision-redomain.js'
import { planRedomain, redomainFrEntries } from '../src/redomain.js'
import { buildKnowledgeGraph } from '../src/knowledge-graph.js'
import { matchByRouting } from '../src/knowledge-match.js'
import { upsertFrBindings, readFrBindings, queryByAnchor, queryByChange, anchorResolvable } from '../src/test-bindings.js'
import { cmdKnowledge } from '../src/stages/knowledge.js'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = join(here, '..')
const DUAL = join(ROOT, 'docs', 'sillyspec', 'contracts', 'samples', 'knowledge-dual-read')
const LOCKED = join(ROOT, 'docs', 'sillyspec', 'contracts', 'samples', 'v1-locked')

// 共享样本输入（v1-locked + knowledge-dual-read）
const v1Entry = JSON.parse(readFileSync(join(LOCKED, 'knowledge-entry.json'), 'utf8'))
const ufEntry = JSON.parse(readFileSync(join(DUAL, 'unknown-field-roundtrip.json'), 'utf8'))
const snPair = JSON.parse(readFileSync(join(DUAL, 'same-name-diff-source.json'), 'utf8'))
const skPair = JSON.parse(readFileSync(join(DUAL, 'same-key-diff-summary.json'), 'utf8'))

const roots = []
const mk = (p) => { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const capture = async (args, dir, opts) => {
  const lines = []
  const orig = console.log
  console.log = (...a) => lines.push(a.join(' '))
  try { await cmdKnowledge(args, dir, opts) } finally { console.log = orig }
  let json = null
  for (const l of lines) { if (l.trim().startsWith('{')) { try { json = JSON.parse(l); break } catch {} } }
  return { text: lines.join('\n'), json }
}

/** 样本条目 → 蒸馏段文本（字段行与 decision-distill 渲染契约对齐） */
const entrySection = (e, extra = []) => [
  `## ${e.uid} ${e.title}`,
  `状态：${e.status}`,
  `变更：${e.change}`,
  ...(e.origin_id ? [`原编号：${e.origin_id}`] : []),
  `锚点：${e.anchor || '未记录'}`,
  `理由：${e.summary}`,
  ...extra,
  '',
].join('\n')

/**
 * 共享样本驱动的知识库夹具：decisions/unmapped.md 载 v1-locked 样本条目与同名不同源两条目；
 * decisions/core.md 载数字尾 + 哈希尾（supersedes 链）；fr 承载数字尾 / 哈希尾 / superseded_by；
 * docs 模块面（模块映射 + changelog 行来自 same-key-diff-summary 真实事件）；known-issues 退役条目。
 */
function makeSharedSpec() {
  const root = mk('kg-shared-')
  const spec = join(root, '.sillyspec')
  const kr = join(spec, 'knowledge')
  mkdirSync(join(kr, 'decisions'), { recursive: true })
  mkdirSync(join(kr, 'fr'), { recursive: true })
  mkdirSync(join(spec, 'docs', 'sillyspec', 'modules'), { recursive: true })
  writeFileSync(join(kr, 'decisions', 'unmapped.md'), [
    '# 决策知识 — unmapped', '',
    entrySection(ufEntry), entrySection(snPair[0]), entrySection(snPair[1]),
  ].join('\n'))
  writeFileSync(join(kr, 'decisions', 'core.md'), [
    '# 决策知识 — core', '',
    '## D-core-001@v1 基底决策', '状态：implemented', '变更：chg-hash', '锚点：未记录', '理由：被取代的基底决策', '',
    '## D-core-9f9c2a12@v1 哈希尾决策', '状态：implemented', '变更：chg-hash', '锚点：未记录', 'supersedes：D-core-001@v1', '理由：哈希尾取代决策', '',
  ].join('\n'))
  writeFileSync(join(kr, 'fr', 'unmapped.md'), [
    '# FR 索引 — unmapped', '',
    '## FR-unmapped-101 数字尾需求', `变更：${v1Entry.change}`, '状态：active', '  tests: test/alpha.test.mjs', '',
    '## FR-unmapped-123abcde 哈希尾需求', `变更：${v1Entry.change}`, '状态：active', '',
  ].join('\n'))
  writeFileSync(join(kr, 'fr', 'core.md'), [
    '# FR 索引 — core', '',
    '## FR-core-201 停用需求', `变更：${v1Entry.change}`, '状态：active', 'superseded_by: FR-core-202', '',
    '## FR-core-202 替代需求', `变更：${v1Entry.change}`, '状态：active', '',
  ].join('\n'))
  writeFileSync(join(kr, 'known-issues.md'), [
    '# Known Issues', '',
    '## 旧问题已退役', '- 状态：已退役', '',
  ].join('\n'))
  writeFileSync(join(kr, 'INDEX.md'), [
    '# Knowledge Index', '',
    '## Decisions',
    '- unmapped|决策 → [decisions/unmapped.md](decisions/unmapped.md)',
    '- core|核心 → [decisions/core.md](decisions/core.md)', '',
    '## FR 需求索引',
    '- unmapped → [fr/unmapped.md](fr/unmapped.md)',
    '- core → [fr/core.md](fr/core.md)', '',
    '## Known Issues',
    '- 旧问题词|旧问题已退役 → [known-issues.md#旧问题已退役](known-issues.md#旧问题已退役)', '',
  ].join('\n'))
  writeFileSync(join(spec, 'docs', 'sillyspec', 'modules', '_module-map.yaml'), [
    'modules:',
    '  core-engine:',
    '    status: active',
    '    doc: modules/core-engine.md',
    '    paths:',
    '      - src/merge-driver.js',
    '',
  ].join('\n'))
  writeFileSync(join(spec, 'docs', 'sillyspec', 'modules', 'core-engine.md'), '# core-engine\n\n> 模块卡\n')
  writeFileSync(join(spec, 'docs', 'sillyspec', 'modules', 'core-engine.changelog.md'), [
    '# core-engine.changelog', '',
    '| 日期 | 变更 | 摘要 |', '|---|---|---|',
    `| ${skPair[0].date} | ${skPair[0].change} | ${skPair[0].summary} |`, '',
  ].join('\n'))
  return { root, spec, kr }
}

test('迁域（decision-redomain / redomain）：共享样本条目迁域不换号，INDEX 与绑定引用目标一致', () => {
  const { spec, kr } = makeSharedSpec()
  // decision：同名不同源对中的 anchor 条（snPair[0]）从 unmapped 迁到 core
  const plan = planDecisionRedomain({ knowledgeRoot: kr, from: 'unmapped', to: 'core', anchors: [snPair[0].uid] })
  assert.equal(plan.entries.length, 1)
  assert.equal(plan.entries[0].id, snPair[0].uid, '迁域条目身份 id 与样本 uid 一致')
  assert.equal(plan.entries[0].title, snPair[0].title)
  assert.equal(plan.entries[0].change, snPair[0].change)
  const ex = redomainDecisionEntries({ knowledgeRoot: kr, from: 'unmapped', to: 'core', anchors: [snPair[0].uid] })
  assert.deepEqual(ex.moved, [{ id: snPair[0].uid, title: snPair[0].title }], '迁域不换号（moved id == 原 uid）')
  const core = readFileSync(join(kr, 'decisions', 'core.md'), 'utf8')
  assert.ok(core.includes(`## ${snPair[0].uid} ${snPair[0].title}`), '目标域段头保留原 uid/title')
  assert.ok(core.includes(`原编号：${snPair[0].origin_id}`), '原编号随段搬运')
  const unm = readFileSync(join(kr, 'decisions', 'unmapped.md'), 'utf8')
  assert.ok(unm.includes(v1Entry.uid) && unm.includes(snPair[1].uid), '未选中的同名对另一条与 v1 样本条目留守源域')
  assert.ok(!unm.includes(`## ${snPair[0].uid} `), '已迁条目不再在源域')
  // FR：哈希尾条目从 unmapped 迁到 core（数字尾留守）
  const frPlan = planRedomain({ knowledgeRoot: kr, from: 'unmapped', to: 'core', anchors: ['FR-unmapped-123abcde'] })
  assert.deepEqual(frPlan.entries.map((e) => e.id), ['FR-unmapped-123abcde'])
  const frEx = redomainFrEntries({ knowledgeRoot: kr, from: 'unmapped', to: 'core', anchors: ['FR-unmapped-123abcde'] })
  assert.deepEqual(frEx.moved.map((m) => m.id), ['FR-unmapped-123abcde'], 'FR 迁域不换号')
  const coreFr = readFileSync(join(kr, 'fr', 'core.md'), 'utf8')
  assert.ok(coreFr.includes('## FR-unmapped-123abcde 哈希尾需求'), '目标域保留原 FR 号')
  assert.ok(readFileSync(join(kr, 'fr', 'unmapped.md'), 'utf8').includes('## FR-unmapped-101 数字尾需求'), '数字尾条目留守源域')
})

test('停用：FR superseded_by 解析为 superseded 节点 + resolved（已退役）条目默认过滤', () => {
  const { spec, kr } = makeSharedSpec()
  const g = buildKnowledgeGraph(spec)
  assert.equal(g.nodes.get('FR-core-201').attrs.status, 'superseded', 'superseded_by 条目解析为停用态')
  assert.equal(g.nodes.get('FR-core-202').attrs.status, 'active', '替代条目保持 active')
  // resolved 过滤：KNOWN-ISSUES 未退役词条目默认排除并披露，includeResolved 回流
  const def = matchByRouting(kr, '旧问题词')
  assert.ok(!def.entries.some((e) => e.file === 'known-issues.md'), '已退役条目默认被过滤')
  assert.deepEqual(def.json.resolvedFiltered, ['known-issues.md'], '过滤披露 resolvedFiltered')
  const inc = matchByRouting(kr, '旧问题词', { includeResolved: true })
  assert.ok(inc.entries.some((e) => e.file === 'known-issues.md'), '--include-resolved 时已退役条目回流')
})

test('图谱边：supersedes / test-binding / changelog-of 在双形态 UID 下成立', () => {
  const { spec } = makeSharedSpec()
  const g = buildKnowledgeGraph(spec)
  // decision 哈希尾 supersedes 数字尾基底（同变更同文件）
  const hashNode = `decision:decisions/core.md#D-core-9f9c2a12@v1@chg-hash`
  const baseNode = `decision:decisions/core.md#D-core-001@v1@chg-hash`
  assert.ok(g.nodes.has(hashNode) && g.nodes.has(baseNode), '双形态决策节点均在场')
  assert.ok(g.edges.some((e) => e.type === 'supersedes' && e.s === hashNode && e.t === baseNode), '哈希尾 → 数字尾 supersedes 边')
  // FR superseded_by 反向补链：FR-core-202 → FR-core-201
  assert.ok(g.edges.some((e) => e.type === 'supersedes' && e.s === 'FR-core-202' && e.t === 'FR-core-201'), 'superseded_by 反向 supersedes 边')
  // test-binding：FR 条目 tests 行 → 测试文件节点
  assert.ok(g.edges.some((e) => e.type === 'test-binding' && e.s === 'FR-unmapped-101' && e.t === 'test/alpha.test.mjs'), 'FR → 测试文件 test-binding 边')
  assert.ok(g.nodes.has('test/alpha.test.mjs') && g.nodes.get('test/alpha.test.mjs').type === 'test', '测试文件节点在场')
  // changelog-of + changelog-entry：changelog 行来自 same-key-diff-summary 真实事件
  const clId = 'doc:chlog:sillyspec/core-engine'
  assert.ok(g.edges.some((e) => e.type === 'changelog-of' && e.s === clId && e.t === 'module:core-engine'), 'changelog-of 边')
  assert.ok(g.edges.some((e) => e.type === 'changelog-entry' && e.s === clId && e.t === skPair[0].change), 'changelog-entry 边指向真实变更名')
})

test('绑定：test-bindings 解析 FR 绑定行与 frEntryExists 双形态命中（迁域后引用目标仍一致）', () => {
  const { spec, kr } = makeSharedSpec()
  const up = upsertFrBindings({
    knowledgeRoot: kr,
    frId: 'FR-unmapped-123abcde',
    rows: [{
      row_id: `${v1Entry.change}:task-01:FR-01`,
      tests: ['test/gamma.test.mjs'],
      reason: 'spec',
      state: 'candidate',
      discovery: 'machine',
      confirmed_by: null,
      confirmed_at: null,
      source_change: v1Entry.change,
      status: 'active',
    }],
    projectRoot: null,
  })
  assert.equal(up.ok, true, `绑定写入成功（${up.error || ''}）`)
  assert.equal(up.changed, true)
  const rows = readFrBindings({ knowledgeRoot: kr, frId: 'FR-unmapped-123abcde' })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].anchor, 'FR-unmapped-123abcde')
  assert.deepEqual(rows[0].tests, ['test/gamma.test.mjs'])
  assert.equal(rows[0].source_change, v1Entry.change)
  // queryByAnchor / queryByChange 双通道均能按锚与来源变更找回
  assert.equal(queryByAnchor({ specBase: spec, knowledgeRoot: kr, anchor: 'FR-unmapped-123abcde' }).length, 1)
  assert.equal(queryByChange({ specBase: spec, knowledgeRoot: kr, sourceChange: v1Entry.change }).length, 1)
  // 双形态 frEntryExists：哈希尾与数字尾均命中，缺席号不命中
  assert.equal(anchorResolvable({ specBase: spec, knowledgeRoot: kr, anchor: 'FR-unmapped-123abcde' }), true, '哈希尾 FR 命中')
  assert.equal(anchorResolvable({ specBase: spec, knowledgeRoot: kr, anchor: 'FR-unmapped-101' }), true, '数字尾 FR 命中')
  assert.equal(anchorResolvable({ specBase: spec, knowledgeRoot: kr, anchor: 'FR-unmapped-999' }), false, '缺席 FR 不命中')
  // 迁域后绑定随段迁移：绑定行仍在、anchor 引用目标仍可解析
  redomainFrEntries({ knowledgeRoot: kr, from: 'unmapped', to: 'core', anchors: ['FR-unmapped-123abcde'] })
  assert.equal(anchorResolvable({ specBase: spec, knowledgeRoot: kr, anchor: 'FR-unmapped-123abcde' }), true, '迁域后 frEntryExists 仍命中')
  const movedRows = readFrBindings({ knowledgeRoot: kr, frId: 'FR-unmapped-123abcde' })
  assert.equal(movedRows.length, 1, '绑定行随条目段迁移')
  assert.equal(movedRows[0].anchor, 'FR-unmapped-123abcde', '绑定 anchor 身份不变')
})

test('index rebuild 幂等 + 导出与旧端往返（search / inspect payload 字段稳定、numeric 旧条目读回不改写）', async () => {
  const { root, spec, kr } = makeSharedSpec()
  const beforeUnmapped = readFileSync(join(kr, 'decisions', 'unmapped.md'), 'utf8')
  const beforeEntry = beforeUnmapped.slice(beforeUnmapped.indexOf(`## ${v1Entry.uid} `)).trimEnd()
  // index rebuild：首跑重算、二跑零变化（幂等）
  const r1 = await capture(['index', 'rebuild'], root, { specDir: spec, json: true })
  assert.equal(r1.json.ok, true, r1.text)
  const r2 = await capture(['index', 'rebuild'], root, { specDir: spec, json: true })
  assert.equal(r2.json.ok, true)
  assert.equal(r2.json.changed, false, 'index rebuild 二次运行幂等（零变化）')
  // 旧端往返：numeric 旧条目（v1-locked 样本同源条目）读回不改写
  const afterUnmapped = readFileSync(join(kr, 'decisions', 'unmapped.md'), 'utf8')
  assert.ok(afterUnmapped.includes(beforeEntry), 'numeric 旧条目段文本逐字节不变')
  // inspect payload：字段集稳定、body 为读回原文
  const insp = await capture(['inspect', '--id', 'decisions/unmapped'], root, { specDir: spec, json: true })
  assert.equal(insp.json.ok, true)
  assert.deepEqual(Object.keys(insp.json.entry), ['id', 'title', 'summary', 'zone', 'path', 'meta', 'body'], 'inspect payload 字段集稳定')
  assert.equal(insp.json.entry.id, 'decisions/unmapped')
  assert.equal(insp.json.entry.body, afterUnmapped, 'inspect body 读回原文不改写')
  // search payload：字段集稳定、路由命中仍指向 decisions/core.md（身份锚不含样本条目名篡改）
  const sr = await capture(['search', '--query', '核心'], root, { specDir: spec, json: true })
  assert.equal(sr.json.ok, true, sr.text)
  assert.equal(sr.json.query, '核心')
  assert.ok(Array.isArray(sr.json.matches), 'search payload 含 matches 数组')
  assert.ok(Array.isArray(sr.json.routeHits) && sr.json.routeHits.some((h) => h.file === 'decisions/core.md'), 'search routeHits 指向真实路由文件')
  for (const h of sr.json.routeHits) assert.deepEqual(Object.keys(h).sort(), ['anchor', 'category', 'file'], 'routeHits 字段集稳定')
})
