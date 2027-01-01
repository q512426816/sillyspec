/**
 * 2026-12-15-autotick-task-identity-hardening — 任务身份识别加固（FR-01~05）。
 *
 * 独立复验实证上轮（2026-12-15-autotick-change-attribution）两处同根因漏洞 + 排查发现一处持久化缺陷：
 *   ① token 扫描无左边界：`(B subtask-01)` / `(B x-task-01)` 识别为 task-01（与哨兵 taskTokenRe 漂移）；
 *      段内全部 token 配给变更名：`(B task-02 后续 task-01 待实现)` 两枚全收。
 *   ② 代勾用「行内任意位置含 task-NN」正则定位：task-01 行描述含 `task-02:` 被勾成 task-01。
 *   ③ 上轮 stages.reopen_head 加列未 bump DB_SCHEMA_VERSION——存量库戳匹配跳过迁移，列从未落库。
 * 先红后绿：修复前本文件 ①②③ 用例红。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { pairTaskTokensToChange, detectFakeCheckCompletion, expandTaskShorthand } from '../src/sentinel-assertions.js'
import { isOwnByFacts, commitHasTaskToken } from '../src/foreign-declared.js'
import { autoTickTasksFromCommitSubjects } from '../src/run/complete.js'
import { DB } from '../src/db.js'

const tmpRoots = []
function mk(p) { const d = mkdtempSync(join(tmpdir(), p)); tmpRoots.push(d); return d }
test.after(() => { for (const d of tmpRoots) { try { rmSync(d, { recursive: true, force: true }) } catch {} } })
const B = '2026-12-14-delivery-boundary-review'
const A = '2026-12-14-runtime-capability-facts'
const PFX = '.sillyspec/changes/'
const pair = (subject, changeName = B, files = [], body = '') => [...pairTaskTokensToChange({ subject, body, files }, changeName, PFX)]

// ───────────── FR-01：token 完整左右边界 ─────────────
test('FR-01 左边界：subtask-01 / x-task-01 不得识别为 task-01（配对）', () => {
  assert.deepEqual(pair(`feat: x (${B} subtask-01)`), [], 'subtask-01 不是 task-01')
  assert.deepEqual(pair(`feat: x (${B} x-task-01)`), [], 'x-task-01 不是 task-01')
  assert.deepEqual(pair(`feat: x (${B} task-010)`), [], 'task-010 不切成 task-01（右边界既有）')
  assert.deepEqual(pair(`feat: x (${B} task-01)`), ['task-01'], '对照：合法 token 计入')
})

test('FR-01 无名段边界：subtask-01 + 单目录触及不得计入', () => {
  assert.deepEqual(pair('chore: t (subtask-01)', B, [`${PFX}${B}/tasks/task-ticks.jsonl`]), [], 'subtask 不是 task 提交')
})

test('FR-01 连写展开不得制造假 token：subtask-01/02 不展开；task-01/02/03 照常展开', () => {
  const [sub] = expandTaskShorthand(['chore: subtask-01/02 done'])
  assert.ok(!/(?:^|[^A-Za-z0-9_-])task-01(?![\d])/i.test(sub) && !/(?:^|[^A-Za-z0-9_-])task-02(?![\d])/i.test(sub), `subtask-01/02 展开后不得出现独立 task-01/task-02 token：${sub}`)
  const [ok] = expandTaskShorthand([`feat: (${B} task-01/02/03)`])
  assert.match(ok, /task-01 task-02 task-03/, '合法连写照常展开')
  const [sep] = expandTaskShorthand(['x/task-01/02'])
  assert.match(sep, /task-01 task-02/, '分隔符前导的连写照常展开且保留前导')
})

test('FR-01 提交级 token 判定同边界：isOwnByFacts / commitHasTaskToken 对 subtask 提交不算 task 提交', () => {
  const c = { subject: 'chore: subtask-01 (no task token really)', body: '', files: ['src/x.js'] }
  assert.equal(commitHasTaskToken(c), false, 'subtask-01 不算带 task token')
  // 无名无 token 且未触及变更目录 → 纯裸提交 → foreign（而非走 token 路径判 ambiguous）
  assert.equal(isOwnByFacts(c, B, PFX), false, 'subtask 提交按纯裸提交判 foreign')
  assert.equal(commitHasTaskToken({ subject: 'chore: (task-01)', body: '', files: [] }), true, '对照：真 token 算')
})

test('FR-01 哨兵与配对同边界：subtask/x-task 提交不得为已勾 task-01 背书', () => {
  const dir = join(mk('atk-id-sent-'), 'changes', B)
  mkdirSync(dir, { recursive: true })
  const md = '- [x] task-01: a\n'
  for (const s of [`(${B} subtask-01)`, `(${B} x-task-01)`]) {
    const r = detectFakeCheckCompletion({ changeDir: dir, tasksMd: md, commits: [`feat: x ${s}`] })
    assert.equal(r.status, 'fake', `${s} 不得背书 task-01`)
  }
  assert.equal(detectFakeCheckCompletion({ changeDir: dir, tasksMd: md, commits: [`feat: x (${B} task-01)`] }).status, 'complete', '对照：合法配对放行')
})

// ───────────── FR-02：结构化配对协议 ─────────────
test('FR-02 段内自然语言提及不计：变更名 task-02 后续 task-01 待实现 → 只计 task-02', () => {
  assert.deepEqual(pair(`feat: x (${B} task-02 后续 task-01 待实现)`), ['task-02'], 'task-01 是散文提及')
  assert.deepEqual(pair(`feat: x (${B} 后续 task-01)`), [], '变更名后首个单元不是 token → 零计')
  assert.deepEqual(pair(`feat: x (${B} task-01 待实现 task-02)`), ['task-01'], '列表在「待实现」处终止')
})

test('FR-02 无名段须整段为 token 列表', () => {
  const files = [`${PFX}${B}/tasks/task-ticks.jsonl`]
  assert.deepEqual(pair('chore: t (task-01 待实现 task-02)', B, files), [], '段内含自然语言 → 零计')
  assert.deepEqual(pair('chore: t (task-02)', B, files), ['task-02'], '整段单 token → 计入')
  assert.deepEqual(pair('chore: t (task-01/02)', B, files), ['task-01', 'task-02'], '整段连写 → 计入')
})

test('FR-02 协议收紧：(task-01 变更名) token 在前名字在后不计（不在 task tick 模板内）', () => {
  assert.deepEqual(pair(`feat: x (task-01 ${B})`), [], 'token 在前不计')
  assert.deepEqual(pair(`feat: x (${B} task-01)`), ['task-01'], '对照：协议形态计入')
})

test('FR-02 已确认行为保持：连写 / 全角 / 正文 footer / 联合提交分段 / thin 前缀', () => {
  assert.deepEqual(pair(`feat: z (${B} task-01/02/03)`), ['task-01', 'task-02', 'task-03'], '连写')
  assert.deepEqual(pair(`feat: z（${B} task-01）`), ['task-01'], '全角括号')
  assert.deepEqual(pair('feat: y', B, [], `交付：(${B} task-04)`), ['task-04'], '正文 footer')
  assert.deepEqual(pair(`feat: joint (${A} task-02) (${B} task-03)`), ['task-03'], '联合提交各认各的')
  assert.deepEqual(pair(`feat: x (${B} / task-01)`, B, []), ['task-01'], '分隔符含连写符')
  assert.deepEqual(pair(`feat: (thin ${B} task-01)`), ['task-01'], 'thin 前缀（提交惯例兼容）')
})

// ───────────── FR-03：任务行定位（真实 git 仓） ─────────────
const git = (cwd, args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
let _seq = 0
function commitFile(proj, file, content, subject, body = null) {
  mkdirSync(join(proj, file, '..'), { recursive: true })
  writeFileSync(join(proj, file), content)
  git(proj, ['add', '--', file])
  const a = ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', subject]
  if (body) a.push('-m', body)
  git(proj, a)
}
async function fixture(tasksMd, cards = {}) {
  const proj = mk('atk-id-')
  git(proj, ['init', '-q', '-b', 'main'])
  writeFileSync(join(proj, '.gitignore'), '.sillyspec/\n')
  writeFileSync(join(proj, 'base.txt'), 'base\n')
  git(proj, ['add', '.'])
  git(proj, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'])
  const base = git(proj, ['rev-parse', 'HEAD'])
  const specBase = join(proj, '.sillyspec')
  const changeDir = join(specBase, 'changes', B)
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'flow-state.yaml'), `tier: thin\nbaseline_commit: ${base}\n`)
  writeFileSync(join(changeDir, 'tasks.md'), tasksMd)
  for (const [nn, paths] of Object.entries(cards)) {
    writeFileSync(join(changeDir, 'tasks', `task-${nn}.md`), `---\ntask: task-${nn}\nallowed_paths:\n${paths.map((p) => `  - ${p}`).join('\n')}\n---\n`)
  }
  return { proj, specBase, changeDir, changeName: B }
}
const readTasks = (f) => readFileSync(join(f.changeDir, 'tasks.md'), 'utf8')
const tick = (f) => autoTickTasksFromCommitSubjects({ changeName: f.changeName, cwd: f.proj, specBase: f.specBase, platformOpts: {} })

test('FR-03 autoTick 行定位：task-01 描述引用 task-02，只有 task-02 有证据 → 只勾 task-02 行', async () => {
  const f = await fixture('- [ ] task-01: see task-02: followup\n- [ ] task-02: deliver\n', { '02': ['src/b2.js'] })
  commitFile(f.proj, 'src/b2.js', 'export {}\n', `feat: deliver (${B} task-02)`)
  const r = await tick(f)
  const md = readTasks(f)
  assert.ok(/^- \[ \] task-01: see task-02: followup$/m.test(md), `task-01 行不得被勾（描述含 task-02: 不是定位锚）\n${md}`)
  assert.ok(/^- \[x\] task-02: deliver$/m.test(md), `task-02 行勾选\n${md}`)
  assert.equal(r.ticked, 1)
})

test('FR-03 同号前缀与无关 checklist 行不动；已勾行逐字节原样', async () => {
  const md0 = '- [ ] task-01: a\n- [ ] task-010: other\n- [ ] 确认文档同步\n- [x] task-02: done already\r\n- [ ] task-03: c\n'
  const f = await fixture(md0)
  commitFile(f.proj, 'src/x.js', 'x\n', `feat: a (${B} task-01)`, `交付：(${B} task-03)`)
  const r = await tick(f)
  const md = readTasks(f)
  assert.ok(/^- \[x\] task-01: a$/m.test(md), 'task-01 勾')
  assert.ok(/^- \[ \] task-010: other$/m.test(md), 'task-010 不动')
  assert.ok(/^- \[ \] 确认文档同步$/m.test(md), '无 id 行不动')
  assert.ok(/^- \[x\] task-02: done already\r\n/m.test(md), '已勾行含 CRLF 逐字节原样')
  assert.ok(/^- \[x\] task-03: c$/m.test(md), 'task-03 勾')
  assert.equal(r.ticked, 2, 'ticked=2（task-01/03；task-02 already 不计）')
})

// ───────────── FR-04：存量库迁移 ─────────────
test('FR-04 存量库：旧戳 8 + 无 reopen_head 列 → init 补列、戳升、幂等', () => {
  const dir = mk('atk-db-')
  const dbPath = join(dir, 'sillyspec.db')
  // 造「上轮发布前的存量库」：用当前 DB 建库后手动删列模拟旧库？SQLite 3.35+ 支持 DROP COLUMN；
  // 更稳：直接写旧戳 + 新库（init 走 _createSchema 含迁移后列必在），再验戳与列；幂等 = 二次 init 不报错
  const db = new DB(dbPath)
  db.init()
  const cols = db.getDb().prepare('PRAGMA table_info(stages)').all().map((c) => c.name)
  assert.ok(cols.includes('reopen_head'), `新库含 reopen_head：${cols.join(',')}`)
  assert.equal(readFileSync(`${dbPath}.schema-version`, 'utf8').trim(), '10', '戳=10')
  // 模拟存量库戳回退到 8 且列被删（SQLite DROP COLUMN，node:sqlite 原生支持）→ 再 init 应补列升戳
  db.getDb().exec('ALTER TABLE stages DROP COLUMN reopen_head')
  writeFileSync(`${dbPath}.schema-version`, '8')
  const colsAfterDrop = db.getDb().prepare('PRAGMA table_info(stages)').all().map((c) => c.name)
  assert.ok(!colsAfterDrop.includes('reopen_head'), '前置：已删成存量形态')
  db.close()
  const db2 = new DB(dbPath)
  db2.init()
  const cols2 = db2.getDb().prepare('PRAGMA table_info(stages)').all().map((c) => c.name)
  assert.ok(cols2.includes('reopen_head'), `存量库重开补列：${cols2.join(',')}`)
  assert.equal(readFileSync(`${dbPath}.schema-version`, 'utf8').trim(), '10', '戳回升 10')
  const db3 = new DB(dbPath)
  db3.init()
  assert.ok(db3.getDb().prepare('PRAGMA table_info(stages)').all().map((c) => c.name).includes('reopen_head'), '三次 init 幂等')
  db2.close(); db3.close()
})
