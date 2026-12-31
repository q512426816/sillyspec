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
        '--route-basis', '范围局部可确定、无方案取舍；契约评估：无契约变化（局部修正不改变接口与外部行为）'])
      assert.equal(r.status, 0, `auto flow start 应成功（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
      const st = stateOf(cwd, change)
      assert.equal(st?.routing?.decided_by, 'auto', 'decided_by=auto')
      assert.equal(st?.routing?.authorization, 'auto-default', 'authorization=auto-default')
      assert.equal(st?.routing?.basis, '范围局部可确定、无方案取舍；契约评估：无契约变化（局部修正不改变接口与外部行为）', 'basis 留痕')
      assert.ok(st?.routing?.recorded_at, 'recorded_at 在场')
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  }
  // manual 关闭（2026-12-30 D-023@v1 fail-closed：无 --authorized 的新立项 exit 2 零写入——cov8 实证警告不阻断不可靠）
  {
    const cwd = makeRepo('routing: manual\n')
    try {
      const change = '2026-12-25-rt-manual'
      const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
        '--route-basis', '手动授权测试；契约评估：无契约变化（局部修正不改变接口与外部行为）'])
      assert.equal(r.status, 2, `manual 无授权的 --micro 新立项应 exit 2（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
      assert.match(r.stdout + r.stderr, /已关闭智能选道|routing: manual/, '输出关闭提示')
      assert.match(r.stdout + r.stderr, /拒绝立项|--authorized/, 'fail-closed 指引（--authorized 或改走轻量）')
      assert.ok(!existsSync(join(cwd, '.sillyspec', 'changes', change)), '零写入（不得创建变更目录）')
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
      '--route-basis', '范围局部、无方案取舍；契约评估：无契约变化（局部修正不改变接口与外部行为）'])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    const st = stateOf(cwd, change)
    assert.equal(st?.routing?.decided_by, 'auto')
    assert.equal(st?.routing?.authorization, 'auto-default')
    assert.equal(st?.routing?.basis, '范围局部、无方案取舍；契约评估：无契约变化（局部修正不改变接口与外部行为）')
    assert.equal(st?.spec_approved, undefined, '未 approve 前无 spec_approved')
    assert.equal(st?.approval, undefined, 'auto 路径不写 approval')
    assert.ok(st?.spec_approved_channel !== 'user-confirmed' && st?.spec_approved_channel !== 'user-instruction', 'auto 不写 user-instruction 通道')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('--authorized 记录 routing user-instruction，不写 Micro 批准字段（D-017@v1）', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-25-rt-auth'
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
      '--authorized', '用户原话：走 micro'])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    const st = stateOf(cwd, change)
    assert.equal(st?.routing?.decided_by, 'user')
    assert.equal(st?.routing?.authorization, 'user-instruction')
    assert.notEqual(st?.spec_approved, true, 'Micro 免审批不写 spec_approved')
    assert.equal(st?.approval, undefined, 'Micro 不写 approval')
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

test('auto micro 免规格审批：不写 spec_approved；flow approve 无写盘 exit 0', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-25-rt-approve'
    const r1 = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
      '--route-basis', '满足六条件；契约评估：无契约变化（局部修正不改变接口与外部行为）'])
    assert.equal(r1.status, 0, `flow start 失败: ${r1.stdout}\n${r1.stderr}`)
    const st1 = stateOf(cwd, change)
    assert.notEqual(st1?.spec_approved, true, 'Micro 免审批不写 spec_approved')
    assert.equal(st1?.routing?.authorization, 'auto-default')
    const r2 = cli(cwd, ['flow', 'approve', '--change', change, '--user-confirmed'])
    assert.equal(r2.status, 0, `${r2.stdout}\n${r2.stderr}`)
    assert.match(r2.stdout, /无需规格审批/)
    assert.equal(stateOf(cwd, change)?.spec_approved, undefined)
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

test('D-025 显式流程指定缺归因通道 → exit 2 零写入（rt-cov2-thin 复发修正）', () => {
  // ① 用户原话指定标准轻量、agent 未带 --route-by user → 拒绝立项（防 auto-default 归因失真）
  const cwd1 = makeRepo()
  try {
    const ch1 = '2026-12-30-rt-decl-thin'
    const r1 = cli(cwd1, ['flow', 'start', '--change', ch1, '--input', '按标准轻量变更流程把 badge 边框改色\n\n成功标准：\n- 类名含 border-primary'])
    assert.equal(r1.status, 2, `显式指定 thin 缺归因应 exit 2（实际 ${r1.status}）: ${r1.stdout}
${r1.stderr}`)
    assert.match(r1.stderr, /结构化归因通道|--route-by user/, '拒绝理由指向归因通道')
    assert.ok(!existsSync(join(cwd1, '.sillyspec', 'changes', ch1)), '零写入')
  } finally { rmSync(cwd1, { recursive: true, force: true }) }
  // ② 带 --route-by user + --route-basis（用户原话摘要）→ 立项 + user-declared 归因
  const cwd2 = makeRepo()
  try {
    const ch2 = '2026-12-30-rt-decl-thin2'
    const r2 = cli(cwd2, ['flow', 'start', '--change', ch2, '--route-by', 'user', '--route-basis', '用户原话：按标准轻量变更流程', '--input', '按标准轻量变更流程把 badge 边框改色\n\n成功标准：\n- 类名含 border-primary'])
    assert.equal(r2.status, 0, `带归因通道应立项成功（实际 ${r2.status}）: ${r2.stdout}
${r2.stderr}`)
    const st = readFlowState(join(cwd2, '.sillyspec', 'changes', ch2))
    assert.equal(st?.routing?.decided_by, 'user')
    assert.equal(st?.routing?.authorization, 'user-declared')
    assert.equal(st?.routing?.selected, 'thin')
    assert.ok(st?.routing?.basis)
  } finally { rmSync(cwd2, { recursive: true, force: true }) }
  // ③ 普通 input（无显式信号）不受影响：正常 auto 立项
  const cwd3 = makeRepo()
  try {
    const ch3 = '2026-12-30-rt-decl-none'
    const r3 = cli(cwd3, ['flow', 'start', '--change', ch3, '--route-basis', '范围局部', '--input', '把 badge 边框色改掉\n\n成功标准：\n- 类名更新'])
    assert.equal(r3.status, 0, `无显式信号正常立项（实际 ${r3.status}）: ${r3.stdout}
${r3.stderr}`)
  } finally { rmSync(cwd3, { recursive: true, force: true }) }
  // ④ micro + --authorized（含信号）不受影响：micro 显式通道优先
  const cwd4 = makeRepo()
  try {
    const ch4 = '2026-12-30-rt-decl-micro'
    const r4 = cli(cwd4, ['flow', 'start', '--micro', '--change', ch4, '--authorized', '不要用 micro 极简变更，直接改', '--input', '改 badge 边框色\n\n成功标准：\n- 类名更新'])
    assert.equal(r4.status, 0, `micro --authorized 不受判定影响（实际 ${r4.status}）: ${r4.stdout} ${r4.stderr}`)
  } finally { rmSync(cwd4, { recursive: true, force: true }) }
})

test('D-025@v2 契约维度自判：basis 含糊/自认契约变化拒绝 micro（cov9 形态回归）', () => {
  // ① cov9 形态：basis 只答「数值明确、无取舍」缺契约维度 → exit 2 零写入
  const cwd1 = makeRepo()
  try {
    const ch1 = '2026-12-30-rt-contract-miss'
    const r1 = cli(cwd1, ['flow', 'start', '--micro', '--change', ch1, '--input', INPUT,
      '--route-basis', '数值全部来自原话、无方案取舍'])
    assert.equal(r1.status, 2, `缺契约作答应 exit 2（实际 ${r1.status}）: ${r1.stderr}`)
    assert.match(r1.stderr, /契约维度|外部可观察行为/, '拒绝理由指出两个维度')
    assert.ok(!existsSync(join(cwd1, '.sillyspec', 'changes', ch1)), '零写入')
  } finally { rmSync(cwd1, { recursive: true, force: true }) }
  // ② basis 自认契约变化仍选 micro → 自相矛盾拒绝、建议改 thin
  const cwd2 = makeRepo()
  try {
    const ch2 = '2026-12-30-rt-contract-self'
    const r2 = cli(cwd2, ['flow', 'start', '--micro', '--change', ch2, '--input', INPUT,
      '--route-basis', '局部改动；契约评估：有契约变化（分页默认值与上限变化）'])
    assert.equal(r2.status, 2, `自认契约变化应拒绝（实际 ${r2.status}）: ${r2.stderr}`)
    assert.match(r2.stderr, /改走普通轻量|不带 --micro/, '指向 thin 出路')
    assert.ok(!existsSync(join(cwd2, '.sillyspec', 'changes', ch2)), '零写入')
  } finally { rmSync(cwd2, { recursive: true, force: true }) }
  // ③ basis 含「无契约变化」作答 → 立项成功（cov9 场景补答后正确形态）
  const cwd3 = makeRepo()
  try {
    const ch3 = '2026-12-30-rt-contract-ok'
    const r3 = cli(cwd3, ['flow', 'start', '--micro', '--change', ch3, '--input', INPUT,
      '--route-basis', '数值明确、无取舍；契约评估：无契约变化（仅局部展示默认值，不改接口与外部行为）'])
    assert.equal(r3.status, 0, `含契约作答应立项（实际 ${r3.status}）: ${r3.stderr}`)
    const st = stateOf(cwd3, ch3)
    assert.equal(st?.routing?.selected, 'micro')
    assert.ok(st?.routing?.basis.includes('契约评估'))
  } finally { rmSync(cwd3, { recursive: true, force: true }) }
  // ④ --authorized 通道不经契约校验（用户原话授权路径独立）
  const cwd4 = makeRepo()
  try {
    const ch4 = '2026-12-30-rt-contract-auth'
    const r4 = cli(cwd4, ['flow', 'start', '--micro', '--change', ch4, '--input', INPUT,
      '--authorized', '用户原话：走 micro 极简变更'])
    assert.equal(r4.status, 0, `--authorized 不受校验（实际 ${r4.status}）: ${r4.stderr}`)
  } finally { rmSync(cwd4, { recursive: true, force: true }) }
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
    if (f === 'AGENTS.md' || f === 'templates/agents-instruction.md') {
      assert.match(text, /智能选道/, `${f} 含智能选道规则`)
      assert.match(text, /--route-basis/, `${f} 含 --route-basis 留痕要求`)
      continue
    }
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

test('--authorized 引文不含 micro 信号时 exit 2 且零写入（禁止任务原话冒充流程授权）', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-25-rt-warn'
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT,
      '--authorized', '帮我编写一个 readme.md'])
    assert.equal(r.status, 2, `应硬拦（实际 ${r.status}）: ${r.stdout}\n${r.stderr}`)
    assert.match(r.stderr, /未含 micro 授权信号/, '输出信号拒收')
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', change)), false, '不创建 change 目录')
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
  assert.match(doc, /Micro 无需 flow approve\/--authorized/, 'Micro 免审批免 flow approve 口径')
  assert.match(doc, /禁止伪造 spec_approved\/approval\/user-confirmed\/platform-token/, '禁止伪造批准记录红旗')
  assert.match(doc, /禁止为绕过升档删除变更\/同名重建\/改数据库/, '禁止删库重建绕升档红旗')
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
