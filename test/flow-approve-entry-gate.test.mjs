/**
 * flow-approve-entry-gate.test.mjs — approve 低行裁决门 e2e
 * （2026-11-29-flow-entry-table-acceptance task-04，D-007@v1 / FR-04）。
 * 真实 CLI fixture：flow start（新代别五节骨架）→ 答 spec 面（含低行入口表）→ approve 断言。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'approve-entry-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\n  lint: "node exit0.js"\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'base'])
  const cli = (args) => spawnSync(process.execPath, [CLI, '--dir', cwd, ...args], { cwd, encoding: 'utf8', timeout: 180_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  return { cwd, cli, g }
}

const INPUT = '入口表低行裁决门 e2e 夹具\n成功标准：\n- 标准甲\n- 标准乙\n'

/** 答 spec 面：四节各答一行 + entries 表插数据行（certainty/basis 由参数注入）+ FR 行为句 + 绑定行。 */
function fillSpecFace(changeDir, { entryRow }) {
  const fill = (f, fn) => writeFileSync(join(changeDir, f), fn(readFileSync(join(changeDir, f), 'utf8')))
  fill('design.md', (t) => t
    .replace(/(## 做法概述\n)/, '$1夹具作答。\n')
    .replace(/(## 接口契约\n)/, '$1无接口变更。\n')
    .replace(/(## 边界与并发（盲维四问——每问必答，答不了即设计缺口）\n)/, '$11. 乱序成立。\n2. 无并发。\n3. 无状态。\n4. 单仓。\n')
    .replace(/(## 风险与死路\n)/, '$1最大风险是夹具漂移。\n')
    .replace(/\|---\|---\|---\|---\|---\|/, `|---|---|---|---|---|\n${entryRow}`))
  fill('requirements.md', (t) => t
    .replace(/^- （待撰写.*$/gm, '- 系统 MUST 达成该条标准行为（夹具行为句）')
    .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：夹具——无独立测试面'))
}

/** 写 decisions.md 含指定编号条目（供依据列引用存在性校验）。 */
function writeDecisions(changeDir, ids) {
  const body = ids.map((id) => `## ${id}@v1: 夹具决策\n- type: boundary\n- priority: P1\n- status: confirmed\n- source: user\n- question: q\n- answer: a\n- normalized_requirement: n\n- impacts: []\n- evidence: 夹具\n`).join('\n')
  writeFileSync(join(changeDir, 'decisions.md'), `# 决策记录（Decisions）\n\n${body}`)
}

test('① 低行未裁决（依据空）→ approve exit 1 + 待裁决问题块', () => {
  const { cwd, cli } = makeRepo()
  const cn = '2026-11-29-approve-entry-a'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--input', INPUT]).status, 0)
  const changeDir = join(cwd, '.sillyspec', 'changes', cn)
  fillSpecFace(changeDir, { entryRow: '| 新建会话 | 分屏组保持 | 低 |  | — |' })
  const r = cli(['flow', 'approve', '--change', cn])
  assert.notEqual(r.status, 0, '低行未裁决必须拒批')
  const out = r.stdout + r.stderr
  assert.ok(out.includes('确定性低且未裁决'), `低行 violation 在场（输出：${out.slice(0, 400)}）`)
  assert.ok(out.includes('待裁决问题块'), '待裁决问题块标题在场')
  assert.ok(out.includes('入口〈新建会话〉'), '低行入口名在场')
  assert.ok(out.includes('AskUserQuestion'), '闭合路径①在场')
  rmSync(cwd, { recursive: true, force: true })
})

test('② 依据列虚写不存在编号 → 拒；引用存在条目（含 superseded 版本）→ 放行', () => {
  const { cwd, cli } = makeRepo()
  const cn = '2026-11-29-approve-entry-b'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--input', INPUT]).status, 0)
  const changeDir = join(cwd, '.sillyspec', 'changes', cn)
  fillSpecFace(changeDir, { entryRow: '| 右键菜单 | 只跳所属组 | 低 | D-099 | — |' })
  const r1 = cli(['flow', 'approve', '--change', cn])
  assert.notEqual(r1.status, 0, '虚写编号（decisions.md 无 D-099）必须拒批')
  // 写入 D-003@v2（superseded 形态）→ 依据列引 D-003 裸号命中任一版本 → 放行
  writeFileSync(join(changeDir, 'decisions.md'), '# 决策记录（Decisions）\n\n## D-003@v2: 夹具决策（superseded 测试）\n- type: boundary\n- priority: P1\n- status: superseded\n- source: user\n- question: q\n- answer: a\n- normalized_requirement: n\n- impacts: []\n- evidence: 夹具\n')
  writeFileSync(join(changeDir, 'design.md'), readFileSync(join(changeDir, 'design.md'), 'utf8').replace('| 低 | D-099 |', '| 低 | D-003 |'))
  const r2 = cli(['flow', 'approve', '--change', cn])
  assert.equal(r2.status, 0, `引用存在条目应放行（输出：${r2.stdout}${r2.stderr}）`)
  rmSync(cwd, { recursive: true, force: true })
})

test('③ 改高填依据 → 放行（结构门认高行依据，低行门不管高行）', () => {
  const { cwd, cli } = makeRepo()
  const cn = '2026-11-29-approve-entry-c'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--input', INPUT]).status, 0)
  const changeDir = join(cwd, '.sillyspec', 'changes', cn)
  fillSpecFace(changeDir, { entryRow: '| 刷新页面 | 列表保持 | 高 | FR-夹具 | — |' })
  const r = cli(['flow', 'approve', '--change', cn])
  assert.equal(r.status, 0, `高行带依据应放行（输出：${r.stdout}${r.stderr}）`)
  rmSync(cwd, { recursive: true, force: true })
})

test('④ 存量 anchor（无 entries）跳过低行门：手加低行表不误拦', () => {
  const { cwd, cli } = makeRepo()
  const cn = '2026-11-29-approve-entry-d'
  assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', cn, '--input', INPUT]).status, 0)
  const changeDir = join(cwd, '.sillyspec', 'changes', cn)
  // 摘除 anchor 的 entries 节（模拟存量在途变更）
  const lp = join(cwd, '.sillyspec', '.runtime', 'state', `draft-ledger-${cn}.json`)
  const ledger = JSON.parse(readFileSync(lp, 'utf8'))
  ledger.anchor.designQuestions.sections = ledger.anchor.designQuestions.sections.filter((s) => s.key !== 'entries')
  writeFileSync(lp, JSON.stringify(ledger))
  fillSpecFace(changeDir, { entryRow: '| 新建会话 | 分屏组保持 | 低 |  | — |' })
  const r = cli(['flow', 'approve', '--change', cn])
  assert.equal(r.status, 0, `存量 anchor 应跳过低行门（输出：${r.stdout}${r.stderr}）`)
  rmSync(cwd, { recursive: true, force: true })
})
