/**
 * 客户端确认基线同步循环集成测试（2026-12-28-mm-t4-sync-client / FR-04/05/06/07）
 *
 * 场景：上传、下载（follower/both-same/take-platform）、删除、改名、部分成功、离线重放、
 * 真分叉不换版本重试、旧响应兼容/基线缺失零回归、既有护栏回归、resolve 确认基线推进。
 * 走 syncSpecTree / SyncManager 公开入口 + 本地 HTTP mock server。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { syncSpecTree } from '../src/spec-sync.js'
import { SyncManager } from '../src/sync.js'
import { loadConfirmedBaseline, saveConfirmedBaseline } from '../src/spec-sync-client.js'

const sha = (s) => createHash('sha256').update(s).digest('hex')

const tmpRoots = []
const servers = []
function makeSpecRoot(label) {
  const fx = mkdtempSync(join(tmpdir(), `sillyspec-syncloop-${label}-${process.pid}-`))
  tmpRoots.push(fx)
  const specRoot = join(fx, '.sillyspec')
  mkdirSync(join(specRoot, 'changes', CN), { recursive: true })
  return specRoot
}
function writeFiles(specRoot, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(specRoot, ...rel.split('/'))
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, content, 'utf8')
  }
}
const CN = '2026-12-28-demo-chg'
const P = (rel) => `changes/${CN}/${rel}`

function startServer({ getManifest, handlePost, bundleFiles } = {}) {
  const requests = []
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => { raw += c })
    req.on('end', () => {
      if (req.url.includes('/api/changes/-/spec-manifest')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ files: (getManifest && getManifest()) || {} }))
        return
      }
      if (req.url.includes('/api/changes/-/spec-sync')) {
        let body = null
        try { body = raw ? JSON.parse(raw) : null } catch { /* ignore */ }
        requests.push({ headers: req.headers, body })
        let out
        try {
          out = handlePost ? handlePost(body, requests.length) : { status: 200, body: { ok: true, conflict: false, new_versions: {} } }
        } catch (err) {
          out = { status: 500, body: { message: String(err && err.message || err) } }
        }
        if (out === 'destroy') { req.socket.destroy(); return }
        res.writeHead(out.status || 200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(out.body || {}))
        return
      }
      if (req.url.startsWith('/api/changes/-/spec-bundle')) {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
        res.end(makeTar(bundleFiles || []))
        return
      }
      res.writeHead(404); res.end()
    })
  })
  servers.push(server)
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ server, url: `http://127.0.0.1:${server.address().port}`, requests })
  }))
}

// ── tar 构造（take-platform bundle）──
function tarEntry(name, content) {
  const data = Buffer.from(content)
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, 'utf8')
  header.write('0000644\0', 100, 8)
  header.write('0000000\0', 108, 8)
  header.write('0000000\0', 116, 8)
  header.write(data.length.toString(8).padStart(11, '0') + '\0', 124, 12)
  header.write('00000000000\0', 136, 12)
  header.write('        ', 148, 8)
  header.write('0', 156, 1)
  header.write('ustar\0', 257, 6)
  header.write('00', 263, 2)
  let sum = 0
  for (const b of header) sum += b
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8)
  return Buffer.concat([header, data, Buffer.alloc((512 - (data.length % 512)) % 512)])
}
function makeTar(files) {
  const parts = files.map(([n, c]) => tarEntry(n, c))
  parts.push(Buffer.alloc(1024))
  return Buffer.concat(parts)
}

/** 新协议成功响应 */
const strictOk = (newVersions = {}) => ({
  status: 200,
  body: {
    ok: true, new_versions: newVersions, conflict: false, server_versions: null,
    applied_ops: Object.keys(newVersions).length, skipped_conflict: 0, skipped_tombstone: 0,
    platform_deleted: [], overwritten_paths: [],
  },
})

/** 服务端按 op.hash 更新 manifest（简单模拟接受写入） */
function applyOpsToManifest(manifest, ops, nextVersion = 2) {
  const m = { ...manifest }
  for (const op of ops || []) {
    if (op.op === 'delete') {
      if (m[op.path]) m[op.path] = { ...m[op.path], exists: false, version: nextVersion }
    } else if (op.op === 'rename') {
      m[op.path] = m[op.path] ? { ...m[op.path], exists: false, version: nextVersion } : { hash: op.hash, version: nextVersion, exists: false }
      m[op.new_path] = { hash: op.hash, version: nextVersion, exists: true }
    } else {
      m[op.path] = { hash: op.hash, version: nextVersion, exists: true }
    }
  }
  return m
}

test.after(() => {
  for (const s of servers) { try { s.close() } catch { /* ignore */ } }
  for (const t of tmpRoots) { try { rmSync(t, { recursive: true, force: true }) } catch { /* ignore */ } }
})

// ─────────────────────────────────────────────────────────────
// 1. 上传：local-only → update 带 base_hash/hash/base_version → 回执前移确认基线
// ─────────────────────────────────────────────────────────────

test('上传：local-only 生成带 base_hash 的 update，回执确认后基线前移', async () => {
  const specRoot = makeSpecRoot('upload')
  const H1 = sha('v1\n'), H2 = sha('v2\n')
  writeFiles(specRoot, { [P('a.md')]: 'v2\n' })
  saveConfirmedBaseline(specRoot, { entries: { [P('a.md')]: { hash: H1, version: 1, confirmed_at: 't0', source: 'receipt' } } })
  let manifest = { [P('a.md')]: { hash: H1, version: 1, exists: true } }
  const srv = await startServer({
    getManifest: () => manifest,
    handlePost: (body) => {
      const nv = {}
      for (const op of body.ops) nv[op.path] = 5
      return strictOk(nv)
    },
  })
  const platform = { url: srv.url, token: 't' }
  const r = await syncSpecTree(specRoot, platform, CN)
  assert.equal(r.ok, true)
  assert.equal(r.synced, 1)
  assert.equal(srv.requests.length, 1)
  const sent = srv.requests[0]
  assert.ok(typeof sent.body.operation_id === 'string' && sent.body.operation_id.startsWith('chunk-'), '请求体带 operation_id')
  const op = sent.body.ops[0]
  assert.equal(op.op, 'update')
  assert.equal(op.path, P('a.md'))
  assert.equal(op.base_hash, H1, 'base_hash=已有内容 hash')
  assert.equal(op.hash, H2, 'hash=待写入新内容 hash')
  assert.equal(op.base_version, 1)
  const cb = loadConfirmedBaseline(specRoot)
  assert.equal(cb.entries[P('a.md')].hash, H2, '确认基线前移到新内容 hash')
  assert.equal(cb.entries[P('a.md')].version, 5, '确认基线 version 取回执')
  assert.equal(cb.entries[P('a.md')].source, 'receipt')
})

// ─────────────────────────────────────────────────────────────
// 2. 下载：remote-only follower 不生成覆盖 op；both-same 收敛基线
// ─────────────────────────────────────────────────────────────

test('下载：remote-only follower 不生成覆盖 op，manifest 不直接推进基线', async () => {
  const specRoot = makeSpecRoot('download-follower')
  const H1 = sha('base\n')
  writeFiles(specRoot, { [P('a.md')]: 'base\n' })
  saveConfirmedBaseline(specRoot, { entries: { [P('a.md')]: { hash: H1, version: 1, confirmed_at: 't0', source: 'receipt' } } })
  // 服务器前进：hash/version 变化，本地仍等基线（未改动）
  const srv = await startServer({
    getManifest: () => ({ [P('a.md')]: { hash: sha('server-new\n'), version: 2, exists: true } }),
    handlePost: () => { throw new Error('不应有 POST（follower 不生成 op）') },
  })
  const r = await syncSpecTree(specRoot, { url: srv.url, token: 't' }, CN)
  assert.equal(r.synced, 0)
  assert.equal(srv.requests.length, 0, 'remote-only 不发任何覆盖 op')
  const cb = loadConfirmedBaseline(specRoot)
  assert.equal(cb.entries[P('a.md')].hash, H1, 'manifest 不直接推进确认基线 hash')
  assert.equal(cb.entries[P('a.md')].version, 1, 'hash 不同不补 version')
})

test('下载：both-same 内容一致 → 收敛基线（source=converge），不发 op', async () => {
  const specRoot = makeSpecRoot('download-bothsame')
  const H1 = sha('base\n'), H2 = sha('same-new\n')
  writeFiles(specRoot, { [P('a.md')]: 'same-new\n' })
  saveConfirmedBaseline(specRoot, { entries: { [P('a.md')]: { hash: H1, version: 1, confirmed_at: 't0', source: 'receipt' } } })
  const srv = await startServer({
    getManifest: () => ({ [P('a.md')]: { hash: H2, version: 7, exists: true } }),
    handlePost: () => { throw new Error('不应有 POST（both-same 不出 op）') },
  })
  const r = await syncSpecTree(specRoot, { url: srv.url, token: 't' }, CN)
  assert.equal(r.synced, 0)
  assert.equal(srv.requests.length, 0)
  const cb = loadConfirmedBaseline(specRoot)
  assert.equal(cb.entries[P('a.md')].hash, H2, 'both-same 收敛基线 hash')
  assert.equal(cb.entries[P('a.md')].version, 7)
  assert.equal(cb.entries[P('a.md')].source, 'converge')
})

// ─────────────────────────────────────────────────────────────
// 3. 删除：local-delete 需基线证据；delete 确认后移除条目
// ─────────────────────────────────────────────────────────────

test('删除：local-delete 生成 delete（基线证据）；确认后条目移除', async () => {
  const specRoot = makeSpecRoot('delete')
  const HA = sha('keep\n'), HD = sha('gone\n')
  writeFiles(specRoot, { [P('keep.md')]: 'keep\n' }) // gone.md 本地已删
  saveConfirmedBaseline(specRoot, {
    entries: {
      [P('keep.md')]: { hash: HA, version: 1, confirmed_at: 't0', source: 'receipt' },
      [P('gone.md')]: { hash: HD, version: 2, confirmed_at: 't0', source: 'receipt' },
    },
  })
  const manifest = {
    [P('keep.md')]: { hash: HA, version: 1, exists: true },
    [P('gone.md')]: { hash: HD, version: 2, exists: true },
    [P('server-only.md')]: { hash: sha('so'), version: 1, exists: true }, // 无基线条目：不得生成 delete
  }
  const srv = await startServer({
    getManifest: () => manifest,
    handlePost: (body) => strictOk({}),
  })
  const r = await syncSpecTree(specRoot, { url: srv.url, token: 't' }, CN)
  assert.equal(r.synced, 1)
  const sentOps = srv.requests[0].body.ops
  assert.equal(sentOps.length, 1)
  assert.equal(sentOps[0].op, 'delete')
  assert.equal(sentOps[0].path, P('gone.md'))
  assert.equal(sentOps[0].base_version, 2)
  assert.ok(!sentOps.some((o) => o.path === P('server-only.md')), '无基线证据不生成 delete')
  const cb = loadConfirmedBaseline(specRoot)
  assert.equal(cb.entries[P('gone.md')], undefined, 'delete 确认后确认基线移除条目')
  assert.equal(cb.entries[P('keep.md')].hash, HA)
})

// ─────────────────────────────────────────────────────────────
// 4. 改名：rename 证据（新旧 hash 匹配）→ 确认后旧移新
// ─────────────────────────────────────────────────────────────

test('改名：服务器旧路径与本地新路径 hash 匹配 → rename op；确认后旧移新', async () => {
  const specRoot = makeSpecRoot('rename')
  const HR = sha('renamed-content\n')
  writeFiles(specRoot, { [P('new.md')]: 'renamed-content\n' }) // old.md 本地已改名
  saveConfirmedBaseline(specRoot, { entries: { [P('old.md')]: { hash: HR, version: 3, confirmed_at: 't0', source: 'receipt' } } })
  const srv = await startServer({
    getManifest: () => ({ [P('old.md')]: { hash: HR, version: 3, exists: true } }),
    handlePost: (body) => strictOk({ [P('new.md')]: 4 }),
  })
  const r = await syncSpecTree(specRoot, { url: srv.url, token: 't' }, CN)
  assert.equal(r.synced, 1)
  const ops = srv.requests[0].body.ops
  assert.equal(ops.length, 1)
  assert.equal(ops[0].op, 'rename')
  assert.equal(ops[0].path, P('old.md'))
  assert.equal(ops[0].new_path, P('new.md'))
  assert.equal(ops[0].base_version, 3)
  const cb = loadConfirmedBaseline(specRoot)
  assert.equal(cb.entries[P('old.md')], undefined, '旧路径条目移除')
  assert.equal(cb.entries[P('new.md')].hash, HR, '新路径条目写入')
  assert.equal(cb.entries[P('new.md')].version, 4)
})

// ─────────────────────────────────────────────────────────────
// 5. 部分成功：分块推送第 1 块确认落盘、第 2 块失败；下轮只续传未确认块
// ─────────────────────────────────────────────────────────────

test('部分成功：第 1 块确认已持久化，第 2 块失败；下轮只续传未确认块', async () => {
  const specRoot = makeSpecRoot('partial')
  const files = { a: 'a-local\n', b: 'b-local\n', c: 'c-local\n' }
  const entries = {}
  const manifest = {}
  for (const k of ['a', 'b', 'c']) {
    entries[P(`${k}.md`)] = { hash: sha(`old-${k}\n`), version: 1, confirmed_at: 't0', source: 'receipt' }
    manifest[P(`${k}.md`)] = { hash: sha(`old-${k}\n`), version: 1, exists: true }
  }
  writeFiles(specRoot, { [P('a.md')]: files.a, [P('b.md')]: files.b, [P('c.md')]: files.c })
  saveConfirmedBaseline(specRoot, { entries })

  process.env.SILLYSPEC_SPEC_SYNC_CHUNK_OPS = '2'
  let failSecond = true
  try {
    const srv = await startServer({
      getManifest: () => manifest,
      handlePost: (body) => {
        const hasC = body.ops.some((o) => o.path === P('c.md'))
        if (hasC && failSecond) return { status: 500, body: { message: 'boom' } }
        const nv = {}
        for (const op of body.ops) nv[op.path] = 2
        return strictOk(nv)
      },
    })
    const platform = { url: srv.url, token: 't' }
    const r1 = await syncSpecTree(specRoot, platform, CN)
    assert.equal(r1.ok, false, '第 2 块失败 → ok:false')
    let cb = loadConfirmedBaseline(specRoot)
    assert.equal(cb.entries[P('a.md')].hash, sha(files.a), '第 1 块 a 确认已持久化')
    assert.equal(cb.entries[P('b.md')].hash, sha(files.b), '第 1 块 b 确认已持久化')
    assert.equal(cb.entries[P('c.md')].hash, sha('old-c\n'), '第 2 块 c 未确认（基线不动）')
    assert.equal(srv.requests.length, 2, '分 2 块发送')

    // 下一轮：只续传未确认块 c
    failSecond = false
    const reqBefore = srv.requests.length
    const r2 = await syncSpecTree(specRoot, platform, CN)
    assert.equal(r2.ok, true)
    assert.equal(r2.synced, 1, '只续传未确认的 1 个文件')
    const sentPaths = srv.requests.slice(reqBefore).flatMap((q) => q.body.ops.map((o) => o.path))
    assert.deepEqual(sentPaths, [P('c.md')], '已确认块不重发')
    cb = loadConfirmedBaseline(specRoot)
    assert.equal(cb.entries[P('c.md')].hash, sha(files.c), 'c 确认后基线前移')
    assert.equal(cb.entries[P('c.md')].version, 2)
  } finally {
    delete process.env.SILLYSPEC_SPEC_SYNC_CHUNK_OPS
  }
})

// ─────────────────────────────────────────────────────────────
// 6. 离线重放：全量网络失败 → 基线不动；网络恢复后按确认基线重算续传
// ─────────────────────────────────────────────────────────────

test('离线重放：网络失败基线不动、本地改动不丢；恢复后重算并发送', async () => {
  const specRoot = makeSpecRoot('offline')
  const H1 = sha('old\n')
  writeFiles(specRoot, { [P('a.md')]: 'local-new\n' })
  saveConfirmedBaseline(specRoot, { entries: { [P('a.md')]: { hash: H1, version: 1, confirmed_at: 't0', source: 'receipt' } } })
  const manifest = { [P('a.md')]: { hash: H1, version: 1, exists: true } }
  let offline = true
  const srv = await startServer({
    getManifest: () => manifest,
    handlePost: (body) => {
      if (offline) return 'destroy'
      const nv = {}
      for (const op of body.ops) nv[op.path] = 2
      return strictOk(nv)
    },
  })
  const platform = { url: srv.url, token: 't' }
  const r1 = await syncSpecTree(specRoot, platform, CN)
  assert.equal(r1.ok, false, '离线失败 ok:false')
  assert.equal(loadConfirmedBaseline(specRoot).entries[P('a.md')].hash, H1, '无回执基线不动')
  assert.equal(readFileSync(join(specRoot, ...P('a.md').split('/')), 'utf8'), 'local-new\n', '本地改动不丢')

  offline = false
  const r2 = await syncSpecTree(specRoot, platform, CN)
  assert.equal(r2.ok, true)
  assert.equal(r2.synced, 1)
  const last = srv.requests[srv.requests.length - 1]
  assert.equal(last.body.ops[0].op, 'update')
  assert.equal(last.body.ops[0].hash, sha('local-new\n'))
  assert.equal(last.body.ops[0].base_hash, H1)
  const cb = loadConfirmedBaseline(specRoot)
  assert.equal(cb.entries[P('a.md')].hash, sha('local-new\n'), '恢复后回执前移基线')
  assert.equal(cb.entries[P('a.md')].version, 2)
})

// ─────────────────────────────────────────────────────────────
// 7. 真分叉不换版本重试 + 冲突记录扩展字段；forcePush 才推进
// ─────────────────────────────────────────────────────────────

test('真分叉不换版本重试：divergence 不出 op、冲突记录带可恢复共同基线', async () => {
  const specRoot = makeSpecRoot('divergence')
  const H1 = sha('base\n')
  writeFiles(specRoot, { [P('a.md')]: 'local-edit\n' })
  saveConfirmedBaseline(specRoot, { entries: { [P('a.md')]: { hash: H1, version: 1, confirmed_at: 't0', source: 'receipt' } } })
  let serverVersion = 2
  let serverHash = sha('server-edit\n')
  let allowPost = false
  const srv = await startServer({
    getManifest: () => ({ [P('a.md')]: { hash: serverHash, version: serverVersion, exists: true } }),
    handlePost: (body) => {
      if (!allowPost) throw new Error('真分叉不得发 update')
      const nv = {}
      for (const op of body.ops) nv[op.path] = serverVersion + 1
      return strictOk(nv)
    },
  })
  const platform = { url: srv.url, token: 't' }
  const r1 = await syncSpecTree(specRoot, platform, CN)
  assert.equal(r1.conflict, true)
  assert.equal(srv.requests.length, 0, 'divergence 不出 op 不发 POST')
  const cfPath = join(specRoot, '.runtime', 'state', `spec-sync-conflict-${CN}.json`)
  assert.ok(existsSync(cfPath), '落冲突文件')
  const cf = JSON.parse(readFileSync(cfPath, 'utf8'))
  assert.deepEqual(cf.conflicting_paths, [P('a.md')])
  assert.equal(cf.server_versions[P('a.md')], 2)
  assert.deepEqual(cf.common_baseline[P('a.md')], { base_hash: H1, base_version: 1 }, '可恢复共同基线')
  assert.equal(cf.local_hashes[P('a.md')], sha('local-edit\n'))
  assert.equal(cf.server_hashes[P('a.md')], serverHash)

  // 服务器版本再次变化 → 仍不换新 version 重试
  serverVersion = 3
  serverHash = sha('server-edit-again\n')
  const r2 = await syncSpecTree(specRoot, platform, CN)
  assert.equal(r2.conflict, true)
  assert.equal(r2.suppressed, true, '同冲突集重复轮走单行降噪')
  assert.equal(srv.requests.length, 0, '服务器版本变了仍不发 update')

  // 用户显式 resolve --keep-local（forcePush）：以服务器最新 version 为 base 覆盖
  allowPost = true
  const r3 = await syncSpecTree(specRoot, platform, CN, { forcePush: true })
  assert.equal(r3.ok, true)
  assert.equal(srv.requests.length, 1, 'forcePush 才发 update')
  const op = srv.requests[0].body.ops[0]
  assert.equal(op.op, 'update')
  assert.equal(op.base_version, 3, '显式裁决后才以最新服务器版本为 base')
  assert.equal(op.hash, sha('local-edit\n'))
})

// ─────────────────────────────────────────────────────────────
// 8. 旧响应兼容 / 基线缺失零回归 + 新协议 conflicts[] 映射
// ─────────────────────────────────────────────────────────────

test('旧响应兼容/基线缺失零回归：无确认基线走 legacy，旧响应整批确认建基线', async () => {
  const specRoot = makeSpecRoot('legacy-compat')
  writeFiles(specRoot, { [P('a.md')]: 'hello\n' })
  assert.equal(existsSync(join(specRoot, '.runtime', 'state', 'spec-sync-confirmed-baseline.json')), false)
  const srv = await startServer({
    getManifest: () => ({}), // 服务器空 → 本地 add
    handlePost: () => ({ status: 200, body: { ok: true, new_versions: { [P('a.md')]: 2 }, conflict: false, server_versions: null } }),
  })
  const r = await syncSpecTree(specRoot, { url: srv.url, token: 't' }, CN)
  assert.equal(r.ok, true)
  assert.equal(r.synced, 1, '基线缺失走 legacy computeSpecOps → add')
  const op = srv.requests[0].body.ops[0]
  assert.equal(op.op, 'add')
  const cb = loadConfirmedBaseline(specRoot)
  assert.equal(cb.valid, true, '旧响应整批确认建立确认基线')
  assert.equal(cb.entries[P('a.md')].hash, sha('hello\n'))
  assert.equal(cb.entries[P('a.md')].version, 2, 'legacyReceipt 从 new_versions 取 version')
})

test('旧响应带冲突：legacy 冲突路径不前移确认基线（旧行为不回归）', async () => {
  const specRoot = makeSpecRoot('legacy-conflict')
  writeFiles(specRoot, { [P('a.md')]: 'local\n' })
  const srv = await startServer({
    getManifest: () => ({ [P('a.md')]: { hash: sha('srv\n'), version: 2, exists: true } }),
    handlePost: () => ({ status: 200, body: { ok: true, new_versions: {}, conflict: true, server_versions: { [P('a.md')]: 2 } } }),
  })
  const r = await syncSpecTree(specRoot, { url: srv.url, token: 't' }, CN)
  assert.equal(r.conflict, true, '旧冲突行为不回归')
  const cb = loadConfirmedBaseline(specRoot)
  assert.equal(cb.entries[P('a.md')], undefined, '冲突路径不前移确认基线')
})

test('新协议 conflicts[] 逐项冲突：冲突记录写入扩展字段（common_baseline/local_hashes/server_hashes）', async () => {
  const specRoot = makeSpecRoot('strict-conflict')
  const H1 = sha('base\n')
  writeFiles(specRoot, { [P('a.md')]: 'local-edit\n' })
  saveConfirmedBaseline(specRoot, { entries: { [P('a.md')]: { hash: H1, version: 1, confirmed_at: 't0', source: 'receipt' } } })
  const serverHash = sha('server-edit\n')
  const srv = await startServer({
    getManifest: () => ({ [P('a.md')]: { hash: H1, version: 1, exists: true } }),
    handlePost: (body) => {
      const op = body.ops[0]
      return {
        status: 200,
        body: {
          ok: true, new_versions: {}, conflict: true, server_versions: { [P('a.md')]: 2 },
          applied_ops: 0, skipped_conflict: 1, skipped_tombstone: 0, platform_deleted: [], overwritten_paths: [],
          conflicts: [{
            path: P('a.md'), op: 'update', conflict_id: 'cf-3c4d5e6f7081', reason: 'base_version_mismatch',
            base_version: 1, server_version: 2, base_hash: H1, client_hash: sha('local-edit\n'), server_hash: serverHash, next_action: 'manual_resolve',
          }],
        },
      }
    },
  })
  const r = await syncSpecTree(specRoot, { url: srv.url, token: 't' }, CN)
  assert.equal(r.conflict, true)
  const cf = JSON.parse(readFileSync(join(specRoot, '.runtime', 'state', `spec-sync-conflict-${CN}.json`), 'utf8'))
  assert.ok(cf.conflicting_paths.includes(P('a.md')))
  assert.equal(cf.server_versions[P('a.md')], 2)
  assert.deepEqual(cf.common_baseline[P('a.md')], { base_hash: H1, base_version: 1 })
  assert.equal(cf.local_hashes[P('a.md')], sha('local-edit\n'))
  assert.equal(cf.server_hashes[P('a.md')], serverHash)
  assert.equal(loadConfirmedBaseline(specRoot).entries[P('a.md')].hash, H1, '冲突路径确认基线保持原值')
})

// ─────────────────────────────────────────────────────────────
// 9. 既有 spec-sync 护栏回归
// ─────────────────────────────────────────────────────────────

test('既有 spec-sync 护栏回归：changes/ 整删护栏在确认基线路径保留', async () => {
  const specRoot = makeSpecRoot('guard-changes')
  writeFiles(specRoot, { 'docs/other.md': 'o\n' }) // 本地树非空但无 changes/ 文件
  saveConfirmedBaseline(specRoot, { entries: { 'docs/other.md': { hash: sha('o\n'), version: 1, confirmed_at: 't0', source: 'receipt' } } })
  const srv = await startServer({
    getManifest: () => ({ [P('a.md')]: { hash: sha('x'), version: 1, exists: true } }),
    handlePost: () => { throw new Error('护栏应拦下所有 ops') },
  })
  const r = await syncSpecTree(specRoot, { url: srv.url, token: 't' }, CN)
  assert.equal(r.ok, true)
  assert.equal(r.synced, 0)
  assert.equal(srv.requests.length, 0, 'changes/ 整删护栏零 ops')
})

// ─────────────────────────────────────────────────────────────
// 10. resolve take-platform：确认基线推进
// ─────────────────────────────────────────────────────────────

test('resolve take-platform 确认基线推进：hash=落盘内容、version=冲突记录 server_versions、source=take-platform', async () => {
  const specRoot = makeSpecRoot('take-platform')
  writeFiles(specRoot, { 'docs/a.md': 'server-content\n' })
  // 旧快照基线（下行仲裁 clean 判定所需，避免 shouldKeepLocal 判 no-baseline 保留）
  mkdirSync(join(specRoot, '.runtime', 'state'), { recursive: true })
  writeFileSync(
    join(specRoot, '.runtime', 'state', 'spec-sync-base.json'),
    JSON.stringify({ ts: Date.now(), hashes: { 'docs/a.md': sha('server-content\n') } }) + '\n',
    'utf8',
  )
  const srv = await startServer({ bundleFiles: [['docs/a.md', 'server-content\n']] })
  const sm = new SyncManager(specRoot)
  sm._getPlatform = () => ({ url: srv.url, token: 't' })
  const r = await sm._takePlatformSpecPaths(specRoot, ['docs/a.md'], { serverVersions: { 'docs/a.md': 6 } })
  assert.equal(r.ok, true)
  const cb = loadConfirmedBaseline(specRoot)
  assert.equal(cb.valid, true, 'take-platform 推进创建确认基线')
  assert.equal(cb.entries['docs/a.md'].hash, sha('server-content\n'), 'hash=落盘内容哈希')
  assert.equal(cb.entries['docs/a.md'].version, 6, 'version 取冲突记录 server_versions')
  assert.equal(cb.entries['docs/a.md'].source, 'take-platform')
})

// ─────────────────────────────────────────────────────────────
// 11. keep-local（forcePush）成功后确认基线按回执前移
// ─────────────────────────────────────────────────────────────

test('resolve keep-local（forcePush）成功后确认基线按回执前移', async () => {
  const specRoot = makeSpecRoot('keep-local')
  const H1 = sha('base\n')
  writeFiles(specRoot, { [P('a.md')]: 'local-wins\n' })
  saveConfirmedBaseline(specRoot, { entries: { [P('a.md')]: { hash: H1, version: 1, confirmed_at: 't0', source: 'receipt' } } })
  const srv = await startServer({
    getManifest: () => ({ [P('a.md')]: { hash: sha('server-diff\n'), version: 4, exists: true } }),
    handlePost: (body) => strictOk({ [P('a.md')]: 5 }),
  })
  const r = await syncSpecTree(specRoot, { url: srv.url, token: 't' }, CN, { forcePush: true })
  assert.equal(r.ok, true)
  assert.equal(r.synced, 1)
  assert.equal(srv.requests[0].body.ops[0].base_version, 4)
  const cb = loadConfirmedBaseline(specRoot)
  assert.equal(cb.entries[P('a.md')].hash, sha('local-wins\n'), 'keep-local 回执前移确认基线')
  assert.equal(cb.entries[P('a.md')].version, 5)
})
