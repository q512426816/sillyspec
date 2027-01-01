/**
 * sentinel-task-evidence.test.mjs — 哨兵 task-evidence.jsonl 证据通道（2027-01-01-closeout-evidence-receipt-gaps FR-02/FR-03）
 *
 * 验收面：
 *   ① isValidTaskEvidence 判据：非空非占位；@路径 内联/盘上双判；占位黑名单与纯标点拒收；
 *   ② detectFakeCheckCompletion：有效 task-evidence 过、空/占位/失效 @路径拒、无证据仍拒；
 *   ③ 原提交 token（配对归属）与 review.json 两通道零回归；
 *   ④ 文案/注释源码级契约：flow.js 拒收/回显/扫描面含 task-evidence.jsonl 通道，
 *      task-tick.js 旧「自愿面不接任何收口门判据」口径已移除。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

import { detectFakeCheckCompletion, isValidTaskEvidence } from '../src/sentinel-assertions.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const roots = []
function mk() { const d = mkdtempSync(join(tmpdir(), 'sentinel-te-')); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const CHANGE = '2027-01-01-a'
const TASKS_MD = '- [x] task-01: 做甲\n- [x] task-02: 做乙\n'

function fixture(tasksMd = TASKS_MD) {
  const root = mk()
  const specBase = join(root, '.sillyspec')
  const changeDir = join(specBase, 'changes', CHANGE)
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(changeDir, 'tasks.md'), tasksMd)
  return { root, specBase, changeDir }
}

function writeEvidence(changeDir, rows) {
  writeFileSync(join(changeDir, 'task-evidence.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
}

test('FR-02 有效 task-evidence 证据放行（无提交 token、无 review.json）', () => {
  const { changeDir } = fixture()
  writeEvidence(changeDir, [
    { ts: 1, task: 'task-01', evidence: '实跑通过：node --test 输出见日志', source: 'task-tick' },
    { ts: 2, task: 'task-02', evidence: '人工复核完成记录' },
  ])
  const r = detectFakeCheckCompletion({ changeDir, tasksMd: TASKS_MD, commits: [] })
  assert.equal(r.status, 'complete', `有效 tick 证据应计入（实际 ${r.status}，missing=${r.missing}）`)
  assert.deepEqual(r.missing, [])
})

test('FR-02 空串/占位串/纯标点证据拒收（橡皮图章防堵）', () => {
  const bads = ['', '   ', '-', '---', 'n/a', 'N/A', 'none', 'null', 'TODO', 'tbd', 'placeholder', '无', '略', '待补', '待补充', '占位', '...', '——']
  for (const b of bads) {
    const { changeDir } = fixture('- [x] task-01: 做甲\n')
    writeEvidence(changeDir, [
      { ts: 1, task: 'task-01', evidence: b },
      { ts: 2, task: 'task-01', evidence: '另一条有效证据：实跑通过，日志已留档' },
    ])
    // 混入一条有效文本时仍应放行（证明上一行占位未被误计也不阻断其他有效行）
    const ok = detectFakeCheckCompletion({ changeDir, tasksMd: '- [x] task-01: 做甲\n', commits: [] })
    assert.equal(ok.status, 'complete', `占位 ${JSON.stringify(b)} 与有效证据并存仍按有效证据放行`)

    const bad = fixture('- [x] task-01: 做甲\n')
    writeEvidence(bad.changeDir, [{ ts: 1, task: 'task-01', evidence: b }])
    const r = detectFakeCheckCompletion({ changeDir: bad.changeDir, tasksMd: '- [x] task-01: 做甲\n', commits: [] })
    assert.equal(r.status, 'fake', `占位证据 ${JSON.stringify(b)} 不得计入`)
    assert.deepEqual(r.missing, ['task-01'])
  }
})

test('FR-02 @路径证据：内联展开内容有效 / 无内联须盘上非空 / 失效指针与空文件拒收', () => {
  // 内联展开（@路径\\n内容）：内容非空即有效（盘上文件是否还在不影响已捕获内容）
  const inline = expectCompleteWithEvidence('@/no/such/report.log\nBUILD_EXIT=0 全部用例通过')
  assert.equal(inline, 'complete')

  const dir = mk()
  const nonEmpty = join(dir, 'ok.log')
  writeFileSync(nonEmpty, 'test: 12 passed\n')
  assert.equal(expectCompleteWithEvidence(`@${nonEmpty}`), 'complete', '盘上存在且非空的指针有效')

  const empty = join(dir, 'empty.log')
  writeFileSync(empty, '   \n')
  assert.equal(expectCompleteWithEvidence(`@${empty}`), 'fake', '盘上空文件不算证据')

  const missing = join(dir, 'missing.log')
  assert.equal(expectCompleteWithEvidence(`@${missing}`), 'fake', '失效路径指针不算证据')
  assert.equal(expectCompleteWithEvidence(`@${empty}（空文件）`), 'fake', '登记为（空文件）的指针不算证据')
  assert.equal(expectCompleteWithEvidence(`@${nonEmpty}（空文件）`), 'complete', '（空文件）标记剥除后按盘上现值判')
  assert.equal(expectCompleteWithEvidence('@\n内容'), 'complete', '无路径但有内联内容按内联判')
  assert.equal(expectCompleteWithEvidence('@/no/such/x\ntbd'), 'fake', '内联内容为占位串不算证据')
})

function expectCompleteWithEvidence(evidenceText) {
  const { changeDir } = fixture('- [x] task-01: 做甲\n')
  writeEvidence(changeDir, [{ ts: 1, task: 'task-01', evidence: evidenceText }])
  return detectFakeCheckCompletion({ changeDir, tasksMd: '- [x] task-01: 做甲\n', commits: [] }).status
}

test('FR-02 无 task-evidence 证据仍拒（无证据不伪造放行）', () => {
  const { changeDir } = fixture('- [x] task-01: 做甲\n')
  const r = detectFakeCheckCompletion({ changeDir, tasksMd: '- [x] task-01: 做甲\n', commits: [] })
  assert.equal(r.status, 'fake')
  assert.deepEqual(r.missing, ['task-01'])
})

test('FR-02 task-evidence 只证同名任务；坏行忽略不阻断其余行与两通道', () => {
  const { changeDir } = fixture()
  writeFileSync(join(changeDir, 'task-evidence.jsonl'), [
    'not-json-line',
    JSON.stringify({ ts: 1, task: 'task-01', evidence: '任务一证据' }),
  ].join('\n') + '\n')
  const r = detectFakeCheckCompletion({ changeDir, tasksMd: TASKS_MD, commits: [] })
  assert.equal(r.status, 'fake', 'task-02 无证据仍拒')
  assert.deepEqual(r.missing, ['task-02'], '同名任务才计入（task-evidence 不证 task-02）')
})

test('FR-02 原提交 token 与 review.json 两通道零回归（task-evidence 缺席）', () => {
  const { changeDir } = fixture('- [x] task-01: 做甲\n')
  const byCommit = detectFakeCheckCompletion({ changeDir, tasksMd: '- [x] task-01: 做甲\n', commits: [`fix: x (${CHANGE} task-01)`] })
  assert.equal(byCommit.status, 'complete', '提交 token 配对通道不变')

  const { changeDir: dir2 } = fixture('- [x] task-01: 做甲\n')
  writeFileSync(join(dir2, 'review.json'), JSON.stringify({ verdict: 'PASS', notes: 'task-01 已复核' }))
  const byReview = detectFakeCheckCompletion({ changeDir: dir2, tasksMd: '- [x] task-01: 做甲\n', commits: [] })
  assert.equal(byReview.status, 'complete', '变更目录 review.json 文本通道不变')

  // 无效 tick 证据不干扰 token 通道
  const { changeDir: dir3 } = fixture('- [x] task-01: 做甲\n')
  writeEvidence(dir3, [{ ts: 1, task: 'task-01', evidence: '---' }])
  const mix = detectFakeCheckCompletion({ changeDir: dir3, tasksMd: '- [x] task-01: 做甲\n', commits: [`fix: x (${CHANGE} task-01)`] })
  assert.equal(mix.status, 'complete', '无效 tick 证据不影响原两通道')
})

test('FR-02 isValidTaskEvidence 单元判据', () => {
  assert.equal(isValidTaskEvidence('实跑通过'), true)
  assert.equal(isValidTaskEvidence(''), false)
  assert.equal(isValidTaskEvidence(null), false)
  assert.equal(isValidTaskEvidence('  todo  '), false)
  assert.equal(isValidTaskEvidence('—'), false)
  assert.equal(isValidTaskEvidence('...'), false)
  assert.equal(isValidTaskEvidence('@/no/such/file'), false)
})

test('FR-03 文案与注释契约：flow.js/ task-tick.js 按新通道口径', () => {
  const flowSrc = readFileSync(join(ROOT, 'src', 'flow.js'), 'utf8')
  assert.match(flowSrc, /无配对交付标记、无 review\.json、无 task-evidence\.jsonl 有效证据/, '拒收文案列出 task-evidence.jsonl 通道')
  assert.match(flowSrc, /变更目录内 review\.json \+ task-evidence\.jsonl/, '扫描面说明含 task-evidence.jsonl')
  assert.match(flowSrc, /提交 token\/review\.json\/task-evidence\.jsonl/, '通过回显含 task-evidence.jsonl')
  const tickSrc = readFileSync(join(ROOT, 'src', 'task-tick.js'), 'utf8')
  assert.ok(!tickSrc.includes('自愿面不接任何收口门判据'), '旧「自愿面不接任何收口门判据」注释已移除')
  assert.ok(!tickSrc.includes('幂等重勾零追加（already 分支不进此块）'), '旧「already 不写证据」注释已移除')
  assert.match(tickSrc, /收口哨兵/, 'task-tick 注释按新契约标明哨兵通道')
})
