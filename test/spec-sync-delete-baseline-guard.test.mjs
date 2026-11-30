/**
 * 2026-11-30-spec-sync-delete-baseline-guard 回归：上行 spec 树 delete 的基线守卫。
 *
 * 四态：
 *  1. 基线缺失（null，新克隆/旧分支 worktree/未 pull 落地）→ 服务器独有路径不生成 delete
 *     （fail-closed：本地树只是服务器子集，发 delete 即整树清空平台并回传他端）
 *  2. 基线存在但不含该路径 → 同样不生成 delete
 *  3. 基线含该路径且本地盘面无 → 照常生成 delete（真实本地删除）
 *  4. local.yaml 残留（上传排除面，基线永不含它）→ 基线缺失也照常生成 delete（清 token 存量）
 *
 * 另验证 add/update 等非 delete op 不受守卫影响。
 */
import { computeSpecOps } from '../src/spec-sync.js'

const count = { passed: 0, failed: 0, failures: [] }
const assert = (cond, msg) => {
  cond ? (count.passed++, console.log(`  ✅ PASS: ${msg}`))
    : (count.failed++, count.failures.push(msg), console.log(`  ❌ FAIL: ${msg}`))
}

// 构造本地条目（buf 随行，computeSpecOps 的 add/update 不落盘读取）
const local = (path, hash, content = 'x') => ({
  path, hash, mtime: 1, absPath: path, buf: Buffer.from(content),
})

// 公共夹具：本地树非空且含 changes/ 文件（避开「空树整删」「changes/ 整删」两道既有护栏）
const L = [local('changes/live/plan.md', 'h-live', 'live'), local('docs/a.md', 'h-a', 'a')]
const S = {
  'changes/live/plan.md': { hash: 'h-live', version: 1, exists: true },
  'docs/a.md': { hash: 'h-a', version: 1, exists: true },
  'changes/other/design.md': { hash: 'h-other', version: 2, exists: true },
}

console.log('=== ① 基线 null：服务器独有路径不生成 delete ===')
{
  const ops = computeSpecOps(S, L, null)
  assert(ops.filter((o) => o.op === 'delete').length === 0,
    `基线 null 时零 delete（实际 ${JSON.stringify(ops.filter((o) => o.op === 'delete'))}）`)
  assert(ops.length === 0, `基线 null 且无本地改动时零 ops（实际 ${ops.length}）`)
}

console.log('\n=== ② 基线存在但不含该路径：同样不生成 delete ===')
{
  const ops = computeSpecOps(S, L, { 'changes/live/plan.md': 'h-live', 'docs/a.md': 'h-a' })
  assert(ops.filter((o) => o.op === 'delete').length === 0,
    `基线未含 changes/other/design.md 时零 delete（实际 ${JSON.stringify(ops.filter((o) => o.op === 'delete'))}）`)
}

console.log('\n=== ③ 基线含该路径且本地缺失：照常生成 delete ===')
{
  const ops = computeSpecOps(S, L, { 'changes/other/design.md': 'h-other' })
  const del = ops.find((o) => o.op === 'delete' && o.path === 'changes/other/design.md')
  assert(del && del.base_version === 2,
    `基线有、本地删 → delete（base_version=2，实际 ${JSON.stringify(del)}）`)
}

console.log('\n=== ④ local.yaml 残留：基线缺失也照常生成 delete ===')
{
  const S4 = { 'local.yaml': { hash: 'stale', version: 3, exists: true } }
  const ops4 = computeSpecOps(S4, L, null)
  const del = ops4.find((o) => o.op === 'delete' && o.path === 'local.yaml')
  assert(del && del.base_version === 3,
    `local.yaml 上传排除面例外照常 delete（base_version=3，实际 ${JSON.stringify(del)}）`)
}

console.log('\n=== ⑤ 非 delete op 不受守卫影响 ===')
{
  const S5 = {
    'changes/live/plan.md': { hash: 'h-live', version: 1, exists: true },
    'docs/a.md': { hash: 'old-hash', version: 4, exists: true },
  }
  const ops5 = computeSpecOps(S5, L, null)
  const upd = ops5.find((o) => o.op === 'update' && o.path === 'docs/a.md')
  assert(upd && upd.base_version === 4, `基线 null 时 update 照常生成（实际 ${JSON.stringify(upd)}）`)
  assert(ops5.filter((o) => o.op === 'delete').length === 0, '基线 null 无 delete（add/update 混排）')
}

console.log(`\n${'='.repeat(50)}\n✅ 通过: ${count.passed}  ❌ 失败: ${count.failed}\n${'='.repeat(50)}`)
if (count.failed > 0) process.exit(1)
