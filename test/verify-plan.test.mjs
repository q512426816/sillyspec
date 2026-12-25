import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  buildVerifyPlan,
  runVerifyPlan,
  assessVerifySufficiency,
  digestChecksConfig,
  bindVerifyEvidenceMeta,
  revalidateVerifyEvidence,
  shouldAutoTickFromEvidence,
  evaluateVerifyEvidence,
  computeCodeDirtyFace,
  resolveChecksSelection,
} from '../src/verify-plan.js'
import { resolveVerifyInferredEntries } from '../src/verify-postcheck.js'
import { flatKeys, renderExample } from '../src/config-schema.js'
import { validateLocalYamlContent } from '../src/config-validate.js'
import { verifyPlanRunnerAdapter } from '../src/run/quick-audit.js'
import { computeQualityScanFingerprint, computeQualityScanPassedKey, shouldReuseLastPassedScan } from '../src/run/archive-quality-scan.js'

test('buildVerifyPlan: 三源合并与 required/execChannel 语义', () => {
  const plan = buildVerifyPlan({
    inferred: [{ name: 'inferred-test', command: 'node --test test/a.test.mjs' }],
    checksConfig: { build: { command: 'npm run build' } },
    adHoc: ['node scripts/check.mjs'],
    cwd: '/repo',
  })
  assert.deepEqual(plan.errors, [])
  assert.equal(plan.items.length, 3)
  const byName = Object.fromEntries(plan.items.map((i) => [i.name, i]))
  assert.deepEqual(byName['inferred-test'].sources, ['inferred'])
  assert.equal(byName['inferred-test'].required, false)
  assert.equal(byName['inferred-test'].execChannel, 'adapter')
  assert.deepEqual(byName.build.sources, ['named'])
  assert.equal(byName.build.required, true)
  assert.equal(byName.build.execChannel, 'shell')
  const adhoc = plan.items.find((i) => i.sources.includes('ad-hoc'))
  assert.equal(adhoc.name, 'ad-hoc-1')
  assert.equal(adhoc.required, true)
  assert.equal(adhoc.execChannel, 'shell')
  assert.equal(typeof plan.planHash, 'string')
  assert.equal(plan.planHash.length, 64)
})

test('inferred 项契约快照：plan 占位命令走 adapter，证据取 runner 真实命令（逐字）', async () => {
  const plan = buildVerifyPlan({
    inferred: [{ name: 'test', command: 'inferred:test' }, { name: 'lint', command: 'inferred:lint' }],
    cwd: '/repo',
  })
  assert.deepEqual(plan.items.map((i) => [i.name, i.command, i.execChannel]), [
    ['test', 'inferred:test', 'adapter'],
    ['lint', 'inferred:lint', 'adapter'],
  ])
  const calls = []
  const ev = await runVerifyPlan(plan, {
    cwd: '/repo',
    changeName: 'demo',
    runner: async (it) => { calls.push(it.name); return { exitCode: 0, output: 'ok', durationMs: 1, command: `real:${it.name}` } },
  })
  assert.deepEqual(calls, ['test', 'lint'])
  assert.deepEqual(ev.map((e) => e.command), ['real:test', 'real:lint'])
})

test('buildVerifyPlan: named 不可解析进 errors（强制不静默降级）', () => {
  const bad = buildVerifyPlan({ checksConfig: { broken: { command: 42 }, missing: {} } })
  assert.equal(bad.items.length, 0)
  assert.ok(bad.errors.some((e) => e.includes('checks.broken')))
  assert.ok(bad.errors.some((e) => e.includes('checks.missing')))
})

test('buildVerifyPlan: 多维去重键（同命令不同 cwd/env/timeoutMs 不合并）', () => {
  const byCwd = buildVerifyPlan({
    inferred: [
      { name: 'a', command: 'node --test' },
      { name: 'b', command: 'node --test', cwd: 'sub' },
    ],
    cwd: '/repo',
  })
  assert.equal(byCwd.items.length, 2)
  const byEnv = buildVerifyPlan({
    inferred: [
      { name: 'a', command: 'node --test', env: { A: '1' } },
      { name: 'b', command: 'node --test', env: { A: '2' } },
    ],
    cwd: '/repo',
  })
  assert.equal(byEnv.items.length, 2)
  const byTimeout = buildVerifyPlan({
    inferred: [
      { name: 'a', command: 'node --test', timeoutMs: 1000 },
      { name: 'b', command: 'node --test', timeoutMs: 2000 },
    ],
    cwd: '/repo',
  })
  assert.equal(byTimeout.items.length, 2)
  // 完全同六维 → 合并
  const dup = buildVerifyPlan({
    inferred: [
      { name: 'a', command: 'node --test' },
      { name: 'b', command: 'node --test' },
    ],
    cwd: '/repo',
  })
  assert.equal(dup.items.length, 1)
  assert.deepEqual(dup.items[0].sources, ['inferred'])
})

test('buildVerifyPlan: 同键合并 sources 并集、required 取或、通道优先序 ad-hoc > named > inferred', () => {
  const merged = buildVerifyPlan({
    inferred: [{ name: 'inferred-test', command: 'node --test' }],
    checksConfig: { 'repo-test': { command: 'node --test' } },
    cwd: '/repo',
  })
  assert.equal(merged.items.length, 1)
  assert.deepEqual([...merged.items[0].sources].sort(), ['inferred', 'named'])
  assert.equal(merged.items[0].required, true)
  assert.equal(merged.items[0].execChannel, 'shell')
  assert.equal(merged.items[0].name, 'repo-test')

  const tri = buildVerifyPlan({
    inferred: [{ name: 't', command: 'node --test' }],
    checksConfig: { namedTest: { command: 'node --test' } },
    adHoc: ['node --test'],
    cwd: '/repo',
  })
  assert.equal(tri.items.length, 1)
  assert.deepEqual([...tri.items[0].sources].sort(), ['ad-hoc', 'inferred', 'named'])
  assert.equal(tri.items[0].execChannel, 'shell')
  assert.equal(tri.items[0].name, 'ad-hoc-1')
  assert.equal(tri.items[0].required, true)
})

test('buildVerifyPlan: planHash 稳定且随输入变化', () => {
  const a = buildVerifyPlan({ inferred: [{ name: 't', command: 'node --test' }], cwd: '/repo' })
  const b = buildVerifyPlan({ inferred: [{ name: 't', command: 'node --test' }], cwd: '/repo' })
  assert.equal(a.planHash, b.planHash)
  const c = buildVerifyPlan({ inferred: [{ name: 't', command: 'node --test', timeoutMs: 10 }], cwd: '/repo' })
  assert.notEqual(a.planHash, c.planHash)
  const empty = buildVerifyPlan({})
  assert.deepEqual(empty.items, [])
  assert.deepEqual(empty.errors, [])
  assert.equal(empty.planHash.length, 64)
})

test('runVerifyPlan: adapter 走注入 runner（不跑 shell）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vp-adapter-'))
  try {
    const calls = []
    const plan = buildVerifyPlan({ inferred: [{ name: 'inferred-test', command: 'node --test x' }], cwd: dir })
    const ev = await runVerifyPlan(plan, {
      cwd: dir,
      changeName: 'demo',
      runner: async (item) => { calls.push(item.name); return { exitCode: 0, output: 'ok', durationMs: 5, command: 'node --test test/a.test.mjs' } },
    })
    assert.deepEqual(calls, ['inferred-test'])
    assert.equal(ev.length, 1)
    assert.equal(ev[0].status, 'executed')
    assert.equal(ev[0].exitCode, 0)
    // adapter 返回真实执行命令时覆盖占位（inferred:test），证据表写真实命令串
    assert.equal(ev[0].command, 'node --test test/a.test.mjs')
    assert.equal(typeof ev[0].outputSha256, 'string')
    assert.equal(ev[0].outputSha256.length, 64)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('runVerifyPlan: shell 通道执行命令并落证据/日志', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vp-shell-'))
  try {
    const plan = buildVerifyPlan({ checksConfig: { nodev: { command: 'node --version' } }, cwd: dir })
    const ev = await runVerifyPlan(plan, { cwd: dir, changeName: 'demo' })
    assert.equal(ev.length, 1)
    assert.equal(ev[0].status, 'executed')
    assert.equal(ev[0].exitCode, 0)
    assert.ok(ev[0].durationMs >= 0)
    assert.ok(ev[0].logPath && existsSync(ev[0].logPath))
    assert.ok(readFileSync(ev[0].logPath, 'utf8').includes('v'))
    assert.equal(typeof ev[0].outputSha256, 'string')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('runVerifyPlan: 非零退出 → failed；超时 → failed + timedOut', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vp-fail-'))
  try {
    const failPlan = buildVerifyPlan({ checksConfig: { failer: { command: 'node -e "process.exit(3)"' } }, cwd: dir })
    const evFail = await runVerifyPlan(failPlan, { cwd: dir, changeName: 'demo' })
    assert.equal(evFail[0].status, 'failed')
    assert.equal(evFail[0].exitCode, 3)

    const slowPlan = buildVerifyPlan({ checksConfig: { slow: { command: 'node -e "setTimeout(function(){}, 30000)"', timeout_ms: 120 } }, cwd: dir })
    const evSlow = await runVerifyPlan(slowPlan, { cwd: dir, changeName: 'demo' })
    assert.equal(evSlow[0].status, 'failed')
    assert.equal(evSlow[0].timedOut, true)
    assert.ok(evSlow[0].durationMs < 5000)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('runVerifyPlan + testStrategy skip: 只跳非 required 的 inferred 项，显式项仍执行', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vp-skip-'))
  try {
    let runnerCalled = 0
    const plan = buildVerifyPlan({
      inferred: [{ name: 'inferred-test', command: 'node --test x' }],
      checksConfig: { named: { command: 'node --version' } },
      cwd: dir,
    })
    const ev = await runVerifyPlan(plan, {
      cwd: dir,
      testStrategy: 'skip',
      changeName: 'demo',
      runner: async () => { runnerCalled++; return { exitCode: 0 } },
    })
    const inf = ev.find((e) => e.name === 'inferred-test')
    const named = ev.find((e) => e.name === 'named')
    assert.equal(inf.status, 'skipped')
    assert.equal(inf.exitCode, null)
    assert.equal(runnerCalled, 0)
    assert.equal(named.status, 'executed')
    assert.equal(named.exitCode, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('assessVerifySufficiency: 三反例（零项/全 skipped/全失败）均不充分；executed+exit0 才充分', () => {
  assert.equal(assessVerifySufficiency([]).sufficient, false)
  assert.equal(assessVerifySufficiency([{ status: 'skipped', exitCode: null }]).sufficient, false)
  assert.equal(assessVerifySufficiency([{ status: 'failed', exitCode: 1 }]).sufficient, false)
  assert.equal(assessVerifySufficiency([{ status: 'failed', exitCode: null }]).sufficient, false)
  const ok = assessVerifySufficiency([{ status: 'executed', exitCode: 0 }])
  assert.equal(ok.sufficient, true)
  assert.equal(ok.executedPassed, 1)
  assert.equal(typeof assessVerifySufficiency([]).reason, 'string')
  // B-01：一红一绿不得因「另有 executed 通过项」判充分（含非 required 的 inferred 失败）
  const mixed = assessVerifySufficiency([
    { name: 'test', required: false, status: 'failed', exitCode: 1 },
    { name: 'lint', required: false, status: 'executed', exitCode: 0 },
  ])
  assert.equal(mixed.sufficient, false)
  assert.equal(mixed.executedPassed, 1)
  assert.match(mixed.reason, /存在失败项/)
  assert.match(mixed.reason, /test/)
})

test('bindVerifyEvidenceMeta / revalidateVerifyEvidence: 四元组漂移失配与稳定', () => {
  const plan = buildVerifyPlan({ inferred: [{ name: 't', command: 'node --test' }], cwd: '/repo' })
  const checksConfigHash = digestChecksConfig({ ci: { command: 'node --version' } })
  const meta = bindVerifyEvidenceMeta({ plan, head: 'abc', patchSha256: 'p1', anchorHash: 'a1', checksConfigHash })
  assert.equal(meta.planHash, plan.planHash)
  assert.equal(meta.codeVersion.head, 'abc')
  assert.equal(meta.codeVersion.patchSha256, 'p1')
  assert.equal(meta.anchorHash, 'a1')
  assert.equal(meta.checksConfigHash, checksConfigHash)
  assert.deepEqual(revalidateVerifyEvidence(meta, meta), { valid: true, drift: [] })
  assert.ok(revalidateVerifyEvidence({ ...meta, planHash: 'other' }, meta).drift.includes('planHash'))
  assert.ok(revalidateVerifyEvidence({ ...meta, codeVersion: { ...meta.codeVersion, head: 'def' } }, meta).drift.includes('codeVersion.head'))
  assert.ok(revalidateVerifyEvidence({ ...meta, codeVersion: { ...meta.codeVersion, patchSha256: 'p2' } }, meta).drift.includes('codeVersion.patchSha256'))
  assert.ok(revalidateVerifyEvidence({ ...meta, anchorHash: 'a2' }, meta).drift.includes('anchorHash'))
  assert.ok(revalidateVerifyEvidence({ ...meta, checksConfigHash: 'c2' }, meta).drift.includes('checksConfigHash'))
  // 非实质漂移（时间戳/日志路径）不在 meta 内 → 不影响复验
  assert.equal(revalidateVerifyEvidence(meta, { ...meta, recorded_at: 'later', logPath: '/tmp/x.log' }).valid, true)
})

test('shouldAutoTickFromEvidence: 唯一权威 = items + sufficiency + meta 一致', () => {
  const plan = buildVerifyPlan({ checksConfig: { named: { command: 'node --test' } }, cwd: '/repo' })
  const meta = bindVerifyEvidenceMeta({ plan, head: 'abc' })
  const expectedItems = [
    { name: 'named', required: true },
    { name: 'inferred-test', required: false },
  ]
  const verifyPlan = {
    items: [
      { name: 'named', required: true, status: 'executed', exitCode: 0 },
      { name: 'inferred-test', required: false, status: 'executed', exitCode: 0 },
    ],
    expected_items: expectedItems,
    meta,
    sufficiency: 'sufficient',
  }
  assert.deepEqual(shouldAutoTickFromEvidence({ verifyPlan, metaNow: meta }), { ok: true, reasons: [] })
  // gate_summary 绿但 verify_plan 缺失 → 拒绝补勾
  const missing = shouldAutoTickFromEvidence({ verifyPlan: null, metaNow: meta })
  assert.equal(missing.ok, false)
  assert.ok(missing.reasons.includes('verify_plan_missing'))
  // required 失败
  const failed = shouldAutoTickFromEvidence({
    verifyPlan: { ...verifyPlan, items: [{ name: 'named', required: true, status: 'failed', exitCode: 1 }] },
    metaNow: meta,
  })
  assert.equal(failed.ok, false)
  assert.ok(failed.reasons.some((r) => r.startsWith('required_item_failed')))
  // 非 required（inferred）项失败同样不得补勾（B-01）
  const inferredFailed = shouldAutoTickFromEvidence({
    verifyPlan: {
      ...verifyPlan,
      items: [
        { name: 'named', required: true, status: 'executed', exitCode: 0 },
        { name: 'inferred-test', required: false, status: 'failed', exitCode: 1 },
      ],
    },
    metaNow: meta,
  })
  assert.equal(inferredFailed.ok, false)
  assert.ok(inferredFailed.reasons.some((r) => r === 'item_failed:inferred-test'))
  // sufficiency 不充分
  const insufficient = shouldAutoTickFromEvidence({ verifyPlan: { ...verifyPlan, sufficiency: 'insufficient' }, metaNow: meta })
  assert.equal(insufficient.ok, false)
  assert.ok(insufficient.reasons.includes('sufficiency_insufficient'))
  // 四元组漂移
  const drifted = shouldAutoTickFromEvidence({ verifyPlan, metaNow: { ...meta, planHash: 'drift' } })
  assert.equal(drifted.ok, false)
  assert.ok(drifted.reasons.includes('meta_drift:planHash'))
})

test('config: checks 段 schema 注册与 renderExample token；validate 校验命令/超时/形态', () => {
  const keys = flatKeys()
  const cmdKey = keys.find((k) => k.path === 'checks.<name>.command')
  assert.ok(cmdKey, 'checks.<name>.command 已注册')
  assert.equal(cmdKey.status, 'live')
  assert.ok(cmdKey.readers.length > 0)
  const timeoutKey = keys.find((k) => k.path === 'checks.<name>.timeout_ms')
  assert.ok(timeoutKey, 'checks.<name>.timeout_ms 已注册')
  const ex = renderExample()
  assert.ok(/^# checks:/m.test(ex), 'renderExample 含 checks 段')
  for (const token of ['command', 'cwd', 'timeout_ms', 'env', 'repo']) {
    assert.ok(ex.includes(token), `renderExample 含 ${token} token`)
  }
  const ok = validateLocalYamlContent('checks:\n  build:\n    command: npm run build\n    cwd: frontend\n    timeout_ms: 300000\n    env:\n      NODE_ENV: production\n    repo: main\n')
  assert.deepEqual(ok.errors, [])
  assert.deepEqual(ok.warnings, [])
  const miss = validateLocalYamlContent('checks:\n  build:\n    cwd: frontend\n')
  assert.ok(miss.errors.some((e) => e.includes('checks.build.command')), JSON.stringify(miss.errors))
  const zero = validateLocalYamlContent('checks:\n  build:\n    command: x\n    timeout_ms: 0\n')
  assert.ok(zero.errors.some((e) => e.includes('timeout_ms')))
  const abc = validateLocalYamlContent('checks:\n  build:\n    command: x\n    timeout_ms: "abc"\n')
  assert.ok(abc.errors.some((e) => e.includes('timeout_ms')))
  const badEnv = validateLocalYamlContent('checks:\n  build:\n    command: x\n    env: nope\n')
  assert.ok(badEnv.errors.some((e) => e.includes('env')))
  const arr = validateLocalYamlContent('checks:\n  - command: x\n')
  assert.ok(arr.errors.some((e) => e.includes('checks')))
  // 未配置 checks 的既有 local.yaml 校验输出零 errors（零回归）
  const plain = validateLocalYamlContent('project:\n  type: generic\ncommands:\n  test: node exit0.js\n')
  assert.equal(plain.errors.length, 0, JSON.stringify(plain.errors))
})

test('verifyPlanRunnerAdapter: 单次 runQuickTestLintGate 调用按项映射 test/lint 证据', async () => {
  let calls = 0
  const gate = {
    action: 'pass', failed: [], reason: 'ok',
    test: { status: 'passed', command: 'node --test', durationMs: 10, exitCode: 0 },
    lint: { status: 'passed', command: 'node lint', durationMs: 5, exitCode: 0 },
  }
  const adapter = verifyPlanRunnerAdapter({
    cwd: '/repo', specBase: '/repo/.sillyspec', changedFiles: ['src/a.js'], changeName: 'demo',
    impl: async () => { calls++; return gate },
  })
  let seenGate = null
  const adapter2 = verifyPlanRunnerAdapter({ impl: async () => gate, onGate: (g) => { seenGate = g } })
  const t = await adapter({ name: 'test' })
  const l = await adapter({ name: 'lint' })
  assert.equal(calls, 1, '同计划 test/lint 共用一次底层调用')
  assert.equal(t.exitCode, 0)
  assert.equal(l.exitCode, 0)
  assert.equal(t.command, 'node --test')
  assert.equal(l.command, 'node lint')
  assert.equal(typeof t.durationMs, 'number')
  assert.equal(l.durationMs, 5)
  await adapter2({ name: 'test' })
  assert.equal(seenGate, gate)
  // 失败映射
  const failAdapter = verifyPlanRunnerAdapter({
    impl: async () => ({
      action: 'fail', failed: ['test'],
      test: { status: 'failed', exitCode: 1, durationMs: 7, outputTail: 'boom' },
      lint: { status: 'passed', exitCode: 0, durationMs: 1 },
    }),
  })
  const tf = await failAdapter({ name: 'test' })
  assert.equal(tf.exitCode, 1)
  assert.ok(String(tf.output).includes('boom'))
  // skip 门（无 test/lint 记录）→ P0-1：保留 skipped（不得伪造 executed / exitCode 0）
  const skipAdapter = verifyPlanRunnerAdapter({ impl: async () => ({ action: 'skip', reason: '纯 doc', test: null, lint: null }) })
  const sk = await skipAdapter({ name: 'test' })
  assert.equal(sk.status, 'skipped')
  assert.equal(sk.exitCode, null)
  assert.equal(t.status, 'executed')
  assert.equal(tf.status, 'failed')
})

test('runVerifyPlan: runner 接收已执行证据上下文（混合通道 gate 预计算用）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vp-ctx-'))
  try {
    const plan = buildVerifyPlan({
      checksConfig: { shell: { command: 'node --version' } },
      inferred: [{ name: 'test', command: 'node -e "process.exit(0)"' }],
      cwd: dir,
    })
    let seenCtx = null
    const ev = await runVerifyPlan(plan, {
      cwd: dir, changeName: 'demo',
      runner: async (item, ctx) => {
        seenCtx = ctx
        return { exitCode: 0, status: 'executed', output: 'ok', durationMs: 1, command: item.command }
      },
    })
    assert.equal(ev.length, 2)
    assert.ok(seenCtx && Array.isArray(seenCtx.evidence), 'runner 第二参须含 evidence 数组')
    assert.ok(seenCtx.evidence.some((e) => e.name === 'shell' && e.status === 'executed'), 'adapter 调用时已有 shell 证据')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('verifyPlanRunnerAdapter.ensureGate: 零 runner 调用仍执行底层 gate 并复用缓存（侧门不得静默跳过）', async () => {
  let calls = 0
  let seenOpts = null
  let seenGate = null
  const gate = {
    action: 'fail', failed: ['metrics'], reason: 'metrics fail',
    test: { status: 'skipped', reason: 'skip' }, lint: { status: 'skipped', reason: 'skip' },
  }
  const adapter = verifyPlanRunnerAdapter({
    cwd: '/repo', specBase: '/repo/.sillyspec', changedFiles: ['src/a.js'], changeName: 'demo',
    impl: async (opts) => { calls++; seenOpts = opts; return gate },
    onGate: (g) => { seenGate = g },
  })
  assert.equal(typeof adapter.ensureGate, 'function', '适配器须提供 ensureGate')
  const roles = { test: { status: 'skipped', reason: 'test skip' }, lint: { status: 'skipped', reason: 'lint skip' } }
  const got = await adapter.ensureGate({ precomputedRoles: roles })
  assert.equal(got, gate)
  assert.equal(calls, 1)
  assert.equal(seenGate, gate)
  assert.deepEqual(seenOpts.precomputedRoles, roles, 'precomputedRoles 须透传到底层 gate')
  await adapter.ensureGate()
  assert.equal(calls, 1, '重复 ensureGate 复用同一次底层调用')
})

test('archive 指纹: checks 段缺席不变 / 在场并入；passed 幂等闸对新增 checks 失配', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vp-arch-'))
  try {
    const specBase = join(dir, '.sillyspec')
    mkdirSync(specBase, { recursive: true })
    const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe' })
    git('init', '-q')
    git('config', 'user.email', 't@t')
    git('config', 'user.name', 't')
    writeFileSync(join(dir, 'a.txt'), 'a')
    git('add', '-A')
    git('commit', '-q', '-m', 'init')
    writeFileSync(join(specBase, 'local.yaml'), 'commands:\n  test: node --test\n')
    const fp1 = computeQualityScanFingerprint({ cwd: dir, specBase })
    const pk1 = computeQualityScanPassedKey({ cwd: dir, specBase })
    assert.equal(typeof fp1, 'string')
    assert.equal(typeof pk1, 'string')
    writeFileSync(join(specBase, 'local.yaml'), 'commands:\n  test: node --test\nchecks:\n  build:\n    command: npm run build\n')
    const fp2 = computeQualityScanFingerprint({ cwd: dir, specBase })
    const pk2 = computeQualityScanPassedKey({ cwd: dir, specBase })
    assert.notEqual(fp1, fp2, '新增 checks 段 → 指纹失配')
    assert.notEqual(pk1, pk2, 'passedKey 随指纹失配')
    // 回到无 checks 配置 → 指纹回到原值（缺席时哈希输入逐字不变）
    writeFileSync(join(specBase, 'local.yaml'), 'commands:\n  test: node --test\n')
    assert.equal(computeQualityScanFingerprint({ cwd: dir, specBase }), fp1)
    // passed 记录在场（基于旧 passedKey）→ 新增 checks 后复用闸失配（不复用 → 必执行 named）
    const rec = { testResult: { status: 'passed' }, passedKey: pk1, usedSnapshot: false }
    const verdict = shouldReuseLastPassedScan({ lastRecord: rec, currentPassedKey: pk2, plannedSnapshot: false })
    assert.equal(verdict.reuse, false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('archive 首步门 checks：named 项非零失败 → 阻断（FR-03 强制不静默降级）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vp-gate-'))
  try {
    const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe' })
    git('init', '-q')
    git('config', 'user.email', 't@t')
    git('config', 'user.name', 't')
    writeFileSync(join(dir, 'exit0.js'), 'process.exit(0)\n')
    writeFileSync(join(dir, 'exit1.js'), 'process.exit(1)\n')
    writeFileSync(join(dir, 'README.md'), 'init\n')
    git('add', '-A')
    git('commit', '-q', '-m', 'init')
    const specBase = join(dir, '.sillyspec')
    mkdirSync(join(specBase, 'changes', 'c1'), { recursive: true })
    writeFileSync(join(specBase, 'local.yaml'), 'commands:\n  test: node exit0.js\n  lint: node exit0.js\nchecks:\n  smoke:\n    command: node exit1.js\n    required: true\n')
    writeFileSync(join(dir, 'exit0.js'), 'process.exit(0)\n// touched\n')
    const { runArchiveCloseGate } = await import('../src/run/archive-quality-scan.js')
    await assert.rejects(
      () => runArchiveCloseGate({ cwd: dir, specBase, changeName: 'c1', platformOpts: {} }),
      (e) => /显式验证项（checks）失败|smoke/.test(String(e.message)),
    )
  } finally {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ }
  }
})

test('evaluateVerifyEvidence: 统一证据判定（有效/失败/损坏/零执行·全 skipped/不充分/meta 漂移）', () => {
  const meta = { planHash: 'p', codeVersion: { head: 'h', patchSha256: null, dirtyFaceHash: null }, anchorHash: 'a', checksConfigHash: 'c' }
  const expectedOf = (items) => items.filter(Boolean).map((it) => ({ name: it.name, required: it.required === true }))
  const vpOf = (items, extra = {}) => ({ items, expected_items: expectedOf(items), meta, sufficiency: 'sufficient', ...extra })
  const okItems = [{ name: 'build', required: true, status: 'executed', exitCode: 0 }]
  assert.equal(evaluateVerifyEvidence({ verifyPlan: vpOf(okItems) }).ok, true)
  // 一红一绿 / failed 项
  const failed = evaluateVerifyEvidence({ verifyPlan: vpOf([...okItems, { name: 'lint', required: false, status: 'failed', exitCode: 1 }]) })
  assert.equal(failed.ok, false)
  assert.ok(failed.reasons.some((r) => r === 'item_failed:lint'))
  // 全 skipped / 零执行（不得充分）
  const skipped = evaluateVerifyEvidence({ verifyPlan: vpOf([{ name: 'test', required: false, status: 'skipped', exitCode: null }, { name: 'lint', required: false, status: 'skipped', exitCode: null }]) })
  assert.equal(skipped.ok, false)
  assert.ok(skipped.reasons.includes('sufficiency_insufficient'))
  // required 项 skipped
  const reqSkip = evaluateVerifyEvidence({ verifyPlan: vpOf([{ name: 'build', required: true, status: 'skipped', exitCode: null }]) })
  assert.equal(reqSkip.ok, false)
  assert.ok(reqSkip.reasons.some((r) => r.startsWith('required_item_failed')))
  // 损坏 items（非对象/非法状态）
  assert.equal(evaluateVerifyEvidence({ verifyPlan: vpOf([null]) }).ok, false)
  assert.ok(evaluateVerifyEvidence({ verifyPlan: vpOf([{ name: 'x', status: 'weird' }]) }).reasons.some((r) => r.startsWith('item_corrupt')))
  // meta 缺失 / 漂移
  assert.ok(evaluateVerifyEvidence({ verifyPlan: vpOf(okItems, { meta: {} }) }).reasons.includes('meta_missing'))
  const drift = evaluateVerifyEvidence({ verifyPlan: vpOf(okItems), metaNow: { ...meta, planHash: 'p2' } })
  assert.equal(drift.ok, false)
  assert.ok(drift.reasons.includes('meta_drift:planHash'))
  // shouldAutoTickFromEvidence 消费同一判定：全 skipped 不补勾
  assert.equal(shouldAutoTickFromEvidence({ verifyPlan: vpOf([{ name: 'test', required: false, status: 'skipped', exitCode: null }]), metaNow: meta }).ok, false)
})

test('computeCodeDirtyFace: 同路径文件内容变化 → 指纹变化（不只用路径列表）；文档面不计入', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vp-dirty-'))
  try {
    const git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'pipe' })
    git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't')
    writeFileSync(join(dir, 'a.js'), 'const a = 0\n')
    writeFileSync(join(dir, 'doc.md'), '# d\n')
    git('add', 'a.js', 'doc.md'); git('commit', '-q', '-m', 'init')
    const clean = computeCodeDirtyFace({ cwd: dir })
    assert.equal(clean.dirtyFaceHash.length, 64)
    writeFileSync(join(dir, 'a.js'), 'const a = 1\n')
    const h1 = computeCodeDirtyFace({ cwd: dir }).dirtyFaceHash
    assert.notEqual(h1, clean.dirtyFaceHash, 'dirty 文件内容进入指纹')
    writeFileSync(join(dir, 'a.js'), 'const a = 2\n')
    const h2 = computeCodeDirtyFace({ cwd: dir }).dirtyFaceHash
    assert.notEqual(h2, h1, '同路径二次修改 → 指纹再次变化')
    // .md 文档变化不进代码面指纹
    writeFileSync(join(dir, 'doc.md'), '# changed\n')
    assert.equal(computeCodeDirtyFace({ cwd: dir }).dirtyFaceHash, h2)
  } finally {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ }
  }
})

test('resolveChecksSelection: 能力定义 vs 本次选择 vs required 强制项；未选择不生效', () => {
  const cfg = {
    build: { command: 'npm run build' },
    unused: { command: 'npm run other' },
    smoke: { command: 'node smoke.js', required: true },
  }
  const sel = resolveChecksSelection({ checksConfig: cfg, selectedNames: ['build'] })
  assert.deepEqual(sel.errors, [])
  assert.deepEqual(Object.keys(sel.effective).sort(), ['build', 'smoke'])
  assert.ok(!('unused' in sel.effective), '未选择且非强制项不得隐式进入计划')
  const bad = resolveChecksSelection({ checksConfig: cfg, selectedNames: ['ghost'] })
  assert.ok(bad.errors.some((e) => e.includes('--check ghost')))
  const badMandatory = resolveChecksSelection({ checksConfig: { x: { command: '', required: true } }, selectedNames: [] })
  assert.ok(badMandatory.errors.some((e) => e.includes('checks.x')))
})

test('resolveVerifyInferredEntries: full/skip 解析实际命令与跳过状态（零执行不伪造命令）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vp-resolve-'))
  try {
    const specBase = join(dir, '.sillyspec')
    mkdirSync(specBase, { recursive: true })
    writeFileSync(join(dir, 'check.cjs'), 'process.exit(0)\n')
    writeFileSync(join(specBase, 'local.yaml'), 'test_strategy: full\ncommands:\n  test: "node check.cjs build"\n  lint: "node check.cjs lint"\n')
    const full = resolveVerifyInferredEntries({ cwd: dir, specBase, changeName: 'c' })
    const t = full.find((e) => e.name === 'test')
    const l = full.find((e) => e.name === 'lint')
    assert.equal(t.command, 'node check.cjs build')
    assert.equal(l.command, 'node check.cjs lint')
    assert.equal(t.presetStatus, undefined)
    writeFileSync(join(specBase, 'local.yaml'), 'test_strategy: skip\ncommands:\n  test: "node check.cjs build"\n')
    const skipped = resolveVerifyInferredEntries({ cwd: dir, specBase, changeName: 'c' })
    const ts = skipped.find((e) => e.name === 'test')
    assert.equal(ts.presetStatus, 'skipped')
    assert.ok(/skip/i.test(String(ts.presetReason)))
    const ls = skipped.find((e) => e.name === 'lint')
    assert.equal(ls.presetStatus, 'skipped', '未配 commands.lint → skipped 不得造 executed')
    // skip 条目走 runVerifyPlan → 真实 skipped（不充分）
    const plan = buildVerifyPlan({ inferred: skipped, checksConfig: {}, adHoc: [], cwd: dir })
    const ev = await runVerifyPlan(plan, { cwd: dir, changeName: 'c' })
    assert.ok(ev.every((e) => e.status === 'skipped'))
    assert.equal(assessVerifySufficiency(ev).sufficient, false)
  } finally {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ }
  }
})

test('config: checks.<name>.required 落 schema 且类型校验（非布尔报错）', () => {
  const keys = flatKeys()
  assert.ok(keys.some((k) => k.path === 'checks.<name>.required' && k.type === 'boolean'), 'checks.<name>.required 已注册')
  const bad = validateLocalYamlContent('checks:\n  build:\n    command: x\n    required: yes-please\n')
  assert.ok(bad.errors.some((e) => e.includes('checks.build.required')), JSON.stringify(bad.errors))
  const ok = validateLocalYamlContent('checks:\n  build:\n    command: x\n    required: true\n')
  assert.deepEqual(ok.errors, [])
})

test('P0-2 r3 反例：evaluateVerifyEvidence 逐项对账当前预期计划——缺失/重复/替换/required 降级/身份不匹配一律拒绝', () => {
  const plan = buildVerifyPlan({
    checksConfig: {
      build: { command: 'node build.js' },
      second: { command: 'node second.js' },
    },
    cwd: '/repo',
  })
  const meta = bindVerifyEvidenceMeta({ plan, head: 'h', patchSha256: null, dirtyFaceHash: 'd', anchorHash: 'a', checksConfigHash: 'c' })
  const ev = plan.items.map((it) => ({ ...it, status: 'executed', exitCode: 0, durationMs: 1, outputSha256: null, logPath: null }))
  const evalWith = (items, expectedPlan = plan) => evaluateVerifyEvidence({
    verifyPlan: { items, meta, sufficiency: 'sufficient' },
    metaNow: meta,
    expectedPlan,
  })
  assert.equal(evalWith(ev).ok, true, '完整匹配的预期计划与证据有效')
  const miss = evalWith(ev.filter((x) => x.name !== 'second'))
  assert.equal(miss.ok, false, '缺失强制项必须拒绝')
  assert.ok(miss.reasons.some((r) => /second|missing/.test(r)), JSON.stringify(miss.reasons))
  const dup = evalWith([ev[0], ev[0]])
  assert.equal(dup.ok, false, '重复项必须拒绝')
  assert.ok(dup.reasons.some((r) => /duplicate|second/.test(r)), JSON.stringify(dup.reasons))
  const replaced = evalWith([ev[0], { ...ev[0], name: 'second' }])
  assert.equal(replaced.ok, false, '替换项必须拒绝')
  const downgraded = evalWith(ev.map((x) => x.name === 'second' ? { ...x, required: false } : x))
  assert.equal(downgraded.ok, false, 'required 降级必须拒绝')
  assert.ok(downgraded.reasons.some((r) => /required|second/.test(r)), JSON.stringify(downgraded.reasons))
  const identity = evalWith(ev.map((x) => x.name === 'second' ? { ...x, command: 'node evil.js' } : x))
  assert.equal(identity.ok, false, '证据身份不匹配必须拒绝')
  const expectedErrs = evalWith(ev, { ...plan, errors: ['checks.bad 不可解析'] })
  assert.equal(expectedErrs.ok, false, '预期计划含错误必须拒绝')
  const vpSnap = { items: ev, meta, sufficiency: 'sufficient', expected_items: plan.items.map((it) => ({ ...it })) }
  assert.equal(evaluateVerifyEvidence({ verifyPlan: vpSnap, metaNow: meta }).ok, true, '持久化 expected_items 可用于无上游计划上下文')
  assert.equal(evaluateVerifyEvidence({ verifyPlan: { ...vpSnap, items: vpSnap.items.slice(1) }, metaNow: meta }).ok, false, '持久化 expected_items 对账缺失项')
  assert.equal(evaluateVerifyEvidence({ verifyPlan: { items: ev, meta, sufficiency: 'sufficient' }, metaNow: meta }).ok, false, '无预期计划快照不得放行')
})

// ───────────────────────── 2026-12-25-agent-efficiency-review-fix FR-03：depsHash 入 meta 并入对账（D-005@v2） ─────────────────────────

test('FR-03 bindVerifyEvidenceMeta(depsHash) 写入 meta；compareVerifyEvidenceMeta depsHash 分量：stored 缺席=漂移、在场相等=通过、不等=漂移', async () => {
  const VP = await import('../src/verify-plan.js')
  const FS = await import('../src/flow-state.js')
  const { compareVerifyEvidenceMeta } = FS
  assert.equal(typeof VP.computeDepsFingerprint, 'function', 'computeDepsFingerprint 导出在场')
  const m1 = VP.bindVerifyEvidenceMeta({ plan: [], head: 'h', dirtyFaceHash: 'd', anchorHash: 'a', checksConfigHash: 'c', depsHash: 'd1' })
  assert.equal(m1.depsHash, 'd1', 'depsHash 写入 meta')
  const m2 = VP.bindVerifyEvidenceMeta({ plan: [], head: 'h', dirtyFaceHash: 'd', anchorHash: 'a', checksConfigHash: 'c', depsHash: 'd1' })
  assert.equal(compareVerifyEvidenceMeta(m2, m1).valid, true, 'depsHash 相等 → 通过')
  const old = { ...m1 }; delete old.depsHash
  const r = compareVerifyEvidenceMeta(m2, old)
  assert.equal(r.valid, false); assert.ok(r.drift.includes('depsHash'), `stored 缺席=漂移 fail-closed（drift=${JSON.stringify(r.drift)}）`)
  const m3 = { ...m1, depsHash: 'd2' }
  assert.equal(compareVerifyEvidenceMeta(m3, m1).valid, false, 'depsHash 不等=漂移')
  // computeDepsFingerprint：无清单 → 'none'；有清单随内容变化
  const dir = mkdtempSync(join(tmpdir(), 'deps-'))
  try {
    assert.equal(VP.computeDepsFingerprint({ cwd: dir }), 'none', '无依赖清单 → none')
    writeFileSync(join(dir, 'package.json'), '{"name":"x"}')
    const f1 = VP.computeDepsFingerprint({ cwd: dir })
    assert.notEqual(f1, 'none')
    writeFileSync(join(dir, 'package.json'), '{"name":"y"}')
    assert.notEqual(VP.computeDepsFingerprint({ cwd: dir }), f1, '清单内容变化 → 指纹变化')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
