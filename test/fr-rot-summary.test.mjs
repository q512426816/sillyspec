/**
 * fr-rot-summary.test.mjs — FR 历史覆盖版本化摘要（2026-12-30-fr-rot-summary-and-close-timing）
 *
 * FR-01：rotSuspectFlow 改读版本化摘要（缺失/损坏/陈旧→待分析提示不阻断），前台不做历史回溯。
 * FR-02：sillyspec knowledge fr-rot --refresh 单批快照生成/原子写/并发锁/损坏重建。
 * FR-04：既有覆盖消费方（默认无障碍参数）仍走原精确路径（historyIndexFor）且口径不变。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

const ROOT = dirname(fileURLToPath(import.meta.url))
const frIndexMod = await import(pathToFileURL(join(ROOT, '..', 'src', 'fr-index.js')).href)
const summaryMod = await import(pathToFileURL(join(ROOT, '..', 'src', 'fr-history-summary.js')).href)
const { rotSuspectFlow } = await import(pathToFileURL(join(ROOT, '..', 'src', 'flow.js')).href)
const { activeFrCoverageHits, frCoverageFiles } = frIndexMod
const {
  readFrHistorySummary, refreshFrHistorySummary, frHistorySummaryPath,
  buildFrHistorySummary, FR_HISTORY_SUMMARY_SCHEMA, FR_HISTORY_SUMMARY_FILENAME,
} = summaryMod

/** 临时 git 仓 + 最小 specBase：一条 active FR 来源 hist-change-a（无归档目录，覆盖只能从 git 历史恢复）。 */
function mkRepo() {
  const base = mkdtempSync(join(tmpdir(), 'frhs-'))
  const specBase = join(base, '.sillyspec')
  mkdirSync(join(specBase, 'knowledge', 'fr'), { recursive: true })
  mkdirSync(join(specBase, 'changes', 'archive'), { recursive: true })
  mkdirSync(join(specBase, 'docs', 'proj', 'modules'), { recursive: true })
  writeFileSync(join(specBase, 'docs', 'proj', 'modules', '_module-map.yaml'), 'modules:\n  cli:\n    paths:\n      - src/cli/\n')
  writeFileSync(join(specBase, 'knowledge', 'fr', 'cli.md'), [
    '# FR 索引 — cli', '',
    '## FR-cli-001 历史覆盖条目', '变更：hist-change-a', '状态：active', '摘要：默认场景',
    '场景正文：', '- 场景：默认场景 — Given G；When W；Then T', '全文：x#FR-1', '最近确认：a', '',
  ].join('\n'))
  mkdirSync(join(base, 'src', 'cli'), { recursive: true })
  writeFileSync(join(base, 'src', 'cli', 'a.js'), 'export const a = 1\n')
  execFileSync('git', ['init', '-q'], { cwd: base, stdio: 'ignore' })
  execFileSync('git', ['config', 'user.email', 't@example.com'], { cwd: base, stdio: 'ignore' })
  execFileSync('git', ['config', 'user.name', 't'], { cwd: base, stdio: 'ignore' })
  execFileSync('git', ['add', '-A'], { cwd: base, stdio: 'ignore' })
  execFileSync('git', ['commit', '-q', '-m', 'feat: hist-change-a 历史覆盖'], { cwd: base, stdio: 'ignore' })
  return { base, specBase, changeDir: join(specBase, 'changes', 'c-x') }
}

function withTraceEnv(fn) {
  const traceFile = join(mkdtempSync(join(tmpdir(), 'frhs-trace-')), 'trace2.jsonl')
  const prev = process.env.GIT_TRACE2_EVENT
  process.env.GIT_TRACE2_EVENT = traceFile
  return Promise.resolve().then(fn).finally(() => {
    if (prev === undefined) delete process.env.GIT_TRACE2_EVENT
    else process.env.GIT_TRACE2_EVENT = prev
    try { rmSync(dirname(traceFile), { recursive: true, force: true }) } catch { /* best-effort */ }
  }).then((r) => ({ r, traceRaw: existsSync(traceFile) ? readFileSync(traceFile, 'utf8') : '' }))
}

test('rotSuspectFlow 摘要缺失不触发 git 历史回溯且给出待分析提示', async () => {
  const { base, specBase, changeDir } = mkRepo()
  try {
    const { r, traceRaw } = await withTraceEnv(() =>
      rotSuspectFlow({ specBase, change: 'c-x', changeDir, files: ['src/cli/a.js'], cwd: base }))
    assert.equal(r.summaryStatus, 'missing')
    assert.equal(r.strong, 0, '摘要缺失时不做历史回溯——不得凭历史命中')
    assert.ok(r.pending >= 1, '计入待分析')
    assert.match(String(r.warnInfo), /待分析/)
    assert.match(String(r.warnInfo), /knowledge fr-rot --refresh/)
    assert.ok(!/rev-parse/.test(traceRaw) && !/"name":"log"/.test(traceRaw), 'rot 前台不得触发 git log --all / rev-parse --all')
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('rotSuspectFlow 摘要命中时三分口径与历史回溯一致', async () => {
  const { base, specBase, changeDir } = mkRepo()
  try {
    const refresh = refreshFrHistorySummary({ specBase, cwd: base })
    assert.equal(refresh.ok, true)
    assert.equal(readFrHistorySummary(specBase, { cwd: base }).status, 'ok')
    const r = await rotSuspectFlow({ specBase, change: 'c-x', changeDir, files: ['src/cli/a.js'], cwd: base })
    assert.equal(r.summaryStatus, 'ok')
    assert.equal(r.strong, 1, '摘要覆盖命中')
    assert.equal(r.pending, 0)
    // 原精确路径（不传 historyLookup）同口径
    const orig = activeFrCoverageHits({ specBase, change: 'c-x', changeDir, files: ['src/cli/a.js'] })
    assert.deepEqual(orig.hits.map((h) => h.id), ['FR-cli-001'])
    const r2 = await rotSuspectFlow({ specBase, change: 'c-x', changeDir, files: ['src/cli/other.js'], cwd: base })
    assert.equal(r2.strong, 0)
    assert.equal(r2.skip, 1)
    // 陈旧：summary.head 改成旧 sha → stale + 待分析
    const sp = frHistorySummaryPath(specBase)
    const j = JSON.parse(readFileSync(sp, 'utf8'))
    j.head = '0'.repeat(40)
    writeFileSync(sp, JSON.stringify(j))
    const r3 = await rotSuspectFlow({ specBase, change: 'c-x', changeDir, files: ['src/cli/a.js'], cwd: base })
    assert.equal(r3.summaryStatus, 'stale')
    assert.ok(r3.pending >= 1)
    assert.equal(r3.strong, 0)
    assert.match(String(r3.warnInfo), /陈旧/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('fr-rot --refresh 单批快照生成摘要并可读回', async () => {
  const { base, specBase } = mkRepo()
  try {
    const { r: res, traceRaw } = await withTraceEnv(() => refreshFrHistorySummary({ specBase, cwd: base }))
    assert.equal(res.ok, true)
    const sp = frHistorySummaryPath(specBase)
    assert.ok(frHistorySummaryPath(specBase).endsWith(FR_HISTORY_SUMMARY_FILENAME))
    assert.ok(existsSync(sp))
    const j = JSON.parse(readFileSync(sp, 'utf8'))
    assert.equal(j.schemaVersion, FR_HISTORY_SUMMARY_SCHEMA)
    const built = buildFrHistorySummary({ specBase, cwd: base })
    assert.equal(built.ok, true)
    assert.ok(built.summary.coverage['hist-change-a'].includes('src/cli/a.js'))
    assert.ok(j.builtAt && j.refsSig)
    assert.ok(Array.isArray(j.coverage['hist-change-a']) && j.coverage['hist-change-a'].includes('src/cli/a.js'))
    assert.equal(readFrHistorySummary(specBase, { cwd: base }).status, 'ok')
    // 单批：一次 git log --all
    const logs = (traceRaw.match(/"name":"log"/g) || []).length
    assert.ok(logs <= 1, `每批最多一次 git log --all（实际 ${logs}）`)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('摘要损坏可识别且 --refresh 重建；并发锁阻止重复刷新', () => {
  const { base, specBase } = mkRepo()
  try {
    mkdirSync(join(specBase, '.runtime', 'cache'), { recursive: true })
    writeFileSync(frHistorySummaryPath(specBase), '{not json')
    assert.equal(readFrHistorySummary(specBase, { cwd: base }).status, 'corrupt')
    // 并发锁：手动占锁 → 拒绝刷新（不阻塞）
    const lockPath = join(specBase, '.runtime', 'cache', 'fr-history-summary.lock')
    writeFileSync(lockPath, JSON.stringify({ pid: 1, at: new Date().toISOString() }))
    const blocked = refreshFrHistorySummary({ specBase, cwd: base })
    assert.equal(blocked.ok, false)
    assert.equal(blocked.code, 'refresh_in_progress')
    // 陈旧锁回收（回拨 11 分钟）→ 重建成功
    const old = new Date(Date.now() - 11 * 60 * 1000)
    utimesSync(lockPath, old, old)
    const rebuilt = refreshFrHistorySummary({ specBase, cwd: base })
    assert.equal(rebuilt.ok, true)
    assert.equal(readFrHistorySummary(specBase, { cwd: base }).status, 'ok')
    assert.ok(!existsSync(lockPath), '锁已释放')
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('既有覆盖消费方仍走原精确路径且口径不变', () => {
  const { base, specBase, changeDir } = mkRepo()
  try {
    // 不建摘要、不传 historyLookup：原 historyIndexFor 精确路径（从 git 历史恢复）→ 命中
    const q = activeFrCoverageHits({ specBase, change: 'c-x', changeDir, files: ['src/cli/a.js'] })
    assert.deepEqual(q.hits.map((h) => h.id), ['FR-cli-001'])
    assert.equal(q.pendingFrCount, 0)
    const cov = frCoverageFiles({ archiveRoot: join(specBase, 'changes', 'archive'), changeName: 'hist-change-a' })
    assert.ok(cov.includes('src/cli/a.js'))
  } finally { rmSync(base, { recursive: true, force: true }) }
})
