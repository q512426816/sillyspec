/**
 * flow-done-perf.test.mjs — 2026-12-31-flow-done-perf（P1-10）
 *
 * 覆盖：
 *   A. ownership 输入签名（FR-02/FR-05）：
 *      A1 同输入签名稳定且含全部预期分量
 *      A2 各输入分量变化即失效：head / baseline / status / content / index / claims /
 *         声明面 / 他者声明面 / flow-state 字段（freeze_dirty、accept_dirty_gap、spec_baseline、
 *         micro_anchor+mode）/ 越界脏改 / meta.json / 解析选项；恢复输入后签名回归
 *      A3 缓存命中复用（跨调用重入）、输入变化失效重解析、确定性降级快照随签名复用、无签名缓存不复用、无 git 回退
 *   B. 验证全 skipped 短路隔离快照（FR-03）：
 *      B1 全 skipped（无侧门、无外部可执行项）→ 不建隔离快照、skipped 状态与 reason 不变
 *      B2 有显式 shell 项（externalExecutable:true）→ 仍建快照
 *      B3 有可执行项（precomputed test 非 skipped）→ 仍建快照
 *      B4 缺 precomputed 角色 → fail-closed 仍建快照
 *      B5 commands.metrics 配置 → 仍建快照
 *      B6 sideGatesWillExecute 判定（metrics / metrics_routes 命中与未命中 / 异常 fail-closed）
 *   C. 便宜前置门先于 ownership（FR-01）：
 *      flow done 被验收参数校验 exit 2 拦下 → 零 ownership 缓存落盘、trace 无 ownership 阶段
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ownershipInputSignature, resolveChangeOwnershipCached, readOwnershipCache, ownershipCacheReusable,
} from '../src/change-ownership.js'
import { runQuickTestLintGate, verifyPlanRunnerAdapter } from '../src/run/quick-audit.js'
import { sideGatesWillExecute } from '../src/verify-postcheck.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const CHANGE = '2026-12-31-sig-fixture'
const OW_OPTS = { maxBlameLines: 20000 }

function rmFixture(dir) {
  for (let i = 0; i < 6; i++) {
    try { rmSync(dir, { recursive: true, force: true }); return } catch {
      if (i === 5) { console.warn(`⚠️ 夹具清理失败（EPERM 环境竞态，不判用例失败）：${dir}`); return }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150)
    }
  }
}

function write(root, rel, content) {
  const abs = join(root, rel)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, content)
}

function gitRunner(cwd) {
  return (args, input) => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', input, timeout: 60000, windowsHide: true })
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr || r.stdout}`)
    return String(r.stdout || '')
  }
}

const DESIGN_WITH_APP = '# D\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | src/app.js | 改 |\n'
const FLOW_BASE = (base) => `tier: thin\nlegacy_fallback: false\nbaseline_commit: ${base}\ndoc_protocol: v3\n`

function makeOwnershipRepo() {
  const root = mkdtempSync(join(tmpdir(), 'own-sig-'))
  const git = gitRunner(root)
  git(['init', '-q'])
  git(['config', 'user.email', 't@t'])
  git(['config', 'user.name', 't'])
  git(['config', 'core.autocrlf', 'false'])
  write(root, '.gitignore', '.sillyspec/\n')
  write(root, 'src/app.js', 'export const a = 1\n')
  write(root, 'docs/guide.md', 'guide\n')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'baseline'])
  const base = git(['rev-parse', 'HEAD']).trim()
  const specBase = join(root, '.sillyspec')
  const changeDir = join(specBase, 'changes', CHANGE)
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(changeDir, 'flow-state.yaml'), FLOW_BASE(base))
  writeFileSync(join(changeDir, 'design.md'), DESIGN_WITH_APP)
  // 工作区：own 修改 + 面外 untracked
  write(root, 'src/app.js', 'export const a = 2\n')
  write(root, 'src/other.js', 'export const b = 1\n')
  return { root, specBase, changeDir, base, git }
}

const sigOf = (fx, extra = {}, opts = OW_OPTS) =>
  ownershipInputSignature({ cwd: fx.root, specBase: fx.specBase, change: CHANGE, opts, ...extra })

// ───────────────────────── A. ownership 输入签名 ─────────────────────────

test('A1 ownershipInputSignature：同输入稳定且含预期分量', () => {
  const fx = makeOwnershipRepo()
  try {
    const s1 = sigOf(fx)
    const s2 = sigOf(fx)
    assert.ok(s1 && typeof s1.sig === 'string' && s1.sig.length === 64, '签名可用')
    assert.equal(s1.sig, s2.sig, '同输入签名稳定')
    assert.equal(s1.head, fx.base)
    assert.equal(s1.baseline, fx.base)
    for (const k of ['statusSha', 'contentSha', 'indexSha', 'claimsSha', 'declarationsSha', 'foreignSha', 'flowSha', 'metaSha', 'optsSha']) {
      assert.equal(typeof s1[k], 'string', `分量 ${k} 在场`)
    }
  } finally { rmFixture(fx.root) }
})

test('A2 ownershipInputSignature：content/越界脏改/头/基线/声明面/他者声明/flow-state 字段/meta/选项逐项失效', () => {
  const fx = makeOwnershipRepo()
  try {
    const s0 = sigOf(fx)
    // content：同 status 条目下改工作区内容 → contentSha 变、statusSha 不变
    write(fx.root, 'src/app.js', 'export const a = 222\n')
    const sContent = sigOf(fx)
    assert.notEqual(sContent.contentSha, s0.contentSha, 'contentSha 变化')
    assert.equal(sContent.statusSha, s0.statusSha, 'status 条目未变')
    assert.notEqual(sContent.sig, s0.sig, '内容变化即签名失效')
    // 越界脏改：改交付面外未声明文件内容（status 新增条目）→ statusSha 变
    write(fx.root, 'docs/guide.md', 'edited out of scope\n')
    const sOos = sigOf(fx)
    assert.notEqual(sOos.statusSha, sContent.statusSha, '越界脏改 statusSha 变化')
    assert.notEqual(sOos.sig, sContent.sig, '越界脏改签名失效')
    // 声明面：design 清单新增路径 → declarationsSha 变
    writeFileSync(join(fx.changeDir, 'design.md'), DESIGN_WITH_APP + '| 新增 | src/other.js | x |\n')
    const sDecl = sigOf(fx)
    assert.notEqual(sDecl.declarationsSha, sOos.declarationsSha, '声明面变化')
    assert.notEqual(sDecl.sig, sOos.sig, '声明面变化签名失效')
    // 他者声明面：新增活跃变更 design 声明 → foreignSha 变
    write(fx.root, '.sillyspec/changes/2026-12-30-other-active/design.md',
      '# O\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | docs/guide.md | 他侧 |\n')
    const sForeign = sigOf(fx)
    assert.notEqual(sForeign.foreignSha, sDecl.foreignSha, '他者声明面变化')
    assert.notEqual(sForeign.sig, sDecl.sig, '他者声明变化签名失效')
    // claims：会话 claims 文件内容出现/变化 → claimsSha 变
    const claimsPath = join(fx.specBase, '.runtime', 'state', 'write-claims-sess-a.jsonl')
    write(fx.root, '.sillyspec/.runtime/state/write-claims-sess-a.jsonl', '{"claimId":"c1","verified":true}\n')
    const sClaims = sigOf(fx)
    assert.notEqual(sClaims.claimsSha, sForeign.claimsSha, 'claims 出现即失效')
    writeFileSync(claimsPath, '{"claimId":"c2","verified":true}\n')
    const sClaims2 = sigOf(fx)
    assert.notEqual(sClaims2.claimsSha, sClaims.claimsSha, 'claims 内容变化即失效')
    // flow-state 字段：freeze_dirty / accept_dirty_gap / spec_baseline / micro_anchor+mode 逐项变化
    const fsPath = join(fx.changeDir, 'flow-state.yaml')
    const baseFlow = FLOW_BASE(fx.base)
    const fieldCases = [
      ['freeze_dirty', `${baseFlow}freeze_dirty: {"files":[{"path":"src/app.js","contentSha256":"deadbeef"}]}\n`],
      ['accept_dirty_gap', `${baseFlow}accept_dirty_gap: {"files":["src/app.js"]}\n`],
      ['spec_baseline', `${baseFlow}spec_baseline: {"design_sha256":"abc123"}\n`],
      ['micro_anchor+mode', `${baseFlow}mode: micro\nmicro_anchor: {"scope":["src/app.js"]}\n`],
    ]
    let prev = sClaims2
    for (const [label, text] of fieldCases) {
      writeFileSync(fsPath, text)
      const s = sigOf(fx)
      assert.notEqual(s.flowSha, prev.flowSha, `flow-state ${label} 变化 → flowSha 变`)
      assert.notEqual(s.sig, prev.sig, `flow-state ${label} 变化 → 签名失效`)
      prev = s
    }
    writeFileSync(fsPath, baseFlow)
    const sRestored = sigOf(fx)
    assert.equal(sRestored.flowSha, sClaims2.flowSha, '恢复 flow-state 后 flowSha 回归')
    // meta.json：worktree meta 内容变化 → metaSha 变
    write(fx.root, 'meta.json', '{"changeName":"other-change"}\n')
    const sMeta = sigOf(fx)
    assert.notEqual(sMeta.metaSha, sRestored.metaSha, 'meta.json 变化')
    assert.notEqual(sMeta.sig, sRestored.sig, 'meta.json 变化签名失效')
    // 解析选项：claimSessionId / maxBlameLines / exclusiveWorktree
    const sSessA = sigOf(fx, {}, { maxBlameLines: 20000, claimSessionId: 'sess-a' })
    const sSessB = sigOf(fx, {}, { maxBlameLines: 20000, claimSessionId: 'sess-b' })
    assert.notEqual(sSessA.sig, sSessB.sig, 'claimSessionId 变化即失效')
    const sMax = sigOf(fx, {}, { maxBlameLines: 5000 })
    assert.notEqual(sMax.sig, sSessA.sig, 'maxBlameLines 变化即失效')
    const sExcl = sigOf(fx, {}, { maxBlameLines: 20000, claimSessionId: 'sess-a', exclusiveWorktree: true })
    assert.notEqual(sExcl.sig, sSessA.sig, 'exclusiveWorktree 选项变化即失效')
  } finally { rmFixture(fx.root) }
})

test('A2b ownershipInputSignature：head / baseline / index 分量独立失效', () => {
  // index：同 status（MM）同工作区内容，index blob 不同 → 仅 indexSha 变即失效
  const fx = makeOwnershipRepo()
  try {
    write(fx.root, 'src/app.js', 'A\n')
    fx.git(['add', 'src/app.js'])
    write(fx.root, 'src/app.js', 'C\n')
    const sA = sigOf(fx)
    const blobB = fx.git(['hash-object', '-w', '--stdin'], 'B\n').trim()
    fx.git(['update-index', '--cacheinfo', `100644,${blobB},src/app.js`])
    const sB = sigOf(fx)
    assert.equal(sB.statusSha, sA.statusSha, 'status 条目相同（MM）')
    assert.equal(sB.contentSha, sA.contentSha, '工作区内容相同')
    assert.notEqual(sB.indexSha, sA.indexSha, 'index blob 不同')
    assert.notEqual(sB.sig, sA.sig, 'index 变化签名失效')
  } finally { rmFixture(fx.root) }

  // head：新提交推进 HEAD → head 分量变化即失效
  const fxHead = makeOwnershipRepo()
  try {
    const s0 = sigOf(fxHead)
    fxHead.git(['add', 'src/app.js'])
    fxHead.git(['commit', '-q', '-m', 'change commit'])
    const s1 = sigOf(fxHead)
    assert.notEqual(s1.head, s0.head, 'HEAD 前进')
    assert.notEqual(s1.sig, s0.sig, 'HEAD 变化签名失效')
  } finally { rmFixture(fxHead.root) }

  // baseline：opts/flow-state baseline 变化即失效
  const fxBase = makeOwnershipRepo()
  try {
    const s0 = sigOf(fxBase)
    const sOpt = sigOf(fxBase, {}, { maxBlameLines: 20000, baselineCommit: fxBase.base })
    assert.equal(sOpt.baseline, fxBase.base)
    fxBase.git(['add', 'src/app.js'])
    fxBase.git(['commit', '-q', '-m', 'second'])
    const base2 = fxBase.git(['rev-parse', 'HEAD']).trim()
    const sFlowBase1 = sigOf(fxBase) // flow-state 仍指 base，head=base2
    writeFileSync(join(fxBase.changeDir, 'flow-state.yaml'), FLOW_BASE(base2))
    const sFlowBase2 = sigOf(fxBase)
    assert.notEqual(sFlowBase2.baseline, sFlowBase1.baseline, 'baseline 分量变化')
    assert.notEqual(sFlowBase2.sig, sFlowBase1.sig, 'baseline 变化签名失效')
    assert.notEqual(sFlowBase2.sig, s0.sig)
    const sNoBaseline = ownershipInputSignature({ cwd: fxBase.root, specBase: fxBase.specBase, change: 'no-such-change', opts: OW_OPTS })
    assert.equal(sNoBaseline, null, '无 baseline 不可算 → null（fail-closed）')
  } finally { rmFixture(fxBase.root) }

  // 非 git 目录 → null
  const plain = mkdtempSync(join(tmpdir(), 'own-nogit-'))
  try {
    assert.equal(ownershipInputSignature({ cwd: plain, specBase: join(plain, '.sillyspec'), change: CHANGE, opts: OW_OPTS }), null)
  } finally { rmFixture(plain) }
})

test('A3 resolveChangeOwnershipCached：缓存命中复用、输入变化失效、降级/无 git 不复用', async () => {
  const fx = makeOwnershipRepo()
  try {
    const args = { cwd: fx.root, specBase: fx.specBase, change: CHANGE, opts: OW_OPTS }
    const r1 = await resolveChangeOwnershipCached(args)
    assert.equal(r1.cached, false, '首次未命中')
    assert.ok(r1.snapshot && typeof r1.snapshot.digest === 'string')
    assert.equal('inputSignature' in r1.snapshot, false, '返回快照不带落盘字段（形态不变）')
    const cacheFile = JSON.parse(readFileSync(join(fx.specBase, '.runtime', 'state', `ownership-${CHANGE}.json`), 'utf8'))
    assert.equal(cacheFile.inputSignature, r1.sig, '缓存落盘 inputSignature')
    const r2 = await resolveChangeOwnershipCached(args)
    assert.equal(r2.cached, true, '同输入跨调用复用')
    assert.equal(r2.reason, 'hit')
    assert.equal(r2.snapshot.digest, r1.snapshot.digest, '复用快照 digest 等价')
    assert.equal(r2.snapshot.head, r1.snapshot.head)
    assert.equal(r2.snapshot.baseline, r1.snapshot.baseline)
    // 越界脏改 → 签名失效重解析
    write(fx.root, 'docs/guide.md', 'changed out of scope\n')
    const r3 = await resolveChangeOwnershipCached(args)
    assert.equal(r3.cached, false, '越界脏改后不得复用缓存')
    assert.equal(r3.reason, 'signature-mismatch')
    assert.ok(r3.snapshot && r3.snapshot.digest)
    const r4 = await resolveChangeOwnershipCached(args)
    assert.equal(r4.cached, true, '新输入签名再次命中')
    // flow-state 字段变化 → 失效
    writeFileSync(join(fx.changeDir, 'flow-state.yaml'), FLOW_BASE(fx.base) + 'freeze_dirty: {"files":[]}\n')
    const r5 = await resolveChangeOwnershipCached(args)
    assert.equal(r5.cached, false, 'flow-state 字段变化后不得复用缓存')
    // claims 出现 → 失效
    write(fx.root, '.sillyspec/.runtime/state/claims-' + CHANGE + '.jsonl', '{"claimId":"c9","verified":true}\n')
    const r6 = await resolveChangeOwnershipCached(args)
    assert.equal(r6.cached, false, 'claims 变化后不得复用缓存')
    // 缓存读侧兼容（task tick 轻路径仍可读）
    const cached = readOwnershipCache({ specBase: fx.specBase, change: CHANGE })
    assert.ok(cached && Array.isArray(cached.files))
    // 无签名缓存（unsigned）不得复用：抹掉 inputSignature 后命中失效重新解析
    const cachePath = join(fx.specBase, '.runtime', 'state', `ownership-${CHANGE}.json`)
    const unsigned = JSON.parse(readFileSync(cachePath, 'utf8'))
    delete unsigned.inputSignature
    writeFileSync(cachePath, JSON.stringify(unsigned) + '\n')
    const rUnsigned = await resolveChangeOwnershipCached(args)
    assert.equal(rUnsigned.cached, false, '无 inputSignature 的缓存不得复用')
    assert.equal(rUnsigned.reason, 'unsigned-cache')
  } finally { rmFixture(fx.root) }

  // 确定性降级（over-max-lines）快照仍随签名缓存复用（平台仓大文件常态；输入变即失效）
  const fxDeg = makeOwnershipRepo()
  try {
    write(fxDeg.root, 'src/app.js', 'export const a = 2\nexport const b = 3\nexport const c = 4\n')
    fxDeg.git(['add', 'src/app.js'])
    fxDeg.git(['commit', '-q', '-m', 'big change commit'])
    const args = { cwd: fxDeg.root, specBase: fxDeg.specBase, change: CHANGE, opts: { maxBlameLines: 1 } }
    const r1 = await resolveChangeOwnershipCached(args)
    assert.equal(r1.cached, false)
    assert.equal(r1.snapshot.degraded, true, '超帽解析降级（确定性）')
    const cacheFile = JSON.parse(readFileSync(join(fxDeg.specBase, '.runtime', 'state', `ownership-${CHANGE}.json`), 'utf8'))
    assert.equal(cacheFile.inputSignature, r1.sig, '确定性降级快照仍落签名')
    const r2 = await resolveChangeOwnershipCached(args)
    assert.equal(r2.cached, true, '确定性降级快照同输入可复用')
    assert.equal(r2.snapshot.digest, r1.snapshot.digest)
  } finally { rmFixture(fxDeg.root) }

  // 缓存复用判定纯函数：命中/签名不一致/无签名/legacy/head/baseline 不符各自裁决
  {
    const sigInfo = { sig: 's1', head: 'h1', baseline: 'b1' }
    const base = { inputSignature: 's1', head: 'h1', baseline: 'b1', legacyFallback: false }
    assert.equal(ownershipCacheReusable(base, sigInfo), true)
    assert.equal(ownershipCacheReusable(null, sigInfo), false)
    assert.equal(ownershipCacheReusable(base, null), false)
    assert.equal(ownershipCacheReusable({ ...base, inputSignature: 's2' }, sigInfo), false)
    assert.equal(ownershipCacheReusable({ ...base, inputSignature: undefined }, sigInfo), false)
    assert.equal(ownershipCacheReusable({ ...base, legacyFallback: true }, sigInfo), false)
    assert.equal(ownershipCacheReusable({ ...base, head: 'h2' }, sigInfo), false)
    assert.equal(ownershipCacheReusable({ ...base, baseline: 'b2' }, sigInfo), false)
  }

  // 无 git 环境：签名不可算 → 不复用，回退 null（与旧口径一致）
  const plain = mkdtempSync(join(tmpdir(), 'own-nogit-c-'))
  try {
    const r = await resolveChangeOwnershipCached({ cwd: plain, specBase: join(plain, '.sillyspec'), change: CHANGE, opts: OW_OPTS })
    assert.equal(r.cached, false)
    assert.equal(r.reason, 'sig-unavailable')
    assert.equal(r.snapshot, null)
  } finally { rmFixture(plain) }
})

// ───────────────────────── B. 验证全 skipped 短路隔离快照 ─────────────────────────

function makeGateRepo({ localYaml, baseline = {}, files = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ss-done-perf-'))
  const git = gitRunner(root)
  git(['init', '-q'])
  git(['config', 'user.email', 't@t'])
  git(['config', 'user.name', 't'])
  git(['config', 'core.autocrlf', 'false'])
  write(root, '.gitignore', '.sillyspec/\nnode_modules/\n')
  for (const [rel, content] of Object.entries(baseline)) write(root, rel, content)
  git(['add', '-A'])
  git(['commit', '-q', '-m', 'baseline'])
  const base = git(['rev-parse', 'HEAD']).trim()
  const specBase = join(root, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), localYaml)
  for (const [rel, content] of Object.entries(files)) write(root, rel, content)
  return { root, base, specBase }
}

const SKIPPED_ROLES = {
  test: { status: 'skipped', reason: 'test_strategy: skip（配置跳过，未实测）' },
  lint: { status: 'skipped', reason: 'commands.lint 未配置或 unavailable——未实测' },
}

test('B1 全 skipped（无侧门/无外部项）→ 不建隔离快照，skipped 状态与 reason 不变', async () => {
  const repo = makeGateRepo({
    localYaml: 'test_strategy: skip\ncommands:\n  lint: unavailable\n',
    baseline: { 'src/base.js': 'export const base = 1\n' },
    files: { 'src/own.js': 'export const own = 1\n' },
  })
  try {
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-noop', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
      precomputedRoles: SKIPPED_ROLES,
    })
    assert.equal(gate.action, 'pass', gate.reason)
    assert.equal(gate.failed.length, 0)
    assert.equal(gate.isolation, null, '无会执行验证项 → 不建隔离快照')
    assert.equal(gate.test.status, 'skipped')
    assert.equal(gate.test.reason, SKIPPED_ROLES.test.reason, 'test skipped reason 原样保留')
    assert.equal(gate.lint.status, 'skipped')
    assert.equal(gate.lint.reason, SKIPPED_ROLES.lint.reason, 'lint skipped reason 原样保留')
    assert.equal(gate.attribution, null)
    assert.equal(sideGatesWillExecute({ specBase: repo.specBase, changeFiles: ['src/own.js'] }).any, false)
  } finally { rmFixture(repo.root) }
})

test('B2 有显式 shell 项（externalExecutable）→ 仍建隔离快照；无外部项则短路', async () => {
  const repo = makeGateRepo({
    localYaml: 'test_strategy: skip\ncommands:\n  lint: unavailable\n',
    baseline: { 'src/base.js': 'export const base = 1\n' },
    files: { 'src/own.js': 'export const own = 1\n' },
  })
  try {
    const withExplicit = verifyPlanRunnerAdapter({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-exp-a', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null }, externalExecutable: true,
    })
    const gateA = await withExplicit.ensureGate({ precomputedRoles: SKIPPED_ROLES })
    assert.ok(gateA.isolation && gateA.isolation.mode === 'isolated-baseline', '有显式项必须照旧构建隔离快照')
    const withoutExplicit = verifyPlanRunnerAdapter({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-exp-b', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    const gateB = await withoutExplicit.ensureGate({ precomputedRoles: SKIPPED_ROLES })
    assert.equal(gateB.isolation, null, '无显式项且全 skipped → 短路')
    assert.equal(gateB.action, 'pass')
    assert.equal(gateB.test.status, 'skipped')
  } finally { rmFixture(repo.root) }
})

test('B3 有可执行项（precomputed test 非 skipped）→ 仍建隔离快照', async () => {
  const repo = makeGateRepo({
    localYaml: 'test_strategy: skip\ncommands:\n  lint: unavailable\n',
    baseline: { 'src/base.js': 'export const base = 1\n' },
    files: { 'src/own.js': 'export const own = 1\n' },
  })
  try {
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-exec', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
      precomputedRoles: { test: { status: 'passed', exitCode: 0 }, lint: SKIPPED_ROLES.lint },
    })
    assert.equal(gate.action, 'pass', gate.reason)
    assert.ok(gate.isolation && gate.isolation.mode === 'isolated-baseline', '有可执行项必须照旧构建隔离快照')
    assert.equal(gate.test.status, 'passed')
    assert.equal(gate.lint.status, 'skipped')
  } finally { rmFixture(repo.root) }
})

test('B4 缺 precomputed 角色 → fail-closed 仍建隔离快照', async () => {
  const repo = makeGateRepo({
    localYaml: 'test_strategy: skip\ncommands:\n  lint: unavailable\n',
    baseline: { 'src/base.js': 'export const base = 1\n' },
    files: { 'src/own.js': 'export const own = 1\n' },
  })
  try {
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-norole', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.ok(gate.isolation && gate.isolation.mode === 'isolated-baseline', '缺 precomputed 角色不得短路（fail-closed）')
    assert.equal(gate.action, 'pass', gate.reason)
    assert.equal(gate.test.status, 'skipped')
    assert.equal(gate.lint.status, 'skipped')
  } finally { rmFixture(repo.root) }
})

test('B5 commands.metrics 配置 → 仍建隔离快照并实测 metrics', async () => {
  const repo = makeGateRepo({
    localYaml: 'test_strategy: skip\ncommands:\n  lint: unavailable\n  metrics: node -e "process.exit(0)"\n',
    baseline: { 'src/base.js': 'export const base = 1\n' },
    files: { 'src/own.js': 'export const own = 1\n' },
  })
  try {
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-metrics', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
      precomputedRoles: SKIPPED_ROLES,
    })
    assert.ok(gate.isolation && gate.isolation.mode === 'isolated-baseline', 'metrics 配置在场必须照旧构建隔离快照')
    assert.equal(gate.action, 'pass', gate.reason)
    assert.equal(gate.metrics && gate.metrics.status, 'passed')
  } finally { rmFixture(repo.root) }
})

test('B6 sideGatesWillExecute：metrics / metrics_routes 命中与未命中 / 异常 fail-closed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ss-side-gates-'))
  try {
    const specBase = join(dir, '.sillyspec')
    mkdirSync(specBase, { recursive: true })
    assert.deepEqual(sideGatesWillExecute({ specBase, changeFiles: ['src/a.js'] }).any, false, '无配置 → false')
    writeFileSync(join(specBase, 'local.yaml'), 'commands:\n  metrics: node check.js\n')
    assert.deepEqual(sideGatesWillExecute({ specBase, changeFiles: ['src/a.js'] }), { metrics: true, metricsRoutes: false, any: true })
    writeFileSync(join(specBase, 'local.yaml'), 'metrics_routes:\n  web:\n    paths: "src/, packages/web/"\n    command: node -e "process.exit(0)"\n')
    assert.equal(sideGatesWillExecute({ specBase, changeFiles: ['src/a.js'] }).any, true, 'paths 命中 → true')
    assert.equal(sideGatesWillExecute({ specBase, changeFiles: ['docs/a.md'] }).any, false, 'paths 未命中 → false')
    assert.deepEqual(sideGatesWillExecute({ specBase: null, changeFiles: [] }), { metrics: true, metricsRoutes: true, any: true }, '缺 specBase fail-closed')
  } finally { rmFixture(dir) }
})

// ───────────────────────── C. 便宜前置门先于 ownership ─────────────────────────

test('C 被验收参数校验 exit 2 拦下的 flow done：零 ownership 解析（无缓存落盘、trace 无 ownership 阶段）', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'ss-done-perf-e2e-'))
  const cn = '2026-12-31-pregate-perf'
  try {
    const git = gitRunner(cwd)
    git(['init', '-q'])
    git(['config', 'user.email', 't@t'])
    git(['config', 'user.name', 't'])
    write(cwd, '.gitignore', '.sillyspec/\n')
    write(cwd, '.sillyspec/local.yaml', 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\nflow:\n  mode: thin\n')
    write(cwd, 'base.txt', 'base\n')
    git(['add', '.'])
    git(['commit', '-q', '-m', 'base'])
    const env = { ...process.env, SILLYSPEC_WATCHER: '0' }
    const s1 = spawnSync(process.execPath, [CLI, '--dir', cwd, 'flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--autopilot', '--no-review', '--input', '前置门零归属 e2e 夹具面\n\n成功标准：\n- 预检行为'], { cwd, encoding: 'utf8', timeout: 120_000, env })
    assert.equal(s1.status, 0, `flow start 失败: ${s1.stderr}`)
    const cachePath = join(cwd, '.sillyspec', '.runtime', 'state', `ownership-${cn}.json`)
    assert.equal(existsSync(cachePath), false, 'flow start 不产生 ownership 缓存')
    // --acceptance agent 缺 --evidence：验收参数校验 exit 2（零落盘）——先于 ownership 解析
    const s2 = spawnSync(process.execPath, [CLI, '--dir', cwd, 'flow', 'done', '--change', cn, '--acceptance', 'agent'], { cwd, encoding: 'utf8', timeout: 120_000, env })
    assert.equal(s2.status, 2, `应 exit 2：${s2.stdout}\n${s2.stderr}`)
    assert.match(s2.stderr, /--acceptance agent 需 --evidence/, '命中验收参数校验')
    assert.equal(existsSync(cachePath), false, '被便宜前置门拦下 → 零 ownership 解析（无缓存落盘）')
    const tracePath = join(cwd, '.sillyspec', '.runtime', 'temp', 'flow-done-trace.jsonl')
    assert.ok(existsSync(tracePath), 'flow done trace 已落盘')
    const lines = readFileSync(tracePath, 'utf8').split('\n').filter((l) => l.trim())
    const rec = JSON.parse(lines[lines.length - 1])
    assert.equal(rec.outcome, 'interrupted')
    assert.equal(rec.exitCode, 2)
    const names = (rec.phases || []).map((p) => p.name)
    assert.ok(!names.includes('ownership'), `trace 不得出现 ownership 阶段（实际 ${names.join(',')}）`)
  } finally { rmFixture(cwd) }
})
