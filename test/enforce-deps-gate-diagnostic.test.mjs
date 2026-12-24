/**
 * enforce-deps-gate-diagnostic 测试
 *
 * 覆盖 enforceDepsGate 诊断分支 + fail-loud（task-04 实现，FR-04/05/06/07）+ plan 解析复用：
 *   - worktreeGone 判定基础（!existsSync(getWorktreePath(changeName))）—— AC-05 分支条件
 *   - getMeta 读取 depsStatus —— AC-06 放行判定基础
 *   - 门核心 ['linked','installed','n/a'] 放行 / 其他 fail-closed（AC-06 回归）
 *   - readPlanCheckboxStatus 解析（与 alignExecuteToPlan 同源真相源，task-01/02 复用）
 *   - e2e（子进程 runCommand execute --done）：depsStatus=failed → 拒绝 exit 1 +
 *     stderr fail-loud"本次 --done 未完成"（AC-05）+ 诊断修复提示
 *
 * 隔离：自建临时 spec 目录 + 临时 worktree 物理目录 + meta.json（mkTmp），
 *       不依赖真实 sillyspec.db / 真实项目 worktree。
 *
 * 说明：enforceDepsGate 是 run.js 内部函数（未 export），拒绝时 process.exit(1)。
 *       故分两层：
 *       (A) 直接单元测试 worktreeGone 判定 + getMeta/depsStatus + 门核心放行回归（确定性）
 *       (B) 子进程跑 runCommand(['execute','--done',...])，构造 depsStatus=failed 拒绝场景，
 *           捕获 stderr/exit 验证 fail-loud"本次 --done 未完成" + 诊断修复提示（AC-05）
 *
 * change 2026-07-06-execute-deps-gate-deadlock（task-05）
 */
import { WorktreeManager } from '../src/worktree.js'
import { ProgressManager } from '../src/progress.js'
import { runCommand } from '../src/run.js'
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, rmSync, lstatSync, symlinkSync } from 'fs'
import { join, resolve } from 'path'
import { tmpdir } from 'os'
import { spawnSync, execFileSync } from 'child_process'
import { fileURLToPath, pathToFileURL } from 'url'

let failed = 0
let passed = 0
const failures = []
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  ✅ PASS: ${msg}`) }
  else { failed++; failures.push(msg); console.log(`  ❌ FAIL: ${msg}`) }
}
function assertEqual(actual, expected, msg) {
  const ok = actual === expected
  if (ok) { passed++; console.log(`  ✅ PASS: ${msg}`) }
  else {
    const detail = `${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`
    failed++; failures.push(detail); console.log(`  ❌ FAIL: ${detail}`)
  }
}

const tmpDirs = []
function mkTmp(prefix) {
  const d = mkdtempSync(join(tmpdir(), `gate-${prefix}-`))
  tmpDirs.push(d)
  return d
}
function cleanup() {
  for (const d of tmpDirs) {
    try { rmSync(d, { recursive: true, force: true }) } catch {}
  }
}

const __filename = fileURLToPath(import.meta.url)
const __dirname = resolve(__filename, '..')
const repoRoot = resolve(__dirname, '..')

console.log('=== enforce-deps-gate-diagnostic 测试 ===\n')

// ════════════════════════════════════════════════════════════
// (A1) worktreeGone 判定基础：!existsSync(getWorktreePath(changeName))
// ════════════════════════════════════════════════════════════
console.log('--- (A1) worktreeGone 判定：物理目录不存在 → existsSync=false ---')
{
  // 非 git 临时目录：WorktreeManager._resolveMainRepoRoot fallback 到 cwd
  // → worktreeBase = cwd/.sillyspec/.runtime/worktrees
  const cwd = mkTmp('gone-cwd')
  const wm = new WorktreeManager({ cwd })
  const changeName = 'demo-change'
  const wtPath = wm.getWorktreePath(changeName)
  assert(typeof wtPath === 'string' && wtPath.length > 0, `getWorktreePath 返回有效路径`)
  // 目录不存在 → worktreeGone 判定（!existsSync）为 true
  assertEqual(existsSync(wtPath), false, '物理目录不存在 → existsSync=false（worktreeGone=true）')

  // 现在创建目录 → existsSync=true → worktreeGone=false
  mkdirSync(wtPath, { recursive: true })
  assertEqual(existsSync(wtPath), true, '创建目录后 existsSync=true（worktreeGone=false）')

  // 删除 → 重新变为 gone
  rmSync(wtPath, { recursive: true, force: true })
  assertEqual(existsSync(wtPath), false, '删除目录后 existsSync=false（worktreeGone=true，模拟 cleanup 终态）')
}

// ════════════════════════════════════════════════════════════
// (A2) getMeta：worktree 目录存在 + meta.json → 返回 depsStatus
// ════════════════════════════════════════════════════════════
console.log('\n--- (A2) getMeta：worktree 目录 + meta.json → 读 depsStatus ---')
{
  const cwd = mkTmp('meta-cwd')
  const wm = new WorktreeManager({ cwd })
  const changeName = 'meta-change'
  const wtPath = wm.getWorktreePath(changeName)
  mkdirSync(wtPath, { recursive: true })

  // 无 meta.json → getMeta 返回 null（depsStatus=undefined → 拒绝路径）
  assertEqual(wm.getMeta(changeName), null, '无 meta.json → getMeta=null')

  // 写 meta.json depsStatus=linked（放行集合内）
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    worktreePath: wtPath, mode: 'native', depsStatus: 'linked', depsMethod: 'junction',
  }, null, 2) + '\n')
  const meta = wm.getMeta(changeName)
  assert(meta !== null, '有 meta.json → getMeta 非 null')
  assertEqual(meta.depsStatus, 'linked', 'getMeta 读取 depsStatus=linked')

  // 改成 failed（拒绝集合）
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    worktreePath: wtPath, mode: 'native', depsStatus: 'failed', depsError: 'install boom',
  }, null, 2) + '\n')
  const metaFail = wm.getMeta(changeName)
  assertEqual(metaFail.depsStatus, 'failed', '改写后 getMeta 读取 depsStatus=failed')
}

// ════════════════════════════════════════════════════════════
// (A3) 门核心放行回归：depsStatus ∈ [linked, installed, n/a] 放行（AC-06）
// ════════════════════════════════════════════════════════════
console.log('\n--- (A3) 门核心放行回归（AC-06）---')
{
  // 复刻 enforceDepsGate 的放行判定（task-04 不改放行标准，D-006@v2）
  const PASS = ['linked', 'installed', 'n/a']
  const gateAllows = (depsStatus) => PASS.includes(depsStatus)
  for (const ds of PASS) {
    assertEqual(gateAllows(ds), true, `AC-06: depsStatus='${ds}' → 门核心放行（return true）`)
  }
  // 拒绝集合（不在放行标准里 → fail-closed）
  for (const ds of ['unknown', 'failed', undefined, null, '']) {
    assertEqual(gateAllows(ds), false, `depsStatus=${JSON.stringify(ds)} → fail-closed（拒绝）`)
  }
}

// ════════════════════════════════════════════════════════════
// (A4) readPlanCheckboxStatus 解析（与 alignExecuteToPlan 同源真相源）
// ════════════════════════════════════════════════════════════
console.log('\n--- (A4) readPlanCheckboxStatus 解析 plan.md / tasks.md ---')
{
  const cwd = mkTmp('plan-cwd')
  const pm = new ProgressManager({}) // readPlanCheckboxStatus 不依赖 specDir，只用 changeDir 参数
  const changeDir = mkTmp('plan-change')

  // 无 plan.md / tasks.md → {0,0}
  const empty = pm.readPlanCheckboxStatus(changeDir)
  assertEqual(empty.total, 0, '无 plan.md/tasks.md → total=0')
  assertEqual(empty.checked, 0, '无 plan.md/tasks.md → checked=0')

  // 全勾 plan.md（3 个 task-NN checkbox）
  writeFileSync(join(changeDir, 'plan.md'),
    '# Plan\n\n## Wave 1\n\n- [x] task-01: a\n- [x] task-02: b\n- [x] task-03: c\n', 'utf8')
  const full = pm.readPlanCheckboxStatus(changeDir)
  assertEqual(full.total, 3, 'plan.md 全勾 → total=3')
  assertEqual(full.checked, 3, 'plan.md 全勾 → checked=3')

  // 部分勾（task-03 未勾）
  writeFileSync(join(changeDir, 'plan.md'),
    '# Plan\n\n## Wave 1\n\n- [x] task-01: a\n- [x] task-02: b\n- [ ] task-03: c\n', 'utf8')
  const partial = pm.readPlanCheckboxStatus(changeDir)
  assertEqual(partial.total, 3, 'plan.md 部分勾 → total=3')
  assertEqual(partial.checked, 2, 'plan.md 部分勾 → checked=2')

  // 非 task-NN 前缀的 checkbox 不被收（避免误捞非任务项）
  writeFileSync(join(changeDir, 'plan.md'),
    '# Plan\n\n- [x] task-01: real task\n- [x] not-a-task: should be ignored\n', 'utf8')
  const filtered = pm.readPlanCheckboxStatus(changeDir)
  assertEqual(filtered.total, 1, '只收 task-NN 前缀（非任务 checkbox 不计）')
  assertEqual(filtered.checked, 1, 'task-NN 勾选计数正确')

  // 回退 tasks.md（删 plan.md）
  rmSync(join(changeDir, 'plan.md'), { force: true })
  writeFileSync(join(changeDir, 'tasks.md'),
    '- [x] task-01: a\n- [ ] task-02: b\n', 'utf8')
  const fallback = pm.readPlanCheckboxStatus(changeDir)
  assertEqual(fallback.total, 2, '回退 tasks.md → total=2')
  assertEqual(fallback.checked, 1, '回退 tasks.md → checked=1')
}

// ════════════════════════════════════════════════════════════
// (B) e2e：runCommand execute --done → enforceDepsGate 拒绝 + fail-loud
//     构造 depsStatus=failed → 门控拒绝（fail-closed）
// ════════════════════════════════════════════════════════════
console.log('\n--- (B) e2e：depsStatus=failed → 拒绝 exit 1 + fail-loud + 诊断提示 ---')
{
  const cwd = mkTmp('e2e-cwd')
  const specDir = mkTmp('e2e-spec')
  const changeName = 'e2e-change'
  const changeDir = join(specDir, 'changes', changeName)

  // 1. 初始化项目 + 变更 + execute 阶段（execute --done 会经 ensureStageSteps 从 plan.md
  //    重建 10 个框架步骤，手动 addStep 的假步骤会被替换；此处只设阶段，步骤由 execute 重建）
  const pm = new ProgressManager({ specDir })
  pm.init(cwd)
  pm.initChange(cwd, changeName)
  pm.setStage(cwd, 'execute', changeName)

  // 2. 写 plan.md（全勾，排除 plan 缺失干扰；execute 步骤可解析）
  writeFileSync(join(changeDir, 'plan.md'),
    `# Plan\n\n## Wave 1\n\n- [x] task-01: do something\n`, 'utf8')

  // 3. 预创建 worktree 物理目录 + meta.json（depsStatus=failed，不在放行集合）
  //    runCommand 中 existingMeta != null → 跳过 wm.create；ensureDepsFreshness 不重供给。
  //    注意：runCommand 启动清理会把 cwd/.sillyspec（含 worktree）当旧版残留删掉，本例
  //    实际走 worktreeGone 诊断分支（重供给路径的失败/成功用例见 B2/B3）
  const wm = new WorktreeManager({ cwd })
  const wtPath = wm.getWorktreePath(changeName)
  mkdirSync(wtPath, { recursive: true })
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    worktreePath: wtPath,
    mode: 'native',
    branch: `sillyspec/${changeName}`,
    baseHash: 'deadbeef',
    depsStatus: 'failed',
    depsMethod: 'install',
    depsError: 'test forced failure',
    depsLockHash: null,
  }, null, 2) + '\n')

  // 4. 子进程跑 runCommand（隔离 process.exit + 捕获 stderr/stdout/exit code）
  const runUrl = JSON.stringify(pathToFileURL(join(repoRoot, 'src', 'run.js')).href)
  const helper = [
    `import { runCommand } from ${runUrl}`,
    `try {`,
    `  await runCommand(['execute', '--done', '--change', ${JSON.stringify(changeName)}, '--spec-dir', ${JSON.stringify(specDir)}, '--skip-approval', '--non-interactive', '--output', 'e2e done attempt'], ${JSON.stringify(cwd)}, ${JSON.stringify(specDir)})`,
    `  process.exit(0)`,
    `} catch (e) { console.error('HELPER_THROW:' + (e && e.message ? e.message : String(e))); process.exit(2) }`,
  ].join('\n')
  const helperPath = join(cwd, '_gate-helper.mjs')
  writeFileSync(helperPath, helper, 'utf8')

  const res = spawnSync(process.execPath, [helperPath], {
    cwd,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 60_000,
  })
  const stderr = res.stderr || ''
  const stdout = res.stdout || ''
  const combined = stdout + stderr
  const code = res.status

  // 门控拒绝 → 进程非 0 退出（enforceDepsGate 调 process.exit(1)）
  assert(code === 1, `AC-05: e2e 进程 exit=1（门控拒绝，实际 exit=${code}）`)

  if (code === 2) {
    console.log(`  ⚠️  e2e helper 抛错（未到门控）：${stderr.slice(-400)}`)
  }

  // AC-05 / Phase 3：fail-loud stderr 含"本次 --done 未完成"阻断块
  assert(combined.includes('本次 --done 未完成'),
    `AC-05: 输出含 fail-loud"本次 --done 未完成，进度未推进"阻断块`)

  // 诊断修复提示：worktreeGone 分支（align/create）或 deps-not-ready 分支（doctor --fix）至少命中一个
  const hasAlignOrCreate = /align-execute-progress|worktree create/i.test(combined)
  const hasDepsFix = /doctor\s+--fix|依赖未就绪/i.test(combined)
  assert(hasAlignOrCreate || hasDepsFix,
    `诊断分支提示存在（align/create 或 doctor --fix/依赖未就绪）`)

  // 进度未推进：门控拒绝（enforceDepsGate 在 completeStep 标 completed 前 process.exit(1)），
  // 故 execute 所有步骤应仍为 pending（无一被标 completed）。execute --done 经 ensureStageSteps
  // 从 plan.md 重建框架步骤（10 个，如「进度确认」「Wave 1 执行」等），手动加的假 step-1 会被替换，
  // 故此处断言「无 step 被 completed」而非查特定假步骤（对齐真实 execute 流程）。
  const after = pm.read(cwd, changeName)
  const execSteps = (after.stages.execute && after.stages.execute.steps) || []
  const anyCompleted = execSteps.some(s => s.status === 'completed')
  assert(execSteps.length > 0 && !anyCompleted,
    `门控拒绝时 execute 无 step 被标 completed（${execSteps.length} 步均 pending，进度未推进）`)
}

// ════════════════════════════════════════════════════════════
// (B2) --done 重供给自救（坑 deps-gate-manual-retry-ineffective，2026-09-15 wp 会话实证）
//      「在 worktree 内手动安装依赖后重试」承诺此前无法兑现：manual install 不改
//      meta.depsStatus，failed 态重试 --done 永远撞墙，唯一出路 doctor --fix。
//      修复后：阻断前门内重供给一次并写回 meta——generic worktree（无生态清单，
//      重供给 n/a）+ failed meta → enforceDepsGate 直接放行（返回 true）+ meta 翻 n/a。
// ════════════════════════════════════════════════════════════
console.log('\n--- (B2) 重供给自救：generic worktree failed → 门放行 + meta 翻 n/a ---')
{
  const { enforceDepsGate } = await import('../src/run/gates.js')
  const cwd = mkTmp('b2-cwd')
  const specDir = mkTmp('b2-spec')
  const changeName = 'b2-change'
  const wm = new WorktreeManager({ cwd })
  const wtPath = wm.getWorktreePath(changeName)
  mkdirSync(wtPath, { recursive: true })
  // 无 package.json/pom.xml 等任何清单 → generic → 重供给 n/a（无 install 成本，确定性）
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    worktreePath: wtPath,
    mode: 'native',
    branch: `sillyspec/${changeName}`,
    baseHash: 'deadbeef',
    depsStatus: 'failed',
    depsMethod: 'install',
    depsError: 'mvn not on PATH（wp 会话同款）',
    depsLockHash: null,
  }, null, 2) + '\n')

  const allowed = await enforceDepsGate('execute', cwd, changeName, null, null, 0, specDir, {}, async () => {})
  assert(allowed === true, '重供给翻 n/a → 门放行（返回 true）')

  const metaAfter = wm.getMeta(changeName)
  assertEqual(metaAfter?.depsStatus, 'n/a', '重供给结果写回 meta（failed → n/a）')
}

// ════════════════════════════════════════════════════════════
// (B3) 重供给救不回 → 仍阻断：nodejs worktree（坏 JSON package.json 让重供给的
//      npm install 确定性失败）+ failed meta → 门 exit(1) + 输出含重供给日志 +
//      doctor --fix 指引。子进程直调 enforceDepsGate（隔离 process.exit；不经
//      runCommand，避开其启动清理删 worktree 的干扰）。
// ════════════════════════════════════════════════════════════
console.log('\n--- (B3) 重供给失败仍阻断：nodejs 坏清单 → exit 1 + 重供给日志 + doctor 指引 ---')
{
  const cwd = mkTmp('b3-cwd')
  const specDir = mkTmp('b3-spec')
  const changeName = 'b3-change'
  const wm = new WorktreeManager({ cwd })
  const wtPath = wm.getWorktreePath(changeName)
  mkdirSync(wtPath, { recursive: true })
  writeFileSync(join(wtPath, 'package.json'), '{invalid-json-forces-reprovision-failure')
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    worktreePath: wtPath,
    mode: 'native',
    branch: `sillyspec/${changeName}`,
    baseHash: 'deadbeef',
    depsStatus: 'failed',
    depsMethod: 'install',
    depsError: 'test forced failure',
    depsLockHash: null,
  }, null, 2) + '\n')

  const gatesUrl = JSON.stringify(pathToFileURL(join(repoRoot, 'src', 'run', 'gates.js')).href)
  const helper = [
    `const { enforceDepsGate } = await import(${gatesUrl})`,
    `await enforceDepsGate('execute', ${JSON.stringify(cwd)}, ${JSON.stringify(changeName)}, null, null, 0, ${JSON.stringify(specDir)}, {}, async () => {})`,
    `process.exit(0)`,
  ].join('\n')
  const helperPath = join(cwd, '_b3-helper.mjs')
  writeFileSync(helperPath, helper, 'utf8')

  const res = spawnSync(process.execPath, [helperPath], { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 120_000 })
  const combined = (res.stdout || '') + (res.stderr || '')
  assert(res.status === 1, `B3: 重供给失败 → 门 exit=1（实际 exit=${res.status}）`)
  assert(/重供给/.test(combined), 'B3: 输出含「重供给」重试路径日志')
  assert(/doctor\s+--fix|依赖未就绪/.test(combined), 'B3: 阻断输出含 doctor --fix 修复指引')
}

// ════════════════════════════════════════════════════════════
// (B4) 重供给前解 junction（2026-12-24 事故：npm ci 经 worktree node_modules junction
//      穿透洗残主仓 node_modules——主仓 .bin 全空、roadhog 等半删）：
//      enforceDepsGate 重供给调用 provisionDeps 前须先解链——worktree/node_modules 指向
//      主仓的 junction/symlink 被解除，坏锁清单让 install 确定性失败，门维持阻断 exit 1，
//      主仓依赖哨兵完好。
// ════════════════════════════════════════════════════════════
console.log('\n--- (B4) enforceDepsGate 重供给前解 junction，主仓 node_modules 完好 ---')
{
  const cwd = mkTmp('b4-cwd')
  const specDir = mkTmp('b4-spec')
  const changeName = 'b4-change'
  const wm = new WorktreeManager({ cwd })
  const wtPath = wm.getWorktreePath(changeName)
  mkdirSync(wtPath, { recursive: true })
  // 主仓真实 node_modules + 哨兵文件
  mkdirSync(join(cwd, 'node_modules'), { recursive: true })
  writeFileSync(join(cwd, 'node_modules', '.main-sentinel'), 'keep')
  // worktree node_modules 链接 → 主仓 node_modules（模拟 junction 快路径供给后的状态）
  const wtNm = join(wtPath, 'node_modules')
  if (process.platform === 'win32') {
    execFileSync('cmd.exe', ['/c', 'mklink', '/J', wtNm, join(cwd, 'node_modules')], { stdio: ['pipe', 'pipe', 'pipe'] })
  } else {
    symlinkSync(join(cwd, 'node_modules'), wtNm, 'dir')
  }
  // 锁清单 hash 不一致 → 重供给落 install 分支；坏 package.json 让 install 快速失败
  writeFileSync(join(cwd, 'package-lock.json'), '{\n  "lockfileVersion": 1\n}\n')
  writeFileSync(join(wtPath, 'package-lock.json'), '{\n  "lockfileVersion": 2\n}\n')
  writeFileSync(join(wtPath, 'package.json'), '{invalid-json-forces-install-failure')
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    worktreePath: wtPath,
    mode: 'native',
    branch: `sillyspec/${changeName}`,
    baseHash: 'deadbeef',
    depsStatus: 'failed',
    depsMethod: 'install',
    depsError: 'test forced failure',
    depsLockHash: 'deadbeef',
  }, null, 2) + '\n')

  const gatesUrl = JSON.stringify(pathToFileURL(join(repoRoot, 'src', 'run', 'gates.js')).href)
  const helper = [
    `const { enforceDepsGate } = await import(${gatesUrl})`,
    `await enforceDepsGate('execute', ${JSON.stringify(cwd)}, ${JSON.stringify(changeName)}, null, null, 0, ${JSON.stringify(specDir)}, {}, async () => {})`,
    `process.exit(0)`,
  ].join('\n')
  const helperPath = join(cwd, '_b4-helper.mjs')
  writeFileSync(helperPath, helper, 'utf8')
  const res = spawnSync(process.execPath, [helperPath], { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 120_000 })
  const combined = (res.stdout || '') + (res.stderr || '')
  assertEqual(res.status, 1, 'B4: 重供给失败仍阻断 exit=1')
  let wtNmIsLink = false
  try { wtNmIsLink = lstatSync(wtNm).isSymbolicLink() } catch { wtNmIsLink = false }
  assert(!wtNmIsLink, 'B4: 重供给前已解除 worktree node_modules 链接（不残留指向主仓的 junction/symlink）')
  assert(existsSync(join(cwd, 'node_modules', '.main-sentinel')), 'B4: 主仓 node_modules 依赖文件完好未被洗')
  assert(/解除.*node_modules.*链接/.test(combined), 'B4: 输出含解链日志')
}

// ════════════════════════════════════════════════════════════
// (B5) ensureDepsFreshness（execute 入口自检重供给）同款解链 / in-place 跳过 / 真实目录不误删
// ════════════════════════════════════════════════════════════
console.log('\n--- (B5) ensureDepsFreshness 重供给前解链 / in-place 跳过 / 真实目录不误删 ---')
{
  const { ensureDepsFreshness } = await import('../src/run/stage.js')
  const linkNodeModules = (target, linkPath) => {
    if (process.platform === 'win32') execFileSync('cmd.exe', ['/c', 'mklink', '/J', linkPath, target], { stdio: ['pipe', 'pipe', 'pipe'] })
    else symlinkSync(target, linkPath, 'dir')
  }
  const isLink = (p) => { try { return lstatSync(p).isSymbolicLink() } catch { return false } }

  // B5a: wt node_modules 是指向主仓的 junction + 锁清单不一致 + 坏 package.json
  {
    const cwd = mkTmp('b5a-cwd')
    const specDir = mkTmp('b5a-spec')
    const changeName = 'b5a-change'
    const wm = new WorktreeManager({ cwd })
    const wtPath = wm.getWorktreePath(changeName)
    mkdirSync(wtPath, { recursive: true })
    mkdirSync(join(cwd, 'node_modules'), { recursive: true })
    writeFileSync(join(cwd, 'node_modules', '.main-sentinel'), 'keep')
    linkNodeModules(join(cwd, 'node_modules'), join(wtPath, 'node_modules'))
    writeFileSync(join(cwd, 'package-lock.json'), '{\n  "lockfileVersion": 1\n}\n')
    writeFileSync(join(wtPath, 'package-lock.json'), '{\n  "lockfileVersion": 2\n}\n')
    writeFileSync(join(wtPath, 'package.json'), '{invalid-json-forces-install-failure')
    const meta = {
      worktreePath: wtPath, mode: 'native', branch: `sillyspec/${changeName}`,
      baseHash: 'deadbeef', depsStatus: 'failed', depsMethod: 'install', depsError: 'forced', depsLockHash: 'deadbeef',
    }
    writeFileSync(join(wtPath, 'meta.json'), JSON.stringify(meta, null, 2) + '\n')
    await ensureDepsFreshness(cwd, changeName, specDir, meta)
    assert(!isLink(join(wtPath, 'node_modules')), 'B5a: 入口自检重供给前已解链（worktree node_modules 不再是指向主仓的链接）')
    assert(existsSync(join(cwd, 'node_modules', '.main-sentinel')), 'B5a: 主仓 node_modules 完好')
    const metaAfter = wm.getMeta(changeName)
    assertEqual(metaAfter?.depsStatus, 'failed', 'B5a: 重供给失败写回 depsStatus=failed')
  }

  // B5b: in-place-fallback 模式跳过解链（worktreePath === cwd；用户外置共享目录链接不应被解）
  {
    const cwd = mkTmp('b5b-cwd')
    const external = mkTmp('b5b-external')
    mkdirSync(join(external, 'node_modules'), { recursive: true })
    writeFileSync(join(external, 'node_modules', '.marker'), 'keep')
    linkNodeModules(join(external, 'node_modules'), join(cwd, 'node_modules'))
    writeFileSync(join(cwd, 'package-lock.json'), '{\n  "lockfileVersion": 1\n}\n')
    writeFileSync(join(cwd, 'package.json'), '{"name":"inplace"}')
    const meta = { worktreePath: cwd, mode: 'in-place-fallback', depsStatus: 'failed', depsError: 'forced', depsLockHash: 'deadbeef' }
    await ensureDepsFreshness(cwd, 'b5b-change', mkTmp('b5b-spec'), meta)
    assert(isLink(join(cwd, 'node_modules')), 'B5b: in-place-fallback 跳过解链（node_modules 链接保留）')
    assert(existsSync(join(external, 'node_modules', '.marker')), 'B5b: 链接目标未被删')
  }

  // B5c: worktree/node_modules 是真实目录（非链接）→ 不误删内容
  {
    const cwd = mkTmp('b5c-cwd')
    const wtPath = new WorktreeManager({ cwd }).getWorktreePath('b5c-change')
    mkdirSync(wtPath, { recursive: true })
    mkdirSync(join(wtPath, 'node_modules', 'real-pkg'), { recursive: true })
    writeFileSync(join(wtPath, 'node_modules', 'real-pkg', 'index.js'), 'x')
    mkdirSync(join(cwd, 'node_modules'), { recursive: true })
    writeFileSync(join(cwd, 'package-lock.json'), '{\n  "lockfileVersion": 1\n}\n')
    writeFileSync(join(wtPath, 'package-lock.json'), '{\n  "lockfileVersion": 2\n}\n')
    writeFileSync(join(wtPath, 'package.json'), '{invalid-json-forces-install-failure')
    const meta = { worktreePath: wtPath, mode: 'native', depsStatus: 'failed', depsError: 'forced', depsLockHash: 'deadbeef' }
    await ensureDepsFreshness(cwd, 'b5c-change', mkTmp('b5c-spec'), meta)
    assert(existsSync(join(wtPath, 'node_modules', 'real-pkg', 'index.js')), 'B5c: 真实目录 node_modules 不被误删')
  }
}

// ════════════════════════════════════════════════════════════
// (B5d) ensureDepsFreshness 冷却期内跳过重供给（FR-04）
// ════════════════════════════════════════════════════════════
console.log('\n--- (B5d) ensureDepsFreshness 冷却期内跳过重供给 ---')
{
  const { ensureDepsFreshness } = await import('../src/run/stage.js')
  const cwd = mkTmp('b5d-cwd')
  const wtPath = new WorktreeManager({ cwd }).getWorktreePath('b5d-change')
  mkdirSync(wtPath, { recursive: true })
  const failedAt = new Date().toISOString()
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    worktreePath: wtPath, mode: 'native', depsStatus: 'failed', depsError: '上次失败哨兵', depsFailedAt: failedAt,
  }, null, 2) + '\n')
  const meta = { worktreePath: wtPath, mode: 'native', depsStatus: 'failed', depsError: '上次失败哨兵', depsFailedAt: failedAt }
  await ensureDepsFreshness(cwd, 'b5d-change', mkTmp('b5d-spec'), meta)
  const after = new WorktreeManager({ cwd }).getMeta('b5d-change')
  assertEqual(after?.depsStatus, 'failed', 'B5d: 冷却期内 ensureDepsFreshness 跳过重供给（depsStatus 不被改写）')
  assertEqual(after?.depsFailedAt, failedAt, 'B5d: depsFailedAt 未被刷新（未执行供给）')
}

// ════════════════════════════════════════════════════════════
// (B6) 非法 depsStatus（如手改 ready）显式报错列合法值，不静默触发重供给（FR-03）
// ════════════════════════════════════════════════════════════
console.log('\n--- (B6) 非法 depsStatus 显式报错并列出合法值，不静默触发重供给 ---')
{
  const cwd = mkTmp('b6-cwd')
  const specDir = mkTmp('b6-spec')
  const changeName = 'b6-change'
  const wm = new WorktreeManager({ cwd })
  const wtPath = wm.getWorktreePath(changeName)
  mkdirSync(wtPath, { recursive: true })
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    worktreePath: wtPath, mode: 'native', branch: `sillyspec/${changeName}`, baseHash: 'deadbeef',
    depsStatus: 'ready', depsMethod: 'manual', depsError: null, depsLockHash: null,
  }, null, 2) + '\n')

  const gatesUrl = JSON.stringify(pathToFileURL(join(repoRoot, 'src', 'run', 'gates.js')).href)
  const helper = [
    `const { enforceDepsGate } = await import(${gatesUrl})`,
    `await enforceDepsGate('execute', ${JSON.stringify(cwd)}, ${JSON.stringify(changeName)}, null, null, 0, ${JSON.stringify(specDir)}, {}, async () => {})`,
    `process.exit(0)`,
  ].join('\n')
  const helperPath = join(cwd, '_b6-helper.mjs')
  writeFileSync(helperPath, helper, 'utf8')
  const res = spawnSync(process.execPath, [helperPath], { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 60_000 })
  const combined = (res.stdout || '') + (res.stderr || '')
  assertEqual(res.status, 1, 'B6: 非法 depsStatus → 门阻断 exit=1')
  assert(/非法/.test(combined) && /ready/.test(combined), 'B6: 输出显式报错非法值 ready')
  assert(/合法值/.test(combined) && /linked/.test(combined) && /installed/.test(combined) && /n\/a/.test(combined),
    'B6: 输出列出合法值集合')
  assert(!/重供给完成/.test(combined), 'B6: 不静默触发重供给')
  const metaAfter = wm.getMeta(changeName)
  assertEqual(metaAfter?.depsStatus, 'ready', 'B6: meta 未被改写为 n/a（未走供给）')
}

// ════════════════════════════════════════════════════════════
// (B7) 重供给失败冷却退避：冷却期内不重复供给且回显上次失败原因（FR-04）
// ════════════════════════════════════════════════════════════
console.log('\n--- (B7) 重供给失败冷却退避：冷却期内不重复供给且回显上次失败原因 ---')
{
  const cwd = mkTmp('b7-cwd')
  const specDir = mkTmp('b7-spec')
  const changeName = 'b7-change'
  const wm = new WorktreeManager({ cwd })
  const wtPath = wm.getWorktreePath(changeName)
  mkdirSync(wtPath, { recursive: true })
  const failedAt = new Date().toISOString()
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    worktreePath: wtPath, mode: 'native', branch: `sillyspec/${changeName}`, baseHash: 'deadbeef',
    depsStatus: 'failed', depsMethod: 'install', depsLockHash: 'deadbeef',
    depsError: 'npm ERR! code ETARGET 上次失败原因哨兵', depsFailedAt: failedAt,
  }, null, 2) + '\n')

  const gatesUrl = JSON.stringify(pathToFileURL(join(repoRoot, 'src', 'run', 'gates.js')).href)
  const helper = [
    `const { enforceDepsGate } = await import(${gatesUrl})`,
    `await enforceDepsGate('execute', ${JSON.stringify(cwd)}, ${JSON.stringify(changeName)}, null, null, 0, ${JSON.stringify(specDir)}, {}, async () => {})`,
    `process.exit(0)`,
  ].join('\n')
  const helperPath = join(cwd, '_b7-helper.mjs')
  writeFileSync(helperPath, helper, 'utf8')
  const res = spawnSync(process.execPath, [helperPath], { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 60_000 })
  const combined = (res.stdout || '') + (res.stderr || '')
  assertEqual(res.status, 1, 'B7: 冷却期内仍阻断 exit=1')
  assert(/冷却/.test(combined), 'B7: 输出含冷却退避提示')
  assert(/上次失败原因/.test(combined) && /ETARGET/.test(combined), 'B7: 回显上次失败原因')
  assert(!/重供给完成/.test(combined), 'B7: 冷却期内未再次触发供给')
  const metaAfter = wm.getMeta(changeName)
  assertEqual(metaAfter?.depsFailedAt, failedAt, 'B7: depsFailedAt 未被刷新（未执行供给）')
}
{
  // B7b: 冷却窗口已过 → 恢复重供给；成功清 depsFailedAt / depsError
  const cwd = mkTmp('b7b-cwd')
  const specDir = mkTmp('b7b-spec')
  const changeName = 'b7b-change'
  const wm = new WorktreeManager({ cwd })
  const wtPath = wm.getWorktreePath(changeName)
  mkdirSync(wtPath, { recursive: true })
  writeFileSync(join(wtPath, 'meta.json'), JSON.stringify({
    worktreePath: wtPath, mode: 'native', branch: `sillyspec/${changeName}`, baseHash: 'deadbeef',
    depsStatus: 'failed', depsMethod: 'install', depsLockHash: null,
    depsError: '老失败哨兵', depsFailedAt: '2000-01-01T00:00:00.000Z',
  }, null, 2) + '\n')

  const gatesUrl = JSON.stringify(pathToFileURL(join(repoRoot, 'src', 'run', 'gates.js')).href)
  const helper = [
    `const { enforceDepsGate } = await import(${gatesUrl})`,
    `const r = await enforceDepsGate('execute', ${JSON.stringify(cwd)}, ${JSON.stringify(changeName)}, null, null, 0, ${JSON.stringify(specDir)}, {}, async () => {})`,
    `console.log('GATE_RETURN:' + r)`,
    `process.exit(0)`,
  ].join('\n')
  const helperPath = join(cwd, '_b7b-helper.mjs')
  writeFileSync(helperPath, helper, 'utf8')
  const res = spawnSync(process.execPath, [helperPath], { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 120_000 })
  const combined = (res.stdout || '') + (res.stderr || '')
  assertEqual(res.status, 0, 'B7b: 冷却窗口已过 → 恢复供给并放行（exit 0）')
  assert(/重供给完成/.test(combined), 'B7b: 冷却过了重新触发供给')
  const metaAfter = wm.getMeta(changeName)
  assertEqual(metaAfter?.depsStatus, 'n/a', 'B7b: 重供给成功写回 depsStatus=n/a')
  assertEqual(metaAfter?.depsFailedAt, undefined, 'B7b: 成功供给清 depsFailedAt')
  assertEqual(metaAfter?.depsError, undefined, 'B7b: 成功供给清 depsError')
}

// ════════════════════════════════════════════════════════════
// (C) 正当收尾放行（坑 deps-gate-cleanup-order，2026-08-28 实证）：worktree 已在
//     apply / execute 空变更 cleanup 时正当清理（meta 随之消失）→ 重试 --done 不再被
//     拦「worktree 不可用」逼 doctor --align。凭据：apply-pathspec-<change>.txt（apply
//     成功落盘）或 execute-cleanup-<change>.json（handleExecuteWorktreeCleanup 回执）。
// ════════════════════════════════════════════════════════════
console.log('\n--- (C) 正当收尾放行：cleanup 后 --done 不再被 deps 门拦 ---')
{
  const { enforceDepsGate } = await import('../src/run/gates.js')
  const makeGoneRepo = () => {
    const cwd = mkTmp('gone-receipt')
    const specBase = join(cwd, '.sillyspec')
    return { cwd, specBase, runtimeRoot: join(specBase, '.runtime') }
  }
  const call = ({ cwd, specBase }) =>
    enforceDepsGate('execute', cwd, 'chg-c', { name: 'step-x' }, [{ name: 'step-x' }], 0, specBase, {}, null)

  // C1: apply 凭据（apply-pathspec 在）→ 放行
  {
    const f = makeGoneRepo()
    mkdirSync(f.runtimeRoot, { recursive: true })
    mkdirSync(join(f.runtimeRoot, 'state'), { recursive: true })
    writeFileSync(join(f.runtimeRoot, 'state', 'apply-pathspec-chg-c.txt'), 'src/a.py\nsrc/b.js\n')
    const r = await call(f)
    assertEqual(r, true, 'C1: worktree gone + apply-pathspec 凭据 → 门放行（return true）')
  }
  // C2: execute 正当清理回执 → 放行
  {
    const f = makeGoneRepo()
    mkdirSync(f.runtimeRoot, { recursive: true })
    mkdirSync(join(f.runtimeRoot, 'state'), { recursive: true })
    writeFileSync(join(f.runtimeRoot, 'state', 'execute-cleanup-chg-c.json'), JSON.stringify({ change: 'chg-c', reason: 'x' }))
    const r = await call(f)
    assertEqual(r, true, 'C2: worktree gone + execute-cleanup 回执 → 门放行（return true）')
  }
  // C3: 无凭据 → 维持阻断（子进程隔离 process.exit；对照 fail-closed 不放水）
  {
    const f = makeGoneRepo()
    const helper = [
      `import { enforceDepsGate } from ${JSON.stringify(pathToFileURL(join(repoRoot, 'src', 'run', 'gates.js')).href)}`,
      `const r = await enforceDepsGate('execute', ${JSON.stringify(f.cwd)}, 'chg-c', { name: 's' }, [{ name: 's' }], 0, ${JSON.stringify(f.specBase)}, {}, null)`,
      `console.log('GATE_RETURN:' + r)`,
      `process.exit(0)`,
    ].join('\n')
    const helperPath = join(f.cwd, '_neg-helper.mjs')
    writeFileSync(helperPath, helper, 'utf8')
    const res = spawnSync(process.execPath, [helperPath], { cwd: f.cwd, encoding: 'utf8', timeout: 60_000 })
    assert(res.status === 1 && !(res.stdout || '').includes('GATE_RETURN'),
      `C3: worktree gone 且无凭据 → 仍阻断 exit=1（实际 exit=${res.status}；凭据缺失不放水）`)
  }
}

cleanup()

console.log(`\n==================================================`)
console.log(`✅ 通过: ${passed}  ❌ 失败: ${failed}`)
console.log(failed === 0 ? '全部通过' : `❌ 失败项: ${failures.join('; ')}`)
console.log(`==================================================`)
process.exit(failed === 0 ? 0 : 1)
