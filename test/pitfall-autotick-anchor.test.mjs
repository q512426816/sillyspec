/**
 * 2026-10-15-pitfall-batch-clearance FR-08 — full-autopilot 代勾实现事实锚
 *
 * 坑 wt-commit-auto-tick-unimplemented-tasks（消费仓 Wave1/2 两次实证）：task-01 的 wt-commit
 * 正文提及 task-02/03/04 → 全被机器代勾 [x]，批量完成判定与续跑跳过双失真。
 * 锁死契约：代勾证据 = 提交 subject 行的 task-NN token ×（卡面在场时）提交触及面与
 * allowed_paths 交叠；正文散文提及不勾；subject 在场但触及面零交叠不勾（无锚不勾）。
 *
 * 2026-12-15-autotick-change-attribution 依法修订（FR-07；依据 FR-01~04/08/09——delivery-boundary-
 * review D-013@v1：无变更名的 subject token 曾把 A 包提交算成 B 包证据）：提交改为带变更名的
 * 结构化配对标记 `(<变更名> task-NN)`（task tick 回显模板既有形态），fixture 加 flow-state
 * baseline_commit 作窗口锚（禁止「最近 N 笔」窗口）。三条断言语义不变（c1 勾 / c2 不勾 /
 * c3 零交叠不勾），不削弱——反而更严：无变更名的同形态提交现在一律不勾（见
 * autotick-change-attribution「归属不明」用例）。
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
const git = (cwd, args, opts = {}) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', ...opts })
const commit = (proj, subject, body = null) => {
  const a = ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', subject]
  if (body) a.push('-m', body)
  git(proj, a)
}

async function fixture(prefix, changeName) {
  const proj = mk('atk-')
  git(proj, ['init', '-q', '-b', 'main'])
  git(proj, ['config', 'core.autocrlf', 'false'])
  writeFileSync(join(proj, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(proj, 'base.txt'), 'base\n')
  git(proj, ['add', '.'])
  git(proj, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'])
  const base = git(proj, ['rev-parse', 'HEAD']).trim()
  const specBase = join(proj, '.sillyspec')
  const changeDir = join(specBase, 'changes', changeName)
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  // 窗口锚（flow-state baseline_commit）：代勾窗口 = baseline..HEAD，不再「最近 20 笔」
  writeFileSync(join(changeDir, 'flow-state.yaml'), `tier: thin\nbaseline_commit: ${base}\n`)
  writeFileSync(join(changeDir, 'tasks.md'), '- [ ] task-01: a\n- [ ] task-02: b\n- [ ] task-03: c\n')
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'), '---\ntask: task-01\nallowed_paths:\n  - src/a.js\n---\n')
  writeFileSync(join(changeDir, 'tasks', 'task-02.md'), '---\ntask: task-02\nallowed_paths:\n  - src/b.js\n---\n')
  writeFileSync(join(changeDir, 'tasks', 'task-03.md'), '---\ntask: task-03\nallowed_paths:\n  - src/c.js\n---\n')
  return { proj, specBase, changeName }
}

test('FR-08：正文散文提及不勾；配对 token × allowed_paths 交叠才勾；零交叠不勾', async () => {
  const cn = '2026-10-15-atk-x'
  const f = await fixture('atk-main-', cn)
  // c1：subject 配对标记含 task-01 且触及 src/a.js（卡面声明面）→ 应勾
  mkdirSync(join(f.proj, 'src'), { recursive: true })
  writeFileSync(join(f.proj, 'src', 'a.js'), 'a\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `feat: impl a (${cn} task-01)`)
  // c2：subject 不含 task 号，正文提及 task-02/03 —— 修复前 %B 全文提 token 会误勾
  writeFileSync(join(f.proj, 'docs.md'), 'doc\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `chore: docs (${cn})`, '说明：后续 (task-02)(task-03) 待实现')
  // c3：subject 配对 task-03 但触及面与 task-03 卡 allowed_paths（src/c.js）零交叠 → 无锚不勾
  writeFileSync(join(f.proj, 'docs2.md'), 'doc2\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `chore: stray touch (${cn} task-03)`)

  const out = await autoTickTasksFromCommitSubjects({ changeName: f.changeName, cwd: f.proj, specBase: f.specBase, platformOpts: {} })
  const md = readFileSync(join(f.specBase, 'changes', f.changeName, 'tasks.md'), 'utf8')
  assert.ok(/^- \[x\] task-01/m.test(md), `task-01 被代勾（配对 token × allowed_paths 交叠）\n${md}`)
  assert.ok(/^- \[ \] task-02/m.test(md), `task-02 不被代勾（正文散文提及非证据）\n${md}`)
  assert.ok(/^- \[ \] task-03/m.test(md), `task-03 不被代勾（触及面与声明面零交叠）\n${md}`)
  assert.equal(out.ticked, 1, 'ticked=1')
  assert.equal(out.skippedNoAnchor, 1, 'skippedNoAnchor=1（task-03 零交叠留痕）')
})

test('FR-08：无卡面时退化为仅配对 token（合法兜底不误伤）', async () => {
  const cn = '2026-10-15-atk-y'
  const f = await fixture('atk-nocard-', cn)
  mkdirSync(join(f.proj, 'src'), { recursive: true })
  writeFileSync(join(f.proj, 'src', 'b.js'), 'b\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `feat: impl b (${cn} task-02)`)
  // 移除卡面（无 allowed_paths 可依）→ 配对 token 即锚
  rmSync(join(f.specBase, 'changes', f.changeName, 'tasks'), { recursive: true, force: true })
  const out = await autoTickTasksFromCommitSubjects({ changeName: f.changeName, cwd: f.proj, specBase: f.specBase, platformOpts: {} })
  const md = readFileSync(join(f.specBase, 'changes', f.changeName, 'tasks.md'), 'utf8')
  assert.ok(/^- \[x\] task-02/m.test(md), '无卡面：配对 token 退化锚生效')
  assert.ok(/^- \[ \] task-01/m.test(md), '无提交证据的 task 不动')
  assert.equal(out.ticked, 1, 'ticked=1')
})
