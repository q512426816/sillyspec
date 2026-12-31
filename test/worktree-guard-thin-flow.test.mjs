/**
 * thin（轻量变更）主仓放行用例（2026-11-29-hook-thin-flow-passthrough FR-01~05）
 *
 * 背景：worktree-guard 的阶段门禁只认 current_stage IN ('execute','quick')，轻量变更在 DB 的
 * current_stage 是 thin / brainstorm，永远不在名单内——flow approve 批准后主仓写源码被拦
 * 「没有检测到活跃的 SillySpec 流程」，agent 被迫 worktree create 进树绕行并把「源码只能在
 * worktree 改」固化成记忆。本测试实证 thin 判定的放行面与零回归面：
 *   [1] 已批准 thin（DB active + flow-state tier thin + spec_approved/autopilot）主仓写源码放行
 *   [2] 未批准 thin 仍拦但提示指向 flow approve；tier=thick 走原提示
 *   [3] 无 thin 变更零回归：无 active 行 / brainstorm 阶段提示原文不变
 *   [4] 完整流程不变：execute 并存走原路径 / archived 不参与 / DB 损坏 fail-closed
 *   [5] Bash 侧：已批准放行测试与显式 pathspec 提交、破坏性命令仍拦；未批准维持原行为；
 *       无 opts 的 matchDangerBlacklist 零变化
 *
 * 跨平台：mkdtemp 临时目录 + node:sqlite DatabaseSync 同步绑定；路径全用 path.join。
 */
import {
  shouldBlock,
  shouldBlockWrite,
  _matchDangerBlacklistForTest as matchDangerBlacklist,
} from '../src/hooks/worktree-guard.js'
import { DB } from '../src/db.js'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

let passed = 0
let failed = 0
function assert(condition, message) {
  if (condition) {
    passed++
    console.log('  ✅ ' + message)
  } else {
    failed++
    console.error('  ❌ ' + message)
  }
}

const cleanups = []
function mkProject(prefix) {
  const cwd = mkdtempSync(join(tmpdir(), prefix + '-'))
  cleanups.push(() => {
    try { rmSync(cwd, { recursive: true, force: true }) } catch { /* Windows 偶发文件占用，忽略 */ }
  })
  return cwd
}

/**
 * 在 temp 项目里建 sillyspec.db 并种 changes 行（可多行）。
 * 用 DB 类建库让 findProjectRoot 命中 temp 项目（.sillyspec/.runtime/sillyspec.db 标记）；
 * close 触发 WAL checkpoint，数据落主库供 hook 只读连接读到。
 * rows[]: { name, stage='thin', status='active', lastActive }
 */
function seedDb(cwd, rows) {
  const runtimeDir = join(cwd, '.sillyspec', '.runtime')
  mkdirSync(runtimeDir, { recursive: true })
  mkdirSync(join(runtimeDir, 'state'), { recursive: true })
  const db = new DB(join(runtimeDir, 'sillyspec.db'))
  db.init()
  const sq = db.getDb()
  sq.prepare("INSERT OR IGNORE INTO project (id,name,created_at,updated_at) VALUES (1,'p','t','t')").run()
  sq.prepare('DELETE FROM changes').run()
  for (const r of rows) {
    sq.prepare("INSERT INTO changes (name,current_stage,status,no_worktree,created_at,last_active) VALUES (?,?,?,0,'t',?)")
      .run(r.name, r.stage || 'thin', r.status || 'active', r.lastActive || '2026-01-01T00:00:00Z')
  }
  db.close()
}

/** 写变更目录的 flow-state.yaml（与 writeFlowState 的 yaml.dump 产物同形：顶层 key: value）。 */
function writeFlowState(cwd, change, fields) {
  const dir = join(cwd, '.sillyspec', 'changes', change)
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'flow-state.yaml'),
    Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join('\n') + '\n'
  )
}

const OLD_NONE_HEAD = '没有检测到活跃的 SillySpec 流程。'

try {
  // ── 1. 已批准 thin 主仓写源码放行（FR-01） ──
  console.log('\n[1] 已批准 thin：主仓写源码放行 / autopilot 等价 / 多变更任一命中')
  {
    // 1a. spec_approved=true
    const cwdA = mkProject('wg-thin-approved')
    seedDb(cwdA, [{ name: 'c-thin' }])
    writeFlowState(cwdA, 'c-thin', { tier: 'thin', spec_approved: true })
    assert(
      shouldBlock({ tool: 'Write', filePath: join(cwdA, 'src', 'foo.js'), cwd: cwdA }).blocked === false,
      '1a spec_approved=true：Write 主仓 src/foo.js 放行'
    )
    assert(
      shouldBlock({ tool: 'Edit', filePath: join(cwdA, 'src', 'bar.js'), cwd: cwdA }).blocked === false,
      '1a2 spec_approved=true：Edit 主仓 src/bar.js 放行'
    )

    // 1b. autopilot=true（用户显式授权等价批准，无 spec_approved）
    const cwdB = mkProject('wg-thin-autopilot')
    seedDb(cwdB, [{ name: 'c-auto' }])
    writeFlowState(cwdB, 'c-auto', { tier: 'thin', autopilot: true })
    assert(
      shouldBlockWrite(join(cwdB, 'src', 'foo.js'), cwdB).blocked === false,
      '1b autopilot=true：主仓写源码放行'
    )

    // 1c. 多变更并存：A 未批准（较旧）+ B 已批准（最新）→ 任一命中即放行
    const cwdC = mkProject('wg-thin-multi')
    seedDb(cwdC, [
      { name: 'c-unapproved', lastActive: '2026-11-29T10:00:00Z' },
      { name: 'c-approved', lastActive: '2026-11-29T11:00:00Z' },
    ])
    writeFlowState(cwdC, 'c-unapproved', { tier: 'thin' })
    writeFlowState(cwdC, 'c-approved', { tier: 'thin', spec_approved: true })
    assert(
      shouldBlockWrite(join(cwdC, 'src', 'foo.js'), cwdC).blocked === false,
      '1c 多变更并存：任一已批准即放行'
    )

    // 1d. DB 行 current_stage=brainstorm（flow start 收编 brainstorm 时的实际形态）不影响放行
    const cwdD = mkProject('wg-thin-bsstage')
    seedDb(cwdD, [{ name: 'c-bs', stage: 'brainstorm' }])
    writeFlowState(cwdD, 'c-bs', { tier: 'thin', spec_approved: true })
    assert(
      shouldBlockWrite(join(cwdD, 'src', 'foo.js'), cwdD).blocked === false,
      '1d current_stage=brainstorm 的已批准 thin：放行'
    )
  }

  // ── 2. 未批准 thin：仍拦但提示指向 flow approve；tier=thick 走原提示（FR-02） ──
  console.log('\n[2] 未批准 thin：拦截且提示指向 flow approve / tier=thick 走原提示')
  {
    const cwdA = mkProject('wg-thin-unapproved')
    seedDb(cwdA, [{ name: 'c-thin' }])
    writeFlowState(cwdA, 'c-thin', { tier: 'thin' })
    const blk = shouldBlockWrite(join(cwdA, 'src', 'foo.js'), cwdA)
    assert(blk.blocked === true, '2a 未批准 thin：主仓写源码拦截')
    assert(
      typeof blk.reason === 'string' && blk.reason.includes('flow approve --change c-thin'),
      `2a2 提示含「flow approve --change c-thin」（实际 ${JSON.stringify(blk.reason && blk.reason.slice(0, 80))}）`
    )
    assert(
      typeof blk.reason === 'string' && !blk.reason.includes(OLD_NONE_HEAD),
      '2a3 提示不再出现「没有检测到活跃的 SillySpec 流程」'
    )

    // 2b. 多变更全未批准：提示取 last_active 最新的那个
    const cwdB = mkProject('wg-thin-unapproved-multi')
    seedDb(cwdB, [
      { name: 'c-old', lastActive: '2026-11-29T10:00:00Z' },
      { name: 'c-new', lastActive: '2026-11-29T11:00:00Z' },
    ])
    writeFlowState(cwdB, 'c-old', { tier: 'thin' })
    writeFlowState(cwdB, 'c-new', { tier: 'thin' })
    const blkB = shouldBlockWrite(join(cwdB, 'src', 'foo.js'), cwdB)
    assert(
      blkB.blocked === true && blkB.reason.includes('flow approve --change c-new'),
      '2b 多变更全未批准：提示取 last_active 最新的变更名'
    )

    // 2c. tier=thick（升厚后）即使 spec_approved 也不命中：走真实阶段提示（不触发 thin 新提示）。
    //     2026-11-29-hook-stage-hint-readstage-fix 后 readCurrentStage 返回真实阶段，故断言改为
    //     「不含 flow approve --change」而非钉死 (none) 原文——核心契约是「thick 不走 thin 分支」。
    const cwdC = mkProject('wg-thin-thick')
    seedDb(cwdC, [{ name: 'c-thick' }])
    writeFlowState(cwdC, 'c-thick', { tier: 'thick', spec_approved: true })
    const blkC = shouldBlockWrite(join(cwdC, 'src', 'foo.js'), cwdC)
    assert(blkC.blocked === true, '2c tier=thick 已批准：主仓写源码仍拦截（升厚即失效）')
    assert(
      typeof blkC.reason === 'string' && !blkC.reason.includes('flow approve --change'),
      '2c2 tier=thick：不触发 thin 未批准新提示（走真实阶段提示，非 thin 分支）'
    )

    // 2d. spec_approved 非 true（false / 字符串）不命中
    const cwdD = mkProject('wg-thin-falseflag')
    seedDb(cwdD, [{ name: 'c-false' }])
    writeFlowState(cwdD, 'c-false', { tier: 'thin', spec_approved: false })
    assert(
      shouldBlockWrite(join(cwdD, 'src', 'foo.js'), cwdD).blocked === true,
      '2d spec_approved=false：拦截'
    )
  }

  // ── 3. 无 thin 变更零回归（FR-03） ──
  console.log('\n[3] 无 thin 变更：拦截行为与提示原文零回归')
  {
    // 3a. 无 active 行：原 (none) 提示
    const cwdA = mkProject('wg-thin-none')
    seedDb(cwdA, [])
    const blkA = shouldBlockWrite(join(cwdA, 'src', 'foo.js'), cwdA)
    assert(blkA.blocked === true && blkA.reason.startsWith(OLD_NONE_HEAD), '3a 无 active 变更：原 (none) 提示不变')

    // 3b. brainstorm 阶段且无 flow-state：提示为 brainstorm 阶段条目。
    //     2026-11-29-hook-stage-hint-readstage-fix：readCurrentStage 现返回真实阶段，
    //     brainstorm 变更不再落到 (none)（此断言在上一变更刻意钉死过 (none)，按新行为更新）。
    const cwdB = mkProject('wg-thin-bsplain')
    seedDb(cwdB, [{ name: 'c-bsplain', stage: 'brainstorm' }])
    const blkB = shouldBlockWrite(join(cwdB, 'src', 'foo.js'), cwdB)
    assert(
      blkB.blocked === true && blkB.reason.startsWith('当前在 brainstorm（需求分析）阶段'),
      '3b 完整流程 brainstorm 无 flow-state：提示为 brainstorm 阶段条目（不再是 (none)）'
    )

    // 3c. 变更目录存在但无 flow-state.yaml（完整流程变更）：同样命中 brainstorm 阶段条目
    const cwdC = mkProject('wg-thin-noflowstate')
    seedDb(cwdC, [{ name: 'c-nofs', stage: 'brainstorm' }])
    mkdirSync(join(cwdC, '.sillyspec', 'changes', 'c-nofs'), { recursive: true })
    const blkC = shouldBlockWrite(join(cwdC, 'src', 'foo.js'), cwdC)
    assert(
      blkC.blocked === true && blkC.reason.startsWith('当前在 brainstorm（需求分析）阶段'),
      '3c 变更目录无 flow-state.yaml：提示为 brainstorm 阶段条目（不再是 (none)）'
    )

    // 3d. flow-state 损坏（非 YAML 对象）：fail-closed 仍拦截，提示落到 thin 阶段条目
    //     （stage=thin + flow-state 读不出 → thin 判定不命中 → buildStageHint('thin')）
    const cwdD = mkProject('wg-thin-corruptstate')
    seedDb(cwdD, [{ name: 'c-bad' }])
    const dirD = join(cwdD, '.sillyspec', 'changes', 'c-bad')
    mkdirSync(dirD, { recursive: true })
    writeFileSync(join(dirD, 'flow-state.yaml'), ': : : not yaml [')
    const blkD = shouldBlockWrite(join(cwdD, 'src', 'foo.js'), cwdD)
    assert(
      blkD.blocked === true && blkD.reason.startsWith('当前有轻量变更'),
      '3d flow-state 损坏：fail-closed 仍拦截，提示落到 thin 阶段条目（不再是 (none)）'
    )
  }

  // ── 4. 完整流程不变（FR-04） ──
  console.log('\n[4] 完整流程：execute 并存走原路径 / archived 不参与 / DB 损坏 fail-closed')
  {
    // 4a. execute 变更（last_active 最新）与已批准 thin 并存：2026-11-30-thin-passthrough-parallel-execute
    //     修复后 thin 放行不再被全局 stage 遮蔽——c-exec 无 design 声明，目标不归属任何 execute 变更 → 放行。
    const cwdA = mkProject('wg-thin-execcoexist')
    seedDb(cwdA, [
      { name: 'c-thin', lastActive: '2026-11-29T10:00:00Z' },
      { name: 'c-exec', stage: 'execute', lastActive: '2026-11-29T11:00:00Z' },
    ])
    writeFlowState(cwdA, 'c-thin', { tier: 'thin', spec_approved: true })
    const blkA = shouldBlockWrite(join(cwdA, 'src', 'foo.js'), cwdA)
    assert(blkA.blocked === false, '4a execute 与已批准 thin 并存：thin 放行不再被全局 stage 遮蔽（修复后放行）')

    // 4b. archived 的已批准 thin 不参与：原 (none) 提示
    const cwdB = mkProject('wg-thin-archived')
    seedDb(cwdB, [{ name: 'c-thin', status: 'archived' }])
    writeFlowState(cwdB, 'c-thin', { tier: 'thin', spec_approved: true })
    const blkB = shouldBlockWrite(join(cwdB, 'src', 'foo.js'), cwdB)
    assert(
      blkB.blocked === true && blkB.reason.startsWith(OLD_NONE_HEAD),
      '4b archived 变更的已批准 flow-state 不参与：原 (none) 提示'
    )

    // 4c. DB 损坏：即使磁盘上有已批准 flow-state 也拦截（fail-closed）
    const cwdC = mkProject('wg-thin-dbbroken')
    seedDb(cwdC, [{ name: 'c-thin' }])
    writeFlowState(cwdC, 'c-thin', { tier: 'thin', spec_approved: true })
    const dbPath = join(cwdC, '.sillyspec', '.runtime', 'sillyspec.db')
    writeFileSync(dbPath, 'NOT-SQLITE-GARBAGE-CONTENT')
    try { rmSync(dbPath + '-wal', { force: true }) } catch { /* WAL 侧车可能不存在 */ }
    try { rmSync(dbPath + '-shm', { force: true }) } catch { /* 同上 */ }
    assert(
      shouldBlockWrite(join(cwdC, 'src', 'foo.js'), cwdC).blocked === true,
      '4c DB 损坏：已批准 flow-state 不生效，拦截（fail-closed）'
    )

    // 4d. 变更名含路径片段（DB 脏数据）：不拼路径读取，不放行
    const cwdD = mkProject('wg-thin-traversal')
    seedDb(cwdD, [{ name: '../escape' }])
    writeFlowState(cwdD, 'escape', { tier: 'thin', spec_approved: true })
    assert(
      shouldBlockWrite(join(cwdD, 'src', 'foo.js'), cwdD).blocked === true,
      '4d 变更名含路径片段：不读不放大（safeChangeName）'
    )
  }

  // ── 5. Bash 侧（FR-05） ──
  console.log('\n[5] Bash：已批准放行测试与显式 pathspec 提交 / 破坏性仍拦 / 未批准维持原行为')
  {
    const cwdA = mkProject('wg-thin-bash-approved')
    seedDb(cwdA, [{ name: 'c-thin' }])
    writeFlowState(cwdA, 'c-thin', { tier: 'thin', spec_approved: true })
    const bash = (cmd) => shouldBlock({ tool: 'Bash', command: cmd, cwd: cwdA }, { cwd: cwdA })

    assert(bash('npx vitest run src/foo.test.ts').blocked === false, '5a 已批准：npx vitest run 放行')
    assert(bash('pnpm test').blocked === false, '5a2 已批准：pnpm test 放行')
    assert(bash('node scripts/build.mjs').blocked === false, '5a3 已批准：node 脚本放行')
    assert(bash('git add -- src/foo.js').blocked === false, '5b 已批准：git add 放行')
    assert(bash('git commit -m "feat: x (c-thin task-01)" -- src/foo.js').blocked === false, '5b2 已批准：显式 pathspec git commit 放行')
    assert(bash('git mv a.js b.js').blocked === false, '5b3 已批准：git mv 放行')
    assert(bash('git rm -- old.js').blocked === false, '5b4 已批准：git rm 放行')
    assert(bash('git status').blocked === false, '5b5 已批准：只读白名单照旧放行')

    for (const [cmd, label] of [
      ['git push', 'git push'],
      ['git reset --hard HEAD~1', 'git reset --hard'],
      ['git checkout main', 'git checkout'],
      ['git restore src/foo.js', 'git restore'],
      ['git clean -fd', 'git clean'],
      ['git branch -D feat', 'git branch -D'],
      ['git worktree remove x', 'git worktree remove'],
      ['git stash drop', 'git stash drop'],
      ['rm -rf src', 'rm -rf'],
      ['sudo npm test', 'sudo'],
    ]) {
      const r = bash(cmd)
      assert(
        r.blocked === true && typeof r.reason === 'string' && r.reason.startsWith('dangerous command blocked:'),
        `5c 已批准：${label} 仍拦截且 reason 以 dangerous command blocked: 开头`
      )
    }
    // 链式命令：放行段 + 破坏段 → 整条拦
    assert(bash('npm test && git push').blocked === true, '5c2 链式含破坏段：整条拦截')

    // 未批准：维持原行为
    const cwdB = mkProject('wg-thin-bash-unapproved')
    seedDb(cwdB, [{ name: 'c-thin' }])
    writeFlowState(cwdB, 'c-thin', { tier: 'thin' })
    const bashB = (cmd) => shouldBlock({ tool: 'Bash', command: cmd, cwd: cwdB }, { cwd: cwdB })
    const blkVitest = bashB('npx vitest run')
    assert(blkVitest.blocked === true, '5d 未批准：npx vitest run 拦截（非只读白名单，原行为）')
    assert(
      typeof blkVitest.reason === 'string' && blkVitest.reason.includes('flow approve --change c-thin'),
      '5d2 未批准：Bash 拦截提示同样指向 flow approve'
    )
    assert(bashB('git status').blocked === false, '5d3 未批准：只读白名单照旧放行')

    // 无 opts 的 matchDangerBlacklist：git commit 仍判危险（execute/quick 路径零回归）
    assert(matchDangerBlacklist('git commit -m x') === true, '5e 无 opts matchDangerBlacklist：git commit 仍判危险')
    assert(matchDangerBlacklist('git add -- a.js') === true, '5e2 无 opts matchDangerBlacklist：git add 仍判危险')
    assert(matchDangerBlacklist('git status') === false, '5e3 无 opts matchDangerBlacklist：git status 不判危险')

    // 5f. 已批准：协议回显的链式提交形态（task tick / CLAUDE.md 交付纪律）放行；裸 rm / rmdir 仍拦
    assert(
      bash('git add -- src/foo.js && git commit -m "feat: x (c-thin task-01)" -- src/foo.js').blocked === false,
      '5f 已批准：git add && git commit 链式提交放行'
    )
    assert(bash('rm src/foo.js').blocked === true, '5f2 已批准：裸 rm 仍拦截')
    assert(bash('rmdir src').blocked === true, '5f3 已批准：rmdir 仍拦截')

    // 5g. 无 thin 变更：Bash 原行为零回归——非只读命令拦且 reason 为 (none) 原提示
    const cwdC = mkProject('wg-thin-bash-none')
    seedDb(cwdC, [])
    const blkC = shouldBlock({ tool: 'Bash', command: 'npx vitest run', cwd: cwdC }, { cwd: cwdC })
    assert(
      blkC.blocked === true && typeof blkC.reason === 'string' && blkC.reason.startsWith(OLD_NONE_HEAD),
      '5g 无 thin 变更：npx vitest run 拦截且提示为原 (none) 原文'
    )

    // 5h. execute 与已批准 thin 并存：2026-11-30-thin-passthrough-parallel-execute 修复后 thin 语义生效——
    //     git commit 属 THIN_ALLOWED_GIT_SUBS，不再被 execute 期危险黑名单拦（破坏性命令仍拦，见 8a4/8a5）
    const cwdD = mkProject('wg-thin-bash-execcoexist')
    seedDb(cwdD, [
      { name: 'c-thin', lastActive: '2026-11-29T10:00:00Z' },
      { name: 'c-exec', stage: 'execute', lastActive: '2026-11-29T11:00:00Z' },
    ])
    writeFlowState(cwdD, 'c-thin', { tier: 'thin', spec_approved: true })
    const blkD = shouldBlock({ tool: 'Bash', command: 'git commit -m x', cwd: cwdD }, { cwd: cwdD })
    assert(blkD.blocked === false, '5h execute 与已批准 thin 并存：git commit 按 thin 语义放行（修复后）')
  }

  // ── 6. 非 execute/quick 阶段提示命中真实阶段（FR-01 / FR-06，2026-11-29-hook-stage-hint-readstage-fix） ──
  console.log('\n[6] brainstorm/plan/archive/scan 阶段提示命中（不再是 (none)）；scan/thin 条目存在')
  {
    const cases = [
      ['brainstorm', '当前在 brainstorm（需求分析）阶段'],
      ['plan', '当前在 plan（计划制定）阶段'],
      ['archive', '当前在 archive（归档）阶段'],
      ['scan', '当前在 scan（代码库扫描）阶段'],
    ]
    for (const [stage, head] of cases) {
      const cwd = mkProject('wg-stage-' + stage)
      seedDb(cwd, [{ name: 'c-' + stage, stage }])
      const w = shouldBlockWrite(join(cwd, 'src', 'foo.js'), cwd)
      assert(
        w.blocked === true && typeof w.reason === 'string' && w.reason.startsWith(head) && !w.reason.includes(OLD_NONE_HEAD),
        `6 ${stage} 阶段 Write：提示为该阶段条目（不再是 (none)）`
      )
      const b = shouldBlock({ tool: 'Bash', command: 'node scripts/x.mjs', cwd }, { cwd })
      assert(
        b.blocked === true && typeof b.reason === 'string' && b.reason.startsWith(head),
        `6 Bash ${stage} 阶段：非只读命令提示为该阶段条目`
      )
    }

    // 6b. scan / thin 条目存在且内容不是 (none)
    const cwdS = mkProject('wg-stage-scan-item')
    seedDb(cwdS, [{ name: 'c-scan', stage: 'scan' }])
    const scanBlk = shouldBlockWrite(join(cwdS, 'src', 'foo.js'), cwdS)
    assert(
      typeof scanBlk.reason === 'string' && scanBlk.reason.includes('scan') && !scanBlk.reason.startsWith(OLD_NONE_HEAD),
      '6b scan 条目存在且非 (none) 内容'
    )
    const cwdT = mkProject('wg-stage-thin-item')
    seedDb(cwdT, [{ name: 'c-thinitem', stage: 'thin' }])
    // 不写 flow-state → thin 判定不命中 → buildStageHint('thin')
    const thinBlk = shouldBlockWrite(join(cwdT, 'src', 'foo.js'), cwdT)
    assert(
      typeof thinBlk.reason === 'string' && thinBlk.reason.startsWith('当前有轻量变更') && !thinBlk.reason.startsWith(OLD_NONE_HEAD),
      '6b2 thin 条目存在且非 (none) 内容（flow-state 缺失时的回退）'
    )
  }

  // ── 7. execute/quick 优先（FR-02，2026-11-29-hook-stage-hint-readstage-fix） ──
  console.log('\n[7] execute 优先于更新的 brainstorm 活跃变更（读阶段顺序）')
  {
    // 7a. execute 较早、brainstorm 较新：execute 优先 → 走 worktree 指引，不是 brainstorm 提示
    const cwdA = mkProject('wg-order-exec')
    seedDb(cwdA, [
      { name: 'c-exec', stage: 'execute', lastActive: '2026-11-29T10:00:00Z' },
      { name: 'c-bs', stage: 'brainstorm', lastActive: '2026-11-29T11:00:00Z' },
    ])
    const blkA = shouldBlockWrite(join(cwdA, 'src', 'foo.js'), cwdA)
    assert(blkA.blocked === true, '7a execute 较早 + brainstorm 较新：主仓写仍拦截')
    assert(
      typeof blkA.reason === 'string' && blkA.reason.includes('worktree') && !blkA.reason.startsWith('当前在 brainstorm'),
      '7a2 execute 优先：提示为 worktree 指引，不是 brainstorm 阶段条目'
    )

    // 7b. 纯 brainstorm（无 execute）：提示为 brainstorm 阶段条目
    const cwdB = mkProject('wg-order-bs')
    seedDb(cwdB, [{ name: 'c-bs', stage: 'brainstorm', lastActive: '2026-11-29T11:00:00Z' }])
    const blkB = shouldBlockWrite(join(cwdB, 'src', 'foo.js'), cwdB)
    assert(
      typeof blkB.reason === 'string' && blkB.reason.startsWith('当前在 brainstorm（需求分析）阶段'),
      '7b 纯 brainstorm：提示为 brainstorm 阶段条目'
    )
  }

  // ── 8. 并行 execute + 已批准 thin：thin 放行前置 + design 归属护栏 ──
  //     2026-11-30-thin-passthrough-parallel-execute FR-01/FR-02：thin 放行不再被全局 stage 遮蔽；
  //     目标文件命中某 execute 变更 design 文件变更清单时仍拦并指名归属。
  console.log('\n[8] 并行 execute 下 thin 放行前置；目标属 execute design 交付面仍拦')
  {
    // 8a. 并行 execute + 已批准 thin，c-exec 无 design 声明 → 目标不归属任何 execute 变更 → 放行
    const cwdA = mkProject('wg-thin-parallel-pass')
    seedDb(cwdA, [
      { name: 'c-thin', lastActive: '2026-11-29T10:00:00Z' },
      { name: 'c-exec', stage: 'execute', lastActive: '2026-11-29T11:00:00Z' },
    ])
    writeFlowState(cwdA, 'c-thin', { tier: 'thin', spec_approved: true })
    assert(shouldBlockWrite(join(cwdA, 'src', 'foo.js'), cwdA).blocked === false, '8a Write 并行 execute + 已批准 thin：放行')
    assert(shouldBlock({ tool: 'Edit', filePath: join(cwdA, 'src', 'bar.js'), cwd: cwdA }).blocked === false, '8a2 Edit 放行')
    const bashA = (cmd) => shouldBlock({ tool: 'Bash', command: cmd, cwd: cwdA }, { cwd: cwdA })
    assert(bashA('git add -- src/foo.js && git commit -m "feat: x (c-thin task-01)" -- src/foo.js').blocked === false, '8a3 Bash git add && commit 放行')
    assert(bashA('git push').blocked === true, '8a4 Bash git push 仍拦')
    assert(bashA('git reset --hard HEAD~1').blocked === true, '8a5 Bash git reset --hard 仍拦')

    // 8b. execute 变更 design 文件变更清单声明 src/owned.js → thin 写该文件仍拦并指名 c-exec
    const cwdB = mkProject('wg-thin-parallel-owned')
    seedDb(cwdB, [
      { name: 'c-thin', lastActive: '2026-11-29T10:00:00Z' },
      { name: 'c-exec', stage: 'execute', lastActive: '2026-11-29T11:00:00Z' },
    ])
    writeFlowState(cwdB, 'c-thin', { tier: 'thin', spec_approved: true })
    const execDirB = join(cwdB, '.sillyspec', 'changes', 'c-exec')
    mkdirSync(execDirB, { recursive: true })
    writeFileSync(join(execDirB, 'design.md'), [
      '# design',
      '',
      '## 文件变更清单',
      '',
      '| 操作 | 路径 | 说明 |',
      '|------|------|------|',
      '| M | src/owned.js | execute 变更交付面 |',
      '',
    ].join('\n'))
    const blkB = shouldBlockWrite(join(cwdB, 'src', 'owned.js'), cwdB)
    assert(blkB.blocked === true, '8b 目标属 execute design 清单：thin 仍拦')
    assert(typeof blkB.reason === 'string' && blkB.reason.includes('c-exec'), '8b2 提示指名归属 execute 变更 c-exec')
    assert(shouldBlockWrite(join(cwdB, 'src', 'other.js'), cwdB).blocked === false, '8b3 非 execute 交付面文件仍放行（护栏只针对命中文件）')

    // 8c. design 声明目录前缀（src/sub）→ 其下文件也判归属、仍拦
    const cwdC = mkProject('wg-thin-parallel-owned-dir')
    seedDb(cwdC, [
      { name: 'c-thin', lastActive: '2026-11-29T10:00:00Z' },
      { name: 'c-exec', stage: 'execute', lastActive: '2026-11-29T11:00:00Z' },
    ])
    writeFlowState(cwdC, 'c-thin', { tier: 'thin', spec_approved: true })
    const execDirC = join(cwdC, '.sillyspec', 'changes', 'c-exec')
    mkdirSync(execDirC, { recursive: true })
    writeFileSync(join(execDirC, 'design.md'), '## 文件变更清单\n\n| 操作 | 路径 | 说明 |\n|---|---|---|\n| A | src/sub/ | 目录 |\n')
    assert(shouldBlockWrite(join(cwdC, 'src', 'sub', 'x.js'), cwdC).blocked === true, '8c design 声明目录前缀：其下文件仍拦')

    // 8d. 归属变更已归档（status=archived）→ 不再计入归属集，thin 写其旧交付文件放行
    const cwdD = mkProject('wg-thin-parallel-owned-archived')
    seedDb(cwdD, [
      { name: 'c-thin', lastActive: '2026-11-29T10:00:00Z' },
      { name: 'c-exec', stage: 'execute', status: 'archived', lastActive: '2026-11-29T11:00:00Z' },
    ])
    writeFlowState(cwdD, 'c-thin', { tier: 'thin', spec_approved: true })
    const execDirD = join(cwdD, '.sillyspec', 'changes', 'c-exec')
    mkdirSync(execDirD, { recursive: true })
    writeFileSync(join(execDirD, 'design.md'), '## 文件变更清单\n\n| 操作 | 路径 | 说明 |\n|---|---|---|\n| M | src/owned.js | 归档变更 |\n')
    assert(shouldBlockWrite(join(cwdD, 'src', 'owned.js'), cwdD).blocked === false, '8d 归属变更已归档：不计入归属集，放行')
  }

  // ── 9. Micro 免规格审批 Hook 放行 / 升档后拦截 ──
  console.log('\n[9] Micro 免规格审批：未升档 mode: micro 放行；escalated_from_micro 拦截')
  {
    const cwdM = mkProject('wg-micro-noapproval')
    seedDb(cwdM, [{ name: 'c-micro' }])
    writeFlowState(cwdM, 'c-micro', { tier: 'thin', mode: 'micro' })
    const blkM = shouldBlockWrite(join(cwdM, 'src', 'foo.js'), cwdM)
    assert(blkM.blocked === false, '9a mode: micro 无 spec_approved：主仓写源码放行（免规格审批）')
    const bashM = shouldBlock({ tool: 'Bash', command: 'git status', cwd: cwdM })
    assert(bashM.blocked === false, '9a2 mode: micro：常规 Bash 放行')

    const cwdE = mkProject('wg-micro-escalated')
    seedDb(cwdE, [{ name: 'c-esc' }])
    writeFlowState(cwdE, 'c-esc', { tier: 'thin', escalated_from_micro: '2026-12-29T00:00:00Z' })
    const blkE = shouldBlockWrite(join(cwdE, 'src', 'foo.js'), cwdE)
    assert(blkE.blocked === true, '9b 升档后（无 mode）仍拦截等待 v3 审批')
    assert(String(blkE.reason || '').includes('flow approve'), '9b2 升档拦截提示指向 v3 flow approve')
  }

  // ── 汇总 ──
  console.log(`\n${'='.repeat(60)}`)
  console.log(`✅ 通过: ${passed}  ❌ 失败: ${failed}`)
  console.log(`${'='.repeat(60)}`)
} finally {
  for (const fn of cleanups) fn()
}

if (failed > 0) process.exit(1)
