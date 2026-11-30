/**
 * 2026-11-30-failsoft-undef-fixes FR-04 回归：bindSyncNoiseFromCwd 平台指针在场时
 * marker 目录绑定为 specRoot/.runtime。
 *
 * 旧实现 existsSync 未导入 → bindSyncNoiseFromCwd 首行 ReferenceError 进 catch →
 * 恒回落 join(cwd,'.sillyspec','.runtime')——平台接管仓的跨进程噪音闸串不到
 * specRoot，去重窗口形同虚设。补导入后按指针绑定。
 * 可观测面：syncConnectionWarn 首报开窗即落 marker（_writeMute → _markerPath）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  bindSyncNoiseFromCwd, syncConnectionWarn, _resetSyncNoiseForTest,
} from '../src/sync-noise.js'

const tmpRoots = []
function mkTmp(prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix))
  tmpRoots.push(d)
  return d
}
function cleanup() {
  for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows 句柄 */ } }
}
// env 纪律：SILLYSPEC_DEBUG_SYNC 在场时 syncConnectionWarn 早退不落 marker，用例会假红
function cleanEnv() {
  const saved = process.env.SILLYSPEC_DEBUG_SYNC
  delete process.env.SILLYSPEC_DEBUG_SYNC
  return () => { if (saved !== undefined) process.env.SILLYSPEC_DEBUG_SYNC = saved }
}

test('平台指针在场且含 specRoot：marker 落 specRoot/.runtime', () => {
  const restore = cleanEnv()
  try {
    const cwd = mkTmp('snb-p-')
    const specRoot = mkTmp('snb-s-')
    writeFileSync(join(cwd, '.sillyspec-platform.json'), JSON.stringify({ specRoot }))
    _resetSyncNoiseForTest()
    bindSyncNoiseFromCwd(cwd)
    const printed = syncConnectionWarn('[sync] 推送失败 → 404')
    assert.equal(printed, true, '首报失败行应可见')
    const marker = join(specRoot, '.runtime', 'sync-noise-mute.json')
    assert.ok(existsSync(marker), `marker 应落 specRoot/.runtime（期望 ${marker}）`)
    const m = JSON.parse(readFileSync(marker, 'utf8'))
    assert.equal(typeof m.mutedUntil, 'number', 'marker 含 mutedUntil 窗口戳')
    assert.ok(!existsSync(join(cwd, '.sillyspec', '.runtime', 'sync-noise-mute.json')), '本地目录不应再有 marker')
  } finally { restore() }
})

test('指针缺失：回落本地 .sillyspec/.runtime（既有 fail-soft 语义零回归）', () => {
  const restore = cleanEnv()
  try {
    const cwd = mkTmp('snb-l-')
    _resetSyncNoiseForTest()
    bindSyncNoiseFromCwd(cwd)
    syncConnectionWarn('[sync] 推送失败 → 404')
    assert.ok(existsSync(join(cwd, '.sillyspec', '.runtime', 'sync-noise-mute.json')), '无指针时 marker 落本地目录')
  } finally { restore() }
})

test('坏指针（非法 JSON）：同样回落本地目录', () => {
  const restore = cleanEnv()
  try {
    const cwd = mkTmp('snb-b-')
    writeFileSync(join(cwd, '.sillyspec-platform.json'), '{broken')
    _resetSyncNoiseForTest()
    bindSyncNoiseFromCwd(cwd)
    syncConnectionWarn('[sync] 推送失败 → 404')
    assert.ok(existsSync(join(cwd, '.sillyspec', '.runtime', 'sync-noise-mute.json')), '坏指针 marker 落本地目录')
  } finally { restore() }
})

process.on('exit', cleanup)
