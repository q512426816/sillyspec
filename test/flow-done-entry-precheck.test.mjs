/**
 * flow-done-entry-precheck.test.mjs — 2027-01-01-flow-done-precheck-micro-signals
 *
 * FR-02：flow done 哨兵拒收按 sent.missing 逐任务打印可照抄 task tick --evidence 命令。
 * FR-03：flow done 入口并列前置检查（≥2 项阻断一次列全 + 各修复命令 / 单项照旧 / 全过静默）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

function rmFixture(dir) {
  for (let i = 0; i < 6; i++) {
    try { rmSync(dir, { recursive: true, force: true }); return } catch {
      if (i === 5) { console.warn(`⚠️ 夹具清理失败（EPERM 环境竞态，不判用例失败）：${dir}`); return }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150)
    }
  }
}

function gitRepo(dir) {
  const run = (args) => execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
  run(['init', '-q', '-b', 'main']); run(['config', 'user.email', 't@t']); run(['config', 'user.name', 't'])
  return run
}

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'entry-pre-'))
  const run = gitRepo(cwd)
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node -e 0"\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  run(['add', '.']); run(['commit', '-q', '-m', 'base'])
  return { cwd, run }
}

const ENV = { ...process.env, SILLYSPEC_WATCHER: '0' }
function cli(cwd, args, env = ENV) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 180_000, env })
}

/** v2 起草槽作答（同 flow-done-preflight 夹具约定）。 */
function fillV2(cwd, change) {
  const base = join(cwd, '.sillyspec', 'changes', change)
  const dp = join(base, 'design.md')
  const dText = readFileSync(dp, 'utf8')
  if (/<!--AGENT:槽\d+/.test(dText)) {
    writeFileSync(dp, dText.replace(/(<!--AGENT:槽\d+[^\n]*-->)/g, '$1\n不适用：入口预检夹具'))
    writeFileSync(join(base, 'requirements.md'), readFileSync(join(base, 'requirements.md'), 'utf8')
      .replace(/(<!--AGENT:FR区[^\n]*-->)/g, '$1\n### FR-01: 入口预检夹具行为\nGiven 轻量变更在跑\nWhen flow done 执行\nThen 前置检查通过')
      .replace(/(<!--AGENT:测试绑定FR-\d+[^\n]*-->)/g, '$1\n不适用：入口预检夹具'))
  } else {
    writeFileSync(dp, dText.replace(/^(本变更怎么解决问题|动哪些函数|逐行列出|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/gm, '$&\n不适用：入口预检夹具'))
    writeFileSync(join(base, 'requirements.md'), readFileSync(join(base, 'requirements.md'), 'utf8')
      .replace(/^- （待撰写.*$/gm, '- 系统 MUST 入口预检通过（夹具行为句）')
      .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：入口预检夹具'))
  }
}

test('FR-02 哨兵拒收逐任务命令：sent.missing 每个缺失任务给可照抄 task tick --evidence 命令', () => {
  const { cwd, run } = makeRepo()
  const cn = '2027-01-01-entry-sentinel'
  try {
    const s = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--autopilot', '--no-review', '--input', '哨兵逐任务命令回归夹具\n\n成功标准：\n- 命令可照抄'])
    assert.equal(s.status, 0, `${s.stdout}\n${s.stderr}`)
    const cd = join(cwd, '.sillyspec', 'changes', cn)
    fillV2(cwd, cn)
    writeFileSync(join(cd, 'tasks.md'), '---\nauthor: t\n---\n\n# 任务\n\n- [x] task-01: 做甲\n- [x] task-02: 做乙\n- [x] task-03: 做丙\n')
    writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
    run(['add', 'work.js'])
    run(['commit', '-q', '-m', `work (${cn} task-01)`])
    const d = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', cn])
    assert.equal(d.status, 1, `哨兵应拒收 exit 1：${d.stdout}\n${d.stderr}`)
    const out = d.stdout + d.stderr
    assert.match(out, /哨兵断言拒收/, '哨兵拒收文案在场')
    assert.ok(out.includes(`sillyspec task tick --change ${cn} --task task-02 --evidence`), `逐任务命令 task-02 在场：${out.slice(-800)}`)
    assert.ok(out.includes(`sillyspec task tick --change ${cn} --task task-03 --evidence`), '逐任务命令 task-03 在场')
    assert.ok(!out.includes(`--task task-01 --evidence`), '有证据的任务不列命令')
    assert.ok(out.includes('备选'), '备选处置提示在场')
  } finally { rmFixture(cwd) }
})

test('FR-03 入口并列前置检查：升档待确认 + tasks 未全勾 + 任务零证据同时存在 → 一次输出全含各项与命令', () => {
  const { cwd, run } = makeRepo()
  const cn = '2027-01-01-entry-triple'
  try {
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', cn, '--authorized', '走 micro（入口预检夹具）', '--input', '入口预检三问题夹具标题\n\n成功标准：\n- 标准一\n- 标准二'])
    assert.equal(s.status, 0, `${s.stdout}\n${s.stderr}`)
    // 触发 micro 升档（无 package.json → 公开面未判定保守升档）
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'index.js'), 'export const a = 1\n')
    run(['add', 'src/index.js'])
    run(['commit', '-q', '-m', `feat: x (${cn})`])
    const d1 = cli(cwd, ['flow', 'done', '--change', cn])
    assert.equal(d1.status, 1, `应升档 exit 1：${d1.stdout}\n${d1.stderr}`)
    assert.match(d1.stdout + d1.stderr, /自动升档/)
    // 造三问题并存：升档待确认（未批准）+ task-02 未勾 + task-01 已勾但零证据
    const cd = join(cwd, '.sillyspec', 'changes', cn)
    writeFileSync(join(cd, 'tasks.md'), '---\nauthor: t\n---\n\n# 任务\n\n- [x] task-01: 标准一\n- [ ] task-02: 标准二\n')
    const d2 = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', cn])
    assert.equal(d2.status, 1, `入口预检应阻断 exit 1：${d2.stdout}\n${d2.stderr}`)
    const out = d2.stdout + d2.stderr
    assert.match(out, /入口前置检查未过/, '入口并列清单头')
    assert.match(out, /3 项阻断同时存在/, '三项并列')
    assert.ok(out.includes('升档待确认') && out.includes('spec 断点未批准'), '项①升档待确认')
    assert.ok(out.includes('tasks 未全勾'), '项②tasks 未全勾')
    assert.ok(out.includes('零完成证据'), '项③任务零证据')
    assert.ok(out.includes(`sillyspec flow approve --change ${cn} --user-confirmed`), '项①修复命令')
    assert.ok(out.includes(`sillyspec task tick --change ${cn} --task task-02`), '项②修复命令')
    assert.ok(out.includes(`sillyspec task tick --change ${cn} --task task-01 --evidence`), '项③修复命令')
    // 幂等：同一状态重跑仍 exit 1
    const d3 = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', cn])
    assert.equal(d3.status, 1)
  } finally { rmFixture(cwd) }
})

test('FR-03 单项存在照旧：仅升档待确认（tasks 全勾且有证据）→ 走原门，不输出入口并列清单', () => {
  const { cwd, run } = makeRepo()
  const cn = '2027-01-01-entry-single'
  try {
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', cn, '--authorized', '走 micro（入口预检夹具）', '--input', '入口预检单项夹具标题\n\n成功标准：\n- 标准一\n- 标准二'])
    assert.equal(s.status, 0, `${s.stdout}\n${s.stderr}`)
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'index.js'), 'export const a = 1\n')
    run(['add', 'src/index.js'])
    run(['commit', '-q', '-m', `feat: x (${cn})`])
    const d1 = cli(cwd, ['flow', 'done', '--change', cn])
    assert.equal(d1.status, 1, '应升档 exit 1')
    // 所有任务勾上且有配对证据提交 → 只剩「升档待确认」一项
    const cd = join(cwd, '.sillyspec', 'changes', cn)
    writeFileSync(join(cd, 'tasks.md'), '---\nauthor: t\n---\n\n# 任务\n\n- [x] task-01: 标准一\n- [x] task-02: 标准二\n')
    writeFileSync(join(cwd, 'ev.txt'), 'done\n')
    run(['add', 'ev.txt'])
    run(['commit', '-q', '-m', `chore: evidence (${cn} task-01 task-02)`])
    const d2 = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', cn])
    assert.equal(d2.status, 1, '单项仍阻断 exit 1')
    const out = d2.stdout + d2.stderr
    assert.match(out, /spec 断点未批准|升档待确认|spec 断点已撤销/, '原门文案（spec 未批准）')
    assert.ok(!out.includes('入口前置检查未过'), '单项不触发入口并列清单（照旧走原门）')
  } finally { rmFixture(cwd) }
})

test('FR-03 全过静默：无阻断时不输出入口前置检查，正常走原流程收口成功', () => {
  const { cwd, run } = makeRepo()
  const cn = '2027-01-01-entry-clean'
  try {
    const s = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--autopilot', '--no-review', '--input', '入口预检全过夹具标题\n\n成功标准：\n- 行为乙'])
    assert.equal(s.status, 0, `${s.stdout}\n${s.stderr}`)
    const cd = join(cwd, '.sillyspec', 'changes', cn)
    fillV2(cwd, cn)
    writeFileSync(join(cd, 'tasks.md'), '---\nauthor: t\n---\n\n# 任务\n\n- [x] task-01: 做甲\n')
    writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
    run(['add', 'work.js'])
    run(['commit', '-q', '-m', `work (${cn} task-01)`])
    const d = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', cn])
    assert.equal(d.status, 0, `全过应成功收口：${d.stdout}\n${d.stderr}`)
    assert.ok(!(d.stdout + d.stderr).includes('入口前置检查未过'), '全过静默（无入口前置检查输出）')
  } finally { rmFixture(cwd) }
})
