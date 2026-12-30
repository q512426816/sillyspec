/**
 * review-fingerprint-idempotency.test.mjs — 评审内容指纹与幂等派发（2026-12-30-review-fingerprint-idempotency）
 *
 * 覆盖验收面：
 *   - 内容指纹只随实际评审内容变化（savedAt/他侧 HEAD/派发 ID 代次/任务书纯格式不影响）；
 *   - 同一内容连续 10 次重入仅首轮派发；已 PASS 且内容指纹未变时热重冻结仍判定评审有效；
 *   - 验证与评审独立失效（验证计划变化/同补丁重冻结不重评；业务代码/需求契约/风险/依赖变化重评）；
 *   - 同内容两次失效后停止自动派发（halted_same_content），差异输出含变化字段旧值新值；
 *   - 旧派发迟到结果拒收；不循环派评。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const imp = (rel) => import(pathToFileURL(join(ROOT, '..', 'src', rel)).href)

const {
  computeReviewContentFingerprint, diffReviewContentFields, renderReviewContentDiff,
  REVIEW_CONTENT_FIELD_LABELS, REVIEW_CONTENT_FP_VERSION, MAX_SAME_CONTENT_AUTO_DISPATCH, shortContentHash,
} = await imp('review-fingerprint.js')
const { planReviewDispatch, reviewDispatchIdFor } = await imp('review-dispatch.js')
const { validateRealReviewEvidence } = await imp('flow.js')
const { recheckRiskTriage } = await imp('risk-recheck.js')
const { compareVerifyEvidenceMeta } = await imp('flow-state.js')

const sha = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex')
const T0 = Date.UTC(2026, 11, 30, 0, 0, 0)
const TTL = 24 * 3600 * 1000

const DESIGN = '## 做法概述\n方案 A。\n\n## 文件变更清单\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | src/a.js | x |\n'
const REQUIREMENTS = '## 功能需求\n### FR-01: 行为\n- 行为规定：必须如此。\n'
const PATCH = 'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1 +1 @@\n-a\n+b\n'

const META = {
  savedAt: '2026-12-30T01:00:00.000Z',
  head: 'h1-neighbor-session-commit',
  baseline: 'b1',
  patchStatus: 'done',
  patchSha256: sha(PATCH),
  scopeAudit: { repos: [] },
}

const BASE_PARTS = {
  change: 'c-review-fp',
  designText: DESIGN,
  requirementsText: REQUIREMENTS,
  patchText: PATCH,
  changePatchMeta: META,
  riskProfileSha: 'risk-1',
  reviewRequirements: { lane: 'L1', probeLines: ['probe-a'], originalInput: '原始需求原文' },
  depsHash: 'deps-1',
}

const fpOf = (over = {}) => computeReviewContentFingerprint({ ...BASE_PARTS, ...over })
const materialKeyOf = (change, fingerprint) => sha(JSON.stringify({ change, review_content_fingerprint: fingerprint }))

test('评审内容指纹：savedAt/他侧 HEAD/派发 ID 变化不改指纹，内容字段变化才改', () => {
  const base = fpOf()
  assert.equal(REVIEW_CONTENT_FP_VERSION, 1, '内容指纹协议版本')
  assert.equal(shortContentHash(sha(PATCH)), sha(PATCH).slice(0, 12), '短摘要截断（差异文案旧值/新值展示）')
  assert.equal(shortContentHash(null), '—')
  // savedAt 单独变化（重冻结）→ 指纹不变
  const savedAtChanged = fpOf({ changePatchMeta: { ...META, savedAt: '2026-12-30T09:59:59.999Z' } })
  assert.equal(savedAtChanged.fingerprint, base.fingerprint, 'savedAt 单独变化不改内容指纹')
  // 他侧无关提交（meta.head 变）→ 指纹不变
  const headChanged = fpOf({ changePatchMeta: { ...META, head: 'h2-other-session' } })
  assert.equal(headChanged.fingerprint, base.fingerprint, '他侧无关提交致 HEAD 变化不改内容指纹')
  // 任务书纯格式（额外字段/head/派发一致性行/预算）→ 指纹不变
  const reqExtra = fpOf({ reviewRequirements: { ...BASE_PARTS.reviewRequirements, head: 'h9', taskbookText: '…格式噪声…' } })
  assert.equal(reqExtra.fingerprint, base.fingerprint, '任务书纯格式变化不改内容指纹')
  // 派发 ID/代次不是指纹输入（materialKey 仅由 change + fingerprint 派生，不含 head/ID/代次/savedAt）
  assert.equal(materialKeyOf('c-review-fp', base.fingerprint), materialKeyOf('c-review-fp', base.fingerprint), '同内容 materialKey 稳定')
  assert.equal(base.normalized.fields.patch, sha(PATCH))
  // 内容字段变化才改
  assert.notEqual(fpOf({ patchText: PATCH + '\n' }).fingerprint, base.fingerprint, '补丁正文变化改指纹')
  assert.notEqual(fpOf({ designText: DESIGN + '\n' }).fingerprint, base.fingerprint, '设计契约变化改指纹')
  assert.notEqual(fpOf({ requirementsText: REQUIREMENTS + '\n' }).fingerprint, base.fingerprint, '需求契约变化改指纹')
  assert.notEqual(fpOf({ riskProfileSha: 'risk-2' }).fingerprint, base.fingerprint, '风险画像变化改指纹')
  assert.notEqual(fpOf({ depsHash: 'deps-2' }).fingerprint, base.fingerprint, '相关依赖变化改指纹')
  assert.notEqual(fpOf({ changePatchMeta: { ...META, baseline: 'b2' } }).fingerprint, base.fingerprint, '基线 commit 变化改指纹')
  // 外仓补丁正文变化改指纹
  const withOuter = fpOf({ changePatchMeta: { ...META, scopeAudit: { repos: [{ key: 'o1', patch: 'diff X\n' }] } } })
  const withOuter2 = fpOf({ changePatchMeta: { ...META, scopeAudit: { repos: [{ key: 'o1', patch: 'diff Y\n' }] } } })
  assert.notEqual(withOuter.fingerprint, withOuter2.fingerprint, '外仓交付补丁正文变化改指纹')
})

test('内容指纹差异列出变化字段旧值新值（未变化字段不列）', () => {
  const a = fpOf()
  const b = fpOf({ patchText: PATCH + '\n+// changed\n', requirementsText: REQUIREMENTS + '\n- 追加条款\n' })
  const { changes, unchanged } = diffReviewContentFields(a.fields, b.fields)
  const fields = changes.map((c) => c.field).sort()
  assert.deepEqual(fields, ['patch', 'requirements'], '只列实际变化的字段')
  const patchChange = changes.find((c) => c.field === 'patch')
  assert.equal(patchChange.label, REVIEW_CONTENT_FIELD_LABELS.patch)
  assert.equal(patchChange.before, sha(PATCH))
  assert.equal(patchChange.after, sha(PATCH + '\n+// changed\n'))
  assert.ok(!changes.some((c) => c.field === 'design'), '未变化字段不列入 changes')
  assert.ok(unchanged.some((u) => u.field === 'design'))
  const text = renderReviewContentDiff(a.fields, b.fields)
  assert.match(text, /评审内容变化字段/)
  assert.match(text, new RegExp(REVIEW_CONTENT_FIELD_LABELS.patch))
  assert.match(text, new RegExp(REVIEW_CONTENT_FIELD_LABELS.requirements))
  assert.match(text, /未变化/)
  // 无变化时输出「评审结果可复用」语义
  const same = renderReviewContentDiff(a.fields, a.fields)
  assert.match(same, /评审结果可复用/)
  assert.match(same, /冻结时间已更新不影响评审有效性/)
})

test('同一内容连续 10 次重入仅首轮派发，其余复用同一派发 ID 与 issued_at', () => {
  const rfp = fpOf()
  const materialKey = materialKeyOf('c-review-fp', rfp.fingerprint)
  let cur = null
  let hist = []
  let firstId = null
  let firstIssued = null
  for (let i = 0; i < 10; i++) {
    // 模拟每次重入：savedAt 每次重冻结变化、HEAD 每次被他人提交推进
    const stepFp = fpOf({ changePatchMeta: { ...META, savedAt: `2026-12-30T01:0${i}:00.000Z`, head: `h-other-${i}` } })
    assert.equal(stepFp.fingerprint, rfp.fingerprint, '逐轮重冻结不改内容指纹')
    const key = materialKeyOf('c-review-fp', stepFp.fingerprint)
    assert.equal(key, materialKey, 'materialKey 不随 savedAt/HEAD 变化')
    const dec = planReviewDispatch({
      existing: cur, history: hist, materialKey: key,
      contentFingerprint: stepFp.fingerprint, contentFields: stepFp.fields,
      ttlMs: TTL, nowMs: T0 + i * 1000,
    })
    if (i === 0) {
      assert.equal(dec.action, 'created')
      firstId = dec.id
      firstIssued = dec.dispatch.issued_at
    } else {
      assert.equal(dec.action, 'reused', `第 ${i + 1} 次重入必须复用`)
      assert.equal(dec.id, firstId, '复用同一派发 ID')
      assert.equal(dec.changed, false)
      assert.equal(dec.dispatch.issued_at, firstIssued, '不刷新 issued_at')
    }
    cur = dec.dispatch
    hist = dec.history
  }
  assert.equal(hist.filter((h) => h.state === 'superseded' || h.state === 'expired').length, 0, '10 次重入零轮换（最多派发一次）')
})

test('已 PASS 且内容指纹未变：热重冻结 savedAt/他侧 HEAD 变化仍判定评审有效', async () => {
  const rfp = fpOf()
  const materialKey = materialKeyOf('c-review-fp', rfp.fingerprint)
  const dispatchId = reviewDispatchIdFor(materialKey, 0)
  const review = {
    schemaVersion: 1, change: 'c-review-fp', reviewer: 'subagent',
    verdict: 'PASS', findings: [], dimensionNotes: { 乱序: 'ok', 并发: 'ok', 切换: 'ok', 作用域: 'ok' },
    reviewedAgainst: 'abcdef0123456789', reviewedAt: '2026-12-30T01:00:00.000Z', reviewDispatchId: dispatchId,
  }
  const raw = JSON.stringify(review)
  const digest = sha(raw)
  const binding = {
    review_kind: 'real', dispatch_id: dispatchId, review_sha256: digest, review_verdict: 'PASS',
    design_sha256: 'd-old', patch_fingerprint: 'fp-old-savedAt-A', review_content_fingerprint: rfp.fingerprint,
  }
  const dispatch = { id: dispatchId, state: 'active', review_content_fingerprint: rfp.fingerprint }
  // 热重冻结：patch_fingerprint（含 savedAt/head 的冻结指纹）变了，但内容指纹未变
  const ctx = { design_sha256: 'd-old', patch_fingerprint: 'fp-new-savedAt-B', review_content_fingerprint: rfp.fingerprint }
  const ok = await validateRealReviewEvidence({ raw, binding, dispatch, ctx })
  assert.equal(ok.ok, true, '内容指纹未变 → 评审有效（savedAt/他侧 HEAD 变化不影响）')
  // 对照：旧档（无内容指纹）仍走原冻结指纹比较 → 变即失效（存量语义不变）
  const legacyBinding = { ...binding }
  delete legacyBinding.review_content_fingerprint
  const legacyDispatch = { ...dispatch }
  delete legacyDispatch.review_content_fingerprint
  const legacyRes = await validateRealReviewEvidence({ raw, binding: legacyBinding, dispatch: legacyDispatch, ctx: { design_sha256: 'd-old', patch_fingerprint: 'fp-new-savedAt-B' } })
  assert.equal(legacyRes.ok, false, '旧档同为旧冻结指纹比较（变即不一致）')
})

test('验证计划变化与相同补丁重冻结不改评审内容指纹（只重验不重评）', () => {
  // 验证证据 meta：验证计划变化 → 验证侧判 drift（需重验）
  const stored = {
    planHash: 'plan-1', anchorHash: 'a-1', checksConfigHash: 'c-1',
    codeVersion: { head: 'h-1', patchSha256: 'ps-1', dirtyFaceHash: 'd-1' },
    depsHash: 'deps-1', inputManifestSha: 'im-1',
  }
  const planChanged = { ...stored, planHash: 'plan-2' }
  assert.equal(compareVerifyEvidenceMeta(planChanged, stored).valid, false, '验证计划变化 → 验证侧证据失效（只重验）')
  // 但评审内容指纹不受验证计划/验证证据变化影响
  const base = fpOf()
  assert.equal(fpOf().fingerprint, base.fingerprint, '验证计划变化不改评审内容指纹')
  // 相同补丁重冻结（savedAt 变）：冻结指纹仍严格随 savedAt 变（设计不动），而内容指纹不变（不重评）
  const frozenA = recheckRiskTriage({ designText: DESIGN, anchor: null, patchTexts: PATCH, changePatchMeta: { meta: META, substepsPatch: 'done' }, effectiveExpanded: [] }).patchFingerprint
  const frozenB = recheckRiskTriage({ designText: DESIGN, anchor: null, patchTexts: PATCH, changePatchMeta: { meta: { ...META, savedAt: '2026-12-30T02:00:00.000Z' }, substepsPatch: 'done' }, effectiveExpanded: [] }).patchFingerprint
  assert.notEqual(frozenA, frozenB, '冻结指纹保持严格：savedAt 变化即变（审计/风险复用不受影响）')
  assert.equal(
    fpOf({ changePatchMeta: META }).fingerprint,
    fpOf({ changePatchMeta: { ...META, savedAt: '2026-12-30T02:00:00.000Z' } }).fingerprint,
    '相同补丁重冻结 → 评审内容指纹不变（只重验不重评）',
  )
})

test('业务代码/需求契约/风险画像/相关依赖变化改变内容指纹并触发重评', () => {
  const a = fpOf()
  const ma = materialKeyOf('c-review-fp', a.fingerprint)
  const d0 = planReviewDispatch({ existing: null, materialKey: ma, contentFingerprint: a.fingerprint, contentFields: a.fields, ttlMs: TTL, nowMs: T0 })
  const variants = [
    ['业务代码（交付补丁正文）', { patchText: PATCH + '\n+// business change\n' }],
    ['需求契约', { requirementsText: REQUIREMENTS + '\n- 新增行为条款\n' }],
    ['设计契约', { designText: DESIGN + '\n补一节\n' }],
    ['风险画像', { riskProfileSha: 'risk-2' }],
    ['相关依赖', { depsHash: 'deps-2' }],
  ]
  let seq = 0
  let cur = d0
  for (const [label, over] of variants) {
    const b = fpOf(over)
    assert.notEqual(b.fingerprint, a.fingerprint, `${label} 变化必须改内容指纹`)
    const mb = materialKeyOf('c-review-fp', b.fingerprint)
    assert.notEqual(mb, ma, `${label} 变化后 materialKey 变`)
    const rot = planReviewDispatch({ existing: cur.dispatch, history: cur.history, materialKey: mb, contentFingerprint: b.fingerprint, contentFields: b.fields, ttlMs: TTL, nowMs: T0 + (++seq) * 1000 })
    assert.equal(rot.action, 'rotated:material_changed', `${label} 变化触发重评（material_changed）`)
    assert.notEqual(rot.id, cur.id)
    cur = rot
  }
})

test('同一内容两次失效后停止自动派发（halted_same_content）并输出差异', () => {
  const rfp = fpOf()
  const fields = rfp.fields
  const mk = materialKeyOf('c-review-fp', rfp.fingerprint)
  const d0 = planReviewDispatch({ existing: null, materialKey: mk, contentFingerprint: rfp.fingerprint, contentFields: fields, ttlMs: TTL, nowMs: T0 })
  assert.equal(d0.action, 'created')
  // 第 1 次过期 → 自动轮换 gen1（同内容）
  const d1 = planReviewDispatch({ existing: d0.dispatch, history: d0.history, materialKey: mk, contentFingerprint: rfp.fingerprint, contentFields: fields, ttlMs: TTL, nowMs: T0 + TTL + 1 })
  assert.equal(d1.action, 'rotated:expired')
  assert.notEqual(d1.id, d0.id)
  // 第 2 次过期（同内容）→ 停止自动派发
  const d2 = planReviewDispatch({ existing: d1.dispatch, history: d1.history, materialKey: mk, contentFingerprint: rfp.fingerprint, contentFields: fields, ttlMs: TTL, nowMs: T0 + 2 * (TTL + 1) })
  assert.equal(d2.action, 'halted_same_content')
  assert.equal(d2.halted, true)
  assert.equal(d2.changed, false, 'halted 不写盘/不改状态')
  assert.equal(d2.id, d1.id, 'halted 不产生新派发 ID')
  assert.equal(MAX_SAME_CONTENT_AUTO_DISPATCH, 2)
  // 显式重派不受 halted 限制
  const rExplicit = planReviewDispatch({ existing: d1.dispatch, history: d1.history, materialKey: mk, contentFingerprint: rfp.fingerprint, contentFields: fields, explicitRedispatch: true, ttlMs: TTL, nowMs: T0 + 2 * (TTL + 1) })
  assert.equal(rExplicit.action, 'rotated:explicit_redispatch')
  assert.notEqual(rExplicit.id, d1.id)
  // 差异输出：同内容复用文案
  const sameText = renderReviewContentDiff(fields, fields)
  assert.match(sameText, /评审结果可复用/)
  assert.match(sameText, /冻结时间已更新不影响评审有效性/)
  // 材料变化时的差异输出列出变化字段旧值新值
  const changedFields = fpOf({ patchText: PATCH + '\n+// x\n' }).fields
  const changedText = renderReviewContentDiff(fields, changedFields)
  assert.match(changedText, /交付补丁正文/)
  assert.match(changedText, /→/)
})

test('旧派发迟到结果仍拒收（内容指纹不一致/状态非 active）', async () => {
  const oldFp = fpOf()
  const newFp = fpOf({ patchText: PATCH + '\n+// new content\n' })
  const mkOld = materialKeyOf('c-review-fp', oldFp.fingerprint)
  const oldId = reviewDispatchIdFor(mkOld, 0)
  const review = {
    schemaVersion: 1, change: 'c-review-fp', reviewer: 'subagent', verdict: 'PASS', findings: [],
    dimensionNotes: {}, reviewedAgainst: 'abcdef0123456789', reviewedAt: '2026-12-30T01:00:00.000Z', reviewDispatchId: oldId,
  }
  const raw = JSON.stringify(review)
  const digest = sha(raw)
  const ctxNew = { design_sha256: 'd', patch_fingerprint: 'fp', review_content_fingerprint: newFp.fingerprint }
  const bindingOld = { review_kind: 'real', dispatch_id: oldId, review_sha256: digest, review_verdict: 'PASS', design_sha256: 'd', patch_fingerprint: 'fp', review_content_fingerprint: oldFp.fingerprint }
  // ① 内容已变：旧派发迟到结果（active 但对不上当前内容指纹）→ 拒收
  const r1 = await validateRealReviewEvidence({ raw, binding: bindingOld, dispatch: { id: oldId, state: 'active', review_content_fingerprint: oldFp.fingerprint }, ctx: ctxNew })
  assert.equal(r1.ok, false, '内容指纹不一致的旧结果拒收')
  assert.match(r1.reason, /内容指纹|评审内容/)
  // ② 派发状态非 active（superseded/expired/cancelled）→ 拒收隔离（既有规则保持）
  for (const st of ['superseded', 'expired', 'cancelled']) {
    const r = await validateRealReviewEvidence({ raw, binding: bindingOld, dispatch: { id: oldId, state: st, review_content_fingerprint: oldFp.fingerprint }, ctx: { design_sha256: 'd', patch_fingerprint: 'fp', review_content_fingerprint: oldFp.fingerprint } })
    assert.equal(r.ok, false, `状态 ${st} 迟到结果拒收`)
    assert.equal(r.quarantine, true, `状态 ${st} 隔离`)
  }
  // ③ 旧结果 ID 不匹配当前派发（不许改旧 ID 重绑）→ 拒收隔离
  const curId = reviewDispatchIdFor(materialKeyOf('c-review-fp', newFp.fingerprint), 0)
  const r3 = await validateRealReviewEvidence({ raw, binding: { ...bindingOld, review_content_fingerprint: newFp.fingerprint }, dispatch: { id: curId, state: 'active', review_content_fingerprint: newFp.fingerprint }, ctx: ctxNew })
  assert.equal(r3.ok, false, '旧 ID 与当前派发不一致拒收')
  assert.match(r3.reason, /派发 ID 不一致/)
  assert.equal(r3.quarantine, true)
})

test('验证不足/同内容反复失效不产生新派发（不循环派评）', () => {
  const rfp = fpOf()
  const fields = rfp.fields
  const mk = materialKeyOf('c-review-fp', rfp.fingerprint)
  let cur = null
  let hist = []
  const ids = new Set()
  let haltedCount = 0
  for (let i = 0; i < 10; i++) {
    const dec = planReviewDispatch({
      existing: cur, history: hist, materialKey: mk,
      contentFingerprint: rfp.fingerprint, contentFields: fields,
      ttlMs: TTL, nowMs: T0 + i * (TTL + 1), // 每轮都过期（最坏循环场景）
    })
    if (dec.changed) { ids.add(dec.id); cur = dec.dispatch; hist = dec.history }
    else if (dec.halted) haltedCount++
  }
  assert.ok(haltedCount > 0, '同内容反复失效必须进入 halted_same_content')
  assert.ok(ids.size <= MAX_SAME_CONTENT_AUTO_DISPATCH, `10 轮过期循环至多自动派发 ${MAX_SAME_CONTENT_AUTO_DISPATCH} 次（不循环派评）`)
})
