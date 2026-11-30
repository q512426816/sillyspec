/**
 * 2026-11-30-auto-done-stage-completed-guard 回归：run auto --done 必须尊重 stageCompleted:false。
 *
 * 旧实现只判 `!result`——completeStep 在 reopen 尾随 stale（complete.js:776 返回
 * `{stageCompleted:false, staleBlocked:true}`）与等待中等路径返回对象，auto 随之推进下一阶段，
 * validators/阶段完成门整段跳过。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shouldAutoAdvance } from '../src/run/command.js'

test('G1 stale 阻断形态（reopen 尾随 stale 夹具）不推进', () => {
  // 与 complete.js:776 的返回形态一致
  const staleResult = { stageCompleted: false, currentIdx: 2, nextPendingIdx: -1, staleBlocked: true }
  assert.equal(shouldAutoAdvance(staleResult), false)
})

test('G2 等待中形态不推进', () => {
  assert.equal(shouldAutoAdvance({ stageCompleted: false, hasWaiting: true }), false)
})

test('G3 正常完成推进', () => {
  assert.equal(shouldAutoAdvance({ stageCompleted: true }), true)
})

test('G4 null/undefined/旧形态：空值不推进，缺字段按完成兼容', () => {
  assert.equal(shouldAutoAdvance(null), false)
  assert.equal(shouldAutoAdvance(undefined), false)
  assert.equal(shouldAutoAdvance({}), true, '旧形态无 stageCompleted 字段 → 按完成推进（零回归）')
  assert.equal(shouldAutoAdvance({ stageCompleted: undefined }), true)
})
