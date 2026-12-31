/**
 * verify-reuse.test.mjs — C4 验证证据复用规则单测（2026-12-24-agent-verify-reuse / FR-01~FR-04）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const M = await import(pathToFileURL(join(ROOT, '..', 'src', 'verify-reuse.js')).href)
const { REUSE_CONDITIONS, canReuseEvidence, describeReuseRule } = M

test('FR-01 canReuseEvidence：五条件全真 true；任一假/缺省/null 一律 false 且不抛错', () => {
  const all = { codeSame: true, commandAndEnvSame: true, inputAndScopeSame: true, trustedPassedEvidence: true, depsUnchanged: true }
  assert.equal(canReuseEvidence(all), true, '五条件全真可复用')
  for (const c of REUSE_CONDITIONS) {
    assert.equal(canReuseEvidence({ ...all, [c.key]: false }), false, `${c.key}=false 不可复用`)
    const miss = { ...all }; delete miss[c.key]
    assert.equal(canReuseEvidence(miss), false, `缺 ${c.key} 不可复用`)
  }
  for (const bad of [null, undefined, 'x', 123, []]) {
    assert.equal(canReuseEvidence(bad), false, `非法入参 ${String(bad)} → false`)
  }
})

test('FR-02 REUSE_CONDITIONS 5 条 + describeReuseRule 含五条件 / 漂移只重跑受影响项 / 独立全量门保留', () => {
  assert.equal(REUSE_CONDITIONS.length, 5)
  assert.deepEqual(REUSE_CONDITIONS.map((c) => c.key), ['codeSame', 'commandAndEnvSame', 'inputAndScopeSame', 'trustedPassedEvidence', 'depsUnchanged'])
  const t = describeReuseRule()
  for (const k of ['相同代码内容', '相同验证命令及运行环境', '相同验证输入与覆盖范围', '已有可信成功证据', '未发生影响结果的依赖变化']) {
    assert.ok(t.includes(k), `规则句含「${k}」`)
  }
  assert.ok(t.includes('只重跑受影响项'), '含漂移只重跑受影响项')
  assert.ok(t.includes('独立全量门'), '含独立全量门保留')
})

test('FR-03 复用规则在 prompt / agents-instruction / 文档同源在场', () => {
  const tpl = readFileSync(join(ROOT, '..', 'templates/agents-instruction.md'), 'utf8')
  assert.ok(tpl.includes('可信验证证据') && tpl.includes('独立全量检查'), '模板含验证证据复用要点')
  const doc = readFileSync(join(ROOT, '..', 'docs/sillyspec/agent-verify-reuse.md'), 'utf8')
  assert.ok(doc.includes('只重跑受影响项'), '文档含漂移只重跑受影响项')
  assert.ok(doc.includes('独立全量门'), '文档含独立全量门')
  assert.ok(doc.includes('相同验证命令及运行环境') || doc.includes('验证证据复用'), '文档含复用五条件说明')
  // 2026-12-25 分栏：阶段栏（含验证证据复用行）由 output-slim.js stageRuleLines 经 describeReuseRule 单源生成，prompt.js 渲染时注入
  const p = readFileSync(join(ROOT, '..', 'src', 'run', 'prompt.js'), 'utf8') + readFileSync(join(ROOT, '..', 'src', 'output-slim.js'), 'utf8')
  assert.ok(p.includes('verify-reuse.js') && p.includes('describeReuseRule'), 'prompt.js ∪ output-slim.js 引用单源注入复用规则')
  assert.ok(p.includes('验证证据复用'), 'prompt.js 铁律行标题在场')
})

test('FR-04 既有铁律行零删除（加法注入核对；2026-12-25 分栏后文案单源=prompt.js ∪ output-slim.js）', () => {
  const t = readFileSync(join(ROOT, '..', 'src', 'run', 'prompt.js'), 'utf8') + readFileSync(join(ROOT, '..', 'src', 'output-slim.js'), 'utf8')
  for (const line of [
    '文档优先：代码产出必须先有对应的设计/规范文档支撑。',
    '**输出纪律（上下文卫生；R12 对撞实测均轮 134K vs 其他轮 181-234K）**',
  ]) {
    assert.ok(t.includes(line), `既有铁律行仍在：${line.slice(0, 20)}`)
  }
})

// ───────────────────────── 2026-12-25-agent-efficiency-review-fix FR-03：按项复用接入实际执行路径（D-005@v2） ─────────────────────────

// 2026-12-30-closeout-evidence-head-drift-immunity FR-01/FR-02：inputManifestSha 成为 own 交付面唯一内容绑定（缺席即不可复用），
// 夹具补 inputManifestSha；codeSame 不再绑定全仓 head/dirtyFaceHash（并行他侧提交/脏改不误伤）。
const META = { planHash: 'p-old', codeVersion: { head: 'h1', patchSha256: null, dirtyFaceHash: 'f1' }, anchorHash: 'a1', checksConfigHash: 'c1', depsHash: 'd1', inputManifestSha: 'im1' }
const ITEM = (name, command, over = {}) => ({ name, sources: ['ad-hoc'], required: true, repo: 'main', cwd: '/r', command, dedupKey: `k-${command}`, presetStatus: null, exitCode: 0, durationMs: 5, outputSha256: 'sha-' + command, logPath: null, status: 'executed', ...over })
const priorPlan = { items: [ITEM('ad-hoc-1', 'node A.js'), ITEM('ad-hoc-2', 'node B.js')], meta: META, sufficiency: 'sufficient' }

test('FR-03 planVerifyReuse：计划 A/B→A/C 时 A 复用（reused:true 带原证据与 reusedFrom），C 无匹配不复用；每项经 canReuseEvidence 单源', () => {
  const { planVerifyReuse, evaluateReuseChecks, itemIdentity } = M
  assert.equal(typeof planVerifyReuse, 'function', 'planVerifyReuse 导出在场')
  assert.equal(typeof evaluateReuseChecks, 'function', 'evaluateReuseChecks 导出在场')
  assert.equal(typeof itemIdentity, 'function', 'itemIdentity 导出在场')
  const expected = [{ ...ITEM('ad-hoc-1', 'node A.js'), exitCode: undefined, outputSha256: undefined, status: undefined }, { ...ITEM('ad-hoc-2', 'node C.js'), exitCode: undefined, outputSha256: undefined, status: undefined }]
  const r = planVerifyReuse({ priorVerifyPlan: priorPlan, expectedPlan: { items: expected }, metaNow: META })
  assert.ok(r.reusable[0], 'A 可复用')
  assert.equal(r.reusable[0].reused, true)
  assert.equal(r.reusable[0].outputSha256, 'sha-node A.js', '复用携带原可信证据')
  assert.equal(r.reusable[0].reusedFrom.name, 'ad-hoc-1')
  assert.equal(r.reusable[0].name, 'ad-hoc-1', '复用项以预期项身份产出（对账用）')
  assert.equal(r.reusable[1], undefined, 'C 无既有证据不复用')
  assert.deepEqual(r.decisions.map((d) => [d.name, d.reused]), [['ad-hoc-1', true], ['ad-hoc-2', false]])
  // 身份投影排除 name（位置标签）：同命令不同序号仍同款
  assert.deepEqual(itemIdentity(ITEM('ad-hoc-1', 'node A.js')), itemIdentity(ITEM('ad-hoc-9', 'node A.js')))
})

test('FR-03 evaluateReuseChecks 五条件 fail-closed：任一不满足即不可复用（code / env / scope / trust / deps），缺省即 false', () => {
  const { evaluateReuseChecks } = M
  const exp = { ...ITEM('ad-hoc-1', 'node A.js') }
  const base = () => evaluateReuseChecks({ priorItem: ITEM('ad-hoc-1', 'node A.js'), priorMeta: META, expectedItem: exp, metaNow: META })
  assert.equal(base().reusable, true, '全满足 → 可复用')
  assert.deepEqual(base().reasons, [])
  const cases = [
    ['codeSame', { metaNow: { ...META, codeVersion: { head: 'h1', patchSha256: 'p2', dirtyFaceHash: 'f1' } } }],
    ['commandAndEnvSame', { metaNow: { ...META, checksConfigHash: 'c2' } }],
    ['inputAndScopeSame', { metaNow: { ...META, anchorHash: 'a2' } }],
    ['trustedPassedEvidence', { priorItem: ITEM('ad-hoc-1', 'node A.js', { exitCode: 1 }) }],
    ['trustedPassedEvidence', { priorItem: ITEM('ad-hoc-1', 'node A.js', { outputSha256: null }) }],
    ['depsUnchanged', { priorMeta: { ...META, depsHash: undefined } }],
    ['depsUnchanged', { metaNow: { ...META, depsHash: undefined } }],
    ['inputAndScopeSame', { expectedItem: { ...exp, command: 'node Z.js' } }],
    // 2026-12-30-closeout-evidence-head-drift-immunity FR-02：inputManifestSha 缺席 / 漂移即不可复用（own 交付面唯一内容绑定）
    ['inputAndScopeSame', { metaNow: { ...META, inputManifestSha: null } }],
    ['inputAndScopeSame', { metaNow: { ...META, inputManifestSha: undefined } }],
    ['inputAndScopeSame', { metaNow: { ...META, inputManifestSha: 'im2' } }],
    ['inputAndScopeSame', { priorMeta: { ...META, inputManifestSha: null } }],
  ]
  // 2026-12-30-closeout-evidence-head-drift-immunity FR-01：全仓 head（他侧提交）/ dirtyFaceHash（他侧脏改）漂移不再使 codeSame 失败
  const foreignDrift = evaluateReuseChecks({ priorItem: ITEM('ad-hoc-1', 'node A.js'), priorMeta: META, expectedItem: exp, metaNow: { ...META, codeVersion: { head: 'h-foreign', patchSha256: null, dirtyFaceHash: 'f-foreign' } } })
  assert.equal(foreignDrift.checks.codeSame, true, 'head/dirtyFaceHash 漂移 codeSame 仍为 true')
  assert.equal(foreignDrift.reusable, true, '他侧并行提交/脏改后通过项仍可复用')
  for (const [key, over] of cases) {
    const r = evaluateReuseChecks({ priorItem: ITEM('ad-hoc-1', 'node A.js'), priorMeta: META, expectedItem: exp, metaNow: META, ...over })
    assert.equal(r.reusable, false, `${key} 不满足 → 不复用（over=${JSON.stringify(over).slice(0, 60)}）`)
    assert.ok(r.reasons.includes(key), `reasons 含 ${key}`)
    assert.equal(r.checks[key], false)
  }
  assert.equal(evaluateReuseChecks({}).reusable, false, '缺省即 false')
  assert.equal(evaluateReuseChecks({ priorItem: ITEM('ad-hoc-1', 'node A.js'), priorMeta: {}, expectedItem: exp, metaNow: {} }).reusable, false, 'codeVersion 双缺 → codeSame false（独立评审 B-003 守卫）')
})

test('FR-01 五条件 codeSame 交付面化：head/dirtyFaceHash 漂移仍可复用、patchSha256 漂移不可复用', () => {
  const { evaluateReuseChecks } = M
  const exp = { ...ITEM('ad-hoc-1', 'node A.js') }
  const r = evaluateReuseChecks({ priorItem: ITEM('ad-hoc-1', 'node A.js'), priorMeta: META, expectedItem: exp, metaNow: { ...META, codeVersion: { head: 'h-foreign', patchSha256: null, dirtyFaceHash: 'f-foreign' } } })
  assert.equal(r.checks.codeSame, true, '全仓 head/dirtyFaceHash 漂移 codeSame 仍 true')
  assert.equal(r.reusable, true, '他侧并行提交/脏改后仍可复用')
  const rr = evaluateReuseChecks({ priorItem: ITEM('ad-hoc-1', 'node A.js'), priorMeta: META, expectedItem: exp, metaNow: { ...META, codeVersion: { head: 'h1', patchSha256: 'p2', dirtyFaceHash: 'f1' } } })
  assert.equal(rr.reusable, false)
  assert.ok(rr.reasons.includes('codeSame'))
})

test('FR-02 五条件 inputAndScopeSame：inputManifestSha null 不可复用', () => {
  const { evaluateReuseChecks } = M
  const exp = { ...ITEM('ad-hoc-1', 'node A.js') }
  for (const bad of [{ metaNow: { ...META, inputManifestSha: null } }, { metaNow: { ...META, inputManifestSha: undefined } }, { priorMeta: { ...META, inputManifestSha: null } }, { metaNow: { ...META, inputManifestSha: 'im2' } }]) {
    const r = evaluateReuseChecks({ priorItem: ITEM('ad-hoc-1', 'node A.js'), priorMeta: META, expectedItem: exp, metaNow: META, ...bad })
    assert.equal(r.reusable, false, `inputManifestSha 缺席/变化 → 不可复用（${JSON.stringify(bad).slice(0, 60)}）`)
    assert.ok(r.reasons.includes('inputAndScopeSame'))
  }
})

test('FR-03 runVerifyPlan(reusableEvidence)：命中项不执行直接产出 reused 证据，未命中项真执行（adapter runner 计数）', async () => {
  const { runVerifyPlan } = await import(pathToFileURL(join(ROOT, '..', 'src', 'verify-plan.js')).href)
  const { planVerifyReuse } = M
  const expected = [ITEM('ad-hoc-1', 'node A.js'), ITEM('ad-hoc-2', 'node C.js')].map((it) => ({ ...it, execChannel: 'adapter' }))
  const r = planVerifyReuse({ priorVerifyPlan: priorPlan, expectedPlan: { items: expected }, metaNow: META })
  let ran = 0
  const out = await runVerifyPlan({ items: expected }, { runner: async () => { ran++; return { exitCode: 0, output: 'ok' } }, reusableEvidence: r.reusable })
  assert.equal(ran, 1, '仅 C 真执行')
  assert.equal(out[0].reused, true, 'A 复用')
  assert.equal(out[0].exitCode, 0)
  assert.equal(out[1].status, 'executed')
  assert.equal(out[1].reused, undefined, 'C 非复用')
  const out2 = await runVerifyPlan({ items: expected }, { runner: async () => ({ exitCode: 0, output: 'ok' }) })
  assert.equal(out2[0].reused, undefined, '不传 reusableEvidence 逐字旧逻辑（零复用）')
})
