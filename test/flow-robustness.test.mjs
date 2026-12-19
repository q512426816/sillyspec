/**
 * 2026-11-29-flow-robustness：flow 命令入口防御加固两项
 *   FR-01 flow start 对已归档同名变更（changes/archive/<名> 在场）报错退出、不静默收编覆盖锚点；真预段照常收编
 *   FR-02 cmdFlow 对拼错的 --flag 输出可见 warning（不阻断）；合法 flag 零误报
 */
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { makeRepo, runCLI, cleanup, report } from './_cli-step-harness.mjs'

const count = { passed: 0, failed: 0, failures: [] }
const assert = (cond, msg) => { cond ? (count.passed++, console.log(`  ✅ PASS: ${msg}`)) : (count.failed++, count.failures.push(msg), console.log(`  ❌ FAIL: ${msg}`)) }

function initSpec(cwd) {
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'commands:\n  test: node -e "1"\n')
}
const INPUT = '补齐任务行为验证的面\n成功标准：\n- 行为 X'

console.log('=== flow 命令入口防御加固 ===\n')

console.log('--- FR-01 归档同名 flow start 拒收收编 ---')
{
  const { cwd } = makeRepo('frob-arch-')
  initSpec(cwd)
  const name = '2026-11-01-archived-demo'
  const live = join(cwd, '.sillyspec', 'changes', name)
  mkdirSync(live, { recursive: true })
  writeFileSync(join(live, 'design.md'), '# 设计\n')
  // 归档目录在场（= 该变更已归档）
  mkdirSync(join(cwd, '.sillyspec', 'changes', 'archive', name), { recursive: true })
  const r = runCLI(['--dir', cwd, 'flow', 'start', '--doc-protocol', 'v2', '--change', name], { cwd })
  assert(r.status === 2, `归档同名 exit 2（实际 ${r.status}，尾：${r.combined.slice(-160)}）`)
  assert(r.combined.includes('已归档'), 'FR-01 报错点名「已归档」')
  assert(!existsSync(join(live, 'flow-state.yaml')), 'FR-01 未写 flow-state（不收编、不覆盖锚点）')
}

console.log('\n--- FR-01 回归：真头脑风暴预段照常收编（无归档目录）---')
{
  const { cwd } = makeRepo('frob-adopt-')
  initSpec(cwd)
  const name = '2026-11-01-fresh-prestage'
  const live = join(cwd, '.sillyspec', 'changes', name)
  mkdirSync(live, { recursive: true })
  writeFileSync(join(live, 'proposal.md'), '# 提案\n\n## 成功标准\n- 行为 Y\n')
  writeFileSync(join(live, 'design.md'), '# 设计\n完整设计\n')
  const r = runCLI(['--dir', cwd, 'flow', 'start', '--doc-protocol', 'v2', '--change', name], { cwd })
  assert(r.status === 0, `真预段收编 exit 0（实际 ${r.status}，尾：${r.combined.slice(-160)}）`)
  assert(existsSync(join(live, 'flow-state.yaml')), 'FR-01 真预段正常写 flow-state')
}

console.log('\n--- FR-02 未知 flag 输出提示 ---')
{
  const { cwd } = makeRepo('frob-flag-')
  initSpec(cwd)
  const name = '2026-11-01-flag-demo'
  const r = runCLI(['--dir', cwd, 'flow', 'start', '--doc-protocol', 'v2', '--change', name, '--turboo', '--input', INPUT], { cwd })
  assert(r.combined.includes('未识别的 flow 参数'), 'FR-02 输出「未识别的 flow 参数」warning')
  assert(r.combined.includes('--turboo'), 'FR-02 warning 列出拼错的 --turboo')
  assert(r.status === 0, `FR-02 warning 不阻断（exit 0，实际 ${r.status}）`)
}

console.log('\n--- FR-02 回归：合法 flag 零误报 ---')
{
  const { cwd } = makeRepo('frob-okflag-')
  initSpec(cwd)
  const name = '2026-11-01-ok-flag'
  const r = runCLI(['--dir', cwd, 'flow', 'start', '--doc-protocol', 'v2', '--change', name, '--turbo', '--input', INPUT], { cwd })
  assert(!r.combined.includes('未识别的 flow 参数'), 'FR-02 合法 --turbo 不触发误报')
}

cleanup()
report(count.passed, count.failed, count.failures)
if (count.failed > 0) process.exit(1)
