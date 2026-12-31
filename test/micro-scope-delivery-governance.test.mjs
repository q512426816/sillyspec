/**
 * Micro 范围判定与交付治理统一（2026-12-24-micro-scope-delivery-governance）
 *
 * 背景：micro 极简变更无 design.md，交付范围权威源是 flow-state.micro_anchor.scope，但 flow done
 * 收口链路全部从 design.md 解析声明面 → micro 下恒空集 → fail-closed：范围外 dirty 全进缺口，
 * 用户被迫 --accept-dirty-gap 签收并把无关 hunk 锚点写进归档（关联仓实证 115 文件 / flow-state 1MB）。
 *
 * 分段（按 task 递增追加，共享临时目录 helper）：
 *   U01~U05  task-01 change-list.js：resolveDeclaredDeliveryFace / scopeEntryMatches / pathMatches 钉测试
 *   U06~U09  task-02 foreign-declared / change-ownership：own 声明集并入 scope、own 优先 / foreign 排除前缀匹配
 *   U10~U15  task-03 flow-parity / flow-micro / risk-recheck / hunk-attribution / flow-review-pack 匹配矩阵
 *   U16~U19b task-04 flow-preflight：ownership 复用 / 四分量签名 / micro-out-of-scope finding
 *   E1~E10b  task-06 真实 CLI e2e（临时 Git 仓 + sillyspec 子进程）+ 四项度量
 */
import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, mkdirSync, rmSync, rmdirSync, utimesSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import {
  parseFileChangeListDetailed, pathMatches, scopeEntryMatches, resolveDeclaredDeliveryFace,
} from '../src/change-list.js'
import { loadOwnDeclaredSet, splitOwnVsForeignDiffFiles } from '../src/foreign-declared.js'
import { resolveChangeOwnership } from '../src/change-ownership.js'
import { execFileSync } from 'node:child_process'

// ─── 辅助 ────────────────────────────────────────────────────────────────

let tmpCount = 0
function freshDir(tag) {
  const dir = join(tmpdir(), `sillyspec-msdg-${process.pid}-${++tmpCount}-${tag}`)
  mkdirSync(dir, { recursive: true })
  return dir
}

function writeDesign(dir, rows, { title = '文件变更清单' } = {}) {
  const lines = ['# D', '', `## ${title}`, '', '| 操作 | 文件路径 | 说明 |', '|---|---|---|']
  for (const r of rows) lines.push(`| ${r.op} | ${r.path} | ${r.note || ''} |`)
  writeFileSync(join(dir, 'design.md'), lines.join('\n') + '\n', 'utf8')
}

/** 最小 spec 根：<root>/.sillyspec/changes/<change>/…（runtimeRoot=<root>/.sillyspec/.runtime）。 */
function makeSpecRoot(tag) {
  const root = freshDir(tag)
  const specBase = join(root, '.sillyspec')
  const runtimeRoot = join(specBase, '.runtime')
  mkdirSync(join(specBase, 'changes'), { recursive: true })
  mkdirSync(runtimeRoot, { recursive: true })
  return { root, specBase, runtimeRoot }
}

function writeFlowState(dir, yamlText) {
  writeFileSync(join(dir, 'flow-state.yaml'), yamlText, 'utf8')
}

const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim()

/** 原消费点自解析口径（flow.js 七处 / flow-preflight 的 map+filter 原文）——U01 等价基准。 */
function legacyFace(designPath) {
  return parseFileChangeListDetailed(designPath).map((e) => String(e.path).replace(/^NEW:/, '')).filter((p) => p && !p.startsWith('.sillyspec/'))
}

// ─── U01~U03 resolveDeclaredDeliveryFace ─────────────────────────────────

describe('U01 resolveDeclaredDeliveryFace — 非 micro 输出 ≡ 原解析', () => {
  const dirs = []
  afterEach(() => { for (const d of dirs) { try { rmSync(d, { recursive: true, force: true }) } catch {} } dirs.length = 0 })

  it('st=null / 无 mode：paths 与 parseFileChangeListDetailed 原结果（同口径归一）逐字相等，sources=[design]', () => {
    const dir = freshDir('u01'); dirs.push(dir)
    writeDesign(dir, [
      { op: '新增', path: 'NEW:src/a.js' }, { op: '修改', path: 'src/b.js' },
      { op: '修改', path: '.sillyspec/docs/sillyspec/modules/x.md' }, { op: '修改', path: 'src/cmd/' },
    ])
    const expected = legacyFace(join(dir, 'design.md'))
    assert.deepEqual(expected, ['src/a.js', 'src/b.js', 'src/cmd'])
    const r1 = resolveDeclaredDeliveryFace({ changeDir: dir, st: null })
    assert.deepEqual(r1.paths, expected)
    assert.deepEqual(r1.sources, ['design'])
    const r2 = resolveDeclaredDeliveryFace({ changeDir: dir, st: { mode: 'thin', doc_protocol: 'v3' } })
    assert.deepEqual(r2.paths, expected)
    assert.deepEqual(r2.sources, ['design'])
  })

  it('detailed:true 透传 keepSillyspecDocs / repoKeys，entries 为 design 条目原样', () => {
    const dir = freshDir('u01b'); dirs.push(dir)
    writeDesign(dir, [{ op: '修改', path: 'NEW:src/a.js' }, { op: '修改', path: '.sillyspec/docs/x.md' }])
    const r = resolveDeclaredDeliveryFace({ changeDir: dir, st: null, detailed: true, keepSillyspecDocs: true })
    assert.deepEqual(r.entries.map((e) => e.path), ['NEW:src/a.js', '.sillyspec/docs/x.md'])
    assert.equal(r.entries[0].operation, '修改')
    // paths 口径随 keepSillyspecDocs 透传：true 时保留 .sillyspec/docs/（与 parseFileChangeListDetailed 同语义）；默认全滤
    assert.deepEqual(r.paths, ['src/a.js', '.sillyspec/docs/x.md'])
    assert.deepEqual(resolveDeclaredDeliveryFace({ changeDir: dir, st: null }).paths, ['src/a.js'])
    const r2 = resolveDeclaredDeliveryFace({ changeDir: dir, st: null })
    assert.equal(r2.entries, undefined, '非 detailed 不产 entries')
  })

  it('无 design.md → 空数组、sources 空（micro 无三件文档形态）', () => {
    const dir = freshDir('u01c'); dirs.push(dir)
    const r = resolveDeclaredDeliveryFace({ changeDir: dir, st: null })
    assert.deepEqual(r.paths, [])
    assert.deepEqual(r.sources, [])
  })
})

describe('U02 resolveDeclaredDeliveryFace — micro 并入 scope', () => {
  const dirs = []
  afterEach(() => { for (const d of dirs) { try { rmSync(d, { recursive: true, force: true }) } catch {} } dirs.length = 0 })

  it("scope=['src/a.js','lib/']：输出 = design 条目 ∪ scope 条目（尾斜杠保留），sources 含 micro_anchor", () => {
    const dir = freshDir('u02'); dirs.push(dir)
    writeDesign(dir, [{ op: '修改', path: 'src/b.js' }])
    const r = resolveDeclaredDeliveryFace({ changeDir: dir, st: { mode: 'micro', micro_anchor: { scope: ['src/a.js', 'lib/'] } } })
    assert.deepEqual(r.paths, ['src/b.js', 'src/a.js', 'lib/'])
    assert.deepEqual(r.sources, ['design', 'micro_anchor'])
  })

  it('无 design.md 的 micro：仅 scope 条目；反斜杠 / NEW: / 空 / .sillyspec/ 条目归一或剔除', () => {
    const dir = freshDir('u02b'); dirs.push(dir)
    const r = resolveDeclaredDeliveryFace({ changeDir: dir, st: { mode: 'micro', micro_anchor: { scope: ['src\\a.js', 'NEW:test/x.test.mjs', '', '  ', '.sillyspec/docs/y.md', 'lib/'] } } })
    assert.deepEqual(r.paths, ['src/a.js', 'test/x.test.mjs', 'lib/'])
    assert.deepEqual(r.sources, ['micro_anchor'])
  })

  it('detailed 下 scope 条目为 { path, operation:null, incidental:false, repo:null }，与 design 同路径（剥尾斜杠键）去重', () => {
    const dir = freshDir('u02c'); dirs.push(dir)
    writeDesign(dir, [{ op: '修改', path: 'src/cmd' }])
    const r = resolveDeclaredDeliveryFace({ changeDir: dir, st: { mode: 'micro', micro_anchor: { scope: ['src/cmd/', 'src/other.js'] } }, detailed: true })
    assert.deepEqual(r.paths, ['src/cmd', 'src/other.js'])
    assert.equal(r.entries.length, 2)
    assert.deepEqual(r.entries[1], { path: 'src/other.js', operation: null, incidental: false, repo: null })
  })

  it('micro 无 scope（缺席 / 空数组 / 非数组）：输出 == design 条目，sources 不含 micro_anchor', () => {
    const dir = freshDir('u02d'); dirs.push(dir)
    writeDesign(dir, [{ op: '修改', path: 'src/b.js' }])
    for (const scope of [undefined, [], 'src/a.js', null]) {
      const r = resolveDeclaredDeliveryFace({ changeDir: dir, st: { mode: 'micro', micro_anchor: { scope } } })
      assert.deepEqual(r.paths, ['src/b.js'], `scope=${JSON.stringify(scope)}`)
      assert.deepEqual(r.sources, ['design'])
    }
  })
})

// ─── U04 scopeEntryMatches ───────────────────────────────────────────────

describe('U04 scopeEntryMatches — pathMatches 去 glob 三态', () => {
  it('精确相等', () => {
    assert.equal(scopeEntryMatches('src/a.js', 'src/a.js'), true)
    assert.equal(scopeEntryMatches('src/a.js', 'src/b.js'), false)
  })
  it('尾斜杠目录前缀（micro scope 原文形态）', () => {
    assert.equal(scopeEntryMatches('src/cmd/x.js', 'src/cmd/'), true)
    assert.equal(scopeEntryMatches('src/cmd/x.js', 'src/'), true)
    assert.equal(scopeEntryMatches('src/cmd/x.js', 'lib/'), false)
    assert.equal(scopeEntryMatches('src/cmd', 'src/cmd/'), false, '目录本身不是叶子文件')
  })
  it('无尾斜杠目录前缀（升档回填经 normalizePath 剥尾斜杠形态）', () => {
    assert.equal(scopeEntryMatches('src/cmd/x.js', 'src/cmd'), true)
    assert.equal(scopeEntryMatches('src/cmd/x.js', 'src'), true)
    assert.equal(scopeEntryMatches('src/cmd/x.js', 'sr'), false, '段边界不前缀')
    assert.equal(scopeEntryMatches('src/a.js', 'src/a'), false)
  })
  it('glob 字符不参与', () => {
    assert.equal(scopeEntryMatches('src/a.js', 'src/*.js'), false)
    assert.equal(scopeEntryMatches('src/a.js', '**/a.js'), false)
  })
  it('独立归一：反斜杠 / NEW: / 空白；不复用 normalizePath（尾斜杠不被吞）', () => {
    assert.equal(scopeEntryMatches('src\\cmd\\x.js', 'src\\cmd\\'), true)
    assert.equal(scopeEntryMatches('src/a.js', 'NEW:src/a.js'), true)
    assert.equal(scopeEntryMatches(' src/a.js ', ' src/a.js '), true)
    assert.equal(scopeEntryMatches('src/a.js', 'src//'), true, '多尾斜杠归一为单')
    assert.equal(scopeEntryMatches('src/a.js', '/'), false, '根目录条目不匹配（保守）')
    assert.equal(scopeEntryMatches('', 'src/'), false)
    assert.equal(scopeEntryMatches('src/a.js', ''), false)
    assert.equal(scopeEntryMatches('src/a.js', null), false)
  })
})

// ─── U05 pathMatches 既有行为钉测试（源码零改动） ────────────────────────

describe('U05 pathMatches 目录条目既有行为钉测试（D-004@v2：pathMatches 不改）', () => {
  it('尾斜杠 / 无尾斜杠目录条目对目录内叶子文件均匹配（normalizePath 剥尾斜杠 + 双向前缀）', () => {
    assert.equal(pathMatches('src/cmd/x.js', 'src/cmd/'), true)
    assert.equal(pathMatches('src/cmd/x.js', 'src/cmd'), true)
    assert.equal(pathMatches('src/cmd/x.js', 'src/'), true)
    assert.equal(pathMatches('src/cmd/x.js', 'lib/'), false)
  })
  it('glob 双向仍生效（isDeclared 消费面依赖；dirty 门不认 glob 的分叉由 scopeEntryMatches 承接）', () => {
    assert.equal(pathMatches('src/a.js', 'src/*.js'), true)
    assert.equal(pathMatches('src/a.js', '**/a.js'), true)
    assert.equal(scopeEntryMatches('src/a.js', 'src/*.js'), false)
  })
})

// ─── U06 loadOwnDeclaredSet 并入 micro scope ─────────────────────────────

const MICRO_STATE = (scope) => [
  'tier: thin', 'legacy_fallback: false', 'mode: micro', 'baseline_commit: abcdef0',
  'micro_anchor:', '  title: t', '  input: i', '  scope:', ...scope.map((s) => `    - ${s}`),
  '', 'substeps: {}', '',
].join('\n')

describe('U06 loadOwnDeclaredSet — micro 变更并入 micro_anchor.scope', () => {
  const roots = []
  afterEach(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch {} } roots.length = 0 })

  it('micro + scope=[src/a.js, lib/]：own 集含两条（尾斜杠保留），无 design / task 卡', () => {
    const { specBase, runtimeRoot } = makeSpecRoot('u06'); roots.push(specBase)
    const dir = join(specBase, 'changes', 'mine'); mkdirSync(dir)
    writeFlowState(dir, MICRO_STATE(['src/a.js', 'lib/']))
    const set = loadOwnDeclaredSet(specBase, runtimeRoot, 'mine')
    assert.deepEqual([...set].sort(), ['lib/', 'src/a.js'])
  })

  it('micro 无 scope / scope 非数组 / 升档后（mode 已删）：不并入', () => {
    const { specBase, runtimeRoot } = makeSpecRoot('u06b'); roots.push(specBase)
    for (const [i, body] of [
      MICRO_STATE([]),
      'tier: thin\nmode: micro\nmicro_anchor:\n  scope: src/a.js\n',
      'tier: thin\nescalated_from_micro: 2026-12-24T00:00:00Z\nmicro_anchor:\n  scope:\n    - src/a.js\n',
    ].entries()) {
      const dir = join(specBase, 'changes', `m${i}`); mkdirSync(dir)
      writeFlowState(dir, body)
      assert.equal(loadOwnDeclaredSet(specBase, runtimeRoot, `m${i}`).size, 0, `variant ${i}`)
    }
  })

  it('非 micro：design 清单 ∪ task 卡口径不变；scope 字段即便在场也不并入', () => {
    const { specBase, runtimeRoot } = makeSpecRoot('u06c'); roots.push(specBase)
    const dir = join(specBase, 'changes', 'thin1'); mkdirSync(join(dir, 'tasks'), { recursive: true })
    writeDesign(dir, [{ op: '修改', path: 'src/b.js' }])
    writeFileSync(join(dir, 'tasks', 'task-01.md'), '---\nallowed_paths:\n  - test/x.test.mjs\n---\n', 'utf8')
    writeFlowState(dir, 'tier: thin\ndoc_protocol: v3\nmicro_anchor:\n  scope:\n    - lib/\n')
    assert.deepEqual([...loadOwnDeclaredSet(specBase, runtimeRoot, 'thin1')].sort(), ['src/b.js', 'test/x.test.mjs'])
  })

  it('quick 会话：guard.allowedFiles 口径不变', () => {
    const { specBase, runtimeRoot } = makeSpecRoot('u06d'); roots.push(specBase)
    const q = 'quick-0a1b2c3d'
    const g = join(runtimeRoot, 'quick-sessions', q); mkdirSync(g, { recursive: true })
    writeFileSync(join(g, 'guard.json'), JSON.stringify({ allowedFiles: ['q/a.js'] }), 'utf8')
    assert.deepEqual([...loadOwnDeclaredSet(specBase, runtimeRoot, q)], ['q/a.js'])
  })
})

// ─── U07 / U08 splitOwnVsForeignDiffFiles 前缀匹配 ───────────────────────

describe('U07 splitOwnVsForeignDiffFiles — own 优先前缀匹配（B-1 核心）', () => {
  const roots = []
  afterEach(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch {} } roots.length = 0 })

  it("own 声明 'src/'（目录）且他变更精确声明 'src/x.js' → 判 own（不被抢成 foreign）；他变更目录 'docs/' 声明 → docs/y.md foreign", () => {
    const { root, specBase, runtimeRoot } = makeSpecRoot('u07'); roots.push(root)
    const mine = join(specBase, 'changes', 'mine'); mkdirSync(mine)
    writeFlowState(mine, MICRO_STATE(['src/']))
    const other = join(specBase, 'changes', 'other'); mkdirSync(other)
    writeDesign(other, [{ op: '修改', path: 'src/x.js' }, { op: '修改', path: 'docs/' }])
    const r = splitOwnVsForeignDiffFiles(root, 'mine', ['src/x.js', 'docs/y.md'], { specBase, runtimeRoot })
    assert.deepEqual(r.own, ['src/x.js'])
    assert.deepEqual(r.foreign.map((f) => f.file), ['docs/y.md'])
    assert.deepEqual(r.foreign[0].owners, ['other'])
  })

  it("own 声明 'src/cmd'（无尾斜杠，升档回填形态）→ 'src/cmd/x.js' 仍判 own", () => {
    const { root, specBase, runtimeRoot } = makeSpecRoot('u07b'); roots.push(root)
    const mine = join(specBase, 'changes', 'mine'); mkdirSync(mine)
    writeDesign(mine, [{ op: '修改', path: 'src/cmd' }])
    writeFlowState(mine, 'tier: thin\ndoc_protocol: v3\n')
    const r = splitOwnVsForeignDiffFiles(root, 'mine', ['src/cmd/x.js', 'src/cmd.js'], { specBase, runtimeRoot })
    assert.deepEqual(r.own, ['src/cmd/x.js', 'src/cmd.js'], 'src/cmd.js 无他者声明 → 亦 own（无 foreign 面）')
  })
})

describe('U08 splitOwnVsForeignDiffFiles — foreign 排除前缀匹配 / 精确 / 陈旧与归档不生效', () => {
  const roots = []
  afterEach(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch {} } roots.length = 0 })

  it("他变更声明 'lib/'（目录）→ 'lib/z.js' 判 foreign；声明 'x.js'（精确）→ 'x.js' 判 foreign", () => {
    const { root, specBase, runtimeRoot } = makeSpecRoot('u08'); roots.push(root)
    const mine = join(specBase, 'changes', 'mine'); mkdirSync(mine)
    writeFlowState(mine, MICRO_STATE(['src/']))
    const other = join(specBase, 'changes', 'other'); mkdirSync(other)
    writeDesign(other, [{ op: '修改', path: 'lib/' }, { op: '修改', path: 'x.js' }])
    const r = splitOwnVsForeignDiffFiles(root, 'mine', ['lib/z.js', 'x.js', 'src/ok.js'], { specBase, runtimeRoot })
    assert.deepEqual(r.own, ['src/ok.js'])
    assert.deepEqual(r.foreign.map((f) => ({ ...f, owners: [...f.owners].sort() })), [
      { file: 'lib/z.js', owners: ['other'] }, { file: 'x.js', owners: ['other'] },
    ])
  })

  it('陈旧（>7 天）他变更与 archive/ 下已归档变更不抢文件', () => {
    const { root, specBase, runtimeRoot } = makeSpecRoot('u08b'); roots.push(root)
    const mine = join(specBase, 'changes', 'mine'); mkdirSync(mine)
    writeFlowState(mine, MICRO_STATE([]))
    const stale = join(specBase, 'changes', 'stale'); mkdirSync(stale)
    const staleDesign = join(stale, 'design.md')
    writeDesign(stale, [{ op: '修改', path: 'lib/' }])
    const old = new Date(Date.now() - 8 * 24 * 3600 * 1000)
    utimesSync(staleDesign, old, old)
    const arch = join(specBase, 'changes', 'archive', 'done1'); mkdirSync(arch, { recursive: true })
    writeDesign(arch, [{ op: '修改', path: 'x.js' }])
    const r = splitOwnVsForeignDiffFiles(root, 'mine', ['lib/z.js', 'x.js'], { specBase, runtimeRoot })
    assert.deepEqual(r.own, ['lib/z.js', 'x.js'])
    assert.deepEqual(r.foreign, [])
  })
})

// ─── U09 resolveChangeOwnership declared 标志 ────────────────────────────

describe('U09 resolveChangeOwnership — files[].declared 随目录 scope', () => {
  const roots = []
  afterEach(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch {} } roots.length = 0 })

  it("micro scope=['src/']：工作区 src/a.js dirty → 快照 files[].declared=true；非声明面 docs/b.md declared=false", async () => {
    const { root, specBase, runtimeRoot } = makeSpecRoot('u09'); roots.push(root)
    git(root, ['init', '-q'])
    git(root, ['config', 'user.email', 't@t']); git(root, ['config', 'user.name', 't'])
    mkdirSync(join(root, 'src'), { recursive: true })
    writeFileSync(join(root, 'src', 'base.js'), 'base\n', 'utf8')
    git(root, ['add', '--', 'src/base.js']); git(root, ['commit', '-q', '-m', 'base'])
    const head = git(root, ['rev-parse', 'HEAD'])
    const mine = join(specBase, 'changes', 'mine'); mkdirSync(mine)
    writeFlowState(mine, MICRO_STATE(['src/']).replace('abcdef0', head))
    writeFileSync(join(root, 'src', 'a.js'), 'a\n', 'utf8')
    mkdirSync(join(root, 'docs'), { recursive: true })
    writeFileSync(join(root, 'docs', 'b.md'), 'b\n', 'utf8')
    const snap = await resolveChangeOwnership({ cwd: root, specBase, change: 'mine' })
    assert.notEqual(snap.legacyFallback, true)
    const a = snap.files.find((f) => f.path === 'src/a.js')
    const b = snap.files.find((f) => f.path === 'docs/b.md')
    assert.ok(a, 'src/a.js 在快照')
    assert.equal(a.declared, true)
    assert.ok(b, 'docs/b.md 在快照')
    assert.equal(b.declared, false)
    assert.deepEqual(snap.declarations.sources, ['micro_anchor'])
  })
})

// ─── U10 collectFreezeFiles 目录 scope 分流 ──────────────────────────────

import { dirname } from 'path'
import { collectFreezeFiles, detectPatchDrift, deliveryFaceAnchoredAfter } from '../src/flow-parity.js'
import { evaluateMicroEscalation } from '../src/flow-micro.js'
import { recheckRiskTriage } from '../src/risk-recheck.js'
import { collectDeclaredFace, runHunkAttributionGate } from '../src/hunk-attribution.js'
import { buildFreezeAttribution } from '../src/flow-review-pack.js'
import { computeOwnershipDigest } from '../src/change-ownership.js'

/** 临时 git 仓：基线提交 + 可选未提交/未跟踪文件。 */
function gitRepo(tag, { baseFiles = ['src/base.js'], dirty = [], untracked = [] } = {}) {
  const { root, specBase, runtimeRoot } = makeSpecRoot(tag)
  git(root, ['init', '-q'])
  git(root, ['config', 'user.email', 't@t']); git(root, ['config', 'user.name', 't'])
  for (const f of baseFiles) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), 'base\n', 'utf8') }
  git(root, ['add', '--', ...baseFiles]); git(root, ['commit', '-q', '-m', 'base'])
  for (const f of dirty) { writeFileSync(join(root, f), 'dirty\n', 'utf8') }
  for (const f of untracked) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), 'new\n', 'utf8') }
  return { root, specBase, runtimeRoot, baseline: git(root, ['rev-parse', 'HEAD']) }
}

describe('U10 collectFreezeFiles — 目录 scope 面内 / 面外分流（共享主仓）', () => {
  const roots = []
  afterEach(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch {} } roots.length = 0 })

  for (const [label, entry] of [['src/（micro 原文）', 'src/'], ['src（升档回填剥尾斜杠）', 'src']]) {
    it(`声明 [${label}]：'src/a.js' dirty 进 dirtyWarned，'docs/b.md' 进 dirtyOutsideFace`, () => {
      const r = gitRepo(`u10-${entry === 'src/' ? 'a' : 'b'}`, { untracked: ['src/a.js', 'docs/b.md'] }); roots.push(r.root)
      const f = collectFreezeFiles({ cwd: r.root, specBase: r.specBase, change: 'mine', committed: [], exclusive: false, declaredPaths: [entry] })
      assert.deepEqual(f.dirtyWarned, ['src/a.js'])
      assert.deepEqual(f.dirtyOutsideFace, ['docs/b.md'])
      assert.deepEqual(f.files, [], '共享主仓：dirty 不并入 files')
    })
  }

  it('声明面为空（micro 无 scope）→ fail-closed 原行为：全部 dirty 进 dirtyWarned', () => {
    const r = gitRepo('u10c', { untracked: ['src/a.js', 'docs/b.md'] }); roots.push(r.root)
    const f = collectFreezeFiles({ cwd: r.root, specBase: r.specBase, change: 'mine', committed: [], exclusive: false, declaredPaths: [] })
    assert.deepEqual(f.dirtyWarned.sort(), ['docs/b.md', 'src/a.js'])
    assert.deepEqual(f.dirtyOutsideFace, [])
  })

  it('glob 条目不入 dirty 门（D-004@v2 分叉保留）：glob 条目不认面内——与既有 includes 口径一致（声明面非空 → 全部面外 advisory，既有行为，D-015 执行期裁决登记）', () => {
    const r = gitRepo('u10d', { untracked: ['src/a.js', 'src/b.js'] }); roots.push(r.root)
    const f = collectFreezeFiles({ cwd: r.root, specBase: r.specBase, change: 'mine', committed: [], exclusive: false, declaredPaths: ['src/*.js', 'src/b.js'] })
    assert.deepEqual(f.dirtyWarned, ['src/b.js'], '精确条目照认面内')
    assert.deepEqual(f.dirtyOutsideFace, ['src/a.js'], 'glob 条目不参与匹配 → 面外 advisory（与原 includes 行为一致）')
  })
})

// ─── U11 evaluateMicroEscalation 同判 ────────────────────────────────────

describe('U11 evaluateMicroEscalation — out_of_scope 与 dirty 门同判', () => {
  it("scope ['src/'] frozenFiles ['src/a.js','x.js'] → reasons 含 out_of_scope:x.js，不含 src/a.js", () => {
    const r = evaluateMicroEscalation({ patchText: '', frozenFiles: ['src/a.js', 'x.js'], scope: ['src/'] })
    assert.equal(r.escalate, true)
    assert.deepEqual(r.reasons.filter((x) => x.startsWith('out_of_scope:')), ['out_of_scope:x.js'])
  })
  it("无尾斜杠目录 scope ['src'] 同判；glob 条目不认", () => {
    assert.equal(evaluateMicroEscalation({ frozenFiles: ['src/a.js'], scope: ['src'] }).escalate, false)
    assert.equal(evaluateMicroEscalation({ frozenFiles: ['src/a.js'], scope: ['src/*.js'] }).escalate, true)
  })
})

// ─── U12 漂移 / 锚定 ─────────────────────────────────────────────────────

describe('U12 detectPatchDrift / deliveryFaceAnchoredAfter — 目录声明下 ambiguous 提交触及目录内文件', () => {
  const roots = []
  afterEach(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch {} } roots.length = 0 })

  it("declaredPaths ['src/']：归属不明提交触及 src/a.js → 判漂移 / 不锚定；精确 Set.has 口径下本会漏判", () => {
    const r = gitRepo('u12', { baseFiles: ['src/a.js'] }); roots.push(r.root)
    const freezeHead = r.baseline
    writeFileSync(join(r.root, 'src', 'a.js'), 'changed\n', 'utf8')
    git(r.root, ['add', '--', 'src/a.js']); git(r.root, ['commit', '-q', '-m', 'wip'])
    const head = git(r.root, ['rev-parse', 'HEAD'])
    const snapshot = { legacyFallback: false, head, baseline: freezeHead, files: [{ path: 'src/a.js', attribution: 'ambiguous', hunks: [] }], commits: [{ sha: head, subject: 'wip', ownership: 'ambiguous', files: ['src/a.js'] }] }
    const frozenDigest = computeOwnershipDigest(snapshot)
    const d = detectPatchDrift({ cwd: r.root, change: 'mine', freezeHead, changesDirPrefix: '.sillyspec/changes/', ownAuthors: [], declaredPaths: ['src/'], ownership: snapshot, frozenDigest })
    assert.equal(d.drifted, true)
    assert.equal(d.ambiguousTouches.length, 1)
    const a = deliveryFaceAnchoredAfter({ cwd: r.root, change: 'mine', anchorSha: freezeHead, changesDirPrefix: '.sillyspec/changes/', ownAuthors: [], declaredPaths: ['src/'], ownership: snapshot })
    assert.equal(a.ok, false)
    assert.deepEqual(a.files, ['src/a.js'])
    // 对照：声明面不含该文件时不漂移（ambiguous 提交不触及 own/声明面）
    const d2 = detectPatchDrift({ cwd: r.root, change: 'mine', freezeHead, changesDirPrefix: '.sillyspec/changes/', ownAuthors: [], declaredPaths: ['docs/'], ownership: snapshot, frozenDigest })
    assert.equal(d2.drifted, false)
  })
})

// ─── U13 risk-recheck 清单外信号 ─────────────────────────────────────────

const PATCH_META_OK = { savedAt: '2026-12-24T00:00:00Z', head: 'abc', baseline: 'def', patchStatus: 'ok', patchSha256: 'h' }
const unifiedDiff = (file) => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-old\n+new\n`

describe('U13 risk-recheck — 清单外文件信号按 scopeEntryMatches', () => {
  const designText = (entry) => `# D\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | ${entry} | 目录条目 |\n`
  const outsideSignals = (designText_, patch) => recheckRiskTriage({ designText: designText_, patchTexts: patch, changePatchMeta: PATCH_META_OK })
    .checkedSignals.filter((s) => s.startsWith('entries:diff 触达文件清单外文件'))

  it("design 清单含 'src/'：diff 触达 'src/a.js' 不报清单外；触达 'x.js' 仍报", () => {
    assert.deepEqual(outsideSignals(designText('src/'), unifiedDiff('src/a.js')), [])
    assert.deepEqual(outsideSignals(designText('src/'), unifiedDiff('x.js')), ['entries:diff 触达文件清单外文件：x.js'])
  })
  it("design 清单含 'src'（无尾斜杠）同判；精确文件条目 'src/a.js' 对 'src/b.js' 仍报（不扩大）", () => {
    assert.deepEqual(outsideSignals(designText('src'), unifiedDiff('src/a.js')), [])
    assert.deepEqual(outsideSignals(designText('src/a.js'), unifiedDiff('src/b.js')), ['entries:diff 触达文件清单外文件：src/b.js'])
  })
})

// ─── U14 hunk 归属门 ─────────────────────────────────────────────────────

describe('U14 hunk-attribution — 声明面并入 micro scope + 目录声明保留 declared 标签', () => {
  const roots = []
  afterEach(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch {} } roots.length = 0 })

  it("collectDeclaredFace：micro scope ['src/'] → 含 'src/'；非 micro 不变", async () => {
    const { root, specBase } = makeSpecRoot('u14'); roots.push(root)
    const mine = join(specBase, 'changes', 'mine'); mkdirSync(mine)
    writeFlowState(mine, MICRO_STATE(['src/', 'test/x.test.mjs']))
    const { declared } = await collectDeclaredFace(mine, 'mine')
    assert.deepEqual([...declared].sort(), ['src/', 'test/x.test.mjs'])
    const thin = join(specBase, 'changes', 'thin'); mkdirSync(thin)
    writeDesign(thin, [{ op: '修改', path: 'src/b.js' }])
    writeFlowState(thin, 'tier: thin\ndoc_protocol: v3\nmicro_anchor:\n  scope:\n    - lib/\n')
    assert.deepEqual([...(await collectDeclaredFace(thin, 'thin')).declared], ['src/b.js'])
  })

  it("目录 scope 下提交面 src/a.js 保留 declared 标签：不进 unattributed；面外 docs/b.md 仍指认", async () => {
    const { root, specBase } = makeSpecRoot('u14b'); roots.push(root)
    const mine = join(specBase, 'changes', 'mine'); mkdirSync(mine)
    writeFlowState(mine, MICRO_STATE(['src/']))
    const gitFn = () => ''
    const r = await runHunkAttributionGate({ cwd: root, specBase, changeName: 'mine', baselineCommit: 'abc', committedFiles: ['src/a.js', 'docs/b.md'], gitFn, gate: 'warn', ownership: null })
    assert.deepEqual(r.unattributed.map((u) => u.file), ['docs/b.md'])
  })
})

// ─── U15 review-pack 分类 ────────────────────────────────────────────────

describe('U15 buildFreezeAttribution — 目录声明不误归 declaredOut', () => {
  it("declaredFiles ['src/']：frozen src/a.js 归 declaredIn，docs/b.md 归 declaredOut", () => {
    const r = buildFreezeAttribution({ declaredFiles: ['src/'], freezeFiles: ['src/a.js', 'docs/b.md'], foreign: [] })
    assert.deepEqual(r.declaredIn, ['src/a.js'])
    assert.deepEqual(r.declaredOut, ['docs/b.md'])
  })
  it("无尾斜杠 'src' 同判；精确条目不扩大；他侧归因仍优先剔除", () => {
    assert.deepEqual(buildFreezeAttribution({ declaredFiles: ['src'], freezeFiles: ['src/a.js'] }).declaredIn, ['src/a.js'])
    assert.deepEqual(buildFreezeAttribution({ declaredFiles: ['src/a.js'], freezeFiles: ['src/b.js'] }).declaredOut, ['src/b.js'])
    const r = buildFreezeAttribution({ declaredFiles: ['src/'], freezeFiles: ['src/a.js'], foreign: [{ file: 'src/a.js', owners: ['other'] }] })
    assert.deepEqual(r.declaredIn, [])
    assert.deepEqual(r.foreign.length, 1)
  })
})

// ─── U16~U19b flow-preflight ─────────────────────────────────────────────

import { collectCloseoutPreflight, ownershipSnapshotSig, acceptanceRequired } from '../src/flow-preflight.js'

/** 预检夹具仓：基线提交 + micro flow-state（baseline_commit=HEAD）+ 可选窗口提交。 */
// 变更名取合法日期前缀形态：窗口提交 message 带 (变更名) 才能被提交归属认作 own（非具名裸提交会被
// filterCommittedFace 按 no-own-evidence 剔出冻结面——真实 micro 变更名即此形态）。
const PF_CHANGE = '2026-12-24-mine'
function preflightRepo(tag, { scope = ['src/a.js'], windowCommits = [] } = {}) {
  const r = gitRepo(tag, { baseFiles: ['src/base.js'] })
  const mine = join(r.specBase, 'changes', PF_CHANGE); mkdirSync(mine, { recursive: true })
  writeFlowState(mine, MICRO_STATE(scope).replace('abcdef0', r.baseline))
  for (const [i, files] of windowCommits.entries()) {
    for (const f of files) { mkdirSync(dirname(join(r.root, f)), { recursive: true }); writeFileSync(join(r.root, f), `w${i}\n`, 'utf8') }
    git(r.root, ['add', '--', ...files]); git(r.root, ['commit', '-q', '-m', `w${i} (${PF_CHANGE})`])
  }
  return { ...r, mine, change: PF_CHANGE, st: { mode: 'micro', baseline_commit: r.baseline, substeps: {}, micro_anchor: { scope } } }
}

describe('U16 collectCloseoutPreflight — ownership 入参复用', () => {
  const roots = []
  afterEach(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch {} } roots.length = 0 })

  it('传入快照（foreign 归类）→ 不自解析：dirty 按快照分 foreign，无 dirty-gap finding；不传 → 自解析 → ambiguous 进缺口', async () => {
    const r = preflightRepo('u16'); roots.push(r.root)
    mkdirSync(join(r.root, 'src'), { recursive: true }); writeFileSync(join(r.root, 'src', 'a.js'), 'a\n', 'utf8')
    const passed = { legacyFallback: false, head: r.baseline, baseline: r.baseline, files: [{ path: 'src/a.js', attribution: 'foreign', hunks: [] }], commits: [] }
    const withSnap = await collectCloseoutPreflight({ cwd: r.root, specBase: r.specBase, change: r.change, st: r.st, ownership: passed })
    assert.equal(withSnap.findings.some((f) => f.id === 'dirty-gap'), false, '复用传入快照：src/a.js 为 foreign → 不进缺口')
    const selfResolved = await collectCloseoutPreflight({ cwd: r.root, specBase: r.specBase, change: r.change, st: r.st })
    assert.equal(selfResolved.findings.some((f) => f.id === 'dirty-gap'), true, '未传 → 自解析：untracked src/a.js ambiguous → 面内缺口')
    const explicitNull = await collectCloseoutPreflight({ cwd: r.root, specBase: r.specBase, change: r.change, st: r.st, ownership: null })
    assert.equal(explicitNull.findings.some((f) => f.id === 'dirty-gap'), true, '显式 null → 无快照回退旧口径（面内缺口照拦）')
  })

  it('返回 snapshotSig 四分量在场；patch 已 done 守卫跳过预检块 → snapshotSig null（幂等跳过路径不重算签名）', async () => {
    const r = preflightRepo('u16b'); roots.push(r.root)
    const res = await collectCloseoutPreflight({ cwd: r.root, specBase: r.specBase, change: r.change, st: r.st })
    assert.ok(res.snapshotSig && /^[0-9a-f]{40}$/.test(res.snapshotSig.head), 'head 为实时 rev-parse')
    assert.equal(res.snapshotSig.head, r.baseline, 'head 实时读取（= 当前 HEAD，不取快照旧值）')
    assert.equal(typeof res.snapshotSig.statusSha, 'string')
    assert.equal(typeof res.snapshotSig.contentSha, 'string')
    assert.equal(typeof res.snapshotSig.claimsSig, 'string')
    // patch 已 done → 预检块 `!patchDone` 守卫跳过 → 不产签名（D-005@v2：patch 已 done 且未重冻结的幂等跳过路径不重解析）
    const resDone = await collectCloseoutPreflight({ cwd: r.root, specBase: r.specBase, change: r.change, st: { ...r.st, substeps: { patch: 'done' } } })
    assert.equal(resDone.snapshotSig, null, 'patch 已 done → snapshotSig null')
    assert.deepEqual(resDone.findings, [], 'patch 已 done → 预检不再产出阻断（幂等跳过）')
  })
})

describe('U17 ownershipSnapshotSig — 四分量各自敏感', () => {
  const roots = []
  afterEach(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch {} } roots.length = 0 })
  const snap = { legacyFallback: false, files: [], commits: [] }

  it('ownership null / legacyFallback → null', () => {
    assert.equal(ownershipSnapshotSig({ cwd: process.cwd(), specBase: '.sillyspec', ownership: null }), null)
    assert.equal(ownershipSnapshotSig({ cwd: process.cwd(), specBase: '.sillyspec', ownership: { legacyFallback: true } }), null)
  })

  it('实时 HEAD 变化 → head 分量变（不复用快照旧 head）', () => {
    const r = gitRepo('u17'); roots.push(r.root)
    const s0 = ownershipSnapshotSig({ cwd: r.root, specBase: r.specBase, ownership: { ...snap, head: 'deadbeef' } })
    assert.equal(s0.head, r.baseline, 'head 实时读取，不取快照记录值')
    writeFileSync(join(r.root, 'src', 'base.js'), 'base2\n', 'utf8')
    git(r.root, ['commit', '-q', '-am', 'next'])
    const s1 = ownershipSnapshotSig({ cwd: r.root, specBase: r.specBase, ownership: snap })
    assert.notEqual(s1.head, s0.head)
    assert.equal(s1.statusSha, s0.statusSha, 'clean 树：status 分量不变')
  })

  it('status 条目变化 → statusSha 变；同一 M 文件内容再变 → statusSha 不变但 contentSha 变；staged 变化 → contentSha 变', () => {
    const r = gitRepo('u17b'); roots.push(r.root)
    const s0 = ownershipSnapshotSig({ cwd: r.root, specBase: r.specBase, ownership: snap })
    writeFileSync(join(r.root, 'src', 'base.js'), 'v1\n', 'utf8')
    const s1 = ownershipSnapshotSig({ cwd: r.root, specBase: r.specBase, ownership: snap })
    assert.notEqual(s1.statusSha, s0.statusSha, ' M 条目新增')
    assert.notEqual(s1.contentSha, s0.contentSha)
    writeFileSync(join(r.root, 'src', 'base.js'), 'v2-longer\n', 'utf8')
    const s2 = ownershipSnapshotSig({ cwd: r.root, specBase: r.specBase, ownership: snap })
    assert.equal(s2.statusSha, s1.statusSha, '同一 M 条目：status 感知不到内容再变')
    assert.notEqual(s2.contentSha, s1.contentSha, 'content 分量捕获同一 M 文件内容再变')
    git(r.root, ['add', '--', 'src/base.js'])
    const s3 = ownershipSnapshotSig({ cwd: r.root, specBase: r.specBase, ownership: snap })
    assert.notEqual(s3.contentSha, s2.contentSha, 'index blob 变化被捕获')
  })

  it('claims 证据文件新增 → claimsSig 变；.sillyspec/ 下 dirty 不进 contentSha（变更目录写入不致恒漂移）', () => {
    const r = gitRepo('u17c'); roots.push(r.root)
    const s0 = ownershipSnapshotSig({ cwd: r.root, specBase: r.specBase, ownership: snap })
    mkdirSync(join(r.specBase, '.runtime', 'state'), { recursive: true })
    writeFileSync(join(r.specBase, '.runtime', 'state', 'write-claims-s1.jsonl'), '{"a":1}\n', 'utf8')
    const s1 = ownershipSnapshotSig({ cwd: r.root, specBase: r.specBase, ownership: snap })
    assert.notEqual(s1.claimsSig, s0.claimsSig)
    assert.equal(s1.contentSha, s0.contentSha, '.sillyspec/** 不进 content 分量')
    writeFileSync(join(r.specBase, 'runtime-note.txt'), 'x\n', 'utf8')
    const s2 = ownershipSnapshotSig({ cwd: r.root, specBase: r.specBase, ownership: snap })
    assert.equal(s2.contentSha, s1.contentSha, '.sillyspec/ 脏文件被剔除（statusSha 会变，由 status 分量承接）')
    assert.notEqual(s2.statusSha, s1.statusSha)
  })
})

describe('U18 micro-out-of-scope finding 三态', () => {
  const roots = []
  afterEach(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch {} } roots.length = 0 })

  it("micro + scope ['src/a.js']：窗口提交 docs/x.md（面外）→ finding { files:['docs/x.md'], count:1 }；src/a.js 在面内不入列", async () => {
    const r = preflightRepo('u18', { windowCommits: [['docs/x.md', 'src/a.js']] }); roots.push(r.root)
    const res = await collectCloseoutPreflight({ cwd: r.root, specBase: r.specBase, change: r.change, st: r.st })
    const f = res.findings.find((x) => x.id === 'micro-out-of-scope')
    assert.ok(f, '越界 finding 在场')
    assert.deepEqual(f.files, ['docs/x.md'])
    assert.equal(f.count, 1)
  })

  it('目录 scope src/：窗口提交 src/cmd/y.js 面内、lib/z.js 面外', async () => {
    const r = preflightRepo('u18b', { scope: ['src/'], windowCommits: [['src/cmd/y.js', 'lib/z.js']] }); roots.push(r.root)
    const f = (await collectCloseoutPreflight({ cwd: r.root, specBase: r.specBase, change: r.change, st: r.st })).findings.find((x) => x.id === 'micro-out-of-scope')
    assert.deepEqual(f.files, ['lib/z.js'])
  })

  it('无越界 → 无该 finding；scope 空 → 无该 finding（保守：越界交给 risk-recheck 子步）；非 micro → 无该 finding', async () => {
    const ok = preflightRepo('u18c', { windowCommits: [['src/a.js']] }); roots.push(ok.root)
    assert.equal((await collectCloseoutPreflight({ cwd: ok.root, specBase: ok.specBase, change: ok.change, st: ok.st })).findings.some((x) => x.id === 'micro-out-of-scope'), false)
    const noScope = preflightRepo('u18d', { scope: [], windowCommits: [['docs/x.md']] }); roots.push(noScope.root)
    assert.equal((await collectCloseoutPreflight({ cwd: noScope.root, specBase: noScope.specBase, change: noScope.change, st: noScope.st })).findings.some((x) => x.id === 'micro-out-of-scope'), false)
    const thin = preflightRepo('u18e', { windowCommits: [['docs/x.md']] }); roots.push(thin.root)
    const thinSt = { ...thin.st, mode: 'thin', doc_protocol: 'v3', micro_anchor: undefined }
    assert.equal((await collectCloseoutPreflight({ cwd: thin.root, specBase: thin.specBase, change: thin.change, st: thinSt })).findings.some((x) => x.id === 'micro-out-of-scope'), false)
  })
})

describe('U19 / U19b 既有预检行为与 anchor null', () => {
  const roots = []
  afterEach(() => { for (const r of roots) { try { rmSync(r, { recursive: true, force: true }) } catch {} } roots.length = 0 })

  it('U19 micro 下声明面 = scope：范围外 dirty 不进 dirty-gap（advisory），范围内 dirty 照拦（与权威门同判）', async () => {
    const r = preflightRepo('u19'); roots.push(r.root)
    mkdirSync(join(r.root, 'docs'), { recursive: true }); writeFileSync(join(r.root, 'docs', 'noise.md'), 'n\n', 'utf8')
    const res = await collectCloseoutPreflight({ cwd: r.root, specBase: r.specBase, change: r.change, st: r.st })
    assert.deepEqual(res.dirtyOutsideFace, ['docs/noise.md'])
    assert.equal(res.findings.some((x) => x.id === 'dirty-gap'), false)
    mkdirSync(join(r.root, 'src'), { recursive: true }); writeFileSync(join(r.root, 'src', 'a.js'), 'a\n', 'utf8')
    const res2 = await collectCloseoutPreflight({ cwd: r.root, specBase: r.specBase, change: r.change, st: r.st })
    const gap = res2.findings.find((x) => x.id === 'dirty-gap')
    assert.ok(gap)
    assert.deepEqual(gap.files, ['src/a.js'], '缺口只列面内文件，不列范围外')
  })

  it('U19b anchor null：acceptanceRequired 恒 false（micro 分支内预检不套验收门）；既有验收谓词对 anchor 在场仍生效', () => {
    assert.equal(acceptanceRequired({ st: { acceptance: { mode: 'self' } }, anchor: null, turbo: false, designExists: true }), false)
    assert.equal(acceptanceRequired({ st: {}, anchor: null, turbo: false, designExists: true }), false)
    const anchor = { designQuestions: { sections: [{ key: 'entries' }] } }
    assert.equal(acceptanceRequired({ st: {}, anchor, turbo: false, designExists: true }), true)
  })
})

// ─── E1~E10b 真实 CLI e2e（临时 Git 仓 + sillyspec 子进程）+ 四项度量 ─────────────────
//
// 验证执行次数以独立 hits 计数器为准：check.cjs 每次运行 append 一行到 .sillyspec/hits.txt（gitignore 覆盖，
// 不进 dirty 面）；MSDG_INJECT 环境变量让脚本在**执行期**注入确定性变化（E8 A/B/C）。
// 四项度量：墙钟 ms / GIT_TRACE2_EVENT 文件 "event":"start" 行数（Git 调用次数）/ hits 行数 / 归档目录字节。

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'fs'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const FIX = join(ROOT, 'test', 'fixtures', 'micro-scope-governance')
const INPUT_OK = '修复提示文案并同步测试断言\n\n成功标准：\n- 文案替换生效\n- 验证脚本通过'
const CHECK_JS = [
  "const fs=require('node:fs');const cp=require('node:child_process');",
  "fs.appendFileSync('.sillyspec/hits.txt','hit\\n');",
  "const inj=process.env.MSDG_INJECT||'';const ch=process.env.MSDG_CHANGE||'';",
  "if(inj==='A'){fs.writeFileSync('src/d.js','v2\\n');}",
  "if(inj==='B'){fs.writeFileSync('src/staged.js','staged\\n');cp.execFileSync('git',['add','--','src/staged.js']);}",
  "if(inj==='C'){fs.writeFileSync('src/c.js','c2\\n');cp.execFileSync('git',['add','--','src/c.js']);cp.execFileSync('git',['commit','-q','-m','inject-c ('+ch+')']);}",
  "process.exit(0);",
].join('\n') + '\n'

const E2E_YAML = ['project:', '  type: generic', 'test_strategy: skip', 'flow:', '  mode: thin', 'checks:', '  build:', '    command: "node check.cjs build"', '    required: true', ''].join('\n')
const NO_REPARSE_RE = /归属快照漂移重解析|归属快照重解析（无预检签名/
// 2026-12-30-micro-escalation-precheck-recovery：升档汇总的恢复路径合法列出后续 --acceptance <self|agent|skip> 选项，
// 此断言改为只校验收口预检/验收门未被触发（不把恢复路径中的选项字样当作本次要求验收）。
const ACCEPTANCE_RE = /验收清单未记录|验收门（self 闸门|验收门（独立子步）/

function cleanupDir(d) { try { rmSync(d, { recursive: true, force: true }) } catch { /* best-effort（Windows 句柄延迟 EPERM 不伪装失败） */ } }

/** e2e 夹具仓：基线提交 src/a.js src/b.js src/c.js + check.cjs + local.yaml（named check build）。 */
function e2eRepo(tag) {
  const cwd = join(tmpdir(), `sillyspec-msdg-e2e-${process.pid}-${++tmpCount}-${tag}`)
  mkdirSync(cwd, { recursive: true })
  const g = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
  g('init', '-q'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't')
  for (const [f, c] of [['src/a.js', 'const a = 0\n'], ['src/b.js', 'const b = 0\n'], ['src/c.js', 'const c = 0\n'], ['src/d.js', 'd0\n']]) {
    mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), c, 'utf8')
  }
  writeFileSync(join(cwd, 'check.cjs'), CHECK_JS, 'utf8')
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/*\n!.sillyspec/local.yaml\n')
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), E2E_YAML, 'utf8')
  g('add', '--', 'src/a.js', 'src/b.js', 'src/c.js', 'src/d.js', 'check.cjs', '.gitignore', '.sillyspec/local.yaml')
  g('commit', '-q', '-m', 'base')
  return { cwd, git: g }
}

function cli(cwd, args, env = {}) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 180_000, env: { ...process.env, SILLYSPEC_WATCHER: '0', ...env } })
}

function startMicro(cwd, change, scope, extra = []) {
  const args = ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro e2e fixture', '--input', INPUT_OK, '--check', 'build', ...extra]
  if (scope && scope.length > 0) args.push('--scope', scope.join(','))
  const s = cli(cwd, args)
  assert.equal(s.status, 0, `flow start 失败：${s.stdout}\n${s.stderr}`)
}

function commitFiles(cwd, git, change, files, subject = 'fix: demo', token = '') {
  for (const [f, c] of Object.entries(files)) { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), c, 'utf8') }
  git('add', '--', ...Object.keys(files))
  git('commit', '-q', '-m', `${subject} (${change}${token ? ` ${token}` : ''})`)
}

function addNoise(cwd, n = 115) {
  mkdirSync(join(cwd, 'noise'), { recursive: true })
  for (let i = 0; i < n; i++) writeFileSync(join(cwd, 'noise', `n${i}.txt`), `noise ${i}\n`, 'utf8')
}

function readState(cwd, change) {
  const arch = join(cwd, '.sillyspec', 'changes', 'archive', change)
  const active = join(cwd, '.sillyspec', 'changes', change)
  const dir = existsSync(arch) ? arch : active
  const raw = existsSync(join(dir, 'flow-state.yaml')) ? readFileSync(join(dir, 'flow-state.yaml'), 'utf8') : ''
  return { dir, archived: existsSync(arch), state: (raw ? yaml.load(raw) : {}) || {}, raw }
}

const hitsCount = (cwd) => { try { return readFileSync(join(cwd, '.sillyspec', 'hits.txt'), 'utf8').split('\n').filter((l) => l === 'hit').length } catch { return 0 } }

function dirBytes(d) {
  let total = 0
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name)
    total += e.isDirectory() ? dirBytes(p) : statSync(p).size
  }
  return total
}

function dirFileNames(d, base = '') {
  const out = []
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name
    if (e.isDirectory()) out.push(...dirFileNames(join(d, e.name), rel)); else out.push(rel)
  }
  return out
}

/** 度量：flow done 墙钟 / Git 调用（trace2 start 事件）/ hits / 归档字节。 */
function measuredDone(cwd, change, args = [], env = {}) {
  const trace = join(cwd, '.sillyspec', `trace2-${++tmpCount}.json`)
  const t0 = Date.now()
  const r = cli(cwd, ['flow', 'done', '--change', change, ...args], { ...env, GIT_TRACE2_EVENT: trace })
  const wallMs = Date.now() - t0
  const gitStarts = existsSync(trace) ? readFileSync(trace, 'utf8').split('\n').filter((l) => l.includes('"event":"start"')).length : null
  const st = readState(cwd, change)
  return { r, wallMs, gitStarts, hits: hitsCount(cwd), archiveBytes: st.archived ? dirBytes(st.dir) : null, st }
}

const METRICS = []
function recordMetric(scenario, m) {
  METRICS.push({ scenario, wallMs: m.wallMs, gitStarts: m.gitStarts, hits: m.hits, archiveBytes: m.archiveBytes })
}

/** 干净基线重放：基线文件 + change.patch（-U0 → --unidiff-zero）→ 文件内容 == 期望交付。 */
function replayEquals(cwd, change, baseFiles, expected) {
  const rep = join(tmpdir(), `sillyspec-msdg-replay-${process.pid}-${++tmpCount}`)
  try {
    mkdirSync(rep, { recursive: true })
    for (const [f, c] of Object.entries(baseFiles)) { mkdirSync(dirname(join(rep, f)), { recursive: true }); writeFileSync(join(rep, f), c, 'utf8') }
    const patchPath = join(readState(cwd, change).dir, 'change.patch')
    const ap = spawnSync('git', ['apply', '--unidiff-zero', patchPath], { cwd: rep, encoding: 'utf8' })
    assert.equal(ap.status, 0, `change.patch 干净基线重放失败：${ap.stderr}`)
    // 换行归一：Windows 下 git apply 可能落 CRLF（core.autocrlf），内容身份比对归一到 LF
    const nlf = (t) => String(t).replace(/\r\n/g, '\n')
    for (const [f, c] of Object.entries(expected)) assert.equal(nlf(readFileSync(join(rep, f), 'utf8')), nlf(c), `重放后 ${f} 内容须 == 实际交付`)
  } finally { cleanupDir(rep) }
}

const patchFileCount = (text) => (text.match(/^diff --git /gm) || []).length

describe('E1 2 文件交付 + 115 范围外 dirty → 一次归档（FR-02 / D-002@v1）', () => {
  it('flow done 归档、保持 mode: micro、零签收零锚点、补丁仅 2 文件、干净基线重放一致、无漂移路径无重解析留痕', () => {
    const { cwd, git } = e2eRepo('e1')
    const change = '2026-12-24-e1-two-files'
    try {
      startMicro(cwd, change, ['src/a.js', 'src/b.js'])
      // 交付内容不含导出/权限/DDL 原语——避免命中既有 micro 内容信号（与本被测行为无关）
      const deliver = { 'src/a.js': 'const a = 1\n', 'src/b.js': 'const b = 1\n' }
      commitFiles(cwd, git, change, deliver)
      addNoise(cwd, 115)
      const m = measuredDone(cwd, change)
      assert.equal(m.r.status, 0, `${m.r.stdout}\n${m.r.stderr}`)
      assert.equal(m.st.archived, true)
      assert.equal(m.st.state.mode, 'micro', '保持 micro（未升档）')
      assert.equal(m.st.state.accept_dirty_gap, undefined, '不签收')
      assert.equal(existsSync(join(m.st.dir, 'dirty-gap-anchors.json')), false, '无锚点文件')
      const patch = readFileSync(join(m.st.dir, 'change.patch'), 'utf8')
      assert.equal(patchFileCount(patch), 2, '补丁仅 2 文件')
      assert.doesNotMatch(patch, /noise\//, '不夹带范围外')
      assert.match(m.r.stdout, /advisory 放行/, '范围外 dirty 以 advisory 披露')
      assert.doesNotMatch(m.r.stdout + m.r.stderr, NO_REPARSE_RE, '无漂移路径：归属快照恰 1 次解析（无重解析留痕）')
      assert.equal(m.hits, 1, '验证脚本执行 1 次（独立计数器）')
      assert.ok(Buffer.byteLength(m.st.raw) < 64 * 1024, `flow-state.yaml < 64KB（实际 ${Buffer.byteLength(m.st.raw)}B）`)
      assert.equal(dirFileNames(m.st.dir).some((f) => f.includes('noise')), false, '归档目录不含范围外文件')
      replayEquals(cwd, change, { 'src/a.js': 'const a = 0\n', 'src/b.js': 'const b = 0\n' }, deliver)
      recordMetric('E1', m)
    } finally { cleanupDir(cwd) }
  })
})

describe('E1 变体 已签收面免拦 + 范围外叠加（FR-02 / D-002@v1 / task-06 acceptance）', () => {
  it('先 --accept-dirty-gap 签收并在归档前中断 → 叠加 115 范围外 dirty 续跑 → 免拦归档、accept_dirty_gap 不重置、dirty-gap-anchors.json 不新增不重写', () => {
    const { cwd, git } = e2eRepo('e1v')
    const change = '2026-12-24-e1v-accepted-surface'
    try {
      startMicro(cwd, change, ['src/a.js', 'src/b.js'])
      commitFiles(cwd, git, change, { 'src/a.js': 'const a = 1\n', 'src/b.js': 'const b = 1\n' })
      writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 2\n', 'utf8') // 面内 dirty（待签收）
      // 第一轮：--accept-dirty-gap 落盘签收（flow-state 摘要 + 变更目录 dirty-gap-anchors.json），归档移动故障注入中断
      const r0 = cli(cwd, ['flow', 'done', '--change', change, '--accept-dirty-gap'], { SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
      assert.notEqual(r0.status, 0, '注入归档移动失败应中断')
      const st0 = readState(cwd, change)
      assert.equal(st0.archived, false, '第一轮未归档')
      assert.equal(st0.state.mode, 'micro')
      const acc0 = st0.state.accept_dirty_gap
      assert.ok(acc0 && Array.isArray(acc0.files) && acc0.files.includes('src/a.js'), `签收已持久化：${r0.stdout}\n${r0.stderr}`)
      const anchorsPath0 = join(st0.dir, 'dirty-gap-anchors.json')
      assert.equal(existsSync(anchorsPath0), true, '签收锚点文件已在场')
      const anchors0 = readFileSync(anchorsPath0, 'utf8')
      // 叠加 115 范围外 dirty + 续跑（不再带 --accept-dirty-gap）
      addNoise(cwd, 115)
      const m = measuredDone(cwd, change)
      assert.equal(m.r.status, 0, `${m.r.stdout}\n${m.r.stderr}`)
      assert.equal(m.st.archived, true, '签收面免拦、范围外 advisory → 归档')
      assert.equal(m.st.state.mode, 'micro')
      assert.deepEqual(m.st.state.accept_dirty_gap, acc0, 'accept_dirty_gap 不重置（记录逐字段不变）')
      const anchorsPath1 = join(m.st.dir, 'dirty-gap-anchors.json')
      assert.equal(existsSync(anchorsPath1), true, '归档件含签收锚点文件')
      assert.equal(readFileSync(anchorsPath1, 'utf8'), anchors0, 'dirty-gap-anchors.json 不新增不重写（字节不变）')
      assert.match(m.r.stdout, /签收清单内|按签收免拦/, '签收面免拦提示')
      const patch = readFileSync(join(m.st.dir, 'change.patch'), 'utf8')
      assert.equal(patchFileCount(patch), 2, '补丁仅提交面 2 文件（签收的 dirty 面不进补丁、范围外不夹带）')
      assert.doesNotMatch(patch, /noise\//)
      assert.doesNotMatch(m.r.stdout + m.r.stderr, NO_REPARSE_RE, 'v2 场景无漂移重解析留痕')
      recordMetric('E1-variant', m)
    } finally { cleanupDir(cwd) }
  })
})

describe('E2 范围内 dirty 未提交 → micro 分支内预检零实测阻断（FR-05 / D-012@v1）', () => {
  it('scope 内 dirty：exit≠0、hits 0、只列面内文件、无 acceptance 渲染；UU 冲突形态同拦', () => {
    const { cwd, git } = e2eRepo('e2')
    const change = '2026-12-24-e2-in-scope-dirty'
    try {
      startMicro(cwd, change, ['src/a.js'])
      commitFiles(cwd, git, change, { 'src/a.js': 'const a = 1\n' })
      addNoise(cwd, 115)
      writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 2\n', 'utf8') // 面内 dirty
      const m = measuredDone(cwd, change)
      assert.notEqual(m.r.status, 0)
      assert.equal(m.hits, 0, '验证脚本零执行（独立计数器）')
      assert.match(m.r.stderr, /收口预检未过（micro，实测未启动）/)
      assert.match(m.r.stderr, /src\/a\.js/, '点名面内文件')
      assert.doesNotMatch(m.r.stderr, /noise\/n\d+/, '不列范围外 115 个')
      assert.doesNotMatch(m.r.stderr + m.r.stdout, ACCEPTANCE_RE, '不套普通轻量验收门渲染')
      assert.equal(m.st.archived, false)
      recordMetric('E2', m)
      // UU 形态：重置工作区后制造合并冲突
      git('checkout', '--', 'src/a.js')
      const curBranch = git('branch', '--show-current')
      git('checkout', '-q', '-b', 'side')
      writeFileSync(join(cwd, 'src', 'a.js'), 'const a = side\n', 'utf8'); git('commit', '-q', '-am', 'side')
      git('checkout', '-q', curBranch)
      writeFileSync(join(cwd, 'src', 'a.js'), 'const a = main2\n', 'utf8'); git('commit', '-q', '-am', `main2 (${change})`)
      const mg = spawnSync('git', ['merge', 'side'], { cwd, encoding: 'utf8' })
      assert.notEqual(mg.status, 0, '应产生冲突')
      const st0 = readState(cwd, change).state
      assert.equal(st0.substeps?.ledger, undefined, 'ledger 未 done')
      const m2 = measuredDone(cwd, change)
      assert.notEqual(m2.r.status, 0)
      assert.equal(m2.hits, 0, 'UU 形态同样零实测')
      assert.match(m2.r.stderr, /src\/a\.js/)
      git('merge', '--abort')
      recordMetric('E2-UU', m2)
    } finally { cleanupDir(cwd) }
  })
})

describe('E3 实际交付越界 → micro 分支内预检升档（FR-04 / D-003@v1）', () => {
  it('提交 scope 外文件：exit≠0、hits 0、out_of_scope 升档、escalated_from_micro 在场且无 mode、不归档、无 acceptance 与 scope 编辑指引', () => {
    const { cwd, git } = e2eRepo('e3')
    const change = '2026-12-24-e3-out-of-scope'
    try {
      startMicro(cwd, change, ['src/a.js'])
      commitFiles(cwd, git, change, { 'src/a.js': 'const a = 1\n', 'docs/x.md': '# x\n' }, 'fix: demo', 'task-01')
      const m = measuredDone(cwd, change)
      assert.notEqual(m.r.status, 0)
      assert.equal(m.hits, 0, '验证脚本零执行')
      assert.match(m.r.stderr, /实际交付越界/)
      assert.match(m.r.stdout + m.r.stderr, /out_of_scope:docs\/x\.md/)
      assert.match(m.r.stderr, /docs\/x\.md/, '越界文件不静默')
      assert.match(m.r.stderr, /出路（唯一）：升档不可逆/)
      assert.doesNotMatch(m.r.stderr, /编辑.*micro_anchor\.scope|修改.*micro_anchor\.scope.*approve/, '无无效 scope 编辑指引')
      assert.doesNotMatch(m.r.stderr + m.r.stdout, ACCEPTANCE_RE)
      assert.ok(m.st.state.escalated_from_micro, 'flow-state 含 escalated_from_micro')
      assert.equal(m.st.state.mode, undefined, 'mode 已删')
      assert.equal(m.st.archived, false)
      recordMetric('E3', m)
    } finally { cleanupDir(cwd) }
  })
})

describe('E4 同文件他侧 hunk 不混入冻结补丁（FR-05）', () => {
  it('scope 内文件已提交本变更 hunk + 工作区他侧 hunk → 阻断点名；--accept-dirty-gap 后归档，补丁重放 == 已提交内容', () => {
    const { cwd, git } = e2eRepo('e4')
    const change = '2026-12-24-e4-foreign-hunk'
    try {
      startMicro(cwd, change, ['src/a.js'])
      commitFiles(cwd, git, change, { 'src/a.js': 'const a = 1\n' })
      writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n// 他侧在途 hunk\n', 'utf8')
      const m0 = measuredDone(cwd, change)
      assert.notEqual(m0.r.status, 0)
      assert.equal(m0.hits, 0)
      assert.match(m0.r.stderr, /src\/a\.js/)
      const m = measuredDone(cwd, change, ['--accept-dirty-gap'])
      assert.equal(m.r.status, 0, `${m.r.stdout}\n${m.r.stderr}`)
      assert.equal(m.st.archived, true)
      assert.equal(m.st.state.mode, 'micro')
      replayEquals(cwd, change, { 'src/a.js': 'const a = 0\n' }, { 'src/a.js': 'const a = 1\n' })
      const patch = readFileSync(join(m.st.dir, 'change.patch'), 'utf8')
      assert.doesNotMatch(patch, /他侧在途 hunk/, '补丁不含他侧 hunk')
      recordMetric('E4', m)
    } finally { cleanupDir(cwd) }
  })
})

describe('E5 目录 scope：own 优先 + 目录内交付一次归档（D-011@v1 / B-1 回归钉）', () => {
  it("scope ['src/']，另一活跃变更精确声明 src/a.js：面内 dirty 仍阻断（不被抢 foreign）；目录内 2 文件 + 115 范围外 → 归档", () => {
    const { cwd, git } = e2eRepo('e5')
    const change = '2026-12-24-e5-dir-scope'
    try {
      startMicro(cwd, change, ['src/'])
      // 另一活跃变更（design 精确声明 src/a.js）
      const other = join(cwd, '.sillyspec', 'changes', '2026-12-24-other-active'); mkdirSync(other, { recursive: true })
      writeFileSync(join(other, 'design.md'), '# D\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | src/a.js | 他者 |\n', 'utf8')
      writeFileSync(join(cwd, 'src', 'a.js'), 'const a = 1\n', 'utf8') // 面内 dirty，他者也声明
      const m0 = measuredDone(cwd, change)
      assert.notEqual(m0.r.status, 0, 'own 优先：不被他变更精确声明抢成 foreign 放行')
      assert.equal(m0.hits, 0)
      assert.match(m0.r.stderr, /src\/a\.js/)
      assert.doesNotMatch(m0.r.stdout, /他侧声明.*排除|foreign/, '不按他侧排除')
      // 提交目录内 2 文件 + 范围外 115 → 一次归档
      commitFiles(cwd, git, change, { 'src/a.js': 'const a = 1\n', 'src/b.js': 'const b = 1\n' })
      addNoise(cwd, 115)
      const m = measuredDone(cwd, change)
      assert.equal(m.r.status, 0, `${m.r.stdout}\n${m.r.stderr}`)
      assert.equal(m.st.archived, true)
      assert.equal(m.st.state.mode, 'micro')
      assert.equal(patchFileCount(readFileSync(join(m.st.dir, 'change.patch'), 'utf8')), 2)
      assert.equal(m.st.state.accept_dirty_gap, undefined)
      recordMetric('E5', m)
    } finally { cleanupDir(cwd) }
  })
})

/** 按 hunk 行号从 -U0 补丁重建基线占位文件（- 行放原位，其余行占位），apply 后 == 交付。 */
function baselineFromPatch(patchText) {
  const files = new Map() // path -> Map<lineNo, content>
  let cur = null
  for (const line of patchText.split('\n')) {
    const dm = line.match(/^diff --git a\/(.+) b\/(.+)$/)
    if (dm) { cur = dm[2]; files.set(cur, new Map()); continue }
    const hm = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/)
    if (hm && cur) {
      const start = Number(hm[1]); const count = hm[2] === undefined ? 1 : Number(hm[2])
      // 读取后续 old 行（- 与空格上下文）
      // 由调用方逐行状态机处理；此处仅登记起始
      files.get(cur).__pending = { start, count }
      continue
    }
    if (cur && (line.startsWith('-') || line.startsWith(' ')) && !line.startsWith('---')) {
      const f = files.get(cur)
      const p = f.__pending
      if (p && p.count > 0) { f.set(p.start, line.slice(1)); p.start++; p.count-- }
    }
  }
  const out = {}
  for (const [path, lines] of files) {
    const max = Math.max(0, ...lines.keys())
    const arr = []
    for (let i = 1; i <= max; i++) arr.push(lines.has(i) ? lines.get(i) : `// placeholder line ${i}`)
    out[path] = arr.join('\n') + '\n'
  }
  return out
}

/** 从 -U0 补丁推导 apply 后交付内容（基线占位 + 补丁 = 期望）。 */
function expectedFromPatch(patchText) {
  const base = baselineFromPatch(patchText)
  const rep = join(tmpdir(), `sillyspec-msdg-exp-${process.pid}-${++tmpCount}`)
  try {
    mkdirSync(rep, { recursive: true })
    for (const [f, c] of Object.entries(base)) { mkdirSync(dirname(join(rep, f)), { recursive: true }); writeFileSync(join(rep, f), c, 'utf8') }
    const pp = join(rep, 'p.patch'); writeFileSync(pp, patchText, 'utf8')
    const ap = spawnSync('git', ['apply', '--unidiff-zero', pp], { cwd: rep, encoding: 'utf8' })
    assert.equal(ap.status, 0, `fixture 补丁对重建基线 apply 失败：${ap.stderr}`)
    const out = {}
    for (const f of Object.keys(base)) out[f] = readFileSync(join(rep, f), 'utf8')
    return out
  } finally { cleanupDir(rep) }
}

const CASE1_SCOPE_FULL = ['frontend/src/components/changes/detail/change-micro-card.tsx', 'frontend/src/components/changes/detail/__tests__/change-micro-card.test.tsx']
const CASE1_SCOPE_ORIG = ['frontend/src/components/changes/detail/change-micro-card.tsx']

describe('E6 两案例真实 -U0 补丁 fixtures 重放（FR-07 / D-007@v1）', () => {
  for (const [id, file] of [['case1', 'case1-unarchived-diff-hint.patch'], ['case2', 'case2-card-verify-status-color.patch']]) {
    it(`${id}：重建基线 + apply + 115 范围外 dirty + 完整两文件 scope → 一次归档、保持 micro、补丁仅两文件`, () => {
      const patchText = readFileSync(join(FIX, file), 'utf8')
      const base = baselineFromPatch(patchText)
      const expected = expectedFromPatch(patchText)
      const { cwd, git } = e2eRepo(id)
      const change = `2026-12-24-e6-${id}`
      try {
        commitFiles(cwd, git, change, base, 'chore: case baseline') // 基线先入库（成为 HEAD 前一提交）
        startMicro(cwd, change, CASE1_SCOPE_FULL)
        commitFiles(cwd, git, change, expected, `fix: ${id} delivery`)
        addNoise(cwd, 115)
        const m = measuredDone(cwd, change)
        assert.equal(m.r.status, 0, `${m.r.stdout}\n${m.r.stderr}`)
        assert.equal(m.st.archived, true)
        assert.equal(m.st.state.mode, 'micro')
        const frozen = readFileSync(join(m.st.dir, 'change.patch'), 'utf8')
        assert.equal(patchFileCount(frozen), 2, '补丁仅两文件')
        assert.doesNotMatch(frozen, /noise\//)
        replayEquals(cwd, change, base, expected)
        assert.equal(m.st.state.accept_dirty_gap, undefined)
        recordMetric(`E6-${id}`, m)
      } finally { cleanupDir(cwd) }
    })
  }
})

describe('E6b 原始声明范围对照（D-013@v1）', () => {
  it('case1 原始 scope（仅 tsx）→ 测试文件越界 → 零实测升档、不归档', () => {
    const patchText = readFileSync(join(FIX, 'case1-unarchived-diff-hint.patch'), 'utf8')
    const base = baselineFromPatch(patchText)
    const expected = expectedFromPatch(patchText)
    const { cwd, git } = e2eRepo('e6b1')
    const change = '2026-12-24-e6b-case1-orig'
    try {
      commitFiles(cwd, git, change, base, 'chore: case baseline')
      startMicro(cwd, change, CASE1_SCOPE_ORIG)
      commitFiles(cwd, git, change, expected, `fix: case1 delivery`)
      addNoise(cwd, 115)
      const m = measuredDone(cwd, change)
      assert.notEqual(m.r.status, 0)
      assert.equal(m.hits, 0, '零实测')
      assert.match(m.r.stderr, /out_of_scope:.*change-micro-card\.test\.tsx/)
      assert.ok(m.st.state.escalated_from_micro)
      assert.equal(m.st.archived, false)
      recordMetric('E6b-case1', m)
    } finally { cleanupDir(cwd) }
  })

  it('case2 历史 v3 形态（轻量道 design 清单两文件）+ 115 范围外 dirty → 既有分流 advisory、一次归档（v2/v3 兼容实证）', () => {
    const patchText = readFileSync(join(FIX, 'case2-card-verify-status-color.patch'), 'utf8')
    const base = baselineFromPatch(patchText)
    const expected = expectedFromPatch(patchText)
    const { cwd, git } = e2eRepo('e6b2')
    const change = '2026-12-24-e6b-case2-v3'
    try {
      commitFiles(cwd, git, change, base, 'chore: case baseline')
      const s = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--change', change, '--autopilot', '--no-review', '--input', 'dirty 门 v3 兼容 e2e\n\n成功标准：\n- 收口门行为'])
      assert.equal(s.status, 0, `start 失败：${s.stdout}\n${s.stderr}`)
      const cd = join(cwd, '.sillyspec', 'changes', change)
      writeFileSync(join(cd, 'design.md'), readFileSync(join(cd, 'design.md'), 'utf8')
        .replace(/^(本变更怎么解决问题|动哪些函数|逐行列出|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/gm, '$&\n不适用：返修反例——一行作答即合规')
        + `\n## 文件变更清单\n\n| 操作 | 路径 | 说明 |\n|---|---|---|\n| 修改 | ${CASE1_SCOPE_FULL[0]} | 交付 |\n| 修改 | ${CASE1_SCOPE_FULL[1]} | 交付 |\n`)
      writeFileSync(join(cd, 'requirements.md'), readFileSync(join(cd, 'requirements.md'), 'utf8')
        .replace(/^- （待撰写.*$/gm, '- 系统 MUST 达成该条标准行为（返修反例行为句）')
        .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：返修反例——无独立测试面'))
      writeFileSync(join(cd, 'tasks.md'), '---\nauthor: fixture\n---\n\n# 任务注册表（Tasks）\n\n- [x] task-01: 交付 case2 两文件（e2e 夹具）\n')
      writeFileSync(join(cwd, 'ev.txt'), 'tick evidence\n'); git('add', '--', 'ev.txt'); git('commit', '-q', '-m', 'chore: task tick evidence (task-01)')
      commitFiles(cwd, git, change, expected, `fix: case2 delivery (${change} task-01)`)
      addNoise(cwd, 115)
      // v3 轻量道验收门（anchor 含 entries 代别）为既有行为：--acceptance skip 留痕通过（非本变更被测面）
      const m = measuredDone(cwd, change, ['--acceptance', 'skip'])
      assert.equal(m.r.status, 0, `${m.r.stdout}\n${m.r.stderr}`)
      assert.equal(m.st.archived, true)
      assert.equal(m.st.state.accept_dirty_gap, undefined, 'v3 下范围外 dirty 走 advisory 不签收')
      assert.equal(patchFileCount(readFileSync(join(m.st.dir, 'change.patch'), 'utf8')), 2)
      recordMetric('E6b-case2-v3', m)
    } finally { cleanupDir(cwd) }
  })
})

describe('E7 无 scope micro + 范围外 dirty → 保守阻断（声明面空 fail-closed 原行为）', () => {
  it('hits 0、dirty 缺口阻断、不归档', () => {
    const { cwd, git } = e2eRepo('e7')
    const change = '2026-12-24-e7-no-scope'
    try {
      startMicro(cwd, change, [])
      commitFiles(cwd, git, change, { 'src/a.js': 'const a = 1\n' })
      addNoise(cwd, 115)
      const m = measuredDone(cwd, change)
      assert.notEqual(m.r.status, 0)
      assert.equal(m.hits, 0)
      assert.match(m.r.stderr, /未提交交付文件未入冻结面/)
      assert.equal(m.st.archived, false)
      recordMetric('E7', m)
    } finally { cleanupDir(cwd) }
  })
})

// ─── E8 同一次 flow done 内确定性漂移注入（FR-06 / D-005@v2 / R-03 P0） ───────────────
//
// 注入发生在验证脚本执行期（ledger 子步，预检签名记录之后、patch 冻结之前）——单进程内确定性，
// 不以两次 CLI 进程之间的变化证明。A 需要历史签收在场：第一轮 --accept-dirty-gap 让 patch 子步写入签收
// （含 hunk 三元锚点）后因 change.patch 路径被目录占位而留档失败（真实「签收已写、patch 未 done」中间态）；
// 第二轮 noise 变化使 dirtyFaceHash 漂移 → ledger 证据失效重跑 → 验证脚本再次执行并注入 A。

describe('E8 同一次 flow done 内验证脚本执行期注入 A/B/C', () => {
  it('B：验证脚本 git add scope 内新文件 → 漂移重解析留痕、该文件作为范围内 staged 未提交进缺口阻断（终态阻断）', () => {
    const { cwd, git } = e2eRepo('e8b')
    const change = '2026-12-24-e8b-staged'
    try {
      startMicro(cwd, change, ['src/'])
      commitFiles(cwd, git, change, { 'src/a.js': 'const a = 1\n' })
      const m = measuredDone(cwd, change, [], { MSDG_INJECT: 'B', MSDG_CHANGE: change })
      assert.notEqual(m.r.status, 0, '终态阻断')
      assert.equal(m.hits, 1, '验证脚本执行了 1 次（注入发生在执行期）')
      assert.match(m.r.stdout, /归属快照漂移重解析（[^）]*status/, '留痕含 status 分量')
      assert.match(m.r.stderr, /src\/staged\.js/, 'staged 文件进缺口点名')
      assert.equal(m.st.archived, false)
      recordMetric('E8-B', m)
    } finally { cleanupDir(cwd) }
  })

  it('C：验证脚本新增一次提交并保持 clean → 漂移重解析留痕（head）、冻结面含新提交；归档守卫按既有验证证据 meta_drift 保守阻断', () => {
    const { cwd, git } = e2eRepo('e8c')
    const change = '2026-12-24-e8c-commit'
    try {
      startMicro(cwd, change, ['src/'])
      commitFiles(cwd, git, change, { 'src/a.js': 'const a = 1\n' })
      // 执行期事实（2026-12-24 实测修正，登记 D-016）：验证脚本执行期新增提交 → 预检签名 head 漂移 → 冻结前重解析留痕
      // （patch 子步按新快照冻结、含新提交）；随后既有归档守卫按验证证据 meta_drift（codeVersion.head 与验证时点不一致）
      // 保守阻断——「验证后又提交」本来就不能凭旧验证证据归档。终态=阻断（非归档），与既有证据链语义一致。
      const m = measuredDone(cwd, change, [], { MSDG_INJECT: 'C', MSDG_CHANGE: change })
      assert.notEqual(m.r.status, 0, '验证后 HEAD 前进 → 归档守卫 meta_drift 保守阻断（既有验证证据保护）')
      assert.equal(m.hits, 1, '验证脚本执行 1 次（注入发生在执行期）')
      assert.match(m.r.stdout, /归属快照漂移重解析（[^）]*head/, '留痕含 head 分量')
      const patch = readFileSync(join(m.st.dir, 'change.patch'), 'utf8')
      assert.match(patch, /\+c2/, '冻结面（patch 子步已 done）含注入提交的 src/c.js 变更')
      assert.match(m.r.stdout + m.r.stderr, /meta_drift/, '既有验证证据守卫：验证后 HEAD 前进 → 证据失效保守阻断')
      assert.equal(m.st.state.mode, 'micro')
      assert.equal(m.st.archived, false)
      recordMetric('E8-C', m)
    } finally { cleanupDir(cwd) }
  })

  it('A：已签收同一 dirty 文件在验证脚本执行期再改 → 漂移重解析留痕（content）、新快照锚点不落签收集、重新进缺口阻断', () => {
    const { cwd, git } = e2eRepo('e8a')
    const change = '2026-12-24-e8a-accepted-redrift'
    try {
      startMicro(cwd, change, ['src/'])
      commitFiles(cwd, git, change, { 'src/a.js': 'const a = 1\n' })
      writeFileSync(join(cwd, 'src', 'd.js'), 'd1\n', 'utf8') // 面内 dirty（M）
      addNoise(cwd, 115)
      // 第一轮：签收写入后让 change.patch 留档失败（目录占位）→ patch 未 done、签收已持久化
      const cd = join(cwd, '.sillyspec', 'changes', change)
      // change.patch 路径被目录占位 → 冻结写盘失败（patch 未 done）；change-patch.json 合法占位 → risk-recheck 的
      // patchUnavailable 判定为 false（不触发 patch_unavailable 升档）——构造「签收已写、patch 未 done」中间态
      mkdirSync(join(cd, 'change.patch'))
      writeFileSync(join(cd, 'change-patch.json'), '{"files":[]}\n', 'utf8')
      const r1 = cli(cwd, ['flow', 'done', '--change', change, '--accept-dirty-gap'])
      const st1 = readState(cwd, change).state
      assert.ok(st1.accept_dirty_gap && Array.isArray(st1.accept_dirty_gap.files) && st1.accept_dirty_gap.files.includes('src/d.js'), `第一轮应持久化签收：${r1.stdout}\n${r1.stderr}`)
      assert.notEqual(st1.substeps?.patch, 'done', `patch 不应 done（留档失败）：${r1.stdout}\n${r1.stderr}`)
      assert.equal(st1.substeps?.ledger, 'done', 'ledger 已 done')
      assert.equal(st1.escalated_from_micro, undefined, '第一轮不得升档（patchUnavailable=false）')
      assert.equal(readState(cwd, change).archived, false, '第一轮不得归档（patch 未 done）')
      assert.equal(hitsCount(cwd), 1)
      rmdirSync(join(cd, 'change.patch'))
      rmSync(join(cd, 'change-patch.json'), { force: true })
      // noise 变化 → dirtyFaceHash 漂移 → 第二轮 ledger 证据失效重跑（验证脚本再次执行并注入 A）
      writeFileSync(join(cwd, 'noise', 'n0.txt'), 'noise 0 changed\n', 'utf8')
      const m = measuredDone(cwd, change, [], { MSDG_INJECT: 'A', MSDG_CHANGE: change })
      assert.equal(m.hits, 2, '第二轮验证脚本重跑（注入 A 发生在执行期）')
      assert.match(m.r.stdout, /归属快照漂移重解析（[^）]*content/, '留痕含 content 分量')
      assert.notEqual(m.r.status, 0, '签收文件再改 → 重新进缺口阻断')
      assert.match(m.r.stderr, /src\/d\.js/, '点名再改的签收文件')
      assert.equal(m.st.archived, false)
      recordMetric('E8-A', m)
    } finally { cleanupDir(cwd) }
  })
})

// ─── E9 / E10a Micro→v3 贯通（D-004@v2 / FR-03） ──────────────────────────────────

describe('E9 Micro→v3 贯通：目录 scope 越界升档 → 回填清单目录条目 → approve → v3 flow done 面内 dirty 照拦', () => {
  it("scope ['src/'] 升档后 design 清单含 `| 修改 | src/ |`；approve 后 v3 flow done：src 内 dirty 阻断、范围外 advisory、不再触发 micro 升档（E10a）", () => {
    const { cwd, git } = e2eRepo('e9')
    const change = '2026-12-24-e9-escalate-v3'
    try {
      startMicro(cwd, change, ['src/'])
      commitFiles(cwd, git, change, { 'src/a.js': 'const a = 1\n', 'docs/x.md': '# x\n' }, 'fix: demo', 'task-01')
      const m0 = measuredDone(cwd, change)
      assert.notEqual(m0.r.status, 0)
      assert.ok(m0.st.state.escalated_from_micro)
      const cd = join(cwd, '.sillyspec', 'changes', change)
      const design = readFileSync(join(cd, 'design.md'), 'utf8')
      assert.match(design, /\|\s*修改\s*\|\s*src\/\s*\|/, '回填 design 清单含目录条目 src/（原文）')
      // 单元级贯通：升档后 flow-state（无 mode）下 resolveDeclaredDeliveryFace 读回填清单，collectFreezeFiles 判面内
      const face = resolveDeclaredDeliveryFace({ changeDir: cd, st: readState(cwd, change).state })
      assert.ok(face.paths.some((p) => p === 'src/' || p === 'src'), `paths 含目录条目：${JSON.stringify(face.paths)}`)
      assert.deepEqual(face.sources, ['design'], '升档后来源是 design 清单（scope 不再并入）')
      // 补四节（最小合规）+ requirements + tasks → approve
      writeFileSync(join(cd, 'design.md'), [
        '---', 'author: t', '---', '# 设计记录', '## 做法概述', '目录内交付；范围修正在本清单进行。', '## 风险自判', '全部不相关：纯 e2e 夹具',
        '## 文件变更清单', '| 操作 | 文件路径 | 说明 |', '|---|---|---|', '| 修改 | src/ | 目录条目（升档回填原文） |', '',
      ].join('\n'), 'utf8')
      writeFileSync(join(cd, 'requirements.md'), readFileSync(join(cd, 'requirements.md'), 'utf8').replace(/^FR-\d{2}: （待填[^\n]*/gm, (mm) => mm.split(':')[0] + ': 不适用：e2e 夹具'))
      // tasks.md 收成单任务 task-01（交付提交已带 task-01 token——哨兵需要每格任务的配对证据）
      const tasksOut = readFileSync(join(cd, 'tasks.md'), 'utf8')
        .replace(/^- \[ \] (task-01:.*)$/gm, '- [x] $1')
        .replace(/^- \[ \] task-0[2-9]:.*\r?\n?/gm, '')
      writeFileSync(join(cd, 'tasks.md'), tasksOut, 'utf8')
      const ap = cli(cwd, ['flow', 'approve', '--change', change, '--user-confirmed'])
      assert.equal(ap.status, 0, `approve 应通过：${ap.stdout}\n${ap.stderr}`)
      // v3 flow done：src/c.js 面内 dirty + 115 范围外 → 面内阻断、范围外 advisory、无 micro 升档（E10a）
      writeFileSync(join(cwd, 'src', 'c.js'), 'const c = 2\n', 'utf8')
      addNoise(cwd, 115)
      const m = measuredDone(cwd, change)
      assert.notEqual(m.r.status, 0, '面内 dirty 阻断')
      assert.match(m.r.stdout + m.r.stderr, /src\/c\.js/, '目录条目 src/ 下文件判面内点名')
      assert.match(m.r.stdout + m.r.stderr, /advisory|交付面外/, '范围外 dirty advisory')
      assert.doesNotMatch(m.r.stderr, /noise\/n\d+\.txt/, '阻断面不列范围外（stdout advisory 披露行可样本列出范围外文件）')
      assert.doesNotMatch(m.r.stdout + m.r.stderr, /micro 自动升档|实际交付越界/, 'E10a：升档后续跑不再触发 micro 预检升档')
      assert.equal(m.st.archived, false)
      recordMetric('E9/E10a', m)
    } finally { cleanupDir(cwd) }
  })
})

// ─── E10b 断点续跑漂移重冻结 → 无预检签名保守重解析（FR-06 明示例外） ─────────────

describe('E10b fault-inject 中断（patch 已 done）→ 新增 own 提交 → 续跑 meta_drift 失效重跑 → 预检重记签名 → 重冻结归档含新提交', () => {
  it('meta_drift 失效重跑 + 预检重记签名 + 归档含新提交；无「无预检签名」保守留痕', () => {
    const { cwd, git } = e2eRepo('e10b')
    const change = '2026-12-24-e10b-refreeze'
    try {
      startMicro(cwd, change, ['src/a.js'])
      commitFiles(cwd, git, change, { 'src/a.js': 'const a = 1\n' })
      const r0 = cli(cwd, ['flow', 'done', '--change', change], { SILLYSPEC_TEST_FAULT_INJECT: 'archive-move-eperm' })
      assert.notEqual(r0.status, 0, '注入归档移动失败应中断')
      const st0 = readState(cwd, change).state
      assert.equal(st0.substeps?.patch, 'done', 'patch 已 done')
      assert.equal(st0.substeps?.ledger, 'done')
      commitFiles(cwd, git, change, { 'src/a.js': 'const a = 3\n' }, 'fix: late own commit') // 新增 own 提交（head 漂移）
      // 执行期事实（2026-12-24 实测修正，登记 D-016）：新增 own 提交 → head 漂移 → 既有验证证据 meta_drift 判定
      // 失效 → ledger 及下游（含 patch）整体失效重跑（invalidateMicroEvidenceState）→ micro 分支内预检重跑并
      // 记录新签名（非「无预检签名」路径）→ 按新快照重新冻结 → 归档含新提交。设计所述「patch 已 done 续跑走
      // 既有预检块 + 无预检签名保守重解析」在现实链路不可达（head 漂移必先踏 ledger 证据失效），保守分支保留为防御。
      const m = measuredDone(cwd, change)
      assert.equal(m.r.status, 0, `${m.r.stdout}\n${m.r.stderr}`)
      // 2026-12-30-closeout-evidence-head-drift-immunity：own 新提交使 own 交付面变化 → inputManifestSha 漂移失效
      //（head/dirtyFaceHash 不再参与比对——他侧并行漂移免疫）；失效重跑 + 归档含新提交的行为断言不变
      assert.match(m.r.stdout, /meta_drift:inputManifestSha/, '既有验证证据 meta_drift 失效重跑')
      assert.doesNotMatch(m.r.stdout, /归属快照重解析（无预检签名/, '预检随 ledger 重跑重新记录签名（不走无签名保守分支）')
      assert.equal(m.hits, 2, '验证脚本重跑（首轮 1 + 重跑 1）')
      assert.equal(m.st.archived, true)
      const patch = readFileSync(join(m.st.dir, 'change.patch'), 'utf8')
      assert.match(patch, /\+const a = 3/, '归档补丁含新提交')
      replayEquals(cwd, change, { 'src/a.js': 'const a = 0\n' }, { 'src/a.js': 'const a = 3\n' })
      recordMetric('E10b', m)
    } finally { cleanupDir(cwd) }
  })
})

// ─── M 四项度量输出 ───────────────────────────────────────────────────────

describe('M 四项度量（墙钟 / Git 调用 / 验证脚本独立 hits / 归档字节）', () => {
  it('逐场景输出度量表；flow-state.yaml 全部 < 64KB', () => {
    const lines = ['| 场景 | 墙钟 ms | Git start 事件 | 验证 hits | 归档字节 |', '|---|---|---|---|---|']
    for (const m of METRICS) lines.push(`| ${m.scenario} | ${m.wallMs} | ${m.gitStarts ?? '未知'} | ${m.hits} | ${m.archiveBytes ?? '—'} |`)
    console.log('\n[micro-scope-governance 度量]\n' + lines.join('\n'))
    assert.ok(METRICS.length >= 10, `度量覆盖 ${METRICS.length} 场景`)
    for (const m of METRICS) assert.notEqual(m.gitStarts, null, `${m.scenario} Git 调用计数不可得（trace 不可用时记「未知」不编造）`)
  })
})
