import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { runQuickTestLintGate } from '../src/run/quick-audit.js'
import { readLatestAttribution } from '../src/run/verify-attribution.js'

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

test('e2e 并行隔离：他侧未提交语法错误 + 基线后他侧已提交实现均不进入验证面', async () => {
  const repo = makeGateRepo({
    baseline: { 'src/base.js': 'export const base = 1\n' },
  })
  try {
    // 他侧基线后提交（含死导出标记，若在 HEAD 快照中会让 lint 失败）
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
    assert.equal(gate.action, 'pass', `并行他侧文件不应污染：${gate.reason}`)
    assert.equal(gate.attribution, null)
    assert.equal(gate.isolation.mode, 'isolated-baseline')
    assert.equal(gate.isolation.baselineCommit, repo.base)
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
