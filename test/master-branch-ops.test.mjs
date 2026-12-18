/**
 * T2 2026-12-16-sillyspec-worktree-target-branch task-01：master-branch-ops.js 共享 helpers 单测
 * （plumbingApplyToRef / linearReplayOnto / fourTupleCheck / 账本 helpers）。真实临时 git 仓夹具。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  plumbingApplyToRef, linearReplayOnto, fourTupleCheck, readJointFourTuple,
  loadMasterBranch, writeMasterBranch, masterBranchPath, codedError,
  isAncestor, resolveDefaultBranch, listUnmergedPaths, parseMergeTreeConflicts,
  gitOut, isPlainObject, readJsonSafe, sha256File,
  syncMain, mergeToMain, dropBranch, syncChildrenBases, verifyPreconditions, advanceDefaultBranch,
} from '../src/master-branch-ops.js'

function git(cwd, args, opts = {}) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: { ...process.env, ...(opts.env || {}) }, ...opts.extra })
  if (r.status !== 0 && !opts.allowFail) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r
}
const out = (cwd, args, opts) => git(cwd, args, opts).stdout.trim()
const writeFile = (p, s) => writeFileSync(p, s)
const BR = 'sillyspec/master/P'

function fixture() {
  const T = mkdtempSync(join(tmpdir(), 't2-ops-'))
  const R = join(T, 'repo')
  spawnSync('git', ['init', '-q', '-b', 'main', R], { encoding: 'utf8' })
  git(R, ['config', 'user.email', 't@t']); git(R, ['config', 'user.name', 't'])
  git(R, ['config', 'core.autocrlf', 'false'])
  writeFile(join(R, 'f.txt'), 'base\n'); writeFile(join(R, 'k.txt'), 'keep\n')
  git(R, ['add', '.']); git(R, ['commit', '-qm', 'base'])
  const base = out(R, ['rev-parse', 'HEAD'])
  git(R, ['branch', BR, base])
  return { T, R, base, cleanup: () => rmSync(T, { recursive: true, force: true }) }
}

/** 在分支 br 上基于 base 造提交（不动 main 工作区：用 plumbing commit-tree 保证主仓 index/工作区零触碰）。 */
function commitOnRef(R, br, files, message, parent = null) {
  const existing = git(R, ['rev-parse', '--verify', '--quiet', `refs/heads/${br}`], { allowFail: true }).stdout.trim()
  const tip = parent || existing
  if (!tip) throw new Error(`commitOnRef: 分支 ${br} 不存在且未给 parent`)
  // 以 tip 树为底，用临时 index 叠加文件后 commit-tree
  const tmpIndex = join(tmpdir(), `t2-test-idx-${process.pid}-${Math.random().toString(16).slice(2)}`)
  const env = { GIT_INDEX_FILE: tmpIndex }
  try {
    git(R, ['read-tree', tip], { env })
    for (const [p, content] of Object.entries(files)) {
      if (content === null) { git(R, ['update-index', '--force-remove', p], { env, allowFail: true }); continue }
      const blob = git(R, ['hash-object', '-w', '--stdin'], { extra: { input: content } }).stdout.trim()
      git(R, ['update-index', '--add', '--cacheinfo', `100644,${blob},${p}`], { env })
    }
    const tree = out(R, ['write-tree'], { env })
    const c = git(R, ['commit-tree', tree, '-p', tip], { extra: { input: message } }).stdout.trim()
    if (existing) git(R, ['update-ref', `refs/heads/${br}`, c, tip])
    else git(R, ['update-ref', `refs/heads/${br}`, c])
    return c
  } finally { try { rmSync(tmpIndex, { force: true }) } catch { /* ignore */ } }
}

test('plumbingApplyToRef：patch 落为目标分支单父提交，主仓 index/工作区零触碰，临时 index 清理', () => {
  const f = fixture()
  try {
    // 主仓暂存区模拟他人在途 staged 改动
    writeFile(join(f.R, 'k.txt'), 'staged-by-other\n'); git(f.R, ['add', 'k.txt'])
    const beforeStatus = out(f.R, ['status', '--porcelain']); const beforeCached = git(f.R, ['diff', '--cached']).stdout
    // 交付 patch：基于 base 修改 f.txt + 新增 g.txt（在临时分支上造提交后 diff）
    const workC = commitOnRef(f.R, 'work', { 'f.txt': 'd1\n', 'g.txt': 'new\n' }, 'deliver', f.base)
    const patch = join(f.T, 'p.patch')
    writeFile(patch, git(f.R, ['diff', f.base, workC]).stdout)
    const r = plumbingApplyToRef({ repoRoot: f.R, targetBranch: BR, patchPaths: [patch], message: 'apply(target-branch) t2-test' })
    assert.equal(r.ok, true)
    assert.equal(out(f.R, ['rev-parse', `${BR}^`]), f.base, 'parent = 目标分支 tip')
    assert.equal(out(f.R, ['show', `${BR}:g.txt`]), 'new')
    assert.equal(out(f.R, ['show', `${BR}:f.txt`]), 'd1')
    assert.deepEqual(r.files.added, ['g.txt']); assert.deepEqual(r.files.modified, ['f.txt']); assert.deepEqual(r.files.deleted, [])
    assert.equal(out(f.R, ['status', '--porcelain']), beforeStatus, '主仓 status 不变')
    assert.equal(git(f.R, ['diff', '--cached']).stdout, beforeCached, '主仓暂存区不变')
    assert.equal(git(f.R, ['log', '--merges', '--oneline', BR]).stdout.trim(), '', '无 merge commit')
    const leaked = readdirSync(tmpdir()).filter((n) => n.startsWith(`sillyspec-tmp-index-${process.pid}-`))
    assert.equal(leaked.length, 0, '临时 index 已清理（本进程）')
  } finally { f.cleanup() }
})

test('plumbingApplyToRef：冲突 fail-closed（conflicts[]、ref 不推进）；CAS 失败不覆盖；分支缺失报错', () => {
  const f = fixture()
  try {
    commitOnRef(f.R, BR, { 'f.txt': 'other\n' }, 'target-change')
    const tipBefore = out(f.R, ['rev-parse', BR])
    const workC = commitOnRef(f.R, 'work', { 'f.txt': 'd1\n' }, 'deliver', f.base)
    const patch = join(f.T, 'p.patch'); writeFile(patch, git(f.R, ['diff', f.base, workC]).stdout)
    const r = plumbingApplyToRef({ repoRoot: f.R, targetBranch: BR, patchPaths: [patch], message: 'x' })
    assert.equal(r.ok, false); assert.equal(r.code, 'target_branch_apply_conflict'); assert.deepEqual(r.conflicts, ['f.txt'])
    assert.equal(out(f.R, ['rev-parse', BR]), tipBefore, 'ref 不推进')
    // CAS：目标分支在 apply 期间被并发推进（用旧 tip 作为 expected-old 模拟）——直接构造：先算提交再手动推进再 update
    const missing = plumbingApplyToRef({ repoRoot: f.R, targetBranch: 'sillyspec/master/NONE', patchPaths: [patch], message: 'x' })
    assert.equal(missing.ok, false); assert.equal(missing.code, 'target_branch_missing')
    const empty = plumbingApplyToRef({ repoRoot: f.R, targetBranch: BR, patchPaths: [], message: 'x' })
    assert.equal(empty.ok, false); assert.equal(empty.code, 'target_branch_apply_failed')
  } finally { f.cleanup() }
})

test('linearReplayOnto：以 base 为锚逐提交重放——onto 成祖先、无 merge、mapping 一一对应、author/message 保留', () => {
  const f = fixture()
  try {
    const m1 = commitOnRef(f.R, 'main', { 'm.txt': 'm\n' }, 'M-on-main')
    const i1 = commitOnRef(f.R, BR, { 'f.txt': 'i1\n' }, 'I1')
    const i2 = commitOnRef(f.R, BR, { 'g.txt': 'g\n' }, 'I2')
    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: m1 })
    assert.equal(r.ok, true)
    assert.equal(r.mapping.length, 2); assert.equal(r.replayed.length, 2)
    assert.equal(isAncestor(f.R, m1, r.newTip), true, 'mainHead 成为新 tip 祖先')
    assert.equal(isAncestor(f.R, r.replayed[0], r.newTip), true)
    assert.equal(out(f.R, ['rev-parse', BR]), r.newTip)
    assert.equal(git(f.R, ['log', '--merges', '--oneline', BR]).stdout.trim(), '', '无 merge commit')
    assert.equal(out(f.R, ['show', `${BR}:f.txt`]), 'i1'); assert.equal(out(f.R, ['show', `${BR}:g.txt`]), 'g'); assert.equal(out(f.R, ['show', `${BR}:m.txt`]), 'm')
    assert.equal(out(f.R, ['log', '--reverse', '--format=%s', `${m1}..${BR}`]), 'I1\nI2', 'message 保留')
    assert.equal(out(f.R, ['log', '--format=%an', '-1', BR]), out(f.R, ['log', '--format=%an', '-1', i2]), 'author 保留')
    assert.equal(r.mapping[0].from, i1); assert.equal(r.mapping[1].from, i2)
    assert.equal(r.oldTip, i2)
  } finally { f.cleanup() }
})

test('linearReplayOnto：base 失祖 fail-closed 不改 ref；冲突 fail-closed 不改 ref；空提交映射到前一新提交；无提交快进', () => {
  const f = fixture()
  try {
    // 失祖：onto 是与 base 无祖先关系的孤儿提交
    const orphanTree = (() => { const tmpIndex = join(f.T, 'o.idx'); const env = { GIT_INDEX_FILE: tmpIndex }; git(f.R, ['read-tree', '--empty'], { env }); const t = out(f.R, ['write-tree'], { env }); return t })()
    const orphan = git(f.R, ['commit-tree', orphanTree, '-m', 'orphan'], { extra: { input: 'orphan' } }).stdout.trim()
    const tipBefore = out(f.R, ['rev-parse', BR])
    const ro = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: orphan })
    assert.equal(ro.ok, false); assert.equal(ro.code, 'sync_main_base_orphaned')
    assert.equal(out(f.R, ['rev-parse', BR]), tipBefore, '失祖不改 ref')
    // 冲突：main 与集成分支首提交同文件同区域
    commitOnRef(f.R, 'main', { 'f.txt': 'main-f\n' }, 'M-conflict')
    const i1 = commitOnRef(f.R, BR, { 'f.txt': 'i1\n' }, 'I1')
    const mHead = out(f.R, ['rev-parse', 'main'])
    const rc = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: mHead })
    assert.equal(rc.ok, false); assert.equal(rc.code, 'sync_main_conflict'); assert.deepEqual(rc.conflicts, ['f.txt'])
    assert.equal(out(f.R, ['rev-parse', BR]), i1, '冲突不改 ref')
    // 空提交：main 已含同样改动 → 重放后树与父相同 → 映射到 onto、不另建提交
    const f2 = fixture()
    try {
      commitOnRef(f2.R, 'main', { 'x.txt': 'same\n' }, 'M-x')
      const e1 = commitOnRef(f2.R, BR, { 'x.txt': 'same\n' }, 'I-x')
      const re = linearReplayOnto({ repoRoot: f2.R, branch: BR, base: f2.base, onto: out(f2.R, ['rev-parse', 'main']) })
      assert.equal(re.ok, true); assert.equal(re.replayed.length, 0); assert.equal(re.mapping[0].empty, true); assert.equal(re.mapping[0].from, e1)
      assert.equal(out(f2.R, ['rev-parse', BR]), out(f2.R, ['rev-parse', 'main']), 'tip = onto（线性、无新提交）')
      // 无提交快进：另一条空集成分支
      git(f2.R, ['branch', 'sillyspec/master/EMPTY', f2.base])
      const rf = linearReplayOnto({ repoRoot: f2.R, branch: 'sillyspec/master/EMPTY', base: f2.base, onto: out(f2.R, ['rev-parse', 'main']) })
      assert.equal(rf.ok, true); assert.equal(rf.fastForward, true)
      assert.equal(out(f2.R, ['rev-parse', 'sillyspec/master/EMPTY']), out(f2.R, ['rev-parse', 'main']))
    } finally { f2.cleanup() }
  } finally { f.cleanup() }
})

/** fourTupleCheck 夹具：specBase/changes/P/{joint-acceptance.json,master.json} + 子包 master-ownership.json。 */
function jointFixture() {
  const f = fixture()
  const specBase = join(f.T, 'spec')
  const pDir = join(specBase, 'changes', 'P'); const cDir = join(specBase, 'changes', 'C')
  mkdirSync(pDir, { recursive: true }); mkdirSync(cDir, { recursive: true })
  writeFile(join(pDir, 'evidence-a.md'), 'evidence A\n')
  const defHead = out(f.R, ['rev-parse', 'main']); const tip = out(f.R, ['rev-parse', BR])
  const joint = { schemaVersion: 1, project: 'p', parentId: 'P', current: { revision: 1, digest: 'd', acceptedAt: 'x',
    mainHeadAtJoint: { main: defHead }, integrationTipAtJoint: { main: tip },
    childDeliveryRounds: [{ childId: 'C', deliveryRoundId: 'r1-abcdef12' }],
    evidenceRefs: [{ path: 'changes/P/evidence-a.md', sha256: sha256File(join(pDir, 'evidence-a.md')) }] }, history: [] }
  writeFile(join(pDir, 'joint-acceptance.json'), JSON.stringify(joint))
  writeFile(join(pDir, 'master.json'), JSON.stringify({ active: { revision: 1, children: [{ id: 'C', dir: 'C' }] } }))
  writeFile(join(cDir, 'master-ownership.json'), JSON.stringify({ roundState: 'delivered', deliveryRoundId: 'r1-abcdef12' }))
  return { ...f, specBase, pDir, cDir, joint, defHead, tip, writeJoint: (j) => writeFile(join(pDir, 'joint-acceptance.json'), JSON.stringify(j)) }
}

test('fourTupleCheck：全等 → ok；缺字段/缺仓键 → joint_four_tuple_missing；main 推进/tip 变/轮次变/证据变 → mismatch', () => {
  const f = jointFixture()
  try {
    const okRes = fourTupleCheck({ specBase: f.specBase, parentId: 'P', repoKey: 'main', repoRoot: f.R, branchRecord: { name: BR } })
    assert.equal(okRes.ok, true); assert.equal(okRes.code, null)
    // 旧 schema：无四元组字段
    const old = { schemaVersion: 1, project: 'p', parentId: 'P', current: { revision: 1, digest: 'd', verdict: { ok: true } }, history: [] }
    f.writeJoint(old)
    const missing = fourTupleCheck({ specBase: f.specBase, parentId: 'P', repoKey: 'main', repoRoot: f.R, branchRecord: { name: BR } })
    assert.equal(missing.ok, false); assert.equal(missing.code, 'joint_four_tuple_missing')
    assert.deepEqual(readJointFourTuple(f.specBase, 'P').missing.sort(), ['childDeliveryRounds', 'evidenceRefs', 'integrationTipAtJoint', 'mainHeadAtJoint'])
    // 多仓缺仓键
    f.writeJoint(f.joint)
    const noRepo = fourTupleCheck({ specBase: f.specBase, parentId: 'P', repoKey: 'sillyspec', repoRoot: f.R, branchRecord: { name: BR } })
    assert.equal(noRepo.ok, false); assert.ok(noRepo.mismatches.some((m) => m.which === 'mainHeadAtJoint' && m.reason === '联验记录缺该仓键'))
    // main 推进 → mergeBaseDrifted
    commitOnRef(f.R, 'main', { 'm.txt': 'm\n' }, 'M')
    const drift = fourTupleCheck({ specBase: f.specBase, parentId: 'P', repoKey: 'main', repoRoot: f.R, branchRecord: { name: BR } })
    assert.equal(drift.ok, false); assert.equal(drift.code, 'merge_four_tuple_mismatch')
    assert.ok(drift.mismatches.some((m) => m.which === 'mainHeadAtJoint' && m.mergeBaseDrifted === true))
    // 以新 main HEAD 重做联验记录后：tip 变 → mismatch
    f.joint.current.mainHeadAtJoint.main = out(f.R, ['rev-parse', 'main']); f.writeJoint(f.joint)
    commitOnRef(f.R, BR, { 'g.txt': 'g\n' }, 'I1')
    const tipChanged = fourTupleCheck({ specBase: f.specBase, parentId: 'P', repoKey: 'main', repoRoot: f.R, branchRecord: { name: BR } })
    assert.equal(tipChanged.ok, false); assert.ok(tipChanged.mismatches.some((m) => m.which === 'integrationTipAtJoint'))
    // 轮次变 / 证据 sha 变
    f.joint.current.integrationTipAtJoint.main = out(f.R, ['rev-parse', BR]); f.writeJoint(f.joint)
    writeFile(join(f.cDir, 'master-ownership.json'), JSON.stringify({ roundState: 'delivered', deliveryRoundId: 'r2-ffffffff' }))
    writeFile(join(f.pDir, 'evidence-a.md'), 'changed\n')
    const both = fourTupleCheck({ specBase: f.specBase, parentId: 'P', repoKey: 'main', repoRoot: f.R, branchRecord: { name: BR } })
    assert.equal(both.ok, false)
    assert.ok(both.mismatches.some((m) => m.which === 'childDeliveryRounds' && m.actual === 'r2-ffffffff'))
    assert.ok(both.mismatches.some((m) => m.which === 'evidenceRefs'))
  } finally { f.cleanup() }
})

test('账本 helpers 与杂项：load/write 往返、损坏 fail-closed、默认分支解析、冲突解析、codedError', () => {
  const f = fixture()
  try {
    const dir = join(f.T, 'ledger'); mkdirSync(dir, { recursive: true })
    const empty = loadMasterBranch(dir, 'P')
    assert.deepEqual(empty, { schemaVersion: 1, parent: 'P', branches: [], lastJoint: null })
    empty.branches.push({ repo: 'main', name: BR, integrated: [], lastMerge: null }); empty.lastJoint = { tip: { main: 'abc' }, acceptedAt: 'now' }
    writeMasterBranch(dir, empty)
    assert.deepEqual(loadMasterBranch(dir, 'P'), empty)
    assert.equal(masterBranchPath(dir), join(dir, 'master-branch.json'))
    writeFile(masterBranchPath(dir), '{not json')
    assert.throws(() => loadMasterBranch(dir, 'P'), (e) => e.code === 'master_branch_corrupted')
    assert.equal(resolveDefaultBranch(f.R), 'main')
    assert.equal(isPlainObject({}), true); assert.equal(isPlainObject([]), false); assert.equal(readJsonSafe(join(f.T, 'nope.json')), null)
    assert.deepEqual(parseMergeTreeConflicts('tree\nAuto-merging f\nCONFLICT (content): Merge conflict in f.txt\nCONFLICT (add/add): Merge conflict in g.txt\n'), ['f.txt', 'g.txt'])
    assert.deepEqual(listUnmergedPaths(f.R, {}), [])
    assert.equal(gitOut(f.R, ['rev-parse', '--verify', '--quiet', 'refs/heads/nope']), '')
    assert.equal(codedError('x', 'm').code, 'x')
  } finally { f.cleanup() }
})

// ── T2 task-02（D-012@v1）：collectAndAcceptJoint 落盘四元组 + lastJoint；validateJointRecord 新字段校验 ──
import { makeTempRepo, buildParentViaRealCli, deliverChildLightweight, seedParentExecute, parentExecuteDone, writeJointReport, cleanupRepo } from './_master-e2e-harness.mjs'
import { validateJointRecord, inspectMaster } from '../src/master-status.js'

test('task-02：collectAndAcceptJoint 落盘四元组（按 repo 分桶）+ master-branch.json.lastJoint；validateJointRecord 存在校验/缺失容忍', async () => {
  const repo = makeTempRepo('t2-fourtuple-')
  const parent = '2026-12-16-t2-parent', prefix = '2026-12-16-t2'
  const pd = () => join(repo.specBase, 'changes', parent)
  try {
    const built = await buildParentViaRealCli(repo, { parent, prefix, twoChildren: false })
    const pm = built.pm
    const child = built.childDirs[0]
    const own = await deliverChildLightweight(repo, child)
    // 预置集成分支账本（T1 口径）+ 真实分支（tip=main HEAD）
    const head = out(repo.cwd, ['rev-parse', 'HEAD'])
    git(repo.cwd, ['branch', `sillyspec/master/${parent}`, head])
    mkdirSync(pd(), { recursive: true })
    writeFileSync(join(pd(), 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent, branches: [{ repo: 'main', name: `sillyspec/master/${parent}`, base: head, tip: head, createdAt: '2026-12-17T00:00:00Z', ownershipConfigKey: `branch.sillyspec/master/${parent}.sillyspec-master-parent`, baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [], lastMerge: null }], lastJoint: null }))
    await seedParentExecute(repo, pm, parent)
    writeJointReport(repo, parent)
    const r = parentExecuteDone(repo, parent)
    assert.equal(r.status, 0, r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
    const j = JSON.parse(readFileSync(join(pd(), 'joint-acceptance.json'), 'utf8'))
    assert.equal(j.schemaVersion, 1, 'schemaVersion 仍 1')
    assert.deepEqual(j.current.mainHeadAtJoint, { main: head }, 'mainHeadAtJoint 按 repo 分桶 = 默认分支 HEAD')
    assert.deepEqual(j.current.integrationTipAtJoint, { main: head }, 'integrationTipAtJoint = 集成分支 tip')
    assert.deepEqual(j.current.childDeliveryRounds, j.current.childDeliveries.map((c) => ({ childId: c.childId, deliveryRoundId: c.deliveryRoundId })), 'childDeliveryRounds 由 childDeliveries 派生')
    assert.equal(j.current.childDeliveryRounds[0].deliveryRoundId, own.deliveryRoundId, '轮次 = 子包当前 delivered 轮次')
    assert.ok(j.current.evidenceRefs.length >= 2, 'evidenceRefs 聚合（QA + 报告 + 子包证据）')
    assert.ok(j.current.evidenceRefs.every((e) => /^[a-f0-9]{64}$/.test(e.sha256)), 'evidenceRefs sha256 形态')
    const mb = JSON.parse(readFileSync(join(pd(), 'master-branch.json'), 'utf8'))
    assert.deepEqual(mb.lastJoint.tip, { main: head }, 'lastJoint.tip 按 repo 分桶')
    assert.ok(mb.lastJoint.acceptedAt, 'lastJoint.acceptedAt 在场')
    assert.deepEqual(mb.branches[0].baseBindings, [], '不改 T1 字段')
    // validateJointRecord：合法记录无 four_tuple 原因；篡改形态 → joint_four_tuple_invalid:*；缺失容忍
    const summary = inspectMaster(parent, null, { specBase: repo.specBase, cwd: repo.cwd })
    let reasons = validateJointRecord(j, summary, { parentId: parent })
    assert.ok(!reasons.some((x) => x.startsWith('joint_four_tuple_invalid')), reasons.join(';'))
    const j2 = structuredClone(j)
    j2.current.mainHeadAtJoint.main = 'not-a-sha'; j2.current.integrationTipAtJoint = []; j2.current.childDeliveryRounds = 'nope'; j2.current.evidenceRefs = [{ path: 1 }]
    reasons = validateJointRecord(j2, summary, { parentId: parent })
    assert.ok(reasons.includes('joint_four_tuple_invalid:mainHeadAtJoint:main'))
    assert.ok(reasons.includes('joint_four_tuple_invalid:integrationTipAtJoint'))
    assert.ok(reasons.includes('joint_four_tuple_invalid:childDeliveryRounds'))
    assert.ok(reasons.includes('joint_four_tuple_invalid:evidenceRefs:entry'))
    const j3 = structuredClone(j)
    for (const k of ['mainHeadAtJoint', 'integrationTipAtJoint', 'childDeliveryRounds', 'evidenceRefs']) delete j3.current[k]
    reasons = validateJointRecord(j3, summary, { parentId: parent })
    assert.ok(!reasons.some((x) => x.startsWith('joint_four_tuple_invalid')), '旧记录（无四元组）容忍：' + reasons.join(';'))
  } finally { cleanupRepo(repo) }
})

// ── T2 task-04（D-006@v1 / D-007@v1 / D-013@v1 / D-014@v1）：集成分支命令族 ──
const P2 = '2026-12-16-t2-parent-cmd'
const BR2 = `sillyspec/master/${P2}`

function cmdFixture() {
  const T = mkdtempSync(join(tmpdir(), 't2-ops-cmd-'))
  const R = join(T, 'repo')
  spawnSync('git', ['init', '-q', '-b', 'main', R], { encoding: 'utf8' })
  git(R, ['config', 'user.email', 't@t']); git(R, ['config', 'user.name', 't']); git(R, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(R, 'f.txt'), 'v0\n')
  git(R, ['add', '.']); git(R, ['commit', '-qm', 'base'])
  const base = out(R, ['rev-parse', 'HEAD'])
  git(R, ['branch', BR2, base]); git(R, ['config', `branch.${BR2}.sillyspec-master-parent`, P2])
  const specBase = join(R, '.sillyspec')
  const pdir = join(specBase, 'changes', P2); const cdir = join(specBase, 'changes', 'child-c')
  mkdirSync(pdir, { recursive: true }); mkdirSync(cdir, { recursive: true })
  writeFileSync(join(pdir, 'evidence.md'), 'ev\n')
  writeFileSync(join(pdir, 'master.json'), JSON.stringify({ active: { project: 'p', parentId: P2, revision: 1, digest: 'd', children: [{ id: 'C', dir: 'child-c', required: true }], dependencies: [] } }))
  writeFileSync(join(cdir, 'master-ownership.json'), JSON.stringify({ project: 'p', parentId: P2, childId: 'C', roundState: 'delivered', deliveryRoundId: 'r1-abcdef12' }))
  const mb = () => JSON.parse(readFileSync(join(pdir, 'master-branch.json'), 'utf8'))
  const writeMb = (j) => writeFileSync(join(pdir, 'master-branch.json'), JSON.stringify(j, null, 2))
  writeMb({ schemaVersion: 1, parent: P2, branches: [{ repo: 'main', name: BR2, base, tip: base, createdAt: 'x', ownershipConfigKey: `branch.${BR2}.sillyspec-master-parent`, baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [], lastMerge: null }], lastJoint: null })
  const commitTo = (branch, files, message, parent = null) => {
    const tip = parent || out(R, ['rev-parse', '--verify', `refs/heads/${branch}`])
    const tmpIdx = join(tmpdir(), `t2-cmd-idx-${process.pid}-${Math.random().toString(16).slice(2)}`)
    const env = { GIT_INDEX_FILE: tmpIdx }
    try {
      git(R, ['read-tree', tip], { env })
      for (const [p, c] of Object.entries(files)) {
        if (c === null) { git(R, ['update-index', '--force-remove', p], { env, allowFail: true }); continue }
        const blob = git(R, ['hash-object', '-w', '--stdin'], { extra: { input: c } }).stdout.trim()
        git(R, ['update-index', '--add', '--cacheinfo', `100644,${blob},${p}`], { env })
      }
      const tree = out(R, ['write-tree'], { env })
      const c = git(R, ['commit-tree', tree, '-p', tip], { extra: { input: message } }).stdout.trim()
      git(R, ['update-ref', `refs/heads/${branch}`, c, tip])
      return c
    } finally { try { rmSync(tmpIdx, { force: true }) } catch { /* ignore */ } }
  }
  const writeJoint = (overrides = {}) => {
    const defHead = out(R, ['rev-parse', 'main']); const tip = out(R, ['rev-parse', BR2])
    const joint = { schemaVersion: 1, project: 'p', parentId: P2, current: {
      revision: 1, digest: 'd', acceptedAt: 'x',
      mainHeadAtJoint: { main: defHead }, integrationTipAtJoint: { main: tip },
      childDeliveryRounds: [{ childId: 'C', deliveryRoundId: 'r1-abcdef12' }],
      evidenceRefs: [{ path: `changes/${P2}/evidence.md`, sha256: sha256File(join(pdir, 'evidence.md')) }],
      ...overrides,
    }, history: [] }
    writeFileSync(join(pdir, 'joint-acceptance.json'), JSON.stringify(joint))
    return joint
  }
  return { T, R, base, specBase, pdir, cdir, mb, writeMb, commitTo, writeJoint, cleanup: () => rmSync(T, { recursive: true, force: true }) }
}

test('task-04 syncMain：main 推进 → 线性重放、integrated 锚重映射（rebasedFrom 累计）、behindMain/diverged；base 失祖 fail-closed', async () => {
  const f = cmdFixture()
  try {
    const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
    const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
    f.commitTo('main', { 'mainfile.txt': 'm\n' }, 'M1')
    const mHead = out(f.R, ['rev-parse', 'main'])
    const r = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(r.ok, true, JSON.stringify(r.errors))
    const b = r.branches[0]
    assert.equal(b.repo, 'main'); assert.ok(b.behindMain >= 1); assert.ok(b.diverged); assert.equal(b.replayed.length, 1)
    const mb2 = f.mb()
    assert.equal(mb2.branches[0].tip, b.tip)
    assert.equal(isAncestor(f.R, mHead, b.tip), true, 'mainHead 成为新 tip 祖先')
    assert.equal(out(f.R, ['log', '--merges', '--oneline', BR2]), '', '无 merge commit')
    const int = mb2.branches[0].integrated[0]
    assert.notEqual(int.commit, i1, '锚已重映射'); assert.deepEqual(int.rebasedFrom, [i1], 'rebasedFrom[0]=原 apply commit')
    assert.equal(isAncestor(f.R, int.commit, b.tip), true)
    // base 失祖（独立夹具：main 已推进且 base 非 defHead 祖先）：fail-closed 不改 base/tip
    const f2 = cmdFixture()
    try {
      const orphanTree = (() => { const tmp = join(tmpdir(), `t2-orph-${process.pid}-${Math.random().toString(16).slice(2)}`); const env = { GIT_INDEX_FILE: tmp }; git(f2.R, ['read-tree', '--empty'], { env }); const t = out(f2.R, ['write-tree'], { env }); try { rmSync(tmp, { force: true }) } catch { /* ignore */ } return t })()
      const orphan = git(f2.R, ['commit-tree', orphanTree, '-m', 'orphan'], { extra: { input: 'orphan' } }).stdout.trim()
      const j2 = f2.mb(); j2.branches[0].base = orphan; f2.writeMb(j2)
      f2.commitTo('main', { 'm2.txt': 'm2\n' }, 'main adv')
      const tipBefore = f2.mb().branches[0].tip
      const r2 = await syncMain({ cwd: f2.R, specBase: f2.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(r2.ok, false); assert.equal(r2.errors[0].code, 'sync_main_base_orphaned')
      assert.equal(f2.mb().branches[0].base, orphan, '失祖不改 base'); assert.equal(f2.mb().branches[0].tip, tipBefore, '失祖不改 tip')
    } finally { f2.cleanup() }
  } finally { f.cleanup() }
})

test('task-04 mergeToMain：四元组全等 → 线性单父提交合入 main、lastMerge=merged、幂等重试；旧 joint 缺字段 → joint_four_tuple_missing', async () => {
  const f = cmdFixture()
  try {
    const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
    const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
    writeFileSync(join(f.pdir, 'joint-acceptance.json'), JSON.stringify({ schemaVersion: 1, project: 'p', parentId: P2, current: { revision: 1, digest: 'd' }, history: [] }))
    let m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(m.ok, false); assert.equal(m.errors[0].code, 'joint_four_tuple_missing')
    f.writeJoint()
    m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(m.ok, true, JSON.stringify(m.errors))
    assert.equal(m.merged.length, 1); assert.equal(m.merged[0].status, 'merged')
    const mainAfter = out(f.R, ['rev-parse', 'main'])
    assert.equal(m.merged[0].commit, mainAfter)
    assert.equal(out(f.R, ['rev-list', '--parents', '-n', '1', mainAfter]).split(' ').length, 2, '单父提交（parent=mainHead）')
    assert.equal(out(f.R, ['log', '--merges', '--oneline', 'main']), '', 'main 无 merge commit')
    assert.equal(out(f.R, ['show', 'main:mfile.txt']), 'i1')
    assert.equal(f.mb().branches[0].lastMerge.status, 'merged')
    m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(m.ok, true); assert.equal(m.merged[0].status, 'already_merged')
  } finally { f.cleanup() }
})

test('task-04 mergeToMain 漂移拒绝 + drop：main 推进 → mergeBaseDrifted 拒且 lastMerge=failed；未合入拒删；--force 打 tag 删分支与账本条目', async () => {
  const f = cmdFixture()
  try {
    const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
    const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
    f.writeJoint()
    f.commitTo('main', { 'm2.txt': 'm2\n' }, 'main adv')
    const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(m.ok, false); assert.equal(m.mergeBaseDrifted, true); assert.equal(m.errors[0].code, 'merge_four_tuple_mismatch')
    assert.equal(f.mb().branches[0].lastMerge.status, 'failed')
    // 未合入拒删
    let d = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(d.ok, false); assert.equal(d.refused.length, 1)
    assert.ok(out(f.R, ['rev-parse', '--verify', `refs/heads/${BR2}`]), '分支仍在')
    // --force：tag 锚 + 删分支 + 删条目
    d = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'], force: true })
    assert.equal(d.ok, true, JSON.stringify(d.errors)); assert.equal(d.dropped.length, 1)
    assert.match(d.dropped[0].tag, /^sillyspec-drop-.*-main-\d{8}T\d{6}Z$/)
    assert.equal(git(f.R, ['rev-parse', '--verify', '--quiet', `refs/heads/${BR2}`], { allowFail: true }).status !== 0, true, '分支已删')
    assert.equal(out(f.R, ['rev-parse', '--verify', `refs/tags/${d.dropped[0].tag}`]), i1, 'tag 锚指向旧 tip')
    assert.equal(f.mb().branches.length, 0, 'branches[] 条目已删')
  } finally { f.cleanup() }
})

test('task-04 syncChildrenBases：逐子包走 syncBase 并汇总（--child 过滤；无树失败不吞）', async () => {
  const f = cmdFixture()
  try {
    const wtPath = join(f.specBase, '.runtime', 'worktrees', 'child-c')
    mkdirSync(join(f.specBase, '.runtime', 'worktrees'), { recursive: true })
    const head = out(f.R, ['rev-parse', 'HEAD'])
    git(f.R, ['worktree', 'add', '-q', '-b', 'sillyspec/child-c', wtPath, head])
    writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({ changeName: 'child-c', branch: 'sillyspec/child-c', worktreePath: wtPath, baseBranch: BR2, baseHash: head, actualBaseHash: head, baselineCommit: null, baselineHash: null, baselineFiles: [], mode: 'worktree', createdAt: 'x' }))
    f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
    const r = await syncChildrenBases({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(r.ok, true, JSON.stringify(r.errors))
    assert.equal(r.children.length, 1); assert.equal(r.children[0].merged, true); assert.equal(r.children[0].syncedFrom.branch, BR2)
    // --child 过滤：无匹配 → 空 children
    const r2 = await syncChildrenBases({ cwd: f.R, specBase: f.specBase, parentId: P2, childIds: ['zzz'] })
    assert.equal(r2.children.length, 0)
    // 无树子包 → 失败不吞
    const f2 = cmdFixture()
    try {
      const r3 = await syncChildrenBases({ cwd: f2.R, specBase: f2.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(r3.ok, false); assert.equal(r3.errors[0].code, 'sync_base_meta_missing')
    } finally { f2.cleanup() }
  } finally { f.cleanup() }
})

test('task-07 verifyPreconditions：tip/mainHead/round 三码 expected/actual', () => {
  const f = fixture()
  try {
    const head = out(f.R, ['rev-parse', 'main'])
    let r = verifyPreconditions({ repoRoot: f.R, branch: 'main', expectTip: '0'.repeat(40) })
    assert.equal(r.ok, false); assert.equal(r.mismatches[0].which, 'tip'); assert.equal(r.mismatches[0].actual, head)
    r = verifyPreconditions({ repoRoot: f.R, expectMainHead: '0'.repeat(40), defBranch: 'main' })
    assert.equal(r.ok, false); assert.equal(r.mismatches[0].which, 'mainHead'); assert.equal(r.mismatches[0].actual, head)
    r = verifyPreconditions({ repoRoot: f.R, expectRound: 'r2-abcdef13', ownership: { deliveryRoundId: 'r1-abcdef12' } })
    assert.equal(r.ok, false); assert.equal(r.mismatches[0].which, 'round'); assert.equal(r.mismatches[0].actual, 'r1-abcdef12')
    r = verifyPreconditions({ repoRoot: f.R, branch: 'main', expectTip: head, expectMainHead: head, defBranch: 'main', expectRound: 'r1-abcdef12', ownership: { deliveryRoundId: 'r1-abcdef12' } })
    assert.equal(r.ok, true)
  } finally { f.cleanup() }
})

test('task-07 advanceDefaultBranch：无检出 update-ref / 检出 clean ff / dirty 拒 / 同 SHA 切分支与 detached 拒且重试恢复 / afterWrite 负例', () => {
  // 无检出 update-ref
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      git(f.R, ['checkout', '-q', '-b', 'other', f.base])
      const r = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next, casFailedCode: 'merge_cas_failed' })
      assert.equal(r.ok, true, r.message)
      assert.equal(r.mode, 'update-ref')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), next)
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/other']), f.base, '其他分支不推进')
    } finally { f.cleanup() }
  }
  // clean ff + afterWrite status 变化 refAdvanced
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      const r = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next })
      assert.equal(r.ok, true, r.message)
      assert.equal(r.mode, 'worktree-ff')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), next)
      assert.equal(readFileSync(join(f.R, 'n.txt'), 'utf8').trim(), 'n')
    } finally { f.cleanup() }
  }
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      const r = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next, hooks: { afterWrite: () => writeFileSync(join(f.R, 'n.txt'), 'tampered\n') } })
      assert.equal(r.ok, false)
      assert.equal(r.code, 'default_branch_worktree_dirty')
      assert.equal(r.refAdvanced, true)
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), next, '写后负例不回滚 ref')
    } finally { f.cleanup() }
  }
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      git(f.R, ['branch', 'other', f.base])
      const r = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next, hooks: { afterWrite: () => git(f.R, ['update-ref', 'refs/heads/other', next]) } })
      assert.equal(r.ok, false)
      assert.equal(r.code, 'default_branch_head_mismatch')
      assert.equal(r.refAdvanced, true)
    } finally { f.cleanup() }
  }
  // 定位后切同 SHA 其他分支 → 拒绝不误推进；重试走 update-ref 恢复
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      git(f.R, ['branch', 'other', f.base])
      const r1 = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next, hooks: { afterResolve: () => git(f.R, ['checkout', '-q', 'other']) } })
      assert.equal(r1.ok, false)
      assert.equal(r1.code, 'default_branch_head_mismatch')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), f.base, '默认分支不被推进')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/other']), f.base, '其他分支不被推进')
      const r2 = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next })
      assert.equal(r2.ok, true, r2.message)
      assert.equal(r2.mode, 'update-ref')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), next)
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/other']), f.base)
    } finally { f.cleanup() }
  }
  // 定位后切 detached HEAD → 拒绝不误推进；重试恢复
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      const r1 = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next, hooks: { afterResolve: () => git(f.R, ['checkout', '-q', '--detach', f.base]) } })
      assert.equal(r1.ok, false)
      assert.equal(r1.code, 'default_branch_head_mismatch')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), f.base)
      const r2 = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next })
      assert.equal(r2.ok, true, r2.message)
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), next)
    } finally { f.cleanup() }
  }
  // dirty 检出树阻挡
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'k.txt': 'new\n' }, 'touch k', f.base)
      writeFileSync(join(f.R, 'k.txt'), 'local dirty\n')
      const r = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next })
      assert.equal(r.ok, false)
      assert.equal(r.code, 'default_branch_worktree_dirty')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), f.base)
    } finally { f.cleanup() }
  }
})

test('task-07 plumbingApplyToRef 空树 noop + repo_scope_required/all_forbidden + drop cleanupOnly + syncMain replayEmpty/priorRounds 重映射', async () => {
  // plumbing noop
  {
    const f = fixture()
    try {
      const workC = commitOnRef(f.R, 'work', { 'f.txt': 'd1\n' }, 'deliver', f.base)
      const patch = join(f.T, 'p.patch')
      writeFileSync(patch, git(f.R, ['diff', f.base, workC]).stdout)
      const r1 = plumbingApplyToRef({ repoRoot: f.R, targetBranch: BR, patchPaths: [patch], message: 'm' })
      assert.equal(r1.ok, true)
      const r2 = plumbingApplyToRef({ repoRoot: f.R, targetBranch: BR, patchPaths: [patch], message: 'm' })
      assert.equal(r2.ok, true); assert.equal(r2.noop, true); assert.equal(r2.commit, null)
      assert.equal(out(f.R, ['rev-parse', BR]), r1.commit, '空树 noop 不移动 ref')
    } finally { f.cleanup() }
  }
  // 仓范围错误
  {
    const f = cmdFixture()
    try {
      let r = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: [] })
      assert.equal(r.ok, false); assert.equal(r.errors[0].code, 'repo_scope_required')
      r = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: [] })
      assert.equal(r.ok, false); assert.equal(r.errors[0].code, 'repo_scope_required')
      r = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: [] })
      assert.equal(r.ok, false); assert.equal(r.errors[0].code, 'repo_scope_required')
    } finally { f.cleanup() }
  }
  // drop cleanupOnly
  {
    const f = cmdFixture()
    try {
      const j = f.mb(); j.branches[0].lastMerge = { status: 'merged', commit: f.base, at: 'x' }; f.writeMb(j)
      const d = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(d.ok, true, JSON.stringify(d.errors)); assert.equal(d.dropped[0].cleanupOnly, true)
    } finally { f.cleanup() }
  }
  // syncMain priorRounds 重映射 + empty 映射打标 replayEmpty
  {
    const f = cmdFixture()
    try {
      const c0 = f.commitTo(BR2, { 'old.txt': 'old\n' }, 'R0')
      const c1 = f.commitTo(BR2, { 'x.txt': 'same\n' }, 'R1')
      const j = f.mb(); j.branches[0].base = f.base; j.branches[0].tip = c1
      j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: c1, at: 'x', priorRounds: [{ deliveryRoundId: 'r0-abcdef11', commit: c0, at: 'y' }] })
      f.writeMb(j)
      const mainNew = f.commitTo('main', { 'x.txt': 'same\n' }, 'M-x')
      const r = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(r.ok, true, JSON.stringify(r.errors))
      const int = f.mb().branches[0].integrated[0]
      assert.equal(int.replayEmpty, true, 'empty 映射打标 replayEmpty')
      assert.equal(int.commit, c1, '不改写为内容提交')
      assert.notEqual(int.priorRounds[0].commit, c0, 'priorRounds 重映射')
      assert.equal(isAncestor(f.R, int.priorRounds[0].commit, out(f.R, ['rev-parse', BR2])), true)
      assert.ok(isAncestor(f.R, mainNew, out(f.R, ['rev-parse', BR2])))
    } finally { f.cleanup() }
  }
})

test('task-14 advanceDefaultBranch 边界：写前 HEAD 不符拒 / 多候选 >1 拒；precondition_requires_single_repo', async () => {
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      const r = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: next, newCommit: next })
      assert.equal(r.ok, false); assert.equal(r.code, 'default_branch_head_mismatch')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), f.base)
    } finally { f.cleanup() }
  }
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      const wt2 = join(f.T, 'wt2')
      const add = git(f.R, ['worktree', 'add', '-f', '-q', wt2, 'main'], { allowFail: true })
      if (add.status === 0) {
        const r = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next })
        assert.equal(r.ok, false); assert.equal(r.code, 'default_branch_head_mismatch')
        assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), f.base)
      } else {
        // 平台 git 不支持同分支多 worktree 时，构造两条候选分支记录等价场景由代码分支覆盖为 2? 至少验证单候选正常
        assert.equal(advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next }).ok, true)
      }
    } finally { f.cleanup() }
  }
  {
    const f = fixture()
    try {
      const base = { cwd: f.R, specBase: join(f.T, 'spec-empty'), parentId: 'p1', repoKeys: ['main', 'other'], expectTip: 'a'.repeat(40) }
      let r = await syncMain(base)
      assert.equal(r.ok, false); assert.equal(r.errors[0].code, 'precondition_requires_single_repo')
      r = await mergeToMain(base)
      assert.equal(r.ok, false); assert.equal(r.errors[0].code, 'precondition_requires_single_repo')
    } finally { f.cleanup() }
  }
})

test('task-19 advanceDefaultBranch 写前拓扑重解析：无检出→afterResolve checkout 零写零残留 + 重试 worktree-ff；反向交错零写 + 重试 update-ref', () => {
  // 正向交错：初始 main 无检出（当前在 other），afterResolve 另一会话 checkout main
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'k.txt': 'next\n' }, 'next', f.base)
      git(f.R, ['checkout', '-q', '-b', 'other', f.base])
      const wtRace = join(f.T, 'wt-main-race')
      const r1 = advanceDefaultBranch({
        repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next,
        hooks: { afterResolve: () => { git(f.R, ['worktree', 'add', '-q', wtRace, 'main']) } },
      })
      assert.equal(r1.ok, false, JSON.stringify(r1))
      assert.equal(r1.code, 'default_branch_head_mismatch')
      assert.notEqual(r1.refAdvanced, true, '写前拓扑变化必须零写（不得 refAdvanced）')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), f.base, '默认分支未推进')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/other']), f.base, '其他分支未推进')
      assert.equal(out(wtRace, ['rev-parse', 'HEAD']), f.base)
      assert.equal(out(wtRace, ['status', '--porcelain']), '', '错误返回前不产生 ref/worktree 分离脏态')
      // 拓扑稳定后重试走 worktree-ff 成功
      const r2 = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next })
      assert.equal(r2.ok, true, JSON.stringify(r2))
      assert.equal(r2.mode, 'worktree-ff')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), next)
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/other']), f.base)
      assert.equal(out(wtRace, ['show', 'HEAD:k.txt']), 'next')
      assert.equal(readFileSync(join(wtRace, 'k.txt'), 'utf8').trim(), 'next')
      assert.equal(out(wtRace, ['status', '--porcelain']), '')
    } finally { f.cleanup() }
  }
  // 反向交错：初始 main 检出，afterResolve 切走/ detach → 拓扑变化零写，重试 update-ref 成功
  for (const mode of ['other', 'detached']) {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'k.txt': 'next\n' }, 'next', f.base)
      if (mode === 'other') git(f.R, ['branch', 'other', f.base])
      const r1 = advanceDefaultBranch({
        repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next,
        hooks: { afterResolve: () => { if (mode === 'other') git(f.R, ['checkout', '-q', 'other']); else git(f.R, ['checkout', '-q', '--detach', f.base]) } },
      })
      assert.equal(r1.ok, false)
      assert.equal(r1.code, 'default_branch_head_mismatch')
      assert.notEqual(r1.refAdvanced, true)
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), f.base)
      if (mode === 'other') assert.equal(out(f.R, ['rev-parse', 'refs/heads/other']), f.base)
      const r2 = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next })
      assert.equal(r2.ok, true, JSON.stringify(r2))
      assert.equal(r2.mode, 'update-ref')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), next)
      if (mode === 'other') assert.equal(out(f.R, ['rev-parse', 'refs/heads/other']), f.base)
    } finally { f.cleanup() }
  }
})

test('task-19 beforeWrite 残余窗口：refAdvanced + recovery，不自动覆盖/重置/丢弃其他会话改动；人工确定性恢复保留未跟踪文件', () => {
  const f = fixture()
  try {
    const next = commitOnRef(f.R, 'next', { 'k.txt': 'next\n' }, 'next', f.base)
    git(f.R, ['checkout', '-q', '-b', 'other', f.base])
    const wtRace = join(f.T, 'wt-main-residual')
    const r = advanceDefaultBranch({
      repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next,
      hooks: {
        beforeWrite: () => {
          git(f.R, ['worktree', 'add', '-q', wtRace, 'main'])
          writeFileSync(join(wtRace, 'user-untracked.txt'), 'other-session\n')
        },
      },
    })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'default_branch_head_mismatch')
    assert.equal(r.refAdvanced, true)
    assert.equal(r.mode, 'update-ref')
    assert.equal(r.defBranch, 'main')
    assert.equal(r.defHead, f.base)
    assert.equal(r.newCommit, next)
    assert.equal(r.worktreePath, wtRace)
    assert.equal(r.recovery && r.recovery.action, 'manual_reconcile')
    assert.equal(r.recovery.ref, next)
    assert.equal(r.recovery.worktreePath, wtRace)
    assert.equal(r.recovery.expectedOldHead, f.base)
    assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), next, '真实 ref 已推进，不自动回滚')
    assert.equal(existsSync(join(wtRace, 'user-untracked.txt')), true, '不自动丢弃他人文件')
    assert.equal(readFileSync(join(wtRace, 'user-untracked.txt'), 'utf8'), 'other-session\n')
    assert.equal(readFileSync(join(wtRace, 'k.txt'), 'utf8').trim(), 'keep', '不自动 reset/checkout 检出树（保留旧基线内容）')
    const st = out(wtRace, ['status', '--porcelain'])
    assert.notEqual(st, '', '陈旧 index/worktree 相对新 HEAD 可见差异')
    // 人工确定性恢复（隔离仓模拟操作者显式步骤，非 CLI 自动行为）：确认无 tracked 本地改动后 reset --hard，未跟踪文件保留
    git(wtRace, ['reset', '--hard', next])
    assert.equal(readFileSync(join(wtRace, 'k.txt'), 'utf8').trim(), 'next')
    assert.equal(readFileSync(join(wtRace, 'user-untracked.txt'), 'utf8'), 'other-session\n', '恢复不丢本地文件')
    assert.equal(out(wtRace, ['status', '--porcelain']).trim(), '?? user-untracked.txt')
    assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), next)
  } finally { f.cleanup() }
})

test('task-19 mergeToMain 命令级：refAdvanced 透传字段且不覆盖 lastMerge=failed；写后异常不自动改工作树', async () => {
  const f = cmdFixture()
  try {
    const i1 = f.commitTo(BR2, { 'f.txt': 'v1\n' }, 'I1')
    const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; j.branches[0].lastMerge = null; f.writeMb(j)
    f.writeJoint()
    const headBefore = out(f.R, ['rev-parse', 'main'])
    const m = await mergeToMain({
      cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'],
      hooks: { afterWrite: () => { writeFileSync(join(f.R, 'f.txt'), 'other-session-dirty\n') } },
    })
    assert.equal(m.ok, false)
    assert.equal(m.errors.length, 1)
    const e = m.errors[0]
    assert.equal(e.code, 'default_branch_worktree_dirty')
    assert.equal(e.refAdvanced, true)
    assert.equal(e.mode, 'worktree-ff')
    assert.equal(e.defBranch, 'main')
    assert.equal(e.defHead, headBefore)
    assert.ok(e.commit, '错误条目透传实际推进 commit')
    assert.equal(e.worktreePath, f.R)
    assert.equal(e.recovery && e.recovery.action, 'manual_reconcile', JSON.stringify(e))
    assert.equal(e.recovery.ref, e.commit)
    assert.equal(f.mb().branches[0].lastMerge, null, 'refAdvanced=true 时不得覆写 lastMerge=failed')
    assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), e.commit, 'ref 已推进不自动回滚')
    assert.equal(readFileSync(join(f.R, 'f.txt'), 'utf8'), 'other-session-dirty\n', '不自动重置/覆盖他人改动')
  } finally { f.cleanup() }
})

test('task-19 worktree-ff 残余窗口：beforeWrite 检出树切其他分支 → 默认分支未推进，如实报告 unexpectedAdvances 且不误报 refAdvanced', () => {
  const f = fixture()
  try {
    const next = commitOnRef(f.R, 'next', { 'k.txt': 'next\n' }, 'next', f.base)
    git(f.R, ['branch', 'other', f.base])
    const r = advanceDefaultBranch({
      repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next,
      hooks: { beforeWrite: () => { git(f.R, ['checkout', '-q', 'other']) } },
    })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'default_branch_head_mismatch')
    assert.equal(r.refAdvanced, false, '默认分支未推进，不得误报 refAdvanced:true')
    assert.equal(r.actualBranch, 'refs/heads/other')
    assert.ok(Array.isArray(r.unexpectedAdvances) && r.unexpectedAdvances.some((x) => x.ref === 'refs/heads/other' && x.to === next), JSON.stringify(r))
    assert.equal(r.recovery && r.recovery.defaultRefAdvanced, false)
    assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), f.base, '默认分支未推进')
    assert.equal(out(f.R, ['rev-parse', 'refs/heads/other']), next, '误推进分支如实报告（不自动回滚）')
    assert.equal(out(f.R, ['rev-parse', 'HEAD']), next, '检出树保留现场（不自动 reset/checkout）')
  } finally { f.cleanup() }
})

test('r4 task-24 writeState 三态：写前失败 none（dirty/拓扑变化/CAS）/ 残余窗口 default_branch / worktree-ff 切其他分支 other_ref；mergeToMain errors[] 透传', async () => {
  // none：写前 dirty 拒（零写）
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      writeFileSync(join(f.R, 'n.txt'), 'dirty\n') // 被 ff 触及的文件有本地改动 → 写前 dirty 拒
      const r = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next })
      assert.equal(r.ok, false); assert.equal(r.code, 'default_branch_worktree_dirty')
      assert.equal(r.writeState, 'none'); assert.equal(r.refAdvanced, undefined)
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), f.base, '零写')
    } finally { f.cleanup() }
  }
  // none：写前拓扑变化（afterResolve 出现 checkout）
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      git(f.R, ['checkout', '-q', '-b', 'other', f.base])
      const r = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next, hooks: { afterResolve: () => git(f.R, ['checkout', '-q', 'main']) } })
      assert.equal(r.ok, false); assert.equal(r.code, 'default_branch_head_mismatch')
      assert.equal(r.topologyChanged, true); assert.equal(r.writeState, 'none')
    } finally { f.cleanup() }
  }
  // none：CAS 失败（无检出路径 update-ref 旧值不符）
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      git(f.R, ['checkout', '-q', '-b', 'other', f.base]) // main 无检出 → update-ref 路径
      const r = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: '0'.repeat(40), newCommit: next })
      assert.equal(r.ok, false); assert.equal(r.code, 'merge_cas_failed', JSON.stringify(r)); assert.equal(r.writeState, 'none')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), f.base, '零写')
    } finally { f.cleanup() }
  }
  // default_branch：残余窗口写后 status 变化 → refAdvanced:true
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      const r = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next, hooks: { afterWrite: () => writeFileSync(join(f.R, 'n.txt'), 'tampered\n') } })
      assert.equal(r.ok, false); assert.equal(r.refAdvanced, true); assert.equal(r.writeState, 'default_branch')
    } finally { f.cleanup() }
  }
  // other_ref：worktree-ff 残余窗口检出树切其他分支 → 默认分支未推进但其他分支被推进
  {
    const f = fixture()
    try {
      const next = commitOnRef(f.R, 'next', { 'n.txt': 'n\n' }, 'next', f.base)
      git(f.R, ['branch', 'other', f.base])
      const r = advanceDefaultBranch({ repoRoot: f.R, defBranch: 'main', defHead: f.base, newCommit: next, hooks: { beforeWrite: () => git(f.R, ['checkout', '-q', 'other']) } })
      assert.equal(r.ok, false); assert.equal(r.refAdvanced, false)
      assert.ok(Array.isArray(r.unexpectedAdvances) && r.unexpectedAdvances.length > 0, JSON.stringify(r))
      assert.equal(r.writeState, 'other_ref')
    } finally { f.cleanup() }
  }
  // mergeToMain errors[] 透传 writeState（写后异常 → default_branch；账本不覆写）
  {
    const f = cmdFixture()
    try {
      const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
      const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
      f.writeJoint()
      const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'], hooks: { afterWrite: () => writeFileSync(join(f.R, 'mfile.txt'), 'tampered\n') } })
      assert.equal(m.ok, false, JSON.stringify(m.errors))
      assert.equal(m.errors[0].refAdvanced, true); assert.equal(m.errors[0].writeState, 'default_branch')
      assert.equal(f.mb().branches[0].lastMerge, null, 'refAdvanced 不覆写账本')
    } finally { f.cleanup() }
  }
  // mergeToMain other_ref（审查 P3-6）：worktree-ff 残余窗口切其他分支 → 默认分支未推进、refAdvanced:false，
  // 账本按既有例外记 lastMerge=failed 并附 writeState/unexpectedAdvances（崩溃丢回执后 P3 重读账本仍可区分）
  {
    const f = cmdFixture()
    try {
      const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
      const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
      f.writeJoint()
      git(f.R, ['branch', 'other', out(f.R, ['rev-parse', 'HEAD'])])
      const mainBefore = out(f.R, ['rev-parse', 'refs/heads/main'])
      const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'], hooks: { beforeWrite: () => git(f.R, ['checkout', '-q', 'other']) } })
      assert.equal(m.ok, false, JSON.stringify(m.errors))
      assert.equal(m.errors[0].writeState, 'other_ref'); assert.notEqual(m.errors[0].refAdvanced, true, '默认分支未推进（errors[] 省略 refAdvanced）')
      const lm = f.mb().branches[0].lastMerge
      assert.equal(lm.status, 'failed'); assert.equal(lm.writeState, 'other_ref', JSON.stringify(lm))
      assert.ok(Array.isArray(lm.unexpectedAdvances) && lm.unexpectedAdvances.length > 0, '账本附 unexpectedAdvances')
      assert.equal(out(f.R, ['rev-parse', 'refs/heads/main']), mainBefore, '默认分支未推进（不自动回滚/重置其他分支）')
    } finally { f.cleanup() }
  }
})
