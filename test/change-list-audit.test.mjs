/**
 * change-list-audit.test.mjs — 2026-12-18-master-integration-reliability task-21（D-021@v1，r4 P3 联调返修）
 *
 * 覆盖：
 *   ① readFileListSection：节边界单一源（编号前缀 / 一级标题 / 「<repo-key> 仓变更」段头不截断 / 下一节截断 / 无节 null）；
 *   ② `*` 项目符号列表项识别为路径（CommonMark 项目符号，此前只认 `-`）；
 *   ③ audit.unparsed：无表头表格 / 编号列表 / 散文行中被解析器丢弃的路径样 token 被收集（供零交付证据 fail-closed）；
 *   ④ 正常表格 / 列表 / 占位行 / 排除子段 / NEW: 前缀不产生审计项（零误报）；
 *   ⑤ 既有 detectFileListSectionIssue 与解析结果经 readFileListSection 重构后零回归。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseFileChangeList, parseFileChangeListDetailed, readFileListSection, detectFileListSectionIssue } from '../src/change-list.js'

const roots = []
function tmpDesign(body) {
  const root = mkdtempSync(join(tmpdir(), 'cla-'))
  roots.push(root)
  const cd = join(root, '.sillyspec', 'changes', 'c1')
  mkdirSync(cd, { recursive: true })
  const p = join(cd, 'design.md')
  writeFileSync(p, body)
  return { root, cd, p }
}
test.after(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch { /* ignore */ } } })

test('readFileListSection：节边界（编号前缀 / 一级标题 / 仓变更段头不截断 / 下一节截断 / 无节 null）', () => {
  const a = tmpDesign('# 设计\n\n## 6. 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 | src/a.js | x |\n\n## 接口定义\n\n| 修改 | src/other.js | z |\n')
  const s = readFileListSection(a.p)
  assert.ok(s, '有节返回对象')
  assert.equal(s.headingLevel, 2)
  assert.match(s.headingLine, /文件变更清单/)
  assert.ok(s.lines.some((l) => l.includes('src/a.js')), '节内表格行在 lines')
  assert.ok(!s.lines.some((l) => l.includes('src/other.js')), '下一节（##）截断')
  const b = tmpDesign('# 文件变更清单\n\n- src/x.js\n')
  assert.equal(readFileListSection(b.p).headingLevel, 1, '一级标题同样识别')
  const c = tmpDesign('## 文件变更清单\n\n### sub 仓变更\n\n- sub/y.js\n\n## 接口\n')
  const sc = readFileListSection(c.p)
  assert.ok(sc.lines.some((l) => l.includes('sub/y.js')), '「<repo-key> 仓变更」段头不截断本节')
  const d = tmpDesign('# 设计\n\n正文无清单\n')
  assert.equal(readFileListSection(d.p), null, '无节 → null')
  assert.equal(readFileListSection(join(tmpdir(), 'nope-design.md')), null, '文件不存在 → null')
})

test('CRLF 与空行/多行：节体行切片保留空行，解析不受影响', () => {
  const { p } = tmpDesign('## 文件变更清单\r\n\r\n| 操作 | 文件路径 | 说明 |\r\n| --- | --- | --- |\r\n| 修改 | src/a.js | x |\r\n\r\n\r\n| 新增 | src/b.js | y |\r\n')
  const s = readFileListSection(p)
  assert.ok(s.lines.filter((l) => l.trim() === '').length >= 3, '空行保留在节体行切片')
  assert.deepEqual([...parseFileChangeList(p)].sort(), ['src/a.js', 'src/b.js'])
})

test('* 项目符号列表项识别为路径（含反引号与括号注记；NEW: 前缀与表格分支同口径保留）', () => {
  const { p } = tmpDesign('## 文件变更清单\n\n* src/star.js\n* `src/star2.js`（新增）\n* NEW: src/star3.js\n')
  assert.deepEqual([...parseFileChangeList(p)].sort(), ['NEW:src/star3.js', 'src/star.js', 'src/star2.js'])
})

test('audit.unparsed：无表头表格 / 编号列表 / 散文路径样 token 被收集', () => {
  const a = tmpDesign('## 文件变更清单\n\n| 修改 | src/app.js | 说明 |\n| 新增 | src/b.js | y |\n')
  const auditA = { unparsed: [] }
  parseFileChangeListDetailed(a.p, { audit: auditA })
  const toksA = auditA.unparsed.flatMap((u) => u.tokens)
  assert.ok(toksA.includes('src/app.js'), `无表头表格首行（被当表头跳过）路径入审计（${JSON.stringify(auditA.unparsed)}）`)

  const b = tmpDesign('## 文件变更清单\n\n1. src/num.js\n2. src/num2.js\n')
  const auditB = { unparsed: [] }
  parseFileChangeListDetailed(b.p, { audit: auditB })
  const toksB = auditB.unparsed.flatMap((u) => u.tokens)
  assert.ok(toksB.includes('src/num.js') && toksB.includes('src/num2.js'), `编号列表路径入审计（${JSON.stringify(auditB.unparsed)}）`)

  const c = tmpDesign('## 文件变更清单\n\n本轮涉及 src/prose.js 与 MOD: src/prose2.js\n')
  const auditC = { unparsed: [] }
  parseFileChangeListDetailed(c.p, { audit: auditC })
  const toksC = auditC.unparsed.flatMap((u) => u.tokens)
  assert.ok(toksC.includes('src/prose.js') && toksC.includes('src/prose2.js'), `散文行路径样 token 入审计（${JSON.stringify(auditC.unparsed)}）`)

  const d = tmpDesign('## 文件变更清单\n\n| 文件路径 | 说明 |\n| --- | --- |\n| 看上面那个文件 | x |\n')
  const auditD = { unparsed: [] }
  parseFileChangeListDetailed(d.p, { audit: auditD })
  assert.deepEqual(auditD.unparsed, [], '非路径自由文本不产生审计项（无路径样 token）')
})

test('audit.unparsed：正常表格 / 列表 / 占位行 / 排除子段 / 跨仓前缀不产生审计项', () => {
  const body = [
    '## 文件变更清单', '',
    '| 操作 | 文件路径 | 说明 |', '| --- | --- | --- |',
    '| 修改 | src/a.js | x |', '| — | — | 无 |', '| 新增 | NEW:src/new2.js | y |', '| 新增 | cross-repo:sub:src/z.js | 跨仓 |',
    '', '### 不修改文件', '', '- src/excluded.js', '',
    '### 新增文件', '', '- src/new.js', '',
  ].join('\n')
  const { p } = tmpDesign(body)
  const audit = { unparsed: [] }
  const d = parseFileChangeListDetailed(p, { audit })
  assert.deepEqual(d.map((e) => e.path).sort(), ['NEW:src/new2.js', 'cross-repo:sub:src/z.js', 'src/a.js', 'src/new.js'].sort())
  assert.deepEqual(audit.unparsed, [])
})

test('detectFileListSectionIssue 经 readFileListSection 重构零回归', () => {
  const bad = tmpDesign('## 文件变更清单\n\n| 文件 |\n| --- |\n| 任意 |\n')
  const issue = detectFileListSectionIssue(bad.p)
  assert.ok(issue && issue.headingLevel === 2)
  const ok = tmpDesign('## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n| --- | --- | --- |\n| 修改 | src/a.js | x |\n')
  assert.equal(detectFileListSectionIssue(ok.p), null)
})
