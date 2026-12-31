/**
 * MASTER 父子治理真实 CLI e2e 共享脚手架（2026-12-14-master-lifecycle task-12；非 .test.mjs 后缀不单独跑）。
 *
 * 原则：隔离临时 git 仓 + 真实 CLI 子进程（node src/index.js --dir <repo>）。master.json / approvals/ /
 * master-ownership.json / review.json（经 register-stage-review）/ joint-acceptance.json 全部由 CLI 写出；
 * 测试只扮演 agent 产物面（提案与四件套、frontmatter 联验报告、评审子代理的 review 载荷）。
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const CLI_SELF = fileURLToPath(new URL('../src/index.js', import.meta.url))
const { ProgressManager } = await import(pathToFileURL(fileURLToPath(new URL('../src/progress.js', import.meta.url))))

export function git(dir, args) {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

export function cli(cwd, args, { timeout = 240000 } = {}) {
  const r = spawnSync(process.execPath, [CLI_SELF, '--dir', cwd, ...args], { cwd, encoding: 'utf8', timeout, env: { ...process.env, SILLYSPEC_SESSION_ID: 'master-e2e' } })
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }
}

export function makeTempRepo(prefix = 'master-e2e-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  git(cwd, ['init', '-q']); git(cwd, ['config', 'user.email', 'e2e@test.local']); git(cwd, ['config', 'user.name', 'e2e']); git(cwd, ['config', 'commit.gpgsign', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n'); writeFileSync(join(cwd, 'README.md'), 'init\n')
  writeFileSync(join(cwd, 'app.js'), "'use strict'\nmodule.exports.add = (a, b) => a + b\n")
  git(cwd, ['add', '.']); git(cwd, ['-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'init'])
  return { cwd, specBase: join(cwd, '.sillyspec') }
}

export function commitAll(cwd, message, files) {
  git(cwd, ['add', '--', ...files]); git(cwd, ['-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', message])
}

export async function openPm(specBase) { return new ProgressManager({ specDir: specBase }) }

export async function seedStage(pm, cwd, cn, stage, steps, status = 'in-progress') {
  const prog = await pm.read(cwd, cn); prog.currentChange = cn; prog.stages = prog.stages || {}
  prog.stages[stage] = { status, startedAt: '2026/12/15 00:00:00', completedAt: status === 'completed' ? '2026/12/15 00:00:00' : null, steps }
  await pm._write(cwd, prog, cn)
  return prog
}

export async function readStage(pm, cwd, cn, stage) {
  const prog = await pm.read(cwd, cn)
  return prog?.stages?.[stage] || null
}

// ── agent 产物：父包提案与四件套（brainstorm 格式）──
/** deps：自定义依赖边（默认空）；threeChildren：Wave 8 真实案例形态（c-a/c-b → c-c 两条上游依赖）。 */
export function parentProposal(prefix, twoChildren = true, { deps = null, threeChildren = false } = {}) {
  const items = [{ id: 'i-a0', sourceRef: 'A0', acceptance: 'A0 独立验收', disposition: 'split-child', targetChildId: 'c-a' }]
  const children = [{ id: 'c-a', dir: `${prefix}-child-a`, required: true, responsibility: '交付 A', acceptanceRefs: ['i-a0'] }]
  const sourceRefs = [{ id: 'A0', text: '独立交付一' }]
  if (twoChildren) {
    items.push({ id: 'i-b0', sourceRef: 'B0', acceptance: 'B0 独立验收', disposition: 'split-child', targetChildId: 'c-b' })
    children.push({ id: 'c-b', dir: `${prefix}-child-b`, required: true, responsibility: '交付 B', acceptanceRefs: ['i-b0'] })
    sourceRefs.push({ id: 'B0', text: '独立交付二' })
  }
  if (threeChildren) {
    items.push({ id: 'i-c0', sourceRef: 'C0', acceptance: 'C0 独立验收', disposition: 'split-child', targetChildId: 'c-c' })
    children.push({ id: 'c-c', dir: `${prefix}-child-c`, required: true, responsibility: '交付 C（下游）', acceptanceRefs: ['i-c0'] })
    sourceRefs.push({ id: 'C0', text: '独立交付三' })
  }
  return { schemaVersion: 1, mode: 'split-proposal', sourceRefs, items, children, dependencies: deps || [], contracts: [] }
}

export function parentArtifacts(cd, cn) {
  writeFileSync(join(cd, 'proposal.md'), `---\nauthor: tester\ncreated_at: 2026-12-15 00:00:00\n---\n# 提案书（Proposal）— ${cn}\n\n## 动机\n集成验证\n\n## 关键问题\n无\n\n## 变更范围\n验证\n\n## 不在范围内（显式清单）\n- 无\n\n## 成功标准（可验证）\n- 自动建包成功\n`)
  writeFileSync(join(cd, 'requirements.md'), `---\nauthor: tester\ncreated_at: 2026-12-15 00:00:00\n---\n# 需求规格（Requirements）— ${cn}\n\n## 角色\n| 角色 | 说明 |\n|---|---|\n| 测试 | 验证 |\n\n## 功能需求\n\n### FR-01: 自动建包\nGiven 前提\nWhen 运行\nThen 自动建包\n\n## 非功能需求\n- 兼容性：不变\n`)
  writeFileSync(join(cd, 'tasks.md'), `---\nauthor: tester\ncreated_at: 2026-12-15 00:00:00\n---\n# 任务清单（Tasks）— ${cn}\n\n- [x] task-01: 验证\n`)
  writeFileSync(join(cd, 'decisions.md'), `---\nauthor: tester\ncreated_at: 2026-12-15 00:00:00\n---\n# 决策记录（Decisions）\n\n## D-001@v1: 拆分\n- type: scope\n- priority: P0\n- status: accepted\n- source: user\n- question: 是否拆分\n- answer: 是\n`)
  writeFileSync(join(cd, 'design.md'), '---\nauthor: tester\ncreated_at: 2026-12-15 00:00:00\nscale: large\n---\n# 设计文档（Design）— 测试父包\n\n## 背景\n集成验证。\n\n## 设计目标\n验证 CLI 建包。\n\n## 非目标\n无。\n\n## 拆分判断\n两个独立交付子包。\n\n## 总体方案\nB→C 交接。\n\n## 文件变更清单\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 新增 | NEW:docs/a.md | 占位 |\n\n## 接口定义\n无接口变更。\n\n## 生命周期契约表\n不适用：生命周期契约不涉及。\n\n## 数据模型\n无 schema 变更。\n\n## 测试 seam 约定\n不涉及测试 seam。\n\n## 兼容策略（brownfield 必填）\n普通单变更不变。\n\n## 风险登记\n| 编号 | 风险 | 等级 | 应对策略 |\n|---|---|---|---|\n| R-01 | 风险 | P1 | 接受 |\n\n## 决策追踪\n| 决策 | 覆盖点 | 状态 |\n|---|---|---|\n\n## 自审\n- [x] 自审通过\n')
}

/** 父包：brainstorm 预段 → 拆分专属确认（真实 CLI 受控裁决）→ 末步 --done 自动建包（真实 CLI）。 */
export async function buildParentViaRealCli(repo, { parent, prefix, twoChildren = true, deps = null, threeChildren = false, proposal = null }) {
  const { cwd, specBase } = repo
  const pm = await openPm(specBase)
  await pm.init(cwd); await pm.initChange(cwd, parent)
  let r = cli(cwd, ['run', 'brainstorm', '--change', parent])
  if (r.status !== 0) throw new Error('brainstorm render failed: ' + r.out.slice(-400))
  let prog = await pm.read(cwd, parent)
  const names = prog.stages.brainstorm.steps.map((s) => s.name)
  await seedStage(pm, cwd, parent, 'brainstorm', [
    { name: names[0], status: 'completed', completedAt: '2026/12/15 00:00:00' },
    { name: names[1], status: 'completed', completedAt: '2026/12/15 00:00:00' },
    { name: names[2], status: 'waiting', waitReason: '确认拆分', waitRound: 1 },
    ...names.slice(3).map((n) => ({ name: n, status: 'pending' })),
  ])
  const cd = join(specBase, 'changes', parent); mkdirSync(cd, { recursive: true })
  writeFileSync(join(cd, 'delivery-proposal.json'), JSON.stringify(proposal || parentProposal(prefix, twoChildren, { deps, threeChildren }), null, 2))
  parentArtifacts(cd, parent)
  r = cli(cwd, ['run', 'brainstorm', '--continue', '--answer', '确认拆分', '--change', parent])
  if (r.status !== 0) throw new Error('confirm split failed: ' + r.out.slice(-600))
  if (!existsSync(join(cd, 'approvals', 'r1.json'))) throw new Error('approvals/r1.json 未由 CLI 写出')
  prog = await pm.read(cwd, parent)
  const all = prog.stages.brainstorm.steps.map((s) => s.name)
  await seedStage(pm, cwd, parent, 'brainstorm', all.map((n, i) => i < all.length - 1 ? { name: n, status: 'completed', completedAt: '2026/12/15 00:00:00' } : { name: n, status: 'pending' }))
  r = cli(cwd, ['run', 'brainstorm', '--done', '--output', '父包 brainstorm 完成', '--change', parent])
  if (r.status !== 0) throw new Error('brainstorm --done failed: ' + r.out.slice(-800))
  if (!existsSync(join(cd, 'master.json'))) throw new Error('master.json 未由 CLI 写出')
  const master = JSON.parse(readFileSync(join(cd, 'master.json'), 'utf8'))
  if (master.active?.revision !== 1) throw new Error('master active r1 未发布: ' + JSON.stringify(master).slice(0, 200))
  // r8 D-032：子包仓归属登记（verifyCurrentRoundIntegrated 按 childRepos 核验当前轮次 integrated；真实流程由 start-child 前登记）
  const childRepos = {}; for (const c of master.active.children) childRepos[c.id] = ['main']
  writeFileSync(join(cd, 'master-repos.json'), JSON.stringify({ schemaVersion: 1, project: master.project, parentId: parent, bootstrapDirect: [], childRepos }, null, 2) + '\n')
  return { pm, master, childDirs: master.active.children.map((c) => c.dir) }
}

// ── agent 产物：子包 brainstorm 四件套（run 路径）──
export function fillChildBrainstormSpec(repo, child, { fn, testFile, fr }) {
  const cd = join(repo.specBase, 'changes', child)
  let d = readFileSync(join(cd, 'design.md'), 'utf8')
  d = d.replace(/^scale: ""$/m, 'scale: small').replace(/<!--SKELETON:TODO[\s\S]*?-->\n/, '')
  d = d.replace('> 待设计 - 本包 design 在该包进入 brainstorm 时完善，不得直接用于批准或执行。\n', '')
  d = d.replace('## 设计目标\n待子包 brainstorm 完善。', `## 设计目标\n子包在 app.js 增加 ${fn} 导出。`)
    .replace('## 非目标\n待子包 brainstorm 完善。', '## 非目标\n不改既有导出。')
    .replace('## 拆分判断\n待子包 brainstorm 完善（默认为单变更；不因父包是 MASTER 强制拆分或额外仪式）。', '## 拆分判断\n单变更。')
    .replace('## 总体方案\n待子包 brainstorm 完善。', `## 总体方案\n新增 ${fn} 函数并导出，附单测。`)
    .replace('| 操作 | 文件路径 | 说明 |\n|---|---|---|\n', `| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | app.js | 新增 ${fn} |\n| 新增 | NEW:${testFile} | 单测 |\n`)
    .replace('## 接口定义\n待子包 brainstorm 完善。', `## 接口定义\n- 新增 \`${fn}\` @app.js`)
    .replace('## 生命周期契约表\n待子包 brainstorm 完善（不适用时写明豁免）。', '## 生命周期契约表\n不适用：无生命周期变更。')
    .replace('## 数据模型\n待子包 brainstorm 完善（不适用时写明无 schema 变更）。', '## 数据模型\n无 schema 变更。')
    .replace('## 测试 seam 约定\n待子包 brainstorm 完善。', `## 测试 seam 约定\nnode --test ${testFile}`)
    .replace('## 兼容策略（brownfield 必填）\n待子包 brainstorm 完善。', '## 兼容策略（brownfield 必填）\n既有导出不变。')
    .replace('| 编号 | 风险 | 等级 | 应对策略 |\n|---|---|---|---|\n', '| 编号 | 风险 | 等级 | 应对策略 |\n|---|---|---|---|\n| R-01 | 无 | P2 | 接受 |\n')
    .replace('- [ ] 待子包 brainstorm 完成设计准入自审。', '- [x] 自审通过')
  writeFileSync(join(cd, 'design.md'), d)
  let q = readFileSync(join(cd, 'requirements.md'), 'utf8')
  q = q.replace(/<!--SKELETON:TODO[\s\S]*?-->\n/, '').replace('| 待子包 brainstorm 明确 | 待补充 |', '| 开发者 | 使用新函数 |')
  q = q.replace(/### FR-01: 待子包 brainstorm 完善[^\n]*\nGiven[^\n]*\nWhen[^\n]*\nThen[^\n]*/, `### FR-01: ${fr.title}\nGiven 两个数字\nWhen 调用 ${fn}\nThen ${fr.then}`)
  q = q.replace('- 兼容性：待子包 brainstorm 明确', '- 兼容性：既有导出不变')
  q = q.replace(/FR-01: （待填[^\n]*/, `FR-01: ${testFile}「${fr.testName}」`)
  writeFileSync(join(cd, 'requirements.md'), q)
  writeFileSync(join(cd, 'tasks.md'), readFileSync(join(cd, 'tasks.md'), 'utf8').replace(/<!--SKELETON:TODO[\s\S]*?-->\n/, '').replace(/- \[ \] task-01: 待 plan 阶段展开[^\n]*/, `- [x] task-01: 新增 ${fn} 导出与单测`))
}

export function writeChildCode(repo, { fn, testFile, expr, expected, testName, change, failFirst = false }) {
  const { cwd } = repo
  appendFileSync(join(cwd, 'app.js'), `\nmodule.exports.${fn} = (a, b) => ${failFirst ? expr.replace(/^\((.*)\)$/, '$1') + ' + 1' : expr}\n`)
  try { mkdirSync(join(cwd, 'test')) } catch { /* exists */ }
  writeFileSync(join(cwd, testFile), `import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { createRequire } from 'node:module'\nconst require = createRequire(import.meta.url)\ntest('${testName}', () => { assert.equal(require('../app.js').${fn}(2, 3), ${expected}) })\n`)
  commitAll(cwd, `feat: ${fn} (${change} task-01)`, ['app.js', testFile])
}

export function registerStageReview(repo, cn, stage, { specVerdict = 'pass', qualityVerdict = 'pass', reviewedFiles = null, generatedAt = new Date().toISOString() } = {}) {
  const rf = join(tmpdir(), `review-${stage}-${cn}-${Date.now()}.json`)
  // reviewType 须与 src/stage-review.js STAGE_REVIEW_TYPE 同源映射（brainstorm→design / plan→plan / execute→acceptance）——
  // 按需独立评审下 MASTER 子包 plan 阶段也为 independent（门硬校验 reviewType，写错即 gate_failed）。
  const reviewType = stage === 'plan' ? 'plan' : stage === 'execute' ? 'acceptance' : 'design'
  writeFileSync(rf, JSON.stringify({ schemaVersion: 1, reviewType, specVerdict, qualityVerdict, reviewedFiles: reviewedFiles || [`changes/${cn}/design.md`, `changes/${cn}/plan.md`], docHash: '0'.repeat(64), generatedAt, reviewerNotes: '评审通过（测试扮演评审子代理）' }, null, 2))
  return cli(repo.cwd, ['register-stage-review', '--change', cn, '--stage', stage, '--from', rf])
}

/** 通用 run 阶段驱动：waiting 步 --continue 回答、审查步登记 review、其余 --done；返回是否 completed。 */
export async function driveRunStage(repo, pm, cn, stage, { maxIter = 30 } = {}) {
  let r = cli(repo.cwd, ['run', stage, '--change', cn])
  if (r.status !== 0) return { ok: false, reason: 'render', out: r.out }
  for (let i = 0; i < maxIter; i++) {
    const st = await readStage(pm, repo.cwd, cn, stage)
    if (!st) return { ok: false, reason: 'no-stage', out: r.out }
    if (st.status === 'completed') return { ok: true }
    const step = (st.steps || []).find((s) => s.status !== 'completed')
    if (!step) return { ok: st.status === 'completed', reason: st.status, out: r.out }
    if (step.status === 'waiting') {
      const rc = cli(repo.cwd, ['run', stage, '--continue', '--answer', '按你建议', '--change', cn])
      if (rc.status !== 0) return { ok: false, reason: `continue:${step.name}`, out: rc.out }
      continue
    }
    if (/审查|Grill|评审/.test(step.name)) {
      const rr = registerStageReview(repo, cn, stage)
      if (rr.status !== 0) return { ok: false, reason: `register-review:${step.name}`, out: rr.out }
    }
    r = cli(repo.cwd, ['run', stage, '--done', '--output', `${step.name} 完成（测试扮演 agent）`, '--change', cn])
    if (r.status !== 0) {
      if (/必须先等待用户输入|先等待用户/.test(r.out)) {
        const rw = cli(repo.cwd, ['run', stage, '--wait', '--reason', '等待用户输入（测试）', '--change', cn])
        if (rw.status !== 0) return { ok: false, reason: `wait:${step.name}`, out: rw.out }
        continue
      }
      return { ok: false, reason: `done:${step.name}`, out: r.out.slice(-1800) }
    }
  }
  return { ok: false, reason: 'max-iter', out: r.out }
}

/**
 * 真实跑子包测试并写冒烟证据（Wave 10 / D-019@v1）：证据文件记录真实退出码、`tests/pass/fail` 解析值与 stdout/stderr 尾部；
 * exit≠0 / 零测试 / 解析不到测试计数 / spawn 异常一律 throw——不生成成功证据、不继续 flow done（不跳过、不削弱既有实测门）。
 * 返回证据文件路径（仅通过时）。
 */
export function runSmokeEvidence(repo, { testFile, child, cwd = repo.cwd }) {
  const smoke = join(tmpdir(), `smoke-${child}-${process.pid}.log`)
  let exitCode = 0
  let stdout = ''
  let stderr = ''
  let spawnError = null
  // 嵌套 node --test（本 harness 自身在测试 runner 内运行）时继承的 NODE_TEST_CONTEXT=child-v8 会让子进程 stdout 为空
  //（走内部序列化通道）——原实现 catch 后固定 exit=0 正因此从未暴露输出缺失；剔除后子进程按 spec/TAP reporter 正常输出汇总行
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  try {
    stdout = String(execFileSync(process.execPath, ['--test', testFile], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env }) || '')
  } catch (e) {
    exitCode = typeof e.status === 'number' ? e.status : (typeof e.code === 'number' ? e.code : 1)
    stdout = String(e.stdout || '')
    stderr = String(e.stderr || '')
    spawnError = e.message || String(e)
  }
  // node --test 汇总行：spec reporter「ℹ tests N」/ TAP「# tests N」两种形态兼容
  const num = (re) => { const m = re.exec(stdout) || re.exec(stderr); return m ? Number(m[1]) : null }
  const tests = num(/(?:ℹ|#)\s*tests\s+(\d+)/)
  const pass = num(/(?:ℹ|#)\s*pass\s+(\d+)/)
  const fail = num(/(?:ℹ|#)\s*fail\s+(\d+)/)
  // 零用例静态判定：Node 把「文件成功加载」本身计为 1 个 pass（reporter 层区分不了文件级与用例级），
  // 源码未注册任何 test/it/describe 用例即视为测试未执行——不信 runner 的 tests 计数单边。
  // 先剥离块注释/行注释再判定（Stage Review P2-4：注释里的 `test(` 不得冒充用例注册）
  let srcRegistered = null
  try {
    const src = readFileSync(join(cwd, testFile), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
    srcRegistered = /\b(?:test|it|describe)\s*\(/.test(src)
  } catch { srcRegistered = null }
  const ok = exitCode === 0 && srcRegistered === true && tests !== null && tests > 0 && fail === 0
  writeFileSync(smoke, [
    `node --test ${testFile}`,
    `exit=${exitCode}`,
    `tests=${tests ?? 'unknown'} pass=${pass ?? 'unknown'} fail=${fail ?? 'unknown'}`,
    `source_registers_cases=${srcRegistered === null ? 'unreadable' : srcRegistered}`,
    `verdict=${ok ? 'PASS' : 'FAIL'}`,
    '',
    stdout.slice(-4000),
    stderr ? `\n[stderr]\n${stderr.slice(-2000)}` : '',
    spawnError ? `\n[error]\n${spawnError}` : '',
  ].join('\n'))
  if (!ok) {
    const why = srcRegistered === false ? '测试文件未注册任何 test/it/describe 用例（零测试，测试未执行）' : srcRegistered === null ? '测试文件不可读' : `exit=${exitCode} tests=${tests} fail=${fail}`
    throw new Error(`子包冒烟测试未通过（${why}）——测试未执行/失败/异常时禁止生成成功证据并继续 flow done：${testFile}\n证据：${smoke}\n${(stdout + stderr).slice(-1200)}`)
  }
  return smoke
}

/** 子包走 run 完整路径交付：brainstorm → plan → execute --done（CLI 签发 deliveryRoundId）。 */
export async function deliverChildFull(repo, pm, child, { fn = 'sub', testFile = 'test/sub.test.mjs', expr = 'a - b', expected = -1, fr = { title: 'sub 导出', then: '必须返回差值', testName: 'sub 返回差值' } } = {}) {
  fillChildBrainstormSpec(repo, child, { fn, testFile, fr })
  let d = await driveRunStage(repo, pm, child, 'brainstorm')
  if (!d.ok) throw new Error(`child ${child} brainstorm 驱动失败（${d.reason}）：` + d.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
  // plan 产物（agent）：plan.md + TaskCard + symbol-impact
  const cd = join(repo.specBase, 'changes', child)
  mkdirSync(join(cd, 'tasks'), { recursive: true })
  writeFileSync(join(cd, 'plan.md'), `---\nauthor: t\ncreated_at: 2026-12-15 00:00:00\nplan_level: light\n---\n# 实现计划（Plan）— ${child}\n\n## 任务总表\n\n| 编号 | 任务 | Wave | 优先级 | 依赖 | 覆盖 FR/D | 说明 |\n|---|---|---|---|---|---|---|\n| task-01 | 新增 ${fn} 导出与单测 | W1 | P1 | — | FR-01 | app.js + ${testFile} |\n`)
  writeFileSync(join(cd, 'tasks', 'task-01.md'), ['---', 'id: task-01', `title: 'add ${fn}'`, `title_zh: '新增 ${fn} 导出与单测'`, 'author: t', 'generated_by: manual', 'created_at: 2026-12-15 00:00:00', 'priority: P1', 'depends_on: []', 'blocks: []', 'requirement_ids: [FR-01]', 'decision_ids: []', 'allowed_paths:', '  - app.js', `  - NEW:${testFile}`, 'target_files:', '  - app.js', `  - NEW:${testFile}`, 'goal: >', `  新增 ${fn} 导出与单测`, 'implementation:', `  - app.js 增加 ${fn}`, `  - ${testFile}`, 'acceptance:', `  - node --test ${testFile} 通过`, 'verify:', `  - node --test ${testFile}`, 'constraints:', '  - 不改既有导出', '---', ''].join('\n'))
  writeFileSync(join(cd, 'symbol-impact.md'), '---\nauthor: t\ncreated_at: 2026-12-15 00:00:00\n---\n# 符号影响面\n\n| task | 变更类型 | 受影响调用点 | 是否在范围内 | 说明 |\n|---|---|---|---|---|\n| task-01 | 新增导出 | 无 | 是 | 无签名级变更 |\n')
  d = await driveRunStage(repo, pm, child, 'plan')
  if (!d.ok) throw new Error(`child ${child} plan 驱动失败（${d.reason}）：` + String(d.out).slice(-1800))
  writeChildCode(repo, { fn, testFile, expr, expected, testName: fr.testName, change: child })
  d = await driveRunStage(repo, pm, child, 'execute')
  if (!d.ok) throw new Error(`child ${child} execute 驱动失败（${d.reason}）：` + d.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
  const ownPath = join(cd, 'master-ownership.json')
  return JSON.parse(readFileSync(ownPath, 'utf8'))
}

/** 轻量子包收编 + 补 Design Record/FR + verify-drafts + approve（deliverChildLightweight 前半段；E2E-21 P0-16 复用）。 */
export function prepareChildLightweightSpec(repo, child, { fn = 'multiply', testFile = 'test/multiply.test.mjs', fr = { title: 'multiply 导出', then: '必须返回乘积', testName: 'multiply 返回乘积' } } = {}) {
  const { cwd, specBase } = repo
  const cd = join(specBase, 'changes', child)
  let r = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', child, '--no-prestage'])
  if (r.status !== 0) throw new Error('flow start failed: ' + r.out.slice(-500))
  // Design Record（机器稿 + agent 作答）：每节问题下一行写答案
  let d = readFileSync(join(cd, 'design.md'), 'utf8')
  if (!/## 做法概述/.test(d)) throw new Error('收编后 design.md 非 Design Record 机器稿：' + d.slice(0, 200))
  d = d.replace(/(## 做法概述\n\n(?:[^\n]*\n)*?\n)/, `$1新增 ${fn} 并导出，附单测。\n\n`)
    .replace(/(## 接口契约\n\n(?:[^\n]*\n)*?\n)/, `$1- 新增 \`${fn}\` @app.js\n`)
    .replace(/(## 边界与并发[^\n]*\n\n(?:[^\n]*\n)*?\n)/, '$1四问均不适用：纯函数无状态。\n\n')
    .replace(/(## 风险与死路\n\n(?:[^\n]*\n)*?\n)/, '$1风险：无；未尝试其他方案。\n\n')
  // 「入口与边界」：机器表头已预填，agent 在表尾追加数据行
  d = d.replace(/\s*$/, `\n| 调用 ${fn} | ${fr.then} | 高 | FR-01 | — |\n`)
  writeFileSync(join(cd, 'design.md'), d)
  let q = readFileSync(join(cd, 'requirements.md'), 'utf8')
  q = q.replace(/<!--SKELETON:TODO[\s\S]*?-->\n/, '').replace('| 待子包 brainstorm 明确 | 待补充 |', '| 开发者 | 使用新函数 |')
  q = q.replace(/### FR-01: 待子包 brainstorm 完善[^\n]*\nGiven[^\n]*\nWhen[^\n]*\nThen[^\n]*/, `### FR-01: ${fr.title}\nGiven 两个数字\nWhen 调用 ${fn}\nThen ${fr.then}`)
  q = q.replace('- 兼容性：待子包 brainstorm 明确', '- 兼容性：既有导出不变')
  q = q.replace(/FR-01: （待填[^\n]*/, `FR-01: ${testFile}「${fr.testName}」`)
  writeFileSync(join(cd, 'requirements.md'), q)
  writeFileSync(join(cd, 'tasks.md'), readFileSync(join(cd, 'tasks.md'), 'utf8').replace(/<!--SKELETON:TODO[\s\S]*?-->\n/, '').replace(/- \[ \] task-01: 待 plan 阶段展开[^\n]*/, `- [x] task-01: 新增 ${fn} 导出与单测`))
  r = cli(cwd, ['flow', 'verify-drafts', '--change', child])
  if (r.status !== 0) throw new Error('verify-drafts failed: ' + r.out.slice(-1500))
  r = cli(cwd, ['flow', 'approve', '--change', child, '--user-confirmed'])
  if (r.status !== 0) throw new Error('flow approve failed: ' + r.out.slice(-300))
}

/** 子包走 flow 轻量路径交付：flow start 收编骨架 → 补 Design Record/FR → approve → 改码提交 → flow done（归档子步签发轮次）。 */
export async function deliverChildLightweight(repo, child, { fn = 'multiply', testFile = 'test/multiply.test.mjs', expr = 'a * b', expected = 6, fr = { title: 'multiply 导出', then: '必须返回乘积', testName: 'multiply 返回乘积' }, autoThicken = false, logDir, afterAutoThicken = null } = {}) {
  const { cwd, specBase } = repo
  const cd = join(specBase, 'changes', child)
  prepareChildLightweightSpec(repo, child, { fn, testFile, fr })
  let r = null
  if (autoThicken) {
    // 真实自动升厚：先提交失败测试 → flow done 实测失败 → CLI 自动升厚（tier thick + upgrade_reason）
    writeChildCode(repo, { fn, testFile, expr, expected, testName: fr.testName, change: child, failFirst: true })
    r = cli(cwd, ['flow', 'done', '--change', child, '--acceptance', 'skip'])
    if (r.status === 0) throw new Error('失败测试下 flow done 不应成功')
    const fs = readFileSync(join(cd, 'flow-state.yaml'), 'utf8')
    if (!/^tier: thick$/m.test(fs) || !/^upgrade_reason:/m.test(fs)) throw new Error('未自动升厚：' + fs.split('\n').slice(0, 6).join(' | ') + ' ||| flow done 输出尾：' + r.out.slice(-1200))
    // 升厚未完成态钩子（E2E-5 负例：此刻子包 flow-state 子步未齐，父包侧不得计入交付）
    if (typeof afterAutoThicken === 'function') await afterAutoThicken()
    git(cwd, ['checkout', '--', 'app.js', testFile])
    writeChildCode(repo, { fn, testFile, expr, expected, testName: fr.testName, change: child })
  } else {
    writeChildCode(repo, { fn, testFile, expr, expected, testName: fr.testName, change: child })
  }
  const smoke = runSmokeEvidence(repo, { testFile, child })
  r = cli(cwd, ['flow', 'done', '--change', child, '--acceptance', 'agent', '--evidence', smoke])
  if (r.status === 0) return JSON.parse(readFileSync(join(specBase, 'changes', 'archive', child, 'master-ownership.json'), 'utf8'))
  if (!/review\.json/.test(r.out)) throw new Error('flow done 阻断于非评审子步：' + r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | '))
  // 评审子代理产物：review.json（按任务书 schema）
  const head = git(cwd, ['rev-parse', 'HEAD'])
  writeFileSync(join(cd, 'review.json'), JSON.stringify({ schemaVersion: 1, change: child, reviewer: 'subagent', verdict: 'PASS', reviewedAgainst: head, findings: [], dimensionNotes: { 乱序: 'n/a', 并发: 'n/a', 切换: 'n/a', 作用域: 'n/a' }, reviewedAt: new Date().toISOString() }, null, 2) + '\n')
  r = cli(cwd, ['flow', 'done', '--change', child, '--acceptance', 'agent', '--evidence', smoke])
  if (r.status !== 0) throw new Error('flow done failed: ' + r.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 8).join(' | '))
  return JSON.parse(readFileSync(join(specBase, 'changes', 'archive', child, 'master-ownership.json'), 'utf8'))
}

/** 父包 execute 联验报告（agent 产物；绑定值读自 CLI 写出的 master.json 与各子包 ownership）。 */
export function writeJointReport(repo, parent, { fileName = 'joint-acceptance-report.md', verdict = 'accepted', revisionOverride = null, childrenOverride = null } = {}) {
  const pd = join(repo.specBase, 'changes', parent)
  const master = JSON.parse(readFileSync(join(pd, 'master.json'), 'utf8'))
  const children = []
  for (const c of master.active.children.filter((x) => x.required !== false)) { // r7：可选子包不进联验（jointReportBindingIssues 对 extra 报 children_extra）
    const ownP = [join(repo.specBase, 'changes', c.dir, 'master-ownership.json'), join(repo.specBase, 'changes', 'archive', c.dir, 'master-ownership.json')].find((p) => existsSync(p))
    const own = JSON.parse(readFileSync(ownP, 'utf8'))
    children.push({ childId: c.id, deliveryRoundId: own.deliveryRoundId })
  }
  const list = childrenOverride || children
  const p = join(pd, fileName)
  writeFileSync(p, ['---', 'kind: joint-acceptance-report', 'schemaVersion: 1', `parentId: ${parent}`, `revision: ${revisionOverride ?? master.active.revision}`, `digest: "${master.active.digest}"`, 'children:',
    ...list.map((c) => `  - childId: ${c.childId}\n    deliveryRoundId: "${c.deliveryRoundId}"`),
    `verdict: ${verdict}`, '---', '', '# 联合验收报告（Joint Acceptance Report）', '', '逐子包核对交付证据与验收标准：全部通过。', ''].join('\n'))
  return p
}

/** 父包：plan.md + 进度种子（plan completed、execute 除末步外 completed）→ 真实 register-stage-review 登记 execute QA。 */
export async function seedParentExecute(repo, pm, parent) {
  const { cwd, specBase } = repo
  let r = cli(cwd, ['run', 'plan', '--change', parent]); if (r.status !== 0) throw new Error('plan render: ' + r.out.slice(-300))
  writeFileSync(join(specBase, 'changes', parent, 'plan.md'), '---\nauthor: t\ncreated_at: 2026-12-15 00:00:00\nplan_level: light\n---\n# 实现计划（Plan）— 测试父包\n\n## 任务总表\n\n| 编号 | 任务 | Wave | 优先级 | 依赖 | 覆盖 FR/D | 说明 |\n|---|---|---|---|---|---|---|\n| task-01 | 父包自身任务 | W1 | P1 | — | FR-01 | 无代码 |\n')
  const planSteps = (await readStage(pm, cwd, parent, 'plan')).steps.map((s) => s.name)
  await seedStage(pm, cwd, parent, 'plan', planSteps.map((n) => ({ name: n, status: 'completed', completedAt: '2026/12/15 00:00:00' })), 'completed')
  r = cli(cwd, ['run', 'execute', '--change', parent]); if (r.status !== 0) throw new Error('execute render: ' + r.out.slice(-300))
  const exSteps = (await readStage(pm, cwd, parent, 'execute')).steps.map((s) => s.name)
  await seedStage(pm, cwd, parent, 'execute', exSteps.map((n, i) => i < exSteps.length - 1 ? { name: n, status: 'completed', completedAt: '2026/12/15 00:00:00' } : { name: n, status: 'pending' }))
  r = registerStageReview(repo, parent, 'execute', { reviewedFiles: [`changes/${parent}/design.md`, `changes/${parent}/plan.md`] })
  if (r.status !== 0) throw new Error('register parent QA failed: ' + r.out.slice(-300))
}

/** 父包真实 run execute --done（末步，触发完成门固定序 → 自动联合验收）。 */
export function parentExecuteDone(repo, parent) {
  return cli(repo.cwd, ['run', 'execute', '--done', '--output', '父包 execute 完成（测试扮演 agent）', '--change', parent])
}

/** 父包 execute 已完成形态（外部复现口径：尚无 joint-acceptance.json 时归档入口可达）——进度种子，不经完成门。 */
export async function seedParentExecuteCompleted(repo, pm, parent) {
  await seedParentExecute(repo, pm, parent)
  const st = await readStage(pm, repo.cwd, parent, 'execute')
  await seedStage(pm, repo.cwd, parent, 'execute', (st?.steps || []).map((s) => ({ name: s.name, status: 'completed', completedAt: '2026/12/15 00:00:00' })), 'completed')
}

/** 真实 run archive 全步驱动（渲染准入 → 实测门 → distill → module-impact → 确认归档）；--confirm 对非确认步无副作用，恒带。 */
export function driveArchive(repo, parent) {
  let r = cli(repo.cwd, ['run', 'archive', '--change', parent])
  if (r.status !== 0) return { ok: false, stage: 'render', out: r.out }
  for (let i = 0; i < 6; i++) {
    r = cli(repo.cwd, ['run', 'archive', '--done', '--confirm', '--output', '归档子步完成（测试扮演 agent）', '--change', parent])
    if (r.status !== 0) return { ok: false, stage: `done-${i}`, out: r.out }
    if (existsSync(join(repo.specBase, 'changes', 'archive', parent))) return { ok: true, out: r.out }
  }
  return { ok: false, stage: 'loop-end', out: r.out }
}

export function cleanupRepo(repo) { try { rmSync(repo.cwd, { recursive: true, force: true }) } catch { /* SQLite 句柄占用时留痕 */ } }

import { createHash } from 'node:crypto'
/** 模拟「旧规则下已批准」的历史依赖阶段形态（如 phase=build）：改写 CLI 写出的 master.json active.dependencies 并同步 active.digest 与 approvals/r<N>.json 回执摘要。
 *  用于复现外部核查真实案例（新 CLI 已在结构校验层拒绝非法 phase，无法经真实确认拆分产生该形态）；交付/轮次/归属仍全由 CLI 写出。 */
export async function simulateLegacyPhase(repo, parent, deps) {
  const DC = await import(new URL('../src/delivery-canonical.js', import.meta.url).href)
  const mp = join(repo.specBase, 'changes', parent, 'master.json')
  const m = JSON.parse(readFileSync(mp, 'utf8'))
  m.active.dependencies = deps
  m.active.digest = DC.computeManifestDigest(m.active)
  writeFileSync(mp, JSON.stringify(m, null, 2) + '\n')
  const ap = join(repo.specBase, 'changes', parent, 'approvals', 'r' + m.active.revision + '.json')
  const a = JSON.parse(readFileSync(ap, 'utf8'))
  a.digest = m.active.digest
  writeFileSync(ap, JSON.stringify(a, null, 2) + '\n')
  return m
}
