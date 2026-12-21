/**
 * test/knowledge-id.test.mjs — UID 单一源单测（2026-12-14-sillyspec-c1-c3-knowledge task-01）
 *
 * 防范的失败场景（每条独立）：
 * 1. 数字开头的哈希尾被截成数字号（D-014：FR 侧版本可选 + 后接自由标题，无结束边界时
 *    `FR-docs-consistency-3f9c2a12` → `FR-docs-consistency-3`，尾随字符吞进标题）
 * 2. 存量数字号解析漂移（两仓 9,099 条 FR 重读零差异为基线；本测试对本仓 knowledge 全部节头
 *    做新旧正则解析全等对照——新正则只放宽不收紧）
 * 3. 域 / 尾切分在连字符域 + 哈希尾形态下误切（D-foo-abcdef-123@v1 vs D-foo-abcdef@v1）
 * 4. mintHashId 非确定性 / 局部号归一不一致（'D-011' / '011' / 11 须同号）——跨机器撞号的根因
 * 5. extractFrLocalId 三处消费方各自解析漂移（D-013@v2：原编号 → 全文锚 → null 唯一来源）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ID_TAIL, buildDecisionSectionRegex, buildFrSectionRegex,
  buildGlobalDecisionIdRegex, buildGlobalFrIdRegex, isGlobalDecisionId, isGlobalFrId,
  buildGlobalUidFindAllRegex, mintHashId, extractFrLocalId,
} from '../src/knowledge-id.js'

const here = dirname(fileURLToPath(import.meta.url))
const knowledgeRoot = join(here, '..', '.sillyspec', 'knowledge')

// ── 决策节头正则 ──
test('决策节头：数字开头哈希尾完整解析（D-014）', () => {
  const re = buildDecisionSectionRegex()
  const m = re.exec('## D-daemon-3f9c2a12@v1 标题')
  assert.ok(m, '应匹配')
  assert.equal(m[1], 'D-daemon-3f9c2a12')
  assert.equal(m[2], '1')
  assert.equal(m[3], '标题')
})

test('决策节头：连字符域 + 哈希尾 / 连字符域 + 数字尾 双向切分唯一', () => {
  const re = buildDecisionSectionRegex()
  assert.equal(re.exec('## D-docs-consistency-3f9c2a12@v1')[1], 'D-docs-consistency-3f9c2a12')
  assert.equal(re.exec('## D-foo-abcdef-123@v1')[1], 'D-foo-abcdef-123')
  assert.equal(re.exec('## D-foo-abcdef@v1')[1], 'D-foo-abcdef')
})

test('决策节头：存量形态零影响（legacy 局部 / 全局数字尾 / 中文域）', () => {
  const re = buildDecisionSectionRegex()
  assert.equal(re.exec('## D-011@v1 legacy')[1], 'D-011')
  assert.equal(re.exec('## D-core-engine-061@v1 新增 distill-backfill')[1], 'D-core-engine-061')
  assert.equal(re.exec('## D-unmapped-550@v1')[1], 'D-unmapped-550')
  assert.equal(re.exec('## D-中文域-012@v2 x')[1], 'D-中文域-012')
})

test('决策节头：超 8 位字母数字尾 fail-closed（非铸形态不识别）', () => {
  const re = buildDecisionSectionRegex()
  assert.equal(re.exec('## D-daemon-3f9c2a12x@v1 标题'), null)
  assert.equal(re.exec('## D-x-abcde@v1 标题'), null, '5 位字母数字尾不满足 {6,8}')
})

// ── FR 节头正则 ──
test('FR 节头：数字开头哈希尾完整解析——原样正则截断的反例（D-014）', () => {
  const re = buildFrSectionRegex()
  assert.equal(re.exec('## FR-docs-consistency-3f9c2a12 标题')[1], 'FR-docs-consistency-3f9c2a12')
  assert.equal(re.exec('## FR-docs-consistency-3f9c2a13')[1], 'FR-docs-consistency-3f9c2a13')
  assert.equal(re.exec('## FR-core-123abcde x')[1], 'FR-core-123abcde')
})

test('FR 节头：存量形态零影响（带标题 / 行尾 / 带版本 / 下划线域）', () => {
  const re = buildFrSectionRegex()
  const a = re.exec('## FR-backend-156 路径去重')
  assert.equal(a[1], 'FR-backend-156'); assert.equal(a[2], undefined); assert.equal(a[3], '路径去重')
  assert.equal(re.exec('## FR-backend-156')[1], 'FR-backend-156')
  const b = re.exec('## FR-core-engine-004@v2 x')
  assert.equal(b[1], 'FR-core-engine-004'); assert.equal(b[2], '2')
  assert.equal(re.exec('## FR-tool_gateway-001 x')[1], 'FR-tool_gateway-001')
})

test('FR 节头：超 8 位字母数字尾 fail-closed', () => {
  assert.equal(buildFrSectionRegex().exec('## FR-x-123abcde9 x'), null)
})

// ── 全匹配校验 ──
test('isGlobalDecisionId / isGlobalFrId：数字尾与哈希尾全匹配，前缀 / 超长 / 非法尾拒收', () => {
  assert.ok(isGlobalDecisionId('D-daemon-284'))
  assert.ok(isGlobalDecisionId('D-daemon-3f9c2a12'))
  assert.ok(isGlobalDecisionId('D-docs-consistency-004'))
  assert.ok(!isGlobalDecisionId('D-011'), 'legacy 局部号不是全局号')
  assert.ok(!isGlobalDecisionId('D-daemon-3f9c2a12x'), '9 位尾')
  assert.ok(!isGlobalDecisionId('xD-daemon-284'), '前缀')
  assert.ok(!isGlobalDecisionId('D-daemon-284@v1'), '带版本非纯 id')
  assert.ok(isGlobalFrId('FR-backend-156'))
  assert.ok(isGlobalFrId('FR-core-123abcde'))
  assert.ok(!isGlobalFrId('FR-x-123abcde9'))
  assert.ok(!isGlobalFrId('FR-07'), '局部 FR 号')
  // 构造的正则与导出常量一致（供 task-02 改引后对账）
  assert.ok(buildGlobalDecisionIdRegex().source.includes(ID_TAIL))
  assert.ok(buildGlobalFrIdRegex().source.includes(ID_TAIL))
})

// ── 存量零差异对照：本仓 knowledge 全部节头，新旧正则解析全等 ──
test('存量零差异：本仓 knowledge/decisions 与 knowledge/fr 全部节头新旧正则解析全等', (t) => {
  if (!existsSync(knowledgeRoot)) { t.skip('本仓 knowledge 目录不存在'); return }
  const oldDec = /^## (D-(?:[A-Za-z0-9_\-一-鿿]+-)?\d+)@v(\d+)\s*(.*)$/
  const oldFr = /^## (FR-[a-z0-9_-]+-\d+)(?:@v(\d+))?\s*(.*)$/
  const newDec = buildDecisionSectionRegex()
  const newFr = buildFrSectionRegex()
  let checked = 0
  for (const [sub, o, n] of [['decisions', oldDec, newDec], ['fr', oldFr, newFr]]) {
    const dir = join(knowledgeRoot, sub)
    if (!existsSync(dir)) continue
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.md'))) {
      for (const line of readFileSync(join(dir, f), 'utf8').split(/\r?\n/)) {
        if (!line.startsWith('## ')) continue
        const a = o.exec(line), b = n.exec(line)
        assert.equal(b?.[1], a?.[1], `${sub}/${f} 节头解析漂移：${line}`)
        assert.equal(b?.[2], a?.[2], `${sub}/${f} 版本漂移：${line}`)
        if (a) checked++
      }
    }
  }
  assert.ok(checked > 100, `对照样本过少：${checked}`)
})

// ── mintHashId ──
test('mintHashId：确定性、8 位小写 base36、同输入同号、不同输入异号、10 组无碰撞', () => {
  assert.equal(mintHashId('2026-12-14-sillyspec-c1-c3-knowledge', 'decision', '001'),
    mintHashId('2026-12-14-sillyspec-c1-c3-knowledge', 'decision', '001'))
  const seen = new Set()
  for (let i = 1; i <= 10; i++) {
    const id = mintHashId('2026-12-14-sillyspec-c1-c3-knowledge', 'fr', String(i))
    assert.match(id, /^[a-z0-9]{8}$/)
    assert.ok(!seen.has(id), `碰撞：${id}`)
    seen.add(id)
  }
  assert.notEqual(mintHashId('a', 'decision', '1'), mintHashId('a', 'fr', '1'), 'kind 进哈希')
  assert.notEqual(mintHashId('a', 'decision', '1'), mintHashId('b', 'decision', '1'), 'changeName 进哈希')
})

test('mintHashId：局部号归一——D-011 / 011 / 11 / "11" 同号；非法输入抛错', () => {
  const ref = mintHashId('c', 'decision', '11')
  assert.equal(mintHashId('c', 'decision', 'D-011'), ref)
  assert.equal(mintHashId('c', 'decision', '011'), ref)
  assert.equal(mintHashId('c', 'decision', 11), ref)
  assert.throws(() => mintHashId('c', 'decision', 'abc'), /局部号/)
  assert.throws(() => mintHashId('c', 'decision', NaN), /局部号/)
})

// ── extractFrLocalId ──
test('extractFrLocalId：原编号字段优先 → 全文锚 → null（D-013@v2 唯一来源）', () => {
  assert.equal(extractFrLocalId({ origin: 'FR-07', lines: [] }), '7')
  assert.equal(extractFrLocalId({ origin: 'FR-011', lines: [] }), '11')
  // 原编号优先于全文锚
  assert.equal(extractFrLocalId({ origin: 'FR-07', lines: ['全文：.sillyspec/changes/archive/x/requirements.md#FR-09'] }), '7')
  // 全文锚（平台仓 FR-backend-146 真实形态）
  assert.equal(extractFrLocalId({ origin: null, lines: [
    '## FR-backend-146 ppm_ps_plan_node_detail',
    '变更：2026-11-18-session-linked-repos-git-refs',
    '全文：.sillyspec/changes/archive/2026-11-18-session-linked-repos-git-refs/requirements.md#FR-07',
  ] }), '7')
  // 均无 → null
  assert.equal(extractFrLocalId({ origin: null, lines: ['## FR-x-001 无锚条目', '变更：y'] }), null)
  assert.equal(extractFrLocalId(null), null)
  // 原编号为全局形态时不当作局部号，回退全文锚
  assert.equal(extractFrLocalId({ origin: 'FR-backend-146', lines: ['全文：…/requirements.md#FR-07'] }), '7')
})

test('buildGlobalUidFindAllRegex：自由文本提取双形态全局号 + 结束边界（FR 数字开头哈希尾不截断）', () => {
  const text = '关联 D-unmapped-537@v1 / FR-core-123abcde / FR-core-001；提及 XFR-core-002 与 D-core-003@v1x 不计'
  const hits = text.match(buildGlobalUidFindAllRegex())
  assert.deepEqual(hits, ['D-unmapped-537@v1', 'FR-core-123abcde', 'FR-core-001'], '双形态命中、越界/前缀不命中（实际 ' + JSON.stringify(hits) + '）')
})
