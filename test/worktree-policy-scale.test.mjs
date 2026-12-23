/**
 * 2026-12-18-master-worktree-delivery-routing task-02：readWorktreePolicy 的 worktree.scale 分类 glob 读取单测。
 * 缺省空 / 合法 glob / 非法形态（非数组、非字符串项、scale 非对象）/ 文件缺失 / policy 段缺席不影响 scale。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readWorktreePolicy } from '../src/worktree-policy.js'

function repoWith(localYaml) {
  const root = mkdtempSync(join(tmpdir(), 'policy-scale-'))
  if (localYaml !== null) { mkdirSync(join(root, '.sillyspec'), { recursive: true }); writeFileSync(join(root, '.sillyspec', 'local.yaml'), localYaml) }
  return root
}
const cleanup = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows */ } }

// 2026-12-23-execute-closeout-friction-fixes task-02：scale 新增 maxLines / warnLines（assess diff 规模阈值），
// 缺省 5000 / 2000 与原硬编码一致——既有精确断言补上两键；下方另加阈值读取用例（合法 / 非法回落）。
const SCALE_DEFAULTS = { testPatterns: [], generatedPatterns: [], maxLines: 5000, warnLines: 2000 }

test('缺省：无 local.yaml / 无 worktree 段 / 无 scale 段 → scale 两数组皆空，既有键零变化', () => {
  for (const y of [null, 'project: x\n', 'project: x\nworktree:\n  fallback: allow\n', 'project: x\nworktree:\n  policy:\n    stash_dirty: true\n']) {
    const root = repoWith(y)
    try {
      const p = readWorktreePolicy(root)
      assert.deepEqual(p.scale, SCALE_DEFAULTS, JSON.stringify(y))
      assert.equal(p.applyOverlap, 'manual'); assert.equal(p.adoptBranch, false); assert.equal(p.stashDirty, Boolean(y && y.includes('stash_dirty: true')))
    } finally { cleanup(root) }
  }
})

test('合法：testPatterns / generatedPatterns 读出为字符串数组；policy 段缺席时同样生效（两段独立）', () => {
  const root = repoWith(['project: x', 'worktree:', '  scale:', '    testPatterns:', "      - 'test/**'", "      - '**/*.spec.ts'", '    generatedPatterns:', "      - '**/openapi.json'", ''].join('\n'))
  try {
    const p = readWorktreePolicy(root)
    assert.deepEqual(p.scale.testPatterns, ['test/**', '**/*.spec.ts'])
    assert.deepEqual(p.scale.generatedPatterns, ['**/openapi.json'])
    assert.equal(p.fallback, 'block')
  } finally { cleanup(root) }
})

test('阈值：maxLines / warnLines 非负整数生效（含 0 关闭）；负数 / 非整数 / 字符串 → 回落缺省 5000 / 2000', () => {
  const cases = [
    ['worktree:\n  scale:\n    maxLines: 6000\n    warnLines: 3000\n', { maxLines: 6000, warnLines: 3000 }],
    ['worktree:\n  scale:\n    maxLines: 0\n    warnLines: 0\n', { maxLines: 0, warnLines: 0 }],
    ['worktree:\n  scale:\n    maxLines: -1\n    warnLines: 2.5\n', { maxLines: 5000, warnLines: 2000 }],
    ['worktree:\n  scale:\n    maxLines: "6000"\n', { maxLines: 5000, warnLines: 2000 }],
  ]
  for (const [y, expected] of cases) {
    const root = repoWith(y)
    try {
      const s = readWorktreePolicy(root).scale
      assert.equal(s.maxLines, expected.maxLines, `${y} maxLines`)
      assert.equal(s.warnLines, expected.warnLines, `${y} warnLines`)
    } finally { cleanup(root) }
  }
})

test('非法形态：非数组 / 非字符串项 / 空串 / scale 非对象 → 静默忽略，不抛错', () => {
  const cases = [
    ['worktree:\n  scale:\n    testPatterns: "test/**"\n', { testPatterns: [], generatedPatterns: [] }],
    ['worktree:\n  scale:\n    testPatterns:\n      - 123\n      - null\n      - ok/**\n      - ""\n', { testPatterns: ['ok/**'], generatedPatterns: [] }],
    ['worktree:\n  scale: notAnObject\n', { testPatterns: [], generatedPatterns: [] }],
    ['worktree:\n  scale:\n    generatedPatterns: {a: 1}\n', { testPatterns: [], generatedPatterns: [] }],
  ]
  for (const [y, expected] of cases) {
    const root = repoWith(y)
    try { assert.deepEqual(readWorktreePolicy(root).scale, { ...SCALE_DEFAULTS, ...expected }, y) } finally { cleanup(root) }
  }
})
