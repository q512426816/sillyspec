/**
 * 辅助阶段完成不写 currentStage 测试（troubleshooting #56 / 2026-09-08）。
 *
 * verify 阶段已于 2026-11-26 退役（2026-11-26-verify-stage-retire）：原 ①「run verify --done
 * 钉 currentStage=verify、归档转换放行」用例随阶段消亡删除（2026-11-29-verify-retire-residual-sweep
 * 清理 verify 退役漏网的过期测试——run verify 现退役 exit 2，该用例恒红）。
 *
 * 锁住：辅助阶段（quick）完成不写 currentStage——主流程阶段（execute）不被辅助阶段覆盖。
 */
import { makeRepo, initChange, runStage, cleanup, report } from './_cli-step-harness.mjs'
import { ProgressManager } from '../src/progress.js'

const count = { passed: 0, failed: 0, failures: [] }
const assert = (cond, msg) => { cond ? (count.passed++, console.log(`  ✅ PASS: ${msg}`)) : (count.failed++, count.failures.push(msg), console.log(`  ❌ FAIL: ${msg}`)) }

console.log('=== 辅助阶段完成不写 currentStage ===\n')

console.log('--- 辅助阶段（quick）完成不改主流程 currentStage ---')
{
  const { cwd, specBase } = makeRepo('cs-aux-')
  const cn = '2026-09-08-cs-aux'
  const pm = await initChange(cwd, specBase, cn)
  const p = await pm.read(cwd, cn)
  p.currentChange = cn; p.currentStage = 'execute'  // 主流程停在 execute
  p.stages.execute = { status: 'completed', startedAt: '2026/9/8', completedAt: '2026/9/8', steps: [{ name: 'x', status: 'completed' }] }
  p.stages.quick = { status: 'in-progress', startedAt: '2026/9/8', completedAt: null, steps: [
    { name: '理解任务', status: 'completed' }, { name: '实现并验证', status: 'completed' }, { name: '暂存和更新记录', status: 'pending' }] }
  await pm._write(cwd, p, cn)
  runStage('quick', cn, cwd, { done: true, output: '需求：x 根因：y 方案：z 结果：t 全过' })
  const after = await new ProgressManager({ specDir: specBase }).read(cwd, cn)
  assert(after.currentStage === 'execute', `quick（辅助）完成不改 currentStage（实际 ${after.currentStage}）`)
}

cleanup()
report(count.passed, count.failed, count.failures)
