/**
 * r10 外部复现独立验证（2026-12-20-master-content-reuse-and-binding-evidence，D-001 / D-004 / D-008）。
 *
 * 外部独立复核日志 `.sillyspec/.runtime/logs/codex-merged-formB.log` / `codex-merged-base.log`（2026-12-20 22:52，
 * 跑在 main=6b41aecc 热修版）复现两缺陷：P0 形态 B 同内容复用在「兄弟承载内容 → revert/cancel 兄弟」后让另一子包
 * 新轮次交付静默丢失而联验/合入/归档全放行；P1 CRI bootstrapDirect 分支不消费 binding.evidence.commit。
 * 本文件把外部 4 场景 + 派生矩阵写成真实 git 仓 + 真实 CLI 子进程的黑盒 E2E，在 r9 分支已提交代码
 * （8b9a2d7b：D-040@v1 / D-041@v1）上断言 main 的放行反转为拒 / 真实落地。
 *
 * 夹具口径（D-008）：绑定 baseBindings 一律由真实写者（branch create [--rebind]）产出、禁止手造；ownership /
 * master.json / master-repos.json（bootstrapDirect 为输入声明面）/ apply-manifest（bootstrap 直合 main 形态，
 * files sha256 真算）/ 联验记录采用与 CLI 产物同构的夹具（仓内 r7~r10 master E2E 既有惯例）。篡改仅动单字段。
 * 用例名含外部场景标识（P0-1 shared / P0-2 revert-b-cancel / P1-1 branchBaseWithoutEvidence /
 * P1-2 branchBaseBogusEvidence），便于 grep 对照外部日志；双向证明日志见 task-04（r10x-baseline.log / r10x-main-red.log）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { runtimeStatePath } from '../src/runtime-paths.js'
import { jointReportMd } from './_master-test-helpers.mjs'
import { computeManifestDigest } from '../src/delivery-canonical.js'
import { verifyCurrentRoundIntegrated } from '../src/master-branch-ops.js'
import { verifyJointBeforeArchive } from '../src/master-status.js'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const PROJECT = 'root:r10x'
const ROUND = 'r1-abcdef11'

function gitExec(cwd, args) { return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).stdout.trim() }
function gitStrict(cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r.stdout.trim()
}
const sha256Buf = (b) => createHash('sha256').update(b).digest('hex')
const sha256File = (p) => sha256Buf(readFileSync(p))

function initRepo(prefix) {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitStrict(cwd, ['init', '-q', '-b', 'main'])
  for (const [k, v] of [['user.email', 'r10x@example.com'], ['user.name', 'r10x'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) gitStrict(cwd, ['config', k, v])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(cwd, 'README.md'), 'init\n')
  gitStrict(cwd, ['add', '.']); gitStrict(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'project: r10x\n')
  return { cwd, specBase, defaultBranch: 'main' }
}
const cleanup = (repo) => { try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* Windows 句柄占用 */ } }

function runCli(repo, args) {
  const r = spawnSync(process.execPath, [CLI, '--dir', repo.cwd, ...args], {
    cwd: repo.cwd, encoding: 'utf8', timeout: 180000,
    env: { ...process.env, SILLYSPEC_SESSION_ID: 'r10x-external-repro', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
  })
  let json = null
  try { json = JSON.parse(r.stdout || '') } catch { /* 非 JSON 输出保留原文观察 */ }
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', json }
}

function writeQaRegistration(specBase, changeName, runId) {
  const rDir = join(specBase, '.runtime', 'stage-reviews', `execute-${runId}`)
  mkdirSync(rDir, { recursive: true }); mkdirSync(join(specBase, '.runtime', 'state'), { recursive: true })
  const review = { schemaVersion: 1, reviewType: 'acceptance', specVerdict: 'pass', qualityVerdict: 'pass', reviewedFiles: [`changes/${changeName}/design.md`], docHash: '0'.repeat(64), reviewerNotes: 'r10x-e2e-fixture' }
  writeFileSync(join(rDir, 'review.json'), JSON.stringify(review, null, 2) + '\n')
  writeFileSync(runtimeStatePath(join(specBase, '.runtime'), `current-stage-review-run-id-execute-${changeName}`), runId + '\n')
  return { relPath: `.runtime/stage-reviews/execute-${runId}/review.json`, abs: join(rDir, 'review.json') }
}
const refOf = (specBase, abs) => ({ path: relative(specBase, abs).replace(/\\/g, '/'), sha256: sha256File(abs) })

/** QA 登记 runId 须为 marker 格式 `review-YYYY-MM-DD-HHMMSS`（合入门 parent_qa_registration_invalid:marker_format 校验）。 */
const QA_IDS = { '2026-12-20-r10x-parent-a': { parent: 'review-2026-12-20-000001' }, '2026-12-20-r10x-parent-b': { parent: 'review-2026-12-20-000002' } }
const qaIdOf = (parent, child) => `review-2026-12-20-0000${(QA_IDS[parent]?.parent || '').slice(-1)}${child.id.charCodeAt(0) % 10}`

/** 父包（MASTER 清单 + 审批 + 归属登记）——与 CLI 建包产物同构；bootstrapDirect 为输入声明面（生产由 start-child 前登记）。 */
function writeParent(repo, parent, children, { bootstrapDirect = [] } = {}) {
  const dir = join(repo.specBase, 'changes', parent)
  mkdirSync(join(dir, 'approvals'), { recursive: true })
  const master = {
    schemaVersion: 1, project: PROJECT, parentId: parent, revision: 1, maxSeenRevision: 1,
    active: {
      project: PROJECT, parentId: parent, revision: 1, digest: 'a'.repeat(64), approvalRef: 'approvals/r1.json',
      items: children.map((c) => ({ id: `i-${c.id}`, sourceRef: `sr-${c.id}`, acceptance: '验收', disposition: 'split-child', targetChildId: c.id })),
      children: children.map((c) => ({ id: c.id, dir: c.dir, required: c.required !== false, responsibility: '责任', acceptanceRefs: [`i-${c.id}`] })),
      dependencies: [], contracts: [],
    },
    pending: null, intent: null, history: [],
  }
  master.active.digest = computeManifestDigest(master.active)
  writeFileSync(join(dir, 'master.json'), JSON.stringify(master, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId: parent, revision: 1, digest: master.active.digest, questionId: 'q1', answerRef: 'a1' }, null, 2))
  writeFileSync(join(dir, 'evidence.md'), 'evidence\n')
  writeFileSync(join(dir, 'design.md'), '# 设计文档（Design）— r10x 父包\n')
  const childRepos = {}; for (const c of children) childRepos[c.id] = ['main']
  writeFileSync(join(dir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: parent, bootstrapDirect, childRepos }, null, 2))
  writeQaRegistration(repo.specBase, parent, QA_IDS[parent]?.parent || 'review-2026-12-20-000001')
  return dir
}

/** 子包归属（delivered + 轮次）+ 完整流程交付形态（四件证据 + 进度库三阶段 completed + QA 登记）——与 CLI 产物同构。 */
async function writeChild(repo, parent, child, { round = ROUND } = {}) {
  const dir = join(repo.specBase, 'changes', child.dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'master-ownership.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId: parent, childId: child.id, publishedRevision: 1,
    roundSeq: Number(/^r(\d+)-/.exec(round)?.[1] ?? 1), deliveryRoundId: round,
    roundState: 'delivered', deliveredAt: '2026-12-20T00:00:00.000Z', invalidatedAt: null,
  }, null, 2))
  for (const f of ['plan.md', 'design.md', 'requirements.md', 'tasks.md']) { const p = join(dir, f); if (!existsSync(p)) writeFileSync(p, `# ${f}（${child.id}）\n`) }
  const { initChange, seedStage } = await import('./_complete-step-harness.mjs')
  const pm = await initChange(repo.cwd, repo.specBase, child.dir)
  for (const st of ['brainstorm', 'plan', 'execute']) await seedStage(pm, repo.cwd, child.dir, st, [{ name: 's1', status: 'completed' }], 'completed')
  writeQaRegistration(repo.specBase, child.dir, qaIdOf(parent, child))
  return dir
}

/** 子包 worktree（clean baseline 形态 meta）；edit=null 时不自动提交，由用例写交付内容后自行 commit。 */
function makeChildWorktree(repo, child, base, { edit = null } = {}) {
  const wtPath = join(repo.specBase, '.runtime', 'worktrees', child.dir)
  mkdirSync(join(repo.specBase, '.runtime', 'worktrees'), { recursive: true })
  gitStrict(repo.cwd, ['worktree', 'add', '-q', '-b', `sillyspec/${child.dir}`, wtPath, base])
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    changeName: child.dir, branch: `sillyspec/${child.dir}`, worktreePath: wtPath,
    baseBranch: repo.defaultBranch, baseHash: base, actualBaseHash: base, baselineCommit: null, baselineHash: null, baselineFiles: [],
    mode: 'worktree', createdAt: new Date().toISOString(),
  }))
  if (edit !== null) {
    writeFileSync(join(wtPath, 'deliver.txt'), edit)
    gitStrict(wtPath, ['add', 'deliver.txt']); gitStrict(wtPath, ['commit', '-qm', `deliver by ${child.id}`])
  }
  return wtPath
}
const commitIn = (wtPath, msg) => { gitStrict(wtPath, ['add', '-A']); gitStrict(wtPath, ['commit', '-qm', msg]) }

/** 联验记录——与 acceptJoint 产物同构（证据 sha 真算、git 四元组锚）。 */
function jointJson(repo, parent, children, { mainHead, tip, round }) {
  const pDir = join(repo.specBase, 'changes', parent)
  const qa = writeQaRegistration(repo.specBase, parent, QA_IDS[parent]?.parent || 'review-2026-12-20-000001')
  const reportPath = join(pDir, 'joint-acceptance-report.md')
  const DIG = JSON.parse(readFileSync(join(pDir, 'master.json'), 'utf8')).active.digest
  writeFileSync(reportPath, jointReportMd(parent, 1, DIG, children.map((c) => ({ childId: c.id, deliveryRoundId: typeof round === 'string' ? round : round[c.id] }))))
  const report = refOf(repo.specBase, reportPath)
  const childDeliveries = children.map((c) => {
    const cdir = join(repo.specBase, 'changes', c.dir)
    const ev = ['plan.md', 'design.md', 'requirements.md', 'tasks.md'].filter((f) => existsSync(join(cdir, f))).map((f) => refOf(repo.specBase, join(cdir, f)))
    const cq = writeQaRegistration(repo.specBase, c.dir, qaIdOf(parent, c))
    ev.push({ path: cq.relPath, sha256: sha256File(cq.abs) })
    return { childId: c.id, childDir: c.dir, lane: 'full', deliveryRoundId: typeof round === 'string' ? round : round[c.id], contractVersion: null, evidenceRefs: ev }
  })
  const current = {
    revision: 1, digest: DIG, acceptedAt: new Date().toISOString(),
    parentQaRef: qa.relPath, parentQaSha256: sha256File(qa.abs),
    acceptanceReportRefs: [report], childDeliveries,
    verdict: { ok: true, status: 'accepted', requiredChildren: children.filter((c) => c.required !== false).length, deliveredChildren: children.length, checkedAt: new Date().toISOString() },
    childDeliveryRounds: children.map((c, i) => ({ childId: c.id, deliveryRoundId: childDeliveries[i].deliveryRoundId })),
    evidenceRefs: [{ path: qa.relPath, sha256: sha256File(qa.abs) }, report, ...childDeliveries.flatMap((d) => d.evidenceRefs)],
    mainHeadAtJoint: { main: mainHead }, integrationTipAtJoint: { main: tip },
  }
  writeFileSync(join(pDir, 'joint-acceptance.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: parent, current, history: [] }, null, 2))
}

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'))
const writeJson = (p, o) => writeFileSync(p, JSON.stringify(o, null, 2) + '\n')
const mbPath = (repo, parent) => join(repo.specBase, 'changes', parent, 'master-branch.json')

// ── P0 族 fixture：父包 P0A（必需 A + 可选 B）→ branch create → A r1 V1 → B r1 V2（同文件 shared.txt）──
const P0A = '2026-12-20-r10x-parent-a'
const A = { id: 'A', dir: '2026-12-20-r10x-child-a' }
const B = { id: 'B', dir: '2026-12-20-r10x-child-b', required: false }
const BR_A = `sillyspec/master/${P0A}`
const R2 = 'r2-abcdef22'

async function p0FixtureUntilSiblingDelivered(prefix) {
  const repo = initRepo(prefix)
  writeParent(repo, P0A, [A, B])
  await writeChild(repo, P0A, A); await writeChild(repo, P0A, B)
  const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
  let r = runCli(repo, ['master', 'branch', 'create', '--change', P0A, '--json'])
  assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true, JSON.stringify(r.json.errors))
  const wtA = makeChildWorktree(repo, A, base)
  writeFileSync(join(wtA, 'shared.txt'), 'V1\n'); commitIn(wtA, 'A delivers V1')
  r = runCli(repo, ['worktree', 'apply', A.dir, '--target-branch', BR_A, '--json'])
  assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true, JSON.stringify(r.json))
  const X1 = r.json.commit
  const X1tip = gitStrict(repo.cwd, ['rev-parse', BR_A])
  // 兄弟 B 基于 X1 交付 V2（同文件）——apply 走真实 plumbing（A r1 载体已在分支，B worktree 基于 X1 含 V1）
  const wtB = makeChildWorktree(repo, B, X1)
  writeFileSync(join(wtB, 'shared.txt'), 'V2\n'); commitIn(wtB, 'B delivers V2')
  r = runCli(repo, ['worktree', 'apply', B.dir, '--target-branch', BR_A, '--json'])
  assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true, JSON.stringify(r.json))
  assert.equal(gitStrict(repo.cwd, ['show', `${BR_A}:shared.txt`]), 'V2', 'B r1 落 V2')
  // A 签 r2，worktree 内容 = V2（与 tip 同内容——由兄弟 B 承载）
  await writeChild(repo, P0A, A, { round: R2 })
  writeFileSync(join(wtA, 'shared.txt'), 'V2\n'); commitIn(wtA, 'A r2 = V2')
  return { repo, base, X1, X1tip, wtA, wtB }
}

// ───────────────────────────────────────────────────────────────────────────────
// task-01 基线 smoke：真实 CLI 建分支 + A r1 真实 apply + B r1 真实 apply（集成分支含 V2）
// ───────────────────────────────────────────────────────────────────────────────
test('r10x 基线 smoke：branch create → A r1 apply V1 → B r1 apply V2 → 集成分支 tip 含 V2、integrated 两条目在场（8b9a2d7b 基线承载）', async () => {
  const f = await p0FixtureUntilSiblingDelivered('r10x-smoke-')
  try {
    assert.equal(gitStrict(f.repo.cwd, ['show', `${BR_A}:shared.txt`]), 'V2')
    const mb = readJson(mbPath(f.repo, P0A))
    const rec = mb.branches.find((b) => b.name === BR_A && (b.repo || 'main') === 'main')
    assert.ok(rec, 'master-branch.json 含集成分支记录')
    assert.deepEqual(rec.integrated.map((i) => i.childId).sort(), ['A', 'B'])
    assert.equal(rec.integrated.find((i) => i.childId === 'A').commit, f.X1)
    assert.notEqual(rec.integrated.find((i) => i.childId === 'B').commit, f.X1, 'B 有独立载体')
  } finally { cleanup(f.repo) }
})

// ───────────────────────────────────────────────────────────────────────────────
// task-02 P0 形态 B 矩阵（FR-01 / FR-02；D-041@v1）
// ───────────────────────────────────────────────────────────────────────────────

test('P0-1 shared（外部 codex-merged-formB `shared`）：A r2 内容=V2 由兄弟 B 承载 → apply 拒 same_content_no_carrier 零写（main 上误 reused_content 放行）', async () => {
  const f = await p0FixtureUntilSiblingDelivered('r10x-p0-1-')
  try {
    const manifest = join(f.repo.specBase, 'changes', A.dir, 'apply-manifest.json')
    const manifestBefore = existsSync(manifest) ? readFileSync(manifest, 'utf8') : null
    const tipBefore = gitStrict(f.repo.cwd, ['rev-parse', BR_A])
    const mbBefore = readFileSync(mbPath(f.repo, P0A), 'utf8')
    const r = runCli(f.repo, ['worktree', 'apply', A.dir, '--target-branch', BR_A, '--json'])
    assert.equal(r.json?.ok, false, r.stdout)
    assert.equal(r.json.error, 'same_content_no_carrier', r.stdout)
    assert.equal(gitStrict(f.repo.cwd, ['rev-parse', BR_A]), tipBefore, '零写：集成分支 tip 不变')
    assert.equal(readFileSync(mbPath(f.repo, P0A), 'utf8'), mbBefore, '零写：master-branch.json 字节不变（无 A r2 条目、A r1 未被改写）')
    assert.equal(existsSync(manifest) ? readFileSync(manifest, 'utf8') : null, manifestBefore, '零写：apply-manifest 不变')
  } finally { cleanup(f.repo) }
})

test('P0-2 revert-b-cancel（外部 `revert-b-cancel`）：revert-child B → 分支回 V1 → A 真实 apply 落 V2 → cancel-child B → 联验 accepted → merge merged 且 main==V2 → 归档门 ok', async () => {
  const f = await p0FixtureUntilSiblingDelivered('r10x-p0-2-')
  try {
    let r = runCli(f.repo, ['worktree', 'apply', A.dir, '--target-branch', BR_A, '--json'])
    assert.equal(r.json?.error, 'same_content_no_carrier', '前置：A r2 先被拒零写（' + r.stdout.slice(0, 200) + '）')
    r = runCli(f.repo, ['master', 'branch', 'revert-child', '--change', P0A, '--child', B.id, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(gitStrict(f.repo.cwd, ['show', `${BR_A}:shared.txt`]), 'V1', '分支回 V1')
    const tipAfterRevert = gitStrict(f.repo.cwd, ['rev-parse', BR_A])
    r = runCli(f.repo, ['worktree', 'apply', A.dir, '--target-branch', BR_A, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true, JSON.stringify(r.json)); assert.equal(r.json.noop, undefined, '真实 apply 而非复用')
    assert.notEqual(gitStrict(f.repo.cwd, ['rev-parse', BR_A]), tipAfterRevert, '集成分支推进')
    assert.equal(gitStrict(f.repo.cwd, ['show', `${BR_A}:shared.txt`]), 'V2', 'A r2 经真实 apply 落地')
    const a2 = readJson(mbPath(f.repo, P0A)).branches.find((b) => b.name === BR_A).integrated.find((i) => i.childId === 'A')
    assert.equal(a2.deliveryRoundId, R2); assert.equal(a2.commit, r.json.commit); assert.ok(!a2.reusedContent, '非复用条目')
    r = runCli(f.repo, ['master', 'cancel-child', B.dir, '--change', P0A, '--reason', 'optional sibling cancelled', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr, 'cancel-child B：' + r.stdout)
    jointJson(f.repo, P0A, [A], { mainHead: f.base, tip: gitStrict(f.repo.cwd, ['rev-parse', BR_A]), round: { [A.id]: R2 } })
    r = runCli(f.repo, ['master', 'branch', 'merge-to-main', '--change', P0A, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr, JSON.stringify(r.json?.errors))
    assert.equal(r.json.merged[0].status, 'merged')
    assert.equal(gitStrict(f.repo.cwd, ['show', 'HEAD:shared.txt']), 'V2', 'main 含 A r2 交付（不再静默丢失）')
    const arch = verifyJointBeforeArchive({ specBase: f.repo.specBase, parentId: P0A, changeDir: join(f.repo.specBase, 'changes', P0A), ctx: { cwd: f.repo.cwd } })
    assert.equal(arch.ok, true, (arch.reasons || []).join(';'))
  } finally { cleanup(f.repo) }
})

test('P0-3 revert-only：仅 revert-child B 不 cancel → B 仍 delivered 但 r1 条目 missing → 联验拒 round_delivery_missing → merge 零推进', async () => {
  const f = await p0FixtureUntilSiblingDelivered('r10x-p0-3-')
  try {
    let r = runCli(f.repo, ['master', 'branch', 'revert-child', '--change', P0A, '--child', B.id, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const mainBefore = gitStrict(f.repo.cwd, ['rev-parse', 'HEAD'])
    jointJson(f.repo, P0A, [A, B], { mainHead: f.base, tip: gitStrict(f.repo.cwd, ['rev-parse', BR_A]), round: { [A.id]: R2, [B.id]: ROUND } })
    r = runCli(f.repo, ['master', 'branch', 'merge-to-main', '--change', P0A, '--repo', 'main', '--json'])
    assert.equal(r.status, 1, r.stdout)
    assert.equal(r.json.errors[0].code, 'merge_joint_invalid')
    assert.ok(r.json.errors[0].reasons.some((x) => x.startsWith(`round_delivery_missing:${B.id}@${ROUND}`)), JSON.stringify(r.json.errors[0].reasons))
    assert.equal(gitStrict(f.repo.cwd, ['rev-parse', 'HEAD']), mainBefore, '默认分支零推进')
  } finally { cleanup(f.repo) }
})

test('P0-4 self-reuse 正例：A r2 == A r1 V1 ∧ B 未碰 A 路径 → apply noop reused_content，reusedFrom.commit == A r1 载体', async () => {
  const repo = initRepo('r10x-p0-4-')
  try {
    writeParent(repo, P0A, [A, B]); await writeChild(repo, P0A, A); await writeChild(repo, P0A, B)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', P0A, '--json'])
    assert.equal(r.json?.ok, true, JSON.stringify(r.json?.errors))
    const wtA = makeChildWorktree(repo, A, base)
    writeFileSync(join(wtA, 'shared.txt'), 'V1\n'); commitIn(wtA, 'A delivers V1')
    r = runCli(repo, ['worktree', 'apply', A.dir, '--target-branch', BR_A, '--json'])
    assert.equal(r.json?.ok, true, JSON.stringify(r.json)); const X1 = r.json.commit
    const wtB = makeChildWorktree(repo, B, X1)
    writeFileSync(join(wtB, 'other.txt'), 'B\n'); commitIn(wtB, 'B delivers other file')
    r = runCli(repo, ['worktree', 'apply', B.dir, '--target-branch', BR_A, '--json'])
    assert.equal(r.json?.ok, true, JSON.stringify(r.json))
    await writeChild(repo, P0A, A, { round: R2 }) // A worktree 内容仍 V1（未改）
    const tipBefore = gitStrict(repo.cwd, ['rev-parse', BR_A])
    r = runCli(repo, ['worktree', 'apply', A.dir, '--target-branch', BR_A, '--json'])
    assert.equal(r.json?.ok, true, r.stdout); assert.equal(r.json.noop, 'reused_content', r.stdout)
    assert.equal(r.json.reusedFrom.commit, X1); assert.equal(r.json.reusedFrom.deliveryRoundId, ROUND)
    assert.equal(gitStrict(repo.cwd, ['rev-parse', BR_A]), tipBefore, '复用零新提交')
    const a2 = readJson(mbPath(repo, P0A)).branches.find((b) => b.name === BR_A).integrated.find((i) => i.childId === 'A')
    assert.equal(a2.deliveryRoundId, R2); assert.equal(a2.commit, X1); assert.equal(a2.reusedContent, true)
    assert.ok(a2.priorRounds?.some((p) => p.deliveryRoundId === ROUND && p.commit === X1), 'priorRounds 含载体')
  } finally { cleanup(repo) }
})

// ───────────────────────────────────────────────────────────────────────────────
// task-03 P1 bootstrap 证据矩阵（FR-03 / FR-04；D-040@v1 / D-040@v2）
// ───────────────────────────────────────────────────────────────────────────────
const P0B = '2026-12-20-r10x-parent-b'
const C = { id: 'C', dir: '2026-12-20-r10x-child-c' }

/** bootstrapDirect 子包 C 直合 main（真实 commit M）+ apply-manifest 真实形态（files sha256 真算）→ branch create 真实写者产 evidence.commit 绑定。 */
async function bootstrapFixture(prefix) {
  const repo = initRepo(prefix)
  writeParent(repo, P0B, [C], { bootstrapDirect: [C.id] })
  await writeChild(repo, P0B, C)
  const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
  writeFileSync(join(repo.cwd, 'boot.txt'), 'boot r1\n'); gitStrict(repo.cwd, ['add', 'boot.txt']); gitStrict(repo.cwd, ['commit', '-qm', 'deliver C（bootstrap direct）'])
  const M = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
  const sha = (pth) => sha256Buf(spawnSync('git', ['-C', repo.cwd, 'show', `${M}:${pth}`]).stdout)
  const manifestPath = join(repo.specBase, 'changes', C.dir, 'apply-manifest.json')
  writeJson(manifestPath, { schemaVersion: 1, change: C.dir, appliedAt: new Date().toISOString(), baseHash: base, branch: 'main', branchTip: M, files: [{ path: 'boot.txt', sha256: sha('boot.txt') }], deleted: [], deliveryRoundId: ROUND })
  const r = runCli(repo, ['master', 'branch', 'create', '--change', P0B, '--json'])
  assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true, JSON.stringify(r.json.errors))
  const b = r.json.branches.find((x) => x.repo === 'main').baseBindings.find((x) => x.childId === C.id)
  assert.ok(b && b.evidence && b.evidence.commit === M, '真实写者绑定（manifest+content）：' + JSON.stringify(b))
  assert.equal(b.evidence.by, 'manifest+content')
  const mbFile = mbPath(repo, P0B)
  jointJson(repo, P0B, [C], { mainHead: M, tip: M, round: { [C.id]: ROUND } })
  return { repo, base, M, mbFile, manifestPath }
}
/** 单字段篡改：读 master-branch.json → mutate(binding, rec) → 写回（其余字节保持）。 */
function tamperBinding(mbFile, mutate) {
  const mb = readJson(mbFile)
  const rec = mb.branches.find((x) => x.repo === 'main')
  const b = rec.baseBindings.find((x) => x.childId === C.id)
  mutate(b, rec)
  writeJson(mbFile, mb)
}
const cri = (f) => verifyCurrentRoundIntegrated({ specBase: f.repo.specBase, parentId: P0B, cwd: f.repo.cwd })
const criEntry = (r) => r.entries.find((e) => e.childId === C.id)?.perRepo?.[0]
const merge = (f) => runCli(f.repo, ['master', 'branch', 'merge-to-main', '--change', P0B, '--repo', 'main', '--json'])
const archiveGate = (f) => verifyJointBeforeArchive({ specBase: f.repo.specBase, parentId: P0B, changeDir: join(f.repo.specBase, 'changes', P0B), ctx: { cwd: f.repo.cwd } })
const mergeReasons = (r) => (r.json?.errors || []).flatMap((e) => e.reasons || [])

test('P1-0 正例：真实写者绑定（manifest+content）→ CRI ok（bound / evidenceVerified / liveness）→ merge-to-main merged', async () => {
  const f = await bootstrapFixture('r10x-p1-0-')
  try {
    const c = cri(f)
    assert.equal(c.ok, true, (c.reasons || []).join(';'))
    const e = criEntry(c)
    assert.equal(e.code, 'bound'); assert.equal(e.evidenceVerified, true); assert.equal(e.liveness?.ok, true); assert.equal(e.evidenceCommit, f.M)
    const r = merge(f)
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.merged[0].status, 'merged')
  } finally { cleanup(f.repo) }
})

test('P1-1 branchBaseWithoutEvidence（外部 codex-merged-base）：删 binding.evidence → CRI evidence_missing → 联验/merge 拒零推进 → 归档门拒', async () => {
  const f = await bootstrapFixture('r10x-p1-1-')
  try {
    tamperBinding(f.mbFile, (b) => { delete b.evidence })
    const c = cri(f)
    assert.equal(c.ok, false); assert.ok(c.reasons.includes(`round_delivery_bootstrap_evidence_missing:${C.id}@main`), c.reasons.join(';'))
    const r = merge(f)
    assert.equal(r.status, 1, r.stdout); assert.equal(r.json.errors[0].code, 'merge_joint_invalid')
    assert.ok(mergeReasons(r).includes(`round_delivery_bootstrap_evidence_missing:${C.id}@main`), mergeReasons(r).join(';'))
    assert.equal(gitStrict(f.repo.cwd, ['rev-parse', 'HEAD']), f.M, '默认分支零推进')
    const arch = archiveGate(f)
    assert.equal(arch.ok, false); assert.ok((arch.reasons || []).some((x) => x.includes('round_delivery_bootstrap_evidence_missing')), (arch.reasons || []).join(';'))
  } finally { cleanup(f.repo) }
})

test('P1-2 branchBaseBogusEvidence（外部 codex-merged-base）：evidence.commit 改不存在 sha → CRI evidence_unresolvable → merge 拒零推进 → 归档门拒', async () => {
  const f = await bootstrapFixture('r10x-p1-2-')
  try {
    tamperBinding(f.mbFile, (b) => { b.evidence.commit = 'deadbeef'.repeat(5) })
    const c = cri(f)
    assert.equal(c.ok, false); assert.ok(c.reasons.includes(`round_delivery_bootstrap_evidence_unresolvable:${C.id}@main`), c.reasons.join(';'))
    assert.equal(criEntry(c).basis, 'commit_not_found')
    const r = merge(f)
    assert.equal(r.status, 1, r.stdout); assert.ok(mergeReasons(r).includes(`round_delivery_bootstrap_evidence_unresolvable:${C.id}@main`), mergeReasons(r).join(';'))
    assert.equal(gitStrict(f.repo.cwd, ['rev-parse', 'HEAD']), f.M, '默认分支零推进')
    assert.equal(archiveGate(f).ok, false)
  } finally { cleanup(f.repo) }
})

test('P1-3 evidence.commit 改孤儿提交（不在 main 历史）→ CRI evidence_stale:not_in_default_branch → merge 拒', async () => {
  const f = await bootstrapFixture('r10x-p1-3-')
  try {
    const orphan = gitStrict(f.repo.cwd, ['commit-tree', `${f.M}^{tree}`])
    tamperBinding(f.mbFile, (b) => { b.evidence.commit = orphan })
    const c = cri(f)
    assert.equal(c.ok, false); assert.ok(c.reasons.includes(`round_delivery_bootstrap_evidence_stale:${C.id}@main:not_in_default_branch`), c.reasons.join(';'))
    const r = merge(f)
    assert.equal(r.status, 1, r.stdout); assert.ok(mergeReasons(r).includes(`round_delivery_bootstrap_evidence_stale:${C.id}@main:not_in_default_branch`), mergeReasons(r).join(';'))
    assert.equal(gitStrict(f.repo.cwd, ['rev-parse', 'HEAD']), f.M, '默认分支零推进')
  } finally { cleanup(f.repo) }
})

test('P1-4 删 binding.base（D-040@v2：CRI 不消费绑定 base 字段）→ 仍 bound → merge merged', async () => {
  const f = await bootstrapFixture('r10x-p1-4-')
  try {
    tamperBinding(f.mbFile, (b) => { delete b.base })
    const c = cri(f)
    assert.equal(c.ok, true, (c.reasons || []).join(';')); assert.equal(criEntry(c).code, 'bound')
    const r = merge(f)
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.merged[0].status, 'merged')
  } finally { cleanup(f.repo) }
})

test('P1-5 删子包 apply-manifest.json（文件面证据缺失）→ CRI evidence_dead:manifest_missing → merge 拒零推进', async () => {
  const f = await bootstrapFixture('r10x-p1-5-')
  try {
    rmSync(f.manifestPath)
    const c = cri(f)
    assert.equal(c.ok, false); assert.ok(c.reasons.includes(`round_delivery_bootstrap_evidence_dead:${C.id}@main:manifest_missing`), c.reasons.join(';'))
    const r = merge(f)
    assert.equal(r.status, 1, r.stdout); assert.ok(mergeReasons(r).includes(`round_delivery_bootstrap_evidence_dead:${C.id}@main:manifest_missing`), mergeReasons(r).join(';'))
    assert.equal(gitStrict(f.repo.cwd, ['rev-parse', 'HEAD']), f.M, '默认分支零推进')
  } finally { cleanup(f.repo) }
})

// ───────────────────────────────────────────────────────────────────────────────
// task-04 P0-5（D-007 归档前复核项→已启用）：--check-only 与真实路径同源。brainstorm 探针时已提交基线 8b9a2d7b 的 check-only
// 分支无形态 B 处理；execute 期 merge r9 分支时其 HEAD 已推进到 d6eecf8b（task-53 首轮返修提交，classifyFormBReuse 接入
// check-only 路径 src/worktree-target-apply.js:689）——实质启用条件满足，去掉 skip 作正式用例。
// ───────────────────────────────────────────────────────────────────────────────
test('P0-5 check-only 同报：P0-1 场景 `apply --check-only --json` 与真实路径同报 same_content_no_carrier', async () => {
  const f = await p0FixtureUntilSiblingDelivered('r10x-p0-5-')
  try {
    const tipBefore = gitStrict(f.repo.cwd, ['rev-parse', BR_A])
    const r = runCli(f.repo, ['worktree', 'apply', A.dir, '--target-branch', BR_A, '--check-only', '--json'])
    assert.equal(r.json?.ok, false, r.stdout)
    assert.equal(r.json.error, 'same_content_no_carrier', r.stdout)
    assert.equal(r.json.checkOnly, true)
    assert.equal(gitStrict(f.repo.cwd, ['rev-parse', BR_A]), tipBefore, 'check-only 零写')
  } finally { cleanup(f.repo) }
})
