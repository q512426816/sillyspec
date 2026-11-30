/**
 * 2026-11-30-endpoint-scan-fixes 回归：行号游标 / 目录排除收窄 / .d.ts 排除。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { makeLineCounter, scanBackendEndpoints } from '../src/endpoint-extractor.js'

const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'ep-scan-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

test('E1 行号计数器：结果正确且大规模查询亚线性（一次扫描）', () => {
  const c = makeLineCounter('a\nbb\nccc\nd')
  assert.equal(c(5), 3)
  assert.equal(c(0), 1)
  const big = 'x\n'.repeat(400_000) // ~800KB
  const counter = makeLineCounter(big)
  const t0 = Date.now()
  let sum = 0
  for (let i = 0; i < 5000; i++) sum += counter((i * 7919) % big.length)
  const ms = Date.now() - t0
  assert.ok(sum > 0)
  assert.ok(ms < 200, `5000 次查询应 <200ms（旧实现每次全文 split，实际 ${ms}ms）`)
})

test('E2 目录排除收窄：latest/contest 不再被 /test/i 误排', () => {
  const root = mk()
  for (const dir of ['latest', 'contest']) {
    mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, dir, 'app.js'), `router.get("/${dir}")`)
  }
  mkdirSync(join(root, 'test'), { recursive: true })
  writeFileSync(join(root, 'test', 'app.js'), 'router.get("/should-exclude")')
  const eps = scanBackendEndpoints(root)
  const paths = eps.map((e) => e.path)
  assert.ok(paths.includes('/latest'), `latest 目录路由应被扫到（实际 ${JSON.stringify(paths)}）`)
  assert.ok(paths.includes('/contest'), 'contest 目录路由应被扫到')
  assert.ok(!paths.includes('/should-exclude'), 'test 目录仍排除')
})

test('E3 .d.ts 按文件名排除', () => {
  const root = mk()
  writeFileSync(join(root, 'app.ts'), 'router.get("/ok")')
  writeFileSync(join(root, 'types.d.ts'), 'router.get("/dts")')
  const paths = scanBackendEndpoints(root).map((e) => e.path)
  assert.ok(paths.includes('/ok'))
  assert.ok(!paths.includes('/dts'), `.d.ts 不应扫出路由（实际 ${JSON.stringify(paths)}）`)
})
