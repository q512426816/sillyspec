/**
 * 2026-12-15-autotick-task-identity-hardening — CLI 真实入口回归（FR-03/FR-05）。
 *   ① `sillyspec run execute --done`：autoTick 翻格只勾 checkbox 紧邻 id 的行——task-01 描述引用
 *      task-02 时，task-02 的证据不得把 task-01 勾掉
 *   ② `sillyspec flow done`：autopilot 代勾同口径；`(变更名 subtask-01)` 不得为已勾 task-01 背书
 * fixture 口径分别同 run-complete-step-execute-batch.test.mjs / sentinel-wiring.test.mjs。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { writeFileSync, mkdirSync, readFileSync, mkdtempSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { makeRepo, initChange, seedStage, runStage, runCLI, cleanup, report } from './_cli-step-harness.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const B = '2026-12-14-delivery-boundary-review'

// ───────── ① execute --done（harness 自定义 runner） ─────────
{
  const count = { passed: 0, failed: 0, failures: [] }
  const assertH = (cond, msg) => { cond ? (count.passed++, console.log(`  ✅ PASS: ${msg}`)) : (count.failed++, count.failures.push(msg), console.log(`  ❌ FAIL: ${msg}`)) }
  console.log('=== execute --done 任务行定位（CLI） ===\n')
  const { cwd, specBase } = makeRepo('cli-atk-id-')
  const pm = await initChange(cwd, specBase, B)
  const changeDir = join(specBase, 'changes', B)
  const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim()
  // Wave 1 = task-03（已勾过门）；Wave 2 = task-01（描述引用 task-02）+ task-02（证据靶面）
  writeFileSync(join(changeDir, 'tasks.md'),
    '- [ ] task-01: see task-02: followup\n- [ ] task-02: deliver src/b2.js\n- [x] task-03: done\n')
  writeFileSync(join(changeDir, 'plan.md'), '# Plan\n\n## Wave 1\n\n- task-03\n\n## Wave 2\n\n- task-01\n- task-02\n')
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks', 'task-02.md'), '---\ntask: task-02\nallowed_paths:\n  - src/b2.js\n---\n')
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'), '---\ntask: task-01\nallowed_paths:\n  - src/b2.js\n---\n')
  mkdirSync(join(specBase, '.runtime', 'worktrees', B), { recursive: true })
  writeFileSync(join(specBase, '.runtime', 'worktrees', B, 'meta.json'), JSON.stringify({ depsStatus: 'n/a', mode: 'in-place-fallback', baseHash: base }))
  mkdirSync(join(cwd, 'src'), { recursive: true })
  writeFileSync(join(cwd, 'src/b2.js'), 'export const b2 = 1\n')
  execFileSync('git', ['add', '--', 'src/b2.js'], { cwd })
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', `feat: deliver (${B} task-02)`], { cwd })
  runCLI(['--dir', cwd, 'run', 'execute', '--change', B], { cwd })
  const realSteps = (await pm.read(cwd, B)).stages.execute.steps
  const waveIdx = realSteps.findIndex(s => s.name.includes('Wave 1 执行'))
  await seedStage(pm, cwd, B, 'execute', realSteps.map((s, i) => ({ name: s.name, status: i < waveIdx ? 'completed' : 'pending' })))
  const r = runStage('execute', B, cwd, { done: true, output: 'wave 1 done' })
  const md = readFileSync(join(changeDir, 'tasks.md'), 'utf8')
  assertH(/^- \[ \] task-01: see task-02: followup$/m.test(md), `task-01 行不得被勾（描述引用 task-02 不是定位锚）\n${md}`)
  assertH(/^- \[x\] task-02: deliver src\/b2\.js$/m.test(md), `task-02 行勾选\n${md}`)
  assertH(/\[自动勾选\] 1 个任务/.test(r.combined), '代勾回显 1 个任务')
  assertH(r.status === 0, `exit 0（实际 ${r.status}）`)
  cleanup()
  report(count.passed, count.failed, count.failures)
}

// ───────── ② flow done（node:test） ─────────
function makeFlowRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'atk-id-flow-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\n')
  writeFileSync(join(cwd, 'exit0.js'), 'process.exit(0)\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 180_000, env: { ...process.env, SILLYSPEC_WATCHER: '0', SILLYSPEC_SESSION_ID: 'atk-id-test' } })
  return { cwd, cli, g }
}
function fillSlots(cwd, change) {
  const base = join(cwd, '.sillyspec', 'changes', change)
  const dp = join(base, 'design.md')
  writeFileSync(dp, readFileSync(dp, 'utf8').replace(/^(本变更怎么解决问题|动哪些函数|逐行列出|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/gm, '$&\n不适用：身份夹具'))
  writeFileSync(join(base, 'requirements.md'), readFileSync(join(base, 'requirements.md'), 'utf8')
    .replace(/^- （待撰写.*$/gm, '- 系统 MUST 身份识别正确（身份夹具行为句）')
    .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：身份夹具'))
  const ap = spawnSync(process.execPath, [CLI, 'flow', 'approve', '--change', change], { cwd, encoding: 'utf8', timeout: 180_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  assert.equal(ap.status, 0, `flow approve 失败: ${ap.stdout}\n${ap.stderr}`)
}
function setupFlow(change) {
  const r = makeFlowRepo()
  const st = r.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '任务身份识别回归夹具\n成功标准：\n- 行为 X', '--no-review'])
  assert.equal(st.status, 0, `flow start 失败: ${st.stdout.slice(-500)}\n${st.stderr.slice(-500)}`)
  fillSlots(r.cwd, change)
  r.cd = join(r.cwd, '.sillyspec', 'changes', change)
  return r
}
const commitFile = (r, file, content, msg) => {
  writeFileSync(join(r.cwd, file), content)
  r.g(['add', '--', file])
  r.g(['commit', '-q', '-m', msg])
}

test('flow done：autopilot 代勾只勾 task-02 行，描述引用 task-02 的 task-01 行不动', () => {
  const r = setupFlow(B)
  writeFileSync(join(r.cd, 'tasks.md'), '- [ ] task-01: see task-02: followup\n- [ ] task-02: deliver\n')
  commitFile(r, 'src-b.js', 'export const b = 1\n', `feat: deliver (${B} task-02)`)
  const f = r.cli(['flow', 'done', '--acceptance', 'skip', '--change', B])
  const md = readFileSync(join(r.cd, 'tasks.md'), 'utf8')
  assert.match(md, /^- \[ \] task-01: see task-02: followup$/m, `task-01 行不得被勾\n${md}`)
  assert.match(md, /^- \[x\] task-02: deliver$/m, `task-02 行勾选\n${md}`)
  assert.match(f.stdout + f.stderr, /任务未全勾（1\/2）/, 'task-01 未勾 → 全勾硬门拒收（证明代勾只命中 task-02）')
})

test('flow done：(变更名 subtask-01) 不得为已勾 task-01 背书（哨兵与配对同边界）', () => {
  const r = setupFlow(B)
  writeFileSync(join(r.cd, 'tasks.md'), '- [x] task-01: a\n')
  commitFile(r, 'src-s.js', 'export const s = 1\n', `feat: x (${B} subtask-01)`)
  const f = r.cli(['flow', 'done', '--acceptance', 'skip', '--change', B])
  assert.equal(f.status, 1, 'subtask-01 提交不得背书 task-01')
  assert.match(f.stdout + f.stderr, /哨兵断言拒收/, '哨兵拒收')
  // 边界化后 subtask 提交不算 task 提交（纯裸提交）——不得被当「带 token 未配对」点名
  assert.doesNotMatch(f.stdout + f.stderr, /归属不明[^]*subtask|未与变更名配对[^]*subtask/, 'subtask 提交不是 task 提交，不进未配对点名')
})
