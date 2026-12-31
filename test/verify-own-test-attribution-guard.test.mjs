/**
 * verify-own-test-attribution-guard.test.mjs — P0-16（2026-12-31-verify-own-test-attribution-guard）
 *
 * 用户复现（两个独立临时仓，HEAD 26908358）：本变更新增的验收测试失败被判「B 基线存量」放行 →
 * 错实现拿 PASS 归档回执（micro）/ MASTER 子包 delivered。根因：基线-only 对照把 base..HEAD 中本变更
 * own 提交触及的测试文件当作他侧测试拷入基线快照 → own 验收测试在基线同名失败 → added=0 → B。
 *
 * 四象限：①micro 原错→仍错→新增验收测试 ⇒ A 阻断不归档；②原对→改坏 ⇒ A（零回归）；
 *         ③非 own 面真实基线存量红 ⇒ 仍 B 放行；④他侧引入（revert-own 覆盖）⇒ 仍 C（不弱化）。
 * 单元面：kind=test 汇总噪声过滤 + located 文件定位（签名格式不变）；classifyVerifyFailure ownTestFiles 守卫；
 *         baseline-only 对照排除 own 面、他侧测试仍补入、own 闭包补入回传 ownContamination；显式项编排透传。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractFailureSignatures, classifyVerifyFailure } from '../src/run/verify-attribution.js'
import { createVerificationInput } from '../src/run/verify-input.js'
import { attributeExplicitVerifyFailure } from '../src/run/explicit-attribution.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

function cleanup(dir) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ } }

// ───────────── FR-04：签名提取（噪声过滤 + located 文件定位） ─────────────

test('FR-04 kind=test：汇总噪声行过滤 + located 文件定位（spec/TAP/裸文件行/jest/pytest），签名格式不变', () => {
  // node ≥22 spec reporter 失败汇总（Windows 反斜杠路径按实际形态）；同名用例跨两文件
  const specOut = [
    '✖ multiply 2 3 (0.5ms)', // 执行期失败行（无文件上下文）
    'ℹ tests 3', 'ℹ suites 0', 'ℹ pass 2', 'ℹ fail 1', 'ℹ cancelled 0', 'ℹ skipped 0', 'ℹ todo 0', 'ℹ duration_ms 86.3',
    '✖ failing tests:', '',
    'test at test\\multiply.test.mjs:5:1',
    '✖ multiply 2 3 (0.5ms)', '',
    'test at test/other.test.mjs:3:1',
    '✖ other case (0.3ms)', '',
    'ℹ passing tests:', // 既有噪声形态（部分 reporter）
  ].join('\n')
  const r = extractFailureSignatures({ kind: 'test', output: specOut, exitCode: 1 })
  assert.deepEqual(r.signatures, ['test:multiply 2 3', 'test:other case'], '签名本体格式不变、噪声行不入签名')
  assert.ok(!r.signatures.some((s) => /failing tests|passing tests|^test:\d+$|duration_ms/.test(s)), '汇总噪声签名必须消失')
  const byFile = Object.fromEntries(r.located.filter((l) => l.file).map((l) => [l.file, l.signature]))
  assert.deepEqual(byFile, { 'test/multiply.test.mjs': 'test:multiply 2 3', 'test/other.test.mjs': 'test:other case' }, 'located 以仓相对 POSIX 路径定位到文件')
  assert.ok(r.located.some((l) => l.file === null), '执行期无上下文行 located file=null（不猜文件）')

  // TAP：顶层 Subtest 为文件、嵌套 Subtest 为用例（不得把用例名当文件）
  const tapOut = ['TAP version 13', '# Subtest: test/multiply.test.mjs', '    # Subtest: multiply', '    not ok 1 - multiply (0.5ms)', '        ---', '        duration_ms: 0.5', '        ...', '# tests 1', '# pass 0', '# fail 1'].join('\n')
  const r2 = extractFailureSignatures({ kind: 'test', output: tapOut, exitCode: 1 })
  assert.deepEqual(r2.signatures, ['test:multiply'])
  assert.deepEqual(r2.located, [{ signature: 'test:multiply', file: 'test/multiply.test.mjs' }])

  // 旧 spec 形态：裸文件行 `test/x.test.mjs:` + 缩进 ✖
  const r3 = extractFailureSignatures({ kind: 'test', output: '✖ failing tests:\n\ntest/multiply.test.mjs:\n  ✖ multiply 2 3 (1.2ms)\n', exitCode: 1 })
  assert.deepEqual(r3.signatures, ['test:multiply 2 3'])
  assert.deepEqual(r3.located, [{ signature: 'test:multiply 2 3', file: 'test/multiply.test.mjs' }])

  // jest：`FAIL <file>` 文件头 + `✕ <case>` 用例行
  const r4 = extractFailureSignatures({ kind: 'test', output: 'FAIL test/multiply.test.js\n  ✕ multiply 2 3 (2 ms)\n', exitCode: 1 })
  assert.deepEqual(r4.signatures, ['test:multiply 2 3'])
  assert.deepEqual(r4.located, [{ signature: 'test:multiply 2 3', file: 'test/multiply.test.js' }])

  // pytest：签名自带文件路径；located file 取 `::` 前路径
  const r5 = extractFailureSignatures({ kind: 'test', output: 'FAILED test/test_multiply.py::test_multiply - AssertionError: assert 7 == 6\n', exitCode: 1 })
  assert.deepEqual(r5.signatures, ['test:test/test_multiply.py::test_multiply'])
  assert.deepEqual(r5.located, [{ signature: 'test:test/test_multiply.py::test_multiply', file: 'test/test_multiply.py' }])

  // 绝对路径（快照根 / 盘符）剥根归一——基线对照在快照根跑、subject 在主仓跑，两侧才可比
  const snap = process.platform === 'win32' ? 'C:\\snap-xyz' : '/tmp/snap-xyz'
  const absLine = process.platform === 'win32' ? 'test at C:\\snap-xyz\\test\\multiply.test.mjs:5:1' : 'test at /tmp/snap-xyz/test/multiply.test.mjs:5:1'
  const r6 = extractFailureSignatures({ kind: 'test', output: `✖ failing tests:\n\n${absLine}\n✖ multiply 2 3\n`, exitCode: 1, cwd: snap })
  assert.deepEqual(r6.located, [{ signature: 'test:multiply 2 3', file: 'test/multiply.test.mjs' }])

  // 契约：exitCode 0 → 空且 located 为空数组；无上下文 → file=null；lint/generic 不带 located
  assert.deepEqual(extractFailureSignatures({ kind: 'test', output: 'whatever', exitCode: 0 }), { signatures: [], parseable: true, located: [] })
  assert.deepEqual(extractFailureSignatures({ kind: 'test', output: 'not ok 1 - lonely case\n', exitCode: 1 }).located, [{ signature: 'test:lonely case', file: null }])
  assert.equal('located' in extractFailureSignatures({ kind: 'lint', output: 'src/a.js:1: error x', exitCode: 1 }), false, 'lint 签名契约不变')
  assert.equal('located' in extractFailureSignatures({ kind: 'generic', output: 'boom', exitCode: 1 }), false, 'generic 签名契约不变')
})

// ───────────── FR-01/FR-03：归属守卫（纯函数） ─────────────

test('FR-01/FR-03 classifyVerifyFailure：own 面测试签名强制 A（无视基线同名/revert-own）；非 own 存量仍 B；他侧 C 不弱化；D/E 优先；旧调用零变化', () => {
  const own = ['test/multiply.test.mjs']
  const subj = (sigs, located) => ({ status: 'failed', signatures: sigs, parseable: true, ...(located ? { located } : {}) })
  const sameBase = { status: 'failed', signatures: ['test:multiply'], parseable: true }
  const ownLocated = [{ signature: 'test:multiply', file: 'test/multiply.test.mjs' }]

  // ① 核心复现：基线同名失败（added=0，原判 B）但 subject 失败定位到 own 面测试 → A 阻断
  const a1 = classifyVerifyFailure({ isolated: subj(['test:multiply'], ownLocated), baseline: sameBase, ownTestFiles: own })
  assert.equal(a1.verdict, 'A'); assert.equal(a1.allowed, false)
  assert.match(a1.reason, /交付面/)
  assert.deepEqual(a1.ownFaceSignatures, ['test:multiply'])
  // ② 同输入不传 ownTestFiles（旧调用 / 非 test 签名）→ 既有 B（零行为变化）
  const b0 = classifyVerifyFailure({ isolated: subj(['test:multiply'], ownLocated), baseline: sameBase })
  assert.equal(b0.verdict, 'B'); assert.equal(b0.allowed, true)
  // ③ 失败定位到非 own 测试（他侧测试）、基线同名 → 仍 B（真实存量不拦本变更）
  const b1 = classifyVerifyFailure({
    isolated: subj(['test:legacy'], [{ signature: 'test:legacy', file: 'test/legacy.test.mjs' }]),
    baseline: { status: 'failed', signatures: ['test:legacy'], parseable: true }, ownTestFiles: own,
  })
  assert.equal(b1.verdict, 'B'); assert.equal(b1.allowed, true)
  // ④ 主仓回退：基线无该签名 + revert-own 覆盖（原可判 C）但 subject 失败定位到 own 面测试 → 不得 C，改判 A
  const c1 = classifyVerifyFailure({
    main: subj(['test:multiply'], ownLocated), baseline: { status: 'failed', signatures: ['test:legacy'], parseable: true },
    revertOwn: { status: 'failed', signatures: ['test:multiply'], parseable: true }, ownTestFiles: own,
  })
  assert.equal(c1.verdict, 'A'); assert.equal(c1.allowed, false)
  // ⑤ 他侧引入（lint 可定位签名 + revert-own 覆盖，无 own 测试签名）→ 仍 C 放行
  const c2 = classifyVerifyFailure({
    main: { status: 'failed', signatures: ['src/for.js :: err'], parseable: true },
    baseline: { status: 'failed', signatures: ['test:legacy'], parseable: true },
    revertOwn: { status: 'failed', signatures: ['src/for.js :: err'], parseable: true }, ownTestFiles: own,
  })
  assert.equal(c2.verdict, 'C'); assert.equal(c2.allowed, true)
  // ⑥ D/E 优先于守卫（环境/漂移证据整体不可信）
  assert.equal(classifyVerifyFailure({ env: { failed: true, reasons: ['依赖缺失'] }, isolated: subj(['test:multiply'], ownLocated), baseline: sameBase, ownTestFiles: own }).verdict, 'D')
  assert.equal(classifyVerifyFailure({ drift: { drifted: true, changed: ['x'] }, isolated: subj(['test:multiply'], ownLocated), baseline: sameBase, ownTestFiles: own }).verdict, 'E')
  // ⑦ 基线对照混入 own 测试文件且 subject 签名不可定位（无 located）→ 存量结论不可信 → F 阻断（禁伪绿）
  const f1 = classifyVerifyFailure({ isolated: subj(['test:multiply']), baseline: sameBase, ownTestFiles: own, baselineOwnFiles: ['test/multiply.test.mjs'] })
  assert.equal(f1.verdict, 'F'); assert.equal(f1.allowed, false)
  assert.match(f1.reason, /own/)
  // ⑧ 基线混入的是 own src（他侧测试 import own 新增模块的合法闭包）且 subject 失败定位到他侧测试 → 不触发 F，仍 B
  const b2 = classifyVerifyFailure({
    isolated: subj(['test:legacy'], [{ signature: 'test:legacy', file: 'test/legacy.test.mjs' }]),
    baseline: { status: 'failed', signatures: ['test:legacy'], parseable: true }, ownTestFiles: own, baselineOwnFiles: ['src/newmod.js'],
  })
  assert.equal(b2.verdict, 'B')
  // ⑨ 基线对照快照构建 D / 漂移 E / 无 located 的 passed 均不受影响
  assert.equal(classifyVerifyFailure({ isolated: { status: 'passed', signatures: [], parseable: true }, ownTestFiles: own }).verdict, 'passed')
  // ⑨ 签名在 located 中标为 own 但路径大小写不同（Windows）→ 仍按 own 判 A
  const a2 = classifyVerifyFailure({ isolated: subj(['test:multiply'], [{ signature: 'test:multiply', file: 'Test/Multiply.Test.mjs' }]), baseline: sameBase, ownTestFiles: own })
  assert.equal(a2.verdict, 'A')
  // ⑩ 基线-only 对照排除 own 面后零测试面 → skipped ≡ 基线零失败 ≡ passed：subject 失败判 A（不得落 F「状态不可用」）；evidence 留痕
  const a3 = classifyVerifyFailure({ isolated: subj(['test:multiply'], ownLocated), baseline: { status: 'skipped', signatures: [], parseable: false }, ownTestFiles: own })
  assert.equal(a3.verdict, 'A'); assert.equal(a3.allowed, false); assert.equal(a3.evidence.baselineSkippedAsPassed, true)
  const a3m = classifyVerifyFailure({ main: subj(['test:multiply'], ownLocated), baseline: { status: 'skipped', signatures: [], parseable: false }, revertOwn: { status: 'passed', signatures: [], parseable: true }, ownTestFiles: own })
  assert.equal(a3m.verdict, 'A', '主仓回退分支同口径')
  // ⑪ 基线 skipped 但 subject 失败签名不可定位且 own 面无测试 → 仍 A（基线零失败 → 全部失败皆本变更引入）
  assert.equal(classifyVerifyFailure({ isolated: subj(['test:x']), baseline: { status: 'skipped', signatures: [], parseable: false } }).verdict, 'A')
})

// ───────────── FR-05：基线-only 对照排除 own 面（真实临时仓） ─────────────

test('FR-05 baseline-only 对照：own 提交触及的测试不拷入、own 修改的既有测试保持 base 版、他侧测试仍补入、own 闭包补入回传 ownContamination', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'p0-16-vi-'))
  const change = '2026-12-31-vi-fixture'
  const git = (...a) => execFileSync('git', ['-C', cwd, ...a], { stdio: 'pipe' }).toString().trim()
  try {
    git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't')
    mkdirSync(join(cwd, 'src'), { recursive: true }); mkdirSync(join(cwd, 'test'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'lib.js'), 'export const v = 1\n')
    writeFileSync(join(cwd, 'test', 'base.test.mjs'), "import test from 'node:test'\ntest('base', () => {})\n")
    writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n')
    git('add', '--', 'src/lib.js', 'test/base.test.mjs', '.gitignore'); git('commit', '-q', '-m', 'base')
    const baseline = git('rev-parse', 'HEAD')
    // 他侧提交（消息不含变更名）：新增 src/foreign.js + test/foreign.test.mjs
    writeFileSync(join(cwd, 'src', 'foreign.js'), 'export const f = 1\n')
    writeFileSync(join(cwd, 'test', 'foreign.test.mjs'), "import test from 'node:test'\nimport { f } from '../src/foreign.js'\ntest('foreign', () => {})\n")
    git('add', '--', 'src/foreign.js', 'test/foreign.test.mjs'); git('commit', '-q', '-m', 'feat: foreign side')
    // own 提交（消息含变更名）：新增 src/own.js + test/own.test.mjs；再修改既有测试 test/base.test.mjs
    writeFileSync(join(cwd, 'src', 'own.js'), 'export const o = 1\n')
    writeFileSync(join(cwd, 'test', 'own.test.mjs'), "import test from 'node:test'\nimport { o } from '../src/own.js'\ntest('own', () => {})\n")
    git('add', '--', 'src/own.js', 'test/own.test.mjs'); git('commit', '-q', '-m', `feat: own (${change} task-01)`)
    writeFileSync(join(cwd, 'test', 'base.test.mjs'), "import test from 'node:test'\ntest('base v2', () => {})\n")
    git('add', '--', 'test/base.test.mjs'); git('commit', '-q', '-m', `test: adjust (${change} task-02)`)
    // worktree 检出在 Windows 可能经 autocrlf 变 CRLF——比较时统一换行
    const readNorm = (root, rel) => readFileSync(join(root, rel), 'utf8').replace(/\r/g, '')
    const BASE_TEST_V1 = "import test from 'node:test'\ntest('base', () => {})\n"
    const BASE_TEST_V2 = "import test from 'node:test'\ntest('base v2', () => {})\n"

    // A. 仅凭 changeName 推导 own 提交（调用方未传 excludeOwnFiles 的内聚兜底）
    const vi = createVerificationInput({ cwd, changeName: change, baselineCommit: baseline, files: [] })
    assert.equal(vi.ok, true, JSON.stringify(vi.reasons))
    try {
      assert.equal(vi.snapshotMode, 'baseline-only')
      assert.equal(existsSync(join(vi.snapshotRoot, 'test', 'own.test.mjs')), false, 'own 新增测试不得拷入基线对照')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src', 'own.js')), false, 'own 新增 src 不得进入基线（无他侧测试依赖时）')
      assert.equal(existsSync(join(vi.snapshotRoot, 'test', 'foreign.test.mjs')), true, '他侧测试仍按 HEAD 补入（时间闭包不弱化）')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src', 'foreign.js')), true, '他侧 src 随闭包补入')
      assert.equal(readNorm(vi.snapshotRoot, 'test/base.test.mjs'), BASE_TEST_V1, 'own 修改的既有测试保持 base 版本')
      assert.deepEqual([...vi.excludedOwnFiles].sort(), ['src/own.js', 'test/base.test.mjs', 'test/own.test.mjs'])
      assert.deepEqual(vi.ownContamination, [])
    } finally { vi.cleanup() }

    // B. 调用方显式传 excludeOwnFiles（own 面）且 changeName=null → 同样排除
    const vi2 = createVerificationInput({ cwd, changeName: null, baselineCommit: baseline, files: [], excludeOwnFiles: ['src/own.js', 'test/own.test.mjs', 'test/base.test.mjs'] })
    assert.equal(vi2.ok, true, JSON.stringify(vi2.reasons))
    try {
      assert.equal(existsSync(join(vi2.snapshotRoot, 'test', 'own.test.mjs')), false)
      assert.equal(existsSync(join(vi2.snapshotRoot, 'test', 'foreign.test.mjs')), true)
    } finally { vi2.cleanup() }

    // C. head-main / revert-own 快照语义不受影响（own 面仍完整进入 / 还原；置于 D 之前——他侧依赖 own 新增模块时 revert-own 既有 fail-closed D）
    const vi4 = createVerificationInput({ cwd, changeName: change, baselineCommit: baseline, files: ['src/own.js', 'test/own.test.mjs'] })
    assert.equal(vi4.ok, true, JSON.stringify(vi4.reasons))
    try {
      assert.equal(vi4.snapshotMode, 'head-main')
      assert.equal(existsSync(join(vi4.snapshotRoot, 'test', 'own.test.mjs')), true, 'head-main 快照含 own 测试（HEAD 最终态）')
      assert.equal(readNorm(vi4.snapshotRoot, 'test/base.test.mjs'), BASE_TEST_V2, 'head-main 快照含 own 修改后的既有测试（HEAD 最终态）')
    } finally { vi4.cleanup() }
    const vi5 = createVerificationInput({ cwd, changeName: change, baselineCommit: baseline, files: ['src/own.js', 'test/own.test.mjs'], revertOwn: true })
    assert.equal(vi5.ok, true, JSON.stringify(vi5.reasons))
    try {
      assert.equal(vi5.snapshotMode, 'revert-own')
      assert.equal(existsSync(join(vi5.snapshotRoot, 'test', 'own.test.mjs')), false, 'revert-own 快照移除 own 新增测试')
      assert.equal(existsSync(join(vi5.snapshotRoot, 'test', 'base.test.mjs')), true)
      assert.equal(readNorm(vi5.snapshotRoot, 'test/base.test.mjs'), BASE_TEST_V1, 'revert-own 还原 own 修改的既有测试到 base 版')
    } finally { vi5.cleanup() }

    // D. 他侧测试 import own 新增模块 → baseline-only 闭包必须补入该 src（否则 unresolved 假 D / 他侧测试缺失假 A），并回传 ownContamination
    writeFileSync(join(cwd, 'test', 'foreign2.test.mjs'), "import test from 'node:test'\nimport { o } from '../src/own.js'\ntest('foreign2', () => {})\n")
    git('add', '--', 'test/foreign2.test.mjs'); git('commit', '-q', '-m', 'feat: foreign consumes own module')
    const vi3 = createVerificationInput({ cwd, changeName: change, baselineCommit: baseline, files: [] })
    assert.equal(vi3.ok, true, JSON.stringify(vi3.reasons))
    try {
      assert.equal(existsSync(join(vi3.snapshotRoot, 'src', 'own.js')), true, '他侧测试依赖的 own src 按闭包补入')
      assert.equal(existsSync(join(vi3.snapshotRoot, 'test', 'own.test.mjs')), false, 'own 测试仍不拷入')
      assert.deepEqual(vi3.ownContamination, ['src/own.js'], '闭包补入的 own 面文件回传供归属守卫')
    } finally { vi3.cleanup() }
    // 既有 fail-closed 语义零变化：revert-own 对照在他侧测试依赖 own 新增模块时无法构造（own 还原删除 + blockedPaths 禁补回）→ D
    const vi6 = createVerificationInput({ cwd, changeName: change, baselineCommit: baseline, files: ['src/own.js', 'test/own.test.mjs'], revertOwn: true })
    assert.equal(vi6.ok, false)
    assert.equal(vi6.kind, 'D')
    assert.match(vi6.reasons.join('；'), /src\/own\.js/)
  } finally { cleanup(cwd) }
})

// ───────────── 显式项编排透传（注入对照执行器） ─────────────

/** 注入对照构建器/执行器：按快照形态决定命令结果；记录 createInput 收到的参数。 */
function fakeImpl({ byKind, buildOk = true }) {
  const calls = []
  const builtWith = []
  return {
    calls, builtWith,
    createInput: (args) => {
      const kind = args.revertOwn ? 'ro' : ((Array.isArray(args.files) && args.files.length === 0) ? 'base' : 'subject')
      calls.push(`build:${kind}`); builtWith.push({ kind, args })
      if (!buildOk) return { ok: false, reasons: ['依赖解析失败'] }
      return { ok: true, snapshotRoot: join(tmpdir(), 'fake', kind), unseparableFiles: [], skippedForeignFiles: [], files: args.files || [], ownContamination: [], cleanup: () => calls.push(`cleanup:${kind}`) }
    },
    runCommand: ({ cwd }) => {
      const kind = /fake[\\/]([a-z]+)$/.exec(cwd)?.[1] || '?'
      calls.push(`run:${kind}`)
      return byKind[kind] || { status: 'passed', exitCode: 0, output: '' }
    },
  }
}
const SPEC_FAIL = '✖ failing tests:\n\ntest at test/multiply.test.mjs:5:1\n✖ multiply 2 3 (0.5ms)\n'
const EV = (output) => ({ status: 'failed', exitCode: 1, output, logPath: null })

test('FR-01 显式项编排：基线-only 对照收到 excludeOwnFiles；own 面测试签名基线同名失败 → A 阻断（原判 B）；非 own 面 → 仍 B', async () => {
  const byKind = { subject: { status: 'failed', exitCode: 1, output: SPEC_FAIL }, base: { status: 'failed', exitCode: 1, output: SPEC_FAIL }, ro: { status: 'failed', exitCode: 1, output: SPEC_FAIL } }
  const base = { cwd: join(tmpdir(), 'main'), specBase: null, changeName: 'c', baselineCommit: 'a1b2c3d', item: { name: 'test', command: 'node --test', cwd: '' }, evidence: EV(SPEC_FAIL), persist: false }
  // ① own 面含测试文件 → A 阻断；基线对照构建收到 excludeOwnFiles = own 面
  const impl = fakeImpl({ byKind })
  const r1 = await attributeExplicitVerifyFailure({ ...base, files: ['src/multiply.js', 'test/multiply.test.mjs'], impl })
  assert.equal(r1.attribution.verdict, 'A', r1.attribution.reason); assert.equal(r1.attribution.allowed, false)
  const baseBuild = impl.builtWith.find((b) => b.kind === 'base')
  assert.deepEqual(baseBuild.args.excludeOwnFiles, ['src/multiply.js', 'test/multiply.test.mjs'], '基线-only 对照构建必须拿到 own 面排除清单')
  // ② own 面不含该测试（失败的是他侧测试）→ 仍 B 放行（不弱化）
  const impl2 = fakeImpl({ byKind })
  const r2 = await attributeExplicitVerifyFailure({ ...base, files: ['src/multiply.js'], impl: impl2 })
  assert.equal(r2.attribution.verdict, 'B', r2.attribution.reason); assert.equal(r2.attribution.allowed, true)
  // ③ 对照快照回传 ownContamination 含 own 测试且签名不可定位 → F
  const impl3 = fakeImpl({ byKind: { subject: { status: 'failed', exitCode: 1, output: 'not ok 1 - multiply 2 3\n' }, base: { status: 'failed', exitCode: 1, output: 'not ok 1 - multiply 2 3\n' } } })
  impl3.createInput = ((orig) => (args) => { const r = orig(args); if (r.ok && (Array.isArray(args.files) && args.files.length === 0)) r.ownContamination = ['test/multiply.test.mjs']; return r })(impl3.createInput)
  const r3 = await attributeExplicitVerifyFailure({ ...base, files: ['src/multiply.js', 'test/multiply.test.mjs'], impl: impl3 })
  assert.equal(r3.attribution.verdict, 'F', r3.attribution.reason); assert.equal(r3.attribution.allowed, false)
})

// ───────────── FR-01/②/③：micro 真实 CLI 四象限 ─────────────

const OWN_TEST = "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { multiply } from '../src/multiply.js'\ntest('multiply', () => { assert.equal(multiply(2, 3), 6) })\n"
// 存量红：import 变更 src 使其进入 deps(auto-js) 依赖面（否则动态子集不跑它、走不到归属判定）；断言与本次改动无关
const LEGACY_RED = "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { multiply } from '../src/multiply.js'\ntest('legacy red', () => { assert.equal(typeof multiply, 'function'); assert.equal(1, 2) })\n"

function makeMicroRepo({ baseImpl, legacyRed = false }) {
  const cwd = mkdtempSync(join(tmpdir(), 'p0-16-micro-'))
  const git = (...a) => execFileSync('git', ['-C', cwd, ...a], { stdio: 'pipe' }).toString().trim()
  git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't')
  mkdirSync(join(cwd, 'src'), { recursive: true }); mkdirSync(join(cwd, 'test'), { recursive: true }); mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'multiply.js'), `export function multiply(a, b) { return ${baseImpl} }\n`)
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'repro', type: 'module', scripts: { test: 'node --test' } }, null, 2))
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/*\n!.sillyspec/local.yaml\n')
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node --test"\n')
  const files = ['src/multiply.js', 'package.json', '.gitignore', '.sillyspec/local.yaml']
  if (legacyRed) { writeFileSync(join(cwd, 'test', 'legacy.test.mjs'), LEGACY_RED); files.push('test/legacy.test.mjs') }
  git('add', '--', ...files); git('commit', '-q', '-m', 'base')
  return { cwd, git }
}

function cli(cwd, args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 240_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
}

async function microScenario({ label, baseImpl, newImpl, legacyRed, change }) {
  const { cwd, git } = makeMicroRepo({ baseImpl, legacyRed })
  try {
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro（test fixture）', '--input', '修复 multiply 返回乘积并补验收测试\n\n成功标准：\n- multiply(2,3) 返回 6\n- 验收测试通过'])
    assert.equal(s.status, 0, `start 失败：${s.out.slice(-600)}`)
    writeFileSync(join(cwd, 'src', 'multiply.js'), `export function multiply(a, b) { return ${newImpl} }\n`)
    writeFileSync(join(cwd, 'test', 'multiply.test.mjs'), OWN_TEST)
    git('add', '--', 'src/multiply.js', 'test/multiply.test.mjs'); git('commit', '-q', '-m', `fix: multiply (${change})`)
    const d = cli(cwd, ['flow', 'done', '--change', change])
    const archived = existsSync(join(cwd, '.sillyspec', 'changes', 'archive', change))
    const verdictLine = d.out.split('\n').find((l) => /验证失败归属：/.test(l)) || ''
    return { label, status: d.status, archived, verdictLine, out: d.out }
  } finally { cleanup(cwd) }
}

test('FR-01 micro 真实 CLI ①原错(5)→仍错(7)→新增验收测试：flow done 阻断、判 A 本变更、不归档（原被 B 基线存量放行归档）', async () => {
  const r = await microScenario({ label: 'wrong→still wrong', baseImpl: '5', newImpl: '7', change: '2026-12-31-guard-wrong-still-wrong' })
  assert.notEqual(r.status, 0, `错实现下 flow done 不得成功归档：\n${r.out.split('\n').filter((l) => /归属|verdict|阻断|原因/.test(l)).join('\n')}`)
  assert.equal(r.archived, false, '不得归档')
  assert.match(r.verdictLine, /A 本变更引入/, '归属必须判 A：' + r.verdictLine)
  // 层 1（基线排除 own 面 → 基线零相关测试 ≡ passed → added>0）或层 2（own 面守卫）任一命中即为「失败由本变更引入」
  assert.match(r.out, /失败由本变更引入/, '原因须点名失败由本变更引入')
  assert.doesNotMatch(r.out, /test:failing tests:/, '汇总噪声签名必须消失')
})

test('FR-01 micro 真实 CLI ②原对(a*b)→改坏(7)→新增验收测试：仍判 A 阻断（既有正确行为零回归）', async () => {
  const r = await microScenario({ label: 'right→wrong', baseImpl: 'a * b', newImpl: '7', change: '2026-12-31-guard-right-to-wrong' })
  assert.notEqual(r.status, 0)
  assert.equal(r.archived, false)
  assert.match(r.verdictLine, /A 本变更引入/)
})

test('FR-03 micro 真实 CLI ③非 own 面真实基线存量红（legacy.test.mjs 基线即红、本变更修好 multiply）：仍判 B 放行并归档', async () => {
  // base：multiply 错(5) + legacy.test.mjs 存量红；本次：multiply 修对 + own 验收测试通过 → subject 仅剩 legacy 红
  const r = await microScenario({ label: 'legacy red stays B', baseImpl: '5', newImpl: 'a * b', legacyRed: true, change: '2026-12-31-guard-legacy-b' })
  assert.equal(r.status, 0, `真实存量红不得拦本变更收口：\n${r.out.split('\n').filter((l) => /归属|阻断|原因|验证/.test(l)).join('\n')}`)
  assert.equal(r.archived, true, 'B 放行后应归档')
  assert.match(r.verdictLine, /B 基线存量/, '归属仍判 B：' + r.verdictLine)
})
