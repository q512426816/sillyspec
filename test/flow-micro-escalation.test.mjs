import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { evaluateMicroEscalation, escalateToV3, classifyTestFileEdits } from '../src/flow-micro.js'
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

test('classifyTestFileEdits：无弱化的既有断言修改不升档；用例净减 / 断言净减 / skip-only-todo-xfail 标记升档；新增 / 删除 / 重命名 / 不可切分保守升档', () => {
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
  // 新增 / 删除 / 重命名测试文件 → 升档
  assert.equal(classifyTestFileEdits({ files: ['test/new.test.mjs'], patchText: segAdd('test/new.test.mjs', '@@ -0,0 +1 @@\n+test("a", () => {})\n') }).escalate, true)
  assert.equal(classifyTestFileEdits({ files: ['test/old.test.mjs'], patchText: segDel('test/old.test.mjs', '@@ -1 +0,0 @@\n-test("a", () => {})\n') }).escalate, true)
  assert.equal(classifyTestFileEdits({ files: ['test/renamed.test.mjs'], patchText: segRen('test/orig.test.mjs', 'test/renamed.test.mjs', '@@ -1 +1 @@\n-test("a", () => {})\n+test("a2", () => {})\n') }).escalate, true)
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
