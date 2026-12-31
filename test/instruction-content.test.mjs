// instruction-content.test.mjs — 指引内容面断言（2026-12-24-instruction-capability-sync task-06）
// 防复潮：源头缺口（skills 零 micro）与「测试文件即升档」旧口径回到任一消费入口。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const PKG = resolve(import.meta.dirname, '..')
const read = (rel) => readFileSync(join(PKG, rel), 'utf8')
const OLD_ESCALATION = /风险信号\/测试文件\/越界/

test('sillyspec-flow SKILL.md：description 含 micro 触发词，正文含 micro 选道段且钉智能选道新规则，体积在压缩截断线内', () => {
  const s = read('.claude/skills/sillyspec-flow/SKILL.md')
  const desc = s.match(/^description:\s*(.+)$/m)?.[1] || ''
  for (const kw of ['极简变更', '走 micro', '不用写三件文档']) assert.ok(desc.includes(kw), `description 应含触发词「${kw}」`)
  assert.match(s, /^## micro 极简变更选道/mu, '应含 micro 选道段')
  assert.ok(s.includes('flow start --micro'), '应给出 --micro 命令形态')
  assert.ok(s.includes('智能选道') && s.includes('--route-basis') && s.includes('routing: manual'), '钉智能选道新规则（默认开启/可关/记录依据）')
  assert.ok(!s.includes('禁止 agent 自行启用'), '不再写旧纪律「禁止 agent 自行启用」')
  assert.ok(Buffer.byteLength(s, 'utf8') <= 20_000, `SKILL.md ≤20000 字节压缩截断线（实际 ${Buffer.byteLength(s, 'utf8')}）`)
})

test('sillyspec-init SKILL.md：含「升级后刷新指引」段——--refresh-instructions / --prune-retired / --no-skills / --force-cards 作用 skills / 备份', () => {
  const s = read('.claude/skills/sillyspec-init/SKILL.md')
  assert.match(s, /升级后刷新指引/u)
  for (const kw of ['init --refresh-instructions', '--prune-retired', '--no-skills', '--force-cards', '.bak-v']) assert.ok(s.includes(kw), `应含「${kw}」`)
})

test('升档口径：命令卡不再出现「风险信号/测试文件/越界」并列即升档旧表述，改为测试弱化判定（D-005@v1）', () => {
  assert.ok(!OLD_ESCALATION.test(read('templates/agents-instruction.md')), '模板不应含旧口径「风险信号/测试文件/越界」')
  const card = read('assets/command-cards/flow.md')
  assert.ok(!OLD_ESCALATION.test(card), '命令卡不应含旧口径「风险信号/测试文件/越界」')
  assert.ok(card.includes('测试弱化'), '命令卡应含弱化口径')
  assert.ok(card.includes('同步修改既有断言不升档'), '命令卡应明示同步修改断言不升档')
})

test('变更命名统一：载体说明 AI 生成 YYYY-MM-DD-英文语义短语且不再推荐 --auto-name', () => {
  const files = [
    'templates/agents-instruction.md',
    'AGENTS.md',
    '.claude/skills/sillyspec-flow/SKILL.md',
    'assets/command-cards/flow.md',
    'docs/sillyspec/agent-profile-intelligent-routing.md',
  ]
  for (const rel of files) {
    const s = read(rel)
    assert.ok(s.includes('YYYY-MM-DD'), `${rel} 含 YYYY-MM-DD 命名格式`)
    assert.ok(s.includes('英文语义短语'), `${rel} 含英文语义短语命名规则`)
    assert.ok(!/--auto-name[`\s]*自动命名\s*<YYYY-MM-DD>-micro/.test(s), `${rel} 不再以 --auto-name 自动命名作为推荐`)
    assert.ok(!/--micro --auto-name/.test(s), `${rel} 不再出现 --micro --auto-name 推荐示例`)
  }
  // 2026-12-29-minimum-sufficient-routing task-06：CLAUDE.md / .claude/CLAUDE.md 迁移为 @AGENTS.md 指针
  // ——命名规则正文在 AGENTS.md，指针文件只校验指向（防双写漂移）。
  for (const rel of ['CLAUDE.md', '.claude/CLAUDE.md']) {
    assert.match(read(rel), /(^|\n)@AGENTS\.md\b/, `${rel} 应指向 @AGENTS.md（命名规则正文在 AGENTS.md）`)
  }
  const doc = read('docs/sillyspec/agent-profile-intelligent-routing.md')
  assert.ok(doc.includes('2026-12-25-add-project-readme'), '平台档案建议文案含语义化命名示例')
  assert.ok(!doc.includes('--auto-name'), '平台档案建议文案不再出现 --auto-name')
})

test('模板与卡仍含 micro 选道行与智能选道新规则；四文件不出现消费项目名（C7）', () => {
  const files = ['.claude/skills/sillyspec-flow/SKILL.md', '.claude/skills/sillyspec-init/SKILL.md', 'templates/agents-instruction.md', 'assets/command-cards/flow.md']
  for (const rel of files) {
    const s = read(rel)
    assert.ok(!/multi-agent-platform|qinyi/i.test(s), `${rel} 不应出现消费项目名 / 用户名`)
  }
  const tpl = read('templates/agents-instruction.md')
  assert.ok(tpl.includes('Micro') && tpl.includes('智能选道') && tpl.includes('--route-basis'), '模板含 Micro 优先与智能选道留痕要求')
})
