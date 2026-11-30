/**
 * 2026-11-30-freeze-declared-governance-face 回归。
 *
 * 背景：flow done 提交面过滤 filterCommittedFace 对 .claude/** 等工具治理目录无条件剔除，
 * dogfood 变更把 .claude/skills 当真实交付时冻结面避空、scopeAudit 记 untouched 0/0；
 * 同时 .sillyspec/docs/** 在归属过滤中被无条件保留，窗口内他侧提交的模块文档会混入本变更
 * patch（2026-11-30-skills-verify-stage-residual 实证）。
 *
 * 锁定语义：
 *   ① design 显式声明的工具治理路径（精确/目录/glob）保留，未声明仍剔除；
 *   ② 冻结面文件进入 scopeAudit 行时 verdict=planned 且行数非 0/0（buildThinSnapshotRows 同链）；
 *   ③ 真实 git 仓：纯他侧/纯裸提交的 .sillyspec/docs/** 出冻结面，本变更提交保留；
 *   ④ 真实 git 仓：声明但纯他侧的 .claude/skills 仍出冻结面（归属过滤对声明面同样生效）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { filterCommittedFace, buildThinSnapshotRows } from '../src/flow-parity.js'

const ME = '2026-11-30-freeze-declared-governance-face'
const OWN = `.sillyspec/changes/${ME}/`

test('① 声明的 .claude/skills 保留（精确/glob），未声明仍剔除', () => {
  const raw = ['.claude/skills/x/SKILL.md', '.claude/skills/y/SKILL.md', 'src/flow.js']
  const exact = filterCommittedFace(raw, OWN, { declaredPaths: ['.claude/skills/x/SKILL.md'] })
  assert.deepEqual(exact, ['.claude/skills/x/SKILL.md', 'src/flow.js'])
  const glob = filterCommittedFace(raw, OWN, { declaredPaths: ['.claude/skills/**'] })
  assert.deepEqual(glob, ['.claude/skills/x/SKILL.md', '.claude/skills/y/SKILL.md', 'src/flow.js'])
  const none = filterCommittedFace(raw, OWN)
  assert.deepEqual(none, ['src/flow.js'], '未声明时维持工具治理噪音剔除')
})

test('② 声明文件进入 scopeAudit 行时 planned 且行数非 0/0', () => {
  const ownFiles = filterCommittedFace(['.claude/skills/x/SKILL.md'], OWN, {
    declaredPaths: ['.claude/skills/x/SKILL.md'],
  })
  const stats = new Map([['.claude/skills/x/SKILL.md', { additions: 3, deletions: 3, kind: 'modified' }]])
  const { rows } = buildThinSnapshotRows({
    ownFiles,
    stats,
    planEntries: [{ path: '.claude/skills/x/SKILL.md', operation: '修改' }],
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].verdict, 'planned')
  assert.equal(rows[0].additions, 3)
  assert.equal(rows[0].deletions, 3)
})

/** base → 本变更 docs+声明的 skills → 他侧 docs+skills → 纯裸 docs。 */
function mkGovernanceRepo() {
  const d = mkdtempSync(join(tmpdir(), 'freeze-gov-'))
  const g = (cmd) => execSync(cmd, { cwd: d, encoding: 'utf8', windowsHide: true })
  g('git init -q')
  g('git config user.email t@t && git config user.name t')
  writeFileSync(join(d, 'seed.txt'), 'seed')
  g('git add seed.txt && git commit -q -m "chore: seed"')
  const base = g('git rev-parse HEAD').trim()
  const other = '2026-11-30-other-change'
  const changesDir = join(d, '.sillyspec', 'changes', ME)
  mkdirSync(changesDir, { recursive: true })
  writeFileSync(join(changesDir, 'flow-state.yaml'), `tier: thin\nbaseline_commit: ${base}\n`)
  mkdirSync(join(d, '.sillyspec', 'docs'), { recursive: true })
  mkdirSync(join(d, '.claude', 'skills', 'x'), { recursive: true })
  mkdirSync(join(d, '.claude', 'skills', 'y'), { recursive: true })
  writeFileSync(join(d, '.sillyspec', 'docs', 'own.md'), 'own\n')
  writeFileSync(join(d, '.claude', 'skills', 'x', 'SKILL.md'), 'x\n')
  g(`git add .sillyspec/docs/own.md .claude/skills/x/SKILL.md && git commit -q -m "docs(me): 交付 (${ME})"`)
  writeFileSync(join(d, '.sillyspec', 'docs', 'foreign.md'), 'foreign\n')
  writeFileSync(join(d, '.claude', 'skills', 'y', 'SKILL.md'), 'y\n')
  g(`git add .sillyspec/docs/foreign.md .claude/skills/y/SKILL.md && git commit -q -m "docs(other): 他侧 (${other})"`)
  writeFileSync(join(d, '.sillyspec', 'docs', 'bare.md'), 'bare\n')
  g('git add .sillyspec/docs/bare.md && git commit -q -m "chore: misc"')
  return { d, base }
}

test('③ 真实 git 仓：他侧/裸提交的 .sillyspec/docs 出冻结面，本变更提交保留', () => {
  const { d, base } = mkGovernanceRepo()
  try {
    const kept = filterCommittedFace(
      ['.sillyspec/docs/own.md', '.sillyspec/docs/foreign.md', '.sillyspec/docs/bare.md'],
      OWN,
      { cwd: d, specBase: join(d, '.sillyspec'), baselineCommit: base, declaredPaths: [] },
    )
    assert.deepEqual(kept, ['.sillyspec/docs/own.md'])
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})

test('④ 真实 git 仓：声明但纯他侧的 .claude/skills 仍出冻结面', () => {
  const { d, base } = mkGovernanceRepo()
  try {
    const kept = filterCommittedFace(
      ['.claude/skills/x/SKILL.md', '.claude/skills/y/SKILL.md'],
      OWN,
      {
        cwd: d,
        specBase: join(d, '.sillyspec'),
        baselineCommit: base,
        declaredPaths: ['.claude/skills/x/SKILL.md', '.claude/skills/y/SKILL.md'],
      },
    )
    assert.deepEqual(kept, ['.claude/skills/x/SKILL.md'])
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
