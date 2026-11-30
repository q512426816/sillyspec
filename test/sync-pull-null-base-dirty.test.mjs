/**
 * 2026-11-30-sync-localdirty-null-base 回归：从未成功推送的本地变更不得被自动 pull 覆盖。
 *
 * 旧谓词要求 last_synced_platform_ts 非空——本地已推进但从未 push 的变更被判「不脏」，
 * 自动 pull 直接 import 平台快照重建六表：已完成步骤翻回 pending、审批清空。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import http from 'node:http'
import { ProgressManager } from '../src/progress.js'
import { triggerPull } from '../src/run/shared.js'

const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'pull-null-base-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

test('N1 本地推进且 last_synced=NULL：triggerPull 不 import，完成步骤保留', async () => {
  const cwd = mk()
  const name = '2026-11-30-local-only'
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  const pm = new ProgressManager({ specDir: join(cwd, '.sillyspec') })
  pm.init(cwd)
  pm.initChange(cwd, name)
  // 本地推进：一个已完成步骤
  const progress = pm.read(cwd, name)
  progress.stages = progress.stages || {}
  progress.stages.brainstorm = { status: 'in-progress', steps: [
    { name: 'step-1', status: 'completed', completedAt: '2026-11-30T00:00:00.000Z' },
    { name: 'step-2', status: 'pending' },
  ] }
  pm._write(cwd, progress, name)
  // 本地有修改时间，但从未成功推送（last_synced_platform_ts 保持 NULL）
  const db = pm._ensureDB(cwd).getDb()
  db.prepare('UPDATE changes SET last_local_modified_ts = ?, last_synced_platform_ts = NULL WHERE name = ?').run(1000, name)
  const before = db.prepare('SELECT last_local_modified_ts, last_synced_platform_ts FROM changes WHERE name = ?').get(name)
  assert.equal(Number(before.last_local_modified_ts), 1000)
  assert.equal(before.last_synced_platform_ts, null, '前置：从未成功推送')

  // mock 平台：返回同名变更的「空」进度快照（import 会清掉本地步骤）
  const server = http.createServer((req, res) => {
    if (req.url.includes('/progress') && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        project: { name: 'proj', schema_version: 4 },
        changes: [{ name, current_stage: 'scan', status: 'active', last_active: '2026-08-01T00:00:00.000Z', last_local_modified_ts: 2000 }],
        stages: [], steps: [], batch_progress: [], approvals: [],
        last_pushed_at: '2026-08-01T00:00:00.000Z',
      }))
    } else { res.writeHead(404); res.end() }
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), `platform:\n  url: http://127.0.0.1:${port}\n  token: tok\n`, 'utf8')
  try {
    await triggerPull(cwd, name)
  } finally {
    await new Promise((r) => server.close(r))
  }

  const after = pm.read(cwd, name)
  const steps = after?.stages?.brainstorm?.steps || []
  const s1 = steps.find((s) => s.name === 'step-1')
  assert.ok(s1 && s1.status === 'completed', `本地完成步骤必须保留（实际 ${JSON.stringify(steps)}）`)
})
