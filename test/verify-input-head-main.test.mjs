// 验证输入隔离 v2「HEAD 最终态主干」语义回归（2026-12-30-verify-snapshot-semantics-v2）：
//   快照主干 = 当前 HEAD 树（锚点 headSha 入口一次固化）；own 已提交面即 HEAD 最终态（无需 own 刷新）；
//   他侧新增/修改/重命名/删除/运行时依赖随 HEAD 进入（不做先验排除）；未提交 own 改动以 HEAD 为基按
//   ownership 证据叠加（无归属证据的已跟踪工作区改动 fail-closed 返回 D）；revert-own 对照；manifestSha 完整化。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { createVerificationInput } from '../src/run/verify-input.js'

const sha256 = (s) => createHash('sha256').update(s).digest('hex')

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr || r.stdout}`)
  return String(r.stdout || '')
}

function write(root, rel, content) {
  const abs = join(root, rel)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, content)
}

function makeRepo(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ss-vi2-repo-'))
  git(root, ['init', '-q'])
  git(root, ['config', 'user.email', 't@t'])
  git(root, ['config', 'user.name', 't'])
  git(root, ['config', 'core.autocrlf', 'false'])
  for (const [rel, content] of Object.entries(files)) write(root, rel, content)
  git(root, ['add', '-A'])
  git(root, ['commit', '-q', '-m', 'base'])
  const base = git(root, ['rev-parse', 'HEAD']).trim()
  return { root, base }
}

function commitAll(root, msg) {
  git(root, ['add', '-A'])
  git(root, ['commit', '-q', '-m', msg])
  return git(root, ['rev-parse', 'HEAD']).trim()
}

/** HEAD→工作区 diff 的 hunk patchHash（与 ownership staged/unstaged patchHash 同口径：-/+ 体行 joined）。 */
function diffHunkHashesFromHead(cwd, file) {
  const out = git(cwd, ['diff', '-U0', '--no-color', '--no-renames', 'HEAD', '--', file])
  const lines = out.split('\n')
  const blocks = []
  let cur = null
  for (const l of lines) {
    if (l.startsWith('@@')) { cur = [l]; blocks.push(cur) } else if (cur) cur.push(l)
  }
  for (const b of blocks) while (b.length > 1 && b[b.length - 1] === '') b.pop()
  return blocks.map((b) => sha256(b.slice(1).filter((l) => l.startsWith('-') || l.startsWith('+')).join('\n')))
}

function cleanup(repo) {
  try { rmSync(repo.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* best-effort */ }
}

test('HEAD 主干：own 已提交文件取 HEAD 最终态无需 own 刷新（P1-2 场景，含他侧对共享文件后续修改）', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    // base：guard.js 有缺陷（face 未定义 → 运行期 ReferenceError）——对应 P1-2 的 flow-preflight `face is not defined`
    'src/guard.js': 'export function check(x) { return face(x) * 2 }\n',
    'src/app.js': "import { check } from './guard.js'\nexport function app(v) { return check(v) }\n",
    'test/app.test.mjs': "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { app } from '../src/app.js'\ntest('app computes double', () => assert.equal(app(1), 2))\n",
  })
  try {
    // own 提交：改 src/app.js（own 改动，追加导出；不改 guard.js）
    write(repo.root, 'src/app.js', "import { check } from './guard.js'\nexport function app(v) { return check(v) }\nexport const APP_TAG = 'own'\n")
    commitAll(repo.root, 'feat: own app tweak (chg-p12 task-01)')
    // 他侧后续提交：修共享文件 guard.js（加 const face 守卫）——own 提交之后发生
    write(repo.root, 'src/guard.js', 'const face = (v) => v\nexport function check(x) { return face(x) * 2 }\n')
    commitAll(repo.root, 'fix: foreign guard face (other-change task-01)')

    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/app.js'], changeName: 'chg-p12',
    })
    try {
      assert.equal(vi.ok, true, `HEAD 主干构建应成功: ${JSON.stringify(vi.reasons || vi)}`)
      assert.equal(vi.snapshotMode, 'head-main')
      const guard = readFileSync(join(vi.snapshotRoot, 'src/guard.js'), 'utf8')
      assert.match(guard, /const face = /, '他侧对共享文件的后续修复进入快照（HEAD 最终态）——无需 own 注释刷新')
      assert.match(readFileSync(join(vi.snapshotRoot, 'src/app.js'), 'utf8'), /APP_TAG/, 'own 文件内容为 HEAD 最终态')
      // 直接在该快照内跑测试：必须通过（若仍为 base 版 guard.js 则为 ReferenceError/断言失败）
      const r = spawnSync(process.execPath, ['--test', 'test/app.test.mjs'], { cwd: vi.snapshotRoot, encoding: 'utf8', timeout: 60000 })
      assert.equal(r.status, 0, `快照内测试应通过（无需 own 刷新）:\n${r.stdout}\n${r.stderr}`)
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('HEAD 主干：未提交 own hunk 以 HEAD 为基按归属叠加且他侧未提交 hunk 剔除', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/own.js': 'line1\nline2\nline3\nline4\nline5\nline6\n',
  })
  try {
    // own 提交（已提交面）
    write(repo.root, 'src/own.js', 'line1-committed-own\nline2\nline3\nline4\nline5\nline6\n')
    commitAll(repo.root, 'feat: own commit (chg-hm task-01)')
    // 未提交面：同文件 own hunk + 他侧 hunk（并行会话脏改）
    write(repo.root, 'src/own.js', 'line1-committed-own\nline2\nline3\nline4-own-dirty\nline5\nline6-foreign-dirty\n')
    const hashes = diffHunkHashesFromHead(repo.root, 'src/own.js')
    assert.equal(hashes.length, 2, '同文件未提交 own/他侧两个 hunk')
    const ownership = {
      files: [{
        path: 'src/own.js',
        attribution: 'own',
        hunks: [
          { side: 'unstaged', attribution: 'own', anchorOwnership: ['own'], patchHash: hashes[0] },
          { side: 'unstaged', attribution: 'foreign', anchorOwnership: ['foreign'], patchHash: hashes[1] },
        ],
      }],
    }
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/own.js'], changeName: 'chg-hm', ownership,
    })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      const content = readFileSync(join(vi.snapshotRoot, 'src/own.js'), 'utf8')
      assert.ok(content.includes('line1-committed-own'), 'own 提交面（HEAD）进入快照')
      assert.ok(content.includes('line4-own-dirty'), '未提交 own hunk 以 HEAD 为基叠加')
      assert.ok(!content.includes('line6-foreign-dirty'), '他侧未提交 hunk 不得进入快照')
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('HEAD 主干：他侧新增文件随 HEAD 进入快照（含动态/配置运行时依赖不被排除）', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/loader.js': "import { readFileSync } from 'node:fs'\nimport { fileURLToPath } from 'node:url'\nexport function loadPlugin() {\n  const p = fileURLToPath(new URL('./data/plugins.json', import.meta.url))\n  return JSON.parse(readFileSync(p, 'utf8')).name\n}\n",
  })
  try {
    // own 提交：新增消费测试（静态 import 不可达他侧运行时配置，仅运行时 readFile 路径）
    write(repo.root, 'test/loader.test.mjs', "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { loadPlugin } from '../src/loader.js'\ntest('runtime config plugin loads', () => assert.equal(loadPlugin(), 'demo-plugin'))\n")
    commitAll(repo.root, 'test: own runtime config test (chg-dyn task-01)')
    // 他侧提交：新增配置 JSON（运行时 readFile 读取，静态 import 不可达）+ 他侧新增模块 + 改既有 loader
    write(repo.root, 'src/data/plugins.json', JSON.stringify({ name: 'demo-plugin' }))
    write(repo.root, 'src/dyn.js', 'export const dyn = 1\n')
    write(repo.root, 'src/loader.js', "import { readFileSync } from 'node:fs'\nimport { fileURLToPath } from 'node:url'\nexport const LOADER_VERSION = 2\nexport function loadPlugin() {\n  const p = fileURLToPath(new URL('./data/plugins.json', import.meta.url))\n  return JSON.parse(readFileSync(p, 'utf8')).name\n}\n")
    commitAll(repo.root, 'feat: foreign adds runtime config (other-change task-01)')

    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['test/loader.test.mjs'], changeName: 'chg-dyn',
    })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/data/plugins.json')), true, '他侧新增配置 JSON 随 HEAD 进快照（不先验排除）')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/dyn.js')), true, '他侧新增非测试模块随 HEAD 进快照（不先验排除）')
      assert.match(readFileSync(join(vi.snapshotRoot, 'src/loader.js'), 'utf8'), /LOADER_VERSION = 2/, '他侧既有文件修改按 HEAD 生效')
      const r = spawnSync(process.execPath, ['--test', 'test/loader.test.mjs'], { cwd: vi.snapshotRoot, encoding: 'utf8', timeout: 60000 })
      assert.equal(r.status, 0, `运行时配置依赖应可被读取:\n${r.stdout}\n${r.stderr}`)
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('HEAD 主干：他侧既有文件修改与重命名删除按 HEAD 语义进入快照', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/old-name.js': 'export const z = 1\n',
    'src/to-delete.js': 'export const dead = 1\n',
    'src/keep.js': 'export const keep = 1\n',
  })
  try {
    write(repo.root, 'src/own.js', 'export const own = 1\n')
    commitAll(repo.root, 'feat: own file (chg-ren task-01)')
    // 他侧：重命名 old-name → new-name；删除 to-delete；修改 keep
    git(repo.root, ['mv', 'src/old-name.js', 'src/new-name.js'])
    git(repo.root, ['rm', '-q', 'src/to-delete.js'])
    write(repo.root, 'src/keep.js', 'export const keep = 2\n')
    commitAll(repo.root, 'refactor: foreign rename delete modify (other-change task-01)')

    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/own.js'], changeName: 'chg-ren',
    })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/new-name.js')), true, '重命名目标按 HEAD 存在')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/old-name.js')), false, '重命名旧名按 HEAD 不存在')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/to-delete.js')), false, '他侧删除按 HEAD 生效')
      assert.match(readFileSync(join(vi.snapshotRoot, 'src/keep.js'), 'utf8'), /keep = 2/, '他侧既有文件修改按 HEAD 生效')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/own.js')), true)
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('HEAD 主干：无 own 提交（worktree-only）以 HEAD 为基过滤 own hunk，他侧已提交改同文件不触发 unseparable', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/shared.js': 'l1\nl2\nl3\nl4\nl5\nl6\n',
  })
  try {
    // 他侧已提交修改同文件（HEAD 与 base 不同）
    write(repo.root, 'src/shared.js', 'l1\nl2\nl3\nl4\nl5\nl6-foreign-committed\n')
    commitAll(repo.root, 'chore: foreign committed change (other-change task-01)')
    // own 工作区改动（无 own 提交）：改 l1
    write(repo.root, 'src/shared.js', 'l1-own\nl2\nl3\nl4\nl5\nl6-foreign-committed\n')
    const hashes = diffHunkHashesFromHead(repo.root, 'src/shared.js')
    assert.equal(hashes.length, 1, 'own 工作区相对 HEAD 一个 hunk')
    const ownership = {
      files: [{ path: 'src/shared.js', attribution: 'own', hunks: [{ side: 'unstaged', attribution: 'own', anchorOwnership: ['own'], patchHash: hashes[0] }] }],
    }
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/shared.js'], changeName: 'chg-wo', ownership,
    })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.deepEqual(vi.unseparableFiles, [], '对 HEAD 切 hunk（与 ownership patchHash 同基准）不应 unseparable')
      const c = readFileSync(join(vi.snapshotRoot, 'src/shared.js'), 'utf8')
      assert.match(c, /l1-own/, 'own 工作区 hunk 叠加成功')
      assert.match(c, /l6-foreign-committed/, '他侧已提交修改保留在 HEAD 底版')
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('ownership 缺失或 ambiguous 的已跟踪工作区改动 fail-closed 返回 D；untracked own 新文件仍按声明面进快照', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/tracked.js': 'export const t = 1\n',
  })
  try {
    write(repo.root, 'src/tracked.js', 'export const t = 2\n')
    // (1) ownership 缺失 + 已跟踪文件工作区有差异 → fail-closed D（禁止整文件拷贝带入无法归属的改动）
    const d1 = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/tracked.js'], changeName: null })
    assert.equal(d1.ok, false)
    assert.equal(d1.kind, 'D')
    assert.ok(d1.reasons.join('').includes('无法判定工作区改动的归属'))
    // (2) ambiguous → D
    const amb = { files: [{ path: 'src/tracked.js', attribution: 'ambiguous', hunks: [] }] }
    const d2 = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/tracked.js'], changeName: null, ownership: amb })
    assert.equal(d2.ok, false)
    assert.equal(d2.kind, 'D')
    // (3) untracked own 新文件（声明面、HEAD 无该路径）仍可进快照
    write(repo.root, 'src/new-own.js', 'export const n = 1\n')
    const vi = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/new-own.js'], changeName: null, ownership: null })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.equal(readFileSync(join(vi.snapshotRoot, 'src/new-own.js'), 'utf8'), 'export const n = 1\n')
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('基线-only 对照树：files 为空仍构建基线树（不套 HEAD 主干、不含 base 后的提交）', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/base.js': 'export const v = 1\n',
  })
  try {
    write(repo.root, 'src/base.js', 'export const v = 2\n')
    write(repo.root, 'src/extra.js', 'export const e = 1\n')
    commitAll(repo.root, 'feat: own change (chg-baseline task-01)')
    write(repo.root, 'src/extra.js', 'export const e = 2\n')
    commitAll(repo.root, 'feat: foreign change (other-change task-01)')

    const vi = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: [], changeName: 'chg-baseline' })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.equal(vi.snapshotMode, 'baseline-only')
      assert.equal(readFileSync(join(vi.snapshotRoot, 'src/base.js'), 'utf8'), 'export const v = 1\n', '基线树内容为 base 版本（不是 HEAD）')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/extra.js')), false, 'base 后新增文件不进基线-only 对照树')
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('revert-own 对照：own 触及文件回 base 版、own 新增删除，他侧 HEAD 内容保持', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/lib.js': "export const lib = 'base'\n",
  })
  try {
    // own 提交：改 lib.js 为 own 版 + 新增 own-new.js
    write(repo.root, 'src/lib.js', "export const lib = 'own'\n")
    write(repo.root, 'src/own-new.js', 'export const ownNew = 1\n')
    commitAll(repo.root, 'feat: own lib (chg-ro task-01)')
    // 他侧提交：再改 lib.js（HEAD 最终 = own+foreign）+ 新增 foreign-new.js
    write(repo.root, 'src/lib.js', "export const lib = 'own+foreign'\n")
    write(repo.root, 'src/foreign-new.js', 'export const foreignNew = 1\n')
    commitAll(repo.root, 'feat: foreign edits lib (other-change task-01)')

    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/lib.js', 'src/own-new.js'], changeName: 'chg-ro', revertOwn: true,
    })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.equal(vi.snapshotMode, 'revert-own')
      assert.equal(readFileSync(join(vi.snapshotRoot, 'src/lib.js'), 'utf8'), "export const lib = 'base'\n", 'own 触及文件回 base 版')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/own-new.js')), false, 'own 新增文件被移除')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/foreign-new.js')), true, '他侧 HEAD 内容保持')
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('指纹完整性：own 文件不变但 HEAD 树或依赖内容变化使 manifestSha 变化，snapshotMode 与闭包入摘要', () => {
  const repo = makeRepo({ 'package.json': JSON.stringify({ type: 'module' }), 'src/dep.js': 'export const dep = 1\n' })
  try {
    write(repo.root, 'src/own.js', 'export const own = 1\n')
    const vi1 = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/own.js'], changeName: 'chg-fp' })
    try {
      assert.equal(vi1.ok, true, JSON.stringify(vi1.reasons || vi1))
      assert.equal(vi1.inputManifest.snapshotMode, 'head-main')
      assert.ok(vi1.inputManifest.headTreeSha && vi1.inputManifest.headSha, 'manifest 含 headSha/headTreeSha')
      const sha1 = vi1.manifestSha
      assert.equal(typeof sha1, 'string')
      assert.equal(sha1.length, 64)
      // 他侧提交改动依赖文件（own 文件内容不变）→ HEAD tree sha 变 → manifestSha 必变
      write(repo.root, 'src/dep.js', 'export const dep = 2\n')
      commitAll(repo.root, 'chore: foreign dep change (other-change task-01)')
      const vi2 = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/own.js'], changeName: 'chg-fp' })
      try {
        assert.equal(vi2.ok, true, JSON.stringify(vi2.reasons || vi2))
        assert.notEqual(vi2.inputManifest.headTreeSha, vi1.inputManifest.headTreeSha, 'HEAD tree 摘要随他侧提交变化')
        assert.notEqual(vi2.manifestSha, sha1, 'own 文件不变但实际 HEAD 输入变化 → manifestSha 变化')
        // 同一输入状态重算确定性
        const vi3 = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/own.js'], changeName: 'chg-fp' })
        try { assert.equal(vi3.manifestSha, vi2.manifestSha, '同一输入重算 manifestSha 稳定') } finally { vi3.cleanup && vi3.cleanup() }
      } finally { vi2.cleanup && vi2.cleanup() }
    } finally { vi1.cleanup && vi1.cleanup() }
  } finally { cleanup(repo) }

  // 依赖闭包补回内容进摘要：own 文件不变，未跟踪依赖内容变化 → manifestSha 变化
  const repo2 = makeRepo({ 'package.json': JSON.stringify({ type: 'module' }) })
  try {
    write(repo2.root, 'src/own.js', "import { d } from './dep.js'\nexport const own = d\n")
    write(repo2.root, 'src/dep.js', 'export const d = 1\n')
    const a = createVerificationInput({ cwd: repo2.root, baselineCommit: repo2.base, files: ['src/own.js'], changeName: 'chg-fp2' })
    try {
      assert.equal(a.ok, true, JSON.stringify(a.reasons || a))
      assert.ok(a.inputManifest.closure.some((c) => c.path === 'src/dep.js'), '闭包补回文件入 manifest')
      write(repo2.root, 'src/dep.js', 'export const d = 2\n')
      const b = createVerificationInput({ cwd: repo2.root, baselineCommit: repo2.base, files: ['src/own.js'], changeName: 'chg-fp2' })
      try {
        assert.equal(b.ok, true, JSON.stringify(b.reasons || b))
        assert.notEqual(b.manifestSha, a.manifestSha, 'own 文件不变但依赖闭包内容变化 → manifestSha 变化')
        assert.notEqual(
          b.inputManifest.closure.find((c) => c.path === 'src/dep.js').sha256,
          a.inputManifest.closure.find((c) => c.path === 'src/dep.js').sha256,
        )
      } finally { b.cleanup && b.cleanup() }
    } finally { a.cleanup && a.cleanup() }
  } finally { cleanup(repo2) }
})

test('快照锚点一次固化：构建后主仓 HEAD/工作区变化不影响已建快照', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/lib.js': 'export const v = 1\n',
  })
  try {
    write(repo.root, 'src/lib.js', 'export const v = 2\n')
    const head1 = commitAll(repo.root, 'feat: own v2 (chg-anchor task-01)')
    const vi = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/lib.js'], changeName: 'chg-anchor' })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.equal(vi.inputManifest.headSha, head1, '锚点固化在构建入口 HEAD 提交')
      assert.match(readFileSync(join(vi.snapshotRoot, 'src/lib.js'), 'utf8'), /v = 2/)
      // 构建后：他侧再提交 + 工作区未提交改动（模拟并发写）→ 已建快照内容不变
      write(repo.root, 'src/lib.js', 'export const v = 9\n')
      const head2 = commitAll(repo.root, 'chore: foreign v9 after snapshot (other-change task-01)')
      assert.notEqual(head2, head1)
      write(repo.root, 'src/lib.js', 'export const v = 10\n')
      assert.match(readFileSync(join(vi.snapshotRoot, 'src/lib.js'), 'utf8'), /v = 2/, '已建快照保持锚点态，不受构建后 HEAD/工作区变化影响')
      // 新构建取新锚点
      const vi2 = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/lib.js'], changeName: 'chg-anchor' })
      try {
        assert.equal(vi2.ok, true, JSON.stringify(vi2.reasons || vi2))
        assert.match(readFileSync(join(vi2.snapshotRoot, 'src/lib.js'), 'utf8'), /v = 9/, '新快照锚定新 HEAD（工作区他侧脏改不进快照）')
        assert.notEqual(vi2.manifestSha, vi.manifestSha)
      } finally { vi2.cleanup && vi2.cleanup() }
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('依赖闭包范围：检查集合限于 own 面与测试种子可达（非全仓扫描）', () => {
  const files = { 'package.json': JSON.stringify({ type: 'module' }) }
  for (let i = 0; i < 40; i++) files[`src/unrelated-${i}.js`] = `export const u${i} = ${i}\n`
  files['src/dep.js'] = 'export const d = 1\n'
  const repo = makeRepo(files)
  try {
    write(repo.root, 'src/own.js', "import { d } from './dep.js'\nexport const own = d\n")
    const vi = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/own.js'], changeName: null })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      // 全仓 42+ 文件，但依赖闭包只从 own 面种子出发（own.js → dep.js），不扫全仓
      assert.ok(vi.dependencyClosure.checked <= 3, `checked=${vi.dependencyClosure.checked} 应限于闭包规模`)
      assert.ok((vi.dependencyClosure.copied || []).length <= 2)
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('HEAD 主干：真实 ownership 形态的 untracked 声明面新文件不被 hunk 分支吞掉（仍进快照）', () => {
  // 评审 P1 回归：真实 change-ownership 对 untracked 文件固定产出 side:'unstaged' hunk；
  // 旧实现先判 hasWorktreeHunks → overlay 内部 git diff HEAD 对 untracked 输出为空 → none 吞掉，
  // 导致声明面 own 新文件漏出快照（验证不覆盖 own 新交付）。
  const repo = makeRepo({ 'package.json': JSON.stringify({ type: 'module' }) })
  try {
    write(repo.root, 'src/new-own.js', "export const newOwn = 1\n")
    const ownership = {
      files: [{
        path: 'src/new-own.js', attribution: 'own',
        hunks: [{ side: 'unstaged', attribution: 'own', anchorOwnership: [], patchHash: sha256('+export const newOwn = 1') }],
      }],
    }
    const vi = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/new-own.js'], changeName: null, ownership })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.equal(readFileSync(join(vi.snapshotRoot, 'src/new-own.js'), 'utf8'), 'export const newOwn = 1\n', 'untracked 声明面新文件必须进快照（hunk 分支不吞）')
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('HEAD 主干：ownership hunk 归属未决（ambiguous）且工作区有差异 → fail-closed D', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/tracked.js': 'line1\nline2\nline3\n',
  })
  try {
    write(repo.root, 'src/tracked.js', 'line1-own?\nline2\nline3\n')
    const hashes = diffHunkHashesFromHead(repo.root, 'src/tracked.js')
    const ownership = {
      files: [{
        path: 'src/tracked.js', attribution: 'ambiguous',
        hunks: [{ side: 'unstaged', attribution: 'ambiguous', anchorOwnership: ['ambiguous'], patchHash: hashes[0] }],
      }],
    }
    const vi = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/tracked.js'], changeName: null, ownership })
    assert.equal(vi.ok, false, '归属未决 hunk 不得静默忽略保持 HEAD（假绿）')
    assert.equal(vi.kind, 'D')
    assert.ok(vi.reasons.join('').includes('无法判定工作区改动的归属'))
  } finally { cleanup(repo) }
})

test('revert-own 对照：own 新增模块不被依赖闭包从 HEAD 回写（他侧测试引用时报 D 不误判 C）', () => {
  const repo = makeRepo({ 'package.json': JSON.stringify({ type: 'module' }) })
  try {
    // own 提交新增模块
    write(repo.root, 'src/own-mod.js', 'export const ownMod = 1\n')
    commitAll(repo.root, 'feat: own module (chg-ro2 task-01)')
    // 他侧提交新增消费测试（import own 新增模块）
    write(repo.root, 'test/his.test.mjs', "import { ownMod } from '../src/own-mod.js'\nconsole.log(ownMod)\n")
    commitAll(repo.root, 'test: foreign test uses own module (other-change task-01)')

    // revert-own：own 新增模块被移除；依赖闭包不得从 HEAD/工作区把 own-mod.js 回写（否则对照仍复现 own 失败 → 误判 C）
    const ro = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/own-mod.js'], changeName: 'chg-ro2', revertOwn: true,
    })
    if (ro.ok) {
      assert.equal(existsSync(join(ro.snapshotRoot, 'src/own-mod.js')), false, 'revert-own 快照不得回写 own 新增模块')
      ro.cleanup && ro.cleanup()
    } else {
      // 保守方向：闭包对他侧测试引用已移除 own 模块无法解析 → fail-closed D（revert-own unavailable → classify 保持 A）
      assert.equal(ro.kind, 'D')
    }
  } finally { cleanup(repo) }
})

test('文件面过滤：declared=false 且无 own 证据的脏扫文件不进快照也不进返回 files 面（记 skippedForeignFiles）', () => {
  // P2 收口实测根因（2026-12-30-verify-snapshot-face-sync）：changedFilesSinceBaseline 的全工作区 status 脏扫
  // 会把并行会话未提交/untracked 文件带进 files 面；ownership 证据（declared/own 归属/own hunk）才属 own 面。
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/lib.js': 'export const a = 1\n',
  })
  try {
    // 他侧未提交脏改（tracked 修改）+ 他侧未跟踪测试文件
    write(repo.root, 'src/lib.js', 'export const a = 1\nexport const CHILD = 1\n')
    write(repo.root, 'test/foreign-wip.test.mjs', "import { CHILD } from '../src/lib.js'\nconsole.log(CHILD)\n")
    // 本变更 own 声明面 untracked 新文件
    write(repo.root, 'src/own-new.js', 'export const ownNew = 1\n')
    const ownership = {
      files: [
        { path: 'src/lib.js', attribution: 'ambiguous', declared: false,
          hunks: [{ side: 'unstaged', attribution: 'ambiguous', anchorOwnership: ['ambiguous'], patchHash: sha256('p1') }] },
        { path: 'test/foreign-wip.test.mjs', attribution: 'ambiguous', declared: false,
          hunks: [{ side: 'unstaged', attribution: 'ambiguous', anchorOwnership: [], patchHash: sha256('p2') }] },
        { path: 'src/own-new.js', attribution: 'ambiguous', declared: true,
          hunks: [{ side: 'unstaged', attribution: 'ambiguous', anchorOwnership: [], patchHash: sha256('p3') }] },
      ],
    }
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base,
      files: ['src/lib.js', 'test/foreign-wip.test.mjs', 'src/own-new.js'],
      changeName: null, ownership,
    })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.deepEqual(vi.files, ['src/own-new.js'], '返回 files 面只含过滤后的 own 面')
      assert.deepEqual(vi.skippedForeignFiles, ['src/lib.js', 'test/foreign-wip.test.mjs'], '非 own 脏扫文件记 skippedForeignFiles')
      assert.equal(existsSync(join(vi.snapshotRoot, 'test/foreign-wip.test.mjs')), false, '他侧 untracked 测试不进快照')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/own-new.js')), true, 'own 声明面 untracked 新文件仍进快照')
      assert.equal(readFileSync(join(vi.snapshotRoot, 'src/lib.js'), 'utf8'), 'export const a = 1\n', '他侧已跟踪脏改保持 HEAD 版（不再触发 ambiguous-hunk D）')
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('他侧 untracked 测试不被拷入快照；own 声明面 untracked 新文件仍进快照', () => {
  const repo = makeRepo({ 'package.json': JSON.stringify({ type: 'module' }) })
  try {
    write(repo.root, 'test/his-untracked.test.mjs', "import { nope } from '../src/missing.js'\nexport const x = nope\n")
    write(repo.root, 'src/own-new.js', 'export const ownNew = 1\n')
    const ownership = {
      files: [
        { path: 'test/his-untracked.test.mjs', attribution: 'ambiguous', declared: false, hunks: [] },
        { path: 'src/own-new.js', attribution: 'own', declared: true, hunks: [] },
      ],
    }
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base,
      files: ['test/his-untracked.test.mjs', 'src/own-new.js'], changeName: null, ownership,
    })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.deepEqual(vi.files, ['src/own-new.js'])
      assert.equal(existsSync(join(vi.snapshotRoot, 'test/his-untracked.test.mjs')), false, '他侧 untracked 测试不得拷贝进快照')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/own-new.js')), true, 'own 声明面 untracked 新文件仍进快照')
    } finally { vi.cleanup && vi.cleanup() }
    // ownership 缺失（旧/测试调用）→ 不过滤、untracked 声明面照旧拷贝（兼容）
    const vi2 = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/own-new.js'], changeName: null, ownership: null,
    })
    try {
      assert.equal(vi2.ok, true, JSON.stringify(vi2.reasons || vi2))
      assert.deepEqual(vi2.skippedForeignFiles, [])
      assert.equal(existsSync(join(vi2.snapshotRoot, 'src/own-new.js')), true)
    } finally { vi2.cleanup && vi2.cleanup() }
  } finally { cleanup(repo) }
})

test('HEAD 主干：freeze-dirty 时 ambiguous 工作区 hunk 按 own 叠加（非 freeze-dirty 仍 fail-closed D）', () => {
  // 2026-12-30-verify-freeze-dirty-hunk-own：--freeze-dirty 显式声明下，ownership 工作区 hunk 的
  // ambiguous（入口解析早于 freeze_dirty 记录，无 own 锚/claim）按 own 叠加；缺省仍 fail-closed D。
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/a.js': 'const a = 0\n',
  })
  try {
    write(repo.root, 'src/a.js', 'const a = 1\n')
    const hashes = diffHunkHashesFromHead(repo.root, 'src/a.js')
    const ownership = {
      files: [{ path: 'src/a.js', attribution: 'ambiguous', declared: true,
        hunks: [{ side: 'unstaged', attribution: 'ambiguous', anchorOwnership: ['ambiguous'], patchHash: hashes[0] }] }],
    }
    // 非 freeze-dirty：保持 P0-9 fail-closed D
    const d = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js'], changeName: null, ownership })
    assert.equal(d.ok, false, '非 freeze-dirty 下 ambiguous hunk 必须 fail-closed D')
    assert.equal(d.kind, 'D')
    // freeze-dirty 显式声明：ambiguous hunk 按 own 叠加进快照
    const vi = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js'], changeName: null, ownership, freezeDirty: true })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.equal(readFileSync(join(vi.snapshotRoot, 'src/a.js'), 'utf8'), 'const a = 1\n', 'ambiguous 工作区 hunk 按 own 叠加生效')
    } finally { vi.cleanup && vi.cleanup() }
  } finally { cleanup(repo) }
})

test('HEAD 主干：accept-dirty-gap 签收排除面保持 HEAD 内容、未签收 ambiguous 仍 fail-closed D', () => {
  // 2026-12-31-accept-dirty-gap-verify-isolation：--accept-dirty-gap 签收（或 flow-state 已签收面）的
  // dirty 缺口经 acceptedGapFiles 排除面传入——保持 HEAD（已提交）内容、不叠加未提交、不拷贝 untracked、
  // 不触发 ambiguous fail-closed D；未签收的 ambiguous 文件仍 D（排除面只认明确路径集，不一律放行）。
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/a.js': 'const a = 0\n',
    'src/b.js': 'const b = 0\n',
  })
  try {
    write(repo.root, 'src/a.js', 'const a = 1\n')
    write(repo.root, 'src/b.js', 'const b = 1\n')
    write(repo.root, 'src/new.js', 'const n = 1\n') // untracked 新文件（已签收面）
    const hashes = diffHunkHashesFromHead(repo.root, 'src/a.js')
    const ownership = {
      files: [
        { path: 'src/a.js', attribution: 'ambiguous', declared: true,
          hunks: [{ side: 'unstaged', attribution: 'ambiguous', anchorOwnership: ['ambiguous'], patchHash: hashes[0] }] },
        { path: 'src/b.js', attribution: 'ambiguous', declared: true,
          hunks: [{ side: 'unstaged', attribution: 'ambiguous', anchorOwnership: ['ambiguous'], patchHash: 'deadbeef' }] },
        { path: 'src/new.js', attribution: 'ambiguous', declared: true, hunks: [] },
      ],
    }
    // 未签收：保持既有 fail-closed D
    const d0 = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js'], changeName: null, ownership })
    assert.equal(d0.ok, false, '未签收 ambiguous 必须 fail-closed D')
    assert.equal(d0.kind, 'D')
    // 签收 src/a.js + src/new.js（排除面）：a 保持 HEAD 内容、untracked 新文件不拷入、不 D
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js', 'src/new.js'], changeName: null, ownership,
      acceptedGapFiles: ['src/a.js', 'src/new.js'],
    })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.equal(readFileSync(join(vi.snapshotRoot, 'src/a.js'), 'utf8'), 'const a = 0\n', '已签收排除面保持 HEAD 内容（不叠加未提交）')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/new.js')), false, '已签收 untracked 新文件不拷入快照')
    } finally { vi.cleanup && vi.cleanup() }
    // 只签收 src/a.js：src/b.js 仍未签收 ambiguous → 仍 D（不因传入集合放行全部 ambiguous）
    const d1 = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js', 'src/b.js'], changeName: null, ownership,
      acceptedGapFiles: ['src/a.js'],
    })
    assert.equal(d1.ok, false, '未签收的 ambiguous 文件 b.js 仍必须 fail-closed D')
    assert.ok((d1.reasons || []).some((x) => String(x).includes('src/b.js')), `D 应点名未签收文件：${JSON.stringify(d1.reasons)}`)
  } finally { cleanup(repo) }
})
