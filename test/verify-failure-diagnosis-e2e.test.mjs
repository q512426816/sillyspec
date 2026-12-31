/**
 * verify-failure-diagnosis-e2e.test.mjs — FR-01 / FR-02 / FR-03 端到端：
 * micro 验证失败首次输出含失败用例/位置/断言/证据/复现与恢复命令；test-result.json 落 diagnosis
 * 且失败 evidence 附 diagnosis、成功路径零新增字段；flow status / next / --json 只读同源呈现
 * verify_failure、成功收口清空；日志缺失容错；并发同秒目录唯一化。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { writeRunResult } from '../src/verify-postcheck.js'
import { runVerifyPlan } from '../src/verify-plan.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

function cleanup(dir) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ } }

function cli(cwd, args, { snapshot = false } = {}) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd, encoding: 'utf8', timeout: 180_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0', ...(snapshot ? {} : { SILLYSPEC_QUICK_GATE_SNAPSHOT_OFF: '1' }) },
  })
}

const RUNNER_FAIL = `console.log(\`TAP version 13
# Subtest: 示例失败用例：预期相等
not ok 1 - 示例失败用例：预期相等
  ---
  duration_ms: 3
  type: 'test'
  location: 'test/fail.test.mjs:4:3'
  error: |-
    Expected values to be strictly equal:

    2 !== 3

    ❌ 未引用导出 1 项（src/ 死码：src+test 其余文件零引用）：
      - src/flow-draft.js: export repairDesignStructure 在 src/+test/ 其余文件零引用
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 3
  actual: 2
  operator: 'strictEqual'
  ...
ok 2 - 通过用例
1..2\`)
process.exit(1)
`

const RUNNER_PASS = `console.log(\`TAP version 13
ok 1 - 示例失败用例：预期相等
1..2\`)
process.exit(0)
`

function makeMicroRepo(change) {
  const cwd = mkdtempSync(join(tmpdir(), 'vdg-'))
  const run = (args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim()
  run(['init', '-q']); run(['config', 'user.email', 't@t']); run(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'),
    'project:\n  type: generic\ntest_strategy: full\ncommands:\n  test: "node runner.js"\n  lint: "node -e 0"\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/.runtime/\n.sillyspec/changes/\n')
  run(['add', '.']); run(['commit', '-q', '-m', 'base'])
  const st = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro（用户说直接做这个小修）', '--input', '验证失败诊断端到端测试\n\n成功标准：\n- 失败输出含诊断'])
  assert.equal(st.status, 0, `start 失败：${st.stdout}\n${st.stderr}`)
  mkdirSync(join(cwd, 'src'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
  writeFileSync(join(cwd, 'runner.js'), RUNNER_FAIL)
  run(['add', 'src/a.js', 'runner.js', '.sillyspec/local.yaml'])
  run(['commit', '-q', '-m', `feat: demo (${change})`])
  return { cwd, run, change }
}

function setRunnerPassing(cwd, change) {
  writeFileSync(join(cwd, 'runner.js'), RUNNER_PASS)
  execFileSync('git', ['add', 'runner.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `fix: pass (${change})`], { cwd, stdio: 'pipe' })
}

function latestVerifyRun(cwd) {
  const runs = join(cwd, '.sillyspec', '.runtime', 'verify-runs')
  const dirs = readdirSync(runs).filter((d) => existsSync(join(runs, d, 'test-result.json'))).sort()
  const latest = dirs[dirs.length - 1]
  return { dir: join(runs, latest), name: latest, json: JSON.parse(readFileSync(join(runs, latest, 'test-result.json'), 'utf8')) }
}

/** 从可能混有日志的 stdout 中抽取最后一个 JSON 对象（flow done --json）。 */
function extractLastJson(stdout) {
  const s = String(stdout || '')
  for (let i = s.lastIndexOf('{'); i >= 0; i = s.lastIndexOf('{', i - 1)) {
    try { return JSON.parse(s.slice(i)) } catch { /* 继续往前找 */ }
  }
  throw new Error('未找到 JSON 对象')
}

test('micro 验证失败首次输出即含失败用例、位置、根因、证据路径与复现/恢复命令', () => {
  const change = '2026-12-30-vdg-first'
  const { cwd } = makeMicroRepo(change)
  try {
    // 开启隔离快照路径：验证快照内写下的诊断路径在回拷后被重映射为主仓路径
    const d = cli(cwd, ['flow', 'done', '--change', change], { snapshot: true })
    assert.notEqual(d.status, 0, 'micro 验证失败应阻断')
    const err = d.stderr
    assert.match(err, /micro 验证失败/, '既有首行保留')
    assert.match(err, /❌ 验证失败｜/, '首次输出即含诊断头')
    assert.match(err, /示例失败用例：预期相等/, '失败用例名（不含时长后缀）')
    assert.match(err, /test\/fail\.test\.mjs:4:3/, '失败位置（文件:行:列）')
    assert.match(err, /AssertionError/, '断言类型')
    assert.match(err, /预期 3 \/ 实际 2/, '预期/实际')
    assert.match(err, /底层错误：.*未引用导出.*src\/flow-draft\.js/, '底层错误摘要')
    assert.match(err, /已通过：/, '已通过项')
    assert.match(err, /证据：.*verify-runs.*test-result\.json/, '证据路径')
    assert.ok(!/证据：.*sillyspec-gate-/.test(err), '快照路径已重映射为主仓路径')
    assert.match(err, /复现（只读直跑，不改状态）：.*node runner\.js/, '复现命令')
    assert.match(err, new RegExp(`恢复（修好后重跑）：sillyspec flow done --change ${change}`), '恢复命令')
    assert.match(err, /归属：unknown/, '归属无证据不编造')

    // test-result.json 落 diagnosis + run_id 关联本次运行
    const { json, name } = latestVerifyRun(cwd)
    assert.equal(json.status, 'failed')
    assert.ok(json.diagnosis && typeof json.diagnosis === 'object', 'test-result.json 含 diagnosis')
    assert.equal(json.diagnosis.schema, 1)
    assert.equal(json.diagnosis.change, change)
    assert.equal(json.diagnosis.run_id, name, 'run_id == 本次 verify-runs 目录名')
    assert.equal(json.diagnosis.attribution.verdict, 'unknown')
    const item = json.diagnosis.items[0]
    assert.equal(item.name, 'test')
    assert.equal(item.exit_code, 1)
    assert.equal(item.failure_kind, 'exit-nonzero')
    assert.equal(item.extraction, 'structured')
    assert.ok(item.result_path && item.result_path.includes('verify-runs'), `诊断内证据路径：${item.result_path}`)
    const f = item.failures[0]
    assert.equal(f.test_name, '示例失败用例：预期相等')
    assert.equal(f.location, 'test/fail.test.mjs:4:3')
    assert.equal(f.error_type, 'AssertionError')
    assert.equal(f.expected, '3')
    assert.equal(f.actual, '2')
    assert.match(f.root_cause, /未引用导出/)

    // flow-state 写 verify_failure 摘要（run_id/result_path/failed_items/summary）
    const st = yaml.load(readFileSync(join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml'), 'utf8'))
    assert.ok(st.verify_failure && typeof st.verify_failure === 'object', 'flow-state 含 verify_failure')
    assert.equal(st.verify_failure.run_id, name)
    assert.deepEqual(st.verify_failure.failed_items, ['test'])
    assert.match(st.verify_failure.result_path, /test-result\.json$/)
    assert.ok(st.verify_failure.result_path.startsWith(cwd), '摘要证据路径指向主仓')
    assert.match(st.verify_failure.summary, /失败/)
  } finally {
    cleanup(cwd)
  }
})

test('test-result.json 落 diagnosis 且失败 evidence 附 diagnosis，成功路径零新增字段', async () => {
  // 证据透传：adapter 失败项带 diagnosis；shell 失败项附 diagnosis
  const ev = await runVerifyPlan({ items: [{ name: 'test', sources: ['inferred'], required: false, repo: 'main', cwd: '', command: 'fake', dedupKey: 'k1', execChannel: 'adapter' }] }, {
    cwd: process.cwd(), changeName: 'c',
    runner: async () => ({ exitCode: 1, status: 'failed', output: 'Error: boom', diagnosis: { schema: 1, items: [{ name: 'test' }] } }),
  })
  assert.deepEqual(ev[0].diagnosis, { schema: 1, items: [{ name: 'test' }] }, 'adapter 失败 evidence 附 diagnosis')
  const tmp = mkdtempSync(join(tmpdir(), 'vdg-shell-'))
  try {
    const ev2 = await runVerifyPlan({ items: [{ name: 'ad-hoc-1', sources: ['ad-hoc'], required: true, repo: 'main', cwd: tmp, command: 'node -e "console.error(\'Error: boom\'); process.exit(1)"', dedupKey: 'k2', execChannel: 'shell' }] }, { cwd: tmp, changeName: 'c' })
    assert.equal(ev2[0].status, 'failed')
    assert.ok(ev2[0].diagnosis, 'shell 失败项附 diagnosis')
    assert.equal(ev2[0].diagnosis.items[0].failure_kind, 'exit-nonzero')
    assert.match(ev2[0].diagnosis.items[0].failures[0].message, /boom/)
  } finally {
    cleanup(tmp)
  }

  // 成功路径：test-result.json 无 diagnosis、verify_plan evidence 无 diagnosis、verify_failure 清空
  const change = '2026-12-30-vdg-pass'
  const { cwd } = makeMicroRepo(change)
  try {
    const d1 = cli(cwd, ['flow', 'done', '--change', change])
    assert.notEqual(d1.status, 0)
    assert.ok(latestVerifyRun(cwd).json.diagnosis, '失败轮有 diagnosis')
    setRunnerPassing(cwd, change)
    const d2 = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d2.status, 0, `修复后收口应通过：\n${d2.stdout}\n${d2.stderr}`)
    const { json } = latestVerifyRun(cwd)
    assert.equal(json.status, 'passed')
    assert.equal('diagnosis' in json, false, '成功轮 test-result.json 无 diagnosis 字段')
    const archived = join(cwd, '.sillyspec', 'changes', 'archive', change)
    const stPath = existsSync(join(archived, 'flow-state.yaml')) ? join(archived, 'flow-state.yaml') : join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
    const st = yaml.load(readFileSync(stPath, 'utf8'))
    assert.equal(st.verify_failure, null, '成功收口清空 verify_failure')
    assert.ok(st.verify_plan && Array.isArray(st.verify_plan.items))
    for (const it of st.verify_plan.items) assert.equal('diagnosis' in it, false, '成功 evidence 不带 diagnosis')
  } finally {
    cleanup(cwd)
  }
})

test('flow status、next 与 --json 只读同源呈现 verify_failure，成功收口清空', () => {
  const change = '2026-12-30-vdg-read'
  const { cwd } = makeMicroRepo(change)
  try {
    const d1 = cli(cwd, ['flow', 'done', '--change', change])
    assert.notEqual(d1.status, 0)
    const fsPath = join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
    const before = readFileSync(fsPath, 'utf8')
    const beforeRuns = readdirSync(join(cwd, '.sillyspec', '.runtime', 'verify-runs')).length

    // flow status 人类输出：同源摘要 + 只读（flow-state 不变、verify-runs 不新增）
    const s = cli(cwd, ['flow', 'status', '--change', change])
    assert.equal(s.status, 0, s.stderr)
    assert.match(s.stdout, /最近验证失败/)
    assert.match(s.stdout, /失败/)
    assert.match(s.stdout, /证据：.*test-result\.json/)
    assert.match(s.stdout, new RegExp(`修复后重跑：sillyspec flow done --change ${change}`))
    assert.equal(readFileSync(fsPath, 'utf8'), before, 'flow status 只读不改 flow-state')
    assert.equal(readdirSync(join(cwd, '.sillyspec', '.runtime', 'verify-runs')).length, beforeRuns, 'flow status 不重跑验证')

    // flow status --json：verify_failure 字段与人类同源
    const sj = cli(cwd, ['flow', 'status', '--change', change, '--json'])
    assert.equal(sj.status, 0, sj.stderr)
    const obj = JSON.parse(sj.stdout.trim().split('\n').pop())
    assert.ok(obj.verify_failure && typeof obj.verify_failure === 'object')
    assert.match(obj.verify_failure.summary, /失败/)
    assert.match(obj.verify_failure.result_path, /test-result\.json$/)

    // next：state 指出失败摘要、next 指向修复后重跑 flow done
    const nx = cli(cwd, ['next', '--change', change])
    assert.equal(nx.status, 0, nx.stderr)
    const nxOut = nx.stdout + nx.stderr
    assert.match(nxOut, /验证失败/)
    assert.match(nxOut, new RegExp(`sillyspec flow done --change ${change}`))

    // flow done --json 失败：结果 JSON 含 verify_failure 与 failed 码
    const dj = cli(cwd, ['flow', 'done', '--change', change, '--json'])
    assert.notEqual(dj.status, 0)
    const djObj = extractLastJson(dj.stdout)
    assert.equal(djObj.status, 'failed')
    assert.ok(['verify_test_failed', 'verify_lint_failed', 'test_failed'].includes(djObj.reason_code), djObj.reason_code)
    assert.ok(djObj.verify_failure && typeof djObj.verify_failure === 'object', '--json 同源 verify_failure')
    assert.match(djObj.verify_failure.summary, /失败/)

    // 日志缺失容错：删除 verify-runs 后 flow status 仍可读、标「证据文件已清理/不可读」
    const runsDir = join(cwd, '.sillyspec', '.runtime', 'verify-runs')
    for (const d of readdirSync(runsDir)) rmSync(join(runsDir, d), { recursive: true, force: true })
    const s2 = cli(cwd, ['flow', 'status', '--change', change])
    assert.equal(s2.status, 0, s2.stderr)
    assert.match(s2.stdout, /最近验证失败/)
    assert.match(s2.stdout, /证据文件已清理\/不可读/)

    // 成功收口后：verify_failure 清空、status/next 不再显示失败
    setRunnerPassing(cwd, change)
    const d2 = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d2.status, 0, `修复后收口应通过：\n${d2.stdout}\n${d2.stderr}`)
    const s3 = cli(cwd, ['flow', 'status', '--change', change])
    assert.equal(s3.status, 0)
    assert.doesNotMatch(s3.stdout, /最近验证失败/)
    const nx3 = cli(cwd, ['next', '--change', change])
    assert.doesNotMatch(nx3.stdout + nx3.stderr, /验证失败/)
  } finally {
    cleanup(cwd)
  }
})

test('并发同秒落盘：writeRunResult 目录唯一化不互相覆盖', () => {
  const specBase = mkdtempSync(join(tmpdir(), 'vdg-spec-'))
  try {
    const r1 = { command: 'a', exitCode: 1, status: 'failed', durationMs: 1, outputTail: 'x', reason: 'r', resultPath: null, diagnosis: { schema: 1, change: 'c1', run_id: null, ran_at: null, summary: 's', items: [], passed_items: [], attribution: { verdict: 'unknown', confidence: 'unknown', evidence: [] } } }
    const r2 = { command: 'b', exitCode: 1, status: 'failed', durationMs: 1, outputTail: 'y', reason: 'r', resultPath: null, diagnosis: { schema: 1, change: 'c2', run_id: null, ran_at: null, summary: 's', items: [], passed_items: [], attribution: { verdict: 'unknown', confidence: 'unknown', evidence: [] } } }
    writeRunResult({ specBase, changeName: 'c1', result: r1 })
    writeRunResult({ specBase, changeName: 'c2', result: r2 })
    assert.ok(r1.resultPath && r2.resultPath)
    assert.notEqual(r1.resultPath, r2.resultPath, '同秒两次落盘目录不同')
    assert.ok(existsSync(r1.resultPath) && existsSync(r2.resultPath))
    assert.equal(JSON.parse(readFileSync(r1.resultPath, 'utf8')).change, 'c1')
    assert.equal(JSON.parse(readFileSync(r2.resultPath, 'utf8')).change, 'c2')
    const j1 = JSON.parse(readFileSync(r1.resultPath, 'utf8'))
    assert.ok(j1.diagnosis && j1.diagnosis.run_id, 'diagnosis 回填 run_id')
  } finally {
    cleanup(specBase)
  }
})
