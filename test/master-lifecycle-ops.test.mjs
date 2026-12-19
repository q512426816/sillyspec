/**
 * 2026-12-18-master-integration-reliability task-13：生命周期命令（cancel-child / revert-child /
 * reinstate-child / revert-merge）隔离仓真实 CLI 单测。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, chmodSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const PARENT = '2026-12-18-parent'
const CHILD = 'c-a'
const CHILD_DIR = '2026-12-18-child-a'
const BR = `sillyspec/master/${PARENT}`
const ROUND1 = 'r1-abcdef12'
const ROUND2 = 'r2-abcdef13'

function git(cwd, args, opts = {}) {
  try {
    const out = execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024, windowsHide: true,
      stdio: opts.input === undefined ? ['ignore', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', ...(opts.env || {}) },
      ...(opts.input === undefined ? {} : { input: opts.input }),
    })
    return { status: 0, out: String(out || '').trim() }
  } catch (e) {
    return { status: typeof e.status === 'number' ? e.status : 1, out: String(e.stdout ?? '').trim(), err: String(e.stderr ?? '').trim() }
  }
}
function g(cwd, args, opts) { const r = git(cwd, args, opts); if (r.status !== 0) throw new Error(`git ${args.join(' ')} -> ${r.status}: ${r.err || r.out}`); return r.out }
const out = (cwd, args, opts) => g(cwd, args, opts)

function cli(repo, args) {
  const r = spawnSync(process.execPath, [CLI, '--dir', repo.cwd, ...args], {
    cwd: repo.cwd, encoding: 'utf8', timeout: 120000, windowsHide: true,
    env: { ...process.env, SILLYSPEC_SESSION_ID: 'master-lifecycle-test', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
  })
  const stdout = r.stdout || ''
  let json = null
  try { json = JSON.parse(stdout) } catch { /* 非 JSON 输出由断言处理 */ }
  return { status: r.status, stdout, stderr: r.stderr || '', json }
}

function commitOnRef(cwd, br, files, message, parent = null) {
  const existing = git(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${br}`]).out
  const tip = parent || existing
  const tmpIndex = join(tmpdir(), `mlife-idx-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const env = { GIT_INDEX_FILE: tmpIndex }
  try {
    g(cwd, ['read-tree', tip], { env })
    for (const [p, content] of Object.entries(files)) {
      if (content === null) { git(cwd, ['update-index', '--force-remove', p], { env }); continue }
      const blob = g(cwd, ['hash-object', '-w', '--stdin'], { input: content })
      g(cwd, ['update-index', '--add', '--cacheinfo', `100644,${blob},${p}`], { env })
    }
    const tree = g(cwd, ['write-tree'], { env })
    const c = g(cwd, ['commit-tree', tree, '-p', tip], { input: message })
    if (existing) g(cwd, ['update-ref', `refs/heads/${br}`, c, tip])
    else g(cwd, ['update-ref', `refs/heads/${br}`, c])
    return c
  } finally { try { rmSync(tmpIndex, { force: true }) } catch { /* ignore */ } }
}

function writeJson(p, obj) { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, JSON.stringify(obj, null, 2) + '\n') }

function fixture({ roundState = 'delivered', roundId = ROUND1, withBranch = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'mlife-'))
  const cwd = join(root, 'repo')
  mkdirSync(cwd)
  g(cwd, ['init', '-q', '-b', 'main'])
  g(cwd, ['config', 'user.email', 't@test.local']); g(cwd, ['config', 'user.name', 't']); g(cwd, ['config', 'commit.gpgsign', 'false'])
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  writeFileSync(join(cwd, 'sibling.txt'), 'sib0\n')
  g(cwd, ['add', '.']); g(cwd, ['commit', '-q', '-m', 'init'])
  const base = out(cwd, ['rev-parse', 'HEAD'])
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(join(specBase, '.runtime'), { recursive: true })
  const parentDir = join(specBase, 'changes', PARENT)
  const childDir = join(specBase, 'changes', CHILD_DIR)
  mkdirSync(parentDir, { recursive: true }); mkdirSync(childDir, { recursive: true })
  writeJson(join(parentDir, 'master.json'), {
    schemaVersion: 1, project: 'proj', parentId: PARENT, maxSeenRevision: 1,
    active: {
      revision: 1, project: 'proj', parentId: PARENT, digest: 'd',
      items: [{ id: 'i-a', targetChildId: CHILD }],
      children: [{ id: CHILD, dir: CHILD_DIR, required: true, responsibility: 'test', acceptanceRefs: ['i-a'] }],
      dependencies: [], contracts: [],
    },
    pending: null, intent: null, history: [],
  })
  writeJson(join(childDir, 'master-ownership.json'), {
    schemaVersion: 1, project: 'proj', parentId: PARENT, childId: CHILD,
    publishedRevision: 1, roundSeq: 1, deliveryRoundId: roundId, roundState, deliveredAt: '2026-12-18T00:00:00.000Z',
  })
  if (withBranch) {
    g(cwd, ['branch', BR, base])
    writeJson(join(parentDir, 'master-branch.json'), {
      schemaVersion: 1, parent: PARENT,
      branches: [{ repo: 'main', name: BR, base, tip: base, createdAt: 'x', ownershipConfigKey: `branch.${BR}.sillyspec-master-parent`, baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [], revertedChild: [], lastMerge: null }],
      lastJoint: null,
    })
  }
  return { root, cwd, specBase, parentDir, childDir, base, cleanup: () => { try { rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ } } }
}

function readMb(f) { return JSON.parse(readFileSync(join(f.parentDir, 'master-branch.json'), 'utf8')) }
function writeMb(f, mb) { writeJson(join(f.parentDir, 'master-branch.json'), mb) }
function readOwn(f) { return JSON.parse(readFileSync(join(f.childDir, 'master-ownership.json'), 'utf8')) }
function writeOwn(f, own) { writeJson(join(f.childDir, 'master-ownership.json'), own) }
function readHistory(f) { return JSON.parse(readFileSync(join(f.parentDir, 'master.json'), 'utf8')).history }

test('cancel-child：写 cancelled + 锁外 child-cancelled history；--expect-round 不符零写；已集成拒绝；幂等', () => {
  const f = fixture()
  try {
    // expect-round 不符
    let r = cli(f, ['master', 'cancel-child', CHILD_DIR, '--change', PARENT, '--reason', '停工', '--expect-round', ROUND2, '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.code, 'precondition_round_mismatch')
    assert.equal(r.json.expected, ROUND2)
    assert.equal(r.json.actual, ROUND1)
    assert.equal(readOwn(f).roundState, 'delivered')
    // 已集成拦截
    const mb = readMb(f); mb.branches[0].integrated.push({ childId: CHILD, deliveryRoundId: ROUND1, repo: 'main', commit: f.base, at: 'x' }); writeMb(f, mb)
    r = cli(f, ['master', 'cancel-child', CHILD_DIR, '--change', PARENT, '--reason', '停工', '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.code, 'cancel_child_integrated')
    // 正常取消
    mb.branches[0].integrated = []; writeMb(f, mb)
    r = cli(f, ['master', 'cancel-child', CHILD_DIR, '--change', PARENT, '--reason', '停工', '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.ok, true)
    assert.equal(r.json.roundState, 'cancelled')
    assert.equal(r.json.deliveryRoundId, ROUND1)
    assert.equal(readOwn(f).roundState, 'cancelled')
    assert.equal(readOwn(f).cancelReason, '停工')
    const hist = readHistory(f)
    assert.ok(hist.some((e) => e.type === 'child-cancelled' && e.childId === CHILD && e.deliveryRoundId === ROUND1 && e.reason === '停工'), JSON.stringify(hist))
    // 幂等重复
    r = cli(f, ['master', 'cancel-child', CHILD_DIR, '--change', PARENT, '--reason', '再取消', '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.changed, false)
    assert.equal(r.json.roundState, 'cancelled')
  } finally { f.cleanup() }
})

test('r8 revert-child × 同内容复用轮次（D-032 ④）：reusedContent 元素不参与反向（commit=上一轮载体，反向即恢复）——只回退载体一次、advisory.reusedRounds 留痕', () => {
  const f = fixture({ roundId: ROUND2 })
  try {
    // r1 真实载体 c1（child.txt v1 + 兄弟 sib1 保留在链上）；r2 同内容重交付 → apply 产物 reusedContent 记录（commit=c1）
    const c1 = commitOnRef(f.cwd, BR, { 'child.txt': 'v1\n' }, 'apply r1', f.base)
    const sib = commitOnRef(f.cwd, BR, { 'sibling.txt': 'sib1\n' }, 'sibling', c1)
    const mb = readMb(f)
    mb.branches[0].tip = sib
    mb.branches[0].integrated.push({ childId: CHILD, deliveryRoundId: ROUND2, repo: 'main', commit: c1, at: 't2', reusedContent: true, reusedFrom: { deliveryRoundId: ROUND1, commit: c1 }, priorRounds: [{ deliveryRoundId: ROUND1, commit: c1, at: 't1' }] })
    writeMb(f, mb)
    const r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND2, '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.ok, true)
    // 旧行为（reused 元素也反向）：对 c1 反向两次 = 第二次把第一次的撤销再撤销 → child.txt 复活；r8 只反向一次 → 文件撤回
    assert.equal(r.json.revertedRounds, 1, '只回退载体一次（reusedContent 元素跳过）')
    assert.deepEqual(r.json.advisory.reusedRounds, [ROUND2])
    const tip = out(f.cwd, ['rev-parse', BR])
    assert.equal(tip, r.json.commit)
    assert.equal(git(f.cwd, ['cat-file', '-e', `${BR}:child.txt`]).status !== 0, true, '子包内容已撤回（未因二次反向复活）')
    assert.equal(out(f.cwd, ['show', `${BR}:sibling.txt`]), 'sib1', '兄弟保留')
    const mb2 = readMb(f)
    assert.equal(mb2.branches[0].integrated.length, 0)
    const tomb = mb2.branches[0].revertedChild.find((x) => x.childId === CHILD && x.deliveryRoundId === ROUND2)
    assert.ok(tomb); assert.equal(tomb.revertedRounds, 1)
    assert.deepEqual(tomb.priorRounds.map((p) => p.deliveryRoundId), [ROUND1])
  } finally { f.cleanup() }
})

test('revert-child：priorRounds 链式反向保留兄弟；tombstone 写入；--expect-round 校验；history', () => {
  const f = fixture({ roundId: ROUND2 })
  try {
    const c1 = commitOnRef(f.cwd, BR, { 'child.txt': 'v1\n' }, 'apply r1', f.base)
    const sib = commitOnRef(f.cwd, BR, { 'sibling.txt': 'sib1\n' }, 'sibling', c1)
    const c2 = commitOnRef(f.cwd, BR, { 'child.txt': 'v2\n' }, 'apply r2', sib)
    const mb = readMb(f)
    mb.branches[0].tip = c2
    mb.branches[0].integrated.push({ childId: CHILD, deliveryRoundId: ROUND2, repo: 'main', commit: c2, at: 't2', priorRounds: [{ deliveryRoundId: ROUND1, commit: c1, at: 't1' }] })
    writeMb(f, mb)
    // expect-round 不符零写
    let r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND1, '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.code, 'precondition_round_mismatch')
    assert.equal(r.json.expected, ROUND1)
    assert.equal(r.json.actual, ROUND2)
    assert.equal(out(f.cwd, ['rev-parse', BR]), c2)
    // 正常链式回退
    r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND2, '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.ok, true)
    assert.equal(r.json.revertedRounds, 2)
    assert.equal(r.json.reverted, c2)
    const tip = out(f.cwd, ['rev-parse', BR])
    assert.equal(tip, r.json.commit)
    assert.notEqual(git(f.cwd, ['cat-file', '-e', `${BR}:child.txt`]).status, 0, '子包全部轮次文件已撤回')
    assert.equal(out(f.cwd, ['show', `${BR}:sibling.txt`]), 'sib1', out(f.cwd, ['ls-tree', '-r', tip]))
    const mb2 = readMb(f)
    assert.equal(mb2.branches[0].integrated.length, 0)
    const tomb = mb2.branches[0].revertedChild.find((x) => x.childId === CHILD && x.deliveryRoundId === ROUND2)
    assert.ok(tomb, JSON.stringify(mb2.branches[0]))
    assert.equal(tomb.to, r.json.commit)
    assert.equal(tomb.revertedRounds, 2)
    assert.equal(tomb.priorRounds[0].deliveryRoundId, ROUND1)
    assert.ok(readHistory(f).some((e) => e.type === 'child-reverted' && e.childId === CHILD))
  } finally { f.cleanup() }
})

test('revert-child：replayEmpty/empty/已合入/冲突拒绝语义与零写', () => {
  const f = fixture()
  try {
    const c1 = commitOnRef(f.cwd, BR, { 'child.txt': 'v1\n' }, 'apply', f.base)
    // replayEmpty
    let mb = readMb(f); mb.branches[0].tip = c1; mb.branches[0].integrated = [{ childId: CHILD, deliveryRoundId: ROUND1, repo: 'main', commit: c1, at: 't', priorRounds: [{ deliveryRoundId: ROUND2, commit: c1, at: 't2', replayEmpty: true }] }]; writeMb(f, mb)
    let r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.code, 'revert_child_replay_empty'); assert.equal(out(f.cwd, ['rev-parse', BR]), c1)
    // empty 仅账本移动（commit=null，无 git）
    g(f.cwd, ['update-ref', `refs/heads/${BR}`, f.base])
    mb = readMb(f); mb.branches[0].tip = f.base; mb.branches[0].integrated = [{ childId: CHILD, deliveryRoundId: ROUND1, repo: 'main', commit: null, at: 't', empty: true }]; writeMb(f, mb)
    r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.noop, 'empty_delivery')
    assert.equal(r.json.revertedRounds, 0)
    assert.equal(r.json.commit, null)
    assert.equal(out(f.cwd, ['rev-parse', BR]), f.base)
    // 已合入拒绝
    g(f.cwd, ['update-ref', `refs/heads/${BR}`, c1])
    // r6（D-027@v1）：「已合入」须有真实合入事实（main 上的 squash 提交 + targetTip）——手写 lastMerge=merged 不再被信任
    const mHeadR = out(f.cwd, ['rev-parse', 'refs/heads/main'])
    const squashR = g(f.cwd, ['commit-tree', `${c1}^{tree}`, '-p', mHeadR], { input: 'merge squash' })
    g(f.cwd, ['update-ref', 'refs/heads/main', squashR, mHeadR])
    mb = readMb(f); mb.branches[0].tip = c1; mb.branches[0].integrated = [{ childId: CHILD, deliveryRoundId: ROUND1, repo: 'main', commit: c1, at: 't' }]; mb.branches[0].lastMerge = { status: 'merged', commit: squashR, targetTip: c1 }; writeMb(f, mb)
    r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.code, 'revert_child_requires_revert_merge')
    // 冲突 fail-closed
    const c2 = commitOnRef(f.cwd, BR, { 'child.txt': 'child-conflict\n' }, 'child edit', c1)
    const sib = commitOnRef(f.cwd, BR, { 'child.txt': 'sibling-conflict\n' }, 'sibling edit', c2)
    mb = readMb(f); mb.branches[0].tip = sib; mb.branches[0].lastMerge = null; mb.branches[0].integrated = [{ childId: CHILD, deliveryRoundId: ROUND1, repo: 'main', commit: c2, at: 't' }]; writeMb(f, mb)
    r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr); assert.equal(r.json?.code, 'revert_child_conflict', r.stdout); assert.equal(out(f.cwd, ['rev-parse', BR]), sib)
    assert.equal(readMb(f).branches[0].integrated.length, 1)
  } finally { f.cleanup() }
})

test('reinstate-child：受控写 reinstatedAt 放行；无 tombstone/cancelled 拒绝', () => {
  const f = fixture()
  try {
    const c1 = commitOnRef(f.cwd, BR, { 'child.txt': 'v1\n' }, 'apply', f.base)
    const mb = readMb(f); mb.branches[0].tip = c1; mb.branches[0].integrated = [{ childId: CHILD, deliveryRoundId: ROUND1, repo: 'main', commit: c1, at: 't' }]; writeMb(f, mb)
    let r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    r = cli(f, ['master', 'branch', 'reinstate-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--reason', '重新启用', '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.ok, true)
    assert.equal(r.json.reinstatedAt.startsWith('20'), true)
    const tomb = readMb(f).branches[0].revertedChild[0]
    assert.ok(tomb.reinstatedAt)
    assert.equal(tomb.reinstateReason, '重新启用')
    assert.ok(readHistory(f).some((e) => e.type === 'child-reinstated' && e.childId === CHILD))
    // 再次 reinstate 无 tombstone
    r = cli(f, ['master', 'branch', 'reinstate-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.code, 'reinstate_record_missing')
    // cancelled 终端拒绝
    const own = readOwn(f); own.roundState = 'cancelled'; writeOwn(f, own)
    const mb2 = readMb(f); mb2.branches[0].revertedChild.push({ childId: CHILD, deliveryRoundId: ROUND1, from: c1, priorRounds: [], to: c1, revertedRounds: 0, at: 'x' }); writeMb(f, mb2)
    r = cli(f, ['master', 'branch', 'reinstate-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.code, 'child_cancelled_terminal')
  } finally { f.cleanup() }
})

test('revert-merge：反向提交保留后续；幂等状态语义；冲突与 mismatch 零写', () => {
  const f = fixture()
  try {
    // 在 main 上构造 merge commit 与后续提交
    writeFileSync(join(f.cwd, 'merge-file.txt'), 'merged\n')
    g(f.cwd, ['add', 'merge-file.txt']); g(f.cwd, ['commit', '-q', '-m', 'merge feat'])
    const mergeCommit = out(f.cwd, ['rev-parse', 'HEAD'])
    writeFileSync(join(f.cwd, 'later.txt'), 'later\n')
    g(f.cwd, ['add', 'later.txt']); g(f.cwd, ['commit', '-q', '-m', 'later commit'])
    const defHead = out(f.cwd, ['rev-parse', 'HEAD'])
    const mb = readMb(f); mb.branches[0].lastMerge = { status: 'merged', commit: mergeCommit, at: 't' }; writeMb(f, mb)
    // --commit 不匹配
    let r = cli(f, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', f.base, '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.code, 'revert_merge_commit_mismatch')
    // 成功回退
    r = cli(f, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mergeCommit, '--expect-main-head', defHead, '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.ok, true)
    assert.equal(r.json.reverted, mergeCommit)
    assert.equal(r.json.defHead, r.json.commit)
    assert.equal(r.json.defaultBranchMode, 'worktree-ff')
    assert.equal(git(f.cwd, ['cat-file', '-e', `HEAD:merge-file.txt`]).status !== 0, true, '反向提交移除 merge 内容')
    assert.equal(out(f.cwd, ['show', 'HEAD:later.txt']), 'later', '后续提交保留')
    assert.equal(readMb(f).branches[0].lastMerge.status, 'reverted')
    assert.equal(readMb(f).branches[0].lastMerge.reverted, mergeCommit)
    assert.ok(readHistory(f).some((e) => e.type === 'merge-reverted'))
    // 幂等：同 payload（原 merge commit）→ already_reverted
    const tipAfter = out(f.cwd, ['rev-parse', 'HEAD'])
    r = cli(f, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mergeCommit, '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.noop, 'already_reverted')
    assert.equal(out(f.cwd, ['rev-parse', 'HEAD']), tipAfter)
    // 幂等但 commit 不一致 → mismatch
    r = cli(f, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', f.base, '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.code, 'revert_merge_commit_mismatch')
    // status failed → not_merged
    const mb2 = readMb(f); mb2.branches[0].lastMerge = { status: 'failed', error: 'x', at: 't' }; writeMb(f, mb2)
    r = cli(f, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mergeCommit, '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.code, 'revert_merge_not_merged')
  } finally { f.cleanup() }
})

test('revert-merge：冲突 fail-closed；默认分支检出 dirty 拒绝零账本写', () => {
  const f = fixture()
  try {
    writeFileSync(join(f.cwd, 'merge-file.txt'), 'merged\n')
    g(f.cwd, ['add', 'merge-file.txt']); g(f.cwd, ['commit', '-q', '-m', 'merge feat'])
    const mergeCommit = out(f.cwd, ['rev-parse', 'HEAD'])
    writeFileSync(join(f.cwd, 'merge-file.txt'), 'later edit conflict\n')
    g(f.cwd, ['add', 'merge-file.txt']); g(f.cwd, ['commit', '-q', '-m', 'later conflict'])
    const mb = readMb(f); mb.branches[0].lastMerge = { status: 'merged', commit: mergeCommit, at: 't' }; writeMb(f, mb)
    let r = cli(f, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mergeCommit, '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.code, 'revert_merge_conflict')
    assert.equal(readMb(f).branches[0].lastMerge.status, 'merged')
    // dirty 阻挡（重建无冲突场景）
    const f2 = fixture()
    try {
      writeFileSync(join(f2.cwd, 'merge-file.txt'), 'merged\n'); g(f2.cwd, ['add', 'merge-file.txt']); g(f2.cwd, ['commit', '-q', '-m', 'merge feat'])
      const mc = out(f2.cwd, ['rev-parse', 'HEAD'])
      writeFileSync(join(f2.cwd, 'merge-file.txt'), 'local dirty\n')
      const mb2 = readMb(f2); mb2.branches[0].lastMerge = { status: 'merged', commit: mc, at: 't' }; writeMb(f2, mb2)
      const r2 = cli(f2, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mc, '--json'])
      assert.equal(r2.status, 1); assert.equal(r2.json.code, 'default_branch_worktree_dirty')
      assert.equal(readMb(f2).branches[0].lastMerge.status, 'merged')
    } finally { f2.cleanup() }
  } finally { f.cleanup() }
})

test('revert-child：非祖先拒绝 / 崩溃恢复记录链式回退 / sync-main 重放后链式回退', () => {
  {
    const f = fixture({ roundId: ROUND2 })
    try {
      const c1 = commitOnRef(f.cwd, BR, { 'child.txt': 'v1\n' }, 'apply', f.base)
      g(f.cwd, ['update-ref', `refs/heads/${BR}`, f.base, c1])
      const mb = readMb(f); mb.branches[0].tip = f.base
      mb.branches[0].integrated = [{ childId: CHILD, deliveryRoundId: ROUND2, repo: 'main', commit: c1, at: 't', recovered: true }]
      writeMb(f, mb)
      let r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--json'])
      assert.equal(r.status, 1); assert.equal(r.json.code, 'revert_child_commit_not_ancestor')
      g(f.cwd, ['update-ref', `refs/heads/${BR}`, c1, f.base])
      mb.branches[0].tip = c1; writeMb(f, mb)
      r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--json'])
      assert.equal(r.status, 0, r.stderr + r.stdout)
      assert.equal(r.json.revertedRounds, 1, '崩溃恢复补写记录可链式回退')
      assert.equal(git(f.cwd, ['cat-file', '-e', `${BR}:child.txt`]).status !== 0, true)
    } finally { f.cleanup() }
  }
  {
    const f = fixture({ roundId: ROUND2 })
    try {
      const c1 = commitOnRef(f.cwd, BR, { 'child.txt': 'v1\n' }, 'r1', f.base)
      const sib = commitOnRef(f.cwd, BR, { 'sibling.txt': 'sib1\n' }, 'sibling', c1)
      const c2 = commitOnRef(f.cwd, BR, { 'child.txt': 'v2\n' }, 'r2', sib)
      const mb = readMb(f)
      mb.branches[0].tip = c2
      mb.branches[0].integrated = [{ childId: CHILD, deliveryRoundId: ROUND2, repo: 'main', commit: c2, at: 't2', priorRounds: [{ deliveryRoundId: ROUND1, commit: c1, at: 't1' }] }]
      writeMb(f, mb)
      writeFileSync(join(f.cwd, 'main-adv.txt'), 'adv\n')
      g(f.cwd, ['add', 'main-adv.txt']); g(f.cwd, ['commit', '-q', '-m', 'main advance'])
      let r = cli(f, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json'])
      assert.equal(r.status, 0, r.stderr + r.stdout)
      assert.equal(r.json.ok, true, JSON.stringify(r.json.errors || r.json))
      const int = readMb(f).branches[0].integrated[0]
      assert.notEqual(int.commit, c2)
      assert.notEqual(int.priorRounds[0].commit, c1)
      r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND2, '--json'])
      assert.equal(r.status, 0, r.stderr + r.stdout)
      assert.equal(r.json.revertedRounds, 2)
      assert.equal(git(f.cwd, ['cat-file', '-e', `${BR}:child.txt`]).status !== 0, true)
      assert.equal(out(f.cwd, ['show', `${BR}:sibling.txt`]), 'sib1')
      assert.equal(out(f.cwd, ['show', `${BR}:main-adv.txt`]), 'adv')
    } finally { f.cleanup() }
  }
})

test('revert-merge command 级：默认分支处于其他同 SHA 分支或 detached HEAD 时仅推进 main ref，不误推进其他分支', () => {
  for (const mode of ['other', 'detached']) {
    const f = fixture()
    try {
      writeFileSync(join(f.cwd, 'merge-file.txt'), 'merged\n')
      g(f.cwd, ['add', 'merge-file.txt']); g(f.cwd, ['commit', '-q', '-m', 'merge feat'])
      const mergeCommit = out(f.cwd, ['rev-parse', 'HEAD'])
      if (mode === 'other') g(f.cwd, ['branch', 'other', mergeCommit])
      if (mode === 'other') g(f.cwd, ['checkout', '-q', 'other'])
      else g(f.cwd, ['checkout', '-q', '--detach', mergeCommit])
      const mb = readMb(f); mb.branches[0].lastMerge = { status: 'merged', commit: mergeCommit, at: 't' }; writeMb(f, mb)
      const headBefore = out(f.cwd, ['rev-parse', 'HEAD'])
      const r = cli(f, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mergeCommit, '--json'])
      assert.equal(r.status, 0, r.stderr + r.stdout)
      assert.equal(r.json.defaultBranchMode, 'update-ref')
      assert.equal(out(f.cwd, ['rev-parse', 'refs/heads/main']), r.json.commit, '默认分支真实 ref 推进')
      assert.equal(out(f.cwd, ['rev-parse', 'HEAD']), headBefore, '其他分支/detached HEAD 不被误推进')
      if (mode === 'other') assert.equal(out(f.cwd, ['rev-parse', 'refs/heads/other']), mergeCommit)
    } finally { f.cleanup() }
  }
})

test('task-18 revert-child 轮次错位严格拒绝 + --integrated-round 显式旧轮授权 + 抑制 tombstone/history/回执', () => {
  const f = fixture({ roundId: ROUND2 })
  try {
    const c1 = commitOnRef(f.cwd, BR, { 'child.txt': 'v1\n' }, 'apply r1', f.base)
    const mb = readMb(f)
    mb.branches[0].tip = c1
    mb.branches[0].integrated = [{ childId: CHILD, deliveryRoundId: ROUND1, repo: 'main', commit: c1, at: 't1' }]
    writeMb(f, mb)
    const histBefore = readHistory(f).length
    // --expect-round 仍对照 ownership 当前轮次：r1 仍被拒
    let r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND1, '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.code, 'precondition_round_mismatch')
    assert.equal(r.json.actual, ROUND2)
    // 默认严格拒绝：r2 审批目标 ≠ integrated r1，零写零 git
    r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND2, '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.equal(r.json.code, 'revert_child_round_mismatch')
    assert.equal(r.json.currentRound, ROUND2)
    assert.equal(r.json.integratedRound, ROUND1)
    assert.equal(r.json.expectRound, ROUND2)
    assert.equal(out(f.cwd, ['rev-parse', BR]), c1, '拒绝零 git')
    assert.equal(readMb(f).branches[0].integrated.length, 1, '拒绝不动 integrated')
    assert.equal(readMb(f).branches[0].revertedChild.length, 0, '拒绝不写 tombstone')
    assert.equal(readHistory(f).length, histBefore, '拒绝不写 history')
    // 显式 --integrated-round 不匹配仍拒
    r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND2, '--integrated-round', ROUND2, '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.code, 'revert_child_round_mismatch')
    assert.equal(out(f.cwd, ['rev-parse', BR]), c1)
    // 显式 --integrated-round r1 授权回退旧轮
    r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND2, '--integrated-round', ROUND1, '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.ok, true)
    assert.equal(r.json.revertedRounds, 1)
    assert.equal(r.json.deliveryRoundId, ROUND1)
    assert.equal(r.json.integratedRound, ROUND1)
    assert.equal(r.json.currentRound, ROUND2)
    assert.equal(r.json.approvalRound, ROUND2)
    assert.equal(r.json.suppressedRound, ROUND2)
    const mb2 = readMb(f)
    assert.equal(mb2.branches[0].integrated.length, 0)
    const actualTomb = mb2.branches[0].revertedChild.find((x) => x.deliveryRoundId === ROUND1)
    assert.ok(actualTomb && !actualTomb.suppressionOnly, JSON.stringify(mb2.branches[0].revertedChild))
    assert.equal(actualTomb.to, r.json.commit)
    const supTomb = mb2.branches[0].revertedChild.find((x) => x.deliveryRoundId === ROUND2)
    assert.ok(supTomb, JSON.stringify(mb2.branches[0].revertedChild))
    assert.equal(supTomb.suppressionOnly, true)
    assert.equal(supTomb.actualRevertedRound, ROUND1)
    assert.equal(supTomb.revertedRounds, 0)
    const hist = readHistory(f)
    const ev = hist[hist.length - 1]
    assert.equal(ev.type, 'child-reverted')
    assert.equal(ev.deliveryRoundId, ROUND1, 'history deliveryRoundId=实际回退轮次')
    assert.ok(ev.reason.includes(`round=${ROUND1}`), ev.reason)
    assert.ok(ev.reason.includes(`currentRound=${ROUND2}`), ev.reason)
    assert.ok(ev.reason.includes(`approvalRound=${ROUND2}`), ev.reason)
    // 快照 children[].reverted 由当前轮抑制 tombstone 驱动
    const snap = cli(f, ['master', 'status', '--change', PARENT, '--json'])
    assert.equal(snap.status, 0, snap.stderr + snap.stdout)
    assert.equal(snap.json.children.find((c) => c.id === CHILD).reverted, true)
    assert.ok(snap.json.integrationBranches[0].revertedChild.some((x) => x.suppressionOnly === true))
    // reinstate-child 解除当前轮抑制
    r = cli(f, ['master', 'branch', 'reinstate-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND2, '--reason', '重新启用', '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.deliveryRoundId, ROUND2)
    const mb3 = readMb(f)
    assert.equal(mb3.branches[0].revertedChild.find((x) => x.deliveryRoundId === ROUND2).reinstatedAt ? true : false, true)
    const snap2 = cli(f, ['master', 'status', '--change', PARENT, '--json'])
    assert.equal(snap2.json.children.find((c) => c.id === CHILD).reverted, false, 'reinstate 后放行当前轮')
  } finally { f.cleanup() }
})

test('task-18 cancel-child 旧轮次残留：cancel_child_integrated_round_mismatch 零写；显式回退旧轮后可取消', () => {
  const f = fixture({ roundId: ROUND2 })
  try {
    const c1 = commitOnRef(f.cwd, BR, { 'child.txt': 'v1\n' }, 'apply r1', f.base)
    const mb = readMb(f)
    mb.branches[0].tip = c1
    mb.branches[0].integrated = [{ childId: CHILD, deliveryRoundId: ROUND1, repo: 'main', commit: c1, at: 't1' }]
    writeMb(f, mb)
    const histBefore = readHistory(f).length
    let r = cli(f, ['master', 'cancel-child', CHILD_DIR, '--change', PARENT, '--reason', '取消 r2', '--expect-round', ROUND2, '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.equal(r.json.code, 'cancel_child_integrated_round_mismatch')
    assert.equal(r.json.integratedRound, ROUND1)
    assert.equal(r.json.currentRound, ROUND2)
    assert.equal(readOwn(f).roundState, 'delivered', '旧轮集成在场零写不置 cancelled')
    assert.equal(readMb(f).branches[0].integrated.length, 1)
    assert.equal(readHistory(f).length, histBefore)
    // 显式回退旧轮 r1（写当前 r2 抑制 tombstone）
    r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND2, '--integrated-round', ROUND1, '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    // 回退后取消当前轮 r2 成功（不再隐瞒旧代码）
    r = cli(f, ['master', 'cancel-child', CHILD_DIR, '--change', PARENT, '--reason', '取消 r2', '--expect-round', ROUND2, '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.roundState, 'cancelled')
    assert.equal(r.json.deliveryRoundId, ROUND2)
    assert.equal(readOwn(f).roundState, 'cancelled')
    const hist = readHistory(f)
    assert.ok(hist.some((e) => e.type === 'child-cancelled' && e.deliveryRoundId === ROUND2))
    assert.equal(readMb(f).branches[0].integrated.length, 0, '取消后无旧轮集成残留')
  } finally { f.cleanup() }
})

test('task-18 CLI --integrated-round 参数解析校验与用语法提示', () => {
  const f = fixture()
  try {
    let r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND1, '--integrated-round', 'r01-abcdef12', '--json'])
    assert.equal(r.status, 1)
    assert.ok(r.stdout.includes('--integrated-round') || r.stderr.includes('--integrated-round'), r.stderr + r.stdout)
    const help = cli(f, ['master', '--help'])
    assert.equal(help.status, 0)
    assert.ok(help.stdout.includes('--integrated-round'))
  } finally { f.cleanup() }
})

test('task-19 CLI revert-merge 命令级：post-merge 钩子制造写后异常 → refAdvanced/recovery 透传 + 账本保持 + 不覆盖他者改动', () => {
  const f = fixture()
  try {
    writeFileSync(join(f.cwd, 'merge-file.txt'), 'merged\n')
    g(f.cwd, ['add', 'merge-file.txt']); g(f.cwd, ['commit', '-q', '-m', 'merge feat'])
    const mergeCommit = out(f.cwd, ['rev-parse', 'HEAD'])
    const hooksDir = join(f.cwd, '.git', 'hooks')
    mkdirSync(hooksDir, { recursive: true })
    const hook = join(hooksDir, 'post-merge')
    writeFileSync(hook, '#!/bin/sh\nprintf "other-session-dirty\\n" > merge-file.txt\n')
    try { chmodSync(hook, 0o755) } catch { /* Windows 无 exec 位，Git 仍按 shebang 执行 */ }
    const mb = readMb(f); mb.branches[0].lastMerge = { status: 'merged', commit: mergeCommit, at: 't' }; writeMb(f, mb)
    const r = cli(f, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mergeCommit, '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.equal(r.json.code, 'default_branch_worktree_dirty', r.stdout + r.stderr)
    assert.equal(r.json.refAdvanced, true)
    assert.equal(r.json.mode, 'worktree-ff')
    assert.equal(r.json.defBranch, 'main')
    assert.equal(r.json.defHead, mergeCommit)
    assert.ok(r.json.commit, '顶层回执透传实际推进 commit')
    assert.equal(r.json.reverted, mergeCommit)
    assert.equal(r.json.worktreePath, f.cwd)
    assert.equal(r.json.recovery && r.json.recovery.action, 'manual_reconcile', JSON.stringify(r.json))
    assert.equal(r.json.recovery.ref, r.json.commit)
    assert.equal(readMb(f).branches[0].lastMerge.status, 'merged', 'revert-merge helper 失败零账本写')
    assert.equal(out(f.cwd, ['rev-parse', 'refs/heads/main']), r.json.commit, 'ref 已推进不自动回滚')
    assert.equal(existsSync(join(f.cwd, 'merge-file.txt')), true, '不自动丢弃/重置他人改动')
    assert.equal(readFileSync(join(f.cwd, 'merge-file.txt'), 'utf8').trim(), 'other-session-dirty')
  } finally { f.cleanup() }
})

test('task-18 多条 legacy integrated 记录：默认拒绝零写；显式唯一轮次仅移除所选条目（其余保留）；缺 deliveryRoundId fail-closed', () => {
  const f = fixture({ roundId: ROUND2 })
  try {
    const c0 = commitOnRef(f.cwd, BR, { 'child.txt': 'v0\n' }, 'r0', f.base)
    const c1 = commitOnRef(f.cwd, BR, { 'child.txt': 'v1\n' }, 'r1', c0)
    const mb = readMb(f)
    mb.branches[0].tip = c1
    mb.branches[0].integrated = [
      { childId: CHILD, deliveryRoundId: ROUND1, repo: 'main', commit: c1, at: 't1' },
      { childId: CHILD, deliveryRoundId: 'r0-abcdef11', repo: 'main', commit: c0, at: 't0' },
    ]
    writeMb(f, mb)
    let r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND2, '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.code, 'revert_child_round_mismatch')
    assert.deepEqual([...r.json.integratedRounds].sort(), ['r0-abcdef11', ROUND1].sort())
    assert.equal(out(f.cwd, ['rev-parse', BR]), c1, '默认拒绝零写')
    assert.equal(readMb(f).branches[0].integrated.length, 2)
    // 显式 --integrated-round r1：仅移除所选条目，另一条 r0 保留可见
    r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND2, '--integrated-round', ROUND1, '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    const mb2 = readMb(f)
    assert.equal(mb2.branches[0].integrated.length, 1, '未回退旧条目不静默丢失')
    assert.equal(mb2.branches[0].integrated[0].deliveryRoundId, 'r0-abcdef11')
    assert.ok(mb2.branches[0].revertedChild.some((x) => x.deliveryRoundId === ROUND1 && !x.suppressionOnly))
    assert.ok(mb2.branches[0].revertedChild.some((x) => x.deliveryRoundId === ROUND2 && x.suppressionOnly))
    // cancel 仍见旧轮 r0 残留，拒绝并报告 integratedRound
    r = cli(f, ['master', 'cancel-child', CHILD_DIR, '--change', PARENT, '--reason', '取消', '--expect-round', ROUND2, '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.code, 'cancel_child_integrated_round_mismatch')
    assert.equal(r.json.integratedRound, 'r0-abcdef11')
  } finally { f.cleanup() }
  // 旧记录缺 deliveryRoundId：无法确定实际集成轮次，默认/显式均 fail-closed 零写
  const f2 = fixture({ roundId: ROUND2 })
  try {
    const x = commitOnRef(f2.cwd, BR, { 'child.txt': 'v1\n' }, 'legacy', f2.base)
    const m = readMb(f2)
    m.branches[0].tip = x
    m.branches[0].integrated = [{ childId: CHILD, repo: 'main', commit: x, at: 't' }]
    writeMb(f2, m)
    let r = cli(f2, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', ROUND2, '--integrated-round', ROUND1, '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.code, 'revert_child_round_mismatch')
    assert.equal(out(f2.cwd, ['rev-parse', BR]), x)
    assert.equal(readMb(f2).branches[0].integrated.length, 1)
  } finally { f2.cleanup() }
})

test('r4 task-24 revert-merge 顶层 writeState 透传：写后异常 default_branch / 写前 dirty 拒 none', () => {
  // 写后异常（post-merge 钩子）→ refAdvanced:true + writeState:default_branch
  {
    const f = fixture()
    try {
      writeFileSync(join(f.cwd, 'merge-file.txt'), 'merged\n')
      g(f.cwd, ['add', 'merge-file.txt']); g(f.cwd, ['commit', '-q', '-m', 'merge feat'])
      const mergeCommit = out(f.cwd, ['rev-parse', 'HEAD'])
      const hooksDir = join(f.cwd, '.git', 'hooks')
      mkdirSync(hooksDir, { recursive: true })
      writeFileSync(join(hooksDir, 'post-merge'), '#!/bin/sh\nprintf "other-session-dirty\n" > merge-file.txt\n')
      try { chmodSync(join(hooksDir, 'post-merge'), 0o755) } catch { /* Windows */ }
      const mb = readMb(f); mb.branches[0].lastMerge = { status: 'merged', commit: mergeCommit, at: 't' }; writeMb(f, mb)
      const r = cli(f, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mergeCommit, '--json'])
      assert.equal(r.status, 1, r.stdout + r.stderr)
      assert.equal(r.json.refAdvanced, true); assert.equal(r.json.writeState, 'default_branch', JSON.stringify(r.json))
      assert.equal(readMb(f).branches[0].lastMerge.status, 'merged', '零账本写')
    } finally { f.cleanup() }
  }
  // 写前 dirty 拒 → writeState:none（零写可修正后重试）
  {
    const f = fixture()
    try {
      writeFileSync(join(f.cwd, 'merge-file.txt'), 'merged\n')
      g(f.cwd, ['add', 'merge-file.txt']); g(f.cwd, ['commit', '-q', '-m', 'merge feat'])
      const mergeCommit = out(f.cwd, ['rev-parse', 'HEAD'])
      const mb = readMb(f); mb.branches[0].lastMerge = { status: 'merged', commit: mergeCommit, at: 't' }; writeMb(f, mb)
      writeFileSync(join(f.cwd, 'merge-file.txt'), 'other session local edit\n') // 被 revert 触及的文件有本地改动 → 写前 dirty 拒
      const r = cli(f, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mergeCommit, '--json'])
      assert.equal(r.status, 1, r.stdout + r.stderr)
      assert.equal(r.json.code, 'default_branch_worktree_dirty', JSON.stringify(r.json))
      assert.equal(r.json.writeState, 'none'); assert.equal(r.json.refAdvanced, undefined)
      assert.equal(out(f.cwd, ['rev-parse', 'refs/heads/main']), mergeCommit, '零写')
      assert.equal(readMb(f).branches[0].lastMerge.status, 'merged')
    } finally { f.cleanup() }
  }
})

test('r6 task-30 revert-child：r1 已合入 + r2 未合入 → 允许回退 r2（revertedRounds=1，advisory.mergedRoundsInMain=[r1]，r1 内容保留）；当前轮次已合入仍拒 revert_child_requires_revert_merge', () => {
  const f = fixture()
  try {
    // r1 交付 + 真实 squash 合入（S 树 = c1 树）
    const c1 = commitOnRef(f.cwd, BR, { 'child.txt': 'r1\n' }, 'child r1')
    const mHead = out(f.cwd, ['rev-parse', 'refs/heads/main'])
    const S = g(f.cwd, ['commit-tree', `${c1}^{tree}`, '-p', mHead], { input: 'merge r1 squash' })
    g(f.cwd, ['update-ref', 'refs/heads/main', S, mHead])
    // r2 新轮次交付（未合入）
    writeOwn(f, { ...readOwn(f), roundSeq: 2, deliveryRoundId: ROUND2 })
    const c2 = commitOnRef(f.cwd, BR, { 'child.txt': 'r1\nr2\n' }, 'child r2', c1)
    let mb = readMb(f); mb.branches[0].tip = c2
    mb.branches[0].integrated = [{ childId: CHILD, deliveryRoundId: ROUND2, repo: 'main', commit: c2, at: 't', priorRounds: [{ deliveryRoundId: ROUND1, commit: c1, at: 't0' }] }]
    mb.branches[0].lastMerge = { status: 'merged', commit: S, targetTip: c1, at: 't' }; writeMb(f, mb)
    let r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.revertedRounds, 1, '只反向未合入的 r2'); assert.deepEqual(r.json.advisory.mergedRoundsInMain, [ROUND1], '已合入轮次不参与反向并呈报')
    assert.equal(out(f.cwd, ['show', `${BR}:child.txt`]), 'r1', 'r1 内容保留（集成分支不得撤销已合入轮次）')
    assert.equal(out(f.cwd, ['rev-parse', 'refs/heads/main']), S, '默认分支零触碰')
    const tomb = readMb(f).branches[0].revertedChild[0]
    assert.equal(tomb.deliveryRoundId, ROUND2); assert.equal(tomb.priorRounds.length, 1, 'tombstone 保留 priorRounds 留痕')
    // 当前轮次已合入（r1 在合入时刻 tip 上）→ 仍拒并指路 revert-merge
    g(f.cwd, ['update-ref', `refs/heads/${BR}`, c1])
    writeOwn(f, { ...readOwn(f), roundSeq: 1, deliveryRoundId: ROUND1 })
    mb = readMb(f); mb.branches[0].tip = c1; mb.branches[0].integrated = [{ childId: CHILD, deliveryRoundId: ROUND1, repo: 'main', commit: c1, at: 't' }]; mb.branches[0].lastMerge = { status: 'merged', commit: S, targetTip: c1, at: 't' }; writeMb(f, mb)
    r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.code, 'revert_child_requires_revert_merge')
  } finally { f.cleanup() }
})

test('r8 审查返修 P3-2/P3-3：reused 轮次被后续真实 apply 推进 priorRounds 时标志保留——revert 计数不虚高、无多余中间提交', () => {
  const f = fixture({ roundId: 'r4-abcdef44' })
  try {
    const c1 = commitOnRef(f.cwd, BR, { 'child.txt': 'v1\n' }, 'apply r1', f.base)
    const c2 = commitOnRef(f.cwd, BR, { 'child.txt': 'v2\n' }, 'apply r2', c1)
    const c4 = commitOnRef(f.cwd, BR, { 'child.txt': 'v4\n', 'extra.txt': 'e\n' }, 'apply r4', c2)
    const mb = readMb(f)
    mb.branches[0].tip = c4
    // r3 为同内容复用（载体 c2）；r4 真实 apply 后 upsert 推进 priorRounds——标志须保留
    mb.branches[0].integrated.push({ childId: CHILD, deliveryRoundId: 'r4-abcdef44', repo: 'main', commit: c4, at: 't4', priorRounds: [
      { deliveryRoundId: 'r3-abcdef33', commit: c2, at: 't3', reusedContent: true, reusedFrom: { deliveryRoundId: 'r2-abcdef13', commit: c2 } },
      { deliveryRoundId: 'r2-abcdef13', commit: c2, at: 't2' },
      { deliveryRoundId: 'r1-abcdef12', commit: c1, at: 't1' },
    ] })
    writeMb(f, mb)
    const r = cli(f, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', CHILD, '--repo', 'main', '--expect-round', 'r4-abcdef44', '--json'])
    assert.equal(r.status, 0, r.stderr + r.stdout)
    assert.equal(r.json.revertedRounds, 3, 'r4/r2/r1 各一次，r3（reused）跳过——不虚高为 4')
    assert.deepEqual(r.json.advisory.reusedRounds, ['r3-abcdef33'])
    assert.equal(git(f.cwd, ['cat-file', '-e', `${BR}:child.txt`]).status !== 0, true, '子包内容全部撤回')
    // P3-3：循环边界按去重后元素数——不多造中间提交（revert 中间提交消息含 sillyspec-revert 标记）
    const subjects = out(f.cwd, ['log', '--format=%s', `${r.json.commit}`]).split('\n')
    assert.equal(subjects[1], 'apply r4', 'revert 提交之下直接是 apply r4——无多余中间提交：' + JSON.stringify(subjects))
  } finally { f.cleanup() }
})
