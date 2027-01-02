import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { evaluateMicroEscalation, escalateToV3, classifyTestFileEdits } from '../src/flow-micro.js'
import { verifyFlowDrafts, DESIGN_QUESTIONS } from '../src/flow-draft.js'
import { isContractFormatGeneration } from '../src/contract-reconcile.js'
import { isEntryTableGeneration } from '../src/entry-table.js'
import { runtimeStatePath } from '../src/runtime-paths.js'
import { DECLARATION_RE, PERMISSION_RE, MICRO_CONTRACT_RE, MICRO_PERMISSION_RE } from '../src/risk-signals.js'

/** 公开面分类器夹具（micro-contract-and-hunk-noise）：应用型仓（private 无入口）——内部组件非公开面。 */
function makeAppFace() {
  const dir = mkdtempSync(join(tmpdir(), 'micro-esc-app-'))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'web-app', private: true }))
  return dir
}
/** 库型仓夹具：src/index.ts 为公开入口（exports/main 指向 dist/index.js，源码入口经 re-export 暴露）。 */
function makeLibFace() {
  const dir = mkdtempSync(join(tmpdir(), 'micro-esc-lib-'))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'my-lib', main: './dist/index.js', exports: { '.': { import: './dist/index.js', types: './dist/index.d.ts' } } }, null, 2))
  mkdirSync(join(dir, 'src'), { recursive: true })
  writeFileSync(join(dir, 'src', 'index.ts'), "export * from './helpers'\nexport function topLevel() { return 1 }\n")
  writeFileSync(join(dir, 'src', 'helpers.ts'), 'export function helperA() { return 1 }\n')
  return dir
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')

/** Windows 文件句柄延迟（后台子进程/同步器）下 rmSync 可能 EPERM——清理 best-effort。 */
function cleanup(dir) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ } }

function makeRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'micro-esc-'))
  const run = (args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' }).toString().trim()
  run(['init', '-q'])
  run(['config', 'user.email', 't@t'])
  run(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node -e 0"\nchecks:\n  smoke:\n    command: "node -e 0"\n    required: true\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'base\n')
  run(['add', '.'])
  run(['commit', '-q', '-m', 'base'])
  return cwd
}

function cli(cwd, args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd, encoding: 'utf8', timeout: 120_000,
    env: { ...process.env, SILLYSPEC_WATCHER: '0' },
  })
}


/** v2 起草槽作答（照抄 flow-protocol 夹具约定）——design 五节 + FR 行为句 + 测试绑定行。 */
function fillDesignSlotsV2(cwd, change) {
  const base = join(cwd, '.sillyspec', 'changes', change)
  const dp = join(base, 'design.md')
  const rp = join(base, 'requirements.md')
  const dText = readFileSync(dp, 'utf8')
  if (/<!--AGENT:槽\d+/.test(dText)) {
    writeFileSync(dp, dText.replace(/(<!--AGENT:槽\d+[^\n]*-->)/g, '$1\n不适用：协议测试夹具——一行作答即合规'))
    writeFileSync(rp, readFileSync(rp, 'utf8')
      .replace(/(<!--AGENT:FR区[^\n]*-->)/g, '$1\n### FR-01: 协议测试夹具行为\nGiven 轻量变更在跑\nWhen flow done 执行\nThen 全部子步通过')
      .replace(/(<!--AGENT:测试绑定FR-\d+[^\n]*-->)/g, '$1\n不适用：协议测试夹具——无独立测试面'))
  } else {
    const lines = dText.split('\n')
    const out = []
    for (const ln of lines) {
      out.push(ln)
      if (/^(本变更怎么解决问题|动哪些函数|逐行列出|1\. 乱序|2\. 并发写|3\. 切换|4\. 作用域|本方案最大的风险)([^\n]*)$/.test(ln)) {
        out.push('不适用：协议测试夹具——一行作答即合规')
      }
    }
    writeFileSync(dp, out.join('\n'))
    writeFileSync(rp, readFileSync(rp, 'utf8')
      .replace(/^- （待撰写.*$/gm, '- 系统 MUST 达成该条标准行为（协议夹具行为句）')
      .replace(/^FR-\d{2}: （待填.*$/gm, (m) => m.split(':')[0] + ': 不适用：协议测试夹具——无独立测试面'))
  }
}

test('evaluateMicroEscalation：上下文行不命中；±行内容信号 / 完整清单路径信号 / 测试文件 / 越界 / patchUnavailable', () => {
  // 公开面分类器需 cwd 判定（无 cwd 保守升档，micro-contract-and-hunk-noise 契约）：内部组件用应用型仓，公开入口用库型仓
  const appCwd = makeAppFace()
  const libCwd = makeLibFace()
  try {
  // 上下文行（无 +/-）含 role/policy 等词 → 不命中
  const ctx = ' context role policy permission auth\n+const x = 1\n'
  assert.equal(evaluateMicroEscalation({ patchText: ctx, frozenFiles: ['src/a.js'], scope: [], cwd: appCwd }).escalate, false)
  // 公共入口路径新增导出声明命中内容信号（DECLARATION_RE）；普通实现文件内新增 export 不单独升档（D-018@v1）
  const decl = evaluateMicroEscalation({ patchText: segMod('src/index.ts', '@@ -1,0 +2 @@\n+export function f() {}\n'), frozenFiles: ['src/index.ts'], scope: [], cwd: libCwd })
  assert.ok(decl.escalate)
  assert.ok(decl.reasons.some((r) => r.includes('DECLARATION_RE')))
  const innerExport = evaluateMicroEscalation({ patchText: segMod('src/components/X.tsx', '@@ -1,0 +2 @@\n+export function verifyOutcome() {}\n'), frozenFiles: ['src/components/X.tsx'], scope: [], cwd: appCwd })
  assert.equal(innerExport.escalate, false, '普通实现文件新增内部 export 不单独升档')
  // 路径信号扫完整冻结文件清单（即使 diff 内容无 +/- 命中）
  const pathHit = evaluateMicroEscalation({ patchText: '+const x = 1\n', frozenFiles: ['migrations/001.sql'], scope: [] })
  assert.ok(pathHit.reasons.some((r) => r.startsWith('path_signal:')))
  // 测试文件
  assert.ok(evaluateMicroEscalation({ patchText: '+const x = 1\n', frozenFiles: ['test/a.test.mjs'], scope: [] }).reasons.includes('touches_test_files'))
  // 越界声明范围
  const inScope = evaluateMicroEscalation({ patchText: '+const x = 1\n', frozenFiles: ['src/a.js'], scope: ['src/a.js'] })
  assert.equal(inScope.escalate, false)
  const outScope = evaluateMicroEscalation({ patchText: '+const x = 1\n', frozenFiles: ['other/b.js'], scope: ['src/a.js'] })
  assert.ok(outScope.reasons.some((r) => r.startsWith('out_of_scope:')))
  // 范围未声明 = advisory 不升档
  assert.equal(evaluateMicroEscalation({ patchText: '+const x = 1\n', frozenFiles: ['other/b.js'], scope: [] }).escalate, false)
  // patch unavailable → 升档
  assert.ok(evaluateMicroEscalation({ patchUnavailable: true }).reasons.includes('patch_unavailable'))
  } finally { cleanup(appCwd); cleanup(libCwd) }
})

test('escalateToV3：写 escalated_from_micro + 删 mode + 清 spec_approved + ledger 4→3 删 mode + 补 v3 骨架', async () => {
  const specBase = mkdtempSync(join(tmpdir(), 'micro-esc-unit-'))
  try {
    const change = '2026-09-01-micro-u'
    const changeDir = join(specBase, 'changes', change)
    mkdirSync(changeDir, { recursive: true })
    const microAnchor = { title: '标题', input: '输入', criteria: [], scope: [], approach: '', risk: '', checks: [] }
    writeFileSync(join(changeDir, 'flow-state.yaml'), yaml.dump({
      tier: 'thin', legacy_fallback: false, mode: 'micro', micro_anchor: microAnchor,
      routing: { decided_by: 'auto', selected: 'micro', basis: 'b', authorization: 'auto-default', recorded_at: 't' },
      spec_approved: true, spec_baseline: { kind: 'micro', tasks_head_sha256: 'a', anchor_sha256: 'b' },
      substeps: { artifacts: 'done', ledger: 'done' }, auto_ticked: true,
    }))
    writeFileSync(join(changeDir, 'tasks.md'), '---\nauthor: t\n---\n\n# 任务清单\n\n- [x] task-01: 做事\n')
    const runtimeRoot = join(specBase, '.runtime')
    const ledgerPath = runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`)
    mkdirSync(dirname(ledgerPath), { recursive: true })
    writeFileSync(ledgerPath, JSON.stringify({ schemaVersion: 4, mode: 'micro', change, anchor: microAnchor }, null, 2))
    const r = await escalateToV3({ changeDir, runtimeRoot, change, reasons: ['content_signal:ENTRY_RE', 'touches_test_files'] })
    assert.equal(r.migrated, true)
    const st = yaml.load(readFileSync(join(changeDir, 'flow-state.yaml'), 'utf8'))
    assert.equal('mode' in st, false)
    assert.ok(st.escalated_from_micro)
    assert.equal(st.spec_approved, false)
    assert.equal(st.escalated_to, 'v3', 'escalated_to 落盘 v3')
    assert.equal(st.risk_recheck.status, 'escalated')
    assert.deepEqual(st.risk_recheck.escalate_reasons, ['content_signal:ENTRY_RE', 'touches_test_files'], 'escalate_reasons 数组落盘')
    assert.equal(st.routing.selected, 'micro', 'routing.selected 保持立项值不被改写')
    const led = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    assert.equal(led.schemaVersion, 3)
    assert.equal('mode' in led, false)
    for (const f of ['proposal.md', 'requirements.md', 'design.md']) assert.ok(existsSync(join(changeDir, f)), `${f} 应补出`)
    // 无 micro_anchor 内容（approach/risk 为空）→ 普通骨架，不含升档继承注记
    assert.ok(!readFileSync(join(changeDir, 'design.md'), 'utf8').includes('升档继承（micro 做法声明）'), '空 anchor 不回填 approach')
  } finally {
    rmSync(specBase, { recursive: true, force: true })
  }
})

test('escalateToV3：骨架回填 micro_anchor——proposal/requirements/design 含 title/input/criteria/scope/approach/risk，四维节逐字原文在场，verify-drafts 结构通过', async () => {
  const specBase = mkdtempSync(join(tmpdir(), 'micro-esc-backfill-'))
  try {
    const change = '2026-09-01-micro-bf'
    const changeDir = join(specBase, 'changes', change)
    mkdirSync(changeDir, { recursive: true })
    const anchor = {
      title: '变更卡片验证状态着色修正',
      input: '变更卡片验证状态着色修正；动机：验证结果色与状态不一致。\n\n成功标准：\n- 着色与验证状态一致\n- 既有组件测试通过',
      criteria: ['着色与验证状态一致', '既有组件测试通过'],
      scope: ['frontend/src/components/card.tsx', 'frontend/src/__tests__/card.test.tsx'],
      approach: '在 OutcomeBadge 内按 verifyOutcome 映射色调，测试同步断言。',
      risk: '内部辅助函数命名与既有导出冲突。',
      checks: [],
    }
    writeFileSync(join(changeDir, 'flow-state.yaml'), yaml.dump({ tier: 'thin', legacy_fallback: false, mode: 'micro', micro_anchor: anchor, spec_approved: true, substeps: { artifacts: 'done', ledger: 'done' }, auto_ticked: true }))
    const tasksText = '---\nauthor: t\n---\n\n# 任务清单\n\n- [x] task-01: 做事\n'
    writeFileSync(join(changeDir, 'tasks.md'), tasksText)
    const runtimeRoot = join(specBase, '.runtime')
    const ledgerPath = runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`)
    mkdirSync(dirname(ledgerPath), { recursive: true })
    writeFileSync(ledgerPath, JSON.stringify({ schemaVersion: 4, mode: 'micro', change, anchor }, null, 2))
    const r = await escalateToV3({ changeDir, runtimeRoot, change })
    assert.equal(r.migrated, true)
    // proposal：title + 原话动机 + 成功标准
    const proposal = readFileSync(join(changeDir, 'proposal.md'), 'utf8')
    assert.ok(proposal.includes(anchor.title), 'proposal 含 title')
    assert.ok(proposal.includes('验证结果色与状态不一致'), 'proposal 含 input 原话')
    assert.ok(proposal.includes(anchor.criteria[0]) && proposal.includes(anchor.criteria[1]), 'proposal 含成功标准')
    // requirements：FR 标题锚 = criteria 逐字
    const req = readFileSync(join(changeDir, 'requirements.md'), 'utf8')
    assert.ok(req.includes(`### FR-01: ${anchor.criteria[0]}`) && req.includes(`### FR-02: ${anchor.criteria[1]}`), 'requirements FR 标题来自 criteria')
    // design：approach / 风险自判预填 / scope 清单 / 四维节逐字原文 / risk 初稿
    const design = readFileSync(join(changeDir, 'design.md'), 'utf8')
    assert.ok(design.includes(`升档继承（micro 做法声明）：${anchor.approach}`), 'design 做法概述含 approach')
    assert.ok(design.includes('| 风险与死路 | 相关 | micro 风险声明升档继承'), '风险自判表预填风险与死路=相关')
    for (const p of anchor.scope) assert.ok(design.includes(`| 修改 | ${p} | micro scope 声明 |`), `清单含 scope ${p}`)
    for (const s of DESIGN_QUESTIONS.sections.filter((x) => x.key !== 'approach')) {
      assert.ok(design.includes(`## ${s.heading}`), `含维度节 ${s.heading}`)
      for (const q of s.lines) assert.ok(design.includes(`> ${q}`), `含逐字问题原文：${q.slice(0, 24)}…`)
    }
    assert.ok(design.includes(`${anchor.risk}（升档继承自 micro 风险声明`), '风险与死路节含 risk 初稿（普通行=实质作答）')
    // tasks.md 不被覆盖；ledger 首版即回填版 + 补 v3 轨 designQuestions 锚
    assert.equal(readFileSync(join(changeDir, 'tasks.md'), 'utf8'), tasksText, 'tasks.md 原样')
    const led = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    assert.equal(led.schemaVersion, 3)
    assert.deepEqual(led.anchor.designQuestions, DESIGN_QUESTIONS, 'ledger 补 v3 轨 designQuestions（升档后契约对账/入口表门同口径）')
    assert.equal(isContractFormatGeneration(led.anchor), true, '升档后 done 契约对账启用（动词前缀代别判定）')
    assert.equal(isEntryTableGeneration(led.anchor), true, '升档后入口表门启用（第五节代别判定）')
    assert.deepEqual(led.anchor.criteria, anchor.criteria)
    assert.ok(led.files['design.md'].text.includes(anchor.approach), 'ledger 首版即回填版（editRatio 不被污染）')
    // verify-drafts 同判定：design 结构项全过，只剩三行相关性（design）与测试绑定槽（requirements）待 agent 决策
    const v = verifyFlowDrafts({ changeDir, change, runtimeRoot, repair: false })
    assert.equal(v.applicable, true)
    assert.equal(v.schema, 3)
    const designViol = v.violations.filter((s) => s.startsWith('design'))
    const designJoined = designViol.join('\n')
    for (const bad of ['缺少问题原文', '未作答', '缺少相关维度节', '重复受管标题', '块被修改', '块缺失']) assert.ok(!designJoined.includes(bad), `design 结构违规不应出现：${bad}（实际：${designJoined}）`)
    for (const viol of designViol) assert.ok(/相关性未填|依据为空/.test(viol), `design 只允许待 agent 决策的相关性行：${viol}`)
    assert.equal(designViol.length, 1, `design 待填项应合并为一条风险自判 invalid（实际 ${designViol.length}）：${designJoined}`)
    assert.equal((designJoined.match(/相关性未填/g) || []).length, 3, '恰三维度相关性待填')
    assert.equal((designJoined.match(/依据为空/g) || []).length, 3, '恰三维度依据待填')
    for (const viol of v.violations.filter((s) => !s.startsWith('design'))) assert.ok(/验证方式未作答/.test(viol), `requirements 只允许验证方式槽待填：${viol}`)
  } finally {
    rmSync(specBase, { recursive: true, force: true })
  }
})

test('升档 e2e：命中信号 → flow done 升档（exit 1）→ 无 mode / escalated_from_micro / ledger 3 / v3 骨架；未重新 approve 入口门拒收', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-09-01-micro-esc'
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', '修复测试流程中的一个小问题示例'])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'index.js'), 'export const a = 1\n')
    execFileSync('git', ['-C', cwd, 'add', 'src/index.js'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `feat: x (${change})`])
    const d = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d.status, 1, `应升档 exit 1：${d.stdout}\n${d.stderr}`)
    assert.match(d.stdout + d.stderr, /自动升档/)
    const changeDir = join(cwd, '.sillyspec', 'changes', change)
    const st = yaml.load(readFileSync(join(changeDir, 'flow-state.yaml'), 'utf8'))
    assert.equal('mode' in st, false)
    assert.ok(st.escalated_from_micro)
    assert.equal(st.spec_approved, false)
    assert.equal(st.escalated_to, 'v3', 'escalated_to: v3 落盘')
    assert.ok(Array.isArray(st.risk_recheck.escalate_reasons) && st.risk_recheck.escalate_reasons.length > 0, 'escalate_reasons 数组落盘')
    assert.ok((d.stdout + d.stderr).includes(st.risk_recheck.escalate_reasons[0]), 'reasons 与 console 输出一致')
    assert.equal(st.routing?.selected, 'micro', 'selected 保持立项值不被改写')
    const led = JSON.parse(readFileSync(runtimeStatePath(join(cwd, '.sillyspec', '.runtime'), `draft-ledger-${change}.json`), 'utf8'))
    assert.equal(led.schemaVersion, 3)
    assert.equal('mode' in led, false)
    for (const f of ['proposal.md', 'requirements.md', 'design.md']) assert.ok(existsSync(join(changeDir, f)), `${f} 已补出`)
    // 未重新 approve → 入口门拒收
    const d2 = cli(cwd, ['flow', 'done', '--change', change])
    assert.equal(d2.status, 1)
    assert.match(d2.stdout + d2.stderr, /spec (断点)?未批准|spec 断点已撤销/)
    // 升档后禁止 unattested / --self-approved 批准通道
    const noFlag = cli(cwd, ['flow', 'approve', '--change', change])
    assert.equal(noFlag.status, 2, '升档后无通道 approve 必须拒绝（防自批）')
    assert.match(noFlag.stderr, /升档后必须先由用户确认|禁止无通道/)
    const selfAp = cli(cwd, ['flow', 'approve', '--change', change, '--self-approved'])
    assert.equal(selfAp.status, 2, '升档后 --self-approved 必须拒绝')
    // design 未填 → flow approve（v3 verifyThinDocsV3）拒收
    const ap = cli(cwd, ['flow', 'approve', '--change', change, '--user-confirmed'])
    assert.equal(ap.status, 1, `${ap.stdout}\n${ap.stderr}`)
  } finally {
    cleanup(cwd)
  }
})

test('MICRO_CONTRACT_RE / MICRO_PERMISSION_RE：内部 type/function 声明不命中、导出与公开声明命中；DECLARATION_RE / PERMISSION_RE 原样', () => {
  // 上级实证的前端组件内部实现（2026-12-23-micro-card-verify-status-color 真实 patch）不再触发
  for (const s of ['+type VerifyTone = "passed" | "failed" | "skipped";', '+function verifyOutcome(x) {', '+function OutcomeBadge() {', '+const x = 1', '+interface Inner { a: number }', '+def _private():', '+func helper() {']) {
    assert.equal(MICRO_CONTRACT_RE.test(s), false, `内部声明不应命中：${s}`)
  }
  // 原 DECLARATION_RE 对内部 function/type 声明仍命中——risk-recheck（v3 非 micro）口径零变化
  assert.equal(DECLARATION_RE.test('+function verifyOutcome(x) {'), true, '原 DECLARATION_RE 对内部 function 仍命中')
  assert.equal(DECLARATION_RE.test('+type VerifyTone = "passed"'), true, '原 DECLARATION_RE 对内部 type 仍命中')
  for (const s of ['+export function f() {}', '+export default function App() {', '+export const a = 1', '+export type Foo = string', '+export { a, b }', '+module.exports = x', '+exports.foo = bar', '+public class Foo', '+def public_fn():', '+func Exported() {']) {
    assert.equal(MICRO_CONTRACT_RE.test(s), true, `导出/公开声明应命中：${s}`)
  }
  // 权限：裸 auth/role 不命中（用户裁决 D-001@v1）；权限原语命中；原 PERMISSION_RE 对裸 role 仍命中
  for (const s of ['+const role = useRole()', "+const auth = 'x'", '+<div role="button">', '+const userRole = role']) {
    assert.equal(MICRO_PERMISSION_RE.test(s), false, `裸 role/auth 不应命中：${s}`)
  }
  for (const s of ['+permission.can("edit")', '+authorize(user)', '+const acl = []', '+policy.check()', '+grant(x)', '+revoke(x)']) {
    assert.equal(MICRO_PERMISSION_RE.test(s), true, `权限原语应命中：${s}`)
  }
  assert.equal(PERMISSION_RE.test('+const role = useRole()'), true, '原 PERMISSION_RE 常量与行为不变（risk-recheck 消费面）')
})

// ── 2026-12-24-micro-escalation-governance：测试文件策略 + 收窄信号接入 ──
/** git diff 段构造器（-U0 形态）。 */
const segMod = (p, body) => `diff --git a/${p} b/${p}\nindex 1111111..2222222 100644\n--- a/${p}\n+++ b/${p}\n${body}`
const segAdd = (p, body) => `diff --git a/${p} b/${p}\nnew file mode 100644\nindex 0000000..2222222\n--- /dev/null\n+++ b/${p}\n${body}`
const segDel = (p, body) => `diff --git a/${p} b/${p}\ndeleted file mode 100644\nindex 1111111..0000000\n--- a/${p}\n+++ /dev/null\n${body}`
const segRen = (o, n, body) => `diff --git a/${o} b/${n}\nsimilarity index 90%\nrename from ${o}\nrename to ${n}\nindex 1111111..2222222 100644\n--- a/${o}\n+++ b/${n}\n${body}`
const T = 'src/__tests__/card.test.tsx'
const BIZ = 'src/components/card.tsx'

test('classifyTestFileEdits：无弱化的既有断言修改不升档；用例净减 / 断言净减 / skip-only-todo-xfail 标记升档；新增测试文件不升档；删除 / 重命名 / 测试基础设施 / 不可切分保守升档', () => {
  // 无弱化：同步断言值 + 新增一个用例
  const ok = classifyTestFileEdits({ files: [T], patchText: segMod(T, '@@ -10 +10 @@\n-  expect(x).toBe(1)\n+  expect(x).toBe(2)\n@@ -20,0 +21 @@\n+  it("renders new", () => {})\n') })
  assert.equal(ok.escalate, false)
  assert.deepEqual(ok.clearedFiles, [T])
  assert.ok(ok.checkedSignals.includes(`test_edit_checked:${T}`))
  // 用例净减
  const fewerCases = classifyTestFileEdits({ files: [T], patchText: segMod(T, '@@ -20 +19,0 @@\n-  it("old", () => {})\n') })
  assert.equal(fewerCases.escalate, true)
  assert.ok(fewerCases.checkedSignals.some((s) => s.startsWith(`test_file:weakened:${T}:`) && s.includes('cases-net-decrease')))
  // 断言净减（删 2 加 1）
  const fewerAsserts = classifyTestFileEdits({ files: [T], patchText: segMod(T, '@@ -10,2 +10 @@\n-  expect(a).toBe(1)\n-  expect(b).toBe(2)\n+  expect(a).toBe(1)\n') })
  assert.equal(fewerAsserts.escalate, true)
  assert.ok(fewerAsserts.checkedSignals.some((s) => s.includes('asserts-net-decrease')))
  // 标记（+ 行）
  for (const marker of ['+  it.skip("x", () => {})', '+  test.only("x", () => {})', '+  it.todo("x")', '+  it.fails("x", () => {})', '+@pytest.mark.skip(reason="x")', '+def test_y():', '+xit("x", () => {})']) {
    const m = classifyTestFileEdits({ files: [T], patchText: segMod(T, `@@ -20,0 +21 @@\n${marker}\n`) })
    if (marker === '+def test_y():') { assert.equal(m.escalate, false, `新增 python 用例不是弱化：${marker}`); continue }
    assert.equal(m.escalate, true, `弱化标记应升档：${marker}`)
  }
  // 新增测试文件 = 纯增量 → 不单独升档（clearedFiles 含之，其 + 行进白名单不参与内容信号）；删除 / 重命名 → 升档
  const addedTest = classifyTestFileEdits({ files: ['test/new.test.mjs'], patchText: segAdd('test/new.test.mjs', '@@ -0,0 +1 @@\n+test("a", () => {})\n') })
  assert.equal(addedTest.escalate, false, '新增测试文件不单独升档')
  assert.deepEqual(addedTest.clearedFiles, ['test/new.test.mjs'])
  assert.ok(addedTest.checkedSignals.includes('test_file:added:test/new.test.mjs'))
  assert.equal(classifyTestFileEdits({ files: ['test/old.test.mjs'], patchText: segDel('test/old.test.mjs', '@@ -1 +0,0 @@\n-test("a", () => {})\n') }).escalate, true)
  assert.equal(classifyTestFileEdits({ files: ['test/renamed.test.mjs'], patchText: segRen('test/orig.test.mjs', 'test/renamed.test.mjs', '@@ -1 +1 @@\n-test("a", () => {})\n+test("a2", () => {})\n') }).escalate, true)
  // 测试基础设施（测试路径下非用例文件：脚本/夹具/白名单）→ 升档（独立 reason，不用 touches_test_files）
  const infra = classifyTestFileEdits({ files: ['test/check-syntax.mjs'], patchText: segMod('test/check-syntax.mjs', '@@ -1 +1 @@\n+const whitelist = 1\n') })
  assert.equal(infra.escalate, true, '修改测试基础设施应升档')
  assert.ok(infra.checkedSignals.includes('test_infra_changed:test/check-syntax.mjs'))
  assert.equal(infra.findings[0].type, 'test_infra')
  // 断言净减归 user-confirm 并带增删证据样例
  assert.equal(fewerAsserts.findings.find((x) => x.rule === 'test-asserts-decrease').decision, 'user-confirm')
  assert.ok(fewerAsserts.findings.find((x) => x.rule === 'test-asserts-decrease').evidence.some((e) => e.startsWith('- expect(b)')))
  assert.ok(fewerAsserts.findings.find((x) => x.rule === 'test-asserts-decrease').evidence.some((e) => e.startsWith('+ expect(a)')))
  // 不可切分（无 diff --git 头）→ 保守升档
  assert.equal(classifyTestFileEdits({ files: [T], patchText: '+const x = 1\n' }).escalate, true)
  // 段缺失（清单含测试路径但 patch 无该段）→ 保守升档
  assert.equal(classifyTestFileEdits({ files: [T], patchText: segMod('src/other.tsx', '+x\n') }).escalate, true)
  // 无测试文件 → 不升档、零留痕
  const none = classifyTestFileEdits({ files: [BIZ], patchText: segMod(BIZ, '+x\n') })
  assert.equal(none.escalate, false)
  assert.deepEqual(none.checkedSignals, [])
})

test('evaluateMicroEscalation 接入：上级真实形态复刻——同步测试断言 + 组件内新增 type/function 不升档；export 声明仍升档；放行测试文件的行不进内容信号', () => {
  // 公开面分类器需 cwd 判定（main 契约）：内部组件用应用型仓，公开入口用库型仓
  const appCwd = makeAppFace()
  const libCwd = makeLibFace()
  try {
  // 2026-12-23-micro-card-verify-status-color 真实 patch 形态：业务文件新增内部 type/function + 测试同步断言
  const biz = segMod(BIZ, '@@ -1,0 +2,3 @@\n+type VerifyTone = "passed" | "failed" | "skipped";\n+function verifyOutcome(x) { return x }\n+function OutcomeBadge() { return null }\n')
  const tst = segMod(T, '@@ -10 +10 @@\n-  expect(tone).toBe("x")\n+  expect(tone).toBe("passed")\n')
  const scope = [BIZ, T]
  const ok = evaluateMicroEscalation({ patchText: biz + tst, frozenFiles: [BIZ, T], scope, cwd: appCwd })
  assert.equal(ok.escalate, false, `真实形态应留在 micro：${JSON.stringify(ok.reasons)}`)
  assert.ok(ok.checkedSignals.includes(`test_edit_checked:${T}`))
  assert.ok(ok.checkedSignals.includes('DECLARATION_RE:micro-narrow'), '内容信号标注 micro 收窄实现')
  // 普通实现文件新增内部 export（Round4 复刻：export function verifyOutcome）→ 不单独升档（D-018@v1）
  const internalExp = segMod(BIZ, '@@ -1,0 +2 @@\n+export function verifyOutcome(x) { return x }\n')
  const rInner = evaluateMicroEscalation({ patchText: internalExp + tst, frozenFiles: [BIZ, T], scope, cwd: appCwd })
  assert.equal(rInner.escalate, false, `内部 export 不应误升档：${JSON.stringify(rInner.reasons)}`)
  // 公共入口文件新增导出声明 → 仍升档（reason 类别名沿用 DECLARATION_RE）
  const exp = segMod('src/index.ts', '@@ -1,0 +2 @@\n+export function verifyOutcome(x) { return x }\n')
  const r2 = evaluateMicroEscalation({ patchText: exp + tst, frozenFiles: ['src/index.ts', T], scope: ['src/index.ts', T], cwd: libCwd })
  assert.equal(r2.escalate, true)
  assert.ok(r2.reasons.includes('content_signal:DECLARATION_RE'))
  // 放行测试文件的行不进内容信号：断言里出现 permission（权限原语词）不击穿放行；业务文件含裸 role 不升档
  const tstPerm = segMod(T, '@@ -10 +10 @@\n-  expect(permission).toBe(false)\n+  expect(permission).toBe(true)\n')
  const bizRole = segMod(BIZ, '@@ -1,0 +2 @@\n+const role = useRole();\n')
  const r3 = evaluateMicroEscalation({ patchText: bizRole + tstPerm, frozenFiles: [BIZ, T], scope })
  assert.equal(r3.escalate, false, `裸 role 与放行测试行的 permission 词不应升档：${JSON.stringify(r3.reasons)}`)
  // 业务文件出现权限原语 → 升档（类别名 PERMISSION_RE）
  const bizPerm = segMod(BIZ, '@@ -1,0 +2 @@\n+authorize(user);\n')
  assert.ok(evaluateMicroEscalation({ patchText: bizPerm + tst, frozenFiles: [BIZ, T], scope }).reasons.includes('content_signal:PERMISSION_RE'))
  // 不可切分 patch + 测试文件 → 精确 touches_test_files（既有断言口径）
  const r4 = evaluateMicroEscalation({ patchText: '+const x = 1\n', frozenFiles: [T], scope: [] })
  assert.ok(r4.reasons.includes('touches_test_files'))
  // 可切分但测试文件被删除 → 仍是精确 touches_test_files
  const r5 = evaluateMicroEscalation({ patchText: segDel(T, '@@ -1 +0,0 @@\n-test("a", () => {})\n'), frozenFiles: [T], scope })
  assert.ok(r5.reasons.includes('touches_test_files'))
  assert.ok(r5.checkedSignals.some((s) => s.startsWith(`test_file:deleted:${T}`)))
  } finally { cleanup(appCwd); cleanup(libCwd) }
})

// ── 2026-12-29-minimum-sufficient-routing task-02：escalated_to: thick 两条升厚路径 ──

test('失败升厚路径写 escalated_to: thick 且 routing.selected 不改写', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'micro-thick-'))
  try {
    const run = (args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' }).toString().trim()
    run(['init', '-q'])
    run(['config', 'user.email', 't@t'])
    run(['config', 'user.name', 't'])
    mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: node -e "0"\nflow:\n  mode: thin\n')
    writeFileSync(join(cwd, 'base.txt'), 'base\n')
    run(['add', '.'])
    run(['commit', '-q', '-m', 'base'])
    const change = '2026-12-29-fail-upgrade'
    const s = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--no-review', '--change', change, '--input', '轻量变更实测失败自动升厚留痕用例\n成功标准：\n- 失败升厚写 escalated_to thick'])
    assert.equal(s.status, 0, `start 失败: ${s.stdout}\n${s.stderr}`)
    writeFileSync(join(cwd, 'work.test.mjs'), "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('flip', () => { assert.ok(false, '故意失败') })\n")
    run(['add', 'work.test.mjs'])
    run(['commit', '-q', '-m', `work (${change} task-01)`])
    fillDesignSlotsV2(cwd, change)
    const ap = cli(cwd, ['flow', 'approve', '--change', change])
    assert.equal(ap.status, 0, `approve 失败: ${ap.stdout}\n${ap.stderr}`)
    delete process.env.NODE_TEST_CONTEXT
    const d = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
    assert.equal(d.status, 1, `实测失败应 exit 1: ${d.stdout}\n${d.stderr}`)
    const st = yaml.load(readFileSync(join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml'), 'utf8'))
    assert.equal(st.tier, 'thick', '失败自动升厚 tier=thick')
    assert.equal(st.escalated_to, 'thick', '失败升厚路径写 escalated_to: thick')
    assert.match(String(st.upgrade_reason || ''), /失败自动升厚/)
    assert.equal(st.routing?.selected, 'thin', 'selected 保持立项值')
  } finally {
    cleanup(cwd)
  }
})

test('distill 异态升厚路径写 escalated_to: thick', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'micro-distill-'))
  try {
    const run = (args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' }).toString().trim()
    run(['init', '-q'])
    run(['config', 'user.email', 't@t'])
    run(['config', 'user.name', 't'])
    mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
    writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: node -e "0"\nflow:\n  mode: thin\n')
    writeFileSync(join(cwd, 'base.txt'), 'base\n')
    run(['add', '.'])
    run(['commit', '-q', '-m', 'base'])
    const change = '2026-12-29-distill-upgrade'
    const s = cli(cwd, ['flow', 'start', '--doc-protocol', 'v2', '--no-review', '--change', change, '--input', '蒸馏异态自动升厚留痕用例标题\n成功标准：\n- 蒸馏异态写 escalated_to thick'])
    assert.equal(s.status, 0, `start 失败: ${s.stdout}\n${s.stderr}`)
    // 缺字段 rejected 否决 → distill needsWait 非空（异态）
    writeFileSync(join(cwd, '.sillyspec', 'changes', change, 'decisions.md'), [
      '# 决策记录', '',
      '## D-001@v1 缺字段的否决',
      '- 状态：rejected',
      '- 类型：architecture',
      '- 模块域：core-engine',
      '- 答案：某方案被否', '',
    ].join('\n') + '\n')
    writeFileSync(join(cwd, 'work.txt'), 'done\n')
    run(['add', 'work.txt'])
    run(['commit', '-q', '-m', `work (${change} task-01)`])
    fillDesignSlotsV2(cwd, change)
    const ap = cli(cwd, ['flow', 'approve', '--change', change])
    assert.equal(ap.status, 0, `approve 失败: ${ap.stdout}\n${ap.stderr}`)
    delete process.env.NODE_TEST_CONTEXT
    const d = cli(cwd, ['flow', 'done', '--acceptance', 'skip', '--change', change])
    const srcDir = join(cwd, '.sillyspec', 'changes', change)
    let stateDir = srcDir
    if (!existsSync(join(srcDir, 'flow-state.yaml'))) {
      const arch = join(cwd, '.sillyspec', 'changes', 'archive')
      const hit = existsSync(arch) ? readdirSync(arch).find((n) => n.includes(change)) : null
      if (hit) stateDir = join(arch, hit)
    }
    assert.ok(existsSync(join(stateDir, 'flow-state.yaml')), `flow-state 可读（done status=${d.status}）: ${d.stdout}\n${d.stderr}`)
    const st = yaml.load(readFileSync(join(stateDir, 'flow-state.yaml'), 'utf8'))
    assert.equal(st.tier, 'thick', '蒸馏异态升厚 tier=thick')
    assert.equal(st.escalated_to, 'thick', '蒸馏异态路径写 escalated_to: thick')
    assert.match(String(st.upgrade_reason || ''), /distill 异态/)
  } finally {
    cleanup(cwd)
  }
})


test('越界预检升档 reasons 并集内容信号（D-018@v2）：scope 外文件 + 既有导出改名 → escalate_reasons 同含 out_of_scope 与 DECLARATION_RE；next 指向 approve --user-confirmed', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-09-01-micro-oos-union'
    // 既有公共导出（立项前已存在）
    writeFileSync(join(cwd, 'lib.js'), 'export function oldName() { return 1 }\n')
    execFileSync('git', ['-C', cwd, 'add', 'lib.js'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', 'lib'])
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', '越界并集内容信号升档验收标题\n\n成功标准：\n- reasons 同含越界与声明信号', '--route-basis', '局部改动；契约评估：无契约变化（局部修正不改变接口与外部行为）', '--scope', 'lib.js'])
    assert.equal(s.status, 0, s.stderr)
    // 改既有导出（内容信号）+ 新增 scope 外文件（越界）→ 同一提交
    writeFileSync(join(cwd, 'lib.js'), 'export function newName() { return 1 }\n')
    mkdirSync(join(cwd, 'docs'), { recursive: true })
    writeFileSync(join(cwd, 'docs', 'x.md'), 'x\n')
    execFileSync('git', ['-C', cwd, 'add', 'lib.js', 'docs/x.md'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `feat: rename + doc (${change})`])
    const d = cli(cwd, ['flow', 'done', '--change', change, '--verify', 'node -e 0'])
    assert.equal(d.status, 1, `应升档 exit 1：${d.stdout}\n${d.stderr}`)
    const out = d.stdout + d.stderr
    assert.match(out, /自动升档/, '升档发生')
    const st = yaml.load(readFileSync(join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml'), 'utf8'))
    const reasons = st.risk_recheck?.escalate_reasons || []
    assert.ok(reasons.some((r) => String(r).startsWith('out_of_scope:')), `越界原因在场：${reasons}`)
    assert.ok(reasons.includes('content_signal:DECLARATION_RE'), `内容信号并集报出（不得被越界短路）：${reasons}`)
    assert.match(out, /同时命中：[^\n]*DECLARATION_RE/, 'console 明示同时命中')
    assert.match(out, /即使补全 scope 也不满足 Micro 条件/, '告知补 scope 不可回 micro')
    // 升档后 next 指向 approve --user-confirmed（不得指向 flow done）
    const nx = cli(cwd, ['next', '--change', change])
    assert.equal(nx.status, 0, nx.stderr)
    // 升档后 next 的状态/下一步须指向用户显式确认（main 2026-12-30-micro-escalation-precheck-recovery FR-04：
    // verify-drafts 自查 + flow approve --user-confirmed），不得误报归档相 / flow done
    const nxOut = nx.stdout + nx.stderr
    assert.match(nxOut, /micro 已升档 v3（待用户确认升档与规格/, '状态指向升档后显式确认')
    assert.doesNotMatch(nxOut, /③ 归档/, '不得误报归档相')
    assert.match(nxOut.split('\n').filter((l) => l.includes('下一步')).join('\n'), /flow approve --change 2026-09-01-micro-oos-union --user-confirmed/, '下一步指向用户显式确认 --user-confirmed')
  } finally {
    cleanup(cwd)
  }
})


test('D-021@v1 升档态收口：MASTER 骨架形态（无 doc_protocol）升档后重入不得静默归档、不得产生半残归档（复核/批准门先于 review/archive）', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-09-01-micro-esc-nodoc'
    const s0 = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--input', '升档态复核强制验收标题', '--route-basis', '局部改动；契约评估：无契约变化（局部修正不改变接口与外部行为）', '--scope', 'lib.js'])
    assert.equal(s0.status, 0, s0.stderr)
    // MASTER 骨架形态模拟：删 doc_protocol（master 收编 flow-state 不含该键——ctl-master 实证形态）
    const fsPath = join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml')
    writeFileSync(fsPath, readFileSync(fsPath, 'utf8').replace(/^doc_protocol: .*\n/m, ''))
    writeFileSync(join(cwd, 'lib.js'), 'export function newName() { return 1 }\n')
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'a.test.js'), "import { test } from 'node:test'\ntest('x', () => {})\n")
    execFileSync('git', ['-C', cwd, 'add', 'lib.js', 'src/a.test.js'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `feat (${change})`])
    const d1 = cli(cwd, ['flow', 'done', '--change', change, '--verify', 'node -e 0'])
    assert.equal(d1.status, 1, `应升档：${d1.stdout}\n${d1.stderr}`)
    const st1 = yaml.load(readFileSync(fsPath, 'utf8'))
    assert.ok(st1.escalated_from_micro, '升档态在场')
    assert.equal(st1.doc_protocol, undefined, '夹具保持无 doc_protocol（MASTER 骨架形态）')
    // 升档后重入（spec 未补齐）→ 必须被前置门拦，不得静默跳过复核走到归档；归档目录不得出现
    const d2 = cli(cwd, ['flow', 'done', '--change', change, '--verify', 'node -e 0'])
    assert.equal(d2.status, 1, `升档后重入必须被拦：${(d2.stdout + d2.stderr).slice(-400)}`)
    const out2 = d2.stdout + d2.stderr
    assert.doesNotMatch(out2, /归档实际已完成/, '恢复指引不得误报「归档已完成」（D-021 修复面）')
    assert.equal(existsSync(join(cwd, '.sillyspec', 'changes', 'archive', change)), false, '不得静默归档（半残归档禁止产生）')
    const st2 = yaml.load(readFileSync(fsPath, 'utf8'))
    assert.ok(st2.escalated_from_micro, '升档态保持（未清）')
  } finally { cleanup(cwd) }
})

test('D-022@v1 approve 拒 --by（批准人身份取环境，禁 agent 代填他人名）', () => {
  const cwd = makeRepo()
  try {
    const change = '2026-09-01-micro-esc'
    const s = cli(cwd, ['flow', 'start', '--micro', '--change', change, '--authorized', '走 micro', '--input', '修复测试流程中的一个小问题示例'])
    assert.equal(s.status, 0, s.stderr)
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'index.js'), 'export const a = 1\n')
    execFileSync('git', ['-C', cwd, 'add', 'src/index.js'])
    execFileSync('git', ['-C', cwd, 'commit', '-q', '-m', `feat (${change})`])
    cli(cwd, ['flow', 'done', '--change', change]) // 升档
    const r = cli(cwd, ['flow', 'approve', '--change', change, '--user-confirmed', '--by', 'qinyi'])
    assert.equal(r.status, 2, '升档后 --by 必须拒绝（防冒名）')
    const out = r.stdout + r.stderr
    assert.match(out, /不接受 --by|--by/)
    assert.match(out, /真实回复|代填/)
    const fsRaw = readFileSync(join(cwd, '.sillyspec', 'changes', change, 'flow-state.yaml'), 'utf8')
    assert.doesNotMatch(fsRaw, /spec_approved_by: qinyi/, '拒绝后零写入（不得出现冒名批准人）')
  } finally { cleanup(cwd) }
})

// ── 2027-01-01-flow-done-precheck-micro-signals FR-01：内容信号统一剥离注释/字符串 + modified 测试文件审计锁 ──

test('内容信号统一剥离注释与字符串字面量：注释/文案内关键词不升档，真实代码行命中仍升档', () => {
  const appCwd = makeAppFace()
  try {
    const BIZ = 'src/components/card.tsx'
    const noise = [
      segMod(BIZ, '@@ -1,0 +2 @@\n+// 写守卫 不落档案库 grant revoke permission\n'),
      segMod(BIZ, '@@ -1,0 +2 @@\n+/* ALTER TABLE users DROP COLUMN role; authorize(x) */\n'),
      segMod(BIZ, '@@ -1,0 +2 @@\n+const msg = "DROP TABLE users; GRANT ALL; authorize(x); app.get(\'/x\', h); with_for_update"\n'),
      segMod(BIZ, '@@ -1,0 +2 @@\n+const s = `CREATE TABLE t (id int)`\n'),
      segMod(BIZ, '@@ -1,0 +2 @@\n+const x = 1 // ALTER TABLE t; authorize(x)\n'),
    ]
    for (const seg of noise) {
      const r = evaluateMicroEscalation({ patchText: seg, frozenFiles: [BIZ], scope: [BIZ], cwd: appCwd })
      assert.equal(r.escalate, false, `注释/字符串内关键词不应升档：${JSON.stringify(r.reasons)}`)
      assert.ok(r.checkedSignals.includes('comment_masked:content_signals'), 'checkedSignals 留痕 comment_masked')
    }
    const hits = [
      [segMod('src/a.sql', '@@ -1,0 +2 @@\n+CREATE TABLE users (id int);\n'), 'src/a.sql', 'IRREVERSIBLE_DDL_RE'],
      [segMod(BIZ, '@@ -1,0 +2 @@\n+authorize(user)\n'), BIZ, 'PERMISSION_RE'],
      [segMod(BIZ, '@@ -1,0 +2 @@\n+const ac = new AbortController()\n'), BIZ, 'PRIMITIVE_RE'],
      [segMod(BIZ, '@@ -1,0 +2 @@\n+app.get(\'/x\', handler)\n'), BIZ, 'ENTRY_RE'],
    ]
    for (const [seg, f, name] of hits) {
      const r = evaluateMicroEscalation({ patchText: seg, frozenFiles: [f], scope: [f], cwd: appCwd })
      assert.ok(r.reasons.includes(`content_signal:${name}`), `真实代码行应命中 ${name}：${JSON.stringify(r.reasons)}`)
    }
  } finally { cleanup(appCwd) }
})

test('测试文件 modified 无弱化不升档（锁）：同步改断言/改用例标题/同行多断言合并 不升档；弱化仍升档', () => {
  // 同行多断言合并（expect(a)...; expect(b)... 并成一行）不再因按行布尔误报断言净减
  const tst = 'src/__tests__/card.test.tsx'
  const merged = classifyTestFileEdits({
    files: [tst],
    patchText: segMod(tst, '@@ -10,2 +10 @@\n-  expect(a).toBe(1)\n-  expect(b).toBe(2)\n+  expect(a).toBe(1); expect(b).toBe(2)\n'),
  })
  assert.equal(merged.escalate, false, `同行断言合并不应误升档：${JSON.stringify(merged.checkedSignals)}`)
  assert.ok(merged.clearedFiles.includes(tst))
  // 改用例标题（cases 数不变）
  const renamedCase = classifyTestFileEdits({
    files: [tst],
    patchText: segMod(tst, '@@ -1 +1 @@\n-it("old title", () => {\n+it("new title", () => {\n'),
  })
  assert.equal(renamedCase.escalate, false)
  // 同步断言值（断言数不变）
  const syncAssert = classifyTestFileEdits({
    files: [tst],
    patchText: segMod(tst, '@@ -10 +10 @@\n-  expect(x).toBe(1)\n+  expect(x).toBe(2)\n'),
  })
  assert.equal(syncAssert.escalate, false)
  // 无弱化的 modified 测试文件不进入 evaluateMicroEscalation 升档（touches_test_files 不出现）
  const ev = evaluateMicroEscalation({
    patchText: segMod(tst, '@@ -10 +10 @@\n-  expect(x).toBe(1)\n+  expect(x).toBe(2)\n'),
    frozenFiles: [tst], scope: [tst],
  })
  assert.equal(ev.escalate, false, `modified 无弱化不应升档：${JSON.stringify(ev.reasons)}`)
  assert.ok(ev.checkedSignals.some((s) => s.startsWith('test_edit_checked:')))
  // 弱化仍升档：断言净减（真删一条）
  const fewer = classifyTestFileEdits({
    files: [tst],
    patchText: segMod(tst, '@@ -10,2 +10 @@\n-  expect(a).toBe(1)\n-  expect(b).toBe(2)\n+  expect(a).toBe(1)\n'),
  })
  assert.equal(fewer.escalate, true)
  assert.ok(fewer.checkedSignals.some((s) => s.includes('asserts-net-decrease')))
  // 弱化仍升档：新增 skip 标记
  const skip = classifyTestFileEdits({
    files: [tst],
    patchText: segMod(tst, '@@ -20,0 +21 @@\n+  it.skip("x", () => {})\n'),
  })
  assert.equal(skip.escalate, true)
})

// ── P1-15（2027-01-02-micro-escalation-false-positives）：pytest/Go 用例文件识别（FR-01）──
// 用户实测坑：pytest 用例文件（test_*.py）不匹配 JS 形态正则被判「测试基础设施」，
// 任何修改都 test_infra_changed 升档；同批 vitest 文件走 cleared 零信号——两框架判定不一致。

test('pytest 用例文件（test_*.py / *_test.py）与 Go *_test.go 修改追加用例 → 弱化分流 cleared 不升档；vitest/pytest 判定一致（P1-15 坑1）', () => {
  // 用户形态：backend pytest 测试文件追加回归用例（「修复+回归用例」最常见 micro 形态）
  const py = 'backend/tests/test_master_patrol.py'
  const segPy = segMod(py, [
    '@@ -10,2 +10,7 @@',
    ' async def test_existing():',
    '     pass',
    '+',
    '+async def test_reentry_guard():',
    '+    """autoStart 键授权后再入队"""',
    '+    assert patrol.run() == "ok"',
    '+    assert guard.count == 1',
  ].join('\n') + '\n')
  const rPy = evaluateMicroEscalation({ patchText: segPy, frozenFiles: [py], scope: [], cwd: null })
  assert.equal(rPy.escalate, false, `pytest 用例文件追加不升档：${JSON.stringify(rPy.reasons)}`)
  assert.ok(rPy.checkedSignals.includes(`test_edit_checked:${py}`), '走 modified 无弱化 cleared 分流')
  assert.ok(!rPy.reasons.some((x) => x.startsWith('test_infra_changed')), '不再误判测试基础设施')
  // vitest 同形态同判定（两框架一致性）
  const ts = 'web/src/login-flow.test.ts'
  const segTs = segMod(ts, [
    '@@ -10,2 +10,5 @@',
    " it('existing', () => {})",
    '+',
    "+it('reentry guard', async () => {",
    '+    expect(await reentry()).toBe(true)',
    '+})',
  ].join('\n') + '\n')
  const rTs = evaluateMicroEscalation({ patchText: segTs, frozenFiles: [ts], scope: [], cwd: null })
  assert.equal(rTs.escalate, false)
  assert.ok(rTs.checkedSignals.includes(`test_edit_checked:${ts}`))
  // *_test.py 后缀形态同认
  const py2 = 'backend/tests/patrol_test.py'
  const rPy2 = evaluateMicroEscalation({ patchText: segMod(py2, '@@ -0,0 +2 @@\n+def test_x():\n+    assert True\n'), frozenFiles: [py2], scope: [], cwd: null })
  assert.equal(rPy2.escalate, false, '*_test.py 用例形态同认')
  assert.ok(rPy2.checkedSignals.includes(`test_edit_checked:${py2}`))
  // Go *_test.go 编译器强约定同认
  const go = 'backend/internal/patrol_test.go'
  const rGo = evaluateMicroEscalation({ patchText: segMod(go, '@@ -0,0 +3 @@\n+func TestReentryGuard(t *testing.T) {\n+\tassert.Equal(t, 1, guard.Count)\n+}\n'), frozenFiles: [go], scope: [], cwd: null })
  assert.equal(rGo.escalate, false, '*_test.go 用例形态同认')
  assert.ok(rGo.checkedSignals.includes(`test_edit_checked:${go}`))
})

test('conftest.py / 测试目录非用例脚本改动仍 test_infra_changed 升档；真实弱化仍升档（P1-15 坑1 反例）', () => {
  const f = 'backend/tests/conftest.py'
  const r = evaluateMicroEscalation({ patchText: segMod(f, '@@ -1,2 +1,3 @@\n import pytest\n+pytest_plugins = ["custom_runner"]\n'), frozenFiles: [f], scope: [], cwd: null })
  assert.ok(r.escalate, 'conftest.py 是测试基础设施')
  assert.ok(r.reasons.some((x) => x.startsWith('test_infra_changed:')))
  // pytest 用例文件新增 skip 标记 → 弱化升档
  const w = 'backend/tests/test_master_patrol.py'
  const rw = evaluateMicroEscalation({ patchText: segMod(w, '@@ -3,2 +3,4 @@\n async def test_a():\n+    pytest.mark.skip(reason="flaky")\n     pass\n'), frozenFiles: [w], scope: [], cwd: null })
  assert.ok(rw.escalate, '弱化标记仍升档')
  assert.ok(rw.checkedSignals.some((x) => x.startsWith('test_file:weakened:')))
  // Go 用例净减仍升档（弱化判据同认 Go 用例形态）
  const go = 'backend/internal/patrol_test.go'
  const rg = evaluateMicroEscalation({ patchText: segMod(go, '@@ -5,4 +5,1 @@\n-func TestA(t *testing.T) {\n-\tt.Log("a")\n-}\n func TestB(t *testing.T) {\n'), frozenFiles: [go], scope: [], cwd: null })
  assert.ok(rg.escalate, 'Go 用例净减升档')
  assert.ok(rg.checkedSignals.some((x) => x.includes('cases-net-decrease')))
})
