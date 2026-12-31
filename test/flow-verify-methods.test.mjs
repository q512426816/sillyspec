/**
 * 2026-12-31-test-strategy-slimming：FR 验证方式（替代测试绑定）解析/校验/兼容最小单测
 *
 * 覆盖：
 *   ① verifyRequirementBindings：`## 验证方式` 逐 FR 行通过；缺行报错；`统一：`行覆盖缺失 FR；
 *      旧 `## 测试绑定` + 「不适用：理由」兼容通过；「（待填」仍拒收
 *   ② extractRequirementBindings：验证方式「自动化测试 test/…「…」」产 test-trace 锚；
 *      「无需独立验证」不产行；旧 `## 测试绑定` 仍解析
 *   ③ verifyThinDocsV3：新 `## 验证方式` 节通过校验（旧 `## 测试绑定` 同样通过）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyRequirementBindings, extractRequirementBindings, verifyThinDocsV3 } from '../src/flow-draft.js'

function makeChange() {
  const root = mkdtempSync(join(tmpdir(), 'vm-'))
  const changeDir = join(root, '.sillyspec', 'changes', 'c1')
  mkdirSync(changeDir, { recursive: true })
  return { root, changeDir }
}
function cleanup(fx) {
  try { rmSync(fx.root, { recursive: true, force: true }) } catch { /* Windows 句柄迟滞容忍 */ }
}

const FR_BODY = `# 需求规格

### FR-01: 甲
- 行为规定：系统 MUST 做甲。

### FR-02: 乙
- 行为规定：系统 MUST 做乙。
`

function reqWithBindings(sectionTitle, rows) {
  return `${FR_BODY}\n## ${sectionTitle}（每条 FR 至少一行）\n\n${rows.join('\n')}\n`
}

test('① verifyRequirementBindings：## 验证方式 逐 FR 行通过', () => {
  const fx = makeChange()
  try {
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      'FR-01: 自动化测试 test/a.test.mjs「甲」',
      'FR-02: 命令验证 sillyspec status --json',
    ]), 'utf8')
    const r = verifyRequirementBindings({ changeDir: fx.changeDir })
    assert.equal(r.applicable, true)
    assert.deepEqual(r.emptySlots, [], '两条 FR 均有验证方式行 → 无空槽')
  } finally { cleanup(fx) }
})

test('①b verifyRequirementBindings：缺行 → 空槽；统一：行可覆盖低风险 FR', () => {
  const fx = makeChange()
  try {
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      'FR-01: 自动化测试 test/a.test.mjs「甲」',
    ]), 'utf8')
    const r1 = verifyRequirementBindings({ changeDir: fx.changeDir })
    assert.ok(r1.emptySlots.some((s) => s.includes('FR-02')), '缺 FR-02 行 → 空槽报错')
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      'FR-01: 自动化测试 test/a.test.mjs「甲」',
      '统一：命令验证 node test/run-tests.mjs',
    ]), 'utf8')
    const r2 = verifyRequirementBindings({ changeDir: fx.changeDir })
    assert.deepEqual(r2.emptySlots, [], '统一：行覆盖未单独列出的低风险 FR')
  } finally { cleanup(fx) }
})

test('①c verifyRequirementBindings：旧 ## 测试绑定 + 不适用兼容；待填拒收', () => {
  const fx = makeChange()
  try {
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('测试绑定', [
      'FR-01: test/a.test.mjs「甲」',
      'FR-02: 不适用：纯文档同步',
    ]), 'utf8')
    assert.deepEqual(verifyRequirementBindings({ changeDir: fx.changeDir }).emptySlots, [], '旧测试绑定节 + 不适用 → 兼容通过')
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      'FR-01: （待填——写验证方式）',
      'FR-02: 无需独立验证：文档同步',
    ]), 'utf8')
    assert.ok(verifyRequirementBindings({ changeDir: fx.changeDir }).emptySlots.some((s) => s.includes('FR-01')), '（待填 仍拒收')
  } finally { cleanup(fx) }
})

test('② extractRequirementBindings：验证方式自动化测试行产锚；无需独立验证不产行', () => {
  const fx = makeChange()
  try {
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      'FR-01: 自动化测试 test/ownership.test.mjs「并发归属冲突」',
      'FR-02: 无需独立验证：仅同步说明文档',
    ]), 'utf8')
    const rows = extractRequirementBindings({ changeDir: fx.changeDir, change: 'c1' })
    assert.equal(rows.length, 1, '只有 FR-01 产行')
    assert.equal(rows[0].anchor, 'FR-01')
    assert.ok(rows[0].tests.some((t) => t.includes('test/ownership.test.mjs')), '测试路径锚捕获')
    assert.ok(rows[0].tests.some((t) => t.includes('并发归属冲突')), '用例锚捕获')

    // 旧 ## 测试绑定 节照旧可解析
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('测试绑定', [
      'FR-01: test/ownership.test.mjs「并发归属冲突」',
    ]), 'utf8')
    const rowsOld = extractRequirementBindings({ changeDir: fx.changeDir, change: 'c1' })
    assert.equal(rowsOld.length, 1, '旧测试绑定节仍解析')
    assert.equal(rowsOld[0].anchor, 'FR-01')
  } finally { cleanup(fx) }
})

test('③ verifyThinDocsV3：## 验证方式 新节通过校验（旧 ## 测试绑定 亦兼容）', () => {
  const fx = makeChange()
  try {
    writeFileSync(join(fx.changeDir, 'design.md'), `---
author: t
---
# 设计记录
## 做法概述
轻量改动。
## 风险自判
全部不相关：纯文档与校验语法改动
## 文件变更清单
| 操作 | 文件路径 | 说明 |
|---|---|---|
| 修改 | src/flow-draft.js | 验证方式解析 |
`, 'utf8')
    writeFileSync(join(fx.changeDir, 'tasks.md'), '# 任务\n\n- [ ] task-01: 改校验\n', 'utf8')
    writeFileSync(join(fx.changeDir, 'proposal.md'), '# 提案\n\n## 成功标准\n\n- 验证方式可用\n', 'utf8')
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      'FR-01: 自动化测试 test/a.test.mjs「甲」',
      'FR-02: 人工验收：检查文本文档',
    ]), 'utf8')
    const r1 = verifyThinDocsV3({ changeDir: fx.changeDir, ledger: null, specBaseline: null, effectiveRelevant: [] })
    assert.deepEqual(r1.violations, [], `verifyThinDocsV3 接受 ## 验证方式（实际：${JSON.stringify(r1.violations)}）`)

    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('测试绑定', [
      'FR-01: test/a.test.mjs「甲」',
      'FR-02: 不适用：纯文档',
    ]), 'utf8')
    const r2 = verifyThinDocsV3({ changeDir: fx.changeDir, ledger: null, specBaseline: null, effectiveRelevant: [] })
    assert.deepEqual(r2.violations, [], 'verifyThinDocsV3 兼容旧 ## 测试绑定')
  } finally { cleanup(fx) }
})
