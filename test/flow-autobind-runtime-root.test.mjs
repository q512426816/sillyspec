/**
 * 2026-11-30-flow-autobind-runtime-root 回归：flow done 绑定自动补全必须可真实执行。
 *
 * 旧实现引用未声明 platformOpts → ReferenceError 被 fail-soft catch 吞掉 → 空绑定槽永不
 * 自动补全，直接报「未作答」exit 1（agent 无法自救）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { autoFillRequirementBindings } from '../src/flow.js'

const roots = []
function mk(p) { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function makeFixture() {
  const changeDir = mk('flow-autobind-change-')
  const runtimeRoot = mk('flow-autobind-runtime-')
  return { changeDir, runtimeRoot }
}
function writeRun(runtimeRoot, runId, command) {
  const d = join(runtimeRoot, 'verify-runs', runId)
  mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'test-result.json'), JSON.stringify({ command }) + '\n')
}

test('A1 v2 待填行补全', async () => {
  const { changeDir, runtimeRoot } = makeFixture()
  const req = join(changeDir, 'requirements.md')
  const original = [
    '# 需求', '', '## 功能需求', '### FR-01: x', '- 行为句', '',
    '## 测试绑定', 'FR-01: （待填——哪个测试文件）', 'FR-02: 不适用：纯配置', '',
  ].join('\n')
  writeFileSync(req, original)
  writeRun(runtimeRoot, 'run-2026', 'node --test test/foo.test.mjs')

  const filled = await autoFillRequirementBindings({ runtimeRoot, changeDir })
  const after = readFileSync(req, 'utf8')
  assert.equal(filled, 1, `应补全 1 行（实际 ${filled}）`)
  assert.match(after, /^FR-01: .*test\/foo\.test\.mjs/m, `FR-01 应含测试文件（实际：${after}）`)
  assert.ok(after.includes('FR-02: 不适用：纯配置'), '已作答行不被触碰')
})

test('A2 v1 空槽补全', async () => {
  const { changeDir, runtimeRoot } = makeFixture()
  const req = join(changeDir, 'requirements.md')
  writeFileSync(req, ['# 需求', '<!-- AGENT:测试绑定 -->', '', '## 其他', ''].join('\n'))
  writeRun(runtimeRoot, 'run-2026', 'python -m pytest tests/test_api.py')

  const filled = await autoFillRequirementBindings({ runtimeRoot, changeDir })
  const after = readFileSync(req, 'utf8')
  assert.equal(filled, 1, `应补全 1 槽（实际 ${filled}）`)
  assert.match(after, /<!-- AGENT:测试绑定 -->\ntests\/test_api\.py/, `槽下一行应含测试文件（实际：${after}）`)
})

test('A3 无 verify-runs：返回 0 且文件不变', async () => {
  const { changeDir, runtimeRoot } = makeFixture()
  const req = join(changeDir, 'requirements.md')
  const original = 'FR-01: （待填）\n'
  writeFileSync(req, original)
  const filled = await autoFillRequirementBindings({ runtimeRoot, changeDir })
  assert.equal(filled, 0)
  assert.equal(readFileSync(req, 'utf8'), original)
})
