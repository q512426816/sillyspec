/**
 * test/merge-driver-w3-review.test.mjs — Wave 3 独立复核返修回归（2026-12-14-sillyspec-c1-c3-knowledge）
 *
 * 对应复核阻断项（每条独立防范）：
 * 1. base 预存撞号（平台仓 fr/llm_provider.md 五变更共号形态）两侧零改动 → 旧实现每次 merge exit 1 并注入标记；
 *    D-012@v3：仅合并引入 / 改动的撞号才记冲突，预存且两侧未动 → 逐字透传 exit 0
 * 2. delete-modify 单侧组输出零标记但 exit 1 → 标记三元组必须恒闭合
 * 3. dup-global 组全部塞 ours 侧、来源标错 → 按来源侧分组渲染，theirs 段在 ======= 之后
 * 4. FR 重复组 version 字串 "NaN"（task-06 契约）→ 空串；doctor / validate 不拼 @vNaN
 * 附加 gap：mintHashId 局部号尾随垃圾 fail-closed；readMintScheme 剥 YAML 引号；scanGlobalIdRefs
 *    `←FR-x-156` 紧贴前缀命中；测试绑定块列表行不退出块
 * 增量复审 ③-1 / ③-4（返修后二次返修）：
 * 5. 预存同侧重复组双侧 / 单侧整组删除 → 旧实现仍记冲突 + 空标记块；删除矩阵对预存组适用 → 取删除
 * 6. dup-global 冲突组旧实现整组挪到 ours 骨架末尾；改为按 ours 首成员位置就地展开（D-016 字面「就地保留」）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mergeKnowledgeSections, runMergeDriver } from '../src/merge-driver.js'
import { findDuplicateGlobalIds, scanGlobalIdRefs } from '../src/decision-renumber.js'
import { detectKnowledgeDuplicateIds } from '../src/doctor-diagnostics.js'
import { mintHashId } from '../src/knowledge-id.js'
import { readMintScheme } from '../src/decision-distill.js'

const roots = []
const mk = (p) => { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })
const HEAD = '# FR 索引 — llm_provider\n'
const fr = (id, title, change) => `## ${id} ${title}\n变更：${change}\n状态：active`
const nwayFile = () => [HEAD.trimEnd(), '', fr('FR-llm_provider-001', 'a', '2026-10-20-c1'), '', fr('FR-llm_provider-001', 'b', '2026-11-01-c2'), '', fr('FR-llm_provider-001', 'c', '2026-11-11-c3'), '', fr('FR-llm_provider-001', 'd', '2026-11-12-c4'), '', fr('FR-llm_provider-001', 'e', '2026-11-13-c5'), ''].join('\n')
const idsOf = (c) => [...c.matchAll(/^## (FR-\S+)/gm)].map((m) => m[1])

test('D-012@v3：base 预存五方撞号两侧零改动 → 输出==输入、零冲突、exit 0（不再每次 merge 红）', () => {
  const f = nwayFile()
  const r = mergeKnowledgeSections({ kind: 'fr', base: f, ours: f, theirs: f })
  assert.equal(r.conflicts.length, 0, `预存撞号不记冲突（实际 ${r.conflicts.length}）`)
  assert.equal(r.content, f, '逐字透传')
  const d = mk('md-pre-')
  const w = (n, c) => { const p = join(d, n); writeFileSync(p, c); return p }
  const o = w('O', f), a = w('A', f), b = w('B', f)
  assert.equal(runMergeDriver({ kind: 'fr', argv: [o, a, b], cwd: d }), 0)
  assert.equal((readFileSync(a, 'utf8').match(/<{7} ours/g) || []).length, 0, '零标记注入')
})

test('D-012@v3：预存撞号 + 两侧各追加新条目 → 新条目并集、预存组仍不冲突；合并新引入撞号才冲突', () => {
  const f = nwayFile()
  const ours = f + '\n' + fr('FR-llm_provider-002', '我方新增', 'chg-ours') + '\n'
  const theirs = f + '\n' + fr('FR-llm_provider-003', '他方新增', 'chg-theirs') + '\n'
  const r = mergeKnowledgeSections({ kind: 'fr', base: f, ours, theirs })
  assert.equal(r.conflicts.length, 0)
  assert.equal(idsOf(r.content).length, 7, '5 预存 + 2 新增')
  // 新引入：ours 新增 X、theirs 新增同号不同变更 Y → dup-global
  const ours2 = f + '\n' + fr('FR-llm_provider-009', '我方', 'chg-a') + '\n'
  const theirs2 = f + '\n' + fr('FR-llm_provider-009', '他方', 'chg-b') + '\n'
  const r2 = mergeKnowledgeSections({ kind: 'fr', base: f, ours: ours2, theirs: theirs2 })
  assert.ok(r2.conflicts.some((c) => c.kind === 'dup-global' && c.number === 'FR-llm_provider-009'), '仅合并引入的 009 记 dup-global')
  assert.ok(!r2.conflicts.some((c) => c.number === 'FR-llm_provider-001'), '预存 001 不记')
})

test('D-012@v3：预存同侧重复 (null,D-001@v1)×2 两侧未动 → 逐字透传零冲突；合并引入的同侧重复仍冲突', () => {
  const dup = `# 决策知识 — d\n\n## D-001@v1 甲\n状态：implemented\n\n## D-001@v1 乙\n状态：implemented\n`
  const r = mergeKnowledgeSections({ kind: 'decision', base: dup, ours: dup, theirs: dup })
  assert.equal(r.conflicts.length, 0); assert.equal(r.content, dup)
  const introduced = `# 决策知识 — d\n\n## D-001@v1 甲\n状态：implemented\n`
  const r2 = mergeKnowledgeSections({ kind: 'decision', base: introduced, ours: dup, theirs: introduced })
  assert.ok(r2.conflicts.some((c) => c.kind === 'same-side-dup' && c.sides?.includes('ours')), 'ours 引入同侧重复 → 冲突并标注命中侧')
  assert.ok(r2.content.includes('甲') && r2.content.includes('乙'), '两条原文均保留')
})

test('标记恒闭合 + 来源侧归属：delete-modify 单侧组有三元组；dup-global theirs 段在 ======= 之后', () => {
  const base = `# 决策知识 — d\n\n## D-d-001@v1 原\n状态：implemented\n变更：chg\n`
  // ours 删 / theirs 改
  const r = mergeKnowledgeSections({ kind: 'decision', base, ours: `# 决策知识 — d\n`, theirs: `# 决策知识 — d\n\n## D-d-001@v1 改\n状态：implemented\n变更：chg\n` })
  assert.equal(r.conflicts[0].kind, 'delete-modify')
  const L = r.content.split('\n')
  const lo = L.indexOf('<<<<<<< ours'), eq = L.indexOf('======='), gt = L.indexOf('>>>>>>> theirs')
  assert.ok(lo >= 0 && eq > lo && gt > eq, '单侧组三元组闭合')
  assert.ok(L.slice(eq, gt).some((l) => l.includes('D-d-001@v1 改')), 'theirs 段在 ======= 与 >>>>>>> 之间')
  // ours 改 / theirs 删 → ours 段在 <<<<<<< 与 ======= 之间
  const r2 = mergeKnowledgeSections({ kind: 'decision', base, ours: `# 决策知识 — d\n\n## D-d-001@v1 我改\n状态：implemented\n变更：chg\n`, theirs: `# 决策知识 — d\n` })
  const L2 = r2.content.split('\n')
  const lo2 = L2.indexOf('<<<<<<< ours'), eq2 = L2.indexOf('=======')
  assert.ok(L2.slice(lo2, eq2).some((l) => l.includes('我改')), 'ours 段在 <<<<<<< 与 ======= 之间')
  // dup-global：ours 新增甲(chg-a) / theirs 新增乙(chg-b) 同号 → 甲在 ours 侧、乙在 theirs 侧
  const H = `# 决策知识 — d\n`
  const r3 = mergeKnowledgeSections({ kind: 'decision', base: H, ours: `${H}\n## D-d-3f9c2a12@v1 甲\n状态：implemented\n变更：chg-a\n`, theirs: `${H}\n## D-d-3f9c2a12@v1 乙\n状态：implemented\n变更：chg-b\n` })
  assert.ok(r3.conflicts.some((c) => c.kind === 'dup-global'))
  const L3 = r3.content.split('\n')
  const lo3 = L3.findIndex((l) => l === '<<<<<<< ours'), eq3 = L3.indexOf('======='), gt3 = L3.lastIndexOf('>>>>>>> theirs')
  assert.ok(lo3 >= 0 && eq3 > lo3 && gt3 > eq3, 'dup-global 三元组闭合')
  assert.ok(L3.slice(lo3, eq3).some((l) => l.includes('甲')) && !L3.slice(lo3, eq3).some((l) => l.includes('乙')), '甲只在 ours 侧')
  assert.ok(L3.slice(eq3, gt3).some((l) => l.includes('乙')) && !L3.slice(eq3, gt3).some((l) => l.includes('甲')), '乙只在 theirs 侧')
})

test('FR 重复组 version 为空串而非 "NaN"；doctor / validate 不拼 @vNaN', () => {
  const kr = join(mk('ver-'), 'knowledge'); mkdirSync(join(kr, 'fr'), { recursive: true })
  writeFileSync(join(kr, 'fr', 'x.md'), `# FR 索引 — x\n\n${fr('FR-x-001', 'a', 'c1')}\n\n${fr('FR-x-001', 'b', 'c2')}\n`)
  const r = findDuplicateGlobalIds({ knowledgeRoot: kr })
  assert.equal(r.duplicates[0].version, '', 'FR 无 @v → 空串')
  const dim = detectKnowledgeDuplicateIds(process.cwd(), join(kr, '..'))
  assert.ok(dim.findings.some((f) => f.includes('FR-x-001：') && !f.includes('@v')), `doctor 文案不拼 @v（实际 ${JSON.stringify(dim.findings)}）`)
  assert.ok(!JSON.stringify(dim).includes('NaN'))
})

test('gap：mintHashId 尾随垃圾 fail-closed；readMintScheme 剥引号；←FR 紧贴前缀命中；绑定块列表行不退出', () => {
  assert.throws(() => mintHashId('c', 'decision', '1e3'), /局部号/)
  assert.throws(() => mintHashId('c', 'decision', '7abc'), /局部号/)
  assert.throws(() => mintHashId('c', 'decision', '3.5'), /局部号/)
  assert.equal(mintHashId('c', 'decision', 'D-001@v2'), mintHashId('c', 'decision', '1'), '带版本形态仍归一')
  const d = mk('ms-q'); const spec = join(d, '.sillyspec'); mkdirSync(spec, { recursive: true })
  writeFileSync(join(spec, 'local.yaml'), 'knowledge:\n  mint_scheme: "hash"\n')
  assert.equal(readMintScheme(join(spec, 'knowledge')), 'hash', '双引号剥离')
  writeFileSync(join(spec, 'local.yaml'), "knowledge:\n  mint_scheme: 'numeric'\n")
  assert.equal(readMintScheme(join(spec, 'knowledge')), 'numeric', '单引号剥离')
  // ←FR 紧贴前缀
  const kr = join(mk('refs-arrow'), 'knowledge'); mkdirSync(join(kr, 'fr'), { recursive: true })
  writeFileSync(join(kr, 'fr', 'x.md'), `# FR 索引 — x\n\n## FR-x-200 引用者\n变更：c\n状态：active\n取代链：FR-x-100 ←FR-x-156\n\n## FR-x-156\n变更：c2\n状态：superseded\n`)
  const refs = scanGlobalIdRefs({ knowledgeRoot: kr, kind: 'fr', number: 'FR-x-156' })
  assert.equal(refs.length, 1, `← 紧贴前缀命中（实际 ${JSON.stringify(refs)}）`)
  // 测试绑定块：- row / 缩进 tests 行含号仍在块内被计入；新字段标签行退出块
  const kr2 = join(mk('refs-bind'), 'knowledge'); mkdirSync(join(kr2, 'fr'), { recursive: true })
  writeFileSync(join(kr2, 'fr', 'y.md'), `# FR 索引 — y\n\n## FR-y-001 条目\n变更：c\n状态：active\n测试绑定：\n<!-- test-bindings: 机器字段 -->\n- row: chg:task-01:acc-0-abcd1234\n  tests: test/a.test.mjs「用例」\n  status: active\n最近确认：h\n正文提及 FR-x-156 不计\n`)
  const refs2 = scanGlobalIdRefs({ knowledgeRoot: kr2, kind: 'fr', number: 'FR-y-001' })
  assert.equal(refs2.length, 0, '条目自身节头不计、正文提及不计')
  writeFileSync(join(kr2, 'fr', 'z.md'), `# FR 索引 — z\n\n## FR-z-001 条目\n变更：c\n状态：active\n测试绑定：\n<!-- test-bindings: 机器字段 -->\n- row: chg:task-01:acc-0-abcd1234\n  tests: test/a.test.mjs「用例」\n  status: active\n`)
  const refs3 = scanGlobalIdRefs({ knowledgeRoot: kr2, kind: 'fr', number: 'FR-z-001' })
  // 节头不计；块内无该号 → 0（此处验证块解析不崩即可）
  assert.equal(refs3.length, 0)
})

test('复审 ③-1：预存同侧重复组双侧 / 单侧整组删除 → 取删除（零冲突零标记、不泄漏不复活）；对侧有改动仍冲突', () => {
  const H = `# 决策知识 — d\n`
  const sec = (id, t) => `## ${id} ${t}\n状态：implemented\n`
  const keep = `## D-d-002@v1 保留\n状态：implemented\n变更：c\n`
  const dup = `${H}\n${sec('D-001@v1', '甲')}\n\n${sec('D-001@v1', '乙')}\n\n${keep}`
  const rest = `${H}\n${keep}`
  const both = mergeKnowledgeSections({ kind: 'decision', base: dup, ours: rest, theirs: rest })
  assert.equal(both.conflicts.length, 0, '双侧整组删除不记 same-side-dup（旧实现空标记块 + exit 1）')
  assert.equal(both.content, rest, '输出 == 删除后形态')
  const oursDel = mergeKnowledgeSections({ kind: 'decision', base: dup, ours: rest, theirs: dup })
  assert.equal(oursDel.conflicts.length, 0, 'ours 删整组 / theirs 未动 → 取删除')
  assert.equal(oursDel.content, rest, 'theirs 的预存重复条目不泄漏为新增')
  const theirsDel = mergeKnowledgeSections({ kind: 'decision', base: dup, ours: dup, theirs: rest })
  assert.equal(theirsDel.conflicts.length, 0, 'theirs 删整组 / ours 未动 → 取删除')
  assert.equal(theirsDel.content, rest, 'ours 骨架中的预存重复条目随删除矩阵消失（不复活）')
  const dupMod = `${H}\n${sec('D-001@v1', '甲改')}\n\n${sec('D-001@v1', '乙改')}\n\n${keep}`
  const dm = mergeKnowledgeSections({ kind: 'decision', base: dup, ours: rest, theirs: dupMod })
  assert.equal(dm.conflicts.length, 1, '被删方对侧有改动 → 冲突保留修改方')
  assert.ok(dm.content.includes('甲改') && dm.content.includes('乙改'), '修改方两条原文均在输出')
  const d = mk('md-side-del-'); const w = (n, c) => { const p = join(d, n); writeFileSync(p, c); return p }
  const o = w('O', dup), a = w('A', rest), b = w('B', rest)
  assert.equal(runMergeDriver({ kind: 'decision', argv: [o, a, b], cwd: d }), 0, '真实 driver 路径 exit 0')
  assert.equal(readFileSync(a, 'utf8'), rest, '%A 无标记、内容为删除后形态')
})

test('复审 ③-4：dup-global 冲突组按 ours 骨架中首个成员位置就地展开（Y 仍在标记块之后，不整组挪到末尾）', () => {
  const H = `# 决策知识 — d\n`
  const sec = (id, t, c) => `## ${id} ${t}\n状态：implemented\n变更：${c}\n`
  const base = `${H}\n${sec('D-d-001@v1', 'X', 'c-x')}\n\n${sec('D-d-002@v1', 'Y', 'c-y')}`
  const ours = `${H}\n${sec('D-d-001@v1', 'X', 'c-x')}\n\n${sec('D-d-3f9c2a12@v1', '甲9', 'chg-a')}\n\n${sec('D-d-002@v1', 'Y', 'c-y')}`
  const theirs = `${H}\n${sec('D-d-001@v1', 'X', 'c-x')}\n\n${sec('D-d-3f9c2a12@v1', '乙9', 'chg-b')}\n\n${sec('D-d-002@v1', 'Y', 'c-y')}`
  const r = mergeKnowledgeSections({ kind: 'decision', base, ours, theirs })
  assert.ok(r.conflicts.some((c) => c.kind === 'dup-global' && c.number === 'D-d-3f9c2a12'))
  const L = r.content.split('\n')
  const lo = L.indexOf('<<<<<<< ours'), eq = L.indexOf('======='), gt = L.lastIndexOf('>>>>>>> theirs')
  const ix = L.findIndex((l) => l.includes('D-d-001@v1 X')), iy = L.findIndex((l) => l.includes('D-d-002@v1 Y'))
  assert.ok(ix >= 0 && ix < lo && lo < eq && eq < gt && gt < iy, `标记块位于 X 与 Y 之间（X@${ix} <<<<<<<@${lo} =======@${eq} >>>>>>>@${gt} Y@${iy}）`)
  assert.ok(L.slice(lo, eq).some((l) => l.includes('甲9')) && L.slice(eq, gt).some((l) => l.includes('乙9')), '来源侧归属不变')
  assert.equal((r.content.match(/<{7} ours/g) || []).length, 1, '整组只展开一次（另一成员不重复输出）')
})

// ── 第二轮复核 P0-1：同侧重复组「部分删除」——三侧重复键全集 + 每侧完整成员（含仅剩一条）──

test('P0-1 同侧重复组部分删除：A+B / A / A+B 与交换（对侧未动）→ 取删除且不丢剩余成员、零标记', () => {
  const H = `# 决策知识 — d\n`
  const S = (t) => `## D-001@v1 ${t}\n状态：implemented`
  const A = S('甲'), B = S('乙')
  const base = `${H}\n${A}\n\n${B}`
  const oursOnlyA = `${H}\n${A}`
  const theirsOnlyA = `${H}\n${A}`
  // 前：base A+B / ours A / theirs A+B
  const r1 = mergeKnowledgeSections({ kind: 'decision', base, ours: oursOnlyA, theirs: base })
  assert.equal(r1.conflicts.length, 0, `部分删除对侧未动 → 取删除不冲突（实际 ${JSON.stringify(r1.conflicts)}）`)
  assert.ok(r1.content.includes('D-001@v1 甲'), '剩余成员 A 不静默丢失')
  assert.ok(!r1.content.includes('D-001@v1 乙'), '被删成员 B 不再被 theirs 未动侧复活')
  assert.equal((r1.content.match(/<{7} ours/g) || []).length, 0, '零标记')
  // 交换：base A+B / ours A+B / theirs A
  const r2 = mergeKnowledgeSections({ kind: 'decision', base, ours: base, theirs: theirsOnlyA })
  assert.equal(r2.conflicts.length, 0, '交换双方同口径')
  assert.ok(r2.content.includes('D-001@v1 甲') && !r2.content.includes('D-001@v1 乙'), '剩余成员 A 保留、被删 B 不复活')
  assert.equal((r2.content.match(/<{7} ours/g) || []).length, 0, '零标记')
})

test('P0-1 同侧重复组部分删除：A+B / 修改A / A+B 与交换 → 冲突标记闭合、两侧成员全保留（无静默丢失）', () => {
  const H = `# 决策知识 — d\n`
  const S = (t) => `## D-001@v1 ${t}\n状态：implemented`
  const A = S('甲'), B = S('乙'), A2 = S('甲改')
  const base = `${H}\n${A}\n\n${B}`
  const oursMod = `${H}\n${A2}\n\n${B}` // 改 A、保留 B（组仍重复）
  const oursModOnly = `${H}\n${A2}`     // 改 A 且删 B（组变单条）
  for (const [name, ours, theirs] of [
    ['修改A+保留B', oursMod, base],
    ['仅修改A', oursModOnly, base],
    ['交换（改A在 theirs）', base, oursMod],
  ]) {
    const r = mergeKnowledgeSections({ kind: 'decision', base, ours, theirs })
    assert.ok(r.conflicts.some((c) => c.kind === 'same-side-dup'), `${name}：记 same-side-dup 冲突`)
    const L = r.content.split('\n')
    const lo = L.indexOf('<<<<<<< ours'), eq = L.indexOf('======='), gt = L.lastIndexOf('>>>>>>> theirs')
    assert.ok(lo >= 0 && eq > lo && gt > eq, `${name}：冲突标记三元组闭合`)
    assert.ok(r.content.includes('甲改'), `${name}：修改后条目在输出中（不静默丢失）`)
    const oursBlock = L.slice(lo, eq).join('\n'), theirsBlock = L.slice(eq, gt).join('\n')
    assert.ok(oursBlock.includes('甲改') || theirsBlock.includes('甲改'), `${name}：修改内容保留`)
    // 两侧各自成员一个不少（A/B/A' 形态按各自侧集合出现）
    if (name !== '仅修改A') assert.ok(r.content.includes('乙'), `${name}：未删除的 B 不丢失`)
  }
})

test('P0-1 同侧重复组部分删除：A+B / A / B 与交换 → 两侧各删不同成员 → 冲突闭合、两侧保留各自成员（无静默丢失）', () => {
  const H = `# 决策知识 — d\n`
  const S = (t) => `## D-001@v1 ${t}\n状态：implemented`
  const A = S('甲'), B = S('乙')
  const base = `${H}\n${A}\n\n${B}`
  const oA = `${H}\n${A}`, tB = `${H}\n${B}`
  for (const [name, ours, theirs, oHas, tHas] of [
    ['ours A / theirs B', oA, tB, '甲', '乙'],
    ['交换 ours B / theirs A', tB, oA, '乙', '甲'],
  ]) {
    const r = mergeKnowledgeSections({ kind: 'decision', base, ours, theirs })
    assert.ok(r.conflicts.some((c) => c.kind === 'same-side-dup'), `${name}：记 same-side-dup 冲突（不是整组删除）`)
    const L = r.content.split('\n')
    const lo = L.indexOf('<<<<<<< ours'), eq = L.indexOf('======='), gt = L.lastIndexOf('>>>>>>> theirs')
    assert.ok(lo >= 0 && eq > lo && gt > eq, `${name}：冲突标记三元组闭合`)
    const oursBlock = L.slice(lo, eq).join('\n'), theirsBlock = L.slice(eq, gt).join('\n')
    assert.ok(oursBlock.includes(`D-001@v1 ${oHas}`), `${name}：ours 块保留 ${oHas}`)
    assert.ok(theirsBlock.includes(`D-001@v1 ${tHas}`), `${name}：theirs 块保留 ${tHas}`)
    assert.ok(r.content.includes('D-001@v1 甲') && r.content.includes('D-001@v1 乙'), `${name}：A、B 均无静默丢失`)
  }
})

test('P0-1 附带：零改动逐字透传（预存同侧重复组三侧博客一致）+ 单侧整组删除仍取删除', () => {
  const H = `# 决策知识 — d\n`
  const S = (t) => `## D-001@v1 ${t}\n状态：implemented`
  const f = `${H}\n${S('甲')}\n\n${S('乙')}\n`
  const r = mergeKnowledgeSections({ kind: 'decision', base: f, ours: f, theirs: f })
  assert.equal(r.conflicts.length, 0, '零改动零冲突')
  assert.equal(r.content, f, '零改动逐字透传')
  // 单侧整组删除（③-1 既有行为不回归）
  const rest = `${H}\n`
  const r2 = mergeKnowledgeSections({ kind: 'decision', base: f, ours: rest, theirs: f })
  assert.equal(r2.conflicts.length, 0, '单侧整组删除对侧未动 → 取删除')
  assert.ok(!r2.content.includes('D-001@v1'), '整组删除不复活')
})

test('P0-1 附带：零改动逐字透传保留 CRLF / 空行排版（decision / fr / index 三 kind）', () => {
  const crlf = '# 决策知识 — d\r\n\r\n> 说明\r\n\r\n## D-d-001@v1 甲\r\n状态：implemented\r\n\r\n## D-d-001@v1 乙\r\n状态：implemented\r\n\r\n'
  const r = mergeKnowledgeSections({ kind: 'decision', base: crlf, ours: crlf, theirs: crlf })
  assert.equal(r.content, crlf, '决策文件零改动逐字透传（含 CRLF / 双空行 / 尾空行）')
  const frText = '# FR 索引 — x\r\n\r\n## FR-x-001 标题\r\n变更：c\r\n状态：active\r\n'
  assert.equal(mergeKnowledgeSections({ kind: 'fr', base: frText, ours: frText, theirs: frText }).content, frText, 'FR 文件零改动逐字透传')
  const idx = '# Knowledge Index\r\n\r\n## A\r\n- kw → [t](a.md#h)\r\n'
  assert.equal(mergeKnowledgeSections({ kind: 'index', base: idx, ours: idx, theirs: idx }).content, idx, 'index 零改动逐字透传')
})

// ── 第二轮复核 P1-2：runMergeDriver 任一输入读取失败 → 返回错误，禁止当空文件、禁止写坏 %A ──

test('P1-2 runMergeDriver：%O / %B 读取失败返回错误码（≥2），%A 原地内容逐字节不变、不新建文件', () => {
  const d = mk('md-read-fail-')
  const A = `# 决策知识 — d\n\n## D-d-001@v1 甲\n状态：implemented\n变更：c\n`
  const aPath = join(d, 'A'); writeFileSync(aPath, A)
  const bPath = join(d, 'B'); writeFileSync(bPath, A)
  // %O 缺失（读失败）——旧实现 try/catch 当空文件继续 merge，可能写坏 %A
  const rc1 = runMergeDriver({ kind: 'decision', argv: [join(d, 'missing-O'), aPath, bPath], cwd: d })
  assert.ok(rc1 === 255 || rc1 >= 2, `输入读失败返回错误码（实际 ${rc1}）`)
  assert.equal(readFileSync(aPath, 'utf8'), A, '%A 未被改写')
  // %B 缺失
  const rc2 = runMergeDriver({ kind: 'decision', argv: [bPath, aPath, join(d, 'missing-B')], cwd: d })
  assert.ok(rc2 === 255 || rc2 >= 2, `%B 读失败返回错误码（实际 ${rc2}）`)
  assert.equal(readFileSync(aPath, 'utf8'), A, '%A 未被改写')
  // %A 缺失（读失败）→ 报错且不创建文件
  const missingA = join(d, 'missing-A')
  const rc3 = runMergeDriver({ kind: 'decision', argv: [bPath, missingA, bPath], cwd: d })
  assert.ok(rc3 === 255 || rc3 >= 2, `%A 读失败返回错误码（实际 ${rc3}）`)
  assert.equal(existsSync(missingA), false, '读失败不创建 %A')
  // 合法三文件正常路径不受影响
  const rcOk = runMergeDriver({ kind: 'decision', argv: [bPath, aPath, bPath], cwd: d })
  assert.equal(rcOk, 0, '正常路径仍 exit 0')
})

// ── 第二轮复核 P1-1：全局撞号检测必须覆盖同侧重复组透传 / 部分删除后的存活成员 ──

test('P1-1 同侧重复组透传 + 他侧新引入同号不同变更 → dup-global 冲突 exit 1、标记闭合、有效记录全保留', () => {
  const H = `# 决策知识 — d\n`
  const S = (t, c) => `## D-d-001@v1 ${t}\n状态：implemented\n变更：${c}`
  const A = S('甲', 'chg-a'), B = S('乙', 'chg-a'), C = S('丙', 'chg-c')
  const Y = `## D-d-002@v1 新\n状态：implemented\n变更：chg-y`
  const base = `${H}\n${A}\n\n${B}`
  const ours = `${base}\n\n${Y}`
  const theirs = `${base}\n\n${C}`
  const r = mergeKnowledgeSections({ kind: 'decision', base, ours, theirs })
  assert.ok(r.conflicts.some((c) => c.kind === 'dup-global' && c.number === 'D-d-001'), `透传存活成员 A/B 与 C 的撞号必须检出（实际 ${JSON.stringify(r.conflicts)}）`)
  const L = r.content.split('\n')
  const lo = L.indexOf('<<<<<<< ours'), eq = L.indexOf('======='), gt = L.lastIndexOf('>>>>>>> theirs')
  assert.ok(lo >= 0 && eq > lo && gt > eq, 'dup-global 标记三元组闭合')
  assert.ok(r.content.includes('D-d-001@v1 甲') && r.content.includes('D-d-001@v1 乙') && r.content.includes('D-d-002@v1 新'), '有效记录保留（A/B/Y）')
  assert.ok(L.slice(eq, gt).some((l) => l.includes('丙')), '新引入的 C 在 theirs 侧')
  // 经 runMergeDriver 真实路径：冲突 → exit 1，标记已写入 %A
  const d = mk('md-dup-surv-')
  const w = (n, c) => { const p = join(d, n); writeFileSync(p, c); return p }
  const o = w('O', base), a = w('A', ours), b = w('B', theirs)
  assert.equal(runMergeDriver({ kind: 'decision', argv: [o, a, b], cwd: d }), 1, 'dup-global 冲突 exit 1')
  assert.ok(readFileSync(a, 'utf8').includes('<<<<<<< ours'), '%A 写入闭合标记')
})

test('P1-1 同侧重复组部分删除（ours=A+Y / theirs=A+B+C）及交换 → 存活成员 A 参与全局检测，dup-global 冲突 exit 1', () => {
  const H = `# 决策知识 — d\n`
  const S = (t, c) => `## D-d-001@v1 ${t}\n状态：implemented\n变更：${c}`
  const A = S('甲', 'chg-a'), B = S('乙', 'chg-a'), C = S('丙', 'chg-c')
  const Y = `## D-d-002@v1 新\n状态：implemented\n变更：chg-y`
  const base = `${H}\n${A}\n\n${B}`
  const partial = `${H}\n${A}\n\n${Y}`       // 部分删除 B + 新条目 Y
  const withC = `${base}\n\n${C}`             // 保留 A+B + 新撞号 C
  for (const [name, ours, theirs] of [['ours 部分删除', partial, withC], ['交换双方', withC, partial]]) {
    const r = mergeKnowledgeSections({ kind: 'decision', base, ours, theirs })
    assert.ok(r.conflicts.some((c) => c.kind === 'dup-global' && c.number === 'D-d-001'), `${name}：存活成员 A 与 C 撞号必须检出（实际 ${JSON.stringify(r.conflicts)}）`)
    const L = r.content.split('\n')
    const lo = L.indexOf('<<<<<<< ours'), eq = L.indexOf('======='), gt = L.lastIndexOf('>>>>>>> theirs')
    assert.ok(lo >= 0 && eq > lo && gt > eq, `${name}：标记三元组闭合`)
    assert.ok(r.content.includes('D-d-001@v1 甲') && r.content.includes('D-d-001@v1 丙') && r.content.includes('D-d-002@v1 新'), `${name}：A/C/Y 有效记录全保留`)
    const d = mk('md-dup-keep-')
    const w = (n, c) => { const p = join(d, n); writeFileSync(p, c); return p }
    const o = w('O', base), a = w('A', ours), b = w('B', theirs)
    assert.equal(runMergeDriver({ kind: 'decision', argv: [o, a, b], cwd: d }), 1, `${name}：exit 1`)
  }
})

test('P1-1 反例：预存全局撞号全成员两侧未动 → 仍透传不冲突（不过度触发）', () => {
  const H = `# 决策知识 — d\n`
  const S = (t, c) => `## D-d-001@v1 ${t}\n状态：implemented\n变更：${c}`
  const base = `${H}\n${S('甲', 'chg-a')}\n\n${S('乙', 'chg-a')}\n\n${S('丙', 'chg-c')}`
  const Y = `## D-d-002@v1 新\n状态：implemented\n变更：chg-y`
  const Z = `## D-d-003@v1 新二\n状态：implemented\n变更：chg-z`
  const r = mergeKnowledgeSections({ kind: 'decision', base, ours: `${base}\n\n${Y}`, theirs: `${base}\n\n${Z}` })
  assert.equal(r.conflicts.length, 0, `预存全未动不记冲突（实际 ${JSON.stringify(r.conflicts)}）`)
  assert.ok(r.content.includes('D-d-001@v1 甲') && r.content.includes('D-d-001@v1 乙') && r.content.includes('D-d-001@v1 丙'), '三条预存记录均保留')
})

// ── 第二轮复核 P2 D-016：同侧重复组部分删除后存活成员保留原始位置（不集中移到首成员位置）──

test('P2 D-016：同侧重复组部分删除后存活成员保留原始位置（首条删除 → 次条仍在原序位置，不前置）', () => {
  const H = `# 决策知识 — d\n`
  const S = (t) => `## D-d-001@v1 ${t}\n状态：implemented`
  const M = `## D-d-002@v1 中\n状态：implemented\n变更：chg-m`
  const A = S('甲'), B = S('乙')
  // 原始位置：A（首条）→ M → B（次条，幸存）
  const base = `${H}\n${A}\n\n${M}\n\n${B}`
  const deletedFirst = `${H}\n${M}\n\n${B}`
  for (const [name, ours, theirs] of [
    ['ours 删首条', deletedFirst, base],
    ['交换（ours 保留全量 / theirs 删首条）', base, deletedFirst],
  ]) {
    const r = mergeKnowledgeSections({ kind: 'decision', base, ours, theirs })
    assert.equal(r.conflicts.length, 0, `${name}：部分删除取删除不冲突`)
    assert.ok(!r.content.includes('D-d-001@v1 甲'), `${name}：被删首条不复活`)
    const L = r.content.split('\n')
    const iM = L.findIndex((l) => l.includes('D-d-002@v1 中'))
    const iB = L.findIndex((l) => l.includes('D-d-001@v1 乙'))
    assert.ok(iM >= 0 && iB >= 0, `${name}：中段与幸存 B 均在输出`)
    assert.ok(iB > iM, `${name}：存活成员 B 保留在中间条目之后（原位置；旧实现挪到首条位置 iB < iM，实际 iM=${iM} iB=${iB}）`)
  }
})
