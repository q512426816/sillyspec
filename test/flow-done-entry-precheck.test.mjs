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
