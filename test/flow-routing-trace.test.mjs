/**
 * routing 全流程留痕（2026-12-29-minimum-sufficient-routing task-01 FR-02 / FR-07）
 *
 * 覆盖：
 * 1. 弱提示七态矩阵（micro 带 basis / micro 无 basis / thin·thick 自动无 basis /
 *    thin 带 basis 或 decided_by user / manual / 配置坏值 / 配置读取失败）；
 * 2. plain flow start（零 routing flag）落盘 routing 块（decided_by auto / selected thin /
 *    authorization auto-default / basis null / recorded_at 在场）且 exit 0；
 * 3. --route-basis 全流程留痕 + --route-by user 声明通道（decided_by user / user-declared +
 *    stderr 回显声明通道行）；
 * 4. 非 micro --authorized：user/user-instruction 留痕且不做 micro 词表告警；
 * 5. --authorized 与 --route-basis/--route-by auto 互斥 exit 2 回归；
 * 6. 首写者胜：resume 重入不覆盖既有 routing 块；
 * 7. --thick 立项 selected=thick。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { readFlowState } from '../src/flow.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

const BASE_YAML = 'project:\n  type: generic\ncommands:\n  test: node -e "0"\nflow:\n  mode: thin\n'
const INPUT = '修正文档措辞并更新说明内容\n成功标准：\n- README 措辞与现状一致'
const RESIDENT = '🧭 智能选道：默认开启（local.yaml routing: auto）'
const HINT_TAIL = '——未记录选道依据：满足 micro 准入的话本变更宜优先 --micro；下一变更可带 --route-basis（本次已写 routing 块，首写者胜不可补写）'

function makeRepo(extraYaml = '') {
  const cwd = mkdtempSync(join(tmpdir(), 'flow-routing-'))
  const run = (args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim()
  run(['init', '-q'])
  run(['config', 'user.email', 't@t'])
  run(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), BASE_YAML + extraYaml)
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  run(['add', '.'])
  run(['commit', '-q', '-m', 'base'])
  return cwd
}

function cli(cwd, args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0' },
  })
}

function stateOf(cwd, change) {
  return readFlowState(join(cwd, '.sillyspec', 'changes', change))
}

test('七态矩阵：micro 带 basis 常驻行照旧且无追加弱提示', () => {
  const cwd = makeRepo()
  try {
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', '2026-12-29-rt-s1', '--input', INPUT,
      '--route-basis', '范围局部可确定、无方案取舍'])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    assert.ok(r.stdout.includes(RESIDENT), '常驻行在场')
    assert.ok(!r.stdout.includes(HINT_TAIL), '带 basis 不追加弱提示')
    assert.ok(!r.stderr.includes('未带 --route-basis'), '带 basis 无缺失警告')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('七态矩阵：micro 无 basis 既有警告照旧且不加弱提示', () => {
  const cwd = makeRepo()
  try {
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', '2026-12-29-rt-s2', '--input', INPUT])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    assert.ok(r.stdout.includes(RESIDENT), '常驻行在场')
    assert.ok(!r.stdout.includes(HINT_TAIL), 'micro 不加 thin 弱提示')
    assert.match(r.stderr, /自动选择 --micro 未带 --route-basis/, '既有警告照旧')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('七态矩阵：thin 自动选无 basis 常驻行原文保留 + 追加一句且恰一行', () => {
  const cwd = makeRepo()
  try {
    const r = cli(cwd, ['flow', 'start', '--change', '2026-12-29-rt-s3', '--input', INPUT])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    const lines = r.stdout.split(/\r?\n/).filter((l) => l.includes('智能选道：默认开启'))
    assert.equal(lines.length, 1, `恰一行常驻提示（实际 ${lines.length}）: ${r.stdout}`)
    assert.ok(lines[0].includes(RESIDENT), '常驻行原文逐字保留')
    assert.ok(lines[0].includes(HINT_TAIL), '追加弱提示一句（同 stdout 同通道合并）')
    assert.ok(lines[0].includes('用户显式指定流程优先；关闭写 routing: manual'), '既有信息不删')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('七态矩阵：thin/thick 带 basis 或 decided_by user 常驻行照旧', () => {
  const cwd = makeRepo()
  try {
    const r1 = cli(cwd, ['flow', 'start', '--change', '2026-12-29-rt-s4a', '--input', INPUT,
      '--route-basis', '方式确定、范围局部'])
    assert.equal(r1.status, 0, `thin+basis 失败: ${r1.stdout}\n${r1.stderr}`)
    assert.ok(r1.stdout.includes(RESIDENT), '常驻行在场')
    assert.ok(!r1.stdout.includes(HINT_TAIL), '带 basis 无弱提示')

    const r2 = cli(cwd, ['flow', 'start', '--change', '2026-12-29-rt-s4b', '--input', INPUT,
      '--route-by', 'user'])
    assert.equal(r2.status, 0, `thin+route-by 失败: ${r2.stdout}\n${r2.stderr}`)
    assert.ok(r2.stdout.includes(RESIDENT), '常驻行在场')
    assert.ok(!r2.stdout.includes(HINT_TAIL), 'decided_by user 无弱提示')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('七态矩阵：manual 保持既有文案且不含 --micro 选道建议句', () => {
  const cwd = makeRepo('routing: manual\n')
  try {
    const r = cli(cwd, ['flow', 'start', '--change', '2026-12-29-rt-s5', '--input', INPUT])
    assert.equal(r.status, 0, `manual flow start 失败: ${r.stdout}\n${r.stderr}`)
    assert.match(r.stdout, /智能选道：已关闭/, '既有 manual 文案')
    assert.ok(!r.stdout.includes(HINT_TAIL), 'manual 不输出弱提示')
    assert.ok(!/宜优先 --micro/.test(r.stdout), 'manual 不含 --micro 选道建议句')
    assert.ok(!r.stdout.includes('下一变更可带 --route-basis'), 'manual 不含 --route-basis 出路句')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('七态矩阵：配置坏值 fail-soft 按 auto（同 auto 行）', () => {
  const cwd = makeRepo('routing: bogus\n')
  try {
    const r = cli(cwd, ['flow', 'start', '--change', '2026-12-29-rt-s6', '--input', INPUT])
    assert.equal(r.status, 0, `坏值配置失败: ${r.stdout}\n${r.stderr}`)
    assert.ok(r.stdout.includes(RESIDENT) && r.stdout.includes(HINT_TAIL), '坏值按 auto 输出弱提示')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('七态矩阵：配置读取失败 fail-soft 按 auto（local.yaml 不可读）', () => {
  const cwd = makeRepo()
  try {
    rmSync(join(cwd, '.sillyspec', 'local.yaml'))
    mkdirSync(join(cwd, '.sillyspec', 'local.yaml'))
    const r = cli(cwd, ['flow', 'start', '--change', '2026-12-29-rt-s7', '--input', INPUT])
    assert.equal(r.status, 0, `读取失败配置应 fail-soft 不阻断: ${r.stdout}\n${r.stderr}`)
    assert.ok(r.stdout.includes(RESIDENT) && r.stdout.includes(HINT_TAIL), '读取失败按 auto 输出弱提示')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('plain flow start 落盘 routing 块（auto/thin/auto-default/null）', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-rt-plain'
    const r = cli(cwd, ['flow', 'start', '--change', change, '--input', INPUT])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    const rt = stateOf(cwd, change)?.routing
    assert.ok(rt, 'routing 块在场')
    assert.equal(rt.decided_by, 'auto', 'decided_by=auto')
    assert.equal(rt.selected, 'thin', 'selected=thin')
    assert.equal(rt.authorization, 'auto-default', 'authorization=auto-default')
    assert.equal(rt.basis, null, 'basis 为空')
    assert.ok(typeof rt.recorded_at === 'string' && rt.recorded_at.length > 0, 'recorded_at 在场')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('--route-basis 全流程留痕：thin 带 basis 记 basis 与 selected', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-rt-basis'
    const r = cli(cwd, ['flow', 'start', '--change', change, '--input', INPUT,
      '--route-basis', '需求已含决策、范围局部'])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    const rt = stateOf(cwd, change)?.routing
    assert.equal(rt.decided_by, 'auto')
    assert.equal(rt.selected, 'thin')
    assert.equal(rt.authorization, 'auto-default')
    assert.equal(rt.basis, '需求已含决策、范围局部')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('--route-by user 声明通道：thin 记 user/user-declared 且 stderr 回显声明通道行', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-rt-byuser'
    const r = cli(cwd, ['flow', 'start', '--change', change, '--input', INPUT, '--route-by', 'user'])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    const rt = stateOf(cwd, change)?.routing
    assert.equal(rt.decided_by, 'user')
    assert.equal(rt.authorization, 'user-declared')
    assert.equal(rt.selected, 'thin')
    assert.match(r.stderr, /声明通道：确认用户原话含流程指定/, 'stderr 回显声明通道')
    assert.ok(!r.stdout.includes(HINT_TAIL), 'decided_by user 无弱提示')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('非 micro --authorized：user/user-instruction 留痕且不做 micro 词表告警', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-rt-thin-auth'
    const r = cli(cwd, ['flow', 'start', '--change', change, '--input', INPUT,
      '--authorized', '用户说这次走轻量变更'])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    const rt = stateOf(cwd, change)?.routing
    assert.equal(rt.decided_by, 'user')
    assert.equal(rt.authorization, 'user-instruction')
    assert.equal(rt.selected, 'thin')
    assert.ok(!r.stderr.includes('未含 micro 授权信号'), '非 micro 的 --authorized 不做 micro 词表告警')
    assert.ok(!r.stdout.includes(HINT_TAIL), 'decided_by user 无弱提示')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('--authorized 与 --route-basis / --route-by auto 互斥 exit 2 回归', () => {
  const cwd = makeRepo()
  try {
    const c1 = '2026-12-29-rt-mutex1'
    const r1 = cli(cwd, ['flow', 'start', '--change', c1, '--input', INPUT,
      '--authorized', '走轻量', '--route-basis', '范围局部'])
    assert.equal(r1.status, 2, `互斥应 exit 2（实际 ${r1.status}）: ${r1.stdout}\n${r1.stderr}`)
    assert.match(r1.stderr, /互斥/)
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', c1)), false, '不创建 change 目录')

    const c2 = '2026-12-29-rt-mutex2'
    const r2 = cli(cwd, ['flow', 'start', '--change', c2, '--input', INPUT,
      '--authorized', '走轻量', '--route-by', 'auto'])
    assert.equal(r2.status, 2, `互斥应 exit 2（实际 ${r2.status}）: ${r2.stdout}\n${r2.stderr}`)
    assert.match(r2.stderr, /互斥/)
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', c2)), false, '不创建 change 目录')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('首写者胜：resume 重入不覆盖既有 routing 块', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-rt-first'
    const r1 = cli(cwd, ['flow', 'start', '--change', change, '--input', INPUT])
    assert.equal(r1.status, 0, `首次 start 失败: ${r1.stdout}\n${r1.stderr}`)
    const first = stateOf(cwd, change)?.routing
    assert.ok(first && first.decided_by === 'auto' && first.selected === 'thin')

    const r2 = cli(cwd, ['flow', 'start', '--change', change, '--route-basis', '事后补带依据'])
    assert.equal(r2.status, 0, `resume 失败: ${r2.stdout}\n${r2.stderr}`)
    const after = stateOf(cwd, change)?.routing
    assert.deepEqual(after, first, 'resume 不补写/不覆盖 routing 块')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('--thick 立项 selected=thick 且弱提示照常（无 basis）', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-rt-thick'
    const r = cli(cwd, ['flow', 'start', '--thick', '--change', change, '--input', INPUT])
    assert.equal(r.status, 0, `--thick flow start 失败: ${r.stdout}\n${r.stderr}`)
    const rt = stateOf(cwd, change)?.routing
    assert.equal(rt.selected, 'thick')
    assert.equal(rt.decided_by, 'auto')
    assert.ok(r.stdout.includes(HINT_TAIL), 'thick 自动选无 basis 同样追加弱提示')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
