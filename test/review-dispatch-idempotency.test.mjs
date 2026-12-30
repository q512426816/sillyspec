/**
 * review-dispatch-idempotency.test.mjs — FR-04 评审派发幂等
 *
 * 覆盖：
 *   ① planReviewDispatch：首次创建确定性 ID；同材料 active 重入复用同一 ID（不改 issued_at）；
 *   ② 显式重派 / 材料变化 / 过期 / 取消后 → generation+1 换新 ID 且旧派发入 history 标失效；
 *   ③ 取消（cancel）置 cancelled 并入 history；已取消后下次生成新 ID；
 *   ④ TTL 配置解析（缺省 24h / 正整数覆盖 / 坏值 fail-soft）；
 *   ⑤ withReviewDispatchLock 双进程并发：同材料只产生一个 active 派发（同一确定性 ID）；
 *   ⑥ validateRealReviewEvidence 派发状态校验：active 可消费、consumed 仅复核允许、superseded/cancelled/expired 拒收隔离。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'

const ROOT = dirname(fileURLToPath(import.meta.url))
const {
  planReviewDispatch, reviewDispatchIdFor, resolveReviewDispatchTtlMs, withReviewDispatchLock, REVIEW_DISPATCH_TTL_DEFAULT_HOURS,
} = await import(pathToFileURL(join(ROOT, '..', 'src', 'review-dispatch.js')).href)
const { validateRealReviewEvidence } = await import(pathToFileURL(join(ROOT, '..', 'src', 'flow.js')).href)

const T0 = Date.UTC(2026, 11, 30, 0, 0, 0)
const TTL = 24 * 3600 * 1000
const MAT = 'material-abc'

test('① 首次创建 → 确定性 ID；同材料 active 重入复用同一 ID（不刷新 issued_at）', () => {
  const d1 = planReviewDispatch({ existing: null, materialKey: MAT, head: 'h1', designSha256: 'd1', patchFingerprint: 'p1', requirementsSha256: 'r1', ttlMs: TTL, nowMs: T0 })
  assert.equal(d1.action, 'created')
  assert.equal(d1.id, reviewDispatchIdFor(MAT, 0))
  assert.equal(d1.dispatch.state, 'active')
  assert.equal(d1.dispatch.generation, 0)
  assert.equal(d1.dispatch.expires_at, new Date(T0 + TTL).toISOString())
  const d2 = planReviewDispatch({
    existing: d1.dispatch, history: d1.history, materialKey: MAT, head: 'h1', designSha256: 'd1', patchFingerprint: 'p1', requirementsSha256: 'r1',
    ttlMs: TTL, nowMs: T0 + 60_000,
  })
  assert.equal(d2.action, 'reused')
  assert.equal(d2.id, d1.id, '重入复用同一派发 ID')
  assert.equal(d2.changed, false)
  assert.deepEqual(d2.dispatch, d1.dispatch, '复用不改记录（issued_at/expires_at 不变）')
})

test('② 显式重派 / 材料变化 / 过期 → generation+1 新 ID 且旧派发入 history', () => {
  const d1 = planReviewDispatch({ existing: null, materialKey: MAT, head: 'h1', designSha256: 'd1', patchFingerprint: 'p1', ttlMs: TTL, nowMs: T0 })
  // 显式重派
  const r1 = planReviewDispatch({ existing: d1.dispatch, history: d1.history, materialKey: MAT, explicitRedispatch: true, ttlMs: TTL, nowMs: T0 + 1000 })
  assert.equal(r1.action, 'rotated:explicit_redispatch')
  assert.notEqual(r1.id, d1.id)
  assert.equal(r1.dispatch.generation, 1)
  assert.equal(r1.history.length, 1)
  assert.equal(r1.history[0].id, d1.id)
  assert.equal(r1.history[0].state, 'superseded')
  // 材料变化
  const r2 = planReviewDispatch({ existing: r1.dispatch, history: r1.history, materialKey: 'material-new', ttlMs: TTL, nowMs: T0 + 2000 })
  assert.equal(r2.action, 'rotated:material_changed')
  assert.notEqual(r2.id, r1.id)
  assert.equal(r2.dispatch.material_key, 'material-new')
  assert.equal(r2.dispatch.generation, 2)
  assert.equal(r2.history[r2.history.length - 1].reason, 'material_changed')
  // 过期（同材料：需排除 reused 条件——过期即换）
  const EXP = T0 + 2000 + TTL + 1
  const r3 = planReviewDispatch({ existing: r2.dispatch, history: r2.history, materialKey: 'material-new', ttlMs: TTL, nowMs: EXP })
  assert.equal(r3.action, 'rotated:expired')
  assert.notEqual(r3.id, r2.id)
  assert.equal(r3.dispatch.generation, 3)
  assert.equal(r3.history[r3.history.length - 1].state, 'expired')
  // 过期后同材料重入不受旧过期派发影响：再用新时间仍应复用新派发
  const r4 = planReviewDispatch({ existing: r3.dispatch, history: r3.history, materialKey: 'material-new', ttlMs: TTL, nowMs: EXP + 1 })
  assert.equal(r4.action, 'reused')
  assert.equal(r4.id, r3.id)
})

test('③ 取消：置 cancelled 入 history；取消后再入生成新 ID；无可取消派发为 noop', () => {
  const noop = planReviewDispatch({ existing: null, materialKey: MAT, cancel: true, nowMs: T0 })
  assert.equal(noop.action, 'cancel_noop')
  assert.equal(noop.changed, false)
  const d1 = planReviewDispatch({ existing: null, materialKey: MAT, ttlMs: TTL, nowMs: T0 })
  const c = planReviewDispatch({ existing: d1.dispatch, history: d1.history, materialKey: MAT, cancel: true, nowMs: T0 + 500 })
  assert.equal(c.action, 'cancelled')
  assert.equal(c.id, d1.id)
  assert.equal(c.dispatch.state, 'cancelled')
  assert.equal(c.history.length, 1)
  assert.equal(c.history[0].state, 'cancelled')
  // 取消后下次同材料 → 换新 ID（不复活旧 ID）
  const next = planReviewDispatch({ existing: c.dispatch, history: c.history, materialKey: MAT, ttlMs: TTL, nowMs: T0 + 600 })
  assert.equal(next.action, 'rotated:after_cancelled')
  assert.notEqual(next.id, d1.id)
  assert.equal(next.dispatch.generation, 1)
  assert.equal(next.dispatch.state, 'active')
})

test('④ TTL 解析：缺省 24h、正整数小时覆盖、坏值 fail-soft 回缺省', () => {
  assert.equal(REVIEW_DISPATCH_TTL_DEFAULT_HOURS, 24)
  assert.equal(resolveReviewDispatchTtlMs(''), 24 * 3600 * 1000)
  assert.equal(resolveReviewDispatchTtlMs('review_dispatch_ttl_hours: 2\n'), 2 * 3600 * 1000)
  assert.equal(resolveReviewDispatchTtlMs('review_dispatch_ttl_hours: 0\n'), 24 * 3600 * 1000)
  assert.equal(resolveReviewDispatchTtlMs('review_dispatch_ttl_hours: abc\n'), 24 * 3600 * 1000)
  assert.equal(resolveReviewDispatchTtlMs('flow:\n  mode: thin\n'), 24 * 3600 * 1000)
})

test('⑤ 双进程并发重入：同材料只产生一个 active 派发（同一确定性 ID）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rdi-conc-'))
  try {
    const recPath = join(dir, 'record.json')
    writeFileSync(recPath, JSON.stringify({ existing: null, history: [] }))
    const modUrl = pathToFileURL(join(ROOT, '..', 'src', 'review-dispatch.js')).href
    const script = `
      import { readFileSync, writeFileSync } from 'node:fs';
      import { planReviewDispatch, withReviewDispatchLock } from ${JSON.stringify(modUrl)};
      const dir = process.argv[1], rec = process.argv[2];
      const out = withReviewDispatchLock(dir, () => {
        const cur = JSON.parse(readFileSync(rec, 'utf8'));
        const d = planReviewDispatch({ existing: cur.existing, history: cur.history, materialKey: 'conc-mat', head: 'h', ttlMs: 3600000, nowMs: 1000 });
        if (d.changed) writeFileSync(rec, JSON.stringify({ existing: d.dispatch, history: d.history }));
        return { action: d.action, id: d.id };
      });
      process.stdout.write(JSON.stringify(out));
    `
    const runChild = () => new Promise((resolve, reject) => {
      const p = spawn(process.execPath, ['--input-type=module', '-e', script, dir, recPath], { stdio: ['ignore', 'pipe', 'pipe'] })
      let out = '', err = ''
      p.stdout.on('data', (d) => { out += d })
      p.stderr.on('data', (d) => { err += d })
      p.on('close', (code) => (code === 0 ? resolve(JSON.parse(out)) : reject(new Error(`child exit ${code}: ${err}`))))
    })
    const [a, b] = await Promise.all([runChild(), runChild()])
    assert.equal(a.id, b.id, `双进程应得到同一派发 ID：${JSON.stringify([a, b])}`)
    const actions = [a.action, b.action].sort()
    assert.deepEqual(actions, ['created', 'reused'], `恰一创建一复用：${actions}`)
    const final = JSON.parse(readFileSync(recPath, 'utf8'))
    assert.equal(final.existing.id, a.id)
    assert.equal(final.existing.state, 'active')
    assert.equal(final.history.length, 0, '未产生额外历史轮换')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('⑥ validateRealReviewEvidence 派发状态：active 可消费、consumed 仅复核、旧态拒收隔离', async () => {
  const raw = JSON.stringify({ schemaVersion: 1, verdict: 'PASS', findings: [], reviewer: 'subagent', reviewDispatchId: 'disp-1' }) + '\n'
  const digest = createHash('sha256').update(raw.replace(/\r\n/g, '\n')).digest('hex')
  const ctx = { design_sha256: 'd1', patch_fingerprint: 'p1' }
  const binding = { review_kind: 'real', dispatch_id: 'disp-1', review_sha256: digest, review_verdict: 'PASS', design_sha256: 'd1', patch_fingerprint: 'p1' }
  const active = await validateRealReviewEvidence({ raw, binding, dispatch: { id: 'disp-1', state: 'active', design_sha256: 'd1', patch_fingerprint: 'p1' }, ctx })
  assert.equal(active.ok, true, JSON.stringify(active))
  const consumedReject = await validateRealReviewEvidence({ raw, binding, dispatch: { id: 'disp-1', state: 'consumed', design_sha256: 'd1', patch_fingerprint: 'p1' }, ctx })
  assert.equal(consumedReject.ok, false)
  assert.match(consumedReject.reason, /派发状态=consumed/)
  const consumedAllow = await validateRealReviewEvidence({ raw, binding, dispatch: { id: 'disp-1', state: 'consumed', design_sha256: 'd1', patch_fingerprint: 'p1' }, ctx, allowConsumed: true })
  assert.equal(consumedAllow.ok, true)
  for (const st of ['superseded', 'cancelled', 'expired']) {
    const r = await validateRealReviewEvidence({ raw, binding, dispatch: { id: 'disp-1', state: st, design_sha256: 'd1', patch_fingerprint: 'p1' }, ctx, allowConsumed: true })
    assert.equal(r.ok, false, `${st} 必须拒收`)
    assert.match(r.reason, new RegExp(`派发状态=${st}`))
    assert.equal(r.quarantine, true, '旧派发迟到结果隔离')
  }
})
