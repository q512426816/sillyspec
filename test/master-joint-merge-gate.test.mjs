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
import { fourTupleCheck, readJointFourTuple, mergeToMain, dropBranch, verifyDeliveriesDisposed, verifyCurrentRoundIntegrated, assessBranchDelivery, syncMain } from '../src/master-branch-ops.js'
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
async function fixture({ withOther = false, withThird = false, twoChildren = false } = {}) {
  const T = mkdtempSync(join(tmpdir(), 'r7-gate-'))
  const R = join(T, 'repo')
  spawnSync('git', ['init', '-q', '-b', 'main', R], { encoding: 'utf8' })
  git(R, ['config', 'user.email', 't@t']); git(R, ['config', 'user.name', 't']); git(R, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(R, 'f.txt'), 'v0\n'); git(R, ['add', '.']); git(R, ['commit', '-qm', 'base'])
  const base = out(R, ['rev-parse', 'HEAD'])
  const specBase = join(R, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  // 可选额外仓（多仓写前复核/逐仓独立性/三仓链式停止）：local.yaml 注册 other=<R2>（withThird 再加 third=<R3>）
  const extraRepos = withOther ? (withThird ? ['other', 'third'] : ['other']) : []
  const extra = {} // key → { R, base, tip, i }
  if (extraRepos.length) {
    const lines = extraRepos.map((k) => {
      const Rk = join(T, `repo-${k}`)
      spawnSync('git', ['init', '-q', '-b', 'main', Rk], { encoding: 'utf8' })
      git(Rk, ['config', 'user.email', 't@t']); git(Rk, ['config', 'user.name', 't']); git(Rk, ['config', 'core.autocrlf', 'false'])
      writeFileSync(join(Rk, `${k}.txt`), 'v0\n'); git(Rk, ['add', '.']); git(Rk, ['commit', '-qm', 'base'])
      extra[k] = { R: Rk, base: out(Rk, ['rev-parse', 'HEAD']) }
      return `  ${k}: ${Rk.replace(/\\/g, '/')}`
    })
    writeFileSync(join(specBase, 'local.yaml'), `project: ${P}\nrepos:\n${lines.join('\n')}\n`)
  }
  let R2 = extra.other?.R ?? null; let base2 = extra.other?.base ?? null; let BR2 = null; let i2 = null
  let R3 = extra.third?.R ?? null; let base3 = extra.third?.base ?? null; let BR3 = null; let i3 = null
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
  for (const k of extraRepos) {
    const BRk = `sillyspec/master/${parentId}`
    const Rk = extra[k].R
    git(Rk, ['branch', BRk, extra[k].base]); git(Rk, ['config', `branch.${BRk}.sillyspec-master-parent`, parentId])
    const ik = commitTo(Rk, BRk, { [`${k}-file.txt`]: `${k}1\n` }, `${k} I1`)
    extra[k].tip = ik
    branches.push({ repo: k, name: BRk, base: extra[k].base, tip: ik, createdAt: 'x', ownershipConfigKey: `branch.${BRk}.sillyspec-master-parent`, baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [{ childId: 'c-1', deliveryRoundId: round.deliveryRoundId, repo: k, commit: ik, at: 'x' }], lastMerge: null })
    if (k === 'other') { BR2 = BRk; i2 = ik }
    if (k === 'third') { BR3 = BRk; i3 = ik }
  }
  writeFileSync(join(pDir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: parentId, branches, lastJoint: null }))
  // r8：子包仓归属（verifyCurrentRoundIntegrated 按 childRepos 逐仓核验当前轮次 integrated 条目）
  writeFileSync(join(pDir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: P, parentId, bootstrapDirect: [], childRepos: { 'c-1': ['main', ...extraRepos], ...(twoChildren ? { 'c-2': ['main'] } : {}) } }, null, 2))
  // 真实联验（collectAndAcceptJoint 锁内落盘；四元组按账本仓集合锚定）
  const acc = await collectAndAcceptJoint({ specBase, cwd: R, parentId, project: P })
  assert.equal(acc.ok, true, JSON.stringify(acc))
  const jointPath = join(pDir, 'joint-acceptance.json')
  const joint = JSON.parse(readFileSync(jointPath, 'utf8'))
  assert.equal(joint.current.verdict.status, 'accepted')
  assert.ok(joint.current.mainHeadAtJoint.main, '四元组 mainHead 已锚定')
  assert.equal(joint.current.integrationTipAtJoint.main, i1)
  for (const k of extraRepos) assert.equal(joint.current.integrationTipAtJoint[k], extra[k].tip, `仓 ${k} 四元组已锚定`)
  const ctx = { cwd: R, specBase, parentId, project: P, pDir, jointPath, BR, base, i1, round, round2, childDirName, childDirName2, archivedChildDir: join(specBase, 'changes', 'archive', childDirName), archivedChildDir2: join(specBase, 'changes', 'archive', childDirName2), R2, base2, BR2, i2, R3, base3, BR3, i3, extraRepos, extra }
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

test('r7/r8 mergeToMain 写前复核：仓 main 写后 joint 被改 → 仓 other merge_joint_invalidated_during_merge 零推进 + 停止后续仓 + partialMerge 如实', async () => {
  const f = await fixture({ withOther: true, withThird: true })
  try {
    const otherBefore = mainOf(f.R2)
    const thirdBefore = mainOf(f.R3)
    const m = await mergeToMain({
      cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main', 'other', 'third'],
      hooks: { afterWrite: () => { const j = f.readJoint(); j.current.verdict = { ...j.current.verdict, status: 'rejected', ok: false }; f.writeJoint(j) } },
    })
    assert.equal(m.merged.length, 1, JSON.stringify(m.merged))
    assert.equal(m.merged[0].repo, 'main'); assert.equal(m.merged[0].status, 'merged')
    const err = m.errors.find((e) => e.repo === 'other')
    // r8 D-033：sha 快速路径与全量重验统一并入新码（r7 merge_joint_changed_during_merge 退役）；reasons 透传判定源此刻结论
    assert.equal(err.code, 'merge_joint_invalidated_during_merge', JSON.stringify(m.errors))
    assert.ok(err.reasons.some((r) => r.startsWith('joint_acceptance_verdict_invalid')), JSON.stringify(err.reasons))
    assert.equal(m.stopped, 'joint_invalidated', '停止后续仓写入')
    assert.equal(mainOf(f.R2), otherBefore, '仓 other 默认分支零推进')
    assert.equal(mainOf(f.R3), thirdBefore, '仓 third 未尝试、零推进')
    assert.notEqual(git(f.R2, ['show', 'main:other-file.txt'], { allowFail: true }).status, 0, 'other 仓交付内容未进其 main')
    assert.ok(m.partialMerge.some((p) => p.repo === 'main' && p.status === 'merged'), JSON.stringify(m.partialMerge))
    assert.ok(m.partialMerge.some((p) => p.repo === 'other' && p.status === 'failed'), JSON.stringify(m.partialMerge))
    assert.ok(m.partialMerge.some((p) => p.repo === 'third' && p.status === 'skipped'), '未尝试仓如实标 skipped：' + JSON.stringify(m.partialMerge))
    assert.equal(m.errors.filter((e) => e.repo === 'third').length, 0, '未尝试仓不产生错误条目')
  } finally { f.cleanup() }
})

test('r8 每仓完整重验（D-033）：仓 main 写后 afterWrite 篡改联验报告 / 新增 pending_review 冻结 → 判定源失效 → 第二仓拒 + 第三仓 skipped（r7 仅 sha 快照对此失明）', async () => {
  // ① 篡改报告（joint 文件与 ownership 未变——r7 sha 快照不可察）
  {
    const f = await fixture({ withOther: true, withThird: true })
    try {
      const otherBefore = mainOf(f.R2); const thirdBefore = mainOf(f.R3)
      const m = await mergeToMain({
        cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main', 'other', 'third'],
        hooks: { afterWrite: () => { const rp = join(f.pDir, 'joint-acceptance-report.md'); writeFileSync(rp, readFileSync(rp, 'utf8') + '\n篡改\n') } },
      })
      assert.equal(m.merged.length, 1); assert.equal(m.merged[0].repo, 'main')
      const err = m.errors.find((e) => e.repo === 'other')
      assert.equal(err.code, 'merge_joint_invalidated_during_merge', JSON.stringify(m.errors))
      assert.ok(err.reasons.some((r) => r.startsWith('evidence_sha_mismatch:') || r.startsWith('joint_acceptance_report_')), JSON.stringify(err.reasons))
      assert.equal(m.stopped, 'joint_invalidated')
      assert.equal(mainOf(f.R2), otherBefore, '仓 other 零推进（独立复现 r8-repro P1-a 的漏洞形态反转）')
      assert.equal(mainOf(f.R3), thirdBefore)
      assert.ok(m.partialMerge.some((p) => p.repo === 'third' && p.status === 'skipped'))
    } finally { f.cleanup() }
  }
  // ② 新增 pending_review 冻结（delivery-boundary.json——r7 sha 快照不可察）
  {
    const f = await fixture({ withOther: true, withThird: true })
    try {
      const otherBefore = mainOf(f.R2)
      const m = await mergeToMain({
        cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main', 'other', 'third'],
        hooks: { afterWrite: () => { writeFileSync(join(f.pDir, 'delivery-boundary.json'), JSON.stringify({ schemaVersion: 1, mode: 'split-approved', handoff: null, reassessment: { status: 'pending_review', targetRevision: 2, affectedIds: [], affectedChildIds: [], affectedContracts: [] } })) } },
      })
      const err = m.errors.find((e) => e.repo === 'other')
      assert.equal(err.code, 'merge_joint_invalidated_during_merge', JSON.stringify(m.errors))
      assert.ok(err.reasons.some((r) => r.startsWith('delivery_reassessment_pending:')), JSON.stringify(err.reasons))
      assert.equal(mainOf(f.R2), otherBefore, '仓 other 零推进（独立复现 r8-repro P1-b 的漏洞形态反转）')
      assert.ok(m.partialMerge.some((p) => p.repo === 'third' && p.status === 'skipped'), 'third 未尝试')
    } finally { f.cleanup() }
  }
  // ③ 四元组仓级失配不触发停止（既有逐仓独立语义）：仓 other 的 tip 被外部推进 → 仅 other 拒，third 正常合入
  {
    const f = await fixture({ withOther: true, withThird: true })
    try {
      commitTo(f.R2, f.BR2, { 'other-extra.txt': 'x\n' }, 'external advance')
      const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main', 'other', 'third'] })
      assert.equal(m.stopped, undefined, '四元组失配不触发 stopped')
      assert.equal(m.merged.filter((x) => x.status === 'merged').length, 2, 'main 与 third 合入')
      assert.equal(m.errors.find((e) => e.repo === 'other')?.code, 'merge_four_tuple_mismatch')
    } finally { f.cleanup() }
  }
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

// ── r8（D-032@v1 / FR-17）：当前轮次交付证据——联验轮次须与归属仓 integrated 当前条目对应 ──

/** r2 签发（不 apply）：真实 invalidate + issue + 报告刷新 + 真实联验；返回 r2 轮次 */
async function issueR2WithoutApply(f) {
  const { invalidateChildDeliveryRound } = await import('../src/master-status.js')
  invalidateChildDeliveryRound({ childDir: f.archivedChildDir, specBase: f.specBase, project: P, parentId: f.parentId, childId: 'c-1' })
  const r2 = issueChildDeliveryRound({ childDir: f.archivedChildDir, specBase: f.specBase, project: P, parentId: f.parentId, childId: 'c-1' })
  assert.equal(r2.roundSeq, 2)
  writeJointReport(f.specBase, f.parentId, { project: P })
  const acc = await collectAndAcceptJoint({ specBase: f.specBase, cwd: f.R, parentId: f.parentId, project: P })
  assert.equal(acc.ok, true, JSON.stringify(acc))
  assert.equal(acc.current.childDeliveryRounds[0].deliveryRoundId, r2.deliveryRoundId, '联验绑定 r2')
  return r2
}

test('r8 P0 当前轮次交付证据：r2 签发未 apply → 合入门/幂等/归档门/处置硬门/drop 全部 fail-closed 零推进；补当前条目后放行', async () => {
  const f = await fixture()
  try {
    const r2 = await issueR2WithoutApply(f)
    // 合入门：joint=r2、ownership=r2、但 integrated 当前条目仍是 r1 → 拒（独立复现 .runtime/logs/r8-repro.log 的漏洞形态）
    const v = f.verify()
    assert.equal(v.ok, false)
    assert.ok(v.reasons.some((r) => r.startsWith(`round_delivery_missing:c-1@${r2.deliveryRoundId}:main`)), v.reasons.join(';'))
    const before = mainOf(f.R)
    let m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m.ok, false); assert.equal(m.errors[0].code, 'merge_joint_invalid')
    assert.ok(m.errors[0].reasons.some((r) => r.startsWith('round_delivery_missing:')), JSON.stringify(m.errors[0].reasons))
    assert.equal(mainOf(f.R), before, 'main 零推进（r2 内容未进集成分支，不得合入）')
    assert.equal(JSON.parse(readFileSync(join(f.pDir, 'master-branch.json'), 'utf8')).branches[0].lastMerge, null, '不覆写 lastMerge')
    // 幂等分支不得冒充合入完成
    m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m.ok, false); assert.equal(m.merged.length, 0, '不得 already_merged')
    assert.equal(mainOf(f.R), before)
    // 归档门同源
    const { verifyJointBeforeArchive } = await import('../src/master-status.js')
    const arch = verifyJointBeforeArchive({ specBase: f.specBase, parentId: f.parentId, changeDir: f.pDir })
    assert.equal(arch.ok, false)
    assert.ok(arch.reasons.some((r) => r.startsWith('round_delivery_missing:')), JSON.stringify(arch.reasons))
    // 处置硬门（不依赖 joint）：drop 普通 refused
    const disp = verifyDeliveriesDisposed({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(disp.ok, false)
    assert.ok(disp.reasons.some((r) => r.startsWith('delivery_round_unintegrated:')), JSON.stringify(disp.reasons) + ' LEDGER=' + JSON.stringify(JSON.parse(readFileSync(join(f.pDir, 'master-branch.json'), 'utf8')).branches[0].integrated.map((i) => [i.childId, i.deliveryRoundId, i.priorRounds?.map((p) => p.deliveryRoundId)])) + ' OWN=' + readFileSync(join(f.archivedChildDir, 'master-ownership.json'), 'utf8').slice(0, 120))
    const dr = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(dr.ok, false)
    assert.ok(String(dr.refused[0].code).startsWith('delivery_pending'), 'r2 已签发未集成 → drop 拒（pending 族）：' + dr.refused[0].code)
    assert.ok(disp.reasons.some((r) => r.startsWith('delivery_round_unintegrated:')), '处置硬门含当前轮次未集成维度')
    // 补当前条目 r2（apply 产物形态：upsert 累积 priorRounds）→ 全部放行 + 真实合入
    const mbPath = join(f.pDir, 'master-branch.json')
    const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
    const prev = mb.branches[0].integrated[0]
    mb.branches[0].integrated[0] = { childId: 'c-1', deliveryRoundId: r2.deliveryRoundId, repo: 'main', commit: prev.commit, at: 'x', priorRounds: [{ childId: prev.childId, deliveryRoundId: prev.deliveryRoundId, commit: prev.commit }] }
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    const v2 = f.verify()
    assert.equal(v2.ok, true, '补当前条目后联验有效性恢复：' + v2.reasons.join(';'))
    // 合入前处置门仍拒 delivery_pending（r2 内容尚未进 main——r6 硬门语义不变）；当前轮次维度已清
    const dispPre = verifyDeliveriesDisposed({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(dispPre.reasons.some((r) => r.startsWith('delivery_round_unintegrated:')), false, JSON.stringify(dispPre.reasons))
    m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    // 合入后处置门放行（当前轮次已集成 ∧ 已合入）
    const disp2 = verifyDeliveriesDisposed({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(disp2.ok, true, JSON.stringify(disp2.reasons))
    assert.equal(m.ok, true, JSON.stringify(m.errors))
    assert.equal(m.merged[0].status, 'merged')
    assert.equal(mainOf(f.R), m.merged[0].commit)
  } finally { f.cleanup() }
})

test('r8 当前轮次交付证据边界：bootstrapDirect/baseBindings、childRepos 不可解析、空交付、可选子包、跨仓、无账本', async () => {
  // bootstrapDirect 子包：不要求 integrated，以 baseBindings 在场为证据
  {
    const f = await fixture()
    try {
      const mr = join(f.pDir, 'master-repos.json')
      writeFileSync(mr, JSON.stringify({ schemaVersion: 1, project: P, parentId: f.parentId, bootstrapDirect: ['c-1'], childRepos: { 'c-1': ['main'] } }))
      const mbPath = join(f.pDir, 'master-branch.json')
      const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
      mb.branches[0].integrated = [] // 自举不经集成分支
      mb.branches[0].baseBindings = [{ childId: 'c-1', base: f.base, deliveryRoundId: f.round.deliveryRoundId, at: 'x' }] // r8 审查返修 P2-A：绑定须携带当前轮次
      writeFileSync(mbPath, JSON.stringify(mb, null, 2))
      let r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, true, JSON.stringify(r.reasons))
      mb.branches[0].baseBindings = []
      writeFileSync(mbPath, JSON.stringify(mb, null, 2))
      r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false)
      assert.ok(r.reasons.some((x) => x.startsWith('round_delivery_bootstrap_unbound:c-1')), JSON.stringify(r.reasons))
    } finally { f.cleanup() }
  }
  // childRepos 不可解析（删 c-1 键 / 文件非法）→ fail-closed
  {
    const f = await fixture()
    try {
      const mr = join(f.pDir, 'master-repos.json')
      writeFileSync(mr, JSON.stringify({ schemaVersion: 1, project: P, parentId: f.parentId, bootstrapDirect: [], childRepos: {} }))
      let r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false)
      assert.ok(r.reasons.includes('round_delivery_repo_unresolved:c-1'), JSON.stringify(r.reasons))
      writeFileSync(mr, '{bad')
      r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false)
      assert.ok(r.reasons.includes('round_delivery_repo_unresolved:c-1'))
      rmSync(mr)
      r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false, '文件缺失同样 fail-closed（有集成分支账本即有集成事实）')
    } finally { f.cleanup() }
  }
  // 合法空交付：integrated 当前条目 empty:true → 放行
  {
    const f = await fixture()
    try {
      const mbPath = join(f.pDir, 'master-branch.json')
      const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
      mb.branches[0].integrated[0] = { childId: 'c-1', deliveryRoundId: f.round.deliveryRoundId, repo: 'main', commit: null, at: 'x', empty: true }
      writeFileSync(mbPath, JSON.stringify(mb, null, 2))
      const r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, true, JSON.stringify(r.reasons))
    } finally { f.cleanup() }
  }
  // 可选子包 delivered 未集成 → 拒（已签发交付须有集成事实）；pending 态可选 → 跳过
  {
    const f = await fixture({ twoChildren: true })
    try {
      const mp = join(f.pDir, 'master.json')
      const master = JSON.parse(readFileSync(mp, 'utf8'))
      master.active.children.find((c) => c.id === 'c-2').required = false
      // 清单改动须同步 digest（r7 根锚）——直接以真实 digest 回写
      master.active.digest = computeManifestDigest(master.active)
      writeFileSync(mp, JSON.stringify(master, null, 2))
      // c-2 在 childRepos 有键但 integrated 无当前条目（移除 fixture 写入的 c-2 条目）→ 拒
      const mbPath2 = join(f.pDir, 'master-branch.json')
      const mb2 = JSON.parse(readFileSync(mbPath2, 'utf8'))
      mb2.branches[0].integrated = mb2.branches[0].integrated.filter((i) => i.childId !== 'c-2')
      writeFileSync(mbPath2, JSON.stringify(mb2, null, 2))
      let r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false)
      assert.ok(r.reasons.some((x) => x.startsWith('round_delivery_missing:c-2@')), JSON.stringify(r.reasons))
      // c-2 改 pending（未签发）→ 跳过
      const own2 = join(f.archivedChildDir2, 'master-ownership.json')
      const o2 = JSON.parse(readFileSync(own2, 'utf8'))
      writeFileSync(own2, JSON.stringify({ ...o2, roundState: 'pending', deliveryRoundId: null, roundSeq: 0 }))
      r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, true, JSON.stringify(r.reasons))
    } finally { f.cleanup() }
  }
  // 跨仓：childRepos=[main,other]，other 无当前条目 → 拒 other；补后放行
  {
    const f = await fixture({ withOther: true })
    try {
      const mbPath = join(f.pDir, 'master-branch.json')
      const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
      mb.branches.find((b) => b.repo === 'other').integrated = []
      writeFileSync(mbPath, JSON.stringify(mb, null, 2))
      let r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false)
      assert.ok(r.reasons.some((x) => x.endsWith(':other')), JSON.stringify(r.reasons))
      mb.branches.find((b) => b.repo === 'other').integrated = [{ childId: 'c-1', deliveryRoundId: f.round.deliveryRoundId, repo: 'other', commit: f.i2, at: 'x' }]
      writeFileSync(mbPath, JSON.stringify(mb, null, 2))
      r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, true, JSON.stringify(r.reasons))
    } finally { f.cleanup() }
  }
  // 无 master-branch.json → skipped（无集成交付事实零约束）
  {
    const f = await fixture()
    try {
      rmSync(join(f.pDir, 'master-branch.json'))
      const r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, true); assert.equal(r.skipped, 'no_integration_ledger')
    } finally { f.cleanup() }
  }
})

// ── r8 独立对抗审查返修（task-44）：3×P2 + P3 先红后绿 ──

test('r8 审查返修 P2-A：bootstrapDirect 自举证据须绑定当前轮次——baseBindings 轮次失配/缺字段 → round_delivery_bootstrap_stale 拒（合入门/归档门/drop）', async () => {
  const f = await fixture()
  try {
    const mr = join(f.pDir, 'master-repos.json')
    writeFileSync(mr, JSON.stringify({ schemaVersion: 1, project: P, parentId: f.parentId, bootstrapDirect: ['c-1'], childRepos: { 'c-1': ['main'] } }))
    const mbPath = join(f.pDir, 'master-branch.json')
    const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
    mb.branches[0].integrated = []
    // 真实绑定形态（branch create --rebind 写入）：携带 deliveryRoundId
    mb.branches[0].baseBindings = [{ childId: 'c-1', base: f.base, deliveryRoundId: f.round.deliveryRoundId, at: 'x' }]
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    let r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
    assert.equal(r.ok, true, JSON.stringify(r.reasons))
    // 子包重开 r2（自举子包不经集成分支，r2 未直合 main）→ 绑定仍是 r1 → 失配拒
    const r2 = await issueR2WithoutApply(f)
    r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
    assert.equal(r.ok, false)
    assert.ok(r.reasons.includes(`round_delivery_bootstrap_stale:c-1@main`), JSON.stringify(r.reasons)) // r9：码带 @<repo> 段（逐归属仓）
    const v = f.verify()
    assert.equal(v.ok, false); assert.ok(v.reasons.some((x) => x.startsWith('round_delivery_bootstrap_stale:')), v.reasons.join(';'))
    const { verifyJointBeforeArchive } = await import('../src/master-status.js')
    assert.equal(verifyJointBeforeArchive({ specBase: f.specBase, parentId: f.parentId, changeDir: f.pDir }).ok, false)
    const dr = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(dr.ok, false, '自举轮次未绑定当前轮次 → drop 拒')
    // 绑定缺 deliveryRoundId（历史无字段绑定）→ 同样拒（提示 rebind）
    mb.branches[0].baseBindings = [{ childId: 'c-1', base: f.base, at: 'x' }]
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
    assert.equal(r.ok, false); assert.ok(r.reasons.some((x) => x.startsWith('round_delivery_bootstrap_stale:c-1')), r.reasons.join(';')) // r9：码带 @<repo> 段（逐归属仓）
    // rebind 到当前轮次 → 放行
    mb.branches[0].baseBindings = [{ childId: 'c-1', base: f.base, deliveryRoundId: r2.deliveryRoundId, at: 'x' }]
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
    assert.equal(r.ok, true, JSON.stringify(r.reasons))
  } finally { f.cleanup() }
})

test('r8 审查返修 P2-B：CRI 对「无法确立 delivered 子包集合」fail-closed——ownership 损坏/并存/master.json 不可读 一律拒（drop 不再放行）', async () => {
  // ① ownership 损坏（r1 已合入 + r2 签发未 apply 形态下 drop 曾放行）
  {
    const f = await fixture()
    try {
      const r2 = await issueR2WithoutApply(f)
      writeFileSync(join(f.archivedChildDir, 'master-ownership.json'), '{bad')
      const r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false)
      assert.ok(r.reasons.includes('round_delivery_ownership_unreadable:c-1'), JSON.stringify(r.reasons))
      const disp = verifyDeliveriesDisposed({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
      assert.equal(disp.ok, false); assert.ok(disp.reasons.some((x) => x.startsWith('delivery_round_unintegrated:round_delivery_ownership_unreadable')), JSON.stringify(disp.reasons))
      const dr = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(dr.ok, false, 'ownership 损坏时 drop 不得放行')
      assert.equal(out(f.R, ['rev-parse', '--verify', '--quiet', `refs/heads/${f.BR}`]), f.i1, '集成分支未删')
      void r2
    } finally { f.cleanup() }
  }
  // ② 活动 + 归档 ownership 并存 → 歧义拒
  {
    const f = await fixture()
    try {
      mkdirSync(join(f.specBase, 'changes', f.childDirName), { recursive: true })
      writeFileSync(join(f.specBase, 'changes', f.childDirName, 'master-ownership.json'), JSON.stringify(f.readOwnership()))
      const r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false)
      assert.ok(r.reasons.includes('round_delivery_ownership_ambiguous:c-1'), JSON.stringify(r.reasons))
    } finally { f.cleanup() }
  }
  // ③ master.json 不可读 / 缺失 → fail-closed（drop/change-delete 判定源不再 ok）
  {
    const f = await fixture()
    try {
      await issueR2WithoutApply(f)
      const mp = join(f.pDir, 'master.json')
      const raw = readFileSync(mp, 'utf8')
      writeFileSync(mp, '{bad')
      let r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false)
      assert.ok(r.reasons.some((x) => x.startsWith('round_delivery_parent_unresolved')), JSON.stringify(r.reasons))
      const disp = verifyDeliveriesDisposed({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
      assert.equal(disp.ok, false)
      const dr = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(dr.ok, false, 'master.json 损坏时 drop 不得放行')
      rmSync(mp)
      r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false); assert.ok(r.reasons.some((x) => x.startsWith('round_delivery_parent_unresolved')))
      writeFileSync(mp, raw)
      assert.equal(verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir }).reasons.some((x) => x.startsWith('round_delivery_missing')), true, '还原后回到轮次缺失判定')
    } finally { f.cleanup() }
  }
  // ④ 复审 N1：master.json 可读但被篡改（children 移出、digest 未重算）→ 子包集合缩水曾使 drop 放行 → 复用 r7 digest 根锚拒
  {
    const f = await fixture()
    try {
      // 先合入 r1（fully_merged 态——否则 pending 分支先拒 delivery_pending，测不到 CRI 维度），再签 r2 未 apply
      const mm = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(mm.merged[0].status, 'merged')
      await issueR2WithoutApply(f)
      const mp = join(f.pDir, 'master.json')
      const master = JSON.parse(readFileSync(mp, 'utf8'))
      master.active.children = [] // 移出全部子包，digest 不重算（账本写权限级篡改）
      writeFileSync(mp, JSON.stringify(master, null, 2))
      let r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false)
      assert.ok(r.reasons.includes('round_delivery_parent_unresolved:manifest_tampered'), JSON.stringify(r.reasons))
      const disp = verifyDeliveriesDisposed({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
      assert.equal(disp.ok, false)
      const dr = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(dr.ok, false, '清单篡改时 drop 不得放行')
      assert.equal(out(f.R, ['rev-parse', '--verify', '--quiet', `refs/heads/${f.BR}`]), f.i1, '集成分支未删')
      // 复审 N3：账本损坏 → 判定源返回 fail-closed（不抛错）
      const mbPath = join(f.pDir, 'master-branch.json')
      const rawMb = readFileSync(mbPath, 'utf8')
      writeFileSync(mbPath, '{bad')
      r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false); assert.ok(r.reasons.includes('round_delivery_ledger_unreadable'), JSON.stringify(r.reasons))
      const dr2 = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(dr2.ok, false, '账本损坏时 drop 不放行')
      writeFileSync(mbPath, rawMb)
    } finally { f.cleanup() }
  }
})

test('r8 审查返修 P3：reusedContent 条目账本一致性（reusedFrom.commit===commit ∧ priorRounds 含载体）/ drop 纳入 branch_missing / 首仓即失效 partialMerge 列 skipped', async () => {
  // ① reusedContent 一致性：手写 reused 条目指向非载体 commit → 拒
  {
    const f = await fixture()
    try {
      const r2 = await issueR2WithoutApply(f)
      const mbPath = join(f.pDir, 'master-branch.json')
      const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
      const prev = mb.branches[0].integrated[0]
      // 伪造：reusedFrom.commit ≠ commit（指向 base，从未承载内容）
      mb.branches[0].integrated[0] = { childId: 'c-1', deliveryRoundId: r2.deliveryRoundId, repo: 'main', commit: f.base, at: 'x', reusedContent: true, reusedFrom: { deliveryRoundId: prev.deliveryRoundId, commit: prev.commit }, priorRounds: [{ deliveryRoundId: prev.deliveryRoundId, commit: prev.commit, at: 'y' }] }
      writeFileSync(mbPath, JSON.stringify(mb, null, 2))
      let r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false)
      assert.ok(r.reasons.includes('round_delivery_reuse_inconsistent:c-1'), JSON.stringify(r.reasons))
      // 伪造：reusedFrom.commit === commit 但 priorRounds 无对应载体条目
      mb.branches[0].integrated[0] = { childId: 'c-1', deliveryRoundId: r2.deliveryRoundId, repo: 'main', commit: prev.commit, at: 'x', reusedContent: true, reusedFrom: { deliveryRoundId: 'r9-deadbeef', commit: prev.commit }, priorRounds: [] }
      writeFileSync(mbPath, JSON.stringify(mb, null, 2))
      r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, false); assert.ok(r.reasons.includes('round_delivery_reuse_inconsistent:c-1'))
      // 合法（apply 产物形态）→ 放行
      mb.branches[0].integrated[0] = { childId: 'c-1', deliveryRoundId: r2.deliveryRoundId, repo: 'main', commit: prev.commit, at: 'x', reusedContent: true, reusedFrom: { deliveryRoundId: prev.deliveryRoundId, commit: prev.commit }, priorRounds: [{ deliveryRoundId: prev.deliveryRoundId, commit: prev.commit, at: 'y' }] }
      writeFileSync(mbPath, JSON.stringify(mb, null, 2))
      r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(r.ok, true, JSON.stringify(r.reasons))
    } finally { f.cleanup() }
  }
  // ② drop 纳入 round_delivery_branch_missing（归属仓无分支记录 → fail-closed 全拦）
  {
    const f = await fixture()
    try {
      // 先合入 r1（fully_merged 态——否则 pending 分支先拒 delivery_pending，测不到 cri 维度）
      const mm = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(mm.ok, true, JSON.stringify(mm.errors))
      const mr = join(f.pDir, 'master-repos.json')
      writeFileSync(mr, JSON.stringify({ schemaVersion: 1, project: P, parentId: f.parentId, bootstrapDirect: [], childRepos: { 'c-1': ['main', 'ghost'] } }))
      const v = f.verify()
      assert.equal(v.ok, false); assert.ok(v.reasons.some((x) => x === 'round_delivery_branch_missing:c-1@ghost'), v.reasons.join(';'))
      const dr = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(dr.ok, false, 'branch_missing 不得被 drop 过滤器静默丢弃')
      assert.equal(dr.refused[0].code, 'delivery_round_unintegrated')
    } finally { f.cleanup() }
  }
  // ③ 首仓即失效的 partialMerge 组装：merged 为空 + stopped + skippedRepos 非空 → partialMerge 列 skipped（实现 P3-1 修正；
  // 三仓链式 stopped 场景由「r7/r8 写前复核」用例覆盖，beforeWrite 钩子在 reverify 之后触发故首仓会 merged）
})

// ── r9（D-035@v1 / FR-18 ②）：交付提交有效性——integrated 当前条目脱链不得被联验盖章推进默认分支 ──
// 独立复现 .runtime/logs/r9-repro.log P0-2：assess 已判 unknown:commit_not_in_chain，但 CRI 只核条目在场、mergeToMain 对 unknown 无阻断。

/** 改写集成分支：回退到 base 后造 rogue 提交（integrated 载体 i1 脱链）+ 账本 tip 跟进。 */
function rewriteBranchDroppingCarrier(f, files = { 'not-child.txt': 'rogue\n' }) {
  git(f.R, ['update-ref', `refs/heads/${f.BR}`, f.base, f.i1])
  const rogue = commitTo(f.R, f.BR, files, 'rogue rewrite')
  const mbPath = join(f.pDir, 'master-branch.json')
  const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
  mb.branches[0].tip = rogue
  writeFileSync(mbPath, JSON.stringify(mb, null, 2))
  return rogue
}

test('r9 交付提交脱链：集成分支联验前被改写 → 签发侧拒不落盘；已落盘 joint（四元组锚新 tip）→ CRI/合入门/mergeToMain/归档门/drop 全拒；main 零推进', async () => {
  const f = await fixture()
  try {
    const rogue = rewriteBranchDroppingCarrier(f)
    const code = `round_delivery_commit_unknown:c-1@${f.round.deliveryRoundId}:main:commit_not_in_chain`
    // 签发侧预检（acceptJoint 复用 CRI）：脱链的旧载体不得被新联验盖章——拒不落盘、旧 joint 原样
    const jb = readFileSync(f.jointPath)
    const acc = await collectAndAcceptJoint({ specBase: f.specBase, cwd: f.R, parentId: f.parentId, project: P })
    assert.equal(acc.ok, false, '脱链后不得再签发联验')
    assert.ok(acc.reasons.some((r) => r.startsWith('round_delivery_commit_unknown:')), JSON.stringify(acc.reasons))
    assert.deepEqual(readFileSync(f.jointPath), jb, 'joint 零写')
    // 判定源裸调用（有 roots）
    const cri = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(cri.ok, false); assert.ok(cri.reasons.includes(code), cri.reasons.join(';'))
    assert.equal(cri.entries.find((e) => e.childId === 'c-1').disposition, 'unknown')
    // 已落盘 joint 形态（旧版本 CLI 签发 / 四元组被同步篡改）：手工把四元组 tip 锚到 rogue，模拟「联验盖在脱链分支上」
    const j = f.readJoint(); j.current.integrationTipAtJoint.main = rogue; f.writeJoint(j)
    const v = f.verify()
    assert.equal(v.ok, false); assert.ok(v.reasons.includes(code), v.reasons.join(';'))
    const before = mainOf(f.R)
    const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m.ok, false); assert.equal(m.errors[0].code, 'merge_joint_invalid')
    assert.ok(m.errors[0].reasons.some((r) => r.startsWith('round_delivery_commit_unknown:')), JSON.stringify(m.errors[0].reasons))
    assert.equal(mainOf(f.R), before, 'main 零推进（rogue 内容不进默认分支）')
    assert.equal(git(f.R, ['show', 'main:not-child.txt'], { allowFail: true }).status !== 0, true)
    assert.equal(JSON.parse(readFileSync(join(f.pDir, 'master-branch.json'), 'utf8')).branches[0].lastMerge, null, '不覆写 lastMerge')
    // 归档门 / 处置硬门 / drop 同源
    const { verifyJointBeforeArchive } = await import('../src/master-status.js')
    const arch = verifyJointBeforeArchive({ specBase: f.specBase, parentId: f.parentId, changeDir: f.pDir })
    assert.equal(arch.ok, false)
    assert.ok(arch.reasons.some((r) => r.startsWith('round_delivery_commit_unknown:') || r.startsWith('delivery_unknown:')), arch.reasons.join(';'))
    const disp = verifyDeliveriesDisposed({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(disp.ok, false)
    assert.ok(disp.reasons.some((r) => r.startsWith('delivery_unknown:') || r.startsWith('delivery_round_unintegrated:round_delivery_commit_unknown:')), disp.reasons.join(';'))
    const dr = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(dr.ok, false); assert.ok(String(dr.refused[0]?.code).startsWith('delivery_unknown'), dr.refused[0]?.code)
    const drF = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'], force: true })
    assert.equal(drF.ok, false, '--force 同拒（脱链交付证据不得丢弃）')
  } finally { f.cleanup() }
  // ④ git 分支被删（账本记录在场）→ unknown:branch_missing；无 cwd/roots 纯读调用跳过 git 核验并显式标注
  {
    const f = await fixture()
    try {
      git(f.R, ['update-ref', '-d', `refs/heads/${f.BR}`])
      const cri = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
      assert.equal(cri.ok, false)
      assert.ok(cri.reasons.includes(`round_delivery_commit_unknown:c-1@${f.round.deliveryRoundId}:main:branch_missing`), cri.reasons.join(';'))
      const bare = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
      assert.equal(bare.entries.find((e) => e.childId === 'c-1').dispositionChecked, false, '无 roots 不静默：entries 标注未核验')
    } finally { f.cleanup() }
  }
})

test('r9 交付提交有效性兼容：squash 合入后载体不在 main 历史仍 merged 放行 + already_merged；empty 条目跳过；合法 reusedContent 按载体放行', async () => {
  // ① squash 合入（merge-to-main 单父 commit-tree，i1 不进 main 历史）
  {
    const f = await fixture()
    try {
      const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(m.ok, true, JSON.stringify(m.errors)); assert.equal(m.merged[0].status, 'merged')
      assert.equal(git(f.R, ['merge-base', '--is-ancestor', f.i1, 'main'], { allowFail: true }).status !== 0, true, '载体确实不在 main 历史（squash）')
      const cri = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
      assert.equal(cri.ok, true, cri.reasons.join(';'))
      assert.equal(cri.entries.find((e) => e.childId === 'c-1').disposition, 'merged', '按 targetTip 锚判 merged（不另算祖先）')
      const v = f.verify()
      assert.equal(v.ok, true, v.reasons.join(';'))
      const m2 = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
      assert.equal(m2.ok, true, JSON.stringify(m2.errors)); assert.equal(m2.merged[0].status, 'already_merged')
    } finally { f.cleanup() }
  }
  // ② 合法空交付当前条目（commit:null）→ 无提交可核，跳过
  {
    const f = await fixture()
    try {
      const mbPath = join(f.pDir, 'master-branch.json')
      const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
      mb.branches[0].integrated[0] = { childId: 'c-1', deliveryRoundId: f.round.deliveryRoundId, repo: 'main', commit: null, at: 'x', empty: true }
      writeFileSync(mbPath, JSON.stringify(mb, null, 2))
      const cri = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
      assert.equal(cri.ok, true, cri.reasons.join(';'))
      assert.equal(cri.entries.find((e) => e.childId === 'c-1').disposition, 'empty')
    } finally { f.cleanup() }
  }
  // ③ 合法 reusedContent 条目（commit=reusedFrom.commit=载体 i1，priorRounds 含载体）→ 按载体 disposition（pending）放行
  {
    const f = await fixture()
    try {
      const mbPath = join(f.pDir, 'master-branch.json')
      const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
      const prev = mb.branches[0].integrated[0]
      mb.branches[0].integrated[0] = { childId: 'c-1', deliveryRoundId: prev.deliveryRoundId, repo: 'main', commit: prev.commit, at: 'x', reusedContent: true, reusedFrom: { deliveryRoundId: 'r0-abcdef00', commit: prev.commit }, priorRounds: [{ childId: 'c-1', deliveryRoundId: 'r0-abcdef00', commit: prev.commit }] }
      writeFileSync(mbPath, JSON.stringify(mb, null, 2))
      const cri = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
      assert.equal(cri.ok, true, cri.reasons.join(';'))
      assert.equal(cri.entries.find((e) => e.childId === 'c-1').disposition, 'pending')
    } finally { f.cleanup() }
  }
})

test('r9 unmanaged 处置：载体在链 + 额外来源不明提交 → 合入放行并登记 warnings unmanaged_commits + evidence.unmanaged（可审计，不阻断）', async () => {
  const f = await fixture()
  try {
    const rogue = commitTo(f.R, f.BR, { 'not-child.txt': 'rogue\n' }, 'rogue extra')
    const mbPath = join(f.pDir, 'master-branch.json')
    const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
    mb.branches[0].tip = rogue
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    // 重联验锚定新 tip（载体 i1 仍在链 → pending → 签发侧放行）
    const acc = await collectAndAcceptJoint({ specBase: f.specBase, cwd: f.R, parentId: f.parentId, project: P })
    assert.equal(acc.ok, true, JSON.stringify(acc.reasons))
    const cri = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(cri.ok, true, cri.reasons.join(';'))
    const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m.ok, true, JSON.stringify(m.errors)); assert.equal(m.merged[0].status, 'merged')
    assert.ok(m.warnings.some((w) => w.startsWith('unmanaged_commits:main:')), m.warnings.join(' | '))
    assert.deepEqual(m.merged[0].evidence.unmanaged, [rogue], 'evidence 登记来源不明提交')
    assert.equal(out(f.R, ['show', 'main:not-child.txt']), 'rogue', 'unmanaged 内容随合入进默认分支（放行登记，非静默）')
    assert.equal(out(f.R, ['show', 'main:mfile.txt']), 'i1')
  } finally { f.cleanup() }
})

// ── r9（D-036@v1 / FR-18 ③）：bootstrapDirect 逐归属仓核验——独立复现 r9-repro P1（绑定放 main 仓记录、子包归属 other → 汇总匹配放行）──

/** 自举形态夹具改造：bootstrapDirect 登记子包 + 清空 integrated + 逐仓写 baseBindings。 */
function toBootstrap(f, { childRepos, bindingsByRepo }) {
  const mr = join(f.pDir, 'master-repos.json')
  writeFileSync(mr, JSON.stringify({ schemaVersion: 1, project: P, parentId: f.parentId, bootstrapDirect: ['c-1'], childRepos }))
  const mbPath = join(f.pDir, 'master-branch.json')
  const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
  for (const b of mb.branches) { b.integrated = []; b.baseBindings = bindingsByRepo[b.repo] || [] }
  writeFileSync(mbPath, JSON.stringify(mb, null, 2))
  return { mr, mbPath }
}

test('r9 bootstrap 逐归属仓：绑定在非归属仓 → unbound 拒（合入门/mergeToMain 同源，归属仓零推进）；挪到归属仓放行；base 非默认分支 HEAD 祖先 → base_stale；缺映射 → repo_unresolved', async () => {
  const f = await fixture({ withOther: true })
  try {
    const round = f.round.deliveryRoundId
    // ① 错误仓：c-1 归属 other，绑定放在 main 仓分支记录
    const { mbPath } = toBootstrap(f, { childRepos: { 'c-1': ['other'] }, bindingsByRepo: { main: [{ childId: 'c-1', base: f.base, deliveryRoundId: round, at: 'x' }] } })
    let r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(r.ok, false, '绑定在非归属仓不得跨仓汇总匹配')
    assert.ok(r.reasons.includes(`round_delivery_bootstrap_unbound:c-1@other`), r.reasons.join(';'))
    const v = f.verify()
    assert.equal(v.ok, false); assert.ok(v.reasons.some((x) => x.startsWith('round_delivery_bootstrap_unbound:c-1@other')), v.reasons.join(';'))
    const before2 = mainOf(f.R2)
    const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['other'] })
    assert.equal(m.ok, false); assert.equal(m.errors[0].code, 'merge_joint_invalid')
    assert.equal(mainOf(f.R2), before2, '归属仓 other 的 main 零推进')
    // ② 绑定挪到归属仓 other（base=other 仓首提交 base2，是 other 默认分支 HEAD 祖先）→ 放行
    const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
    mb.branches.find((b) => b.repo === 'main').baseBindings = []
    mb.branches.find((b) => b.repo === 'other').baseBindings = [{ childId: 'c-1', base: f.base2, deliveryRoundId: round, at: 'x' }]
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(r.ok, true, r.reasons.join(';'))
    const e = r.entries.find((x) => x.childId === 'c-1')
    assert.equal(e.found, true); assert.equal(e.perRepo?.[0]?.baseVerified, true, '有 roots：归属仓 base 可达且为默认分支 HEAD 祖先')
    // ③ base 失效：绑定 base 指向不在 other 默认分支祖先链上的孤儿提交 → 有 roots 拒 base_stale；无 roots 不拒但标 baseVerified:false
    const orphan = git(f.R2, ['commit-tree', `${f.base2}^{tree}`, '-p', f.base2], { input: 'orphan base\n' }).stdout.trim()
    mb.branches.find((b) => b.repo === 'other').baseBindings = [{ childId: 'c-1', base: orphan, deliveryRoundId: round, at: 'x' }]
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(r.ok, false); assert.ok(r.reasons.includes(`round_delivery_bootstrap_base_stale:c-1@other`), r.reasons.join(';'))
    r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir })
    assert.equal(r.ok, true, '纯读无 roots：不拒但显式标注未核验')
    assert.equal(r.entries.find((x) => x.childId === 'c-1').perRepo?.[0]?.baseVerified, false)
    // ④ childRepos 缺映射 → repo_unresolved（自举子包归属必须可解析）
    const mr = join(f.pDir, 'master-repos.json')
    writeFileSync(mr, JSON.stringify({ schemaVersion: 1, project: P, parentId: f.parentId, bootstrapDirect: ['c-1'], childRepos: {} }))
    r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(r.ok, false); assert.ok(r.reasons.includes('round_delivery_repo_unresolved:c-1'), r.reasons.join(';'))
  } finally { f.cleanup() }
  // ⑤ 多归属仓逐仓：c-1 归属 [main, other]，绑定只在 main → other 仓 unbound 拒；两仓都绑 → 放行
  {
    const f = await fixture({ withOther: true })
    try {
      const round = f.round.deliveryRoundId
      const { mbPath } = toBootstrap(f, { childRepos: { 'c-1': ['main', 'other'] }, bindingsByRepo: { main: [{ childId: 'c-1', base: f.base, deliveryRoundId: round, at: 'x' }] } })
      let r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
      assert.equal(r.ok, false); assert.ok(r.reasons.includes(`round_delivery_bootstrap_unbound:c-1@other`), r.reasons.join(';'))
      const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
      mb.branches.find((b) => b.repo === 'other').baseBindings = [{ childId: 'c-1', base: f.base2, deliveryRoundId: round, at: 'x' }]
      writeFileSync(mbPath, JSON.stringify(mb, null, 2))
      r = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
      assert.equal(r.ok, true, r.reasons.join(';'))
      assert.equal(r.entries.find((x) => x.childId === 'c-1').perRepo.length, 2, '逐仓核验条目')
    } finally { f.cleanup() }
  }
})

// ── r9 独立对抗审查返修（task-49，两视角 A/B）：P0 squash 锚回退伪造 / P1 replayEmpty 死角 / P2 tombstone 未重映射 ──

const mbOf = (f) => JSON.parse(readFileSync(join(f.pDir, 'master-branch.json'), 'utf8'))
const writeMbOf = (f, mb) => writeFileSync(join(f.pDir, 'master-branch.json'), JSON.stringify(mb, null, 2))

test('r9 审查返修 P0：sync-main 跳过载体后人工 revert 载体（树回到合入树）不得充当 squash 锚——r2 仍 pending、撤销提交列 unmanaged、合入回执登记 + mergeHistory 留账', async () => {
  const f = await fixture()
  try {
    const m1 = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m1.ok, true, JSON.stringify(m1.errors))
    const S = mainOf(f.R)
    // r2 签发 + 载体 i2（真实 upsert 形态）+ 重联验
    const r2 = await issueR2WithoutApply(f)
    const i2 = commitTo(f.R, f.BR, { 'mfile.txt': 'i1\ni2\n', 'r2.txt': 'r2\n' }, 'I2')
    const mb = mbOf(f); const prev = mb.branches[0].integrated[0]
    mb.branches[0].integrated[0] = { childId: 'c-1', deliveryRoundId: r2.deliveryRoundId, repo: 'main', commit: i2, at: 'x', priorRounds: [{ childId: prev.childId, deliveryRoundId: prev.deliveryRoundId, commit: prev.commit }] }
    mb.branches[0].tip = i2; writeMbOf(f, mb)
    const acc0 = await collectAndAcceptJoint({ specBase: f.specBase, cwd: f.R, parentId: f.parentId, project: P })
    assert.equal(acc0.ok, true, JSON.stringify(acc0.reasons))
    // sync-main：r1 载体按 squash 锚跳过（脱出第一父链），i2 重放
    const s = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(s.ok, true, JSON.stringify(s.errors))
    // 人工在集成分支上 revert r2 载体（无 tombstone）：树回到 S 树并置顶——squashMergeAnchor 自 tip 向下取首个树相等提交
    const tip = out(f.R, ['rev-parse', f.BR])
    const X = git(f.R, ['commit-tree', `${S}^{tree}`, '-p', tip], { input: 'manual revert of r2 carrier\n' }).stdout.trim()
    git(f.R, ['update-ref', `refs/heads/${f.BR}`, X, tip])
    const mb2 = mbOf(f); mb2.branches[0].tip = X; writeMbOf(f, mb2)
    const a = assessBranchDelivery({ repoRoot: f.R, rec: mb2.branches[0], specBase: f.specBase })
    const r2Round = a.rounds.find((r) => r.deliveryRoundId === r2.deliveryRoundId)
    assert.equal(r2Round.disposition, 'pending', `撤销提交不得充当合入锚（r2 内容从未进 main）：${JSON.stringify(a.rounds)} anchor=${a.anchor}`)
    assert.ok(a.unmanaged.includes(X), `人工 revert 提交列 unmanaged：${JSON.stringify(a.unmanaged)}`)
    const cri = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(cri.ok, true, cri.reasons.join(';'))
    // 重联验锚 X → merge-to-main：合入放行（unmanaged 不阻断）但 MUST 登记回执 + mergeHistory 留账；不得 already_merged 零警告
    const acc = await collectAndAcceptJoint({ specBase: f.specBase, cwd: f.R, parentId: f.parentId, project: P })
    assert.equal(acc.ok, true, JSON.stringify(acc.reasons))
    const m2 = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m2.ok, true, JSON.stringify(m2.errors))
    assert.equal(m2.merged[0].status, 'merged', 'r2 未合入：不得 already_merged')
    assert.deepEqual(m2.merged[0].evidence.unmanaged, [X])
    assert.ok(m2.warnings.includes('unmanaged_commits:main:1'), m2.warnings.join(' | '))
    const hist = mbOf(f).branches[0].mergeHistory.at(-1)
    assert.deepEqual(hist.unmanaged, [X], 'mergeHistory[] 留账（归档后可审计）')
    assert.equal(git(f.R, ['show', 'main:r2.txt'], { allowFail: true }).status !== 0, true, 'main 确实不含 r2（人工撤销被如实合入，审计可见）')
  } finally { f.cleanup() }
})

test('r9 审查返修 P1：sync-main 空映射（replayEmpty）当前条目 → 判定源 merged(replay_empty)，联验/合入/归档/drop 不再被 commit_unknown 拦死', async () => {
  const f = await fixture()
  try {
    // main 人工含 r1 同等内容（hotfix 等价）→ sync-main 识别内容已在默认分支 → 空映射
    commitTo(f.R, 'main', { 'mfile.txt': 'i1\n' }, 'hotfix equals r1')
    const s = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(s.ok, true, JSON.stringify(s.errors))
    const mb = mbOf(f)
    assert.equal(mb.branches[0].integrated[0].replayEmpty, true, '空映射标记在场')
    const a = assessBranchDelivery({ repoRoot: f.R, rec: mb.branches[0], specBase: f.specBase })
    assert.equal(a.rounds[0].disposition, 'merged', `replayEmpty 须按已证空交付处置：${JSON.stringify(a.rounds)}`)
    assert.equal(a.rounds[0].basis, 'replay_empty')
    const cri = verifyCurrentRoundIntegrated({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(cri.ok, true, cri.reasons.join(';'))
    const acc = await collectAndAcceptJoint({ specBase: f.specBase, cwd: f.R, parentId: f.parentId, project: P })
    assert.equal(acc.ok, true, JSON.stringify(acc.reasons))
    const m = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m.ok, true, JSON.stringify(m.errors)); assert.equal(m.merged[0].status, 'already_merged')
    const { verifyJointBeforeArchive } = await import('../src/master-status.js')
    const arch = verifyJointBeforeArchive({ specBase: f.specBase, parentId: f.parentId, changeDir: f.pDir, ctx: { cwd: f.R } })
    assert.equal(arch.ok, true, arch.reasons.join(';'))
    const disp = verifyDeliveriesDisposed({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(disp.ok, true, disp.reasons.join(';'))
    const dr = await dropBranch({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(dr.ok, true, JSON.stringify(dr.refused)); assert.equal(dr.dropped[0].cleanupOnly, true)
  } finally { f.cleanup() }
})

test('r9 审查返修 P2：合法 revert-child 后 sync-main 重放 → tombstone to/from 随 mapping 重映射，反向提交与载体不再误列 unmanaged', async () => {
  const f = await fixture()
  try {
    // revertChild 只读活动目录 ownership：搬回活动目录走真实命令
    mkdirSync(join(f.specBase, 'changes'), { recursive: true }); renameSync(f.archivedChildDir, join(f.specBase, 'changes', f.childDirName))
    const { revertChild } = await import('../src/master-lifecycle-ops.js')
    const rv = await revertChild({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, childId: 'c-1', repoKey: 'main' })
    assert.equal(rv.ok, true, rv.error)
    const a0 = assessBranchDelivery({ repoRoot: f.R, rec: mbOf(f).branches[0], specBase: f.specBase })
    assert.equal(a0.unmanaged.length, 0, 'revert 后基线：tombstone 排除生效')
    // main 公共提交 → sync-main 重放（载体与反向提交均得新 SHA）
    writeFileSync(join(f.R, 'pub.txt'), 'd\n'); git(f.R, ['add', 'pub.txt']); git(f.R, ['commit', '-qm', 'D on main'])
    const s = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(s.ok, true, JSON.stringify(s.errors))
    const a = assessBranchDelivery({ repoRoot: f.R, rec: mbOf(f).branches[0], specBase: f.specBase })
    assert.equal(a.unmanaged.length, 0, `合法 tombstone 不得误列来源不明：${JSON.stringify(a.unmanaged)} mapping=${JSON.stringify(s.branches[0].mapping)}`)
    // 归档门仍按 r8 语义拒 round_delivery_missing（revert 后子包仍 delivered 而当前条目已入 tombstone——须重新 apply/invalidate），
    // 但不得再因 unmanaged 拒（合法回退 ≠ 来源不明）
    const disp = verifyDeliveriesDisposed({ specBase: f.specBase, parentId: f.parentId, parentDir: f.pDir, cwd: f.R })
    assert.equal(disp.reasons.some((r) => r.includes('unmanaged')), false, disp.reasons.join(';'))
    assert.ok(disp.reasons.some((r) => r.startsWith('delivery_round_unintegrated:round_delivery_missing:')), disp.reasons.join(';'))
  } finally { f.cleanup() }
})

test('r9 复审 P3：targetTip 在链时 sync-main 锚取 targetTip（与 assess 同源）——压在锚上的等树提交不得被当 squash_merged 跳过（审计痕保留）', async () => {
  const f = await fixture()
  try {
    const m1 = await mergeToMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(m1.ok, true, JSON.stringify(m1.errors))
    const S = mainOf(f.R)
    // 人工等树提交 X 压在真实 targetTip(i1) 之上，再加新提交 Y
    const X = git(f.R, ['commit-tree', `${S}^{tree}`, '-p', f.i1], { input: 'equal-tree commit above targetTip\n' }).stdout.trim()
    git(f.R, ['update-ref', `refs/heads/${f.BR}`, X, f.i1])
    const Y = commitTo(f.R, f.BR, { 'y.txt': 'y\n' }, 'Y after X')
    const mb = mbOf(f); mb.branches[0].tip = Y; writeMbOf(f, mb)
    const a0 = assessBranchDelivery({ repoRoot: f.R, rec: mb.branches[0], specBase: f.specBase })
    assert.equal(a0.anchor, f.i1, 'assess 锚 = targetTip（在链）')
    assert.ok(a0.unmanaged.includes(X), 'X 列 unmanaged（sync 前）')
    // main 公共提交 → sync-main：锚须为 i1（跳过 ≤i1），X 与 Y 正常重放——X 不得被当 squash_merged 跳过而从链上消失
    commitTo(f.R, 'main', { 'pub.txt': 'p\n' }, 'pub on main')
    const s = await syncMain({ cwd: f.R, specBase: f.specBase, parentId: f.parentId, repoKeys: ['main'] })
    assert.equal(s.ok, true, JSON.stringify(s.errors))
    const info = s.branches[0]
    assert.deepEqual(info.skipped.map((x) => x.commit), [f.i1], '仅真实锚 i1 按 squash_merged 跳过：' + JSON.stringify(info.skipped))
    assert.equal(info.replayed.length, 2, 'X 与 Y 均重放（X 不消失）')
    const a = assessBranchDelivery({ repoRoot: f.R, rec: mbOf(f).branches[0], specBase: f.specBase })
    assert.equal(a.unmanaged.length, 1, `重放后的 X' 仍列 unmanaged（审计痕保留）：${JSON.stringify(a.unmanaged)}`)
    assert.equal(out(f.R, ['show', `${f.BR}:y.txt`]), 'y')
  } finally { f.cleanup() }
})
