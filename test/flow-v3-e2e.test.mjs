import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DESIGN_QUESTIONS } from '../src/flow-draft.js'
import { writeFlowState, readFlowState, validateRealReviewEvidence } from '../src/flow.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const CONTRACT_Q = DESIGN_QUESTIONS.sections.find((s) => s.key === 'contract').lines[0]
const INPUT = '轻量流程协议精简测试\n\n动机说明\n\n成功标准：\n- 必须生成精简文档\n- 必须支持风险复核'
const INPUT_UI = '轻量流程协议精简测试页面\n\n动机说明\n\n成功标准：\n- 必须生成精简文档\n- 必须支持风险复核'

function setup(change, seed = {}, opts = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'v3e2e-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), `project:\n  type: generic\ncommands:\n  test: node -e 0\nflow:\n  mode: thin\n${opts.uiGate ? 'ui_visual_gate: error\n' : ''}${opts.docTracking ? `changes:\n  doc_tracking: ${opts.docTracking}\n` : ''}`)
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  for (const [rel, content] of Object.entries(seed)) writeFileSync(join(cwd, rel), content)
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 180000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  const changeDir = join(cwd, '.sillyspec', 'changes', change)
  const baseDesign = `---\nauthor: t\n---\n# 设计记录\n## 做法概述\n采用精简协议。\n## 风险自判\n全部不相关：纯文档\n## 文件变更清单\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 新增 | work.js | 测试 |\n`
  const prepare = () => {
    writeFileSync(join(changeDir, 'design.md'), baseDesign)
    writeFileSync(join(changeDir, 'requirements.md'), readFileSync(join(changeDir, 'requirements.md'), 'utf8').replace(/FR-0\d: （待填[^\n]*/g, (m) => m.split(':')[0] + ': 不适用：测试面'))
    writeFileSync(join(changeDir, 'tasks.md'), readFileSync(join(changeDir, 'tasks.md'), 'utf8').replace(/- \[ \] task-/g, '- [x] task-'))
    writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
    g(['add', 'work.js']); g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  }
  return { cwd, changeDir, cli, prepare, baseDesign, g, cleanup: () => { try { rmSync(cwd, { recursive: true, force: true }) } catch { /* best-effort */ } } }
}

test('E2E 默认 v3 全链路 + 首次合法补答收敛（不重跑 ledger 实测）', () => {
  const change = '2026-12-18-v3-e2e1'
  const s = setup(change)
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review']).status, 0)
  assert.match(readFileSync(join(s.changeDir, 'flow-state.yaml'), 'utf8'), /doc_protocol: v3/)
  s.prepare()
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1)
  assert.match(d1.stderr, /risk-recheck 阻断/)
  writeFileSync(join(s.changeDir, 'design.md'), s.baseDesign + `## 接口契约\n\n${CONTRACT_Q}\n\n- 新增 \`a\` @work.js\n具体答案：新增导出。\n`)
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 1)
  assert.match(d2.stderr, /补答已登记/)
  const d3 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d3.status, 0, d3.stdout + d3.stderr)
  assert.match(d3.stdout, /ledger\(skip\)/)
  s.cleanup()
})

test('E2E 正文漂移→只读阻断零写盘→重批建立新基线→恢复收口', () => {
  const change = '2026-12-18-v3-e2e2'
  const s = setup(change)
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review']).status, 0)
  s.prepare()
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const fsApproved = readFileSync(join(s.changeDir, 'flow-state.yaml'), 'utf8')
  // 漂移（改写正文 + 补答契约节）由前置门只读阻断：零写盘，不再清 spec_approved
  writeFileSync(join(s.changeDir, 'design.md'), s.baseDesign.replace('采用精简协议。', '改写已批准正文。') + `## 接口契约\n\n${CONTRACT_Q}\n\n- 新增 \`a\` @work.js\n具体答案：新增导出。\n`)
  assert.notEqual(s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip']).status, 0)
  const fsDrift = readFileSync(join(s.changeDir, 'flow-state.yaml'), 'utf8')
  assert.equal(fsDrift, fsApproved, '漂移阻断为只读判定：flow-state 零写盘')
  assert.match(fsDrift, /spec_approved: true/, '旧契约「漂移清 spec_approved」已退役')
  const ap2 = s.cli(['flow', 'approve', '--change', change, '--user-confirmed'])
  assert.equal(ap2.status, 0, ap2.stdout + ap2.stderr)
  const fsNew = readFileSync(join(s.changeDir, 'flow-state.yaml'), 'utf8')
  assert.match(fsNew, /spec_baseline_history:/)
  assert.match(fsNew, /spec_approved: true/)
  const done = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(done.status, 0, done.stdout + done.stderr)
  assert.ok(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), '重批后恢复收口并归档')
  s.cleanup()
})

test('E2E --accept-risk-gap 不可越过审批/基线前置门；归档守卫失败零副作用', () => {
  const change = '2026-12-18-v3-e2e3'
  const s = setup(change)
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review']).status, 0)
  s.prepare()
  // 未批准直接带 --accept-risk-gap：不可越过审批有效性门
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip', '--accept-risk-gap', '用户认可风险'])
  assert.notEqual(d1.status, 0)
  assert.match(d1.stderr, /spec 断点未批准/)
  // 构造：substeps risk-recheck=done 但 risk_recheck 摘要已过期/状态 blocked —— 不得沿用旧子步跳过（B2），
  // 也不得产生归档副作用（无 close-receipt / 归档目录）
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  writeFlowState(s.changeDir, {
    substeps: { artifacts: 'done', contract: 'done', ledger: 'done', acceptance: 'done', patch: 'done', review: 'done', probes: 'done', distill: 'done', 'risk-recheck': 'done' },
    risk_recheck: { status: 'done', design_sha256: 'old-digest', patch_fingerprint: 'old-fingerprint', patch_identity_reusable: true },
  })
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d2.status, 0)
  assert.match(d2.stderr, /risk-recheck 阻断/)
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '失败不得生成 close-receipt')
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '失败不得创建归档目录')
  s.cleanup()
})

test('E2E 显式 --doc-protocol v2 保留旧协议路径', () => {
  const change = '2026-12-18-v3-e2e4'
  const s = setup(change)
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review', '--doc-protocol', 'v2']).status, 0)
  assert.match(readFileSync(join(s.changeDir, 'flow-state.yaml'), 'utf8'), /doc_protocol: v2/)
  const r = readFileSync(join(s.changeDir, 'requirements.md'), 'utf8')
  assert.ok(!r.includes('- 行为规定：复用成功标准原文'), 'v2 保留旧撰写形态')
  s.cleanup()
})

test('E2E 重新批准使旧 artifacts/contract/acceptance/review 结果失效并重新契约对账', () => {
  const change = '2026-12-18-v3-e2e5'
  const s = setup(change, { 'work.js': 'const value = 1\n' })
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review']).status, 0)
  s.prepare()
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1, d1.stdout + d1.stderr)
  assert.match(d1.stderr, /risk-recheck 阻断/)
  // 模拟旧评审结论在场；修改已批准正文并追加接口契约节声明不存在的符号
  writeFileSync(join(s.changeDir, 'review.json'), '{"verdict":"PASS"}\n')
  writeFileSync(join(s.changeDir, 'design.md'), s.baseDesign.replace('采用精简协议。', '改写后的方案。') + `## 接口契约\n\n${CONTRACT_Q}\n\n- 新增 \`noSuchSymbol\` @work.js\n具体答案：声明一个不存在的导出。\n`)
  const ap2 = s.cli(['flow', 'approve', '--change', change, '--user-confirmed'])
  assert.equal(ap2.status, 0, ap2.stdout + ap2.stderr)
  const st = readFlowState(s.changeDir)
  assert.notEqual(st.substeps?.artifacts, 'done', '重新批准后 artifacts 必须失效')
  assert.notEqual(st.substeps?.contract, 'done', '重新批准后 contract 必须失效')
  assert.notEqual(st.substeps?.acceptance, 'done', '重新批准后 acceptance 必须失效')
  assert.notEqual(st.substeps?.review, 'done', '重新批准后 review 必须失效')
  assert.notEqual(st.substeps?.['risk-recheck'], 'done', '重新批准后 risk-recheck 必须失效')
  assert.equal(st.acceptance, null, '重新批准后旧验收签收必须清空')
  assert.equal(existsSync(join(s.changeDir, 'review.json')), false, '旧 review.json 不得保留为当前评审结论')
  assert.ok(readdirSync(s.changeDir).some((f) => /^review\.json\.superseded-/.test(f)), '旧 review.json 应隔离留痕')
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d2.status, 0, '声明不存在符号的契约不得借旧 contract 结果归档')
  assert.match(d2.stderr, /noSuchSymbol|契约偏离/)
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '失败不得归档')
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '失败不得生成 close-receipt')
  s.cleanup()
})

test('E2E 修改已批准正文后追加同名原章节按重复受管标题拒收', () => {
  const change = '2026-12-18-v3-e2e6'
  const s = setup(change, { 'work.js': 'const value = 1\n' })
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review']).status, 0)
  s.prepare()
  // 覆写为非信号改动，确保风险复核不会先阻断（只验证重复标题绕过）
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 2\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const tampered = s.baseDesign.replace('采用精简协议。', '篡改已批准正文。') + '\n## 做法概述\n采用精简协议。\n'
  writeFileSync(join(s.changeDir, 'design.md'), tampered)
  const d = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d.status, 0, '同名章节覆盖哈希不得绕过基线校验')
  assert.match(d.stderr, /重复受管标题|spec_baseline/)
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '不得归档')
  s.cleanup()
})

test('E2E 断点续跑追加非维度章节带 --accept-risk-gap 也不得跳过基线校验', () => {
  const change = '2026-12-18-v3-e2e7'
  const s = setup(change)
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review']).status, 0)
  s.prepare()
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1)
  assert.match(d1.stderr, /risk-recheck 阻断/)
  // 断点续跑：artifacts/contract/acceptance/patch 已 done，追加非维度章节后试图用 --accept-risk-gap 放行
  writeFileSync(join(s.changeDir, 'design.md'), s.baseDesign + '\n## 额外附注\n\n补充说明文字。\n')
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip', '--accept-risk-gap', '认可风险'])
  assert.notEqual(d2.status, 0, '非维度新增章节不得被 --accept-risk-gap 放行')
  assert.match(d2.stderr, /spec_baseline|新增非法块/)
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '不得归档')
  s.cleanup()
})

test('E2E 断点续跑追加同名章节带 --accept-risk-gap 也不得跳过基线校验', () => {
  const change = '2026-12-18-v3-e2e8'
  const s = setup(change)
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review']).status, 0)
  s.prepare()
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1)
  writeFileSync(join(s.changeDir, 'design.md'), s.baseDesign.replace('采用精简协议。', '篡改正文。') + '\n## 做法概述\n采用精简协议。\n')
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip', '--accept-risk-gap', '认可风险'])
  assert.notEqual(d2.status, 0, '重复受管标题不得被 --accept-risk-gap 放行')
  assert.match(d2.stderr, /重复受管标题|spec_baseline/)
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '不得归档')
  s.cleanup()
})

function passReviewJson(change, dispatchId = null) {
  const review = { schemaVersion: 1, change, reviewer: 'test-fixture', verdict: 'PASS', findings: [] }
  if (dispatchId) review.reviewDispatchId = dispatchId
  return JSON.stringify(review, null, 2)
}

test('E2E 用户撤销批准后补 PASS review 不得归档：审批有效性先于所有缓存跳过', () => {
  const change = '2026-12-18-v3-e2e9'
  const s = setup(change, { 'work.js': 'const value = 1\n' })
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--review']).status, 0)
  s.prepare()
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 2\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1)
  assert.match(d1.stderr, /评审|review/)
  const rj = s.cli(['flow', 'reject', '--change', change, '--reason', '用户否决方案'])
  assert.equal(rj.status, 0, rj.stdout + rj.stderr)
  const stRj = readFlowState(s.changeDir)
  assert.equal(stRj.spec_approved, false)
  assert.notEqual(stRj.substeps?.review, 'done', 'reject 后旧评审结果失效')
  writeFileSync(join(s.changeDir, 'review.json'), passReviewJson(change))
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d2.status, 0, '撤销批准后不得借缓存子步/补入 review 归档')
  assert.match(d2.stderr, /未批准|已撤销|spec_approved|审批/)
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '不得归档')
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '不得生成 close-receipt')
  s.cleanup()
})

test('E2E 已登记补答内容变化使 contract 失效重验：旧 contract 结果不得复用', () => {
  const change = '2026-12-18-v3-e2e10'
  const s = setup(change)
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--review']).status, 0)
  s.prepare()
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1)
  assert.match(d1.stderr, /risk-recheck 阻断/)
  const supplemented = s.baseDesign + `## 接口契约\n\n${CONTRACT_Q}\n\n- 新增 \`a\` @work.js\n具体答案：新增导出。\n`
  writeFileSync(join(s.changeDir, 'design.md'), supplemented)
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 1)
  assert.match(d2.stderr, /补答已登记/)
  const d3 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d3.status, 1)
  assert.match(d3.stderr, /评审|review/)
  const stReverify = readFlowState(s.changeDir)
  assert.equal(stReverify.substeps?.contract, 'done')
  assert.equal(stReverify.substeps?.review, null)
  // 修改已登记补答的契约声明为不存在的符号，并补入 PASS review 试图复用旧 contract 结果
  writeFileSync(join(s.changeDir, 'design.md'), supplemented.replace('- 新增 `a` @work.js', '- 新增 `noSuchSymbol` @work.js'))
  writeFileSync(join(s.changeDir, 'review.json'), passReviewJson(change))
  const d4 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d4.status, 0, '补答内容变化后旧 contract 校验不得复用')
  assert.doesNotMatch(d4.stdout, /contract\(skip\)/, 'contract 必须重验而非 skip')
  assert.match(d4.stderr, /noSuchSymbol|契约偏离/)
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '不得归档')
  assert.equal(existsSync(join(s.changeDir, 'review.json')), false, '旧 review.json 应被隔离，不得作为当前结论')
  assert.ok(readdirSync(s.changeDir).some((f) => /^review\.json\.superseded-/.test(f)), '旧 review.json 隔离留痕')
  s.cleanup()
})

test('E2E autopilot 后用户 reject 仍不得归档：拒绝优先于历史 autopilot', () => {
  const change = '2026-12-18-v3-e2e11'
  const s = setup(change, { 'work.js': 'const value = 1\n' })
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--autopilot', '--review']).status, 0)
  s.prepare()
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 2\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1)
  assert.match(d1.stderr, /评审|review/)
  const rj = s.cli(['flow', 'reject', '--change', change, '--reason', '用户否决 autopilot 方案'])
  assert.equal(rj.status, 0, rj.stdout + rj.stderr)
  const stRj = readFlowState(s.changeDir)
  assert.equal(stRj.autopilot, true)
  assert.equal(stRj.spec_approved, false)
  writeFileSync(join(s.changeDir, 'review.json'), passReviewJson(change))
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d2.status, 0, '历史 autopilot 不得覆盖用户 reject')
  assert.match(d2.stderr, /拒绝|未批准|撤销/)
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '不得归档')
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '不得生成 close-receipt')
  s.cleanup()
})

test('E2E 旧评审迟到结果不得绑定新冻结补丁或归档', () => {
  const change = '2026-12-18-v3-e2e12'
  const s = setup(change, { 'work.js': 'const value = 1\n' })
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--review']).status, 0)
  s.prepare()
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 2\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1)
  assert.match(d1.stderr, /评审|review/)
  const dispatchA = readFlowState(s.changeDir).review_dispatch
  assert.ok(dispatchA?.id, '首轮评审派发应落 review_dispatch')
  // 触发新冻结面：新提交 → patch 漂移自动重冻结 → 重新渲染评审任务书（新派发 B）
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 3\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 1)
  assert.match(d2.stderr, /评审|review/)
  const dispatchB = readFlowState(s.changeDir).review_dispatch
  assert.ok(dispatchB?.id && dispatchB.id !== dispatchA.id, '新冻结面应产生新派发')
  // 模拟旧派发 A 的评审结果迟到返回
  writeFileSync(join(s.changeDir, 'review.json'), passReviewJson(change, dispatchA.id))
  const d3 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d3.status, 0, '旧派发结果不得绑定新冻结补丁')
  assert.match(d3.stderr, /过期|派发|dispatch/)
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '不得归档')
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '不得生成 close-receipt')
  assert.equal(existsSync(join(s.changeDir, 'review.json')), false, '过期 review.json 应被隔离')
  s.cleanup()
})

test('E2E 正常评审派发-回收-绑定-归档全链路', () => {
  const change = '2026-12-18-v3-e2e13'
  const s = setup(change, { 'work.js': 'const value = 1\n' })
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--review']).status, 0)
  s.prepare()
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 2\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1)
  const dispatch = readFlowState(s.changeDir).review_dispatch
  assert.ok(dispatch?.id)
  writeFileSync(join(s.changeDir, 'review.json'), passReviewJson(change, dispatch.id))
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 0, d2.stdout + d2.stderr)
  const archiveRoot = join(s.cwd, '.sillyspec', 'changes', 'archive')
  const archivedName = readdirSync(archiveRoot).find((n) => n.includes(change))
  assert.ok(archivedName, '应正常归档')
  const stArchived = readFlowState(join(archiveRoot, archivedName))
  assert.equal(stArchived.review_binding?.dispatch_id, dispatch.id, 'review_binding 应绑定当前派发')
  s.cleanup()
})

function failReviewJson(change, dispatchId, findings = []) {
  return JSON.stringify({ schemaVersion: 1, change, reviewer: 'test-fixture', verdict: 'FAIL', findings, reviewDispatchId: dispatchId }, null, 2)
}

function reachReviewPassThenVisualBlock(change, opts = {}) {
  const s = setup(change, { 'work.js': 'const value = 1\n' }, { uiGate: true, ...opts })
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT_UI, '--review']).status, 0)
  s.prepare()
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 2\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1)
  assert.match(d1.stderr, /评审|review/)
  const dispatch = readFlowState(s.changeDir).review_dispatch
  assert.ok(dispatch?.id)
  writeFileSync(join(s.changeDir, 'review.json'), passReviewJson(change, dispatch.id))
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 1)
  assert.match(d2.stderr, /UI 视觉证据|visual-evidence/)
  const st = readFlowState(s.changeDir)
  assert.equal(st.substeps?.review, 'done')
  assert.equal(st.review_binding?.review_kind, 'real')
  assert.ok(st.review_binding?.review_sha256)
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false)
  return { s, dispatch, d2 }
}

test('E2E 评审 PASS 后 UI 视觉门阻断，同派发 FAIL 覆盖不得归档', () => {
  const change = '2026-12-18-v3-e2e14'
  const { s, dispatch } = reachReviewPassThenVisualBlock(change)
  writeFileSync(join(s.changeDir, 'review.json'), failReviewJson(change, dispatch.id))
  const d = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d.status, 0, 'FAIL 覆盖后不得复用旧 review done')
  assert.match(d.stderr, /FAIL|评审未过/)
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '不得归档')
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '不得生成 close-receipt')
  s.cleanup()
})

test('E2E 评审 PASS 后 UI 视觉门阻断，旧派发迟到覆盖不得归档', () => {
  const change = '2026-12-18-v3-e2e15'
  const { s, dispatch } = reachReviewPassThenVisualBlock(change)
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 3\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  const d3 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d3.status, 1)
  assert.match(d3.stderr, /评审|review/)
  const dispatchB = readFlowState(s.changeDir).review_dispatch
  assert.ok(dispatchB?.id && dispatchB.id !== dispatch.id, '新冻结面应产生新派发')
  writeFileSync(join(s.changeDir, 'review.json'), passReviewJson(change, dispatch.id))
  const d4 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d4.status, 0, '旧派发结果不得绑定新冻结补丁')
  assert.match(d4.stderr, /过期|派发|dispatch/)
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '不得归档')
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '不得生成 close-receipt')
  s.cleanup()
})

test('E2E 评审 PASS 后 UI 视觉门阻断，review.json 缺失不得归档', () => {
  const change = '2026-12-18-v3-e2e16'
  const { s } = reachReviewPassThenVisualBlock(change)
  rmSync(join(s.changeDir, 'review.json'))
  const d = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d.status, 0, 'review.json 缺失不得复用旧 review done')
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '不得归档')
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '不得生成 close-receipt')
  s.cleanup()
})

test('E2E 评审 PASS 后 UI 视觉门阻断，补证据正常续跑归档（对照组）', () => {
  const change = '2026-12-18-v3-e2e17'
  const { s, dispatch } = reachReviewPassThenVisualBlock(change)
  const reviewRaw = readFileSync(join(s.changeDir, 'review.json'), 'utf8')
  writeFileSync(join(s.changeDir, 'visual-evidence.md'), '# UI 证据\n\n页面对照截图与结论。\n')
  const d = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d.status, 0, d.stdout + d.stderr)
  const archiveRoot = join(s.cwd, '.sillyspec', 'changes', 'archive')
  const archivedName = readdirSync(archiveRoot).find((n) => n.includes(change))
  assert.ok(archivedName, '补证据后应正常归档')
  const stArchived = readFlowState(join(archiveRoot, archivedName))
  assert.equal(stArchived.review_binding?.review_sha256, createHash('sha256').update(reviewRaw.replace(/\r\n/g, '\n'), 'utf8').digest('hex'))
  assert.equal(stArchived.review_binding?.dispatch_id, dispatch.id)
  s.cleanup()
})

test('E2E v2 兼容：评审 PASS 无需 reviewDispatchId 仍可归档', () => {
  const change = '2026-12-18-v3-e2e18'
  const s = setup(change, { 'work.js': 'const value = 1\n' })
  const stV2 = s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--review', '--doc-protocol', 'v2'])
  assert.equal(stV2.status, 0, stV2.stdout + stV2.stderr)
  // v2 文档需按旧协议填写：五节作答 + FR 行为句 + 绑定
  let designV2 = readFileSync(join(s.changeDir, 'design.md'), 'utf8')
  const secV2 = DESIGN_QUESTIONS.sections
  designV2 = designV2.replace(secV2[0].lines[0], `${secV2[0].lines[0]}\n\n采用最小方案。`)
  designV2 = designV2.replace(secV2[1].lines[0], `${secV2[1].lines[0]}\n\n无接口变更。`)
  designV2 = designV2.replace(secV2[2].lines.join('\n'), `${secV2[2].lines.join('\n')}\n\n不适用：无并发状态写入。`)
  designV2 = designV2.replace(secV2[3].lines[0], `${secV2[3].lines[0]}\n\n无重大风险。`)
  designV2 = designV2.replace(secV2[4].lines[0], `${secV2[4].lines[0]}\n\n不适用：纯文档改动。`)
  writeFileSync(join(s.changeDir, 'design.md'), designV2)
  let reqV2 = readFileSync(join(s.changeDir, 'requirements.md'), 'utf8')
  reqV2 = reqV2.replace(/^- （待撰写.*$/gm, '- 必须实现对应成功标准。')
  reqV2 = reqV2.replace(/^FR-(\d{2}): （待填.*$/gm, (_m, n) => `FR-${n}: 不适用：测试面`)
  writeFileSync(join(s.changeDir, 'requirements.md'), reqV2)
  writeFileSync(join(s.changeDir, 'tasks.md'), readFileSync(join(s.changeDir, 'tasks.md'), 'utf8').replace(/- \[ \] task-/g, '- [x] task-'))
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 2\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  const apV2 = s.cli(['flow', 'approve', '--change', change, '--user-confirmed'])
  assert.equal(apV2.status, 0, apV2.stdout + apV2.stderr)
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1, d1.stdout + d1.stderr)
  assert.match(d1.stderr, /评审|review/)
  writeFileSync(join(s.changeDir, 'review.json'), passReviewJson(change))
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 0, d2.stdout + d2.stderr)
  assert.ok(readdirSync(join(s.cwd, '.sillyspec', 'changes', 'archive')).some((n) => n.includes(change)), 'v2 应正常归档')
  s.cleanup()
})

test('E2E v3 强制评审：预置无派发 ID 的 PASS review 不得归档', () => {
  const change = '2026-12-18-v3-e2e19'
  const s = setup(change, { 'work.js': 'const value = 1\n' })
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--review']).status, 0)
  s.prepare()
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 2\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  writeFileSync(join(s.changeDir, 'review.json'), passReviewJson(change))
  const d = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d.status, 0, '无派发 ID 的预置 PASS review 不得归档')
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '不得归档')
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '不得生成 close-receipt')
  assert.equal(existsSync(join(s.changeDir, 'review.json')), false, '无派发结果应隔离')
  s.cleanup()
})

function reachExemptThenVisualBlock(change) {
  const s = setup(change, { 'work.js': 'const value = 1\n' }, { uiGate: true })
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT_UI, '--no-review']).status, 0)
  s.prepare()
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 2\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d1.status, 1)
  assert.match(d1.stderr, /UI 视觉证据|visual-evidence/)
  const st = readFlowState(s.changeDir)
  assert.equal(st.substeps?.review, 'done')
  assert.equal(st.review_binding?.review_kind, 'exempt')
  return { s }
}

test('E2E --no-review 豁免后视觉门阻断，切 --review 不得沿用旧豁免归档', () => {
  const change = '2026-12-18-v3-e2e20'
  const { s } = reachExemptThenVisualBlock(change)
  writeFileSync(join(s.changeDir, 'visual-evidence.md'), '# UI 证据\n\n页面对照截图与结论。\n')
  const resume = s.cli(['flow', 'start', '--change', change, '--review'])
  assert.equal(resume.status, 0, resume.stdout + resume.stderr)
  assert.equal(readFlowState(s.changeDir).review_force, true)
  const d = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d.status, 0, '切换强制评审后不得沿用旧 exempt 归档')
  assert.match(d.stderr, /评审|review/)
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '不得归档')
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '不得生成 close-receipt')
  s.cleanup()
})

test('E2E v3 turbo 豁免正常归档', () => {
  const change = '2026-12-18-v3-e2e21'
  const s = setup(change, { 'work.js': 'const value = 1\n' })
  assert.equal(s.cli(['flow', 'start', '--change', change, '--input', INPUT, '--turbo']).status, 0)
  s.prepare()
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 2\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  assert.equal(s.cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  const d = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d.status, 0, d.stdout + d.stderr)
  const archiveRoot = join(s.cwd, '.sillyspec', 'changes', 'archive')
  const archivedName = readdirSync(archiveRoot).find((n) => n.includes(change))
  assert.ok(archivedName, 'turbo 豁免应正常归档')
  const stArchived = readFlowState(join(archiveRoot, archivedName))
  assert.equal(stArchived.review_binding?.review_kind, 'turbo')
  s.cleanup()
})

test('评审证据一致性：同一 raw 完成解析/ID/结论/摘要，拒绝旧 A 与无 ID 覆盖，重复同内容通过', async () => {
  const sha256 = (s) => createHash('sha256').update(s.replace(/\r\n/g, '\n'), 'utf8').digest('hex')
  const ctx = { design_sha256: 'd'.repeat(64), patch_fingerprint: 'p'.repeat(64) }
  const dispatch = { id: 'dispatch-B', ...ctx }
  const rawB = JSON.stringify({ schemaVersion: 1, change: 'c', reviewer: 't', verdict: 'PASS', findings: [], reviewDispatchId: 'dispatch-B' })
  const bindingB = { review_kind: 'real', review_verdict: 'PASS', review_sha256: sha256(rawB), dispatch_id: 'dispatch-B', ...ctx }
  const ok = await validateRealReviewEvidence({ raw: rawB, binding: bindingB, dispatch, ctx })
  assert.equal(ok.ok, true, ok.reason)

  const rawOldA = JSON.stringify({ schemaVersion: 1, change: 'c', reviewer: 't', verdict: 'PASS', findings: [], reviewDispatchId: 'dispatch-A' })
  const oldA = await validateRealReviewEvidence({ raw: rawOldA, binding: bindingB, dispatch, ctx })
  assert.equal(oldA.ok, false, '旧派发 A 的 PASS 覆盖不得通过')
  assert.match(oldA.reason, /派发 ID|ID/)

  const rawNoId = JSON.stringify({ schemaVersion: 1, change: 'c', reviewer: 't', verdict: 'PASS', findings: [] })
  const noId = await validateRealReviewEvidence({ raw: rawNoId, binding: bindingB, dispatch, ctx })
  assert.equal(noId.ok, false, '无 reviewDispatchId 的 PASS 覆盖不得通过')
  assert.match(noId.reason, /reviewDispatchId|ID/)

  const okAgain = await validateRealReviewEvidence({ raw: rawB, binding: bindingB, dispatch, ctx })
  assert.equal(okAgain.ok, true, '相同内容重复写入应保持一致通过')
})

const sha256Lf = (s) => createHash('sha256').update(String(s).replace(/\r\n/g, '\n'), 'utf8').digest('hex')

/** 归档评审证据终裁单元回归：一致不动、污染隔离并重放、缺失重放、无证据跳过。 */
test('归档评审证据终裁：快照一致不动、迟到污染隔离并重放、缺失重放', async () => {
  const { enforceArchiveReviewEvidence } = await import('../src/run/complete-handlers.js')
  assert.equal(typeof enforceArchiveReviewEvidence, 'function', 'complete-handlers 必须导出归档评审证据终裁')
  const dir = mkdtempSync(join(tmpdir(), 'v3arch-'))
  const confirmed = JSON.stringify({ verdict: 'PASS', tag: 'confirmed' }, null, 2)
  const evidence = { raw: confirmed, sha256: sha256Lf(confirmed) }
  // review.json 缺失 → 以确认快照重放
  const r1 = enforceArchiveReviewEvidence({ destDir: dir, evidence })
  assert.equal(r1.applied, true)
  assert.equal(r1.missing, true)
  assert.equal(readFileSync(join(dir, 'review.json'), 'utf8'), confirmed)
  // 与快照一致 → 不动（幂等）
  const r2 = enforceArchiveReviewEvidence({ destDir: dir, evidence })
  assert.equal(r2.applied, false)
  assert.equal(r2.consistent, true)
  // 迟到污染（FAIL + 开放 P1）→ 隔离留痕 + 快照重放
  const dirty = JSON.stringify({ verdict: 'FAIL', findings: [{ severity: 'P1', title: 'late' }] }, null, 2)
  writeFileSync(join(dir, 'review.json'), dirty)
  const r3 = enforceArchiveReviewEvidence({ destDir: dir, evidence })
  assert.equal(r3.applied, true)
  assert.ok(r3.quarantinedTo, '迟到污染件必须隔离留痕')
  assert.equal(readFileSync(r3.quarantinedTo, 'utf8'), dirty, '隔离件保留迟到原文供审计')
  assert.equal(readFileSync(join(dir, 'review.json'), 'utf8'), confirmed, '归档 review.json 必须来自确认快照')
  // 已确认证据文件本体被篡改 → 同源重放回快照内容
  writeFileSync(join(dir, 'review-evidence.json'), '{"verdict":"FAIL","forged":true}')
  const r4 = enforceArchiveReviewEvidence({ destDir: dir, evidence })
  assert.equal(r4.applied, false)
  assert.equal(r4.evidenceReplayed, true)
  assert.equal(readFileSync(join(dir, 'review-evidence.json'), 'utf8'), confirmed)
  // 无证据（豁免/turbo/v2）→ 零行为
  const r5 = enforceArchiveReviewEvidence({ destDir: dir, evidence: null })
  assert.equal(r5.applied, false)
  assert.equal(r5.reason, 'no-evidence')
  rmSync(dir, { recursive: true, force: true })
})

/**
 * 真实 CLI 并发回归：独立写入线程等待 close-receipt（评审证据冻结点）出现后覆盖活动目录
 * review.json，归档链必须以已确认快照终裁——收据、binding、最终归档 review.json 同源。
 * 时序经 SILLYSPEC_TEST_ARCHIVE_HOLD_FILE 钩子确定性化（收据后、搬迁前等待 hold 文件）。
 */
async function runLateOverwriteScenario(change, makeDirty, { fault = null, docTracking = null } = {}) {
  const { s, dispatch } = reachReviewPassThenVisualBlock(change, docTracking ? { docTracking } : {})
  const confirmedRaw = readFileSync(join(s.changeDir, 'review.json'), 'utf8')
  assert.ok(existsSync(join(s.changeDir, 'review-evidence.json')), '登记必须固化已确认评审快照')
  assert.equal(readFileSync(join(s.changeDir, 'review-evidence.json'), 'utf8'), confirmedRaw, '快照必须与登记时同一次读取的 raw 一致')
  writeFileSync(join(s.changeDir, 'visual-evidence.md'), '# UI 证据\n\n页面对照截图与结论。\n')
  const holdFile = join(s.cwd, 'late-hold.lock')
  const child = spawn(process.execPath, [CLI, 'flow', 'done', '--change', change, '--acceptance', 'skip'], {
    cwd: s.cwd, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, SILLYSPEC_WATCHER: '0', SILLYSPEC_TEST_ARCHIVE_HOLD_FILE: holdFile, ...(fault ? { SILLYSPEC_TEST_FAULT_INJECT: fault } : {}) },
  })
  // 独立写入线程：close-receipt 出现（证据冻结）后立即覆盖活动目录评审文件
  const receiptPath = join(s.changeDir, 'close-receipt.md')
  await new Promise((resolve, reject) => {
    const t0 = Date.now()
    const poll = () => {
      if (existsSync(receiptPath)) {
        try { writeFileSync(join(s.changeDir, 'review.json'), makeDirty(confirmedRaw)); resolve() } catch (e) { reject(new Error(`迟到覆盖写入失败（活动目录已被搬迁？）：${e.message}`)) }
      } else if (Date.now() - t0 > 120000) reject(new Error('close-receipt 未出现'))
      else setTimeout(poll, 20)
    }
    poll()
  })
  writeFileSync(holdFile, 'go')
  const out = await new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => { stdout += d })
    child.stderr.on('data', (d) => { stderr += d })
    child.on('close', (code) => resolve({ code, stdout, stderr }))
  })
  return { s, dispatch, confirmedRaw, out }
}

function assertArchiveEvidenceConsistent(s, change, dispatch, confirmedRaw) {
  const archiveRoot = join(s.cwd, '.sillyspec', 'changes', 'archive')
  const archivedName = readdirSync(archiveRoot).find((n) => n.includes(change))
  assert.ok(archivedName, '冻结后迟到结果隔离不阻断归档')
  const archDir = join(archiveRoot, archivedName)
  assert.equal(readFileSync(join(archDir, 'review.json'), 'utf8'), confirmedRaw, '最终归档 review.json 必须来自同一份已确认快照')
  assert.equal(readFileSync(join(archDir, 'review-evidence.json'), 'utf8'), confirmedRaw, '归档快照文件与登记 raw 同源')
  const stArchived = readFlowState(archDir)
  assert.equal(stArchived.review_binding?.review_kind, 'real')
  assert.equal(stArchived.review_binding?.review_verdict, 'PASS')
  assert.equal(stArchived.review_binding?.review_sha256, sha256Lf(confirmedRaw), 'binding 摘要必须锚定确认快照')
  assert.equal(stArchived.review_binding?.dispatch_id, dispatch.id)
  assert.match(readFileSync(join(archDir, 'close-receipt.md'), 'utf8'), /独立评审.*PASS/, '收据评审结论来自确认快照')
  return archDir
}

test('E2E 并发：收据后旧派发 PASS 迟到覆盖，归档证据仍为已确认快照且迟到件隔离', async () => {
  const change = '2026-12-18-v3-e2e22'
  const dirtyRaw = passReviewJson(change, 'stale-dispatch-A')
  const { s, dispatch, confirmedRaw, out } = await runLateOverwriteScenario(change, () => dirtyRaw)
  assert.equal(out.code, 0, out.stdout + out.stderr)
  const archDir = assertArchiveEvidenceConsistent(s, change, dispatch, confirmedRaw)
  const late = readdirSync(archDir).find((f) => /^review\.json\.late-/.test(f))
  assert.ok(late, '迟到污染件必须隔离留痕（review.json.late-*）')
  assert.equal(readFileSync(join(archDir, late), 'utf8'), dirtyRaw)
  assert.equal(JSON.parse(readFileSync(join(archDir, late), 'utf8')).reviewDispatchId, 'stale-dispatch-A', '隔离件保留迟到原文供审计')
  s.cleanup()
})

test('E2E 并发：收据后无派发 ID 的 PASS 迟到覆盖，归档证据仍为已确认快照', async () => {
  const change = '2026-12-18-v3-e2e23'
  const dirtyRaw = passReviewJson(change)
  const { s, dispatch, confirmedRaw, out } = await runLateOverwriteScenario(change, () => dirtyRaw)
  assert.equal(out.code, 0, out.stdout + out.stderr)
  const archDir = assertArchiveEvidenceConsistent(s, change, dispatch, confirmedRaw)
  const late = readdirSync(archDir).find((f) => /^review\.json\.late-/.test(f))
  assert.ok(late, '无 ID 迟到件必须隔离留痕')
  s.cleanup()
})

test('E2E 并发：收据后 FAIL+开放 P1 迟到覆盖，收据/binding/归档 review.json 不被污染', async () => {
  const change = '2026-12-18-v3-e2e24'
  const dirtyRaw = JSON.stringify({ schemaVersion: 1, change, reviewer: 'late-writer', verdict: 'FAIL', findings: [{ severity: 'P1', title: '迟到注入的 P1', evidence: '并发窗口注入' }], reviewDispatchId: 'forged' }, null, 2)
  const { s, dispatch, confirmedRaw, out } = await runLateOverwriteScenario(change, () => dirtyRaw)
  assert.equal(out.code, 0, out.stdout + out.stderr)
  const archDir = assertArchiveEvidenceConsistent(s, change, dispatch, confirmedRaw)
  const archived = JSON.parse(readFileSync(join(archDir, 'review.json'), 'utf8'))
  assert.equal(archived.verdict, 'PASS')
  assert.equal((archived.findings || []).length, 0)
  const late = readdirSync(archDir).find((f) => /^review\.json\.late-/.test(f))
  assert.ok(late, 'FAIL 迟到件必须隔离留痕')
  assert.equal(JSON.parse(readFileSync(join(archDir, late), 'utf8')).verdict, 'FAIL')
  s.cleanup()
})

test('E2E 并发：收据后相同内容重复写入（正常对照），无隔离件且证据一致', async () => {
  const change = '2026-12-18-v3-e2e25'
  const { s, dispatch, confirmedRaw, out } = await runLateOverwriteScenario(change, (raw) => raw)
  assert.equal(out.code, 0, out.stdout + out.stderr)
  const archDir = assertArchiveEvidenceConsistent(s, change, dispatch, confirmedRaw)
  assert.equal(readdirSync(archDir).some((f) => /^review\.json\.late-/.test(f)), false, '相同内容重复写入不得产生隔离件')
  s.cleanup()
})

test('E2E 冻结前冲突阻断：登记后收据前覆盖 review.json，续跑阻断且不产生归档副作用', async () => {
  const change = '2026-12-18-v3-e2e26'
  const { s } = reachReviewPassThenVisualBlock(change)
  // 收据生成前（视觉门仍阻断 → 未到收据）：投递区被覆盖为 FAIL —— 冻结前冲突必须阻断
  writeFileSync(join(s.changeDir, 'review.json'), failReviewJson(change, 'forged', [{ severity: 'P1', title: '冻结前注入' }]))
  const d = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.notEqual(d.status, 0, '冻结前活动文件与快照分叉必须阻断')
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '冲突不得生成 close-receipt')
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive')), false, '冲突不得归档')
  s.cleanup()
})

/** 带故障注入的 CLI 调用（SILLYSPEC_TEST_FAULT_INJECT，生产零行为）。 */
function cliFault(s, args, fault) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: s.cwd, encoding: 'utf8', timeout: 180000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0', SILLYSPEC_TEST_FAULT_INJECT: fault },
  })
}

test('E2E 故障注入：收据（评审证据冻结点）写入失败必须阻断归档，零搬迁副作用', () => {
  const change = '2026-12-18-v3-e2e27'
  const { s } = reachReviewPassThenVisualBlock(change)
  writeFileSync(join(s.changeDir, 'visual-evidence.md'), '# UI 证据\n\n页面对照截图与结论。\n')
  const d1 = cliFault(s, ['flow', 'done', '--change', change, '--acceptance', 'skip'], 'receipt-write-eperm')
  assert.notEqual(d1.status, 0, 'v3 真实评审收据写失败必须阻断')
  assert.match(d1.stderr, /冻结点.*写入失败|写入失败.*阻断/)
  // 零副作用：未搬迁、未写冻结标记、评审证据与子步状态原样
  assert.equal(existsSync(join(s.cwd, '.sillyspec', 'changes', 'archive', change)), false, '收据失败不得搬迁')
  const st1 = readFlowState(s.changeDir)
  assert.equal(st1.review_evidence_frozen ?? null, null, '收据未落盘不得写冻结标记')
  assert.equal(st1.substeps?.review, 'done', '收据失败不失效已登记评审')
  assert.equal(existsSync(join(s.changeDir, 'review-evidence.json')), true, '快照原样保留')
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '失败收据不得残留在场')
  // 重入（无注入）→ 正常归档，冻结标记随收据落盘
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 0, d2.stdout + d2.stderr)
  const stArch = readFlowState(join(s.cwd, '.sillyspec', 'changes', 'archive', change))
  assert.ok(stArch.review_evidence_frozen?.sha256, '重入归档后冻结标记必须在案')
  assert.equal(stArch.review_evidence_frozen.sha256, stArch.review_binding.review_sha256, '冻结标记锚定确认快照摘要')
  s.cleanup()
})

test('E2E 故障注入：搬迁失败后重入保持冻结语义——收据不重写、快照不删、不因冻结后覆盖重派发', () => {
  const change = '2026-12-18-v3-e2e28'
  const { s, dispatch } = reachReviewPassThenVisualBlock(change)
  const confirmedRaw = readFileSync(join(s.changeDir, 'review.json'), 'utf8')
  writeFileSync(join(s.changeDir, 'visual-evidence.md'), '# UI 证据\n\n页面对照截图与结论。\n')
  const d1 = cliFault(s, ['flow', 'done', '--change', change, '--acceptance', 'skip'], 'archive-move-eperm')
  assert.notEqual(d1.status, 0, '搬迁失败必须非零退出')
  assert.match(d1.stderr, /移动变更目录/)
  // 冻结态持久化：收据 + 冻结标记 + 快照 + binding 全部落盘（重入不依赖进程内存）
  const st1 = readFlowState(s.changeDir)
  assert.ok(st1.review_evidence_frozen?.sha256, '收据落盘后冻结标记必须持久化')
  assert.equal(st1.review_evidence_frozen.sha256, sha256Lf(confirmedRaw))
  const receipt1 = existsSync(join(s.changeDir, 'close-receipt.md')) ? readFileSync(join(s.changeDir, 'close-receipt.md'), 'utf8') : null
  assert.ok(receipt1, '冻结收据必须在场')
  assert.equal(existsSync(join(s.changeDir, 'review-evidence.json')), true, '快照必须在场')
  // 搬迁失败期间投递面被并发覆盖（冻结后迟到）——重入不得误判为冻结前冲突
  writeFileSync(join(s.changeDir, 'review.json'), failReviewJson(change, dispatch.id, [{ severity: 'P1', title: '冻结后迟到覆盖' }]))
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 0, d2.stdout + d2.stderr)
  assert.doesNotMatch(d2.stdout + d2.stderr, /重新派发|重派发|评审结果不可复用/, '冻结后分叉不得失效评审/重新派发')
  const archDir = join(s.cwd, '.sillyspec', 'changes', 'archive', change)
  assert.equal(readFileSync(join(archDir, 'close-receipt.md'), 'utf8'), receipt1, '已冻结收据不得重写（含 generatedAt 逐字不变）')
  assert.equal(readFileSync(join(archDir, 'review.json'), 'utf8'), confirmedRaw, '归档 review.json 来自确认快照')
  assert.equal(readFileSync(join(archDir, 'review-evidence.json'), 'utf8'), confirmedRaw, '快照同源')
  const late = readdirSync(archDir).find((f) => /^review\.json\.late-/.test(f))
  assert.ok(late, '冻结后迟到覆盖必须隔离留痕')
  assert.equal(JSON.parse(readFileSync(join(archDir, late), 'utf8')).verdict, 'FAIL', '隔离件保留迟到原文')
  const stArch = readFlowState(archDir)
  assert.equal(stArch.review_binding?.dispatch_id, dispatch.id, '绑定派发不变（未重派发）')
  assert.equal(stArch.review_binding?.review_verdict, 'PASS')
  assert.equal(stArch.review_evidence_frozen?.sha256, sha256Lf(confirmedRaw))
  s.cleanup()
})

test('E2E 故障注入：终裁隔离失败必须阻断成功状态，重入从可信快照自动恢复终裁', async () => {
  const change = '2026-12-18-v3-e2e29'
  const dirtyRaw = JSON.stringify({ schemaVersion: 1, change, reviewer: 'late', verdict: 'FAIL', findings: [{ severity: 'P1', title: '迟到 P1' }], reviewDispatchId: 'forged' }, null, 2)
  const { s, confirmedRaw, out } = await runLateOverwriteScenario(change, () => dirtyRaw, { fault: 'late-quarantine-eperm' })
  assert.notEqual(out.code, 0, '终裁失败不得 exit 0 或标记归档完成')
  assert.match(out.stderr, /终裁失败/)
  assert.match(out.stderr, /自动恢复/, '阻断输出必须给出重入恢复指引')
  assert.doesNotMatch(out.stdout, /归档断点|flow done 完成/, '未宣告归档完成')
  // 已搬迁但终裁未完成：活动目录不在、归档目录在、archive 未标 done
  assert.equal(existsSync(s.changeDir), false, '搬迁已完成（活动目录已搬走）')
  const archDir = join(s.cwd, '.sillyspec', 'changes', 'archive', change)
  assert.ok(existsSync(archDir), '归档目录在场（待终裁可恢复态）')
  assert.notEqual(readFlowState(archDir).substeps?.archive, 'done', 'archive 不得标记 done')
  assert.equal(readFileSync(join(archDir, 'review.json'), 'utf8'), dirtyRaw, '隔离失败时污染件原样滞留（未宣告完成）')
  // 重入（无注入）：自动识别待终裁态，从归档目录可信快照继续终裁——无需人工搬回
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 0, d2.stdout + d2.stderr)
  assert.match(d2.stdout + d2.stderr, /终裁恢复|自动恢复/)
  assert.equal(readFileSync(join(archDir, 'review.json'), 'utf8'), confirmedRaw, '恢复终裁后归档 review.json 来自可信快照')
  const late = readdirSync(archDir).find((f) => /^review\.json\.late-/.test(f))
  assert.ok(late, '恢复轮隔离迟到件留痕')
  assert.equal(readFileSync(join(archDir, late), 'utf8'), dirtyRaw, '隔离件保留迟到原文')
  const stArch = readFlowState(archDir)
  assert.equal(stArch.substeps?.archive, 'done', '恢复完成后 archive 标 done')
  assert.equal(stArch.review_binding?.review_verdict, 'PASS')
  assert.equal(stArch.review_binding?.review_sha256, sha256Lf(confirmedRaw))
  s.cleanup()
})

test('E2E 故障注入：终裁重放失败同样阻断，重入恢复补齐缺失的归档 review.json', async () => {
  const change = '2026-12-18-v3-e2e30'
  const dirtyRaw = JSON.stringify({ schemaVersion: 1, change, reviewer: 'late', verdict: 'FAIL', findings: [{ severity: 'P1', title: '迟到 P1' }], reviewDispatchId: 'forged' }, null, 2)
  const { s, confirmedRaw, out } = await runLateOverwriteScenario(change, () => dirtyRaw, { fault: 'evidence-replay-eperm' })
  assert.notEqual(out.code, 0, '重放失败不得 exit 0')
  assert.match(out.stderr, /终裁失败/)
  const archDir = join(s.cwd, '.sillyspec', 'changes', 'archive', change)
  assert.equal(existsSync(join(archDir, 'review.json')), false, '隔离成功但重放失败：review.json 缺失待恢复')
  assert.notEqual(readFlowState(archDir).substeps?.archive, 'done', 'archive 未标 done')
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 0, d2.stdout + d2.stderr)
  assert.equal(readFileSync(join(archDir, 'review.json'), 'utf8'), confirmedRaw, '恢复轮从可信快照补齐归档 review.json')
  assert.ok(readdirSync(archDir).some((f) => /^review\.json\.late-/.test(f)), '首轮隔离的迟到件仍在留痕')
  assert.equal(readFlowState(archDir).substeps?.archive, 'done')
  s.cleanup()
})

test('E2E 新轮次重新冻结：搬迁失败后新提交触发重冻结重评，旧收据/旧冻结标记整体失效', () => {
  const change = '2026-12-18-v3-e2e31'
  const { s, dispatch } = reachReviewPassThenVisualBlock(change)
  const oldConfirmedRaw = readFileSync(join(s.changeDir, 'review.json'), 'utf8')
  writeFileSync(join(s.changeDir, 'visual-evidence.md'), '# UI 证据\n\n页面对照截图与结论。\n')
  // 首轮：收据冻结后搬迁失败（冻结态已落盘）
  const d1 = cliFault(s, ['flow', 'done', '--change', change, '--acceptance', 'skip'], 'archive-move-eperm')
  assert.notEqual(d1.status, 0)
  const oldPatchSha = JSON.parse(readFileSync(join(s.changeDir, 'change-patch.json'), 'utf8')).patchSha256
  const st1 = readFlowState(s.changeDir)
  assert.equal(st1.review_evidence_frozen?.sha256, sha256Lf(oldConfirmedRaw), '旧轮次冻结标记在案')
  const oldReceipt = readFileSync(join(s.changeDir, 'close-receipt.md'), 'utf8')
  assert.ok(oldReceipt.includes(String(oldPatchSha).slice(0, 12)), '旧收据引用旧冻结补丁摘要')
  // 新提交交付代码 → 重入：自动重冻结 + 评审隔离重评（新派发）——旧轮次冻结态必须整体失效
  writeFileSync(join(s.cwd, 'work.js'), 'const value = 99\n')
  s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `work (${change} task-01/02)`])
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 1, d2.stdout + d2.stderr)
  const st2 = readFlowState(s.changeDir)
  assert.equal(st2.review_evidence_frozen ?? null, null, '重冻结重评必须清除旧冻结标记')
  assert.equal(existsSync(join(s.changeDir, 'close-receipt.md')), false, '旧冻结收据不得沿用')
  assert.ok(readdirSync(s.changeDir).some((f) => /^close-receipt\.md\.superseded-/.test(f)), '旧收据隔离留痕')
  const newDispatch = st2.review_dispatch
  assert.ok(newDispatch?.id && newDispatch.id !== dispatch.id, '新冻结面必须产生新派发')
  // 新评审 PASS 登记 → 收口归档：收据/冻结标记/绑定/评审证据全部指向新轮次
  const newRaw = passReviewJson(change, newDispatch.id)
  writeFileSync(join(s.changeDir, 'review.json'), newRaw)
  const d3 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d3.status, 0, d3.stdout + d3.stderr)
  const archDir = join(s.cwd, '.sillyspec', 'changes', 'archive', change)
  const newPatchSha = JSON.parse(readFileSync(join(archDir, 'change-patch.json'), 'utf8')).patchSha256
  assert.notEqual(newPatchSha, oldPatchSha, '重冻结后补丁摘要必须更新')
  const receipt3 = readFileSync(join(archDir, 'close-receipt.md'), 'utf8')
  assert.notEqual(receipt3, oldReceipt, '归档收据必须是新轮次合成')
  assert.ok(receipt3.includes(String(newPatchSha).slice(0, 12)), '收据必须引用新冻结补丁摘要')
  const stArch = readFlowState(archDir)
  assert.equal(stArch.review_evidence_frozen?.sha256, sha256Lf(newRaw), '冻结标记锚定新评审摘要')
  assert.equal(stArch.review_evidence_frozen?.patch_sha256 ?? null, newPatchSha, '冻结标记锚定新补丁摘要')
  assert.equal(stArch.review_evidence_frozen?.dispatch_id, newDispatch.id)
  assert.equal(stArch.review_binding?.dispatch_id, newDispatch.id, '绑定指向新派发')
  assert.equal(readFileSync(join(archDir, 'review.json'), 'utf8'), newRaw, '归档评审证据为新轮次')
  s.cleanup()
})

test('E2E 恢复归档后 repo 模式暂存一致：补标 done 后暂存区与完成状态一致', async () => {
  const change = '2026-12-18-v3-e2e32'
  const dirtyRaw = JSON.stringify({ schemaVersion: 1, change, reviewer: 'late', verdict: 'FAIL', findings: [{ severity: 'P1', title: '迟到 P1' }], reviewDispatchId: 'forged' }, null, 2)
  const { s, confirmedRaw, out } = await runLateOverwriteScenario(change, () => dirtyRaw, { fault: 'late-quarantine-eperm', docTracking: 'repo' })
  assert.notEqual(out.code, 0, '终裁失败阻断')
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 0, d2.stdout + d2.stderr)
  const archDir = join(s.cwd, '.sillyspec', 'changes', 'archive', change)
  assert.equal(readFileSync(join(archDir, 'review.json'), 'utf8'), confirmedRaw)
  // 暂存区 flow-state 必须是补标后的完成态（不得停留在待终裁版本造成 AM 滞后）
  const staged = String(s.g(['show', `:.sillyspec/changes/archive/${change}/flow-state.yaml`]))
  assert.match(staged, /\n\s+archive: done/, '暂存区 flow-state 必须含 archive: done')
  assert.match(staged, /\n\s+events: done/, '暂存区 flow-state 必须含 events: done')
  assert.equal(staged, readFileSync(join(archDir, 'flow-state.yaml'), 'utf8'), '暂存内容必须与工作区完成态逐字一致（无 AM 滞后）')
  const unstaged = String(s.g(['diff', '--name-only', '--', `.sillyspec/changes/archive/${change}/flow-state.yaml`])).trim()
  assert.equal(unstaged, '', '工作区与暂存区必须一致（无未暂存修改）')
  s.cleanup()
})

test('E2E 恢复归档后 platform 模式语义保留：changes 面不入暂存', async () => {
  const change = '2026-12-18-v3-e2e33'
  const dirtyRaw = JSON.stringify({ schemaVersion: 1, change, reviewer: 'late', verdict: 'FAIL', findings: [{ severity: 'P1', title: '迟到 P1' }], reviewDispatchId: 'forged' }, null, 2)
  const { s, out } = await runLateOverwriteScenario(change, () => dirtyRaw, { fault: 'late-quarantine-eperm' })
  assert.notEqual(out.code, 0)
  const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
  assert.equal(d2.status, 0, d2.stdout + d2.stderr)
  const stagedList = String(s.g(['diff', '--cached', '--name-only']))
  assert.equal(stagedList.includes(`changes/archive/${change}/`), false, 'platform 模式恢复轮不得暂存 changes 面')
  s.cleanup()
})
