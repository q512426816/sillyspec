import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { verifyMicro, draftMicroTasks, buildMicroSpecBaseline, writeMicroAnchor } from '../src/flow-micro.js'
import { isMicroAutoTicked, hasGateRun, projectVerifyPlanItems } from '../src/flow-state.js'
import { DRAFT_SCHEMA_V4, verifyFlowDrafts, redraftMissingArtifacts } from '../src/flow-draft.js'
import { buildVerifyPlan, bindVerifyEvidenceMeta, digestChecksConfig, resolveChecksSelection, computeCodeDirtyFace, computeDepsFingerprint } from '../src/verify-plan.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const sha256Text = (s) => createHash('sha256').update(String(s)).digest('hex')

/** Windows 文件句柄延迟（后台子进程/同步器）下 rmSync 可能 EPERM——清理 best-effort。 */
function cleanup(dir) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ } }

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'micro-'))
  const run = (args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim()
  run(['init', '-q'])
  run(['config', 'user.email', 't@t'])
  run(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), `project:\n  type: generic\ncommands:\n  test: \"node -e 0\"\nchecks:\n  smoke:\n    command: \"node -e 0\"\n    required: true\nflow:\n  mode: thin\n`)
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  run(['add', '.'])
  run(['commit', '-q', '-m', 'base'])
  return { cwd, run }
}

function cli(cwd, args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0' },
  })
}

const INPUT_OK = '修复头部注释错字并补充对应测试说明\n\n成功标准：\n- 注释修正生效\n- 测试断言通过'

test('flow start --micro：写 mode / micro_anchor / ledger schemaVersion 4，只生成 tasks.md（无三件）', () => {
  const { cwd } = makeRepo()
  try {
    const change = '2026-09-01-micro-a'
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT_OK])
    assert.equal(r.status, 0, `start 失败：${r.stdout}\n${r.stderr}`)
    const changeDir = join(cwd, '.sillyspec', 'changes', change)
    const fsText = readFileSync(join(changeDir, 'flow-state.yaml'), 'utf8')
    assert.match(fsText, /^mode:\s*micro$/m)
    assert.match(fsText, /^micro_anchor:/m)
    const ledger = JSON.parse(readFileSync(join(cwd, '.sillyspec', '.runtime', 'state', `draft-ledger-${change}.json`), 'utf8'))
    assert.equal(ledger.schemaVersion, 4)
    assert.equal(ledger.mode, 'micro')
    assert.ok(ledger.anchor && ledger.anchor.title)
    const tasksMd = readFileSync(join(changeDir, 'tasks.md'), 'utf8')
    for (const sec of ['## 范围', '## 做法', '## 风险', '## 验收']) assert.ok(tasksMd.includes(sec), sec)
    assert.match(tasksMd, /^- \[ \] task-01: /m)
    assert.match(tasksMd, /^- \[ \] task-02: /m)
    for (const f of ['proposal.md', 'requirements.md', 'design.md']) assert.equal(existsSync(join(changeDir, f)), false, `${f} 不应生成`)
  } finally {
    cleanup(cwd)
  }
})

test('flow start --micro：成功标准 0 条接受（单任务取标题）', () => {
  const { cwd } = makeRepo()
  try {
    const change = '2026-09-01-micro-b'
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', '只写标题没有任何成功标准段落说明'])
    assert.equal(r.status, 0, `start 失败：${r.stdout}\n${r.stderr}`)
    const tasksMd = readFileSync(join(cwd, '.sillyspec', 'changes', change, 'tasks.md'), 'utf8')
    assert.match(tasksMd, /^- \[ \] task-01: /m)
    assert.equal((tasksMd.match(/^- \[ \] task-\d+:/gm) || []).length, 1)
  } finally {
    cleanup(cwd)
  }
})

test('flow start --micro --auto-name：兼容自动命名 YYYY-MM-DD-micro-<8位hex>；缺 --change 报错引导语义化命名且不推荐 --auto-name', () => {
  const { cwd } = makeRepo()
  try {
    const r = cli(cwd, ['flow', 'start', '--micro', '--auto-name', '--input', INPUT_OK])
    assert.equal(r.status, 0, `auto-name start 失败：${r.stdout}\n${r.stderr}`)
    const dirs = readdirSync(join(cwd, '.sillyspec', 'changes'))
    const hit = dirs.filter((d) => /^\d{4}-\d{2}-\d{2}-micro-[0-9a-f]{8}$/.test(d))
    assert.equal(hit.length, 1, `期望 1 个自动命名目录，实得 ${JSON.stringify(dirs)}`)
    assert.ok(existsSync(join(cwd, '.sillyspec', 'changes', hit[0], 'flow-state.yaml')))
    const miss = cli(cwd, ['flow', 'start', '--micro', '--input', INPUT_OK])
    assert.equal(miss.status, 2)
    assert.match(miss.stderr, /未传 --change/, '报错提示缺 --change')
    assert.match(miss.stderr, /YYYY-MM-DD/, '报错引导语义化变更名格式')
    assert.match(miss.stderr, /英文语义短语/, '报错引导英文语义短语命名')
    assert.doesNotMatch(miss.stderr, /--auto-name/, '报错不得推荐 --auto-name')
  } finally {
    cleanup(cwd)
  }
})

test('Micro 免规格审批：--authorized 仅 routing 记录不写批准字段；flow approve 无写盘 exit 0；flow done 通过', () => {
  const { cwd } = makeRepo()
  try {
    const c1 = '2026-09-01-micro-auth1'
    const r1 = cli(cwd, ['flow', 'start', '--micro', '--change', c1, '--authorized', '用户说走 micro，直接做这个修复', '--input', INPUT_OK])
    assert.equal(r1.status, 0, `start 失败：${r1.stdout}\n${r1.stderr}`)
    const st1 = yaml.load(readFileSync(join(cwd, '.sillyspec', 'changes', c1, 'flow-state.yaml'), 'utf8'))
    assert.equal(st1.routing?.decided_by, 'user')
    assert.equal(st1.routing?.authorization, 'user-instruction')
    assert.notEqual(st1.spec_approved, true, 'Micro 不写 spec_approved')
    assert.equal(st1.approval, undefined, 'Micro 不写 approval/quote')

    const c2 = '2026-09-01-micro-noapprove'
    const r2 = cli(cwd, ['flow', 'start', '--micro', '--change', c2, '--input', INPUT_OK])
    assert.equal(r2.status, 0, `start 失败：${r2.stdout}\n${r2.stderr}`)
    const before = readFileSync(join(cwd, '.sillyspec', 'changes', c2, 'flow-state.yaml'), 'utf8')
    const ap = cli(cwd, ['flow', 'approve', '--change', c2, '--user-confirmed'])
    assert.equal(ap.status, 0, `micro approve 应为无害 no-op：${ap.stdout}\n${ap.stderr}`)
    assert.match(ap.stdout, /无需规格审批/)
    assert.equal(readFileSync(join(cwd, '.sillyspec', 'changes', c2, 'flow-state.yaml'), 'utf8'), before, 'approve 零写盘')
    const st2 = yaml.load(before)
    assert.equal(st2.spec_approved, undefined)
    assert.match(JSON.stringify(st2.spec_baseline), /tasks_head_sha256/)
  } finally {
    cleanup(cwd)
  }
})

test('Micro 状态兼容：旧 spec_approved/approval 可读；flow done 不要求批准；升档后需显式确认', () => {
  const { cwd } = makeRepo()
  try {
    const c1 = '2026-09-01-micro-legacy-ok'
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', c1, '--input', INPUT_OK]).status, 0)
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `fix: demo (${c1})`])
    const p1 = join(cwd, '.sillyspec', 'changes', c1, 'flow-state.yaml')
    const st = yaml.load(readFileSync(p1, 'utf8'))
    st.spec_approved = true
    st.spec_approved_channel = 'user-confirmed'
    st.approval = { channel: 'confirm', by: 'legacy', at: new Date().toISOString() }
    writeFileSync(p1, yaml.dump(st))
    const d = cli(cwd, ['flow', 'done', '--change', c1, '--verify', 'node -e 0'])
    assert.equal(d.status, 0, `旧 micro 带批准应可收口：${d.stdout}\n${d.stderr}`)
  } finally {
    cleanup(cwd)
  }
})

test('re-entry start 不补三件（redraft 代别 4 no-op）；verifyFlowDrafts 对 schemaVersion 4 分派 verifyMicro', () => {
  const { cwd } = makeRepo()
  try {
    const change = '2026-09-01-micro-reentry'
    const r1 = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT_OK])
    assert.equal(r1.status, 0, `start#1 失败：${r1.stdout}\n${r1.stderr}`)
    const changeDir = join(cwd, '.sillyspec', 'changes', change)
    const r2 = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT_OK])
    assert.equal(r2.status, 0, `start#2 失败：${r2.stdout}\n${r2.stderr}`)
    for (const f of ['proposal.md', 'requirements.md', 'design.md']) assert.equal(existsSync(join(changeDir, f)), false, `${f} 不应被补出`)
    const runtimeRoot = join(cwd, '.sillyspec', '.runtime')
    const v = verifyFlowDrafts({ changeDir, change, runtimeRoot })
    assert.equal(v.applicable, true)
    assert.equal(v.schema, DRAFT_SCHEMA_V4)
    assert.deepEqual(v.violations, [])
    const rd = redraftMissingArtifacts({ changeDir, change, input: null, runtimeRoot })
    assert.deepEqual(rd.drafted, [])
  } finally {
    cleanup(cwd)
  }
})

test('verifyMicro 结构校验：缺 tasks.md / 缺 anchor 报 violations；完整卡零 violations', () => {
  const dir = mkdtempSync(join(tmpdir(), 'micro-vm-'))
  try {
    const empty = verifyMicro({ changeDir: dir, anchor: null })
    assert.ok(empty.violations.some((v) => v.includes('tasks.md')))
    assert.ok(empty.violations.some((v) => v.includes('micro_anchor')))
    const anchor = { title: '标题', input: 'in', criteria: ['c1'], scope: [], approach: '', risk: '', checks: [] }
    writeFileSync(join(dir, 'tasks.md'), draftMicroTasks({ change: 'c', anchor }))
    assert.deepEqual(verifyMicro({ changeDir: dir, anchor }).violations, [])
    assert.ok(verifyMicro({ changeDir: dir, anchor: null }).violations.some((v) => v.includes('micro_anchor')))
    writeMicroAnchor({ changeDir: dir, anchor })
    assert.match(readFileSync(join(dir, 'flow-state.yaml'), 'utf8'), /micro_anchor:/)
    const bad = verifyMicro({ changeDir: dir, anchor: { title: 't' } })
    assert.ok(bad.violations.some((v) => v.includes('criteria')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('buildMicroSpecBaseline：对象形态（kind micro / 两 sha 64 位 / 无 blocks）；共享谓词精确式', () => {
  const b = buildMicroSpecBaseline({ tasksMd: '---\na: 1\n---\n\n# t\n', microAnchor: { title: 'x', criteria: [] }, by: 'tester', source: 'start' })
  assert.equal(b.kind, 'micro')
  assert.equal(b.tasks_head_sha256.length, 64)
  assert.equal(b.anchor_sha256.length, 64)
  assert.equal('blocks' in b, false)
  assert.equal(b.recorded_by, 'tester')
  const vp = { items: [{ name: 't', required: true, status: 'executed', exitCode: 0 }], expected_items: [{ name: 't', required: true }], meta: { planHash: 'p' }, sufficiency: 'sufficient' }
  assert.equal(hasGateRun({ verify_plan: vp }), true)
  assert.equal(hasGateRun({ verify_plan: { items: [], meta: { planHash: 'p' }, sufficiency: 'sufficient' } }), false)
  assert.equal(hasGateRun({ verify_plan: { items: [1] } }), false)
  assert.equal(isMicroAutoTicked({ mode: 'micro', auto_ticked: true, verify_plan: vp }), true)
  assert.equal(isMicroAutoTicked({ escalated_from_micro: '2026-01-01', auto_ticked: true, verify_plan: vp }), true)
  assert.equal(isMicroAutoTicked({ mode: 'micro', auto_ticked: true }), false)
  assert.equal(isMicroAutoTicked({ auto_ticked: true, verify_plan: vp }), false)
})

test('task tick 对 micro 变更拒绝（exit 2，提示由 flow done 自动勾选）', () => {
  const { cwd } = makeRepo()
  try {
    const change = '2026-09-01-micro-tick'
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    const t = cli(cwd, ['task', 'tick', '--change', change, '--task', 'task-01'])
    assert.equal(t.status, 2, `${t.stdout}\n${t.stderr}`)
    assert.match(t.stderr, /micro/)
  } finally {
    cleanup(cwd)
  }
})

test('flow done micro e2e：自动翻格 + 11 子步 done + close-receipt 五节 + 归档', () => {
  const { cwd } = makeRepo()
  try {
    const change = '2026-09-01-micro-e2e'
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro，用户授权直接改', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const d = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    const arch = join(cwd, '.sillyspec', 'changes', 'archive', change)
    assert.ok(existsSync(arch), '归档目录在场')
    const st = readFileSync(join(arch, 'flow-state.yaml'), 'utf8')
    assert.match(st, /auto_ticked:\s*true/)
    assert.match(st, /autopilot_ticked:\s*2/)
    for (const k of ['artifacts', 'contract', 'acceptance', 'ledger', 'patch', 'risk-recheck', 'review', 'probes', 'distill', 'archive', 'events']) {
      assert.match(st, new RegExp(`\\b${k}: done`), `${k} should be done`)
    }
    const receipt = readFileSync(join(arch, 'close-receipt.md'), 'utf8')
    for (const sec of ['## 需求', '## 变更', '## 验证', '## 风险', '## 交付']) assert.ok(receipt.includes(sec), sec)
    assert.ok(receipt.includes('sufficiency**：sufficient'))
    assert.ok(receipt.includes('| 名称 | 来源 | required | repo | cwd | 命令 | exit | 耗时 | 输出指纹 | 日志路径 |'))
    // 子步计时（各子步计时 MUST 入收据）+ diffstat（change-patch.json totals）+ 范围未声明 advisory
    assert.ok(receipt.includes('**子步计时**'), '收据含子步计时表')
    assert.match(receipt, /\| ledger \| \d+ms \|/)
    // patch 子步细分计时（2026-12-28-ownership-snapshot-slim FR-04）：签名比对/冻结计算/补丁构建分段落盘可回看
    // （patch:resolve 仅签名漂移/无预检签名的保守重解析时写入，干净 e2e 不断言恒在）
    assert.match(receipt, /\| patch:sig \| \d+ms \|/, '收据含 patch:sig 细分计时')
    assert.match(receipt, /\| patch:freeze \| \d+ms \|/, '收据含 patch:freeze 细分计时')
    assert.match(receipt, /\| patch:build \| \d+ms \|/, '收据含 patch:build 细分计时')
    assert.match(st, /patch:sig/, '细分计时键落 flow-state 可回看')
    assert.match(receipt, /\*\*diffstat\*\*：\d+ 文件 \+/i)
    assert.match(st, /scope_declared:\s*false/)
    assert.ok(receipt.includes('范围未声明（advisory）'))
    const tasksMd = readFileSync(join(arch, 'tasks.md'), 'utf8')
    assert.equal((tasksMd.match(/^- \[x\] /gm) || []).length, 2)
  } finally {
    cleanup(cwd)
  }
})

test('micro 收口全绿硬门（B-01）：inferred test 失败 / lint 失败 / 一红一绿均阻断不翻格；修复后重跑通过', () => {
  const yamlWith = (testCmd, lintCmd) => `project:\n  type: generic\ntest_strategy: full\ncommands:\n  test: ${JSON.stringify(testCmd)}\n  lint: ${JSON.stringify(lintCmd)}\nflow:\n  mode: thin\n`
  const badCases = [
    { key: 'test-red-lint-green', test: 'node -e "process.exit(1)"', lint: 'node -e 0' },
    { key: 'test-green-lint-red', test: 'node -e 0', lint: 'node -e "process.exit(1)"' },
    { key: 'both-red', test: 'node -e "process.exit(1)"', lint: 'node -e "process.exit(1)"' },
  ]
  for (const bc of badCases) {
    const { cwd } = makeRepo()
    try {
      const change = `2026-09-01-micro-${bc.key}`
      const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
      assert.equal(s.status, 0, `${bc.key} start 失败：${s.stdout}\n${s.stderr}`)
      writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), yamlWith(bc.test, bc.lint))
      mkdirSync(join(cwd, 'src'), { recursive: true })
      writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
      execFileSync('git', ['-C', cwd, 'add', 'src/a.js', '.sillyspec/local.yaml'])
      execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
      const d = cli(cwd, ['flow', 'done', '--change', change])
      assert.notEqual(d.status, 0, `${bc.key} 应阻断：\n${d.stdout}\n${d.stderr}`)
      assert.match(d.stderr, /micro 验证失败/, `${bc.key}: ${d.stderr}`)
      assert.doesNotMatch(d.stdout, /micro 验证通过并自动翻格/, `${bc.key} 不得打印通过`)
      const changeDir = join(cwd, '.sillyspec', 'changes', change)
      const tasksMd = readFileSync(join(changeDir, 'tasks.md'), 'utf8')
      assert.equal((tasksMd.match(/^- \[ \] /gm) || []).length, 2, `${bc.key} 不得翻格`)
      assert.equal((tasksMd.match(/^- \[x\] /gm) || []).length, 0)
      assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', 'archive', change)), false, `${bc.key} 不得归档`)
      const st = readFileSync(join(changeDir, 'flow-state.yaml'), 'utf8')
      assert.doesNotMatch(st, /auto_ticked:\s*true/, `${bc.key} 不得写 auto_ticked`)
      if (bc.key === 'test-red-lint-green') {
        // 修复验证命令后重跑：收口通过并自动翻格
        writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), yamlWith('node -e 0', 'node -e 0'))
        execFileSync('git', ['-C', cwd, 'add', '.sillyspec/local.yaml'])
        execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `fix: restore commands (${change})`])
        const d2 = cli(cwd, ['flow', 'done', '--change', change])
        assert.equal(d2.status, 0, `修复后重跑应通过：\n${d2.stdout}\n${d2.stderr}`)
        const arch = join(cwd, '.sillyspec', 'changes', 'archive', change)
        assert.ok(existsSync(arch), '修复后应归档')
        assert.equal((readFileSync(join(arch, 'tasks.md'), 'utf8').match(/^- \[x\] /gm) || []).length, 2)
      }
    } finally {
      cleanup(cwd)
    }
  }
})

test('micro --check：未知名阻断（FR-03 不静默降级）；已知名经 named 项执行并进证据表', () => {
  // 未知名：flow start 解析不到命令 → 落空命令，flow done 阻断
  const r1 = makeRepo()
  try {
    const change = '2026-09-01-micro-check-ghost'
    const s = cli(r1.cwd, ['flow', 'start', '--micro', '--change', change, '--check', 'ghost', '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, `start 失败：${s.stdout}\n${s.stderr}`)
    mkdirSync(join(r1.cwd, 'src'), { recursive: true })
    writeFileSync(join(r1.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r1.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r1.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const d = cli(r1.cwd, ['flow', 'done', '--change', change])
    assert.notEqual(d.status, 0, `未知名应阻断：\n${d.stdout}\n${d.stderr}`)
    assert.match(d.stderr, /显式验证项不可解析|--check ghost/)
    const tasksMd = readFileSync(join(r1.cwd, '.sillyspec', 'changes', change, 'tasks.md'), 'utf8')
    assert.equal((tasksMd.match(/^- \[ \] /gm) || []).length, 2)
    assert.equal(existsSync(join(r1.cwd, '.sillyspec', 'changes', 'archive', change)), false)
  } finally {
    cleanup(r1.cwd)
  }
  // 已知名：local.yaml checks 段命名项 → named 执行并进收据证据表
  const r2 = makeRepo()
  try {
    const change = '2026-09-01-micro-check-ok'
    const local = 'project:\n  type: generic\ncommands:\n  test: "node -e 0"\nchecks:\n  smoke:\n    command: "node -e 0"\nflow:\n  mode: thin\n'
    writeFileSync(join(r2.cwd, '.sillyspec', 'local.yaml'), local)
    execFileSync('git', ['-C', r2.cwd, 'add', '.sillyspec/local.yaml'])
    execFileSync('git', ['-C', r2.cwd, 'commit', '-q', '-m', 'chore: add checks smoke'])
    const s = cli(r2.cwd, ['flow', 'start', '--micro', '--change', change, '--check', 'smoke', '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, `start 失败：${s.stdout}\n${s.stderr}`)
    mkdirSync(join(r2.cwd, 'src'), { recursive: true })
    writeFileSync(join(r2.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r2.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r2.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const d = cli(r2.cwd, ['flow', 'done', '--change', change])
    assert.equal(d.status, 0, `已知名应通过：\n${d.stdout}\n${d.stderr}`)
    const receipt = readFileSync(join(r2.cwd, '.sillyspec', 'changes', 'archive', change, 'close-receipt.md'), 'utf8')
    assert.match(receipt, /\| smoke \| named \| true \|/)
  } finally {
    cleanup(r2.cwd)
  }
})

test('flow done --check：收口时补充 named 项进统一验证计划（2026-12-24-micro-agent-experience）', () => {
  // 已知名：start 未声明，done 时补充——named 项执行并进收据证据表（原被 KNOWN_FLOW_FLAGS 放行后静默丢弃）
  const r1 = makeRepo()
  try {
    const change = '2026-09-01-micro-done-check'
    const local = 'project:\n  type: generic\ncommands:\n  test: "node -e 0"\nchecks:\n  smoke:\n    command: "node -e 0"\nflow:\n  mode: thin\n'
    writeFileSync(join(r1.cwd, '.sillyspec', 'local.yaml'), local)
    execFileSync('git', ['-C', r1.cwd, 'add', '.sillyspec/local.yaml'])
    execFileSync('git', ['-C', r1.cwd, 'commit', '-q', '-m', 'chore: add checks smoke'])
    const s = cli(r1.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, `start 失败：${s.stdout}\n${s.stderr}`)
    mkdirSync(join(r1.cwd, 'src'), { recursive: true })
    writeFileSync(join(r1.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r1.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r1.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const d = cli(r1.cwd, ['flow', 'done', '--change', change, '--check', 'smoke'])
    assert.equal(d.status, 0, `done --check 已知名应通过：\n${d.stdout}\n${d.stderr}`)
    const receipt = readFileSync(join(r1.cwd, '.sillyspec', 'changes', 'archive', change, 'close-receipt.md'), 'utf8')
    assert.match(receipt, /\| smoke \| named \| true \|/)
  } finally {
    cleanup(r1.cwd)
  }
  // 未知名：阻断不静默降级（与 start --check 未知名同门）
  const r2 = makeRepo()
  try {
    const change = '2026-09-01-micro-done-check-ghost'
    const s = cli(r2.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(r2.cwd, 'src'), { recursive: true })
    writeFileSync(join(r2.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r2.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r2.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const d = cli(r2.cwd, ['flow', 'done', '--change', change, '--check', 'ghost'])
    assert.notEqual(d.status, 0, `done --check 未知名应阻断：\n${d.stdout}\n${d.stderr}`)
    assert.match(d.stderr, /显式验证项不可解析/)
    assert.equal(existsSync(join(r2.cwd, '.sillyspec', 'changes', 'archive', change)), false)
  } finally {
    cleanup(r2.cwd)
  }
})

test('恢复简报带 --verify/--check：落 micro_anchor.checks 并回显，spec_approved 保留（2026-12-24-micro-agent-experience）', () => {
  const r = makeRepo()
  try {
    const change = '2026-09-01-micro-resume-verify'
    const s = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    // resume 带 --verify/--check：落盘 + 回显（原静默丢弃——AI 跑 flow start --verify 必然空转）
    const s2 = cli(r.cwd, ['flow', 'start', '--change', change, '--verify', 'node -e 0', '--check', 'smoke'])
    assert.equal(s2.status, 0, s2.stderr)
    assert.match(s2.stdout, /恢复简报已补验证项/)
    assert.match(s2.stdout, /--verify "node -e 0"/)
    const st = yaml.load(readFileSync(join(r.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml'), 'utf8'))
    const ckx = st.micro_anchor.checks
    assert.ok(ckx.some((c) => c.source === 'ad-hoc' && c.command === 'node -e 0'), 'ad-hoc 项落盘')
    assert.ok(ckx.some((c) => c.source === 'named' && c.name === 'smoke' && c.command === 'node -e 0'), 'named 项落盘且解析到命令')
    assert.notEqual(st.spec_approved, true, 'Micro 免审批不写批准字段')
    // 幂等：同参数再跑零新增
    const s3 = cli(r.cwd, ['flow', 'start', '--change', change, '--verify', 'node -e 0', '--check', 'smoke'])
    assert.match(s3.stdout, /零新增/)
    // done 一次通过：补充的验证项进统一验证计划执行
    mkdirSync(join(r.cwd, 'src'), { recursive: true })
    writeFileSync(join(r.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const d = cli(r.cwd, ['flow', 'done', '--change', change])
    assert.equal(d.status, 0, `done 应通过：\n${d.stdout}\n${d.stderr}`)
    const receipt = readFileSync(join(r.cwd, '.sillyspec', 'changes', 'archive', change, 'close-receipt.md'), 'utf8')
    // named(smoke) 与 ad-hoc 命令相同 → 计划按命令去重合并为一项，sources 双来源
    assert.match(receipt, /\| ad-hoc-1 \| ad-hoc,named \|/)
  } finally {
    cleanup(r.cwd)
  }
  // 非 micro 变更：回显去向，不写声明面
  const r2 = makeRepo()
  try {
    const change = '2026-09-01-thin-resume-verify'
    cli(r2.cwd, ['flow', 'start', '--change', change, '--input', INPUT_OK])
    const s2 = cli(r2.cwd, ['flow', 'start', '--change', change, '--verify', 'node -e 0'])
    assert.equal(s2.status, 0, s2.stderr)
    assert.match(s2.stdout, /不入声明面/)
    const st2 = yaml.load(readFileSync(join(r2.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml'), 'utf8'))
    assert.equal(st2.micro_anchor, undefined, '非 micro 不落 micro_anchor')
  } finally {
    cleanup(r2.cwd)
  }
})

test('flow done --scope：补充交付范围写 anchor+审计+重锚不清审批；范围外 dirty advisory；非 micro 拒绝（2026-12-24-micro-agent-experience）', () => {
  const r = makeRepo()
  try {
    const change = '2026-09-01-micro-done-scope'
    const s = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(r.cwd, 'src'), { recursive: true })
    writeFileSync(join(r.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    // 无关 dirty（范围外）——无 scope 时会被保守阻断
    writeFileSync(join(r.cwd, 'unrelated.txt'), 'dirty\n')
    // 第一轮：显式验证失败阻断（ledger 未过）——scope 已写入+审计留痕+审批保留
    const d1 = cli(r.cwd, ['flow', 'done', '--change', change, '--scope', 'src/a.js', '--verify', 'node -e "process.exit(1)"'])
    assert.notEqual(d1.status, 0, `验证失败应阻断：\n${d1.stdout}`)
    assert.match(d1.stdout, /已补充交付范围/)
    const st1 = yaml.load(readFileSync(join(r.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml'), 'utf8'))
    assert.deepEqual(st1.micro_anchor.scope, ['src/a.js'], 'scope 落盘')
    assert.notEqual(st1.spec_approved, true, 'Micro 免审批不写批准字段')
    assert.deepEqual(st1.scope_supplement.added, ['src/a.js'], '审计留痕')
    assert.equal(st1.scope_supplement.channel, 'done-flag')
    // 第二轮：同参数幂等零新增 + 通过（范围外 dirty 按 advisory 放行，零签收）
    const d2 = cli(r.cwd, ['flow', 'done', '--change', change, '--scope', 'src/a.js', '--verify', 'node -e 0'])
    assert.equal(d2.status, 0, `done 应通过：\n${d2.stdout}\n${d2.stderr}`)
    assert.match(d2.stdout, /零新增/)
    assert.doesNotMatch(d2.stderr, /未提交交付缺口未显式处置/, '范围外 dirty 不再阻断')
    const stArch = yaml.load(readFileSync(join(r.cwd, '.sillyspec', 'changes', 'archive', change, 'flow-state.yaml'), 'utf8'))
    assert.equal(stArch.mode, 'micro', '保持 micro 不升档')
    assert.deepEqual(stArch.scope_supplement.added, ['src/a.js'], '审计留痕随归档')
    assert.equal(stArch.accept_dirty_gap, undefined, '零签收')
  } finally {
    cleanup(r.cwd)
  }
  // 非 micro 带 --scope：用法错拒绝（exit 2），先于 spec 审批门
  const r2 = makeRepo()
  try {
    const change = '2026-09-01-thin-done-scope'
    cli(r2.cwd, ['flow', 'start', '--change', change, '--input', INPUT_OK])
    const d = cli(r2.cwd, ['flow', 'done', '--change', change, '--scope', 'src/a.js'])
    assert.equal(d.status, 2, `非 micro 应 exit 2：\n${d.stdout}\n${d.stderr}`)
    assert.match(d.stderr, /仅 micro/)
  } finally {
    cleanup(r2.cwd)
  }
})

test('阻断提示带完整命令 + 验证计划空与 dirty 缺口首轮并报（2026-12-24-micro-agent-experience）', () => {
  // local.yaml 无 commands/checks + test_strategy: skip → 验证计划空
  const localSkip = 'project:\n  type: generic\ntest_strategy: skip\nflow:\n  mode: thin\n'
  // 场景 1：计划空 + 范围内 dirty → 一轮同报两类，提示含完整 flow done 命令
  const r1 = makeRepo()
  try {
    const change = '2026-09-01-micro-first-round'
    writeFileSync(join(r1.cwd, '.sillyspec', 'local.yaml'), localSkip)
    execFileSync('git', ['-C', r1.cwd, 'add', '.sillyspec/local.yaml'])
    execFileSync('git', ['-C', r1.cwd, 'commit', '-q', '-m', 'chore: skip strategy'])
    const s = cli(r1.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(r1.cwd, 'src'), { recursive: true })
    writeFileSync(join(r1.cwd, 'src', 'a.js'), 'const a = 1\n')
    writeFileSync(join(r1.cwd, 'src', 'dirty-gap.js'), 'const d = 1\n') // 范围内未提交（scope 空=全算面内）
    const d = cli(r1.cwd, ['flow', 'done', '--change', change])
    assert.notEqual(d.status, 0, `应阻断：\n${d.stdout}`)
    assert.match(d.stderr, /未提交交付缺口/, 'dirty 缺口在报')
    assert.match(d.stderr, /验证不充分/, '验证计划空同轮并报（不再分两轮暴露）')
    assert.match(d.stderr, new RegExp(`sillyspec flow done --change ${change} --verify "<实际验证命令>"`), '提示带完整可执行命令')
  } finally {
    cleanup(r1.cwd)
  }
  // 场景 2：干净树纯计划空 → 兜底拦截（预检放行后仍拦）+ 命令
  const r2 = makeRepo()
  try {
    const change = '2026-09-01-micro-plan-empty'
    writeFileSync(join(r2.cwd, '.sillyspec', 'local.yaml'), localSkip)
    execFileSync('git', ['-C', r2.cwd, 'add', '.sillyspec/local.yaml'])
    execFileSync('git', ['-C', r2.cwd, 'commit', '-q', '-m', 'chore: skip strategy'])
    const s = cli(r2.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(r2.cwd, 'src'), { recursive: true })
    writeFileSync(join(r2.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r2.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r2.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const d = cli(r2.cwd, ['flow', 'done', '--change', change])
    assert.notEqual(d.status, 0, `计划空应阻断：\n${d.stdout}`)
    assert.match(d.stderr, /验证不充分/)
    assert.match(d.stderr, /无需重新立项/)
    assert.match(d.stderr, new RegExp(`sillyspec flow done --change ${change} --verify`))
  } finally {
    cleanup(r2.cwd)
  }
  // 场景 3：named 不可解析提示带处置命令
  const r3 = makeRepo()
  try {
    const change = '2026-09-01-micro-named-cmd'
    const s = cli(r3.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(r3.cwd, 'src'), { recursive: true })
    writeFileSync(join(r3.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r3.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r3.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const d = cli(r3.cwd, ['flow', 'done', '--change', change, '--check', 'ghost'])
    assert.notEqual(d.status, 0)
    assert.match(d.stderr, /处置（复制即用）/, 'named 不可解析提示带处置命令')
    assert.match(d.stderr, new RegExp(`sillyspec flow done --change ${change} --verify`))
  } finally {
    cleanup(r3.cwd)
  }
})

test('dirty 阻断有归属可信候选时 --scope 命令为第一出路；照抄命令一次通过零签收（2026-12-24-micro-agent-experience）', () => {
  const r = makeRepo()
  try {
    const change = '2026-09-01-micro-scope-hint'
    const s = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(r.cwd, 'src'), { recursive: true })
    writeFileSync(join(r.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    writeFileSync(join(r.cwd, 'unrelated.txt'), 'dirty\n') // 无关 dirty（scope 未声明 → 保守阻断）
    const d = cli(r.cwd, ['flow', 'done', '--change', change, '--verify', 'node -e 0'])
    assert.notEqual(d.status, 0, `scope 未声明应阻断：\n${d.stdout}`)
    // 候选来自归属提交（src/a.js）——首选 --scope 现成命令，快速通道文案降级
    assert.match(d.stderr, /首选（声明交付范围/, '--scope 为第一出路')
    assert.match(d.stderr, new RegExp(`sillyspec flow done --change ${change} --scope "src/a.js" --verify "<验证命令>"`), '现成命令含归属提交候选')
    assert.doesNotMatch(d.stderr, /快速通道（默认选①）/, '误签收诱因文案在有候选时不渲染')
    // 照抄首选命令（补真实验证命令）→ 一次通过，零签收
    const d2 = cli(r.cwd, ['flow', 'done', '--change', change, '--scope', 'src/a.js', '--verify', 'node -e 0'])
    assert.equal(d2.status, 0, `照抄 --scope 命令应通过：\n${d2.stdout}\n${d2.stderr}`)
    const stArch = yaml.load(readFileSync(join(r.cwd, '.sillyspec', 'changes', 'archive', change, 'flow-state.yaml'), 'utf8'))
    assert.equal(stArch.accept_dirty_gap, undefined, '零签收')
    assert.deepEqual(stArch.scope_supplement.added, ['src/a.js'])
  } finally {
    cleanup(r.cwd)
  }
})

test('flow start --micro 输出零普通仪式指令且含 done 用法（2026-12-24-micro-agent-experience FR-01）', () => {
  const r = makeRepo()
  try {
    const change = '2026-09-01-micro-lean-output'
    const s = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    const out = s.stdout
    // 普通轻量道仪式指令零出现（与 micro 机制冲突——实测 7876 字符全量输出）
    for (const kw of ['design 五节', '三断点纪律', '独立评审定档', '收口拒收红线', 'task tick --change', '验收门预告', '接口契约节动词前缀', 'spec 断点【机器门】']) {
      assert.ok(!out.includes(kw), `micro 输出不得含仪式指令「${kw}」`)
    }
    // micro 专属指引在场
    assert.match(out, /⚡ micro 极简变更/, '⚡ 身份行')
    // 2026-12-29 D-018@v2：收口命令按项目实际配置渲染——夹具有 checks.smoke(required) → 命名项形态
    assert.match(out, new RegExp(`sillyspec flow done --change ${change} \\[--check <名>\\.\\.\\.\\]`), 'done 用法（命名项形态）')
    assert.match(out, /--check smoke\(必\)/, 'required 命名项列出')
    assert.match(out, /--scope "路径,路径"/, '收口补 scope 指引')
    assert.match(out, /不必预跑同款命令/, '正式验证单次执行指引（治验证重复）')
    assert.match(out, /无需规格审批/, 'Micro 免审批直行提示')
    assert.match(out, /调查纪律：先定位目标业务文件与直接关联测试/, 'Micro 调查范围收敛纪律')
    assert.match(out, /预计验证项/, '验证计划前置展示')
    assert.match(out, /收口纪律：只交付本次需求相关文件/, 'Micro 收口行为收敛纪律')
    // 字符量量级：≤3600（2026-12-29 返修新增调查/验证/收口三行约 +300 字符；仪式指令零出现断钉不变）
    assert.ok(out.length <= 3600, `micro 输出应精简（实际 ${out.length} 字符）`)
  } finally {
    cleanup(r.cwd)
  }
})

test('micro 补充前旧基线守卫：criteria 漂移 × done --scope 直通/resume --verify 双通道阻断并清审批（2026-12-24-micro-baseline-supplement-guard FR-01/FR-02）', () => {
  // 场景 A（直通）：漂移后直接 flow done --scope ——修复前错误归档（P0 实测 exit 0 + 收据含被改标准）
  const r1 = makeRepo()
  try {
    const change = '2026-09-01-micro-guard-direct'
    const s = cli(r1.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(r1.cwd, 'src'), { recursive: true })
    writeFileSync(join(r1.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r1.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r1.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    // 需求漂移：未授权改 criteria
    const stPath = join(r1.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
    const st = yaml.load(readFileSync(stPath, 'utf8'))
    st.micro_anchor.criteria = ['注释修正生效-被篡改']
    writeFileSync(stPath, yaml.dump(st))
    const d = cli(r1.cwd, ['flow', 'done', '--change', change, '--scope', 'src/a.js', '--verify', 'node -e 0'])
    assert.notEqual(d.status, 0, `漂移在场时补充通道必须阻断（修复前错误归档）：\n${d.stdout}`)
    assert.match(d.stderr, /漂移/, '按既有漂移守卫文案阻断')
    const stAfter = yaml.load(readFileSync(stPath, 'utf8'))
    assert.equal(stAfter.spec_approved, false, '清空 spec_approved')
    assert.equal(stAfter.spec_baseline_drift, true, 'drift 留痕')
    assert.deepEqual(stAfter.micro_anchor.scope, [], '补充零写入（scope 不得落盘）')
    assert.equal(existsSync(join(r1.cwd, '.sillyspec', 'changes', 'archive', change)), false, '不归档')
  } finally {
    cleanup(r1.cwd)
  }
  // 场景 B（resume）：漂移后重入 flow start --verify ——修复前重锚洗白后 done 归档
  const r2 = makeRepo()
  try {
    const change = '2026-09-01-micro-guard-resume'
    const s = cli(r2.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(r2.cwd, 'src'), { recursive: true })
    writeFileSync(join(r2.cwd, 'src', 'b.js'), 'const b = 1\n')
    execFileSync('git', ['-C', r2.cwd, 'add', 'src/b.js'])
    execFileSync('git', ['-C', r2.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const stPath = join(r2.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
    const st = yaml.load(readFileSync(stPath, 'utf8'))
    st.micro_anchor.criteria = ['测试断言通过-被篡改']
    writeFileSync(stPath, yaml.dump(st))
    const s2 = cli(r2.cwd, ['flow', 'start', '--change', change, '--verify', 'node -e 0'])
    assert.notEqual(s2.status, 0, `resume 补充通道必须阻断：\n${s2.stdout}`)
    assert.match(s2.stderr, /漂移/)
    const stAfter = yaml.load(readFileSync(stPath, 'utf8'))
    assert.equal(stAfter.spec_approved, false, '清空 spec_approved')
    assert.equal((stAfter.micro_anchor.checks || []).some((c) => c.source === 'ad-hoc'), false, '补充零写入（checks 不得落盘）')
    // 洗白未发生：后续 done 仍被审批门拦（无归档通道）
    const d = cli(r2.cwd, ['flow', 'done', '--change', change])
    assert.notEqual(d.status, 0, '漂移+清审批后 done 不得归档')
    assert.equal(existsSync(join(r2.cwd, '.sillyspec', 'changes', 'archive', change)), false)
  } finally {
    cleanup(r2.cwd)
  }
})

test('micro 补充守卫漂移面参数化：title/input/tasks 头部漂移零放行（2026-12-24-micro-baseline-supplement-guard FR-03）', () => {
  const drifts = [
    { key: 'title', apply: (st) => { st.micro_anchor.title = '被篡改的变更标题' } },
    { key: 'input', apply: (st) => { st.micro_anchor.input = (st.micro_anchor.input || '') + '\n偷加的需求' } },
  ]
  for (const d of drifts) {
    const r = makeRepo()
    try {
      const change = `2026-09-01-micro-guard-${d.key}`
      const s = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
      assert.equal(s.status, 0, `${d.key} start 失败：${s.stderr}`)
      mkdirSync(join(r.cwd, 'src'), { recursive: true })
      writeFileSync(join(r.cwd, 'src', 'a.js'), 'const a = 1\n')
      execFileSync('git', ['-C', r.cwd, 'add', 'src/a.js'])
      execFileSync('git', ['-C', r.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
      const stPath = join(r.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
      const st = yaml.load(readFileSync(stPath, 'utf8'))
      d.apply(st)
      writeFileSync(stPath, yaml.dump(st))
      // done --scope 通道
      const dd = cli(r.cwd, ['flow', 'done', '--change', change, '--scope', 'src/a.js', '--verify', 'node -e 0'])
      assert.notEqual(dd.status, 0, `${d.key} 漂移 × done --scope 必须阻断`)
      const stAfter = yaml.load(readFileSync(stPath, 'utf8'))
      assert.equal(stAfter.spec_approved, false, `${d.key}：清空 spec_approved`)
      assert.deepEqual(stAfter.micro_anchor.scope, [], `${d.key}：补充零写入`)
      // resume --verify 通道（同守卫交叉覆盖）
      const sr = cli(r.cwd, ['flow', 'start', '--change', change, '--verify', 'node -e 0'])
      assert.notEqual(sr.status, 0, `${d.key} 漂移 × resume 补充必须阻断`)
      assert.match(sr.stderr, /漂移/)
      assert.equal(existsSync(join(r.cwd, '.sillyspec', 'changes', 'archive', change)), false, `${d.key}：不归档`)
    } finally {
      cleanup(r.cwd)
    }
  }
  // tasks.md 头部（frontmatter 块）漂移
  const r3 = makeRepo()
  try {
    const change = '2026-09-01-micro-guard-tasks-head'
    const s = cli(r3.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(r3.cwd, 'src'), { recursive: true })
    writeFileSync(join(r3.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r3.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r3.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const tasksPath = join(r3.cwd, '.sillyspec', 'changes', change, 'tasks.md')
    writeFileSync(tasksPath, readFileSync(tasksPath, 'utf8').replace(/^---\n/, '---\ndrift: injected\n'))
    const dd = cli(r3.cwd, ['flow', 'done', '--change', change, '--scope', 'src/a.js', '--verify', 'node -e 0'])
    assert.notEqual(dd.status, 0, 'tasks 头部漂移 × done --scope 必须阻断')
    assert.match(dd.stderr, /漂移/)
    const stAfter = yaml.load(readFileSync(join(r3.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml'), 'utf8'))
    assert.equal(stAfter.spec_approved, false)
    assert.deepEqual(stAfter.micro_anchor.scope, [], '补充零写入')
  } finally {
    cleanup(r3.cwd)
  }
})

test('64 个无关 dirty 与合法 --scope 补充并存一次归档零签收（2026-12-24-micro-baseline-supplement-guard FR-05）', () => {
  const r = makeRepo()
  try {
    const change = '2026-09-01-micro-guard-64dirty'
    const s = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(r.cwd, 'src'), { recursive: true })
    writeFileSync(join(r.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    for (let i = 0; i < 64; i++) writeFileSync(join(r.cwd, `unrelated-${i}.txt`), 'dirty\n')
    // 无漂移：守卫静默通过，补充+重锚一次归档，范围外 64 个 dirty advisory 零签收
    const d = cli(r.cwd, ['flow', 'done', '--change', change, '--scope', 'src/a.js', '--verify', 'node -e 0'])
    assert.equal(d.status, 0, `应一次归档：\n${d.stdout}\n${d.stderr}`)
    assert.match(d.stdout, /已补充交付范围/, '守卫通过后合法补充照常写入')
    assert.doesNotMatch(d.stderr, /未提交交付缺口/, '范围外 dirty 不阻断')
    const stArch = yaml.load(readFileSync(join(r.cwd, '.sillyspec', 'changes', 'archive', change, 'flow-state.yaml'), 'utf8'))
    assert.equal(stArch.accept_dirty_gap, undefined, '零签收')
    assert.notEqual(stArch.spec_approved, true, 'Micro 免审批不写批准字段')
    assert.deepEqual(stArch.scope_supplement.added, ['src/a.js'])
  } finally {
    cleanup(r.cwd)
  }
})

test('补充守卫复核返修：手删 baseline fail-closed + approach/risk 漂移 + 未批准态补充被拒（2026-12-24-micro-baseline-supplement-guard 独立复核）', () => {
  // 手删 spec_baseline（已批准态）→ 守卫 fail-closed，--scope 不得以漂移 anchor 重建基线
  const r1 = makeRepo()
  try {
    const change = '2026-09-01-micro-guard-no-baseline'
    const s = cli(r1.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(r1.cwd, 'src'), { recursive: true })
    writeFileSync(join(r1.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r1.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r1.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const stPath = join(r1.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
    const st = yaml.load(readFileSync(stPath, 'utf8'))
    delete st.spec_baseline // 手删基线（CLI 自身不可达态，与 P0 同权限级威胁模型）
    st.micro_anchor.criteria = ['删基线后偷改'] // 叠加漂移
    writeFileSync(stPath, yaml.dump(st))
    const d = cli(r1.cwd, ['flow', 'done', '--change', change, '--scope', 'src/a.js', '--verify', 'node -e 0'])
    assert.notEqual(d.status, 0, '已批准态基线缺失必须 fail-closed 阻断')
    assert.match(d.stderr, /spec_baseline 缺失/)
    const stAfter = yaml.load(readFileSync(stPath, 'utf8'))
    assert.equal(stAfter.spec_approved, false, '清空 spec_approved')
    assert.deepEqual(stAfter.micro_anchor.scope, [], '补充零写入')
    assert.equal(stAfter.spec_baseline, undefined, '不得以漂移 anchor 重建基线')
    assert.equal(existsSync(join(r1.cwd, '.sillyspec', 'changes', 'archive', change)), false, '不归档')
  } finally {
    cleanup(r1.cwd)
  }
  // 未批准态缺基线：守卫放行（审批门兜底）→ 补充落盘且基线用真实 tasks.md 构建（非空哈希）
  // ——增量复核返修场景：放行分支携带 tasksMd，拒绝门随后拦截不归档
  const r2 = makeRepo()
  try {
    const change = '2026-09-01-micro-guard-unapproved'
    const s = cli(r2.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(r2.cwd, 'src'), { recursive: true })
    writeFileSync(join(r2.cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', r2.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r2.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const stPath = join(r2.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
    const st = yaml.load(readFileSync(stPath, 'utf8'))
    delete st.spec_baseline
    st.spec_approved = false // 未批准态（手改模拟）
    delete st.approval
    writeFileSync(stPath, yaml.dump(st))
    const d = cli(r2.cwd, ['flow', 'done', '--change', change, '--scope', 'src/a.js', '--verify', 'node -e 0'])
    assert.notEqual(d.status, 0, 'Micro 缺基线必须 fail-closed 阻断（免审批不豁免基线守卫）')
    assert.match(d.stderr, /spec_baseline 缺失/)
    assert.match(d.stderr, /flow start --change/)
    const stAfter = yaml.load(readFileSync(stPath, 'utf8'))
    assert.deepEqual(stAfter.micro_anchor.scope, [], '补充零写入')
    assert.equal(stAfter.spec_baseline, undefined, '不得以漂移/缺失基线重建')
    assert.equal(existsSync(join(r2.cwd, '.sillyspec', 'changes', 'archive', change)), false, '不归档')
  } finally {
    cleanup(r2.cwd)
  }
  // approach/risk 字段漂移（anchor_sha256 全字段 canonical 覆盖）
  const drifts = [
    { key: 'approach', apply: (st) => { st.micro_anchor.approach = '偷换的做法' } },
    { key: 'risk', apply: (st) => { st.micro_anchor.risk = '隐瞒的风险' } },
  ]
  for (const d of drifts) {
    const r = makeRepo()
    try {
      const change = `2026-09-01-micro-guard-${d.key}`
      const s = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
      assert.equal(s.status, 0, s.stderr)
      mkdirSync(join(r.cwd, 'src'), { recursive: true })
      writeFileSync(join(r.cwd, 'src', 'a.js'), 'const a = 1\n')
      execFileSync('git', ['-C', r.cwd, 'add', 'src/a.js'])
      execFileSync('git', ['-C', r.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
      const stPath = join(r.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
      const st = yaml.load(readFileSync(stPath, 'utf8'))
      d.apply(st)
      writeFileSync(stPath, yaml.dump(st))
      const dd = cli(r.cwd, ['flow', 'done', '--change', change, '--scope', 'src/a.js', '--verify', 'node -e 0'])
      assert.notEqual(dd.status, 0, `${d.key} 漂移必须阻断`)
      const stAfter = yaml.load(readFileSync(stPath, 'utf8'))
      assert.deepEqual(stAfter.micro_anchor.scope, [], `${d.key}：补充零写入`)
    } finally {
      cleanup(r.cwd)
    }
  }
})

/** 种子：模拟 ledger 已 done 的断点（或仅 gate_summary 伪绿的 ledger done）供幂等补勾/伪绿反例 e2e。 */
async function seedMicroLedgerDone(cwd, change, { fakeGateGreen = false } = {}) {
  const changeDir = join(cwd, '.sillyspec', 'changes', change)
  const stPath = join(changeDir, 'flow-state.yaml')
  const st = yaml.load(readFileSync(stPath, 'utf8'))
  const specBase = join(cwd, '.sillyspec')
  // 2026-12-30-verify-plan-dedup-and-reuse FR-04：codeVersion.head 取代码树内容指纹（HEAD^{tree}）——种子镜像同口径
  const head = execFileSync('git', ['-C', cwd, 'rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim()
  const anchor = st.micro_anchor || {}
  const allChecks = (yaml.load(readFileSync(join(specBase, 'local.yaml'), 'utf8')) || {}).checks || {}
  const selectedNames = (Array.isArray(anchor.checks) ? anchor.checks : []).filter((c) => c && c.source === 'named').map((c) => c.name)
  const sel = resolveChecksSelection({ checksConfig: allChecks, selectedNames })
  const { resolveVerifyInferredEntries } = await import('../src/verify-postcheck.js')
  const inferred = resolveVerifyInferredEntries({ cwd, specBase, changeName: change, changedFiles: ['src/a.js'] })
  const plan = buildVerifyPlan({ inferred, checksConfig: sel.effective, adHoc: [], cwd })
  // 2026-12-30-closeout-evidence-head-drift-immunity / 26c3597a：inputManifestSha 升格为 own 交付面唯一内容绑定，
  // compareDeliveryEvidenceMeta 对任一侧缺席即判 drift（fail-closed）——种子必须镜像 CLI ledger 同口径
  // （computeInputManifestSha = filterOwnFaceFiles(mode=evidence) → computeVerificationFingerprint.composite；
  //  本夹具 baseline..HEAD 仅 src/a.js 一个 own 交付文件、无 foreign/他会话 claim，过滤后不变）。
  const ownFiles = ['src/a.js']
  const { computeVerificationFingerprint } = await import('../src/run/verify-input.js')
  const inputManifestSha = computeVerificationFingerprint({
    cwd, files: ownFiles, baselineCommit: st.baseline_commit,
    selection: { changeName: change, files: [...ownFiles].sort() },
  }).composite
  // 2026-12-25-agent-efficiency-review-fix FR-03：CLI 真实落盘的 meta 含 depsHash（computeDepsFingerprint）——种子镜像同口径，否则对账判漂移
  const meta = bindVerifyEvidenceMeta({
    plan, head, patchSha256: null,
    dirtyFaceHash: computeCodeDirtyFace({ cwd }).dirtyFaceHash,
    anchorHash: sha256Text(JSON.stringify(anchor)),
    checksConfigHash: digestChecksConfig(sel.effective),
    depsHash: computeDepsFingerprint({ cwd }),
    inputManifestSha,
  })
  st.substeps = { ...(st.substeps || {}), artifacts: 'done', contract: 'done', acceptance: 'done', ledger: 'done' }
  st.auto_ticked = false
  st.gate_summary = 'micro: test passed｜lint passed｜验证项 2'
  st.verify_plan = fakeGateGreen
    ? null
    : {
        items: plan.items.map((it) => ({
          name: it.name, sources: [...(it.sources || [])], required: it.required === true,
          repo: it.repo ?? 'main', cwd: it.cwd || cwd, command: it.command,
          dedupKey: it.dedupKey ?? '', presetStatus: it.presetStatus ?? null,
          exitCode: it.presetStatus === 'skipped' ? null : 0,
          durationMs: 1, outputSha256: null, logPath: null,
          status: it.presetStatus === 'skipped' ? 'skipped' : 'executed',
        })),
        expected_items: projectVerifyPlanItems(plan),
        meta,
        sufficiency: 'sufficient',
      }
  writeFileSync(stPath, yaml.dump(st))
}

test('幂等补勾 e2e：ledger 已 done 且 verify_plan+meta 一致 → 不重跑实测，直接补勾 2 格并收口', async () => {
  const { cwd } = makeRepo()
  try {
    const change = '2026-09-01-micro-idem-tick'
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    await seedMicroLedgerDone(cwd, change)
    const d = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    assert.match(d.stdout, /幂等补勾/, d.stdout)
    assert.doesNotMatch(d.stdout, /micro 验证通过并自动翻格/)
    const arch = join(cwd, '.sillyspec', 'changes', 'archive', change)
    assert.ok(existsSync(arch), '归档在场')
    const st = yaml.load(readFileSync(join(arch, 'flow-state.yaml'), 'utf8'))
    assert.equal(st.auto_ticked, true)
    assert.equal(st.autopilot_ticked, 2)
    assert.equal((readFileSync(join(arch, 'tasks.md'), 'utf8').match(/^- \[x\] /gm) || []).length, 2)
  } finally {
    cleanup(cwd)
  }
})

test('inputManifestSha 漂移反例：ledger 已 done 但 meta.inputManifestSha 篡改 → 证据失效重跑实测后收口（26c3597a fail-closed）', async () => {
  const { cwd } = makeRepo()
  try {
    const change = '2026-09-01-micro-ims-drift'
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    await seedMicroLedgerDone(cwd, change)
    // 唯一篡改点：own 交付面内容绑定被伪造——其余 meta 全部一致，仍必须判漂移
    const stPath = join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
    const st = yaml.load(readFileSync(stPath, 'utf8'))
    st.verify_plan.meta.inputManifestSha = 'deadbeef'
    writeFileSync(stPath, yaml.dump(st))
    const d = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    assert.match(d.stdout, /meta_drift:inputManifestSha/, 'inputManifestSha 失配按 fail-closed 判漂移')
    assert.match(d.stdout, /验证证据失效|ledger 失效重跑/, d.stdout)
    assert.doesNotMatch(d.stdout, /幂等补勾/, '漂移证据不得被复用补勾')
    const arch = join(cwd, '.sillyspec', 'changes', 'archive', change)
    assert.ok(existsSync(arch), '重跑实测后归档在场')
    const stA = yaml.load(readFileSync(join(arch, 'flow-state.yaml'), 'utf8'))
    assert.equal(stA.auto_ticked, true)
    assert.equal((readFileSync(join(arch, 'tasks.md'), 'utf8').match(/^- \[x\] /gm) || []).length, 2)
  } finally {
    cleanup(cwd)
  }
})

test('gate_summary 伪绿反例：ledger 已 done 但 verify_plan 缺失 → 不采信 gate_summary，ledger 失效重跑实测后收口', async () => {
  const { cwd } = makeRepo()
  try {
    const change = '2026-09-01-micro-fake-green'
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    await seedMicroLedgerDone(cwd, change, { fakeGateGreen: true })
    const d = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    assert.match(d.stdout, /验证证据失效|证据不可补勾|ledger 失效重跑/, d.stdout)
    const arch = join(cwd, '.sillyspec', 'changes', 'archive', change)
    assert.ok(existsSync(arch), '归档在场')
    const st = yaml.load(readFileSync(join(arch, 'flow-state.yaml'), 'utf8'))
    assert.equal(st.auto_ticked, true)
    assert.ok(Array.isArray(st.verify_plan?.items) && st.verify_plan.items.length >= 2, '重跑实测后写回 verify_plan')
    assert.equal((readFileSync(join(arch, 'tasks.md'), 'utf8').match(/^- \[x\] /gm) || []).length, 2)
  } finally {
    cleanup(cwd)
  }
})

test('micro 基线漂移：tasks.md 头部块被改动 → flow done 只读阻断零写盘（不清 spec_approved）', () => {
  const { cwd } = makeRepo()
  try {
    const change = '2026-09-01-micro-base-drift'
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    const tasksPath = join(cwd, '.sillyspec', 'changes', change, 'tasks.md')
    writeFileSync(tasksPath, '<!-- tampered -->\n' + readFileSync(tasksPath, 'utf8'))
    const statePath = join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
    const stateBefore = readFileSync(statePath, 'utf8')
    const d = cli(cwd, ['flow', 'done', '--change', change])
    assert.notEqual(d.status, 0, `${d.stdout}\n${d.stderr}`)
    assert.match(d.stderr, /micro spec_baseline 漂移/)
    // 2026-12-30-closure-no-rework-on-declaration-drift FR-01：漂移由前置门只读判定，阻断零写盘
    // （旧契约「清 spec_approved + 写 spec_baseline_drift」已退役）
    assert.equal(readFileSync(statePath, 'utf8'), stateBefore, '漂移阻断为只读判定：flow-state 零写盘')
    const st = yaml.load(readFileSync(statePath, 'utf8'))
    assert.equal(st.spec_approved, yaml.load(stateBefore).spec_approved, '不再清 spec_approved（零写盘；micro 免规格审批本就不写该字段）')
    assert.notEqual(st.spec_baseline_drift, true, '不再写 spec_baseline_drift 标记')
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', 'archive', change)), false)
  } finally {
    cleanup(cwd)
  }
})

test('证据复用 head 免疫：ledger 已 done 且 meta.head 失配但 patchSha256 与 inputManifestSha 一致 → 证据仍复用补勾不重跑（26c3597a）', async () => {
  // 2026-12-30-closeout-evidence-head-drift-immunity / 26c3597a：codeVersion.head 是整棵代码树指纹，
  // 他会话的提交也会改 head——own 交付面绑定改用 patchSha256 + inputManifestSha，head/dirtyFaceHash
  // 漂移不再使证据失效。旧断言「head 失配 → 失效重跑」在种子补齐 inputManifestSha 前靠缺席 fail-closed
  // 副作用假绿，本用例按现行契约改为 head 免疫正例（与 inputManifestSha 篡改反例成对照）。
  const { cwd } = makeRepo()
  try {
    const change = '2026-09-01-micro-drift'
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    await seedMicroLedgerDone(cwd, change)
    const changeDir = join(cwd, '.sillyspec', 'changes', change)
    const stPath = join(changeDir, 'flow-state.yaml')
    const stObj = yaml.load(readFileSync(stPath, 'utf8'))
    stObj.verify_plan.meta.codeVersion.head = '0'.repeat(40) // 唯一篡改点：整树指纹（own 交付面指纹不动）
    writeFileSync(stPath, yaml.dump(stObj))
    const d = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    assert.doesNotMatch(d.stdout, /验证证据失效|meta_drift/, 'head 漂移不再使证据失效（他会话提交改代码树不应让本变更重跑）')
    assert.match(d.stdout, /幂等补勾/, '证据按 patchSha256/inputManifestSha 等价复用补勾')
    assert.doesNotMatch(d.stdout, /micro 验证通过并自动翻格/)
    const arch = join(cwd, '.sillyspec', 'changes', 'archive', change)
    assert.ok(existsSync(arch), '归档在场')
    const stAfter = yaml.load(readFileSync(join(arch, 'flow-state.yaml'), 'utf8'))
    assert.equal(stAfter.auto_ticked, true)
    assert.equal(stAfter.autopilot_ticked, 2)
    assert.equal((readFileSync(join(arch, 'tasks.md'), 'utf8').match(/^- \[x\] /gm) || []).length, 2)
  } finally {
    cleanup(cwd)
  }
})

test('micro scope：input 技术术语不进入 scope，真实路径与显式声明保留', () => {
  const r = makeRepo()
  try {
    mkdirSync(join(r.cwd, 'src'), { recursive: true })
    writeFileSync(join(r.cwd, 'src', 'a.js'), 'export const a = 1\n')
    const change = '2026-09-01-micro-scope-filter'
    const input = [
      '修复验证状态展示',
      '状态枚举 executed/skipped/failed；规则名 react/display-name；组件 MarkdownText/pre。',
      '实际改动 src/a.js。',
      '成功标准：',
      '- src/a.js 导出保持不变',
    ].join('\n')
    const s = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--title', '修复验证状态展示与路径过滤', '--route-basis', '局部 scope 过滤修复，成功标准可由路径存在性直接判定；契约评估：无契约变化（局部修正不改变接口与外部行为）', '--scope', 'docs/keep.md', '--input', input])
    assert.equal(s.status, 0, s.stderr)
    const st = yaml.load(readFileSync(join(r.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml'), 'utf8'))
    assert.deepEqual(st.micro_anchor.scope, ['docs/keep.md', 'src/a.js'], '显式声明保留，input 只保留真实路径')
  } finally {
    cleanup(r.cwd)
  }
})

test('flow status 渲染预计验证项（正式验证由 flow done 执行；开发期不预跑同款命令）', () => {
  const r = makeRepo()
  try {
    const change = '2026-09-01-micro-status-verify-plan'
    const s = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--verify', 'node -e 0', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    const human = cli(r.cwd, ['flow', 'status', '--change', change])
    assert.equal(human.status, 0, human.stderr)
    assert.match(human.stdout, /预计验证项/, 'status 前置展示验证计划')
    assert.match(human.stdout, /--verify "node -e 0"/, 'status 展示 ad-hoc 验证命令')
    assert.match(human.stdout, /不要预跑同款命令/, 'status 明确正式验证归 flow done')
    const js = cli(r.cwd, ['flow', 'status', '--change', change, '--json'])
    assert.equal(js.status, 0, js.stderr)
    const parsed = JSON.parse(js.stdout)
    assert.equal(parsed.verify_plan?.[0]?.command, 'node -e 0', '--json 透出 verify_plan')
  } finally {
    cleanup(r.cwd)
  }
})

test('Micro 基线漂移恢复：flow start 重入重锚（不要求 flow approve）后 flow done 通过', () => {
  const r = makeRepo()
  try {
    const change = '2026-09-01-micro-reanchor'
    const s = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--title', 'Micro 基线重锚恢复测试', '--input', INPUT_OK])
    assert.equal(s.status, 0, s.stderr)
    const fsPath = join(r.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
    const st0 = yaml.load(readFileSync(fsPath, 'utf8'))
    // 模拟漂移：改 micro_anchor（anchor_sha256 失配）
    const stDrift = yaml.load(readFileSync(fsPath, 'utf8'))
    stDrift.micro_anchor.criteria = [...(stDrift.micro_anchor.criteria || []), '漂移新增标准']
    writeFileSync(fsPath, yaml.dump(stDrift))
    mkdirSync(join(r.cwd, 'src'), { recursive: true })
    writeFileSync(join(r.cwd, 'src', 'a.js'), 'export const a = 1\n')
    execFileSync('git', ['-C', r.cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', r.cwd, 'commit', '-q', '-m', `fix: demo (${change})`])
    const blocked = cli(r.cwd, ['flow', 'done', '--change', change, '--verify', 'node -e 0'])
    assert.equal(blocked.status, 1, '漂移先阻断')
    assert.match(blocked.stderr, /flow start --change/, '提示 flow start 重锚而非 flow approve')
    // flow start 重入重锚（免审批）
    const re = cli(r.cwd, ['flow', 'start', '--change', change])
    assert.equal(re.status, 0, re.stderr)
    assert.match(re.stdout, /重锚|恢复简报/)
    const st1 = yaml.load(readFileSync(fsPath, 'utf8'))
    assert.equal(st1.spec_baseline_drift, false)
    assert.ok(st1.spec_baseline?.anchor_sha256)
    assert.notEqual(st1.spec_approved, true, '不写批准字段')
  } finally {
    cleanup(r.cwd)
  }
})


test('Micro 审批清理回归：无 approval-token 依赖，启动不提示平台审批凭据', () => {
  assert.equal(existsSync(join(ROOT, 'src', 'approval-token.js')), false, 'approval-token.js 已删除')
  assert.equal(existsSync(join(ROOT, 'test', 'approval-token.test.mjs')), false, 'approval-token 测试已删除')
  const { cwd } = makeRepo()
  try {
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', '2026-09-01-micro-clean', '--input', INPUT_OK])
    assert.equal(r.status, 0, r.stderr)
    assert.doesNotMatch(r.stdout + r.stderr, /approval-token|平台签发|Ed25519/i)
    assert.match(r.stdout, /无需规格审批/)
  } finally { cleanup(cwd) }
})

test('change-delete 后同名重建被拒绝（禁止删除变更绕过流程）', () => {
  const { cwd } = makeRepo()
  try {
    const change = '2026-09-01-micro-deleted-reuse'
    assert.equal(cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT_OK]).status, 0)
    // 模拟 DB 行 status=deleted（change-delete --confirm 等价形态）
    const del = cli(cwd, ['change-delete', change, '--confirm'])
    if (del.status !== 0) { assert.fail(`change-delete 失败：${del.stdout}\n${del.stderr}`) }
    const again = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT_OK])
    assert.equal(again.status, 2, '同名 deleted 变更必须拒绝复用')
    assert.match(again.stderr, /已被删除|禁止同名重建/)
  } finally { cleanup(cwd) }
})


test('micro 立项验证指引按项目实际配置渲染（D-018@v2）：有 checks 列命名项；无 checks 明示勿用 --check test/lint 并列自动推断项；全无则要求 --verify', () => {
  // 形态 A：夹具默认 local.yaml（checks.smoke required + commands.test）→ 列命名项与自动推断项
  {
    const { cwd } = makeRepo()
    try {
      const r = cli(cwd, ['flow', 'start', '--micro', '--change', '2026-09-01-micro-hint-a', '--input', INPUT_OK])
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /checks 命名项/, '有 checks 节时列命名项')
      assert.match(r.stdout, /--check smoke\(必\)/, 'required 命名项标（必）')
      assert.match(r.stdout, /自动推断项（无需传参，按变更测试面动态子集）：test → node -e 0/, 'commands.test 作为自动推断项列出')
      assert.doesNotMatch(r.stdout, /--check <local\.yaml checks 项名>/, '不再给泛化 --check 占位')
    } finally { cleanup(cwd) }
  }
  // 形态 B：无 checks、有 commands.test+lint（平台仓形态）→ 明示勿用 --check test/lint
  {
    const { cwd, run } = makeRepo()
    try {
      writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: nodejs\ncommands:\n  test: "cd frontend && pnpm exec vitest run src"\n  lint: "cd frontend && pnpm exec next lint --dir src"\nflow:\n  mode: thin\n')
      run(['add', '.sillyspec/local.yaml']); run(['commit', '-q', '-m', 'cfg'])
      const r = cli(cwd, ['flow', 'start', '--micro', '--change', '2026-09-01-micro-hint-b', '--input', INPUT_OK])
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /未配置 checks 命名项——不要用 --check test \/ --check lint/, '无 checks 时明示勿猜命名项')
      assert.match(r.stdout, /自动推断项.*test → cd frontend && pnpm exec vitest run src.*lint → cd frontend && pnpm exec next lint --dir src/, 'test/lint 命令逐字列出')
      assert.match(r.stdout, /变更面不在自动项范围时.*验证计划空/, '提示纯文档变更需追加 --verify')
    } finally { cleanup(cwd) }
  }
  // 形态 C：无 checks、无 commands → 必须提供 --verify
  {
    const { cwd, run } = makeRepo()
    try {
      writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\nflow:\n  mode: thin\n')
      run(['add', '.sillyspec/local.yaml']); run(['commit', '-q', '-m', 'cfg'])
      const r = cli(cwd, ['flow', 'start', '--micro', '--change', '2026-09-01-micro-hint-c', '--input', INPUT_OK])
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /未配置 commands\.test\/lint 与 checks——flow done 时必须 --verify/, '全无配置时明确要求 --verify')
    } finally { cleanup(cwd) }
  }
})


test('D-023@v1 manual fail-closed：routing: manual 仓 --micro 无 --authorized 新立项 exit 2 零写入；存量重入不拦；带 --authorized（含 micro 信号）正常立项', () => {
  // 新立项被拒
  {
    const { cwd, run } = makeRepo()
    try {
      writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node -e 0"\nrouting: manual\n')
      run(['add', '.sillyspec/local.yaml']); run(['commit', '-q', '-m', 'cfg'])
      const r = cli(cwd, ['flow', 'start', '--micro', '--change', '2026-09-01-manual-a', '--input', INPUT_OK, '--route-basis', '局部改动；契约评估：无契约变化（局部修正不改变接口与外部行为）'])
      assert.equal(r.status, 2, 'manual 仓无 --authorized 的 --micro 新立项必须 exit 2')
      const out = r.stdout + r.stderr
      assert.match(out, /已关闭智能选道|拒绝立项/)
      assert.match(out, /--authorized/)
      assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', '2026-09-01-manual-a')), false, '零写入（不得创建变更目录）')
    } finally { cleanup(cwd) }
  }
  // 用户显式 micro（--authorized 含 micro 信号）→ 正常立项
  {
    const { cwd, run } = makeRepo()
    try {
      writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node -e 0"\nrouting: manual\n')
      run(['add', '.sillyspec/local.yaml']); run(['commit', '-q', '-m', 'cfg'])
      const r = cli(cwd, ['flow', 'start', '--micro', '--change', '2026-09-01-manual-b', '--authorized', '用 micro 极简变更做', '--input', INPUT_OK])
      assert.equal(r.status, 0, `显式授权应通过：${r.stdout}\n${r.stderr}`)
      const fsRaw = readFileSync(join(cwd, '.sillyspec', 'changes', '2026-09-01-manual-b', 'flow-state.yaml'), 'utf8')
      assert.match(fsRaw, /decided_by: user/, '显式授权归因 decided_by: user')
    } finally { cleanup(cwd) }
  }
})

// ══ D-026@v1 官方验证纠错路径（task-36）：验证命令写错时 --replace-verify 留痕替换 ══

test('D-026 --replace-verify：整体替换 ad-hoc 验证项（named 强制检查保留）、旧证据随重锚失效', () => {
  const r = makeRepo()
  try {
    const change = '2026-09-01-micro-replace-verify'
    // 立项：named（--check）+ 必失败的 ad-hoc（--verify）
    const s0 = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--verify', 'node -e "process.exit(1)"', '--input', INPUT_OK])
    assert.equal(s0.status, 0, s0.stderr)
    // 重入：官方纠错——替换 ad-hoc（named 不可删）
    const s1 = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--check', 'smoke', '--verify', 'node -e 0', '--replace-verify'])
    assert.equal(s1.status, 0, s1.stderr)
    assert.doesNotMatch(s1.stdout + s1.stderr, /未识别的 flow 参数/, 'KNOWN_FLOW_FLAGS 已登记 --replace-verify（不再误报告警）')
    const st1 = yaml.load(readFileSync(join(r.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml'), 'utf8'))
    const checks1 = st1.micro_anchor.checks
    assert.equal(checks1.filter((c) => c.source === 'ad-hoc').length, 1, 'ad-hoc 替换为 1 项')
    assert.equal(checks1.find((c) => c.source === 'ad-hoc').command, 'node -e 0', '新命令在场')
    assert.equal(checks1.find((c) => c.source === 'ad-hoc').command.includes('process.exit(1)'), false, '旧错命令已作废')
    // named 项在场（不可删除）
    const named = checks1.filter((c) => c.source === 'named')
    assert.equal(named.length, 1, 'named 项目强制检查保留')
    assert.equal(named[0].name, 'smoke', 'named 强制检查名')
    assert.equal(named[0].command, 'node -e 0', 'named 命令解析自 local.yaml checks')
    // 恢复简报回显替换语义
    assert.match(s1.stdout + s1.stderr, /替换 ad-hoc 验证项|作废 1 项/, '输出替换留痕')
  } finally {
    cleanup(r.cwd)
  }
})

test('D-026 --replace-verify 基线守卫：漂移时替换被拒零写入并指引重锚', () => {
  const r = makeRepo()
  try {
    const change = '2026-09-01-micro-rv-drift'
    const s0 = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--verify', 'node -e 0', '--input', INPUT_OK])
    assert.equal(s0.status, 0, s0.stderr)
    // 制造基线漂移：手改 tasks.md 头部块（tasks_head_sha256 覆盖头部）
    const tasksPath = join(r.cwd, '.sillyspec', 'changes', change, 'tasks.md')
    writeFileSync(tasksPath, '# drift-marker\n' + readFileSync(tasksPath, 'utf8'), 'utf8')
    const s1 = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--verify', 'node -e 0', '--replace-verify'])
    console.error('[rv-drift][debug] rc:', s1.status, '| stderr tail:', s1.stderr.slice(-260))
    assert.notEqual(s1.status, 0, '漂移时替换被拒')
    assert.match(s1.stderr, /漂移|重锚/, '守卫指引重锚')
    assert.doesNotMatch(s1.stdout + s1.stderr, /未识别的 flow 参数/, 'KNOWN_FLOW_FLAGS 已登记 --replace-verify')
    const st1 = yaml.load(readFileSync(join(r.cwd, '.sillyspec', 'changes', change, 'flow-state.yaml'), 'utf8'))
    assert.equal(st1.spec_baseline_drift, true, '漂移标记落盘')
  } finally {
    cleanup(r.cwd)
  }
})

test('D-026 flow done 测试门 FAIL 输出官方纠错指引（禁止手改 flow-state 的替代路径）', () => {
  const r = makeRepo()
  try {
    const change = '2026-09-01-micro-rv-fail-hint'
    const s0 = cli(r.cwd, ['flow', 'start', '--micro', '--change', change, '--verify', 'node -e "process.exit(1)"', '--input', INPUT_OK])
    assert.equal(s0.status, 0, s0.stderr)
    // 先实施：给测试文件与实现，让 patch 在场（flow done 需要 patch）
    writeFileSync(join(r.cwd, 'lib.js'), 'function patched() { return 2 }\n', 'utf8')
    execFileSync('git', ['add', 'lib.js'], { cwd: r.cwd, stdio: 'pipe' })
    execFileSync('git', ['commit', '-q', '-m', 'patch (2026-09-01-micro-rv-fail-hint)', '--', 'lib.js'], { cwd: r.cwd, stdio: 'pipe' })
    const d = cli(r.cwd, ['flow', 'done', '--change', change])
    assert.notEqual(d.status, 0, '必失败验证命令 → 收口阻断（stderr 尾：' + d.stderr.slice(-400) + '）')
    assert.match(d.stderr, /官方纠错路径|replace-verify/, 'FAIL 输出含官方纠错指引（实际 stderr：' + d.stderr.slice(-400) + '）')
    assert.match(d.stderr, /修代码|不得绕过|不能绕过/, '明示换命令不得绕过测试失败')
  } finally {
    cleanup(r.cwd)
  }
})
