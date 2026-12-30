import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

test('配置/命令卡/SKILL 同步 v3 协议描述', () => {
  const files = [
    'CLAUDE.md',
    '.claude/CLAUDE.md',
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
  const card = read('assets/command-cards/flow.md')
  assert.match(card, /全部不相关：<依据>/, '命令卡含风险自判简写规则')
  assert.match(card, /task tick/, '命令卡含多任务逐格勾选引导')
})
