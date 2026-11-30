/**
 * 2026-11-30-runtime-cleanup-blacklist 回归：cleanupRuntimeResidue 黑名单语义 + hasRealLocalAssets。
 *
 * 三面：
 *  1. 删除侧：仅确定可再生的缓存子项被删除（artifacts/scan-runs/scan-projects.json/
 *     postcheck-result.json/step-guides/step-guide-state/logs/tmp）。
 *  2. 保留侧：state/（未裁决冲突/墓碑台账/同步基线）、temp/（db 回退备份）、stage-reviews/、
 *     stage-reviews-shadow/、merge-backups/、user-inputs.md 与未知子项全部保留。
 *  3. hasRealLocalAssets 兼认旧布局（根 sillyspec.db）与新布局（.runtime/sillyspec.db）。
 */
import { cleanupRuntimeResidue, hasRealLocalAssets } from '../src/init.js'
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import os from 'node:os'

const count = { passed: 0, failed: 0 }
const ok = (cond, msg) => {
  cond ? (count.passed++, console.log(`  ✅ PASS: ${msg}`))
    : (count.failed++, console.log(`  ❌ FAIL: ${msg}`))
}
function makeLegacy() {
  const root = join(os.tmpdir(), `sillyspec-cleanup-bl-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  const legacyDir = join(root, '.sillyspec')
  mkdirSync(join(legacyDir, '.runtime'), { recursive: true })
  return { root, legacyDir }
}

console.log('=== ① 删除侧：可重建缓存被删除 ===')
{
  const { root, legacyDir } = makeLegacy()
  const rt = join(legacyDir, '.runtime')
  const prunable = {
    'artifacts': 'dir', 'scan-runs': 'dir', 'scan-projects.json': 'file',
    'postcheck-result.json': 'file', 'step-guides': 'dir', 'step-guide-state': 'dir',
    'logs': 'dir', 'tmp': 'dir',
  }
  for (const [name, kind] of Object.entries(prunable)) {
    if (kind === 'dir') mkdirSync(join(rt, name), { recursive: true })
    else writeFileSync(join(rt, name), '{}')
  }
  cleanupRuntimeResidue(legacyDir)
  for (const name of Object.keys(prunable)) {
    ok(!existsSync(join(rt, name)), `${name} 被删除`)
  }
  rmSync(root, { recursive: true, force: true })
}

console.log('\n=== ② 保留侧：状态/证据/备份/用户原话与未知子项全部保留 ===')
{
  const { root, legacyDir } = makeLegacy()
  const rt = join(legacyDir, '.runtime')
  mkdirSync(join(rt, 'state'), { recursive: true })
  writeFileSync(join(rt, 'state', 'sync-conflict-x.json'), '{}')
  mkdirSync(join(rt, 'temp'), { recursive: true })
  writeFileSync(join(rt, 'temp', 'sillyspec.db.bak'), 'bak')
  mkdirSync(join(rt, 'stage-reviews'), { recursive: true })
  writeFileSync(join(rt, 'stage-reviews', 'r.json'), '{}')
  mkdirSync(join(rt, 'stage-reviews-shadow'), { recursive: true })
  writeFileSync(join(rt, 'stage-reviews-shadow', 's.json'), '{}')
  mkdirSync(join(rt, 'merge-backups'), { recursive: true })
  writeFileSync(join(rt, 'merge-backups', 'b.md'), 'b')
  writeFileSync(join(rt, 'user-inputs.md'), '用户原话')
  mkdirSync(join(rt, 'unknown-dir'), { recursive: true })
  writeFileSync(join(rt, 'unknown-dir', 'x.txt'), 'x')
  mkdirSync(join(rt, 'worktrees', 'c1'), { recursive: true })
  writeFileSync(join(rt, 'worktrees', 'c1', 'meta.json'), '{}')
  writeFileSync(join(rt, 'sillyspec.db'), 'db')
  writeFileSync(join(rt, 'global.json'), '{}')
  writeFileSync(join(legacyDir, 'local.yaml'), 'token: x')
  mkdirSync(join(legacyDir, 'codebase'), { recursive: true })

  cleanupRuntimeResidue(legacyDir)
  ok(existsSync(join(rt, 'state', 'sync-conflict-x.json')), 'state/ 保留（含未裁决冲突）')
  ok(existsSync(join(rt, 'temp', 'sillyspec.db.bak')), 'temp/ 保留（含 db 回退备份）')
  ok(existsSync(join(rt, 'stage-reviews', 'r.json')), 'stage-reviews/ 保留')
  ok(existsSync(join(rt, 'stage-reviews-shadow', 's.json')), 'stage-reviews-shadow/ 保留')
  ok(existsSync(join(rt, 'merge-backups', 'b.md')), 'merge-backups/ 保留')
  ok(existsSync(join(rt, 'user-inputs.md')), 'user-inputs.md 保留')
  ok(existsSync(join(rt, 'unknown-dir', 'x.txt')), '未知子项保留（安全侧倾斜）')
  ok(existsSync(join(rt, 'worktrees', 'c1', 'meta.json')), 'worktrees/ 保留')
  ok(existsSync(join(rt, 'sillyspec.db')), 'sillyspec.db 保留')
  ok(existsSync(join(legacyDir, 'local.yaml')), 'local.yaml 保留')
  ok(!existsSync(join(legacyDir, 'codebase')), 'codebase/ 整删')
  rmSync(root, { recursive: true, force: true })
}

console.log('\n=== ③ hasRealLocalAssets 兼认新旧布局 db ===')
{
  // 新布局：仅 .runtime/sillyspec.db
  const a = makeLegacy()
  writeFileSync(join(a.legacyDir, '.runtime', 'sillyspec.db'), 'db')
  ok(hasRealLocalAssets(a.legacyDir) === true, '仅 .runtime/sillyspec.db → true（新布局）')
  rmSync(a.root, { recursive: true, force: true })

  // 旧布局：根 sillyspec.db
  const b = makeLegacy()
  writeFileSync(join(b.legacyDir, 'sillyspec.db'), 'db')
  ok(hasRealLocalAssets(b.legacyDir) === true, '仅根 sillyspec.db → true（旧布局）')
  rmSync(b.root, { recursive: true, force: true })

  // changes/ 非空
  const c = makeLegacy()
  mkdirSync(join(c.legacyDir, 'changes', 'x'), { recursive: true })
  ok(hasRealLocalAssets(c.legacyDir) === true, 'changes/ 非空 → true')
  rmSync(c.root, { recursive: true, force: true })

  // 空仓
  const d = makeLegacy()
  ok(hasRealLocalAssets(d.legacyDir) === false, '空 .sillyspec → false')
  rmSync(d.root, { recursive: true, force: true })
}

console.log(`\n${'='.repeat(50)}\n✅ 通过: ${count.passed}  ❌ 失败: ${count.failed}\n${'='.repeat(50)}`)
if (count.failed > 0) process.exit(1)
