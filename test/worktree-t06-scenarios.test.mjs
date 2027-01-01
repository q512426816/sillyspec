/**
 * T06 场景矩阵测试（2026-12-28-mm-t3-worktree-evidence task-06 / FR-04 / T06 验收）
 *
 * 临时仓隔离（mkdtempSync(tmpdir())，每场景独立）——MUST NOT 在真实工作区做删除实验。
 * 场景覆盖（六类 + 清理保护）：
 *   1. 原地降级 in-place-fallback：主仓保留、只清 meta、脏改动保留
 *   2. 外部原生工作树 native-worktree：无 force 保留；force 也只清注册、不删用户分支
 *   3. 无分支 meta：hasUnappliedChanges 不崩且保守判定；cleanup 默认分支名回落
 *   4. 链接与 junction：cleanup 先解链再删 worktree，主仓 node_modules 内容不丢
 *   5. 基线变更：setEvidenceBase/setBase 前后 apply 文件集合、清理结论、原始基线一致
 *   6. 仅备份文件：meta.json 与 meta.json.bak-* 不判有交付 → cleanup 直接可清
 *   7. 清理保护：证据不足（stale-unknown-active）doctor --fix 保留现场
 *   8. 主仓保护不被 --force 绕过（worktreePath 解析到主仓根 → 按 in-place 处理，不删主仓）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, lstatSync, symlinkSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { WorktreeManager } from '../src/worktree.js'
import { applyWorktree } from '../src/worktree-apply.js'

const roots = []
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

function git(dir, args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  return { code: r.status, out: ((r.stdout || '') + (r.stderr || '')).trim() }
}
function gitOk(dir, args) {
  const r = git(dir, args)
  if (r.code !== 0) throw new Error(`git ${args.join(' ')} 失败: ${r.out}`)
  return r.out
}

function makeRepo(prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix))
  roots.push(d)
  gitOk(d, ['init', '-q', '-b', 'main'])
  gitOk(d, ['config', 'user.email', 't@t.co'])
  gitOk(d, ['config', 'user.name', 't'])
  gitOk(d, ['config', 'commit.gpgsign', 'false'])
  writeFileSync(join(d, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(d, 'a.txt'), 'a\n')
  gitOk(d, ['add', '.'])
  gitOk(d, ['commit', '-q', '-m', 'init'])
  return d
}

function withChdir(d, fn) {
  const orig = process.cwd()
  process.chdir(d)
  try { return fn() } finally { process.chdir(orig) }
}

function addWorktree(d, cn, branch = `sillyspec/${cn}`) {
  const wt = join(d, '.sillyspec', '.runtime', 'worktrees', cn)
  mkdirSync(dirname(wt), { recursive: true })
  gitOk(d, ['worktree', 'add', '-q', wt, '-b', branch])
  return wt
}

function baseMeta(cn, wt, base, extra = {}) {
  return {
    changeName: cn, branch: `sillyspec/${cn}`, baseBranch: 'main',
    baseHash: base, actualBaseHash: base, baselineCommit: null,
    worktreePath: wt, mode: 'worktree', baselineFiles: [],
    createdAt: new Date().toISOString(),
    ...extra,
  }
}
function writeMetaAt(dir, meta) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n')
}
function writeMetaInWt(wt, meta) {
  writeFileSync(join(wt, 'meta.json'), JSON.stringify(meta, null, 2) + '\n')
}
/** 捕获 cleanup 的 console.error（blocked 拒绝文案）不污染测试输出 */
function captureError(fn) {
  const out = []
  const oe = console.error
  console.error = (...a) => out.push(a.join(' '))
  try { return { result: fn(), logs: out } } finally { console.error = oe }
}
function branchExists(d, branch) {
  return git(d, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).code === 0
}

test('T06-1 原地降级 in-place-fallback：主仓保留、只清 meta、脏改动保留', () => {
  const d = makeRepo('t06-inplace-')
  const cn = 't06-inplace'
  const base = gitOk(d, ['rev-parse', 'HEAD'])
  const metaDir = join(d, '.sillyspec', '.runtime', 'worktrees', cn)
  writeMetaAt(metaDir, baseMeta(cn, d, base, { mode: 'in-place-fallback' }))
  writeFileSync(join(d, 'dirty-inplace.txt'), 'dirty\n')

  withChdir(d, () => {
    const wm = new WorktreeManager({ cwd: d })
    assert.equal(wm.hasUnappliedChanges(cn).hasChanges, false, 'in-place 模式不算未应用')
    const r = wm.cleanup(cn)
    assert.equal(r.result, 'cleaned', `in-place 无 force 放行清理（${r.result}）`)
    assert.equal(existsSync(d), true, '主仓目录保留')
    assert.equal(existsSync(join(d, 'a.txt')), true, '主仓已跟踪文件保留')
    assert.equal(existsSync(join(d, 'dirty-inplace.txt')), true, '主工作区脏改动保留')
    assert.equal(existsSync(metaDir), false, 'meta 目录已清（只清 meta）')
  })
})

test('T06-2 外部原生工作树 native-worktree：无 force 保留；force 也只清注册、不删用户分支', () => {
  const d = makeRepo('t06-native-')
  const cn = 't06-native'
  const base = gitOk(d, ['rev-parse', 'HEAD'])
  const ext = mkdtempSync(join(tmpdir(), 't06-native-ext-'))
  roots.push(ext)
  gitOk(d, ['worktree', 'add', '-q', ext, '-b', 'user-feature'])
  // meta 目录独立于外部工作树（native 外部环境）
  const metaDir = join(d, '.sillyspec', '.runtime', 'worktrees', cn)
  writeMetaAt(metaDir, baseMeta(cn, ext, base, { mode: 'native-worktree', branch: 'user-feature' }))

  withChdir(d, () => {
    const wm = new WorktreeManager({ cwd: d })
    assert.equal(wm.hasUnappliedChanges(cn).hasChanges, false, 'native-worktree 不纳入未应用判定')
    const r1 = wm.cleanup(cn)
    assert.equal(r1.result, 'kept', 'native-worktree 无 force → 保留')
    assert.equal(existsSync(ext), true, '外部工作树保留')
    assert.equal(existsSync(metaDir), true, 'meta 仍保留')
    const r2 = wm.cleanup(cn, { force: true })
    assert.ok(['cleaned', 'force-cleaned'].includes(r2.result), `force 清理完成（${r2.result}）`)
    assert.ok((r2.details || []).some((x) => String(x).includes('branch kept: native-worktree')), '用户分支保留（不删 branch）')
    assert.equal(branchExists(d, 'user-feature'), true, '用户检出分支未被删')
    assert.equal(existsSync(metaDir), false, 'sillyspec 侧 meta 已清')
  })
})

test('T06-3 无分支 meta：hasUnappliedChanges 不崩且保守判定；cleanup 默认分支名回落', () => {
  const d = makeRepo('t06-nobranch-')
  const cn = 't06-nobranch'
  const base = gitOk(d, ['rev-parse', 'HEAD'])
  const wt = addWorktree(d, cn)
  const meta = baseMeta(cn, wt, base)
  delete meta.branch
  writeMetaInWt(wt, meta)

  withChdir(d, () => {
    const wm = new WorktreeManager({ cwd: d })
    assert.equal(wm.hasUnappliedChanges(cn).hasChanges, false, '无改动 → 无交付（不因缺 branch 崩）')
    writeFileSync(join(wt, 'new.txt'), 'x\n')
    const h = wm.hasUnappliedChanges(cn)
    assert.equal(h.hasChanges, true, '有改动 → 未交付（保守判定）')
    assert.ok(h.changedFiles.includes('new.txt'), 'changedFiles 含 new.txt')
    const blocked = captureError(() => wm.cleanup(cn))
    assert.equal(blocked.result.result, 'blocked', '无 force → blocked')
    const r = wm.cleanup(cn, { force: true })
    assert.ok(['cleaned', 'force-cleaned'].includes(r.result), `force 清理（${r.result}）`)
    assert.equal(branchExists(d, `sillyspec/${cn}`), false, '默认分支名回落（sillyspec/<name>）删分支成功')
  })
})

test('T06-4 链接与 junction：cleanup 先解链再删 worktree，主仓 node_modules 内容不丢', () => {
  const d = makeRepo('t06-junction-')
  const cn = 't06-junction'
  const base = gitOk(d, ['rev-parse', 'HEAD'])
  mkdirSync(join(d, 'node_modules', 'dep'), { recursive: true })
  writeFileSync(join(d, 'node_modules', 'dep', 'index.js'), 'export default 1\n')
  const wt = addWorktree(d, cn)
  const linkType = process.platform === 'win32' ? 'junction' : 'dir'
  symlinkSync(join(d, 'node_modules'), join(wt, 'node_modules'), linkType)
  assert.equal(lstatSync(join(wt, 'node_modules')).isSymbolicLink(), true, '夹具：worktree/node_modules 为链接')
  writeMetaInWt(wt, baseMeta(cn, wt, base))

  withChdir(d, () => {
    const wm = new WorktreeManager({ cwd: d })
    const r = wm.cleanup(cn, { force: true })
    assert.ok(['cleaned', 'force-cleaned'].includes(r.result), `cleanup 完成（${r.result}）`)
    assert.ok((r.details || []).some((x) => String(x).includes('junction/symlink removed')), 'details 留痕解链')
    assert.equal(existsSync(wt), false, 'worktree 目录已删')
    assert.equal(existsSync(join(d, 'node_modules', 'dep', 'index.js')), true, '主仓 node_modules 内容未被穿透删除')
  })
})

test('T06-5 基线变更：setEvidenceBase/setBase 前后 apply 文件集合、清理结论、原始基线一致', async () => {
  const d = makeRepo('t06-baseline-')
  const cn = 't06-baseline'
  const base = gitOk(d, ['rev-parse', 'HEAD'])
  const wt = addWorktree(d, cn)
  writeFileSync(join(wt, 'committed.txt'), 'c\n')
  gitOk(wt, ['add', 'committed.txt'])
  gitOk(wt, ['commit', '-q', '-m', 'impl'])
  const tip = gitOk(wt, ['rev-parse', 'HEAD'])
  writeFileSync(join(wt, 'dirty.txt'), 'd\n')
  writeMetaInWt(wt, baseMeta(cn, wt, base))

  const snap = () => {
    const wm = new WorktreeManager({ cwd: d })
    const check = applyWorktree(cn, { cwd: d, checkOnly: true })
    const h = wm.hasUnappliedChanges(cn)
    const c = captureError(() => wm.cleanup(cn))
    return {
      changed: [...(check.changedFiles || [])].sort(),
      hasChanges: h.hasChanges,
      pending: [...(h.changedFiles || [])].sort(),
      cleanupResult: c.result.result,
      meta: wm.getMeta(cn),
    }
  }

  const origCwd = process.cwd()
  process.chdir(d)
  try {
    const before = snap()
    assert.deepEqual(before.changed, ['committed.txt', 'dirty.txt'], '基线前 apply 交付集')
    assert.equal(before.hasChanges, true, '基线前未交付')
    assert.equal(before.cleanupResult, 'blocked', '基线前 cleanup 拦截（交付未落主仓）')

    const wm = new WorktreeManager({ cwd: d })
    // 0. 设置证据起点 tip（≠ 原锚点 base）——证据起点不影响交付基线
    const eb = await wm.setEvidenceBase(cn, tip, { reason: 'T06 证据起点场景' })
    assert.equal(eb.evidenceBase, tip, 'evidenceBase 已写')
    const afterEvidence = snap()
    assert.deepEqual(afterEvidence.changed, before.changed, 'setEvidenceBase 后 apply 文件集合一致')
    assert.equal(afterEvidence.hasChanges, before.hasChanges, 'setEvidenceBase 后 hasUnappliedChanges 一致')
    assert.deepEqual(afterEvidence.pending, before.pending, 'setEvidenceBase 后待落地文件一致')
    assert.equal(afterEvidence.cleanupResult, before.cleanupResult, 'setEvidenceBase 后清理结论一致')
    assert.equal(afterEvidence.meta.baseHash, before.meta.baseHash, '原始基线 baseHash 未被 evidenceBase 污染')
    assert.equal(afterEvidence.meta.actualBaseHash, before.meta.actualBaseHash, 'actualBaseHash 未被 evidenceBase 污染')

    // 1. setBase 改写到同锚点 base（等价改写）——交付面与清理结论仍一致
    await wm.setBase(cn, base, { reason: 'T06 同锚点基线改写' })
    const afterBase = snap()
    assert.deepEqual(afterBase.changed, before.changed, 'setBase（同锚点）后 apply 文件集合一致')
    assert.equal(afterBase.hasChanges, before.hasChanges, 'setBase（同锚点）后 hasUnappliedChanges 一致')
    assert.equal(afterBase.cleanupResult, before.cleanupResult, 'setBase（同锚点）后清理结论一致')
  } finally { process.chdir(origCwd) }
})

test('T06-6 仅备份文件：meta.json 与 meta.json.bak-* 不判有交付 → cleanup 直接可清', () => {
  const d = makeRepo('t06-backuponly-')
  const cn = 't06-backuponly'
  const base = gitOk(d, ['rev-parse', 'HEAD'])
  const wt = addWorktree(d, cn)
  writeMetaInWt(wt, baseMeta(cn, wt, base))
  writeFileSync(join(wt, 'meta.json.bak-set-base-1700000000000'), '{"baseHash":"x"}\n')

  withChdir(d, () => {
    const wm = new WorktreeManager({ cwd: d })
    const h = wm.hasUnappliedChanges(cn)
    assert.equal(h.hasChanges, false, '仅 meta.json 与 meta.json.bak-* → 不判有交付')
    const r = wm.cleanup(cn)
    assert.ok(['cleaned', 'force-cleaned'].includes(r.result), `无 force 即可清理（${r.result}）`)
    assert.equal(existsSync(wt), false, 'worktree 目录已删')
  })
})

test('T06-7 清理保护：证据不足（stale-unknown-active）doctor --fix 保留现场', async () => {
  const d = makeRepo('t06-unknown-')
  const cn = 't06-unknown'
  const base = gitOk(d, ['rev-parse', 'HEAD'])
  const wt = addWorktree(d, cn)
  writeMetaInWt(wt, baseMeta(cn, wt, base, { createdAt: '2000-01-01T00:00:00.000Z' }))

  const origCwd = process.cwd()
  process.chdir(d)
  try {
    const wm = new WorktreeManager({ cwd: d })
    // 临时仓无进度库 → 无法证非活跃 → stale-unknown-active（fixable:false）
    const out = await wm.doctor({ fix: true, staleHours: 1, changeName: cn })
    const hit = out.issues.find((i) => i.name === cn && i.type === 'stale-unknown-active')
    assert.ok(hit, `issues 含 stale-unknown-active（实际 ${JSON.stringify(out.issues.map((i) => i.type))}）`)
    assert.equal(hit.fixable, false, '证据不足不可自动清理')
    assert.equal(existsSync(wt), true, 'worktree 现场保留')
    assert.equal(existsSync(join(wt, 'a.txt')), true, 'worktree 内文件保留')
  } finally { process.chdir(origCwd) }
})

test('T06-8 主仓保护不被 --force 绕过：分支探测命中主仓根 → 按 in-place 处理，不删主仓', () => {
  const d = makeRepo('t06-mainguard-')
  const cn = 't06-mainguard'
  // in-place 降级常态：主仓自己检出 sillyspec/<name> 分支、无 meta（首次归档清 meta 残留）
  gitOk(d, ['checkout', '-q', '-b', `sillyspec/${cn}`])
  writeFileSync(join(d, 'keep-main.txt'), 'keep\n')

  withChdir(d, () => {
    const wm = new WorktreeManager({ cwd: d })
    const r = wm.cleanup(cn, { force: true })
    assert.equal(r.result, 'cleaned', `主仓根守卫按 in-place 处理（${r.result}）`)
    assert.ok((r.details || []).some((x) => String(x).includes('主仓根路径守卫')), `details 留痕主仓根路径守卫（${JSON.stringify(r.details)}）`)
    assert.equal(existsSync(d), true, '主仓目录未被 force 删除')
    assert.equal(existsSync(join(d, 'a.txt')), true, '主仓已跟踪文件保留')
    assert.equal(existsSync(join(d, 'keep-main.txt')), true, '主仓新文件保留')
    assert.equal(existsSync(join(d, '.sillyspec', '.runtime', 'worktrees', cn)), false, 'meta 目录不存在（未误建/残留）')
    assert.equal(branchExists(d, `sillyspec/${cn}`), true, '主仓当前检出分支未被删（branch kept）')
  })
})
