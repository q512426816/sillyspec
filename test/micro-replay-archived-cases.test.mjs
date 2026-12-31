/**
 * 业务仓两真实归档案例隔离回放（2026-12-30-micro-contract-and-hunk-noise FR-01/03/06）。
 *
 * 夹具 = 业务仓 .sillyspec/changes/archive 归档 change.patch 的只读副本（test/fixtures/micro-real-cases/），
 * 在 mkdtemp 临时仓回放，不读写业务仓、不干扰其会话：
 *   1) 2026-12-30-progress-tool-running-indicator：内部 export（reviveUnpairedToolSegments / RunningSpinner /
 *      RunningElapsed）+ "Runtime Policy 拒绝" 文案 + docs 文档命中 → 修复前 content_signal 升档，现不升档；
 *   2) 2026-12-30-dialog-active-turn-tool-revive：内部 export（reviveActiveRunTurn）→ 现不升档；
 *   3) 对照：把同一文件设为包公开入口（exports 可达）→ 仍升档（防止把检测整体删掉）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { classifyDeclarationEscalation, isDocLikeFile, maskNonCodeLine } from '../src/micro-contract.js'
import { classifyTestFileEdits, evaluateMicroEscalation } from '../src/flow-micro.js'
import { splitUnifiedDiffByFile } from '../src/diff-split.js'
import { MICRO_PERMISSION_RE } from '../src/risk-signals.js'

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'micro-real-cases')

function loadCase(slug) {
  const patchText = readFileSync(join(FIX, `${slug}.patch`), 'utf8')
  const meta = JSON.parse(readFileSync(join(FIX, `${slug}.meta.json`), 'utf8'))
  return { patchText, meta }
}

/** 临时仓模拟业务仓前端包（private Next.js app：无 exports/main，路由在 src/app）。 */
function makeReplayRepo(overrides = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'micro-replay-'))
  mkdirSync(join(cwd, 'frontend', 'src', 'app', 'api'), { recursive: true })
  mkdirSync(join(cwd, 'frontend', 'src', 'components', 'daemon'), { recursive: true })
  // 入口解析需要源文件在场（公开面变体把内部文件挂为 exports 目标）
  writeFileSync(join(cwd, 'frontend', 'src', 'components', 'daemon', 'runtime-session-helpers.tsx'), '// stub\n')
  writeFileSync(join(cwd, 'frontend', 'src', 'components', 'daemon', 'tool-card-primitives.tsx'), '// stub\n')
  writeFileSync(join(cwd, 'frontend', 'package.json'), JSON.stringify({
    name: 'multi-agent-platform-web', private: true, scripts: { dev: 'next dev' },
    ...overrides.pkg,
  }, null, 2))
  return cwd
}

function cleanup(dir) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* best-effort */ } }

function clearedTests(patchText, files) {
  const split = splitUnifiedDiffByFile(patchText, { knownPaths: files })
  return { split, cleared: new Set(classifyTestFileEdits({ patchText, files, split }).clearedFiles) }
}

test('真实归档案例回放：两个内部 export 案例不再因内部共享升档，公开面变体仍升档', () => {
  const cases = [
    { slug: 'progress-tool-running-indicator', symbols: ['reviveUnpairedToolSegments', 'RunningSpinner', 'RunningElapsed'] },
    { slug: 'dialog-active-turn-tool-revive', symbols: ['reviveActiveRunTurn'] },
  ]
  for (const c of cases) {
    const { patchText, meta } = loadCase(c.slug)
    const cwd = makeReplayRepo()
    try {
      const { split, cleared } = clearedTests(patchText, meta.files)
      const r = classifyDeclarationEscalation({ cwd, patchText, files: meta.files, split, cleared })
      assert.equal(r.escalate, false, `${c.slug} 内部 export 不应再升档：${JSON.stringify(r.hits)}`)
      assert.equal(r.hits.length, 0)
      assert.deepEqual(r.internal.map((h) => h.symbol).sort(), [...c.symbols].sort(), `${c.slug} 内部共享命中符号`)
      for (const h of r.internal) {
        assert.ok(h.file.startsWith('frontend/src/components/daemon/'), `命中文件 ${h.file}`)
        assert.ok(h.line >= 1, '带行号')
      }
    } finally { cleanup(cwd) }

    // 公开面变体：把同一文件设为包入口 exports 目标 → 同一 patch 仍升档（不删检测）
    const variant = makeReplayRepo({ pkg: { exports: { '.': './src/components/daemon/runtime-session-helpers.tsx' } } })
    try {
      const { split, cleared } = clearedTests(patchText, meta.files)
      const rv = classifyDeclarationEscalation({ cwd: variant, patchText, files: meta.files, split, cleared })
      assert.equal(rv.escalate, true, `${c.slug} 公开面变体仍须升档`)
      assert.ok(rv.hits.every((h) => h.kind === 'public-face' && h.file.endsWith('runtime-session-helpers.tsx')), '公开面命中落在可达入口文件')
      assert.ok(rv.hits.some((h) => typeof h.line === 'number' && h.line >= 1 && h.snippet.length > 0), '命中带行号与摘要')
    } finally { cleanup(variant) }
  }
})

test('两归档真实 patch 隔离回放与公开面变体对照', () => {
  // 只读夹具 + 临时仓隔离：不触碰业务仓归档
  const { patchText, meta } = loadCase('progress-tool-running-indicator')
  const cwd = makeReplayRepo()
  try {
    const { split, cleared } = clearedTests(patchText, meta.files)
    // 1) 文档文件豁免留痕（案例一 .sillyspec/docs 文档命中 Runtime Policy 文案）
    const r = classifyDeclarationEscalation({ cwd, patchText, files: meta.files, split, cleared })
    assert.ok(r.checkedSignals.some((s) => s.startsWith('doc_exempt:.sillyspec/docs/')), '文档文件记 doc_exempt 留痕')
    // 2) 权限信号语境化：非测试、非文档文件的 ± 行剥离注释/字面量后不命中 MICRO_PERMISSION_RE
    const permHits = []
    for (const [f, seg] of split) {
      if (cleared.has(f) || isDocLikeFile(f)) continue
      for (const line of seg.split('\n')) {
        if (/^\+\+\+|^---/.test(line) || !/^[+-]/.test(line)) continue
        if (MICRO_PERMISSION_RE.test(maskNonCodeLine(line.slice(1), f))) permHits.push(`${f}: ${line.trim().slice(0, 100)}`)
      }
    }
    assert.deepEqual(permHits, [], `Runtime Policy 文案/注释不应命中权限信号：${permHits.join(' | ')}`)
    // 3) 对照：案例一的 patch 若把内部文件挂进包 exports（公开入口）→ 升档（检测未被删除）
    const variant = makeReplayRepo({ pkg: { exports: { '.': './src/components/daemon/tool-card-primitives.tsx' } } })
    try {
      const rv = classifyDeclarationEscalation({ cwd: variant, patchText, files: meta.files, split, cleared })
      assert.equal(rv.escalate, true)
      assert.ok(rv.hits.some((h) => h.file === 'frontend/src/components/daemon/tool-card-primitives.tsx' && h.symbol === 'RunningSpinner'))
    } finally { cleanup(variant) }
  } finally { cleanup(cwd) }
})

test('真实归档案例回放：evaluateMicroEscalation 全链路不升档；升档变体输出含文件行号与原因', () => {
  // 1) 两归档 patch 全链路（含权限语境化 + 文档豁免 + 内部共享）→ 不升档、reasons 为空
  for (const c of [
    { slug: 'progress-tool-running-indicator', symbol: 'reviveUnpairedToolSegments', hasDoc: true },
    { slug: 'dialog-active-turn-tool-revive', symbol: 'reviveActiveRunTurn', hasDoc: false },
  ]) {
    const { patchText, meta } = loadCase(c.slug)
    const cwd = makeReplayRepo()
    try {
      const ev = evaluateMicroEscalation({ cwd, patchText, frozenFiles: meta.files, scope: meta.scope })
      assert.equal(ev.escalate, false, `${c.slug} 修复后不应升档：${JSON.stringify(ev.reasons)}`)
      assert.deepEqual(ev.reasons, [])
      assert.ok(ev.checkedSignals.some((s) => s.includes('internal-share:') && s.includes(c.symbol)), '内部共享留痕')
      if (c.hasDoc) {
        assert.ok(ev.checkedSignals.some((s) => s.startsWith('doc_exempt:.sillyspec/docs/')), '文档文件 doc_exempt 留痕')
      }
    } finally { cleanup(cwd) }
  }
  // 2) 升档变体：同一 patch 把内部文件设为包 exports 公开入口 → 升档且诊断带文件:行号与原因
  const { patchText, meta } = loadCase('dialog-active-turn-tool-revive')
  const variant = makeReplayRepo({ pkg: { exports: { '.': './src/components/daemon/runtime-session-helpers.tsx' } } })
  try {
    const ev = evaluateMicroEscalation({ cwd: variant, patchText, frozenFiles: meta.files, scope: meta.scope })
    assert.equal(ev.escalate, true, '公开入口变体仍须升档')
    assert.ok(ev.reasons.includes('content_signal:DECLARATION_RE'))
    const f = ev.findings.find((x) => x.rule === 'content-signal:DECLARATION_RE')
    assert.ok(f && f.type === 'public_contract' && f.decision === 'auto')
    assert.ok(f.files.includes('frontend/src/components/daemon/runtime-session-helpers.tsx'))
    assert.ok(f.evidence.some((e) => /runtime-session-helpers\.tsx:\d+:/.test(e)), `证据含 文件:行号：${JSON.stringify(f.evidence)}`)
  } finally { cleanup(variant) }
})
