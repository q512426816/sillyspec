/**
 * 2026-12-01-archive-epilogue-doctracking：归档收尾提示按 doc_tracking 实态分支。
 *
 * 动机（用户报告问题③）：platform（doc_tracking 缺省=不入库）下归档目录实为 untracked，
 * runArchiveChain 尾部却硬编码「归档目录已进暂存区（A/R）」+ 🚨——文案与 git 实态不符；
 * 且 pathspecs 纳入 untracked 归档目录却无前置 git add，照抄命令 fatal。策略经用户拍板：
 * platform/never 归档件不入库（D-004@v2 语义）。
 *
 * 覆盖（纯函数 renderArchiveCommitHint，git 读数由测试喂入）：
 *   ① platform/never：📁 不入库说明，无 A/R、无归档 commit 命令、无 🚨
 *   ② platform 蒸馏面已暂存：保留「归档蒸馏留档」落库指引；无暂存则不出指引
 *   ③ repo 已暂存未落库：断言「已进暂存区（A/R）」+ 🚨 + 归档 pathspec 命令（无前置 add）
 *   ④ repo 归档 untracked：命令含前置 `git add -- archive/<name>/`，不断言 A/R
 *   ⑤ repo 已落库：无 🚨
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { renderArchiveCommitHint } = await import('../src/run/complete-handlers.js')

const CHANGE = '2026-12-01-x'
const ARCHIVE_PREFIX = `.sillyspec/changes/archive/${CHANGE}/`

function flat(hint) {
  return hint.lines.map((l) => l.text).join('\n')
}

test('platform/never 不输出 A/R 与归档 commit 命令', () => {
  for (const v of ['platform', 'never']) {
    const hint = renderArchiveCommitHint({
      docTracking: v,
      changeName: CHANGE,
      stagedNameStatus: '',
      headTreeFiles: '',
      existsFn: () => true,
    })
    const out = flat(hint)
    assert.match(out, new RegExp(`📁 变更文档不入库（changes\\.doc_tracking=${v}）`), v)
    assert.match(out, /需入库请设 changes\.doc_tracking: repo/, v)
    assert.doesNotMatch(out, /已进暂存区（A\/R）/, `platform 不提 A/R（${v}）`)
    assert.doesNotMatch(out, /chore\(archive\): .* 归档留档/, `platform 不产归档 commit 命令（${v}）`)
    assert.doesNotMatch(out, /🚨/, `platform 无 🚨（${v}）`)
    assert.ok(hint.lines.every((l) => l.level === 'log'), `platform 全 info 级（${v}）`)
  }
})

test('platform 蒸馏面已暂存保留落库指引', () => {
  const hint = renderArchiveCommitHint({
    docTracking: 'platform',
    changeName: CHANGE,
    stagedNameStatus: 'A\t.sillyspec/knowledge/fr/x.md\nA\t.sillyspec/docs/p/scan/A.md',
    headTreeFiles: '',
    existsFn: () => true,
  })
  const out = flat(hint)
  assert.match(out, /归档蒸馏留档/, '保留蒸馏落库指引')
  assert.match(out, /-- \.sillyspec\/knowledge\/fr\/x\.md \.sillyspec\/docs\/p\/scan\/A\.md/, 'pathspec 限蒸馏面')
  assert.doesNotMatch(out, /已进暂存区（A\/R）/)
})

test('platform 无蒸馏面暂存不出 commit 指引', () => {
  const hint = renderArchiveCommitHint({
    docTracking: 'platform',
    changeName: CHANGE,
    stagedNameStatus: '',
    headTreeFiles: '',
    existsFn: () => true,
  })
  const out = flat(hint)
  assert.doesNotMatch(out, /git commit/, '无暂存不出 commit 指引')
  assert.doesNotMatch(out, /归档蒸馏留档/)
})

test('repo 已暂存断言 A/R 且命令无前置 add', () => {
  const hint = renderArchiveCommitHint({
    docTracking: 'repo',
    changeName: CHANGE,
    stagedNameStatus: `A\t${ARCHIVE_PREFIX}design.md`,
    headTreeFiles: 'README.md',
    existsFn: () => true,
  })
  const out = flat(hint)
  assert.match(out, /已进暂存区（A\/R）/, '已暂存才断言 A/R')
  assert.match(out, /🚨/, '未落库打 🚨')
  assert.match(out, new RegExp(`git commit -m "chore\\(archive\\): ${CHANGE} 归档留档" -- \\.sillyspec/changes/archive/${CHANGE}/`), '命令含归档 pathspec')
  assert.doesNotMatch(out, /git add -- /, '已暂存无需前置 add')
  assert.ok(hint.lines.some((l) => l.level === 'error'), '含 error 级')
})

test('repo 归档 untracked 前置 git add 且不断言 A/R', () => {
  const hint = renderArchiveCommitHint({
    docTracking: 'repo',
    changeName: CHANGE,
    stagedNameStatus: '',
    headTreeFiles: 'README.md',
    existsFn: (p) => p === `.sillyspec/changes/archive/${CHANGE}`,
  })
  const out = flat(hint)
  assert.doesNotMatch(out, /已进暂存区（A\/R）/, '未暂存不断言 A/R')
  assert.match(out, /git add -- \.sillyspec\/changes\/archive\//, '含前置 git add')
  assert.match(out, new RegExp(`&& git commit -m "chore\\(archive\\): ${CHANGE} 归档留档"`), 'add 与 commit 串联')
})

test('repo 已落库无 🚨', () => {
  const hint = renderArchiveCommitHint({
    docTracking: 'repo',
    changeName: CHANGE,
    stagedNameStatus: `A\t${ARCHIVE_PREFIX}design.md`,
    headTreeFiles: `${ARCHIVE_PREFIX}design.md`,
    existsFn: () => true,
  })
  const out = flat(hint)
  assert.doesNotMatch(out, /🚨/, '已落库无 🚨')
  assert.match(out, /归档路径已在 HEAD 树/)
})
