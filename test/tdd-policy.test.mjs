/**
 * 2026-12-31-test-strategy-slimming：项目级 tdd 档位读取与 {TDD_POLICY} 注入最小单测
 * 2026-12-31-test-policy-consistency-fixes（P1-1/P2）：验收改为检查**最终渲染的完整提示词**——
 *   off/auto/strict 三档经 outputStep（execute Wave 步 + dispatch 双后端指令）与 flow start 横幅，
 *   只含当前档位的测试先行规则；静态入口零命中已退役的档位专属措辞；skills 源与在场安装副本口径守卫。
 *
 * 覆盖：
 *   ① readTddMode：缺省/缺文件 → auto；off/strict/auto 解析；坏值 fail-soft；CRLF/注释宽容
 *   ② renderTddPolicyLine：三档各一行互不相同；未知档回落 auto
 *   ③ outputStep：{TDD_POLICY} 按当前档位替换、无残留
 *   ④ 三档最终渲染（outputStep：execute Wave 步 + renderDispatchInstruction 双后端指令）：
 *      当前档位标记在场、他档标记与退役静态措辞零命中、占位符无残留
 *   ⑤ flow start 横幅（CLI 实跑）：嵌入当前档位策略行、无他档/退役静态措辞
 *   ⑥ skills 口径守卫：.claude/skills 源含验证方式且无旧测试绑定行；在场安装副本同口径
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import { readTddMode, renderTddPolicyLine, TDD_MODES, TDD_POLICY_LINES } from '../src/tdd-policy.js'
import { outputStep } from '../src/run/prompt.js'
import { buildWavePrompt } from '../src/stages/execute.js'
import { renderDispatchInstruction } from '../src/dispatch/strategy.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

function makeSpec() {
  const root = mkdtempSync(join(tmpdir(), 'tdd-policy-'))
  const specBase = join(root, '.sillyspec')
  mkdirSync(specBase, { recursive: true })
  return { root, specBase }
}
function cleanup(fx) {
  try { rmSync(fx.root, { recursive: true, force: true }) } catch { /* Windows 句柄迟滞容忍 */ }
}
function writeLocal(specBase, text) {
  writeFileSync(join(specBase, 'local.yaml'), text, 'utf8')
}
async function capture(fn) {
  const orig = console.log
  const parts = []
  console.log = (...a) => parts.push(a.map((x) => String(x)).join(' '))
  try { await fn() } finally { console.log = orig }
  return parts.join('\n')
}

// ── 档位标记与退役静态措辞（验收口径：最终渲染全文） ──
const MODE_MARKERS = Object.freeze({
  auto: ['测试先行仅对实际高风险行为强制', '普通风险不强制 TDD'],
  off: ['任何风险档均不强制测试先行'],
  strict: ['严格测试先行', '必须先写测试再实现'],
})
const MODE_FORBIDDEN = Object.freeze({
  auto: [/任何风险档均不强制测试先行/, /严格测试先行/, /必须先写测试再实现/],
  off: [/(?<![不均])强制测试先行/, /严格测试先行/, /必须先写测试再实现/, /仅对实际高风险行为强制/],
  strict: [/不强制 TDD/, /均不强制测试先行/, /允许先实现/],
})
/** 2026-12-31 前写死在静态模板里的 auto 口径措辞——任何档位的最终渲染都不得再出现 */
const RETIRED_STATIC = Object.freeze([
  '仅高风险强制测试先行',
  '按层适用·风险三档',
  '普通按需、低风险默认不新增自动化测试',
  '纯逻辑先写测试再实现，行为契约断言用户可见行为',
  '高风险强制 TDD',
])

function assertModeRender(text, mode, label) {
  assert.ok(text.includes(TDD_POLICY_LINES[mode]), `${label}：含当前档位（${mode}）策略行`)
  for (const m of MODE_MARKERS[mode]) assert.ok(text.includes(m), `${label}：含 ${mode} 标记「${m}」`)
  for (const other of TDD_MODES.filter((x) => x !== mode)) {
    assert.ok(!text.includes(TDD_POLICY_LINES[other]), `${label}：不含他档（${other}）策略行`)
  }
  for (const f of MODE_FORBIDDEN[mode]) assert.ok(!f.test(text), `${label}（${mode}）：不得出现他档规则「${f}」`)
  for (const s of RETIRED_STATIC) assert.ok(!text.includes(s), `${label}：退役静态措辞「${s}」零命中`)
  assert.ok(!text.includes('{TDD_POLICY}'), `${label}：占位符已替换无残留`)
}

test('① readTddMode：缺省/缺文件 → auto', () => {
  const fx = makeSpec()
  try {
    assert.equal(readTddMode(fx.specBase), 'auto', '无 local.yaml → auto')
    writeLocal(fx.specBase, 'commands:\n  lint: node x\n')
    assert.equal(readTddMode(fx.specBase), 'auto', '无 tdd 键 → auto')
  } finally { cleanup(fx) }
})

test('② readTddMode：三态解析 + 坏值 fail-soft + CRLF/注释宽容', () => {
  const fx = makeSpec()
  try {
    writeLocal(fx.specBase, 'tdd: off\n')
    assert.equal(readTddMode(fx.specBase), 'off', 'tdd: off 解析')
    writeLocal(fx.specBase, 'tdd: strict\r\n')
    assert.equal(readTddMode(fx.specBase), 'strict', 'CRLF 下 strict 解析')
    writeLocal(fx.specBase, 'tdd: AUTO # 大小写与行尾注释\n')
    assert.equal(readTddMode(fx.specBase), 'auto', '大小写/行尾注释宽容')
    writeLocal(fx.specBase, 'tdd: bogus\n')
    assert.equal(readTddMode(fx.specBase), 'auto', '非法值 fail-soft → auto')
    assert.deepEqual(TDD_MODES, ['auto', 'off', 'strict'], '三态枚举（无 forbid/无 env 覆盖）')
  } finally { cleanup(fx) }
})

test('③ renderTddPolicyLine：三档各一行互不相同 + 未知档回落 auto', () => {
  const lines = TDD_MODES.map((m) => renderTddPolicyLine(m))
  assert.ok(lines.every((l) => typeof l === 'string' && l.length > 0), '三档均有非空策略行')
  assert.equal(new Set(lines).size, 3, '三档策略行互不相同')
  assert.equal(renderTddPolicyLine('bogus'), TDD_POLICY_LINES.auto, '未知档回落 auto')
})

/** 三档各渲染一次：execute Wave 步（主代理直写）+ dispatch 双后端指令，经 outputStep 组合 */
async function renderExecuteFace(mode) {
  const fx = makeSpec()
  try {
    const changeName = `2026-12-31-tdd-${mode}`
    const changeDir = join(fx.specBase, 'changes', changeName)
    mkdirSync(changeDir, { recursive: true })
    writeFileSync(join(changeDir, 'tasks.md'), '# T\n\n- [ ] task-01: x\n', 'utf8')
    writeFileSync(join(changeDir, 'plan.md'), '---\nexecution_mode: main\n---\n\n# plan\n', 'utf8')
    writeLocal(fx.specBase, `tdd: ${mode}\n`)
    const wave = { index: 1, tasks: [{ index: 1, name: 'task-01: 示例', file: 'src/x.js' }] }
    const wavePrompt = buildWavePrompt(wave, 1, changeDir, 'C:/wt/tdd')
    const dispatch = renderDispatchInstruction({}, { available: true }).instruction
    const steps = [
      { name: 'Wave 1 执行', prompt: wavePrompt },
      { name: '派发指令', prompt: dispatch },
    ]
    return await capture(() => outputStep('execute', 0, steps, fx.root, changeName, 'tdd-proj', { specRoot: fx.specBase }))
  } finally { cleanup(fx) }
}

for (const mode of TDD_MODES) {
  test(`④ 最终渲染（${mode}）：execute Wave 步 + dispatch 双后端指令只含当前档位规则`, async () => {
    const out = await renderExecuteFace(mode)
    assertModeRender(out, mode, 'outputStep(execute+dispatch)')
    assert.ok(out.includes('测试用例设计'), '通用 testcase-design 条款在场')
    assert.ok(out.includes('默认不新增自动化测试'), '通用低风险测试必要性条款在场')
  })
}

for (const mode of TDD_MODES) {
  test(`⑤ flow start 横幅（${mode}）：CLI 实跑嵌入当前档位策略行`, () => {
    const cwd = mkdtempSync(join(tmpdir(), `tdd-flow-${mode}-`))
    const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
    try {
      g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
      mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
      writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), `project:\n  type: generic\ntdd: ${mode}\n`, 'utf8')
      writeFileSync(join(cwd, 'base.txt'), 'b\n')
      g(['add', '.']); g(['commit', '-q', '-m', 'b'])
      const r = spawnSync(process.execPath, [CLI, 'flow', 'start', '--change', `2026-12-31-tdd-banner-${mode}`, '--input', `验证 ${mode} 档横幅\n成功标准：\n- 横幅含当前档位策略行`],
        { cwd, encoding: 'utf8', timeout: 60_000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
      assert.equal(r.status, 0, `flow start exit 0（stderr 尾：${(r.stderr || '').slice(-300)}）`)
      const todo = r.stdout.slice(r.stdout.indexOf('【你要做的】'))
      assert.ok(todo.length > 0, '横幅含【你要做的】')
      assertModeRender(todo, mode, 'flow start 横幅')
    } finally { try { rmSync(cwd, { recursive: true, force: true }) } catch { /* 容忍 */ } }
  })
}

test('⑥ skills 口径守卫：源含验证方式且无旧测试绑定行；在场安装副本同口径（P2）', () => {
  const src = read('.claude/skills/sillyspec-flow/SKILL.md')
  assert.ok(src.includes('验证方式'), 'sillyspec-flow 源含「验证方式」口径')
  assert.ok(!src.includes('测试绑定行'), 'sillyspec-flow 源不含旧「测试绑定行」必填规则')
  assert.ok(!/仅高风险强制测试先行|按层适用·风险三档/.test(src), 'sillyspec-flow 源不写死档位专属测试先行规则')
  for (const tool of ['.codex', '.opencode', '.zcode']) {
    const p = join(ROOT, tool, 'skills', 'sillyspec-flow', 'SKILL.md')
    if (!existsSync(p)) continue // 安装副本为 gitignored 本机产物，不在场即跳过
    const t = readFileSync(p, 'utf8')
    assert.ok(!t.includes('测试绑定行'), `${tool} 副本不含旧「测试绑定行」规则（刷新后应与源一致）`)
    assert.ok(t.includes('验证方式'), `${tool} 副本含「验证方式」口径`)
    assert.ok(!/仅高风险强制测试先行|按层适用·风险三档/.test(t), `${tool} 副本不写死档位专属规则`)
  }
})
