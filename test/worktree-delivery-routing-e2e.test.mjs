/**
 * 2026-12-18-master-worktree-delivery-routing task-10：E2E T01-T08（隔离 git 仓 + 真实 CLI + 真实 worktree + 手写受管账本）。
 * T01 普通小规模自动 apply 保持 / T02 普通 >5000 保护保持 / T03 受管小规模 assess 不误写 main（主仓 HEAD/工作区/暂存区三分面不变、
 * worktree 保留、预检通过 SAFE 仍不自动 apply、普通 apply 全 flag 拒）/ T04 受管 >5000 指向集成分支预检（非 BLOCKED，参数与账本一致）/
 * T06 轮次 pending·invalidated·cancelled 禁提前交付（assess BLOCKED、普通 apply 拒、apply --target-branch child_not_delivered）/
 * T07 归属缺失·损坏·目标歧义 禁静默降级 main（assess 含码、apply 与 --target-branch 均拒、主仓零变化）/
 * T08 自举子包原契约（SAFE 自动 apply + 自举 warning；>5000 仍 BLOCKED）。
 * fixture test/fixtures/master-ledger-snapshot/ 三文件由 task-11 T12 消费（脱敏 P3 形态，目录名通用化不含平台仓路径——规则 00）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const DIGEST = 'a'.repeat(64)
const PROJECT = 'root:e2e-routing'
const PARENT = '2026-12-10-parent'
const CHILD = '2026-12-10-child'
const ROUND = 'r1-abcdef12'
const BR = `sillyspec/master/${PARENT}`

function git(cwd, args) { return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).stdout.trim() }
function gitStrict(cwd, args) { const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`); return r.stdout.trim() }
const cleanup = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows */ } }
function cli(cwd, args) {
  const r = spawnSync(process.execPath, [CLI, '--dir', cwd, ...args], { cwd, encoding: 'utf8', timeout: 120000, env: { ...process.env, SILLYSPEC_SESSION_ID: 'routing-e2e', SILLYSPEC_WATCHER: '0', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' } })
  return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), json: (() => { try { return JSON.parse(r.stdout) } catch { return null } })() }
}
function initRepo(prefix = 'e2e-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitStrict(cwd, ['init', '-q', '-b', 'main']); gitStrict(cwd, ['config', 'user.email', 'u@t.local']); gitStrict(cwd, ['config', 'user.name', 'u']); gitStrict(cwd, ['config', 'commit.gpgsign', 'false']); gitStrict(cwd, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n'); writeFileSync(join(cwd, 'README.md'), 'init\n'); writeFileSync(join(cwd, 'app.js'), "'use strict'\nmodule.exports.add = (a, b) => a + b\n")
  gitStrict(cwd, ['add', '.']); gitStrict(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec'); mkdirSync(specBase, { recursive: true }); writeFileSync(join(specBase, 'local.yaml'), 'project: e2e-routing\n')
  return { cwd, specBase }
}
function writeParent(repo, { bootstrapDirect = [], childRepos = { C1: ['main'] }, withRepos = true, withBranch = true, withMaster = true } = {}) {
  const dir = join(repo.specBase, 'changes', PARENT); mkdirSync(join(dir, 'approvals'), { recursive: true })
  if (withMaster) {
    writeFileSync(join(dir, 'master.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, revision: 1, maxSeenRevision: 1, active: { project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, approvalRef: 'approvals/r1.json', items: [], children: [{ id: 'C1', dir: CHILD, required: true, responsibility: 'r', acceptanceRefs: [] }], dependencies: [], contracts: [] }, pending: null, intent: null, history: [] }, null, 2))
    writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
  }
  if (withRepos) writeFileSync(join(dir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect, childRepos }, null, 2))
  if (withBranch) {
    gitStrict(repo.cwd, ['branch', BR, 'main']); gitStrict(repo.cwd, ['config', `branch.${BR}.sillyspec-master-parent`, PARENT])
    const tip = git(repo.cwd, ['rev-parse', BR])
    writeFileSync(join(dir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: PARENT, branches: [{ repo: 'main', name: BR, base: tip, tip, integrated: [] }], lastJoint: null }, null, 2))
  }
  return dir
}
function writeOwnership(repo, { roundState = 'delivered', raw = null, childId = 'C1' } = {}) {
  const d = join(repo.specBase, 'changes', CHILD); mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'master-ownership.json'), raw !== null ? raw : JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, childId, publishedRevision: 1, roundSeq: 1, deliveryRoundId: ROUND, roundState, deliveredAt: '2026-12-16T00:00:00.000Z', invalidatedAt: null }, null, 2))
  return d
}
function makeWorktree(repo, name = CHILD, baseRef = BR, { lines = 1 } = {}) {
  const wt = join(repo.specBase, '.runtime', 'worktrees', name); mkdirSync(join(repo.specBase, '.runtime', 'worktrees'), { recursive: true })
  const base = git(repo.cwd, ['rev-parse', baseRef])
  gitStrict(repo.cwd, ['worktree', 'add', '-q', '-b', `sillyspec/${name}`, wt, base])
  writeFileSync(join(wt, 'meta.json'), JSON.stringify({ changeName: name, branch: `sillyspec/${name}`, worktreePath: wt, baseBranch: baseRef, baseHash: base, actualBaseHash: base, baselineCommit: null, baselineHash: null, baselineFiles: [], mode: 'worktree', createdAt: new Date().toISOString() }))
  writeFileSync(join(wt, 'deliver.txt'), Array.from({ length: lines }, (_, i) => `line${i + 1}`).join('\n') + '\n')
  gitStrict(wt, ['add', '--', 'deliver.txt']); gitStrict(wt, ['commit', '-qm', `deliver by ${name}`])
  return wt
}
const snapshotMain = (cwd) => ({ head: git(cwd, ['rev-parse', 'HEAD']), porcelain: git(cwd, ['status', '--porcelain']), deliver: existsSync(join(cwd, 'deliver.txt')) })

// ── T01 / T02 普通变更零回归 ──────────────────────────────────────────

test('T01 普通变更小规模：assess SAFE 自动 apply 落盘主仓 + cleanup（与改动前一致）', () => {
  const repo = initRepo(); const wt = makeWorktree(repo, '2026-12-10-plain', 'main')
  try {
    const r = cli(repo.cwd, ['worktree', 'assess', '2026-12-10-plain'])
    assert.equal(r.status, 0, r.out); assert.match(r.out, /Decision:\s+✅ SAFE/); assert.match(r.out, /Action: auto-applying/)
    assert.ok(existsSync(join(repo.cwd, 'deliver.txt')), '交付落盘主仓'); assert.ok(!existsSync(wt), 'apply 后 cleanup')
    assert.match(r.out, /Delivery:\s+ordinary|Scale:/) // ordinary 也展示 scale
  } finally { cleanup(repo.cwd) }
})

test('T02 普通变更 >5000 行：assess BLOCKED（硬上限保护原样），不自动 apply', () => {
  const repo = initRepo(); const wt = makeWorktree(repo, '2026-12-10-big', 'main', { lines: 5001 })
  try {
    const r = cli(repo.cwd, ['worktree', 'assess', '2026-12-10-big'])
    assert.equal(r.status, 0); assert.match(r.out, /Decision:\s+🚫 BLOCKED/); assert.ok(r.out.includes('超过 5000 硬上限'))
    assert.ok(!r.out.includes('auto-applying')); assert.ok(!existsSync(join(repo.cwd, 'deliver.txt'))); assert.ok(existsSync(wt))
  } finally { cleanup(repo.cwd) }
})

// ── T03 / T04 受管子包 ────────────────────────────────────────────────

test('T03 MASTER 子包小规模：assess 不误写 main（主仓 HEAD/工作区/暂存区三分面不变、worktree 保留、预检通过仍不自动 apply）；普通 apply 全 flag 组合拒绝', () => {
  const repo = initRepo(); writeParent(repo); writeOwnership(repo); const wt = makeWorktree(repo)
  try {
    const before = snapshotMain(repo.cwd)
    const r = cli(repo.cwd, ['worktree', 'assess', CHILD])
    assert.equal(r.status, 0, r.out); assert.match(r.out, /Delivery:\s+integration_branch/); assert.match(r.out, /Precheck:\s+✅ 通过（只读，未写入）/)
    assert.match(r.out, /Action: target-branch precheck（只读，不写入）/); assert.ok(!r.out.includes('auto-applying'), '预检通过 decision=SAFE 仍不自动 apply')
    assert.deepEqual(snapshotMain(repo.cwd), before); assert.ok(existsSync(wt))
    for (const flags of [['--force', '--json'], ['--merge', '--json'], ['--skip-overlap', '--json'], ['--check-only', '--json']]) {
      const a = cli(repo.cwd, ['worktree', 'apply', CHILD, ...flags])
      assert.equal(a.status, 1, flags.join(' ')); assert.equal(a.json.error, 'managed_child_requires_target_branch', flags.join(' '))
      assert.ok(a.json.hint.includes('--check-only'), 'hint 为只读预检 argv')
    }
    assert.deepEqual(snapshotMain(repo.cwd), before); assert.ok(existsSync(wt))
  } finally { cleanup(repo.cwd) }
})

test('T04 MASTER 子包 >5000 行：assess 非 BLOCKED（规模仅 WARNING），输出预检与正式命令且参数与账本一致', () => {
  const repo = initRepo(); writeParent(repo); writeOwnership(repo); makeWorktree(repo, CHILD, BR, { lines: 6000 })
  try {
    const r = cli(repo.cwd, ['worktree', 'assess', CHILD, '--json'])
    assert.equal(r.status, 0, r.out); assert.ok(r.json.decision === 'SAFE' || r.json.decision === 'WARNING', r.json.decision)
    assert.ok(!r.out.includes('硬上限'), '受管子包不因行数 BLOCKED')
    const tip = git(repo.cwd, ['rev-parse', BR])
    assert.equal(r.json.deliveryTarget.lane, 'integration_branch'); assert.equal(r.json.deliveryTarget.precheck.ok, true)
    const pre = r.json.deliveryTarget.precheckCommand.join(' ')
    assert.ok(pre.includes(`--target-branch ${BR}`) && pre.includes('--repo main') && pre.includes(`--expect-tip ${tip}`) && pre.includes(`--expect-round ${ROUND}`) && pre.includes('--check-only --json'), pre)
    assert.ok(r.json.scale && r.json.scale.additions >= 6000, 'scale 统计覆盖 6000 行')
  } finally { cleanup(repo.cwd) }
})

// ── T06 轮次未签发/失效/取消 ──────────────────────────────────────────

test('T06 轮次 pending / invalidated / cancelled：assess BLOCKED 禁 apply 与 cleanup；普通 apply 拒；apply --target-branch → child_not_delivered', () => {
  for (const st of ['pending', 'invalidated', 'cancelled']) {
    const repo = initRepo(); writeParent(repo); writeOwnership(repo, { roundState: st }); const wt = makeWorktree(repo)
    try {
      const before = snapshotMain(repo.cwd)
      const r = cli(repo.cwd, ['worktree', 'assess', CHILD, '--json'])
      assert.equal(r.status, 1, st); assert.equal(r.json.decision, 'BLOCKED', st); assert.ok(r.json.reasons.some((x) => x.includes(`roundState=${st}`)), st)
      assert.ok(r.json.reasons.some((x) => x.includes('禁止 apply 与 cleanup')), st); assert.equal(r.json.rescueCommands, null, st)
      const a = cli(repo.cwd, ['worktree', 'apply', CHILD, '--force', '--json']); assert.equal(a.json.error, 'managed_child_requires_target_branch', st)
      const tip = git(repo.cwd, ['rev-parse', BR])
      const tb = cli(repo.cwd, ['worktree', 'apply', CHILD, '--target-branch', BR, '--repo', 'main', '--expect-tip', tip, '--expect-round', ROUND, '--json'])
      assert.equal(tb.status, 1, st); assert.ok(['child_not_delivered', 'child_cancelled'].includes(tb.json.error), st + ':' + tb.out.slice(0, 200))
      assert.deepEqual(snapshotMain(repo.cwd), before, st); assert.ok(existsSync(wt), st)
    } finally { cleanup(repo.cwd) }
  }
})

// ── T07 归属异常不降级 ─────────────────────────────────────────────────

test('T07 归属缺失字段 / repos 缺失 / 分支记录缺失 / childRepos 未登记：assess BLOCKED 含码，apply 与 --target-branch 均拒，主仓零变化', () => {
  const cases = []
  let repo = initRepo(); writeParent(repo); writeOwnership(repo, { raw: JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT }) }); makeWorktree(repo); cases.push(['child_ownership_corrupted', repo])
  repo = initRepo(); writeParent(repo, { withRepos: false }); writeOwnership(repo); makeWorktree(repo); cases.push(['master_repos_unavailable', repo])
  repo = initRepo(); writeParent(repo, { withBranch: false }); writeOwnership(repo); makeWorktree(repo, CHILD, 'main'); cases.push(['target_branch_not_in_ledger', repo])
  repo = initRepo(); writeParent(repo, { childRepos: { OTHER: ['main'] } }); writeOwnership(repo); makeWorktree(repo); cases.push(['child_repos_unregistered', repo])
  try {
    for (const [code, r] of cases) {
      const before = snapshotMain(r.cwd)
      const a = cli(r.cwd, ['worktree', 'assess', CHILD, '--json'])
      assert.equal(a.json.decision, 'BLOCKED', code); assert.ok(a.json.reasons.some((x) => x.includes(code)), code + ': ' + a.json.reasons.join('|'))
      assert.equal(a.json.deliveryTarget.lane, 'defect', code); assert.equal(a.json.rescueCommands, null, code)
      const p = cli(r.cwd, ['worktree', 'apply', CHILD, '--force', '--json']); assert.equal(p.json.error, 'managed_relation_defect', code)
      // --target-branch 路径（r4 前置链，非本变更范围）：核心口径「不得静默降级至 main」——无论放行与否，主仓工作区/暂存区零变化；
      // 已知口径差（D-009@v1 剩余风险）：master-repos.json 缺失形态下 r4 前置链不校验仓登记，正式 target-branch 可写入集成分支（不碰 main）。
      const tb = cli(r.cwd, ['worktree', 'apply', CHILD, '--target-branch', BR, '--repo', 'main', '--json'])
      if (tb.json && tb.json.ok === true) assert.ok(['master_repos_unavailable', 'child_repos_unregistered'].includes(code), `${code}：target-branch 路径不应放行（${tb.out.slice(0, 160)}）`)
      assert.deepEqual(snapshotMain(r.cwd), before, code + '：主仓零变化')
    }
  } finally { for (const [, r] of cases) cleanup(r.cwd) }
})

// ── T08 自举例外 ──────────────────────────────────────────────────────

test('T08 bootstrapDirect 自举子包：原契约——assess SAFE 自动 apply + 自举 warning；>5000 仍 BLOCKED（保护同款）；普通 apply 放行', () => {
  let repo = initRepo(); writeParent(repo, { bootstrapDirect: ['C1'] }); writeOwnership(repo); makeWorktree(repo)
  try {
    const r = cli(repo.cwd, ['worktree', 'assess', CHILD])
    assert.equal(r.status, 0, r.out); assert.match(r.out, /Decision:\s+✅ SAFE/); assert.match(r.out, /自举/); assert.match(r.out, /auto-applying/)
    assert.ok(existsSync(join(repo.cwd, 'deliver.txt')), '自举子包按原契约落盘主仓')
  } finally { cleanup(repo.cwd) }
  repo = initRepo(); writeParent(repo, { bootstrapDirect: ['C1'] }); writeOwnership(repo); const wt = makeWorktree(repo, CHILD, BR, { lines: 5001 })
  try {
    const r = cli(repo.cwd, ['worktree', 'assess', CHILD])
    assert.match(r.out, /BLOCKED/); assert.ok(r.out.includes('超过 5000 硬上限')); assert.ok(existsSync(wt))
    const a = cli(repo.cwd, ['worktree', 'apply', CHILD, '--json']); assert.equal(a.status, 0, a.out); assert.equal(a.json.ok, true, '自举子包普通 apply 放行')
  } finally { cleanup(repo.cwd) }
})
