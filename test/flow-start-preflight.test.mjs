// 2026-12-30-init-and-spec-experience-p1-3 FR-03：flow start 前置检查一次报全 + 失败零副作用
//
// 覆盖：参数/配置/local.yaml/清晰度/预审同意门/归档同名多条件同屏全列（原文案保留，单条件无总头）；
// 任一阻断时零写入（不建 change 目录、不落 DB 行、不消费预审标记、不拉起 watcher）；
// 修复后重试幂等；重复执行走恢复简报；并发不同变更名互不干扰。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectFlowStartBlockers, formatFlowStartBlockers } from '../src/flow-start-preflight.js'
import { markHindsight } from '../src/route-hindsight.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BIN = join(ROOT, 'bin', 'sillyspec.js')

const roots = []
function makeRepo({ localYaml = true } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'fsp-'))
  roots.push(cwd)
  const git = (...a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  git('init', '-q')
  git('config', 'user.email', 't@t')
  git('config', 'user.name', 't')
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  if (localYaml) writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  git('add', '.')
  git('commit', '-q', '-m', 'base')
  return cwd
}
function cli(cwd, args, extraEnv = {}) {
  const env = { ...process.env, SILLYSPEC_WATCHER: '0', SILLYSPEC_GRAPH_WARM_BG: '0', ...extraEnv }
  return spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', timeout: 120_000, env })
}
const stPath = (cwd, change) => join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
const INPUT_OK = (t = '夹具标题一个合适的长度') => `${t}\n\n成功标准：\n- 通过`
test.onFinish?.(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* best-effort */ } } })

test('单元：collectFlowStartBlockers 聚合参数/配置类阻断且顺序固定；单条无总头', () => {
  const r = collectFlowStartBlockers({
    routeBy: 'bogus', authorizedText: '用户原话', routeBasisText: '依据', docProtocolFlag: 'v9', modeLegacy: true,
  })
  const codes = r.blockers.map((b) => b.code)
  assert.deepEqual(codes, ['route_by_invalid', 'routing_flag_mutex', 'doc_protocol_invalid', 'flow_mode_legacy'])
  const multi = formatFlowStartBlockers(r.blockers)
  assert.match(multi[0], /共 4 项阻断/, '多条时加总头一次全列')
  const lines = multi.join('\n')
  for (const needle of ['--route-by 取值非法', '--authorized 与 --route-basis/--route-by auto 互斥', '--doc-protocol 取值非法', 'flow.mode=legacy']) {
    assert.ok(lines.includes(needle), `含原阻断文案: ${needle}`)
  }
  const single = formatFlowStartBlockers([{ code: 'x', lines: ['❌ 单条'] }])
  assert.deepEqual(single, ['❌ 单条'], '单条阻断逐字原样（无总头）')
})

test('多条件缺失一次报全且失败零副作用', () => {
  // 无 local.yaml 的初始化仓：同时缺 local.yaml + 缺 input + 非法 --route-by
  const cwd = makeRepo({ localYaml: false })
  const change = '2026-12-30-fsp-multi'
  const r = cli(cwd, ['flow', 'start', '--change', change, '--route-by', 'bogus'])
  assert.equal(r.status, 2, '多条件阻断 exit 2')
  assert.match(r.stderr, /共 3 项阻断/, '一次全列 3 项（不再修一项报一项）')
  assert.ok(r.stderr.includes('--route-by 取值非法'), '参数阻断同屏列出')
  assert.ok(r.stderr.includes('local.yaml 不存在'), 'local.yaml 阻断同屏列出（带修复线索）')
  assert.ok(r.stderr.includes('sillyspec init'), 'local.yaml 阻断给可执行修复')
  assert.ok(r.stderr.includes('需求不够清晰'), '清晰度阻断同屏列出')
  // 零副作用：无变更目录 / 无 DB 行
  assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', change)), false, '失败不创建 change 目录')
  assert.equal(existsSync(join(cwd, '.sillyspec', '.runtime', 'sillyspec.db')), false, '失败不落进度库')
  // 修复后重试成功（同一变更名）
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node exit0.js"\nflow:\n  mode: thin\n')
  const ok = cli(cwd, ['flow', 'start', '--change', change, '--input', INPUT_OK()])
  assert.equal(ok.status, 0, `修复后重试应成功: ${ok.stderr}`)
  assert.equal(existsSync(stPath(cwd, change)), true, '修复后落 flow-state')
})

test('仅缺 local.yaml（其余合法）→ 输出与原文案一致（无总头）', () => {
  const cwd = makeRepo({ localYaml: false })
  const r = cli(cwd, ['flow', 'start', '--change', '2026-12-30-fsp-ly', '--input', INPUT_OK()])
  assert.equal(r.status, 2)
  assert.ok(!r.stderr.includes('项阻断'), '单条件不加总头')
  assert.ok(r.stderr.includes('local.yaml 不存在——先跑 sillyspec init'), '原文案保留')
})

test('清晰度门单条件：文案逐字保留且零目录', () => {
  const cwd = makeRepo()
  const change = '2026-12-30-fsp-clarity'
  const r = cli(cwd, ['flow', 'start', '--change', change])
  assert.equal(r.status, 2)
  assert.ok(!r.stderr.includes('项阻断'), '单条件不加总头')
  assert.ok(r.stderr.includes(`❓ 需求不够清晰（--input 缺失）——轻量跑道假定输入已含决策，两选一：`))
  assert.ok(r.stderr.includes(`sillyspec run brainstorm --change ${change}`))
  assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', change)), false)
})

test('预审同意门 + 清晰度门同报：失败不消费预审标记、不建目录、不起 watcher', () => {
  const cwd = makeRepo()
  markHindsight({ cwd, specBase: join(cwd, '.sillyspec'), change: '2026-12-30-fsp-old', metrics: { designRewriteRatio: 0.8, tasksRewriteRatio: 0.2, blindDims: 0, testFailures: 0 } })
  const markPath = join(cwd, '.sillyspec', '.runtime', 'route-hindsight.json')
  assert.equal(existsSync(markPath), true, '前提：标记在场')
  const change = '2026-12-30-fsp-gate'
  // 去掉 NODE_TEST_CONTEXT 与 SILLYSPEC_WATCHER 逃生阀，验证失败不拉起 watcher
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  delete env.SILLYSPEC_WATCHER
  const r = cli(cwd, ['flow', 'start', '--change', change], env)
  assert.equal(r.status, 2)
  assert.match(r.stderr, /共 2 项阻断/, '清晰度 + 同意门同报')
  assert.ok(r.stderr.includes('预段选道同意门：上个轻量变更「2026-12-30-fsp-old」'), '同意门文案在位')
  assert.ok(r.stderr.includes('需求不够清晰'), '清晰度文案在位')
  assert.equal(existsSync(markPath), true, '失败不消费预审标记')
  assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', change)), false, '失败不建变更目录')
  const stateDir = join(cwd, '.sillyspec', '.runtime', 'state')
  const watcherFiles = existsSync(stateDir) ? readdirSync(stateDir).filter((f) => f.includes('watcher')) : []
  assert.deepEqual(watcherFiles, [], '失败不拉起 watcher')
  // 补齐 input + --no-prestage 重试：成功且标记被消费、留痕 prestage_ack
  const ok = cli(cwd, ['flow', 'start', '--change', change, '--input', INPUT_OK(), '--no-prestage'])
  assert.equal(ok.status, 0, `重试应成功: ${ok.stderr}`)
  assert.ok(ok.stdout.includes('预段同意门：已按 --no-prestage 声明放行'), '放行行在场')
  assert.equal(existsSync(markPath), false, '成功后消费标记')
  assert.match(readFileSync(stPath(cwd, change), 'utf8'), /prestage_ack: true/, 'prestage_ack 留痕')
})

test('归档同名 + 清晰度同报；修复重试幂等（重复执行走恢复简报）', () => {
  const cwd = makeRepo()
  const change = '2026-12-30-fsp-arch'
  mkdirSync(join(cwd, '.sillyspec', 'changes', 'archive', change), { recursive: true })
  const r = cli(cwd, ['flow', 'start', '--change', change])
  assert.equal(r.status, 2)
  assert.match(r.stderr, /共 2 项阻断/)
  assert.ok(r.stderr.includes(`变更「${change}」已归档`), '归档同名同报')
  assert.ok(r.stderr.includes('需求不够清晰'), '清晰度同报')
  // 换名成功；同变更名重复执行 → 恢复简报（幂等，不重置）
  const c2 = '2026-12-30-fsp-arch2'
  assert.equal(cli(cwd, ['flow', 'start', '--change', c2, '--input', INPUT_OK()]).status, 0)
  const s1 = readFileSync(stPath(cwd, c2), 'utf8')
  const rep = cli(cwd, ['flow', 'start', '--change', c2, '--input', INPUT_OK()])
  assert.equal(rep.status, 0, `重复 start 应走恢复: ${rep.stderr}`)
  assert.match(rep.stdout, /恢复简报/, '重入走恢复简报')
  assert.equal(readFileSync(stPath(cwd, c2), 'utf8').includes('baseline_commit'), true)
  assert.ok(s1.includes('baseline_commit'))
})

test('并发不同变更名立项互不干扰（两进程同时 flow start）', async () => {
  const cwd = makeRepo()
  const runAsync = (change) => new Promise((resolve) => {
    const p = spawn(process.execPath, [BIN, 'flow', 'start', '--change', change, '--input', INPUT_OK()], {
      cwd, env: { ...process.env, SILLYSPEC_WATCHER: '0', SILLYSPEC_SESSION_ID: `s-${change}` },
    })
    let err = ''
    p.stderr.on('data', (d) => { err += d })
    p.on('close', (code) => resolve({ code, err }))
    p.on('error', (e) => resolve({ code: -1, err: String(e) }))
  })
  const [a, b] = await Promise.all([runAsync('2026-12-30-fsp-conc-a'), runAsync('2026-12-30-fsp-conc-b')])
  assert.equal(a.code, 0, `并发 A 应成功: ${a.err}`)
  assert.equal(b.code, 0, `并发 B 应成功: ${b.err}`)
  assert.equal(existsSync(stPath(cwd, '2026-12-30-fsp-conc-a')), true, 'A 落盘')
  assert.equal(existsSync(stPath(cwd, '2026-12-30-fsp-conc-b')), true, 'B 落盘')
})
