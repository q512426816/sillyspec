/**
 * flow-status-pending-review.test.mjs — FR-04 review-taskbook.md 落盘 + status --json pendingReview
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync, execFileSync } from 'node:child_process'
import yaml from 'js-yaml'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

function runCli(cwd, args) {
  return spawnSync(process.execPath, [CLI, '--dir', cwd, ...args], { cwd, encoding: 'utf8', timeout: 240_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
}

test('① status --json pendingReview：等待评审时含身份字段，review 完成/取消/无派发时为 null', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'prj-'))
  try {
    const change = '2026-12-30-pr'
    const dir = join(cwd, '.sillyspec', 'changes', change)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'design.md'), '# D\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 新增 | src/a.js | x |\n')
    writeFileSync(join(dir, 'requirements.md'), '### FR-01: x\n')
    // 时间相对 Date.now()（原写死 2026-12-31T00:00:00Z 当天过期成时间炸弹）：未过期态 now-1min 签发 / now+1h 到期
    const issuedAt = new Date(Date.now() - 60_000).toISOString()
    const expiresAt = new Date(Date.now() + 3_600_000).toISOString()
    const st = {
      tier: 'thin', doc_protocol: 'v3', spec_approved: true, substeps: {},
      review_dispatch: {
        id: 'disp-abc', state: 'active', generation: 2, material_key: 'mk-1',
        design_sha256: 'ds-1', patch_fingerprint: 'pf-1', requirements_sha256: 'rq-1',
        issued_at: issuedAt, expires_at: expiresAt,
      },
    }
    writeFileSync(join(dir, 'flow-state.yaml'), yaml.dump(st))
    const r = runCli(cwd, ['flow', 'status', '--change', change, '--json'])
    assert.equal(r.status, 0, r.stderr)
    const j = JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop())
    assert.ok(j.pendingReview, 'pendingReview 在场')
    assert.equal(j.pendingReview.active, true)
    assert.equal(j.pendingReview.dispatchId, 'disp-abc')
    assert.equal(j.pendingReview.materialKey, 'mk-1')
    assert.equal(j.pendingReview.designSha256, 'ds-1')
    assert.equal(j.pendingReview.patchFingerprint, 'pf-1')
    assert.equal(j.pendingReview.requirementsSha256, 'rq-1')
    assert.equal(j.pendingReview.generation, 2)
    assert.equal(j.pendingReview.expiresAt, expiresAt)
    assert.ok(String(j.pendingReview.taskbookPath).endsWith('review-taskbook.md'))
    assert.equal(j.pendingReview.expired, false)
    // 过期态：expires_at 已过（now-1h）→ expired true，但派发仍 active（待裁决不因过期改态）
    const expiredAt = new Date(Date.now() - 3_600_000).toISOString()
    writeFileSync(join(dir, 'flow-state.yaml'), yaml.dump({ ...st, review_dispatch: { ...st.review_dispatch, expires_at: expiredAt } }))
    const rExp = runCli(cwd, ['flow', 'status', '--change', change, '--json'])
    const jExp = JSON.parse(rExp.stdout.trim().split('\n').filter(Boolean).pop())
    assert.equal(jExp.pendingReview.expiresAt, expiredAt)
    assert.equal(jExp.pendingReview.expired, true, '过期态 expired=true')
    assert.equal(jExp.pendingReview.active, true, '过期不改 active')
    writeFileSync(join(dir, 'flow-state.yaml'), yaml.dump(st))
    // review.json 已交卷 → pendingReview null
    writeFileSync(join(dir, 'review.json'), '{}')
    const r2 = runCli(cwd, ['flow', 'status', '--change', change, '--json'])
    const j2 = JSON.parse(r2.stdout.trim().split('\n').filter(Boolean).pop())
    assert.equal(j2.pendingReview, null)
    // review 子步 done / cancelled 派发 → null
    rmSync(join(dir, 'review.json'))
    writeFileSync(join(dir, 'flow-state.yaml'), yaml.dump({ ...st, substeps: { review: 'done' } }))
    const r3 = runCli(cwd, ['flow', 'status', '--change', change, '--json'])
    assert.equal(JSON.parse(r3.stdout.trim().split('\n').filter(Boolean).pop()).pendingReview, null)
    writeFileSync(join(dir, 'flow-state.yaml'), yaml.dump({ ...st, review_dispatch: { ...st.review_dispatch, state: 'cancelled' } }))
    const r4 = runCli(cwd, ['flow', 'status', '--change', change, '--json'])
    assert.equal(JSON.parse(r4.stdout.trim().split('\n').filter(Boolean).pop()).pendingReview, null)
    // 无 review_dispatch → null
    writeFileSync(join(dir, 'flow-state.yaml'), yaml.dump({ tier: 'thin', doc_protocol: 'v3', substeps: {} }))
    const r5 = runCli(cwd, ['flow', 'status', '--change', change, '--json'])
    assert.equal(JSON.parse(r5.stdout.trim().split('\n').filter(Boolean).pop()).pendingReview, null)
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})

test('② 评审派发时落盘 review-taskbook.md 且与 status pendingReview 对齐', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'prj-done-'))
  try {
    const change = '2026-12-30-pr-done'
    const run = (args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
    run(['init', '-q', '-b', 'main']); run(['config', 'user.email', 't@t']); run(['config', 'user.name', 't'])
    mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\n  lint: "node exit0.js"\nflow:\n  mode: thin\n')
    writeFileSync(join(cwd, '.sillyspec', '.gitignore'), '*\n')
    writeFileSync(join(cwd, 'exit0.js'), 'process.exit(0)\n')
    writeFileSync(join(cwd, 'base.txt'), 'base\n')
    run(['add', '.']); run(['commit', '-q', '-m', 'base'])
    const s1 = runCli(cwd, ['flow', 'start', '--change', change, '--review', '--input', '评审契约夹具变更面说明\n\n成功标准：\n- 夹具行为'])
    assert.equal(s1.status, 0, `${s1.stdout}\n${s1.stderr}`)
    const dir = join(cwd, '.sillyspec', 'changes', change)
    const q = '动哪些函数/端点/命令/文件格式？动词前缀格式逐行写（done 时按行 git grep 对账）：- 新增 `sym` @src/path.js、- 删除 `sym` @src/path.js、- 改签名 `old(params)` → `new(params)` @src/path.js、- 行为：<自由文本>；无契约变更写「无接口变更」。'
    writeFileSync(join(dir, 'design.md'), [
      '# 设计记录', '', '## 做法概述', '本变更怎么解决问题？改哪里、为什么选这个方案（一两段）。', '夹具做法。', '',
      '## 风险自判', '', '| 维度 | 相关性 | 依据 |', '|---|---|---|',
      '| 接口契约 | 相关 | 夹具 |',
      '| 边界与并发（盲维四问——每问必答，答不了即设计缺口） | 相关 | 夹具 |',
      '| 风险与死路 | 相关 | 夹具 |',
      '| 入口与边界 | 相关 | 夹具 |', '',
      '## 接口契约', '', q, '无接口变更。', '',
      '## 边界与并发（盲维四问——每问必答，答不了即设计缺口）', '',
      '1. 乱序/迟到到达：输入或事件乱序时，本设计的假设还成立吗？',
      '2. 并发写：两个执行体同时操作同一数据/文件会发生什么？',
      '3. 切换/生命周期：会话、请求或变更中途切换/中断时状态是否安全？',
      '4. 作用域：跨工作区/跨仓/多实例时数据会不会串台？',
      '夹具：不涉及。', '',
      '## 风险与死路', '', '本方案最大的风险是什么？试过但放弃的方案及放弃理由？', '夹具无。', '',
      '## 入口与边界', '',
      '逐行列出本功能的所有操作入口（新建/右键/拖拽/快捷键/刷新/切换/多实例/移动端/并行会话——开放集，按实际枚举）及其改动后预期行为。确定性：高=有既有 FR/文档/代码依据并在依据列注明；低=待用户裁决（approve 前用 AskUserQuestion 问用户落 decisions.md D-xxx 并在依据列引用，或确认无歧义改高填依据）。表格至少一行数据，纯文档/无行为入口的变更写「不适用：<理由>」单行。',
      '| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |', '|---|---|---|---|---|', '| CLI | 一次收敛 | 高 | FR-01 | — |', '',
      '## 文件变更清单', '', '| 操作 | 文件路径 | 说明 |', '|---|---|---|', '| 新增 | src/work.js | 交付 |', '',
    ].join('\n'))
    writeFileSync(join(dir, 'requirements.md'), readFileSync(join(dir, 'requirements.md'), 'utf8')
      .replace(/^- 行为规定：.*$/gm, '- 行为规定：必须按夹具执行')
      .replace(/^FR-(\d+): （待填.*$/gm, (m) => `${m.split(':')[0]}: 不适用：夹具无独立测试面`)
    )
    writeFileSync(join(dir, 'tasks.md'), '---\nauthor: fixture\n---\n\n# 任务注册表（Tasks）\n\n- [x] task-01: 交付 src/work.js（夹具）\n')
    const ap = runCli(cwd, ['flow', 'approve', '--change', change, '--user-confirmed'])
    assert.equal(ap.status, 0, `${ap.stdout}\n${ap.stderr}`)
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'work.js'), 'export const a = 1\n')
    writeFileSync(join(cwd, 'ev.txt'), 'ev\n')
    run(['add', 'ev.txt', 'src/work.js'])
    run(['commit', '-q', '-m', `work (${change} task-01)`])
    const d1 = runCli(cwd, ['flow', 'done', '--change', change, '--acceptance', 'skip'])
    const out = d1.stdout + d1.stderr
    assert.notEqual(d1.status, 0, '停在评审等待')
    const id = (out.match(/本次评审派发 ID：([0-9a-f-]{36})/) || [])[1]
    assert.ok(id, `应渲染评审任务书：${out.slice(-600)}`)
    const tbPath = join(dir, 'review-taskbook.md')
    assert.ok(existsSync(tbPath), 'review-taskbook.md 已落盘')
    const tb = readFileSync(tbPath, 'utf8')
    assert.ok(tb.includes(`本次评审派发 ID：${id}`), '任务书含派发 ID')
    const rj = runCli(cwd, ['flow', 'status', '--change', change, '--json'])
    const j = JSON.parse(rj.stdout.trim().split('\n').filter(Boolean).pop())
    assert.ok(j.pendingReview && j.pendingReview.active, 'pendingReview active')
    assert.equal(j.pendingReview.dispatchId, id)
    assert.equal(j.pendingReview.taskbookPath, tbPath)
    assert.ok(j.pendingReview.materialKey && j.pendingReview.expiresAt, '含 materialKey/expiresAt')
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})
