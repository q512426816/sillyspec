import { readdirSync, existsSync, rmSync, readFileSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { homedir, tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { readFailureList, filterToFailedFace, persistFailureList } from './runner-failure-face.mjs'
import { formatFileReport, loadSmokeList, selectSmokeFace, validateModeFlags, validateSmokeList, validateSmokeFace, resolveFailureListPath } from './runner-modes.mjs'

const execFileP = promisify(execFile)

const testDir = dirname(fileURLToPath(import.meta.url))

// 套件级 TEMP 隔离：不少测试用 join(tmpdir(), 固定名) + 预清理 rmSync 建 fixture，
// 两个 npm test 并发时（agent 与人各跑一次是 dogfood 常态）同路径互踩——
// EPERM/ENOENT/git init 失败级联（2026-08-08 曾全量 102 文件污染，2026-08-21 双套件压测复现 5 处）。
// 子进程 TEMP/TMP/TMPDIR 统一指向套件唯一目录后固定路径天然分家，无需逐个改测试；
// os.tmpdir() 读 TMPDIR（POSIX）/ TEMP、TMP（Windows），三个都覆写。
// HOME/USERPROFILE 一并隔离（2026-08-21 审查 BUG-12③）：mid-run 窗口内 ~/.sillyspec-platform.json
// 指针仍可能写进真实 HOME（套件首尾清理护不住并发双套件的中间窗口）。os.homedir() 在
// Windows 读 USERPROFILE、POSIX 读 HOME，两个都覆写；git 子进程因此读不到全局 .gitconfig，
// 预置最小 .gitconfig（user 身份 + init.defaultBranch=main）保住 git fixture 的 commit/init。
const suiteTmp = mkdtempSync(join(tmpdir(), 'sillyspec-suite-'))
mkdirSync(join(suiteTmp, 'home'), { recursive: true })
writeFileSync(join(suiteTmp, 'home', '.gitconfig'), '[user]\n\tname = sillyspec-test\n\temail = sillyspec-test@localhost\n[init]\n\tdefaultBranch = main\n')
// HOME= suiteTmp 本身（2026-09-09 满载假红根治）：此前 HOME=suiteTmp/home 与 fixture（TEMP=
// suiteTmp 下兄弟目录）构成「起点不在 home 子树」——resolveSpecDir/config-cat 的 home 守卫
// （originBelowHome）不激活，向上遍历越过 suiteTmp 撞真实 home 的 ~/.sillyspec，12 个测试
// 满载假红 + ~/.sillyspec 下 changes/quicklog 污染积累。HOME=suiteTmp 后所有 fixture 恒在
// fake home 子树内，守卫全激活（passedHome 拦掉 suiteTmp 之上一切层，含真实 home）。
// .gitconfig 仍放 suiteTmp/home 子目录：git 找 XDG(.$XDG_CONFIG_HOME/git/config)→~/.gitconfig，
// HOME=suiteTmp 时 git 只看 suiteTmp/.gitconfig——为保「home 子目录预置」形态不动，同时在
// suiteTmp 根也放一份（两层都有，git 找到根级即用）。
writeFileSync(join(suiteTmp, '.gitconfig'), '[user]\n\tname = sillyspec-test\n\temail = sillyspec-test@localhost\n[init]\n\tdefaultBranch = main\n')
const childEnv = {
  ...process.env,
  TEMP: suiteTmp,
  TMP: suiteTmp,
  TMPDIR: suiteTmp,
  HOME: suiteTmp,
  USERPROFILE: suiteTmp,
  // 套件级 watcher 逃生阀（2026-09-22 实证：全套件漏 41 个孤儿 watcher 每 3s 轮询 git）——
  // 测试内 CLI 子进程无论 env 传递形态如何，凡继承本 runner 环境者一律不拉起观测旁路。
  SILLYSPEC_WATCHER: '0',
}

// 全局指针污染防护：测试可能把 ~/.sillyspec-platform.json 写到 HOME（cwd 纠正到 home 的缝隙），
// 不清理则污染用户真实环境——之后任何项目跑 sillyspec 都被静默引向死 temp 库。
// 套件前后各清一次，兜底所有测试（无论哪个写 home）。
// 平台接管声明（.sillyspec-platform-managed）同源防护：泄漏到 HOME 会让 home 下所有
// 命令 fail-closed（PlatformManagedError）且套件不自愈——与指针一并清理。
const homePointer = join(homedir(), '.sillyspec-platform.json')
const homeManaged = join(homedir(), '.sillyspec-platform-managed')
function cleanHomePointer() {
  for (const [p, kind] of [[homePointer, '指针'], [homeManaged, '接管声明']]) {
    if (!existsSync(p)) continue
    try {
      const before = readFileSync(p, 'utf8')
      rmSync(p, { force: true, maxRetries: 3, retryDelay: 200 })
      console.log(`[teardown] 清理 HOME ${kind}污染：${p}（原内容 ${before.slice(0, 80)}...）`)
    } catch (e) {
      // 清理失败必须留痕：静默吞掉会让 HOME 污染原样留存——正是本函数要防的事故
      console.error(`[teardown] ⚠️ 清理 HOME ${kind}污染失败：${p}（${e && e.message ? e.message : e}）——请手动删除`)
    }
  }
}
cleanHomePointer()

// 递归收集所有 .test.mjs（含子目录如 test/dispatch/），便于按模块组织测试
function collectTestFiles(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      out.push(...collectTestFiles(join(dir, entry.name)))
    } else if (entry.name.endsWith('.test.mjs')) {
      out.push(join(dir, entry.name))
    }
  }
  return out
}
let files = collectTestFiles(testDir).sort()

// ── 模式守卫（2026-12-19-test-silent-smoke）：--smoke 与 --failed 语义互斥（冒烟=按清单
// 预防性快跑，failed=按失败清单修复验证，组合态语义混乱——fail-closed exit 2）──
const SMOKE = process.argv.includes('--smoke')
// --verbose：恢复逐文件全量透传（默认静默的逃生阀——排查通过文件的 stderr 警告时用）
const VERBOSE = process.argv.includes('--verbose')
const modeConflict = validateModeFlags({ smoke: SMOKE, failed: process.argv.includes('--failed') })
if (modeConflict) {
  console.error(`❌ ${modeConflict.error}`)
  process.exit(modeConflict.exitCode)
}

// ── --failed 失败面复跑（2026-10-20-scoped-verify-policy）──
// 上一轮失败清单（默认 .sillyspec/.runtime/test-last-failures.txt，env 可覆写防并行互踩），
// 存在且非空则本轮只跑清单面；清单项不在当前文件集（改名/已删）warn 跳过不静默。
// 定位失败不再需要整体重跑（全量 3.5-5 分钟/轮的重复保险费）。
const failureListPath = resolveFailureListPath({
  smoke: SMOKE,
  failureListPath: process.env.SILLYSPEC_TEST_FAILURE_LIST
    || join(dirname(testDir), '.sillyspec', '.runtime', 'test-last-failures.txt'),
  envOverride: process.env.SILLYSPEC_TEST_SMOKE_FAILURE_LIST || null,
})
const failedFace = process.argv.includes('--failed') ? readFailureList(failureListPath) : null
if (process.argv.includes('--failed')) {
  if (failedFace === null) {
    console.log(`ℹ️ --failed：失败清单缺席或为空（${failureListPath}）——按全量跑`)
  } else {
    const { face, dropped } = filterToFailedFace(files, failedFace, (f) => relative(testDir, f))
    console.log(`🔁 --failed：仅重跑上次失败面（${face.length} 个，来自 ${failureListPath}）`)
    for (const d of dropped) console.log(`  ⚠️ 清单项不在当前测试集（改名/已删，跳过）：${d}`)
    files = face
  }
}

// ── --smoke 冒烟档（2026-12-19-test-silent-smoke）：按清单跑关键路径测试集（秒级中间档，
// 不替代全量门——语义耦合回归只有全量能抓）。清单 test/smoke-set.txt（# 注释，一行一个
// 相对 test/ 的路径），env SILLYSPEC_TEST_SMOKE_LIST 可覆写（并行分家，与失败清单同哲学）。
// 清单缺席/为空 fail-closed exit 2——防误判在跑冒烟实际全量或空跑；失踪项 warn 不静默。──
if (SMOKE) {
  const smokeListPath = process.env.SILLYSPEC_TEST_SMOKE_LIST || join(testDir, 'smoke-set.txt')
  const smokeNames = loadSmokeList(smokeListPath)
  const smokeInvalid = validateSmokeList(smokeNames)
  if (smokeInvalid) {
    console.error(`❌ --smoke：${smokeInvalid.error}（清单路径：${smokeListPath}）`)
    process.exit(smokeInvalid.exitCode)
  }
  const { face, dropped } = selectSmokeFace(files, smokeNames, (f) => relative(testDir, f))
  console.log(`💨 --smoke：冒烟档 ${face.length} 个（清单 ${smokeNames.length} 项，来自 ${smokeListPath}）`)
  for (const d of dropped) console.log(`  ⚠️ 清单项不在当前测试集（改名/已删，跳过）：${d}`)
  // 有效冒烟集合为空（清单非空但项全部失踪）→ fail-closed exit 2（2026-12-19-test-selection-
  // review-fixes FR-02：此前走全量空面早退 exit 0，「0 个文件全绿」是静默空跑假成功）
  const faceInvalid = validateSmokeFace({ face, dropped })
  if (faceInvalid) {
    console.error(`❌ --smoke：${faceInvalid.error}`)
    process.exit(faceInvalid.exitCode)
  }
  files = face
}

if (files.length === 0) {
  console.log('No test files found')
  // 空面早退也自清清单（清单项已全部不在测试集=陈旧名单，留着会让下轮 --failed 继续空转）
  if (process.argv.includes('--failed')) persistFailureList(failureListPath, [])
  process.exit(0)
}

// 并发度：CPU 核数，最少 4，最多 12
const CONCURRENCY = Math.max(4, Math.min(12, (await import('node:os')).cpus().length))

let passed = 0
let failed = 0
const failures = []
const timings = []

// 进度输出锁 —— 并行打印不交错
let printLock = Promise.resolve()
function lockedPrint(fn) {
  const p = printLock.then(() => {
    fn()
    return new Promise(r => setImmediate(r))
  })
  printLock = p
  return p
}

// 重 IO 测试超时白名单（真实 git worktree 场景 Windows 单跑 ~4min，默认 120s 必超时假红；
// 只对声明过的文件放宽，其余保持快速失败语义）
const SLOW_TEST_TIMEOUT_MS = {
  'worktree-has-unapplied-changes.test.mjs': 360_000,
}

async function runOne(fullPath, { env = childEnv } = {}) {
  const file = relative(testDir, fullPath)
  const t0 = performance.now()
  try {
    const { stdout, stderr } = await execFileP(process.execPath, [fullPath], {
      cwd: testDir,
      env,
      timeout: SLOW_TEST_TIMEOUT_MS[file] ?? 120_000,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024
    })
    const ms = Math.round(performance.now() - t0)
    timings.push({ file, ms })
    // 输出折叠（2026-12-19-test-silent-smoke）：通过且非 verbose 仅一行摘要（成功噪音——
    // 平均每用例 7.4 条 PASS 行——是全量透传输出体量的绝大头）；--verbose 恢复现状全透传。
    // 失败分支不折叠（formatFileReport 契约：失败恒 full，现场零损失）。
    const report = formatFileReport({ ok: true, verbose: VERBOSE, file, ms })
    await lockedPrint(() => {
      if (report.mode === 'summary') {
        console.log(report.line)
        return
      }
      console.log(`\nRunning ${file}`)
      if (stdout) process.stdout.write(stdout)
      if (stderr) process.stderr.write(stderr)
      console.log(`  ⏱️ ${ms}ms`)
    })
    passed++
  } catch (err) {
    const ms = Math.round(performance.now() - t0)
    timings.push({ file, ms, failed: true })
    await lockedPrint(() => {
      console.log(`\nRunning ${file}`)
      if (err.stdout) process.stdout.write(err.stdout)
      if (err.stderr) process.stderr.write(err.stderr)
      console.log(`  ❌ ${file} exited with code ${err.code || err.status || 1} (${ms}ms)`)
    })
    failed++
    failures.push(file)
  }
}

// 并发池：一次跑 CONCURRENCY 个，完成一个补一个
async function runAll() {
  const queue = [...files]
  const running = new Set()

  async function worker() {
    while (queue.length > 0) {
      const file = queue.shift()
      const p = runOne(file)
      running.add(p)
      p.finally(() => running.delete(p))
      await p
    }
  }

  // 启动 CONCURRENCY 个 worker
  const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, () => worker())
  await Promise.all(workers)

  // 兜底：等待所有仍在跑的完成（理论上 worker 返回时已全部完成）
  if (running.size > 0) await Promise.all(Array.from(running))
}

const totalT0 = performance.now()
await runAll()

// ── 并发 flaky 复核：失败文件串行重跑一轮再定性（2026-09-09，轮次经济学 §7-1）──
// 本机并发 12 下有一组子进程/git/tmpdir 竞态敏感文件（worktree/quick/platform 族）满载
// 假红、单跑全过——失败清单常红会让真红被习惯性忽略（2026-09-08-ir-verify-facts 期间
// verify-probes 的真 bug 正是混在 flaky 清单里靠单跑分离的）。重跑语义：串行（无 I/O
// 争用）原样重跑；通过 → 计入 flaky 复核通过（exit 视为过，报告单列）；仍失败 → 真失败。
// SILLYSPEC_TEST_RETRY_FLAKY=0 可关（排查竞态时想看满载原始失败态用）。
const FLAKY_RETRY_DISABLED = process.env.SILLYSPEC_TEST_RETRY_FLAKY === '0'
const flakyPassed = []
if (failures.length > 0 && !FLAKY_RETRY_DISABLED) {
  console.log(`\n🔁 并发失败文件串行复核（${failures.length} 个，满载竞态假红甄别）…`)
  const prevFailures = [...failures]
  failures.length = 0
  for (const file of prevFailures) {
    const beforeFailed = failed
    // 单跑口径：真实 HOME/TEMP（非套件隔离 childEnv）——与人工「单跑复核」判定同口径；
    // 套件隔离环境（HOME=套件临时 home）本身会令一组 HOME/指针敏感文件假红（会话前既有）
    await runOne(join(testDir, file), { env: process.env })
    if (failed === beforeFailed) {
      // 重跑通过：净效果 = 该文件并发轮的 failed 转 passed（runOne 已 passed++，补 failed--）
      failed--
      flakyPassed.push(file)
    } else {
      // 重跑仍失败：runOne 又计了一次 failed，回退一次保持「每文件至多计 1」
      failed--
    }
  }
}
const totalMs = Math.round(performance.now() - totalT0)

// 按原始顺序排序 timings 后再打印汇总
timings.sort((a, b) => files.indexOf(join(testDir, a.file)) - files.indexOf(join(testDir, b.file)))

console.log(`\n${'='.repeat(50)}`)
console.log(`✅ 通过: ${passed}  ❌ 失败: ${failed}`)
if (failures.length > 0) {
  console.log(`失败文件: ${failures.join(', ')}`)
  persistFailureList(failureListPath, failures)
  // 复跑提示按模式分支（2026-12-19-smoke-rebind-fixes FR-01）：失败清单已分家——smoke 模式
  // 提示重执行 --smoke（其清单独立，--failed 读的是全量清单会跑零个测试假成功）；非 smoke 逐字现状。
  const rerunHint = SMOKE
    ? `🔁 复跑冒烟档：node test/run-tests.mjs --smoke（失败清单已落 ${failureListPath}，全绿自清）`
    : `🔁 复跑失败面：node test/run-tests.mjs --failed（清单已落 ${failureListPath}，全绿自清）`
  console.log(rerunHint)
} else {
  persistFailureList(failureListPath, [])
}
console.log(`${'='.repeat(50)}`)

// 慢测试排行（Top 20）
console.log(`\n⏱️  总耗时: ${(totalMs / 1000).toFixed(1)}s (${timings.length} 个文件，并发 ${CONCURRENCY})`)
console.log(`\n🐌 最慢 20 个测试:`)
const sorted = [...timings].sort((a, b) => b.ms - a.ms)
sorted.slice(0, 20).forEach((t, i) => {
  const flag = t.failed ? ' ❌' : ''
  console.log(`  ${String(i + 1).padStart(2)}. ${(t.ms / 1000).toFixed(1)}s  ${t.file}${flag}`)
})

cleanHomePointer()

// 套件 TEMP 目录回收：子进程均已退出，句柄应已释放；Windows 偶发 EPERM 由
// maxRetries 兜底，仍失败则放弃（留在系统 Temp 下由 OS 回收，不影响隔离语义）
try {
  rmSync(suiteTmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
} catch {}

process.exit(failed > 0 ? 1 : 0)
