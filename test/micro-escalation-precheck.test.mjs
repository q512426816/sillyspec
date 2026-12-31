/**
 * micro-escalation-precheck.test.mjs — P0-5 变更 2026-12-30-micro-escalation-precheck-recovery
 * FR-01 前置判定（昂贵实测前、零验证执行）/ FR-02 同函数最终复核与八项汇总 / FR-03 规则精度校准。
 *
 * 计时与执行次数证据：check.cjs 每次执行 append 一行 `.sillyspec/hits.txt`（gitignore 内，不进 dirty 面）；
 * `flow done` 计时墙钟；命中前置升档时断言 hits=0、ledger 未 done、无 change.patch（昂贵实测与冻结未发生）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { evaluateMicroEscalation, classifyTestFileEdits, isTestInfraPath, formatMicroEscalationSummary } from '../src/flow-micro.js'
import { buildMicroCheapFace, hashMicroFace } from '../src/micro-risk-face.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const cleanup = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* best-effort */ } }

const CHECK_CJS = [
  "const fs=require('node:fs');const cp=require('node:child_process');",
  "fs.appendFileSync('.sillyspec/hits.txt','hit\\n');",
  "const inj=process.env.P05_INJECT||'';",
  "if(inj==='dirty-weak'){fs.writeFileSync('test/demo.test.mjs',fs.readFileSync('test/demo.test.mjs','utf8')+\"\\ntest.skip('inj', () => {})\\n\");}",
  "if(inj==='weak-test'){fs.writeFileSync('test/demo.test.mjs',fs.readFileSync('test/demo.test.mjs','utf8')+\"\\ntest.skip('inj', () => {})\\n\");cp.execFileSync('git',['add','--','test/demo.test.mjs']);cp.execFileSync('git',['commit','-q','-m','inject weak test ('+process.env.P05_CHANGE+')']);}",
  "if(inj==='code-change'){fs.writeFileSync('src/a.js',fs.readFileSync('src/a.js','utf8')+'// injected\\n');cp.execFileSync('git',['add','--','src/a.js']);cp.execFileSync('git',['commit','-q','-m','inject code ('+process.env.P05_CHANGE+')']);}",
  "process.exit(0);",
].join('\n') + '\n'

const LOCAL_YAML = [
  'project:', '  type: generic', 'test_strategy: skip', 'flow:', '  mode: thin',
  'checks:', '  build:', '    command: "node check.cjs"', '    required: true', '',
].join('\n')

function makeRepo(tag) {
  const cwd = mkdtempSync(join(tmpdir(), `p05-pre-${tag}-`))
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
  git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't')
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/*\n!.sillyspec/local.yaml\n')
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), LOCAL_YAML)
  writeFileSync(join(cwd, 'check.cjs'), CHECK_CJS)
  mkdirSync(join(cwd, 'src'), { recursive: true }); mkdirSync(join(cwd, 'test'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 0\n')
  writeFileSync(join(cwd, 'src', 'b.js'), 'const b = 0\n')
  writeFileSync(join(cwd, 'test', 'demo.test.mjs'), "test('demo', () => {\n  expect(1).toBe(1)\n})\n")
  git('add', '-A'); git('commit', '-q', '-m', 'base')
  return { cwd, git }
}
function cli(cwd, args, env = {}) {
  const t0 = Date.now()
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 180_000, env: { ...process.env, SILLYSPEC_WATCHER: '0', ...env } })
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', wallMs: Date.now() - t0 }
}
const hits = (cwd) => { try { return readFileSync(join(cwd, '.sillyspec', 'hits.txt'), 'utf8').split('\n').filter((l) => l === 'hit').length } catch { return 0 } }
const state = (cwd, change) => {
  const arch = join(cwd, '.sillyspec', 'changes', 'archive', change)
  const active = join(cwd, '.sillyspec', 'changes', change)
  const dir = existsSync(join(arch, 'flow-state.yaml')) ? arch : active
  const raw = existsSync(join(dir, 'flow-state.yaml')) ? readFileSync(join(dir, 'flow-state.yaml'), 'utf8') : ''
  return { dir, archived: existsSync(arch), st: raw ? (yaml.load(raw) || {}) : {}, raw }
}
function startMicro(cwd, change, scope, extra = []) {
  const args = ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro（e2e fixture）', '--input', 'P0-5 前置判定夹具验证\n\n成功标准：\n- 验证脚本通过', ...extra]
  if (scope && scope.length) args.push('--scope', scope.join(','))
  const s = cli(cwd, args)
  assert.equal(s.status, 0, `flow start 失败：${s.stdout}\n${s.stderr}`)
}
function commitFiles(cwd, git, change, files, subject = 'fix: demo') {
  for (const [f, c] of Object.entries(files)) { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), c, 'utf8') }
  git('add', '--', ...Object.keys(files))
  git('commit', '-q', '-m', `${subject} (${change})`)
}

const segMod = (p, body) => `diff --git a/${p} b/${p}\nindex 1111111..2222222 100644\n--- a/${p}\n+++ b/${p}\n${body}`
const segAdd = (p, body) => `diff --git a/${p} b/${p}\nnew file mode 100644\nindex 0000000..2222222\n--- /dev/null\n+++ b/${p}\n${body}`
const segDel = (p, body) => `diff --git a/${p} b/${p}\ndeleted file mode 100644\nindex 1111111..0000000\n--- a/${p}\n+++ /dev/null\n${body}`
const T = 'test/demo.test.mjs'

test('FR-01 前置升档：风险在 ledger 与 patch 冻结前命中且零验证执行', () => {
  const { cwd, git } = makeRepo('pre')
  const change = '2026-12-30-p05-pre'
  try {
    startMicro(cwd, change, ['src/a.js', T])
    // 交付：业务小改 + 测试文件新增 skip 标记（客观弱化标记 → 自动升档）
    commitFiles(cwd, git, change, {
      'src/a.js': 'const a = 1\n',
      [T]: "test('demo', () => {\n  expect(1).toBe(1)\n})\ntest.skip('w', () => {})\n",
    })
    const r = cli(cwd, ['flow', 'done', '--change', change])
    assert.notEqual(r.status, 0, '应升档 exit 1')
    assert.equal(hits(cwd), 0, '前置升档必须零验证执行（hits=0）')
    const s = state(cwd, change)
    assert.equal(s.archived, false, '不归档')
    assert.equal(s.st.mode, undefined, 'mode 已删')
    assert.ok(s.st.escalated_from_micro, 'escalated_from_micro 在场')
    assert.equal(s.st.escalation.stage, 'precheck', '升档阶段=precheck（实测前）')
    assert.ok(s.st.escalation.reasons.includes('touches_test_files'), `reasons 含 touches_test_files：${JSON.stringify(s.st.escalation.reasons)}`)
    assert.ok(!existsSync(join(s.dir, 'change.patch')), '前置升档不执行 patch 冻结（无 change.patch）')
    assert.notEqual(s.st.substeps?.ledger, 'done', 'ledger 未执行')
    const out = r.stdout + r.stderr
    for (const anchor of ['风险类型', '规则', '证据', '拟升档位', '新增工作量', '可复用证据', '需要决定', '恢复路径', 'verify-drafts', '--user-confirmed', '--acceptance']) {
      assert.ok(out.includes(anchor), `升档汇总应含要素「${anchor}」：${out.slice(-600)}`)
    }
    console.log(`[P0-5 前置升档度量] hits=${hits(cwd)} wallMs=${r.wallMs} change.patch=${existsSync(join(s.dir, 'change.patch'))}`)
  } finally { cleanup(cwd) }
})

test('FR-01 正常低风险 micro 不增调用且照常归档', () => {
  const { cwd, git } = makeRepo('ok')
  const change = '2026-12-30-p05-ok'
  try {
    // 协议调用恰 2 次：start + done（无额外新旧命令）
    let calls = 0
    const run = (args) => { calls++; return cli(cwd, args) }
    const s = run(['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro（e2e fixture）', '--input', 'P0-5 正常低风险夹具\n\n成功标准：\n- 验证脚本通过', '--scope', 'src/a.js'])
    assert.equal(s.status, 0, `${s.stdout}\n${s.stderr}`)
    commitFiles(cwd, git, change, { 'src/a.js': 'const a = 1\n' })
    const d = run(['flow', 'done', '--change', change])
    assert.equal(d.status, 0, `正常 micro 应归档：${d.stdout}\n${d.stderr}`)
    assert.equal(calls, 2, '正常低风险 micro 仍为 2 次协议调用')
    assert.equal(hits(cwd), 1, '验证执行恰 1 次')
    const sAfter = state(cwd, change)
    assert.equal(sAfter.archived, true, '归档成功')
    assert.equal(sAfter.st.mode, 'micro', '保持 micro')
    assert.ok(sAfter.st.micro_precheck && sAfter.st.micro_precheck.decision === 'pass', '前置判定通过并留痕指纹')
    assert.ok(typeof sAfter.st.micro_precheck.fingerprint === 'string', 'micro_precheck 指纹在场')
    console.log(`[P0-5 正常 micro 度量] hits=${hits(cwd)} wallMs=${d.wallMs} calls=${calls}`)
  } finally { cleanup(cwd) }
})

test('FR-01 前置判定与最终复核同函数同口径（廉价面输入形状一致）', () => {
  const { cwd, git } = makeRepo('face')
  const change = '2026-12-30-p05-face'
  try {
    startMicro(cwd, change, ['src/a.js'])
    commitFiles(cwd, git, change, { 'src/a.js': 'const a = 2\n' })
    const baseline = git('rev-parse', 'HEAD~1')
    const face = buildMicroCheapFace({ cwd, baseline, ownership: null, freeze: { files: ['src/a.js'], dirtyAdded: [], dirtyWarned: [] }, freezeDirty: false })
    assert.deepEqual(face.files, ['src/a.js'])
    assert.match(face.diffText, /diff --git a\/src\/a\.js b\/src\/a\.js/)
    assert.match(face.diffText, /\+const a = 2/)
    assert.equal(face.fingerprint, hashMicroFace({ files: face.files, diffText: face.diffText }), '指纹稳定同源')
    // 同一输入喂给同一个评估函数：前置与最终判据一致
    const evCheap = evaluateMicroEscalation({ patchText: face.diffText, frozenFiles: face.files, scope: ['src/a.js'], patchUnavailable: face.patchUnavailable })
    const evFinal = evaluateMicroEscalation({ patchText: face.diffText, frozenFiles: face.files, scope: ['src/a.js'], patchUnavailable: false })
    assert.deepEqual(evCheap.reasons, evFinal.reasons)
    assert.equal(evCheap.escalate, false)
  } finally { cleanup(cwd) }
})

test('FR-02 最终冻结面变化重新核验', () => {
  const { cwd, git } = makeRepo('final')
  const change = '2026-12-30-p05-final'
  try {
    startMicro(cwd, change, ['src/a.js', T])
    // 首次交付：同步更新断言（无净减无标记）→ 前置通过
    commitFiles(cwd, git, change, {
      'src/a.js': 'const a = 1\n',
      [T]: "test('demo', () => {\n  expect(1).toBe(2)\n})\n",
    })
    // 验证执行期内注入风险（未提交工作树弱化：追加 skip 标记；--freeze-dirty 并入冻结面）→ 实测后冻结面命中 → 最终复核升档
    const d = cli(cwd, ['flow', 'done', '--change', change, '--freeze-dirty'], { P05_INJECT: 'dirty-weak' })
    assert.notEqual(d.status, 0, '最终复核应升档')
    assert.equal(hits(cwd), 1, 'ledger 执行过 1 次（风险在验证期间首次出现）')
    const s = state(cwd, change)
    assert.ok(s.st.escalated_from_micro, `最终冻结复核应升档（exit=${d.status}）：${(d.stdout + d.stderr).slice(-1600)}`)
    assert.equal(s.st.escalation.stage, 'final', '最终冻结复核阶段升档')
    assert.ok(s.st.micro_precheck?.face_changed === true, 'micro_precheck.face_changed 留痕（交付面变化重新核验）')
    assert.equal(s.st.substeps?.ledger, 'done', '已执行验证证据保留')
    assert.ok(Array.isArray(s.st.verify_plan?.items) && s.st.verify_plan.items.length > 0, 'verify_plan 保留')
    assert.match(d.stdout + d.stderr, /前置风险快照与最终冻结面不同|重新核验/)
    console.log(`[P0-5 验证期风险度量] hits=${hits(cwd)} wallMs=${d.wallMs} stage=${s.st.escalation.stage}`)
  } finally { cleanup(cwd) }
})

test('FR-02 升档汇总含八项要素', () => {
  const ev = {
    escalate: true,
    reasons: ['touches_test_files', 'content_signal:DECLARATION_RE'],
    findings: [
      { rule: 'test-asserts-decrease', type: 'test_weakening', decision: 'user-confirm', files: ['test/verify-retire-template-cards.test.mjs'], evidence: ['断言行 3 → 1（净减 2）', '- assert.match(row, /verify 已退役/)', '+ assert.doesNotMatch(row, /verify/)'], reason: '断言净减：需用户对照证据判断' },
      { rule: 'content-signal:DECLARATION_RE', type: 'public_contract', decision: 'auto', files: ['src/x.js'], evidence: ['src/x.js: export function f() {}'], reason: '公共导出改动' },
    ],
  }
  const lines = formatMicroEscalationSummary({ change: '2026-12-30-demo', stage: 'precheck', ev, anchor: { criteria: ['标准一', '标准二'], scope: ['src/x.js', 'test/a.test.mjs'] }, verifyPlan: { items: [{ status: 'executed', exitCode: 0 }, { status: 'executed', exitCode: 0 }] }, gaps: { design: 1, bindings: 2 } })
  const text = lines.join('\n')
  for (const must of [
    '风险类型', '规则判定', 'test/verify-retire-template-cards.test.mjs', '证据：', '断言行 3 → 1',
    '拟升档位', '升档后新增工作量', '可复用证据', '已有验证证据 2 项', '用户需要决定的事项', '需用户判断',
    'verify-drafts', 'flow approve --change 2026-12-30-demo --user-confirmed', 'flow done --change 2026-12-30-demo --acceptance <self|agent|skip>',
    'flow reject --change 2026-12-30-demo --reason',
  ]) assert.ok(text.includes(must), `汇总缺「${must}」：\n${text}`)
})

test('FR-03 规则精度：断言修改不误升档、断言净减带证据升档、测试基础设施与 lint 豁免升档', () => {
  // 1) 同步改断言（数量不减、无 skip 标记）→ 不升档
  const sync = evaluateMicroEscalation({
    patchText: segMod(T, '@@ -10 +10 @@\n-  expect(x).toBe(1)\n+  expect(x).toBe(2)\n'),
    frozenFiles: [T], scope: [T],
  })
  assert.equal(sync.escalate, false)
  // 2) 真实案例形态：删 2 条断言加 1 条更严格断言（数量净减）→ 升档但归 user-confirm，证据给全
  const realCase = evaluateMicroEscalation({
    patchText: segMod(T, '@@ -10,2 +10 @@\n-  assert.match(row, /verify 已退役/)\n-  assert.doesNotMatch(row, /→ verify →/)\n+  assert.doesNotMatch(row, /verify/)\n'),
    frozenFiles: [T], scope: [T],
  })
  assert.equal(realCase.escalate, true)
  assert.ok(realCase.reasons.includes('touches_test_files'))
  const fAssert = realCase.findings.find((f) => f.rule === 'test-asserts-decrease')
  assert.ok(fAssert && fAssert.decision === 'user-confirm', '断言净减 → user-confirm（不自动认定为恶意弱化）')
  assert.ok(fAssert.evidence.some((e) => e.includes('verify 已退役')) && fAssert.evidence.some((e) => e.includes('assert.doesNotMatch(row, /verify/)')), '证据含删/加样例行')
  // 3) 内部实现/内部类型不误升档
  const inner = evaluateMicroEscalation({
    patchText: segMod('src/a.js', '@@ -1,0 +2,2 @@\n+function helper(x) { return x }\n+type Inner = { a: number }\n'),
    frozenFiles: ['src/a.js'], scope: ['src/a.js'],
  })
  assert.equal(inner.escalate, false, '内部辅助函数/类型不升档')
  // 4) 公共契约改动 → content_signal:DECLARATION_RE
  const pub = evaluateMicroEscalation({ patchText: segMod('src/a.js', '@@ -1,0 +2 @@\n+export function api() {}\n'), frozenFiles: ['src/a.js'], scope: ['src/a.js'] })
  assert.ok(pub.reasons.includes('content_signal:DECLARATION_RE'))
  // 5) 测试基础设施（测试路径非用例文件）→ test_infra_changed
  assert.equal(isTestInfraPath('test/check-syntax.mjs'), true)
  assert.equal(isTestInfraPath(T), false)
  const infra = evaluateMicroEscalation({ patchText: segMod('test/check-syntax.mjs', '@@ -1 +1 @@\n+const w = 1\n'), frozenFiles: ['test/check-syntax.mjs'], scope: ['test/check-syntax.mjs'] })
  assert.ok(infra.reasons.some((r) => r.startsWith('test_infra_changed:')))
  assert.equal(infra.findings.find((f) => f.type === 'test_infra')?.decision, 'auto')
  // 6) lint 豁免：+ 行新增 eslint-disable → lint_exemption_added；lint 配置改动 → lint_config_changed
  const lintAdd = evaluateMicroEscalation({ patchText: segMod('src/a.js', '@@ -1,0 +2 @@\n+/* eslint-disable no-eval */\n'), frozenFiles: ['src/a.js'], scope: ['src/a.js'] })
  assert.ok(lintAdd.reasons.includes('lint_exemption_added'))
  const lintCfg = evaluateMicroEscalation({ patchText: segMod('eslint.config.mjs', '@@ -1 +1 @@\n+export default []\n'), frozenFiles: ['eslint.config.mjs'], scope: ['eslint.config.mjs'] })
  assert.ok(lintCfg.reasons.includes('lint_config_changed:eslint.config.mjs'))
  // 7) skip/only/todo/xfail、删除/重命名、新增测试文件
  assert.ok(evaluateMicroEscalation({ patchText: segMod(T, '@@ -1,0 +2 @@\n+  it.only("x", () => {})\n'), frozenFiles: [T], scope: [T] }).reasons.includes('touches_test_files'))
  assert.ok(classifyTestFileEdits({ files: ['test/old.test.mjs'], patchText: segDel('test/old.test.mjs', '@@ -1 +0,0 @@\n-test("a", () => {})\n') }).escalate)
  assert.ok(classifyTestFileEdits({ files: ['test/r.test.mjs'], patchText: `diff --git a/test/o.test.mjs b/test/r.test.mjs\nrename from test/o.test.mjs\nrename to test/r.test.mjs\n@@ -1 +1 @@\n-test("a", () => {})\n+test("a2", () => {})\n` }).escalate)
  assert.equal(classifyTestFileEdits({ files: ['test/new.test.mjs'], patchText: segAdd('test/new.test.mjs', '@@ -0,0 +1 @@\n+test("a", () => {})\n') }).escalate, false)
  // 8) 越界与他会话文件混入
  const oos = evaluateMicroEscalation({ patchText: segMod('src/b.js', '@@ -1 +1 @@\n+const b = 1\n'), frozenFiles: ['src/b.js'], scope: ['src/a.js'] })
  assert.ok(oos.reasons.some((r) => r.startsWith('out_of_scope:')))
  const foreign = evaluateMicroEscalation({ patchText: segMod('src/a.js', '@@ -1 +1 @@\n+const a = 1\n'), frozenFiles: ['src/a.js'], scope: ['src/a.js'], foreignFiles: ['src/a.js'] })
  assert.ok(foreign.reasons.some((r) => r.startsWith('foreign_session_files:')))
})
