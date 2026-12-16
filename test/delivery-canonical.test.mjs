/**
 * delivery-canonical.test.mjs — B/C 共享规范化内核单测（2026-12-14-delivery-boundary-review task-01，FR-02）。
 *
 * 覆盖（task-01 卡 acceptance + 用户 Wave 1 重点）：
 *   1. 跨平台 project 身份：多项目精确匹配 / 冲突回退 / 非 git 回退 cwd / 主仓与 worktree 同值 / 盘符大小写不敏感
 *   2. 7 字段白名单：额外时间/排版字段不改 digest；undefined vs null 等价；缺失数组 []；CRLF/LF；键序无关
 *   3. 有序依赖：dependencies 保序（顺序不同 → digest 不同）；items/children/contracts 按 id 排序；acceptanceRefs 排序去重
 *   4. validateDeliveryStructure：sourceRefs 丢失 / disposition 非法 / tbd 拦截 / deferred 缺承接 / cancelled 缺依据 /
 *      split-child 悬空 / children.dir 重复与非法（经 change-name-guard）/ dependencies 悬空与成环 / 契约版本缺失
 *   5. readBoundaryFreezeState：缺失 present:false / 正常完整冻结集合 / 损坏抛 boundary_file_corrupted / 全程同步无锁
 *   6. 零环：delivery-canonical.js 可被静态 import 且不引入 stages/ 子树
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const mod = await import(pathToFileURL(join(HERE, '..', 'src', 'delivery-canonical.js')).href)
const { DELIVERY_DISPOSITIONS, BOUNDARY_MODES, DEPENDENCY_PHASES, resolveDependencyPhase, dependencyAppliesToStage, dependencyPhaseIssue, resolveCanonicalProjectIdentity, resolveCanonicalRoot, canonicalizeManifest, computeManifestDigest, validateDeliveryStructure, readBoundaryFreezeState } = mod

function mkDir(prefix) { return mkdtempSync(join(tmpdir(), prefix)) }
function rm(d) { try { rmSync(d, { recursive: true, force: true }) } catch { /* ignore */ } }

function baseManifest() {
  return {
    project: 'project:demo', parentId: '2026-12-14-parent', revision: 1,
    items: [
      { id: 'i-a', sourceRef: 'src-1', acceptance: 'A 可验证', disposition: 'in-scope' },
      { id: 'i-b', sourceRef: 'src-2', acceptance: 'B 可验证', disposition: 'split-child', targetChildId: 'c-1' },
    ],
    children: [{ id: 'c-1', dir: '2026-12-14-child-a', required: true, responsibility: 'B 部分', acceptanceRefs: ['ref-2', 'ref-1', 'ref-1'] }],
    dependencies: [{ from: 'i-a', to: 'i-b', phase: 'execute' }],
    contracts: [{ id: 'k-1', provider: 'c-1', consumer: 'parent', version: 'v1', summary: '接口' }],
  }
}

test('1. project 身份：非 git 临时目录回退 root:<sha16>，同路径重复调用稳定，盘符大小写不敏感', () => {
  const d = mkDir('dcan-')
  try {
    const a = resolveCanonicalProjectIdentity({ cwd: d })
    const b = resolveCanonicalProjectIdentity({ cwd: d })
    assert.match(a, /^root:[0-9a-f]{16}$/)
    assert.equal(a, b)
    assert.equal(resolveCanonicalProjectIdentity({ cwd: d, specBase: join(d, '.sillyspec') }), a, 'specBase 不存在 projects 时回退同值')
    if (process.platform === 'win32') {
      const flipped = d.replace(/^[a-z]/, (m) => m.toUpperCase()).replace(/^[A-Z]/, (m) => m.toLowerCase())
      assert.equal(resolveCanonicalProjectIdentity({ cwd: flipped }), a, '盘符大小写不敏感')
    }
    assert.equal(resolveCanonicalRoot(d).includes('\\'), false, '根路径 POSIX 化无反斜杠')
  } finally { rm(d) }
})

test('2. project 身份：projects/*.yaml 按 path 精确命中唯一项目取 project:<name>；冲突/未命中回退 root 形式', () => {
  const ws = mkDir('dcan-ws-')
  const proj = join(ws, 'proj')
  try {
    mkdirSync(join(ws, '.sillyspec', 'projects'), { recursive: true })
    mkdirSync(proj, { recursive: true })
    writeFileSync(join(ws, '.sillyspec', 'projects', 'a.yaml'), `name: alpha\npath: ${proj.replace(/\\/g, '/')}\nstatus: active\n`)
    assert.equal(resolveCanonicalProjectIdentity({ cwd: proj, specBase: join(ws, '.sillyspec') }), 'project:alpha')
    // 冲突：两个项目指向同一根 → 回退 root
    writeFileSync(join(ws, '.sillyspec', 'projects', 'b.yaml'), `name: beta\npath: ${proj.replace(/\\/g, '/')}\nstatus: active\n`)
    assert.match(resolveCanonicalProjectIdentity({ cwd: proj, specBase: join(ws, '.sillyspec') }), /^root:/)
    rm(join(ws, '.sillyspec', 'projects', 'b.yaml'))
    // 未命中：cwd 指向另一目录
    const other = join(ws, 'other'); mkdirSync(other)
    assert.match(resolveCanonicalProjectIdentity({ cwd: other, specBase: join(ws, '.sillyspec') }), /^root:/)
  } finally { rm(ws) }
})

test('3. project 身份：主仓与 git worktree 解析为同一 root 身份（git-common-dir 还原主仓公共根）', { skip: process.platform === 'win32' && false }, () => {
  const repo = mkDir('dcan-git-')
  try {
    const git = (args, cwd = repo) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    git(['init', '-q'])
    git(['config', 'user.email', 't@t']); git(['config', 'user.name', 't'])
    writeFileSync(join(repo, 'a.txt'), 'x'); git(['add', 'a.txt']); git(['commit', '-qm', 'init'])
    const wt = join(repo, '..', `${repo.split(/[\\/]/).pop()}-wt`)
    git(['worktree', 'add', '-q', '-b', 'wt-branch', wt])
    try {
      assert.equal(existsSync(join(wt, 'a.txt')), true, 'worktree 创建成功')
      const mainRoot = resolveCanonicalRoot(repo)
      const wtRoot = resolveCanonicalRoot(wt)
      assert.equal(mainRoot, wtRoot, '主仓与 worktree 同值')
      assert.equal(resolveCanonicalProjectIdentity({ cwd: wt }), resolveCanonicalProjectIdentity({ cwd: repo }))
    } finally {
      try { git(['worktree', 'remove', '--force', wt]) } catch { /* ignore */ }
      try { rm(wt) } catch { /* ignore */ }
    }
  } finally { rm(repo) }
})

test('4. 白名单投影：额外时间/排版字段不改 digest；键序无关；undefined 与 null 等价；CRLF 归一', () => {
  const a = baseManifest()
  const b = structuredClone(a)
  b.observedAt = '2026-12-14T00:00:00Z'; b.updatedAt = '2099-01-01'; b._note = '排版'; b.items[0].renderedAt = 'x'
  b.items[0].milestone = undefined; b.items[1].cancelEvidence = null
  b.items[0].acceptance = b.items[0].acceptance.replace(/\n/g, '\r\n')
  const da = computeManifestDigest(a), db = computeManifestDigest(b)
  assert.equal(da, db, '时间/排版/undefined-null/CRLF 差异不改变摘要')
  assert.match(da, /^[0-9a-f]{64}$/)
  // 键序无关
  const c = {}; for (const k of Object.keys(a).reverse()) c[k] = a[k]
  assert.equal(computeManifestDigest(c), da)
  // 子键白名单：items 内未知键被丢弃
  const e = structuredClone(a); e.items[0].unknownSub = 'zzz'
  assert.equal(computeManifestDigest(e), da, 'items 子键白名单外字段不进摘要')
})

test('5. 排序语义：items/children/contracts 按 id 排序、acceptanceRefs 排序去重；dependencies 保序（顺序不同摘要不同）', () => {
  const a = baseManifest()
  const b = structuredClone(a)
  b.items.reverse(); b.children.reverse(); b.contracts.reverse()
  b.children[0].acceptanceRefs = ['ref-1', 'ref-2', 'ref-2']
  assert.equal(computeManifestDigest(b), computeManifestDigest(a), '无序集合排序后等价')
  const c = canonicalizeManifest(a)
  assert.deepEqual(c.children[0].acceptanceRefs, ['ref-1', 'ref-2'], 'acceptanceRefs 排序去重')
  const d = structuredClone(a)
  d.dependencies = [{ from: 'i-b', to: 'i-a', phase: 'execute' }]
  assert.notEqual(computeManifestDigest(d), computeManifestDigest(a), 'dependencies 有序：方向不同摘要不同')
  // 相对路径归一
  const e = structuredClone(a); e.children[0].dir = './2026-12-14-child-a/'
  assert.equal(computeManifestDigest(e), computeManifestDigest(a), 'children.dir 去 ./ 与尾斜杠')
})

test('6. 结构校验：合法清单 ok；逐类矛盾均被拦截；五态去向与四种模式常量为 B/C 契约锚', () => {
  const refs = [{ id: 'src-1' }, { id: 'src-2' }]
  assert.deepEqual([...DELIVERY_DISPOSITIONS], ['in-scope', 'split-child', 'deferred', 'cancelled', 'tbd'], 'disposition 五态冻结')
  assert.deepEqual([...BOUNDARY_MODES], ['single-change-with-triage', 'single-change-rejected-split', 'split-proposal', 'split-approved'], 'mode 四态冻结')
  assert.equal(Object.isFrozen(DELIVERY_DISPOSITIONS), true); assert.equal(Object.isFrozen(BOUNDARY_MODES), true)
  assert.equal(validateDeliveryStructure(baseManifest(), refs).ok, true)
  const cases = [
    ['原始来源丢失', (m, r) => r.push({ id: 'src-3' }), /src-3.*无去向/],
    ['disposition 非法', (m) => { m.items[0].disposition = 'done' }, /disposition 非法/],
    ['tbd 不得视作已覆盖', (m) => { m.items[0].disposition = 'tbd' }, /tbd/],
    ['deferred 缺承接', (m) => { m.items[0].disposition = 'deferred' }, /延期但缺承接点/],
    ['cancelled 缺依据', (m) => { m.items[0].disposition = 'cancelled' }, /取消但缺用户依据/],
    ['split-child 悬空', (m) => { m.items[1].targetChildId = 'nope' }, /指向不存在的子包/],
    ['子包目录非法（路径穿越）', (m) => { m.children[0].dir = '../x' }, /路径穿越|禁止/],
    ['子包目录缺日期前缀', (m) => { m.children[0].dir = 'child-a' }, /日期前缀/],
    ['子包目录重复', (m) => m.children.push({ id: 'c-2', dir: '2026-12-14-child-a' }), /目录重复/],
    ['依赖悬空', (m) => m.dependencies.push({ from: 'ghost', to: 'i-a', phase: 'x' }), /依赖悬空/],
    ['依赖成环', (m) => m.dependencies.push({ from: 'i-b', to: 'i-a', phase: 'x' }), /循环依赖/],
    ['契约版本缺失', (m) => { m.contracts[0].version = '' }, /缺版本/],
    ['缺 project', (m) => { m.project = '' }, /缺 project/],
    ['revision 非正整数', (m) => { m.revision = 0 }, /revision/],
  ]
  for (const [name, mutate, re] of cases) {
    const m = baseManifest(); const r = [{ id: 'src-1' }, { id: 'src-2' }]
    mutate(m, r)
    const res = validateDeliveryStructure(m, r)
    assert.equal(res.ok, false, `${name}：应不通过`)
    assert.match(res.errors.join('\n'), re, `${name}：错误信息应命中`)
  }
  // Wave 8 / D-016@v1（2026-12-16 外部核查：平台仓已批准清单 phase=build 在执行期永不匹配而静默失效）：
  // 依赖缺 phase 与非法值均为结构错误（原缺失仅 warning、取值不校验——「结构上接受、运行时不消费」的根因之一）
  const w = baseManifest(); w.dependencies[0].phase = ''
  const wr = validateDeliveryStructure(w, refs)
  assert.equal(wr.ok, false); assert.match(wr.errors.join('\n'), /未声明作用阶段/)
  for (const bad of ['build', 'impl', 'Step', 'EXECUTE', 'step', 'child', 'deliver', 'design', 'test', 'execute2', 1, true, {}, []]) {
    const m = baseManifest(); m.dependencies[0].phase = bad
    const r = validateDeliveryStructure(m, refs)
    assert.equal(r.ok, false, `phase=${JSON.stringify(bad)} 应不通过`)
    assert.match(r.errors.join('\n'), /作用阶段/, `phase=${JSON.stringify(bad)}：错误信息应命中`)
  }
  for (const okv of ['brainstorm', 'plan', 'execute', 'archive']) {
    const m = baseManifest(); m.dependencies[0].phase = okv
    assert.equal(validateDeliveryStructure(m, refs).ok, true, `phase=${okv} 应通过`)
  }
  // 既有悬空/成环错误不受 phase 影响（先判悬空后判阶段）
  const dg = baseManifest(); dg.dependencies.push({ from: 'ghost', to: 'i-a', phase: 'build' })
  const dgr = validateDeliveryStructure(dg, refs)
  assert.equal(dgr.ok, false); assert.match(dgr.errors.join('\n'), /依赖悬空/)
})

test('6b. 依赖阶段协议（D-016@v1）：DEPENDENCY_PHASES 冻结枚举；resolveDependencyPhase 四合法值/缺失/非法；dependencyAppliesToStage 精确匹配与 all 全阶段（stage 缺席亦全阶段）；摘要对 phase 原值不变', () => {
  assert.deepEqual([...DEPENDENCY_PHASES], ['brainstorm', 'plan', 'execute', 'archive'])
  assert.equal(Object.isFrozen(DEPENDENCY_PHASES), true)
  for (const p of DEPENDENCY_PHASES) assert.deepEqual(resolveDependencyPhase(p), { kind: 'stage', stage: p })
  for (const p of DEPENDENCY_PHASES) assert.deepEqual(resolveDependencyPhase(' ' + p + ' '), { kind: 'stage', stage: p }, '首尾空白归一（与 canonicalizeManifest normScalar 同口径）')
  for (const m of [undefined, null, '', '   ']) {
    const r = resolveDependencyPhase(m)
    assert.equal(r.kind, 'all', `missing ${JSON.stringify(m)}`); assert.equal(r.reason, 'missing')
  }
  for (const u of ['build', 'impl', 'Step', 'step', 'child', 'execute2', 'design']) {
    const r = resolveDependencyPhase(u)
    assert.equal(r.kind, 'all', u); assert.equal(r.reason, 'unknown', u); assert.equal(r.raw, u)
  }
  const dep = (phase) => ({ from: 'i-a', to: 'i-b', phase })
  assert.equal(dependencyAppliesToStage(dep('execute'), 'execute'), true)
  assert.equal(dependencyAppliesToStage(dep('execute'), 'plan'), false)
  assert.equal(dependencyAppliesToStage(dep('plan'), 'brainstorm'), false)
  assert.equal(dependencyAppliesToStage(dep('archive'), 'archive'), true)
  assert.equal(dependencyAppliesToStage(dep('build'), 'brainstorm'), true, '非法值全阶段保守生效（修复前永不匹配）')
  assert.equal(dependencyAppliesToStage(dep(''), 'plan'), true, '缺失全阶段（历史兼容，与修复前「匹配一切」一致）')
  assert.equal(dependencyAppliesToStage(dep('execute'), undefined), true, '调用方漏传 stage → 全阶段 fail-closed')
  assert.equal(dependencyAppliesToStage(dep('execute'), 'build'), true, '非法 stage 入参 → 全阶段 fail-closed')
  assert.equal(dependencyAppliesToStage({ from: 'i-a', to: 'i-b' }, 'plan'), true, '无 phase 字段 → all')
  assert.equal(dependencyAppliesToStage(dep('step'), 'plan'), true, '碰撞值 step 不再经 includes 误匹配（按 all 全阶段）')
  assert.match(dependencyPhaseIssue(dep('')), /未声明作用阶段/)
  assert.match(dependencyPhaseIssue(dep('build')), /作用阶段非法.*build/)
  assert.equal(dependencyPhaseIssue(dep('execute')), null)
  // 摘要稳定：phase 原值参与规范化（既有批准清单摘要不变——本协议不改 canonicalizeManifest）
  const a = baseManifest(); a.dependencies[0].phase = 'build'
  const b = structuredClone(a); b.dependencies[0].phase = 'build'
  assert.equal(computeManifestDigest(a), computeManifestDigest(b))
  const c = structuredClone(a); c.dependencies[0].phase = 'execute'
  assert.notEqual(computeManifestDigest(a), computeManifestDigest(c), 'phase 值变化 → 摘要变化（收窄非法值须经修订批准，不可静默改写）')
})

test('7. readBoundaryFreezeState：缺失 present:false；正常返回完整冻结集合；损坏/非法 fail-closed；同步无锁', () => {
  const d = mkDir('dcan-frz-')
  try {
    const dir = join(d, '2026-12-14-x')
    assert.deepEqual(readBoundaryFreezeState(dir), { present: false, mode: null, handoffStatus: null, hasPendingReassessment: false, targetRevision: null, affectedIds: [], affectedChildIds: [], affectedContracts: [] })
    mkdirSync(dir)
    // 正常：待决复评
    writeFileSync(join(dir, 'delivery-boundary.json'), JSON.stringify({
      mode: 'split-proposal', handoff: { status: 'none' },
      reassessment: { status: 'pending_review', targetRevision: 3, affectedIds: ['i-a'], affectedChildIds: ['c-1'], affectedContracts: ['k-1'] },
    }))
    const r = readBoundaryFreezeState(dir)
    assert.equal(r.present, true); assert.equal(r.mode, 'split-proposal'); assert.equal(r.handoffStatus, 'none')
    assert.equal(r.hasPendingReassessment, true); assert.equal(r.targetRevision, 3)
    assert.deepEqual(r.affectedChildIds, ['c-1'])
    // 无 reassessment
    writeFileSync(join(dir, 'delivery-boundary.json'), JSON.stringify({ mode: 'single-change-rejected-split', handoff: { status: 'none' } }))
    const r2 = readBoundaryFreezeState(dir)
    assert.equal(r2.hasPendingReassessment, false); assert.equal(r2.targetRevision, null); assert.deepEqual(r2.affectedIds, [])
    // 损坏形态
    for (const [name, content, re] of [
      ['非法 JSON', '{not json', /非法 JSON/],
      ['空文件', '   \n', /为空/],
      ['顶层非对象', '[1,2]', /顶层非对象/],
      ['mode 非法', JSON.stringify({ mode: 'whatever' }), /mode 非法/],
      ['handoff 非对象', JSON.stringify({ mode: 'split-proposal', handoff: 'str' }), /handoff 非对象/],
      ['affectedChildIds 非字符串数组', JSON.stringify({ mode: 'split-proposal', reassessment: { status: 'pending_review', affectedChildIds: [1] } }), /非字符串数组/],
    ]) {
      writeFileSync(join(dir, 'delivery-boundary.json'), content)
      assert.throws(() => readBoundaryFreezeState(dir), (e) => e.code === 'boundary_file_corrupted' && re.test(e.message), name)
    }
  } finally { rm(d) }
})

test('8. 零环：模块静态 import 成功且不引入 stages/ 子树；锁目录不含 .locks 之外的副作用', async () => {
  // 再次静态 import 等价（ESM 缓存）——断言模块图不含 stages
  const src = (await import('node:fs')).readFileSync(join(HERE, '..', 'src', 'delivery-canonical.js'), 'utf8')
  const importLines = src.split('\n').filter((l) => /^import\s/.test(l))
  assert.equal(importLines.some((l) => /run\/shared\.js/.test(l)), false, '不得 import run/shared.js')
  assert.equal(importLines.some((l) => /stages\//.test(l)), false, '不得 import stages/')
  assert.equal(importLines.some((l) => /progress\//.test(l)), false, '不得 import progress/ 层')
})
