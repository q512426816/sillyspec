/**
 * P0-1~P0-6 真实隔离双仓 CLI 回归（2026-12-28-master-lifecycle-recovery task-08）。
 * 以用户可见 CLI 行为为核心：next / handoff / master status / master start-child / run execute / flow start。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  makeTempRepo, buildParentViaRealCli, openPm, seedStage, readStage, commitAll, cleanupRepo,
  fillChildBrainstormSpec, driveRunStage, deliverChildFull, deliverChildLightweight, registerStageReview,
} from './_master-e2e-harness.mjs'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))

function runCli(repo, args, opts = {}) {
  const env = {
    ...process.env,
    SILLYSPEC_SESSION_ID: 'master-e2e',
    SILLYHUB_MCP_URL: '',
    SILLYHUB_MCP_TOKEN: '',
    ...(opts.env || {}),
  }
  if (opts.noGit) { env.PATH = ''; env.Path = '' }
  const r = spawnSync(process.execPath, [CLI, '--dir', repo.cwd, ...args], { cwd: repo.cwd, encoding: 'utf8', timeout: 240000, env })
  let json = null
  try { json = JSON.parse(r.stdout || '') } catch { /* non-json */ }
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', out: (r.stdout || '') + (r.stderr || ''), json }
}

function initRepo(prefix) {
  const repo = makeTempRepo(prefix)
  let r = runCli(repo, ['init', '--tool', 'claude'])
  assert.equal(r.status, 0, 'init 失败：' + r.out.slice(-400))
  r = runCli(repo, ['local', 'detect'])
  assert.equal(r.status, 0, 'local detect 失败：' + r.out.slice(-300))
  const initFiles = ['.gitignore', 'AGENTS.md', 'CLAUDE.md', '.claude']
  if (existsSync(join(repo.cwd, '.gitattributes'))) initFiles.push('.gitattributes')
  commitAll(repo.cwd, 'init: sillyspec 脚手架', initFiles)
  return repo
}

async function completeParentPlan(repo, pm, parent) {
  let r = runCli(repo, ['run', 'plan', '--change', parent])
  assert.equal(r.status, 0, 'plan render 失败：' + r.out.slice(-400))
  const pd = join(repo.specBase, 'changes', parent)
  writeFileSync(join(pd, 'plan.md'), '---\nauthor: t\ncreated_at: 2026-12-15 00:00:00\nplan_level: light\n---\n# 实现计划（Plan）— 测试父包\n\n## 任务总表\n\n| 编号 | 任务 | Wave | 优先级 | 依赖 | 覆盖 FR/D | 说明 |\n|---|---|---|---|---|---|---|\n| task-01 | 父包协调核对与收口 | W1 | P0 | — | FR-01 | 无代码协调任务 |\n')
  const steps = (await readStage(pm, repo.cwd, parent, 'plan')).steps.map((s) => s.name)
  await seedStage(pm, repo.cwd, parent, 'plan', steps.map((n) => ({ name: n, status: 'completed', completedAt: '2026/12/15 00:00:00' })), 'completed')
}

async function makeParentWithPlan(prefix, { twoChildren = true, threeChildren = false, deps = null } = {}) {
  const repo = initRepo(prefix)
  const parent = `${prefix}-parent`
  const built = await buildParentViaRealCli(repo, { parent, prefix, twoChildren, threeChildren, deps })
  await completeParentPlan(repo, built.pm, parent)
  return { repo, parent, pm: built.pm, childDirs: built.childDirs }
}

test('P0-1 next 与 handoff 对父包 plan 完成态推荐一致且输出四类字段', async () => {
  const prefix = '2026-12-28-rp01'
  const { repo, parent, childDirs } = await makeParentWithPlan(prefix, { twoChildren: true })
  const [A] = childDirs
  try {
    let r = runCli(repo, ['next', '--change', parent, '--json'])
    assert.equal(r.status, 0, r.out.slice(-400))
    const nj = r.json
    assert.equal(nj.changeKind, 'master_parent')
    assert.deepEqual(nj.nextCommand.argv, ['run', 'brainstorm', '--change', A], 'next 推荐首个可启动子包')
    assert.ok(Array.isArray(nj.allowedActions) && nj.allowedActions.some((a) => a.id === 'parent-execute-coordination' && a.command === `sillyspec run execute --change ${parent}`), JSON.stringify(nj.allowedActions))
    const startAct = nj.allowedActions.find((a) => a.id === 'start-child')
    assert.ok(startAct && startAct.requiresMasterCoordination === true, 'start-child 标注需主控协调')
    assert.ok(nj.preconditions.some((p) => p.code === `required_child_not_delivered:${A}` && p.met === false), JSON.stringify(nj.preconditions))
    assert.ok(nj.preconditions.some((p) => p.code === 'parent_joint_acceptance' && p.met === false))
    assert.ok(nj.masterCoordinationRequired.some((m) => m.action === 'start-child'))
    // 人工输出含四类区分行
    r = runCli(repo, ['next', '--change', parent])
    assert.match(r.out, /允许动作：/)
    assert.match(r.out, /尚未满足前提：/)
    assert.match(r.out, /需主控协调：/)

    // handoff 与 next 同一推荐，resume_command 指向子包而非父包 execute
    r = runCli(repo, ['handoff', '--change', parent, '--json', '--shell', 'bash'])
    assert.equal(r.status, 0, r.out.slice(-400))
    const hj = r.json
    assert.equal(hj.resume_command, `sillyspec run brainstorm --change ${A}`, 'handoff resume_command 与 next 推荐一致')
    assert.equal(hj.recommended_command, hj.resume_command)
    assert.equal(hj.change_kind, 'master_parent')
    assert.ok(Array.isArray(hj.allowed_actions) && hj.allowed_actions.some((a) => a.id === 'parent-execute-coordination'))
    assert.ok(Array.isArray(hj.preconditions) && hj.preconditions.some((p) => p.code === 'parent_joint_acceptance'))
    assert.ok(Array.isArray(hj.master_coordination_required) && hj.master_coordination_required.some((m) => m.action === 'start-child'))
    r = runCli(repo, ['handoff', '--change', parent, '--shell', 'bash'])
    const block = r.out.split('# ── 在新会话粘贴以下内容 ──')[1]?.split('# ── 交接块结束 ──')[0] || ''
    assert.ok(block.includes(`sillyspec run brainstorm --change ${A}`), 'handoff 粘贴块命令指向子包')
    assert.ok(!block.includes(`sillyspec run execute --change ${parent}`), 'handoff 粘贴块不得推荐父包 execute 作为当前命令')
    assert.ok(r.out.includes(`sillyspec run brainstorm --change ${A}`), 'handoff 文本推荐子包命令')

    // 普通非 MASTER 变更 next --json 无新增四类字段（零回归）
    const r2 = runCli(repo, ['run', 'brainstorm', '--change', `${prefix}-normal`])
    assert.equal(r2.status, 0, r2.out.slice(-300))
    const rn = runCli(repo, ['next', '--change', `${prefix}-normal`, '--json'])
    assert.equal(rn.status, 0, rn.out.slice(-300))
    assert.ok(!('changeKind' in rn.json), '普通变更不新增 changeKind')
    assert.ok(!('allowedActions' in rn.json), '普通变更不新增 allowedActions')
  } finally { cleanupRepo(repo) }
})

test('P0-1 handoff 在 bash / powershell / cmd 下生成可直接执行的启动块', async () => {
  const { repo, parent } = await makeParentWithPlan('2026-12-28-rp02', { twoChildren: true })
  try {
    const cwdPosix = repo.cwd.replace(/\\/g, '/')
    const cases = [
      { shell: 'bash', expect: [`export SILLYSPEC_SESSION_ID='`, `cd '${cwdPosix}'`] },
      { shell: 'powershell', expect: [`$env:SILLYSPEC_SESSION_ID = '`, `Set-Location -LiteralPath '`] },
      { shell: 'cmd', expect: [`set "SILLYSPEC_SESSION_ID=`, `cd /d "${repo.cwd}"`] },
    ]
    for (const c of cases) {
      const r = runCli(repo, ['handoff', '--change', parent, '--shell', c.shell, '--json'])
      assert.equal(r.status, 0, `${c.shell}: ${r.out.slice(-300)}`)
      assert.equal(r.json.shell, c.shell)
      const t = runCli(repo, ['handoff', '--change', parent, '--shell', c.shell])
      for (const s of c.expect) assert.ok(t.out.includes(s), `${c.shell} 缺少 ${s}：${t.out.slice(0, 600)}`)
      assert.ok(t.out.includes('必须保持不变'), `${c.shell} 保留所有权不变措辞`)
      assert.ok(t.out.includes('只允许一个活跃写者'), `${c.shell} 明示单写者约束`)
      assert.ok(t.out.includes('--takeover'), `${c.shell} 保留 --takeover 预告`)
    }
    const bad = runCli(repo, ['handoff', '--change', parent, '--shell', 'zsh'])
    assert.equal(bad.status, 2, '非法 --shell 必须 exit 2')
  } finally { cleanupRepo(repo) }
})

test('P0-2 父包协调期 execute 可显式执行协调任务、收口/联验/归档仍阻断', async () => {
  const { repo, parent, pm, childDirs } = await makeParentWithPlan('2026-12-28-rp03', { twoChildren: true })
  const [A] = childDirs
  try {
    // run auto 被 parent-execute 准入阻断（打印阻断原因并停在本阶段，不自动进入联验）
    let r = runCli(repo, ['run', 'auto', '--change', parent])
    assert.match(r.out, /auto 准入未满足|required_child_not_delivered/, '父包 run auto 不得自动进入 execute/联验：' + r.out.slice(-600))
    assert.match(r.out, /required_child_not_delivered/)

    // 父包显式 run execute 可进入并记录协调任务（合法路径存在）
    r = runCli(repo, ['run', 'execute', '--change', parent])
    assert.equal(r.status, 0, '父包显式 run execute 应放行：' + r.out.slice(-500))
    let ex = await readStage(pm, repo.cwd, parent, 'execute')
    assert.equal(ex.status, 'in-progress')
    // 子包 start-child 在父包协调任务未勾时仍可执行（协议边界：start-child 不消费父包任务勾选）
    r = runCli(repo, ['master', 'start-child', A, '--json'])
    assert.equal(r.status, 0, '子包 start-child 合法：' + r.out.slice(-400))
    assert.equal(r.json.ok, true)
    // 父包 execute --done 在必需子包未交付时阻断（即便 QA pass）
    const steps = ex.steps.map((s) => s.name)
    await seedStage(pm, repo.cwd, parent, 'execute', steps.map((n, i) => i < steps.length - 1 ? { name: n, status: 'completed', completedAt: '2026/12/15 00:00:00' } : { name: n, status: 'pending' }))
    const qa = registerStageReview(repo, parent, 'execute', { reviewedFiles: [`changes/${parent}/design.md`, `changes/${parent}/plan.md`] })
    assert.equal(qa.status, 0, '父包 QA 登记失败：' + qa.out.slice(-300))
    r = runCli(repo, ['run', 'execute', '--done', '--output', '父包协调任务完成（测试）', '--change', parent])
    assert.notEqual(r.status, 0, '必需子包未交付时父包 execute --done 必须阻断')
    assert.match(r.out, /child_not_delivered|子包.*未.*交付|required_child_not_delivered/, r.out.slice(-800))
    assert.equal(existsSync(join(repo.specBase, 'changes', parent, 'joint-acceptance.json')), false, '联验不得落盘')
    // 父包 archive 在未联验/未交付时阻断
    r = runCli(repo, ['run', 'archive', '--change', parent])
    assert.notEqual(r.status, 0, '父包未联验/子包未交付不得归档')
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', parent)), false)
  } finally { cleanupRepo(repo) }
})

test('P0-3 start-child 既有树差异归因：工具文件可复用、业务修改阻断且不重建', async () => {
  const repo = initRepo('2026-12-28-rp04')
  const parent = '2026-12-28-rp04-parent', prefix = '2026-12-28-rp04'
  try {
    // 构造工具文件现场：被仓库跟踪的根 meta.json + SillySpec 指令资产（skill 尾锚）
    writeFileSync(join(repo.cwd, 'meta.json'), JSON.stringify({ name_zh: '历史元数据', note: 'tracked repo file' }, null, 2) + '\n')
    const skillDir = join(repo.cwd, '.claude', 'skills', 'sillyspec-demo')
    mkdirSync(join(skillDir, 'references'), { recursive: true })
    writeFileSync(join(skillDir, 'SKILL.md'), `---\nname: sillyspec:demo\n---\n# demo\n<!-- sillyspec-skill: v1.0.0 sha256=${'a'.repeat(64)} files=1 -->\n`)
    writeFileSync(join(skillDir, 'references', 'a.md'), 'ref-v1\n')
    commitAll(repo.cwd, 'chore: tracked tool assets fixture', ['meta.json', '.claude/skills/sillyspec-demo/SKILL.md', '.claude/skills/sillyspec-demo/references/a.md'])

    const built = await buildParentViaRealCli(repo, { parent, prefix, twoChildren: true })
    const pm = built.pm
    const [A, B] = built.childDirs
    let r = runCli(repo, ['master', 'start-child', A, '--json'])
    assert.equal(r.status, 0, '首次 start-child 失败：' + r.out.slice(-500))
    assert.equal(r.json.ok, true)
    assert.equal(r.json.worktree.state, 'created')
    const wtPath = r.json.worktree.path

    // 仅 meta.json（tracked 碰撞）+ references 漂移 → 可安全复用且归因为工具文件
    r = runCli(repo, ['master', 'start-child', A, '--json'])
    assert.equal(r.status, 0, '工具差异重试应复用：' + r.out.slice(-500))
    assert.equal(r.json.worktree.reused, true)
    assert.ok(['reused_tool_dirty', 'reused_clean'].includes(r.json.worktree.state))
    const toolPaths1 = (r.json.worktree.toolOwnedChanges || []).map((x) => x.path)
    assert.ok(toolPaths1.includes('meta.json'), JSON.stringify(r.json.worktree.toolOwnedChanges))
    writeFileSync(join(wtPath, '.claude', 'skills', 'sillyspec-demo', 'references', 'a.md'), 'ref-v2-drift\n')
    r = runCli(repo, ['master', 'start-child', A, '--json'])
    assert.equal(r.status, 0, '仅工具文件漂移应复用：' + r.out.slice(-500))
    assert.equal(r.json.worktree.reused, true)
    assert.equal(r.json.worktree.state, 'reused_tool_dirty')
    const toolPaths2 = (r.json.worktree.toolOwnedChanges || []).map((x) => x.path)
    assert.ok(toolPaths2.includes('meta.json') && toolPaths2.includes('.claude/skills/sillyspec-demo/references/a.md'), JSON.stringify(r.json.worktree.toolOwnedChanges))

    // 业务修改必须阻断、保留文件、不创建第二棵树
    const appBefore = readFileSync(join(wtPath, 'app.js'), 'utf8')
    writeFileSync(join(wtPath, 'app.js'), appBefore + '\n// business modification by agent\n')
    const treesBefore = spawnSync('git', ['worktree', 'list'], { cwd: repo.cwd, encoding: 'utf8' }).stdout.trim().split('\n').length
    r = runCli(repo, ['master', 'start-child', A, '--json'])
    assert.equal(r.status, 1, '业务修改必须阻断')
    assert.equal(r.json.error.code, 'existing_tree_user_changes', r.out.slice(-800))
    const details = r.json.error.details || r.json.details
    assert.ok(details && details.dirty, '错误携带 diagnostic details')
    assert.ok(details.dirty.userChanges.some((x) => x.path === 'app.js'), JSON.stringify(details.dirty))
    assert.ok(!(details.dirty.toolOwned || []).some((x) => x.path === 'app.js'), '业务文件不得归因为工具文件')
    assert.equal(readFileSync(join(wtPath, 'app.js'), 'utf8'), appBefore + '\n// business modification by agent\n', '不得覆盖业务修改')
    const treesAfter = spawnSync('git', ['worktree', 'list'], { cwd: repo.cwd, encoding: 'utf8' }).stdout.trim().split('\n').length
    assert.equal(treesAfter, treesBefore, '不得创建第二棵执行树')

    // 恢复业务文件 → 集成分支 tip 前移 → 仍可复用并回报 baseBehindTip
    spawnSync('git', ['checkout', '--', 'app.js'], { cwd: wtPath, encoding: 'utf8' })
    const integBranch = `sillyspec/master/${parent}`
    const tmpWt = join(tmpdir(), `recovery-integ-${process.pid}-${Date.now()}`)
    let gw = spawnSync('git', ['worktree', 'add', tmpWt, integBranch], { cwd: repo.cwd, encoding: 'utf8' })
    assert.equal(gw.status, 0, gw.stderr)
    writeFileSync(join(tmpWt, 'probe-advance.txt'), 'advance\n')
    spawnSync('git', ['add', 'probe-advance.txt'], { cwd: tmpWt, encoding: 'utf8' })
    const gc = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'chore: tip advance'], { cwd: tmpWt, encoding: 'utf8' })
    assert.equal(gc.status, 0, gc.stderr)
    spawnSync('git', ['worktree', 'remove', '--force', tmpWt], { cwd: repo.cwd, encoding: 'utf8' })
    r = runCli(repo, ['master', 'start-child', A, '--json'])
    assert.equal(r.status, 0, '集成分支 tip 前移后应复用：' + r.out.slice(-500))
    assert.equal(r.json.worktree.reused, true)
    assert.equal(r.json.worktree.baseBehindTip, true)

    // provisioning 占位 meta → worktree_state_incomplete；baselineCommit 非 null → existing_tree_not_clean
    const metaPath = join(wtPath, 'meta.json')
    const metaOrig = readFileSync(metaPath, 'utf8')
    const metaObj = JSON.parse(metaOrig)
    writeFileSync(metaPath, JSON.stringify({ ...metaObj, provisioning: true }, null, 2))
    r = runCli(repo, ['master', 'start-child', A, '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.error.code, 'worktree_state_incomplete', r.out.slice(-500))
    writeFileSync(metaPath, JSON.stringify({ ...metaObj, baselineCommit: 'c'.repeat(40) }, null, 2))
    r = runCli(repo, ['master', 'start-child', A, '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.error.code, 'existing_tree_not_clean', r.out.slice(-500))
    writeFileSync(metaPath, metaOrig)

    // 缺 meta 但目录残留 → worktree_state_incomplete，不删除
    const bDir = join(repo.specBase, '.runtime', 'worktrees', B)
    mkdirSync(bDir, { recursive: true })
    r = runCli(repo, ['master', 'start-child', B, '--json'])
    assert.equal(r.status, 1)
    assert.equal(r.json.error.code, 'worktree_state_incomplete', r.out.slice(-500))
    assert.equal(existsSync(bDir), true, '残留目录不得被删除')
    void pm
  } finally { cleanupRepo(repo) }
})

test('P0-4 Git 不可执行时 master status 不得伪报无归属/基线孤立', async () => {
  const { repo, parent, childDirs } = await makeParentWithPlan('2026-12-28-rp05', { twoChildren: false })
  const [A] = childDirs
  try {
    let r = runCli(repo, ['master', 'start-child', A, '--json'])
    assert.equal(r.status, 0, 'start-child 失败：' + r.out.slice(-400))
    // 正常环境：proved 三态、无故障警告
    r = runCli(repo, ['master', 'status', '--change', parent, '--json'])
    assert.equal(r.status, 0, r.out.slice(-400))
    let snap = r.json
    assert.equal(snap.integrationBranches.length, 1)
    let ib = snap.integrationBranches[0]
    assert.equal(ib.owned, true)
    assert.equal(ib.baseOrphaned, false)
    assert.equal(ib.verification.ownership.state, 'proved')
    assert.equal(ib.verification.base.state, 'proved')
    assert.ok(!snap.warnings.includes('integration_branch_unowned'))
    assert.ok(!snap.warnings.includes('integration_base_orphaned'))
    assert.ok(Array.isArray(snap.verificationIssues) && snap.verificationIssues.length === 0)

    // Git 不可执行（PATH 清空）：不得伪报 unowned/orphaned，必须 unknown + 新故障码
    r = runCli(repo, ['master', 'status', '--change', parent, '--json'], { noGit: true })
    assert.equal(r.status, 0, 'no-git status 应返回快照 JSON：' + r.out.slice(-400))
    snap = r.json
    assert.ok(snap, 'no-git JSON 可解析')
    assert.ok(snap.warnings.includes('integration_branch_verification_failed'), JSON.stringify(snap.warnings))
    assert.ok(snap.warnings.includes('integration_base_verification_failed'), JSON.stringify(snap.warnings))
    assert.ok(!snap.warnings.includes('integration_branch_unowned'), '不得伪报分支无归属')
    assert.ok(!snap.warnings.includes('integration_base_orphaned'), '不得伪报基线孤立')
    ib = snap.integrationBranches[0]
    assert.equal(ib.owned, false)
    assert.equal(ib.baseOrphaned, false)
    assert.equal(ib.verification.ownership.state, 'unknown')
    assert.equal(ib.verification.base.state, 'unknown')
    assert.ok(Array.isArray(snap.verificationIssues) && snap.verificationIssues.some((x) => x.code === 'integration_branch_verification_failed'))
    assert.ok(snap.verificationIssues.some((x) => x.code === 'integration_base_verification_failed'))

    // 已证明基线孤立（base 改为无效 commit）→ disproved + 旧警告码保留
    const mbPath = join(repo.specBase, 'changes', parent, 'master-branch.json')
    const mb = JSON.parse(readFileSync(mbPath, 'utf8'))
    const origBase = mb.branches[0].base
    mb.branches[0].base = 'f'.repeat(40)
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))
    r = runCli(repo, ['master', 'status', '--change', parent, '--json'])
    snap = r.json
    ib = snap.integrationBranches[0]
    assert.equal(ib.baseOrphaned, true, '已证明基线孤立')
    assert.equal(ib.verification.base.state, 'disproved')
    assert.ok(snap.warnings.includes('integration_base_orphaned'))
    mb.branches[0].base = origBase
    writeFileSync(mbPath, JSON.stringify(mb, null, 2))

    // 已证明无归属（config 缺失）→ disproved + unowned 警告保留
    const branchName = `sillyspec/master/${parent}`
    const unset = spawnSync('git', ['config', '--unset', `branch.${branchName}.sillyspec-master-parent`], { cwd: repo.cwd, encoding: 'utf8' })
    assert.equal(unset.status, 0, unset.stderr)
    r = runCli(repo, ['master', 'status', '--change', parent, '--json'])
    snap = r.json
    ib = snap.integrationBranches[0]
    assert.equal(ib.owned, false)
    assert.equal(ib.verification.ownership.state, 'disproved')
    assert.ok(snap.warnings.includes('integration_branch_unowned'))
  } finally { cleanupRepo(repo) }
})

test('P0-5 四阶段依赖、交付与 reopen 语义真实 CLI 回归（含 r2 形态账本）', async () => {
  const deps = [
    { from: 'c-a', to: 'c-c', phase: 'execute' },
    { from: 'c-a', to: 'c-b', phase: 'brainstorm' },
  ]
  const { repo, parent, pm, childDirs } = await makeParentWithPlan('2026-12-28-rp06', { threeChildren: true, deps })
  const [A, B, C] = childDirs
  try {
    // ready / readyForExecute / blocked / gates
    let r = runCli(repo, ['master', 'status', '--change', parent, '--json'])
    assert.equal(r.status, 0, r.out.slice(-400))
    let snap = r.json
    assert.deepEqual([...snap.ready].sort(), ['c-a', 'c-c'].sort(), 'phase=execute / 无依赖可 ready；phase=brainstorm 受阻不 ready')
    assert.deepEqual(snap.readyForExecute, [], '骨架不得入 readyForExecute')
    const bBlocked = snap.blocked.find((x) => x.id === 'c-b')
    const cBlocked = snap.blocked.find((x) => x.id === 'c-c')
    assert.ok(bBlocked && bBlocked.gates.brainstorm.some((x) => String(x).startsWith('dependency_unmet:c-a')), JSON.stringify(bBlocked))
    assert.ok(cBlocked && cBlocked.gates.execute.some((x) => String(x).startsWith('dependency_unmet:c-a')), JSON.stringify(cBlocked))
    assert.ok(!cBlocked.gates.brainstorm.some((x) => String(x).startsWith('dependency_unmet:')), 'phase=execute 依赖不拦 brainstorm')

    // phase=brainstorm 依赖禁止启动：next 受阻 / start-child 拒绝 / flow start 拒绝
    r = runCli(repo, ['next', '--change', B])
    assert.ok(/受阻/.test(r.out) && r.out.includes('dependency_unmet:c-a'), r.out.slice(0, 500))
    r = runCli(repo, ['master', 'start-child', B, '--json'])
    assert.equal(r.status, 1, 'phase=brainstorm 依赖子包 start-child 必须拒绝')
    assert.equal(r.json.error.code, 'admission_rejected')
    assert.ok((r.json.reasons || []).some((x) => String(x).startsWith('dependency_unmet:c-a')), JSON.stringify(r.json.reasons))
    r = runCli(repo, ['flow', 'start', '--doc-protocol', 'v2', '--change', B, '--no-prestage'])
    assert.equal(r.status, 2, 'phase=brainstorm 依赖子包 flow start 必须 exit 2')
    assert.ok(r.out.includes('dependency_unmet:c-a'), r.out.slice(-400))
    assert.equal(existsSync(join(repo.specBase, 'changes', B, 'flow-state.yaml')), false, 'flow 入口阻断零写盘')

    // phase=execute 依赖：brainstorm/plan 放行、execute 不可交付（收口准入阻断）
    let errMsg = null
    try {
      await deliverChildFull(repo, pm, C, { fn: 'depc', testFile: 'test/depc.test.mjs', fr: { title: 'depc 导出', then: '必须返回 depc', testName: 'depc 返回' } })
    } catch (e) { errMsg = e.message }
    assert.ok(errMsg && /execute 驱动失败/.test(errMsg) && /dependency_unmet:c-a/.test(errMsg), 'execute 依赖不拦 brainstorm/plan、只拦 execute 收口：' + String(errMsg).slice(0, 300))
    let ownC = JSON.parse(readFileSync(join(repo.specBase, 'changes', C, 'master-ownership.json'), 'utf8'))
    assert.notEqual(ownC.roundState, 'delivered', '未满足依赖不得签发轮次')
    assert.equal(existsSync(join(repo.specBase, '.runtime', 'worktrees', C)), true, 'C execute 渲染路径存在（边界：入口可进但收口阻断）')
    // 不将目录/工作树/plan 计为 delivered
    snap = runCli(repo, ['master', 'status', '--change', parent, '--json']).json
    const cInfo = snap.children.find((x) => x.id === 'c-c')
    assert.equal(cInfo.delivered, false, '目录+工作树+plan 完成不算 delivered')
    assert.notEqual(cInfo.lifecycle, 'delivered')
    r = runCli(repo, ['run', 'execute', '--done', '--output', '依赖未满足再试', '--change', C])
    assert.notEqual(r.status, 0)
    assert.ok(r.out.includes('dependency_unmet:c-a'), r.out.slice(-500))

    // 上游 A 交付后：依赖解除，C execute 可推进；但上游 reopen 后 C 重新受阻
    await deliverChildFull(repo, pm, A, { fn: 'depa', testFile: 'test/depa.test.mjs', fr: { title: 'depa 导出', then: '必须返回 depa', testName: 'depa 返回' } })
    r = runCli(repo, ['next', '--change', C])
    assert.ok(new RegExp(`sillyspec run execute --change ${C}`).test(r.out), '上游交付后 C 解除受阻：' + r.out.slice(0, 500))
    snap = runCli(repo, ['master', 'status', '--change', parent, '--json']).json
    const cReady = snap.blocked.find((x) => x.id === 'c-c')
    assert.ok(!cReady || !cReady.gates.execute.some((x) => String(x).startsWith('dependency_unmet:')), '上游交付后 gates.execute 无 dependency_unmet')
    r = runCli(repo, ['run', 'execute', '--reopen', '--from-step', '完成确认', '--change', A])
    assert.equal(r.status, 0, r.out.slice(-400))
    const ownA = JSON.parse(readFileSync(join(repo.specBase, 'changes', A, 'master-ownership.json'), 'utf8'))
    assert.equal(ownA.roundState, 'invalidated', '上游 reopen 后轮次失效')
    r = runCli(repo, ['next', '--change', C])
    assert.ok(/受阻/.test(r.out) && /c-a/.test(r.out), '上游 reopen 后下游重新受阻：' + r.out.slice(0, 500))
    snap = runCli(repo, ['master', 'status', '--change', parent, '--json']).json
    const cAfter = snap.blocked.find((x) => x.id === 'c-c')
    assert.ok(cAfter && cAfter.gates.execute.some((x) => String(x).startsWith('dependency_unmet:c-a')), 'reopen 后 gates.execute 重新含 dependency_unmet')
    // 上游重新交付后 C 放行并签发轮次
    r = runCli(repo, ['run', 'execute', '--done', '--output', '上游重新完成', '--change', A])
    assert.equal(r.status, 0, 'A 重新交付失败：' + r.out.slice(-500))
    r = runCli(repo, ['run', 'execute', '--done', '--output', '上游交付后完成', '--change', C])
    assert.equal(r.status, 0, '上游交付后 C execute 收口应放行：' + r.out.slice(-600))
    ownC = JSON.parse(readFileSync(join(repo.specBase, 'changes', C, 'master-ownership.json'), 'utf8'))
    assert.equal(ownC.roundState, 'delivered')

    // r2 形态账本兼容（10 子包 / 12 execute + 4 brainstorm 依赖）：无需重建即可读取与推荐
    const repo2 = initRepo('2026-12-28-r2')
    try {
      const r2Children = [
        ['P1', '2026-12-28-mm-p1-baseline-contract'], ['P2', '2026-12-28-mm-p2-sync-arbitration'], ['P3', '2026-12-28-mm-p3-knowledge-gap'],
        ['P4', '2026-12-28-mm-p4-joint-acceptance-pilot'], ['T0', '2026-12-28-mm-t0-tool-baseline-fixture'], ['T1', '2026-12-28-mm-t1-contract-data-format'],
        ['T2', '2026-12-28-mm-t2-progress-cas'], ['T3', '2026-12-28-mm-t3-worktree-evidence'], ['T4', '2026-12-28-mm-t4-sync-client'], ['T5', '2026-12-28-mm-t5-knowledge-gap'],
      ]
      const r2Deps = [
        ['T0', 'T1', 'execute'], ['T0', 'T2', 'execute'], ['T0', 'T3', 'execute'], ['T1', 'P2', 'execute'], ['P1', 'P2', 'execute'], ['P2', 'T4', 'execute'],
        ['T2', 'P4', 'execute'], ['T3', 'P4', 'execute'], ['T4', 'P4', 'execute'], ['T5', 'P4', 'execute'], ['P2', 'P4', 'execute'], ['P3', 'P4', 'execute'],
        ['T1', 'T5', 'brainstorm'], ['P1', 'T5', 'brainstorm'], ['T1', 'P3', 'brainstorm'], ['P1', 'P3', 'brainstorm'],
      ].map(([from, to, phase]) => ({ from, to, phase }))
      const proposal = {
        schemaVersion: 1, mode: 'split-proposal',
        sourceRefs: r2Children.map(([id]) => ({ id, text: `交付 ${id}` })),
        items: r2Children.map(([id]) => ({ id: `i-${id}`, sourceRef: id, acceptance: `${id} 验收`, disposition: 'split-child', targetChildId: id })),
        children: r2Children.map(([id, dir]) => ({ id, dir, required: true, responsibility: `${id} 责任`, acceptanceRefs: [`i-${id}`] })),
        dependencies: r2Deps, contracts: [],
      }
      const r2Parent = '2026-12-28-r2-shape-parent'
      const built2 = await buildParentViaRealCli(repo2, { parent: r2Parent, prefix: '2026-12-28-r2', proposal })
      assert.equal(built2.childDirs.length, 10)
      await completeParentPlan(repo2, built2.pm, r2Parent)
      r = runCli(repo2, ['master', 'status', '--change', r2Parent, '--json'])
      assert.equal(r.status, 0, r.out.slice(-400))
      const s2 = r.json
      assert.equal(s2.children.length, 10)
      assert.equal(s2.ready.length, 8, '仅 T1/P1 的 brainstorm 依赖阻断 P3/T5：' + JSON.stringify(s2.ready))
      assert.ok(!s2.ready.includes('P3') && !s2.ready.includes('T5'))
      assert.deepEqual(s2.readyForExecute, [])
      r = runCli(repo2, ['next', '--change', r2Parent])
      assert.equal(r.status, 0)
      assert.match(r.out, /sillyspec run brainstorm --change 2026-12-28-mm-p(1|2|4)|sillyspec run brainstorm --change 2026-12-28-mm-t(0|1|2|3|4)/)
    } finally { cleanupRepo(repo2) }
  } finally { cleanupRepo(repo) }
})

test('P0-6 验收报告 master-lifecycle-acceptance.md 存在且章节齐全', async (t) => {
  const { resolve } = await import('node:path')
  const roots = [process.cwd(), resolve(process.cwd(), '../../../..'), resolve(process.cwd(), '../../..')]
  const names = ['changes', 'changes/archive']
  const cands = []
  for (const r of roots) for (const n of names) cands.push(join(r, '.sillyspec', n, '2026-12-28-master-lifecycle-recovery', 'master-lifecycle-acceptance.md'))
  const p = cands.find((x) => existsSync(x))
  // 变更目录由平台/忽略规则管理（changes.doc_tracking=platform，不入 git）：干净 checkout 的 CI 无该目录属预期
  if (!p) { t.skip('未找到平台托管的变更目录（干净 checkout 预期跳过验收报告文档校验）'); return }
  const txt = readFileSync(p, 'utf8')
  for (const k of ['根因', '生命周期', 'next', 'handoff', '正式父包', '工作树', '契约', '提交', '回退', '未覆盖', '试点']) {
    assert.ok(txt.includes(k), `验收报告应包含关键内容：${k}`)
  }
})
