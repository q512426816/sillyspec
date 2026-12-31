/**
 * closeout-evidence-head-drift-immunity.test.mjs — 收口证据对并行 HEAD 漂移免疫 + 显式 verify 失败归属
 * （2026-12-30-closeout-evidence-head-drift-immunity）
 *
 * 真实案例：平台仓 micro 变更 6 轮 flow done 共 17.7 分钟才归档——micro 证据复核按全仓 head/dirtyFaceHash
 * 判漂移（他侧一动就全失效全重跑）、inputManifestSha 文件面混入他侧文件、显式 --verify 失败不走归属。
 *
 * 覆盖：
 * - FR-01 micro 复核切交付面口径（evaluateDeliveryEvidence 忽略 head/dirtyFaceHash、保持严格充分性）；
 *   e2e 案例夹具：micro 并行他侧提交+脏改后重入 ledger(skip) 零重跑 ≤2 轮归档
 * - FR-02 inputManifestSha 缺席 fail-closed；e2e own 交付变化必失效重验
 * - FR-03 签名归一（tsc 位置前缀 / pytest FAILED）+ 显式项归属编排（注入对照执行器四态）；
 *   e2e 他侧已提交类型错误 → C 放行同轮归档；own 引入失败 → A 阻断
 * - FR-04 filterOwnFaceFiles 三态；e2e v3 他侧提交后重入 ledger(skip) 归档
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import yaml from 'js-yaml'
import { evaluateDeliveryEvidence } from '../src/flow-state.js'
import { readFlowState } from '../src/flow-state.js'
import { filterOwnFaceFiles } from '../src/run/verify-input.js'
import { extractFailureSignatures } from '../src/run/verify-attribution.js'
import { mapItemCwdToSnapshot, extractExplicitSignatures, attributeExplicitVerifyFailure } from '../src/run/explicit-attribution.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const INPUT = '收口证据免疫并行漂移夹具\n\n动机说明\n\n成功标准：\n- 必须支持并行他侧漂移下证据复用'

// ───────────────────────── 单元 ─────────────────────────

const mkPlan = (metaOverride = {}, over = {}) => ({
  items: [{ name: 'build', sources: ['ad-hoc'], required: true, repo: 'main', cwd: '/r', command: 'node check', dedupKey: 'k', presetStatus: null, status: 'executed', exitCode: 0, outputSha256: 'o' }],
  expected_items: [{ name: 'build', sources: ['ad-hoc'], required: true, repo: 'main', cwd: '/r', command: 'node check', dedupKey: 'k', presetStatus: null }],
  sufficiency: 'sufficient',
  meta: { planHash: 'p', anchorHash: 'a', checksConfigHash: 'c', depsHash: 'dep', inputManifestSha: 'in', codeVersion: { head: 't1', patchSha256: null, dirtyFaceHash: 'd1' }, ...metaOverride },
  ...over,
})

test('FR-01 micro 五处复核切交付面口径：evaluateDeliveryEvidence 忽略 head/dirtyFaceHash 且保持严格充分性', () => {
  const vp = mkPlan()
  const expected = vp.expected_items
  // 他侧并行提交（head 变）+ 他侧脏改（dirtyFaceHash 变）→ 交付面证据仍有效
  const foreign = evaluateDeliveryEvidence({ verifyPlan: vp, metaNow: { ...vp.meta, codeVersion: { head: 't-foreign', patchSha256: null, dirtyFaceHash: 'd-foreign' } }, expectedPlan: expected })
  assert.equal(foreign.ok, true, `他侧漂移不误伤：${foreign.reasons}`)
  // own 冻结补丁变 → 失效
  const patch = evaluateDeliveryEvidence({ verifyPlan: vp, metaNow: { ...vp.meta, codeVersion: { head: 't1', patchSha256: 'patch-2', dirtyFaceHash: 'd1' } }, expectedPlan: expected })
  assert.equal(patch.ok, false)
  assert.ok(patch.reasons.includes('meta_drift:codeVersion.patchSha256'))
  // micro 保持严格：全 skipped 不得 ok（不传 allowAllSkipped）；required 项 skipped 在任何口径下都不 ok
  const skipItem = { name: 'test', sources: ['inferred'], required: false, repo: 'main', cwd: '/r', command: 'node --test', dedupKey: 't', presetStatus: null, status: 'skipped', exitCode: null, outputSha256: null }
  const allSkipped = { items: [skipItem], expected_items: [{ ...skipItem, status: undefined, exitCode: undefined, outputSha256: undefined }], sufficiency: 'sufficient', meta: vp.meta }
  assert.equal(evaluateDeliveryEvidence({ verifyPlan: allSkipped, metaNow: allSkipped.meta, expectedPlan: allSkipped.expected_items }).ok, false)
  assert.equal(evaluateDeliveryEvidence({ verifyPlan: allSkipped, metaNow: allSkipped.meta, expectedPlan: allSkipped.expected_items, allowAllSkipped: true }).ok, true, 'v3 口径放开全 skipped 合法面')
  const reqSkipped = mkPlan({}, { items: [{ ...vp.items[0], status: 'skipped', exitCode: null, outputSha256: null }] })
  assert.equal(evaluateDeliveryEvidence({ verifyPlan: reqSkipped, metaNow: reqSkipped.meta, expectedPlan: reqSkipped.expected_items, allowAllSkipped: true }).ok, false, 'required 项 skipped 任何口径都不 ok')
})

test('FR-02 inputManifestSha 缺席 fail-closed：compareDeliveryEvidenceMeta 判漂移（now / stored 任一侧）', () => {
  const vp = mkPlan()
  assert.equal(evaluateDeliveryEvidence({ verifyPlan: vp, metaNow: { ...vp.meta, inputManifestSha: null }, expectedPlan: vp.expected_items }).ok, false)
  const stored0 = mkPlan({ inputManifestSha: null })
  assert.equal(evaluateDeliveryEvidence({ verifyPlan: stored0, metaNow: stored0.meta, expectedPlan: stored0.expected_items }).ok, false)
  const storedMissing = mkPlan()
  delete storedMissing.meta.inputManifestSha
  assert.ok(evaluateDeliveryEvidence({ verifyPlan: storedMissing, metaNow: vp.meta, expectedPlan: vp.expected_items }).reasons.includes('meta_drift:inputManifestSha'), '旧存量无字段 → 一次性漂移')
})

test('FR-04 filterOwnFaceFiles：declared=false 无 own 证据剔除 / own 证据保留 / ownership 缺失全量 / ambiguous 保留', () => {
  const files = ['src/a.js', 'src/foreign.js', 'src/foreign-dirty.js', 'src/amb.js', 'src/own-hunk.js', 'src/nodecl.js']
  const ownership = { files: [
    { path: 'src/a.js', declared: true, attribution: 'own', hunks: [] },
    { path: 'src/foreign.js', declared: false, attribution: 'foreign', hunks: [{ attribution: 'foreign' }] },
    { path: 'src/foreign-dirty.js', declared: false, attribution: 'ambiguous', hunks: [{ attribution: 'ambiguous' }] }, // 无 own 证据 → 剔除
    { path: 'src/amb.js', declared: false, attribution: 'ambiguous', hunks: [{ attribution: 'ambiguous' }] },
    { path: 'src/own-hunk.js', declared: false, attribution: 'ambiguous', hunks: [{ attribution: 'own' }] },
  ] }
  const r = filterOwnFaceFiles(files, ownership)
  assert.deepEqual(r.files, ['src/a.js', 'src/own-hunk.js', 'src/nodecl.js'])
  assert.deepEqual(r.skippedForeignFiles, ['src/foreign.js', 'src/foreign-dirty.js', 'src/amb.js'])
  // ownership 缺失 / 非数组 → 全量保留
  assert.deepEqual(filterOwnFaceFiles(files, null).files, files)
  assert.deepEqual(filterOwnFaceFiles(files, { files: 'x' }).files, files)
  assert.deepEqual(filterOwnFaceFiles(files, { files: [] }).skippedForeignFiles, [])
  // Windows 路径归一
  assert.deepEqual(filterOwnFaceFiles(['src\\a.js'], null).files, ['src/a.js'])
  // mode='evidence'（证据绑定面）：只剔明确他侧——foreign / 他会话 claim / 他侧变更声明；ambiguous 与无 claim 的 dirty own 保留
  const own2 = { files: [
    ...ownership.files,
    { path: 'src/nodecl.js', declared: false, attribution: 'ambiguous', claimedBy: null, competingDeclarers: [], hunks: [{ attribution: 'ambiguous' }] },
    { path: 'src/claimed-other.js', declared: false, attribution: 'ambiguous', claimedBy: 'other', competingDeclarers: [], hunks: [{ attribution: 'ambiguous', claimedBy: 'other' }] },
    { path: 'src/declared-other.js', declared: false, attribution: 'ambiguous', claimedBy: null, competingDeclarers: ['other-change'], hunks: [] },
    { path: 'src/foreign-with-own-hunk.js', declared: false, attribution: 'foreign', claimedBy: null, competingDeclarers: [], hunks: [{ attribution: 'own' }] },
  ] }
  const all = [...files, 'src/claimed-other.js', 'src/declared-other.js', 'src/foreign-with-own-hunk.js']
  const e = filterOwnFaceFiles(all, own2, { mode: 'evidence' })
  // foreign-dirty（ambiguous 无 claim）在 snapshot 模式剔除但在 evidence 模式保留——无法归属的脏文件可能是 own 未声明改动
  assert.deepEqual(e.files, ['src/a.js', 'src/foreign-dirty.js', 'src/amb.js', 'src/own-hunk.js', 'src/nodecl.js', 'src/foreign-with-own-hunk.js'], 'ambiguous/无 claim/own hunk 保留')
  assert.deepEqual(e.skippedForeignFiles, ['src/foreign.js', 'src/claimed-other.js', 'src/declared-other.js'], '只剔明确他侧')
  // 无条目文件在 evidence 模式保留参与
  assert.deepEqual(filterOwnFaceFiles(['src/unknown.js'], own2, { mode: 'evidence' }).files, ['src/unknown.js'])
})

test('FR-03 签名归一：tsc file(l,c) 位置前缀剥除、pytest FAILED 用例名；既有格式不变', () => {
  const tsc = extractFailureSignatures({ kind: 'lint', exitCode: 2, cwd: null, output: [
    'src/foreign-bad.js(2,7): error TS2322: foreign type error',
    'src/foreign-bad.js(40,1): error TS2322: foreign type error',
    'src/a.js(1,1): error TS2322: own value wrong',
  ].join('\n') })
  assert.deepEqual(tsc.signatures, ['src/foreign-bad.js :: error TS2322: foreign type error', 'src/a.js :: error TS2322: own value wrong'])
  const py = extractFailureSignatures({ kind: 'test', exitCode: 1, output: 'FAILED tests/test_x.py::test_y - AssertionError: boom\nFAILED tests/test_z.py::test_w\n' })
  assert.deepEqual(py.signatures, ['test:tests/test_x.py::test_y', 'test:tests/test_z.py::test_w'])
  // 既有格式零变化：ESLint file:line:col 行号剥除；vitest ✖；TAP not ok
  const es = extractFailureSignatures({ kind: 'lint', exitCode: 1, output: '  src/x.js:12:5  error  \'face\' is not defined  no-undef\n' })
  assert.deepEqual(es.signatures, ["src/x.js :: error 'face' is not defined no-undef"])
  const vt = extractFailureSignatures({ kind: 'test', exitCode: 1, output: '✖ should work (12 ms)\nnot ok 1 - unit alpha\n' })
  assert.deepEqual(vt.signatures, ['test:should work', 'test:unit alpha'])
  // 合并提取：lint + test 两种签名并存去重
  const both = extractExplicitSignatures({ exitCode: 2, output: 'src/a.js(1,1): error TS2322: x\n✖ case one\nsrc/a.js(1,1): error TS2322: x\n' })
  assert.deepEqual(both, ['src/a.js :: error TS2322: x', 'test:case one'])
})

test('FR-03 mapItemCwdToSnapshot：空/相对/主仓内绝对/其余 unavailable', () => {
  const snap = join(tmpdir(), 'snap')
  const main = join(tmpdir(), 'main')
  assert.equal(mapItemCwdToSnapshot('', snap, main), snap)
  assert.equal(mapItemCwdToSnapshot('frontend', snap, main), join(snap, 'frontend'))
  assert.equal(mapItemCwdToSnapshot('..', snap, main), null)
  assert.equal(mapItemCwdToSnapshot(join(main, 'frontend'), snap, main), join(snap, 'frontend'))
  assert.equal(mapItemCwdToSnapshot(main, snap, main), snap, '等于主仓根（ad-hoc 项缺省 cwd）→ 快照根')
  assert.equal(mapItemCwdToSnapshot(join(tmpdir(), 'elsewhere'), snap, main), null)
  assert.equal(mapItemCwdToSnapshot('x', null, main), null)
})

/** 注入对照执行器：按快照「形态」决定命令结果（subject=HEAD 主干含 own / base=基线 / ro=revert-own）。 */
function fakeImpl({ byKind, buildOk = true, unseparable = [] }) {
  const calls = []
  return {
    calls,
    createInput: ({ revertOwn, files }) => {
      const kind = revertOwn ? 'ro' : (Array.isArray(files) && files.length === 0 ? 'base' : 'subject')
      calls.push(`build:${kind}`)
      if (!buildOk) return { ok: false, reasons: ['依赖解析失败'] }
      return { ok: true, snapshotRoot: join(tmpdir(), 'fake', kind), unseparableFiles: unseparable, files: files || [], cleanup: () => calls.push(`cleanup:${kind}`) }
    },
    runCommand: ({ cwd }) => {
      const kind = /fake[\\/]([a-z]+)$/.exec(cwd)?.[1] || '?'
      calls.push(`run:${kind}`)
      return byKind[kind] || { status: 'passed', exitCode: 0, output: '' }
    },
  }
}

const ITEM = { name: 'ad-hoc-1', command: 'cd frontend && tsc --noEmit', cwd: '' }
const EV = (output) => ({ status: 'failed', exitCode: 2, output, logPath: null })

test('FR-03 显式项归属编排：对照顺序 / 快照 passed 判 C / 对照 unavailable 判 F / 构建失败判 D（注入对照执行器）', async () => {
  const base = { cwd: join(tmpdir(), 'main'), specBase: null, changeName: 'c', baselineCommit: 'a1b2c3d', files: ['src/a.js'], item: ITEM, persist: false }
  // ① 输出无签名 → F，不构建对照
  const f0 = await attributeExplicitVerifyFailure({ ...base, evidence: EV('everything exploded') })
  assert.equal(f0.attribution.verdict, 'F')
  assert.equal(f0.attempted, true)
  // ② subject' 快照 passed → 捷径 C（他侧未提交脏改引入），不跑基线/revert-own
  const impl1 = fakeImpl({ byKind: { subject: { status: 'passed', exitCode: 0, output: '' } } })
  const r1 = await attributeExplicitVerifyFailure({ ...base, evidence: EV('src/x.ts(1,1): error TS1: m'), impl: impl1 })
  assert.equal(r1.attribution.verdict, 'C')
  assert.equal(r1.attribution.allowed, true)
  assert.equal(r1.attribution.snapshotPassed, true)
  assert.ok(!impl1.calls.some((c) => c.startsWith('build:base')), '捷径不跑基线对照')
  assert.ok(impl1.calls.includes('cleanup:subject'), '快照 cleanup')
  // ③ subject' failed + 基线 passed + revert-own passed → A（本变更引入）
  const sig = 'src/x.ts(1,1): error TS1: m'
  const impl3 = fakeImpl({ byKind: { subject: { status: 'failed', exitCode: 2, output: sig }, base: { status: 'passed', exitCode: 0, output: '' }, ro: { status: 'passed', exitCode: 0, output: '' } } })
  const r3 = await attributeExplicitVerifyFailure({ ...base, evidence: EV(sig), impl: impl3 })
  assert.equal(r3.attribution.verdict, 'A')
  assert.equal(r3.attribution.allowed, false)
  assert.deepEqual(impl3.calls.filter((c) => c.startsWith('build:')), ['build:subject', 'build:base', 'build:ro'])
  // ④ subject' failed + 基线 passed + revert-own failed 同签名 → C（他侧并行已提交引入）
  const impl4 = fakeImpl({ byKind: { subject: { status: 'failed', exitCode: 2, output: sig }, base: { status: 'passed', exitCode: 0, output: '' }, ro: { status: 'failed', exitCode: 2, output: sig } } })
  const r4 = await attributeExplicitVerifyFailure({ ...base, evidence: EV(sig), impl: impl4 })
  assert.equal(r4.attribution.verdict, 'C')
  assert.equal(r4.attribution.allowed, true)
  assert.equal(r4.attribution.revertOwnCovered, true)
  // ⑤ 基线也同失败（存量）→ B 放行
  const impl5 = fakeImpl({ byKind: { subject: { status: 'failed', exitCode: 2, output: sig }, base: { status: 'failed', exitCode: 2, output: sig }, ro: { status: 'failed', exitCode: 2, output: sig } } })
  const r5 = await attributeExplicitVerifyFailure({ ...base, evidence: EV(sig), impl: impl5 })
  assert.equal(r5.attribution.verdict, 'B')
  assert.equal(r5.attribution.allowed, true)
  // ⑥ subject' 有 unseparableFiles 时不得走 passed 捷径（走完整对照，classify 内 unseparable 命中签名 → F）
  const impl6 = fakeImpl({ byKind: { subject: { status: 'passed', exitCode: 0, output: '' }, base: { status: 'passed', exitCode: 0, output: '' } }, unseparable: ['src/x.ts'] })
  const r6 = await attributeExplicitVerifyFailure({ ...base, evidence: EV(sig), impl: impl6 })
  assert.notEqual(r6.attribution.verdict, 'C')
  // ⑦ 对照快照构建失败 → D
  const r7 = await attributeExplicitVerifyFailure({ ...base, evidence: EV(sig), impl: fakeImpl({ buildOk: false }) })
  assert.equal(r7.attribution.verdict, 'D')
  assert.equal(r7.attribution.allowed, false)
  // ⑧ item.cwd 为快照外绝对路径 → subject 对照 unavailable → F
  const r8 = await attributeExplicitVerifyFailure({ ...base, item: { ...ITEM, cwd: join(tmpdir(), 'elsewhere') }, evidence: EV(sig), impl: fakeImpl({}) })
  assert.equal(r8.attribution.verdict, 'F')
  // 非失败证据 / 缺命令 → 不尝试
  assert.equal((await attributeExplicitVerifyFailure({ ...base, evidence: { status: 'executed', exitCode: 0 } })).attempted, false)
  assert.equal((await attributeExplicitVerifyFailure({ ...base, item: null, evidence: EV(sig) })).attempted, false)
})

test('FR-03 评审 P1 修复：subject 快照通过但存在不可归属被剔文件 → 不走 C 捷径，按主仓对照判定（A/C）', async () => {
  const sig = 'src/x.ts(1,1): error TS1: m'
  const mk = (byKind, skipped) => {
    const calls = []
    return {
      calls,
      createInput: ({ revertOwn, files }) => {
        const kind = revertOwn ? 'ro' : (Array.isArray(files) && files.length === 0 ? 'base' : 'subject')
        calls.push(`build:${kind}`)
        return { ok: true, snapshotRoot: join(tmpdir(), 'fake', kind), unseparableFiles: [], skippedForeignFiles: skipped.slice(), files: files || [], cleanup: () => calls.push(`cleanup:${kind}`) }
      },
      runCommand: ({ cwd }) => { const kind = /fake[\\/]([a-z]+)$/.exec(cwd)?.[1] || '?'; calls.push(`run:${kind}`); return byKind[kind] || { status: 'passed', exitCode: 0, output: '' } },
    }
  }
  const ownershipAmb = { files: [
    { path: 'src/amb.js', declared: false, attribution: 'ambiguous', hunks: [{ attribution: 'ambiguous' }] },
    { path: 'src/for.js', declared: false, attribution: 'foreign', hunks: [{ attribution: 'foreign' }] },
  ] }
  const base = { cwd: join(tmpdir(), 'main'), specBase: null, changeName: 'c', baselineCommit: 'a1b2c3d', files: ['src/amb.js'], ownership: ownershipAmb, item: ITEM, evidence: EV(sig), persist: false }
  // ① 被剔文件含 ambiguous（evidence 模式会保留 → 不可归属）→ 不走捷径；revert-own 同失败 → C；留痕 shortcutBlocked
  const i1 = mk({ subject: { status: 'passed', exitCode: 0, output: '' }, base: { status: 'passed', exitCode: 0, output: '' }, ro: { status: 'failed', exitCode: 2, output: sig } }, ['src/amb.js', 'src/for.js'])
  const r1 = await attributeExplicitVerifyFailure({ ...base, impl: i1 })
  assert.equal(r1.attribution.verdict, 'C')
  assert.ok(i1.calls.includes('build:base'), '不走捷径 → 跑基线/revert-own 对照')
  assert.ok(r1.attribution.evidence.shortcutBlocked, '留痕 shortcutBlocked')
  // ② 不可归属被剔 + revert-own 通过 → A 阻断（本变更脏改引入，不得误放行）
  const i2 = mk({ subject: { status: 'passed', exitCode: 0, output: '' }, base: { status: 'passed', exitCode: 0, output: '' }, ro: { status: 'passed', exitCode: 0, output: '' } }, ['src/amb.js'])
  const r2 = await attributeExplicitVerifyFailure({ ...base, impl: i2 })
  assert.equal(r2.attribution.verdict, 'A')
  assert.equal(r2.attribution.allowed, false)
  // ③ 被剔文件全部为明确他侧（evidence 模式同样剔除）→ 允许捷径 C（不跑基线对照）
  const ownershipForeignOnly = { files: [{ path: 'src/for.js', declared: false, attribution: 'foreign', hunks: [{ attribution: 'foreign' }] }] }
  const i3 = mk({ subject: { status: 'passed', exitCode: 0, output: '' } }, ['src/for.js'])
  const r3 = await attributeExplicitVerifyFailure({ ...base, ownership: ownershipForeignOnly, impl: i3 })
  assert.equal(r3.attribution.verdict, 'C')
  assert.equal(r3.attribution.snapshotPassed, true)
  assert.ok(!i3.calls.includes('build:base'), '明确他侧 → 捷径不跑基线对照')
})

test('FR-03 落盘：persist=true 写 verify-runs/<ts>/attribution.json（含 item 与 verdict）', async () => {
  const specBase = mkdtempSync(join(tmpdir(), 'ea-spec-'))
  try {
    const r = await attributeExplicitVerifyFailure({
      cwd: specBase, specBase, changeName: 'c', item: ITEM, evidence: EV('src/x.ts(1,1): error TS1: m'),
      impl: fakeImpl({ byKind: { subject: { status: 'passed', exitCode: 0, output: '' } } }),
    })
    assert.equal(r.attribution.verdict, 'C')
    assert.ok(r.attribution.evidencePath && existsSync(r.attribution.evidencePath), 'attribution.json 已落盘')
    const j = JSON.parse(readFileSync(r.attribution.evidencePath, 'utf8'))
    assert.equal(j.verdict, 'C')
    assert.equal(j.item.name, 'ad-hoc-1')
    assert.equal(j.change, 'c')
  } finally { rmSync(specBase, { recursive: true, force: true }) }
})

// ───────────────────────── e2e 夹具 ─────────────────────────

// 验证脚本（模拟 tsc 型检查）：own 文件 src/a.js 合法值为 1 / 3（基线 0 通过、9 失败）；
// 他侧已提交的 src/foreign-bad.js 含 BROKEN → tsc 格式报错 exit 2。hits.txt 记录每次执行所见的 own 内容。
const CHECK_JS = `const f=require('node:fs');
let a=f.readFileSync('src/a.js','utf8').trim();
try{f.appendFileSync('.sillyspec/hits.txt','build:'+a+'\\n')}catch(e){}
if(a==='const a = 9'){console.log('src/a.js(1,1): error TS2322: own value wrong');process.exit(2)}
if(f.existsSync('src/foreign-bad.js')&&f.readFileSync('src/foreign-bad.js','utf8').includes('BROKEN')){console.log('src/foreign-bad.js(2,7): error TS2322: foreign type error');process.exit(2)}
process.exit(0);`

function cleanup(dir) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ } }

function makeMicroRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'cehdi-'))
  const git = (...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' }).toString().trim()
  git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't')
  mkdirSync(join(cwd, 'src'), { recursive: true })
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 0\n')
  writeFileSync(join(cwd, 'src', 'util.js'), 'const u = 0\n')
  writeFileSync(join(cwd, 'check.cjs'), CHECK_JS)
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/*\n!.sillyspec/local.yaml\n')
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ntest_strategy: skip\nflow:\n  mode: thin\n')
  git('add', '--', 'src/a.js', 'src/util.js', 'check.cjs', '.gitignore', '.sillyspec/local.yaml')
  git('commit', '-q', '-m', 'base')
  return { cwd, git }
}

function cli(cwd, args, env = {}) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 240_000, env: { ...process.env, SILLYSPEC_WATCHER: '0', ...env } })
}

function readState(cwd, change) {
  const arch = join(cwd, '.sillyspec', 'changes', 'archive', change)
  const active = join(cwd, '.sillyspec', 'changes', change)
  const dir = existsSync(join(arch, 'flow-state.yaml')) ? arch : active
  const raw = existsSync(join(dir, 'flow-state.yaml')) ? readFileSync(join(dir, 'flow-state.yaml'), 'utf8') : ''
  return { dir, archived: existsSync(join(arch, 'flow-state.yaml')), state: (() => { try { return yaml.load(raw) || {} } catch { return {} } })() }
}

const hits = (cwd) => { try { return readFileSync(join(cwd, '.sillyspec', 'hits.txt'), 'utf8').trim().split('\n').filter(Boolean) } catch { return [] } }

test('FR-01 e2e 案例夹具：micro 并行他侧提交+脏改后重入 ledger(skip) 零重跑 ≤2 轮归档', () => {
  const { cwd, git } = makeMicroRepo()
  const change = '2026-12-30-cehdi-micro'
  try {
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--scope', 'src/a.js', '--authorized', '走 micro（test fixture）', '--input', INPUT])
    assert.equal(s.status, 0, s.stdout + s.stderr)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    git('add', '--', 'src/a.js'); git('commit', '-q', '-m', `fix: own (${change})`)
    // 第 1 轮：验证通过翻格，归档阶段注入故障中断（ledger done + auto_ticked 已落盘）
    const d1 = cli(cwd, ['flow', 'done', '--change', change, '--verify', 'node check.cjs'], { SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
    assert.notEqual(d1.status, 0, '注入归档移动失败应中断')
    const st1 = readState(cwd, change)
    assert.equal(st1.state.substeps?.ledger, 'done', `第 1 轮 ledger 已实测：${d1.stdout}\n${d1.stderr}`)
    assert.equal(st1.archived, false)
    assert.deepEqual(hits(cwd), ['build:const a = 1'])
    // 并行他侧：已提交他侧文件（消息不含本变更名）+ 他侧脏改（基线文件被改未提交、在其变更 design 清单声明——
    // 与真实并行会话同形态）→ HEAD 树与 dirtyFaceHash 均漂移
    writeFileSync(join(cwd, 'src', 'foreign.js'), 'const fx = 1\n')
    git('add', '--', 'src/foreign.js'); git('commit', '-q', '-m', 'feat: other session')
    mkdirSync(join(cwd, '.sillyspec', 'changes', '2026-12-30-other-session'), { recursive: true })
    writeFileSync(join(cwd, '.sillyspec', 'changes', '2026-12-30-other-session', 'design.md'), '---\nauthor: other\n---\n# 设计记录\n## 文件变更清单\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | src/util.js | 他侧在途 |\n')
    writeFileSync(join(cwd, 'src', 'util.js'), 'const u = 1\n')
    // 第 2 轮：证据不失效、ledger(skip)、零重跑、归档
    const d2 = cli(cwd, ['flow', 'done', '--change', change, '--verify', 'node check.cjs'])
    assert.equal(d2.status, 0, `${d2.stdout}\n${d2.stderr}`)
    assert.doesNotMatch(d2.stdout + d2.stderr, /验证证据失效|证据已失效/)
    assert.match(d2.stdout, /ledger\(skip\)/, '证据有效 → ledger 幂等跳过')
    assert.deepEqual(hits(cwd), ['build:const a = 1'], '零重跑（hits 仍只有第 1 轮记录）')
    const st2 = readState(cwd, change)
    assert.equal(st2.archived, true, '≤2 轮归档')
  } finally { cleanup(cwd) }
})

test('FR-02 e2e own 交付变化必失效重验（他侧漂移免疫的对照面）', () => {
  const { cwd, git } = makeMicroRepo()
  const change = '2026-12-30-cehdi-own'
  try {
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--scope', 'src/a.js', '--authorized', '走 micro（test fixture）', '--input', INPUT]).status, 0)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    git('add', '--', 'src/a.js'); git('commit', '-q', '-m', `fix: own (${change})`)
    const d1 = cli(cwd, ['flow', 'done', '--change', change, '--verify', 'node check.cjs'], { SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
    assert.notEqual(d1.status, 0)
    assert.equal(readState(cwd, change).state.substeps?.ledger, 'done')
    // own 交付文件变化（提交）→ inputManifestSha 漂移 → 证据失效重验
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 3\n')
    git('add', '--', 'src/a.js'); git('commit', '-q', '-m', `fix: own 2 (${change})`)
    const d2 = cli(cwd, ['flow', 'done', '--change', change, '--verify', 'node check.cjs'])
    assert.equal(d2.status, 0, `${d2.stdout}\n${d2.stderr}`)
    assert.match(d2.stdout + d2.stderr, /验证证据失效|证据已失效/, 'own 变化触发失效重验')
    assert.deepEqual(hits(cwd), ['build:const a = 1', 'build:const a = 3'], '重验对新内容实跑')
    assert.equal(readState(cwd, change).archived, true)
  } finally { cleanup(cwd) }
})

test('FR-03 e2e 他侧已提交类型错误显式项失败 → C 放行留痕同轮归档', () => {
  const { cwd, git } = makeMicroRepo()
  const change = '2026-12-30-cehdi-c'
  try {
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--scope', 'src/a.js', '--authorized', '走 micro（test fixture）', '--input', INPUT]).status, 0)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    git('add', '--', 'src/a.js'); git('commit', '-q', '-m', `fix: own (${change})`)
    // 他侧已提交含类型错误的文件
    writeFileSync(join(cwd, 'src', 'foreign-bad.js'), 'const BROKEN = 1\n')
    git('add', '--', 'src/foreign-bad.js'); git('commit', '-q', '-m', 'feat: other session wip')
    const d = cli(cwd, ['flow', 'done', '--change', change, '--verify', 'node check.cjs'])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    const out = d.stdout + d.stderr
    assert.match(out, /显式验证项失败归属/, '失败项进入归属编排')
    assert.match(out, /C 他侧并行/, '判 C 他侧并行')
    assert.match(out, /显式验证项按归属放行/, '证据映射 executed 放行')
    const st = readState(cwd, change)
    assert.equal(st.archived, true, '同轮归档')
    const it = st.state.verify_plan.items.find((x) => x.name === 'ad-hoc-1')
    assert.equal(it.status, 'executed'); assert.equal(it.exitCode, 0)
    assert.equal(it.attributionVerdict, 'C')
    assert.match(st.state.gate_summary, /显式项归属 C/)
    // 归属证据落盘（attribution.json）
    const runs = readdirSync(join(cwd, '.sillyspec', '.runtime', 'verify-runs')).filter((d2) => existsSync(join(cwd, '.sillyspec', '.runtime', 'verify-runs', d2, 'attribution.json')))
    assert.ok(runs.length > 0, 'attribution.json 已落盘')
  } finally { cleanup(cwd) }
})

test('FR-03 e2e 本变更文件引入失败 → A 阻断（不归档）', () => {
  const { cwd, git } = makeMicroRepo()
  const change = '2026-12-30-cehdi-a'
  try {
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--scope', 'src/a.js', '--authorized', '走 micro（test fixture）', '--input', INPUT]).status, 0)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 9\n')
    git('add', '--', 'src/a.js'); git('commit', '-q', '-m', `fix: own bad (${change})`)
    const d = cli(cwd, ['flow', 'done', '--change', change, '--verify', 'node check.cjs'])
    assert.notEqual(d.status, 0, '本变更引入的失败必须阻断')
    const out = d.stdout + d.stderr
    assert.match(out, /A 本变更/, '判 A 本变更')
    assert.match(out, /阻断收口/)
    assert.doesNotMatch(out, /显式验证项按归属放行/)
    assert.equal(readState(cwd, change).archived, false)
  } finally { cleanup(cwd) }
})

// v3 夹具（与 verify-evidence-final-consistency 同款；design 立项时即带接口契约维度节——risk-recheck 既有门，与本变更无关）
const { DESIGN_QUESTIONS } = await import('../src/flow-draft.js')
const CONTRACT_Q = DESIGN_QUESTIONS.sections.find((s) => s.key === 'contract').lines[0]
const BASE_DESIGN = () => `---\nauthor: t\n---\n# 设计记录\n## 做法概述\n采用精简协议。\n## 风险自判\n| 维度 | 相关性 | 依据 |\n|---|---|---|\n| 接口契约 | 相关 | 新增导出 |\n| 边界与并发（盲维四问——每问必答，答不了即设计缺口） | 不相关 | 纯文档 |\n| 风险与死路 | 不相关 | 纯文档 |\n| 入口与边界 | 不相关 | 纯文档 |\n## 接口契约\n\n${CONTRACT_Q}\n\n- 新增 \`a\` @work.js\n具体答案：新增导出。\n## 文件变更清单\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 新增 | work.js | 测试 |\n`
function setupV3(change) {
  const cwd = mkdtempSync(join(tmpdir(), 'cehdi-v3-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node -e 0"\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  const run = (args, env) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 240000, env: { ...process.env, SILLYSPEC_WATCHER: '0', ...(env || {}) } })
  const changeDir = join(cwd, '.sillyspec', 'changes', change)
  const start = () => {
    const s = run(['flow', 'start', '--change', change, '--input', INPUT, '--no-review'])
    assert.equal(s.status, 0, s.stdout + s.stderr)
    writeFileSync(join(changeDir, 'design.md'), BASE_DESIGN())
    writeFileSync(join(changeDir, 'requirements.md'), readFileSync(join(changeDir, 'requirements.md'), 'utf8')
      .replace(/FR-0\d: （待填[^\n]*/g, (m) => m.split(':')[0] + ': 不适用：测试面'))
    writeFileSync(join(changeDir, 'tasks.md'), readFileSync(join(changeDir, 'tasks.md'), 'utf8').replace(/- \[ \] task-/g, '- [x] task-'))
    writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
    g(['add', 'work.js']); g(['commit', '-q', '-m', `work (${change} task-01/02)`])
    assert.equal(run(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  }
  return { cwd, g, run, changeDir, start, cleanup: () => cleanup(cwd) }
}

test('FR-04 e2e v3 验证通过后他侧提交 → 重入 ledger(skip) 归档（inputManifestSha 文件面 own 化）', () => {
  const change = '2026-12-30-cehdi-v3'
  const s = setupV3(change)
  try {
    s.start()
    const d1 = s.run(['flow', 'done', '--change', change, '--acceptance', 'skip'], { SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
    assert.notEqual(d1.status, 0, '注入归档移动失败应中断')
    const st1 = readFlowState(s.changeDir)
    assert.equal(st1.substeps?.ledger, 'done', `首轮 ledger 已实测：${d1.stdout}\n${d1.stderr}`)
    const im1 = st1.verify_plan.meta.inputManifestSha
    assert.ok(typeof im1 === 'string' && im1, '证据 meta 带 inputManifestSha')
    // 他侧提交（不含本变更名、不在 design 清单）——旧口径下进入 files 面使 inputManifestSha 漂移
    writeFileSync(join(s.cwd, 'src-foreign.js'), 'export const fx = 1\n')
    s.g(['add', 'src-foreign.js']); s.g(['commit', '-q', '-m', 'feat: other session'])
    const d2 = s.run(['flow', 'done', '--change', change, '--acceptance', 'skip'])
    assert.equal(d2.status, 0, `${d2.stdout}\n${d2.stderr}`)
    assert.doesNotMatch(d2.stdout + d2.stderr, /验证证据已失效|证据已失效/)
    assert.match(d2.stdout, /ledger\(skip\)/, '他侧提交后证据仍有效 → ledger 幂等跳过')
    const archDir = join(s.cwd, '.sillyspec', 'changes', 'archive')
    const archived = readdirSync(archDir)[0]
    assert.ok(existsSync(join(archDir, archived, 'close-receipt.md')))
  } finally { s.cleanup() }
})
