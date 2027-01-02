/**
 * test/knowledge-gap-driver-ci.test.mjs — 真实 Git 驱动命中与无驱动校验兜底测试
 * （2026-12-28-mm-t5-knowledge-gap task-05 / FR-03 / D-001@v1 / D-002@v1 / D-004@v1）
 *
 * 两类场景分别留痕：
 * 1. 驱动命中：临时 git 仓 installMergeDriver → git check-attr merge 四类路径命中 sillyspec-* →
 *    真实 git merge 调起 driver（干净并集 exit 0 落盘并集；冲突 exit 1 且行/条目级标记在盘）。
 * 2. 无驱动兜底：临时仓不配 merge.*.driver → git 默认文本合并 → 合并产物同时含两侧冲突条目 →
 *    knowledge validate 非零退出（duplicate_global_id）、doctor 驱动检查报未注册。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import { installMergeDriver } from '../src/merge-driver-install.js'
import { detectMergeDriverRegistered } from '../src/doctor-diagnostics.js'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = join(here, '..')
const CLI = join(ROOT, 'bin', 'sillyspec.js')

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
const write = (repo, rel, text) => { const p = join(repo, rel); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, text); return p }

const DEC_BASE = '# 决策知识 — core\n\n## D-core-001@v1 基底决策\n状态：implemented\n变更：base-chg\n'
const FR_BASE = '# FR 索引 — core\n\n## FR-core-001 基底需求\n变更：base-chg\n状态：active\n'
const INDEX_BASE = '# Knowledge Index\n\n## Decisions\n- core|决策 → [decisions/core.md](decisions/core.md)\n'
const CHLOG_BASE = '# core-engine.changelog\n\n| 日期 | 变更 | 摘要 |\n|---|---|---|\n| 2026-12-01 | 2026-12-01-aaa | 甲 |\n'

function writeSpecFiles(repo) {
  write(repo, '.sillyspec/knowledge/decisions/core.md', DEC_BASE)
  write(repo, '.sillyspec/knowledge/fr/core.md', FR_BASE)
  write(repo, '.sillyspec/knowledge/INDEX.md', INDEX_BASE)
  write(repo, '.sillyspec/docs/sillyspec/modules/core-engine.changelog.md', CHLOG_BASE)
}

test('驱动命中：check-attr 四类路径命中 sillyspec-*（installMergeDriver 真实注册）', () => {
  const repo = mkRepo('kgdrv-attr-')
  writeSpecFiles(repo)
  installMergeDriver({ repoRoot: repo })
  git(repo, ['add', '.gitattributes', '.sillyspec'])
  git(repo, ['commit', '-q', '-m', 'base'])
  const attr = (p) => git(repo, ['check-attr', 'merge', p]).trim()
  assert.ok(attr('.sillyspec/knowledge/decisions/core.md').endsWith('merge: sillyspec-knowledge'), 'decisions 路径命中 knowledge driver')
  assert.ok(attr('.sillyspec/knowledge/fr/core.md').endsWith('merge: sillyspec-knowledge'), 'fr 路径命中 knowledge driver')
  assert.ok(attr('.sillyspec/knowledge/INDEX.md').endsWith('merge: sillyspec-index'), 'INDEX 路径命中 index driver')
  assert.ok(attr('.sillyspec/docs/sillyspec/modules/core-engine.changelog.md').endsWith('merge: sillyspec-changelog'), 'changelog 路径命中 changelog driver')
})

test('真实 git merge 调起 driver：并集 exit 0 无损；冲突 exit 1 且标记在盘', () => {
  const repo = mkRepo('kgdrv-merge-')
  writeSpecFiles(repo)
  installMergeDriver({ repoRoot: repo })
  git(repo, ['add', '.gitattributes', '.sillyspec'])
  git(repo, ['commit', '-q', '-m', 'base'])
  const mainBranch = git(repo, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()
  // 并集：两分支各追加不同条目 → driver 产出并集、exit 0
  git(repo, ['checkout', '-q', '-b', 'feat-a'])
  write(repo, '.sillyspec/knowledge/decisions/core.md', DEC_BASE + '\n## D-core-002@v1 甲分支决策\n状态：implemented\n变更：chg-a\n')
  write(repo, '.sillyspec/knowledge/fr/core.md', FR_BASE + '\n## FR-core-002 甲分支需求\n变更：chg-a\n状态：active\n')
  git(repo, ['commit', '-q', '-am', 'a'])
  git(repo, ['checkout', '-q', '-b', 'feat-b', mainBranch])
  write(repo, '.sillyspec/knowledge/decisions/core.md', DEC_BASE + '\n## D-core-003@v1 乙分支决策\n状态：implemented\n变更：chg-b\n')
  write(repo, '.sillyspec/knowledge/fr/core.md', FR_BASE + '\n## FR-core-003 乙分支需求\n变更：chg-b\n状态：active\n')
  git(repo, ['commit', '-q', '-am', 'b'])
  git(repo, ['checkout', '-q', 'feat-a'])
  const clean = spawnSync('git', ['merge', '--no-edit', 'feat-b'], { cwd: repo, encoding: 'utf8' })
  assert.equal(clean.status, 0, `并集应 exit 0（stdout=${clean.stdout} stderr=${clean.stderr}）`)
  const dec = readFileSync(join(repo, '.sillyspec/knowledge/decisions/core.md'), 'utf8')
  assert.ok(dec.includes('D-core-002@v1 甲分支决策') && dec.includes('D-core-003@v1 乙分支决策'), 'driver 产出 decision 并集')
  assert.ok(dec.includes('D-core-001@v1 基底决策'), '基底条目保留')
  const fr = readFileSync(join(repo, '.sillyspec/knowledge/fr/core.md'), 'utf8')
  assert.ok(fr.includes('FR-core-002 甲分支需求') && fr.includes('FR-core-003 乙分支需求'), 'driver 产出 fr 并集')
  // 冲突：两分支同全局号不同变更 → driver exit 1 且条目级标记在盘
  git(repo, ['checkout', '-q', '-b', 'c-a', mainBranch])
  write(repo, '.sillyspec/knowledge/decisions/core.md', DEC_BASE + '\n## D-core-9f9c2a12@v1 甲\n状态：implemented\n变更：chg-a\n')
  git(repo, ['commit', '-q', '-am', 'c-a'])
  git(repo, ['checkout', '-q', '-b', 'c-b', mainBranch])
  write(repo, '.sillyspec/knowledge/decisions/core.md', DEC_BASE + '\n## D-core-9f9c2a12@v1 乙\n状态：implemented\n变更：chg-b\n')
  git(repo, ['commit', '-q', '-am', 'c-b'])
  git(repo, ['checkout', '-q', 'c-a'])
  const conflict = spawnSync('git', ['merge', '--no-edit', 'c-b'], { cwd: repo, encoding: 'utf8' })
  assert.notEqual(conflict.status, 0, '同全局号不同变更 → git merge 非零退出')
  const out = readFileSync(join(repo, '.sillyspec/knowledge/decisions/core.md'), 'utf8')
  assert.ok(out.includes('<<<<<<< ours') && out.includes('=======') && out.includes('>>>>>>> theirs'), 'driver 冲突标记三元组在盘')
  assert.ok(out.includes('D-core-9f9c2a12@v1 甲') && out.includes('D-core-9f9c2a12@v1 乙'), '冲突两侧原文均保留')
  spawnSync('git', ['merge', '--abort'], { cwd: repo, encoding: 'utf8' })
})

test('无驱动兜底：不配 merge.*.driver → 默认文本合并留下的双条目被 knowledge validate 拦截、doctor 报未注册', () => {
  const repo = mkRepo('kgdrv-nodrv-')
  writeSpecFiles(repo)
  git(repo, ['add', '.sillyspec'])
  git(repo, ['commit', '-q', '-m', 'base'])
  const mainBranch = git(repo, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()
  // 两分支各追加同全局号（哈希尾）不同变更条目——无 driver 时 git 默认文本合并
  git(repo, ['checkout', '-q', '-b', 'feat-a'])
  write(repo, '.sillyspec/knowledge/decisions/core.md', DEC_BASE + '\n## D-core-9f9c2a12@v1 甲\n状态：implemented\n变更：chg-a\n')
  git(repo, ['commit', '-q', '-am', 'a'])
  git(repo, ['checkout', '-q', '-b', 'feat-b', mainBranch])
  write(repo, '.sillyspec/knowledge/decisions/core.md', DEC_BASE + '\n## D-core-9f9c2a12@v1 乙\n状态：implemented\n变更：chg-b\n')
  git(repo, ['commit', '-q', '-am', 'b'])
  git(repo, ['checkout', '-q', 'feat-a'])
  const merge = spawnSync('git', ['merge', '--no-edit', 'feat-b'], { cwd: repo, encoding: 'utf8' })
  const merged = readFileSync(join(repo, '.sillyspec/knowledge/decisions/core.md'), 'utf8')
  assert.ok(merged.includes('D-core-9f9c2a12@v1 甲') && merged.includes('D-core-9f9c2a12@v1 乙'), '默认文本合并产物同时含两侧同号条目')
  assert.equal(merged.includes('<<<<<<< ours'), false, '无 driver：非 sillyspec 驱动的冲突标记（默认文本合并产物）')
  // 兜底①：knowledge validate 独立全仓校验报 duplicate_global_id 并非零退出
  const v = spawnSync(process.execPath, [CLI, 'knowledge', 'validate', '--spec-dir', join(repo, '.sillyspec')], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, SILLYSPEC_WATCHER: '0' },
  })
  assert.notEqual(v.status, 0, `无驱动合并后的知识库 validate 应非零退出（stdout=${v.stdout}）`)
  const vJson = JSON.parse(v.stdout.slice(v.stdout.indexOf('{')))
  assert.equal(vJson.ok, false)
  assert.ok(vJson.errors.some((e) => e.code === 'duplicate_global_id'), 'validate 报 duplicate_global_id 兜底拦下静默合并')
  // 兜底②：doctor merge driver 检查报未注册（attributes_missing + config_missing + setup 指引）
  const doc = detectMergeDriverRegistered(repo)
  assert.equal(doc.name, 'merge_driver_registered')
  assert.equal(doc.pass, false, '无驱动仓 doctor 报未注册')
  assert.ok(doc.findings.some((f) => f.includes('config_missing') && f.includes('sillyspec setup')), 'config_missing + setup 指引')
  assert.ok(doc.findings.some((f) => f.includes('attributes_missing')), 'attributes_missing')
  // 清理合并态（保留文件供后续诊断不受影响）
  spawnSync('git', ['merge', '--abort'], { cwd: repo, encoding: 'utf8' })
  void merge
})
