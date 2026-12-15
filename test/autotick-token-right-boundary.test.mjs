/**
 * 2026-12-15-autotick-token-right-boundary — 任务 token 右边界与左边界对称（FR-01~04）。
 *
 * 独立复验实证上轮（2026-12-15-autotick-task-identity-hardening）右边界仍只排数字 `(?!\d)`：
 *   task-01-extra / task-01_test / task-01a 均被识别为 task-01（配对、哨兵 taskTokenRe、提交级同病）；
 *   连写组内数字无右边界：task-01/02a 被展开成 `task-01 task-02 a` 制造假 token；
 *   哨兵判集行锚对 `] task-\d+` 无右边界：`- [x] task-01-extra:` 被当作 task-01 的完成主张。
 * 先红后绿：修复前本文件 ①②③ 用例红。`.` 不纳入字符类（D-001@v1，保持与左边界对称）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pairTaskTokensToChange, detectFakeCheckCompletion, expandTaskShorthand } from '../src/sentinel-assertions.js'
import { commitHasTaskToken, isOwnByFacts } from '../src/foreign-declared.js'

const B = '2026-12-14-delivery-boundary-review'
const PFX = '.sillyspec/changes/'
const pair = (s, files = []) => [...pairTaskTokensToChange({ subject: `feat: x (${B} ${s})`, body: '', files }, B, PFX)]

test('FR-01 右边界：task-01-extra / task-01_test / task-01a 不得识别为 task-01（配对）', () => {
  assert.deepEqual(pair('task-01-extra'), [], 'task-01-extra 不是 task-01')
  assert.deepEqual(pair('task-01_test'), [], 'task-01_test 不是 task-01')
  assert.deepEqual(pair('task-01a'), [], 'task-01a 不是 task-01')
  assert.deepEqual(pair('task-010'), [], 'task-010 既有拒绝保持')
})

test('FR-01 合法尾随保持：task-01) / task-01，收尾 / 连写 / 正文 footer / 全角', () => {
  assert.deepEqual(pair('task-01'), ['task-01'], '段内单 token')
  assert.deepEqual(pair('task-01，收尾'), ['task-01'], '全角逗号尾随')
  assert.deepEqual(pair('task-01/02/03'), ['task-01', 'task-02', 'task-03'], '连写')
  assert.deepEqual([...pairTaskTokensToChange({ subject: 'feat: y', body: `交付：(${B} task-04)`, files: [] }, B, PFX)], ['task-04'], '正文 footer')
  assert.deepEqual([...pairTaskTokensToChange({ subject: `feat: z（${B} task-01）`, body: '', files: [] }, B, PFX)], ['task-01'], '全角括号')
})

test('FR-01 哨兵与配对同右边界：extra 提交不得为已勾 task-01 背书', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'rb-sent-')), 'changes', B)
  mkdirSync(dir, { recursive: true })
  const md = '- [x] task-01: a\n'
  for (const s of ['task-01-extra', 'task-01_test', 'task-01a']) {
    const r = detectFakeCheckCompletion({ changeDir: dir, tasksMd: md, commits: [`feat: x (${B} ${s})`] })
    assert.equal(r.status, 'fake', `${s} 不得背书 task-01`)
  }
  assert.equal(detectFakeCheckCompletion({ changeDir: dir, tasksMd: md, commits: [`feat: x (${B} task-01)`] }).status, 'complete', '对照：合法配对放行')
  // 判集行锚右边界：taskTokenRe 对 `task-01-extra` 文本不命中 task-01
  const r2 = detectFakeCheckCompletion({ changeDir: null, tasksMd: '- [x] task-01: a\n', commits: ['fix: task-01-extra done'] })
  assert.equal(r2.status, 'fake', '旧语义字面判（无 changeDir）同样受右边界保护')
})

test('FR-02 连写组内数字边界：task-01/02a 不展开；task-01/02 照常展开', () => {
  const [bad] = expandTaskShorthand(['x task-01/02a'])
  assert.equal(bad, 'x task-01/02a', '组内数字后跟字母 → 整体不展开')
  const [ok] = expandTaskShorthand(['x task-01/02'])
  assert.match(ok, /task-01 task-02/, '合法连写照常展开')
  const [bad2] = expandTaskShorthand(['x task-01/02-03'])
  assert.equal(bad2, 'x task-01/02-03', '组内数字后跟连字符 → 整体不展开')
})

test('FR-02 提交级判定同边界：commitHasTaskToken / isOwnByFacts 对 task-01-extra 不算 task 提交', () => {
  const c = { subject: 'chore: task-01-extra', body: '', files: ['src/x.js'] }
  assert.equal(commitHasTaskToken(c), false, 'task-01-extra 不算带 task token')
  assert.equal(isOwnByFacts(c, B, PFX), false, '按纯裸提交判 foreign')
  assert.equal(commitHasTaskToken({ subject: 'chore: (task-01)', body: '', files: [] }), true, '对照：真 token 算')
})

test('FR-03 判集行锚只认正典行 ] task-NN:：task-01-extra: 不入判集', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'rb-judge-')), 'changes', B)
  mkdirSync(dir, { recursive: true })
  const r = detectFakeCheckCompletion({ changeDir: dir, tasksMd: '- [x] task-01-extra: a\n', commits: [`feat: x (${B} task-01)`] })
  assert.equal(r.status, 'none', '非正典行不构成完成主张')
  assert.equal(r.claimTotal, 0, 'claimTotal=0')
  const ok = detectFakeCheckCompletion({ changeDir: dir, tasksMd: '- [x] task-01: a\n', commits: [`feat: x (${B} task-01)`] })
  assert.equal(ok.claimTotal, 1, '对照：正典行 claimTotal=1')
  assert.equal(ok.status, 'complete')
  const big = detectFakeCheckCompletion({ changeDir: dir, tasksMd: '- [x] task-010: a\n', commits: [] })
  assert.deepEqual(big.missing, ['task-010'], 'task-010 作为完整 id 入判集（不被切）')
})
