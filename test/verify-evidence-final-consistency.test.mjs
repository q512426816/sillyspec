/**
 * verify-evidence-final-consistency.test.mjs — 验证证据 ↔ 最终交付一致性（2026-12-30-verify-evidence-final-consistency）
 *
 * 覆盖：
 * - FR-01 旧失败摘要残留修复：flow-state 当前 gate_summary 优先于旧 verify-runs 失败目录；成功/失败历史单列
 * - FR-02 验证通过后 own 提交修改交付文件 → 证据失配 ledger 失效重验；证据缺失同样失效重验
 * - FR-03 close-receipt 仅在证据匹配最终交付时 PASS，否则未验证/需重验（含极速模式与 micro）
 * - FR-04 跨轮证据复用五条件保持（逐项翻转即不可复用、代码面漂移不判可复用）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import { pickResumeGateSummary, renderVerifyReceipt } from '../src/flow-parity.js'
import { appendVerifyFailureHistory, evaluateDeliveryEvidence, readFlowState } from '../src/flow-state.js'
import { writeFlowState } from '../src/flow.js'
import { evaluateReuseChecks } from '../src/verify-reuse.js'
import { DESIGN_QUESTIONS } from '../src/flow-draft.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'src', 'index.js')
const CONTRACT_Q = DESIGN_QUESTIONS.sections.find((s) => s.key === 'contract').lines[0]
const INPUT = '验证证据一致性回归夹具验证\n\n动机说明\n\n成功标准：\n- 必须支持验证证据失配重验'

const baseArgs = {
  change: '2026-12-30-demo',
  baseline: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  head: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  gateSummary: 'test: passed｜lint: passed',
  review: { verdict: 'exempt' },
  traceCount: 0,
  patchMeta: { patchSha256: 'c'.repeat(64) },
  generatedAt: '2026-12-30T00:00:00.000Z',
}

const verifyPlan = {
  items: [
    { name: 'test', sources: ['inferred'], required: false, repo: 'main', cwd: '/repo', command: 'node --test', exitCode: 0, durationMs: 100, outputSha256: 'd'.repeat(64), logPath: null, status: 'executed' },
  ],
  meta: { planHash: 'f'.repeat(64), codeVersion: { head: 'bbbb', patchSha256: null, dirtyFaceHash: 'g'.repeat(64) }, anchorHash: 'h'.repeat(64), checksConfigHash: 'i'.repeat(64), depsHash: 'none', inputManifestSha: 'j'.repeat(64) },
  sufficiency: 'sufficient',
}

const micro = {
  anchor: { title: '验证证据一致性', input: '原始需求', criteria: ['标准一'], scope: ['work.js'], approach: '直接修复', risk: '低' },
  diffstat: '1 file changed, 1 insertion(+)',
  diffClip: null,
}

test('FR-01 实测面回填优先 flow-state 当前 gate_summary（旧失败 run 不作现状）', () => {
  const cur = 'test: passed ← module[]+deps(js20)（92.9s） 结果：C:\\T\\sillyspec-gate-x\\.sillyspec\\.runtime\\verify-runs\\20261230082619\\test-result.json'
  const old = 'test: failed ← module[]+deps(js17)（89.7s） 结果：C:\\repo\\.sillyspec\\.runtime\\verify-runs\\20261230081853\\test-result.json'
  const picked = pickResumeGateSummary({ stGateSummary: cur, backfill: old })
  assert.ok(picked.startsWith(cur), '当前 flow-state gate_summary 优先')
  assert.ok(picked.includes('（断点续跑回读）'), '保留断点续跑回读标示')
  assert.ok(!picked.includes('081853'), '不把旧失败 run 当现状')
  assert.equal(pickResumeGateSummary({ stGateSummary: null, backfill: old }), old, 'flow-state 缺失才回落 verify-runs')
  assert.equal(pickResumeGateSummary({ stGateSummary: '', backfill: '' }), null)
})

test('FR-01 验证成功清空当前 verify_failure 并移入历史；回执历史节单列非当前', () => {
  const fail1 = { at: '2026-12-30T08:18:53Z', summary: 'test 失败（1 失败）', run_id: '20261230081853', result_path: '/r/20261230081853/test-result.json' }
  const fail2 = { at: '2026-12-30T08:30:00Z', summary: 'test 失败（2 失败）', run_id: '20261230083000', result_path: '/r/20261230083000/test-result.json' }
  // 新失败写入前：旧当前失败入历史
  const h1 = appendVerifyFailureHistory({ verify_failure: fail1, verify_failure_history: [] }, fail2)
  assert.equal(h1.length, 1)
  assert.equal(h1[0].summary, 'test 失败（1 失败）')
  assert.equal(h1[0].result_path, '/r/20261230081853/test-result.json')
  // 成功后清空当前：当时当前失败再入历史
  const h2 = appendVerifyFailureHistory({ verify_failure: fail2, verify_failure_history: h1 }, null)
  assert.equal(h2.length, 2)
  assert.equal(h2[1].summary, 'test 失败（2 失败）')
  // 幂等：同一失败重写不重复入史
  assert.equal(appendVerifyFailureHistory({ verify_failure: fail1, verify_failure_history: [] }, { ...fail1 }).length, 0)
  // 回执：当前实测面只显示当前成功；历史失败在独立「非当前」节
  const out = renderVerifyReceipt({ ...baseArgs, gateSummary: 'test: passed｜lint: passed', evidenceVerdict: { ok: true }, verifyFailureHistory: h2 })
  assert.ok(out.includes('## 历史验证记录（非当前）'))
  assert.ok(out.includes('test 失败（1 失败）'))
  const currentLine = out.split('\n').find((l) => l.startsWith('- **实测面**'))
  assert.ok(currentLine.includes('passed'))
  assert.ok(!currentLine.includes('failed'))
})

test('FR-03 回执结论仅在证据匹配时 PASS：失配/极速模式明确未验证或需重验', () => {
  const ok = renderVerifyReceipt({ ...baseArgs, verifyPlan, evidenceVerdict: { ok: true } })
  assert.match(ok, /- \*\*结论\*\*：PASS（flow done 2\/2 协议调用收口；验证证据与最终交付一致）/)
  const bad = renderVerifyReceipt({ ...baseArgs, verifyPlan, evidenceVerdict: { ok: false, reasons: ['meta_drift:codeVersion.head', 'meta_drift:inputManifestSha'] } })
  assert.ok(!/结论\*\*：PASS/.test(bad), '证据失配不得显示 PASS')
  assert.ok(bad.includes('- **结论**：未验证 / 需重验（meta_drift:codeVersion.head、meta_drift:inputManifestSha）'))
  const turbo = renderVerifyReceipt({ ...baseArgs, evidenceVerdict: { ok: false, turbo: true, reasons: ['极速模式跳过实测'] } })
  assert.ok(turbo.includes('未验证（⚡极速模式：本次收口不含测试客观核验）'))
  assert.ok(!/结论\*\*：PASS/.test(turbo), '极速模式不得显示 PASS')
  // micro 回执同口径
  const mBad = renderVerifyReceipt({ ...baseArgs, verifyPlan, micro, evidenceVerdict: { ok: false, reasons: ['meta_drift:codeVersion.head'] } })
  assert.ok(mBad.includes('未验证 / 需重验'))
  assert.ok(!/结论\*\*：PASS/.test(mBad))
})

test('FR-04 跨轮五条件复用保持：五条件逐项翻转即不可复用；全仓 head/dirtyFaceHash 漂移不误伤（交付面口径）', () => {
  const metaNow = {
    planHash: 'p', codeVersion: { head: 't1', patchSha256: null, dirtyFaceHash: 'd1' },
    anchorHash: 'a', checksConfigHash: 'c', depsHash: 'dep', inputManifestSha: 'in',
  }
  const planItem = { name: 'test', sources: ['inferred'], required: false, repo: 'main', cwd: '/r', command: 'node --test', dedupKey: 'k', presetStatus: null }
  const priorItem = { ...planItem, status: 'executed', exitCode: 0, outputSha256: 'o', durationMs: 1, logPath: null }
  const priorMeta = JSON.parse(JSON.stringify(metaNow))
  const base = evaluateReuseChecks({ priorItem, priorMeta, expectedItem: planItem, metaNow })
  assert.equal(base.reusable, true)
  for (const v of Object.values(base.checks)) assert.equal(v, true, '五条件全 true 才可复用')
  // 五条件逐项翻转 → 不可复用
  assert.equal(evaluateReuseChecks({ priorItem, priorMeta, expectedItem: { ...planItem, command: 'other-cmd' }, metaNow }).reusable, false, '命令变')
  assert.equal(evaluateReuseChecks({ priorItem, priorMeta, expectedItem: planItem, metaNow: { ...metaNow, checksConfigHash: 'c2' } }).reusable, false, '配置变')
  assert.equal(evaluateReuseChecks({ priorItem, priorMeta, expectedItem: planItem, metaNow: { ...metaNow, inputManifestSha: 'in2' } }).reusable, false, '输入清单变')
  assert.equal(evaluateReuseChecks({ priorItem, priorMeta, expectedItem: planItem, metaNow: { ...metaNow, depsHash: 'dep2' } }).reusable, false, '依赖变')
  assert.equal(evaluateReuseChecks({ priorItem: { ...priorItem, outputSha256: null }, priorMeta, expectedItem: planItem, metaNow }).reusable, false, '无成功证据指纹')
  // 2026-12-30-closeout-evidence-head-drift-immunity FR-01：全仓 head（他侧提交）/ dirtyFaceHash（他侧脏改）漂移不再使 codeSame 失败
  //（交付文件变化由 inputManifestSha 兜底——上「输入清单变」用例）；own 冻结补丁变化 → patchSha256 漂移 → codeSame 不成立
  const headDrift = evaluateReuseChecks({ priorItem, priorMeta, expectedItem: planItem, metaNow: { ...metaNow, codeVersion: { ...metaNow.codeVersion, head: 't2' } } })
  assert.equal(headDrift.checks.codeSame, true)
  assert.equal(headDrift.reusable, true, '他侧并行提交后仍可复用')
  const dirtyDrift = evaluateReuseChecks({ priorItem, priorMeta, expectedItem: planItem, metaNow: { ...metaNow, codeVersion: { ...metaNow.codeVersion, dirtyFaceHash: 'd2' } } })
  assert.equal(dirtyDrift.checks.codeSame, true)
  assert.equal(dirtyDrift.reusable, true, '他侧脏改后仍可复用')
  const patchDrift = evaluateReuseChecks({ priorItem, priorMeta, expectedItem: planItem, metaNow: { ...metaNow, codeVersion: { ...metaNow.codeVersion, patchSha256: 'patch-2' } } })
  assert.equal(patchDrift.reusable, false)
  assert.ok(patchDrift.reasons.includes('codeSame'))
  // 锚（design/规格）变化也不复用
  const anchor = evaluateReuseChecks({ priorItem, priorMeta, expectedItem: planItem, metaNow: { ...metaNow, anchorHash: 'a2' } })
  assert.equal(anchor.reusable, false)
  assert.ok(anchor.reasons.includes('inputAndScopeSame'))
})

test('FR-02 交付面口径：他侧 HEAD 树/dirtyFaceHash 漂移不误伤，own 输入清单/计划/锚/依赖漂移即失效', () => {
  const mkPlan = (metaOverride = {}) => {
    const items = [{ name: 'test', sources: ['inferred'], required: false, repo: 'main', cwd: '/r', command: 'node --test', dedupKey: 'k', presetStatus: null, status: 'executed', exitCode: 0, outputSha256: 'o' }]
    return {
      items,
      expected_items: items.map(({ name, sources, required, repo, cwd, command, dedupKey, presetStatus }) => ({ name, sources, required, repo, cwd, command, dedupKey, presetStatus })),
      sufficiency: 'sufficient',
      meta: {
        planHash: 'p', anchorHash: 'a', checksConfigHash: 'c', depsHash: 'dep', inputManifestSha: 'in',
        codeVersion: { head: 't1', patchSha256: null, dirtyFaceHash: 'd1' },
        ...metaOverride,
      },
    }
  }
  const vp = mkPlan()
  const okMeta = { ...vp.meta, codeVersion: { ...vp.meta.codeVersion } }
  assert.equal(evaluateDeliveryEvidence({ verifyPlan: vp, metaNow: okMeta, expectedPlan: vp.items, allowAllSkipped: true }).ok, true)
  // 他侧并行提交改 HEAD 树 / 他侧 WIP 改全仓 dirtyFaceHash → 交付面证据仍有效（不误伤）
  const foreign = evaluateDeliveryEvidence({
    verifyPlan: vp,
    metaNow: { ...vp.meta, codeVersion: { head: 't-foreign', patchSha256: null, dirtyFaceHash: 'd-foreign' } },
    expectedPlan: vp.items,
    allowAllSkipped: true,
  })
  assert.equal(foreign.ok, true)
  // own 交付文件内容变化（inputManifestSha 变）→ 失效
  const ownChange = evaluateDeliveryEvidence({ verifyPlan: vp, metaNow: { ...vp.meta, inputManifestSha: 'in2' }, expectedPlan: vp.items, allowAllSkipped: true })
  assert.equal(ownChange.ok, false)
  assert.ok(ownChange.reasons.includes('meta_drift:inputManifestSha'))
  // 计划 / 锚 / 配置 / 依赖变化 → 失效
  for (const k of ['planHash', 'anchorHash', 'checksConfigHash', 'depsHash']) {
    const r = evaluateDeliveryEvidence({ verifyPlan: vp, metaNow: { ...vp.meta, [k]: 'changed' }, expectedPlan: vp.items, allowAllSkipped: true })
    assert.equal(r.ok, false, `${k} 漂移必须失效`)
    assert.ok(r.reasons.includes(`meta_drift:${k}`))
  }
  // 证据缺失 / expected plan 不符仍拒绝
  assert.equal(evaluateDeliveryEvidence({ verifyPlan: null, metaNow: okMeta, expectedPlan: vp.items, allowAllSkipped: true }).ok, false)
  assert.equal(evaluateDeliveryEvidence({ verifyPlan: vp, metaNow: okMeta, expectedPlan: [{ ...vp.items[0], command: 'other' }], allowAllSkipped: true }).ok, false)
})

// ── FR-02 e2e：真实 CLI 流程 ──────────────────────────────────────────────
const BASE_DESIGN = () => `---\nauthor: t\n---\n# 设计记录\n## 做法概述\n采用精简协议。\n## 风险自判\n全部不相关：纯文档\n## 文件变更清单\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n| 新增 | work.js | 测试 |\n`
const DESIGN_WITH_CONTRACT = () => BASE_DESIGN() + `## 接口契约\n\n${CONTRACT_Q}\n\n- 新增 \`a\` @work.js\n具体答案：新增导出。\n`

function setupE2e(change) {
  const cwd = mkdtempSync(join(tmpdir(), 'ved-e2e-'))
  const g = (a) => execFileSync('git', a, { cwd, stdio: 'pipe' })
  g(['init', '-q']); g(['config', 'user.email', 't@t']); g(['config', 'user.name', 't'])
  mkdirSync(join(cwd, '.sillyspec'), { recursive: true })
  writeFileSync(join(cwd, '.sillyspec', 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node -e 0"\nflow:\n  mode: thin\n')
  writeFileSync(join(cwd, 'base.txt'), 'b\n')
  g(['add', '.']); g(['commit', '-q', '-m', 'b'])
  const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 180000, env: { ...process.env, SILLYSPEC_WATCHER: '0' } })
  const changeDir = join(cwd, '.sillyspec', 'changes', change)
  const start = () => {
    const s = cli(['flow', 'start', '--change', change, '--input', INPUT, '--no-review'])
    assert.equal(s.status, 0, s.stdout + s.stderr)
    writeFileSync(join(changeDir, 'design.md'), BASE_DESIGN())
    writeFileSync(join(changeDir, 'requirements.md'), readFileSync(join(changeDir, 'requirements.md'), 'utf8')
      .replace(/FR-0\d: （待填[^\n]*/g, (m) => m.split(':')[0] + ': 不适用：测试面'))
    writeFileSync(join(changeDir, 'tasks.md'), readFileSync(join(changeDir, 'tasks.md'), 'utf8').replace(/- \[ \] task-/g, '- [x] task-'))
    writeFileSync(join(cwd, 'work.js'), 'export const a = 1\n')
    g(['add', 'work.js']); g(['commit', '-q', '-m', `work (${change} task-01/02)`])
    assert.equal(cli(['flow', 'approve', '--change', change, '--user-confirmed']).status, 0)
  }
  return { cwd, g, cli, changeDir, start, cleanup: () => { try { rmSync(cwd, { recursive: true, force: true }) } catch { /* best-effort */ } } }
}

test('FR-02 验证通过后 own 提交修改交付文件 → 证据失配 ledger 失效重验，归档以最终交付证据为准', () => {
  const change = '2026-12-30-ved-e2e1'
  const s = setupE2e(change)
  try {
    s.start()
    const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
    assert.equal(d1.status, 1, d1.stdout + d1.stderr)
    const st1 = readFlowState(s.changeDir)
    assert.equal(st1.substeps?.ledger, 'done', '首轮 ledger 已实测')
    assert.ok(st1.verify_plan?.meta?.codeVersion?.head, 'verify_plan 带代码树指纹')
    const head1 = st1.verify_plan.meta.codeVersion.head
    // verify 通过后 own 提交修改交付文件
    writeFileSync(join(s.cwd, 'work.js'), 'export const a = 2\n')
    s.g(['add', 'work.js']); s.g(['commit', '-q', '-m', `fix(work): change a (${change} task-02)`])
    const head2 = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { cwd: s.cwd, encoding: 'utf8' }).trim()
    assert.notEqual(head2, head1)
    // 补齐接口契约补答（与既有 e2e 同款补答形态）→ 本轮登记补答前先对账证据：失配 -> ledger 失效重验
    writeFileSync(join(s.changeDir, 'design.md'), DESIGN_WITH_CONTRACT())
    const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
    assert.notEqual(d2.status, 0, '补答登记轮阻断')
    assert.match(d2.stdout + d2.stderr, /验证证据已失效/, '证据失配触发失效重验')
    assert.match(d2.stdout, /ledger 失效重验/)
    const st2 = readFlowState(s.changeDir)
    assert.equal(st2.verify_plan?.meta?.codeVersion?.head, head2, '重验后证据绑定最终交付树')
    assert.equal(st2.verify_plan?.meta?.codeVersion?.head === head1, false, '不再沿用旧证据')
    // 补答收敛轮：证据有效 -> ledger skip -> 归档 PASS
    const d3 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
    assert.equal(d3.status, 0, d3.stdout + d3.stderr)
    assert.match(d3.stdout, /ledger\(skip\)/, '证据与最终交付一致后 ledger 幂等跳过')
    const archDir = join(s.cwd, '.sillyspec', 'changes', 'archive')
    const archived = readdirSync(archDir)[0]
    const receipt = readFileSync(join(archDir, archived, 'close-receipt.md'), 'utf8')
    assert.ok(receipt.includes('结论**：PASS（flow done 2/2 协议调用收口；验证证据与最终交付一致）'))
    assert.ok(!/未验证 \/ 需重验/.test(receipt))
    const stA = readFlowState(join(archDir, archived))
    assert.equal(stA.verify_plan.meta.codeVersion.head, head2, '归档证据对应最终交付面')
  } finally { s.cleanup() }
})

test('FR-02 证据缺失（verify_plan 不在）→ ledger 失效重验', () => {
  const change = '2026-12-30-ved-e2e2'
  const s = setupE2e(change)
  try {
    s.start()
    const d1 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
    assert.equal(d1.status, 1, d1.stdout + d1.stderr)
    const st1 = readFlowState(s.changeDir)
    assert.equal(st1.substeps?.ledger, 'done')
    // 模拟旧态/证据丢失：verify_plan 不在
    writeFlowState(s.changeDir, { verify_plan: null })
    writeFileSync(join(s.changeDir, 'design.md'), DESIGN_WITH_CONTRACT())
    const d2 = s.cli(['flow', 'done', '--change', change, '--acceptance', 'skip'])
    assert.notEqual(d2.status, 0)
    assert.match(d2.stdout + d2.stderr, /验证证据已失效/)
    assert.match(d2.stdout, /verify_plan_missing/)
    const st2 = readFlowState(s.changeDir)
    assert.ok(st2.verify_plan && Array.isArray(st2.verify_plan.items), '重验后回写新证据')
    assert.equal(st2.substeps?.ledger, 'done', 'ledger 重跑后重新落 done')
  } finally { s.cleanup() }
})
