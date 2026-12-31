/**
 * 2027-01-01-archive-taskreview-legacy — execute 批量完成不再自动补 per-task review 草稿
 *
 * 反向契约（替换 2026-10-15-pitfall-batch-clearance FR-07 旧锁定「批量路径草稿重接线」）：
 * 旧行为：detectExecuteBatchFinish 自动调 generateTaskReviewDrafts 补 cannot_verify 草稿，再按
 * review.json 复核阻断批量——Task Review 层已退役，草稿反而复活了「派子代理补复核」回路。
 * 新契约（用户裁决：遗留不合理）：
 *   - 批量完成不再生成 review.json 草稿（execute-runs / marker 不因批量完成创建）
 *   - 全勾 + 代码客观核验非零变更 → 批量完成（剩余 pending step 标 completed），不因缺 review.json 阻断
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { detectExecuteBatchFinish } from '../src/run/complete.js'
import { initChange, cleanup } from './_complete-step-harness.mjs'

const git = (cwd, args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })

async function fixture(prefix, changeName) {
  const proj = mkdtempSync(join(tmpdir(), prefix))
  git(proj, ['init', '-q', '-b', 'main'])
  git(proj, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(proj, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(proj, 'base.txt'), 'base\n')
  git(proj, ['add', '.'])
  git(proj, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'])
  const specBase = join(proj, '.sillyspec')
  const pm = await initChange(proj, specBase, changeName)
  const changeDir = join(specBase, 'changes', changeName)
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks.md'), `- [x] task-01: a\n- [x] task-02: b\n`)
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'),
    '---\ntask: task-01\nallowed_paths:\n  - src/a.js\nacceptance:\n  - a 行为\n---\n# task-01\n')
  writeFileSync(join(changeDir, 'tasks', 'task-02.md'),
    '---\ntask: task-02\nallowed_paths:\n  - src/b.js\nacceptance:\n  - b 行为\n---\n# task-02\n')
  // 代码证据：worktree 形态（wt-commit 真实路径）——分支建在独立 worktree，meta 登记锚点
  const initHash = git(proj, ['rev-parse', 'HEAD']).trim()
  const wtPath = join(proj, 'wt')
  git(proj, ['worktree', 'add', '-q', '-b', `sillyspec/${changeName}`, wtPath])
  mkdirSync(join(wtPath, 'src'), { recursive: true })
  writeFileSync(join(wtPath, 'src', 'a.js'), 'export const a = 1\n')
  writeFileSync(join(wtPath, 'src', 'b.js'), 'export const b = 2\n')
  git(wtPath, ['add', '.'])
  git(wtPath, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', `(task-01) (task-02) feat`])
  mkdirSync(join(specBase, '.runtime', 'worktrees', changeName), { recursive: true })
  writeFileSync(join(specBase, '.runtime', 'worktrees', changeName, 'meta.json'),
    JSON.stringify({ worktreePath: wtPath, branch: `sillyspec/${changeName}`, baselineCommit: initHash, baseHash: initHash, mode: 'worktree' }))
  const steps = [{ name: 's1', status: 'pending' }, { name: 's2', status: 'pending' }]
  return { proj, specBase, pm, changeDir, changeName, steps }
}

test.after(() => { cleanup() })

test('批量完成不再自动补 review 草稿：全勾 + 代码证据 → 直接批量完成', async () => {
  const f = await fixture('pbr-', 'pbr-x')
  const runtimeRoot = join(f.specBase, '.runtime')
  const steps = f.steps.map(s => ({ ...s }))

  const r = await detectExecuteBatchFinish({ pm: f.pm, stageName: 'execute', changeName: f.changeName, cwd: f.proj, specBase: f.specBase, platformOpts: {}, steps })

  assert.equal(r.batched, true, `全勾 + 代码证据应批量完成（reason=${r.reason}）`)
  assert.equal(r.aligned, 2, '剩余 2 个 pending step 全部对齐完成')
  assert.ok(steps.every(s => s.status === 'completed'), 'steps 内存态全部标 completed')

  // 不再生成草稿：无 execute-runs 目录 / 无 review.json / 无 marker
  const runsDir = join(runtimeRoot, 'execute-runs')
  const runs = existsSync(runsDir) ? readdirSync(runsDir) : []
  assert.deepEqual(runs, [], `不得生成 execute-runs 草稿目录（实际 ${JSON.stringify(runs)}）`)
  assert.equal(existsSync(join(runtimeRoot, 'state', `current-execute-run-id-${f.changeName}`)), false, '不得写 runId marker')
  // tasks.md 保持全勾，未被回改
  const tasksMd = readFileSync(join(f.changeDir, 'tasks.md'), 'utf8')
  assert.equal((tasksMd.match(/\[x\]/g) || []).length, 2, 'tasks.md 保持已勾')
})

test('未全勾 → 不批量（既有安全门保留）', async () => {
  const f = await fixture('pbr2-', 'pbr-y')
  writeFileSync(join(f.changeDir, 'tasks.md'), `- [x] task-01: a\n- [ ] task-02: b\n`)
  const steps = f.steps.map(s => ({ ...s }))
  const r = await detectExecuteBatchFinish({ pm: f.pm, stageName: 'execute', changeName: f.changeName, cwd: f.proj, specBase: f.specBase, platformOpts: {}, steps })
  assert.equal(r.batched, false, '未全勾不批量')
  assert.ok(String(r.reason || '').includes('未全勾'), `reason 标注未全勾（${r.reason}）`)
  assert.ok(steps.every(s => s.status === 'pending'), 'steps 保持 pending')
})
