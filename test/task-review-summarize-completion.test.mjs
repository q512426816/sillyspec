import { mkdirSync, writeFileSync } from 'node:fs'
/**
 * summarizeTaskCompletion 行为测试 —— archive「任务完成度判定」确定性真相源
 * （2027-01-01-archive-taskreview-legacy 新契约）
 *
 * 锁定语义：
 *   - 真相源 = 确定性证据：tasks.md 勾选 [x] × 完成证据（task tick 侧车 / 提交 task token /
 *     显式 review.json verdict 非 fail / micro verify 闸门）
 *   - review.json 的 cannot_verify 自动草稿仅信息注记，不要求派子代理复核、不阻断、不计 pending
 *   - 缺 review.json 不构成待办（不再要求 review.json 在场）
 *   - 显式 review.json verdict=fail 仍判未通过；显式 pass 仍是完成证据（读侧保留）
 *   - 未勾选 / 勾选但无证据 → pending
 *   - 无 plan/tasks → no-plan；无 task 行 → no-tasks；fail-safe 不抛
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { summarizeTaskCompletion } from '../src/task-review.js'

let passed = 0, failed = 0
const failures = []
function assert(cond, msg) { if (cond) { passed++; console.log('  ✅ ' + msg) } else { failed++; failures.push(msg); console.log('  ❌ ' + msg) } }

function setup(changeName = '2027-01-01-test-change') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stc-'))
  const specBase = path.join(root, '.sillyspec')
  const changeDir = path.join(specBase, 'changes', changeName)
  const runtimeRoot = path.join(specBase, '.runtime')
  fs.mkdirSync(changeDir, { recursive: true })
  fs.mkdirSync(runtimeRoot, { recursive: true })
  return { root, cwd: root, specBase, changeDir, runtimeRoot, changeName }
}
function writeTasks(changeDir, tasks, file = 'tasks.md') {
  const lines = ['# Tasks', '']
  for (const t of tasks) lines.push((t.checked ? '- [x]' : '- [ ]') + ' task-' + t.id + ': desc')
  fs.writeFileSync(path.join(changeDir, file), lines.join('\n') + '\n')
}
function writeTicks(changeDir, taskIds, file = 'task-ticks.jsonl') {
  fs.writeFileSync(path.join(changeDir, file), taskIds.map(t => JSON.stringify({ ts: 1, task: t, source: 'task-tick' })).join('\n') + '\n')
}
function writeReview(runtimeRoot, runId, taskId, specVerdict, qualityVerdict, extra = {}) {
  const dir = path.join(runtimeRoot, 'execute-runs', runId, 'tasks', 'task-' + taskId)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'review.json'), JSON.stringify({
    schemaVersion: 1, task: 'task-' + taskId, specVerdict, qualityVerdict, base: 'aaaaaaa', head: 'bbbbbbb',
    ...extra
  }))
}
function writeDraftReview(runtimeRoot, runId, taskId) {
  writeReview(runtimeRoot, runId, taskId, 'cannot_verify', 'cannot_verify', {
    requiredEvidence: ['auto-generated draft: 待复核'],
    reviewerNotes: 'auto-generated draft from git diff aaaaaaaa..bbbbbbbb;verdict=未评审',
    writtenBy: 'generateTaskReviewDrafts#pid1',
  })
}
function writeMarker(runtimeRoot, changeName, runId) {
  mkdirSync(path.join(runtimeRoot, 'state'), { recursive: true })
  fs.writeFileSync(path.join(runtimeRoot, 'state', 'current-execute-run-id-' + changeName), runId + '\n')
}
const cleanup = root => { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }) } catch {} }
const CN = '2027-01-01-test-change'
const call = (ctx) => summarizeTaskCompletion({ changeDir: ctx.changeDir, runtimeRoot: ctx.runtimeRoot, changeName: ctx.changeName, cwd: ctx.cwd })

function git(cwd, args) { return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }) }

console.log('=== summarizeTaskCompletion（archive 完成度确定性真相源）===\n')

console.log('--- ① 全勾 + task tick 侧车证据 → source=task-evidence，completed=total ---')
{
  const ctx = setup()
  writeTasks(ctx.changeDir, [{ id: '01', checked: true }, { id: '02', checked: true }, { id: '03', checked: true }])
  writeTicks(ctx.changeDir, ['task-01', 'task-02', 'task-03'])
  const s = call(ctx)
  assert(s.source === 'task-evidence', 'source=task-evidence')
  assert(s.total === 3 && s.completed === 3 && s.pending.length === 0, 'total=3/completed=3/pending 空')
  assert(s.report.includes('确定性证据'), 'report 标明确定性证据口径')
  assert(s.report.includes('已完成（已勾 + 有完成证据）：3'), 'report 含已完成计数')
  cleanup(ctx.root)
}

console.log('--- ② 全勾 + 提交 task token（真实 git）→ completed；无证据 task pending ---')
{
  const ctx = setup()
  const cwd = ctx.cwd
  git(cwd, ['init', '-q', '-b', 'main'])
  git(cwd, ['config', 'core.autocrlf', 'false'])
  git(cwd, ['config', 'user.email', 't@t'])
  git(cwd, ['config', 'user.name', 't'])
  writeFileSync(path.join(cwd, 'base.txt'), 'base\n')
  git(cwd, ['add', '.'])
  git(cwd, ['commit', '-qm', 'init'])
  const baseline = git(cwd, ['rev-parse', 'HEAD']).trim()
  writeFileSync(path.join(ctx.changeDir, 'flow-state.yaml'), `baseline_commit: ${baseline}\n`)
  writeTasks(ctx.changeDir, [{ id: '01', checked: true }, { id: '02', checked: true }])
  writeFileSync(path.join(cwd, 'a.txt'), 'a\n')
  git(cwd, ['add', 'a.txt'])
  git(cwd, ['commit', '-qm', `feat: a (${CN} task-01)`])
  const s = call(ctx)
  assert(s.source === 'task-evidence', 'source=task-evidence')
  assert(s.total === 2 && s.completed === 1 && s.pending.length === 1 && s.pending[0].id === 'task-02', 'task-01 提交 token 完成；task-02 无证据 pending')
  assert(s.pending[0].reason.includes('无完成证据'), 'pending 原因标明缺完成证据')
  cleanup(ctx.root)
}

console.log('--- ③ 全勾 + 无任何证据 + 仅有 cannot_verify 自动草稿 → 缺证据 pending；草稿仅注记不要求子代理 ---')
{
  const ctx = setup()
  writeTasks(ctx.changeDir, [{ id: '01', checked: true }])
  writeDraftReview(ctx.runtimeRoot, 'run-1', '01')
  writeMarker(ctx.runtimeRoot, ctx.changeName, 'run-1')
  const s = call(ctx)
  assert(s.completed === 0 && s.pending.length === 1 && s.pending[0].id === 'task-01', '仅草稿不算完成证据 → pending')
  assert(s.cannotVerifyDrafts === 1, 'cannotVerifyDrafts=1 单列计数')
  assert(s.report.includes('自动草稿 1'), 'report 含草稿注记')
  assert(s.report.includes('不要求派子代理复核') && s.report.includes('不阻断'), 'report 明示仅注记不要求派子代理复核/不阻断')
  assert(!s.report.includes('派独立子代理'), 'report 不含「派独立子代理」旧指引')
  cleanup(ctx.root)
}

console.log('--- ④ 全勾 + 有确定性证据 + cannot_verify 自动草稿 → 合格（不阻断）---')
{
  const ctx = setup()
  writeTasks(ctx.changeDir, [{ id: '01', checked: true }])
  writeTicks(ctx.changeDir, ['task-01'])
  writeDraftReview(ctx.runtimeRoot, 'run-1', '01')
  writeMarker(ctx.runtimeRoot, ctx.changeName, 'run-1')
  const s = call(ctx)
  assert(s.source === 'task-evidence' && s.completed === 1 && s.pending.length === 0, '全勾+证据+草稿 → 合格 pending 空')
  assert(s.cannotVerifyDrafts === 1, '草稿注记计数仍在')
  cleanup(ctx.root)
}

console.log('--- ⑤ 全勾 + task-evidence.jsonl（tick --evidence）→ completed ---')
{
  const ctx = setup()
  writeTasks(ctx.changeDir, [{ id: '01', checked: true }])
  writeTicks(ctx.changeDir, ['task-01'], 'task-evidence.jsonl')
  const s = call(ctx)
  assert(s.completed === 1 && s.pending.length === 0, 'task-evidence.jsonl 算完成证据')
  cleanup(ctx.root)
}

console.log('--- ⑥ 显式 review.json（无 writtenBy）pass → 仍作完成证据；fail → pending ---')
{
  const ctx = setup()
  writeTasks(ctx.changeDir, [{ id: '01', checked: true }, { id: '02', checked: true }])
  writeMarker(ctx.runtimeRoot, ctx.changeName, 'run-1')
  writeReview(ctx.runtimeRoot, 'run-1', '01', 'pass', 'pass')
  writeReview(ctx.runtimeRoot, 'run-1', '02', 'fail', 'pass')
  const s = call(ctx)
  assert(s.completed === 1 && s.pending.length === 1 && s.pending[0].id === 'task-02', 'pass 完成 / fail pending')
  assert(s.pending[0].reason.includes('fail'), 'fail 原因保留')
  assert(s.report.includes('显式 review.json verdict：pass 1 / cannot_verify 0 / fail 1'), 'report 含显式 verdict 汇总')
  cleanup(ctx.root)
}

console.log('--- ⑦ checkbox 未勾（即使 review pass）→ pending 未勾选 ---')
{
  const ctx = setup()
  writeTasks(ctx.changeDir, [{ id: '01', checked: false }, { id: '02', checked: false }])
  writeMarker(ctx.runtimeRoot, ctx.changeName, 'run-1')
  writeReview(ctx.runtimeRoot, 'run-1', '01', 'pass', 'pass')
  const s = call(ctx)
  assert(s.completed === 0 && s.pending.length === 2, '未勾选 → 全部 pending')
  assert(s.pending[0].reason.includes('未勾选'), 'pending 原因标明未勾选')
  cleanup(ctx.root)
}

console.log('--- ⑧ 无任何 review.json + 全勾 + 侧车证据 → 合格（不因缺 review.json 停）---')
{
  const ctx = setup()
  writeTasks(ctx.changeDir, [{ id: '01', checked: true }])
  writeTicks(ctx.changeDir, ['task-01'])
  const s = call(ctx)
  assert(s.completed === 1 && s.pending.length === 0, '缺 review.json 不阻断完成度')
  cleanup(ctx.root)
}

console.log('--- ⑨ 无 plan.md/tasks.md → no-plan；无 task 行 → no-tasks ---')
{
  const ctx = setup()
  const s = call(ctx)
  assert(s.source === 'no-plan' && s.report.length > 0, 'source=no-plan，report 非空')
  cleanup(ctx.root)
}
{
  const ctx = setup()
  fs.writeFileSync(path.join(ctx.changeDir, 'plan.md'), '# Plan\n\n无任务列表\n')
  const s = call(ctx)
  assert(s.source === 'no-tasks', 'source=no-tasks')
  cleanup(ctx.root)
}

console.log('--- ⑩ marker 在场 → runId 返回且 review 作显式证据 ---')
{
  const ctx = setup()
  writeTasks(ctx.changeDir, [{ id: '01', checked: true }])
  writeMarker(ctx.runtimeRoot, ctx.changeName, 'run-1')
  writeReview(ctx.runtimeRoot, 'run-1', '01', 'pass', 'pass')
  const s = call(ctx)
  assert(s.runId === 'run-1' && s.completed === 1, 'runId 返回且完成度 1')
  cleanup(ctx.root)
}

console.log(`\n${'='.repeat(50)}`)
console.log(`✅ 通过: ${passed}  ❌ 失败: ${failed}`)
if (failures.length) { console.log('失败项:'); failures.forEach(f => console.log('  - ' + f)) }
console.log('='.repeat(50))
if (failed > 0) process.exit(1)
