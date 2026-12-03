/**
 * 2026-11-27-changes-dir-platform-default FR-02 / task-02+task-03：
 *   ① renderDocTrackingEpilogue 两段式文案（platform/never：changes/ 面单行说明+回退指引，
 *      knowledge/docs 面有暂存则保留落库指引、无暂存不出段；repo 值不走本函数——现行为）
 *   ② archiveNarrowedGitAdd docTracking 短路：platform/never 下 changes/archive 面不触 git add
 *      （无 ignored-fatal 告警面），knowledge/docs 面照常入暂存；repo（未传=兼容）现行为
 *   ③ readDocTrackingFromRepo：local.yaml 缺省/显式/非法值留痕
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const { renderDocTrackingEpilogue, archiveNarrowedGitAdd } = await import('../src/run/complete-handlers.js')
const { readDocTrackingFromRepo } = await import('../src/config-schema.js')

const tmpRoots = []
function fx() { const d = mkdtempSync(join(tmpdir(), 'doctrk-')); tmpRoots.push(d); return d }
function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}
function initRepo(cwd) {
  git(cwd, ['init'])
  git(cwd, ['config', 'user.email', 't@t'])
  git(cwd, ['config', 'user.name', 't'])
  writeFileSync(join(cwd, '.gitignore'), 'node_modules/\n')
  git(cwd, ['add', '.gitignore'])
  git(cwd, ['commit', '-m', 'init'])
}

test('FR-02① platform/never：changes 面单行说明+回退指引，knowledge 面有暂存出指引段', () => {
  for (const v of ['platform', 'never']) {
    const out = renderDocTrackingEpilogue({
      docTracking: v,
      changeName: '2026-11-27-x',
      stagedKnowledgeCells: ['.sillyspec/knowledge/fr/cli.md', '.sillyspec/docs/modules/foo.md'],
    })
    assert.match(out, new RegExp(`📁 变更文档不入库（changes\\.doc_tracking=${v}）`), v)
    assert.match(out, /spec 以平台同步为准/, v)
    assert.match(out, /需入库请设 changes\.doc_tracking: repo/, v)
    assert.match(out, /git commit -m "chore\(archive\): 2026-11-27-x 归档蒸馏留档"/, v)
    assert.match(out, /-- \.sillyspec\/knowledge\/fr\/cli\.md \.sillyspec\/docs\/modules\/foo\.md/, v)
    assert.doesNotMatch(out, /🚨/, `changes 面不打 🚨（${v}）`)
  }
})

test('FR-02① knowledge 面无暂存不出指引段', () => {
  const out = renderDocTrackingEpilogue({ docTracking: 'platform', changeName: 'x', stagedKnowledgeCells: [] })
  assert.match(out, /📁 变更文档不入库/)
  assert.doesNotMatch(out, /git commit/)
  assert.doesNotMatch(out, /归档蒸馏留档/)
})

// ── 2026-12-03-closeout-guidance-polish FR-01：蒸馏面指引失效检测（对齐 repo 路径 renderArchiveCommitHint
//    的「若执行报 pathspec 不匹配」提示——打印→执行间暂存面被并行会话落库/卷走后照抄报错无释义）
test('FR-01 蒸馏面指引：commit 命令后追加「执行前核对」与「失败释义+闭环核对」两行', () => {
  const cells = ['.sillyspec/knowledge/fr/a.md', '.sillyspec/docs/b.md']
  const out = renderDocTrackingEpilogue({ docTracking: 'platform', changeName: '2026-12-03-x', stagedKnowledgeCells: cells })
  const lines = out.split('\n')
  const cmdIdx = lines.findIndex((l) => l.includes('git commit -m "chore(archive): 2026-12-03-x 归档蒸馏留档"'))
  assert.ok(cmdIdx >= 0, 'commit 命令在场')
  assert.ok(lines[cmdIdx + 1]?.includes(`git diff --cached --name-only -- ${cells.join(' ')}`), `commit 后一行=执行前核对命令（实得 ${lines[cmdIdx + 1]}）`)
  const explain = lines[cmdIdx + 2] || ''
  assert.ok(explain.includes('pathspec did not match') && explain.includes('nothing to commit'), `失败释义含两种报错形态（实得 ${explain}）`)
  assert.ok(explain.includes(`git log --oneline -1 -- ${cells.join(' ')}`), '失败释义含闭环核对命令（逐文件核 HEAD）')
  assert.doesNotMatch(out, /🚨/, '失效检测不加 🚨（非阻断提示）')
})

test('FR-01 无蒸馏面：输出与现状逐字一致（仅 📁 一行，零失效检测行）', () => {
  const out = renderDocTrackingEpilogue({ docTracking: 'never', changeName: 'x', stagedKnowledgeCells: [] })
  assert.equal(out.split('\n').length, 1, `仅 📁 一行（实得 ${out.split('\n').length} 行）`)
  assert.doesNotMatch(out, /git diff --cached|git log|pathspec did not match|执行前核对/)
})

test('archiveNarrowedGitAdd 无 module-impact 声明面时不 add docs 面（防夹带并行 docs）', () => {
  const cwd = fx(); initRepo(cwd)
  const destDir = join(cwd, '.sillyspec', 'changes', 'archive', '2026-11-30-z')
  mkdirSync(destDir, { recursive: true })
  writeFileSync(join(destDir, 'design.md'), '# spec')
  // 模拟并行会话/旧残留：另一项目的 scan 文档未提交
  const otherDocs = join(cwd, '.sillyspec', 'docs', 'otherproj', 'scan')
  mkdirSync(otherDocs, { recursive: true })
  writeFileSync(join(otherDocs, 'ARCHITECTURE.md'), '# other')

  const r = archiveNarrowedGitAdd({ cwd, specBase: join(cwd, '.sillyspec'), destDir, destName: '2026-11-30-z', extraDocs: [], docTracking: 'platform' })
  assert.equal(r.docsAdded, null, 'docsAdded 为 null（未精确 add）')
  assert.equal(r.fallbackDocs, false, '不再走回退语义')
  const staged = git(cwd, ['diff', '--cached', '--name-only']).split('\n').map(s => s.trim()).filter(Boolean)
  assert.ok(!staged.some(p => p.replace(/\\/g, '/').startsWith('.sillyspec/docs/')), `无声明面时 docs 面零暂存，实际 ${JSON.stringify(staged)}`)
})

test('module-impact 存在但无更新结果表 → warning 且不 add', () => {
  const cwd = fx(); initRepo(cwd)
  const destDir = join(cwd, '.sillyspec', 'changes', 'archive', '2026-11-30-w')
  mkdirSync(destDir, { recursive: true })
  // 骨架/未填表形态（无「## 更新结果」段）
  writeFileSync(join(destDir, 'module-impact.md'), '# 模块影响\n\n（骨架，未填表）\n')
  const otherDocs = join(cwd, '.sillyspec', 'docs', 'p', 'scan')
  mkdirSync(otherDocs, { recursive: true })
  writeFileSync(join(otherDocs, 'A.md'), 'x')

  const warns = []
  const origWarn = console.warn
  console.warn = (...a) => warns.push(a.join(' '))
  try {
    const r = archiveNarrowedGitAdd({ cwd, specBase: join(cwd, '.sillyspec'), destDir, destName: '2026-11-30-w', extraDocs: [], docTracking: 'platform' })
    assert.equal(r.docsAdded, null)
    assert.ok(warns.some(w => w.includes('module-impact.md 存在但无')), `应告警「module-impact.md 存在但无」，实际 ${JSON.stringify(warns)}`)
  } finally { console.warn = origWarn }
  const staged = git(cwd, ['diff', '--cached', '--name-only']).split('\n').map(s => s.trim()).filter(Boolean)
  assert.ok(!staged.some(p => p.replace(/\\/g, '/').startsWith('.sillyspec/docs/')), `docs 零暂存，实际 ${JSON.stringify(staged)}`)
})

test('FR-02② archiveNarrowedGitAdd platform 短路：changes 面不入暂存、knowledge 面照常', () => {
  const cwd = fx(); initRepo(cwd)
  const destDir = join(cwd, '.sillyspec', 'changes', 'archive', '2026-11-27-x')
  mkdirSync(destDir, { recursive: true })
  writeFileSync(join(destDir, 'design.md'), '# spec')
  mkdirSync(join(cwd, '.sillyspec', 'knowledge', 'fr'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'knowledge', 'fr', 'x.md'), 'x')

  const r = archiveNarrowedGitAdd({ cwd, specBase: join(cwd, '.sillyspec'), destDir, destName: '2026-11-27-x', extraDocs: [], docTracking: 'platform' })
  assert.ok(r, '返回结果存在')
  const staged = git(cwd, ['diff', '--cached', '--name-only']).split('\n').map(s => s.trim()).filter(Boolean)
  assert.ok(!staged.some(p => p.replace(/\\/g, '/').startsWith('.sillyspec/changes/')), 'changes 面零暂存（platform 短路）')
  assert.ok(staged.some(p => p.replace(/\\/g, '/').startsWith('.sillyspec/knowledge/')), 'knowledge 面照常入暂存')
})

test('FR-02② archiveNarrowedGitAdd repo（显式）保持现行为：changes 面入暂存', () => {
  const cwd = fx(); initRepo(cwd)
  const destDir = join(cwd, '.sillyspec', 'changes', 'archive', '2026-11-27-y')
  mkdirSync(destDir, { recursive: true })
  writeFileSync(join(destDir, 'design.md'), '# spec')
  mkdirSync(join(cwd, '.sillyspec', 'knowledge', 'fr'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'knowledge', 'fr', 'y.md'), 'y')

  archiveNarrowedGitAdd({ cwd, specBase: join(cwd, '.sillyspec'), destDir, destName: '2026-11-27-y', extraDocs: [], docTracking: 'repo' })
  const staged = git(cwd, ['diff', '--cached', '--name-only']).split('\n').map(s => s.trim()).filter(Boolean)
  assert.ok(staged.some(p => p.replace(/\\/g, '/').startsWith('.sillyspec/changes/archive/2026-11-27-y/')), 'changes 面入暂存（repo 现行为）')
  assert.ok(staged.some(p => p.replace(/\\/g, '/').startsWith('.sillyspec/knowledge/')), 'knowledge 面入暂存')
})

test('FR-02② archiveNarrowedGitAdd 未传 docTracking=兼容现行为（旧调用方零回归）', () => {
  const cwd = fx(); initRepo(cwd)
  const destDir = join(cwd, '.sillyspec', 'changes', 'archive', '2026-11-27-z')
  mkdirSync(destDir, { recursive: true })
  writeFileSync(join(destDir, 'design.md'), '# spec')
  mkdirSync(join(cwd, '.sillyspec', 'knowledge', 'fr'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'knowledge', 'fr', 'z.md'), 'z')

  archiveNarrowedGitAdd({ cwd, specBase: join(cwd, '.sillyspec'), destDir, destName: '2026-11-27-z', extraDocs: [] })
  const staged = git(cwd, ['diff', '--cached', '--name-only']).split('\n').map(s => s.trim()).filter(Boolean)
  assert.ok(staged.some(p => p.replace(/\\/g, '/').startsWith('.sillyspec/changes/archive/')), '未传=repo 兼容')
})

test('FR-02③ readDocTrackingFromRepo：显式/缺省/非法值', () => {
  const cwd = fx(); initRepo(cwd)
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  assert.equal(readDocTrackingFromRepo(cwd).value, 'platform', '无 local.yaml 缺省')

  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'changes:\n  doc_tracking: never\n')
  const r = readDocTrackingFromRepo(cwd)
  assert.equal(r.value, 'never'); assert.equal(r.explicit, true); assert.equal(r.invalid, false)

  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'changes:\n  doc_tracking: bogus\n')
  const bad = readDocTrackingFromRepo(cwd)
  assert.equal(bad.value, 'platform'); assert.equal(bad.invalid, true)
})

test('后置清理', () => { for (const d of tmpRoots) rmSync(d, { recursive: true, force: true }) })
