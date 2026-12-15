/**
 * 2026-11-30-sentinel-evidence-scope 回归：收口哨兵证据必须限定本变更。
 *
 * 旧判据把全仓 baseline..HEAD 提交与他变更 execute-runs 的 review.json 都算本变更有证据，
 * task-01 这类变更内局部号在并行仓被跨变更误认（唯一假完成拒收点系统性 fail-open）。
 *
 * 2026-12-15-autotick-change-attribution 依法修订 E2（用户约束 3 / D-005@v1）：匿名提交（未点名
 * 变更名、未触及变更目录）不再「兼容放行」——归属不明的 token 不得单独为已勾任务背书，须
 * review.json 等独立证据补足；点名本变更的**配对交付标记**才算提交证据。E1/E3/E4/E5 零改动。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { detectFakeCheckCompletion } from '../src/sentinel-assertions.js'

const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'sentinel-scope-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const CHANGE = '2026-11-30-a'

function fixture(tasksMd) {
  const root = mk()
  const specBase = join(root, '.sillyspec')
  const changeDir = join(specBase, 'changes', CHANGE)
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(changeDir, 'tasks.md'), tasksMd)
  return { specBase, changeDir }
}
function addRun(specBase, runId, changeStamp, taskIds) {
  const runDir = join(specBase, '.runtime', 'execute-runs', runId)
  mkdirSync(join(runDir, 'tasks'), { recursive: true })
  if (changeStamp) writeFileSync(join(runDir, 'change'), changeStamp + '\n')
  for (const t of taskIds) {
    mkdirSync(join(runDir, 'tasks', t), { recursive: true })
    writeFileSync(join(runDir, 'tasks', t, 'review.json'), JSON.stringify({ specVerdict: 'pass', qualityVerdict: 'pass' }))
  }
}

test('E1 他变更 run 的 review 不计入（review 证据按 change 戳过滤）', () => {
  const { specBase, changeDir } = fixture('- [x] task-01: a\n')
  addRun(specBase, 'exec-2026-11-30-000001', '2026-11-30-b', ['task-01'])
  const r = detectFakeCheckCompletion({ changeDir, tasksMd: '- [x] task-01: a\n', commits: [] })
  assert.equal(r.status, 'fake', `他变更 run 不得构成本变更证据（实际 ${r.status}，missing=${r.missing}）`)
})

test('E2 显式点名他变更的提交不算证据；匿名提交不单独作证（2026-12-15 收紧）', () => {
  const { changeDir } = fixture('- [x] task-01: a\n')
  // 匿名提交（未点名变更名、无目录事实）不再兼容放行——归属不明不得单独为已勾任务背书（D-005@v1）
  const bare = detectFakeCheckCompletion({ changeDir, tasksMd: '- [x] task-01: a\n', commits: ['fix: done (task-01)'] })
  assert.equal(bare.status, 'fake', '匿名提交不单独作证')
  assert.deepEqual(bare.unattributed, ['fix: done (task-01)'], '拒收点名归属不明提交')
  // 点名本变更（配对交付标记）→ 证据
  const named = detectFakeCheckCompletion({ changeDir, tasksMd: '- [x] task-01: a\n', commits: [`fix: done (${CHANGE} task-01)`] })
  assert.equal(named.status, 'complete', '含本变更名的配对标记算证据')
  // 点名他变更 → 排除（跨变更误认靶面）
  const other = detectFakeCheckCompletion({ changeDir, tasksMd: '- [x] task-01: a\n', commits: ['fix: other (2026-11-30-b task-01)'] })
  assert.equal(other.status, 'fake', '点名他变更的提交不得算证据')
})

test('E3 subtask-01 左边界不命中 task-01', () => {
  const { changeDir } = fixture('- [x] task-01: a\n')
  const r = detectFakeCheckCompletion({ changeDir, tasksMd: '- [x] task-01: a\n', commits: [`fix: subtask-01 in ${CHANGE}`] })
  assert.equal(r.status, 'fake', `subtask-01 不得命中（实际 ${r.status}）`)
})

test('E4 无戳旧 run 向后兼容计入；注入 listReviewsImpl 语义不变', () => {
  const { specBase, changeDir } = fixture('- [x] task-02: b\n')
  addRun(specBase, 'exec-2026-11-30-000002', null, ['task-02'])
  const legacy = detectFakeCheckCompletion({ changeDir, tasksMd: '- [x] task-02: b\n', commits: [] })
  assert.equal(legacy.status, 'complete', '无戳旧 run 保留（兼容）')

  const injected = detectFakeCheckCompletion({
    changeDir, tasksMd: '- [x] task-02: b\n', commits: [],
    opts: { listReviewsImpl: () => ['execute-runs/r1/tasks/task-02/review.json'] },
  })
  assert.equal(injected.status, 'complete', '注入证据语义不变')
})

test('E5 无 changeDir 保持旧语义（存量调用零回归）', () => {
  const r = detectFakeCheckCompletion({ tasksMd: '- [x] task-01: a\n', commits: ['task-01 x'] })
  assert.equal(r.status, 'complete')
})
