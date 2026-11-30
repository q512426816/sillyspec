/**
 * 2026-11-30-bgsync-lock-and-watcher-cache 回归。
 *
 * 锁：子进程首轮前 O_EXCL 抢锁；活锁属他进程即让位；心跳判活防 Windows PID 复用假活。
 * 观测缓存：refs 指纹不变时 watcher 复用 rev-parse/log，verify-runs 指纹不变时复用门实测解析。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execSync } from 'node:child_process'
import {
  acquireBgSyncLock, isBgSyncLockLive, readBgSyncLock, BG_LOCK_FILENAME,
} from '../src/run/bg-sync.js'
import { computeRefSig, computeRunsSig, computeGateRun, buildSnapshot } from '../src/watcher.js'
import { gitQuiet } from '../src/git-helper.js'

const roots = []
function mk(p) { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

// ── 锁 ──
test('L1 O_EXCL 首获成功、活锁属他进程拒绝', () => {
  const root = mk('bglock-')
  const a = acquireBgSyncLock(root, { pid: process.pid, startedAt: Date.now(), heartbeatAt: Date.now(), change: 'c1', rerunQueued: false })
  assert.equal(a.acquired, true)
  const b = acquireBgSyncLock(root, { pid: 1, startedAt: Date.now(), heartbeatAt: Date.now(), change: 'c2', rerunQueued: false })
  assert.equal(b.acquired, false, '活锁在 → 抢不到')
  assert.equal(b.existing.pid, process.pid, '返回既有活锁供让位诊断')
})

test('L2 死锁（pid 不活 + 超时）接管', () => {
  const root = mk('bglock-')
  writeFileSync(join(root, BG_LOCK_FILENAME), JSON.stringify({ pid: 999999, startedAt: Date.now() - 30 * 60 * 1000 }) + '\n')
  const r = acquireBgSyncLock(root, { pid: process.pid, startedAt: Date.now(), heartbeatAt: Date.now(), change: 'c1', rerunQueued: false })
  assert.equal(r.acquired, true)
  assert.equal(r.takeover, true, '死锁应被接管')
  assert.equal(readBgSyncLock(root).pid, process.pid)
})

test('L3 心跳判活/判死：heartbeatAt 优先于 startedAt', () => {
  const now = Date.now()
  assert.equal(isBgSyncLockLive({ pid: process.pid, startedAt: now - 20 * 60 * 1000, heartbeatAt: now - 30 * 1000 }, now), true,
    '心跳新鲜 → 活（即使 startedAt 超时）')
  assert.equal(isBgSyncLockLive({ pid: process.pid, startedAt: now - 20 * 60 * 1000, heartbeatAt: now - 20 * 60 * 1000 }, now), false,
    '心跳过期 → 死')
  assert.equal(isBgSyncLockLive({ pid: process.pid, startedAt: now - 60 * 1000 }, now), true, '无 heartbeatAt 回落 startedAt')
})

// ── watcher 指纹与缓存 ──
function repoFixture() {
  const root = mk('wtcache-')
  execSync('git init -q', { cwd: root })
  execSync('git config user.email t@t', { cwd: root })
  execSync('git config user.name t', { cwd: root })
  writeFileSync(join(root, 'a.txt'), 'v1\n')
  execSync('git add a.txt && git commit -qm init', { cwd: root })
  const specRoot = join(root, '.sillyspec')
  const changeDir = join(specRoot, 'changes', 'c1')
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(changeDir, 'tasks.md'), '- [ ] task-01: a\n')
  const runtimeRoot = join(specRoot, '.runtime')
  const runDir = join(runtimeRoot, 'verify-runs', '20261130120000')
  mkdirSync(runDir, { recursive: true })
  writeFileSync(join(runDir, 'test-result.json'), JSON.stringify({ change: 'c1', status: 'passed' }))
  return { root, specRoot, changeDir, runtimeRoot }
}

test('W1 ref 指纹：无变化稳定，新提交变化', () => {
  const { root } = repoFixture()
  const s1 = computeRefSig({ cwd: root })
  assert.ok(s1, '可缓存指纹')
  assert.equal(computeRefSig({ cwd: root }), s1, '无变化指纹稳定')
  writeFileSync(join(root, 'b.txt'), 'x\n')
  execSync('git add b.txt && git commit -qm second', { cwd: root })
  assert.notEqual(computeRefSig({ cwd: root }), s1, '新提交 → 指纹变化')
})

test('W2 runs 指纹：test-result 重写变化', () => {
  const { runtimeRoot } = repoFixture()
  const s1 = computeRunsSig(runtimeRoot)
  assert.ok(s1, '可缓存指纹')
  assert.equal(computeRunsSig(runtimeRoot), s1)
  const p = join(runtimeRoot, 'verify-runs', '20261130120000', 'test-result.json')
  writeFileSync(p, JSON.stringify({ change: 'c1', status: 'failed', extra: 1 }))
  // size 变化必换键（同 size 同毫秒重写靠 mtime，Windows 时钟粒度可能不敏感）
  assert.notEqual(computeRunsSig(runtimeRoot), s1, 'test-result 重写 → 指纹变化')
})

test('W3 注入缓存输出与现算等价；gateRunImpl 生效；工作树改动不改 ref 指纹（status 不缓存）', () => {
  const { root, changeDir, runtimeRoot } = repoFixture()
  const changeName = 'c1'
  const fresh = buildSnapshot({ changeDir, cwd: root, runtimeRoot, changeName })
  // 模拟缓存注入：原始 git 输出由调用方在指纹变化时抓取
  const headRaw = gitQuiet(root, ['rev-parse', '--short', 'HEAD'])
  const mainLog = gitQuiet(root, ['log', '-20', '--format=%h|%s', '--name-only'])
  const wtLog = gitQuiet(root, ['log', '-20', '--format=%h|%s', '--name-only', `sillyspec/${changeName}`])
  const porcelain = gitQuiet(root, ['status', '--porcelain'])
  const gateRun = { dir: '20261130120000', status: 'passed', durationMs: null }
  const cached = buildSnapshot({
    changeDir, cwd: root, runtimeRoot, changeName,
    gitHeadImpl: () => (typeof headRaw === 'string' && headRaw.trim() ? headRaw.trim() : null),
    gitLogImpl: () => mainLog,
    gitLogWorktreeImpl: () => wtLog,
    porcelainImpl: () => porcelain,
    gateRunImpl: () => gateRun,
  })
  assert.equal(cached.head, fresh.head)
  assert.deepEqual(cached.commits, fresh.commits)
  assert.deepEqual(cached.dirtyCode, fresh.dirtyCode)
  assert.deepEqual(cached.gateRun, gateRun, '注入的 gateRun 生效')
  assert.equal(cached.archived, false)

  const sigBefore = computeRefSig({ cwd: root })
  writeFileSync(join(root, 'a.txt'), 'v2-dirty\n')
  const afterDirty = buildSnapshot({ changeDir, cwd: root, runtimeRoot, changeName })
  assert.equal(computeRefSig({ cwd: root }), sigBefore, '工作树内容改动不体现在 ref 指纹（log 缓存仍正确）')
  assert.ok((afterDirty.dirtyCode || []).length > 0, 'status 每轮实时（不缓存）能捕获脏面')
})

test('W4 computeGateRun：按 change 过滤取最新 run 的本变更结果', async () => {
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-run-'))
  try {
    const runs = path.join(root, 'verify-runs')
    for (const [d, body] of [
      ['20260101000000', { change: 'c1', status: 'failed' }],
      ['20260102000000', { change: 'c2', status: 'passed' }],
      ['20260103000000', { change: 'c1', status: 'passed' }],
    ]) {
      fs.mkdirSync(path.join(runs, d), { recursive: true })
      fs.writeFileSync(path.join(runs, d, 'test-result.json'), JSON.stringify(body))
    }
    const r = computeGateRun({ runtimeRoot: root, changeName: 'c1' })
    assert.equal(r && r.status, 'passed')
    assert.equal(r && r.dir, '20260103000000')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
