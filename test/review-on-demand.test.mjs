/**
 * review-on-demand.test.mjs — 按需独立评审（2026-12-30-review-on-demand-simplification）
 *
 * 覆盖验收面：
 *   ① FR-01：classifyReviewNeed 按需契约（默认豁免 + 风险信号 riskHints + 抽评关闭）；
 *   ② FR-02：厚道 stage review 门按需（classifyReviewTier 默认 self、explicitIndependent 才 independent；
 *      resolveIndependentReviewExplicit 显式入口 force_tier S2/S3 或 MASTER 子包）；
 *   ③ FR-04：确定性检查入口未被削弱（实测证据/risk-recheck/micro 升档函数在场）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classifyReviewNeed, sampleBucket } from '../src/flow-review.js'
import { classifyReviewTier, resolveIndependentReviewExplicit } from '../src/review-tier.js'

function makeChangeDir(designText = '', requirementsText = '') {
  const root = mkdtempSync(join(tmpdir(), 'rod-'))
  const changeDir = join(root, 'changes', 'c-x')
  mkdirSync(changeDir, { recursive: true })
  if (designText) writeFileSync(join(changeDir, 'design.md'), designText)
  if (requirementsText) writeFileSync(join(changeDir, 'requirements.md'), requirementsText)
  return { root, changeDir }
}

test('classifyReviewNeed 按需契约：默认豁免 + 风险信号 riskHints + 抽评关闭', () => {
  // 干净 diff：默认豁免（required=false，无风险提示）
  {
    const dir = mkdtempSync(join(tmpdir(), 'rod-clean-'))
    const t = classifyReviewNeed({ changeDir: dir, patchText: '+++ b/src/a.js\n+const x = 1\n', change: 'clean-change' })
    assert.equal(t.required, false, '默认不要求独立评审')
    assert.deepEqual(t.riskHints, [], '无风险信号 → riskHints 为空')
    assert.equal(t.sampled, false, '抽评关闭（sampled 恒 false）')
    rmSync(dir, { recursive: true, force: true })
  }

  // 风险信号命中（承诺词 + diff 原语）→ 仅非阻断风险提示
  {
    const { root, changeDir } = makeChangeDir('# 设计\n', '# 需求\n写入不丢失\n')
    const t = classifyReviewNeed({ changeDir, patchText: '+++ b/src/a.js\n+asyncio.Lock()', change: 'risky-change' })
    assert.equal(t.required, false, '风险信号不自动要求评审')
    assert.ok(t.riskHints.some((r) => /承诺词/.test(r)), `承诺词入 riskHints: ${t.riskHints}`)
    assert.ok(t.riskHints.some((r) => /原语/.test(r)), `原语入 riskHints: ${t.riskHints}`)
    rmSync(root, { recursive: true, force: true })
  }

  // 1/4 抽查采样关闭：采样桶内名字也不再自动要求评审
  {
    let bucketName = 'b0'
    for (let i = 0; !sampleBucket(bucketName); i++) bucketName = `b0-${i}`
    assert.equal(sampleBucket(bucketName), true, '夹具名确在采样桶内')
    const dir = mkdtempSync(join(tmpdir(), 'rod-sample-'))
    const t = classifyReviewNeed({ changeDir: dir, patchText: '+++ b/src/a.js\n+const x = 1\n', change: bucketName })
    assert.equal(t.required, false, '采样桶名不再触发评审（1/4 抽评已关闭）')
    assert.equal(t.sampled, false, 'sampled 恒 false')
    rmSync(dir, { recursive: true, force: true })
  }

  // 显式 --review 才必评（L2）；micro 默认豁免且 --review 可强制
  {
    const dir = mkdtempSync(join(tmpdir(), 'rod-explicit-'))
    const t = classifyReviewNeed({ changeDir: dir, patchText: '', change: 'explicit-change', reviewForce: true })
    assert.equal(t.required, true, 'review_force=true → required=true')
    assert.equal(t.lane, 'L2', '显式要求走 L2 完整评审')
    const micro = classifyReviewNeed({ changeDir: dir, patchText: '', st: { mode: 'micro' }, reviewForce: null })
    assert.equal(micro.required, false, 'micro 默认豁免')
    const microForced = classifyReviewNeed({ changeDir: dir, patchText: '', st: { mode: 'micro' }, reviewForce: true })
    assert.equal(microForced.required, true, 'micro --review 可强制')
    rmSync(dir, { recursive: true, force: true })
  }
})

test('厚道 stage review 门按需：默认不阻断、显式要求才强制', () => {
  // classifyReviewTier：默认 tier=self；风险档 S2 信息放 riskTier/advisory
  {
    const t = classifyReviewTier({})
    assert.equal(t.tier, 'self', '默认 tier=self（不要求独立评审）')
    assert.equal(t.riskTier, 'independent', '风险档仍记为 independent')
    assert.equal(typeof t.advisory, 'string')
    assert.ok(t.advisory.length > 0, '风险档给出非阻断提示')
    const e = classifyReviewTier({ explicitIndependent: true })
    assert.equal(e.tier, 'independent', '显式要求（explicitIndependent）保持强制 independent')
    assert.equal(e.advisory, null, '显式要求不产 advisory')
  }
  // S0/S1 档默认 self 且无 advisory
  {
    const tmp = mkdtempSync(join(tmpdir(), 'rod-tier-'))
    const changeDir = join(tmp, 'changes', 'c-low')
    mkdirSync(changeDir, { recursive: true })
    const designPath = join(changeDir, 'design.md')
    writeFileSync(designPath, '# 设计\n## 文件变更清单\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | a.js | x |\n')
    const t = classifyReviewTier({ riskDetection: { level: 'doc-only' }, designPath })
    assert.equal(t.tier, 'self')
    assert.equal(t.advisory, null, '轻档无风险提示')
    const e = classifyReviewTier({ riskDetection: { level: 'doc-only' }, designPath, explicitIndependent: true })
    assert.equal(e.tier, 'independent', '显式要求可提升轻档为 independent')
    rmSync(tmp, { recursive: true, force: true })
  }

  // resolveIndependentReviewExplicit：缺配置/坏配置 fail-soft；force_tier S2/S3 显式要求；MASTER 子包显式要求
  {
    const bare = mkdtempSync(join(tmpdir(), 'rod-bare-'))
    assert.equal(resolveIndependentReviewExplicit({ cwd: bare }).required, false, '无 local.yaml → 未要求')
    rmSync(bare, { recursive: true, force: true })

    const s2 = mkdtempSync(join(tmpdir(), 'rod-s2-'))
    mkdirSync(join(s2, '.sillyspec'), { recursive: true })
    writeFileSync(join(s2, '.sillyspec', 'local.yaml'), 'ceremony:\n  force_tier: S2\n')
    const r2 = resolveIndependentReviewExplicit({ cwd: s2 })
    assert.equal(r2.required, true, 'force_tier S2 → 显式要求独立评审')
    assert.match(String(r2.source), /force_tier/)
    writeFileSync(join(s2, '.sillyspec', 'local.yaml'), 'ceremony:\n  force_tier: S3\n')
    assert.equal(resolveIndependentReviewExplicit({ cwd: s2 }).required, true, 'force_tier S3 → 显式要求')
    writeFileSync(join(s2, '.sillyspec', 'local.yaml'), 'ceremony:\n  force_tier: S1\n')
    assert.equal(resolveIndependentReviewExplicit({ cwd: s2 }).required, false, 'force_tier S1 → 未要求')
    writeFileSync(join(s2, '.sillyspec', 'local.yaml'), 'ceremony: [broken')
    assert.equal(resolveIndependentReviewExplicit({ cwd: s2 }).required, false, '坏 YAML fail-soft 按未要求')
    rmSync(s2, { recursive: true, force: true })

    const child = mkdtempSync(join(tmpdir(), 'rod-child-'))
    const childDir = join(child, 'changes', 'c-owned')
    mkdirSync(childDir, { recursive: true })
    writeFileSync(join(childDir, 'master-ownership.json'), '{"childId":"C1"}')
    const rc = resolveIndependentReviewExplicit({ cwd: child, changeDir: childDir })
    assert.equal(rc.required, true, 'MASTER 子包（master-ownership.json 在场）→ 显式要求')
    assert.match(String(rc.source), /MASTER/)
    rmSync(child, { recursive: true, force: true })
  }
})

test('确定性检查未削弱：实测门/证据一致性/risk-recheck/micro 升档入口在场', async () => {
  const flowState = await import('../src/flow-state.js')
  for (const fn of ['evaluateDeliveryEvidence', 'evaluateVerifyEvidence', 'compareVerifyEvidenceMeta']) {
    assert.equal(typeof flowState[fn], 'function', `flow-state.${fn} 仍在（验证证据一致性/实测门）`)
  }
  const risk = await import('../src/risk-recheck.js')
  assert.equal(typeof risk.recheckRiskTriage, 'function', 'risk-recheck.recheckRiskTriage 仍在（risk-recheck 子步）')
  const micro = await import('../src/flow-micro.js')
  assert.equal(typeof micro.evaluateMicroEscalation, 'function', 'flow-micro.evaluateMicroEscalation 仍在（micro 升档）')
  assert.equal(typeof micro.escalateToV3, 'function', 'flow-micro.escalateToV3 仍在')
  const gate = await import('../src/run/gates.js')
  assert.equal(typeof gate.enforceAlignExecuteReviewGate, 'function', 'gates.enforceAlignExecuteReviewGate 仍在（doctor align 前置门）')
  assert.equal(typeof gate.enforceDepsGate, 'function', 'gates.enforceDepsGate 仍在（deps 门）')
})
