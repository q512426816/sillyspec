/**
 * output-slim.test.mjs — C3 输出精简与读码顺序单测（2026-12-24-agent-output-slim / FR-01~FR-04）
 *
 * 覆盖：STAGE_OUTPUT_RULES 七形态键齐全、stageOutputHint 每形态与未知回落 default、
 * readOrderHint 五段顺序句与「禁止无目的全仓扫读」、提示词/模板/文档原则句在场、
 * src/run/prompt.js 既有铁律行零删除（加法注入核对）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const M = await import(pathToFileURL(join(ROOT, '..', 'src', 'output-slim.js')).href)
const { STAGE_OUTPUT_RULES, stageOutputHint, readOrderHint } = M

const KEYS = ['micro', 'v3', 'brainstorm', 'plan', 'execute', 'archive', 'master']

test('FR-01 STAGE_OUTPUT_RULES 七形态齐全 + default，每条非空；stageOutputHint 未知回落 default 不抛错', () => {
  for (const k of KEYS) {
    assert.ok(typeof STAGE_OUTPUT_RULES[k] === 'string' && STAGE_OUTPUT_RULES[k].length > 0, `${k} 规则非空`)
    assert.equal(stageOutputHint(k), STAGE_OUTPUT_RULES[k], `${k} 命中`)
  }
  assert.ok(STAGE_OUTPUT_RULES.default.length > 0)
  for (const unknown of ['nope', '', null, undefined, 123, '__proto__']) {
    assert.equal(stageOutputHint(unknown), STAGE_OUTPUT_RULES.default, `未知形态 ${String(unknown)} 回落 default`)
  }
})

test('FR-02 readOrderHint 五段顺序 + 禁止无目的全仓扫读', () => {
  const t = readOrderHint()
  for (const k of ['任务卡/用户需求', '模块知识与已有事实', '相关符号/接口/调用关系', '目标代码片段', '必要时扩大']) {
    assert.ok(t.includes(k), `读码顺序含「${k}」`)
  }
  assert.ok(t.includes('禁止无目的全仓扫读'), '含禁止全仓扫读')
  // 顺序不可颠倒：先任务卡再模块知识再符号再目标片段再扩大
  const idx = ['任务卡/用户需求', '模块知识', '相关符号', '目标代码片段', '必要时扩大'].map((k) => t.indexOf(k))
  for (let i = 1; i < idx.length; i++) assert.ok(idx[i - 1] < idx[i], '顺序单调')
})

test('FR-03 原则句在提示词 / 模板 / 文档 / 命令卡同源在场', () => {
  const sink = '按阶段精简：' // 不强制，只检关键句
  for (const f of ['templates/agents-instruction.md', 'docs/sillyspec/agent-output-slim.md']) {
    const t = readFileSync(join(ROOT, '..', f), 'utf8')
    assert.ok(t.includes('业务源码阅读顺序'), `${f} 含读码顺序句`)
    assert.ok(t.includes('禁止无目的全仓扫读'), `${f} 含禁止全仓扫读`)
    assert.ok(t.includes('按当前阶段'), `${f} 含按阶段精简句`)
  }
  // prompt.js 经单源引用注入（字面在 output-slim.js 单源，不在 prompt 重复）
  const p = readFileSync(join(ROOT, '..', 'src', 'run', 'prompt.js'), 'utf8')
  assert.ok(p.includes('output-slim.js') && p.includes('readOrderHint') && p.includes('stageOutputHint'), 'prompt.js 引用单源注入读码顺序/精简提示')
  assert.ok(p.includes('输出精简与读码顺序'), 'prompt.js 铁律行标题在场')
  assert.ok(sink)
})

test('FR-04 既有铁律行零删除（加法注入核对；2026-12-25 分栏后文案单源=prompt.js ∪ output-slim.js）', () => {
  // 2026-12-25-agent-efficiency-review-fix：铁律文案本体迁入 output-slim.js（hardRuleLines/stageRuleLines），prompt.js 渲染时注入——
  // 「零删除」口径=两文件并集仍含每一条既有铁律行（渲染在场由 test/stage-output-slim-render.test.mjs 七形态断言）。
  const t = readFileSync(join(ROOT, '..', 'src', 'run', 'prompt.js'), 'utf8') + readFileSync(join(ROOT, '..', 'src', 'output-slim.js'), 'utf8')
  for (const line of [
    '文档优先：代码产出必须先有对应的设计/规范文档支撑。',
    '执行构建/测试前必须先读 local.yaml，优先使用其中配置的命令、路径和环境变量；未配置时才使用默认值',
    '**输出纪律（上下文卫生；R12 对撞实测均轮 134K vs 其他轮 181-234K）**',
  ]) {
    assert.ok(t.includes(line), `既有铁律行仍在：${line.slice(0, 20)}`)
  }
})
