/**
 * change-ownership 消费面测试（2026-12-18-shared-repo-change-ownership task-03 + task-04）
 * 消费面 A（task-03）：T09 tick 候选面零夹带；T15 module-impact 输入归属面；T24 单会话旧口径回归；
 *   hunk-attribution 归属门 ownership 分桶。
 * 消费面 B（task-04）：T10/T11/T29 归档 pathspec 与 narrowed add 只含 own 蒸馏路径、不触碰他会话 staged；
 *   T12 dirty 门三流分流；T13/T31 签收三元锚点覆盖；T14 freeze_dirty 显式声明绑定当次内容；
 *   T16 冻结补丁只含 own hunk + excludedHunks/ownershipDigest；T16 扩展（Wave4 复审 W1/W2/W3）对齐逐块
 *   patchHash/Range 校验失配回退整文件留痕 fallbackWholeFile、ambiguousHunks 留痕口径、-U0 形态标注、
 *   byteEvidenceOnly own 整文件、冻结面 excluded 条目 reason；T17/T18/T19 评审漂移按 own 交付面 digest；
 *   T28/T37/T39 蒸馏凭证台账（只含实际写入、preStateTrusted 递归、afterHash 比对、写入点全量）；
 *   T32 预检与权威门同源；T33 完整流程与轻量流程蒸馏同台账。均 opts 可选、未传保持旧行为。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(here, '..')
// claimSessionId 解析链按设计 env 优先；测试进程跑在 Claude Code 工具 shell 内时该 env 真实存在 → 测试内清空隔离
delete process.env.CLAUDE_CODE_SESSION_ID
delete process.env.SILLYSPEC_SESSION_ID
const load = (name) => import(pathToFileURL(join(repoRoot, 'src', name)).href)
const co = await load('change-ownership.js')
const wc = await load('write-claims.js')
const { collectCandidateDeliverables } = await load('task-tick.js')
const { generateModuleImpactSkeleton } = await load('module-impact.js')
const { runHunkAttributionGate, renderHunkAttributionLines } = await load('hunk-attribution.js')

const tmpRoots = []
function mk(prefix) { const d = mkdtempSync(join(tmpdir(), prefix)); tmpRoots.push(d); return d }
test.after(() => { for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const CHANGE = '2026-12-19-own-change'
const OTHER = '2026-12-19-other-change'
const lines30 = () => Array.from({ length: 30 }, (_, i) => `l${i + 1}`)
const replaceLine = (lines, no, text) => { const out = [...lines]; out[no - 1] = text; return out }
const text = (lines) => lines.join('\n') + '\n'

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout
}

function makeRepo(prefix = 'co-c-', { aLines = lines30() } = {}) {
  const cwd = mk(prefix)
  git(cwd, ['init', '-q'])
  for (const [k, v] of [['user.email', 't@t.local'], ['user.name', 't'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) git(cwd, ['config', k, v])
  mkdirSync(join(cwd, 'src'))
  writeFileSync(join(cwd, 'src', 'a.js'), text(aLines))
  writeFileSync(join(cwd, 'src', 'b.js'), 'b1\nb2\nb3\n')
  writeFileSync(join(cwd, 'src', 'c.js'), 'c1\nc2\nc3\n')
  git(cwd, ['add', '.'])
  git(cwd, ['commit', '-q', '-m', 'base'])
  const base = git(cwd, ['rev-parse', 'HEAD']).trim()
  const specBase = join(cwd, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  return { cwd, specBase, base }
}

function commitFile(cwd, path, content, message) {
  writeFileSync(join(cwd, path), content)
  git(cwd, ['add', '--', path])
  git(cwd, ['commit', '-q', '-m', message])
  return git(cwd, ['rev-parse', 'HEAD']).trim()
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

/** 与钩子同口径的 verified claim（computeChangedAnchors 三元锚点）。 */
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

const statusOf = (cwd) => spawnSync('git', ['status', '--porcelain', '-uall'], { cwd, encoding: 'utf8' }).stdout
const entryAttr = (snap, p) => { const f = snap.files.find((x) => x.path === p); assert.ok(f, `快照应含 ${p}`); return f.attribution }

test('T09：tick 候选面零夹带——候选只列 own 且工作区改动的文件，他侧/归属不明剔除并计数；未传 ownership 保持旧口径', async () => {
  const r = makeRepo('co-c-t09-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  setupChange(r.specBase, OTHER, { baseline: r.base, declared: ['src/b.js'] })
  // own：a.js 有本变更 verified claim；他侧声明文件 b.js 无 claim；untracked c2.js 无声明无 claim
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines30(), 3, 'mine')))
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: text(lines30()), postText: text(replaceLine(lines30(), 3, 'mine')) })
  writeFileSync(join(r.cwd, 'src', 'b.js'), 'b1\nB2\nb3\n')
  writeFileSync(join(r.cwd, 'src', 'c2.js'), 'x\n')
  const snapshot = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const st = statusOf(r.cwd)
  const old = collectCandidateDeliverables({ statusPorcelain: st })
  const own = collectCandidateDeliverables({ statusPorcelain: st, ownership: snapshot })
  assert.deepEqual(old.candidates.sort(), ['src/a.js', 'src/b.js', 'src/c2.js']) // 旧口径：全部工作区改动（含他侧/不明）
  assert.deepEqual(own.candidates, ['src/a.js']) // ownership 口径：零夹带
  assert.equal(own.ownershipFiltered, true)
  assert.equal(own.excluded.foreign + own.excluded.ambiguous, 2)
  // legacyFallback 快照 → 回退旧口径
  assert.deepEqual(collectCandidateDeliverables({ statusPorcelain: st, ownership: { legacyFallback: true, files: [] } }).candidates.sort(), old.candidates.sort())
})

test('T15：module-impact 文件输入归属面——只含 own 路径（含 own hunk 所在混合文件与 own 工作区文件）；own 面为空返回 null', async () => {
  const r = makeRepo('co-c-t15-')
  mkdirSync(join(r.specBase, 'docs', 'proj', 'modules'), { recursive: true })
  writeFileSync(join(r.specBase, 'docs', 'proj', 'modules', '_module-map.yaml'), 'modules:\n  core:\n    paths: [src/]\n')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  // 已提交：a.js own 提交；b.js 他侧提交；c.js own+他侧混合提交
  commitFile(r.cwd, 'src/a.js', text(replaceLine(lines30(), 2, 'own')), `edit (${CHANGE} task-03)`)
  commitFile(r.cwd, 'src/b.js', 'b1\nB2\nb3\n', `edit (${OTHER} task-03)`)
  commitFile(r.cwd, 'src/c.js', 'c1\nown\nc3\n', `edit (${CHANGE} task-03)`)
  commitFile(r.cwd, 'src/c.js', 'c1\nown\npeer\n', `edit (${OTHER} task-03)`)
  // own 工作区改动：a.js 再改一行（verified claim）
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(replaceLine(lines30(), 2, 'own'), 5, 'wip')))
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: text(replaceLine(lines30(), 2, 'own')), postText: text(replaceLine(replaceLine(lines30(), 2, 'own'), 5, 'wip')) })
  const snapshot = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  // 设计口径：module-impact 面 = ownershipFacePaths（own 文件面：文件级 own 或含 hunk 级 own）；
  // c.js 的合并 hunk 为 ambiguous（own 行 + 他侧行同 hunk）→ 文件 ambiguous，不进 module-impact 面
  //（其 own 行由漂移面按 anchorOwnership 取，task-04）；b.js 他侧不进
  assert.deepEqual(co.ownershipFacePaths(snapshot), ['src/a.js'])
  assert.equal(entryAttr(snapshot, 'src/c.js'), 'ambiguous')
  const gen = generateModuleImpactSkeleton({ cwd: r.cwd, changeName: CHANGE, specDir: r.specBase, ownership: snapshot })
  assert.ok(gen, 'own 面非空应产出骨架')
  const filesInSkeleton = (gen.markdown.match(/src\/[a-z]\.js/g) || [])
  assert.ok(filesInSkeleton.includes('src/a.js'))
  assert.equal(filesInSkeleton.includes('src/b.js'), false, '他侧文件不得进入 module-impact 输入')
  assert.equal(filesInSkeleton.includes('src/c.js'), false, '混合（ambiguous）文件不进 module-impact 面（设计口径）')
  // own 面为空（空窗口 + 工作区还原干净）→ null（沿用既有语义）
  git(r.cwd, ['checkout', '--', 'src/a.js'])
  const empty = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1', opts: { baselineCommit: git(r.cwd, ['rev-parse', 'HEAD']).trim() } })
  assert.equal(co.ownershipFacePaths(empty).length, 0)
  assert.equal(generateModuleImpactSkeleton({ cwd: r.cwd, changeName: CHANGE, specDir: r.specBase, ownership: empty }), null)
  // 未传 ownership：旧行为（声明来源）仍可用
  const legacy = generateModuleImpactSkeleton({ cwd: r.cwd, changeName: CHANGE, specDir: r.specBase, sourceFiles: ['src/b.js'] })
  assert.ok(legacy && legacy.markdown.includes('src/b.js'))
})

test('T24（骨架）：单会话有 verified claims——ownership 口径候选与旧口径一致，无额外剔除', async () => {
  const r = makeRepo('co-c-t24-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js', 'src/b.js'] })
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines30(), 3, 'mine')))
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: text(lines30()), postText: text(replaceLine(lines30(), 3, 'mine')) })
  writeFileSync(join(r.cwd, 'src', 'b.js'), 'b1\nB2\nb3\n')
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/b.js', preText: 'b1\nb2\nb3\n', postText: 'b1\nB2\nb3\n', toolUseId: 't2' })
  const snapshot = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const st = statusOf(r.cwd)
  const old = collectCandidateDeliverables({ statusPorcelain: st })
  const own = collectCandidateDeliverables({ statusPorcelain: st, ownership: snapshot })
  assert.deepEqual(own.candidates.sort(), old.candidates.sort())
  assert.equal(own.excluded.foreign + own.excluded.ambiguous, 0)
})

test('hunk 归属门：ownership 分桶——无 own 行→他侧归因、同文件混合→竞争；未传保持旧行为；degraded 文件回退旧实现', async () => {
  const r = makeRepo('co-c-gate-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js', 'src/c.js'] })
  commitFile(r.cwd, 'src/a.js', text(replaceLine(lines30(), 2, 'own')), `edit (${CHANGE} task-03)`)
  commitFile(r.cwd, 'src/b.js', 'b1\nB2\nb3\n', `edit (${OTHER} task-03)`)
  commitFile(r.cwd, 'src/c.js', 'c1\nown\nc3\n', `edit (${CHANGE} task-03)`)
  commitFile(r.cwd, 'src/c.js', 'c1\nown\npeer\n', `edit (${OTHER} task-03)`)
  const committed = ['src/a.js', 'src/b.js', 'src/c.js']
  const snapshot = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const gitFn = (cwd, args) => git(cwd, args)
  const withOwn = await runHunkAttributionGate({ cwd: r.cwd, specBase: r.specBase, changeName: CHANGE, baselineCommit: r.base, committedFiles: committed, gitFn, ownership: snapshot })
  assert.equal(withOwn.faceCount, 3)
  assert.deepEqual(withOwn.unattributed, [])
  assert.equal(withOwn.foreignByCommit.length, 1)
  assert.equal(withOwn.foreignByCommit[0].file, 'src/b.js')
  assert.equal(withOwn.foreignByCommit[0].ownershipForeign, true)
  assert.deepEqual(withOwn.foreignByCommit[0].owners, [OTHER])
  assert.equal(withOwn.contended.length, 1)
  assert.equal(withOwn.contended[0].file, 'src/c.js')
  assert.equal(withOwn.contended[0].byOwnership, true)
  assert.equal(withOwn.ok, false) // 混合提交 → 竞争在场
  const lines = renderHunkAttributionLines(withOwn)
  assert.ok(lines.some((l) => l.includes('他侧归因（ownership hunk 级）') && l.includes('src/b.js')))
  assert.ok(lines.some((l) => l.includes('同文件混合提交（ownership）') && l.includes('src/c.js')))
  // 未传 ownership：旧行为——b.js 走提交事实他侧归因（他侧具名提交），c.js 在声明面内不查 → ok true
  const legacy = await runHunkAttributionGate({ cwd: r.cwd, specBase: r.specBase, changeName: CHANGE, baselineCommit: r.base, committedFiles: committed, gitFn })
  assert.equal(legacy.contended.length, 0)
  assert.equal(legacy.ok, true)
  assert.ok(legacy.foreignByCommit.some((x) => x.file === 'src/b.js' && !x.ownershipForeign))
  // 单文件 degraded → 需要完整性的结论回退旧实现：c.js 标 degraded 且 own 锚点缺失（证据不全）→ 不判他侧归因/混合
  const degradedSnap = { ...snapshot, files: snapshot.files.map((f) => (f.path === 'src/c.js' ? { ...f, degraded: true, hunks: f.hunks.map((h) => ({ ...h, anchorOwnership: h.anchorOwnership.map((o) => (o === 'own' ? 'ambiguous' : o)) })) } : f)) }
  const dg = await runHunkAttributionGate({ cwd: r.cwd, specBase: r.specBase, changeName: CHANGE, baselineCommit: r.base, committedFiles: committed, gitFn, ownership: degradedSnap })
  assert.equal(dg.contended.some((c) => c.file === 'src/c.js'), false)
  assert.equal(dg.foreignByCommit.some((x) => x.file === 'src/c.js'), false)
  assert.equal(dg.ok, true)
  // degraded 但 own 行与他侧行同时在场（正向证据）→ 仍判确定的混合
  const degradedMixed = { ...snapshot, files: snapshot.files.map((f) => (f.path === 'src/c.js' ? { ...f, degraded: true } : f)) }
  const dm = await runHunkAttributionGate({ cwd: r.cwd, specBase: r.specBase, changeName: CHANGE, baselineCommit: r.base, committedFiles: committed, gitFn, ownership: degradedMixed })
  assert.equal(dm.contended.some((c) => c.file === 'src/c.js' && c.byOwnership), true)
  // legacyFallback 快照 → 整体旧实现
  const lf = await runHunkAttributionGate({ cwd: r.cwd, specBase: r.specBase, changeName: CHANGE, baselineCommit: r.base, committedFiles: committed, gitFn, ownership: { legacyFallback: true, files: [], commits: [] } })
  assert.equal(lf.contended.length, 0)
  assert.equal(lf.ok, true)
})

// ══════════════ 消费面 B（task-04）══════════════
const fp = await load('flow-parity.js')
const ch = await load('run/complete-handlers.js')
const pre = await load('flow-preflight.js')
const { buildOwnHunkPatch, anchorsCoveredBy, workingHunkAnchors, ownershipHasOwn } = co
const { ownedDistillPathsFromLedger, appendCliClaimReceipts, readCliClaimReceipts, withReceipt } = wc

/** 提交面 + own 提交（带变更名）辅助。 */
function commitOwn(r, path, content, tag = 'task-04') { return commitFile(r.cwd, path, content, `edit (${CHANGE} ${tag})`) }
function commitPeer(r, path, content, tag = 'task-04') { return commitFile(r.cwd, path, content, `edit (${OTHER} ${tag})`) }

test('T10/T11：归档 pathspec 与 narrowed add 只含 own 蒸馏路径（台账可信凭证）；窗口内新增 staged 他侧文件不进命令、暂存内容逐字节不变', async () => {
  const r = makeRepo('co-c-t10-')
  const knowledge = join(r.specBase, 'knowledge', 'decisions')
  mkdirSync(knowledge, { recursive: true })
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  // A（本变更）经 withReceipt 实际写入 K1（新文件 → preStateTrusted）并写台账；B 直接写 K2 并 staged（无凭证）
  const k1 = join(knowledge, 'core.md')
  const k2 = join(knowledge, 'peer.md')
  const sink = []
  withReceipt(k1, () => { writeFileSync(k1, '# core\n'); return '# core\n' }, sink).path = '.sillyspec/knowledge/decisions/core.md'
  writeFileSync(k2, '# peer\n')
  git(r.cwd, ['add', '--', '.sillyspec/knowledge/decisions/peer.md'])
  git(r.cwd, ['add', '--', '.sillyspec/knowledge/decisions/core.md'])
  appendCliClaimReceipts({ specBase: r.specBase, change: CHANGE, entries: sink.map((x) => ({ ...x, source: 'decision-distill' })), repoRoot: r.cwd })
  const ledger = ownedDistillPathsFromLedger({ specBase: r.specBase, change: CHANGE, repoRoot: r.cwd })
  assert.equal(ledger.ok, true)
  assert.deepEqual(ledger.paths, ['.sillyspec/knowledge/decisions/core.md'])
  const staged = git(r.cwd, ['diff', '--cached', '--name-status'])
  const headTree = git(r.cwd, ['ls-tree', '-r', '--name-only', 'HEAD'])
  const res = ch.resolveArchiveCommitPathspecs({ changeName: CHANGE, stagedNameStatus: staged, headTreeFiles: headTree, existsFn: (p) => existsSync(join(r.cwd, p)), ownedDistillPaths: ledger.paths })
  assert.ok(res.pathspecs.includes('.sillyspec/knowledge/decisions/core.md'), 'own 蒸馏路径进 pathspec')
  assert.equal(res.pathspecs.includes('.sillyspec/knowledge/decisions/peer.md'), false, '他侧 staged 蒸馏文件不进 pathspec')
  assert.ok(res.dropped.includes('.sillyspec/knowledge/decisions/peer.md'), '他侧条目进 dropped 披露')
  // 未传 ownedDistillPaths → 旧口径（前缀全收）
  const legacy = ch.resolveArchiveCommitPathspecs({ changeName: CHANGE, stagedNameStatus: staged, headTreeFiles: headTree, existsFn: () => true })
  assert.ok(legacy.pathspecs.includes('.sillyspec/knowledge/decisions/peer.md'))
  // T11：打印→执行窗口他会话再 staged 一个新文件——按已打印 pathspec 提交不触碰它，其暂存内容逐字节不变
  const k3 = join(knowledge, 'late.md')
  writeFileSync(k3, '# late\n')
  git(r.cwd, ['add', '--', '.sillyspec/knowledge/decisions/late.md'])
  const stagedBlobBefore = git(r.cwd, ['ls-files', '-s', '--', '.sillyspec/knowledge/decisions/peer.md', '.sillyspec/knowledge/decisions/late.md'])
  git(r.cwd, ['commit', '-q', '-m', `chore(archive): ${CHANGE} 归档蒸馏留档`, '--', ...res.pathspecs])
  const stagedBlobAfter = git(r.cwd, ['ls-files', '-s', '--', '.sillyspec/knowledge/decisions/peer.md', '.sillyspec/knowledge/decisions/late.md'])
  assert.equal(stagedBlobBefore, stagedBlobAfter, '他会话 staged 条目（peer.md/late.md）暂存内容逐字节不变')
  assert.equal(git(r.cwd, ['status', '--porcelain', '--', '.sillyspec/knowledge/decisions/peer.md']).startsWith('A '), true, 'peer.md 仍在暂存区（未被提交、未被取消暂存）')
})

test('T29：他会话已 staged 同文件不同 hunk——narrowed add（台账口径）后其暂存内容逐字节保持不变', async () => {
  const r = makeRepo('co-c-t29-')
  const knowledge = join(r.specBase, 'knowledge')
  mkdirSync(join(knowledge, 'decisions'), { recursive: true })
  const shared = join(knowledge, 'decisions', 'shared.md')
  writeFileSync(shared, 'l1\nl2\nl3\nl4\n')
  git(r.cwd, ['add', '--', '.sillyspec/knowledge/decisions/shared.md'])
  git(r.cwd, ['commit', '-q', '-m', 'pre-base shared'])
  const base = git(r.cwd, ['rev-parse', 'HEAD']).trim()
  setupChange(r.specBase, CHANGE, { baseline: base })
  // 他会话 staged 第 2 行 hunk；本会话在工作区改第 4 行（未暂存）
  writeFileSync(shared, 'l1\nPEER\nl3\nl4\n')
  git(r.cwd, ['add', '--', '.sillyspec/knowledge/decisions/shared.md'])
  writeFileSync(shared, 'l1\nPEER\nl3\nMINE\n')
  const cachedBefore = git(r.cwd, ['diff', '--cached', '--', '.sillyspec/knowledge/decisions/shared.md'])
  const blobBefore = git(r.cwd, ['ls-files', '-s', '--', '.sillyspec/knowledge/decisions/shared.md'])
  // 台账口径 narrowed add：台账为空（本变更无可信蒸馏凭证）→ 不 add 该文件、不触碰他会话暂存
  ch.archiveNarrowedGitAdd({ cwd: r.cwd, specBase: r.specBase, destDir: join(r.specBase, 'changes', 'archive', CHANGE), destName: CHANGE, extraDocs: [], docTracking: 'platform', ownedDistillPaths: [], distillLedgerMissing: false })
  assert.equal(git(r.cwd, ['diff', '--cached', '--', '.sillyspec/knowledge/decisions/shared.md']), cachedBefore, '他会话 staged hunk 逐字节不变')
  assert.equal(git(r.cwd, ['ls-files', '-s', '--', '.sillyspec/knowledge/decisions/shared.md']), blobBefore, 'index blob 不变（本会话工作区改动未被 add）')
})

test('T12：dirty 门三流分流——own/ambiguous 进缺口（阻断语义同旧行为）、他侧声明排除、面外 advisory；--freeze-dirty 显式声明仅声明面内 ambiguous 并入', async () => {
  const r = makeRepo('co-c-t12-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js', 'src/b.js', 'src/c.js'] })
  setupChange(r.specBase, OTHER, { baseline: r.base, declared: ['src/peer-declared.js'] })
  // own：a.js 有本变更 claim；ambiguous：b.js 无 claim；他侧声明：peer-declared.js dirty；面外：outside.js（无声明）
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines30(), 3, 'mine')))
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: text(lines30()), postText: text(replaceLine(lines30(), 3, 'mine')) })
  writeFileSync(join(r.cwd, 'src', 'b.js'), 'b1\nB2\nb3\n')
  writeFileSync(join(r.cwd, 'src', 'peer-declared.js'), 'p\n')
  writeFileSync(join(r.cwd, 'src', 'outside.js'), 'o\n')
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const fz = fp.collectFreezeFiles({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, committed: [], exclusive: false, declaredPaths: ['src/a.js', 'src/b.js', 'src/c.js'], ownership: snap })
  assert.deepEqual(fz.dirtyWarned.sort(), ['src/a.js', 'src/b.js'], 'own 与 ambiguous 都进缺口（阻断语义与旧行为一致）')
  assert.equal(fz.dirtyWarned.includes('src/peer-declared.js'), false, '他侧声明 dirty 不入缺口')
  assert.deepEqual(fz.dirtyOutsideFace, ['src/outside.js'], '面外 dirty advisory')
  assert.deepEqual(fz.dirtyAdded, [], '共享主仓非 --freeze-dirty 不并入冻结面')
  // --freeze-dirty：own 直接并入；ambiguous 仅声明面内以 explicit-declaration 并入；面外 ambiguous 不并入
  const fz2 = fp.collectFreezeFiles({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, committed: [], exclusive: true, declaredPaths: ['src/a.js', 'src/b.js', 'src/c.js'], ownership: snap, freezeDirty: true })
  assert.deepEqual(fz2.dirtyAdded.sort(), ['src/a.js', 'src/b.js'])
  assert.deepEqual(fz2.explicitDeclared, ['src/b.js'], '声明面内 ambiguous 以 explicit-declaration 并入')
  assert.deepEqual(fz2.dirtyOutsideFace, ['src/outside.js'], '面外 ambiguous 不并入（advisory）')
  // 未传 ownership → 旧行为（全量非他侧声明并入）
  const fz3 = fp.collectFreezeFiles({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, committed: [], exclusive: true, declaredPaths: ['src/a.js', 'src/b.js', 'src/c.js'], freezeDirty: true })
  assert.ok(fz3.dirtyAdded.includes('src/outside.js'), '旧口径 --freeze-dirty 面外也全量并入（行为不变）')
})

test('T14：freeze_dirty 显式声明绑定当次内容哈希/锚点——匹配时 own(explicit-declaration)，声明后再改重新判 ambiguous', async () => {
  const r = makeRepo('co-c-t14-')
  const dir = setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines30(), 3, 'declared')))
  const snap0 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(entryAttr(snap0, 'src/a.js'), 'ambiguous', '无声明无 claim → ambiguous（声明面不自动 own）')
  const content = readFileSync(join(r.cwd, 'src', 'a.js'), 'utf8')
  writeFileSync(join(dir, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${r.base}\nfreeze_dirty:\n  files:\n    - path: src/a.js\n      contentSha256: ${wc.sha256Text(content)}\n`)
  const snap1 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const f1 = snap1.files.find((x) => x.path === 'src/a.js')
  assert.equal(f1.attribution, 'own')
  assert.equal(f1.hunks.find((h) => h.side === 'unstaged').basis, 'explicit-declaration')
  // 声明后再次修改 → 内容哈希不匹配旧记录 → 重新判 ambiguous（禁止一次声明永久认领）
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(replaceLine(lines30(), 3, 'declared'), 5, 'later')))
  const snap2 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(entryAttr(snap2, 'src/a.js'), 'ambiguous')
  assert.deepEqual(co.ownedWorkingFiles(snap2), [])
})

test('T13/T31：--accept-dirty-gap 签收按三元锚点覆盖——同位置免拦，新增 hunk 或撤销后异位重现相同修改重新进缺口', async () => {
  const r = makeRepo('co-c-t31-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines30(), 3, 'x')))
  const snap1 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const accepted = { at: 't', files: ['src/a.js'], hunks: { 'src/a.js': workingHunkAnchors(snap1, 'src/a.js') } }
  assert.equal(fp.acceptedGapCovers(accepted, 'src/a.js', snap1), true, '同位置同内容 → 已签收免拦')
  // 新增 hunk（同文件第 20 行）→ 未覆盖
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(replaceLine(lines30(), 3, 'x'), 20, 'y')))
  const snap2 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(fp.acceptedGapCovers(accepted, 'src/a.js', snap2), false, '新增 hunk → 重新进缺口')
  // 撤销后在异位（第 17 行）重现相同修改：contentKey/contextKey 相同、lineNo 不同 → 未覆盖
  const lines = lines30(); lines[1] = 'dup'; lines[16] = 'dup'; lines[15] = lines[0]; lines[17] = lines[2]
  git(r.cwd, ['checkout', '--', 'src/a.js'])
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(lines))
  git(r.cwd, ['add', '--', 'src/a.js']); git(r.cwd, ['commit', '-q', '-m', 'dup layout'])
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines, 2, 'x')))
  const snapA = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const acceptedB = { files: ['src/a.js'], hunks: { 'src/a.js': workingHunkAnchors(snapA, 'src/a.js') } }
  git(r.cwd, ['checkout', '--', 'src/a.js'])
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines, 17, 'x'))) // 异位同内容同上下文
  const snapB = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(anchorsCoveredBy(acceptedB.hunks['src/a.js'], workingHunkAnchors(snapB, 'src/a.js')), false, '异位重现三元键不同 → 未覆盖')
  assert.equal(fp.acceptedGapCovers(acceptedB, 'src/a.js', snapB), false)
  // 旧式仅 files 清单（无锚点记录）→ 文件级判定向后兼容
  assert.equal(fp.acceptedGapCovers({ files: ['src/a.js'] }, 'src/a.js', snapB), true)
})

test('T16：冻结补丁只含 own hunk（anchorOwnership）——foreign hunk 进 excludedHunks，ownershipDigest 入 change-patch.json；混合 hunk 留痕 mixedHunks', async () => {
  const r = makeRepo('co-c-t16-', { aLines: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  // a.js：own 行 2 / 他侧行 6 / own 行 3 → 两个 own hunk + 一个独立 foreign hunk
  commitOwn(r, 'src/a.js', 'a\nOWN\nc\nd\ne\nf\ng\n')
  commitPeer(r, 'src/a.js', 'a\nOWN\nc\nd\ne\nPEER\ng\n')
  commitOwn(r, 'src/a.js', 'a\nOWN\nOWN2\nd\ne\nPEER\ng\n')
  // c.js：own 改行 2、他侧改相邻行 3 → 同一 git hunk 内 own+foreign 混合
  commitOwn(r, 'src/c.js', 'c1\nOWNC\nc3\n')
  commitPeer(r, 'src/c.js', 'c1\nOWNC\nPEERC\n')
  commitPeer(r, 'src/b.js', 'b1\nPEERB\nb3\n') // 整文件他侧
  const head = git(r.cwd, ['rev-parse', 'HEAD']).trim()
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const face = fp.filterCommittedFace(['src/a.js', 'src/b.js', 'src/c.js'], `.sillyspec/changes/${CHANGE}/`, { cwd: r.cwd, specBase: r.specBase, baselineCommit: r.base, ownership: snap, returnExcluded: true })
  assert.deepEqual(face.files, ['src/a.js', 'src/c.js'], '整文件他侧（b.js）不进冻结面；own hunk 所在混合文件（c.js）进入')
  assert.deepEqual(face.excluded, [{ path: 'src/b.js', reason: 'committed-by-other' }], '裁决①：excluded 条目带 reason')
  const { patchText, excludedHunks, mixedHunks } = buildOwnHunkPatch({ cwd: r.cwd, baseline: r.base, head, files: face.files, ownership: snap, gitFn: (args) => git(r.cwd, args) })
  assert.ok(patchText.includes('+OWN\n') && patchText.includes('+OWN2'), 'own 行进补丁')
  assert.equal(patchText.includes('+PEER\n'), false, '纯他侧 hunk（PEER）不进补丁')
  assert.ok(excludedHunks.some((h) => h.file === 'src/a.js' && h.attribution === 'foreign'), '剔除 hunk 留痕 excludedHunks')
  assert.equal(mixedHunks.length, 1, 'own+他侧同 hunk（OWNC/PEERC）保留并留痕 mixedHunks')
  assert.equal(mixedHunks[0].file, 'src/c.js')
  assert.ok(patchText.includes('+PEERC'), '混合 hunk（含 own 行）整块保留')
  // writeCloseTraceArtifacts meta 透传 ownershipDigest/excludedHunks
  const changeDir = join(r.specBase, 'changes', CHANGE)
  fp.writeCloseTraceArtifacts({ changeDir, change: CHANGE, baseline: r.base, head, files: face.files, patchText, savedAt: 't', snapObj: {}, meta: { ownershipDigest: snap.digest, excludedHunks, mixedHunks } })
  const meta = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8'))
  assert.equal(meta.ownershipDigest, snap.digest)
  assert.deepEqual(meta.excludedHunks, excludedHunks)
  assert.equal(meta.files.includes('src/b.js'), false)
})

test('T16 扩展（Wave4 复审 W1/W2/W3）：冻结补丁对齐逐块校验——快照陈旧块数巧合相等回退整文件并留痕 fallbackWholeFile；块数失配同回退；own+ambiguous 同 hunk 留痕 ambiguousHunks；-U0 形态标注；byteEvidenceOnly own 整文件；excluded 条目带 reason', async () => {
  const r = makeRepo('co-c-t16x-', { aLines: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  commitOwn(r, 'src/a.js', 'a\nOWN\nc\nd\ne\nf\ng\n')
  commitPeer(r, 'src/a.js', 'a\nOWN\nc\nd\ne\nPEER\ng\n')
  const head1 = commitOwn(r, 'src/a.js', 'a\nOWN\nOWN2\nd\ne\nPEER\ng\n')
  const stale = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const gitFn = (args) => git(r.cwd, args)
  // 对照：同 HEAD 快照 → 逐块对齐成功：own hunk 保留、foreign hunk 剔除留痕、无回退、-U0 形态标注（W3）
  const ok = buildOwnHunkPatch({ cwd: r.cwd, baseline: r.base, head: head1, files: ['src/a.js'], ownership: stale, gitFn })
  assert.deepEqual(ok.fallbackWholeFile, [])
  assert.deepEqual(ok.hunkFilteredFiles, ['src/a.js'])
  assert.equal(ok.applyHint, 'git apply --unidiff-zero', '经 hunk 级过滤的补丁为 -U0 形态（apply 需 --unidiff-zero）')
  assert.equal(ok.patchText.includes('+PEER\n'), false)
  // W2：快照后新 own 提交（OWN3 与 PEER 相邻合并入同一 hunk）→ -U0 块数与旧快照巧合相等，仅比块数会错位
  const head2 = commitOwn(r, 'src/a.js', 'a\nOWN\nOWN2\nd\ne\nPEER\nOWN3\ng\n')
  const w2 = buildOwnHunkPatch({ cwd: r.cwd, baseline: r.base, head: head2, files: ['src/a.js'], ownership: stale, gitFn })
  assert.equal(w2.patchText.includes('+OWN3'), true, 'W2：own 新行不得按旧快照标签整块剔除（漏出冻结补丁）')
  assert.deepEqual(w2.fallbackWholeFile.map((x) => [x.file, x.reason]), [['src/a.js', 'patch-hash-mismatch']], '逐块 patchHash 失配 → 整文件回退并留痕')
  assert.equal(w2.patchText.includes('+PEER\n'), true, '整文件回退是保守面：宁含他侧行不漏 own 行（留痕供人工核）')
  assert.deepEqual(w2.excludedHunks, [], '回退整文件 → 不按旧快照剔除任何 hunk')
  assert.deepEqual(w2.hunkFilteredFiles, [])
  assert.equal(w2.applyHint, null, '整文件条目为 --binary 默认上下文，无需 --unidiff-zero')
  // 块数失配：快照 committed hunk 数 ≠ 当前 -U0 块数 → 同样回退整文件并留痕
  const mockedCount = { ...stale, files: stale.files.map((f) => (f.path === 'src/a.js' ? { ...f, hunks: [...f.hunks, ...f.hunks.filter((h) => h.side === 'committed').slice(0, 1)] } : f)) }
  const cnt = buildOwnHunkPatch({ cwd: r.cwd, baseline: r.base, head: head1, files: ['src/a.js'], ownership: mockedCount, gitFn })
  assert.deepEqual(cnt.fallbackWholeFile.map((x) => [x.file, x.reason]), [['src/a.js', 'block-count-mismatch']])
  assert.equal(cnt.patchText.includes('+PEER\n'), true)
  // W1：own+ambiguous 同 hunk（无 foreign 锚点）→ 保留；mixedHunks 只记确定混合（own+foreign），own+ambiguous 记 ambiguousHunks
  const amb = { ...stale, files: stale.files.map((f) => {
    let ci = -1
    return f.path === 'src/a.js' ? { ...f, hunks: f.hunks.map((h) => { if (h.side !== 'committed') return h; ci++; return ci === 0 ? { ...h, attribution: 'ambiguous', anchorOwnership: h.anchorOwnership.map((o, j) => (j === 0 ? 'own' : 'ambiguous')) } : h }) } : f
  }) }
  const w1 = buildOwnHunkPatch({ cwd: r.cwd, baseline: r.base, head: head1, files: ['src/a.js'], ownership: amb, gitFn })
  assert.equal(w1.patchText.includes('+OWN\n'), true, 'W1：有 own 锚点的 hunk 保留')
  assert.equal(w1.mixedHunks.length, 0, 'own+ambiguous 不进 mixedHunks（仅 own+foreign 确定混合）')
  assert.deepEqual(w1.ambiguousHunks.map((x) => x.file), ['src/a.js'], 'own+ambiguous 保留并留痕 ambiguousHunks')
  assert.deepEqual(w1.fallbackWholeFile, [])
  // byteEvidenceOnly own（有损文本：锚点不参与，该侧 blob 为证据 fileLevelOwned.committed）→ 整文件 diff，属既定路径非回退
  const byteOwn = { ...stale, files: stale.files.map((f) => (f.path === 'src/a.js' ? { ...f, attribution: 'own', fileLevelOwned: { committed: 'blob' }, hunks: f.hunks.map((h) => (h.side === 'committed' ? { ...h, anchorOwnership: h.anchorOwnership.map(() => 'ambiguous'), byteEvidenceOnly: true } : h)) } : f)) }
  const bo = buildOwnHunkPatch({ cwd: r.cwd, baseline: r.base, head: head1, files: ['src/a.js'], ownership: byteOwn, gitFn })
  assert.equal(bo.patchText.includes('+OWN\n') && bo.patchText.includes('+PEER\n'), true, 'byteEvidenceOnly own → 整文件（该侧 blob 即证据，不按锚点剔除）')
  assert.deepEqual(bo.fallbackWholeFile, [])
  assert.deepEqual(bo.hunkFilteredFiles, [])
  // 裁决①：冻结面 excluded 条目带 reason——提交归属他侧 vs 无 own 证据两段分别标注
  commitPeer(r, 'src/b.js', 'b1\nPEERB\nb3\n')
  commitFile(r.cwd, 'src/c.js', 'c1\nAMB\nc3\n', 'fix: something (task-04)') // 归属不明提交：非他侧（过提交归属段）、无 own 证据
  const snap2 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const face = fp.filterCommittedFace(['src/a.js', 'src/b.js', 'src/c.js'], `.sillyspec/changes/${CHANGE}/`, { cwd: r.cwd, specBase: r.specBase, baselineCommit: r.base, ownership: snap2, returnExcluded: true })
  assert.deepEqual(face.files, ['src/a.js'])
  assert.deepEqual(face.excluded, [{ path: 'src/b.js', reason: 'committed-by-other' }, { path: 'src/c.js', reason: 'no-own-evidence' }])
  // 未传 ownership → 旧口径 excluded 仍可用（仅提交归属段），条目同带 reason
  const legacyFace = fp.filterCommittedFace(['src/a.js', 'src/b.js', 'src/c.js'], `.sillyspec/changes/${CHANGE}/`, { cwd: r.cwd, specBase: r.specBase, baselineCommit: r.base, returnExcluded: true })
  assert.deepEqual(legacyFace.excluded, [{ path: 'src/b.js', reason: 'committed-by-other' }])
})

test('T17/T18/T19：评审漂移按 own 交付面 digest——他侧提交不触发；own 行变化触发；治理面豁免；归属不明提交触及 own 文件点名；旧冻结件回退旧判定', async () => {
  const r = makeRepo('co-c-t17-', { aLines: ['a', 'b', 'c', 'd'] })
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  commitOwn(r, 'src/a.js', 'a\nOWN\nc\nd\n')
  const freezeHead = git(r.cwd, ['rev-parse', 'HEAD']).trim()
  const snapF = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const frozenDigest = snapF.digest
  const driftArgs = { cwd: r.cwd, change: CHANGE, freezeHead, changesDirPrefix: '.sillyspec/changes/', declaredPaths: ['src/a.js'] }
  // T17：他侧提交（同文件他侧行 + 他文件）→ own digest 不变 → 不漂移
  commitPeer(r, 'src/a.js', 'a\nOWN\nc\nd\nPEER\n')
  commitPeer(r, 'src/z.js', 'z\n')
  const s17 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const d17 = fp.detectPatchDrift({ ...driftArgs, ownership: s17, frozenDigest })
  assert.equal(d17.drifted, false, '他侧提交不触发漂移')
  assert.equal(d17.digestDrifted, false)
  // 旧冻结件（缺 ownershipDigest）→ 回退旧提交归属判定：本例旧口径「声明面信号」把声明文件出现在窗口 diff
  // 判为漂移（四信号全失效兜底，不区分他侧提交）——这正是 ownership digest 口径要消除的误触发；回退即旧行为
  const d17Legacy = fp.detectPatchDrift({ ...driftArgs, ownership: s17, frozenDigest: null })
  assert.equal(d17Legacy.drifted, true)
  assert.equal(d17Legacy.declaredSignal, true, '旧冻结件回退旧判定（声明面信号口径，逐字不变）')
  // 未传 ownership → 同旧口径
  const d17NoSnap = fp.detectPatchDrift({ ...driftArgs })
  assert.equal(d17NoSnap.drifted, true)
  // T18a：本变更改 own 行 → digest 变化 → 漂移
  commitOwn(r, 'src/a.js', 'a\nOWN-v2\nc\nd\nPEER\n')
  const s18 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const d18 = fp.detectPatchDrift({ ...driftArgs, ownership: s18, frozenDigest })
  assert.equal(d18.drifted, true, 'own 行内容变化 → 漂移')
  assert.equal(d18.governanceOnly, false)
  // T18b：仅改治理面（.sillyspec/**）→ digest 不变且 governanceOnly 豁免
  writeFileSync(join(r.specBase, 'changes', CHANGE, 'review.json'), '{}')
  git(r.cwd, ['add', '--', `.sillyspec/changes/${CHANGE}/review.json`])
  git(r.cwd, ['commit', '-q', '-m', `chore: review (${CHANGE} task-04)`])
  const s18b = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const d18b = fp.detectPatchDrift({ ...driftArgs, freezeHead: git(r.cwd, ['rev-parse', 'HEAD~1']).trim(), ownership: s18b, frozenDigest: s18b.digest })
  assert.equal(d18b.drifted, false, '仅治理面提交 → digest 不变不漂移')
  assert.equal(d18b.governanceOnly, true, 'governanceOnly 豁免保留')
  // T19：归属不明提交（带 task token、无变更名、不触及变更目录）改 own 文件 → 点名漂移
  writeFileSync(join(r.cwd, 'src', 'a.js'), 'a\nOWN-v2\nc\nd\nPEER\nAMB\n')
  git(r.cwd, ['add', '--', 'src/a.js'])
  git(r.cwd, ['commit', '-q', '-m', 'fix: something (task-04)'])
  const s19 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const d19 = fp.detectPatchDrift({ ...driftArgs, freezeHead: git(r.cwd, ['rev-parse', 'HEAD~1']).trim(), ownership: s19, frozenDigest: s19.digest })
  assert.equal(d19.drifted, true, '归属不明提交触及 own 文件 → 漂移')
  assert.ok(d19.ambiguousTouches.length === 1 && d19.ownCommits.some((c) => c.startsWith('[归属不明]')))
})

test('T24（扩展）：单会话 claims 齐全——冻结面/dirty 门/漂移 ownership 口径与旧口径一致，无额外剔除', async () => {
  const r = makeRepo('co-c-t24b-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js', 'src/b.js'] })
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines30(), 2, 'own')))
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: text(lines30()), postText: text(replaceLine(lines30(), 2, 'own')) })
  git(r.cwd, ['add', '--', 'src/a.js']); git(r.cwd, ['commit', '-q', '-m', `edit (${CHANGE} task-04)`])
  writeFileSync(join(r.cwd, 'src', 'b.js'), 'b1\nB2\nb3\n')
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/b.js', preText: 'b1\nb2\nb3\n', postText: 'b1\nB2\nb3\n', toolUseId: 't2' })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const face = fp.filterCommittedFace(['src/a.js'], `.sillyspec/changes/${CHANGE}/`, { cwd: r.cwd, specBase: r.specBase, baselineCommit: r.base, ownership: snap, returnExcluded: true })
  assert.deepEqual(face, { files: ['src/a.js'], excluded: [] }, 'own 提交面零剔除')
  const fz = fp.collectFreezeFiles({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, committed: face.files, exclusive: false, declaredPaths: ['src/a.js', 'src/b.js'], ownership: snap })
  assert.deepEqual(fz.dirtyWarned, ['src/b.js'], 'own dirty 仍进缺口（阻断语义同旧口径：未提交交付须处置）')
  assert.deepEqual(fz.dirtyForeign, [])
  assert.deepEqual(co.dirtyGapEntries(snap).own, ['src/b.js'])
})

test('T28/T37：蒸馏台账只含实际物理写入凭证——preStateTrusted 递归继承（脏前置不洗白）、writeVerified 与 afterHash 同时满足才进自动暂存', async () => {
  const r = makeRepo('co-c-t28-')
  const knowledge = join(r.specBase, 'knowledge', 'decisions')
  mkdirSync(knowledge, { recursive: true })
  const shared = join(knowledge, 'shared.md')
  writeFileSync(shared, 'l1\nl2\n')
  git(r.cwd, ['add', '.sillyspec']); git(r.cwd, ['commit', '-q', '-m', 'pre-base knowledge'])
  const base = git(r.cwd, ['rev-parse', 'HEAD']).trim()
  setupChange(r.specBase, CHANGE, { baseline: base })
  const sink = []
  // T28：B 写 K2（无凭证）；A 经 withReceipt 写 K1（新文件 → trusted）
  writeFileSync(join(knowledge, 'K2-peer.md'), '# K2 by B\n')
  withReceipt(join(knowledge, 'K1.md'), () => { writeFileSync(join(knowledge, 'K1.md'), '# K1\n'); return '# K1\n' }, sink).path = '.sillyspec/knowledge/decisions/K1.md'
  // T37：B 未提交行后 A 第一次写 shared（写前 ≠ HEAD → untrusted）；A 第二次再写（仍 untrusted，禁止洗白）
  writeFileSync(shared, 'l1\nPEER-DIRTY\n')
  const r1 = withReceipt(shared, () => { writeFileSync(shared, 'l1\nPEER-DIRTY\nA1\n'); return 'l1\nPEER-DIRTY\nA1\n' }, sink)
  r1.path = '.sillyspec/knowledge/decisions/shared.md'
  const r2 = withReceipt(shared, () => { writeFileSync(shared, 'l1\nPEER-DIRTY\nA1\nA2\n'); return 'l1\nPEER-DIRTY\nA1\nA2\n' }, sink)
  r2.path = '.sillyspec/knowledge/decisions/shared.md'
  // HEAD 干净链：另一文件直接自 HEAD 内容改写 → trusted
  const clean = join(knowledge, 'clean.md')
  writeFileSync(clean, 'c\n'); git(r.cwd, ['add', clean]); git(r.cwd, ['commit', '-q', '-m', 'pre-base clean'])
  writeFileSync(join(r.specBase, 'changes', CHANGE, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${git(r.cwd, ['rev-parse', 'HEAD']).trim()}\n`)
  const rc = withReceipt(clean, () => { writeFileSync(clean, 'c\nA\n'); return 'c\nA\n' }, sink)
  rc.path = '.sillyspec/knowledge/decisions/clean.md'
  assert.equal(appendCliClaimReceipts({ specBase: r.specBase, change: CHANGE, entries: sink.map((x) => ({ ...x, source: 'decision-distill' })), repoRoot: r.cwd }), true)
  const doc = readCliClaimReceipts({ specBase: r.specBase, change: CHANGE })
  const byPath = Object.fromEntries(doc.entries.map((e) => [e.path, e]))
  assert.equal(doc.entries.length, 4, '台账只含实际写入凭证（K2 由 B 写、无凭证 → 不在台账）')
  assert.equal(byPath['.sillyspec/knowledge/decisions/K1.md'].preStateTrusted, true, '新文件 → trusted')
  assert.equal(byPath['.sillyspec/knowledge/decisions/shared.md'] && doc.entries.filter((e) => e.path.endsWith('shared.md')).every((e) => e.preStateTrusted === false), true, '脏前置两次写入均 untrusted（禁止洗白）')
  assert.equal(byPath['.sillyspec/knowledge/decisions/clean.md'].preStateTrusted, true, 'HEAD 干净链 → trusted')
  const own = ownedDistillPathsFromLedger({ specBase: r.specBase, change: CHANGE, repoRoot: r.cwd })
  assert.deepEqual(own.paths, ['.sillyspec/knowledge/decisions/K1.md', '.sillyspec/knowledge/decisions/clean.md'], '只有可信且与磁盘一致的条目进自动暂存清单')
  assert.equal(own.excluded.some((x) => x.path.endsWith('shared.md') && /preStateTrusted=false/.test(x.reason)), true)
  // afterHash 与磁盘不一致（写后被他方改动）→ 排除
  writeFileSync(join(knowledge, 'K1.md'), '# K1 tampered\n')
  const own2 = ownedDistillPathsFromLedger({ specBase: r.specBase, change: CHANGE, repoRoot: r.cwd })
  assert.equal(own2.paths.includes('.sillyspec/knowledge/decisions/K1.md'), false)
  assert.ok(own2.excluded.some((x) => x.path.endsWith('K1.md') && /afterHash/.test(x.reason)))
  // 台账缺失 → ok=false（调用方输出「无归属蒸馏台账」，不回退前缀扫描）
  assert.equal(ownedDistillPathsFromLedger({ specBase: r.specBase, change: 'no-such-change', repoRoot: r.cwd }).ok, false)
})

test('T39：凭证完整性——decision-distill（域文件 + INDEX 路由）/ fr-index / appendChangeIndexEntries 的全部实际物理写入路径入账', async () => {
  const r = makeRepo('co-c-t39-')
  const specBase = r.specBase
  const knowledgeRoot = join(specBase, 'knowledge')
  mkdirSync(knowledgeRoot, { recursive: true })
  const changeDir = join(specBase, 'changes', CHANGE)
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(changeDir, 'decisions.md'), '# Decisions\n\n## D-001@v1 决策甲\n- type: architecture\n- status: confirmed\n- 模块域: core\n- answer: 理由\n')
  writeFileSync(join(changeDir, 'requirements.md'), '# R\n\n### FR-01: 用户登录\n#### 场景：正常登录\n')
  const { distillIntoKnowledge } = await load('decision-distill.js')
  const res = distillIntoKnowledge(changeDir, knowledgeRoot, 'h1', null)
  assert.ok(res.receipts.length >= 2, `决策蒸馏凭证含域文件与 INDEX（实际 ${res.receipts.map((x) => x.path).join(',')}）`)
  assert.ok(res.receipts.some((x) => x.path === '.sillyspec/knowledge/decisions/core.md'), '域文件入账')
  assert.ok(res.receipts.some((x) => x.path === '.sillyspec/knowledge/INDEX.md'), 'INDEX 路由更新入账')
  assert.ok(res.receipts.every((x) => typeof x.afterHash === 'string' && x.writeVerified === true), '凭证 afterHash 由实际写入内容计算且与磁盘一致')
  const { indexRequirements } = await load('fr-index.js')
  const fr = indexRequirements({ changeDir, knowledgeRoot, headHash: 'h1' })
  assert.ok(fr.receipts.some((x) => x.path.startsWith('.sillyspec/knowledge/fr/')), 'FR 域文件入账')
  // appendChangeIndexEntries：模块卡 sidecar/changelog 回写入账（卡先入库 HEAD → 写前=HEAD → 可信链）
  mkdirSync(join(specBase, 'docs', 'proj', 'modules'), { recursive: true })
  const card = join(specBase, 'docs', 'proj', 'modules', 'core.md')
  writeFileSync(card, '# core\n\n## 变更索引\n\n| 日期 | 变更 | 摘要 |\n|---|---|---|\n')
  git(r.cwd, ['add', '--', '.sillyspec/docs/proj/modules/core.md'])
  git(r.cwd, ['commit', '-q', '-m', 'pre-base card'])
  const wr = fp.appendChangeIndexEntries({ specBase, modules: [{ id: 'core', doc: 'docs/proj/modules/core.md' }], change: CHANGE, summary: '摘要', date: '2026-12-20' })
  assert.equal(wr.appended.length, 1)
  assert.equal(wr.receipts.length, 1)
  assert.equal(wr.receipts[0].path, '.sillyspec/docs/proj/modules/core.md', '模块卡回写真实路径入账（仓根相对）')
  // 台账落盘后 preStateTrusted 判定成立（新文件/HEAD 链）
  assert.equal(appendCliClaimReceipts({ specBase, change: CHANGE, entries: [...res.receipts, ...fr.receipts, ...wr.receipts].map((x) => ({ ...x, source: 'test' })), repoRoot: r.cwd }), true)
  const own = ownedDistillPathsFromLedger({ specBase, change: CHANGE, repoRoot: r.cwd })
  for (const p of ['.sillyspec/knowledge/decisions/core.md', '.sillyspec/knowledge/INDEX.md', '.sillyspec/docs/proj/modules/core.md']) {
    assert.ok(own.paths.includes(p), `${p} 进自动暂存清单`)
  }
})

test('T33：完整流程 archive-distill 与轻量 flow 蒸馏写同一台账、同结构与归属规则', async () => {
  const r = makeRepo('co-c-t33-')
  const specBase = r.specBase
  const knowledgeRoot = join(specBase, 'knowledge')
  mkdirSync(knowledgeRoot, { recursive: true })
  const changeDir = join(specBase, 'changes', CHANGE)
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(changeDir, 'decisions.md'), '# Decisions\n\n## D-001@v1 决策乙\n- type: architecture\n- status: confirmed\n- 模块域: core\n- answer: 理由\n')
  writeFileSync(join(changeDir, 'requirements.md'), '# R\n\n### FR-01: 用户登录\n#### 场景：正常登录\n')
  const { executeArchiveDistill } = await load('run/archive-distill.js')
  const buf = []
  const ol = console.log; const ow = console.warn
  console.log = (...a) => buf.push(a.map(String).join(' ')); console.warn = (...a) => buf.push(a.map(String).join(' '))
  try { await executeArchiveDistill({ cwd: r.cwd, specBase, changeName: CHANGE }) } finally { console.log = ol; console.warn = ow }
  const doc = readCliClaimReceipts({ specBase, change: CHANGE })
  assert.ok(doc, '完整流程蒸馏后台账落盘（cli-claims 台账）')
  assert.equal(doc.schemaVersion, 1)
  assert.ok(doc.entries.length > 0)
  for (const e of doc.entries) {
    assert.equal(typeof e.preStateTrusted, 'boolean'); assert.equal(typeof e.writeVerified, 'boolean')
    assert.ok(['decision-distill', 'fr-index'].includes(e.source))
  }
  assert.ok(buf.join('\n').includes('蒸馏写入凭证入台账'))
  const own = ownedDistillPathsFromLedger({ specBase, change: CHANGE, repoRoot: r.cwd })
  assert.equal(own.ok, true)
  assert.ok(own.paths.some((p) => p.startsWith('.sillyspec/knowledge/')), '与轻量流程同一读取口径：可信条目进自动暂存清单')
})

test('T32：收口预检与权威冻结门同源——同快照下 dirty 缺口计数/签收剔除结果一致', async () => {
  const r = makeRepo('co-c-t32-')
  const dir = setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js', 'src/b.js'] })
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines30(), 3, 'mine')))
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: text(lines30()), postText: text(replaceLine(lines30(), 3, 'mine')) })
  writeFileSync(join(r.cwd, 'src', 'b.js'), 'b1\nB2\nb3\n')
  writeFileSync(join(r.cwd, 'src', 'outside.js'), 'o\n')
  // 已签收 b.js 的当前 hunk（带锚点）；预检与权威门都应只报 a.js 缺口
  const snap0 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  writeFileSync(join(dir, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${r.base}\naccept_dirty_gap:\n  at: t\n  files: [src/b.js]\n  hunks:\n    src/b.js:\n${workingHunkAnchors(snap0, 'src/b.js').map((a) => `      - contentKey: ${a.contentKey}\n        contextKey: ${a.contextKey}\n        lineNo: ${a.lineNo}\n        change: ${a.change}`).join('\n')}\n`)
  const st = JSON.parse(JSON.stringify(snap0)) // 占位：flow-state 由 readFlowState 读
  const { readFlowState } = await load('flow-state.js')
  const stReal = readFlowState(dir)
  stReal.substeps = {}
  const pf = await pre.collectCloseoutPreflight({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, st: stReal })
  const gap = pf.findings.find((f) => f.id === 'dirty-gap')
  assert.ok(gap, '预检报 dirty-gap')
  // 权威门同链（flow.js patch 子步口径）
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const committed = fp.filterCommittedFace([], `.sillyspec/changes/${CHANGE}/`, { cwd: r.cwd, specBase: r.specBase, baselineCommit: r.base, ownership: snap })
  const fz = fp.collectFreezeFiles({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, committed, exclusive: false, declaredPaths: ['src/a.js', 'src/b.js'], ownership: snap })
  const gaps = fz.dirtyWarned.filter((f) => !fp.acceptedGapCovers(stReal.accept_dirty_gap, f, snap))
  assert.equal(pf.dirtyCount, fz.dirtyWarned.length, '预检 dirtyCount 与权威门 dirtyWarned 一致')
  assert.deepEqual(gap.files, gaps, '签收剔除后缺口清单一致（同快照同函数）')
  assert.deepEqual(gap.files, ['src/a.js'])
})
