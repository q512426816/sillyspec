/**
 * flow-tick-prototype.test.mjs — 任务勾选纪律 + adopt 产物必读（2026-09-25-flow-tick-prototype）
 *
 * 验收面：
 *   ① fresh 简报含任务勾选纪律；
 *   ② adopt 简报动态枚举变更目录产物（design/decisions/原型 HTML）并显式点名原型必看；
 *   ③ flow status 显示任务勾选进度；
 *   ④ flow done 勾选缺失 advisory（认领面不阻断；镜像未认领面 2026-10-03 起走收口代勾——task-tick.test.mjs）。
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

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'ftp-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 120_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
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
  const ap = spawnSync(process.execPath, [CLI, 'flow', 'approve', '--change', change], { cwd, encoding: 'utf8', timeout: 120_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  assert.equal(ap.status, 0, `flow approve 失败: ${ap.stdout}\n${ap.stderr}`)
}

test('① fresh 简报含勾选纪律 + ③ status 显示勾选进度', () => {
  const { cwd, cli } = makeRepo()
  const s = cli(['flow', 'start', '--doc-protocol', 'v2', '--change', '2026-09-02-ftp-1', '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X'])
  assert.equal(s.status, 0)
  assert.match(s.stdout, /任务面归你/, 'fresh 任务面归属（thin-agent-tasks 覆写语义）')
  // 任务拟法指引（2026-10-12-closeout-task-guidance）：收口/推送/发布不单列 task + 单列则先 token 提交后勾选
  assert.match(s.stdout, /任务拟法：收口\/推送\/发布类动作不单列 task/, 'fresh 横幅含任务拟法指引')
  assert.match(s.stdout, /勾选前先做消息预埋 task-NN token 的交付提交/, '单列收口任务的证据先行指引在场')
  const st = cli(['flow', 'status', '--change', '2026-09-02-ftp-1'])
  assert.match(st.stdout, /任务勾选：0\/1/, 'status 显示勾选进度')
  rmSync(cwd, { recursive: true, force: true })
})

test('② adopt 简报枚举产物 + 原型点名', () => {
  const { cwd, cli } = makeRepo()
  const change = '2026-09-01-ftp-2'
  const cd = join(cwd, '.sillyspec', 'changes', change)
  mkdirSync(join(cd, 'prototypes'), { recursive: true })
  writeFileSync(join(cd, 'proposal.md'), '# 提案\n## 成功标准\n- 行为甲\n')
  writeFileSync(join(cd, 'design.md'), '# 设计\n交互流程：见原型\n')
  writeFileSync(join(cd, 'decisions.md'), '# 决策\n## D-001@v1: 取舍\n- 决策：甲\n')
  writeFileSync(join(cd, 'prototypes', 'ui-mock.html'), '<html>mock</html>\n')
  const s = cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change])
  assert.equal(s.status, 0, s.stderr)
  assert.match(s.stdout, /必读（头脑风暴产出/, '必读段')
  assert.match(s.stdout, /design\.md/, '列 design')
  assert.match(s.stdout, /decisions\.md/, '列 decisions')
  assert.match(s.stdout, /ui-mock\.html/, '列原型文件')
  assert.match(s.stdout, /原型在场（1 个 HTML）|原型/, '原型点名')
  assert.match(s.stdout, /任务面归你/, 'adopt 也有任务面归属（覆写语义）')
  rmSync(cwd, { recursive: true, force: true })
})

test('④ 全勾硬门：有提交未勾任务 → 拒收（2026-10-07-allticked-gate，openspec all_done 对齐）', () => {
  const { cwd, cli } = makeRepo()
  const change = '2026-09-01-ftp-3'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--no-review', '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X']).status, 0)
  fillSlots(cwd, change)
  // 认领面（agent 覆写过任务行）一条未勾 → 拒收（旧 advisory 放行退役——tasks.md 是完成状态机）
  const tp = join(cwd, '.sillyspec', 'changes', change, 'tasks.md')
  writeFileSync(tp, readFileSync(tp, 'utf8').replace(/^- \[ \] task-01: .*$/m, '- [ ] task-01: agent 认领的步骤'))
  writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
  execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
  execFileSync('git', ['commit', '-q', '-m', 'work（不勾选）'], { cwd, stdio: 'pipe' })
  const d = cli(['flow', 'done', '--change', change])
  assert.equal(d.status, 1, '未全勾应拒收')
  assert.match(d.stdout + d.stderr, /任务未全勾（0\/1）/, '全勾硬门文案（进度面）')
  assert.match(d.stdout + d.stderr, /task tick/, '指引含 tick 动词')
  rmSync(cwd, { recursive: true, force: true })
})
