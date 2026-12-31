// 2026-12-30-init-and-spec-experience-p1-3 FR-07：指引面文案与 CLI 行为一致
//
// 钉住：标题 10-30 为建议（旧「硬区间必须」退场）；design 结构文案按 v3 口径（旧「四节/五节」
// 矛盾措辞退场）；verify-drafts --fix 与 init 缺省 local.yaml 在模板/skill/命令卡/CLI 帮助与横幅
// 同步可见；v2 协议文案保留（按 doc_protocol 渲染）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8')

test('模板/skill/命令卡：标题建议口径 + v3 design 结构 + --fix + init local.yaml 同步', () => {
  // AGENTS 模板（原则级精简版 + 本变更补回两条 MUST 口径）：不残留矛盾旧措辞，且写明
  // --fix 与 init 默认 local.yaml 行为（FR-07）。
  const tpl = read('templates/agents-instruction.md')
  assert.ok(!tpl.includes('硬区间'), '模板不残留硬区间措辞')
  assert.ok(!tpl.includes('五节') && !tpl.includes('四节'), '模板不残留四节/五节矛盾措辞')
  assert.ok(tpl.includes('--route-basis'), '模板保留 --route-basis 原则')
  assert.ok(tpl.includes('Micro'), '模板保留 Micro 选道原则')
  assert.ok(tpl.includes('--fix'), '模板写明 verify-drafts --fix 结构补齐')
  assert.ok(tpl.includes('缺省生成最小可用 `.sillyspec/local.yaml`'), '模板写明 init 缺省生成最小 local.yaml')
  assert.ok(tpl.includes('标题 10-30 字为建议非硬门'), '模板写明标题建议口径')

  const skill = read('.claude/skills/sillyspec-flow/SKILL.md')
  assert.ok(skill.includes('建议 10-30 字'), 'skill 标题建议口径')
  assert.ok(!skill.includes('硬区间'), 'skill 不再写硬区间')
  assert.ok(!skill.includes('≤50 字'), 'skill 清除 ≤50 字旧口径（矛盾退场）')
  assert.ok(!skill.includes('design.md 五节作答'), 'skill 清除五节措辞')
  assert.ok(skill.includes('--fix'), 'skill 写入 --fix 结构补齐')
  assert.ok(skill.includes('做法概述') && skill.includes('风险自判'), 'skill 按 v3 结构描述 design')
  assert.ok(skill.includes('生成最小可用配置'), 'skill 写明 init 生成最小 local.yaml')

  const card = read('assets/command-cards/flow.md')
  assert.ok(card.includes('建议 10-30 字'), '命令卡标题建议口径')
  assert.ok(!card.includes('硬区间'), '命令卡不再写硬区间')
  assert.ok(!card.includes('design.md 五节作答'), '命令卡清除五节措辞')
  assert.ok(card.includes('verify-drafts --change <名> --fix'), '命令卡给出 --fix 命令')
  assert.ok(card.includes('做法概述') && card.includes('风险自判'), '命令卡按 v3 结构描述 design')
  assert.ok(card.includes('生成最小可用配置'), '命令卡写明 init 生成最小 local.yaml')
})

test('src 文案：硬区间措辞全退场；v3 横幅与 v2 分支并存；--fix 进入帮助/用法', () => {
  const flowSrc = read('src/flow.js')
  assert.ok(!flowSrc.includes('硬区间 10-30 必须'), 'flow.js 无硬区间必须措辞')
  assert.ok(flowSrc.includes('design「风险自判」表四维逐行填'), 'v3 横幅按风险自判表口径渲染')
  assert.ok(flowSrc.includes('--fix 只补齐缺失结构'), 'v3 横幅提示 --fix 语义')
  assert.ok(flowSrc.includes('design.md 五节（做法/接口契约/边界并发四问/风险/入口与边界）每节至少一行'), 'v2 协议分支保留原五节文案（按 doc_protocol 渲染）')
  assert.ok(flowSrc.includes('sillyspec flow verify-drafts --change <名> [--json] [--fix]'), '子命令用法行含 --fix')
  assert.ok(flowSrc.includes('verify-drafts --change <名> [--json] [--fix]（spec 面只读自查'), '兜底 usage 行含 --fix')

  // src 全域：不再残留「硬区间 10-30 必须」旧文案
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(dir, e.name)) : (e.name.endsWith('.js') ? [join(dir, e.name)] : []))
  for (const f of walk(join(ROOT, 'src'))) {
    const t = readFileSync(f, 'utf8')
    assert.ok(!t.includes('硬区间 10-30 必须'), `${f} 无硬区间必须措辞`)
    assert.ok(!t.includes('不合区间 flow start 拒启'), `${f} 无「不合区间拒启」旧口径`)
  }
})

test('file-lifecycle 同步：init 缺省 local.yaml / 前置检查聚合 / verify-drafts --fix 已登记', () => {
  const doc = read('docs/sillyspec/file-lifecycle.md')
  assert.ok(doc.includes('renderLocalYamlSkeleton'), '登记 init 与 detect 共用骨架序列化')
  assert.ok(doc.includes('flow-start-preflight.js'), '登记立项前置检查聚合模块')
  assert.ok(doc.includes('verify-drafts --fix'), '登记 verify-drafts --fix')
  assert.ok(doc.includes('2026-12-30-init-and-spec-experience-p1-3'), 'updated_at 记入本变更')
})

test('prompt 镜像同步：brainstorm 提示词标题建议口径与源码一致', () => {
  const src = read('src/stages/brainstorm.js')
  const doc = read('docs/prompt/brainstorm.md')
  const phrase = '建议 10-30 字、~20 字；过长自动提炼，过短不阻断'
  assert.ok(src.includes(phrase), 'brainstorm 源码新文案')
  assert.ok(doc.includes(phrase), 'docs/prompt 镜像逐字同步（_extract/_sync 产出）')
})
