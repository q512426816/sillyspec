/**
 * worktree-evidence.resolveWorktreeBase 单源解析测试（2026-12-28-mm-t3-worktree-evidence task-01）
 *
 * 锁死契约（FR-01 / D-006@v1）：
 *   1. 默认锚点链 baselineCommit > actualBaseHash > baseHash（与既有内联优先级一致），source 标明来源
 *   2. 白名单授权消费者（consumer ∈ EVIDENCE_CONSUMERS + authorized:true + 合法 evidenceBase）→ evidenceBase
 *   3. 非白名单消费者即使 authorized:true 仍走原锚点链（fail-closed）
 *   4. 白名单但未授权 / authorized 非 true → 原锚点链
 *   5. 非法 evidenceBase（非 40 位 sha / 非十六进制 / 非字符串）不生效 → 原锚点链
 *   6. 空 meta / 字段全缺 → { base: null, source: null } 不抛错
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorktreeBase, EVIDENCE_CONSUMERS } from '../src/worktree-evidence.js'

const A40 = 'a'.repeat(40)
const B40 = 'b'.repeat(40)
const C40 = 'c'.repeat(40)
const E40 = 'e'.repeat(40)

test('默认锚点链：baselineCommit > actualBaseHash > baseHash 逐档优先', () => {
  assert.deepEqual(
    resolveWorktreeBase({ baselineCommit: A40, actualBaseHash: B40, baseHash: C40 }),
    { base: A40, source: 'baselineCommit' },
    '三档齐全取 baselineCommit'
  )
  assert.deepEqual(
    resolveWorktreeBase({ baselineCommit: null, actualBaseHash: B40, baseHash: C40 }),
    { base: B40, source: 'actualBaseHash' },
    'baselineCommit 为空取 actualBaseHash'
  )
  assert.deepEqual(
    resolveWorktreeBase({ baseHash: C40 }),
    { base: C40, source: 'baseHash' },
    '仅 baseHash 取 baseHash'
  )
})

test('白名单授权消费者读 evidenceBase（合法 40 位 sha）', () => {
  assert.ok(EVIDENCE_CONSUMERS.includes('verify-postcheck'), '白名单含 verify-postcheck')
  const meta = { baselineCommit: A40, actualBaseHash: B40, baseHash: C40, evidenceBase: E40 }
  assert.deepEqual(
    resolveWorktreeBase(meta, { consumer: 'verify-postcheck', authorized: true }),
    { base: E40, source: 'evidenceBase' },
    '白名单 + authorized:true + 合法 evidenceBase → evidenceBase'
  )
})

test('非白名单消费者 authorized:true 仍走原锚点链（fail-closed）', () => {
  const meta = { baselineCommit: A40, actualBaseHash: B40, baseHash: C40, evidenceBase: E40 }
  assert.deepEqual(
    resolveWorktreeBase(meta, { consumer: 'scope-audit', authorized: true }),
    { base: A40, source: 'baselineCommit' },
    '非白名单 consumer 不生效'
  )
  assert.deepEqual(
    resolveWorktreeBase(meta, { consumer: null, authorized: true }),
    { base: A40, source: 'baselineCommit' },
    '缺 consumer 不生效'
  )
})

test('白名单但未授权（authorized 缺省/false）走原锚点链', () => {
  const meta = { baselineCommit: A40, evidenceBase: E40 }
  assert.deepEqual(
    resolveWorktreeBase(meta, { consumer: 'verify-postcheck' }),
    { base: A40, source: 'baselineCommit' },
    'authorized 缺省 → 原链'
  )
  assert.deepEqual(
    resolveWorktreeBase(meta, { consumer: 'verify-postcheck', authorized: false }),
    { base: A40, source: 'baselineCommit' },
    'authorized:false → 原链'
  )
})

test('非法 evidenceBase 不生效 → 回退原锚点链', () => {
  for (const bad of ['xyz', 'a'.repeat(39), 'g'.repeat(40), '', null, undefined, 12345]) {
    assert.deepEqual(
      resolveWorktreeBase({ baseHash: C40, evidenceBase: bad }, { consumer: 'verify-postcheck', authorized: true }),
      { base: C40, source: 'baseHash' },
      `非法 evidenceBase=${JSON.stringify(bad)} 回退 baseHash`
    )
  }
})

test('空 meta / 字段全缺 → { base: null, source: null } 不抛错', () => {
  assert.deepEqual(resolveWorktreeBase({}), { base: null, source: null }, '空对象')
  assert.deepEqual(resolveWorktreeBase(null), { base: null, source: null }, 'null meta')
  assert.deepEqual(resolveWorktreeBase(undefined), { base: null, source: null }, 'undefined meta')
  assert.deepEqual(
    resolveWorktreeBase({ baselineCommit: null, actualBaseHash: '', baseHash: undefined }),
    { base: null, source: null },
    '字段全空'
  )
  assert.deepEqual(
    resolveWorktreeBase({}, { consumer: 'verify-postcheck', authorized: true }),
    { base: null, source: null },
    '授权但无 evidenceBase 且无锚点 → 空'
  )
})
