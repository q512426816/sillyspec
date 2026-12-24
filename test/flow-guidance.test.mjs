/**
 * flow 收口指引不再教 reset --soft（2026-10-23-push-squash task-06 / FR-06）
 *
 * reset --soft 会把共享暂存区内容卷进压扁提交；官方入口统一为 sillyspec push。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))

test('flow done 指引：不再出现 reset --soft 压扁命令，改为 sillyspec push', () => {
  const flow = readFileSync(join(ROOT, '..', 'src', 'flow.js'), 'utf8')
  assert.equal(flow.includes('git reset --soft ${st.baseline_commit'), false, '旧的 reset --soft 动态命令必须退役')
  assert.match(flow, /sillyspec push 压扁本地未推送提交/)
  assert.match(flow, /git 中间提交归档后用 sillyspec push 压扁并推送/)
  assert.match(flow, /Git 中间提交归档后用 sillyspec push 压扁并推送/)
})

test('AGENTS 模板注入推送纪律', () => {
  const tpl = readFileSync(join(ROOT, '..', 'templates', 'agents-instruction.md'), 'utf8')
  assert.match(tpl, /推送前压扁/)
  assert.match(tpl, /sillyspec push/)
  assert.match(tpl, /git reset --soft/)
})

test('入口表与契约格式横幅引导（2026-11-29-flow-entry-table-acceptance FR-14）', async () => {
  const src = readFileSync(join(ROOT, '..', 'src', 'flow.js'), 'utf8')
  assert.ok(src.includes('design.md 五节（做法/接口契约/边界并发四问/风险/入口与边界）每节至少一行'), '红线②五节措辞')
  assert.ok(src.includes('确定性：高=有既有 FR/文档/代码依据并在依据列注明'), '第五节填写规则行')
  assert.ok(src.includes('低=待用户裁决（approve 拒批'), '低行裁决指引')
  assert.ok(src.includes('接口契约节动词前缀格式（done 按行 git grep 对账，偏离阻断）'), '契约格式行')
  assert.ok(src.includes('- 新增 \\`sym\\` @src/path.js'), '契约行示例（源码反引号转义形态）')
  assert.ok(src.includes('🫸 验收门预告'), '验收预告行')
  assert.ok(src.includes('先 flow status 预呈现清单'), 'status 预呈现指引')
  assert.ok(!src.includes('design.md 四节（做法/接口契约/边界并发四问/风险）每节至少一行'), '旧四节红线措辞退场')
})

test('收口单次问询口径（2026-12-24-closeout-single-ask FR-01/FR-03）', () => {
  const src = readFileSync(join(ROOT, '..', 'src', 'flow.js'), 'utf8')
  assert.ok(src.includes('与断点②收口确认合并为同一次 AskUserQuestion'), '源码含合并单次问询口径')
  assert.ok(src.includes('不连续问两次'), '源码含不连续问两次语义')
  assert.ok(src.includes('self/agent/skip/继续修'), '源码含四选项覆盖')
  const card = readFileSync(join(ROOT, '..', 'assets', 'command-cards', 'flow.md'), 'utf8')
  assert.ok(card.includes('合并为同一次'), '命令卡含合并口径')
  assert.ok(card.includes('不连续问两次'), '命令卡含不连续问两次语义')
  const skill = readFileSync(join(ROOT, '..', '.claude', 'skills', 'sillyspec-flow', 'SKILL.md'), 'utf8')
  assert.ok(skill.includes('合并为同一次 AskUserQuestion'), 'SKILL 含合并口径')
  assert.ok(skill.includes('不连续问两次'), 'SKILL 含不连续问两次语义')
})
