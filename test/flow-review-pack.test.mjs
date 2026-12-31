/**
 * flow-review-pack.test.mjs — 轻量评审任务书预消化材料包（2026-10-19-thin-review-material-pack）
 *
 * 覆盖验收面（FR-01~FR-04）：
 *   ① 解析基座：FR 标题/测试绑定行解析、冻结 patch 文件级摘要（±行数/hunk 数/rename/二进制容错）；
 *   ② 组装三态：两源齐备/部分可得/全缺 null + 体积帽截断注记 + 确定性（同输入同输出）；
 *   ③ 注入/零注入：packLines 注入形态与位置、缺省/空数组时渲染与现状逐字一致。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  parseFrBindingRows, parseFrozenPatchSummary, assembleReviewPack, buildFreezeAttribution, PACK_MAX_CHARS,
} from '../src/flow-review-pack.js'
import { renderReviewerTaskbook } from '../src/flow-review.js'

function makePackDir(requirementsText) {
  const root = mkdtempSync(join(tmpdir(), 'frpack-'))
  const changeDir = join(root, 'changes', 'c-x')
  mkdirSync(changeDir, { recursive: true })
  if (requirementsText !== null) writeFileSync(join(changeDir, 'requirements.md'), requirementsText)
  return { root, changeDir }
}

const REQ_TEXT = [
  '# 需求规格（Requirements）— c-x',
  '',
  '## 功能需求',
  '',
  '### FR-01: 任务书注入',
  '',
  '- 行为句必须注入。',
  '',
  '#### 场景：主路径',
  '',
  '### FR-02: 体积帽',
  '',
  '- 行为句必须截断。',
  '',
  '## 测试绑定（每条 FR 至少一行）',
  '',
  'FR-01: test/flow-review-pack.test.mjs「注入形态」',
  'FR-02: test/flow-review-pack.test.mjs「帽截断」',
  '',
].join('\n')

const PATCH_TEXT = [
  'diff --git a/src/one.js b/src/one.js',
  'index 111..222 100644',
  '--- a/src/one.js',
  '+++ b/src/one.js',
  '@@ -1,4 +1,5 @@',
  ' ctx',
  '-old1',
  '-old2',
  '+new1',
  '+new2',
  '+new3',
  ' ctx',
  '@@ -10,3 +11,3 @@',
  ' ctx',
  '-old3',
  '+new4',
  ' ctx',
  'diff --git a/renamed/old.md b/renamed/new.md',
  'similarity index 90%',
  'rename from renamed/old.md',
  'rename to renamed/new.md',
  '--- a/renamed/old.md',
  '+++ b/renamed/new.md',
  '@@ -2,2 +2,2 @@',
  ' ctx',
  '-x',
  '+y',
  'diff --git a/bin/logo.png b/bin/logo.png',
  'index 333..444 100644',
  'Binary files a/bin/logo.png and b/bin/logo.png differ',
  '',
].join('\n')

test('① 解析基座：FR 标题/绑定行解析（requirements.md 机械解析）', () => {
  const rows = parseFrBindingRows(REQ_TEXT)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].fr, 'FR-01')
  assert.equal(rows[0].title, '任务书注入')
  assert.equal(rows[0].binding, 'test/flow-review-pack.test.mjs「注入形态」')
  assert.equal(rows[1].fr, 'FR-02')
  assert.equal(rows[1].title, '体积帽')
  assert.equal(rows[1].binding, 'test/flow-review-pack.test.mjs「帽截断」')
  // 空文本 → 空数组
  assert.deepEqual(parseFrBindingRows(''), [])
  assert.deepEqual(parseFrBindingRows(null), [])
  // 无绑定节 → FR 行在场、绑定空串
  const noBind = parseFrBindingRows('# r\n\n### FR-01: t\n')
  assert.equal(noBind.length, 1)
  assert.equal(noBind[0].binding, '')
})

test('① 解析基座：冻结 patch 文件级摘要（±行数/hunk 数/rename/二进制容错）', () => {
  const files = parseFrozenPatchSummary(PATCH_TEXT)
  assert.equal(files.length, 3)
  assert.deepEqual(files[0], { path: 'src/one.js', plus: 4, minus: 3, hunks: 2 })
  assert.equal(files[1].path, 'renamed/new.md')
  assert.deepEqual([files[1].plus, files[1].minus, files[1].hunks], [1, 1, 1])
  assert.deepEqual(files[2], { path: 'bin/logo.png', plus: 0, minus: 0, hunks: 0 })
  // 空文本 → 空数组
  assert.deepEqual(parseFrozenPatchSummary(''), [])
  assert.deepEqual(parseFrozenPatchSummary(null), [])
  // 垃圾前缀容错：无 diff --git 头的杂行不产文件、不抛错
  assert.deepEqual(parseFrozenPatchSummary('random text\n+plus line\n'), [])
})

test('② 组装三态：两源齐备/部分可得/全缺 null', () => {
  const { root, changeDir } = makePackDir(REQ_TEXT)
  try {
    const full = assembleReviewPack({ changeDir, patchText: PATCH_TEXT })
    assert.ok(full && Array.isArray(full.lines) && full.lines.length > 0)
    assert.ok(full.lines[0].includes('【预消化材料包'))
    assert.ok(full.lines.some((l) => l.includes('FR-01: 任务书注入') && l.includes('「注入形态」')))
    assert.ok(full.lines.some((l) => l.includes('src/one.js（+4/-3，2 hunk）')))
    assert.ok(full.lines[full.lines.length - 1].includes('基准面'))
    assert.ok(full.lines[full.lines.length - 1].includes('cannot_verify'))

    // 部分可得：仅 requirements（patchText null——跨仓 JSON 冻结面形态，不读活 git 兜底）
    const frOnly = assembleReviewPack({ changeDir, patchText: null })
    assert.ok(frOnly.lines.some((l) => l.includes('FR-01:')))
    assert.ok(!frOnly.lines.some((l) => l.includes('文件级摘要')))

    // 部分可得：仅 patch（requirements 缺件）
    const r2 = makePackDir(null)
    try {
      const patchOnly = assembleReviewPack({ changeDir: r2.changeDir, patchText: PATCH_TEXT })
      assert.ok(patchOnly.lines.some((l) => l.includes('文件级摘要')))
      assert.ok(!patchOnly.lines.some((l) => l.includes('FR-01:')))
    } finally { rmSync(r2.root, { recursive: true, force: true }) }

    // 全缺 → null（零注入由调用方处理）
    const r3 = makePackDir(null)
    try {
      assert.equal(assembleReviewPack({ changeDir: r3.changeDir, patchText: null }), null)
      assert.equal(assembleReviewPack({ changeDir: r3.changeDir, patchText: '' }), null)
    } finally { rmSync(r3.root, { recursive: true, force: true }) }
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('② 体积帽：超限行级截断并注记，总长不超帽，确定性同输入同输出', () => {
  const many = []
  for (let i = 0; i < 400; i++) {
    many.push(`diff --git a/src/deep/dir${i}/file-with-long-name-${i}.js b/src/deep/dir${i}/file-with-long-name-${i}.js`)
    many.push('@@ -1,2 +1,2 @@')
    many.push('-a')
    many.push('+b')
  }
  const bigPatch = many.join('\n')
  const { root, changeDir } = makePackDir(REQ_TEXT)
  try {
    const p = assembleReviewPack({ changeDir, patchText: bigPatch })
    assert.ok(p.lines.join('\n').length <= PACK_MAX_CHARS)
    assert.equal(p.truncated, true)
    assert.ok(p.lines.some((l) => l.includes('截断')))
    // 基准面语义行恒为末行（截断不吞语义行）
    assert.ok(p.lines[p.lines.length - 1].includes('cannot_verify'))
    // 确定性：同输入同输出（FR-02 纯机械主张的测试锚）
    const q = assembleReviewPack({ changeDir, patchText: bigPatch })
    assert.deepEqual(p, q)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('③ 注入/零注入：packLines 注入形态与位置、缺省/空数组与现状逐字一致', () => {
  // 零注入三形态逐字一致（缺省/显式 null/空数组）——零回归锚
  const args = { change: 'c-x', changeDir: '/x/c-x' }
  const plain = renderReviewerTaskbook(args)
  assert.equal(plain, renderReviewerTaskbook({ ...args, packLines: null }))
  assert.equal(plain, renderReviewerTaskbook({ ...args, packLines: [] }))
  assert.ok(!plain.includes('预消化材料包'))

  const { root, changeDir } = makePackDir(REQ_TEXT)
  try {
    const pack = assembleReviewPack({ changeDir, patchText: PATCH_TEXT })
    const base = renderReviewerTaskbook({ change: 'c-x', changeDir })
    const withPack = renderReviewerTaskbook({ change: 'c-x', changeDir, packLines: pack.lines })
    // 位置：材料段之后、检查单之前（锚材料段头而非 patch 行——冻结形态三分支文案
    // 由 2026-10-19-thin-empty-face-cross-repo-freeze 按在场件切换，钉死单分支会误伤）
    const idxMaterial = withPack.indexOf('【材料（按需 Read')
    const idxPack = withPack.indexOf('【预消化材料包')
    const idxCheck = withPack.indexOf('【检查单')
    assert.ok(idxMaterial > -1 && idxPack > idxMaterial && idxCheck > idxPack)
    // FR 表与摘要行逐字在场 + 基准面语义行随段在场
    assert.ok(withPack.includes('FR-01: 任务书注入'))
    assert.ok(withPack.includes('src/one.js（+4/-3，2 hunk）'))
    assert.ok(withPack.includes('cannot_verify'))
    // 手术式插入证明：摘除注入块后与零注入产物逐字一致（NL 常量防 shell 转义吃反斜杠）
    const NL = String.fromCharCode(10)
    assert.equal(withPack.replace(NL + NL + pack.lines.join(NL), ''), base)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('④ 派发纪律：任务书头部行在场 + flow.js 横幅句原样复制（FR-01）', () => {
  const book = renderReviewerTaskbook({ change: 'c-x', changeDir: '/x/c-x' })
  assert.match(book, /派发纪律：本任务书原样复制给干净上下文子代理——检查单\/材料包生产权在 CLI，勿自行改写、增删或缩编/)
  const lines = book.split(String.fromCharCode(10))
  const idxSep = lines.findIndex((l) => l.startsWith('══════'))
  const idxRule = lines.findIndex((l) => l.includes('派发纪律'))
  const idxRole = lines.findIndex((l) => l.startsWith('【角色】'))
  assert.ok(idxSep > -1 && idxRule === idxSep + 1 && idxRole > idxRule, '纪律行位于分隔线后、角色前')
  // 横幅句（静态源断言——flow done 打印通道）
  const flowSrc = readFileSync(new URL('../src/flow.js', import.meta.url), 'utf8')
  assert.ok(flowSrc.includes('任务书原样复制给子代理'), '横幅含原样复制指令')
  assert.ok(!flowSrc.includes('起一个干净上下文的子代理执行后重跑本命令'), '旧横幅句已替换')
})

test('⑤ 归属切分：三分类注入形态 + 声明外抽查标注 + 他侧归因 owner（FR-02）', () => {
  const { root, changeDir } = makePackDir(REQ_TEXT)
  try {
    const attribution = {
      declaredIn: ['src/a.js', 'test/a.test.mjs'],
      declaredOut: ['backend/app/core/config.py', 'backend/app/modules/translate/README.md'],
      foreign: [{ file: 'src/foreign.js', owners: ['2026-10-19-other-change'] }],
    }
    const pack = assembleReviewPack({ changeDir, patchText: PATCH_TEXT, attribution })
    const text = pack.lines.join(String.fromCharCode(10))
    assert.ok(text.includes('冻结面归属切分'), '归属切分子段在场')
    assert.ok(text.includes('声明内（design 变更清单 ∩ 冻结面，2 文件）：src/a.js、test/a.test.mjs'), '声明内行')
    assert.ok(text.includes('声明外（冻结面−声明清单，2 文件——共享仓并行混入/生成物候选，抽查即可勿逐文件 git 考古）：backend/app/core/config.py、backend/app/modules/translate/README.md'), '声明外行含抽查标注')
    assert.ok(text.includes('他侧归因（提交/声明归属其他变更，1 文件）：src/foreign.js←2026-10-19-other-change'), '他侧归因带 owner')
    // 声明面完整：零计数不静默隐藏子段
    const empty = assembleReviewPack({ changeDir, patchText: PATCH_TEXT, attribution: { declaredIn: [], declaredOut: [], foreign: [] } })
    const et = empty.lines.join(String.fromCharCode(10))
    assert.ok(et.includes('声明内（design 变更清单 ∩ 冻结面，0 文件）：（无）'), '零计数照常渲染')
    assert.ok(et.includes('声明外（冻结面−声明清单，0 文件'), '声明外零计数照常渲染')
    assert.ok(et.includes('他侧归因（提交/声明归属其他变更，0 文件）：（无）'), '他侧归因零计数照常渲染')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('⑥ fail-soft 与归属集合运算：缺席/非法零注入、FR 表与摘要不受影响；声明内外集合正确（FR-03）', () => {
  const { root, changeDir } = makePackDir(REQ_TEXT)
  try {
    // 缺席/非法形态 → 归属子段零注入，其余子段不受影响
    const noAttr = assembleReviewPack({ changeDir, patchText: PATCH_TEXT })
    const t = noAttr.lines.join(String.fromCharCode(10))
    assert.ok(!t.includes('冻结面归属切分'), '未传 attribution → 零注入')
    assert.ok(t.includes('FR↔测试绑定表') && t.includes('冻结 patch 文件级摘要'), 'FR 表/摘要不受影响')
    const bad = assembleReviewPack({ changeDir, patchText: PATCH_TEXT, attribution: 'oops' })
    assert.ok(!bad.lines.join(String.fromCharCode(10)).includes('冻结面归属切分'), '非法形态 fail-soft 零注入')
    // 集合运算：路径归一（反斜杠/./）+ 去重 + 他侧归因排除 + 声明外
    const BS = String.fromCharCode(92)
    const attr = buildFreezeAttribution({
      declaredFiles: [`src${BS}a.js`, './test/a.test.mjs', 'src/not-frozen.js'],
      freezeFiles: ['src/a.js', `src${BS}a.js`, 'test/a.test.mjs', 'src/b.js', 'src/foreign.js'],
      foreign: [{ file: 'src/foreign.js', owners: ['2026-10-19-other'] }],
    })
    assert.deepEqual(attr.declaredIn, ['src/a.js', 'test/a.test.mjs'], '声明内（去重+归一）')
    assert.deepEqual(attr.declaredOut, ['src/b.js'], '声明外（排除他侧归因）')
    assert.deepEqual(attr.foreign, [{ file: 'src/foreign.js', owners: ['2026-10-19-other'] }], '他侧归因原样')
    // 帽不变：大 patch + 大归属列表仍 ≤ 12000 且截断注记在场
    const many = Array.from({ length: 400 }, (_, i) => `src/f${i}.js`)
    const bigPatch = many.map((f) => `diff --git a/${f} b/${f}${String.fromCharCode(10)}@@ -1 +1 @@${String.fromCharCode(10)}-a${String.fromCharCode(10)}+b`).join(String.fromCharCode(10))
    const big = assembleReviewPack({ changeDir, patchText: bigPatch, attribution: { declaredIn: many, declaredOut: many, foreign: [] } })
    assert.ok(big.lines.join(String.fromCharCode(10)).length <= PACK_MAX_CHARS, '帽内')
    assert.equal(big.truncated, true, '超限截断')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

// ── 交付边界原始需求直采（2026-12-14-delivery-boundary-review task-05 / FR-04 / D-008@v2、D-010@v1）──
test('extractFlowOriginalInput：flow-state.input 原文；独立于 assembleReviewPack 空包返回 null；缺源显式 reason', async () => {
  const { extractFlowOriginalInput } = await import('../src/flow-review-pack.js')
  const root = mkdtempSync(join(tmpdir(), 'frpack-orig-'))
  try {
    const changeDir = join(root, 'changes', 'c-orig')
    mkdirSync(changeDir, { recursive: true })
    // 无 flow-state.yaml（且无 requirements/patch → assembleReviewPack 返回 null）
    assert.equal(assembleReviewPack({ changeDir, patchText: null }), null, '空包返回 null')
    const miss = extractFlowOriginalInput(changeDir)
    assert.equal(miss.available, false); assert.ok(miss.text === '' && /无 input 原文/.test(miss.reason), '缺源 available:false + reason')
    // 写 flow-state.yaml input（多行完整块）
    const rawInput = '交付边界原始需求第一行：动机\n成功标准：\n- 多目标须主动提拆分\n- 缺源须显式告警'
    writeFileSync(join(changeDir, 'flow-state.yaml'), `change: c-orig\ninput: |\n${rawInput.split('\n').map((l) => '  ' + l).join('\n')}\n`)
    const got = extractFlowOriginalInput(changeDir)
    assert.equal(got.available, true, '有 input 原文 → available:true（不被 assembleReviewPack 的 null 丢弃）')
    assert.ok(got.text.includes('多目标须主动提拆分') && got.text.includes('缺源须显式告警'), '多行原文完整保留（非仅首行）')
    assert.ok(/来源通道未核验/.test(got.reason), '来源通道未核验标注（D-010 ③）')
    // 空 input → 缺源
    writeFileSync(join(changeDir, 'flow-state.yaml'), 'change: c-orig\ninput: ""\n')
    assert.equal(extractFlowOriginalInput(changeDir).available, false, '空 input → 缺源')
    assert.equal(extractFlowOriginalInput(null).available, false, 'changeDir 缺失 → 缺源')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('L1/L2 任务书渲染用户原始需求输入段与交付范围完整性必查项；缺源显式告警禁止假装通过', async () => {
  const { renderQuickReviewTaskbook } = await import('../src/flow-review.js')
  const root = mkdtempSync(join(tmpdir(), 'frpack-tb-'))
  try {
    const changeDir = join(root, 'changes', 'c-tb'); mkdirSync(changeDir, { recursive: true })
    const orig = { available: true, text: '用户的原始需求全文：要做 A 和 B 两个独立目标', reason: 'flow-state.input（来源通道未核验）' }
    const l2 = renderReviewerTaskbook({ change: 'c-tb', changeDir, originalInput: orig })
    assert.ok(l2.includes('【用户原始需求输入') && l2.includes('用户的原始需求全文：要做 A 和 B 两个独立目标'), 'L2 任务书含原始需求原文')
    assert.ok(l2.includes('交付范围完整性') && l2.includes('gap/cannot_verify'), 'L2 含交付范围完整性必查项')
    const l1 = renderQuickReviewTaskbook({ change: 'c-tb', changeDir, originalInput: orig })
    assert.ok(l1.includes('【用户原始需求输入') && l1.includes('用户的原始需求全文'), 'L1 任务书含原始需求原文')
    assert.ok(l1.includes('交付范围完整性') && l1.includes('cannot_verify'), 'L1 含交付范围完整性必查项')
    // 2026-12-30-cli-tick-hint-and-review-prompt-slim FR-02：任务书按拆分/延期信号三态裁剪——
    // 本例原始输入含「独立目标」拆分信号、无延期信号 → 保留 MASTER 防误触发细则、省略延期绕过细则
    // （三态完整矩阵见 test/review-taskbook-scope-slim.test.mjs）。
    assert.ok(l2.includes('MASTER 防误触发'), 'L2 含拆分信号对应 MASTER 防误触发细则')
    assert.ok(l1.includes('MASTER 防误触发'), 'L1 含拆分信号对应 MASTER 防误触发细则')
    assert.ok(!l2.includes('延期绕过') && !l1.includes('延期绕过'), '无延期信号时 L1/L2 省略延期绕过细则')
    // 缺源：显式告警（两种任务书都含，且不被吞）
    const miss = { available: false, text: '', reason: 'flow-state.yaml 无 input 原文' }
    const l2m = renderReviewerTaskbook({ change: 'c-tb', changeDir, originalInput: miss })
    const l1m = renderQuickReviewTaskbook({ change: 'c-tb', changeDir, originalInput: miss })
    assert.ok(l2m.includes('⚠️ 原始来源缺失') && l2m.includes('禁止假装通过') && l2m.includes('cannot_verify'), 'L2 缺源显式告警')
    assert.ok(l1m.includes('⚠️ 原始来源缺失') && l1m.includes('禁止假装通过') && l1m.includes('cannot_verify'), 'L1 缺源显式告警')
    // 未传 originalInput（既有调用方）→ 也按缺源显式告警（默认不放行）
    const l2d = renderReviewerTaskbook({ change: 'c-tb', changeDir })
    assert.ok(l2d.includes('⚠️ 原始来源缺失'), '未传入参默认缺源告警')
  } finally { rmSync(root, { recursive: true, force: true }) }
})
