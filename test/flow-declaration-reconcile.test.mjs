/**
 * flow-declaration-reconcile.test.mjs — FR-02 审批声明与实际交付自动对账
 *
 * 覆盖：
 *   ① 合格测试文件（新增 / 修改无弱化）自动对账记入执行期补充，不要求改 design 清单；
 *   ② 保护反例：无归属证据（ownership_unknown）、弱化测试（净减少 / skip 标记）、
 *      删除/重命名测试、非测试未声明文件、行为/风险/范围分量变化、micro 越界 均不自动对账；
 *   ③ 已声明文件（精确/目录 scope）归 declared；
 *   ④ mergeExecutionSupplements append-only 去重。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const { reconcileDeclaration, mergeExecutionSupplements, hasOwnEvidence } = await import(
  pathToFileURL(join(ROOT, '..', 'src', 'flow-reconcile.js')).href
)

const BASIS = { contractSha: 'c1', inventorySha: 'i1', scopeSha: 's1', riskProfileSha: 'r1' }

function ownershipOf(ownPaths, extra = []) {
  return {
    head: 'deadbeef',
    files: [
      ...ownPaths.map((p) => ({ path: p, attribution: 'own', hunks: [] })),
      ...extra,
    ],
  }
}

function newFilePatch(path, lines) {
  return [
    `diff --git a/${path} b/${path}`,
    'new file mode 100644',
    'index 0000000..1111111',
    '--- /dev/null',
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
  ].join('\n')
}

function modifyFilePatch(path, removed, added) {
  return [
    `diff --git a/${path} b/${path}`,
    'index 1111111..2222222 100644',
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,${removed.length} +1,${added.length} @@`,
    ...removed.map((l) => `-${l}`),
    ...added.map((l) => `+${l}`),
  ].join('\n')
}

const NEW_TEST_LINES = [
  "test('new-a', () => { expect(1).toBe(1) })",
  "test('new-b', () => { expect(2).toBe(2) })",
]

test('① 合格新增测试文件：自动对账并产出执行期补充（不要求改 design 清单）', () => {
  const path = 'test/new-feature.test.mjs'
  const rec = reconcileDeclaration({
    declaredPaths: ['src/a.js'],
    frozenFiles: ['src/a.js', path],
    patchText: newFilePatch(path, NEW_TEST_LINES),
    ownership: ownershipOf(['src/a.js', path]),
    approvalBasis: BASIS,
    currentBasis: BASIS,
    change: '2026-12-30-fr',
  })
  assert.deepEqual(rec.classified.declared, ['src/a.js'])
  assert.equal(rec.classified.auto_reconciled.length, 1)
  assert.equal(rec.classified.auto_reconciled[0].path, path)
  assert.equal(rec.classified.auto_reconciled[0].kind, 'new_test')
  assert.equal(rec.classified.undeclared.length, 0)
  assert.equal(rec.classified.ownership_unknown.length, 0)
  assert.equal(rec.supplements.length, 1)
  assert.equal(rec.supplements[0].path, path)
  assert.equal(rec.supplements[0].kind, 'new_test')
  assert.ok(rec.supplements[0].patch_sha256)
  assert.equal(rec.details[path].class, 'auto_reconciled')
})

test('② 修改既有测试文件（无弱化、净增用例与断言）：自动对账 additive_test', () => {
  const path = 'test/existing.test.mjs'
  const removed = ["test('old', () => { expect(1).toBe(1) })"]
  const added = [
    "test('old', () => { expect(1).toBe(2) })",
    "test('new-case', () => { expect(3).toBe(3) })",
  ]
  const rec = reconcileDeclaration({
    declaredPaths: ['src/a.js'],
    frozenFiles: ['src/a.js', path],
    patchText: modifyFilePatch(path, removed, added),
    ownership: ownershipOf(['src/a.js', path]),
    approvalBasis: BASIS,
    currentBasis: BASIS,
  })
  assert.equal(rec.classified.auto_reconciled.length, 1)
  assert.equal(rec.classified.auto_reconciled[0].kind, 'additive_test')
})

test('③ 保护反例：无归属证据/弱化/删除/非测试/分量变化/越界均不自动对账', () => {
  const newTest = 'test/no-owner.test.mjs'
  const weakTest = 'test/weak.test.mjs'
  const delTest = 'test/deleted.test.mjs'
  const nonTest = 'src/sneaky.tsx'
  const outMicro = 'test/outside-micro.test.mjs'

  // ③a 无归属证据 → ownership_unknown
  const r1 = reconcileDeclaration({
    declaredPaths: ['src/a.js'],
    frozenFiles: ['src/a.js', newTest],
    patchText: newFilePatch(newTest, NEW_TEST_LINES),
    ownership: ownershipOf(['src/a.js']),
    approvalBasis: BASIS,
    currentBasis: BASIS,
  })
  assert.deepEqual(r1.classified.ownership_unknown, [newTest])
  assert.equal(r1.classified.auto_reconciled.length, 0)
  assert.equal(r1.supplements.length, 0)

  // ③b 弱化（删除用例与断言净减少）→ undeclared reason test_weakened
  const weakPatch = modifyFilePatch(weakTest, [
    "test('gone', () => { expect(1).toBe(1) })",
    "test('gone2', () => { expect(2).toBe(2) })",
  ], [])
  const r2 = reconcileDeclaration({
    declaredPaths: ['src/a.js'],
    frozenFiles: ['src/a.js', weakTest],
    patchText: weakPatch,
    ownership: ownershipOf(['src/a.js', weakTest]),
    approvalBasis: BASIS,
    currentBasis: BASIS,
  })
  assert.deepEqual(r2.classified.undeclared, [weakTest])
  assert.equal(r2.classified.auto_reconciled.length, 0)
  assert.match(r2.details[weakTest].reason, /test_weakened/)

  // ③c 新增 skip 标记（弱化）→ 不自动对账
  const skipPatch = modifyFilePatch(weakTest, ["test('k', () => { expect(1).toBe(1) })"], [
    "test('k', () => { expect(1).toBe(1) })",
    "test.skip('skipped-later', () => { expect(2).toBe(2) })",
  ])
  const r2b = reconcileDeclaration({
    declaredPaths: ['src/a.js'],
    frozenFiles: ['src/a.js', weakTest],
    patchText: skipPatch,
    ownership: ownershipOf(['src/a.js', weakTest]),
    approvalBasis: BASIS,
    currentBasis: BASIS,
  })
  assert.equal(r2b.classified.auto_reconciled.length, 0)
  assert.deepEqual(r2b.classified.undeclared, [weakTest])

  // ③d 删除测试文件 → 不自动对账
  const delPatch = [
    `diff --git a/${delTest} b/${delTest}`,
    'deleted file mode 100644',
    `--- a/${delTest}`,
    '+++ /dev/null',
    '@@ -1,1 +0,0 @@',
    "-test('x', () => { expect(1).toBe(1) })",
  ].join('\n')
  const r3 = reconcileDeclaration({
    declaredPaths: ['src/a.js'],
    frozenFiles: ['src/a.js', delTest],
    patchText: delPatch,
    ownership: ownershipOf(['src/a.js', delTest]),
    approvalBasis: BASIS,
    currentBasis: BASIS,
  })
  assert.equal(r3.classified.auto_reconciled.length, 0)
  assert.deepEqual(r3.classified.undeclared, [delTest])

  // ③e 非测试未声明文件（即使有归属证据）→ undeclared 非自动
  const r4 = reconcileDeclaration({
    declaredPaths: ['src/a.js'],
    frozenFiles: ['src/a.js', nonTest],
    patchText: newFilePatch(nonTest, ['export const x = 1']),
    ownership: ownershipOf(['src/a.js', nonTest]),
    approvalBasis: BASIS,
    currentBasis: BASIS,
  })
  assert.deepEqual(r4.classified.undeclared, [nonTest])
  assert.equal(r4.details[nonTest].reason, 'non_test_undeclared')

  // ③f 行为/风险分量变化 → 测试文件不自动对账
  const r5 = reconcileDeclaration({
    declaredPaths: ['src/a.js'],
    frozenFiles: ['src/a.js', newTest],
    patchText: newFilePatch(newTest, NEW_TEST_LINES),
    ownership: ownershipOf(['src/a.js', newTest]),
    approvalBasis: BASIS,
    currentBasis: { ...BASIS, contractSha: 'changed' },
  })
  assert.equal(r5.classified.auto_reconciled.length, 0)
  assert.deepEqual(r5.classified.undeclared, [newTest])
  assert.ok(!r5.guard.ok && r5.guard.reasons.includes('behavior_changed'))

  // ③g micro 越界 → 不自动对账
  const r6 = reconcileDeclaration({
    declaredPaths: ['src/a.js'],
    frozenFiles: ['src/a.js', outMicro],
    patchText: newFilePatch(outMicro, NEW_TEST_LINES),
    ownership: ownershipOf(['src/a.js', outMicro]),
    approvalBasis: BASIS,
    currentBasis: BASIS,
    microScope: ['src/a.js'],
  })
  assert.equal(r6.classified.auto_reconciled.length, 0)
  assert.deepEqual(r6.classified.undeclared, [outMicro])
  assert.equal(r6.details[outMicro].reason, 'micro_out_of_scope')
})

test('④ 声明匹配与执行期补充合并：scope 目录覆盖、append-only 去重', () => {
  const rec = reconcileDeclaration({
    declaredPaths: ['src/'],
    frozenFiles: ['src/a.js', 'test/t.test.mjs'],
    patchText: newFilePatch('test/t.test.mjs', NEW_TEST_LINES),
    ownership: ownershipOf(['src/a.js', 'test/t.test.mjs']),
    approvalBasis: BASIS,
    currentBasis: BASIS,
  })
  assert.deepEqual(rec.classified.declared, ['src/a.js'])
  assert.equal(rec.classified.auto_reconciled.length, 1)

  const existing = [{ path: 'test/old.test.mjs', patch_sha256: 'p1', kind: 'new_test', at: 't0', by: 'a' }]
  const incoming = [
    { path: 'test/t.test.mjs', patch_sha256: 'p2', kind: 'new_test' },
    { path: 'test/t.test.mjs', patch_sha256: 'p2', kind: 'new_test' },
    { path: 'test/old.test.mjs', patch_sha256: 'p1', kind: 'new_test' },
  ]
  const { merged, added } = mergeExecutionSupplements(existing, incoming, { at: 't1', by: 'b' })
  assert.equal(added.length, 1, '同 path+patch 去重且已有条目跳过')
  assert.equal(merged.length, 2)
  assert.equal(merged[0], existing[0], '既有历史条目不被改写')
  assert.equal(merged[1].path, 'test/t.test.mjs')
  assert.equal(merged[1].by, 'b')
  assert.equal(hasOwnEvidence(ownershipOf(['src/a.js']), 'src/a.js'), true)
  assert.equal(hasOwnEvidence(ownershipOf(['src/a.js']), 'src/b.js'), false)
})
