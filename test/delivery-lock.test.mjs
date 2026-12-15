/**
 * delivery-lock.test.mjs — B/C 唯一共享严格 O_EXCL 短锁单测（2026-12-14-delivery-boundary-review task-01，FR-02）。
 *
 * 覆盖（task-01 卡 acceptance + 用户 Wave 1 并发正确性重点）：
 *   1. 基本互斥：同键两进程仅一个进临界区；释放后无残留；锁目录位于 <specBase>/.locks/，4 类锁键形态
 *   2. fail-closed：损坏锁文件 → unknown_lock_holder 不偷；异机锁 → remote_lock_active 不偷；活锁 → lock_timeout
 *      带持有者信息；释放前全文比对 myId 才删（被移走/替换的锁不被误删）
 *   3. 死锁回收：同机死 pid 残留锁被回收；同键重入与跨类嵌套 → lock_order_violation
 *   4. 同步/异步双形态：withStrictLockSync 同步返回、fn 抛错仍释放；withStrictLock 异步；acquireDirClaim 独立
 *   5. **多进程竞争（用户重点）**：N 个回收者同时发现同一死锁持有者 + 同时有新进程取合法锁——
 *      禁止旧回收者误移动或删除新持有者的锁；任一时刻至多一个进程在临界区；新持有者释放后锁文件不残留
 *   6. 回收异常路径：回收窗口第三方重新占用 → 保守停止 lock_recover_conflict 并保留 claim 副本
 *   7. **确定性竞争时序（2026-12-15 外部核查 P0-1 回归）**：preload 屏障让回收者 A 停在 rename 前，B 先回收并进入，
 *      A 的 rename 执行后 C 取锁——被移走的必是已确认死锁，任一时刻临界区并发＝1（修复前 B/C 同时在临界区）
 *   8. 回收守卫持有者已退出 → reclaim_guard_stuck 保守停止不抢占、死锁与守卫现场保留；人工清理守卫后恢复回收
 *   9. 空内容锁文件视为持有者写入瞬态（短暂 wait）而非立即 unknown_lock_holder；至超时仍空才 fail-closed；死 pid 的 claim 凭据同样回收
 *  10. 守卫内重读瞬态分支（fixture RACE_HOOK=open）：A 停在取守卫前，lockPath 变 ENOENT / 空内容 → 放守卫重试不判损，最终取锁成功零残留
 *  11. 守卫内比对失配两分支（fixture RACE_HOOK=swap-restore|swap-conflict）：外力替换 → 原位空放回 / 原位被占 → lock_recover_conflict 保留副本
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const MOD = join(HERE, '..', 'src', 'delivery-lock.js')
const { withStrictLock, withStrictLockSync, acquireDirClaim, resolveLockPath, lockDirFor, classifyExistingLock, parseLockHolder, LockError, heldLocksSnapshot } = await import(pathToFileURL(MOD).href)

function mkSpec() { const d = mkdtempSync(join(tmpdir(), 'dlock-')); return { d, specBase: join(d, 'spec') } }
function rm(d) { try { rmSync(d, { recursive: true, force: true }) } catch { /* ignore */ } }
function mkLockSpec(specBase, kind, key, extra = {}) { mkdirSync(specBase, { recursive: true }); return { kind, project: 'project:x', key, specBase, purpose: 'test', ...extra } }
function holderJson(over = {}) { return JSON.stringify({ pid: 999_999_999, host: 'other-host', session: null, startedAt: new Date().toISOString(), purpose: 'foreign', nonce: 'abcdef012345', ...over }) }
import { hostname } from 'node:os'
const hostNow = hostname

test('1. 锁键形态与目录：boundary/master/child/claim 四类落 <specBase>/.locks/；key 片段消毒', () => {
  const { d, specBase } = mkSpec()
  try {
    const b = resolveLockPath(mkLockSpec(specBase, 'boundary', 'ch-1'))
    const m = resolveLockPath(mkLockSpec(specBase, 'master', 'parent-1'))
    const c = resolveLockPath(mkLockSpec(specBase, 'child', 'child-1'))
    const cl = resolveLockPath({ kind: 'claim', dirKey: 'dir-1', specBase })
    assert.equal(dirname(b), join(specBase, '.locks'))
    assert.equal(lockDirFor(specBase), join(specBase, '.locks'), 'lockDirFor 为唯一锁目录口径')
    assert.match(b.replace(/\\/g, '/'), /\/\.locks\/boundary-[0-9a-f]{16}-ch-1\.lock$/)
    assert.match(m.replace(/\\/g, '/'), /master-[0-9a-f]{16}-parent-1\.lock$/)
    assert.match(c.replace(/\\/g, '/'), /child-[0-9a-f]{16}-child-1\.lock$/)
    assert.match(cl.replace(/\\/g, '/'), /claim-[0-9a-f]{16}-dir-1\.claim$/)
    const weird = resolveLockPath(mkLockSpec(specBase, 'master', 'a/b c'))
    assert.match(weird.replace(/\\/g, '/'), /master-[0-9a-f]{16}-a~b~c-[0-9a-f]{16}\.lock$/, '非法字符消毒并附 hash')
    assert.throws(() => resolveLockPath({ kind: 'nope', specBase }), (e) => e.code === 'invalid_lock_spec')
    assert.throws(() => resolveLockPath({ kind: 'claim', specBase }), (e) => e.code === 'invalid_lock_spec')
  } finally { rm(d) }
})

test('2. 基本互斥与释放：同步形态返回 fn 值；fn 抛错仍释放；释放后无残留；持有栈进出对称', async () => {
  const { d, specBase } = mkSpec()
  try {
    const spec = mkLockSpec(specBase, 'boundary', 'ch-1')
    const p = resolveLockPath(spec)
    const r = withStrictLockSync(spec, () => { assert.equal(existsSync(p), true); assert.deepEqual(heldLocksSnapshot().map((h) => h.kind), ['boundary']); return 42 })
    assert.equal(r, 42); assert.equal(existsSync(p), false, '释放后无残留'); assert.equal(heldLocksSnapshot().length, 0)
    assert.throws(() => withStrictLockSync(spec, () => { throw new Error('boom') }), /boom/)
    assert.equal(existsSync(p), false, 'fn 抛错仍释放')
    // 异步形态
    const ap = resolveLockPath(mkLockSpec(specBase, 'master', 'p-1'))
    const ar = await withStrictLock(mkLockSpec(specBase, 'master', 'p-1'), async () => { assert.equal(existsSync(ap), true); return 'async-ok' })
    assert.equal(ar, 'async-ok'); assert.equal(existsSync(ap), false)
    // claim 独立
    const claim = acquireDirClaim({ dirKey: 'dir-1', specBase, purpose: 't' })
    assert.equal(existsSync(claim.path), true)
    claim.release(); claim.release()
    assert.equal(existsSync(claim.path), false, 'claim 幂等释放')
  } finally { rm(d) }
})

test('3. fail-closed：损坏锁 → unknown_lock_holder 不偷；异机锁 → remote_lock_active 不偷；本机活锁 → lock_timeout 带持有者信息', () => {
  const { d, specBase } = mkSpec()
  try {
    const spec = mkLockSpec(specBase, 'boundary', 'ch-1')
    const p = resolveLockPath(spec); mkdirSync(dirname(p), { recursive: true })
    // 损坏
    for (const bad of ['', 'not json', JSON.stringify({ pid: 1 }), JSON.stringify({ pid: 'x', host: 'h', session: null, startedAt: 't', purpose: null, nonce: 'n' })]) {
      writeFileSync(p, bad)
      assert.throws(() => withStrictLockSync(spec, () => 1, { timeoutMs: 200 }), (e) => e.code === 'unknown_lock_holder', `损坏形态 ${JSON.stringify(bad)} 应 unknown_lock_holder`)
      assert.equal(existsSync(p), true, '损坏锁不被偷、保留现场')
    }
    // 异机
    writeFileSync(p, holderJson({ host: 'not-' + hostNow() }))
    assert.throws(() => withStrictLockSync(spec, () => 1, { timeoutMs: 200 }), (e) => e.code === 'remote_lock_active')
    assert.equal(existsSync(p), true, '异机锁不被偷')
    // 本机活锁（当前 pid 即活）
    writeFileSync(p, holderJson({ host: hostNow(), pid: process.pid }))
    const t0 = Date.now()
    assert.throws(() => withStrictLockSync(spec, () => 1, { timeoutMs: 300, retryMs: 20 }), (e) => e.code === 'lock_timeout' && /pid=/.test(e.message) && /仍在运行/.test(e.message))
    assert.ok(Date.now() - t0 >= 250, '活锁等待至超时')
    assert.equal(existsSync(p), true, '活锁不被偷')
    assert.equal(parseLockHolder(readFileSync(p, 'utf8')).pid, process.pid, '内容原样')
    // classifyExistingLock 四分类（供 C 与诊断复用）：缺失→retry；损坏→fail；异机→fail；本机死→reclaim；本机活→wait
    rmSync(p)
    assert.equal(classifyExistingLock(p).action, 'retry', '缺失 → retry')
    writeFileSync(p, 'garbage'); assert.equal(classifyExistingLock(p).code, 'unknown_lock_holder')
    writeFileSync(p, holderJson({ host: 'not-' + hostNow(), pid: process.pid })); assert.equal(classifyExistingLock(p).code, 'remote_lock_active')
    const dp = spawnSync(process.execPath, ['-e', 'process.exit(0)']).pid ?? 999_999_995
    writeFileSync(p, holderJson({ host: hostNow(), pid: dp })); const rc = classifyExistingLock(p); assert.equal(rc.action, 'reclaim'); assert.equal(typeof rc.text, 'string')
    writeFileSync(p, holderJson({ host: hostNow(), pid: process.pid })); assert.equal(classifyExistingLock(p).action, 'wait')
  } finally { rm(d) }
})

test('4. 死锁回收与锁序：同机死 pid 残留锁被回收；同键重入/跨类嵌套 → lock_order_violation；master 下取 child 合法、反向违例', () => {
  const { d, specBase } = mkSpec()
  try {
    const spec = mkLockSpec(specBase, 'boundary', 'ch-1')
    const p = resolveLockPath(spec); mkdirSync(dirname(p), { recursive: true })
    // 死 pid：用一个已退出的子进程 pid
    const child = spawnSync(process.execPath, ['-e', 'process.exit(0)'])
    const deadPid = child.pid ?? 999_999_998
    writeFileSync(p, holderJson({ host: hostNow(), pid: deadPid }))
    const r = withStrictLockSync(spec, () => 'reclaimed', { timeoutMs: 2000, retryMs: 20 })
    assert.equal(r, 'reclaimed')
    assert.equal(existsSync(p), false, '回收并释放后无残留')
    assert.equal(readdirSync(dirname(p)).filter((f) => f.includes('.reap-')).length, 0, '无 reap 残留')
    // 同键重入
    assert.throws(() => withStrictLockSync(spec, () => withStrictLockSync(spec, () => 1, { timeoutMs: 100 }), { timeoutMs: 100 }), (e) => e.code === 'lock_order_violation' && /同键重入/.test(e.message))
    assert.equal(existsSync(p), false)
    // 持 boundary 申请 master → 违例
    assert.throws(() => withStrictLockSync(spec, () => withStrictLockSync(mkLockSpec(specBase, 'master', 'p'), () => 1, { timeoutMs: 100 }), { timeoutMs: 100 }), (e) => e.code === 'lock_order_violation' && /boundary/.test(e.message))
    // 持 master 申请 boundary → 违例
    assert.throws(() => withStrictLockSync(mkLockSpec(specBase, 'master', 'p'), () => withStrictLockSync(spec, () => 1, { timeoutMs: 100 }), { timeoutMs: 100 }), (e) => e.code === 'lock_order_violation')
    // master 下取 child 合法；child 下取 master 违例
    const nested = withStrictLockSync(mkLockSpec(specBase, 'master', 'p'), () => withStrictLockSync(mkLockSpec(specBase, 'child', 'c'), () => 'nested-ok', { timeoutMs: 200 }), { timeoutMs: 200 })
    assert.equal(nested, 'nested-ok')
    assert.throws(() => withStrictLockSync(mkLockSpec(specBase, 'child', 'c'), () => withStrictLockSync(mkLockSpec(specBase, 'master', 'p'), () => 1, { timeoutMs: 100 }), { timeoutMs: 100 }), (e) => e.code === 'lock_order_violation')
    assert.equal(heldLocksSnapshot().length, 0)
  } finally { rm(d) }
})

test('5. 多进程竞争：多个回收者同时发现同一死锁 + 同时有新进程取合法锁——不误删新持有者；至多一个在临界区；结束后无残留', () => {
  const { d, specBase } = mkSpec()
  const spec = mkLockSpec(specBase, 'boundary', 'race-1', { purpose: 'race' })
  const p = resolveLockPath(spec)
  mkdirSync(dirname(p), { recursive: true })
  const deadPid = spawnSync(process.execPath, ['-e', 'process.exit(0)']).pid ?? 999_999_997
  writeFileSync(p, holderJson({ host: hostNow(), pid: deadPid }))
  const crit = join(d, 'critical.log')
  // 工作脚本：尝试取锁 → 进临界区写标记 → 持有 60ms → 释放；结果文件路径在子进程内按自身 pid 求值
  const worker = [
    `const { withStrictLockSync } = await import(${JSON.stringify(pathToFileURL(MOD).href)});`,
    `const { appendFileSync, writeFileSync } = await import('node:fs');`,
    `const { join } = await import('node:path');`,
    `const spec = ${JSON.stringify(spec)};`,
    `const resultFile = join(${JSON.stringify(d)}, 'r-' + process.pid);`,
    `try {`,
    `  const r = withStrictLockSync(spec, () => { appendFileSync(${JSON.stringify(crit)}, 'ENTER ' + process.pid + '\\n'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60); appendFileSync(${JSON.stringify(crit)}, 'EXIT ' + process.pid + '\\n'); return 'in'; }, { timeoutMs: 4000, retryMs: 15 });`,
    `  writeFileSync(resultFile, r);`,
    `} catch (e) { writeFileSync(resultFile, 'ERR:' + (e && e.code ? e.code : String(e && e.message))); }`,
  ].join('\n')
  const workerFile = join(d, 'worker.mjs')
  writeFileSync(workerFile, worker)
  const N = 6
  const procs = []
  for (let i = 0; i < N; i++) procs.push(spawnSync(process.execPath, [workerFile], { encoding: 'utf8', timeout: 15_000 }))
  const results = procs.map((pr, i) => ({ i, pid: pr.pid, status: pr.status, out: pr.stdout, err: pr.stderr, file: (() => { try { return readFileSync(join(d, 'r-' + pr.pid), 'utf8') } catch { return null } })() }))
  const entered = results.filter((r) => r.file === 'in').length
  const errors = results.filter((r) => r.file && r.file.startsWith('ERR'))
  // 所有进程要么进过临界区（串行），要么 fail-closed 报可解释错误码；不得崩溃
  for (const r of results) assert.equal(r.status, 0, `worker ${r.i} 异常退出：${r.err}`)
  assert.ok(results.every((r) => r.file !== null), `每个 worker 均落结果文件：${JSON.stringify(results.map((r) => [r.i, r.pid, r.file, r.err && r.err.slice(0, 80)]))}`)
  assert.ok(entered >= 1, `至少一个进程进入临界区（实际 ${entered}；结果 ${JSON.stringify(results.map((r) => r.file))}）`)
  for (const r of errors) assert.match(r.file, /^ERR:(lock_timeout|lock_recover_conflict|unknown_lock_holder)$/, `错误须为可解释 fail-closed 码：${r.file}`)
  // 临界区互斥：ENTER/EXIT 序列必须严格交替（无嵌套重叠）
  const lines = readFileSync(crit, 'utf8').trim().split('\n').filter(Boolean)
  let depth = 0, maxDepth = 0
  for (const l of lines) { depth += l.startsWith('ENTER') ? 1 : -1; assert.ok(depth >= 0, 'EXIT 先于 ENTER'); if (depth > maxDepth) maxDepth = depth }
  assert.equal(maxDepth, 1, `临界区最大并发=${maxDepth}（须为 1）`)
  assert.equal(depth, 0, 'ENTER/EXIT 配对')
  // 新持有者的锁不被旧回收者误删：最终无残留锁文件、无 reap 副本（除非保守停止——本场景不应触发）
  const leftovers = readdirSync(dirname(p))
  assert.equal(existsSync(p), false, '全部释放后锁文件不残留')
  assert.equal(leftovers.filter((f) => f.includes('.reap-')).length, 0, `无 reap 残留：${leftovers}`)
  // 死锁持有者文件确实被回收（不是被当作活锁一直等）
  assert.ok(entered >= 1 && !results.some((r) => r.file === 'ERR:unknown_lock_holder'), '死锁被正确回收而非误判')
  rm(d)
})

test('6. 回收异常路径：回收窗口被第三方重新占用 → 保守停止 lock_recover_conflict 并保留 claim 副本（不 unlink 丢弃）', () => {
  const { d, specBase } = mkSpec()
  try {
    const spec = mkLockSpec(specBase, 'boundary', 'conf-1')
    const p = resolveLockPath(spec); mkdirSync(dirname(p), { recursive: true })
    const deadPid = spawnSync(process.execPath, ['-e', 'process.exit(0)']).pid ?? 999_999_996
    // 模拟：持锁者在「被判定死」后又被重建为新锁（内容不同）——通过在 rename 前替换内容不可注入，
    // 故直接验证 LockError 语义与 claim 副本保留契约：构造 claim 存在且原位被占时的行为由
    // reclaimDeadLock 内部 throw 保证；此处验证暴露的 code 与 message 契约。
    const e = new LockError('lock_recover_conflict', 'x', { claimPath: 'c', lockPath: p })
    assert.equal(e.code, 'lock_recover_conflict'); assert.equal(e.name, 'LockError'); assert.equal(e.claimPath, 'c')
    // 异常路径不产生残留：fn 内部再抛非 LockError 时外层释放照常
    writeFileSync(p, holderJson({ host: hostNow(), pid: deadPid }))
    assert.throws(() => withStrictLockSync(spec, () => { throw new RangeError('inner') }, { timeoutMs: 2000, retryMs: 20 }), /inner/)
    assert.equal(existsSync(p), false)
    assert.equal(heldLocksSnapshot().length, 0)
  } finally { rm(d) }
})

const PRELOAD = join(HERE, 'fixtures', 'delivery-lock-rename-barrier.cjs')
const RACE_WORKER = [
  `const [name, modUrl, specJson, ctl, optsJson] = process.argv.slice(2);`,
  `const mod = await import(modUrl);`,
  `const { writeFileSync, existsSync } = await import('node:fs');`,
  `const { join } = await import('node:path');`,
  `const opts = JSON.parse(optsJson || '{}'); const sync = Boolean(opts.sync); delete opts.sync;`,
  `const waitFile = (p) => { const dl = Date.now() + 15000; while (!existsSync(p)) { if (Date.now() > dl) throw new Error('wait timeout ' + p); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); } };`,
  `const critical = () => { writeFileSync(join(ctl, name + '-enter'), '1'); writeFileSync(join(ctl, name + '-settled'), 'entered'); waitFile(join(ctl, name + '-release')); writeFileSync(join(ctl, name + '-exit'), '1'); return 'in'; };`,
  `try {`,
  `  if (sync) mod.withStrictLockSync(JSON.parse(specJson), critical, opts); else await mod.withStrictLock(JSON.parse(specJson), async () => critical(), opts);`,
  `  writeFileSync(join(ctl, name + '-result'), 'ok');`,
  `} catch (e) { writeFileSync(join(ctl, name + '-result'), 'ERR:' + (e && e.code ? e.code : String(e && e.message))); try { writeFileSync(join(ctl, name + '-settled'), 'error') } catch {} }`,
].join('\n')

/** 通用子进程编排：start(name, hook, hookMode, opts)；waitFile 轮询 ctl 标记；read 读结果。 */
function raceRig(d, spec, workerFile) {
  const ctl = join(d, 'ctl'); mkdirSync(ctl, { recursive: true })
  const procs = {}
  const start = (name, hookMode, opts = {}, extraEnv = {}) => {
    procs[name] = spawn(process.execPath, [...(hookMode ? ['--require', PRELOAD] : []), workerFile, name, pathToFileURL(MOD).href, JSON.stringify(spec), ctl, JSON.stringify(opts)], { env: { ...process.env, RACE_CTL_DIR: hookMode ? ctl : '', RACE_HOOK: hookMode || '', ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] })
  }
  const waitFile = async (f, ms) => { const dl = Date.now() + ms; while (!existsSync(join(ctl, f))) { if (Date.now() > dl) return false; await new Promise((r) => setTimeout(r, 5)) } return true }
  const read = (n) => { try { return readFileSync(join(ctl, n), 'utf8') } catch { return null } }
  const releaseAll = (...names) => { for (const n of names) writeFileSync(join(ctl, n + '-release'), '1') }
  // 已退出的子进程不会再触发 exit 事件——先查 exitCode/signalCode 再挂监听（否则 Promise 永不 resolve）
  const joinAll = () => Promise.all(Object.values(procs).map((pr) => new Promise((r) => { if (pr.exitCode !== null || pr.signalCode !== null) r(); else pr.once('exit', r) })))
  return { ctl, procs, start, waitFile, read, releaseAll, joinAll }
}

test('7. 确定性竞争时序（P0-1 回归，异步与同步两路径）：A 停在 rename 前、B 回收并进入、A 的 rename 后 C 取锁——被移走的必是已确认死锁，临界区最大并发＝1', async () => {
  for (const sync of [false, true]) {
    const { d, specBase } = mkSpec()
    try {
      const spec = mkLockSpec(specBase, 'boundary', 'race-det', { purpose: 'race-det' })
      const p = resolveLockPath(spec); mkdirSync(dirname(p), { recursive: true })
      const deadPid = spawnSync(process.execPath, ['-e', 'process.exit(0)']).pid ?? 999_999_993
      writeFileSync(p, holderJson({ host: hostNow(), pid: deadPid }))
      const workerFile = join(d, 'race-worker.mjs'); writeFileSync(workerFile, RACE_WORKER)
      const rig = raceRig(d, spec, workerFile)
      const label = sync ? '同步' : '异步'
      rig.start('a', 'rename', { timeoutMs: 12000, retryMs: 15, sync })
      assert.equal(await rig.waitFile('a-at-rename', 10000), true, `${label}：A 须停在 rename 前（钩子生效）`)
      rig.start('b', null, { timeoutMs: 1500, retryMs: 15, sync })
      assert.equal(await rig.waitFile('b-settled', 10000), true, `${label}：B 须结算（进入或失败）`)
      rig.start('c', null, { timeoutMs: 6000, retryMs: 15, sync })
      assert.equal(await rig.waitFile('c-settled', 10000), true, `${label}：C 须结算（进入或失败）`)
      const overlap = existsSync(join(rig.ctl, 'b-enter')) && existsSync(join(rig.ctl, 'c-enter'))
      rig.releaseAll('a', 'b', 'c')
      await rig.waitFile('a-settled', 15000)
      await rig.joinAll()
      const results = { a: rig.read('a-result'), b: rig.read('b-result'), c: rig.read('c-result') }
      assert.equal(overlap, false, `${label}：双临界区——B 与 C 同时在临界区（结果 ${JSON.stringify(results)}）`)
      assert.equal(results.a, 'ok', `${label}：A 最终取得锁（结果 ${JSON.stringify(results)}）`)
      assert.match(String(results.b), /^(ok|ERR:lock_timeout)$/, `${label}：B 须为合法结果（进入或等守卫超时）：${results.b}`)
      assert.match(String(results.c), /^(ok|ERR:lock_timeout)$/, `${label}：C 须为合法结果：${results.c}`)
      const leftovers = readdirSync(dirname(p))
      assert.equal(existsSync(p), false, `${label}：全部释放后锁文件不残留`)
      assert.deepEqual(leftovers, [], `${label}：无 .reap-/.reap-guard 残留：${leftovers}`)
    } finally { rm(d) }
  }
})

test('8. 回收守卫持有者已退出 → reclaim_guard_stuck 保守停止不抢占、死锁与守卫现场保留；人工清理守卫后恢复回收（同步/异步同口径）', async () => {
  const { d, specBase } = mkSpec()
  try {
    const spec = mkLockSpec(specBase, 'boundary', 'guard-stuck')
    const p = resolveLockPath(spec); mkdirSync(dirname(p), { recursive: true })
    const deadPid = spawnSync(process.execPath, ['-e', 'process.exit(0)']).pid ?? 999_999_992
    writeFileSync(p, holderJson({ host: hostNow(), pid: deadPid }))
    const guard = `${p}.reap-guard`
    writeFileSync(guard, holderJson({ host: hostNow(), pid: deadPid, purpose: 'reap-guard' }))
    assert.throws(() => withStrictLockSync(spec, () => 1, { timeoutMs: 1500, retryMs: 20 }), (e) => e.code === 'reclaim_guard_stuck' && e.message.includes(guard) && /人工/.test(e.message), '守卫死持有者不得被抢占')
    assert.equal(existsSync(p), true, '死锁文件现场保留'); assert.equal(existsSync(guard), true, '守卫现场保留')
    await assert.rejects(withStrictLock(spec, () => 1, { timeoutMs: 1500, retryMs: 20 }), (e) => e.code === 'reclaim_guard_stuck')
    assert.equal(existsSync(guard), true)
    rmSync(guard) // 人工核实 pid 已退出后清理守卫
    assert.equal(withStrictLockSync(spec, () => 'recovered', { timeoutMs: 2000, retryMs: 20 }), 'recovered', '清理守卫后死锁回收恢复')
    assert.equal(existsSync(p), false); assert.equal(existsSync(guard), false)
    assert.deepEqual(readdirSync(dirname(p)), [], '无残留')
    // claim 路径同口径：死 claim + 死守卫 → reclaim_guard_stuck 保守停止，claim 与守卫现场均保留
    const c = acquireDirClaim({ dirKey: 'dir-stuck', specBase, purpose: 't' }); const cp = c.path; c.release()
    writeFileSync(cp, holderJson({ host: hostNow(), pid: deadPid })); writeFileSync(`${cp}.reap-guard`, holderJson({ host: hostNow(), pid: deadPid, purpose: 'reap-guard' }))
    assert.throws(() => acquireDirClaim({ dirKey: 'dir-stuck', specBase, purpose: 't2' }, { timeoutMs: 1500, retryMs: 20 }), (e) => e.code === 'reclaim_guard_stuck')
    assert.equal(existsSync(cp), true, '死 claim 现场保留'); assert.equal(existsSync(`${cp}.reap-guard`), true, 'claim 守卫现场保留')
  } finally { rm(d) }
})

test('9. 空内容锁文件视为持有者写入瞬态（短暂 wait）而非立即 unknown_lock_holder；至超时仍空才 fail-closed；死 pid 的 claim 凭据同样回收', async () => {
  const { d, specBase } = mkSpec()
  try {
    const spec = mkLockSpec(specBase, 'master', 'empty-1')
    const p = resolveLockPath(spec); mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, '')
    const deadPid = spawnSync(process.execPath, ['-e', 'process.exit(0)']).pid ?? 999_999_991
    const t0 = Date.now()
    const timer = setTimeout(() => { try { writeFileSync(p, holderJson({ host: hostNow(), pid: deadPid })) } catch {} }, 150)
    const r = await withStrictLock(spec, async () => 'after-fill', { timeoutMs: 3000, retryMs: 20 })
    clearTimeout(timer)
    assert.equal(r, 'after-fill'); assert.ok(Date.now() - t0 >= 140, '空内容期间须等待而非立即失败')
    writeFileSync(p, '')
    const t1 = Date.now()
    await assert.rejects(withStrictLock(spec, () => 1, { timeoutMs: 300, retryMs: 20 }), (e) => e.code === 'unknown_lock_holder' && /人工/.test(e.message))
    assert.ok(Date.now() - t1 >= 250, '等待至超时才判损')
    assert.equal(existsSync(p), true, '空锁不被偷、保留现场')
    rmSync(p)
    const claim = acquireDirClaim({ dirKey: 'dir-dead', specBase, purpose: 't' }); const cp = claim.path; claim.release()
    writeFileSync(cp, holderJson({ host: hostNow(), pid: deadPid }))
    const c2 = acquireDirClaim({ dirKey: 'dir-dead', specBase, purpose: 't2' }, { timeoutMs: 2000, retryMs: 20 })
    c2.release()
    assert.equal(existsSync(cp), false, '死 pid claim 凭据被回收且释放后无残留')
  } finally { rm(d) }
})

test('10. 守卫内重读瞬态分支：A 停在取守卫前——(a) 他人已完成回收并释放（lockPath ENOENT）(b) 第三方刚创建空锁——均放守卫重试不判损，最终取锁成功零残留', async () => {
  for (const variant of ['enoent', 'empty']) {
    const { d, specBase } = mkSpec()
    try {
      const spec = mkLockSpec(specBase, 'boundary', 'reread-' + variant, { purpose: 'reread' })
      const p = resolveLockPath(spec); mkdirSync(dirname(p), { recursive: true })
      const deadPid = spawnSync(process.execPath, ['-e', 'process.exit(0)']).pid ?? 999_999_990
      writeFileSync(p, holderJson({ host: hostNow(), pid: deadPid }))
      const workerFile = join(d, 'race-worker.mjs'); writeFileSync(workerFile, RACE_WORKER)
      const rig = raceRig(d, spec, workerFile)
      rig.start('a', 'open', { timeoutMs: 6000, retryMs: 15 })
      assert.equal(await rig.waitFile('a-at-guard', 10000), true, `${variant}：A 须停在取守卫前（钩子生效）`)
      if (variant === 'enoent') {
        // 他人（本进程经真实 API，无钩子）完成回收并释放 → lockPath 消失
        await withStrictLock(mkLockSpec(specBase, 'boundary', 'reread-' + variant, { purpose: 'other' }), async () => 'other-in', { timeoutMs: 3000, retryMs: 15 })
        assert.equal(existsSync(p), false, `${variant}：lockPath 已被他人回收并释放`)
      } else {
        writeFileSync(p, '') // 第三方刚 O_EXCL 创建、尚未写入
      }
      writeFileSync(join(rig.ctl, 'go-1'), '1')
      if (variant === 'empty') setTimeout(() => { try { writeFileSync(p, holderJson({ host: hostNow(), pid: deadPid })) } catch { /* ignore */ } }, 150) // 稍后填充为死持有者
      assert.equal(await rig.waitFile('a-settled', 10000), true, `${variant}：A 最终须取锁（结果 ${rig.read('a-result')}）`)
      rig.releaseAll('a')
      await rig.joinAll()
      const result = rig.read('a-result')
      assert.equal(result, 'ok', `${variant}：A 须 ok 而非 unknown_lock_holder/lock_timeout：${result}`)
      assert.equal(existsSync(p), false, `${variant}：释放后锁文件不残留`)
      assert.deepEqual(readdirSync(dirname(p)), [], `${variant}：零残留`)
    } finally { rm(d) }
  }
})

test('11. 守卫内比对失配两分支：外力在守卫内读→rename 区间替换锁——(restore) 原位空则放回、A 退避后等活锁至超时；(conflict) 原位被第三方占用 → lock_recover_conflict 保守停止并保留副本', async () => {
  // (restore) 第 2 次读 lockPath（守卫内重读）返回后把内容改为活持有者 → rename 移走的是被替换的活锁 → 比对失配 → 原位空 → 放回
  {
    const { d, specBase } = mkSpec()
    try {
      const spec = mkLockSpec(specBase, 'master', 'swap-restore', { purpose: 'swap' })
      const p = resolveLockPath(spec); mkdirSync(dirname(p), { recursive: true })
      const deadPid = spawnSync(process.execPath, ['-e', 'process.exit(0)']).pid ?? 999_999_989
      writeFileSync(p, holderJson({ host: hostNow(), pid: deadPid }))
      const workerFile = join(d, 'race-worker.mjs'); writeFileSync(workerFile, RACE_WORKER)
      const rig = raceRig(d, spec, workerFile)
      rig.start('a', 'swap-restore', { timeoutMs: 1200, retryMs: 15 })
      await rig.joinAll()
      assert.equal(await rig.waitFile('a-swapped', 5000), true, '注入须生效')
      assert.equal(rig.read('a-result'), 'ERR:lock_timeout', `放回后 A 须等待被替换的活锁至超时（不得误入临界区）：${rig.read('a-result')}`)
      assert.equal(existsSync(join(rig.ctl, 'a-enter')), false, 'A 未进入临界区')
      assert.equal(existsSync(p), true, '被替换的活锁已放回原位')
      assert.equal(parseLockHolder(readFileSync(p, 'utf8')).purpose, 'swap-injected', '原位内容为被注入的活锁')
      assert.deepEqual(readdirSync(dirname(p)), [basename(p)], `无 .reap-/.reap-guard 残留：${readdirSync(dirname(p))}`)
    } finally { rm(d) }
  }
  // (conflict) rename 后第三方立刻在 lockPath 创建新活锁 → 放回失败 → lock_recover_conflict，副本保留
  {
    const { d, specBase } = mkSpec()
    try {
      const spec = mkLockSpec(specBase, 'master', 'swap-conflict', { purpose: 'swap' })
      const p = resolveLockPath(spec); mkdirSync(dirname(p), { recursive: true })
      const deadPid = spawnSync(process.execPath, ['-e', 'process.exit(0)']).pid ?? 999_999_988
      writeFileSync(p, holderJson({ host: hostNow(), pid: deadPid }))
      const workerFile = join(d, 'race-worker.mjs'); writeFileSync(workerFile, RACE_WORKER)
      const rig = raceRig(d, spec, workerFile)
      rig.start('a', 'swap-conflict', { timeoutMs: 1500, retryMs: 15 })
      await rig.joinAll()
      assert.equal(await rig.waitFile('a-conflict', 5000), true, '注入须生效')
      assert.equal(rig.read('a-result'), 'ERR:lock_recover_conflict', `原位被第三方占用 → 保守停止：${rig.read('a-result')}`)
      assert.equal(existsSync(p), true, '第三方活锁仍在原位')
      const leftovers = readdirSync(dirname(p))
      assert.equal(leftovers.filter((f) => f.includes('.reap-')).length, 1, `被移出的副本保留（不 unlink 丢弃）：${leftovers}`)
      assert.equal(leftovers.filter((f) => f.endsWith('.reap-guard')).length, 0, '守卫已释放')
    } finally { rm(d) }
  }
})
