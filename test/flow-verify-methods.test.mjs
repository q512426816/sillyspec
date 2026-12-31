/**
 * 2026-12-31-test-strategy-slimming：FR 验证方式（替代测试绑定）解析/校验/兼容最小单测
 * 2026-12-31-test-policy-consistency-fixes（P1-2）：共享/引用验证的测试锚传播与无依据引用拒收
 *
 * 覆盖：
 *   ① verifyRequirementBindings：`## 验证方式` 逐 FR 行通过；缺行报错；`统一：`行覆盖缺失 FR；
 *      旧 `## 测试绑定` + 「不适用：理由」兼容通过；「（待填」仍拒收
 *   ② extractRequirementBindings：验证方式「自动化测试 test/…「…」」产 test-trace 锚；
 *      「无需独立验证」不产行；旧 `## 测试绑定` 仍解析
 *   ③ verifyThinDocsV3：新 `## 验证方式` 节通过校验（旧 `## 测试绑定` 亦兼容）
 *   ④ 统一行传播：`统一：自动化测试 …` 的锚传播给无独立行的 FR（原缺陷：槽位过但 extract 零行）
 *   ⑤ 复用传播：`复用 FR-NN` 沿链传播目标锚（含链式 FR-03→FR-02→FR-01）
 *   ⑥ 循环引用：FR-01↔FR-02 互引无实际依据 → 三处校验门拒收、extract 零行（原缺陷：槽位仍通过）
 *   ⑦ 引用不存在：`复用 FR-09` → 拒收
 *   ⑧ 变更级引用：无「统一：」行 → 拒收；有 → 通过并传播
 *   ⑨ 非自动化验证（命令验证/人工验收）不产锚、校验通过（不伪造测试锚点）
 *   ⑩ 解析器单测：parseVerificationSection / resolveVerificationBasis
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyRequirementBindings, extractRequirementBindings, verifyThinDocsV3, parseVerificationSection, resolveVerificationBasis, verifyVerificationRows } from '../src/flow-draft.js'

function makeChange() {
  const root = mkdtempSync(join(tmpdir(), 'vm-'))
  const changeDir = join(root, '.sillyspec', 'changes', 'c1')
  mkdirSync(changeDir, { recursive: true })
  return { root, changeDir }
}
function cleanup(fx) {
  try { rmSync(fx.root, { recursive: true, force: true }) } catch { /* Windows 句柄迟滞容忍 */ }
}

function frBlock(n) {
  const ids = Array.from({ length: n }, (_, i) => `FR-${String(i + 1).padStart(2, '0')}`)
  return ids.map((id) => `### ${id}: 行为 ${id}\n- 行为规定：系统 MUST 做事 ${id}。\n`).join('\n')
}
function reqWithBindings(sectionTitle, rows, n = 2) {
  return `# 需求规格\n\n## 功能需求\n\n${frBlock(n)}\n## ${sectionTitle}（每条 FR 至少一行）\n\n${rows.join('\n')}\n`
}
function writeV3Design(changeDir) {
  writeFileSync(join(changeDir, 'design.md'), `---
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
  writeFileSync(join(changeDir, 'tasks.md'), '# 任务\n\n- [ ] task-01: 改校验\n', 'utf8')
  writeFileSync(join(changeDir, 'proposal.md'), '# 提案\n\n## 成功标准\n\n- 验证方式可用\n', 'utf8')
}
/** 三处校验门同判：返回 violations/emptySlots 合并文案 */
function allGates(changeDir) {
  const rb = verifyRequirementBindings({ changeDir })
  const v3 = verifyThinDocsV3({ changeDir, ledger: null, specBaseline: null, effectiveRelevant: [] })
  return { rb, v3, texts: [...rb.emptySlots, ...v3.violations] }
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
    writeV3Design(fx.changeDir)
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

test('④ 统一行传播：统一：自动化测试 的锚传播给无独立行的 FR（原缺陷：extract 零行）', () => {
  const fx = makeChange()
  try {
    writeV3Design(fx.changeDir)
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      '统一：自动化测试 test/auth.test.mjs「核验」',
    ]), 'utf8')
    const g = allGates(fx.changeDir)
    assert.deepEqual(g.texts, [], `三处校验门通过（实际：${JSON.stringify(g.texts)}）`)
    const rows = extractRequirementBindings({ changeDir: fx.changeDir, change: 'c1' })
    assert.deepEqual(rows.map((r) => r.anchor), ['FR-01', 'FR-02'], '统一行锚传播给两条 FR（修复前为零行）')
    for (const r of rows) assert.ok(r.tests.some((t) => t.includes('test/auth.test.mjs「核验」')), `${r.anchor} 携带统一行测试锚`)
  } finally { cleanup(fx) }
})

test('⑤ 复用传播：复用 FR-NN 沿链传播目标锚（FR-02→FR-01，FR-03→FR-02→FR-01）', () => {
  const fx = makeChange()
  try {
    writeV3Design(fx.changeDir)
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      'FR-01: 自动化测试 test/auth.test.mjs「核验」',
      'FR-02: 复用 FR-01',
      'FR-03: 共享 FR-02 验证结果',
    ], 3), 'utf8')
    const g = allGates(fx.changeDir)
    assert.deepEqual(g.texts, [], `引用链有实际依据 → 校验通过（实际：${JSON.stringify(g.texts)}）`)
    const rows = extractRequirementBindings({ changeDir: fx.changeDir, change: 'c1' })
    assert.deepEqual(rows.map((r) => r.anchor), ['FR-01', 'FR-02', 'FR-03'], '引用链全部传播目标锚（修复前只有 FR-01）')
    for (const r of rows) assert.ok(r.tests.some((t) => t.includes('test/auth.test.mjs')), `${r.anchor} 携带 FR-01 的测试锚`)
  } finally { cleanup(fx) }
})

test('⑥ 循环引用：FR-01↔FR-02 互引无实际依据 → 三处校验门拒收、extract 零行', () => {
  const fx = makeChange()
  try {
    writeV3Design(fx.changeDir)
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      'FR-01: 复用 FR-02',
      'FR-02: 复用 FR-01',
    ]), 'utf8')
    const g = allGates(fx.changeDir)
    assert.ok(g.texts.some((t) => /FR-01 验证方式循环引用（FR-01→FR-02→FR-01）/.test(t)), `verifyRequirementBindings/V3 拒收循环引用（实际：${JSON.stringify(g.texts)}）`)
    assert.ok(g.texts.some((t) => /FR-02 验证方式循环引用（FR-02→FR-01→FR-02）/.test(t)), '反向循环同样拒收')
    assert.deepEqual(extractRequirementBindings({ changeDir: fx.changeDir, change: 'c1' }), [], '循环引用不产任何 test-trace 行')
  } finally { cleanup(fx) }
})

test('⑦ 引用不存在：复用 FR-09 → 拒收', () => {
  const fx = makeChange()
  try {
    writeV3Design(fx.changeDir)
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      'FR-01: 命令验证 sillyspec status --json',
      'FR-02: 复用 FR-09',
    ]), 'utf8')
    const g = allGates(fx.changeDir)
    assert.ok(g.texts.some((t) => /FR-02 验证方式引用的 FR-09 不存在/.test(t)), `引用不存在的 FR 被拒收（实际：${JSON.stringify(g.texts)}）`)
  } finally { cleanup(fx) }
})

test('⑧ 变更级引用：无「统一：」行拒收；有则通过并传播锚', () => {
  const fx = makeChange()
  try {
    writeV3Design(fx.changeDir)
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      'FR-01: 命令验证 sillyspec status --json',
      'FR-02: 复用变更级验证',
    ]), 'utf8')
    const g1 = allGates(fx.changeDir)
    assert.ok(g1.texts.some((t) => /FR-02 验证方式引用变更级验证，但节内无「统一：/.test(t)), `无统一行的变更级引用被拒收（实际：${JSON.stringify(g1.texts)}）`)
    assert.ok(!g1.texts.some((t) => /循环引用|引用的 FR-/.test(t)), '变更级缺失不误报为循环/FR 缺失')
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      '统一：自动化测试 test/auth.test.mjs「核验」',
      'FR-01: 命令验证 sillyspec status --json',
      'FR-02: 复用变更级验证',
    ]), 'utf8')
    const g2 = allGates(fx.changeDir)
    assert.deepEqual(g2.texts, [], `有统一行 → 通过（实际：${JSON.stringify(g2.texts)}）`)
    const rows = extractRequirementBindings({ changeDir: fx.changeDir, change: 'c1' })
    assert.deepEqual(rows.map((r) => r.anchor), ['FR-02'], '仅变更级引用的 FR-02 传播统一行锚（FR-01 命令验证不产锚）')
  } finally { cleanup(fx) }
})

test('⑨ 非自动化验证不产锚：命令验证/行为实测/人工验收通过校验且 extract 零行', () => {
  const fx = makeChange()
  try {
    writeFileSync(join(fx.changeDir, 'requirements.md'), reqWithBindings('验证方式', [
      'FR-01: 命令验证 sillyspec status --json',
      'FR-02: 人工验收：检查弹窗布局',
      'FR-03: 行为实测，保存后列表显示最新数据',
    ], 3), 'utf8')
    assert.deepEqual(verifyRequirementBindings({ changeDir: fx.changeDir }).emptySlots, [], '非自动化验证手段通过校验')
    assert.deepEqual(extractRequirementBindings({ changeDir: fx.changeDir, change: 'c1' }), [], '不伪造测试锚点')
  } finally { cleanup(fx) }
})

test('⑩ 解析器：parseVerificationSection / resolveVerificationBasis 边界', () => {
  const text = reqWithBindings('验证方式', [
    '统一：自动化测试 test/a.test.mjs「甲」',
    'FR-01: 复用 FR-02',
    'FR-02: 自动化测试 test/b.test.mjs「乙」',
    'FR-03: 复用 FR-01',
  ], 3)
  const { present, rows, unified } = parseVerificationSection(text)
  assert.equal(present, true, '节在场')
  assert.equal(unified, '自动化测试 test/a.test.mjs「甲」', '统一行内容捕获')
  assert.equal(rows.get('FR-02'), '自动化测试 test/b.test.mjs「乙」', 'FR 行捕获')
  const frIds = ['FR-01', 'FR-02', 'FR-03']
  assert.deepEqual(resolveVerificationBasis('FR-03', rows, unified, frIds).refChain, ['FR-03', 'FR-01', 'FR-02'], '链式引用解析到实际依据 FR-02')
  assert.equal(resolveVerificationBasis('FR-03', rows, unified, frIds).basis, 'own')
  const cycle = parseVerificationSection(reqWithBindings('验证方式', ['FR-01: 复用 FR-02', 'FR-02: 共享 FR-01'], 2))
  assert.equal(resolveVerificationBasis('FR-01', cycle.rows, cycle.unified, ['FR-01', 'FR-02']).problem, 'cycle', '互引判 cycle')
  assert.equal(resolveVerificationBasis('FR-02', cycle.rows, cycle.unified, ['FR-01', 'FR-02']).problem, 'cycle')
  assert.deepEqual(verifyVerificationRows(['FR-01', 'FR-02'], cycle.rows, cycle.unified).map((x) => x.kind), ['cycle', 'cycle'], '校验器对两条互引 FR 各报一条 cycle')
  assert.deepEqual(verifyVerificationRows(['FR-01'], new Map([['FR-01', '']]), null).map((x) => x.kind), ['unanswered'], '空行报 unanswered')
  assert.deepEqual(verifyVerificationRows(['FR-01'], new Map(), null).map((x) => x.kind), ['missing'], '无行无统一行报 missing')
  // 自引
  const self = parseVerificationSection(reqWithBindings('验证方式', ['FR-01: 复用 FR-01', 'FR-02: 命令验证 x'], 2))
  assert.equal(resolveVerificationBasis('FR-01', self.rows, self.unified, ['FR-01', 'FR-02']).problem, 'cycle', '自引判 cycle')
})
