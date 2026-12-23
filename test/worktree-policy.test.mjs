/**
 * worktree-policy 选择记忆测试（R16 减负批次，2026-09-24）
 *
 * 验证：readWorktreePolicy 读 local.yaml worktree.policy 段三键（adopt_branch / apply_overlap /
 * stash_dirty），文件缺/段缺/非法值/解析失败全落 fail-closed 缺省（false/'manual'/false）——
 * policy 只消「重复选择」，缺省不开新权限面。纯函数单测，不碰真实 worktree。
 *
 * 设计依据：src/worktree-policy.js。
 */
import { readWorktreePolicy } from '../src/worktree-policy.js'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

let failures = 0
const tmpRoots = []
const assert = (cond, msg) => {
  if (cond) console.log('  ✅ ' + msg)
  else { console.error('  ❌ ' + msg); failures++ }
}
const newDir = (prefix) => {
  const d = mkdtempSync(join(tmpdir(), prefix))
  tmpRoots.push(d)
  return d
}
const writeYaml = (root, text) => {
  mkdirSync(join(root, '.sillyspec'), { recursive: true })
  writeFileSync(join(root, '.sillyspec', 'local.yaml'), text, 'utf8')
}

console.log('\n[worktree-policy] 选择记忆读取：三键 + fallback 键 + fail-closed 缺省')

// fallback 键随 2026-11-23-worktree-fallback-consent 加入返回值（worktree.fallback，缺省 block）
// scale 键随 2026-12-18-master-worktree-delivery-routing task-02 加入返回值（worktree.scale 分类 glob，缺省两空数组；D-007@v1）
// scale.maxLines / warnLines 随 2026-12-23-execute-closeout-friction-fixes task-02 加入返回值（assess diff 规模阈值，缺省 5000 / 2000 与原硬编码一致）
const DEFAULTS = { adoptBranch: false, applyOverlap: 'manual', stashDirty: false, fallback: 'block', scale: { testPatterns: [], generatedPatterns: [], maxLines: 5000, warnLines: 2000 } }

// Case 1: 无 local.yaml → 全缺省
{
  const root = newDir('wp-none-')
  const p = readWorktreePolicy(root)
  assert(JSON.stringify(p) === JSON.stringify(DEFAULTS), '无 local.yaml → 全缺省 fail-closed')
}

// Case 2: 段缺 → 全缺省
{
  const root = newDir('wp-nosec-')
  writeYaml(root, 'commands:\n  test: "npm test"\n')
  const p = readWorktreePolicy(root)
  assert(JSON.stringify(p) === JSON.stringify(DEFAULTS), '无 worktree.policy 段 → 全缺省')
}

// Case 3: 三键齐配 → 正确读取
{
  const root = newDir('wp-full-')
  writeYaml(root, 'worktree:\n  policy:\n    adopt_branch: true\n    apply_overlap: force\n    stash_dirty: true\n')
  const p = readWorktreePolicy(root)
  assert(p.adoptBranch === true, 'adopt_branch: true → adoptBranch=true')
  assert(p.applyOverlap === 'force', 'apply_overlap: force → force')
  assert(p.stashDirty === true, 'stash_dirty: true → stashDirty=true')
}

// Case 4: apply_overlap 非法值 → 回 manual（不透传未知值）
{
  const root = newDir('wp-bad-')
  writeYaml(root, 'worktree:\n  policy:\n    apply_overlap: nuke\n')
  const p = readWorktreePolicy(root)
  assert(p.applyOverlap === 'manual', 'apply_overlap 非法值 → manual（fail-closed）')
}

// Case 5: skip 档合法
{
  const root = newDir('wp-skip-')
  writeYaml(root, 'worktree:\n  policy:\n    apply_overlap: skip\n')
  const p = readWorktreePolicy(root)
  assert(p.applyOverlap === 'skip', 'apply_overlap: skip → skip')
}

// Case 6: YAML 语法坏 → 全缺省不抛
{
  const root = newDir('wp-broken-')
  writeYaml(root, 'worktree:\n  policy: [unclosed\n')
  let p = null
  let threw = false
  try { p = readWorktreePolicy(root) } catch { threw = true }
  assert(!threw, 'YAML 坏不抛（best-effort）')
  assert(JSON.stringify(p) === JSON.stringify(DEFAULTS), 'YAML 坏 → 全缺省')
}

// Case 7: policy 段非对象（标量）→ 全缺省
{
  const root = newDir('wp-scalar-')
  writeYaml(root, 'worktree:\n  policy: true\n')
  const p = readWorktreePolicy(root)
  assert(JSON.stringify(p) === JSON.stringify(DEFAULTS), 'policy 段标量 → 全缺省（fallback 也 block）')
}

// ── worktree.fallback 键（2026-11-23-worktree-fallback-consent FR-02）──
// 与 policy 段平级独立：policy 缺席不影响本键读取，反之亦然。

// Case 8: fallback: allow → allow（policy 段缺席零影响）
{
  const root = newDir('wp-fb-allow-')
  writeYaml(root, 'worktree:\n  fallback: allow\n')
  const p = readWorktreePolicy(root)
  assert(p.fallback === 'allow', 'worktree.fallback: allow → allow')
  assert(p.adoptBranch === false && p.applyOverlap === 'manual' && p.stashDirty === false, 'policy 段缺席 → 其余键缺省')
}

// Case 9: fallback 非法值 → block（fail-closed，不透传未知值）
{
  const root = newDir('wp-fb-bad-')
  writeYaml(root, 'worktree:\n  fallback: sometimes\n')
  const p = readWorktreePolicy(root)
  assert(p.fallback === 'block', 'fallback 非法值 → block（fail-closed）')
}

// Case 10: policy 段齐配 + fallback 平级共存 → 各键独立读取
{
  const root = newDir('wp-fb-mix-')
  writeYaml(root, 'worktree:\n  fallback: allow\n  policy:\n    adopt_branch: true\n    apply_overlap: force\n    stash_dirty: true\n')
  const p = readWorktreePolicy(root)
  assert(p.fallback === 'allow' && p.adoptBranch === true && p.applyOverlap === 'force' && p.stashDirty === true, '平级共存各键独立读取')
}

// Case 11: worktree 段整体缺席 → 全缺省（fallback=block 含在 DEFAULTS 内）
{
  const root = newDir('wp-fb-none-')
  writeYaml(root, 'commands:\n  test: "npm test"\n')
  const p = readWorktreePolicy(root)
  assert(JSON.stringify(p) === JSON.stringify(DEFAULTS), 'worktree 段缺 → 全缺省（fallback=block）')
}

console.log(`\n${'='.repeat(50)}`)
console.log(`✅ 通过: ${11 - failures}  ❌ 失败: ${failures}`)
for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch {} }
if (failures > 0) throw new Error(`${failures} test(s) failed`)
