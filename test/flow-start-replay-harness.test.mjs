// 2026-12-30-init-and-spec-experience-p1-3 FR-06：可复用隔离回放夹具
//
// 覆盖：一次准备（沙箱 + 模板仓）跑多档位场景矩阵并返回结构化档位/警告/阻断；回放不污染
// 正式变更目录、Git 工作区、平台同步与用户全局状态；CLI 入口（eval/replay/run.mjs --json）可用。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createSandbox, makeRepo, runStartMatrix, checkExpectations, isInsideSandbox, readFlowState, classifyOutput,
} from '../eval/replay/lib/flow-replay.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const RUN_MJS = join(ROOT, 'eval', 'replay', 'run.mjs')

test('隔离回放矩阵：多档位场景一次准备结构化输出', () => {
  const sb = createSandbox()
  try {
    const t0 = Date.now()
    const results = runStartMatrix(sb)
    const failed = checkExpectations(results)
    assert.deepEqual(failed, [], `全部场景符合预期（不符：${failed.join('、')}）`)
    assert.equal(results.length >= 12, true, `矩阵覆盖多档位场景（${results.length} 个）`)
    const byName = Object.fromEntries(results.map((r) => [r.name, r]))
    for (const need of ['plain_ok', 'no_review', 'review', 'turbo', 'micro_auto', 'micro_no_basis', 'micro_authorized', 'micro_mutex', 'manual_micro_warn', 'title_short', 'title_long', 'title_english', 'multi_missing']) {
      assert.ok(byName[need], `矩阵含场景 ${need}`)
    }
    // 结构化字段：档位/警告/阻断/输出字符
    for (const r of results) {
      for (const k of ['exit', 'tier', 'mode', 'review_force', 'turbo', 'routing', 'warnings', 'blockers', 'outputChars']) {
        assert.ok(Object.prototype.hasOwnProperty.call(r, k), `${r.name} 含结构化字段 ${k}`)
      }
      assert.equal(typeof r.outputChars, 'number')
    }
    assert.equal(byName.plain_ok.tier, 'thin')
    assert.equal(byName.no_review.review_force, false)
    assert.equal(byName.turbo.turbo, true)
    assert.equal(byName.micro_auto.mode, 'micro')
    assert.equal(byName.micro_auto.routing.decided_by, 'auto')
    assert.equal(byName.micro_no_basis.routing.basis, null, '漏参落盘 basis=null（实测事实）')
    assert.ok(byName.micro_no_basis.warnings.some((w) => w.includes('未带 --route-basis')), '漏参弱提示存在')
    assert.equal(byName.micro_mutex.exit, 2)
    assert.equal(byName.micro_mutex.flowStatePresent, false, '互斥阻断零落盘')
    assert.ok(byName.multi_missing.blockers.length >= 3, `多条件缺失同屏全列（实际 ${byName.multi_missing.blockers.length}）`)
    const elapsed = Date.now() - t0
    assert.ok(elapsed < 180_000, `一次准备多场景墙钟可接受（${elapsed}ms）`)
  } finally {
    sb.cleanup()
  }
})

test('回放不污染正式环境：全部落盘在沙箱内，真实 HOME 与仓库零副作用', () => {
  const realRepoStateBefore = (() => {
    try { return execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }) } catch { return '' }
  })()
  const hostPointer = join(homedir(), '.sillyspec-platform.json')
  const pointerBefore = existsSync(hostPointer) ? readFileSync(hostPointer, 'utf8') : null
  const sb = createSandbox()
  let results = []
  try {
    results = runStartMatrix(sb)
    // 1) flow-state 落盘全部在沙箱内
    for (const r of results) {
      if (!r.flowStatePresent) continue
      const repo = r.name === 'multi_missing' ? join(sb.work, 'matrix-no-yaml-repo') : join(sb.work, 'matrix-repo')
      const p = join(repo, '.sillyspec', 'changes', r.change, 'flow-state.yaml')
      assert.equal(isInsideSandbox(sb, p), true, `${r.name} 落盘在沙箱内: ${p}`)
      assert.ok(existsSync(p), `${r.name} flow-state 在场`)
    }
    // 2) 正式仓库工作区未被回放改动（并发会话在测试期间可能改工作区文件——按「回放痕迹」判定：
    //    正式仓不出现回放场景变更目录/相关条目；不要求 git status 逐字不变，避免他侧并行编辑误报）
    const realRepoStateAfter = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' })
    const beforeLines = new Set(String(realRepoStateBefore).split(/\r?\n/).filter(Boolean))
    const newLines = String(realRepoStateAfter).split(/\r?\n/).filter((l) => l && !beforeLines.has(l))
    for (const l of newLines) {
      assert.ok(!/2026-12-30-rp-/.test(l), `正式仓无回放场景痕迹: ${l}`)
      assert.ok(!/\.sillyspec[\\/]/.test(l), `正式仓 git 面不出现 .sillyspec 回放痕迹: ${l}`)
    }
    const officialChanges = join(ROOT, '.sillyspec', 'changes')
    for (const name of ['2026-12-30-rp-plain', '2026-12-30-rp-micro-auto', '2026-12-30-rp-multi']) {
      assert.equal(existsSync(join(officialChanges, name)), false, `正式 changes/ 无回放场景目录 ${name}`)
    }
    // 3) 真实 HOME 平台指针未被触碰
    const pointerAfter = existsSync(hostPointer) ? readFileSync(hostPointer, 'utf8') : null
    assert.equal(pointerAfter, pointerBefore, '真实 HOME 指针不变')
    assert.equal(existsSync(join(sb.home, '.sillyspec-platform.json')), false, '沙箱 HOME 无平台指针')
    // 4) 沙箱 HOME 内不出现越界的全局 .sillyspec 状态（除 work 下场景仓）
    assert.equal(existsSync(join(sb.home, '.sillyspec')), false, '沙箱 HOME 无 ~/.sillyspec 全局目录')
  } finally {
    sb.cleanup()
  }
  assert.equal(existsSync(sb.root), false, 'cleanup 后沙箱目录移除')
})

test('classifyOutput/readFlowState 工具函数与 CLI 入口（run.mjs --json）可用', () => {
  const cls = classifyOutput('⚠️ 警告一\n❌ 阻断一\n❓ 需求不够清晰\n普通行')
  assert.deepEqual(cls.warnings, ['⚠️ 警告一'])
  assert.deepEqual(cls.blockers, ['❌ 阻断一', '❓ 需求不够清晰'])

  const r = spawnSync(process.execPath, [RUN_MJS, '--json', '--scenario', 'multi_missing'], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000,
  })
  assert.equal(r.status, 0, `run.mjs --json 应 exit 0: ${r.stderr}`)
  let data = null
  try { data = JSON.parse(r.stdout) } catch { /* handled below */ }
  assert.ok(data && data.total === 1 && data.passed === 1, `结构化 JSON 输出（stdout 非 JSON？${r.stdout.slice(0, 200)}）`)
  assert.equal(data.results[0].name, 'multi_missing')
  assert.ok(Array.isArray(data.results[0].blockers) && data.results[0].blockers.length >= 3)

  // 直接工具：makeRepo + readFlowState 自洽
  const sb = createSandbox()
  try {
    const repo = makeRepo(sb, 'mini', { files: { 'note.txt': 'x\n' } })
    assert.ok(existsSync(join(repo, '.sillyspec', 'local.yaml')))
    assert.equal(readFlowState(repo, 'no-such-change'), null)
  } finally {
    sb.cleanup()
  }
})

// 防误用哨兵：确保没有把测试夹具写进正式 .sillyspec/changes
test('回放场景名不进正式仓变更目录', () => {
  const official = join(ROOT, '.sillyspec', 'changes')
  for (const name of ['2026-12-30-rp-plain', '2026-12-30-rp-micro-auto', '2026-12-30-rp-multi']) {
    assert.equal(existsSync(join(official, name)), false, `正式 changes/ 无回放场景目录 ${name}`)
  }
})
