import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { evaluateMicroEscalation, escalateToV3, classifyTestFileEdits } from '../src/flow-micro.js'
import { verifyFlowDrafts, DESIGN_QUESTIONS } from '../src/flow-draft.js'
import { isContractFormatGeneration } from '../src/contract-reconcile.js'
import { isEntryTableGeneration } from '../src/entry-table.js'
import { runtimeStatePath } from '../src/runtime-paths.js'
import { DECLARATION_RE, PERMISSION_RE, MICRO_CONTRACT_RE, MICRO_PERMISSION_RE } from '../src/risk-signals.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

/** Windows 文件句柄延迟（后台子进程/同步器）下 rmSync 可能 EPERM——清理 best-effort。 */
function cleanup(dir) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ } }

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'micro-esc-'))
  const run = (args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' }).toString().trim()
  run(['init', '-q'])
  run(['config', 'user.email', 't@t'])
  run(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node -e 0"\nchecks:\n  smoke:\n    command: "node -e 0"\n    required: true\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  run(['add', '.'])
  run(['commit', '-q', '-m', 'base'])
  return cwd
}

function cli(cwd, args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd, encoding: 'utf8', timeout: 120_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0' },
  })
}

test('evaluateMicroEscalation：上下文行不命中；±行内容信号 / 完整清单路径信号 / 测试文件 / 越界 / patchUnavailable', () => {
  // 上下文行（无 +/-）含 role/policy 等词 → 不命中
  const ctx = ' context role policy permission auth\n+const x = 1\n'
  assert.equal(evaluateMicroEscalation({ patchText: ctx, frozenFiles: ['src/a.js'], scope: [] }).escalate, false)
  // + 增删行命中内容信号（DECLARATION_RE）
  const decl = evaluateMicroEscalation({ patchText: '+export function f() {}\n', frozenFiles: ['src/a.js'], scope: [] })
  assert.ok(decl.escalate)
  assert.ok(decl.reasons.some((r) => r.includes('DECLARATION_RE')))
  // 路径信号扫完整冻结文件清单（即使 diff 内容无 +/- 命中）
  const pathHit = evaluateMicroEscalation({ patchText: '+const x = 1\n', frozenFiles: ['migrations/001.sql'], scope: [] })
  assert.ok(pathHit.reasons.some((r) => r.startsWith('path_signal:')))
  // 测试文件
  assert.ok(evaluateMicroEscalation({ patchText: '+const x = 1\n', frozenFiles: ['test/a.test.mjs'], scope: [] }).reasons.includes('touches_test_files'))
  // 越界声明范围
  const inScope = evaluateMicroEscalation({ patchText: '+const x = 1\n', frozenFiles: ['src/a.js'], scope: ['src/a.js'] })
  assert.equal(inScope.escalate, false)
  const outScope = evaluateMicroEscalation({ patchText: '+const x = 1\n', frozenFiles: ['other/b.js'], scope: ['src/a.js'] })
  assert.ok(outScope.reasons.some((r) => r.startsWith('out_of_scope:')))
  // 范围未声明 = advisory 不升档
  assert.equal(evaluateMicroEscalation({ patchText: '+const x = 1\n', frozenFiles: ['other/b.js'], scope: [] }).escalate, false)
  // patch unavailable → 升档
  assert.ok(evaluateMicroEscalation({ patchUnavailable: true }).reasons.includes('patch_unavailable'))
})

test('escalateToV3：写 escalated_from_micro + 删 mode + 清 spec_approved + ledger 4→3 删 mode + 补 v3 骨架', async () => {
  const specBase = mkdtempSync(join(tmpdir(), 'micro-esc-unit-'))
  try {
    const change = '2026-09-01-micro-u'
    const changeDir = join(specBase, 'changes', change)
    mkdirSync(changeDir, { recursive: true })
    const microAnchor = { title: '标题', input: '输入', criteria: [], scope: [], approach: '', risk: '', checks: [] }
    writeFileSync(join(changeDir, 'flow-state.yaml'), yaml.dump({
      tier: 'thin', legacy_fallback: false, mode: 'micro', micro_anchor: microAnchor,
      spec_approved: true, spec_baseline: { kind: 'micro', tasks_head_sha256: 'a', anchor_sha256: 'b' },
      substeps: { artifacts: 'done', ledger: 'done' }, auto_ticked: true,
    }))
    writeFileSync(join(changeDir, 'tasks.md'), '---\nauthor: t\n---\n\n# 任务清单\n\n- [x] task-01: 做事\n')
    const runtimeRoot = join(specBase, '.runtime')
    const ledgerPath = runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`)
    mkdirSync(dirname(ledgerPath), { recursive: true })
    writeFileSync(ledgerPath, JSON.stringify({ schemaVersion: 4, mode: 'micro', change, anchor: microAnchor }, null, 2))
    const r = await escalateToV3({ changeDir, runtimeRoot, change })
    assert.equal(r.migrated, true)
    const st = yaml.load(readFileSync(join(changeDir, 'flow-state.yaml'), 'utf8'))
    assert.equal('mode' in st, false)
    assert.ok(st.escalated_from_micro)
    assert.equal(st.spec_approved, false)
    assert.equal(st.risk_recheck.status, 'escalated')
    const led = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    assert.equal(led.schemaVersion, 3)
    assert.equal('mode' in led, false)
    for (const f of ['proposal.md', 'requirements.md', 'design.md']) assert.ok(existsSync(join(changeDir, f)), `${f} 应补出`)
    // 无 micro_anchor 内容（approach/risk 为空）→ 普通骨架，不含升档继承注记
    assert.ok(!readFileSync(join(changeDir, 'design.md'), 'utf8').includes('升档继承（micro 做法声明）'), '空 anchor 不回填 approach')
  } finally {
    rmSync(specBase, { recursive: true, force: true })
  }
})

test('escalateToV3：骨架回填 micro_anchor——proposal/requirements/design 含 title/input/criteria/scope/approach/risk，四维节逐字原文在场，verify-drafts 结构通过', async () => {
  const specBase = mkdtempSync(join(tmpdir(), 'micro-esc-backfill-'))
  try {
    const change = '2026-09-01-micro-bf'
    const changeDir = join(specBase, 'changes', change)
    mkdirSync(changeDir, { recursive: true })
    const anchor = {
      title: '变更卡片验证状态着色修正',
      input: '变更卡片验证状态着色修正；动机：验证结果色与状态不一致。\n\n成功标准：\n- 着色与验证状态一致\n- 既有组件测试通过',
      criteria: ['着色与验证状态一致', '既有组件测试通过'],
      scope: ['frontend/src/components/card.tsx', 'frontend/src/__tests__/card.test.tsx'],
      approach: '在 OutcomeBadge 内按 verifyOutcome 映射色调，测试同步断言。',
      risk: '内部辅助函数命名与既有导出冲突。',
      checks: [],
    }
    writeFileSync(join(changeDir, 'flow-state.yaml'), yaml.dump({ tier: 'thin', legacy_fallback: false, mode: 'micro', micro_anchor: anchor, spec_approved: true, substeps: { artifacts: 'done', ledger: 'done' }, auto_ticked: true }))
    const tasksText = '---\nauthor: t\n---\n\n# 任务清单\n\n- [x] task-01: 做事\n'
    writeFileSync(join(changeDir, 'tasks.md'), tasksText)
    const runtimeRoot = join(specBase, '.runtime')
    const ledgerPath = runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`)
    mkdirSync(dirname(ledgerPath), { recursive: true })
    writeFileSync(ledgerPath, JSON.stringify({ schemaVersion: 4, mode: 'micro', change, anchor }, null, 2))
    const r = await escalateToV3({ changeDir, runtimeRoot, change })
    assert.equal(r.migrated, true)
    // proposal：title + 原话动机 + 成功标准
    const proposal = readFileSync(join(changeDir, 'proposal.md'), 'utf8')
    assert.ok(proposal.includes(anchor.title), 'proposal 含 title')
    assert.ok(proposal.includes('验证结果色与状态不一致'), 'proposal 含 input 原话')
    assert.ok(proposal.includes(anchor.criteria[0]) && proposal.includes(anchor.criteria[1]), 'proposal 含成功标准')
    // requirements：FR 标题锚 = criteria 逐字
    const req = readFileSync(join(changeDir, 'requirements.md'), 'utf8')
    assert.ok(req.includes(`### FR-01: ${anchor.criteria[0]}`) && req.includes(`### FR-02: ${anchor.criteria[1]}`), 'requirements FR 标题来自 criteria')
    // design：approach / 风险自判预填 / scope 清单 / 四维节逐字原文 / risk 初稿
    const design = readFileSync(join(changeDir, 'design.md'), 'utf8')
    assert.ok(design.includes(`升档继承（micro 做法声明）：${anchor.approach}`), 'design 做法概述含 approach')
    assert.ok(design.includes('| 风险与死路 | 相关 | micro 风险声明升档继承'), '风险自判表预填风险与死路=相关')
    for (const p of anchor.scope) assert.ok(design.includes(`| 修改 | ${p} | micro scope 声明 |`), `清单含 scope ${p}`)
    for (const s of DESIGN_QUESTIONS.sections.filter((x) => x.key !== 'approach')) {
      assert.ok(design.includes(`## ${s.heading}`), `含维度节 ${s.heading}`)
      for (const q of s.lines) assert.ok(design.includes(`> ${q}`), `含逐字问题原文：${q.slice(0, 24)}…`)
    }
    assert.ok(design.includes(`${anchor.risk}（升档继承自 micro 风险声明`), '风险与死路节含 risk 初稿（普通行=实质作答）')
    // tasks.md 不被覆盖；ledger 首版即回填版 + 补 v3 轨 designQuestions 锚
    assert.equal(readFileSync(join(changeDir, 'tasks.md'), 'utf8'), tasksText, 'tasks.md 原样')
    const led = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    assert.equal(led.schemaVersion, 3)
    assert.deepEqual(led.anchor.designQuestions, DESIGN_QUESTIONS, 'ledger 补 v3 轨 designQuestions（升档后契约对账/入口表门同口径）')
    assert.equal(isContractFormatGeneration(led.anchor), true, '升档后 done 契约对账启用（动词前缀代别判定）')
    assert.equal(isEntryTableGeneration(led.anchor), true, '升档后入口表门启用（第五节代别判定）')
    assert.deepEqual(led.anchor.criteria, anchor.criteria)
    assert.ok(led.files['design.md'].text.includes(anchor.approach), 'ledger 首版即回填版（editRatio 不被污染）')
    // verify-drafts 同判定：design 结构项全过，只剩三行相关性（design）与测试绑定槽（requirements）待 agent 决策
    const v = verifyFlowDrafts({ changeDir, change, runtimeRoot, repair: false })
    assert.equal(v.applicable, true)
    assert.equal(v.schema, 3)
    const designViol = v.violations.filter((s) => s.startsWith('design'))
    const designJoined = designViol.join('\n')
    for (const bad of ['缺少问题原文', '未作答', '缺少相关维度节', '重复受管标题', '块被修改', '块缺失']) assert.ok(!designJoined.includes(bad), `design 结构违规不应出现：${bad}（实际：${designJoined}）`)
    for (const viol of designViol) assert.ok(/相关性未填|依据为空/.test(viol), `design 只允许待 agent 决策的相关性行：${viol}`)
    assert.equal(designViol.length, 1, `design 待填项应合并为一条风险自判 invalid（实际 ${designViol.length}）：${designJoined}`)
    assert.equal((designJoined.match(/相关性未填/g) || []).length, 3, '恰三维度相关性待填')
    assert.equal((designJoined.match(/依据为空/g) || []).length, 3, '恰三维度依据待填')
    for (const viol of v.violations.filter((s) => !s.startsWith('design'))) assert.ok(/测试绑定未作答/.test(viol), `requirements 只允许测试绑定槽待填：${viol}`)
  } finally {
    rmSync(specBase, { recursive: true, force: true })
  }
})

test('升档 e2e：命中信号 → flow done 升档（exit 1）→ 无 mode / escalated_from_micro / ledger 3 / v3 骨架；未重新 approve 入口门拒收', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-09-01-micro-esc'
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', 'ok', '--input', '修复测试流程中的一个小问题示例'])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'a.js'), 'export const a = 1\n')
    execFileSync('git', ['-C', cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `feat: x (${change})`])
    const d = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d.status, 1, `应升档 exit 1：${d.stdout}\n${d.stderr}`)
    assert.match(d.stdout + d.stderr, /自动升档/)
    const changeDir = join(cwd, '.sillyspec', 'changes', change)
    const st = yaml.load(readFileSync(join(changeDir, 'flow-state.yaml'), 'utf8'))
    assert.equal('mode' in st, false)
    assert.ok(st.escalated_from_micro)
    assert.equal(st.spec_approved, false)
    const led = JSON.parse(readFileSync(runtimeStatePath(join(cwd, '.sillyspec', '.runtime'), `draft-ledger-${change}.json`), 'utf8'))
    assert.equal(led.schemaVersion, 3)
    assert.equal('mode' in led, false)
    for (const f of ['proposal.md', 'requirements.md', 'design.md']) assert.ok(existsSync(join(changeDir, f)), `${f} 已补出`)
    // 未重新 approve → 入口门拒收
    const d2 = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d2.status, 1)
    assert.match(d2.stdout + d2.stderr, /spec (断点)?未批准|spec 断点已撤销/)
    // design 未填 → flow approve（v3 verifyThinDocsV3）拒收
    const ap = cli(cwd, ['flow', 'approve', '--change', change, '--user-confirmed'])
    assert.equal(ap.status, 1, `${ap.stdout}\n${ap.stderr}`)
  } finally {
    cleanup(cwd)
  }
})

test('MICRO_CONTRACT_RE / MICRO_PERMISSION_RE：内部 type/function 声明不命中、导出与公开声明命中；DECLARATION_RE / PERMISSION_RE 原样', () => {
  // 上级实证的前端组件内部实现（2026-12-23-micro-card-verify-status-color 真实 patch）不再触发
  for (const s of ['+type VerifyTone = "passed" | "failed" | "skipped";', '+function verifyOutcome(x) {', '+function OutcomeBadge() {', '+const x = 1', '+interface Inner { a: number }', '+def _private():', '+func helper() {']) {
    assert.equal(MICRO_CONTRACT_RE.test(s), false, `内部声明不应命中：${s}`)
  }
  // 原 DECLARATION_RE 对内部 function/type 声明仍命中——risk-recheck（v3 非 micro）口径零变化
  assert.equal(DECLARATION_RE.test('+function verifyOutcome(x) {'), true, '原 DECLARATION_RE 对内部 function 仍命中')
  assert.equal(DECLARATION_RE.test('+type VerifyTone = "passed"'), true, '原 DECLARATION_RE 对内部 type 仍命中')
  for (const s of ['+export function f() {}', '+export default function App() {', '+export const a = 1', '+export type Foo = string', '+export { a, b }', '+module.exports = x', '+exports.foo = bar', '+public class Foo', '+def public_fn():', '+func Exported() {']) {
    assert.equal(MICRO_CONTRACT_RE.test(s), true, `导出/公开声明应命中：${s}`)
  }
  // 权限：裸 auth/role 不命中（用户裁决 D-001@v1）；权限原语命中；原 PERMISSION_RE 对裸 role 仍命中
  for (const s of ['+const role = useRole()', "+const auth = 'x'", '+<div role="button">', '+const userRole = role']) {
    assert.equal(MICRO_PERMISSION_RE.test(s), false, `裸 role/auth 不应命中：${s}`)
  }
  for (const s of ['+permission.can("edit")', '+authorize(user)', '+const acl = []', '+policy.check()', '+grant(x)', '+revoke(x)']) {
    assert.equal(MICRO_PERMISSION_RE.test(s), true, `权限原语应命中：${s}`)
  }
  assert.equal(PERMISSION_RE.test('+const role = useRole()'), true, '原 PERMISSION_RE 常量与行为不变（risk-recheck 消费面）')
})

// ── 2026-12-24-micro-escalation-governance：测试文件策略 + 收窄信号接入 ──
/** git diff 段构造器（-U0 形态）。 */
const segMod = (p, body) => `diff --git a/${p} b/${p}\nindex 1111111..2222222 100644\n--- a/${p}\n+++ b/${p}\n${body}`
const segAdd = (p, body) => `diff --git a/${p} b/${p}\nnew file mode 100644\nindex 0000000..2222222\n--- /dev/null\n+++ b/${p}\n${body}`
const segDel = (p, body) => `diff --git a/${p} b/${p}\ndeleted file mode 100644\nindex 1111111..0000000\n--- a/${p}\n+++ /dev/null\n${body}`
const segRen = (o, n, body) => `diff --git a/${o} b/${n}\nsimilarity index 90%\nrename from ${o}\nrename to ${n}\nindex 1111111..2222222 100644\n--- a/${o}\n+++ b/${n}\n${body}`
const T = 'src/__tests__/card.test.tsx'
const BIZ = 'src/components/card.tsx'

test('classifyTestFileEdits：无弱化的既有断言修改不升档；用例净减 / 断言净减 / skip-only-todo-xfail 标记升档；新增测试文件不升档；删除 / 重命名 / 测试基础设施 / 不可切分保守升档', () => {
  // 无弱化：同步断言值 + 新增一个用例
  const ok = classifyTestFileEdits({ files: [T], patchText: segMod(T, '@@ -10 +10 @@\n-  expect(x).toBe(1)\n+  expect(x).toBe(2)\n@@ -20,0 +21 @@\n+  it("renders new", () => {})\n') })
  assert.equal(ok.escalate, false)
  assert.deepEqual(ok.clearedFiles, [T])
  assert.ok(ok.checkedSignals.includes(`test_edit_checked:${T}`))
  // 用例净减
  const fewerCases = classifyTestFileEdits({ files: [T], patchText: segMod(T, '@@ -20 +19,0 @@\n-  it("old", () => {})\n') })
  assert.equal(fewerCases.escalate, true)
  assert.ok(fewerCases.checkedSignals.some((s) => s.startsWith(`test_file:weakened:${T}:`) && s.includes('cases-net-decrease')))
  // 断言净减（删 2 加 1）
  const fewerAsserts = classifyTestFileEdits({ files: [T], patchText: segMod(T, '@@ -10,2 +10 @@\n-  expect(a).toBe(1)\n-  expect(b).toBe(2)\n+  expect(a).toBe(1)\n') })
  assert.equal(fewerAsserts.escalate, true)
  assert.ok(fewerAsserts.checkedSignals.some((s) => s.includes('asserts-net-decrease')))
  // 标记（+ 行）
  for (const marker of ['+  it.skip("x", () => {})', '+  test.only("x", () => {})', '+  it.todo("x")', '+  it.fails("x", () => {})', '+@pytest.mark.skip(reason="x")', '+def test_y():', '+xit("x", () => {})']) {
    const m = classifyTestFileEdits({ files: [T], patchText: segMod(T, `@@ -20,0 +21 @@\n${marker}\n`) })
    if (marker === '+def test_y():') { assert.equal(m.escalate, false, `新增 python 用例不是弱化：${marker}`); continue }
    assert.equal(m.escalate, true, `弱化标记应升档：${marker}`)
  }
  // 新增测试文件 = 纯增量 → 不单独升档（clearedFiles 含之，其 + 行进白名单不参与内容信号）；删除 / 重命名 → 升档
  const addedTest = classifyTestFileEdits({ files: ['test/new.test.mjs'], patchText: segAdd('test/new.test.mjs', '@@ -0,0 +1 @@\n+test("a", () => {})\n') })
  assert.equal(addedTest.escalate, false, '新增测试文件不单独升档')
  assert.deepEqual(addedTest.clearedFiles, ['test/new.test.mjs'])
  assert.ok(addedTest.checkedSignals.includes('test_file:added:test/new.test.mjs'))
  assert.equal(classifyTestFileEdits({ files: ['test/old.test.mjs'], patchText: segDel('test/old.test.mjs', '@@ -1 +0,0 @@\n-test("a", () => {})\n') }).escalate, true)
  assert.equal(classifyTestFileEdits({ files: ['test/renamed.test.mjs'], patchText: segRen('test/orig.test.mjs', 'test/renamed.test.mjs', '@@ -1 +1 @@\n-test("a", () => {})\n+test("a2", () => {})\n') }).escalate, true)
  // 测试基础设施（测试路径下非用例文件：脚本/夹具/白名单）→ 升档（独立 reason，不用 touches_test_files）
  const infra = classifyTestFileEdits({ files: ['test/check-syntax.mjs'], patchText: segMod('test/check-syntax.mjs', '@@ -1 +1 @@\n+const whitelist = 1\n') })
  assert.equal(infra.escalate, true, '修改测试基础设施应升档')
  assert.ok(infra.checkedSignals.includes('test_infra_changed:test/check-syntax.mjs'))
  assert.equal(infra.findings[0].type, 'test_infra')
  // 断言净减归 user-confirm 并带增删证据样例
  assert.equal(fewerAsserts.findings.find((x) => x.rule === 'test-asserts-decrease').decision, 'user-confirm')
  assert.ok(fewerAsserts.findings.find((x) => x.rule === 'test-asserts-decrease').evidence.some((e) => e.startsWith('- expect(b)')))
  assert.ok(fewerAsserts.findings.find((x) => x.rule === 'test-asserts-decrease').evidence.some((e) => e.startsWith('+ expect(a)')))
  // 不可切分（无 diff --git 头）→ 保守升档
  assert.equal(classifyTestFileEdits({ files: [T], patchText: '+const x = 1\n' }).escalate, true)
  // 段缺失（清单含测试路径但 patch 无该段）→ 保守升档
  assert.equal(classifyTestFileEdits({ files: [T], patchText: segMod('src/other.tsx', '+x\n') }).escalate, true)
  // 无测试文件 → 不升档、零留痕
  const none = classifyTestFileEdits({ files: [BIZ], patchText: segMod(BIZ, '+x\n') })
  assert.equal(none.escalate, false)
  assert.deepEqual(none.checkedSignals, [])
})

test('evaluateMicroEscalation 接入：上级真实形态复刻——同步测试断言 + 组件内新增 type/function 不升档；export 声明仍升档；放行测试文件的行不进内容信号', () => {
  // 2026-12-23-micro-card-verify-status-color 真实 patch 形态：业务文件新增内部 type/function + 测试同步断言
  const biz = segMod(BIZ, '@@ -1,0 +2,3 @@\n+type VerifyTone = "passed" | "failed" | "skipped";\n+function verifyOutcome(x) { return x }\n+function OutcomeBadge() { return null }\n')
  const tst = segMod(T, '@@ -10 +10 @@\n-  expect(tone).toBe("x")\n+  expect(tone).toBe("passed")\n')
  const scope = [BIZ, T]
  const ok = evaluateMicroEscalation({ patchText: biz + tst, frozenFiles: [BIZ, T], scope })
  assert.equal(ok.escalate, false, `真实形态应留在 micro：${JSON.stringify(ok.reasons)}`)
  assert.ok(ok.checkedSignals.includes(`test_edit_checked:${T}`))
  assert.ok(ok.checkedSignals.includes('DECLARATION_RE:micro-narrow'), '内容信号标注 micro 收窄实现')
  // 业务文件出现导出声明 → 仍升档（reason 类别名沿用 DECLARATION_RE，既有消费面/断言按类别名匹配）
  const exp = segMod(BIZ, '@@ -1,0 +2 @@\n+export function verifyOutcome(x) { return x }\n')
  const r2 = evaluateMicroEscalation({ patchText: exp + tst, frozenFiles: [BIZ, T], scope })
  assert.equal(r2.escalate, true)
  assert.ok(r2.reasons.includes('content_signal:DECLARATION_RE'))
  // 放行测试文件的行不进内容信号：断言里出现 permission（权限原语词）不击穿放行；业务文件含裸 role 不升档
  const tstPerm = segMod(T, '@@ -10 +10 @@\n-  expect(permission).toBe(false)\n+  expect(permission).toBe(true)\n')
  const bizRole = segMod(BIZ, '@@ -1,0 +2 @@\n+const role = useRole();\n')
  const r3 = evaluateMicroEscalation({ patchText: bizRole + tstPerm, frozenFiles: [BIZ, T], scope })
  assert.equal(r3.escalate, false, `裸 role 与放行测试行的 permission 词不应升档：${JSON.stringify(r3.reasons)}`)
  // 业务文件出现权限原语 → 升档（类别名 PERMISSION_RE）
  const bizPerm = segMod(BIZ, '@@ -1,0 +2 @@\n+authorize(user);\n')
  assert.ok(evaluateMicroEscalation({ patchText: bizPerm + tst, frozenFiles: [BIZ, T], scope }).reasons.includes('content_signal:PERMISSION_RE'))
  // 不可切分 patch + 测试文件 → 精确 touches_test_files（既有断言口径）
  const r4 = evaluateMicroEscalation({ patchText: '+const x = 1\n', frozenFiles: [T], scope: [] })
  assert.ok(r4.reasons.includes('touches_test_files'))
  // 可切分但测试文件被删除 → 仍是精确 touches_test_files
  const r5 = evaluateMicroEscalation({ patchText: segDel(T, '@@ -1 +0,0 @@\n-test("a", () => {})\n'), frozenFiles: [T], scope })
  assert.ok(r5.reasons.includes('touches_test_files'))
  assert.ok(r5.checkedSignals.some((s) => s.startsWith(`test_file:deleted:${T}`)))
})
