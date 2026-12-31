/**
 * 2026-12-31-test-strategy-slimming：项目级 tdd 档位读取与 {TDD_POLICY} 注入最小单测
 *
 * 覆盖：
 *   ① readTddMode：缺省/缺文件 → auto；off/strict/auto 解析；坏值 fail-soft → auto；CRLF 与行尾注释宽容
 *   ② renderTddPolicyLine：三档各一行、互不相同；未知档回落 auto
 *   ③ outputStep：{TDD_POLICY} 按当前档位替换（strict / 缺省 auto），无占位符残留
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readTddMode, renderTddPolicyLine, TDD_MODES, TDD_POLICY_LINES } from '../src/tdd-policy.js'
import { outputStep } from '../src/run/prompt.js'

function makeSpec() {
  const root = mkdtempSync(join(tmpdir(), 'tdd-policy-'))
  const specBase = join(root, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  return { root, specBase }
}
function cleanup(fx) {
  try { rmSync(fx.root, { recursive: true, force: true }) } catch { /* Windows 句柄迟滞容忍 */ }
}
function writeLocal(specBase, text) {
  writeFileSync(join(specBase, 'local.yaml'), text, 'utf8')
}

test('① readTddMode：缺省/缺文件 → auto', () => {
  const fx = makeSpec()
  try {
    assert.equal(readTddMode(fx.specBase), 'auto', '无 local.yaml → auto')
    writeLocal(fx.specBase, 'commands:\n  lint: node x\n')
    assert.equal(readTddMode(fx.specBase), 'auto', '无 tdd 键 → auto')
  } finally { cleanup(fx) }
})

test('② readTddMode：三态解析 + 坏值 fail-soft + CRLF/注释宽容', () => {
  const fx = makeSpec()
  try {
    writeLocal(fx.specBase, 'tdd: off\n')
    assert.equal(readTddMode(fx.specBase), 'off', 'tdd: off 解析')
    writeLocal(fx.specBase, 'tdd: strict\r\n')
    assert.equal(readTddMode(fx.specBase), 'strict', 'CRLF 下 strict 解析')
    writeLocal(fx.specBase, 'tdd: AUTO # 大小写与行尾注释\n')
    assert.equal(readTddMode(fx.specBase), 'auto', '大小写/行尾注释宽容')
    writeLocal(fx.specBase, 'tdd: bogus\n')
    assert.equal(readTddMode(fx.specBase), 'auto', '非法值 fail-soft → auto')
    assert.deepEqual(TDD_MODES, ['auto', 'off', 'strict'], '三态枚举（无 forbid/无 env 覆盖）')
  } finally { cleanup(fx) }
})

test('③ renderTddPolicyLine：三档各一行互不相同 + 未知档回落 auto', () => {
  const lines = TDD_MODES.map((m) => renderTddPolicyLine(m))
  assert.ok(lines.every((l) => typeof l === 'string' && l.length > 0), '三档均有非空策略行')
  assert.equal(new Set(lines).size, 3, '三档策略行互不相同')
  assert.equal(renderTddPolicyLine('bogus'), TDD_POLICY_LINES.auto, '未知档回落 auto')
})

test('④ outputStep：{TDD_POLICY} 按当前档位替换、无残留', async () => {
  const fx = makeSpec()
  try {
    const changeName = '2026-12-31-tdd-policy-test'
    const changeDir = join(fx.specBase, 'changes', changeName)
    mkdirSync(changeDir, { recursive: true })
    writeFileSync(join(changeDir, 'tasks.md'), '# T\n\n- [ ] task-01: x\n', 'utf8')
    const steps = [{ name: 't', prompt: '策略行：{TDD_POLICY}\n' }]
    const capture = async () => {
      const orig = console.log
      const parts = []
      console.log = (...a) => parts.push(a.map((x) => String(x)).join(' '))
      try { await outputStep('execute', 0, steps, fx.root, changeName, 'tdd-proj', { specRoot: fx.specBase }) } finally { console.log = orig }
      return parts.join('\n')
    }
    writeLocal(fx.specBase, 'tdd: strict\n')
    const outStrict = await capture()
    assert.ok(outStrict.includes(TDD_POLICY_LINES.strict), 'strict 档注入 strict 策略行')
    assert.ok(!outStrict.includes('{TDD_POLICY}'), '占位符已替换无残留')
    writeLocal(fx.specBase, 'commands:\n  lint: x\n')
    const outAuto = await capture()
    assert.ok(outAuto.includes(TDD_POLICY_LINES.auto), '缺省档注入 auto 策略行')
  } finally { cleanup(fx) }
})
