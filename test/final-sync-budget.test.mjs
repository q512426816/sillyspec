/**
 * 2026-11-30-final-sync-budget 回归：pending marker 的验证性同步受固定总预算约束。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { writeFinalSyncMarker, consumeFinalSyncMarkers, FINAL_SYNC_VERIFY_BUDGET_MS } from '../src/final-sync.js'

const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'final-budget-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function markerCount(cwd) {
  try { return readdirSync(join(cwd, '.sillyspec', '.runtime', 'temp', 'final-sync')).length } catch { return 0 }
}

test('S1 挂起同步：verifyBudgetMs 到点收敛并按失败清理（不拖死主命令）', async () => {
  const cwd = mk()
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  await writeFinalSyncMarker(cwd, {}, 'c1', 'pending')
  assert.ok(markerCount(cwd) > 0, '前置 marker 已写')
  const t0 = Date.now()
  await consumeFinalSyncMarkers(cwd, {}, {
    ttl: 0, // 立即进入验证路径
    verifyBudgetMs: 60,
    syncImpl: () => new Promise((res) => setTimeout(() => res({ treeOk: true }), 5000)), // 慢同步
  })
  const elapsed = Date.now() - t0
  assert.ok(elapsed < 2000, `总预算应收敛（实际 ${elapsed}ms）`)
  assert.equal(markerCount(cwd), 0, '超预算按失败补报后清理 marker')
  assert.equal(FINAL_SYNC_VERIFY_BUDGET_MS, 45_000, '默认预算常量')
})

test('S2 快路径：treeOk=true 静默清理', async () => {
  const cwd = mk()
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  await writeFinalSyncMarker(cwd, {}, 'c2', 'pending')
  await consumeFinalSyncMarkers(cwd, {}, { ttl: 0, verifyBudgetMs: 5000, syncImpl: async () => ({ treeOk: true }) })
  assert.equal(markerCount(cwd), 0, '成功路径清理 marker')
})
