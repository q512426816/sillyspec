/**
 * 2026-12-28-mm-t2-progress-cas T2 验收基石：双进程交错 CAS 测试（FR-01~FR-05）。
 *
 * 覆盖 7 类场景（比较前写 / 比较后写 / 门禁期间写 / 回滚 / 重新打开 / 导入 / 同一命令多次合法写）
 * + 验收断言（同旧版本最多一方成功 / 失败方零子表写入 / 合法连续写不误拦 / 两个变更独立推进）
 * + v9→v10 迁移 / readWithRevision 三态 / 备份恢复演练。
 *
 * 同步点约定（R-04）：child_process.fork 双进程 + IPC 消息握手（barrier/release），
 * **不依赖 sleep 或定时等待**控制先后——先后顺序完全由父进程在事件回调里按序编排。
 * 子进程 worker 逻辑由本文件自 fork（argv 带 --cas-worker 进 worker 模式，不注册测试）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, copyFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { ProgressManager } from '../src/progress.js'

const SELF = fileURLToPath(import.meta.url)
const IS_WORKER = process.argv.includes('--cas-worker')

// ─────────────────────────────────────────────────────────────────────────────
// worker 侧：按 IPC 消息执行 ProgressManager 操作（每个 worker 是独立进程 = 独立会话）
// ─────────────────────────────────────────────────────────────────────────────
async function workerMain() {
  const pms = new Map()
  const getPm = (specDir) => {
    if (!pms.has(specDir)) pms.set(specDir, new ProgressManager({ specDir }))
    return pms.get(specDir)
  }

  const patchStep = (progress, stage, stepName, status) => {
    const steps = progress?.stages?.[stage]?.steps
    if (Array.isArray(steps)) {
      const s = steps.find((x) => x.name === stepName)
      if (s) s.status = status
    }
    return progress
  }

  // 声明式 mutateFn 载体（跨 IPC 只能传普通对象）：在 writeWithRevision 事务内写子表
  const runMutation = (sqlDb, changeId, m) => {
    if (!m) return
    if (m.kind === 'throw') throw new Error('mutate-boom')
    if (m.kind === 'step') {
      sqlDb.prepare(`UPDATE steps SET status = ? WHERE name = ? AND stage_id = (SELECT id FROM stages WHERE change_id = ? AND stage = ?)`)
        .run(m.status, m.name, changeId, m.stage)
    }
    if (m.kind === 'stepThenThrow') {
      sqlDb.prepare(`UPDATE steps SET status = ? WHERE name = ? AND stage_id = (SELECT id FROM stages WHERE change_id = ? AND stage = ?)`)
        .run(m.status, m.name, changeId, m.stage)
      throw new Error('mutate-boom-after-step')
    }
    if (m.kind === 'batch') {
      sqlDb.prepare(
        `INSERT INTO batch_progress (change_id, total, completed, failed, skipped) VALUES (?, ?, 0, 0, 0)
         ON CONFLICT(change_id) DO UPDATE SET total = excluded.total`
      ).run(changeId, m.total)
    }
    if (m.kind === 'approval') {
      sqlDb.prepare(
        `INSERT INTO approvals (change_id, status, approved_by, approved_at) VALUES (?, ?, 'worker', ?)
         ON CONFLICT(change_id) DO UPDATE SET status = excluded.status, approved_by = excluded.approved_by, approved_at = excluded.approved_at`
      ).run(changeId, m.status, new Date().toISOString())
    }
  }

  const ops = {
    readRev({ specDir, cwd, change }) {
      const pm = getPm(specDir)
      const r = pm.readWithRevision(cwd, change)
      if (!r) return null
      return { revision: r.revision, currentStage: r.progress.currentStage }
    },
    snapshot({ specDir, cwd, change }) {
      const pm = getPm(specDir)
      return { progress: pm.read(cwd, change), revision: pm.readWithRevision(cwd, change)?.revision ?? null }
    },
    cas({ specDir, cwd, change, expected, mutation }) {
      const pm = getPm(specDir)
      return pm.writeWithRevision(cwd, change, expected, (sqlDb, changeId) => runMutation(sqlDb, changeId, mutation))
    },
    optimistic({ specDir, cwd, change, expected, stage, step, status }) {
      const pm = getPm(specDir)
      const progress = pm.read(cwd, change)
      patchStep(progress, stage, step, status)
      return pm._writeOptimistic(cwd, progress, change, expected)
    },
    /** 门禁窗口型写回：用进入命令时抓的旧快照 + 旧锚落盘（模拟 complete 长门后 _persist） */
    optimisticWithSnapshot({ specDir, cwd, change, expected, snapshot, stage, step, status }) {
      const pm = getPm(specDir)
      const progress = JSON.parse(JSON.stringify(snapshot))
      patchStep(progress, stage, step, status)
      return pm._writeOptimistic(cwd, progress, change, expected)
    },
    uncondWrite({ specDir, cwd, change, stage, step, status }) {
      const pm = getPm(specDir)
      const progress = pm.read(cwd, change)
      patchStep(progress, stage, step, status)
      return pm._write(cwd, progress, change)
    },
    reopen({ specDir, cwd, change, stage, fromStep }) {
      const pm = getPm(specDir)
      return pm.reopenStage(cwd, stage, { fromStep, changeName: change })
    },
    serialize({ specDir, cwd, change }) {
      const pm = getPm(specDir)
      return pm.serializeForSync(cwd, change)
    },
    importPayload({ specDir, cwd, change, payload }) {
      const pm = getPm(specDir)
      return pm.import(cwd, payload, change)
    },
    /** 同一命令多次合法写：无条件写 → 返回 revision 续锚 → _writeOptimistic 连续两次 */
    multiLegalWrites({ specDir, cwd, change }) {
      const pm = getPm(specDir)
      const entry = pm.readWithRevision(cwd, change)
      let anchor = entry.revision
      const p1 = pm.read(cwd, change)
      patchStep(p1, 'brainstorm', 's1', 'completed')
      const w1 = pm._write(cwd, p1, change) // 无条件写（模拟自愈/回填等散落写点）
      if (w1 && w1.ok && w1.revision != null) anchor = w1.revision
      const r2 = pm._writeOptimistic(cwd, pm.read(cwd, change), change, anchor)
      if (r2.ok) anchor = r2.revision
      const p3 = pm.read(cwd, change)
      patchStep(p3, 'brainstorm', 's2', 'completed')
      const r3 = pm._writeOptimistic(cwd, p3, change, anchor)
      return { entry: entry.revision, w1, r2, r3, finalRevision: pm.readWithRevision(cwd, change).revision }
    },
  }

  let queue = Promise.resolve()
  process.on('message', (msg) => {
    queue = queue.then(async () => {
      if (!msg || typeof msg !== 'object') return
      if (msg.op === 'barrier') {
        const label = msg.args && msg.args.label
        // 同步点：先告知父进程「已抵达」，阻塞等父进程释放
        process.send({ barrier: label })
        await new Promise((resolve) => {
          const onMsg = (m) => {
            if (m && m.op === 'release' && m.label === label) {
              process.off('message', onMsg)
              resolve()
            }
          }
          process.on('message', onMsg)
        })
        process.send({ ack: msg.id, result: 'released' })
        return
      }
      if (msg.op === 'release') return // 非阻塞释放消息由 barrier 监听器消费
      try {
        const fn = ops[msg.op]
        if (!fn) throw new Error(`未知 worker op: ${msg.op}`)
        const result = fn(msg.args || {})
        process.send({ ack: msg.id, result })
      } catch (e) {
        process.send({ ack: msg.id, error: String((e && e.message) || e) })
      }
    })
  })
  process.send({ workerReady: true })
}

// ─────────────────────────────────────────────────────────────────────────────
// 父进程侧：worker 句柄（IPC 请求/响应 + 同步点 barrier/release）
// ─────────────────────────────────────────────────────────────────────────────
class CasWorker {
  constructor() {
    this.child = fork(SELF, ['--cas-worker'], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
    this._seq = 0
    this._pending = new Map()
    this._barriers = new Map()
    this.ready = new Promise((resolve) => { this._onReady = resolve })
    this.child.on('message', (m) => {
      if (!m || typeof m !== 'object') return
      if (m.workerReady) { this._onReady(); return }
      if (typeof m.barrier === 'string') {
        const list = this._barriers.get(m.barrier) || []
        this._barriers.delete(m.barrier)
        for (const r of list) r()
        return
      }
      if (typeof m.ack === 'number') {
        const p = this._pending.get(m.ack)
        if (!p) return
        this._pending.delete(m.ack)
        if (m.error) p.reject(new Error(m.error))
        else p.resolve(m.result)
      }
    })
  }

  call(op, args = {}) {
    const id = ++this._seq
    return new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject })
      this.child.send({ id, op, args })
    })
  }

  /** 等子进程抵达同步点 label（不释放）；调用方决定外部操作后 release(label) */
  reached(label) {
    return new Promise((resolve) => {
      const l = this._barriers.get(label) || []
      l.push(resolve)
      this._barriers.set(label, l)
    })
  }

  release(label) { this.child.send({ op: 'release', label }) }

  async close() {
    try { this.child.kill() } catch { /* 已退出忽略 */ }
  }
}

async function spawnWorker() {
  const w = new CasWorker()
  await w.ready
  return w
}

// ─────────────────────────────────────────────────────────────────────────────
// 测试侧 fixture
// ─────────────────────────────────────────────────────────────────────────────
const roots = []
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch { /* 池里句柄占用，最佳努力 */ } } })

function mkRoot(prefix = 'cas-il-') {
  const d = mkdtempSync(join(tmpdir(), prefix))
  roots.push(d)
  mkdirSync(join(d, '.sillyspec'), { recursive: true })
  return d
}

/** 建一个带 brainstorm 两步骤（s1 in-progress / s2 pending）的变更，返回 { cwd, specDir, pm } */
function setupChange(cwd, changeName = 'cas-ch') {
  const specDir = join(cwd, '.sillyspec')
  const pm = new ProgressManager({ specDir })
  pm.init(cwd)
  pm.initChange(cwd, changeName)
  const p = pm.read(cwd, changeName)
  p.stages = {
    brainstorm: {
      status: 'in-progress',
      steps: [
        { name: 's1', status: 'in-progress' },
        { name: 's2', status: 'pending' },
      ],
    },
  }
  pm._write(cwd, p, changeName)
  return { cwd, specDir, pm }
}

function stepStatus(pm, cwd, change, stage, step) {
  const prog = pm.read(cwd, change)
  return (prog.stages[stage]?.steps || []).find((s) => s.name === step)?.status
}

const revOf = (pm, cwd, change) => {
  const r = pm.readWithRevision(cwd, change)
  return r ? r.revision : null
}

// ─────────────────────────────────────────────────────────────────────────────
// 测试（仅非 worker 模式注册）
// ─────────────────────────────────────────────────────────────────────────────
if (!IS_WORKER) {
  test('场景 1·比较前写：B 先写、A 读新锚后写入成功且不丢 B 的推进', { timeout: 60_000 }, async () => {
    const cwd = mkRoot()
    const { specDir, pm } = setupChange(cwd)
    const wA = await spawnWorker()
    const wB = await spawnWorker()
    try {
      const base0 = revOf(pm, cwd, 'cas-ch')
      const b0 = await wB.call('readRev', { specDir, cwd, change: 'cas-ch' })
      const wBRes = await wB.call('cas', {
        specDir, cwd, change: 'cas-ch', expected: b0.revision,
        mutation: { kind: 'step', stage: 'brainstorm', name: 's2', status: 'completed' },
      })
      assert.equal(wBRes.ok, true, 'B 先写成功')
      assert.equal(wBRes.revision, b0.revision + 1)
      const a0 = await wA.call('readRev', { specDir, cwd, change: 'cas-ch' })
      assert.equal(a0.revision, base0 + 1, 'A 读到的是 B 写入之后的新修订号（比较前写）')
      const wARes = await wA.call('cas', {
        specDir, cwd, change: 'cas-ch', expected: a0.revision,
        mutation: { kind: 'step', stage: 'brainstorm', name: 's1', status: 'completed' },
      })
      assert.equal(wARes.ok, true, 'A 用新锚写成功')
      assert.equal(wARes.revision, base0 + 2)
      assert.equal(stepStatus(pm, cwd, 'cas-ch', 'brainstorm', 's1'), 'completed', 'A 的写落盘')
      assert.equal(stepStatus(pm, cwd, 'cas-ch', 'brainstorm', 's2'), 'completed', 'B 的推进保留（未被旧快照覆盖）')
    } finally { await wA.close(); await wB.close() }
  })

  test('场景 2·比较后写：A 读锚后 B 经同步点写入，A 旧锚被拒且 B 的推进保留', { timeout: 60_000 }, async () => {
    const cwd = mkRoot()
    const { specDir, pm } = setupChange(cwd)
    const wA = await spawnWorker()
    const wB = await spawnWorker()
    try {
      const a0 = await wA.call('readRev', { specDir, cwd, change: 'cas-ch' })
      const reachedA = wA.reached('after-a-read')
      const aBarrier = wA.call('barrier', { label: 'after-a-read' })
      await reachedA
      // 同步点已抵达：A 的锚已固定 → B 写入（推进 revision）
      const bRead = await wB.call('readRev', { specDir, cwd, change: 'cas-ch' })
      const bRes = await wB.call('cas', {
        specDir, cwd, change: 'cas-ch', expected: bRead.revision,
        mutation: { kind: 'step', stage: 'brainstorm', name: 's2', status: 'completed' },
      })
      assert.equal(bRes.ok, true, 'B 写入成功')
      wA.release('after-a-read')
      await aBarrier
      // A 在同步点之后用进入时旧锚写 → 必被拒
      const aRes = await wA.call('cas', {
        specDir, cwd, change: 'cas-ch', expected: a0.revision,
        mutation: { kind: 'step', stage: 'brainstorm', name: 's1', status: 'completed' },
      })
      assert.equal(aRes.ok, false, 'A 用旧锚写被拒（同一旧版本最多一方成功）')
      assert.equal(aRes.reason, 'revision_conflict')
      assert.equal(aRes.expectedRevision, a0.revision, '冲突保留 expectedRevision 证据')
      assert.equal(aRes.currentRevision, a0.revision + 1, '冲突保留 currentRevision 证据')
      assert.equal(stepStatus(pm, cwd, 'cas-ch', 'brainstorm', 's2'), 'completed', 'B 的推进保留')
      assert.notEqual(stepStatus(pm, cwd, 'cas-ch', 'brainstorm', 's1'), 'completed', 'A 的旧快照不得写入')
    } finally { await wA.close(); await wB.close() }
  })

  test('场景 3·门禁期间写：complete 长门窗口内外部推进，旧快照 _writeOptimistic 被拒（门前盲刷锚已删）', { timeout: 60_000 }, async () => {
    const cwd = mkRoot()
    const { specDir, pm } = setupChange(cwd)
    const wA = await spawnWorker() // 会话 A：进入 complete 命令后停在门禁窗口（同步点）
    const wB = await spawnWorker() // 会话 B：门禁窗口内推进本变更
    try {
      const snap = await wA.call('snapshot', { specDir, cwd, change: 'cas-ch' })
      const reached = wA.reached('gate-window')
      const barrier = wA.call('barrier', { label: 'gate-window' })
      await reached
      // 门禁窗口内：B 用最新修订号推进（写 archive 态语义：改 current_stage + 步骤）
      const bRead = await wB.call('readRev', { specDir, cwd, change: 'cas-ch' })
      const bRes = await wB.call('cas', {
        specDir, cwd, change: 'cas-ch', expected: bRead.revision,
        mutation: { kind: 'step', stage: 'brainstorm', name: 's2', status: 'completed' },
      })
      assert.equal(bRes.ok, true)
      wA.release('gate-window')
      await barrier
      // A 出闸：用进入时的旧快照 + 旧锚落盘 → 不得吸收 B 的推进
      const aRes = await wA.call('optimisticWithSnapshot', {
        specDir, cwd, change: 'cas-ch', expected: snap.revision, snapshot: snap.progress,
        stage: 'brainstorm', step: 's1', status: 'completed',
      })
      assert.equal(aRes.ok, false, '门禁期外部推进后旧快照被拒')
      assert.equal(aRes.reason, 'revision_conflict')
      assert.equal(aRes.expectedRevision, snap.revision)
      assert.equal(aRes.currentRevision, snap.revision + 1)
      assert.equal(stepStatus(pm, cwd, 'cas-ch', 'brainstorm', 's2'), 'completed', '外部推进保留')
      assert.notEqual(stepStatus(pm, cwd, 'cas-ch', 'brainstorm', 's1'), 'completed', '旧快照未落盘')
    } finally { await wA.close(); await wB.close() }
  })

  test('场景 4·回滚：mutateFn 抛错整笔回滚（子表零写入、revision 不推进）', { timeout: 60_000 }, async () => {
    const cwd = mkRoot()
    const { specDir, pm } = setupChange(cwd)
    const w = await spawnWorker()
    try {
      const rev0 = revOf(pm, cwd, 'cas-ch')
      await assert.rejects(
        () => w.call('cas', {
          specDir, cwd, change: 'cas-ch', expected: rev0,
          mutation: { kind: 'stepThenThrow', stage: 'brainstorm', name: 's1', status: 'completed' },
        }),
        /mutate-boom-after-step/,
        '事务内 mutateFn 抛错上抛（fail-closed）'
      )
      assert.equal(revOf(pm, cwd, 'cas-ch'), rev0, '失败整笔回滚：revision 未推进')
      assert.equal(stepStatus(pm, cwd, 'cas-ch', 'brainstorm', 's1'), 'in-progress', '子表写随事务回滚（零半写）')
      // 回滚后同锚重试（未被他方推进）可成功
      const retry = await w.call('cas', {
        specDir, cwd, change: 'cas-ch', expected: rev0,
        mutation: { kind: 'step', stage: 'brainstorm', name: 's1', status: 'completed' },
      })
      assert.equal(retry.ok, true, '回滚后同锚重试成功')
      assert.equal(retry.revision, rev0 + 1)
    } finally { await w.close() }
  })

  test('场景 5·重新打开（reopen）：reopen 推进 revision，reopen 前的旧锚写入被拒', { timeout: 60_000 }, async () => {
    const cwd = mkRoot()
    const { specDir, pm } = setupChange(cwd)
    // 先把阶段收尾为 completed（reopen 的前提）
    const before = pm.readWithRevision(cwd, 'cas-ch')
    const w1 = pm._writeOptimistic(cwd, {
      ...before.progress,
      stages: {
        brainstorm: {
          status: 'completed',
          steps: [
            { name: 's1', status: 'completed' },
            { name: 's2', status: 'completed' },
          ],
        },
      },
    }, 'cas-ch', before.revision)
    assert.equal(w1.ok, true, '前置：阶段 completed 落盘')
    const staleAnchor = w1.revision

    const wA = await spawnWorker()
    const wB = await spawnWorker()
    try {
      const reopenRes = await wB.call('reopen', { specDir, cwd, change: 'cas-ch', stage: 'brainstorm', fromStep: 2 })
      assert.equal(reopenRes.ok, true, `reopen 成功：${JSON.stringify(reopenRes)}`)
      const revAfterReopen = revOf(pm, cwd, 'cas-ch')
      assert.ok(revAfterReopen > staleAnchor, `reopen 推进 revision：${staleAnchor} → ${revAfterReopen}`)
      // A 持 reopen 前的旧锚写入 → 被拒
      const aRes = await wA.call('cas', {
        specDir, cwd, change: 'cas-ch', expected: staleAnchor,
        mutation: { kind: 'step', stage: 'brainstorm', name: 's1', status: 'completed' },
      })
      assert.equal(aRes.ok, false, 'reopen 后的旧锚写入被拒')
      assert.equal(aRes.reason, 'revision_conflict')
      assert.equal(aRes.currentRevision, revAfterReopen)
      // 用 reopen 后新锚写入成功
      const aRes2 = await wA.call('cas', {
        specDir, cwd, change: 'cas-ch', expected: revAfterReopen,
        mutation: { kind: 'step', stage: 'brainstorm', name: 's1', status: 'completed' },
      })
      assert.equal(aRes2.ok, true, 'reopen 后以新锚写入成功')
    } finally { await wA.close(); await wB.close() }
  })

  test('场景 6·导入（import）：import 无条件推进 revision（不消费 payload 的 revision），旧锚写入被拒', { timeout: 60_000 }, async () => {
    const cwd = mkRoot()
    const { specDir, pm } = setupChange(cwd)
    const wA = await spawnWorker()
    const wB = await spawnWorker()
    try {
      const staleAnchor = revOf(pm, cwd, 'cas-ch')
      const payload = await wB.call('serialize', { specDir, cwd, change: 'cas-ch' })
      assert.equal('revision' in payload.changes[0], false, 'serializeForSync 不输出 revision（平台载荷不新增列）')
      payload.changes[0].revision = 999 // 恶意/陈旧 payload：import 必须无视
      payload.stages = [{ ...(payload.stages[0] || { stage: 'brainstorm', status: 'in-progress' }), status: 'in-progress' }]
      payload.steps = [
        { change_name: 'cas-ch', stage: 'brainstorm', name: 's1', status: 'in-progress', ordering: 0 },
        { change_name: 'cas-ch', stage: 'brainstorm', name: 's2', status: 'pending', ordering: 1 },
      ]
      const imp = await wB.call('importPayload', { specDir, cwd, change: 'cas-ch', payload })
      assert.equal(imp.ok, true, 'import 成功')
      const revAfterImport = revOf(pm, cwd, 'cas-ch')
      assert.equal(revAfterImport, staleAnchor + 1, 'import 同事务无条件 revision+1，不消费 payload 的 999')
      const aRes = await wA.call('cas', {
        specDir, cwd, change: 'cas-ch', expected: staleAnchor,
        mutation: { kind: 'step', stage: 'brainstorm', name: 's1', status: 'completed' },
      })
      assert.equal(aRes.ok, false, 'import 后的旧锚写入被拒')
      assert.equal(aRes.reason, 'revision_conflict')
      assert.equal(aRes.currentRevision, revAfterImport)
    } finally { await wA.close(); await wB.close() }
  })

  test('场景 7·同一命令多次合法写不误拦：无条件写返回 revision 续锚后 _writeOptimistic 连续成功', { timeout: 60_000 }, async () => {
    const cwd = mkRoot()
    const { specDir, pm } = setupChange(cwd)
    const w = await spawnWorker()
    try {
      const r = await w.call('multiLegalWrites', { specDir, cwd, change: 'cas-ch' })
      assert.equal(r.w1 && r.w1.ok, true, '第 1 次无条件写成功并返回 revision')
      assert.equal(r.w1.revision, r.entry + 1, '无条件写返回新修订号')
      assert.equal(r.r2.ok, true, '续锚后第 2 次条件写成功（不被自己刚才的合法写误拒）')
      assert.equal(r.r2.revision, r.entry + 2)
      assert.equal(r.r3.ok, true, '第 3 次条件写继续成功')
      assert.equal(r.r3.revision, r.entry + 3)
      assert.equal(r.finalRevision, r.entry + 3, '最终修订号单调推进 3 次')
      assert.equal(stepStatus(pm, cwd, 'cas-ch', 'brainstorm', 's1'), 'completed')
      assert.equal(stepStatus(pm, cwd, 'cas-ch', 'brainstorm', 's2'), 'completed')
    } finally { await w.close() }
  })

  test('验收·同旧版本最多一方成功：失败方零子表写入，不改动已提交的步骤/审批/批次', { timeout: 60_000 }, async () => {
    const cwd = mkRoot()
    const { specDir, pm } = setupChange(cwd)
    // 先落一份「已提交的」审批 + 批次作为既有数据
    const rev0 = revOf(pm, cwd, 'cas-ch')
    const seed = await (async () => {
      const w = await spawnWorker()
      try {
        return await w.call('cas', {
          specDir, cwd, change: 'cas-ch', expected: rev0,
          mutation: { kind: 'approval', status: 'approved' },
        })
      } finally { await w.close() }
    })()
    assert.equal(seed.ok, true, '前置：审批写入成功')
    const base = seed.revision
    const wA = await spawnWorker()
    const wB = await spawnWorker()
    try {
      // A 成功写：s1 completed + batch total=100
      const aRes = await wA.call('cas', {
        specDir, cwd, change: 'cas-ch', expected: base,
        mutation: { kind: 'step', stage: 'brainstorm', name: 's1', status: 'completed' },
      })
      assert.equal(aRes.ok, true)
      const bRes = await wB.call('cas', {
        specDir, cwd, change: 'cas-ch', expected: base,
        mutation: { kind: 'batch', total: 999 },
      })
      assert.equal(bRes.ok, false, '同旧版本只一方成功（B 冲突）')
      assert.equal(bRes.reason, 'revision_conflict')
      assert.equal(bRes.currentRevision, aRes.revision)
      // 子表零半写：B 的 batch 未写入、A 的 step 保留、既有审批未动
      const db = pm._ensureDB(cwd).getDb()
      const bp = db.prepare('SELECT total FROM batch_progress WHERE change_id = (SELECT id FROM changes WHERE name = ?)').get('cas-ch')
      assert.equal(bp === undefined ? 0 : bp.total, 0, '失败方的 batch_progress 写入未落盘')
      assert.equal(stepStatus(pm, cwd, 'cas-ch', 'brainstorm', 's1'), 'completed', '成功方 step 写入保留')
      const ap = db.prepare('SELECT status, approved_by FROM approvals WHERE change_id = (SELECT id FROM changes WHERE name = ?)').get('cas-ch')
      assert.equal(ap && ap.status, 'approved', '已提交审批未被失败方改动')
      assert.equal(revOf(pm, cwd, 'cas-ch'), aRes.revision, 'revision 只推进一次')
    } finally { await wA.close(); await wB.close() }
  })

  test('验收·两个不同变更独立推进：A 的推进不影响 B 的 expectedRevision 判定', { timeout: 60_000 }, async () => {
    const cwd = mkRoot()
    const { specDir, pm } = setupChange(cwd, 'cas-A')
    pm.initChange(cwd, 'cas-B')
    const pB = pm.read(cwd, 'cas-B')
    pB.stages = { brainstorm: { status: 'in-progress', steps: [{ name: 'b1', status: 'pending' }] } }
    pm._write(cwd, pB, 'cas-B')
    const w = await spawnWorker()
    try {
      const a0 = revOf(pm, cwd, 'cas-A')
      const b0 = revOf(pm, cwd, 'cas-B')
      const wA = await w.call('cas', {
        specDir, cwd, change: 'cas-A', expected: a0,
        mutation: { kind: 'step', stage: 'brainstorm', name: 's1', status: 'completed' },
      })
      assert.equal(wA.ok, true)
      const wB = await w.call('cas', { specDir, cwd, change: 'cas-B', expected: b0, mutation: null })
      assert.equal(wB.ok, true, 'A 的推进不影响 B 的 expectedRevision 判定')
      assert.equal(wB.revision, b0 + 1, 'B 自己独立推进')
      assert.equal(revOf(pm, cwd, 'cas-A'), a0 + 1, 'A 的修订号不被 B 的写影响')
      const wAStale = await w.call('cas', { specDir, cwd, change: 'cas-A', expected: a0, mutation: null })
      assert.equal(wAStale.ok, false, 'A 的旧锚仍被 A 自己的推进判冲突')
      assert.equal(wAStale.currentRevision, a0 + 1)
    } finally { await w.close() }
  })

  test('验收·v9→v10 迁移：旧库打开补 revision 列、存量行 revision=0、旧数据可读；迁移前备份/恢复演练', { timeout: 60_000 }, async () => {
    const cwd = mkRoot()
    const specDir = join(cwd, '.sillyspec')
    const runtimeDir = join(specDir, '.runtime')
    mkdirSync(runtimeDir, { recursive: true })
    const dbPath = join(runtimeDir, 'sillyspec.db')
    // 1. 造 v9 旧库（无 revision 列，changes 有存量行 + steps）
    const legacy = new DatabaseSync(dbPath)
    legacy.exec(`
      CREATE TABLE project (id INTEGER PRIMARY KEY DEFAULT 1, name TEXT NOT NULL, schema_version INTEGER DEFAULT 8, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE changes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, current_stage TEXT DEFAULT 'brainstorm',
        status TEXT DEFAULT 'active', no_worktree INTEGER DEFAULT 0, created_at TEXT NOT NULL, last_active TEXT NOT NULL,
        platform_change_id INTEGER, platform_workspace_id INTEGER, platform_last_sync TEXT, platform_sync_enabled INTEGER DEFAULT 0, owner_session TEXT);
      CREATE TABLE stages (id INTEGER PRIMARY KEY AUTOINCREMENT, change_id INTEGER NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
        stage TEXT NOT NULL, status TEXT DEFAULT 'pending', started_at TEXT, completed_at TEXT, authority TEXT NOT NULL DEFAULT 'cli', preview_evidence TEXT, UNIQUE(change_id, stage));
      CREATE TABLE steps (id INTEGER PRIMARY KEY AUTOINCREMENT, stage_id INTEGER NOT NULL REFERENCES stages(id) ON DELETE CASCADE,
        name TEXT NOT NULL, status TEXT DEFAULT 'pending', output TEXT, completed_at TEXT, ordering INTEGER NOT NULL DEFAULT 0, authority TEXT NOT NULL DEFAULT 'cli');
      CREATE TABLE batch_progress (id INTEGER PRIMARY KEY AUTOINCREMENT, change_id INTEGER NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
        total INTEGER DEFAULT 0, completed INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, skipped INTEGER DEFAULT 0, UNIQUE(change_id));
      CREATE TABLE approvals (id INTEGER PRIMARY KEY AUTOINCREMENT, change_id INTEGER NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
        status TEXT DEFAULT 'not_required', requested_at TEXT, approved_by TEXT, approved_at TEXT, rejection_reason TEXT, UNIQUE(change_id));
    `)
    const now = '2026-12-01T00:00:00.000Z'
    legacy.prepare("INSERT INTO project (id, name, schema_version, created_at, updated_at) VALUES (1, 'legacy', 8, ?, ?)").run(now, now)
    legacy.prepare("INSERT INTO changes (name, current_stage, status, created_at, last_active) VALUES ('legacy-ch', 'execute', 'active', ?, ?)").run(now, now)
    legacy.prepare("INSERT INTO stages (change_id, stage, status) VALUES (1, 'brainstorm', 'completed')").run()
    legacy.prepare("INSERT INTO steps (stage_id, name, status, ordering) VALUES (1, 'l1', 'completed', 0)").run()
    legacy.prepare("INSERT INTO steps (stage_id, name, status, ordering) VALUES (1, 'l2', 'completed', 1)").run()
    legacy.close()
    writeFileSync(`${dbPath}.schema-version`, '9')
    // 迁移前备份（VACUUM INTO）：旧格式快照留档，演练「升级前后各做一次备份」
    const preBackup = join(runtimeDir, 'sillyspec.db.pre-migration.bak')
    const preConn = new DatabaseSync(dbPath)
    preConn.exec(`VACUUM INTO '${preBackup.replace(/\\/g, '/')}'`)
    preConn.close()
    assert.ok(existsSync(preBackup) && statSync(preBackup).size > 0, '迁移前备份（VACUUM INTO）已落盘')

    // 2. 新代码打开 → 自动迁移 v10
    const pm = new ProgressManager({ specDir })
    pm.init(cwd)
    assert.equal(readFileSync(`${dbPath}.schema-version`, 'utf8').trim(), '10', 'schema 戳升到 10')
    const cols = pm._ensureDB(cwd).getDb().prepare('PRAGMA table_info(changes)').all().map((c) => c.name)
    assert.ok(cols.includes('revision'), `changes 表已补 revision 列：${cols.join(',')}`)
    const legacyRow = pm._ensureDB(cwd).getDb().prepare("SELECT revision FROM changes WHERE name = 'legacy-ch'").get()
    assert.equal(legacyRow.revision, 0, '存量行 revision 回填 0（D-006 无版本=0）')

    // 3. 旧数据可读 + 三态之一：无版本存量 → { progress, revision: 0 }
    const rr = pm.readWithRevision(cwd, 'legacy-ch')
    assert.ok(rr, '迁移后旧变更可读')
    assert.equal(rr.revision, 0, '无版本存量按 revision 0 参与 CAS')
    assert.equal(rr.progress.stages.brainstorm.steps.length, 2, '存量步骤保留')
    assert.equal(rr.progress.stages.brainstorm.status, 'completed', '存量阶段状态保留')
    // 存量 revision=0 可被 CAS 正常推进
    const w = pm.writeWithRevision(cwd, 'legacy-ch', 0, () => {})
    assert.equal(w.ok, true)
    assert.equal(w.revision, 1, '存量行按 revision=0 参与 CAS 后推进到 1')

    // 4. 迁移后备份（VACUUM INTO）+ 恢复可读
    const postBackup = join(runtimeDir, 'sillyspec.db.post-migration.bak')
    pm._ensureDB(cwd).getDb().exec(`VACUUM INTO '${postBackup.replace(/\\/g, '/')}'`)
    const restored = new DatabaseSync(postBackup)
    const row = restored.prepare("SELECT name, revision FROM changes WHERE name = 'legacy-ch'").get()
    restored.close()
    assert.equal(row && row.name, 'legacy-ch', '迁移后备份可打开且数据一致')
    assert.equal(row.revision, 1, '备份含最新修订号')

    // 5. .bak 回退路径恢复（新根目录：只有 .bak 无主库 → 自动从 .bak 恢复可读）
    const cwd2 = mkRoot('cas-il-bak-')
    const specDir2 = join(cwd2, '.sillyspec')
    mkdirSync(join(specDir2, '.runtime'), { recursive: true })
    copyFileSync(postBackup, join(specDir2, '.runtime', 'sillyspec.db.bak'))
    const pm2 = new ProgressManager({ specDir: specDir2 })
    const rr2 = pm2.readWithRevision(cwd2, 'legacy-ch')
    assert.ok(rr2, '.bak 回退恢复后旧数据可读')
    assert.equal(rr2.revision, 1, '.bak 恢复后修订号一致')
  })

  test('验收·pre-import 快照恢复：import 生成 pre-import .bak，恢复后回到 import 前状态', { timeout: 60_000 }, async () => {
    const cwd = mkRoot()
    const { specDir, pm } = setupChange(cwd)
    const w = await spawnWorker()
    try {
      const payload = await w.call('serialize', { specDir, cwd, change: 'cas-ch' })
      payload.steps = [
        { change_name: 'cas-ch', stage: 'brainstorm', name: 's1', status: 'completed', ordering: 0 },
        { change_name: 'cas-ch', stage: 'brainstorm', name: 's2', status: 'pending', ordering: 1 },
      ]
      const before = stepStatus(pm, cwd, 'cas-ch', 'brainstorm', 's1')
      const imp = await w.call('importPayload', { specDir, cwd, change: 'cas-ch', payload })
      assert.equal(imp.ok, true)
      assert.equal(stepStatus(pm, cwd, 'cas-ch', 'brainstorm', 's1'), 'completed', 'import 后状态取自 payload')
      assert.ok(existsSync(imp.bakPath), 'import 生成 pre-import 快照')
      // 恢复演练：把 pre-import 快照复制到全新根目录的主库路径 → 新 PM 可读（回到 import 前状态）
      const cwd2 = mkRoot('cas-il-preimport-')
      const db2Path = join(cwd2, '.sillyspec', '.runtime', 'sillyspec.db')
      mkdirSync(join(cwd2, '.sillyspec', '.runtime'), { recursive: true })
      copyFileSync(imp.bakPath, db2Path)
      if (existsSync(`${imp.bakPath}-wal`)) copyFileSync(`${imp.bakPath}-wal`, `${db2Path}-wal`)
      const pm2 = new ProgressManager({ specDir: join(cwd2, '.sillyspec') })
      const rr2 = pm2.readWithRevision(cwd2, 'cas-ch')
      assert.ok(rr2, 'pre-import 快照恢复后可读')
      const s1 = (rr2.progress.stages.brainstorm.steps || []).find((s) => s.name === 's1')
      assert.equal(s1 && s1.status, before, '恢复后回到 import 前状态')
    } finally { await w.close() }
  })

  test('FR-02·readWithRevision 三态可区分：缺行 null / 读失败抛错 / 无版本存量 revision 0', { timeout: 60_000 }, async () => {
    // ① 缺行 → null
    const cwd = mkRoot()
    const { specDir, pm } = setupChange(cwd)
    assert.equal(pm.readWithRevision(cwd, 'no-such-change'), null, '缺行返回 null')
    // ③ 无版本存量 → revision 0：不写 revision 列直接插存量形态行（DEFAULT 0 回填 = 无版本按 0 计）
    const now = '2026-12-01T00:00:00.000Z'
    pm._ensureDB(cwd).getDb().prepare("INSERT INTO changes (name, created_at, last_active) VALUES ('legacy-row', ?, ?)").run(now, now)
    const rr = pm.readWithRevision(cwd, 'legacy-row')
    assert.ok(rr && rr.revision === 0, `无版本存量行按 0 返回（实际 ${rr && rr.revision}）`)
    // ② 读失败 → 抛错（损坏库文件 fail-closed，不伪造版本 0）
    const badRoot = mkRoot('cas-il-bad-')
    const badRuntime = join(badRoot, '.sillyspec', '.runtime')
    mkdirSync(badRuntime, { recursive: true })
    writeFileSync(join(badRuntime, 'sillyspec.db'), 'not a sqlite database file — corrupted on purpose')
    const badPm = new ProgressManager({ specDir: join(badRoot, '.sillyspec') })
    assert.throws(() => badPm.readWithRevision(badRoot, 'cas-ch'), /损坏|无法恢复|not a database/i, '读失败抛错（与缺行 null 可区分）')
  })
}

if (IS_WORKER) {
  await workerMain()
}
