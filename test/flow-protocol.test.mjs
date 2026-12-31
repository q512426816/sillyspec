/**
 * flow-protocol.test.mjs — 2-调用协议（R7 切片二 task-03 / D-002 D-003 D-007 / FR-03~06）
 *
 * 覆盖验收面：
 *   ① 机械 harness 2 调用走通轻量跑道：flow start → 造改动物 → flow done——全程仅两次 CLI
 *      协议调用（中间零协议必需交互），flow done exit 0 且 change 归档注销；
 *   ② flow start 重入 → 恢复简报（checkbox/提交/账本/dirty files 盘面状态→做到哪/剩什么/下一步）；
 *   ③ fail-closed 三句：实测失败=整单 FAIL exit≠0（不归档）；修复后重入断点续（已完成子步幂等跳过）
 *      ——翻转用 pass.flag 代码文件（local.yaml 是 gitignored 配置，改它不进门禁快照 overlay）；
 *   ④ flow.mode=legacy → flow start 拒跑 exit 2 指路 run <stage>（回滚一行 yaml）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const { cmdFlowStart, cmdFlowDone, readFlowState, writeFlowState } = await import('../src/flow.js')
// CLI 子进程消费形态（index.js case 'flow' → cmdFlow），静态零引用属预期——锚定存在性
if (typeof cmdFlowStart !== 'function' || typeof cmdFlowDone !== 'function' || typeof readFlowState !== 'function' || typeof writeFlowState !== 'function') throw new Error('flow.js 导出面缺失')

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

/** 造临时 git 仓 + local.yaml（test/lint 命令可注入）+ 基线提交。 */
function makeRepo({ testCmd = 'node -e "0"' } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'fp-'))
  const run = (args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim()
  run(['init', '-q'])
  run(['config', 'user.email', 't@t'])
  run(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  // flow: mode: thin——2026-09-22-stage-burst-fold 缺省翻 legacy 后轻量跑道测试需显式声明（①②③⑤⑥ 共用本造法；④ 另行整文件覆写 legacy）
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "' + testCmd + '"\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  writeFileSync(join(cwd, 'exit0.js'), '')
  run(['add', '.'])
  run(['commit', '-q', '-m', 'base'])
  return { cwd, run }
}

/** 跑一次 CLI（计一次协议调用）。 */
function cli(cwd, args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0' },
  })
}

/** agent 例行动作（双代格式：v2 纯 markdown 起草 2026-10-04-thin-docs-v2 / v1 AGENT 槽兼容）：
 *  design 四节作答 + FR 行为句 + 测试绑定行各写一笔。 */
function fillDesignSlots(cwd, change) {
  const base = join(cwd, '.sillyspec', 'changes', change)
  const dp = join(base, 'design.md')
  const rp = join(base, 'requirements.md')
  const dText = readFileSync(dp, 'utf8')
  if (/<!--AGENT:槽\d+/.test(dText)) {
    writeFileSync(dp, dText.replace(/(<!--AGENT:槽\d+[^\n]*-->)/g, '$1\n不适用：协议测试夹具——一行作答即合规'))
    writeFileSync(rp, readFileSync(rp, 'utf8')
      .replace(/(<!--AGENT:FR区[^\n]*-->)/g, '$1\n### FR-01: 协议测试夹具行为\nGiven 轻量变更在跑\nWhen flow done 执行\nThen 全部子步通过')
      .replace(/(<!--AGENT:测试绑定FR-\d+[^\n]*-->)/g, '$1\n不适用：协议测试夹具——无独立测试面'))
  } else {
    // v2：问题下方作答 + FR 行为句（强度词）+ 绑定行
    writeFileSync(dp, dText.replace(/^(本变更怎么解决问题|动哪些函数|逐行列出|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/gm, '$&\n不适用：协议测试夹具——一行作答即合规'))
    writeFileSync(rp, readFileSync(rp, 'utf8')
      .replace(/^- （待撰写.*$/gm, '- 系统 MUST 达成该条标准行为（协议夹具行为句）')
      .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：协议测试夹具——无独立测试面'))
  }
}

/** 用户批准 spec 断点（2026-10-04-thin-docs-v2：v2 起草变更的 done 前提）。 */
function approve(cwd, change) {
  const r = cli(cwd, ['flow', 'approve', '--change', change])
  assert.equal(r.status, 0, `flow approve 失败: ${r.stdout}\n${r.stderr}`)
  return r
}

test('① 机械 harness 2 调用走通轻量跑道：start→干活→done，仅两次协议调用，归档注销', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-01-flow-h2-t1'

  // 协议调用 1/2：flow start（--autopilot：本用例钉「2 次协议调用」身份——显式豁免 spec 断点
  // 人审；默认路径是 start→approve→done 三步，见 flow-draft.test ⑥）
  const s1 = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '加一个文件并补齐对应测试\n成功标准：\n- work.txt 生成且 flow done 全绿', '--autopilot'])
  assert.equal(s1.status, 0, `start 失败: ${s1.stderr}`)
  assert.match(s1.stdout, /协议调用 1\/2/)
  assert.match(s1.stdout, /交付纪律/, '先提交后 done 纪律行')
  assert.match(s1.stdout, /flow done/)
  assert.match(s1.stdout, /材料路径清单/)
  const specBase = join(cwd, '.sillyspec')
  assert.ok(existsSync(join(specBase, 'changes', change, 'flow-state.yaml')), 'flow-state 落盘')
  const st = readFileSync(join(specBase, 'changes', change, 'flow-state.yaml'), 'utf8')
  assert.match(st, /baseline_commit:/)
  assert.match(st, /tier: thin/)

  // agent 干活（非协议调用：纯文件+git）——token 提交配套全勾硬门（autopilot 自动勾 task-01）
  writeFileSync(join(cwd, 'work.txt'), 'done\n')
  execFileSync('git', ['add', 'work.txt'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `work (${change} task-01)`], { cwd, stdio: 'pipe' })
  fillDesignSlots(cwd, change)

  // 协议调用 2/2：flow done
  const s2 = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(s2.status, 0, `done 失败: ${s2.stdout}\n${s2.stderr}`)
  assert.match(s2.stdout, /flow done 完成（2\/2 协议调用收口）/)
  assert.equal(existsSync(join(specBase, 'changes', change)), false, '源目录已归档搬走')
  assert.ok(existsSync(join(specBase, 'changes', 'archive')), '归档目录在')
  rmSync(cwd, { recursive: true, force: true })
})

test('② flow start 重入 → 恢复简报（盘面状态信号：dirty/子步标记/下一步）', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-01-flow-h2-t2'
  assert.equal(cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '标题素材缺位用例改合规首行\n成功标准：\n- 夹具标准 A（清晰度门契约）']).status, 0)
  writeFileSync(join(cwd, 'wip.txt'), 'wip\n')
  const r = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '标题素材缺位用例改合规首行\n成功标准：\n- 夹具标准 A（清晰度门契约）'])
  assert.equal(r.status, 0)
  assert.match(r.stdout, /恢复简报/)
  assert.match(r.stdout, /dirty 文件 1 个/)
  assert.match(r.stdout, /活未干完/)
  assert.match(r.stdout, /flow done/)
  rmSync(cwd, { recursive: true, force: true })
})

test('③ fail-closed：实测失败=整单 FAIL exit≠0 不归档；修复后重入断点续（子步幂等跳过）', () => {
  const { cwd } = makeRepo({ testCmd: 'node check.js' })
  // 可翻转测试命令：pass.flag 在场→过（local.yaml gitignored 不进快照 overlay，故用代码文件翻转）
  writeFileSync(join(cwd, 'check.js'), "const { existsSync } = require('node:fs'); process.exit(existsSync('pass.flag') ? 0 : 1)\n")
  execFileSync('git', ['add', 'check.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', 'check'], { cwd, stdio: 'pipe' })
  // 基线对照必须通过：pass.flag 基线在场（否则基线-only 同样失败 → 归属 B 放行，走不到 fail-closed 门）
  writeFileSync(join(cwd, 'pass.flag'), '1\n')
  execFileSync('git', ['add', 'pass.flag'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', 'baseline flag'], { cwd, stdio: 'pipe' })
  const change = '2026-09-01-flow-h2-t3'
  // --no-review：本用例测 fail-closed 测试门，非评审面——声明一票豁免评审（名字撞 1/4 采样桶）
  assert.equal(cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '标题素材缺位用例改合规首行\n成功标准：\n- 夹具标准 A（清晰度门契约）', '--no-review']).status, 0)
  // 2026-09-26-dynamic-test-inference 迁移：commands.test 全量道退役——变更面放可翻转测试文件，
  // 动态子集实测它（本变更提交移除 pass.flag → 实测红；基线对照有 pass.flag → 绿，非基线存量）
  writeFileSync(join(cwd, 'work.test.mjs'), "import { test } from 'node:test'\nimport { existsSync } from 'node:fs'\nimport assert from 'node:assert/strict'\ntest('flip', () => { assert.ok(existsSync('pass.flag'), 'pass.flag 缺席=失败') })\n")
  execFileSync('git', ['add', 'work.test.mjs'], { cwd, stdio: 'pipe' })
  rmSync(join(cwd, 'pass.flag'), { force: true })
  execFileSync('git', ['add', 'pass.flag'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `work (${change} task-01)`], { cwd, stdio: 'pipe' })
  fillDesignSlots(cwd, change)
  approve(cwd, change)
  const specBase = join(cwd, '.sillyspec')

  // 嵌套 test-runner 防污染（实测注：内层 node --test 继承 NODE_TEST_CONTEXT 静默不跑）
  delete process.env.NODE_TEST_CONTEXT
  // 实测失败 → 整单 FAIL exit 1，change 仍 active（不可假绿）
  const fail = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(fail.status, 1, `首跑应整单 FAIL: ${fail.stdout}\n${fail.stderr}`)
  assert.match(fail.stdout + fail.stderr, /整单 FAIL/)
  assert.ok(existsSync(join(specBase, 'changes', change)), '未归档（归档子步未执行）')

  // 修复（pass.flag 提交回仓库——隔离快照取 HEAD 最终态，仅工作区未提交的修改不入快照）后重入：
  // artifacts 已完成幂等跳过，从 ledger 断点续。
  writeFileSync(join(cwd, 'pass.flag'), '1\n')
  execFileSync('git', ['add', 'pass.flag'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `fix pass.flag (${change})`], { cwd, stdio: 'pipe' })
  const retry = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(retry.status, 0, `重入失败: ${retry.stdout}\n${retry.stderr}`)
  assert.match(retry.stdout, /artifacts\(skip\)/, '已完成子步幂等跳过')
  assert.equal(existsSync(join(specBase, 'changes', change)), false, '重入后归档完成')
  // FR-10 失败升厚在案：tier=thick+upgrade_reason（born_face=thin 保归档不死锁）
  const archDir = readdirSync(join(specBase, 'changes', 'archive'))[0]
  const stFinal = readFileSync(join(specBase, 'changes', 'archive', archDir, 'flow-state.yaml'), 'utf8')
  assert.match(stFinal, /tier: thick/)
  assert.match(stFinal, /upgrade_reason: .*失败自动升厚/)
  assert.match(stFinal, /born_face: thin/)
  rmSync(cwd, { recursive: true, force: true })
})

test('④ flow.mode=legacy → flow start 拒跑 exit 2 指路 run <stage>（回滚一行）', () => {
  const { cwd } = makeRepo()
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node -e \\"0\\""\nflow:\n  mode: legacy\n')
  const r = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', '2026-09-02-flow-h2-t4'])
  assert.equal(r.status, 2)
  assert.match(r.stderr, /legacy/)
  assert.match(r.stderr, /run <stage>/)
  rmSync(cwd, { recursive: true, force: true })
})

test('⑤ 混跑回退写读两侧 + 升厚同意门：无 --upgrade-thick 拒跑；带 flag 落 legacy_fallback 留痕；flow done 拒裁 exit 2', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-01-flow-h2-t5'
  assert.equal(cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '标题素材缺位用例改合规首行\n成功标准：\n- 夹具标准 A（清晰度门契约）']).status, 0)
  // 同意门（2026-09-25-thin-upgrade-consent）：agent 不得自行升厚
  const blocked = cli(cwd, ['run', 'brainstorm', '--change', change])
  assert.equal(blocked.status, 2, '无同意 flag 应拒跑')
  assert.match(blocked.stderr, /需用户同意/)
  assert.match(blocked.stderr, /--upgrade-thick/)
  // 用户同意落痕 → 放行并落 legacy_fallback
  const mix = cli(cwd, ['run', 'brainstorm', '--change', change, '--upgrade-thick'])
  assert.equal(mix.status, 0, `带同意 flag 应放行: ${mix.stdout}\n${mix.stderr}`)
  assert.match(mix.stdout + mix.stderr, /经用户同意（--upgrade-thick 落痕）升厚/)
  const st = readFileSync(join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml'), 'utf8')
  assert.match(st, /legacy_fallback: true/)
  assert.match(st, /upgraded_by_consent:/, '同意时点留痕')
  // 读侧：flow done 拒裁并指路
  const done = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(done.status, 2)
  assert.match(done.stderr, /混跑回退 legacy/)
  rmSync(cwd, { recursive: true, force: true })
})

test('⑥ FR 索引提炼接线：轻量变更 flow done 后 requirements 进 knowledge/fr（无 design.md 走交付文件伪域）', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-01-flow-h2-t6'
  const s1 = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input',
    'backend 守护任务\n成功标准：\n- backend 守护行为 X 发生'])
  assert.equal(s1.status, 0, `start 失败: ${s1.stderr}`)
  const specBase = join(cwd, '.sillyspec')
  const reqs = readFileSync(join(specBase, 'changes', change, 'requirements.md'), 'utf8')
  assert.match(reqs, /### FR-01: backend 守护行为 X 发生/, 'requirements FR 标题锚=标准原文（v2 纯 markdown）')

  // agent 干活：交付文件落在 backend/ 目录（伪域路由信号；用 .txt——.py 交付物会触发门禁
  // python 环境探测族（P17 同族预存行为，无解释器即挂），与本测试目的无关）
  mkdirSync(join(cwd, 'backend', 'app'), { recursive: true })
  writeFileSync(join(cwd, 'backend', 'app', 'deliv.txt'), 'x\n')
  execFileSync('git', ['add', 'backend'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `deliv (${change} task-01)`], { cwd, stdio: 'pipe' })
  fillDesignSlots(cwd, change)
  approve(cwd, change)

  const s2 = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(s2.status, 0, `done 失败: ${s2.stdout}\n${s2.stderr}`)
  const frFile = join(specBase, 'knowledge', 'fr', 'auto-backend.md')
  assert.ok(existsSync(frFile), 'FR 索引条目落盘（auto-backend 伪域——无 design.md 时按交付文件路由）')
  const frText = readFileSync(frFile, 'utf8')
  assert.match(frText, /^## FR-auto-backend-[0-9a-z]+ /m, 'FR 索引条目落盘（auto-backend 伪域，哈希式 FR ID）')
  assert.match(frText, new RegExp(`变更：${change}`))
  rmSync(cwd, { recursive: true, force: true })
})

test('⑥b 设计记录空槽拒收（CLI 级）：不填 design 槽 → done exit 1 点名空槽；填后放行归档', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-01-flow-h2-t6b'
  assert.equal(cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '标题素材缺位用例改合规首行\n成功标准：\n- 夹具标准 A（清晰度门契约）']).status, 0)
  writeFileSync(join(cwd, 'work.txt'), 'done\n')
  execFileSync('git', ['add', 'work.txt'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `work (${change} task-01)`], { cwd, stdio: 'pipe' })
  const specBase = join(cwd, '.sillyspec')

  // 空节 → artifacts 子步拒收 exit 1（v2：verifyThinDocsV2 点名未作答节），change 仍 active
  const fail = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(fail.status, 1, `空节应拒收: ${fail.stdout}\n${fail.stderr}`)
  assert.match(fail.stdout + fail.stderr, /未作答/)
  assert.match(fail.stdout + fail.stderr, /中断于子步「artifacts」/)
  assert.ok(existsSync(join(specBase, 'changes', change)), '未归档')

  // 补答（不适用+理由）→ done 全绿归档 + 实测面对账行（2026-09-25 修复③）+ patch 留档 + 绑定链
  fillDesignSlots(cwd, change)
  approve(cwd, change)
  writeFileSync(join(cwd, 'wip-dirty.txt'), 'uncommitted') // 未提交交付文件 → dirty 缺口门（2026-10-08-thin-done-dirty-gate：旧行为「警告后继续归档」改为阻断——三选一在归档后不可达的坑）
  const blocked = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(blocked.status, 1, `dirty 缺口未处置应阻断: ${blocked.stdout}\n${blocked.stderr}`)
  assert.match(blocked.stdout + blocked.stderr, /个未提交交付文件未入冻结面/, 'dirty 警告点名')
  assert.match(blocked.stdout + blocked.stderr, /三选一/, '三选一指引在场（评审 P2② 断言，移至阻断轮）')
  assert.match(blocked.stdout + blocked.stderr, /收口阻断/, '阻断信息在场')
  assert.match(blocked.stdout + blocked.stderr, /中断于子步「patch」/, '阻断点=patch 子步（半态可重入）')
  assert.ok(existsSync(join(specBase, 'changes', change)), '阻断不归档（change 仍 active）')
  const ok = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change, '--accept-dirty-gap'])
  assert.equal(ok.status, 0, `显式接受缺口后应通过: ${ok.stdout}\n${ok.stderr}`)
  // 实测面对账行移至放行轮（2026-10-23-flow-done-preflight：dirty 预检在实测门前拦截——
  // 阻断轮不再白跑一轮实测；放行轮 ledger 首跑输出对账行，再后续重跑才幂等 skip）
  assert.match(ok.stdout, /实测面对账/, '实测面对账行输出（test/lint 命令与结果路径）')
  assert.match(ok.stdout, /变更 patch 留档/, 'patch 留档行（noAI 冻结）')
  const archDir = join(specBase, 'changes', 'archive')
  const archived = readdirSync(archDir)[0]
  assert.ok(existsSync(join(archDir, archived, 'change.patch')), 'change.patch 随归档留存')
  assert.ok(existsSync(join(archDir, archived, 'change-patch.json')), 'change-patch.json 随归档留存')
  // 零泄漏（2026-09-25-thin-patch-scope-fix）：patch 面 = 提交面 ∪ 本变更目录——非本变更目录的
  // .sillyspec 文件不得入 patch（上变更实测并行会话 WIP 被冻结进来）
  const patchMeta = JSON.parse(readFileSync(join(archDir, archived, 'change-patch.json'), 'utf8'))
  assert.ok(patchMeta.files.includes('work.txt'), '提交面 work.txt 入 patch')
  const leaked = patchMeta.files.filter((f) => f.startsWith('.sillyspec/') && !f.startsWith(`.sillyspec/changes/${change}/`))
  assert.deepEqual(leaked, [], '非本变更目录的 .sillyspec 文件零泄漏')
  assert.ok(patchMeta.files.every((f) => !f.endsWith('change.patch') && !f.endsWith('change-patch.json')), 'patch 不自引用')
  assert.ok(!patchMeta.files.includes('wip-dirty.txt'), '未提交交付文件不入冻结面')
  assert.equal(patchMeta.acceptedDirtyGap, 1, '缺口数随 change-patch.json acceptedDirtyGap 留痕')
  assert.equal(existsSync(join(specBase, 'changes', change)), false, '归档搬走')
  rmSync(cwd, { recursive: true, force: true })
})

test('⑨ 绑定链 e2e：绑定槽写真实测试路径 → test-trace.json 落盘并随发号提升', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-01-flow-h2-t9'
  assert.equal(cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '标题素材缺位用例改合规首行\n成功标准：\n- 行为甲发生']).status, 0)
  writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
  execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `work (${change} task-01)`], { cwd, stdio: 'pipe' })
  const base = join(cwd, '.sillyspec', 'changes', change)
  // design 四节作答 + FR 行为句 + 绑定行写真实测试路径（v2 纯 markdown；触发行提取与提升）
  writeFileSync(join(base, 'design.md'), readFileSync(join(base, 'design.md'), 'utf8').replace(/^(本变更怎么解决问题|动哪些函数|逐行列出|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/gm, '$&\n不适用：绑定链夹具'))
  writeFileSync(join(base, 'requirements.md'), readFileSync(join(base, 'requirements.md'), 'utf8')
    .replace(/^- （待撰写.*$/gm, '- 系统 MUST 达成绑定链行为（test-trace 落盘并提升）')
    .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': test/flow-protocol.test.mjs ⑨ 绑定链用例'))
  approve(cwd, change)
  const done = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(done.status, 0, `done 失败: ${done.stdout}\n${done.stderr}`)
  assert.match(done.stdout, /测试绑定行落盘：1 行/, '绑定行落盘输出')
  assert.match(done.stdout, /测试绑定归档提升/, '发号后提升进 knowledge/fr')
  const archDir = join(cwd, '.sillyspec', 'changes', 'archive')
  const archived = readdirSync(archDir)[0]
  const trace = JSON.parse(readFileSync(join(archDir, archived, 'test-trace.json'), 'utf8'))
  assert.equal(trace.rows.length, 1)
  assert.equal(trace.rows[0].anchor, 'FR-01')
  assert.deepEqual(trace.rows[0].tests, ['test/flow-protocol.test.mjs'])
  rmSync(cwd, { recursive: true, force: true })
})

test('⑥c 重入补起草：删 design.md 后重入 start → 幂等补生成 + 恢复简报前执行', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-01-flow-h2-t6c'
  assert.equal(cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '标题素材缺位用例改合规首行\n成功标准：\n- 夹具标准 A（清晰度门契约）']).status, 0)
  rmSync(join(cwd, '.sillyspec', 'changes', change, 'design.md'), { force: true }) // 模拟工具升级前的在途变更
  const r = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '标题素材缺位用例改合规首行\n成功标准：\n- 夹具标准 A（清晰度门契约）'])
  assert.equal(r.status, 0)
  assert.match(r.stdout, /重入补生成缺失机器稿 1 件：design\.md/, '补生成提示点名')
  assert.ok(existsSync(join(cwd, '.sillyspec', 'changes', change, 'design.md')), '骨架已补回')
  rmSync(cwd, { recursive: true, force: true })
})

test('⑧ 归属收窄接线钉（文本级，防回潮）：ledger 门与 distill 单源走 attributedChangedFiles', () => {
  const src = readFileSync(join(ROOT, 'src', 'flow.js'), 'utf8')
  assert.match(src, /splitOwnVsForeignDiffFiles/, '复用他侧声明切分器')
  const uses = src.split('attributedChangedFiles()').length - 1
  assert.ok(uses >= 2, `ledger 门与 distill 双消费（实测 ${uses} 处）——distill 不得直取 git diff`)
})

test('⑫ 需求清晰度门：--input 缺失或成功标准 0 条 → exit 2 两选一（不建变更）', () => {
  const { cwd } = makeRepo()
  const r1 = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', '2026-09-01-flow-h2-t12'])
  assert.equal(r1.status, 2)
  assert.match(r1.stderr, /需求不够清晰/, '缺失 input 拦下')
  assert.match(r1.stderr, /头脑风暴预段/, '两选一含预段')
  assert.match(r1.stderr, /成功标准/, '两选一含补输入')
  const r2 = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', '2026-09-01-flow-h2-t12', '--input', '只有动机没有验收条目'])
  assert.equal(r2.status, 2, '有 input 无成功标准同样拦下')
  assert.ok(!existsSync(join(cwd, '.sillyspec', 'changes', '2026-09-01-flow-h2-t12')), '未建变更目录')
  rmSync(cwd, { recursive: true, force: true })
})

test('⑬ adopt 收编：brainstorm 产物目录 → flow start 收编轻量变更（补缺件+绑定槽+design 豁免）→ done 全绿', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-02-flow-h2-t13'
  // 模拟 brainstorm 预段产物（agent 手写、无 flow-state、无指纹）
  const changeDir = join(cwd, '.sillyspec', 'changes', change)
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(changeDir, 'proposal.md'), [
    '# 提案书', '', '## 动机', '需要一个守护行为', '',
    '## 成功标准', '- 守护行为 X 发生', '- 崩溃不影响主流程', '',
  ].join('\n'))
  writeFileSync(join(changeDir, 'design.md'), '# 设计\n人机交互产出的完整设计（无骨架槽）\n接口：foo()\n边界：无特殊场景假设\n')
  const s = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change])
  assert.equal(s.status, 0, `收编失败: ${s.stdout}\n${s.stderr}`)
  assert.match(s.stdout, /头脑风暴产物已收编进轻量跑道/, '收编简报')
  const st = readFileSync(join(changeDir, 'flow-state.yaml'), 'utf8')
  assert.match(st, /adopted_from: brainstorm/, 'flow-state 记 adopted_from')
  assert.ok(existsSync(join(changeDir, 'requirements.md')), '缺件 requirements 机器补齐（criteria 回提自 proposal）')
  assert.match(readFileSync(join(changeDir, 'requirements.md'), 'utf8'), /守护行为 X 发生/, 'criteria 回提成功')
  assert.match(readFileSync(join(changeDir, 'requirements.md'), 'utf8'), /^FR-01: （待填/m, '绑定行收编追加（v2 纯文本）')
  assert.ok(existsSync(join(changeDir, 'tasks.md')), '缺件 tasks 补齐')

  // 干活 + FR 行为句/绑定行作答 → done（design 四节豁免、绑定门生效）——token×2 配套全勾硬门
  writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
  execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `work (${change} task-01 task-02)`], { cwd, stdio: 'pipe' })
  writeFileSync(join(changeDir, 'requirements.md'), readFileSync(join(changeDir, 'requirements.md'), 'utf8')
    .replace(/^- （待撰写.*$/gm, '- 系统 MUST 达成收编行为（design 豁免+绑定行追加）')
    .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': test/flow-protocol.test.mjs ⑬ 收编用例'))
  approve(cwd, change)
  const done = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(done.status, 0, `done 失败: ${done.stdout}\n${done.stderr}`)
  assert.match(done.stdout, /豁免 design 四节槽门/, 'adopted design 豁免提示')
  rmSync(cwd, { recursive: true, force: true })
})

test('⑭ 入口归一实效：无 flow 配置缺省 thin 可跑；复杂特征命中打升厚建议', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'fp-default-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  // 无 flow 配置——2026-09-25 起缺省即 thin
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node -e \\"0\\""\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  const change = '2026-09-01-flow-h2-t14'
  const s = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '数据库迁移守护行为对齐\n成功标准：\n- 迁移后数据完整'])
  assert.equal(s.status, 0, `缺省 thin 应可跑: ${s.stdout}\n${s.stderr}`)
  assert.match(s.stdout, /thin 轻量跑道/, '缺省走轻量跑道')
  // 相位移位（2026-12-25-agent-efficiency-review-fix FR-04）：断点②/交付纪律/验收门预告/冻结面
  // 规则移至 flow approve 输出与首次 flow done 入口，start 横幅只留相位指引（不重复细节）。
  assert.match(s.stdout, /首次入口渲染执行相规则：.*冻结面/, '执行相规则相位指引在场（冻结面规则按相位渲染）')
  fillDesignSlots(cwd, change)
  const ap = approve(cwd, change)
  assert.match(ap.stdout, /冻结面在 flow done 时点采集/, '冻结面规则简报在 approve 执行相块渲染')
  assert.match(ap.stdout, /--freeze-dirty/, '显式声明通道指引在场')
  // 预判已删（2026-09-25-thin-precheck-removal）：技术关键词不再触发升厚建议——碰迁移的
  // 轻量变更照样最优收口（R16 实证），风险面归收口评审按证据判定
  assert.doesNotMatch(s.stdout, /复杂变更特征命中/, '迁移关键词不再给升厚建议')
  assert.doesNotMatch(s.stdout, /由用户裁决/, '无升厚裁决文案')
  // 无复杂特征输入同款零打扰（负例归并）
  const s2 = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', '2026-09-01-flow-h2-t14b', '--input', '小修补行为对齐既有契约面\n成功标准：\n- 文案改正'])
  assert.equal(s2.status, 0)
  assert.doesNotMatch(s2.stdout, /复杂变更特征命中/, '无特征不打扰')
  rmSync(cwd, { recursive: true, force: true })
})

test('⑮ 承诺词按需风险提示：默认仅非阻断并继续收口', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-01-flow-h2-t15'
  assert.equal(cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '守护任务重复写入不丢失不重复\n成功标准：\n- 重复写入不丢失不重复']).status, 0)
  writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
  execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `work (${change} task-01)`], { cwd, stdio: 'pipe' })
  fillDesignSlots(cwd, change)
  approve(cwd, change)
  const specBase = join(cwd, '.sillyspec')

  // 按需独立评审（2026-12-30-review-on-demand-simplification）：承诺词只出非阻断风险提示，
  // 不要求评审、不下发任务书，收口继续归档
  const ok = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(ok.status, 0, `承诺词仅风险提示不阻断收口: ${ok.stdout}\n${ok.stderr}`)
  assert.match(ok.stdout, /💡 风险提示（非阻断）：.*承诺词/, '承诺词命中输出非阻断风险提示')
  assert.doesNotMatch(ok.stdout, /独立评审任务书/, '默认不下发评审任务书')
  assert.doesNotMatch(ok.stdout, /flow start --change .* --review.*重跑 flow done/, '不给不可达的同名重跑指引')
  assert.match(ok.stdout, /如需对后续变更启用独立评审，请在 flow start 时带 --review/, '给出面向后续变更的可达指引')
  assert.ok(!existsSync(join(specBase, 'changes', change)), '按需豁免后继续归档')
  const archDir = join(specBase, 'changes', 'archive')
  const archived = readdirSync(archDir)[0]
  assert.match(readFileSync(join(archDir, archived, 'close-receipt.md'), 'utf8'), /独立评审\*\*：豁免（按需独立评审：默认不要求）/, '回执记评审豁免')
  assert.ok(!existsSync(join(archDir, archived, 'review.json')), '豁免不携带 review.json')
  const tl = readFileSync(join(specBase, '.runtime', 'temp', 'flow-telemetry.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.change === change).pop()
  assert.equal(tl.review.verdict, 'exempt', '遥测记豁免结论')
  rmSync(cwd, { recursive: true, force: true })
})

test('⑮b 显式 --review 全链：任务书下发→review.json 回收→PASS 归档+遥测', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-01-flow-h2-t15b'
  assert.equal(cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '守护任务重复写入不丢失不重复\n成功标准：\n- 重复写入不丢失不重复', '--review']).status, 0)
  writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
  execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `work (${change} task-01)`], { cwd, stdio: 'pipe' })
  fillDesignSlots(cwd, change)
  approve(cwd, change)
  const specBase = join(cwd, '.sillyspec')
  const changeDir = join(specBase, 'changes', change)

  // 首跑：显式 --review 一票必评 → 评审任务书下发 exit 1（断点在 review 子步）
  const f1 = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(f1.status, 1, `首跑应在 review 断点: ${f1.stdout}\n${f1.stderr}`)
  assert.match(f1.stdout, /需要 L2 完整评审（.*显式 --review 声明.*）/, '显式 --review 定档理由')
  assert.match(f1.stdout, /独立评审任务书/, '任务书渲染')
  assert.match(f1.stdout, /请求预算硬帽 12/, '预算帽在场')
  assert.match(f1.stdout + f1.stderr, /中断于子步「review」/, '断点报位')

  // 子代理产物 review.json（PASS）→ 重跑通过归档
  writeFileSync(join(changeDir, 'review.json'), JSON.stringify({
    schemaVersion: 1, change, reviewer: 'subagent', verdict: 'PASS', findings: [],
    dimensionNotes: { 乱序: 'n/a', 并发: 'n/a', 切换: 'n/a', 作用域: 'n/a' }, reviewedAt: new Date().toISOString(),
  }))
  const ok = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(ok.status, 0, `复跑应通过: ${ok.stdout}\n${ok.stderr}`)
  assert.match(ok.stdout, /独立评审通过（reviewer=subagent）/)
  const archDir = join(specBase, 'changes', 'archive')
  const archived = readdirSync(archDir)[0]
  assert.ok(existsSync(join(archDir, archived, 'review.json')), 'review.json 随归档留档')
  assert.ok(existsSync(join(archDir, archived, 'close-receipt.md')), '收口回执随归档留档（原 verify-result 更名）')
  assert.match(readFileSync(join(archDir, archived, 'close-receipt.md'), 'utf8'), /结论\*\*：PASS/, '回执含结论')
  assert.match(readFileSync(join(archDir, archived, 'close-receipt.md'), 'utf8'), /独立评审\*\*：PASS/, '回执含评审结论')
  assert.match(readFileSync(join(archDir, archived, 'close-receipt.md'), 'utf8'), /test: (passed|skipped)/, '回执含实测面（断点续跑回填）')
  assert.match(readFileSync(join(archDir, archived, 'close-receipt.md'), 'utf8'), /（断点续跑回读）/, '回执实测面回填（ledger skip 后不留占位）')
  const tl = readFileSync(join(specBase, '.runtime', 'temp', 'flow-telemetry.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.change === change).pop()
  assert.equal(tl.review.verdict, 'PASS', '遥测记评审结论')
  rmSync(cwd, { recursive: true, force: true })
})

test('⑯ 评审 P1 拦截：FAIL+P1 发现 → 拒归档并列明细，修复后删件重评', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-01-flow-h2-t16'
  assert.equal(cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X', '--review']).status, 0)
  writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
  execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `work (${change} task-01)`], { cwd, stdio: 'pipe' })
  fillDesignSlots(cwd, change)
  approve(cwd, change)
  const changeDir = join(cwd, '.sillyspec', 'changes', change)
  writeFileSync(join(changeDir, 'review.json'), JSON.stringify({
    schemaVersion: 1, change, reviewer: 'subagent', verdict: 'FAIL',
    findings: [{ severity: 'P1', title: '承诺违反：声称的收敛未实现', evidence: 'diff 无重试路径', location: 'work.js:1' }],
    dimensionNotes: {}, reviewedAt: new Date().toISOString(),
  }))
  const f = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(f.status, 1, 'P1 必须拒归档')
  assert.match(f.stdout + f.stderr, /\[P1\] 承诺违反/, 'P1 明细列出')
  assert.match(f.stdout + f.stderr, /修复后删除 review\.json/, '重评指引')
  assert.ok(existsSync(join(cwd, '.sillyspec', 'changes', change)), '未归档')
  const tlFail = readFileSync(join(cwd, '.sillyspec', '.runtime', 'temp', 'flow-telemetry.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).find((r) => r.change === change && r.review)
  assert.equal(tlFail.review.verdict, 'FAIL', '失败面评审结论已落遥测（修 P2①）')
  rmSync(cwd, { recursive: true, force: true })
})

test('⑰ 声明通道：--review 一票必评 / --no-review 显式豁免不出风险推销', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-02-flow-h2-t17'
  assert.equal(cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X', '--review']).status, 0)
  writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
  execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `work (${change} task-01)`], { cwd, stdio: 'pipe' })
  fillDesignSlots(cwd, change)
  approve(cwd, change)
  const f = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(f.status, 1, '无产物无声明外的他信号，--review 单独即必评')
  assert.match(f.stdout, /显式 --review 声明/, '声明一票理由')

  // --no-review 显式声明：即使命中承诺词风险信号，也抑制风险提示与推销、继续归档
  const change2 = '2026-09-02-flow-h2-t17b'
  assert.equal(cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change2, '--input', '守护任务重复写入不丢失不重复\n成功标准：\n- 重复写入不丢失不重复', '--no-review']).status, 0)
  writeFileSync(join(cwd, 'work2.js'), 'export const b = 2\n')
  execFileSync('git', ['add', 'work2.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `work (${change2} task-01)`], { cwd, stdio: 'pipe' })
  fillDesignSlots(cwd, change2)
  approve(cwd, change2)
  const ok = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change2])
  assert.equal(ok.status, 0, `--no-review 应豁免收口: ${ok.stdout}\n${ok.stderr}`)
  assert.match(ok.stdout, /独立评审已按显式 --no-review 声明豁免/, '显式声明输出一行豁免声明')
  assert.doesNotMatch(ok.stdout, /💡 风险提示（非阻断）/, '显式 --no-review 不出风险提示')
  assert.doesNotMatch(ok.stdout, /独立评审为按需能力|请在 flow start 时带 --review/, '不出评审推销')
  rmSync(cwd, { recursive: true, force: true })
})

test('⑱ 平台参数面：--spec-dir 外置根全链（start→done 归档落外置根，本地 changes 零残留，ENOENT 消失）', () => {
  const { cwd } = makeRepo()
  const plat = mkdtempSync(join(tmpdir(), 'fp-plat-')) + '/spec-root/nested' // 故意不预建嵌套层——旧实现在此 ENOENT
  mkdirSync(plat, { recursive: true })
  writeFileSync(join(plat, 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: node -e 0\n') // local.yaml 必需（R22 fail-fast 契约）
  const change = '2026-09-25-obs-events-ab12cd'
  const s = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X', '--spec-dir', plat])
  assert.equal(s.status, 0, `外置根 start 应通过（旧实现 ENOENT 崩溃）: ${s.stdout}\n${s.stderr}`)
  assert.ok(existsSync(join(plat, 'changes', change, 'flow-state.yaml')), 'flow-state 落外置根（含嵌套目录自动创建）')
  assert.ok(!existsSync(join(cwd, '.sillyspec', 'changes', change)), '本地 changes 零残留（PM 锚定修复）')
  assert.ok(existsSync(join(plat, '.runtime', 'sillyspec.db')), '进度库落外置根（DB 与工件同根）')
  writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
  execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `work (${change} task-01)`], { cwd, stdio: 'pipe' })
  // 外置根无 .sillyspec 层——change 目录直挂 spec 根下，正文作答（v2）
  const pc = join(plat, 'changes', change)
  writeFileSync(join(pc, 'design.md'), readFileSync(join(pc, 'design.md'), 'utf8').replace(/^(本变更怎么解决问题|动哪些函数|逐行列出|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/gm, '$&\n不适用：平台参数面夹具'))
  writeFileSync(join(pc, 'requirements.md'), readFileSync(join(pc, 'requirements.md'), 'utf8')
    .replace(/^- （待撰写.*$/gm, '- 系统 MUST 全链落外置根（平台参数面行为句）')
    .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：平台参数面夹具'))
  // 外置根的 approve 需同参 --spec-dir
  {
    const r = cli(cwd, ['flow', 'approve', '--change', change, '--spec-dir', plat])
    assert.equal(r.status, 0, `外置根 approve 应通过: ${r.stdout}\n${r.stderr}`)
  }
  const d = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change, '--spec-dir', plat])
  assert.equal(d.status, 0, `外置根 done 应通过: ${d.stdout}\n${d.stderr}`)
  assert.ok(existsSync(join(plat, 'changes', 'archive')), '归档落外置根')
  rmSync(cwd, { recursive: true, force: true })
  rmSync(plat, { recursive: true, force: true })
})

test('⑲ 预建空目录放行：平台 writer 形态（先建空目录再 spawn）→ 全新 start，非空仍拒', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-01-flow-h2-t19'
  mkdirSync(join(cwd, '.sillyspec', 'changes', change), { recursive: true })
  const s = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X'])
  assert.equal(s.status, 0, `空目录应放行: ${s.stdout}\n${s.stderr}`)
  assert.match(s.stdout, /预建空变更目录放行/)
  assert.ok(existsSync(join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')))
  // 非空且无头脑风暴产物 → legacy 拒收维持
  const change2 = '2026-09-01-flow-h2-t19b'
  mkdirSync(join(cwd, '.sillyspec', 'changes', change2), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'changes', change2, 'plan.md'), '# legacy 残留\n')
  const s2 = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change2, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X'])
  assert.equal(s2.status, 2, '非空无产物仍拒')
  rmSync(cwd, { recursive: true, force: true })
})

test('⑳ 变更名白名单：穿越/分隔符/default/quick-hex 拒收，合法名放行', () => {
  const { cwd } = makeRepo()
  for (const bad of ['../evil', 'a/b', 'a\\b', 'default', 'quick-ab12cd34', '..']) {
    const r = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', bad, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X'])
    assert.equal(r.status, 2, `非法名「${bad}」应拒`)
    assert.match(r.stderr, /非法变更名/)
  }
  const ok = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', '2026-09-25-中文名-a1b2c3', '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X'])
  assert.equal(ok.status, 0, '中文与平台键形态合法')
  rmSync(cwd, { recursive: true, force: true })
})

test('㉑ 平台指针恢复 + 清晰度门格式样例', () => {
  const { cwd } = makeRepo()
  const plat = mkdtempSync(join(tmpdir(), 'fp-ptr-'))
  mkdirSync(plat, { recursive: true })
  writeFileSync(join(plat, 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: node -e 0\n') // local.yaml 必需（R22 fail-fast）
  writeFileSync(join(cwd, '.sillyspec-platform.json'), JSON.stringify({ specRoot: plat }))
  const change = '2026-09-01-flow-h2-t21'
  const s = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X'])
  assert.equal(s.status, 0, `指针恢复应落外置根: ${s.stdout}\n${s.stderr}`)
  assert.ok(existsSync(join(plat, 'changes', change, 'flow-state.yaml')), '经 .sillyspec-platform.json 恢复 specRoot')
  rmSync(cwd, { recursive: true, force: true })
  rmSync(plat, { recursive: true, force: true })
  // 格式样例（清晰度门文案——2026-10-05-input-teach-copyable 起为可照抄实例形态）
  const cwd2 = makeRepo().cwd
  const gate = cli(cwd2, ['flow', 'start', '--doc-protocol', 'v2', '--change', '2026-09-01-x1'])
  assert.match(gate.stderr, /可照抄/, '过门格式可照抄实例在场')
  assert.match(gate.stderr, /成功标准：/)
  assert.match(gate.stderr, /- <可验证标准/)
  rmSync(cwd2, { recursive: true, force: true })
})

test('⑦ 平台同步接线登记钉：flow start / flow done / flow reject 尾部各一次 triggerSync（文本级，防回潮）', () => {
  const src = readFileSync(join(ROOT, 'src', 'flow.js'), 'utf8')
  const hits = src.split('await triggerSync(cwd, change)').length - 1
  // reject 也须接线（2026-12-01-flow-reject-platform-sync）：rejected 目录态不在终态补推枚举
  // （collectTerminalSyncPending 只认 archived/deleted），漏接线则平台镜像滞留旧阶段
  assert.ok(hits >= 3, `flow.js 应在 start/done/reject 三处尾部触发 triggerSync（实际 ${hits} 处）`)
})

test('⑱ --freeze-dirty 显式声明入冻 + 归档 git 整理指引', () => {
  const { cwd } = makeRepo()
  const change = '2026-09-01-flow-h2-t19'
  assert.equal(cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X']).status, 0)
  writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
  execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `work (${change} task-01)`], { cwd, stdio: 'pipe' })
  writeFileSync(join(cwd, 'late-dirty.py'), 'x = 1\n') // 未提交交付文件 → --freeze-dirty 并入
  fillDesignSlots(cwd, change)
  approve(cwd, change)
  const ok = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change, '--freeze-dirty'])
  assert.equal(ok.status, 0, `done 失败: ${ok.stdout}\n${ok.stderr}`)
  assert.match(ok.stdout + ok.stderr, /显式声明.*并入冻结面|--freeze-dirty.*并入冻结/, '声明入冻提示')
  assert.match(ok.stdout, /sillyspec push 压扁本地未推送提交/, '压扁指引在场（4af0b660 指引改版：sillyspec push 压扁为新契约）')
  assert.match(ok.stdout, /禁止 reset --soft/, 'reset --soft 禁令在场（压扁只走 sillyspec push）')
  const archDir = join(cwd, '.sillyspec', 'changes', 'archive')
  const archived = readdirSync(archDir)[0]
  const meta = JSON.parse(readFileSync(join(archDir, archived, 'change-patch.json'), 'utf8'))
  assert.ok(meta.files.includes('late-dirty.py'), '未提交文件经 --freeze-dirty 入冻结面')
  assert.ok(meta.files.includes('work.js'), '提交面照常入冻结')
  rmSync(cwd, { recursive: true, force: true })
})
