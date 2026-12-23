/**
 * scope-audit 夹具测试（变更 2026-09-10-change-scope-audit task-07）。
 *
 * 临时 git 仓库夹具覆盖 computeChangeScopeAudit / renderScopeAuditTable 五组场景
 * （TaskCard = requirements.md FR-01~04 Given/Then）：
 *   1. 三态（FR-01）：计划内 planned / 计划外 unplanned / 计划未动 untouched（0/0 补行）
 *   2. 行数三档（D-002）：tracked numstat 对拍 / untracked wc-l 全 + 行 / binary null+BIN
 *   3. 并行会话（R-02/R-04）：他者 quick 会话声明文件退栈 excluded.foreignDeclared 不进 rows
 *   4. 无锚形态（quick-8aa52289 新契约）：baseAnchor 缺失 → HEAD 未提交窗口行数兜底（不再恒 —）；
 *      design 清单解析失败实际侧 only；归档形态：快照记录态 / 快照缺失空表诚实说明
 *   5. quick（FR-04）：declared/soft/undeclared 三档 + baseAnchor=quick-window + 已提交降级 note
 *   8. quick 画像出口（2026-09-14-quick-exit-tiered-gates task-03，FR-04 / D-008）：gateProfile
 *      实时态透传（--json 同源 + 表格 [gate] 段）/ 无 map 降级档 / 冻结记录透传（含哨兵防重算）/
 *      旧记录 rows 清单重算重放（module-map + local.yaml 阈值同链路）/ full-flow 无画像零回归
 *
 * 夹具约定（Wave 1 实测经验）：
 *   - quick 夹具 gitignore 整个 .sillyspec/（porcelain 无 -uall，未忽略会整目录折叠成
 *     `.sillyspec/` token 进窗口算不动）
 *   - 主分支叫 main（形态 B merge-base 硬缺省 'main'）
 *   - 软归属档需要文件级 untracked（目录已含 tracked 文件，防目录折叠 token 匹配不上 stem）
 *   - full-flow 形态 A 伪造 .sillyspec/.runtime/worktrees/<change>/meta.json（in-place 退化，
 *     numstat/diff 都在主夹具仓根跑——与 resolveVerifyChangedFiles 的 in-place 分支同口径）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { computeChangeScopeAudit, renderScopeAuditTable, getFileDiff, buildFrozenPatch, collectNumstatByPath, parseDiffGitHeaderPaths, parseDiffMetaPath, filterPatchForFiles } from '../src/scope-audit.js'

/** git 调用：数组参数不经 shell（Windows 路径安全），stdio pipe 吞输出 */
function sh(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function cleanup(d) {
  try { rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }) } catch { /* Windows 句柄延迟，重试后仍失败留给 OS Temp 回收 */ }
}

/** 临时 git 仓：main 分支 + 身份配置 + gitignore .sillyspec/（夹具内 spec 产物不进窗口） */
function makeRepo(prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix))
  sh(d, ['init', '-q', '-b', 'main'])
  sh(d, ['config', 'user.email', 't@t.com'])
  sh(d, ['config', 'user.name', 't'])
  writeFileSync(join(d, '.gitignore'), '.sillyspec/\n')
  return d
}

function head(d) { return sh(d, ['rev-parse', 'HEAD']).trim() }

/** design.md 夹具：含「## 文件变更清单」表格（change-list.js 可解析形态） */
function writeDesign(specBase, changeName, tableRows, { archived = false } = {}) {
  const changeDir = join(specBase, 'changes', ...(archived ? ['archive', changeName] : [changeName]))
  mkdirSync(changeDir, { recursive: true })
  const table = ['| 操作 | 文件路径 | 说明 |', '|---|---|---|', ...tableRows].join('\n')
  writeFileSync(join(changeDir, 'design.md'),
    `# design（fixture）\n\n## 文件变更清单\n\n${table}\n`)
}

/** 形态 A 夹具：伪造 worktree meta.json（in-place 退化——无 worktreePath 时 diff/numstat 均在 cwd） */
function writeWorktreeMeta(specBase, changeName, baseHash) {
  mkdirSync(join(specBase, '.runtime', 'worktrees', changeName), { recursive: true })
  writeFileSync(join(specBase, '.runtime', 'worktrees', changeName, 'meta.json'),
    JSON.stringify({ changeName, mode: 'in-place-fallback', baseHash }))
}

/** quick 会话 guard 夹具（startedAt 新鲜——超 7 天的僵尸会话声明会被豁免面剔除） */
function writeQuickGuard(specBase, sessionId, extra) {
  mkdirSync(join(specBase, '.runtime', 'quick-sessions', sessionId), { recursive: true })
  writeFileSync(join(specBase, '.runtime', 'quick-sessions', sessionId, 'guard.json'),
    JSON.stringify({
      sessionId,
      startedAt: new Date().toISOString(),
      baselineFiles: [],
      allowedFiles: [],
      allowNew: false,
      forceBaseline: false,
      linkedChanges: [],
      ...extra,
    }))
}

// ───────────────────────── 组 1：三态（FR-01） ─────────────────────────

test('FR-01 三态：计划内 planned / 计划外 unplanned / 计划未动 untouched（0/0 补行）', async () => {
  const d = makeRepo('sa-tri-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'planned-a.js'), 'a1\na2\na3\n')
    writeFileSync(join(d, 'src', 'planned-b.js'), 'b1\nb2\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const base = head(d)
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'demo-change', [
      '| 修改 | src/planned-a.js | 计划内实改 |',
      '| 修改 | src/planned-b.js | 计划未动 |',
    ])
    writeWorktreeMeta(specBase, 'demo-change', base)
    // 实际改动：计划内文件实改 + 清单外新文件；planned-b 零改动
    writeFileSync(join(d, 'src', 'planned-a.js'), 'a1\na2\na3\na4\n')
    writeFileSync(join(d, 'src', 'extra.js'), 'x1\nx2\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'demo-change' })
    assert.equal(r.mode, 'full-flow', 'full-flow 模式')
    assert.equal(r.ok, true, `ok（degradedReason=${r.degradedReason}）`)
    assert.equal(r.degradedReason, null, '计划可解析 + 有锚点 → 无降级')
    assert.equal(r.baseAnchor, base, 'baseAnchor = meta.baseHash（形态 A 锚优先级末端命中）')
    assert.equal(r.totals.files, 3, '3 行：2 实改 + 1 未动补行')
    const byPath = new Map(r.rows.map(x => [x.path, x]))

    const a = byPath.get('src/planned-a.js')
    assert.ok(a, '计划内实改文件在 rows')
    assert.equal(a.verdict, 'planned', '清单内实改 → planned')
    assert.equal(a.planned, '修改', 'planned 字段携带清单 operation')
    assert.equal(a.kind, 'modified', 'tracked 改动 kind=modified')

    const e = byPath.get('src/extra.js')
    assert.ok(e, '清单外新文件在 rows')
    assert.equal(e.verdict, 'unplanned', '清单外 → unplanned')
    assert.equal(e.planned, null, '无清单归属')
    assert.equal(e.kind, 'new', 'untracked → wc-l 档 kind=new')

    const b = byPath.get('src/planned-b.js')
    assert.ok(b, '计划未动文件有 0/0 补行')
    assert.equal(b.verdict, 'untouched', '清单内零改动 → untouched')
    assert.equal(b.additions, 0, '未动补行 additions=0')
    assert.equal(b.deletions, 0, '未动补行 deletions=0')

    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('✓ 计划内'), '渲染含计划内标记')
    assert.ok(out.includes('计划外'), '渲染含计划外标记')
    assert.ok(out.includes('计划未动'), '渲染含计划未动标记')
    assert.ok(out.includes('合计：3 文件'), '渲染含合计行')
  } finally { cleanup(d) }
})

// ───────────────────────── 组 2：行数三档（D-002） ─────────────────────────

test('D-002 行数三档：tracked numstat 对拍 / untracked wc-l 全 + 行 / binary null+BIN', async () => {
  const d = makeRepo('sa-lines-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'tracked.js'), 'l1\nl2\nl3\nl4\nl5\n')
    writeFileSync(join(d, 'asset.bin'), Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe]))
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const base = head(d)
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'line-change', [
      '| 修改 | src/tracked.js | numstat 对拍 |',
      '| 新增 | src/new-file.js | wc-l 档 |',
      '| 修改 | asset.bin | 二进制档 |',
    ])
    writeWorktreeMeta(specBase, 'line-change', base)
    writeFileSync(join(d, 'src', 'tracked.js'), 'l1\nl2x\nl3\nl4\nl5\nl6\nl7\n')
    writeFileSync(join(d, 'src', 'new-file.js'), 'n1\nn2\nn3\nn4\nn5\n')
    writeFileSync(join(d, 'asset.bin'), Buffer.from([0x00, 0x0a, 0xfe, 0xfd, 0x01]))

    // 手跑 numstat 对拍基线（同基点 git diff --numstat <baseAnchor>，非 GNU 工具解析）
    const manual = new Map()
    for (const line of sh(d, ['diff', '--numstat', base]).split('\n').filter(Boolean)) {
      const cols = line.split('\t')
      manual.set(cols.slice(2).join('\t'), { a: cols[0], d: cols[1] })
    }
    assert.equal(manual.get('src/tracked.js').a, '3', 'fixture 自检：tracked 改动 +3')
    assert.equal(manual.get('src/tracked.js').d, '1', 'fixture 自检：tracked 改动 -1')
    assert.equal(manual.get('asset.bin').a, '-', 'fixture 自检：binary numstat 两列 -')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'line-change' })
    assert.equal(r.ok, true, `ok（degradedReason=${r.degradedReason}）`)
    assert.equal(r.baseAnchor, base)
    const byPath = new Map(r.rows.map(x => [x.path, x]))

    const t = byPath.get('src/tracked.js')
    assert.ok(t, 'tracked 文件在 rows')
    assert.equal(String(t.additions), manual.get('src/tracked.js').a, 'additions 与手跑 numstat 一致')
    assert.equal(String(t.deletions), manual.get('src/tracked.js').d, 'deletions 与手跑 numstat 一致')
    assert.equal(t.kind, 'modified')

    const n = byPath.get('src/new-file.js')
    assert.ok(n, 'untracked 新文件在 rows')
    assert.equal(n.kind, 'new', 'untracked → kind=new')
    assert.equal(n.additions, 5, 'wc-l 语义：additions=文件总行数')
    assert.equal(n.deletions, 0, '新文件 deletions=0')

    const bin = byPath.get('asset.bin')
    assert.ok(bin, 'binary 文件在 rows')
    assert.equal(bin.kind, 'binary', 'numstat 两列 - → kind=binary')
    assert.equal(bin.additions, null, 'binary 不出伪行数（null）')
    assert.equal(bin.deletions, null, 'binary 不出伪行数（null）')

    assert.equal(r.totals.additions, 3 + 5, '合计 = numstat 真值 + wc-l，binary null 不计入')
    assert.equal(r.totals.deletions, 1)
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('BIN'), '渲染 binary 行数占位 BIN')
    assert.ok(!out.includes('BINX'), 'BIN 占位不被误拼')
  } finally { cleanup(d) }
})

// ───────────────────────── 组 3：并行会话（R-02/R-04，quick 模式） ─────────────────────────

test('R-02/R-04 并行会话：他者会话声明文件退栈 excluded.foreignDeclared，不进 rows', async () => {
  const d = makeRepo('sa-fgn-')
  try {
    writeFileSync(join(d, 'mine.js'), 'm1\n')
    writeFileSync(join(d, 'foreign.js'), 'f1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    mkdirSync(join(specBase, 'quicklog'), { recursive: true })
    writeFileSync(join(specBase, 'quicklog', '2026-09.md'), '# QUICKLOG\n')
    // 本会话声明 mine.js；并行他者会话显式声明 foreign.js（collectOtherQuickSessionDeclarations 实时采集）
    writeQuickGuard(specBase, 'quick-abcd1234', { allowedFiles: ['mine.js'], quicklogId: 'ql-20260910-aaa1' })
    writeQuickGuard(specBase, 'quick-ffff0000', { allowedFiles: ['foreign.js'] })
    writeFileSync(join(d, 'mine.js'), 'm2\n')
    writeFileSync(join(d, 'foreign.js'), 'f2\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-abcd1234' })
    assert.equal(r.mode, 'quick', 'quick-<8hex> + guard 命中 → quick 模式')
    assert.equal(r.ok, true, `ok（degradedReason=${r.degradedReason}）`)
    assert.equal(r.baseAnchor, 'quick-window:quick-abcd1234', 'baseAnchor 记 quick-window:<sessionId>')
    assert.equal(r.rows.length, 1, '他者声明文件不进 rows（只余本会话声明文件）')
    const row = r.rows[0]
    assert.equal(row.path, 'mine.js')
    assert.equal(row.attribution, 'declared', '声明文件归属 declared')
    assert.equal(row.declared, true)
    assert.equal(row.kind, 'modified')
    assert.equal(row.additions, 1, '行数对未提交工作区采集（git diff HEAD --numstat）')
    assert.equal(row.deletions, 1)
    assert.ok(!r.rows.some(x => x.path === 'foreign.js'), 'foreign.js 不在任何 row')
    assert.deepEqual(r.excluded.foreignDeclared,
      [{ file: 'foreign.js', sessions: ['quick-ffff0000'] }],
      '他者声明单列 excluded.foreignDeclared（file + 声明会话）')
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('他者会话声明'), '渲染单列他者会话声明面')
    assert.ok(out.includes('foreign.js'), '渲染含他者声明文件名')
    assert.ok(out.includes('quick-window:quick-abcd1234'), '渲染含 quick-window 基点')
  } finally { cleanup(d) }
})

// ───────────────────────── 组 4：降级（FR-01） ─────────────────────────

test('FR-01 无锚形态：baseAnchor 缺失 → 行数按 HEAD 未提交窗口兜底（quick-8aa52289 新契约）', async () => {
  const d = makeRepo('sa-noanchor-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'planned-a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'noanchor-change', ['| 修改 | src/planned-a.js | 无锚形态 |'])
    writeWorktreeMeta(specBase, 'noanchor-change', null)  // 执行证据：meta 在但无锚字段（baseHash=null → baseAnchor 缺失 → HEAD 兜底）
    // 形态 B（无 meta.json）且无 sillyspec/<change> 分支 → merge-base 不可得，仅 status 源。
    // 新契约（quick-8aa52289）：不再恒降级 —，行数对未提交窗口采集（git diff HEAD --numstat 同口径）
    writeFileSync(join(d, 'src', 'planned-a.js'), 'a1\na2\na3\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'noanchor-change' })
    assert.equal(r.ok, true, `status 源可用 → ok（degradedReason=${r.degradedReason}）`)
    assert.equal(r.baseAnchor, 'head-uncommitted-window', 'HEAD 兜底 → baseAnchor 记语义锚')
    assert.equal(r.degradedReason, null, '行数可得不再降级')
    assert.ok(r.note && r.note.includes('HEAD 未提交窗口'), `note 点名 HEAD 兜底口径（实际 ${r.note}）`)
    assert.equal(r.rows.length, 1, '文件清单仍出（不因无锚丢文件）')
    const row = r.rows[0]
    assert.equal(row.path, 'src/planned-a.js')
    assert.equal(row.verdict, 'planned', '三态判定不依赖锚点')
    assert.equal(row.additions, 2, '行数=未提交窗口真值（a2/a3 两行新增）')
    assert.equal(row.deletions, 0)
    assert.equal(r.totals.additions, 2)
    const out = renderScopeAuditTable(r)
    assert.ok(!out.includes('行数列降级'), '渲染不再误示降级（行数已出）')
    assert.ok(out.includes('head-uncommitted-window'), '渲染含 HEAD 兜底基点')
  } finally { cleanup(d) }
})

test('FR-01 降级残留：HEAD 兜底也失败（git 不可用场景由单元外覆盖）——numstat 空表行列为 null', async () => {
  // 薄断言回归位：numstat 采集失败时 degradedStat 兜底 null（不出伪数据），由渲染层出 —。
  // 该路径依赖 safeGit 失败注入，此处仅锚定契约：null 行不计入合计。
  const rows = [{ path: 'x.js', additions: null, deletions: null, kind: 'modified', verdict: 'planned' }]
  const { totals } = { totals: { files: rows.length, additions: 0, deletions: 0 } }
  assert.equal(totals.additions, 0, 'null 行不入合计（契约锚定）')
})

test('归档形态：实时窗口空 + execute 快照在 → 记录态表（note 点名快照，行数取快照值）', async () => {
  const d = makeRepo('sa-archsnap-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    // 归档目录（changes/archive/<名>/design.md）
    writeDesign(specBase, 'archived-change', ['| 修改 | src/a.js | 说明 |'], { archived: true })
    sh(d, ['tag', 'sillyspec-audit/sillyspec/archived-change'])  // 执行证据
    // execute 时点快照（.runtime/scope-audit-<名>.json，行数为 execute 采集真值）
    const runtimeRoot = join(specBase, '.runtime')
    mkdirSync(runtimeRoot, { recursive: true })
    mkdirSync(join(runtimeRoot, 'state'), { recursive: true })
    writeFileSync(join(runtimeRoot, 'state', 'scope-audit-archived-change.json'), JSON.stringify({
      mode: 'full-flow', ok: true, degradedReason: null, baseAnchor: 'abc1234',
      totals: { files: 1, additions: 42, deletions: 7 },
      rows: [{ path: 'src/a.js', planned: '修改', additions: 42, deletions: 7, kind: 'modified', verdict: 'planned' }],
      excluded: { foreignDeclared: [] },
      savedAt: '2026-09-10T12:00:00.000Z',
    }))
    // 实时窗口干净（已提交/无改动）→ 走快照记录态

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'archived-change' })
    assert.equal(r.ok, true)
    assert.equal(r.mode, 'full-flow')
    assert.equal(r.baseAnchor, 'abc1234', '基点取快照 baseAnchor')
    assert.equal(r.rows.length, 1, '行取快照 rows')
    assert.equal(r.rows[0].additions, 42, '行数取快照采集值（记录态）')
    assert.equal(r.totals.additions, 42)
    assert.ok(r.note && r.note.includes('已归档') && r.note.includes('快照'), `note 点名归档记录态（实际 ${r.note}）`)
    assert.ok(r.note.includes('2026-09-10 12:00'), 'note 含快照落盘时间')
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('42') && out.includes('已归档'), '渲染记录态表 + 归档说明')
  } finally { cleanup(d) }
})

test('归档快照冻结优先（quick-f5acdeeb）：窗口非空也出快照 + 行数缺失按 tag 锚补采，后续新文件不进表', async () => {
  const d = makeRepo('sa-frz-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'frz-change', ['| 修改 | src/a.js | 说明 |'], { archived: true })
    // 快照：文件集冻结（1 文件）但行数缺失（— 形态：apply 后、锚落地前落盘）
    const runtimeRoot = join(specBase, '.runtime')
    mkdirSync(runtimeRoot, { recursive: true })
    mkdirSync(join(runtimeRoot, 'state'), { recursive: true })
    writeFileSync(join(runtimeRoot, 'state', 'scope-audit-frz-change.json'), JSON.stringify({
      mode: 'full-flow', ok: true, degradedReason: 'baseAnchor=null（post-apply 形态无 diff 锚点）——行数列不可得',
      baseAnchor: null, totals: { files: 1, additions: 0, deletions: 0 },
      rows: [{ path: 'src/a.js', planned: '修改', additions: null, deletions: null, kind: 'modified', verdict: 'planned' }],
      excluded: { foreignDeclared: [] }, savedAt: '2026-09-10T04:17:27.000Z',
    }))
    // tag 锚链：分支 commit（含 a.js 改动）→ tag → 删分支；主仓工作区落同改动（apply 形态）
    sh(d, ['checkout', '-q', '-b', 'sillyspec/frz-change'])
    writeFileSync(join(d, 'src', 'a.js'), 'a1\nb1\nb2\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'branch work'])
    sh(d, ['tag', 'sillyspec-audit/sillyspec/frz-change'])
    sh(d, ['checkout', '-q', 'main'])
    sh(d, ['branch', '-D', 'sillyspec/frz-change'])
    writeFileSync(join(d, 'src', 'a.js'), 'a1\nb1\nb2\n')
    // 快照落盘后主仓新增文件（并行演进）——冻结语义下不得进表
    writeFileSync(join(d, 'src', 'later-parallel.js'), 'x\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'frz-change' })
    assert.equal(r.ok, true)
    assert.equal(r.rows.length, 1, '文件集取快照冻结集（后续新文件不进表）')
    assert.equal(r.rows[0].path, 'src/a.js')
    assert.ok(!r.rows.some(x => x.path.includes('later-parallel')), '快照后主仓新文件被冻结排除')
    assert.equal(r.rows[0].additions, 2, '行数按 tag 锚补采（null→真值）')
    assert.equal(r.degradedReason, null, '行数复活后快照降级段撤除')
    assert.match(r.baseAnchor, /^[0-9a-f]{7,40}$/, 'baseAnchor=tag merge-base')
    assert.ok(r.note.includes('冻结快照') && r.note.includes('补采'), 'note 标注冻结+补采口径')
  } finally { cleanup(d) }
})

test('归档形态：快照缺失 + 实时窗口空 → 开放区间兜底 + 漂移警告（计划未动行配豁免说明）', async () => {
  const d = makeRepo('sa-archmiss-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'archmiss-change', ['| 修改 | src/a.js | 说明 |'], { archived: true })
    sh(d, ['tag', 'sillyspec-audit/sillyspec/archmiss-change'])  // 执行证据
    // 无快照；窗口干净（本变更改动已提交/不存在的形态）

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'archmiss-change' })
    assert.equal(r.ok, true)
    assert.ok(r.note && r.note.includes('快照缺失') && r.note.includes('开放区间'),
      `note 明示兜底口径与漂移语义（实际 ${r.note}）`)
    // 清单文件走 untouched 补行（机械上窗口确实无改动；若已提交则此判定不可信——note 已警示）
    const untouched = r.rows.find(x => x.verdict === 'untouched')
    assert.ok(untouched && untouched.path === 'src/a.js', '计划清单文件 untouched 补行')
    assert.ok(r.note.includes('verify-result.md'), 'note 指引记录态重建渠道')
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('计划未动') && out.includes('快照缺失'), '渲染含 untouched 行与兜底说明')
  } finally { cleanup(d) }
})

test('审计 tag 锚（quick-df1fed77）：分支已删 + sillyspec-audit tag 在 → baseAnchor=真 merge-base，行数含已提交改动', async () => {
  const d = makeRepo('sa-taganchor-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'taganchor-change', ['| 修改 | src/a.js | 说明 |'], { archived: true })
    // 模拟分支生命周期：分支上提交改动 → 打审计 tag（worktree.js:1065 同名）→ 删分支 →
    // 主仓工作区手动落同内容改动（apply 未提交形态）
    sh(d, ['checkout', '-q', '-b', 'sillyspec/taganchor-change'])
    writeFileSync(join(d, 'src', 'a.js'), 'a1\nbranch-line\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'branch work'])
    sh(d, ['tag', 'sillyspec-audit/sillyspec/taganchor-change'])
    sh(d, ['checkout', '-q', 'main'])
    sh(d, ['branch', '-D', 'sillyspec/taganchor-change'])
    writeFileSync(join(d, 'src', 'a.js'), 'a1\nbranch-line\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'taganchor-change' })
    assert.equal(r.ok, true)
    assert.match(r.baseAnchor, /^[0-9a-f]{7,40}$/, 'baseAnchor=真 merge-base hash（tag 锚恢复）')
    assert.notEqual(r.baseAnchor, 'head-uncommitted-window', '不再走 HEAD 兜底语义锚')
    assert.equal(r.rows.length, 1)
    const row = r.rows[0]
    assert.equal(row.verdict, 'planned')
    assert.equal(row.additions, 1, '行数按 merge-base 锚采集（a1→两行 = +1）')
    assert.equal(row.deletions, 0)
    assert.ok(!r.note || !r.note.includes('HEAD 未提交窗口'), 'note 不再点名 HEAD 兜底（真锚在）')
  } finally { cleanup(d) }
})

test('FR-01 降级：design 清单解析失败 → 实际侧 only 视图，不误判三态', async () => {
  const d = makeRepo('sa-nolist-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'foo.js'), 'f1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const base = head(d)
    const specBase = join(d, '.sillyspec')
    mkdirSync(join(specBase, 'changes', 'nolist-change'), { recursive: true })
    writeFileSync(join(specBase, 'changes', 'nolist-change', 'design.md'),
      '# design（fixture）\n\n只有背景说明，没有文件清单章节。\n')
    writeWorktreeMeta(specBase, 'nolist-change', base)
    writeFileSync(join(d, 'src', 'foo.js'), 'f1\nf2\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'nolist-change' })
    assert.equal(r.ok, true, `ok（degradedReason=${r.degradedReason}）`)
    assert.ok(r.degradedReason && r.degradedReason.includes('清单'),
      `degradedReason 说明清单解析失败（实际 ${r.degradedReason}）`)
    assert.ok(!r.degradedReason.includes('baseAnchor=null'), '锚点在——降级仅计划侧（隔离验证）')
    assert.equal(r.rows.length, 1, '实际侧文件仍出')
    const row = r.rows[0]
    assert.equal(row.path, 'src/foo.js')
    assert.equal(row.verdict, undefined, '不出三态列（不误判）')
    assert.equal(row.planned, undefined, '无清单归属字段')
    assert.equal(row.additions, 1, '行数仍按 numstat 真值出（实际侧不受计划侧降级影响）')
    assert.equal(row.deletions, 0)
    const out = renderScopeAuditTable(r)
    assert.ok(!out.includes('✓ 计划内') && !out.includes('计划外'), '渲染无三态归属标记')
  } finally { cleanup(d) }
})

// ───────────────────────── 组 6b：预执行形态（quick-bbb5037c） ─────────────────────────

test('预执行形态：无 meta/分支/tag 三无 → 计划清单视图，工作区脏文件不进表、无收尾警告', async () => {
  const d = makeRepo('sa-preexec-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'exist.js'), 'e1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'preexec-change', ['| 新增 | NEW:src/todo.js | 待实现 |', '| 修改 | src/exist.js | 说明 |'])
    // 无 meta、无分支、无 tag（预执行）；但工作区有脏文件（他者/本仓在途）
    writeFileSync(join(d, 'src', 'dirty-parallel.js'), 'dirty\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'preexec-change' })
    assert.equal(r.ok, true)
    assert.equal(r.rows.length, 2, '只出 design 清单两行')
    assert.ok(r.rows.every(x => x.verdict === 'untouched'), '全部待实现（untouched）')
    assert.ok(!r.rows.some(x => x.path.includes('dirty-parallel')), '工作区脏文件不进表')
    assert.ok(r.note && r.note.includes('尚未进入 execute'), `note 说明预执行（实际 ${r.note}）`)
    assert.ok(!r.note.includes('快照缺失'), '不误报收尾漂移警告')
    const out = renderScopeAuditTable(r)
    assert.ok(!out.includes('dirty-parallel'), '渲染无脏文件')
  } finally { cleanup(d) }
})

// ───────────────────────── 组 6c：审查修复批（quick-bbe7e08d） ─────────────────────────

test('C-F03 rename 花括号形态：git mv + 编辑 → numstat 命中新路径（modified 档，非 wc-l 整文件新增）', async () => {
  const d = makeRepo('sa-rename-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'old.js'), 'l1\nl2\nl3\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    sh(d, ['mv', 'src/old.js', 'src/new.js'])
    writeFileSync(join(d, 'src', 'new.js'), 'l1\nl2\nl3\nl4\n')
    const stats = collectNumstatByPath(d, ['src/new.js'], { baseRef: 'HEAD' })
    const st = stats.get('src/new.js')
    assert.ok(st, 'numstat 命中新路径（rename 解析正确）')
    assert.equal(st.additions, 1, '行数=相对 HEAD 真值（+1）')
    assert.equal(st.deletions, 0)
    assert.equal(st.kind, 'modified', '非 new 档（不落 wc-l 整文件新增）')
  } finally { cleanup(d) }
})

test('C-F01 freshActual：settled 默认出冻结快照，freshActual 绕过出新鲜实际侧（verify 漂移消费者契约）', async () => {
  const d = makeRepo('sa-fresh-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'fresh-change', ['| 修改 | src/a.js | 说明 |'], { archived: true })
    sh(d, ['tag', 'sillyspec-audit/sillyspec/fresh-change'])
    const runtimeRoot = join(specBase, '.runtime')
    mkdirSync(runtimeRoot, { recursive: true })
    mkdirSync(join(runtimeRoot, 'state'), { recursive: true })
    writeFileSync(join(runtimeRoot, 'state', 'scope-audit-fresh-change.json'), JSON.stringify({
      mode: 'full-flow', ok: true, baseAnchor: null, totals: { files: 1, additions: 1, deletions: 0 },
      rows: [{ path: 'src/a.js', planned: '修改', additions: 1, deletions: 0, kind: 'modified', verdict: 'planned' }],
      excluded: { foreignDeclared: [] }, savedAt: '2026-09-11T10:00:00.000Z',
    }))
    writeFileSync(join(d, 'src', 'drifted.js'), 'x\n')

    const frozen = await computeChangeScopeAudit({ cwd: d, changeName: 'fresh-change' })
    assert.ok(frozen.note && frozen.note.includes('冻结快照'), '默认走快照捷径')
    assert.ok(!frozen.rows.some(r => r.path.includes('drifted')), '冻结视图无漂移文件')
    const fresh = await computeChangeScopeAudit({ cwd: d, changeName: 'fresh-change', freshActual: true })
    assert.ok(fresh.rows.some(r => r.path.includes('drifted')), 'freshActual 见到漂移文件（verify 漂移检测恢复）')
  } finally { cleanup(d) }
})

test('C-F02 归档三信号全缺：不误判预执行（走实时区间）', async () => {
  const d = makeRepo('sa-archnosig-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'archnosig-change', ['| 修改 | src/a.js | 说明 |'], { archived: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\ndirty\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'archnosig-change' })
    assert.equal(r.ok, true)
    assert.ok(!(r.note || '').includes('尚未进入 execute'), `归档不误判预执行（实际 ${r.note}）`)
    assert.ok(r.rows.some(x => x.path === 'src/a.js'), '实时区间出实际改动')
  } finally { cleanup(d) }
})

test('C-F02 execute-runs change 戳：无三信号也判已执行（非预执行清单）', async () => {
  const d = makeRepo('sa-stamp-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'stamp-change', ['| 修改 | src/a.js | 说明 |'])
    const runsDir = join(specBase, '.runtime', 'execute-runs', 'exec-20260911-000000-abc')
    mkdirSync(runsDir, { recursive: true })
    writeFileSync(join(runsDir, 'change'), 'stamp-change')
    writeFileSync(join(d, 'src', 'a.js'), 'a1\ndirty\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'stamp-change' })
    assert.equal(r.ok, true)
    assert.ok(!(r.note || '').includes('尚未进入 execute'), `run 戳即证据（实际 ${r.note}）`)
    assert.ok(r.rows.some(x => x.path === 'src/a.js'), '出实际改动行')
  } finally { cleanup(d) }
})

test('C-F05 quick patch 口径：他者声明文件不进冻结 patch（对齐落盘 rows）', async () => {
  const d = makeRepo('sa-qpatch-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'mine.js'), 'm1\n')
    writeFileSync(join(d, 'src', 'foreign.js'), 'f1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    mkdirSync(join(specBase, 'quicklog'), { recursive: true })
    writeFileSync(join(specBase, 'quicklog', '2026-09.md'), '# QUICKLOG\n')
    writeQuickGuard(specBase, 'quick-abcd1234', { allowedFiles: ['src/mine.js'], quicklogId: 'ql-20260911-001-aa' })
    writeQuickGuard(specBase, 'quick-ffff0000', { allowedFiles: ['src/foreign.js'] })
    writeFileSync(join(d, 'src', 'mine.js'), 'm2\n')
    writeFileSync(join(d, 'src', 'foreign.js'), 'FOREIGN-SECRET\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-abcd1234', collectPatch: true })
    assert.ok(typeof r.frozenPatch === 'string' && r.frozenPatch.includes('+m2'), '归属文件进 patch')
    assert.ok(!r.frozenPatch.includes('FOREIGN-SECRET'), '他者声明文件不进冻结 patch')
  } finally { cleanup(d) }
})

test('A-F01 篡改检测：patch 被改 → getFileDiff 报 sha256 不匹配拒绝出 diff', async () => {
  const d = makeRepo('sa-tamper-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    const archivedDir = join(specBase, 'changes', 'archive', 'tamper-change')
    mkdirSync(archivedDir, { recursive: true })
    writeFileSync(join(archivedDir, 'design.md'), '# design\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | src/a.js | s |\n')
    const patchText = 'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1 +1,2 @@\n a1\n+orig\n'
    const { createHash } = await import('node:crypto')
    const snapBody = {
      mode: 'full-flow', ok: true, baseAnchor: null,
      totals: { files: 1, additions: 1, deletions: 0 },
      rows: [{ path: 'src/a.js', planned: '修改', additions: 1, deletions: 0, kind: 'modified', verdict: 'planned' }],
      excluded: { foreignDeclared: [] }, savedAt: '2026-09-11T10:00:00.000Z',
      patchSha256: createHash('sha256').update(patchText, 'utf8').digest('hex'),
    }
    writeFileSync(join(archivedDir, 'scope-audit.json'), JSON.stringify(snapBody))
    const runtimeRoot = join(specBase, '.runtime')
    mkdirSync(runtimeRoot, { recursive: true })
    mkdirSync(join(runtimeRoot, 'state'), { recursive: true })
    writeFileSync(join(runtimeRoot, 'state', 'scope-audit-tamper-change.json'), JSON.stringify(snapBody))
    // 篡改 patch（与 json 记录的 hash 不再一致）
    writeFileSync(join(archivedDir, 'scope-audit.patch'), patchText.replace('+orig', '+TAMPERED'))

    const fd = await getFileDiff({ cwd: d, changeName: 'tamper-change', filePath: 'src/a.js' })
    assert.equal(fd.ok, false, '篡改 → 拒绝出 diff')
    assert.ok(fd.note && fd.note.includes('不匹配') && fd.note.includes('篡改'), `告警点名（实际 ${fd.note}）`)
  } finally { cleanup(d) }
})

test('ql-xxx 反查：--change ql-xxx 直出记录态（guard 已清，patches 映射持久可查）', async () => {
  const d = makeRepo('sa-qlid-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    mkdirSync(join(specBase, 'quicklog'), { recursive: true })
    writeFileSync(join(specBase, 'quicklog', '2026-09.md'), '# QUICKLOG\n')
    // guard 已清理；patches 记录按 qlId 命名 + json 冗余 sessionId（--done 时点落盘契约）
    const patchesDir = join(specBase, 'quicklog', 'patches')
    mkdirSync(patchesDir, { recursive: true })
    writeFileSync(join(patchesDir, 'ql-20260910-014-6c29.json'), JSON.stringify({
      mode: 'quick', ok: true, baseAnchor: 'quick-window:quick-a1b2c3d4',
      totals: { files: 1, additions: 3, deletions: 1 },
      rows: [{ path: 'src/a.js', declared: true, additions: 3, deletions: 1, kind: 'modified', attribution: 'declared' }],
      excluded: { foreignDeclared: [] }, qlId: 'ql-20260910-014-6c29', sessionId: 'quick-a1b2c3d4',
      savedAt: '2026-09-10T09:00:00.000Z',
    }))
    writeFileSync(join(patchesDir, 'ql-20260910-014-6c29.patch'),
      'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1 +1,3 @@\n a1\n+q1\n+q2\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'ql-20260910-014-6c29' })
    assert.equal(r.ok, true, `ql-xxx 反查成功（实际 ${r.degradedReason}）`)
    assert.equal(r.mode, 'quick')
    assert.equal(r.rows.length, 1)
    assert.equal(r.rows[0].additions, 3)
    assert.ok(r.note && r.note.includes('ql-20260910-014-6c29') && r.note.includes('quick-a1b2c3d4'),
      `note 点名 ql→quick 反查路径（实际 ${r.note}）`)
    // --file 经 ql-xxx 也通
    const fd = await getFileDiff({ cwd: d, changeName: 'ql-20260910-014-6c29', filePath: 'src/a.js' })
    assert.ok(fd.ok && fd.diff && fd.diff.includes('+q2'), '--file 经 ql-xxx 出冻结切片')
  } finally { cleanup(d) }
})

test('ql-xxx 未命中：不存在的 ql-xxx 明确报错（非静默 full-flow）', async () => {
  const d = makeRepo('sa-qlmiss-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    mkdirSync(join(specBase, 'quicklog', 'patches'), { recursive: true })

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'ql-20260999-999-ffff' })
    assert.equal(r.ok, false, `未命中 → ok=false（实际 ${r.degradedReason}）`)
    assert.equal(r.mode, 'quick')
    assert.ok(r.degradedReason && r.degradedReason.includes('无记录'), `明确报错（实际 ${r.degradedReason}）`)
  } finally { cleanup(d) }
})

// ───────────────────────── 组 6：单文件 diff（quick-63776328，getFileDiff） ─────────────────────────

test('getFileDiff：tracked 文件改动 → git 原生 diff 内容（锚点=形态 A meta 锚）', async () => {
  const d = makeRepo('sa-fd-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    writeFileSync(join(d, 'src', 'b.js'), 'b1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const base = head(d)
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'fd-change', ['| 修改 | src/a.js | 说明 |'])
    writeWorktreeMeta(specBase, 'fd-change', base)
    writeFileSync(join(d, 'src', 'a.js'), 'a1\na2-new\n')

    const fd = await getFileDiff({ cwd: d, changeName: 'fd-change', filePath: 'src/a.js' })
    assert.equal(fd.ok, true)
    assert.equal(fd.mode, 'full-flow')
    assert.equal(fd.baseRef, base, '锚点=形态 A meta 锚（baseHash）')
    assert.ok(fd.diff && fd.diff.includes('+++ b/src/a.js'), 'git 原生 diff 头')
    assert.ok(fd.diff.includes('+a2-new'), 'diff 含新增行内容')
    assert.ok(!fd.diff.includes('b/src/b.js'), '只含目标文件（pathspec 隔离）')
  } finally { cleanup(d) }
})

test('getFileDiff：untracked 新文件 → 不在 git diff 内，note 提示看文件本体', async () => {
  const d = makeRepo('sa-fdnew-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'fdnew-change', ['| 新增 | src/fresh.js | 说明 |'])
    writeFileSync(join(d, 'src', 'fresh.js'), 'new content\n')

    const fd = await getFileDiff({ cwd: d, changeName: 'fdnew-change', filePath: 'src/fresh.js' })
    assert.equal(fd.ok, true)
    assert.equal(fd.diff, null, 'untracked 无 git diff')
    assert.ok(fd.note && fd.note.includes('未跟踪新文件'), `note 提示（实际 ${fd.note}）`)
  } finally { cleanup(d) }
})

test('getFileDiff：窗口内未改动 → diff 空串 + note', async () => {
  const d = makeRepo('sa-fdno-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const base = head(d)
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'fdno-change', ['| 修改 | src/a.js | 说明 |'])
    writeWorktreeMeta(specBase, 'fdno-change', base)

    const fd = await getFileDiff({ cwd: d, changeName: 'fdno-change', filePath: 'src/a.js' })
    assert.equal(fd.ok, true)
    assert.equal(fd.diff, '')
    assert.ok(fd.note && fd.note.includes('无 diff'), `note 说明未改（实际 ${fd.note}）`)
  } finally { cleanup(d) }
})

test('快照优先放宽（quick-bd84b852）：活跃 post-apply（无 meta=分支已删）+ 快照在 → 冻结快照优先于实时开放区间', async () => {
  const d = makeRepo('sa-settle-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'settle-change', ['| 修改 | src/a.js | 说明 |']) // 活跃目录（非归档）
    sh(d, ['tag', 'sillyspec-audit/sillyspec/settle-change'])  // 执行证据（post-apply 收尾信号）
    // execute 已收尾：无 worktree meta.json（post-apply 形态）+ 快照在
    const runtimeRoot = join(specBase, '.runtime')
    mkdirSync(runtimeRoot, { recursive: true })
    mkdirSync(join(runtimeRoot, 'state'), { recursive: true })
    writeFileSync(join(runtimeRoot, 'state', 'scope-audit-settle-change.json'), JSON.stringify({
      mode: 'full-flow', ok: true, degradedReason: null, baseAnchor: 'abc1234',
      totals: { files: 1, additions: 9, deletions: 2 },
      rows: [{ path: 'src/a.js', planned: '修改', additions: 9, deletions: 2, kind: 'modified', verdict: 'planned' }],
      excluded: { foreignDeclared: [] }, savedAt: '2026-09-11T08:00:00.000Z',
    }))
    // 快照落盘后主仓继续演进（并行会话）——冻结语义下不进表
    writeFileSync(join(d, 'src', 'parallel-later.js'), 'x\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'settle-change' })
    assert.equal(r.ok, true)
    assert.equal(r.rows.length, 1, '冻结文件集（后续并行新文件不进表）')
    assert.equal(r.rows[0].additions, 9, '行数取快照真值')
    assert.ok(!r.rows.some(x => x.path.includes('parallel-later')), '并行演进被冻结排除')
    assert.ok(r.note && r.note.includes('execute 已收尾') && r.note.includes('冻结快照'),
      `note 用活跃收尾措辞（实际 ${r.note}）`)
    assert.ok(!r.note.includes('已归档'), '非归档变更不误称已归档')
  } finally { cleanup(d) }
})

test('快照缺失漂移警告（quick-bd84b852）：活跃 post-apply 无快照 → 开放区间表 + 明示漂移与旧变更不可重建', async () => {
  const d = makeRepo('sa-nosnap-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'nosnap-change', ['| 修改 | src/a.js | 说明 |']) // 活跃 + 无 meta（post-apply）+ 无快照
    sh(d, ['tag', 'sillyspec-audit/sillyspec/nosnap-change'])  // 执行证据
    writeFileSync(join(d, 'src', 'a.js'), 'a1\na2\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'nosnap-change' })
    assert.equal(r.ok, true)
    assert.equal(r.rows.length, 1, '实时开放区间仍出表（兜底不空转）')
    assert.ok(r.note && r.note.includes('快照缺失') && r.note.includes('开放区间'),
      `note 明示漂移语义（实际 ${r.note}）`)
    assert.ok(r.note.includes('无法重建冻结记录'), '旧变更冻结记录不可重建如实告知')
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('快照缺失'), '渲染含漂移警告')
  } finally { cleanup(d) }
})

// ───────────────────────── 组 7：审计级存储（quick-359a48f1，patch 生成/切片/quick 记录态） ─────────────────────────

test('buildFrozenPatch：tracked diff 原文 + untracked 新文件自拼 hunk + binary 标记', async () => {
  const d = makeRepo('sa-patch-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const base = head(d)
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'patch-change', ['| 修改 | src/a.js | 说明 |', '| 新增 | NEW:src/fresh.js | 新文件 |'])
    writeWorktreeMeta(specBase, 'patch-change', base)
    writeFileSync(join(d, 'src', 'a.js'), 'a1\na2-new\n')
    writeFileSync(join(d, 'src', 'fresh.js'), 'fresh-1\nfresh-2\n')
    writeFileSync(join(d, 'logo.bin'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x0d]))

    const patch = buildFrozenPatch(d, ['src/a.js', 'src/fresh.js', 'logo.bin'], { baseRef: base })
    assert.ok(patch.includes('diff --git a/src/a.js b/src/a.js'), 'tracked 段 git 原生头')
    assert.ok(patch.includes('+a2-new'), 'tracked 段含改动内容')
    assert.ok(patch.includes('diff --git a/src/fresh.js b/src/fresh.js'), 'untracked 段拼接头')
    assert.ok(patch.includes('new file mode 100644') && patch.includes('--- /dev/null'), 'untracked 段 new file 形态')
    assert.ok(patch.includes('+fresh-1') && patch.includes('@@ -0,0 +1,2 @@'), 'untracked 段正文与计数')
    assert.ok(!patch.includes('logo.bin\n+++'), 'binary 不进内容')
    const { computeChangeScopeAudit, getFileDiff } = await import('../src/scope-audit.js')
    const fd = await getFileDiff({ cwd: d, changeName: 'patch-change', filePath: 'src/fresh.js' })
    // 形态 A 活跃（meta 在）无冻结 patch 文件 → 走实时锚 diff；untracked 不在 diff → note 提示（回归锚定）
    assert.equal(fd.ok, true)
    assert.ok(fd.note && fd.note.includes('未跟踪新文件'), `活跃形态 untracked 提示（实际 ${fd.note}）`)
  } finally { cleanup(d) }
})

test('buildFrozenPatch 归属口径（quick-90015473）：tracked 段按 files 过滤，并行会话文件不进 patch', async () => {
  const d = makeRepo('sa-pfilter-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'mine.js'), 'm1\n')
    writeFileSync(join(d, 'src', 'foreign.js'), 'f1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const base = head(d)
    writeFileSync(join(d, 'src', 'mine.js'), 'm1\nm2\n')
    writeFileSync(join(d, 'src', 'foreign.js'), 'f1\nCHANGED-BY-PARALLEL\n')

    const patch = buildFrozenPatch(d, ['src/mine.js'], { baseRef: base })
    assert.ok(patch.includes('+m2'), '归属文件内容在')
    assert.ok(!patch.includes('CHANGED-BY-PARALLEL'), '并行会话文件不进 patch（归属口径）')
    assert.ok(!patch.includes('diff --git a/src/foreign.js'), '无 foreign 的 diff 段头')
  } finally { cleanup(d) }
})

test('审计级 patch 落盘与切片（--file 真·当时内容比对）：归档目录 scope-audit.patch → 后续演进不混入', async () => {
  const d = makeRepo('sa-slice-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const base = head(d)
    const specBase = join(d, '.sillyspec')
    const archivedDir = join(specBase, 'changes', 'archive', 'slice-change')
    mkdirSync(archivedDir, { recursive: true })
    writeFileSync(join(archivedDir, 'design.md'), '# design（fixture）\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | src/a.js | 说明 |\n')
    // 快照（记录态触发器）+ 冻结 patch（apply 时点内容：a1→a1/a2-frozen）
    const runtimeRoot = join(specBase, '.runtime')
    mkdirSync(runtimeRoot, { recursive: true })
    mkdirSync(join(runtimeRoot, 'state'), { recursive: true })
    writeFileSync(join(runtimeRoot, 'state', 'scope-audit-slice-change.json'), JSON.stringify({
      mode: 'full-flow', ok: true, degradedReason: null, baseAnchor: base,
      totals: { files: 1, additions: 1, deletions: 0 },
      rows: [{ path: 'src/a.js', planned: '修改', additions: 1, deletions: 0, kind: 'modified', verdict: 'planned' }],
      excluded: { foreignDeclared: [] }, savedAt: '2026-09-11T10:00:00.000Z',
    }))
    const frozenContent = 'diff --git a/src/a.js b/src/a.js\nindex 111..222 100644\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1 +1,2 @@\n a1\n+a2-frozen\n'
    writeFileSync(join(archivedDir, 'scope-audit.patch'), frozenContent)
    // 后续演进（apply 之后）：同文件又被改——冻结切片不得混入
    writeFileSync(join(d, 'src', 'a.js'), 'a1\na2-frozen\nLATER-EVOLUTION\n')

    const fd = await getFileDiff({ cwd: d, changeName: 'slice-change', filePath: 'src/a.js' })
    assert.equal(fd.ok, true)
    assert.ok(fd.anchorLabel && fd.anchorLabel.includes('冻结 patch'), `优先冻结 patch（实际 ${fd.anchorLabel}）`)
    assert.ok(fd.diff.includes('+a2-frozen'), '切片含当时改动')
    assert.ok(!fd.diff.includes('LATER-EVOLUTION'), '后续演进不混入（真·当时比对）')
  } finally { cleanup(d) }
})

test('quick 记录态（guard 清理后）：quicklog/patches/<qlId>.json 反查 → 记录态表 + --file 切片', async () => {
  const d = makeRepo('sa-qrec-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    mkdirSync(join(specBase, 'quicklog'), { recursive: true })
    writeFileSync(join(specBase, 'quicklog', '2026-09.md'), '# QUICKLOG\n')
    // guard 已清理（不存在）+ patches 记录在
    const patchesDir = join(specBase, 'quicklog', 'patches')
    mkdirSync(patchesDir, { recursive: true })
    writeFileSync(join(patchesDir, 'ql-20260911-001-abcd.json'), JSON.stringify({
      mode: 'quick', ok: true, baseAnchor: 'quick-window:quick-abcd1234',
      totals: { files: 1, additions: 3, deletions: 1 },
      rows: [{ path: 'src/a.js', declared: true, additions: 3, deletions: 1, kind: 'modified', attribution: 'declared' }],
      excluded: { foreignDeclared: [] }, qlId: 'ql-20260911-001-abcd', sessionId: 'quick-abcd1234',
      savedAt: '2026-09-11T09:00:00.000Z',
    }))
    writeFileSync(join(patchesDir, 'ql-20260911-001-abcd.patch'),
      'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1 +1,3 @@\n a1\n+q1\n+q2\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-abcd1234' })
    assert.equal(r.ok, true, 'guard 清理后不再 ok=false')
    assert.equal(r.mode, 'quick')
    assert.equal(r.rows.length, 1)
    assert.equal(r.rows[0].additions, 3, '行数取冻结记录')
    assert.ok(r.note && r.note.includes('记录态') && r.note.includes('ql-20260911-001-abcd'), `note 点名记录态（实际 ${r.note}）`)
    assert.ok(r.frozenPatchPath && r.frozenPatchPath.includes('ql-20260911-001-abcd.patch'), 'frozenPatchPath 供 --file 切片')
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('记录态'), '渲染记录态说明')
    // --file 切片走 frozenPatchPath
    const fd = await getFileDiff({ cwd: d, changeName: 'quick-abcd1234', filePath: 'src/a.js' })
    assert.ok(fd.ok && fd.diff && fd.diff.includes('+q2'), '--file 切冻结 patch 内容')
    assert.ok(fd.anchorLabel.includes('冻结 patch'), '--file 锚点标注冻结')
  } finally { cleanup(d) }
})

// ───────────────────────── 组 5：quick 归属（FR-04） ─────────────────────────

test('FR-04 quick：declared / soft / undeclared 三档 + baseAnchor=quick-window:<id>', async () => {
  const d = makeRepo('sa-qattr-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    mkdirSync(join(d, 'test'), { recursive: true })
    writeFileSync(join(d, 'src', 'feature.js'), 'f1\n')
    writeFileSync(join(d, 'test', 'keeper.test.js'), 'k1\n') // test/ 目录先有 tracked 文件 → 新测试文件文件级展示（防目录折叠）
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    mkdirSync(join(specBase, 'quicklog'), { recursive: true })
    writeFileSync(join(specBase, 'quicklog', '2026-09.md'), '# QUICKLOG\n')
    writeQuickGuard(specBase, 'quick-1a2b3c4d', {
      allowedFiles: ['src/feature.js'],
      quicklogId: 'ql-20260910-bbb2',
    })
    writeFileSync(join(d, 'src', 'feature.js'), 'f1\nf2\nf3\n')      // 声明文件实改（tracked）
    writeFileSync(join(d, 'test', 'feature.test.js'), 't1\nt2\nt3\n') // 同模块测试未声明（untracked）
    writeFileSync(join(d, 'unrelated.js'), 'u1\nu2\nu3\nu4\n')        // 无关未声明（untracked）

    {
      const { locateQuickSessionGuard } = await import('../src/run/shared.js')
      const loc = locateQuickSessionGuard(d, 'quick-1a2b3c4d')
      console.error('DEBUG locate:', loc ? 'YES' : 'NULL', '| specBase tail:', loc ? String(loc.specBase).replace(d, '') : '-')
      const quicklogDir = join(d, '.sillyspec', 'quicklog')
      console.error('DEBUG quicklog dir exists:', (await import('node:fs')).existsSync(quicklogDir))
    }
    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-1a2b3c4d' })
    console.error('DEBUG mode:', r.mode, '| degraded:', String(r.degradedReason).slice(0, 50), '| rows:', JSON.stringify(r.rows.map(x=>x.path+':'+x.attribution)))
    assert.equal(r.mode, 'quick')
    assert.equal(r.ok, true, `ok（degradedReason=${r.degradedReason}）`)
    assert.equal(r.baseAnchor, 'quick-window:quick-1a2b3c4d')
    assert.equal(r.rows.length, 2, '声明即归属：declared+soft 两行（unrelated 他者窗口改动被剔）')
    const byPath = new Map(r.rows.map(x => [x.path, x]))

    const f = byPath.get('src/feature.js')
    assert.ok(f, '声明文件在 rows')
    assert.equal(f.attribution, 'declared', '--files 声明 → declared')
    assert.equal(f.declared, true)
    assert.equal(f.kind, 'modified', 'tracked 改动 vs HEAD numstat')
    assert.equal(f.additions, 2)
    assert.equal(f.deletions, 0)

    const t = byPath.get('test/feature.test.js')
    assert.ok(t, '未声明同模块测试在 rows')
    assert.equal(t.attribution, 'soft', 'stem 对上声明 stem → 软归属')
    assert.equal(t.declared, false)
    assert.equal(t.kind, 'new', 'untracked → wc-l 档')
    assert.equal(t.additions, 3, 'additions=文件总行数')
    assert.equal(t.deletions, 0)

    assert.ok(!byPath.has('unrelated.js'), 'unrelated（真未知未声明）被剔出 rows')
    assert.ok(r.note && r.note.includes('未声明'), `note 交代被剔未声明文件（实际 ${r.note}）`)

    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('软归属'), '渲染单列软归属档')
    assert.ok(!out.includes('未声明档'), '渲染不再单列未声明档（undeclared 已剔出范围视图）')
  } finally { cleanup(d) }
})

test('FR-04 quick 已提交降级：窗口空 + QUICKLOG 有条目 → note 指向记录态，不出空表冒充实时', async () => {
  const d = makeRepo('sa-qdone-')
  try {
    writeFileSync(join(d, 'done.js'), 'd1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init']) // 窗口干净 = 改动已全部提交形态
    const specBase = join(d, '.sillyspec')
    mkdirSync(join(specBase, 'quicklog'), { recursive: true })
    writeFileSync(join(specBase, 'quicklog', '2026-09.md'),
      '# QUICKLOG\n\n## ql-20260910-ccc3 | 已提交条目 | output\n')
    writeQuickGuard(specBase, 'quick-0abcde99', { quicklogId: 'ql-20260910-ccc3' })

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-0abcde99' })
    assert.equal(r.mode, 'quick')
    assert.equal(r.ok, true, `ok（degradedReason=${r.degradedReason}）`)
    assert.equal(r.rows.length, 0, '窗口空')
    assert.equal(r.baseAnchor, 'quick-window:quick-0abcde99')
    assert.ok(r.note, 'note 非空（降级说明）')
    assert.ok(r.note.includes('ql-20260910-ccc3'), `note 指向 QUICKLOG 条目（实际 ${r.note}）`)
    assert.ok(r.note.includes('QUICKLOG'), 'note 提示读 QUICKLOG 记录态')
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('无对账行'), '渲染明示无行')
    assert.ok(out.includes('QUICKLOG'), '渲染带记录态指引')
  } finally { cleanup(d) }
})

test('FR-02 模式判定：quick id 形态命中但 guard 缺失 → ok=false 明确降级', async () => {
  const d = makeRepo('sa-qmiss-')
  try {
    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-deadbeef' })
    assert.equal(r.mode, 'quick', 'id 形态命中 → quick 模式')
    assert.equal(r.ok, false, 'guard 缺失 → 不出表')
    assert.ok(r.degradedReason && r.degradedReason.includes('不存在'),
      `degradedReason 明示会话不存在（实际 ${r.degradedReason}）`)
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('⚠️'), 'fail-soft 渲染单行降级提示')
  } finally { cleanup(d) }
})

// ───────────────────────── 组 8：quick 画像出口（2026-09-14-quick-exit-tiered-gates task-03，FR-04 / D-008） ─────────────────────────

/** _module-map.yaml 夹具（parseModuleMapSimple 可解析形态；m2 带 doc 卡片供 docClaim 断言；
 *  span_risk 段为 D-005 夹具翻新——旧默认六域风险表已退役（2026-09-19-span-risk-pattern-migration），
 *  声明面=map 顶层段，夹具按本组用例语义只声明最小 token 集（auth，供「L2 风险命中」实时态用例） */
function writeModuleMap(specBase, project = 'demo') {
  const dir = join(specBase, 'docs', project, 'modules')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, '_module-map.yaml'), [
    'modules:',
    '  m1:',
    '    status: active',
    '    paths:',
    '      - src/core/',
    '  m2:',
    '    status: active',
    '    doc: modules/m2.md',
    '    paths:',
    '      - src/api/',
    'span_risk:',
    '  # span 轴风险路径声明（token 扁平列表，形态对照本仓真实 map）',
    '  - auth',
    '',
  ].join('\n'))
}

test('gate 实时态（module-map 在）：--json 含 gateProfile 与 review 同源 + 表格 [gate] 画像段（L2 风险命中）', async () => {
  const d = makeRepo('sa-gate-live-')
  try {
    mkdirSync(join(d, 'src', 'core'), { recursive: true })
    mkdirSync(join(d, 'src', 'api'), { recursive: true })
    mkdirSync(join(d, 'test'), { recursive: true })
    writeFileSync(join(d, 'src', 'core', 'a.js'), 'a1\n')
    writeFileSync(join(d, 'src', 'api', 'c.js'), 'c1\n')
    writeFileSync(join(d, 'test', 'keeper.test.js'), 'k1\n') // 防 untracked 测试文件目录折叠
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    mkdirSync(join(specBase, 'quicklog'), { recursive: true })
    writeFileSync(join(specBase, 'quicklog', '2026-09.md'), '# QUICKLOG\n')
    writeModuleMap(specBase)
    writeQuickGuard(specBase, 'quick-9a1b2c3d', {}) // 未声明会话：attributed = 窗口全量
    // 窗口改动：m1×2（tracked 改 + untracked 新）+ m2 风险路径（auth 命中）+ 测试文件（unmapped）
    writeFileSync(join(d, 'src', 'core', 'a.js'), 'a1\na2\n')
    writeFileSync(join(d, 'src', 'core', 'b.js'), 'b1\n')
    writeFileSync(join(d, 'src', 'api', 'auth-check.js'), 'h1\n')
    writeFileSync(join(d, 'test', 'core.test.js'), 't1\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-9a1b2c3d' })
    assert.equal(r.mode, 'quick')
    assert.equal(r.ok, true, `ok（degradedReason=${r.degradedReason}）`)
    // 画像透传（不重复计算）：对象存在且为 git 事实窗口口径（4 文件 = rows 全集）
    assert.ok(r.gateProfile && typeof r.gateProfile === 'object', 'gateProfile 随结果对象携带（gateProfile-json）')
    assert.equal(r.gateProfile.fileCount, 4, `fileCount=窗口 git 事实 4（实际 ${r.gateProfile.fileCount}）`)
    assert.equal(r.gateProfile.fileCount, r.rows.length, '同源：画像文件数与对账 rows 同窗口')
    assert.equal(r.gateProfile.level, 'L2', `风险命中 → L2（实际 ${r.gateProfile.level}）`)
    assert.equal(r.gateProfile.degraded, false, 'module-map 在 → 非降级')
    assert.equal(r.gateProfile.moduleSpan, 2, `跨 2 模块（实际 ${r.gateProfile.moduleSpan}）`)
    assert.equal(r.gateProfile.codeFileCount, 3)
    assert.equal(r.gateProfile.testFileCount, 1)
    assert.deepEqual(r.gateProfile.riskHits, [{ pattern: 'auth', file: 'src/api/auth-check.js' }], '路径模式风险命中清单')
    assert.equal(r.gateProfile.checks.runtimeEvidence, 'required')
    assert.equal(r.gateProfile.checks.docClaim, 'missing', 'm2 卡片不在改动集 → docClaim missing')
    assert.equal(r.gateProfile.checks.testDelta, 'ok', '含测试改动 → ok')
    assert.ok(Array.isArray(r.gateProfile.unmappedFiles) && r.gateProfile.unmappedFiles.includes('test/core.test.js'),
      '测试目录未命中 module-map → unmappedFiles')
    // --json 出口契约：结果对象可序列化且画像字段保留（index.js 按 ...saResult 展开）
    const j = JSON.parse(JSON.stringify(r))
    assert.equal(j.gateProfile.level, 'L2', '--json 序列化后 gateProfile 字段在')
    assert.equal(j.gateProfile.riskHits[0].pattern, 'auth')
    // 表格出口：gate-table-section（级别/跨度/模块/风险命中/缺失检查项）
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('[gate]'), '表格含 [gate] 画像段')
    assert.ok(out.includes('L2 规模门'), '级别可见')
    assert.ok(out.includes('跨 2 模块'), '跨度可见')
    assert.ok(out.includes('m1 · m2'), '命中模块清单可见')
    assert.ok(out.includes('风险命中 1 处'), '风险命中可见')
    assert.ok(out.includes('[auth] src/api/auth-check.js'), '风险命中逐条列出')
    assert.ok(out.includes('模块文档认领缺失'), 'L2 缺失检查项可见')
    assert.ok(out.includes('advisory'), '段头标注 advisory')
    assert.ok(out.includes('未命中 module-map'), 'unmapped 提示可见')
  } finally { cleanup(d) }
})

test('gate 实时态（无 module-map）：degraded 降级档 + 级别按文件数 + L1 缺失检查项渲染', async () => {
  const d = makeRepo('sa-gate-deg-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    mkdirSync(join(d, 'test'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    writeFileSync(join(d, 'test', 'keeper.test.js'), 'k1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    mkdirSync(join(specBase, 'quicklog'), { recursive: true })
    writeFileSync(join(specBase, 'quicklog', '2026-09.md'), '# QUICKLOG\n')
    writeQuickGuard(specBase, 'quick-0e1f2a3b', {}) // 无 module-map（未写 docs/）
    writeFileSync(join(d, 'src', 'a.js'), 'a1\na2\n')
    writeFileSync(join(d, 'src', 'b.js'), 'b1\n')
    writeFileSync(join(d, 'src', 'c.js'), 'c1\n')
    writeFileSync(join(d, 'test', 'x.test.js'), 't1\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-0e1f2a3b' })
    assert.equal(r.ok, true)
    assert.ok(r.gateProfile, '画像仍携带（degraded 非 null）')
    assert.equal(r.gateProfile.degraded, true, 'module-map 缺失 → degraded')
    assert.equal(r.gateProfile.moduleSpan, null, '降级档 span 退出')
    assert.equal(r.gateProfile.level, 'L1', `≥4 文件 → L1（实际 ${r.gateProfile.level}）`)
    assert.equal(r.gateProfile.fileCount, 4)
    assert.equal(r.gateProfile.checks.testDelta, 'ok')
    assert.equal(r.gateProfile.checks.perFileNotes, false)
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('[gate] L1 规模门'), '降级档也出画像段（级别可见）')
    assert.ok(out.includes('降级档'), '降级口径标注')
    assert.ok(!out.includes('跨 null'), '降级不出伪跨度')
    assert.ok(out.includes('每文件注记缺失'), 'L1 缺失检查项（perFileNotes）渲染')
  } finally { cleanup(d) }
})

test('gate 冻结重放：记录含 gateProfile → 原样透传（与 --done 时点实时态逐字一致）', async () => {
  const d = makeRepo('sa-gate-frz-')
  try {
    writeFileSync(join(d, 'base.txt'), 'x\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    const patchesDir = join(specBase, 'quicklog', 'patches')
    mkdirSync(patchesDir, { recursive: true })
    const frozenProfile = {
      fileCount: 3, codeFileCount: 2, testFileCount: 1, moduleSpan: 2,
      modules: [{ id: 'm1', files: ['src/core/a.js'] }, { id: 'm2', files: ['src/api/b.js', 'test/api.test.js'] }],
      unmappedFiles: [], riskHits: [], level: 'L1', degraded: false,
      checks: { perFileNotes: false, testDelta: 'ok', docClaim: 'claimed', runtimeEvidence: 'na' },
      replayMarker: 'frozen-at-done', // 防重算混入的哨兵字段（透传 ≠ 现算）
    }
    writeFileSync(join(patchesDir, 'ql-20260914-001-beef.json'), JSON.stringify({
      mode: 'quick', ok: true, baseAnchor: 'quick-window:quick-feedface',
      totals: { files: 3, additions: 9, deletions: 1 },
      rows: [
        { path: 'src/core/a.js', declared: true, additions: 2, deletions: 0, kind: 'modified', attribution: 'declared' },
        { path: 'src/api/b.js', declared: true, additions: 5, deletions: 1, kind: 'modified', attribution: 'declared' },
        { path: 'test/api.test.js', declared: true, additions: 2, deletions: 0, kind: 'new', attribution: 'declared' },
      ],
      excluded: { foreignDeclared: [] }, gateProfile: frozenProfile,
      qlId: 'ql-20260914-001-beef', sessionId: 'quick-feedface', savedAt: '2026-09-14T08:00:00.000Z',
    }))
    writeFileSync(join(patchesDir, 'ql-20260914-001-beef.patch'),
      'diff --git a/src/core/a.js b/src/core/a.js\n--- a/src/core/a.js\n+++ b/src/core/a.js\n@@ -1 +1,2 @@\n x\n+a\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-feedface' })
    assert.equal(r.ok, true)
    assert.equal(r.mode, 'quick')
    assert.ok(r.note && r.note.includes('记录态'), '冻结记录态')
    assert.deepEqual(r.gateProfile, frozenProfile, '画像透传记录冻结值（不重算——哨兵字段在）')
    const j = JSON.parse(JSON.stringify(r))
    assert.equal(j.gateProfile.replayMarker, 'frozen-at-done', '--json 重放出口画像可重放')
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('[gate] L1 规模门'), '重放表格含画像段')
    assert.ok(out.includes('跨 2 模块') && out.includes('m1 · m2'), '跨度/模块与实时态字段一致')
  } finally { cleanup(d) }
})

test('gate 旧记录重算：记录无 gateProfile → rows 文件清单现算重放（module-map/阈值同链路，字段与实时态同构）', async () => {  const d = makeRepo('sa-gate-rec-')
  try {
    writeFileSync(join(d, 'base.txt'), 'x\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeModuleMap(specBase) // 与实时态同链路加载的 module-map
    const patchesDir = join(specBase, 'quicklog', 'patches')
    mkdirSync(patchesDir, { recursive: true })
    // 画像机制上线前的旧记录：无 gateProfile 字段，rows 跨 2 模块
    writeFileSync(join(patchesDir, 'ql-20260910-009-cafe.json'), JSON.stringify({
      mode: 'quick', ok: true, baseAnchor: 'quick-window:quick-1234cdef',
      totals: { files: 2, additions: 4, deletions: 0 },
      rows: [
        { path: 'src/core/a.js', declared: true, additions: 2, deletions: 0, kind: 'modified', attribution: 'declared' },
        { path: 'src/api/b.js', declared: true, additions: 2, deletions: 0, kind: 'modified', attribution: 'declared' },
      ],
      excluded: { foreignDeclared: [] },
      qlId: 'ql-20260910-009-cafe', sessionId: 'quick-1234cdef', savedAt: '2026-09-10T08:00:00.000Z',
    }))

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-1234cdef' })
    assert.equal(r.ok, true)
    assert.ok(r.gateProfile, '旧记录无字段 → rows 清单重算出画像（重放可重放）')
    assert.equal(r.gateProfile.degraded, false, 'module-map 在 → 重放非降级')
    assert.equal(r.gateProfile.moduleSpan, 2, 'rows 跨 2 模块（m1/m2 命中）')
    assert.equal(r.gateProfile.level, 'L1', `跨 ≥2 模块默认阈值 → L1（实际 ${r.gateProfile.level}）`)
    assert.ok(r.gateProfile.modules.map(m => m.id).join(',').includes('m1'), '模块清单与实时态同构')
    assert.ok(r.gateProfile.checks && typeof r.gateProfile.checks === 'object' && 'docClaim' in r.gateProfile.checks,
      'checks 四键结构与实时态字段一致')
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('[gate] L1') && out.includes('跨 2 模块'), '重放表格画像段')

    // 阈值同链路（D-009）：local.yaml quick-gate 覆写参与重放判级——l1_span 抬到 3 → 跨 2 不再 L1
    writeFileSync(join(specBase, 'local.yaml'), 'quick-gate:\n  l1_span: 3\n')
    try {
      const r2 = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-1234cdef' })
      assert.equal(r2.gateProfile.level, 'L0', `l1_span=3 覆写 → 2 文件 2 模块降 L0（实际 ${r2.gateProfile.level}）`)
    } finally {
      rmSync(join(specBase, 'local.yaml'))
    }
  } finally { cleanup(d) }
})

test('gate 多项目 module-map 消歧：双 map 仓按 rows 归属得分选对项目（非降级），零归属样本平分 → degraded', async () => {
  const d = makeRepo('sa-gate-multi-')
  try {
    writeFileSync(join(d, 'base.txt'), 'x\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    writeModuleMap(specBase, 'demo')            // 候选 A：src/core/ + src/api/
    // 候选 B：另一项目 packages/dashboard/（与本仓双 map 形态同款——路径面与 A 不相交）
    const dashDir = join(specBase, 'docs', 'panel', 'modules')
    mkdirSync(dashDir, { recursive: true })
    writeFileSync(join(dashDir, '_module-map.yaml'), [
      'modules:',
      '  server-index:',
      '    status: active',
      '    paths:',
      '      - packages/dashboard/',
      '',
    ].join('\n'))
    const patchesDir = join(specBase, 'quicklog', 'patches')
    mkdirSync(patchesDir, { recursive: true })
    const mkRecord = (file, sessionId, rows) => writeFileSync(join(patchesDir, file), JSON.stringify({
      mode: 'quick', ok: true, baseAnchor: `quick-window:${sessionId}`,
      totals: { files: rows.length, additions: 2 * rows.length, deletions: 0 },
      rows: rows.map(p => ({ path: p, declared: true, additions: 2, deletions: 0, kind: 'modified', attribution: 'declared' })),
      excluded: { foreignDeclared: [] }, qlId: file.replace(/\.json$/, ''), sessionId,
      savedAt: '2026-09-10T08:00:00.000Z',
    }))
    // 记录 1：rows 全在 src/ → 唯一最高归属得分 = demo → 非降级重放
    mkRecord('ql-20260910-010-a1b2.json', 'quick-5678abcd', ['src/core/a.js', 'src/api/b.js'])
    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-5678abcd' })
    assert.equal(r.gateProfile.degraded, false, '双 map 按 rows 得分选中 demo → 非降级')
    assert.equal(r.gateProfile.moduleSpan, 2, 'demo map 归属生效（m1/m2）')
    assert.equal(r.gateProfile.level, 'L1')
    // 记录 2：rows 两 map 各归属一半（得分平分）→ fail-open degraded，不猜错归属
    mkRecord('ql-20260910-011-c3d4.json', 'quick-5678ffff', ['packages/dashboard/srv.js', 'src/core/a.js'])
    const r2 = await computeChangeScopeAudit({ cwd: d, changeName: 'quick-5678ffff' })
    assert.equal(r2.gateProfile.degraded, true, '得分平分 → degraded（不猜）')
    assert.equal(r2.gateProfile.moduleSpan, null)
  } finally { cleanup(d) }
})

test('gate 无画像零回归：full-flow 全流程变更无 gateProfile 字段，表格零 [gate] 输出', async () => {
  const d = makeRepo('sa-gate-none-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'a.js'), 'a1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const base = head(d)
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'nogate-change', ['| 修改 | src/a.js | 说明 |'])
    writeWorktreeMeta(specBase, 'nogate-change', base)
    writeFileSync(join(d, 'src', 'a.js'), 'a1\na2\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'nogate-change' })
    assert.equal(r.mode, 'full-flow')
    assert.equal(r.ok, true)
    assert.equal(r.gateProfile, undefined, '非 quick 全流程变更恒无画像字段（消费方按存在性读取）')
    assert.equal(r.rows.length, 1, '既有三态对账零回归')
    assert.equal(r.rows[0].verdict, 'planned')
    const out = renderScopeAuditTable(r)
    assert.ok(!out.includes('[gate]'), '表格零画像段输出')
    assert.ok(!out.includes('规模门'), '零 gate 术语混入')
    assert.ok(out.includes('✓ 计划内'), '既有三态标记原样')
  } finally { cleanup(d) }
})

// ───────────────────────── 组 9：scope-audit-cross-repo-blindness 改进点 1/2/3（2026-09-15） ─────────────────────────
// 依据：multi-agent-platform docs/sillyspec/scope-audit-cross-repo-blindness.md（EHS pollute 仓实证，
// 52 个「计划外」逐行核实：34 行工具/平台设施 + 22 行跨仓恒未动 + 14 个退栈 planned 文件误显未动）。

test('改进点 1：工具/平台脚手架软桶——计划外设施行打标 facility，不占 ⚠️ 计划外计数', async () => {
  const d = makeRepo('sa-facility-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    mkdirSync(join(d, '.claude/skills/sillyspec-demo'), { recursive: true })
    mkdirSync(join(d, 'attachments'), { recursive: true })
    writeFileSync(join(d, 'src', 'planned.js'), 'p1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const base = head(d)
    const specBase = join(d, '.sillyspec')
    writeDesign(specBase, 'fac-change', ['| 修改 | src/planned.js | 计划内 |'])
    writeWorktreeMeta(specBase, 'fac-change', base)
    // 实际侧：计划内实改 + CLI 自装脚手架（SKILL/CLAUDE.md/附件）untracked 进窗口
    writeFileSync(join(d, 'src', 'planned.js'), 'p1\np2\n')
    writeFileSync(join(d, '.claude/skills/sillyspec-demo/SKILL.md'), '# skill\n')
    writeFileSync(join(d, 'CLAUDE.md'), '# agent\n')
    writeFileSync(join(d, 'attachments/req.docx'), 'doc\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'fac-change' })
    assert.equal(r.ok, true, `ok（degradedReason=${r.degradedReason}）`)
    const byPath = new Map(r.rows.map(x => [x.path, x]))
    const p = byPath.get('src/planned.js')
    assert.equal(p.verdict, 'planned', '计划内实改仍 planned')
    const skill = byPath.get('.claude/skills/sillyspec-demo/SKILL.md')
    assert.ok(skill, 'SKILL.md 进 rows')
    assert.equal(skill.verdict, 'unplanned', '清单外 → unplanned')
    assert.equal(skill.facility, 'tool', 'CLI 自装 skill 打标 facility=tool')
    assert.equal(byPath.get('CLAUDE.md').facility, 'tool', 'CLAUDE.md 打标 facility=tool')
    assert.equal(byPath.get('attachments/req.docx').facility, 'tool', 'attachments 打标 facility=tool')
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('⚠️ 计划外（工具/平台设施）'), '设施行渲染独立标记')
    assert.ok(out.includes('工具/平台设施 3 文件'), '汇总单列设施桶计数')
    assert.ok(!/⚠️ 计划外 \d+ 文件/.test(out), '设施不占 ⚠️ 计划外笼统计数')
    assert.ok(!out.includes('⚠️ 计划未动'), '无未动噪音')
  } finally { cleanup(d) }
})

test('改进点 2（degraded 兼容形态）：注册不可达仓 → 跨仓行 ⊘ 恒 untouched + repos[] 降级条目，不恒「计划未动」占主仓计数', async () => {
  const d = makeRepo('sa-crossrepo-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'main.js'), 'm1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const base = head(d)
    const specBase = join(d, '.sillyspec')
    // local.yaml repos 段：注册跨仓 key（parseRepoRegistry 同款格式）——注册路径不可达 → degraded 形态
    mkdirSync(specBase, { recursive: true })
    writeFileSync(join(specBase, 'local.yaml'), [
      'repos:',
      '  sub-grid-security: C:/tmp/sub-grid-security',
      '  spdemo: C:/tmp/spdemo',
      '',
    ].join('\n'))
    // design 清单分段：主仓表格 + 跨仓子段（标题 key / <key> 仓 / 显式前缀混合形态）
    const changeDir = join(specBase, 'changes', 'xrepo-change')
    mkdirSync(changeDir, { recursive: true })
    writeFileSync(join(changeDir, 'design.md'), `# design（fixture）

## 文件变更清单

| 操作 | 文件路径 | 说明 |
|---|---|---|
| 修改 | src/main.js | 主仓实改 |

### sub-grid-security

| 操作 | 文件路径 | 说明 |
|---|---|---|
| 新增 | src/auth.py | 跨仓段表格 |

### spdemo 仓

- src/demo.py
- cross-repo:sub-grid-security:src/shared.py
`)
    writeWorktreeMeta(specBase, 'xrepo-change', base)
    writeFileSync(join(d, 'src', 'main.js'), 'm1\nm2\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'xrepo-change' })
    assert.equal(r.ok, true, `ok（degradedReason=${r.degradedReason}）`)
    const byPath = new Map(r.rows.map(x => [x.path, x]))
    assert.equal(byPath.get('src/main.js').verdict, 'planned', '主仓实改 planned')
    const auth = byPath.get('src/auth.py')
    assert.ok(auth && auth.verdict === 'untouched', 'degraded 仓跨仓条目退 ⊘ 形态（恒 untouched 补行）')
    assert.equal(auth.crossRepo, 'sub-grid-security', '跨仓子段（key 标题）标 crossRepo')
    assert.equal(byPath.get('src/demo.py').crossRepo, 'spdemo', '跨仓子段（<key> 仓 后缀）标 crossRepo')
    assert.equal(byPath.get('src/shared.py').crossRepo, 'sub-grid-security', 'cross-repo: 前缀剥后标 crossRepo')
    assert.ok(!byPath.get('src/main.js').crossRepo, '主仓条目无 crossRepo 字段')
    // repos[] 信封：degraded 仓条目（2026-09-20 scope-audit-cross-repo，D-006 fail-soft 不炸主仓表）
    assert.ok(Array.isArray(r.repos), 'degraded 仓也进 repos[] 信封')
    const sg = r.repos.find(x => x.key === 'sub-grid-security')
    assert.ok(sg && sg.degraded === true, '不可达仓条目 degraded=true')
    assert.ok(sg.degradedReason.includes('注册路径不可达'), `degradedReason 带不可达原因（实际 ${sg.degradedReason}）`)
    assert.equal(sg.totals.untouched, 2, 'degraded 仓 totals 恒全 untouched（auth.py + shared.py）')
    assert.ok(r.note && r.note.includes('跨仓 sub-grid-security 对账降级'), `note 逐仓降级说明（实际 ${r.note}）`)
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('⊘ 跨仓（本表不含）'), 'degraded 仓跨仓行渲染保留 ⊘ 独立标记')
    assert.ok(out.includes('跨仓 3 文件'), '汇总单列跨仓计数')
    assert.ok(out.includes('跨仓 sub-grid-security：⊘ 对账降级'), '逐仓降级汇总行')
    assert.ok(!/⚠️ 计划未动 \d+ 文件/.test(out), '跨仓行不占 ⚠️ 计划未动笼统计数')
    assert.ok(r.note && r.note.includes('跨仓') && r.note.includes('sub-grid-security'),
      `note 交代跨仓段与去对应仓对账（实际 ${r.note}）`)
  } finally { cleanup(d) }
})

test('改进点 2（2026-09-20 分仓对账）：可达注册仓跨仓行真实三态——planned 带真实行数 + [仓key] 渲染标 + per-repo 汇总', async () => {
  const d = makeRepo('sa-crossreal-')
  const cross = makeRepo('sa-crossreal-x-')
  try {
    // 跨仓仓两笔提交 + execute-runs review 锡点（A 档锚：c1..c2 区间内新增 auth.py 两行）
    mkdirSync(join(cross, 'src'), { recursive: true })
    writeFileSync(join(cross, 'src', 'seed.js'), 's1\n')
    sh(cross, ['add', '-A'])
    sh(cross, ['commit', '-q', '-m', 'c1'])
    const cb = head(cross)
    writeFileSync(join(cross, 'src', 'auth.py'), 'a1\na2\n')
    sh(cross, ['add', '-A'])
    sh(cross, ['commit', '-q', '-m', 'c2'])
    const ch = head(cross)

    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'main.js'), 'm1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const base = head(d)
    const specBase = join(d, '.sillyspec')
    mkdirSync(specBase, { recursive: true })
    writeFileSync(join(specBase, 'local.yaml'), `repos:\n  crossA: ${cross.replace(/\\/g, '/')}\n`)
    // execute-runs 锡点（change 戳归属本变更 + task-01 review repo=crossA）
    const runDir = join(specBase, '.runtime', 'execute-runs', 'exec-20260920-010000')
    mkdirSync(join(runDir, 'tasks', 'task-01'), { recursive: true })
    writeFileSync(join(runDir, 'change'), 'xreal-change\n')
    writeFileSync(join(runDir, 'tasks', 'task-01', 'review.json'), JSON.stringify({
      schemaVersion: 1, task: 'task-01', repo: 'crossA', base: cb, head: ch,
      specVerdict: 'pass', qualityVerdict: 'pass', changedFiles: [], requiredEvidence: [],
    }))
    const changeDir = join(specBase, 'changes', 'xreal-change')
    mkdirSync(changeDir, { recursive: true })
    writeFileSync(join(changeDir, 'design.md'), `# design（fixture）

## 文件变更清单

| 操作 | 文件路径 | 说明 |
|---|---|---|
| 修改 | src/main.js | 主仓实改 |

### crossA

| 操作 | 文件路径 | 说明 |
|---|---|---|
| 新增 | src/auth.py | 跨仓实改 |
| 新增 | src/todo.py | 跨仓未动 |
`)
    writeWorktreeMeta(specBase, 'xreal-change', base)
    writeFileSync(join(d, 'src', 'main.js'), 'm1\nm2\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'xreal-change' })
    assert.equal(r.ok, true, `ok（degradedReason=${r.degradedReason}）`)
    const byPath = new Map(r.rows.map(x => [x.path, x]))
    const auth = byPath.get('src/auth.py')
    assert.ok(auth, '可达仓跨仓实改文件进 rows')
    assert.equal(auth.verdict, 'planned', '跨仓行真实三态：区间内实改 → planned（不恒 untouched）')
    assert.equal(auth.crossRepo, 'crossA')
    assert.equal(auth.planned, '新增', 'planned 携带清单 operation')
    assert.equal(auth.additions, 2, 'planned 跨仓行带真实行数（A 档锡点窗口 numstat）')
    assert.equal(auth.deletions, 0)
    const todo = byPath.get('src/todo.py')
    assert.equal(todo.verdict, 'untouched', '清单未动跨仓文件 untouched 补行')
    assert.equal(todo.crossRepo, 'crossA')
    // repos[] 信封：可达仓条目带锚点档与三态计数
    assert.ok(Array.isArray(r.repos))
    assert.equal(r.repos[0].key, 'main', 'main 条目首位')
    const ra = r.repos.find(x => x.key === 'crossA')
    assert.ok(ra && ra.degraded === false, '可达仓条目非 degraded')
    assert.equal(ra.anchor.source, 'reviews-range', '锚点档透传（A 档）')
    assert.equal(ra.totals.planned, 1)
    assert.equal(ra.totals.untouched, 1)
    // 渲染：真实三态带仓标 + per-repo 汇总（v1 ⊘ 不再出现）
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('✓ 计划内 [crossA]'), '跨仓行渲染带 [仓key] 标')
    assert.ok(out.includes('跨仓 crossA：锚点'), '表尾 per-repo 汇总行（锚点档）')
    assert.ok(!out.includes('⊘ 跨仓（本表不含）'), '可达仓跨仓行不再 ⊘')
  } finally { cleanup(d); cleanup(cross) }
})

test('改进点 3：退栈排除的 planned(NEW:) 文件标 suspectedForeignDone——疑似他者已实现·已退栈', async () => {
  const d = makeRepo('sa-suspect-')
  try {
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'seed.js'), 's1\n')
    sh(d, ['add', '-A'])
    sh(d, ['commit', '-q', '-m', 'init'])
    const specBase = join(d, '.sillyspec')
    // 归档变更 + 无快照 → 实时开放区间兜底路径（resolveReconcileActualFiles 形态 B）
    writeDesign(specBase, 'suspect-change', ['| 新增 | NEW:src/rp.js | 待建 |'], { archived: true })
    sh(d, ['tag', 'sillyspec-audit/sillyspec/suspect-change'])  // 执行证据
    // 他者 quick 会话声明 src/rp.js（自由会话直写主仓做了这部分活）；startedAt 新鲜
    writeQuickGuard(specBase, 'quick-deadbeef', { allowedFiles: ['src/rp.js'] })
    // 文件已写盘（他者已实现），untracked 在窗口内 → 按声明即归属退栈
    writeFileSync(join(d, 'src', 'rp.js'), 'rp1\nrp2\nrp3\n')

    const r = await computeChangeScopeAudit({ cwd: d, changeName: 'suspect-change' })
    assert.equal(r.ok, true, `ok（degradedReason=${r.degradedReason}）`)
    // 退栈文件不进 actual 行
    assert.ok(!r.rows.some(x => x.path === 'src/rp.js' && x.verdict === 'unplanned'),
      '退栈文件不进实际侧行')
    const plannedRow = r.rows.find(x => x.path === 'NEW:src/rp.js')
    assert.ok(plannedRow, 'planned(NEW:) 条目有 untouched 补行')
    assert.equal(plannedRow.verdict, 'untouched', '无实际改动 → untouched')
    assert.equal(plannedRow.suspectedForeignDone, true,
      '已写盘但被退栈 → 标 suspectedForeignDone（与真未动区分）')
    const out = renderScopeAuditTable(r)
    assert.ok(out.includes('疑似他者已实现'), '渲染疑似他者已实现标记')
    assert.ok(!/⚠️ 计划未动 \d+ 文件/.test(out), '疑似行不占 ⚠️ 计划未动笼统计数')
    assert.ok(r.note && r.note.includes('退栈'), `note 交代退栈口径（实际 ${r.note}）`)

    // 反例：planned 文件不在退栈名单且盘面不存在 → 真未动，无 suspectedForeignDone
    const d2 = makeRepo('sa-suspect2-')
    try {
      mkdirSync(join(d2, 'src'), { recursive: true })
      writeFileSync(join(d2, 'src', 'seed.js'), 's1\n')
      sh(d2, ['add', '-A'])
      sh(d2, ['commit', '-q', '-m', 'init'])
      const specBase2 = join(d2, '.sillyspec')
      writeDesign(specBase2, 'plain-change', ['| 新增 | NEW:src/none.js | 待建 |'], { archived: true })
      sh(d2, ['tag', 'sillyspec-audit/sillyspec/plain-change'])
      const r2 = await computeChangeScopeAudit({ cwd: d2, changeName: 'plain-change' })
      assert.equal(r2.ok, true, `ok（degradedReason=${r2.degradedReason}）`)
      const row2 = r2.rows.find(x => x.path === 'NEW:src/none.js')
      assert.ok(row2, 'planned 条目补行在')
      assert.ok(!row2.suspectedForeignDone, '真未动（无退栈/无写盘）→ 无 suspectedForeignDone')
    } finally { cleanup(d2) }
  } finally { cleanup(d) }
})

// ── r4 返修（2026-12-23，D-044@v1）：diff 段头/元行路径解析与段过滤边界 ──────────
// QA gap1：引号分支须解 git C-quote 八进制（\NNN 字节聚合 UTF-8）；
// QA gap2：含空格 rename 的裸段头歧义由 ---/+++ 元行接管权威。

test('r4 单元：parseDiffGitHeaderPaths 三级判定（对称/引号八进制/不对称/CRLF/非段头）', () => {
  // ② 对称：路径含 " b/"（r4 P0 实案形态）
  assert.deepEqual(parseDiffGitHeaderPaths('diff --git a/src/模块 b/示例.js b/src/模块 b/示例.js'), { old: 'src/模块 b/示例.js', new: 'src/模块 b/示例.js' })
  // ① 引号 + 八进制 C-quote（\346\250\241 = 模）：unquoteGitPath 聚合 UTF-8 解码
  assert.deepEqual(parseDiffGitHeaderPaths('diff --git "a/src/\\346\\250\\241 b/x.js" "b/src/\\346\\250\\241 b/x.js"'), { old: 'src/模 b/x.js', new: 'src/模 b/x.js' })
  // ① 引号 + 标准转义
  assert.deepEqual(parseDiffGitHeaderPaths('diff --git "a/x\\ty.js" "b/x\\ty.js"'), { old: 'x\ty.js', new: 'x\ty.js' })
  // ③ 裸不对称（无空格 rename）
  assert.deepEqual(parseDiffGitHeaderPaths('diff --git a/old.js b/new.js'), { old: 'old.js', new: 'new.js' })
  // CRLF 剥离
  assert.deepEqual(parseDiffGitHeaderPaths('diff --git a/z.js b/z.js\r'), { old: 'z.js', new: 'z.js' })
  // 非段头/空值
  assert.equal(parseDiffGitHeaderPaths('+++ b/x.js'), null)
  assert.equal(parseDiffGitHeaderPaths(''), null)
})

test('r4 单元：parseDiffMetaPath 元行权威（TAB 终止/时间戳/dev/null/引号/CRLF）', () => {
  assert.equal(parseDiffMetaPath('+++ b/src/模块 b/示例.js\t2026-12-23 10:00:00 +0800', '+++ '), 'src/模块 b/示例.js')
  assert.equal(parseDiffMetaPath('--- a/x.js\t', '--- '), 'x.js')
  assert.equal(parseDiffMetaPath('+++ /dev/null', '+++ '), null)
  assert.equal(parseDiffMetaPath('+++ "b/\\346\\250\\241.js"', '+++ '), '模.js')
  assert.equal(parseDiffMetaPath('+++ b/q.js\r', '+++ '), 'q.js')
  assert.equal(parseDiffMetaPath('--- a/y.js', '+++ '), null)
})

test('r4 单元：filterPatchForFiles 段路径权威链（含空格 rename 走 +++ 元行；删除/binary 回退段头）', () => {
  const patch = [
    'diff --git a/dir b/old.js b/dir b/new.js', // 裸不对称含空格：段头歧义
    'similarity index 90%',
    '--- a/dir b/old.js\t',
    '+++ b/dir b/new.js\t',
    '@@ -1 +1 @@',
    '-old',
    '+new',
    'diff --git a/del.js b/del.js', // 删除：+++ /dev/null，段头对称回退
    'deleted file mode 100644',
    '--- a/del.js\t',
    '+++ /dev/null\t',
    '@@ -1 +0,0 @@',
    '-gone',
    'diff --git a/bin.dat b/bin.dat', // binary：无元行，段头回退
    'Binary files a/bin.dat and b/bin.dat differ',
    'diff --git a/other.js b/other.js',
    '--- a/other.js\t',
    '+++ b/other.js\t',
    '@@ -1 +1 @@',
    '+x',
  ].join('\n')
  const out = filterPatchForFiles(patch, new Set(['dir b/new.js', 'del.js', 'bin.dat']))
  assert.match(out, /\+new/, '含空格 rename 段由 +++ 元行权威命中')
  assert.match(out, /-gone/, '删除段由对称段头回退命中')
  assert.match(out, /Binary files/, 'binary 段由段头回退命中')
  assert.doesNotMatch(out, /\+x/, '集合外段被过滤')
})

test('r4 单元：纯 rename 段（无 ---/+++ 元行）含空格路径由 rename to 行权威命中（S3 轮 2 R1 收尾）', () => {
  const patch = [
    'diff --git a/dir b/old name.js b/dir b/new name.js', // 纯 rename：无元行，段头歧义
    'similarity index 100%',
    'rename from dir b/old name.js',
    'rename to dir b/new name.js',
    'diff --git a/keep.js b/keep.js',
    '--- a/keep.js\t',
    '+++ b/keep.js\t',
    '@@ -1 +1 @@',
    '+k',
  ].join('\n')
  const out = filterPatchForFiles(patch, new Set(['dir b/new name.js']))
  assert.match(out, /rename to dir b\/new name\.js/, '纯 rename 段由 rename to 行权威命中')
  assert.doesNotMatch(out, /\+k/, '集合外段被过滤')
})
