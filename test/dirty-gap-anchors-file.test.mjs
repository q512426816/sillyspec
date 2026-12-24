/**
 * dirty 签收锚点外置（2026-12-24-dirty-gap-anchors-file）：
 * T01 写入摘要与独立文件在场 / 115 文件 ≤30KB；T02 经惰性加载后三元覆盖判定不弱化；
 * T03 锚点文件缺失 / sha256 不符 → 回退文件级并留痕；T04 旧式内嵌与仅 files 记录零变化。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import yaml from 'js-yaml'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const co = await import(pathToFileURL(join(root, 'src', 'change-ownership.js')).href)
const fp = await import(pathToFileURL(join(root, 'src', 'flow-parity.js')).href)

const tmpRoots = []
function mk(prefix) { const d = mkdtempSync(join(tmpdir(), prefix)); tmpRoots.push(d); return d }
test.after(() => { for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })
function git(cwd, args) { const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim() }
const lines30 = () => Array.from({ length: 30 }, (_, i) => `l${i + 1}`)
const replaceLine = (lines, no, text) => { const out = [...lines]; out[no - 1] = text; return out }
const text = (lines) => lines.join('\n') + '\n'
const CHANGE = '2026-12-19-own-change'

function makeRepo(prefix) {
  const cwd = mk(prefix)
  git(cwd, ['init', '-q']); git(cwd, ['config', 'user.email', 't@t.local']); git(cwd, ['config', 'user.name', 't']); git(cwd, ['config', 'commit.gpgsign', 'false']); git(cwd, ['config', 'core.autocrlf', 'false'])
  mkdirSync(join(cwd, 'src'))
  writeFileSync(join(cwd, 'src', 'a.js'), text(lines30()))
  git(cwd, ['add', '.']); git(cwd, ['commit', '-q', '-m', 'base'])
  const base = git(cwd, ['rev-parse', 'HEAD'])
  const specBase = join(cwd, '.sillyspec')
  const dir = join(specBase, 'changes', CHANGE)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'flow-state.yaml'), `tier: execute\nbaseline_commit: ${base}\n`)
  writeFileSync(join(dir, 'design.md'), `# 设计\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 修改 | src/a.js | 测试声明 |\n`)
  return { cwd, specBase, dir, base }
}

/** 捕获 console.warn。 */
function withWarnSpy(fn) { const calls = []; const orig = console.warn; console.warn = (...a) => calls.push(a.join(' ')); try { fn() } finally { console.warn = orig } return calls }

test('T01：writeAcceptedGapAnchors——锚点落独立文件、flow-state 记录只含摘要、115 文件 × 50 锚点 yaml 序列化 ≤30KB', async () => {
  const r = makeRepo('dga-t01-')
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines30(), 3, 'x')))
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const anchors = co.workingHunkAnchors(snap, 'src/a.js')
  assert.ok(anchors.length > 0, '前置：工作区 hunk 有锚点')
  const rec = fp.writeAcceptedGapAnchors({ changeDir: r.dir, change: CHANGE, files: ['src/a.js'], hunks: { 'src/a.js': anchors }, by: 's1', at: '2026-12-24T00:00:00.000Z' })
  assert.equal(existsSync(join(r.dir, 'dirty-gap-anchors.json')), true, '锚点文件落变更目录')
  const obj = JSON.parse(readFileSync(join(r.dir, 'dirty-gap-anchors.json'), 'utf8'))
  assert.equal(obj.schemaVersion, 1)
  assert.deepEqual(obj.files, ['src/a.js'])
  assert.deepEqual(obj.hunks['src/a.js'], anchors, '锚点逐字落文件')
  assert.equal('hunks' in rec, false, 'flow-state 记录不内嵌 hunks')
  assert.equal(rec.anchors_file, 'dirty-gap-anchors.json')
  assert.match(rec.anchors_sha256, /^[0-9a-f]{64}$/)
  assert.deepEqual(rec.summary, { files: 1, hunks_files: 1, anchors: anchors.length })
  assert.deepEqual(rec.files, ['src/a.js'])
  assert.equal(rec.by, 's1'); assert.equal(rec.at, '2026-12-24T00:00:00.000Z')
  // sha256 与文件内容一致（可被 withAcceptedGapHunks 校验）
  const { createHash } = await import('node:crypto')
  assert.equal(createHash('sha256').update(readFileSync(join(r.dir, 'dirty-gap-anchors.json'), 'utf8')).digest('hex'), rec.anchors_sha256)
  // 115 文件 × 50 锚点：flow-state 摘要 ≤30KB；旧式内嵌则远超
  const files = Array.from({ length: 115 }, (_, i) => `frontend/src/components/changes/detail/__tests__/case-${i}.test.tsx`)
  const synth = Object.fromEntries(files.map((f) => [f, Array.from({ length: 50 }, (_, k) => ({ contentKey: `${f}#k${k}#${'c'.repeat(40)}`, contextKey: `${f}#ctx${k}#${'x'.repeat(40)}`, lineNo: k + 1, change: 'added' }))]))
  const big = fp.writeAcceptedGapAnchors({ changeDir: r.dir, change: CHANGE, files, hunks: synth, by: 's1' })
  const yamlSize = yaml.dump({ accept_dirty_gap: big }, { lineWidth: 120 }).length
  assert.ok(yamlSize <= 30 * 1024, `摘要 yaml 应 ≤30KB（实际 ${yamlSize}）`)
  const legacySize = yaml.dump({ accept_dirty_gap: { at: big.at, files, by: 's1', hunks: synth } }, { lineWidth: 120 }).length
  assert.ok(legacySize > 10 * yamlSize && legacySize > 500 * 1024, `前置：旧式内嵌同数据 ${legacySize} 字节（远超摘要）`)
  assert.equal(big.summary.anchors, 115 * 50)
  assert.ok(statSync(join(r.dir, 'dirty-gap-anchors.json')).size > 500 * 1024, '完整锚点确实落在独立文件')
})

test('T02：withAcceptedGapHunks——经加载后 acceptedGapCovers 三元覆盖不弱化（同位置免拦 / 新增 hunk 与异位重现进缺口）', async () => {
  const r = makeRepo('dga-t02-')
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines30(), 3, 'x')))
  const snap1 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const rec = fp.writeAcceptedGapAnchors({ changeDir: r.dir, change: CHANGE, files: ['src/a.js'], hunks: { 'src/a.js': co.workingHunkAnchors(snap1, 'src/a.js') }, by: 's1' })
  const loaded = fp.withAcceptedGapHunks(rec, r.dir)
  assert.ok(loaded.hunks && Array.isArray(loaded.hunks['src/a.js']), '加载后带 hunks')
  assert.equal(rec.hunks, undefined, '原记录不被修改（返回副本）')
  assert.equal(fp.acceptedGapCovers(loaded, 'src/a.js', snap1), true, '同位置同内容 → 已签收免拦')
  // 新增 hunk（第 20 行）→ 未覆盖
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(replaceLine(lines30(), 3, 'x'), 20, 'y')))
  const snap2 = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(fp.acceptedGapCovers(fp.withAcceptedGapHunks(rec, r.dir), 'src/a.js', snap2), false, '新增 hunk → 重新进缺口（三元语义未弱化）')
  // 异位重现（contentKey/contextKey 相同、lineNo 不同）→ 未覆盖
  const lines = lines30(); lines[1] = 'dup'; lines[16] = 'dup'; lines[15] = lines[0]; lines[17] = lines[2]
  git(r.cwd, ['checkout', '--', 'src/a.js'])
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(lines)); git(r.cwd, ['add', '--', 'src/a.js']); git(r.cwd, ['commit', '-q', '-m', 'dup layout'])
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines, 2, 'x')))
  const snapA = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const recB = fp.writeAcceptedGapAnchors({ changeDir: r.dir, change: CHANGE, files: ['src/a.js'], hunks: { 'src/a.js': co.workingHunkAnchors(snapA, 'src/a.js') }, by: 's1' })
  git(r.cwd, ['checkout', '--', 'src/a.js'])
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines, 17, 'x')))
  const snapB = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  assert.equal(fp.acceptedGapCovers(fp.withAcceptedGapHunks(recB, r.dir), 'src/a.js', snapB), false, '异位重现 → 未覆盖')
})

test('T03：锚点文件缺失 / sha256 不符 → 回退文件级判定并 console.warn 留痕', async () => {
  const r = makeRepo('dga-t03-')
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(replaceLine(lines30(), 3, 'x'), 20, 'y')))
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const rec = fp.writeAcceptedGapAnchors({ changeDir: r.dir, change: CHANGE, files: ['src/a.js'], hunks: { 'src/a.js': co.workingHunkAnchors(snap, 'src/a.js') }, by: 's1' })
  // 缺失 → 回退原记录（无 hunks）→ 文件级 files.includes → true；warn 一行
  rmSync(join(r.dir, 'dirty-gap-anchors.json'))
  let warns = []
  let loaded
  warns = withWarnSpy(() => { loaded = fp.withAcceptedGapHunks(rec, r.dir) })
  assert.equal(loaded, rec, '缺失：原样返回')
  assert.equal(warns.length, 1); assert.match(warns[0], /dirty-gap-anchors\.json.*不可用|不可用.*文件级/)
  assert.equal(fp.acceptedGapCovers(loaded, 'src/a.js', snap), true, '回退旧式文件级判定')
  // sha256 不符（文件被改）→ 回退 + warn
  writeFileSync(join(r.dir, 'dirty-gap-anchors.json'), JSON.stringify({ schemaVersion: 1, hunks: { 'src/a.js': [] } }))
  warns = withWarnSpy(() => { loaded = fp.withAcceptedGapHunks(rec, r.dir) })
  assert.equal(loaded, rec, 'sha 不符：原样返回')
  assert.equal(warns.length, 1); assert.match(warns[0], /sha256/)
  // 损坏 JSON（但 sha 恰符——重算 sha 后写入 record 模拟错配）→ 回退 + warn
  writeFileSync(join(r.dir, 'dirty-gap-anchors.json'), '{ not json')
  const { createHash } = await import('node:crypto')
  const badSha = createHash('sha256').update('{ not json').digest('hex')
  warns = withWarnSpy(() => { loaded = fp.withAcceptedGapHunks({ ...rec, anchors_sha256: badSha }, r.dir) })
  assert.equal(loaded.hunks, undefined, '损坏：回退无 hunks')
  assert.equal(warns.length, 1)
})

test('T04：旧式内嵌 hunks 与仅 files 记录零变化——不读锚点文件', async () => {
  const r = makeRepo('dga-t04-')
  writeFileSync(join(r.cwd, 'src', 'a.js'), text(replaceLine(lines30(), 3, 'x')))
  const snap = await co.resolveChangeOwnership({ cwd: r.cwd, specBase: r.specBase, change: CHANGE })
  const legacy = { at: 't', files: ['src/a.js'], hunks: { 'src/a.js': co.workingHunkAnchors(snap, 'src/a.js') } }
  // 变更目录放一个损坏的锚点文件：旧式记录必须不读它
  writeFileSync(join(r.dir, 'dirty-gap-anchors.json'), '{ corrupt')
  let warns = []
  let out
  warns = withWarnSpy(() => { out = fp.withAcceptedGapHunks(legacy, r.dir) })
  assert.equal(out, legacy, '内嵌 hunks：原样返回')
  assert.deepEqual(warns, [], '不读文件不告警')
  assert.equal(fp.acceptedGapCovers(out, 'src/a.js', snap), true)
  const filesOnly = { at: 't', files: ['src/a.js'] }
  warns = withWarnSpy(() => { out = fp.withAcceptedGapHunks(filesOnly, r.dir) })
  assert.equal(out, filesOnly, '仅 files：原样返回')
  assert.deepEqual(warns, [])
  assert.equal(fp.acceptedGapCovers(out, 'src/a.js', snap), true, '仅 files 文件级判定（向后兼容）')
  assert.equal(fp.withAcceptedGapHunks(null, r.dir), null)
  assert.equal(fp.withAcceptedGapHunks({ anchors_file: 'dirty-gap-anchors.json' }, null).hunks, undefined, '无 changeDir 不加载')
})
