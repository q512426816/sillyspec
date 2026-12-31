/**
 * tick-commit-hint.test.mjs — FR-01 task tick 跟踪/忽略感知唯一可执行提示
 *
 * 覆盖：跟踪×忽略矩阵（已跟踪+加忽略仍可常规更新；未跟踪+忽略不可入库；仅一条可入库只给该条；
 * 全部不可入库时不输出含被忽略路径的 git add/commit、不建议 -f；非 git 仓回退旧提示）；
 * 真实 git 仓 .gitignore 夹具（忽略未跟踪 vs 已跟踪后忽视）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

const ROOT = dirname(fileURLToPath(import.meta.url))
const { classifyRepoPath, resolveTickCommitHint, renderTickCommitHint } = await import(
  pathToFileURL(join(ROOT, '..', 'src', 'tick-commit-hint.js')).href
)

function fakeGit(map) {
  return (cwd, args) => {
    const key = args.join(' ')
    return map[key] ?? { ok: false, status: 1, out: '' }
  }
}

test('① 分类矩阵：已跟踪+忽略仍可入库；未跟踪+忽略不可入库；未忽略可入库', () => {
  const git = fakeGit({
    'rev-parse --is-inside-work-tree': { ok: true, out: 'true\n' },
    'ls-files --error-unmatch -- /r/.sillyspec/changes/c/tasks.md': { ok: true, out: 'x' },
    'check-ignore -q -- /r/.sillyspec/changes/c/tasks.md': { ok: true, out: '' },
    'ls-files --error-unmatch -- /r/.sillyspec/changes/c/task-ticks.jsonl': { ok: false, status: 1, out: '' },
    'check-ignore -q -- /r/.sillyspec/changes/c/task-ticks.jsonl': { ok: true, out: '' },
  })
  const t = classifyRepoPath({ cwd: '/r', path: '/r/.sillyspec/changes/c/tasks.md', gitRun: git })
  assert.equal(t.tracked, true)
  assert.equal(t.ignored, true)
  assert.equal(t.committable, true, '已跟踪后加忽略仍可常规 add 更新')
  assert.equal(t.note, 'tracked-ignored')
  const s = classifyRepoPath({ cwd: '/r', path: '/r/.sillyspec/changes/c/task-ticks.jsonl', gitRun: git })
  assert.equal(s.tracked, false)
  assert.equal(s.ignored, true)
  assert.equal(s.committable, false)
  assert.equal(s.note, 'ignored-untracked')
})

test('② 全部不可入库（gitignore 仓）：不出含被忽略路径的 add/commit，不提 -f，保留证据与逐项勾选', () => {
  const base = mkdtempSync(join(tmpdir(), 'tch-'))
  try {
    const cwd = base
    const tasksPath = join(cwd, 'tasks.md')
    const sidecar = join(cwd, 'task-ticks.jsonl')
    writeFileSync(tasksPath, '')
    writeFileSync(sidecar, '')
    const g = fakeGit({
      'rev-parse --is-inside-work-tree': { ok: true, out: 'true\n' },
      [`check-ignore -q -- ${tasksPath}`]: { ok: true, out: '' },
      [`check-ignore -q -- ${sidecar}`]: { ok: true, out: '' },
    })
    const hint = resolveTickCommitHint({ cwd, tasksPath, sidecarPath: sidecar, gitRun: g })
    assert.equal(hint.committableEvidence.length, 0)
    assert.equal(hint.blockedEvidence.length, 2)
    const r = renderTickCommitHint({ hint, deliverable: '<交付文件…>', changeName: 'c', taskId: 'task-01', hasDeliverableCandidate: false })
    assert.equal(r.addCommand, null, '无可入库证据且无交付候选时不输出 git add')
    assert.equal(r.commitCommand, null)
    assert.equal(r.tasksCommittable, false)
    assert.ok(r.lines.some((l) => /禁止 git add -f/.test(l)), '明确禁止 -f 强加忽略路径')
    assert.ok(r.lines.some((l) => /review.json|task-ticks\.jsonl/.test(l) && /任务证据/.test(l)), '给出可达证据路径')
    assert.ok(!r.lines.some((l) => /git add --[^\n]*tasks\.md/.test(l)), '命令中不得含被忽略路径')
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('③ 仅一条可入库（部分跟踪仓）：只给可入库那条，不把被忽略未跟踪路径放进命令', () => {
  const hint = {
    fallback: false,
    entries: [
      { role: 'tasks', rel: '.sillyspec/changes/c/tasks.md', committable: true, note: null },
      { role: 'sidecar', rel: '.sillyspec/changes/c/task-ticks.jsonl', committable: false, note: 'ignored-untracked' },
    ],
    committableEvidence: ['.sillyspec/changes/c/tasks.md'],
    blockedEvidence: ['.sillyspec/changes/c/task-ticks.jsonl'],
    trackedIgnored: [],
  }
  const r = renderTickCommitHint({ hint, deliverable: 'src/a.js', changeName: 'c', taskId: 'task-01', hasDeliverableCandidate: true })
  assert.match(r.addCommand, /git add -- src\/a\.js \.sillyspec\/changes\/c\/tasks\.md$/)
  assert.ok(!r.addCommand.includes('task-ticks.jsonl'), '被忽略未跟踪路径不得进 pathspec')
  assert.ok(r.lines.some((l) => /未纳入 pathspec/.test(l) && /task-ticks\.jsonl/.test(l)))
  assert.equal(r.tasksCommittable, true)
})

test('④ 已跟踪+忽略：按常规更新并给出已跟踪提示（无 -f）', () => {
  const hint = {
    fallback: false,
    entries: [
      { role: 'tasks', rel: '.sillyspec/changes/c/tasks.md', committable: true, note: 'tracked-ignored' },
    ],
    committableEvidence: ['.sillyspec/changes/c/tasks.md'],
    blockedEvidence: [],
    trackedIgnored: ['.sillyspec/changes/c/tasks.md'],
  }
  const r = renderTickCommitHint({ hint, deliverable: 'src/a.js', changeName: 'c', taskId: 'task-02', hasDeliverableCandidate: true })
  assert.match(r.commitCommand, /\(c task-02\)/)
  assert.ok(r.lines.some((l) => /已跟踪路径即使命中忽略规则仍按常规 git add 更新（无需 -f）/.test(l)))
  assert.ok(!r.lines.some((l) => /git add -f/.test(l)))
})

test('⑤ 非 git 仓回退旧双路径提示', () => {
  const git = fakeGit({ 'rev-parse --is-inside-work-tree': { ok: false, status: 128, out: '' } })
  const hint = resolveTickCommitHint({ cwd: '/r', tasksPath: '/r/.sillyspec/changes/c/tasks.md', sidecarPath: '/r/.sillyspec/changes/c/task-ticks.jsonl', gitRun: git })
  assert.equal(hint.fallback, true)
  assert.equal(hint.committableEvidence.length, 2)
  const r = renderTickCommitHint({ hint, deliverable: '<交付文件…>', changeName: 'c', taskId: 'task-01', hasDeliverableCandidate: false })
  assert.match(r.addCommand, /tasks\.md/)
})

test('⑥ 真实 git 仓：.gitignore 覆盖 .sillyspec → 未跟踪忽略不可入库；已 tracked 后加忽略仍可入库', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tch-git-'))
  try {
    const run = (args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
    run(['init', '-q', '-b', 'main']); run(['config', 'user.email', 't@t']); run(['config', 'user.name', 't'])
    writeFileSync(join(cwd, '.gitignore'), '.sillyspec/**\n')
    mkdirSync(join(cwd, '.sillyspec', 'changes', 'c'), { recursive: true })
    const tasks = join(cwd, '.sillyspec', 'changes', 'c', 'tasks.md')
    const sidecar = join(cwd, '.sillyspec', 'changes', 'c', 'task-ticks.jsonl')
    writeFileSync(tasks, 'x\n')
    writeFileSync(sidecar, '{}\n')
    // 让 tasks.md 先被强制入库（git add -f 是测试夹具手段，非 CLI 建议），sidecar 保持忽略未跟踪
    run(['add', '-f', '.sillyspec/changes/c/tasks.md'])
    run(['commit', '-q', '-m', 'base'])
    const hint = resolveTickCommitHint({ cwd, tasksPath: tasks, sidecarPath: sidecar })
    assert.equal(hint.fallback, false)
    assert.deepEqual(hint.committableEvidence, ['.sillyspec/changes/c/tasks.md'], 'tasks 已跟踪（忽略仍可入库）')
    assert.deepEqual(hint.blockedEvidence, ['.sillyspec/changes/c/task-ticks.jsonl'], 'sidecar 忽略且未跟踪')
    const r = renderTickCommitHint({ hint, deliverable: 'src/a.js', changeName: 'c', taskId: 'task-01', hasDeliverableCandidate: true })
    assert.ok(!r.addCommand.includes('task-ticks.jsonl'))
    assert.ok(r.addCommand.includes('.sillyspec/changes/c/tasks.md'))
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})
