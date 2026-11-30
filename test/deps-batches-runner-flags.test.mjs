/**
 * 2026-11-30-deps-batches-runner-flags-wire 回归：buildDepsBatches 必须真实读取 runner_flags。
 *
 * 旧实现函数体引用未声明的 specBase → readRunnerFlags 抛 ReferenceError 被空 catch 吞掉 →
 * runner_flags/py_runner_flags 配置从未生效（大仓依赖批慢 3-6 倍并在超时帽被截断判失败）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { buildDepsBatches } from '../src/verify-postcheck.js'

const roots = []
function mk(p) { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function makeRepo() {
  const repo = mk('deps-flags-')
  mkdirSync(join(repo, 'test'), { recursive: true })
  writeFileSync(join(repo, 'test', 'a.test.mjs'), 'import { test } from "node:test"\ntest("x", () => {})\n')
  writeFileSync(join(repo, 'test_x.py'), 'def test_x():\n    assert True\n')
  return repo
}
function makeSpec(flagsYaml) {
  const spec = mk('deps-flags-spec-')
  writeFileSync(join(spec, 'local.yaml'), `runner_flags:\n  js: --test-concurrency=1\n  py: -n auto\n`)
  return spec
}
const batchOf = (batches, short) => batches.find((b) => b.short === short && b.command)

test('F1 js 批命令含 runner_flags（文件参数之前）', () => {
  const repo = makeRepo()
  const spec = makeSpec()
  const batches = buildDepsBatches({ deps: ['test/a.test.mjs'], cwd: repo, specBase: spec })
  const js = batchOf(batches, 'js')
  assert.ok(js, `应有 js 批（实际 ${JSON.stringify(batches.map((b) => b.name))}）`)
  assert.match(js.command, /--test-concurrency=1/, `js 批命令须含 flags（实际：${js.command}）`)
  assert.ok(js.command.indexOf('--test-concurrency=1') < js.command.indexOf('test/a.test.mjs'),
    'flags 必须位于文件参数之前（node 参数解析在首个位置参数处截断）')
})

test('F2 py 批命令含 runner_flags', () => {
  const repo = makeRepo()
  const spec = makeSpec()
  const batches = buildDepsBatches({ deps: ['test_x.py'], cwd: repo, specBase: spec })
  const py = batchOf(batches, 'py')
  assert.ok(py, `应有 py 批（实际 ${JSON.stringify(batches.map((b) => b.name))}）`)
  assert.match(py.command, /-n auto/, `py 批命令须含 flags（实际：${py.command}）`)
  assert.match(py.command, /pytest/, 'py 批仍走 pytest 运行器')
})

test('F3 未配置/无 specBase：零注入零回归', () => {
  const repo = makeRepo()
  const noSpec = buildDepsBatches({ deps: ['test/a.test.mjs'], cwd: repo })
  const js = batchOf(noSpec, 'js')
  assert.ok(js, '无 specBase 仍正常组卷')
  assert.doesNotMatch(js.command, /--test-concurrency=1/, '无配置不得注入 flags')

  const emptySpec = mk('deps-flags-empty-')
  const withEmpty = buildDepsBatches({ deps: ['test_x.py'], cwd: repo, specBase: emptySpec })
  const py = batchOf(withEmpty, 'py')
  assert.ok(py && !/-n auto/.test(py.command), '无 local.yaml 不得注入 flags')
})
