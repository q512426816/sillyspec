/**
 * 2027-01-02-crossrepo-merge-integrated-gate：verifyCurrentRoundIntegrated（CRI）跨仓直达交付子包放行测试。
 * 覆盖：
 *  - FR-01 正例：跨仓子包（childRepos → ['sillyspec']，无 integrated[] 当前条目）轻量归档 / 完整 execute+QA 证据齐备 → 放行
 *    （entries 记 crossRepo:true / lane / evidence；cwd 直调与纯读（local.yaml repos 注册表回落）双路径均可核）；
 *  - FR-02 非跨仓（归属 main）缺 integrated 当前条目仍报 round_delivery_missing（拦截不削弱）；integrated 命中优先走既有逐条核验；
 *    ['main','other'] 多仓子包 other 缺条目仍拒且不误报 crossrepo_evidence_missing；
 *  - FR-03 跨仓子仓 specBase 不可用（仓未注册 / 无 .sillyspec）→ 落回 round_delivery_missing；
 *    子仓交付证据不完整（dir_missing / not_archived / close_patch_missing / substeps_incomplete / manifest_mismatch /
 *    execute_incomplete / qa_missing / qa_not_pass）→ round_delivery_crossrepo_evidence_missing:<child>@<round>:<repo>:<basis>。
 * 夹具：真实隔离双 git 仓（父仓 + 子仓），父包 master.json digest 经 delivery-canonical 真实计算。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { computeManifestDigest } from '../src/delivery-canonical.js'
import { verifyCurrentRoundIntegrated } from '../src/master-branch-ops.js'
import { runtimeStatePath } from '../src/runtime-paths.js'
import { seedChildStageCompleted } from './_master-test-helpers.mjs'

const PROJECT = 'root:test-crossrepo-cri'
const PARENT = '2026-12-10-crossrepo-cri-parent'
const ROUND = 'r1-abcdef12'
const CORE_SUBSTEPS = ['artifacts', 'contract', 'acceptance', 'ledger', 'patch', 'review', 'probes', 'distill', 'archive', 'events']
const MANIFEST_SUBSTEPS = ['artifacts', 'contract', 'ledger', 'acceptance', 'patch', 'risk-recheck', 'review', 'probes', 'distill', 'archive', 'events']

function gitExec(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function initRepo(prefix) {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitExec(cwd, ['init', '-q', '-b', 'main'])
  gitExec(cwd, ['config', 'user.email', 't@example.com'])
  gitExec(cwd, ['config', 'user.name', 't'])
  gitExec(cwd, ['config', 'commit.gpgsign', 'false'])
  gitExec(cwd, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(cwd, 'README.md'), 'init\n')
  gitExec(cwd, ['add', '.'])
  gitExec(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'project: test-crossrepo-cri\n')
  return { cwd, specBase }
}

function cleanup(...repos) {
  for (const r of repos) { try { rmSync(r.cwd, { recursive: true, force: true }) } catch { /* Windows 句柄占用时留痕 */ } }
}

/** 父包夹具：master.json（真实 digest）+ master-repos.json + master-branch.json（各归属仓 integrated 可注入）+ 各子包父侧 ownership（delivered+当前轮次）。 */
function makeParent(children, { childRepos, reposYaml = null, integratedByRepo = {} } = {}) {
  const parent = initRepo('cri-parent-')
  if (reposYaml) writeFileSync(join(parent.specBase, 'local.yaml'), `project: test-crossrepo-cri\nrepos:\n${reposYaml}`)
  const pDir = join(parent.specBase, 'changes', PARENT)
  mkdirSync(pDir, { recursive: true })
  const manifest = {
    project: PROJECT, parentId: PARENT, revision: 1,
    items: children.map((c) => ({ id: `i-${c.id}`, sourceRef: `sr-${c.id}`, acceptance: '验收', disposition: 'split-child', targetChildId: c.id })),
    children: children.map((c) => ({ id: c.id, dir: c.dir, required: true, responsibility: '责任', acceptanceRefs: [`i-${c.id}`] })),
    dependencies: [], contracts: [],
  }
  const active = { ...manifest, digest: computeManifestDigest(manifest) }
  writeFileSync(join(pDir, 'master.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId: PARENT, revision: 1, maxSeenRevision: 1,
    active, pending: null, intent: null, history: [],
  }, null, 2))
  writeFileSync(join(pDir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect: [], childRepos }, null, 2))
  const repoKeys = [...new Set([...Object.values(childRepos).flat(), 'main'])]
  const branches = repoKeys.map((repo) => ({
    repo, name: `sillyspec/master/${PARENT}`, base: 'b'.repeat(40), tip: 'c'.repeat(40), createdAt: 'x',
    ownershipConfigKey: 'branch.x', baseBindings: [], baseHistory: [], baseOrphaned: false,
    integrated: Array.isArray(integratedByRepo[repo]) ? integratedByRepo[repo] : [], lastMerge: null,
  }))
  writeFileSync(join(pDir, 'master-branch.json'), JSON.stringify({ schemaVersion: 1, parent: PARENT, branches, lastJoint: null }, null, 2))
  for (const c of children) {
    const d = join(parent.specBase, 'changes', c.dir)
    mkdirSync(d, { recursive: true })
    writeFileSync(join(d, 'master-ownership.json'), JSON.stringify({
      schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: c.id, publishedRevision: 1,
      roundSeq: 1, deliveryRoundId: ROUND, roundState: 'delivered', deliveredAt: '2027-01-02T00:00:00.000Z', invalidatedAt: null,
    }, null, 2))
  }
  return { ...parent, pDir }
}

function flowStateYaml({ allDone = true, withRisk = false, riskStatus = 'done' } = {}) {
  const rows = CORE_SUBSTEPS.map((k) => `  ${k}: ${allDone ? 'done' : (k === 'review' ? 'failed' : 'done')}`)
  if (withRisk) rows.push('  risk-recheck: done')
  return `tier: thin\nsubsteps:\n${rows.join('\n')}\n` + (withRisk ? `risk_recheck:\n  status: ${riskStatus}\n` : '')
}

/** 锚 manifest（语义字段与 flow-state 对齐）——用于归档锚一致性正/负例。 */
function anchorManifest({ substepsAllDone = true, riskStatus = 'done', escalated = false } = {}) {
  const substeps = Object.fromEntries(MANIFEST_SUBSTEPS.map((k) => [k, substepsAllDone ? 'done' : (k === 'review' ? 'failed' : 'done')]))
  return { schemaVersion: 1, substeps, risk_recheck_status: riskStatus, ...(escalated ? { escalated_from_micro: true } : {}) }
}

/** 跨仓轻量归档证据（子仓 changes/archive/<dir>）。 */
function writeArchivedLightweightChild(childRepo, child, { flowState = flowStateYaml(), closeReceipt = true, changePatch = true, manifest = null } = {}) {
  const dir = join(childRepo.specBase, 'changes', 'archive', child.dir)
  mkdirSync(dir, { recursive: true })
  if (flowState !== null) writeFileSync(join(dir, 'flow-state.yaml'), flowState)
  if (closeReceipt) writeFileSync(join(dir, 'close-receipt.md'), '# close receipt\nPASS\n')
  if (changePatch) writeFileSync(join(dir, 'change-patch.json'), JSON.stringify({ files: [] }, null, 2))
  if (manifest !== null) writeFileSync(join(dir, 'archive-manifest.json'), JSON.stringify(manifest, null, 2))
  return dir
}

/** 跨仓完整(active)子包目录（execute 路径：无 flow-state，进度库 + QA 登记为准）。 */
function writeActiveFullChild(childRepo, child) {
  const dir = join(childRepo.specBase, 'changes', child.dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'design.md'), '# design\n')
  return dir
}

/** 子仓 execute QA 当前有效登记（marker ↔ run 目录 ↔ review.json 三件自洽，与 writeParentQaReview 同构）。 */
function writeChildQaReview(specBase, childDir, { pass = true, runId = 'review-2027-01-02-010101' } = {}) {
  const rDir = join(specBase, '.runtime', 'stage-reviews', `execute-${runId}`)
  mkdirSync(rDir, { recursive: true })
  const review = {
    schemaVersion: 1, reviewType: 'acceptance',
    specVerdict: pass ? 'pass' : 'fail', qualityVerdict: pass ? 'pass' : 'fail',
    reviewedFiles: [`changes/${childDir}/design.md`], docHash: '0'.repeat(64), reviewerNotes: 'fixture',
  }
  writeFileSync(join(rDir, 'review.json'), JSON.stringify(review, null, 2) + '\n')
  mkdirSync(join(specBase, '.runtime', 'state'), { recursive: true })
  writeFileSync(runtimeStatePath(join(specBase, '.runtime'), `current-stage-review-run-id-execute-${childDir}`), runId + '\n')
}

function reposYamlFor(childRepo) {
  return `  sillyspec: ${childRepo.cwd.replace(/\\/g, '/')}\n`
}

const cri = (parent, extra = {}) => verifyCurrentRoundIntegrated({ specBase: parent.specBase, parentId: PARENT, cwd: parent.cwd, ...extra })
const okEntry = (r, childId) => r.entries.find((e) => e.childId === childId)

test('FR-01 跨仓轻量归档子包（childRepos=sillyspec、无 integrated 当前条目）→ 放行（entries 记 crossRepo/lane/evidence；cwd 与纯读双路径）', () => {
  const childRepo = initRepo('cri-child-')
  const child = { id: 'T0', dir: '2027-01-02-t0-archived' }
  const parent = makeParent([child], { childRepos: { T0: ['sillyspec'] }, reposYaml: reposYamlFor(childRepo) })
  try {
    writeArchivedLightweightChild(childRepo, child)
    // cwd 直调（repoRootsForOpsSync 从 local.yaml 解析 sillyspec）
    let r = cri(parent)
    assert.equal(r.ok, true, JSON.stringify(r.reasons))
    let e = okEntry(r, 'T0')
    assert.equal(e.found, true)
    assert.equal(e.crossRepo, true, 'entries 记 crossRepo:true')
    assert.equal(e.lane, 'lightweight')
    assert.equal(e.evidence.archivedExists, true)
    assert.equal(e.evidence.substepsDone, true)
    assert.equal(e.evidence.closePatchOk, true)
    assert.equal(e.evidence.manifestOk, true)
    // 纯读（无 cwd 无 repoRoots）：回落 specBase/local.yaml repos 注册表同源解析
    r = verifyCurrentRoundIntegrated({ specBase: parent.specBase, parentId: PARENT })
    assert.equal(r.ok, true, JSON.stringify(r.reasons))
    assert.equal(okEntry(r, 'T0').crossRepo, true)
    // 归档锚语义一致（escalated_from_micro 且 risk_recheck done）同样放行
    rmSync(join(childRepo.specBase, 'changes', 'archive', child.dir, 'flow-state.yaml'))
    rmSync(join(childRepo.specBase, 'changes', 'archive', child.dir, 'archive-manifest.json'), { force: true })
    writeArchivedLightweightChild(childRepo, child, { flowState: flowStateYaml({ withRisk: true, riskStatus: 'done' }), manifest: anchorManifest({ riskStatus: 'done', escalated: true }) })
    r = cri(parent)
    assert.equal(r.ok, true, JSON.stringify(r.reasons))
  } finally { cleanup(parent, childRepo) }
})

test('FR-01 跨仓完整(execute+QA)子包（active 目录、无 integrated 当前条目）→ 放行（lane=full）', async () => {
  const childRepo = initRepo('cri-child-')
  const child = { id: 'T1', dir: '2027-01-02-t1-full' }
  const parent = makeParent([child], { childRepos: { T1: ['sillyspec'] }, reposYaml: reposYamlFor(childRepo) })
  try {
    writeActiveFullChild(childRepo, child)
    await seedChildStageCompleted(childRepo.specBase, child.dir, 'execute', 'completed')
    writeChildQaReview(childRepo.specBase, child.dir, { pass: true })
    const r = cri(parent)
    assert.equal(r.ok, true, JSON.stringify(r.reasons))
    const e = okEntry(r, 'T1')
    assert.equal(e.crossRepo, true)
    assert.equal(e.lane, 'full')
    assert.equal(e.evidence.executeCompleted, true)
    assert.equal(e.evidence.qaPass, true)
  } finally { cleanup(parent, childRepo) }
})

test('FR-02 非跨仓（childRepos 仅 main）缺 integrated 当前条目仍报 round_delivery_missing（拦截不削弱）', () => {
  const child = { id: 'C', dir: '2027-01-02-c-local' }
  const parent = makeParent([child], { childRepos: { C: ['main'] } })
  try {
    let r = cri(parent)
    assert.equal(r.ok, false)
    assert.deepEqual(r.reasons, [`round_delivery_missing:C@${ROUND}:main`])
    const e = okEntry(r, 'C')
    assert.equal(e.found, false)
    assert.equal(e.crossRepo, undefined, '非跨仓不得进入跨仓分支')
  } finally { cleanup(parent) }
  // integrated 当前条目在场（empty:true）→ 既有逐条核验放行
  const parent2 = makeParent([child], { childRepos: { C: ['main'] }, integratedByRepo: { main: [{ childId: 'C', deliveryRoundId: ROUND, repo: 'main', commit: null, at: 'x', empty: true }] } })
  try {
    const r = cri(parent2)
    assert.equal(r.ok, true, JSON.stringify(r.reasons))
    const e = okEntry(r, 'C')
    assert.equal(e.found, true)
    assert.equal(e.crossRepo, undefined)
    assert.equal(e.disposition, 'empty')
  } finally { cleanup(parent2) }
})

test('FR-02 跨仓子包 integrated 当前条目在场 → 命中优先走既有逐条核验（不进入跨仓证据分支）', () => {
  const child = { id: 'T0', dir: '2027-01-02-t0-hit' }
  const parent = makeParent([child], { childRepos: { T0: ['sillyspec'] }, integratedByRepo: { sillyspec: [{ childId: 'T0', deliveryRoundId: ROUND, repo: 'sillyspec', commit: null, at: 'x', empty: true }] } })
  try {
    const r = cri(parent)
    assert.equal(r.ok, true, JSON.stringify(r.reasons))
    const e = okEntry(r, 'T0')
    assert.equal(e.found, true)
    assert.equal(e.crossRepo, undefined, 'integrated 命中时不进入跨仓分支')
    assert.equal(e.disposition, 'empty')
  } finally { cleanup(parent) }
})

test('FR-02 [main,other] 多仓子包 other 缺 integrated 条目 → 仍拒 round_delivery_missing（不误报 crossrepo_evidence_missing）', () => {
  const childRepo = initRepo('cri-child-other-')
  rmSync(childRepo.specBase, { recursive: true, force: true }) // other 仓无 .sillyspec（子仓 specBase 不可用）
  const child = { id: 'C', dir: '2027-01-02-c-multi' }
  const parent = makeParent([child], { childRepos: { C: ['main', 'other'] }, reposYaml: `  other: ${childRepo.cwd.replace(/\\/g, '/')}\n` })
  try {
    const r = cri(parent)
    assert.equal(r.ok, false)
    assert.ok(r.reasons.includes(`round_delivery_missing:C@${ROUND}:main`), JSON.stringify(r.reasons))
    assert.ok(r.reasons.includes(`round_delivery_missing:C@${ROUND}:other`), JSON.stringify(r.reasons))
    assert.equal(r.reasons.some((x) => x.startsWith('round_delivery_crossrepo_evidence_missing:')), false, 'other 仓无 .sillyspec → 落回 round_delivery_missing，不得报 crossrepo_evidence_missing')
  } finally { cleanup(parent, childRepo) }
})

test('FR-03 跨仓子仓 specBase 不可用（无 .sillyspec / 仓未注册）→ 落回 round_delivery_missing（fail-closed 原语义）', () => {
  const child = { id: 'T0', dir: '2027-01-02-t0-nospec' }
  // ① 仓已注册但无 .sillyspec
  const childRepo = initRepo('cri-child-nospec-')
  rmSync(childRepo.specBase, { recursive: true, force: true })
  const parent = makeParent([child], { childRepos: { T0: ['sillyspec'] }, reposYaml: reposYamlFor(childRepo) })
  try {
    const r = cri(parent)
    assert.equal(r.ok, false)
    assert.ok(r.reasons.includes(`round_delivery_missing:T0@${ROUND}:sillyspec`), JSON.stringify(r.reasons))
    assert.equal(r.reasons.some((x) => x.includes('crossrepo_evidence_missing')), false)
  } finally { cleanup(parent, childRepo) }
  // ② 仓未注册（local.yaml 无 repos 项）
  const parent2 = makeParent([child], { childRepos: { T0: ['sillyspec'] } })
  try {
    const r = cri(parent2)
    assert.equal(r.ok, false)
    assert.ok(r.reasons.includes(`round_delivery_missing:T0@${ROUND}:sillyspec`), JSON.stringify(r.reasons))
    assert.equal(r.reasons.some((x) => x.includes('crossrepo_evidence_missing')), false)
  } finally { cleanup(parent2) }
})

test('FR-03 跨仓交付证据不完整 → round_delivery_crossrepo_evidence_missing:<child>@<round>:<repo>:<basis>（逐 basis fail-closed）', async () => {
  const child = { id: 'T0', dir: '2027-01-02-t0-evidence' }
  const expectBasis = async (setup, basis) => {
    const childRepo = initRepo('cri-child-ev-')
    const parent = makeParent([child], { childRepos: { T0: ['sillyspec'] }, reposYaml: reposYamlFor(childRepo) })
    try {
      await setup(childRepo, parent)
      const r = cri(parent)
      assert.equal(r.ok, false, `basis=${basis} 不得放行`)
      const want = `round_delivery_crossrepo_evidence_missing:T0@${ROUND}:sillyspec:${basis}`
      assert.ok(r.reasons.includes(want), `期望 ${want}，实际 ${JSON.stringify(r.reasons)}`)
      const e = okEntry(r, 'T0')
      assert.equal(e.found, false)
      assert.equal(e.crossRepo, true)
      assert.equal(e.basis, basis)
      return r
    } finally { cleanup(parent, childRepo) }
  }
  // dir_missing：子仓 specBase 可用但变更目录缺失
  await expectBasis(async () => {}, 'dir_missing')
  // not_archived：flow 子步已全 done 但仍在活动目录（未归档不计交付）
  await expectBasis(async (childRepo) => {
    const dir = join(childRepo.specBase, 'changes', child.dir)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'flow-state.yaml'), flowStateYaml())
  }, 'not_archived')
  // close_patch_missing：归档缺 close-receipt.md
  await expectBasis(async (childRepo) => {
    writeArchivedLightweightChild(childRepo, child, { closeReceipt: false })
  }, 'close_patch_missing')
  // substeps_incomplete：flow-state 子步未全 done
  await expectBasis(async (childRepo) => {
    writeArchivedLightweightChild(childRepo, child, { flowState: flowStateYaml({ allDone: false }) })
  }, 'substeps_incomplete')
  // manifest_mismatch：归档后被改动（risk_recheck 语义与签发锚不一致）
  await expectBasis(async (childRepo) => {
    writeArchivedLightweightChild(childRepo, child, { flowState: flowStateYaml({ withRisk: true, riskStatus: 'done' }), manifest: anchorManifest({ riskStatus: 'pending' }) })
  }, 'manifest_mismatch')
  // execute_incomplete：完整(active)子包进度库仅 plan 完成、execute 未完成
  await expectBasis(async (childRepo) => {
    writeActiveFullChild(childRepo, child)
    await seedChildStageCompleted(childRepo.specBase, child.dir, 'plan', 'completed')
  }, 'execute_incomplete')
  // qa_missing：execute 已完成但无 QA review
  await expectBasis(async (childRepo) => {
    writeActiveFullChild(childRepo, child)
    await seedChildStageCompleted(childRepo.specBase, child.dir, 'execute', 'completed')
  }, 'qa_missing')
  // qa_not_pass：execute 已完成但 QA 未 pass
  await expectBasis(async (childRepo) => {
    writeActiveFullChild(childRepo, child)
    await seedChildStageCompleted(childRepo.specBase, child.dir, 'execute', 'completed')
    writeChildQaReview(childRepo.specBase, child.dir, { pass: false })
  }, 'qa_not_pass')
})
