/**
 * sentinel-wiring.test.mjs — 哨兵断言两道收口接线（2026-09-25-sentinel-wiring）
 *
 * 验收面：①flow done 侧：tasks.md 全勾零证据 → 拒收 exit 1 点名缺失任务；全勾+提交标题或
 * 正文带 task-NN token → 放行（勾选直改不走 amend——2026-09-25 哈希勾选态归一后正常勾选
 * 不再触发指纹门，坑1/坑2 口径对齐）；非全勾 → 放行不变；②接线钉（同源 import）。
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
  const cwd = mkdtempSync(join(tmpdir(), 'sw-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf-8', timeout: 180_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  return { cwd, cli }
}

function fillSlots(cwd, change) {
  const base = join(cwd, '.sillyspec', 'changes', change)
  const dp = join(base, 'design.md')
  const dText = readFileSync(dp, 'utf8')
  if (/<!--AGENT:槽\d+/.test(dText)) {
    writeFileSync(dp, dText.replace(/(<!--AGENT:槽\d+[^\n]*-->)/g, '$1\n不适用：哨兵夹具'))
    writeFileSync(join(base, 'requirements.md'), readFileSync(join(base, 'requirements.md'), 'utf8')
      .replace(/(<!--AGENT:FR区[^\n]*-->)/g, '$1\n### FR-01: 哨兵夹具行为\nGiven 轻量变更在跑\nWhen flow done 执行\nThen 哨兵通过')
      .replace(/(<!--AGENT:测试绑定FR-\d+[^\n]*-->)/g, '$1\n不适用：哨兵夹具'))
  } else {
    writeFileSync(dp, dText.replace(/^(本变更怎么解决问题|动哪些函数|逐行列出|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/gm, '$&\n不适用：哨兵夹具'))
    writeFileSync(join(base, 'requirements.md'), readFileSync(join(base, 'requirements.md'), 'utf8')
      .replace(/^- （待撰写.*$/gm, '- 系统 MUST 哨兵通过（哨兵夹具行为句）')
      .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：哨兵夹具'))
  }
  // spec 断点批准（v2 起草变更的 done 前提）
  const ap = spawnSync(process.execPath, [CLI, 'flow', 'approve', '--change', change], { cwd, encoding: 'utf8', timeout: 180_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  assert.equal(ap.status, 0, `flow approve 失败: ${ap.stdout}\n${ap.stderr}`)
}

test('① flow done 哨兵：全勾零证据拒收（种子/覆写同判）/ 全勾+token 放行 / 非全勾放行', () => {
  // 形态 A：覆写任务全勾零证据 → 拒（每格勾选=完成主张，一律要 per-task 证据——
  // 2026-10-07-thin-tasks-v3 起统一判据，不再区分镜像/覆写来源）
  {
    const { cwd, cli } = makeRepo()
    const change = '2026-09-02-sw-fake'
    assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X']).status, 0)
    const cd = join(cwd, '.sillyspec', 'changes', change)
    fillSlots(cwd, change)
    // 覆写任务面（真实实现路径形态）再全勾
    writeFileSync(join(cd, 'tasks.md'), readFileSync(join(cd, 'tasks.md'), 'utf8').replace(/- \[ \] task-\d+: [^\n]+/, '- [ ] task-01: 实现行为 X 的真实工作单元').replace(/- \[ \]/g, '- [x]'))
    writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
    execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
    execFileSync('git', ['commit', '-q', '-m', 'work（无 task token）'], { cwd, stdio: 'pipe' })
    const f = cli(['flow', 'done', '--acceptance', 'skip', '--change', change])
    assert.equal(f.status, 1, '覆写全勾零证据应拒')
    assert.doesNotMatch(f.stdout + f.stderr, /指纹失配/, '坑1：正常勾选不再触发指纹门（拒在哨兵不在指纹）')
    assert.match(f.stdout + f.stderr, /哨兵断言拒收/, '哨兵文案')
    // 清理 fail-open：flow done 后台 spec-sync 句柄释放延迟时 rmSync EPERM（Windows），不得把契约断言的结果淹没
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* 留给系统临时目录回收 */ }
  }
  // 形态 A2：机器种子行全勾零证据 → 同样拒收（2026-10-07-thin-tasks-v3：镜像豁免退役——
  // 种子行勾选同样是完成主张；出口=补 token 提交或 --allow-batch-tick 类显式旁路）
  {
    const { cwd, cli } = makeRepo()
    const change = '2026-09-02-sw-mirror'
    assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X', '--no-review']).status, 0)
    const cd = join(cwd, '.sillyspec', 'changes', change)
    fillSlots(cwd, change)
    writeFileSync(join(cd, 'tasks.md'), readFileSync(join(cd, 'tasks.md'), 'utf8').replace(/- \[ \]/g, '- [x]'))
    writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
    execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
    execFileSync('git', ['commit', '-q', '-m', 'work（无 task token）'], { cwd, stdio: 'pipe' })
    const f = cli(['flow', 'done', '--acceptance', 'skip', '--change', change])
    assert.equal(f.status, 1, `种子行全勾零证据应拒收（豁免已退役）: ${f.stdout}\n${f.stderr}`)
    assert.match(f.stdout + f.stderr, /哨兵断言拒收/, '统一判据拒收文案')
    // 清理 fail-open：flow done 后台 spec-sync 句柄释放延迟时 rmSync EPERM（Windows），不得把契约断言的结果淹没
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* 留给系统临时目录回收 */ }
  }
  // 形态 B：全勾 + 提交标题带配对交付标记 → 过（哨兵绿行，收口继续）
  // 2026-12-15-autotick-change-attribution 依法修订（用户约束 3/4）：原提交 `feat: task-01 行为 X`
  // 是段外匿名 token——归属不明不得单独背书；改为 task tick 模板的配对形态 `(<变更名> task-NN)`，
  // 断言结构不变（全勾+证据放行）。
  {
    const { cwd, cli } = makeRepo()
    const change = '2026-09-01-sw-real'
    // --no-review：聚焦哨兵不测评审（勾选直改后无 edit_ratio，评审定档与本用例无关）
    assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X', '--no-review']).status, 0)
    const cd = join(cwd, '.sillyspec', 'changes', change)
    fillSlots(cwd, change)
    writeFileSync(join(cd, 'tasks.md'), readFileSync(join(cd, 'tasks.md'), 'utf8').replace(/- \[ \]/g, '- [x]'))
    writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
    execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
    execFileSync('git', ['commit', '-q', '-m', `feat: 行为 X (${change} task-01)`], { cwd, stdio: 'pipe' })
    const ok = cli(['flow', 'done', '--acceptance', 'skip', '--change', change])
    assert.equal(ok.status, 0, `全勾+token 应放行收口: ${ok.stdout}\n${ok.stderr}`)
    assert.match(ok.stdout, /哨兵：全勾/, '哨兵绿行在场')
    assert.doesNotMatch(ok.stdout + ok.stderr, /指纹失配/, '坑1：勾选直改过指纹门')
    // 清理 fail-open：flow done 后台 spec-sync 句柄释放延迟时 rmSync EPERM（Windows），不得把契约断言的结果淹没
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* 留给系统临时目录回收 */ }
  }
  // 形态 B2：全勾 + 配对标记只在提交正文（标题无 token）→ 过（坑2：证据面=整条提交消息中的
  // 结构化配对段；2026-12-15 起正文散文 token 不计，正文括号段配对标记照常计）
  {
    const { cwd, cli } = makeRepo()
    const change = '2026-09-01-sw-body-token'
    assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X', '--no-review']).status, 0)
    const cd = join(cwd, '.sillyspec', 'changes', change)
    fillSlots(cwd, change)
    writeFileSync(join(cd, 'tasks.md'), readFileSync(join(cd, 'tasks.md'), 'utf8').replace(/- \[ \]/g, '- [x]'))
    writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
    execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
    execFileSync('git', ['commit', '-q', '-m', `feat: 行为 X 落地（标记在正文）\n\n交付：(${change} task-01)`], { cwd, stdio: 'pipe' })
    const ok = cli(['flow', 'done', '--acceptance', 'skip', '--change', change])
    assert.equal(ok.status, 0, `正文 token 应过哨兵放行收口: ${ok.stdout}\n${ok.stderr}`)
    assert.match(ok.stdout, /哨兵：全勾/, '哨兵绿行在场（正文 token 计证据）')
    // 清理 fail-open：flow done 后台 spec-sync 句柄释放延迟时 rmSync EPERM（Windows），不得把契约断言的结果淹没
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* 留给系统临时目录回收 */ }
  }
  // 形态 C：非全勾（默认未勾）→ 拒收（2026-10-07-allticked-gate：tasks.md 是完成状态机，
  // openspec all_done 对齐——旧 advisory 放行退役）
  {
    const { cwd, cli } = makeRepo()
    const change = '2026-09-02-sw-partial'
    assert.equal(cli(['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--input', '补齐任务行为验证的面\n成功标准：\n- 行为 X']).status, 0)
    fillSlots(cwd, change)
    writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
    execFileSync('git', ['add', 'work.js'], { cwd, stdio: 'pipe' })
    execFileSync('git', ['commit', '-q', '-m', 'work'], { cwd, stdio: 'pipe' })
    const f = cli(['flow', 'done', '--acceptance', 'skip', '--change', change])
    assert.equal(f.status, 1, '未全勾应拒收')
    assert.match(f.stdout + f.stderr, /任务未全勾/, '全勾硬门文案')
    assert.match(f.stdout + f.stderr, /task tick/, '出口指引含 tick 动词')
    // 清理 fail-open：flow done 后台 spec-sync 句柄释放延迟时 rmSync EPERM（Windows），不得把契约断言的结果淹没
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* 留给系统临时目录回收 */ }
  }
})

test('② 接线钉：flow done 与 quick 门两侧同源 import detectFakeCheckCompletion', () => {
  const flowSrc = readFileSync(join(ROOT, 'src', 'flow.js'), 'utf8')
  const quickSrc = readFileSync(join(ROOT, 'src', 'run', 'quick-audit.js'), 'utf8')
  assert.match(flowSrc, /sentinel-assertions/, 'flow 侧接线')
  assert.match(quickSrc, /sentinel-assertions/, 'quick 侧接线')
})
