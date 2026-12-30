/**
 * flow-snapshot.test.mjs — flow 读快照模块单测（2026-12-30-flow-snapshot-dedup FR-01/FR-03/FR-05）。
 *
 * 覆盖：同参读取只发起一次 git（COMMIT_LOG / status / HEAD / diff name-only / name-status）、
 * cwd 不匹配回退原路径、SILLYSPEC_FLOW_SNAPSHOT=off 整条回退、SHADOW=1 失配告警并返回 fresh、
 * 签名通知后刷新/失效缓存、失败结果不缓存。
 * 调用计数：GIT_TRACE2_EVENT 临时文件统计 git 子命令（cmd_name 事件）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createFlowSnapshot, beginFlowSnapshot, endFlowSnapshot, getActiveFlowSnapshot,
  sharedHead, sharedStatusRaw, snapshotStatusZ, sharedCommitLogText,
  sharedDiffNameOnlyPaths, sharedDiffNameOnlyRead, sharedNameStatusRaw, sharedDeletedPaths,
  noteFlowSnapshotSignature, noteFlowSnapshotHead, flowSnapshotEnabled, flowSnapshotShadow,
} from '../src/flow-snapshot.js'

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
}

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'flow-snap-'))
  git(cwd, ['init', '-q'])
  git(cwd, ['config', 'user.email', 't@t'])
  git(cwd, ['config', 'user.name', 't'])
  writeFileSync(join(cwd, 'a.txt'), 'a\n')
  git(cwd, ['add', '.'])
  git(cwd, ['commit', '-q', '-m', 'base'])
  return { cwd, base: git(cwd, ['rev-parse', 'HEAD']) }
}

/** GIT_TRACE2_EVENT 临时文件统计 git 子命令（cmd_name 事件）。 */
function startTrace() {
  const dir = mkdtempSync(join(tmpdir(), 'flow-snap-trace-'))
  const file = join(dir, 'trace.jsonl')
  const prev = process.env.GIT_TRACE2_EVENT
  process.env.GIT_TRACE2_EVENT = file
  return {
    count() {
      if (!existsSync(file)) return {}
      const out = {}
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        if (!line.trim()) continue
        let ev
        try { ev = JSON.parse(line) } catch { continue }
        if (ev && ev.event === 'cmd_name' && ev.name) out[ev.name] = (out[ev.name] || 0) + 1
      }
      return out
    },
    stop() {
      if (prev === undefined) delete process.env.GIT_TRACE2_EVENT
      else process.env.GIT_TRACE2_EVENT = prev
    },
  }
}

function withEnv(overrides, fn) {
  const saved = {}
  for (const k of Object.keys(overrides)) { saved[k] = process.env[k]; if (overrides[k] === undefined) delete process.env[k]; else process.env[k] = overrides[k] }
  try { return fn() } finally {
    for (const k of Object.keys(overrides)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
  }
}

test('快照同参读取只发起一次 git', () => {
  const { cwd, base } = makeRepo()
  const range = `${base}..HEAD`
  withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, () => {
    const trace = startTrace()
    const snap = beginFlowSnapshot({ cwd })
    assert.ok(snap, '快照应建立')
    try {
      for (let i = 0; i < 3; i++) {
        sharedCommitLogText(cwd, range)
        sharedStatusRaw(cwd)
        sharedHead(cwd)
        sharedDiffNameOnlyPaths(cwd, range)
        sharedNameStatusRaw(cwd, range)
      }
      const counts = trace.count()
      assert.equal(counts.log || 0, 1, 'COMMIT_LOG 基线窗口只发起 1 次 git log')
      assert.equal(counts.status || 0, 1, 'status 只发起 1 次')
      assert.equal(counts['rev-parse'] || 0, 1, 'rev-parse HEAD 只发起 1 次（head 缓存）')
      assert.equal(counts.diff || 0, 2, 'diff 只有 name-only + name-status 各 1 次')
      const tel = getActiveFlowSnapshot().telemetry
      assert.ok(tel.hits >= 12, `复用命中计数应累积（实际 ${tel.hits}）`)
      // 返回值与直接 git 一致
      assert.equal(sharedCommitLogText(cwd, range), gitLogRaw(cwd, range))
      assert.equal(sharedStatusRaw(cwd), '')
      assert.equal(sharedHead(cwd), git(cwd, ['rev-parse', 'HEAD']))
      // createFlowSnapshot 直调（不设活跃）与 sharedDiffNameOnlyRead（hunk 归属门读侧）也被测试引用
      const direct = createFlowSnapshot({ cwd })
      assert.equal(direct.cwdNorm, snap.cwdNorm)
      assert.equal(direct.head(), git(cwd, ['rev-parse', 'HEAD']))
      const rd = sharedDiffNameOnlyRead(cwd, range)
      assert.equal(rd.ok, true)
      assert.deepEqual(String(rd.value || '').split('\0').filter(Boolean), sharedDiffNameOnlyPaths(cwd, range) || [])
    } finally { endFlowSnapshot(); trace.stop() }
  })
})

function gitLogRaw(cwd, range) {
  return execFileSync('git', ['log', '--name-only', '--format=%x00%H%x1f%an%x1f%ae%x1f%s%x1f%b%x1e', range], { cwd, encoding: 'utf8' }).toString()
}

test('cwd 不一致回退原路径', () => {
  const A = makeRepo()
  const B = makeRepo()
  writeFileSync(join(B.cwd, 'b-new.txt'), 'b\n')
  const expectedHead = git(B.cwd, ['rev-parse', 'HEAD'])
  withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, () => {
    beginFlowSnapshot({ cwd: A.cwd })
    try {
      const trace = startTrace()
      const hb = sharedHead(B.cwd)
      assert.equal(hb, expectedHead, 'B 的 HEAD 走原路径返回真实值')
      const stB = snapshotStatusZ(B.cwd)
      assert.ok(Array.isArray(stB) && stB.some((e) => e.path === 'b-new.txt'), 'B 的 status 不复用 A 的缓存')
      const counts = trace.count()
      assert.equal(counts['rev-parse'] || 0, 1)
      assert.equal(counts.status || 0, 1)
      trace.stop()
    } finally { endFlowSnapshot() }
  })
})

test('off 回退', () => {
  const { cwd, base } = makeRepo()
  withEnv({ SILLYSPEC_FLOW_SNAPSHOT: 'off', SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, () => {
    assert.equal(flowSnapshotEnabled(), false)
    const snap = beginFlowSnapshot({ cwd })
    assert.equal(snap, null, 'off 时不建立快照')
    assert.equal(getActiveFlowSnapshot(), null)
    const trace = startTrace()
    const range = `${base}..HEAD`
    const v1 = sharedStatusRaw(cwd)
    const v2 = sharedStatusRaw(cwd)
    const l1 = sharedCommitLogText(cwd, range)
    const l2 = sharedCommitLogText(cwd, range)
    const counts = trace.count()
    trace.stop()
    assert.equal(v1, v2)
    assert.equal(l1, l2)
    assert.equal(counts.status || 0, 2, 'off 时 status 逐次真读（2 次）')
    assert.equal(counts.log || 0, 2, 'off 时 COMMIT_LOG 逐次真读（2 次）')
    assert.equal(v1, '')
    assert.equal(l1, gitLogRaw(cwd, range))
  })
})

test('shadow 对照', () => {
  const { cwd } = makeRepo()
  withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: '1' }, () => {
    assert.equal(flowSnapshotShadow(), true)
    const snap = beginFlowSnapshot({ cwd })
    try {
      assert.equal(sharedStatusRaw(cwd), '')
      // 缓存已填后改动工作区 → shadow 命中时对照 fresh 发现不一致 → 返回 fresh
      writeFileSync(join(cwd, 'shadow-new.txt'), 'x\n')
      const raw = sharedStatusRaw(cwd)
      assert.ok(raw.includes('shadow-new.txt'), 'shadow 失配返回 fresh 结果（含新文件）')
      assert.ok(snap.telemetry.shadowMismatch >= 1, 'shadow 失配计数')
    } finally { endFlowSnapshot() }
  })
  // 对照：非 shadow 时命中返回旧缓存
  const r2 = makeRepo()
  withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, () => {
    beginFlowSnapshot({ cwd: r2.cwd })
    try {
      assert.equal(sharedStatusRaw(r2.cwd), '')
      writeFileSync(join(r2.cwd, 'shadow-new.txt'), 'x\n')
      assert.equal(sharedStatusRaw(r2.cwd), '', '非 shadow 命中返回缓存（直到签名点清缓存）')
    } finally { endFlowSnapshot() }
  })
})

test('签名通过后刷新失效快照缓存', () => {
  const { cwd, base } = makeRepo()
  withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, () => {
    const snap = beginFlowSnapshot({ cwd })
    const range = `${base}..HEAD`
    try {
      const head = sharedHead(cwd)
      assert.equal(head, base)
      assert.equal(sharedStatusRaw(cwd), '')
      sharedCommitLogText(cwd, range) // 填 log 缓存
      writeFileSync(join(cwd, 'sig-new.txt'), 'y\n')
      // 签名通知（head 未变）：清 status 缓存，保留 log/diff
      noteFlowSnapshotSignature({ cwd, head })
      const trace = startTrace()
      const raw = sharedStatusRaw(cwd)
      const logAgain = sharedCommitLogText(cwd, range)
      const counts = trace.count()
      trace.stop()
      assert.ok(raw.includes('sig-new.txt'), '签名后 status 重新取值')
      assert.equal(counts.status || 0, 1, 'status 重取 1 次')
      assert.equal(counts.log || 0, 0, 'head 未变 → log 缓存保留不重取')
      const logEvents = snap.telemetry.invalidations.filter((e) => e.reason === 'signature')
      assert.equal(logEvents.length, 1)
      assert.equal(logEvents[0].headChanged, false)
      // head 变了 → 清 log/diff 缓存
      noteFlowSnapshotSignature({ cwd, head: 'ffffffffffffffffffffffffffffffffffffffff' })
      const trace2 = startTrace()
      const _l = sharedCommitLogText(cwd, range)
      const c2 = trace2.count()
      trace2.stop()
      assert.equal(c2.log || 0, 1, 'head 变 → log 缓存被清并重取')
      const last = snap.telemetry.invalidations[snap.telemetry.invalidations.length - 1]
      assert.equal(last.headChanged, true)
    } finally { endFlowSnapshot() }
  })
})

test('失败结果不缓存', () => {
  const nogit = mkdtempSync(join(tmpdir(), 'flow-snap-nogit-'))
  withEnv({ SILLYSPEC_FLOW_SNAPSHOT: undefined, SILLYSPEC_FLOW_SNAPSHOT_SHADOW: undefined }, () => {
    const snap = beginFlowSnapshot({ cwd: nogit })
    try {
      const a = sharedStatusRaw(nogit)
      const b = sharedStatusRaw(nogit)
      assert.equal(a, null, '非 git 目录 status 读取失败返回 null')
      assert.equal(b, null)
      assert.ok(snap.telemetry.misses >= 2, `失败结果不缓存 → 两次都重试原调用（misses=${snap.telemetry.misses}）`)
    } finally { endFlowSnapshot() }
  })
  // noteFlowSnapshotHead 无快照时 no-op 不抛
  assert.doesNotThrow(() => noteFlowSnapshotHead(nogit, 'abc'))
})
