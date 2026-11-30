/**
 * 2026-11-30-cli-rejection-matrix 回归：跨命令拒绝矩阵 + 用法错退出码统一。
 *
 * 代表命令带穿越/非法 --change（或位置参数）必须：非零、exit 2（用法错统一码）、不越界写盘。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(ROOT, 'bin', 'sillyspec.js')
const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'cli-matrix-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function cli(cwd, args) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' })
}

const CASES = [
  ['task', 'start', '--change', '../evil-a', '--task', 'task-01'],
  ['fourpiece-init', '--change', '../evil-b'],
  ['design-init', '--change', '../evil-c'],
  ['delta', '--change', '../evil-d'],
  ['symbol-impact', '--change', '../evil-e'],
  ['prefill-refresh', '--change', '../evil-f'],
  ['gate', '../evil-g', '--change', '2026-11-30-ok'],
  ['taskcard', '../evil-h'],
]

test('M1 拒绝矩阵：穿越名在各代表命令统一 exit 2 且不越界写盘', () => {
  for (const args of CASES) {
    const cwd = mk()
    mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), '# fixture\n')
    const r = cli(cwd, args)
    const label = args.join(' ')
    assert.equal(r.status, 2, `${label} 应 exit 2（实际 ${r.status}）：${r.stdout}\n${r.stderr}`)
    assert.match(r.stdout + r.stderr, /变更名|路径穿越|未知阶段|用法|非法的变更名|非法阶段/i, `${label} 应有用法错误说明`)
    for (const bad of ['evil-a', 'evil-b', 'evil-c', 'evil-d', 'evil-e', 'evil-f', 'evil-g', 'evil-h']) {
      assert.ok(!existsSync(join(cwd, bad)) && !existsSync(join(cwd, '.sillyspec', bad)), `${label} 不得越界写盘（${bad}）`)
    }
  }
})
