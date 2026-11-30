/**
 * 2026-11-30-platform-pointer-atomic-write 回归：平台指针三写必须原子。
 *
 * 旧实现用裸 writeFileSync 分三次写：进程被杀/并发读者可读到半截 JSON，所有平台命令
 * 硬失败需人工重扫。原子写后读者只看到旧文件或完整新文件。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { writePlatformPointer } from '../src/run/shared.js'

const SHARED_SRC = fileURLToPath(new URL('../src/run/shared.js', import.meta.url))
const roots = []
function mk(p) { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function makeFixture() {
  const cwd = mk('pointer-atomic-cwd-')
  const specRoot = mk('pointer-atomic-spec-')
  return { cwd, specRoot }
}
const listTmp = (dir) => readdirSync(dir).filter((n) => n.endsWith('.tmp'))

test('P1 源码契约：writePlatformPointer 三写均为 writeAtomicSync', () => {
  const src = readFileSync(SHARED_SRC, 'utf8')
  const start = src.indexOf('export function writePlatformPointer')
  assert.ok(start >= 0, '函数存在')
  const end = src.indexOf('\n}\n', start)
  const body = src.slice(start, end > start ? end : undefined)
  assert.equal((body.match(/writeAtomicSync\(/g) || []).length >= 3, true,
    '三处落盘应使用 writeAtomicSync')
  assert.equal(/writeFileSync\(/.test(body), false,
    'writePlatformPointer 内不得残留裸 writeFileSync')
})

test('P2 三文件有效且无 tmp 残留', () => {
  const { cwd, specRoot } = makeFixture()
  const okv = writePlatformPointer(cwd, { specRoot, workspaceId: 'w1' })
  assert.equal(okv, true)
  const scan = JSON.parse(readFileSync(join(specRoot, '.runtime', 'platform-scan.json'), 'utf8'))
  assert.equal(scan.specRoot, specRoot)
  const pointer = JSON.parse(readFileSync(join(cwd, '.sillyspec-platform.json'), 'utf8'))
  assert.equal(pointer.workspaceId, 'w1')
  const decl = JSON.parse(readFileSync(join(cwd, '.sillyspec-platform-managed'), 'utf8'))
  assert.equal(decl.managed, true)
  assert.deepEqual(listTmp(join(cwd)), [], 'cwd 无 *.tmp 残留')
  assert.deepEqual(listTmp(join(specRoot, '.runtime')), [], 'spec .runtime 无 *.tmp 残留')
})

test('P3 声明路径被目录占用：返回 false 且既有文件仍可解析（非破坏）', () => {
  const { cwd, specRoot } = makeFixture()
  assert.equal(writePlatformPointer(cwd, { specRoot, workspaceId: 'w1' }), true)
  rmSync(join(cwd, '.sillyspec-platform-managed'), { force: true })
  mkdirSync(join(cwd, '.sillyspec-platform-managed')) // 目标位置被同名目录占用 → 原子写 rename 必失败
  const okv = writePlatformPointer(cwd, { specRoot, workspaceId: 'w2' })
  assert.equal(okv, false, '失败返回 false 不抛')
  const pointer = JSON.parse(readFileSync(join(cwd, '.sillyspec-platform.json'), 'utf8'))
  assert.ok(pointer && typeof pointer === 'object', '已写指针仍为可解析 JSON（无半截）')
  assert.ok(existsSync(join(specRoot, '.runtime', 'platform-scan.json')), 'scan 文件保持完整')
  assert.deepEqual(listTmp(join(cwd)), [], '失败路径也不留 tmp（rename 后即清）')
})
