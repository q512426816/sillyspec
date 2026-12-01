/**
 * 坑 execute-runs-orphan-review-false-check 回归（2026-11-23 实证，2026-11-24 处置）：
 *   ① 主防线锚定现状核：execute-runs 顶层遗物结构性不可达（reviewPath 恒含 runId 段）
 *      + marker 缺失 fail-closed（无 runId 文件 → no-op 不勾任何任务）；
 *   ② 纵深防御：review.json 变更归属戳——change 字段与当前变更不符 → 拒用不勾；
 *      存量件无字段 → 放行（向后兼容）；匹配 → 正常勾选。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

const ROOT = dirname(fileURLToPath(import.meta.url))
const { autoCheckPlanFromReviews } = await import(pathToFileURL(join(ROOT, '..', 'src', 'run', 'complete.js')).href)

const tmpRoots = []
function fx() { const d = mkdtempSync(join(tmpdir(), 'acs-')); tmpRoots.push(d); return d }
test.after?.(() => { for (const t of tmpRoots) rmSync(t, { recursive: true, force: true }) })

const RUN_ID = 'exec-2026-11-24-090000'

function fixture({ reviewChange } = {}) {
  const cwd = fx()
  const run = (a) => execFileSync('git', ['-C', cwd, ...a], { stdio: 'pipe'})
  run(['init', '-q', '-b', 'main']); run(['config', 'user.email', 't@t']); run(['config', 'user.name', 't'])
  writeFileSync(join(cwd, 'base.txt'), 'b\n'); run(['add', '.']); run(['commit', '-q', '-m', 'base'])
  const specBase = join(cwd, '.sillyspec')
  const cn = '2026-11-24-stamp-x'
  const changeDir = join(specBase, 'changes', cn)
  mkdirSync(changeDir, { recursive: true })
  writeFileSync(join(changeDir, 'tasks.md'), '- [ ] task-01: a\n- [ ] task-02: b\n', 'utf8')
  const runtimeRoot = join(specBase, '.runtime')
  return { cwd, specBase, cn, changeDir, runtimeRoot, reviewChange }
}

function writeMarker(f) {
  mkdirSync(join(f.runtimeRoot, 'state'), { recursive: true })
  writeFileSync(join(f.runtimeRoot, 'state', `current-execute-run-id-${f.cn}`), RUN_ID, 'utf8')
}

function writeReview(f, taskNum, changeField) {
  const dir = join(f.runtimeRoot, 'execute-runs', RUN_ID, 'tasks', `task-${taskNum}`)
  mkdirSync(dir, { recursive: true })
  const review = {
    schemaVersion: 1, task: `task-${taskNum}`,
    base: 'a'.repeat(40), head: 'a'.repeat(40), changedFiles: [],
    specVerdict: 'pass', qualityVerdict: 'pass', reviewerNotes: 't', requiredEvidence: [],
  }
  if (changeField !== undefined) review.change = changeField
  writeFileSync(join(dir, 'review.json'), JSON.stringify(review), 'utf8')
}

test('① marker 缺失 → fail-closed no-op：顶层遗物即便存在也不勾（主防线锚定现状核）', async () => {
  const f = fixture()
  // 不写 marker；遗物放 execute-runs 顶层（坑实证形态：历史遗物在 run 目录之外）
  const orphan = join(f.runtimeRoot, 'execute-runs', 'task-01')
  mkdirSync(orphan, { recursive: true })
  writeFileSync(join(orphan, 'review.json'), JSON.stringify({
    schemaVersion: 1, task: 'task-01', base: 'a'.repeat(40), head: 'a'.repeat(40),
    changedFiles: [], specVerdict: 'pass', qualityVerdict: 'pass', reviewerNotes: 'old', requiredEvidence: [],
  }), 'utf8')
  const r = await autoCheckPlanFromReviews({ stageName: 'execute', changeName: f.cn, cwd: f.cwd, platformOpts: {} })
  assert.equal(r.autoChecked, false, 'marker 缺失 → 不自动勾选任何任务')
  assert.ok(readFileSync(join(f.changeDir, 'tasks.md'), 'utf8').includes('- [ ] task-01'), 'tasks.md 保持未勾')
})

test('② change 戳不匹配 → 拒用不勾（遗物/复用 runId 混入在字段面不可认领）', async () => {
  const f = fixture()
  writeMarker(f)
  writeReview(f, '01', '2026-09-20-knowledge-hits') // 他变更归属戳
  writeReview(f, '02', f.cn) // 匹配 → 正常勾
  const r = await autoCheckPlanFromReviews({ stageName: 'execute', changeName: f.cn, cwd: f.cwd, platformOpts: {} })
  assert.ok(r.autoChecked, 'task-02 匹配戳正常勾选')
  const md = readFileSync(join(f.changeDir, 'tasks.md'), 'utf8')
  assert.ok(md.includes('- [ ] task-01'), 'task-01 归属不符保持未勾')
  assert.ok(md.includes('- [x] task-02'), 'task-02 已勾')
})

test('③ 存量件无 change 字段 → 放行（向后兼容）', async () => {
  const f = fixture()
  writeMarker(f)
  writeReview(f, '01') // 无字段
  const r = await autoCheckPlanFromReviews({ stageName: 'execute', changeName: f.cn, cwd: f.cwd, platformOpts: {} })
  assert.ok(r.autoChecked, '无字段存量件照常勾选')
  assert.ok(readFileSync(join(f.changeDir, 'tasks.md'), 'utf8').includes('- [x] task-01'), 'task-01 已勾')
})

test('④ 非 execute 阶段 / 无 changeName → no-op（既有语义零回归）', async () => {
  const f = fixture()
  writeMarker(f)
  writeReview(f, '01')
  const r = await autoCheckPlanFromReviews({ stageName: 'verify', changeName: f.cn, cwd: f.cwd, platformOpts: {} })
  assert.equal(r.autoChecked, false, '非 execute 阶段 no-op')
})
