/**
 * flow-checkpoints.test.mjs — 三断点纪律 + flow status（2026-09-25-flow-checkpoints）
 *
 * 验收面：
 *   ① flow start 简报含三断点纪律文案；
 *   ② flow status 三态：不存在/进行中（阶段+槽位）/已归档。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'fc-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 60_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  return { cwd, cli }
}

test('① 简报含三断点纪律', () => {
  const { cwd, cli } = makeRepo()
  const s = cli(['flow', 'start', '--doc-protocol', 'v2', '--change', '2026-09-01-fc-1', '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X'])
  assert.equal(s.status, 0)
  assert.match(s.stdout, /三断点纪律/, '三断点标题')
  assert.match(s.stdout, /spec 断点/, '① spec 断点')
  assert.match(s.stdout, /执行断点/, '② 执行断点')
  assert.match(s.stdout, /归档断点/, '③ 归档断点')
  assert.match(s.stdout, /flow status/, 'status 命令指引')
  // 2026-11-08-flow-askuser-confirm：三断点均要求 AskUserQuestion 征询，不用纯文字等回复
  assert.match(s.stdout, /AskUserQuestion/, '断点纪律要求工具问询')
  assert.match(s.stdout, /不要用纯文字提问等回复/, '纯文字提问被禁止')
  // 2026-12-24-closeout-single-ask：断点②与验收门预告合并为同一次 AskUserQuestion
  // 2026-12-25-agent-efficiency-review-fix FR-04 相位化：断点②展开与验收门预告移至执行相块（首次 flow done 入口渲染），首进横幅只给指针
  const d = cli(['flow', 'done', '--change', '2026-09-01-fc-1'])
  assert.match(d.stdout, /与断点②收口确认合并为同一次 AskUserQuestion/, '验收门预告合并口径（执行相块）')
  assert.match(d.stdout, /不连续问两次/, '不连续问两次语义（执行相块）')
  assert.match(d.stdout, /合并为同一次 AskUserQuestion（先 flow status/, '断点②合并口径（执行相块）')
  assert.match(d.stdout, /self\/agent\/skip\/继续修/, '选项覆盖 self/agent/skip/继续修（执行相块）')
  assert.match(s.stdout, /执行相规则/, '首进横幅给执行相规则指针')
  rmSync(cwd, { recursive: true, force: true })
})

test('② flow status 三态：不存在/进行中/已归档', () => {
  const { cwd, cli } = makeRepo()
  // 不存在（2026-10-05-flow-tail-polish 起 exit 1：查询目标缺失=运行错，exit 0 无法与「存在但无进度」区分）
  const none = cli(['flow', 'status', '--change', '2026-09-01-fc-none'])
  assert.equal(none.status, 1)
  assert.match(none.stdout, /不存在/)
  // 进行中
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', '2026-09-01-fc-2', '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X']).status, 0)
  const active = cli(['flow', 'status', '--change', '2026-09-01-fc-2'])
  assert.equal(active.status, 0)
  assert.match(active.stdout, /📋/, '标题')
  assert.match(active.stdout, /spec.*填 FR/, '阶段=spec')
  assert.match(active.stdout, /design.*未填/, 'design 未填')
  rmSync(cwd, { recursive: true, force: true })
})
