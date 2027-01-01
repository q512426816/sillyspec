/**
 * worktree meta --set-base 测试（坑 2026-11-23-worktree-basehash-codefirst-evidence-false-negative 建议③）。
 *
 * code-first 场景：实现先落 main，再启动 run execute → worktree 建在实现后的 HEAD，
 * baseHash 记「execute 启动时刻」而非「变更起点」→ gate execute 的 evidence 检查假阴性
 * （base..head 零差异）。WorktreeManager.setBase 显式改写基线锚点，替代手改 meta.json：
 *   1. code-first 回退：set-base 到首个实现提交的父提交 → baseHash/actualBaseHash 同步更新 + 备份留档
 *   2. 祖先护栏：非 worktree 分支 HEAD 祖先的 rev 拒改（fail-closed，防窗口反转）
 *   3. 非法 rev / 无 meta：明确报错
 */
import { mkdtempSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'

import { WorktreeManager } from '../src/worktree.js'

let passed = 0
let failed = 0

function assert(cond, msg) {
  if (cond) { console.log(`  ✅ PASS: ${msg}`); passed++ }
  else { console.log(`  ❌ FAIL: ${msg}`); failed++ }
}

function git(dir, args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') }
}

function makeRepo() {
  const d = mkdtempSync(join(tmpdir(), 'sb-'))
  git(d, ['init', '-q', '-b', 'main'])
  git(d, ['config', 'user.email', 't@t.local'])
  git(d, ['config', 'user.name', 't'])
  writeFileSync(join(d, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(d, 'base.js'), 'base\n')
  git(d, ['add', '.'])
  git(d, ['commit', '-q', '-m', 'base'])
  return d
}

function rmFixture(p) {
  for (let i = 0; i < 3; i++) {
    try { rmSync(p, { recursive: true, force: true }); return } catch {
      try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150) } catch { /* busy-wait 兜底 */ }
    }
  }
  try { rmSync(p, { recursive: true, force: true }) } catch (e) { console.warn(`teardown 清理失败（不影响判定）：${e.code || e.message} ${p}`) }
}

// ── 1. code-first 回退主路径 ──
{
  console.log('\n--- 1. code-first 基线回退 ---')
  const d = makeRepo()
  const cn = '2026-11-23-codefirst-probe'
  try {
    // code-first：两笔实现提交先落 main
    writeFileSync(join(d, 'impl-a.js'), 'a\n')
    git(d, ['add', 'impl-a.js']); git(d, ['commit', '-q', '-m', 'impl a'])
    const parentOfFirstImpl = git(d, ['rev-parse', 'HEAD']).out.trim() // 第一笔实现提交
    writeFileSync(join(d, 'impl-b.js'), 'b\n')
    git(d, ['add', 'impl-b.js']); git(d, ['commit', '-q', '-m', 'impl b'])
    const startHead = git(d, ['rev-parse', 'HEAD']).out.trim()

    const wm = new WorktreeManager({ cwd: d })
    wm.create(cn) // execute 启动时点：baseHash=当前 HEAD=最后一笔实现提交
    const before = wm.getMeta(cn)
    assert(before.baseHash === startHead, '坑形态在位：baseHash 记 execute 启动时刻（最后一笔实现提交）')

    // 回退：set-base 到首个实现提交（本夹具单父链上等价其父提交的语义位——首笔实现本身）
    const r = await wm.setBase(cn, parentOfFirstImpl + '~1', { reason: 'code-first 起点回退：基线锚到首个实现提交的父提交' })
    assert(r.baseHash === git(d, ['rev-parse', parentOfFirstImpl + '~1']).out.trim(), 'baseHash 改写到位')
    const after = wm.getMeta(cn)
    assert(after.actualBaseHash === r.baseHash, 'actualBaseHash 同步更新（坑内手改须两处同改的官方化）')
    assert(after.baseHashRewrittenAt, '改写时戳留审计')
    assert(existsSync(r.backupPath), '写前备份留档')
    assert(JSON.parse(readFileSync(r.backupPath, 'utf8')).baseHash === startHead, '备份内容=改写前基线')

    // evidence 语义验证：新基线..worktree HEAD 恰含两笔实现提交
    const diffCount = git(d, ['rev-list', '--count', `${r.baseHash}..${after.branch}`]).out.trim()
    assert(diffCount === '2', `基线回退后 base..branch 含 2 笔实现提交（实际 ${diffCount}）——evidence=changed`)
  } finally { rmFixture(d) }
}

// ── 2. 祖先护栏 ──
{
  console.log('\n--- 2. 祖先护栏（fail-closed）---')
  const d = makeRepo()
  const cn = '2026-11-23-setbase-guard'
  try {
    const wm = new WorktreeManager({ cwd: d })
    wm.create(cn)
    // 分支上追加一笔独有提交 → main 侧新提交不是分支祖先
    const wtPath = wm.getMeta(cn).worktreePath
    writeFileSync(join(wtPath, 'wt.js'), 'w\n')
    git(wtPath, ['add', 'wt.js']); git(wtPath, ['commit', '-q', '-m', 'wt only'])
    // main 前进
    writeFileSync(join(d, 'main-side.js'), 'm\n')
    git(d, ['add', 'main-side.js']); git(d, ['commit', '-q', '-m', 'main side'])
    const mainHead = git(d, ['rev-parse', 'HEAD']).out.trim()

    let err = null
    try { await wm.setBase(cn, mainHead, { reason: '祖先护栏测试' }) } catch (e) { err = e }
    assert(err !== null, '非分支祖先的 rev 拒改')
    assert(String(err && err.message).includes('祖先'), '报错点名护栏语义')
    assert(wm.getMeta(cn).baseHash !== mainHead, 'meta 未被改动（fail-closed）')

    // 等值形态放行：set-base 到分支 HEAD 本身
    const branchTip = git(d, ['rev-parse', `sillyspec/${cn}`]).out.trim()
    const r2 = await wm.setBase(cn, branchTip, { reason: '等值形态放行测试' })
    assert(r2.baseHash === branchTip, 'rev==分支 HEAD 等值形态放行（零窗口合法）')
  } finally { rmFixture(d) }
}

// ── 3. 非法 rev / 无 meta ──
{
  console.log('\n--- 3. 非法输入 ---')
  const d = makeRepo()
  try {
    const wm = new WorktreeManager({ cwd: d })
    let e1 = null; try { await wm.setBase('2026-11-23-no-such-change', 'HEAD', { reason: '测试' }) } catch (e) { e1 = e }
    assert(e1 !== null && String(e1.message).includes('未找到'), '无 meta 明确报错')

    const cn = '2026-11-23-setbase-badrev'
    wm.create(cn)
    let e2 = null; try { await wm.setBase(cn, 'no-such-rev-xyz', { reason: '测试' }) } catch (e) { e2 = e }
    assert(e2 !== null && String(e2.message).includes('不可解析'), '非法 rev 明确报错')

    let e3 = null; try { await wm.setBase(cn, '', { reason: '测试' }) } catch (e) { e3 = e }
    assert(e3 !== null, '空 rev 拒绝')
  } finally { rmFixture(d) }
}

console.log(`\n==================================================`)
if (failed > 0) { console.log(`❌ 通过: ${passed}  失败: ${failed}`); process.exit(1) }
console.log(`✅ 通过: ${passed}  ❌ 失败: 0`)
