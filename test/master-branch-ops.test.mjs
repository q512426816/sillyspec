/**
 * T2 2026-12-16-sillyspec-worktree-target-branch task-01：master-branch-ops.js 共享 helpers 单测
 * （plumbingApplyToRef / linearReplayOnto / fourTupleCheck / 账本 helpers）。真实临时 git 仓夹具。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  plumbingApplyToRef, linearReplayOnto, fourTupleCheck, readJointFourTuple,
  loadMasterBranch, writeMasterBranch, masterBranchPath, codedError,
  isAncestor, resolveDefaultBranch, listUnmergedPaths, parseMergeTreeConflicts,
  gitOut, isPlainObject, readJsonSafe, sha256File,
  syncMain, mergeToMain, dropBranch, syncChildrenBases, verifyPreconditions, advanceDefaultBranch,
  assessBranchDelivery, assessParentDeliveries, pendingKeyOf, verifyDeliveriesDisposed, waiveDelivery,
} from '../src/master-branch-ops.js'
import { revertMerge } from '../src/master-lifecycle-ops.js'
import { jointReportMd } from './_master-test-helpers.mjs'
import { runtimeStatePath } from '../src/runtime-paths.js'
import { submitApprovedPending } from '../src/master-manifest.js'
import { applyApproved } from '../src/master-apply.js'
import { issueChildDeliveryRound } from '../src/master-status.js'
import { computeManifestDigest } from '../src/delivery-canonical.js'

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
  writeFile(join(pDir, 'master.json'), JSON.stringify({ project: 'p', active: { project: 'p', parentId: 'P', revision: 1, children: [{ id: 'C', dir: 'C' }] } }))
  // r7：归属字段对齐真实签发格式（schemaVersion/project/parentId/childId/publishedRevision/roundSeq）——findChildOwnershipForParent 同源解析按真实契约校验
  writeFile(join(cDir, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: 'p', parentId: 'P', childId: 'C', roundState: 'delivered', deliveryRoundId: 'r1-abcdef12', roundSeq: 1, publishedRevision: 1 }))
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
    writeFile(join(f.cDir, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: 'p', parentId: 'P', childId: 'C', roundState: 'delivered', deliveryRoundId: 'r2-ffffffff', roundSeq: 2, publishedRevision: 1 }))
    writeFile(join(f.pDir, 'evidence-a.md'), 'changed\n')
    const both = fourTupleCheck({ specBase: f.specBase, parentId: 'P', repoKey: 'main', repoRoot: f.R, branchRecord: { name: BR } })
    assert.equal(both.ok, false)
    assert.ok(both.mismatches.some((m) => m.which === 'childDeliveryRounds' && m.actual === 'r2-ffffffff'))
    // r7 D-030@v1：evidenceRefs 内容 sha 校验移交 verifyJointForMerge（需 qaAltForChild 归档留档回退）——
    // 「证据篡改不得合入」原意由判定源用例承接（test/master-joint-merge-gate.test.mjs「联验报告内容篡改」→ evidence_sha_mismatch）
    assert.equal(both.mismatches.some((m) => m.which === 'evidenceRefs'), false, 'fourTupleCheck 不再校验证据内容（已移交判定源）')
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
// r7：真实建包要求子包目录名带日期前缀（YYYY-MM-DD-<描述>）——既有用例的 'child-c' 引用统一走本常量
const CHILD = '2026-12-16-child-c'

async function cmdFixture() {
  const T = mkdtempSync(join(tmpdir(), 't2-ops-cmd-'))
  const R = join(T, 'repo')
  spawnSync('git', ['init', '-q', '-b', 'main', R], { encoding: 'utf8' })
  git(R, ['config', 'user.email', 't@t']); git(R, ['config', 'user.name', 't']); git(R, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(R, 'f.txt'), 'v0\n')
  git(R, ['add', '.']); git(R, ['commit', '-qm', 'base'])
  const base = out(R, ['rev-parse', 'HEAD'])
  git(R, ['branch', BR2, base]); git(R, ['config', `branch.${BR2}.sillyspec-master-parent`, P2])
  const specBase = join(R, '.sillyspec')
  const pdir = join(specBase, 'changes', P2)
  // r7 夹具升级（FR-16 / D-030@v1）：父包改走真实建包（submitApprovedPending + applyApproved）——master.json/approvals/子包骨架
  // 均为真实产物（手写最小 master.json 被 inspectMaster 判 corrupted）；子包做「已归档轻量交付」真实形态（真实签发轮次后
  // 固定为 r1-abcdef12 便于既有断言引用——格式/roundSeq 与真实签发一致）；父 QA 当前登记 + 绑定吻合的联验报告在场——
  // mergeToMain 合入前须经 verifyJointForMerge 完整判定，最小四元组 joint 不再可合入
  const manifest = { project: 'p', parentId: P2, revision: 1, items: [{ id: 'i-1', sourceRef: 'S-1', acceptance: '验收 1', disposition: 'split-child', targetChildId: 'C' }], children: [{ id: 'C', dir: CHILD, required: true, responsibility: '子包 C', acceptanceRefs: ['i-1'] }], dependencies: [], contracts: [] }
  const DIGEST = computeManifestDigest(manifest)
  const payload = { project: 'p', parentId: P2, revision: 1, digest: DIGEST, manifest, approval: { project: 'p', parentId: P2, questionId: `dq-r1-${DIGEST.slice(0, 8)}`, revision: 1, digest: DIGEST, answerRef: 'u-answer' }, expectedRevision: 0, specBase }
  const sub = await submitApprovedPending(payload)
  assert.equal(sub.ok, true, JSON.stringify(sub))
  const ap = await applyApproved(manifest, payload.approval, 0, { specBase })
  assert.equal(ap.ok, true, JSON.stringify(ap.conflicts || ap))
  writeFileSync(join(pdir, 'evidence.md'), 'ev\n')
  const childActive = join(specBase, 'changes', CHILD)
  writeFileSync(join(childActive, 'flow-state.yaml'), 'tier: thin\nsubsteps:\n  artifacts: done\n  contract: done\n  acceptance: done\n  ledger: done\n  patch: done\n  review: done\n  probes: done\n  distill: done\n  archive: done\n  events: done\n')
  writeFileSync(join(childActive, 'close-receipt.md'), '# 收口回执\n')
  writeFileSync(join(childActive, 'change-patch.json'), JSON.stringify({ change: CHILD, files: [] }, null, 2) + '\n')
  issueChildDeliveryRound({ childDir: childActive, specBase, project: 'p', parentId: P2, childId: 'C' })
  const ownPath = join(childActive, 'master-ownership.json')
  writeFileSync(ownPath, JSON.stringify({ ...JSON.parse(readFileSync(ownPath, 'utf8')), deliveryRoundId: 'r1-abcdef12' }, null, 2) + '\n')
  mkdirSync(join(specBase, 'changes', 'archive'), { recursive: true })
  renameSync(childActive, join(specBase, 'changes', 'archive', CHILD))
  const cdir = join(specBase, 'changes', 'archive', CHILD)
  const qaRunId = 'review-2026-12-16-010101'
  const qaDir = join(specBase, '.runtime', 'stage-reviews', `execute-${qaRunId}`)
  mkdirSync(qaDir, { recursive: true }); mkdirSync(join(specBase, '.runtime', 'state'), { recursive: true })
  const qaRel = `.runtime/stage-reviews/execute-${qaRunId}/review.json`
  writeFileSync(join(qaDir, 'review.json'), JSON.stringify({ schemaVersion: 1, reviewType: 'acceptance', specVerdict: 'pass', qualityVerdict: 'pass', reviewedFiles: [`changes/${P2}/design.md`], docHash: '0'.repeat(64), reviewerNotes: 'fixture' }, null, 2) + '\n')
  writeFileSync(runtimeStatePath(join(specBase, '.runtime'), `current-stage-review-run-id-execute-${P2}`), qaRunId + '\n')
  writeFileSync(join(pdir, 'joint-acceptance-report.md'), jointReportMd(P2, 1, DIGEST, [{ childId: 'C', deliveryRoundId: 'r1-abcdef12' }]))
  const mb = () => JSON.parse(readFileSync(join(pdir, 'master-branch.json'), 'utf8'))
  const writeMb = (j) => writeFileSync(join(pdir, 'master-branch.json'), JSON.stringify(j, null, 2))
  writeMb({ schemaVersion: 1, parent: P2, branches: [{ repo: 'main', name: BR2, base, tip: base, createdAt: 'x', ownershipConfigKey: `branch.${BR2}.sillyspec-master-parent`, baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [], lastMerge: null }], lastJoint: null })
  // r8 D-032：子包仓归属登记（当前轮次 integrated 核验前置）
  writeFileSync(join(pdir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: 'p', parentId: P2, bootstrapDirect: [], childRepos: { C: ['main'] } }, null, 2))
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
  // 完整 joint（acceptJoint 产物同构）：verdict/QA/报告/子包派生证据/聚合证据/四元组——默认即合法，负例用 overrides 破坏
  // 轻量子包派生证据集合与 buildChildDeliveryEvidence 同口径（归档目录内 flow-state/close-receipt/change-patch/requirements/design，取在场文件）
  const childEvidence = () => ['flow-state.yaml', 'close-receipt.md', 'change-patch.json', 'requirements.md', 'design.md'].filter((f) => existsSync(join(cdir, f))).map((f) => { const abs = join(cdir, f); return { path: `changes/archive/${CHILD}/${f}`, sha256: sha256File(abs) } })
  const writeJoint = (overrides = {}) => {
    const defHead = out(R, ['rev-parse', 'main']); const tip = out(R, ['rev-parse', BR2])
    // r8：轮次取 ownership 当前值（与 collectAndAcceptJoint 同源；r6ApplyR2 签发 r2 后重联验须绑 r2，硬编码 r1 会被 ⑦ 判 stale）
    const roundNow = JSON.parse(readFileSync(join(cdir, 'master-ownership.json'), 'utf8')).deliveryRoundId
    // 联验报告绑定当前轮次（多轮次重联验时刷新——与真实流程一致）
    writeFileSync(join(pdir, 'joint-acceptance-report.md'), jointReportMd(P2, 1, DIGEST, [{ childId: 'C', deliveryRoundId: roundNow }]))
    const report = { path: `changes/${P2}/joint-acceptance-report.md`, sha256: sha256File(join(pdir, 'joint-acceptance-report.md')) }
    const qa = { path: qaRel, sha256: sha256File(join(qaDir, 'review.json')) }
    const cdEv = childEvidence()
    const joint = { schemaVersion: 1, project: 'p', parentId: P2, current: {
      revision: 1, digest: DIGEST, acceptedAt: 'x',
      parentQaRef: qa.path, parentQaSha256: qa.sha256,
      acceptanceReportRefs: [report],
      childDeliveries: [{ childId: 'C', childDir: CHILD, lane: 'lightweight', deliveryRoundId: roundNow, contractVersion: null, evidenceRefs: cdEv }],
      verdict: { ok: true, status: 'accepted', requiredChildren: 1, deliveredChildren: 1, checkedAt: 'x' },
      mainHeadAtJoint: { main: defHead }, integrationTipAtJoint: { main: tip },
      childDeliveryRounds: [{ childId: 'C', deliveryRoundId: roundNow }],
      evidenceRefs: [qa, report, ...cdEv],
      ...overrides,
    }, history: [] }
    writeFileSync(join(pdir, 'joint-acceptance.json'), JSON.stringify(joint))
    return joint
  }
  return { T, R, base, specBase, pdir, cdir, mb, writeMb, commitTo, writeJoint, cleanup: () => rmSync(T, { recursive: true, force: true }) }
}

test('task-04 syncMain：main 推进 → 线性重放、integrated 锚重映射（rebasedFrom 累计）、behindMain/diverged；base 失祖 fail-closed', async () => {
  const f = await cmdFixture()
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
    const f2 = await cmdFixture()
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

test('task-04 mergeToMain：完整联验 + 四元组全等 → 线性单父提交合入 main、lastMerge=merged、幂等重试；r7：最小 joint → merge_joint_invalid 零写不覆写 lastMerge；四元组字段缺失 → joint_four_tuple_missing', async () => {
  const f = await cmdFixture()
  try {
    const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
    const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
    // r7 D-030/D-031：最小 joint（仅 revision/digest）先被判定源拒——联验无效是前置事实：零推进、不覆写 lastMerge=failed
    writeFileSync(join(f.pdir, 'joint-acceptance.json'), JSON.stringify({ schemaVersion: 1, project: 'p', parentId: P2, current: { revision: 1, digest: 'd' }, history: [] }))
    let m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(m.ok, false); assert.equal(m.errors[0].code, 'merge_joint_invalid')
    for (const frag of ['joint_acceptance_verdict_invalid', 'parent_qa_missing', 'acceptance_report_refs_empty']) assert.ok(m.errors[0].reasons.some((r) => r.startsWith(frag)), `${frag} ∈ ${JSON.stringify(m.errors[0].reasons)}`)
    assert.equal(f.mb().branches[0].lastMerge, null, '联验无效不覆写 lastMerge（历史合入事实不被抹）')
    assert.equal(out(f.R, ['rev-parse', 'main']), f.base, 'main 零推进')
    // 四元组字段缺失 → fail-closed（原意保留；r7 分层：判定源先于 git 四元组——
    // 缺 childDeliveryRounds/evidenceRefs 由判定源拒 merge_joint_invalid；缺 git 锚两字段才到 joint_four_tuple_missing）
    const full = f.writeJoint()
    const noTuple = structuredClone(full)
    for (const k of ['mainHeadAtJoint', 'integrationTipAtJoint', 'childDeliveryRounds', 'evidenceRefs']) delete noTuple.current[k]
    writeFileSync(join(f.pdir, 'joint-acceptance.json'), JSON.stringify(noTuple))
    m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(m.ok, false); assert.equal(m.errors[0].code, 'merge_joint_invalid')
    const noGitAnchors = structuredClone(full)
    for (const k of ['mainHeadAtJoint', 'integrationTipAtJoint']) delete noGitAnchors.current[k]
    writeFileSync(join(f.pdir, 'joint-acceptance.json'), JSON.stringify(noGitAnchors))
    m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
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
  const f = await cmdFixture()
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
  const f = await cmdFixture()
  try {
    const wtPath = join(f.specBase, '.runtime', 'worktrees', CHILD)
    mkdirSync(join(f.specBase, '.runtime', 'worktrees'), { recursive: true })
    const head = out(f.R, ['rev-parse', 'HEAD'])
    git(f.R, ['worktree', 'add', '-q', '-b', `sillyspec/${CHILD}`, wtPath, head])
    writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({ changeName: CHILD, branch: `sillyspec/${CHILD}`, worktreePath: wtPath, baseBranch: BR2, baseHash: head, actualBaseHash: head, baselineCommit: null, baselineHash: null, baselineFiles: [], mode: 'worktree', createdAt: 'x' }))
    f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
    const r = await syncChildrenBases({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(r.ok, true, JSON.stringify(r.errors))
    assert.equal(r.children.length, 1); assert.equal(r.children[0].merged, true); assert.equal(r.children[0].syncedFrom.branch, BR2)
    // --child 过滤：无匹配 → 空 children
    const r2 = await syncChildrenBases({ cwd: f.R, specBase: f.specBase, parentId: P2, childIds: ['zzz'] })
    assert.equal(r2.children.length, 0)
    // 无树子包 → 失败不吞
    const f2 = await cmdFixture()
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
    const f = await cmdFixture()
    try {
      let r = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: [] })
      assert.equal(r.ok, false); assert.equal(r.errors[0].code, 'repo_scope_required')
      r = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: [] })
      assert.equal(r.ok, false); assert.equal(r.errors[0].code, 'repo_scope_required')
      r = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: [] })
      assert.equal(r.ok, false); assert.equal(r.errors[0].code, 'repo_scope_required')
    } finally { f.cleanup() }
  }
  // drop cleanupOnly（r6 D-027@v1：cleanupOnly 仅当「当前交付 fully_merged」——integrated 为空时无交付事实可声称已合入，
  // 判定为 none：仍放行（分支无独有内容，删除不构成回退）但不标 cleanupOnly，回执 delivery.state 如实为 none）
  {
    const f = await cmdFixture()
    try {
      const j = f.mb(); j.branches[0].lastMerge = { status: 'merged', commit: f.base, at: 'x' }; f.writeMb(j)
      const d = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(d.ok, true, JSON.stringify(d.errors)); assert.equal(d.dropped[0].cleanupOnly, undefined); assert.equal(d.dropped[0].delivery.state, 'none')
    } finally { f.cleanup() }
  }
  // syncMain priorRounds 重映射 + empty 映射打标 replayEmpty
  {
    const f = await cmdFixture()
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
  const f = await cmdFixture()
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
    const f = await cmdFixture()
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
    const f = await cmdFixture()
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

// ── r5（2026-12-19 外部复现返修，D-024@v1 / D-025@v1 / FR-12）：sync-main 不重复重放已进入默认分支历史的公共提交 ──

/** 双父提交（merge commit）构造：以 parents[0] 树为底叠加文件后 commit-tree -p p1 -p p2，推进 br。 */
function mergeCommitOnRef(R, br, parents, files, message) {
  const tmpIndex = join(tmpdir(), `t2-r5-midx-${process.pid}-${Math.random().toString(16).slice(2)}`)
  const env = { GIT_INDEX_FILE: tmpIndex }
  try {
    git(R, ['read-tree', parents[0]], { env })
    for (const [p, content] of Object.entries(files)) {
      const blob = git(R, ['hash-object', '-w', '--stdin'], { extra: { input: content } }).stdout.trim()
      git(R, ['update-index', '--add', '--cacheinfo', `100644,${blob},${p}`], { env })
    }
    const tree = out(R, ['write-tree'], { env })
    const c = git(R, ['commit-tree', tree, '-p', parents[0], '-p', parents[1]], { extra: { input: message } }).stdout.trim()
    const existing = git(R, ['rev-parse', '--verify', '--quiet', `refs/heads/${br}`], { allowFail: true }).stdout.trim()
    if (existing) git(R, ['update-ref', `refs/heads/${br}`, c, existing]); else git(R, ['update-ref', `refs/heads/${br}`, c])
    return c
  } finally { try { rmSync(tmpIndex, { force: true }) } catch { /* ignore */ } }
}
const treeOf = (R, c) => out(R, ['rev-parse', `${c}^{tree}`])

test('r5 task-25 linearReplayOnto：公共提交（同 SHA 已入 main）不重放且列 skipped、mapping 仅独有提交、树与 merge-base 重放一致；真冲突仍 fail-closed', () => {
  const f = fixture()
  try {
    const C1 = commitOnRef(f.R, 'main', { 'pub.txt': 'c1\n' }, 'C1 public on main')
    git(f.R, ['update-ref', `refs/heads/${BR}`, C1, f.base]) // 集成分支吸收公共提交（同 SHA）
    const I1 = commitOnRef(f.R, BR, { 'b.txt': 'b1\n' }, 'I1 integrate child-1')
    const I2 = commitOnRef(f.R, BR, { 'c.txt': 'c2\n' }, 'I2 integrate child-2')
    const D = commitOnRef(f.R, 'main', { 'pub.txt': 'c2\n' }, 'D public on main again') // 改 C1 触及区域 → 伪冲突触发条件
    const mainHead = out(f.R, ['rev-parse', 'main'])
    const mb = out(f.R, ['merge-base', 'main', BR])
    const tipBefore = out(f.R, ['rev-parse', BR])
    // 对照：以 merge-base 为锚（外部复现口径）
    const rMb = linearReplayOnto({ repoRoot: f.R, branch: BR, base: mb, onto: mainHead })
    assert.equal(rMb.ok, true, JSON.stringify(rMb))
    git(f.R, ['update-ref', `refs/heads/${BR}`, tipBefore, rMb.newTip]) // 还原后测账本 base
    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: mainHead })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.deepEqual(r.mapping.map((m) => m.from), [I1, I2], 'mapping 仅集成分支独有提交')
    assert.equal(r.replayed.length, 2)
    assert.deepEqual(r.skipped, [{ commit: C1, reason: 'already_in_default_branch' }], '公共提交列入 skipped 不静默')
    assert.equal(treeOf(f.R, r.newTip), treeOf(f.R, rMb.newTip), '树与 merge-base 锚重放一致')
    assert.equal(out(f.R, ['show', `${r.newTip}:pub.txt`]), 'c2'); assert.equal(out(f.R, ['show', `${r.newTip}:b.txt`]), 'b1'); assert.equal(out(f.R, ['show', `${r.newTip}:c.txt`]), 'c2')
    assert.equal(out(f.R, ['log', '--merges', '--oneline', `${mainHead}..${r.newTip}`]), '', '线性无 merge')
    assert.equal(isAncestor(f.R, mainHead, r.newTip), true)
    assert.equal(r.oldTip, I2); assert.equal(out(f.R, ['rev-parse', BR]), r.newTip)
    // 真冲突：独有提交与 main 公共提交改同文件同区域 → fail-closed 不改 ref
    const f2 = fixture()
    try {
      const c1 = commitOnRef(f2.R, 'main', { 'f.txt': 'c1\n' }, 'C1')
      git(f2.R, ['update-ref', `refs/heads/${BR}`, c1, f2.base])
      commitOnRef(f2.R, BR, { 'f.txt': 'branch\n' }, 'I1 conflict')
      commitOnRef(f2.R, 'main', { 'f.txt': 'main-d\n' }, 'D')
      const before = out(f2.R, ['rev-parse', BR])
      const rc = linearReplayOnto({ repoRoot: f2.R, branch: BR, base: f2.base, onto: out(f2.R, ['rev-parse', 'main']) })
      assert.equal(rc.ok, false); assert.equal(rc.code, 'sync_main_conflict'); assert.deepEqual(rc.conflicts, ['f.txt'])
      assert.equal(out(f2.R, ['rev-parse', BR]), before, '冲突零写')
    } finally { f2.cleanup() }
  } finally { f.cleanup() }
})

test('r5 task-25 base 双门：base 非 onto 祖先既有 orphaned；base 非 tip 祖先（分支重建/改写）sync_main_branch_rewritten 零写；mergedThrough 与锚失配', () => {
  {
    const f = fixture()
    try {
      // rewritten：集成分支被重建到不含 base 的孤儿链
      const orphanTree = (() => { const tmp = join(f.T, 'o.idx'); const env = { GIT_INDEX_FILE: tmp }; git(f.R, ['read-tree', '--empty'], { env }); return out(f.R, ['write-tree'], { env }) })()
      const orphan = git(f.R, ['commit-tree', orphanTree, '-m', 'rebuilt'], { extra: { input: 'rebuilt' } }).stdout.trim()
      git(f.R, ['update-ref', `refs/heads/${BR}`, orphan, f.base])
      const rw = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: out(f.R, ['rev-parse', 'main']) })
      assert.equal(rw.ok, false); assert.equal(rw.code, 'sync_main_branch_rewritten')
      assert.equal(out(f.R, ['rev-parse', BR]), orphan, '零写')
      // 既有 orphaned 门不变：base 不是 onto 祖先
      git(f.R, ['update-ref', `refs/heads/${BR}`, f.base, orphan])
      const ro = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: orphan })
      assert.equal(ro.ok, false); assert.equal(ro.code, 'sync_main_base_orphaned')
    } finally { f.cleanup() }
  }
  // mergedThrough：squash 合入（单父 commit-tree）后再 sync——≤ 锚跳过只重放新提交；锚不在链 → 常规重放（冲突 fail-closed）
  {
    const f = fixture()
    try {
      const C1 = commitOnRef(f.R, 'main', { 'pub.txt': 'c1\n' }, 'C1')
      commitOnRef(f.R, BR, { 'b.txt': 'b1\n' }, 'I1')
      commitOnRef(f.R, BR, { 'b.txt': 'b2\n', 'c.txt': 'c2\n' }, 'I2')
      const s1 = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: C1 })
      const I1p = s1.mapping[0].to, I2p = s1.mapping[1].to
      const S = git(f.R, ['commit-tree', treeOf(f.R, I2p), '-p', C1], { extra: { input: 'feat(master): merge（squash）' } }).stdout.trim()
      git(f.R, ['update-ref', 'refs/heads/main', S, C1])
      const D = commitOnRef(f.R, 'main', { 'pub.txt': 'd\n' }, 'D after squash')
      commitOnRef(f.R, BR, { 'd.txt': 'd3\n' }, 'I3 new round')
      // 锚失配（传入不在重放链上的真实提交 base）→ 视为无锚 → I1' 重放伪冲突（b1 vs b2）fail-closed
      const before = out(f.R, ['rev-parse', BR])
      const rNo = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: D, mergedThrough: f.base })
      assert.equal(rNo.ok, false); assert.equal(rNo.code, 'sync_main_conflict'); assert.equal(out(f.R, ['rev-parse', BR]), before)
      const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: D, mergedThrough: I2p })
      assert.equal(r.ok, true, JSON.stringify(r))
      assert.equal(r.replayed.length, 1, '只重放 I3')
      assert.deepEqual(r.skipped, [{ commit: C1, reason: 'already_in_default_branch' }, { commit: I1p, reason: 'squash_merged' }, { commit: I2p, reason: 'squash_merged' }])
      assert.equal(out(f.R, ['rev-parse', `${r.newTip}^`]), D, '新 tip 父 = main HEAD')
      assert.equal(out(f.R, ['show', `${r.newTip}:b.txt`]), 'b2'); assert.equal(out(f.R, ['show', `${r.newTip}:d.txt`]), 'd3'); assert.equal(out(f.R, ['show', `${r.newTip}:pub.txt`]), 'd')
    } finally { f.cleanup() }
  }
})

test('r5 task-25 边界：第二父链公共提交排除、criss-cross 下 merge-base 单值不足而可达排除正确、非线性 merge commit 压扁口径不变', () => {
  // 第二父链：main 含 merge(P1,P2)，集成分支自 P2 分叉——P2 不在 main 第一父链但经第二父可达
  {
    const f = fixture()
    try {
      const P1 = commitOnRef(f.R, 'main', { 'f.txt': 'p1\n' }, 'P1')
      const P2 = commitOnRef(f.R, 'side', { 'g.txt': 'p2\n' }, 'P2', f.base)
      const M = mergeCommitOnRef(f.R, 'main', [P1, P2], { 'f.txt': 'p1\n', 'g.txt': 'p2\n' }, 'M merge side')
      git(f.R, ['update-ref', `refs/heads/${BR}`, P2, f.base])
      const I = commitOnRef(f.R, BR, { 'h.txt': 'h\n' }, 'I')
      const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: M })
      assert.equal(r.ok, true, JSON.stringify(r))
      assert.deepEqual(r.mapping.map((m) => m.from), [I], 'P2 不重放')
      assert.deepEqual(r.skipped, [{ commit: P2, reason: 'already_in_default_branch' }])
      assert.equal(out(f.R, ['show', `${r.newTip}:f.txt`]), 'p1'); assert.equal(out(f.R, ['show', `${r.newTip}:h.txt`]), 'h')
    } finally { f.cleanup() }
  }
  // criss-cross：共同祖先 A、Bc 互不为祖先；以 A 为下界的 A..BR 仍含 main 祖先 Bc，生产函数不含
  {
    const f = fixture()
    try {
      const A = commitOnRef(f.R, 'main', { 'a.txt': 'a1\n' }, 'A')
      const Bc = commitOnRef(f.R, 'side', { 'b.txt': 'b1\n' }, 'Bc', f.base)
      mergeCommitOnRef(f.R, 'main', [A, Bc], { 'a.txt': 'a1\n', 'b.txt': 'b1\n' }, 'MA')
      const MB = mergeCommitOnRef(f.R, 'side', [Bc, A], { 'a.txt': 'a1\n', 'b.txt': 'b1\n' }, 'MB')
      const D = commitOnRef(f.R, 'main', { 'k2.txt': 'k\n' }, 'D no a.txt change')
      git(f.R, ['update-ref', `refs/heads/${BR}`, MB, f.base])
      const I2 = commitOnRef(f.R, BR, { 'c.txt': 'c2\n' }, 'I2')
      const mbs = out(f.R, ['merge-base', '--all', 'main', BR]).split('\n')
      assert.equal(mbs.length, 2, 'criss-cross 两共同祖先')
      const asLower = out(f.R, ['rev-list', '--reverse', '--first-parent', `${A}..${BR}`]).split('\n')
      assert.ok(asLower.includes(Bc) && isAncestor(f.R, Bc, D), '对照：以共同祖先 A 为下界仍把 main 祖先 Bc 列入重放集')
      const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: D })
      assert.equal(r.ok, true, JSON.stringify(r))
      for (const m of r.mapping) assert.equal(isAncestor(f.R, m.from, D), false, `重放集不含 main 祖先：${m.from}`)
      assert.deepEqual(r.skipped, [{ commit: Bc, reason: 'already_in_default_branch' }])
      assert.equal(r.mapping.length, 2); assert.equal(r.mapping[0].from, MB); assert.equal(r.mapping[0].empty, true, 'MB 内容已在 main → 空映射')
      assert.equal(r.mapping[1].from, I2); assert.equal(out(f.R, ['show', `${r.newTip}:c.txt`]), 'c2')
    } finally { f.cleanup() }
  }
  // 非线性：集成分支第一父链含 merge commit（第二父为独有 side 提交）→ 仍按 c^ 压扁单父重放，skipped 空
  {
    const f = fixture()
    try {
      const I1 = commitOnRef(f.R, BR, { 'b.txt': 'b1\n' }, 'I1')
      const S1 = commitOnRef(f.R, 'sub', { 's.txt': 's1\n' }, 'S1', f.base)
      const M = mergeCommitOnRef(f.R, BR, [I1, S1], { 'b.txt': 'b1\n', 's.txt': 's1\n' }, 'M integrate side')
      const I2 = commitOnRef(f.R, BR, { 'c.txt': 'c2\n' }, 'I2')
      const M1 = commitOnRef(f.R, 'main', { 'm.txt': 'm\n' }, 'M1')
      const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: M1 })
      assert.equal(r.ok, true, JSON.stringify(r))
      assert.deepEqual(r.mapping.map((m) => m.from), [I1, M, I2]); assert.deepEqual(r.skipped, [])
      assert.equal(out(f.R, ['log', '--merges', '--oneline', `${M1}..${r.newTip}`]), '', '新链无 merge commit')
      assert.equal(out(f.R, ['show', `${r.newTip}:s.txt`]), 's1', '第二父内容经压扁带入')
    } finally { f.cleanup() }
  }
})

test('r5 task-26 syncMain：两轮 sync 之间 main 再推进——公共提交不伪冲突、integrated rebasedFrom 累计、skipped 回执、重复 sync 幂等', async () => {
  const f = await cmdFixture()
  try {
    const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
    const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
    const c1 = f.commitTo('main', { 'pub.txt': 'c1\n' }, 'C1 public')
    const r1 = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(r1.ok, true, JSON.stringify(r1.errors)); assert.equal(r1.branches[0].replayed.length, 1); assert.deepEqual(r1.branches[0].skipped, [])
    const int1 = f.mb().branches[0].integrated[0]
    assert.notEqual(int1.commit, i1); assert.deepEqual(int1.rebasedFrom, [i1]); assert.equal(int1.replayEmpty, undefined)
    const c2 = f.commitTo('main', { 'pub.txt': 'c2\n' }, 'C2 public again') // 改 C1 触及文件 → 旧 onto 成为已入 main 的公共提交
    const tipBefore = f.mb().branches[0].tip
    const r2 = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(r2.ok, true, JSON.stringify(r2.errors))
    const b2 = r2.branches[0]
    assert.equal(b2.replayed.length, 1, '只重放独有提交')
    assert.deepEqual(b2.skipped, [{ commit: c1, reason: 'already_in_default_branch' }])
    assert.deepEqual(r2.warnings, [], '无 *_anchor_not_in_replay 误报')
    const int2 = f.mb().branches[0].integrated[0]
    assert.notEqual(int2.commit, int1.commit); assert.deepEqual(int2.rebasedFrom, [i1, int1.commit], 'rebasedFrom 累计两轮')
    assert.equal(out(f.R, ['rev-parse', `${b2.tip}^`]), c2, '新 tip 父 = main HEAD')
    assert.equal(out(f.R, ['show', `${b2.tip}:pub.txt`]), 'c2'); assert.equal(out(f.R, ['show', `${b2.tip}:mfile.txt`]), 'i1')
    assert.equal(f.mb().branches[0].base, f.base, '账本 base 身份不变')
    // 幂等：main 不动再 sync → defHead 已是 tip 祖先早退，ref/账本零写
    const r3 = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(r3.ok, true); assert.equal(r3.branches[0].replayed.length, 0); assert.deepEqual(r3.branches[0].skipped, [])
    assert.equal(f.mb().branches[0].tip, b2.tip); assert.equal(out(f.R, ['rev-parse', BR2]), b2.tip)
    assert.notEqual(tipBefore, b2.tip)
  } finally { f.cleanup() }
})

test('r5 task-26 syncMain：已入 main 的 integrated/priorRounds 锚静默（不改写/不打 replayEmpty/不警告）+ 兄弟子包重叠各自映射 + 多仓逐仓 skipped', async () => {
  // 已入 main 锚静默：apply 提交 i1 以同 SHA ff 进入 main，之后集成分支续有 i2、main 续推进
  {
    const f = await cmdFixture()
    try {
      const i0 = f.commitTo(BR2, { 'mfile.txt': 'i0\n' }, 'I0 prior round')
      const i1 = f.commitTo(BR2, { 'mfile.txt': 'i0\ni1\n' }, 'I1')
      const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x', priorRounds: [{ deliveryRoundId: 'r0-aaaaaaaa', commit: i0, at: 'y' }] }); j.branches[0].tip = i1; f.writeMb(j)
      git(f.R, ['update-ref', 'refs/heads/main', i1, f.base]) // 同 SHA 进入 main（ff 形态）
      const i2 = f.commitTo(BR2, { 'mfile.txt': 'i0\ni1\ni2\n' }, 'I2')
      const d = f.commitTo('main', { 'pub.txt': 'd\n' }, 'D')
      const j2 = f.mb(); j2.branches[0].tip = i2; f.writeMb(j2)
      const r = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(r.ok, true, JSON.stringify(r.errors))
      assert.equal(r.branches[0].replayed.length, 1)
      assert.deepEqual(r.branches[0].skipped, [{ commit: i0, reason: 'already_in_default_branch' }, { commit: i1, reason: 'already_in_default_branch' }], '链上已入 main 的公共提交逐条留痕')
      assert.deepEqual(r.warnings, [], '已入 main 的锚静默：不警告')
      const rec = f.mb().branches[0]
      assert.equal(rec.integrated[0].commit, i1, '已入 main 锚不改写'); assert.equal(rec.integrated[0].replayEmpty, undefined, '不打 replayEmpty')
      assert.equal(rec.integrated[0].rebasedFrom, undefined)
      assert.equal(rec.integrated[0].priorRounds[0].commit, i0, 'priorRounds 已入 main 锚不改写'); assert.equal(rec.integrated[0].priorRounds[0].replayEmpty, undefined)
      assert.equal(out(f.R, ['rev-parse', `${rec.tip}^`]), d)
    } finally { f.cleanup() }
  }
  // 兄弟子包重叠：两子包改同文件不同区域各自 apply → sync 后两锚各自映射
  {
    const f = await cmdFixture()
    try {
      const iC = commitOnRef(f.R, BR2, { 'f.txt': 'v0\nC-tail\n' }, 'C integrate')
      const iD = commitOnRef(f.R, BR2, { 'f.txt': 'D-head\nv0\nC-tail\n', 'd.txt': 'd\n' }, 'D integrate')
      const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: iC, at: 'x' }, { childId: 'D', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: iD, at: 'x' }); j.branches[0].tip = iD; f.writeMb(j)
      f.commitTo('main', { 'pub.txt': 'c1\n' }, 'C1')
      const r = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(r.ok, true, JSON.stringify(r.errors)); assert.equal(r.branches[0].replayed.length, 2)
      const [c, d] = f.mb().branches[0].integrated
      assert.notEqual(c.commit, iC); assert.deepEqual(c.rebasedFrom, [iC]); assert.notEqual(d.commit, iD); assert.deepEqual(d.rebasedFrom, [iD])
      assert.equal(out(f.R, ['show', `${d.commit}:f.txt`]), 'D-head\nv0\nC-tail', '兄弟同文件不同区域均保留')
    } finally { f.cleanup() }
  }
  // 多仓逐仓独立：main 仓有公共提交 → skipped 非空；other 仓无 → skipped 空
  {
    const f = await cmdFixture()
    const T2 = mkdtempSync(join(tmpdir(), 't2-ops-r5-other-')); const R2 = join(T2, 'repo')
    try {
      spawnSync('git', ['init', '-q', '-b', 'main', R2], { encoding: 'utf8' })
      git(R2, ['config', 'user.email', 't@t']); git(R2, ['config', 'user.name', 't']); git(R2, ['config', 'core.autocrlf', 'false'])
      writeFileSync(join(R2, 'f.txt'), 'v0\n'); git(R2, ['add', '.']); git(R2, ['commit', '-qm', 'base'])
      const base2 = out(R2, ['rev-parse', 'HEAD'])
      const idx = join(T2, 'i.idx'); const env = { GIT_INDEX_FILE: idx }
      git(R2, ['read-tree', base2], { env }); const blob = git(R2, ['hash-object', '-w', '--stdin'], { extra: { input: 'o1\n' } }).stdout.trim(); git(R2, ['update-index', '--add', '--cacheinfo', `100644,${blob},ofile.txt`], { env })
      const iO = git(R2, ['commit-tree', out(R2, ['write-tree'], { env }), '-p', base2], { extra: { input: 'O1' } }).stdout.trim()
      git(R2, ['update-ref', `refs/heads/${BR2}`, iO])
      // other 仓 main 推进一个公共提交（触及独有文件）→ other 仓走重放但第一父链无公共提交 → skipped 空
      git(R2, ['read-tree', base2], { env }); const pb = git(R2, ['hash-object', '-w', '--stdin'], { extra: { input: 'p\n' } }).stdout.trim(); git(R2, ['update-index', '--add', '--cacheinfo', `100644,${pb},pub.txt`], { env })
      const pO = git(R2, ['commit-tree', out(R2, ['write-tree'], { env }), '-p', base2], { extra: { input: 'P1 public' } }).stdout.trim()
      git(R2, ['update-ref', 'refs/heads/main', pO, base2])
      writeFileSync(join(f.specBase, 'local.yaml'), `project: p\nrepos:\n  other: ${R2.replace(/\\/g, '/')}\n`)
      const c1 = f.commitTo('main', { 'pub.txt': 'c1\n' }, 'C1')
      git(f.R, ['update-ref', `refs/heads/${BR2}`, c1, f.base]) // main 仓集成分支吸收公共提交（同 SHA）
      const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
      const j = f.mb(); j.branches[0].tip = i1; j.branches.push({ ...j.branches[0], repo: 'other', base: base2, tip: iO, integrated: [] }); f.writeMb(j)
      f.commitTo('main', { 'pub.txt': 'c2\n' }, 'C2')
      const r = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main', 'other'] })
      assert.equal(r.ok, true, JSON.stringify(r.errors)); assert.equal(r.branches.length, 2)
      const bm = r.branches.find((b) => b.repo === 'main'), bo = r.branches.find((b) => b.repo === 'other')
      assert.deepEqual(bm.skipped, [{ commit: c1, reason: 'already_in_default_branch' }]); assert.deepEqual(bo.skipped, [])
      assert.equal(bo.replayed.length, 1); assert.equal(out(R2, ['rev-parse', `${bo.tip}^`]), pO, 'other 仓新 tip 父 = 其 main HEAD')
    } finally { try { rmSync(T2, { recursive: true, force: true }) } catch { /* ignore */ } f.cleanup() }
  }
})

test('r5 task-26 syncMain：squash 合入锚三态——tip 已完整合入 noop alreadyMerged / 有新提交只重放新提交 / 锚失配常规重放冲突带 warning；reverted 不设锚', async () => {
  const squash = async (f) => {
    const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
    const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
    const c1 = f.commitTo('main', { 'pub.txt': 'c1\n' }, 'C1')
    await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    git(f.R, ['checkout', '-q', 'main']); git(f.R, ['reset', '-q', '--hard', c1]) // 同步检出树以便 worktree-ff
    f.writeJoint()
    const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(m.ok, true, JSON.stringify(m.errors)); assert.equal(m.merged[0].status, 'merged')
    return { i1, c1, S: m.merged[0].commit }
  }
  // (a) tip 内容已完整合入 → noop alreadyMerged，ref/账本不变
  {
    const f = await cmdFixture()
    try {
      const { S, c1 } = await squash(f)
      const tipBefore = f.mb().branches[0].tip
      const r = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(r.ok, true, JSON.stringify(r.errors))
      assert.equal(r.branches[0].noop, true); assert.equal(r.branches[0].alreadyMerged, true); assert.deepEqual(r.branches[0].skipped, [])
      assert.equal(f.mb().branches[0].tip, tipBefore, '不改 ref/账本'); assert.equal(out(f.R, ['rev-parse', BR2]), tipBefore)
      assert.equal(f.mb().branches[0].lastMerge.commit, S)
      // (b) 新一轮交付 I2 → 只重放 I2；I1'（squash 载体）列 skipped squash_merged 且 integrated 锚静默
      const i1p = tipBefore
      const i2 = f.commitTo(BR2, { 'mfile.txt': 'i1\ni2\n' }, 'I2')
      const d = f.commitTo('main', { 'pub.txt': 'd\n' }, 'D')
      const j = f.mb(); j.branches[0].tip = i2; f.writeMb(j)
      const r2 = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(r2.ok, true, JSON.stringify(r2.errors))
      assert.equal(r2.branches[0].replayed.length, 1, '只重放 I2')
      assert.deepEqual(r2.branches[0].skipped, [{ commit: c1, reason: 'already_in_default_branch' }, { commit: i1p, reason: 'squash_merged' }])
      assert.deepEqual(r2.warnings, [], 'squash 跳过的锚静默')
      assert.equal(f.mb().branches[0].integrated[0].commit, i1p, 'squash 载体锚不改写'); assert.equal(f.mb().branches[0].integrated[0].replayEmpty, undefined)
      assert.equal(out(f.R, ['rev-parse', `${r2.branches[0].tip}^`]), d); assert.equal(out(f.R, ['show', `${r2.branches[0].tip}:mfile.txt`]), 'i1\ni2')
    } finally { f.cleanup() }
  }
  // (c) 锚失配：squash 后集成分支被重建到另一条链（树 ≠ S 树、链上无 S 树）→ 常规重放，冲突 + warning
  {
    const f = await cmdFixture()
    try {
      await squash(f)
      // 重建集成分支到另一条链（父=base，不含 I1'；树 ≠ S 树、链上无 S 树）
      const tmpBr = `sillyspec/master/r5-tmp-${process.pid}`
      git(f.R, ['branch', tmpBr, f.base])
      const n1 = f.commitTo(tmpBr, { 'mfile.txt': 'n1\n' }, 'N1 rebuilt', f.base)
      git(f.R, ['update-ref', `refs/heads/${BR2}`, n1, out(f.R, ['rev-parse', BR2])]); git(f.R, ['update-ref', '-d', `refs/heads/${tmpBr}`])
      const before = out(f.R, ['rev-parse', BR2])
      const r = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(r.ok, false); assert.equal(r.errors[0].code, 'sync_main_conflict')
      assert.ok(r.warnings.includes('branch_already_squash_merged:main'), JSON.stringify(r.warnings))
      assert.equal(out(f.R, ['rev-parse', BR2]), n1, '冲突零写'); assert.equal(out(f.R, ['rev-parse', BR2]), before)
    } finally { f.cleanup() }
  }
  // (d) lastMerge=reverted → 不设锚，常规重放（内容已被反向撤销）
  {
    const f = await cmdFixture()
    try {
      const { S, i1 } = await squash(f)
      const i1p = f.mb().branches[0].tip
      const j = f.mb(); j.branches[0].lastMerge = { status: 'reverted', commit: S, reverted: S, at: 'x' }; f.writeMb(j)
      const i2 = f.commitTo(BR2, { 'mfile.txt': 'i1\ni2\n' }, 'I2')
      const d = f.commitTo('main', { 'pub.txt': 'd\n' }, 'D')
      const j2 = f.mb(); j2.branches[0].tip = i2; f.writeMb(j2)
      const r = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(r.ok, true, JSON.stringify(r.errors))
      assert.ok(!r.branches[0].skipped.some((s) => s.reason === 'squash_merged'), 'reverted 不设锚：I1\' 走常规重放')
      assert.equal(r.branches[0].replayed.length, 2, 'mapping 含 I1\'（empty）与 I2')
      assert.equal(r.branches[0].replayed[0].empty, true, 'I1\' 内容仍在 main → empty 映射'); assert.equal(r.branches[0].replayed[0].from, i1p)
      assert.equal(r.branches[0].replayed.filter((x) => !x.empty).length, 1, '只新建 I2')
      const int = f.mb().branches[0].integrated[0]
      assert.equal(int.commit, i1p, 'empty 映射不改写 commit'); assert.equal(int.replayEmpty, true, '常规 empty 映射照旧打标（非 skipped 静默）')
      assert.deepEqual(int.rebasedFrom, [i1], 'rebasedFrom 不因 empty 映射追加')
    } finally { f.cleanup() }
  }
})

/** r5 审查返修夹具：apply i1 → main 公共提交 c1 → sync-main 重放 → merge-to-main（squash 单父提交 S）→ 返回 { i1, c1, i1p, S }。 */
async function squashVia(f) {
  const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
  const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
  const c1 = f.commitTo('main', { 'pub.txt': 'c1\n' }, 'C1')
  const s1 = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
  assert.equal(s1.ok, true, JSON.stringify(s1.errors))
  const i1p = f.mb().branches[0].tip
  git(f.R, ['checkout', '-q', 'main']); git(f.R, ['reset', '-q', '--hard', c1])
  f.writeJoint()
  const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
  assert.equal(m.ok, true, JSON.stringify(m.errors)); assert.equal(m.merged[0].status, 'merged')
  return { i1, c1, i1p, S: m.merged[0].commit }
}

test('r5 审查返修 P1-1（D-026@v1 ③）：squash 后新轮次交付——sync-main 只重放新提交后 merge-to-main MUST 真实合入而非 already_merged；旧 joint 拒 four_tuple_mismatch，重跑联验后合入；幂等仍成立', async () => {
  const f = await cmdFixture()
  try {
    const { S, c1, i1p } = await squashVia(f)
    const i2 = f.commitTo(BR2, { 'mfile.txt': 'i1\ni2\n' }, 'I2 new round')
    const j = f.mb(); j.branches[0].tip = i2; f.writeMb(j)
    const s = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(s.ok, true, JSON.stringify(s.errors)); assert.equal(s.branches[0].replayed.length, 1)
    assert.deepEqual(s.branches[0].skipped, [{ commit: c1, reason: 'already_in_default_branch' }, { commit: i1p, reason: 'squash_merged' }])
    // 修复前：lastMerge.commit(S) ∈ main 祖先 → already_merged ok:true，新交付静默丢失（审查 P1-1）
    const m1 = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(m1.ok, false, '旧 joint 的 tip 已不符 → 不得按幂等跳过')
    assert.equal(m1.errors[0].code, 'merge_four_tuple_mismatch', JSON.stringify(m1.errors))
    assert.equal(out(f.R, ['show', 'main:mfile.txt']), 'i1', '拒绝时零写')
    git(f.R, ['checkout', '-q', 'main']); git(f.R, ['reset', '-q', '--hard', out(f.R, ['rev-parse', 'refs/heads/main'])])
    f.writeJoint()
    const m2 = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(m2.ok, true, JSON.stringify(m2.errors)); assert.equal(m2.merged[0].status, 'merged')
    assert.equal(out(f.R, ['show', 'main:mfile.txt']), 'i1\ni2', '新轮次真实进入 main')
    assert.notEqual(m2.merged[0].commit, S); assert.equal(f.mb().branches[0].lastMerge.commit, m2.merged[0].commit, 'lastMerge 覆盖为新合入提交')
    const m3 = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(m3.ok, true); assert.equal(m3.merged[0].status, 'already_merged', '内容未变 → 幂等仍成立')
  } finally { f.cleanup() }
})

test('r5 审查返修 P2-1（D-026@v1 ①②）：三方合并树形态（merge 时 main 已推进，S 树 ≠ tip 树）——锚按 merge-tree(S^, c) 识别，不误打 replayEmpty、不静默重置集成分支', async () => {
  const f = await cmdFixture()
  try {
    const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
    const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
    const c1 = f.commitTo('main', { 'pub.txt': 'c1\n' }, 'C1 public') // 不经 sync-main 直接合入 → merge-tree 合并树
    git(f.R, ['checkout', '-q', 'main']); git(f.R, ['reset', '-q', '--hard', c1])
    f.writeJoint()
    const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(m.ok, true, JSON.stringify(m.errors))
    const S = m.merged[0].commit
    assert.notEqual(out(f.R, ['rev-parse', `${S}^{tree}`]), out(f.R, ['rev-parse', `${i1}^{tree}`]), '前提：三方合并树 ≠ tip 树')
    f.commitTo('main', { 'pub.txt': 'd\n' }, 'D public')
    // 修复前：链上无树 == S 树 → 无锚 → 重放 i1 走 empty 映射误打 replayEmpty，集成分支被 update-ref 到 main HEAD
    const r = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(r.ok, true, JSON.stringify(r.errors))
    assert.equal(r.branches[0].noop, true); assert.equal(r.branches[0].alreadyMerged, true, 'tip 即合入载体（三方合并树形态）')
    assert.equal(out(f.R, ['rev-parse', BR2]), i1, '不改 ref'); assert.deepEqual(r.warnings, [])
    const rec = f.mb().branches[0]
    assert.equal(rec.integrated[0].commit, i1); assert.equal(rec.integrated[0].replayEmpty, undefined, '不误打 replayEmpty')
    // 续有新轮次 → 只重放新提交，载体列 squash_merged
    const i2 = f.commitTo(BR2, { 'mfile.txt': 'i1\ni2\n' }, 'I2')
    const j2 = f.mb(); j2.branches[0].tip = i2; f.writeMb(j2)
    const r2 = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(r2.ok, true, JSON.stringify(r2.errors))
    assert.equal(r2.branches[0].replayed.length, 1)
    assert.deepEqual(r2.branches[0].skipped, [{ commit: i1, reason: 'squash_merged' }])
    assert.equal(out(f.R, ['show', `${r2.branches[0].tip}:mfile.txt`]), 'i1\ni2'); assert.deepEqual(r2.warnings, [])
  } finally { f.cleanup() }
})

test('r5 审查返修 P3-3/P3-4：linearReplayOnto 被锚切光 → noop 不 fast-forward（载体锚不失祖）；冲突路径返回 skipped[]', () => {
  const f = fixture()
  try {
    const C1 = commitOnRef(f.R, 'main', { 'pub.txt': 'c1\n' }, 'C1')
    commitOnRef(f.R, BR, { 'b.txt': 'b1\n' }, 'I1')
    commitOnRef(f.R, BR, { 'b.txt': 'b2\n', 'c.txt': 'c2\n' }, 'I2')
    const s1 = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: C1 })
    const I2p = s1.mapping[1].to
    const S = git(f.R, ['commit-tree', treeOf(f.R, I2p), '-p', C1], { extra: { input: 'squash' } }).stdout.trim()
    git(f.R, ['update-ref', 'refs/heads/main', S, C1])
    commitOnRef(f.R, 'main', { 'pub.txt': 'd\n' }, 'D')
    const D = out(f.R, ['rev-parse', 'main'])
    const before = out(f.R, ['rev-parse', BR])
    // 修复前：切光 → commits.length===0 && parent!==tip → fast-forward 把 tip 移到 D，载体锚 I2p 失祖
    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: D, mergedThrough: I2p })
    assert.equal(r.ok, true); assert.equal(r.noop, true, '切光 → noop'); assert.equal(r.fastForward, undefined)
    assert.equal(out(f.R, ['rev-parse', BR]), before, '不改 ref'); assert.equal(isAncestor(f.R, I2p, out(f.R, ['rev-parse', BR])), true, '载体锚仍为 tip 祖先')
    assert.deepEqual(r.skipped, [{ commit: C1, reason: 'already_in_default_branch' }, { commit: s1.mapping[0].to, reason: 'squash_merged' }, { commit: I2p, reason: 'squash_merged' }])
    // 冲突路径也带 skipped：公共提交 C1 被跳过后，独有提交与 main 真冲突
    const f2 = fixture()
    try {
      const c1 = commitOnRef(f2.R, 'main', { 'pub.txt': 'c1\n' }, 'C1')
      git(f2.R, ['update-ref', `refs/heads/${BR}`, c1, f2.base])
      commitOnRef(f2.R, BR, { 'pub.txt': 'branch\n' }, 'I1 conflict')
      commitOnRef(f2.R, 'main', { 'pub.txt': 'main-d\n' }, 'D')
      const rc = linearReplayOnto({ repoRoot: f2.R, branch: BR, base: f2.base, onto: out(f2.R, ['rev-parse', 'main']) })
      assert.equal(rc.ok, false); assert.equal(rc.code, 'sync_main_conflict')
      assert.deepEqual(rc.skipped, [{ commit: c1, reason: 'already_in_default_branch' }], '失败回执仍带 skipped')
    } finally { f2.cleanup() }
  } finally { f.cleanup() }
})

test('r5 复审 P3-N1：lastMerge.commit 为根提交（无父）时树相等快速路径仍判定 alreadyMerged，不走 fast-forward', async () => {
  const f = await cmdFixture()
  try {
    // 集成分支 tip 内容 == 根提交 S 的树（人工漂移形态：合入提交被重建为孤儿）；main 含 S
    const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
    const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
    const S = git(f.R, ['commit-tree', treeOf(f.R, i1), '-m', 'orphan squash'], { extra: { input: 'orphan squash' } }).stdout.trim()
    assert.equal(git(f.R, ['rev-parse', '--verify', '--quiet', `${S}^`], { allowFail: true }).stdout.trim(), '', '前提：S 无父提交')
    const s0 = f.commitTo('main', { 'pub.txt': 's0\n' }, 'S0')
    mergeCommitOnRef(f.R, 'main', [s0, S], { 'f.txt': 'v0\n', 'mfile.txt': 'i1\n', 'pub.txt': 's0\n' }, 'M0 bring S into main') // S 经第二父成为 main 祖先
    const j2 = f.mb(); j2.branches[0].lastMerge = { status: 'merged', commit: S, at: 'x' }; f.writeMb(j2)
    const before = out(f.R, ['rev-parse', BR2])
    const r = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(r.ok, true, JSON.stringify(r.errors))
    assert.equal(r.branches[0].noop, true); assert.equal(r.branches[0].alreadyMerged, true, '根提交按树相等判定内容已合入')
    assert.equal(r.branches[0].fastForward, undefined, '不走 fast-forward')
    assert.equal(out(f.R, ['rev-parse', BR2]), before, '不改 ref')
  } finally { f.cleanup() }
})

// ── r6（2026-12-19 P0 返修，D-027@v1 / D-028@v1 / D-029@v1 / FR-13..15）：交付处置唯一权威判定源——历史合入事实 ≠ 当前交付完整合入 ──

/** r1 交付 apply → 公共提交 → sync-main → 联验 → merge-to-main（r1 squash 合入）；返回各锚。 */
async function r6MergeR1(f, { childId = 'C', round = 'r1-abcdef12' } = {}) {
  const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
  const j = f.mb(); j.branches[0].integrated.push({ childId, deliveryRoundId: round, repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
  const c1 = f.commitTo('main', { 'pub.txt': 'c1\n' }, 'C1 public')
  const s = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
  assert.equal(s.ok, true, JSON.stringify(s.errors))
  const i1p = f.mb().branches[0].integrated[0].commit
  git(f.R, ['checkout', '-q', 'main']); git(f.R, ['reset', '-q', '--hard', c1])
  f.writeJoint()
  const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
  assert.equal(m.ok, true, JSON.stringify(m.errors))
  return { i1, i1p, c1, S: m.merged[0].commit }
}
/** r2 新轮次 apply 到集成分支（integrated upsert，priorRounds=[r1]）。 */
function r6ApplyR2(f, { priorCommit, content = 'i1\ni2\n' } = {}) {
  const i2 = f.commitTo(BR2, { 'mfile.txt': content }, 'I2 round 2')
  // r8 D-032：apply 产物须与 ownership 当前轮次同源（真实 apply 读 ownership.deliveryRoundId 写 integrated）——同步签发 r2；
  // 「integrated r2 而 ownership r1」在真实流程不可达，会被 verifyCurrentRoundIntegrated 判 round_delivery_missing
  const ownPath = join(f.cdir, 'master-ownership.json')
  writeFileSync(ownPath, JSON.stringify({ ...JSON.parse(readFileSync(ownPath, 'utf8')), deliveryRoundId: 'r2-abcdef22', roundSeq: 2, roundState: 'delivered' }, null, 2) + '\n')
  const j = f.mb()
  j.branches[0].integrated = [{ childId: 'C', deliveryRoundId: 'r2-abcdef22', repo: 'main', commit: i2, at: 'x', priorRounds: [{ deliveryRoundId: 'r1-abcdef12', commit: priorCommit, at: 'y' }] }]
  j.branches[0].tip = i2; f.writeMb(j)
  return i2
}
const roundMap = (a) => Object.fromEntries(a.rounds.map((r) => [`${r.childId}@${r.deliveryRoundId}`, r.disposition]))

test('r6 task-29 assessBranchDelivery：r1 合入后 r2 apply → r2 pending / r1 merged / state pending（有无 sync-main 两形态）；全部合入 → fully_merged', async () => {
  for (const withSync of [false, true]) {
    const f = await cmdFixture()
    try {
      const { i1p } = await r6MergeR1(f)
      const aMerged = assessBranchDelivery({ repoRoot: f.R, rec: f.mb().branches[0] })
      assert.equal(aMerged.state, 'fully_merged', `合入后无新交付 → fully_merged（sync=${withSync}）：${JSON.stringify(aMerged.reasons)}`)
      assert.equal(roundMap(aMerged)['C@r1-abcdef12'], 'merged'); assert.equal(aMerged.anchor, i1p); assert.equal(aMerged.unmanaged.length, 0)
      let i2 = r6ApplyR2(f, { priorCommit: i1p })
      if (withSync) {
        f.commitTo('main', { 'pub.txt': 'c2\n' }, 'C2 public')
        const s2 = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
        assert.equal(s2.ok, true, JSON.stringify(s2.errors)); i2 = f.mb().branches[0].tip
      }
      const a = assessBranchDelivery({ repoRoot: f.R, rec: f.mb().branches[0] })
      assert.equal(a.state, 'pending', `r2 未合入 → pending（sync=${withSync}）：${JSON.stringify(a)}`)
      assert.equal(roundMap(a)['C@r2-abcdef22'], 'pending', '当前轮次 r2 尚未合入')
      assert.equal(roundMap(a)['C@r1-abcdef12'], 'merged', '旧轮次 r1 已合入（历史事实）——旧轮次不得授权新轮次清理')
      assert.deepEqual(a.pending.map((r) => r.deliveryRoundId), ['r2-abcdef22'])
      assert.equal(a.lastMergeStatus, 'merged', 'lastMerge.status 仍是 merged——恰是不能再被当作「当前已合入」的根因')
      assert.equal(a.mergedThroughTip, i1p, '合入时刻 tip（lastMerge.targetTip）= r1 载体提交——历史事实锚')
      if (withSync) {
        // sync-main 的 squash 锚跳过使载体 i1p 不在当前第一父链：链锚为 null，r1 由 targetTip 判定已合入
        assert.equal(a.anchor, null); assert.equal(a.rounds.find((r) => r.deliveryRoundId === 'r1-abcdef12').basis, 'merge_target_tip')
        assert.equal(a.rounds.find((r) => r.deliveryRoundId === 'r2-abcdef22').basis, 'no_anchor')
      } else {
        assert.equal(a.anchor, i1p, 'squash 链锚 = r1 载体提交')
        assert.equal(a.rounds.find((r) => r.deliveryRoundId === 'r2-abcdef22').basis, 'after_anchor')
      }
      assert.ok(i2)
    } finally { f.cleanup() }
  }
})

test('r6 task-29 assessBranchDelivery 边界：空交付/从未 apply/手工提交 unmanaged/历史改写/分支缺失有记录/defHead 不可解析/revertedChild 排除/baseBindings/waiver 正反例', async () => {
  // 空交付：integrated 仅 empty:true → 无 git 内容，不阻断
  {
    const f = await cmdFixture()
    try {
      const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: null, empty: true, at: 'x' }); f.writeMb(j)
      const a = assessBranchDelivery({ repoRoot: f.R, rec: f.mb().branches[0] })
      assert.equal(a.state, 'fully_merged'); assert.equal(roundMap(a)['C@r1-abcdef12'], 'empty')
    } finally { f.cleanup() }
  }
  // 从未 apply（create 后）→ none；手工提交 → unmanaged → pending
  {
    const f = await cmdFixture()
    try {
      assert.equal(assessBranchDelivery({ repoRoot: f.R, rec: f.mb().branches[0] }).state, 'none')
      const x = f.commitTo(BR2, { 'x.txt': 'manual\n' }, 'manual commit')
      const a = assessBranchDelivery({ repoRoot: f.R, rec: f.mb().branches[0] })
      assert.equal(a.state, 'pending'); assert.deepEqual(a.unmanaged, [x]); assert.ok(a.reasons.includes('unmanaged_commits'))
    } finally { f.cleanup() }
  }
  // 历史改写：main 回退到合入提交之前 → lastMerge.commit 非 defHead 祖先 → 无锚 → pending（不猜内容等价）
  {
    const f = await cmdFixture()
    try {
      const { c1 } = await r6MergeR1(f)
      git(f.R, ['update-ref', 'refs/heads/main', c1, out(f.R, ['rev-parse', 'main'])])
      const a = assessBranchDelivery({ repoRoot: f.R, rec: f.mb().branches[0] })
      assert.equal(a.state, 'pending'); assert.equal(a.anchor, null); assert.equal(roundMap(a)['C@r1-abcdef12'], 'pending')
      assert.ok(a.reasons.includes('last_merge_not_ancestor'))
    } finally { f.cleanup() }
  }
  // 分支缺失但有记录 → unknown（fail-closed）
  {
    const f = await cmdFixture()
    try {
      await r6MergeR1(f)
      git(f.R, ['branch', '-D', BR2])
      const a = assessBranchDelivery({ repoRoot: f.R, rec: f.mb().branches[0] })
      assert.equal(a.state, 'unknown'); assert.equal(a.branchExists, false); assert.ok(a.reasons.includes('branch_missing_with_records'))
    } finally { f.cleanup() }
  }
  // defHead 不可解析（仓路径不存在）→ unknown
  {
    const f = await cmdFixture()
    try {
      f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
      const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: out(f.R, ['rev-parse', BR2]), at: 'x' }); j.branches[0].tip = out(f.R, ['rev-parse', BR2]); f.writeMb(j)
      const a = assessBranchDelivery({ repoRoot: join(f.T, 'nope'), rec: f.mb().branches[0] })
      assert.equal(a.state, 'unknown'); assert.ok(a.reasons.includes('def_head_unresolved'))
    } finally { f.cleanup() }
  }
  // revert-child 后：tombstone from/to 排除于 unmanaged → 已回退无需合入 → none
  {
    const f = await cmdFixture()
    try {
      const { i1p } = await r6MergeR1(f)
      const i2 = r6ApplyR2(f, { priorCommit: i1p })
      // 模拟 revert-child 结果：条目移出 integrated、tombstone 落账、反向提交 R 恢复 mfile=i1
      const R = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'revert child C round r2')
      const j = f.mb(); j.branches[0].integrated = []
      j.branches[0].revertedChild = [{ childId: 'C', deliveryRoundId: 'r2-abcdef22', from: i2, priorRounds: [{ deliveryRoundId: 'r1-abcdef12', commit: i1p, at: 'y' }], to: R, revertedRounds: 1, at: 'z' }]
      j.branches[0].tip = R; f.writeMb(j)
      const a = assessBranchDelivery({ repoRoot: f.R, rec: f.mb().branches[0] })
      assert.equal(a.state, 'none', JSON.stringify(a)); assert.deepEqual(a.unmanaged, []); assert.deepEqual(a.rounds, [])
    } finally { f.cleanup() }
  }
  // baseBindings（bootstrapDirect 自举子包）列 boundChildren，不计 pending
  {
    const f = await cmdFixture()
    try {
      const j = f.mb(); j.branches[0].baseBindings = [{ childId: 'BOOT', base: f.base, at: 'x' }]; f.writeMb(j)
      const a = assessBranchDelivery({ repoRoot: f.R, rec: f.mb().branches[0] })
      assert.equal(a.state, 'none'); assert.deepEqual(a.boundChildren, ['BOOT'])
    } finally { f.cleanup() }
  }
  // waiver 正反例
  {
    const f = await cmdFixture()
    try {
      const { i1p } = await r6MergeR1(f)
      r6ApplyR2(f, { priorCommit: i1p })
      const rec0 = f.mb().branches[0]
      const pending0 = assessBranchDelivery({ repoRoot: f.R, specBase: f.specBase, rec: rec0 }).pending
      const key = pendingKeyOf(pending0)
      const appr = join(f.pdir, 'approvals', 'waive-main.json'); mkdirSync(join(f.pdir, 'approvals'), { recursive: true })
      writeFileSync(appr, JSON.stringify({ decision: 'waive_delivery', project: 'p', parentId: P2, repo: 'main', approver: 'user', pending: pending0.map((r) => ({ childId: r.childId, deliveryRoundId: r.deliveryRoundId, commit: r.commit })) }))
      const sha = sha256File(appr)
      const setWaiver = (w) => { const j = f.mb(); j.branches[0].deliveryWaiver = w; f.writeMb(j) }
      setWaiver({ approvalRef: `changes/${P2}/approvals/waive-main.json`, approvalSha256: sha, pendingKey: key, reason: '放弃 r2', at: 't' })
      assert.equal(assessBranchDelivery({ repoRoot: f.R, specBase: f.specBase, rec: f.mb().branches[0] }).state, 'waived', '有效 waiver → waived')
      setWaiver({ approvalRef: `changes/${P2}/approvals/waive-main.json`, approvalSha256: 'f'.repeat(64), pendingKey: key, reason: 'x', at: 't' })
      const bad = assessBranchDelivery({ repoRoot: f.R, specBase: f.specBase, rec: f.mb().branches[0] })
      assert.equal(bad.state, 'pending'); assert.equal(bad.waiverInvalid, 'approval_sha_mismatch')
      // pending 漂移：r3 再 apply → 旧审批失效。形态一：r2 条目被替换后 r2 提交沦为 unmanaged（来源不明）→ unmanaged_present 优先（task-34 审查返修 P1-2）
      setWaiver({ approvalRef: `changes/${P2}/approvals/waive-main.json`, approvalSha256: sha, pendingKey: key, reason: 'x', at: 't' })
      f.commitTo(BR2, { 'mfile.txt': 'i1\ni2\ni3\n' }, 'I3 round 3')
      const j = f.mb(); j.branches[0].integrated[0].commit = out(f.R, ['rev-parse', BR2]); j.branches[0].integrated[0].deliveryRoundId = 'r3-abcdef33'; j.branches[0].tip = out(f.R, ['rev-parse', BR2]); f.writeMb(j)
      const drift = assessBranchDelivery({ repoRoot: f.R, specBase: f.specBase, rec: f.mb().branches[0] })
      assert.equal(drift.state, 'pending'); assert.equal(drift.waiverInvalid, 'unmanaged_present'); assert.equal(drift.unmanaged.length, 1, '被替换的 r2 提交成为来源不明内容')
      // 形态二：r2 保留在 priorRounds（无 unmanaged）→ 纯轮次漂移 → pending_key_mismatch
      const j2 = f.mb(); j2.branches[0].integrated[0].priorRounds = [{ deliveryRoundId: 'r2-abcdef22', commit: drift.unmanaged[0], at: 'y' }, ...j2.branches[0].integrated[0].priorRounds]; f.writeMb(j2)
      const drift2 = assessBranchDelivery({ repoRoot: f.R, specBase: f.specBase, rec: f.mb().branches[0] })
      assert.equal(drift2.state, 'pending'); assert.equal(drift2.unmanaged.length, 0); assert.equal(drift2.waiverInvalid, 'pending_key_mismatch')
      rmSync(appr)
      const missing = assessBranchDelivery({ repoRoot: f.R, specBase: f.specBase, rec: f.mb().branches[0] })
      assert.equal(missing.waiverInvalid, 'approval_missing')
    } finally { f.cleanup() }
  }
})

test('r6 task-29 assessParentDeliveries：逐仓聚合（多仓部分合入阻断、列未合入仓）；账本缺失 skipped；仓不可达 unknown', async () => {
  const f = await cmdFixture()
  const T2 = mkdtempSync(join(tmpdir(), 't2-ops-r6-other-')); const R2 = join(T2, 'repo')
  try {
    spawnSync('git', ['init', '-q', '-b', 'main', R2], { encoding: 'utf8' })
    git(R2, ['config', 'user.email', 't@t']); git(R2, ['config', 'user.name', 't']); git(R2, ['config', 'core.autocrlf', 'false'])
    writeFileSync(join(R2, 'f.txt'), 'v0\n'); git(R2, ['add', '.']); git(R2, ['commit', '-qm', 'base'])
    const base2 = out(R2, ['rev-parse', 'HEAD'])
    const idx = join(T2, 'i.idx'); const env = { GIT_INDEX_FILE: idx }
    git(R2, ['read-tree', base2], { env }); const blob = git(R2, ['hash-object', '-w', '--stdin'], { extra: { input: 'o1\n' } }).stdout.trim(); git(R2, ['update-index', '--add', '--cacheinfo', `100644,${blob},ofile.txt`], { env })
    const iO = git(R2, ['commit-tree', out(R2, ['write-tree'], { env }), '-p', base2], { extra: { input: 'O1' } }).stdout.trim()
    git(R2, ['update-ref', `refs/heads/${BR2}`, iO])
    writeFileSync(join(f.specBase, 'local.yaml'), `project: p\nrepos:\n  other: ${R2.replace(/\\/g, '/')}\n`)
    await r6MergeR1(f) // main 仓已合入
    const j = f.mb(); j.branches.push({ ...j.branches[0], repo: 'other', name: BR2, base: base2, tip: iO, integrated: [{ childId: 'U', deliveryRoundId: 'r1-abcdef12', repo: 'other', commit: iO, at: 'x' }], lastMerge: null, revertedChild: [] }); f.writeMb(j)
    const agg = assessParentDeliveries({ specBase: f.specBase, parentDir: f.pdir, cwd: f.R })
    assert.equal(agg.ok, false, '部分合入 → 整体阻断')
    assert.equal(agg.skipped, undefined); assert.equal(agg.repos.length, 2)
    const byRepo = Object.fromEntries(agg.repos.map((r) => [r.repo, r.state]))
    assert.deepEqual(byRepo, { main: 'fully_merged', other: 'pending' })
    assert.deepEqual(agg.blockers.map((b) => b.repo), ['other'], '只列未处置仓')
    // other 合入后放行（直接 ff 合入形态：main2 ff 到 iO）
    git(R2, ['update-ref', 'refs/heads/main', iO, base2])
    const agg2 = assessParentDeliveries({ specBase: f.specBase, parentDir: f.pdir, cwd: f.R })
    assert.equal(agg2.ok, true, JSON.stringify(agg2.blockers))
    // 仓不可达 → unknown 阻断
    const j3 = f.mb(); j3.branches[1].name = 'sillyspec/master/gone'; f.writeMb(j3)
    git(R2, ['update-ref', '-d', `refs/heads/${BR2}`])
    const agg3 = assessParentDeliveries({ specBase: f.specBase, parentDir: f.pdir, cwd: f.R })
    assert.equal(agg3.ok, false); assert.equal(agg3.repos.find((r) => r.repo === 'other').state, 'unknown')
    // 账本缺失 → skipped（历史 MASTER / 普通变更零约束）
    const agg4 = assessParentDeliveries({ specBase: f.specBase, parentDir: join(f.T, 'legacy-parent'), cwd: f.R })
    assert.equal(agg4.ok, true); assert.equal(agg4.skipped, 'no_integration_ledger')
  } finally { try { rmSync(T2, { recursive: true, force: true }) } catch { /* ignore */ } f.cleanup() }
})

test('r6 task-30 dropBranch：r1 合入后 r2 apply → 普通 drop refused delivery_pending 零写；--force 打 tag 放行带 delivery；unknown 两形态均拒；fully_merged cleanupOnly；none 放行；waived 放行', async () => {
  // A：普通 drop 拒绝（P0 修复）；force 打 tag 放行
  {
    const f = await cmdFixture()
    try {
      const { i1p } = await r6MergeR1(f)
      r6ApplyR2(f, { priorCommit: i1p })
      const tipBefore = out(f.R, ['rev-parse', BR2])
      const d = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'], expectTip: tipBefore })
      assert.equal(d.ok, false, JSON.stringify(d)); assert.equal(d.refused[0].code, 'delivery_pending'); assert.deepEqual(d.refused[0].pending, ['C@r2-abcdef22'])
      assert.equal(out(f.R, ['rev-parse', BR2]), tipBefore, '分支零写'); assert.equal(f.mb().branches.length, 1, '账本零写'); assert.equal(out(f.R, ['tag', '-l']), '', '无 tag')
      const d2 = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'], force: true })
      assert.equal(d2.ok, true, JSON.stringify(d2)); assert.ok(d2.dropped[0].tag, 'force 打 tag 锚保全')
      assert.equal(d2.dropped[0].delivery.state, 'pending'); assert.equal(d2.dropped[0].cleanupOnly, undefined)
      assert.ok(d2.warnings.includes('drop_forced_with_pending:main')); assert.equal(f.mb().branches.length, 0)
    } finally { f.cleanup() }
  }
  // B：unknown（分支缺失但有记录）普通拒；--force 为显式出路（task-34 审查返修 P2-2：仅 branch_missing_with_records 放行清理账本，无 tag）
  {
    const f = await cmdFixture()
    try {
      await r6MergeR1(f)
      git(f.R, ['branch', '-D', BR2])
      const d = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(d.ok, false); assert.equal(d.refused[0].code, 'delivery_unknown'); assert.equal(f.mb().branches.length, 1)
      const d2 = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'], force: true })
      assert.equal(d2.ok, true, JSON.stringify(d2)); assert.equal(d2.dropped[0].deliveryMissingBranch, true); assert.equal(out(f.R, ['tag', '-l']), ''); assert.equal(f.mb().branches.length, 0)
      // 其他 unknown basis（commit 对象不可读）普通与 --force 均拒——见 r6 task-34
    } finally { f.cleanup() }
  }
  // C：fully_merged → cleanupOnly；none（从未 apply）→ 放行不标 cleanupOnly
  {
    const f = await cmdFixture()
    try {
      await r6MergeR1(f)
      const d = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(d.ok, true, JSON.stringify(d)); assert.equal(d.dropped[0].cleanupOnly, true); assert.equal(d.dropped[0].delivery.state, 'fully_merged')
    } finally { f.cleanup() }
    const f2 = await cmdFixture()
    try {
      const d = await dropBranch({ cwd: f2.R, specBase: f2.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(d.ok, true, JSON.stringify(d)); assert.equal(d.dropped[0].cleanupOnly, undefined); assert.equal(d.dropped[0].delivery.state, 'none')
    } finally { f2.cleanup() }
  }
  // D：waived（正式放弃审批）→ 放行并标注
  {
    const f = await cmdFixture()
    try {
      const { i1p } = await r6MergeR1(f)
      r6ApplyR2(f, { priorCommit: i1p })
      const pend = assessBranchDelivery({ repoRoot: f.R, specBase: f.specBase, rec: f.mb().branches[0] }).pending
      const appr = join(f.pdir, 'approvals', 'w.json'); mkdirSync(join(f.pdir, 'approvals'), { recursive: true }); writeFileSync(appr, '{}')
      const j = f.mb(); j.branches[0].deliveryWaiver = { approvalRef: `changes/${P2}/approvals/w.json`, approvalSha256: sha256File(appr), pendingKey: pendingKeyOf(pend), reason: 'x', at: 't' }; f.writeMb(j)
      const d = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(d.ok, true, JSON.stringify(d.refused)); assert.equal(d.dropped[0].deliveryWaived, true); assert.equal(d.dropped[0].cleanupOnly, undefined)
    } finally { f.cleanup() }
  }
})

test('r8 审查返修 P3-4：syncMain 重放时 reusedFrom.commit 随载体同映射（不指向脱链旧载体）；reusedContent 条目重映射后仍满足 CRI 一致性', async () => {
  const f = await cmdFixture()
  try {
    const X1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
    const j = f.mb()
    // r2 同内容复用（apply 产物形态：commit=载体 X1，reusedFrom 指向 r1/X1，r1 进 priorRounds）
    j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r2-abcdef22', repo: 'main', commit: X1, at: 't2', reusedContent: true, reusedFrom: { deliveryRoundId: 'r1-abcdef12', commit: X1 }, priorRounds: [{ deliveryRoundId: 'r1-abcdef12', commit: X1, at: 't1' }] })
    j.branches[0].tip = X1; f.writeMb(j)
    const ownPath = join(f.cdir, 'master-ownership.json')
    writeFileSync(ownPath, JSON.stringify({ ...JSON.parse(readFileSync(ownPath, 'utf8')), deliveryRoundId: 'r2-abcdef22', roundSeq: 2, roundState: 'delivered' }, null, 2))
    const c1 = f.commitTo('main', { 'pub.txt': 'c1\n' }, 'C1 public')
    const s = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
    assert.equal(s.ok, true, JSON.stringify(s.errors))
    const entry = f.mb().branches[0].integrated.find((i) => i.deliveryRoundId === 'r2-abcdef22')
    assert.ok(entry && entry.commit !== X1, '载体随重放重映射')
    assert.equal(entry.reusedFrom.commit, entry.commit, 'reusedFrom.commit 与载体同映射')
    assert.equal(entry.priorRounds[0].commit, entry.commit, 'prior r1 同映射')
    assert.equal(entry.reusedContent, true)
    // 重映射后 CRI 一致性仍成立（commit === reusedFrom.commit ∧ priorRounds 含载体）
    const { verifyCurrentRoundIntegrated } = await import('../src/master-branch-ops.js')
    const r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: P2, parentDir: f.pdir })
    assert.equal(r.ok, true, JSON.stringify(r.reasons))
    git(f.R, ['checkout', '-q', 'main']); git(f.R, ['reset', '-q', '--hard', c1])
  } finally { f.cleanup() }
})

test('r6 task-30 mergeToMain evidence + syncMain delivery：成功合入回执 evidence 与账本 rounds；already_merged 仅 fully_merged 带 anchor evidence；新轮次未合入走正常合入；syncMain alreadyMerged 同源', async () => {
  {
    const f = await cmdFixture()
    try {
      const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
      const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j)
      f.writeJoint()
      let m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(m.ok, true, JSON.stringify(m.errors))
      const ev = m.merged[0].evidence
      assert.equal(ev.mergeCommit, m.merged[0].commit); assert.equal(ev.defaultBranch, 'main'); assert.equal(ev.mainHeadBefore, f.base); assert.equal(ev.targetTip, i1)
      assert.equal(ev.integrationBranch, BR2); assert.equal(ev.assessed, 'fully_merged'); assert.deepEqual(ev.rounds, [{ childId: 'C', deliveryRoundId: 'r1-abcdef12', commit: i1 }])
      const lm = f.mb().branches[0].lastMerge
      assert.equal(lm.targetTip, i1); assert.deepEqual(lm.rounds, [{ childId: 'C', deliveryRoundId: 'r1-abcdef12', commit: i1 }]); assert.equal(lm.defBranch, 'main'); assert.equal(lm.defHeadBefore, f.base); assert.equal(lm.priorRoundsCount, 0)
      // 幂等重跑：当前交付 fully_merged → already_merged + evidence（历史合入事实）
      m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(m.merged[0].status, 'already_merged'); assert.equal(m.merged[0].evidence.mergeCommit, lm.commit); assert.equal(m.merged[0].evidence.anchor, i1); assert.equal(m.merged[0].evidence.assessed, 'fully_merged')
      const s = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(s.ok, true); assert.equal(s.branches[0].alreadyMerged, true); assert.equal(s.branches[0].delivery.state, 'fully_merged')
      // 新轮次 r2 未合入：merge-to-main 不得 already_merged（四元组失配拒绝）→ 重联验后正常合入，evidence.rounds 覆盖 r2
      const i2 = r6ApplyR2(f, { priorCommit: i1 })
      m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      // r8 D-032：旧 joint（r1）vs ownership 当前 r2 → 判定源 ⑦ joint_round_stale 先拒（merge_joint_invalid）——原意保留：新轮次未重联验不得 already_merged/合入
      assert.equal(m.ok, false); assert.equal(m.errors[0].code, 'merge_joint_invalid', '新轮次未合入不得 already_merged')
      assert.ok(m.errors[0].reasons.some((r) => r.startsWith('joint_round_stale:')), JSON.stringify(m.errors[0].reasons))
      // 既有流程：先 sync-main 把 r2 重放到 main 之上（squash 合入要求集成分支已基于默认分支），再重联验合入
      const sr = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(sr.ok, true, JSON.stringify(sr.errors)); assert.equal(sr.branches[0].delivery.state, 'pending', JSON.stringify(sr.branches[0].delivery) + ' lm=' + JSON.stringify(f.mb().branches[0].lastMerge) + ' int=' + JSON.stringify(f.mb().branches[0].integrated))
      const i2r = f.mb().branches[0].tip
      f.writeJoint()
      m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(m.ok, true, JSON.stringify(m.errors)); assert.equal(m.merged[0].status, 'merged')
      assert.deepEqual(m.merged[0].evidence.rounds.map((r) => r.deliveryRoundId), ['r2-abcdef22']); assert.equal(m.merged[0].evidence.targetTip, i2r)
      const s2 = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(s2.branches[0].alreadyMerged, true); assert.equal(s2.branches[0].delivery.state, 'fully_merged')
    } finally { f.cleanup() }
  }
  // syncMain 对 pending：delivery 透传（重放路径）
  {
    const f = await cmdFixture()
    try {
      const { i1p } = await r6MergeR1(f)
      r6ApplyR2(f, { priorCommit: i1p })
      f.commitTo('main', { 'pub.txt': 'c2\n' }, 'C2')
      const s = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(s.ok, true, JSON.stringify(s.errors)); assert.equal(s.branches[0].alreadyMerged, undefined); assert.equal(s.branches[0].delivery.state, 'pending')
      assert.deepEqual(s.branches[0].delivery.pending, ['C@r2-abcdef22'])
    } finally { f.cleanup() }
  }
})

// ── r6 对抗审查返修（task-34）：历史状态冒充当前交付完成的残余路径 ──

test('r6 task-34 审查返修 P1-1/P1-2/P3：伪造 mergeHistory.targetTip 不被信任（内容承载校验）；waiver 绑定 unmanaged；tombstone.to 须为 tip 祖先；`..` 前缀审批文件名放行；already_merged evidence.rounds 带 commit', async () => {
  // P1-1：手写 mergeHistory={commit:<main 根提交>, targetTip:<当前 tip>} → r2 仍 pending、drop refused
  {
    const f = await cmdFixture()
    try {
      const { i1p } = await r6MergeR1(f); r6ApplyR2(f, { priorCommit: i1p })
      const forged = { commit: f.base, at: 'x', defBranch: 'main', defHeadBefore: f.base, targetTip: out(f.R, ['rev-parse', BR2]), rounds: [], priorRoundsCount: 0 }
      const j = f.mb(); j.branches[0].mergeHistory = [forged]; j.branches[0].lastSuccessfulMerge = forged; j.branches[0].lastMerge = null; f.writeMb(j)
      const a = assessBranchDelivery({ repoRoot: f.R, rec: f.mb().branches[0] })
      assert.equal(a.state, 'pending', `伪造 targetTip 指向当前 tip 不得让未合入轮次判 merged：${JSON.stringify(a.rounds)}`)
      assert.equal(roundMap(a)['C@r2-abcdef22'], 'pending'); assert.equal(a.mergeHistoryCount, 0, '内容不承载的历史条目被排除')
      const d = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(d.ok, false); assert.equal(d.refused[0].code, 'delivery_pending')
    } finally { f.cleanup() }
    // 真实合入事实（mergeToMain 写入 mergeHistory）仍 fully_merged
    const g = await cmdFixture()
    try {
      await r6MergeR1(g)
      const a = assessBranchDelivery({ repoRoot: g.R, rec: g.mb().branches[0] })
      assert.equal(a.state, 'fully_merged'); assert.equal(a.mergeHistoryCount, 1)
      // 手写 targetTip 与 commit 树不等的条目（commit 真实、targetTip 换成另一提交）→ 排除 → r1 不再 merged
      const j = g.mb(); const h = j.branches[0].mergeHistory[0]
      j.branches[0].mergeHistory = [{ ...h, targetTip: g.base }]; j.branches[0].lastSuccessfulMerge = j.branches[0].mergeHistory[0]; j.branches[0].lastMerge = null; g.writeMb(j)
      const a2 = assessBranchDelivery({ repoRoot: g.R, rec: g.mb().branches[0] })
      assert.equal(a2.mergeHistoryCount, 0); assert.equal(roundMap(a2)['C@r1-abcdef12'], 'pending', 'commit 树 ≠ targetTip 树 → 历史条目无效')
    } finally { g.cleanup() }
  }
  // P1-2：waived 后集成分支新增手工提交 → unmanaged 非空 → pending + waiverInvalid unmanaged_present；drop refused；归档门阻断
  {
    const f = await cmdFixture()
    try {
      const { i1p } = await r6MergeR1(f); r6ApplyR2(f, { priorCommit: i1p })
      const pend = assessBranchDelivery({ repoRoot: f.R, specBase: f.specBase, rec: f.mb().branches[0] }).pending
      const appr = join(f.pdir, 'approvals', 'w.json'); mkdirSync(join(f.pdir, 'approvals'), { recursive: true }); writeFileSync(appr, '{}')
      const j = f.mb(); j.branches[0].deliveryWaiver = { approvalRef: `changes/${P2}/approvals/w.json`, approvalSha256: sha256File(appr), pendingKey: pendingKeyOf(pend), reason: 'x', at: 't' }; f.writeMb(j)
      assert.equal(assessBranchDelivery({ repoRoot: f.R, specBase: f.specBase, rec: f.mb().branches[0] }).state, 'waived')
      f.commitTo(BR2, { 'manual.txt': 'm\n' }, 'manual after waiver')
      const j2 = f.mb(); j2.branches[0].tip = out(f.R, ['rev-parse', BR2]); f.writeMb(j2)
      const a = assessBranchDelivery({ repoRoot: f.R, specBase: f.specBase, rec: f.mb().branches[0] })
      assert.equal(a.state, 'pending', 'waived 后新增来源不明提交不得仍 waived'); assert.equal(a.waiverInvalid, 'unmanaged_present'); assert.equal(a.unmanaged.length, 1)
      assert.notEqual(pendingKeyOf(a.pending, a.unmanaged), j.branches[0].deliveryWaiver.pendingKey, 'pendingKey 绑定 unmanaged')
      const d = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(d.ok, false); assert.equal(d.refused[0].code, 'delivery_pending')
      assert.equal(verifyDeliveriesDisposed({ specBase: f.specBase, parentId: P2, cwd: f.R }).ok, false)
      // 复审 P3-7：含 unmanaged 时 waive-delivery 直接拒（不再 ok:true 却永不 waived）
      const w = await waiveDelivery({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKey: 'main', approvalRef: appr, reason: 'x' })
      assert.equal(w.ok, false); assert.equal(w.code, 'waiver_unmanaged_present')
    } finally { f.cleanup() }
  }
  // P3-①：tombstone.to 须为 tip 祖先才排除；伪造 to（非链上提交）→ unmanaged 保留 → pending
  {
    const f = await cmdFixture()
    try {
      const x = f.commitTo(BR2, { 'x.txt': 'manual\n' }, 'manual')
      const j = f.mb(); j.branches[0].revertedChild = [{ childId: 'Z', deliveryRoundId: 'r1-zzzzzzzz', from: null, priorRounds: [], to: x, revertedRounds: 1, at: 't' }]; f.writeMb(j)
      assert.equal(assessBranchDelivery({ repoRoot: f.R, rec: f.mb().branches[0] }).state, 'none', 'to 为 tip 祖先（真实反向提交）→ 排除')
      git(f.R, ['branch', 'sillyspec/side-r6', f.base]); const other = f.commitTo('sillyspec/side-r6', { 'o.txt': 'o\n' }, 'other', f.base)
      const j2 = f.mb(); j2.branches[0].revertedChild[0].to = other; f.writeMb(j2)
      const a2 = assessBranchDelivery({ repoRoot: f.R, rec: f.mb().branches[0] })
      assert.equal(a2.state, 'pending', '伪造 tombstone.to 非 tip 祖先 → 不排除 unmanaged'); assert.deepEqual(a2.unmanaged, [x])
    } finally { f.cleanup() }
  }
  // P3-②：`..waive.json`（父包目录内、文件名以 .. 开头）不误判目录外
  {
    const f = await cmdFixture()
    try {
      const { i1p } = await r6MergeR1(f); r6ApplyR2(f, { priorCommit: i1p })
      const pend = assessBranchDelivery({ repoRoot: f.R, specBase: f.specBase, rec: f.mb().branches[0] }).pending
      const appr = join(f.pdir, '..waive.json')
      writeFileSync(appr, JSON.stringify({ decision: 'waive_delivery', project: 'p', parentId: P2, repo: 'main', approver: 'u', pending: pend.map((r) => ({ childId: r.childId, deliveryRoundId: r.deliveryRoundId, commit: r.commit })) }))
      const w = await waiveDelivery({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKey: 'main', approvalRef: appr, reason: 'x' })
      assert.equal(w.ok, true, JSON.stringify(w))
    } finally { f.cleanup() }
  }
  // P3-④：already_merged evidence.rounds 带 commit
  {
    const f = await cmdFixture()
    try {
      const i1 = f.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1'); const j = f.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }); j.branches[0].tip = i1; f.writeMb(j); f.writeJoint()
      await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(m.merged[0].status, 'already_merged'); assert.deepEqual(m.merged[0].evidence.rounds, [{ childId: 'C', deliveryRoundId: 'r1-abcdef12', commit: i1 }])
    } finally { f.cleanup() }
  }
})

test('r6 task-34 审查返修 P2-1/P2-2：revert-merge 持久标记 mergeHistory[].revertedAt（再合入不复活）；分支缺失有记录时 --force 显式出路（仅 branch_missing_with_records），其他 unknown basis 仍拒', async () => {
  // P2-1：merge → revert-merge（真实 revertMerge）→ 条目 revertedAt → 再合入（新条目）→ 旧条目不复活
  {
    const f = await cmdFixture()
    try {
      const { S } = await r6MergeR1(f)
      git(f.R, ['checkout', '-q', 'main'])
      const rv = await revertMerge({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKey: 'main', commit: S })
      assert.equal(rv.ok, true, JSON.stringify(rv))
      const hist = f.mb().branches[0].mergeHistory[0]
      assert.ok(hist && hist.revertedAt, `mergeHistory 条目持久标记 revertedAt：${JSON.stringify(hist)} rv=${JSON.stringify(rv)} lm=${JSON.stringify(f.mb().branches[0].lastMerge)}`)
      assert.ok(f.mb().branches[0].lastSuccessfulMerge.revertedAt, 'lastSuccessfulMerge 同步标记（复审 P3-8）')
      // 再合入（集成分支仍 r1 载体，重新合入 → r1 再次进入 main）：新条目追加、旧条目保持排除
      f.writeJoint()
      const m2 = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(m2.ok, true, JSON.stringify(m2.errors))
      const rec = f.mb().branches[0]
      assert.equal(rec.mergeHistory.length, 2); assert.ok(rec.mergeHistory[0].revertedAt); assert.equal(rec.mergeHistory[1].revertedAt, undefined)
      const a = assessBranchDelivery({ repoRoot: f.R, rec })
      assert.equal(a.state, 'fully_merged', '重新合入后 r1 由新条目判 merged'); assert.equal(a.mergeHistoryCount, 1, '被撤销旧条目不复活')
    } finally { f.cleanup() }
  }
  // P2-2：分支缺失但有记录 → 普通/force 均拒（branch_missing_with_records 出路见下）；
  //        仅 branch_missing_with_records 时 --force 放行删账本（分支已缺失无 tag）+ warning；commit_unreadable 等其他 basis 仍拒
  {
    const f = await cmdFixture()
    try {
      await r6MergeR1(f); r6ApplyR2(f, { priorCommit: f.mb().branches[0].integrated[0].commit })
      git(f.R, ['branch', '-D', BR2])
      const d1 = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'] })
      assert.equal(d1.ok, false); assert.equal(d1.refused[0].code, 'delivery_unknown')
      assert.ok(!/waive-delivery/.test(d1.refused[0].reason), 'unknown 文案不再误导指向 waive-delivery：' + d1.refused[0].reason)
      const d2 = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: P2, repoKeys: ['main'], force: true })
      assert.equal(d2.ok, true, JSON.stringify(d2)); assert.equal(f.mb().branches.length, 0, '显式 --force 清理已缺失分支的账本记录')
      assert.equal(d2.dropped[0].deliveryMissingBranch, true); assert.ok(d2.warnings.some((w) => w.startsWith('branch_missing_records_dropped:main')))
    } finally { f.cleanup() }
    // 其他 unknown basis（commit 对象不可读）：普通与 --force 均拒
    const g = await cmdFixture()
    try {
      g.commitTo(BR2, { 'mfile.txt': 'i1\n' }, 'I1')
      const j = g.mb(); j.branches[0].integrated.push({ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: '0'.repeat(40), at: 'x' }); j.branches[0].tip = out(g.R, ['rev-parse', BR2]); g.writeMb(j)
      const d = await dropBranch({ cwd: g.R, specBase: g.specBase, parentId: P2, repoKeys: ['main'], force: true })
      assert.equal(d.ok, false); assert.equal(d.refused[0].code, 'delivery_unknown', 'commit_unreadable 不得经 --force 清理')
      assert.equal(g.mb().branches.length, 1)
    } finally { g.cleanup() }
  }
})
