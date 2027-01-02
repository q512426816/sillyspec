/**
 * test/merge-driver-e2e.test.mjs — 真实 git merge 三态 E2E（2026-12-14-sillyspec-c1-c3-knowledge task-05）
 * 1. 两分支各追加不同条目 → git merge 零冲突、并集完整（decision + fr 两 kind 经 sillyspec-knowledge driver）
 * 2. 两分支新引入同全局号不同变更 → git merge exit 1、文件写入闭合条目级标记
 * 3. 非空不可解析文件 → driver 走 git merge-file 兜底（两侧内容都保留，不被当空文件并集）
 * 4. 行类（index / changelog）同键分歧 → git merge exit≠0 + 行级冲突标记在盘；干净并集仍 exit 0（2026-12-28-mm-t5-knowledge-gap task-02 / D-001@v1）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { installMergeDriver } from '../src/merge-driver-install.js'

const roots = []
const mkRepo = (p) => {
  const d = mkdtempSync(join(tmpdir(), p)); roots.push(d)
  execFileSync('git', ['init', '-q'], { cwd: d })
  execFileSync('git', ['config', 'user.email', 't@example.com'], { cwd: d })
  execFileSync('git', ['config', 'user.name', 't'], { cwd: d })
  return d
}
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })
const git = (cwd, args, opts = {}) => execFileSync('git', args, { cwd, encoding: 'utf8', ...opts })
const HEAD = (cwd) => git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()
const write = (repo, rel, text) => { const p = join(repo, rel); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, text); return p }

const DEC_BASE = '# 决策知识 — core\n\n## D-core-001@v1 基底决策\n状态：implemented\n变更：base-chg\n'
const FR_BASE = '# FR 索引 — core\n\n## FR-core-001 基底需求\n变更：base-chg\n状态：active\n'

function setupRepo(prefix) {
  const repo = mkRepo(prefix)
  write(repo, '.sillyspec/knowledge/decisions/core.md', DEC_BASE)
  write(repo, '.sillyspec/knowledge/fr/core.md', FR_BASE)
  installMergeDriver({ repoRoot: repo })
  git(repo, ['add', '.gitattributes', '.sillyspec'])
  git(repo, ['commit', '-q', '-m', 'base'])
  return repo
}

test('E2E 干净并集：两分支各追加 decision 与 fr 条目 → git merge exit 0、并集完整无冲突标记', () => {
  const repo = setupRepo('mde-clean-')
  const mainBranch = HEAD(repo)
  git(repo, ['checkout', '-q', '-b', 'feat-a'])
  write(repo, '.sillyspec/knowledge/decisions/core.md', DEC_BASE + '\n## D-core-002@v1 甲分支决策\n状态：implemented\n变更：chg-a\n')
  write(repo, '.sillyspec/knowledge/fr/core.md', FR_BASE + '\n## FR-core-002 甲分支需求\n变更：chg-a\n状态：active\n')
  git(repo, ['add', '.sillyspec']); git(repo, ['commit', '-q', '-m', 'feat-a'])
  git(repo, ['checkout', '-q', '-b', 'feat-b', mainBranch])
  write(repo, '.sillyspec/knowledge/decisions/core.md', DEC_BASE + '\n## D-core-003@v1 乙分支决策\n状态：implemented\n变更：chg-b\n')
  write(repo, '.sillyspec/knowledge/fr/core.md', FR_BASE + '\n## FR-core-003 乙分支需求\n变更：chg-b\n状态：active\n')
  git(repo, ['add', '.sillyspec']); git(repo, ['commit', '-q', '-m', 'feat-b'])
  git(repo, ['checkout', '-q', 'feat-a'])
  const m = spawnSync('git', ['merge', '--no-edit', 'feat-b'], { cwd: repo, encoding: 'utf8' })
  assert.equal(m.status, 0, `git merge 应零冲突（stdout=${m.stdout} stderr=${m.stderr}）`)
  const dec = readFileSync(join(repo, '.sillyspec/knowledge/decisions/core.md'), 'utf8')
  assert.ok(dec.includes('D-core-002@v1 甲分支决策') && dec.includes('D-core-003@v1 乙分支决策'), 'decision 两侧新增并集完整')
  assert.ok(!dec.includes('<<<<<<<'), '无冲突标记')
  const fr = readFileSync(join(repo, '.sillyspec/knowledge/fr/core.md'), 'utf8')
  assert.ok(fr.includes('FR-core-002 甲分支需求') && fr.includes('FR-core-003 乙分支需求'), 'fr 两侧新增并集完整（kind 由 %P 路径分派）')
})

test('E2E 真矛盾：两分支新引入同全局号不同变更 → git merge exit 1、条目级标记闭合、两段保留', () => {
  const repo = setupRepo('mde-conflict-')
  const mainBranch = HEAD(repo)
  const A = '# 决策知识 — core\n\n## D-core-001@v1 基底决策\n状态：implemented\n变更：base-chg\n\n## D-core-9f9c2a12@v1 甲\n状态：implemented\n变更：chg-a\n'
  const B = '# 决策知识 — core\n\n## D-core-001@v1 基底决策\n状态：implemented\n变更：base-chg\n\n## D-core-9f9c2a12@v1 乙\n状态：implemented\n变更：chg-b\n'
  git(repo, ['checkout', '-q', '-b', 'feat-a'])
  write(repo, '.sillyspec/knowledge/decisions/core.md', A); git(repo, ['commit', '-q', '-am', 'a'])
  git(repo, ['checkout', '-q', '-b', 'feat-b', mainBranch])
  write(repo, '.sillyspec/knowledge/decisions/core.md', B); git(repo, ['commit', '-q', '-am', 'b'])
  git(repo, ['checkout', '-q', 'feat-a'])
  const m = spawnSync('git', ['merge', '--no-edit', 'feat-b'], { cwd: repo, encoding: 'utf8' })
  assert.notEqual(m.status, 0, '真矛盾 → git merge 非零退出')
  const out = readFileSync(join(repo, '.sillyspec/knowledge/decisions/core.md'), 'utf8')
  assert.ok(out.includes('<<<<<<< ours') && out.includes('=======') && out.includes('>>>>>>> theirs'), '条目级标记三元组闭合')
  assert.ok(out.includes('D-core-9f9c2a12@v1 甲') && out.includes('D-core-9f9c2a12@v1 乙'), '撞号两段均保留')
  spawnSync('git', ['merge', '--abort'], { cwd: repo, encoding: 'utf8' })
})

test('E2E 解析失败兜底：非空不可解析文件 → git merge-file 文本合并（两侧内容均保留，不被当空文件并集）', () => {
  const repo = setupRepo('mde-fallback-')
  const mainBranch = HEAD(repo)
  const base = 'not a knowledge file\nshared line\n'
  const A = 'not a knowledge file\nshared line A\n'
  const B = 'not a knowledge file\nshared line B\n'
  write(repo, '.sillyspec/knowledge/decisions/raw.md', base)
  git(repo, ['add', '.sillyspec/knowledge/decisions/raw.md']); git(repo, ['commit', '-q', '-m', 'raw base'])
  git(repo, ['checkout', '-q', '-b', 'feat-a'])
  write(repo, '.sillyspec/knowledge/decisions/raw.md', A); git(repo, ['commit', '-q', '-am', 'a'])
  git(repo, ['checkout', '-q', '-b', 'feat-b', mainBranch])
  write(repo, '.sillyspec/knowledge/decisions/raw.md', B); git(repo, ['commit', '-q', '-am', 'b'])
  git(repo, ['checkout', '-q', 'feat-a'])
  const m = spawnSync('git', ['merge', '--no-edit', 'feat-b'], { cwd: repo, encoding: 'utf8' })
  assert.notEqual(m.status, 0, '同一行双侧修改 → 兜底文本合并报冲突')
  const out = readFileSync(join(repo, '.sillyspec/knowledge/decisions/raw.md'), 'utf8')
  assert.ok(out.includes('shared line A') && out.includes('shared line B'), '两侧内容均保留（不过空并集/不丢修改）')
  assert.ok(out.includes('<<<<<<<'), 'git merge-file 默认冲突标记在场')
  spawnSync('git', ['merge', '--abort'], { cwd: repo, encoding: 'utf8' })
})

// ── 行类（index / changelog）冲突态 E2E（2026-12-28-mm-t5-knowledge-gap task-02 / FR-01 / D-001@v1）──

const INDEX_BASE = '# Knowledge Index\n\n## Decisions\n- core|决策 → [decisions/core.md](decisions/core.md)\n'
const CHANGELOG_BASE = '---\nauthor: t\n---\n# core-engine 变更索引（changelog sidecar）\n\n| 日期 | 变更名 | 摘要 |\n|---|---|---|\n| 2026-12-01 | 2026-12-01-aaa | 甲 |\n'

test('E2E 行类 index：路由行同 key 三侧分歧 → git merge exit≠0、三行闭合标记在盘、双方原文保留', () => {
  const repo = setupRepo('mde-index-')
  write(repo, '.sillyspec/knowledge/INDEX.md', INDEX_BASE)
  git(repo, ['add', '.sillyspec/knowledge/INDEX.md']); git(repo, ['commit', '-q', '-m', 'index base'])
  const mainBranch = HEAD(repo)
  const A = INDEX_BASE.replace('core.md)', 'core.md#anchor-a)')
  const B = INDEX_BASE.replace('core.md)', 'core.md#anchor-b)')
  git(repo, ['checkout', '-q', '-b', 'feat-a'])
  write(repo, '.sillyspec/knowledge/INDEX.md', A); git(repo, ['commit', '-q', '-am', 'a'])
  git(repo, ['checkout', '-q', '-b', 'feat-b', mainBranch])
  write(repo, '.sillyspec/knowledge/INDEX.md', B); git(repo, ['commit', '-q', '-am', 'b'])
  git(repo, ['checkout', '-q', 'feat-a'])
  const m = spawnSync('git', ['merge', '--no-edit', 'feat-b'], { cwd: repo, encoding: 'utf8' })
  assert.notEqual(m.status, 0, '行类三侧分歧 → git merge 非零退出')
  const out = readFileSync(join(repo, '.sillyspec/knowledge/INDEX.md'), 'utf8')
  const L = out.split(/\r?\n/)
  const lo = L.indexOf('<<<<<<< ours'), eq = L.indexOf('======='), gt = L.indexOf('>>>>>>> theirs')
  assert.ok(lo >= 0 && eq > lo && gt > eq, '行级冲突三行标记闭合')
  assert.ok(L.slice(lo + 1, eq).some((l) => l.includes('core.md#anchor-a')), 'ours 原文保留')
  assert.ok(L.slice(eq + 1, gt).some((l) => l.includes('core.md#anchor-b')), 'theirs 原文保留')
  spawnSync('git', ['merge', '--abort'], { cwd: repo, encoding: 'utf8' })
})

test('E2E 行类 changelog：同变更名异摘要 → git merge exit≠0、冲突块在盘且保持（日期，变更名）排序位置', () => {
  const repo = setupRepo('mde-changelog-')
  const rel = '.sillyspec/docs/sillyspec/modules/core-engine.changelog.md'
  write(repo, rel, CHANGELOG_BASE)
  git(repo, ['add', rel]); git(repo, ['commit', '-q', '-m', 'changelog base'])
  const mainBranch = HEAD(repo)
  const A = CHANGELOG_BASE + '| 2026-12-10 | 2026-12-10-bbb | 乙 |\n| 2026-12-18 | 2026-12-18-ccc | 丙 |\n'
  const B = CHANGELOG_BASE + '| 2026-12-18 | 2026-12-18-ccc | 丁 |\n'
  git(repo, ['checkout', '-q', '-b', 'feat-a'])
  write(repo, rel, A); git(repo, ['commit', '-q', '-am', 'a'])
  git(repo, ['checkout', '-q', '-b', 'feat-b', mainBranch])
  write(repo, rel, B); git(repo, ['commit', '-q', '-am', 'b'])
  git(repo, ['checkout', '-q', 'feat-a'])
  const m = spawnSync('git', ['merge', '--no-edit', 'feat-b'], { cwd: repo, encoding: 'utf8' })
  assert.notEqual(m.status, 0, '同变更名异摘要 → git merge 非零退出')
  const out = readFileSync(join(repo, rel), 'utf8')
  const L = out.split(/\r?\n/)
  const lo = L.indexOf('<<<<<<< ours'), eq = L.indexOf('======='), gt = L.indexOf('>>>>>>> theirs')
  assert.ok(lo >= 0 && eq === lo + 2 && gt === eq + 2, '冲突块三行闭合且块内相邻')
  assert.ok(L[lo + 1].includes('2026-12-18-ccc') && L[lo + 1].includes('丙'), 'ours 摘要保留在块上侧')
  assert.ok(L[lo + 3].includes('2026-12-18-ccc') && L[lo + 3].includes('丁'), 'theirs 摘要保留在块下侧')
  assert.ok(L.findIndex((l) => l.includes('2026-12-10-bbb')) < lo, '冲突块按（日期，变更名）排在 2026-12-10-bbb 之后')
  assert.ok(L.findIndex((l) => l.includes('2026-12-01-aaa')) < lo, '更早变更仍在前')
  spawnSync('git', ['merge', '--abort'], { cwd: repo, encoding: 'utf8' })
})

test('E2E 行类干净并集：index / changelog 两侧不同键新增 → git merge exit 0、并集完整无标记', () => {
  const repo = setupRepo('mde-line-clean-')
  const relCl = '.sillyspec/docs/sillyspec/modules/core-engine.changelog.md'
  write(repo, '.sillyspec/knowledge/INDEX.md', INDEX_BASE)
  write(repo, relCl, CHANGELOG_BASE)
  git(repo, ['add', '.sillyspec/knowledge/INDEX.md', relCl]); git(repo, ['commit', '-q', '-m', 'line base'])
  const mainBranch = HEAD(repo)
  git(repo, ['checkout', '-q', '-b', 'feat-a'])
  write(repo, '.sillyspec/knowledge/INDEX.md', INDEX_BASE + '- kw-a|甲 → [decisions/a.md](decisions/a.md)\n')
  write(repo, relCl, CHANGELOG_BASE + '| 2026-12-18 | 2026-12-18-aaa | 甲 |\n')
  git(repo, ['commit', '-q', '-am', 'a'])
  git(repo, ['checkout', '-q', '-b', 'feat-b', mainBranch])
  write(repo, '.sillyspec/knowledge/INDEX.md', INDEX_BASE + '- kw-b|乙 → [decisions/b.md](decisions/b.md)\n')
  write(repo, relCl, CHANGELOG_BASE + '| 2026-12-10 | 2026-12-10-bbb | 乙 |\n')
  git(repo, ['commit', '-q', '-am', 'b'])
  git(repo, ['checkout', '-q', 'feat-a'])
  const m = spawnSync('git', ['merge', '--no-edit', 'feat-b'], { cwd: repo, encoding: 'utf8' })
  assert.equal(m.status, 0, `干净并集应 exit 0（stdout=${m.stdout} stderr=${m.stderr}）`)
  const idx = readFileSync(join(repo, '.sillyspec/knowledge/INDEX.md'), 'utf8')
  assert.ok(idx.includes('decisions/a.md') && idx.includes('decisions/b.md'), 'index 两侧新增并集完整')
  assert.ok(!idx.includes('<<<<<<<'), '无冲突标记')
  const cl = readFileSync(join(repo, relCl), 'utf8')
  assert.ok(cl.includes('2026-12-18-aaa') && cl.includes('2026-12-10-bbb'), 'changelog 两侧新增并集完整')
  assert.ok(cl.indexOf('2026-12-10-bbb') < cl.indexOf('2026-12-18-aaa'), 'changelog 输出按日期排序')
})
