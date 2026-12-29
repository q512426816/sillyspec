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
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { readFlowState, writeFlowState } from '../src/flow.js'
import { ProgressManager } from '../src/progress.js'
import { generateApprovalKeyPair, signApprovalToken } from '../src/approval-token.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

const APPROVAL_KEYS = generateApprovalKeyPair()
const BASE_YAML = `project:\n  type: generic\ncommands:\n  test: node -e "0"\nflow:\n  mode: thin\napproval_public_key: "${APPROVAL_KEYS.publicKey}"\n`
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

function tokenFor(cwd, change) {
  return signApprovalToken({ change, specDigest: stateOf(cwd, change)?.spec_baseline?.anchor_sha256, privateKey: APPROVAL_KEYS.privateKey })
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
  }
})

test('七态矩阵：配置坏值 fail-soft 按 auto（同 auto 行）', () => {
  const cwd = makeRepo('routing: bogus\n')
  try {
    const r = cli(cwd, ['flow', 'start', '--change', '2026-12-29-rt-s6', '--input', INPUT])
    assert.equal(r.status, 0, `坏值配置失败: ${r.stdout}\n${r.stderr}`)
    assert.ok(r.stdout.includes(RESIDENT) && r.stdout.includes(HINT_TAIL), '坏值按 auto 输出弱提示')
  } finally {
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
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
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
  }
})


// ── 2026-12-29-minimum-sufficient-routing task-04：brainstorm 收编 --micro 七面契约 ─────────────

function seedBrainstorm(cwd, change, over = {}) {
  const dir = join(cwd, '.sillyspec', 'changes', change)
  mkdirSync(dir, { recursive: true })
  const files = {
    'proposal.md': over.proposal ?? `---
author: agent
created_at: "2026-12-29 01:00:00"
generated_by: sillyspec-brainstorm
change: ${change}
routing:
  decided_by: auto
  selected: full
  basis: "跨模块取舍需要设计期人机对抗"
  authorization: auto-default
  recorded_at: "2026-12-29T01:00:00Z"
---
# 头脑风暴方案标题演示

## 动机

需求原文：修复小问题并确认说明一致。

## 成功标准

- 行为 A 生效
- 行为 B 通过

## 不在范围内

- 无关重构
`,
    'design.md': over.design ?? `---
author: agent
created_at: "2026-12-29 01:00:00"
scale: small
---
# 设计记录

## 总体方案
做法一句话说明

## 文件变更清单

| 操作 | 路径 | 说明 |
|---|---|---|
| 修改 | src/a.js | 主逻辑 |

## 风险登记

- 风险一：影响范围有限
`,
    'requirements.md': over.requirements ?? `---
author: agent
created_at: "2026-12-29 01:00:00"
---
# 需求（Requirements）

## FR-01 行为一
- 行为规定：系统必须执行行为一。
`,
    'decisions.md': over.decisions ?? `---
author: agent
created_at: "2026-12-29 01:00:00"
change: ${change}
routing:
  decided_by: auto
  selected: full
  basis: "需要方案探索"
  authorization: auto-default
  recorded_at: "2026-12-29T01:00:00Z"
---
# 决策记录

## D-001@v1 方案选择
- 决策：走完整流程
`,
    'tasks.md': over.tasks ?? `---
author: agent
created_at: "2026-12-29 01:00:00"
---
# 任务清单（Tasks）

- [ ] task-01: 修改 src/a.js
`,
  }
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text)
  return { dir, files }
}

const ledgerPathOf = (cwd, change) => join(cwd, '.sillyspec', '.runtime', 'state', `draft-ledger-${change}.json`)

test('adopt --micro：flow-state 迁 micro + anchor 合成 + routing selected micro + 四件套不删不覆盖 + ledger schemaVersion 4', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-adopt-micro'
    const { dir, files } = seedBrainstorm(cwd, change)
    const r = cli(cwd, ['flow', 'start', '--change', change, '--micro', '--route-basis', '澄清后需求明确、范围局部可确定'])
    assert.equal(r.status, 0, `adopt --micro 失败: ${r.stdout}\n${r.stderr}`)
    assert.ok(r.stdout.includes('micro 极简跑道') || r.stdout.includes('micro 极简'), '收编输出标 micro 跑道')
    const st = stateOf(cwd, change)
    assert.equal(st.mode, 'micro', 'mode=micro')
    assert.equal(st.adopted_from, 'brainstorm', 'adopted_from=brainstorm')
    assert.ok(st.micro_anchor, 'micro_anchor 在场')
    assert.equal(st.micro_anchor.title, '头脑风暴方案标题演示', 'title 取方案标题')
    assert.ok(st.micro_anchor.input.includes('需求原文'), 'input 取需求原文')
    assert.deepEqual(st.micro_anchor.criteria, ['行为 A 生效', '行为 B 通过'], 'criteria 取成功标准节')
    assert.ok(st.micro_anchor.scope.includes('src/a.js'), 'scope 取 design 文件变更清单')
    assert.ok(st.micro_anchor.approach.includes('做法一句话说明'), 'approach 取总体方案')
    assert.ok(st.micro_anchor.risk.includes('风险一'), 'risk 取风险登记摘要')
    assert.equal(st.routing.selected, 'micro', 'routing selected=micro')
    assert.equal(st.routing.decided_by, 'auto')
    assert.equal(st.routing.basis, '澄清后需求明确、范围局部可确定')
    assert.ok(st.spec_baseline && st.spec_baseline.kind === 'micro', 'spec_baseline 建立（auto 选道须审批）')
    assert.ok(!st.spec_approved, 'auto 选 micro 未自动批准（须 flow approve 用户单击）')
    // 四件套不删不覆盖
    for (const [f, text] of Object.entries(files)) {
      assert.equal(readFileSync(join(dir, f), 'utf8'), text, `${f} 原样保留`)
    }
    const led = JSON.parse(readFileSync(ledgerPathOf(cwd, change), 'utf8'))
    assert.equal(led.schemaVersion, 4)
    assert.equal(led.mode, 'micro')
    assert.equal(led.anchor.title, '头脑风暴方案标题演示')
  } finally {
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
  }
})

test('adopt 不带 --micro 回归：thin 收编行为不变（无 mode/micro_anchor，routing selected thin）', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-adopt-thin'
    const { dir, files } = seedBrainstorm(cwd, change)
    const r = cli(cwd, ['flow', 'start', '--change', change])
    assert.equal(r.status, 0, `adopt thin 失败: ${r.stdout}\n${r.stderr}`)
    const st = stateOf(cwd, change)
    assert.equal(st.mode, undefined, '无 mode')
    assert.equal(st.micro_anchor, undefined, '无 micro_anchor')
    assert.equal(st.routing.selected, 'thin')
    assert.equal(st.adopted_from, 'brainstorm')
    for (const [f, text] of Object.entries(files)) {
      // thin 收编既有行为：ensureBindingSlots 给 requirements.md 追加测试绑定槽（仅请求绑定面）
      if (f === 'requirements.md') continue
      assert.equal(readFileSync(join(dir, f), 'utf8'), text, `${f} 原样保留`)
    }
  } finally {
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
  }
})

test('adopt --micro --authorized：零点击审批留痕（user-instruction）且 routing decided_by user', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-adopt-mic-auth'
    seedBrainstorm(cwd, change)
    const r = cli(cwd, ['flow', 'start', '--change', change, '--micro', '--authorized', '用户说这个走 micro 极简变更'])
    assert.equal(r.status, 0, `adopt --micro --authorized 失败: ${r.stdout}\n${r.stderr}`)
    const st = stateOf(cwd, change)
    assert.equal(st.spec_approved, true, '--authorized 零点击审批')
    assert.equal(st.spec_approved_channel, 'user-confirmed')
    assert.equal(st.approval?.channel, 'user-instruction')
    assert.equal(st.routing.decided_by, 'user')
    assert.equal(st.routing.authorization, 'user-instruction')
  } finally {
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
  }
})

test('adopt --micro 自动选道：平台 token 确认后 spec_approved 建立', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-adopt-mic-approve'
    seedBrainstorm(cwd, change)
    const r = cli(cwd, ['flow', 'start', '--change', change, '--micro', '--route-basis', '结构局部可确定'])
    assert.equal(r.status, 0, r.stderr)
    assert.ok(!stateOf(cwd, change).spec_approved, '未批准')
    const bare = cli(cwd, ['flow', 'approve', '--change', change, '--user-confirmed'])
    assert.equal(bare.status, 2, 'auto micro 裸自批应拒绝')
    const a = cli(cwd, ['flow', 'approve', '--change', change, '--approval-token', tokenFor(cwd, change)])
    assert.equal(a.status, 0, `flow approve 失败: ${a.stdout}\n${a.stderr}`)
    const st = stateOf(cwd, change)
    assert.equal(st.spec_approved, true)
    assert.equal(st.approval?.channel, 'platform-token')
    assert.equal(st.spec_approved_channel, 'platform-token')
  } finally {
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
  }
})

test('adopt --micro ledger 对齐保留既有条目；重入幂等（routing/ledger 不重复写）', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-adopt-mic-ledger'
    seedBrainstorm(cwd, change)
    const lp = ledgerPathOf(cwd, change)
    mkdirSync(join(cwd, '.sillyspec', '.runtime', 'state'), { recursive: true })
    writeFileSync(lp, JSON.stringify({
      schemaVersion: 2, change, generatedAt: '2026-01-01T00:00:00.000Z',
      files: { 'proposal.md': { text: '既有条目' } }, amendments: [{ at: 'old', note: '保留' }],
    }, null, 2) + '\n')
    const r1 = cli(cwd, ['flow', 'start', '--change', change, '--micro', '--route-basis', '试点'])
    assert.equal(r1.status, 0, r1.stderr)
    const led1 = JSON.parse(readFileSync(lp, 'utf8'))
    assert.equal(led1.schemaVersion, 4, 'schemaVersion 对齐 4')
    assert.equal(led1.mode, 'micro')
    assert.deepEqual(led1.files, { 'proposal.md': { text: '既有条目' } }, '既有 files 条目保留')
    assert.deepEqual(led1.amendments, [{ at: 'old', note: '保留' }], '既有 amendments 保留')
    assert.equal(led1.generatedAt, '2026-01-01T00:00:00.000Z', 'generatedAt 保留')
    const ledRaw1 = readFileSync(lp, 'utf8')
    const st1 = stateOf(cwd, change)
    // 断点重入
    const r2 = cli(cwd, ['flow', 'start', '--change', change])
    assert.equal(r2.status, 0, `重入失败: ${r2.stdout}\n${r2.stderr}`)
    assert.ok(r2.stdout.includes('恢复简报'), '走恢复简报')
    assert.ok(r2.stdout.includes('mode=micro'), '恢复简报按 micro 模式渲染')
    assert.ok(r2.stdout.includes('收编自头脑风暴'), '恢复简报注明收编来源')
    assert.equal(readFileSync(lp, 'utf8'), ledRaw1, '重入不重写 ledger')
    assert.deepEqual(stateOf(cwd, change).routing, st1.routing, '重入不重写 routing')
  } finally {
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
  }
})

test('adopt --micro 升档退化路径：清 mode + 记升档原因但不从 anchor 重建覆盖四件套', async () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-adopt-mic-escalate'
    const { dir, files } = seedBrainstorm(cwd, change)
    const r = cli(cwd, ['flow', 'start', '--change', change, '--micro', '--route-basis', '试点'])
    assert.equal(r.status, 0, r.stderr)
    const { escalateToV3 } = await import('../src/flow-micro.js')
    const runtimeRoot = join(cwd, '.sillyspec', '.runtime')
    const res = await escalateToV3({ changeDir: dir, runtimeRoot, change, reasons: ['touched_test_files', 'out_of_scope:src/x.js'] })
    assert.equal(res.migrated, true)
    const st = stateOf(cwd, change)
    assert.equal(st.mode, undefined, 'mode 清除')
    assert.ok(st.escalated_from_micro, 'escalated_from_micro 在场')
    assert.equal(st.escalated_to, 'v3')
    assert.deepEqual(st.risk_recheck.escalate_reasons, ['touched_test_files', 'out_of_scope:src/x.js'])
    assert.equal(st.routing.selected, 'micro', 'selected 不被升档改写')
    for (const [f, text] of Object.entries(files)) {
      assert.equal(readFileSync(join(dir, f), 'utf8'), text, `${f} 升档不从 anchor 重建覆盖`)
    }
    const led = JSON.parse(readFileSync(ledgerPathOf(cwd, change), 'utf8'))
    assert.equal(led.schemaVersion, 3, 'ledger 迁移 4→3')
    assert.equal(led.mode, undefined)
  } finally {
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
  }
})

test('adopt --micro 四件套在场时 flow done 按 micro 语义收口（评审豁免、自动翻格、归档）', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-adopt-mic-done'
    seedBrainstorm(cwd, change)
    const s = cli(cwd, ['flow', 'start', '--change', change, '--micro', '--authorized', '用户说走 micro 极简', '--input', '修复小问题并确认说明一致'])
    assert.equal(s.status, 0, `adopt 失败: ${s.stdout}\n${s.stderr}`)
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n')
    execFileSync('git', ['-C', cwd, 'add', 'src/a.js'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `fix: adopt micro done (${change})`])
    const d = cli(cwd, ['flow', 'done', '--change', change, '--verify', 'node -e "0"'])
    assert.equal(d.status, 0, `flow done 失败: ${d.stdout}\n${d.stderr}`)
    const arch = join(cwd, '.sillyspec', 'changes', 'archive', change)
    assert.ok(existsSync(arch), '归档目录在场')
    const st = stateOf(cwd, change) || readFlowState(arch)
    assert.equal(st.mode, 'micro')
    assert.equal(st.auto_ticked, true, 'micro 语义自动翻格')
    const receipt = readFileSync(join(arch, 'close-receipt.md'), 'utf8')
    for (const sec of ['## 需求', '## 变更', '## 验证', '## 风险', '## 交付']) assert.ok(receipt.includes(sec), sec)
    // 四件套仍在归档目录且未被覆盖
    assert.ok(existsSync(join(arch, 'design.md')))
    assert.ok(existsSync(join(arch, 'proposal.md')))
  } finally {
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
  }
})


// ── 2026-12-29-minimum-sufficient-routing task-05：CLI 投影字段（serializeForSync + flow status --json） ──

test('serializeForSync 补 routing/mode/escalate_reasons：旧字段不变，升档原因透出', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-proj-sync'
    const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT, '--route-basis', '局部文案修正'])
    assert.equal(r.status, 0, `flow start 失败: ${r.stdout}\n${r.stderr}`)
    const pm = new ProgressManager({ specDir: join(cwd, '.sillyspec') })
    const payload = pm.serializeForSync(cwd, change)
    assert.ok(payload && payload.changes && payload.changes.length === 1, '六表 payload 在场')
    const ch = payload.changes[0]
    assert.deepEqual(ch.routing, { decided_by: 'auto', selected: 'micro', basis: '局部文案修正' }, 'routing 投影')
    assert.equal(ch.mode, 'micro', 'mode 投影')
    assert.deepEqual(ch.escalate_reasons, [], 'escalate_reasons 缺省空数组')
    // 旧字段逐字保留
    assert.equal(ch.name, change)
    assert.equal(ch.status, 'active')
    assert.equal(ch.current_stage, 'thin', '既有 thin 投影不变')
    assert.ok(typeof ch.title === 'string' && ch.title.length > 0, 'title 旧字段在')
    for (const k of ['last_active', 'last_synced_platform_ts', 'last_local_modified_ts', 'owner_session']) {
      assert.ok(k in ch, `旧字段 ${k} 仍在`)
    }
    // 升档原因旁读
    writeFlowState(join(cwd, '.sillyspec', 'changes', change), {
      risk_recheck: { status: 'escalated', escalate_reasons: ['touched_test_files', 'out_of_scope:src/x.js'] },
    })
    const payload2 = pm.serializeForSync(cwd, change)
    assert.deepEqual(payload2.changes[0].escalate_reasons, ['touched_test_files', 'out_of_scope:src/x.js'])
  } finally {
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
  }
})

test('serializeForSync 无 routing 块旧 flow-state fail-soft（null / 空数组，不抛错）', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-12-29-proj-old'
    const r = cli(cwd, ['flow', 'start', '--change', change, '--input', INPUT])
    assert.equal(r.status, 0, r.stderr)
    writeFlowState(join(cwd, '.sillyspec', 'changes', change), { routing: null, mode: null, risk_recheck: null })
    const pm = new ProgressManager({ specDir: join(cwd, '.sillyspec') })
    const ch = pm.serializeForSync(cwd, change).changes[0]
    assert.equal(ch.routing, null, 'routing fail-soft null')
    assert.equal(ch.mode, null, 'mode fail-soft null')
    assert.deepEqual(ch.escalate_reasons, [], 'escalate_reasons fail-soft 空数组')
  } finally {
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
  }
})

test('flow status --json 同路径透出 routing/mode/escalate_reasons（micro 与 thin 双态）', () => {
  const cwd = makeRepo()
  try {
    const microChange = '2026-12-29-proj-status-micro'
    const r1 = cli(cwd, ['flow', 'start', '--micro', '--change', microChange, '--input', INPUT, '--route-basis', '局部修正'])
    assert.equal(r1.status, 0, `micro start 失败: ${r1.stdout}\n${r1.stderr}`)
    const s1 = cli(cwd, ['flow', 'status', '--change', microChange, '--json'])
    assert.equal(s1.status, 0, `status --json 失败: ${s1.stdout}\n${s1.stderr}`)
    const j1 = JSON.parse(s1.stdout.slice(s1.stdout.indexOf('{')))
    assert.deepEqual(j1.routing, { decided_by: 'auto', selected: 'micro', basis: '局部修正' })
    assert.equal(j1.mode, 'micro')
    assert.deepEqual(j1.escalate_reasons, [])
    // 既有字段不受影响
    assert.equal(j1.change, microChange)
    assert.equal(j1.status, 'active')
    assert.ok(typeof j1.phase === 'string' && j1.phase.length > 0)
    assert.equal(j1.stage, 'micro')

    const thinChange = '2026-12-29-proj-status-thin'
    const r2 = cli(cwd, ['flow', 'start', '--change', thinChange, '--input', INPUT, '--route-basis', '需求已含决策'])
    assert.equal(r2.status, 0, `thin start 失败: ${r2.stdout}\n${r2.stderr}`)
    const s2 = cli(cwd, ['flow', 'status', '--change', thinChange, '--json'])
    assert.equal(s2.status, 0, s2.stderr)
    const j2 = JSON.parse(s2.stdout.slice(s2.stdout.indexOf('{')))
    assert.deepEqual(j2.routing, { decided_by: 'auto', selected: 'thin', basis: '需求已含决策' })
    assert.equal(j2.mode, null)
    assert.equal(j2.stage, 'flow')
  } finally {
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* win 句柄延迟 best-effort */ }
  }
})
