import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const fixturesDir = join(here, 'fixtures', 'a0-baseline')
const readFixture = (name) => JSON.parse(readFileSync(join(fixturesDir, name), 'utf8'))

// A0 身份键口径：仅「变更名 + 本地编号」构成身份键（无来源条目 → null，不参与组合）
const identityKey = (e) => (e && e.change && e.localId ? `${e.change}#${e.localId}` : null)

test('A0 冻结快照：FR 2403 / 组合 2400 / 三组重号', () => {
  const snap = readFixture('fr-snapshot.json')
  assert.equal(snap.sourceCommit, 'a1527344e407b664aba5b17ed99cbae25b9b1ef8')
  assert.equal(snap.total, 2403)
  assert.equal(snap.entries.length, 2403)

  const counts = new Map()
  for (const e of snap.entries) {
    const k = identityKey(e)
    assert.ok(k, `条目缺身份键：${e.domain}/${e.id}`)
    assert.ok(e.fullRef && e.fullRef.includes('requirements.md#'), `条目缺 fullRef：${e.id}`)
    assert.ok(typeof e.order === 'number' && e.order >= 1, `条目缺排序位次：${e.id}`)
    counts.set(k, (counts.get(k) || 0) + 1)
  }
  assert.equal(counts.size, 2400, '唯一「变更名+本地编号」组合应为 2400')

  const dups = [...counts.entries()].filter(([, n]) => n > 1).sort((a, b) => (a[0] < b[0] ? -1 : 1))
  assert.deepEqual(dups, [
    ['2026-09-25-fr-agent-writable#FR-01', 2],
    ['2026-09-26-full-autopilot-parity#FR-02', 2],
    ['2026-09-26-full-autopilot-parity#FR-03', 2]
  ], '三组真实重号应只读保留')
})

test('A0 冻结快照：模块索引 768 条含 114 条 ql- 前缀', () => {
  const snap = readFixture('module-index-snapshot.json')
  assert.equal(snap.sourceCommit, 'a1527344e407b664aba5b17ed99cbae25b9b1ef8')
  assert.equal(snap.moduleCount, 22)
  assert.equal(snap.modules.length, 22)
  assert.equal(snap.total, 768)

  const entries = snap.modules.flatMap((m) => m.entries)
  assert.equal(entries.length, 768, '22 个模块索引解析应到 768 条')
  const ql = entries.filter((e) => e.qlPrefix)
  assert.equal(ql.length, 114, '其中 114 条带历史 ql- 前缀')
  assert.equal(snap.qlPrefixCount, 114)
  assert.ok(ql.every((e) => e.name.startsWith('ql-')), 'qlPrefix 标记应与 ql- 前缀一致')

  for (const m of snap.modules) {
    assert.deepEqual(
      m.entries.map((e) => e.order),
      m.entries.map((_, i) => i + 1),
      `${m.module} 排序位次应连续保序`
    )
    for (const e of m.entries) assert.ok(typeof e.summary === 'string', `${m.module}/${e.name} 缺人工摘要`)
  }
})

test('A0 合成样本：7 类判定语义', () => {
  const { cases } = readFixture('synthetic-cases.json')
  assert.equal(cases.length, 7)
  const byKind = Object.fromEntries(cases.map((c) => [c.kind, c]))
  assert.deepEqual(Object.keys(byKind).sort(), [
    'change-rename',
    'domain-migration',
    'no-source',
    'replay',
    'revoke',
    'same-name-change',
    'same-title-different-content'
  ])

  // 无来源：不形成身份键
  assert.equal(identityKey(byKind['no-source'].input[0]), byKind['no-source'].expected.identityKey)

  // 同名变更：同名不同 localId 不构成重号
  {
    const c = byKind['same-name-change']
    const keys = new Set(c.input.map(identityKey))
    assert.equal(keys.size, c.expected.distinctKeys)
    assert.equal(new Set(c.input.map((e) => e.change)).size, 1)
    assert.equal(c.expected.sameChangeName, true)
  }

  // 同标题不同内容：标题不是身份键，不构成重号
  {
    const c = byKind['same-title-different-content']
    const keys = new Set(c.input.map(identityKey))
    assert.equal(keys.size, c.expected.distinctKeys)
    assert.equal(new Set(c.input.map((e) => e.title)).size, 1)
    assert.equal(c.expected.sameTitle, true)
  }

  // 迁域：同一 change+localId 跨域投影，身份键相同
  {
    const c = byKind['domain-migration']
    const [a, b] = c.input
    assert.equal(identityKey(a), identityKey(b))
    assert.equal(identityKey(a), c.expected.key)
    assert.equal(c.expected.identityKeysEqual, true)
  }

  // 改名：change 前缀变化 → 身份键变化（需重定向，不按标题误并）
  {
    const c = byKind['change-rename']
    const [a, b] = c.input
    assert.notEqual(identityKey(a), identityKey(b))
    assert.equal(a.title, b.title)
    assert.equal(c.expected.keysEqual, false)
  }

  // 撤销：revoked 不计入 active
  {
    const c = byKind['revoke']
    const active = c.input.filter((e) => e.status === 'active').length
    assert.equal(active, c.expected.activeCount)
  }

  // 重放：重复导入按身份键去重幂等
  {
    const c = byKind['replay']
    const keys = new Set(c.input.map(identityKey))
    assert.equal(keys.size, c.expected.uniqueKeysAfterReplay)
  }
})
