/**
 * 2026-11-28-dirty-gate-deliverable-scope：dirty 门按 design 交付面收窄。
 *
 * 背景：平台会话用户（.sillyspec 可 gitignore、无源码仅 CLI）反馈「必须提交才能归档」。
 * 取证：交付纪律文案单一路径（另测：tick-loop-nudge ③）+ dirty 门过宽（本文件）。
 *
 * 锁定（FR-01~05）：
 *   FR-01 共享主仓面外 dirty → 不阻断（dirtyWarned 空，面外归 dirtyOutsideFace）
 *   FR-02 共享主仓面内 dirty → 仍阻断（dirtyWarned 非空）
 *   FR-03 declaredPaths 缺省/空 → 逐字原行为（fail-closed）
 *   FR-04 exclusive（--freeze-dirty / worktree）行为不变（dirtyAdded 全量）
 *   FR-05 三选一顺序（源码断言，两处镜像）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const { collectFreezeFiles } = await import('../src/flow-parity.js')

const tmpRoots = []
function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'dgscope-'))
  tmpRoots.push(cwd)
  const run = (args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim()
  run(['init', '-q']); run(['config', 'user.email', 't@t']); run(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.gitignore'), '.sillyspec/.runtime/\n')
  mkdirSync(join(cwd, 'src'), { recursive: true })
  writeFileSync(join(cwd, 'src', 'committed.js'), 'x\n')
  run(['add', '.']); run(['commit', '-q', '-m', 'base'])
  return cwd
}
const specBase = (cwd) => join(cwd, '.sillyspec')
test.after(() => { for (const t of tmpRoots) rmSync(t, { recursive: true, force: true }) })

test('FR-01 面外 dirty 不进 dirtyWarned，归 dirtyOutsideFace（不阻断面）', () => {
  const cwd = makeRepo()
  writeFileSync(join(cwd, 'docs-note.md'), 'local work\n') // 面外未提交
  const r = collectFreezeFiles({
    cwd, specBase: specBase(cwd), change: '2026-11-28-x',
    committed: [], exclusive: false,
    declaredPaths: ['src/committed.js'],
  })
  assert.equal(r.dirtyWarned.length, 0, '面外不阻断')
  assert.deepEqual(r.dirtyOutsideFace, ['docs-note.md'], '面外单独披露')
})

test('FR-01 面外 + 面内混合：只有面内进 dirtyWarned', () => {
  const cwd = makeRepo()
  writeFileSync(join(cwd, 'docs-note.md'), 'local\n')
  writeFileSync(join(cwd, 'src', 'committed.js'), 'changed\n') // 面内未提交
  const r = collectFreezeFiles({
    cwd, specBase: specBase(cwd), change: '2026-11-28-x',
    committed: [], exclusive: false,
    declaredPaths: ['src/committed.js'],
  })
  assert.deepEqual(r.dirtyWarned, ['src/committed.js'], '面内照拦')
  assert.deepEqual(r.dirtyOutsideFace, ['docs-note.md'], '面外披露')
})

test('FR-02 面内 dirty → dirtyWarned 非空（硬阻断面不变）', () => {
  const cwd = makeRepo()
  writeFileSync(join(cwd, 'src', 'committed.js'), 'changed\n')
  const r = collectFreezeFiles({
    cwd, specBase: specBase(cwd), change: '2026-11-28-x',
    committed: [], exclusive: false,
    declaredPaths: ['src/committed.js'],
  })
  assert.deepEqual(r.dirtyWarned, ['src/committed.js'])
  assert.deepEqual(r.dirtyOutsideFace, [])
})

test('FR-03 declaredPaths 缺省/空 → 逐字原行为（全部进 dirtyWarned，fail-closed）', () => {
  const cwd = makeRepo()
  writeFileSync(join(cwd, 'docs-note.md'), 'local\n')
  for (const declaredPaths of [undefined, []]) {
    const r = collectFreezeFiles({
      cwd, specBase: specBase(cwd), change: '2026-11-28-x',
      committed: [], exclusive: false, ...(declaredPaths === undefined ? {} : { declaredPaths }),
    })
    assert.deepEqual(r.dirtyWarned, ['docs-note.md'], `declaredPaths=${JSON.stringify(declaredPaths)} 原行为`)
    assert.deepEqual(r.dirtyOutsideFace, [], '无收窄时无面外集合')
  }
})

test('FR-04 exclusive（--freeze-dirty 形态）行为逐字不变：dirty 全量入 dirtyAdded', () => {
  const cwd = makeRepo()
  writeFileSync(join(cwd, 'docs-note.md'), 'local\n')
  const r = collectFreezeFiles({
    cwd, specBase: specBase(cwd), change: '2026-11-28-x',
    committed: ['src/committed.js'], exclusive: true,
    declaredPaths: ['src/committed.js'],
  })
  assert.deepEqual(r.dirtyWarned, [], 'exclusive 无告警')
  assert.ok(r.dirtyAdded.includes('docs-note.md'), '面外也全量入冻（exclusive 语义）')
  assert.ok(r.files.includes('src/committed.js'), 'committed 照常并入')
})

test('FR-05 三选一顺序：两处提示均 --accept-dirty-gap 在前、提交在后', () => {
  const src = readFileSync(join(ROOT, 'src', 'flow.js'), 'utf8')
  const matches = [...src.matchAll(/① [^\n]*accept-dirty-gap[^\n]*\n[^\n]*② [^\n]*freeze-dirty[^\n]*\n[^\n]*③ [^\n]*git commit/g)]
  assert.ok(matches.length >= 2, `预检/权威两处镜像顺序（实际命中 ${matches.length}）`)
})
