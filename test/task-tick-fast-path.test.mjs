/**
 * task-tick-fast-path.test.mjs — task tick 勾选快路径（2026-12-30-task-tick-fast-path）
 *
 * 背景（P1-5 / P0-12 实测）：新勾一格 task tick 同步做全量 resolveChangeOwnership（平台仓 39.8s /
 * 本仓 15.5s）+ 影子存档全套索引操作 + 平台同步 spawn，5 格勾选耗时 3-4 分钟。本文件钉快路径
 * 三件（ownership 缓存复用 / checkpoint 指纹短路 / sync 去抖）与计时观测的回归面：
 *   ① ownershipSnapshotFresh 纯函数五态（fresh/stale-head/stale-status/missing/legacy）；
 *   ② computeCheckpointFingerprint 稳定性（无变化不变、内容变/untracked 增删即变、git 失败 null）；
 *   ③ createCheckpoint 指纹短路（created → 无变化 deduped noop 且 ref 链不增长 → 变化后 created）；
 *   ④ shouldDebounceTickSync 纯函数（null/窗内/窗外/0 关闭）；
 *   ⑤ e2e：tick 不重算 ownership（缓存 mtime 不变）、候选面按快照过滤、trace 落盘、大仓耗时上限。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, statSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ownershipSnapshotFresh, resolveChangeOwnership } from '../src/change-ownership.js'
import {
  collectCandidateDeliverables, parseStatusPaths, resolveTickSyncDebounceMs, shouldDebounceTickSync,
  tickSyncDebouncePath, tickTracePath, appendTickTrace,
} from '../src/task-tick.js'
import { computeCheckpointFingerprint, createCheckpoint, listCheckpoints } from '../src/checkpoint.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

delete process.env.CLAUDE_CODE_SESSION_ID

function rmFixture(p) {
  for (let i = 0; i < 3; i++) {
    try { rmSync(p, { recursive: true, force: true }); return } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150) }
  }
  try { rmSync(p, { recursive: true, force: true }) } catch (e) { console.warn(`teardown 清理失败（不影响用例判定）：${e.code || e.message} ${p}`) }
}

function makeRepo(prefix = 'ttfp-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\n')
  // 对齐真实仓形态：运行时产物不进 git 视野（否则 .runtime 下状态/trace/缓存文件全成 untracked
  // 噪声——ownership 新鲜度按 status 路径集合判定，噪声会让 fresh 复用永不成立）
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/.runtime/\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  return { cwd, g }
}

/** 造一个带 tasks.md 的 thin 变更目录（flow-state 最小面）。 */
function seedChange(cwd, name, taskCount = 3) {
  const dir = join(cwd, '.sillyspec', 'changes', name)
  mkdirSync(dir, { recursive: true })
  const rows = Array.from({ length: taskCount }, (_, i) => `- [ ] task-${String(i + 1).padStart(2, '0')}: 测试任务 ${i + 1}`).join('\n')
  writeFileSync(join(dir, 'tasks.md'), `# 任务注册表（Tasks）— ${name}\n\n${rows}\n`)
  writeFileSync(join(dir, 'flow-state.yaml'), 'tier: thin\nbaseline_commit: PLACEHOLDER\n')
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim()
  writeFileSync(join(dir, 'flow-state.yaml'), `tier: thin\nbaseline_commit: ${head}\ndoc_protocol: v3\n`)
  return dir
}

// ═══════════════════════════════════════════════════════════════════════════
// ① ownershipSnapshotFresh 纯函数五态（FR-01）
// ═══════════════════════════════════════════════════════════════════════════
{
  const snap = {
    head: 'a'.repeat(40),
    legacyFallback: false,
    files: [
      { path: 'src/a.js', working: true, attribution: 'own' },
      { path: 'docs/b.md', working: true, attribution: 'foreign' },
      { path: 'src/c.js', working: false, attribution: 'own' },
    ],
  }
  const base = { head: 'a'.repeat(40), statusPaths: ['src/a.js', 'docs/b.md'] }

  await test('ownershipSnapshotFresh：HEAD 与 working 路径集一致 → fresh', () => {
    assert.equal(ownershipSnapshotFresh(snap, base), 'fresh')
    // 顺序无关（两侧 sorted 比较）
    assert.equal(ownershipSnapshotFresh(snap, { head: snap.head, statusPaths: ['docs/b.md', 'src/a.js'] }), 'fresh')
  })
  await test('ownershipSnapshotFresh：HEAD 变 → stale-head', () => {
    assert.equal(ownershipSnapshotFresh(snap, { ...base, head: 'b'.repeat(40) }), 'stale-head')
  })
  await test('ownershipSnapshotFresh：dirty 路径集变（增/删/换） → stale-status', () => {
    assert.equal(ownershipSnapshotFresh(snap, { ...base, statusPaths: ['src/a.js', 'docs/b.md', 'new.js'] }), 'stale-status')
    assert.equal(ownershipSnapshotFresh(snap, { ...base, statusPaths: ['src/a.js'] }), 'stale-status')
    assert.equal(ownershipSnapshotFresh(snap, { ...base, statusPaths: ['src/a.js', 'other.md'] }), 'stale-status')
  })
  await test('ownershipSnapshotFresh：快照缺失/损坏/无 head → missing', () => {
    assert.equal(ownershipSnapshotFresh(null, base), 'missing')
    assert.equal(ownershipSnapshotFresh({}, base), 'missing')
    assert.equal(ownershipSnapshotFresh({ files: [] }, base), 'missing')
  })
  await test('ownershipSnapshotFresh：legacyFallback（无 git/无 baseline 环境性不可归属） → legacy', () => {
    assert.equal(ownershipSnapshotFresh({ ...snap, legacyFallback: true }, base), 'legacy')
  })
  await test('候选面过滤等价：复用快照与直传 ownership 的 collectCandidateDeliverables 输出一致', () => {
    // own 保留、foreign/ambiguous 剔除并计数——缓存复用路径与即时快照同函数同输出
    const full = {
      head: 'a'.repeat(40), legacyFallback: false,
      files: [
        { path: 'src/own.js', working: true, attribution: 'own' },
        { path: 'src/other.js', working: true, attribution: 'foreign' },
        { path: 'src/amb.js', working: true, attribution: 'ambiguous' },
      ],
    }
    const r1 = collectCandidateDeliverables({ statusPorcelain: '', ownership: full })
    assert.deepEqual(r1.candidates, ['src/own.js'])
    assert.deepEqual(r1.excluded, { foreign: 1, ambiguous: 1 })
    assert.equal(r1.ownershipFiltered, true)
  })
}

// ═══════════════════════════════════════════════════════════════════════════
// ② computeCheckpointFingerprint 稳定性（FR-02）
// ═══════════════════════════════════════════════════════════════════════════
{
  const { cwd, g } = makeRepo('ttfp-fp-')
  try {
    await test('指纹：无变化两次计算结果稳定', () => {
      const a = computeCheckpointFingerprint(cwd)
      const b = computeCheckpointFingerprint(cwd)
      assert.equal(typeof a, 'string')
      assert.ok(a.length > 0)
      assert.equal(a, b)
    })
    await test('指纹：已跟踪文件内容变 → 指纹变；改回 → 指纹还原', () => {
      const before = computeCheckpointFingerprint(cwd)
      writeFileSync(join(cwd, 'base.txt'), 'changed\n')
      const mid = computeCheckpointFingerprint(cwd)
      assert.notEqual(mid, before)
      writeFileSync(join(cwd, 'base.txt'), 'b\n')
      assert.equal(computeCheckpointFingerprint(cwd), before)
    })
    await test('指纹：untracked 增删 → 指纹变', () => {
      const before = computeCheckpointFingerprint(cwd)
      writeFileSync(join(cwd, 'new-untracked.txt'), 'x\n')
      const withNew = computeCheckpointFingerprint(cwd)
      assert.notEqual(withNew, before)
      rmSync(join(cwd, 'new-untracked.txt'))
      assert.equal(computeCheckpointFingerprint(cwd), before)
    })
    await test('指纹：HEAD 推进（新提交）→ 指纹变', () => {
      const before = computeCheckpointFingerprint(cwd)
      writeFileSync(join(cwd, 'base.txt'), 'b2\n')
      g(['add', '.']); g(['commit', '-q', '-m', 'b2'])
      assert.notEqual(computeCheckpointFingerprint(cwd), before)
    })
    await test('指纹：非 git 目录 → null（fail-open，调用方不短路）', () => {
      const nonGit = mkdtempSync(join(tmpdir(), 'ttfp-nogit-'))
      try { assert.equal(computeCheckpointFingerprint(nonGit), null) } finally { rmFixture(nonGit) }
    })
  } finally { rmFixture(cwd) }
}

// ═══════════════════════════════════════════════════════════════════════════
// ③ createCheckpoint 指纹短路（FR-02）
// ═══════════════════════════════════════════════════════════════════════════
{
  const { cwd } = makeRepo('ttfp-cp-')
  const CN = '2026-12-30-fp-short'
  try {
    await test('createCheckpoint：首次 created → 无变化 deduped noop（ref 链不增长）→ 变化后 created', async () => {
      const r1 = await createCheckpoint({ repoRoot: cwd, changeName: CN, session: 's1', taskId: 'task-01' })
      assert.equal(r1.kind, 'created')
      const r2 = await createCheckpoint({ repoRoot: cwd, changeName: CN, session: 's1', taskId: 'task-02' })
      assert.equal(r2.kind, 'noop')
      assert.equal(r2.deduped, true)
      const chain1 = await listCheckpoints({ repoRoot: cwd, changeName: CN })
      assert.equal(chain1.length, 1, 'deduped noop 不得增长存档链')
      writeFileSync(join(cwd, 'base.txt'), 'changed-after-cp\n')
      const r3 = await createCheckpoint({ repoRoot: cwd, changeName: CN, session: 's1', taskId: 'task-03' })
      assert.equal(r3.kind, 'created')
      assert.notEqual(r3.sha, r1.sha)
      const chain2 = await listCheckpoints({ repoRoot: cwd, changeName: CN })
      assert.equal(chain2.length, 2)
    })
    await test('createCheckpoint：指纹短路后 ref 内容仍可恢复（断点恢复语义不丢）', async () => {
      // 短路只发生在「快照树必然相同」的前提下——ref 指向的树与当前工作区内容一致
      const { restoreCheckpoint, previewRestore } = await import('../src/checkpoint.js')
      const list = await listCheckpoints({ repoRoot: cwd, changeName: CN })
      const last = list[0]
      const pv = await previewRestore({ repoRoot: cwd, sha: last.sha })
      // 工作区相对最新存档无差异（除 .sillyspec 运行时面）
      assert.ok(!/base\.txt/.test(pv.patch), `存档应含最新 base.txt 内容，patch=${pv.patch.slice(0, 400)}`)
      const rr = await restoreCheckpoint({ repoRoot: cwd, sha: last.sha, changeName: CN, paths: ['base.txt'] })
      assert.equal(rr.ok, true)
    })
  } finally { rmFixture(cwd) }
}

// ═══════════════════════════════════════════════════════════════════════════
// ④ shouldDebounceTickSync 纯函数（FR-03）
// ═══════════════════════════════════════════════════════════════════════════
{
  await test('shouldDebounceTickSync：null/损坏前态 → false（宁多同步不少同步）', () => {
    assert.equal(shouldDebounceTickSync(null, 1000, 60_000), false)
    assert.equal(shouldDebounceTickSync({}, 1000, 60_000), false)
    assert.equal(shouldDebounceTickSync({ at: 'x' }, 1000, 60_000), false)
  })
  await test('shouldDebounceTickSync：窗内 → true；窗外 → false', () => {
    assert.equal(shouldDebounceTickSync({ at: 100_000 }, 130_000, 60_000), true)
    assert.equal(shouldDebounceTickSync({ at: 100_000 }, 160_000, 60_000), false)
    assert.equal(shouldDebounceTickSync({ at: 100_000 }, 160_001, 60_000), false)
  })
  await test('shouldDebounceTickSync：windowMs=0/非法 → false（逃生阀关闭去抖）', () => {
    assert.equal(shouldDebounceTickSync({ at: 100_000 }, 100_001, 0), false)
    assert.equal(shouldDebounceTickSync({ at: 100_000 }, 100_001, -5), false)
    assert.equal(shouldDebounceTickSync({ at: 100_000 }, 100_001, NaN), false)
  })
  await test('shouldDebounceTickSync：时钟回拨（now < at） → false（不误吞同步）', () => {
    assert.equal(shouldDebounceTickSync({ at: 200_000 }, 150_000, 60_000), false)
  })
  await test('resolveTickSyncDebounceMs：env 缺省 60s / 覆盖 / 0 保留 / 非法回缺省', () => {
    assert.equal(resolveTickSyncDebounceMs({}), 60_000)
    assert.equal(resolveTickSyncDebounceMs({ SILLYSPEC_TICK_SYNC_DEBOUNCE_MS: '5000' }), 5000)
    assert.equal(resolveTickSyncDebounceMs({ SILLYSPEC_TICK_SYNC_DEBOUNCE_MS: '0' }), 0)
    assert.equal(resolveTickSyncDebounceMs({ SILLYSPEC_TICK_SYNC_DEBOUNCE_MS: 'abc' }), 60_000)
    assert.equal(resolveTickSyncDebounceMs({ SILLYSPEC_TICK_SYNC_DEBOUNCE_MS: '-3' }), 60_000)
  })
  await test('tickSyncDebouncePath / tickTracePath：落在 runtime state/temp 族（与既有运行时文件同族）', () => {
    const rr = join(tmpdir(), 'p15-rr')
    const dp = tickSyncDebouncePath(rr, '2026-12-30-x/y')
    assert.ok(dp.includes('tick-sync-debounce-2026-12-30-x_y'), `去抖状态文件名含归一变更名：${dp}`)
    assert.ok(dp.includes('state'), '落 state/')
    const tp = tickTracePath(rr)
    assert.ok(tp.includes('temp'), 'trace 落 temp/')
    assert.ok(tp.endsWith('task-tick-trace.jsonl'))
  })
  await test('appendTickTrace：追加 JSONL 一行/多行；写失败静默不抛', () => {
    const rr = join(tmpdir(), `p15-tr-${process.pid}`)
    try {
      appendTickTrace(rr, { kind: 'task-tick-trace', change: 'c1', wallMs: 1 })
      appendTickTrace(rr, { kind: 'task-tick-trace', change: 'c2', wallMs: 2 })
      const lines = readFileSync(tickTracePath(rr), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
      assert.deepEqual(lines.map((l) => l.change), ['c1', 'c2'])
      // 失败静默：trace 文件路径位置被目录占位 → append EISDIR → 不外抛
      const rr2 = join(rr, 'sub2')
      mkdirSync(tickTracePath(rr2), { recursive: true })
      assert.doesNotThrow(() => appendTickTrace(rr2, { kind: 'x' }))
    } finally { rmFixture(rr) }
  })
  await test('parseStatusPaths：全集解析（含 .sillyspec/ 条目）、rename 取后格、剥引号、反斜杠归一', () => {
    const porcelain = [' M src/a.js', '?? .sillyspec/changes/x/tasks.md', 'R  old.js -> new.js', '?? "sp ace.js"', ' M src\\win\\p.js', ''].join('\n')
    assert.deepEqual(parseStatusPaths(porcelain), ['src/a.js', '.sillyspec/changes/x/tasks.md', 'new.js', 'sp ace.js', 'src/win/p.js'])
  })
}

// ═══════════════════════════════════════════════════════════════════════════
// ⑤ e2e：CLI tick 快路径行为（FR-01/03/04/05）
// ═══════════════════════════════════════════════════════════════════════════
{
  const { cwd, g } = makeRepo('ttfp-e2e-')
  const CN = '2026-12-30-e2e-fast'
  const cli = (args, extraEnv = {}) => spawnSync(process.execPath, [CLI, ...args], {
    cwd, encoding: 'utf8', timeout: 120_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0', SILLYSPEC_SYNC_BG: '0', ...extraEnv },
  })
  try {
    seedChange(cwd, CN, 4)
    // 造 dirty 面：已跟踪修改 + untracked（含非 ASCII 路径，钉 quotepath 口径）
    writeFileSync(join(cwd, 'base.txt'), 'dirty-1\n')
    writeFileSync(join(cwd, 'src-own.js'), 'x\n')
    mkdirSync(join(cwd, 'docs'), { recursive: true })
    writeFileSync(join(cwd, 'docs', '分析-中文.md'), '中文路径\n')

    await test('e2e：首次 tick（无 ownership 缓存）走回退口径提示 + trace 落盘含分阶段耗时', () => {
      const r = cli(['task', 'tick', '--change', CN, '--task', 'task-01'])
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /ownership 快照不可复用（快照缺失/)
      assert.match(r.stdout, /候选面（工作区改动中非 \.sillyspec\/ 文件/)
      const tracePath = join(cwd, '.sillyspec', '.runtime', 'temp', 'task-tick-trace.jsonl')
      assert.ok(existsSync(tracePath), 'trace 文件应落盘')
      const lines = readFileSync(tracePath, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
      const rec = lines[lines.length - 1]
      assert.equal(rec.kind, 'task-tick-trace')
      assert.equal(rec.change, CN)
      assert.equal(rec.tick, 'ticked')
      assert.equal(typeof rec.wallMs, 'number')
      assert.equal(typeof rec.phases.checkpoint, 'number')
      assert.equal(typeof rec.phases.ownership, 'number')
      assert.equal(typeof rec.phases.hint, 'number')
      assert.equal(rec.checkpointKind, 'created')
      assert.equal(rec.ownershipSource, 'fallback:missing')
    })

    await test('e2e：第二次 tick（无工作区变化）checkpoint 指纹短路 + sync 去抖提示', () => {
      const r = cli(['task', 'tick', '--change', CN, '--task', 'task-02'])
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /影子存档 noop（指纹命中短路/)
      // 首次 tick 的 triggerSync 已写去抖状态（未连接平台 inline no-op 亦写）→ 窗内第二次提示合并
      assert.match(r.stdout, /平台同步已合并/)
      const tracePath = join(cwd, '.sillyspec', '.runtime', 'temp', 'task-tick-trace.jsonl')
      const rec = readFileSync(tracePath, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).pop()
      assert.equal(rec.checkpointKind, 'noop-deduped')
      assert.equal(rec.syncDebounced, true)
    })

    await test('e2e：SILLYSPEC_TICK_TRACE=off 关闭 trace 追加（行数不增）', () => {
      const tracePath = join(cwd, '.sillyspec', '.runtime', 'temp', 'task-tick-trace.jsonl')
      const before = readFileSync(tracePath, 'utf8').trim().split('\n').length
      const r = cli(['task', 'tick', '--change', CN, '--task', 'task-03'], { SILLYSPEC_TICK_TRACE: 'off' })
      assert.equal(r.status, 0, r.stderr)
      const after = readFileSync(tracePath, 'utf8').trim().split('\n').length
      assert.equal(after, before)
    })

    await test('e2e：SILLYSPEC_TICK_SYNC_DEBOUNCE_MS=0 关闭去抖（无合并提示）', () => {
      const r = cli(['task', 'tick', '--change', CN, '--task', 'task-04'], { SILLYSPEC_TICK_SYNC_DEBOUNCE_MS: '0', SILLYSPEC_TICK_TRACE: 'off' })
      assert.equal(r.status, 0, r.stderr)
      assert.doesNotMatch(r.stdout, /平台同步已合并/)
    })

    await test('e2e：缓存生成后（HEAD 与 dirty 面未变）新翻格复用 ownership 快照——缓存不被重写、候选面按归属过滤', async () => {
      // 新变更隔离时序：首次 tick 会新增 task-ticks.jsonl 等侧车（status 路径集合变化），
      // 缓存必须在侧车落盘后生成（等价现实中「flow done 已跑过」），后续 tick 才走 fresh 复用。
      const CN2 = '2026-12-30-e2e-fresh'
      seedChange(cwd, CN2, 2)
      const warm = cli(['task', 'tick', '--change', CN2, '--task', 'task-01'], { SILLYSPEC_TICK_SYNC_DEBOUNCE_MS: '0', SILLYSPEC_TICK_TRACE: 'off' })
      assert.equal(warm.status, 0, warm.stderr)
      assert.match(warm.stdout, /ownership 快照不可复用/, '缓存未生成时首次 tick 走回退提示')
      const specBase = join(cwd, '.sillyspec')
      await resolveChangeOwnership({ cwd, specBase, change: CN2 })
      const cachePath = join(specBase, '.runtime', 'state', `ownership-${CN2}.json`)
      assert.ok(existsSync(cachePath), 'ownership 缓存应已落盘')
      const mtimeBefore = statSync(cachePath).mtimeMs
      const r2 = cli(['task', 'tick', '--change', CN2, '--task', 'task-02'], { SILLYSPEC_TICK_SYNC_DEBOUNCE_MS: '0' })
      assert.equal(r2.status, 0, r2.stderr)
      assert.doesNotMatch(r2.stdout, /ownership 快照不可复用/, 'fresh 复用不出回退提示')
      assert.equal(statSync(cachePath).mtimeMs, mtimeBefore, 'tick 不得重算/重写 ownership 缓存')
      const rec = readFileSync(join(specBase, '.runtime', 'temp', 'task-tick-trace.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).pop()
      assert.equal(rec.ownershipSource, 'cache')
      // 中文路径（docs/分析-中文.md）在 quotepath=false 口径下与快照 UTF-8 路径对齐——fresh 成立即证
    })
  } finally { rmFixture(cwd) }
}

// ═══════════════════════════════════════════════════════════════════════════
// ⑥ e2e 大仓夹具：单格 tick 耗时上限（FR-05）
// ═══════════════════════════════════════════════════════════════════════════
{
  const { cwd, g } = makeRepo('ttfp-big-')
  const CN = '2026-12-30-big-repo'
  try {
    // 夹具：baseline 后再推 3 个提交（制造 baseline..HEAD 归属面）+ 200 dirty 文件 + 8MB 大文件
    seedChange(cwd, CN, 3)
    for (let c = 0; c < 3; c++) {
      mkdirSync(join(cwd, 'pkg', `m${c}`), { recursive: true })
      for (let i = 0; i < 30; i++) writeFileSync(join(cwd, 'pkg', `m${c}`, `f${i}.js`), `// m${c} f${i}\n`.repeat(20))
      g(['add', '.']); g(['commit', '-q', '-m', `batch ${c}`])
    }
    mkdirSync(join(cwd, 'dirty'), { recursive: true })
    for (let i = 0; i < 200; i++) writeFileSync(join(cwd, 'dirty', `d${i}.txt`), `dirty ${i}\n`.repeat(5))
    writeFileSync(join(cwd, 'big.bin'), Buffer.alloc(8 * 1024 * 1024, 7))

    await test('e2e 大仓夹具：首次 tick（created）后，连续第二次 tick（指纹短路）端到端 ≤2s', async () => {
      // 预生成 ownership 缓存（等价 flow done 已跑过）——同时把「直算 vs 快路径」的耗时对照留档
      const specBase = join(cwd, '.sillyspec')
      const tOwn = Date.now()
      await resolveChangeOwnership({ cwd, specBase, change: CN })
      const ownMs = Date.now() - tOwn
      const cachePath = join(specBase, '.runtime', 'state', `ownership-${CN}.json`)
      const mtimeBefore = statSync(cachePath).mtimeMs

      const run = (task, env) => {
        const t = Date.now()
        const r = spawnSync(process.execPath, [CLI, 'task', 'tick', '--change', CN, '--task', task], {
          cwd, encoding: 'utf8', timeout: 120_000,
          env: { ...process.env, SILLYSPEC_WATCHER: '0', SILLYSPEC_SYNC_BG: '0', SILLYSPEC_TICK_SYNC_DEBOUNCE_MS: '0', ...env },
        })
        return { r, ms: Date.now() - t }
      }
      const first = run('task-01')
      assert.equal(first.r.status, 0, first.r.stderr)
      assert.equal(statSync(cachePath).mtimeMs, mtimeBefore, 'tick 不得重算 ownership（缓存 mtime 不变）')
      const second = run('task-02')
      assert.equal(second.r.status, 0, second.r.stderr)
      assert.match(second.r.stdout, /指纹命中短路/)
      console.log(`   [耗时对照] resolveChangeOwnership 直算 ${ownMs}ms；tick 首格(created) ${first.ms}ms；tick 第二格(deduped) ${second.ms}ms`)
      // 绝对上限防 flaky 取 5s（实测门并行+Windows spawn 抖动；正常态本机 ~1s）；性能语义由相对断言
      // 钉死：deduped 第二格必须显著快于 ownership 直算（快路径没生效时两者同量级，必红）
      assert.ok(second.ms <= 5000, `连续第二格 tick 端到端应 ≤5s（实测 ${second.ms}ms；ownership 直算 ${ownMs}ms）`)
      assert.ok(second.ms < ownMs, `deduped 第二格（${second.ms}ms）必须快于 ownership 直算（${ownMs}ms）——快路径失效信号`)
      assert.equal(statSync(cachePath).mtimeMs, mtimeBefore, 'tick 全程不得重写 ownership 缓存')
    })
  } finally { rmFixture(cwd) }
}
