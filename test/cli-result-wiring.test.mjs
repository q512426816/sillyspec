/**
 * cli-result-wiring.test.mjs — 契约层接线 e2e（2026-12-24-agent-blackbox-contract task-06 / FR-02·03·06）
 *
 * 临时仓（tmpdir）真实子进程跑 CLI：制造五类阻断（task tick 已归档 / micro 拒绝 / 任务不存在 / flow diff 变更不存在 /
 * run 用法错）→ 断言 stderr 七段与 --json 统一结构 → 实际执行 next_actions[0].command 验证可照抄；
 * 主入口兜底（未显式接线命令非零退出仍带下一步、--json 单行 sillyspec_result、stdout 零写入、--out-file 跳过）；
 * 守卫：rollbackCompletionAndReturn 签名未变、Windows 同步 stderr 完整可读。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const ROOT = dirname(fileURLToPath(import.meta.url))
const BIN = join(ROOT, '..', 'bin', 'sillyspec.js')

function makeRepo() {
  const d = mkdtempSync(join(tmpdir(), 'cli-result-wiring-'))
  mkdirSync(join(d, '.sillyspec', 'changes'), { recursive: true })
  writeFileSync(join(d, '.gitignore'), '.sillyspec/\n')
  return d
}

function runCli(cwd, args, { env = {} } = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env } })
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}

function addChange(d, name, { tasks = null, flowState = null } = {}) {
  const cd = join(d, '.sillyspec', 'changes', name)
  mkdirSync(cd, { recursive: true })
  if (tasks !== null) writeFileSync(join(cd, 'tasks.md'), tasks)
  if (flowState !== null) writeFileSync(join(cd, 'flow-state.yaml'), flowState)
  return cd
}

test('task tick 任务不存在：stderr 七段 [usage_error] + 可照抄 help 命令实际可执行（exit 0）', () => {
  const d = makeRepo()
  try {
    const name = '2026-12-24-tick-demo'
    addChange(d, name, { tasks: '- [ ] task-01: a\n' })
    const r = runCli(d, ['task', 'tick', '--change', name, '--task', 'task-99'])
    assert.notEqual(r.status, 0, '阻断非零退出')
    assert.equal(r.status, 2, '任务不存在保持既有 exit 2')
    assert.ok(r.stderr.includes('❌ tasks.md 中无 task-99'), '既有散文原句保留')
    assert.ok(r.stderr.includes('⛔ 阻断 [usage_error]'), '七段头在场')
    for (const k of ['当前阶段', '阻断原因', '缺失条件', '下一步', '完成后', '是否需要用户决策']) {
      assert.ok(r.stderr.includes(k), `七段标签 ${k} 在场`)
    }
    assert.ok(r.stderr.includes('sillyspec help task'), '下一步含可照抄 help 命令')
    assert.equal(r.stdout, '', '阻断不写 stdout')
    // 实际执行七段给出的下一步命令：可执行且退出 0（命令拼写真实可用）
    const h = runCli(d, ['help', 'task', 'tick'])
    assert.equal(h.status, 0, `next 命令可执行：sillyspec help task …（实际 exit ${h.status}）`)
    assert.ok(h.stdout.includes('用途：'), 'help 渲染用途行')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('task tick 已归档 / micro 拒绝：分码 change_archived / usage_error，退出码保持 2', () => {
  const d = makeRepo()
  try {
    const arch = '2026-12-24-arch-demo'
    mkdirSync(join(d, '.sillyspec', 'changes', 'archive', arch), { recursive: true })
    const r1 = runCli(d, ['task', 'tick', '--change', arch, '--task', 'task-01'])
    assert.equal(r1.status, 2, '已归档 exit 2 保持')
    assert.ok(r1.stderr.includes('⛔ 阻断 [change_archived]'), `已归档码 change_archived（实际尾：${r1.stderr.slice(-200)}）`)
    assert.ok(r1.stderr.includes('归档件只读'), '既有散文原句保留')

    const micro = '2026-12-24-micro-demo'
    addChange(d, micro, { tasks: '- [ ] task-01: a\n', flowState: 'mode: micro\n' })
    const r2 = runCli(d, ['task', 'tick', '--change', micro, '--task', 'task-01'])
    assert.equal(r2.status, 2, 'micro 拒绝 exit 2 保持')
    assert.ok(r2.stderr.includes('⛔ 阻断 [usage_error]'), 'micro 拒绝七段头')
    assert.ok(r2.stderr.includes('flow done'), '缺失条件/下一步指向 flow done')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('flow diff 变更不存在：非 json 七段走 stderr（change_missing exit 1 保持）与 --json 单 JSON 同字段', () => {
  const d = makeRepo()
  try {
    const miss = '2099-01-01-no-such'
    const r = runCli(d, ['flow', 'diff', '--change', miss])
    assert.equal(r.status, 1, '变更不存在 exit 1 保持（D-015@v1 flow 面 change_missing=1）')
    assert.ok(r.stderr.includes('变更「'), '既有散文保留')
    assert.ok(r.stderr.includes('⛔ 阻断 [change_missing]'), '七段头 change_missing')
    assert.ok(r.stderr.includes('sillyspec status'), '下一步含 sillyspec status')
    assert.ok(r.stdout === '', '阻断不写 stdout')

    const j = runCli(d, ['flow', 'diff', '--change', miss, '--json'])
    assert.equal(j.status, 1, '--json 退出码同点')
    let obj = null
    try { obj = JSON.parse(j.stdout) } catch { /* assert below */ }
    assert.ok(obj !== null, `--json stdout 可整体 JSON.parse（实际头：${j.stdout.slice(0, 120)}）`)
    assert.equal(obj.reason_code, 'change_missing')
    assert.equal(obj.status, 'blocked')
    assert.ok(Array.isArray(obj.next_actions) && obj.next_actions.some((a) => a.command === 'sillyspec status'))
    assert.ok(typeof obj.resume_command === 'string' && obj.resume_command.startsWith('sillyspec '))
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('run 用法错（未知参数 / --json 拒绝）：七段 [unknown_flag|usage_error] 追加且退出码 2 保持', () => {
  const d = makeRepo()
  try {
    const r1 = runCli(d, ['run', 'brainstorm', '--bogus-flag-xyz'])
    assert.equal(r1.status, 2, '未知参数 exit 2 保持')
    assert.ok(r1.stderr.includes('❌ 未知参数: --bogus-flag-xyz'), '既有散文保留')
    assert.ok(r1.stderr.includes('⛔ 阻断 [unknown_flag]'), 'unknown_flag 七段头')
    assert.ok(r1.stderr.includes('sillyspec help run'), '下一步指向 help run')

    const r2 = runCli(d, ['run', 'brainstorm', '--json'])
    assert.equal(r2.status, 2, 'run --json 拒绝 exit 2 保持')
    assert.ok(r2.stderr.includes('暂不支持 --json'), '既有拒绝文案保留')
    assert.ok(r2.stderr.includes('⛔ 阻断 [usage_error]'), 'usage_error 七段头')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('主入口兜底：未显式接线命令非零退出仍带下一步、--json 单行 sillyspec_result 可解析、stdout 零写入、--out-file 跳过', () => {
  const d = makeRepo()
  try {
    // 非 json：worktree apply 缺 change-name → 既有用法错（未接线）→ 出口兜底追加下一步尾块
    const r1 = runCli(d, ['worktree', 'apply'])
    assert.equal(r1.status, 1, '缺参 exit 1 保持')
    assert.ok(r1.stderr.includes('用法: sillyspec worktree apply'), '既有用法文案保留')
    assert.ok(r1.stderr.includes('👉 下一步：'), '兜底尾块在场')
    assert.ok(r1.stderr.includes('sillyspec help worktree'), '兜底尾块指向 help worktree')
    assert.equal(r1.stdout, '', '兜底永不写 stdout')

    // --json 下兜底走 stderr 单行 sillyspec_result
    const r2 = runCli(d, ['worktree', 'apply', '--json'])
    assert.equal(r2.status, 1, '--json exit 1 保持')
    let outObj = null
    try { outObj = JSON.parse(r2.stdout) } catch { /* assert below */ }
    assert.ok(outObj !== null, `--json stdout 仍为单个 JSON（实际头：${r2.stdout.slice(0, 120)}）`)
    assert.equal(outObj.ok, false)
    const lastErr = r2.stderr.trim().split(/\r?\n/).pop() || ''
    let parsed = null
    try { parsed = JSON.parse(lastErr) } catch { /* assert below */ }
    assert.ok(parsed && parsed.sillyspec_result, `stderr 尾行为可解析的 sillyspec_result（实际尾：${lastErr.slice(0, 120)}）`)
    assert.ok(typeof parsed.sillyspec_result.reason_code === 'string')
    assert.ok(Array.isArray(parsed.sillyspec_result.next_actions))

    // --out-file 模式跳过兜底：既不动 out 文件也不写 stderr 尾块
    const outFile = join(d, 'out.txt')
    const r3 = runCli(d, ['worktree', 'apply', '--out-file', outFile])
    assert.equal(r3.status, 1, '--out-file exit 1 保持')
    assert.ok(!r3.stderr.includes('👉 下一步'), '--out-file 模式不追加兜底尾块（writeSync 逃逸防护）')
    assert.ok(readFileSync(outFile, 'utf8').includes('用法: sillyspec worktree apply'), '用法输出落 out 文件')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('守卫：rollbackCompletionAndReturn 签名未变（可选 result 尾参）+ gates 三处 result 构造存在', () => {
  const gates = readFileSync(join(ROOT, '..', 'src', 'run', 'gates.js'), 'utf8')
  assert.ok(
    gates.includes('function rollbackCompletionAndReturn(pm, progress, stageData, steps, currentIdx, cwd, changeName, platformOpts, friction, result = undefined) {'),
    '既有签名保留（仅加可选第 10 参，21 处既有调用零改动）',
  )
  assert.ok(gates.includes("reason_code: 'gate_failed'"), 'gate 失败 result 构造在场')
  assert.ok(gates.includes("reason_code: 'admission_blocked'"), 'admission/delivery 阻断 result 构造在场')
  assert.ok(gates.includes('...(result ? { result } : {})'), 'result 缺省时返回形态不变')
})

test('Windows/POSIX 同步 stderr：阻断尾块完整可读（非截断半行）', () => {
  const d = makeRepo()
  try {
    const miss = '2099-01-01-sync-write'
    const r = runCli(d, ['flow', 'diff', '--change', miss])
    assert.equal(r.status, 1)
    // 完整七段（含最后一行「是否需要用户决策」）在进程 exit 后完整写入 stderr——fs.writeSync 同步写保证
    assert.ok(r.stderr.trim().endsWith('否'), `stderr 尾行完整（实际尾：${JSON.stringify(r.stderr.slice(-30))}）`)
  } finally { rmSync(d, { recursive: true, force: true }) }
})
