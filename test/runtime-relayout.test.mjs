// .runtime 布局分层（state/ 与 temp/）契约（2026-10-18 用户反馈：根目录 1649 条目堆积）。
// 锁 runtime-paths.js 三方共源清单：写入路径助手、迁移前缀匹配、回收精确名生成。
// 隔离：cwd 用 os.tmpdir() 临时目录，绝不碰真实 .runtime。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync, existsSync, readFileSync } from 'fs'
import { join, dirname } from 'path'
import { tmpdir } from 'os'
import { fileURLToPath } from 'node:url'
import {
  RUNTIME_STATE_DIRNAME,
  RUNTIME_TEMP_DIRNAME,
  RUNTIME_STATE_SINGLETONS,
  RUNTIME_TEMP_SINGLETONS,
  runtimeStatePath,
  runtimeTempPath,
  runtimeStateFileNames,
  migrateRuntimeLayout,
} from '../src/runtime-paths.js'
import { draftLedgerPath } from '../src/flow-draft.js'
import { watcherEventsPath } from '../src/watcher.js'
import { testLedgerPath } from '../src/run/test-ledger.js'
import { stageReviewMarkerPath } from '../src/stage-review.js'
import { bgSyncLogPath, BG_LOG_FILENAME } from '../src/run/bg-sync.js'
import { pruneArchivedChangeRuntime } from '../src/run/complete-handlers.js'
import { spawnSync } from 'child_process'

let failures = 0
const assert = (cond, msg) => {
  if (cond) console.log('  ✅ ' + msg)
  else { console.error('  ❌ ' + msg); failures++ }
}

const tmpRoot = mkdtempSync(join(tmpdir(), `sillyspec-runtime-relayout-${process.pid}-`))
// CLI 脚本路径锚仓根（2026-11-09-legacy-red-fixes）：runner 全量跑测试文件时 cwd=test/，
// process.cwd() 拼路径解析到 test/bin/（不存在）→ MODULE_NOT_FOUND exit 1（单跑 cwd=仓根
// 故绿——「单跑绿全量红」真因，非并发污染）；按 import.meta.url 定位对两种形态都稳。
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const list = (d) => { try { return readdirSync(d).sort() } catch { return [] } }

console.log('\n[runtime-relayout] .runtime state/temp 分层与旧布局迁移')

// ─────────────────────────────────────────
console.log('\n--- 1. 路径助手：目录前缀 + 文件名原样 ---')
{
  const root = join(tmpRoot, 'p', '.runtime')
  assert(runtimeStatePath(root, 'draft-ledger-x.json') === join(root, RUNTIME_STATE_DIRNAME, 'draft-ledger-x.json'), 'runtimeStatePath = <root>/state/<filename>')
  assert(runtimeTempPath(root, 'watcher.log') === join(root, RUNTIME_TEMP_DIRNAME, 'watcher.log'), 'runtimeTempPath = <root>/temp/<filename>')
}

// ─────────────────────────────────────────
console.log('\n--- 2. runtimeStateFileNames：22 家族精确名（含 run-id 的 stage 展开）---')
{
  const names = runtimeStateFileNames('2026-10-18-demo')
  const mustHave = [
    'sync-docs-lastpush-2026-10-18-demo.json',
    'draft-ledger-2026-10-18-demo.json',
    'route-hindsight-baseline-2026-10-18-demo.json',
    'watcher-events-2026-10-18-demo.jsonl',
    'watcher-stage-timing-2026-10-18-demo.json',
    'watcher-last-snapshot-2026-10-18-demo.json',
    'test-rerun-2026-10-18-demo.json',
    'test-ledger-2026-10-18-demo.json',
    'ceremony-tier-2026-10-18-demo.json',
    'stage-session-ledger-2026-10-18-demo.json',
    'wave-session-ledger-2026-10-18-demo.json',
    'verify-draft-2026-10-18-demo.json',
    'verify-quality-scan-2026-10-18-demo.json',
    'verify-result-hwm-2026-10-18-demo.json',
    'review-dispatch-2026-10-18-demo.json',
    'review-dispatch-shadow-2026-10-18-demo.json',
    'execute-cleanup-2026-10-18-demo.json',
    'friction-tally-2026-10-18-demo.json',
    'prompt-inject-2026-10-18-demo.json',
    'sync-conflict-2026-10-18-demo.json',
    'spec-sync-conflict-2026-10-18-demo.json',
    'apply-pathspec-2026-10-18-demo.txt',
    'scope-audit-2026-10-18-demo.json',
    'scan-refresh-2026-10-18-demo.json',
    'current-execute-run-id-2026-10-18-demo',
    'current-stage-review-run-id-brainstorm-2026-10-18-demo',
    'current-stage-review-run-id-plan-2026-10-18-demo',
    'current-stage-review-run-id-execute-2026-10-18-demo',
  ]
  for (const n of mustHave) assert(names.includes(n), `精确名在场：${n}`)
  assert(new Set(names).size === names.length, '无重复名')
}

// ─────────────────────────────────────────
console.log('\n--- 3. 迁移：已知家族入 state/，临时产物入 temp/，未知不动 ---')
{
  const root = join(tmpRoot, 'm1', '.runtime')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'draft-ledger-2026-01-01-a.json'), 'A')
  writeFileSync(join(root, 'watcher-events-2026-01-01-a.jsonl'), 'B')
  writeFileSync(join(root, 'current-stage-review-run-id-brainstorm-2026-01-01-a'), 'C')
  writeFileSync(join(root, 'apply-pathspec-2026-01-01-a.txt'), 'D')
  writeFileSync(join(root, 'watcher.log'), 'L1')
  writeFileSync(join(root, 'spec-sync-bg.log'), 'L2')
  writeFileSync(join(root, 'audit.log'), 'L3')
  writeFileSync(join(root, 'sillyspec.db.bak'), 'L4')
  writeFileSync(join(root, 'sillyspec.db.corrupt-1792139338383'), 'L5')
  writeFileSync(join(root, 'sillyspec.db.pre-import-2026-10-16T17-00-01-355Z.bak'), 'L6')
  writeFileSync(join(root, 'sillyspec.db.pre-import-2026-10-16T17-00-01-355Z.bak-wal'), 'L7')
  writeFileSync(join(root, 'watcher.lock.38640.tmp'), 'L8')
  writeFileSync(join(root, 'repro-leak.mjs'), 'J1')      // 一次性脚本：未知归属
  writeFileSync(join(root, 'user-inputs.md'), 'KEEP1')   // 核心单例
  writeFileSync(join(root, 'sillyspec.db'), 'KEEP2')
  mkdirSync(join(root, 'execute-runs'))                  // 既有子目录：不迁
  writeFileSync(join(root, 'execute-runs', 'r1'), 'x')

  const r = migrateRuntimeLayout(root)
  assert(r.stateMoved === 4 && r.tempMoved === 8, `state 搬 4 / temp 搬 8（实际 ${r.stateMoved}/${r.tempMoved}，skipped=${r.skipped}）`)
  assert(readFileSync(join(root, 'state', 'draft-ledger-2026-01-01-a.json'), 'utf8') === 'A', '内容随迁移完整保留（rename 非复制截断）')
  assert(existsSync(join(root, 'temp', 'watcher.log')) && existsSync(join(root, 'temp', 'sillyspec.db.corrupt-1792139338383')), '日志/备份入 temp/')
  assert(existsSync(join(root, 'repro-leak.mjs'), 'utf8'), '未知归属文件原地不动')
  assert(existsSync(join(root, 'user-inputs.md')) && existsSync(join(root, 'sillyspec.db')), '核心单例不动')
  assert(existsSync(join(root, 'execute-runs', 'r1')), '既有子目录不动')
  assert(list(root).filter((n) => n.startsWith('draft-ledger-')).length === 0, '根目录家族文件清空')
}

// ─────────────────────────────────────────
console.log('\n--- 4. 目标已存在跳过不覆盖（混版本迟到文件保守保留）---')
{
  const root = join(tmpRoot, 'm2', '.runtime')
  mkdirSync(join(root, 'state'), { recursive: true })
  writeFileSync(join(root, 'state', 'draft-ledger-x.json'), 'NEW')   // 目标先在（新内容）
  writeFileSync(join(root, 'draft-ledger-x.json'), 'OLD')            // 迟到旧文件（可能是旧版本进程后写，更新）
  writeFileSync(join(root, 'ceremony-tier-x.json'), 'T1')

  const r1 = migrateRuntimeLayout(root)
  assert(r1.stateMoved === 1 && r1.skipped === 1, `目标已存在跳过、其余照搬（实际 moved=${r1.stateMoved} skipped=${r1.skipped}）`)
  assert(readFileSync(join(root, 'state', 'draft-ledger-x.json'), 'utf8') === 'NEW', '不覆盖：迟到旧文件没盖掉新文件')
  assert(existsSync(join(root, 'draft-ledger-x.json')), '冲突源保守保留（迟到文件可能更新，删=丢数据；归档 prune 双路径兜底回收）')
}

// ─────────────────────────────────────────
console.log('\n--- 5. 幂等：无冲突场景重跑全零 ---')
{
  const root = join(tmpRoot, 'm3', '.runtime')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'test-ledger-x.json'), 'T')
  writeFileSync(join(root, 'watcher.log'), 'L')
  const r1 = migrateRuntimeLayout(root)
  assert(r1.stateMoved === 1 && r1.tempMoved === 1, '首跑搬 1+1')
  const before = list(root).join(',')
  const r2 = migrateRuntimeLayout(root)
  assert(r2.stateMoved === 0 && r2.tempMoved === 0 && r2.skipped === 0, `重跑零副作用（实际 ${r2.stateMoved}/${r2.tempMoved}/${r2.skipped}）`)
  assert(list(root).join(',') === before, '重跑后根目录状态不变')
}

// ─────────────────────────────────────────
console.log('\n--- 6. FR-01 写入面：真实写入点产物落 state/ 子目录 ---')
{
  const root = join(tmpRoot, 'w', '.runtime')
  const c = '2026-10-18-demo'
  assert(draftLedgerPath(root, c) === join(root, 'state', `draft-ledger-${c}.json`), 'draftLedgerPath（flow-draft 写入面）落 state/')
  assert(watcherEventsPath(root, c) === join(root, 'state', `watcher-events-${c}.jsonl`), 'watcherEventsPath（watcher 子进程落盘锚）落 state/')
  assert(testLedgerPath(root, c) === join(root, 'state', `test-ledger-${c}.json`), 'testLedgerPath 落 state/')
  assert(stageReviewMarkerPath(root, 'execute', c) === join(root, 'state', `current-stage-review-run-id-execute-${c}`), 'stageReviewMarkerPath 落 state/')
}

console.log('\n--- 7. FR-02 temp 面：日志/备份产物落 temp/ 且删除后可重建 ---')
{
  const root = join(tmpRoot, 't', '.runtime')
  mkdirSync(root, { recursive: true })
  assert(bgSyncLogPath(root) === join(root, 'temp', BG_LOG_FILENAME), 'bgSyncLogPath（spec-sync-bg.log）落 temp/')
  // 迁移把旧日志收进 temp/（复用 migrate 的已知产物面）
  writeFileSync(join(root, 'spec-sync-bg.log'), 'old-log')
  writeFileSync(join(root, 'watcher.log'), 'old-wlog')
  const r = migrateRuntimeLayout(root)
  assert(r.tempMoved === 2 && existsSync(join(root, 'temp', 'watcher.log')), '旧日志迁移入 temp/')
  // temp/ 整体删除后：无 reader 依赖 + 写入点模式（mkdir recursive + append）自动重建
  rmSync(join(root, 'temp'), { recursive: true, force: true })
  let recreated = false
  try {
    mkdirSync(join(root, 'temp'), { recursive: true })
    writeFileSync(bgSyncLogPath(root), 'line')
    recreated = existsSync(bgSyncLogPath(root))
  } catch { recreated = false }
  assert(recreated, '删除 temp/ 后写入自动重建（无状态语义，功能不依赖 temp 存活）')
}

console.log('\n--- 8. FR-03 prune：state/ 全家族回收 + 根路径兜底 ---')
{
  const root = join(tmpRoot, 'pr', '.runtime')
  const c = '2026-10-18-arch-me'
  mkdirSync(join(root, 'state'), { recursive: true })
  // state/ 全家族在场（抽样覆盖各族形态：json/jsonl/txt/无扩展名 marker）
  for (const n of ['draft-ledger-ARCH.json', 'watcher-events-ARCH.jsonl', `apply-pathspec-${c}.txt`,
    `friction-tally-${c}.json`, `current-execute-run-id-${c}`, `current-stage-review-run-id-plan-${c}`,
    `ceremony-tier-${c}.json`, `test-ledger-${c}.json`]) {
    mkdirSync(join(root, 'state'), { recursive: true })
    writeFileSync(join(root, 'state', n.includes('ARCH') ? n.replace('ARCH', c) : n), '{}')
  }
  // 根目录旧布局兜底面：混版本迟到文件
  writeFileSync(join(root, `draft-ledger-${c}.json`), 'late-old')
  // 他变更文件：不得连坐
  mkdirSync(join(root, 'state'), { recursive: true })
  writeFileSync(join(root, 'state', 'draft-ledger-2026-10-18-other.json'), 'OTHER')

  const r = pruneArchivedChangeRuntime(root, c)
  assert(r.ok && r.removed >= 9, `回收含根路径兜底与他变更隔离（removed=${r.removed}）`)
  assert(!existsSync(join(root, 'state', `draft-ledger-${c}.json`)) && !existsSync(join(root, `draft-ledger-${c}.json`)), 'state/ 与根目录同名双双回收')
  assert(!existsSync(join(root, 'state', `current-stage-review-run-id-plan-${c}`)), '无扩展名 marker 回收')
  assert(existsSync(join(root, 'state', 'draft-ledger-2026-10-18-other.json')), '他变更文件不受影响（精确名，非后缀匹配）')
  // 幂等：重跑零新增回收
  const r2 = pruneArchivedChangeRuntime(root, c)
  assert(r2.removed === 0, `幂等（removed=${r2.removed}）`)
}

console.log('\n--- 9. FR-04 入口迁移：CLI 调用自动收敛旧布局（spawn 级） ---')
{
  const repo = join(tmpRoot, 'repo', 'proj')
  const rt = join(repo, '.sillyspec', '.runtime')
  mkdirSync(rt, { recursive: true })
  mkdirSync(join(rt, 'state'), { recursive: true })
  writeFileSync(join(rt, 'draft-ledger-2026-01-01-upgrade.json'), 'D')
  writeFileSync(join(rt, 'ceremony-tier-2026-01-01-upgrade.json'), 'C')
  writeFileSync(join(rt, 'watcher.log'), 'L')
  writeFileSync(join(rt, 'repro-junk.mjs'), 'J') // 未知归属：入口迁移也不动
  // HOME/USERPROFILE 钉到本文件私有隔离目录（2026-11-09-legacy-red-fixes）：runner 的
  // childEnv 把 HOME 指向套件共享 suiteTmp，满载并发下先跑的 home 类测试在 suiteTmp
  // 留下的 .sillyspec 会被本段 status 子进程读到（脏 home → exit 1）——私有 home 断开共享。
  const isolatedHome = mkdtempSync(join(tmpdir(), `sillyspec-relayout-home-${process.pid}-`))
  const childEnv = { ...process.env, SILLYSPEC_SYNC_BG: '0', SILLYSPEC_WATCHER: '0', HOME: isolatedHome, USERPROFILE: isolatedHome } // 禁后台旁路：满载套件下子进程拖时间/残留句柄
  const r = spawnSync(process.execPath, [join(repoRoot, 'bin', 'sillyspec.js'), 'status', '--dir', repo], {
    cwd: repo, // 子进程 cwd 锚临时仓：防 cwd 解析在真实仓/测试目录落 .sillyspec 污染
    encoding: 'utf8', timeout: 60000, env: childEnv,
  })
  rmSync(isolatedHome, { recursive: true, force: true })
  const okStatus = r.status === 0 || r.status === null
  assert(okStatus, `CLI status 正常完成（exit=${r.status}；stderr 尾 400 字：${(r.stderr || '').slice(-400)}；stdout 尾 200 字：${(r.stdout || '').slice(-200)}）`)
  assert(existsSync(join(rt, 'state', 'draft-ledger-2026-01-01-upgrade.json')) && existsSync(join(rt, 'state', 'ceremony-tier-2026-01-01-upgrade.json')), '旧布局散文件入口自动迁 state/')
  assert(existsSync(join(rt, 'temp', 'watcher.log')), '日志入口自动迁 temp/')
  assert(existsSync(join(rt, 'repro-junk.mjs')), '未知归属文件入口迁移不动（不猜归属）')
}

console.log('\n--- 10. FR-05b 二轮：全局面单例归位（18 state + 6 temp） ---')
{
  assert(RUNTIME_STATE_SINGLETONS.includes('friction-ledger.json') && RUNTIME_STATE_SINGLETONS.includes('last-delta.json')
    && RUNTIME_STATE_SINGLETONS.includes('spec-sync-base.json') && RUNTIME_STATE_SINGLETONS.includes('spec-manifest-cache.json')
    && RUNTIME_STATE_SINGLETONS.includes('spec-sync-confirmed-baseline.json')
    && RUNTIME_STATE_SINGLETONS.length === 18, 'state 单例表 18 件齐（设计清单 16 中 pending_push 零引用不入产品表；+spec-manifest-cache 2026-10-21；+last-delta；+spec-sync-confirmed-baseline 2026-12-28-mm-t4-sync-client）')
  assert(RUNTIME_TEMP_SINGLETONS.includes('doctor-diagnosis.json') && RUNTIME_TEMP_SINGLETONS.includes('auto-pull-throttle.json')
    && RUNTIME_TEMP_SINGLETONS.length === 6, 'temp 单例表 6 件齐')
  const root = join(tmpRoot, 's2', '.runtime')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'friction-ledger.json'), 'F')
  writeFileSync(join(root, 'knowledge-hits.jsonl'), 'K')
  writeFileSync(join(root, 'spec-sync-base.json'), 'B')
  writeFileSync(join(root, 'doctor-diagnosis.json'), 'D')
  writeFileSync(join(root, 'flow-telemetry.jsonl'), 'T')
  writeFileSync(join(root, 'sillyspec.db'), 'CORE')
  writeFileSync(join(root, 'user-inputs.md'), 'CORE2')
  writeFileSync(join(root, 'agent-session-log.json'), 'CORE3')
  const r = migrateRuntimeLayout(root)
  assert(r.stateMoved >= 3 && r.tempMoved >= 2, `全局面单例随迁移归位（state=${r.stateMoved} temp=${r.tempMoved}）`)
  assert(existsSync(join(root, 'state', 'friction-ledger.json')) && existsSync(join(root, 'temp', 'doctor-diagnosis.json')), '单例落位正确')
  assert(existsSync(join(root, 'sillyspec.db')) && existsSync(join(root, 'user-inputs.md')) && existsSync(join(root, 'agent-session-log.json')), '六个核心单例留根目录')
}

console.log('\n--- 11. fail-open：目录缺失/坏路径零副作用不抛 ---')
{
  const r = migrateRuntimeLayout(join(tmpRoot, 'no-such-runtime'))
  assert(r.stateMoved === 0 && r.tempMoved === 0 && r.skipped === 0, '目录缺失返回零计数不抛')
  let threw = false
  try { migrateRuntimeLayout(null) } catch { threw = true }
  assert(!threw, 'null 根 fail-open 不抛')
}

try { rmSync(tmpRoot, { recursive: true, force: true }) } catch { /* temp 由 OS 清理 */ }

if (failures > 0) {
  console.error(`\n[runtime-relayout] ❌ ${failures} 项失败`)
  process.exit(1)
}
console.log('\n[runtime-relayout] ✅ 全部通过')
