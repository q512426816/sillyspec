// 2026-12-30-init-and-spec-experience-p1-3 FR-04：v3 design 结构单源 + 容错 + verify-drafts --fix
//
// 覆盖：四维全不相关（单行简写）；单维相关/多维相关/全相关；风险表已填但缺独立维度节 → --fix
// 补齐结构且不丢已有正文；别名维度标题（## 边界与并发）与半角「不适用:」容错；仅格式差异通过 /
// 实质缺失仍报未作答；重复同值行容错；已批准（spec_baseline）拒绝 --fix 改写且真实语义变更仍被
// 基线完整性拦截。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(ROOT, 'bin', 'sillyspec.js')
const DIM = {
  contract: '接口契约',
  boundaries: '边界与并发（盲维四问——每问必答，答不了即设计缺口）',
  risks: '风险与死路',
  entries: '入口与边界',
}
const QUESTIONS = {
  contract: ['动哪些函数/端点/命令/文件格式？动词前缀格式逐行写（done 时按行 git grep 对账）：- 新增 `sym` @src/path.js、- 删除 `sym` @src/path.js、- 改签名 `old(params)` → `new(params)` @src/path.js、- 行为：<自由文本>；无契约变更写「无接口变更」。'],
  risks: ['本方案最大的风险是什么？试过但放弃的方案及放弃理由？'],
  entries: ['逐行列出本功能的所有操作入口（新建/右键/拖拽/快捷键/刷新/切换/多实例/移动端/并行会话——开放集，按实际枚举）及其改动后预期行为。确定性：高=有既有 FR/文档/代码依据并在依据列注明；低=待用户裁决（approve 前用 AskUserQuestion 问用户落 decisions.md D-xxx 并在依据列引用，或确认无歧义改高填依据）。表格至少一行数据，纯文档/无行为入口的变更写「不适用：<理由>」单行。'],
}

const roots = []
function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'v3fix-'))
  roots.push(cwd)
  const git = (...a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  git('init', '-q')
  git('config', 'user.email', 't@t')
  git('config', 'user.name', 't')
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  git('add', '.')
  git('commit', '-q', '-m', 'base')
  return cwd
}
function cli(cwd, args) {
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd, encoding: 'utf8', timeout: 120_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0', SILLYSPEC_GRAPH_WARM_BG: '0', SILLYSPEC_SYNC_BG: '0' },
  })
}
const changeDir = (cwd, c) => join(cwd, '.sillyspec', 'changes', c)

function startChange(cwd, change) {
  const r = cli(cwd, ['flow', 'start', '--change', change, '--input', '结构夹具变更立项标题\n\n成功标准：\n- 示例成功标准'])
  assert.equal(r.status, 0, `flow start 失败: ${r.stderr}`)
}
const REQ = (change) => `---
author: t
---
# 需求规格（Requirements）— ${change}

## 功能需求

### FR-01: 示例成功标准

- 行为规定：复用成功标准原文

## 测试绑定（每条 FR 至少一行——\`FR-NN: test/路径「用例名」\`；空行/待填在 flow done 拒收）

FR-01: 不适用：结构夹具
`
function writeReq(cwd, change) { writeFileSync(join(changeDir(cwd, change), 'requirements.md'), REQ(change)) }
function writeDesign(cwd, change, text) { writeFileSync(join(changeDir(cwd, change), 'design.md'), text) }
function readDesign(cwd, change) { return readFileSync(join(changeDir(cwd, change), 'design.md'), 'utf8') }
function rows(map) {
  // map: { contract?: ['相关'|'不相关', basis], ... } → 风险自判表文本
  const parts = Object.entries(DIM).map(([k, heading]) => {
    const v = map[k]
    return v ? `| ${heading} | ${v[0]} | ${v[1]} |` : `| ${heading} |  |  |`
  })
  return ['| 维度 | 相关性 | 依据 |', '|---|---|---|', ...parts].join('\n')
}
const APPROACH = ['## 做法概述', '', '本变更怎么解决问题？改哪里、为什么选这个方案（一两段）。', '', '方案：只改夹具文档。'].join('\n')
const FILELIST = ['## 文件变更清单', '', '| 操作 | 文件路径 | 说明 |', '|---|---|---|', '| 修改 | docs/a.md | 说明 |'].join('\n')

function verify(cwd, change, extra = []) {
  return cli(cwd, ['flow', 'verify-drafts', '--change', change, ...extra])
}
function verifyJson(cwd, change, extra = []) {
  const r = verify(cwd, change, [...extra, '--json'])
  let data = null
  try { data = JSON.parse(r.stdout) } catch { /* 非 JSON（异常）→ null */ }
  return { ...r, data }
}

test.onFinish?.(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* best-effort */ } } })

test('v3 四维全不相关：单行简写通过（无需维度节）', () => {
  const cwd = makeRepo()
  const change = '2026-12-30-v3fix-all-no'
  startChange(cwd, change)
  writeReq(cwd, change)
  writeDesign(cwd, change, [APPROACH, '', '## 风险自判', '', '全部不相关：纯文档与夹具，无接口/并发/风险/入口变化。', '', FILELIST, ''].join('\n'))
  const r = verifyJson(cwd, change)
  assert.equal(r.status, 0, `全不相关应通过: ${r.stderr}\n${r.stdout}`)
  assert.equal(r.data.passed, true)
})

test('风险表已填写但缺少独立章节：--fix 自动补齐结构且保留已有正文，实质作答仍需自己写', () => {
  const cwd = makeRepo()
  const change = '2026-12-30-v3fix-missing-sections'
  startChange(cwd, change)
  writeReq(cwd, change)
  const origBody = ['## 自写节：背景备注', '', '这一段不是受管结构，--fix 必须原样保留。'].join('\n')
  // 四维全相关 + 入口与边界重复同值行（容错）+ 无任何维度节
  const designText = [
    APPROACH, '', '## 风险自判', '', '> 四维全不相关时可单行写「全部不相关：<共享依据>」；表格与简写不得混用。', '',
    rows({
      contract: ['相关', '新增只读脚本入口'],
      boundaries: ['相关', '并发调用与中断'],
      risks: ['相关', '存在放弃方案'],
      entries: ['相关', '多入口'],
    }).replace(`| ${DIM.entries} | 相关 | 多入口 |`, `| ${DIM.entries} | 相关 | 多入口 |\n| ${DIM.entries} | 相关 | 多入口 |`),
    '', origBody, '', FILELIST, '',
  ].join('\n')
  writeDesign(cwd, change, designText)

  // 1) 未修复前：缺 4 个相关维度节（重复同值行不报维度重复；问题原文不再是违规）
  const before = verifyJson(cwd, change)
  assert.equal(before.status, 1, '缺维度节应未通过')
  const lack = before.data.violations.filter((v) => v.includes('缺少相关维度节'))
  assert.equal(lack.length, 4, `应报 4 个缺维度节（实际 ${JSON.stringify(before.data.violations)}）`)
  assert.ok(!before.data.violations.some((v) => v.includes('维度重复')), '同值重复行容错不报重复')
  assert.ok(!before.data.violations.some((v) => v.includes('缺少问题原文')), 'v3 不再强制问题原文逐字在场')

  // 2) --fix：补齐 4 个维度节骨架（含逐字问题原文），不改写已有正文
  const fixed = verifyJson(cwd, change, ['--fix'])
  assert.equal(fixed.data.fix.requested, true)
  assert.equal(fixed.data.fix.applied, true, '应写入结构补齐')
  assert.deepEqual(
    ['dimension-section:contract', 'dimension-section:boundaries', 'dimension-section:risks', 'dimension-section:entries'].every((k) => fixed.data.fix.inserted.includes(k)), true,
    `补齐清单: ${JSON.stringify(fixed.data.fix.inserted)}`,
  )
  const after = readDesign(cwd, change)
  for (const line of designText.split('\n')) {
    if (line.trim() === '') continue
    assert.ok(after.includes(line), `已有正文逐行保留: ${line}`)
  }
  for (const h of [DIM.contract, DIM.boundaries, DIM.risks, DIM.entries]) assert.ok(after.includes(`## ${h}`), `补齐维度节标题: ${h}`)
  assert.ok(after.includes(QUESTIONS.contract[0]), '补齐接口契约问题原文')
  assert.ok(after.includes(QUESTIONS.risks[0]), '补齐风险与死路问题原文')
  // 补齐后剩余违规仅为实质「未作答」（不自动编造答案）
  assert.equal(fixed.status, 1, '缺口水位仍应由实质作答决定')
  const remaining = fixed.data.violations
  assert.equal(remaining.filter((v) => v.includes('未作答')).length, 4, `剩余应只报未作答×4（实际 ${JSON.stringify(remaining)}）`)
  assert.ok(!remaining.some((v) => v.includes('缺少相关维度节')), '缺维度节违规已消失')

  // 3) --fix 幂等：再跑一次零写入
  const again = verifyJson(cwd, change, ['--fix'])
  assert.equal(again.data.fix.applied, false, '已完整结构二次 --fix 零写入')
  assert.equal(readDesign(cwd, change), after, '文件内容不变')

  // 4) 填实质作答后通过
  let filled = after
  filled = filled.replace(/(## 接口契约\n(?:> [^\n]*\n)+)/, '$1\n无接口变更\n')
  filled = filled.replace(/(## 风险与死路\n(?:> [^\n]*\n)+)/, '$1\n最大风险：文档漂移；放弃方案：逐条扫描。\n')
  filled = filled.replace(/(## 入口与边界\n(?:> [^\n]*\n)+)/, '$1\n\n| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |\n|---|---|---|---|---|\n| flow 命令 | 正常执行 | 高 | FR-01 | — |\n')
  filled = filled.replace(/## 边界与并发（盲维四问——每问必答，答不了即设计缺口）\n(?:(?:> [^\n]*\n)+)\n?/, (m) =>
    `${m}\n1. 乱序到达：成立。\n2. 并发写：无写盘。\n3. 切换中断：安全。\n4. 作用域：本仓内。\n`)
  writeDesign(cwd, change, filled)
  const done = verifyJson(cwd, change)
  assert.equal(done.status, 0, `补齐作答后应通过: ${JSON.stringify(done.data && done.data.violations)}\n${done.stderr}`)
})

test('单维相关只补对应维度节；别名标题与半角「不适用:」容错；缺问题原文不误报', () => {
  const cwd = makeRepo()
  const change = '2026-12-30-v3fix-single-alias'
  startChange(cwd, change)
  writeReq(cwd, change)
  // 仅「接口契约」相关；其余不相关。手写别名标题节（无问题原文）+ 边界与并发别名节也有实质作答
  const d1 = [
    APPROACH, '', '## 风险自判', '',
    rows({
      contract: ['相关', '改导出'],
      boundaries: ['不相关', '无并发写'],
      risks: ['不相关', '无取舍'],
      entries: ['不相关', '无行为入口'],
    }), '',
    '## 接口契约', '', '无接口变更', '',
    FILELIST, '',
  ].join('\n')
  writeDesign(cwd, change, d1)
  const r1 = verifyJson(cwd, change)
  assert.equal(r1.status, 0, `单维相关 + 无问题原文应通过: ${JSON.stringify(r1.data && r1.data.violations)}\n${r1.stderr}`)

  // --fix：唯一相关的维度节已存在（仅缺问题原文锚）→ 只补问题锚，不追加多余维度节
  const f1 = verifyJson(cwd, change, ['--fix'])
  assert.ok(!f1.data.fix.inserted.some((k) => k.startsWith('dimension-section:')), '单维已展开时不追加多余维度节')
  assert.equal(f1.data.fix.applied, true, '缺问题锚时 --fix 只补问句模板')
  assert.deepEqual(f1.data.fix.inserted, ['questions:contract'])
  assert.equal(verifyJson(cwd, change).status, 0, '补问句后仍通过（实质作答未被破坏）')

  // 别名标题 `## 边界与并发` 等价识别（相关 + 有作答）；入口节用半角 `不适用:` 豁免
  const d2 = [
    APPROACH, '', '## 风险自判', '',
    rows({
      contract: ['不相关', '无变化'],
      boundaries: ['相关', '并发写'],
      risks: ['不相关', '无'],
      entries: ['相关', '无行为入口'],
    }), '',
    '## 边界与并发', '', '1. 乱序：成立。', '2. 并发写：无写入。', '3. 中断：安全。', '4. 作用域：本仓。', '',
    '## 入口与边界', '', '不适用: 纯库函数无操作入口。', '',
    FILELIST, '',
  ].join('\n')
  writeDesign(cwd, change, d2)
  const r2 = verifyJson(cwd, change)
  assert.equal(r2.status, 0, `别名维度标题 + 半角豁免应通过: ${JSON.stringify(r2.data && r2.data.violations)}\n${r2.stderr}`)
})

test('仅格式差异（缺问题原文）通过；实质缺失（做法概述空）仍报未作答', () => {
  const cwd = makeRepo()
  const change = '2026-12-30-v3fix-format-vs-subst'
  startChange(cwd, change)
  writeReq(cwd, change)
  writeDesign(cwd, change, [
    '## 做法概述', '', '本变更怎么解决问题？改哪里、为什么选这个方案（一两段）。', '',
    '## 风险自判', '', '全部不相关：夹具。', '', FILELIST, '',
  ].join('\n'))
  const r1 = verifyJson(cwd, change)
  assert.equal(r1.status, 1)
  assert.ok(r1.data.violations.some((v) => v.includes('做法概述') && v.includes('未作答')), '空做法概述仍报实质缺失')

  // 补上实质作答（不含任何维度节）→ 通过（无问题原文不报）
  writeDesign(cwd, change, [
    '## 做法概述', '', '本变更怎么解决问题？改哪里、为什么选这个方案（一两段）。', '', '方案：夹具补齐。', '',
    '## 风险自判', '', '全部不相关：夹具。', '', FILELIST, '',
  ].join('\n'))
  const r2 = verifyJson(cwd, change)
  assert.equal(r2.status, 0, `仅格式差异应通过: ${JSON.stringify(r2.data && r2.data.violations)}`)
})

test('已批准（spec_baseline）拒绝 --fix 改写；真实语义变更仍触发基线完整性拦截', () => {
  const cwd = makeRepo()
  const change = '2026-12-30-v3fix-approved'
  startChange(cwd, change)
  writeReq(cwd, change)
  writeDesign(cwd, change, [
    APPROACH, '', '## 风险自判', '', '全部不相关：夹具。', '', FILELIST, '',
  ].join('\n'))
  const ap = cli(cwd, ['flow', 'approve', '--change', change, '--user-confirmed'])
  assert.equal(ap.status, 0, `approve 应通过: ${ap.stdout}\n${ap.stderr}`)
  const approvedText = readDesign(cwd, change)

  // 已批准后 --fix：不适用、零写盘（人类输出含拒绝原因；JSON 输出 fix.applied=false）
  const fixTry = verifyJson(cwd, change, ['--fix'])
  assert.equal(fixTry.data.fix.applied, false, '已批准拒绝结构自动改写')
  assert.equal(readDesign(cwd, change), approvedText, '已批准正文零改动')
  const fixHuman = verify(cwd, change, ['--fix'])
  assert.match(fixHuman.stderr, /--fix 不适用/, '拒绝原因可见（人类输出）')
  assert.equal(readDesign(cwd, change), approvedText, '人类输出路径同样零改动')

  // 真实语义变更（改已批准块正文）→ verify-drafts 报 spec_baseline 块被修改；--fix 不得抹平
  const mutated = approvedText.replace('全部不相关：夹具。', '全部不相关：改成另一套说辞。')
  writeDesign(cwd, change, mutated)
  const drift = verifyJson(cwd, change, ['--fix'])
  assert.equal(drift.data.fix.applied, false, '漂移态 --fix 不改写冻结块')
  assert.ok(drift.data.violations.some((v) => v.includes('spec_baseline 块被修改')), `应报基线块被修改: ${JSON.stringify(drift.data.violations)}`)
  assert.equal(readDesign(cwd, change), mutated, '--fix 不替用户回滚/重写正文')
})
