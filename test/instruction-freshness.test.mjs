/**
 * instruction-freshness 单测（2026-12-24-agent-instructions-refresh）：
 * T01 三态解析；T02 节级合并（同名节取新模板 / 非模板节逐字保留 / 围栏内 ## 不误切 / 纯散文保留 / CRLF 归一）；
 * T03 新鲜度判定五态 + flow start 提示文案一行。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const fr = await import(pathToFileURL(join(here, '..', 'src', 'instruction-freshness.js')).href)

const tmpRoots = []
function mk(prefix) { const d = mkdtempSync(join(tmpdir(), prefix)); tmpRoots.push(d); return d }
test.after(() => { for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })

const TEMPLATE = [
  '# Agent 指引',
  '',
  '## 项目说明',
  '模板项目说明 vNEW。',
  '',
  '## 选道（动手前先对号入座）',
  '- 用户显式授权极简变更（「micro / 极简 / 不用写三件文档」类原话）→ `flow start --micro`',
  '',
  '## 核心规则',
  '1. 模板核心规则 vNEW',
  '',
].join('\n')

const OLD_FULL = [
  '<!-- SillySpec v3.33.1 — 由 sillyspec init 生成，可自由编辑；重跑 init 同版本不更新 -->',
  '# Agent 指引',
  '',
  '## 项目说明',
  '模板项目说明 vOLD（用户在模板节内的手改会被替换）。',
  '',
  '## 选道（动手前先对号入座）',
  '| 旧选道表 | 无 micro |',
  '',
  '## 完成汇报格式',
  '仓特定节：回复以固定短语开头。',
  '',
  '```md',
  '## 代码块里的标题不是节',
  '```',
  '',
  '## 核心规则',
  '1. 模板核心规则 vOLD',
  '',
].join('\n')

test('T01：parseInstructionState——managed / full / unmarked 三态与 @AGENTS.md 指针识别', () => {
  assert.deepEqual(fr.parseInstructionState('<!-- SillySpec v4.0.1 START — 注入 -->\n内容\n<!-- SillySpec END -->'), { present: true, version: '4.0.1', mode: 'managed', claudePointer: false })
  assert.deepEqual(fr.parseInstructionState('<!-- SillySpec v3.33.1 — 由 sillyspec init 生成 -->\n# Agent 指引\n'), { present: true, version: '3.33.1', mode: 'full', claudePointer: false })
  assert.deepEqual(fr.parseInstructionState('# 我自己的指引\n'), { present: true, version: null, mode: 'unmarked', claudePointer: false })
  assert.deepEqual(fr.parseInstructionState('<!-- SillySpec v3.26.9 — 指针 -->\n\n@AGENTS.md\n'), { present: true, version: '3.26.9', mode: 'full', claudePointer: true })
  assert.deepEqual(fr.parseInstructionState(''), { present: true, version: null, mode: 'unmarked', claudePointer: false })
})

test('T02：mergeInstructionSections 同名节取新模板、非模板节原样保留追加、围栏内 ## 不误切', () => {
  const header = '<!-- SillySpec v4.0.1 — 由 sillyspec init 生成，可自由编辑；重跑 init 同版本不更新 -->'
  const r = fr.mergeInstructionSections({ currentText: OLD_FULL, templateText: TEMPLATE, header })
  assert.ok(r.text.startsWith(header + '\n'), '新文件以新头注释开头')
  assert.ok(r.text.includes('模板项目说明 vNEW'), '同名节取新模板')
  assert.ok(r.text.includes('`flow start --micro`'), '含新模板 micro 选道行')
  assert.ok(!r.text.includes('vOLD'), '旧模板节内容全部被替换')
  assert.ok(!r.text.includes('<!-- SillySpec v3.33.1'), '旧头注释不残留')
  assert.equal(r.text.split('# Agent 指引').length - 1, 1, '一级标题不重复')
  // 仓特定节逐字保留（含围栏内的伪标题行）且追加在新模板之后
  const keptAt = r.text.indexOf('## 完成汇报格式')
  const tplLastAt = r.text.indexOf('1. 模板核心规则 vNEW')
  assert.ok(keptAt > tplLastAt, '仓特定节追加在新模板全文之后')
  assert.ok(r.text.includes('仓特定节：回复以固定短语开头。'))
  assert.ok(r.text.includes('```md\n## 代码块里的标题不是节\n```'), '围栏内的 ## 不被切成独立节（原样保留）')
  assert.deepEqual(r.keptSections, ['完成汇报格式'])
  assert.deepEqual(r.replacedSections.sort(), ['核心规则', '项目说明', '选道（动手前先对号入座）'].sort())
  assert.ok(r.text.endsWith('\n'), '文件以换行结尾')
  // 切节器：围栏内 ## 不计为节
  const split = fr.splitInstructionSections(OLD_FULL)
  assert.deepEqual(split.sections.map((s) => s.heading), ['项目说明', '选道（动手前先对号入座）', '完成汇报格式', '核心规则'])
  // 纯散文旧文件（无 ## 节）：去旧头与同名一级标题后，散文原样保留追加
  const r2 = fr.mergeInstructionSections({ currentText: '<!-- SillySpec v3.33.1 — 旧 -->\n# Agent 指引\n\n这是仓特定散文说明。\n', templateText: TEMPLATE, header })
  assert.ok(r2.text.includes('这是仓特定散文说明。'), '纯散文保留')
  assert.equal(r2.text.split('# Agent 指引').length - 1, 1, '同名一级标题不重复')
  // 用户自定义一级标题保留
  const r3 = fr.mergeInstructionSections({ currentText: '<!-- SillySpec v3.33.1 — 旧 -->\n# My Project\n\n## 自定义节\n内容\n', templateText: TEMPLATE, header })
  assert.ok(r3.text.includes('# My Project') && r3.text.includes('## 自定义节\n内容'), '自定义一级标题与非模板节保留')
  // 换行风格保持：CRLF 旧文件 → CRLF 产出（仓特定节逐字含换行；避免整文件 diff）；LF 旧文件 → LF
  const r4 = fr.mergeInstructionSections({ currentText: OLD_FULL.replace(/\n/g, '\r\n'), templateText: TEMPLATE, header })
  assert.ok(!/(^|[^\r])\n/.test(r4.text), 'CRLF 旧文件产出全 CRLF（无裸 LF）')
  assert.equal(r4.text.replace(/\r\n/g, '\n'), r.text, 'CRLF 产出归一后与 LF 产出一致（内容同、仅换行风格随旧文件）')
  assert.ok(!r.text.includes('\r'), 'LF 旧文件产出不含 CR')
  // 混合换行（CRLF 为主）也按 CRLF；模板本身 CRLF 而旧文件 LF → LF
  const r5 = fr.mergeInstructionSections({ currentText: OLD_FULL.replace(/\n/g, '\r\n') + 'tail\n', templateText: TEMPLATE.replace(/\n/g, '\r\n'), header })
  assert.ok(!/(^|[^\r])\n/.test(r5.text.replace(/tail\r?\n/, 'tail\r\n')), '混合以 CRLF 为主 → CRLF 产出')
})

test('T03：checkInstructionFreshness 五态 + instructionFreshnessHint 落后一行、当前/缺失为 null', () => {
  const dir = mk('if-t03-')
  // 缺失
  let r = fr.checkInstructionFreshness({ projectDir: dir, currentVersion: '4.0.1' })
  assert.deepEqual(r.entries.map((e) => [e.file, e.state]), [['AGENTS.md', 'missing'], ['CLAUDE.md', 'missing']])
  assert.equal(fr.instructionFreshnessHint(dir, { currentVersion: '4.0.1' }), null)
  // 当前 + 指针态当前
  writeFileSync(join(dir, 'AGENTS.md'), `<!-- SillySpec v4.0.1 — 由 sillyspec init 生成 -->\n# Agent 指引\n`)
  writeFileSync(join(dir, 'CLAUDE.md'), `<!-- SillySpec v4.0.1 — 指针 -->\n\n@AGENTS.md\n`)
  r = fr.checkInstructionFreshness({ projectDir: dir, currentVersion: '4.0.1' })
  assert.deepEqual(r.entries.map((e) => [e.file, e.state]), [['AGENTS.md', 'current'], ['CLAUDE.md', 'current']])
  assert.equal(fr.instructionFreshnessHint(dir, { currentVersion: '4.0.1' }), null)
  // AGENTS.md 落后 + CLAUDE.md 指针态落后 → outdated；hint 恰一行
  writeFileSync(join(dir, 'AGENTS.md'), OLD_FULL)
  writeFileSync(join(dir, 'CLAUDE.md'), '<!-- SillySpec v3.26.9 — 指针 -->\n\n@AGENTS.md\n')
  r = fr.checkInstructionFreshness({ projectDir: dir, currentVersion: '4.0.1' })
  assert.deepEqual(r.entries.map((e) => [e.file, e.state, e.existingVersion]), [['AGENTS.md', 'outdated', '3.33.1'], ['CLAUDE.md', 'outdated', '3.26.9']])
  assert.equal(r.outdated, true)
  const hint = fr.instructionFreshnessHint(dir, { currentVersion: '4.0.1' })
  assert.equal(typeof hint, 'string')
  assert.equal(hint.split('\n').length, 1, '提示恰为一行')
  for (const s of ['AGENTS.md', '3.33.1', '4.0.1', 'sillyspec init --refresh-instructions']) assert.ok(hint.includes(s), `提示应含 ${s}`)
  // CLAUDE.md 旧完整态（无 @AGENTS.md）→ legacy-full
  writeFileSync(join(dir, 'CLAUDE.md'), '<!-- SillySpec v3.26.9 — 由 sillyspec init 生成 -->\n# Claude Code 指引\n')
  r = fr.checkInstructionFreshness({ projectDir: dir, currentVersion: '4.0.1' })
  assert.equal(r.entries.find((e) => e.file === 'CLAUDE.md').state, 'legacy-full')
  // 无标记 → unmarked（init 会追加，不算落后）
  writeFileSync(join(dir, 'AGENTS.md'), '# 我自己的指引\n')
  r = fr.checkInstructionFreshness({ projectDir: dir, currentVersion: '4.0.1' })
  assert.equal(r.entries.find((e) => e.file === 'AGENTS.md').state, 'unmarked')
  // 目录不存在 / 不可读 → 不抛
  assert.equal(fr.instructionFreshnessHint(join(dir, 'nope'), { currentVersion: '4.0.1' }), null)
  // 缺省版本（取当前包版本）不抛：unmarked → null
  const h0 = fr.instructionFreshnessHint(dir)
  assert.ok(h0 === null || h0.includes('sillyspec init --refresh-instructions'), '缺省版本取当前包版本不抛')
})
