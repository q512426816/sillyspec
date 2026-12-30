/**
 * flow-spec-validity.test.mjs — FR-01 / FR-03 统一只读有效性判定与依赖分量哈希
 *
 * 覆盖：
 *   ① v3 已批准且基线一致 → 当前有效、历史批准分列、无下一操作；
 *   ② v3 契约块被改 / 声明块被改 → 当前无效（漂移）、原因精确（spec_baseline_block_modified / declaration_changed）、唯一恢复动作 flow approve；
 *   ③ 只读零写盘：evaluateSpecValidity 前后 flow-state 文件与目录条目逐字节不变；
 *   ④ v2 / legacy 兼容：无 v3 基线不判漂移、legacy 标记；
 *   ⑤ micro 基线漂移判定（tasks 头部块改动）；
 *   ⑥ computeSpecDependencyBasis 分量稳定且逐分量敏感；
 *   ⑦ 验收适用性：skip/self 行为/清单/风险未变仍适用、变更即失配；agent 证据内容一致校验。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const { splitDesignBlocks } = await import(pathToFileURL(join(ROOT, '..', 'src', 'flow-draft.js')).href)
const {
  evaluateSpecValidity, computeSpecDependencyBasis, evaluateAcceptanceApplicability, renderValidityLines,
} = await import(pathToFileURL(join(ROOT, '..', 'src', 'flow-validity.js')).href)

const CHANGE = '2026-12-30-fsv'

function designText({ contract = '改 src/a.js 的行为。', entry = 'flow done', decl = '| 修改 | src/a.js | 说明 |' } = {}) {
  return [
    '# 设计记录（Design Record）— fixture', '',
    '## 做法概述', contract, '',
    '## 风险自判', '',
    '| 维度 | 相关性 | 依据 |', '|---|---|---|',
    '| 接口契约 | 相关 | 见接口契约节 |',
    '| 边界与并发（盲维四问——每问必答，答不了即设计缺口） | 不相关 | 纯本地 |',
    '| 风险与死路 | 不相关 | 无 |',
    '| 入口与边界 | 相关 | 见入口与边界节 |', '',
    '## 接口契约', '', '- 行为：' + contract, '',
    '## 入口与边界', '',
    '| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |', '|---|---|---|---|---|',
    `| ${entry} | 正常 | 高 | FR-01 | — |`, '',
    '## 文件变更清单', '',
    '| 操作 | 文件路径 | 说明 |', '|---|---|---|', decl, '',
  ].join('\n')
}

function baselineOf(dText, declaredPaths = ['src/a.js']) {
  const split = splitDesignBlocks(dText)
  return {
    design_sha256: 'x',
    blocks: split.blocks,
    order: split.order,
    recorded_at: '2026-12-30T00:00:00.000Z',
    recorded_by: 't',
    source: 'approve',
    declared_paths: declaredPaths,
  }
}

function makeFixture({ design, requirements = '### FR-01: x\n- 行为规定：必须工作\n', st = {} } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'fsv-'))
  const dir = join(cwd, '.sillyspec', 'changes', CHANGE)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'design.md'), design)
  writeFileSync(join(dir, 'requirements.md'), requirements)
  const base = { tier: 'thin', doc_protocol: 'v3', spec_approved: true, spec_approved_channel: 'user-confirmed', spec_approved_at: '2026-12-30T00:00:00.000Z' }
  const state = { ...base, spec_baseline: baselineOf(design), ...st }
  // 写一份精简 flow-state（零写盘断言只看文件不变，不要求 evaluator 自行读取）
  writeFileSync(join(dir, 'flow-state.yaml'), 'tier: thin\ndoc_protocol: v3\nspec_approved: true\n')
  return { cwd, dir, state }
}

test('① v3 已批准且基线一致：历史批准与当前有效性分列且有效，无下一操作', () => {
  const dText = designText()
  const { cwd, dir, state } = makeFixture({ design: dText })
  try {
    const v = evaluateSpecValidity({ changeDir: dir, change: CHANGE, st: state, cwd })
    assert.equal(v.protocol, 'v3')
    assert.equal(v.approval.historicallyApproved, true)
    assert.equal(v.approval.channel, 'user-confirmed')
    assert.equal(v.current.valid, true)
    assert.equal(v.current.state, 'valid')
    assert.equal(v.drift.drifted, false)
    assert.equal(v.nextAction, null)
    assert.equal(v.legacy, false)
    const r = renderValidityLines(v)
    assert.match(r.historyLine, /历史批准/)
    assert.match(r.currentLine, /当前有效性：✅ 有效/)
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('② 契约块被改 → 当前无效（漂移）原因精确且给唯一恢复动作；声明块被改 → declaration_changed', () => {
  const dText = designText()
  const { cwd, dir, state } = makeFixture({ design: dText })
  try {
    // 契约块改动
    writeFileSync(join(dir, 'design.md'), designText({ contract: '改成别的行为。' }))
    const v1 = evaluateSpecValidity({ changeDir: dir, change: CHANGE, st: state, cwd })
    assert.equal(v1.current.valid, false)
    assert.equal(v1.current.state, 'drifted')
    assert.ok(v1.current.reasons.some((r) => r.code === 'spec_baseline_block_modified' && /接口契约|做法概述/.test(r.detail)), JSON.stringify(v1.current.reasons))
    assert.ok(v1.nextAction && /flow approve --change/.test(v1.nextAction.command))
    assert.equal(v1.nextAction.requiresUser, true)
    assert.equal(v1.drift.declarationChanged, false)
    // 声明块改动
    writeFileSync(join(dir, 'design.md'), designText({ decl: '| 修改 | src/a.js | 说明 |\n| 新增 | test/new.test.mjs | 说明 |' }))
    const v2 = evaluateSpecValidity({ changeDir: dir, change: CHANGE, st: state, cwd })
    assert.equal(v2.current.state, 'drifted')
    assert.ok(v2.current.reasons.some((r) => r.code === 'declaration_changed'), JSON.stringify(v2.current.reasons))
    assert.equal(v2.drift.declarationChanged, true)
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('③ 只读零写盘：evaluateSpecValidity 前后 flow-state 与目录条目不变', () => {
  const dText = designText()
  const { cwd, dir, state } = makeFixture({ design: dText })
  try {
    writeFileSync(join(dir, 'design.md'), designText({ contract: '漂移内容。' }))
    const statePath = join(dir, 'flow-state.yaml')
    const beforeState = readFileSync(statePath, 'utf8')
    const beforeEntries = readdirSync(dir).sort()
    const v = evaluateSpecValidity({ changeDir: dir, change: CHANGE, st: state, cwd })
    assert.equal(v.current.state, 'drifted')
    assert.equal(readFileSync(statePath, 'utf8'), beforeState, 'flow-state 不得被写回')
    assert.deepEqual(readdirSync(dir).sort(), beforeEntries, '目录不得新增/删除文件')
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('④ v2 / legacy 兼容：不判 v3 基线漂移且 legacy 标记', () => {
  const dText = designText()
  const { cwd, dir } = makeFixture({ design: dText })
  try {
    const v2 = evaluateSpecValidity({ changeDir: dir, change: CHANGE, st: { tier: 'thin', doc_protocol: 'v2', spec_approved: true }, cwd })
    assert.equal(v2.protocol, 'v2')
    assert.equal(v2.current.valid, true)
    assert.equal(v2.legacy, true)
    const legacy = evaluateSpecValidity({ changeDir: dir, change: CHANGE, st: { tier: 'thin', spec_approved: true }, cwd })
    assert.equal(legacy.protocol, 'legacy')
    assert.equal(legacy.current.valid, true)
    assert.equal(legacy.legacy, true)
    const unapproved = evaluateSpecValidity({ changeDir: dir, change: CHANGE, st: { tier: 'thin', doc_protocol: 'v2' }, cwd })
    assert.equal(unapproved.current.valid, false)
    assert.equal(unapproved.current.state, 'unapproved')
    assert.equal(unapproved.nextAction.command, `sillyspec flow approve --change ${CHANGE}`)
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('⑤ micro 基线漂移：tasks 头部块改动 → micro_baseline_drift；未改动 → 有效', async () => {
  const { buildMicroSpecBaseline } = await import(pathToFileURL(join(ROOT, '..', 'src', 'flow-micro.js')).href)
  const cwd = mkdtempSync(join(tmpdir(), 'fsv-micro-'))
  const dir = join(cwd, '.sillyspec', 'changes', CHANGE)
  mkdirSync(dir, { recursive: true })
  const tasksMd = '# 任务\n\n- [ ] task-01: 做事\n'
  writeFileSync(join(dir, 'tasks.md'), tasksMd)
  const anchor = { change: CHANGE, scope: ['src/a.js'] }
  const sb = buildMicroSpecBaseline({ tasksMd, microAnchor: anchor, by: 'approve', source: 'approve' })
  const st = { tier: 'thin', mode: 'micro', spec_approved: true, micro_anchor: anchor, spec_baseline: sb }
  try {
    const ok = evaluateSpecValidity({ changeDir: dir, change: CHANGE, st, cwd })
    assert.equal(ok.protocol, 'micro')
    assert.equal(ok.current.valid, true)
    writeFileSync(join(dir, 'tasks.md'), '# 任务（被改头）\n\n- [ ] task-01: 做事\n')
    const bad = evaluateSpecValidity({ changeDir: dir, change: CHANGE, st, cwd })
    assert.equal(bad.current.valid, false)
    assert.equal(bad.current.state, 'drifted')
    assert.ok(bad.current.reasons.some((r) => r.code === 'micro_baseline_drift'))
    assert.equal(bad.drift.microDrift, true)
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('⑥ 依赖分量哈希：稳定且逐分量敏感（契约/声明范围/验收清单/风险画像/需求）', () => {
  const dText = designText()
  const { cwd, dir, state } = makeFixture({ design: dText })
  try {
    const b1 = computeSpecDependencyBasis({ changeDir: dir, st: state })
    const b2 = computeSpecDependencyBasis({ changeDir: dir, st: state })
    assert.equal(b1.contractSha, b2.contractSha)
    assert.equal(b1.scopeSha, b2.scopeSha)
    assert.equal(b1.inventorySha, b2.inventorySha)
    assert.equal(b1.riskProfileSha, b2.riskProfileSha)
    assert.equal(b1.requirementsSha, b2.requirementsSha)
    // 契约变化 → contractSha 变
    writeFileSync(join(dir, 'design.md'), designText({ contract: '另一行为。' }))
    const bc = computeSpecDependencyBasis({ changeDir: dir, st: state })
    assert.notEqual(bc.contractSha, b1.contractSha)
    // 声明范围变化 → scopeSha 变
    writeFileSync(join(dir, 'design.md'), designText({ decl: '| 新增 | src/b.js | 说明 |' }))
    const bs = computeSpecDependencyBasis({ changeDir: dir, st: state })
    assert.notEqual(bs.scopeSha, b1.scopeSha)
    // 入口表变化 → inventorySha 变
    writeFileSync(join(dir, 'design.md'), designText({ entry: 'flow status' }))
    const bi = computeSpecDependencyBasis({ changeDir: dir, st: state })
    assert.notEqual(bi.inventorySha, b1.inventorySha)
    // 需求变化 → requirementsSha 变
    writeFileSync(join(dir, 'design.md'), dText)
    writeFileSync(join(dir, 'requirements.md'), '### FR-01: x\n- 行为规定：必须换一句\n')
    const br = computeSpecDependencyBasis({ changeDir: dir, st: state })
    assert.notEqual(br.requirementsSha, b1.requirementsSha)
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('⑦ 验收适用性：skip/self 未变适用、变更失配；agent 证据内容一致校验', async () => {
  const dText = designText()
  const { cwd, dir, state } = makeFixture({ design: dText })
  try {
    const basisNow = computeSpecDependencyBasis({ changeDir: dir, st: state })
    const skip = { mode: 'skip', at: '2026-12-30T00:00:00.000Z', by: 't', basis: { ...basisNow } }
    const a1 = evaluateAcceptanceApplicability({ st: { ...state, acceptance: skip }, basisNow, cwd })
    assert.equal(a1.state, 'applicable')
    // 行为变化 → stale behavior_changed
    const changedBasis = { ...basisNow, contractSha: 'deadbeef' }
    const a2 = evaluateAcceptanceApplicability({ st: { ...state, acceptance: skip }, basisNow: changedBasis, cwd })
    assert.equal(a2.applicable, false)
    assert.ok(a2.reasons.some((r) => r.code === 'behavior_changed'))
    // 清单变化 → stale scope_changed
    const a3 = evaluateAcceptanceApplicability({ st: { ...state, acceptance: skip }, basisNow: { ...basisNow, scopeSha: 'deadbeef' }, cwd })
    assert.ok(a3.reasons.some((r) => r.code === 'scope_changed'))
    // 旧档无 basis → legacy 适用（兼容）
    const a4 = evaluateAcceptanceApplicability({ st: { ...state, acceptance: { mode: 'skip', at: 'x', by: 't' } }, basisNow, cwd })
    assert.equal(a4.state, 'legacy')
    assert.equal(a4.applicable, true)
    // agent 证据一致 / 变更 / 不可验证
    const evPath = join(cwd, 'smoke.log')
    writeFileSync(evPath, 'smoke ok\n')
    const evSha = (await import('node:crypto')).createHash('sha256').update(readFileSync(evPath)).digest('hex')
    const agent = { mode: 'agent', at: 'x', by: 't', evidence: 'smoke.log', basis: { ...basisNow, evidenceSha256: evSha } }
    const g1 = evaluateAcceptanceApplicability({ st: { ...state, acceptance: agent }, basisNow, cwd })
    assert.equal(g1.state, 'applicable')
    writeFileSync(evPath, 'smoke changed\n')
    const g2 = evaluateAcceptanceApplicability({ st: { ...state, acceptance: agent }, basisNow, cwd })
    assert.ok(g2.reasons.some((r) => r.code === 'agent_evidence_changed'))
    const g3 = evaluateAcceptanceApplicability({ st: { ...state, acceptance: { ...agent, basis: { ...basisNow } } }, basisNow, cwd })
    assert.ok(g3.reasons.some((r) => r.code === 'agent_evidence_unverifiable'))
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})
