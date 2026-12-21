/**
 * test/knowledge-id-regex-adoption.test.mjs — 25 处受阻正则改引后的消费面行为回归
 * （2026-12-14-sillyspec-c1-c3-knowledge task-02）
 *
 * 每条用例对应一处受阻点的「新号可见」正例 + 「非法锚 fail-closed」反例，走各消费方公开 API：
 *  splitKnowledgeSections（distill 总闸）/ FR_SECTION_RE·FR_GLOBAL_ID_RE / buildKnowledgeGraph
 *  （supersedes 白名单·ghostBase·FR 节头·取代链列表）/ ANCHOR_RE·normalizeRow（写侧 fail-closed）/
 *  planRenumber（epoch 谓词）/ sectionMeta（redomain）/ docs-check parseDecisionEntries /
 *  knowledge-match parseDecisionEntries / planRedomain（FR_HEADER_RE）/ buildFrHeaderRegex（repair-paths）
 *  / buildDecisionSectionRegex gm（doctor 计数）。同文件既有 fr/core-engine 旧正则行为零回归由
 *  既有套件（decision-distill* / fr-index* / knowledge-graph / test-bindings）承担。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { splitKnowledgeSections } from '../src/decision-distill.js'
import { FR_SECTION_RE, FR_GLOBAL_ID_RE } from '../src/fr-index.js'
import { buildKnowledgeGraph } from '../src/knowledge-graph.js'
import { ANCHOR_RE, normalizeRow } from '../src/test-bindings.js'
import { planRenumber } from '../src/decision-renumber.js'
import { sectionMeta } from '../src/decision-redomain.js'
import { parseDecisionEntries as docsCheckParse } from '../src/docs-check.js'
import { parseDecisionEntries as matchParse } from '../src/knowledge-match.js'
import { planRedomain } from '../src/redomain.js'
import { buildFrHeaderRegex, buildDecisionSectionRegex } from '../src/knowledge-id.js'

const roots = []
const mk = (p) => { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

test('distill 总闸：splitKnowledgeSections 解析哈希尾决策段，原编号前缀提取含哈希全局号', () => {
  const md = [
    '# 决策知识 — daemon', '',
    '## D-daemon-3f9c2a12@v1 哈希尾新条目',
    '状态：implemented',
    '原编号：D-daemon-284@v1',
    '变更：2026-12-14-sillyspec-c1-c3-knowledge', '',
    '## D-011@v1 legacy 局部号',
    '状态：implemented',
    '变更：x', '',
    '## D-core-123abcde@v2 数字开头哈希',
    '状态：implemented',
    '原编号：D-007@v1',
    '变更：y', '',
  ].join('\n')
  const { sections } = splitKnowledgeSections(md)
  assert.equal(sections.length, 3)
  assert.equal(sections[0].number, 'D-daemon-3f9c2a12')
  assert.equal(sections[0].version, 1)
  assert.equal(sections[0].originNumber, 'D-daemon-284')
  assert.equal(sections[1].number, 'D-011', 'legacy 局部号零回归')
  assert.equal(sections[2].number, 'D-core-123abcde', '数字开头哈希尾完整（D-014）')
  assert.equal(sections[2].originNumber, 'D-007')
})

test('fr-index 导出常量：FR_SECTION_RE / FR_GLOBAL_ID_RE 接受哈希尾、拒 9 位尾', () => {
  const m = FR_SECTION_RE.exec('## FR-docs-consistency-3f9c2a12 标题')
  assert.equal(m[1], 'FR-docs-consistency-3f9c2a12'); assert.equal(m[3], '标题')
  assert.equal(FR_SECTION_RE.exec('## FR-x-123abcde9 y'), null)
  assert.ok(FR_GLOBAL_ID_RE.test('FR-core-123abcde'))
  assert.ok(!FR_GLOBAL_ID_RE.test('FR-core-123abcde9'))
  assert.ok(!FR_GLOBAL_ID_RE.test('FR-07'), '局部 FR 不是全局号')
})

test('knowledge-graph：哈希尾 FR 节头 / 取代链列表不截断 / 决策哈希尾节点与 supersedes 白名单', () => {
  const root = mk('kg-adoption-')
  const K = (p) => join(root, '.sillyspec', p)
  mkdirSync(K('knowledge/decisions'), { recursive: true })
  mkdirSync(K('knowledge/fr'), { recursive: true })
  mkdirSync(K('docs/proj/modules'), { recursive: true })
  writeFileSync(K('knowledge/INDEX.md'), ['# Knowledge Index', '', '## Decisions', '- core-engine|decision|决策 → [decisions/core-engine.md](decisions/core-engine.md)', '', '## FR 需求索引', '- core-engine|FR|需求|承接 → [fr/core-engine.md](fr/core-engine.md)', ''].join('\n'))
  writeFileSync(K('knowledge/decisions/core-engine.md'), [
    '# 决策知识 — core-engine', '',
    '## D-core-123abcde@v2 哈希尾决策',
    '状态：implemented',
    '变更：chg-a',
    'supersedes：D-core-abc12345@v1', '',
    '## D-core-abc12345@v1 被取代',
    '状态：implemented',
    '变更：chg-a', '',
  ].join('\n'))
  writeFileSync(K('knowledge/fr/core-engine.md'), [
    '# FR 索引 — core-engine', '',
    '## FR-core-engine-001 旧', '变更：chg-a', '状态：superseded', '',
    '## FR-core-123abcde 新哈希', '变更：chg-a', '状态：active',
    '取代链：FR-core-engine-001, FR-core-abcdef12 ← 本条目（chg-a 承接）', '',
    '## FR-core-abcdef12 另一哈希', '变更：chg-a', '状态：superseded', '',
  ].join('\n'))
  const g = buildKnowledgeGraph(join(root, '.sillyspec'))
  assert.ok(g.nodes.has('decision:decisions/core-engine.md#D-core-123abcde@v2@chg-a'), '哈希尾决策节点在场')
  const sup = g.byEdgeType.get('supersedes') || []
  assert.ok(sup.some((e) => e.t === 'decision:decisions/core-engine.md#D-core-abc12345@v1@chg-a' || e.t.includes('#D-core-abc12345@v1@chg-a')),
    '哈希尾 supersedes 引用建边（白名单不滤哈希尾）')
  const supFr = sup.filter((e) => e.s === 'FR-core-123abcde' || e.s.endsWith('#FR-core-123abcde'))
  assert.equal(supFr.length, 2, '取代链左侧两个哈希尾 id 均建边、不截成 -123')
  assert.ok(supFr.some((e) => e.t === 'FR-core-abcdef12' || e.t.endsWith('#FR-core-abcdef12')), '字母开头哈希尾亦完整')
})

test('test-bindings 写侧 fail-closed：ANCHOR_RE 接受哈希尾锚，9 位尾抛错', () => {
  assert.ok(ANCHOR_RE.test('FR-core-123abcde'))
  assert.ok(ANCHOR_RE.test('FR-backend-156'), '存量数字尾零回归')
  assert.ok(ANCHOR_RE.test('FR-07') && ANCHOR_RE.test('null'), '局部 / null 零回归')
  assert.ok(!ANCHOR_RE.test('FR-core-123abcde9'))
  const base = { reason: 'spec', state: 'active', confirmed_by: 'agent', row_id: 'chg:task-01:acc-0-deadbeef', tests: ['test/x.test.mjs「用例」'] }
  assert.throws(() => normalizeRow({ ...base, anchor: 'FR-core-123abcde9' }), /anchor 非法/)
  const ok = normalizeRow({ ...base, anchor: 'FR-core-123abcde' })
  assert.equal(ok.anchor, 'FR-core-123abcde')
})

test('decision-renumber epoch 谓词：哈希尾 epoch 段零触碰（untouchedEpoch 计入、不発迁移 op）', () => {
  const root = mk('renum-adopt-')
  mkdirSync(join(root, 'decisions'))
  writeFileSync(join(root, 'decisions', 'a.md'), [
    '# 决策知识 — a', '',
    '## D-001@v1 legacy', '状态：implemented', '',
    '## D-a-042@v1 epoch 数字', '状态：implemented', '原编号：D-002@v1', '',
    '## D-a-3f9c2a12@v1 epoch 哈希', '状态：implemented', '原编号：D-003@v1', '',
  ].join('\n'))
  const plan = planRenumber(root)
  assert.equal(plan.stats.legacySections, 1)
  assert.equal(plan.stats.untouchedEpoch, 2, '数字尾与哈希尾 epoch 段均零触碰')
  assert.equal(plan.files[0].ops.length, 1)
  assert.equal(plan.files[0].ops[0].fromId, 'D-001@v1')
})

test('decision-redomain sectionMeta / docs-check / knowledge-match：哈希尾决策节头解析', () => {
  const { sections } = splitKnowledgeSections('## D-core-123abcde@v2 标题\n状态：implemented\n变更：chg\n')
  const meta = sectionMeta(sections[0])
  assert.equal(meta.id, 'D-core-123abcde@v2'); assert.equal(meta.number, 'D-core-123abcde'); assert.equal(meta.change, 'chg')
  const dc = docsCheckParse('## D-core-123abcde@v2 标题\n状态：implemented\n')
  assert.equal(dc[0].id, 'D-core-123abcde@v2')
  // knowledge-match：INDEX 路由 + 域文件
  const root = mk('km-adopt-')
  mkdirSync(join(root, 'decisions'))
  writeFileSync(join(root, 'INDEX.md'), '# Knowledge Index\n\n## Decisions\n- core|decision|决策 → [decisions/core.md](decisions/core.md)\n')
  writeFileSync(join(root, 'decisions', 'core.md'), '## D-core-123abcde@v2 标题\n状态：implemented\n变更：chg\n')
  const hits = matchParse(root)
  assert.equal(hits.length, 1); assert.equal(hits[0].id, 'D-core-123abcde@v2'); assert.equal(hits[0].title, '标题')
})

test('redomain planRedomain（FR_HEADER_RE）与 repair-pairs 形态（buildFrHeaderRegex）：哈希尾 FR 识别', () => {
  const root = mk('rd-adopt-')
  mkdirSync(join(root, 'fr'))
  writeFileSync(join(root, 'fr', 'from.md'), '# FR 索引 — from\n\n## FR-from-001 旧\n变更：chg\n状态：active\n\n## FR-from-123abcde 哈希\n变更：chg\n状态：active\n')
  writeFileSync(join(root, 'fr', 'to.md'), '# FR 索引 — to\n')
  const plan = planRedomain({ knowledgeRoot: root, from: 'from', to: 'to' })
  const ids = (plan.candidates || plan.moves || plan.items || []).map((c) => c.id || c.number || c)
  assert.ok(JSON.stringify(plan).includes('FR-from-123abcde'), '哈希尾 FR 进迁移计划')
  const re = buildFrHeaderRegex({ domainClass: '[\\w-]' })
  assert.equal(re.exec('## FR-core-123abcde 标题')[1], 'FR-core-123abcde')
  assert.equal(re.exec('## FR-x-123abcde9 标题'), null)
  // doctor 计数形态（gm）：哈希尾条目不再隐身
  const gm = new RegExp(buildDecisionSectionRegex().source, 'gm')
  const count = ('## D-a-001@v1 x\n## D-a-3f9c2a12@v1 y\nfoo\n').match(gm).length
  assert.equal(count, 2)
})
