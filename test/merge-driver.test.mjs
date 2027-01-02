/**
 * test/merge-driver.test.mjs — 条目级三方并集纯函数 + runMergeDriver 入口（2026-12-14-sillyspec-c1-c3-knowledge task-04）
 *
 * 防范的失败场景（每条独立，D-005 / D-009 / D-011@v4 / D-012@v2）：
 * 1. 两机各追加不同条目 → 合并丢任一侧（裸 号@版本 键在 legacy 同号多变更下丢记录——平台仓实测 85 条）
 * 2. 同侧重复身份键被归约为单值——(null, D-001@v1) ×2 两条不同决策只剩一条
 * 3. 同全局号不同变更（撞号）被静默并集为一条——MUST 记 dup-global 冲突 exit 1
 * 4. 删除语义缺失——单侧删除 / delete-modify / 双侧删除三态；防旧版本复活也防静默丢修改
 * 5. 双侧真矛盾静默择一——MUST 两段保留 + 条目外标记 + exit 1
 * 6. 非确定性输出——同输入多次运行字节不一致
 * 7. 解析失败被当空文件输出空并集冒充成功——MUST 可区分并退回 git merge-file
 * 8. index / changelog 行级并集：三侧分歧 / add-add 异 payload / delete-modify 报冲突阻断（D-001@v1）、changelog 输出乱序
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { mergeKnowledgeSections, runMergeDriver } from '../src/merge-driver.js'
import { splitKnowledgeSections } from '../src/decision-distill.js'
import { buildDecisionSectionRegex } from '../src/knowledge-id.js'

const here = dirname(fileURLToPath(import.meta.url))
const fixture = readFileSync(join(here, 'fixtures', 'knowledge-legacy-dup-sample.md'), 'utf8')
const roots = []
const mk = (p) => { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const HEAD = '# 决策知识 — core-engine\n'
const sec = (num, title, change = 'chg-a', extra = '状态：implemented') => `## ${num} ${title}\n${extra}\n${change ? `变更：${change}` : ''}`.trim()
const idsOf = (content) => splitKnowledgeSections(content, { sectionRegex: buildDecisionSectionRegex() }).sections.map((s) => `${s.change || ''} ${s.number}@v${s.version}`)
const run = (base, ours, theirs, kind = 'decision') => mergeKnowledgeSections({ kind, base, ours, theirs })

test('两侧各追加不同条目 → 并集完整无损、无冲突、preamble 取 ours', () => {
  const base = `${HEAD}\n\n${sec('D-core-001@v1', '甲')}\n`
  const ours = `${base}\n${sec('D-core-002@v1', '乙')}\n`
  const theirs = `${base}\n${sec('D-core-003@v1', '丙')}\n`
  const r = run(base, ours, theirs)
  assert.equal(r.parsed, true)
  assert.equal(r.conflicts.length, 0)
  assert.deepEqual(new Set(idsOf(r.content)), new Set(['chg-a D-core-001@v1', 'chg-a D-core-002@v1', 'chg-a D-core-003@v1']), '每条独立记录恰一条')
  assert.ok(r.content.startsWith(HEAD))
})

test('单侧修改取修改侧；双侧同内容留一份；双侧真矛盾 → modify 冲突两段保留条目外标记', () => {
  const base = `${HEAD}\n${sec('D-core-001@v1', '原')}\n`
  const r1 = run(base, `${HEAD}\n${sec('D-core-001@v1', '改乙')}\n`, base)
  assert.equal(r1.conflicts.length, 0); assert.ok(r1.content.includes('改乙') && !r1.content.includes('原\n'))
  const same = `${HEAD}\n${sec('D-core-001@v1', '同改')}\n`
  const r2 = run(base, same, same)
  assert.equal(idsOf(r2.content).length, 1, '双侧一致留一份')
  const r3 = run(base, `${HEAD}\n${sec('D-core-001@v1', '我改')}\n`, `${HEAD}\n${sec('D-core-001@v1', '他改')}\n`)
  assert.equal(r3.conflicts.length, 1); assert.equal(r3.conflicts[0].kind, 'modify')
  const lines = r3.content.split('\n')
  const o = lines.indexOf('## D-core-001@v1 我改'), t = lines.indexOf('## D-core-001@v1 他改')
  const lo = lines.indexOf('<<<<<<< ours'), eq = lines.indexOf('======='), gt = lines.indexOf('>>>>>>> theirs')
  assert.ok(lo >= 0 && eq > lo && gt > eq, '三段标记在场且有序')
  assert.ok(lo < o && o < eq && eq < t && t < gt, '标记置于条目外包裹两段')
})

test('删除三态：单侧删除取删除 / delete-modify 冲突 / 双侧删除', () => {
  const base = `${HEAD}\n${sec('D-core-001@v1', '甲')}\n\n${sec('D-core-002@v1', '乙')}\n\n${sec('D-core-003@v1', '丙')}\n`
  const delOne = `${HEAD}\n${sec('D-core-002@v1', '乙')}\n\n${sec('D-core-003@v1', '丙')}\n`
  const r1 = run(base, delOne, base)
  assert.equal(r1.conflicts.length, 0); assert.ok(!r1.content.includes('D-core-001'), 'ours 删 001、theirs 未动 → 取删除')
  const r2 = run(base, delOne, `${HEAD}\n${sec('D-core-001@v1', '甲改')}\n\n${sec('D-core-002@v1', '乙')}\n\n${sec('D-core-003@v1', '丙')}\n`)
  assert.equal(r2.conflicts.length, 1); assert.equal(r2.conflicts[0].kind, 'delete-modify')
  assert.ok(r2.content.includes('甲改'), '被删方有修改 → 保留修改方 + 冲突（不复活旧版本也不丢修改）')
  assert.ok(!r2.content.includes('## D-core-001@v1 甲\n'), '旧版本不复活')
  const r3 = run(base, HEAD, HEAD)
  assert.equal(r3.conflicts.length, 0); assert.equal(idsOf(r3.content).length, 0, '双侧删除 → 删除')
})

test('legacy 局部号不同变更同号全保留（fixture 形态①）——裸键会丢记录，身份键不丢', () => {
  const shape1 = fixture.split('\n## D-001@v1')[0] + '\n' // 仅形态①（三条不同变更的 D-002@v1）
  const theirs = shape1 + '\n## D-002@v1 变更丁的同号决策\n状态：implemented\n变更：chg-d\n'
  const r = run(shape1, shape1, theirs)
  assert.equal(r.conflicts.length, 0, 'legacy 不同变更同号是合法共存非冲突')
  const ids = idsOf(r.content)
  assert.equal(ids.filter((x) => x.endsWith('D-002@v1')).length, 4, '三条原 + 一条新 = 4 条 D-002@v1 全在')
  assert.equal(new Set(ids).size, ids.length, '身份集合无折叠')
})

test('同侧重复身份键 (null, D-001@v1) ×2 → same-side-dup 不归约、两条原文均在输出（fixture 形态②）', () => {
  const r = run('', fixture, fixture)
  assert.ok(r.conflicts.some((c) => c.kind === 'same-side-dup' && c.key.includes('D-001@v1')), '记 same-side-dup')
  assert.ok(r.content.includes('plan 模式采用强确认交互（无变更行 legacy）') && r.content.includes('平台用户头像存文件中心（无变更行 legacy）'), '两条不同决策原文均保留')
  // 作为 ours 与 theirs 各持一条不同 (null, D-001@v1) 的形态同样不归约
  const o = `${HEAD}\n## D-001@v1 甲侧\n状态：implemented\n`
  const t = `${HEAD}\n## D-001@v1 乙侧\n状态：implemented\n`
  const r2 = run('', o, t)
  assert.equal(r2.conflicts[0].kind, 'add-add', '跨侧同 key 异内容按 add/add 冲突')
  assert.ok(r2.content.includes('甲侧') && r2.content.includes('乙侧'))
})

test('同全局号不同变更 = 撞号 → dup-global 冲突两段保留（不静默并集）', () => {
  const o = `${HEAD}\n## D-daemon-3f9c2a12@v1 甲\n状态：implemented\n变更：chg-a\n`
  const t = `${HEAD}\n## D-daemon-3f9c2a12@v1 乙\n状态：implemented\n变更：chg-b\n`
  const r = run('', o, t)
  assert.ok(r.conflicts.some((c) => c.kind === 'dup-global' && c.number === 'D-daemon-3f9c2a12'), `记 dup-global（实际 ${JSON.stringify(r.conflicts)}）`)
  assert.ok(r.content.includes('## D-daemon-3f9c2a12@v1 甲') && r.content.includes('## D-daemon-3f9c2a12@v1 乙'), '两段保留')
  // 同变更同全局号多副本（fanout 同文件）→ 同一身份，字节一致留一份
  const same = `${HEAD}\n## D-daemon-3f9c2a12@v1 甲\n状态：implemented\n变更：chg-a\n`
  const r2 = run('', same, same)
  assert.equal(r2.conflicts.length, 0); assert.equal(idsOf(r2.content).length, 1)
})

test('确定性：同三元组多次运行字节一致；ours/theirs 互换新增集合相同', () => {
  const base = `${HEAD}\n${sec('D-core-001@v1', '甲')}\n`
  const ours = `${base}\n${sec('D-core-002@v1', '乙')}\n`
  const theirs = `${base}\n${sec('D-core-003@v1', '丙')}\n`
  assert.equal(run(base, ours, theirs).content, run(base, ours, theirs).content)
  const ab = idsOf(run(base, ours, theirs).content), ba = idsOf(run(base, theirs, ours).content)
  assert.deepEqual(new Set(ab), new Set(ba), '互换两侧身份集合相同')
})

test('解析失败与空文件可区分：非空无节头 → parsed=false；三侧空 → parsed=true 空输出', () => {
  const r = run('', '这不是知识文件但非空\n', '另一侧也非空\n')
  assert.equal(r.parsed, false, '非空却切段为零 → 解析失败')
  const e = run('', '', '')
  assert.equal(e.parsed, true); assert.equal(e.content, '')
  const e2 = run('', `${HEAD}\n`, `${HEAD}\n`)
  assert.equal(e2.parsed, true, '仅 preamble 的文件是合法空集')
})

test('fr kind：哈希尾条目并集 + 撞号 dup-global（形态③内联：FR-backend-146/156 同变更）', () => {
  const fr = (id, title, change, extra = '') => `## ${id} ${title}\n变更：${change}\n状态：active\n${extra}`.trim()
  const base = '# FR 索引 — backend\n'
  const o = `${base}\n${fr('FR-backend-146', '路径去重', '2026-11-18-session-linked-repos-git-refs', '全文：.sillyspec/changes/archive/2026-11-18-session-linked-repos-git-refs/requirements.md#FR-07')}\n`
  const t = `${base}\n${fr('FR-backend-156', '类型契约同步', '2026-11-20-task-view-layer', '全文：.sillyspec/changes/archive/2026-11-20-task-view-layer/requirements.md#FR-07')}\n`
  const r = run(base, o, t, 'fr')
  assert.equal(r.conflicts.length, 0)
  assert.ok(r.content.includes('FR-backend-146') && r.content.includes('FR-backend-156'), '两条不同全局号 FR 并集')
  const r2 = run('', `${base}\n${fr('FR-core-123abcde', '甲', 'chg-a')}\n`, `${base}\n${fr('FR-core-123abcde', '乙', 'chg-b')}\n`, 'fr')
  assert.ok(r2.conflicts.some((c) => c.kind === 'dup-global'), 'FR 哈希尾同号不同变更 → dup-global')
})

test('index kind：路由行按「关键词→路径」key 三方裁决；三侧分歧 / add-add / delete-modify 报冲突阻断（D-001@v1）', () => {
  const base = '# Knowledge Index\n\n## Decisions\n- core|决策 → [decisions/core.md](decisions/core.md)\n'
  const ours = `${base}- added|ours → [decisions/a.md](decisions/a.md)\n`
  const theirs = `# Knowledge Index\n\n## Decisions\n- core|决策 → [decisions/core.md](decisions/core.md#D-001)\n- added|theirs → [decisions/t.md](decisions/t.md)\n`
  const r = run(base, ours, theirs, 'index')
  assert.equal(r.conflicts.length, 0)
  assert.ok(r.content.includes('decisions/a.md') && r.content.includes('decisions/t.md'), '两侧新增路由行都保留')
  assert.ok(r.content.includes('core.md#D-001'), '同 key（core|决策→core.md）ours==base 取 theirs 的锚更新')
  // 三侧分歧（ours 与 theirs 各自改为不同锚）→ modify 冲突块就地展开 + conflicts 非空
  const o3 = base.replace('core.md)', 'core.md#o)')
  const t3 = base.replace('core.md)', 'core.md#t)')
  const r2 = run(base, o3, t3, 'index')
  assert.equal(r2.conflicts.length, 1, '三侧分歧记冲突')
  assert.equal(r2.conflicts[0].kind, 'modify')
  assert.equal(r2.conflicts[0].key, 'core|决策→decisions/core.md')
  const L = r2.content.split('\n')
  const lo = L.indexOf('<<<<<<< ours'), eq = L.indexOf('======='), gt = L.indexOf('>>>>>>> theirs')
  assert.ok(lo >= 0 && eq > lo && gt > eq, '三行闭合标记')
  assert.ok(L.slice(lo + 1, eq).some((l) => l.includes('core.md#o')), 'ours 行在冲突块上侧')
  assert.ok(L.slice(eq + 1, gt).some((l) => l.includes('core.md#t')), 'theirs 行在冲突块下侧')
  // add-add 异 payload（base 无该 key，双侧新增同 key 不同锚）→ add-add 冲突
  const oAdd = `${base}- new|k → [decisions/n.md](decisions/n.md#o)\n`
  const tAdd = `${base}- new|k → [decisions/n.md](decisions/n.md#t)\n`
  const r3 = run(base, oAdd, tAdd, 'index')
  assert.equal(r3.conflicts.length, 1)
  assert.equal(r3.conflicts[0].kind, 'add-add')
  assert.ok(r3.content.includes('<<<<<<< ours') && r3.content.includes('decisions/n.md#o') && r3.content.includes('decisions/n.md#t'), 'add-add 双方原文成对保留')
  // delete-modify（ours 删 key / theirs 改该 key）→ delete-modify 冲突，删除侧空块闭合、修改侧原文不丢
  const tMod = base.replace('core.md)', 'core.md#D-001)')
  const r4 = run(base, '# Knowledge Index\n\n## Decisions\n', tMod, 'index')
  assert.equal(r4.conflicts.length, 1)
  assert.equal(r4.conflicts[0].kind, 'delete-modify')
  const L4 = r4.content.replace(/\n$/, '').split('\n')
  const lo4 = L4.indexOf('<<<<<<< ours'), eq4 = L4.indexOf('======='), gt4 = L4.indexOf('>>>>>>> theirs')
  assert.ok(lo4 >= 0 && eq4 === lo4 + 1, '删除侧空块：<<<<<<< ours 后直接 =======')
  assert.ok(gt4 > eq4 && L4.slice(eq4 + 1, gt4).some((l) => l.includes('core.md#D-001')), '修改侧原文保留')
})

test('changelog kind：按变更名 key 三方裁决；同名异摘要三侧分歧报冲突且块随（日期，变更名）排序不拆散', () => {
  const fm = '---\nauthor: t\n---\n# core-engine 变更索引（changelog sidecar）\n\n'
  const base = `${fm}| 日期 | 变更名 | 摘要 |\n|---|---|---|\n| 2026-12-01 | 2026-12-01-aaa | 甲 |\n`
  const ours = `${base}| 2026-12-18 | 2026-12-18-ccc | 丙 |\n`
  const theirs = `${base}| 2026-12-10 | 2026-12-10-bbb | 乙 |\n`
  const r = run(base, ours, theirs, 'changelog')
  assert.equal(r.conflicts.length, 0)
  assert.ok(r.content.startsWith(fm), 'frontmatter + 标题取 ours')
  const order = ['2026-12-01-aaa', '2026-12-10-bbb', '2026-12-18-ccc'].map((n) => r.content.indexOf(n))
  assert.ok(order[0] < order[1] && order[1] < order[2], `按（日期，变更名）升序（位置 ${JSON.stringify(order)}）`)
  // 同名异摘要（base 无、双侧新增不同）→ add-add 冲突块整体参与排序且块内行相邻
  const r2 = run(base, ours, `${base}| 2026-12-18 | 2026-12-18-ccc | 乙改 |\n`, 'changelog')
  assert.equal(r2.conflicts.length, 1, '同名异摘要记冲突')
  assert.equal(r2.conflicts[0].kind, 'add-add')
  const L = r2.content.replace(/\n$/, '').split('\n')
  const lo = L.indexOf('<<<<<<< ours'), eq = L.indexOf('======='), gt = L.indexOf('>>>>>>> theirs')
  assert.ok(lo >= 0 && eq === lo + 2 && gt === eq + 2, '块内三行相邻不拆散')
  assert.ok(L[lo + 1].includes('丙') && L[lo + 3].includes('乙改'), '双方摘要分列上下两侧')
  assert.ok(L.findIndex((l) => l.includes('2026-12-01-aaa')) < lo, '冲突块随变更行排在其日期位置（2026-12-01 之后）')
  // 三侧分歧（base 有、ours 与 theirs 各改为不同摘要）→ modify 冲突；theirs==base 单侧修改取 ours 无冲突
  const base3 = `${base}| 2026-12-18 | 2026-12-18-ccc | 甲 |\n`
  const ours3 = base3.replace('2026-12-18-ccc | 甲 |', '2026-12-18-ccc | 丙 |')
  const theirs3 = base3.replace('2026-12-18-ccc | 甲 |', '2026-12-18-ccc | 乙改 |')
  const r3 = run(base3, ours3, base3, 'changelog')
  assert.equal(r3.conflicts.length, 0, 'theirs==base 取 ours（单侧修改无冲突）')
  assert.ok(r3.content.includes('| 丙 |'))
  const r4 = run(base3, ours3, theirs3, 'changelog')
  assert.equal(r4.conflicts.length, 1)
  assert.equal(r4.conflicts[0].kind, 'modify')
  assert.equal(r4.conflicts[0].key, '2026-12-18-ccc')
})

test('runMergeDriver：干净并集写 %A exit 0；冲突写带标记 %A exit 1；解析失败走真实 git merge-file 兜底', () => {
  const d = mk('md-e2e-')
  const w = (n, c) => { const p = join(d, n); writeFileSync(p, c); return p }
  const base = w('O', `${HEAD}\n${sec('D-core-001@v1', '甲')}\n`)
  const a1 = w('A1', `${HEAD}\n${sec('D-core-001@v1', '甲')}\n${sec('D-core-002@v1', '乙')}\n`)
  const b1 = w('B1', `${HEAD}\n${sec('D-core-001@v1', '甲')}\n${sec('D-core-003@v1', '丙')}\n`)
  assert.equal(runMergeDriver({ kind: 'decision', argv: [base, a1, b1], cwd: d }), 0)
  assert.equal(idsOf(readFileSync(a1, 'utf8')).length, 3, '%A 已写并集')
  const a2 = w('A2', `${HEAD}\n${sec('D-core-001@v1', '我改')}\n`)
  const b2 = w('B2', `${HEAD}\n${sec('D-core-001@v1', '他改')}\n`)
  assert.equal(runMergeDriver({ kind: 'decision', argv: [base, a2, b2], cwd: d }), 1)
  const out2 = readFileSync(a2, 'utf8')
  assert.ok(out2.includes('<<<<<<< ours') && out2.includes('他改'), '冲突写带标记 %A')
  // 解析失败：非空无节头 → git merge-file 就地三方合并（真实 git）
  const o3 = w('O3', 'a\nb\nc\n'), a3 = w('A3', 'a\nX\nc\n'), b3 = w('B3', 'a\nY\nc\n')
  const rc = runMergeDriver({ kind: 'decision', argv: [o3, a3, b3], cwd: d })
  assert.equal(rc, 1, 'git merge-file 冲突 → 1')
  const out3 = readFileSync(a3, 'utf8')
  assert.ok(out3.includes('<<<<<<<') && out3.includes('X') && out3.includes('Y'), '由 git 默认合并就地写入（driver 不写自身产物）')
  const a4 = w('A4', 'a\nX\nc\n'), b4 = w('B4', 'a\nX\nc\n')
  assert.equal(runMergeDriver({ kind: 'decision', argv: [o3, a4, b4], cwd: d }), 0, 'git merge-file 无冲突 → 0')
})
