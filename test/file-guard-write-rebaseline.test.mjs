/**
 * 2026-11-30-file-guard-write-rebaseline 回归：写后基线推进。
 *
 * 旧实现基线只在 Read 记录：PreToolUse 放行第一次 Edit 后基线不推进，第二次 Edit 必被判
 * stale-read exit 2（逼重读数千行文档）。写后重记基线后同会话连续编辑不再误拦；而
 * 「读后被他人改写」的窗口仍由旧基线拦截（保护不降级）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { recordRead, recordWrite, checkBeforeWrite } from '../src/file-guard.js'

const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'file-guard-rebase-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function fixture() {
  const root = mk()
  const specRoot = join(root, '.sillyspec')
  mkdirSync(join(specRoot, 'changes', 'c1'), { recursive: true })
  const filePath = join(specRoot, 'changes', 'c1', 'design.md')
  return { specRoot, filePath }
}

test('W1 写后重记：Read→Edit1→Edit2 连续编辑不被拦', () => {
  const { specRoot, filePath } = fixture()
  const sessionId = 's1'
  writeFileSync(filePath, 'v1\n')
  assert.deepEqual(recordRead({ specRoot, sessionId, filePath }), { recorded: true })
  assert.equal(checkBeforeWrite({ specRoot, sessionId, filePath }).block, false, '首次写放行')

  // 模拟 Edit1 落盘（此时尚未重记 → 旧基线应仍能拦外部改写）
  writeFileSync(filePath, 'v2\n')
  assert.equal(checkBeforeWrite({ specRoot, sessionId, filePath }).block, true, '未重记前仍按旧基线判 stale（保护在）')

  // 模拟 PostToolUse(Edit) 写后重记（本变更新增）
  assert.equal(recordWrite({ specRoot, sessionId, filePath }).recorded, true)
  assert.equal(checkBeforeWrite({ specRoot, sessionId, filePath }).block, false, '写后重记 → 第二次编辑放行')

  // 再一轮：Edit2 落盘 → 重记 → 放行
  writeFileSync(filePath, 'v3\n')
  assert.equal(recordWrite({ specRoot, sessionId, filePath }).recorded, true)
  assert.equal(checkBeforeWrite({ specRoot, sessionId, filePath }).block, false, '连续编辑持续放行')
})

test('W2 读后被外部改写：仍被 stale-read 拦截（保护不降级）', () => {
  const { specRoot, filePath } = fixture()
  const sessionId = 's2'
  writeFileSync(filePath, 'local-v1\n')
  assert.equal(recordRead({ specRoot, sessionId, filePath }).recorded, true)
  writeFileSync(filePath, 'other-agent-v2\n') // 他方改写，本会话未写后重记
  const r = checkBeforeWrite({ specRoot, sessionId, filePath })
  assert.equal(r.block, true, '外部改写必须拦截')
  assert.equal(r.reason, 'stale-read')
})

test('W3 非监控面/不可读：recordWrite fail-open 不记', () => {
  const { specRoot, filePath } = fixture()
  const missing = join(specRoot, 'changes', 'c1', 'nope.md')
  assert.equal(recordWrite({ specRoot, sessionId: 's3', filePath: missing }).recorded, false)
  const outside = join(specRoot, '..', 'outside.md')
  writeFileSync(outside, 'x\n')
  assert.equal(recordWrite({ specRoot, sessionId: 's3', filePath: outside }).recorded, false, 'specRoot 外不监控')
})
