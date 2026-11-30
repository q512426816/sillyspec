/**
 * 2026-11-30-complete-write-cas 回归：长门写回版本 CAS（防旧快照覆盖并行推进）。
 *
 * 旧行为：completeStep 用入口旧快照全量 UPSERT 写回——A 持快照的分钟级实测窗口内 B 推进了
 * 其它步骤，A 写回时把 B 的推进回滚（现有防护只覆盖「同一步重复完成」）。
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
  // A 进入命令：持快照 + 锚
  const pA = pm.read(cwd, 'cas-change')
  assert.equal(typeof pm.readChangeModifiedTs, 'function', 'readChangeModifiedTs 存在')
  assert.equal(typeof pm._writeOptimistic, 'function', '_writeOptimistic 存在')
  const anchorA = pm.readChangeModifiedTs(cwd, 'cas-change')
  assert.ok(anchorA, '进入时锚非空')

  // B（另一会话）在自己的窗口里推进 s2
  const pmB = new ProgressManager({ specDir: join(cwd, '.sillyspec') })
  const pB = pmB.read(cwd, 'cas-change')
  pB.stages.brainstorm.steps[1].status = 'completed'
  pmB._write(cwd, pB, 'cas-change')

  // A 长门结束，按自己的旧快照把 s1 标完成并写回
  pA.stages.brainstorm.steps[0].status = 'completed'
  const r = pm._writeOptimistic(cwd, pA, 'cas-change', anchorA)
  assert.equal(r.ok, false, '锚变化必须拒绝覆盖')
  assert.ok(r.currentTs && String(r.currentTs) !== String(anchorA), '返回当前锚供诊断')

  const after = pm.read(cwd, 'cas-change')
  const s = (n) => after.stages.brainstorm.steps.find((x) => x.name === n)
  assert.equal(s('s2').status, 'completed', 'B 的推进必须保留')
  assert.notEqual(s('s1').status, 'completed', 'A 的旧快照不得写入')
})

test('C2 同命令写后新锚续用：重读后再次乐观写成功', () => {
  const { cwd, pm } = setup()
  const fresh = pm.read(cwd, 'cas-change')
  fresh.stages.brainstorm.steps[0].status = 'completed'
  const r1 = pm._writeOptimistic(cwd, fresh, 'cas-change', pm.readChangeModifiedTs(cwd, 'cas-change'))
  assert.equal(r1.ok, true)
  assert.ok(r1.ts, '返回写后新锚')
  const r2 = pm._writeOptimistic(cwd, pm.read(cwd, 'cas-change'), 'cas-change', r1.ts)
  assert.equal(r2.ok, true, '以新锚续写不被误拒')
})
