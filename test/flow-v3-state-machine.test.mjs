import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DESIGN_QUESTIONS } from '../src/flow-draft.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const CONTRACT_Q = DESIGN_QUESTIONS.sections.find((s) => s.key === 'contract').lines[0]
const INPUT = '轻量流程协议精简测试\n\n动机说明\n\n成功标准：\n- 必须生成精简文档\n- 必须支持风险复核'

function setup(change) {
  const cwd = mkdtempSync(join(tmpdir(), 'v3fsm-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: node -e 0\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 180000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  const changeDir = join(cwd, '.sillyspec', 'changes', change)
  const baseDesign = `---\nauthor: t\n---\n# 设计记录\n## 做法概述\n采用精简协议。\n## 风险自判\n全部不相关：纯文档\n## 文件变更清单\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 新增 | work.js | 测试 |\n`
  const prepare = (withCode = true, tasksDone = true) => {
    writeFileSync(join(changeDir, 'design.md'), baseDesign)
    const req = readFileSync(join(changeDir, 'requirements.md'), 'utf8').replace(/FR-0\d: （待填[^\n]*/g, (m) => m.split(':')[0] + ': 不适用：测试面')
    writeFileSync(join(changeDir, 'requirements.md'), req)
    if (tasksDone) writeFileSync(join(changeDir, 'tasks.md'), readFileSync(join(changeDir, 'tasks.md'), 'utf8').replace(/- \[ \] task-/g, '- [x] task-'))
    if (withCode) {
      writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
      g(['add', 'work.js']); g(['commit', '-q', '-m', `work (${change} task-01/02)`])
    }
  }
  return { cwd, changeDir, cli, prepare, baseDesign, g, cleanup: () => { try { rmSync(cwd, { recursive: true, force: true }) } catch { /* Windows 临时锁 best-effort */ } } }
}

test('v3 默认全链路：start→approve 基线→风险阻断→首次合法补答登记→重验（ledger 跳过）→收敛', () => {
  const s = setup('2026-12-18-v3-fsm1')
  const change = '2026-12-18-v3-fsm1'
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review']).status, 0)
  s.prepare()
  const ap = s.cli(['flow', 'approve', '--change', change, '--user-confirmed'])
  assert.equal(ap.status, 0, ap.stdout + ap.stderr)
  const fs1 = readFileSync(join(s.changeDir, 'flow-state.yaml'), 'utf8')
  assert.match(fs1, /doc_protocol: v3/)
  assert.match(fs1, /spec_baseline:/)
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1)
  assert.match(d1.stderr, /risk-recheck 阻断/)
  // 首次补答：候选维度章节不在旧 effectiveRelevant 白名单下，仍应被基线层放行并登记 supplemented
  writeFileSync(join(s.changeDir, 'design.md'), s.baseDesign + `## 接口契约\n\n${CONTRACT_Q}\n\n- 新增 \`a\` @work.js\n具体答案：新增导出。\n`)
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 1)
  assert.match(d2.stderr, /补答已登记/)
  assert.match(readFileSync(join(s.changeDir, 'flow-state.yaml'), 'utf8'), /status: pending-reverify/)
  const d3 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d3.status, 0, d3.stdout + d3.stderr)
  assert.match(d3.stdout, /ledger\(skip\)/, '补答重验不得重跑 ledger 实测')
  s.cleanup()
})

test('正文漂移→只读阻断零写盘→用户重批建立新基线（旧基线入 history）→恢复收口', () => {
  const change = '2026-12-18-v3-fsm2'
  const s = setup(change)
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review']).status, 0)
  s.prepare()
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const fsApproved = readFileSync(join(s.changeDir, 'flow-state.yaml'), 'utf8')
  // 批准后改已批准正文 → 漂移由前置门只读阻断（2026-12-30-closure-no-rework-on-declaration-drift FR-01：
  // 阻断零写盘，不再提前清 spec_approved/acceptance/review_dispatch）
  writeFileSync(join(s.changeDir, 'design.md'), s.baseDesign.replace('采用精简协议。', '改写已批准正文。'))
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d1.status, 0)
  assert.match(d1.stderr, /spec_baseline/)
  const fsDrift = readFileSync(join(s.changeDir, 'flow-state.yaml'), 'utf8')
  assert.equal(fsDrift, fsApproved, '漂移阻断为只读判定：flow-state 零写盘')
  assert.match(fsDrift, /spec_approved: true/, '旧契约「漂移清 spec_approved」已退役')
  // 用户重新批准：可达，不允许旧基线永久阻断
  const ap2 = s.cli(['flow', 'approve', '--change', change, '--user-confirmed'])
  assert.equal(ap2.status, 0, ap2.stdout + ap2.stderr)
  const fsNew = readFileSync(join(s.changeDir, 'flow-state.yaml'), 'utf8')
  assert.match(fsNew, /spec_approved: true/)
  assert.match(fsNew, /spec_baseline_history:/)
  assert.match(fsNew, /source: approve/)
  // 新基线恢复收口（可能因补答/风险重评拦截，但不应再报旧基线漂移）
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  if (d2.status !== 0) {
    assert.ok(!/spec_baseline_drift/.test(d2.stderr), d2.stderr)
  }
  s.cleanup()
})
