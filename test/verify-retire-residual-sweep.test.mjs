/**
 * verify-retire-residual-sweep.test.mjs — verify 退役残留清扫 grep 护栏
 * （2026-11-29-verify-retire-residual-sweep FR-02 / FR-03 / FR-04 / FR-06）
 *
 * 护栏口径：现行指路短语零命中（历史注记 / 退役说明白名单），退役指路语在位。
 * 行为级枚举（STAGE_BURST_STAGES/STAGE_WALL_STAGES 去 verify、watcher 事件归桶）由
 *   test/stage-machine-verify-retired.test.mjs + test/stage-wall.test.mjs + test/watcher.test.mjs 覆盖。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

// 合法历史 / 退役注记行（含这些词的命中不视为现行指路）——覆盖「原 verify」「已随阶段退役」「迁自」「R9 历史数据」等
const LEGIT = /退役|已删|已随|原 verify|原由|原为|历史|当时|迁自|曾|R9|阶段前|保留历史/

// 递归列出某目录下 .js（返回相对 ROOT 的 posix 路径）
function jsUnder(dir) {
  const out = []
  const walk = (d) => {
    for (const e of readdirSync(join(ROOT, d), { withFileTypes: true })) {
      const p = `${d}/${e.name}`
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.js')) out.push(p)
    }
  }
  walk(dir)
  return out
}

// 扫描给定相对路径集合，返回匹配禁用正则且非合法注记的行（file:line  文本）
function scan(files, re) {
  const out = []
  for (const f of files) {
    read(f).split('\n').forEach((ln, i) => {
      if (re.test(ln) && !LEGIT.test(ln)) out.push(`${f}:${i + 1}  ${ln.trim().slice(0, 110)}`)
    })
  }
  return out
}

// ── FR-06 / FR-02：src 现行 verify 指路短语零命中 ──
test('FR-02/FR-06 src：现行 verify 指路短语零命中（历史注记白名单）', () => {
  const bad = scan(
    jsUnder('src'),
    /完整五阶段|run verify --change|verify 阶段会硬拦|verify 阶段兜底|verify --done 收口|verify 探针 5 消费|verify 阶段写入/
  )
  assert.deepEqual(bad, [], 'src 仍含现行 verify 指路:\n' + bad.join('\n'))
})

// ── FR-02：src/stages prompt 原文无「run verify / 完整五阶段」现行指路 ──
test('FR-02 src/stages：prompt 原文无 run verify / 完整五阶段 / verify 探针', () => {
  const bad = scan(jsUnder('src/stages'), /run verify|完整五阶段|verify 探针/)
  assert.deepEqual(bad, [], 'src/stages 仍含现行 verify 指路:\n' + bad.join('\n'))
})

// ── FR-06：退役指路语在位（run verify 路由到「verify 阶段已退役」）──
test('FR-06 退役指路语在位：command.js 打印 verify 阶段已退役', () => {
  assert.match(read('src/run/command.js'), /verify 阶段已退役/, 'command.js 必须保留 verify 退役指路语')
})

// ── FR-03：现行文档阶段序列 / 阶段表无 verify 现行指路 ──
test('FR-03 现行文档：无 → verify / 五阶段 / run verify / verify 阶段(会|兜底|写入|消费)', () => {
  const files = [
    'README.md',
    'docs/revision-mode.md',
    'docs/sillyspec/file-lifecycle.md',
    'docs/sillyspec/file-lifecycle/stage-artifacts.md',
    'docs/sillyspec/file-lifecycle/storage-and-state.md',
    'docs/sillyspec/interface-contract.md',
    'docs/sillyspec/architecture-4a.md',
    'docs/sillyspec/platform-interface-map.md',
    'docs/sillyspec/noai-ir-roadmap.md',
    'docs/prompt/README.md',
    'docs/prompt/brainstorm.md',
    'docs/prompt/plan.md',
    'docs/prompt/execute.md',
    'docs/prompt/quick.md',
    'docs/prompt/archive.md',
  ]
  const bad = scan(files, /→\s*verify|完整五阶段|run verify|verify 阶段(?:会|兜底|写入|消费)/)
  assert.deepEqual(bad, [], '现行文档仍含 verify 指路:\n' + bad.join('\n'))
})

// ── FR-04：五个 SKILL.md 无 verify 阶段现行指路 ──
test('FR-04 skills：auto/continue/flow/execute/doctor 无 run verify / 五阶段 / verify 阶段现行指路', () => {
  const files = ['auto', 'continue', 'flow', 'execute', 'doctor'].map((n) => `.claude/skills/sillyspec-${n}/SKILL.md`)
  const bad = scan(files, /run verify|完整五阶段|verify 阶段(?:会|兜底|写入|消费)/)
    .filter((l) => !/cannot_verify/.test(l))
  assert.deepEqual(bad, [], 'skills 仍含 verify 阶段指路:\n' + bad.join('\n'))
})
