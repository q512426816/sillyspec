/**
 * 2026-11-30-runtime-root-passthrough 回归：--runtime-root 全链同源。
 *
 * 1) flow start 把 draft-ledger 写到 --runtime-root（不再落 specBase/.runtime）；
 * 2) flow approve 用同一 runtime root 读到 ledger（不降级放行）；
 * 3) complete.js 的 user-inputs/会话账本走 resolveRuntimeRoot（源码契约）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(ROOT, 'bin', 'sillyspec.js')
const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'rt-pass-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function cli(cwd, args) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, SILLYSPEC_DISABLE_HOOKS: '1' } })
}

test('R1 flow start/approve 与 --runtime-root 同源（ledger 不在 specBase/.runtime）', () => {
  const cwd = mk()
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  const runtimeRoot = join(cwd, 'rt-x')
  const change = '2026-11-30-rt-pass'
  writeFileSync(join(specBase, 'local.yaml'), '# test fixture\n')
  const start = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--runtime-root', runtimeRoot, '--no-review', '--autopilot', '--title', '运行根透传的回归演练验证', '--input', '运行根透传的回归演练验证\n\n成功标准：\n- ledger 落在指定 runtime root\n- approve 同源读取'])
  assert.equal(start.status, 0, `flow start 应成功：${start.stdout}\n${start.stderr}`)
  const ledgerInRt = join(runtimeRoot, 'state', `draft-ledger-${change}.json`)
  assert.ok(existsSync(ledgerInRt), `draft-ledger 应落 --runtime-root（实际查找 ${ledgerInRt}）`)
  assert.ok(!existsSync(join(specBase, '.runtime', 'state', `draft-ledger-${change}.json`)), '不得回落到 specBase/.runtime')

  const approve = cli(cwd, ['flow', 'approve', '--change', change, '--runtime-root', runtimeRoot, '--user-confirmed'])
  // 同源读取的判别信号：ledger 在场 → 真校验（骨架未填必报 spec 断点拒收 exit 1）；
  // 若 approve 未透传 runtime root（ledger 缺席）则会降级放行 exit 0——两种出口可区分。
  assert.equal(approve.status, 1, `approve 应读到 ledger 并真校验：${approve.stdout}\n${approve.stderr}`)
  assert.match(approve.stdout + approve.stderr, /spec 断点未批准|工件校验|violations/, 'approve 输出含真校验拒收')
})

test('R2 complete.js 运行期产物走 resolveRuntimeRoot（源码契约）', () => {
  const src = readFileSync(join(ROOT, 'src/run/complete.js'), 'utf8')
  assert.ok(/const runtimeRoot = resolveRuntimeRoot\(platformOpts \|\| \{\}, specBase\)/.test(src), 'complete.js 定义 runtimeRoot')
  assert.ok(/join\(runtimeRoot, 'user-inputs\.md'\)/.test(src), 'user-inputs 落 runtimeRoot')
  assert.ok(!/join\(specBase, '\.runtime', 'user-inputs\.md'\)/.test(src), '不再硬编码 specBase/.runtime')
  assert.ok(/runtimeStatePath\(runtimeRoot,/.test(src), '会话账本落 runtimeRoot')
})
