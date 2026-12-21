/**
 * delivery-architecture.test.mjs — 整体交付架构评估证据块结构校验（2026-12-21-master-delivery-boundary-routing task-01 / FR-01）。
 * 覆盖 D-001@v2（summary 恒非空）/ D-006@v1（deferrals 四分类）/ D-012@v1（viable 严格 boolean 与 contradiction）：
 * 10 类错误码 + 零触及（全 in-scope 无块 ok）+ 形态校验（全 in-scope 带非法块仍报错）+
 * render 两态 + digest 零影响（证据块不进 canonicalizeManifest 7 字段白名单）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const load = (rel) => import(pathToFileURL(join(HERE, '..', ...rel.split('/'))).href)
const { validateArchitectureAssessment, renderMasterAlternative, DEFERRAL_KINDS, PHASE_SPLIT_KINDS, LIFECYCLE_VALUES } = await load('src/delivery-architecture.js')
const { computeManifestDigest } = await load('src/delivery-canonical.js')

function proposal(over = {}) {
  return {
    sourceRefs: [{ id: 'A0' }, { id: 'A8' }],
    items: [
      { id: 'I0', sourceRef: 'A0', disposition: 'in-scope', acceptance: 'a' },
      { id: 'I8', sourceRef: 'A8', disposition: 'deferred', acceptance: 'b', deferTargetOrReviewCondition: '后续立项' },
    ],
    ...over,
  }
}
function assessment(over = {}) {
  return {
    deliveryUnits: [
      { sourceRef: 'A0', independentValue: false, lifecycle: 'shared', governanceNeed: false },
      { sourceRef: 'A8', independentValue: true, lifecycle: 'distinct', governanceNeed: true },
    ],
    masterNecessity: { required: false, rationale: '全量交付单元评估后单变更可完整承接' },
    phaseSplitKind: 'implementation',
    masterAlternative: { viable: false, summary: '单变更 + Wave 可完整承接，无独立交付治理需要' },
    deferrals: [{ itemId: 'I8', kind: 'committed-followup', trigger: '第一期归档后在 SillyHub 仓立项' }],
    ...over,
  }
}
const hasErr = (r, code) => r.errors.some((e) => e.startsWith(code))
const withBlock = (over = {}) => proposal({ architectureAssessment: assessment(over) })
const inScopeOnly = () => ({
  sourceRefs: [{ id: 'A0' }, { id: 'A1' }],
  items: [
    { id: 'I0', sourceRef: 'A0', disposition: 'in-scope', acceptance: 'a' },
    { id: 'I1', sourceRef: 'A1', disposition: 'split-child', acceptance: 'b', targetChildId: 'C1' },
  ],
})

test('枚举契约冻结：DEFERRAL_KINDS 四值 / PHASE_SPLIT_KINDS 三值 / LIFECYCLE_VALUES 两值且 Object.freeze', () => {
  assert.deepEqual([...DEFERRAL_KINDS], ['committed-followup', 'excluded', 'optional-vision', 'data-dependent'])
  assert.deepEqual([...PHASE_SPLIT_KINDS], ['implementation', 'delivery', 'none'])
  assert.deepEqual([...LIFECYCLE_VALUES], ['shared', 'distinct'])
  assert.equal(Object.isFrozen(DEFERRAL_KINDS), true)
  assert.equal(Object.isFrozen(PHASE_SPLIT_KINDS), true)
  assert.equal(Object.isFrozen(LIFECYCLE_VALUES), true)
})

test('deferred 项缺证据块 → architecture_assessment_missing（不 ok）', () => {
  const r = validateArchitectureAssessment(proposal())
  assert.equal(r.ok, false); assert.equal(r.assessment, null)
  assert.ok(hasErr(r, 'architecture_assessment_missing'))
})

test('cancelled-only 项缺证据块 → 同样触发 architecture_assessment_missing（触发条件是 deferred ∪ cancelled）', () => {
  const p = proposal({ items: [{ id: 'I0', sourceRef: 'A0', disposition: 'in-scope', acceptance: 'a' }, { id: 'I1', sourceRef: 'A8', disposition: 'cancelled', acceptance: 'b', cancelEvidence: '用户 2026-12-21 裁决' }] })
  const r = validateArchitectureAssessment(p)
  assert.equal(r.ok, false)
  assert.ok(hasErr(r, 'architecture_assessment_missing'))
})

test('全 in-scope / split-child 且无块 → ok 零触及（普通单目标零税），assessment null', () => {
  const r = validateArchitectureAssessment(inScopeOnly())
  assert.equal(r.ok, true); assert.deepEqual(r.errors, []); assert.equal(r.assessment, null)
})

test('完整合法证据块（deferred + committed-followup + trigger）→ ok，原样返回 assessment 对象', () => {
  const a = assessment()
  const r = validateArchitectureAssessment(proposal({ architectureAssessment: a }))
  assert.equal(r.ok, true); assert.deepEqual(r.errors, []); assert.equal(r.assessment, a)
})

test('cancelled-only + 合法块（deferrals 空数组）→ ok', () => {
  const p = proposal({
    items: [{ id: 'I0', sourceRef: 'A0', disposition: 'in-scope', acceptance: 'a' }, { id: 'I1', sourceRef: 'A8', disposition: 'cancelled', acceptance: 'b', cancelEvidence: '用户裁决' }],
    architectureAssessment: assessment({
      deliveryUnits: [{ sourceRef: 'A0', independentValue: false, lifecycle: 'shared', governanceNeed: false }, { sourceRef: 'A8', independentValue: false, lifecycle: 'shared', governanceNeed: false }],
      deferrals: [],
    }),
  })
  const r = validateArchitectureAssessment(p)
  assert.equal(r.ok, true, JSON.stringify(r.errors))
})

test('deliveryUnits 漏覆盖 sourceRefs id → delivery_units_incomplete', () => {
  const r = validateArchitectureAssessment(withBlock({ deliveryUnits: [{ sourceRef: 'A0', independentValue: false, lifecycle: 'shared', governanceNeed: false }] }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'delivery_units_incomplete'))
})

test('deliveryUnits 重复覆盖同一 sourceRef 而漏另一 → delivery_units_incomplete（覆盖判定按 id 集合）', () => {
  const r = validateArchitectureAssessment(withBlock({
    deliveryUnits: [
      { sourceRef: 'A0', independentValue: false, lifecycle: 'shared', governanceNeed: false },
      { sourceRef: 'A0', independentValue: false, lifecycle: 'shared', governanceNeed: false },
    ],
  }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'delivery_units_incomplete'))
})

test('deliveryUnits 全部覆盖但某 id 重复 → 仍报 delivery_units_incomplete（须各恰一条）', () => {
  const r = validateArchitectureAssessment(withBlock({
    deliveryUnits: [
      { sourceRef: 'A0', independentValue: false, lifecycle: 'shared', governanceNeed: false },
      { sourceRef: 'A0', independentValue: false, lifecycle: 'shared', governanceNeed: false },
      { sourceRef: 'A8', independentValue: true, lifecycle: 'distinct', governanceNeed: true },
    ],
  }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'delivery_units_incomplete'))
})

test('deliveryUnits 字段非 boolean / lifecycle 非枚举 → delivery_unit_field_invalid', () => {
  for (const bad of [
    { sourceRef: 'A0', independentValue: 'yes', lifecycle: 'shared', governanceNeed: false },
    { sourceRef: 'A0', independentValue: false, lifecycle: 'shared', governanceNeed: 1 },
    { sourceRef: 'A0', independentValue: false, lifecycle: 'isolated', governanceNeed: false },
  ]) {
    const r = validateArchitectureAssessment(withBlock({ deliveryUnits: [{ sourceRef: 'A8', independentValue: true, lifecycle: 'distinct', governanceNeed: true }, bad] }))
    assert.equal(r.ok, false); assert.ok(hasErr(r, 'delivery_unit_field_invalid'), JSON.stringify(bad))
  }
})

test('masterNecessity rationale 空 → master_necessity_invalid', () => {
  const r = validateArchitectureAssessment(withBlock({ masterNecessity: { required: false, rationale: '   ' } }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'master_necessity_invalid'))
})

test('masterNecessity required 非 boolean → master_necessity_invalid', () => {
  const r = validateArchitectureAssessment(withBlock({ masterNecessity: { required: 'false', rationale: 'x' } }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'master_necessity_invalid'))
})

test('phaseSplitKind 非法 → phase_split_kind_invalid', () => {
  const r = validateArchitectureAssessment(withBlock({ phaseSplitKind: 'phase' }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'phase_split_kind_invalid'))
})

test('masterAlternative.summary 空（viable=true）→ master_alternative_invalid（D-001@v2）', () => {
  const r = validateArchitectureAssessment(withBlock({ masterAlternative: { viable: true, summary: '' } }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'master_alternative_invalid'))
})

test('masterAlternative.summary 空（viable=false）→ master_alternative_invalid（summary 恒非空）', () => {
  const r = validateArchitectureAssessment(withBlock({ masterAlternative: { viable: false, summary: '  ' } }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'master_alternative_invalid'))
})

test('viable 为字符串 "true" → master_alternative_invalid（D-012@v1——防渲染条件 === true 静默不展示）', () => {
  const r = validateArchitectureAssessment(withBlock({ masterAlternative: { viable: 'true', summary: 'x' } }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'master_alternative_invalid'))
})

test('viable 为 null → master_alternative_invalid', () => {
  const r = validateArchitectureAssessment(withBlock({ masterAlternative: { viable: null, summary: 'x' } }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'master_alternative_invalid'))
})

test('viable 缺失 → master_alternative_invalid', () => {
  const r = validateArchitectureAssessment(withBlock({ masterAlternative: { summary: 'x' } }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'master_alternative_invalid'))
})

test('required=true 且 viable=false → master_alternative_contradiction（D-012@v1）', () => {
  const r = validateArchitectureAssessment(withBlock({ masterNecessity: { required: true, rationale: '多独立交付' }, masterAlternative: { viable: false, summary: '不可行' } }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'master_alternative_contradiction'))
})

test('required=true 且 viable=true → 不报 contradiction（合法：Agent 判必要、备选客观可行、用户裁决另记）', () => {
  const r = validateArchitectureAssessment(withBlock({ masterNecessity: { required: true, rationale: '多独立交付' }, masterAlternative: { viable: true, summary: '可走 MASTER 统一管理' } }))
  assert.equal(r.ok, true, JSON.stringify(r.errors))
})

test('deferrals 含指向 in-scope 的多余条目 → deferral_mapping_incomplete', () => {
  const r = validateArchitectureAssessment(withBlock({ deferrals: [{ itemId: 'I8', kind: 'committed-followup', trigger: 't' }, { itemId: 'I0', kind: 'excluded', trigger: '' }] }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'deferral_mapping_incomplete'))
})

test('deferrals 重复指向同一 deferred → deferral_mapping_incomplete', () => {
  const r = validateArchitectureAssessment(withBlock({ deferrals: [{ itemId: 'I8', kind: 'committed-followup', trigger: 't' }, { itemId: 'I8', kind: 'excluded', trigger: 't' }] }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'deferral_mapping_incomplete'))
})

test('deferrals 漏 deferred 项 → deferral_mapping_incomplete', () => {
  const r = validateArchitectureAssessment(withBlock({ deferrals: [] }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'deferral_mapping_incomplete'))
})

test('deferrals.kind 非法 → deferral_kind_invalid', () => {
  const r = validateArchitectureAssessment(withBlock({ deferrals: [{ itemId: 'I8', kind: 'later', trigger: 't' }] }))
  assert.equal(r.ok, false); assert.ok(hasErr(r, 'deferral_kind_invalid'))
})

test('kind=committed-followup 缺 trigger → deferral_trigger_missing；其余三 kind 可无 trigger', () => {
  const r1 = validateArchitectureAssessment(withBlock({ deferrals: [{ itemId: 'I8', kind: 'committed-followup', trigger: '  ' }] }))
  assert.equal(r1.ok, false); assert.ok(hasErr(r1, 'deferral_trigger_missing'))
  for (const kind of ['excluded', 'optional-vision', 'data-dependent']) {
    const r = validateArchitectureAssessment(withBlock({ deferrals: [{ itemId: 'I8', kind, trigger: '' }] }))
    assert.equal(r.ok, true, `${kind}: ${JSON.stringify(r.errors)}`)
  }
})

test('全 in-scope 但带非法证据块在场 → 仍只校形态并报错（不因无 deferred 而放行非法块）', () => {
  const p = inScopeOnly()
  p.architectureAssessment = { deliveryUnits: [], masterNecessity: { required: false, rationale: '' }, phaseSplitKind: 'nope', masterAlternative: { viable: false, summary: 's' }, deferrals: [] }
  const r = validateArchitectureAssessment(p)
  assert.equal(r.ok, false)
  assert.ok(hasErr(r, 'master_necessity_invalid') && hasErr(r, 'phase_split_kind_invalid') && hasErr(r, 'delivery_units_incomplete'), JSON.stringify(r.errors))
})

test('renderMasterAlternative：viable=true 含标题「MASTER 备选（已评估可行）」+ summary + 改提案指引', () => {
  const t = renderMasterAlternative({ masterAlternative: { viable: true, summary: '第二期 SillyHub 跨仓适配独立交付' } })
  assert.equal(typeof t, 'string')
  assert.match(t, /MASTER 备选（已评估可行）/)
  assert.match(t, /第二期 SillyHub 跨仓适配独立交付/)
  assert.match(t, /split-proposal/)
  assert.match(t, /重新确认/)
})

test('renderMasterAlternative：viable=false → null', () => {
  assert.equal(renderMasterAlternative({ masterAlternative: { viable: false, summary: 'x' } }), null)
})

test('renderMasterAlternative：assessment null / note viable 非 true → null', () => {
  assert.equal(renderMasterAlternative(null), null)
  assert.equal(renderMasterAlternative({ masterAlternative: { viable: 'true', summary: 'x' } }), null)
  assert.equal(renderMasterAlternative({}), null)
})

test('digest 零影响：含 / 不含 architectureAssessment 的同一清单 computeManifestDigest 同摘要（不进 7 字段白名单）', () => {
  const base = { project: 'project:t', parentId: 'p', revision: 1, items: [{ id: 'I0', sourceRef: 'A0', acceptance: 'a', disposition: 'deferred', deferTargetOrReviewCondition: 'x' }], children: [], dependencies: [], contracts: [] }
  const withB = { ...base, architectureAssessment: assessment({ deferrals: [{ itemId: 'I0', kind: 'committed-followup', trigger: 't' }], deliveryUnits: [{ sourceRef: 'A0', independentValue: true, lifecycle: 'distinct', governanceNeed: true }] }) }
  assert.equal(computeManifestDigest(base), computeManifestDigest(withB))
})
