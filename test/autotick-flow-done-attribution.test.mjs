/**
 * 2026-12-15-autotick-change-attribution — flow done 侧 CLI 回归（FR-01/06/07/09）。
 *
 * 真实 CLI 子进程（sillyspec flow start/approve/done）锁住：
 *   A. 他变更提交（同号 task）在 B 的 baseline..HEAD 窗口内 → 不代勾 B；B 已勾任务不被其背书（哨兵拒收）
 *   B. B 自身配对提交 → 代勾 + 哨兵放行
 *   C. 归属不明提交（无变更名/无目录事实）→ 不代勾、不单独背书（拒收点名）；review.json 可补足
 *   D. 正文散文 token 不计（FR-09）
 * fixture 口径与 sentinel-wiring.test.mjs 同款（flow start --no-review → fillSlots → approve）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const A = '2026-12-14-runtime-capability-facts'
const B = '2026-12-14-delivery-boundary-review'

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'atk-flow-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\n')
  writeFileSync(join(cwd, 'exit0.js'), 'process.exit(0)\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 180_000, env: { ...process.env, SILLYSPEC_WATCHER: '0', SILLYSPEC_SESSION_ID: 'atk-flow-test' } })
  return { cwd, cli, g }
}

function fillSlots(cwd, change) {
  const base = join(cwd, '.sillyspec', 'changes', change)
  const dp = join(base, 'design.md')
  const dText = readFileSync(dp, 'utf8')
  writeFileSync(dp, dText.replace(/^(本变更怎么解决问题|动哪些函数|逐行列出|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/gm, '$&\n不适用：归属夹具'))
  writeFileSync(join(base, 'requirements.md'), readFileSync(join(base, 'requirements.md'), 'utf8')
    .replace(/^- （待撰写.*$/gm, '- 系统 MUST 归属核验（归属夹具行为句）')
    .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：归属夹具'))
  const ap = spawnSync(process.execPath, [CLI, 'flow', 'approve', '--change', change], { cwd, encoding: 'utf8', timeout: 180_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  assert.equal(ap.status, 0, `flow approve 失败: ${ap.stdout}\n${ap.stderr}`)
}

function setup(change) {
  const r = makeRepo()
  assert.equal(r.cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '自动勾选归属核验夹具\n成功标准：\n- 行为 X', '--no-review']).status, 0)
  fillSlots(r.cwd, change)
  r.cd = join(r.cwd, '.sillyspec', 'changes', change)
  return r
}
const commitFile = (r, file, content, msg, body = null) => {
  writeFileSync(join(r.cwd, file), content)
  r.g(['add', '--', file])
  r.g(['commit', '-q', '-m', msg, ...(body ? ['-m', body] : [])])
}
const readTasks = (r) => {
  // flow done 成功后变更目录归档移走（changes/archive/<名>/）——活跃 > 归档双路径探测
  for (const p of [join(r.cd, 'tasks.md'), join(r.cwd, '.sillyspec', 'changes', 'archive', B, 'tasks.md')]) {
    try { return readFileSync(p, 'utf8') } catch { /* 下一个候选 */ }
  }
  return ''
}

test('A：他变更同号 task 提交不代勾 B、不背书 B 已勾任务（哨兵拒收并点名归属他变更）', () => {
  const r = setup(B)
  commitFile(r, 'src-a.js', 'export const a = 1\n', `feat(stages): 复用 repos 解析 (${A} task-01)`)
  // B task-01 未勾 → 代勾不得触发 → 全勾硬门拒收（任务未全勾）
  const f1 = r.cli(['flow', 'done', '--acceptance', 'skip', '--change', B])
  assert.match(readTasks(r), /^- \[ \] task-01/m, `A 提交不得代勾 B task-01\n${readTasks(r)}`)
  assert.match(f1.stdout + f1.stderr, /任务未全勾/, 'B 未全勾被全勾硬门拒收（而非被代勾放行）')
  assert.match(f1.stdout + f1.stderr, /归属其他变更/, 'advisory 点名 A 提交归属他变更')
  // B task-01 已勾但 B 零自身提交 → 哨兵不得被 A 的 token 背书
  writeFileSync(join(r.cd, 'tasks.md'), readTasks(r).replace(/- \[ \]/g, '- [x]'))
  const f2 = r.cli(['flow', 'done', '--acceptance', 'skip', '--change', B])
  assert.equal(f2.status, 1, 'B 已勾任务不得被 A 提交背书')
  assert.match(f2.stdout + f2.stderr, /哨兵断言拒收/, '哨兵拒收')
  assert.match(f2.stdout + f2.stderr, /归属本变更/, '拒收文案说明提交证据须归属本变更')
})

test('B：B 自身配对提交 → 代勾 + 哨兵放行', () => {
  const r = setup(B)
  commitFile(r, 'src-b.js', 'export const b = 1\n', `feat: impl (${B} task-01)`)
  const ok = r.cli(['flow', 'done', '--acceptance', 'skip', '--change', B])
  const out = ok.stdout + ok.stderr
  assert.match(readTasks(r), /^- \[x\] task-01/m, `B 自身配对提交代勾\n${readTasks(r)}`)
  assert.match(out, /\[自动勾选\] 1 个任务/, '代勾回显')
  assert.match(out, /哨兵：全勾/, '哨兵绿行')
  assert.doesNotMatch(out, /哨兵断言拒收/, '不被哨兵拒收')
  assert.equal(ok.status, 0, `flow done 应收口放行: ${out.slice(-600)}`)
})

test('C：归属不明提交不代勾、不单独背书（拒收点名）；review.json 可补足', () => {
  const r = setup(B)
  commitFile(r, 'src-c.js', 'export const c = 1\n', 'feat: anon (task-01)')
  // 未勾 → 不代勾
  const f1 = r.cli(['flow', 'done', '--acceptance', 'skip', '--change', B])
  assert.match(readTasks(r), /^- \[ \] task-01/m, `归属不明提交不得代勾\n${readTasks(r)}`)
  assert.match(f1.stdout + f1.stderr, /归属不明/, 'advisory 点名归属不明')
  // 已勾 → 不单独背书
  writeFileSync(join(r.cd, 'tasks.md'), readTasks(r).replace(/- \[ \]/g, '- [x]'))
  const f2 = r.cli(['flow', 'done', '--acceptance', 'skip', '--change', B])
  assert.equal(f2.status, 1, '归属不明提交不单独为已勾任务背书')
  assert.match(f2.stdout + f2.stderr, /哨兵断言拒收/, '哨兵拒收')
  assert.match(f2.stdout + f2.stderr, /归属不明|未与变更名配对/, '点名归属不明/未配对提交')
  // review.json 通道补足 → 放行（本变更 run 戳 + per-task review）
  const runId = 'exec-2026-12-15-000001'
  const runDir = join(r.cwd, '.sillyspec', '.runtime', 'execute-runs', runId)
  mkdirSync(join(runDir, 'tasks', 'task-01'), { recursive: true })
  writeFileSync(join(runDir, 'change'), B + '\n')
  writeFileSync(join(runDir, 'tasks', 'task-01', 'review.json'), JSON.stringify({ specVerdict: 'pass', qualityVerdict: 'pass' }))
  const ok = r.cli(['flow', 'done', '--acceptance', 'skip', '--change', B])
  const out = ok.stdout + ok.stderr
  assert.doesNotMatch(out, /哨兵断言拒收/, `review.json 补足后哨兵放行\n${out.slice(-800)}`)
  assert.match(out, /哨兵：全勾/, '哨兵绿行（review 通道）')
})

test('D：正文散文 token 不计——「后续 task-01 待实现」不是证据', () => {
  const r = setup(B)
  commitFile(r, 'src-d.js', 'export const d = 1\n', `chore: prep (${B})`, '说明：后续 task-01 待实现')
  const f = r.cli(['flow', 'done', '--acceptance', 'skip', '--change', B])
  assert.match(readTasks(r), /^- \[ \] task-01/m, `散文提及不得代勾\n${readTasks(r)}`)
  assert.match(f.stdout + f.stderr, /任务未全勾/, '未全勾拒收（散文非证据）')
})
