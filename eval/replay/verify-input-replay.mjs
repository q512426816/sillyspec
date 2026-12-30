#!/usr/bin/env node
/**
 * verify-input-replay.mjs — 原模板变更回放（P0-4 / FR-05）。
 *
 * 复现 `2026-12-30-rewrite-agents-instruction-template` 事故：以该变更基线 commit 的树 +
 * 该变更自身交付（不含越界解阻提交 8c9c9829 的白名单/module-map 补录）在临时 worktree 跑
 * lint 与相关测试，并跑基线-only 对照，输出结构化归属结论（B 基线存量放行，无需改他侧白名单）。
 *
 * 用法：node eval/replay/verify-input-replay.mjs [--baseline <sha>] [--own-commits a,b,c] [--json]
 * 默认参数对应原案例（基线 c7172672 / own 提交 e4f69e27,e090940b / 不改任何主仓文件）。
 * 非生产 CLI（.npmignore 已排除 eval/）。
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { extractFailureSignatures, compareFailureSets, classifyVerifyFailure } from '../../src/run/verify-attribution.js'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(here, '..', '..')
const argv = process.argv.slice(2)
const getArg = (name, def) => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def
}
const baseline = getArg('--baseline', 'c7172672f344a5a680b392bc650a05aec70b1aff')
const ownCommits = getArg('--own-commits', 'e4f69e27,e090940b').split(',').map((s) => s.trim()).filter(Boolean)
const jsonOut = argv.includes('--json')

function run(cmd, args, cwd, timeout = 300000) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 32 * 1024 * 1024 })
  return { status: r.status, ok: r.status === 0, stdout: r.stdout || '', stderr: r.stderr || '', output: `${r.stdout || ''}\n${r.stderr || ''}` }
}

function makeWorktree() {
  const wt = mkdtempSync(join(tmpdir(), 'ss-replay-verify-'))
  const add = run('git', ['worktree', 'add', '--detach', '--quiet', wt, baseline], repoRoot)
  if (!add.ok) throw new Error(`worktree add 失败：${add.stderr}`)
  try { symlinkSync(join(repoRoot, 'node_modules'), join(wt, 'node_modules'), 'junction') } catch { /* 依赖缺失由结论 D 体现 */ }
  const cleanup = () => {
    try { rmSync(join(wt, 'node_modules'), { force: true }) } catch { /* 忽略 */ }
    run('git', ['worktree', 'remove', '--force', wt], repoRoot)
    run('git', ['worktree', 'prune'], repoRoot)
    try { rmSync(wt, { recursive: true, force: true }) } catch { /* 忽略 */ }
  }
  return { wt, cleanup }
}

function runLint(cwd) {
  const r = run(process.execPath, ['test/check-syntax.mjs'], cwd)
  const sigs = extractFailureSignatures({ kind: 'lint', output: r.output, exitCode: r.status == null ? 1 : r.status, cwd })
  return { exitCode: r.status, status: r.ok ? 'passed' : 'failed', signatures: sigs.signatures, parseable: r.ok ? true : sigs.parseable, outputTail: r.output.trim().split('\n').slice(-12).join('\n') }
}

const result = { schema: 'verify-input-replay/v1', baseline, ownCommits, steps: {} }
let mainWt = null
let baseWt = null
try {
  // 1) 基线-only 对照
  baseWt = makeWorktree()
  result.steps.baselineLint = runLint(baseWt.wt)

  // 2) 基线 + own 交付（仅 own 提交改动文件，排除越界解阻提交）
  mainWt = makeWorktree()
  const ownFiles = new Set()
  for (const c of ownCommits) {
    const d = run('git', ['diff-tree', '--no-commit-id', '--name-only', '-r', `${c}^`, c], repoRoot)
    for (const f of d.stdout.split('\n').map((x) => x.trim()).filter(Boolean)) {
      if (f === 'test/check-syntax.mjs' || f.startsWith('.sillyspec/')) continue // 越界解阻面不进 own 交付
      ownFiles.add(f)
    }
  }
  let overlaid = 0
  for (const f of ownFiles) {
    for (const c of [...ownCommits].reverse()) {
      const show = run('git', ['show', `${c}:${f}`], repoRoot)
      if (show.ok) {
        const dst = join(mainWt.wt, f)
        mkdirSync(dirname(dst), { recursive: true })
        writeFileSync(dst, show.stdout)
        overlaid++
        break
      }
    }
  }
  result.steps.ownLint = runLint(mainWt.wt)
  result.overlaidFiles = [...ownFiles]

  // 3) 本变更相关测试（抽样核心断言；全量由 pre-push 门承担）
  const tests = ['test/verify-retire-template-cards.test.mjs', 'test/instruction-content.test.mjs', 'test/quick-retired.test.mjs', 'test/output-slim.test.mjs']
  const testRun = run(process.execPath, ['--test', ...tests], mainWt.wt)
  const tsigs = extractFailureSignatures({ kind: 'test', output: testRun.output, exitCode: testRun.status == null ? 1 : testRun.status })
  result.steps.ownTests = { exitCode: testRun.status, status: testRun.ok ? 'passed' : 'failed', signatures: tsigs.signatures, parseable: testRun.ok ? true : tsigs.parseable }

  // 4) 归属结论（隔离 own 交付 × 基线-only 对照）
  const subject = result.steps.ownTests.status === 'failed'
    ? result.steps.ownTests
    : result.steps.ownLint
  const baselineInfo = result.steps.ownTests.status === 'failed'
    ? { status: 'passed', signatures: [], parseable: true } // 本变更测试在基线不存在：以 lint 对照代表基线存量面
    : result.steps.baselineLint
  const attr = classifyVerifyFailure({ isolated: subject, baseline: baselineInfo })
  result.attribution = {
    verdict: attr.verdict, allowed: attr.allowed, reason: attr.reason,
    lintDiff: compareFailureSets(result.steps.baselineLint, result.steps.ownLint),
    unchangedWhitelist: existsSync(join(mainWt.wt, 'test/check-syntax.mjs'))
      && !readFileSync(join(mainWt.wt, 'test/check-syntax.mjs'), 'utf8').includes('flow-validity'),
  }
  result.ok = attr.allowed === true
} catch (e) {
  result.error = String(e && e.message || e)
  result.ok = false
} finally {
  if (mainWt) mainWt.cleanup()
  if (baseWt) baseWt.cleanup()
}

if (jsonOut) console.log(JSON.stringify(result, null, 2))
else {
  console.log(`回放基线 ${baseline}：own ${ownCommits.join(',')}`)
  console.log(`  基线-only lint：${result.steps.baselineLint?.status}（${result.steps.baselineLint?.signatures?.length || 0} 项失败签名）`)
  console.log(`  基线+own lint：${result.steps.ownLint?.status}（${result.steps.ownLint?.signatures?.length || 0} 项）`)
  console.log(`  本变更测试：${result.steps.ownTests?.status}`)
  console.log(`  归属结论：${result.attribution?.verdict}（allowed=${result.attribution?.allowed}）— ${result.attribution?.reason}`)
  console.log(`  未改他侧白名单：${result.attribution?.unchangedWhitelist}`)
  if (result.error) console.log(`  错误：${result.error}`)
}
process.exit(result.ok ? 0 : 1)
