/**
 * flow-closure-p0-2-replay.test.mjs — FR-05 原案回放与反例（2026-12-30 收口反复打回）
 *
 * 覆盖：
 *   ① 原案回放：首次 done 出评审任务书；新增未声明测试文件自动对账记 execution_supplements
 *      （不引导编辑 design）；同材料重入复用同一派发 ID；写 review.json 后 done 直接收口——
 *      零额外批准、零重录 skip、零重复派单；并行夹带非测试文件只出非阻断提醒不自动对账；
 *   ② 显式取消派发（--cancel-review）→ cancelled 入 history → 下次 done 生成新 ID（旧 ID 作废）；
 *   ③ 中断恢复：首个 done 停在评审后原命令重跑即续跑（幂等跳过已完成子步）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import yaml from 'js-yaml'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

function setupReplayRepo(change) {
  const cwd = mkdtempSync(join(tmpdir(), 'p02-replay-'))
  const run = (args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
  run(['init', '-q', '-b', 'main']); run(['config', 'user.email', 't@t']); run(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\n  lint: "node exit0.js"\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, '.sillyspec', '.gitignore'), '*\n')
  writeFileSync(join(cwd, 'exit0.js'), 'process.exit(0)\n')
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  run(['add', '.']); run(['commit', '-q', '-m', 'base'])
  const env = { ...process.env, SILLYSPEC_WATCHER: '0' }
  const cli = (args) => spawnSync(process.execPath, [CLI, '--dir', cwd, ...args], { cwd, encoding: 'utf8', timeout: 300_000, env })
  const s1 = cli(['flow', 'start', '--change', change, '--review', '--input', '收口漂移回放夹具变更面\n\n成功标准：\n- 收口一次通过'])
  assert.equal(s1.status, 0, `start 失败：${s1.stdout}\n${s1.stderr}`)
  const dir = join(cwd, '.sillyspec', 'changes', change)
  writeFileSync(join(dir, 'design.md'), [
    '# 设计记录（Design Record）', '',
    '## 做法概述', '本变更怎么解决问题？改哪里、为什么选这个方案（一两段）。', '回放夹具做法说明。', '',
    '## 风险自判', '',
    '| 维度 | 相关性 | 依据 |', '|---|---|---|',
    '| 接口契约 | 相关 | 回放夹具交付 |',
    '| 边界与并发（盲维四问——每问必答，答不了即设计缺口） | 相关 | 夹具评估 |',
    '| 风险与死路 | 相关 | 夹具评估 |',
    '| 入口与边界 | 相关 | 夹具评估 |', '',
    '## 接口契约', '',
    '动哪些函数/端点/命令/文件格式？动词前缀格式逐行写（done 时按行 git grep 对账）：- 新增 `sym` @src/path.js、- 删除 `sym` @src/path.js、- 改签名 `old(params)` → `new(params)` @src/path.js、- 行为：<自由文本>；无契约变更写「无接口变更」。',
    '回放夹具：无对外契约变更，仅回收链路验证。', '',
    '## 边界与并发（盲维四问——每问必答，答不了即设计缺口）', '',
    '1. 乱序/迟到到达：输入或事件乱序时，本设计的假设还成立吗？',
    '2. 并发写：两个执行体同时操作同一数据/文件会发生什么？',
    '3. 切换/生命周期：会话、请求或变更中途切换/中断时状态是否安全？',
    '4. 作用域：跨工作区/跨仓/多实例时数据会不会串台？',
    '回放夹具：不涉及并发与跨仓，四项均不适用。', '',
    '## 风险与死路', '',
    '本方案最大的风险是什么？试过但放弃的方案及放弃理由？',
    '回放夹具：风险已评估，无放弃方案。', '',
    '## 入口与边界', '',
    '逐行列出本功能的所有操作入口（新建/右键/拖拽/快捷键/刷新/切换/多实例/移动端/并行会话——开放集，按实际枚举）及其改动后预期行为。确定性：高=有既有 FR/文档/代码依据并在依据列注明；低=待用户裁决（approve 前用 AskUserQuestion 问用户落 decisions.md D-xxx 并在依据列引用，或确认无歧义改高填依据）。表格至少一行数据，纯文档/无行为入口的变更写「不适用：<理由>」单行。',
    '| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |', '|---|---|---|---|---|',
    '| CLI 收口 | 一次收敛 | 高 | FR-01 | — |', '',
    '## 文件变更清单', '', '| 操作 | 文件路径 | 说明 |', '|---|---|---|', '| 新增 | src/work.js | 交付 |', '',
  ].join('\n'))
  writeFileSync(join(dir, 'requirements.md'), readFileSync(join(dir, 'requirements.md'), 'utf8')
    .replace(/^- 行为规定：.*$/gm, '- 行为规定：必须按夹具执行')
    .replace(/^FR-(\d+): （待填.*$/gm, (m) => `${m.split(':')[0]}: 不适用：回放夹具无独立测试面`)
  )
  writeFileSync(join(dir, 'tasks.md'), '---\nauthor: fixture\n---\n\n# 任务注册表（Tasks）\n\n- [x] task-01: 交付 src/work.js（回放夹具）\n')
  const a = cli(['flow', 'approve', '--change', change, '--user-confirmed'])
  assert.equal(a.status, 0, `approve 失败：${a.stdout}\n${a.stderr}`)
  // 交付：声明内源码 + 未声明测试文件（原案触发点）+ 并行夹带非测试文件（保护反例）
  mkdirSync(join(cwd, 'src'), { recursive: true })
  mkdirSync(join(cwd, 'test'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'work.js'), 'export const a = 1\n')
  writeFileSync(join(cwd, 'test', 'scope.test.mjs'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('scope', () => { assert.equal(1, 1) })\n")
  writeFileSync(join(cwd, 'src', 'legacy.tsx'), 'export const legacy = 0\n')
  writeFileSync(join(cwd, 'ev.txt'), 'tick evidence\n')
  run(['add', 'ev.txt', 'src/work.js', 'test/scope.test.mjs', 'src/legacy.tsx'])
  run(['commit', '-q', '-m', `work + tests (${change} task-01)`])
  const statePath = join(dir, 'flow-state.yaml')
  const readState = () => yaml.load(readFileSync(statePath, 'utf8'))
  return { cwd, dir, cli, run, statePath, readState }
}

function readArchiveState(base, change) {
  const p = join(base, 'changes', 'archive', change, 'flow-state.yaml')
  return existsSync(p) ? yaml.load(readFileSync(p, 'utf8')) : null
}

test('① 原案回放：自动对账 + 派发复用 + 中断续跑 + 一次收口（零额外批准/零重录 skip/零重复派单）', () => {
  const change = '2026-12-30-p02-replay-a'
  const { cwd, cli, statePath, readState } = setupReplayRepo(change)
  try {
    const designBefore = readFileSync(join(cwd, '.sillyspec', 'changes', change, 'design.md'), 'utf8')
    // 首次 done：出评审任务书 + 自动对账执行期补充 + 非阻断夹带提醒；不引导编辑 design
    const d1 = cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
    const out1 = d1.stdout + d1.stderr
    assert.notEqual(d1.status, 0, '停在评审等待（预期）')
    assert.match(out1, /评审派发一致性.*本次评审派发 ID：([0-9a-f-]{36})/, `应渲染评审任务书：${out1.slice(-800)}`)
    const id1 = out1.match(/本次评审派发 ID：([0-9a-f-]{36})/)[1]
    assert.match(out1, /执行期补充自动对账/, '合格测试文件自动对账')
    assert.match(out1, /test\/scope\.test\.mjs/, '补充含未声明测试文件')
    assert.match(out1, /非阻断提醒·提交面夹带嫌疑/, '并行夹带非测试文件仍出夹带嫌疑提醒')
    assert.match(out1, /src\/legacy\.tsx/, '夹带提醒点名 non-test 文件')
    assert.ok(!/补 design「文件变更清单」自声明后重跑/.test(out1), '不再引导编辑已批准 design 正文')
    const st1 = readState()
    assert.equal(st1.spec_approved, true, '无需额外批准（spec_approved 不变）')
    assert.equal(Array.isArray(st1.acceptance_history) ? st1.acceptance_history.length : 0, 0, '未重录 skip（无新增历史）')
    assert.equal(st1.acceptance && st1.acceptance.mode, 'skip')
    assert.equal(st1.execution_supplements.length, 1)
    assert.equal(st1.execution_supplements[0].path, 'test/scope.test.mjs')
    assert.ok(!st1.execution_supplements.some((s) => s.path === 'src/legacy.tsx'), '夹带非测试文件不自动对账')
    assert.equal(st1.review_dispatch.id, id1)
    assert.equal(st1.review_dispatch.state, 'active')
    assert.equal(st1.review_dispatch.generation, 0)
    assert.equal(readFileSync(join(cwd, '.sillyspec', 'changes', change, 'design.md'), 'utf8'), designBefore, 'design 未被修改')

    // 中断恢复 + 等待期间重入：同材料复用同一派发 ID（不刷新 issued_at、不重复记账）
    const issued1 = st1.review_dispatch.issued_at
    const d2 = cli(['flow', 'done', '--change', change])
    const out2 = d2.stdout + d2.stderr
    assert.notEqual(d2.status, 0, '未交卷仍等待评审')
    assert.match(out2, /评审派发复用/, '等待期间重入复用同一派发 ID')
    assert.match(out2, /待评审：有效派发 ID/, '预检 pendingReview 分组展示待评审派发')
    assert.match(out2, new RegExp(id1), '同一派发 ID 出现在任务书')
    const st2 = readState()
    assert.equal(st2.review_dispatch.id, id1, '派发 ID 未刷新')
    assert.equal(st2.review_dispatch.issued_at, issued1, 'issued_at 不刷新')
    assert.equal(st2.execution_supplements.length, 1, '补充记录不重复追加')

    // 交卷：review.json 回写同一派发 ID，done 直接收口（零重复派单）
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd }).toString().trim()
    writeFileSync(join(cwd, '.sillyspec', 'changes', change, 'review.json'), JSON.stringify({
      schemaVersion: 1, change, reviewer: 'subagent', verdict: 'PASS', reviewedAgainst: head,
      reviewDispatchId: id1, findings: [], reviewedAt: new Date().toISOString(),
    }, null, 2) + '\n')
    const d3 = cli(['flow', 'done', '--change', change])
    const out3 = d3.stdout + d3.stderr
    assert.equal(d3.status, 0, `收口应完成：${out3.slice(-1200)}`)
    assert.ok(!out3.includes('派发 ID 不一致'), '未更换派发 ID')
    assert.ok(out3.includes('flow done 完成'), '收口完成回执')
    const archived = readArchiveState(join(cwd, '.sillyspec'), change)
    assert.ok(archived, '归档 flow-state 在场')
    assert.equal(archived.review_dispatch.state, 'consumed', '评审通过后派发标 consumed')
    assert.equal(archived.review_dispatch.id, id1, '全程同一派发 ID（零重复派单）')
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('② 显式取消派发：--cancel-review → cancelled 入 history → 下次 done 换新 ID 且旧 ID 作废', () => {
  const change = '2026-12-30-p02-replay-b'
  const { cwd, cli, readState } = setupReplayRepo(change)
  try {
    const d1 = cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
    const out1 = d1.stdout + d1.stderr
    const id1 = (out1.match(/本次评审派发 ID：([0-9a-f-]{36})/) || [])[1]
    assert.ok(id1, `首次应有派发 ID：${out1.slice(-500)}`)
    const c = cli(['flow', 'done', '--change', change, '--cancel-review'])
    assert.equal(c.status, 0, `取消应成功：${c.stdout}${c.stderr}`)
    const stC = readState()
    assert.equal(stC.review_dispatch.state, 'cancelled')
    assert.ok(Array.isArray(stC.review_dispatch_history) && stC.review_dispatch_history.some((h) => h.id === id1 && h.state === 'cancelled'))
    const d2 = cli(['flow', 'done', '--change', change])
    const out2 = d2.stdout + d2.stderr
    const id2 = (out2.match(/本次评审派发 ID：([0-9a-f-]{36})/) || [])[1]
    assert.ok(id2, '取消后再入应重新派发')
    assert.notEqual(id2, id1, '取消后生成新派发 ID')
    const st2 = readState()
    assert.equal(st2.review_dispatch.state, 'active')
    assert.equal(st2.review_dispatch.generation, 1)
    assert.ok(st2.review_dispatch_history.some((h) => h.id === id1 && h.state === 'cancelled'))
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('③ collectCloseoutPreflight 汇总扩展：blockers/advisories/nextAction/pendingReview/supplements/validity/reconcile 字段齐备且旧字段保留', async () => {
  const { collectCloseoutPreflight } = await import(pathToFileURL(join(ROOT, 'src', 'flow-preflight.js')).href)
  const cwd = mkdtempSync(join(tmpdir(), 'p02-pre-'))
  try {
    const specBase = join(cwd, '.sillyspec')
    const change = '2026-12-30-p02-pre'
    const dir = join(specBase, 'changes', change)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'design.md'), '# D\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 新增 | src/a.js | x |\n')
    writeFileSync(join(dir, 'requirements.md'), '### FR-01: x\n')
    const st = {
      tier: 'thin', doc_protocol: 'v3', spec_approved: true,
      acceptance: { mode: 'skip', at: 't', by: 't' },
      review_dispatch: { id: 'disp-1', state: 'active', issued_at: 't0', expires_at: 't1' },
      execution_supplements: [{ path: 'test/a.test.mjs', kind: 'new_test' }],
      substeps: {},
    }
    const validity = { nextAction: null, current: { valid: true } }
    const pre = await collectCloseoutPreflight({ cwd, specBase, change, st, anchor: null, designExists: true, validity, advisories: [{ message: '夹具提醒' }] })
    // 旧字段保留
    for (const k of ['findings', 'dirtyCount', 'dirtyOutsideFace', 'snapshotSig']) assert.ok(k in pre, `旧字段 ${k} 保留`)
    // 新汇总字段
    assert.ok(Array.isArray(pre.blockers))
    assert.ok(Array.isArray(pre.advisories) && pre.advisories.length === 1)
    assert.equal(pre.nextAction, null)
    assert.ok(pre.pendingReview && pre.pendingReview.active && pre.pendingReview.dispatchId === 'disp-1')
    assert.equal(pre.supplements.length, 1)
    assert.equal(pre.validity, validity, '调用方传入 validity 时复用（不重复计算）')
    assert.equal(pre.reconcile, null)
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})
