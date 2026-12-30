import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, unlinkSync, symlinkSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import {
  detectDependencyLayout, createVerificationInput, computeVerificationFingerprint,
  compareVerificationFingerprints, runControlCommand,
} from '../src/run/verify-input.js'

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
  const root = mkdtempSync(join(tmpdir(), 'ss-vi-repo-'))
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

function diffHunkHashes(cwd, base, file) {
  const out = git(cwd, ['diff', '-U0', '--no-color', '--no-renames', base, '--', file])
  const lines = out.split('\n')
  const blocks = []
  let cur = null
  for (const l of lines) {
    if (l.startsWith('@@')) { cur = [l]; blocks.push(cur) } else if (cur) cur.push(l)
  }
  for (const b of blocks) while (b.length > 1 && b[b.length - 1] === '') b.pop()
  return blocks.map((b) => sha256(b.slice(1).filter((l) => l.startsWith('-') || l.startsWith('+')).join('\n')))
}

test('detectDependencyLayout + createVerificationInput：flat junction 可解析依赖', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module', dependencies: { pkg: '1.0.0' } }),
    '.gitignore': 'node_modules/\n',
    'src/a.js': 'export const a = 1\n',
  })
  try {
    write(repo.root, 'node_modules/pkg/package.json', JSON.stringify({ name: 'pkg', version: '1.0.0', main: 'index.js' }))
    write(repo.root, 'node_modules/pkg/index.js', 'module.exports = 1\n')
    const layout = detectDependencyLayout(repo.root)
    assert.equal(layout.kind, 'flat')
    assert.equal(layout.envDirs[0].rel, 'node_modules')
    write(repo.root, 'src/a.js', 'export const a = 2\n')
    // 2026-12-30-verify-snapshot-semantics-v2：已跟踪文件的工作区改动必须有归属证据（ownership），
    // 否则新语义 fail-closed 归 D；此处以 own hunk 标注该改动属于本变更。
    const hashes = diffHunkHashes(repo.root, repo.base, 'src/a.js')
    const ownership = {
      files: [{ path: 'src/a.js', attribution: 'own', hunks: [{ side: 'unstaged', attribution: 'own', anchorOwnership: ['own'], patchHash: hashes[0] }] }],
    }
    const vi = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js'], ownership })
    assert.equal(vi.ok, true)
    assert.equal(vi.layout, 'flat')
    assert.equal(readFileSync(join(vi.snapshotRoot, 'src/a.js'), 'utf8'), 'export const a = 2\n')
    assert.ok(existsSync(join(vi.snapshotRoot, 'node_modules/pkg/index.js')))
    vi.cleanup()
    assert.equal(existsSync(vi.snapshotRoot), false)
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('detectDependencyLayout + createVerificationInput：pnpm 符号链接存储走 link-farm 且冒烟通过', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module', dependencies: { pkg: '1.0.0' } }),
    '.gitignore': 'node_modules/\n',
    'src/a.js': 'export const a = 1\n',
  })
  try {
    // 模拟 pnpm 符号链接 store：node_modules/pkg → .pnpm/pkg@1.0.0/node_modules/pkg
    const realPkg = join(repo.root, 'node_modules/.pnpm/pkg@1.0.0/node_modules/pkg')
    mkdirSync(realPkg, { recursive: true })
    writeFileSync(join(realPkg, 'package.json'), JSON.stringify({ name: 'pkg', version: '1.0.0', main: 'index.js' }))
    writeFileSync(join(realPkg, 'index.js'), 'module.exports = 1\n')
    mkdirSync(join(repo.root, 'node_modules'), { recursive: true })
    symlinkSync(realPkg, join(repo.root, 'node_modules/pkg'), 'junction')
    const layout = detectDependencyLayout(repo.root)
    assert.equal(layout.kind, 'symlink-store')
    const vi = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js'] })
    assert.equal(vi.ok, true)
    assert.equal(vi.layout, 'symlink-store')
    assert.ok(existsSync(join(vi.snapshotRoot, 'node_modules/pkg/index.js')))
    vi.cleanup()
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('createVerificationInput：依赖缺失/非法基线归 D（环境异常）不静默回退', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module', dependencies: { 'missing-pkg': '1.0.0' } }),
    'src/a.js': 'export const a = 1\n',
  })
  try {
    const vi = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js'] })
    assert.equal(vi.ok, false)
    assert.equal(vi.kind, 'D')
    assert.ok(vi.reasons.join('').includes('依赖解析'))
    const bad = createVerificationInput({ cwd: repo.root, baselineCommit: 'not-a-sha', files: ['src/a.js'] })
    assert.equal(bad.ok, false)
    assert.equal(bad.kind, 'D')
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('createVerificationInput：workspace 子包 node_modules 也按真实布局链接', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    '.gitignore': 'node_modules/\n',
    'src/a.js': 'export const a = 1\n',
  })
  try {
    write(repo.root, 'packages/app/node_modules/subpkg/package.json', JSON.stringify({ name: 'subpkg', version: '1.0.0' }))
    write(repo.root, 'packages/app/node_modules/subpkg/index.js', 'module.exports = 1\n')
    const layout = detectDependencyLayout(repo.root)
    assert.ok(layout.envDirs.some((d) => d.rel === 'packages/app/node_modules'))
    const vi = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/a.js'] })
    assert.equal(vi.ok, true)
    assert.ok(existsSync(join(vi.snapshotRoot, 'packages/app/node_modules/subpkg/index.js')))
    vi.cleanup()
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('createVerificationInput：基线+own 交付隔离——他侧提交/脏文件不进快照，同一文件仅 own hunk 生效', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/shared.js': 'l1\nl2\nl3\nl4\nl5\nl6\nl7\nl8\nl9\nl10\n',
    'src/toBeDeleted.js': 'delete me\n',
  })
  try {
    // 并行会话在基线之后提交已完成/未完成实现
    write(repo.root, 'src/foreign-committed.js', 'export const foreign = true\n')
    git(repo.root, ['add', 'src/foreign-committed.js'])
    git(repo.root, ['commit', '-q', '-m', 'foreign commit after baseline'])
    // 并行会话未提交脏文件（语法错误）
    write(repo.root, 'src/foreign-dirty.js', 'export const broken = (\n')
    // 本变更：同文件 hunk1（own）+ 他侧 hunk2（foreign）并行编辑
    write(repo.root, 'src/shared.js', 'l1\nl2-own\nl3\nl4\nl5-foreign\nl6\nl7\nl8\nl9\nl10\n')
    write(repo.root, 'src/own-new.js', 'export const ownNew = true\n')
    unlinkSync(join(repo.root, 'src/toBeDeleted.js'))

    const hashes = diffHunkHashes(repo.root, repo.base, 'src/shared.js')
    assert.equal(hashes.length, 2, '同文件两个分离 hunk')
    const ownership = {
      files: [
        {
          path: 'src/shared.js',
          hunks: [
            { side: 'unstaged', attribution: 'own', anchorOwnership: ['own'], patchHash: hashes[0] },
            { side: 'unstaged', attribution: 'foreign', anchorOwnership: ['foreign'], patchHash: hashes[1] },
          ],
        },
        // 2026-12-30-verify-snapshot-semantics-v2：文件级归属证据（真实 ownership 降级大文件形态）——
        // 无 hunk 时按文件级 attribution=own 走整文件拷贝/删除；缺此字段会被判「无归属证据」fail-closed
        { path: 'src/own-new.js', attribution: 'own', hunks: [] },
        { path: 'src/toBeDeleted.js', attribution: 'own', hunks: [] },
      ],
    }
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base,
      files: ['src/shared.js', 'src/own-new.js', 'src/toBeDeleted.js'], ownership,
    })
    assert.equal(vi.ok, true)
    assert.deepEqual(vi.unseparableFiles, [])
    const shared = readFileSync(join(vi.snapshotRoot, 'src/shared.js'), 'utf8')
    assert.ok(shared.includes('l2-own'), '本变更 own hunk 进入快照')
    assert.ok(!shared.includes('l5-foreign'), '他侧 foreign hunk 不进入快照')
    assert.ok(shared.includes('l5\n'), '他侧 hunk 保持基线内容')
    assert.equal(readFileSync(join(vi.snapshotRoot, 'src/own-new.js'), 'utf8'), 'export const ownNew = true\n')
    assert.equal(existsSync(join(vi.snapshotRoot, 'src/toBeDeleted.js')), false, '本变更删除生效')
    // 2026-12-30-verify-snapshot-semantics-v2 语义更新：快照主干改为 HEAD 最终态后，基线后他侧已提交
    // 文件随 HEAD 进入快照（旧断言为「不进验证面」，对应 v1 的排除/时间闭包语义，已废弃）；他侧半成品
    // 污染改由 revert-own 因果对照归属判定（失败时由 classifyVerifyFailure 判 C/A），不再靠先验排除。
    assert.equal(existsSync(join(vi.snapshotRoot, 'src/foreign-committed.js')), true, '基线后他侧已提交文件随 HEAD 进入快照（HEAD 最终态主干）')
    assert.equal(existsSync(join(vi.snapshotRoot, 'src/foreign-dirty.js')), false, '他侧未提交脏文件不进快照')
    vi.cleanup()
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('createVerificationInput：own 与他侧同 hunk 混合无法切分 → 保留基线并记 unseparable（不静默带入他侧行）', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/shared.js': 'a\nb\nc\n',
  })
  try {
    write(repo.root, 'src/shared.js', 'a-own\nb-foreign\nc\n')
    const hashes = diffHunkHashes(repo.root, repo.base, 'src/shared.js')
    const ownership = {
      files: [{ path: 'src/shared.js', hunks: [{ side: 'unstaged', attribution: 'ambiguous', anchorOwnership: ['own', 'foreign'], patchHash: hashes[0] }] }],
    }
    const vi = createVerificationInput({ cwd: repo.root, baselineCommit: repo.base, files: ['src/shared.js'], ownership })
    assert.equal(vi.ok, true)
    assert.ok(vi.unseparableFiles.includes('src/shared.js'))
    assert.equal(readFileSync(join(vi.snapshotRoot, 'src/shared.js'), 'utf8'), 'a\nb\nc\n', '混合文件保持基线版')
    vi.cleanup()
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('createVerificationInput：own 提交建立在并行会话已提交代码之上 → 可信基线=最早 own 提交父提交 + own 提交补丁', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/own.js': 'export const own = 1\n',
    'src/common.js': 'line1\nline2\nline3\n',
  })
  try {
    // 并行会话在基线后提交其交付（own 提交的父提交）
    write(repo.root, 'src/dep.js', 'export const dep = 1\n')
    write(repo.root, 'src/common.js', 'line1\nline2\nline3-foreign-committed\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'foreign parallel delivery'])
    const foreignHead = git(repo.root, ['rev-parse', 'HEAD']).trim()
    // 本变更提交（建立在并行会话已提交代码之上）
    write(repo.root, 'src/own.js', "import { dep } from './dep.js'\nexport const own = dep + 1\n")
    write(repo.root, 'src/common.js', 'line1\nline2-own\nline3-foreign-committed\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: own work (chg-own task-01)'])
    // 并行会话未提交脏改动落在 own 文件上（不得进入隔离输入）
    write(repo.root, 'src/own.js', "import { dep } from './dep.js'\nexport const own = dep + 1 // foreign dirty\n")
    write(repo.root, 'src/foreign-dirty.js', 'export const broken = (\n')
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/own.js', 'src/common.js'],
      changeName: 'chg-own', ownership: null,
    })
    assert.equal(vi.ok, true)
    assert.equal(vi.baselineCommit, foreignHead, '可信基线取最早 own 提交的父提交')
    assert.ok(existsSync(join(vi.snapshotRoot, 'src/dep.js')), '并行会话已提交依赖进入可信基线')
    const own = readFileSync(join(vi.snapshotRoot, 'src/own.js'), 'utf8')
    assert.ok(own.includes('dep + 1'))
    assert.ok(!own.includes('foreign dirty'), '并行会话未提交脏 hunk 不进隔离输入')
    assert.ok(readFileSync(join(vi.snapshotRoot, 'src/common.js'), 'utf8').includes('line2-own'))
    assert.equal(existsSync(join(vi.snapshotRoot, 'src/foreign-dirty.js')), false)
    vi.cleanup()
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('computeVerificationFingerprint / compareVerificationFingerprints：本变更变化失效，他侧变化不失效', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/own.js': 'export const own = 1\n',
    'src/other.js': 'export const other = 1\n',
  })
  try {
    const fp1 = computeVerificationFingerprint({ cwd: repo.root, files: ['src/own.js'], baselineCommit: repo.base, selection: { x: 1 } })
    // 他侧文件变化不影响本变更指纹
    write(repo.root, 'src/other.js', 'export const other = 2\n')
    const fpForeign = computeVerificationFingerprint({ cwd: repo.root, files: ['src/own.js'], baselineCommit: repo.base, selection: { x: 1 } })
    assert.equal(fpForeign.composite, fp1.composite)
    assert.equal(compareVerificationFingerprints(fp1, fpForeign).drifted, false)
    // 本变更自身文件内容变化 → 漂移
    write(repo.root, 'src/own.js', 'export const own = 2\n')
    const fp2 = computeVerificationFingerprint({ cwd: repo.root, files: ['src/own.js'], baselineCommit: repo.base, selection: { x: 1 } })
    const d = compareVerificationFingerprints(fp1, fp2)
    assert.equal(d.drifted, true)
    assert.ok(d.changed.includes('本变更文件内容'))
    // 主仓回退模式（includeGitState）下 HEAD 变化也判漂移
    const g1 = computeVerificationFingerprint({ cwd: repo.root, files: ['src/own.js'], baselineCommit: repo.base, includeGitState: true })
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'another commit'])
    const g2 = computeVerificationFingerprint({ cwd: repo.root, files: ['src/own.js'], baselineCommit: repo.base, includeGitState: true })
    const gd = compareVerificationFingerprints(g1, g2)
    assert.equal(gd.drifted, true)
    assert.ok(gd.changed.includes('HEAD'))
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('runControlCommand：返回 passed/failed 结构化输出', () => {
  const root = mkdtempSync(join(tmpdir(), 'ss-ctl-'))
  try {
    const ok = runControlCommand({ command: `${JSON.stringify(process.execPath)} -e "process.exit(0)"`, cwd: root })
    assert.equal(ok.status, 'passed')
    const bad = runControlCommand({ command: `${JSON.stringify(process.execPath)} -e "console.error('not ok 1 - boom'); process.exit(1)"`, cwd: root })
    assert.equal(bad.status, 'failed')
    assert.ok(bad.output.includes('not ok 1 - boom'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('createVerificationInput：own 提交之上仍有未提交 own hunk → 进入快照（他侧未提交 hunk 剔除）', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/own.js': 'line1\nline2\nline3\nline4\nline5\nline6\n',
  })
  try {
    // own 提交（已提交面）
    write(repo.root, 'src/own.js', 'line1-committed-own\nline2\nline3\nline4\nline5\nline6\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: own commit (chg-u task-01)'])
    // 未提交面：同文件 own hunk + 他侧 hunk（并行会话脏改）
    write(repo.root, 'src/own.js', 'line1-committed-own\nline2\nline3\nline4-own-dirty\nline5\nline6-foreign-dirty\n')
    const diffOut = git(repo.root, ['diff', '-U0', '--no-color', 'HEAD', '--', 'src/own.js'])
    const blocks = []
    let cur = null
    for (const l of diffOut.split('\n')) {
      if (l.startsWith('@@')) { cur = [l]; blocks.push(cur) } else if (cur) cur.push(l)
    }
    for (const b of blocks) while (b.length > 1 && b[b.length - 1] === '') b.pop()
    const hashes = blocks.map((b) => sha256(b.slice(1).filter((l) => l.startsWith('-') || l.startsWith('+')).join('\n')))
    assert.equal(hashes.length, 2, '同文件未提交 own/他侧两个 hunk')
    const ownership = {
      files: [{
        path: 'src/own.js',
        hunks: [
          { side: 'unstaged', attribution: 'own', anchorOwnership: ['own'], patchHash: hashes[0] },
          { side: 'unstaged', attribution: 'foreign', anchorOwnership: ['foreign'], patchHash: hashes[1] },
        ],
      }],
    }
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/own.js'], changeName: 'chg-u', ownership,
    })
    assert.equal(vi.ok, true)
    const content = readFileSync(join(vi.snapshotRoot, 'src/own.js'), 'utf8')
    assert.ok(content.includes('line1-committed-own'), 'own 提交面进入快照')
    assert.ok(content.includes('line4-own-dirty'), '未提交 own hunk 进入快照')
    assert.ok(!content.includes('line6-foreign-dirty'), '他侧未提交 hunk 不得进入快照')
    vi.cleanup()
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('own 文件本地依赖闭包：own import baseline 后他侧新增模块（含传递依赖）→ 快照包含且可执行', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/own.js': 'export const own = 1\n',
  })
  try {
    // own 提交先落盘（此时新依赖尚未存在，父提交=base）
    write(repo.root, 'src/own.js', "import { dep } from './newdep.js'\nexport const own = dep + 1\n")
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: own imports future dep (chg-dep task-01)'])
    // 他侧后提交 baseline 后新增模块 + 传递依赖
    write(repo.root, 'src/newdep.js', "import { deep } from './deep.js'\nexport const dep = deep + 1\n")
    write(repo.root, 'src/deep.js', 'export const deep = 1\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: foreign adds new module (other-change task-01)'])
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/own.js'], changeName: 'chg-dep',
    })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.ok(existsSync(join(vi.snapshotRoot, 'src/newdep.js')), 'baseline 后新增直接依赖进入快照')
      assert.ok(existsSync(join(vi.snapshotRoot, 'src/deep.js')), '传递依赖进入快照')
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', "import('./src/own.js').then(m=>console.log('VAL='+m.own))"], { cwd: vi.snapshotRoot, encoding: 'utf8' })
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /VAL=3/)
    } finally { vi.cleanup && vi.cleanup() }
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('own 文件本地依赖闭包：未跟踪在途新增依赖（HEAD 不存在）→ 按工作区补入并可 import', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/own.js': 'export const own = 1\n',
  })
  try {
    write(repo.root, 'src/own.js', "import { u } from './dep-untracked.js'\nexport const own = u\n")
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: own imports untracked dep (chg-dep2 task-01)'])
    // 未跟踪（HEAD 无）依赖 + 传递依赖
    write(repo.root, 'src/dep-untracked.js', "import { d } from './deep-untracked.js'\nexport const u = d + 1\n")
    write(repo.root, 'src/deep-untracked.js', 'export const d = 1\n')
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/own.js'], changeName: 'chg-dep2',
    })
    try {
      assert.equal(vi.ok, true, JSON.stringify(vi.reasons || vi))
      assert.ok(existsSync(join(vi.snapshotRoot, 'src/dep-untracked.js')))
      assert.ok(existsSync(join(vi.snapshotRoot, 'src/deep-untracked.js')))
      assert.ok((vi.dependencyClosure?.copied || []).includes('src/dep-untracked.js'))
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', "import('./src/own.js').then(m=>console.log('VAL='+m.own))"], { cwd: vi.snapshotRoot, encoding: 'utf8' })
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /VAL=2/)
    } finally { vi.cleanup && vi.cleanup() }
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('own 文件本地依赖闭包：依赖在任何来源都无法解析 → fail-closed 返回 D（不构造半成品快照）', () => {
  // 2026-12-30-verify-snapshot-semantics-v2：src/own.js 改为基线后新增的未跟踪文件（旧形态是改了已跟踪
  // 文件且无 ownership，新语义会先因「工作区改动归属不可判定」归 D，测不到依赖闭包 fail-closed 分支）。
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
  })
  try {
    write(repo.root, 'src/own.js', "import { nope } from './missing-local.js'\nexport const own = nope\n")
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/own.js'], changeName: null,
    })
    assert.equal(vi.ok, false)
    assert.equal(vi.kind, 'D')
    assert.ok(vi.reasons.join('').includes('本地依赖无法解析'))
    assert.ok(vi.reasons.join('').includes('./missing-local.js'))
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('own 提交最终态重建：own 与并行会话交错改同文件（上下文依赖他侧中间提交）不再 apply 冲突归 D', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/flow.js': 'import { a } from \'./a.js\'\nexport const flow = 1\n',
    'src/a.js': 'export const a = 1\n',
    'src/own-only.js': 'export const ownOnly = 1\n',
  })
  try {
    // own O1：改 flow.js + 新增 own-only
    write(repo.root, 'src/flow.js', "import { a } from './a.js'\nexport const flow = 2\nexport const ownOne = 1\n")
    write(repo.root, 'src/own-only.js', 'export const ownOnly = 2\n')
    write(repo.root, 'src/gone.js', 'delete later\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: own O1 (chg-interleave task-01)'])
    // 并行会话 F1：同文件 flow.js 中间改动（构成 O2 diff 上下文依赖）+ 新增他侧模块
    write(repo.root, 'src/flow.js', "import { a } from './a.js'\nimport { b } from './b.js'\nexport const flow = 3\nexport const ownOne = 1\n")
    write(repo.root, 'src/b.js', 'export const b = 1\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: foreign F1 (other-change task-01)'])
    // own O2：改 flow.js（diff 上下文含 F1 的 import b 行，逐提交 apply 到只含 O1 的快照必冲突）；删除 gone.js
    write(repo.root, 'src/flow.js', "import { a } from './a.js'\nimport { b } from './b.js'\nexport const flow = 4\nexport const ownOne = 1\n")
    git(repo.root, ['add', '-A'])
    git(repo.root, ['rm', '-q', 'src/gone.js'])
    git(repo.root, ['commit', '-q', '-m', 'fix: own O2 (chg-interleave task-02)'])
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/flow.js', 'src/own-only.js', 'src/gone.js'],
      changeName: 'chg-interleave',
    })
    try {
      assert.equal(vi.ok, true, `交错 own 提交不应 apply 冲突归 D：${JSON.stringify(vi.reasons || vi)}`)
      const flow = readFileSync(join(vi.snapshotRoot, 'src/flow.js'), 'utf8')
      assert.match(flow, /flow = 4/, 'own 最终提交版本物化')
      assert.match(flow, /import \{ b \} from '\.\/b\.js'/, 'own 最终提交树含其前置依赖行')
      assert.match(readFileSync(join(vi.snapshotRoot, 'src/own-only.js'), 'utf8'), /ownOnly = 2/, '较早 own 提交触及的文件保留最终态')
      assert.equal(existsSync(join(vi.snapshotRoot, 'src/gone.js')), false, 'own 删除文件不在快照')
    } finally { vi.cleanup && vi.cleanup() }
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('own 文件本地依赖闭包：TS NodeNext .js specifier 映射 .ts/.tsx 候选并优先于字面候选', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/own.ts': 'export const own = 1\n',
  })
  try {
    // own TS 源码按 NodeNext 习惯 import './b.js'（实际文件 .ts）
    write(repo.root, 'src/own.ts', "import { dep } from './b.js'\nexport const own = dep + 1\n")
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: own TS NodeNext import (chg-ts task-01)'])
    // baseline 后他侧新增 TS 模块（.js specifier + 传递依赖）并同时放同名 .js 字面文件
    write(repo.root, 'src/b.ts', "import { deep } from './sub/deep.js'\nexport const dep = deep + 1\n")
    write(repo.root, 'src/b.js', 'export const dep = 999\n')
    write(repo.root, 'src/sub/deep.ts', 'export const deep = 1\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: foreign adds TS modules (other-change task-01)'])
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/own.ts'], changeName: 'chg-ts',
    })
    try {
      assert.equal(vi.ok, true, `TS .js specifier 应映射到 TS 候选：${JSON.stringify(vi.reasons || vi)}`)
      const copiedPaths = (vi.dependencyClosure?.copied || []).map((c) => c.path)
      assert.ok(existsSync(join(vi.snapshotRoot, 'src/b.ts')), '映射候选 b.ts 进入快照')
      assert.ok(!copiedPaths.includes('src/b.js'), 'TS 映射优先于字面 .js 候选（不选 b.js）')
      assert.ok(existsSync(join(vi.snapshotRoot, 'src/sub/deep.ts')), '传递依赖的 .js specifier 也映射成功')
    } finally { vi.cleanup && vi.cleanup() }
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})

test('own 文件本地依赖闭包：TS .js specifier 字面 .js 文件存在时回退字面候选（.jsx 映射 .tsx）', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/own.js': 'export const own = 1\n',
    'src/comp.ts': 'export const comp = 1\n',
  })
  try {
    write(repo.root, 'src/own.js', "import { d } from './legacy.js'\nexport const own = d\n")
    write(repo.root, 'src/comp.ts', "import { v } from './view.jsx'\nexport const comp = v\n")
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: own mixed js/ts imports (chg-ts2 task-01)'])
    // 他侧新增：仅字面 .js 存在（无 legacy.ts）；view.jsx specifier 实际文件 view.tsx
    write(repo.root, 'src/legacy.js', 'export const d = 1\n')
    write(repo.root, 'src/view.tsx', 'export const v = 2\n')
    git(repo.root, ['add', '-A'])
    git(repo.root, ['commit', '-q', '-m', 'feat: foreign adds literal js and tsx (other-change task-01)'])
    const vi = createVerificationInput({
      cwd: repo.root, baselineCommit: repo.base, files: ['src/own.js', 'src/comp.ts'], changeName: 'chg-ts2',
    })
    try {
      assert.equal(vi.ok, true, `字面 .js 回退与 .jsx→.tsx 映射应可解析：${JSON.stringify(vi.reasons || vi)}`)
      assert.ok(existsSync(join(vi.snapshotRoot, 'src/legacy.js')), '.js 字面候选回退成功')
      assert.ok(existsSync(join(vi.snapshotRoot, 'src/view.tsx')), '.jsx specifier 映射到 .tsx')
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', "import('./src/own.js').then(m=>console.log('VAL='+m.own))"], { cwd: vi.snapshotRoot, encoding: 'utf8' })
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /VAL=1/)
    } finally { vi.cleanup && vi.cleanup() }
  } finally {
    rmSync(repo.root, { recursive: true, force: true })
  }
})
