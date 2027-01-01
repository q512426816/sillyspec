import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { renderVerifyReceipt } from '../src/flow-parity.js'

const baseArgs = {
  change: '2026-12-21-demo',
  baseline: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  head: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  gateSummary: 'test: passed｜lint: passed',
  review: { verdict: 'exempt' },
  traceCount: 0,
  patchMeta: { patchSha256: 'c'.repeat(64) },
  generatedAt: '2026-12-22T00:00:00.000Z',
}

const verifyPlan = {
  items: [
    { name: 'build', sources: ['named'], required: true, repo: 'main', cwd: '/repo', command: 'npm run build', exitCode: 0, durationMs: 1200, outputSha256: 'd'.repeat(64), logPath: '/repo/.sillyspec/.runtime/logs/verify-plan-demo-build.log', status: 'executed' },
    { name: 'test', sources: ['inferred'], required: false, repo: 'main', cwd: '/repo', command: 'inferred:test', exitCode: 0, durationMs: 300, outputSha256: 'e'.repeat(64), logPath: null, status: 'executed' },
  ],
  meta: { planHash: 'f'.repeat(64), codeVersion: { head: 'bbbb', patchSha256: null, dirtyFaceHash: 'g'.repeat(64) }, anchorHash: 'h'.repeat(64), checksConfigHash: 'i'.repeat(64) },
  sufficiency: 'sufficient',
}

const micro = {
  anchor: { title: '修复一个问题', input: '原始需求原文', criteria: ['标准一', '标准二'], scope: ['src/a.js'], approach: '直接修复', risk: '低' },
  diffstat: '1 file changed, 1 insertion(+)',
  diffClip: '- a\n+ b',
}

test('micro 收据五节 + 验证证据表 + sufficiency + meta + 子步计时', () => {
  const out = renderVerifyReceipt({ ...baseArgs, verifyPlan, substepTimings: { artifacts: 12, ledger: 3450, archive: 30 }, micro })
  for (const sec of ['## 需求', '## 变更', '## 验证', '## 风险', '## 交付']) assert.ok(out.includes(sec), sec)
  assert.ok(out.includes('| 名称 | 来源 | required | repo | cwd | 命令 | exit | 耗时 | 输出指纹 | 日志路径 |'))
  assert.ok(out.includes('| build | named | true | main | /repo | `npm run build` | 0 | 1200ms | dddddddddddd |'))
  assert.ok(out.includes('sufficiency**：sufficient'))
  assert.ok(out.includes('planHash=ffffffffffffffff'))
  assert.ok(out.includes('codeVersion.head=bbbb'))
  assert.ok(out.includes('checksConfigHash=iiiiiiiiiiii'))
  assert.ok(out.includes('| artifacts | 12ms |'))
  assert.ok(out.includes('| ledger | 3450ms |'))
  assert.ok(out.includes('- **标题**：修复一个问题'))
  assert.ok(out.includes('- **成功标准**：标准一；标准二'))
  assert.ok(out.includes('diffstat'))
  assert.ok(out.includes('```diff'))
})

test('v3（无 micro）：新增「验证证据」节追加到既有回执；无新参时输出保持旧格式', () => {
  const withPlan = renderVerifyReceipt({ ...baseArgs, verifyPlan, substepTimings: { ledger: 100 } })
  assert.ok(withPlan.includes('## 验证证据'))
  assert.ok(withPlan.includes('| build |'))
  assert.ok(withPlan.includes('sufficiency**：sufficient'))
  assert.ok(withPlan.includes('| ledger | 100ms |'))
  const plain = renderVerifyReceipt(baseArgs)
  assert.ok(!plain.includes('## 验证证据'))
  assert.ok(plain.includes('# 验证回执（flow）— 2026-12-21-demo'))
  assert.ok(plain.includes('- **结论**：PASS（flow done 2/2 协议调用收口）'))
})

test('契约 micro-doc-shape v1 字段/节名快照断言', () => {
  const out = renderVerifyReceipt({ ...baseArgs, verifyPlan, micro })
  const requiredTokens = ['## 需求', '## 变更', '## 验证', '## 风险', '## 交付', 'sufficiency', 'planHash', 'codeVersion', 'anchorHash', 'checksConfigHash', '名称', '来源', 'required', 'repo', 'cwd', '命令', 'exit', '耗时', '输出指纹', '日志路径']
  for (const t of requiredTokens) assert.ok(out.includes(t), `missing ${t}`)
})

test('验收行：agent+evidence / self / skip / 无 acceptance 旧形态 / 证据路径相对化', () => {
  const ag = renderVerifyReceipt({ ...baseArgs, acceptance: { mode: 'agent', evidence: 'logs/smoke.log' } })
  assert.ok(ag.includes('- **验收**：agent（证据：logs/smoke.log）'), 'agent 带证据行')
  const abs = join(process.cwd(), 'logs', 'smoke.log')
  const rel = renderVerifyReceipt({ ...baseArgs, acceptance: { mode: 'agent', evidence: abs }, cwd: process.cwd() })
  assert.ok(rel.includes('- **验收**：agent（证据：logs/smoke.log）'), '仓内绝对路径相对化为正斜杠路径')
  const outsidePath = join(tmpdir(), 'outside-smoke.log')
  const outside = renderVerifyReceipt({ ...baseArgs, acceptance: { mode: 'agent', evidence: outsidePath }, cwd: process.cwd() })
  assert.ok(outside.includes(`- **验收**：agent（证据：${outsidePath}）`), '仓外路径保留原样')
  const noEv = renderVerifyReceipt({ ...baseArgs, acceptance: { mode: 'agent' } })
  assert.ok(noEv.includes('- **验收**：agent\n'), 'agent 无证据仍出模式行')
  assert.ok(renderVerifyReceipt({ ...baseArgs, acceptance: { mode: 'self' } }).includes('- **验收**：self'), 'self 行')
  assert.ok(renderVerifyReceipt({ ...baseArgs, acceptance: { mode: 'skip' } }).includes('- **验收**：skip'), 'skip 行')

  // 无 acceptance 旧形态兼容：输出逐字不含验收行（v3 与 micro 双形态）
  const legacy = renderVerifyReceipt(baseArgs)
  assert.ok(!legacy.includes('**验收**'), '无 acceptance 不出验收行')
  assert.ok(!renderVerifyReceipt({ ...baseArgs, micro }).includes('**验收**'), 'micro 无 acceptance 不出验收行')

  // micro 分支同样支持验收行
  const microAcc = renderVerifyReceipt({ ...baseArgs, micro, acceptance: { mode: 'agent', evidence: 'logs/x.log' } })
  assert.ok(microAcc.includes('- **验收**：agent（证据：logs/x.log）'))

  // 接线闭环：flow done 合成 close-receipt 时传当前 acceptance 与 cwd
  const flowSrc = readFileSync(fileURLToPath(new URL('../src/flow.js', import.meta.url)), 'utf8')
  assert.match(flowSrc, /acceptance: _stReceipt\.acceptance \|\| null/, 'flow.js 传 acceptance')
  assert.match(flowSrc, /acceptance: _stReceipt\.acceptance \|\| null,\n\s+cwd,/, 'flow.js 传 cwd')
})
