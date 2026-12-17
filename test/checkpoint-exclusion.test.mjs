/**
 * T2 2026-12-16-sillyspec-worktree-target-branch task-06：checkpoint 剔除面补齐（R10-j-T2）+
 * 集成分支基线漂移提示（R10-g-T2）+ doctor --fix --stale-hours 非交互退出码（R10-i-T2）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCheckpoint } from '../src/checkpoint.js'
import { describeIntegrationBranchDrift } from '../src/worktree.js'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))

function git(cwd, args, opts = {}) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', ...opts })
  if (r.status !== 0 && !opts.allowFail) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r
}
const out = (cwd, args) => git(cwd, args).stdout.trim()

function initRepo(prefix) {
  const R = mkdtempSync(join(tmpdir(), prefix))
  spawnSync('git', ['init', '-q', '-b', 'main', R], { encoding: 'utf8' })
  git(R, ['config', 'user.email', 't@t']); git(R, ['config', 'user.name', 't']); git(R, ['config', 'core.autocrlf', 'false'])
  mkdirSync(join(R, 'src'), { recursive: true })
  mkdirSync(join(R, '.sillyspec'), { recursive: true })
  writeFileSync(join(R, 'src', 'work.js'), 'v0\n')
  git(R, ['add', '.']); git(R, ['commit', '-qm', 'base'])
  return R
}

test('checkpoint 剔除面补齐：.claude/、docs/、CLAUDE.md、AGENTS.md 他人在途改动不进快照 + advisory 清单；普通交付照常入快照', async () => {
  const R = initRepo('t2-cp-excl-')
  try {
    // 他人在途改动（未跟踪）
    mkdirSync(join(R, '.claude', 'skills'), { recursive: true })
    writeFileSync(join(R, '.claude', 'skills', 'x.md'), 'other person edit\n')
    mkdirSync(join(R, 'docs'), { recursive: true })
    writeFileSync(join(R, 'docs', 'guide.md'), 'other docs\n')
    writeFileSync(join(R, 'CLAUDE.md'), 'other claude\n')
    writeFileSync(join(R, 'AGENTS.md'), 'other agents\n')
    // 本变更交付（未跟踪 + 已跟踪修改）
    writeFileSync(join(R, 'src', 'new.js'), 'new\n')
    writeFileSync(join(R, 'src', 'work.js'), 'v1\n')
    const warns = []
    const origWarn = console.warn
    console.warn = (...a) => { warns.push(a.join(' ')) }
    let r
    try { r = await createCheckpoint({ repoRoot: R, changeName: '2026-12-16-t2-cp', session: 's1', taskId: 'task-06' }) } finally { console.warn = origWarn }
    assert.equal(r.kind, 'created', JSON.stringify(r))
    const tree = out(R, ['ls-tree', '-r', '--name-only', r.sha]).split('\n')
    assert.ok(tree.includes('src/work.js'), '普通交付照常入快照')
    assert.ok(tree.includes('src/new.js'))
    for (const p of ['.claude/skills/x.md', 'docs/guide.md', 'CLAUDE.md', 'AGENTS.md']) assert.ok(!tree.includes(p), `剔除面不得入快照: ${p}`)
    assert.deepEqual([...r.advisoryExcluded].sort(), ['.claude/skills/x.md', 'AGENTS.md', 'CLAUDE.md', 'docs/guide.md'])
    assert.ok(warns.some((w) => w.includes('advisory') && w.includes('4 个他人在途改动')), warns.join('|'))
  } finally { rmSync(R, { recursive: true, force: true }) }
})

test('describeIntegrationBranchDrift：集成分支相对默认分支的 behindMain / diverged（只读）', () => {
  const R = initRepo('t2-drift-')
  try {
    const base = out(R, ['rev-parse', 'HEAD'])
    const BR = 'sillyspec/master/P'
    git(R, ['branch', BR, base])
    // main 推进 → 集成分支 behindMain≥1、diverged=false
    writeFileSync(join(R, 'm.txt'), 'm\n'); git(R, ['add', '.']); git(R, ['commit', '-qm', 'm1'])
    let d = describeIntegrationBranchDrift(R, BR)
    assert.equal(d.defaultBranch, 'main'); assert.ok(d.behindMain >= 1); assert.equal(d.diverged, false); assert.equal(d.tip, base)
    // 集成分支自有提交 → diverged=true
    git(R, ['checkout', '-q', BR]); writeFileSync(join(R, 'i.txt'), 'i\n'); git(R, ['add', '.']); git(R, ['commit', '-qm', 'i1']); git(R, ['checkout', '-q', 'main'])
    d = describeIntegrationBranchDrift(R, BR)
    assert.ok(d.behindMain >= 1); assert.equal(d.diverged, true); assert.ok(d.ahead >= 1)
    assert.equal(describeIntegrationBranchDrift(R, 'sillyspec/master/NOPE'), null)
  } finally { rmSync(R, { recursive: true, force: true }) }
})

test('doctor --fix --stale-hours 非交互：无 TTY 下不等待输入、退出码 0（干净仓）', () => {
  const R = initRepo('t2-doctor-')
  try {
    const r = spawnSync(process.execPath, [CLI, '--dir', R, 'worktree', 'doctor', '--fix', '--stale-hours', '24'], {
      cwd: R, encoding: 'utf8', timeout: 60000,
      env: { ...process.env, SILLYSPEC_SESSION_ID: 't2-doctor-test', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
      input: '', // 无交互输入
    })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.stdout, /worktree 健康检查通过|发现 \d+ 个问题/)
  } finally { rmSync(R, { recursive: true, force: true }) }
})
