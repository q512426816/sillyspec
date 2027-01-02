/**
 * task-tick.test.mjs — 轻量勾选动词 + 事件直写 + 收口不代勾（2026-10-07-thin-tasks-v3）
 *
 * 验收面：
 *   ① tickTasksMd 纯函数：翻格保字节（含 CRLF）/幂等/未知 id 列可选/进度与下一任务指针；
 *   ② CLI 端到端：task tick 翻格+回显+幂等（exit 0）+未知 id（exit 2）+已归档拒收；
 *   ③ 事件直写：翻格成功向 watcher 事件流追加精确 task-done 事件（source:'task-tick'，
 *      checked N→M 单格口径）；幂等重勾零事件；
 *   ④ 节奏门去重：CLI 连续两 tick + watcher 采样合并跳（0→2）同流 → detectBatchCheckCadence
 *      判 null（不再误伤快速逐格勾）；纯 Edit 一把勾（无 CLI 事件）仍检出；
 *   ⑤ done 全勾硬门（2026-10-07-allticked-gate，openspec all_done 对齐）：不勾/部分勾 → 拒收，
 *      补齐 token 提交并 tick 后放行（完成状态机——旧 advisory 放行与收口代勾均已退役）；
 *   ⑥ 工件即时重推（2026-10-07-allticked-gate-docs-resync）：shouldResyncDocs 纯函数判定
 *      四工件内容变更；task tick 后 best-effort triggerSync；watcher 循环防抖消费接线钉。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { tickTasksMd } from '../src/task-tick.js'
import { detectBatchCheckCadence } from '../src/sentinel-assertions.js'
import { readWatcherEvents } from '../src/watcher.js'
import { parseChangeNamesFromSubject } from '../src/foreign-declared.js'

// ownership claimSessionId 解析链按设计 env 优先（CLAUDE_CODE_SESSION_ID → 入参 → SILLYSPEC_SESSION_ID）；
// 测试进程跑在 Claude Code 工具 shell 内时该 env 真实存在并被子进程 CLI 继承，会盖过用例注入的
// SILLYSPEC_SESSION_ID（⑧b2）→ 测试内清空隔离
delete process.env.CLAUDE_CODE_SESSION_ID

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

/**
 * 夹具清理（2026-12-03-closeout-guidance-polish 收口阻塞修复）：Windows 下 teardown rmSync 撞
 * 「CLI 子进程退出后句柄释放延迟」抛 EPERM，把断言全过的用例标红（实测门两轮 FAIL、基线树
 * HEAD~1 同款复现=既有环境竞态非变更引入）。清理失败不影响测试有效性——重试 3 次（150ms
 * 同步间隔），仍败仅 warn，绝不判用例失败；tmp 归 OS 清理。
 */
function rmFixture(p) {
  for (let i = 0; i < 3; i++) {
    try { rmSync(p, { recursive: true, force: true }); return } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150) }
  }
  try { rmSync(p, { recursive: true, force: true }) } catch (e) { console.warn(`teardown 清理失败（不影响用例判定）：${e.code || e.message} ${p}`) }
}

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'vtt-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\n')
  // 对齐真实仓形态（2026-12-30-task-tick-fast-path）：运行时产物不进 git 视野——ownership 快照
  // 新鲜度按 status 路径集合判定，.runtime 噪声（trace/debounce/缓存）会让缓存复用永不成立
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/.runtime/\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  const cli = (args, extraEnv = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 120_000, env: { ...process.env, SILLYSPEC_WATCHER: '0', ...extraEnv } })
  return { cwd, cli }
}

function fillSlots(cwd, change) {
  const base = join(cwd, '.sillyspec', 'changes', change)
  const dp = join(base, 'design.md')
  const dText = readFileSync(dp, 'utf8')
  if (/<!--AGENT:槽\d+/.test(dText)) {
    writeFileSync(dp, dText.replace(/(<!--AGENT:槽\d+[^\n]*-->)/g, '$1\n不适用：夹具'))
    writeFileSync(join(base, 'requirements.md'), readFileSync(join(base, 'requirements.md'), 'utf8')
      .replace(/(<!--AGENT:FR区[^\n]*-->)/g, '$1\n### FR-01: 夹具行为\nGiven x\nWhen y\nThen z')
      .replace(/(<!--AGENT:测试绑定FR-\d+[^\n]*-->)/g, '$1\n不适用：夹具'))
  } else {
    writeFileSync(dp, dText.replace(/^(本变更怎么解决问题|动哪些函数|逐行列出|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/gm, '$&\n不适用：夹具'))
    writeFileSync(join(base, 'requirements.md'), readFileSync(join(base, 'requirements.md'), 'utf8')
      .replace(/^- （待撰写.*$/gm, '- 系统 MUST 达成该条标准行为（夹具行为句）')
      .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：夹具'))
  }
  // spec 断点批准（v2 起草变更的 done 前提）
  const ap = spawnSync(process.execPath, [CLI, 'flow', 'approve', '--change', change], { cwd, encoding: 'utf8', timeout: 120_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  assert.equal(ap.status, 0, `flow approve 失败: ${ap.stdout}\n${ap.stderr}`)
}

// ── ① tickTasksMd 纯函数 ──

test('①a 翻格保字节：只动 checkbox 态字符，CRLF/其余行逐字保留', () => {
  const md = ['# 头', '', '- [ ] task-01: 甲', '- [ ] task-02: 乙', '', '> 注：`- [ ]` 示例'].join('\r\n')
  const r = tickTasksMd({ tasksMd: md, taskId: 'task-01' })
  assert.equal(r.kind, 'ticked')
  assert.match(r.tasksMd, /^- \[x\] task-01: 甲\r$/m)
  assert.match(r.tasksMd, /^- \[ \] task-02: 乙\r$/m)
  assert.equal(r.checked, 1); assert.equal(r.total, 2)
  assert.equal(r.next.id, 'task-02')
})

test('①b 幂等：已勾再勾走 already、零写盘差异', () => {
  const md = '- [x] task-01: 甲\n- [ ] task-02: 乙\n'
  const r = tickTasksMd({ tasksMd: md, taskId: 'task-01' })
  assert.equal(r.kind, 'already')
  assert.equal(r.tasksMd, md, 'already 分支原样返回')
  assert.equal(r.next.id, 'task-02')
})

test('①c 未知 id：列可选 id；末格勾完 next=null', () => {
  const md = '- [ ] task-01: 甲\n- [ ] task-02: 乙\n'
  const u = tickTasksMd({ tasksMd: md, taskId: 'task-09' })
  assert.equal(u.kind, 'unknown')
  assert.deepEqual(u.available, ['task-01', 'task-02'])
  const last = tickTasksMd({ tasksMd: '- [x] task-01: 甲\n', taskId: 'task-1' })
  assert.equal(last.kind, 'already')
  assert.equal(last.next, null)
  assert.equal(last.total, 1)
})

// ── ② CLI 端到端 ──

// P1-15（2027-01-02-micro-escalation-false-positives FR-04）：无证据勾选警告 + 补写输出语义——
// 用户实测坑：不带 --evidence 翻格成功静默（收口哨兵 detectFakeCheckCompletion 拒收零证据勾选，
// 参数名要等拒收后才首次出现）；已勾任务带 --evidence 实际补写 task-evidence.jsonl 但输出仍说
// 「幂等跳过写盘」——语义与事实不符。
test('②c 无 --evidence 翻格输出补证据警告（含现成命令）；带 --evidence 不出警告', () => {
  const { cwd, cli } = makeRepo()
  const change = '2026-10-01-vtt-2c'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为甲\n- 行为乙']).status, 0)
  const t1 = cli(['task', 'tick', '--change', change, '--task', 'task-01'])
  assert.equal(t1.status, 0, t1.stderr)
  assert.match(t1.stdout, /本次勾选未附证据/, '警告行在场')
  assert.match(t1.stdout, /--evidence/, '现成补证据命令含参数名')
  assert.match(t1.stdout, new RegExp(`task tick --change ${change} --task task-01 --evidence`), '命令可照抄')
  const t2 = cli(['task', 'tick', '--change', change, '--task', 'task-02', '--evidence', '单测通过'])
  assert.equal(t2.status, 0, t2.stderr)
  assert.doesNotMatch(t2.stdout, /本次勾选未附证据/, '带证据勾选零警告')
  rmFixture(cwd)
})

test('②d 已勾任务带 --evidence 补写成功 → 主行「证据已补写」不再说幂等跳过写盘；同文重放保留幂等语义', () => {
  const { cwd, cli } = makeRepo()
  const change = '2026-10-01-vtt-2d'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为甲\n- 行为乙']).status, 0)
  assert.equal(cli(['task', 'tick', '--change', change, '--task', 'task-01']).status, 0)
  // 已勾 + 新证据文本 → 实际补写（P1-13 起行为），主行输出「证据已补写」语义
  const backfill = cli(['task', 'tick', '--change', change, '--task', 'task-01', '--evidence', '补交：node test/x 全绿'])
  assert.equal(backfill.status, 0, backfill.stderr)
  assert.match(backfill.stdout, /证据已补写/, '主行补写语义')
  assert.doesNotMatch(backfill.stdout, /幂等跳过写盘/, '补写场景不再说幂等跳过写盘')
  const evPath = join(cwd, '.sillyspec', 'changes', change, 'task-evidence.jsonl')
  assert.ok(existsSync(evPath), '证据文件落盘')
  // 同文重放 → 去重幂等（既有语义保留，不算补写）
  const replay = cli(['task', 'tick', '--change', change, '--task', 'task-01', '--evidence', '补交：node test/x 全绿'])
  assert.equal(replay.status, 0, replay.stderr)
  assert.match(replay.stdout, /已登记过/, '同文去重提示保留')
  // 无 --evidence 的 already → 输出与旧版一致（幂等跳过写盘）
  const plain = cli(['task', 'tick', '--change', change, '--task', 'task-01'])
  assert.match(plain.stdout, /幂等跳过写盘/, '无证据 already 行为零变化')
  rmFixture(cwd)
})

test('②a task tick：翻格+进度回显+下一任务指针；幂等 exit 0', () => {
  const { cwd, cli } = makeRepo()
  const change = '2026-10-01-vtt-1'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为甲\n- 行为乙\n- 行为丙']).status, 0)
  const t1 = cli(['task', 'tick', '--change', change, '--task', 'task-01'])
  assert.equal(t1.status, 0, t1.stderr)
  assert.match(t1.stdout, /已勾（1\/3）/, '进度回显')
  assert.match(t1.stdout, /下一任务：task-02/, '下一任务指针')
  const md1 = readFileSync(join(cwd, '.sillyspec', 'changes', change, 'tasks.md'), 'utf8')
  assert.match(md1, /^- \[x\] task-01:/m)
  assert.match(md1, /^- \[ \] task-02:/m)
  const again = cli(['task', 'tick', '--change', change, '--task', 'task-01'])
  assert.equal(again.status, 0, '幂等不报错')
  assert.match(again.stdout, /已是勾选态/)
  const bad = cli(['task', 'tick', '--change', change, '--task', 'task-09'])
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /task-01、task-02、task-03/, '未知 id 列可选')
  rmFixture(cwd)
})

// ── ③ 事件直写（2026-10-07-thin-tasks-v3）──

test('③ tick 事件直写：翻格追加精确 task-done（source:task-tick，单格跳）；幂等重勾零新事件', () => {
  const { cwd, cli } = makeRepo()
  const change = '2026-10-01-vtt-4'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为甲\n- 行为乙\n- 行为丙']).status, 0)
  const evPath = join(cwd, '.sillyspec', '.runtime', 'state', `watcher-events-${change}.jsonl`)
  assert.equal(cli(['task', 'tick', '--change', change, '--task', 'task-01']).status, 0)
  assert.equal(cli(['task', 'tick', '--change', change, '--task', 'task-02']).status, 0)
  const stream = readWatcherEvents({ path: evPath })
  assert.equal(stream.exists, true, '事件流文件在场')
  const ticks = stream.events.filter((e) => e.kind === 'task-done' && e.source === 'task-tick')
  assert.deepEqual(ticks.map((e) => e.detail), ['checked 0→1', 'checked 1→2'], '逐格精确事件（watcher 进程缺席，事件全部来自 CLI 直写）')
  const before = readWatcherEvents({ path: evPath }).events.length
  assert.equal(cli(['task', 'tick', '--change', change, '--task', 'task-01']).status, 0, '幂等重勾')
  const after = readWatcherEvents({ path: evPath }).events.length
  assert.equal(after, before, '幂等分支零新事件')
  rmFixture(cwd)
})

// ── ⑦ 侧车勾选留痕（2026-10-14-timeline-ticktime-anchor-scope）──
// task-ticks.jsonl 落 change 目录内（随归档进 git 跨机可读，区别于 .runtime 机本位事件流）——
// timeline 任务面精确时刻的事实源，观测盲窗（watcher 未拉起）里的 CLI tick 不再丢勾选时刻。

test('⑦a tick 侧车留痕：翻格追加 task-ticks.jsonl（ts+task+source）；幂等重勾零追加', () => {
  const { cwd, cli } = makeRepo()
  const change = '2026-10-01-vtt-7'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为甲\n- 行为乙\n- 行为丙']).status, 0)
  const sidePath = join(cwd, '.sillyspec', 'changes', change, 'task-ticks.jsonl')
  const t1 = cli(['task', 'tick', '--change', change, '--task', 'task-01'])
  assert.equal(t1.status, 0, t1.stderr)
  const lines1 = readFileSync(sidePath, 'utf8').trim().split('\n')
  assert.equal(lines1.length, 1, '翻格一次恰好一行留痕')
  const row = JSON.parse(lines1[0])
  assert.equal(row.task, 'task-01')
  assert.equal(row.source, 'task-tick')
  assert.equal(typeof row.ts, 'number', '毫秒时间戳在场')
  assert.ok(row.ts <= Date.now() + 5000, '时间戳不超当前时钟')
  assert.equal(cli(['task', 'tick', '--change', change, '--task', 'task-02']).status, 0)
  assert.equal(readFileSync(sidePath, 'utf8').trim().split('\n').length, 2, '第二格再追加一行')
  assert.equal(cli(['task', 'tick', '--change', change, '--task', 'task-01']).status, 0, '幂等重勾')
  assert.equal(readFileSync(sidePath, 'utf8').trim().split('\n').length, 2, 'already 分支零追加')
  rmFixture(cwd)
})

// ── ⑧ 勾选随交付入库回显（2026-10-17-tick-timing-source，FR-03）──
// 坑 tick-timing-squash-blindspot 根因 1/3 断链处：勾选动作与提交动作在执行循环里天然分离——
// 翻格后给现成提交命令（pathspec 含 tasks.md 与侧车）+ 此前勾选未入库当场提醒。

test('⑧ tick 回显提交命令模板与未入库提醒：命令含 task-NN 占位与 tasks.md/侧车 pathspec；已勾≥2 且 tasks.md 零提交 → 提醒；入库后提醒消失；幂等零教学重复', () => {
  const { cwd, cli } = makeRepo()
  const change = '2026-10-01-vtt-8'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为甲\n- 行为乙\n- 行为丙']).status, 0)
  const t1 = cli(['task', 'tick', '--change', change, '--task', 'task-01'])
  assert.equal(t1.status, 0, t1.stderr)
  // 2026-11-24-token-commit-change-dir-attribution：模板括号内先写变更名再写 task token——照抄即得
  // 具名提交，提交归属按名字定（共享仓并行下不再依赖「分不清是谁的 task token」的保守判定）。
  assert.match(t1.stdout, /git commit -m "<本任务交付概括> \(2026-10-01-vtt-8 task-01\)"/, '提交命令模板（消息占位带变更名与 task token）')
  const tplMessage = /git commit -m "([^"]*)"/.exec(t1.stdout)?.[1] ?? ''
  assert.deepEqual(parseChangeNamesFromSubject(tplMessage), [change], '模板消息可被提交归属的变更名解析识别')
  assert.match(t1.stdout, /\.sillyspec\/changes\/2026-10-01-vtt-8\/tasks\.md/, 'pathspec 含 tasks.md（相对路径）')
  assert.match(t1.stdout, /task-ticks\.jsonl/, 'pathspec 含侧车')
  assert.doesNotMatch(t1.stdout, /未随交付入库/, '首格勾选零历史——不提醒')
  const t2 = cli(['task', 'tick', '--change', change, '--task', 'task-02'])
  assert.equal(t2.status, 0, t2.stderr)
  assert.match(t2.stdout, /\(2026-10-01-vtt-8 task-02\)/, '模板的变更名与 token 随任务')
  assert.match(t2.stdout, /未随交付入库/, '已勾≥2 且 tasks.md 零 git 提交 → 当场提醒')
  // tasks.md 随交付入库后提醒消失
  execFileSync('git', ['add', '--', join(cwd, '.sillyspec', 'changes', change, 'tasks.md')], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', 'c'], { cwd, stdio: 'pipe' })
  const t3 = cli(['task', 'tick', '--change', change, '--task', 'task-03'])
  assert.equal(t3.status, 0, t3.stderr)
  assert.doesNotMatch(t3.stdout, /未随交付入库/, 'tasks.md 已入库——不再提醒')
  const again = cli(['task', 'tick', '--change', change, '--task', 'task-03'])
  assert.match(again.stdout, /已是勾选态/)
  assert.doesNotMatch(again.stdout, /git commit -m/, '幂等分支零教学重复')
  rmFixture(cwd)
})

// ── ⑧b~⑧e 候选交付面自动填充（2026-12-03-closeout-guidance-polish FR-02）──
// <交付文件…> 占位符要 agent 自拼易错；CLI 读工作区改动面（非 .sillyspec/）作候选填进 pathspec，
// 标注「含他侧文件请删」——多会话共享仓第一约束：候选只是省拼不是免核对。空/超限退回占位符。
// ownership 口径（2026-12-18-shared-repo-change-ownership task-03 / FR-04 零夹带）：候选只取本变更
// own 且工作区有改动的文件——无 verified claim 的直接写入不自动认领（声明面不构成 own），退回占位符
// 并提示归属不明计数；有声明 + verified claim 的 own 文件自动填入并提示剔除计数。
const startFixture = (label) => {
  const { cwd, cli } = makeRepo()
  const change = `2026-12-01-vtt-${label}`
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐候选交付面验证的面\n成功标准：\n- 行为甲\n- 行为乙\n- 行为丙']).status, 0)
  return { cwd, cli, change }
}

test('⑧b 工作区有非 .sillyspec 改动但无 verified claim → 不自动认领：退回占位符 + 「候选面为空（归属不明 N）」提示', async () => {
  const { cwd, cli, change } = startFixture('cand')
  mkdirSync(join(cwd, 'src'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'a.js'), 'x\n')
  writeFileSync(join(cwd, 'sp ace.js'), 'y\n')
  writeFileSync(join(cwd, 'base.txt'), 'modified\n')
  // ownership 快照复用前置（2026-12-30-task-tick-fast-path FR-01）：tick 不再同步全量归属解析，
  // 候选面过滤读 flow done/preflight 落盘的快照——预置空侧车（tick 追加写，路径先进 status 集合）
  // 后即时解析生成缓存，等价现实中「flow done 已跑过」
  writeFileSync(join(cwd, '.sillyspec', 'changes', change, 'task-ticks.jsonl'), '')
  const { resolveChangeOwnership } = await import('../src/change-ownership.js')
  await resolveChangeOwnership({ cwd, specBase: join(cwd, '.sillyspec'), change })
  const t = cli(['task', 'tick', '--change', change, '--task', 'task-01'])
  assert.equal(t.status, 0, t.stderr)
  assert.match(t.stdout, /候选面为空[^\n]*归属不明 3/, '提示行：工作区改动均非本变更 own（归属不明 3）')
  assert.match(t.stdout, /git add -- <交付文件…> /, '无 own 候选退回占位符')
  assert.doesNotMatch(t.stdout, /候选面——含他侧文件请删/, '旧口径「自动收集」标注不再出现')
  const addLine = t.stdout.split('\n').find((l) => l.includes('git add --')) || ''
  for (const p of [`.sillyspec/changes/${change}/tasks.md`, '.sillyspec/changes/2026-12-01-vtt-cand/task-ticks.jsonl']) {
    assert.ok(addLine.includes(p), `add 行 pathspec 含 ${p}（行：${addLine}）`)
  }
  rmFixture(cwd)
})

test('⑧b2 声明面 + verified claim 的 own 文件 → 候选自动填入并提示 ownership 过滤剔除计数；他侧/不明文件不进 pathspec', async () => {
  const { cwd, cli, change } = startFixture('own')
  const specBase = join(cwd, '.sillyspec')
  // 声明面：requirements 测试绑定（design 清单 ∪ taskcard ∪ requirements 同来源集合）
  writeFileSync(join(specBase, 'changes', change, 'requirements.md'), `${readFileSync(join(specBase, 'changes', change, 'requirements.md'), 'utf8')}\nFR-01: src/a.js「夹具绑定」\n`)
  mkdirSync(join(cwd, 'src'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'a.js'), 'x\n')
  writeFileSync(join(cwd, 'src', 'peer.js'), 'p\n') // 他侧/不明：无声明无 claim
  // 本会话（SILLYSPEC_SESSION_ID=s1）经钩子口径生成的 verified claim（新文件空 pre-image）
  const wc = await import('../src/write-claims.js')
  const changed = wc.computeChangedAnchors('', 'x\n', 'src/a.js')
  wc.appendWriteClaim(specBase, {
    claimId: wc.makeClaimId({ sessionId: 's1', toolUseId: 't1', path: 'src/a.js', postHash: wc.sha256Text('x\n') }),
    ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: wc.sha256Text(''), postHash: wc.sha256Text('x\n'),
    verified: true, change, degraded: changed.degraded === true, positionAmbiguous: changed.positionAmbiguous === true,
    anchors: [...changed.addedAnchors, ...changed.removedAnchors],
  })
  // 快照复用前置（2026-12-30-task-tick-fast-path）：预置空侧车 + 带本会话 id 生成 ownership 缓存
  // （claimSessionId 解析链 sessionId 入参 → own claims 判定与 tick 旧同步口径一致）
  writeFileSync(join(specBase, 'changes', change, 'task-ticks.jsonl'), '')
  const { resolveChangeOwnership } = await import('../src/change-ownership.js')
  await resolveChangeOwnership({ cwd, specBase, change, sessionId: 's1' })
  const t = cli(['task', 'tick', '--change', change, '--task', 'task-01'], { SILLYSPEC_SESSION_ID: 's1' })
  assert.equal(t.status, 0, t.stderr)
  assert.match(t.stdout, /候选面（本变更 own 且工作区改动的文件 1 个，ownership 过滤：归属不明 1）/, 'ownership 过滤提示含剔除计数')
  const addLine = t.stdout.split('\n').find((l) => l.includes('git add --')) || ''
  assert.ok(addLine.includes('src/a.js'), `add 行 pathspec 含 own 文件 src/a.js（行：${addLine}）`)
  assert.ok(!addLine.includes('src/peer.js'), `他侧/不明文件不进 pathspec（行：${addLine}）`)
  assert.doesNotMatch(t.stdout, /<交付文件…>/, '有 own 候选时无占位符')
  rmFixture(cwd)
})

test('⑧c 工作区无非 .sillyspec 改动 → 候选为空退回占位符形态，无候选面标注', () => {
  const { cwd, cli, change } = startFixture('empty')
  const t = cli(['task', 'tick', '--change', change, '--task', 'task-01'])
  assert.equal(t.status, 0, t.stderr)
  assert.match(t.stdout, /git add -- <交付文件…> /, '占位符形态在场')
  assert.doesNotMatch(t.stdout, /候选面|改动面过大/, '无候选零标注')
  rmFixture(cwd)
})

test('⑧d 无 claim 的 41 个工作区改动 → 不自动认领：退回占位符 + 「候选面为空（归属不明 41）」提示（超限判定按 own 面计）', async () => {
  const { cwd, cli, change } = startFixture('over')
  for (let i = 1; i <= 41; i++) writeFileSync(join(cwd, `f${String(i).padStart(2, '0')}.js`), 'x\n')
  // 快照复用前置同 ⑧b
  writeFileSync(join(cwd, '.sillyspec', 'changes', change, 'task-ticks.jsonl'), '')
  const { resolveChangeOwnership } = await import('../src/change-ownership.js')
  await resolveChangeOwnership({ cwd, specBase: join(cwd, '.sillyspec'), change })
  const t = cli(['task', 'tick', '--change', change, '--task', 'task-01'])
  assert.equal(t.status, 0, t.stderr)
  assert.match(t.stdout, /git add -- <交付文件…> /, '退回占位符')
  assert.match(t.stdout, /候选面为空[^\n]*归属不明 41/, '提示含归属不明与 N=41')
  assert.doesNotMatch(t.stdout, /改动面过大|候选面——含他侧文件请删/, 'own 面为空时不出超限/旧口径标注')
  assert.ok(!t.stdout.includes('f41.js'), '不列候选路径')
  rmFixture(cwd)
})

test('⑧e collectCandidateDeliverables 纯函数：箭头取后格/剥引号/滤 .sillyspec/ 前缀/去重/overLimit', async () => {
  const { collectCandidateDeliverables } = await import('../src/task-tick.js')
  assert.equal(typeof collectCandidateDeliverables, 'function', 'task-tick.js 导出 collectCandidateDeliverables')
  const porcelain = [' M src/a.js', '?? test/b.test.mjs', 'R  old.js -> new.js', ' M .sillyspec/changes/x/tasks.md', '?? "sp ace.js"', ' M src/a.js', '', '?? .sillyspec/.runtime/state/y.json'].join('\n')
  const r = collectCandidateDeliverables({ statusPorcelain: porcelain })
  assert.deepEqual(r.candidates, ['src/a.js', 'test/b.test.mjs', 'new.js', 'sp ace.js'], '解析：箭头后格、剥引号、滤 .sillyspec/、去重保序')
  assert.equal(r.overLimit, false)
  assert.deepEqual(collectCandidateDeliverables({ statusPorcelain: '' }), { candidates: [], overLimit: false }, '空输入')
  assert.deepEqual(collectCandidateDeliverables({}), { candidates: [], overLimit: false }, '缺省输入 fail-open')
  const many = Array.from({ length: 41 }, (_, i) => ` M f${i}.js`).join('\n')
  assert.equal(collectCandidateDeliverables({ statusPorcelain: many }).overLimit, true, '41 > 40 → overLimit')
  assert.equal(collectCandidateDeliverables({ statusPorcelain: many, limit: 41 }).overLimit, false, 'limit 可注入：41 不超 41')
  // ownership 口径：候选只取 own && working，超限按 own 面计；他侧/不明剔除计数
  const snap = { legacyFallback: false, files: [
    ...Array.from({ length: 41 }, (_, i) => ({ path: `f${i}.js`, attribution: 'own', working: true })),
    { path: 'peer.js', attribution: 'foreign', working: true },
    { path: 'unk.js', attribution: 'ambiguous', working: true },
    { path: 'committed-only.js', attribution: 'own', working: false },
    { path: '.sillyspec/docs/x.md', attribution: 'own', working: true },
  ] }
  const o = collectCandidateDeliverables({ statusPorcelain: '', ownership: snap })
  assert.equal(o.overLimit, true, 'own 面 41 > 40 → overLimit（按 own 面计，不按工作区改动总数 43）')
  assert.equal(o.candidates.length, 41, '候选只含 own && working（不含 committed-only 与 .sillyspec/）')
  assert.deepEqual(o.excluded, { foreign: 1, ambiguous: 1 }, '他侧/归属不明剔除计数')
})

test('⑦b 侧车写失败仅告警不阻断翻格（目录占位 EISDIR 形态）', () => {
  const { cwd, cli } = makeRepo()
  const change = '2026-10-01-vtt-8'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为甲\n- 行为乙\n- 行为丙']).status, 0)
  mkdirSync(join(cwd, '.sillyspec', 'changes', change, 'task-ticks.jsonl'), { recursive: true })
  const t = cli(['task', 'tick', '--change', change, '--task', 'task-01'])
  assert.equal(t.status, 0, '翻格主流程不受影响')
  const md = readFileSync(join(cwd, '.sillyspec', 'changes', change, 'tasks.md'), 'utf8')
  assert.match(md, /^- \[x\] task-01:/m, 'tasks.md 照常翻格')
  assert.match(t.stderr, /勾选留痕写失败|task-ticks/, '仅告警留痕')
  rmFixture(cwd)
})

// ── ④ 节奏门去重（纯函数）──

test('④a CLI 连续 tick 的采样合并跳被去重 → 无单拍多格判定', () => {
  const events = [
    { ts: 1, kind: 'task-done', stage: 'tasks', detail: 'checked 0→1', source: 'task-tick' },
    { ts: 1.1, kind: 'task-done', stage: 'tasks', detail: 'checked 1→2', source: 'task-tick' },
    { ts: 2, kind: 'task-done', stage: 'tasks', detail: 'checked 0→2' }, // watcher 3s 采样合并
  ]
  assert.equal(detectBatchCheckCadence(events), null, 'CLI 精确序列在案，采样合并跳剔除')
})

test('④b 纯 Edit 一把勾（无 CLI 事件）→ 仍检出最大跳', () => {
  const events = [
    { ts: 1, kind: 'task-done', stage: 'tasks', detail: 'checked 0→1' },
    { ts: 5, kind: 'task-done', stage: 'tasks', detail: 'checked 1→4' }, // 采样：一次翻三格
  ]
  const worst = detectBatchCheckCadence(events)
  assert.equal(worst.from, 1); assert.equal(worst.to, 4)
})

test('④c 混合面：CLI 勾 1 格 + Edit 一把翻 2 格 → 跳幅按 CLI 落点折算后仍检出 Edit 批量', () => {
  const events = [
    { ts: 1, kind: 'task-done', stage: 'tasks', detail: 'checked 0→1', source: 'task-tick' },
    { ts: 2, kind: 'task-done', stage: 'tasks', detail: 'checked 0→3' }, // 采样：含 CLI 那格 + Edit 两格
  ]
  const worst = detectBatchCheckCadence(events)
  assert.ok(worst, '仍有不可解释的批量跳')
  assert.equal(worst.from, 1, '起点按 CLI 落点抬高（CLI 已勾的 1 格不重复计入跳幅）')
  assert.equal(worst.to, 3)
})

// ── ⑤ done 全勾硬门（2026-10-07-allticked-gate：openspec all_done 对齐）──

test('⑤a 不勾+有交付 → 拒收（未全勾不放行——完成状态机）', () => {
  const { cwd, cli } = makeRepo()
  const change = '2026-10-01-vtt-2'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--no-review', '--input', '补齐任务行为验证的面\n成功标准：\n- 行为甲\n- 行为乙']).status, 0)
  fillSlots(cwd, change)
  writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
  execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', 'work（不勾选——懒路径同型场景）'], { cwd, stdio: 'pipe' })
  const d = cli(['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(d.status, 1, '未全勾应拒收')
  assert.match(d.stdout + d.stderr, /任务未全勾（0\/2）/, '全勾硬门文案（进度面）')
  assert.match(d.stdout + d.stderr, /task tick/, '出口指引含 tick 动词')
  assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', change)), true, 'change 保持 active（断点续）')
  rmFixture(cwd)
})

test('⑤b 部分勾选（认领面勾一半）→ 同样拒收；补齐 token 提交后放行', () => {
  const { cwd, cli } = makeRepo()
  const change = '2026-10-01-vtt-3'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--no-review', '--input', '补齐任务行为验证的面\n成功标准：\n- 行为甲\n- 行为乙']).status, 0)
  fillSlots(cwd, change)
  writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
  execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
  // 提交形态=task tick 回显模板的配对交付标记 `(<变更名> task-NN)`（2026-12-15-autotick-change-
  // attribution：无变更名的 (task-01) 不再是哨兵证据——本用例 ① 已断言该模板，补证据照模板走）
  execFileSync('git', ['commit', '-q', '-m', `feat: 行为甲 (${change} task-01)`], { cwd, stdio: 'pipe' })
  const t1 = cli(['task', 'tick', '--change', change, '--task', 'task-01'])
  assert.equal(t1.status, 0, 'tick task-01（有 token 证据）')
  const d = cli(['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(d.status, 1, '部分勾选拒收（1/2）')
  assert.match(d.stdout + d.stderr, /任务未全勾（1\/2）/, '进度面文案')
  // 出口走通：补第二格的 token 提交 → tick → 放行
  writeFileSync(join(cwd, 'work2.js'), 'export const b = 2\n')
  execFileSync('git', ['add', 'work2.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', `feat: 行为乙 (${change} task-02)`], { cwd, stdio: 'pipe' })
  assert.equal(cli(['task', 'tick', '--change', change, '--task', 'task-02']).status, 0)
  const ok = cli(['flow', 'done', '--acceptance', 'skip', '--change', change])
  assert.equal(ok.status, 0, `补齐后放行: ${ok.stdout}\n${ok.stderr}`)
  rmFixture(cwd)
})

// ── ⑥ 工件即时重推接线钉（2026-10-07-allticked-gate-docs-resync）──

test('⑥a shouldResyncDocs 纯函数：四工件内容变更触发、无关事件不触发', async () => {
  const { shouldResyncDocs } = await import('../src/watcher.js')
  assert.equal(shouldResyncDocs([{ kind: 'file-update', detail: 'tasks.md 内容变更' }]), true, 'tasks 变更')
  assert.equal(shouldResyncDocs([{ kind: 'file', detail: 'design.md 出现' }]), true, 'design 出现')
  assert.equal(shouldResyncDocs([{ kind: 'file-update', detail: 'requirements.md 内容变更' }]), true)
  assert.equal(shouldResyncDocs([{ kind: 'file-update', detail: 'proposal.md 内容变更' }]), true)
  assert.equal(shouldResyncDocs([{ kind: 'task-done', detail: 'checked 0→1' }]), false, '勾选事件不是文档变更')
  assert.equal(shouldResyncDocs([{ kind: 'file-update', detail: 'tasks/task-01.md 内容变更' }]), false, '任务卡文件不在四工件面（卡内容走既有事件链）')
  assert.equal(shouldResyncDocs([{ kind: 'commit', detail: 'abc' }, { kind: 'file-update', detail: 'src/x.js 内容变更' }]), false, '代码/提交事件不触发')
  assert.equal(shouldResyncDocs([]), false)
  assert.equal(shouldResyncDocs(null), false)
})

test('⑥b 重推接线钉：task tick 后触发 triggerSync；watcher 循环消费 shouldResyncDocs+防抖', () => {
  const tickSrc = readFileSync(join(ROOT, 'src', 'task-tick.js'), 'utf8')
  assert.ok(tickSrc.includes('triggerSync(cwd, changeName'), 'task tick 翻格后 best-effort triggerSync')
  assert.ok(tickSrc.includes('2026-10-07-allticked-gate-docs-resync'), '留痕注释')
  const watcherSrc = readFileSync(join(ROOT, 'src', 'watcher.js'), 'utf8')
  assert.ok(watcherSrc.includes('shouldResyncDocs(events)'), 'watcher 主循环消费判定函数')
  assert.ok(watcherSrc.includes('DOCS_RESYNC_COOLDOWN_MS'), '防抖冷却在场')
  const flowSrc = readFileSync(join(ROOT, 'src', 'flow.js'), 'utf8')
  assert.ok(flowSrc.includes('任务未全勾'), 'flow done 全勾硬门文案在场')
  assert.ok(flowSrc.includes("sentinel: 'incomplete-tasks'"), '拒收落遥测')
})
