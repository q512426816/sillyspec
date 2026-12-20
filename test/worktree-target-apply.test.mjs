/**
 * T2 2026-12-16-sillyspec-worktree-target-branch task-03：worktree apply --target-branch（L1 单子包集成）单测。
 * 真实 git 仓 + 主仓 worktree 交付 + 父包集成分支账本（T1 口径）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { applyToTargetBranch } from '../src/worktree-target-apply.js'
import { applyWorktree } from '../src/worktree-apply.js'

function git(cwd, args, opts = {}) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: { ...process.env, ...(opts.env || {}) }, ...(opts.extra || {}) })
  if (r.status !== 0 && !opts.allowFail) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r
}
const out = (cwd, args, opts) => git(cwd, args, opts).stdout.trim()
const PARENT = '2026-12-16-t2-parent', CHILD = '2026-12-16-t2-child', BR = `sillyspec/master/${PARENT}`

function fixture(opts = {}) {
  const T = mkdtempSync(join(tmpdir(), 't2-tapply-'))
  const R = join(T, 'repo')
  spawnSync('git', ['init', '-q', '-b', 'main', R], { encoding: 'utf8' })
  git(R, ['config', 'user.email', 't@t']); git(R, ['config', 'user.name', 't']); git(R, ['config', 'core.autocrlf', 'false'])
  mkdirSync(join(R, 'src'))
  writeFileSync(join(R, 'src', 'app.js'), 'app v1\n'); writeFileSync(join(R, 'src', 'old.js'), 'old\n'); writeFileSync(join(R, 'README.md'), 'r\n')
  if (opts.baseFiles) {
    for (const [rel, content] of Object.entries(opts.baseFiles)) {
      const abs = join(R, rel)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, content)
    }
  }
  git(R, ['add', '.']); git(R, ['commit', '-qm', 'base'])
  const base = out(R, ['rev-parse', 'HEAD'])
  const specBase = join(R, '.sillyspec')
  const parentDir = join(specBase, 'changes', PARENT); const childDir = join(specBase, 'changes', CHILD)
  mkdirSync(join(specBase, '.runtime'), { recursive: true }); mkdirSync(parentDir, { recursive: true }); mkdirSync(childDir, { recursive: true })
  // 集成分支（T1 口径：分支 + 归属 config + 账本记录）
  git(R, ['branch', BR, base]); git(R, ['config', `branch.${BR}.sillyspec-master-parent`, PARENT])
  writeFileSync(join(parentDir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: PARENT, branches: [{ repo: 'main', name: BR, base, tip: base, createdAt: 'x', ownershipConfigKey: `branch.${BR}.sillyspec-master-parent`, baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [], revertedChild: [], lastMerge: null }], lastJoint: null }))
  writeFileSync(join(parentDir, 'master.json'), JSON.stringify({ schemaVersion: 1, project: 'p', parentId: PARENT, maxSeenRevision: 1, active: { revision: 1, project: 'p', parentId: PARENT, digest: 'd', items: [], children: [{ id: 'C', dir: CHILD, required: true }], dependencies: [], contracts: [] }, pending: null, intent: null, history: [] }))
  writeFileSync(join(childDir, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: 'p', parentId: PARENT, childId: 'C', publishedRevision: 1, roundSeq: 1, roundState: 'delivered', deliveryRoundId: 'r1-abcdef12' }))
  // 子包 worktree（clean baseline）+ 交付：改 app.js、新增 lib.js、删 old.js（opts.noDeliver 保持零交付）
  const wtPath = join(specBase, '.runtime', 'worktrees', CHILD)
  git(R, ['worktree', 'add', '-q', '-b', `sillyspec/${CHILD}`, wtPath, base])
  if (!opts.noDeliver) {
    writeFileSync(join(wtPath, 'src', 'app.js'), 'app v2\n'); writeFileSync(join(wtPath, 'src', 'lib.js'), 'lib\n'); rmSync(join(wtPath, 'src', 'old.js'))
    git(wtPath, ['add', '-A']); git(wtPath, ['commit', '-qm', 'deliver'])
  }
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({ changeName: CHILD, worktreePath: wtPath, branch: `sillyspec/${CHILD}`, baseBranch: 'main', baseHash: base, baselineCommit: null, actualBaseHash: base, mode: 'worktree', createdAt: 'x' }))
  const ctx = { platformOpts: { specRoot: specBase }, repos: new Map(), isMain: () => true }
  return { T, R, base, specBase, parentDir, childDir, wtPath, ctx, cleanup: () => { try { git(R, ['worktree', 'prune']) } catch { /* ignore */ } rmSync(T, { recursive: true, force: true }) } }
}

function readMbF(f) { return JSON.parse(readFileSync(join(f.parentDir, 'master-branch.json'), 'utf8')) }
function writeMbF(f, mb) { writeFileSync(join(f.parentDir, 'master-branch.json'), JSON.stringify(mb, null, 2)) }
function readOwnF(f) { return JSON.parse(readFileSync(join(f.childDir, 'master-ownership.json'), 'utf8')) }
function writeOwnF(f, own) { writeFileSync(join(f.childDir, 'master-ownership.json'), JSON.stringify(own, null, 2)) }

test('正常路径：交付落集成分支单父提交，主仓 index/工作区零触碰，manifest 字段与 integrated[] 正确，worktree 保留', async () => {
  const f = fixture()
  try {
    writeFileSync(join(f.R, 'README.md'), 'staged-by-other\n'); git(f.R, ['add', 'README.md'])
    const beforeStatus = out(f.R, ['status', '--porcelain']); const beforeCached = git(f.R, ['diff', '--cached']).stdout
    const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r.ok, true, r.errors.join(' | '))
    assert.equal(out(f.R, ['rev-parse', `${BR}^`]), f.base, 'parent = 旧 tip')
    assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'app v2'); assert.equal(out(f.R, ['show', `${BR}:src/lib.js`]), 'lib')
    assert.equal(git(f.R, ['show', `${BR}:src/old.js`], { allowFail: true }).status !== 0, true, '删除面已删')
    assert.equal(out(f.R, ['rev-parse', 'main']), f.base, 'main 未动')
    assert.equal(out(f.R, ['status', '--porcelain']), beforeStatus, '主仓 status 不变'); assert.equal(git(f.R, ['diff', '--cached']).stdout, beforeCached, '主仓暂存区不变')
    assert.equal(git(f.R, ['log', '--merges', '--oneline', BR]).stdout.trim(), '', '无 merge commit')
    assert.deepEqual([...r.changedFiles].sort(), ['src/app.js', 'src/lib.js']); assert.deepEqual(r.deletedFiles, ['src/old.js'])
    assert.deepEqual(r.integrated, { childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: r.commit })
    const m = JSON.parse(readFileSync(join(f.childDir, 'apply-manifest.json'), 'utf8'))
    assert.equal(m.deliveryRoundId, 'r1-abcdef12'); assert.deepEqual(m.deleted, ['src/old.js']); assert.equal(m.repo, 'main'); assert.equal(m.branchTip, r.commit)
    const blobSha = createHash('sha256').update(git(f.R, ['show', `${r.commit}:src/app.js`], { extra: { encoding: 'buffer' } }).stdout).digest('hex')
    assert.equal(m.files.find((x) => x.path === 'src/app.js').sha256, blobSha, 'manifest 指纹 = 落分支后 blob 原始字节（T1 blobSha256At 同基）')
    const mb = JSON.parse(readFileSync(join(f.parentDir, 'master-branch.json'), 'utf8'))
    assert.equal(mb.branches[0].integrated.length, 1); assert.equal(mb.branches[0].tip, r.commit); assert.deepEqual(mb.branches[0].baseBindings, [])
    assert.equal(existsSync(f.wtPath), true, 'worktree 保留')
    // 幂等 upsert：再跑一次（无新交付 → ok 且 integrated 不重复）
    const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    const mb2 = JSON.parse(readFileSync(join(f.parentDir, 'master-branch.json'), 'utf8'))
    assert.equal(mb2.branches[0].integrated.length, 1, '同 childId upsert 不重复')
    assert.ok(r2.ok || r2.errors.length > 0)
  } finally { f.cleanup() }
})

test('拒绝路径：非受管 / 未签发轮次 / 账本无分支 / 分支无归属 / worktree 缺失（均零写盘）', async () => {
  const f = fixture()
  try {
    const own0 = readFileSync(join(f.childDir, 'master-ownership.json'), 'utf8')
    writeFileSync(join(f.childDir, 'master-ownership.json'), '{bad')
    let r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.ok(r.errors[0].startsWith('not_managed_child'), r.errors[0])
    writeFileSync(join(f.childDir, 'master-ownership.json'), JSON.stringify({ project: 'p', parentId: PARENT, childId: 'C', roundState: 'pending', deliveryRoundId: null }))
    r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.ok(r.errors[0].startsWith('child_not_delivered'), r.errors[0])
    writeFileSync(join(f.childDir, 'master-ownership.json'), own0)
    r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: 'sillyspec/master/OTHER', ctx: f.ctx })
    assert.ok(r.errors[0].startsWith('target_branch_not_in_ledger'), r.errors[0])
    git(f.R, ['config', '--unset', `branch.${BR}.sillyspec-master-parent`])
    r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.ok(r.errors[0].startsWith('target_branch_unowned'), r.errors[0])
    git(f.R, ['config', `branch.${BR}.sillyspec-master-parent`, PARENT])
    rmSync(join(f.wtPath, 'meta.json'))
    r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.ok(r.errors[0].startsWith('worktree_missing'), r.errors[0])
    assert.equal(out(f.R, ['rev-parse', BR]), f.base, 'ref 不动'); assert.equal(existsSync(join(f.childDir, 'apply-manifest.json')), false, 'manifest 不写')
  } finally { f.cleanup() }
})

test('冲突 fail-closed：集成分支已改同文件 → conflicts[]、ref 不动、不写 integrated/manifest；--check-only 不写盘', async () => {
  const f = fixture()
  try {
    git(f.R, ['checkout', '-q', BR]); writeFileSync(join(f.R, 'src', 'app.js'), 'branch edit\n'); git(f.R, ['commit', '-qam', 'branch edit']); git(f.R, ['checkout', '-q', 'main'])
    const tip = out(f.R, ['rev-parse', BR])
    let r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r.ok, false); assert.deepEqual(r.conflicts, ['src/app.js']); assert.ok(r.errors.some((e) => e.startsWith('target_branch_apply_conflict')), r.errors.join('|'))
    assert.equal(out(f.R, ['rev-parse', BR]), tip, 'ref 不动'); assert.equal(existsSync(join(f.childDir, 'apply-manifest.json')), false)
    const mb = JSON.parse(readFileSync(join(f.parentDir, 'master-branch.json'), 'utf8')); assert.equal(mb.branches[0].integrated.length, 0)
    // --check-only：无冲突场景也不写盘
    const f2 = fixture()
    try {
      const rc = await applyToTargetBranch(CHILD, { cwd: f2.R, targetBranch: BR, ctx: f2.ctx, checkOnly: true })
      assert.equal(rc.ok, true, rc.errors.join('|')); assert.equal(out(f2.R, ['rev-parse', BR]), f2.base, 'check-only 不推进 ref')
      assert.equal(existsSync(join(f2.childDir, 'apply-manifest.json')), false); assert.ok(rc.changedFiles.length >= 2)
      const rc2 = await applyToTargetBranch(CHILD, { cwd: f2.R, targetBranch: BR, ctx: f2.ctx, checkOnly: true })
      assert.equal(rc2.ok, true)
    } finally { f2.cleanup() }
  } finally { f.cleanup() }
})

test('applyWorktree 路由：supportsTargetBranch 声明 + 带 targetBranch 委托本模块（不带 flag 既有路径不变）', async () => {
  const f = fixture()
  try {
    assert.equal(applyWorktree.supportsTargetBranch, true)
    const r = await applyWorktree(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r.ok, true, (r.errors || []).join('|')); assert.ok(r.commit)
    assert.equal(out(f.R, ['rev-parse', `${BR}^`]), f.base)
  } finally { f.cleanup() }
})

test('task-09 apply 零交付四分类：already_integrated 零 git / empty_delivery / zero_diff_no_evidence', async () => {
  const f = fixture()
  try {
    const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r1.ok, true, r1.errors.join('|'))
    const tip = out(f.R, ['rev-parse', BR])
    const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r2.ok, true)
    assert.equal(r2.noop, 'already_integrated')
    assert.equal(out(f.R, ['rev-parse', BR]), tip, '同轮次重复 apply 零 git')
  } finally { f.cleanup() }
  const f2 = fixture({ noDeliver: true })
  try {
    writeFileSync(join(f2.childDir, 'design.md'), '# design\n\n## 文件变更清单\n\n无\n')
    writeFileSync(join(f2.childDir, 'change-patch.json'), '{}')
    const r = await applyToTargetBranch(CHILD, { cwd: f2.R, targetBranch: BR, ctx: f2.ctx })
    assert.equal(r.ok, true, r.errors.join('|'))
    assert.equal(r.noop, 'empty_delivery')
    assert.equal(r.integrated.empty, true)
    assert.equal(r.integrated.commit, null)
    const mb = readMbF(f2)
    assert.equal(mb.branches[0].integrated[0].empty, true)
    assert.equal(mb.branches[0].integrated[0].commit, null)
    assert.equal(out(f2.R, ['rev-parse', BR]), f2.base, '空交付零 git')
  } finally { f2.cleanup() }
  const f3 = fixture({ noDeliver: true })
  try {
    const r = await applyToTargetBranch(CHILD, { cwd: f3.R, targetBranch: BR, ctx: f3.ctx })
    assert.equal(r.ok, false)
    assert.equal(r.error, 'zero_diff_no_evidence')
    assert.equal(readMbF(f3).branches[0].integrated.length, 0)
  } finally { f3.cleanup() }
})

test('task-09 崩溃恢复：双锚唯一命中 Git blob 核验（含 autocrlf CRLF 工作树）补写 recovered；多命中 ambiguous', async () => {
  const f = fixture()
  try {
    const first = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(first.ok, true, first.errors.join('|'))
    const commit = first.commit
    const mb = readMbF(f); mb.branches[0].integrated = []; writeMbF(f, mb)
    const rec = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(rec.ok, true, rec.errors.join('|'))
    assert.equal(rec.noop, 'recovered_ledger')
    assert.equal(rec.commit, commit)
    assert.equal(rec.integrated.recovered, true)
    assert.equal(readMbF(f).branches[0].integrated[0].recovered, true)
    const f2 = fixture()
    try {
      const first2 = await applyToTargetBranch(CHILD, { cwd: f2.R, targetBranch: BR, ctx: f2.ctx })
      assert.equal(first2.ok, true, first2.errors.join('|'))
      git(f2.R, ['config', 'core.autocrlf', 'true'])
      rmSync(join(f2.wtPath, 'src', 'app.js'))
      git(f2.wtPath, ['checkout', '--', 'src/app.js'])
      const raw = readFileSync(join(f2.wtPath, 'src', 'app.js'))
      assert.equal(raw.includes(Buffer.from('\r\n')), true, '工作树应为 CRLF')
      const mbA = readMbF(f2); mbA.branches[0].integrated = []; writeMbF(f2, mbA)
      const rec2 = await applyToTargetBranch(CHILD, { cwd: f2.R, targetBranch: BR, ctx: f2.ctx })
      assert.equal(rec2.ok, true, rec2.errors.join('|'))
      assert.equal(rec2.noop, 'recovered_ledger')
      assert.equal(rec2.commit, first2.commit)
    } finally { f2.cleanup() }
    const msg = `feat(master): C L1 integrate → ${BR}（deliveryRoundId r1-abcdef12；change ${CHILD}）`
    const headTree = out(f.R, ['rev-parse', `${BR}^{tree}`])
    const extra = out(f.R, ['commit-tree', headTree, '-p', BR], { extra: { input: msg } })
    git(f.R, ['update-ref', `refs/heads/${BR}`, extra])
    const mb3 = readMbF(f); mb3.branches[0].integrated = []; mb3.branches[0].tip = extra; writeMbF(f, mb3)
    const amb = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(amb.ok, false)
    assert.equal(amb.error, 'integrated_commit_ambiguous')
  } finally { f.cleanup() }
})

test('task-09 tombstone 拒 / priorRounds 三轮累积 / repo_ambiguous_for_branch', async () => {
  const f = fixture()
  try {
    const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r1.ok, true, r1.errors.join('|'))
    writeOwnF(f, { ...readOwnF(f), roundSeq: 2, deliveryRoundId: 'r2-abcdef13' })
    writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v3\n')
    const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r2.ok, true, r2.errors.join('|'))
    writeOwnF(f, { ...readOwnF(f), roundSeq: 3, deliveryRoundId: 'r3-abcdef14' })
    writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v4\n')
    const r3 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r3.ok, true, r3.errors.join('|'))
    const int = readMbF(f).branches[0].integrated[0]
    assert.equal(int.deliveryRoundId, 'r3-abcdef14')
    assert.deepEqual(int.priorRounds.map((x) => x.deliveryRoundId), ['r2-abcdef13', 'r1-abcdef12'])
    const mbT = readMbF(f)
    mbT.branches[0].integrated = []
    mbT.branches[0].revertedChild = [{ childId: 'C', deliveryRoundId: 'r3-abcdef14', from: null, priorRounds: [], to: null, revertedRounds: 0, at: 'x' }]
    writeMbF(f, mbT)
    const rt = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(rt.ok, false)
    assert.equal(rt.error, 'reverted_round_requires_reinstate')
    const mbAmb = readMbF(f)
    mbAmb.branches.push({ repo: 'other', name: BR, base: f.base, tip: f.base, createdAt: 'x', baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [], revertedChild: [], lastMerge: null })
    writeMbF(f, mbAmb)
    const ra = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(ra.ok, false)
    assert.equal(ra.error, 'repo_ambiguous_for_branch')
  } finally { f.cleanup() }
})

function commitEdit(R, startCommit, parent, edits, message) {
  const tmpIdx = join(tmpdir(), `t13-idx-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const env = { GIT_INDEX_FILE: tmpIdx }
  try {
    out(R, ['read-tree', startCommit], { env })
    for (const [p, e] of Object.entries(edits || {})) {
      if (e === null) { git(R, ['update-index', '--force-remove', p], { env, allowFail: true }); continue }
      const content = typeof e === 'string' ? e : (e.content ?? '')
      const mode = typeof e === 'string' ? '100644' : (e.mode || '100644')
      const blob = out(R, ['hash-object', '-w', '--stdin'], { extra: { input: content } })
      out(R, ['update-index', '--add', '--cacheinfo', `${mode},${blob},${p}`], { env })
    }
    const tree = out(R, ['write-tree'], { env })
    return out(R, ['commit-tree', tree, '-p', parent], { extra: { input: message } })
  } finally { try { rmSync(tmpIdx, { force: true }) } catch { /* ignore */ } }
}

test('task-13 崩溃恢复负例：unresolved / content_mismatch（假锚点·祖先不符·类型 T·删除面重现）', async () => {
  // unresolved：无任何双锚命中
  {
    const f = fixture()
    try {
      const first = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(first.ok, true, first.errors.join('|'))
      const plain = commitEdit(f.R, first.commit, f.base, {}, 'plain commit no anchor')
      git(f.R, ['update-ref', `refs/heads/${BR}`, plain, first.commit])
      const mb = readMbF(f); mb.branches[0].integrated = []; mb.branches[0].tip = plain; writeMbF(f, mb)
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r.ok, false); assert.equal(r.error, 'integrated_commit_unresolved')
    } finally { f.cleanup() }
  }
  const anchorMsg = `feat(master): C L1 integrate → ${BR}（deliveryRoundId r1-abcdef12；change ${CHILD}）`
  // content_mismatch：候选锚点变更集合与交付集合不符
  {
    const f = fixture()
    try {
      const first = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(first.ok, true, first.errors.join('|'))
      const baseTree = out(f.R, ['rev-parse', `${f.base}^{tree}`])
      const fake = out(f.R, ['commit-tree', baseTree, '-p', f.base], { extra: { input: anchorMsg } })
      const tip = commitEdit(f.R, first.commit, fake, {}, 'plain top')
      git(f.R, ['update-ref', `refs/heads/${BR}`, tip, first.commit])
      const mb = readMbF(f); mb.branches[0].integrated = []; mb.branches[0].tip = tip; writeMbF(f, mb)
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r.ok, false); assert.equal(r.error, 'integrated_commit_content_mismatch')
    } finally { f.cleanup() }
  }
  // 祖先不符：候选只在第二父侧（非 first-parent 链）
  {
    const f = fixture()
    try {
      const first = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(first.ok, true, first.errors.join('|'))
      const side = commitEdit(f.R, f.base, f.base, { 'side.txt': 'x\n' }, anchorMsg)
      const plainLine = commitEdit(f.R, first.commit, f.base, {}, 'mainline plain')
      const mergeTree = out(f.R, ['rev-parse', `${first.commit}^{tree}`])
      const mergeTip = out(f.R, ['commit-tree', mergeTree, '-p', plainLine, '-p', side], { extra: { input: 'merge tip' } })
      git(f.R, ['update-ref', `refs/heads/${BR}`, mergeTip, first.commit])
      const mb = readMbF(f); mb.branches[0].integrated = []; mb.branches[0].tip = mergeTip; writeMbF(f, mb)
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r.ok, false); assert.equal(r.error, 'integrated_commit_content_mismatch')
    } finally { f.cleanup() }
  }
  // 真实内容篡改：候选同路径集但文件内容不同
  {
    const f = fixture()
    try {
      const first = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(first.ok, true, first.errors.join('|'))
      const fake = commitEdit(f.R, first.commit, f.base, { 'src/app.js': 'tampered\n' }, anchorMsg)
      const tip = commitEdit(f.R, first.commit, fake, {}, 'plain top')
      git(f.R, ['update-ref', `refs/heads/${BR}`, tip, first.commit])
      const mb = readMbF(f); mb.branches[0].integrated = []; mb.branches[0].tip = tip; writeMbF(f, mb)
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r.ok, false); assert.equal(r.error, 'integrated_commit_content_mismatch')
    } finally { f.cleanup() }
  }
  // 类型 T 候选
  {
    const f = fixture()
    try {
      const first = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(first.ok, true, first.errors.join('|'))
      const fake = commitEdit(f.R, first.commit, f.base, { 'src/app.js': { mode: '120000', content: 'target' } }, anchorMsg)
      const tip = commitEdit(f.R, first.commit, fake, {}, 'plain top')
      git(f.R, ['update-ref', `refs/heads/${BR}`, tip, first.commit])
      const mb = readMbF(f); mb.branches[0].integrated = []; mb.branches[0].tip = tip; writeMbF(f, mb)
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r.ok, false); assert.equal(r.error, 'integrated_commit_content_mismatch')
    } finally { f.cleanup() }
  }
  // 删除面在工作树重新出现（交付集合与候选集合不符）
  {
    const f = fixture()
    try {
      const first = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(first.ok, true, first.errors.join('|'))
      writeFileSync(join(f.wtPath, 'src', 'old.js'), 'old\n')
      const mb = readMbF(f); mb.branches[0].integrated = []; writeMbF(f, mb)
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r.ok, false); assert.equal(r.error, 'integrated_commit_content_mismatch')
    } finally { f.cleanup() }
  }
})

test('task-13 崩溃恢复 Git blob 语义正例：.gitattributes eol/binary/ident + 重命名 + 特殊字符 -z', async () => {
  const f = fixture({
    baseFiles: {
      '.gitattributes': '*.dat text eol=crlf\n*.bin binary\n*.ident ident\n',
      'script.dat': 'a\nb\n',
      'data.bin': Buffer.from([0, 1, 2, 10, 255]),
      'note.ident': '$Id$\n',
      'oldname.txt': 'move me\n',
    },
  })
  try {
    writeFileSync(join(f.wtPath, 'script.dat'), 'a\r\nb changed\r\n')
    writeFileSync(join(f.wtPath, 'data.bin'), Buffer.from([0, 1, 3, 10, 255]))
    writeFileSync(join(f.wtPath, 'note.ident'), '$Id$\nupdated\n')
    git(f.wtPath, ['mv', 'oldname.txt', 'newname.txt'])
    mkdirSync(join(f.wtPath, 'sp ace'), { recursive: true })
    writeFileSync(join(f.wtPath, 'sp ace', '中文.txt'), 'special\n')
    const first = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(first.ok, true, first.errors.join('|'))
    const mb = readMbF(f); mb.branches[0].integrated = []; writeMbF(f, mb)
    const rec = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(rec.ok, true, rec.errors.join('|'))
    assert.equal(rec.noop, 'recovered_ledger')
    assert.equal(rec.commit, first.commit)
    assert.equal(rec.integrated.recovered, true)
  } finally { f.cleanup() }
})

test('task-13 apply 防御与错误码：ownership_project_missing / integrated_anchor_orphaned / empty_patch_anomaly / integrated_ledger_write_failed / conflict hint / round_changed', async () => {
  {
    const f = fixture()
    try {
      writeOwnF(f, { project: '', parentId: PARENT, childId: 'C', roundState: 'delivered', deliveryRoundId: 'r1-abcdef12' })
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r.ok, false); assert.equal(r.error, 'ownership_project_missing')
    } finally { f.cleanup() }
  }
  {
    const f = fixture()
    try {
      const first = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(first.ok, true)
      const mb = readMbF(f); mb.branches[0].integrated[0].commit = '0'.repeat(40); writeMbF(f, mb)
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r.ok, false); assert.equal(r.error, 'integrated_anchor_orphaned')
    } finally { f.cleanup() }
  }
  {
    const f = fixture()
    try {
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: { ...f.ctx, testHooks: { buildWorktreePatch: () => ({ patchPath: null, tmpDir: null }) } } })
      assert.equal(r.ok, false); assert.equal(r.error, 'empty_patch_anomaly')
      assert.equal(readMbF(f).branches[0].integrated.length, 0)
    } finally { f.cleanup() }
  }
  {
    const f = fixture()
    try {
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: { ...f.ctx, testHooks: { writeMasterBranch: () => { const e = new Error('disk full'); e.code = 'EIO'; throw e } } } })
      assert.equal(r.ok, false); assert.equal(r.error, 'integrated_ledger_write_failed')
      assert.ok(r.commit, '回执保留已推进 commit')
      assert.equal(out(f.R, ['rev-parse', BR]), r.commit, 'git 已推进不回滚')
      assert.equal(readMbF(f).branches[0].integrated.length, 0, '账本未写')
    } finally { f.cleanup() }
  }
  {
    const f = fixture()
    try {
      // 历史存在单锚 L1 integrate 提交（无双锚 deliveryRoundId），且兄弟改同文件制造冲突
      const oneAnchor = out(f.R, ['commit-tree', out(f.R, ['rev-parse', `${f.base}^{tree}`]), '-p', f.base], { extra: { input: `feat(master): C L1 integrate → ${BR}` } })
      const sibling = commitEdit(f.R, oneAnchor, oneAnchor, { 'src/app.js': 'sibling edit\n' }, 'sibling conflict')
      git(f.R, ['update-ref', `refs/heads/${BR}`, sibling, f.base])
      const mb = readMbF(f); mb.branches[0].tip = sibling; writeMbF(f, mb)
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r.ok, false)
      assert.equal(r.error, 'target_branch_apply_conflict')
      assert.equal(r.hint, 'possible_recovered_apply')
    } finally { f.cleanup() }
  }
  {
    const f = fixture()
    try {
      const { resolveLockPath } = await import('../src/delivery-lock.js')
      const os = await import('node:os')
      const fs = await import('node:fs')
      const lockPath = resolveLockPath({ kind: 'master', project: 'p', key: PARENT, specBase: f.specBase })
      fs.mkdirSync(dirname(lockPath), { recursive: true })
      fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, host: os.hostname(), session: null, startedAt: new Date().toISOString(), purpose: 'test-hold', nonce: 'x' }))
      const pending = applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      const mainLock = join(f.R, '.sillyspec', '.runtime', 'main-repo.lock')
      const deadline = Date.now() + 8000
      while (!existsSync(mainLock) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50))
      writeOwnF(f, { ...readOwnF(f), roundSeq: 2, deliveryRoundId: 'r2-abcdef13' })
      try { fs.unlinkSync(lockPath) } catch { /* ignore */ }
      const r = await pending
      assert.equal(r.ok, false); assert.equal(r.error, 'round_changed_during_apply')
    } finally { f.cleanup() }
  }
})

test('task-17 多轮 apply 撤销矩阵：撤销新增/恢复删除/恢复修改 + 纯撤销（patchBase 与交付集合同源）', async () => {
  // 主复现矩阵：r2 恢复基线三文件 + 新增 new2.js
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r1.ok, true, r1.errors.join('|'))
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v1\n')
      rmSync(join(f.wtPath, 'src', 'lib.js'), { force: true })
      writeFileSync(join(f.wtPath, 'src', 'old.js'), 'old\n')
      writeFileSync(join(f.wtPath, 'src', 'new2.js'), 'new2\n')
      writeOwnF(f, { ...readOwnF(f), roundSeq: 2, deliveryRoundId: 'r2-abcdef13' })
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, r2.errors.join('|'))
      assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'app v1', '恢复修改')
      assert.equal(git(f.R, ['cat-file', '-e', `${BR}:src/lib.js`], { allowFail: true }).status !== 0, true, '撤销新增')
      assert.equal(out(f.R, ['show', `${BR}:src/old.js`]), 'old', '恢复删除')
      assert.equal(out(f.R, ['show', `${BR}:src/new2.js`]), 'new2', '新增本轮文件')
      assert.deepEqual([...r2.changedFiles].sort(), ['src/app.js', 'src/new2.js', 'src/old.js'])
      assert.deepEqual(r2.deletedFiles, ['src/lib.js'])
      const int = readMbF(f).branches[0].integrated[0]
      assert.equal(int.deliveryRoundId, 'r2-abcdef13')
      assert.equal(int.priorRounds[0].deliveryRoundId, 'r1-abcdef12')
    } finally { f.cleanup() }
  }
  // 纯撤销：r2 将 r1 全部恢复基线，不新增任何文件
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r1.ok, true, r1.errors.join('|'))
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v1\n')
      rmSync(join(f.wtPath, 'src', 'lib.js'), { force: true })
      writeFileSync(join(f.wtPath, 'src', 'old.js'), 'old\n')
      writeOwnF(f, { ...readOwnF(f), roundSeq: 2, deliveryRoundId: 'r2-abcdef13' })
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, r2.errors.join('|'))
      assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'app v1')
      assert.equal(git(f.R, ['cat-file', '-e', `${BR}:src/lib.js`], { allowFail: true }).status !== 0, true)
      assert.equal(out(f.R, ['show', `${BR}:src/old.js`]), 'old')
      assert.equal(out(f.R, ['show', `${BR}:README.md`]), 'r', '基线其他文件未动')
      assert.notEqual(r2.commit, r1.commit, '纯撤销产生真实反向差异提交')
    } finally { f.cleanup() }
  }
})

test('task-17 多轮 apply 兄弟子包同文件保护：非冲突保留兄弟、冲突零写、不误撤其他文件', async () => {
  {
    const baseMulti = 'l1\nl2\nl3\nl4\nl5\nl6\nl7\nl8\n'
    const f = fixture({ baseFiles: { 'src/multi.txt': baseMulti } })
    try {
      writeFileSync(join(f.wtPath, 'src', 'multi.txt'), 'child-l1\nl2\nl3\nl4\nl5\nl6\nl7\nl8\n')
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r1.ok, true, r1.errors.join('|'))
      const tip1 = out(f.R, ['rev-parse', BR])
      const sib = commitEdit(f.R, tip1, tip1, { 'src/multi.txt': 'child-l1\nl2\nl3\nl4\nl5\nl6\nl7\nsibling-l8\n', 'README.md': 'sib\n', 'src/sib.js': 'sib\n' }, 'sibling edit')
      git(f.R, ['update-ref', `refs/heads/${BR}`, sib])
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v1\n')
      rmSync(join(f.wtPath, 'src', 'lib.js'), { force: true })
      writeFileSync(join(f.wtPath, 'src', 'old.js'), 'old\n')
      writeFileSync(join(f.wtPath, 'src', 'new2.js'), 'new2\n')
      writeFileSync(join(f.wtPath, 'src', 'multi.txt'), baseMulti)
      writeOwnF(f, { ...readOwnF(f), roundSeq: 2, deliveryRoundId: 'r2-abcdef13' })
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, r2.errors.join('|'))
      assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'app v1')
      assert.equal(out(f.R, ['show', `${BR}:src/multi.txt`]), 'l1\nl2\nl3\nl4\nl5\nl6\nl7\nsibling-l8', '非冲突兄弟同文件行保留且本子包撤销生效')
      assert.equal(out(f.R, ['show', `${BR}:README.md`]), 'sib', '兄弟其他文件保留')
      assert.equal(out(f.R, ['show', `${BR}:src/sib.js`]), 'sib', '兄弟新增文件保留')
      assert.equal(git(f.R, ['cat-file', '-e', `${BR}:src/lib.js`], { allowFail: true }).status !== 0, true)
    } finally { f.cleanup() }
  }
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r1.ok, true, r1.errors.join('|'))
      const tip1 = out(f.R, ['rev-parse', BR])
      const sib = commitEdit(f.R, tip1, tip1, { 'src/app.js': 'sibling app\n' }, 'sibling conflict')
      git(f.R, ['update-ref', `refs/heads/${BR}`, sib])
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v1\n')
      rmSync(join(f.wtPath, 'src', 'lib.js'), { force: true })
      writeFileSync(join(f.wtPath, 'src', 'old.js'), 'old\n')
      writeFileSync(join(f.wtPath, 'src', 'new2.js'), 'new2\n')
      writeOwnF(f, { ...readOwnF(f), roundSeq: 2, deliveryRoundId: 'r2-abcdef13' })
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, false)
      assert.equal(r2.error, 'target_branch_apply_conflict')
      assert.ok(r2.conflicts.includes('src/app.js'), JSON.stringify(r2.conflicts))
      assert.equal(out(f.R, ['rev-parse', BR]), sib, '冲突零写')
      assert.equal(readMbF(f).branches[0].integrated[0].deliveryRoundId, 'r1-abcdef12', '账本仍 r1')
    } finally { f.cleanup() }
  }
})

test('task-17 sync-base 后返修 / 崩溃恢复交付集合 / priorRounds 回退链', async () => {
  // sync-base 后返修
  {
    const { WorktreeManager } = await import('../src/worktree.js')
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r1.ok, true, r1.errors.join('|'))
      const tip1 = out(f.R, ['rev-parse', BR])
      const sib = commitEdit(f.R, tip1, tip1, { 'src/sib.txt': 'sib\n' }, 'sibling after r1')
      git(f.R, ['update-ref', `refs/heads/${BR}`, sib])
      const wm = new WorktreeManager({ cwd: f.R })
      const sr = wm.syncBase(CHILD, { from: BR })
      assert.equal(sr.merged, true, JSON.stringify(sr))
      // 同步后返修：恢复 app.js/old.js、删 lib.js、加 new2.js
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v1\n')
      rmSync(join(f.wtPath, 'src', 'lib.js'), { force: true })
      writeFileSync(join(f.wtPath, 'src', 'old.js'), 'old\n')
      writeFileSync(join(f.wtPath, 'src', 'new2.js'), 'new2\n')
      writeOwnF(f, { ...readOwnF(f), roundSeq: 2, deliveryRoundId: 'r2-abcdef13' })
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, r2.errors.join('|'))
      assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'app v1')
      assert.equal(git(f.R, ['cat-file', '-e', `${BR}:src/lib.js`], { allowFail: true }).status !== 0, true)
      assert.equal(out(f.R, ['show', `${BR}:src/old.js`]), 'old')
      assert.equal(out(f.R, ['show', `${BR}:src/sib.txt`]), 'sib', '兄弟文件保留')
    } finally { f.cleanup() }
  }
  // 崩溃恢复：r2 反向后账本写失败 → 重跑 apply 走双锚恢复补写，交付集合与候选 A/D/M 一致
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r1.ok, true, r1.errors.join('|'))
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v1\n')
      rmSync(join(f.wtPath, 'src', 'lib.js'), { force: true })
      writeFileSync(join(f.wtPath, 'src', 'old.js'), 'old\n')
      writeFileSync(join(f.wtPath, 'src', 'new2.js'), 'new2\n')
      writeOwnF(f, { ...readOwnF(f), roundSeq: 2, deliveryRoundId: 'r2-abcdef13' })
      const fail = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: { ...f.ctx, testHooks: { writeMasterBranch: () => { const e = new Error('disk full'); e.code = 'EIO'; throw e } } } })
      assert.equal(fail.ok, false); assert.equal(fail.error, 'integrated_ledger_write_failed')
      const r2commit = fail.commit; assert.ok(r2commit)
      assert.equal(readMbF(f).branches[0].integrated[0].deliveryRoundId, 'r1-abcdef12', '账本仍是 r1')
      const rec = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(rec.ok, true, rec.errors.join('|'))
      assert.equal(rec.noop, 'recovered_ledger')
      assert.equal(rec.commit, r2commit)
      assert.equal(rec.integrated.recovered, true)
      assert.equal(rec.integrated.priorRounds[0].deliveryRoundId, 'r1-abcdef12')
    } finally { f.cleanup() }
  }
  // priorRounds 回退链：revert-child 同时回退 r2 反向提交与 r1 旧提交
  {
    const { revertChild } = await import('../src/master-lifecycle-ops.js')
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r1.ok, true, r1.errors.join('|'))
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v1\n')
      rmSync(join(f.wtPath, 'src', 'lib.js'), { force: true })
      writeFileSync(join(f.wtPath, 'src', 'old.js'), 'old\n')
      writeFileSync(join(f.wtPath, 'src', 'new2.js'), 'new2\n')
      writeOwnF(f, { ...readOwnF(f), roundSeq: 2, deliveryRoundId: 'r2-abcdef13' })
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, r2.errors.join('|'))
      const rev = await revertChild({ cwd: f.R, specBase: f.specBase, parentId: PARENT, childId: 'C', repoKey: 'main', expectRound: 'r2-abcdef13' })
      assert.equal(rev.ok, true, rev.errors ? rev.errors.join('|') : JSON.stringify(rev))
      assert.equal(rev.revertedRounds, 2)
      assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'app v1', 'r1+r2 全部撤回后回到基线')
      assert.equal(git(f.R, ['cat-file', '-e', `${BR}:src/new2.js`], { allowFail: true }).status !== 0, true)
      assert.equal(git(f.R, ['cat-file', '-e', `${BR}:src/lib.js`], { allowFail: true }).status !== 0, true)
      assert.equal(out(f.R, ['show', `${BR}:src/old.js`]), 'old')
    } finally { f.cleanup() }
  }
  // 中间 empty 轮（ledger 链 r3 当前 ← r2 empty ← r1 真实）：patchBase 回溯最近真实 commit，保留 empty 标志
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r1.ok, true, r1.errors.join('|'))
      const r1rec = readMbF(f).branches[0].integrated[0]
      const mb = readMbF(f)
      mb.branches[0].integrated = [{
        childId: 'C', deliveryRoundId: 'r2-abcdef13', repo: 'main', commit: null, empty: true, at: 't2',
        priorRounds: [{ deliveryRoundId: 'r1-abcdef12', commit: r1rec.commit, at: 't1' }],
      }]
      mb.branches[0].tip = r1rec.commit
      writeMbF(f, mb)
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v1\n')
      rmSync(join(f.wtPath, 'src', 'lib.js'), { force: true })
      writeFileSync(join(f.wtPath, 'src', 'old.js'), 'old\n')
      writeOwnF(f, { ...readOwnF(f), roundSeq: 3, deliveryRoundId: 'r3-abcdef14' })
      const r3 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r3.ok, true, r3.errors.join('|'))
      assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'app v1')
      assert.equal(git(f.R, ['cat-file', '-e', `${BR}:src/lib.js`], { allowFail: true }).status !== 0, true)
      assert.equal(out(f.R, ['show', `${BR}:src/old.js`]), 'old')
      const int = readMbF(f).branches[0].integrated[0]
      assert.equal(int.deliveryRoundId, 'r3-abcdef14')
      assert.equal(int.priorRounds[0].deliveryRoundId, 'r2-abcdef13')
      assert.equal(int.priorRounds[0].empty, true)
      assert.equal(int.priorRounds[1].deliveryRoundId, 'r1-abcdef12')
    } finally { f.cleanup() }
  }
  // 历史 commit 路径读取失败必须 fail-closed（不静默用不完整候选集）
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r1.ok, true, r1.errors.join('|'))
      const tip = out(f.R, ['rev-parse', BR])
      const mb = readMbF(f)
      mb.branches[0].integrated[0].priorRounds = [{ deliveryRoundId: 'r0-abcdef11', commit: '0'.repeat(40), at: 't0' }]
      writeMbF(f, mb)
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v1\n')
      writeOwnF(f, { ...readOwnF(f), roundSeq: 2, deliveryRoundId: 'r2-abcdef13' })
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, false)
      assert.equal(r2.error, 'integrated_history_unreadable')
      assert.equal(out(f.R, ['rev-parse', BR]), tip, '历史不可读零写')
      assert.equal(readMbF(f).branches[0].integrated[0].deliveryRoundId, 'r1-abcdef12')
    } finally { f.cleanup() }
  }
})

test('r4 task-21 零交付证据矩阵：声明交付（表格/列表/前缀/特殊路径/模块文档）一律拒绝，显式无/纯规范交付放行，缺失/空白/无法解析拒绝', async () => {
  const cases = [
    // ── 拒绝：声明了交付路径（外部复现形态）──
    { name: '表格声明 src/app.js（外部复现）', reason: 'declares_changes', design: ['# d', '', '## 文件变更清单', '', '| 操作 | 文件路径 | 说明 |', '| --- | --- | --- |', '| 修改 | src/app.js | 零 diff 误判探针 |', '', '## 接口定义', '', '无', ''].join('\n'), path: 'src/app.js' },
    { name: '列表 - 声明', reason: 'declares_changes', design: '## 文件变更清单\n\n- src/a.js\n- `src/b.js`（新增）\n', path: 'src/a.js' },
    { name: '列表 * 声明', reason: 'declares_changes', design: '## 文件变更清单\n\n* src/star.js\n', path: 'src/star.js' },
    { name: 'NEW/MOD/DEL/REN 前缀', reason: 'declares_changes', design: '## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 新增 | NEW:src/new.js | a |\n| 修改 | MOD:src/mod.js | b |\n| 删除 | DEL:src/del.js | c |\n| 重命名 | REN:src/ren.js | d |\n', path: 'src/new.js' },
    { name: '特殊路径（空格/中文/括号注记/反引号）', reason: 'declares_changes', design: '## 文件变更清单\n\n- `src/my file.js`\n- src/中文目录/入口.js\n- src/note.js（说明文字）\n', path: 'src/my file.js' },
    { name: '多行表格含空行', reason: 'declares_changes', design: '## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n\n\n| 修改 | src/x.js | a |\n\n| 新增 | src/y.js | b |\n', path: 'src/x.js' },
    { name: '模块文档 .sillyspec/docs 声明', reason: 'declares_changes', design: '## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 | .sillyspec/docs/sillyspec/modules/worktree.md | x |\n', path: '.sillyspec/docs/sillyspec/modules/worktree.md' },
    { name: '分类列表子段声明', reason: 'declares_changes', design: '## 文件变更清单\n\n### 修改文件\n\n- src/sub.js\n', path: 'src/sub.js' },
    // ── 拒绝：独立审查 B-1/P1-2 补充（表格数据行被丢弃但其他列含路径样 token / exclude 泄漏 / 多节）──
    { name: '路径落操作列（漏写操作格）', reason: 'change_list_unparseable', design: '## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| src/util.js | — | 漏写操作列 |\n', path: 'src/util.js' },
    { name: '路径格留空、说明列含路径', reason: 'change_list_unparseable', design: '## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 |  | 见 src/app.js |\n', path: 'src/app.js' },
    { name: '路径格占位无、说明列含路径', reason: 'change_list_unparseable', design: '## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 | 无 | 另改 src/app.js（顺带） |\n', path: 'src/app.js' },
    { name: '设施路径行、说明列含交付路径', reason: 'change_list_unparseable', design: '## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 | .sillyspec/changes/x/design.md | 同时改 src/app.js |\n', path: 'src/app.js' },
    { name: '列错位（操作词落路径列）', reason: 'change_list_unparseable', design: '## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 | 新增 | src/app.js |\n', path: 'src/app.js' },
    { name: '数据行多一列序号（整体右移）', reason: 'change_list_unparseable', design: '## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 1 | 修改 | src/app.js |\n', path: 'src/app.js' },
    { name: '排除子段后紧接真实变更表（exclude 泄漏）', reason: 'change_list_unparseable', design: '## 文件变更清单\n\n### 不修改文件\n\n- src/keep.js\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 | src/app.js | 本轮实际修改 |\n', path: 'src/app.js' },
    { name: '多个「文件变更清单」节', reason: 'change_list_unparseable', design: '# d' + '\n' + '\n## 文件变更清单\n\n无\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 | src/app.js | x |\n' },
    { name: '「无论」开头不是显式无', reason: 'change_list_unparseable', design: '## 文件变更清单\n\n无论本轮如何，都改 src/app.js\n', path: 'src/app.js' },
    // ── 放行：显式无的散文形态（独立审查 P2-2）──
    { name: '显式无 + 仅设施路径', ok: true, design: '## 文件变更清单\n\n无（本轮仅同步 .sillyspec/changes/x/design.md，无代码交付）\n' },
    { name: '显式无 + 目录样 token', ok: true, design: '## 文件变更清单\n\n无代码改动（src/ 目录本轮不动）\n' },
    { name: '模板注释示例行 + 无', ok: true, design: '## 文件变更清单\n\n<!-- 示例行（替换为实际清单后删除本注释）：| 新增 | NEW:src/xxx/NewFile.java | 说明 | -->\n\n无\n' },
    { name: '无代码改动 + 引用证据文件', ok: true, design: '## 文件变更清单\n\n本轮无代码改动，详见 close-receipt.md\n' },
    // ── 拒绝：无法确定交付面 ──
    { name: '无表头表格', reason: 'change_list_unparseable', design: '## 文件变更清单\n\n| 修改 | src/app.js | 说明 |\n| 新增 | src/b.js | y |\n' },
    { name: '编号列表', reason: 'change_list_unparseable', design: '## 文件变更清单\n\n1. src/num.js\n2. src/num2.js\n' },
    { name: '散文行含路径', reason: 'change_list_unparseable', design: '## 文件变更清单\n\n本轮涉及 src/prose.js（见上文）\n' },
    { name: '节空白', reason: 'change_list_empty', design: '# d\n\n## 文件变更清单\n\n\n\n## 接口定义\n\n无\n' },
    { name: '节缺失', reason: 'change_list_missing', design: '# d\n\n## 背景与目标\n\n无\n' },
    { name: 'design 缺失', reason: 'design_missing', design: null },
    // ── 放行：显式无 / 占位 / 纯规范交付 ──
    { name: '显式「无」', ok: true, design: '# design\n\n## 文件变更清单\n\n无\n' },
    { name: '占位行表格', ok: true, design: '## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| — | — | 本轮零交付 |\n' },
    { name: '纯规范交付（仅 .sillyspec/changes 路径）', ok: true, design: '## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 | .sillyspec/changes/2026-12-16-t2-child/design.md | 规范修订 |\n' },
    { name: '排除子段 + 显式无', ok: true, design: '## 文件变更清单\n\n### 不修改文件\n\n- src/keep.js\n\n### 其他\n\n无\n' },
  ]
  for (const c of cases) {
    const f = fixture({ noDeliver: true })
    try {
      if (c.design !== null) writeFileSync(join(f.childDir, 'design.md'), c.design)
      writeFileSync(join(f.childDir, 'change-patch.json'), '{}')
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      const mb = readMbF(f)
      if (c.ok) {
        assert.equal(r.ok, true, `[${c.name}] 应放行：${(r.errors || []).join('|')}`)
        assert.equal(r.noop, 'empty_delivery', `[${c.name}] noop`)
        assert.equal(mb.branches[0].integrated.length, 1, `[${c.name}] integrated 写入 empty`)
        assert.equal(mb.branches[0].integrated[0].empty, true, `[${c.name}] empty:true`)
      } else {
        assert.equal(r.ok, false, `[${c.name}] 应拒绝`)
        assert.equal(r.error, 'zero_diff_no_evidence', `[${c.name}] error`)
        assert.ok(r.errors[0].includes(c.reason), `[${c.name}] 回执含 reason ${c.reason}（实际 ${r.errors[0]}）`)
        if (c.path) assert.ok(r.errors[0].includes(c.path), `[${c.name}] 回执含声明路径样本 ${c.path}（实际 ${r.errors[0]}）`)
        assert.equal(mb.branches[0].integrated.length, 0, `[${c.name}] integrated 零写`)
        assert.equal(out(f.R, ['rev-parse', BR]), f.base, `[${c.name}] 分支零写`)
        assert.equal(existsSync(join(f.childDir, 'apply-manifest.json')), false, `[${c.name}] manifest 不写`)
        // --check-only 同口径（P3 预检与真实 apply 分类一致）
        const rc = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx, checkOnly: true })
        assert.equal(rc.ok, false, `[${c.name}] check-only 同拒`)
        assert.equal(rc.error, 'zero_diff_no_evidence', `[${c.name}] check-only error`)
      }
    } finally { f.cleanup() }
  }
  // 证据缺失：显式无但无 close-receipt/change-patch → evidence_missing
  const f = fixture({ noDeliver: true })
  try {
    writeFileSync(join(f.childDir, 'design.md'), '## 文件变更清单\n\n无\n')
    const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r.ok, false); assert.equal(r.error, 'zero_diff_no_evidence'); assert.ok(r.errors[0].includes('evidence_missing'), r.errors[0])
    assert.equal(readMbF(f).branches[0].integrated.length, 0)
  } finally { f.cleanup() }
})

// ── r8（D-032@v1 ④ / FR-17 ③）：同内容重新交付的轮次复用证据（r6 已知边界①同内容形态关闭）──

const issueR2 = (f) => writeOwnF(f, { ...readOwnF(f), deliveryRoundId: 'r2-abcdef22', roundSeq: 2, roundState: 'delivered' })

test('r8 同内容重新交付：r2 同内容 → apply noop reused_content 当前条目（commit=上一轮载体，reusedFrom 留痕，集成分支零新提交）', async () => {
  const f = fixture()
  try {
    const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r1.ok, true, r1.errors.join(' | '))
    issueR2(f) // 签发 r2，worktree 内容不变（同内容重交付）
    const tipBefore = out(f.R, ['rev-parse', BR])
    const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r2.ok, true, JSON.stringify({ code: r2.error, errors: r2.errors }))
    assert.equal(r2.noop, 'reused_content')
    assert.equal(r2.commit, r1.commit, '复用记录 commit = 上一轮载体（内容真正所在）')
    assert.deepEqual(r2.reusedFrom, { deliveryRoundId: 'r1-abcdef12', commit: r1.commit })
    assert.equal(out(f.R, ['rev-parse', BR]), tipBefore, '集成分支零新提交')
    const cur = readMbF(f).branches[0].integrated.find((i) => i.deliveryRoundId === 'r2-abcdef22')
    assert.ok(cur, '当前条目 r2 在场')
    assert.equal(cur.commit, r1.commit); assert.equal(cur.reusedContent, true)
    assert.deepEqual(cur.reusedFrom, { deliveryRoundId: 'r1-abcdef12', commit: r1.commit })
    assert.deepEqual(cur.priorRounds.map((p) => p.deliveryRoundId), ['r1-abcdef12'], 'r1 累积进 priorRounds（既有 upsert 语义）')
    const m = JSON.parse(readFileSync(join(f.childDir, 'apply-manifest.json'), 'utf8'))
    assert.equal(m.deliveryRoundId, 'r2-abcdef22', 'apply-manifest 登记当前轮次')
    // 自审返修：files/deleted 按载体提交变更集派生（doctor 以此为「apply 指纹面」——曾写空）
    assert.deepEqual([...m.files.map((x) => x.path)].sort(), ['src/app.js', 'src/lib.js'], 'files = 载体 A/M 路径')
    assert.deepEqual(m.deleted, ['src/old.js'], 'deleted = 载体删除面')
    const carrierBlob = createHash('sha256').update(git(f.R, ['show', `${r1.commit}:src/app.js`], { extra: { encoding: 'buffer' } }).stdout).digest('hex')
    assert.equal(m.files.find((x) => x.path === 'src/app.js').sha256, carrierBlob, 'files[].sha256 = 载体 blob 原始字节（与正常 apply 同基）')
    assert.equal(m.branchTip, r1.commit)
    // 再跑一次：同轮次幂等 already_integrated（integrated 已有 r2 条目）
    const r3 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r3.ok, true); assert.equal(r3.noop, 'already_integrated')
  } finally { f.cleanup() }
})

test('r8 同内容复用边界：内容非本子包交付（无上一轮载体）保持 integrated_commit_unresolved fail-closed；内容不符/删除面走正常 apply', async () => {
  // ① 无上一轮载体：集成分支已有同内容但 integrated 无本子包记录 → 不得写复用记录
  {
    const f = fixture()
    try {
      await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      const mb = readMbF(f); mb.branches[0].integrated = []; writeMbF(f, mb) // 模拟「内容非本子包交付」：账本无本子包上一轮
      issueR2(f)
      const tipBefore = out(f.R, ['rev-parse', BR])
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r.ok, false); assert.equal(r.error, 'integrated_commit_unresolved')
      assert.equal(out(f.R, ['rev-parse', BR]), tipBefore, '零推进')
      assert.equal(readMbF(f).branches[0].integrated.length, 0, '不写复用记录')
    } finally { f.cleanup() }
  }
  // ② 内容不符（r2 改 app.js）→ 正常 apply 新提交
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      issueR2(f)
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v3\n'); git(f.wtPath, ['commit', '-qam', 'r2 edit'])
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, r2.errors.join(' | ')); assert.equal(r2.noop, undefined)
      assert.notEqual(r2.commit, r1.commit, '新提交')
      assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'app v3')
      const cur = readMbF(f).branches[0].integrated.find((i) => i.deliveryRoundId === 'r2-abcdef22')
      assert.equal(cur.commit, r2.commit); assert.equal(cur.reusedContent, undefined)
    } finally { f.cleanup() }
  }
  // ③ 删除面（r2 删除 r1 新增的 lib.js）→ 不属复用（tip 有、worktree 无）→ 正常 apply 删除
  {
    const f = fixture()
    try {
      await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      issueR2(f)
      rmSync(join(f.wtPath, 'src', 'lib.js')); git(f.wtPath, ['commit', '-qam', 'r2 delete lib'])
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, r2.errors.join(' | ')); assert.equal(r2.noop, undefined)
      assert.equal(git(f.R, ['show', `${BR}:src/lib.js`], { allowFail: true }).status !== 0, true, 'lib.js 已从集成分支删除')
    } finally { f.cleanup() }
  }
})

test('r8 审查返修 P2-2 形态 A 后代基线：worktree 基于含兄弟提交的集成分支 tip 重建（sync-children-bases 形态）→ 同内容重交付仍识别 reused_content；兄弟改过子包路径 → 不复用', async () => {
  // ① 兄弟提交未触及子包路径 → 载体核验通过 → 复用
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r1.ok, true, r1.errors.join(' | '))
      // 兄弟提交落在载体之上（含兄弟内容的 tip），子包 worktree 自该 tip 重建（零 diff 相对基线）
      const tipWithSibling = commitEdit(f.R, r1.commit, r1.commit, { 'sibling.txt': 'sib\n' }, 'sibling commit')
      git(f.R, ['update-ref', `refs/heads/${BR}`, tipWithSibling, r1.commit])
      const mb = readMbF(f); mb.branches[0].tip = tipWithSibling; writeMbF(f, mb)
      spawnSync('git', ['-C', f.R, 'worktree', 'remove', '--force', f.wtPath])
      git(f.R, ['worktree', 'add', '-q', '-b', `sillyspec/${CHILD}-r2`, f.wtPath, tipWithSibling])
      writeFileSync(join(f.wtPath, 'meta.json'), JSON.stringify({ changeName: CHILD, worktreePath: f.wtPath, branch: `sillyspec/${CHILD}-r2`, baseBranch: 'main', baseHash: tipWithSibling, baselineCommit: null, actualBaseHash: tipWithSibling, mode: 'worktree', createdAt: 'x' }))
      issueR2(f)
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, JSON.stringify({ code: r2.error, errors: r2.errors }))
      assert.equal(r2.noop, 'reused_content', '后代基线形态（patchBase=deliverableBase）经载体内容核验识别复用')
      assert.equal(r2.commit, r1.commit)
      assert.equal(out(f.R, ['rev-parse', BR]), tipWithSibling, '集成分支零新提交')
    } finally { f.cleanup() }
  }
  // ② 兄弟改过子包路径（基线树内容 ≠ 载体内容）→ 载体核验不通过 → 不复用（零交付四分类 fail-closed）
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r1.ok, true)
      const tipWithSibling = commitEdit(f.R, r1.commit, r1.commit, { 'src/app.js': 'sibling touched\n' }, 'sibling touches child path')
      git(f.R, ['update-ref', `refs/heads/${BR}`, tipWithSibling, r1.commit])
      const mb = readMbF(f); mb.branches[0].tip = tipWithSibling; writeMbF(f, mb)
      spawnSync('git', ['-C', f.R, 'worktree', 'remove', '--force', f.wtPath])
      git(f.R, ['worktree', 'add', '-q', '-b', `sillyspec/${CHILD}-r2b`, f.wtPath, tipWithSibling])
      writeFileSync(join(f.wtPath, 'meta.json'), JSON.stringify({ changeName: CHILD, worktreePath: f.wtPath, branch: `sillyspec/${CHILD}-r2b`, baseBranch: 'main', baseHash: tipWithSibling, baselineCommit: null, actualBaseHash: tipWithSibling, mode: 'worktree', createdAt: 'x' }))
      issueR2(f)
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.notEqual(r2.noop, 'reused_content', '兄弟改过子包路径：基线零 diff ≠ 内容同载体，不得写复用记录')
      assert.ok((r2.warnings || []).some((w) => w.startsWith('same_content_reuse_rejected:carrier_mismatch')), 'r9 D-039 ④：载体不符落零交付四分类前达意提示——' + JSON.stringify(r2.warnings))
      assert.equal(readMbF(f).branches[0].integrated.some((i) => i.deliveryRoundId === 'r2-abcdef22'), false)
    } finally { f.cleanup() }
  }
})

// ── r9（D-034@v1 / FR-18 ①）：复用识别按当前 tip 实际交付内容核验——独立复现 .runtime/logs/r9-repro.log P0-1 ──

/** 在集成分支当前 tip 之上追加兄弟提交（对象库造，不动 worktree）。 */
function siblingOnBranch(f, edits, message) {
  const tip = out(f.R, ['rev-parse', BR])
  const c = commitEdit(f.R, tip, tip, edits, message)
  git(f.R, ['update-ref', `refs/heads/${BR}`, c, tip])
  const mb = readMbF(f); mb.branches[0].tip = c; writeMbF(f, mb)
  return c
}

test('r9 复用按 tip 核验：兄弟改同文件后 A 同内容 r2 → target_branch_apply_conflict 零写（非 reused）；兄弟无关文件 → 复用', async () => {
  // ① 兄弟改 A 的文件（真实内容冲突：A 工作树仍是 r1 内容，tip 已是兄弟内容）
  {
    const f = fixture()
    try {
      await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      siblingOnBranch(f, { 'src/app.js': 'sibling edits A file\n' }, 'sibling B edits app.js')
      issueR2(f) // A 工作树不变（app.js = 'app v2'）
      const tipBefore = out(f.R, ['rev-parse', BR])
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, false, '兄弟改同文件 → 不得静默复用（A 的内容不在 tip 上）')
      assert.equal(r2.error, 'target_branch_apply_conflict', JSON.stringify({ code: r2.error, noop: r2.noop }))
      assert.notEqual(r2.noop, 'reused_content')
      assert.equal(out(f.R, ['rev-parse', BR]), tipBefore, '零写：集成分支不动')
      assert.equal(readMbF(f).branches[0].integrated.some((i) => i.deliveryRoundId === 'r2-abcdef22'), false, '不写复用记录')
      assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'sibling edits A file', '兄弟交付不被覆盖')
      // --check-only 同源：同样报 conflict 且不写
      const rc = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx, checkOnly: true })
      assert.equal(rc.ok, false); assert.equal(rc.error, 'target_branch_apply_conflict', '--check-only 与正式 apply 同判定')
    } finally { f.cleanup() }
  }
  // ①b 混合差异：兄弟改 A 的 app.js 且删 A 的 lib.js → 整体 conflict 零写（不部分恢复 lib.js；解决冲突后重跑再恢复）
  {
    const f = fixture()
    try {
      await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      siblingOnBranch(f, { 'src/app.js': 'sibling edits A file\n', 'src/lib.js': null }, 'sibling edits app.js and deletes lib.js')
      issueR2(f)
      const tipBefore = out(f.R, ['rev-parse', BR])
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, false); assert.equal(r2.error, 'target_branch_apply_conflict')
      assert.deepEqual(r2.conflicts, ['src/app.js'])
      assert.equal(out(f.R, ['rev-parse', BR]), tipBefore, '零写')
      assert.equal(git(f.R, ['show', `${BR}:src/lib.js`], { allowFail: true }).status !== 0, true, '冲突未解决前不部分恢复 lib.js')
      assert.equal(readMbF(f).branches[0].integrated.some((i) => i.deliveryRoundId === 'r2-abcdef22'), false)
    } finally { f.cleanup() }
  }
  // ② 兄弟改无关文件 → A 路径在 tip 上 == worktree → 复用（合法非冲突兄弟修改保留）
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      const sib = siblingOnBranch(f, { 'sibling-only.txt': 'sib\n' }, 'sibling unrelated')
      issueR2(f)
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, r2.errors.join(' | '))
      assert.equal(r2.noop, 'reused_content', '无关兄弟修改不阻断复用')
      assert.equal(r2.commit, r1.commit)
      assert.equal(out(f.R, ['rev-parse', BR]), sib, '集成分支零新提交（兄弟提交保留）')
      assert.equal(out(f.R, ['show', `${BR}:sibling-only.txt`]), 'sib')
    } finally { f.cleanup() }
  }
})

test('r9 复用边界：兄弟删 A 的文件 → 真实 apply 新增恢复；兄弟加回 A 删的文件 → 真实 apply 删除；同步后工作树按 tip 核验', async () => {
  // ① 兄弟删了 A r1 新增的 lib.js（A 工作树仍有）→ 不得复用，相对 tip 重算为新增 → 干净落回
  {
    const f = fixture()
    try {
      await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      siblingOnBranch(f, { 'src/lib.js': null }, 'sibling deletes lib.js')
      issueR2(f)
      // --check-only 同源：存在性差异同样不走复用——预告为可 apply（新增 lib.js）且零写
      const rc = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx, checkOnly: true })
      assert.equal(rc.ok, true, rc.errors.join(' | ')); assert.notEqual(rc.noop, 'reused_content')
      assert.deepEqual(rc.changedFiles, ['src/lib.js'], '预检交付面 = 相对 tip 重算的新增')
      assert.equal(git(f.R, ['show', `${BR}:src/lib.js`], { allowFail: true }).status !== 0, true, '预检零写')
      assert.equal(readMbF(f).branches[0].integrated.some((i) => i.deliveryRoundId === 'r2-abcdef22'), false, '预检不写账本')
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, r2.errors.join(' | '))
      assert.notEqual(r2.noop, 'reused_content', 'tip 上没有 A 的 lib.js → 不是同内容')
      assert.equal(out(f.R, ['show', `${BR}:src/lib.js`]), 'lib', 'A 的交付经真实 apply 恢复')
      const cur = readMbF(f).branches[0].integrated.find((i) => i.deliveryRoundId === 'r2-abcdef22')
      assert.ok(cur && cur.commit !== undefined && !cur.reusedContent, '真实 apply 产物（非复用记录）')
    } finally { f.cleanup() }
  }
  // ② 兄弟加回 A r1 删除的 old.js（A 工作树无该文件）→ 不得复用，相对 tip 重算为删除
  {
    const f = fixture()
    try {
      await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      siblingOnBranch(f, { 'src/old.js': 'revived by sibling\n' }, 'sibling revives old.js')
      issueR2(f)
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, r2.errors.join(' | '))
      assert.notEqual(r2.noop, 'reused_content')
      assert.equal(git(f.R, ['show', `${BR}:src/old.js`], { allowFail: true }).status !== 0, true, 'A 的删除经真实 apply 落回')
    } finally { f.cleanup() }
  }
  // ③ 同步后工作树（r8 P2-2 迁移）：worktree 基于含载体+兄弟（未改子包路径）的 tip 重建 → 复用
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      const tipWithSibling = commitEdit(f.R, r1.commit, r1.commit, { 'sibling.txt': 'sib\n' }, 'sibling commit')
      git(f.R, ['update-ref', `refs/heads/${BR}`, tipWithSibling, r1.commit])
      const mb = readMbF(f); mb.branches[0].tip = tipWithSibling; writeMbF(f, mb)
      spawnSync('git', ['-C', f.R, 'worktree', 'remove', '--force', f.wtPath])
      git(f.R, ['worktree', 'add', '-q', '-b', `sillyspec/${CHILD}-r2`, f.wtPath, tipWithSibling])
      writeFileSync(join(f.wtPath, 'meta.json'), JSON.stringify({ changeName: CHILD, worktreePath: f.wtPath, branch: `sillyspec/${CHILD}-r2`, baseBranch: 'main', baseHash: tipWithSibling, baselineCommit: null, actualBaseHash: tipWithSibling, mode: 'worktree', createdAt: 'x' }))
      issueR2(f)
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, JSON.stringify({ code: r2.error, errors: r2.errors }))
      assert.equal(r2.noop, 'reused_content', '同步后工作树：A 路径在 tip 上 == worktree → 复用')
      assert.equal(r2.commit, r1.commit)
    } finally { f.cleanup() }
  }
})

// ── r9 独立对抗审查返修 P2-1（D-039 ④ advisory）：非零 diff 轮次，上一轮载体路径在 tip 上被兄弟改动且不在本轮交付集 ──

test('r9 审查返修 P2-1 advisory：兄弟改 A 上一轮路径且本轮有其他 delta → apply 照常落本轮交付集（不恢复、不覆盖兄弟），warnings 列 prior_round_path_drifted_on_tip', async () => {
  const f = fixture()
  try {
    await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    siblingOnBranch(f, { 'src/lib.js': 'sibling edits lib\n' }, 'sibling edits lib.js')
    issueR2(f)
    writeFileSync(join(f.wtPath, 'u.js'), 'u\n'); git(f.wtPath, ['add', 'u.js']); git(f.wtPath, ['commit', '-qm', 'r2 add u.js'])
    const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r2.ok, true, r2.errors.join(' | '))
    assert.deepEqual(r2.changedFiles, ['u.js'], '本轮交付集只含本轮变更（标准合并语义）')
    assert.equal(out(f.R, ['show', `${BR}:u.js`]), 'u')
    assert.equal(out(f.R, ['show', `${BR}:src/lib.js`]), 'sibling edits lib', '兄弟对 A 上一轮路径的改动保留（本轮未触碰不恢复、不覆盖）')
    assert.ok((r2.warnings || []).some((w) => w.startsWith('prior_round_path_drifted_on_tip:src/lib.js')), 'advisory 留痕：' + JSON.stringify(r2.warnings))
    assert.equal((r2.warnings || []).some((w) => w.startsWith('prior_round_path_drifted_on_tip:src/app.js')), false, '未漂移路径不告警')
  } finally { f.cleanup() }
})

// ── r9 独立对抗审查返修 P1-2：多仓同名集成分支记录——apply --repo <非首仓> 须读写归属仓记录 ──

test('r9 审查返修 P1-2：两仓同名集成分支记录，跨仓 worktree apply --repo other → integrated 写进 other 记录（非首条 main）；幂等重跑命中正确记录', async () => {
  const T = mkdtempSync(join(tmpdir(), 't2-tapply-x-'))
  const R = join(T, 'main'); const R2 = join(T, 'other')
  const init = (d) => { spawnSync('git', ['init', '-q', '-b', 'main', d], { encoding: 'utf8' }); git(d, ['config', 'user.email', 't@t']); git(d, ['config', 'user.name', 't']); git(d, ['config', 'core.autocrlf', 'false']) }
  init(R); init(R2)
  mkdirSync(join(R, 'src')); writeFileSync(join(R, 'src', 'app.js'), 'app v1\n'); git(R, ['add', '.']); git(R, ['commit', '-qm', 'base'])
  writeFileSync(join(R2, 'o.txt'), 'o0\n'); git(R2, ['add', '.']); git(R2, ['commit', '-qm', 'base'])
  const base = out(R, ['rev-parse', 'HEAD']); const base2 = out(R2, ['rev-parse', 'HEAD'])
  const specBase = join(R, '.sillyspec')
  const parentDir = join(specBase, 'changes', PARENT); const childDir = join(specBase, 'changes', CHILD)
  mkdirSync(join(specBase, '.runtime', 'worktrees'), { recursive: true }); mkdirSync(parentDir, { recursive: true }); mkdirSync(childDir, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), `project: p\nrepos:\n  other: ${R2.replace(/\\/g, '/')}\n`)
  for (const [Rr, b] of [[R, base], [R2, base2]]) { git(Rr, ['branch', BR, b]); git(Rr, ['config', `branch.${BR}.sillyspec-master-parent`, PARENT]) }
  const rec = (repo, b) => ({ repo, name: BR, base: b, tip: b, createdAt: 'x', ownershipConfigKey: `branch.${BR}.sillyspec-master-parent`, baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [], revertedChild: [], lastMerge: null })
  const mbPath = join(parentDir, 'master-branch.json')
  writeFileSync(mbPath, JSON.stringify({ schemaVersion: 1, parent: PARENT, branches: [rec('main', base), rec('other', base2)], lastJoint: null }))
  writeFileSync(join(parentDir, 'master.json'), JSON.stringify({ schemaVersion: 1, project: 'p', parentId: PARENT, maxSeenRevision: 1, active: { revision: 1, project: 'p', parentId: PARENT, digest: 'd', items: [], children: [{ id: 'C', dir: CHILD, required: true }], dependencies: [], contracts: [] }, pending: null, intent: null, history: [] }))
  writeFileSync(join(childDir, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: 'p', parentId: PARENT, childId: 'C', publishedRevision: 1, roundSeq: 1, roundState: 'delivered', deliveryRoundId: 'r1-abcdef12' }))
  // 跨仓 worktree（other）：基于 base2 交付新增 lib.js
  const wtPath = join(specBase, '.runtime', 'worktrees', `${CHILD}--other`)
  git(R2, ['worktree', 'add', '-q', '-b', `sillyspec/${CHILD}`, wtPath, base2])
  writeFileSync(join(wtPath, 'lib.js'), 'lib\n'); git(wtPath, ['add', 'lib.js']); git(wtPath, ['commit', '-qm', 'deliver'])
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({ changeName: CHILD, worktreePath: wtPath, branch: `sillyspec/${CHILD}`, baseBranch: 'main', baseHash: base2, baselineCommit: null, actualBaseHash: base2, mode: 'worktree', createdAt: 'x', isCross: true, repoKey: 'other', crossRepoRoot: R2 }))
  const ctx = { platformOpts: { specRoot: specBase }, repos: new Map(), isMain: () => true }
  const readMb = () => JSON.parse(readFileSync(mbPath, 'utf8'))
  try {
    const rc = await applyToTargetBranch(CHILD, { cwd: R, targetBranch: BR, repoKey: 'other', ctx, checkOnly: true })
    assert.equal(rc.ok, true, rc.errors.join(' | ')); assert.deepEqual(rc.changedFiles, ['lib.js'])
    const r = await applyToTargetBranch(CHILD, { cwd: R, targetBranch: BR, repoKey: 'other', ctx })
    assert.equal(r.ok, true, r.errors.join(' | '))
    assert.equal(out(R2, ['show', `${BR}:lib.js`]), 'lib', 'git 侧落在 other 仓分支')
    const mb = readMb()
    const other = mb.branches.find((b) => b.repo === 'other'); const main = mb.branches.find((b) => b.repo === 'main')
    assert.equal(other.tip, r.commit, 'other 记录 tip 跟进')
    assert.deepEqual(other.integrated.map((i) => [i.childId, i.repo, i.commit]), [['C', 'other', r.commit]], 'integrated 写进归属仓记录')
    assert.equal(main.integrated.length, 0, 'main 记录零写（不得混入他仓 SHA）')
    assert.equal(main.tip, base)
    // 幂等重跑：命中正确记录 → already_integrated（此前命中写错的首条记录，锚核验失配无法自愈）
    const r2 = await applyToTargetBranch(CHILD, { cwd: R, targetBranch: BR, repoKey: 'other', ctx })
    assert.equal(r2.ok, true, r2.errors.join(' | ')); assert.equal(r2.noop, 'already_integrated')
  } finally { try { git(R, ['worktree', 'prune'], { allowFail: true }) } catch { /* ignore */ } try { git(R2, ['worktree', 'prune'], { allowFail: true }) } catch { /* ignore */ } rmSync(T, { recursive: true, force: true }) }
})

// ── r10（D-041@v1 / FR-19 ②，用户裁决方案 A）：形态 B fail-closed——复用证据语义形态 A/B 同一合取 ──
// 独立复现 .runtime/logs/r10-repro-formB.log：兄弟提交承载 A r2 内容 → 形态 B 曾写 reused_content 指向只含 V1 的 A r1 载体 →
// 兄弟 revert/cancel 后 A r2 静默丢失。r10：tip == worktree ∧ 本子包载体 == worktree 缺一不复用 → same_content_no_carrier 零写。

test('r10 形态 B fail-closed：兄弟提交承载 A r2 内容（本子包载体不含）→ apply 拒 same_content_no_carrier 零写（非 reused）；兄弟回退后 A 真实 apply 出路走通', async () => {
  const f = fixture()
  try {
    const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r1.ok, true, r1.errors.join(' | '))
    const X1 = r1.commit
    // 兄弟提交把 A 的交付路径改成 V2（tip 内容 == A 即将交付的内容）
    siblingOnBranch(f, { 'src/app.js': 'shared V2\n' }, 'sibling delivers V2 on A path')
    // A 签 r2，worktree 内容改为与兄弟相同（同步后形态）
    issueR2(f)
    writeFileSync(join(f.wtPath, 'src', 'app.js'), 'shared V2\n'); git(f.wtPath, ['commit', '-qam', 'A r2 = V2'])
    const tipBefore = out(f.R, ['rev-parse', BR])
    const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r2.ok, false, '形态 B 不得复用——本子包上一轮载体 X1 不含本轮内容：' + JSON.stringify({ noop: r2.noop, commit: r2.commit }))
    assert.equal(r2.error, 'same_content_no_carrier')
    assert.notEqual(r2.noop, 'reused_content')
    assert.ok(r2.errors.some((e) => e.includes(X1.slice(0, 8)) || e.includes('invalidate') || e.includes('真实修改')), '文案指路：' + r2.errors.join(' | '))
    assert.equal(out(f.R, ['rev-parse', BR]), tipBefore, '零写：集成分支不动（兄弟交付保留）')
    assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'shared V2')
    assert.equal(readMbF(f).branches[0].integrated.some((i) => i.deliveryRoundId === 'r2-abcdef22'), false, '不写复用记录')
    // 出路：兄弟交付被回退（分支回到 X1）→ A r2 相对 tip 有真实 delta → 真实 apply 落 V2
    git(f.R, ['update-ref', `refs/heads/${BR}`, X1, tipBefore])
    const mb = readMbF(f); mb.branches[0].tip = X1; writeMbF(f, mb)
    const r3 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r3.ok, true, r3.errors.join(' | '))
    assert.equal(r3.noop, undefined, '真实 apply（非复用）')
    assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'shared V2', 'A r2 的交付经真实 apply 落地')
    const cur = readMbF(f).branches[0].integrated.find((i) => i.deliveryRoundId === 'r2-abcdef22')
    assert.ok(cur && cur.commit === r3.commit && !cur.reusedContent, '真实 apply 产物：reusedFrom.commit 真含本轮内容')
  } finally { f.cleanup() }
})

test('r10 形态 B 边界：部分路径与兄弟相同 + 其余有 delta → patch 非 noop 走正常 apply；多轮次同内容复用指向含本轮内容的载体', async () => {
  // ① 部分路径相同：app.js 与兄弟同内容 + 新增 u.js → 正常 apply（不进形态 B）
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      siblingOnBranch(f, { 'src/app.js': 'shared V2\n' }, 'sibling delivers V2 on A path')
      issueR2(f)
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'shared V2\n'); writeFileSync(join(f.wtPath, 'u.js'), 'u\n')
      git(f.wtPath, ['add', '-A']); git(f.wtPath, ['commit', '-qm', 'A r2 = V2 + u.js'])
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, r2.errors.join(' | '))
      assert.equal(r2.noop, undefined, 'patch 非 noop（u.js 新增）→ 真实 apply')
      assert.equal(out(f.R, ['show', `${BR}:u.js`]), 'u')
      assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'shared V2')
      const cur = readMbF(f).branches[0].integrated.find((i) => i.deliveryRoundId === 'r2-abcdef22')
      assert.equal(cur.commit, r2.commit); assert.equal(cur.reusedContent, undefined)
    } finally { f.cleanup() }
  }
  // ② 多轮次：A r2 真实 apply（载体 X2 含 V2）→ 兄弟改无关文件 → A r3 同内容 → 形态 A 复用指向 X2（含 r3 内容）
  {
    const f = fixture()
    try {
      await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      issueR2(f)
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v3\n'); git(f.wtPath, ['commit', '-qam', 'A r2 edit'])
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, r2.errors.join(' | '))
      const X2 = r2.commit
      siblingOnBranch(f, { 'sibling-only.txt': 'sib\n' }, 'sibling unrelated')
      writeOwnF(f, { ...readOwnF(f), deliveryRoundId: 'r3-abcdef33', roundSeq: 3, roundState: 'delivered' })
      const r3 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r3.ok, true, JSON.stringify({ code: r3.error, errors: r3.errors }))
      assert.equal(r3.noop, 'reused_content', 'A 自身同内容（载体 X2 含 r3 内容 ∧ 兄弟未碰 A 路径）→ 复用')
      assert.equal(r3.commit, X2); assert.deepEqual(r3.reusedFrom, { deliveryRoundId: 'r2-abcdef22', commit: X2 })
      assert.equal(out(f.R, ['show', `${X2}:src/app.js`]), 'app v3', 'reusedFrom.commit 真含本轮内容')
    } finally { f.cleanup() }
  }
})

// ── r10 审查返修（task-53 视角 B P0-1）：形态 B 合取须覆盖「载体变更集 ∪ 本轮 delta」——两核验各自覆盖不同子集时并集 ≠ 本轮交付面 ──

test('r10 审查返修 P0-1：delta 落在载体变更集之外且由兄弟承载 → 拒 same_content_no_carrier（曾错绑 reusedFrom=X1 不含 delta）；兄弟改载体路径 → conflict；后代基线载体含 delta 内容 → 仍复用', async () => {
  // ① S1b：A r1 载体变更集 {app.js, lib.js, old.js}；兄弟只改 README.md（A r2 的唯一 delta，不在载体变更集）→ 不得复用
  {
    const f = fixture()
    try {
      await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      siblingOnBranch(f, { 'README.md': 'B-edit\n' }, 'sibling edits README only')
      issueR2(f)
      writeFileSync(join(f.wtPath, 'README.md'), 'B-edit\n'); git(f.wtPath, ['commit', '-qam', 'A r2 README'])
      const tipBefore = out(f.R, ['rev-parse', BR])
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, false, '载体 X1 不含本轮 README delta（README 不在载体变更集）→ 不得复用：' + JSON.stringify({ noop: r2.noop, commit: r2.commit }))
      assert.equal(r2.error, 'same_content_no_carrier')
      assert.equal(out(f.R, ['rev-parse', BR]), tipBefore, '零写')
      assert.equal(readMbF(f).branches[0].integrated.some((i) => i.deliveryRoundId === 'r2-abcdef22'), false, '不写复用记录')
      // --check-only 同源：同报 same_content_no_carrier（预检不得 ok:true 误导）
      const rc = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx, checkOnly: true })
      assert.equal(rc.ok, false, 'check-only 与正式 apply 同判定：' + JSON.stringify({ ok: rc.ok, error: rc.error, changed: rc.changedFiles }))
      assert.equal(rc.error, 'same_content_no_carrier')
    } finally { f.cleanup() }
  }
  // ② 第二面：兄弟同时改载体路径（app.js→V2）且 A r2 delta 仅 README → tip 对载体路径 ≠ worktree → 同形态 A conflict 零写
  {
    const f = fixture()
    try {
      await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      siblingOnBranch(f, { 'README.md': 'B-edit\n', 'src/app.js': 'sibling V2\n' }, 'sibling edits README + carrier path')
      issueR2(f)
      writeFileSync(join(f.wtPath, 'README.md'), 'B-edit\n'); git(f.wtPath, ['commit', '-qam', 'A r2 README'])
      const tipBefore = out(f.R, ['rev-parse', BR])
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, false)
      assert.equal(r2.error, 'target_branch_apply_conflict', 'tip 核验须含载体路径（与形态 A 同口径）：' + JSON.stringify({ code: r2.error, noop: r2.noop }))
      assert.deepEqual(r2.conflicts, ['src/app.js'])
      assert.equal(out(f.R, ['rev-parse', BR]), tipBefore, '零写（兄弟对载体路径的交付保留）')
      assert.equal(out(f.R, ['show', `${BR}:src/app.js`]), 'sibling V2')
    } finally { f.cleanup() }
  }
  // ③ 正例：后代基线——兄弟 S1 改载体路径→tmp，wt 自 S1 tip 重建；兄弟 S2 把载体路径改回 X1 内容，wt 亦为该内容 → 载体含本轮 delta 内容 → 合法复用
  {
    const f = fixture()
    try {
      const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      const s1 = siblingOnBranch(f, { 'src/app.js': 'tmp\n' }, 'S1 edits app.js to tmp')
      spawnSync('git', ['-C', f.R, 'worktree', 'remove', '--force', f.wtPath])
      git(f.R, ['worktree', 'add', '-q', '-b', `sillyspec/${CHILD}-r2`, f.wtPath, s1])
      writeFileSync(join(f.wtPath, 'meta.json'), JSON.stringify({ changeName: CHILD, worktreePath: f.wtPath, branch: `sillyspec/${CHILD}-r2`, baseBranch: 'main', baseHash: s1, baselineCommit: null, actualBaseHash: s1, mode: 'worktree', createdAt: 'x' }))
      siblingOnBranch(f, { 'src/app.js': 'app v2\n' }, 'S2 restores app.js to X1 content')
      writeFileSync(join(f.wtPath, 'src', 'app.js'), 'app v2\n'); git(f.wtPath, ['commit', '-qam', 'A r2 app.js = X1 content'])
      issueR2(f)
      const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r2.ok, true, JSON.stringify({ code: r2.error, errors: r2.errors }))
      assert.equal(r2.noop, 'reused_content', '载体 X1 真含本轮 app.js 内容（V1）且 tip == worktree → 合法复用（不一刀切禁形态 B）')
      assert.equal(r2.commit, r1.commit)
    } finally { f.cleanup() }
  }
})

// ── r10 复审后主会话推断实证（复审出路(c) 观察）：sync-base 出路后形态 A 复用 reusedFrom=X1，但 A 本轮 design 清单声明的交付（README）不在 X1 ──
// 兄弟回退后 A 声明的交付静默丢失——形态 A 后代基线分支须核「本轮声明交付面 ⊆ 载体变更集」，否则落零交付四分类（declares_changes 拒）。

test('r10 复审追修：A r2 声明 README（由兄弟承载）→ 拒 → sync-base 出路 → 形态 A 不得复用 X1（README ∉ 载体变更集）→ 零交付四分类 declares_changes 拒；未声明非载体路径时仍复用（r8 后代基线正例零回归）', async () => {
  const f = fixture()
  try {
    const r1 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    siblingOnBranch(f, { 'README.md': 'B-edit\n' }, 'sibling edits README only')
    // A 的 design 清单声明 README（本轮交付意图）
    writeFileSync(join(f.childDir, 'design.md'), '# design\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 | README.md | A r2 |\n')
    issueR2(f)
    writeFileSync(join(f.wtPath, 'README.md'), 'B-edit\n'); git(f.wtPath, ['commit', '-qam', 'A r2 README'])
    const r2 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r2.ok, false); assert.equal(r2.error, 'same_content_no_carrier')
    // sync-base 出路：worktree 自 tip 重建（含兄弟 README 修改）→ 相对 tip 零 diff → 形态 A 后代基线分支
    const tip = out(f.R, ['rev-parse', BR])
    spawnSync('git', ['-C', f.R, 'worktree', 'remove', '--force', f.wtPath])
    git(f.R, ['worktree', 'add', '-q', '-b', `sillyspec/${CHILD}-sb`, f.wtPath, tip])
    writeFileSync(join(f.wtPath, 'meta.json'), JSON.stringify({ changeName: CHILD, worktreePath: f.wtPath, branch: `sillyspec/${CHILD}-sb`, baseBranch: 'main', baseHash: tip, baselineCommit: null, actualBaseHash: tip, mode: 'worktree', createdAt: 'x' }))
    const r3 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r3.ok, false, '声明的 README 交付不在载体 X1 → 不得复用（兄弟回退后丢失）：' + JSON.stringify({ noop: r3.noop, commit: r3.commit }))
    assert.equal(r3.noop, undefined)
    assert.equal(r3.error, 'zero_diff_no_evidence')
    assert.ok(r3.errors.some((e) => e.includes('declares_changes')), r3.errors.join(' | '))
    assert.equal(readMbF(f).branches[0].integrated.some((i) => i.deliveryRoundId === 'r2-abcdef22'), false, '不写复用记录')
    // stage review gap ④：畸形清单（解析器丢弃但含路径样 token——无表头表格行声明 README）→ 声明面不可判定 → fail-closed 不复用 → 四分类 change_list_unparseable 拒
    writeFileSync(join(f.childDir, 'design.md'), ['# design', '', '## 文件变更清单', '', '| 修改 | README.md | 畸形行无表头 |', ''].join('\n'))
    const r3b = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r3b.ok, false, '畸形清单不得绕过声明约束：' + JSON.stringify({ noop: r3b.noop }))
    assert.equal(r3b.noop, undefined); assert.equal(r3b.error, 'zero_diff_no_evidence')
    assert.ok(r3b.errors.some((e) => e.includes('change_list_unparseable')), r3b.errors.join(' | '))
    // 对照：design 清单无声明（本轮确无新交付）→ 形态 A 后代基线复用照常（r8 P2-2 ① 语义）
    writeFileSync(join(f.childDir, 'design.md'), '# design\n\n## 文件变更清单\n\n无\n')
    const r4 = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
    assert.equal(r4.ok, true, JSON.stringify({ code: r4.error, errors: r4.errors }))
    assert.equal(r4.noop, 'reused_content', '未声明非载体路径 → 后代基线复用（载体路径内容未变）')
    assert.equal(r4.commit, r1.commit)
  } finally { f.cleanup() }
})

// ── r10 复审 N-1：check-only 对形态 B 的 unresolved 子类与 apply 硬失败须与正式 apply 同码（曾 ok:true / 误报 reused_content）──

test('r10 复审 N-1：无载体 + 兄弟先交付同内容（apply 硬失败）/ 载体从未含的删除类 delta → check-only 与正式 apply 同报 integrated_commit_unresolved（零写）', async () => {
  // ① 无上一轮载体：兄弟先交付 A 的同内容 → A 首次 apply：patch 对 tip 硬失败（新增已存在同内容文件）
  {
    const f = fixture()
    try {
      // 兄弟提交与 A worktree 完全同内容（app.js v2 / lib.js 新增 / old.js 删除）
      const tip = out(f.R, ['rev-parse', BR])
      const c = commitEdit(f.R, tip, tip, { 'src/app.js': 'app v2\n', 'src/lib.js': 'lib\n', 'src/old.js': null }, 'sibling delivers same content')
      git(f.R, ['update-ref', `refs/heads/${BR}`, c, tip])
      const mb = readMbF(f); mb.branches[0].tip = c; writeMbF(f, mb)
      const rc = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx, checkOnly: true })
      assert.equal(rc.ok, false, 'check-only 不得 ok:true（apply 硬失败非落空）')
      assert.equal(rc.error, 'integrated_commit_unresolved')
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r.ok, false); assert.equal(r.error, 'integrated_commit_unresolved', '与预检同码')
      assert.equal(out(f.R, ['rev-parse', BR]), c, '零写')
    } finally { f.cleanup() }
  }
  // ② 载体从未含的删除类 delta：A r1 → 兄弟加 extra.txt → wt sync-base（含 extra）→ 兄弟删 extra → wt 也删 → 硬失败 → 同码
  {
    const f = fixture()
    try {
      await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      const s1 = siblingOnBranch(f, { 'extra.txt': 'x\n' }, 'sibling adds extra.txt')
      spawnSync('git', ['-C', f.R, 'worktree', 'remove', '--force', f.wtPath])
      git(f.R, ['worktree', 'add', '-q', '-b', `sillyspec/${CHILD}-sb2`, f.wtPath, s1])
      writeFileSync(join(f.wtPath, 'meta.json'), JSON.stringify({ changeName: CHILD, worktreePath: f.wtPath, branch: `sillyspec/${CHILD}-sb2`, baseBranch: 'main', baseHash: s1, baselineCommit: null, actualBaseHash: s1, mode: 'worktree', createdAt: 'x' }))
      const s2 = siblingOnBranch(f, { 'extra.txt': null }, 'sibling deletes extra.txt')
      rmSync(join(f.wtPath, 'extra.txt')); git(f.wtPath, ['commit', '-qam', 'A r2 deletes extra.txt'])
      issueR2(f)
      const rc = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx, checkOnly: true })
      assert.equal(rc.ok, false, '删除类 delta 不在载体变更集 → 预检不得误报 reused_content：' + JSON.stringify({ ok: rc.ok, noop: rc.noop }))
      assert.equal(rc.error, 'integrated_commit_unresolved')
      const r = await applyToTargetBranch(CHILD, { cwd: f.R, targetBranch: BR, ctx: f.ctx })
      assert.equal(r.ok, false); assert.equal(r.error, 'integrated_commit_unresolved', '与预检同码')
      assert.equal(out(f.R, ['rev-parse', BR]), s2, '零写')
      assert.equal(readMbF(f).branches[0].integrated.some((i) => i.deliveryRoundId === 'r2-abcdef22'), false)
    } finally { f.cleanup() }
  }
})
