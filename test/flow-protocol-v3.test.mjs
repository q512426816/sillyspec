import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { draftAll, verifyFlowDrafts, verifyThinDocsV3, splitDesignBlocks, DRAFT_SCHEMA_V2, DRAFT_SCHEMA_V3 } from '../src/flow-draft.js'
import { parseRiskTriage } from '../src/risk-triage.js'

const INPUT = '轻量流程文档协议精简\n\n动机说明\n\n成功标准：\n- 文档生成减少重复\n- 风险按需展开'
function setup(protocol) {
  const root = mkdtempSync(join(tmpdir(), 'ss-v3-'))
  const changeDir = join(root, 'changes', 'c1')
  const runtimeRoot = join(root, '.runtime')
  const ledgerPath = join(runtimeRoot, 'state', 'draft-ledger-c1.json')
  mkdirSync(changeDir, { recursive: true })
  mkdirSync(join(runtimeRoot, 'state'), { recursive: true })
  draftAll({ changeDir, change: 'c1', input: INPUT, runtimeRoot, protocol })
  return { root, changeDir, runtimeRoot, ledgerPath }
}

function fillValid(changeDir) {
  writeFileSync(join(changeDir, 'design.md'), `---
author: t
---
# 设计记录
## 做法概述
采用 v3 协议精简撰写面。
## 风险自判
全部不相关：纯文档协议改动
## 文件变更清单
| 操作 | 文件路径 | 说明 |
|---|---|---|
| 修改 | src/x.js | 测试 |
`, 'utf8')
  const r = readFileSync(join(changeDir, 'requirements.md'), 'utf8')
  writeFileSync(join(changeDir, 'requirements.md'), r.replace(/FR-0\d: （待填[^\n]*/g, (m) => m.split(':')[0] + ': 不适用：协议测试面'), 'utf8')
}

test('draftAll 默认 v2，显式 v3 生成精简骨架', () => {
  const s2 = setup(undefined)
  assert.equal(JSON.parse(readFileSync(s2.ledgerPath, 'utf8')).schemaVersion, DRAFT_SCHEMA_V2)
  const p2 = readFileSync(join(s2.changeDir, 'proposal.md'), 'utf8')
  assert.ok(p2.includes('成功标准') && p2.indexOf('成功标准：') >= 0)
  const s3 = setup('v3')
  assert.equal(JSON.parse(readFileSync(s3.ledgerPath, 'utf8')).schemaVersion, DRAFT_SCHEMA_V3)
  const d3 = readFileSync(join(s3.changeDir, 'design.md'), 'utf8')
  assert.ok(d3.includes('## 风险自判') && d3.includes('## 文件变更清单'))
  assert.ok(!d3.includes('## 接口契约'), 'v3 骨架不预渲染未展开维度问题节')
  const r3 = readFileSync(join(s3.changeDir, 'requirements.md'), 'utf8')
  assert.ok(r3.includes('- 行为规定：复用成功标准原文'))
  assert.ok(!r3.includes('（待撰写'))
  const p3 = readFileSync(join(s3.changeDir, 'proposal.md'), 'utf8')
  assert.equal((p3.match(/文档生成减少重复/g) || []).length, 1)
  for (const s of [s2, s3]) rmSync(s.root, { recursive: true, force: true })
})

test('verifyThinDocsV3 通过合法 v3 文档，拒收缺风险自判与复用门槛', () => {
  const s = setup('v3')
  fillValid(s.changeDir)
  const ok = verifyFlowDrafts({ changeDir: s.changeDir, change: 'c1', runtimeRoot: s.runtimeRoot })
  assert.equal(ok.schema, 3)
  assert.deepEqual(ok.violations, [])
  const bad = readFileSync(join(s.changeDir, 'requirements.md'), 'utf8').replace('- 行为规定：复用成功标准原文', '- 行为规定：含糊描述')
  writeFileSync(join(s.changeDir, 'requirements.md'), bad, 'utf8')
  const r = verifyFlowDrafts({ changeDir: s.changeDir, change: 'c1', runtimeRoot: s.runtimeRoot })
  assert.ok(r.violations.some((v) => v.includes('强度词')))
  rmSync(s.root, { recursive: true, force: true })
})

test('首次合法补答候选维度不被 effectiveRelevant 白名单提前拒绝；既有正文改动拒收', () => {
  const s = setup('v3')
  fillValid(s.changeDir)
  const before = readFileSync(join(s.changeDir, 'design.md'), 'utf8')
  const baseline = { ...splitDesignBlocks(before) }
  const withCandidate = before + '\n## 风险与死路\n\n本方案最大的风险是什么？试过但放弃的方案及放弃理由？\n\n已评估：风险为文档兼容性，无迁移。\n'
  writeFileSync(join(s.changeDir, 'design.md'), withCandidate, 'utf8')
  const r = verifyThinDocsV3({ changeDir: s.changeDir, ledger: JSON.parse(readFileSync(s.ledgerPath, 'utf8')), specBaseline: baseline, effectiveRelevant: [] })
  assert.ok(!r.violations.some((v) => v.includes('spec_baseline')), JSON.stringify(r.violations))
  const drifted = withCandidate.replace('采用 v3 协议精简撰写面。', '改写了既有做法。')
  writeFileSync(join(s.changeDir, 'design.md'), drifted, 'utf8')
  const r2 = verifyThinDocsV3({ changeDir: s.changeDir, ledger: JSON.parse(readFileSync(s.ledgerPath, 'utf8')), specBaseline: baseline, effectiveRelevant: [] })
  assert.ok(r2.violations.some((v) => v.includes('spec_baseline 块被修改')))
  // 重复受管标题：修改已批准正文后追加同名原章节，不得用后出现的同名块覆盖哈希绕过基线
  const dup = before.replace('采用 v3 协议精简撰写面。', '篡改已批准做法。') + '\n## 做法概述\n采用 v3 协议精简撰写面。\n'
  const dupSplit = splitDesignBlocks(dup)
  assert.ok(Array.isArray(dupSplit.duplicates) && dupSplit.duplicates.includes('## 做法概述'), 'splitDesignBlocks 应报告重复受管标题')
  writeFileSync(join(s.changeDir, 'design.md'), dup, 'utf8')
  const r3 = verifyThinDocsV3({ changeDir: s.changeDir, ledger: JSON.parse(readFileSync(s.ledgerPath, 'utf8')), specBaseline: baseline, effectiveRelevant: [] })
  assert.ok(r3.violations.some((v) => /重复受管标题/.test(v)), JSON.stringify(r3.violations))
  // 追加非维度章节：即使未带补答，也应被基线层拒收
  const extra = before + '\n## 额外附注\n\n补充说明。\n'
  writeFileSync(join(s.changeDir, 'design.md'), extra, 'utf8')
  const r4 = verifyThinDocsV3({ changeDir: s.changeDir, ledger: JSON.parse(readFileSync(s.ledgerPath, 'utf8')), specBaseline: baseline, effectiveRelevant: [] })
  assert.ok(r4.violations.some((v) => /spec_baseline 新增非法块/.test(v)), JSON.stringify(r4.violations))
  rmSync(s.root, { recursive: true, force: true })
})
