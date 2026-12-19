/**
 * r7（2026-12-19 D-030@v1 / D-031@v1）合入前联合验收统一判定源测试。
 * 夹具链真实：父包建包 → 父 QA 登记 → 联验报告 → 轻量子包交付归档（真实 issueChildDeliveryRound）→ 集成分支 + 账本
 * → 真实 collectAndAcceptJoint 落盘 joint（四元组锚定）；正例与负例均在该真实 joint 上派生（不手写 verdict/证据自洽）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { submitApprovedPending } from '../src/master-manifest.js'
import { applyApproved } from '../src/master-apply.js'
import { issueChildDeliveryRound, collectAndAcceptJoint, verifyJointForMerge } from '../src/master-status.js'
import { fourTupleCheck, readJointFourTuple, mergeToMain } from '../src/master-branch-ops.js'
import { withStrictLock, resolveLockPath } from '../src/delivery-lock.js'
import { computeManifestDigest } from '../src/delivery-canonical.js'
import { runtimeStatePath } from '../src/runtime-paths.js'
import { writeJointReport } from './_master-test-helpers.mjs'

const P = 'project:test-joint-merge-gate'
let parentSeq = 0
const sha256 = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')

function git(cwd, args, opts = {}) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', ...opts })
  if (r.status !== 0 && !opts.allowFail) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r
}
const out = (cwd, args, opts) => git(cwd, args, opts).stdout.trim()

/** 在分支 br 上基于当前 tip 造提交（临时 index，主仓工作区零触碰）。 */
function commitTo(R, branch, files, message) {
  const tip = out(R, ['rev-parse', '--verify', `refs/heads/${branch}`])
  const tmpIdx = join(tmpdir(), `r7-gate-idx-${process.pid}-${randomBytes(4).toString('hex')}`)
  const env = { GIT_INDEX_FILE: tmpIdx }
  try {
    git(R, ['read-tree', tip], { env })
    for (const [p, c] of Object.entries(files)) {
      const blob = git(R, ['hash-object', '-w', '--stdin'], { input: c }).stdout.trim()
      git(R, ['update-index', '--add', '--cacheinfo', `100644,${blob},${p}`], { env })
    }
    const tree = out(R, ['write-tree'], { env })
    const c = git(R, ['commit-tree', tree, '-p', tip], { input: message }).stdout.trim()
    git(R, ['update-ref', `refs/heads/${branch}`, c, tip])
    return c
  } finally { try { rmSync(tmpIdx, { force: true }) } catch { /* ignore */ } }
}

function manifestWithChildren(project, parentId, revision, dirs) {
  const children = dirs.map((d, i) => ({ id: `c-${i + 1}`, dir: d, required: true, responsibility: `子包 ${i + 1}`, acceptanceRefs: [`i-${i + 1}`] }))
  const items = dirs.map((_, i) => ({ id: `i-${i + 1}`, sourceRef: `S-${i + 1}`, acceptance: `验收 ${i + 1}`, disposition: 'split-child', targetChildId: `c-${i + 1}` }))
  return { project, parentId, revision, items, children, dependencies: [], contracts: [] }
}

function writeParentQaReview(specBase, parentId, runId = 'review-2026-12-19-010101') {
  const pDir = join(specBase, 'changes', parentId)
  mkdirSync(pDir, { recursive: true })
  const rDir = join(specBase, '.runtime', 'stage-reviews', `execute-${runId}`)
  mkdirSync(rDir, { recursive: true })
  const review = { schemaVersion: 1, reviewType: 'acceptance', specVerdict: 'pass', qualityVerdict: 'pass', reviewedFiles: [`changes/${parentId}/design.md`], docHash: '0'.repeat(64), reviewerNotes: 'fixture' }
  writeFileSync(join(rDir, 'review.json'), JSON.stringify(review, null, 2) + '\n')
  mkdirSync(join(specBase, '.runtime', 'state'), { recursive: true })
  writeFileSync(runtimeStatePath(join(specBase, '.runtime'), `current-stage-review-run-id-execute-${parentId}`), runId + '\n')
}

/** 轻量子包：flow 子步全 done + 收口证据 → 真实签发 delivered 轮次 → 归档（rename 进 changes/archive/）。 */
function makeDeliveredLightweightChild(specBase, parentId, dir, childId) {
  const childDir = join(specBase, 'changes', dir)
  writeFileSync(join(childDir, 'flow-state.yaml'), 'tier: thin\nsubsteps:\n  artifacts: done\n  contract: done\n  acceptance: done\n  ledger: done\n  patch: done\n  review: done\n  probes: done\n  distill: done\n  archive: done\n  events: done\n')
  writeFileSync(join(childDir, 'close-receipt.md'), '# 收口回执\n')
  writeFileSync(join(childDir, 'change-patch.json'), JSON.stringify({ change: dir, files: [] }, null, 2) + '\n')
  const round = issueChildDeliveryRound({ childDir, specBase, project: P, parentId, childId })
  assert.equal(round.roundState, 'delivered')
  const archiveRoot = join(specBase, 'changes', 'archive')
  mkdirSync(archiveRoot, { recursive: true })
  renameSync(childDir, join(archiveRoot, dir))
  return { round, archivedDir: join(archiveRoot, dir) }
}

/**
 * 完整夹具：隔离 git 仓 + 父包 + 父 QA + 联验报告 + 已归档轻量子包 + 集成分支交付 + 真实联验 joint。
 * 联验在集成分支定型后执行 → joint 四元组锚定 mainHead/tip（与真实 P3 流程一致）。
 */
async function fixture({ withOther = false, twoChildren = false } = {}) {
  const T = mkdtempSync(join(tmpdir(), 'r7-gate-'))
  const R = join(T, 'repo')
  spawnSync('git', ['init', '-q', '-b', 'main', R], { encoding: 'utf8' })
  git(R, ['config', 'user.email', 't@t']); git(R, ['config', 'user.name', 't']); git(R, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(R, 'f.txt'), 'v0\n'); git(R, ['add', '.']); git(R, ['commit', '-qm', 'base'])
  const base = out(R, ['rev-parse', 'HEAD'])
  const specBase = join(R, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  // 可选第二仓（多仓写前复核/逐仓独立性）：local.yaml 注册 other=<R2>
  let R2 = null; let base2 = null; let BR2 = null; let i2 = null
  if (withOther) {
    R2 = join(T, 'repo-other')
    spawnSync('git', ['init', '-q', '-b', 'main', R2], { encoding: 'utf8' })
    git(R2, ['config', 'user.email', 't@t']); git(R2, ['config', 'user.name', 't']); git(R2, ['config', 'core.autocrlf', 'false'])
    writeFileSync(join(R2, 'g.txt'), 'v0\n'); git(R2, ['add', '.']); git(R2, ['commit', '-qm', 'base'])
    base2 = out(R2, ['rev-parse', 'HEAD'])
    writeFileSync(join(specBase, 'local.yaml'), `project: ${P}\nrepos:\n  other: ${R2.replace(/\\/g, '/')}\n`)
  }
  parentSeq++
  const parentId = `2026-12-19-r7-gate-parent-${parentSeq}`
  const childDirName = `2026-12-19-r7-child-${parentSeq}`
  const childDirName2 = `2026-12-19-r7-child2-${parentSeq}`
  const BR = `sillyspec/master/${parentId}`
  // 父包建包（submitApprovedPending + applyApproved 真实路径）；twoChildren：双必需子包（审查返修 P2-A 翻转场景）
  const childDirs = twoChildren ? [childDirName, childDirName2] : [childDirName]
  const m = manifestWithChildren(P, parentId, 1, childDirs)
  const digest = computeManifestDigest(m)
  const payload = { project: P, parentId, revision: 1, digest, manifest: m, approval: { project: P, parentId, questionId: `dq-r1-${digest.slice(0, 8)}`, revision: 1, digest, answerRef: 'u-answer' }, expectedRevision: 0, specBase }
  const sub = await submitApprovedPending(payload)
  assert.equal(sub.ok, true, JSON.stringify(sub))
  const ap = await applyApproved(m, payload.approval, 0, { specBase })
  assert.equal(ap.ok, true, JSON.stringify(ap.conflicts || ap))
  writeParentQaReview(specBase, parentId)
  const { round } = makeDeliveredLightweightChild(specBase, parentId, childDirName, 'c-1')
  const round2 = twoChildren ? makeDeliveredLightweightChild(specBase, parentId, childDirName2, 'c-2').round : null
  // 联验报告绑定「当前」轮次——须在子包交付签发之后写（顺序与真实父包 execute 一致）
  writeJointReport(specBase, parentId, { project: P })
  // 集成分支：交付提交 + master-branch.json 账本（integrated 登记该轮次）
  git(R, ['branch', BR, base]); git(R, ['config', `branch.${BR}.sillyspec-master-parent`, parentId])
  const i1 = commitTo(R, BR, { 'mfile.txt': 'i1\n' }, 'I1')
  const pDir = join(specBase, 'changes', parentId)
  const integratedMain = [{ childId: 'c-1', deliveryRoundId: round.deliveryRoundId, repo: 'main', commit: i1, at: 'x' }]
  if (twoChildren) integratedMain.push({ childId: 'c-2', deliveryRoundId: round2.deliveryRoundId, repo: 'main', commit: i1, at: 'x' })
  const branches = [{ repo: 'main', name: BR, base, tip: i1, createdAt: 'x', ownershipConfigKey: `branch.${BR}.sillyspec-master-parent`, baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: integratedMain, lastMerge: null }]
  if (withOther) {
    BR2 = `sillyspec/master/${parentId}`
    git(R2, ['branch', BR2, base2]); git(R2, ['config', `branch.${BR2}.sillyspec-master-parent`, parentId])
    i2 = commitTo(R2, BR2, { 'ofile.txt': 'o1\n' }, 'O1')
    branches.push({ repo: 'other', name: BR2, base: base2, tip: i2, createdAt: 'x', ownershipConfigKey: `branch.${BR2}.sillyspec-master-parent`, baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [{ childId: 'c-1', deliveryRoundId: round.deliveryRoundId, repo: 'other', commit: i2, at: 'x' }], lastMerge: null })
  }
  writeFileSync(join(pDir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: parentId, branches, lastJoint: null }))
  // 真实联验（collectAndAcceptJoint 锁内落盘；四元组按账本仓集合锚定）
  const acc = await collectAndAcceptJoint({ specBase, cwd: R, parentId, project: P })
  assert.equal(acc.ok, true, JSON.stringify(acc))
  const jointPath = join(pDir, 'joint-acceptance.json')
  const joint = JSON.parse(readFileSync(jointPath, 'utf8'))
  assert.equal(joint.current.verdict.status, 'accepted')
  assert.ok(joint.current.mainHeadAtJoint.main, '四元组 mainHead 已锚定')
  assert.equal(joint.current.integrationTipAtJoint.main, i1)
  if (withOther) assert.equal(joint.current.integrationTipAtJoint.other, i2, '第二仓四元组已锚定')
  const ctx = { cwd: R, specBase, parentId, project: P, pDir, jointPath, BR, base, i1, round, round2, childDirName, childDirName2, archivedChildDir: join(specBase, 'changes', 'archive', childDirName), archivedChildDir2: join(specBase, 'changes', 'archive', childDirName2), R2, base2, BR2, i2 }
  const readJoint = () => JSON.parse(readFileSync(jointPath, 'utf8'))
  const writeJoint = (j) => writeFileSync(jointPath, JSON.stringify(j))
  const writeOwnership = (o) => writeFileSync(join(ctx.archivedChildDir, 'master-ownership.json'), JSON.stringify(o))
  const readOwnership = () => JSON.parse(readFileSync(join(ctx.archivedChildDir, 'master-ownership.json'), 'utf8'))
  const verify = () => verifyJointForMerge({ specBase, parentId, cwd: R })
  const fourTuple = () => fourTupleCheck({ specBase, parentId, repoKey: 'main', repoRoot: R, branchRecord: { name: BR } })
  const cleanup = () => rmSync(T, { recursive: true, force: true })
  return { ...ctx, T, R, specBase, joint, readJoint, writeJoint, writeOwnership, readOwnership, verify, fourTuple, cleanup }
}

test('r7 verifyJointForMerge 正例：真实联验 + 已归档轻量子包 → ok（P0-1）；四元组 git 侧同放行', async () => {
  const f = await fixture()
  try {
    const v = f.verify()
    assert.equal(v.ok, true, JSON.stringify(v.reasons))
    assert.equal(v.code, null)
    assert.ok(v.snapshot.jointSha256 && v.snapshot.jointSha256.length === 64, '写前复核快照含 joint sha')
    assert.equal(v.snapshot.ownershipSha256['c-1'], sha256(join(f.archivedChildDir, 'master-ownership.json')), '快照含已归档子包 ownership sha（按归档目录）')
    const ft = f.fourTuple()
    assert.equal(ft.ok, true, JSON.stringify(ft.mismatches))
    assert.equal(ft.tip, f.i1)
  } finally { f.cleanup() }
})

test('r7 fourTupleCheck：轮次变 → mismatch（原意保留）；活动与归档并存 → dir_duplicated；轮次记录不在 active 清单 → child_not_in_active', async () => {
  const f = await fixture()
  try {
    // 轮次变（ownership 改 r2）：已归档目录经同源扫描仍读到 → 轮次失配拒
    const own = f.readOwnership()
    f.writeOwnership({ ...own, deliveryRoundId: 'r2-ffffffff', roundSeq: 2 })
    let ft = f.fourTuple()
    assert.equal(ft.ok, false); assert.equal(ft.code, 'merge_four_tuple_mismatch')
    assert.ok(ft.mismatches.some((m) => m.which === 'childDeliveryRounds' && m.actual === 'r2-ffffffff'))
    f.writeOwnership(own)
    // 活动与归档并存：复制一份归属到活动目录 → 歧义拒（不拼接证据）
    mkdirSync(join(f.specBase, 'changes', f.childDirName), { recursive: true })
    writeFileSync(join(f.specBase, 'changes', f.childDirName, 'master-ownership.json'), JSON.stringify(own))
    ft = f.fourTuple()
    assert.equal(ft.ok, false)
    assert.ok(ft.mismatches.some((m) => m.reason === 'dir_duplicated'), JSON.stringify(ft.mismatches))
    rmSync(join(f.specBase, 'changes', f.childDirName), { recursive: true, force: true })
    // childDeliveryRounds 含不在 active 清单的 childId
    const j = f.readJoint(); j.current.childDeliveryRounds.push({ childId: 'c-ghost', deliveryRoundId: 'r1-abcdef12' }); f.writeJoint(j)
    ft = f.fourTuple()
    assert.ok(ft.mismatches.some((m) => m.childId === 'c-ghost' && m.reason === 'child_not_in_active'))
  } finally { f.cleanup() }
})

test('r7 verifyJointForMerge 负例矩阵：七负例 + 最小 joint + 缺失/损坏/父 QA 失效/报告篡改/orphan 全部 fail-closed', async () => {
  // n1 空轮次
  {
    const f = await fixture()
    try {
      const j = f.readJoint(); j.current.childDeliveryRounds = []; f.writeJoint(j)
      const v = f.verify(); assert.equal(v.ok, false); assert.equal(v.code, 'merge_joint_invalid')
      assert.ok(v.reasons.includes('joint_child_rounds_empty'), v.reasons.join(';'))
    } finally { f.cleanup() }
  }
  // n2 同一子包轮次重复
  {
    const f = await fixture()
    try {
      const j = f.readJoint(); j.current.childDeliveryRounds.push({ ...j.current.childDeliveryRounds[0] }); f.writeJoint(j)
      const v = f.verify(); assert.equal(v.ok, false)
      assert.ok(v.reasons.some((r) => r.startsWith('joint_child_rounds_duplicate:c-1')), v.reasons.join(';'))
    } finally { f.cleanup() }
  }
  // n3 ownership project/parentId/childId 全错 → 身份冲突（不自证）
  {
    const f = await fixture()
    try {
      const own = f.readOwnership()
      f.writeOwnership({ ...own, project: 'evil', parentId: 'evil-parent', childId: 'ghost' })
      const v = f.verify(); assert.equal(v.ok, false)
      assert.ok(v.reasons.includes('child_identity_conflict:' + f.childDirName), v.reasons.join(';'))
      // 身份不自证 → 交付不计入（delivered=false → child_not_delivered），不得靠 joint 记录自洽放行
      assert.ok(v.reasons.includes('child_not_delivered:' + f.childDirName), v.reasons.join(';'))
    } finally { f.cleanup() }
  }
  // n4 活跃与归档并存
  {
    const f = await fixture()
    try {
      mkdirSync(join(f.specBase, 'changes', f.childDirName), { recursive: true })
      writeFileSync(join(f.specBase, 'changes', f.childDirName, 'master-ownership.json'), JSON.stringify(f.readOwnership()))
      const v = f.verify(); assert.equal(v.ok, false)
      assert.ok(v.reasons.includes('child_identity_conflict:' + f.childDirName), v.reasons.join(';'))
    } finally { f.cleanup() }
  }
  // n5 evidenceRefs=[] → 聚合证据缺项（QA/报告/子包证据均未登记——逐条 sha 对空集失明，须按聚合一一对应拒）
  {
    const f = await fixture()
    try {
      const j = f.readJoint(); j.current.evidenceRefs = []; f.writeJoint(j)
      const v = f.verify(); assert.equal(v.ok, false)
      assert.ok(v.reasons.some((r) => r.startsWith('joint_evidence_incomplete:')), v.reasons.join(';'))
      // n5-bis 混入来源不明引用（不在 QA/报告/子包证据聚合内）→ 拒（来源合法）
      const j2 = f.readJoint()
      const foreign = join(f.specBase, 'changes', f.parentId, 'foreign-evidence.md')
      writeFileSync(foreign, '# 来源不明\n')
      j2.current.evidenceRefs.push({ path: `changes/${f.parentId}/foreign-evidence.md`, sha256: sha256(foreign) })
      f.writeJoint(j2)
      const v2 = f.verify(); assert.equal(v2.ok, false)
      assert.ok(v2.reasons.some((r) => r.startsWith('joint_evidence_unexpected:')), v2.reasons.join(';'))
    } finally { f.cleanup() }
  }
  // n6 revision/digest 与 active 不一致
  {
    const f = await fixture()
    try {
      const j = f.readJoint(); j.current.revision = 99; j.current.digest = 'f'.repeat(64); f.writeJoint(j)
      const v = f.verify(); assert.equal(v.ok, false)
      assert.ok(v.reasons.includes('joint_acceptance_stale'), v.reasons.join(';'))
    } finally { f.cleanup() }
  }
  // n7 verdict rejected
  {
    const f = await fixture()
    try {
      const j = f.readJoint(); j.current.verdict = { ok: false, status: 'rejected', requiredChildren: 1, deliveredChildren: 0 }; f.writeJoint(j)
      const v = f.verify(); assert.equal(v.ok, false)
      assert.ok(v.reasons.includes('joint_acceptance_verdict_invalid'), v.reasons.join(';'))
    } finally { f.cleanup() }
  }
  // n8 最小四元组 joint（无 verdict/QA/报告/childDeliveries）
  {
    const f = await fixture()
    try {
      const j = f.readJoint()
      f.writeJoint({ schemaVersion: 1, project: P, parentId: f.parentId, current: { revision: j.current.revision, digest: j.current.digest, mainHeadAtJoint: j.current.mainHeadAtJoint, integrationTipAtJoint: j.current.integrationTipAtJoint, childDeliveryRounds: j.current.childDeliveryRounds, evidenceRefs: j.current.evidenceRefs }, history: [] })
      const v = f.verify(); assert.equal(v.ok, false)
      for (const frag of ['joint_acceptance_verdict_invalid', 'parent_qa_missing', 'acceptance_report_refs_empty', 'child_evidence_missing:all']) assert.ok(v.reasons.some((r) => r.startsWith(frag)), `${frag} ∈ ${v.reasons.join(';')}`)
    } finally { f.cleanup() }
  }
  // joint 缺失 / 损坏
  {
    const f = await fixture()
    try {
      rmSync(f.jointPath)
      let v = f.verify(); assert.equal(v.ok, false); assert.ok(v.reasons.includes('joint_acceptance_missing'))
      writeFileSync(f.jointPath, '{bad')
      v = f.verify(); assert.equal(v.ok, false); assert.ok(v.reasons.includes('joint_acceptance_corrupted'))
    } finally { f.cleanup() }
  }
  // 父 QA 当前登记失效（marker 指向不存在的 runId）→ parent_qa_registration_lost
  {
    const f = await fixture()
    try {
      writeFileSync(runtimeStatePath(join(f.specBase, '.runtime'), `current-stage-review-run-id-execute-${f.parentId}`), 'review-2026-12-19-999999\n')
      const v = f.verify(); assert.equal(v.ok, false)
      assert.ok(v.reasons.some((r) => r.startsWith('parent_qa_registration_lost')), v.reasons.join(';'))
    } finally { f.cleanup() }
  }
  // 联验报告内容篡改（sha 失配）
  {
    const f = await fixture()
    try {
      const j = f.readJoint()
      const rep = j.current.acceptanceReportRefs[0]
      writeFileSync(join(f.specBase, rep.path), readFileSync(join(f.specBase, rep.path), 'utf8') + '\n篡改\n')
      const v = f.verify(); assert.equal(v.ok, false)
      assert.ok(v.reasons.some((r) => r.startsWith('evidence_sha_mismatch:')), v.reasons.join(';'))
    } finally { f.cleanup() }
  }
  // orphan 归属：指向本父包却不在 active 清单 → relationConflicts 进 reasons
  {
    const f = await fixture()
    try {
      const ghostDir = join(f.specBase, 'changes', 'archive', '2026-12-19-r7-ghost')
      mkdirSync(ghostDir, { recursive: true })
      writeFileSync(join(ghostDir, 'master-ownership.json'), JSON.stringify({ schemaVersion: 1, project: P, parentId: f.parentId, childId: 'c-ghost', roundState: 'delivered', deliveryRoundId: 'r1-abcdef12', roundSeq: 1, publishedRevision: 1 }))
      const v = f.verify(); assert.equal(v.ok, false)
      assert.ok(v.reasons.some((r) => r.startsWith('orphan_child_ownership:')), v.reasons.join(';'))
    } finally { f.cleanup() }
  }
})

// ── r7 task-36（D-031@v1）：mergeToMain 接线——唯一默认分支推进入口的联验门、写前复核、锁互斥、幂等语义 ──

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const mainOf = (R) => out(R, ['rev-parse', 'main'])

test('r7 mergeToMain 正例：已归档轻量子包 + 真实联验 → merged（P0-1：集成分支内容真实进 main）；重复调用 already_merged', async () => {
  const f = await fixture()
  try {
    const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m.ok, true, JSON.stringify(m.errors))
    assert.equal(m.merged.length, 1); assert.equal(m.merged[0].status, 'merged')
    assert.equal(mainOf(f.R), m.merged[0].commit)
    assert.equal(out(f.R, ['show', 'main:mfile.txt']), 'i1', '子包交付内容真实进入默认分支')
    assert.equal(m.merged[0].evidence.assessed, 'fully_merged')
    const m2 = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m2.ok, true); assert.equal(m2.merged[0].status, 'already_merged')
  } finally { f.cleanup() }
})

test('r7 mergeToMain 负例矩阵：七负例 + 最小 joint → merge_joint_invalid、main 零推进、lastMerge 不覆写', async () => {
  // 逐场景独立夹具（真实联验基线上只破坏一项）
  const run = async (name, mutate, expectFrag) => {
    const f = await fixture()
    try {
      const before = mainOf(f.R)
      mutate(f)
      const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(m.ok, false, `${name}: 应拒`)
      assert.equal(m.errors[0].code, 'merge_joint_invalid', `${name}: ${JSON.stringify(m.errors)}`)
      assert.ok(m.errors[0].reasons.some((r) => r.startsWith(expectFrag)), `${name}: ${expectFrag} ∈ ${JSON.stringify(m.errors[0].reasons)}`)
      assert.equal(mainOf(f.R), before, `${name}: main 零推进`)
      assert.equal(m.merged.length, 0, `${name}: 无 merged`)
      const mb = JSON.parse(readFileSync(join(f.pDir, 'master-branch.json'), 'utf8'))
      assert.equal(mb.branches[0].lastMerge, null, `${name}: lastMerge 不覆写（联验无效是前置事实）`)
    } finally { f.cleanup() }
  }
  await run('n1-empty-rounds', (f) => { const j = f.readJoint(); j.current.childDeliveryRounds = []; f.writeJoint(j) }, 'joint_child_rounds_empty')
  await run('n2-duplicate', (f) => { const j = f.readJoint(); j.current.childDeliveryRounds.push({ ...j.current.childDeliveryRounds[0] }); f.writeJoint(j) }, 'joint_child_rounds_duplicate')
  await run('n3-wrong-identity', (f) => { const o = f.readOwnership(); f.writeOwnership({ ...o, project: 'evil', parentId: 'evil-parent', childId: 'ghost' }) }, 'child_identity_conflict')
  await run('n4-dual-dir', (f) => { mkdirSync(join(f.specBase, 'changes', f.childDirName), { recursive: true }); writeFileSync(join(f.specBase, 'changes', f.childDirName, 'master-ownership.json'), JSON.stringify(f.readOwnership())) }, 'child_identity_conflict')
  await run('n5-empty-evidence', (f) => { const j = f.readJoint(); j.current.evidenceRefs = []; f.writeJoint(j) }, 'joint_evidence_incomplete')
  await run('n6-stale-revision', (f) => { const j = f.readJoint(); j.current.revision = 99; j.current.digest = 'f'.repeat(64); f.writeJoint(j) }, 'joint_acceptance_stale')
  await run('n7-rejected', (f) => { const j = f.readJoint(); j.current.verdict = { ok: false, status: 'rejected', requiredChildren: 1, deliveredChildren: 0 }; f.writeJoint(j) }, 'joint_acceptance_verdict_invalid')
  await run('n8-minimal-joint', (f) => { const j = f.readJoint(); f.writeJoint({ schemaVersion: 1, project: P, parentId: f.parentId, current: { revision: j.current.revision, digest: j.current.digest, mainHeadAtJoint: j.current.mainHeadAtJoint, integrationTipAtJoint: j.current.integrationTipAtJoint, childDeliveryRounds: j.current.childDeliveryRounds, evidenceRefs: j.current.evidenceRefs }, history: [] }) }, 'joint_acceptance_verdict_invalid')
})

test('r7 mergeToMain 写前复核：仓 main 写后 joint 被改 → 仓 other merge_joint_changed_during_merge 零推进（部分合入如实回执）', async () => {
  const f = await fixture({ withOther: true })
  try {
    const otherBefore = mainOf(f.R2)
    const m = await mergeToMain({
      cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main', 'other'],
      hooks: { afterWrite: () => { const j = f.readJoint(); j.current.verdict = { ...j.current.verdict, status: 'rejected', ok: false }; f.writeJoint(j) } },
    })
    assert.equal(m.merged.length, 1, JSON.stringify(m.merged))
    assert.equal(m.merged[0].repo, 'main'); assert.equal(m.merged[0].status, 'merged')
    const err = m.errors.find((e) => e.repo === 'other')
    assert.equal(err.code, 'merge_joint_changed_during_merge', JSON.stringify(m.errors))
    assert.equal(err.changed, 'joint-acceptance.json')
    assert.equal(mainOf(f.R2), otherBefore, '仓 other 默认分支零推进')
    assert.notEqual(git(f.R2, ['show', 'main:ofile.txt'], { allowFail: true }).status, 0, 'other 仓交付内容未进其 main')
    assert.ok(m.partialMerge.some((p) => p.repo === 'main' && p.status === 'merged') && m.partialMerge.some((p) => p.repo === 'other' && p.status === 'failed'), JSON.stringify(m.partialMerge))
  } finally { f.cleanup() }
})

test('r7 mergeToMain 锁语义：同进程重入 → lock_order_violation 零写（防自旋）；跨进程持 master 锁 → 等待不读半写态，释放后成功', async () => {
  const f = await fixture()
  try {
    const before = mainOf(f.R)
    // ① 同进程已持同键 master 锁再调 merge-to-main：checkOrder 既有守卫 fail-closed（防嵌套自旋至超时）
    await withStrictLock({ kind: 'master', project: P, key: f.parentId, specBase: f.specBase, purpose: 'test-hold' }, async () => {
      const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(m.ok, false)
      assert.equal(m.errors[0].code, 'lock_order_violation')
    })
    assert.equal(mainOf(f.R), before, '同进程重入零推进')
    // ② 跨进程持锁（真实互斥语义）：merge-to-main 等待，不读半写 joint/ownership；释放后按锁内判定源正常合入
    const lockPath = resolveLockPath({ kind: 'master', project: P, key: f.parentId, specBase: f.specBase })
    const holderScript = join(f.T, 'hold-lock.mjs')
    const lockModUrl = new URL('../src/delivery-lock.js', import.meta.url).href
    writeFileSync(holderScript, [
      `import { withStrictLock } from ${JSON.stringify(lockModUrl)}`,
      `await withStrictLock({ kind: 'master', project: ${JSON.stringify(P)}, key: ${JSON.stringify(f.parentId)}, specBase: ${JSON.stringify(f.specBase)}, purpose: 'cross-proc-hold' }, async () => { await new Promise((r) => setTimeout(r, 1500)) })`,
    ].join('\n'))
    const child = spawn('node', [holderScript], { stdio: 'ignore' })
    const childExited = new Promise((res) => child.on('exit', res))
    for (let i = 0; i < 150 && !existsSync(lockPath); i++) await sleep(20)
    assert.ok(existsSync(lockPath), '跨进程已持锁')
    const mergeP = mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    await sleep(400)
    assert.equal(mainOf(f.R), before, '等待期间 main 未推进（未读到半写态、未抢跑）')
    const m = await mergeP
    await childExited
    assert.equal(m.ok, true, JSON.stringify(m.errors))
    assert.equal(m.merged[0].status, 'merged')
  } finally { f.cleanup() }
})

test('r7 mergeToMain 幂等分支语义：合入后 joint 篡改为 rejected → already_merged 仍 ok（历史事实，不证明联验当前有效、不推进）', async () => {
  const f = await fixture()
  try {
    let m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m.ok, true)
    const mainAfter = mainOf(f.R)
    const j = f.readJoint(); j.current.verdict = { ok: false, status: 'rejected', requiredChildren: 1, deliveredChildren: 0 }; f.writeJoint(j)
    m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m.ok, true, JSON.stringify(m.errors))
    assert.equal(m.merged[0].status, 'already_merged')
    assert.equal(m.merged[0].evidence.assessed, 'fully_merged')
    assert.equal(mainOf(f.R), mainAfter, '幂等分支不推进默认分支')
  } finally { f.cleanup() }
})

// ── r7 独立对抗审查返修（task-39）：2×P2 + 2×P3 先红后绿 ──

test('r7 审查返修 P2-B：合入门须读交付边界冻结——复评待确认/账本损坏期间 merge_joint_invalid 零推进（与 acceptJoint/归档门/准入同源）', async () => {
  // 复评待确认（真实写者形态：reassessment.status=pending_review）
  {
    const f = await fixture()
    try {
      writeFileSync(join(f.pDir, 'delivery-boundary.json'), JSON.stringify({ schemaVersion: 1, mode: 'split-approved', handoff: null, reassessment: { status: 'pending_review', targetRevision: 2, affectedIds: [], affectedChildIds: [], affectedContracts: [] } }))
      const v = f.verify()
      assert.equal(v.ok, false)
      assert.ok(v.reasons.some((r) => r.startsWith('delivery_reassessment_pending:')), v.reasons.join(';'))
      const before = mainOf(f.R)
      const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(m.ok, false); assert.equal(m.errors[0].code, 'merge_joint_invalid')
      assert.equal(mainOf(f.R), before, '冻结期 main 零推进')
    } finally { f.cleanup() }
  }
  // 账本损坏 → fail-closed 转 reason（归档门/准入抛 boundary_file_corrupted；合入门不吞、不放行）
  {
    const f = await fixture()
    try {
      writeFileSync(join(f.pDir, 'delivery-boundary.json'), '{bad-json')
      const v = f.verify()
      assert.equal(v.ok, false)
      assert.ok(v.reasons.includes('boundary_file_corrupted'), v.reasons.join(';'))
      const before = mainOf(f.R)
      const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(m.ok, false); assert.equal(m.errors[0].code, 'merge_joint_invalid')
      assert.equal(mainOf(f.R), before, '账本损坏 main 零推进')
    } finally { f.cleanup() }
  }
  // 冻结解除后恢复放行（不误伤）
  {
    const f = await fixture()
    try {
      writeFileSync(join(f.pDir, 'delivery-boundary.json'), JSON.stringify({ schemaVersion: 1, mode: 'split-approved', handoff: null, reassessment: { status: 'none', targetRevision: null, affectedIds: [], affectedChildIds: [], affectedContracts: [] } }))
      const v = f.verify()
      assert.equal(v.ok, true, v.reasons.join(';'))
    } finally { f.cleanup() }
  }
})

test('r7 审查返修 P2-A：master.json 清单根锚——手工翻转 required 收窄联验范围（三文件整造）→ master_manifest_tampered 零推进', async () => {
  const f = await fixture({ twoChildren: true })
  try {
    // 基线：合法合入不受影响（重算 digest == 存储 digest）
    assert.equal(f.verify().ok, true, '基线放行')
    // 整造：c-1 翻转为可选 + 报告只绑 c-2 + joint 去 c-1（digest/revision 不动——手工编辑不留痕）
    const mp = join(f.pDir, 'master.json')
    const master = JSON.parse(readFileSync(mp, 'utf8'))
    master.active.children.find((c) => c.id === 'c-1').required = false
    writeFileSync(mp, JSON.stringify(master, null, 2))
    writeJointReport(f.specBase, f.parentId, { project: P })
    const j = f.readJoint()
    j.current.childDeliveryRounds = j.current.childDeliveryRounds.filter((r) => r.childId !== 'c-1')
    j.current.childDeliveries = j.current.childDeliveries.filter((d) => d.childId !== 'c-1')
    const kept = new Set(j.current.childDeliveries.flatMap((d) => d.evidenceRefs.map((e) => e.path)))
    kept.add(j.current.parentQaRef); for (const r of j.current.acceptanceReportRefs) kept.add(r.path)
    j.current.evidenceRefs = j.current.evidenceRefs.filter((e) => kept.has(e.path))
    j.current.verdict.requiredChildren = 1; j.current.verdict.deliveredChildren = 1
    f.writeJoint(j)
    const v = f.verify()
    assert.equal(v.ok, false)
    assert.ok(v.reasons.includes('master_manifest_tampered'), v.reasons.join(';'))
    const before = mainOf(f.R)
    const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m.ok, false); assert.equal(m.errors[0].code, 'merge_joint_invalid')
    assert.ok(m.errors[0].reasons.includes('master_manifest_tampered'))
    assert.equal(mainOf(f.R), before, '清单篡改 main 零推进')
  } finally { f.cleanup() }
})

test('r7 审查返修 P3：childDeliveries 条目 sha 与聚合 分叉 → joint_evidence_entry_mismatch；designBasisRefs 越出父目录四件套（含 .. 越界）→ joint_design_basis_invalid', async () => {
  // P3-B1：条目 sha 分叉（聚合与磁盘原样，仅 cd 条目改假）——归档门可察、合入门此前不察
  {
    const f = await fixture()
    try {
      const j = f.readJoint()
      j.current.childDeliveries[0].evidenceRefs[0].sha256 = 'f'.repeat(64)
      f.writeJoint(j)
      const v = f.verify()
      assert.equal(v.ok, false)
      assert.ok(v.reasons.some((r) => r.startsWith('joint_evidence_entry_mismatch:')), v.reasons.join(';'))
    } finally { f.cleanup() }
  }
  // P3-B4/A2：designBasisRefs 混入 `..` 越界路径 + 聚合同 path 真 sha → 此前放行
  {
    const f = await fixture()
    try {
      const foreign = join(f.T, 'outside.md')
      writeFileSync(foreign, '# 越界\n')
      const j = f.readJoint()
      const ref = { path: `changes/${f.parentId}/../../../outside.md`, sha256: sha256(foreign) }
      j.current.designBasisRefs = [...(j.current.designBasisRefs || []), ref]
      j.current.evidenceRefs.push(ref)
      f.writeJoint(j)
      const v = f.verify()
      assert.equal(v.ok, false)
      assert.ok(v.reasons.some((r) => r.startsWith('joint_design_basis_invalid:')), v.reasons.join(';'))
    } finally { f.cleanup() }
  }
  // 合法 designBasisRefs（父目录四件套内）仍放行（复审 P4-2：先落 requirements.md 再断言——不得以 existsSync 守护跳过）
  {
    const f = await fixture()
    try {
      const abs = join(f.pDir, 'requirements.md')
      writeFileSync(abs, '# 父包需求\n')
      const j = f.readJoint()
      const ref = { path: `changes/${f.parentId}/requirements.md`, sha256: sha256(abs) }
      j.current.designBasisRefs = [...(j.current.designBasisRefs || []), ref]
      j.current.evidenceRefs.push(ref)
      f.writeJoint(j)
      const v = f.verify()
      assert.equal(v.ok, true, v.reasons.join(';'))
      // 复审 P4-1：designBasisRefs 条目 sha 与聚合同 path 分叉 → 可察（追溯字段同口径）
      const j2 = f.readJoint()
      j2.current.designBasisRefs[0].sha256 = 'e'.repeat(64)
      f.writeJoint(j2)
      const v2 = f.verify()
      assert.equal(v2.ok, false)
      assert.ok(v2.reasons.some((r) => r.startsWith('joint_evidence_entry_mismatch:')), v2.reasons.join(';'))
    } finally { f.cleanup() }
  }
})
