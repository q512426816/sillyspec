/**
 * verify-reuse.test.mjs — C4 验证证据复用规则单测（2026-12-24-agent-verify-reuse / FR-01~FR-04）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const M = await import(pathToFileURL(join(ROOT, '..', 'src', 'verify-reuse.js')).href)
const { REUSE_CONDITIONS, canReuseEvidence, describeReuseRule } = M

test('FR-01 canReuseEvidence：五条件全真 true；任一假/缺省/null 一律 false 且不抛错', () => {
  const all = { codeSame: true, commandAndEnvSame: true, inputAndScopeSame: true, trustedPassedEvidence: true, depsUnchanged: true }
  assert.equal(canReuseEvidence(all), true, '五条件全真可复用')
  for (const c of REUSE_CONDITIONS) {
    assert.equal(canReuseEvidence({ ...all, [c.key]: false }), false, `${c.key}=false 不可复用`)
    const miss = { ...all }; delete miss[c.key]
    assert.equal(canReuseEvidence(miss), false, `缺 ${c.key} 不可复用`)
  }
  for (const bad of [null, undefined, 'x', 123, []]) {
    assert.equal(canReuseEvidence(bad), false, `非法入参 ${String(bad)} → false`)
  }
})

test('FR-02 REUSE_CONDITIONS 5 条 + describeReuseRule 含五条件 / 漂移只重跑受影响项 / 独立全量门保留', () => {
  assert.equal(REUSE_CONDITIONS.length, 5)
  assert.deepEqual(REUSE_CONDITIONS.map((c) => c.key), ['codeSame', 'commandAndEnvSame', 'inputAndScopeSame', 'trustedPassedEvidence', 'depsUnchanged'])
  const t = describeReuseRule()
  for (const k of ['相同代码内容', '相同验证命令及运行环境', '相同验证输入与覆盖范围', '已有可信成功证据', '未发生影响结果的依赖变化']) {
    assert.ok(t.includes(k), `规则句含「${k}」`)
  }
  assert.ok(t.includes('只重跑受影响项'), '含漂移只重跑受影响项')
  assert.ok(t.includes('独立全量门'), '含独立全量门保留')
})

test('FR-03 复用规则在 prompt / agents-instruction / 文档同源在场', () => {
  for (const f of ['templates/agents-instruction.md', 'docs/sillyspec/agent-verify-reuse.md']) {
    const t = readFileSync(join(ROOT, '..', f), 'utf8')
    assert.ok(t.includes('只重跑受影响项'), `${f} 含漂移只重跑受影响项`)
    assert.ok(t.includes('独立全量门'), `${f} 含独立全量门`)
    assert.ok(t.includes('相同验证命令及运行环境') || t.includes('验证证据复用'), `${f} 含复用五条件说明`)
  }
  const p = readFileSync(join(ROOT, '..', 'src', 'run', 'prompt.js'), 'utf8')
  assert.ok(p.includes('verify-reuse.js') && p.includes('describeReuseRule'), 'prompt.js 引用单源注入复用规则')
  assert.ok(p.includes('验证证据复用'), 'prompt.js 铁律行标题在场')
})

test('FR-04 既有铁律行零删除（加法注入核对）', () => {
  const t = readFileSync(join(ROOT, '..', 'src', 'run', 'prompt.js'), 'utf8')
  for (const line of [
    '文档优先：代码产出必须先有对应的设计/规范文档支撑。',
    '**输出纪律（上下文卫生；R12 对撞实测均轮 134K vs 其他轮 181-234K）**',
  ]) {
    assert.ok(t.includes(line), `既有铁律行仍在：${line.slice(0, 20)}`)
  }
})
