/**
 * 2026-12-15-autotick-change-attribution — execute --done CLI 收口路径回归（FR-01/05/07）。
 *
 * 真实 CLI 子进程（sillyspec run execute --done）锁住自动代勾的接线面。时序事实：Wave 完成度门
 * （assertWaveTasksComplete）先于 autoTick——门拦则 autoTick 不跑；误勾发生在「本 Wave 已全勾、
 * autoTick 勾后续 Wave 任务」形态。三例：
 *   ① A 包同号 task 交叠提交在 B 的窗口内 → Wave 1 门放行后 autoTick 不得代勾 Wave 2 的 task-02，
 *      输出点名 A 提交归属其他变更
 *   ② 对照：B 自身配对提交 → autoTick 代勾 task-02
 *   ③ 跨进程 reopen：子进程 1 `run execute --reopen` 落 stages.reopen_head（新进程读库可见）；
 *      子进程 2 `--done` 的 autoTick 以 reopen_head..HEAD 为窗口——旧轮次提交不计入新轮次
 * fixture 口径与 run-complete-step-execute-batch.test.mjs 同款（_cli-step-harness）。
 */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { makeRepo, initChange, seedStage, runStage, runCLI, cleanup, report } from './_cli-step-harness.mjs'

const count = { passed: 0, failed: 0, failures: [] }
const assert = (cond, msg) => { cond ? (count.passed++, console.log(`  ✅ PASS: ${msg}`)) : (count.failed++, count.failures.push(msg), console.log(`  ❌ FAIL: ${msg}`)) }

const A = '2026-12-14-runtime-capability-facts'
const cn = () => '2026-12-14-delivery-boundary-review'

function writePlan(changeDir) {
  // 双 Wave：Wave 1=task-01（已勾过门），Wave 2=task-02（autoTick 靶面）+ task-03（挡批量）
  writeFileSync(join(changeDir, 'tasks.md'),
    '- [x] task-01: 复用 repos 解析提供同源诊断\n- [ ] task-02: 交付边界模块索引\n- [ ] task-03: 双入口注入与回归\n')
  writeFileSync(join(changeDir, 'plan.md'), '# Plan\n\n## Wave 1\n\n- task-01\n\n## Wave 2\n\n- task-02\n- task-03\n')
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks', 'task-02.md'), '---\ntask: task-02\nallowed_paths:\n  - src/b2.js\n---\n')
  writeFileSync(join(changeDir, 'tasks', 'task-03.md'), '---\ntask: task-03\nallowed_paths:\n  - src/b3.js\n---\n')
}
// worktree meta：depsStatus 'n/a' 让 deps gate 放行；baseHash=窗口锚（autoTick 以 baseHash..HEAD 为窗口）
function writeWorktreeMeta(specBase, c, baseHash) {
  const dir = join(specBase, '.runtime', 'worktrees', c)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'meta.json'), JSON.stringify({ depsStatus: 'n/a', mode: 'in-place-fallback', baseHash }), 'utf8')
}
const head = (cwd) => execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim()
function commitFile(cwd, file, content, subject, body = null) {
  mkdirSync(join(cwd, file, '..'), { recursive: true })
  writeFileSync(join(cwd, file), content)
  execFileSync('git', ['add', '--', file], { cwd })
  const a = ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', subject]
  if (body) a.push('-m', body)
  execFileSync('git', a, { cwd })
}
async function seedExecuteToWave1(pm, cwd, c) {
  runCLI(['--dir', cwd, 'run', 'execute', '--change', c], { cwd })
  const realSteps = (await pm.read(cwd, c)).stages.execute.steps
  const waveIdx = realSteps.findIndex(s => s.name.includes('Wave 1 执行'))
  await seedStage(pm, cwd, c, 'execute',
    realSteps.map((s, i) => ({ name: s.name, status: i < waveIdx ? 'completed' : 'pending' })))
  return { waveIdx, steps: realSteps.map(s => s.name) }
}

console.log('=== execute --done 自动代勾归属（CLI） ===\n')

// ── Case 1: A 包同号 task 交叠提交 → Wave 1 门放行后 autoTick 不得代勾 Wave 2 task-02 ──
console.log('--- ① A 提交（同号 task × allowed_paths 交叠）在 B 窗口内 → 不代勾 ---')
{
  const { cwd, specBase } = makeRepo('cli-atk-foreign-')
  const c = cn()
  const pm = await initChange(cwd, specBase, c)
  const base = head(cwd)
  writePlan(join(specBase, 'changes', c))
  writeWorktreeMeta(specBase, c, base)
  // A 包提交：subject 带 A 变更名 + task-02；触及文件恰是 B task-02 卡 allowed_paths
  commitFile(cwd, 'src/b2.js', 'export const b2 = 1\n', `feat(stages): 复用 repos 解析提供同源诊断并保持 Map 兼容 (${A} task-02)`)
  await seedExecuteToWave1(pm, cwd, c)
  const r = runStage('execute', c, cwd, { done: true, output: 'wave 1 done' })
  const tasksMd = readFileSync(join(specBase, 'changes', c, 'tasks.md'), 'utf8')
  assert(/^- \[ \] task-02/m.test(tasksMd), `task-02 不得被 A 提交代勾\n${tasksMd}`)
  assert(/^- \[ \] task-03/m.test(tasksMd), 'task-03 不动')
  assert(/归属其他变更/.test(r.combined) && /runtime-capability-facts task-02\)/.test(r.combined), `输出点名 A 提交归属其他变更（含尾部变更名段）\n${r.combined.split('\n').filter(l => /自动勾选|归属/.test(l)).join('\n')}`)
  assert(!/\[自动勾选\] \d+ 个任务有实现证据/.test(r.combined), '无代勾回显')
  assert(r.status === 0, `Wave 1 单步推进 exit 0（实际 ${r.status}）\n${r.combined.slice(-400)}`)
}

// ── Case 2: 对照——B 自身配对提交 → autoTick 代勾 task-02 ──
console.log('\n--- ② B 自身配对提交（变更名 × token × 卡面交叠）→ 代勾 task-02 ---')
{
  const { cwd, specBase } = makeRepo('cli-atk-own-')
  const c = cn()
  const pm = await initChange(cwd, specBase, c)
  const base = head(cwd)
  writePlan(join(specBase, 'changes', c))
  writeWorktreeMeta(specBase, c, base)
  commitFile(cwd, 'src/b2.js', 'export const b2 = 1\n', `feat: 交付边界模块索引 (${c} task-02)`)
  await seedExecuteToWave1(pm, cwd, c)
  const r = runStage('execute', c, cwd, { done: true, output: 'wave 1 done' })
  const tasksMd = readFileSync(join(specBase, 'changes', c, 'tasks.md'), 'utf8')
  assert(/^- \[x\] task-02/m.test(tasksMd), `B 自身配对提交代勾 task-02\n${tasksMd}`)
  assert(/^- \[ \] task-03/m.test(tasksMd), 'task-03 不动（无证据）')
  assert(/\[自动勾选\] 1 个任务/.test(r.combined), `代勾回显\n${r.combined.slice(-800)}`)
  assert(r.status === 0, `exit 0（实际 ${r.status}）`)
}

// ── Case 3: 跨进程 reopen → stages.reopen_head 落库 → 新进程 --done 轮次隔离 ──
console.log('\n--- ③ 跨进程 reopen：reopen_head 持久化 + 旧轮次提交不进新轮次 ---')
{
  const { cwd, specBase } = makeRepo('cli-atk-reopen-')
  const c = cn()
  const pm = await initChange(cwd, specBase, c)
  const base = head(cwd)
  writePlan(join(specBase, 'changes', c))
  writeWorktreeMeta(specBase, c, base)
  // 旧轮次：B 自身配对提交触及 task-02 卡面（修复前 HEAD~20 窗口 + 无轮次锚 → 会复勾）
  commitFile(cwd, 'src/b2.js', 'export const b2 = 1\n', `feat: old round (${c} task-02)`)
  const { waveIdx } = await seedExecuteToWave1(pm, cwd, c)
  // 子进程 1：reopen Wave 1 步（revision 0→1）
  const reopen = runCLI(['--dir', cwd, 'run', 'execute', '--change', c, '--reopen', '--from-step', String(waveIdx + 1)], { cwd })
  assert(reopen.status === 0, `--reopen exit 0\n${reopen.combined.slice(-400)}`)
  // 新进程读库：stages.reopen_head 落库（跨进程持久化）
  const fresh = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim()
  const pm2 = await initChange(cwd, specBase, c) // 同库新 ProgressManager 实例（模拟新进程读）
  const p2 = await pm2.read(cwd, c)
  assert(p2.stages.execute.revision === 1, `revision=1 落库（实际 ${p2.stages.execute.revision}）`)
  assert(p2.stages.execute.reopenHead === fresh, `reopen_head 跨进程可读且=reopen 时点 HEAD（实际 ${p2.stages.execute.reopenHead}）`)
  // reopen 后步骤态已由 reopenStage 落库（Wave 1 pending、之后 stale、之前保持 completed）——不可用
  // harness 的 seedStage（整体重建 stageData 会抹掉 revision/reopen_head，测试工具非产品行为）；只改
  // status 回 in-progress 并保留 reopen 字段。
  p2.stages.execute.status = 'in-progress'
  await pm2._write(cwd, p2, c)
  // 子进程 2：--done Wave 1 → 门放行（task-01 勾）→ autoTick 窗口=reopen_head..HEAD（空）→ 不勾 task-02；
  // 之后剩余步为 stale → stale 回填门拦（无 --confirm）——证明流程已越过 autoTick
  const r = runStage('execute', c, cwd, { done: true, output: 'wave 1 redone' })
  const tasksMd = readFileSync(join(specBase, 'changes', c, 'tasks.md'), 'utf8')
  assert(/^- \[ \] task-02/m.test(tasksMd), `旧轮次提交不得复勾新轮次 task-02\n${tasksMd}`)
  assert(!/\[自动勾选\] \d+ 个任务有实现证据/.test(r.combined), '零代勾回显')
  assert(/完成度门通过/.test(r.combined) && /stale/.test(r.combined), `越过 Wave 门与 autoTick 后停在 stale 回填门\n${r.combined.split('\n').filter(l => /完成度门|stale|自动勾选/.test(l)).join('\n')}`)
  // 对照：新轮次出现新配对提交 → 再 --done 下一步（Wave 2 门拦前 autoTick 不跑）——改为直接验证窗口：
  // 新提交后 Wave 1 已 completed，autoTick 由后续非 Wave 步或下一轮 --done 触发；此处用直调用例覆盖
  // （autotick-change-attribution「reopen 轮次锚」）。CLI 层锁住的是锚持久化与旧证据隔离。
}

cleanup()
report(count.passed, count.failed, count.failures)
