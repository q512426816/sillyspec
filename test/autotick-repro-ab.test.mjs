/**
 * 2026-12-15-autotick-change-attribution — 修复前复现（先红后绿的第一步）。
 *
 * 用真实临时 git 仓复现 delivery-boundary-review D-013@v1 的 A/B 案例：
 * A=2026-12-14-runtime-capability-facts 的两笔提交（同号 task × 文件交叠）不得代勾
 * B=2026-12-14-delivery-boundary-review 的 task-02/03。只用修复前已存在的导出
 * （autoTickTasksFromCommitSubjects），断言「不误勾」——修复前必红。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { autoTickTasksFromCommitSubjects } from '../src/run/complete.js'

const tmpRoots = []
function mk(p) { const d = mkdtempSync(join(tmpdir(), p)); tmpRoots.push(d); return d }
test.after(() => { for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })
const git = (cwd, args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
const commit = (proj, msg, body = null) => {
  const a = ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', msg]
  if (body) a.push('-m', body)
  git(proj, a)
  return git(proj, ['rev-parse', 'HEAD'])
}

const A = '2026-12-14-runtime-capability-facts'
const B = '2026-12-14-delivery-boundary-review'

async function fixture() {
  const proj = mk('atk-ab-')
  git(proj, ['init', '-q', '-b', 'main'])
  git(proj, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(proj, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(proj, 'base.txt'), 'base\n')
  git(proj, ['add', '.'])
  git(proj, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'])
  const base = git(proj, ['rev-parse', 'HEAD'])
  const specBase = join(proj, '.sillyspec')
  const changeDir = join(specBase, 'changes', B)
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'flow-state.yaml'), `tier: thin\nbaseline_commit: ${base}\n`)
  writeFileSync(join(changeDir, 'tasks.md'),
    '- [ ] task-01: 复用 repos 解析提供同源诊断\n- [ ] task-02: 交付边界模块索引\n- [ ] task-03: 双入口注入与回归\n')
  writeFileSync(join(changeDir, 'tasks', 'task-02.md'),
    '---\ntask: task-02\nallowed_paths:\n  - docs/sillyspec/modules/_module-map.yaml\n---\n')
  writeFileSync(join(changeDir, 'tasks', 'task-03.md'),
    '---\ntask: task-03\nallowed_paths:\n  - src/run/prompt.js\n  - src/run/stage.js\n  - src/stages/brainstorm.js\n---\n')
  // A 包两笔提交（镜像 72e75804 / 5d6001ff 的 subject 形态与触及面）
  mkdirSync(join(proj, 'docs/sillyspec/modules'), { recursive: true })
  writeFileSync(join(proj, 'docs/sillyspec/modules/_module-map.yaml'), 'modules: []\n')
  git(proj, ['add', '.'])
  const shaA2 = commit(proj, `feat(stages): 复用 repos 解析提供同源诊断并保持 Map 兼容 (${A} task-02)`)
  mkdirSync(join(proj, 'src/run'), { recursive: true })
  mkdirSync(join(proj, 'src/stages'), { recursive: true })
  for (const f of ['src/run/prompt.js', 'src/run/stage.js', 'src/stages/brainstorm.js']) writeFileSync(join(proj, f), 'export {}\n')
  git(proj, ['add', '.'])
  const shaA3 = commit(proj, `feat(entries): brainstorm 与 flow 双入口注入运行时能力事实并补真实 CLI 回归 (${A} task-03)`)
  return { proj, specBase, changeName: B, changeDir, base, shaA2, shaA3 }
}

test('复现①：B 全未勾起点——A 的两笔提交不得代勾 B task-02/03', async () => {
  const f = await fixture()
  const out = await autoTickTasksFromCommitSubjects({ changeName: f.changeName, cwd: f.proj, specBase: f.specBase, platformOpts: {} })
  const md = readFileSync(join(f.changeDir, 'tasks.md'), 'utf8')
  assert.ok(!/^- \[x\] task-02/m.test(md), `task-02 不得被 A 提交 ${f.shaA2.slice(0, 8)} 代勾\n${md}`)
  assert.ok(!/^- \[x\] task-03/m.test(md), `task-03 不得被 A 提交 ${f.shaA3.slice(0, 8)} 代勾\n${md}`)
  assert.equal(out.ticked, 0, 'ticked=0')
})

test('复现②：B 已完成 task-01/02 起点——A task-03 提交不得代勾 B task-03', async () => {
  const f = await fixture()
  writeFileSync(join(f.changeDir, 'tasks.md'),
    '- [x] task-01: 复用 repos 解析提供同源诊断\n- [x] task-02: 交付边界模块索引\n- [ ] task-03: 双入口注入与回归\n')
  const out = await autoTickTasksFromCommitSubjects({ changeName: f.changeName, cwd: f.proj, specBase: f.specBase, platformOpts: {} })
  const md = readFileSync(join(f.changeDir, 'tasks.md'), 'utf8')
  assert.ok(/^- \[ \] task-03/m.test(md), `task-03 不得被 A 提交 ${f.shaA3.slice(0, 8)} 代勾\n${md}`)
  assert.equal(out.ticked, 0, 'ticked=0')
})
