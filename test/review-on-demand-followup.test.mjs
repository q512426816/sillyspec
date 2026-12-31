/**
 * review-on-demand-followup.test.mjs — P0-15 按需评审收尾回归（2026-12-31-review-on-demand-followup-fixes）
 *
 * 覆盖验收面：
 *   ① FR-01：micro 显式 --review 时立项文案告知收口要求独立评审；未声明时保留既有文案；
 *   ② FR-02：micro 评审任务书（L2/L1）列真实在场材料（tasks.md/flow-state.yaml/change.patch）并适配
 *      检查单第 1 条；非 micro 任务书逐字不变；
 *   ③ FR-04：sampled 死分支清理（flow.js / flow-parity.js）与 flow-review 顶部注释按需口径。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const { renderReviewerTaskbook, renderQuickReviewTaskbook } = await import('../src/flow-review.js')
const { renderVerifyReceipt } = await import('../src/flow-parity.js')

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'rodf-'))
  const run = (args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim()
  run(['init', '-q'])
  run(['config', 'user.email', 't@t'])
  run(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node -e \\"0\\""\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  run(['add', '.'])
  run(['commit', '-q', '-m', 'base'])
  return cwd
}

function cli(cwd, args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0' },
  })
}

test('① micro 显式 --review 立项文案告知收口评审要求，未声明文案不变', () => {
  const cwd = makeRepo()
  try {
    const input = 'micro 立项评审文案行为验证\n成功标准：\n- 行为 X 达成'
    const withReview = cli(cwd, ['flow', 'start', '--change', '2026-12-31-micro-rev-a', '--input', input, '--micro', '--route-basis', '范围局部：立项文案测试夹具', '--review'])
    assert.equal(withReview.status, 0, `显式 --review 应可立项: ${withReview.stdout}\n${withReview.stderr}`)
    assert.match(withReview.stdout, /已声明 --review：收口要求独立评审/, '立项文案告知收口要求独立评审')
    assert.match(withReview.stdout, /下发独立评审任务书/, '立项文案说明将下发评审任务书')
    assert.doesNotMatch(withReview.stdout, /无独立评审/, '不得再出现与收口评审矛盾的「无独立评审」文案')

    const plain = cli(cwd, ['flow', 'start', '--change', '2026-12-31-micro-rev-b', '--input', input, '--micro', '--route-basis', '范围局部：立项文案测试夹具'])
    assert.equal(plain.status, 0, `未声明 --review 应可立项: ${plain.stdout}\n${plain.stderr}`)
    assert.match(plain.stdout, /无独立评审/, '未声明保持既有「无独立评审」文案')
    assert.doesNotMatch(plain.stdout, /已声明 --review/, '未声明不出现 --review 文案')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('② micro 评审任务书列真实在场材料并适配检查单，非 micro 逐字不变', () => {
  const root = mkdtempSync(join(tmpdir(), 'rodf-tb-'))
  try {
    const microDir = join(root, 'changes', 'c-micro')
    mkdirSync(microDir, { recursive: true })
    writeFileSync(join(microDir, 'flow-state.yaml'), 'mode: micro\ninput: 微变更原始输入\nmicro_anchor:\n  criteria:\n    - 行为 X 达成\n')
    writeFileSync(join(microDir, 'tasks.md'), '- [ ] task-01: 改代码\n')
    writeFileSync(join(microDir, 'change.patch'), 'diff --git a/x.js b/x.js\n--- a/x.js\n+++ b/x.js\n@@ -1 +1 @@\n-a\n+b\n')

    const l2 = renderReviewerTaskbook({ change: 'c-micro', changeDir: microDir })
    assert.ok(l2.includes(join(microDir, 'tasks.md')), 'L2 材料列 tasks.md')
    assert.ok(l2.includes(join(microDir, 'flow-state.yaml')), 'L2 材料列 flow-state.yaml（micro_anchor）')
    assert.ok(l2.includes(join(microDir, 'change.patch')), 'L2 材料列 change.patch')
    assert.ok(!l2.includes('requirements.md'), 'L2 micro 任务书不引用缺席的 requirements.md')
    assert.ok(!l2.includes('design.md'), 'L2 micro 任务书不引用缺席的 design.md')
    assert.match(l2, /任务\/成功标准↔实现↔测试一致/, 'L2 检查单第 1 条按 micro 适配')
    assert.match(l2, /请求预算硬帽 12/, '预算帽仍在')

    const l1 = renderQuickReviewTaskbook({ change: 'c-micro', changeDir: microDir, codeFiles: ['x.js'] })
    assert.ok(l1.includes(join(microDir, 'tasks.md')), 'L1 材料列 tasks.md')
    assert.ok(l1.includes(join(microDir, 'flow-state.yaml')), 'L1 材料列 flow-state.yaml')
    assert.ok(l1.includes(join(microDir, 'change.patch')), 'L1 材料列 change.patch')
    assert.ok(!l1.includes('requirements.md') && !l1.includes('design.md'), 'L1 micro 任务书不引用缺席规格文档')
    assert.match(l1, /成功标准兑现/, 'L1 检查单第 1 条按 micro 适配')

    // 形态判定回退：无 flow-state 的 micro 判据 = requirements/design 缺席而 tasks.md 在场
    const fallbackDir = join(root, 'changes', 'c-fallback')
    mkdirSync(fallbackDir, { recursive: true })
    writeFileSync(join(fallbackDir, 'tasks.md'), '- [ ] task-01: 改代码\n')
    const fb = renderReviewerTaskbook({ change: 'c-fallback', changeDir: fallbackDir })
    assert.ok(fb.includes(join(fallbackDir, 'tasks.md')) && !fb.includes('requirements.md'), '无 flow-state 时按在场文件判定 micro')

    // 非 micro 输出逐字不变（requirements/design 在场形态）
    const normDir = join(root, 'changes', 'c-norm')
    mkdirSync(normDir, { recursive: true })
    writeFileSync(join(normDir, 'requirements.md'), '### FR-01: 行为\n- 行为规定：系统 MUST 达成\n')
    writeFileSync(join(normDir, 'design.md'), '# 设计\n## 做法概述\n略\n')
    writeFileSync(join(normDir, 'change.patch'), 'diff --git a/y.js b/y.js\n--- a/y.js\n+++ b/y.js\n@@ -1 +1 @@\n-a\n+b\n')
    const l2n = renderReviewerTaskbook({ change: 'c-norm', changeDir: normDir })
    assert.ok(l2n.includes(`  - ${join(normDir, 'requirements.md')}（FR 承诺 + 每条 FR 的验证方式作答）`), '非 micro 材料行逐字不变（requirements）')
    assert.ok(l2n.includes(`  - ${join(normDir, 'design.md')}（设计承诺：做法/接口契约/盲维四问作答/风险）`), '非 micro 材料行逐字不变（design）')
    assert.ok(l2n.includes('  1. FR↔实现↔验证方式三方一致：每条 FR 的实现兑现承诺？验证方式行声称的验证是否真实成立（自动化测试真存在且断言该行为；命令验证/行为实测/人工验收如实）？'), '非 micro 检查单第 1 条随验证方式口径更新')
    assert.ok(!l2n.includes('micro_anchor'), '非 micro 任务书无 micro 材料')
    const l1n = renderQuickReviewTaskbook({ change: 'c-norm', changeDir: normDir, codeFiles: ['y.js'] })
    assert.ok(l1n.includes('仅限 requirements/design，其余用 grep/sed 批量取段'), '非 micro L1 材料头逐字不变')
    assert.ok(l1n.includes(`  - ${join(normDir, 'requirements.md')}（FR 承诺 + 验证方式）`), '非 micro L1 材料行逐字不变')
    assert.ok(l1n.includes('  1. FR 承诺兑现：每条 FR 的实现是否真实存在？承诺语义（不丢失/不重复/至少一次等）是否被违反？'), '非 micro L1 检查单第 1 条逐字不变')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('③ sampled 残留清理与 flow-review 注释按需口径', () => {
  // 回执豁免行不再引用 sampled（即便传入 sampled=true 也不输出抽查采样字样）
  const receipt = renderVerifyReceipt({
    change: 'c', baseline: 'a'.repeat(40), head: 'a'.repeat(40), gateSummary: 'g',
    review: { verdict: 'exempt', required: false, sampled: true }, traceCount: 0, patchMeta: null, generatedAt: '2026-01-01T00:00:00Z',
  })
  assert.ok(receipt.includes('- **独立评审**：豁免（按需独立评审：默认不要求）'), '回执豁免行按需口径')
  assert.ok(!receipt.includes('抽查采样'), '回执无抽样命中死分支输出')

  const flowSrc = readFileSync(join(ROOT, 'src', 'flow.js'), 'utf8')
  const paritySrc = readFileSync(join(ROOT, 'src', 'flow-parity.js'), 'utf8')
  const reviewSrc = readFileSync(join(ROOT, 'src', 'flow-review.js'), 'utf8')
  assert.ok(!flowSrc.includes('抽查采样命中'), 'flow.js 评审通过行 dead sampled 分支已清理')
  assert.ok(!paritySrc.includes('抽查采样命中'), 'flow-parity.js 回执豁免行 dead sampled 分支已清理')
  assert.ok(!reviewSrc.includes('漏报兜底：豁免面 1/4 抽查采样'), 'flow-review.js 顶部注释按需口径')
})
