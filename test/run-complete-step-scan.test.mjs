/**
 * scan 阶段 step 2「构建扫描项目列表」完成后行为测试。
 *
 * 锁住（2026-11-30-scan-perproject-expand-retire）：
 * 1. --output 含结构化 scan_projects YAML 时自动注册 projects/<id>.yaml，
 *    path 写相对源码根的 posix 路径；
 * 2. DB 步骤表保持注册表长度（--deep 11 步），不插入 [项目名] 后缀步骤，
 *    不产出 .runtime/scan-projects.json；
 * 3. 后续 run scan（--status / 取 prompt）不再触发「步骤表与当前定义漂移」重播种。
 *
 * 历史：perProject 展开机制（展开步带 [项目] 后缀）在下一条命令入口按精确名重播种必然
 * 丢弃、原始 perProject 步残留造成每次 scan 必现的假漂移警告，已移除。
 *
 * scan 步骤随 profile 变化：--deep 强制 full profile（11 步含「构建扫描项目列表」）。
 * seed-real-steps：init 后读真实步骤，探测 completed + 构建扫描项目列表 pending，再 --done 带 YAML。
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeRepo, initChange, seedStage, runStage, runCLI, cleanup, report } from './_cli-step-harness.mjs'
import { ProgressManager } from '../src/progress.js'

const count = { passed: 0, failed: 0, failures: [] }
const assert = (cond, msg) => { cond ? (count.passed++, console.log(`  ✅ PASS: ${msg}`)) : (count.failed++, count.failures.push(msg), console.log(`  ❌ FAIL: ${msg}`)) }

console.log('=== scan step 2 项目注册 CLI 行为 ===\n')

console.log('--- step 2 --done 带 scan_projects → 注册项目、步骤表不展开 ---')
{
  const { cwd, specBase } = makeRepo('cli-scan-')
  // packages/myapp 命中 candidates 探测（packages/<id>），用于断言相对路径形态
  mkdirSync(join(cwd, 'packages', 'myapp'), { recursive: true })
  // scan 是辅助阶段，无变更语义；用占位 changeName 让 ProgressManager 落盘
  const cn = '2026-07-25-scan-demo'
  const pm = await initChange(cwd, specBase, cn)
  runCLI(['--dir', cwd, 'run', 'scan', '--deep', '--change', cn], { cwd })
  const names = (await pm.read(cwd, cn)).stages.scan.steps.map(s => s.name)
  const listIdx = names.findIndex(n => n.includes('构建扫描项目列表'))
  // seed：探测 completed，构建扫描项目列表 pending（--done 完成它触发项目注册）
  await seedStage(pm, cwd, cn, 'scan', names.map((name, i) => ({ name, status: i < listIdx ? 'completed' : 'pending' })))

  const yamlOutput = '扫描完成。\n\nscan_projects:\n  - id: myapp\n'
  const r = runStage('scan', cn, cwd, { done: true, output: yamlOutput })

  assert(r.status === 0, `exit 0（实际 ${r.status}）`)
  assert(r.combined.includes('自动注册子项目'), 'stdout 含自动注册提示')

  // FR-01：步骤表保持 11 步、无 [项目名] 后缀步骤、不产出 scan-projects.json
  const after = await new ProgressManager({ specDir: specBase }).read(cwd, cn)
  const scanSteps = after.stages.scan.steps
  assert(scanSteps.length === 11, `DB 步骤表仍为 11 步（实际 ${scanSteps.length}）`)
  assert(!scanSteps.some(s => /\[[^\]]+\]\s*$/.test(s.name || '')), '无 [项目名] 后缀步骤')
  assert(!existsSync(join(specBase, '.runtime', 'scan-projects.json')), '不产出 .runtime/scan-projects.json')

  // FR-03：注册 yaml 的 path 为相对源码根的 posix 路径
  const projYaml = join(specBase, 'projects', 'myapp.yaml')
  assert(existsSync(projYaml), '产物：projects/myapp.yaml 已自动注册')
  const pathLine = ((readFileSync(projYaml, 'utf8').match(/^path:\s*(.+)$/m) || [])[1] || '').trim()
  assert(pathLine === 'packages/myapp', `path 为相对 posix 路径（实际 ${JSON.stringify(pathLine)}）`)

  // FR-02：后续 run scan 不再触发漂移重播种，下一步为注册表顺序 step 3
  const s1 = runCLI(['--dir', cwd, 'run', 'scan', '--status', '--change', cn], { cwd })
  assert(s1.status === 0, `后续 --status exit 0（实际 ${s1.status}）`)
  assert(!s1.combined.includes('步骤表与当前定义漂移'), '后续 --status 无「步骤表与当前定义漂移」警告')
  const s2 = runCLI(['--dir', cwd, 'run', 'scan', '--change', cn], { cwd })
  assert(s2.status === 0, `后续 run scan exit 0（实际 ${s2.status}）`)
  assert(!s2.combined.includes('步骤表与当前定义漂移'), '后续 run scan 无漂移警告')
  assert(/Step 3\/11: 构建环境探测/.test(s2.combined), '下一步为注册表顺序 step 3「构建环境探测」')
  const finalSteps = (await new ProgressManager({ specDir: specBase }).read(cwd, cn)).stages.scan.steps
  assert(finalSteps.length === 11, `后续命令后步骤表仍为 11 步（实际 ${finalSteps.length}）`)
}

cleanup()
report(count.passed, count.failed, count.failures)
