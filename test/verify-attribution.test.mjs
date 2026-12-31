import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  ATTRIBUTION_LABELS, ALLOWED_VERDICTS,
  extractFailureSignatures, compareFailureSets, classifyVerifyFailure,
  formatAttributionLines, persistAttribution, readLatestAttribution,
} from '../src/run/verify-attribution.js'

test('extractFailureSignatures：lint 原案例行尾冒号形态可提取且跨根路径归一', () => {
  const out = [
    '❌ 未引用导出 2 项（src/ 死码：src+test 其余文件零引用，见 22e-b 裁决）：',
    '  - src/flow-validity.js: export `DECLARATION_HEADING` 在 src/+test/ 其余文件零引用',
    '  - src/flow-validity.js: export `protocolOf` 在 src/+test/ 其余文件零引用',
  ].join('\n')
  const r = extractFailureSignatures({ kind: 'lint', output: out, exitCode: 1 })
  assert.equal(r.parseable, true)
  assert.equal(r.signatures.length, 2)
  assert.ok(r.signatures.every((s) => s.startsWith('src/flow-validity.js :: ')))
  // 绝对快照根前缀归一后与相对形态同签名（基线对照可比）
  const abs = out.replace(/src\/flow-validity\.js/g, '/tmp/snap-xyz/src/flow-validity.js')
  const r2 = extractFailureSignatures({ kind: 'lint', output: abs, exitCode: 1, cwd: '/tmp/snap-xyz' })
  assert.deepEqual(r2.signatures, r.signatures)
  // Windows 盘符绝对路径也可剥根归一（eslint 输出形态）
  const winOut = out.replace(/src\/flow-validity\.js/g, 'C:\\snap-xyz\\src\\flow-validity.js')
  const r3 = extractFailureSignatures({ kind: 'lint', output: winOut, exitCode: 1, cwd: 'C:\\snap-xyz' })
  assert.deepEqual(r3.signatures, r.signatures)
})

test('extractFailureSignatures：测试失败行（TAP/spec）提取，空输出判不可解析', () => {
  const out = [
    'TAP version 13',
    'not ok 1 - FR-01：模板断言一致 (3.1ms)',
    'not ok 2 - FR-02：SKILL 不再指路 verify',
    '  ✖ 其他失败用例 (1.2ms)',
  ].join('\n')
  const r = extractFailureSignatures({ kind: 'test', output: out, exitCode: 1 })
  assert.deepEqual(r.signatures, [
    'test:FR-01：模板断言一致',
    'test:FR-02：SKILL 不再指路 verify',
    'test:其他失败用例',
  ])
  assert.equal(extractFailureSignatures({ kind: 'test', output: 'only noise', exitCode: 1 }).parseable, false)
  // 2026-12-31-verify-own-test-attribution-guard：kind=test 契约增量返回 located（exitCode 0 → 空数组）；lint/generic 不带该字段
  assert.deepEqual(extractFailureSignatures({ kind: 'test', output: 'whatever', exitCode: 0 }), { signatures: [], parseable: true, located: [] })
  assert.deepEqual(extractFailureSignatures({ kind: 'generic', output: 'whatever', exitCode: 0 }), { signatures: [], parseable: true })
  // 既有用例形态签名不变（located 为增量旁路，不参与签名本体）
  assert.deepEqual(extractFailureSignatures({ kind: 'test', output: out, exitCode: 1 }).signatures, ['test:FR-01：模板断言一致', 'test:FR-02：SKILL 不再指路 verify', 'test:其他失败用例'])
})

test('compareFailureSets：新增/相同/消失集合差分', () => {
  const r = compareFailureSets(['a', 'b'], ['b', 'c', 'd'])
  assert.deepEqual(r.added, ['c', 'd'])
  assert.deepEqual(r.removed, ['a'])
  assert.deepEqual(r.common, ['b'])
  assert.deepEqual(r.counts, { baseline: 2, subject: 3 })
})

test('classifyVerifyFailure：D/E 优先且阻断；隔离通过放行', () => {
  const envD = classifyVerifyFailure({ env: { failed: true, reasons: ['依赖缺失'] }, isolated: { status: 'passed' } })
  assert.equal(envD.verdict, 'D')
  assert.equal(envD.allowed, false)
  const driftE = classifyVerifyFailure({ drift: { drifted: true, changed: ['本变更文件内容'] }, isolated: { status: 'passed' } })
  assert.equal(driftE.verdict, 'E')
  assert.equal(driftE.allowed, false)
  const pass = classifyVerifyFailure({ isolated: { status: 'passed', signatures: [], parseable: true } })
  assert.equal(pass.verdict, 'passed')
  assert.equal(pass.allowed, true)
  for (const v of ['A', 'D', 'E', 'F']) assert.ok(!ALLOWED_VERDICTS.includes(v))
  assert.ok(ALLOWED_VERDICTS.includes('B') && ALLOWED_VERDICTS.includes('C'))
  assert.ok(ATTRIBUTION_LABELS.A.includes('本变更'))
})

test('classifyVerifyFailure：A 本变更 / B 基线存量（仅凭基线对照集合差分）', () => {
  // 基线通过 → 本变更引入 → A
  const a = classifyVerifyFailure({
    isolated: { status: 'failed', signatures: ['lint:x'], parseable: true },
    baseline: { status: 'passed', signatures: [], parseable: true },
  })
  assert.equal(a.verdict, 'A')
  assert.equal(a.allowed, false)
  // 基线同失败同签名（或本侧是其子集，无新增）→ B 放行
  const b = classifyVerifyFailure({
    isolated: { status: 'failed', signatures: ['lint:x'], parseable: true },
    baseline: { status: 'failed', signatures: ['lint:x', 'lint:y'], parseable: true },
  })
  assert.equal(b.verdict, 'B')
  assert.equal(b.allowed, true)
  // 基线有失败但本变更新增失败签名 → A
  const a2 = classifyVerifyFailure({
    isolated: { status: 'failed', signatures: ['lint:x', 'lint:new'], parseable: true },
    baseline: { status: 'failed', signatures: ['lint:x'], parseable: true },
  })
  assert.equal(a2.verdict, 'A')
  assert.deepEqual(a2.addedSignatures, ['lint:new'])
  // 基线对照不可用 / 输出不可解析 → F
  assert.equal(classifyVerifyFailure({
    isolated: { status: 'failed', signatures: ['lint:x'], parseable: true },
    baseline: { status: 'unavailable' },
  }).verdict, 'F')
  assert.equal(classifyVerifyFailure({
    isolated: { status: 'failed', signatures: [], parseable: false },
    baseline: { status: 'failed', signatures: ['lint:x'], parseable: true },
  }).verdict, 'F')
})

test('classifyVerifyFailure：主仓回退不靠路径猜测——仅基线对照相等判 B，revert-own 可证 C', () => {
  const base = { status: 'failed', signatures: ['lint:x'], parseable: true }
  const main = { status: 'failed', signatures: ['lint:x'], parseable: true }
  const b = classifyVerifyFailure({ main, baseline: base })
  assert.equal(b.verdict, 'B')
  assert.equal(b.allowed, true)
  // 主仓出现基线没有的新失败、无 revert-own 对照 → F（不得按路径放行）
  const f = classifyVerifyFailure({ main: { status: 'failed', signatures: ['lint:foreign'], parseable: true }, baseline: { status: 'passed', signatures: [], parseable: true } })
  assert.equal(f.verdict, 'F')
  assert.equal(f.allowed, false)
  // revert-own 对照仍失败且签名覆盖 → C 放行
  const c = classifyVerifyFailure({
    main: { status: 'failed', signatures: ['lint:foreign'], parseable: true },
    baseline: { status: 'passed', signatures: [], parseable: true },
    revertOwn: { status: 'failed', signatures: ['lint:foreign'], parseable: true },
  })
  assert.equal(c.verdict, 'C')
  assert.equal(c.allowed, true)
  // revert-own 通过 → 去掉本变更就绿 → A
  const a = classifyVerifyFailure({
    main: { status: 'failed', signatures: ['lint:own'], parseable: true },
    baseline: { status: 'passed', signatures: [], parseable: true },
    revertOwn: { status: 'passed', signatures: [], parseable: true },
  })
  assert.equal(a.verdict, 'A')
  assert.equal(a.allowed, false)
})

test('classifyVerifyFailure：不可隔离文件命中失败签名 → 强制 F 未决', () => {
  const r = classifyVerifyFailure({
    isolated: { status: 'failed', signatures: ['src/mixed.js :: dead'], parseable: true },
    baseline: { status: 'failed', signatures: ['src/mixed.js :: dead'], parseable: true },
    unseparableFiles: ['src/mixed.js'],
  })
  assert.equal(r.verdict, 'F')
  assert.equal(r.allowed, false)
})

test('classifyVerifyFailure：隔离新增失败经 revert-own 对照覆盖 → C 放行；不凭失败位置放行', () => {
  const basePassed = { status: 'passed', signatures: [], parseable: true }
  // revert-own 隔离对照覆盖 subject 全部失败签名（可定位 lint 签名）→ C 放行留痕
  const c = classifyVerifyFailure({
    isolated: { status: 'failed', signatures: ['src/foreign.js :: export dead 零引用'], parseable: true },
    baseline: basePassed,
    revertOwn: { status: 'failed', signatures: ['src/foreign.js :: export dead 零引用'], parseable: true },
  })
  assert.equal(c.verdict, 'C')
  assert.equal(c.allowed, true)
  // baseline 失败 + 本侧新增签名，且 revert-own 对照覆盖 → C
  const c2 = classifyVerifyFailure({
    isolated: { status: 'failed', signatures: ['src/a.js :: 基线债', 'src/foreign.js :: 新增死导出'], parseable: true },
    baseline: { status: 'failed', signatures: ['src/a.js :: 基线债'], parseable: true },
    revertOwn: { status: 'failed', signatures: ['src/a.js :: 基线债', 'src/foreign.js :: 新增死导出'], parseable: true },
  })
  assert.equal(c2.verdict, 'C')
  assert.equal(c2.allowed, true)
  // 不凭失败位置放行：无 revert-own 对照时即使失败文件看着是他侧，也判 A 阻断
  const a = classifyVerifyFailure({
    isolated: { status: 'failed', signatures: ['src/foreign.js :: 新增死导出'], parseable: true },
    baseline: basePassed,
  })
  assert.equal(a.verdict, 'A')
  assert.equal(a.allowed, false)
})

test('classifyVerifyFailure：revert-own 通过、仍含新增签名或签名仅测试用例名 → A 阻断', () => {
  const basePassed = { status: 'passed', signatures: [], parseable: true }
  // revert-own 对照通过 → 失败由本变更引入 → A
  const a1 = classifyVerifyFailure({
    isolated: { status: 'failed', signatures: ['src/own.js :: 新增死导出'], parseable: true },
    baseline: basePassed,
    revertOwn: { status: 'passed', signatures: [], parseable: true },
  })
  assert.equal(a1.verdict, 'A')
  assert.equal(a1.allowed, false)
  // revert-own 失败但仍有 subject 独有签名（含新增）→ A
  const a2 = classifyVerifyFailure({
    isolated: { status: 'failed', signatures: ['src/own.js :: 新增死导出'], parseable: true },
    baseline: basePassed,
    revertOwn: { status: 'failed', signatures: ['src/other.js :: 别的死导出'], parseable: true },
  })
  assert.equal(a2.verdict, 'A')
  assert.equal(a2.allowed, false)
  // test: 仅用例名签名不作因果证据（同一用例名可因缺符号/断言差异等不同原因失败）→ 即使覆盖仍 A
  const a3 = classifyVerifyFailure({
    isolated: { status: 'failed', signatures: ['test:combined case'], parseable: true },
    baseline: basePassed,
    revertOwn: { status: 'failed', signatures: ['test:combined case'], parseable: true },
  })
  assert.equal(a3.verdict, 'A')
  assert.equal(a3.allowed, false)
  // 混合签名（可定位 + test）→ 不满足全部可定位 → A
  const a4 = classifyVerifyFailure({
    isolated: { status: 'failed', signatures: ['src/x.js :: 死导出', 'test:some case'], parseable: true },
    baseline: basePassed,
    revertOwn: { status: 'failed', signatures: ['src/x.js :: 死导出', 'test:some case'], parseable: true },
  })
  assert.equal(a4.verdict, 'A')
  assert.equal(a4.allowed, false)
})

test('formatAttributionLines：包含标签、原因、处置与证据路径', () => {
  const lines = formatAttributionLines({
    verdict: 'A', allowed: false, reason: '新增失败',
    addedSignatures: ['lint:x'], evidencePath: '/tmp/attr.json',
    evidence: { setDiff: { added: ['lint:x'], removed: [], common: [], counts: { baseline: 0, subject: 1 } } },
  }).join('\n')
  assert.ok(lines.includes('A 本变更引入'))
  assert.ok(lines.includes('阻断收口'))
  assert.ok(lines.includes('新增失败'))
  assert.ok(lines.includes('/tmp/attr.json'))
  assert.ok(lines.includes('处置'))
})

test('persistAttribution / readLatestAttribution：落盘 attribution.json 并并入 test-result.json', () => {
  const root = mkdtempSync(join(tmpdir(), 'ss-attr-'))
  try {
    const specBase = join(root, '.sillyspec')
    const runDir = join(specBase, '.runtime', 'verify-runs', '20261230120000')
    mkdirSync(runDir, { recursive: true })
    const resultPath = join(runDir, 'test-result.json')
    writeFileSync(resultPath, JSON.stringify({ change: 'c1', status: 'failed' }))
    const attr = { verdict: 'B', allowed: true, reason: '基线存量', evidence: { setDiff: { added: [], removed: [], common: ['x'], counts: { baseline: 1, subject: 1 } } } }
    const p = persistAttribution({ specBase, changeName: 'c1', testResultPath: resultPath, attribution: attr })
    assert.ok(p && existsSync(p))
    const j = JSON.parse(readFileSync(p, 'utf8'))
    assert.equal(j.verdict, 'B')
    assert.equal(j.change, 'c1')
    assert.equal(j.evidencePath, p)
    const tr = JSON.parse(readFileSync(resultPath, 'utf8'))
    assert.equal(tr.attribution.verdict, 'B')
    assert.equal(tr.status, 'failed')
    const latest = readLatestAttribution({ specBase, changeName: 'c1' })
    assert.equal(latest.attribution.verdict, 'B')
    assert.equal(readLatestAttribution({ specBase, changeName: 'other' }), null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
