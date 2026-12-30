/**
 * hunk 归属门并行降噪回归（2026-12-30-micro-contract-and-hunk-noise FR-04/05/06）。
 *
 * 真实临时 git 仓 + resolveChangeOwnership 快照：
 *   1) 纯他侧提交 + 他侧声明 → 不再重复报跨变更竞争；纯他侧叠加他侧 WIP → foreignWip 信息桶（不报 ⚠️ 残留）；
 *   2) 他侧提交叠加本变更 WIP（ownership working own 锚点）→ 混合 + 残留仍报警；声明面内他侧脏文件仍报；
 *      同文件不同 hunk 混合 / 真正跨变更竞争保留且不重复列；
 *   3) 无 ownership / degraded 证据 → 保留旧口径（不降噪、不误放行）；
 *   4) 汇总口径（提交窗口互斥分桶）、warn 聚合 / verbose 全量、无重复图标、result 字段兼容、
 *      hunk-gate-report.json 落盘完整明细。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { runHunkAttributionGate, renderHunkAttributionLines } from '../src/hunk-attribution.js'
import { resolveChangeOwnership } from '../src/change-ownership.js'
import * as wc from '../src/write-claims.js'

delete process.env.CLAUDE_CODE_SESSION_ID
delete process.env.SILLYSPEC_SESSION_ID

const CHANGE = '2026-12-30-own-change'
const OTHER = '2026-12-30-other-active'
const OTHER2 = '2026-12-30-other-archived'

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout
}

function makeRepo(prefix, files) {
  const cwd = mkdtempSync(join(tmpdir(), prefix))
  git(cwd, ['init', '-q'])
  for (const [k, v] of [['user.email', 't@t.local'], ['user.name', 't'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) git(cwd, ['config', k, v])
  mkdirSync(join(cwd, 'src'), { recursive: true })
  for (const [p, content] of Object.entries(files)) writeFileSync(join(cwd, p), content)
  git(cwd, ['add', '.'])
  git(cwd, ['commit', '-q', '-m', 'base'])
  const base = git(cwd, ['rev-parse', 'HEAD']).trim()
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  return { cwd, specBase, base }
}

function setupChange(specBase, name, { baseline, declared = [] }) {
  const dir = join(specBase, 'changes', name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${baseline}\n`)
  if (declared.length > 0) {
    const rows = declared.map((p) => `| 修改 | ${p} | 声明 |`).join('\n')
    writeFileSync(join(dir, 'design.md'), `# 设计\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n${rows}\n`)
  }
  return dir
}

function commitFile(cwd, path, content, message) {
  writeFileSync(join(cwd, path), content)
  git(cwd, ['add', '--', path])
  git(cwd, ['commit', '-q', '-m', message])
  return git(cwd, ['rev-parse', 'HEAD']).trim()
}

function makeClaim(specBase, { sessionId = 's1', change = null, path, preText, postText, toolUseId = 't1' }) {
  const changed = wc.computeChangedAnchors(preText, postText, path)
  const claim = {
    claimId: wc.makeClaimId({ sessionId, toolUseId, path, postHash: wc.sha256Text(postText) }),
    ts: 1, sessionId, toolUseId, path, preHash: wc.sha256Text(preText), postHash: wc.sha256Text(postText),
    verified: true, change, degraded: changed.degraded === true, positionAmbiguous: changed.positionAmbiguous === true,
    anchors: [...changed.addedAnchors, ...changed.removedAnchors],
  }
  assert.equal(wc.appendWriteClaim(specBase, claim), true)
  return claim
}

const gitFn = (cwd, args) => git(cwd, args)
const lines30 = () => Array.from({ length: 30 }, (_, i) => `l${i + 1}`)
const replaceLine = (lines, no, text) => { const out = [...lines]; out[no - 1] = text; return out }
const text = (lines) => lines.join('\n') + '\n'
const cleanup = (dir) => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ } }

/** 无重复图标：每行恰有一个行首图标，正文不再出现 ℹ️/⚠️/✅/❌。 */
function assertNoDupIcons(lines) {
  for (const l of lines) {
    assert.match(l, /^- (?:ℹ️|⚠️|✅|❌) /, `渲染行应带单个行首图标：${l}`)
    const body = l.slice(2)
    assert.equal(/[ℹ️⚠️✅❌]/.test(body.replace(/^(?:ℹ️|⚠️|✅|❌) /, '')), false, `正文不得重复图标：${l}`)
  }
}

test('纯他侧提交不再重复报跨变更竞争；纯他侧叠加他侧 WIP 归他侧在途信息桶', async () => {
  const sc = makeRepo('p07-noise-1-', { 'src/a.js': 'a1\na2\na3\n', 'src/f.js': 'f1\nf2\nf3\n', 'src/g.js': 'g1\ng2\n' })
  try {
    setupChange(sc.specBase, CHANGE, { baseline: sc.base, declared: ['src/a.js'] })
    setupChange(sc.specBase, OTHER, { baseline: sc.base, declared: ['src/f.js', 'src/g.js'] })
    commitFile(sc.cwd, 'src/a.js', 'a1\na2-own\na3\n', `feat: own (${CHANGE} task-01)`)
    commitFile(sc.cwd, 'src/f.js', 'f1\nf2-other\nf3\n', `feat: other (${OTHER} task-01)`)
    commitFile(sc.cwd, 'src/g.js', 'g1\ng2-other\n', `feat: other2 (${OTHER2} task-01)`)
    const snapshot = await resolveChangeOwnership({ cwd: sc.cwd, specBase: sc.specBase, change: CHANGE, sessionId: 's1' })
    // 并发 WIP：f.js 被他会话修改（未提交）；a.js 本变更在途修改
    writeFileSync(join(sc.cwd, 'src/f.js'), 'f1\nf2-other\nf3\nf4-other-wip\n')
    writeFileSync(join(sc.cwd, 'src/a.js'), 'a1\na2-own\na3\na4-own-wip\n')

    const r = await runHunkAttributionGate({
      cwd: sc.cwd, specBase: sc.specBase, changeName: CHANGE, baselineCommit: sc.base,
      committedFiles: ['src/a.js', 'src/f.js', 'src/g.js'], gitFn, gate: 'warn', ownership: snapshot,
    })
    assert.deepEqual(r.foreignByCommit.map((x) => x.file).sort(), ['src/f.js', 'src/g.js'], '两纯他侧文件判他侧归因')
    assert.deepEqual(r.contended, [], '纯他侧不再重复报跨变更竞争')
    assert.deepEqual(r.residue.map((x) => x.file), ['src/a.js'], '仅本变更声明面文件报在途残留')
    assert.deepEqual(r.foreignWip.map((x) => x.file), ['src/f.js'], '纯他侧叠加他侧 WIP 归 foreignWip 信息桶')
    assert.equal(r.ok, true)
    assert.deepEqual(r.summary, {
      windowFace: 3, declaredFace: true, declaredOwn: 1, foreign: 2, mixed: 0,
      unattributed: 0, contended: 0, residue: 1, foreignWip: 1,
    })
    const lines = renderHunkAttributionLines(r)
    assertNoDupIcons(lines)
    assert.ok(lines[0].includes('提交窗口（baseline..HEAD）3 个文件：本变更声明面归因 1、他侧归因 2、同文件混合 0、未归因 0'), lines[0])
    assert.equal(lines.some((l) => l.includes('跨变更竞争：`src/f.js`')), false, '不得把纯他侧报成跨变更竞争')
    assert.equal(lines.some((l) => l.includes('在途残留：`src/f.js`')), false, '不得把纯他侧 WIP 报成本变更在途残留')
    assert.ok(lines.some((l) => l.includes('他侧在途 WIP：1 个') && l.includes('src/f.js')), '他侧在途 WIP 信息桶')
    assert.ok(lines.some((l) => l.includes('在途残留：`src/a.js`')), '本变更在途残留保留')
    // 完整明细落盘（warn 聚合外的查询面）
    const reportPath = join(sc.specBase, 'changes', CHANGE, 'hunk-gate-report.json')
    assert.equal(existsSync(reportPath), true, 'hunk-gate-report.json 应落盘')
    const report = JSON.parse(readFileSync(reportPath, 'utf8'))
    assert.deepEqual(report.foreignByCommit.map((x) => x.file).sort(), ['src/f.js', 'src/g.js'])
    assert.deepEqual(report.foreignWip.map((x) => x.file), ['src/f.js'])
    assert.equal(report.summary.windowFace, 3)
  } finally { cleanup(sc.cwd) }
})

test('他侧提交叠加本变更 WIP 与本变更声明面/混合文件仍报在途残留；真正竞争保留', async () => {
  const sc = makeRepo('p07-noise-2-', {
    'src/a.js': 'a1\na2\n', 'src/f.js': 'f1\nf2\nf3\n', 'src/m.js': text(lines30()),
    'src/c.js': 'c1\nc2\n', 'src/d.js': 'd1\nd2\n',
  })
  try {
    setupChange(sc.specBase, CHANGE, { baseline: sc.base, declared: ['src/a.js', 'src/f.js', 'src/m.js', 'src/c.js', 'src/d.js'] })
    setupChange(sc.specBase, OTHER, { baseline: sc.base, declared: ['src/c.js', 'src/m.js'] })
    commitFile(sc.cwd, 'src/a.js', 'a1\na2-own\n', `feat: own (${CHANGE} task-01)`)
    commitFile(sc.cwd, 'src/f.js', 'f1\nf2-other\nf3\n', `feat: other (${OTHER} task-01)`)
    // 同文件不同 hunk：m.js 第 3 行 own、第 25 行 other
    commitFile(sc.cwd, 'src/m.js', text(replaceLine(lines30(), 3, 'own-line')), `feat: own hunk (${CHANGE} task-01)`)
    commitFile(sc.cwd, 'src/m.js', text(replaceLine(replaceLine(lines30(), 3, 'own-line'), 25, 'other-line')), `feat: other hunk (${OTHER} task-02)`)
    commitFile(sc.cwd, 'src/c.js', 'c1\nc2-own\n', `feat: own (${CHANGE} task-01)`)
    commitFile(sc.cwd, 'src/d.js', 'd1\nd2-other\n', `feat: other (${OTHER} task-02)`)
    // 他侧提交叠加本变更未提交修改：f.js 工作树改动带本变更 verified claim（ownership working own 锚点）
    const fPre = 'f1\nf2-other\nf3\n'
    const fPost = 'f1\nf2-other\nf3\nf4-own-wip\n'
    writeFileSync(join(sc.cwd, 'src/f.js'), fPost)
    makeClaim(sc.specBase, { sessionId: 's1', change: CHANGE, path: 'src/f.js', preText: fPre, postText: fPost })
    // 本变更声明面内他侧脏文件（d.js）：声明面内 → 仍报在途残留
    writeFileSync(join(sc.cwd, 'src/d.js'), 'd1\nd2-other\nd3-wip\n')
    writeFileSync(join(sc.cwd, 'src/a.js'), 'a1\na2-own\na3-own-wip\n')

    const snapshot = await resolveChangeOwnership({ cwd: sc.cwd, specBase: sc.specBase, change: CHANGE, sessionId: 's1' })
    const committed = ['src/a.js', 'src/f.js', 'src/m.js', 'src/c.js', 'src/d.js']
    const r = await runHunkAttributionGate({
      cwd: sc.cwd, specBase: sc.specBase, changeName: CHANGE, baselineCommit: sc.base,
      committedFiles: committed, gitFn, gate: 'warn', ownership: snapshot,
    })
    const contendedFiles = r.contended.map((c) => c.file).sort()
    assert.deepEqual(contendedFiles, ['src/c.js', 'src/f.js', 'src/m.js'], '混合（f/m）+ 真正竞争（c）保留')
    assert.equal(r.contended.filter((c) => c.file === 'src/m.js').length, 1, '混合文件不重复列入竞争')
    assert.equal(r.contended.find((c) => c.file === 'src/f.js').byOwnership, true, '他侧提交叠加本变更 WIP 判 ownership 混合')
    assert.equal(r.contended.find((c) => c.file === 'src/c.js').byOwnership, undefined, '真正跨变更竞争保留非 ownership 形态')
    assert.deepEqual(r.contended.find((c) => c.file === 'src/c.js').by, [OTHER])
    const foreignFiles = r.foreignByCommit.map((x) => x.file)
    assert.deepEqual(foreignFiles, ['src/d.js'], '声明面内纯他侧仍判他侧归因（declared:true）')
    assert.equal(r.foreignByCommit[0].declared, true)
    assert.deepEqual(r.residue.map((x) => x.file).sort(), ['src/a.js', 'src/d.js', 'src/f.js'], '本变更声明面/他侧提交叠加本变更 WIP 仍报残留')
    assert.deepEqual(r.foreignWip, [], '本变更 WIP 不明不降级为 foreignWip')
    assert.equal(r.ok, false)
    assert.deepEqual(r.summary, {
      windowFace: 5, declaredFace: true, declaredOwn: 2, foreign: 1, mixed: 2,
      unattributed: 0, contended: 1, residue: 3, foreignWip: 0,
    })
    const lines = renderHunkAttributionLines(r)
    assertNoDupIcons(lines)
    assert.ok(lines.some((l) => l.includes('在途残留：`src/f.js`')), '他侧提交+本变更 WIP 仍报残留')
  } finally { cleanup(sc.cwd) }
})

test('无法归因与证据缺失（无 ownership / degraded）保持旧口径', async () => {
  const sc = makeRepo('p07-noise-3-', { 'src/a.js': 'a1\na2\n', 'src/f.js': 'f1\nf2\nf3\n', 'src/u.js': 'u1\nu2\n' })
  try {
    setupChange(sc.specBase, CHANGE, { baseline: sc.base, declared: ['src/a.js'] })
    setupChange(sc.specBase, OTHER, { baseline: sc.base, declared: ['src/f.js', 'src/u.js'] })
    commitFile(sc.cwd, 'src/a.js', 'a1\na2-own\n', `feat: own (${CHANGE} task-01)`)
    commitFile(sc.cwd, 'src/f.js', 'f1\nf2-other\nf3\n', `feat: other (${OTHER} task-01)`)
    // u.js 由本变更提交（带 task token）但未声明 → 未归因；他侧也声明它 → 真正竞争
    commitFile(sc.cwd, 'src/u.js', 'u1\nu2-own\n', `feat: own undelcared (${CHANGE} task-01)`)
    writeFileSync(join(sc.cwd, 'src/f.js'), 'f1\nf2-other\nf3\nf4-wip\n')
    writeFileSync(join(sc.cwd, 'src/a.js'), 'a1\na2-own\na3-wip\n')
    const committed = ['src/a.js', 'src/f.js', 'src/u.js']

    // A) 无 ownership：他侧 WIP 仍按旧口径报 ⚠️ 在途残留（不降噪）；未归因/真正竞争保留
    const legacy = await runHunkAttributionGate({
      cwd: sc.cwd, specBase: sc.specBase, changeName: CHANGE, baselineCommit: sc.base,
      committedFiles: committed, gitFn, gate: 'warn',
    })
    assert.deepEqual(legacy.foreignByCommit.map((x) => x.file), ['src/f.js'], '提交事实他侧归因')
    assert.deepEqual(legacy.unattributed.map((x) => x.file), ['src/u.js'], 'token 提交未声明保持未归因')
    assert.deepEqual(legacy.contended.map((x) => x.file), ['src/u.js'], '未归因文件仍报真正竞争')
    assert.deepEqual(legacy.residue.map((x) => x.file).sort(), ['src/a.js', 'src/f.js'], '无 ownership 时旧口径残留保留')
    assert.deepEqual(legacy.foreignWip, [])
    assert.equal(legacy.ok, false)
    assert.deepEqual(legacy.summary, {
      windowFace: 3, declaredFace: true, declaredOwn: 1, foreign: 1, mixed: 0,
      unattributed: 1, contended: 1, residue: 2, foreignWip: 0,
    })

    // B) degraded ownership：证据不完整 → 不降级为 foreignWip，仍 ⚠️ 在途残留
    const snapshot = await resolveChangeOwnership({ cwd: sc.cwd, specBase: sc.specBase, change: CHANGE, sessionId: 's1' })
    const degradedSnap = { ...snapshot, files: snapshot.files.map((f) => (f.path === 'src/f.js' ? { ...f, degraded: true } : f)) }
    const deg = await runHunkAttributionGate({
      cwd: sc.cwd, specBase: sc.specBase, changeName: CHANGE, baselineCommit: sc.base,
      committedFiles: committed, gitFn, gate: 'warn', ownership: degradedSnap,
    })
    assert.ok(deg.foreignByCommit.some((x) => x.file === 'src/f.js'), 'degraded 文件回退提交事实他侧归因')
    assert.ok(deg.residue.some((x) => x.file === 'src/f.js'), 'degraded 证据不完整 → 保留 ⚠️ 在途残留')
    assert.deepEqual(deg.foreignWip, [], 'degraded 不降级')

    // C) 切分不可得（非法基线 → 归属切分 null）：全量未归因不放宽
    const broken = await runHunkAttributionGate({
      cwd: sc.cwd, specBase: sc.specBase, changeName: CHANGE,
      baselineCommit: '0000000000000000000000000000000000000000',
      committedFiles: ['src/u.js'], gitFn: () => { throw new Error('不应触达') }, gate: 'warn',
    })
    assert.deepEqual(broken.unattributed.map((x) => x.file), ['src/u.js'])
    assert.deepEqual(broken.foreignByCommit, [])
  } finally { cleanup(sc.cwd) }
})

test('汇总口径准确、warn 默认聚合、verbose/error 全量展开、无重复图标、result 兼容字段', async () => {
  const files = { 'src/a.js': 'a1\na2\n' }
  for (let i = 1; i <= 5; i++) files[`src/f${i}.js`] = `f${i}-1\nf${i}-2\n`
  const sc = makeRepo('p07-noise-4-', files)
  try {
    setupChange(sc.specBase, CHANGE, { baseline: sc.base, declared: ['src/a.js'] })
    setupChange(sc.specBase, OTHER, { baseline: sc.base, declared: ['src/f1.js', 'src/f2.js'] })
    commitFile(sc.cwd, 'src/a.js', 'a1\na2-own\n', `feat: own (${CHANGE} task-01)`)
    for (let i = 1; i <= 5; i++) commitFile(sc.cwd, `src/f${i}.js`, `f${i}-1\nf${i}-2-other\n`, `feat: other (${OTHER2} task-01)`)
    const committed = ['src/a.js', ...Array.from({ length: 5 }, (_, i) => `src/f${i + 1}.js`)]
    const snapshot = await resolveChangeOwnership({ cwd: sc.cwd, specBase: sc.specBase, change: CHANGE, sessionId: 's1' })
    const r = await runHunkAttributionGate({
      cwd: sc.cwd, specBase: sc.specBase, changeName: CHANGE, baselineCommit: sc.base,
      committedFiles: committed, gitFn, gate: 'warn', ownership: snapshot,
    })
    assert.equal(r.faceCount, 6)
    assert.equal(r.foreignByCommit.length, 5)
    assert.deepEqual(r.contended, [], '纯他侧文件即便被活跃变更声明也不重复报竞争')
    assert.deepEqual(r.summary, {
      windowFace: 6, declaredFace: true, declaredOwn: 1, foreign: 5, mixed: 0,
      unattributed: 0, contended: 0, residue: 0, foreignWip: 0,
    })
    // result 既有字段兼容 + 新字段纯加法
    for (const k of ['ok', 'degraded', 'gate', 'faceCount', 'unattributed', 'foreignByCommit', 'contended', 'residue', 'notes']) {
      assert.notEqual(r[k], undefined, `result.${k} 兼容字段在场`)
    }
    assert.equal(r.ok, true)

    // warn 默认：同类 >3 条聚合（前 3 明细 + 聚合行 + 总数 + 报告文件指引）
    const warnLines = renderHunkAttributionLines(r)
    assertNoDupIcons(warnLines)
    const detailLines = warnLines.filter((l) => l.includes('他侧归因（ownership hunk 级）'))
    assert.equal(detailLines.length, 3, '默认聚合只展开前 3 条示例')
    assert.ok(warnLines.some((l) => l.includes('其余 2 个他侧归因文件已聚合') && l.includes('hunk-gate-report.json') && l.includes('--hunk-verbose')), '聚合行带总数与完整明细指引')
    assert.ok(warnLines[0].includes('提交窗口（baseline..HEAD）6 个文件：本变更声明面归因 1、他侧归因 5、同文件混合 0、未归因 0'), warnLines[0])
    // verbose=true（error 档接线同口径）：全量展开、无聚合行
    const fullLines = renderHunkAttributionLines(r, { verbose: true })
    assertNoDupIcons(fullLines)
    assert.equal(fullLines.filter((l) => l.includes('他侧归因（ownership hunk 级）')).length, 5, 'verbose 全量展开 5 条')
    assert.equal(fullLines.some((l) => l.includes('已聚合')), false, 'verbose 无聚合行')
    // 报告文件保留完整明细（聚合时的查询/审计面）
    const report = JSON.parse(readFileSync(join(sc.specBase, 'changes', CHANGE, 'hunk-gate-report.json'), 'utf8'))
    assert.equal(report.foreignByCommit.length, 5)
    assert.equal(report.summary.windowFace, 6)
    // 旧形态采样对象（无 summary/foreignWip）渲染兼容
    const legacyLines = renderHunkAttributionLines({
      gate: 'warn', faceCount: 2, unattributed: [{ file: 'a.js', hunks: 1 }],
      contended: [{ file: 'b.js', by: ['other'], hunks: 2 }], residue: [{ file: 'c.js' }], notes: [],
    })
    assertNoDupIcons(legacyLines)
    assert.ok(legacyLines[0].includes('提交窗口（baseline..HEAD）2 个文件：本变更声明面归因 1、他侧归因 0、同文件混合 0、未归因 1'), legacyLines[0])
  } finally { cleanup(sc.cwd) }
})
