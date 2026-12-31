/**
 * verify-code-identity.test.mjs — FR-04（2026-12-30-verify-plan-dedup-and-reuse）
 *
 * 覆盖：代码树内容指纹（HEAD^{tree}）在 amend 仅改提交信息时不变、内容变时必变；
 * 设计语义锚对审批记账字段（recorded_at/recorded_by/source）不敏感，设计内容变化仍失效；
 * 与既有 meta 漂移判定联动（head 字段相等不漂移、不等仍 drift）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { computeCodeTreeHash, semanticAnchorHash } from '../src/verify-code-identity.js'
import { compareVerifyEvidenceMeta } from '../src/flow-state.js'

const git = (cwd, args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  assert.equal(r.status, 0, `git ${args.join(' ')} 失败：${(r.stderr || r.stdout || '').slice(0, 300)}`)
  return (r.stdout || '').trim()
}

function initRepo() {
  const d = mkdtempSync(join(tmpdir(), 'vci-'))
  git(d, ['init', '-q'])
  git(d, ['config', 'user.email', 't@t'])
  git(d, ['config', 'user.name', 't'])
  writeFileSync(join(d, 'a.txt'), 'hello\n')
  git(d, ['add', 'a.txt'])
  git(d, ['commit', '-q', '-m', 'init'])
  return d
}

const cleanup = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows 句柄延迟释放 */ } }

test('FR-04 computeCodeTreeHash：amend 仅改提交信息 → tree 不变；内容变 → tree 必变', () => {
  const d = initRepo()
  try {
    const t1 = computeCodeTreeHash({ cwd: d })
    assert.match(String(t1), /^[0-9a-f]{40}([0-9a-f]{24})?$/, `40/64 位 hex（实际 ${t1}）`)
    git(d, ['commit', '--amend', '-q', '-m', 'init amended message only'])
    const t2 = computeCodeTreeHash({ cwd: d })
    assert.equal(t2, t1, 'amend 仅改提交信息 → 代码树内容指纹相同')
    writeFileSync(join(d, 'a.txt'), 'hello changed\n')
    git(d, ['add', 'a.txt'])
    git(d, ['commit', '-q', '-m', 'content change'])
    const t3 = computeCodeTreeHash({ cwd: d })
    assert.notEqual(t3, t1, '内容变化 → 代码树指纹必变')
  } finally { cleanup(d) }
})

test('FR-04 computeCodeTreeHash：非 git 目录 → null（fail-closed）', () => {
  const d = mkdtempSync(join(tmpdir(), 'vci-nogit-'))
  try {
    mkdirSync(join(d, 'sub'), { recursive: true })
    assert.equal(computeCodeTreeHash({ cwd: join(d, 'sub') }), null)
  } finally { cleanup(d) }
})

test('FR-04 semanticAnchorHash：审批记账字段变化不失效；设计内容变化仍失效；对象键序无关', () => {
  const base = {
    design_sha256: 'd'.repeat(64),
    blocks: { '## 做法概述': 'b1', '## 风险自判': 'b2' },
    order: ['## 做法概述', '## 风险自判'],
    recorded_at: '2026-12-30T00:00:00.000Z',
    recorded_by: 'alice',
    source: 'approve',
  }
  const reApproved = { ...base, recorded_at: '2026-12-31T00:00:00.000Z', recorded_by: 'bob', source: 'first-artifacts' }
  assert.equal(semanticAnchorHash(base), semanticAnchorHash(reApproved), '记账字段变化 → 锚相同')
  const reordered = { ...base, blocks: { '## 风险自判': 'b2', '## 做法概述': 'b1' } }
  assert.equal(semanticAnchorHash(base), semanticAnchorHash(reordered), 'blocks 键插入序变化 → 锚相同')
  assert.notEqual(semanticAnchorHash(base), semanticAnchorHash({ ...base, design_sha256: 'e'.repeat(64) }), '设计内容变 → 锚变')
  assert.notEqual(semanticAnchorHash(base), semanticAnchorHash({ ...base, blocks: { ...base.blocks, '## 做法概述': 'b1-changed' } }), '受管块变 → 锚变')
  assert.equal(semanticAnchorHash(null), null)
  assert.equal(semanticAnchorHash(undefined), null)
})

test('FR-04 联动既有 meta 漂移判定：head(tree) 相同不 drift；语义锚相同不 drift', () => {
  const baseline = {
    design_sha256: 'd'.repeat(64), blocks: { '## 做法概述': 'b1' }, order: ['## 做法概述'],
    recorded_at: 't1', recorded_by: 'a', source: 'approve',
  }
  const stored = {
    planHash: 'p1',
    codeVersion: { head: 'f'.repeat(40), patchSha256: null, dirtyFaceHash: 'x' },
    anchorHash: semanticAnchorHash(baseline),
    checksConfigHash: 'c1',
    depsHash: 'd1',
  }
  const metaNow = {
    planHash: 'p1',
    codeVersion: { head: 'f'.repeat(40), patchSha256: null, dirtyFaceHash: 'x' },
    anchorHash: semanticAnchorHash({ ...baseline, recorded_at: 't2', recorded_by: 'b' }),
    checksConfigHash: 'c1',
    depsHash: 'd1',
  }
  assert.equal(compareVerifyEvidenceMeta(metaNow, stored).valid, true, 'tree 与语义锚均同 → 不漂移')
  const changed = { ...metaNow, codeVersion: { ...metaNow.codeVersion, head: '0'.repeat(40) } }
  assert.ok(compareVerifyEvidenceMeta(changed, stored).drift.includes('codeVersion.head'), 'tree 变 → 仍 drift')
  const designChanged = { ...metaNow, anchorHash: semanticAnchorHash({ ...baseline, design_sha256: 'e'.repeat(64) }) }
  assert.ok(compareVerifyEvidenceMeta(designChanged, stored).drift.includes('anchorHash'), '设计内容变 → 仍 drift')
})
