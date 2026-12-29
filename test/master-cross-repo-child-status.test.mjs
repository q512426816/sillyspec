/**
 * 2026-12-29-master-cross-repo-child-status-aggregation：跨仓子包 specBase 状态归集测试。
 * 覆盖：子仓归档 → 父快照 delivered；子仓进行中 → in_progress + stage（子仓 DB）；
 * 跨仓路径缺失 → cross_repo_specbase_unavailable 诊断不伪报；非跨仓/无 master-repos.json 零变化；
 * 负例（缺证据/终态不放行）。真实隔离双仓（父仓 + 子仓 git 仓）夹具 + CLI master status --json 子进程。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildMasterSnapshot } from '../src/master-cli.js'
import { inspectChildren } from '../src/master-status.js'
import { readMaster } from '../src/master-manifest.js'
import { seedChildStageCompleted } from './_master-test-helpers.mjs'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const DIGEST = 'a'.repeat(64)
const PROJECT = 'root:testproject'
const PARENT = '2026-12-10-parent'
const CORE_SUBSTEPS = ['artifacts', 'contract', 'acceptance', 'ledger', 'patch', 'review', 'probes', 'distill', 'archive', 'events']

function gitExec(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function initRepo(prefix = 'master-cross-repo-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitExec(cwd, ['init', '-q', '-b', 'main'])
  gitExec(cwd, ['config', 'user.email', 't@example.com'])
  gitExec(cwd, ['config', 'user.name', 't'])
  gitExec(cwd, ['config', 'commit.gpgsign', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(cwd, 'README.md'), 'init\n')
  gitExec(cwd, ['add', '.'])
  gitExec(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'project: test-proj\n')
  return { cwd, specBase }
}

function cleanup(...repos) {
  for (const r of repos) { try { rmSync(r.cwd, { recursive: true, force: true }) } catch { /* Windows 句柄占用时留痕 */ } }
}

function writeParent(repo, { children = [], childRepos = null, reposYaml = null } = {}) {
  const dir = join(repo.specBase, 'changes', PARENT)
  mkdirSync(join(dir, 'approvals'), { recursive: true })
  const master = {
    schemaVersion: 1, project: PROJECT, parentId: PARENT, revision: 1, maxSeenRevision: 1,
    active: {
      project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST,
      items: children.map((c) => ({ id: `i-${c.id}`, sourceRef: `sr-${c.id}`, acceptance: '验收', disposition: 'split-child', targetChildId: c.id })),
      children: children.map((c) => ({ id: c.id, dir: c.dir, required: true, responsibility: '责任', acceptanceRefs: [`i-${c.id}`] })),
      dependencies: [], contracts: [],
    },
    pending: null, intent: null, history: [],
  }
  writeFileSync(join(dir, 'master.json'), JSON.stringify(master, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, questionId: 'q1', answerRef: 'a1' }, null, 2))
  if (reposYaml) writeFileSync(join(repo.specBase, 'local.yaml'), 'project: test-proj\nrepos:\n' + reposYaml)
  if (childRepos) writeFileSync(join(dir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect: [], childRepos }, null, 2))
  return dir
}

/** 父 specBase 子包目录的 master-ownership.json（骨架/pending；跨仓时父 ownership 权威）。 */
function writeOwnership(specBase, child, { roundState = 'pending', roundId = null, roundSeq = 0 } = {}) {
  const d = join(specBase, 'changes', child.dir)
  mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'master-ownership.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: child.id, publishedRevision: 1,
    roundSeq, deliveryRoundId: roundId, roundState, deliveredAt: null, invalidatedAt: null,
  }, null, 2))
}

/** 子仓归档（lightweight 证据：flow-state 子步全 done + close-receipt + change-patch + tasks）。 */
function writeArchivedChildInChildRepo(childRepo, child) {
  const dir = join(childRepo.specBase, 'changes', 'archive', child.dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'flow-state.yaml'), 'tier: thin\nsubsteps:\n' + CORE_SUBSTEPS.map((k) => `  ${k}: done`).join('\n') + '\n')
  writeFileSync(join(dir, 'close-receipt.md'), '# close receipt\nPASS\n')
  writeFileSync(join(dir, 'change-patch.json'), JSON.stringify({ files: [] }))
  writeFileSync(join(dir, 'tasks.md'), '- [x] task-01: x\n')
  writeFileSync(join(dir, 'requirements.md'), '# req\n')
  writeFileSync(join(dir, 'design.md'), '# design\n')
  return dir
}

/** 子仓 active 变更目录（进行中）。 */
function writeActiveChildInChildRepo(childRepo, child) {
  const dir = join(childRepo.specBase, 'changes', child.dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'design.md'), '# design\n')
  return dir
}

function runCli(cwd, args) {
  const r = spawnSync(process.execPath, [CLI, '--dir', cwd, ...args], {
    cwd, encoding: 'utf8', timeout: 120000,
    env: { ...process.env, SILLYSPEC_SESSION_ID: 'master-cross-repo-status-test', SILLYSPEC_WATCHER: '0', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
  })
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}

test('跨仓·子仓归档 → 父快照识别 delivered（lightweight 证据；CLI 与 buildMasterSnapshot 同源）', async () => {
  const parent = initRepo('master-cross-repo-parent-')
  const childRepo = initRepo('master-cross-repo-child-')
  try {
    const children = [{ id: 'T0', dir: '2026-12-10-t0-archived' }]
    writeParent(parent, {
      children,
      childRepos: { T0: ['sillyspec'] },
      reposYaml: `  sillyspec: ${childRepo.cwd.replace(/\\/g, '/')}\n`,
    })
    writeOwnership(parent.specBase, children[0]) // 父骨架 ownership：roundState pending
    writeArchivedChildInChildRepo(childRepo, children[0]) // 子仓真实归档

    const snap = await buildMasterSnapshot({ cwd: parent.cwd, specBase: parent.specBase })
    const c = snap.children.find((x) => x.id === 'T0')
    assert.equal(c.delivered, true, `delivered 应为 true（证据齐备）: ${JSON.stringify(c.blockers)}`)
    assert.equal(c.lane, 'lightweight')
    assert.equal(c.lifecycle, 'archived', '归档子包按既有 lifecycle 顺序（archived 优先于 delivered）')
    assert.equal(c.deliveryRoundId, null, 'roundState/deliveryRoundId 仍来自父 ownership（pending → null，不改写）')

    // CLI 子进程一致性
    const r = runCli(parent.cwd, ['master', 'status', '--json'])
    assert.equal(r.status, 0, r.stderr)
    const parsed = JSON.parse(r.stdout)
    const pc = parsed.children.find((x) => x.id === 'T0')
    assert.equal(pc.delivered, true)
  } finally { cleanup(parent, childRepo) }
})

test('跨仓·子仓进行中 → in_progress + stage（子仓 DB current_stage）', async () => {
  const parent = initRepo('master-cross-repo-parent-')
  const childRepo = initRepo('master-cross-repo-child-')
  try {
    const children = [{ id: 'T1', dir: '2026-12-10-t1-active' }, { id: 'T2', dir: '2026-12-10-t2-bare' }]
    writeParent(parent, {
      children,
      childRepos: { T1: ['sillyspec'], T2: ['sillyspec'] },
      reposYaml: `  sillyspec: ${childRepo.cwd.replace(/\\/g, '/')}\n`,
    })
    writeOwnership(parent.specBase, children[0])
    writeOwnership(parent.specBase, children[1])
    writeActiveChildInChildRepo(childRepo, children[0])
    await seedChildStageCompleted(childRepo.specBase, children[0].dir, 'brainstorm', 'completed') // 子仓进度库 brainstorm completed
    writeActiveChildInChildRepo(childRepo, children[1])
    await seedChildStageCompleted(childRepo.specBase, children[1].dir, 'brainstorm', 'in-progress') // brainstorm 未完成

    const snap = await buildMasterSnapshot({ cwd: parent.cwd, specBase: parent.specBase })
    const t1 = snap.children.find((x) => x.id === 'T1')
    assert.equal(t1.lifecycle, 'in_progress', `brainstorm completed → in_progress: ${JSON.stringify(t1.blockers)}`)
    assert.ok(t1.stage, 'stage 应来自子仓 DB current_stage')
    assert.equal(t1.stage, 'brainstorm', `current_stage=brainstorm，实际 ${t1.stage}`)
    assert.equal(t1.delivered, false, '进行中未交付')
    const t2 = snap.children.find((x) => x.id === 'T2')
    assert.equal(t2.lifecycle, 'skeleton', 'brainstorm 未完成 → skeleton（既有语义）')
    assert.equal(t2.stage, 'brainstorm', 'stage 仍可读出（子仓 DB）')
  } finally { cleanup(parent, childRepo) }
})

test('跨仓·路径缺失 → cross_repo_specbase_unavailable 诊断、不伪报 delivered', async () => {
  const parent = initRepo('master-cross-repo-parent-')
  try {
    const children = [{ id: 'T3', dir: '2026-12-10-t3-missing' }]
    writeParent(parent, {
      children,
      childRepos: { T3: ['sillyspec'] },
      // 未注册 sillyspec 仓 → repoRoots 无该 key
    })
    writeOwnership(parent.specBase, children[0])

    const snap = await buildMasterSnapshot({ cwd: parent.cwd, specBase: parent.specBase })
    const t3 = snap.children.find((x) => x.id === 'T3')
    assert.equal(t3.delivered, false, '路径缺失不得伪报 delivered')
    assert.ok(Array.isArray(t3.blockers) && t3.blockers.some((b) => String(b).startsWith('cross_repo_specbase_unavailable:sillyspec:')), JSON.stringify(t3.blockers))

    // inspectChildren 直接调用也给出 crossRepo.available=false
    const master = readMaster({ specBase: parent.specBase, parentId: PARENT })
    const kids = inspectChildren(parent.specBase, PARENT, master, { project: PROJECT })
    const k = kids.find((x) => x.childId === 'T3')
    assert.equal(k.crossRepo && k.crossRepo.available, false)
    assert.equal(k.delivered, false)
  } finally { cleanup(parent) }
})

test('非跨仓/无 master-repos.json 零变化：父 specBase 骨架仍判 skeleton；跨仓缺证据/终态不放行', async () => {
  const parent = initRepo('master-cross-repo-parent-')
  const childRepo = initRepo('master-cross-repo-child-')
  try {
    // 子包 A：同仓（childRepos main）→ 旧行为漏（父 specBase 骨架 → skeleton）
    // 子包 B：跨仓但子仓缺 close-receipt → delivered false
    // 子包 C：跨仓子仓归档齐全但父 ownership roundState=cancelled → delivered false
    const children = [
      { id: 'A', dir: '2026-12-10-a-local' },
      { id: 'B', dir: '2026-12-10-b-noreceipt' },
      { id: 'C', dir: '2026-12-10-c-cancelled' },
    ]
    writeParent(parent, {
      children,
      childRepos: { A: ['main'], B: ['sillyspec'], C: ['sillyspec'] },
      reposYaml: `  sillyspec: ${childRepo.cwd.replace(/\\/g, '/')}\n`,
    })
    writeOwnership(parent.specBase, children[0])
    writeOwnership(parent.specBase, children[1])
    writeOwnership(parent.specBase, children[2], { roundState: 'cancelled', roundId: 'r1-abcd1234', roundSeq: 1 })

    // B：子仓归档但缺 close-receipt（删掉）
    const bDir = writeArchivedChildInChildRepo(childRepo, children[1])
    rmSync(join(bDir, 'close-receipt.md'), { force: true })
    // C：子仓归档齐全，但父 ownership 终态 cancelled
    writeArchivedChildInChildRepo(childRepo, children[2])

    const snap = await buildMasterSnapshot({ cwd: parent.cwd, specBase: parent.specBase })
    const a = snap.children.find((x) => x.id === 'A')
    assert.equal(a.lifecycle, 'skeleton', '同仓子包零变化（父骨架）')
    assert.equal(a.delivered, false)
    const b = snap.children.find((x) => x.id === 'B')
    assert.equal(b.delivered, false, '缺 close-receipt 不放行')
    const c = snap.children.find((x) => x.id === 'C')
    assert.equal(c.delivered, false, '父 roundState=cancelled 终态不放行')
    assert.equal(c.lifecycle, 'archived', '既有 lifecycle 顺序 archived 优先（终态下 delivered=false）')
  } finally { cleanup(parent, childRepo) }
})
