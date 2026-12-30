/**
 * ask-resume.test.mjs — C5 无决策价值问询判定与恢复指引单测（2026-12-24-agent-ask-resume / FR-01~FR-04）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const M = await import(pathToFileURL(join(ROOT, '..', 'src', 'ask-resume.js')).href)
const { NO_QUESTION_CASES, needsUserQuestion, resumeHint } = M

test('FR-01 NO_QUESTION_CASES 4 类 + needsUserQuestion 四类 false；未知/决策类 true 不抛错', () => {
  assert.equal(NO_QUESTION_CASES.length, 4)
  assert.deepEqual(NO_QUESTION_CASES.map((c) => c.key), ['approved-task-done', 'authorized-archive-end', 'planned-next-task', 'authorized-next-stage'])
  for (const c of NO_QUESTION_CASES) {
    assert.equal(needsUserQuestion(c.key), false, `${c.key} 无需询问`)
  }
  for (const k of ['design-approval', 'risk-waiver', 'requirement-ambiguous', 'unknown', '', null, undefined, 1]) {
    assert.equal(needsUserQuestion(k), true, `非无需类 ${String(k)} 保守询问 true`)
  }
})

test('FR-02 resumeHint：带变更名 → sillyspec next --change <名>；缺省回落 sillyspec next', () => {
  assert.equal(resumeHint('2026-12-24-demo'), 'sillyspec next --change 2026-12-24-demo')
  assert.equal(resumeHint('  2026-12-24-demo  '), 'sillyspec next --change 2026-12-24-demo')
  assert.equal(resumeHint(''), 'sillyspec next')
  assert.equal(resumeHint(null), 'sillyspec next')
  assert.equal(resumeHint(undefined), 'sillyspec next')
})

test('FR-03 问询与恢复原则在 prompt / 模板 / 文档同源在场', () => {
  for (const f of ['templates/agents-instruction.md', 'docs/sillyspec/agent-ask-resume.md']) {
    const t = readFileSync(join(ROOT, '..', f), 'utf8')
    assert.ok(t.includes('无需询问') || t.includes('不重复询问'), `${f} 含无需询问句`)
    assert.ok(t.includes('sillyspec next'), `${f} 含恢复命令指引`)
  }
  const p = readFileSync(join(ROOT, '..', 'src', 'run', 'prompt.js'), 'utf8')
  assert.ok(p.includes('ask-resume.js') && p.includes('needsUserQuestion('), 'prompt.js 真实调用单源 needsUserQuestion')
  assert.ok(p.includes('resumeHint('), 'prompt.js 真实调用 resumeHint')
  assert.ok(p.includes('问询与恢复'), 'prompt.js 铁律行标题在场')
  // agent 可见文案不含内部符号名（黑盒原则）
  const bullet = p.split('\n').find((l) => l.includes('问询与恢复'))
  assert.ok(bullet && p.includes('已批准任务完成判定') && !p.includes('needsUserQuestion 判定单源'), '铁律文案不含内部符号名（旧字面已去除）')
  // docs/prompt/README.md 通用铁律镜像同步
  const rm = readFileSync(join(ROOT, '..', 'docs', 'prompt', 'README.md'), 'utf8')
  assert.ok(rm.includes('问询与恢复') && rm.includes('验证证据复用') && rm.includes('输出精简与读码顺序'), 'README 铁律镜像行在场')
})

test('FR-04 既有铁律行零删除（加法注入核对；2026-12-25 分栏后文案单源=prompt.js ∪ output-slim.js）', () => {
  // 2026-12-25-agent-efficiency-review-fix：铁律文案本体迁入 output-slim.js（hardRuleLines），prompt.js 渲染时注入——
  // 「零删除」口径=两文件并集仍含每一条既有铁律行（渲染在场由 test/stage-output-slim-render.test.mjs 七形态断言）。
  const t = readFileSync(join(ROOT, '..', 'src', 'run', 'prompt.js'), 'utf8') + readFileSync(join(ROOT, '..', 'src', 'output-slim.js'), 'utf8')
  for (const line of [
    '文档优先：代码产出必须先有对应的设计/规范文档支撑。',
    '**验证证据复用**',
  ]) {
    assert.ok(t.includes(line), `既有铁律行仍在：${line.slice(0, 20)}`)
  }
})

// ───────────────────────── 2026-12-25-agent-efficiency-review-fix FR-05：归档结束问询授权谓词（D-007@v2） ─────────────────────────

test('FR-05 archiveEndAuthorized：autopilot ∨ approval.channel=user-instruction → true；confirm/缺省/null → false', () => {
  assert.equal(typeof M.archiveEndAuthorized, 'function', 'archiveEndAuthorized 导出在场（task-05）')
  assert.equal(M.archiveEndAuthorized({ autopilot: true }), true)
  assert.equal(M.archiveEndAuthorized({ mode: 'v3', approval: { channel: 'user-instruction' } }), true)
  assert.equal(M.archiveEndAuthorized({ mode: 'micro', approval: { channel: 'user-instruction' } }), true)
  assert.equal(M.archiveEndAuthorized({ mode: 'v3', autopilot: true, approval: { channel: 'confirm' } }), true, 'autopilot 优先')
  assert.equal(M.archiveEndAuthorized({ mode: 'v3', approval: { channel: 'confirm' } }), false, 'confirm 是 spec 批准通道非归档授权')
  assert.equal(M.archiveEndAuthorized({ mode: 'v3' }), false)
  assert.equal(M.archiveEndAuthorized({}), false)
  assert.equal(M.archiveEndAuthorized(null), false)
})

test('FR-05 needsUserQuestion 第二参：authorized-archive-end 授权→false；显式 authorized:false→true（单参既有语义不变 → false）；其余 key 不受 authorized 影响', () => {
  assert.equal(needsUserQuestion('authorized-archive-end', { authorized: true }), false, '已授权归档后是否结束 → 无需询问（真实路径谓词单源）')
  assert.equal(needsUserQuestion('authorized-archive-end', { authorized: false }), true, '未授权保持询问')
  assert.equal(needsUserQuestion('authorized-archive-end'), false, '单参既有语义不变（4 类无需询问）')
  for (const k of ['design-approval', 'risk-waiver', 'requirement-ambiguous', 'unknown']) {
    assert.equal(needsUserQuestion(k, { authorized: true }), true, `${k} 属用户决策点——授权态不豁免`)
  }
})
