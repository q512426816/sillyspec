/**
 * verify-plan-dedup.test.mjs — FR-01（2026-12-30-verify-plan-dedup-and-reuse）
 *
 * 覆盖：已知 runner 纯文件列表命令结构化解析、等价判定矩阵（runner/flags/cwd/env/repo）、
 * 同轮覆盖合并（完全覆盖 skipped / 部分覆盖合并剩余文件 / 不可证明等价原样不裁剪）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTestRunnerCommand, sameRunnerEquivalent, applySameRoundCoverage } from '../src/verify-plan-dedup.js'
import { buildVerifyPlan, makeVerifyDedupKey, canonicalVerifyPlanHash } from '../src/verify-plan.js'

const NODE_DEPS_CMD = 'node --test --test-reporter=spec --test-reporter-destination=stderr --test-reporter=tap --test-reporter-destination=stdout test/a.test.mjs test/b.test.mjs test/c.test.mjs'
const ADHOC_CMD = 'node --test test/a.test.mjs test/x.test.mjs'

test('FR-01 parseTestRunnerCommand：node --test 纯文件列表与中性格式 flag 解析', () => {
  const p = parseTestRunnerCommand({ command: ADHOC_CMD })
  assert.ok(p, '可解析')
  assert.equal(p.runner, 'node-test')
  assert.deepEqual(p.fileTokens.map((t) => t.value), ['test/a.test.mjs', 'test/x.test.mjs'])
  assert.deepEqual(p.semanticFlags, [])
  const p2 = parseTestRunnerCommand({ command: NODE_DEPS_CMD })
  assert.ok(p2)
  assert.deepEqual(p2.fileTokens.map((t) => t.value), ['test/a.test.mjs', 'test/b.test.mjs', 'test/c.test.mjs'])
  assert.deepEqual(p2.semanticFlags, [], 'reporter 属中性格式 flag')
  assert.equal(p2.formatFlags.length, 4)
})

test('FR-01 parseTestRunnerCommand：语义 flag 进 semanticFlags；不可解析形态返回 null', () => {
  const p = parseTestRunnerCommand({ command: 'node --test --test-name-pattern=FR-01 test/a.test.mjs' })
  assert.ok(p)
  assert.deepEqual(p.semanticFlags, ['--test-name-pattern=FR-01×1'])
  assert.equal(parseTestRunnerCommand({ command: 'node --test test/a.test.mjs && echo done' }), null, '&& 链不可解析')
  assert.equal(parseTestRunnerCommand({ command: 'node --test test/a.test.mjs | tee log.txt' }), null, '管道不可解析')
  assert.equal(parseTestRunnerCommand({ command: 'npm test' }), null, '未知 runner 不解析')
  assert.equal(parseTestRunnerCommand({ command: 'node --test' }), null, '无文件列表不解析')
  assert.equal(parseTestRunnerCommand({ command: 'node --test "test/a.test.mjs' }), null, '未闭合引号不解析')
  assert.equal(parseTestRunnerCommand({ command: 'node --test --test-name-pattern FR-01 test/a.test.mjs' }), null, '值型 flag 未用 = 形式 fail-closed')
  // P1 反例（评审）：空格取值型 / 未知 flag 不判类 → fail-closed（不可证明等价不裁剪）
  assert.equal(parseTestRunnerCommand({ command: 'pytest -k foo tests/a.py' }), null, 'pytest -k 空格取值 fail-closed（不能把 foo 当文件）')
  assert.equal(parseTestRunnerCommand({ command: 'node --test --env-file .env test/a.test.mjs' }), null, 'node 未知取值型 flag fail-closed')
  assert.equal(parseTestRunnerCommand({ command: 'vitest run -t name a.test.ts' }), null, 'vitest 未知 flag fail-closed')
  assert.equal(parseTestRunnerCommand({ command: 'jest --runInBand a.test.js' }), null, 'jest 未知 flag（布尔/取值不可分）fail-closed')
  const kA = parseTestRunnerCommand({ command: 'pytest -k foo tests/a.py' })
  const kB = parseTestRunnerCommand({ command: 'pytest -k bar tests/a.py tests/b.py' })
  assert.equal(sameRunnerEquivalent({ a: kA, b: kB }).equivalent, false, '取值不同/不可解析的两条 pytest -k 命令不得判等价（防错误合并）')
  assert.ok(parseTestRunnerCommand({ command: 'pytest -q --tb=short tests/a.py' }), '中性格式 flag 组合仍可解析')
  assert.ok(parseTestRunnerCommand({ command: 'pytest -q tests/a.py tests/b.py' }))
  assert.ok(parseTestRunnerCommand({ command: 'python -m pytest tests/a.py' }))
  assert.ok(parseTestRunnerCommand({ command: 'vitest run --reporter=json a.test.ts' }))
  assert.ok(parseTestRunnerCommand({ command: 'jest --reporters=default a.test.js' }))
})

test('FR-01 sameRunnerEquivalent：中性 flag 差异等价；语义差异/环境差异不等价', () => {
  const a = parseTestRunnerCommand({ command: 'node --test test/a.test.mjs' })
  const b = parseTestRunnerCommand({ command: NODE_DEPS_CMD })
  assert.equal(sameRunnerEquivalent({ a, b }).equivalent, true, '仅 reporter 格式 flag 差异 → 等价')
  const c = parseTestRunnerCommand({ command: 'node --test --test-concurrency=1 test/a.test.mjs' })
  assert.equal(sameRunnerEquivalent({ a, b: c }).equivalent, false, '语义 flag 差异不等价')
  assert.ok(sameRunnerEquivalent({ a, b: c }).reasons.includes('flags_mismatch'))
  assert.equal(sameRunnerEquivalent({ a: { ...a, cwd: 'C:/repo' }, b: { ...b, cwd: 'C:/other' } }).equivalent, false)
  assert.equal(sameRunnerEquivalent({ a, b: { ...b, env: { CI: '1' } } }).equivalent, false)
  assert.equal(sameRunnerEquivalent({ a, b: { ...b, runner: 'pytest' } }).equivalent, false)
  assert.equal(sameRunnerEquivalent({ a, b: { ...b, repo: 'other' } }).equivalent, false)
  assert.equal(sameRunnerEquivalent({ a: null, b }).equivalent, false)
})

function makePlan(adHoc, inferred) {
  return buildVerifyPlan({ adHoc, inferred, checksConfig: {}, cwd: 'C:/repo' })
}

test('FR-01 --verify 完全覆盖动态子集：inferred 项 skipped 且不重复执行', () => {
  const plan = makePlan(
    ['node --test test/a.test.mjs test/b.test.mjs test/c.test.mjs'],
    [{ name: 'test', command: NODE_DEPS_CMD, resolvedCommands: [NODE_DEPS_CMD], resolveSource: 'dynamic-subset' }],
  )
  assert.equal(plan.items.length, 2)
  const cov = applySameRoundCoverage({ items: plan.items, inferred: plan.items.map((it) => ({ ...it })).filter((x) => x.name === 'test').map((x) => ({ name: 'test', command: x.command, resolvedCommands: [x.command] })) })
  assert.equal(cov.changed, true)
  const testItem = cov.items.find((it) => it.name === 'test')
  assert.equal(testItem.presetStatus, 'skipped', '推断项转 skipped')
  assert.match(testItem.presetReason, /同轮覆盖/)
  assert.match(testItem.presetReason, /ad-hoc-1/)
  const adhoc = cov.items.find((it) => it.name === 'ad-hoc-1')
  assert.equal(adhoc.command, 'node --test test/a.test.mjs test/b.test.mjs test/c.test.mjs', '覆盖者命令不变（已含全部文件）')
  const dec = cov.decisions.find((d) => d.name === 'test')
  assert.equal(dec.action, 'covered-skipped')
  assert.equal(dec.coveredBy, 'ad-hoc-1')
  assert.equal(cov.inferred[0].presetStatus, 'skipped', 'inferred entries 同步 skipped（gate 预计算角色消费）')
  assert.match(cov.inferred[0].presetReason, /同轮覆盖/)
})

test('FR-01 --verify 部分覆盖动态子集：被覆盖文件不重复、推断项命令裁剪为剩余文件（不跨环境搬文件）', () => {
  const plan = makePlan([ADHOC_CMD], [{ name: 'test', command: NODE_DEPS_CMD, resolvedCommands: [NODE_DEPS_CMD] }])
  const cov = applySameRoundCoverage({ items: plan.items, inferred: [{ name: 'test', command: NODE_DEPS_CMD, resolvedCommands: [NODE_DEPS_CMD] }] })
  assert.equal(cov.changed, true)
  const testItem = cov.items.find((it) => it.name === 'test')
  assert.notEqual(testItem.presetStatus, 'skipped', '部分覆盖不整项 skipped')
  const files = (testItem.command.match(/test\/[^\s]+\.mjs/g) || [])
  assert.deepEqual(files, ['test/b.test.mjs', 'test/c.test.mjs'], '推断命令裁剪为剩余文件（a 去除）')
  const adhoc = cov.items.find((it) => it.name === 'ad-hoc-1')
  assert.equal(adhoc.command, ADHOC_CMD, '覆盖者命令不动（不把文件搬进 ad-hoc 跨环境执行）')
  const dec = cov.decisions.find((d) => d.name === 'test')
  assert.equal(dec.action, 'covered-pruned')
  assert.deepEqual(dec.coveredFiles, ['test/a.test.mjs'])
  assert.deepEqual(dec.remainingFiles, ['test/b.test.mjs', 'test/c.test.mjs'])
  assert.deepEqual(cov.excludedTestFiles, ['test/a.test.mjs'], 'excludedTestFiles 供 gate 同口径剔除')
  // dedupKey 按同源算法重算：与 buildVerifyPlan 对同 command 计算一致
  const expectKey = makeVerifyDedupKey({ repo: testItem.repo, cwd: testItem.cwd, command: testItem.command, env: testItem.env, timeoutMs: testItem.timeoutMs, shell: testItem.shell })
  assert.equal(testItem.dedupKey, expectKey, '裁剪后 dedupKey 与同源算法一致')
  assert.equal(cov.planHash, canonicalVerifyPlanHash(cov.items), 'planHash 随裁剪后 items 重算')
  assert.notEqual(cov.planHash, plan.planHash, '裁剪改变了 planHash')
})

test('FR-01 不可证明等价保持原样不裁剪：语义 flag / cwd / env / 非文件列表命令', () => {
  // 语义 flag 差异（target 带 --test-name-pattern）→ 不合并
  const targetFlagged = `node --test --test-name-pattern=FR test/a.test.mjs test/b.test.mjs`
  let plan = makePlan([ADHOC_CMD], [{ name: 'test', command: targetFlagged, resolvedCommands: [targetFlagged] }])
  let cov = applySameRoundCoverage({ items: plan.items, inferred: [{ name: 'test', command: targetFlagged }] })
  assert.equal(cov.changed, false, '语义 flag 不同 → 不合并')
  assert.notEqual(cov.items.find((it) => it.name === 'test').presetStatus, 'skipped', '保持原样不裁剪')
  assert.equal(cov.items.find((it) => it.name === 'ad-hoc-1').command, ADHOC_CMD)
  // 覆盖者命令不可解析
  plan = makePlan(['npm run verify'], [{ name: 'test', command: NODE_DEPS_CMD }])
  cov = applySameRoundCoverage({ items: plan.items, inferred: [] })
  assert.equal(cov.changed, false, '覆盖者不可解析 → 不合并')
  // 无交集（等价但文件不重叠）→ 不合并
  plan = makePlan(['node --test test/other.test.mjs'], [{ name: 'test', command: NODE_DEPS_CMD }])
  cov = applySameRoundCoverage({ items: plan.items, inferred: [] })
  assert.equal(cov.changed, false, '无交集不合并')
  // cwd 不同 → 不合并
  const custom = plan.items.map((it) => (it.name === 'ad-hoc-1' ? { ...it, cwd: 'C:/other' } : it))
  cov = applySameRoundCoverage({ items: custom, inferred: [] })
  assert.equal(cov.changed, false, 'cwd 不同不合并')
})

test('FR-01 required 才能作覆盖者；named 源同样可合并；多项推断批可并入同一覆盖者', () => {
  // inferred-only 且非 required：ad-hoc 项 required 才可作覆盖者（self-cover 不成立）
  const infOnly = {
    name: 'test', sources: ['inferred'], required: false, repo: 'main', cwd: 'C:/repo',
    command: 'node --test test/a.test.mjs test/b.test.mjs', dedupKey: 'x', presetStatus: null, execChannel: 'adapter',
  }
  const noCover = applySameRoundCoverage({ items: [infOnly], inferred: [{ name: 'test', command: infOnly.command }] })
  assert.equal(noCover.changed, false, 'inferred 项不作覆盖者')
  // named 项（required）覆盖推断项
  const named = {
    name: 'unit', sources: ['named'], required: true, repo: 'main', cwd: 'C:/repo',
    command: 'node --test test/a.test.mjs test/b.test.mjs', dedupKey: 'n', presetStatus: null, execChannel: 'shell',
  }
  const covNamed = applySameRoundCoverage({ items: [named, { ...infOnly }], inferred: [] })
  assert.equal(covNamed.changed, true)
  assert.equal(covNamed.decisions.find((d) => d.name === 'test').action, 'covered-skipped')
})
