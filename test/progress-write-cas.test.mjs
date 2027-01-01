/**
 * 2026-11-30-complete-write-cas 回归（2026-12-28-mm-t2-progress-cas T2 适配新 CAS API）：
 * 长门写回版本 CAS（防旧快照覆盖并行推进）。
 *
 * 旧行为：completeStep 用入口旧快照全量 UPSERT 写回——A 持快照的分钟级实测窗口内 B 推进了
 * 其它步骤，A 写回时把 B 的推进回滚（现有防护只覆盖「同一步重复完成」）。
 *
 * 2026-12-28 T2 起版本锚由「事务外重读 last_local_modified_ts 比较」改为「同一事务内
 * changes.revision 条件更新」（writeWithRevision / _write 条件分支）；_writeOptimistic
 * 保留为兼容包装，expectedRevision 命中返回 { ok:true, revision, ts }，不符返回同一冲突对象。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ProgressManager } from '../src/progress.js'

const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'write-cas-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function setup() {
  const cwd = mk()
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  const pm = new ProgressManager({ specDir: join(cwd, '.sillyspec') })
  pm.init(cwd)
  pm.initChange(cwd, 'cas-change')
  const p = pm.read(cwd, 'cas-change')
  p.stages = {
    brainstorm: { status: 'in-progress', steps: [
      { name: 's1', status: 'in-progress' },
      { name: 's2', status: 'pending' },
    ] },
  }
  pm._write(cwd, p, 'cas-change')
  return { cwd, pm, snapshot: pm.read(cwd, 'cas-change') }
}

test('C1 A 旧锚写入被拒：B 的推进保留、A 的快照不落盘', () => {
  const { cwd, pm } = setup()
  // A 进入命令：持快照 + 修订号锚（readWithRevision 同快照取 progress 与 revision）
  const { progress: pA, revision: anchorA } = pm.readWithRevision(cwd, 'cas-change')
  assert.equal(typeof pm._writeOptimistic, 'function', '_writeOptimistic 兼容包装存在')
  assert.equal(typeof anchorA, 'number', '进入时修订号锚为数字')

  // B（另一会话）在自己的窗口里推进 s2（无条件写自动推进 revision）
  const pmB = new ProgressManager({ specDir: join(cwd, '.sillyspec') })
  const pB = pmB.read(cwd, 'cas-change')
  pB.stages.brainstorm.steps[1].status = 'completed'
  const wB = pmB._write(cwd, pB, 'cas-change')
  assert.equal(wB.ok, true, 'B 的无条件写成功')
  assert.equal(wB.revision, anchorA + 1, 'B 写后修订号 = A 锚 + 1')

  // A 长门结束，按自己的旧快照把 s1 标完成并写回（带旧修订号锚 → 条件分支未命中）
  pA.stages.brainstorm.steps[0].status = 'completed'
  const r = pm._writeOptimistic(cwd, pA, 'cas-change', anchorA)
  assert.equal(r.ok, false, '修订号变化必须拒绝覆盖')
  assert.equal(r.reason, 'revision_conflict', '冲突原因为 revision_conflict')
  assert.equal(r.expectedRevision, anchorA, '冲突对象保留 expectedRevision 证据')
  assert.equal(r.currentRevision, anchorA + 1, '冲突对象保留 currentRevision 证据')

  const after = pm.read(cwd, 'cas-change')
  const s = (n) => after.stages.brainstorm.steps.find((x) => x.name === n)
  assert.equal(s('s2').status, 'completed', 'B 的推进必须保留')
  assert.notEqual(s('s1').status, 'completed', 'A 的旧快照不得写入')
})

test('C2 同命令写后新锚续用：以返回的 revision 再次乐观写成功', () => {
  const { cwd, pm } = setup()
  const { progress: fresh, revision: rev0 } = pm.readWithRevision(cwd, 'cas-change')
  fresh.stages.brainstorm.steps[0].status = 'completed'
  const r1 = pm._writeOptimistic(cwd, fresh, 'cas-change', rev0)
  assert.equal(r1.ok, true)
  assert.equal(r1.revision, rev0 + 1, '返回写后新修订号')
  assert.ok(r1.ts, '兼容字段 ts（写后 last_local_modified_ts）在场')
  const { progress: fresh2, revision: rev1 } = pm.readWithRevision(cwd, 'cas-change')
  assert.equal(rev1, r1.revision, '读回修订号与写后返回一致')
  const r2 = pm._writeOptimistic(cwd, fresh2, 'cas-change', r1.revision)
  assert.equal(r2.ok, true, '以新锚续写不被误拒')
})
