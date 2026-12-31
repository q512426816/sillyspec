/**
 * master-own-test-guard-e2e.test.mjs — P0-16 MASTER 子包场景真实 CLI e2e（2026-12-31-verify-own-test-attribution-guard FR-02）
 *
 * 独立于 master-lifecycle-e2e.test.mjs（14 用例 ~10 分钟）：该文件进收口实测面会撑爆 600s 预算导致纯超时
 * （timeout_policy 降档放行 ledger，但归档守卫 evaluateVerifyEvidence 要求零 failed 项）——本文件只承载 P0-16 场景，
 * 与其余生命周期 e2e 共享 _master-e2e-harness 脚手架。禁止手造最终交付状态：全部由 CLI 写出。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  makeTempRepo, cli, buildParentViaRealCli, writeChildCode, git, cleanupRepo, runSmokeEvidence, prepareChildLightweightSpec,
} from './_master-e2e-harness.mjs'

test('E2E-21 P0-16 真实 CLI：轻量子包错实现 + 新增验收测试失败 → flow done 阻断判 A 本变更、不签发 delivered 轮次、不归档（原被「B 基线存量」放行）；修复后同路径交付成功', async () => {
  const repo = makeTempRepo('master-e2e-p016-')
  const parent = '2026-12-31-p016-parent', prefix = '2026-12-31-p016'
  const child = `${prefix}-child-a`
  const ownPath = join(repo.specBase, 'changes', child, 'master-ownership.json')
  try {
    // 仓级 test 命令（归属判定需真实单元测试面；makeTempRepo 不走 init 无 local.yaml）
    mkdirSync(repo.specBase, { recursive: true })
    writeFileSync(join(repo.specBase, 'local.yaml'), 'project:\n  type: generic\ncommands:\n  test: "node --test"\n')
    await buildParentViaRealCli(repo, { parent, prefix, twoChildren: false })
    prepareChildLightweightSpec(repo, child)
    // 用户复现一形态：新增乘法功能故意写错（a*b + 1），新增验收测试期望 6 → 真实单元测试失败
    writeChildCode(repo, { fn: 'multiply', testFile: 'test/multiply.test.mjs', expr: 'a * b', expected: 6, testName: 'multiply 返回乘积', change: child, failFirst: true })
    const r = cli(repo.cwd, ['flow', 'done', '--change', child, '--acceptance', 'skip'])
    const attrLines = r.out.split('\n').filter((l) => /归属|失败由本变更|交付面|阻断 \[/.test(l)).join(' | ')
    assert.notEqual(r.status, 0, `错实现下子包 flow done 不得成功：${attrLines}`)
    assert.match(r.out, /A 本变更引入/, `归属必须判 A：${attrLines}`)
    assert.equal(existsSync(join(repo.specBase, 'changes', 'archive', child)), false, '不得归档')
    if (existsSync(ownPath)) assert.notEqual(JSON.parse(readFileSync(ownPath, 'utf8')).roundState, 'delivered', '不得签发 delivered 轮次')
    // 闭环：修复实现后同一条 flow done 路径交付成功（修复不误伤正常交付）
    git(repo.cwd, ['checkout', '--', 'app.js', 'test/multiply.test.mjs'])
    writeChildCode(repo, { fn: 'multiply', testFile: 'test/multiply.test.mjs', expr: 'a * b', expected: 6, testName: 'multiply 返回乘积', change: child })
    const smoke = runSmokeEvidence(repo, { testFile: 'test/multiply.test.mjs', child })
    let d2 = cli(repo.cwd, ['flow', 'done', '--change', child, '--acceptance', 'agent', '--evidence', smoke])
    if (d2.status !== 0 && /review\.json/.test(d2.out)) {
      writeFileSync(join(repo.specBase, 'changes', child, 'review.json'), JSON.stringify({ schemaVersion: 1, change: child, reviewer: 'subagent', verdict: 'PASS', reviewedAgainst: git(repo.cwd, ['rev-parse', 'HEAD']), findings: [], dimensionNotes: { 乱序: 'n/a', 并发: 'n/a', 切换: 'n/a', 作用域: 'n/a' }, reviewedAt: new Date().toISOString() }, null, 2) + '\n')
      d2 = cli(repo.cwd, ['flow', 'done', '--change', child, '--acceptance', 'agent', '--evidence', smoke])
    }
    assert.equal(d2.status, 0, `修复后应正常交付：${d2.out.split('\n').filter((l) => /❌|⛔/.test(l)).slice(0, 6).join(' | ')}`)
    const own = JSON.parse(readFileSync(join(repo.specBase, 'changes', 'archive', child, 'master-ownership.json'), 'utf8'))
    assert.equal(own.roundState, 'delivered')
  } finally { cleanupRepo(repo) }
})
