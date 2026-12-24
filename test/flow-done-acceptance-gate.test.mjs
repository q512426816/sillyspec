/**
 * flow-done-acceptance-gate.test.mjs — done contract 子步与 acceptance 权威子步 e2e
 * （2026-11-29-flow-entry-table-acceptance task-06/task-07，D-002@v2 / D-009@v2 / D-001@v1 / D-012@v1）。
 * 本文件 task-06 先落 contract 面；task-07 追加 acceptance 面。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

function gitRepo(dir) {
  const run = (args) => execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
  run(['init', '-q', '-b', 'main']); run(['config', 'user.email', 't@t']); run(['config', 'user.name', 't'])
  return run
}

/**
 * 夹具清理（2026-12-03-closeout-guidance-polish 收口阻塞修复）：Windows 下 teardown rmSync 撞
 * 「CLI 子进程退出后句柄释放延迟/后台扫描」抛 EPERM，把断言全过的用例标红（实测门两轮 FAIL、
 * 基线树 HEAD~1 同款复现=既有环境竞态非变更引入）。清理失败不影响测试有效性——重试 3 次
 * （150ms 同步间隔），仍败仅 warn，绝不判用例失败；tmp 归 OS 清理。
 */
function rmFixture(p) {
  for (let i = 0; i < 3; i++) {
    try { rmSync(p, { recursive: true, force: true }); return } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150) }
  }
  try { rmSync(p, { recursive: true, force: true }) } catch (e) { console.warn(`teardown 清理失败（不影响用例判定）：${e.code || e.message} ${p}`) }
}

/**
 * thin 变更夹具（flow-done-preflight setupThinChange 同款）：start(autopilot+--no-review)
 * → 四节作答 + entries 表 + 契约动词行 + 文件清单 → tasks 勾选证据提交 → work 提交。
 * contractLines：接口契约节追加的动词前缀行数组。
 * opts.turbo：flow start 带 --turbo。leaveUntracked：追加未 add 的 src/extra.js（--untracked 用例）。
 */
function setupThinWithContract(cwd, cn, contractLines, { turbo = false, leaveUntracked = false, leaveDirty = false } = {}) {
  const run = gitRepo(cwd)
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\n  lint: "node exit0.js"\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'exit0.js'), 'process.exit(0)\n')
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  run(['add', '.']); run(['commit', '-q', '-m', 'base'])
  const env = { ...process.env, SILLYSPEC_WATCHER: '0' }
  const cli = (args) => spawnSync(process.execPath, [CLI, '--dir', cwd, ...args], { cwd, encoding: 'utf8', timeout: 300_000, env })
  const startArgs = ['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--autopilot', '--no-review', '--input', '契约对账 e2e 夹具变更面\n\n成功标准：\n- 契约对账行为面']
  if (turbo) startArgs.push('--turbo')
  const s1 = cli(startArgs)
  assert.equal(s1.status, 0, `start 失败: ${s1.stderr}`)
  const base = join(cwd, '.sillyspec', 'changes', cn)
  writeFileSync(join(base, 'design.md'), readFileSync(join(base, 'design.md'), 'utf8')
    .replace(/^(本变更怎么解决问题|动哪些函数|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/gm, '$&\n夹具实质作答：对账链路验证，无时序窗口。')
    .replace(/\|---\|---\|---\|---\|---\|/, '|---|---|---|---|---|\n| CLI 命令 | 契约按行分派 | 高 | FR-夹具 | — |')
    .replace(/(## 接口契约\n)/, `$1${contractLines.join('\n')}\n`)
    + '\n## 文件变更清单\n\n| 操作 | 路径 | 说明 |\n|---|---|---|\n| 新增 | src/work.js | 交付 |\n')
  writeFileSync(join(base, 'requirements.md'), readFileSync(join(base, 'requirements.md'), 'utf8')
    .replace(/^- （待撰写.*$/gm, '- 系统 MUST 达成该条标准行为（协议夹具行为句）')
    .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：协议夹具——无独立测试面'))
  writeFileSync(join(base, 'tasks.md'), '---\nauthor: fixture\n---\n\n# 任务注册表（Tasks）\n\n- [x] task-01: 交付 src/work.js（e2e 夹具）\n')
  mkdirSync(join(cwd, 'src'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'work.js'), 'export const a = 1\n')
  writeFileSync(join(cwd, 'ev.txt'), 'tick evidence\n')
  run(['add', join('.sillyspec', 'changes', cn, 'tasks.md'), 'ev.txt'])
  run(['commit', '-q', '-m', `docs: 勾选与证据 (${cn}) (task-01)`])
  run(['add', 'src/work.js'])
  if (!leaveDirty) run(['commit', '-q', '-m', `feat: 交付 work (${cn}) (task-01)`])
  if (leaveUntracked) writeFileSync(join(cwd, 'src', 'extra.js'), 'export function freshSym() { return 1 }\n')
  return { cwd, cli, base, run, env }
}


/** 收口感知的 flow-state 读取：变更收口完成后目录迁 archive/，优先读活跃路径、缺失读归档路径。 */
function readFlowStateAny(base, cn) {
  try { return readFileSync(join(base, 'flow-state.yaml'), 'utf8') } catch { return readFileSync(join(base, '..', 'archive', cn, 'flow-state.yaml'), 'utf8') }
}

test('⑥a contract：新增未 add 新文件 --untracked 命中 → done 不拦（收口完成）', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-new-done'
  const { cli } = setupThinWithContract(cwd, cn, ['- 新增 `freshSym` @src/extra.js'], { leaveUntracked: true })
  const r = cli(['flow', 'done', '--change', cn, '--acceptance', 'skip'])
  const out = r.stdout + r.stderr
  assert.ok(out.includes('做了 1 / 偏离 0'), `对账统计在场（输出尾部：${out.split('\n').slice(-8).join(' | ')}）`)
  assert.ok(!out.includes('契约偏离'), '零偏离不拦')
  rmFixture(cwd)
})

test('⑥b contract：删除符号测试残留 → drift 阻断 exit≠0；--accept-contract-drift 签收续跑', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-drift'
  const { cli, run } = setupThinWithContract(cwd, cn, ['- 删除 `goneSym` @src/work.js'])
  // 残留源：caller.js 引 goneSym（已提交）
  writeFileSync(join(cwd, 'caller.js'), 'goneSym()\n')
  run(['add', 'caller.js']); run(['commit', '-q', '-m', 'chore: caller 残留'])
  const r1 = cli(['flow', 'done', '--change', cn])
  const out1 = r1.stdout + r1.stderr
  assert.notEqual(r1.status, 0, 'drift 未签收必须阻断')
  assert.ok(out1.includes('契约偏离 1 项'), `偏离统计在场（尾部：${out1.split('\n').slice(-8).join(' | ')}）`)
  assert.ok(out1.includes('[删除] goneSym'), '偏离行在场')
  assert.ok(out1.includes('--accept-contract-drift'), '签收指引在场')
  // 签收续跑：contract 子步已 mark？——阻断发生在 mark 前（半态可重入），带 flag 重入重对账后签收
  const r2 = cli(['flow', 'done', '--change', cn, '--accept-contract-drift', '--acceptance', 'skip'])
  const out2 = r2.stdout + r2.stderr
  assert.ok(out2.includes('已按 --accept-contract-drift 签收留痕') || out2.includes('已签收'), `签收留痕在场（尾部：${out2.split('\n').slice(-8).join(' | ')}）`)
  rmFixture(cwd)
})

test('⑥c contract：turbo 下 drift 降 advisory 不阻断', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-turbo'
  const { cli, run } = setupThinWithContract(cwd, cn, ['- 删除 `goneSym` @src/work.js'], { turbo: true })
  writeFileSync(join(cwd, 'caller.js'), 'goneSym()\n')
  run(['add', 'caller.js']); run(['commit', '-q', '-m', 'chore: caller 残留'])
  const r = cli(['flow', 'done', '--change', cn, '--acceptance', 'skip'])
  const out = r.stdout + r.stderr
  assert.ok(out.includes('契约偏离 1 项（turbo 降 advisory 不阻断）'), `turbo advisory 形态（尾部：${out.split('\n').slice(-8).join(' | ')}）`)
  assert.ok(out.includes('flow done 完成'), 'turbo 收口完成')
  rmFixture(cwd)
})

test('⑥d contract：存量代别（anchor 无动词前缀）跳过 + advisory 一行', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-legacy'
  const { cli, base } = setupThinWithContract(cwd, cn, ['- 自由文本：`DockHost` 新增可选 prop（旧形态不参与对账）'])
  // 把 anchor 契约节 lines 换成旧文本（模拟存量在途变更）
  const lp = join(cwd, '.sillyspec', '.runtime', 'state', `draft-ledger-${cn}.json`)
  const ledger = JSON.parse(readFileSync(lp, 'utf8'))
  for (const s of ledger.anchor.designQuestions.sections) {
    if (s.key === 'contract') s.lines = ['动了哪些函数/端点/命令/文件格式？']
  }
  writeFileSync(lp, JSON.stringify(ledger))
  const r = cli(['flow', 'done', '--change', cn, '--acceptance', 'skip'])
  const out = r.stdout + r.stderr
  assert.ok(out.includes('契约对账跳过'), `存量 advisory 在场（尾部：${out.split('\n').slice(-8).join(' | ')}）`)
  assert.ok(out.includes('flow done 完成'), '存量收口完成')
  rmFixture(cwd)
})

// ── task-07（acceptance 权威子步 + 三态记录）──

test('⑦a 预检拦截渲染清单 + rendered_at 留痕；⑦b --acceptance skip 写盘续跑', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-block-skip'
  const { cli, base } = setupThinWithContract(cwd, cn, ['- 新增 `a` @src/work.js'])
  // 首轮 done：无 --acceptance → 预检拦 + 清单渲染
  const r1 = cli(['flow', 'done', '--change', cn])
  const out1 = r1.stdout + r1.stderr
  assert.notEqual(r1.status, 0, '未记录验收必须拦')
  assert.ok(out1.includes('验收清单（入口 × 预期行为）'), `清单标题在场（尾部：${out1.split('\n').slice(-10).join(' | ')}）`)
  assert.ok(out1.includes('☐ CLI 命令'), '入口行渲染')
  assert.ok(out1.includes('self 闸门'), 'self 闸门文案在场')
  assert.ok(out1.includes('--acceptance self'), '三态指引在场')
  assert.ok(out1.includes('与断点②收口确认合并为同一次 AskUserQuestion'), '预检阻断含合并单次问询提示')
  assert.ok(out1.includes('不连续问两次'), '不连续问两次提示')
  const st1 = readFlowStateAny(base, cn)
  assert.ok(st1.includes('acceptance_rendered_at'), 'rendered_at 留痕 flow-state')
  // 第二轮带 --acceptance skip → 写盘续跑
  const r2 = cli(['flow', 'done', '--change', cn, '--acceptance', 'skip'])
  const out2 = r2.stdout + r2.stderr
  assert.ok(out2.includes('验收已记录：mode=skip'), `记录行在场（尾部：${out2.split('\n').slice(-8).join(' | ')}）`)
  assert.ok(out2.includes('flow done 完成'), 'skip 续跑收口完成')
  assert.ok(!out2.includes('验收清单（入口 × 预期行为）'), '重入零重复渲染')
  const st2 = readFlowStateAny(base, cn)
  assert.ok(/mode:\s*skip/.test(st2), 'acceptance.mode 落盘')
  assert.ok(/by:/.test(st2), 'acceptance.by 落盘')
  rmFixture(cwd)
})

// ── ⑦d（2026-12-03-closeout-guidance-polish FR-04）：行为类契约折叠呈现 ──
// 旧：验收清单入口表 5 行后再逐行「☐ 契约需人判：[行为] …」×N，与入口表/📋 契约对账段三重重复。
// 新：行为类折叠一行计数；📋 契约对账段仍逐行 🙋（清单的「见 📋 契约对账段」指向此处）。
test('⑦d 行为类契约折叠：验收清单不逐列「契约需人判：[行为]」，折叠一行计数；契约对账段仍逐行 🙋', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-12-03-acc-behavior-fold'
  const { cli } = setupThinWithContract(cwd, cn, ['- 行为：CLI 回显按行分派', '- 行为：回显文案保持既有形态'])
  const r1 = cli(['flow', 'done', '--change', cn])
  const out1 = r1.stdout + r1.stderr
  assert.notEqual(r1.status, 0, '未记录验收必须拦')
  assert.ok(out1.includes('需人判 2'), `契约对账计数在场（尾部：${out1.split('\n').slice(-12).join(' | ')}）`)
  assert.ok(out1.includes('🙋 [行为] CLI 回显按行分派'), '📋 契约对账段行为项仍逐行 🙋')
  assert.ok(out1.includes('验收清单（入口 × 预期行为）'), '清单标题在场')
  assert.ok(!out1.includes('☐ 契约需人判：[行为]'), '验收清单不再逐行列行为类')
  assert.ok(out1.includes('☐ 行为契约 2 条需人判（见上方入口表 / 📋 契约对账段）'), '折叠一行计数在场')
  assert.ok(out1.includes('☐ CLI 命令'), '入口表行照常渲染')
  rmFixture(cwd)
})

test('⑦c --acceptance agent evidence 空 → exit 2 零写盘', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-agent-empty'
  const { cli, base } = setupThinWithContract(cwd, cn, ['- 新增 `a` @src/work.js'])
  const r = cli(['flow', 'done', '--change', cn, '--acceptance', 'agent'])
  const out = r.stdout + r.stderr
  assert.equal(r.status, 2, `evidence 空必须 exit 2（实际 ${r.status}）`)
  assert.ok(out.includes('--evidence'), '缺证据指引在场')
  const st = readFlowStateAny(base, cn)
  assert.ok(!/mode:\s*agent/.test(st), '零写盘（flow-state 无 acceptance.mode）')
  rmFixture(cwd)
})

test('⑦d 首轮带 flag（清单未经预检渲染）→ advisory 不阻断', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-first-flag'
  const { cli } = setupThinWithContract(cwd, cn, ['- 新增 `a` @src/work.js'])
  const r = cli(['flow', 'done', '--change', cn, '--acceptance', 'self'])
  const out = r.stdout + r.stderr
  assert.ok(out.includes('清单未经预检拦截渲染'), `advisory 在场（尾部：${out.split('\n').slice(-8).join(' | ')}）`)
  assert.ok(out.includes('若已经 flow status 预呈现清单可忽略'), 'D-010 诚实文案在场')
  assert.ok(out.includes('flow done 完成'), '首轮带 flag 收口完成')
  rmFixture(cwd)
})

test('⑦e turbo 留痕 mode=skip by=turbo 不拦', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-turbo-mark'
  const { cli, base } = setupThinWithContract(cwd, cn, ['- 新增 `a` @src/work.js'], { turbo: true })
  const r = cli(['flow', 'done', '--change', cn])
  const out = r.stdout + r.stderr
  assert.ok(out.includes('turbo 极速档验收留痕'), `turbo 留痕行在场（尾部：${out.split('\n').slice(-8).join(' | ')}）`)
  assert.ok(out.includes('flow done 完成'), 'turbo 收口完成')
  const st = readFlowStateAny(base, cn)
  assert.ok(/mode:\s*skip/.test(st) && /by:\s*turbo/.test(st), 'acceptance=skip/turbo 落盘')
  rmFixture(cwd)
})

test('⑦f adopted brainstorm 变更不拦（skipDesign 同向豁免）', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-adopted'
  const { cli, base } = setupThinWithContract(cwd, cn, ['- 新增 `a` @src/work.js'])
  // 伪造 adopted 态（flow start 收编 brainstorm 产物的等价形态）
  writeFileSync(join(base, 'flow-state.yaml'), readFileSync(join(base, 'flow-state.yaml'), 'utf8') + 'adopted_from: brainstorm\n')
  const r = cli(['flow', 'done', '--change', cn])
  const out = r.stdout + r.stderr
  assert.ok(!out.includes('验收清单（入口 × 预期行为）'), `adopted 不渲染清单（尾部：${out.split('\n').slice(-8).join(' | ')}）`)
  assert.ok(out.includes('flow done 完成'), 'adopted 收口完成')
  rmFixture(cwd)
})

test('⑦g 存量代别（anchor 无 entries）验收门零生效零拦', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-legacy-acc'
  const { cli } = setupThinWithContract(cwd, cn, ['- 新增 `a` @src/work.js'])
  const lp = join(cwd, '.sillyspec', '.runtime', 'state', `draft-ledger-${cn}.json`)
  const ledger = JSON.parse(readFileSync(lp, 'utf8'))
  ledger.anchor.designQuestions.sections = ledger.anchor.designQuestions.sections.filter((s) => s.key !== 'entries')
  writeFileSync(lp, JSON.stringify(ledger))
  const r = cli(['flow', 'done', '--change', cn])
  const out = r.stdout + r.stderr
  assert.ok(!out.includes('验收清单（入口 × 预期行为）'), '存量不渲染清单')
  assert.ok(out.includes('flow done 完成'), '存量收口完成')
  rmFixture(cwd)
})

// ── task-08（flow status 验收清单渲染——只读预呈现面）──

test('⑧a status 渲染验收清单零写盘；⑧b 已记录态显示记录行', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-status-render'
  const { cli, base } = setupThinWithContract(cwd, cn, ['- 新增 `a` @src/work.js'])
  // 未记录：status 渲染清单（预呈现面）
  const s1 = cli(['flow', 'status', '--change', cn])
  const o1 = s1.stdout + s1.stderr
  assert.ok(o1.includes('验收：⬜ 未记录'), `未记录态在场（输出：${o1.slice(0, 500)}）`)
  assert.ok(o1.includes('☐ CLI 命令'), '清单入口行渲染')
  assert.ok(o1.includes('与断点②收口确认合并为同一次 AskUserQuestion'), 'status 未记录行含合并问询提示')
  // 零写盘断言：status 后 flow-state 无 acceptance_rendered_at
  const stBefore = readFileSync(join(base, 'flow-state.yaml'), 'utf8')
  assert.ok(!stBefore.includes('acceptance_rendered_at'), 'status 零写盘（不写 rendered_at）')
  // 记录后：显示记录行不渲染清单
  const d = cli(['flow', 'done', '--change', cn, '--acceptance', 'skip'])
  assert.ok((d.stdout + d.stderr).includes('flow done 完成'), '先行收口完成')
  rmFixture(cwd)
})

test('⑧c 已记录变更 status 显示记录态（归档前路径）', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-status-recorded'
  const { cli, base } = setupThinWithContract(cwd, cn, ['- 新增 `a` @src/work.js'])
  // 模拟已记录：直接写 flow-state acceptance
  writeFileSync(join(base, 'flow-state.yaml'), readFileSync(join(base, 'flow-state.yaml'), 'utf8') + 'acceptance:\n  mode: self\n  by: 夹具用户\n')
  const s = cli(['flow', 'status', '--change', cn])
  const o = s.stdout + s.stderr
  assert.ok(o.includes('验收：✅ 已记录'), `记录态显示（输出：${o.slice(0, 500)}）`)
  assert.ok(o.includes('mode=self'), 'mode 在场')
  assert.ok(!o.includes('☐ CLI 命令'), '已记录不渲染清单')
  rmFixture(cwd)
})

test('⑧d 存量代别 status 不渲染验收块', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-11-29-acc-status-legacy'
  const { cli } = setupThinWithContract(cwd, cn, ['- 新增 `a` @src/work.js'])
  const lp = join(cwd, '.sillyspec', '.runtime', 'state', `draft-ledger-${cn}.json`)
  const ledger = JSON.parse(readFileSync(lp, 'utf8'))
  ledger.anchor.designQuestions.sections = ledger.anchor.designQuestions.sections.filter((s) => s.key !== 'entries')
  writeFileSync(lp, JSON.stringify(ledger))
  const s = cli(['flow', 'status', '--change', cn])
  const o = s.stdout + s.stderr
  assert.ok(!o.includes('验收：'), `存量不渲染（输出：${o.slice(0, 400)}）`)
  rmFixture(cwd)
})

// ── ⑦e（2026-12-10-flow-done-first-run-double-gate）：双阻断合并处置序列 + 现成提交命令 ──
// 首跑 flow done 固定被「验收清单 + 交付缺口」一起拦（fail-together），但处置素材此前
// 只有文字出路——修复后预检一次给全：dirty-gap 附 pathspec=缺口全集的现成 git add/commit
// 命令（核对即抄），双阻断附「先提交交付面 → 再验收三选一 → 带 flag 重跑」合并序列。
test('⑦e 双阻断：现成提交命令 + 合并处置序列一次给全（首跑即终跑素材）', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'accept-gate-'))
  const cn = '2026-12-10-acc-double-gate'
  const { cli } = setupThinWithContract(cwd, cn, ['- 新增 `a` @src/work.js'], { leaveDirty: true })
  const r1 = cli(['flow', 'done', '--change', cn])
  const out1 = r1.stdout + r1.stderr
  assert.notEqual(r1.status, 0, '双阻断必须拦')
  assert.ok(out1.includes('验收清单（入口 × 预期行为）'), '验收清单渲染在场')
  assert.ok(out1.includes('未提交交付文件未入冻结面'), 'dirty 缺口条件在场')
  assert.ok(out1.includes('📋 ③ 现成命令'), '现成提交命令指引在场')
  assert.match(out1, new RegExp(`git commit -m "<交付概括> \\(${cn}\\)" -- src/work\\.js`), '现成命令 pathspec=缺口全集、消息尾缀带变更名')
  assert.ok(out1.includes('双阻断处置序列'), '合并处置序列在场')
  assert.ok(out1.includes('--acceptance <self|agent|skip>'), '序列含验收三态重跑')
  rmFixture(cwd)
})
