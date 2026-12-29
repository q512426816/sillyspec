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
import { generateApprovalKeyPair, signApprovalToken } from '../src/approval-token.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

const APPROVAL_KEYS = generateApprovalKeyPair()
const BASE_YAML = `project:\n  type: generic\ncommands:\n  test: node -e "0"\nflow:\n  mode: thin\napproval_public_key: "${APPROVAL_KEYS.publicKey}"\n`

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

test('auto micro 未 approve 时 spec_approved 为假；裸自批拒绝、平台 token 后为真', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-25-rt-approve'
    const r1 = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
      '--route-basis', '满足六条件'])
    assert.equal(r1.status, 0, `flow start 失败: ${r1.stdout}\n${r1.stderr}`)
    const st1 = stateOf(cwd, change)
    assert.notEqual(st1?.spec_approved, true, 'auto micro 未 approve → spec_approved 为假')
    assert.equal(st1?.routing?.authorization, 'auto-default')

    const bare = cli(cwd, ['flow', 'approve', '--change', change])
    assert.equal(bare.status, 2, 'auto micro 裸自批应拒绝')
    assert.match(bare.stderr, /禁止 agent 自批/)
    const token = signApprovalToken({ change, specDigest: st1?.spec_baseline?.anchor_sha256, privateKey: APPROVAL_KEYS.privateKey })
    const r2 = cli(cwd, ['flow', 'approve', '--change', change, '--approval-token', token])
    assert.equal(r2.status, 0, `flow approve 失败: ${r2.stdout}\n${r2.stderr}`)
    const st2 = stateOf(cwd, change)
    assert.equal(st2?.spec_approved, true, 'flow approve 后 spec_approved 为真')
    assert.equal(st2?.spec_approved_channel, 'platform-token', '平台 token 记 platform-token')
    assert.equal(st2?.approval?.channel, 'platform-token', 'approval.channel 记 platform-token')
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
    'AGENTS.md', 'templates/agents-instruction.md',
    '.claude/skills/sillyspec-flow/SKILL.md', 'assets/command-cards/flow.md',
    'docs/sillyspec/agent-profile-intelligent-routing.md',
  ]
  for (const f of files) {
    const p = join(ROOT, f)
    assert.ok(existsSync(p), `${f} 存在`)
    const text = readFileSync(p, 'utf8')
    assert.match(text, /routing/, `${f} 提及 routing 开关`)
    assert.match(text, /智能选道|自动选|可自动/, `${f} 含智能选道/自动选规则`)
  }
  // CLAUDE.md 单源指针（2026-12-29-minimum-sufficient-routing：迁移为 @AGENTS.md 指针，规则内容单源在 AGENTS.md）
  for (const f of ['CLAUDE.md', '.claude/CLAUDE.md']) {
    assert.match(readFileSync(join(ROOT, f), 'utf8'), /^@AGENTS\.md$/m, `${f} 为 AGENTS.md 单源指针`)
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

test('文案阶梯重排：四载体 micro 描述前置且「默认快道」消失；判断维度/禁止理由/逻辑判断句在场', () => {
  const carriers = [
    'templates/agents-instruction.md',
    'docs/sillyspec/agent-profile-intelligent-routing.md',
    '.claude/skills/sillyspec-flow/SKILL.md',
    'assets/command-cards/flow.md',
  ]
  for (const f of carriers) {
    const text = readFileSync(join(ROOT, f), 'utf8')
    assert.ok(!text.includes('默认快道'), `${f} 不再出现「默认快道」`)
    assert.ok(text.includes('最小充分'), `${f} 含最小充分流程原则`)
    const microIdx = text.indexOf('micro')
    const thinIdx = text.indexOf('轻量变更')
    assert.ok(microIdx >= 0 && thinIdx >= 0 && microIdx < thinIdx, `${f} micro 描述前置（micro@${microIdx} < 轻量变更@${thinIdx}）`)
    for (const kw of ['文件数', '上下文压力', '不得单独']) assert.ok(text.includes(kw), `${f} 含禁止单独理由「${kw}」`)
  }
  const tpl = readFileSync(join(ROOT, 'templates/agents-instruction.md'), 'utf8')
  assert.ok(tpl.includes('必须优先'), '模板含「必须优先」')
  assert.ok(tpl.includes('不得逐级创建变更试错'), '模板含一次逻辑判断/不试错句')
  for (const kw of ['需求确定性与成功标准', '范围可确定性', '未决技术方案取舍', '重要行为或契约变化', '风险可控', '验证方式成本合理', '任务依赖编排', '独立交付单元']) {
    assert.ok(tpl.includes(kw), `模板判断维度「${kw}」`)
  }
})

test('分档理由协议句（D-007@v1）+ frontmatter gate 提示 + quick 退役标注 + --upgrade-thick 入口一致', () => {
  for (const f of ['templates/agents-instruction.md', '.claude/skills/sillyspec-flow/SKILL.md', 'assets/command-cards/flow.md', 'docs/sillyspec/agent-profile-intelligent-routing.md']) {
    const text = readFileSync(join(ROOT, f), 'utf8')
    assert.ok(text.includes('--route-basis'), `${f} 含 thin 档 --route-basis 理由句`)
    assert.ok(/frontmatter/i.test(text) && text.includes('basis'), `${f} 含 full/master 档 frontmatter basis 载体句`)
  }
  for (const f of ['templates/agents-instruction.md', '.claude/skills/sillyspec-flow/SKILL.md', 'assets/command-cards/flow.md']) {
    assert.ok(readFileSync(join(ROOT, f), 'utf8').includes('run <stage> --change <名> --upgrade-thick'), `${f} 含 --upgrade-thick 实际入口（run <stage>）`)
  }
  const promptSrc = readFileSync(join(ROOT, 'src', 'run', 'prompt.js'), 'utf8')
  assert.ok(promptSrc.includes('decisions.md 建议 frontmatter 补 routing 块'), 'prompt.js 四件套 validator 含 decisions.md routing 块存在性提示')
  const scaffoldSrc = readFileSync(join(ROOT, 'src', 'change-scaffold.js'), 'utf8')
  assert.ok(scaffoldSrc.includes('selected: master'), 'change-scaffold MASTER.md 模板含 routing.selected=master')
  const quick = readFileSync(join(ROOT, '.claude/skills/sillyspec-quick/SKILL.md'), 'utf8')
  assert.ok(quick.includes('已退役'), 'quick skill 带退役标注')
})
