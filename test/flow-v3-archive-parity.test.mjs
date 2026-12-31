import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { draftAll, DESIGN_QUESTIONS, extractSuccessCriteria } from '../src/flow-draft.js'
import { RISK_DIMENSIONS } from '../src/risk-triage.js'

const PRODUCT_FILE = 'frontend/src/app/(dashboard)/workspaces/[id]/page.tsx'
const TEST_FILE = 'frontend/src/app/(dashboard)/workspaces/[id]/__tests__/page-three-blocks.test.tsx'

// 真实归档案例 2026-12-18-overview-scan-docs-link-prefix 的输入与结构化填报内容（3 条成功标准、2 个交付文件）
const ARCHIVE_INPUT = [
  '概览页查看全部文档链接补工作区前缀；工作区概览页模块文档卡「查看全部文档」的 href 用了 withSettingsOrigin("/scan-docs")，漏了 /workspaces/{id} 前缀，点击落到不存在的顶层 /scan-docs 路由报 404（控制台报错 /scan-docs?from=settings 404 即此链接被预取触发）。',
  '',
  '成功标准：',
  '- 概览页「查看全部文档」Link 的 href 为 /workspaces/{id}/scan-docs?from=settings，与工作区设置页入口形态一致',
  '- page-three-blocks.test.tsx 的对应断言改为带 /workspaces/ws-1 前缀且该测试文件通过',
  '- 前端相关类型检查与 lint 通过',
].join('\n')

const FIXTURE = {
  files: [PRODUCT_FILE, TEST_FILE],
  approach: '把工作区概览页模块文档卡「查看全部文档」的 href 从 `withSettingsOrigin("/scan-docs")` 改为 `` `/workspaces/${workspaceId}${withSettingsOrigin("/scan-docs")}` ``，沿用工作区设置页 `settings/page.tsx:327` 的同一拼法；同步把 `page-three-blocks.test.tsx` 中固化错误 href 的断言改为带 `/workspaces/ws-1` 前缀。根因：前端路由只有 `/workspaces/[id]/scan-docs`，不存在顶层 `/scan-docs`，缺前缀导致点击与 Link 预取都 404。',
  contract: [
    '- 行为：`frontend/src/app/(dashboard)/workspaces/[id]/page.tsx` 模块文档卡「查看全部文档」Link 的 href 由 `/scan-docs?from=settings` 改为 `/workspaces/${workspaceId}/scan-docs?from=settings`',
    '- 行为：`frontend/src/app/(dashboard)/workspaces/[id]/__tests__/page-three-blocks.test.tsx` 对应 href 断言由 `/scan-docs?from=settings` 改为 `/workspaces/ws-1/scan-docs?from=settings`',
  ],
  boundaries: [
    '不适用——纯静态链接 href 拼装，无异步数据或事件顺序依赖。',
    '不适用——单文件单行 Link 属性改动，无共享状态写入。',
    'workspaceId 取自页面路由 params.id（渲染期同步值），不随请求切换，不涉及状态生命周期。',
    'workspaceId 参与 href 路径，天然按工作区隔离，多工作区不串台。',
  ],
  risk: '最大风险是漏改测试断言导致 page-three-blocks.test.tsx 失败，已同步更新断言。试过但放弃：改 withSettingsOrigin 内部自动补工作区前缀——它被 app-shell 与 settings 页以已带前缀路径调用，内部补前缀会重复拼接并破坏既有入口，放弃。',
  entries: [
    '| 工作区概览页模块文档卡「查看全部文档」 | 跳转至 /workspaces/{id}/scan-docs?from=settings 正常打开扫描文档页 | 高 | settings/page.tsx:327 同款拼法；workspaces/[id]/layout.tsx 低频路由需 from=settings | — |',
    '| 概览页 Link 预取 | Next.js prefetch 请求 /workspaces/{id}/scan-docs?from=settings 返回 200 | 高 | 前端路由仅 workspaces/[id]/scan-docs/page.tsx | — |',
  ],
  frs: [
    {
      behavior: '- 工作区概览页模块文档卡的「查看全部文档」Link 必须指向 `/workspaces/{workspaceId}/scan-docs?from=settings`，与工作区设置页功能入口的拼法一致，禁止保留缺工作区前缀的顶层 `/scan-docs` 路径。',
      scenario: [
        '- Given 打开工作区概览页（params.id = ws-1）',
        '- When 渲染模块文档卡的「查看全部文档」链接',
        '- Then href 为 `/workspaces/ws-1/scan-docs?from=settings`',
      ],
    },
    {
      behavior: '- `frontend/src/app/(dashboard)/workspaces/[id]/__tests__/page-three-blocks.test.tsx` 中「查看全部文档」的 href 断言必须改为 `/workspaces/ws-1/scan-docs?from=settings`，且该测试文件必须全部通过。',
      scenario: [
        '- Given 改动落盘',
        '- When 运行 page-three-blocks.test.tsx',
        '- Then 「文档区」用例断言 href 为 `/workspaces/ws-1/scan-docs?from=settings` 且全部用例通过',
      ],
    },
    {
      behavior: '- 改动后前端类型检查与 lint 必须无新增错误。',
      scenario: [
        '- Given 两处改动落盘',
        '- When 运行前端类型检查与 lint',
        '- Then 无新增错误',
      ],
    },
  ],
  bindings: [
    `FR-01: ${TEST_FILE}「文档区：知识库卡计数与入口；模块文档卡 3 行 + 重新扫描接 rescanWorkspace」`,
    `FR-02: ${TEST_FILE}「文档区：知识库卡计数与入口；模块文档卡 3 行 + 重新扫描接 rescanWorkspace」`,
    'FR-03: 不适用：类型检查与 lint 为命令门非测试用例，收口以 tsc --noEmit + eslint 输出为证',
  ],
}

function draftDocs(protocol) {
  const root = mkdtempSync(join(tmpdir(), `v3-parity-${protocol}-`))
  const changeDir = join(root, 'changes', 'case')
  const rt = join(root, '.runtime')
  mkdirSync(changeDir, { recursive: true })
  mkdirSync(join(rt, 'state'), { recursive: true })
  draftAll({ changeDir, change: 'case', input: ARCHIVE_INPUT, runtimeRoot: rt, protocol })
  return { root, changeDir, rt }
}

function writeAndRead(changeDir, files) {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(changeDir, name), text, 'utf8')
  const out = {}
  for (const name of ['proposal.md', 'requirements.md', 'design.md', 'tasks.md']) out[name.replace('.md', '')] = readFileSync(join(changeDir, name), 'utf8')
  return out
}

function lineCount(text) {
  const t = String(text || '').replace(/\r\n/g, '\n')
  if (!t) return 0
  return t.endsWith('\n') ? t.split('\n').length - 1 : t.split('\n').length
}

function totalLines(docs) {
  return ['proposal', 'requirements', 'design', 'tasks'].reduce((n, k) => n + lineCount(docs[k]), 0)
}

function sectionLines(markdown, headingPredicate) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n')
  const start = lines.findIndex((l) => /^##\s+/.test(l) && headingPredicate(l.replace(/^##\s+/, '').trim()))
  if (start === -1) return []
  let end = lines.findIndex((l, i) => i > start && /^##\s/.test(l))
  if (end === -1) end = lines.length
  return lines.slice(start + 1, end)
}

function headingName(line) {
  return line.replace(/^##\s+/, '').trim()
}

function allSections(markdown) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n')
  const sections = []
  let cur = null
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      cur = { heading: headingName(line), body: [] }
      sections.push(cur)
    } else if (cur) cur.body.push(line)
  }
  return sections
}

function isQuestionOrBoilerplate(t) {
  return !t || t.startsWith('>') || t.startsWith('|') || t.startsWith('####') ||
    /^\d+[.、)]\s/.test(t) ||
    /^本变更怎么解决问题/.test(t) ||
    /^动哪些函数/.test(t) ||
    /^本方案最大的风险/.test(t) ||
    /^逐行列出本功能/.test(t) ||
    /^（按需/.test(t) ||
    /（待撰写/.test(t)
}

function countAnswerLines(lines) {
  return lines.filter((l) => {
    const t = l.trim()
    return t && !isQuestionOrBoilerplate(t) && !/^全部不相关\s*[：:]/.test(t)
  }).length
}

function tableDataRows(lines) {
  const table = lines.map((l) => l.trim()).filter((t) => t.startsWith('|'))
  if (table.length === 0) return 0
  return table.slice(1).filter((row) => !/^\|[\s:|-]+\|?$/.test(row)).length
}

function entrySectionUnits(body) {
  const na = body.some((l) => /^不适用\s*[：:]/.test(l.trim()))
  if (na) return 1
  return tableDataRows(body)
}

function fileListUnits(design) {
  const body = sectionLines(design, (h) => /^文件变更清单/.test(h))
  return tableDataRows(body)
}

function triageUnits(design) {
  const body = sectionLines(design, (h) => /^风险自判/.test(h))
  const shorthand = body.filter((l) => /^全部不相关\s*[：:]/.test(l.trim()))
  if (shorthand.length > 0) return shorthand.length
  const rows = []
  for (const l of body) {
    const t = l.trim()
    if (!t.startsWith('|')) continue
    const cells = t.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
    if (cells.length < 3) continue
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue
    if (/^维度$/.test(cells[0])) continue
    if (cells.some((c) => c.length > 0)) rows.push(cells)
  }
  return rows.length
}

function dimensionSectionUnits(design) {
  let units = 0
  const dimHeadings = new Set(RISK_DIMENSIONS.map((d) => d.heading))
  for (const s of allSections(design)) {
    if (!dimHeadings.has(s.heading)) continue
    if (s.heading === '接口契约' || s.heading === '风险与死路') units += countAnswerLines(s.body)
    else if (s.heading === '入口与边界') units += entrySectionUnits(s.body)
    else units += countAnswerLines(s.body)
  }
  return units
}

function designUnitsV2(design) {
  const sections = allSections(design)
  const approach = sections.find((s) => s.heading === '做法概述')
  const contract = sections.find((s) => s.heading === '接口契约')
  const boundaries = sections.find((s) => /^边界与并发/.test(s.heading))
  const risks = sections.find((s) => s.heading === '风险与死路')
  const entries = sections.find((s) => s.heading === '入口与边界')
  return countAnswerLines(approach?.body || []) +
    countAnswerLines(contract?.body || []) +
    countAnswerLines(boundaries?.body || []) +
    countAnswerLines(risks?.body || []) +
    entrySectionUnits(entries?.body || []) +
    fileListUnits(design)
}

function designUnitsV3(design) {
  const approach = sectionLines(design, (h) => h === '做法概述')
  return countAnswerLines(approach) + triageUnits(design) + dimensionSectionUnits(design) + fileListUnits(design)
}

function requirementUnits(markdown, { v3 }) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n')
  let behavior = 0
  let scenarios = 0
  const frBodyByLine = []
  for (let i = 0; i < lines.length; i++) {
    if (/^### FR-\d{2}:/.test(lines[i])) {
      const body = []
      let j = i + 1
      while (j < lines.length && !/^(###|##)\s/.test(lines[j])) { body.push(lines[j]); j++ }
      frBodyByLine.push(body)
      i = j - 1
    }
  }
  for (const body of frBodyByLine) {
    for (const l of body) {
      const t = l.trim()
      if (/^#### 场景/.test(t)) scenarios++
      if (/^- /.test(t) && !/^-\s*Given\b/.test(t) && !/^-\s*When\b/.test(t) && !/^-\s*Then\b/.test(t)) {
        if (v3 && /复用成功标准原文/.test(t)) continue
        if (!/（待撰写/.test(t)) behavior++
      }
    }
  }
  let bindings = 0
  // 2026-12-31 verify-methods（6f87446e）：模板节名「## 测试绑定」→「## 验证方式」（双节兼容旧名）
  const bStart = lines.findIndex((l) => /^##\s*(测试绑定|验证方式)/.test(l))
  if (bStart !== -1) {
    for (let i = bStart + 1; i < lines.length && !/^##\s/.test(lines[i]); i++) {
      if (/^FR-\d{2}[：:]\s*\S/.test(lines[i]) && !/^FR-\d{2}[：:]\s*（待填/.test(lines[i])) bindings++
    }
  }
  return { behavior, scenarios, bindings, total: behavior + scenarios + bindings }
}

function fillV2Actual(root, changeDir) {
  let design = readFileSync(join(changeDir, 'design.md'), 'utf8')
  const qApproach = DESIGN_QUESTIONS.sections.find((s) => s.key === 'approach').lines[0]
  const qContract = DESIGN_QUESTIONS.sections.find((s) => s.key === 'contract').lines[0]
  const qRisks = DESIGN_QUESTIONS.sections.find((s) => s.key === 'risks').lines[0]
  const boundariesSec = DESIGN_QUESTIONS.sections.find((s) => s.key === 'boundaries')
  const entriesSec = DESIGN_QUESTIONS.sections.find((s) => s.key === 'entries')
  const qEntries = entriesSec.lines[0]
  design = design.replace(`## 做法概述\n\n${qApproach}\n\n## 接口契约`, `## 做法概述\n\n${qApproach}\n\n${FIXTURE.approach}\n\n## 接口契约`)
  design = design.replace(`${qContract}\n\n## 边界与并发`, `${qContract}\n\n${FIXTURE.contract.join('\n')}\n\n## 边界与并发`)
  const bBlock = boundariesSec.lines.map((q, i) => `${q}\n\n${FIXTURE.boundaries[i]}`).join('\n\n')
  design = design.replace(boundariesSec.lines.join('\n'), bBlock)
  design = design.replace(`${qRisks}\n\n## 入口与边界`, `${qRisks}\n\n${FIXTURE.risk}\n\n## 文件变更清单\n\n| 操作 | 路径 | 说明 |\n|---|---|---|\n| 修改 | ${PRODUCT_FILE} | 模块文档卡「查看全部文档」href 补 \`/workspaces/{id}\` 前缀 |\n| 修改 | ${TEST_FILE} | 同步「查看全部文档」href 断言 |\n\n## 入口与边界`)
  design = design.replace(`${qEntries}\n\n| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |\n|---|---|---|---|---|`, `${qEntries}\n\n| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |\n|---|---|---|---|---|\n${FIXTURE.entries.join('\n')}`)
  let req = readFileSync(join(changeDir, 'requirements.md'), 'utf8')
  let bi = 0; let si = 0; let fi = 0; let bdi = 0
  req = req.replace(/^- （待撰写[^\n]*$/gm, () => FIXTURE.frs[fi++].behavior)
  req = req.replace(/^（按需保留或改写[^\n]*$/gm, () => FIXTURE.frs[si++].scenario.join('\n'))
  req = req.replace(/^FR-(\d{2}): （待填[^\n]*$/gm, (_m, n) => FIXTURE.bindings[Number(n) - 1])
  void bi; void bdi
  const tasks = readFileSync(join(changeDir, 'tasks.md'), 'utf8').replace(/- \[ \] task-/g, '- [x] task-')
  const proposal = readFileSync(join(changeDir, 'proposal.md'), 'utf8')
  return writeAndRead(changeDir, { 'proposal.md': proposal, 'requirements.md': req, 'design.md': design, 'tasks.md': tasks })
}

function fillV2Minimal(changeDir) {
  let design = readFileSync(join(changeDir, 'design.md'), 'utf8')
  const qApproach = DESIGN_QUESTIONS.sections.find((s) => s.key === 'approach').lines[0]
  const qContract = DESIGN_QUESTIONS.sections.find((s) => s.key === 'contract').lines[0]
  const qRisks = DESIGN_QUESTIONS.sections.find((s) => s.key === 'risks').lines[0]
  const boundariesSec = DESIGN_QUESTIONS.sections.find((s) => s.key === 'boundaries')
  const entriesSec = DESIGN_QUESTIONS.sections.find((s) => s.key === 'entries')
  const qEntries = entriesSec.lines[0]
  design = design.replace(qApproach, `${qApproach}\n\n最小做法说明。`)
  design = design.replace(`${qContract}\n\n## 边界与并发`, `${qContract}\n\n无接口变更。\n\n## 边界与并发`)
  design = design.replace(boundariesSec.lines.join('\n'), `${boundariesSec.lines.join('\n')}\n\n不适用：无并发状态写入。`)
  design = design.replace(`${qRisks}\n\n## 入口与边界`, `${qRisks}\n\n无重大风险。\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | ${PRODUCT_FILE} | 修改 |\n| 修改 | ${TEST_FILE} | 修改 |\n\n## 入口与边界`)
  design = design.replace(qEntries, `${qEntries}\n\n不适用：纯文档链接修复，无操作入口。`)
  let req = readFileSync(join(changeDir, 'requirements.md'), 'utf8')
  let fi = 0
  req = req.replace(/^- （待撰写[^\n]*$/gm, () => `- 必须实现第 ${++fi} 条成功标准。`)
  req = req.replace(/\n#### 场景：主路径\n\n（按需保留或改写[^\n]*\n/g, '\n')
  req = req.replace(/^FR-(\d{2}): （待填[^\n]*$/gm, (_m, n) => FIXTURE.bindings[Number(n) - 1])
  const tasks = readFileSync(join(changeDir, 'tasks.md'), 'utf8').replace(/- \[ \] task-/g, '- [x] task-')
  const proposal = readFileSync(join(changeDir, 'proposal.md'), 'utf8')
  return writeAndRead(changeDir, { 'proposal.md': proposal, 'requirements.md': req, 'design.md': design, 'tasks.md': tasks })
}

function makeV3Fill(kind) {
  return (changeDir) => {
    let design = readFileSync(join(changeDir, 'design.md'), 'utf8')
    const qApproach = DESIGN_QUESTIONS.sections.find((s) => s.key === 'approach').lines[0]
    design = design.replace(`${qApproach}\n\n## 风险自判`, `${qApproach}\n\n采用最小 v3 方案。\n\n## 风险自判`)
    const tableRowRe = /^\| ([^|]+) \|  \|  \|$/gm
    if (kind === 'shorthand') {
      design = design.replace(/## 风险自判\n[\s\S]*?(?=\n## 文件变更清单)/, '## 风险自判\n\n全部不相关：纯文档链接修复')
    } else if (kind === 'table') {
      design = design.replace(tableRowRe, (line, label) => {
        const heading = String(label).trim()
        return `| ${heading} | 不相关 | 纯文档链接修复 |`
      })
    } else if (kind === 'expanded') {
      const rel = new Set(['接口契约', '风险与死路'])
      design = design.replace(tableRowRe, (line, label) => {
        const heading = String(label).trim()
        return `| ${heading} | ${rel.has(heading) ? '相关' : '不相关'} | ${rel.has(heading) ? '真实案例改动触达' : '纯文档链接修复'} |`
      })
      const contractQ = DESIGN_QUESTIONS.sections.find((s) => s.key === 'contract').lines[0]
      const risksQ = DESIGN_QUESTIONS.sections.find((s) => s.key === 'risks').lines[0]
      design += `## 接口契约\n${contractQ}\n- 行为：修改 href 拼接为 \`/workspaces/\${workspaceId}/scan-docs?from=settings\`。\n\n## 风险与死路\n${risksQ}\n- 已评估：漏改测试断言风险已同步修复。\n`
    }
    design = design.replace(/(## 文件变更清单\n\n\| 操作 \| 文件路径 \| 说明 \|\n\|---\|---\|---\|\n)/, `$1| 修改 | ${PRODUCT_FILE} | 修改 |\n| 修改 | ${TEST_FILE} | 修改 |\n`)
    const req = readFileSync(join(changeDir, 'requirements.md'), 'utf8')
      .replace(/^FR-(\d{2}): （待填[^\n]*$/gm, (_m, n) => FIXTURE.bindings[Number(n) - 1])
    const tasks = readFileSync(join(changeDir, 'tasks.md'), 'utf8').replace(/- \[ \] task-/g, '- [x] task-')
    const proposal = readFileSync(join(changeDir, 'proposal.md'), 'utf8')
    return writeAndRead(changeDir, { 'proposal.md': proposal, 'requirements.md': req, 'design.md': design, 'tasks.md': tasks })
  }
}

test('真实归档输入：结构化 fixture 生成并填写后从实际文档计算单元数与行数', () => {
  // v2 实际使用（按真实归档文档结构填写）
  const v2ActualDir = draftDocs('v2')
  const v2Actual = fillV2Actual(v2ActualDir.root, v2ActualDir.changeDir)
  const v2ActualLines = totalLines(v2Actual)
  const v2ActualDesignUnits = designUnitsV2(v2Actual.design)
  const v2ActualReqUnits = requirementUnits(v2Actual.requirements, { v3: false })
  const v2ActualUnits = v2ActualDesignUnits + v2ActualReqUnits.total
  const v2Counts = Object.fromEntries(['proposal', 'requirements', 'design', 'tasks'].map((k) => [k, lineCount(v2Actual[k])]))
  assert.equal(v2ActualLines, 137, `真实归档案例同输入 v2 实际填写总行数（${JSON.stringify(v2Counts)}）`)
  assert.equal(v2ActualUnits, 21, `v2 实际必填单元 21（design ${v2ActualDesignUnits} + req ${v2ActualReqUnits.total}）`)

  // v2 最小合规
  const v2MinDir = draftDocs('v2')
  const v2Min = fillV2Minimal(v2MinDir.changeDir)
  const v2MinLines = totalLines(v2Min)
  const v2MinUnits = designUnitsV2(v2Min.design) + requirementUnits(v2Min.requirements, { v3: false }).total
  assert.equal(v2MinUnits, 13)
  assert.ok(v2MinLines < v2ActualLines)

  // v3 空骨架与全不相关最小填写（flow start 生成 + 填写后的实际文档）
  const v3SkeletonDir = draftDocs('v3')
  const v3Skeleton = writeAndRead(v3SkeletonDir.changeDir, {})
  const v3SkeletonLines = totalLines(v3Skeleton)
  assert.equal(v3SkeletonLines, 77, 'v3 空骨架总行数')

  const v3MinDir = draftDocs('v3')
  const v3Min = makeV3Fill('shorthand')(v3MinDir.changeDir)
  const v3MinLines = totalLines(v3Min)
  const v3MinDesignUnits = designUnitsV3(v3Min.design)
  const v3MinReqUnits = requirementUnits(v3Min.requirements, { v3: true })
  const v3MinUnits = v3MinDesignUnits + v3MinReqUnits.total
  assert.equal(v3MinUnits, 7, `v3 最小合规（简写）必填单元 7（design ${v3MinDesignUnits} + req ${v3MinReqUnits.total}）`)
  assert.ok(v3MinUnits <= v2MinUnits * 0.55, `v3 最小 ${v3MinUnits} ≤ v2 最小 ${v2MinUnits} 的 55%`)

  const v3TableDir = draftDocs('v3')
  const v3Table = makeV3Fill('table')(v3TableDir.changeDir)
  const v3TableLines = totalLines(v3Table)
  const v3TableUnits = designUnitsV3(v3Table.design) + requirementUnits(v3Table.requirements, { v3: true }).total
  assert.equal(v3TableUnits, 10, 'v3 四行表形态必填单元 10')
  assert.ok(v3TableUnits <= v2MinUnits)
  // 量化总行数目标适用场景 = 全不相关最小填写（实测 81 ≤ 82）；不套用于两维展开场景
  assert.equal(v3TableLines, 81, 'v3 全不相关最小填写总行数（生成+填写后实际计算）')
  assert.ok(v3TableLines <= 82, `v3 全不相关最小填写总行数 ${v3TableLines} ≤ 82`)
  assert.ok(v3MinLines <= 82, `v3 简写最小填写总行数 ${v3MinLines} ≤ 82`)

  // v3 真实案例展开 2 个相关维度（在两维节追加最小作答）
  const v3ExpDir = draftDocs('v3')
  const v3Exp = makeV3Fill('expanded')(v3ExpDir.changeDir)
  const v3ExpLines = totalLines(v3Exp)
  const v3ExpDesignUnits = designUnitsV3(v3Exp.design)
  const v3ExpReqUnits = requirementUnits(v3Exp.requirements, { v3: true })
  const v3ExpUnits = v3ExpDesignUnits + v3ExpReqUnits.total
  assert.equal(v3ExpUnits, 12, `v3 两维展开必填单元 12（design ${v3ExpDesignUnits} + req ${v3ExpReqUnits.total}）`)
  assert.ok(v3ExpUnits <= v2ActualUnits * 0.60, `v3 案例 ${v3ExpUnits} ≤ v2 实际 ${v2ActualUnits} 的 60%`)
  assert.equal(v3ExpLines, 88, 'v3 两维展开场景总行数（独立场景，不作为 ≤82 最小应答目标）')
  assert.ok(v3ExpLines < v2ActualLines, '展开场景仍显著少于 v2 实际 137 行')

  // 真实案例输入生成 v3 文档：成功标准去重/固定模板/无占位/未展开维度不渲染/绑定必填
  const p = v3Table.proposal
  const criteria = extractSuccessCriteria(ARCHIVE_INPUT)
  assert.equal(criteria.length, 3, '真实案例 3 条成功标准')
  for (const c of criteria) {
    const re = new RegExp(c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
    assert.equal((p.match(re) || []).length, 1, `proposal 内成功标准原文只出现一次：${c.slice(0, 18)}`)
  }
  assert.equal((p.match(/成功标准：/g) || []).length, 0, '动机截掉成功标准节')
  const fixedTemplateLines = v3Table.design.split('\n').filter((l) => /本变更怎么解决问题|四维全不相关/.test(l)).length
  assert.ok(fixedTemplateLines <= 3, `design 固定模板行 ${fixedTemplateLines} ≤ 3`)
  assert.ok(!/（待撰写/.test(v3Table.requirements), 'FR 无待撰写占位')
  assert.ok(!/^#### 场景/m.test(v3Table.requirements), 'v3 默认无场景块')
  assert.ok(!/## 接口契约/.test(v3Table.design) && !/## 风险与死路/.test(v3Table.design), '未展开维度不渲染问题原文')
  assert.ok(!/不适用：/.test(v3Table.design), '未展开维度无逐节不适用解释项')

  for (const d of [v2ActualDir, v2MinDir, v3SkeletonDir, v3MinDir, v3TableDir, v3ExpDir]) {
    try { rmSync(d.root, { recursive: true, force: true }) } catch { /* Windows 临时锁 best-effort */ }
  }
})
