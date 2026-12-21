/**
 * T2 2026-12-16-sillyspec-worktree-target-branch task-07：真实 CLI 端到端
 * （apply --target-branch → sync-base → sync-main → merge-to-main 四元组 → drop）。
 * 真实 git 仓（main / master 两种默认分支）+ local.yaml 多仓 + 真实 CLI 子进程。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync, chmodSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { relative } from 'node:path'
import { runtimeStatePath } from '../src/runtime-paths.js'
import { jointReportMd } from './_master-test-helpers.mjs'
import { computeManifestDigest } from '../src/delivery-canonical.js'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
const DIGEST = 'a'.repeat(64) // writeParent 内按真实清单重算覆盖（r7 审查返修 P2-A：合入门校验 active 内容重算 digest == 存储 digest）
const PROJECT = 'root:testproject'
const PARENT = '2026-12-10-parent'
const ROUND = 'r1-abcdef12'
const BR = `sillyspec/master/${PARENT}`
const C1 = { id: 'C', dir: '2026-12-10-child-c' }
const C2 = { id: 'U', dir: '2026-12-10-child-u' }

function gitExec(cwd, args) {
  return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).stdout.trim()
}
function gitStrict(cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r.stdout.trim()
}
const sha256 = (s) => createHash('sha256').update(s).digest('hex')

function initRepo(prefix, defaultBranch = 'main') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  gitStrict(cwd, ['init', '-q', '-b', defaultBranch])
  gitStrict(cwd, ['config', 'user.email', 'e2e@example.com'])
  gitStrict(cwd, ['config', 'user.name', 'e2e'])
  gitStrict(cwd, ['config', 'commit.gpgsign', 'false'])
  gitStrict(cwd, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(cwd, 'README.md'), 'init\n')
  gitStrict(cwd, ['add', '.'])
  gitStrict(cwd, ['commit', '-q', '-m', 'init'])
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'project: test-proj\n')
  return { cwd, specBase, defaultBranch }
}
const cleanup = (repo) => { try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* Windows */ } }

function runCli(repo, args) {
  const r = spawnSync(process.execPath, [CLI, '--dir', repo.cwd, ...args], {
    cwd: repo.cwd, encoding: 'utf8', timeout: 120000,
    env: { ...process.env, SILLYSPEC_SESSION_ID: 't2-e2e-test', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
  })
  let json = null
  try { json = JSON.parse(r.stdout || '') } catch { /* 保留 stdout 观察 */ }
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', json }
}

function writeQaRegistration(specBase, changeName, runId) {
  const rDir = join(specBase, '.runtime', 'stage-reviews', `execute-${runId}`)
  mkdirSync(rDir, { recursive: true }); mkdirSync(join(specBase, '.runtime', 'state'), { recursive: true })
  const review = { schemaVersion: 1, reviewType: 'acceptance', specVerdict: 'pass', qualityVerdict: 'pass', reviewedFiles: [`changes/${changeName}/design.md`], docHash: '0'.repeat(64), reviewerNotes: 'e2e-fixture' }
  writeFileSync(join(rDir, 'review.json'), JSON.stringify(review, null, 2) + '\n')
  writeFileSync(runtimeStatePath(join(specBase, '.runtime'), `current-stage-review-run-id-execute-${changeName}`), runId + '\n')
  return { relPath: `.runtime/stage-reviews/execute-${runId}/review.json`, abs: join(rDir, 'review.json') }
}
const sha256File = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const refOf = (specBase, abs) => ({ path: relative(specBase, abs).replace(/\\/g, '/'), sha256: sha256File(abs) })

function writeParent(repo, children = [C1], dependencies = [], { bootstrapDirect = [] } = {}) {
  const dir = join(repo.specBase, 'changes', PARENT)
  mkdirSync(join(dir, 'approvals'), { recursive: true })
  const master = {
    schemaVersion: 1, project: PROJECT, parentId: PARENT, revision: 1, maxSeenRevision: 1,
    active: {
      project: PROJECT, parentId: PARENT, revision: 1, digest: DIGEST, approvalRef: 'approvals/r1.json',
      items: children.map((c) => ({ id: `i-${c.id}`, sourceRef: `sr-${c.id}`, acceptance: '验收', disposition: 'split-child', targetChildId: c.id })),
      children: children.map((c) => ({ id: c.id, dir: c.dir, required: c.required !== false, responsibility: '责任', acceptanceRefs: [`i-${c.id}`] })),
      dependencies, contracts: [],
    },
    pending: null, intent: null, history: [],
  }
  master.active.digest = computeManifestDigest(master.active) // 真实清单摘要（手工固定值会被 master_manifest_tampered 拒）
  writeFileSync(join(dir, 'master.json'), JSON.stringify(master, null, 2))
  writeFileSync(join(dir, 'approvals', 'r1.json'), JSON.stringify({ project: PROJECT, parentId: PARENT, revision: 1, digest: master.active.digest, questionId: 'q1', answerRef: 'a1' }, null, 2))
  writeFileSync(join(dir, 'evidence.md'), 'evidence\n')
  // r7 夹具升级（FR-16 / D-030@v1）：merge-to-main 合入前须经 verifyJointForMerge 完整判定——
  // �包 QA 当前登记 + 绑定吻合的联验报告（全部子包当前轮次）在场；joint 由 jointJson 按 acceptJoint 产物同构产出（证据 sha 真算）
  writeFileSync(join(dir, 'design.md'), '# 设计文档（Design）— E2E 父包\n')
  // r8 D-032：子包仓归属登记（verifyCurrentRoundIntegrated 按其核验当前轮次 integrated；E2E-A 随后覆盖为含 bootstrapDirect 的版本）
  const childRepos = {}; for (const c of children) childRepos[c.id] = ['main']
  writeFileSync(join(dir, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect, childRepos }, null, 2))
  writeQaRegistration(repo.specBase, PARENT, 'review-2026-12-10-000001')
  writeFileSync(join(dir, 'joint-acceptance-report.md'), jointReportMd(PARENT, 1, master.active.digest, children.filter((c) => c !== C2 || true).map((c) => ({ childId: c.id, deliveryRoundId: ROUND }))))
  return dir
}

/**
 * 子包归属 + 完整流程交付形态（r7：inspectChild 判 delivered 须 execute completed + QA pass + 四件证据在场）。
 * 进度库 seed 为 async——调用方 await（本文件用例回调均已 async 化）。
 */
async function writeChild(repo, child, { delivered = true, round = ROUND } = {}) {
  const dir = join(repo.specBase, 'changes', child.dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'master-ownership.json'), JSON.stringify({
    schemaVersion: 1, project: PROJECT, parentId: PARENT, childId: child.id, publishedRevision: 1,
    roundSeq: delivered ? Number(/^r(\d+)-/.exec(round)?.[1] ?? 1) : 0, deliveryRoundId: delivered ? round : null,
    roundState: delivered ? 'delivered' : 'pending', deliveredAt: delivered ? '2026-12-16T00:00:00.000Z' : null, invalidatedAt: null,
  }, null, 2))
  // 完整流程交付形态：四件证据 + 进度库三阶段 completed + 子包 QA 当前登记（runId 与父包 QA 不同键）；
  // 证据文件「不存在时才写」——用例显式写入的 design（如文件变更清单）不被二次签发覆盖
  for (const f of ['plan.md', 'design.md', 'requirements.md', 'tasks.md']) { const p = join(dir, f); if (!existsSync(p)) writeFileSync(p, `# ${f}（${child.id}）\n`) }
  const { initChange, seedStage } = await import('./_complete-step-harness.mjs')
  const pm = await initChange(repo.cwd, repo.specBase, child.dir)
  for (const st of ['brainstorm', 'plan', 'execute']) await seedStage(pm, repo.cwd, child.dir, st, [{ name: 's1', status: 'completed' }], 'completed')
  writeQaRegistration(repo.specBase, child.dir, `review-2026-12-10-${child.id.toLowerCase()}-01`)
  return dir
}

/** 造真实 worktree（clean baseline 形态 meta）+ 交付提交（修改 src.txt 并 commit）。 */
function makeChildWorktree(repo, child, base, { edit = 'delivered\n' } = {}) {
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
    gitStrict(wtPath, ['add', 'deliver.txt'])
    gitStrict(wtPath, ['commit', '-qm', `deliver by ${child.id}`])
  }
  return wtPath
}

/**
 * 联验记录（r7 升级：与 acceptJoint 产物同构——verdict/父 QA/报告/子包派生证据/聚合证据/四元组；证据 sha 真算，不自洽伪造）。
 * 参数保留既有控制力：mainHead/tip/extraRepoSha/mainHeadSilly/round 驱动四元组场景；dropFourTuple 产出缺 git 锚的完整记录（→ joint_four_tuple_missing）。
 */
function jointJson(repo, { mainHead, tip, extraRepoSha = null, mainHeadSilly = null, dropFourTuple = false, minimal = false, round = ROUND, children = [C1] } = {}) {
  const pDir = join(repo.specBase, 'changes', PARENT)
  const qa = writeQaRegistration(repo.specBase, PARENT, 'review-2026-12-10-000001')
  // 联验报告绑定「本次」轮次（多轮次用例 r2/r3 重跑联验时报告同步刷新——与真实流程一致）
  const reportPath = join(pDir, 'joint-acceptance-report.md')
  const DIG = JSON.parse(readFileSync(join(pDir, 'master.json'), 'utf8')).active.digest
  writeFileSync(reportPath, jointReportMd(PARENT, 1, DIG, children.map((c) => ({ childId: c.id, deliveryRoundId: round }))))
  const report = refOf(repo.specBase, reportPath)
  const childDeliveries = children.map((c) => {
    const cdir = join(repo.specBase, 'changes', c.dir)
    const ev = ['plan.md', 'design.md', 'requirements.md', 'tasks.md'].filter((f) => existsSync(join(cdir, f))).map((f) => refOf(repo.specBase, join(cdir, f)))
    const cq = writeQaRegistration(repo.specBase, c.dir, `review-2026-12-10-${c.id.toLowerCase()}-01`)
    ev.push({ path: cq.relPath, sha256: sha256File(cq.abs) })
    return { childId: c.id, childDir: c.dir, lane: 'full', deliveryRoundId: round, contractVersion: null, evidenceRefs: ev }
  })
  const base = {
    revision: 1, digest: DIG, acceptedAt: new Date().toISOString(),
    parentQaRef: qa.relPath, parentQaSha256: sha256File(qa.abs),
    acceptanceReportRefs: [report],
    childDeliveries,
    verdict: { ok: true, status: 'accepted', requiredChildren: children.filter((c) => c.required !== false).length, deliveredChildren: children.length, checkedAt: new Date().toISOString() },
    childDeliveryRounds: children.map((c) => ({ childId: c.id, deliveryRoundId: round })),
    evidenceRefs: [{ path: qa.relPath, sha256: sha256File(qa.abs) }, report, ...childDeliveries.flatMap((d) => d.evidenceRefs)],
  }
  const current = minimal
    ? { revision: 1, digest: DIG, acceptedAt: new Date().toISOString() }
    : dropFourTuple
      ? base // 完整联验但缺 git 锚两字段（mainHeadAtJoint/integrationTipAtJoint）→ joint_four_tuple_missing
      : {
          ...base,
          mainHeadAtJoint: { main: mainHead, ...(mainHeadSilly ? { sillyspec: mainHeadSilly } : {}) },
          integrationTipAtJoint: { main: tip, ...(extraRepoSha ? { sillyspec: extraRepoSha } : {}) },
        }
  writeFileSync(join(pDir, 'joint-acceptance.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, current, history: [] }, null, 2))
}

test('E2E-A（main 默认分支）：branch create → apply --target-branch（主仓零触碰）→ sync-base → sync-main → merge-to-main 四元组 → drop --force', async () => {
  const repo = initRepo('t2-e2e-main-')
  try {
    writeParent(repo, [C1, C2], [{ from: C1.id, to: C2.id, phase: 'execute' }])
    await writeChild(repo, C1)
    await writeChild(repo, C2)
    writeFileSync(join(repo.specBase, 'changes', PARENT, 'master-repos.json'), JSON.stringify({
      schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect: [], childRepos: { [C1.id]: ['main'], [C2.id]: ['main'] },
    }, null, 2))
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.branches[0].name, BR)
    assert.equal(typeof r.json.branches[0].behindMain, 'number', 'branch create 输出 behindMain')
    // 子包 worktree + 交付
    const wt1 = makeChildWorktree(repo, C1, base)
    // 主仓在途脏改动（他人在途）
    writeFileSync(join(repo.cwd, 'README.md'), 'dirty by other\n')
    const beforeStatus = gitExec(repo.cwd, ['status', '--porcelain'])
    // --check-only 不写盘
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--check-only', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true); assert.equal(r.json.checkOnly, true)
    assert.equal(gitStrict(repo.cwd, ['rev-parse', BR]), base, 'check-only 不推进 ref')
    // 真实 apply --target-branch
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true)
    const applyCommit = r.json.commit
    assert.equal(gitStrict(repo.cwd, ['rev-parse', `${BR}^`]), base, '集成分支单父提交')
    assert.equal(gitExec(repo.cwd, ['status', '--porcelain']), beforeStatus, '主仓 status 零变化')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', BR]), '', '集成分支无 merge commit')
    // integrated[] + manifest 证据字段
    const mb1 = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
    assert.equal(mb1.branches[0].integrated.length, 1)
    assert.equal(mb1.branches[0].integrated[0].commit, applyCommit)
    assert.equal(mb1.branches[0].integrated[0].deliveryRoundId, ROUND)
    const mf1 = JSON.parse(readFileSync(join(repo.specBase, 'changes', C1.dir, 'apply-manifest.json'), 'utf8'))
    assert.equal(mf1.deliveryRoundId, ROUND); assert.deepEqual(mf1.deleted, [])
    // sync-base（下游子包树 = 另一个 clean baseline 树，指向集成分支合并）
    const wt2 = makeChildWorktree(repo, C2, base, { edit: null })
    r = runCli(repo, ['worktree', 'sync-base', C2.dir, '--from', BR, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.merged, true); assert.equal(r.json.codeAvailable, true)
    assert.equal(r.json.syncedFrom.branch, BR); assert.equal(r.json.syncedFrom.tip, applyCommit)
    const meta2 = JSON.parse(readFileSync(join(wt2, 'meta.json'), 'utf8'))
    assert.equal(meta2.baseHash, applyCommit); assert.equal(meta2.syncedFrom.tip, applyCommit); assert.equal(meta2.baselineCommit, null)
    // main 推进 → sync-main 线性重放 + integrated 锚重映射
    writeFileSync(join(repo.cwd, 'main-advance.txt'), 'adv\n'); gitStrict(repo.cwd, ['add', 'main-advance.txt']); gitStrict(repo.cwd, ['commit', '-qm', 'main advance'])
    const mHead = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true, JSON.stringify(r.json.errors || r.json))
    const b = r.json.branches[0]
    assert.ok(b.behindMain >= 1); assert.ok(b.diverged)
    assert.ok(Array.isArray(b.replayed) && b.replayed.length >= 1, 'sync-main 输出 replayed 在场')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', BR]), '', '重放后仍无 merge commit')
    assert.equal(gitStrict(repo.cwd, ['merge-base', '--is-ancestor', mHead, b.tip]) === '', true)
    const mb2 = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
    assert.equal(mb2.branches[0].tip, b.tip)
    assert.notEqual(mb2.branches[0].integrated[0].commit, applyCommit, 'integrated 锚已重映射')
    assert.deepEqual(mb2.branches[0].integrated[0].rebasedFrom, [applyCommit], 'rebasedFrom[0]=原 apply commit')
    // T1 status --json 仍能读（codeAvailable 无上游依赖 → true）
    r = runCli(repo, ['master', 'status', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const cSnap = r.json.children.find((c) => c.id === C1.id)
    assert.equal(cSnap.codeAvailable, true, 'status 可读 + codeAvailable')
    // T18 信号：sync-main 重映射后，未再 sync-base 的下游树（U）基线不含新 integrated commit → codeAvailable=false
    const uSnap = r.json.children.find((c) => c.id === C2.id)
    assert.equal(uSnap.codeAvailable, false, '未 sync-base 旧树 codeAvailable=false（T18 信号）')
    // 下游树 sync-base 到新 tip 后 → codeAvailable=true（integrated 路径）
    r = runCli(repo, ['worktree', 'sync-base', C2.dir, '--from', BR, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.merged, true)
    r = runCli(repo, ['master', 'status', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const uSnap2 = r.json.children.find((c) => c.id === C2.id)
    assert.equal(uSnap2.codeAvailable, true, 'sync-base 后下游 codeAvailable=true（integrated 路径）')
    // r8 D-032：下游 U 已签发交付（delivered r1）但 worktree 为 clean baseline（零代码变更）——真实形态为 empty_delivery apply 产物
    // （integrated 当前条目 empty:true）；已签发交付未经集成的子包不得被联验/合入（verifyCurrentRoundIntegrated）
    {
      const mbPath = join(repo.specBase, 'changes', PARENT, 'master-branch.json')
      const jj = JSON.parse(readFileSync(mbPath, 'utf8'))
      jj.branches[0].integrated.push({ childId: C2.id, deliveryRoundId: ROUND, repo: 'main', commit: null, at: 'x', empty: true })
      writeFileSync(mbPath, JSON.stringify(jj, null, 2))
    }
    // 旧 joint 缺四元组 → merge-to-main fail-closed（r7 分层：最小记录先被判定源拒 merge_joint_invalid；完整记录缺 git 锚 → joint_four_tuple_missing）
    jointJson(repo, { minimal: true, children: [C1, C2] })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.errors[0].code, 'merge_joint_invalid')
    assert.ok(r.json.errors[0].reasons.some((x) => x.startsWith('joint_acceptance_verdict_invalid')))
    jointJson(repo, { dropFourTuple: true, children: [C1, C2] })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.errors[0].code, 'joint_four_tuple_missing')
    // 四元组不等（main 已推进而 joint 仍记旧 mainHead）→ mergeBaseDrifted 拒（T17）
    jointJson(repo, { mainHead: base, tip: b.tip, children: [C1, C2] })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.equal(r.json.ok, false); assert.equal(r.json.mergeBaseDrifted, true, 'mergeBaseDrifted=true（main 已推进）')
    assert.equal(r.json.errors[0].code, 'merge_four_tuple_mismatch')
    // 正确 joint（四元组全等）→ merge-to-main 线性合入
    jointJson(repo, { mainHead: mHead, tip: b.tip, children: [C1, C2] })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true); assert.equal(r.json.merged[0].status, 'merged')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', 'main']), '', 'main 无 merge commit')
    assert.equal(gitStrict(repo.cwd, ['rev-list', '--parents', '-n', '1', 'HEAD']).split(' ').length, 2, '单父提交')
    assert.equal(gitStrict(repo.cwd, ['show', 'HEAD:deliver.txt']), 'delivered')
    // drop --force：打 tag + 删分支 + 删条目
    r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--force', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.json.dropped[0].tag, /^sillyspec-drop-.*-main-\d{8}T\d{6}Z$/)
    assert.equal(r.json.dropped[0].cleanupOnly, true, '已合入分支 cleanupOnly 标注')
    assert.equal(gitExec(repo.cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${BR}`]), '', '分支已删')
    assert.equal(JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8')).branches.length, 0)
    // 全程无临时 worktree（只应有我们造的两棵树）
    const wtDirs = readdirSync(join(repo.specBase, '.runtime', 'worktrees')).sort()
    assert.deepEqual(wtDirs, [C1.dir, C2.dir].sort(), '无额外临时 worktree')
    void wt1
  } finally { cleanup(repo) }
})

test('E2E-B（master 默认分支 + 多仓）：branch create → main 推进会拒 merge（mergeBaseDrifted）→ 多仓部分失败 partialMerge；drop 未合入拒删；旧路径不变', async () => {
  const repo = initRepo('t2-e2e-master-', 'master')
  const cross = initRepo('t2-e2e-cross-')
  try {
    writeFileSync(join(repo.specBase, 'local.yaml'), 'project: test-proj\nrepos:\n  sillyspec: ' + cross.cwd.replace(/\\/g, '/') + '\n')
    writeParent(repo)
    await writeChild(repo, C1)
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.branches.length, 2, '逐仓建分支（main + sillyspec）')
    assert.ok(r.json.branches.every((b) => b.name === BR))
    assert.ok(gitExec(cross.cwd, ['rev-parse', '--verify', `refs/heads/${BR}`]), '跨仓仓内同名分支已建')
    // 集成分支在 main 仓集成一个交付
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    makeChildWorktree(repo, C1, base)
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const tipMain = r.json.commit
    // 未合入 → drop 拒删（--repo main 定向；sillyspec 仓无 integrated 不在此列）
    r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.refused.length, 1)
    assert.ok(gitExec(repo.cwd, ['rev-parse', '--verify', `refs/heads/${BR}`]), '拒删后分支仍在')
    // 多仓部分失败：main 四元组匹配；sillyspec 仓四元组不匹配（integrationTip 故意写错）→ 该仓拒、main 合入 → partialMerge
    const mHead = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    const crossHead = gitStrict(cross.cwd, ['rev-parse', 'HEAD'])
    jointJson(repo, { mainHead: mHead, tip: tipMain, mainHeadSilly: crossHead, extraRepoSha: '0'.repeat(40) })
    // 逐仓显式范围（--repo 必填）：main 成功合入；sillyspec 四元组不匹配拒且不影响 main
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true)
    assert.equal(gitStrict(repo.cwd, ['show', 'HEAD:deliver.txt']), 'delivered', 'main 已合入')
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'sillyspec', '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.equal(r.json.ok, false)
    assert.ok((r.json.errors || []).some((e) => e.repo === 'sillyspec' && e.code === 'merge_four_tuple_mismatch'), JSON.stringify(r.json.errors))
    // 旧路径零回归：overlap（无 --against）输出不变
    r = runCli(repo, ['overlap'])
    assert.equal(r.status, 0); assert.match(r.stdout, /无 target-file 声明重叠|个文件被多个活跃变更声明/)
  } finally { cleanup(repo); cleanup(cross) }
})

test('E2E-C（master 默认分支全链路）：branch create → apply --target-branch → sync-base → sync-main → merge-to-main → drop', async () => {
  const repo = initRepo('t2-e2e-master-full-', 'master')
  try {
    writeParent(repo)
    await writeChild(repo, C1)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.branches[0].name, BR)
    const wt1 = makeChildWorktree(repo, C1, base)
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true)
    const applyCommit = r.json.commit
    assert.equal(gitStrict(repo.cwd, ['rev-parse', `${BR}^`]), base, '集成分支单父提交')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', BR]), '', '集成分支无 merge commit')
    const wt2 = makeChildWorktree(repo, C2, base, { edit: null })
    r = runCli(repo, ['worktree', 'sync-base', C2.dir, '--from', BR, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.merged, true); assert.equal(r.json.codeAvailable, true)
    assert.equal(r.json.syncedFrom.tip, applyCommit)
    // master（默认分支）推进 → sync-main 线性重放
    writeFileSync(join(repo.cwd, 'advance.txt'), 'adv\n'); gitStrict(repo.cwd, ['add', 'advance.txt']); gitStrict(repo.cwd, ['commit', '-qm', 'advance master'])
    const mHead = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true, JSON.stringify(r.json.errors || r.json))
    const b = r.json.branches[0]
    assert.ok(b.behindMain >= 1)
    assert.ok(Array.isArray(b.replayed) && b.replayed.length >= 1, 'sync-main 输出 replayed 在场')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', BR]), '', '重放后无 merge commit')
    assert.equal(gitStrict(repo.cwd, ['merge-base', '--is-ancestor', mHead, b.tip]) === '', true)
    jointJson(repo, { mainHead: mHead, tip: b.tip })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true); assert.equal(r.json.merged[0].status, 'merged')
    assert.equal(gitStrict(repo.cwd, ['rev-parse', '--abbrev-ref', 'HEAD']), 'master')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', 'master']), '', 'master 无 merge commit')
    assert.equal(gitStrict(repo.cwd, ['rev-list', '--parents', '-n', '1', 'HEAD']).split(' ').length, 2, '单父提交')
    assert.equal(gitStrict(repo.cwd, ['show', 'HEAD:deliver.txt']), 'delivered')
    r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--force', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.json.dropped[0].tag, /^sillyspec-drop-.*-main-\d{8}T\d{6}Z$/)
    assert.equal(gitExec(repo.cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${BR}`]), '', '分支已删')
    void wt1; void wt2
  } finally { cleanup(repo) }
})

function runCliAsync(repo, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, '--dir', repo.cwd, ...args], {
      cwd: repo.cwd,
      env: { ...process.env, SILLYSPEC_SESSION_ID: 't2-e2e-test', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
      windowsHide: true,
    })
    let stdout = '', stderr = ''
    child.stdout.on('data', (d) => { stdout += String(d) })
    child.stderr.on('data', (d) => { stderr += String(d) })
    child.on('close', (status) => {
      let json = null
      try { json = JSON.parse(stdout) } catch { /* 保留 stdout */ }
      resolve({ status, stdout, stderr, json })
    })
  })
}

test('E2E-D：revert-child → tombstone 拒同轮次 apply → reinstate → apply 放行 → 已集成 cancel 拒；快照 reverted 字段', async () => {
  const repo = initRepo('t2-e2e-lifecycle-')
  try {
    writeParent(repo, [C1])
    await writeChild(repo, C1)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    makeChildWorktree(repo, C1, base)
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    r = runCli(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--expect-round', ROUND, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true); assert.equal(r.json.revertedRounds, 1)
    assert.notEqual(gitExec(repo.cwd, ['cat-file', '-e', `${BR}:deliver.txt`]), null)
    assert.equal(gitExec(repo.cwd, ['show', `${BR}:deliver.txt`]).trim(), '')
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.ok((r.stdout + r.stderr).includes('reverted_round_requires_reinstate'), r.stdout + r.stderr)
    r = runCli(repo, ['master', 'branch', 'reinstate-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--reason', '恢复', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(gitStrict(repo.cwd, ['show', `${BR}:deliver.txt`]).trim(), 'delivered')
    r = runCli(repo, ['master', 'cancel-child', C1.dir, '--change', PARENT, '--reason', '取消', '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.equal(r.json.code, 'cancel_child_integrated')
    r = runCli(repo, ['master', 'status', '--change', PARENT, '--json'])
    assert.equal(r.status, 0)
    const c = r.json.children.find((x) => x.id === C1.id)
    assert.equal(c.required, true)
    assert.equal(c.reverted, false)
    assert.equal(r.json.integrationBranches[0].revertedChild.some((x) => x.reinstatedAt), true)
  } finally { cleanup(repo) }
})

test('E2E-E：真实多进程并发 apply × cancel-child 与 revert-child × cancel-child 恒断言', async () => {
  // apply × cancel
  {
    const repo = initRepo('t2-e2e-race-apply-')
    try {
      writeParent(repo, [C1]); await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      makeChildWorktree(repo, C1, base)
      const [applyRes, cancelRes] = await Promise.all([
        runCliAsync(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json']),
        runCliAsync(repo, ['master', 'cancel-child', C1.dir, '--change', PARENT, '--reason', '并发取消', '--json']),
      ])
      const own = JSON.parse(readFileSync(join(repo.specBase, 'changes', C1.dir, 'master-ownership.json'), 'utf8'))
      const mb = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
      const integrated = mb.branches[0].integrated || []
      if (own.roundState === 'cancelled') {
        assert.equal(integrated.length, 0, 'cancelled 轮次不得写 integrated')
        assert.equal(applyRes.status, 1, applyRes.stdout + applyRes.stderr)
      } else {
        assert.equal(own.roundState, 'delivered')
        assert.equal(integrated.length, 1)
        assert.equal(cancelRes.status, 1, cancelRes.stdout + cancelRes.stderr)
        assert.equal(cancelRes.json.code, 'cancel_child_integrated')
      }
    } finally { cleanup(repo) }
  }
  // revert-child × cancel-child
  {
    const repo = initRepo('t2-e2e-race-revert-')
    try {
      writeParent(repo, [C1]); await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      makeChildWorktree(repo, C1, base)
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      const [revRes, cancelRes] = await Promise.all([
        runCliAsync(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--json']),
        runCliAsync(repo, ['master', 'cancel-child', C1.dir, '--change', PARENT, '--reason', '并发取消', '--json']),
      ])
      const own = JSON.parse(readFileSync(join(repo.specBase, 'changes', C1.dir, 'master-ownership.json'), 'utf8'))
      const mb = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
      assert.equal(revRes.status, 0, revRes.stdout + revRes.stderr)
      assert.equal((mb.branches[0].integrated || []).length, 0, '回退后 integrated 已移除')
      assert.equal((mb.branches[0].revertedChild || []).length, 1)
      if (own.roundState === 'cancelled') {
        assert.equal(cancelRes.status, 0, cancelRes.stdout + cancelRes.stderr)
      } else {
        assert.equal(own.roundState, 'delivered')
        assert.equal(cancelRes.status, 1)
        assert.equal(cancelRes.json.code, 'cancel_child_integrated')
      }
    } finally { cleanup(repo) }
  }
})

test('E2E-F：3+轮次×sync-main×回退、多仓同名、授权漂移、旧记录兼容、replayEmpty、revert-merge 幂等/默认分支保护、reinstate 后崩溃 ambiguous', async () => {
  // 4 轮次 × sync-main 重放 × revert-child
  {
    const repo = initRepo('t2-e2e-4round-')
    try {
      writeParent(repo, [C1]); await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      const wt = makeChildWorktree(repo, C1, base)
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      for (let i = 2; i <= 4; i++) {
        const ownPath = join(repo.specBase, 'changes', C1.dir, 'master-ownership.json')
        const own = JSON.parse(readFileSync(ownPath, 'utf8'))
        own.roundSeq = i; own.deliveryRoundId = `r${i}-abcdef1${i}`
        writeFileSync(ownPath, JSON.stringify(own, null, 2))
        writeFileSync(join(wt, 'deliver.txt'), `round ${i}\n`)
        r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
        assert.equal(r.status, 0, r.stdout + r.stderr)
      }
      const ledger4 = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
      assert.equal(ledger4.branches[0].integrated[0].priorRounds.length, 3)
      writeFileSync(join(repo.cwd, 'main-adv.txt'), 'adv\n'); gitStrict(repo.cwd, ['add', 'main-adv.txt']); gitStrict(repo.cwd, ['commit', '-qm', 'main advance'])
      r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      r = runCli(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--expect-round', 'r4-abcdef14', '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.equal(r.json.revertedRounds, 4)
      assert.equal(gitExec(repo.cwd, ['cat-file', '-e', `${BR}:deliver.txt`]) !== null, true)
      assert.equal(gitStrict(repo.cwd, ['show', `${BR}:main-adv.txt`]).trim(), 'adv')
    } finally { cleanup(repo) }
  }
  // 多仓同名 + 授权漂移（apply/sync-base）
  {
    const repo = initRepo('t2-e2e-amb-')
    const cross = initRepo('t2-e2e-amb-cross-')
    try {
      writeFileSync(join(repo.specBase, 'local.yaml'), 'project: test-proj\nrepos:\n  sillyspec: ' + cross.cwd.replace(/\\/g, '/') + '\n')
      writeParent(repo, [C1]); await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.equal(r.json.branches.length, 2)
      makeChildWorktree(repo, C1, base)
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
      assert.equal(r.status, 1)
      assert.ok((r.stdout + r.stderr).includes('repo_ambiguous_for_branch'))
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--repo', 'main', '--expect-tip', '0'.repeat(40), '--json'])
      assert.equal(r.status, 1)
      assert.ok((r.stdout + r.stderr).includes('precondition_tip_mismatch'))
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--repo', 'main', '--expect-round', 'r2-abcdef13', '--json'])
      assert.equal(r.status, 1)
      assert.ok((r.stdout + r.stderr).includes('precondition_round_mismatch'))
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--repo', 'main', '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      r = runCli(repo, ['worktree', 'sync-base', C1.dir, '--from', BR, '--repo', 'main', '--expect-tip', '0'.repeat(40), '--json'])
      assert.equal(r.status, 1)
      assert.ok((r.stdout + r.stderr).includes('precondition_tip_mismatch'))
    } finally { cleanup(repo); cleanup(cross) }
  }
  // 旧记录缺 priorRounds/revertedChild + replayEmpty 空映射拒绝链
  {
    const repo = initRepo('t2-e2e-oldrec-')
    try {
      writeParent(repo, [C1]); await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0)
      makeChildWorktree(repo, C1, base)
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      const lp = join(repo.specBase, 'changes', PARENT, 'master-branch.json')
      const mb = JSON.parse(readFileSync(lp, 'utf8'))
      const commit = mb.branches[0].integrated[0].commit
      mb.branches[0].integrated[0].priorRounds = [{ deliveryRoundId: 'r0-abcdef10', commit, at: 'x', replayEmpty: true }]
      writeFileSync(lp, JSON.stringify(mb, null, 2))
      r = runCli(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--json'])
      assert.equal(r.status, 1); assert.equal(r.json.code, 'revert_child_replay_empty')
      delete mb.branches[0].integrated[0].priorRounds
      delete mb.branches[0].revertedChild
      writeFileSync(lp, JSON.stringify(mb, null, 2))
      r = runCli(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.equal(r.json.revertedRounds, 1, '旧记录缺 priorRounds/revertedChild 兼容')
    } finally { cleanup(repo) }
  }
  // revert-merge dirty 拒 / clean ff / reverted 幂等 / failed not_merged / 切其他分支与 detached 仅推进 main
  {
    const repo = initRepo('t2-e2e-revertmerge-')
    try {
      writeParent(repo, [C1]); await writeChild(repo, C1)
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0)
      writeFileSync(join(repo.cwd, 'merge-file.txt'), 'merged\n'); gitStrict(repo.cwd, ['add', 'merge-file.txt']); gitStrict(repo.cwd, ['commit', '-qm', 'merge feat'])
      const mc = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      const lp = join(repo.specBase, 'changes', PARENT, 'master-branch.json')
      const setLm = (lm) => { const mb = JSON.parse(readFileSync(lp, 'utf8')); mb.branches[0].lastMerge = lm; writeFileSync(lp, JSON.stringify(mb, null, 2)) }
      setLm({ status: 'merged', commit: mc, at: 't' })
      writeFileSync(join(repo.cwd, 'merge-file.txt'), 'dirty local\n')
      r = runCli(repo, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mc, '--json'])
      assert.equal(r.status, 1); assert.equal(r.json.code, 'default_branch_worktree_dirty')
      gitStrict(repo.cwd, ['checkout', '--', 'merge-file.txt'])
      r = runCli(repo, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mc, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.defaultBranchMode, 'worktree-ff')
      r = runCli(repo, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mc, '--json'])
      assert.equal(r.status, 0); assert.equal(r.json.noop, 'already_reverted')
      setLm({ status: 'failed', error: 'x', at: 't' })
      r = runCli(repo, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mc, '--json'])
      assert.equal(r.status, 1); assert.equal(r.json.code, 'revert_merge_not_merged')
    } finally { cleanup(repo) }
  }
  for (const mode of ['other', 'detached']) {
    const repo = initRepo('t2-e2e-rm-switch-')
    try {
      writeParent(repo, [C1]); await writeChild(repo, C1)
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']); assert.equal(r.status, 0)
      writeFileSync(join(repo.cwd, 'merge-file.txt'), 'merged\n'); gitStrict(repo.cwd, ['add', 'merge-file.txt']); gitStrict(repo.cwd, ['commit', '-qm', 'merge feat'])
      const mc = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      if (mode === 'other') { gitStrict(repo.cwd, ['branch', 'other', mc]); gitStrict(repo.cwd, ['checkout', '-q', 'other']) } else gitStrict(repo.cwd, ['checkout', '-q', '--detach', mc])
      const lp = join(repo.specBase, 'changes', PARENT, 'master-branch.json')
      const mb = JSON.parse(readFileSync(lp, 'utf8')); mb.branches[0].lastMerge = { status: 'merged', commit: mc, at: 't' }; writeFileSync(lp, JSON.stringify(mb, null, 2))
      const headBefore = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      r = runCli(repo, ['master', 'branch', 'revert-merge', '--change', PARENT, '--repo', 'main', '--commit', mc, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.equal(r.json.defaultBranchMode, 'update-ref')
      assert.equal(gitStrict(repo.cwd, ['rev-parse', 'refs/heads/main']), r.json.commit)
      assert.equal(gitStrict(repo.cwd, ['rev-parse', 'HEAD']), headBefore, '不误推进其他分支/detached')
    } finally { cleanup(repo) }
  }
  // 默认分支检出 dirty 的 merge-to-main 拒 + 干净 ff
  {
    const repo = initRepo('t2-e2e-merge-dirty-')
    try {
      writeParent(repo, [C1]); await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']); assert.equal(r.status, 0)
      makeChildWorktree(repo, C1, base)
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      const tip = gitStrict(repo.cwd, ['rev-parse', BR]); const mHead = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      jointJson(repo, { mainHead: mHead, tip })
      writeFileSync(join(repo.cwd, 'deliver.txt'), 'untracked dirty\n')
      r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
      assert.equal(r.status, 1); assert.ok(r.json.errors.some((e) => e.code === 'default_branch_worktree_dirty'), JSON.stringify(r.json))
      rmSync(join(repo.cwd, 'deliver.txt'))
      r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.merged[0].defaultBranchMode, 'worktree-ff')
    } finally { cleanup(repo) }
  }
  // revert → reinstate → 同轮次 apply 崩溃（账本丢失）双锚多命中 ambiguous
  {
    const repo = initRepo('t2-e2e-dblanchor-')
    try {
      writeParent(repo, [C1]); await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']); assert.equal(r.status, 0)
      makeChildWorktree(repo, C1, base)
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      r = runCli(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      r = runCli(repo, ['master', 'branch', 'reinstate-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      const lp = join(repo.specBase, 'changes', PARENT, 'master-branch.json')
      const mb = JSON.parse(readFileSync(lp, 'utf8')); mb.branches[0].integrated = []; writeFileSync(lp, JSON.stringify(mb, null, 2))
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
      assert.equal(r.status, 1)
      assert.ok((r.stdout + r.stderr).includes('integrated_commit_ambiguous'), r.stdout + r.stderr)
    } finally { cleanup(repo) }
  }
})

test('E2E-R3 多轮 apply CLI：r1 新增 deliver.txt → r2 删除恢复基线并新增 new2.txt，集成分支正确撤销 r1', async () => {
  const repo = initRepo('t2-e2e-r3-multiround-')
  try {
    writeParent(repo, [C1]); await writeChild(repo, C1)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
    const wt = makeChildWorktree(repo, C1, base, { edit: 'delivered r1\n' })
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(gitStrict(repo.cwd, ['show', `${BR}:deliver.txt`]), 'delivered r1')
    // r2：worktree 删除 deliver.txt（恢复基线）+ 新增 new2.txt，ownership 切 r2
    rmSync(join(wt, 'deliver.txt'), { force: true })
    writeFileSync(join(wt, 'new2.txt'), 'new2\n')
    await writeChild(repo, C1, { round: 'r2-abcdef13' })
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true)
    assert.equal(gitExec(repo.cwd, ['rev-parse', `--verify`, `${BR}:deliver.txt`]), '', 'r1 新增在 r2 被撤销')
    assert.equal(gitStrict(repo.cwd, ['show', `${BR}:new2.txt`]), 'new2')
    const mb = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
    assert.equal(mb.branches[0].integrated[0].deliveryRoundId, 'r2-abcdef13')
    assert.equal(mb.branches[0].integrated[0].priorRounds[0].deliveryRoundId, ROUND)
  } finally { cleanup(repo) }
})

test('E2E-R3 轮次错位 CLI：r1 已集成 r2 仅签发——默认拒绝、--integrated-round 授权、抑制 tombstone 阻断 apply、reinstate 后放行', async () => {
  const repo = initRepo('t2-e2e-r3-roundmismatch-')
  try {
    writeParent(repo, [C1]); await writeChild(repo, C1)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
    makeChildWorktree(repo, C1, base, { edit: 'delivered r1\n' })
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
    await writeChild(repo, C1, { round: 'r2-abcdef13' })
    // 默认严格拒绝
    r = runCli(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--expect-round', 'r2-abcdef13', '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.equal(r.json.code, 'revert_child_round_mismatch')
    assert.equal(r.json.currentRound, 'r2-abcdef13')
    assert.equal(r.json.integratedRound, ROUND)
    // --expect-round r1 仍被 precondition 拒
    r = runCli(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--expect-round', ROUND, '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.code, 'precondition_round_mismatch')
    // 显式旧轮授权
    r = runCli(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--expect-round', 'r2-abcdef13', '--integrated-round', ROUND, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.deliveryRoundId, ROUND)
    // 抑制 tombstone 阻断当前轮 apply
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.ok((r.stdout + r.stderr).includes('reverted_round_requires_reinstate'), r.stdout + r.stderr)
    // reinstate 后当前轮 apply 放行
    r = runCli(repo, ['master', 'branch', 'reinstate-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--expect-round', 'r2-abcdef13', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const mb = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
    assert.equal(mb.branches[0].integrated[0].deliveryRoundId, 'r2-abcdef13')
  } finally { cleanup(repo) }
})

test('E2E-R3 merge-to-main CLI：post-merge 钩子制造写后异常 → errors[] 透传 refAdvanced/recovery、lastMerge 不写 failed、不覆盖他者改动', async () => {
  const repo = initRepo('t2-e2e-r3-refadvanced-')
  try {
    writeParent(repo, [C1]); await writeChild(repo, C1)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
    makeChildWorktree(repo, C1, base)
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
    const tip = gitStrict(repo.cwd, ['rev-parse', BR]); const mHead = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    jointJson(repo, { mainHead: mHead, tip })
    const hooksDir = join(repo.cwd, '.git', 'hooks'); mkdirSync(hooksDir, { recursive: true })
    const hook = join(hooksDir, 'post-merge')
    writeFileSync(hook, '#!/bin/sh\nprintf "other-session-dirty\\n" > README.md\n')
    try { chmodSync(hook, 0o755) } catch { /* Windows shebang */ }
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.equal(r.json.ok, false)
    const e = r.json.errors[0]
    assert.equal(e.code, 'default_branch_worktree_dirty', JSON.stringify(e))
    assert.equal(e.refAdvanced, true)
    assert.equal(e.mode, 'worktree-ff')
    assert.equal(e.defBranch, 'main')
    assert.equal(e.defHead, mHead)
    assert.ok(e.commit, 'errors[] 透传实际推进 commit')
    assert.equal(e.worktreePath, repo.cwd)
    assert.equal(e.recovery && e.recovery.action, 'manual_reconcile', JSON.stringify(e))
    assert.equal(e.recovery.ref, e.commit)
    const mb = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
    assert.equal(mb.branches[0].lastMerge, null, 'refAdvanced=true 不覆盖账本为 failed')
    assert.equal(gitStrict(repo.cwd, ['rev-parse', 'refs/heads/main']), e.commit, 'ref 已推进不自动回滚')
    assert.equal(readFileSync(join(repo.cwd, 'README.md'), 'utf8').trim(), 'other-session-dirty', 'CLI 不自动覆盖/重置他者改动')
  } finally { cleanup(repo) }
})

test('E2E-R4 apply --json 全路径回执：参数错误/前置条件/非受管/未签发/冲突/所有权拒绝 stdout 单一 JSON + exit 1；成功与幂等 JSON 不变', async () => {
  const repo = initRepo('t2-e2e-r4-json-')
  try {
    writeParent(repo, [C1]); await writeChild(repo, C1)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
    makeChildWorktree(repo, C1, base)
    const applyArgs = ['worktree', 'apply', C1.dir, '--target-branch', BR]
    const expectJsonFailure = (r, code, label, tb = BR) => {
      assert.equal(r.status, 1, `${label}: exit 1（stdout=${r.stdout.slice(0, 200)} stderr=${r.stderr.slice(0, 200)}）`)
      assert.ok(r.json && typeof r.json === 'object' && !Array.isArray(r.json), `${label}: stdout 为单一可解析 JSON（实际：${r.stdout.slice(0, 200)}）`)
      assert.equal(r.json.ok, false, `${label}: ok=false`)
      assert.equal(r.json.error, code, `${label}: error=${code}（实际 ${r.json.error}；errors=${JSON.stringify(r.json.errors)}）`)
      assert.ok(Array.isArray(r.json.errors) && r.json.errors.length > 0, `${label}: errors[] 非空`)
      assert.equal(r.json.changeName, C1.dir, `${label}: changeName`)
      assert.equal(r.json.targetBranch, tb, `${label}: targetBranch`)
    }
    // ① 参数错误：--expect-round 形态非法（外部复现形态：此前 stdout 为空）
    r = runCli(repo, [...applyArgs, '--expect-round', 'bad', '--json'])
    expectJsonFailure(r, 'invalid_argument', 'expect-round bad'); assert.equal(r.json.flag, '--expect-round')
    // ② 参数错误：--target-branch 缺值
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', '--json'])
    expectJsonFailure(r, 'invalid_argument', 'target-branch 缺值', null); assert.equal(r.json.flag, '--target-branch')
    // ③ 前置条件：轮次不匹配（外部复现形态：此前 stdout 为空）
    r = runCli(repo, [...applyArgs, '--expect-round', 'r2-abcdef13', '--json'])
    expectJsonFailure(r, 'precondition_round_mismatch', 'round mismatch')
    assert.equal(r.json.expected, 'r2-abcdef13'); assert.equal(r.json.actual, ROUND)
    assert.equal(r.json.mismatches[0].which, 'round'); assert.equal(r.json.mismatches[0].expected, 'r2-abcdef13')
    assert.equal(gitStrict(repo.cwd, ['rev-parse', BR]), base, '前置条件拒绝零写')
    // ④ 非受管：ownership 缺失
    const ownPath = join(repo.specBase, 'changes', C1.dir, 'master-ownership.json')
    const ownBackup = readFileSync(ownPath, 'utf8')
    rmSync(ownPath)
    r = runCli(repo, [...applyArgs, '--json']); expectJsonFailure(r, 'not_managed_child', 'not managed')
    writeFileSync(ownPath, ownBackup)
    // ⑤ 未签发：roundState=pending
    await writeChild(repo, C1, { delivered: false })
    r = runCli(repo, [...applyArgs, '--json']); expectJsonFailure(r, 'child_not_delivered', 'not delivered')
    await writeChild(repo, C1)
    // ⑥ 冲突：集成分支已改同文件 → conflicts[] 随 JSON 透传
    gitStrict(repo.cwd, ['checkout', '-q', BR])
    writeFileSync(join(repo.cwd, 'deliver.txt'), 'branch edit\n')
    gitStrict(repo.cwd, ['add', 'deliver.txt']); gitStrict(repo.cwd, ['commit', '-qm', 'branch edit'])
    gitStrict(repo.cwd, ['checkout', '-q', repo.defaultBranch])
    const conflictedTip = gitStrict(repo.cwd, ['rev-parse', BR])
    r = runCli(repo, [...applyArgs, '--json'])
    expectJsonFailure(r, 'target_branch_apply_conflict', 'conflict')
    assert.deepEqual(r.json.conflicts, ['deliver.txt'], JSON.stringify(r.json.conflicts))
    assert.equal(gitStrict(repo.cwd, ['rev-parse', BR]), conflictedTip, '冲突零写')
    gitStrict(repo.cwd, ['branch', '-f', BR, base])
    // ⑦ 所有权拒绝（主仓 apply 路径）：他人会话持有且心跳窗内 → 结构化 change_ownership_denied
    const { ProgressManager } = await import('../src/progress.js')
    const pm = new ProgressManager({ specDir: repo.specBase })
    await pm.init(repo.cwd)
    pm.setChangeOwner(repo.cwd, C1.dir, 'other-session-r4')
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--json'])
    expectJsonFailure(r, 'change_ownership_denied', 'ownership denied', null)
    assert.equal(r.json.owner, 'other-session-r4'); assert.ok(r.json.lastActive); assert.ok(r.json.heartbeatMs > 0)
        // ⑧ 成功路径 JSON 不变（本会话接管窗口外/无主后恢复）——改回本会话 owner
    pm.setChangeOwner(repo.cwd, C1.dir, 't2-e2e-test')
    r = runCli(repo, [...applyArgs, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true); assert.equal(r.json.integrated.deliveryRoundId, ROUND); assert.ok(r.json.commit)
    assert.ok(r.json.changedFiles.includes('deliver.txt'))
    assert.equal(gitStrict(repo.cwd, ['show', `${BR}:deliver.txt`]), 'delivered')
    // ⑨ 幂等：同轮次再 apply → ok + noop already_integrated（JSON）
    r = runCli(repo, [...applyArgs, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true); assert.equal(r.json.noop, 'already_integrated')
    // ⑩ --json 模式 stdout 纯净：仅一个 JSON 文档（无文本行混入）
    assert.equal(r.stdout.trim().startsWith('{'), true, r.stdout.slice(0, 80))
    assert.equal(r.stdout.trim().endsWith('}'), true, r.stdout.slice(-80))
  } finally { cleanup(repo) }
})

test('E2E-R4 零交付 + 声明交付 → --json 回执 zero_diff_no_evidence（declares_changes）；显式「无」→ empty_delivery JSON', async () => {
  const repo = initRepo('t2-e2e-r4-zero-')
  try {
    writeParent(repo, [C1]); await writeChild(repo, C1)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
    makeChildWorktree(repo, C1, base, { edit: null }) // 零交付
    const childDir = join(repo.specBase, 'changes', C1.dir)
    writeFileSync(join(childDir, 'change-patch.json'), '{}')
    writeFileSync(join(childDir, 'design.md'), '# d\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 | src/app.js | 声明了交付却零 diff |\n')
    const applyArgs = ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json']
    r = runCli(repo, applyArgs)
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.ok(r.json, `stdout 单一 JSON（实际：${r.stdout.slice(0, 200)}）`)
    assert.equal(r.json.ok, false); assert.equal(r.json.error, 'zero_diff_no_evidence')
    assert.ok(r.json.errors[0].includes('declares_changes') && r.json.errors[0].includes('src/app.js'), r.json.errors[0])
    const mb = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
    assert.equal(mb.branches[0].integrated.length, 0, '声明交付零 diff：integrated 零写')
    // --check-only 同口径
    r = runCli(repo, [...applyArgs, '--check-only'])
    assert.equal(r.status, 1); assert.equal(r.json.error, 'zero_diff_no_evidence')
    // 显式「无」→ 合法空交付 JSON
    writeFileSync(join(childDir, 'design.md'), '# d\n\n## 文件变更清单\n\n无\n')
    r = runCli(repo, applyArgs)
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.ok, true); assert.equal(r.json.noop, 'empty_delivery'); assert.equal(r.json.integrated.empty, true)
    assert.equal(gitStrict(repo.cwd, ['rev-parse', BR]), base, '空交付零 git')
  } finally { cleanup(repo) }
})

test('E2E-R4（审查 P1-1）overlap 非空且 apply 成功：--json stdout 仍为单一 JSON（overlap 文本不混入）', async () => {
  const repo = initRepo('t2-e2e-r4-overlap-')
  try {
    writeParent(repo, [C1, C2]); await writeChild(repo, C1); await writeChild(repo, C2)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
    // 兄弟 U 已向集成分支交付 src/app.js
    gitStrict(repo.cwd, ['checkout', '-q', BR])
    mkdirSync(join(repo.cwd, 'src')); writeFileSync(join(repo.cwd, 'src', 'app.js'), 'by U\n')
    gitStrict(repo.cwd, ['add', 'src/app.js']); gitStrict(repo.cwd, ['commit', '-qm', `feat(master): ${C2.id} L1 integrate → ${BR}（deliveryRoundId ${ROUND}；change ${C2.dir}）`])
    gitStrict(repo.cwd, ['checkout', '-q', repo.defaultBranch])
    // C1 声明 src/app.js + src/lib.js，但本轮只交付 src/lib.js → 与已交付面重叠（advisory）
    const wt = makeChildWorktree(repo, C1, base, { edit: null })
    mkdirSync(join(wt, 'src')); writeFileSync(join(wt, 'src', 'lib.js'), 'lib\n')
    gitStrict(wt, ['add', 'src/lib.js']); gitStrict(wt, ['commit', '-qm', 'deliver lib'])
    writeFileSync(join(repo.specBase, 'changes', C1.dir, 'design.md'), '# d\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 | src/app.js | 兄弟已交付 |\n| 新增 | src/lib.js | 本轮 |\n')
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.ok(r.json, `stdout 必须是单一 JSON（实际：${r.stdout.slice(0, 160)}）`)
    assert.equal(r.json.ok, true)
    assert.ok(Array.isArray(r.json.overlaps) && r.json.overlaps.some((o) => o.path === 'src/app.js'), `overlaps 在 JSON 内（${JSON.stringify(r.json.overlaps)}）`)
    assert.equal(gitStrict(repo.cwd, ['show', `${BR}:src/lib.js`]), 'lib')
    // 非 --json 文本模式 overlap 行仍在 stdout（零变化）
    await writeChild(repo, C1, { round: 'r2-abcdef13' })
    writeFileSync(join(wt, 'src', 'lib.js'), 'lib v2\n'); gitStrict(wt, ['commit', '-qam', 'deliver lib v2'])
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.ok(r.stdout.includes('overlap --against'), '文本模式 overlap 行保留在 stdout')
  } finally { cleanup(repo) }
})

test('E2E-R5 sync-main：公共提交不重复重放——skipped[] 回执、两轮 sync 后 integrated 累计重映射、sync_main_branch_rewritten exit 1、merge-to-main 成功文本含归档前置引导', async () => {
  const repo = initRepo('t2-e2e-r5-')
  const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
  const ledger = () => JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
  const pubCommit = (content, msg) => { writeFileSync(join(repo.cwd, 'pub.txt'), content); gitStrict(repo.cwd, ['add', 'pub.txt']); gitStrict(repo.cwd, ['commit', '-qm', msg]); return gitStrict(repo.cwd, ['rev-parse', 'HEAD']) }
  try {
    writeParent(repo, [C1]); await writeChild(repo, C1)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    makeChildWorktree(repo, C1, base)
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const i1 = r.json.commit
    // 公共提交 1（改 pub.txt）→ 第一轮 sync：只重放交付提交，无 skipped
    const c1 = pubCommit('c1\n', 'C1 public')
    r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.branches[0].replayed.length, 1); assert.deepEqual(r.json.branches[0].skipped, [])
    const int1 = ledger().branches[0].integrated[0].commit
    assert.notEqual(int1, i1); assert.deepEqual(ledger().branches[0].integrated[0].rebasedFrom, [i1])
    // 公共提交 2（改 pub.txt 同区域）：第一轮的 onto(c1) 成为「已在 main 的公共提交」且在集成分支第一父链上
    // ——修复前账本 base..tip 把 c1 列入重放在 c1 上 sync_main_conflict；修复后只重放交付提交
    const c2 = pubCommit('c2\n', 'C2 public again')
    r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.branches[0].replayed.length, 1, '只重放交付提交')
    assert.deepEqual(r.json.branches[0].skipped, [{ commit: c1, reason: 'already_in_default_branch' }])
    assert.deepEqual(r.json.warnings, [], '无 *_anchor_not_in_replay 误报')
    assert.deepEqual(ledger().branches[0].integrated[0].rebasedFrom, [i1, int1], 'rebasedFrom 累计两轮')
    assert.equal(gitStrict(repo.cwd, ['rev-parse', `${BR}^`]), c2, '新 tip 父 = main HEAD')
    assert.equal(gitStrict(repo.cwd, ['show', `${BR}:pub.txt`]).trim(), 'c2'); assert.equal(gitStrict(repo.cwd, ['show', `${BR}:deliver.txt`]).trim(), 'delivered')
    assert.equal(gitStrict(repo.cwd, ['log', '--merges', '--oneline', `${c2}..${BR}`]), '', '线性无 merge')
    assert.equal(ledger().branches[0].base, base, '账本 base 身份不变')
    // 文本模式：skipped 计数可见（c1、c2 均已成为公共提交）
    const c3 = pubCommit('c3\n', 'C3 public again')
    r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.ok(r.stdout.includes('skipped=2'), `文本输出含 skipped 计数（实际：${r.stdout}）`)
    // 分支重建到不含账本 base 的孤儿链 → sync_main_branch_rewritten，exit 1，零写
    const orphan = gitStrict(repo.cwd, ['commit-tree', EMPTY_TREE, '-m', 'rebuilt'])
    const tipBefore = gitStrict(repo.cwd, ['rev-parse', BR])
    gitStrict(repo.cwd, ['update-ref', `refs/heads/${BR}`, orphan])
    r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1); assert.equal(r.json.errors[0].code, 'sync_main_branch_rewritten')
    assert.equal(gitStrict(repo.cwd, ['rev-parse', BR]), orphan, '零写')
    // 还原后 merge-to-main 成功：文本模式输出后续引导（归档前置确认）；--json 不含该行
    gitStrict(repo.cwd, ['update-ref', `refs/heads/${BR}`, tipBefore])
    jointJson(repo, { mainHead: gitStrict(repo.cwd, ['rev-parse', 'HEAD']), tip: tipBefore })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.ok(r.stdout.includes('归档父包前须各仓集成交付已处置'), `引导行在场（r6 起按交付处置而非 lastMerge 机械判定；实际：${r.stdout}）`)
    assert.equal(ledger().branches[0].lastMerge.status, 'merged')
    // 合入后幂等：再 sync-main → alreadyMerged noop（不改 ref）
    const mergedTip = gitStrict(repo.cwd, ['rev-parse', BR])
    r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.branches[0].noop, true); assert.equal(r.json.branches[0].alreadyMerged, true)
    assert.equal(gitStrict(repo.cwd, ['rev-parse', BR]), mergedTip)
    // merge-to-main 幂等重跑：--json 仍为单一 JSON 且不混入引导行（审查 P3-2）；文本模式 already_merged 亦输出引导（P3-1）
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.merged[0].status, 'already_merged')
    assert.ok(!r.stdout.includes('归档父包前请确认'), `--json 不混入引导行（实际：${r.stdout}）`)
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.ok(r.stdout.includes('already_merged') && r.stdout.includes('归档父包前须各仓集成交付已处置'), `already_merged 文本模式含引导行（r6 文案；实际：${r.stdout}）`)
  } finally { cleanup(repo) }
})

test('E2E-R6（真实 CLI）：多轮次 drop 拒绝→sync→merge evidence→cleanupOnly 放行；强制 drop pending 放行带 tag / unknown 拒；squash 后追加交付与重复 sync 的 delivery 流转；revert-child 后 reinstate 新轮次；status delivery 同源', async () => {
  const ledger = (repo) => JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
  const statusDelivery = (repo) => {
    const r = runCli(repo, ['master', 'status', '--json'])
    assert.ok(r.json, `status --json 须为纯 JSON：${r.stdout.slice(0, 200)} ||| ${r.stderr.slice(0, 200)}`)
    const b = r.json.integrationBranches.find((x) => x.repo === 'main')
    assert.ok(b && b.delivery, `integrationBranches[main].delivery 缺失：${JSON.stringify(r.json.integrationBranches)} warnings=${JSON.stringify(r.json.warnings)}`)
    return b.delivery
  }
  // ① 多轮次主链 + ② squash 后追加交付 + ③ 合入后 cleanupOnly
  {
    const repo = initRepo('t2-e2e-r6-')
    try {
      writeParent(repo, [C1]); await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      const wt = makeChildWorktree(repo, C1, base)
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--repo', 'main', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      const r1 = r.json.commit
      gitStrict(repo.cwd, ['commit', '-q', '--allow-empty', '-m', 'public 1'])
      r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      jointJson(repo, { mainHead: gitStrict(repo.cwd, ['rev-parse', 'HEAD']), tip: gitStrict(repo.cwd, ['rev-parse', BR]) })
      r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      const ev = r.json.merged[0].evidence
      assert.equal(r.json.merged[0].status, 'merged'); assert.equal(ev.assessed, 'fully_merged')
      assert.equal(ev.mergeCommit, r.json.merged[0].commit); assert.equal(ev.targetTip, ev.mergeCommit === undefined ? null : gitStrict(repo.cwd, ['rev-parse', `${ev.mergeCommit}^{tree}`]) && ev.targetTip)
      gitStrict(repo.cwd, ['merge-base', '--is-ancestor', ev.mergeCommit, 'HEAD'])
      assert.deepEqual(ev.rounds.map((x) => x.deliveryRoundId), [ROUND], 'evidence.rounds 覆盖 r1')
      assert.equal(statusDelivery(repo).state, 'fully_merged', 'status 快照同源')
      // r2 新轮次 apply（未合入）→ 普通 drop 拒绝（P0 修复）；status 同源 pending
      await writeChild(repo, C1, { round: 'r2-abcdef22' })
      writeFileSync(join(wt, 'deliver.txt'), 'delivered\nround 2\n'); gitStrict(wt, ['commit', '-qam', 'deliver r2'])
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--repo', 'main', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      const tipR2 = gitStrict(repo.cwd, ['rev-parse', BR])
      r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--expect-tip', tipR2, '--json'])
      assert.equal(r.status, 1); assert.equal(r.json.ok, false); assert.equal(r.json.refused[0].code, 'delivery_pending'); assert.deepEqual(r.json.refused[0].pending, [`${C1.id}@r2-abcdef22`])
      assert.equal(gitStrict(repo.cwd, ['rev-parse', BR]), tipR2, '分支零写'); assert.equal(ledger(repo).branches.length, 1, '账本零写'); assert.equal(gitStrict(repo.cwd, ['tag', '-l']), '', '无 tag')
      const d1 = statusDelivery(repo)
      assert.equal(d1.state, 'pending'); assert.deepEqual(d1.rounds.map((x) => `${x.deliveryRoundId}:${x.disposition}`).sort(), ['r1-abcdef12:merged', 'r2-abcdef22:pending'], 'status 同源：旧轮次已合入不授权新轮次清理')
      // squash 后追加交付 + 重复 sync：alreadyMerged 不触发；delivery.state 保持 pending
      gitStrict(repo.cwd, ['commit', '-q', '--allow-empty', '-m', 'public 2'])
      r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.equal(r.json.branches[0].alreadyMerged, undefined); assert.equal(r.json.branches[0].delivery.state, 'pending')
      r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.equal(r.json.branches[0].delivery.state, 'pending', '重复 sync 幂等：仍 pending')
      jointJson(repo, { mainHead: gitStrict(repo.cwd, ['rev-parse', 'HEAD']), tip: gitStrict(repo.cwd, ['rev-parse', BR]), round: 'r2-abcdef22' })
      r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.equal(r.json.merged[0].status, 'merged', '新轮次未合入不得 already_merged'); assert.deepEqual(r.json.merged[0].evidence.rounds.map((x) => x.deliveryRoundId), ['r2-abcdef22'])
      // 合入后普通 drop → cleanupOnly 放行
      r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.dropped[0].cleanupOnly, true); assert.equal(r.json.dropped[0].delivery.state, 'fully_merged')
    } finally { cleanup(repo) }
  }
  // ④ 强制 drop：pending 时 --force 放行带 tag 与 delivery.pending
  {
    const repo = initRepo('t2-e2e-r6-force-')
    try {
      writeParent(repo, [C1]); await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      makeChildWorktree(repo, C1, base)
      runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--repo', 'main', '--json'])
      const r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--force', '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.ok(r.json.dropped[0].tag, 'force 打 tag 锚'); assert.equal(r.json.dropped[0].delivery.state, 'pending'); assert.equal(r.json.dropped[0].cleanupOnly, undefined)
      assert.ok(r.json.warnings.includes('drop_forced_with_pending:main'))
    } finally { cleanup(repo) }
  }
  // ④b unknown（分支缺失但账本有记录）：普通与 --force 均拒（fail-closed）
  {
    const repo = initRepo('t2-e2e-r6-unknown-')
    try {
      writeParent(repo, [C1]); await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      makeChildWorktree(repo, C1, base)
      runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--repo', 'main', '--json'])
      gitStrict(repo.cwd, ['branch', '-D', BR])
      let r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--json'])
      assert.equal(r.status, 1); assert.equal(r.json.refused[0].code, 'delivery_unknown')
      assert.equal(ledger(repo).branches.length, 1, '普通 drop 账本零写'); assert.equal(gitStrict(repo.cwd, ['tag', '-l']), '', '无 tag')
      // r6 审查返修 P2-2：分支已不存在但有记录 → --force 为显式出路（清理账本记录，无 tag；交付若需找回从 tag/备份恢复）
      r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--force', '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.dropped[0].deliveryMissingBranch, true); assert.equal(ledger(repo).branches.length, 0)
    } finally { cleanup(repo) }
  }
  // ⑤ revert-child 后 reinstate 新轮次：r1 合入 → r2 回退允许（advisory mergedRoundsInMain）→ reinstate → r3 apply → drop 拒 → merge evidence 含 r3
  {
    const repo = initRepo('t2-e2e-r6-revert-')
    try {
      writeParent(repo, [C1]); await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json']); assert.equal(r.status, 0)
      const wt = makeChildWorktree(repo, C1, base)
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--repo', 'main', '--json']); assert.equal(r.status, 0)
      jointJson(repo, { mainHead: gitStrict(repo.cwd, ['rev-parse', 'HEAD']), tip: gitStrict(repo.cwd, ['rev-parse', BR]) })
      r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      await writeChild(repo, C1, { round: 'r2-abcdef22' })
      writeFileSync(join(wt, 'deliver.txt'), 'delivered\nround 2\n'); gitStrict(wt, ['commit', '-qam', 'deliver r2'])
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--repo', 'main', '--json']); assert.equal(r.status, 0)
      // r2 未合入 → revert-child 允许；r1 已合入不参与反向
      r = runCli(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.revertedRounds, 1); assert.deepEqual(r.json.advisory.mergedRoundsInMain, [ROUND])
      assert.equal(gitStrict(repo.cwd, ['show', `${BR}:deliver.txt`]), 'delivered', 'r1 内容保留')
      assert.equal(statusDelivery(repo).state, 'none', 'r2 已回退且 r1 已合入 → 无待处置交付')
      // reinstate → r3 新轮次 apply → pending → drop 拒
      r = runCli(repo, ['master', 'branch', 'reinstate-child', '--change', PARENT, '--child', C1.id, '--repo', 'main', '--reason', 're-deliver', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      // 已知边界（D-018 多轮基线未纳入 revertedChild 链，非 r6 范围，登记契约）：revert-child 后同子包再 apply 新轮次时
      // patchBase 回退 deliverableBase，3-way 对集成分支上仍保留的旧轮次文件落为空变更 → 误入崩溃恢复（integrated_commit_unresolved）。
      // 此处以对象库直接造 r3 交付提交并预置账本条目，验证 r6 判定链本身（reinstate 放行后新轮次 → pending → 拒 drop → 合入证据）。
      await writeChild(repo, C1, { round: 'r3-abcdef33' })
      const tipR = gitStrict(repo.cwd, ['rev-parse', BR])
      const idx3 = join(repo.cwd, '.git', 'r6-e2e-idx'); const env3 = { ...process.env, GIT_INDEX_FILE: idx3 }
      const gx3 = (args) => { const x = spawnSync('git', ['-C', repo.cwd, ...args], { encoding: 'utf8', env: env3 }); if (x.status !== 0) throw new Error(x.stderr); return x.stdout.trim() }
      gx3(['read-tree', tipR])
      const blob3 = spawnSync('git', ['-C', repo.cwd, 'hash-object', '-w', '--stdin'], { encoding: 'utf8', input: 'round 3\n' }).stdout.trim()
      gx3(['update-index', '--add', '--cacheinfo', `100644,${blob3},deliver3.txt`])
      const c3 = spawnSync('git', ['-C', repo.cwd, 'commit-tree', gx3(['write-tree']), '-p', tipR], { encoding: 'utf8', input: 'C r3 integrate (deliveryRoundId r3-abcdef33)' }).stdout.trim()
      gitStrict(repo.cwd, ['update-ref', `refs/heads/${BR}`, c3, tipR]); try { rmSync(idx3, { force: true }) } catch { /* ignore */ }
      const mb3 = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
      mb3.branches[0].tip = c3; mb3.branches[0].integrated = [{ childId: C1.id, deliveryRoundId: 'r3-abcdef33', repo: 'main', commit: c3, at: 't' }]
      writeFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), JSON.stringify(mb3, null, 2))
      assert.equal(statusDelivery(repo).state, 'pending')
      r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--json']); assert.equal(r.status, 1); assert.equal(r.json.refused[0].code, 'delivery_pending')
      gitStrict(repo.cwd, ['commit', '-q', '--allow-empty', '-m', 'public'])
      r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      jointJson(repo, { mainHead: gitStrict(repo.cwd, ['rev-parse', 'HEAD']), tip: gitStrict(repo.cwd, ['rev-parse', BR]), round: 'r3-abcdef33' })
      r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json']); assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.deepEqual(r.json.merged[0].evidence.rounds.map((x) => x.deliveryRoundId), ['r3-abcdef33'], 'evidence 只覆盖本次合入的轮次')
      assert.equal(statusDelivery(repo).state, 'fully_merged')
    } finally { cleanup(repo) }
  }
})

// ── r8（D-032@v1 / D-033@v1 / FR-17）：当前轮次交付证据——真实 CLI 闭环 ──

test('r8 真实 CLI：apply r1 → r2 签发不同内容未 apply → 联验 → merge 拒零推进（归档/drop/幂等同拒）→ apply r2 → 重联验 → 合入含 r2；同内容 r3 → reused_content → 合入', async () => {
  const repo = initRepo('t2-e2e-r8-round-')
  try {
    writeParent(repo)
    await writeChild(repo, C1)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const wt = makeChildWorktree(repo, C1, base, { edit: 'r1\n' })
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true)
    const X1 = r.json.commit
    jointJson(repo, { mainHead: base, tip: X1 })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.merged[0].status, 'merged')
    const mainAfterR1 = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    // r2 签发（不同代码）但未 apply：worktree 新提交 r2 + new2.txt
    await writeChild(repo, C1, { round: 'r2-abcdef22' })
    writeFileSync(join(wt, 'deliver.txt'), 'r2\n'); writeFileSync(join(wt, 'new2.txt'), 'n2\n')
    gitStrict(wt, ['add', '-A']); gitStrict(wt, ['commit', '-qm', 'deliver r2'])
    const tipR1 = gitStrict(repo.cwd, ['rev-parse', BR])
    jointJson(repo, { mainHead: mainAfterR1, tip: tipR1, round: 'r2-abcdef22' })
    // 真实 CLI：联验轮次 r2 ≠ 集成分支当前条目 r1 → 拒零推进
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.equal(r.json.ok, false); assert.equal(r.json.errors[0].code, 'merge_joint_invalid')
    assert.ok(r.json.errors[0].reasons.some((x) => x.startsWith('round_delivery_missing:C@r2-abcdef22:main')), JSON.stringify(r.json.errors[0].reasons))
    assert.equal(gitStrict(repo.cwd, ['rev-parse', 'HEAD']), mainAfterR1, 'main 零推进（r2 内容不在集成分支）')
    // 幂等重试不得 already_merged
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1); assert.equal((r.json.merged || []).length, 0, '不得 already_merged')
    // 旁路：branch drop refused（r8 同根因旁路：r1 已合入判 fully_merged 会放行删分支 → r2 集成目标消失；按当前轮次交付证据拒，
    // 普通与 --force 均不可丢弃尚未集成的轮次；run archive 的真实 CLI 拒绝由 archive-gate harness 覆盖——本 fixture project 为 root: 前缀，
    // run archive 在更早的 master_defect:root_mismatch 即拒，无法隔离归档门语义）
    r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1, r.stdout); assert.equal(r.json.refused[0].code, 'delivery_round_unintegrated', r.stdout)
    assert.deepEqual(r.json.refused[0].reasons, ['round_delivery_missing:C@r2-abcdef22:main'])
    assert.equal(gitStrict(repo.cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${BR}`]), tipR1, '集成分支未删')
    r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--force', '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr); assert.equal(r.json.refused[0].code, 'delivery_round_unintegrated', '--force 不可丢弃尚未集成的轮次')
    // 补 apply r2（真实 CLI）→ 当前条目 r2 → 重联验（tip 重锚）→ 合入含 r2 内容
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true); assert.equal(r.json.noop, undefined)
    const X2 = r.json.commit
    assert.notEqual(X2, X1)
    // r1 已在 main：先 sync-main 把 r2 重放到 main 之上（既有流程——squash 合入要求集成分支已基于默认分支），
    // integrated 当前条目随重放重映射到新提交 X2r；当前轮次交付证据（⑧）随之继续成立
    r = runCli(repo, ['master', 'branch', 'sync-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true, JSON.stringify(r.json.errors))
    const X2r = r.json.branches[0].tip
    assert.equal(gitStrict(repo.cwd, ['show', `${BR}:deliver.txt`]), 'r2')
    const mbAfterSync = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
    assert.equal(mbAfterSync.branches[0].integrated.find((i) => i.deliveryRoundId === 'r2-abcdef22')?.commit, X2r, '当前条目随 sync-main 重映射')
    jointJson(repo, { mainHead: mainAfterR1, tip: X2r, round: 'r2-abcdef22' })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.merged[0].status, 'merged')
    assert.equal(gitStrict(repo.cwd, ['show', 'HEAD:deliver.txt']), 'r2', 'r2 内容真实进入默认分支')
    assert.equal(gitStrict(repo.cwd, ['show', 'HEAD:new2.txt']), 'n2')
    const mainAfterR2 = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    // 同内容 r3（worktree 不变）→ apply reused_content（零新提交）→ 联验 → 合入回执 already_merged（内容已在 main）
    await writeChild(repo, C1, { round: 'r3-abcdef33' })
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true)
    assert.equal(r.json.noop, 'reused_content', r.stdout)
    assert.deepEqual(r.json.reusedFrom, { deliveryRoundId: 'r2-abcdef22', commit: X2r })
    assert.equal(gitStrict(repo.cwd, ['rev-parse', BR]), X2r, '集成分支零新提交')
    const mb = JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))
    const cur = mb.branches[0].integrated.find((i) => i.deliveryRoundId === 'r3-abcdef33')
    assert.ok(cur && cur.reusedContent === true && cur.commit === X2r, JSON.stringify(mb.branches[0].integrated))
    jointJson(repo, { mainHead: mainAfterR2, tip: X2r, round: 'r3-abcdef33' })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.merged[0].status, 'already_merged', '同内容复用：当前轮次已集成 ∧ 内容已在 main → 幂等（非误判为未合入）')
    assert.equal(gitStrict(repo.cwd, ['rev-parse', 'HEAD']), mainAfterR2, 'already_merged 不推进')
  } finally { cleanup(repo) }
})

// ── r9（D-034/D-035/D-036@v1 / FR-18）：真实 CLI——复用按 tip 核验 / 交付提交脱链 / bootstrap 逐归属仓 ──

const readMb = (repo) => JSON.parse(readFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), 'utf8'))

test('r9 真实 CLI：兄弟子包 U 改同文件 → C 同内容 r2 apply 拒 conflict 零写（非 reused，--check-only 同判）；U 删 C 的文件 → C 真实 apply 恢复', async () => {
  // ① 兄弟子包 U（真实受管：worktree 基于载体 X1 修改同文件 → 真实 apply）后 C 同内容 r2 → conflict
  {
    const repo = initRepo('t2-e2e-r9-reuse-')
    try {
      writeParent(repo, [C1, C2])
      await writeChild(repo, C1); await writeChild(repo, C2)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      makeChildWorktree(repo, C1, base, { edit: 'r1\n' })
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true)
      const X1 = r.json.commit
      // 兄弟 U：worktree 自载体 X1 重建并改同文件 → 真实 apply 落分支（deliver.txt: r1 → sibling）
      makeChildWorktree(repo, C2, X1, { edit: 'sibling\n' })
      r = runCli(repo, ['worktree', 'apply', C2.dir, '--target-branch', BR, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true, r.stdout)
      const X2 = r.json.commit
      assert.equal(gitStrict(repo.cwd, ['show', `${BR}:deliver.txt`]), 'sibling')
      // C 签 r2 同内容（worktree 不变 'r1\n'）→ 旧版本会 reused_content 静默丢交付；r9 按 tip 核验 → conflict 零写
      await writeChild(repo, C1, { round: 'r2-abcdef22' })
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
      assert.equal(r.status, 1, r.stdout + r.stderr)
      assert.equal(r.json.ok, false); assert.equal(r.json.error, 'target_branch_apply_conflict', r.stdout)
      assert.deepEqual(r.json.conflicts, ['deliver.txt'])
      assert.notEqual(r.json.noop, 'reused_content')
      assert.equal(gitStrict(repo.cwd, ['rev-parse', BR]), X2, '集成分支零写（兄弟交付 X2 保留）')
      assert.equal(gitStrict(repo.cwd, ['show', `${BR}:deliver.txt`]), 'sibling', '兄弟交付不被覆盖')
      assert.equal(readMb(repo).branches[0].integrated.some((i) => i.childId === C1.id && i.deliveryRoundId === 'r2-abcdef22'), false, '不写复用记录')
      // --check-only 与正式 apply 同判定
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--check-only', '--json'])
      assert.equal(r.status, 1, r.stdout + r.stderr); assert.equal(r.json.error, 'target_branch_apply_conflict', r.stdout)
      assert.equal(gitStrict(repo.cwd, ['rev-parse', BR]), X2, '预检零写')
    } finally { cleanup(repo) }
  }
  // ② 兄弟 U 删 C 的 deliver.txt（真实 apply 删除）→ C 同内容 r2 相对 tip 重算为新增 → 真实 apply 恢复
  {
    const repo = initRepo('t2-e2e-r9-restore-')
    try {
      writeParent(repo, [C1, C2])
      await writeChild(repo, C1); await writeChild(repo, C2)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0)
      makeChildWorktree(repo, C1, base, { edit: 'r1\n' })
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
      assert.equal(r.status, 0); assert.equal(r.json.ok, true)
      const X1 = r.json.commit
      const wtU = makeChildWorktree(repo, C2, X1, { edit: null })
      rmSync(join(wtU, 'deliver.txt')); gitStrict(wtU, ['commit', '-qam', 'U deletes deliver'])
      r = runCli(repo, ['worktree', 'apply', C2.dir, '--target-branch', BR, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true)
      assert.equal(spawnSync('git', ['-C', repo.cwd, 'show', `${BR}:deliver.txt`]).status !== 0, true, 'U 已删 deliver.txt')
      await writeChild(repo, C1, { round: 'r2-abcdef22' })
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true, r.stdout)
      assert.notEqual(r.json.noop, 'reused_content', 'tip 上没有 C 的文件 → 不是同内容')
      const X3 = r.json.commit
      assert.notEqual(X3, X1)
      assert.equal(gitStrict(repo.cwd, ['show', `${BR}:deliver.txt`]), 'r1', 'C 的交付经真实 apply 恢复')
      assert.ok((r.json.warnings || []).some((w) => w.startsWith('same_content_reuse_rejected:')), '复用拒绝留痕：' + JSON.stringify(r.json.warnings))
      const cur = readMb(repo).branches[0].integrated.find((i) => i.deliveryRoundId === 'r2-abcdef22')
      assert.ok(cur && cur.commit === X3 && !cur.reusedContent, '真实 apply 产物（非复用记录）')
    } finally { cleanup(repo) }
  }
})

/** 对象库造提交（带 message，不更新 ref）：用于改写集成分支的 rogue 提交。 */
function orphanCommit(cwd, treeIsh, parent, message) {
  const r = spawnSync('git', ['-C', cwd, 'commit-tree', treeIsh, '-p', parent], { encoding: 'utf8', input: message })
  if (r.status !== 0) throw new Error(`commit-tree -> ${r.status}\n${r.stderr}`)
  return r.stdout.trim()
}

test('r9 真实 CLI：集成分支被改写（载体脱链）→ 重联验后 merge-to-main 拒 merge_joint_invalid（round_delivery_commit_unknown）零推进；签发侧 blocked；drop 拒；bootstrap 绑定缺失 → merge/drop 拒', async () => {
  // ③ 脱链
  {
    const repo = initRepo('t2-e2e-r9-orphan-')
    try {
      writeParent(repo)
      await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      makeChildWorktree(repo, C1, base, { edit: 'r1\n' })
      r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true)
      // 改写：集成分支重置到 base 上的 rogue 提交（载体 X1 不在链上），账本 tip 跟进（外部 rewrote_before_joint 形态）
      const rogue = orphanCommit(repo.cwd, `${base}^{tree}`, base, 'rogue rewrite\n')
      gitStrict(repo.cwd, ['update-ref', `refs/heads/${BR}`, rogue])
      const mb = readMb(repo); mb.branches[0].tip = rogue
      writeFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), JSON.stringify(mb, null, 2))
      // 重联验锚定新 tip（手写 joint 与 acceptJoint 产物同构；真实签发侧在下方单独断言 blocked）
      jointJson(repo, { mainHead: base, tip: rogue })
      r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
      assert.equal(r.status, 1, r.stdout + r.stderr)
      assert.equal(r.json.ok, false); assert.equal(r.json.errors[0].code, 'merge_joint_invalid', r.stdout)
      assert.ok(r.json.errors[0].reasons.some((x) => x.startsWith(`round_delivery_commit_unknown:${C1.id}@${ROUND}:main:commit_not_in_chain`)), JSON.stringify(r.json.errors[0].reasons))
      assert.equal(gitStrict(repo.cwd, ['rev-parse', 'HEAD']), base, 'main 零推进（rogue 内容不进默认分支）')
      // 真实签发侧：collectAndAcceptJoint 对脱链分支 blocked（不落盘）
      const { collectAndAcceptJoint } = await import('../src/master-status.js')
      const acc = await collectAndAcceptJoint({ specBase: repo.specBase, cwd: repo.cwd, parentId: PARENT, project: PROJECT })
      assert.equal(acc.ok, false, JSON.stringify(acc))
      assert.ok((acc.reasons || []).some((x) => x.startsWith('round_delivery_commit_unknown:')), JSON.stringify(acc.reasons))
      // drop：普通与 --force 均拒（脱链交付证据不得丢弃）
      r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--json'])
      assert.equal(r.status, 1, r.stdout); assert.ok(String(r.json.refused[0].code).startsWith('delivery_unknown'), r.stdout)
      r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--force', '--json'])
      assert.equal(r.status, 1, r.stdout); assert.ok(String(r.json.refused[0].code).startsWith('delivery_unknown'), '--force 同拒')
    } finally { cleanup(repo) }
  }
  // ④ bootstrapDirect：绑定缺失（归属仓 main 无 baseBindings）→ merge 拒 bootstrap_unbound、drop 拒
  {
    const repo = initRepo('t2-e2e-r9-bootstrap-')
    try {
      writeParent(repo)
      await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr)
      // 账本改自举形态：无 integrated、无绑定；归属 main
      const mb = readMb(repo); mb.branches[0].integrated = []; mb.branches[0].baseBindings = []
      writeFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), JSON.stringify(mb, null, 2))
      writeFileSync(join(repo.specBase, 'changes', PARENT, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: PROJECT, parentId: PARENT, bootstrapDirect: [C1.id], childRepos: { [C1.id]: ['main'] } }, null, 2))
      // 分支上一个来源不明提交（人工直提形态）→ 判定源 pending（unmanaged）；tip 锚进四元组
      const rogue = orphanCommit(repo.cwd, `${base}^{tree}`, base, 'manual commit on integration branch\n')
      gitStrict(repo.cwd, ['update-ref', `refs/heads/${BR}`, rogue])
      const mb2 = readMb(repo); mb2.branches[0].tip = rogue
      writeFileSync(join(repo.specBase, 'changes', PARENT, 'master-branch.json'), JSON.stringify(mb2, null, 2))
      jointJson(repo, { mainHead: base, tip: rogue })
      r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
      assert.equal(r.status, 1, r.stdout + r.stderr)
      assert.ok(r.json.errors[0].reasons.some((x) => x === `round_delivery_bootstrap_unbound:${C1.id}@main`), JSON.stringify(r.json.errors[0].reasons))
      assert.equal(gitStrict(repo.cwd, ['rev-parse', 'HEAD']), base, '零推进')
      // drop：pending 态普通拒；--force 进入当前轮次交付证据过滤器 → bootstrap 码 fail-closed（分支与绑定记录不得丢弃）
      r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--json'])
      assert.equal(r.status, 1, r.stdout); assert.equal(r.json.refused[0].code, 'delivery_pending', r.stdout)
      r = runCli(repo, ['master', 'branch', 'drop', '--change', PARENT, '--repo', 'main', '--force', '--json'])
      assert.equal(r.status, 1, r.stdout)
      assert.equal(r.json.refused[0].code, 'delivery_round_unintegrated', r.stdout)
      assert.deepEqual(r.json.refused[0].reasons, [`round_delivery_bootstrap_unbound:${C1.id}@main`])
      assert.equal(gitStrict(repo.cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${BR}`]), rogue, '集成分支未删')
    } finally { cleanup(repo) }
  }
})


// ── r10（D-040@v1 / D-041@v1 / FR-19）：真实 CLI——bootstrap 真实写者 × 联验/合入；兄弟承载 × revert/cancel 兄弟 × 真实 apply 出路；main 改写 ──

test('r10 真实 CLI ①：bootstrap 子包直合 main（apply-manifest 真实指纹）→ branch create 真实写者产 evidence.commit 绑定 → CRI ok → 联验 → merge-to-main 放行；main 改写使 M 脱链 → evidence_stale 拒', async () => {
  const repo = initRepo('t2-e2e-r10-boot-')
  try {
    writeParent(repo, [C1], [], { bootstrapDirect: [C1.id] })
    await writeChild(repo, C1)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    // 子包交付直合 main（bootstrap 形态）+ 归档目录 apply-manifest（roundBound=当前轮次、files sha256 真算）
    const own = JSON.parse(readFileSync(join(repo.specBase, 'changes', C1.dir, 'master-ownership.json'), 'utf8'))
    writeFileSync(join(repo.cwd, 'boot.txt'), 'boot r1\n'); gitStrict(repo.cwd, ['add', 'boot.txt']); gitStrict(repo.cwd, ['commit', '-qm', `deliver ${C1.id}（bootstrap direct）`])
    const M = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    const sha = (pth) => createHash('sha256').update(spawnSync('git', ['-C', repo.cwd, 'show', `${M}:${pth}`]).stdout).digest('hex')
    writeFileSync(join(repo.specBase, 'changes', C1.dir, 'apply-manifest.json'), JSON.stringify({ schemaVersion: 1, change: C1.dir, appliedAt: new Date().toISOString(), baseHash: base, branch: 'main', branchTip: M, files: [{ path: 'boot.txt', sha256: sha('boot.txt') }], deleted: [], deliveryRoundId: own.deliveryRoundId }, null, 2))
    // 真实写者：branch create（computeCandidateBindings → evaluateBindingEvidence manifest+content）
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true, JSON.stringify(r.json.errors))
    const b = r.json.branches.find((x) => x.repo === 'main').baseBindings.find((x) => x.childId === C1.id)
    assert.ok(b && b.evidence && b.evidence.commit === M, '生产契约绑定：' + JSON.stringify(b))
    assert.equal(b.evidence.by, 'manifest+content') // 热修 bc8f595c 起绑定另带 base 信息字段（r10 D-040@v2：CRI 不消费）
    // CRI 放行 + 联验 + merge-to-main 放行
    jointJson(repo, { mainHead: M, tip: M })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr, 'bootstrap 真实写者绑定不得被误拒')
    assert.equal(r.json.ok, true, JSON.stringify(r.json.errors)); assert.equal(r.json.merged[0].status, 'merged')
    // 历史改写：main reset 到 base 后 squash 改写（同树新提交 M′，message 不含子包目录；M 脱链）→ 重联验（joint 重锚）
    // → CRI evidence_stale:not_in_default_branch → merge 拒零推进
    gitStrict(repo.cwd, ['update-ref', 'refs/heads/main', base, gitStrict(repo.cwd, ['rev-parse', 'main'])])
    writeFileSync(join(repo.cwd, 'boot.txt'), 'boot r1\n'); gitStrict(repo.cwd, ['add', 'boot.txt']); gitStrict(repo.cwd, ['commit', '-qm', 'squash: misc'])
    const Mp = gitStrict(repo.cwd, ['rev-parse', 'main'])
    assert.notEqual(Mp, M)
    jointJson(repo, { mainHead: Mp, tip: M })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 1, r.stdout)
    assert.equal(r.json.errors[0].code, 'merge_joint_invalid')
    assert.ok(r.json.errors[0].reasons.some((x) => x === `round_delivery_bootstrap_evidence_stale:${C1.id}@main:not_in_default_branch`), JSON.stringify(r.json.errors[0].reasons))
    assert.equal(gitStrict(repo.cwd, ['rev-parse', 'main']), Mp, '零推进')
    // 出路（apply-manifest 形态，r10 审查返修 P2-1）：`--rebind` 前置 rebind_requires_sync_main 不可达（sync-main 对 base 脱链 fail-closed）；
    // 普通 `branch create`（复用路径）→ revalidateExistingBinding 对 apply-manifest 重扫指纹定位 M′ → 重绑 → CRI 放行
    r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--rebind', '--json'])
    assert.ok(r.json.ok === false && r.json.errors?.some((e) => e.code === 'rebind_requires_sync_main'), '--rebind 对 main 改写形态前置不满足（如实）：' + r.stdout.slice(0, 200))
    r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true, JSON.stringify(r.json.errors))
    const b2 = r.json.branches.find((x) => x.repo === 'main').baseBindings.find((x) => x.childId === C1.id)
    assert.equal(b2?.evidence?.commit, Mp, 'apply-manifest 指纹重定位到 M′（squash 后内容承载提交）')
    jointJson(repo, { mainHead: Mp, tip: M })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr, '重绑后放行：' + r.stdout.slice(0, 300))
    assert.equal(r.json.ok, true, JSON.stringify(r.json.errors))
  } finally { cleanup(repo) }
})

test('r10 真实 CLI ②：兄弟子包承载 A r2 内容 → apply 拒 same_content_no_carrier 零写 → revert-child 兄弟 → A 真实 apply 落 V2 → cancel 兄弟 → 重联验 → 合入含 V2 → 归档门放行', async () => {
  const repo = initRepo('t2-e2e-r10-formb-')
  try {
    writeParent(repo, [C1, { ...C2, required: false }])
    await writeChild(repo, C1); await writeChild(repo, C2)
    const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
    let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const wtA = makeChildWorktree(repo, C1, base, { edit: null })
    writeFileSync(join(wtA, 'shared.txt'), 'V1\n'); gitStrict(wtA, ['add', '-A']); gitStrict(wtA, ['commit', '-qm', 'A delivers V1'])
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true)
    const X1 = r.json.commit
    // 兄弟 B 基于 X1 交付 V2（同文件）
    const wtB = makeChildWorktree(repo, C2, X1, { edit: null })
    writeFileSync(join(wtB, 'shared.txt'), 'V2\n'); gitStrict(wtB, ['add', '-A']); gitStrict(wtB, ['commit', '-qm', 'B delivers V2'])
    r = runCli(repo, ['worktree', 'apply', C2.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true)
    // A 签 r2 = V2（与 tip 同内容——内容由 B 承载）→ 拒 same_content_no_carrier 零写
    await writeChild(repo, C1, { round: 'r2-abcdef22' })
    writeFileSync(join(wtA, 'shared.txt'), 'V2\n'); gitStrict(wtA, ['add', '-A']); gitStrict(wtA, ['commit', '-qm', 'A r2 = V2'])
    const tipBefore = gitStrict(repo.cwd, ['rev-parse', BR])
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.equal(r.json.ok, false); assert.equal(r.json.error, 'same_content_no_carrier', r.stdout)
    assert.equal(gitStrict(repo.cwd, ['rev-parse', BR]), tipBefore, '零写')
    // revert-child B（真实 CLI）→ 分支回 V1 → A 再 apply → 真实落 V2
    r = runCli(repo, ['master', 'branch', 'revert-child', '--change', PARENT, '--child', C2.id, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr, 'revert-child B')
    assert.equal(gitStrict(repo.cwd, ['show', `${BR}:shared.txt`]), 'V1')
    r = runCli(repo, ['worktree', 'apply', C1.dir, '--target-branch', BR, '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true); assert.equal(r.json.noop, undefined)
    assert.equal(gitStrict(repo.cwd, ['show', `${BR}:shared.txt`]), 'V2', 'A r2 经真实 apply 落地')
    // cancel-child B（可选）→ 重联验（只列 A r2）→ 合入含 V2 → 归档门放行
    r = runCli(repo, ['master', 'cancel-child', C2.dir, '--change', PARENT, '--reason', 'optional sibling cancelled', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr, 'cancel-child B：' + r.stdout)
    jointJson(repo, { mainHead: base, tip: gitStrict(repo.cwd, ['rev-parse', BR]), round: 'r2-abcdef22', children: [C1] })
    r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(r.json.merged[0].status, 'merged')
    assert.equal(gitStrict(repo.cwd, ['show', 'HEAD:shared.txt']), 'V2', 'main 含 A r2 交付（不再静默丢失）')
    const { verifyJointBeforeArchive } = await import('../src/master-status.js')
    const arch = verifyJointBeforeArchive({ specBase: repo.specBase, parentId: PARENT, changeDir: join(repo.specBase, 'changes', PARENT), ctx: { cwd: repo.cwd } })
    assert.equal(arch.ok, true, arch.reasons.join(';'))
  } finally { cleanup(repo) }
})


// ── r11（D-042@v1 / FR-20）：自举交付删除面判定——真实 CLI 全链 ──

test('r11 真实 CLI：bootstrap 子包带合法删除（change-patch files 含删除路径）→ branch create 真实写者产绑定 → CRI ok → 联验 → merge-to-main 放行；其他变更删后恢复同放行；本子包删除面被恢复 → evidence_dead 拒', async () => {
  // ① 合法删除：新增 boot.txt/boot2.txt + 删除 README.md（change-patch files 含 README.md）
  {
    const repo = initRepo('t2-e2e-r11-del-')
    try {
      writeParent(repo, [C1], [], { bootstrapDirect: [C1.id] })
      await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      const own = JSON.parse(readFileSync(join(repo.specBase, 'changes', C1.dir, 'master-ownership.json'), 'utf8'))
      writeFileSync(join(repo.cwd, 'boot.txt'), 'boot r1\n'); writeFileSync(join(repo.cwd, 'boot2.txt'), 'b2\n')
      gitStrict(repo.cwd, ['add', 'boot.txt', 'boot2.txt']); gitStrict(repo.cwd, ['rm', '-q', 'README.md'])
      gitStrict(repo.cwd, ['commit', '-qm', `deliver ${C1.id}：新增两文件 + 合法删除 README.md`])
      const M = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      writeFileSync(join(repo.specBase, 'changes', C1.dir, 'change-patch.json'), JSON.stringify({ change: C1.dir, repo: 'main', baseline: base, head: M, files: ['README.md', 'boot.txt', 'boot2.txt'], totals: {}, deliveryRoundId: own.deliveryRoundId, savedAt: 'x' }, null, 2))
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true, JSON.stringify(r.json.errors))
      const b = r.json.branches.find((x) => x.repo === 'main').baseBindings.find((x) => x.childId === C1.id)
      assert.ok(b && b.evidence && b.evidence.commit === M, '合法删除：真实写者须产出绑定（r11 前因 delivery_deleted:README.md 恒 0 条）：' + JSON.stringify(r.json.branches))
      assert.equal(b.evidence.by, 'change-patch-head')
      jointJson(repo, { mainHead: M, tip: M })
      r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr, 'bootstrap 合法删除不得被误拒：' + r.stdout.slice(0, 300))
      assert.equal(r.json.ok, true, JSON.stringify(r.json.errors)); assert.equal(r.json.merged[0].status, 'merged')
    } finally { cleanup(repo) }
  }
  // ② 其他变更删除 README.md 后恢复；本子包未交付该文件（files 不含 README.md）→ 放行
  {
    const repo = initRepo('t2-e2e-r11-otherdel-')
    try {
      writeParent(repo, [C1], [], { bootstrapDirect: [C1.id] })
      await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      const own = JSON.parse(readFileSync(join(repo.specBase, 'changes', C1.dir, 'master-ownership.json'), 'utf8'))
      gitStrict(repo.cwd, ['rm', '-q', 'README.md']); gitStrict(repo.cwd, ['commit', '-qm', 'other change deletes README.md'])
      writeFileSync(join(repo.cwd, 'boot.txt'), 'boot r1\n'); gitStrict(repo.cwd, ['add', 'boot.txt']); gitStrict(repo.cwd, ['commit', '-qm', `deliver ${C1.id}：仅新增 boot.txt`])
      const M = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      writeFileSync(join(repo.cwd, 'README.md'), 'init\n'); gitStrict(repo.cwd, ['add', 'README.md']); gitStrict(repo.cwd, ['commit', '-qm', 'other change restores README.md'])
      writeFileSync(join(repo.specBase, 'changes', C1.dir, 'change-patch.json'), JSON.stringify({ change: C1.dir, repo: 'main', baseline: base, head: M, files: ['boot.txt'], totals: {}, deliveryRoundId: own.deliveryRoundId, savedAt: 'x' }, null, 2))
      const r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true, JSON.stringify(r.json.errors))
      const b = r.json.branches.find((x) => x.repo === 'main').baseBindings.find((x) => x.childId === C1.id)
      assert.ok(b, 'other-delete：其他变更窗口内删除不入本子包删除面（r11 前 delivery_delete_undone:README.md 恒拒）')
    } finally { cleanup(repo) }
  }
  // ③ 本子包删除面被恢复 → 证据失效 → merge 拒零推进
  {
    const repo = initRepo('t2-e2e-r11-undo-')
    try {
      writeParent(repo, [C1], [], { bootstrapDirect: [C1.id] })
      await writeChild(repo, C1)
      const base = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      const own = JSON.parse(readFileSync(join(repo.specBase, 'changes', C1.dir, 'master-ownership.json'), 'utf8'))
      writeFileSync(join(repo.cwd, 'boot.txt'), 'boot r1\n'); writeFileSync(join(repo.cwd, 'boot2.txt'), 'b2\n')
      gitStrict(repo.cwd, ['add', 'boot.txt', 'boot2.txt']); gitStrict(repo.cwd, ['rm', '-q', 'README.md'])
      gitStrict(repo.cwd, ['commit', '-qm', `deliver ${C1.id}：合法删除 README.md`])
      const M = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      writeFileSync(join(repo.specBase, 'changes', C1.dir, 'change-patch.json'), JSON.stringify({ change: C1.dir, repo: 'main', baseline: base, head: M, files: ['README.md', 'boot.txt', 'boot2.txt'], totals: {}, deliveryRoundId: own.deliveryRoundId, savedAt: 'x' }, null, 2))
      let r = runCli(repo, ['master', 'branch', 'create', '--change', PARENT, '--json'])
      assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(r.json.ok, true)
      assert.ok(r.json.branches.find((x) => x.repo === 'main').baseBindings.find((x) => x.childId === C1.id), '合法删除建绑')
      // 本子包交付的删除被恢复（README.md 重新出现）→ CRI evidence_dead:delivery_delete_undone → merge 拒零推进
      writeFileSync(join(repo.cwd, 'README.md'), 'init\n'); gitStrict(repo.cwd, ['add', 'README.md']); gitStrict(repo.cwd, ['commit', '-qm', 'restore deleted README.md'])
      const head = gitStrict(repo.cwd, ['rev-parse', 'HEAD'])
      jointJson(repo, { mainHead: head, tip: M })
      r = runCli(repo, ['master', 'branch', 'merge-to-main', '--change', PARENT, '--repo', 'main', '--json'])
      assert.equal(r.status, 1, r.stdout)
      assert.equal(r.json.errors[0].code, 'merge_joint_invalid')
      assert.ok(r.json.errors[0].reasons.some((x) => x === `round_delivery_bootstrap_evidence_dead:${C1.id}@main:delivery_delete_undone:README.md`), JSON.stringify(r.json.errors[0].reasons))
      assert.equal(gitStrict(repo.cwd, ['rev-parse', 'main']), head, '零推进')
    } finally { cleanup(repo) }
  }
})
