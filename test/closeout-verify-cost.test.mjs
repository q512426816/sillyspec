/**
 * 收口验证成本治理测试（2026-12-30-closeout-verify-cost）：
 *   FR-01 link-farm 快照缓存（命中/失效/损坏/并发）
 *   FR-03 基线-only 对照缓存（命中/失效/unavailable 不缓存）
 *   FR-04 分段计时（gate.timing + close-trace 上报）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { createVerificationInput } from '../src/run/verify-input.js'
import {
  computeLinkFarmCacheKey, lookupLinkFarmCache, linkFarmCacheRoot, makeLinkFarmBuildDir, commitLinkFarmCache,
} from '../src/run/link-farm-cache.js'
import {
  computeBaselineControlKey, readBaselineControlCache, writeBaselineControlCache, baselineControlCacheRoot,
} from '../src/run/baseline-control-cache.js'
import { noteVerifyTiming, noteVerifyCache, startCloseTrace } from '../src/close-trace.js'
import { runQuickTestLintGate } from '../src/run/quick-audit.js'

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr || r.stdout}`)
  return String(r.stdout || '')
}

function write(root, rel, content) {
  const abs = join(root, rel)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, content)
}

/** 构造 symlink-store 布局的 git 夹具仓（node_modules/pkg-a 为指向 .pnpm 内真实目录的链接）。 */
function makeSymlinkStoreRepo({ lock = 'lockfileVersion: 9\n', extraEntry = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ss-lfc-'))
  git(root, ['init', '-q'])
  git(root, ['config', 'user.email', 't@t'])
  git(root, ['config', 'user.name', 't'])
  git(root, ['config', 'core.autocrlf', 'false'])
  write(root, '.gitignore', '.sillyspec/\nnode_modules/\n')
  write(root, 'package.json', JSON.stringify({ name: 'lfc-fx', type: 'module', dependencies: { 'pkg-a': '1.0.0' } }))
  write(root, 'pnpm-lock.yaml', lock)
  write(root, 'src/a.js', 'export const a = 1\n')
  // symlink-store：node_modules/pkg-a → .pnpm/pkg-a@1.0.0/node_modules/pkg-a（真实目录）
  const realPkg = join(root, 'node_modules', '.pnpm', 'pkg-a@1.0.0', 'node_modules', 'pkg-a')
  mkdirSync(realPkg, { recursive: true })
  writeFileSync(join(realPkg, 'package.json'), JSON.stringify({ name: 'pkg-a', version: '1.0.0', main: 'index.js' }))
  writeFileSync(join(realPkg, 'index.js'), 'module.exports = { ok: true }\n')
  symlinkSync(realPkg, join(root, 'node_modules', 'pkg-a'), 'junction')
  if (extraEntry) mkdirSync(join(root, 'node_modules', 'extra'), { recursive: true })
  git(root, ['add', '-A'])
  git(root, ['commit', '-q', '-m', 'baseline'])
  const base = git(root, ['rev-parse', 'HEAD']).trim()
  return { root, base, runtimeRoot: join(root, '.sillyspec', '.runtime') }
}

function cleanup(root) {
  try { rmSync(root, { recursive: true, force: true }) } catch { /* Windows junction 残端 best-effort */ }
}

test('FR-01 link-farm 缓存：同 key 第二次构建命中复用且快照可解析依赖', () => {
  const repo = makeSymlinkStoreRepo()
  try {
    const mk = () => createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js'], ownership: null, runtimeRoot: repo.runtimeRoot,
    })
    const vi1 = mk()
    assert.equal(vi1.ok, true, vi1.reasons ? vi1.reasons.join('；') : 'snapshot build failed')
    assert.equal(vi1.layout, 'symlink-store')
    assert.equal(vi1.linkFarmCache.misses, 1)
    assert.equal(vi1.linkFarmCache.hits, 0)
    vi1.cleanup()
    const vi2 = mk()
    assert.equal(vi2.ok, true, vi2.reasons ? vi2.reasons.join('；') : 'snapshot build failed')
    assert.equal(vi2.linkFarmCache.hits, 1, '同 key 第二轮应命中缓存')
    assert.equal(vi2.linkFarmCache.misses, 0)
    assert.ok(existsSync(join(vi2.snapshotRoot, 'node_modules', 'pkg-a', 'index.js')), '缓存复用的快照可解析依赖')
    vi2.cleanup()
  } finally {
    cleanup(repo.root)
  }
})

test('FR-01 link-farm 缓存：lockfile/顶层条目变化即失效重建', () => {
  const repo = makeSymlinkStoreRepo()
  try {
    const key1 = computeLinkFarmCacheKey({ cwd: repo.root, envRel: 'node_modules' })
    const vi1 = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js'], ownership: null, runtimeRoot: repo.runtimeRoot })
    assert.equal(vi1.ok, true)
    const miss1 = vi1.linkFarmCache.misses
    vi1.cleanup()
    assert.equal(miss1, 1)
    // lockfile 内容变化 → key 变化 → miss 重建
    writeFileSync(join(repo.root, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n# changed\n')
    const key2 = computeLinkFarmCacheKey({ cwd: repo.root, envRel: 'node_modules' })
    assert.notEqual(key2, key1, 'lockfile 变化应改变 key')
    const vi2 = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js'], ownership: null, runtimeRoot: repo.runtimeRoot })
    assert.equal(vi2.ok, true)
    assert.equal(vi2.linkFarmCache.hits, 0, 'lockfile 变化后不得命中旧缓存')
    assert.equal(vi2.linkFarmCache.misses, 1)
    vi2.cleanup()
    // 顶层条目变化 → key 变化
    mkdirSync(join(repo.root, 'node_modules', 'extra'), { recursive: true })
    const key3 = computeLinkFarmCacheKey({ cwd: repo.root, envRel: 'node_modules' })
    assert.notEqual(key3, key2, '顶层条目变化应改变 key')
  } finally {
    cleanup(repo.root)
  }
})

test('FR-01 link-farm 缓存：损坏缓存自动废弃重建', () => {
  const repo = makeSymlinkStoreRepo()
  try {
    const mk = () => createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js'], ownership: null, runtimeRoot: repo.runtimeRoot,
    })
    const vi1 = mk()
    assert.equal(vi1.ok, true)
    vi1.cleanup()
    const key = computeLinkFarmCacheKey({ cwd: repo.root, envRel: 'node_modules' })
    const root = linkFarmCacheRoot(repo.runtimeRoot)
    const metaPath = join(root, `${key.slice(0, 16)}.json`)
    assert.ok(existsSync(metaPath), '缓存元数据应已落位')
    // 损坏 1：删元数据 → lookup miss
    rmSync(metaPath, { force: true })
    const look1 = lookupLinkFarmCache({ runtimeRoot: repo.runtimeRoot, key, srcDir: join(repo.root, 'node_modules') })
    assert.equal(look1.hit, false)
    // 重建成功（miss 后自动落位）
    const vi2 = mk()
    assert.equal(vi2.ok, true, vi2.reasons ? vi2.reasons.join('；') : '')
    assert.equal(vi2.linkFarmCache.misses, 1)
    vi2.cleanup()
    // 损坏 2：删缓存目录内抽样条目 → lookup miss → 再次重建
    const cachedDir = join(root, key.slice(0, 16))
    rmSync(join(cachedDir, 'pkg-a'), { recursive: true, force: true })
    const look2 = lookupLinkFarmCache({ runtimeRoot: repo.runtimeRoot, key, srcDir: join(repo.root, 'node_modules') })
    assert.equal(look2.hit, false, '缓存内容缺失应判 miss')
    const vi3 = mk()
    assert.equal(vi3.ok, true)
    assert.equal(vi3.linkFarmCache.misses, 1)
    vi3.cleanup()
    const vi4 = mk()
    assert.equal(vi4.ok, true)
    assert.equal(vi4.linkFarmCache.hits, 1, '重建后下一轮应命中')
    vi4.cleanup()
  } finally {
    cleanup(repo.root)
  }
})

test('FR-01 link-farm 缓存：并发同 key 构建均成功复用落位者', () => {
  const repo = makeSymlinkStoreRepo()
  try {
    const key = computeLinkFarmCacheKey({ cwd: repo.root, envRel: 'node_modules' })
    const srcDir = join(repo.root, 'node_modules')
    const entries = readdirSync(srcDir)
    const fill = (dir) => {
      for (const name of entries) symlinkSync(join(srcDir, name), join(dir, name), 'junction')
    }
    const b1 = makeLinkFarmBuildDir(repo.runtimeRoot)
    const b2 = makeLinkFarmBuildDir(repo.runtimeRoot)
    fill(b1)
    fill(b2)
    const c1 = commitLinkFarmCache({ runtimeRoot: repo.runtimeRoot, key, builtDir: b1, entries, srcDir })
    const c2 = commitLinkFarmCache({ runtimeRoot: repo.runtimeRoot, key, builtDir: b2, entries, srcDir })
    assert.equal(c1.ok, true)
    assert.equal(c2.ok, true)
    assert.equal(c2.reused, true, '并发输家应复用已落位者')
    assert.equal(c2.dir, c1.dir)
    const look = lookupLinkFarmCache({ runtimeRoot: repo.runtimeRoot, key, srcDir })
    assert.equal(look.hit, true)
  } finally {
    cleanup(repo.root)
  }
})

test('FR-03 基线对照缓存：同 key 命中不重跑', () => {
  const repo = makeSymlinkStoreRepo()
  try {
    const key = computeBaselineControlKey({ baselineCommit: repo.base, kinds: ['test'], faceFiles: ['src/a.js'], specBase: join(repo.root, '.sillyspec'), cwd: repo.root })
    assert.equal(readBaselineControlCache({ runtimeRoot: repo.runtimeRoot, key }).hit, false, '初始无缓存')
    const w = writeBaselineControlCache({
      runtimeRoot: repo.runtimeRoot, key,
      result: { status: 'failed', signatures: ['test:x', 'test:y'], parseable: true, reason: 'failed' },
    })
    assert.equal(w.written, true)
    assert.ok(existsSync(join(baselineControlCacheRoot(repo.runtimeRoot), `${key.slice(0, 16)}.json`)), '缓存条目落位到 runtimeRoot/cache/baseline-control')
    const r = readBaselineControlCache({ runtimeRoot: repo.runtimeRoot, key })
    assert.equal(r.hit, true)
    assert.equal(r.result.status, 'failed')
    assert.deepEqual(r.result.signatures, ['test:x', 'test:y'])
    // 不同 key 不命中
    assert.equal(readBaselineControlCache({ runtimeRoot: repo.runtimeRoot, key: 'ffffffffffffffff' }).hit, false)
  } finally {
    cleanup(repo.root)
  }
})

test('FR-03 基线对照缓存：基线/命令/face 变化即失效', () => {
  const repo = makeSymlinkStoreRepo()
  try {
    write(repo.root, '.sillyspec/local.yaml', 'commands:\n  lint: node lint.mjs\n')
    const base = { baselineCommit: repo.base, kinds: ['test'], faceFiles: ['src/a.js'], specBase: join(repo.root, '.sillyspec'), cwd: repo.root }
    const k0 = computeBaselineControlKey(base)
    assert.notEqual(computeBaselineControlKey({ ...base, baselineCommit: 'deadbeefdeadbeef' }), k0, '基线 sha 变化 → key 变化')
    assert.notEqual(computeBaselineControlKey({ ...base, kinds: ['test', 'lint'] }), k0, '对照项变化 → key 变化')
    assert.notEqual(computeBaselineControlKey({ ...base, faceFiles: ['src/a.js', 'src/b.js'] }), k0, 'face 变化 → key 变化')
    write(repo.root, '.sillyspec/local.yaml', 'commands:\n  lint: node lint2.mjs\n')
    assert.notEqual(computeBaselineControlKey(base), k0, 'local.yaml（命令配置）变化 → key 变化')
    writeFileSync(join(repo.root, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n# lock changed\n')
    assert.notEqual(computeBaselineControlKey(base), k0, 'lockfile 变化 → key 变化')
  } finally {
    cleanup(repo.root)
  }
})

test('FR-03 基线对照缓存：unavailable/不可解析结果不缓存', () => {
  const repo = makeSymlinkStoreRepo()
  try {
    const key = computeBaselineControlKey({ baselineCommit: repo.base, kinds: ['lint'], faceFiles: [], specBase: join(repo.root, '.sillyspec'), cwd: repo.root })
    const w1 = writeBaselineControlCache({ runtimeRoot: repo.runtimeRoot, key, result: { status: 'unavailable', signatures: [], parseable: false, reason: 'x' } })
    assert.equal(w1.written, false)
    assert.equal(readBaselineControlCache({ runtimeRoot: repo.runtimeRoot, key }).hit, false)
    const w2 = writeBaselineControlCache({ runtimeRoot: repo.runtimeRoot, key, result: { status: 'failed', signatures: [], parseable: false, reason: 'x' } })
    assert.equal(w2.written, false)
    assert.equal(readBaselineControlCache({ runtimeRoot: repo.runtimeRoot, key }).hit, false)
    // passed 可缓存
    const w3 = writeBaselineControlCache({ runtimeRoot: repo.runtimeRoot, key, result: { status: 'passed', signatures: [], parseable: true, reason: '' } })
    assert.equal(w3.written, true)
    assert.equal(readBaselineControlCache({ runtimeRoot: repo.runtimeRoot, key }).hit, true)
  } finally {
    cleanup(repo.root)
  }
})

test('FR-04 close-trace 上报：noteVerifyTiming 在无活跃 trace 时不报错且 flush 后进入记录', () => {
  // 无活跃 trace：不抛错（入队后被裁剪/在下次 flush 收编）
  assert.doesNotThrow(() => { noteVerifyTiming('verify.noop', 12); noteVerifyCache('noopCache', 'hit') })
  const root = mkdtempSync(join(tmpdir(), 'ss-trace-'))
  try {
    const tracePath = join(root, 'trace.jsonl')
    const tr = startCloseTrace({ runtimeRoot: root, change: 'chg-trace-verify', entry: 'flow done', env: {}, tracePath })
    noteVerifyTiming('verify.test', 1234)
    noteVerifyTiming('verify.lint', 500)
    noteVerifyCache('baselineControlCache', 'hit', 'lint')
    tr.finish({ outcome: 'completed', exitCode: 0 })
    const lines = readFileSync(tracePath, 'utf8').trim().split('\n').filter(Boolean)
    const rec = JSON.parse(lines[lines.length - 1])
    assert.equal(rec.change, 'chg-trace-verify')
    assert.ok(rec.waits.some((w) => w.name === 'verify.test' && w.durMs === 1234), `waits 应含 verify.test：${JSON.stringify(rec.waits)}`)
    assert.ok(rec.waits.some((w) => w.name === 'verify.lint' && w.durMs === 500))
    assert.ok(rec.caches.some((c) => c.name === 'baselineControlCache' && c.status === 'hit'), `caches 应含 baselineControlCache：${JSON.stringify(rec.caches)}`)
  } finally {
    cleanup(root)
  }
})

const LINT_SCRIPT = `import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
function walk(d, out = []) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name)
    if (e.isDirectory()) walk(p, out); else out.push(p)
  }
  return out
}
const bad = []
try {
  for (const f of walk('src')) {
    const t = readFileSync(f, 'utf8')
    if (t.includes('DEADMARK')) bad.push(f)
  }
} catch {}
if (bad.length) { console.error('❌ 未引用导出 ' + bad.length); for (const f of bad) console.error('  - ' + f + ': export sym 零引用'); process.exit(1) }
console.log('lint ok')
`

function makeGateRepo({ baseline = {}, lint = true, testCmd = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ss-gate-cost-'))
  git(root, ['init', '-q'])
  git(root, ['config', 'user.email', 't@t'])
  git(root, ['config', 'user.name', 't'])
  git(root, ['config', 'core.autocrlf', 'false'])
  write(root, '.gitignore', '.sillyspec/\nnode_modules/\n')
  write(root, 'package.json', JSON.stringify({ type: 'module' }))
  if (lint) write(root, 'lint.mjs', LINT_SCRIPT)
  for (const [rel, content] of Object.entries(baseline)) write(root, rel, content)
  git(root, ['add', '-A'])
  git(root, ['commit', '-q', '-m', 'baseline'])
  const base = git(root, ['rev-parse', 'HEAD']).trim()
  const specBase = join(root, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  const yamlParts = []
  if (testCmd) yamlParts.push('test_strategy: full')
  yamlParts.push('commands:')
  if (testCmd) yamlParts.push(`  test: ${testCmd}`)
  yamlParts.push(`  lint: ${lint ? 'node lint.mjs' : 'unavailable'}`)
  writeFileSync(join(specBase, 'local.yaml'), yamlParts.join('\n') + '\n')
  return { root, base, specBase }
}

test('FR-04 分段计时：gate.timing 含快照构建/test/lint/基线对照耗时', async () => {
  const repo = makeGateRepo({
    baseline: { 'src/dead.js': 'export const dead = 1 // DEADMARK\n', 'src/base.js': 'export const base = 1\n' },
  })
  try {
    write(repo.root, 'src/own.js', 'export const own = 1\n')
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-cost-timing', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'pass', gate.reason)
    assert.equal(gate.attribution.verdict, 'B')
    assert.ok(gate.timing && typeof gate.timing === 'object', 'gate.timing 应存在')
    assert.equal(typeof gate.timing.snapshotBuildMs, 'number')
    assert.equal(typeof gate.timing.lintMs, 'number')
    assert.equal(typeof gate.timing.baselineControlMs, 'number', 'lint 判 B 需基线对照 → baselineControlMs 有值')
    assert.ok(gate.timing.lintMs >= 0 && gate.timing.baselineControlMs >= 0)
  } finally {
    cleanup(repo.root)
  }
})

test('FR-02/FR-03 联合：基线存量 lint 判 B 后 test 照常执行；第二轮基线对照缓存命中', async () => {
  const repo = makeGateRepo({
    baseline: {
      'src/dead.js': 'export const dead = 1 // DEADMARK\n',
      'src/base.js': 'export const base = 1\n',
      'test/base.test.mjs': "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('base ok', () => assert.equal(1, 1))\n",
    },
    testCmd: 'node --test',
  })
  try {
    write(repo.root, 'src/own.js', 'export const own = 1\n')
    write(repo.root, 'test/own.test.mjs', "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('own fails', () => assert.equal(1, 2))\n")
    const runOnce = () => runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js', 'test/own.test.mjs'], changeName: 'chg-cost-b-then-a', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    const g1 = await runOnce()
    // lint 判 B 放行 → test 照常执行并失败 → test 判 A → 合并整体 A 阻断
    assert.equal(g1.lint.status, 'failed')
    assert.equal(g1.lint.attributionAllowed, true, 'lint 判 B 应放行留痕')
    assert.equal(g1.lint.attributionVerdict, 'B')
    assert.equal(g1.test.status, 'failed', 'lint 判 B 后 test 必须照常执行')
    assert.equal(g1.action, 'fail')
    assert.equal(g1.attribution.verdict, 'A')
    assert.equal(g1.attribution.allowed, false)
    assert.ok(Array.isArray(g1.attribution.evidence.byKind ? Object.keys(g1.attribution.evidence.byKind) : []) && g1.attribution.evidence.byKind, '合并 attribution 应含 byKind 明细')
    assert.equal(g1.attribution.evidence.byKind.lint.verdict, 'B')
    assert.equal(g1.attribution.evidence.byKind.test.verdict, 'A')
    // 第二轮：基线对照缓存命中（lint/test 两 kind 同 key），不重跑基线对照
    const g2 = await runOnce()
    assert.equal(g2.attribution.verdict, 'A', '缓存命中后归属结论与首轮一致')
    assert.equal(g2.attribution.evidence.baselineCache, 'hit')
    assert.equal(g2.timing.baselineControlMs, 0, '缓存命中不重跑基线对照')
  } finally {
    cleanup(repo.root)
  }
})
