/**
 * 2026-12-18-master-worktree-delivery-routing task-03：classifyChangeScale 规模分类单测（真实 git 仓）。
 * 覆盖：零依据全 unclassified（D-002@v2）/ 属性 / 配置 glob / supplyFiles / 二进制与未跟踪恒 unclassified /
 * .sillyspec 排除 / --no-renames / 目录缺失空面 / 四类 files 之和 = files。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { classifyChangeScale } from '../src/worktree-delivery-routing.js'

function gitStrict(cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} -> ${r.status}\n${r.stderr}`)
  return r.stdout.trim()
}
const cleanup = (d) => { try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows */ } }

function repo() {
  const cwd = mkdtempSync(join(tmpdir(), 'scale-'))
  gitStrict(cwd, ['init', '-q', '-b', 'main']); gitStrict(cwd, ['config', 'user.email', 'u@t.local']); gitStrict(cwd, ['config', 'user.name', 'u']); gitStrict(cwd, ['config', 'commit.gpgsign', 'false']); gitStrict(cwd, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/\n'); writeFileSync(join(cwd, 'app.js'), 'a\nb\n')
  gitStrict(cwd, ['add', '.']); gitStrict(cwd, ['commit', '-q', '-m', 'init'])
  return { cwd, base: gitStrict(cwd, ['rev-parse', 'HEAD']) }
}
const lines = (n, start = 1) => Array.from({ length: n }, (_, i) => `line${start + i}`).join('\n') + '\n'
const stage = (r, files) => gitStrict(r.cwd, ['add', '--', ...files])
const sum = (s) => s.test.files + s.generated.files + s.other.files + s.unclassified.files

test('零依据：无属性/无配置/无 supplyFiles → 非二进制全归 unclassified，sources=[none]，四类之和=files，行数为 numstat 求和', () => {
  const r = repo(); try {
    writeFileSync(join(r.cwd, 'app.js'), 'a\nb\nc\n')            // +1
    writeFileSync(join(r.cwd, 'src.txt'), lines(10))               // +10 新文件
    mkdirSync(join(r.cwd, '.sillyspec'), { recursive: true }); writeFileSync(join(r.cwd, '.sillyspec', 'notes.md'), 'x') // .sillyspec/ 排除
    stage(r, ['app.js', 'src.txt'])
    const s = classifyChangeScale({ worktreePath: r.cwd, diffBase: r.base })
    assert.equal(s.files, 2); assert.equal(sum(s), 2)
    assert.equal(s.additions, 11); assert.equal(s.deletions, 0)
    assert.equal(s.other.files, 0)
    assert.equal(s.unclassified.files, 2); assert.equal(s.unclassified.additions, 11)
    assert.deepEqual(s.sources, ['none'])
  } finally { cleanup(r.cwd) }
})

test('.gitattributes 属性：sillyspec-test → test、linguist-generated → generated，未命中文本归 other，sources 含 attributes', () => {
  const r = repo(); try {
    mkdirSync(join(r.cwd, 'test')); writeFileSync(join(r.cwd, 'test', 'a.test.js'), lines(5))
    writeFileSync(join(r.cwd, 'openapi.json'), lines(20))
    writeFileSync(join(r.cwd, 'app.js'), 'a\nb\nc\n')
    writeFileSync(join(r.cwd, '.gitattributes'), 'test/** sillyspec-test\nopenapi.json linguist-generated\n')
    stage(r, ['app.js', 'test/a.test.js', 'openapi.json', '.gitattributes'])
    const s = classifyChangeScale({ worktreePath: r.cwd, diffBase: r.base })
    assert.equal(s.test.files, 1); assert.equal(s.test.additions, 5)
    assert.equal(s.generated.files, 1); assert.equal(s.generated.additions, 20)
    assert.equal(s.other.files, 2, 'app.js 与 .gitattributes 本身未被命中归 other'); assert.equal(s.other.additions, 3, 'app.js +1、.gitattributes +2')
    assert.equal(s.unclassified.files, 0); assert.equal(sum(s), s.files)
    assert.ok(s.sources.includes('attributes'))
  } finally { cleanup(r.cwd) }
})

test('配置 glob：scalePolicy.testPatterns / generatedPatterns 命中归类，sources 含 config；精确路径与 ** 多层均可', () => {
  const r = repo(); try {
    mkdirSync(join(r.cwd, 'test', 'deep'), { recursive: true }); writeFileSync(join(r.cwd, 'test', 'deep', 'x.spec.js'), lines(3))
    mkdirSync(join(r.cwd, 'gen')); writeFileSync(join(r.cwd, 'gen', 'openapi.json'), lines(7))
    writeFileSync(join(r.cwd, 'app.js'), 'a\nb\nc\n')
    stage(r, ['app.js', 'test/deep/x.spec.js', 'gen/openapi.json'])
    const s = classifyChangeScale({ worktreePath: r.cwd, diffBase: r.base, scalePolicy: { testPatterns: ['test/**'], generatedPatterns: ['gen/openapi.json'] } })
    assert.equal(s.test.files, 1); assert.equal(s.generated.files, 1); assert.equal(s.generated.additions, 7)
    assert.equal(s.other.files, 1, '仅 app.js 未命中'); assert.equal(s.unclassified.files, 0)
    assert.ok(s.sources.includes('config')); assert.ok(!s.sources.includes('none'))
  } finally { cleanup(r.cwd) }
})

test('meta.supplyFiles → generated，sources 含 supplyFiles；仅 supplyFiles 在场时其余文本归 other', () => {
  const r = repo(); try {
    writeFileSync(join(r.cwd, 'build-id.ts'), 'export const id = "x"\n')
    writeFileSync(join(r.cwd, 'app.js'), 'a\nb\nc\n')
    stage(r, ['build-id.ts', 'app.js'])
    const s = classifyChangeScale({ worktreePath: r.cwd, diffBase: r.base, meta: { supplyFiles: ['build-id.ts'] } })
    assert.equal(s.generated.files, 1); assert.equal(s.other.files, 1); assert.equal(s.unclassified.files, 0)
    assert.ok(s.sources.includes('supplyFiles'))
  } finally { cleanup(r.cwd) }
})

test('二进制（numstat -\\t-）与未跟踪文件恒 unclassified：计 files 不计行数；有依据时亦不归 other', () => {
  const r = repo(); try {
    writeFileSync(join(r.cwd, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]))
    mkdirSync(join(r.cwd, 'test'), { recursive: true }); writeFileSync(join(r.cwd, 'test', 'a.test.js'), lines(4))
    gitStrict(r.cwd, ['add', '--', 'logo.png', 'test/a.test.js'])
    writeFileSync(join(r.cwd, 'draft.md'), lines(9))   // 未跟踪（不 add）
    const s = classifyChangeScale({ worktreePath: r.cwd, diffBase: r.base, scalePolicy: { testPatterns: ['test/**'] } })
    assert.equal(s.files, 3, '二进制 + 测试 + 未跟踪')
    assert.equal(s.unclassified.files, 2, '二进制与未跟踪')
    assert.equal(s.unclassified.additions, 0, '二进制与未跟踪不计行数')
    assert.equal(s.test.files, 1); assert.equal(s.test.additions, 4)
    assert.equal(sum(s), s.files)
  } finally { cleanup(r.cwd) }
})

test('--no-renames：重命名表现为 D+A 两文件均计数（与 hasUnappliedChanges 的 name-only 口径一致）', () => {
  const r = repo(); try {
    gitStrict(r.cwd, ['mv', 'app.js', 'lib.js']); writeFileSync(join(r.cwd, 'lib.js'), 'a\nb\nc\n')
    const s = classifyChangeScale({ worktreePath: r.cwd, diffBase: r.base })
    assert.equal(s.files, 2); assert.equal(s.additions, 3); assert.equal(s.deletions, 2)
  } finally { cleanup(r.cwd) }
})

test('worktreePath 不存在或缺 diffBase → 空面 sources=[none]（不抛错）', () => {
  assert.deepEqual(classifyChangeScale({ worktreePath: 'Z:/__nope__', diffBase: 'x' }).sources, ['none'])
  assert.equal(classifyChangeScale({}).files, 0)
})
