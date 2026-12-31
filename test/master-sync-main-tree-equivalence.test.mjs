/**
 * 2026-12-29-master-sync-main-tree-equivalence-shortcut：sync-main「树等价短路」测试。
 * 覆盖：重放前整体树等价（idx=0，真实现场复现——同变更多次迭代被 push 压扁成一笔、逐提交重放必撞
 * 初版迭代伪冲突而两树早已相同）、重放中树等价（idx>0 迭代抵消——前缀真实 applied 后树回到 tip 树）、
 * 树不等价负例（真冲突 fail-closed 零写不变）、CLI --json/文本透传。真实隔离临时 git 仓夹具。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { linearReplayOnto, syncMain } from '../src/master-branch-ops.js'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
function runCli(repoRoot, args) {
  return spawnSync(process.execPath, [CLI, '--dir', repoRoot, ...args], {
    cwd: repoRoot, encoding: 'utf8', timeout: 120000,
    env: { ...process.env, SILLYSPEC_SESSION_ID: 't-tree-eq-cli', SILLYSPEC_WATCHER: '0', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
  })
}

const BR = 'sillyspec/master/P'

function git(cwd, args, opts = {}) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: { ...process.env, ...(opts.env || {}) }, ...opts.extra })
  if (r.status !== 0 && !opts.allowFail) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r
}
const out = (cwd, args, opts) => git(cwd, args, opts).stdout.trim()

/** 隔离 git 仓夹具：base 提交（可带初始文件）+ 集成分支 BR（自 base 分叉）。 */
function fixture(baseFiles = {}) {
  const T = mkdtempSync(join(tmpdir(), 'sync-main-tree-eq-'))
  const R = join(T, 'repo')
  spawnSync('git', ['init', '-q', '-b', 'main', R], { encoding: 'utf8' })
  git(R, ['config', 'user.email', 't@t']); git(R, ['config', 'user.name', 't']); git(R, ['config', 'core.autocrlf', 'false'])
  for (const [p, content] of Object.entries(baseFiles)) {
    const dir = join(R, p)
    writeFileSync(dir, content)
  }
  git(R, ['add', '.']); git(R, ['commit', '--allow-empty', '-qm', 'base'])
  const base = out(R, ['rev-parse', 'HEAD'])
  git(R, ['branch', BR, base])
  return { T, R, base, cleanup: () => rmSync(T, { recursive: true, force: true }) }
}

/** 在分支 br 上以 plumbing 造提交（不动主仓 index/工作区）；files 值 null 表示删除。 */
function commitOnRef(R, br, files, message, parent = null) {
  const existing = git(R, ['rev-parse', '--verify', '--quiet', `refs/heads/${br}`], { allowFail: true }).stdout.trim()
  const tip = parent || existing
  if (!tip) throw new Error(`commitOnRef: 分支 ${br} 不存在且未给 parent`)
  const tmpIndex = join(tmpdir(), `sync-tree-eq-idx-${process.pid}-${Math.random().toString(16).slice(2)}`)
  const env = { GIT_INDEX_FILE: tmpIndex }
  try {
    git(R, ['read-tree', tip], { env })
    for (const [p, content] of Object.entries(files)) {
      if (content === null) { git(R, ['update-index', '--force-remove', p], { env, allowFail: true }); continue }
      const blob = git(R, ['hash-object', '-w', '--stdin'], { extra: { input: content } }).stdout.trim()
      git(R, ['update-index', '--add', '--cacheinfo', `100644,${blob},${p}`], { env })
    }
    const tree = out(R, ['write-tree'], { env })
    const c = git(R, ['commit-tree', tree, '-p', tip], { extra: { input: message } }).stdout.trim()
    if (existing) git(R, ['update-ref', `refs/heads/${br}`, c, tip])
    else git(R, ['update-ref', `refs/heads/${br}`, c])
    return c
  } finally { try { rmSync(tmpIndex, { force: true }) } catch { /* ignore */ } }
}

test('树等价·重放前（idx=0）：同变更多次迭代被压扁成一笔、逐提交重放必撞初版迭代伪冲突而两树相同 → 整体 tree_equivalent 跳过并 CAS 推进到 onto', () => {
  const f = fixture()
  try {
    // 集成分支：同变更 X 的迭代链（初版 I1 → 终版 I2）+ 归档蒸馏 I3（复刻 2026-12-29 真实现场形态）
    const i1 = commitOnRef(f.R, BR, { 'core.md': 'v0\n- 初版契约行 alpha\n', 'impl.js': 'const v = 1 // 初版实现\n', 't.mjs': 'assert(1) // 初版用例\n' }, 'feat(master): 等价重放初版 (2026-12-28-change-x task-01)')
    const i2 = commitOnRef(f.R, BR, { 'core.md': 'v0\n- 终版契约行 beta\n', 'impl.js': 'const v = 2 // 终版实现\n', 't.mjs': 'assert(2) // 终版用例\n' }, 'fix(master): 等价重放终版 (2026-12-28-change-x task-02)')
    const i3 = commitOnRef(f.R, BR, { 'unmapped.md': 'distill\n' }, 'chore(archive): 2026-12-28-change-x 归档蒸馏留档')
    // main：push by-change 压扁成一笔 squash（内容 = 迭代终版累计）——两树完全相同
    const s1 = commitOnRef(f.R, 'main', { 'core.md': 'v0\n- 终版契约行 beta\n', 'impl.js': 'const v = 2 // 终版实现\n', 't.mjs': 'assert(2) // 终版用例\n', 'unmapped.md': 'distill\n' }, 'feat(master): 等价重放 (2026-12-28-change-x)')
    assert.equal(out(f.R, ['rev-parse', `${s1}^`]), f.base, 'squash 基于 base')
    assert.equal(out(f.R, ['rev-parse', 'main^{tree}']), out(f.R, ['rev-parse', `${BR}^{tree}`]), '夹具前提：两树相同')
    // 夹具自证：逐提交重放 I1 必撞真冲突（三方合并冲突，非空映射轻易路径）——修复前该形态 sync_main_conflict
    const mt = git(f.R, ['merge-tree', '--write-tree', `--merge-base=${f.base}`, 'main', i1], { allowFail: true })
    assert.notEqual(mt.status, 0, '夹具前提：I1 逐提交重放撞冲突')

    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: s1 })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(r.newTip, s1, '分支推进到 onto')
    assert.equal(r.oldTip, i3)
    assert.equal(r.replayed.length, 0, '不新建提交')
    assert.equal(r.skippedEquivalent.length, 3, '迭代链 3 提交整体跳过')
    for (const e of r.skippedEquivalent) assert.equal(e.reason, 'tree_equivalent')
    assert.equal(r.replayReport.length, 3)
    for (const e of r.replayReport) { assert.equal(e.status, 'skipped_equivalent'); assert.equal(e.reason, 'tree_equivalent') }
    assert.equal(r.mapping.length, 3)
    for (const m of r.mapping) { assert.equal(m.empty, true); assert.equal(m.to, s1) }
    assert.equal(r.noop, undefined, '非早退路径（commits.length>0 走末尾 CAS update-ref）')
    assert.equal(r.fastForward, undefined, 'fastForward 标记属 commits.length===0 早退路径')
    assert.equal(r.errors, undefined)
    // ref 实际经 CAS 推进；同步后与 onto 树一致
    assert.equal(out(f.R, ['rev-parse', `refs/heads/${BR}`]), s1)
    assert.equal(out(f.R, ['diff', '--stat', 'main', BR]), '', 'git diff main 分支 为空')
  } finally { f.cleanup() }
})

test('树等价·重放中（idx>0 迭代抵消）：前缀含真实 applied 提交后当前重放位置树 === tip 树 → 剩余整体 tree_equivalent（优先于 merge-tree/empty_diff）', () => {
  const f = fixture({ 'a.txt': 'A0\n', 'b.txt': 'B0\n', 'c.txt': 'C0\n' })
  try {
    // 分支 A+B+C 各改独立文件：A 改 a.txt、B 改 b.txt（main 没有的真新内容）、C 改 c.txt——tip 树 = A1/B1/C1
    const A = commitOnRef(f.R, BR, { 'a.txt': 'A1\n' }, 'feat: A (2026-12-28-mm-a)')
    const B = commitOnRef(f.R, BR, { 'b.txt': 'B1\n' }, 'feat: B (2026-12-28-mm-b)')
    const C = commitOnRef(f.R, BR, { 'c.txt': 'C1\n' }, 'feat: C (2026-12-28-mm-c)')
    // main：A+C 内容的 squash（无 B）——树 = A1/B0/C1 ≠ 分支 tip 树 → idx=0 不命中
    const s1 = commitOnRef(f.R, 'main', { 'a.txt': 'A1\n', 'c.txt': 'C1\n' }, 'feat: A+C squash (2026-12-28-mm-a)')
    assert.notEqual(out(f.R, ['rev-parse', 'main^{tree}']), out(f.R, ['rev-parse', `${BR}^{tree}`]), '夹具前提：两树不同')

    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: s1 })
    assert.equal(r.ok, true, JSON.stringify(r))
    // A：内容已在 main → 既有 empty_diff 路径；B：真新内容 applied；C：parent 树 == tip 树 → tree_equivalent
    assert.deepEqual(r.replayReport.map((e) => `${e.status}:${e.reason || ''}`), ['skipped_equivalent:empty_diff', 'applied:', 'skipped_equivalent:tree_equivalent'])
    assert.equal(r.replayed.length, 1, 'B 重放为新提交')
    assert.equal(r.newTip, r.replayed[0], '末尾 CAS 推进到含 B 的重放链')
    // 最终树 === 原分支 tip 树（B 带入后与分支内容一致）
    assert.equal(out(f.R, ['rev-parse', `${r.newTip}^{tree}`]), out(f.R, ['rev-parse', `${C}^{tree}`]))
    assert.equal(out(f.R, ['rev-parse', `refs/heads/${BR}`]), r.newTip)
    assert.equal(r.mapping.find((m) => m.from === C).empty, true)
    assert.equal(r.mapping.find((m) => m.from === B).to, r.replayed[0])
  } finally { f.cleanup() }
})

test('树等价·负例：分支含 main 没有的真新内容且与 main 新增撞行（两树不同）→ 仍 sync_main_conflict fail-closed 零写，无 tree_equivalent 混入', () => {
  const f = fixture({ 'f.txt': 'base\n' })
  try {
    const c1 = commitOnRef(f.R, BR, { 'f.txt': 'base\n- 分支新增行\n' }, 'feat: 分支新内容 (2026-12-28-mm-x)')
    const s1 = commitOnRef(f.R, 'main', { 'f.txt': 'base\n- main 新增行\n' }, 'feat: main 新增行 (2026-12-28-mm-y)')
    assert.notEqual(out(f.R, ['rev-parse', 'main^{tree}']), out(f.R, ['rev-parse', `${BR}^{tree}`]), '夹具前提：两树不同')

    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: s1 })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'sync_main_conflict')
    assert.ok(Array.isArray(r.conflicts) && r.conflicts.length > 0, 'conflicts 非空')
    assert.ok(!JSON.stringify(r).includes('tree_equivalent'), '无 tree_equivalent 混入')
    assert.equal(out(f.R, ['rev-parse', `refs/heads/${BR}`]), c1, 'ref 零写（tip 不变）')
  } finally { f.cleanup() }
})

/** 写最小 specBase/changes/P/master-branch.json（syncMain 账本）。 */
function writeLedger(f, branchRec) {
  const specBase = join(f.T, 'spec')
  const pdir = join(specBase, 'changes', 'P')
  mkdirSync(pdir, { recursive: true })
  const lp = join(pdir, 'master-branch.json')
  writeFileSync(lp, JSON.stringify({ schemaVersion: 1, parent: 'P', branches: [branchRec], lastJoint: null }, null, 2))
  return { specBase, ledgerPath: lp }
}

/** 写 CLI 形态 specBase（<repo>/.sillyspec/changes/P/master-branch.json + local.yaml）。 */
function writeCliSpec(f, branchRec) {
  const specBase = join(f.R, '.sillyspec')
  const pdir = join(specBase, 'changes', 'P')
  mkdirSync(pdir, { recursive: true })
  writeFileSync(join(specBase, 'local.yaml'), 'project: t\n')
  const lp = join(pdir, 'master-branch.json')
  writeFileSync(lp, JSON.stringify({ schemaVersion: 1, parent: 'P', branches: [branchRec], lastJoint: null }, null, 2))
  return { specBase, ledgerPath: lp }
}

/** 树等价夹具（账本/CLI 用例共用）：分支迭代链 I1+I2+I3，main 一笔 squash，两树相同。 */
function treeEquivFixture() {
  const f = fixture()
  commitOnRef(f.R, BR, { 'core.md': 'v0\n- 初版契约行 alpha\n', 'impl.js': 'const v = 1 // 初版实现\n', 't.mjs': 'assert(1) // 初版用例\n' }, 'feat(master): 等价重放初版 (2026-12-28-change-x task-01)')
  const i2 = commitOnRef(f.R, BR, { 'core.md': 'v0\n- 终版契约行 beta\n', 'impl.js': 'const v = 2 // 终版实现\n', 't.mjs': 'assert(2) // 终版用例\n' }, 'fix(master): 等价重放终版 (2026-12-28-change-x task-02)')
  const i3 = commitOnRef(f.R, BR, { 'unmapped.md': 'distill\n' }, 'chore(archive): 2026-12-28-change-x 归档蒸馏留档')
  const s1 = commitOnRef(f.R, 'main', { 'core.md': 'v0\n- 终版契约行 beta\n', 'impl.js': 'const v = 2 // 终版实现\n', 't.mjs': 'assert(2) // 终版用例\n', 'unmapped.md': 'distill\n' }, 'feat(master): 等价重放 (2026-12-28-change-x)')
  return { ...f, i2, i3, s1 }
}

test('syncMain·树等价：branches 透传 tree_equivalent，账本锚打 replayEmpty 且无 anchor 警告，账本 tip 推进', async () => {
  const f = treeEquivFixture()
  try {
    const { specBase, ledgerPath } = writeLedger(f, {
      repo: 'main', name: BR, base: f.base, tip: f.i3,
      integrated: [{ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: f.i2, at: 'x' }], lastMerge: null,
    })
    const r = await syncMain({ cwd: f.R, specBase, parentId: 'P', repoKeys: ['main'] })
    assert.equal(r.ok, true, JSON.stringify(r.errors))
    assert.deepEqual(r.errors, [])
    assert.deepEqual(r.warnings, [])
    const b = r.branches[0]
    assert.equal(b.tip, f.s1, '分支推进到 onto')
    assert.equal(b.skippedEquivalent.length, 3)
    for (const e of b.skippedEquivalent) assert.equal(e.reason, 'tree_equivalent')
    assert.equal(b.replayReport.length, 3)
    // 账本：integrated 锚（指向被跳过的 i2）打 replayEmpty，commit 不改写；tip 推进
    const rec = JSON.parse(readFileSync(ledgerPath, 'utf8')).branches[0]
    assert.equal(rec.tip, f.s1)
    assert.equal(rec.integrated[0].commit, f.i2, '空映射不改写锚 commit')
    assert.equal(rec.integrated[0].replayEmpty, true, '锚打 replayEmpty')
  } finally { f.cleanup() }
})

test('CLI·树等价：--json 透传 skippedEquivalent[].reason=tree_equivalent 与 replayReport 且旧字段在场；文本含 tree_equivalent 可读说明', async () => {
  const f = treeEquivFixture()
  try {
    writeCliSpec(f, { repo: 'main', name: BR, base: f.base, tip: f.i3, integrated: [], lastMerge: null })
    const rj = runCli(f.R, ['master', 'branch', 'sync-main', '--change', 'P', '--repo', 'main', '--json'])
    assert.equal(rj.status, 0, rj.stderr)
    const j = JSON.parse(rj.stdout)
    assert.equal(j.ok, true)
    assert.deepEqual(j.errors, [])
    const b = j.branches[0]
    assert.equal(b.skippedEquivalent.length, 3)
    for (const e of b.skippedEquivalent) assert.equal(e.reason, 'tree_equivalent')
    assert.equal(b.replayReport.length, 3)
    // 旧字段在场
    assert.ok(Array.isArray(b.skipped)); assert.ok(Array.isArray(b.replayed))
    assert.equal(typeof b.behindMain, 'number'); assert.equal(typeof b.diverged, 'boolean')
    assert.equal(b.tip, f.s1)

    // 文本模式（再跑一次幂等 noop——分支已同步；构造第二个夹具验证命中态文本）
    const f2 = treeEquivFixture()
    try {
      writeCliSpec(f2, { repo: 'main', name: BR, base: f2.base, tip: f2.i3, integrated: [], lastMerge: null })
      const rt = runCli(f2.R, ['master', 'branch', 'sync-main', '--change', 'P', '--repo', 'main'])
      assert.equal(rt.status, 0, rt.stderr)
      assert.ok(rt.stdout.includes('skippedEquivalent=3'), rt.stdout)
      assert.ok(rt.stdout.includes('tree_equivalent=3'), rt.stdout)
      assert.ok(rt.stdout.includes('分支树已与默认分支一致'), rt.stdout)
    } finally { f2.cleanup() }
  } finally { f.cleanup() }
})

test('树等价·历史树包含（r15）：main 曾在祖先提交达到与分支 tip 相同的树、之后又叠新提交（当前树不等）→ 仍整体 tree_equivalent 跳过（evidence.matchedCommit）', () => {
  const f = fixture()
  try {
    // 分支迭代链：I1 → I2（tip 树 T = a:A / b:B1）
    const i1 = commitOnRef(f.R, BR, { 'a.txt': 'A\n', 'b.txt': 'B0\n' }, 'feat: I1 (2026-12-29-hist-case)')
    const i2 = commitOnRef(f.R, BR, { 'b.txt': 'B1\n' }, 'feat: I2 (2026-12-29-hist-case)')
    // main：M0 恰好到达树 T（与分支 tip 同树），M1 再叠新提交（当前树 ≠ T）——复刻 2026-12-29 10:00 现场
    const m0 = commitOnRef(f.R, 'main', { 'a.txt': 'A\n', 'b.txt': 'B1\n' }, 'feat: main reaches T (2026-12-29-hist-case)')
    const m1 = commitOnRef(f.R, 'main', { 'c.txt': 'C\n' }, 'feat: main advances (2026-12-29-hist-case)')
    assert.equal(out(f.R, ['rev-parse', `${m0}^{tree}`]), out(f.R, ['rev-parse', `${BR}^{tree}`]), '夹具前提：M0 树 === 分支 tip 树')
    assert.notEqual(out(f.R, ['rev-parse', 'main^{tree}']), out(f.R, ['rev-parse', `${BR}^{tree}`]), '夹具前提：当前 main 树 ≠ 分支 tip 树（r13 精确相等不成立）')

    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: m1 })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(r.newTip, m1, '分支推进到 onto')
    assert.equal(r.replayed.length, 0, '不新建提交')
    assert.equal(r.skippedEquivalent.length, 2, '重放集 2 提交整体跳过')
    for (const e of r.skippedEquivalent) {
      assert.equal(e.reason, 'tree_equivalent')
      assert.equal(e.evidence && e.evidence.matchedCommit, m0, '历史命中附 evidence.matchedCommit=M0')
    }
    assert.equal(r.replayReport.length, 2)
    for (const e of r.replayReport) { assert.equal(e.status, 'skipped_equivalent'); assert.equal(e.reason, 'tree_equivalent') }
    for (const m of r.mapping) { assert.equal(m.empty, true); assert.equal(m.to, m1) }
    assert.equal(r.noop, undefined)
    assert.equal(r.fastForward, undefined)
    assert.equal(out(f.R, ['rev-parse', `refs/heads/${BR}`]), m1, 'ref 经 CAS 推进')
    assert.equal(out(f.R, ['diff', '--stat', 'main', BR]), '', '同步后树一致')
  } finally { f.cleanup() }
})

test('树等价·无历史同树对照（r15 不误触发）：main 历史从未出现分支 tip 树 → 仍走既有路径（真冲突 fail-closed）', () => {
  const f = fixture({ 'f.txt': 'base\n' })
  try {
    const c1 = commitOnRef(f.R, BR, { 'f.txt': 'base\n- 分支新增行\n' }, 'feat: 分支新内容 (2026-12-29-hist-neg)')
    const s1 = commitOnRef(f.R, 'main', { 'f.txt': 'base\n- main 新增行\n' }, 'feat: main 新增行 (2026-12-29-hist-neg)')

    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: s1 })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'sync_main_conflict')
    assert.ok(!JSON.stringify(r).includes('tree_equivalent'), '无历史同树不得触发 tree_equivalent')
    assert.ok(!JSON.stringify(r).includes('matchedCommit'), '无历史同树不得出现 matchedCommit evidence')
    assert.equal(out(f.R, ['rev-parse', `refs/heads/${BR}`]), c1, 'ref 零写')
  } finally { f.cleanup() }
})
