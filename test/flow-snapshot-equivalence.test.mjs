/**
 * flow-snapshot-equivalence.test.mjs — flow 读快照 A1–A8 等价性断言与夹具矩阵
 * （2026-12-30-flow-snapshot-dedup FR-02/FR-04/FR-05）。
 *
 * 夹具矩阵：staged/unstaged 混合、同路径不同内容、二进制、删除、重命名、未跟踪、并行变更声明（多会话争用）。
 * 对照口径：同一夹具上 SILLYSPEC_FLOW_SNAPSHOT=off（原精确路径）与默认开启（快照）两种模式的输出逐项相等；
 * 并以 GIT_TRACE2_EVENT 统计两模式 git 子进程次数（开启时严格更少）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveChangeOwnership } from '../src/change-ownership.js'
import { ownershipSnapshotSig } from '../src/flow-preflight.js'
import { commitAttributionForChange, listAmbiguousTokenCommits } from '../src/foreign-declared.js'
import { resolveLocalYaml } from '../src/config-cat.js'
import { buildFrozenPatch } from '../src/scope-audit.js'
import { detectAssertionRewrites } from '../src/semantic-guard.js'
import { collectDeletedFace } from '../src/flow-parity.js'
import { safeGit, readGitNameOnlyZ, readGitStatusZ } from '../src/git-helper.js'
import {
  beginFlowSnapshot, endFlowSnapshot, sharedHead, sharedStatusRaw, snapshotStatusZ,
  sharedDiffNameOnlyPaths, sharedNameStatusRaw, sharedDeletedPaths, noteFlowSnapshotSignature,
} from '../src/flow-snapshot.js'

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
}

function withEnv(overrides, fn) {
  const saved = {}
  for (const k of Object.keys(overrides)) { saved[k] = process.env[k]; if (overrides[k] === undefined) delete process.env[k]; else process.env[k] = overrides[k] }
  try { return fn() } finally {
    for (const k of Object.keys(overrides)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
  }
}

function startTrace() {
  const dir = mkdtempSync(join(tmpdir(), 'snap-eq-trace-'))
  const file = join(dir, 'trace.jsonl')
  const prev = process.env.GIT_TRACE2_EVENT
  process.env.GIT_TRACE2_EVENT = file
  return {
    count() {
      if (!existsSync(file)) return {}
      const out = {}
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        if (!line.trim()) continue
        let ev
        try { ev = JSON.parse(line) } catch { continue }
        if (ev && ev.event === 'cmd_name' && ev.name) out[ev.name] = (out[ev.name] || 0) + 1
      }
      return out
    },
    stop() {
      if (prev === undefined) delete process.env.GIT_TRACE2_EVENT
      else process.env.GIT_TRACE2_EVENT = prev
    },
  }
}

const CHANGE = '2026-12-30-snap-fixture'

/** 夹具仓：staged/unstaged 混合、同路径不同内容、二进制、删除、重命名、未跟踪、并行变更声明。 */
function makeFixture() {
  const cwd = mkdtempSync(join(tmpdir(), 'snap-eq-'))
  git(cwd, ['init', '-q'])
  git(cwd, ['config', 'user.email', 't@t'])
  git(cwd, ['config', 'user.name', 't'])
  mkdirSync(join(cwd, 'src'), { recursive: true })
  mkdirSync(join(cwd, 'test'), { recursive: true })
  writeFileSync(join(cwd, 'tracked.txt'), 'tracked\n')
  writeFileSync(join(cwd, 'keep.txt'), 'keep\n')
  writeFileSync(join(cwd, 'gone.txt'), 'gone\n')
  writeFileSync(join(cwd, 'old.txt'), 'old-name\n')
  writeFileSync(join(cwd, 'src', 'app.js'), 'export const a = 1\n')
  writeFileSync(join(cwd, 'test', 'assert.test.mjs'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('a', () => {\n  assert.equal(1, 1)\n  assert.ok(true)\n})\n")
  writeFileSync(join(cwd, 'test', 'plain.test.mjs'), "import assert from 'node:assert/strict'\nexport function f(x) {\n  return x + 1\n}\n")
  git(cwd, ['add', '.'])
  git(cwd, ['commit', '-q', '-m', 'base'])
  const base = git(cwd, ['rev-parse', 'HEAD'])
  // 提交窗口（base..HEAD）：重命名 + 删除 + 修改
  git(cwd, ['mv', 'old.txt', 'renamed.txt'])
  writeFileSync(join(cwd, 'src', 'app.js'), 'export const a = 2\nexport const b = 3\n')
  rmSync(join(cwd, 'gone.txt'))
  git(cwd, ['add', '-A'])
  git(cwd, ['commit', '-q', '-m', 'change commit'])
  // 工作区：staged/unstaged 混合（同路径不同内容：暂存态与工作区态不同）
  writeFileSync(join(cwd, 'tracked.txt'), 'staged-change\n')
  git(cwd, ['add', 'tracked.txt'])
  writeFileSync(join(cwd, 'tracked.txt'), 'unstaged-change\n')
  // 二进制（未跟踪）
  writeFileSync(join(cwd, 'bin.dat'), Buffer.from([0, 1, 2, 0, 255]))
  // 工作树删除
  rmSync(join(cwd, 'keep.txt'))
  // 未跟踪新文件
  writeFileSync(join(cwd, 'new-file.txt'), 'new\n')
  // 已暂存的新增测试文件（新增文件只有 + 行 → 不算断言重写）
  writeFileSync(join(cwd, 'test', 'staged-new.test.mjs'), "import assert from 'node:assert/strict'\nassert.equal(1, 1)\n")
  git(cwd, ['add', 'test/staged-new.test.mjs'])
  // 工作区修改测试文件：删除含断言 token 的既有行（语义护栏命中样本）
  writeFileSync(join(cwd, 'test', 'assert.test.mjs'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('a', () => {\n  assert.equal(1, 1)\n})\n")
  // 普通修改（无断言删除）
  writeFileSync(join(cwd, 'test', 'plain.test.mjs'), "import assert from 'node:assert/strict'\nexport function f(x) {\n  return x + 2\n}\n")
  // .sillyspec：本变更 flow-state + design 文件清单；并行变更声明（多会话争用）
  const specBase = join(cwd, '.sillyspec')
  const changeDir = join(specBase, 'changes', CHANGE)
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(changeDir, 'flow-state.yaml'), `tier: thin\ndoc_protocol: v3\nbaseline_commit: ${base}\n`)
  writeFileSync(join(changeDir, 'design.md'), '# D\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | tracked.txt | x |\n| 修改 | src/app.js | y |\n')
  const otherDir = join(specBase, 'changes', '2026-12-30-other-session')
  mkdirSync(otherDir, { recursive: true })
  writeFileSync(join(otherDir, 'design.md'), '# Other\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | new-file.txt | 他侧声明 |\n')
  return { cwd, base, specBase, change: CHANGE }
}

function resetRuntime(fx) {
  try { rmSync(join(fx.specBase, '.runtime'), { recursive: true, force: true }) } catch { /* 无则免 */ }
}

const serAttr = (m) => (m ? [...m.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => ({
  k, owners: [...v.owners].sort(), unknown: !!v.unknown, tokened: !!v.tokened,
  tokenDirs: [...(v.tokenDirs || [])].sort(), tokenAmbiguous: !!v.tokenAmbiguous, tokenAmbiguousForeign: !!v.tokenAmbiguousForeign,
})) : null)

function runScenario(fx, mode) {
  resetRuntime(fx)
  const { cwd, base, specBase, change } = fx
  const range = `${base}..HEAD`
  const run = async () => {
    const own = await resolveChangeOwnership({ cwd, specBase, change, opts: { baselineCommit: base } })
    const ownStable = { ...own, generatedAt: '<ts>' }
    const sig = ownershipSnapshotSig({ cwd, specBase, ownership: own })
    const attr = serAttr(commitAttributionForChange(cwd, specBase, change, base))
    const ambiguous = listAmbiguousTokenCommits({ cwd, sinceRef: base, changesDirPrefix: '.sillyspec/changes/', ownAuthors: new Set() })
    const statusEntries = snapshotStatusZ(cwd)
    const nameOnly = sharedDiffNameOnlyPaths(cwd, range)
    const nameStatus = sharedNameStatusRaw(cwd, range)
    const deleted = sharedDeletedPaths(cwd, base)
    const deletedFace = [...collectDeletedFace(cwd, base)].sort()
    const guard = detectAssertionRewrites({ cwd, files: ['test/assert.test.mjs', 'test/plain.test.mjs', 'test/staged-new.test.mjs', 'src/app.js'] })
    const frozen = buildFrozenPatch(cwd, ['src/app.js'], { baseRef: base, headRef: git(cwd, ['rev-parse', 'HEAD']) })
    const frozenEmpty = buildFrozenPatch(cwd, [], { baseRef: base })
    const localYaml = resolveLocalYaml(cwd, { specBase })
    return {
      own: ownStable, sig, attr, ambiguous,
      statusPaths: (statusEntries || []).map((e) => `${e.x}${e.y}:${e.path}`).filter((s) => !s.includes('.sillyspec/')).sort(),
      nameOnly: (nameOnly || []).slice().sort(), nameStatus: nameStatus === null ? null : String(nameStatus), deleted: deleted === null ? null : deleted.slice().sort(),
      deletedFace, guard, frozen, frozenEmpty, localYaml: { exists: localYaml.exists, path: localYaml.path, source: localYaml.source },
    }
  }
  if (mode === 'on') {
    beginFlowSnapshot({ cwd, specBase, change, baseline: base })
    return run().finally(() => endFlowSnapshot())
  }
  return run()
}

test('夹具矩阵新旧等价', async () => {
  const fx = makeFixture()
  const off = await withEnv({ SILLYSPEC_FLOW_SNAPSHOT: 'off', SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, async () => runScenario(fx, 'off'))
  const on = await withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, async () => runScenario(fx, 'on'))
  assert.deepEqual(on, off, '快照开启（on）与关闭（off）的全部输出应逐项相等')
  // 夹具确实覆盖了关键形态
  assert.ok(off.own.files.some((f) => f.path === 'tracked.txt' && f.staged && f.working), 'staged/unstaged 混合条目在场')
  assert.ok(off.own.files.some((f) => f.path === 'bin.dat'), '二进制/未跟踪条目在场')
  assert.ok(off.nameOnly.includes('renamed.txt') || off.nameOnly.includes('old.txt'), '重命名已提交面在场')
  assert.ok(off.deleted.includes('gone.txt'), '已提交删除 gone.txt 在派生删除面上')
  assert.ok(!off.deleted.includes('renamed.txt') && !off.deleted.includes('old.txt'), 'rename R 不计入删除面')
  assert.ok(off.deletedFace.includes('gone.txt'), '已提交删除面含 gone.txt')
  assert.ok(off.deletedFace.includes('keep.txt'), '工作树删除面含 keep.txt')
})

test('A1 COMMIT_LOG 共享等价', async () => {
  const fx = makeFixture()
  const off = await withEnv({ SILLYSPEC_FLOW_SNAPSHOT: 'off', SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, async () => {
    resetRuntime(fx)
    const own = await resolveChangeOwnership({ cwd: fx.cwd, specBase: fx.specBase, change: fx.change, opts: { baselineCommit: fx.base } })
    const attr = serAttr(commitAttributionForChange(fx.cwd, fx.specBase, fx.change, fx.base))
    const amb = listAmbiguousTokenCommits({ cwd: fx.cwd, sinceRef: fx.base, changesDirPrefix: '.sillyspec/changes/', ownAuthors: new Set() })
    return { own: { ...own, generatedAt: '<ts>' }, attr, amb }
  })
  const on = await withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, async () => {
    resetRuntime(fx)
    beginFlowSnapshot({ cwd: fx.cwd, specBase: fx.specBase, change: fx.change, baseline: fx.base })
    try {
      const trace = startTrace()
      const own = await resolveChangeOwnership({ cwd: fx.cwd, specBase: fx.specBase, change: fx.change, opts: { baselineCommit: fx.base } })
      const attr = serAttr(commitAttributionForChange(fx.cwd, fx.specBase, fx.change, fx.base))
      const amb = listAmbiguousTokenCommits({ cwd: fx.cwd, sinceRef: fx.base, changesDirPrefix: '.sillyspec/changes/', ownAuthors: new Set() })
      const logCalls = (trace.count().log || 0)
      trace.stop()
      return { own: { ...own, generatedAt: '<ts>' }, attr, amb, logCalls }
    } finally { endFlowSnapshot() }
  })
  assert.deepEqual(on.own, off.own, '归属解析结果（含 commits 归属）等价')
  assert.deepEqual(on.attr, off.attr, 'commitAttributionForChange 结果等价')
  assert.deepEqual(on.amb, off.amb, 'listAmbiguousTokenCommits 结果等价')
  assert.equal(on.logCalls, 1, '三处基线窗口 COMMIT_LOG 共只发起 1 次 git log')
})

test('A2 resolveLocalYaml memo', () => {
  const fx = makeFixture()
  writeFileSync(join(fx.specBase, 'local.yaml'), 'flow:\n  mode: thin\n')
  const off = withEnv({ SILLYSPEC_FLOW_SNAPSHOT: 'off' }, () => {
    const trace = startTrace()
    const r1 = resolveLocalYaml(fx.cwd, { specBase: fx.specBase })
    const r2 = resolveLocalYaml(fx.cwd, { specBase: fx.specBase })
    const counts = trace.count()
    trace.stop()
    return { r1, r2, rev: counts['rev-parse'] || 0 }
  })
  const on = withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined }, () => {
    const trace = startTrace()
    const r1 = resolveLocalYaml(fx.cwd, { specBase: fx.specBase })
    const r2 = resolveLocalYaml(fx.cwd, { specBase: fx.specBase })
    const counts = trace.count()
    trace.stop()
    return { r1, r2, rev: counts['rev-parse'] || 0 }
  })
  assert.deepEqual(on.r1, off.r1)
  assert.deepEqual(on.r2, off.r2)
  assert.equal(off.rev, 2, 'off：两次 resolveLocalYaml 各跑一次 git-common-dir')
  assert.equal(on.rev, 1, '默认：同一 start 的 git-common-dir 进程内只查 1 次')
})

test('A3 status 共享等价', () => {
  const fx = makeFixture()
  const direct = readGitStatusZ(fx.cwd, { timeout: 30000 })
  const rawDirect = safeGit(fx.cwd, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { trim: false, timeout: 30000 }).value
  withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, () => {
    beginFlowSnapshot({ cwd: fx.cwd })
    try {
      assert.deepEqual(snapshotStatusZ(fx.cwd), direct, '快照 status 解析结果与原 readGitStatusZ 逐项相等')
      assert.equal(sharedStatusRaw(fx.cwd), rawDirect, '快照 status 原始文本与直调逐字节相等')
      assert.deepEqual(snapshotStatusZ(fx.cwd), direct)
    } finally { endFlowSnapshot() }
  })
})

test('A5 name-only 统一与删除面派生', () => {
  const fx = makeFixture()
  const range = `${fx.base}..HEAD`
  const oldNameOnly = readGitNameOnlyZ(fx.cwd, ['diff', '--name-only', '-z', range])
  const oldDeleted = readGitNameOnlyZ(fx.cwd, ['diff', '--name-only', '-z', '--diff-filter=D', range])
  withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, () => {
    beginFlowSnapshot({ cwd: fx.cwd })
    try {
      const paths = sharedDiffNameOnlyPaths(fx.cwd, range)
      assert.deepEqual([...(paths || [])].sort(), [...(oldNameOnly || [])].sort(), 'name-only 统一走 -z 解析后与原输出集合相等')
      const del = sharedDeletedPaths(fx.cwd, fx.base)
      assert.deepEqual([...(del || [])].sort(), [...(oldDeleted || [])].sort(), '删除面由 --name-status -z -M 的 D 状态派生，与 --diff-filter=D 输出集合一致（rename R 不计 D）')
      assert.ok((del || []).includes('gone.txt'), '已提交删除 gone.txt 在派生面上')
      assert.ok(!(del || []).includes('renamed.txt') && !(del || []).includes('old.txt'), 'rename 提交不算删除')
    } finally { endFlowSnapshot() }
  })
})

test('A6 rev-parse 合并与降级回退', async () => {
  // ① 合并调用与逐项调用输出逐位相等（正常仓）
  const fx = makeFixture()
  const r = safeGit(fx.cwd, ['rev-parse', '--is-inside-work-tree', '--show-toplevel', '--git-dir', '--git-common-dir', 'HEAD'], { trim: false })
  const lines = String(r.value || '').replace(/\r?\n$/, '').split(/\r?\n/).map((s) => s.trim())
  assert.deepEqual(lines, [
    'true', git(fx.cwd, ['rev-parse', '--show-toplevel']), '.git', '.git', git(fx.cwd, ['rev-parse', 'HEAD']),
  ], '合并 rev-parse 的 5 槽位与逐项调用一致')
  // ② 正常仓归属解析走合并路径（正常返回）
  const own = await resolveChangeOwnership({ cwd: fx.cwd, specBase: fx.specBase, change: fx.change, opts: { baselineCommit: fx.base } })
  assert.equal(own.legacyFallback, false)
  assert.equal(own.head, git(fx.cwd, ['rev-parse', 'HEAD']))
  // ③ 非 git 目录 → 同旧实现 legacyFallback(no-git)
  const nogit = mkdtempSync(join(tmpdir(), 'snap-nogit-'))
  const ownNoGit = await resolveChangeOwnership({ cwd: nogit, specBase: join(nogit, '.sillyspec'), change: 'x' })
  assert.equal(ownNoGit.legacyFallback, true)
  assert.ok(ownNoGit.degradedReasons.includes('no-git'), '非 git 目录回退 legacyFallback(no-git)')
  // ④ 空仓（unborn HEAD，无提交）→ 同旧实现 no-head（合并 rev-parse 失败后回退逐项调用）
  const unborn = mkdtempSync(join(tmpdir(), 'snap-unborn-'))
  git(unborn, ['init', '-q'])
  const ownUnborn = await resolveChangeOwnership({ cwd: unborn, specBase: join(unborn, '.sillyspec'), change: 'x' })
  assert.equal(ownUnborn.legacyFallback, true)
  assert.ok(ownUnborn.degradedReasons.includes('no-head'), '空仓回退 no-head 降级语义')
})

test('A7 buildFrozenPatch 空集短路', () => {
  const fx = makeFixture()
  const trace = startTrace()
  const out = buildFrozenPatch(fx.cwd, [], { baseRef: fx.base })
  const counts = trace.count()
  trace.stop()
  assert.equal(out, '', '空 files 返回空串（与旧实现空集返回值一致）')
  assert.equal(counts.diff || 0, 0, '空集不发起 diff')
  assert.equal(counts['ls-files'] || 0, 0, '空集不发起 ls-files')
  assert.equal(buildFrozenPatch(fx.cwd, [], {}), null, 'baseRef 缺失仍返回 null')
  // 非空仍正常工作
  const head = git(fx.cwd, ['rev-parse', 'HEAD'])
  const full = buildFrozenPatch(fx.cwd, ['src/app.js'], { baseRef: fx.base, headRef: head })
  assert.ok(typeof full === 'string' && full.includes('src/app.js'), '非空 files 正常产出 diff')
})

test('A8 语义护栏批量等价', () => {
  const fx = makeFixture()
  const files = ['test/assert.test.mjs', 'test/plain.test.mjs', 'test/staged-new.test.mjs', 'src/app.js']
  const got = detectAssertionRewrites({ cwd: fx.cwd, files })
  // 期望：仅 assert.test.mjs 删除行含 assert token（普通修改/新增文件/非测试文件不命中）
  assert.deepEqual(Object.keys(got), ['test/assert.test.mjs'])
  assert.ok(got['test/assert.test.mjs'].some((l) => l.includes('assert.ok(true)')), '删除行样本正确')
  // 批量结果 == 逐文件直调结果（旧实现同口径）
  const expected = {}
  for (const f of files) {
    if (!(f.startsWith('test/') || /\.test\./.test(f))) continue
    const r = safeGit(fx.cwd, ['diff', 'HEAD', '-U0', '--', f])
    if (r.error || !r.value) continue
    const samples = []
    let inHunk = false
    let deleted = []
    const flush = () => {
      if (!inHunk || deleted.length === 0) return
      for (const l of deleted) { if (samples.length >= 5) break; if (/expect\(|assert|t\.equal|toBe|toEqual|strictEqual|should\./.test(l)) samples.push(l) }
    }
    for (const line of r.value.split('\n')) {
      if (line.startsWith('@@')) { flush(); inHunk = true; deleted = []; continue }
      if (!inHunk) continue
      if (line.startsWith('-')) deleted.push(line.slice(1))
    }
    flush()
    if (samples.length > 0) expected[f] = samples
  }
  assert.deepEqual(got, expected, '批量切分结果与逐文件直调解析逐项相等')
  // 无测试文件 → 不发起 git
  const trace = startTrace()
  const none = detectAssertionRewrites({ cwd: fx.cwd, files: ['src/app.js'] })
  const counts = trace.count()
  trace.stop()
  assert.deepEqual(none, {})
  assert.equal(counts.diff || 0, 0, '无测试文件零 git')
})

test('ownershipSnapshotSig 保持 fresh', async () => {
  const fx = makeFixture()
  const own = await resolveChangeOwnership({ cwd: fx.cwd, specBase: fx.specBase, change: fx.change, opts: { baselineCommit: fx.base } })
  withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, () => {
    beginFlowSnapshot({ cwd: fx.cwd, specBase: fx.specBase, change: fx.change, baseline: fx.base })
    try {
      const s1 = ownershipSnapshotSig({ cwd: fx.cwd, specBase: fx.specBase, ownership: own })
      assert.ok(s1)
      // 修改工作区后：签名必须反映新状态（fresh 读，不取快照缓存）
      writeFileSync(join(fx.cwd, 'fresh-new.txt'), 'fresh\n')
      const trace = startTrace()
      const s2 = ownershipSnapshotSig({ cwd: fx.cwd, specBase: fx.specBase, ownership: own })
      const counts = trace.count()
      trace.stop()
      assert.ok(s2 && s2.statusSha !== s1.statusSha, '新文件被签名 fresh 读到（statusSha 变化）')
      assert.equal(counts['rev-parse'] || 0, 1, '签名自身发起 fresh rev-parse HEAD')
      assert.equal(counts.status || 0, 1, '签名自身发起 fresh status 读')
      // 签名通知后快照 status 缓存被清 → 下次读取重新取值（拿到 fresh-new.txt）
      const after = snapshotStatusZ(fx.cwd) || []
      assert.ok(after.some((e) => e.path === 'fresh-new.txt'), '签名后快照 status 重新取值')
    } finally { endFlowSnapshot() }
  })
})

test('既有门禁与既有测试不弱化', async () => {
  const fx = makeFixture()
  const own = await resolveChangeOwnership({ cwd: fx.cwd, specBase: fx.specBase, change: fx.change, opts: { baselineCommit: fx.base } })
  withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, () => {
    beginFlowSnapshot({ cwd: fx.cwd, specBase: fx.specBase, change: fx.change, baseline: fx.base })
    try {
      // 预热快照 status 缓存
      sharedStatusRaw(fx.cwd)
      // 两次签名各自都 fresh 读（缓存不替代验证）= 旧门禁不弱化
      const trace = startTrace()
      const a = ownershipSnapshotSig({ cwd: fx.cwd, specBase: fx.specBase, ownership: own })
      const b = ownershipSnapshotSig({ cwd: fx.cwd, specBase: fx.specBase, ownership: own })
      const counts = trace.count()
      trace.stop()
      assert.deepEqual(a, b, '同一状态两次签名相等')
      assert.equal(counts['rev-parse'] || 0, 2, '两次签名各 1 次 fresh rev-parse')
      assert.equal(counts.status || 0, 2, '两次签名各 1 次 fresh status')
      assert.equal(counts['ls-files'] || 0, 2, '两次签名各 1 次 fresh ls-files')
      // 空签名输入（ownership null / legacy）→ 仍返回 null（fail-safe 原语义）
      assert.equal(ownershipSnapshotSig({ cwd: fx.cwd, specBase: fx.specBase, ownership: null }), null)
    } finally { endFlowSnapshot() }
  })
})

test('Git 调用次数对照', async () => {
  const fx = makeFixture()
  const measure = async (mode) => withEnv(
    mode === 'off' ? { SILLYSPEC_FLOW_SNAPSHOT: 'off', SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined } : { SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined },
    async () => {
      resetRuntime(fx)
      const trace = startTrace()
      try {
        if (mode === 'on') beginFlowSnapshot({ cwd: fx.cwd, specBase: fx.specBase, change: fx.change, baseline: fx.base })
        await runScenario(fx, mode)
      } finally {
        if (mode === 'on') endFlowSnapshot()
      }
      const counts = trace.count()
      trace.stop()
      const total = Object.values(counts).reduce((a, b) => a + b, 0)
      return { counts, total }
    },
  )
  const off = await measure('off')
  const on = await measure('on')
  // 打印对照（测试输出可读）
  console.log(`[flow-snapshot] Git 子进程对照 — off: ${off.total} 次 (log=${off.counts.log || 0}, status=${off.counts.status || 0}, diff=${off.counts.diff || 0}, rev-parse=${off.counts['rev-parse'] || 0})`)
  console.log(`[flow-snapshot] Git 子进程对照 — on : ${on.total} 次 (log=${on.counts.log || 0}, status=${on.counts.status || 0}, diff=${on.counts.diff || 0}, rev-parse=${on.counts['rev-parse'] || 0})`)
  assert.ok(on.total < off.total, `开启快照后 git 子进程次数应严格更少（off=${off.total} on=${on.total}）`)
  assert.equal(on.counts.log || 0, 1, 'on：基线窗口 COMMIT_LOG 只 1 次（off ≥ 3）')
  assert.ok((off.counts.log || 0) >= 3, 'off：COMMIT_LOG 逐次真读')
  assert.ok((on.counts.status || 0) < (off.counts.status || 0), 'on：status 读取次数更少')
})
