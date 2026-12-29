/**
 * test/knowledge-mint-scheme.test.mjs — mint_scheme 开关 / 发号分派 / 写前查重 / FR 身份对齐
 * （2026-12-14-sillyspec-c1-c3-knowledge task-03；2026-12-29-default-mint-scheme-hash 缺省翻 hash）
 *
 * 防范的失败场景（每条独立）：
 * 1. 缺省（无 local.yaml）发号未走哈希尾——缺省必须为 hash（多机不撞号根）；显式 numeric 分支必须逐字节同现状
 * 2. hash 模式非确定性或形态不合规——同输入两次运行同号、8 位小写 base36
 * 3. hash 模式在场同号被静默覆盖——他变更已持同号时必须拒写（fail-closed）
 * 4. numeric↔hash 切换后重跑为同条目发第二个号——复用谓词形态无关，切换后必须复用原号
 * 5. FR 幂等按「变更名＋标题」——改标题重跑为同局部号发第二个全局号（本仓 3 组 / 平台仓 146·156 存量漏洞）
 * 6. config-validate 对 hash 值仍告警（hash 已是缺省）+ 缺省/非法值误判
 * 7. readMintScheme 非法值/缺省误判为 numeric
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { distillIntoKnowledge, readMintScheme } from '../src/decision-distill.js'
import { indexRequirements } from '../src/fr-index.js'
import { validateLocalYamlContent } from '../src/config-validate.js'
import { mintHashId } from '../src/knowledge-id.js'

const roots = []
const mk = (p, scheme = null) => {
  const d = mkdtempSync(join(tmpdir(), p)); roots.push(d)
  const specBase = join(d, '.sillyspec'); const knowledgeRoot = join(specBase, 'knowledge')
  mkdirSync(knowledgeRoot, { recursive: true })
  if (scheme) writeFileSync(join(specBase, 'local.yaml'), `# t\nknowledge:\n  mint_scheme: ${scheme}\n`)
  return { d, specBase, knowledgeRoot, mkChange: (name, req, dec) => { const c = join(specBase, 'changes', name); mkdirSync(c, { recursive: true }); if (req) writeFileSync(join(c, 'requirements.md'), req); if (dec) writeFileSync(join(c, 'decisions.md'), dec); return c } }
}
test.after(() => { for (const d of roots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })
const decMd = (id, title) => `# Decisions\n\n## ${id} ${title}\n- type: architecture\n- status: confirmed\n- answer: 理由\n`
const reqMd = (local, title) => `# R\n\n### ${local}: ${title}\n#### 场景：默认\n`
const heads = (kr, kind, domain) => existsSync(join(kr, kind, `${domain}.md`)) ? readFileSync(join(kr, kind, `${domain}.md`), 'utf8').split('\n').filter((l) => l.startsWith('## ')) : []

test('readMintScheme：缺省 hash；hash / numeric 显式；非法值归 hash', () => {
  const a = mk('ms-a'); assert.equal(readMintScheme(a.knowledgeRoot), 'hash')
  writeFileSync(join(a.specBase, 'local.yaml'), 'knowledge:\n  mint_scheme: hash\n')
  assert.equal(readMintScheme(a.knowledgeRoot), 'hash')
  writeFileSync(join(a.specBase, 'local.yaml'), 'knowledge:\n  mint_scheme: numeric\n')
  assert.equal(readMintScheme(a.knowledgeRoot), 'numeric')
  writeFileSync(join(a.specBase, 'local.yaml'), 'knowledge:\n  mint_scheme: bogus\n')
  assert.equal(readMintScheme(a.knowledgeRoot), 'hash', '非法值 fail-soft 归 hash 缺省（config-validate 报错）')
  writeFileSync(join(a.specBase, 'local.yaml'), 'other:\n  mint_scheme: numeric\n')
  assert.equal(readMintScheme(a.knowledgeRoot), 'hash', '非 knowledge 段不读（numeric 不被误读）')
})

test('缺省 hash：distill / indexRequirements 发确定性哈希尾（无 local.yaml）', () => {
  const f = mk('ms-default-hash')
  const c = f.mkChange('chg-default', reqMd('FR-07', '己'), decMd('D-011@v1', '己决策'))
  const expD = `D-unmapped-${mintHashId('chg-default', 'decision', 'D-011')}`
  const expF = `FR-unmapped-${mintHashId('chg-default', 'fr', 'FR-07')}`
  const r1 = distillIntoKnowledge(c, f.knowledgeRoot, 'h1', null)
  assert.ok(r1.written.some((w) => w.id === `${expD}@v1`), `缺省发决策哈希尾（实际 ${JSON.stringify(r1.written.map((w) => w.id))}）`)
  const r2 = indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h1' })
  assert.equal(r2.written[0].id, expF, `缺省发 FR 哈希尾（实际 ${r2.written[0] && r2.written[0].id}）`)
})

test('显式 numeric：发号形态与现状一致（数字尾 padStart(3)）', () => {
  const f = mk('ms-num', 'numeric')
  const c = f.mkChange('chg-num', reqMd('FR-01', '甲'), decMd('D-001@v1', '甲决策'))
  const r1 = distillIntoKnowledge(c, f.knowledgeRoot, 'h1', null)
  assert.ok(r1.written.some((w) => /^D-unmapped-001@v1$/.test(w.id)), `决策数字尾（实际 ${JSON.stringify(r1.written.map((w) => w.id))}）`)
  const r2 = indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h1' })
  assert.equal(r2.written[0].id, 'FR-unmapped-001', 'FR 数字尾')
})

test('hash 模式：distill / indexRequirements 发确定性哈希尾，两次运行同号', () => {
  const f = mk('ms-hash', 'hash')
  const c = f.mkChange('chg-hash', reqMd('FR-07', '乙'), decMd('D-011@v1', '乙决策'))
  const expD = `D-unmapped-${mintHashId('chg-hash', 'decision', 'D-011')}`
  const expF = `FR-unmapped-${mintHashId('chg-hash', 'fr', 'FR-07')}`
  const r1 = distillIntoKnowledge(c, f.knowledgeRoot, 'h1', null)
  assert.ok(r1.written.some((w) => w.id === `${expD}@v1`), `决策哈希尾（实际 ${JSON.stringify(r1.written.map((w) => w.id))}）`)
  const r2 = indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h1' })
  assert.equal(r2.written[0].id, expF, `FR 哈希尾（实际 ${r2.written[0] && r2.written[0].id}）`)
  // 重跑幂等（同号复用，不新增）
  const r3 = distillIntoKnowledge(c, f.knowledgeRoot, 'h1', null)
  assert.ok(r3.written.every((w) => w.action === 'update'), 'hash 重跑 action 全 update')
  const r4 = indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h1' })
  assert.equal(r4.written.length, 0, 'hash 重跑 FR 零新增')
  // 另一机器（全新 knowledgeRoot）同输入同号
  const g = mk('ms-hash2', 'hash')
  const c2 = g.mkChange('chg-hash', reqMd('FR-07', '乙'), decMd('D-011@v1', '乙决策'))
  const r5 = distillIntoKnowledge(c2, g.knowledgeRoot, 'h2', null)
  assert.ok(r5.written.some((w) => w.id === `${expD}@v1`), '跨库同输入同号（多机不撞号根）')
})

test('hash 模式写前全域在场查重：他变更已持同号 → 拒写报错（决策与 FR 各一）', () => {
  const f = mk('ms-dup', 'hash')
  const c = f.mkChange('chg-x', reqMd('FR-07', '丙'), decMd('D-011@v1', '丙决策'))
  // 预置「他变更」条目持有即将发出的同号（模拟真哈希碰撞 / 人为占号）
  const expD = `D-unmapped-${mintHashId('chg-x', 'decision', 'D-011')}`
  const expF = `FR-unmapped-${mintHashId('chg-x', 'fr', 'FR-07')}`
  mkdirSync(join(f.knowledgeRoot, 'decisions'), { recursive: true }); mkdirSync(join(f.knowledgeRoot, 'fr'), { recursive: true })
  writeFileSync(join(f.knowledgeRoot, 'decisions', 'unmapped.md'), `# 决策知识 — unmapped\n\n## ${expD}@v1 占号\n状态：implemented\n变更：other\n`)
  writeFileSync(join(f.knowledgeRoot, 'fr', 'unmapped.md'), `# FR 索引 — unmapped\n\n## ${expF} 占号\n变更：other\n状态：active\n`)
  assert.throws(() => distillIntoKnowledge(c, f.knowledgeRoot, 'h', null), /已在场/)
  assert.throws(() => indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h' }), /已在场/)
})

test('numeric↔hash 双向切换：同变更重跑复用原号不发新号', () => {
  const f = mk('ms-switch', 'numeric')
  const c = f.mkChange('chg-sw', reqMd('FR-07', '丁'), decMd('D-011@v1', '丁决策'))
  distillIntoKnowledge(c, f.knowledgeRoot, 'h1', null)
  indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h1' })
  assert.ok(heads(f.knowledgeRoot, 'decisions', 'unmapped').some((l) => /^## D-unmapped-\d{3}@v1/.test(l)), 'numeric 期发数字号')
  writeFileSync(join(f.specBase, 'local.yaml'), 'knowledge:\n  mint_scheme: hash\n')
  distillIntoKnowledge(c, f.knowledgeRoot, 'h2', null)
  indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h2' })
  assert.equal(heads(f.knowledgeRoot, 'decisions', 'unmapped').filter((l) => l.startsWith('## D-')).length, 1, '切 hash 重跑：决策仍 1 段（复用数字号）')
  assert.equal(heads(f.knowledgeRoot, 'fr', 'unmapped').filter((l) => l.startsWith('## FR-')).length, 1, '切 hash 重跑：FR 仍 1 段')
  // 反向：hash 期发号 → 切 numeric 重跑复用哈希号
  const g = mk('ms-switch2', 'hash')
  const c2 = g.mkChange('chg-sw2', reqMd('FR-07', '戊'), decMd('D-011@v1', '戊决策'))
  distillIntoKnowledge(c2, g.knowledgeRoot, 'h1', null)
  indexRequirements({ changeDir: c2, knowledgeRoot: g.knowledgeRoot, headHash: 'h1' })
  writeFileSync(join(g.specBase, 'local.yaml'), 'knowledge:\n  mint_scheme: numeric\n')
  distillIntoKnowledge(c2, g.knowledgeRoot, 'h2', null)
  indexRequirements({ changeDir: c2, knowledgeRoot: g.knowledgeRoot, headHash: 'h2' })
  assert.equal(heads(g.knowledgeRoot, 'decisions', 'unmapped').filter((l) => l.startsWith('## D-')).length, 1, '切 numeric 重跑：决策仍 1 段（复用哈希号）')
  assert.equal(heads(g.knowledgeRoot, 'fr', 'unmapped').filter((l) => l.startsWith('## FR-')).length, 1, '切 numeric 重跑：FR 仍 1 段（复用哈希号）')
})

test('FR 身份对齐（D-013@v2）：同变更同局部号改标题重跑 → 复用原全局号，不发第二个号', () => {
  const f = mk('ms-frid')
  const c = f.mkChange('chg-fr', reqMd('FR-07', '原标题'))
  const r1 = indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h1' })
  const first = r1.written[0].id
  writeFileSync(join(c, 'requirements.md'), reqMd('FR-07', '改后的标题'))
  const r2 = indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h2' })
  assert.equal(r2.written.length, 0, `改标题重跑零新增（旧键会发第二个号——本仓 3 组存量漏洞；实际 ${JSON.stringify(r2.written.map((w) => w.id))}）`)
  assert.equal(heads(f.knowledgeRoot, 'fr', 'unmapped').filter((l) => l.startsWith('## FR-')).length, 1)
  assert.ok(heads(f.knowledgeRoot, 'fr', 'unmapped')[0].includes(first))
  // 增一条新局部号 → 只补新条目
  writeFileSync(join(c, 'requirements.md'), reqMd('FR-07', '改后的标题') + '\n### FR-08: 新增需求\n#### 场景：默认\n')
  const r3 = indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h3' })
  assert.equal(r3.written.length, 1, '只补 FR-08')
})

test('P1-3 FR 身份对齐：无锚存量不按标题静默判已索引——身份不明显式 warning，重跑走 (变更名, 局部号) 口径', () => {
  const f = mk('ms-frnoanchor', 'numeric')
  const c = f.mkChange('chg-noanchor', reqMd('FR-07', '无锚存量'))
  indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h1' })
  // 抹掉全文锚行模拟存量无锚形态（平台仓 2 条）
  const p = join(f.knowledgeRoot, 'fr', 'unmapped.md')
  writeFileSync(p, readFileSync(p, 'utf8').split('\n').filter((l) => !l.startsWith('全文：')).join('\n'))
  const r2 = indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h2' })
  assert.ok(r2.warnings.some((w) => w.includes('无锚') && w.includes('身份不明')), `身份不明显式报告（实际 ${JSON.stringify(r2.warnings)}）`)
  assert.equal(r2.written.length, 1, '无锚存量不再被静默判定已索引（旧实现按标题兜底 → 0 新增）')
  assert.ok(r2.warnings.some((w) => w.includes('FR-07') || w.includes('无锚存量')), 'warning 携带具体条目标识')
})

test('P1-3 FR 身份对齐：无锚存量同标题不同局部号 → 不得按标题静默过滤（FR-08 必须索引）', () => {
  const f = mk('ms-frtitle', 'numeric')
  const c = f.mkChange('chg-title', reqMd('FR-07', '同一标题'))
  indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h1' })
  // 抹掉全文锚模拟存量无锚（旧实现此时把「同一标题」记入标题键 → 同标题 FR-08 被静默过滤）
  const p = join(f.knowledgeRoot, 'fr', 'unmapped.md')
  writeFileSync(p, readFileSync(p, 'utf8').split('\n').filter((l) => !l.startsWith('全文：')).join('\n'))
  writeFileSync(join(c, 'requirements.md'), reqMd('FR-07', '同一标题') + '\n### FR-08: 同一标题\n#### 场景：默认\n')
  const r2 = indexRequirements({ changeDir: c, knowledgeRoot: f.knowledgeRoot, headHash: 'h2' })
  assert.ok(r2.written.length >= 1, '无锚存量不得再按标题兜底把同标题 FR-08 判为已索引（旧实现 written=0）')
  assert.ok(r2.warnings.some((w) => w.includes('身份不明')), '无锚存量身份不明显式报告')
  const all = heads(f.knowledgeRoot, 'fr', 'unmapped').filter((l) => l.startsWith('## FR-'))
  assert.equal(all.length, 3, `原 1 条 + 未索引判定后补 2 条（FR-07 身份未知重发 + FR-08 新发）；实际 ${JSON.stringify(all)}`)
})

test('config-validate：knowledge.mint_scheme 登记为 enum；hash 值零 warn；越界值 error', () => {
  const ok = validateLocalYamlContent('knowledge:\n  mint_scheme: hash\n')
  assert.equal(ok.errors.length, 0)
  assert.ok(!ok.warnings.some((w) => w.includes('mint_scheme')), `hash 值零 warn（实际 ${JSON.stringify(ok.warnings)}）`)
  const num = validateLocalYamlContent('knowledge:\n  mint_scheme: numeric\n')
  assert.ok(!num.warnings.some((w) => w.includes('mint_scheme')), 'numeric 值零 warn')
  const bad = validateLocalYamlContent('knowledge:\n  mint_scheme: bogus\n')
  assert.ok(bad.errors.some((e) => e.includes('mint_scheme')), '越界值 error')
})
