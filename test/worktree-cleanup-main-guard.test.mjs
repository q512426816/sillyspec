/**
 * 2026-11-30-worktree-cleanup-main-guard 回归：cleanup 主仓根硬守卫 + fallback 删除范围守卫。
 *
 * 三态：
 *  1. 主仓检出 sillyspec/<name> 分支、meta 缺失、cleanup --force：探测兜底命中主仓根后必须
 *     按 in-place 处理（只清 meta，不删目录）——此前 fallback rmSync 会直删主仓。
 *  2. worktreeBase 之外的 git 注册 worktree：照常清理（守卫不误伤合法清理）。
 *  3. 探测指向既不在 worktreeBase 之下、也不在 git 注册表的野路径：fallback rmSync 跳过，
 *     目录原样保留（宁留不删）。
 */
import { mkdtempSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { WorktreeManager } from '../src/worktree.js'

const count = { passed: 0, failed: 0, failures: [] }
const ok = (cond, msg) => {
  cond ? (count.passed++, console.log(`  ✅ PASS: ${msg}`))
    : (count.failed++, count.failures.push(msg), console.log(`  ❌ FAIL: ${msg}`))
}
const git = (cwd, args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' })
const NAME = '2026-11-30-demo-change'

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'ss-wt-main-guard-'))
  git(dir, ['init', '-q'])
  git(dir, ['config', 'user.email', 't@example.com'])
  git(dir, ['config', 'user.name', 't'])
  writeFileSync(join(dir, 'README.md'), 'hello\n')
  git(dir, ['add', '.'])
  git(dir, ['commit', '-q', '-m', 'init'])
  return dir
}

console.log('=== ① 主仓检出 sillyspec 分支 + meta 缺失：cleanup --force 不删主仓 ===')
{
  const repo = makeRepo()
  try {
    git(repo, ['checkout', '-q', '-b', `sillyspec/${NAME}`])
    const marker = join(repo, 'important.txt')
    writeFileSync(marker, 'must survive\n')
    const wm = new WorktreeManager({ cwd: repo })
    const r = wm.cleanup(NAME, { force: true })
    ok(existsSync(marker) && existsSync(join(repo, 'README.md')),
      `主仓目录与文件存活（result=${r.result}）`)
    ok(r.mode === 'in-place-fallback', `mode 判定为 in-place-fallback（实际 ${r.mode}）`)
    ok(r.details.some((d) => String(d).includes('主仓根路径守卫')), 'details 含主仓根守卫留痕')
    ok(r.result === 'cleaned', `result=cleaned（实际 ${r.result}）`)
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
}

console.log('\n=== ② worktreeBase 之外的 git 注册 worktree：照常清理 ===')
{
  const repo = makeRepo()
  const outside = mkdtempSync(join(tmpdir(), 'ss-wt-outside-'))
  try {
    git(repo, ['worktree', 'add', '-q', outside, '-b', `sillyspec/${NAME}`])
    writeFileSync(join(outside, 'w.txt'), 'wt\n')
    const wm = new WorktreeManager({ cwd: repo })
    const r = wm.cleanup(NAME, { force: true })
    ok(!existsSync(outside), `外部注册 worktree 被清理（result=${r.result}）`)
    ok(r.result === 'cleaned', `result=cleaned（实际 ${r.result}）`)
  } finally {
    rmSync(repo, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
}

console.log('\n=== ③ 探测指向野路径：fallback rmSync 跳过，目录保留 ===')
{
  const repo = makeRepo()
  const wild = mkdtempSync(join(tmpdir(), 'ss-wt-wild-'))
  try {
    writeFileSync(join(wild, 'keep.txt'), 'keep\n')
    const wm = new WorktreeManager({ cwd: repo })
    // 模拟探测漂移：返回一个既不在 worktreeBase、也不在 git 注册表的路径
    wm._probeWorktreeRemnants = () => ({ hit: { path: wild, via: 'test-wild' }, candidates: [] })
    const r = wm.cleanup(NAME, { force: true })
    ok(existsSync(join(wild, 'keep.txt')), '野路径目录未被删除')
    ok(r.details.some((d) => String(d).includes('fallback rmSync 跳过')), 'details 记录 fallback 跳过原因')
    ok(r.result === 'partial', `有残留 → result=partial（实际 ${r.result}）`)
  } finally {
    rmSync(repo, { recursive: true, force: true })
    rmSync(wild, { recursive: true, force: true })
  }
}

console.log(`\n${'='.repeat(50)}\n✅ 通过: ${count.passed}  ❌ 失败: ${count.failed}\n${'='.repeat(50)}`)
if (count.failed > 0) process.exit(1)
