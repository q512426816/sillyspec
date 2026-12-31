/**
 * verify-retire-template-cards.test.mjs — verify 退役补遗：init 模板 / 仓根 SKILL.md /
 * 命令卡 / 卡名单与阶段机（四阶段）同口径的守护锚
 * （2026-11-29-verify-retire-template-cards FR-01~FR-04）
 *
 * 背景：2026-11-26-verify-stage-retire 的文档镜像任务覆盖了 AGENTS.md / CLAUDE.md /
 * .claude/skills，但漏了 init 模板 templates/agents-instruction.md:15（平台仓坑
 * 2026-11-29-agents-template-stale-verify-stage 实证：各工作区 init 生成的 AGENTS.md 仍教
 * Agent 走 run verify，而阶段机已注销 verify）、仓根 SKILL.md 流程链、assets/command-cards
 * 的 flow 卡与已失效的 run-verify 卡（COMMAND_CARD_NAMES 仍注册）。本测试把这些入口面与
 * 阶段机口径锁死——漏扫正是因为此前没有锚。
 *
 * 注：src/stages prompt 文案、docs/prompt 镜像、.claude/skills 由并行变更
 * 2026-11-29-verify-retire-residual-sweep 负责，不在本测试范围。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { COMMAND_CARD_NAMES, readCardAssets } from '../src/command-cards.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')

/** 选道表「大改动」行（AGENTS.md 与模板同一前缀，逐字同款是设计语义——AGENTS.md 由 init 从模板生成） */
const routeRow = (text) => {
  const row = text.split('\n').find((l) => l.startsWith('| 大改动：'))
  return row || null
}

test('FR-01：模板与 AGENTS.md 不再出现 verify 阶段指路', () => {
  for (const rel of ['templates/agents-instruction.md', 'AGENTS.md']) {
    const t = read(rel)
    assert.doesNotMatch(t, /→ verify →|execute → verify → archive/, `${rel} 无 verify 流程节点`)
    assert.doesNotMatch(t, /run verify/, `${rel} 无 run verify 指路`)
  }
  // 选道表若仍存在「大改动」行，须与 AGENTS.md 逐字同款且不含 verify
  const row = routeRow(read('templates/agents-instruction.md'))
  if (row) {
    assert.equal(row, routeRow(read('AGENTS.md')), '模板与 AGENTS.md「大改动」行逐字一致')
    assert.match(row, /run brainstorm → plan → execute → archive/, '完整流程为四阶段')
    assert.doesNotMatch(row, /verify/, '大改动行不再出现 verify 字样')
  }
})

test('FR-01：模板全文不含「execute → verify → archive」序列与「完整流程五阶段」', () => {
  const tpl = read('templates/agents-instruction.md')
  assert.doesNotMatch(tpl, /execute → verify → archive/, '无五阶段序列')
  assert.doesNotMatch(tpl, /完整流程五阶段/, '无「完整流程五阶段」字样')
})

test('FR-02：SKILL.md description 与完整工作流三行流程链均为四阶段', () => {
  const skill = read('SKILL.md')
  const desc = skill.split('\n').find((l) => l.startsWith('description:'))
  assert.ok(desc, 'frontmatter 有 description')
  assert.match(desc, /scan → brainstorm → plan → execute → archive/, 'description 流程链四阶段')
  const wf = skill.split('\n').filter((l) => /^(复杂变更（完整流程）|绿地|棕地)：/.test(l))
  assert.equal(wf.length, 3, '完整工作流段三行流程链在场')
  for (const l of wf) {
    assert.match(l, /brainstorm → plan → execute → archive/, `四阶段链：${l.slice(0, 20)}`)
    // 「verify 已退役」是合法退役指路语（与 AGENTS.md 同口径）——只禁流程节点
    assert.doesNotMatch(l, /→ verify →/, `无 verify 流程节点：${l.slice(0, 20)}`)
  }
})

test('FR-02：SKILL.md 全文不再指路 verify 阶段 / run verify / /sillyspec:verify', () => {
  const skill = read('SKILL.md')
  assert.doesNotMatch(skill, /run verify/, '无 run verify 命令')
  assert.doesNotMatch(skill, /\/sillyspec:verify/, '无 /sillyspec:verify 技能行')
  assert.doesNotMatch(skill, /→ verify →/, '无 verify 流程节点')
})

test('FR-03：flow 命令卡完整流程指路为四阶段、不含「五阶段」', () => {
  const card = read('assets/command-cards/flow.md')
  assert.doesNotMatch(card, /五阶段/, 'flow 卡无「五阶段」')
  assert.match(card, /完整四阶段/, 'flow 卡大改动指路为「完整四阶段」')
})

test('FR-04：run-verify 命令卡已删且 COMMAND_CARD_NAMES 不含 run-verify', () => {
  assert.equal(existsSync(join(ROOT, 'assets', 'command-cards', 'run-verify.md')), false, 'run-verify.md 不在包内资产')
  assert.equal(COMMAND_CARD_NAMES.includes('run-verify'), false, '名单不含 run-verify')
  assert.equal(readCardAssets().has('run-verify'), false, 'readCardAssets 不含 run-verify')
  // 其余阶段卡与工具卡保留（名单收缩只动 run-verify 一项）
  for (const n of ['flow', 'run-brainstorm', 'run-plan', 'run-execute', 'run-archive', 'status', 'push']) {
    assert.equal(COMMAND_CARD_NAMES.includes(n), true, `名单保留 ${n}`)
  }
})
