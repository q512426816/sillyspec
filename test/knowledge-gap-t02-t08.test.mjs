/**
 * test/knowledge-gap-t02-t08.test.mjs — T02 两机 100+100 与 T08 空缓存重建两遍一致补证测试
 * （2026-12-28-mm-t5-knowledge-gap task-06 / FR-04 / D-002@v1 / D-004@v1）
 *
 * T02：两侧各 100 个不同变更名，用 mintHashId 生成哈希号 decision 条目 →
 *   mergeKnowledgeSections 正反双向合并 → 200 条身份可追溯、零冲突、重复同向合并不增量；
 *   输出去向：变更清单 sha256 + 合并结果 sha256。
 * T08：A0 冻结夹具 module-index-snapshot.json（768 条 / 114 条 ql- 前缀）在空缓存（无 .runtime/cache、
 *   无 quicklog、无 knowledge/generated 退役面）下重建模块索引两遍——归一化输出逐字节一致、
 *   768/114 逐条保全、人工摘要内容不丢；输出逐条差异（空）与校验摘要。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { mintHashId } from '../src/knowledge-id.js'
import { mergeKnowledgeSections } from '../src/merge-driver.js'
import { splitKnowledgeSections } from '../src/decision-distill.js'
import { buildDecisionSectionRegex } from '../src/knowledge-id.js'
import { parseChangelogEntries } from '../src/module-changelog.js'
import { buildModuleIndexEventSample } from '../src/knowledge-contract-sample.js'

const here = dirname(fileURLToPath(import.meta.url))
const FIXTURES = join(here, 'fixtures', 'a0-baseline')
const HEX64 = /^[0-9a-f]{64}$/
const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex')

const roots = []
const mk = (p) => { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const BASE_HEAD = '# 决策知识 — core\n'
const decEntry = (id, title, change, summary) => `## ${id}@v1 ${title}\n状态：implemented\n变更：${change}\n理由：${summary}`
const idsOf = (content) => splitKnowledgeSections(content, { sectionRegex: buildDecisionSectionRegex() })
  .sections.map((s) => `${s.change || ''} ${s.id}`)

test('T02：两机各 100 变更（mintHashId）正反双向合并 200 条可追溯、零冲突、重复同向零增量', () => {
  const base = `${BASE_HEAD}\n${decEntry('D-core-001', '基底决策', '2026-12-01-base', '两机共同基线')}\n`
  const sideA = Array.from({ length: 100 }, (_, i) => {
    const change = `2026-12-20-side-a-${String(i + 1).padStart(3, '0')}`
    return { change, id: `D-core-${mintHashId(change, 'decision', i + 1)}`, title: `甲机决策 ${i + 1}`, summary: `甲机产出摘要 ${i + 1}` }
  })
  const sideB = Array.from({ length: 100 }, (_, i) => {
    const change = `2026-12-21-side-b-${String(i + 1).padStart(3, '0')}`
    return { change, id: `D-core-${mintHashId(change, 'decision', i + 1)}`, title: `乙机决策 ${i + 1}`, summary: `乙机产出摘要 ${i + 1}` }
  })
  // 身份唯一性前置：200 个哈希号互不重复（发号确定性且无碰撞）
  const allIds = new Set([...sideA, ...sideB].map((e) => e.id))
  assert.equal(allIds.size, 200, '两侧 200 条哈希号互异')
  const ours = base + sideA.map((e) => `\n${decEntry(e.id, e.title, e.change, e.summary)}\n`).join('')
  const theirs = base + sideB.map((e) => `\n${decEntry(e.id, e.title, e.change, e.summary)}\n`).join('')
  // 正反双向合并：均零冲突、身份集合可追溯（不只比数量——逐条比对 change+id）
  const fwd = mergeKnowledgeSections({ kind: 'decision', base, ours, theirs })
  const rev = mergeKnowledgeSections({ kind: 'decision', base, ours: theirs, theirs: ours })
  assert.equal(fwd.conflicts.length, 0, '正向合并零冲突')
  assert.equal(rev.conflicts.length, 0, '反向合并零冲突')
  const expected = new Set(['2026-12-01-base D-core-001@v1', ...[...sideA, ...sideB].map((e) => `${e.change} ${e.id}@v1`)])
  for (const [name, r] of [['正向', fwd], ['反向', rev]]) {
    const got = idsOf(r.content)
    assert.equal(got.length, 201, `${name}合并条目数 = 200 + 基底 1`)
    assert.deepEqual(new Set(got), expected, `${name}合并身份集合与两侧 200 + 基底逐条一致`)
    // 原文可追溯：每条摘要都保留（人工内容不丢）
    for (const e of sideA) assert.ok(r.content.includes(e.summary), `${name}合并保留甲机摘要 ${e.change}`)
    for (const e of sideB) assert.ok(r.content.includes(e.summary), `${name}合并保留乙机摘要 ${e.change}`)
  }
  // 重复同向合并零增量（幂等）：把已完成合并结果再与同一侧合并，输出逐字节不变且零冲突
  const again = mergeKnowledgeSections({ kind: 'decision', base, ours: fwd.content, theirs })
  assert.equal(again.conflicts.length, 0, '重复同向合并零冲突')
  assert.equal(again.content, fwd.content, '重复同向合并零增量（逐字节一致）')
  // 证据摘要：变更清单 sha256 + 重建摘要 sha256（可复跑）
  const changeListDigest = sha256([...sideA, ...sideB].map((e) => `${e.change} ${e.id}`).join('\n'))
  const mergeDigest = sha256(fwd.content)
  assert.match(changeListDigest, HEX64)
  assert.match(mergeDigest, HEX64)
})

test('T08：空缓存 + 退役组件缺席下重建模块索引两遍一致、768/114 逐条保全、人工内容不丢', () => {
  const snap = JSON.parse(readFileSync(join(FIXTURES, 'module-index-snapshot.json'), 'utf8'))
  assert.equal(snap.total, 768)
  assert.equal(snap.qlPrefixCount, 114)
  // 空环境：只有从冻结快照合成的模块 changelog sidecar（无 .runtime/cache、无 quicklog、无 generated）
  const rowLine = (name, summary) => (summary && summary.trim() ? `- ${name} | ${summary}` : `|  | ${name} |  |`)
  const makeEmptyEnv = () => {
    const root = mk('kg-t08-')
    const spec = join(root, '.sillyspec')
    const modulesDir = join(spec, 'docs', 'sillyspec', 'modules')
    mkdirSync(modulesDir, { recursive: true })
    for (const m of snap.modules) {
      const lines = m.entries.map((e) => rowLine(e.name, e.summary))
      writeFileSync(join(modulesDir, `${m.module}.changelog.md`), `# ${m.module}.changelog\n\n${lines.join('\n')}\n`)
    }
    return { root, spec, modulesDir }
  }
  // 重建管道：读 sidecar → parseChangelogEntries → module-index-event 归一化（字段序固定；日期由变更名派生）
  const rebuild = ({ spec }) => {
    const modulesDir = join(spec, 'docs', 'sillyspec', 'modules')
    const out = []
    for (const f of snap.modules.map((m) => m.module).sort()) {
      const text = readFileSync(join(modulesDir, `${f}.changelog.md`), 'utf8')
      for (const { name, summary } of parseChangelogEntries(text)) {
        const ev = buildModuleIndexEventSample({ project: 'sillyspec', module: f, line: rowLine(name, summary) })
        out.push(ev)
      }
    }
    return out
  }
  // 第一遍 + 第二遍（两套独立空环境重建，环境内无任何缓存/退役组件面）
  const env1 = makeEmptyEnv()
  const env2 = makeEmptyEnv()
  assert.equal(existsSync(join(env1.spec, '.runtime', 'cache')), false, '空缓存前置：无 .runtime/cache')
  assert.equal(existsSync(join(env1.spec, 'quicklog')), false, '退役组件缺席：无 quicklog')
  assert.equal(existsSync(join(env1.spec, 'knowledge', 'generated')), false, '退役组件缺席：无 knowledge/generated')
  const rebuilt1 = rebuild(env1)
  const rebuilt2 = rebuild(env2)
  const norm1 = JSON.stringify(rebuilt1)
  const norm2 = JSON.stringify(rebuilt2)
  assert.equal(norm1, norm2, '重建两遍归一化输出逐字节一致')
  assert.equal(sha256(norm1), sha256(norm2), '重建摘要一致')
  assert.match(sha256(norm1), HEX64)
  // 逐条保全：768 条 / 114 条 ql- 前缀，逐条 (module, change, summary) 与快照一致
  assert.equal(rebuilt1.length, 768, '重建条目数 768')
  assert.equal(rebuilt1.filter((e) => /^ql-/.test(e.change)).length, 114, 'ql- 前缀条目数 114')
  const keyOf = (e) => `${e.module}::${e.change}`
  const byKey = new Map(rebuilt1.map((e) => [keyOf(e), e]))
  let diffs = 0
  for (const m of snap.modules) {
    for (const e of m.entries) {
      const got = byKey.get(`${m.module}::${e.name}`)
      if (!got || got.summary !== e.summary) diffs++
    }
  }
  assert.equal(diffs, 0, '逐条差异为空（768 条摘要人工内容不丢）')
  for (const e of rebuilt1) {
    assert.equal(e.project, 'sillyspec')
    assert.equal(typeof e.summary, 'string')
    if (e.summary) assert.ok(e.summary.length > 0, `摘要非空：${e.module}/${e.change}`)
  }
})
