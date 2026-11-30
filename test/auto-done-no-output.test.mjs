/**
 * 2026-11-30-failsoft-undef-fixes FR-01 回归：run auto --done 省略 --output 不得抛
 * Assignment to constant variable。
 *
 * 旧实现 outputText 为 const（65a0dd05 防污染修复引入），--done 合成分支
 * （runAutoMode 内「P0-2：auto --done 的 --output 同样可省略」）对其赋值必抛 TypeError
 * ——注释声称可省略，实际缺省（非 burst）配置下省略即崩。改 const→let 后合成路径恢复。
 * CLI 级测试：崩溃点在未导出的 runAutoMode 内，走真二进制子进程断言输出面。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeRepo, initChange, seedStage, runCLI, cleanup } from './_cli-step-harness.mjs'

const CHANGE = '2026-11-30-adno-fix'

// env 纪律（conventions：env 敏感测试双模式）：剥净 SILLYSPEC_STAGE_BURST——
// burst 开启时合成分支被跳过（_autoBurstOn 直通），用例会假绿。
function cleanEnv() {
  const env = { ...process.env }
  delete env.SILLYSPEC_STAGE_BURST
  return env
}

test('run auto --done 省略 --output：不抛 const 赋值异常并合成步骤摘要', async () => {
  const { cwd, specBase } = makeRepo('adno-')
  const pm = await initChange(cwd, specBase, CHANGE)
  await seedStage(pm, cwd, CHANGE, 'brainstorm', [{ name: '梳理需求', status: 'pending' }])
  const r = runCLI(['--dir', cwd, 'run', 'auto', '--done', '--change', CHANGE], { cwd, env: cleanEnv() })
  assert.ok(
    !/Assignment to constant variable/.test(r.combined),
    `不得出现 const 赋值 TypeError（exit ${r.status}；尾：${r.combined.slice(-120)}）`
  )
  assert.ok(
    r.combined.includes('已按事实合成步骤摘要'),
    `应打印合成提示（尾：${r.combined.slice(-200)}）`
  )
  // 合成后进入步骤收口路径：不再因未捕获异常以崩溃形态退出（node 未捕获异常 exit ≥ 1 且
  // stderr 带 TypeError 堆栈；收口门的业务失败是另一种形态——本用例只锁崩溃面，业务结果
  // 归 brainstorm 步骤门自管）
  assert.ok(!/TypeError[\s\S]*outputText/.test(r.combined), '不得有指向 outputText 的 TypeError 堆栈')
})

test('run auto --done 带 --output：合成分支不进入（零回归）', async () => {
  const { cwd, specBase } = makeRepo('adno2-')
  const pm = await initChange(cwd, specBase, CHANGE)
  await seedStage(pm, cwd, CHANGE, 'brainstorm', [{ name: '梳理需求', status: 'pending' }])
  const r = runCLI(
    ['--dir', cwd, 'run', 'auto', '--done', '--change', CHANGE, '--output', '手工摘要'],
    { cwd, env: cleanEnv() }
  )
  assert.ok(!r.combined.includes('已按事实合成步骤摘要'), '带 --output 时不应打印合成提示')
})

test.after?.(cleanup)
process.on('exit', cleanup)
