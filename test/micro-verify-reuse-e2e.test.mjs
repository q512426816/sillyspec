/**
 * micro-verify-reuse-e2e.test.mjs — 真实 CLI 反例 ABAC→ABC（2026-12-25-agent-efficiency-review-fix / FR-03·FR-06）
 *
 * 用户反例（2026-12-25 复核清单 P0-3）：「使用真实 CLI，设置验证 A、B，首次验证成功后注入 archive-move-eperm，
 * 恢复时仅将 B 替换为 C。实际执行 ABAC，预期 ABC。canReuseEvidence 必须接入实际验证执行路径，
 * 五条件满足的证据按项复用，漂移只重跑受影响项，保留独立全量门。」
 *
 * 场景：临时 git 仓 → micro --verify A --verify B → 交付提交 → 注入 EPERM 归档失败（ledger 已 done，证据已落盘）
 *       → 恢复 --verify A --verify C → 执行序列必须为 A B C（A/B 复用，C 执行）；归档件 verify_plan.items 标 reused:true。
 * 故障注入：既有钩子 SILLYSPEC_TEST_FAULT_INJECT=archive-move-eperm（src/run/complete-handlers.js:1717-1722），红绿同一文件。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import yaml from 'js-yaml'

const ROOT = dirname(fileURLToPath(import.meta.url))
const BIN = join(ROOT, '..', 'bin', 'sillyspec.js')
const ENV = { ...process.env, SILLYSPEC_SESSION_ID: 'main-agent-efficiency-review-fix', SILLYSPEC_WATCHER: '0' }

function makeRepo() {
  const d = mkdtempSync(join(tmpdir(), 'reuse-e2e-'))
  writeFileSync(join(d, '.gitignore'), '.sillyspec/\nran.log\n')
  mkdirSync(join(d, '.sillyspec', 'changes'), { recursive: true })
  writeFileSync(join(d, '.sillyspec', 'local.yaml'), '# minimal\n')
  writeFileSync(join(d, 'A.js'), "require('fs').appendFileSync('ran.log','A\\n')\n")
  writeFileSync(join(d, 'B.js'), "require('fs').appendFileSync('ran.log','B\\n')\n")
  writeFileSync(join(d, 'C.js'), "require('fs').appendFileSync('ran.log','C\\n')\n")
  return d
}
const sh = (cwd, args, env = {}) => {
  const r = spawnSync(args[0], args.slice(1), { cwd, encoding: 'utf8', env: { ...ENV, ...env }, timeout: 180_000 })
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}
const cli = (cwd, args, env) => sh(cwd, [process.execPath, BIN, ...args], env)
const ran = (d) => (existsSync(join(d, 'ran.log')) ? readFileSync(join(d, 'ran.log'), 'utf8') : '')
const readState = (p) => yaml.load(readFileSync(p, 'utf8'))

/** 首轮：start（A/B）→ 交付提交 → 注入 EPERM 的 flow done 失败（ledger=done，ran=A B）；返回 change 名 */
function firstRound(d) {
  sh(d, ['git', 'init', '-q']); sh(d, ['git', 'config', 'user.email', 't@t']); sh(d, ['git', 'config', 'user.name', 't'])
  sh(d, ['git', 'add', '.']); sh(d, ['git', 'commit', '-q', '-m', 'init'])
  const s = cli(d, ['flow', 'start', '--micro', '--auto-name', '--authorized', '走极简变更直接归档', '--input', '极简变更复用反例验证；动机。\n\n成功标准：\n- 执行序列 ABC', '--verify', 'node A.js', '--verify', 'node B.js'])
  assert.equal(s.status, 0, `flow start exit 0（stderr 尾：${s.stderr.slice(-300)}）`)
  const m = /自动命名：(\S+)/.exec(s.stdout)
  assert.ok(m, `auto-name 可解析（stdout 头：${s.stdout.slice(0, 200)}）`)
  const name = m[1]
  writeFileSync(join(d, 'feat.txt'), 'hello\n')
  sh(d, ['git', 'add', 'feat.txt']); sh(d, ['git', 'commit', '-q', '-m', `feat: 交付 (${name})`])
  const r = cli(d, ['flow', 'done', '--change', name, '--scope', 'feat.txt'], { SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
  assert.notEqual(r.status, 0, '注入 EPERM：首轮 flow done 非零退出')
  assert.equal(ran(d), 'A\nB\n', `首轮执行序列 A B（实际 ${JSON.stringify(ran(d))}）`)
  const st = readState(join(d, '.sillyspec', 'changes', name, 'flow-state.yaml'))
  assert.equal(st.substeps && st.substeps.ledger, 'done', 'ledger 子步已 done（证据落盘）')
  const adhoc = (st.verify_plan && st.verify_plan.items || []).filter((it) => (it.sources || []).includes('ad-hoc'))
  assert.equal(adhoc.length, 2, '首轮 verify_plan 两项 ad-hoc 证据在场')
  return name
}

test('FR-03 真实 CLI：A/B 成功→归档失败→恢复 --verify A --verify C ⇒ 执行序列 ABC（A/B 复用、C 执行），归档成功且 A/B 标 reused', () => {
  const d = makeRepo()
  try {
    const name = firstRound(d)
    const r = cli(d, ['flow', 'done', '--change', name, '--verify', 'node A.js', '--verify', 'node C.js'])
    assert.equal(r.status, 0, `恢复收口 exit 0（stderr 尾：${r.stderr.slice(-1500)}；stdout 尾：${r.stdout.slice(-800)}）`)
    assert.equal(ran(d), 'A\nB\nC\n', `执行序列 ABC（修复前 ABAC/ABABC；实际 ${JSON.stringify(ran(d))}）`)
    assert.ok(r.stdout.includes('♻️'), `按项复用提示在场（stdout 片：${r.stdout.slice(0, 300)}）`)
    const arch = join(d, '.sillyspec', 'changes', 'archive', name, 'flow-state.yaml')
    assert.ok(existsSync(arch), '归档成功')
    const st = readState(arch)
    const items = st.verify_plan.items
    const a = items.find((it) => it.command === 'node A.js')
    const b = items.find((it) => it.command === 'node B.js')
    const c = items.find((it) => it.command === 'node C.js')
    assert.ok(a && a.reused === true && a.status === 'executed' && a.exitCode === 0, 'A 复用（reused:true）')
    assert.ok(b && b.reused === true, 'B 复用（计划未变项不重跑）')
    assert.ok(c && c.reused !== true && c.status === 'executed', 'C 真实执行（新增项）')
  } finally { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows 句柄延迟释放 EPERM：残留由 OS 清理 */ } }
})

test('FR-03 漂移项必重跑：A/B 成功→代码内容变化（dirtyFace 漂移）→恢复同计划 ⇒ A/B 重跑（codeSame 不成立不得复用）', () => {
  const d = makeRepo()
  try {
    const name = firstRound(d)
    writeFileSync(join(d, 'feat.txt'), 'hello changed\n') // 代码面漂移（提交使 head/dirtyFace 变化）
    sh(d, ['git', 'add', 'feat.txt']); sh(d, ['git', 'commit', '-q', '-m', `fix: 代码漂移 (${name})`])
    const r = cli(d, ['flow', 'done', '--change', name, '--verify', 'node A.js', '--verify', 'node B.js'])
    assert.equal(r.status, 0, `恢复收口 exit 0（stderr 尾：${r.stderr.slice(-1500)}；stdout 尾：${r.stdout.slice(-800)}）`)
    assert.equal(ran(d), 'A\nB\nA\nB\n', `漂移后 A/B 重跑（实际 ${JSON.stringify(ran(d))}）`)
    const arch = join(d, '.sillyspec', 'changes', 'archive', name, 'flow-state.yaml')
    const st = readState(arch)
    assert.ok(st.verify_plan.items.every((it) => it.reused !== true), '漂移轮无复用项')
  } finally { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows 句柄延迟释放 EPERM：残留由 OS 清理 */ } }
})
