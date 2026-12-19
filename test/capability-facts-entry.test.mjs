/**
 * capability-facts-entry.test.mjs — 真实 CLI 双入口（brainstorm / flow start）与恢复对照回归
 * （2026-12-14-runtime-capability-facts，子包 A / FR-03 + 总体 MASTER FR-01、FR-06 样本证据）
 *
 * 覆盖：
 *   1. brainstorm 首次（无 plan.md，存在项目侧有效注册）在「早期规模筛查」前展示工具支持、注册来源与写权限未核验；
 *      命中 step-guide 静态缓存复入且配置改变后，动态段仍刷新最新事实且静态指纹不变。
 *   2. brainstorm 恢复直接落在 Step 3「对话式探索与需求澄清」时仍展示刷新后的当前能力事实。
 *   3. brainstorm burst 合并渲染（SILLYSPEC_STAGE_BURST=1）：全阶段多步共享本次观察上下文，同一项目只读一次。
 *   4. flow start 三入口（fresh / adopt / resume）在选道/行动建议前统一注入同口径能力事实：
 *      - fresh 无 plan.md 有效注册：跨仓清单写法提示的仓数与来源与能力事实同源，绝不把规范侧仓数当作项目注册数；
 *      - fresh 知识库损坏（INDEX.md 为目录等）不吞掉能力事实；
 *      - adopt（收编自 brainstorm）：收编横幅先于【你要做的】展示能力事实；
 *      - resume（重入恢复）：配置修改/路径失效后展示最新事实，且绝不覆盖已有 cross_baselines！
 *   5. 双根冲突（项目侧 vs 规范侧异值 / 仅规范侧登记）：两入口一致仅采信项目侧，规范侧单独提示且不伪装为已注册。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ProgressManager } from '../src/progress.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

function initGitRepo(prefix = 'cfe-') {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  const git = (args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim()
  git(['init', '-q'])
  git(['config', 'user.email', 't@t'])
  git(['config', 'user.name', 't'])
  writeFileSync(join(cwd, 'README.md'), 'init\n', 'utf8')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'init'])
  return { cwd, git }
}

function cli(cwd, args, extraEnv = {}) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0', ...extraEnv },
  })
}

function rmSafe(p) {
  try { rmSync(p, { recursive: true, force: true }) } catch { /* Windows EPERM 可接受 */ }
}

function closeDb(cwd) {
  const key = join(cwd, '.sillyspec', '.runtime', 'sillyspec.db')
  try {
    const db = ProgressManager._dbPool.get(key)
    if (db) { try { db.close() } catch {} ProgressManager._dbPool.delete(key) }
  } catch {}
}

test('1. brainstorm 首访（无 plan.md）在早期规模筛查前展示事实；缓存复入配置变更后刷新事实且静态指纹不变', () => {
  const { cwd } = initGitRepo('cfe-bs1-')
  const peerA = initGitRepo('cfe-peer-a-').cwd
  const peerB = initGitRepo('cfe-peer-b-').cwd
  const cn = '2026-12-14-bs-facts-cache'
  try {
    mkdirSync(join(cwd, '.sillyspec', 'changes', cn), { recursive: true })
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), `repos:\n  tools: ${peerA.replace(/\\/g, '/')}\n`, 'utf8')
    const pm = new ProgressManager()
    pm.initChange(cwd, cn)
    closeDb(cwd)

    // 首次 run brainstorm（Step 1 noAI 自动过，进入 Step 2）
    const r1 = cli(cwd, ['run', 'brainstorm', '--change', cn], { SILLYSPEC_STEP_GUIDE: '1', SILLYSPEC_STAGE_BURST: '0' })
    assert.equal(r1.status, 0, `首访 brainstorm 失败: ${r1.stdout}\n${r1.stderr}`)
    const out1 = r1.stdout
    const factsIdx = out1.indexOf('🔎 运行时能力事实')
    const triageIdx = out1.indexOf('### 早期规模筛查')
    assert.ok(factsIdx !== -1, `首访输出必须含运行时能力事实段：\n${out1.slice(0, 800)}`)
    assert.ok(triageIdx !== -1 && factsIdx < triageIdx, `能力事实必须先于早期规模筛查（${factsIdx} vs ${triageIdx}）`)
    assert.ok(out1.includes('支持按任务跨仓'), '含工具能力支持声明')
    assert.ok(out1.includes('tools 已注册，目录可见，写权限未核验'), `含项目侧仓键状态：${out1.slice(factsIdx, factsIdx + 500)}`)
    assert.ok(!out1.includes(peerA) && !out1.includes(peerA.replace(/\\/g, '/')), '输出不泄露绝对路径')

    // 确认已生成 step-guide 状态并记录静态指纹
    const stateFile = join(cwd, '.sillyspec', '.runtime', 'step-guide-state', `brainstorm-step1-${cn}.json`)
    assert.ok(existsSync(stateFile), 'step-guide 状态已落盘')
    const fp1 = JSON.parse(readFileSync(stateFile, 'utf8')).fingerprint

    // 变更配置后再复入同一步：命中静态指引缓存，但动态段必须刷新出最新仓名 extra，不再滞留旧 tools
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), `repos:\n  extra: ${peerB.replace(/\\/g, '/')}\n`, 'utf8')
    const r2 = cli(cwd, ['run', 'brainstorm', '--change', cn], { SILLYSPEC_STEP_GUIDE: '1', SILLYSPEC_STAGE_BURST: '0' })
    assert.equal(r2.status, 0, `复入 brainstorm 失败: ${r2.stdout}\n${r2.stderr}`)
    assert.ok(r2.stdout.includes('步骤指引未变'), '命中 step-guide 静态缓存')
    assert.ok(r2.stdout.includes('🔎 运行时能力事实'), '动态注入段附录仍呈现能力事实')
    assert.ok(r2.stdout.includes('extra 已注册，目录可见'), '复入动态段反映最新配置 extra')
    assert.ok(!r2.stdout.includes('tools 已注册'), '复入动态段不滞留已移除的旧仓 tools')
    const fp2 = JSON.parse(readFileSync(stateFile, 'utf8')).fingerprint
    assert.equal(fp2, fp1, '静态指纹不受实时配置与时间戳变化污染')
  } finally {
    closeDb(cwd)
    rmSafe(cwd); rmSafe(peerA); rmSafe(peerB)
  }
})

test('2. brainstorm 恢复直接落在 Step 3「对话式探索与需求澄清」时仍展示刷新后的当前能力事实', async () => {
  const { cwd } = initGitRepo('cfe-bs3-')
  const peer = initGitRepo('cfe-bs3-peer-').cwd
  const cn = '2026-12-14-bs-step3-resume'
  try {
    mkdirSync(join(cwd, '.sillyspec', 'changes', cn), { recursive: true })
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), `repos:\n  companion: ${peer.replace(/\\/g, '/')}\n`, 'utf8')
    const pm = new ProgressManager()
    pm.initChange(cwd, cn)
    const p = pm.read(cwd, cn)
    const names = ['进度确认', '加载项目上下文', '对话式探索与需求澄清', '提出 2-3 种方案', '分段展示设计', '写设计文档并自审', 'Design Grill 交叉审查', '生成规范文件']
    p.currentChange = cn
    p.currentStage = 'brainstorm'
    p.stages = {
      brainstorm: {
        status: 'in-progress',
        steps: names.map((name, i) => ({ name, status: i < 2 ? 'completed' : 'pending' })),
      },
    }
    pm._write(cwd, p, cn)
    closeDb(cwd)

    const r = cli(cwd, ['run', 'brainstorm', '--change', cn], { SILLYSPEC_STAGE_BURST: '0' })
    assert.equal(r.status, 0, `恢复 Step 3 失败: ${r.stdout}\n${r.stderr}`)
    assert.ok(r.stdout.includes('Step 3/8: 对话式探索与需求澄清'), '确实直接落在 Step 3')
    assert.ok(r.stdout.includes('🔎 运行时能力事实'), '恢复落在 Step 3 仍呈现当次能力事实')
    assert.ok(r.stdout.includes('companion 已注册，目录可见，写权限未核验'), 'Step 3 事实包含当前配置状态')
  } finally {
    closeDb(cwd)
    rmSafe(cwd); rmSafe(peer)
  }
})

test('3. brainstorm burst 合并渲染（SILLYSPEC_STAGE_BURST=1）：步骤正常注入且同次观察时间戳一致（只读一次）', () => {
  const { cwd } = initGitRepo('cfe-burst-')
  const peer = initGitRepo('cfe-burst-peer-').cwd
  const cn = '2026-12-14-bs-burst'
  try {
    mkdirSync(join(cwd, '.sillyspec', 'changes', cn), { recursive: true })
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), `repos:\n  shared: ${peer.replace(/\\/g, '/')}\n`, 'utf8')
    const pm = new ProgressManager()
    pm.initChange(cwd, cn)
    closeDb(cwd)

    const r = cli(cwd, ['run', 'brainstorm', '--change', cn], { SILLYSPEC_STAGE_BURST: '1', SILLYSPEC_STEP_GUIDE: '0' })
    assert.equal(r.status, 0, `burst brainstorm 失败: ${r.stdout}\n${r.stderr}`)
    assert.ok(r.stdout.includes('📦 burst 模式'), '进入 burst 合并渲染模式')
    assert.ok(r.stdout.includes('shared 已注册，目录可见，写权限未核验'), 'burst 输出含运行时能力事实')
    // 观察时间戳集合在本次 burst 渲染内恒为 1 个唯一值（同一观察上下文只读一次）
    const stamps = [...r.stdout.matchAll(/🔎 运行时能力事实（只读观察 · ([^；]+)；/g)].map((m) => m[1])
    assert.ok(stamps.length >= 2, `Step 2 与 Step 3 均注入观察事实（实得 ${stamps.length} 次）`)
    assert.equal(new Set(stamps).size, 1, `同次 burst 共享一次读取，时间戳唯一：${JSON.stringify(stamps)}`)
  } finally {
    closeDb(cwd)
    rmSafe(cwd); rmSafe(peer)
  }
})

test('4. flow start（fresh / resume）注入能力事实、知识异常不吞事实、恢复刷新且绝不覆盖 cross_baselines', () => {
  const { cwd } = initGitRepo('cfe-flow-')
  const peer1 = initGitRepo('cfe-flow-p1-')
  const peer2 = initGitRepo('cfe-flow-p2-')
  const cn = '2026-12-14-flow-facts-fresh-resume'
  const input = '验证能力事实在轻量入口的展示与恢复\n\n成功标准：\n- 输出运行时能力事实且不覆盖基线'
  try {
    mkdirSync(join(cwd, '.sillyspec', 'knowledge'), { recursive: true })
    // 故意把 knowledge/INDEX.md 建为目录制造知识读取异常，验证事实不被吞掉
    mkdirSync(join(cwd, '.sillyspec', 'knowledge', 'INDEX.md'), { recursive: true })
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), `repos:\n  svc: ${peer1.cwd.replace(/\\/g, '/')}\n`, 'utf8')
    const p1Head = peer1.git(['rev-parse', 'HEAD'])

    // fresh start
    const rFresh = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--input', input])
    assert.equal(rFresh.status, 0, `flow start fresh 失败: ${rFresh.stdout}\n${rFresh.stderr}`)
    const outF = rFresh.stdout
    const factsIdx = outF.indexOf('🔎 运行时能力事实')
    const selfCheckIdx = outF.indexOf('🔎 选道自检')
    assert.ok(factsIdx !== -1, `fresh 必须含运行时能力事实：\n${outF.slice(0, 600)}`)
    assert.ok(selfCheckIdx !== -1 && factsIdx < selfCheckIdx, `fresh 能力事实必须先于选道自检（${factsIdx} vs ${selfCheckIdx}）`)
    assert.ok(outF.includes('svc 已注册，目录可见，写权限未核验'), 'fresh 展示项目侧 svc 状态')
    assert.ok(outF.includes('本仓注册 1 个'), '跨仓写法提示仓数与事实同源')
    assert.ok(!outF.includes(peer1.cwd) && !outF.includes(peer1.cwd.replace(/\\/g, '/')), '不泄露绝对路径')

    // 读取并锁定初始 cross_baselines
    const statePath = join(cwd, '.sillyspec', 'changes', cn, 'flow-state.yaml')
    const beforeState = readFileSync(statePath, 'utf8')
    assert.ok(beforeState.includes(p1Head), `初始 cross_baselines 记录了 svc HEAD ${p1Head}`)

    // 修改配置：移除 svc（或指向失效路径）并新增 svc2，然后重入 flow start（resume）
    writeFileSync(
      join(cwd, '.sillyspec', 'local.yaml'),
      `repos:\n  svc: ${join(cwd, 'removed-dir').replace(/\\/g, '/')}\n  svc2: ${peer2.cwd.replace(/\\/g, '/')}\n`,
      'utf8',
    )
    const rResume = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', cn])
    assert.equal(rResume.status, 0, `flow start resume 失败: ${rResume.stdout}\n${rResume.stderr}`)
    const outR = rResume.stdout
    const rFactsIdx = outR.indexOf('🔎 运行时能力事实')
    const rNextIdx = outR.indexOf('- 下一步：')
    assert.ok(rFactsIdx !== -1, `resume 必须含刷新后的能力事实：\n${outR}`)
    assert.ok(rNextIdx !== -1 && rFactsIdx < rNextIdx, 'resume 事实在下一步建议之前')
    assert.ok(outR.includes('svc 已注册，路径缺失'), 'resume 立即反映 svc 路径失效')
    assert.ok(outR.includes('svc2 已注册，目录可见'), 'resume 立即反映新增 svc2')

    // 关键不变式：cross_baselines 绝不被恢复刷新覆盖
    const afterState = readFileSync(statePath, 'utf8')
    assert.ok(afterState.includes(p1Head), '原 svc cross_baselines 未被覆盖')
    assert.equal(afterState.includes('svc2:'), false, '恢复刷新不得把新仓写回 cross_baselines')
  } finally {
    rmSafe(cwd); rmSafe(peer1.cwd); rmSafe(peer2.cwd)
  }
})

test('5. flow start adopt（收编自 brainstorm）在【你要做的】前展示能力事实，且双根下仅规范侧不伪装为项目注册', () => {
  const { cwd } = initGitRepo('cfe-adopt-')
  const specRoot = mkdtempSync(join(tmpdir(), 'cfe-adopt-spec-'))
  const specPeer = initGitRepo('cfe-adopt-spec-peer-').cwd
  const cn = '2026-12-14-adopt-facts'
  try {
    // 规范侧放了 repos 注册 + brainstorm 产物；项目侧无 local.yaml
    writeFileSync(join(specRoot, 'local.yaml'), `repos:\n  specOnlyRepo: ${specPeer.replace(/\\/g, '/')}\n`, 'utf8')
    const chDir = join(specRoot, 'changes', cn)
    mkdirSync(chDir, { recursive: true })
    writeFileSync(join(chDir, 'proposal.md'), '# 提案书\n\n## 动机\n验证收编与规范侧分离\n', 'utf8')
    writeFileSync(join(chDir, 'design.md'), '---\nscale: small\n---\n# 设计\n', 'utf8')
    writeFileSync(join(chDir, 'requirements.md'), '# 需求\n\n### FR-01: 校验能力事实\n必须展示事实。\n', 'utf8')
    writeFileSync(join(chDir, 'tasks.md'), '# 任务\n\n- [ ] task-01: 验证\n', 'utf8')

    // 5a. adopt 路径（传 --spec-root 模拟平台模式双根分离）
    const rAdopt = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--spec-root', specRoot])
    assert.equal(rAdopt.status, 0, `flow start adopt 失败: ${rAdopt.stdout}\n${rAdopt.stderr}`)
    const outA = rAdopt.stdout
    const factsIdx = outA.indexOf('🔎 运行时能力事实')
    const todoIdx = outA.indexOf('【你要做的】')
    assert.ok(factsIdx !== -1 && todoIdx !== -1 && factsIdx < todoIdx, `adopt 事实先于【你要做的】（${factsIdx} vs ${todoIdx}）`)
    assert.ok(outA.includes('仅规范侧可见，执行侧未确认'), `双根分离下仅规范侧条目不得当作项目注册：\n${outA.slice(factsIdx, factsIdx + 500)}`)
    assert.ok(!outA.includes(specPeer) && !outA.includes(specPeer.replace(/\\/g, '/')), '不泄露规范侧绝对路径')

    // 5b. fresh 路径在双根仅规范侧有 repos 时，跨仓写法提示不得谎称「本仓注册 1 个」
    const cn2 = '2026-12-14-fresh-spec-only'
    const rFresh2 = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', cn2, '--spec-root', specRoot, '--input', '验证双根下不误报规范侧仓数\n\n成功标准：\n- 不把规范侧注册数当作项目注册数'])
    assert.equal(rFresh2.status, 0, `flow start fresh 双根失败: ${rFresh2.stdout}\n${rFresh2.stderr}`)
    assert.ok(rFresh2.stdout.includes('仅规范侧可见，执行侧未确认'), 'fresh 双根报告仅规范侧可见')
    assert.equal(rFresh2.stdout.includes('本仓注册 1 个'), false, '绝不把规范侧仓数伪报为本仓项目注册数')
  } finally {
    rmSafe(cwd); rmSafe(specRoot); rmSafe(specPeer)
  }
})
