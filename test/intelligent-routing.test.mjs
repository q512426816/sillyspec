/**
 * 智能选道（intelligent-change-routing）测试 — 2026-12-25-intelligent-change-routing FR-01~FR-05
 *
 * 覆盖：
 * 1. routing 配置三态（缺省 auto / manual / 坏值→auto）与 readFlowConfig.routingMode；
 * 2. flow start --micro（auto）写入 flow-state.routing（decided_by=auto / authorization=auto-default），
 *    且不写 user-instruction / approval / spec_approved；manual 下无 --authorized 告警不阻断；
 * 3. --authorized 保持 user-instruction 零点击路径（既有行为零回归）；
 * 4. --route-by user 无 --authorized → user-declared；
 * 5. auto micro 未 approve 时 spec_approved 为假，flow approve 后为真（审批门不变，D-008）；
 * 6. config schema 与 renderExample 含 routing 键；
 * 7. 规则文案载体（AGENTS/CLAUDE/模板/skill/命令卡/档案建议文档）同步新规则。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { readFlowConfig, readFlowState } from '../src/flow.js'
import { flatKeys, renderExample } from '../src/config-schema.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

const BASE_YAML = 'project:\n  type: generic\ncommands:\n  test: node -e "0"\nflow:\n  mode: thin\n'

function makeRepo(extraYaml = '') {
  const cwd = mkdtempSync(join(tmpdir(), 'route-t-'))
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

const INPUT = '修正文档措辞并更新说明内容\n成功标准：\n- README 措辞与现状一致'

test('routing 配置三态与 readFlowConfig.routingMode', () => {
  const dir = mkdtempSync(join(tmpdir(), 'route-cfg-'))
  try {
    const specBase = join(dir, '.sillyspec')
    mkdirSync(specBase, { recursive: true })
    const p = join(specBase, 'local.yaml')
    writeFileSync(p, 'project:\n  type: generic\n')
    assert.equal(readFlowConfig(specBase).routingMode, 'auto', '缺省 auto')
    writeFileSync(p, 'project:\n  type: generic\nrouting: auto\n')
    assert.equal(readFlowConfig(specBase).routingMode, 'auto', '显式 auto')
    writeFileSync(p, 'project:\n  type: generic\nrouting: manual\n')
    assert.equal(readFlowConfig(specBase).routingMode, 'manual', '显式 manual')
    writeFileSync(p, 'project:\n  type: generic\nrouting: bogus\n')
    assert.equal(readFlowConfig(specBase).routingMode, 'auto', '坏值 fail-soft auto')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('flow start --micro（auto）写入 routing 且 manual 无授权信号告警不阻断', () => {
  // auto 缺省
  {
    const cwd = makeRepo()
    try {
      const change = '2026-12-25-rt-auto'
      const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
        '--route-basis', '范围局部可确定、无方案取舍'])
      assert.equal(r.status, 0, `auto flow start 应成功（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
      const st = stateOf(cwd, change)
      assert.equal(st?.routing?.decided_by, 'auto', 'decided_by=auto')
      assert.equal(st?.routing?.authorization, 'auto-default', 'authorization=auto-default')
      assert.equal(st?.routing?.basis, '范围局部可确定、无方案取舍', 'basis 留痕')
      assert.ok(st?.routing?.recorded_at, 'recorded_at 在场')
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  }
  // manual 关闭
  {
    const cwd = makeRepo('routing: manual\n')
    try {
      const change = '2026-12-25-rt-manual'
      const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
        '--route-basis', '手动授权测试'])
      assert.equal(r.status, 0, `manual flow start 仍应成功不阻断（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
      assert.match(r.stdout + r.stderr, /已关闭智能选道|routing: manual/, '输出关闭提示')
      assert.match(r.stderr, /--micro 需用户显式授权/, 'manual 无授权信号告警')
      assert.ok(existsSync(join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')), '变更已建（未阻断）')
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  }
})

test('flow start --micro --route-basis 写 routing 且无 user-instruction', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-25-rt-basis'
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
      '--route-basis', '范围局部、无方案取舍'])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    const st = stateOf(cwd, change)
    assert.equal(st?.routing?.decided_by, 'auto')
    assert.equal(st?.routing?.authorization, 'auto-default')
    assert.equal(st?.routing?.basis, '范围局部、无方案取舍')
    assert.equal(st?.spec_approved, undefined, '未 approve 前无 spec_approved')
    assert.equal(st?.approval, undefined, 'auto 路径不写 approval')
    assert.ok(st?.spec_approved_channel !== 'user-confirmed' && st?.spec_approved_channel !== 'user-instruction', 'auto 不写 user-instruction 通道')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('--authorized 保持 user-instruction 零点击路径', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-25-rt-auth'
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
      '--authorized', '用户原话：走 micro'])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    const st = stateOf(cwd, change)
    assert.equal(st?.routing?.decided_by, 'user')
    assert.equal(st?.routing?.authorization, 'user-instruction')
    assert.equal(st?.spec_approved, true, '--authorized 零点击批准')
    assert.equal(st?.spec_approved_channel, 'user-confirmed')
    assert.equal(st?.approval?.channel, 'user-instruction')
    assert.match(String(st?.approval?.quote || ''), /走 micro/)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('--route-by user 无 --authorized 记 user-declared', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-25-rt-declared'
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT, '--route-by', 'user'])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    const st = stateOf(cwd, change)
    assert.equal(st?.routing?.decided_by, 'user')
    assert.equal(st?.routing?.authorization, 'user-declared')
    assert.notEqual(st?.spec_approved, true, '无 --authorized 不写 spec_approved')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('auto micro 未 approve 时 spec_approved 为假且 flow approve 后为真', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-25-rt-approve'
    const r1 = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
      '--route-basis', '满足六条件'])
    assert.equal(r1.status, 0, `flow start 失败: ${r1.stdout}\n${r1.stderr}`)
    const st1 = stateOf(cwd, change)
    assert.notEqual(st1?.spec_approved, true, 'auto micro 未 approve → spec_approved 为假')
    assert.equal(st1?.routing?.authorization, 'auto-default')

    const r2 = cli(cwd, ['flow', 'approve', '--change', change])
    assert.equal(r2.status, 0, `flow approve 失败: ${r2.stdout}\n${r2.stderr}`)
    assert.match(r2.stderr, /未带 attest 通道/, '无 flag approve 输出警示')
    const st2 = stateOf(cwd, change)
    assert.equal(st2?.spec_approved, true, 'flow approve 后 spec_approved 为真')
    assert.equal(st2?.spec_approved_channel, 'unattested', '无 flag micro approve 记 unattested（不再恒记 user-confirmed）')
    assert.equal(st2?.approval?.channel, 'confirm', 'approval.channel 保持 confirm')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('config schema 与 renderExample 含 routing 键', () => {
  const key = flatKeys().find((k) => k.path === 'routing')
  assert.ok(key, 'flatKeys 含 routing 键')
  assert.deepEqual(key.values, ['auto', 'manual'], 'routing 枚举值 auto|manual')
  const ex = renderExample()
  assert.match(ex, /^#\s*routing:\s*auto/m, 'renderExample 模板含 routing 示例行')
  assert.ok(key.secret !== true, 'routing 非凭据键')
})

test('规则文案载体同步含新规则', () => {
  const files = [
    'AGENTS.md', 'CLAUDE.md', 'templates/agents-instruction.md',
    '.claude/skills/sillyspec-flow/SKILL.md', 'assets/command-cards/flow.md',
    'docs/sillyspec/agent-profile-intelligent-routing.md',
  ]
  for (const f of files) {
    const p = join(ROOT, f)
    assert.ok(existsSync(p), `${f} 存在`)
    const text = readFileSync(p, 'utf8')
    if (f === 'AGENTS.md' || f === 'templates/agents-instruction.md') {
      assert.match(text, /智能选道/, `${f} 含智能选道规则`)
      assert.match(text, /--route-basis/, `${f} 含 --route-basis 留痕要求`)
      continue
    }
    assert.match(text, /routing/, `${f} 提及 routing 开关`)
    assert.match(text, /智能选道|自动选|可自动/, `${f} 含智能选道/自动选规则`)
  }
  const flowSkill = readFileSync(join(ROOT, '.claude/skills/sillyspec-flow/SKILL.md'), 'utf8')
  assert.ok(!flowSkill.includes('禁止 agent 自行启用') && !flowSkill.includes('仅用户原话触发'), 'flow SKILL 不再写旧规则「仅用户原话触发/禁止 agent 自行启用」')
  const agents = readFileSync(join(ROOT, 'AGENTS.md'), 'utf8')
  assert.ok(agents.includes('--route-basis'), 'AGENTS 记录 --route-basis 留痕要求')
})

test('--authorized 与 --route-basis 互斥 exit 2', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-25-rt-mutex1'
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
      '--authorized', '走 micro', '--route-basis', '范围局部'])
    assert.equal(r.status, 2, `互斥应 exit 2（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
    assert.match(r.stderr, /互斥/, '提示互斥')
    assert.match(r.stderr, /--route-basis/, '提示自动选道路径')
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', change)), false, '不创建 change 目录')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('--authorized 与 --route-by auto 互斥 exit 2', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-25-rt-mutex2'
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
      '--authorized', '走 micro', '--route-by', 'auto'])
    assert.equal(r.status, 2, `互斥应 exit 2（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
    assert.match(r.stderr, /互斥/, '提示互斥')
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', change)), false, '不创建 change 目录')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('--authorized 引文不含 micro 信号时告警不阻断', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-25-rt-warn'
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
      '--authorized', '帮我编写一个 readme.md'])
    assert.equal(r.status, 0, `告警不阻断（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
    assert.match(r.stderr, /未含 micro 授权信号/, '输出信号告警')
    const st = stateOf(cwd, change)
    assert.equal(st?.routing?.authorization, 'user-instruction', '仍按 user-instruction 记录')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('档案建议文档含第三节双路径替换文案', () => {
  const doc = readFileSync(join(ROOT, 'docs/sillyspec/agent-profile-intelligent-routing.md'), 'utf8')
  assert.match(doc, /三、micro 极简变更/, '含第三节替换段')
  assert.match(doc, /--authorized 与 --route-basis 互斥/, '含互斥说明')
  assert.match(doc, /flow approve/, '含自动选道须 flow approve 单击确认')
  assert.match(doc, /用户显式授权/, '含用户显式授权路径')
  assert.match(doc, /智能选道自动选择/, '含自动选道路径')
  assert.ok(doc.includes('2026-12-25-add-project-readme'), '含语义化命名示例')
  assert.ok(doc.includes('英文语义短语'), '含统一语义化命名规则')
  assert.ok(!doc.includes('--auto-name'), '不推荐 --auto-name')
})

test('档案建议文档含走偏红旗修正文案', () => {
  const doc = readFileSync(join(ROOT, 'docs/sillyspec/agent-profile-intelligent-routing.md'), 'utf8')
  assert.match(doc, /走偏红旗/, '含走偏红旗替换段')
  assert.match(doc, /未经用户确认就自行跑 flow approve/, '明确 auto micro 自批为红旗')
  assert.match(doc, /用户显式 --authorized 零点击路径再跑 flow approve/, '显式 --authorized 路径不跑 flow approve')
})
