// 2026-12-30-init-and-spec-experience-p1-3 FR-05：micro 路由参数/文案/文档一致性
//
// 规则基线（D-002@v1 / D-007@v1）：自动选道缺 --route-basis 弱提示不阻断，落盘
// decided_by:auto / basis:null / authorization:auto-default；互斥 exit 2 零写入；manual 仓
// 关闭自动选道仅用户显式授权；不新增审批节点、不把 auto 记成用户授权；告警文案不再承诺
// CLI 无法执行的「重入补记」；指引文档从「必须带 --route-basis」改为协议要求 + CLI 弱提示口径。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(ROOT, 'bin', 'sillyspec.js')
const INPUT = '微变更路由一致性回放\n\n成功标准：\n- 通过'

const roots = []
function makeRepo(localYaml = 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\nflow:\n  mode: thin\n') {
  const cwd = mkdtempSync(join(tmpdir(), 'mrc-'))
  roots.push(cwd)
  const git = (...a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  git('init', '-q')
  git('config', 'user.email', 't@t')
  git('config', 'user.name', 't')
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), localYaml)
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  git('add', '.')
  git('commit', '-q', '-m', 'base')
  return cwd
}
function cli(cwd, args) {
  return spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', timeout: 120_000, env: { ...process.env, SILLYSPEC_WATCHER: '0', SILLYSPEC_GRAPH_WARM_BG: '0' } })
}
const stateOf = (cwd, change) => {
  const p = join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
  if (!existsSync(p)) return null
  return yaml.load(readFileSync(p, 'utf8'))
}
test.onFinish?.(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* best-effort */ } } })

test('--micro 缺 --route-basis 弱提示不阻断：文案不再承诺「补记」，落盘 auto/null/auto-default 且不伪造审批', () => {
  const cwd = makeRepo()
  const change = '2026-12-30-mrc-nobasis'
  const r = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', INPUT])
  assert.equal(r.status, 0, `弱提示不阻断（沿 D-002@v1）: ${r.stderr}`)
  const out = r.stdout + r.stderr
  assert.match(out, /未带 --route-basis/, '弱提示文案在场')
  assert.ok(!out.includes('请补记'), '不再承诺 CLI 无法执行的「重入补记」')
  assert.match(out, /本次不阻断/, '明确弱提示性质')
  const st = stateOf(cwd, change)
  assert.equal(st.mode, 'micro')
  assert.deepEqual(st.routing, {
    decided_by: 'auto', basis: null, authorization: 'auto-default', recorded_at: st.routing.recorded_at,
  })
  assert.equal(st.spec_approved, undefined, 'auto 选道不写 spec_approved（不伪造审批）')
  assert.equal(st.approval, undefined, 'auto 选道不写 approval')
})

test('--micro --route-basis 正常落盘依据；--authorized 与 --route-basis 互斥 exit 2 零写入', () => {
  const cwd = makeRepo()
  const ok = '2026-12-30-mrc-basis'
  let r = cli(cwd, ['flow', 'start', '--micro', '--route-basis', '局部改动范围明确无取舍', '--change', ok, '--input', INPUT])
  assert.equal(r.status, 0, r.stderr)
  const st = stateOf(cwd, ok)
  assert.equal(st.routing.decided_by, 'auto')
  assert.equal(st.routing.basis, '局部改动范围明确无取舍')
  assert.equal(st.routing.authorization, 'auto-default')

  const bad = '2026-12-30-mrc-mutex'
  r = cli(cwd, ['flow', 'start', '--micro', '--route-basis', '依据', '--authorized', '用户原话授权走极简变更', '--change', bad, '--input', INPUT])
  assert.equal(r.status, 2, '互斥 exit 2')
  assert.match(r.stderr, /互斥/)
  assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', bad)), false, '互斥零落盘')
})

test('routing: manual 仓：--micro 无授权弱提示不阻断；用户原话 --authorized 走 user-instruction', () => {
  const cwd = makeRepo('project:\n  type: generic\ncommands:\n  test: "node exit0.js"\nflow:\n  mode: thin\nrouting: manual\n')
  const c1 = '2026-12-30-mrc-manual-warn'
  let r = cli(cwd, ['flow', 'start', '--micro', '--change', c1, '--input', INPUT])
  assert.equal(r.status, 0, `manual 弱提示不阻断: ${r.stderr}`)
  assert.match(r.stdout + r.stderr, /已关闭智能选道/, 'manual 提示在场')
  assert.match(r.stdout + r.stderr, /本次不阻断/, '弱提示性质')
  assert.equal(stateOf(cwd, c1).routing.authorization, 'auto-default')

  const c2 = '2026-12-30-mrc-manual-auth'
  r = cli(cwd, ['flow', 'start', '--micro', '--authorized', '用户说了走极简变更', '--change', c2, '--input', INPUT])
  assert.equal(r.status, 0, r.stderr)
  const st = stateOf(cwd, c2)
  assert.equal(st.routing.decided_by, 'user')
  assert.equal(st.routing.authorization, 'user-instruction')
})

test('指引文档口径一致：协议要求 + CLI 弱提示（不再写「必须带 --route-basis」）', () => {
  // 详尽口径载体（skill / 命令卡 / 档案建议文档）：协议要求 + CLI 弱提示并列
  const detailed = [
    '.claude/skills/sillyspec-flow/SKILL.md',
    'assets/command-cards/flow.md',
    'docs/sillyspec/agent-profile-intelligent-routing.md',
  ]
  for (const rel of detailed) {
    const s = readFileSync(join(ROOT, rel), 'utf8')
    assert.ok(!/必须用 `--route-basis|必须带 `--route-basis/.test(s), `${rel} 不再写「必须/必须带 --route-basis」`)
    assert.ok(s.includes('--route-basis'), `${rel} 保留 --route-basis 指引`)
    assert.ok(/弱提示|不阻断|弱提醒/.test(s), `${rel} 说明 CLI 侧缺参仅弱提示不阻断`)
  }
  // AGENTS 模板为原则级精简版：只要求「使用 --route-basis 记录依据、不得冒充用户授权」，不得写硬性「必须带」口径
  const tpl = readFileSync(join(ROOT, 'templates', 'agents-instruction.md'), 'utf8')
  assert.ok(!/必须用 `--route-basis|必须带 `--route-basis/.test(tpl), '模板不写「必须带 --route-basis」')
  assert.ok(tpl.includes('--route-basis'), '模板保留 --route-basis 指引')

  const flowSrc = readFileSync(join(ROOT, 'src', 'flow.js'), 'utf8')
  assert.ok(!flowSrc.includes('请补记判定依据'), 'flow.js 告警文案不再承诺补记')
  assert.ok(flowSrc.includes('本次不阻断；协议要求自动选道带 --route-basis'), 'flow.js 告警为协议要求 + 不阻断口径')
})
