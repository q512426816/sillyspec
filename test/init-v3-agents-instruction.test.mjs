import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

test('初始化模板与 AGENTS/命令卡/SKILL 同步 v3 协议描述', () => {
  const files = [
    'templates/agents-instruction.md',
    'AGENTS.md',
    'assets/command-cards/flow.md',
    '.claude/commands/sillyspec/flow.md',
    '.claude/skills/sillyspec-flow/SKILL.md',
  ]
  for (const f of files) {
    const t = read(f)
    assert.match(t, /轻量道文档协议 v3/, `${f} 缺 v3 协议说明`)
    assert.match(t, /risk-recheck/, `${f} 缺 risk-recheck 说明`)
    assert.match(t, /doc_protocol|--doc-protocol/, `${f} 缺 v3 开关/回退说明`)
  }
  // 2026-12-29-minimum-sufficient-routing task-06：CLAUDE.md / .claude/CLAUDE.md 迁移为 @AGENTS.md 指针
  // ——v3 协议正文统一在 AGENTS.md（单向导入，防双写口径漂移；指针文件只校验指向）。
  for (const f of ['CLAUDE.md', '.claude/CLAUDE.md']) {
    assert.match(read(f), /(^|\n)@AGENTS\.md\b/, `${f} 应指向 @AGENTS.md（v3 协议正文在 AGENTS.md）`)
  }
  const tpl = read('templates/agents-instruction.md')
  assert.match(tpl, /全部不相关：<依据>/, '模板含风险自判简写规则')
  assert.match(tpl, /task tick/, '模板含多任务逐格勾选引导')
})
