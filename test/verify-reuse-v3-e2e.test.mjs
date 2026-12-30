/**
 * verify-reuse-v3-e2e.test.mjs — FR-03 / FR-04（2026-12-30-verify-plan-dedup-and-reuse）
 *
 * 真实 CLI e2e（v3 轻量通道）：
 * 1. 失败轮 verify_plan 落盘（ledger 不 done、不翻格）→ 修好失败项后重入：已通过项 A 复用
 *    （reused:true，不执行），只重跑失败项 B（执行序列 A B → A B B）。
 * 2. 重新批准（仅审批记录变化、design 未改）→ 语义 anchorHash 不变（验证证据不因审批记账失效）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import yaml from 'js-yaml'
import { DESIGN_QUESTIONS } from '../src/flow-draft.js'
import { semanticAnchorHash } from '../src/verify-code-identity.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const CONTRACT_Q = DESIGN_QUESTIONS.sections.find((s) => s.key === 'contract').lines[0]
const INPUT = '轻量通道验证复用端到端测试\n\n动机说明\n\n成功标准：\n- 失败轮证据可复用只重跑失败项'
const DESIGN = `---
author: t
---
# 设计记录
## 做法概述
采用精简协议。
## 风险自判
全部不相关：纯文档
## 接口契约

${CONTRACT_Q}

- 新增 \`a\` @work.js
具体答案：新增导出。
## 文件变更清单
| 操作 | 文件路径 | 说明 |
|---|---|---|
| 新增 | work.js | 测试 |
`

function setup(change) {
  const cwd = mkdtempSync(join(tmpdir(), 'v3reuse-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\nran.log\n')
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: node -e 0\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  // A 恒成功；B 由 .sillyspec/fail-b.flag 控制失败（.sillyspec 不进代码面指纹 → 修复不漂移）
  writeFileSync(join(cwd, 'A.js'), "require('fs').appendFileSync('.sillyspec/ran.log','A\\n')\n")
  writeFileSync(join(cwd, 'B.js'), "const fs=require('fs');fs.appendFileSync('.sillyspec/ran.log','B\\n');if(fs.existsSync('.sillyspec/fail-b.flag'))process.exit(1)\n")
  writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
  const cli = (args) => spawnSync(process.execPath, [CLI, ...args], {
    cwd, encoding: 'utf8', timeout: 180000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0' },
  })
  const changeDir = join(cwd, '.sillyspec', 'changes', change)
  const prepare = () => {
    writeFileSync(join(changeDir, 'design.md'), DESIGN)
    writeFileSync(join(changeDir, 'requirements.md'), readFileSync(join(changeDir, 'requirements.md'), 'utf8').replace(/FR-0\d: （待填[^\n]*/g, (m) => `${m.split(':')[0]}: 不适用：测试面`))
    writeFileSync(join(changeDir, 'tasks.md'), readFileSync(join(changeDir, 'tasks.md'), 'utf8').replace(/- \[ \] task-/g, '- [x] task-'))
    g(['add', 'work.js']); g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  }
  const ran = () => (existsSync(join(cwd, '.sillyspec', 'ran.log')) ? readFileSync(join(cwd, '.sillyspec', 'ran.log'), 'utf8') : '')
  const state = () => {
    const active = join(changeDir, 'flow-state.yaml')
    const archived = join(cwd, '.sillyspec', 'changes', 'archive', change, 'flow-state.yaml')
    return yaml.load(readFileSync(existsSync(active) ? active : archived, 'utf8'))
  }
  return { cwd, changeDir, cli, prepare, ran, state, cleanup: () => { try { rmSync(cwd, { recursive: true, force: true }) } catch { /* Windows 句柄延迟 */ } } }
}

test('FR-03 v3 通道失败轮落盘证据 + 重新批准不失效 → 重入只重跑失败项（A 复用 B 重跑）', async () => {
  const change = '2026-12-30-v3-reuse-e2e'
  const s = setup(change)
  try {
    assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review']).status, 0)
    s.prepare()
    assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
    writeFileSync(join(s.cwd, '.sillyspec', 'fail-b.flag'), '1')
    const d1 = s.cli(['flow', 'done', '--change', change, '--verify', 'node A.js', '--verify', 'node B.js', '--acceptance', 'skip'])
    assert.notEqual(d1.status, 0, `首轮 B 失败应阻断（stdout 尾：${d1.stdout.slice(-400)}；stderr 尾：${d1.stderr.slice(-400)}）`)
    assert.equal(s.ran(), 'A\nB\n', `首轮执行序列 A B（实际 ${JSON.stringify(s.ran())}）`)
    const st1 = s.state()
    assert.ok(st1.verify_plan && Array.isArray(st1.verify_plan.items), '失败轮 verify_plan 已落盘')
    assert.notEqual(st1.substeps && st1.substeps.ledger, 'done', '失败轮 ledger 不置 done（不翻格不假绿）')
    const bItem = st1.verify_plan.items.find((it) => it.command === 'node B.js')
    assert.ok(bItem && bItem.status === 'failed', 'B 项 failed 记录在场')
    const aItem = st1.verify_plan.items.find((it) => it.command === 'node A.js')
    assert.ok(aItem && aItem.status === 'executed' && aItem.exitCode === 0, 'A 项 executed 成功证据在场')
    const anchor1 = st1.verify_plan.meta && st1.verify_plan.meta.anchorHash
    assert.equal(anchor1, semanticAnchorHash(st1.spec_baseline), 'v3 anchorHash = 设计语义锚（不含审批记账字段）')

    // 重新批准（design 未改、代码与计划未变）：仅审批记账字段变化 → 语义锚不变 → 失败轮已通过项 A 仍可复用
    await new Promise((r) => setTimeout(r, 30))
    const ap = s.cli(['flow', 'approve', '--change', change, '--user-confirmed'])
    assert.equal(ap.status, 0, `重批应成功（${ap.stdout.slice(-200)}${ap.stderr.slice(-200)}）`)
    const stRe = s.state()
    assert.equal(semanticAnchorHash(stRe.spec_baseline), anchor1, '重批后语义锚与既有验证证据 anchorHash 相等（不失效）')

    // 修好失败条件（.sillyspec 内 flag，不进代码面指纹 → 代码内容/计划未变）→ 重入
    rmSync(join(s.cwd, '.sillyspec', 'fail-b.flag'), { force: true })
    const d2 = s.cli(['flow', 'done', '--change', change, '--verify', 'node A.js', '--verify', 'node B.js', '--acceptance', 'skip'])
    assert.equal(s.ran(), 'A\nB\nB\n', `重入只重跑失败项 B（A 复用不执行；实际 ${JSON.stringify(s.ran())}）`)
    assert.match(d2.stdout, /♻️ 按项复用既有验证证据（v3 通道）：可复用 1\/\d+（ad-hoc-1）/, `复用提示在场（stdout 尾：${d2.stdout.slice(-600)}）`)
    const st2 = s.state()
    const a2 = st2.verify_plan && st2.verify_plan.items && st2.verify_plan.items.find((it) => it.command === 'node A.js')
    const b2 = st2.verify_plan && st2.verify_plan.items && st2.verify_plan.items.find((it) => it.command === 'node B.js')
    assert.ok(a2 && a2.reused === true && a2.exitCode === 0, 'A 项 reused:true（复用不重跑）')
    assert.ok(b2 && b2.status === 'executed' && b2.exitCode === 0 && b2.reused !== true, 'B 项真实执行通过')
    assert.equal(st2.substeps && st2.substeps.ledger, 'done', '重入轮 ledger done')
  } finally { s.cleanup() }
})

test('FR-04 v3 anchorHash = 设计语义锚（非整对象哈希）：审批记账字段不计入', () => {
  const change = '2026-12-30-v3-anchor-e2e'
  const s = setup(change)
  try {
    assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review']).status, 0)
    s.prepare()
    assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
    const d1 = s.cli(['flow', 'done', '--change', change, '--verify', 'node A.js', '--acceptance', 'skip'])
    const st1 = s.state()
    assert.ok(st1.verify_plan && st1.verify_plan.meta && typeof st1.verify_plan.meta.anchorHash === 'string', `verify_plan anchorHash 在场（done exit ${d1.status}；stdout 尾：${d1.stdout.slice(-300)}）`)
    assert.equal(st1.verify_plan.meta.anchorHash, semanticAnchorHash(st1.spec_baseline), 'v3 anchorHash = 设计语义锚（不含审批记账字段）')
    const legacy = createHash('sha256').update(JSON.stringify(st1.spec_baseline)).digest('hex')
    assert.notEqual(st1.verify_plan.meta.anchorHash, legacy, '不是旧口径整对象哈希')
  } finally { s.cleanup() }
})
