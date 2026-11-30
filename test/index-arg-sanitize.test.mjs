/**
 * 2026-11-30-index-arg-sanitize 回归：CLI 参数消毒三处补洞。
 *
 *  1. task start/finish/list --change 穿越名 → exit 2 且不落盘（旧实现 join 后写目录）
 *  2. fourpiece-init --change 穿越名 → exit 2 且不落盘
 *  3. gate <stage> 未知阶段 → exit 2 并给允许清单（旧实现无 white-list）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const BIN = fileURLToPath(new URL('../bin/sillyspec.js', import.meta.url))
const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'cli-sanitize-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function runCli(args, cwd) {
  try {
    const out = execFileSync(process.execPath, [BIN, ...args], {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000,
    })
    return { status: 0, out }
  } catch (e) {
    return { status: e.status, out: `${e.stdout || ''}\n${e.stderr || ''}` }
  }
}

test('S1 task start 穿越名：exit 2 且不落盘', () => {
  const dir = mk()
  mkdirSync(join(dir, '.sillyspec'), { recursive: true })
  const r = runCli(['task', 'start', '--change', '../evil-task', '--task', 'task-01'], dir)
  assert.notEqual(r.status, 0, `应非零拒绝（实际 ${r.status}，输出：${r.out.slice(0, 200)}）`)
  assert.match(r.out, /变更名|路径穿越/, `应说明变更名非法（输出：${r.out.slice(0, 200)}）`)
  assert.ok(!existsSync(join(dir, 'evil-task')), '未创建逃逸目录')
  assert.ok(!existsSync(join(dir, '.sillyspec', '.runtime', 'evil-task')), '未在 runtime 下写越权目录')
})

test('S2 fourpiece-init 穿越名：exit 2 且不落盘', () => {
  const dir = mk()
  mkdirSync(join(dir, '.sillyspec'), { recursive: true })
  const r = runCli(['fourpiece-init', '--change', '../evil-fp'], dir)
  assert.notEqual(r.status, 0, `应非零拒绝（实际 ${r.status}，输出：${r.out.slice(0, 200)}）`)
  assert.match(r.out, /变更名|路径穿越/)
  assert.ok(!existsSync(join(dir, 'evil-fp')), '未创建逃逸目录')
  assert.ok(!existsSync(join(dir, '.sillyspec', 'evil-fp')), '未在 .sillyspec 下写越权目录')
})

test('S3 gate 未知阶段：exit 2 且给出允许清单', () => {
  const dir = mk()
  mkdirSync(join(dir, '.sillyspec'), { recursive: true })
  const r = runCli(['gate', '../trav', '--change', '2026-11-30-ok-name'], dir)
  assert.equal(r.status, 2, `应 exit 2（实际 ${r.status}，输出：${r.out.slice(0, 300)}）`)
  assert.match(r.out, /未知阶段/, `应报未知阶段（输出：${r.out.slice(0, 300)}）`)
  assert.match(r.out, /允许/, '应一次给出允许阶段清单')
})

test('S4 合法名正例：fourpiece-init 正常生成（零回归）', () => {
  const dir = mk()
  mkdirSync(join(dir, '.sillyspec'), { recursive: true })
  const r = runCli(['fourpiece-init', '--change', '2026-11-30-ok-name'], dir)
  assert.equal(r.status, 0, `合法名应成功（实际 ${r.status}，输出：${r.out.slice(0, 300)}）`)
  assert.ok(existsSync(join(dir, '.sillyspec', 'changes', '2026-11-30-ok-name', 'requirements.md')), '骨架文件已生成')
})
