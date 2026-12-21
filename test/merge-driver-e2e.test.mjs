/**
 * test/merge-driver-e2e.test.mjs — 真实 git merge 三态 E2E（2026-12-14-sillyspec-c1-c3-knowledge task-05）
 * 1. 两分支各追加不同条目 → git merge 零冲突、并集完整（decision + fr 两 kind 经 sillyspec-knowledge driver）
 * 2. 两分支新引入同全局号不同变更 → git merge exit 1、文件写入闭合条目级标记
 * 3. 非空不可解析文件 → driver 走 git merge-file 兜底（两侧内容都保留，不被当空文件并集）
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
