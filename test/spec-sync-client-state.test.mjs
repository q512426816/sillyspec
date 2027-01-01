/**
 * 客户端确认基线状态机单测（2026-12-28-mm-t4-sync-client / FR-02/03/04/05）
 *
 * 覆盖：
 * - 确认基线持久化：原子写/损坏回退/仅回执前移
 * - reconcileVersionsFromManifest：仅 hash 相同时补 version
 * - 三方差异：证据规则/follower/delete 守卫/rename/两道护栏
 * - applyReceipt：逐项前移/幂等/单调/部分成功
 * - legacyReceipt 旧响应降级与冲突映射 + parseReceipt/toProtocolPayload 协议 seam
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import {
  CONFIRMED_BASELINE_FILENAME,
  CONFIRMED_BASELINE_SCHEMA_VERSION,
  loadConfirmedBaseline,
  saveConfirmedBaseline,
  classifyPathChange,
  buildConflictEntry,
  computeClientOps,
  reconcileVersionsFromManifest,
  applyReceipt,
  toProtocolPayload,
  parseReceipt,
  legacyReceipt,
} from '../src/spec-sync-client.js'

const sha = (s) => createHash('sha256').update(s).digest('hex')

const tmpRoots = []
function makeSpecRoot(label) {
  const fx = mkdtempSync(join(tmpdir(), `sillyspec-syclient-${label}-${process.pid}-`))
  tmpRoots.push(fx)
  const specRoot = join(fx, '.sillyspec')
  mkdirSync(join(specRoot, 'changes', 'c1'), { recursive: true })
  return specRoot
}
test.after(() => {
  for (const t of tmpRoots) {
    try { rmSync(t, { recursive: true, force: true }) } catch { /* best-effort */ }
  }
})

const local = (path, hash, content = 'x') => ({
  path, hash, mtime: 1, absPath: path, buf: Buffer.from(content),
})

// ─────────────────────────────────────────────────────────────
// FR-02 确认基线持久化
// ─────────────────────────────────────────────────────────────

test('确认基线持久化：原子写/损坏回退/仅回执前移', () => {
  const specRoot = makeSpecRoot('persist')
  // 缺失 → valid:false
  const missing = loadConfirmedBaseline(specRoot)
  assert.equal(missing.valid, false)
  assert.equal(missing.reason, 'missing')

  // 保存 → 原子写落盘 → load 可读
  saveConfirmedBaseline(specRoot, { entries: { 'docs/a.md': { hash: 'H1', version: 2, confirmed_at: '2027-01-01T00:00:00.000Z', source: 'receipt' } } })
  const after = loadConfirmedBaseline(specRoot)
  assert.equal(after.valid, true)
  assert.equal(after.entries['docs/a.md'].hash, 'H1')
  assert.equal(after.entries['docs/a.md'].version, 2)
  const statePath = join(specRoot, '.runtime', 'state', CONFIRMED_BASELINE_FILENAME)
  assert.ok(existsSync(statePath), '状态文件落在 .runtime/state/')
  const parsed = JSON.parse(readFileSync(statePath, 'utf8'))
  assert.equal(parsed.schemaVersion, CONFIRMED_BASELINE_SCHEMA_VERSION)
  assert.ok(typeof parsed.updated_at === 'string')

  // 损坏 → valid:false + 本次不改写坏文件
  writeFileSync(statePath, '{bad-json', 'utf8')
  const corrupt = loadConfirmedBaseline(specRoot)
  assert.equal(corrupt.valid, false)
  assert.equal(corrupt.reason, 'corrupt')
  assert.equal(readFileSync(statePath, 'utf8'), '{bad-json', '读取损坏基线不改写旧文件')

  // 下次成功写入前留证备份损坏原文，再原子覆写
  saveConfirmedBaseline(specRoot, { entries: { 'docs/b.md': { hash: 'H2', version: 1, confirmed_at: '2027-01-01T00:00:00.000Z', source: 'receipt' } } })
  const tempDir = join(specRoot, '.runtime', 'temp')
  const backups = existsSync(tempDir) ? readdirSync(tempDir).filter((f) => f.startsWith('spec-sync-confirmed-baseline.corrupt-')) : []
  assert.equal(backups.length, 1, '损坏原文备份到 temp/corrupt-<ts>.json')
  assert.equal(readFileSync(join(tempDir, backups[0]), 'utf8'), '{bad-json')
  const reloaded = loadConfirmedBaseline(specRoot)
  assert.equal(reloaded.valid, true)
  assert.equal(reloaded.entries['docs/b.md'].hash, 'H2')

  // 仅回执前移：manifest 显示 hash 变化不影响已存条目（不由 manifest 直接推进）
  const manifest = { 'docs/b.md': { hash: 'SERVER-NEW', version: 9, exists: true } }
  const rec = reconcileVersionsFromManifest(reloaded, manifest)
  assert.equal(rec.updated.length, 0, 'server hash 不同不补 version')
  assert.equal(rec.baseline.entries['docs/b.md'].hash, 'H2')
  assert.equal(rec.baseline.entries['docs/b.md'].version, 1)
})

test('reconcileVersionsFromManifest：仅 hash 相同时补 version', () => {
  const base = {
    entries: {
      'docs/a.md': { hash: 'H1', version: null, confirmed_at: 't', source: 'legacy' },
      'docs/b.md': { hash: 'H2', version: 3, confirmed_at: 't', source: 'receipt' },
      'docs/c.md': { hash: 'H3', version: 1, confirmed_at: 't', source: 'receipt' },
    },
  }
  const manifest = {
    'docs/a.md': { hash: 'H1', version: 5, exists: true },
    'docs/b.md': { hash: 'H2', version: 4, exists: true },
    'docs/c.md': { hash: 'DIFFERENT', version: 7, exists: true },
    'docs/d.md': { hash: 'H4', version: 1, exists: true },
  }
  const r = reconcileVersionsFromManifest(base, manifest)
  assert.equal(r.baseline.entries['docs/a.md'].version, 5, 'hash 相同补 version')
  assert.equal(r.baseline.entries['docs/a.md'].source, 'reconcile')
  assert.equal(r.baseline.entries['docs/b.md'].version, 4, 'hash 相同更新 version')
  assert.equal(r.baseline.entries['docs/c.md'].version, 1, 'hash 不同不动')
  assert.equal(r.baseline.entries['docs/d.md'], undefined, '不新增未确认条目')
  assert.deepEqual(r.updated.sort(), ['docs/a.md', 'docs/b.md'])
})

// ─────────────────────────────────────────────────────────────
// FR-03 三方差异
// ─────────────────────────────────────────────────────────────

test('三方差异：证据规则/follower/delete 守卫/rename/两道护栏', () => {
  const H = (s) => sha(s)
  const b = (hash, version = 1) => ({ hash, version, confirmed_at: 't', source: 'receipt' })
  const sv = (hash, version = 1, exists = true) => ({ hash, version, exists })
  const lc = (pb, hash) => ({ hash, path: pb, mtime: 1, absPath: pb, buf: Buffer.from('x') })

  // classifyPathChange 基础形态
  assert.equal(classifyPathChange({ base: b('A'), local: lc('p', 'A'), server: sv('A') }).kind, 'noop')
  assert.equal(classifyPathChange({ base: b('A'), local: lc('p', 'B'), server: sv('A') }).kind, 'local-only')
  assert.equal(classifyPathChange({ base: b('A'), local: lc('p', 'A'), server: sv('B') }).kind, 'remote-only')
  assert.equal(classifyPathChange({ base: b('A'), local: lc('p', 'B'), server: sv('B') }).kind, 'both-same')
  assert.equal(classifyPathChange({ base: b('A'), local: lc('p', 'B'), server: sv('C') }).kind, 'divergence')
  assert.equal(classifyPathChange({ base: null, local: lc('p', 'B'), server: null }).kind, 'local-add')
  assert.equal(classifyPathChange({ base: b('A'), local: null, server: sv('A') }).kind, 'local-delete')
  assert.equal(classifyPathChange({ base: b('A'), local: lc('p', 'A'), server: null }).kind, 'remote-delete')
  assert.equal(classifyPathChange({ base: b('A'), local: null, server: sv('B') }).kind, 'divergence')
  assert.equal(classifyPathChange({ base: b('A'), local: lc('p', 'B'), server: null }).kind, 'divergence')
  assert.equal(classifyPathChange({ base: null, local: lc('p', 'B'), server: sv('C') }).kind, 'unknown-base')

  // computeClientOps：以确认基线为锚生成带证据的 ops
  const entries = {
    'changes/c1/a.md': b('A1', 2),
    'changes/c1/gone.md': b('G1', 3),
    'changes/c1/keep.md': b('K1', 1),
    'changes/c1/both.md': b('B1', 4),
    'changes/c1/div.md': b('D1', 5),
    'changes/c1/remdel.md': b('R1', 6),
    'changes/c1/rename-old.md': b('RN', 7),
  }
  const locals = [
    lc('changes/c1/a.md', 'A2'),      // local-only → update
    lc('changes/c1/keep.md', 'K1'),   // noop
    lc('changes/c1/both.md', 'B2'),   // both-same
    lc('changes/c1/div.md', 'D2'),    // divergence
    lc('changes/c1/remdel.md', 'R1'), // remote-delete
    lc('changes/c1/rename-new.md', 'RN'), // rename 新路径
    lc('changes/c1/new.md', 'N1'),    // local-add
  ]
  const manifest = {
    'changes/c1/a.md': sv('A1', 2),
    'changes/c1/keep.md': sv('K1', 1),
    'changes/c1/both.md': sv('B2', 4),
    'changes/c1/div.md': sv('D3', 8),
    'changes/c1/remdel.md': sv('R1', 6, false), // 软删
    'changes/c1/rename-old.md': sv('RN', 7),
    'changes/c1/gone.md': sv('G1', 3),
  }
  const r = computeClientOps({ confirmedBaseline: { entries }, serverManifest: manifest, localFiles: locals })

  // local-only → update 带 base_hash / hash / base_version
  const upd = r.ops.find((o) => o.op === 'update' && o.path === 'changes/c1/a.md')
  assert.ok(upd, 'local-only 生成 update')
  assert.equal(upd.base_hash, 'A1', 'base_hash 取确认基线 hash')
  assert.equal(upd.hash, 'A2', 'hash 是待写入新内容 hash')
  assert.equal(upd.base_version, 2)
  assert.notEqual(upd.base_hash, upd.hash, 'base_hash 与 hash 分列')

  // remote-only：他端推进不冒领（不生成 update）
  assert.equal(r.ops.some((o) => o.path === 'changes/c1/keep.md'), false)
  const keepDec = r.decisions.find((d) => d.path === 'changes/c1/keep.md')
  assert.equal(keepDec.kind, 'noop')

  // both-same：不出 op，判定供收敛
  assert.equal(r.ops.some((o) => o.path === 'changes/c1/both.md'), false)
  assert.equal(r.decisions.find((d) => d.path === 'changes/c1/both.md').kind, 'both-same')

  // divergence：不出 op，出冲突条目带共同基线
  assert.equal(r.ops.some((o) => o.path === 'changes/c1/div.md'), false)
  const divC = r.conflicts.find((c) => c.path === 'changes/c1/div.md')
  assert.ok(divC, 'divergence 产生冲突条目')
  assert.deepEqual(divC.common_baseline, { base_hash: 'D1', base_version: 5 })
  assert.equal(divC.local_hash, 'D2')
  assert.equal(divC.server_hash, 'D3')
  assert.equal(divC.server_version, 8)
  assert.equal(divC.reason, 'divergence')

  // local-delete：确认基线含路径 → 生成 delete
  const del = r.ops.find((o) => o.op === 'delete' && o.path === 'changes/c1/gone.md')
  assert.ok(del, '基线有、本地无 → delete')
  assert.equal(del.base_version, 3)

  // remote-delete：不生成 add 复活 / 不自动删本地
  assert.equal(r.ops.some((o) => o.path === 'changes/c1/remdel.md'), false)
  assert.equal(r.decisions.find((d) => d.path === 'changes/c1/remdel.md').kind, 'remote-delete')

  // rename：服务器旧路径与本地新路径 hash 匹配
  const rn = r.ops.find((o) => o.op === 'rename')
  assert.ok(rn, 'rename 生成 op')
  assert.equal(rn.path, 'changes/c1/rename-old.md')
  assert.equal(rn.new_path, 'changes/c1/rename-new.md')
  assert.equal(rn.base_version, 7)
  assert.ok(!r.ops.some((o) => o.op === 'add' && o.path === 'changes/c1/rename-new.md'), 'rename 新路径不重复 add')

  // local-add
  const add = r.ops.find((o) => o.op === 'add' && o.path === 'changes/c1/new.md')
  assert.ok(add, '本地有、服务器无 → add')
  assert.equal(add.base_version, 0)
  assert.equal(add.base_hash, null)

  // 无基线 delete 守卫：服务器独有路径且基线无条目 → 不生成 delete
  const rGuard = computeClientOps({
    confirmedBaseline: { entries: { 'changes/c1/a.md': b('A1', 1) } },
    serverManifest: {
      'changes/c1/a.md': sv('A1', 1),
      'changes/c1/server-only.md': sv('SO', 2),
    },
    localFiles: [lc('changes/c1/a.md', 'A1')],
  })
  assert.equal(rGuard.ops.some((o) => o.op === 'delete'), false, '无基线证据不生成 delete')

  // local.yaml 排除残留例外：基线无条目也生成 delete
  const rLocalYaml = computeClientOps({
    confirmedBaseline: { entries: { 'changes/c1/a.md': b('A1', 1) } },
    serverManifest: {
      'changes/c1/a.md': sv('A1', 1),
      'local.yaml': sv('TOK', 3),
    },
    localFiles: [lc('changes/c1/a.md', 'A1')],
  })
  assert.ok(rLocalYaml.ops.some((o) => o.op === 'delete' && o.path === 'local.yaml'), 'local.yaml 残留例外照常 delete')

  // 平台已审候选不复活
  const rProp = computeClientOps({
    confirmedBaseline: { entries: { 'changes/c1/a.md': b('A1', 1) } },
    serverManifest: {
      'changes/c1/a.md': sv('A1', 1),
      'knowledge/proposed/p1.md': { hash: 'P1', version: 1, exists: false },
    },
    localFiles: [lc('changes/c1/a.md', 'A1'), lc('knowledge/proposed/p1.md', 'P1')],
  })
  assert.equal(rProp.ops.some((o) => o.op === 'add' && o.path === 'knowledge/proposed/p1.md'), false, '平台软删候选不复活')

  // 两道 fail-closed 护栏
  const rEmpty = computeClientOps({
    confirmedBaseline: { entries: {} },
    serverManifest: { 'changes/c1/a.md': sv('A1', 1) },
    localFiles: [], // 本地空树
  })
  assert.equal(rEmpty.ops.length, 0, '空树护栏：零 ops')
  const rChanges = computeClientOps({
    confirmedBaseline: { entries: {} },
    serverManifest: { 'changes/c1/a.md': sv('A1', 1) },
    localFiles: [lc('docs/other.md', 'O1')], // 本地无 changes/ 文件
  })
  assert.equal(rChanges.ops.length, 0, 'changes/ 整删护栏：零 ops')
})

test('buildConflictEntry：冲突条目携带可恢复共同基线', () => {
  const e = buildConflictEntry('docs/a.md', {
    base: { hash: 'B', version: 2 },
    local: { hash: 'L' },
    server: { hash: 'S', version: 5, exists: true },
  })
  assert.deepEqual(e, {
    path: 'docs/a.md',
    common_baseline: { base_hash: 'B', base_version: 2 },
    local_hash: 'L',
    server_hash: 'S',
    server_version: 5,
    reason: 'divergence',
  })
})

// ─────────────────────────────────────────────────────────────
// FR-04 applyReceipt
// ─────────────────────────────────────────────────────────────

test('applyReceipt：逐项前移/幂等/单调/部分成功', () => {
  const base = {
    entries: {
      'docs/a.md': { hash: 'A1', version: 2, confirmed_at: 't0', source: 'receipt' },
      'docs/b.md': { hash: 'B1', version: 3, confirmed_at: 't0', source: 'receipt' },
      'docs/c.md': { hash: 'C1', version: 4, confirmed_at: 't0', source: 'receipt' },
    },
  }
  const sentOps = [
    { op: 'update', path: 'docs/a.md', hash: 'A2', base_hash: 'A1', base_version: 2 },
    { op: 'update', path: 'docs/b.md', hash: 'B2', base_hash: 'B1', base_version: 3 },
    { op: 'update', path: 'docs/c.md', hash: 'C2', base_hash: 'C1', base_version: 4 },
  ]
  const receipt = {
    items: [
      { path: 'docs/a.md', op: 'update', status: 'confirmed', hash: 'A2', version: 5 },
      { path: 'docs/b.md', op: 'update', status: 'conflict', hash: 'B2', version: 9, base_hash: 'B1', server_hash: 'BX', reason: 'base_version_mismatch' },
      { path: 'docs/c.md', op: 'update', status: 'skipped', hash: 'C2', version: null },
    ],
    conflict: true,
    platform_deleted: [],
  }
  const r1 = applyReceipt(base, receipt, sentOps, { at: 't1' })
  // confirmed 前移
  assert.equal(r1.baseline.entries['docs/a.md'].hash, 'A2')
  assert.equal(r1.baseline.entries['docs/a.md'].version, 5)
  assert.equal(r1.baseline.entries['docs/a.md'].source, 'receipt')
  assert.equal(r1.baseline.entries['docs/a.md'].confirmed_at, 't1')
  // conflict/skipped 保持原样
  assert.equal(r1.baseline.entries['docs/b.md'].hash, 'B1')
  assert.equal(r1.baseline.entries['docs/b.md'].version, 3)
  assert.equal(r1.baseline.entries['docs/c.md'].hash, 'C1')
  assert.equal(r1.baseline.entries['docs/c.md'].version, 4)
  assert.deepEqual(r1.advanced, ['docs/a.md'])
  assert.equal(r1.conflicts.length, 1)
  assert.equal(r1.conflicts[0].path, 'docs/b.md')
  assert.deepEqual(r1.conflicts[0].common_baseline, { base_hash: 'B1', base_version: 3 })
  assert.equal(r1.conflicts[0].server_hash, 'BX')
  assert.equal(r1.conflicts[0].server_version, 9)

  // 幂等：同回执重复应用无变化
  const r2 = applyReceipt(r1.baseline, receipt, sentOps, { at: 't2' })
  assert.equal(r2.baseline.entries['docs/a.md'].confirmed_at, 't1', '重复应用不改 confirmed_at')
  assert.equal(r2.baseline.entries['docs/a.md'].version, 5)
  assert.deepEqual(r2.advanced, [])

  // 单调：低 version 回执不回退
  const stale = { items: [{ path: 'docs/a.md', op: 'update', status: 'confirmed', hash: 'A2', version: 3 }], conflict: false }
  const r3 = applyReceipt(r1.baseline, stale, sentOps)
  assert.equal(r3.baseline.entries['docs/a.md'].version, 5, '低 version 回执不回退')
  assert.deepEqual(r3.advanced, [])

  // 部分成功：只确认第一块，第二块未回执不动
  const part = {
    items: [{ path: 'docs/c.md', op: 'update', status: 'confirmed', hash: 'C2', version: 6 }],
    conflict: false,
  }
  const r4 = applyReceipt(base, part, sentOps, { at: 't3' })
  assert.equal(r4.baseline.entries['docs/c.md'].hash, 'C2')
  assert.equal(r4.baseline.entries['docs/a.md'].hash, 'A1', '未回执路径不动')
  assert.deepEqual(r4.advanced, ['docs/c.md'])
})

test('applyReceipt：delete 确认移除条目 / rename 确认旧移新', () => {
  const base = {
    entries: {
      'docs/old.md': { hash: 'OLD', version: 7, confirmed_at: 't0', source: 'receipt' },
      'docs/del.md': { hash: 'DEL', version: 2, confirmed_at: 't0', source: 'receipt' },
    },
  }
  const sentOps = [
    { op: 'rename', path: 'docs/old.md', new_path: 'docs/new.md', hash: 'OLD', base_version: 7 },
    { op: 'delete', path: 'docs/del.md', base_version: 2 },
  ]
  const receipt = {
    items: [
      { path: 'docs/old.md', op: 'rename', status: 'confirmed', hash: 'OLD', version: 8 },
      { path: 'docs/del.md', op: 'delete', status: 'confirmed', hash: null, version: null },
    ],
    conflict: false,
  }
  const r = applyReceipt(base, receipt, sentOps, { at: 't1' })
  assert.equal(r.baseline.entries['docs/old.md'], undefined, 'rename 确认后旧路径条目移除')
  assert.equal(r.baseline.entries['docs/new.md'].hash, 'OLD', '新路径条目写入')
  assert.equal(r.baseline.entries['docs/new.md'].version, 8)
  assert.equal(r.baseline.entries['docs/del.md'], undefined, 'delete 确认后条目移除')
})

// ─────────────────────────────────────────────────────────────
// FR-05 协议适配：legacyReceipt / parseReceipt / toProtocolPayload
// ─────────────────────────────────────────────────────────────

test('legacyReceipt 旧响应降级与冲突映射', () => {
  const sentOps = [
    { op: 'add', path: 'docs/a.md', hash: 'HA', base_version: 0 },
    { op: 'update', path: 'docs/b.md', hash: 'HB', base_hash: 'B1', base_version: 2 },
    { op: 'update', path: 'docs/t.md', hash: 'HT', base_hash: 'T1', base_version: 1 },
  ]

  // 旧响应无逐项回执 → parseReceipt null → legacyReceipt 整批确认
  const oldOk = { ok: true, new_versions: { 'docs/a.md': 3 }, conflict: false, server_versions: null }
  assert.equal(parseReceipt(oldOk, sentOps), null, '旧响应 parseReceipt 返回 null')
  const li = legacyReceipt(oldOk, sentOps)
  assert.equal(li.items.length, 3)
  assert.ok(li.items.every((it) => it.status === 'confirmed'), '无冲突旧响应整批确认')
  assert.equal(li.items[0].version, 3, 'new_versions 有则带 version')
  assert.equal(li.items[1].version, null, 'version 暂 null 后续 reconcile 补')
  const applied = applyReceipt({ entries: {} }, li, sentOps, { at: 't' })
  assert.equal(applied.baseline.entries['docs/b.md'].hash, 'HB')
  assert.equal(applied.baseline.entries['docs/b.md'].version, null)

  // 旧响应带冲突：server_versions 标 conflict，platform_deleted 标 rejected，其余 confirmed
  const oldConflict = {
    ok: true, conflict: true,
    server_versions: { 'docs/b.md': 5, 'docs/t.md': 4 },
    platform_deleted: ['docs/t.md'],
  }
  const lc = legacyReceipt(oldConflict, sentOps)
  const byPath = new Map(lc.items.map((it) => [it.path, it]))
  assert.equal(byPath.get('docs/a.md').status, 'confirmed', '未冲突已应用项确认')
  assert.equal(byPath.get('docs/b.md').status, 'conflict', 'server_versions 标冲突')
  assert.equal(byPath.get('docs/b.md').version, 5)
  assert.equal(byPath.get('docs/t.md').status, 'rejected', 'platform_deleted 标 rejected')
  const appliedC = applyReceipt({ entries: {} }, lc, sentOps, { at: 't' })
  assert.equal(appliedC.baseline.entries['docs/b.md'], undefined, '冲突项不前移基线')
  assert.equal(appliedC.baseline.entries['docs/t.md'], undefined, '墓碑项不前移基线')
  assert.equal(appliedC.baseline.entries['docs/a.md'].hash, 'HA', '已应用项前移')

  // 新协议响应：conflicts[] 逐项映射
  const newResp = {
    ok: true, new_versions: { 'docs/a.md': 4 }, conflict: true,
    server_versions: { 'docs/b.md': 6 }, applied_ops: 1, skipped_conflict: 1, skipped_tombstone: 0,
    platform_deleted: [],
    conflicts: [{
      path: 'docs/b.md', op: 'update', conflict_id: 'cf-3c4d5e6f7081', reason: 'base_version_mismatch',
      base_version: 2, server_version: 6, base_hash: 'B1', client_hash: 'HB', server_hash: 'BS', next_action: 'manual_resolve',
    }],
  }
  const parsed = parseReceipt(newResp, sentOps)
  assert.ok(parsed, '新协议响应 parseReceipt 有值')
  const pByPath = new Map(parsed.items.map((it) => [it.path, it]))
  assert.equal(pByPath.get('docs/a.md').status, 'confirmed')
  assert.equal(pByPath.get('docs/a.md').version, 4)
  assert.equal(pByPath.get('docs/b.md').status, 'conflict')
  assert.equal(pByPath.get('docs/b.md').server_hash, 'BS')
  assert.equal(pByPath.get('docs/b.md').version, 6)
  assert.equal(pByPath.get('docs/b.md').reason, 'base_version_mismatch')
  assert.equal(pByPath.get('docs/t.md').status, 'confirmed', '未在 conflicts 的已发送项视为 confirmed')

  // 新协议成功响应（无 conflicts 字段，但带 applied_ops）
  const newOk = {
    ok: true, new_versions: { 'docs/a.md': 5, 'docs/b.md': 3 }, conflict: false,
    server_versions: null, applied_ops: 3, skipped_conflict: 0, skipped_tombstone: 0,
    platform_deleted: [], overwritten_paths: [],
  }
  const parsedOk = parseReceipt(newOk, sentOps)
  assert.ok(parsedOk.items.every((it) => it.status === 'confirmed'))

  // toProtocolPayload：operation_id / change_dirs / 租约头
  const payload = toProtocolPayload(sentOps, { operationId: 'chunk-abc', changeDirs: ['2026-12-28-demo'], lease: 'lease123:1' })
  assert.equal(payload.body.operation_id, 'chunk-abc')
  assert.deepEqual(payload.body.change_dirs, ['2026-12-28-demo'])
  assert.equal(payload.body.ops.length, 3)
  assert.equal(payload.headers['X-SillySpec-Sync-Lease'], 'lease123:1')
  const gen = toProtocolPayload(sentOps)
  assert.match(gen.body.operation_id, /^chunk-[0-9a-f-]{8,}$/, '缺省生成 chunk-<uuid>')
})
