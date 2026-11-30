/**
 * 2026-11-30-command-registry 回归：注册表抽取/校验 + CLI 快照。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { extractRegistryChanges, validateRegistryCommand, COMMAND_CHANGE_ARGS } from '../src/command-registry.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(ROOT, 'bin', 'sillyspec.js')
const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'cmd-reg-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

test('R1 抽取：flag / flag=value / 位置参数 / 未知命令', () => {
  assert.deepEqual(extractRegistryChanges('task', ['task', 'start', '--change', '2026-11-30-x']), ['2026-11-30-x'])
  assert.deepEqual(extractRegistryChanges('task', ['task', 'start', '--change=2026-11-30-y']), ['2026-11-30-y'])
  assert.deepEqual(extractRegistryChanges('taskcard', ['taskcard', '2026-11-30-z']), ['2026-11-30-z'])
  assert.deepEqual(extractRegistryChanges('change-rename', ['change-rename', 'a', 'b']), ['a', 'b'])
  assert.deepEqual(extractRegistryChanges('worktree', ['worktree', 'create', '2026-11-30-w']), ['2026-11-30-w'])
  assert.deepEqual(extractRegistryChanges('gate', ['gate', 'plan', '--change', '2026-11-30-g']), ['2026-11-30-g'])
  assert.deepEqual(extractRegistryChanges('unknown-cmd', ['x', '../evil']), [])
})

test('R2 校验：穿越名抛 usage 错误，合法名通过', () => {
  assert.throws(() => validateRegistryCommand('taskcard', ['taskcard', '../evil']), (e) => e.usage === true && /变更名/.test(e.message))
  assert.throws(() => validateRegistryCommand('change-rename', ['change-rename', 'ok-name', '../evil2']), (e) => e.usage === true)
  assert.doesNotThrow(() => validateRegistryCommand('task', ['task', 'start', '--change', '2026-11-30-legit']))
  assert.doesNotThrow(() => validateRegistryCommand('task', ['task', 'start'])) // 缺值不在此拦
})

test('R3 CLI 快照：注册表命令带穿越名统一 exit 2', () => {
  const cases = [
    ['taskcard', '../evil-a'],
    ['change-rename', '../evil-b', '../evil-c'],
    ['checkpoint', '--change', '../evil-d'],
    ['design-init', '--change', '../evil-e'],
    ['gate', 'plan', '--change', '../evil-f'],
    ['worktree', 'create', '../evil-g'],
  ]
  assert.ok(Object.keys(COMMAND_CHANGE_ARGS).length >= 10, '注册表覆盖面')
  for (const args of cases) {
    const cwd = mk()
    mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), '# fixture\n')
    const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8' })
    assert.equal(r.status, 2, `${args.join(' ')} 应 exit 2（实际 ${r.status}）：${r.stdout}\n${r.stderr}`)
    assert.match(r.stdout + r.stderr, /变更名|路径穿越/, '用法错误说明')
  }
})
