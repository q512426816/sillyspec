/**
 * write-claims / hook 归属采集测试（2026-12-18-shared-repo-change-ownership task-01）
 * T20 期望写后态 + tool_use_id 隔离；T26 写后态污染不认领；T34 既有 exit 2 保护；
 * T36 session-pin 生命周期/只读不切换（辅助面）；T40 两独立进程两 change 竞争同一 claimId。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync, spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(here, '..')
const preHook = join(repoRoot, 'src', 'hooks', 'claude-pre-tool-use.cjs')
const postHook = join(repoRoot, 'src', 'hooks', 'claude-post-tool-use.cjs')
const writeClaimsUrl = pathToFileURL(join(repoRoot, 'src', 'write-claims.js')).href
const wc = await import(writeClaimsUrl)

const tmpRoots = []
function mk(prefix) { const d = mkdtempSync(join(tmpdir(), prefix)); tmpRoots.push(d); return d }
test.after(() => { for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function makeRepo(prefix = 'wc-') {
  const cwd = mk(prefix)
  const r = spawnSync('git', ['init', '-q'], { cwd, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  spawnSync('git', ['config', 'user.email', 't@t.local'], { cwd })
  spawnSync('git', ['config', 'user.name', 't'], { cwd })
  spawnSync('git', ['config', 'commit.gpgsign', 'false'], { cwd })
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  mkdirSync(join(cwd, 'src'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'app.js'), 'a\nb\nc\n')
  spawnSync('git', ['add', '.'], { cwd })
  spawnSync('git', ['commit', '-q', '-m', 'base'], { cwd })
  return { cwd, specBase: join(cwd, '.sillyspec') }
}

/** 让 worktree-guard 放行主仓源码写入：构造已批准 thin 变更（DB active + flow-state tier=thin/spec_approved）。 */
function enableThin(cwd, name = 'test-thin') {
  mkdirSync(join(cwd, '.sillyspec', '.runtime'), { recursive: true })
  const db = new DatabaseSync(join(cwd, '.sillyspec', '.runtime', 'sillyspec.db'))
  db.exec('CREATE TABLE IF NOT EXISTS changes (name TEXT, status TEXT, current_stage TEXT, last_active TEXT, no_worktree INTEGER)')
  db.exec(`DELETE FROM changes WHERE name='${name}'`)
  db.exec(`INSERT INTO changes VALUES ('${name}','active','thin','2026-01-01T00:00:00Z',0)`)
  db.close()
  mkdirSync(join(cwd, '.sillyspec', 'changes', name), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'changes', name, 'flow-state.yaml'), 'tier: thin\nspec_approved: true\nbaseline_commit: abc1234\n')
}

function runHook(script, payload, cwd) {
  const r = spawnSync(process.execPath, [script], {
    cwd, encoding: 'utf8', input: JSON.stringify(payload),
    env: { ...process.env, SILLYSPEC_DISABLE_HOOKS: '' },
  })
  return r
}

const payloadBase = (cwd, session, toolUseId, tool, toolInput) => ({
  session_id: session, cwd, tool_use_id: toolUseId, tool_name: tool, tool_input: toolInput,
})

test('lineKey/anchorFor/computeChangedAnchors：内容键与上下文键、增删锚点', () => {
  const pre = 'a\nb\nc\n'
  const post = 'a\nB\nc\nd\n'
  const r = wc.computeChangedAnchors(pre, post, 'src/x.js')
  const added = r.addedAnchors.map((a) => a.contentKey)
  const removed = r.removedAnchors.map((a) => a.contentKey)
  assert.ok(added.includes(wc.lineKey('src/x.js', 'B')))
  assert.ok(added.includes(wc.lineKey('src/x.js', 'd')))
  assert.ok(removed.includes(wc.lineKey('src/x.js', 'b')))
  const a = wc.anchorFor({ path: 'p', line: 'x', prevLine: 'w', nextLine: 'y', lineNo: 3, change: 'added' })
  assert.equal(a.lineNo, 3)
  assert.equal(a.change, 'added')
  assert.ok(a.contentKey && a.contextKey)
})

test('deriveExpectedPostText：Write/Edit/MultiEdit 与不可推导', () => {
  assert.deepEqual(wc.deriveExpectedPostText({ toolName: 'Write', toolInput: { content: 'x\n' }, preText: '' }), { ok: true, expectedPostText: 'x\n' })
  const e = wc.deriveExpectedPostText({ toolName: 'Edit', toolInput: { old_string: 'b', new_string: 'B' }, preText: 'a\nb\nc\n' })
  assert.equal(e.ok, true)
  assert.equal(e.expectedPostText, 'a\nB\nc\n')
  const ambiguous = wc.deriveExpectedPostText({ toolName: 'Edit', toolInput: { old_string: 'a', new_string: 'A' }, preText: 'a\na\n' })
  assert.equal(ambiguous.ok, false)
  const m = wc.deriveExpectedPostText({ toolName: 'MultiEdit', toolInput: { edits: [{ old_string: 'a', new_string: 'A' }, { old_string: 'c', new_string: 'C' }] }, preText: 'a\nb\nc\n' })
  assert.equal(m.ok, true)
  assert.equal(m.expectedPostText, 'A\nb\nC\n')
})

test('预快照按 tool_use_id 隔离：缺失键不串读、用后删除', () => {
  const { specBase } = makeRepo('wc-snap-')
  const p = wc.savePreWriteSnapshot({ specBase, sessionId: 's1', toolUseId: 't1', relPath: 'src/app.js', preText: 'a\n', toolInput: { old_string: 'a', new_string: 'b' }, changePin: 'c1' })
  assert.ok(typeof p === 'string' && existsSync(p))
  const got = wc.consumePreWriteSnapshot({ specBase, sessionId: 's1', toolUseId: 't1', relPath: 'src/app.js' })
  assert.equal(got.preText, 'a\n')
  assert.equal(got.changePin, 'c1')
  assert.equal(existsSync(p), false)
  assert.equal(wc.consumePreWriteSnapshot({ specBase, sessionId: 's1', toolUseId: 't2', relPath: 'src/app.js' }), null)
})

test('writeSessionPin/readSessionPin：TTL、空 change、非活跃变更目录拒读', () => {
  const { specBase } = makeRepo('wc-pin-')
  assert.equal(wc.writeSessionPin({ specBase, claimSessionId: 's1', change: '' }), false)
  assert.equal(wc.writeSessionPin({ specBase, claimSessionId: 's1', change: 'c1', command: 'task tick', now: 1000 }), true)
  assert.equal(wc.readSessionPin({ specBase, claimSessionId: 's1', now: 1000 + 60_000 }), null) // changes/c1 不存在 → 失效
  mkdirSync(join(specBase, 'changes', 'c1'), { recursive: true })
  assert.equal(wc.readSessionPin({ specBase, claimSessionId: 's1', now: 1000 + 60_000 }).change, 'c1')
  assert.equal(wc.readSessionPin({ specBase, claimSessionId: 's1', now: 1000 + 31 * 60_000 }), null)
})

test('appendWriteClaim/readWriteClaims：verified claim 入账本', () => {
  const { specBase } = makeRepo('wc-claim-')
  const claim = { claimId: 'cid1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: 'c1', anchors: [{ contentKey: 'k', contextKey: 'c', lineNo: 1, change: 'added' }] }
  assert.equal(wc.appendWriteClaim(specBase, claim), true)
  const got = wc.readWriteClaims({ specBase, sessionId: 's1', change: 'c1' })
  assert.equal(got.length, 1)
  assert.equal(got[0].claimId, 'cid1')
  assert.equal(got[0].verified, true)
})

test('promoteSessionClaims：change 绑定与多声明者保守降级', () => {
  const { specBase } = makeRepo('wc-promote-')
  wc.appendWriteClaim(specBase, { claimId: 'p1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: 'A', anchors: [] })
  wc.appendWriteClaim(specBase, { claimId: 'p2', ts: 2, sessionId: 's1', toolUseId: 't2', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: null, anchors: [] })
  const a = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'], uniqueDeclaredPaths: ['src/a.js'] })
  assert.ok(a.promoted.includes('p1'))
  const b = wc.promoteSessionClaims({ specBase, change: 'B', claimSessionId: 's1', declaredPaths: ['src/a.js'], uniqueDeclaredPaths: [] })
  assert.equal(b.promoted.length, 0) // p1 已绑定 A；p2 多声明者且 unique 集合为空 → 不提升
  const multi = wc.promoteSessionClaims({ specBase, change: 'C', claimSessionId: 's1', declaredPaths: ['src/a.js'], uniqueDeclaredPaths: [] })
  assert.equal(multi.promoted.length, 0)
})

test('withReceipt/appendCliClaimReceipts：可信链递归继承、不可信不洗白、afterHash 失配排除', () => {
  const { cwd, specBase } = makeRepo('wc-receipt-')
  const file = join(cwd, 'k.md')
  writeFileSync(file, 'v0\n')
  const sink = []
  const r1 = wc.withReceipt(file, () => { writeFileSync(file, 'v1\n'); return 'v1\n' }, sink)
  wc.appendCliClaimReceipts({ specBase, change: 'c1', entries: [{ path: 'k.md', beforeHash: r1.beforeHash, afterHash: r1.afterHash, source: 'test', headHash: r1.beforeHash }], repoRoot: cwd })
  const e1 = wc.readCliClaimReceipts({ specBase, change: 'c1' })
  assert.equal(e1.entries[0].preStateTrusted, true)
  assert.equal(e1.entries[0].writeVerified, true)
  // 第二次写：before 等于上一条 trusted+verified after → trusted
  const r2 = wc.withReceipt(file, () => { writeFileSync(file, 'v2\n'); return 'v2\n' }, sink)
  wc.appendCliClaimReceipts({ specBase, change: 'c1', entries: [{ path: 'k.md', beforeHash: r2.beforeHash, afterHash: r2.afterHash, source: 'test', headHash: r1.beforeHash }], repoRoot: cwd })
  const e2 = wc.readCliClaimReceipts({ specBase, change: 'c1' })
  assert.equal(e2.entries[1].preStateTrusted, true)
  // 不可信链：before 既非 HEAD 也非上一条 after
  const { specBase: sb2 } = makeRepo('wc-receipt2-')
  wc.appendCliClaimReceipts({ specBase: sb2, change: 'c2', entries: [
    { path: 'x.md', beforeHash: 'dirty', afterHash: 'u1', source: 'test', headHash: 'clean' },
    { path: 'x.md', beforeHash: 'u1', afterHash: 'u2', source: 'test', headHash: 'clean' },
  ], repoRoot: cwd })
  const bad = wc.readCliClaimReceipts({ specBase: sb2, change: 'c2' })
  assert.equal(bad.entries[0].preStateTrusted, false)
  assert.equal(bad.entries[1].preStateTrusted, false) // 不可信不得经第二次写入洗白
  // afterHash 与磁盘失配 → writeVerified=false
  const { specBase: sb3 } = makeRepo('wc-receipt3-')
  writeFileSync(join(cwd, 'z.md'), 'disk\n')
  wc.appendCliClaimReceipts({ specBase: sb3, change: 'c3', entries: [{ path: 'z.md', beforeHash: null, afterHash: 'expected-but-not-disk', source: 'test', headHash: null }], repoRoot: cwd })
  const mismatch = wc.readCliClaimReceipts({ specBase: sb3, change: 'c3' })
  assert.equal(mismatch.entries[0].writeVerified, false)
  // 可信链继承必须同时要求 preStateTrusted + writeVerified
  const { specBase: sb4 } = makeRepo('wc-receipt4-')
  wc.appendCliClaimReceipts({ specBase: sb4, change: 'c4', entries: [
    { path: 'y.md', beforeHash: null, afterHash: 'a1', source: 'test', headHash: null },
    { path: 'y.md', beforeHash: 'a1', afterHash: 'a2', source: 'test', headHash: null },
  ], repoRoot: cwd })
  const chain = wc.readCliClaimReceipts({ specBase: sb4, change: 'c4' })
  assert.equal(chain.entries[0].writeVerified, false) // afterHash a1 ≠ 磁盘
  assert.equal(chain.entries[1].preStateTrusted, false) // 上一条非 verified → 不得继承
  // 写前读取异常（非 ENOENT）不得当作新文件可信
  const { specBase: sb5 } = makeRepo('wc-receipt5-')
  wc.appendCliClaimReceipts({ specBase: sb5, change: 'c5', entries: [{ path: 'e.md', beforeHash: null, beforeReadError: true, afterHash: 'x', source: 'test', headHash: null }], repoRoot: cwd })
  const readErr = wc.readCliClaimReceipts({ specBase: sb5, change: 'c5' })
  assert.equal(readErr.entries[0].preStateTrusted, false)
})

test('T20：真实 Pre/Post 钩子生成 verified claim（tool_use_id 隔离、新文件空 pre-image）', () => {
  const { cwd } = makeRepo('wc-hook-')
  enableThin(cwd)
  const file = join(cwd, 'src', 'new.js')
  const pre = runHook(preHook, payloadBase(cwd, 's1', 't1', 'Write', { file_path: file, content: 'hello\n' }), cwd)
  assert.equal(pre.status, 0, pre.stderr)
  writeFileSync(file, 'hello\n')
  const post = runHook(postHook, payloadBase(cwd, 's1', 't1', 'Write', { file_path: file, content: 'hello\n' }), cwd)
  assert.equal(post.status, 0, post.stderr)
  const claims = wc.readWriteClaims({ specBase: join(cwd, '.sillyspec'), sessionId: 's1' })
  const c = claims.find((x) => x.path === 'src/new.js' && x.toolUseId === 't1')
  assert.ok(c, 'claim 应存在')
  assert.equal(c.verified, true)
  assert.ok(Array.isArray(c.anchors) && c.anchors.length >= 1)
  assert.equal(c.change, null)
})

test('T26：A Pre→A Edit→B Edit→A Post，期望写后态不一致不认领', () => {
  const { cwd } = makeRepo('wc-hook2-')
  enableThin(cwd)
  const file = join(cwd, 'src', 'app.js')
  const pre = runHook(preHook, payloadBase(cwd, 's1', 't1', 'Edit', { file_path: file, old_string: 'b', new_string: 'B' }), cwd)
  assert.equal(pre.status, 0, pre.stderr)
  writeFileSync(file, 'a\nB\nc\n') // A 的期望写后态
  writeFileSync(file, 'a\nB\nc\n// peer\n') // B 并发写入
  const post = runHook(postHook, payloadBase(cwd, 's1', 't1', 'Edit', { file_path: file, old_string: 'b', new_string: 'B' }), cwd)
  assert.equal(post.status, 0, post.stderr)
  const claims = wc.readWriteClaims({ specBase: join(cwd, '.sillyspec'), sessionId: 's1' })
  assert.equal(claims.find((x) => x.toolUseId === 't1'), undefined)
})

test('T34：既有 file-guard stale-read 阻断（exit 2）不被 claim 采集破坏', async () => {
  const { cwd, specBase } = makeRepo('wc-guard-')
  enableThin(cwd)
  const file = join(cwd, '.sillyspec', 'notes.md')
  writeFileSync(file, 'v0\n')
  const fg = await import(pathToFileURL(join(repoRoot, 'src', 'file-guard.js')).href)
  assert.equal(fg.recordRead({ specRoot: specBase, sessionId: 's1', filePath: file }).recorded, true)
  writeFileSync(file, 'changed by peer\n') // 读后被他方改写
  const r = runHook(preHook, payloadBase(cwd, 's1', 't1', 'Write', { file_path: file, content: 'x\n' }), cwd)
  assert.equal(r.status, 2)
})

test('T36：pin→快照 changePin 记录与失效降级（只读命令不切换 pin 的 CLI 接线归 task-04）', () => {
  const { cwd, specBase } = makeRepo('wc-pin2-')
  enableThin(cwd)
  mkdirSync(join(specBase, 'changes', 'A'), { recursive: true })
  wc.writeSessionPin({ specBase, claimSessionId: 's1', change: 'A', command: 'task tick' })
  const file = join(cwd, 'src', 'app.js')
  const pre = runHook(preHook, payloadBase(cwd, 's1', 't1', 'Edit', { file_path: file, old_string: 'b', new_string: 'B' }), cwd)
  assert.equal(pre.status, 0, pre.stderr)
  const snap = wc.consumePreWriteSnapshot({ specBase, sessionId: 's1', toolUseId: 't1', relPath: 'src/app.js' })
  assert.equal(snap.changePin, 'A')
  // 过期 pin → 快照 changePin 为 null
  wc.writeSessionPin({ specBase, claimSessionId: 's1', change: 'A', command: 'task tick', now: Date.now() - 31 * 60_000 })
  const pre2 = runHook(preHook, payloadBase(cwd, 's1', 't2', 'Edit', { file_path: file, old_string: 'b', new_string: 'B' }), cwd)
  assert.equal(pre2.status, 0, pre2.stderr)
  const snap2 = wc.consumePreWriteSnapshot({ specBase, sessionId: 's1', toolUseId: 't2', relPath: 'src/app.js' })
  assert.equal(snap2.changePin, null)
})

test('T40：两个独立进程、两个不同 change 竞争同一 claimId，仅一个绑定成功', async () => {
  const { specBase } = makeRepo('wc-lock-')
  wc.appendWriteClaim(specBase, { claimId: 'shared-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: null, anchors: [] })
  const runner = join(specBase, 'promote-runner.mjs')
  const modUrl = pathToFileURL(join(repoRoot, 'src', 'write-claims.js')).href
  writeFileSync(runner, `
import { promoteSessionClaims } from ${JSON.stringify(modUrl)}
const change = process.argv[2]
const r = promoteSessionClaims({ specBase: ${JSON.stringify(specBase)}, change, claimSessionId: 's1', declaredPaths: ['src/a.js'], uniqueDeclaredPaths: ['src/a.js'], lockHoldMs: 300 })
console.log(JSON.stringify(r))
`)
  const runAsync = (args) => new Promise((resolve) => {
    const p = spawn(process.execPath, [runner, ...args])
    let out = ''
    let err = ''
    p.stdout.on('data', (d) => { out += d })
    p.stderr.on('data', (d) => { err += d })
    p.on('close', (code) => resolve({ code, out, err }))
  })
  const [p1, p2] = await Promise.all([runAsync(['A']), runAsync(['B'])])
  assert.equal(p1.code, 0, p1.err)
  assert.equal(p2.code, 0, p2.err)
  const r1 = JSON.parse(p1.out.trim())
  const r2 = JSON.parse(p2.out.trim())
  const winners = [r1, r2].filter((r) => r.promoted.includes('shared-1'))
  assert.equal(winners.length, 1, `应只有一个 change 绑定成功：${p1.out} / ${p2.out}`)
  const loserResult = winners[0] === r1 ? r2 : r1
  assert.ok(loserResult.skipped.some((s) => s.claimId === 'shared-1'), '失败方应记录 skipped claimId')
  const bindings = JSON.parse(readFileSync(join(specBase, '.runtime', 'state', 'claim-bindings.json'), 'utf8'))
  assert.equal(bindings['shared-1'].change, winners[0] === r1 ? 'A' : 'B')
  const loser = winners[0] === r1 ? 'B' : 'A'
  const ledgerPath = join(specBase, '.runtime', 'state', `claims-${loser}.jsonl`)
  if (existsSync(ledgerPath)) {
    const lines = readFileSync(ledgerPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    assert.equal(lines.find((x) => x.claimId === 'shared-1'), undefined)
  }
})

test('withReceipt：writeFn 不返回内容 → writeVerified=false（不回退 diskHash）', () => {
  const { cwd } = makeRepo('wc-receipt4-')
  const file = join(cwd, 'a.txt')
  writeFileSync(file, 'x\n')
  const sink = []
  const r = wc.withReceipt(file, () => { writeFileSync(file, 'y\n') }, sink)
  assert.equal(r.afterHash, null)
  assert.equal(r.writeVerified, false)
})

test('回归①：bindings 全局锁超时必须禁止无锁写入', () => {
  const { specBase } = makeRepo('wc-bindlock-')
  wc.appendWriteClaim(specBase, { claimId: 'bl-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: 'A', anchors: [] })
  const lockDir = join(specBase, '.runtime', 'state', 'claim-locks')
  mkdirSync(lockDir, { recursive: true })
  writeFileSync(join(lockDir, `${wc.sha256Text('__claim-bindings__')}.lock`), '')
  const r = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'], lockTimeoutMs: 100 })
  assert.equal(r.promoted.length, 0)
  assert.ok(r.skipped.some((s) => s.reason === 'bindings-lock-timeout'))
  assert.equal(existsSync(join(specBase, '.runtime', 'state', 'claim-bindings.json')), false)
})

test('回归②：claim-bindings.json 损坏不得按空账本重复绑定', () => {
  const { specBase } = makeRepo('wc-bindcorrupt-')
  wc.appendWriteClaim(specBase, { claimId: 'bc-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: 'A', anchors: [] })
  const p = join(specBase, '.runtime', 'state', 'claim-bindings.json')
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, '{invalid json')
  const r = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'] })
  assert.equal(r.promoted.length, 0)
  assert.ok(r.skipped.some((s) => s.reason === 'bindings-unreadable'))
  assert.equal(readFileSync(p, 'utf8'), '{invalid json') // 未被覆盖
})

test('回归③：>2000 行全重复内容删除一个重复行——无法定位，保守不给错误锚点', () => {
  const pre = Array(2001).fill('x').join('\n') + '\n'
  const post = Array(2000).fill('x').join('\n') + '\n'
  const r = wc.computeChangedAnchors(pre, post, 'big.js')
  assert.equal(r.removedAnchors.length, 0)
  assert.equal(r.addedAnchors.length, 0)
  assert.equal(r.degraded, true)
  assert.equal(r.positionAmbiguous, true)
})

test('回归④：绑定成功但账本追加失败后，同 change 重试自动补齐账本', () => {
  const { specBase } = makeRepo('wc-backfill-')
  wc.appendWriteClaim(specBase, { claimId: 'bf-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: 'A', anchors: [] })
  const ledger = join(specBase, '.runtime', 'state', 'claims-A.jsonl')
  mkdirSync(ledger, { recursive: true }) // 目录占位 → appendFileSync 失败
  const r1 = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'] })
  const bindings = JSON.parse(readFileSync(join(specBase, '.runtime', 'state', 'claim-bindings.json'), 'utf8'))
  assert.equal(bindings['bf-1'].change, 'A')
  rmSync(ledger, { recursive: true, force: true })
  const r2 = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'] })
  const lines = readFileSync(ledger, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  assert.ok(lines.some((x) => x.claimId === 'bf-1'))
  assert.ok(r2.promoted.includes('bf-1') || r2.skipped.some((s) => s.claimId === 'bf-1'))
  assert.equal(r1.promoted.length, 0) // 首次账本失败不谎报成功
})

test('回归⑤：uniqueDeclaredPaths 缺失不得默认等于 declaredPaths', () => {
  const { specBase } = makeRepo('wc-unique-')
  wc.appendWriteClaim(specBase, { claimId: 'uq-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: null, anchors: [] })
  const r = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'] })
  assert.equal(r.promoted.length, 0)
  assert.ok(r.skipped.some((s) => s.reason === 'unique-not-provided'))
})

test('回归⑥：>2000 行删除位置必须正确并透传 degraded（端到端 Pre/Post→claim→promote→新会话读取）', () => {
  const { cwd, specBase } = makeRepo('wc-bigdel-')
  enableThin(cwd)
  const preLines = []
  for (let i = 0; i < 2002; i++) {
    if (i === 1000) preLines.push('}')       // 第 1001 行：待删除的重复 }
    else if (i === 1499) preLines.push('}')  // 第 1500 行：另一个 }，前后文不同
    else preLines.push(`line${i + 1}`)
  }
  const postLines = preLines.filter((_, i) => i !== 1000)
  const file = join(cwd, 'src', 'big.js')
  writeFileSync(file, preLines.join('\n') + '\n')
  const postText = postLines.join('\n') + '\n'
  const pre = runHook(preHook, payloadBase(cwd, 's1', 't1', 'Write', { file_path: file, content: postText }), cwd)
  assert.equal(pre.status, 0, pre.stderr)
  writeFileSync(file, postText)
  const post = runHook(postHook, payloadBase(cwd, 's1', 't1', 'Write', { file_path: file, content: postText }), cwd)
  assert.equal(post.status, 0, post.stderr)
  const promoted = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/big.js'], uniqueDeclaredPaths: ['src/big.js'] })
  assert.equal(promoted.promoted.length, 1)
  const read = wc.readWriteClaims({ specBase, sessionId: 's2', change: 'A' }) // 新会话读取
  const c = read.find((x) => x.path === 'src/big.js')
  assert.ok(c, '新会话应读到 claim')
  assert.equal(c.verified, true)
  assert.equal(c.degraded, true)
  assert.equal(c.positionAmbiguous, false)
  const removed = c.anchors.filter((a) => a.change === 'removed')
  assert.equal(removed.length, 1)
  assert.equal(removed[0].lineNo, 1001)
})

test('回归⑥b：重复行跑道内删除无法定位时保守不给错误锚点', () => {
  const pre = ['x', '}', '}', '}', 'y'].join('\n')
  const post = ['x', '}', '}', 'y'].join('\n')
  const r = wc.computeChangedAnchors(pre, post, 'dup.js')
  assert.equal(r.degraded, true)
  assert.equal(r.positionAmbiguous, true)
  assert.equal(r.removedAnchors.length, 0)
})

test('回归⑥c：大文件相隔较远两处修改只给变化行锚点，不把中间未变行标成增删', () => {
  const preLines = Array.from({ length: 2002 }, (_, i) => `line${i + 1}`)
  const postLines = [...preLines]
  postLines[9] = 'changed-A'
  postLines[1989] = 'changed-B'
  const r = wc.computeChangedAnchors(preLines.join('\n') + '\n', postLines.join('\n') + '\n', 'far.js')
  assert.equal(r.positionAmbiguous, false)
  assert.equal(r.removedAnchors.length, 2)
  assert.equal(r.addedAnchors.length, 2)
  assert.deepEqual(r.removedAnchors.map((a) => a.lineNo).sort((x, y) => x - y), [10, 1990])
  assert.deepEqual(r.addedAnchors.map((a) => a.lineNo).sort((x, y) => x - y), [10, 1990])
})

test('回归⑥d：positionAmbiguous=true 端到端透传（Pre/Post→claim→promote→新会话读取）', () => {
  const { cwd, specBase } = makeRepo('wc-ambiguous-e2e-')
  enableThin(cwd)
  const preLines = ['a', '}', '}', '}', 'b']
  const postLines = ['a', '}', '}', 'b'] // 三个 } 删一个，无法定位
  const file = join(cwd, 'src', 'dup.js')
  writeFileSync(file, preLines.join('\n') + '\n')
  const postText = postLines.join('\n') + '\n'
  const pre = runHook(preHook, payloadBase(cwd, 's1', 't1', 'Write', { file_path: file, content: postText }), cwd)
  assert.equal(pre.status, 0, pre.stderr)
  writeFileSync(file, postText)
  const post = runHook(postHook, payloadBase(cwd, 's1', 't1', 'Write', { file_path: file, content: postText }), cwd)
  assert.equal(post.status, 0, post.stderr)
  const promoted = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/dup.js'], uniqueDeclaredPaths: ['src/dup.js'] })
  assert.equal(promoted.promoted.length, 1)
  const read = wc.readWriteClaims({ specBase, sessionId: 's2', change: 'A' })
  const c = read.find((x) => x.path === 'src/dup.js')
  assert.ok(c)
  assert.equal(c.verified, true)
  assert.equal(c.degraded, true)
  assert.equal(c.positionAmbiguous, true)
  assert.equal(c.anchors.length, 0)
  const bindings = JSON.parse(readFileSync(join(specBase, '.runtime', 'state', 'claim-bindings.json'), 'utf8'))
  const binding = Object.values(bindings).find((x) => x.path === 'src/dup.js')
  assert.equal(binding.positionAmbiguous, true)
  assert.equal(binding.anchors.length, 0)
})

test('回归⑪：小文件第 2 行插入重复 }——位置歧义，不得以 positionAmbiguous=false 给错误锚点', () => {
  const pre = ['a', '}', 'b'].join('\n')
  const post = ['a', '}', '}', 'b'].join('\n')
  const r = wc.computeChangedAnchors(pre, post, 'ins.js')
  assert.equal(r.positionAmbiguous, true)
  assert.equal(r.degraded, true)
  assert.equal(r.addedAnchors.length, 0)
})

test('回归⑪b：小文件插入重复 } 端到端——positionAmbiguous=true 且 anchors 为空进入账本', () => {
  const { cwd, specBase } = makeRepo('wc-ins-dup-')
  enableThin(cwd)
  const file = join(cwd, 'src', 'ins.js')
  writeFileSync(file, 'a\n}\nb\n')
  const postText = 'a\n}\n}\nb\n'
  const pre = runHook(preHook, payloadBase(cwd, 's1', 't1', 'Write', { file_path: file, content: postText }), cwd)
  assert.equal(pre.status, 0, pre.stderr)
  writeFileSync(file, postText)
  const post = runHook(postHook, payloadBase(cwd, 's1', 't1', 'Write', { file_path: file, content: postText }), cwd)
  assert.equal(post.status, 0, post.stderr)
  const promoted = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/ins.js'], uniqueDeclaredPaths: ['src/ins.js'] })
  assert.equal(promoted.promoted.length, 1)
  const read = wc.readWriteClaims({ specBase, sessionId: 's2', change: 'A' })
  const c = read.find((x) => x.path === 'src/ins.js')
  assert.ok(c)
  assert.equal(c.positionAmbiguous, true)
  assert.equal(c.anchors.length, 0)
  const bindings = JSON.parse(readFileSync(join(specBase, '.runtime', 'state', 'claim-bindings.json'), 'utf8'))
  const binding = Object.values(bindings).find((x) => x.path === 'src/ins.js')
  assert.equal(binding.positionAmbiguous, true)
  assert.equal(binding.anchors.length, 0)
})

test('回归⑫：2002 行删除重复 } 并同时修改末行——精确定位或保守降级，禁止错误锚点', () => {
  const preLines = Array.from({ length: 2002 }, (_, i) => `line${i + 1}`)
  preLines[1000] = '}'
  preLines[1499] = '}'
  preLines[2001] = 'last'
  const postLines = preLines.filter((_, i) => i !== 1000)
  postLines[postLines.length - 1] = 'last2'
  const r = wc.computeChangedAnchors(preLines.join('\n') + '\n', postLines.join('\n') + '\n', 'combo.js')
  if (r.positionAmbiguous) {
    assert.equal(r.removedAnchors.length, 0) // 保守：不给可能错误的删除锚点
    assert.equal(r.addedAnchors.length, 0)
  } else {
    assert.deepEqual(r.removedAnchors.map((a) => a.lineNo), [1001])
    assert.ok(r.addedAnchors.some((a) => a.lineNo === 2001))
  }
})

test('回归⑬：账本末行缺换行时跨会话追加不得拼接 JSON/丢历史', () => {
  const { specBase } = makeRepo('wc-ledger-nonl-')
  wc.appendWriteClaim(specBase, { claimId: 'nl-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: 'A', anchors: [] })
  assert.equal(wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'] }).promoted.length, 1)
  const ledger = join(specBase, '.runtime', 'state', 'claims-A.jsonl')
  const text = readFileSync(ledger, 'utf8')
  writeFileSync(ledger, text.endsWith('\n') ? text.slice(0, -1) : text) // 去掉末行换行
  wc.appendWriteClaim(specBase, { claimId: 'nl-2', ts: 2, sessionId: 's2', toolUseId: 't2', path: 'src/b.js', preHash: 'h3', postHash: 'h4', verified: true, change: 'A', anchors: [] })
  assert.equal(wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's2', declaredPaths: ['src/a.js', 'src/b.js'] }).promoted.length, 1)
  const lines = readFileSync(ledger, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  assert.ok(lines.some((x) => x.claimId === 'nl-1'))
  assert.ok(lines.some((x) => x.claimId === 'nl-2'))
  const third = wc.readWriteClaims({ specBase, sessionId: 's3', change: 'A' })
  assert.ok(third.some((x) => x.claimId === 'nl-1'))
  assert.ok(third.some((x) => x.claimId === 'nl-2'))
  const bindings = JSON.parse(readFileSync(join(specBase, '.runtime', 'state', 'claim-bindings.json'), 'utf8'))
  assert.equal(bindings['nl-1'].change, 'A')
  assert.equal(bindings['nl-2'].change, 'A')
})

test('回归⑨：普通读取只读不修复账本；提升在锁内修复并原子替换', () => {
  const { specBase } = makeRepo('wc-ledger-readonly-')
  const ledger = join(specBase, '.runtime', 'state', 'claims-A.jsonl')
  mkdirSync(dirname(ledger), { recursive: true })
  const corruptText = '{"claimId":"ok","verified":true}\n{"claimId":"broken"'
  writeFileSync(ledger, corruptText)
  const read = wc.readWriteClaims({ specBase, sessionId: 's2', change: 'A' })
  assert.equal(read.length, 0)
  assert.equal(readFileSync(ledger, 'utf8'), corruptText) // 只读未改
  wc.appendWriteClaim(specBase, { claimId: 'ro-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: 'A', anchors: [] })
  const r = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'] })
  assert.equal(r.promoted.length, 1)
  const text = readFileSync(ledger, 'utf8')
  assert.ok(text.includes('ro-1'))
  assert.ok(text.includes('ok'))
  assert.equal(text.endsWith('\n'), true)
  assert.equal(wc.readWriteClaims({ specBase, sessionId: 's2', change: 'A' }).some((x) => x.claimId === 'ro-1'), true)
})

test('回归⑩：两个独立进程并发向同一变更账本提升不同 claim，锁内串行且均不丢失', async () => {
  const { specBase } = makeRepo('wc-ledger-race-')
  wc.appendWriteClaim(specBase, { claimId: 'lr-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: 'A', anchors: [] })
  wc.appendWriteClaim(specBase, { claimId: 'lr-2', ts: 2, sessionId: 's2', toolUseId: 't2', path: 'src/b.js', preHash: 'h3', postHash: 'h4', verified: true, change: 'A', anchors: [] })
  const runner = join(specBase, 'ledger-race-runner.mjs')
  const modUrl = pathToFileURL(join(repoRoot, 'src', 'write-claims.js')).href
  writeFileSync(runner, `
import { promoteSessionClaims } from ${JSON.stringify(modUrl)}
const session = process.argv[2]
const r = promoteSessionClaims({ specBase: ${JSON.stringify(specBase)}, change: 'A', claimSessionId: session, declaredPaths: ['src/a.js','src/b.js'], lockHoldMs: 300 })
console.log(JSON.stringify(r))
`)
  const runAsync = (args) => new Promise((resolve) => {
    const p = spawn(process.execPath, [runner, ...args])
    let out = ''
    let err = ''
    p.stdout.on('data', (d) => { out += d })
    p.stderr.on('data', (d) => { err += d })
    p.on('close', (code) => resolve({ code, out, err }))
  })
  const [p1, p2] = await Promise.all([runAsync(['s1']), runAsync(['s2'])])
  assert.equal(p1.code, 0, p1.err)
  assert.equal(p2.code, 0, p2.err)
  const ledgerPath = join(specBase, '.runtime', 'state', 'claims-A.jsonl')
  const text = readFileSync(ledgerPath, 'utf8')
  const ids = text.split('\n').filter(Boolean).map((l) => JSON.parse(l).claimId)
  assert.ok(ids.includes('lr-1'))
  assert.ok(ids.includes('lr-2'))
  assert.equal(text.endsWith('\n'), true)
})

test('回归⑦：账本残缺尾行——修复后追加并核验可读，新会话可读', () => {
  const { specBase } = makeRepo('wc-ledger-tail-')
  wc.appendWriteClaim(specBase, { claimId: 'lt-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: 'A', anchors: [] })
  const ledger = join(specBase, '.runtime', 'state', 'claims-A.jsonl')
  mkdirSync(dirname(ledger), { recursive: true })
  writeFileSync(ledger, '{"claimId":"old","verified":true}\n{"claimId":"broken"')
  const r = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'] })
  assert.equal(r.promoted.length, 1)
  const lines = readFileSync(ledger, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  assert.ok(lines.some((x) => x.claimId === 'lt-1'))
  assert.ok(lines.some((x) => x.claimId === 'old'))
  const read = wc.readWriteClaims({ specBase, sessionId: 's2', change: 'A' })
  assert.ok(read.some((x) => x.claimId === 'lt-1'))
})

test('回归⑧：账本中间损坏——拒绝盲目追加', () => {
  const { specBase } = makeRepo('wc-ledger-mid-')
  wc.appendWriteClaim(specBase, { claimId: 'lm-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: 'A', anchors: [] })
  const ledger = join(specBase, '.runtime', 'state', 'claims-A.jsonl')
  mkdirSync(dirname(ledger), { recursive: true })
  writeFileSync(ledger, '{"claimId":"broken"\n{"claimId":"ok","verified":true}\n')
  const r = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'] })
  assert.equal(r.promoted.length, 0)
  assert.ok(r.skipped.some((s) => s.reason === 'ledger-corrupt'))
  assert.equal(readFileSync(ledger, 'utf8').includes('lm-1'), false)
})

test('回归⑭：2002 行连续重复 } 跑道删除一个并修改末行——前缀裁剪边界歧义，禁止错误锚点', () => {
  const a = Array.from({ length: 2002 }, (_, i) => 'line' + (i + 1))
  a.fill('}', 1000, 1003)          // 第 1001~1003 行：连续三个 }
  const b = a.slice()
  b.splice(1000, 1)                // 删除其中一个 }（跑道内位置不可区分）
  b[b.length - 1] = 'changed'      // 同时修改末行
  const r = wc.computeChangedAnchors(a.join('\n') + '\n', b.join('\n') + '\n', 'combo-prefix-del.js')
  // 修复前错误结果：removed=[1003,2002]、positionAmbiguous=false（重复行被前缀吸收，中间块计数漏判）
  assert.equal(r.positionAmbiguous, true)
  assert.equal(r.degraded, true)
  assert.equal(r.removedAnchors.length, 0)
  assert.equal(r.addedAnchors.length, 0)
})

test('回归⑭b：连续重复行插入 + 修改末行——插入位置跨前缀裁剪边界歧义', () => {
  const a = Array.from({ length: 2002 }, (_, i) => 'line' + (i + 1))
  const b = a.slice()
  b.splice(1000, 0, a[1000])       // 在第 1001 行前插入连续重复行（跑道一半被前缀吸收）
  b[b.length - 1] = 'changed'
  const r = wc.computeChangedAnchors(a.join('\n') + '\n', b.join('\n') + '\n', 'combo-prefix-ins.js')
  assert.equal(r.positionAmbiguous, true)
  assert.equal(r.degraded, true)
  assert.equal(r.addedAnchors.length, 0)
  assert.equal(r.removedAnchors.length, 0)
})

test('回归⑭c：修改首行 + 连续重复行末端删除——删除位置跨后缀裁剪边界歧义', () => {
  const a = Array.from({ length: 2002 }, (_, i) => 'line' + (i + 1))
  a[1000] = 'end'
  a[1001] = 'end'
  const b = a.slice()
  b[0] = 'changed'
  b.splice(1000, 1)                // 删除连续重复 end 之一（另一半被后缀吸收）
  const r = wc.computeChangedAnchors(a.join('\n') + '\n', b.join('\n') + '\n', 'combo-suffix-del.js')
  assert.equal(r.positionAmbiguous, true)
  assert.equal(r.degraded, true)
  assert.equal(r.removedAnchors.length, 0)
  assert.equal(r.addedAnchors.length, 0)
})

test('回归⑭d：修改首行 + 连续重复行末端插入——插入位置跨后缀裁剪边界歧义', () => {
  const a = Array.from({ length: 2002 }, (_, i) => 'line' + (i + 1))
  a[1000] = 'end'
  const b = a.slice()
  b[0] = 'changed'
  b.splice(1001, 0, 'end')         // 紧邻 end 插入连续重复行（跑道跨后缀边界）
  const r = wc.computeChangedAnchors(a.join('\n') + '\n', b.join('\n') + '\n', 'combo-suffix-ins.js')
  assert.equal(r.positionAmbiguous, true)
  assert.equal(r.degraded, true)
  assert.equal(r.addedAnchors.length, 0)
  assert.equal(r.removedAnchors.length, 0)
})

test('回归⑭e：连续重复行组合编辑 MultiEdit 端到端——positionAmbiguous=true 且 anchors 为空（Pre/Post→claim→promote→新会话读取）', () => {
  const { cwd, specBase } = makeRepo('wc-combo-dup-')
  enableThin(cwd)
  const a = Array.from({ length: 2002 }, (_, i) => 'line' + (i + 1))
  a.fill('}', 1000, 1003)
  const file = join(cwd, 'src', 'combo.js')
  const preText = a.join('\n') + '\n'
  writeFileSync(file, preText)
  // 真实 MultiEdit 组合编辑：删除连续重复 } 之一（跑道位置不可区分）+ 修改末行（可定位）
  const edits = [
    { old_string: 'line1000\n}\n}\n}\nline1004', new_string: 'line1000\n}\n}\nline1004' },
    { old_string: 'line2002', new_string: 'changed' },
  ]
  const pre = runHook(preHook, payloadBase(cwd, 's1', 't1', 'MultiEdit', { file_path: file, edits }), cwd)
  assert.equal(pre.status, 0, pre.stderr)
  let cur = preText
  for (const e of edits) cur = cur.replace(e.old_string, () => e.new_string)
  writeFileSync(file, cur)
  const post = runHook(postHook, payloadBase(cwd, 's1', 't1', 'MultiEdit', { file_path: file, edits }), cwd)
  assert.equal(post.status, 0, post.stderr)
  const promoted = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/combo.js'], uniqueDeclaredPaths: ['src/combo.js'] })
  assert.equal(promoted.promoted.length, 1)
  const read = wc.readWriteClaims({ specBase, sessionId: 's2', change: 'A' }) // 新会话读取
  const c = read.find((x) => x.path === 'src/combo.js')
  assert.ok(c)
  assert.equal(c.verified, true)
  assert.equal(c.positionAmbiguous, true)
  assert.equal(c.anchors.length, 0)
  const bindings = JSON.parse(readFileSync(join(specBase, '.runtime', 'state', 'claim-bindings.json'), 'utf8'))
  const binding = Object.values(bindings).find((x) => x.path === 'src/combo.js')
  assert.equal(binding.positionAmbiguous, true)
  assert.equal(binding.anchors.length, 0)
})

test('T21：无钩子/无 claim 降级——单活跃声明文件无 claims → ambiguous 且流程可继续；无 git → legacyFallback', async () => {
  const co = await import(pathToFileURL(join(repoRoot, 'src', 'change-ownership.js')).href)
  const r = makeRepo('wc-t21-')
  const base = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: r.cwd, encoding: 'utf8' }).stdout.trim()
  mkdirSync(join(r.specBase, 'changes', 'A'), { recursive: true })
  writeFileSync(join(r.specBase, 'changes', 'A', 'flow-state.yaml'), `baseline_commit: ${base}\n`)
  writeFileSync(join(r.specBase, 'changes', 'A', 'design.md'), '# d\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | src/app.js | x |\n')
  writeFileSync(join(r.cwd, 'src', 'app.js'), 'a\nB\nc\n') // 无钩子编辑者改动声明文件
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: 'A' })
  assert.equal(snap.legacyFallback, false) // git 可用：单活跃也不回退旧全仓认领
  const f = snap.files.find((x) => x.path === 'src/app.js')
  assert.ok(f)
  assert.equal(f.declared, true)
  assert.equal(f.attribution, 'ambiguous')
  assert.equal(f.hunks[0].basis, 'unknown')
  // 无 git 仓库 → 环境性不可归属 → legacyFallback=true 并标 degraded，不抛错
  const nogit = mk('wc-nogit-')
  const spec2 = join(nogit, '.sillyspec')
  mkdirSync(join(spec2, 'changes', 'A'), { recursive: true })
  writeFileSync(join(spec2, 'changes', 'A', 'flow-state.yaml'), 'baseline_commit: abc1234\n')
  const snap2 = await co.resolveChangeOwnership({ cwd: nogit, specBase: spec2, change: 'A' })
  assert.equal(snap2.legacyFallback, true)
  assert.equal(snap2.degraded, true)
  assert.deepEqual(snap2.degradedReasons, ['no-git'])
})

test('T27：同会话连续操作两个 change（不同文件）——各 change 只提升自身声明面 claims，不串账；已绑定不重复提升', () => {
  const { specBase } = makeRepo('wc-t27-')
  wc.appendWriteClaim(specBase, { claimId: 't27-a', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'h1', postHash: 'h2', verified: true, change: 'A', anchors: [] })
  wc.appendWriteClaim(specBase, { claimId: 't27-b', ts: 2, sessionId: 's1', toolUseId: 't2', path: 'src/b.js', preHash: 'h3', postHash: 'h4', verified: true, change: 'B', anchors: [] })
  const pa = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'] })
  assert.deepEqual(pa.promoted, ['t27-a'])
  assert.ok(pa.skipped.some((s) => s.claimId === 't27-b' && s.reason === 'bound-other'))
  const pb = wc.promoteSessionClaims({ specBase, change: 'B', claimSessionId: 's1', declaredPaths: ['src/b.js'] })
  assert.deepEqual(pb.promoted, ['t27-b'])
  assert.ok(pb.skipped.some((s) => s.claimId === 't27-a' && s.reason === 'bound-other'))
  const pa2 = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'] })
  assert.deepEqual(pa2.promoted, [])
  assert.ok(pa2.skipped.some((s) => s.claimId === 't27-a' && s.reason === 'already-promoted'))
  const readA = wc.readWriteClaims({ specBase, sessionId: 's9', change: 'A' }).map((c) => c.claimId)
  const readB = wc.readWriteClaims({ specBase, sessionId: 's9', change: 'B' }).map((c) => c.claimId)
  assert.deepEqual(readA, ['t27-a'])
  assert.deepEqual(readB, ['t27-b'])
})

test('T36b：同会话两变更声明同文件逆序提升——各 claim 只按写入期绑定入账，无绑定且多声明者判 ambiguous 不永久锁定', () => {
  const { specBase } = makeRepo('wc-t36b-')
  const decl = { A: ['src/flow.js'], B: ['src/flow.js'] }
  wc.appendWriteClaim(specBase, { claimId: 't36-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/flow.js', preHash: 'h1', postHash: 'h2', verified: true, change: 'A', anchors: [] })
  wc.appendWriteClaim(specBase, { claimId: 't36-2', ts: 2, sessionId: 's1', toolUseId: 't2', path: 'src/flow.js', preHash: 'h3', postHash: 'h4', verified: true, change: 'B', anchors: [] })
  wc.appendWriteClaim(specBase, { claimId: 't36-3', ts: 3, sessionId: 's1', toolUseId: 't3', path: 'src/flow.js', preHash: 'h5', postHash: 'h6', verified: true, change: null, anchors: [] })
  // 逆序：先提升 B
  const pb = wc.promoteSessionClaims({ specBase, change: 'B', claimSessionId: 's1', declaredPaths: ['src/flow.js'], uniqueDeclaredPaths: [], declarationsByChange: decl })
  assert.deepEqual(pb.promoted, ['t36-2'])
  assert.ok(pb.skipped.some((s) => s.claimId === 't36-1' && s.reason === 'bound-other'))
  assert.ok(pb.skipped.some((s) => s.claimId === 't36-3' && s.reason === 'ambiguous-multiple-declarers'))
  const pa = wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/flow.js'], uniqueDeclaredPaths: [], declarationsByChange: decl })
  assert.deepEqual(pa.promoted, ['t36-1'])
  assert.ok(pa.skipped.some((s) => s.claimId === 't36-2' && s.reason === 'bound-other'))
  assert.ok(pa.skipped.some((s) => s.claimId === 't36-3' && s.reason === 'ambiguous-multiple-declarers'))
  const bindings = JSON.parse(readFileSync(join(specBase, '.runtime', 'state', 'claim-bindings.json'), 'utf8'))
  assert.equal(bindings['t36-1'].change, 'A')
  assert.equal(bindings['t36-2'].change, 'B')
  assert.equal(bindings['t36-3'], undefined) // 无绑定 claim 不被任一变更永久锁定
})

test('T27b：提升账本条目保存 preHash/postHash——新会话仅凭账本可延续写前可信链', () => {
  const { specBase } = makeRepo('wc-t27b-')
  wc.appendWriteClaim(specBase, { claimId: 't27b-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: 'pre-abc', postHash: 'post-xyz', verified: true, change: 'A', anchors: [] })
  assert.equal(wc.promoteSessionClaims({ specBase, change: 'A', claimSessionId: 's1', declaredPaths: ['src/a.js'] }).promoted.length, 1)
  const lines = readFileSync(join(specBase, '.runtime', 'state', 'claims-A.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  assert.equal(lines[0].preHash, 'pre-abc') // 修复前：账本条目无写前/写后哈希 → 新会话可信链断
  assert.equal(lines[0].postHash, 'post-xyz')
  const viaLedger = wc.readWriteClaims({ specBase, sessionId: 'someone-else', change: 'A' })[0]
  assert.equal(viaLedger.preHash, 'pre-abc')
  assert.equal(viaLedger.postHash, 'post-xyz')
})

test('T28：Post Hook 写后验证字节化——磁盘非法 UTF-8 字节经有损解码与期望相同也不得通过验证', () => {
  // 纯函数面：有损字节 ≠ 期望（解码后同为 �）；无损时保留 CRLF/CR 容忍
  assert.equal(wc.verifyPostContent({ diskBuffer: Buffer.from([0x80, 0x0a]), expectedPostText: '�\n' }), false)
  assert.equal(wc.verifyPostContent({ diskBuffer: Buffer.from('�\n', 'utf8'), expectedPostText: '�\n' }), true)
  assert.equal(wc.verifyPostContent({ diskBuffer: Buffer.from('a\r\nb\r\n', 'utf8'), expectedPostText: 'a\nb\n' }), true)
  assert.equal(wc.verifyPostContent({ diskBuffer: Buffer.from('a\rb', 'utf8'), expectedPostText: 'a\nb' }), true)
  assert.equal(wc.verifyPostContent({ diskBuffer: Buffer.from([0, 0x80, 0x0a]), expectedPostText: '\0�\n' }), false)
  assert.equal(wc.verifyPostContent({ diskBuffer: Buffer.from([0, 0x0d, 0x0a]), expectedPostText: '\0\n' }), true)
  // 真实 Hook 面：期望 '�\n'，磁盘被替换为 [0x80, 0x0a]（有损解码相同）→ 不得生成 verified claim
  const { cwd, specBase } = makeRepo('wc-t28-')
  enableThin(cwd)
  const file = join(cwd, 'src', 'lossy.js')
  const expected = '�\n'
  const pre = runHook(preHook, payloadBase(cwd, 's1', 't1', 'Write', { file_path: file, content: expected }), cwd)
  assert.equal(pre.status, 0, pre.stderr)
  writeFileSync(file, Buffer.from([0x80, 0x0a]))
  const post = runHook(postHook, payloadBase(cwd, 's1', 't1', 'Write', { file_path: file, content: expected }), cwd)
  assert.equal(post.status, 0, post.stderr)
  assert.ok(post.stderr.includes('skipped_unverified'), '有损解码合并的字节差异必须判 skipped_unverified')
  assert.equal(wc.readWriteClaims({ specBase, sessionId: 's1' }).length, 0)
  // 对照：磁盘字节与期望一致 → verified claim
  const file2 = join(cwd, 'src', 'exact.js')
  const pre2 = runHook(preHook, payloadBase(cwd, 's1', 't2', 'Write', { file_path: file2, content: expected }), cwd)
  assert.equal(pre2.status, 0, pre2.stderr)
  writeFileSync(file2, Buffer.from(expected, 'utf8'))
  const post2 = runHook(postHook, payloadBase(cwd, 's1', 't2', 'Write', { file_path: file2, content: expected }), cwd)
  assert.equal(post2.status, 0, post2.stderr)
  const c = wc.readWriteClaims({ specBase, sessionId: 's1' }).find((x) => x.path === 'src/exact.js')
  assert.ok(c && c.verified === true)
})
