/**
 * 2026-12-28-master-sync-main-idempotent-replay：sync-main「同变更不同 SHA」等价重放测试。
 * 覆盖：linearReplayOnto 等价判定（patch-id / 空 diff / 冲突块包含）、真冲突 fail-closed 诊断、
 * syncMain 透传与账本 replayEmpty/assess 一致性、CLI --json 与文本输出。真实隔离临时 git 仓夹具。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { linearReplayOnto, syncMain, assessBranchDelivery } from '../src/master-branch-ops.js'

const CLI = fileURLToPath(new URL('../src/index.js', import.meta.url))
function runCli(repoRoot, args) {
  return spawnSync(process.execPath, [CLI, '--dir', repoRoot, ...args], {
    cwd: repoRoot, encoding: 'utf8', timeout: 120000,
    env: { ...process.env, SILLYSPEC_SESSION_ID: 't-eq-cli', SILLYSPEC_WATCHER: '0', SILLYHUB_MCP_URL: '', SILLYHUB_MCP_TOKEN: '' },
  })
}

const BR = 'sillyspec/master/P'

function git(cwd, args, opts = {}) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: { ...process.env, ...(opts.env || {}) }, ...opts.extra })
  if (r.status !== 0 && !opts.allowFail) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r
}
const out = (cwd, args, opts) => git(cwd, args, opts).stdout.trim()

/** 隔离 git 仓夹具：base 提交 + 集成分支 BR（自 base 分叉）。 */
function fixture() {
  const T = mkdtempSync(join(tmpdir(), 'sync-main-eq-'))
  const R = join(T, 'repo')
  spawnSync('git', ['init', '-q', '-b', 'main', R], { encoding: 'utf8' })
  git(R, ['config', 'user.email', 't@t']); git(R, ['config', 'user.name', 't']); git(R, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(R, 'changelog.md'), 'log\n')
  writeFileSync(join(R, 'f.txt'), 'base\n')
  git(R, ['add', '.']); git(R, ['commit', '-qm', 'base'])
  const base = out(R, ['rev-parse', 'HEAD'])
  git(R, ['branch', BR, base])
  return { T, R, base, cleanup: () => rmSync(T, { recursive: true, force: true }) }
}

/** 在分支 br 上以 plumbing 造提交（不动主仓 index/工作区）；files 值 null 表示删除。 */
function commitOnRef(R, br, files, message, parent = null) {
  const existing = git(R, ['rev-parse', '--verify', '--quiet', `refs/heads/${br}`], { allowFail: true }).stdout.trim()
  const tip = parent || existing
  if (!tip) throw new Error(`commitOnRef: 分支 ${br} 不存在且未给 parent`)
  const tmpIndex = join(tmpdir(), `sync-eq-idx-${process.pid}-${Math.random().toString(16).slice(2)}`)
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

test('等价重放·patch-id：集成分支提交与主分支独有提交同 diff 异 SHA（main 后续追加同文件）→ 跳过并写空映射', () => {
  const f = fixture()
  try {
    // 集成分支提交 I1
    const i1 = commitOnRef(f.R, BR, { 'changelog.md': 'log\n- change A\n', 'a.txt': 'new\n' }, 'feat(master): C1 integrate (change 2026-12-28-change-a)')
    // main 同内容不同 SHA（commit message 不同 → SHA 不同、patch-id 相同）+ 后续追加同文件造成三方冲突
    const s1 = commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- change A\n', 'a.txt': 'new\n' }, 'feat(x): change A (2026-12-28-change-a)')
    const s2 = commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- change A\n- change B\n' }, 'feat(x): change B')
    assert.notEqual(i1, s1, '同内容不同 SHA 前提成立')
    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: s2 })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(r.replayed.length, 0, '不新建提交')
    assert.equal(r.skippedEquivalent.length, 1)
    assert.equal(r.skippedEquivalent[0].commit, i1)
    assert.equal(r.skippedEquivalent[0].reason, 'patch_id_match')
    assert.equal(r.skippedEquivalent[0].evidence.matchedCommit, s1)
    assert.deepEqual(r.mapping, [{ from: i1, to: s2, empty: true }], 'mapping 空映射保持完整性')
    assert.deepEqual(r.skipped, [], '等价跳过不写入旧 skipped[]')
    assert.deepEqual(r.replayReport, [{ commit: i1, status: 'skipped_equivalent', reason: 'patch_id_match' }])
    assert.equal(out(f.R, ['rev-parse', BR]), s2, '集成分支线性落到 main HEAD（无 force/reset）')
  } finally { f.cleanup() }
})

test('等价重放·squash 组合：集成分支两提交对应 main 一笔 squash + 后续追加 → 均按冲突块包含跳过', () => {
  const f = fixture()
  try {
    const i1 = commitOnRef(f.R, BR, { 'changelog.md': 'log\n- A1\n', 'a.txt': 'a1\n' }, 'feat(master): C1 integrate (change 2026-12-28-change-a)')
    const i2 = commitOnRef(f.R, BR, { 'changelog.md': 'log\n- A1\n- A2\n' }, 'chore(archive): 2026-12-28-change-a 归档蒸馏留档')
    const sq = commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- A1\n- A2\n', 'a.txt': 'a1\n' }, 'feat(x): change A (2026-12-28-change-a)')
    const s2 = commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- A1\n- A2\n- other\n' }, 'feat(x): other change')
    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: s2 })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(r.replayed.length, 0)
    assert.deepEqual(r.skippedEquivalent.map((x) => [x.commit, x.reason]), [[i1, 'contained_in_default_branch'], [i2, 'contained_in_default_branch']])
    assert.deepEqual(r.skippedEquivalent[0].evidence.conflictFiles, ['changelog.md'])
    assert.deepEqual(r.mapping, [{ from: i1, to: s2, empty: true }, { from: i2, to: s2, empty: true }])
    assert.deepEqual(r.replayReport.map((x) => x.status), ['skipped_equivalent', 'skipped_equivalent'])
    assert.equal(out(f.R, ['rev-parse', BR]), s2)
    assert.notEqual(sq, i2)
  } finally { f.cleanup() }
})

test('等价重放·真冲突负例：ours=z vs theirs=y（-X ours 归约树==父树）不得误判等价，fail-closed 零写', () => {
  const f = fixture()
  try {
    const i1 = commitOnRef(f.R, BR, { 'f.txt': 'y\n' }, 'feat: branch y')
    const m1 = commitOnRef(f.R, 'main', { 'f.txt': 'z\n' }, 'feat: main z')
    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: m1 })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'sync_main_conflict')
    assert.deepEqual(r.conflicts, ['f.txt'])
    assert.deepEqual(r.skippedEquivalent, [])
    assert.equal(r.replayReport.length, 1)
    assert.equal(r.replayReport[0].status, 'conflict')
    assert.deepEqual(r.replayReport[0].conflicts, ['f.txt'])
    assert.equal(out(f.R, ['rev-parse', BR]), i1, '冲突零写：集成分支 ref 不变')
  } finally { f.cleanup() }
})

test('等价重放·混合：等价跳过之后的新内容提交正常 applied，replayReport 顺序正确', () => {
  const f = fixture()
  try {
    const i1 = commitOnRef(f.R, BR, { 'changelog.md': 'log\n- A\n', 'e.txt': 'eq\n' }, 'feat(master): C1 integrate (change 2026-12-28-change-a)')
    commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- A\n', 'e.txt': 'eq\n' }, 'feat(x): change A (2026-12-28-change-a)')
    const s2 = commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- A\n- B\n' }, 'feat(x): change B')
    const i2 = commitOnRef(f.R, BR, { 'n.txt': 'new\n' }, 'feat: new content')
    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: s2 })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(r.replayed.length, 1)
    assert.equal(r.skippedEquivalent.length, 1)
    assert.equal(r.skippedEquivalent[0].commit, i1)
    assert.deepEqual(r.replayReport.map((x) => [x.commit, x.status]), [[i1, 'skipped_equivalent'], [i2, 'applied']])
    assert.equal(r.replayReport[1].to, r.replayed[0])
    assert.equal(out(f.R, ['rev-parse', `${r.newTip}^`]), s2, '新提交父 = onto（等价跳过不改 parent）')
    assert.equal(out(f.R, ['show', `${r.newTip}:n.txt`]), 'new')
    assert.equal(out(f.R, ['show', `${r.newTip}:e.txt`]), 'eq')
    assert.equal(out(f.R, ['rev-parse', BR]), r.newTip)
  } finally { f.cleanup() }
})

test('等价重放·非 content 冲突（modify/delete）：-X ours 归约失败 → 真冲突 fail-closed 不误跳', () => {
  const f = fixture()
  try {
    const i1 = commitOnRef(f.R, BR, { 'f.txt': 'theirs-mod\n' }, 'feat: modify f')
    const m1 = commitOnRef(f.R, 'main', { 'f.txt': null }, 'feat: delete f')
    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: m1 })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'sync_main_conflict')
    assert.deepEqual(r.skippedEquivalent, [])
    assert.equal(r.replayReport[0].status, 'conflict')
    assert.equal(out(f.R, ['rev-parse', BR]), i1, '零写')
  } finally { f.cleanup() }
})

test('等价重放·CRLF 行尾：冲突块包含核流行尾归一，CRLF 文件不因换行差异误判', () => {
  const f = fixture()
  try {
    writeFileSync(join(f.R, 'changelog.md'), 'log\r\n')
    // 重新提交 base（CRLF 内容）并重置 BR 指向新 base
    git(f.R, ['add', 'changelog.md']); git(f.R, ['commit', '-qm', 'crlf base'])
    const base2 = out(f.R, ['rev-parse', 'HEAD'])
    git(f.R, ['update-ref', `refs/heads/${BR}`, base2])
    const i1 = commitOnRef(f.R, BR, { 'changelog.md': 'log\r\n- A\r\n' }, 'feat: crlf change')
    const m1 = commitOnRef(f.R, 'main', { 'changelog.md': 'log\r\n- A\r\n- B\r\n' }, 'feat: crlf other')
    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: base2, onto: m1 })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(r.skippedEquivalent.length, 1)
    assert.equal(r.skippedEquivalent[0].commit, i1)
    assert.equal(r.skippedEquivalent[0].reason, 'contained_in_default_branch')
    assert.equal(out(f.R, ['rev-parse', BR]), m1)
  } finally { f.cleanup() }
})

test('真冲突诊断·混合：先等价跳过后遇真冲突 → skippedEquivalentCount=1、replayReport 顺序与 suggestion 齐全', () => {
  const f = fixture()
  try {
    const i1 = commitOnRef(f.R, BR, { 'changelog.md': 'log\n- A\n', 'e.txt': 'eq\n' }, 'feat(master): C1 integrate (change 2026-12-28-change-a)')
    commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- A\n', 'e.txt': 'eq\n' }, 'feat(x): change A (2026-12-28-change-a)')
    commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- A\n- B\n' }, 'feat(x): change B')
    const m3 = commitOnRef(f.R, 'main', { 'f.txt': 'main-z\n' }, 'feat: main touches f')
    const i2 = commitOnRef(f.R, BR, { 'f.txt': 'branch-y\n' }, 'feat: branch touches f')
    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: m3 })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'sync_main_conflict')
    assert.equal(r.commit, i2)
    assert.deepEqual(r.conflicts, ['f.txt'])
    assert.equal(r.skippedEquivalentCount, 1)
    assert.equal(r.skippedEquivalent.length, 1)
    assert.equal(r.skippedEquivalent[0].commit, i1)
    assert.equal(r.replayReport.length, 2)
    assert.equal(r.replayReport[0].status, 'skipped_equivalent')
    assert.equal(r.replayReport[1].status, 'conflict')
    assert.deepEqual(r.replayReport[1].conflicts, ['f.txt'])
    assert.equal(typeof r.suggestion, 'string')
    assert.ok(r.suggestion.length > 0 && !/force|reset --hard/i.test(r.suggestion), 'suggestion 可操作且不含破坏性操作字样')
    assert.equal(r.replayReport[1].suggestion, r.suggestion)
    assert.equal(r.diagnosis, 'new_content_conflict')
    assert.equal(r.replayReport[1].diagnosis, 'new_content_conflict')
    assert.equal(out(f.R, ['rev-parse', BR]), i2, '真冲突零写：ref 不变')
  } finally { f.cleanup() }
})

test('真冲突诊断·同名 change 异内容：diagnosis=same_change_content_differs + matchedChange（不按 change 名跳过）', () => {
  const f = fixture()
  try {
    const i1 = commitOnRef(f.R, BR, { 'f.txt': 'branch-y\n' }, 'feat(master): C1 integrate（deliveryRoundId r1；change 2026-12-28-same-change）')
    const m1 = commitOnRef(f.R, 'main', { 'f.txt': 'main-z\n' }, 'feat(x): 2026-12-28-same-change 实现')
    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: m1 })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'sync_main_conflict')
    assert.equal(r.diagnosis, 'same_change_content_differs')
    assert.equal(r.matchedChange, '2026-12-28-same-change')
    assert.equal(r.replayReport[0].diagnosis, 'same_change_content_differs')
    assert.equal(r.replayReport[0].matchedChange, '2026-12-28-same-change')
    assert.deepEqual(r.skippedEquivalent, [], '同名 change 不得当作等价跳过（D-009）')
    assert.ok(!/force|reset --hard/i.test(r.suggestion))
    assert.equal(out(f.R, ['rev-parse', BR]), i1, '零写')
  } finally { f.cleanup() }
})

/** 写最小 specBase/changes/P/master-branch.json（syncMain 账本）。 */
function writeLedger(f, branchRec) {
  const specBase = join(f.T, 'spec')
  const pdir = join(specBase, 'changes', 'P')
  mkdirSync(pdir, { recursive: true })
  const ledger = { schemaVersion: 1, parent: 'P', branches: [branchRec], lastJoint: null }
  const lp = join(pdir, 'master-branch.json')
  writeFileSync(lp, JSON.stringify(ledger, null, 2))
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

test('syncMain·等价跳过：branches 透传 skippedEquivalent/replayReport，账本锚 replayEmpty 且 assess=merged(replay_empty)', async () => {
  const f = fixture()
  try {
    const i1 = commitOnRef(f.R, BR, { 'changelog.md': 'log\n- A\n', 'a.txt': 'new\n' }, 'feat(master): C1 integrate (change 2026-12-28-change-a)')
    commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- A\n', 'a.txt': 'new\n' }, 'feat(x): change A (2026-12-28-change-a)')
    const s2 = commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- A\n- B\n' }, 'feat(x): change B')
    const { specBase, ledgerPath } = writeLedger(f, {
      repo: 'main', name: BR, base: f.base, tip: i1,
      integrated: [{ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }], lastMerge: null,
    })
    const r = await syncMain({ cwd: f.R, specBase, parentId: 'P', repoKeys: ['main'] })
    assert.equal(r.ok, true, JSON.stringify(r.errors))
    const b = r.branches[0]
    assert.equal(b.tip, s2)
    assert.equal(b.skippedEquivalent.length, 1)
    assert.equal(b.skippedEquivalent[0].commit, i1)
    assert.equal(b.skippedEquivalent[0].reason, 'patch_id_match')
    assert.equal(b.replayReport.length, 1)
    assert.equal(b.replayReport[0].status, 'skipped_equivalent')
    assert.ok(!r.warnings.some((w) => w.includes('anchor_not_in_replay')), JSON.stringify(r.warnings))
    const rec = JSON.parse(readFileSync(ledgerPath, 'utf8')).branches[0]
    assert.equal(rec.tip, s2)
    assert.equal(rec.integrated[0].commit, i1, '锚 commit 不改写')
    assert.equal(rec.integrated[0].replayEmpty, true, '空映射 → replayEmpty')
    assert.equal(rec.integrated[0].rebasedFrom, undefined)
    const a = assessBranchDelivery({ repoRoot: f.R, rec, specBase })
    assert.equal(a.rounds[0].disposition, 'merged')
    assert.equal(a.rounds[0].basis, 'replay_empty')
    assert.equal(a.state, 'fully_merged')
  } finally { f.cleanup() }
})

test('syncMain·真冲突：errors 附 suggestion/diagnosis/skippedEquivalentCount，branches 带 replayReport，ref 与账本零写', async () => {
  const f = fixture()
  try {
    const i1 = commitOnRef(f.R, BR, { 'changelog.md': 'log\n- A\n', 'e.txt': 'eq\n' }, 'feat(master): C1 integrate (change 2026-12-28-change-a)')
    commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- A\n', 'e.txt': 'eq\n' }, 'feat(x): change A (2026-12-28-change-a)')
    commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- A\n- B\n' }, 'feat(x): change B')
    commitOnRef(f.R, 'main', { 'f.txt': 'main-z\n' }, 'feat: main f')
    const i2 = commitOnRef(f.R, BR, { 'f.txt': 'branch-y\n' }, 'feat: branch f')
    const { specBase, ledgerPath } = writeLedger(f, {
      repo: 'main', name: BR, base: f.base, tip: i2,
      integrated: [{ childId: 'C', deliveryRoundId: 'r1-abcdef12', repo: 'main', commit: i1, at: 'x' }], lastMerge: null,
    })
    const beforeLedger = readFileSync(ledgerPath, 'utf8')
    const r = await syncMain({ cwd: f.R, specBase, parentId: 'P', repoKeys: ['main'] })
    assert.equal(r.ok, false)
    const e = r.errors[0]
    assert.equal(e.code, 'sync_main_conflict')
    assert.deepEqual(e.conflicts, ['f.txt'])
    assert.equal(typeof e.suggestion, 'string')
    assert.ok(e.suggestion.length > 0)
    assert.equal(e.diagnosis, 'new_content_conflict')
    assert.equal(e.skippedEquivalentCount, 1)
    assert.equal(r.branches[0].conflicts.length, 1)
    assert.deepEqual(r.branches[0].conflicts, ['f.txt'])
    assert.equal(r.branches[0].replayReport.length, 2)
    assert.equal(r.branches[0].replayReport[0].status, 'skipped_equivalent')
    assert.equal(r.branches[0].replayReport[1].status, 'conflict')
    assert.equal(r.branches[0].skippedEquivalent.length, 1)
    assert.equal(out(f.R, ['rev-parse', BR]), i2, '集成分支 ref 零写')
    assert.equal(readFileSync(ledgerPath, 'utf8'), beforeLedger, '账本零写')
  } finally { f.cleanup() }
})

test('CLI sync-main --json：等价场景回执含 skippedEquivalent/replayReport 且旧字段仍在', () => {
  const f = fixture()
  try {
    const i1 = commitOnRef(f.R, BR, { 'changelog.md': 'log\n- A\n', 'a.txt': 'new\n' }, 'feat(master): C1 integrate (change 2026-12-28-change-a)')
    commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- A\n', 'a.txt': 'new\n' }, 'feat(x): change A (2026-12-28-change-a)')
    const s2 = commitOnRef(f.R, 'main', { 'changelog.md': 'log\n- A\n- B\n' }, 'feat(x): change B')
    writeCliSpec(f, { repo: 'main', name: BR, base: f.base, tip: i1, integrated: [], lastMerge: null })
    const r = runCli(f.R, ['master', 'branch', 'sync-main', '--change', 'P', '--repo', 'main', '--json'])
    assert.equal(r.status, 0, r.stderr)
    const j = JSON.parse(r.stdout)
    assert.equal(j.ok, true)
    const b = j.branches[0]
    assert.equal(b.skippedEquivalent.length, 1)
    assert.equal(b.skippedEquivalent[0].commit, i1)
    assert.equal(b.skippedEquivalent[0].reason, 'patch_id_match')
    assert.equal(b.replayReport.length, 1)
    assert.equal(b.replayReport[0].status, 'skipped_equivalent')
    assert.ok(Array.isArray(b.skipped) && b.skipped.length === 0, '旧字段 skipped 仍在且为空')
    assert.ok(Array.isArray(b.replayed) && b.replayed[0].empty === true, '旧字段 replayed（mapping）仍在并含空映射')
    assert.equal(out(f.R, ['rev-parse', BR]), s2, 'ref 推进到 main HEAD')
  } finally { f.cleanup() }
})

test('CLI sync-main 文本与冲突：文本含 skippedEquivalent 计数，真冲突 exit 1 且输出建议行', () => {
  // 文本等价场景
  const f1 = fixture()
  try {
    const i1 = commitOnRef(f1.R, BR, { 'changelog.md': 'log\n- A\n', 'a.txt': 'new\n' }, 'feat(master): C1 integrate (change 2026-12-28-change-a)')
    commitOnRef(f1.R, 'main', { 'changelog.md': 'log\n- A\n', 'a.txt': 'new\n' }, 'feat(x): change A (2026-12-28-change-a)')
    commitOnRef(f1.R, 'main', { 'changelog.md': 'log\n- A\n- B\n' }, 'feat(x): change B')
    writeCliSpec(f1, { repo: 'main', name: BR, base: f1.base, tip: i1, integrated: [], lastMerge: null })
    const r = runCli(f1.R, ['master', 'branch', 'sync-main', '--change', 'P', '--repo', 'main'])
    assert.equal(r.status, 0, r.stderr)
    assert.ok(r.stdout.includes('skippedEquivalent=1'), `stdout 应含 skippedEquivalent=1：${r.stdout}`)
    assert.ok(r.stdout.includes('replayed=1'), '旧文本片段 replayed= 仍在')
  } finally { f1.cleanup() }
  // 真冲突场景（文本 + --json）
  const f2 = fixture()
  try {
    const i1 = commitOnRef(f2.R, BR, { 'f.txt': 'branch-y\n' }, 'feat(master): C1 integrate（deliveryRoundId r1；change 2026-12-28-same-change）')
    commitOnRef(f2.R, 'main', { 'f.txt': 'main-z\n' }, 'feat(x): 2026-12-28-same-change 实现')
    writeCliSpec(f2, { repo: 'main', name: BR, base: f2.base, tip: i1, integrated: [], lastMerge: null })
    const rt = runCli(f2.R, ['master', 'branch', 'sync-main', '--change', 'P', '--repo', 'main'])
    assert.equal(rt.status, 1)
    assert.ok(rt.stderr.includes('[sync_main_conflict]'), rt.stderr)
    assert.ok(rt.stderr.includes('   → '), `stderr 应含建议行：${rt.stderr}`)
    assert.ok(!/force|reset --hard/i.test(rt.stderr), '文本建议不含破坏性操作字样')
    const rj = runCli(f2.R, ['master', 'branch', 'sync-main', '--change', 'P', '--repo', 'main', '--json'])
    assert.equal(rj.status, 1)
    const j = JSON.parse(rj.stdout)
    assert.equal(j.ok, false)
    assert.equal(j.errors[0].code, 'sync_main_conflict')
    assert.equal(j.errors[0].diagnosis, 'same_change_content_differs')
    assert.equal(j.errors[0].matchedChange, '2026-12-28-same-change')
    assert.equal(typeof j.errors[0].suggestion, 'string')
    assert.equal(j.errors[0].skippedEquivalentCount, 0)
  } finally { f2.cleanup() }
})

test('等价重放·同变更归属兜底：同名 change 文件面覆盖且内容贴近（4/5 一致、1 行差异）→ same_change_in_default_branch', () => {
  const f = fixture()
  try {
    const filesC = { 'a.txt': 'c-v2\n', 'b.txt': 'c-v2\n', 'c.txt': 'c-v2\n', 'd.txt': 'c-v2\n', 'e.txt': 'c-v2\n' }
    const i1 = commitOnRef(f.R, BR, filesC, 'feat(master): C1 integrate（deliveryRoundId r1；change 2026-12-28-same-change）')
    // main 同名 squash：4 文件逐字一致、e.txt 1 行差异（模拟后续修订/lint）；m1 先建，m2 改写 a.txt 制造常规冲突
    const m1 = commitOnRef(f.R, 'main', { ...filesC, 'e.txt': 'c-v2!\n' }, 'feat(x): 同变更实现 (2026-12-28-same-change)')
    const m2 = commitOnRef(f.R, 'main', { 'a.txt': 'later-main\n' }, 'feat: later change touches a')
    const r = linearReplayOnto({ repoRoot: f.R, branch: BR, base: f.base, onto: m2 })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.equal(r.replayed.length, 0)
    assert.equal(r.skippedEquivalent.length, 1)
    assert.equal(r.skippedEquivalent[0].commit, i1)
    assert.equal(r.skippedEquivalent[0].reason, 'same_change_in_default_branch')
    assert.equal(r.skippedEquivalent[0].evidence.matchedChange, '2026-12-28-same-change')
    assert.equal(r.skippedEquivalent[0].evidence.matchedCommit, m1)
    assert.equal(r.skippedEquivalent[0].evidence.filesCovered, 5)
    assert.equal(r.skippedEquivalent[0].evidence.identicalFiles, 4)
    assert.deepEqual(r.replayReport, [{ commit: i1, status: 'skipped_equivalent', reason: 'same_change_in_default_branch' }])
    assert.equal(out(f.R, ['rev-parse', BR]), m2)
  } finally { f.cleanup() }
})
