/**
 * FR-05 三态门禁证据接线测试（2026-12-28-mm-t3-worktree-evidence 返修）
 *
 * 走真实 `runQuickTestLintGate` 路径（非仅直调投影 helper）断言：
 *   1) 无变更清单 skip → gate.testEvidence.status === 'skipped'
 *   2) 触及 src + 首次真跑通过 + ledger 落账 → gate.testEvidence.status === 'executed'
 *   3) 同态第二次 → ledger 命中复用 → gate.testEvidence.status === 'reused'
 *   4) gate.evidence 按变更过滤（全行 change === changeName）；混入他变更行被 filterTestGateEvidenceByChange 剔除
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { runQuickTestLintGate } from '../src/run/quick-audit.js'
import { filterTestGateEvidenceByChange } from '../src/run/gates.js'

const roots = []
const mk = (p) => { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function makeFixture(yaml) {
  const proj = mk('t3-ev-')
  const specBase = join(proj, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  writeFileSync(join(proj, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(specBase, 'local.yaml'), yaml)
  for (const args of [
    ['init', '-q'],
    ['config', 'user.email', 't@t.local'],
    ['config', 'user.name', 't'],
  ]) execFileSync('git', args, { cwd: proj, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  return { proj, specBase }
}

function writePassTest(proj, rel) {
  mkdirSync(join(proj, dirname(rel)), { recursive: true })
  writeFileSync(join(proj, rel), "import { test } from 'node:test'\ntest('ok', () => {})\n")
}

/** 提交初始树（ledger key 需要可解析 HEAD——git 探针是键分量之一）。 */
function commitAll(proj, msg = 'base') {
  execFileSync('git', ['add', '-A'], { cwd: proj, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  execFileSync('git', ['commit', '-qm', msg], { cwd: proj, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

test('skipped：无变更清单 → gate.testEvidence.status=skipped（change 归属仍带出）', async () => {
  const { proj, specBase } = makeFixture('# 空 local.yaml\n')
  const gate = await runQuickTestLintGate({ cwd: proj, specBase, changedFiles: [], changeName: 't3-tri-skip' })
  assert.equal(gate.action, 'skip')
  assert.equal(gate.testEvidence && gate.testEvidence.status, 'skipped', 'skip 路径也投影三态证据')
  assert.equal(gate.testEvidence.change, 't3-tri-skip', '证据带变更归属')
})

test('executed → reused：同态相邻两轮，首次 executed、二次账本复用 reused', async () => {
  const { proj, specBase } = makeFixture('commands:\n  test: \'node -e "process.exit(0)"\'\n  lint: \'node -e "process.exit(0)"\'\n')
  writePassTest(proj, 'test/ok.test.mjs')
  commitAll(proj)
  const args = { cwd: proj, specBase, changedFiles: ['src/index.js', 'test/ok.test.mjs'], changeName: 't3-tri-exec' }

  const g1 = await runQuickTestLintGate({ ...args })
  assert.equal(g1.action, 'pass', `首次 gate pass（实际 ${g1.action}）`)
  assert.equal(g1.test && g1.test.status, 'passed', '首次真跑通过')
  assert.equal(g1.testEvidence && g1.testEvidence.status, 'executed', `首次 = executed（实际 ${g1.testEvidence && g1.testEvidence.status}）`)
  assert.equal(g1.testEvidence.change, 't3-tri-exec', 'executed 证据带变更归属')
  assert.ok(Array.isArray(g1.evidence) && g1.evidence.length === 1, 'gate.evidence 为按变更过滤后的证据行')
  assert.ok(g1.evidence.every((e) => e.change === 't3-tri-exec'), 'evidence 行 change 全等本变更')

  const g2 = await runQuickTestLintGate({ ...args })
  assert.equal(g2.action, 'pass', '二次 gate pass')
  assert.equal(g2.testEvidence && g2.testEvidence.status, 'reused', `二次 = reused（实际 ${g2.testEvidence && g2.testEvidence.status}）`)
  assert.ok(g2.testEvidence.ranAt, 'reused 证据回放 ranAt')
})

test('filterTestGateEvidenceByChange：按变更过滤三态证据行', () => {
  const rows = [
    { change: 'a', status: 'reused' },
    { change: 'b', status: 'executed' },
    { change: 'a', status: 'skipped' },
  ]
  const mine = filterTestGateEvidenceByChange(rows, 'a')
  assert.equal(mine.length, 2)
  assert.ok(mine.every((r) => r.change === 'a'))
  assert.deepEqual(filterTestGateEvidenceByChange(rows, ''), [])
})
