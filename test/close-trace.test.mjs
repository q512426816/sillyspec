/**
 * close-trace.test.mjs — 本地收口分段计时 trace（2026-12-30-fr-rot-summary-and-close-timing FR-03）
 *
 * 覆盖：phase 起止/墙钟与嵌套累计/缓存事件/重入次数；GIT_TRACE2_EVENT 聚合（子命令分类次数与
 * 耗时、不保留参数）；process.exit 中断也留下部分记录。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

const ROOT = dirname(fileURLToPath(import.meta.url))
const { startCloseTrace, parseGitTrace2EventLog, CLOSE_TRACE_FILENAME } = await import(
  pathToFileURL(join(ROOT, '..', 'src', 'close-trace.js')).href
)

function readLines(file) {
  return readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l))
}

test('close-trace 记录步骤起止/墙钟与嵌套累计/缓存事件/重入次数', () => {
  const rt = mkdtempSync(join(tmpdir(), 'ctl-'))
  try {
    const env = {} // 独立 env：不污染 process.env 的 GIT_TRACE2_EVENT
    const t = startCloseTrace({ runtimeRoot: rt, change: 'c-1', entry: 'flow done', env })
    t.mark('artifacts')
    const spin = Date.now() + 15
    while (Date.now() < spin) { /* ~15ms */ }
    t.mark('ledger')
    t.cache('frRotSummary', 'missing', 'pending=2')
    t.finish({ archived: true, outcome: 'archived', exitCode: 0 })
    const file = join(rt, 'temp', CLOSE_TRACE_FILENAME)
    assert.ok(existsSync(file))
    const rec = readLines(file)[0]
    assert.equal(rec.kind, 'flow-done-trace')
    assert.equal(rec.change, 'c-1')
    assert.equal(rec.entry, 'flow done')
    assert.equal(rec.attempt, 1)
    assert.equal(rec.reentries, 0)
    assert.equal(rec.archived, true)
    assert.equal(rec.outcome, 'archived')
    const names = rec.phases.map((p) => p.name)
    assert.ok(names.includes('artifacts') && names.includes('ledger'))
    assert.ok(rec.phases.every((p) => typeof p.startMs === 'number' && typeof p.durMs === 'number' && p.durMs >= 0))
    assert.ok(rec.wallMs >= 0 && rec.nestedMs >= 0)
    assert.ok(rec.nestedMs <= rec.wallMs + 0.5, '嵌套累计不应超过墙钟（含 0.1ms 取整容差）')
    assert.deepEqual(rec.caches[0], { name: 'frRotSummary', status: 'missing', reason: 'pending=2' })
    assert.equal(rec.git.available, false, '无 git 子进程调用 → trace 文件未生成 → available false')

    // 同 change 第二次 → attempt=2 / reentries=1
    const t2 = startCloseTrace({ runtimeRoot: rt, change: 'c-1', entry: 'flow done', env })
    t2.mark('artifacts')
    t2.finish({ archived: false, outcome: 'interrupted', exitCode: 1 })
    const lines = readLines(file)
    assert.equal(lines.length, 2)
    assert.equal(lines[1].attempt, 2)
    assert.equal(lines[1].reentries, 1)
    assert.equal(lines[1].outcome, 'interrupted')
  } finally { rmSync(rt, { recursive: true, force: true }) }
})

test('GIT_TRACE2_EVENT 聚合为子命令分类次数与耗时且不保留参数', () => {
  // 合成两进程 trace 事件：rev-parse 100ms + status 50ms
  const lines = [
    { event: 'start', sid: 's1', t_abs: 0.010 },
    { event: 'cmd_name', sid: 's1', name: 'rev-parse', hierarchy: 'rev-parse' },
    { event: 'exit', sid: 's1', t_abs: 0.110, code: 0 },
    { event: 'start', sid: 's2', t_abs: 0.020 },
    { event: 'cmd_name', sid: 's2', name: 'status', hierarchy: 'status' },
    { event: 'exit', sid: 's2', t_abs: 0.070, code: 0 },
  ].map((o) => JSON.stringify(o)).join('\n')
  const agg = parseGitTrace2EventLog(lines)
  assert.equal(agg.calls, 2)
  assert.equal(agg.bySubcommand['rev-parse'].count, 1)
  assert.ok(Math.abs(agg.bySubcommand['rev-parse'].ms - 100) < 1e-6)
  assert.ok(Math.abs(agg.bySubcommand.status.ms - 50) < 1e-6)
  assert.ok(Math.abs(agg.totalMs - 150) < 1e-6)
  assert.ok(!JSON.stringify(agg).includes('argv'), '聚合结果不含参数')

  // 真实 git 子进程走 trace2 env 也能被聚合
  const rt = mkdtempSync(join(tmpdir(), 'ctl2-'))
  try {
    const env = { ...process.env }
    const t = startCloseTrace({ runtimeRoot: rt, change: 'c-git', entry: 'flow done', env })
    execFileSync('git', ['rev-parse', 'HEAD'], { cwd: join(ROOT, '..'), env, stdio: 'ignore' })
    t.mark('git')
    t.finish({ archived: false, outcome: 'completed', exitCode: 0 })
    const rec = readLines(join(rt, 'temp', CLOSE_TRACE_FILENAME))[0]
    assert.equal(rec.git.available, true)
    assert.ok(rec.git.calls >= 1)
    assert.ok((rec.git.bySubcommand['rev-parse']?.count || 0) >= 1)
    assert.ok(!JSON.stringify(rec.git).includes('argv'))
  } finally { rmSync(rt, { recursive: true, force: true }) }
})

test('env 已带 GIT_TRACE2_EVENT（嵌套场景）仍用自身 trace 路径并在 finish 后还原', () => {
  const rt = mkdtempSync(join(tmpdir(), 'ctl4-'))
  try {
    const inheritedTrace = join(rt, 'inherited-trace2.jsonl')
    const env = { ...process.env, GIT_TRACE2_EVENT: inheritedTrace }
    const t = startCloseTrace({ runtimeRoot: rt, change: 'c-nested', entry: 'flow done', env })
    assert.notEqual(env.GIT_TRACE2_EVENT, inheritedTrace, '启动后应改用本进程独立 trace 路径')
    execFileSync('git', ['rev-parse', 'HEAD'], { cwd: join(ROOT, '..'), env, stdio: 'ignore' })
    t.mark('git')
    t.finish({ archived: false, outcome: 'completed', exitCode: 0 })
    const rec = readLines(join(rt, 'temp', CLOSE_TRACE_FILENAME))[0]
    assert.equal(rec.git.available, true, 'env 已带 GIT_TRACE2_EVENT 仍应聚合本进程 git trace')
    assert.ok((rec.git.bySubcommand['rev-parse']?.count || 0) >= 1)
    assert.equal(env.GIT_TRACE2_EVENT, inheritedTrace, 'finish 后还原 env 原值')
    const inherited = readFileSync(inheritedTrace, 'utf8').split(/\r?\n/)
    assert.ok(inherited.some((l) => l.includes('"event":"start"')), '外部 trace 原路径收到追加的本进程 start 事件')
    assert.ok(inherited.some((l) => l.includes('"event":"cmd_name"') && l.includes('rev-parse')), '外部 trace 收到本进程 rev-parse 事件')
  } finally { rmSync(rt, { recursive: true, force: true }) }
})

test('外部 GIT_TRACE2_EVENT 路径收到本进程追加的 trace2 事件', () => {
  const rt = mkdtempSync(join(tmpdir(), 'ctl5-'))
  try {
    const externalTrace = join(rt, 'external-trace2.jsonl')
    // 外部调用方（如 M 四项度量）先用自己的 trace 文件跑一次 git，已有旧事件
    execFileSync('git', ['rev-parse', 'HEAD'], { cwd: join(ROOT, '..'), env: { ...process.env, GIT_TRACE2_EVENT: externalTrace }, stdio: 'ignore' })
    const startsBefore = readFileSync(externalTrace, 'utf8').split(/\r?\n/).filter((l) => l.includes('"event":"start"')).length

    const env = { ...process.env, GIT_TRACE2_EVENT: externalTrace }
    const t = startCloseTrace({ runtimeRoot: rt, change: 'c-ext', entry: 'flow done', env })
    execFileSync('git', ['rev-parse', 'HEAD'], { cwd: join(ROOT, '..'), env, stdio: 'ignore' })
    t.mark('git')
    t.finish({ archived: false, outcome: 'completed', exitCode: 0 })

    const rec = readLines(join(rt, 'temp', CLOSE_TRACE_FILENAME))[0]
    assert.equal(rec.git.available, true, '本进程自身聚合不受外部 env 影响')
    assert.ok((rec.git.bySubcommand['rev-parse']?.count || 0) >= 1)
    assert.equal(env.GIT_TRACE2_EVENT, externalTrace, 'finish 后 env 还原为外部原路径')
    const startsAfter = readFileSync(externalTrace, 'utf8').split(/\r?\n/).filter((l) => l.includes('"event":"start"')).length
    assert.ok(startsAfter > startsBefore, `外部 trace 追加了本进程 start 事件（before=${startsBefore}, after=${startsAfter}）`)
  } finally { rmSync(rt, { recursive: true, force: true }) }
})

test('外部 GIT_TRACE2_EVENT 数字/布尔特殊值不做路径追加且 env 还原', () => {
  const rt = mkdtempSync(join(tmpdir(), 'ctl6-'))
  const prevCwd = process.cwd()
  try {
    process.chdir(rt) // 若误把特殊值当路径，appendFileSync 会在 rt 下建同名文件便于检出
    for (const special of ['1', 'true', '0', 'false']) {
      const env = { ...process.env, GIT_TRACE2_EVENT: special }
      const t = startCloseTrace({ runtimeRoot: rt, change: 'c-special', entry: 'flow done', env })
      execFileSync('git', ['rev-parse', 'HEAD'], { cwd: join(ROOT, '..'), env, stdio: 'ignore' })
      t.mark('git')
      t.finish({ archived: false, outcome: 'completed', exitCode: 0 })
      assert.equal(env.GIT_TRACE2_EVENT, special, `特殊值 ${special} finish 后 env 还原`)
    }
    for (const special of ['1', 'true', '0', 'false']) {
      assert.equal(existsSync(join(rt, special)), false, `不得创建以特殊值 ${special} 命名的文件`)
    }
    const rec = readLines(join(rt, 'temp', CLOSE_TRACE_FILENAME)).at(-1)
    assert.equal(rec.git.available, true, '特殊值场景自身聚合仍可用')
  } finally {
    process.chdir(prevCwd)
    rmSync(rt, { recursive: true, force: true })
  }
})

test('close-trace 退出中断（process.exit）也留下部分记录', () => {
  const rt = mkdtempSync(join(tmpdir(), 'ctl3-'))
  try {
    const modUrl = pathToFileURL(join(ROOT, '..', 'src', 'close-trace.js')).href
    const script = `
      const m = await import(${JSON.stringify(modUrl)});
      const t = m.startCloseTrace({ runtimeRoot: ${JSON.stringify(rt)}, change: 'c-exit', entry: 'flow done', env: {} });
      t.mark('artifacts');
      t.cache('frRotSummary', 'stale');
      process.exit(3);
    `
    let code = 0
    try { execFileSync(process.execPath, ['--input-type=module', '-e', script], { stdio: 'ignore' }) } catch (e) { code = e.status }
    assert.equal(code, 3)
    const file = join(rt, 'temp', CLOSE_TRACE_FILENAME)
    assert.ok(existsSync(file), 'exit hook 落盘部分记录')
    const rec = readLines(file)[0]
    assert.equal(rec.outcome, 'interrupted')
    assert.equal(rec.exitCode, 3)
    assert.ok(rec.phases.some((p) => p.name === 'artifacts'))
    assert.equal(rec.caches[0].name, 'frRotSummary')
  } finally { rmSync(rt, { recursive: true, force: true }) }
})
