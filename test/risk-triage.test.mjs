import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { RISK_DIMENSIONS, parseRiskTriage, computeEffectiveRelevant } from '../src/risk-triage.js'
import { DESIGN_QUESTIONS } from '../src/flow-draft.js'

const table = (rows) => `## 风险自判\n\n| 维度 | 相关性 | 依据 |\n|---|---|---|\n${rows.join('\n')}\n`

test('RISK_DIMENSIONS 与 DESIGN_QUESTIONS 维度标题一致', () => {
  for (const d of RISK_DIMENSIONS) {
    const sec = DESIGN_QUESTIONS.sections.find((s) => s.key === d.key)
    assert.ok(sec, `missing section ${d.key}`)
    assert.equal(d.heading, sec.heading)
  }
})

test('4 行表解析相关/不相关与依据，effectiveRelevant 计算', () => {
  const text = table([
    '| 接口契约 | 相关 | 新增导出 |',
    '| 边界与并发（盲维四问——每问必答，答不了即设计缺口） | 不相关 | 无并发 |',
    '| 风险与死路 | 不相关 | 无迁移 |',
    '| 入口与边界 | 相关 | 新增命令 |',
  ])
  const t = parseRiskTriage(text)
  assert.deepEqual(t.invalid, [])
  assert.deepEqual(t.missing, [])
  assert.equal(t.rows.find((r) => r.key === 'contract').relevant, true)
  assert.deepEqual(computeEffectiveRelevant({ triage: t, supplemented: ['risks'] }), ['contract', 'risks', 'entries'])
})

test('全部不相关简写与混用拒绝', () => {
  const t = parseRiskTriage('## 风险自判\n\n全部不相关：纯文档改动\n')
  assert.equal(t.shorthand, true)
  assert.equal(t.rows.length, 4)
  assert.ok(t.rows.every((r) => r.relevant === false))
  const mixed = parseRiskTriage(table(['| 接口契约 | 相关 | x |']) + '\n全部不相关：y\n')
  assert.ok(mixed.invalid.some((s) => s.includes('混用')))
  const bad = parseRiskTriage(table(['| 接口契约 | 也许 | x |', '| 风险与死路 | 不相关 | y |', '| 入口与边界 | 不相关 | z |', '| 边界与并发 | 不相关 | w |']))
  assert.ok(bad.invalid.some((s) => s.includes('取值非法')))
})

test('risk-triage/risk-signals 零仓内 import', () => {
  for (const f of ['src/risk-triage.js', 'src/risk-signals.js']) {
    const s = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
    assert.ok(!/from\s+['"]\.\//.test(s), `${f} must not import repo modules`)
  }
})
