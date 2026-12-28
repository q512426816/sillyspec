/**
 * change-ownership 归属解析测试（2026-12-18-shared-repo-change-ownership task-02）
 * T01-T08、T22、T23、T25、T30、T35、T38；纯删除 hunk 逐提交反查；跨变更/歧义 claim 保守；
 * Wave 1 七笔真实提交 commit-blame 回归（98b94af0 缺完整变更名 → ambiguous）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
// claimSessionId 解析链按设计 env 优先（CLAUDE_CODE_SESSION_ID → 入参 → SILLYSPEC_SESSION_ID）；
// 测试进程跑在 Claude Code 工具 shell 内时该 env 真实存在，会盖过测试显式传入的 sessionId → 测试内清空隔离
delete process.env.CLAUDE_CODE_SESSION_ID
delete process.env.SILLYSPEC_SESSION_ID
const repoRoot = join(here, '..')
const co = await import(pathToFileURL(join(repoRoot, 'src', 'change-ownership.js')).href)
const wc = await import(pathToFileURL(join(repoRoot, 'src', 'write-claims.js')).href)
const { safeGit } = await import(pathToFileURL(join(repoRoot, 'src', 'git-helper.js')).href)

const tmpRoots = []
function mk(prefix) { const d = mkdtempSync(join(tmpdir(), prefix)); tmpRoots.push(d); return d }
test.after(() => { for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const CHANGE = '2026-12-19-own-change'
const OTHER = '2026-12-19-other-change'
const lines30 = () => Array.from({ length: 30 }, (_, i) => `l${i + 1}`)
const replaceLine = (lines, no, text) => { const out = [...lines]; out[no - 1] = text; return out }

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout
}

/** 临时仓：base 提交含 src/a.js（30 行）与 src/b.js；aLines 可覆盖 a.js 初始内容。 */
function makeRepo(prefix = 'co-', { aLines = lines30() } = {}) {
  const cwd = mk(prefix)
  git(cwd, ['init', '-q'])
  git(cwd, ['config', 'user.email', 't@t.local'])
  git(cwd, ['config', 'user.name', 't'])
  git(cwd, ['config', 'commit.gpgsign', 'false'])
  git(cwd, ['config', 'core.autocrlf', 'false'])
  mkdirSync(join(cwd, 'src'))
  writeFileSync(join(cwd, 'src', 'a.js'), aLines.join('\n') + '\n')
  writeFileSync(join(cwd, 'src', 'b.js'), 'b1\nb2\nb3\n')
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

/** 登记变更：flow-state baseline + 可选 design「文件变更清单」（声明面）。 */
function setupChange(specBase, name, { baseline, declared = [] }) {
  const dir = join(specBase, 'changes', name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${baseline}\n`)
  if (declared.length > 0) {
    const rows = declared.map((p) => `| 修改 | ${p} | 测试声明 |`).join('\n')
    writeFileSync(join(dir, 'design.md'), `# 设计\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n${rows}\n`)
  }
  return dir
}

/** 伪造一条 verified claim（与钩子同口径：computeChangedAnchors 算三元锚点；anchors 显式传入时不沿用其歧义标记——用于单独验 resolver 匹配逻辑）。 */
function makeClaim(specBase, { sessionId = 's1', change = null, path, preText, postText, toolUseId = 't1', anchors = null }) {
  const changed = wc.computeChangedAnchors(preText, postText, path)
  const explicit = Array.isArray(anchors)
  const claim = {
    claimId: wc.makeClaimId({ sessionId, toolUseId, path, postHash: wc.sha256Text(postText) }),
    ts: 1, sessionId, toolUseId, path,
    preHash: wc.sha256Text(preText), postHash: wc.sha256Text(postText),
    verified: true, change,
    degraded: explicit ? false : changed.degraded === true,
    positionAmbiguous: explicit ? false : changed.positionAmbiguous === true,
    anchors: explicit ? anchors : [...changed.addedAnchors, ...changed.removedAnchors],
  }
  assert.equal(wc.appendWriteClaim(specBase, claim), true)
  return claim
}

const file = (r, p) => join(r.cwd, p)
const text = (lines) => lines.join('\n') + '\n'
const entryOf = (snap, p) => { const f = snap.files.find((x) => x.path === p); assert.ok(f, `快照应含文件 ${p}`); return f }
const hunkAt = (f, lineNo, side = 'newRange') => { const h = f.hunks.find((x) => x[side][0] === lineNo); assert.ok(h, `应有 ${side}=${lineNo} 的 hunk`); return h }

test('T01：已提交同文件双会话不同 hunk——hunk1 own(commit-blame)、hunk2 foreign，文件级混合 ambiguous；digest 稳定', async () => {
  const r = makeRepo('co-t01-')
  const baseLines = lines30()
  const ownSha = commitFile(r.cwd, 'src/a.js', text(replaceLine(baseLines, 2, 'own-edit')), `feat: own edit (${CHANGE} task-01)`)
  const foreignSha = commitFile(r.cwd, 'src/a.js', text(replaceLine(replaceLine(baseLines, 2, 'own-edit'), 20, 'foreign-edit')), `feat: other edit (${OTHER} task-01)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.equal(snap.legacyFallback, false)
  assert.equal(snap.baseline, r.base)
  const bySha = Object.fromEntries(snap.commits.map((c) => [c.sha, c.ownership]))
  assert.equal(bySha[ownSha], 'own')
  assert.equal(bySha[foreignSha], 'foreign')
  const f = entryOf(snap, 'src/a.js')
  assert.equal(f.hunks.length, 2)
  const h2 = hunkAt(f, 2)
  const h20 = hunkAt(f, 20)
  assert.equal(h2.attribution, 'own')
  assert.equal(h2.basis, 'commit-blame')
  assert.deepEqual(h2.commits, [ownSha])
  assert.equal(h20.attribution, 'foreign')
  assert.deepEqual(h20.commits, [foreignSha])
  assert.equal(f.attribution, 'ambiguous') // 混合：不得整文件 own
  assert.ok(co.ownershipFacePaths(snap).includes('src/a.js')) // 含 own hunk 的文件进入交付面
  assert.deepEqual(co.ownedWorkingFiles(snap), []) // 无工作区改动
  const gaps = co.dirtyGapEntries(snap)
  assert.deepEqual(gaps.own, [])
  assert.deepEqual(gaps.foreign, [])
  assert.deepEqual(gaps.ambiguous.filter((p) => !p.startsWith('.sillyspec/')), []) // 仅测试登记的 .sillyspec/ 文件为 untracked
  assert.equal(co.hunkFingerprints(snap, 'src/a.js').length, 2)
  assert.match(snap.digest, /^[0-9a-f]{64}$/)
  const snap2 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.equal(snap2.digest, snap.digest) // 相同输入 digest 稳定
})

test('T02：他侧整文件提交——attribution=foreign，不出现在任何 own 面，digest 不含 foreign', async () => {
  const r = makeRepo('co-t02-')
  commitFile(r.cwd, 'src/b.js', 'x\ny\n', `feat: other file (${OTHER} task-01)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const f = entryOf(snap, 'src/b.js')
  assert.equal(f.attribution, 'foreign')
  assert.equal(f.hunks.length, 1)
  assert.equal(f.hunks[0].attribution, 'foreign')
  assert.equal(f.hunks[0].basis, 'commit-blame')
  assert.equal(co.ownershipFacePaths(snap).includes('src/b.js'), false)
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
  assert.equal(co.computeOwnershipDigest(snap), co.computeOwnershipDigest({ files: [] }))
})

test('纯删除 hunk：逐提交反查 removed 锚点——own 删除归 own、foreign 删除归 foreign（三元匹配）', async () => {
  const r = makeRepo('co-puredel-')
  const baseLines = lines30()
  // ① foreign 先删基线第 10 行（父版本=基线，行号不漂移）
  const afterForeign = baseLines.filter((_, i) => i !== 9)
  const foreignSha = commitFile(r.cwd, 'src/a.js', text(afterForeign), `chore: foreign delete (${OTHER} task-02)`)
  // ② own 再删当前第 5 行 = 基线第 5 行（位于 foreign 删除点之前，行号不漂移）
  const ownSha = commitFile(r.cwd, 'src/a.js', text(afterForeign.filter((_, i) => i !== 4)), `chore: own delete (${CHANGE} task-02)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const f = entryOf(snap, 'src/a.js')
  assert.equal(f.hunks.length, 2)
  assert.equal(f.hunks[0].oldRange[0], 5)
  assert.equal(f.hunks[0].attribution, 'own')
  assert.deepEqual(f.hunks[0].commits, [ownSha])
  assert.equal(f.hunks[1].oldRange[0], 10)
  assert.equal(f.hunks[1].attribution, 'foreign')
  assert.deepEqual(f.hunks[1].commits, [foreignSha])
  assert.equal(f.attribution, 'ambiguous')
  assert.equal(f.degraded, false)
  assert.equal(snap.degraded, false)
})

test('纯删除 hunk：行号漂移无法三元匹配——按该文件提交归属退化（混合→ambiguous）并标 degraded，不抛错', async () => {
  const r = makeRepo('co-puredel-shift-')
  const baseLines = lines30()
  commitFile(r.cwd, 'src/a.js', text(baseLines.filter((_, i) => i !== 4)), `chore: own delete (${CHANGE} task-02)`)
  // 删原第 10 行（own 删除后已是第 9 行）：基线坐标 lineNo=10 与该提交父版本坐标 lineNo=9 不等 → 无法匹配
  commitFile(r.cwd, 'src/a.js', text(baseLines.filter((_, i) => i !== 4 && i !== 9)), `chore: foreign delete (${OTHER} task-02)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const f = entryOf(snap, 'src/a.js')
  assert.equal(f.hunks.length, 2)
  assert.equal(f.hunks[0].attribution, 'own')
  const h10 = f.hunks[1]
  assert.equal(h10.oldRange[0], 10)
  assert.equal(h10.attribution, 'ambiguous') // 文件级 own+foreign 混合 → 退化后 ambiguous
  assert.equal(h10.degraded, true)
  assert.ok(f.degradedReasons.includes('deletion-unmatched'))
  assert.equal(snap.degraded, true)
})

test('T03：未提交同文件双 hunk——claim 只覆盖 hunk1 → hunk1 own(claim)、hunk2 ambiguous(unknown)；单 hunk 内锚点混合 → ambiguous', async () => {
  const r = makeRepo('co-t03-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js', 'src/b.js'] })
  const headText = text(lines30())
  const after3 = text(replaceLine(lines30(), 3, 'claimed'))
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: headText, postText: after3 })
  // 工作区：第 3 行（claim 覆盖）+ 第 20 行（无 claim）
  writeFileSync(file(r, 'src/a.js'), text(replaceLine(replaceLine(lines30(), 3, 'claimed'), 20, 'unclaimed')))
  // src/b.js：第 2 行被 claim 覆盖、第 3 行无 claim → 同一 hunk 内锚点混合
  const bHead = 'b1\nb2\nb3\n'
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/b.js', preText: bHead, postText: 'b1\nB2\nb3\n', toolUseId: 't2' })
  writeFileSync(file(r, 'src/b.js'), 'b1\nB2\nB3X\n')
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const fa = entryOf(snap, 'src/a.js')
  assert.equal(fa.hunks.length, 2)
  const h3 = hunkAt(fa, 3)
  const h20 = hunkAt(fa, 20)
  assert.equal(h3.attribution, 'own')
  assert.equal(h3.basis, 'claim')
  assert.equal(h20.attribution, 'ambiguous')
  assert.equal(h20.basis, 'unknown')
  assert.equal(fa.attribution, 'ambiguous')
  assert.equal(fa.claimedBy, 'self')
  assert.equal(fa.declared, true)
  assert.equal(fa.working, true)
  assert.equal(fa.staged, false)
  const fb = entryOf(snap, 'src/b.js')
  assert.equal(fb.hunks.length, 1)
  assert.equal(fb.hunks[0].attribution, 'ambiguous') // 部分锚点无 claim → 整 hunk 不认领
  assert.deepEqual(co.ownedWorkingFiles(snap), []) // 两文件均混合 → 不进自动候选
})

test('T04：未提交 hunk 属他会话 claim——claimedBy=other → ambiguous，不进 own 面', async () => {
  const r = makeRepo('co-t04-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js', 'src/b.js'] })
  const headText = text(lines30())
  // 本会话 s1 claim 覆盖 a.js 第 3 行；他会话 s2 claim 覆盖 a.js 第 20 行与 b.js 第 2 行（未提升 → 不共享）
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: headText, postText: text(replaceLine(lines30(), 3, 'mine')) })
  makeClaim(r.specBase, { sessionId: 's2', change: CHANGE, path: 'src/a.js', preText: headText, postText: text(replaceLine(lines30(), 20, 'theirs')), toolUseId: 't9' })
  makeClaim(r.specBase, { sessionId: 's2', change: CHANGE, path: 'src/b.js', preText: 'b1\nb2\nb3\n', postText: 'b1\nB2\nb3\n', toolUseId: 't8' })
  writeFileSync(file(r, 'src/a.js'), text(replaceLine(replaceLine(lines30(), 3, 'mine'), 20, 'theirs')))
  writeFileSync(file(r, 'src/b.js'), 'b1\nB2\nb3\n')
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const fa = entryOf(snap, 'src/a.js')
  assert.equal(hunkAt(fa, 3).attribution, 'own')
  const h20 = hunkAt(fa, 20)
  assert.equal(h20.attribution, 'ambiguous')
  assert.equal(h20.claimedBy, 'other')
  assert.equal(fa.attribution, 'ambiguous')
  const fb = entryOf(snap, 'src/b.js')
  assert.equal(fb.attribution, 'ambiguous')
  assert.equal(fb.claimedBy, 'other')
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
  // 他会话 claim 提升进本变更账本后 → 跨会话共享 → own(claim)
  const promoted = wc.promoteSessionClaims({ specBase: r.specBase, change: CHANGE, claimSessionId: 's2', declaredPaths: ['src/b.js'] })
  assert.equal(promoted.promoted.length, 1)
  const snap2 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const fb2 = entryOf(snap2, 'src/b.js')
  assert.equal(fb2.attribution, 'own')
  assert.equal(fb2.hunks[0].basis, 'claim')
})

test('T05：未声明未提交新文件（多活跃变更）——ambiguous，不自动冻结/不列候选', async () => {
  const r = makeRepo('co-t05-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  setupChange(r.specBase, OTHER, { baseline: r.base, declared: ['src/c.js'] })
  writeFileSync(file(r, 'src/new.js'), 'n1\nn2\n')
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const f = entryOf(snap, 'src/new.js')
  assert.equal(f.attribution, 'ambiguous')
  assert.equal(f.declared, false)
  assert.equal(f.working, true)
  assert.equal(f.hunks.length, 1)
  assert.equal(f.hunks[0].attribution, 'ambiguous')
  assert.equal(f.hunks[0].basis, 'unknown')
  assert.equal(f.hunks[0].anchors.length, 0) // 2026-12-28-ownership-snapshot-slim：非声明面 untracked 不再构建行锚点
  assert.equal(f.hunks[0].anchorsOmitted, true)
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
  const gaps = co.dirtyGapEntries(snap)
  assert.ok(gaps.ambiguous.includes('src/new.js'))
  assert.deepEqual(gaps.own, [])
})

test('T06：独占 worktree 未提交——hunk own(exclusive-worktree)；普通仓仅放 meta.json 不构成独占证据', async () => {
  // ① 真 linked worktree（git worktree add）+ meta.json 登记 → 独占
  const r = makeRepo('co-t06-')
  const wtDir = mk('co-t06-wt-')
  git(r.cwd, ['worktree', 'add', '-q', '--detach', wtDir, 'HEAD'])
  writeFileSync(join(wtDir, 'meta.json'), JSON.stringify({ changeName: CHANGE, baselineCommit: r.base, mode: 'worktree' }))
  setupChange(r.specBase, CHANGE, { baseline: r.base }) // 声明面为空也成立：独占 worktree 是独立证据
  writeFileSync(join(wtDir, 'src', 'a.js'), text(replaceLine(lines30(), 7, 'wt')))
  const snap = await co.resolveChangeOwnership({ cwd: wtDir, specBase: r.specBase, change: CHANGE })
  const f = entryOf(snap, 'src/a.js')
  assert.equal(f.attribution, 'own')
  assert.equal(hunkAt(f, 7).basis, 'exclusive-worktree')
  assert.ok(co.ownedWorkingFiles(snap).includes('src/a.js')) // 独占 worktree 内的交付改动归本变更（自管 meta.json 排除，见 R16）
  assert.ok(co.dirtyGapEntries(snap).own.includes('src/a.js'))
  // ② 普通仓根仅放同名 meta.json（无 mode、git 层非 linked worktree）→ 不得全仓认领
  const r2 = makeRepo('co-t06-plain-')
  writeFileSync(join(r2.cwd, 'meta.json'), JSON.stringify({ changeName: CHANGE, baselineCommit: r2.base }))
  setupChange(r2.specBase, CHANGE, { baseline: r2.base })
  writeFileSync(file(r2, 'src/a.js'), text(replaceLine(lines30(), 7, 'plain')))
  const snap2 = await co.resolveChangeOwnership({ cwd: r2.cwd, specBase: r2.specBase, change: CHANGE })
  assert.equal(entryOf(snap2, 'src/a.js').attribution, 'ambiguous')
  assert.deepEqual(co.ownedWorkingFiles(snap2), [])
})

test('T07：声明面仅限定范围——design 声明文件无 verified claim 时 attribution=ambiguous', async () => {
  const r = makeRepo('co-t07-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  writeFileSync(file(r, 'src/a.js'), text(replaceLine(lines30(), 4, 'edited')))
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const f = entryOf(snap, 'src/a.js')
  assert.equal(f.declared, true)
  assert.equal(f.attribution, 'ambiguous')
  assert.equal(hunkAt(f, 4).basis, 'unknown')
  assert.deepEqual(snap.declarations.files, ['src/a.js'])
  assert.deepEqual(snap.declarations.sources, ['design'])
  assert.deepEqual(snap.declarations.uniqueDeclaredPaths, ['src/a.js'])
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
})

test('T08：两活跃变更声明同文件——ambiguous 并披露竞争变更；写入期绑定 claim 可消歧、无绑定 claim 不认领', async () => {
  const r = makeRepo('co-t08-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js', 'src/b.js'] })
  setupChange(r.specBase, OTHER, { baseline: r.base, declared: ['src/a.js', 'src/b.js'] })
  const headText = text(lines30())
  // a.js：无绑定 claim（change=null）→ 多声明者 → 不可用 → ambiguous
  makeClaim(r.specBase, { sessionId: 's1', change: null, path: 'src/a.js', preText: headText, postText: text(replaceLine(lines30(), 3, 'x')) })
  writeFileSync(file(r, 'src/a.js'), text(replaceLine(lines30(), 3, 'x')))
  // b.js：pin 绑定本变更的 claim → 三元匹配 → own(claim)
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/b.js', preText: 'b1\nb2\nb3\n', postText: 'b1\nB2\nb3\n', toolUseId: 't2' })
  writeFileSync(file(r, 'src/b.js'), 'b1\nB2\nb3\n')
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const fa = entryOf(snap, 'src/a.js')
  assert.equal(fa.attribution, 'ambiguous')
  assert.deepEqual(fa.competingDeclarers, [OTHER])
  assert.deepEqual(snap.declarations.foreignDeclared['src/a.js'], [OTHER])
  assert.equal(snap.declarations.uniqueDeclaredPaths.includes('src/a.js'), false)
  const fb = entryOf(snap, 'src/b.js')
  assert.equal(fb.attribution, 'own')
  assert.equal(fb.hunks[0].basis, 'claim')
})

test('T22：CRLF 文本与反斜杠路径——归一后锚点一致，claim 三元匹配 own', async () => {
  const r = makeRepo('co-t22-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  const crlf = (lines) => lines.join('\r\n') + '\r\n'
  commitFile(r.cwd, 'src/a.js', crlf(lines30()), `chore: crlf (${CHANGE} task-01)`)
  const headCrlf = crlf(lines30())
  const postCrlf = crlf(replaceLine(lines30(), 3, 'crlf-edit'))
  const changed = wc.computeChangedAnchors(headCrlf, postCrlf, 'src/a.js')
  // 钩子同口径：锚点按 posix 路径计算；claim.path 以反斜杠书写也必须归一匹配
  wc.appendWriteClaim(r.specBase, {
    claimId: 'crlf-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src\\a.js',
    preHash: wc.sha256Text(headCrlf), postHash: wc.sha256Text(postCrlf), verified: true, change: CHANGE,
    anchors: [...changed.addedAnchors, ...changed.removedAnchors],
  })
  writeFileSync(file(r, 'src/a.js'), postCrlf)
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const f = entryOf(snap, 'src/a.js')
  const working = hunkAt(f, 3)
  assert.equal(working.attribution, 'own')
  assert.equal(working.basis, 'claim')
  assert.equal(working.anchors.length, 2)
})

test('T23：大文件超阈值——退化文件级 attribution 且 degraded=true，不抛错；超帽工作区文件 postHash 全等 claim 仍可文件级 own', async () => {
  const r = makeRepo('co-t23-')
  const big = Array.from({ length: 120 }, (_, i) => `row${i + 1}`)
  commitFile(r.cwd, 'src/big.js', text(big), `feat: big (${CHANGE} task-01)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/big.js'] })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, opts: { maxBlameLines: 50 } })
  const f = entryOf(snap, 'src/big.js')
  assert.equal(f.attribution, 'own')
  assert.equal(f.degraded, true)
  assert.ok(f.degradedReasons.includes('over-max-lines'))
  assert.equal(f.hunks.length, 0)
  assert.equal(snap.degraded, true)
  // 工作区再改 + verified claim（锚点齐全、postHash 为写后内容）→ 文件级 own(claim)
  const bigHead = text(big)
  const bigPost = text(replaceLine(big, 60, 'row60-edit'))
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: bigHead, postText: bigPost })
  writeFileSync(file(r, 'src/big.js'), bigPost)
  const snap2 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1', opts: { maxBlameLines: 50 } })
  const f2 = entryOf(snap2, 'src/big.js')
  assert.equal(f2.attribution, 'own')
  assert.equal(f2.basis, 'claim')
  assert.ok(f2.degradedReasons.includes('over-max-lines'))
})

test('T25：同文件不同位置相同内容修改——仅三元匹配位置归 own，异位/他会话不互相认领；同内容同上下文仅 lineNo 不同不误匹配', async () => {
  // 第 2/17 行同内容 dup，第 1/16、3/18 行同内容 → 两处 contentKey 与 contextKey 全同，仅 lineNo 可区分
  const lines = lines30()
  lines[1] = 'dup'; lines[16] = 'dup'
  lines[15] = lines[0]; lines[17] = lines[2]
  const r = makeRepo('co-t25-', { aLines: lines })
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  const headText = text(lines)
  const anchorsAt = (no) => [
    wc.anchorFor({ path: 'src/a.js', line: 'dup', prevLine: lines[no - 2], nextLine: lines[no], lineNo: no, change: 'removed' }),
    wc.anchorFor({ path: 'src/a.js', line: 'dup-edit', prevLine: lines[no - 2], nextLine: lines[no], lineNo: no, change: 'added' }),
  ]
  // 会话 s1 改第 2 行、会话 s2 改第 17 行为相同新文本（锚点显式构造，验 resolver 三元匹配本身）
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: headText, postText: text(replaceLine(lines, 2, 'dup-edit')), anchors: anchorsAt(2) })
  makeClaim(r.specBase, { sessionId: 's2', change: CHANGE, path: 'src/a.js', preText: headText, postText: text(replaceLine(lines, 17, 'dup-edit')), toolUseId: 't2', anchors: anchorsAt(17) })
  writeFileSync(file(r, 'src/a.js'), text(replaceLine(replaceLine(lines, 2, 'dup-edit'), 17, 'dup-edit')))
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const f = entryOf(snap, 'src/a.js')
  const h2 = hunkAt(f, 2)
  const h17 = hunkAt(f, 17)
  assert.equal(h2.attribution, 'own')
  assert.equal(h2.basis, 'claim')
  assert.equal(h17.attribution, 'ambiguous') // 异位：不因 contentKey/contextKey 相同被 s1 认领
  assert.equal(h17.claimedBy, 'other')
  assert.equal(f.attribution, 'ambiguous')
})

test('T30：单活跃变更存在非 Hook 编辑者——未验证 hunk 全部 ambiguous，不恢复全仓认领，legacyFallback=false', async () => {
  const r = makeRepo('co-t30-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  writeFileSync(file(r, 'src/a.js'), text(replaceLine(lines30(), 3, 'nohook'))) // 声明文件被外部改
  writeFileSync(file(r, 'src/b.js'), 'bx\n') // 未声明已跟踪文件
  writeFileSync(file(r, 'src/unt.js'), 'u\n') // untracked
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(snap.legacyFallback, false)
  assert.equal(snap.degraded, false)
  for (const p of ['src/a.js', 'src/b.js', 'src/unt.js']) {
    assert.equal(entryOf(snap, p).attribution, 'ambiguous', `${p} 不得自动认领`)
    assert.equal(entryOf(snap, p).basis, 'unknown')
  }
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
  assert.deepEqual(co.ownershipFacePaths(snap), [])
})

test('T35：单活跃声明文件被无 Hook 编辑者修改——声明面不自动认领 → hunk ambiguous，不进候选', async () => {
  const r = makeRepo('co-t35-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/flow.js'] })
  commitFile(r.cwd, 'src/flow.js', 'f1\nf2\n', 'pre-base flow') // 声明文件先存在
  const base2 = git(r.cwd, ['rev-parse', 'HEAD']).trim()
  writeFileSync(join(r.specBase, 'changes', CHANGE, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${base2}\n`)
  writeFileSync(file(r, 'src/flow.js'), 'f1\nF2\n') // 外部编辑（无钩子）
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const f = entryOf(snap, 'src/flow.js')
  assert.equal(f.declared, true)
  assert.equal(f.attribution, 'ambiguous')
  assert.equal(hunkAt(f, 2).basis, 'unknown')
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
  assert.deepEqual(co.ownershipFacePaths(snap), [])
})

test('T38：历史 claim 撤销后同上下文另一位置重现——lineNo 不同三元不匹配，不认领', async () => {
  const lines = lines30()
  lines[1] = 'dup'; lines[16] = 'dup'
  lines[15] = lines[0]; lines[17] = lines[2] // 第 2/17 行同内容同上下文
  const r = makeRepo('co-t38-', { aLines: lines })
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  const headText = text(lines)
  // 历史 claim：第 2 行改为 new（随后被撤销——工作区第 2 行仍是 dup）
  makeClaim(r.specBase, {
    sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: headText, postText: text(replaceLine(lines, 2, 'new')),
    anchors: [
      wc.anchorFor({ path: 'src/a.js', line: 'dup', prevLine: lines[0], nextLine: lines[2], lineNo: 2, change: 'removed' }),
      wc.anchorFor({ path: 'src/a.js', line: 'new', prevLine: lines[0], nextLine: lines[2], lineNo: 2, change: 'added' }),
    ],
  })
  // 当前工作区：同内容同上下文的修改出现在第 17 行
  writeFileSync(file(r, 'src/a.js'), text(replaceLine(lines, 17, 'new')))
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const f = entryOf(snap, 'src/a.js')
  assert.equal(f.hunks.length, 1)
  assert.equal(f.hunks[0].attribution, 'ambiguous')
  assert.equal(f.hunks[0].basis, 'unknown')
})

test('positionAmbiguous=true 或空锚点的 verified claim 不得作为自动认领依据', async () => {
  const r = makeRepo('co-ambclaim-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js', 'src/b.js'] })
  const headText = text(lines30())
  const postA = text(replaceLine(lines30(), 3, 'x'))
  // a.js：verified、positionAmbiguous=true、anchors=[] → 不可用
  wc.appendWriteClaim(r.specBase, { claimId: 'amb-1', ts: 1, sessionId: 's1', toolUseId: 't1', path: 'src/a.js', preHash: wc.sha256Text(headText), postHash: wc.sha256Text(postA), verified: true, change: CHANGE, anchors: [], positionAmbiguous: true })
  // b.js：verified、锚点齐全但标 positionAmbiguous=true → 同样不可用
  const bHead = 'b1\nb2\nb3\n'
  const postB = 'b1\nB2\nb3\n'
  const chB = wc.computeChangedAnchors(bHead, postB, 'src/b.js')
  wc.appendWriteClaim(r.specBase, { claimId: 'amb-2', ts: 2, sessionId: 's1', toolUseId: 't2', path: 'src/b.js', preHash: wc.sha256Text(bHead), postHash: wc.sha256Text(postB), verified: true, change: CHANGE, anchors: [...chB.addedAnchors, ...chB.removedAnchors], positionAmbiguous: true })
  writeFileSync(file(r, 'src/a.js'), postA)
  writeFileSync(file(r, 'src/b.js'), postB)
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  for (const p of ['src/a.js', 'src/b.js']) {
    const f = entryOf(snap, p)
    assert.equal(f.attribution, 'ambiguous', `${p} 不得凭歧义/空锚点 claim 认领`)
    assert.equal(f.hunks[0].basis, 'unknown')
  }
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
})

test('跨变更：claim 绑定他变更、或已被 claim-bindings 绑定他变更 → 本变更不认领（claimedBy=other）', async () => {
  const r = makeRepo('co-xchg-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js', 'src/b.js'] })
  setupChange(r.specBase, OTHER, { baseline: r.base })
  const headText = text(lines30())
  // a.js：同会话为 OTHER 改的（pin=OTHER）
  makeClaim(r.specBase, { sessionId: 's1', change: OTHER, path: 'src/a.js', preText: headText, postText: text(replaceLine(lines30(), 3, 'for-other')) })
  // b.js：claim.change 写的是 CHANGE，但权威绑定已绑到 OTHER → 不可用
  const c = makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/b.js', preText: 'b1\nb2\nb3\n', postText: 'b1\nB2\nb3\n', toolUseId: 't2' })
  writeFileSync(join(r.specBase, '.runtime', 'state', 'claim-bindings.json'), JSON.stringify({ [c.claimId]: { change: OTHER, at: 1 } }) + '\n')
  writeFileSync(file(r, 'src/a.js'), text(replaceLine(lines30(), 3, 'for-other')))
  writeFileSync(file(r, 'src/b.js'), 'b1\nB2\nb3\n')
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const fa = entryOf(snap, 'src/a.js')
  const fb = entryOf(snap, 'src/b.js')
  assert.equal(fa.hunks[0].attribution, 'ambiguous')
  assert.equal(fa.hunks[0].claimedBy, 'other')
  assert.equal(fb.hunks[0].attribution, 'ambiguous')
  assert.equal(fb.hunks[0].claimedBy, 'other')
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
})

test('快照读写与助手：readOwnershipCache/writeOwnershipCache、hunkFingerprints；digest 与交付面排除 .sillyspec/**', async () => {
  const r = makeRepo('co-cache-')
  commitFile(r.cwd, 'src/a.js', text(replaceLine(lines30(), 2, 'own')), `feat: a (${CHANGE} task-01)`)
  mkdirSync(join(r.cwd, '.sillyspec', 'docs'), { recursive: true })
  commitFile(r.cwd, '.sillyspec/docs/x.md', 'governance\n', `docs: g (${CHANGE} task-01)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const cached = co.readOwnershipCache({ specBase: r.specBase, change: CHANGE })
  assert.ok(cached)
  assert.equal(cached.digest, snap.digest)
  assert.equal(co.writeOwnershipCache({ specBase: r.specBase, change: CHANGE, snapshot: { ...snap, marker: 1 } }), true)
  assert.equal(co.readOwnershipCache({ specBase: r.specBase, change: CHANGE }).marker, 1)
  assert.equal(co.readOwnershipCache({ specBase: r.specBase, change: 'no-such-change' }), null)
  const fps = co.hunkFingerprints(snap, 'src/a.js')
  assert.equal(fps.length, 1)
  assert.equal(fps[0].patchHash.length, 64)
  assert.equal(fps[0].anchors.length, 2)
  const gov = entryOf(snap, '.sillyspec/docs/x.md')
  assert.equal(gov.attribution, 'own')
  assert.equal(co.ownershipFacePaths(snap).includes('.sillyspec/docs/x.md'), false)
  assert.equal(co.computeOwnershipDigest(snap), co.computeOwnershipDigest({ files: snap.files.filter((f) => !f.path.startsWith('.sillyspec/')) }))
})

test('提交归属回归：Wave 1 七笔真实提交 commit-blame——缺完整变更名的 98b94af0 判 ambiguous、其 hunk 不自动归 own', async (t) => {
  const expected = { aeef99ad: 'own', '98b94af0': 'ambiguous', '5a6192ab': 'own', '3a246f26': 'own', '7e7e3b29': 'own', '618d6c03': 'own', '37f0de9d': 'own' }
  // 在场性按「当前检出历史可达」判（merge-base --is-ancestor），不按对象存在：apply 落 main 后分支 ref 删除、
  // 仅留审计 tag，对象仍可达但不在 HEAD 祖先链——窗口 baseline..HEAD 不含 Wave 1 提交，须按原意跳过而非假失败
  const probe = safeGit(repoRoot, ['merge-base', '--is-ancestor', '37f0de9d', 'HEAD'])
  if (probe.value === null) { t.skip('Wave 1 真实提交不在当前检出历史（压扁/归档/apply 落 main 后），跳过'); return }
  const specBase = mk('co-real-spec-') // 空声明面 spec 根：只验提交事实与 blame 归属
  const snap = await co.resolveChangeOwnership({
    cwd: repoRoot, specBase, change: '2026-12-18-shared-repo-change-ownership',
    opts: { baselineCommit: 'aeef99ad^', exclusiveWorktree: false },
  })
  assert.equal(snap.legacyFallback, false)
  // 窗口含 HEAD：本测试提交自身（及后续本变更提交）也在窗口内，只断言「至少含七笔 Wave 1 提交」并逐笔核归属
  assert.ok(snap.commits.length >= 7)
  for (const [short, kind] of Object.entries(expected)) {
    const c = snap.commits.find((x) => x.sha.startsWith(short))
    assert.ok(c, `窗口内应有 ${short}`)
    assert.equal(c.ownership, kind, `${short} 应为 ${kind}`)
  }
  // 全 own 提交改动的文件 → own；含 98b94af0（ambiguous 提交）行的文件 → 混合 ambiguous，不得整文件 own
  assert.equal(entryOf(snap, 'src/runtime-paths.js').attribution, 'own')
  const wcFile = entryOf(snap, 'src/write-claims.js')
  assert.equal(wcFile.attribution, 'ambiguous')
  const flat = wcFile.hunks.flatMap((h) => h.commits)
  assert.ok(flat.some((s) => s.startsWith('aeef99ad')))
  assert.ok(flat.some((s) => s.startsWith('98b94af0')))
  for (const p of ['src/hooks/claude-post-tool-use.cjs', 'src/hooks/claude-pre-tool-use.cjs', 'test/write-claims-hook.test.mjs']) {
    assert.equal(entryOf(snap, p).attribution, 'ambiguous', `${p} 含 98b94af0 行`)
  }
  const face = co.ownershipFacePaths(snap)
  assert.ok(face.includes('src/runtime-paths.js'))
  for (const p of ['src/write-claims.js', 'src/hooks/claude-post-tool-use.cjs', 'src/hooks/claude-pre-tool-use.cjs', 'test/write-claims-hook.test.mjs']) {
    assert.equal(face.includes(p), false, `${p} 不得进 own 面`)
  }
  assert.equal(face.some((p) => p.startsWith('.sillyspec/')), false)
})

test('复审回归 R1：二进制判定必须行锚——文本内容含 "Binary files … differ" 不得丢 hunk 级归属', async () => {
  const r = makeRepo('co-r1-')
  const baseLines = lines30()
  const ownLines = replaceLine(baseLines, 2, 'Binary files a/x and b/x differ')
  commitFile(r.cwd, 'src/a.js', text(ownLines), `feat: text mentions binary (${CHANGE} task-02)`)
  commitFile(r.cwd, 'src/a.js', text(replaceLine(ownLines, 20, 'foreign')), `feat: f (${OTHER} task-02)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const f = entryOf(snap, 'src/a.js')
  assert.equal(f.hunks.length, 2) // 修复前：整段 diff 文本命中未锚正则 → hunks=0 退文件级
  assert.equal(hunkAt(f, 2).attribution, 'own')
  assert.equal(hunkAt(f, 20).attribution, 'foreign')
  assert.equal(f.degradedReasons.includes('file-level'), false)
})

test('复审回归 R2：own 交付面 digest 不含位置维度——他侧在 own hunk 前插行不得改变 digest（FR-07 他侧提交不触发漂移）', async () => {
  const r = makeRepo('co-r2-')
  const baseLines = lines30()
  commitFile(r.cwd, 'src/a.js', text(replaceLine(baseLines, 20, 'own-line')), `feat: own (${CHANGE} task-02)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const before = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(hunkAt(entryOf(before, 'src/a.js'), 20).attribution, 'own')
  // 他侧在文件顶部插入 5 行 → own hunk 移到第 25 行，内容不变
  commitFile(r.cwd, 'src/a.js', text(['x1', 'x2', 'x3', 'x4', 'x5', ...replaceLine(baseLines, 20, 'own-line')]), `feat: foreign insert (${OTHER} task-02)`)
  const after = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(hunkAt(entryOf(after, 'src/a.js'), 25).attribution, 'own')
  assert.equal(after.digest, before.digest) // 修复前：lineNo/范围入 digest → 他侧插行致 own digest 漂移
})

test('复审回归 R3：cwd 为仓内子目录时按 git toplevel 解析——与仓根调用结果一致', async () => {
  const r = makeRepo('co-r3-')
  commitFile(r.cwd, 'src/a.js', text(replaceLine(lines30(), 2, 'own')), `feat: own (${CHANGE} task-02)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  writeFileSync(file(r, 'src/b.js'), 'b1\nB2\nb3\n')
  const fromRoot = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  mkdirSync(join(r.cwd, 'src', 'deep'), { recursive: true })
  const fromSub = await co.resolveChangeOwnership({ cwd: join(r.cwd, 'src', 'deep'), specBase: r.specBase, change: CHANGE })
  assert.equal(entryOf(fromSub, 'src/a.js').hunks.length, entryOf(fromRoot, 'src/a.js').hunks.length) // 修复前：子目录 diff 路径解析失败 → hunks=0
  assert.equal(entryOf(fromSub, 'src/a.js').attribution, 'own')
  assert.equal(entryOf(fromSub, 'src/b.js').working, true) // 修复前：status 相对 cwd 与 name-status 相对 toplevel 口径分裂
  assert.equal(fromSub.digest, fromRoot.digest)
})

test('复审回归 R4：无效 baseline 不得静默（标 degraded + invalid-baseline）；同文件已提交/工作区 hunk id 不碰撞', async () => {
  const r = makeRepo('co-r4-')
  commitFile(r.cwd, 'src/a.js', text(replaceLine(lines30(), 2, 'own')), `feat: own (${CHANGE} task-02)`)
  setupChange(r.specBase, CHANGE, { baseline: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef' })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(snap.legacyFallback, false)
  assert.equal(snap.degraded, true)
  assert.ok(snap.degradedReasons.includes('invalid-baseline'))
  const r2 = makeRepo('co-r4b-')
  commitFile(r2.cwd, 'src/a.js', text(replaceLine(lines30(), 2, 'own')), `feat: own (${CHANGE} task-02)`)
  setupChange(r2.specBase, CHANGE, { baseline: r2.base })
  writeFileSync(file(r2, 'src/a.js'), text(replaceLine(replaceLine(lines30(), 2, 'own'), 10, 'wip')))
  const snap2 = await co.resolveChangeOwnership({ cwd: r2.cwd, specBase: r2.specBase, change: CHANGE })
  const ids = entryOf(snap2, 'src/a.js').hunks.map((h) => h.id)
  assert.equal(ids.length, 2)
  assert.equal(new Set(ids).size, ids.length) // 修复前：已提交与工作区各自从 h0 起编
})

/** 经 taskcard allowed_paths/target_files 与 requirements 测试绑定声明（design 无清单）——声明来源统一用。 */
function declareVia(specBase, name, { baseline, paths }) {
  const dir = join(specBase, 'changes', name)
  mkdirSync(join(dir, 'tasks'), { recursive: true })
  writeFileSync(join(dir, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${baseline}\n`)
  writeFileSync(join(dir, 'requirements.md'), paths.map((p, i) => `FR-0${i + 1}: ${p}「binding」`).join('\n') + '\n')
  writeFileSync(join(dir, 'tasks', 'task-01.md'), `---\nallowed_paths:\n${paths.map((p) => `  - ${p}`).join('\n')}\ntarget_files:\n${paths.map((p) => `  - ${p}`).join('\n')}\n---\n`)
  writeFileSync(join(dir, 'design.md'), '## Design\n')
  return dir
}

const RAW4 = 'a\nb\nc\nd\n'
const MINE4 = 'a\nown\nc\nd\n'

test('复审回归 R5：own 已提交 + 未验证二进制工作区改动——fileLevel 不得被已有 hunk 覆盖，文件 ambiguous 不进候选', async () => {
  const r = makeRepo('co-r5-', { aLines: ['a', 'b', 'c', 'd'] })
  commitFile(r.cwd, 'src/a.js', MINE4, `feat: own (${CHANGE} task-02)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  writeFileSync(file(r, 'src/a.js'), MINE4 + '\0peer') // 未验证的二进制改动叠加在 own 已提交文件上
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const f = entryOf(snap, 'src/a.js')
  assert.equal(f.hunks.filter((h) => h.side === 'committed').length, 1)
  assert.equal(f.hunks.find((h) => h.side === 'committed').attribution, 'own')
  assert.equal(f.attribution, 'ambiguous') // 修复前：工作区 fileLevel 被已有 own hunk 覆盖 → own
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
})

test('复审回归 R6：超帽文件 postHash 全等但写前链不可信（写前已含他侧未验证修改）——不得文件级认领', async () => {
  const head = Array.from({ length: 5001 }, (_, i) => `line${i + 1}`).join('\n') + '\n'
  const peer = head.replace('line1\n', 'peer\n')
  const mine = peer.replace('line4500\n', 'own\n')
  const r = makeRepo('co-r6-', { aLines: ['a', 'b', 'c', 'd'] })
  commitFile(r.cwd, 'src/big.js', head, 'pre-base big')
  const base = git(r.cwd, ['rev-parse', 'HEAD']).trim()
  setupChange(r.specBase, CHANGE, { baseline: base, declared: ['src/big.js'] })
  // 他会话 s2（他变更）改第 1 行；本会话 s1 在其之上改第 4500 行——s1 的写前态不可信
  const ch2 = wc.computeChangedAnchors(head, peer, 'src/big.js')
  wc.appendWriteClaim(r.specBase, { claimId: 'r6-peer', ts: 1, sessionId: 's2', toolUseId: 't1', path: 'src/big.js', preHash: wc.sha256Text(head), postHash: wc.sha256Text(peer), verified: true, change: OTHER, anchors: [...ch2.addedAnchors, ...ch2.removedAnchors] })
  const ch1 = wc.computeChangedAnchors(peer, mine, 'src/big.js')
  wc.appendWriteClaim(r.specBase, { claimId: 'r6-own', ts: 2, sessionId: 's1', toolUseId: 't2', path: 'src/big.js', preHash: wc.sha256Text(peer), postHash: wc.sha256Text(mine), verified: true, change: CHANGE, anchors: [...ch1.addedAnchors, ...ch1.removedAnchors] })
  writeFileSync(file(r, 'src/big.js'), mine)
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const f = entryOf(snap, 'src/big.js')
  assert.equal(f.degraded, true)
  assert.equal(f.attribution, 'ambiguous') // 修复前：postHash 全等即文件级 own，把他侧内容一并认领
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
  // 对照：写前链可信（从 HEAD 出发只有本会话 claims）→ 文件级 own(claim)
  const mine2 = head.replace('line4500\n', 'own\n')
  const ch3 = wc.computeChangedAnchors(head, mine2, 'src/big.js')
  wc.appendWriteClaim(r.specBase, { claimId: 'r6-own2', ts: 3, sessionId: 's1', toolUseId: 't3', path: 'src/big.js', preHash: wc.sha256Text(head), postHash: wc.sha256Text(mine2), verified: true, change: CHANGE, anchors: [...ch3.addedAnchors, ...ch3.removedAnchors] })
  writeFileSync(file(r, 'src/big.js'), mine2)
  const snap2 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.equal(entryOf(snap2, 'src/big.js').attribution, 'own')
  assert.equal(entryOf(snap2, 'src/big.js').basis, 'claim')
})

test('复审回归 R7：index 含他侧 staged 内容被工作区副本掩盖——分层解析 HEAD→index / index→worktree，不进候选', async () => {
  const r = makeRepo('co-r5b-', { aLines: ['a', 'b', 'c', 'd'] })
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  writeFileSync(file(r, 'src/a.js'), 'peer\nb\nc\nd\n') // 他侧改动并 staged
  git(r.cwd, ['add', '--', 'src/a.js'])
  writeFileSync(file(r, 'src/a.js'), MINE4) // 本会话基于 HEAD 的改动（工作区副本掩盖了 index 的他侧内容）
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: RAW4, postText: MINE4 })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const f = entryOf(snap, 'src/a.js')
  assert.equal(f.staged, true)
  const staged = f.hunks.filter((h) => h.side === 'staged')
  const unstaged = f.hunks.filter((h) => h.side === 'unstaged')
  assert.equal(staged.length, 1)
  assert.equal(staged[0].attribution, 'ambiguous') // 他侧 staged 行无本变更 claim
  assert.ok(unstaged.length >= 1)
  assert.equal(f.attribution, 'ambiguous') // 修复前：只比对 HEAD→工作区，他侧 staged 内容被掩盖 → own
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
  // 对照：本会话自己的 staged 改动 → staged 侧 own(claim)
  const r2 = makeRepo('co-r7b-', { aLines: ['a', 'b', 'c', 'd'] })
  setupChange(r2.specBase, CHANGE, { baseline: r2.base, declared: ['src/a.js'] })
  writeFileSync(file(r2, 'src/a.js'), MINE4)
  git(r2.cwd, ['add', '--', 'src/a.js'])
  makeClaim(r2.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: RAW4, postText: MINE4 })
  const snap2 = await co.resolveChangeOwnership({ cwd: r2.cwd, specBase: r2.specBase, change: CHANGE, sessionId: 's1' })
  const f2 = entryOf(snap2, 'src/a.js')
  assert.equal(f2.hunks.find((h) => h.side === 'staged').basis, 'claim')
  assert.equal(f2.attribution, 'own')
  assert.deepEqual(co.ownedWorkingFiles(snap2), ['src/a.js'])
})

test('复审回归 R8：混合 hunk 删除侧含他侧提交——两侧核验取并集 → ambiguous；anchorOwnership 逐行标注', async () => {
  const r = makeRepo('co-r8-', { aLines: ['a', 'b', 'c', 'd'] })
  commitFile(r.cwd, 'src/a.js', 'a\nc\nd\n', `edit (${OTHER} task-01)`) // 他侧删 b
  commitFile(r.cwd, 'src/a.js', 'a\nown\nd\n', `edit (${CHANGE} task-01)`) // 本变更 c→own
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const f = entryOf(snap, 'src/a.js')
  assert.equal(f.hunks.length, 1)
  const h = f.hunks[0]
  assert.equal(h.attribution, 'ambiguous') // 修复前：只看新增侧 blame → own
  assert.equal(h.anchorOwnership.length, h.anchors.length)
  const addedOwn = h.anchors.find((a) => a.change === 'added')
  const removedB = h.anchors.find((a) => a.change === 'removed')
  assert.equal(h.anchorOwnership[h.anchors.indexOf(addedOwn)], 'own')
  assert.equal(h.anchorOwnership[h.anchors.indexOf(removedB)], 'foreign')
  assert.equal(f.attribution, 'ambiguous')
})

test('复审回归 R9：他变更经 taskcard/requirements 声明同文件——声明来源统一，无 pin claim 两边都不认领', async () => {
  const r = makeRepo('co-r9-', { aLines: ['a', 'b', 'c', 'd'] })
  declareVia(r.specBase, CHANGE, { baseline: r.base, paths: ['src/a.js'] })
  declareVia(r.specBase, OTHER, { baseline: r.base, paths: ['src/a.js'] })
  writeFileSync(file(r, 'src/a.js'), MINE4)
  makeClaim(r.specBase, { sessionId: 's1', change: null, path: 'src/a.js', preText: RAW4, postText: MINE4 })
  const a = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const b = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: OTHER, sessionId: 's1' })
  assert.deepEqual(entryOf(a, 'src/a.js').competingDeclarers, [OTHER]) // 修复前：foreign 只扫 design 清单 → taskcard/requirements 声明不可见
  assert.deepEqual([co.ownedWorkingFiles(a).includes('src/a.js'), co.ownedWorkingFiles(b).includes('src/a.js')], [false, false])
})

test('复审回归 R10：两个不同 claimId 命中同一锚点——匹配不唯一 → ambiguous', async () => {
  const r = makeRepo('co-r10-', { aLines: ['a', 'b', 'c', 'd'] })
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  writeFileSync(file(r, 'src/a.js'), MINE4)
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: RAW4, postText: MINE4, toolUseId: 't1' })
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: RAW4, postText: MINE4, toolUseId: 't2' })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.equal(hunkAt(entryOf(snap, 'src/a.js'), 2).attribution, 'ambiguous')
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
})

test('复审回归 R11：sessionId 归一碰撞（sid.a 与 sid_a 落同一账本文件）——按原文精确匹配，不视为同会话', async () => {
  const r = makeRepo('co-r11-', { aLines: ['a', 'b', 'c', 'd'] })
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  writeFileSync(file(r, 'src/a.js'), MINE4)
  makeClaim(r.specBase, { sessionId: 'sid.a', change: null, path: 'src/a.js', preText: RAW4, postText: MINE4 })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 'sid_a' })
  assert.equal(entryOf(snap, 'src/a.js').attribution, 'ambiguous') // 修复前：文件名归一相同即视为本会话 → own
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
  // 对照：原文相同的会话仍可认领
  const snap2 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 'sid.a' })
  assert.equal(entryOf(snap2, 'src/a.js').attribution, 'own')
})

test('复审回归 R12：普通 git init 仓 + meta.mode=worktree——无真实 linked worktree 登记不得独占认领', async () => {
  const r = makeRepo('co-r12-', { aLines: ['a', 'b', 'c', 'd'] })
  writeFileSync(join(r.cwd, 'meta.json'), JSON.stringify({ changeName: CHANGE, mode: 'worktree' }))
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  writeFileSync(file(r, 'src/a.js'), MINE4)
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(entryOf(snap, 'src/a.js').attribution, 'ambiguous') // 修复前：meta.mode 单独生效 → 全仓 own
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
})

test('复审回归 R13/R14：digest 去绝对位置但保留有序内容；文件级用实际内容指纹', async () => {
  // R13：own 行交换（内容多重集不变、顺序变）→ digest 必变
  const r = makeRepo('co-r13-', { aLines: ['a', 'b', 'c', 'd'] })
  commitFile(r.cwd, 'src/a.js', 'a\nb1\nc1\nd\n', `edit (${CHANGE} task-02)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const before = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  commitFile(r.cwd, 'src/a.js', 'a\nc1\nb1\nd\n', `edit (${CHANGE} task-02)`)
  const after = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.notEqual(before.digest, after.digest)
  // R14：二进制内容变化（无 hunk、文件级 own）→ digest 必变
  const r2 = makeRepo('co-r14-', { aLines: ['a', 'b', 'c', 'd'] })
  commitFile(r2.cwd, 'src/a.js', '\0abc', `edit (${CHANGE} task-02)`)
  setupChange(r2.specBase, CHANGE, { baseline: r2.base })
  const b1 = await co.resolveChangeOwnership({ cwd: r2.cwd, specBase: r2.specBase, change: CHANGE })
  assert.equal(entryOf(b1, 'src/a.js').attribution, 'own')
  commitFile(r2.cwd, 'src/a.js', '\0xyz', `edit (${CHANGE} task-02)`)
  const b2 = await co.resolveChangeOwnership({ cwd: r2.cwd, specBase: r2.specBase, change: CHANGE })
  assert.notEqual(b1.digest, b2.digest)
})

test('复审回归 R15：他侧相邻新增与 own 行合并为同一 hunk——hunk 级 ambiguous，own 行按 anchorOwnership 进 digest 不漂移', async () => {
  const r = makeRepo('co-r15-', { aLines: ['a', 'b', 'c', 'd'] })
  commitFile(r.cwd, 'src/a.js', MINE4, `edit (${CHANGE} task-02)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const before = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(entryOf(before, 'src/a.js').hunks[0].attribution, 'own')
  commitFile(r.cwd, 'src/a.js', 'a\nown\npeer\nd\n', `edit (${OTHER} task-02)`) // 他侧紧邻 own 行新增
  const after = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const f = entryOf(after, 'src/a.js')
  assert.equal(f.hunks.length, 1) // 合并 hunk（git 把 c→peer 切成 -c +peer）
  assert.equal(f.hunks[0].attribution, 'ambiguous') // 不整 hunk 自动认领
  // 逐锚点：own 新增行与 own 删除行归 own，他侧新增行归 foreign；按内容核验不依赖 git 的切分形态
  const key = (line) => wc.lineKey('src/a.js', line)
  const ownershipOf = (change, line) => f.hunks[0].anchorOwnership[f.hunks[0].anchors.findIndex((a) => a.change === change && a.contentKey === key(line))]
  assert.equal(ownershipOf('added', 'own'), 'own')
  assert.equal(ownershipOf('removed', 'b'), 'own')
  assert.equal(ownershipOf('added', 'peer'), 'foreign')
  assert.equal(f.hunks[0].anchorOwnership.length, f.hunks[0].anchors.length)
  assert.equal(f.attribution, 'ambiguous')
  assert.equal(after.digest, before.digest) // own 行内容未变 → own digest 不因他侧提交漂移（FR-07）
})

test('复审回归 R16：SillySpec 自管 worktree meta.json 不进 files/候选，既有改动不得被自动还原', async () => {
  const r = makeRepo('co-r16-')
  const wtDir = mk('co-r16-wt-')
  git(r.cwd, ['worktree', 'add', '-q', '--detach', wtDir, 'HEAD'])
  const metaText = JSON.stringify({ changeName: CHANGE, baselineCommit: r.base, mode: 'worktree', worktreePath: wtDir, dirty: 'keep-me' })
  writeFileSync(join(wtDir, 'meta.json'), metaText)
  git(wtDir, ['add', '--', 'meta.json']) // 先入库再制造未提交改动，模拟真实 worktree 的 M meta.json
  git(wtDir, ['-c', 'user.name=t', '-c', 'user.email=t@t.local', 'commit', '-q', '-m', 'meta'])
  writeFileSync(join(wtDir, 'meta.json'), metaText) // 同内容重写（保持干净）后再改一行模拟在途修改
  writeFileSync(join(wtDir, 'meta.json'), metaText.replace('keep-me', 'modified'))
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  writeFileSync(join(wtDir, 'src', 'a.js'), text(replaceLine(lines30(), 7, 'wt')))
  const snap = await co.resolveChangeOwnership({ cwd: wtDir, specBase: r.specBase, change: CHANGE })
  assert.equal(snap.files.find((f) => f.path === 'meta.json'), undefined) // 自管 meta 不进 files
  assert.equal(co.ownedWorkingFiles(snap).includes('meta.json'), false)
  assert.equal(co.ownershipFacePaths(snap).includes('meta.json'), false)
  assert.ok(co.ownedWorkingFiles(snap).includes('src/a.js'))
  assert.equal(readFileSync(join(wtDir, 'meta.json'), 'utf8'), metaText.replace('keep-me', 'modified')) // 既有在途改动原样保留
})

const BIG = Array.from({ length: 5001 }, (_, i) => `row${i + 1}`).join('\n') + '\n'
const BIG_V1 = BIG.replace('row4500\n', 'mine1\n')
const BIG_V2 = BIG_V1.replace('mine1\n', 'mine2\n')
const BIG_PEER = BIG.replace('row1\n', 'other\n')

/** 超帽（默认帽 5000）基线仓：src/big.js 在 base 之前入库并声明。 */
function makeBigRepo(prefix) {
  const r = makeRepo(prefix, { aLines: ['a', 'b', 'c', 'd'] })
  commitFile(r.cwd, 'src/big.js', BIG, 'pre-base big')
  const base = git(r.cwd, ['rev-parse', 'HEAD']).trim()
  setupChange(r.specBase, CHANGE, { baseline: base, declared: ['src/big.js'] })
  return r
}

test('复审回归 R17：超帽文件逐侧验证——暂存侧他侧内容被工作区副本掩盖，不得凭整体工作区链认领（默认帽与提高帽均 ambiguous）', async () => {
  const r = makeBigRepo('co-r17-')
  writeFileSync(file(r, 'src/big.js'), BIG_PEER)
  git(r.cwd, ['add', '--', 'src/big.js'])
  writeFileSync(file(r, 'src/big.js'), BIG_V1)
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG, postText: BIG_V1 })
  const s = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const hi = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1', opts: { maxBlameLines: 5500 } })
  assert.equal(entryOf(hi, 'src/big.js').attribution, 'ambiguous') // 提高帽：分层 hunk 已能识别他侧 staged 行
  assert.equal(entryOf(s, 'src/big.js').attribution, 'ambiguous') // 修复前：超帽整体文件级凭 big→v1 链判 own，掩盖了他侧 staged 内容
  assert.deepEqual(co.ownedWorkingFiles(s), [])
})

test('复审回归 R18：超帽 own 文件的未暂存内容变化必改变 digest（文件级指纹含实际拥有侧内容）', async () => {
  const r = makeBigRepo('co-r18-')
  writeFileSync(file(r, 'src/big.js'), BIG_V1)
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG, postText: BIG_V1, toolUseId: 'first' })
  const s = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  writeFileSync(file(r, 'src/big.js'), BIG_V2)
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG_V1, postText: BIG_V2, toolUseId: 'second' })
  const t = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.equal(entryOf(s, 'src/big.js').attribution, 'own')
  assert.equal(entryOf(t, 'src/big.js').attribution, 'own')
  assert.equal(s.snapshot.index['src/big.js'], t.snapshot.index['src/big.js']) // index 未变
  assert.notEqual(s.digest, t.digest) // 修复前：文件级指纹只取 index blob → own 未暂存内容变化不进 digest
})

test('复审回归 R19：可信链跨越提升——提升前（会话账本）/提升后（同会话）/新会话（仅账本）三态一致为 own', async () => {
  const r = makeBigRepo('co-r19-')
  writeFileSync(file(r, 'src/big.js'), BIG_V1)
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG, postText: BIG_V1 })
  const before = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const promoted = wc.promoteSessionClaims({ specBase: r.specBase, change: CHANGE, claimSessionId: 's1', declaredPaths: ['src/big.js'] })
  assert.equal(promoted.promoted.length, 1)
  const after = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const next = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's2' })
  assert.deepEqual([entryOf(before, 'src/big.js'), entryOf(after, 'src/big.js'), entryOf(next, 'src/big.js')].map((f) => f.attribution), ['own', 'own', 'own']) // 修复前：账本无 preHash/postHash → 提升后链断
})

test('复审回归 R20：freeze_dirty 按侧校验——工作区哈希不得授权不同的暂存内容', async () => {
  const r = makeRepo('co-r20-', { aLines: ['a', 'b', 'c', 'd'] })
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  writeFileSync(join(r.specBase, 'changes', CHANGE, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${r.base}\nfreeze_dirty:\n  files:\n    - path: src/a.js\n      contentSha256: ${wc.sha256Text(MINE4)}\n`)
  writeFileSync(file(r, 'src/a.js'), MINE4)
  const before = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.deepEqual(co.ownedWorkingFiles(before), ['src/a.js']) // 工作区内容与声明哈希一致 → explicit-declaration
  writeFileSync(file(r, 'src/a.js'), 'peer\nb\nc\nd\n') // 他侧改动并 staged
  git(r.cwd, ['add', '--', 'src/a.js'])
  writeFileSync(file(r, 'src/a.js'), MINE4)
  const s = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const staged = entryOf(s, 'src/a.js').hunks.find((h) => h.side === 'staged')
  assert.equal(staged.attribution, 'ambiguous') // 修复前：暂存侧用工作区哈希校验 → 他侧 staged 内容被显式声明授权
  assert.deepEqual(co.ownedWorkingFiles(s), [])
})

test('复审回归 R21：普通仓根的 meta.json（仅 changeName 相同）仍是普通文件，可见不排除', async () => {
  const r = makeRepo('co-r21-', { aLines: ['a', 'b', 'c', 'd'] })
  writeFileSync(join(r.cwd, 'meta.json'), JSON.stringify({ changeName: CHANGE }))
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.ok(snap.files.find((f) => f.path === 'meta.json')) // 修复前：只要 changeName 相同就排除
})

test('复审回归 R22：超帽文件存在竞争 claim（他会话同内容）——降级不得扩大认领', async () => {
  const r = makeBigRepo('co-r22-')
  writeFileSync(file(r, 'src/big.js'), BIG_V1)
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG, postText: BIG_V1, toolUseId: 'first' })
  makeClaim(r.specBase, { sessionId: 's2', change: OTHER, path: 'src/big.js', preText: BIG, postText: BIG_V1, toolUseId: 'second' })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.equal(entryOf(snap, 'src/big.js').attribution, 'ambiguous') // 修复前：只用本变更 claims 建链 → own
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
})

test('复审回归 R23（T17）：重复内容行的 own 替换——他侧远端无关提交不得让 own digest 漂移', async () => {
  const r = makeRepo('co-r23-', { aLines: ['a', '}', 'c', '}', 'e', 'f', 'g'] })
  commitFile(r.cwd, 'src/a.js', 'a\nmine\nc\n}\ne\nf\ng\n', `edit (${CHANGE} task-01)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const before = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(entryOf(before, 'src/a.js').attribution, 'own')
  commitFile(r.cwd, 'src/a.js', 'a\nmine\nc\n}\ne\nf\npeer\n', `edit (${OTHER} task-01)`)
  const after = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(entryOf(after, 'src/a.js').attribution, 'ambiguous') // 混合 own+foreign
  assert.equal(after.digest, before.digest) // 修复前：删除行 }@2 反查不命中（LCS 重复内容丢锚点）→ 退化随文件级提交混合翻转 → own digest 漂移
})

test('复审回归 R24（删除溯源守卫，禁止放宽）：同文本同行号不证明来源——严格三元不匹配不得归 own', async () => {
  const seq = ['a\nX\nb\nc\n', 'p\na\nX\nb\nc\n', 'p\na\nb\nc\n', 'p\nX\na\nb\nc\n', 'p\na\nb\nc\n']
  const r = makeRepo('co-r24-', { aLines: ['a', 'X', 'b', 'c'] }) // 基线 = seq[0]：X 在第 2 行
  for (let i = 1; i < seq.length; i++) commitFile(r.cwd, 'src/a.js', seq[i], `edit (${i === 4 ? CHANGE : OTHER} task-01)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const h = entryOf(snap, 'src/a.js').hunks.find((x) => x.oldRange[0] === 2)
  assert.ok(h, '应有基线第 2 行的删除 hunk')
  assert.notEqual(h.attribution, 'own') // A 删的是后文无关的 X（上下文不同）；按 content+lineNo 放宽会误归 own
  const removed = h.anchors.find((a) => a.change === 'removed')
  assert.equal(h.anchorOwnership[h.anchors.indexOf(removed)], 'ambiguous')
})

/** 字节级写入并提交（二进制夹具）。 */
function commitBytes(cwd, path, buf, message) {
  writeFileSync(join(cwd, path), buf)
  git(cwd, ['add', '--', path])
  git(cwd, ['commit', '-q', '-m', message])
  return git(cwd, ['rev-parse', 'HEAD']).trim()
}

test('复审回归 R25：二进制字节保真——不同已提交字节必须改变 own digest（禁止 UTF-8 解码合并不同内容）', async () => {
  const bin = (n) => Buffer.from([0, n, 10])
  const r = makeRepo('co-r25-', { aLines: ['a', 'b', 'c', 'd'] })
  commitBytes(r.cwd, 'src/a.js', bin(65), 'pre-base bin')
  const base = git(r.cwd, ['rev-parse', 'HEAD']).trim()
  setupChange(r.specBase, CHANGE, { baseline: base })
  commitBytes(r.cwd, 'src/a.js', bin(0x80), `edit (${CHANGE} task-02)`)
  const before = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  commitBytes(r.cwd, 'src/a.js', bin(0x81), `edit (${CHANGE} task-02)`)
  const after = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(entryOf(before, 'src/a.js').attribution, 'own')
  assert.equal(entryOf(after, 'src/a.js').attribution, 'own')
  assert.notEqual(before.snapshot.index['src/a.js'], after.snapshot.index['src/a.js']) // git blob 已变
  assert.notEqual(before.digest, after.digest) // 修复前：UTF-8 解码把 0x80/0x81 都替换成 U+FFFD → 指纹相同
})

test('复审回归 R26：own 已提交二进制 + 未验证的不同字节工作区改动——不得因解码合并而漏判，不进候选', async () => {
  const bin = (n) => Buffer.from([0, n, 10])
  const r = makeRepo('co-r26-', { aLines: ['a', 'b', 'c', 'd'] })
  commitBytes(r.cwd, 'src/a.js', bin(65), 'pre-base bin')
  const base = git(r.cwd, ['rev-parse', 'HEAD']).trim()
  setupChange(r.specBase, CHANGE, { baseline: base })
  commitBytes(r.cwd, 'src/a.js', bin(0x80), `edit (${CHANGE} task-02)`)
  writeFileSync(file(r, 'src/a.js'), bin(0x81)) // 他侧未验证字节改动（解码后与 0x80 同为替换字符合并）
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(entryOf(snap, 'src/a.js').attribution, 'ambiguous') // 修复前：解码后「未变化」→ 未暂存侧无判定 → 整文件 own
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
})

test('复审回归 R27：超帽文件竞争 claim 优先于显式声明——他变更 claim 产出同一内容时 freeze_dirty 不得认领', async () => {
  const r = makeBigRepo('co-r27-')
  declareVia(r.specBase, OTHER, { baseline: git(r.cwd, ['rev-parse', 'HEAD']).trim(), paths: ['src/big.js'] })
  writeFileSync(file(r, 'src/big.js'), BIG_V1)
  const base = git(r.cwd, ['rev-parse', 'HEAD']).trim()
  writeFileSync(join(r.specBase, 'changes', CHANGE, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${base}\nfreeze_dirty:\n  files:\n    - path: src/big.js\n      contentSha256: ${wc.sha256Text(BIG_V1)}\n`)
  makeClaim(r.specBase, { sessionId: 's2', change: OTHER, path: 'src/big.js', preText: BIG, postText: BIG_V1, toolUseId: 'peer' })
  const s = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const t = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1', opts: { maxBlameLines: 5500 } })
  assert.equal(entryOf(s, 'src/big.js').attribution, 'ambiguous') // 修复前：竞争检查在链判定之后，freeze 抢先认领
  assert.equal(entryOf(t, 'src/big.js').attribution, 'ambiguous')
  assert.deepEqual(co.ownedWorkingFiles(s), [])
})

test('复审回归 R28：竞争 claim 的 preHash 落在本变更可信链内部节点——视为竞争，不认领', async () => {
  const r = makeBigRepo('co-r28-')
  writeFileSync(file(r, 'src/big.js'), BIG_V2)
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG, postText: BIG_V1, toolUseId: 'one' })
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG_V1, postText: BIG_V2, toolUseId: 'two' })
  makeClaim(r.specBase, { sessionId: 's2', change: OTHER, path: 'src/big.js', preText: BIG_V1, postText: BIG_V1.replace('row1\n', 'peer\n'), toolUseId: 'peer' })
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.equal(entryOf(snap, 'src/big.js').attribution, 'ambiguous') // 修复前：只核验竞争方 postHash → 链仍判 own
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
  // 对照：竞争方 preHash 等于公共基线（同起点不同产物）不构成竞争
  const r2 = makeBigRepo('co-r28b-')
  writeFileSync(file(r2, 'src/big.js'), BIG_V2)
  makeClaim(r2.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG, postText: BIG_V1, toolUseId: 'one' })
  makeClaim(r2.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG_V1, postText: BIG_V2, toolUseId: 'two' })
  makeClaim(r2.specBase, { sessionId: 's2', change: OTHER, path: 'src/big.js', preText: BIG, postText: BIG_PEER, toolUseId: 'peer' })
  const snap2 = await co.resolveChangeOwnership({ cwd: r2.cwd, specBase: r2.specBase, change: CHANGE, sessionId: 's1' })
  assert.equal(entryOf(snap2, 'src/big.js').attribution, 'own')
})

test('复审回归 R29：混合粒度 digest——own 已提交 hunk 与 own 超帽未暂存侧同时入 digest，文件级变化不被 hunk 遮蔽', async () => {
  const baseLines = BIG.split('\n').filter((_, i, arr) => i < arr.length - 1).slice(0, 5000) // 5000 行（帽内）
  const headText = text(baseLines).replace('row1\n', 'committed\n')
  const r = makeRepo('co-r29-', { aLines: baseLines })
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  commitFile(r.cwd, 'src/a.js', headText, `edit (${CHANGE} task-02)`)
  const head = git(r.cwd, ['rev-parse', 'HEAD']).trim()
  const a = headText + 'mine1\n' // 5001 行 → 超帽未暂存侧
  const b = headText + 'mine2\n'
  writeFileSync(file(r, 'src/a.js'), a)
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: headText, postText: a, toolUseId: 'first' })
  const r1 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  writeFileSync(file(r, 'src/a.js'), b)
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: a, postText: b, toolUseId: 'second' })
  const r2 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.deepEqual([entryOf(r1, 'src/a.js').attribution, entryOf(r2, 'src/a.js').attribution], ['own', 'own'])
  assert.ok(entryOf(r1, 'src/a.js').hunks.some((h) => h.side === 'committed' && h.attribution === 'own'))
  assert.match(entryOf(r1, 'src/a.js').fileLevelOwned.unstaged, /^[0-9a-f]{40}$/)
  assert.notEqual(r1.digest, r2.digest) // 修复前：已有 own hunk 时文件级指纹被遮蔽 → 未暂存内容变化不进 digest
})

test('复审回归 R30（守卫）：他侧在 own 删除行之前插入——own digest 不漂移', async () => {
  const r = makeRepo('co-r30-', { aLines: ['a', 'b', 'c', 'd'] })
  commitFile(r.cwd, 'src/a.js', 'a\nc\nd\n', `edit (${CHANGE} task-02)`)
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  const before = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  commitFile(r.cwd, 'src/a.js', 'p\na\nc\nd\n', `edit (${OTHER} task-02)`)
  const after = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(after.digest, before.digest)
})

/** 基线 'base\n' 的仓 + 已登记变更（字节身份夹具共用）。 */
function makeByteRepo(prefix, baseText = 'base\n') {
  const r = makeRepo(prefix, { aLines: baseText.split('\n').filter((_, i, arr) => i < arr.length - 1) })
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  return r
}

test('复审回归 R31：verified Write 后被替换为非 UTF-8 字节——有损解码合并不得让可信链认领（未暂存侧）', async () => {
  const r = makeByteRepo('co-r31-')
  const own = '\0�\n' // Hook 可验证的合法 UTF-8 字节（00 EF BF BD 0A）
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: 'base\n', postText: own })
  writeFileSync(file(r, 'src/a.js'), Buffer.from(own, 'utf8'))
  const before = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.equal(entryOf(before, 'src/a.js').attribution, 'own') // 字节一致 → 链可信
  writeFileSync(file(r, 'src/a.js'), Buffer.from([0, 0x80, 0x0a])) // 不同字节，有损解码后与 own 同串
  const after = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.notEqual(after.snapshot.worktree['src/a.js'], before.snapshot.worktree['src/a.js'])
  assert.equal(entryOf(after, 'src/a.js').attribution, 'ambiguous') // 修复前：链按有损解码文本哈希判 own
  assert.ok(entryOf(after, 'src/a.js').degradedReasons.includes('lossy-utf8'))
  assert.deepEqual(co.ownedWorkingFiles(after), [])
})

test('复审回归 R32：他侧暂存非 UTF-8 字节藏在已验证工作区副本之后——暂存侧不得凭有损文本链认领', async () => {
  const r = makeByteRepo('co-r32-')
  const own = '\0�\n'
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: 'base\n', postText: own })
  writeFileSync(file(r, 'src/a.js'), Buffer.from([0, 0x80, 0x0a])) // 他侧字节并 staged
  git(r.cwd, ['add', '--', 'src/a.js'])
  writeFileSync(file(r, 'src/a.js'), Buffer.from(own, 'utf8')) // 工作区副本掩盖
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.equal(entryOf(snap, 'src/a.js').fileLevelOwned.staged, undefined) // 修复前：暂存侧按有损文本链判 own(claim)
  assert.equal(entryOf(snap, 'src/a.js').attribution, 'ambiguous')
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
})

test('复审回归 R33：已验证合法 UTF-8 文本被替换为非法 UTF-8——文本 hunk 匹配不得凭有损锚点认领', async () => {
  const r = makeByteRepo('co-r33-')
  const own = '�\n' // 合法 UTF-8（EF BF BD 0A），git 视为文本 → 走 hunk 匹配路径
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/a.js', preText: 'base\n', postText: own })
  writeFileSync(file(r, 'src/a.js'), Buffer.from(own, 'utf8'))
  const before = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.equal(entryOf(before, 'src/a.js').attribution, 'own')
  writeFileSync(file(r, 'src/a.js'), Buffer.from([0x80, 0x0a])) // 非法字节，解码后与 own 同串 → 同锚点
  const after = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  assert.equal(entryOf(after, 'src/a.js').attribution, 'ambiguous') // 修复前：有损文本锚点三元匹配 → own(claim)
  assert.deepEqual(co.ownedWorkingFiles(after), [])
})

test('复审回归 R34：freeze_dirty 精确字节声明不得授权有损解码相同的另一个二进制文件', async () => {
  const r = makeByteRepo('co-r34-', '\0base\n')
  const own = '\0�\n'
  writeFileSync(join(r.specBase, 'changes', CHANGE, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${r.base}\nfreeze_dirty:\n  files:\n    - path: src/a.js\n      contentSha256: ${wc.sha256Text(own)}\n`)
  writeFileSync(file(r, 'src/a.js'), Buffer.from(own, 'utf8'))
  const before = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.deepEqual(co.ownedWorkingFiles(before), ['src/a.js']) // 字节一致 → 显式声明生效
  writeFileSync(file(r, 'src/a.js'), Buffer.from([0, 0x80, 0x0a]))
  const after = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(entryOf(after, 'src/a.js').attribution, 'ambiguous') // 修复前：有损解码后哈希相同 → 显式声明认领
  assert.deepEqual(co.ownedWorkingFiles(after), [])
})

test('复审回归 R35：文件级可信链须逐节点唯一——两条同转换 claim 在默认帽下也不得成为唯一证据；顺序链保留证据来源', async () => {
  const r = makeBigRepo('co-r35-')
  writeFileSync(file(r, 'src/big.js'), BIG_V1)
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG, postText: BIG_V1, toolUseId: 'first' })
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG, postText: BIG_V1, toolUseId: 'second' })
  const lo = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const hi = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1', opts: { maxBlameLines: 5500 } })
  assert.equal(entryOf(hi, 'src/big.js').attribution, 'ambiguous') // hunk 级：同锚点 >1 claim
  assert.equal(entryOf(lo, 'src/big.js').attribution, 'ambiguous') // 修复前：文件级链不看证据唯一性 → own
  assert.deepEqual(co.ownedWorkingFiles(lo), [])
  // 对照：顺序两条不同 claim（big→v1→v2）→ own，且保留链证据来源
  const r2 = makeBigRepo('co-r35b-')
  writeFileSync(file(r2, 'src/big.js'), BIG_V2)
  const c1 = makeClaim(r2.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG, postText: BIG_V1, toolUseId: 'one' })
  const c2 = makeClaim(r2.specBase, { sessionId: 's1', change: CHANGE, path: 'src/big.js', preText: BIG_V1, postText: BIG_V2, toolUseId: 'two' })
  const snap = await co.resolveChangeOwnership({ cwd: r2.cwd, specBase: r2.specBase, change: CHANGE, sessionId: 's1' })
  const f = entryOf(snap, 'src/big.js')
  assert.equal(f.attribution, 'own')
  assert.deepEqual(f.fileLevelChain.unstaged, [c1.claimId, c2.claimId])
})

/** 真实 linked worktree + 登记 meta.json（独占 worktree 夹具）。 */
function makeExclusiveWt(prefix) {
  const r = makeRepo(prefix)
  const wtDir = mk(`${prefix}-wt-`)
  git(r.cwd, ['worktree', 'add', '-q', '--detach', wtDir, 'HEAD'])
  writeFileSync(join(wtDir, 'meta.json'), JSON.stringify({ changeName: CHANGE, baselineCommit: r.base, mode: 'worktree', worktreePath: wtDir }))
  setupChange(r.specBase, CHANGE, { baseline: r.base })
  return { wtDir, specBase: r.specBase, base: r.base }
}

test('复审回归 R36（N1 含 N2 对照）：有损分支竞争检查前置——同路径他方可用 claim → ambiguous 优先于独占 worktree（hunk 与文件级路径）', async () => {
  const w = makeExclusiveWt('co-r36-')
  // hunk 路径：有损文本字节（无 NUL，git 视为文本）
  writeFileSync(join(w.wtDir, 'src', 'a.js'), Buffer.from([0x80, 0x0a]))
  const ctl = await co.resolveChangeOwnership({ cwd: w.wtDir, specBase: w.specBase, change: CHANGE })
  const fc = entryOf(ctl, 'src/a.js')
  assert.equal(fc.hunks[0].attribution, 'own') // N2 对照：无他方 claim → 独占 worktree own
  assert.equal(fc.hunks[0].basis, 'exclusive-worktree')
  makeClaim(w.specBase, { sessionId: 's2', change: OTHER, path: 'src/a.js', preText: text(lines30()), postText: text(replaceLine(lines30(), 3, 'theirs')) })
  const s1 = await co.resolveChangeOwnership({ cwd: w.wtDir, specBase: w.specBase, change: CHANGE })
  const f1 = entryOf(s1, 'src/a.js')
  assert.equal(f1.hunks[0].attribution, 'ambiguous') // N1：修复前有损分支直接落独占 worktree → own
  assert.equal(f1.hunks[0].claimedBy, 'other')
  assert.equal(f1.attribution, 'ambiguous')
  assert.equal(co.ownedWorkingFiles(s1).includes('src/a.js'), false)
  // 文件级路径：含 NUL 二进制（无 hunk）——N2 对照 own(exclusive)，N1 有他方 claim → ambiguous
  writeFileSync(join(w.wtDir, 'src', 'b.js'), Buffer.from([0, 0x80, 0x0a]))
  const ctl2 = await co.resolveChangeOwnership({ cwd: w.wtDir, specBase: w.specBase, change: CHANGE })
  assert.equal(entryOf(ctl2, 'src/b.js').attribution, 'own')
  assert.equal(entryOf(ctl2, 'src/b.js').basis, 'exclusive-worktree')
  makeClaim(w.specBase, { sessionId: 's2', change: OTHER, path: 'src/b.js', preText: 'b1\nb2\nb3\n', postText: 'b1\nB2\nb3\n' })
  const s2 = await co.resolveChangeOwnership({ cwd: w.wtDir, specBase: w.specBase, change: CHANGE })
  assert.equal(entryOf(s2, 'src/b.js').attribution, 'ambiguous') // 修复前：own(exclusive-worktree)
  assert.equal(co.ownedWorkingFiles(s2).includes('src/b.js'), false)
})

test('复审回归 R37（N9）：有损 own 侧以字节证据进 digest——不依赖有损文本锚点，字节变化必改变 digest', async () => {
  const w = makeExclusiveWt('co-r37-')
  writeFileSync(join(w.wtDir, 'src', 'a.js'), Buffer.from([0x80, 0x0a]))
  const r1 = await co.resolveChangeOwnership({ cwd: w.wtDir, specBase: w.specBase, change: CHANGE })
  const f1 = entryOf(r1, 'src/a.js')
  assert.equal(f1.hunks[0].attribution, 'own')
  assert.equal(f1.hunks[0].byteEvidenceOnly, true)
  assert.equal((f1.hunks[0].anchorOwnership || []).includes('own'), false) // 修复前：ownership.fill('own') → 有损文本锚点进 digest
  assert.match(f1.fileLevelOwned.unstaged, /^[0-9a-f]{40}$/) // 修复前：hunk 路径不记该侧 blob
  writeFileSync(join(w.wtDir, 'src', 'a.js'), Buffer.from([0x81, 0x0a])) // 不同有损字节（解码同串 → 同锚点）
  const r2 = await co.resolveChangeOwnership({ cwd: w.wtDir, specBase: w.specBase, change: CHANGE })
  assert.equal(entryOf(r2, 'src/a.js').attribution, 'own')
  assert.notEqual(r1.digest, r2.digest) // 修复前：有损文本锚点相同 → digest 不变
})

// ── 2026-12-28-ownership-snapshot-slim：非声明面 untracked 行锚点省略（FR-01/02/05）──
// 省略规则：声明面（declaredList ∪ uniqueDeclared）与 freeze_dirty 显式声明命中 → 保留逐行锚点；
// 其余 untracked 文件 anchors/anchorOwnership 置空 + anchorsOmitted 留痕。M 态与已提交 hunk 不受影响（T22/T01 既有面守护）。

test('T40：非声明面 untracked 新文件——anchors 省略 + anchorsOmitted 留痕；hunk 元数据保留、dirty 门三流不变', async () => {
  const r = makeRepo('co-t40-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  writeFileSync(file(r, 'src/new.js'), 'n1\nn2\nn3\n')
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const f = entryOf(snap, 'src/new.js')
  assert.equal(f.attribution, 'ambiguous')
  assert.equal(f.working, true)
  assert.equal(f.hunks.length, 1)
  const h = f.hunks[0]
  assert.equal(h.side, 'unstaged')
  assert.deepEqual(h.newRange, [1, 3])
  assert.equal(h.patchHash.length, 64)
  assert.equal(h.anchors.length, 0)
  assert.equal(h.anchorOwnership.length, 0)
  assert.equal(h.anchorsOmitted, true)
  // dirty 门行为不变：仍按 ambiguous 进缺口三流、不进 own 面
  const gaps = co.dirtyGapEntries(snap)
  assert.ok(gaps.ambiguous.includes('src/new.js'))
  assert.deepEqual(co.ownedWorkingFiles(snap), [])
})

test('T41：声明面 untracked 新文件——逐行锚点完整保留（无 anchorsOmitted）', async () => {
  const r = makeRepo('co-t41-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/new.js'] })
  writeFileSync(file(r, 'src/new.js'), 'n1\nn2\n')
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const h = entryOf(snap, 'src/new.js').hunks[0]
  assert.equal(h.anchors.length, 2)
  assert.notEqual(h.anchorsOmitted, true)
})

test('T42：声明面 untracked + own claim——锚点保留且 hunk own(claim)（省略规则不触碰声明面 own 判定）', async () => {
  const r = makeRepo('co-t42-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/new.js'] })
  const body = 'n1\nn2\n'
  makeClaim(r.specBase, { sessionId: 's1', change: CHANGE, path: 'src/new.js', preText: '', postText: body })
  writeFileSync(file(r, 'src/new.js'), body)
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE, sessionId: 's1' })
  const f = entryOf(snap, 'src/new.js')
  assert.equal(f.hunks[0].anchors.length, 2)
  assert.equal(f.hunks[0].attribution, 'own')
  assert.equal(co.ownedWorkingFiles(snap).includes('src/new.js'), true)
})

test('T43：freeze_dirty 显式声明的 untracked 文件——锚点保留（声明覆盖判定可用）', async () => {
  const r = makeRepo('co-t43-')
  const dir = setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  const body = 'n1\nn2\n'
  writeFileSync(file(r, 'src/new.js'), body)
  writeFileSync(join(dir, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${r.base}\nfreeze_dirty:\n  files:\n    - path: src/new.js\n      contentSha256: ${wc.sha256Text(body)}\n`)
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const h = entryOf(snap, 'src/new.js').hunks[0]
  assert.equal(h.anchors.length, 2)
  assert.notEqual(h.anchorsOmitted, true)
})

test('T44：批量非声明 untracked——快照体积有界（不随行数线性膨胀）；digest 与省略文件无关', async () => {
  const r = makeRepo('co-t44-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  mkdirSync(join(r.cwd, 'proto'))
  for (let i = 0; i < 60; i++) writeFileSync(file(r, `proto/p${i}.html`), Array.from({ length: 200 }, (_, j) => `<div>row ${j} 中文内容填充</div>`).join('\n') + '\n')
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const omitted = snap.files.filter((f) => f.path.startsWith('proto/') && f.hunks.some((h) => h.anchorsOmitted === true))
  assert.equal(omitted.length, 60)
  const size = JSON.stringify(snap).length
  // 旧形态：60 文件 × 200 行 × ~190B/锚点 ≈ 2.4MB；省略后仅元数据（量级 ~100B/文件）
  assert.ok(size < 200 * 1024, `快照体积应有界，实际 ${size}`)
  // digest 只由 own 证据构成：省略文件进出不改变 digest
  for (let i = 0; i < 60; i++) rmSync(file(r, `proto/p${i}.html`))
  const snapNoNoise = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(co.computeOwnershipDigest(snap), co.computeOwnershipDigest(snapNoNoise))
})

test('T45：独占 worktree 非声明 untracked 新文件——锚点保留（exclusive 不省略）且 digest 随内容变化（评审 P1 修复）', async () => {
  const r = makeRepo('co-t45-')
  const wtDir = mk('co-t45-wt-')
  git(r.cwd, ['worktree', 'add', '-q', '--detach', wtDir, 'HEAD'])
  writeFileSync(join(wtDir, 'meta.json'), JSON.stringify({ changeName: CHANGE, baselineCommit: r.base, mode: 'worktree' }))
  setupChange(r.specBase, CHANGE, { baseline: r.base }) // 声明面为空：独占 worktree 本身是 own 证据
  writeFileSync(join(wtDir, 'new.js'), 'n1\nn2\n')
  const snapA = await co.resolveChangeOwnership({ cwd: wtDir, specBase: r.specBase, change: CHANGE })
  const f = entryOf(snapA, 'new.js')
  assert.equal(f.attribution, 'own')
  assert.equal(hunkAt(f, 1).basis, 'exclusive-worktree')
  assert.equal(f.hunks[0].anchors.length, 2, 'exclusive 下保留行锚点（不省略）')
  assert.notEqual(f.hunks[0].anchorsOmitted, true)
  assert.equal(f.hunks[0].anchorOwnership.every((x) => x === 'own'), true)
  // digest 含该文件 own 证据：内容变 → digest 变（省略则 own 证据消失、digest 恒同）
  writeFileSync(join(wtDir, 'new.js'), 'n1\nn2\nextra\n')
  const snapB = await co.resolveChangeOwnership({ cwd: wtDir, specBase: r.specBase, change: CHANGE })
  assert.notEqual(snapB.digest, snapA.digest)
})

test('T46：accept_dirty_gap 在案 untracked 文件——锚点保留（签收三元覆盖判定可工作，评审 P1 修复）', async () => {
  const r = makeRepo('co-t46-')
  const dir = setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/a.js'] })
  writeFileSync(file(r, 'dirty.txt'), 'd1\nd2\n')
  writeFileSync(join(dir, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${r.base}\naccept_dirty_gap:\n  at: t\n  files: [dirty.txt]\n`)
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const f = entryOf(snap, 'dirty.txt')
  assert.equal(f.hunks[0].anchors.length, 2, '已签收在案文件保留行锚点')
  assert.notEqual(f.hunks[0].anchorsOmitted, true)
  assert.equal(co.workingHunkAnchors(snap, 'dirty.txt').length, 2)
})

test('T47：workingUntrackedAnchors 与快照生成的三元锚点逐字段一致（同构保证签收后三元比对可判）', async () => {
  const r = makeRepo('co-t47-')
  setupChange(r.specBase, CHANGE, { baseline: r.base, declared: ['src/new.js'] })
  const body = 'x1\nx2\nx3\n'
  writeFileSync(file(r, 'src/new.js'), body)
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const viaSnap = entryOf(snap, 'src/new.js').hunks[0].anchors
  const viaCalc = co.workingUntrackedAnchors('src/new.js', body)
  const key = (a) => `${a.change}|${a.contentKey}|${a.contextKey}|${a.lineNo}`
  assert.deepEqual(viaCalc.map(key), viaSnap.map(key))
  // CRLF 文本归一后仍一致（签收现算与快照同口径）
  const crlf = 'y1\r\ny2\r\n'
  const viaCalcCrlf = co.workingUntrackedAnchors('src/crlf.js', crlf)
  const snapLf = co.workingUntrackedAnchors('src/crlf.js', 'y1\ny2\n')
  assert.deepEqual(viaCalcCrlf.map(key), snapLf.map(key))
  assert.equal(co.hunkAnchorsOmitted(snap, 'src/new.js'), false, '声明面文件未省略')
})
