import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { runQuickTestLintGate } from '../src/run/quick-audit.js'
import { readLatestAttribution } from '../src/run/verify-attribution.js'
import { computeVerificationFingerprint, compareVerificationFingerprints } from '../src/run/verify-input.js'
import { bindVerifyEvidenceMeta, revalidateVerifyEvidence } from '../src/verify-plan.js'
import { evaluateReuseChecks } from '../src/verify-reuse.js'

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

const LINT_SCRIPT = `import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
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
    if (t.includes('DEADMARK')) bad.push(relative(process.cwd(), f).replace(/\\\\/g, '/'))
  }
} catch {}
if (bad.length) {
  console.error('❌ 未引用导出 ' + bad.length + ' 项（src/ 死码）：')
  for (const f of bad) console.error('  - ' + f + ': export sym 在 src/+test/ 其余文件零引用')
  process.exit(1)
}
console.log('lint ok')
`

function makeGateRepo({ baseline = {}, lint = true, testCmd = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ss-gate-e2e-'))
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
  const localYaml = yamlParts.join('\n') + '\n'
  writeFileSync(join(specBase, 'local.yaml'), localYaml)
  return { root, base, specBase }
}

function cleanupRepo(root) {
  try { rmSync(root, { recursive: true, force: true }) } catch { /* Windows 上 junction 由快照清理负责 */ }
}

test('e2e 归属 B：基线存量 lint 失败 + 本变更新增正常文件 → 对照证实 B 放行并落盘 attribution.json（无需改白名单）', async () => {
  const repo = makeGateRepo({
    baseline: {
      'src/dead.js': 'export const dead = 1 // DEADMARK\n',
      'src/base.js': 'export const base = 1\n',
    },
  })
  try {
    write(repo.root, 'src/own.js', 'export const own = 1\n')
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-b', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'pass', `基线存量应放行：${gate.reason}`)
    assert.equal(gate.attribution.verdict, 'B')
    assert.equal(gate.attribution.allowed, true)
    assert.equal(gate.lint.attributionAllowed, true)
    assert.equal(gate.isolation.mode, 'isolated-baseline')
    const latest = readLatestAttribution({ specBase: repo.specBase, changeName: 'chg-b' })
    assert.ok(latest && existsSync(latest.path), 'attribution.json 已落盘')
    assert.equal(latest.attribution.verdict, 'B')
    // 原仓不得被篡改（无白名单/marker 修复痕迹）
    assert.equal(readFileSync(join(repo.root, 'src/dead.js'), 'utf8').includes('DEADMARK'), true)
    assert.equal(existsSync(join(repo.root, '.sillyspec', 'verify-runs')), false, '结果落 .runtime/verify-runs')
  } finally {
    cleanupRepo(repo.root)
  }
})

test('e2e 归属 A：本变更自身引入 lint 失败 → 阻断收口', async () => {
  const repo = makeGateRepo({
    baseline: { 'src/base.js': 'export const base = 1\n' },
  })
  try {
    write(repo.root, 'src/own.js', 'export const own = 1 // DEADMARK\n')
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-a', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'fail')
    assert.equal(gate.attribution.verdict, 'A')
    assert.equal(gate.attribution.allowed, false)
    assert.ok(gate.failed.includes('lint'))
    assert.ok((gate.attribution.addedSignatures || []).some((s) => s.includes('src/own.js')))
  } finally {
    cleanupRepo(repo.root)
  }
})

// 2026-12-30-verify-snapshot-semantics-v2 语义更新：快照主干改为 HEAD 最终态后，基线后他侧已提交文件
// 随 HEAD 进入快照（旧语义「不进验证面」的断言已废弃）；他侧半成品污染改由 revert-own 隔离对照作
// 因果证据归属（此处无本变更 own 提交 → revert-own 对照=同 HEAD 树仍报同一死导出 → 覆盖 → C 放行留痕）。
// 他侧未提交脏文件（foreign-dirty.js）仍不进快照。
test('e2e 归属 C：他侧已提交死导出 → 隔离失败经 revert-own 对照判 C 放行留痕', async () => {
  const repo = makeGateRepo({
    baseline: { 'src/base.js': 'export const base = 1\n' },
  })
  try {
    // 他侧基线后提交（含死导出标记 → 快照内 lint 失败）
    write(repo.root, 'src/foreign-committed.js', 'export const x = 1 // DEADMARK\n')
    git(repo.root, ['add', 'src/foreign-committed.js'])
    git(repo.root, ['commit', '-q', '-m', 'parallel session work'])
    // 他侧未提交脏文件（语法错误 + 死导出标记）
    write(repo.root, 'src/foreign-dirty.js', 'export const broken = ( // DEADMARK\n')
    // 本变更正常文件
    write(repo.root, 'src/own.js', 'export const own = 1\n')
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-par', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'pass', `并行他侧半成品应归 C 放行：${gate.reason}`)
    assert.equal(gate.attribution.verdict, 'C')
    assert.equal(gate.attribution.allowed, true)
    assert.equal(gate.isolation.mode, 'isolated-baseline')
    assert.equal(gate.isolation.baselineCommit, repo.base)
    assert.equal(gate.isolation.snapshotMode, 'head-main')
    // 未提交脏文件不进快照（快照构建期已 checkout HEAD，未提交改动不参与）
    assert.ok(!String(gate.attribution.reason).includes('foreign-dirty'))
    // 主仓他侧文件原样保留
    assert.ok(existsSync(join(repo.root, 'src/foreign-dirty.js')))
    assert.ok(existsSync(join(repo.root, 'src/foreign-committed.js')))
  } finally {
    cleanupRepo(repo.root)
  }
})

test('e2e 归属 D：隔离输入依赖缺失（环境异常）→ 阻断且明示 D，不静默回退放行', async () => {
  const repo = makeGateRepo({
    baseline: { 'src/base.js': 'export const base = 1\n' },
  })
  try {
    write(repo.root, 'package.json', JSON.stringify({ type: 'module', dependencies: { 'missing-pkg': '1.0.0' } }))
    write(repo.root, 'src/own.js', 'export const own = 1\n')
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-d', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'fail')
    assert.equal(gate.attribution.verdict, 'D')
    assert.equal(gate.attribution.allowed, false)
  } finally {
    cleanupRepo(repo.root)
  }
})

test('e2e 测试失败归属：隔离输入测试失败、基线通过 → A 阻断', async () => {
  const repo = makeGateRepo({
    baseline: {
      'src/base.js': 'export const base = 1\n',
      'test/base.test.mjs': "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('base ok', () => assert.equal(1, 1))\n",
    },
    testCmd: 'node --test',
  })
  try {
    write(repo.root, 'src/own.js', 'export const own = 2\n')
    write(repo.root, 'test/own.test.mjs', "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('own fails', () => assert.equal(1, 2))\n")
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js', 'test/own.test.mjs'], changeName: 'chg-t', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'fail')
    assert.ok(gate.failed.includes('test'), `failed=${JSON.stringify(gate.failed)} reason=${gate.reason}`)
    assert.equal(gate.attribution.verdict, 'A')
    assert.equal(gate.attribution.allowed, false)
  } finally {
    cleanupRepo(repo.root)
  }
})

test('e2e 原模板变更回放（fixture）：基线存量死导出 + 本变更测试通过 → B 放行且不改他侧文件/白名单', async () => {
  const repo = makeGateRepo({
    baseline: {
      // 模拟原案例：基线（c7172672）已含他侧 flow-validity 死导出（DEADMARK 触发全仓 lint）
      'src/flow-validity.js': 'export const DECLARATION_HEADING = 1 // DEADMARK\nexport function protocolOf() { return 1 }\n',
      'src/base.js': 'export const base = 1\n',
      'test/base.test.mjs': "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('base', () => assert.equal(1, 1))\n",
    },
    testCmd: 'node --test',
  })
  try {
    // 本变更交付：只改文档/自己的测试断言（不改他侧 src/flow-validity.js，不改任何白名单）
    write(repo.root, 'test/own-template.test.mjs', "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('template copy', () => assert.ok('AGENTS'.includes('AGENTS')))\n")
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['test/own-template.test.mjs'], changeName: 'chg-replay', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'pass', `回放应放行：${gate.reason}`)
    assert.equal(gate.attribution.verdict, 'B')
    assert.equal(gate.test.status, 'passed')
    // 他侧文件与主仓内容未动
    assert.ok(readFileSync(join(repo.root, 'src/flow-validity.js'), 'utf8').includes('DEADMARK'))
  } finally {
    cleanupRepo(repo.root)
  }
})

test('e2e 并发：两个变更同时 flow done 门禁互不干扰且清理干净', async () => {
  const repo = makeGateRepo({
    baseline: { 'src/base.js': 'export const base = 1\n' },
  })
  try {
    write(repo.root, 'src/own1.js', 'export const own1 = 1\n')
    write(repo.root, 'src/own2.js', 'export const own2 = 1\n')
    const mk = (changeName, file) => runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: [file], changeName, skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    const [g1, g2] = await Promise.all([mk('chg-c1', 'src/own1.js'), mk('chg-c2', 'src/own2.js')])
    assert.equal(g1.action, 'pass')
    assert.equal(g2.action, 'pass')
    const wt = git(repo.root, ['worktree', 'list', '--porcelain'])
    const lines = wt.split('\n').filter((l) => l.startsWith('worktree '))
    assert.equal(lines.length, 1, `快照 worktree 应已清理：\n${wt}`)
  } finally {
    cleanupRepo(repo.root)
  }
})

test('e2e 他侧失败与本变更失败并存：基线存量 + 本变更新增 → 只按新增判 A 阻断', async () => {
  const repo = makeGateRepo({
    baseline: {
      'src/dead.js': 'export const dead = 1 // DEADMARK\n',
      'src/base.js': 'export const base = 1\n',
    },
  })
  try {
    write(repo.root, 'src/own.js', 'export const own = 1 // DEADMARK\n')
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-mix', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'fail')
    assert.equal(gate.attribution.verdict, 'A')
    assert.equal(gate.attribution.allowed, false)
    assert.ok((gate.attribution.addedSignatures || []).some((x) => x.includes('src/own.js')))
    assert.ok(!(gate.attribution.addedSignatures || []).some((x) => x.includes('src/dead.js')), '基线存量失败不得计为本变更新增')
    assert.ok(gate.attribution.evidence.setDiff.counts.baseline >= 1 && gate.attribution.evidence.setDiff.counts.subject >= 2)
  } finally {
    cleanupRepo(repo.root)
  }
})

test('验收矩阵：验证执行期间发生其他提交——隔离指纹不失效，主仓回退指纹判漂移', () => {
  const repo = makeGateRepo({ baseline: { 'src/base.js': 'export const base = 1\n' } })
  try {
    write(repo.root, 'src/own.js', 'export const own = 1\n')
    const files = ['src/own.js']
    const fp1 = computeVerificationFingerprint({ cwd: repo.root, files, baselineCommit: repo.base, selection: { changeName: 'c' } })
    // 模拟验证执行期间他侧提交
    write(repo.root, 'src/foreign-later.js', 'export const f = 1\n')
    git(repo.root, ['add', 'src/foreign-later.js'])
    git(repo.root, ['commit', '-q', '-m', 'other session commit during verification'])
    const fp2 = computeVerificationFingerprint({ cwd: repo.root, files, baselineCommit: repo.base, selection: { changeName: 'c' } })
    assert.equal(compareVerificationFingerprints(fp1, fp2).drifted, false, '隔离输入指纹只绑定 own 面+基线，他侧提交不失效')
    // 主仓回退模式：同一他侧提交 → HEAD 变化判漂移
    const g1 = computeVerificationFingerprint({ cwd: repo.root, files, baselineCommit: repo.base, includeGitState: true })
    write(repo.root, 'src/foreign-later2.js', 'export const f2 = 1\n')
    git(repo.root, ['add', 'src/foreign-later2.js'])
    git(repo.root, ['commit', '-q', '-m', 'another commit'])
    const g2 = computeVerificationFingerprint({ cwd: repo.root, files, baselineCommit: repo.base, includeGitState: true })
    const gd = compareVerificationFingerprints(g1, g2)
    assert.equal(gd.drifted, true)
    assert.ok(gd.changed.includes('HEAD'))
  } finally {
    cleanupRepo(repo.root)
  }
})

test('验收矩阵：快照构建失败、缓存损坏、异常退出与恢复——账本损坏 fail-open 不崩，非法基线判 D 阻断', async () => {
  const repo = makeGateRepo({ baseline: { 'src/base.js': 'export const base = 1\n' } })
  try {
    write(repo.root, 'src/own.js', 'export const own = 1\n')
    // 损坏快照账本（异常退出/断电残端形态）
    mkdirSync(join(repo.specBase, '.runtime'), { recursive: true })
    writeFileSync(join(repo.specBase, '.runtime', 'active-gate-snapshots.json'), '{bad json')
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-bad',
      skipSentinel: true, verifyInput: { baselineCommit: 'deadbeefdeadbeef', ownership: null },
    })
    assert.equal(gate.action, 'fail')
    assert.equal(gate.attribution.verdict, 'D')
    assert.equal(gate.attribution.allowed, false)
    // 合法基线 + 损坏账本仍可恢复构建隔离输入并校验通过
    const gate2 = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-ok',
      skipSentinel: true, verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate2.action, 'pass', gate2.reason)
    assert.equal(gate2.isolation.mode, 'isolated-baseline')
  } finally {
    cleanupRepo(repo.root)
  }
})

test('同一归属快照贯穿选测验证冻结与归档口径一致：inputManifestSha 绑定 meta 且清单变化使证据不可复用', () => {
  const repo = makeGateRepo({ baseline: { 'src/base.js': 'export const base = 1\n' } })
  try {
    write(repo.root, 'src/own.js', 'export const own = 1\n')
    const files = ['src/own.js']
    const sha1 = computeVerificationFingerprint({ cwd: repo.root, files, baselineCommit: repo.base, selection: { changeName: 'chg' } }).composite
    const plan = { items: [{ name: 'test', sources: ['inferred'], required: false, repo: 'main', cwd: '', command: 'node --test', dedupKey: 'k1', execChannel: 'adapter', presetStatus: null }] }
    const metaStored = bindVerifyEvidenceMeta({ plan, head: 'h1', dirtyFaceHash: 'd1', anchorHash: 'a1', checksConfigHash: 'c1', depsHash: 'x1', inputManifestSha: sha1 })
    assert.equal(metaStored.inputManifestSha, sha1)
    assert.equal(revalidateVerifyEvidence(metaStored, metaStored).valid, true)
    // 本变更文件内容变化 → 清单摘要变化 → 证据失效
    write(repo.root, 'src/own.js', 'export const own = 2\n')
    const sha2 = computeVerificationFingerprint({ cwd: repo.root, files, baselineCommit: repo.base, selection: { changeName: 'chg' } }).composite
    assert.notEqual(sha2, sha1)
    const metaNow = bindVerifyEvidenceMeta({ plan, head: 'h1', dirtyFaceHash: 'd1', anchorHash: 'a1', checksConfigHash: 'c1', depsHash: 'x1', inputManifestSha: sha2 })
    const rv = revalidateVerifyEvidence(metaNow, metaStored)
    assert.equal(rv.valid, false)
    assert.ok(rv.drift.includes('inputManifestSha'))
    // 复用五条件：输入清单变化 → 不可复用
    const priorItem = { name: 'test', sources: ['inferred'], required: false, repo: 'main', cwd: '', command: 'node --test', dedupKey: 'k1', presetStatus: null, status: 'executed', exitCode: 0, outputSha256: 'abc' }
    const expectedItem = { ...priorItem }
    const reuse = evaluateReuseChecks({ priorItem, priorMeta: metaStored, expectedItem, metaNow })
    assert.equal(reuse.reusable, false)
    assert.ok(reuse.reasons.includes('inputAndScopeSame'))
  } finally {
    cleanupRepo(repo.root)
  }
})

test('e2e 归属 D：own 文件本地依赖无法解析 → 构建 fail-closed D 阻断（不以 module not found 崩成测试失败）', async () => {
  const repo = makeGateRepo({ baseline: { 'src/base.js': 'export const base = 1\n' } })
  try {
    write(repo.root, 'src/own.js', "import { x } from './missing-local.js'\nexport const own = x\n")
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-dep-d', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'fail')
    assert.equal(gate.attribution.verdict, 'D')
    assert.equal(gate.attribution.allowed, false)
    assert.ok(String(gate.attribution.reason).includes('本地依赖无法解析'))
  } finally {
    cleanupRepo(repo.root)
  }
})

// ── 反例验收矩阵（2026-12-30-verify-snapshot-semantics-v2 / FR-05）：因果归属必须区分失败位置与失败原因 ──

test('e2e 反例：本变更引入缺陷失败落在他侧测试文件 → revert-own 对照通过 → A 阻断', async () => {
  const repo = makeGateRepo({
    baseline: {
      'src/lib.js': 'export function f() { return 1 }\n',
      'test/his.test.mjs': "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { f } from '../src/lib.js'\ntest('his test f is 1', () => assert.equal(f(), 1))\n",
    },
    testCmd: 'node --test',
  })
  try {
    // 本变更 own 提交把 f 改坏 → 他侧既有测试失败（失败位置在他侧测试，但原因属本变更）
    write(repo.root, 'src/lib.js', 'export function f() { return 2 }\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'fix: own lib bug (chg-ownbug task-01)'])
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/lib.js'], changeName: 'chg-ownbug', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'fail', `本变更引入缺陷（即便失败在他侧测试文件）必须阻断：${gate.reason}`)
    assert.equal(gate.attribution.verdict, 'A')
    assert.equal(gate.attribution.allowed, false)
  } finally {
    cleanupRepo(repo.root)
  }
})

test('e2e 反例：本变更与他侧同时存在失败 → A 阻断', async () => {
  const repo = makeGateRepo({
    baseline: { 'src/base.js': 'export const base = 1\n' },
  })
  try {
    // own 提交引入死导出
    write(repo.root, 'src/own-dead.js', 'export const ownDead = 1 // DEADMARK\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: own dead export (chg-both task-01)'])
    // 他侧提交也引入死导出
    write(repo.root, 'src/foreign-dead.js', 'export const foreignDead = 1 // DEADMARK\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: foreign dead export (other-change task-01)'])
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own-dead.js'], changeName: 'chg-both', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'fail', `双方同时有失败时必须阻断（revert-own 不能覆盖本变更自己的失败签名）：${gate.reason}`)
    assert.equal(gate.attribution.verdict, 'A')
    assert.equal(gate.attribution.allowed, false)
    assert.ok((gate.attribution.addedSignatures || []).some((s) => s.includes('src/own-dead.js')), '本变更自己的死导出签名仍在新增列表')
  } finally {
    cleanupRepo(repo.root)
  }
})

test('e2e 反例：两侧修改组合后才发生失败 → A 阻断', async () => {
  const repo = makeGateRepo({
    baseline: {
      'src/lib.js': 'export const base = 1\n',
      'test/base.test.mjs': "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('base ok', () => assert.equal(1, 1))\n",
    },
    testCmd: 'node --test',
  })
  try {
    // own 提交新增导出 x=1（单独看无害）
    write(repo.root, 'src/lib.js', 'export const base = 1\nexport const x = 1\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: own add x (chg-combo task-01)'])
    // 他侧提交新增测试期望 x===2（单独看缺 x 亦失败）→ 两侧组合才决定失败形态
    write(repo.root, 'test/combo.test.mjs', "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { x } from '../src/lib.js'\ntest('combo expects 2', () => assert.equal(x, 2))\n")
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'test: foreign combo test (other-change task-01)'])
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/lib.js'], changeName: 'chg-combo', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'fail', `组合失败（test 用例名签名不足以作因果证据）应阻断：${gate.reason}`)
    assert.equal(gate.attribution.verdict, 'A')
    assert.equal(gate.attribution.allowed, false)
  } finally {
    cleanupRepo(repo.root)
  }
})

test('e2e 反例：他侧缺陷导致本变更测试失败 → 证据不足保持阻断', async () => {
  const repo = makeGateRepo({
    baseline: {
      'src/lib.js': 'export function f() { return 1 }\n',
      'test/base.test.mjs': "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('base ok', () => assert.equal(1, 1))\n",
    },
    testCmd: 'node --test',
  })
  try {
    // own 提交新增测试断言 f()===1
    write(repo.root, 'test/own.test.mjs', "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { f } from '../src/lib.js'\ntest('own test f is 1', () => assert.equal(f(), 1))\n")
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'test: own test (chg-own2 task-01)'])
    // 他侧提交把 f 改坏 → 本变更测试失败
    write(repo.root, 'src/lib.js', 'export function f() { return 2 }\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'fix: foreign breaks f (other-change task-01)'])
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['test/own.test.mjs'], changeName: 'chg-own2', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    // 移除本变更后该测试（own 新增）不存在 → revert-own 对照无此失败 → 无法证明 → 证据不足保持阻断（A）
    assert.equal(gate.action, 'fail', `测试仅用例名签名不作因果证据，证据不足保持阻断：${gate.reason}`)
    assert.equal(gate.attribution.verdict, 'A')
    assert.equal(gate.attribution.allowed, false)
  } finally {
    cleanupRepo(repo.root)
  }
})

test('e2e P2 场景回归：他侧 untracked 测试混入 changedFiles 不被选测/拷贝，隔离 gate 通过不判 A', async () => {
  // 复现 P2 收口实测（2026-12-30-verify-snapshot-face-sync）：flow done 的 changedFiles 含他侧未提交/untracked 文件，
  // 旧行为把 untracked 测试拷入快照并选测（其 import 的他侧未提交 src 导出在快照 HEAD 版不存在）→ SyntaxError → 误判 A。
  const repo = makeGateRepo({
    baseline: {
      'src/lib.js': 'export const a = 1\n',
      'test/base.test.mjs': "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('base ok', () => assert.equal(1, 1))\n",
    },
    testCmd: 'node --test',
  })
  try {
    // 本变更 own 提交
    write(repo.root, 'src/own.js', 'export const own = 1\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: own change (chg-face task-01)'])
    // 并行会话未提交脏改：src/lib.js 加导出 CHILD + untracked 消费测试（HEAD 版 lib 无 CHILD → SyntaxError）
    write(repo.root, 'src/lib.js', 'export const a = 1\nexport const CHILD = 1\n')
    write(repo.root, 'test/foreign-wip.test.mjs', "import { test } from 'node:test'\nimport { CHILD } from '../src/lib.js'\ntest('foreign wip', () => CHILD())\n")
    const ownership = {
      files: [
        { path: 'src/own.js', attribution: 'own', declared: true, hunks: [] },
        { path: 'src/lib.js', attribution: 'ambiguous', declared: false, hunks: [{ side: 'unstaged', attribution: 'ambiguous', anchorOwnership: ['ambiguous'], patchHash: 'p1' }] },
        { path: 'test/foreign-wip.test.mjs', attribution: 'ambiguous', declared: false, hunks: [{ side: 'unstaged', attribution: 'ambiguous', anchorOwnership: [], patchHash: 'p2' }] },
      ],
    }
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase,
      changedFiles: ['src/own.js', 'src/lib.js', 'test/foreign-wip.test.mjs'],
      changeName: 'chg-face', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership },
    })
    assert.equal(gate.action, 'pass', `P2 场景不应误判（他侧 untracked 测试不得混入）：${gate.reason}`)
    assert.equal(gate.attribution, null)
    assert.ok(gate.isolation, '应走隔离模式')
    assert.deepEqual(gate.isolation.skippedForeignFiles, ['src/lib.js', 'test/foreign-wip.test.mjs'], '非 own 脏扫文件被过滤并留痕')
  } finally {
    cleanupRepo(repo.root)
  }
})

test('FR-02 lint 先行 fail-fast：lint 判 A 短路不执行 test 与基线 test 对照', async () => {
  const repo = makeGateRepo({
    baseline: {
      'src/base.js': 'export const base = 1\n',
      'test/base.test.mjs': "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('base ok', () => assert.equal(1, 1))\n",
    },
    testCmd: 'node --test',
  })
  try {
    write(repo.root, 'src/own.js', 'export const own = 1 // DEADMARK\n')
    const gate = await runQuickTestLintGate({
      cwd: repo.root, specBase: repo.specBase, changedFiles: ['src/own.js'], changeName: 'chg-failfast', skipSentinel: true,
      verifyInput: { baselineCommit: repo.base, ownership: null },
    })
    assert.equal(gate.action, 'fail', '门强度不降低：lint 判 A 仍阻断')
    assert.equal(gate.attribution.verdict, 'A')
    assert.equal(gate.attribution.allowed, false)
    assert.ok((gate.failed || []).includes('lint'))
    assert.equal(gate.test, null, 'lint 判 A 短路：test 不得执行（test 结果为 null）')
    assert.equal(gate.timing.testMs, null, '短路时 test 耗时无值')
    assert.equal(typeof gate.timing.lintMs, 'number')
    assert.ok(typeof gate.timing.baselineControlMs === 'number' && gate.timing.baselineControlMs >= 0, 'lint-only 基线对照已执行并计时')
    assert.ok((gate.attribution.addedSignatures || []).some((s) => s.includes('src/own.js')))
  } finally {
    cleanupRepo(repo.root)
  }
})
