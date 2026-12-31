/**
 * flow-done-advisory-summary.test.mjs — FR-03 收口输出：状态/必须做的事/唯一续跑 + 提醒去重 + 授权结束态
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const { collectCloseoutPreflight } = await import(pathToFileURL(join(ROOT, '..', 'src', 'flow-preflight.js')).href)
const { renderArchiveBreakpointLine } = await import(pathToFileURL(join(ROOT, '..', 'src', 'flow.js')).href)

test('① 预检 advisories 同 message 合并去重且保序', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'fas-'))
  try {
    const specBase = join(cwd, '.sillyspec')
    const change = 'c'
    const dir = join(specBase, 'changes', change)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'design.md'), '# D\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 新增 | a.js | x |\n')
    const st = { tier: 'thin', doc_protocol: 'v3', spec_approved: true, substeps: {} }
    const adv = [{ id: 'fr-rot', message: '提醒A' }, { id: 'fr-rot', message: '提醒A' }, { id: 'x', message: '提醒B' }]
    const pre = await collectCloseoutPreflight({ cwd, specBase, change, st, anchor: null, designExists: true, validity: { nextAction: null }, advisories: adv })
    assert.equal(pre.advisories.length, 2, '重复 message 合并为一条')
    assert.deepEqual(pre.advisories.map((a) => a.message), ['提醒A', '提醒B'])
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('② 授权态结束状态不新增确认（renderArchiveBreakpointLine 分岔保留）', () => {
  const authorized = renderArchiveBreakpointLine({ st: { mode: 'thin', autopilot: true } })
  assert.ok(authorized.includes('已按用户授权直接归档'), `授权态直出结束状态：${authorized}`)
  assert.ok(!authorized.includes('AskUserQuestion'), '授权态不再要求问询')
  const unauth = renderArchiveBreakpointLine({ st: { mode: 'thin' } })
  assert.ok(unauth.includes('归档断点') && unauth.includes('AskUserQuestion'), '未授权保持既有提示')
})

test('③ flow done 输出接线：状态/唯一续跑首行、必须做的事标题、提醒详情入口、授权结束状态行', () => {
  const src = readFileSync(join(ROOT, '..', 'src', 'flow.js'), 'utf8')
  assert.ok(src.includes('📌 状态：'), '状态+唯一续跑摘要行在场')
  assert.ok(src.includes('唯一续跑方式：sillyspec flow done --change'), '唯一续跑方式在场')
  assert.ok(src.includes('项必须做的事'), '预检阻断段标题改为必须做的事')
  assert.ok(src.includes('详情：sillyspec knowledge fr-rot --change'), 'FR 提醒附详情入口（知识命令）')
  assert.ok(src.includes('详情：sillyspec flow status --change'), 'FR 待分析提醒附详情入口（flow status --json）')
  assert.ok(src.includes('结束状态：已归档完成（按用户授权显示——无需新增结束确认）'), '授权态结束状态行在场')
})
