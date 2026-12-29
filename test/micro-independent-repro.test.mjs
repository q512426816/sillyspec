import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { hasGateRun, isMicroAutoTicked } from '../src/flow-state.js'
import { buildVerifyPlan, runVerifyPlan, assessVerifySufficiency, computeCodeDirtyFace } from '../src/verify-plan.js'
import { verifyPlanRunnerAdapter } from '../src/run/quick-audit.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const INPUT_OK = '修复头部注释错字并补充对应测试说明\n\n成功标准：\n- 注释修正生效\n- 测试断言通过'

const CHECK_JS = "const f=require('node:fs'); const a=f.readFileSync('src/a.js','utf8').trim(); f.appendFileSync('.sillyspec/hits.txt', process.argv[2]+':'+a+'\\n'); process.exit((a==='const a = 1' || a==='const a = 3') && process.argv[2]!=='other' ? 0 : 1)\n"

function cleanup(dir) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ } }

function localYaml({ testStrategy = null, commands = null, checks = null } = {}) {
  const lines = ['project:', '  type: generic']
  if (testStrategy) lines.push(`test_strategy: ${testStrategy}`)
  lines.push('flow:', '  mode: thin')
  if (commands && Object.keys(commands).length > 0) {
    lines.push('commands:')
    for (const [k, v] of Object.entries(commands)) lines.push(`  ${k}: ${JSON.stringify(v)}`)
  }
  if (checks && Object.keys(checks).length > 0) {
    lines.push('checks:')
    for (const [name, def] of Object.entries(checks)) {
      lines.push(`  ${name}:`, `    command: ${JSON.stringify(def.command)}`)
      if (def.required === true) lines.push('    required: true')
    }
  }
  return lines.join('\n') + '\n'
}

function makeRepo({ yamlText, withCheck = true, extraFiles = {} } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'micro-repro-'))
  const git = (...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' }).toString().trim()
  git('init', '-q')
  git('config', 'user.email', 't@t')
  git('config', 'user.name', 't')
  mkdirSync(join(cwd, 'src'), { recursive: true })
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 0\n')
  if (withCheck) writeFileSync(join(cwd, 'check.cjs'), CHECK_JS)
  for (const [rel, content] of Object.entries(extraFiles)) {
    const abs = join(cwd, rel)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, content)
  }
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/*\n!.sillyspec/local.yaml\n')
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), yamlText || localYaml())
  git('add', '--', 'src/a.js', ...(withCheck ? ['check.cjs'] : []), ...Object.keys(extraFiles), '.gitignore', '.sillyspec/local.yaml')
  git('commit', '-q', '-m', 'base')
  return { cwd, git }
}

function cli(cwd, args, env = {}) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0', ...env },
  })
}

function read(cwd, p) { try { return readFileSync(join(cwd, p), 'utf8') } catch { return '' } }
function readState(cwd, change) {
  const arch = join(cwd, '.sillyspec', 'changes', 'archive', change)
  const active = join(cwd, '.sillyspec', 'changes', change)
  const raw = existsSync(join(arch, 'flow-state.yaml')) ? readFileSync(join(arch, 'flow-state.yaml'), 'utf8') : readFileSync(join(active, 'flow-state.yaml'), 'utf8')
  return { dir: existsSync(arch) ? arch : active, archived: existsSync(arch), state: yaml.load(raw) || {}, raw }
}
function commitAll(cwd, git, change) {
  git('add', '--', 'src/a.js')
  git('commit', '-q', '-m', `fix: demo (${change})`)
}

function prepareV2Change(cwd, git, change) {
  const s = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--autopilot', '--no-review', '--input', 'dirty 门 e2e\n\n成功标准：\n- 收口门行为'])
  assert.equal(s.status, 0, `start 失败：${s.stdout}\n${s.stderr}`)
  const base = join(cwd, '.sillyspec', 'changes', change)
  writeFileSync(join(base, 'design.md'), readFileSync(join(base, 'design.md'), 'utf8')
    .replace(/^(本变更怎么解决问题|动哪些函数|逐行列出|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/gm, '$&\n不适用：返修反例——一行作答即合规')
    + '\n## 文件变更清单\n\n| 操作 | 路径 | 说明 |\n|---|---|---|\n| 新增 | src/work.js | 交付 |\n')
  writeFileSync(join(base, 'requirements.md'), readFileSync(join(base, 'requirements.md'), 'utf8')
    .replace(/^- （待撰写.*$/gm, '- 系统 MUST 达成该条标准行为（返修反例行为句）')
    .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：返修反例——无独立测试面'))
  writeFileSync(join(base, 'tasks.md'), '---\nauthor: fixture\n---\n\n# 任务注册表（Tasks）\n\n- [x] task-01: 交付 src/work.js（e2e 夹具）\n')
  writeFileSync(join(cwd, 'src', 'work.js'), 'export const a = 1\n')
  writeFileSync(join(cwd, 'ev.txt'), 'tick evidence\n')
  git('add', '--', 'ev.txt')
  git('commit', '-q', '-m', 'chore: task tick evidence (task-01)')
  git('add', '--', 'src/work.js')
  git('commit', '-q', '-m', `work (${change} task-01)`)
}

test('P0-1 反例：inferred runner skipped 不得映射为 executed；零执行/全 skipped 不充分（e2e+unit）', async () => {
  // unit：adapter skip → 证据 skipped / sufficiency 不充分
  const specBase = mkdtempSync(join(tmpdir(), 'micro-repro-sb-'))
  try {
    const adapter = verifyPlanRunnerAdapter({
      cwd: specBase, specBase, changeName: 'demo', skipSentinel: true,
      impl: async () => ({ action: 'skip', failed: [], reason: 'no commands configured', test: null, lint: null }),
    })
    const plan = buildVerifyPlan({ inferred: [{ name: 'test', command: 'inferred:test' }, { name: 'lint', command: 'inferred:lint' }], cwd: specBase })
    const ev = await runVerifyPlan(plan, { cwd: specBase, changeName: 'demo', runner: adapter })
    assert.equal(ev[0].status, 'skipped', `skip 不得映射为 executed：${JSON.stringify(ev[0])}`)
    assert.equal(ev[0].exitCode, null)
    assert.equal(assessVerifySufficiency(ev).sufficient, false, '零执行全 skipped 不得充分')
  } finally { cleanup(specBase) }

  // e2e：test_strategy full + commands unavailable → 全 skipped → 阻断不归档
  const { cwd, git } = makeRepo({ yamlText: localYaml({ testStrategy: 'full', commands: { test: 'unavailable', lint: 'unavailable' } }) })
  try {
    const change = '2026-12-21-micro-skips'
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK]).status, 0)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    commitAll(cwd, git, change)
    const d = cli(cwd, ['flow', 'done', '--change', change])
    assert.notEqual(d.status, 0, `全 skipped 应阻断：${d.stdout}\n${d.stderr}`)
    assert.match(d.stderr, /验证不充分|验证失败/)
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', 'archive', change)), false, '不得归档')
  } finally { cleanup(cwd) }
})

test('P0-1 反例：默认动态子集空（零执行）不得判充分归档', () => {
  const { cwd, git } = makeRepo({ withCheck: false })
  try {
    const change = '2026-12-21-micro-none'
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK]).status, 0)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    commitAll(cwd, git, change)
    const d = cli(cwd, ['flow', 'done', '--change', change])
    assert.notEqual(d.status, 0, `零执行不得归档：${d.stdout}\n${d.stderr}`)
    assert.match(d.stderr, /验证不充分|验证失败/)
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', 'archive', change)), false)
  } finally { cleanup(cwd) }
})

test('P0-3 反例：hasGateRun / isMicroAutoTicked 拒绝 failed / 不充分证据', () => {
  const vpOk = { items: [{ name: 'build', required: true, status: 'executed', exitCode: 0 }], expected_items: [{ name: 'build', required: true }], meta: { planHash: 'p' }, sufficiency: 'sufficient' }
  assert.equal(hasGateRun({ verify_plan: vpOk }), true)
  const vpFailed = { items: [{ name: 'build', required: true, status: 'failed', exitCode: 1 }], expected_items: [{ name: 'build', required: true }], meta: { planHash: 'p' }, sufficiency: 'sufficient' }
  assert.equal(hasGateRun({ verify_plan: vpFailed }), false, 'failed 证据不得视为 gate run 有效')
  assert.equal(isMicroAutoTicked({ mode: 'micro', auto_ticked: true, verify_plan: vpFailed }), false)
  const vpSkipped = { items: [{ name: 'test', required: false, status: 'skipped', exitCode: null }], expected_items: [{ name: 'test', required: false }], meta: { planHash: 'p' }, sufficiency: 'sufficient' }
  assert.equal(hasGateRun({ verify_plan: vpSkipped }), false, '全 skipped 不得视为 gate run 有效')
  const vpInsuff = { items: [{ name: 'build', required: true, status: 'executed', exitCode: 0 }], expected_items: [{ name: 'build', required: true }], meta: { planHash: 'p' }, sufficiency: 'insufficient' }
  assert.equal(hasGateRun({ verify_plan: vpInsuff }), false, 'sufficiency=insufficient 不得视为有效')
})

test('P0-2 反例：--freeze-dirty 冻结补丁必须包含被验证的脏工作区内容，重放可复现', () => {
  const { cwd, git } = makeRepo({ yamlText: localYaml({ testStrategy: 'skip', checks: { build: { command: 'node check.cjs build' } } }) })
  try {
    const change = '2026-12-21-micro-freeze'
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--check', 'build']).status, 0)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 2\n')
    commitAll(cwd, git, change)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n') // dirty：验证通过的工作区
    const d = cli(cwd, ['flow', 'done', '--change', change, '--freeze-dirty'])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    const st = readState(cwd, change)
    assert.equal(st.archived, true)
    assert.deepEqual(st.state.verify_plan.items.filter((x) => x.required === true).map((x) => [x.name, x.status, x.exitCode]), [['build', 'executed', 0]])
    const patch = read(cwd, '.sillyspec/changes/archive/' + change + '/change.patch')
    assert.match(patch, /\+const a = 1/, '冻结补丁须含被验证的脏工作区内容')
    assert.doesNotMatch(patch, /^\+const a = 2$/m, '不得只冻 HEAD 旧内容')
    // 冻结补丁重放：基线树 + change.patch → 重放内容应复现验证结果（pytest/node check exit 0）
    const replay = mkdtempSync(join(tmpdir(), 'micro-replay-'))
    try {
      mkdirSync(join(replay, 'src'), { recursive: true })
      mkdirSync(join(replay, '.sillyspec'), { recursive: true })
      writeFileSync(join(replay, 'src', 'a.js'), 'const a = 0\n')
      writeFileSync(join(replay, 'check.cjs'), CHECK_JS)
      const ap = spawnSync('git', ['apply', join(cwd, '.sillyspec', 'changes', 'archive', change, 'change.patch')], { cwd: replay, encoding: 'utf8' })
      assert.equal(ap.status, 0, `change.patch 重放失败：${ap.stderr}`)
      assert.equal(read(replay, 'src/a.js').trim(), 'const a = 1')
      const rc = spawnSync(process.execPath, ['check.cjs', 'build'], { cwd: replay, encoding: 'utf8' })
      assert.equal(rc.status, 0, '重放冻结补丁后验证须通过（与证据一致）')
    } finally { cleanup(replay) }
  } finally { cleanup(cwd) }
})

test('r4 反例：路径含 " b/" 的合法文件冻结补丁不得被段头解析歧义过滤，重放可复现', () => {
  const specialPath = 'src/模块 b/示例.js'
  const checkSpecial = "const f=require('node:fs'); const s=f.readFileSync('src/模块 b/示例.js','utf8').trim(); process.exit(s==='const s = 1'?0:1)\n"
  const { cwd } = makeRepo({
    yamlText: localYaml({ testStrategy: 'skip', checks: { build: { command: 'node check-b.cjs build' } } }),
    extraFiles: { [specialPath]: 'const s = 0\n', 'check-b.cjs': checkSpecial },
  })
  try {
    const change = '2026-12-21-micro-edgeb'
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--check', 'build']).status, 0)
    writeFileSync(join(cwd, specialPath), 'const s = 1\n') // dirty：路径含 " b/"（空格+非 ASCII）
    const d = cli(cwd, ['flow', 'done', '--change', change, '--freeze-dirty'])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    assert.equal(readState(cwd, change).archived, true)
    const patch = read(cwd, '.sillyspec/changes/archive/' + change + '/change.patch')
    assert.match(patch, /\+const s = 1/, '冻结补丁须含含 " b/" 路径文件的 diff 段（r4 P0：贪婪正则错切最后一个 " b/"）')
    // 冻结补丁重放：基线树 + change.patch → 复现被验证的脏工作区内容
    const replay = mkdtempSync(join(tmpdir(), 'micro-replay-b-'))
    try {
      mkdirSync(join(replay, 'src', '模块 b'), { recursive: true })
      writeFileSync(join(replay, specialPath), 'const s = 0\n')
      const ap = spawnSync('git', ['apply', join(cwd, '.sillyspec', 'changes', 'archive', change, 'change.patch')], { cwd: replay, encoding: 'utf8' })
      assert.equal(ap.status, 0, `change.patch 重放失败：${ap.stderr}`)
      assert.equal(readFileSync(join(replay, specialPath), 'utf8').trim(), 'const s = 1')
    } finally { cleanup(replay) }
  } finally { cleanup(cwd) }
})

test('P0-2 反例：同文件二次修改（断点重试）必须按内容漂移失效旧证据并重跑验证', () => {
  const { cwd } = makeRepo({ yamlText: localYaml({ testStrategy: 'skip', checks: { build: { command: 'node check.cjs build' } } }) })
  try {
    const change = '2026-12-21-micro-dirty'
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--check', 'build']).status, 0)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n') // dirty
    const d0 = cli(cwd, ['flow', 'done', '--change', change, '--freeze-dirty'], { SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
    assert.notEqual(d0.status, 0, '注入归档移动失败应中断')
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', 'archive', change)), false)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 2\n') // 同文件二次修改 → 内容漂移
    const d1 = cli(cwd, ['flow', 'done', '--change', change, '--freeze-dirty'])
    assert.notEqual(d1.status, 0, `漂移后应重验并因验证失败阻断：${d1.stdout}\n${d1.stderr}`)
    assert.match(d1.stderr, /验证失败|验证不充分/)
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', 'archive', change)), false)
    const hits = read(cwd, '.sillyspec/hits.txt').trim().split('\n')
    assert.ok(hits.includes('build:const a = 2'), `须对二次修改后的内容重跑验证（hits=${JSON.stringify(hits)}）`)
  } finally { cleanup(cwd) }
})

test('P0-2 反例：断点重试同文件改为另一通过内容 → 旧补丁失效、重验重建并重放一致', () => {
  const { cwd } = makeRepo({ yamlText: localYaml({ testStrategy: 'skip', checks: { build: { command: 'node check.cjs build' } } }) })
  try {
    const change = '2026-12-21-micro-retry-dirty'
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--check', 'build']).status, 0)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    const d0 = cli(cwd, ['flow', 'done', '--change', change, '--freeze-dirty'], { SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
    assert.notEqual(d0.status, 0)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 3\n')
    const d1 = cli(cwd, ['flow', 'done', '--change', change, '--freeze-dirty'])
    assert.equal(d1.status, 0, `${d1.stdout}\n${d1.stderr}`)
    const st = readState(cwd, change)
    assert.equal(st.archived, true)
    const patch = read(cwd, '.sillyspec/changes/archive/' + change + '/change.patch')
    assert.match(patch, /\+const a = 3/, '重验后的新内容须重新冻结进补丁')
    assert.doesNotMatch(patch, /^\+const a = 1$/m, '旧补丁不得残留')
  } finally { cleanup(cwd) }
})

test('P0-3/task-05 反例：inferred 全 skipped 时 metrics 侧门不得静默跳过（--verify 通过仍须被 metrics 失败阻断）', () => {
  const { cwd, git } = makeRepo({
    yamlText: localYaml({ testStrategy: 'full', commands: { test: 'unavailable', lint: 'unavailable', metrics: 'node metrics-fail.cjs' } }),
    extraFiles: { 'metrics-fail.cjs': "const f=require('node:fs'); f.appendFileSync(process.env.MICRO_METRICS_HIT || '.sillyspec/hits.txt', 'metrics\\n'); process.exit(7)\n" },
  })
  try {
    const change = '2026-12-21-micro-metrics-gate'
    const mark = join(cwd, '.sillyspec', 'metrics-hit.txt')
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--verify', 'node -e 0'])
    assert.equal(s.status, 0, `${s.stdout}\n${s.stderr}`)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    commitAll(cwd, git, change)
    const d = cli(cwd, ['flow', 'done', '--change', change], { MICRO_METRICS_HIT: mark })
    assert.notEqual(d.status, 0, `metrics 失败必须阻断：${d.stdout}\n${d.stderr}`)
    assert.match(d.stderr, /metrics|门禁 FAIL|验证失败/)
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', 'archive', change)), false, '不得归档')
    const hits = read(cwd, '.sillyspec/metrics-hit.txt').trim().split('\n').filter(Boolean)
    assert.ok(hits.includes('metrics'), `metrics 侧门须实际执行（hits=${JSON.stringify(hits)}；status=${d.status}；stderr=${d.stderr.slice(-800)}）`)
  } finally { cleanup(cwd) }
})

test('P0-3/task-02 反例：inferred 合入 named shell 后 metrics 侧门仍执行，同命令跨来源不重复执行', () => {
  const { cwd, git } = makeRepo({
    yamlText: localYaml({
      testStrategy: 'full',
      commands: { test: 'node check.cjs build', metrics: 'node metrics-fail.cjs' },
      checks: { build: { command: 'node check.cjs build' } },
    }),
    extraFiles: { 'metrics-fail.cjs': "const f=require('node:fs'); f.appendFileSync(process.env.MICRO_METRICS_HIT || '.sillyspec/hits.txt', 'metrics\\n'); process.exit(7)\n" },
  })
  try {
    const change = '2026-12-21-micro-merged-metrics'
    const mark = join(cwd, '.sillyspec', 'metrics-hit.txt')
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--check', 'build'])
    assert.equal(s.status, 0, `${s.stdout}\n${s.stderr}`)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    commitAll(cwd, git, change)
    const d = cli(cwd, ['flow', 'done', '--change', change], { MICRO_METRICS_HIT: mark })
    assert.notEqual(d.status, 0, `metrics 失败必须阻断：${d.stdout}\n${d.stderr}`)
    assert.match(d.stderr, /metrics|门禁 FAIL|验证失败/)
    const hits = read(cwd, '.sillyspec/hits.txt').trim().split('\n').filter(Boolean)
    assert.equal(hits.filter((h) => h === 'build:const a = 1').length, 1, `同命令跨来源单次执行（hits=${JSON.stringify(hits)}）`)
    const metricHits = read(cwd, '.sillyspec/metrics-hit.txt').trim().split('\n').filter(Boolean)
    assert.equal(metricHits.filter((h) => h === 'metrics').length, 1, `metrics 侧门执行一次（hits=${JSON.stringify(metricHits)}）`)
  } finally { cleanup(cwd) }
})

test('P0-3/task-02 反例（v3 轻量道）：inferred 全 skipped 时 metrics 侧门仍须执行并阻断 flow done', () => {
  const { cwd, git } = makeRepo({
    yamlText: localYaml({ testStrategy: 'full', commands: { test: 'unavailable', lint: 'unavailable', metrics: 'node metrics-fail.cjs' } }),
    extraFiles: { 'metrics-fail.cjs': "const f=require('node:fs'); f.appendFileSync(process.env.MICRO_METRICS_HIT || '.sillyspec/hits.txt', 'metrics\\n'); process.exit(7)\n" },
  })
  try {
    const change = '2026-12-21-thin-metrics-gate'
    const mark = join(cwd, '.sillyspec', 'metrics-hit.txt')
    prepareV2Change(cwd, git, change)
    const d = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change, '--verify', 'node -e 0'], { MICRO_METRICS_HIT: mark })
    assert.notEqual(d.status, 0, `metrics 失败必须阻断：${d.stdout}\n${d.stderr}`)
    assert.match(d.stderr, /metrics|测试门 FAIL|门禁 FAIL/)
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', 'archive', change)), false, '不得归档')
    const hits = read(cwd, '.sillyspec/metrics-hit.txt').trim().split('\n').filter(Boolean)
    assert.ok(hits.includes('metrics'), `metrics 侧门须实际执行（hits=${JSON.stringify(hits)}；status=${d.status}；stderr=${d.stderr.slice(-800)}）`)
  } finally { cleanup(cwd) }
})

test('P1-2 混合通道反例（micro）：inferred test adapter + inferred lint 合入 ad-hoc shell 时同命令不得重复执行', () => {
  const roleScript = "const fs=require('node:fs'); fs.appendFileSync(process.env.MICRO_ROLE_HITS, process.argv[2]+'\\n')\n"
  const { cwd, git } = makeRepo({
    yamlText: localYaml({ testStrategy: 'full', commands: { test: 'node role.cjs test', lint: 'node role.cjs lint' } }),
    extraFiles: { 'role.cjs': roleScript },
  })
  try {
    const change = '2026-12-21-micro-mixed-dup'
    const mark = join(cwd, '.sillyspec', 'role-hits.txt')
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--verify', 'node role.cjs lint'])
    assert.equal(s.status, 0, `${s.stdout}\n${s.stderr}`)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    commitAll(cwd, git, change)
    const d = cli(cwd, ['flow', 'done', '--change', change], { MICRO_ROLE_HITS: mark })
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    const hits = read(cwd, '.sillyspec/role-hits.txt').trim().split('\n').filter(Boolean)
    assert.equal(hits.filter((h) => h === 'lint').length, 1, `lint 不得被 gate 重复执行（hits=${JSON.stringify(hits)}）`)
    assert.equal(hits.filter((h) => h === 'test').length, 1, `test 执行一次（hits=${JSON.stringify(hits)}）`)
  } finally { cleanup(cwd) }
})

test('P1-2 混合通道反例（v3 轻量道）：inferred lint adapter + inferred test 合入 ad-hoc shell 时同命令不得重复执行', () => {
  const roleScript = "const fs=require('node:fs'); fs.appendFileSync(process.env.MICRO_ROLE_HITS, process.argv[2]+'\\n')\n"
  const { cwd, git } = makeRepo({
    yamlText: localYaml({ testStrategy: 'full', commands: { test: 'node role.cjs test', lint: 'node role.cjs lint' } }),
    extraFiles: { 'role.cjs': roleScript },
  })
  try {
    const change = '2026-12-21-thin-mixed-dup'
    const mark = join(cwd, '.sillyspec', 'role-hits.txt')
    prepareV2Change(cwd, git, change)
    const d = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change, '--verify', 'node role.cjs test'], { MICRO_ROLE_HITS: mark })
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    const hits = read(cwd, '.sillyspec/role-hits.txt').trim().split('\n').filter(Boolean)
    assert.equal(hits.filter((h) => h === 'test').length, 1, `test 不得被 gate 重复执行（hits=${JSON.stringify(hits)}）`)
    assert.equal(hits.filter((h) => h === 'lint').length, 1, `lint 执行一次（hits=${JSON.stringify(hits)}）`)
  } finally { cleanup(cwd) }
})

test('P0-3 反例：verify_plan 被篡改为 failed 后断点恢复不得被 auto_ticked 豁免（重验取真证）', () => {
  const { cwd, git } = makeRepo({ yamlText: localYaml({ testStrategy: 'skip', checks: { build: { command: 'node check.cjs build' } } }) })
  try {
    const change = '2026-12-21-micro-recheck'
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--check', 'build']).status, 0)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    commitAll(cwd, git, change)
    const d0 = cli(cwd, ['flow', 'done', '--change', change], { SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
    assert.notEqual(d0.status, 0)
    const fsPath = join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
    const rawObj = yaml.load(readFileSync(fsPath, 'utf8'))
    const it = rawObj.verify_plan.items[0]
    it.status = 'failed'
    it.exitCode = 1
    writeFileSync(fsPath, yaml.dump(rawObj))
    const d1 = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d1.status, 0, `${d1.stdout}\n${d1.stderr}`)
    const st = readState(cwd, change)
    assert.equal(st.archived, true)
    assert.ok(st.state.verify_plan.items.every((x) => x.status !== 'failed'), '归档证据不得保留 failed 项')
    const hits = read(cwd, '.sillyspec/hits.txt').trim().split('\n').filter((l) => l === 'build:const a = 1')
    assert.ok(hits.length >= 2, `须重新验证取真证据（hits=${JSON.stringify(hits)}）`)
  } finally { cleanup(cwd) }
})

test('P1-1 反例：--check 不得隐式执行未选择的 checks；required 项目强制项单独定义', () => {
  const { cwd: cwd1, git: git1 } = makeRepo({ yamlText: localYaml({ testStrategy: 'skip', checks: { build: { command: 'node check.cjs build' }, unused: { command: 'node check.cjs other' } } }) })
  try {
    const change = '2026-12-21-micro-selection'
    assert.equal(cli(cwd1, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--check', 'build']).status, 0)
    writeFileSync(join(cwd1, 'src', 'a.js'), 'const a = 1\n')
    commitAll(cwd1, git1, change)
    const d = cli(cwd1, ['flow', 'done', '--change', change])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    const hits = read(cwd1, '.sillyspec/hits.txt').trim().split('\n')
    assert.ok(hits.includes('build:const a = 1'))
    assert.equal(hits.some((h) => h.startsWith('other:')), false, '未选择的 unused 不得执行')
  } finally { cleanup(cwd1) }

  const { cwd: cwd2, git: git2 } = makeRepo({ yamlText: localYaml({ testStrategy: 'skip', checks: { build: { command: 'node check.cjs build', required: true }, unused: { command: 'node check.cjs other' } } }) })
  try {
    const change = '2026-12-21-micro-mandatory'
    assert.equal(cli(cwd2, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK]).status, 0)
    writeFileSync(join(cwd2, 'src', 'a.js'), 'const a = 1\n')
    commitAll(cwd2, git2, change)
    const d = cli(cwd2, ['flow', 'done', '--change', change])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    const hits = read(cwd2, '.sillyspec/hits.txt').trim().split('\n')
    assert.ok(hits.includes('build:const a = 1'), 'required 强制项无需 --check 也应执行')
    assert.equal(hits.some((h) => h.startsWith('other:')), false, '未选择且非强制项不得执行')
  } finally { cleanup(cwd2) }
})

test('P1-2 反例：commands.test 与 named check 同命令 → 解析实际命令后合并，单次执行且证据写真实命令', () => {
  const { cwd, git } = makeRepo({
    yamlText: localYaml({ testStrategy: 'full', commands: { test: 'node check.cjs build' }, checks: { build: { command: 'node check.cjs build' } } }),
  })
  try {
    const change = '2026-12-21-micro-twice'
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--check', 'build']).status, 0)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    commitAll(cwd, git, change)
    const d = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    const hits = read(cwd, '.sillyspec/hits.txt').trim().split('\n').filter(Boolean)
    assert.equal(hits.length, 1, `同命令不得重复执行（hits=${JSON.stringify(hits)}）`)
    const st = readState(cwd, change)
    assert.equal(st.archived, true)
    const buildItem = st.state.verify_plan.items.find((x) => x.name === 'build')
    assert.ok(buildItem, 'named build 证据在列')
    assert.equal(buildItem.command, 'node check.cjs build', '证据 command 须为实际命令')
    assert.ok(Array.isArray(buildItem.sources) && buildItem.sources.includes('inferred'), '合并项 sources 含 inferred')
    const receipt = read(cwd, '.sillyspec/changes/archive/' + change + '/close-receipt.md')
    assert.doesNotMatch(receipt, /inferred:test/, '收据证据表不得残留占位命令')
  } finally { cleanup(cwd) }
})

test('P1-1/config 读取失败态：local.yaml 损坏 → checks 读取 fail-soft（不拦主流程；显式 ad-hoc 仍执行收口）', () => {
  const { cwd, git } = makeRepo({ yamlText: localYaml({ testStrategy: 'skip', checks: { build: { command: 'node check.cjs build' } } }) })
  try {
    const change = '2026-12-21-micro-bad-yaml'
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--verify', 'node -e 0'])
    assert.equal(s.status, 0, `${s.stdout}\n${s.stderr}`)
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'checks:\n  build: [broken\n')
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    commitAll(cwd, git, change)
    const d = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    const st = readState(cwd, change)
    assert.equal(st.archived, true)
    assert.ok(st.state.verify_plan.items.some((x) => x.sources.includes('ad-hoc') && x.status === 'executed'))
  } finally { cleanup(cwd) }
})

const sha256Text = (s) => createHash('sha256').update(s).digest('hex')

test('P0-1 r3 反例：NUL 分隔 git status 解析覆盖中文/空格/引号/重命名/删除（统一解析器）', async () => {
  const mod = await import('../src/git-helper.js')
  assert.equal(typeof mod.parseGitStatusZ, 'function', 'git-helper 须导出 parseGitStatusZ')
  assert.equal(typeof mod.readGitStatusZ, 'function', 'git-helper 须导出 readGitStatusZ')
  const entries = mod.parseGitStatusZ([
    ' M src/中文 文件.js',
    'R  src/新 名.js',
    'src/旧 名.js',
    ' D src/删 除.js',
    '?? src/引"号.txt',
    'A  src/尾空格 ',
    '',
  ].join('\0'))
  assert.deepEqual(entries.map((e) => [e.x, e.y, e.path, e.orig]), [
    [' ', 'M', 'src/中文 文件.js', null],
    ['R', ' ', 'src/新 名.js', 'src/旧 名.js'],
    [' ', 'D', 'src/删 除.js', null],
    ['?', '?', 'src/引"号.txt', null],
    ['A', ' ', 'src/尾空格 ', null],
  ])
})

test('P0-1 r3 反例：computeCodeDirtyFace 对中文/空格/重命名/删除路径按内容指纹漂移', () => {
  const { cwd, git } = makeRepo({
    extraFiles: {
      'src/示例 文件.js': 'const a = 0\n',
      'src/旧 名.js': 'old\n',
      'src/删 除.js': 'bye\n',
    },
  })
  try {
    writeFileSync(join(cwd, 'src', '示例 文件.js'), 'const a = 1\n')
    git('mv', '--', 'src/旧 名.js', 'src/新 名.js')
    git('rm', '-q', '--', 'src/删 除.js')
    const r1 = computeCodeDirtyFace({ cwd })
    assert.ok(r1.files.some((f) => f === `src/示例 文件.js:${sha256Text('const a = 1\n')}`), `中文路径须按真实内容入指纹（files=${JSON.stringify(r1.files)}）`)
    assert.ok(r1.files.some((f) => f === `src/新 名.js:${sha256Text('old\n')}`), '重命名须取新路径内容')
    assert.ok(r1.files.includes('src/删 除.js:deleted'), '删除路径须标 deleted')
    assert.equal(r1.files.some((f) => /\\[0-7]{3}/.test(f)), false, '不得保留 Git 八进制转义路径')
    writeFileSync(join(cwd, 'src', '示例 文件.js'), 'const a = 2\n')
    const r2 = computeCodeDirtyFace({ cwd })
    assert.notEqual(r2.dirtyFaceHash, r1.dirtyFaceHash, '同文件内容修改必须使 dirtyFaceHash 漂移')
    assert.ok(r2.files.some((f) => f === `src/示例 文件.js:${sha256Text('const a = 2\n')}`))
  } finally { cleanup(cwd) }
})

test('P0-1 r3 反例：中文文件名 --freeze-dirty 真 CLI 收口，证据指纹与冻结补丁一致且可重放', () => {
  const checkScript = [
    "const fs=require('node:fs')",
    "const t=fs.readFileSync('src/示例 文件.js','utf8').trim()",
    "if (process.env.MICRO_CN_HIT) fs.appendFileSync(process.env.MICRO_CN_HIT, 'build:'+t+'\\n')",
    "process.exit(t==='const a = 1' ? 0 : 1)",
  ].join('\n') + '\n'
  const { cwd } = makeRepo({
    yamlText: localYaml({ testStrategy: 'skip', checks: { build: { command: 'node check-cn.cjs build' } } }),
    extraFiles: { 'src/示例 文件.js': 'const a = 0\n', 'check-cn.cjs': checkScript },
  })
  try {
    const change = '2026-12-21-micro-cn-dirty'
    const hit = join(cwd, '.sillyspec', 'cn-hit.txt')
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--check', 'build'], { MICRO_CN_HIT: hit })
    assert.equal(s.status, 0, `${s.stdout}\n${s.stderr}`)
    writeFileSync(join(cwd, 'src', '示例 文件.js'), 'const a = 1\n')
    const d = cli(cwd, ['flow', 'done', '--change', change, '--freeze-dirty'], { MICRO_CN_HIT: hit })
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    const st = readState(cwd, change)
    assert.equal(st.archived, true)
    assert.ok(read(cwd, '.sillyspec/cn-hit.txt').includes('build:const a = 1'), '验证须读取中文脏文件真实内容')
    const face = computeCodeDirtyFace({ cwd })
    assert.equal(st.state.verify_plan.meta.codeVersion.dirtyFaceHash, face.dirtyFaceHash, '证据 dirtyFaceHash 须与当前中文脏面内容一致')
    assert.ok(face.files.some((f) => f === `src/示例 文件.js:${sha256Text('const a = 1\n')}`))
    const patch = read(cwd, '.sillyspec/changes/archive/' + change + '/change.patch')
    assert.match(patch, /diff --git a\/src\/示例 文件\.js b\/src\/示例 文件\.js/)
    assert.match(patch, /\+const a = 1/)
    const replay = mkdtempSync(join(tmpdir(), 'micro-cn-replay-'))
    try {
      mkdirSync(join(replay, 'src'), { recursive: true })
      writeFileSync(join(replay, 'src', '示例 文件.js'), 'const a = 0\n')
      writeFileSync(join(replay, 'check-cn.cjs'), checkScript)
      const ap = spawnSync('git', ['apply', join(cwd, '.sillyspec', 'changes', 'archive', change, 'change.patch')], { cwd: replay, encoding: 'utf8' })
      assert.equal(ap.status, 0, `冻结补丁重放失败：${ap.stderr}`)
      assert.equal(read(replay, 'src/示例 文件.js').trim(), 'const a = 1', '重放冻结补丁须得到被验证内容')
    } finally { cleanup(replay) }
  } finally { cleanup(cwd) }
})

test('P0-1 r3 反例：中文文件断点二次修改必须按内容漂移失效旧证据、重验并重建补丁', () => {
  const checkScript = [
    "const fs=require('node:fs')",
    "const t=fs.readFileSync('src/示例 文件.js','utf8').trim()",
    "if (process.env.MICRO_CN_HIT) fs.appendFileSync(process.env.MICRO_CN_HIT, 'build:'+t+'\\n')",
    "process.exit(t==='const a = 1' || t==='const a = 3' ? 0 : 1)",
  ].join('\n') + '\n'
  const { cwd } = makeRepo({
    yamlText: localYaml({ testStrategy: 'skip', checks: { build: { command: 'node check-cn.cjs build' } } }),
    extraFiles: { 'src/示例 文件.js': 'const a = 0\n', 'check-cn.cjs': checkScript },
  })
  try {
    const change = '2026-12-21-micro-cn-resume'
    const hit = join(cwd, '.sillyspec', 'cn-hit.txt')
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK, '--check', 'build'], { MICRO_CN_HIT: hit }).status, 0)
    writeFileSync(join(cwd, 'src', '示例 文件.js'), 'const a = 1\n')
    const d0 = cli(cwd, ['flow', 'done', '--change', change, '--freeze-dirty'], { MICRO_CN_HIT: hit, SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
    assert.notEqual(d0.status, 0, '注入归档移动失败应中断')
    writeFileSync(hit, '')
    writeFileSync(join(cwd, 'src', '示例 文件.js'), 'const a = 3\n')
    const d1 = cli(cwd, ['flow', 'done', '--change', change, '--freeze-dirty'], { MICRO_CN_HIT: hit })
    assert.equal(d1.status, 0, `${d1.stdout}\n${d1.stderr}`)
    const hits = read(cwd, '.sillyspec/cn-hit.txt').trim().split('\n').filter(Boolean)
    assert.ok(hits.includes('build:const a = 3'), `中文文件内容漂移后须重验真实内容（hits=${JSON.stringify(hits)}）`)
    const st = readState(cwd, change)
    assert.equal(st.archived, true)
    const patch = read(cwd, '.sillyspec/changes/archive/' + change + '/change.patch')
    assert.match(patch, /\+const a = 3/, '补丁须含重验后的工作区内容')
    assert.doesNotMatch(patch, /^\+const a = 1$/m, '旧内容不得残留')
    assert.equal(st.state.verify_plan.meta.codeVersion.dirtyFaceHash, computeCodeDirtyFace({ cwd }).dirtyFaceHash)
  } finally { cleanup(cwd) }
})

test('P0-2 r3 反例：缺失强制检查项的持久化 verify_plan 不得复用，必须失效重验（micro）', () => {
  const checkScript = [
    "const fs=require('node:fs')",
    "const t=fs.readFileSync('src/a.js','utf8').trim()",
    "if (process.env.MICRO_P0_HIT) fs.appendFileSync(process.env.MICRO_P0_HIT, process.argv[2]+':'+t+'\\n')",
    "process.exit(t==='const a = 1' ? 0 : 1)",
  ].join('\n') + '\n'
  const { cwd, git } = makeRepo({
    yamlText: localYaml({
      testStrategy: 'skip',
      checks: {
        build: { command: 'node check-p0.cjs build', required: true },
        second: { command: 'node check-p0.cjs second', required: true },
      },
    }),
    extraFiles: { 'check-p0.cjs': checkScript },
  })
  try {
    const change = '2026-12-21-micro-recheck'
    const hit = join(cwd, '.sillyspec', 'p0-hit.txt')
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro test fixture', '--input', INPUT_OK]).status, 0)
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    commitAll(cwd, git, change)
    const d0 = cli(cwd, ['flow', 'done', '--change', change], { MICRO_P0_HIT: hit, SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
    assert.notEqual(d0.status, 0, '注入归档移动失败应中断')
    const first = read(cwd, '.sillyspec/p0-hit.txt').trim().split('\n').filter(Boolean)
    assert.ok(first.includes('second:const a = 1'), `首次须跑齐强制项（hits=${JSON.stringify(first)}）`)
    const fsPath = join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
    const flowState = yaml.load(readFileSync(fsPath, 'utf8'))
    flowState.verify_plan.items = flowState.verify_plan.items.filter((it) => it.name !== 'second')
    writeFileSync(fsPath, yaml.dump(flowState))
    writeFileSync(hit, '')
    const d1 = cli(cwd, ['flow', 'done', '--change', change], { MICRO_P0_HIT: hit })
    assert.equal(d1.status, 0, `${d1.stdout}\n${d1.stderr}`)
    const secondHits = read(cwd, '.sillyspec/p0-hit.txt').trim().split('\n').filter(Boolean)
    assert.ok(secondHits.includes('second:const a = 1'), `缺失强制项必须触发重验（hits=${JSON.stringify(secondHits)}）`)
    const st = readState(cwd, change)
    assert.equal(st.archived, true)
    assert.ok(st.state.verify_plan.items.some((it) => it.name === 'second' && it.required === true && it.status === 'executed'), '重验后证据须含强制项 second')
  } finally { cleanup(cwd) }
})
