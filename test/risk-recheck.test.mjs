import test from 'node:test'
import assert from 'node:assert/strict'
import { recheckRiskTriage } from '../src/risk-recheck.js'

const PATCH_SIG = `diff --git a/src/foo.js b/src/foo.js
--- a/src/foo.js
+++ b/src/foo.js
@@ -1,2 +1,3 @@
 import x from 'y'
+export function addedApi(a) { return a }
+router.get('/new', handler)
`
const META = { savedAt: '2026-12-18T00:00:00.000Z', head: 'abc', baseline: '000', patchStatus: 'ok', patchSha256: 'p1' }

test('已有文件内声明/入口变化触发 missed，已展开维度不报', () => {
  const r = recheckRiskTriage({ designText: '', patchTexts: PATCH_SIG, changePatchMeta: META, effectiveExpanded: ['entries'] })
  assert.ok(r.missed.some((m) => m.key === 'contract'))
  assert.ok(!r.missed.some((m) => m.key === 'entries'))
  assert.match(r.patchFingerprint, /^[0-9a-f]{64}$/)
  assert.equal(r.patchIdentityReusable, true)
  assert.equal(r.patchUnavailable, false)
})

test('冻结元数据变化改变指纹；patch 缺失 fail-closed 且无元数据不可跨轮复用', () => {
  const a = recheckRiskTriage({ designText: '', patchTexts: PATCH_SIG, changePatchMeta: META, effectiveExpanded: [] })
  const b = recheckRiskTriage({ designText: '', patchTexts: PATCH_SIG, changePatchMeta: { ...META, savedAt: '2026-12-18T00:00:09.000Z' }, effectiveExpanded: [] })
  assert.notEqual(a.patchFingerprint, b.patchFingerprint)
  const noPatch = recheckRiskTriage({ designText: '', patchTexts: '', changePatchMeta: null, effectiveExpanded: [] })
  assert.equal(noPatch.patchUnavailable, true)
  assert.equal(noPatch.patchIdentityReusable, false)
  assert.match(noPatch.patchFingerprint, /^[0-9a-f]{64}$/)
  assert.notEqual(noPatch.patchFingerprint, 'unavailable')
  assert.ok(noPatch.missed.some((m) => m.key === 'risks'))
})

test('外仓单仓/混合冻结聚合与 degraded fail-closed', () => {
  const meta = {
    ...META,
    scopeAudit: { repos: [{ key: 'other', anchor: 'x', degraded: false, patch: 'diff --git a/a.ts b/a.ts\n+export const x = 1\n', patchSha256: 'sha-other' }] },
  }
  const r = recheckRiskTriage({ designText: '', patchTexts: PATCH_SIG, changePatchMeta: meta, effectiveExpanded: [] })
  assert.ok(r.missed.some((m) => m.key === 'contract'))
  const deg = { ...META, scopeAudit: { repos: [{ key: 'other', anchor: 'x', degraded: true, patch: null, patchSha256: null }] } }
  const r2 = recheckRiskTriage({ designText: '', patchTexts: '', changePatchMeta: deg, effectiveExpanded: [] })
  assert.equal(r2.patchUnavailable, true)
})

test('flow.js 实际包装形态：纯外仓完整可用；主仓元数据缺失、外仓缺正文或缺摘要均不可用', () => {
  const outerPatch = 'diff --git a/lib/outer.ts b/lib/outer.ts\n--- a/lib/outer.ts\n+++ b/lib/outer.ts\n@@ -1 +1,2 @@\n+export const outerApi = 1\n'
  const fullOuterMeta = {
    savedAt: '2026-12-18T00:00:00.000Z', head: 'abc', baseline: '000', patchStatus: 'ok', patchSha256: null,
    scopeAudit: { repos: [{ key: 'other', anchor: 'x', degraded: false, patch: outerPatch, patchSha256: 'sha-outer' }] },
  }
  const pureOuter = recheckRiskTriage({
    designText: '', patchTexts: '',
    changePatchMeta: { meta: fullOuterMeta, substepsPatch: 'done' },
    effectiveExpanded: [],
  })
  assert.equal(pureOuter.patchUnavailable, false, '纯外仓完整冻结应可用')
  assert.equal(pureOuter.patchIdentityReusable, true)
  assert.match(pureOuter.patchFingerprint, /^[0-9a-f]{64}$/)
  assert.ok(pureOuter.missed.some((m) => m.key === 'contract'))

  const noMainMeta = recheckRiskTriage({
    designText: '', patchTexts: PATCH_SIG,
    changePatchMeta: { meta: null, substepsPatch: 'done' }, effectiveExpanded: [],
  })
  assert.equal(noMainMeta.patchUnavailable, true, '主仓元数据缺失不可用')
  assert.equal(noMainMeta.patchIdentityReusable, false)
  const emptyMeta = recheckRiskTriage({
    designText: '', patchTexts: PATCH_SIG,
    changePatchMeta: { meta: {}, substepsPatch: 'done' }, effectiveExpanded: [],
  })
  assert.equal(emptyMeta.patchUnavailable, true, '空元数据不可用')

  const outerNoBody = recheckRiskTriage({
    designText: '', patchTexts: '',
    changePatchMeta: { meta: { ...fullOuterMeta, scopeAudit: { repos: [{ key: 'other', anchor: 'x', degraded: false, patch: null, patchSha256: 'sha-outer' }] } }, substepsPatch: 'done' },
    effectiveExpanded: [],
  })
  assert.equal(outerNoBody.patchUnavailable, true, '外仓缺正文不可用')
  assert.equal(outerNoBody.patchIdentityReusable, false)
  const outerNoSha = recheckRiskTriage({
    designText: '', patchTexts: '',
    changePatchMeta: { meta: { ...fullOuterMeta, scopeAudit: { repos: [{ key: 'other', anchor: 'x', degraded: false, patch: outerPatch, patchSha256: null }] } }, substepsPatch: 'done' },
    effectiveExpanded: [],
  })
  assert.equal(outerNoSha.patchUnavailable, true, '外仓缺摘要不可用')
  assert.equal(outerNoSha.patchIdentityReusable, false)
})

test('只加严不放宽：行数/语言变化不改变信号判定逻辑；不 import flow-review', async () => {
  const { readFileSync } = await import('node:fs')
  const s = readFileSync(new URL('../src/risk-recheck.js', import.meta.url), 'utf8')
  assert.ok(!/flow-review\.js/.test(s))
  assert.ok(!/flow\.js/.test(s))
  const short = recheckRiskTriage({ designText: '', patchTexts: 'diff --git a/src/x.js b/src/x.js\n+export const a = 1\n', changePatchMeta: META, effectiveExpanded: [] })
  assert.ok(short.missed.some((m) => m.key === 'contract'))
})
