/**
 * micro-escalation-recovery.test.mjs — P0-5 变更 2026-12-30-micro-escalation-precheck-recovery
 * FR-04 升档恢复协议（scope 映射/参数重试/恢复命令一致/拒绝停止/幂等/证据复用与交付变化重验）
 * FR-05 验收矩阵（规则矩阵 + 计时与执行次数证据）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { escalateToV3, evaluateMicroEscalation } from '../src/flow-micro.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const cleanup = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* best-effort */ } }

const CHECK_CJS = [
  "const fs=require('node:fs');const cp=require('node:child_process');",
  "fs.appendFileSync('.sillyspec/hits.txt','hit\\n');",
  "const inj=process.env.P05_INJECT||'';",
  "if(inj==='weak-test'){fs.writeFileSync('test/demo.test.mjs',fs.readFileSync('test/demo.test.mjs','utf8')+\"\\ntest.skip('inj', () => {})\\n\");cp.execFileSync('git',['add','--','test/demo.test.mjs']);cp.execFileSync('git',['commit','-q','-m','inject weak test ('+process.env.P05_CHANGE+')']);}",
  "process.exit(0);",
].join('\n') + '\n'
const LOCAL_YAML = 'project:\n  type: generic\ntest_strategy: skip\nflow:\n  mode: thin\nchecks:\n  build:\n    command: "node check.cjs"\n    required: true\n'
const T = 'test/demo.test.mjs'

function makeRepo(tag) {
  const cwd = mkdtempSync(join(tmpdir(), `p05-rec-${tag}-`))
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
  git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't')
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/*\n!.sillyspec/local.yaml\n')
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), LOCAL_YAML)
  writeFileSync(join(cwd, 'check.cjs'), CHECK_CJS)
  mkdirSync(join(cwd, 'src'), { recursive: true }); mkdirSync(join(cwd, 'test'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 0\n')
  writeFileSync(join(cwd, 'src', 'b.js'), 'const b = 0\n')
  writeFileSync(join(cwd, 'test', 'demo.test.mjs'), "test('demo', () => {\n  expect(1).toBe(1)\n})\n")
  git('add', '-A'); git('commit', '-q', '-m', 'base')
  return { cwd, git }
}
function cli(cwd, args, env = {}) {
  const t0 = Date.now()
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 180_000, env: { ...process.env, SILLYSPEC_WATCHER: '0', ...env } })
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', wallMs: Date.now() - t0 }
}
const hits = (cwd) => { try { return readFileSync(join(cwd, '.sillyspec', 'hits.txt'), 'utf8').split('\n').filter((l) => l === 'hit').length } catch { return 0 } }
const readState = (cwd, change) => {
  const arch = join(cwd, '.sillyspec', 'changes', 'archive', change)
  const active = join(cwd, '.sillyspec', 'changes', change)
  const dir = existsSync(join(arch, 'flow-state.yaml')) ? arch : active
  const raw = existsSync(join(dir, 'flow-state.yaml')) ? readFileSync(join(dir, 'flow-state.yaml'), 'utf8') : ''
  return { dir, archived: existsSync(arch), st: raw ? (yaml.load(raw) || {}) : {}, raw }
}
function startMicro(cwd, change, scope) {
  const args = ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro（e2e fixture）', '--input', 'P0-5 恢复协议夹具\n\n成功标准：\n- 验证脚本通过', '--scope', scope.join(',')]
  const s = cli(cwd, args)
  assert.equal(s.status, 0, `flow start 失败：${s.stdout}\n${s.stderr}`)
}
function commitFiles(cwd, git, change, files, subject = 'fix: demo') {
  for (const [f, c] of Object.entries(files)) { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), c, 'utf8') }
  git('add', '--', ...Object.keys(files))
  git('commit', '-q', '-m', `${subject} (${change} task-01)`)
}
function writeV3Docs(cwd, change, files = ['src/a.js', T]) {
  const cd = join(cwd, '.sillyspec', 'changes', change)
  writeFileSync(join(cd, 'design.md'), [
    '---', 'author: t', '---', '# 设计记录', '## 做法概述', '升档恢复夹具：交付已在 micro 阶段完成，升档后仅补 v3 所需内容。',
    '## 风险自判', '全部不相关：e2e 夹具（纯测试面，无生产契约）',
    '## 文件变更清单', '| 操作 | 文件路径 | 说明 |', '|---|---|---|',
    ...files.map((f) => `| 修改 | ${f} | 夹具 |`), '',
  ].join('\n'), 'utf8')
  writeFileSync(join(cd, 'requirements.md'), '# 需求规格\n## 功能需求\n### FR-01: 夹具验证项\n- 行为规定：必须让验证脚本通过\n## 测试绑定\nFR-01: 不适用：e2e 夹具\n', 'utf8')
  const tp = join(cd, 'tasks.md')
  writeFileSync(tp, readFileSync(tp, 'utf8').replace(/^- \[ \] (task-\d+:.*)$/gm, '- [x] $1'), 'utf8')
}
/** 交付：正常业务改动 + 客观弱化测试（skip 标记）→ 前置升档；返回 flow done 结果 */
function escalateByPrecheck(cwd, git, change) {
  startMicro(cwd, change, ['src/a.js', T])
  commitFiles(cwd, git, change, {
    'src/a.js': 'const a = 1\n',
    [T]: "test('demo', () => {\n  expect(1).toBe(1)\n})\ntest.skip('w', () => {})\n",
  })
  const d = cli(cwd, ['flow', 'done', '--change', change])
  assert.notEqual(d.status, 0, '应前置升档')
  assert.equal(hits(cwd), 0, '前置升档零验证执行')
  return d
}

test('FR-04 升档恢复协议：scope 自动映射、原参数重试、恢复命令一致与证据复用', () => {
  const { cwd, git } = makeRepo('recov')
  const change = '2026-12-30-p05-recov'
  try {
    const d0 = escalateByPrecheck(cwd, git, change)
    const s0 = readState(cwd, change)
    const escAt = s0.st.escalation?.at
    assert.ok(escAt, 'escalation.at 在场')
    assert.ok(!('mode' in s0.st), 'mode 已删')
    for (const m of ['verify-drafts', '--user-confirmed', '--acceptance', 'flow reject --change']) {
      assert.ok((d0.stdout + d0.stderr).includes(m), `恢复路径含 ${m}`)
    }
    // 原命令重试：--scope 与 design 清单一致 → 说明并继续到未批准门（不再报「仅 micro」死路）
    const retry = cli(cwd, ['flow', 'done', '--change', change, '--scope', `src/a.js,${T}`, '--verify', 'node check.cjs'])
    assert.notEqual(retry.status, 0)
    assert.match(retry.stderr + retry.stdout, /已升档 v3：--scope 已自动映射为 design「文件变更清单」/)
    assert.doesNotMatch(retry.stderr, /仅 micro 极简变更通道/, '历史命令重试不得再报仅 micro 死路')
    assert.match(retry.stdout + retry.stderr, /未批准|spec 断点/)
    assert.equal(hits(cwd), 0, '未批准前不执行验证')
    assert.equal(readState(cwd, change).st.escalation.at, escAt, '重复调用不改写升档记录（幂等）')
    // 未批准态 --scope 含新增路径 → 自动并入 design 文件变更清单
    const merge = cli(cwd, ['flow', 'done', '--change', change, '--scope', `src/a.js,${T},src/b.js`])
    assert.notEqual(merge.status, 0)
    assert.match(merge.stdout + merge.stderr, /自动并入 design「文件变更清单」/)
    assert.match(readFileSync(join(readState(cwd, change).dir, 'design.md'), 'utf8'), /\|\s*修改\s*\|\s*src\/b\.js\s*\|/)
    // 恢复命令一致性：next / flow status 与 done 输出同一恢复路径（approve --user-confirmed）
    const nx = cli(cwd, ['next', '--change', change, '--json'])
    assert.equal(nx.status, 0, `${nx.stdout}\n${nx.stderr}`)
    let nxJson = null
    try { nxJson = JSON.parse(nx.stdout) } catch { nxJson = null }
    const nextText = `${nx.stdout}\n${nx.stderr}`
    assert.match(nextText, new RegExp(`flow approve --change ${change} --user-confirmed`), 'next 恢复路径含 --user-confirmed')
    if (nxJson) {
      assert.match(String(nxJson.resume_command || JSON.stringify(nxJson)), new RegExp(`flow approve --change ${change} --user-confirmed`))
    }
    const stt = cli(cwd, ['flow', 'status', '--change', change])
    assert.equal(stt.status, 0, `${stt.stdout}\n${stt.stderr}`)
    assert.match(stt.stdout + stt.stderr, new RegExp(`flow approve --change ${change} --user-confirmed`), 'status 与 next 同一恢复命令')
    // 补 v3 所需内容 → 用户确认批准 → 验收选择收口（--verify 原参数继续可用）
    writeV3Docs(cwd, change, ['src/a.js', T])
    const ap = cli(cwd, ['flow', 'approve', '--change', change, '--user-confirmed'])
    assert.equal(ap.status, 0, `approve 应通过：${ap.stdout}\n${ap.stderr}`)
    const sAp = readState(cwd, change)
    assert.deepEqual(sAp.st.micro_anchor?.scope, ['src/a.js', T], 'micro_anchor 原范围保留')
    assert.equal(sAp.st.escalation?.at, escAt, '升档记录保留')
    const done = cli(cwd, ['flow', 'done', '--change', change, '--acceptance', 'skip', '--verify', 'node check.cjs'])
    assert.equal(done.status, 0, `升档后收口应成功：${done.stdout}\n${done.stderr}`)
    assert.equal(hits(cwd), 1, '升档后按统一验证计划执行一次验证')
    assert.equal(readState(cwd, change).archived, true, '归档成功')
    console.log(`[P0-5 恢复协议度量] precheckHits=0 postHits=${hits(cwd)} retryWallMs=${retry.wallMs}`)
  } finally { cleanup(cwd) }
})

test('FR-04 拒绝升档停止与重复重入幂等', async () => {
  const { cwd, git } = makeRepo('reject')
  const change = '2026-12-30-p05-reject'
  try {
    const d0 = escalateByPrecheck(cwd, git, change)
    const s0 = readState(cwd, change)
    const escAt = s0.st.escalation.at
    const reasons0 = [...(s0.st.escalation.reasons || [])]
    // 重复调用：再次 flow done 同命令 → 相同阻断、不改写升档记录、不重复执行验证
    const d1 = cli(cwd, ['flow', 'done', '--change', change])
    assert.notEqual(d1.status, 0)
    assert.equal(hits(cwd), 0)
    const s1 = readState(cwd, change)
    assert.equal(s1.st.escalation.at, escAt, '二次调用不改写 escalated_from_micro/escalation.at')
    assert.deepEqual(s1.st.escalation.reasons, reasons0, '升档 reasons 不被覆盖')
    assert.equal((d0.stdout + d0.stderr).includes('恢复路径'), (d1.stdout + d1.stderr).includes('恢复路径'), '重入输出稳定（同恢复路径）')
    // 幂等单元：escalateToV3 二次调用 already:true，不改写、不重建文档
    const r2 = await escalateToV3({ changeDir: s0.dir, runtimeRoot: join(cwd, '.sillyspec', '.runtime'), change })
    assert.equal(r2.already, true)
    assert.equal(r2.at, escAt)
    // 用户拒绝升档 → 停止，不归档，不伪造同意
    const rj = cli(cwd, ['flow', 'reject', '--change', change, '--reason', '用户拒绝升档：不接受为改文案升档'])
    assert.equal(rj.status, 0, `${rj.stdout}\n${rj.stderr}`)
    const sRej = readState(cwd, change)
    assert.equal(sRej.st.spec_rejected, true)
    assert.equal(sRej.st.spec_approved, false)
    assert.equal(sRej.archived, false)
    const dAfter = cli(cwd, ['flow', 'done', '--change', change])
    assert.notEqual(dAfter.status, 0, '拒绝后 flow done 保持阻断')
    assert.equal(readState(cwd, change).archived, false, '不得自动归档')
    assert.equal(readState(cwd, change).st.spec_approved, false, '不得伪造同意')
    const nx = cli(cwd, ['next', '--change', change])
    assert.match(nx.stdout + nx.stderr, /拒绝|已停止/, 'next 指明已拒绝/停止')
  } finally { cleanup(cwd) }
})

test('FR-04 升档后证据复用与交付变化重验', async () => {
  // 场景 A：升档时已有有效验证证据（代码未变）→ 升档后 v3 复用 verify_plan（五条件）不重跑
  // 构造：真实 micro 收口跑到 ledger+patch（归档移动故障注入停住）→ 以同一 escalateToV3 入口登记升档
  // （等价于「最终冻结复核升档且证据仍有效」形态）→ 补 v3 文档 → 用户确认 → v3 收口复用证据。
  const a = makeRepo('reuse')
  const changeA = '2026-12-30-p05-reuse'
  try {
    startMicro(a.cwd, changeA, ['src/a.js', T])
    commitFiles(a.cwd, a.git, changeA, { 'src/a.js': 'const a = 1\n' })
    const d = cli(a.cwd, ['flow', 'done', '--change', changeA], { SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
    assert.notEqual(d.status, 0, '注入归档移动失败中断')
    assert.equal(hits(a.cwd), 1, 'ledger 执行 1 次且证据落盘')
    const s0 = readState(a.cwd, changeA)
    assert.equal(s0.st.substeps?.ledger, 'done')
    assert.ok(Array.isArray(s0.st.verify_plan?.items) && s0.st.verify_plan.items.length > 0, 'verify_plan 在场')
    await escalateToV3({
      changeDir: s0.dir, runtimeRoot: join(a.cwd, '.sillyspec', '.runtime'), change: changeA,
      reasons: ['touches_test_files'],
      escalation: { stage: 'final', findings: [{ rule: 'test-asserts-decrease', type: 'test_weakening', decision: 'user-confirm', files: [T], evidence: ['断言行 2 → 1'], reason: '断言净减' }] },
    })
    writeV3Docs(a.cwd, changeA, ['src/a.js', T])
    const ap = cli(a.cwd, ['flow', 'approve', '--change', changeA, '--user-confirmed'])
    assert.equal(ap.status, 0, `${ap.stdout}\n${ap.stderr}`)
    const done = cli(a.cwd, ['flow', 'done', '--change', changeA, '--acceptance', 'skip'])
    assert.match(done.stdout + done.stderr, /升档后复用既有验证证据|五条件/)
    assert.equal(hits(a.cwd), 1, '升档切换流程后有效证据复用不重跑（hits 仍为 1）')
  } finally { cleanup(a.cwd) }
  // 场景 B：升档后再次修改交付内容 → 证据失效重验（hits 递增）
  const b = makeRepo('change')
  const changeB = '2026-12-30-p05-change'
  try {
    startMicro(b.cwd, changeB, ['src/a.js', T])
    commitFiles(b.cwd, b.git, changeB, { 'src/a.js': 'const a = 1\n', [T]: "test('demo', () => {\n  expect(1).toBe(2)\n})\n" })
    const d = cli(b.cwd, ['flow', 'done', '--change', changeB], { SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
    assert.notEqual(d.status, 0, '注入归档移动失败中断')
    assert.equal(hits(b.cwd), 1, 'ledger 执行 1 次')
    const s0 = readState(b.cwd, changeB)
    await escalateToV3({
      changeDir: s0.dir, runtimeRoot: join(b.cwd, '.sillyspec', '.runtime'), change: changeB,
      reasons: ['touches_test_files'],
      escalation: { stage: 'final', findings: [{ rule: 'test-skip-marker', type: 'test_weakening', decision: 'auto', files: [T], evidence: ['+ test.skip'], reason: '弱化标记' }] },
    })
    writeV3Docs(b.cwd, changeB, ['src/a.js', T])
    const ap = cli(b.cwd, ['flow', 'approve', '--change', changeB, '--user-confirmed'])
    assert.equal(ap.status, 0, `${ap.stdout}\n${ap.stderr}`)
    // 批准后交付内容再次修改（新提交）→ 必须重新核验
    commitFiles(b.cwd, b.git, changeB, { 'src/a.js': 'const a = 9\n' }, 'fix: late change')
    const d2 = cli(b.cwd, ['flow', 'done', '--change', changeB, '--acceptance', 'skip'])
    assert.equal(hits(b.cwd), 2, '升档后修改交付 → 证据失效重新执行验证（hits 2）')
    assert.match(d2.stdout + d2.stderr, /升档后验证证据失效|meta_drift/)
  } finally { cleanup(b.cwd) }
})

test('FR-05 验收矩阵：计时与执行次数证据', () => {
  // 规则矩阵（单元级，覆盖 同步改断言/断言净减含义变化/真实弱化/改 lint 豁免/越界/公共接口/内部实现）
  const seg = (p, body) => `diff --git a/${p} b/${p}\nindex 1..2 100644\n--- a/${p}\n+++ b/${p}\n${body}`
  const matrix = [
    ['同步更新模板文案断言（改断言值，无净减）', { patchText: seg(T, '@@ -1 +1 @@\n-  expect(1).toBe(1)\n+  expect(1).toBe(2)\n'), frozenFiles: [T], scope: [T] }, 'stay-micro'],
    ['断言数量减少但含义变化（删 2 加 1）', { patchText: seg(T, '@@ -1,2 +1 @@\n-  assert.match(a, /verify 已退役/)\n-  assert.match(b, /x/)\n+  assert.match(a, /no-verify/)\n'), frozenFiles: [T], scope: [T] }, 'user-confirm'],
    ['真实弱化测试（skip 标记）', { patchText: seg(T, '@@ -1,0 +2 @@\n+  it.skip("x", () => {})\n'), frozenFiles: [T], scope: [T] }, 'auto'],
    ['修改 lint 豁免（eslint-disable）', { patchText: seg('src/a.js', '@@ -1,0 +2 @@\n+// eslint-disable-next-line no-eval\n'), frozenFiles: ['src/a.js'], scope: ['src/a.js'] }, 'auto'],
    ['交付范围越界', { patchText: seg('src/b.js', '@@ -1 +1 @@\n+const b = 1\n'), frozenFiles: ['src/b.js'], scope: ['src/a.js'] }, 'auto'],
    ['公共接口变更（新增 export）', { patchText: seg('src/a.js', '@@ -1,0 +2 @@\n+export const api = 1\n'), frozenFiles: ['src/a.js'], scope: ['src/a.js'] }, 'auto'],
    ['内部辅助函数变化（function 非导出）', { patchText: seg('src/a.js', '@@ -1,0 +2 @@\n+function helper() {}\n'), frozenFiles: ['src/a.js'], scope: ['src/a.js'] }, 'stay-micro'],
  ]
  const rowsOut = []
  for (const [name, input, expected] of matrix) {
    const ev = evaluateMicroEscalation(input)
    if (expected === 'stay-micro') assert.equal(ev.escalate, false, `${name} 不应升档：${JSON.stringify(ev.reasons)}`)
    if (expected === 'auto') {
      assert.equal(ev.escalate, true, `${name} 应升档`)
      assert.ok(ev.findings.some((f) => f.decision === 'auto'))
    }
    if (expected === 'user-confirm') {
      assert.equal(ev.escalate, true, `${name} 应升档交用户判断`)
      assert.ok(ev.findings.some((f) => f.decision === 'user-confirm'), '归 user-confirm 且带证据')
    }
    rowsOut.push(`| ${name} | ${expected} | ${ev.escalate ? ev.reasons.join('+') : '—'} |`)
  }
  // 实测锚点：正常低风险 micro（验证执行 1 次、累计 2 次调用）vs 前置升档（hits=0、无 patch、计时）
  const normal = makeRepo('mx-ok')
  const c1 = '2026-12-30-p05-mx-ok'
  let normalWall = null
  try {
    let calls = 0
    const run = (args) => { calls++; return cli(normal.cwd, args) }
    const s = run(['flow', 'start', '--micro', '--change', c1, '--authorized', '走 micro（e2e fixture）', '--input', 'P0-5 矩阵正常夹具\n\n成功标准：\n- 验证脚本通过', '--scope', 'src/a.js'])
    assert.equal(s.status, 0)
    commitFiles(normal.cwd, normal.git, c1, { 'src/a.js': 'const a = 1\n' })
    const d = run(['flow', 'done', '--change', c1])
    assert.equal(d.status, 0, `${d.stdout}\n${d.stderr}`)
    normalWall = d.wallMs
    assert.equal(calls, 2, '正常低风险 micro 协议调用恰 2 次')
    assert.equal(hits(normal.cwd), 1, '正常 micro 验证执行 1 次')
    rowsOut.push(`| 正常低风险 micro（e2e） | stay-micro | hits=1 wallMs=${d.wallMs} calls=${calls} |`)
  } finally { cleanup(normal.cwd) }
  const pre = makeRepo('mx-pre')
  const c2 = '2026-12-30-p05-mx-pre'
  try {
    startMicro(pre.cwd, c2, ['src/a.js', T])
    commitFiles(pre.cwd, pre.git, c2, { 'src/a.js': 'const a = 1\n', [T]: "test('demo', () => {\n  expect(1).toBe(1)\n})\ntest.skip('w', () => {})\n" })
    const d = cli(pre.cwd, ['flow', 'done', '--change', c2])
    assert.notEqual(d.status, 0)
    const s = readState(pre.cwd, c2)
    assert.equal(hits(pre.cwd), 0, '前置升档零验证执行')
    assert.equal(existsSync(join(s.dir, 'change.patch')), false, '前置升档不冻结 patch')
    assert.equal(s.st.escalation.stage, 'precheck')
    rowsOut.push(`| 高风险在昂贵实测前出现（e2e） | precheck-escalate | hits=0 wallMs=${d.wallMs} patch=false |`)
    assert.ok(Number.isFinite(normalWall))
    console.log('\n[P0-5 验收矩阵]\n| 场景 | 期望 | 实测 |\n|---|---|---|\n' + rowsOut.join('\n'))
  } finally { cleanup(pre.cwd) }
})
