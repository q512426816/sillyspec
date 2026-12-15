/**
 * 2026-12-15-autotick-change-attribution — 自动勾选跨变更提交归属（FR-01~06/08/09）。
 *
 * 缺陷（delivery-boundary-review D-013@v1）：execute autoTick / flow autopilot 代勾只按提交
 * task-NN token（× allowed_paths 交叠）勾选，不核验提交所属变更、token 所属变更；execute 侧还以
 * 「最近 20 笔」为窗口并跨提交拼凑文件集。A 包提交 72e75804/5d6001ff 误勾 B 包 task-02/03。
 *
 * 契约：
 *   - 提交级归属 = foreign-declared isOwnByFacts 三值（partitionCommitsByOwnership 切分）；
 *   - 任务级归属 = pairTaskTokensToChange 配对（括号段内变更名精确等于本变更 ∧ token；无名段须
 *     单目录触及；散文段外 token 不计）；
 *   - execute 代勾：只认 own × 配对 token × 同笔提交文件交叠；窗口=基线锚（reopenHead > meta >
 *     flow-state），已 reopen 锚失效不降级，无锚不扫；
 *   - 哨兵：提交证据同配对口径，review 通道补足，无变更名旧语义。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { autoTickTasksFromCommitSubjects } from '../src/run/complete.js'
import { partitionCommitsByOwnership, parseCommitLog, parseChangeNamesFromSubject, changesDirPrefixFor } from '../src/foreign-declared.js'
import { pairTaskTokensToChange, detectFakeCheckCompletion } from '../src/sentinel-assertions.js'

const tmpRoots = []
function mk(p) { const d = mkdtempSync(join(tmpdir(), p)); tmpRoots.push(d); return d }
test.after(() => { for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })
const git = (cwd, args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
let _touchSeq = 0
function commit(proj, subject, body = null) {
  // 每笔提交保证有改动（无改动时落一个占位文件），防 "nothing to commit"；只 add 占位文件——
  // 不用 add . （会把 .sillyspec/ 等目录面卷入，污染目录归属用例的文件集语义）
  const _touch = `touch-${++_touchSeq}.txt`
  writeFileSync(join(proj, _touch), 'x\n')
  git(proj, ['add', '--', _touch])
  const a = ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', subject]
  if (body) a.push('-m', body)
  git(proj, a)
  return git(proj, ['rev-parse', 'HEAD'])
}
const write = (p, s) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, s) }
/** 拦截 console.log/warn 收集输出（autoTick 诊断断言用）。 */
async function capture(fn) {
  const lines = []
  const oLog = console.log, oWarn = console.warn
  console.log = (...a) => lines.push(a.join(' '))
  console.warn = (...a) => lines.push(a.join(' '))
  try { return { r: await fn(), lines } } finally { console.log = oLog; console.warn = oWarn }
}

const A = '2026-12-14-runtime-capability-facts'
const B = '2026-12-14-delivery-boundary-review'

/**
 * 真实临时 git 仓 + 变更目录。anchor: 'flow-state'（默认，写 baseline_commit）| 'none' | 'meta'。
 * gitignoreSpec=true 时 .sillyspec/ 被忽略（目录归属不可用——与消费仓常见形态一致）。
 */
async function fixture(prefix, changeName = B, { anchor = 'flow-state', gitignoreSpec = true, tasks = null, cards = {} } = {}) {
  const proj = mk(prefix)
  git(proj, ['init', '-q', '-b', 'main'])
  git(proj, ['config', 'core.autocrlf', 'false'])
  if (gitignoreSpec) writeFileSync(join(proj, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(proj, 'base.txt'), 'base\n')
  git(proj, ['add', '.'])
  git(proj, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'])
  const base = git(proj, ['rev-parse', 'HEAD'])
  const specBase = join(proj, '.sillyspec')
  const changeDir = join(specBase, 'changes', changeName)
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks.md'), tasks || '- [ ] task-01: a\n- [ ] task-02: b\n- [ ] task-03: c\n- [ ] task-04: d\n')
  for (const [nn, paths] of Object.entries(cards)) {
    writeFileSync(join(changeDir, 'tasks', `task-${nn}.md`), `---\ntask: task-${nn}\nallowed_paths:\n${paths.map((p) => `  - ${p}`).join('\n')}\n---\n`)
  }
  if (anchor === 'flow-state') writeFileSync(join(changeDir, 'flow-state.yaml'), `tier: thin\nbaseline_commit: ${base}\n`)
  if (anchor === 'meta') {
    mkdirSync(join(specBase, '.runtime', 'worktrees', changeName), { recursive: true })
    writeFileSync(join(specBase, '.runtime', 'worktrees', changeName, 'meta.json'), JSON.stringify({ mode: 'in-place-fallback', baseHash: base }))
  }
  return { proj, specBase, changeName, changeDir, base }
}
const readTasks = (f) => readFileSync(join(f.changeDir, 'tasks.md'), 'utf8')
const tick = (f, progress = null) => autoTickTasksFromCommitSubjects({ changeName: f.changeName, cwd: f.proj, specBase: f.specBase, platformOpts: {}, progress })
const PREFIX = '.sillyspec/changes/'

// ───────────────────────── 纯函数：提交级归属切分 ─────────────────────────
test('FR-01 partitionCommitsByOwnership：own（点名本变更/单目录触及）、foreign（点名他变更/纯裸/触及他目录）、ambiguous（无名 token 无目录）', () => {
  const commits = parseCommitLog([
    `\x00${'a'.repeat(40)}\x1ft\x1ft@t\x1ffeat: x (${B} task-01)\x1f\x1e\nsrc/a.js`,
    `\x00${'b'.repeat(40)}\x1ft\x1ft@t\x1ffeat: y (${A} task-01)\x1f\x1e\nsrc/a.js`,
    `\x00${'c'.repeat(40)}\x1ft\x1ft@t\x1fchore: release\x1f\x1e\nsrc/a.js`,
    `\x00${'d'.repeat(40)}\x1ft\x1ft@t\x1fchore: t (task-02)\x1f\x1e\n${PREFIX}${B}/tasks/task-ticks.jsonl`,
    `\x00${'e'.repeat(40)}\x1ft\x1ft@t\x1fchore: t (task-02)\x1f\x1e\n${PREFIX}${A}/tasks/task-ticks.jsonl`,
    `\x00${'f'.repeat(40)}\x1ft\x1ft@t\x1fchore: t (task-02)\x1f\x1e\nsrc/b.js`,
    `\x00\x1f\x1f\x1f\x1f\x1e`,
  ].join('\n'))
  const p = partitionCommitsByOwnership(commits, B, PREFIX)
  assert.deepEqual(p.own.map((c) => c.sha[0]), ['a', 'd'], 'own=点名本变更 + 无名单目录触及')
  assert.deepEqual(p.foreign.map((c) => c.sha[0]), ['b', 'c', 'e'], 'foreign=点名他变更 + 纯裸 + 触及他目录')
  assert.deepEqual(p.ambiguous.map((c) => c.sha[0]), ['f'], 'ambiguous=无名 token 无目录')
})

// ───────────────────────── 纯函数：任务级配对 ─────────────────────────
test('FR-08 pairTaskTokensToChange：联合提交两变更各认各的 token；标题/正文分别出现不同变更身份', () => {
  const joint2 = { subject: `feat: joint (${A} task-02) (${B} task-03)`, body: '', files: ['src/x.js'] }
  assert.deepEqual([...pairTaskTokensToChange(joint2, A, PREFIX)], ['task-02'], 'A 只认 task-02')
  assert.deepEqual([...pairTaskTokensToChange(joint2, B, PREFIX)], ['task-03'], 'B 只认 task-03')
  const split = { subject: `feat: x (${A} task-02)`, body: `交付：(${B} task-03)`, files: ['src/x.js'] }
  assert.deepEqual([...pairTaskTokensToChange(split, B, PREFIX)], ['task-03'], '标题 task-02 归 A，B 只认正文 task-03')
  assert.deepEqual([...pairTaskTokensToChange(split, A, PREFIX)], ['task-02'], 'A 只认标题 task-02')
})

test('FR-08 pairTaskTokensToChange：无名段按目录事实配对——单目录触及计入、多目录同时触及不计、零目录不计', () => {
  const one = { subject: 'chore: tick (task-02)', body: '', files: [`${PREFIX}${B}/tasks/task-ticks.jsonl`, 'src/b.js'] }
  assert.deepEqual([...pairTaskTokensToChange(one, B, PREFIX)], ['task-02'], '触及且仅触及 B 目录 → 计入')
  const multi = { subject: 'chore: joint (task-02)', body: '', files: [`${PREFIX}${A}/x.md`, `${PREFIX}${B}/y.md`] }
  assert.deepEqual([...pairTaskTokensToChange(multi, B, PREFIX)], [], '多目录同时触及 → 无法可靠配对')
  assert.deepEqual([...pairTaskTokensToChange(multi, A, PREFIX)], [], '对 A 同样不计')
  const none = { subject: 'chore: t (task-02)', body: '', files: ['src/b.js'] }
  assert.deepEqual([...pairTaskTokensToChange(none, B, PREFIX)], [], '零目录 → 归属不明不计')
})

test('FR-09 pairTaskTokensToChange：散文段外 token 不计；正文结构化配对段计入；连写展开；多名段不计；前缀碰撞不计', () => {
  const prose = { subject: `feat: x (${B} task-02)`, body: '说明：后续 task-03 待实现，task-04 尚未完成', files: [] }
  assert.deepEqual([...pairTaskTokensToChange(prose, B, PREFIX)], ['task-02'], '正文散文 task-03/04 不计')
  const footer = { subject: 'feat: y', body: `交付：(${B} task-04)`, files: [] }
  assert.deepEqual([...pairTaskTokensToChange(footer, B, PREFIX)], ['task-04'], '正文括号段配对标记计入')
  const outside = { subject: `feat: task-03 done (${B})`, body: '', files: [] }
  assert.deepEqual([...pairTaskTokensToChange(outside, B, PREFIX)], [], '标题段外 token（变更名单独成段）不计')
  const shorthand = { subject: `feat: z (${B} task-01/02/03)`, body: '', files: [] }
  assert.deepEqual([...pairTaskTokensToChange(shorthand, B, PREFIX)], ['task-01', 'task-02', 'task-03'], '连写组展开后逐个配对')
  const multiName = { subject: `feat: m (${A} ${B} task-01)`, body: '', files: [] }
  assert.deepEqual([...pairTaskTokensToChange(multiName, B, PREFIX)], [], '段内两个变更名 → 无法可靠配对')
  const prefixA = '2026-12-14-foo', prefixB = '2026-12-14-foo-bar'
  assert.deepEqual([...pairTaskTokensToChange({ subject: `f (${prefixB} task-01)`, body: '', files: [] }, prefixA, PREFIX)], [], '前缀包含：foo-bar 提交不计入 foo')
  assert.deepEqual([...pairTaskTokensToChange({ subject: `f (${prefixA} task-01)`, body: '', files: [] }, prefixB, PREFIX)], [], '前缀包含：foo 提交不计入 foo-bar')
  assert.deepEqual([...pairTaskTokensToChange({ subject: `f (${prefixB} task-01)`, body: '', files: [] }, prefixB, PREFIX)], ['task-01'], '精确匹配正常计入')
  const tokFirst = { subject: `f (task-01 ${B})`, body: '', files: [] }
  // 2026-12-15-autotick-task-identity-hardening FR-02/D-001 依法收紧：token 在前名字在后不在
  // task tick 模板 `(<变更名> task-NN)` 协议内，不再计入（上轮曾宽松接受）
  assert.deepEqual([...pairTaskTokensToChange(tokFirst, B, PREFIX)], [], 'token 在前名字在后不在协议内，不计')
  const thin = { subject: `f (thin ${B} task-01)`, body: '', files: [] }
  assert.deepEqual([...pairTaskTokensToChange(thin, B, PREFIX)], ['task-01'], 'thin 前缀兼容')
  const big = { subject: `f (${B} task-010)`, body: '', files: [] }
  assert.deepEqual([...pairTaskTokensToChange(big, B, PREFIX)], [], 'task-010 不切成 task-01/task-10（负向前瞻，与哨兵 taskTokenRe 同向）')
  const typeScope = { subject: `feat(entries): x (${B} task-02)`, body: '', files: [] }
  assert.deepEqual([...pairTaskTokensToChange(typeScope, B, PREFIX)], ['task-02'], 'type 范围括号段无 token 被忽略')
})

test('pairTaskTokensToChange：无日期式变更名（quick/legacy/未注入）退化旧语义——全文 token 全计', () => {
  const c = { subject: 'feat: x (task-01)', body: '后续 task-02', files: [] }
  assert.deepEqual([...pairTaskTokensToChange(c, null, PREFIX)], ['task-01', 'task-02'], 'changeName 空 → 全文')
  assert.deepEqual([...pairTaskTokensToChange(c, 'quick-abcd1234', PREFIX)], ['task-01', 'task-02'], '非日期形态 → 全文')
})

test('parseChangeNamesFromSubject 重构零回归：半/全角、thin 前缀、多名段只取段首、附注不吃括号', () => {
  assert.deepEqual(parseChangeNamesFromSubject(`feat: x (2026-12-14-a task-01)`), ['2026-12-14-a'])
  assert.deepEqual(parseChangeNamesFromSubject(`feat: x（thin 2026-12-14-a；附注）`), ['2026-12-14-a'])
  assert.deepEqual(parseChangeNamesFromSubject(`feat: x (2026-12-14-a-b_c.d task-02) (2026-12-14-e)`), ['2026-12-14-a-b_c.d', '2026-12-14-e'])
  assert.deepEqual(parseChangeNamesFromSubject(`feat: x (task-01 2026-12-14-z)`), [], '名字不在段首 → 段首口径不提取（own 判定严于配对）')
  assert.deepEqual(parseChangeNamesFromSubject(`feat: (subtask-01)`), [])
})

// ───────────────────────── 纯函数：哨兵证据口径 ─────────────────────────
test('FR-06 detectFakeCheckCompletion：有变更名——配对 token 放行；匿名/散文/他变更不背书并点名；review 补足放行', () => {
  const dir = join(mk('atk-sent-'), 'changes', B)
  mkdirSync(dir, { recursive: true })
  const md = '- [x] task-01: a\n'
  const ok = detectFakeCheckCompletion({ changeDir: dir, tasksMd: md, commits: [`feat: x (${B} task-01)`] })
  assert.equal(ok.status, 'complete', '配对 token 放行')
  const anon = detectFakeCheckCompletion({ changeDir: dir, tasksMd: md, commits: ['feat: x (task-01)'] })
  assert.equal(anon.status, 'fake', '匿名 token 不单独背书')
  assert.deepEqual(anon.unattributed, ['feat: x (task-01)'], '拒收点名归属不明提交')
  const prose = detectFakeCheckCompletion({ changeDir: dir, tasksMd: md, commits: [`feat: x (${B}) 后续 task-01 待实现`] })
  assert.equal(prose.status, 'fake', '散文段外 token 不计')
  const other = detectFakeCheckCompletion({ changeDir: dir, tasksMd: md, commits: [`feat: x (${A} task-01)`] })
  assert.equal(other.status, 'fake', '他变更 token 不背书')
  const byDir = detectFakeCheckCompletion({ changeDir: dir, tasksMd: md, commits: [{ subject: 'chore: t (task-01)', files: [`${PREFIX}${B}/tasks/task-ticks.jsonl`] }], opts: { changesDirPrefix: PREFIX } })
  assert.equal(byDir.status, 'complete', '无名段单目录触及（对象形态带 files）放行')
  const byReview = detectFakeCheckCompletion({ changeDir: dir, tasksMd: md, commits: [], opts: { listReviewsImpl: () => [`execute-runs/r/tasks/task-01/review.json`] } })
  assert.equal(byReview.status, 'complete', 'review.json 通道补足')
  const reviewNotForTask = detectFakeCheckCompletion({ changeDir: dir, tasksMd: md, commits: ['feat: x (task-01)'], opts: { listReviewsImpl: () => [`execute-runs/r/tasks/task-02/review.json`] } })
  assert.equal(reviewNotForTask.status, 'fake', '他人的 review 不补足本任务')
})

test('detectFakeCheckCompletion：无变更名（无 changeDir）保持旧语义——token 即证据；未全勾 none', () => {
  const md = '- [x] task-01: a\n- [x] task-02: b\n'
  assert.equal(detectFakeCheckCompletion({ tasksMd: md, commits: ['task-01 x', { subject: 'feat: task-02' }] }).status, 'complete')
  assert.equal(detectFakeCheckCompletion({ tasksMd: md, commits: ['task-01 x'] }).status, 'fake')
  assert.equal(detectFakeCheckCompletion({ tasksMd: '- [x] task-01: a\n', commits: ['task-010 typo'] }).status, 'fake', 'task-010 不证 task-01')
  assert.equal(detectFakeCheckCompletion({ tasksMd: '- [ ] task-01: a\n', commits: [] }).status, 'none')
})

// ───────────────────────── execute autoTick：真实 git 仓 ─────────────────────────
test('FR-01/07 A/B 真实案例：A 的两笔同号 task 交叠提交不得代勾 B task-02/03（全未勾起点），诊断点名 A 提交', async () => {
  const f = await fixture('atk-ab1-', B, {
    tasks: '- [ ] task-01: 复用 repos 解析提供同源诊断\n- [ ] task-02: 交付边界模块索引\n- [ ] task-03: 双入口注入与回归\n',
    cards: { '02': ['docs/sillyspec/modules/_module-map.yaml'], '03': ['src/run/prompt.js', 'src/run/stage.js', 'src/stages/brainstorm.js'] },
  })
  write(join(f.proj, 'docs/sillyspec/modules/_module-map.yaml'), 'modules: []\n')
  git(f.proj, ['add', '.'])
  const shaA2 = commit(f.proj, `feat(stages): 复用 repos 解析提供同源诊断并保持 Map 兼容 (${A} task-02)`)
  for (const p of ['src/run/prompt.js', 'src/run/stage.js', 'src/stages/brainstorm.js']) write(join(f.proj, p), 'export {}\n')
  git(f.proj, ['add', '.'])
  const shaA3 = commit(f.proj, `feat(entries): brainstorm 与 flow 双入口注入运行时能力事实并补真实 CLI 回归 (${A} task-03)`)
  const { r, lines } = await capture(() => tick(f))
  const md = readTasks(f)
  assert.ok(!/^- \[x\]/m.test(md), `全未勾起点零代勾\n${md}`)
  assert.equal(r.ticked, 0)
  assert.equal(r.skippedForeign, 2, '两笔 A 提交计入归属他变更')
  const joined = lines.join('\n')
  assert.ok(joined.includes('归属其他变更'), `诊断点名他变更提交\n${joined}`)
  assert.ok(joined.includes(shaA2.slice(0, 8)) && joined.includes(shaA3.slice(0, 8)), '诊断含两笔 A 提交短 sha')
})

test('FR-01 A/B 真实案例：B 已完成 task-01/02 起点——A task-03 提交不得代勾 B task-03', async () => {
  const f = await fixture('atk-ab2-', B, {
    tasks: '- [x] task-01: a\n- [x] task-02: b\n- [ ] task-03: 双入口注入与回归\n',
    cards: { '03': ['src/run/prompt.js'] },
  })
  write(join(f.proj, 'src/run/prompt.js'), 'export {}\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `feat(entries): brainstorm 与 flow 双入口注入运行时能力事实并补真实 CLI 回归 (${A} task-03)`)
  const { r } = await capture(() => tick(f))
  assert.ok(/^- \[ \] task-03/m.test(readTasks(f)), 'task-03 不得被 A 提交代勾')
  assert.equal(r.ticked, 0)
})

test('FR-02 变更名前缀包含两方向不勾', async () => {
  const f1 = await fixture('atk-pfx1-', '2026-12-14-foo')
  commit(f1.proj, 'feat: p (2026-12-14-foo-bar task-01)')
  const r1 = await capture(() => tick(f1))
  assert.ok(/^- \[ \] task-01/m.test(readTasks(f1)), 'foo-bar 提交不计入 foo')
  assert.equal(r1.r.ticked, 0)
  const f2 = await fixture('atk-pfx2-', '2026-12-14-foo-bar')
  commit(f2.proj, 'feat: p (2026-12-14-foo task-01)')
  const r2 = await capture(() => tick(f2))
  assert.ok(/^- \[ \] task-01/m.test(readTasks(f2)), 'foo 提交不计入 foo-bar')
  assert.equal(r2.r.ticked, 0)
})

test('FR-03 本变更配对提交正常代勾：subject 配对 × 卡面交叠；正文 footer 配对段（无卡面）计入', async () => {
  const f = await fixture('atk-own-', B, { cards: { '02': ['src/b.js'] } })
  write(join(f.proj, 'src/b.js'), 'b\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `feat: impl b (${B} task-02)`, `交付：(${B} task-04)`)
  const { r, lines } = await capture(() => tick(f))
  const md = readTasks(f)
  assert.ok(/^- \[x\] task-02/m.test(md), `配对 × 交叠代勾\n${md}`)
  assert.ok(/^- \[x\] task-04/m.test(md), `正文 footer 配对段 + 无卡面退化计入\n${md}`)
  assert.ok(/^- \[ \] task-01/m.test(md) && /^- \[ \] task-03/m.test(md), '无关任务不动')
  assert.equal(r.ticked, 2)
  assert.ok(lines.join('\n').includes('[自动勾选] 2 个任务'), '代勾回显')
})

test('FR-03 本变更 subject 配对在场但文件零交叠不勾（skippedNoAnchor 留痕）', async () => {
  const f = await fixture('atk-zero-', B, { cards: { '03': ['src/c.js'] } })
  write(join(f.proj, 'docs2.md'), 'doc\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `chore: docs (${B} task-03)`)
  const { r, lines } = await capture(() => tick(f))
  assert.ok(/^- \[ \] task-03/m.test(readTasks(f)), '零交叠不勾')
  assert.equal(r.ticked, 0)
  assert.equal(r.skippedNoAnchor, 1)
  assert.ok(lines.join('\n').includes('零交叠'), '零交叠留痕')
})

test('FR-09 正文散文提及不勾；标题段外 token 不计（skippedUnpaired 留痕）', async () => {
  const f = await fixture('atk-prose-', B)
  commit(f.proj, `feat: x (${B} task-02)`, '说明：后续 task-03 待实现')
  const { r } = await capture(() => tick(f))
  const md = readTasks(f)
  assert.ok(/^- \[x\] task-02/m.test(md), 'subject 配对计入')
  assert.ok(/^- \[ \] task-03/m.test(md), '正文散文 task-03 不计')
  const f2 = await fixture('atk-outside-', B)
  commit(f2.proj, `feat: task-03 done (${B})`)
  const r2 = await capture(() => tick(f2))
  assert.ok(/^- \[ \] task-03/m.test(readTasks(f2)), '标题段外 token 不计')
  assert.equal(r2.r.skippedUnpaired, 1, 'own 但未配对留痕')
})

test('FR-08 联合提交两变更各认各的；多变更目录同时触及的无名 token 提交不配对', async () => {
  const f = await fixture('atk-joint-', B, { gitignoreSpec: false })
  write(join(f.proj, 'src/b.js'), 'b\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `feat: joint (${A} task-02) (${B} task-03)`)
  const r = await capture(() => tick(f))
  const md = readTasks(f)
  assert.ok(/^- \[x\] task-03/m.test(md), 'B 只认 task-03（无卡面退化）')
  assert.ok(/^- \[ \] task-02/m.test(md), 'task-02 归 A，B 不勾')
  assert.equal(r.r.ticked, 1)
  // 无名 token 提交同时触及 A 与 B 的变更目录 → 两边都不配对
  const f2 = await fixture('atk-multidir-', B, { gitignoreSpec: false })
  mkdirSync(join(f2.specBase, 'changes', A), { recursive: true })
  write(join(f2.specBase, 'changes', A, 'x.md'), 'x\n')
  write(join(f2.changeDir, 'task-ticks.jsonl'), '{}\n')
  git(f2.proj, ['add', '.sillyspec'])
  commit(f2.proj, 'chore: joint (task-02)')
  const r2 = await capture(() => tick(f2))
  assert.ok(/^- \[ \] task-02/m.test(readTasks(f2)), '多目录触及 → 无法可靠配对，不勾')
  assert.equal(r2.r.ticked, 0)
})

test('FR-03 无名 token 提交触及且仅触及本变更目录（task tick 指引形态）计入', async () => {
  const f = await fixture('atk-dir-', B, { gitignoreSpec: false })
  write(join(f.changeDir, 'task-ticks.jsonl'), '{}\n')
  git(f.proj, ['add', '.sillyspec'])
  commit(f.proj, 'chore: tick (task-02)')
  const r = await capture(() => tick(f))
  assert.ok(/^- \[x\] task-02/m.test(readTasks(f)), '单目录触及 → own + 配对（无卡面）')
  assert.equal(r.r.ticked, 1)
})

test('FR-08 跨提交拼凑禁止：证据要素须同一笔提交满足', async () => {
  const f = await fixture('atk-splice-', B, { cards: { '03': ['src/run/prompt.js'] } })
  write(join(f.proj, 'docs/x.md'), 'x\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `feat: p1 (${B} task-03)`)
  write(join(f.proj, 'src/run/prompt.js'), 'export {}\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `feat: p2 (${B} task-03)`)
  await capture(() => tick(f))
  assert.ok(/^- \[x\] task-03/m.test(readTasks(f)), '提交 2 单笔满足配对+交叠 → 勾')
  // 反向：两笔各自都不交叠 → 不勾（修复前合并文件集会误勾）
  const f2 = await fixture('atk-splice2-', B, { cards: { '03': ['src/run/prompt.js'] } })
  write(join(f2.proj, 'docs/x.md'), 'x\n')
  git(f2.proj, ['add', '.'])
  commit(f2.proj, `feat: p1 (${B} task-03)`)
  write(join(f2.proj, 'docs/y.md'), 'y\n')
  git(f2.proj, ['add', '.'])
  commit(f2.proj, `feat: p2 (${B} task-03)`)
  const r2 = await capture(() => tick(f2))
  assert.ok(/^- \[ \] task-03/m.test(readTasks(f2)), '两笔各自零交叠 → 不勾')
  assert.equal(r2.r.ticked, 0)
})

test('FR-04 归属不明（无名 token 无目录）不勾并诊断解锁写法；无窗口锚不扫不勾并诊断', async () => {
  const f = await fixture('atk-amb-', B)
  const sha = commit(f.proj, 'feat: z (task-01)')
  const { r, lines } = await capture(() => tick(f))
  assert.ok(/^- \[ \] task-01/m.test(readTasks(f)), '归属不明不勾')
  assert.equal(r.skippedAmbiguous, 1)
  const joined = lines.join('\n')
  assert.ok(joined.includes('归属不明') && joined.includes(sha.slice(0, 8)) && joined.includes(`(<${B} task-NN>`), `诊断含 sha 与解锁写法\n${joined}`)
  const f2 = await fixture('atk-noanchor-', B, { anchor: 'none' })
  commit(f2.proj, `feat: q (${B} task-01)`)
  const r2 = await capture(() => tick(f2))
  assert.ok(/^- \[ \] task-01/m.test(readTasks(f2)), '无窗口锚即使有配对提交也不扫不勾')
  assert.equal(r2.r.noWindowAnchor, true)
  assert.equal(r2.r.ticked, 0)
  assert.ok(r2.lines.join('\n').includes('无窗口锚'), '无窗口锚诊断')
})

test('FR-05 已勾任务不被取消', async () => {
  const f = await fixture('atk-keep-', B, { tasks: '- [x] task-01: a\n- [ ] task-02: b\n' })
  const r = await capture(() => tick(f))
  assert.ok(/^- \[x\] task-01/m.test(readTasks(f)), '已勾保持 [x]')
  assert.equal(r.r.ticked, 0)
})

test('FR-05 reopen 轮次锚：旧轮次提交在 reopenHead 之前不勾，新轮次提交勾', async () => {
  const f = await fixture('atk-reopen-', B, { cards: { '02': ['src/b.js'] } })
  write(join(f.proj, 'src/b.js'), 'v1\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `feat: old (${B} task-02)`)
  const reopenHead = git(f.proj, ['rev-parse', 'HEAD'])
  const progress = { stages: { execute: { revision: 1, reopenHead } } }
  const r1 = await capture(() => tick(f, progress))
  assert.ok(/^- \[ \] task-02/m.test(readTasks(f)), '旧轮次提交不计入新轮次')
  assert.equal(r1.r.ticked, 0)
  write(join(f.proj, 'src/b.js'), 'v2\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `feat: new (${B} task-02)`)
  const r2 = await capture(() => tick(f, progress))
  assert.ok(/^- \[x\] task-02/m.test(readTasks(f)), '新轮次配对提交代勾')
  assert.equal(r2.r.ticked, 1)
})

test('FR-05 已 reopen 但轮次锚缺失/不可解析/非 HEAD 祖先 → 停止自动勾选不降级（flow-state 基线在场也不扫）', async () => {
  const f = await fixture('atk-rfail-', B, { cards: { '02': ['src/b.js'] } })
  write(join(f.proj, 'src/b.js'), 'b\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `feat: x (${B} task-02)`)
  const md0 = readTasks(f)
  // 孤立提交（commit-tree 造无父对象：可被 rev-parse 解析但不在 HEAD 历史里）= 「被 rebase 掉」形态
  const orphan = git(f.proj, ['commit-tree', 'HEAD^{tree}', '-m', 'orphan'])
  for (const [label, reopenHead, needle] of [
    ['缺失', '', '轮次锚缺失'],
    ['不可解析', 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef', '轮次锚不可解析'],
    ['非 HEAD 祖先', orphan, '不再是 HEAD 祖先'],
  ]) {
    const { r, lines } = await capture(() => tick(f, { stages: { execute: { revision: 1, reopenHead: reopenHead || undefined } } }))
    assert.equal(r.ticked, 0, `${label}：不勾`)
    assert.equal(r.noWindowAnchor, true, `${label}：noWindowAnchor`)
    assert.ok(lines.join('\n').includes(needle), `${label}：诊断 ${needle}\n${lines.join('\n')}`)
    assert.equal(readTasks(f), md0, `${label}：tasks.md 逐字节不动`)
  }
  // 对照：revision=0（从未 reopen）走基线锚 → 正常代勾
  const r0 = await capture(() => tick(f, { stages: { execute: { revision: 0 } } }))
  assert.equal(r0.r.ticked, 1, '未 reopen 走 flow-state 基线锚正常代勾')
})

test('窗口锚：worktree meta baseHash 优先于 flow-state（meta 锚之后的新提交才计入）', async () => {
  const f = await fixture('atk-meta-', B, { anchor: 'none' })
  write(join(f.proj, 'src/b.js'), 'b\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `feat: early (${B} task-02)`)
  const mid = git(f.proj, ['rev-parse', 'HEAD'])
  writeFileSync(join(f.specBase, 'flow-state.yaml'), `tier: thin\nbaseline_commit: ${f.base}\n`)
  mkdirSync(join(f.specBase, '.runtime', 'worktrees', B), { recursive: true })
  writeFileSync(join(f.specBase, '.runtime', 'worktrees', B, 'meta.json'), JSON.stringify({ mode: 'in-place-fallback', baseHash: mid }))
  const r = await capture(() => tick(f))
  assert.equal(r.r.ticked, 0, 'meta 锚之后的窗口不含 early 提交')
  assert.equal(r.r.windowBase, mid, 'windowBase=meta baseHash')
  write(join(f.proj, 'src/c.js'), 'c\n')
  git(f.proj, ['add', '.'])
  commit(f.proj, `feat: late (${B} task-03)`)
  const r2 = await capture(() => tick(f))
  assert.equal(r2.r.ticked, 1, 'meta 锚之后的新配对提交代勾')
})
