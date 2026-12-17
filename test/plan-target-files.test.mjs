/**
 * plan-target-files.test.mjs — target_files 声明核验与对账测试套件（task-06 / ir-stage-p3a 收官）
 *
 * 锁定前三任务的行为（commit f332976/c84cacf/b591a80/db13068/95490ba）：
 *   - parseTargetFiles（task-03，src/stages/plan-postcheck.js）：严格解析——inline [] 与块列表
 *     双形态、NEW: 前缀剥离、glob/目录前缀/绝对路径/内部或不对称引号记 invalid（首尾对称
 *     ' / " 包裹剥除放行，2026-12-15-execute-dispatch-frictions ②）、CRLF 入口归一、反斜杠归一。
 *   - validateTargetFiles（task-03，同文件）：幻觉路径/格式非法 ERROR；缺失汇总单条 WARNING、
 *     已存在带 NEW / 流程产物 / allowed_paths 白名单外 / design 清单外 / 跨仓卡剔除 WARNING。
 *   - reconcileTargetFiles（task-04，src/verify-postcheck.js）：三源 actual（形态 A = meta.json 在
 *     → resolveVerifyChangedFiles ctx=null + includeWorkingTree；形态 B = merge-base 分支 diff ∪
 *     status porcelain untracked ∪ apply-pathspec-<change>.txt）+ 三类差集 {matched, missing,
 *     undeclared}；存量无声明 skipped / git 不可用 degraded 不产差集。
 *   - gates 接线（task-05，src/run/gates.js）已随 verify 阶段退役（2026-11-26-verify-stage-retire）
 *     删除（envelope/print/writeReconcileRunResult 导出收口），对应 D 段冒烟一并移除。
 *
 * 两形态×三模式矩阵说明：三模式（git worktree / native / in-place）在单测里以形态 A/B 覆盖为准——
 * in-place 无独立 diff 路径（meta.mode='in-place-fallback' 时 gitDir 即主仓 cwd，与形态 A fixture
 * 中 worktreePath=cwd 的取源路径等价），不单独造分支。
 */
import { execSync, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseTargetFiles, validateTargetFiles } from '../src/stages/plan-postcheck.js'
import { reconcileTargetFiles } from '../src/verify-postcheck.js'

let total = 0, failed = 0
function assert(cond, msg) {
  total++
  if (!cond) { failed++; console.log(`  ❌ FAIL: ${msg}`) }
  else console.log(`  ✅ PASS: ${msg}`)
}

// ── fixture helpers（风格同 plan-postcheck.test.mjs / verify-postcheck-worktree.test.mjs）──

const fm = body => `---\n${body}\n---\n`

function mkDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix))
}

/** 建 git 临时仓（-b main 显式定名：B1 源 merge-base main <branch> 依赖主干叫 main，
 *  本机 init.defaultBranch=master 而 suite 隔离 gitconfig 为 main，显式指定两头都确定） */
function git(cwd, args) {
  return execSync(`git ${args}`, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).toString()
}
function mkRepo(prefix) {
  const dir = mkDir(prefix)
  git(dir, 'init -q -b main')
  git(dir, 'config user.email t@t.t')
  git(dir, 'config user.name t')
  return dir
}
function commitAll(dir, msg) {
  git(dir, 'add -A')
  git(dir, `commit -q -m "${msg}"`)
}

/** 写 change 目录下的 task 卡（validateTargetFiles 的 changeDir 布局 / reconcile 的 specBase 布局同构） */
function writeCard(baseDir, changeName, filename, content) {
  const tasksDir = join(baseDir, '.sillyspec', 'changes', changeName, 'tasks')
  mkdirSync(tasksDir, { recursive: true })
  writeFileSync(join(tasksDir, filename), content)
}

/** 形态 A 的 worktree meta（结构与 verify-postcheck-worktree.test.mjs writeMeta 同源） */
function writeMeta(cwd, change, meta) {
  const metaDir = join(cwd, '.sillyspec', '.runtime', 'worktrees', change)
  mkdirSync(metaDir, { recursive: true })
  writeFileSync(join(metaDir, 'meta.json'), JSON.stringify(meta))
}

// ═══════════════════════════════════════════════════════════════
// A. parseTargetFiles（纯函数，无 IO）
// ═══════════════════════════════════════════════════════════════
console.log('=== A. parseTargetFiles 严格解析 ===\n')

// ── A1. 顶格块列表 + NEW: 剥离与 isNew（与 parseAllowedPaths 坑6① 同款顶格形态）──
{
  const r = parseTargetFiles(fm('id: task-01\ntarget_files:\n- src/a.js\n- NEW:src/b.js'))
  assert(r.missing === false, `顶格块列表 missing=false（实际: ${JSON.stringify(r)}）`)
  assert(r.entries.length === 2, `块列表解析出 2 条（实际: ${JSON.stringify(r.entries)}）`)
  assert(r.entries[0].raw === 'src/a.js' && r.entries[0].path === 'src/a.js' && r.entries[0].isNew === false,
    `普通条目 raw/path/isNew 正确（实际: ${JSON.stringify(r.entries[0])}）`)
  assert(r.entries[1].raw === 'NEW:src/b.js' && r.entries[1].path === 'src/b.js' && r.entries[1].isNew === true,
    `NEW: 剥离前缀、isNew=true、path 净化（实际: ${JSON.stringify(r.entries[1])}）`)
  assert(r.entries.every(e => e.invalid === null), '合法条目 invalid=null')
}

// ── A2. 缩进块列表 ──
{
  const r = parseTargetFiles(fm('id: task-01\ntarget_files:\n  - src/a.js\n  - NEW:src/b.js'))
  assert(!r.missing && r.entries.length === 2 && r.entries[1].isNew,
    `缩进块列表同样解析（实际: ${JSON.stringify(r.entries)}）`)
}

// ── A3. inline [] 数组 ──
{
  const r = parseTargetFiles(fm('id: task-01\ntarget_files: [src/a.js, NEW:src/b.js]'))
  assert(!r.missing && r.entries.length === 2 && r.entries[0].path === 'src/a.js' && r.entries[1].path === 'src/b.js',
    `inline [] 形态解析（实际: ${JSON.stringify(r.entries)}）`)
}

// ── A4. glob（* 与 ?）→ invalid ──
{
  const r = parseTargetFiles(fm('id: task-01\ntarget_files:\n- src/*.js\n- src/a?.js'))
  assert(r.entries[0].invalid && r.entries[0].invalid.includes('通配符'),
    `* glob 记 invalid（实际: ${r.entries[0].invalid}）`)
  assert(r.entries[1].invalid && r.entries[1].invalid.includes('通配符'),
    `? 通配记 invalid（实际: ${r.entries[1].invalid}）`)
  assert(r.entries[0].path === 'src/*.js', 'invalid 条目仍保留原文 path（处置归校验层）')
}

// ── A5. 目录前缀（/ 结尾）→ invalid ──
{
  const r = parseTargetFiles(fm('id: task-01\ntarget_files:\n- src/dir/'))
  assert(r.entries[0].invalid && r.entries[0].invalid.includes('目录前缀'),
    `目录前缀记 invalid（实际: ${r.entries[0].invalid}）`)
}

// ── A6. 引号（坑 2026-12-15-execute-dispatch-frictions ②语义更新）：YAML 合法的首尾对称
// 包裹引号（' / "）剥除后按裸路径放行——脚本化生成卡片（js-yaml dump）写带引号标量是
// YAML 等价形态，旧「一律 invalid」整批误拦；反引号（非 YAML 标量引用形态）/内部引号/
// 不对称引号仍 invalid（对账字面保护不变）。──
{
  const r = parseTargetFiles(fm('id: task-01\ntarget_files:\n- "src/a.js"\n- \'src/b.js\'\n- `src/c.js`\n- src/"x.js"'))
  assert(r.entries[0].invalid === null && r.entries[0].path === 'src/a.js',
    `双引号包裹剥除放行（实际: ${JSON.stringify(r.entries[0])}）`)
  assert(r.entries[1].invalid === null && r.entries[1].path === 'src/b.js',
    `单引号包裹剥除放行（实际: ${JSON.stringify(r.entries[1])}）`)
  assert(r.entries[2].invalid && r.entries[2].invalid.includes('引号'),
    `反引号仍 invalid（实际: ${r.entries[2].invalid}）`)
  assert(r.entries[3].invalid && r.entries[3].invalid.includes('引号'),
    `内部引号仍 invalid（实际: ${r.entries[3].invalid}）`)
  const r2 = parseTargetFiles(fm("id: task-01\ntarget_files: ['NEW:src/new.ts']"))
  assert(r2.entries[0].invalid === null && r2.entries[0].isNew === true && r2.entries[0].path === 'src/new.ts',
    `NEW: 前缀 + 引号包裹组合放行（实际: ${JSON.stringify(r2.entries[0])}）`)
}

// ── A7. 绝对路径（/ 前缀、盘符、UNC 反斜杠）→ invalid ──
{
  const r = parseTargetFiles(fm('id: task-01\ntarget_files: [/abs/a.js, C:/x/a.js, D:\\x\\a.js, \\\\srv\\share\\a.js]'))
  assert(r.entries.every(e => e.invalid && e.invalid.includes('绝对路径')),
    `/ 前缀、盘符、UNC 全记绝对路径 invalid（实际: ${JSON.stringify(r.entries.map(e => [e.path, e.invalid]))}）`)
}

// ── A8. 无字段 / 空列表 / 无 frontmatter / 非列表标量 → missing=true（存量卡兼容口径）──
{
  const none = parseTargetFiles(fm('id: task-01\ngoal: x'))
  assert(none.missing === true && none.entries.length === 0, '无 target_files 字段 → missing=true')
  const emptyInline = parseTargetFiles(fm('id: task-01\ntarget_files: []'))
  assert(emptyInline.missing === true, '空 inline [] → missing=true')
  const noFm = parseTargetFiles('# 无 frontmatter 的卡\n')
  assert(noFm.missing === true, '无 frontmatter → missing=true')
  const scalar = parseTargetFiles(fm('id: task-01\ntarget_files: src/a.js'))
  assert(scalar.missing === true, '非列表标量形态 → missing=true（与 parseAllowedPaths 家族同口径）')
}

// ── A9. CRLF 整卡（入口归一）──
{
  const r = parseTargetFiles(fm('id: task-01\ntarget_files:\n- src/a.js\n- NEW:src/b.js').replace(/\n/g, '\r\n'))
  assert(!r.missing && r.entries.length === 2 && r.entries[1].isNew,
    `CRLF 内容入口归一后仍解析（实际: ${JSON.stringify(r.entries)}）`)
}

// ── A10. 反斜杠归一（Windows 风格相对路径 → 正斜杠，不算 invalid）──
{
  const r = parseTargetFiles(fm('id: task-01\ntarget_files:\n- src\\win\\a.js'))
  assert(r.entries[0].path === 'src/win/a.js' && r.entries[0].invalid === null,
    `反斜杠归一正斜杠且合法（实际: ${JSON.stringify(r.entries[0])}）`)
}

// ── A11. NEW: 剥离后为空 → invalid ──
{
  const r = parseTargetFiles(fm('id: task-01\ntarget_files: [NEW:]'))
  assert(r.entries[0].invalid && r.entries[0].invalid.includes('前缀后为空'),
    `NEW: 空壳记 invalid（实际: ${r.entries[0].invalid}）`)
}

// ═══════════════════════════════════════════════════════════════
// B. validateTargetFiles（声明核验器）
// ═══════════════════════════════════════════════════════════════
console.log('\n=== B. validateTargetFiles 声明核验 ===\n')

// ── B1. 幻觉路径 ERROR：repoRoot 下不存在且未加 NEW: ──
{
  const changeDir = mkDir('tf-val-1-')
  const repoRoot = mkDir('tf-val-1-root-')
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'), fm('id: task-01\ntarget_files:\n- src/ghost.js'))
  const r = validateTargetFiles(changeDir, repoRoot)
  assert(r.ok === false, `幻觉路径 → ok=false（实际: ${JSON.stringify(r)}）`)
  assert(r.errors.length === 1 && r.errors[0].includes('幻觉路径'), `error 文案含「幻觉路径」（实际: ${JSON.stringify(r.errors)}）`)
  assert(r.errors[0].includes('task-01'), 'error 文案带 task 标识')
  assert(r.warnings.length === 0, `无 design/allowed_paths 上下文时不产附加警告（实际: ${JSON.stringify(r.warnings)}）`)
}

// ── B2. 格式非法 ERROR（glob / 目录前缀 / 内部引号 / 绝对路径各一条）──
// 注：首尾对称的 YAML 引号包裹（"src/q.js" / 'src/q.js'）按 2026-12-15 新语义剥除放行（A6），
// 此处用路径内部引号（非对称包裹）保持「引号仍非法」的严格口径冒烟。
{
  const changeDir = mkDir('tf-val-2-')
  const repoRoot = mkDir('tf-val-2-root-')
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'),
    fm('id: task-01\ntarget_files: [src/*.js, src/dir/, src/"q.js", /abs/a.js]'))
  const r = validateTargetFiles(changeDir, repoRoot)
  assert(r.ok === false, '四种非法形态 → ok=false')
  assert(r.errors.length === 4, `每条非法各一个 error（实际 ${r.errors.length} 条: ${JSON.stringify(r.errors)}）`)
  assert(r.errors.every(e => e.includes('格式非法')), 'error 文案统一含「格式非法」')
}

// ── B3. 缺失汇总单条 WARNING：多卡只有一条（X-13）──
{
  const changeDir = mkDir('tf-val-3-')
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'), fm('id: task-01\ngoal: x'))
  writeFileSync(join(changeDir, 'tasks', 'task-02.md'), fm('id: task-02\ngoal: x'))
  const r = validateTargetFiles(changeDir, null)
  assert(r.ok === true, '缺字段仅 WARNING 不阻断（ok=true）')
  assert(r.warnings.length === 1, `两卡缺字段只产 1 条汇总（实际: ${JSON.stringify(r.warnings)}）`)
  assert(r.warnings[0].includes('2 张'), '汇总文案带卡数')
}

// ── B4. 已存在文件带 NEW: → WARNING（前缀误用）──
{
  const changeDir = mkDir('tf-val-4-')
  const repoRoot = mkDir('tf-val-4-root-')
  mkdirSync(join(repoRoot, 'src'), { recursive: true })
  writeFileSync(join(repoRoot, 'src', 'a.js'), 'x')
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'), fm('id: task-01\ntarget_files:\n- NEW:src/a.js'))
  const r = validateTargetFiles(changeDir, repoRoot)
  assert(r.ok === true, 'NEW 误用不阻断（ok=true）')
  assert(r.warnings.length === 1 && r.warnings[0].includes('已存在'),
    `WARNING 提示去前缀（实际: ${JSON.stringify(r.warnings)}）`)
}

// ── B5. allowed_paths 白名单外 → WARNING（X-5 提前暴露越权）──
{
  const changeDir = mkDir('tf-val-5-')
  const repoRoot = mkDir('tf-val-5-root-')
  mkdirSync(join(repoRoot, 'src'), { recursive: true })
  writeFileSync(join(repoRoot, 'src', 'outside.js'), 'x')
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'),
    fm('id: task-01\nallowed_paths:\n- src/inside.js\ntarget_files:\n- src/outside.js'))
  const r = validateTargetFiles(changeDir, repoRoot)
  assert(r.ok === true && r.errors.length === 0, '白名单外仅 WARNING 不阻断')
  assert(r.warnings.length === 1 && r.warnings[0].includes('allowed_paths'),
    `WARNING 文案含 allowed_paths 越权提示（实际: ${JSON.stringify(r.warnings)}）`)
}

// ── B5b. allowed_paths 目录前缀可覆盖精确 target_file（pathMatches 容差，不误报）──
{
  const changeDir = mkDir('tf-val-5b-')
  const repoRoot = mkDir('tf-val-5b-root-')
  mkdirSync(join(repoRoot, 'src'), { recursive: true })
  writeFileSync(join(repoRoot, 'src', 'a.js'), 'x')
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'),
    fm('id: task-01\nallowed_paths:\n- src/\ntarget_files:\n- src/a.js'))
  const r = validateTargetFiles(changeDir, repoRoot)
  assert(r.ok === true && r.warnings.length === 0,
    `目录前缀 allowed_paths 覆盖精确声明 → 无白名单警告（实际: ${JSON.stringify(r.warnings)}）`)
}

// ── B6. repoRoot=null 跳过存在性（纯函数测试场景）──
{
  const changeDir = mkDir('tf-val-6-')
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'), fm('id: task-01\ntarget_files:\n- src/ghost.js'))
  const r = validateTargetFiles(changeDir, null)
  assert(r.ok === true && r.errors.length === 0, 'repoRoot=null 不做幻觉核验（ok=true）')
  assert(r.warnings.length === 0, '无其他噪音警告')
}

// ── B7. 流程产物路径 → WARNING（.sillyspec/changes/ 前缀 / meta.json）──
{
  const changeDir = mkDir('tf-val-7-')
  const repoRoot = mkDir('tf-val-7-root-')
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'),
    fm('id: task-01\ntarget_files: [.sillyspec/changes/x/meta.json, meta.json]'))
  const r = validateTargetFiles(changeDir, repoRoot)
  assert(r.ok === true && r.errors.length === 0, '流程产物不阻断（不存在也不报幻觉——核验已跳过）')
  assert(r.warnings.length === 2 && r.warnings.every(w => w.includes('流程产物')),
    `两条流程产物各一条 WARNING（实际: ${JSON.stringify(r.warnings)}）`)
}

// ── B8. design 清单交叉：清单外 WARNING / 清单内不误报 ──
{
  const changeDir = mkDir('tf-val-8-')
  const repoRoot = mkDir('tf-val-8-root-')
  mkdirSync(join(repoRoot, 'src'), { recursive: true })
  writeFileSync(join(repoRoot, 'src', 'in-design.js'), 'x')
  writeFileSync(join(repoRoot, 'src', 'out-of-design.js'), 'x')
  writeFileSync(join(changeDir, 'design.md'),
    ['# D', '', '## 文件变更清单', '', '| 操作 | 文件路径 | 说明 |', '|---|---|---|', '| 修改 | src/in-design.js | x |', ''].join('\n'))
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  // 卡 A：声明清单外文件（allowed_paths 覆盖它以隔离信号，只剩 design 漂移警告）
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'),
    fm('id: task-01\nallowed_paths:\n- src/out-of-design.js\ntarget_files:\n- src/out-of-design.js'))
  // 卡 B：声明清单内文件 → 无警告
  writeFileSync(join(changeDir, 'tasks', 'task-02.md'),
    fm('id: task-02\nallowed_paths:\n- src/in-design.js\ntarget_files:\n- src/in-design.js'))
  const r = validateTargetFiles(changeDir, repoRoot)
  assert(r.ok === true, 'design 漂移仅 WARNING')
  assert(r.warnings.length === 1 && r.warnings[0].includes('不在 design.md 文件变更清单内'),
    `清单外一条 design 漂移 WARNING（实际: ${JSON.stringify(r.warnings)}）`)
  assert(r.warnings[0].includes('task-01'), '警告定位到声明的卡')
}

// ── B9. 跨仓卡剔除：repo: 键 → WARNING 提示 + 不做主仓存在性核验 ──
{
  const changeDir = mkDir('tf-val-9-')
  const repoRoot = mkDir('tf-val-9-root-')
  mkdirSync(join(changeDir, 'tasks'), { recursive: true })
  writeFileSync(join(changeDir, 'tasks', 'task-01.md'),
    fm('id: task-01\nrepo: other-repo\ntarget_files:\n- src/ghost-in-other-repo.js'))
  const r = validateTargetFiles(changeDir, repoRoot)
  assert(r.ok === true && r.errors.length === 0, '跨仓卡不参与主仓核验（不存在路径不报幻觉，D-004）')
  assert(r.warnings.length === 1 && r.warnings[0].includes('跨仓卡'),
    `跨仓剔除提示一条（实际: ${JSON.stringify(r.warnings)}）`)
}

// ═══════════════════════════════════════════════════════════════
// C. reconcileTargetFiles（真实 git 仓 fixture）
// ═══════════════════════════════════════════════════════════════
console.log('\n=== C. reconcileTargetFiles 对账（git fixture）===\n')

// ── C1. 形态 A（meta.json 在）三类差集齐全：matched ∪ missing ∪ undeclared ──
{
  const dir = mkRepo('tf-rec-1-')
  try {
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'src', 'a.js'), 'base')
    writeFileSync(join(dir, 'src', 'b.js'), 'base')
    writeFileSync(join(dir, 'src', 'extra.js'), 'base')
    commitAll(dir, 'base')
    const baseHash = git(dir, 'rev-parse HEAD').trim()

    const change = 'tf-rec-1'
    // 声明：a.js（存量修改）+ new-file.js（NEW: 未跟踪新建）+ b.js（声明了但没做 → ②类）
    writeCard(dir, change, 'task-01.md',
      fm('id: task-01\ntarget_files:\n- src/a.js\n- NEW:src/new-file.js\n- src/b.js'))
    // meta 在 → 形态 A；worktreePath 指主仓（等价于 in-place/无独立 worktree 目录的取源路径）
    writeMeta(dir, change, { baseHash, worktreePath: dir, mode: 'worktree' })
    // 实际改动：改 a.js（未 commit）+ 新建 new-file.js（未跟踪）+ 改 extra.js（未声明 → ③类）
    writeFileSync(join(dir, 'src', 'a.js'), 'changed')
    writeFileSync(join(dir, 'src', 'new-file.js'), 'new')
    writeFileSync(join(dir, 'src', 'extra.js'), 'scope-creep')

    const r = reconcileTargetFiles({ cwd: dir, changeName: change })
    assert(r.status === 'missing_declared', `②类在场 → missing_declared（实际: ${r.status}）`)
    assert(JSON.stringify(r.matched) === JSON.stringify(['src/a.js', 'src/new-file.js']),
      `①交集 = a.js + new-file.js（形态 A includeWorkingTree 捕未跟踪 NEW 文件）（实际: ${JSON.stringify(r.matched)}）`)
    assert(r.missing.length === 1 && r.missing[0].task === 'task-01' && r.missing[0].path === 'src/b.js',
      `②类逐条报 task + path（实际: ${JSON.stringify(r.missing)}）`)
    assert(r.undeclared.length === 1 && r.undeclared[0].path === 'src/extra.js',
      `③类 = extra.js（scope creep）（实际: ${JSON.stringify(r.undeclared)}）`)
    assert(r.form === 'worktree', `形态 A 判定（实际: ${r.form}）`)
    assert(r.sources.includes('worktree:status-porcelain(uncommitted)'), `uncommitted 源在列（实际: ${JSON.stringify(r.sources)}）`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// ── C2. 形态 A 全落地 → status=ok（NEW 未跟踪文件不落②类假红，R-04/R-05）──
{
  const dir = mkRepo('tf-rec-2-')
  try {
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'src', 'a.js'), 'base')
    commitAll(dir, 'base')
    const baseHash = git(dir, 'rev-parse HEAD').trim()

    const change = 'tf-rec-2'
    writeCard(dir, change, 'task-01.md', fm('id: task-01\ntarget_files:\n- src/a.js\n- NEW:src/new-file.js'))
    writeMeta(dir, change, { baseHash, worktreePath: dir, mode: 'worktree' })
    writeFileSync(join(dir, 'src', 'a.js'), 'changed')
    writeFileSync(join(dir, 'src', 'new-file.js'), 'new')

    const r = reconcileTargetFiles({ cwd: dir, changeName: change })
    assert(r.status === 'ok', `全部落地 → ok（实际: ${r.status}, missing=${JSON.stringify(r.missing)}, undeclared=${JSON.stringify(r.undeclared)}）`)
    assert(r.matched.length === 2, `两声明全进交集（实际: ${JSON.stringify(r.matched)}）`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// ── C3. 形态 B（meta 已删）：NEW untracked 文件进 actual（B2 status porcelain，R-05）──
{
  const dir = mkRepo('tf-rec-3-')
  try {
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'src', 'a.js'), 'base')
    commitAll(dir, 'base')

    const change = 'tf-rec-3'
    writeCard(dir, change, 'task-01.md', fm('id: task-01\ntarget_files:\n- NEW:src/new-thing.js'))
    writeFileSync(join(dir, 'src', 'new-thing.js'), 'untracked new')

    const r = reconcileTargetFiles({ cwd: dir, changeName: change })
    assert(r.status === 'ok', `NEW untracked 不在 missing（实际: ${r.status}, missing=${JSON.stringify(r.missing)}）`)
    assert(JSON.stringify(r.matched) === JSON.stringify(['src/new-thing.js']), `untracked NEW 进交集（实际: ${JSON.stringify(r.matched)}）`)
    assert(r.form === 'post-apply', `无 meta → 形态 B（实际: ${r.form}）`)
    assert(r.sources.includes('main:status-porcelain(untracked-all)'), `B2 源在列（实际: ${JSON.stringify(r.sources)}）`)
    // 基建文件（.sillyspec/changes/ 下的 task 卡自身在 status untracked 里）不算 undeclared
    assert(r.undeclared.length === 0 && JSON.stringify(r.undeclared) === '[]',
      `task 卡等 .sillyspec/changes/ 基建文件不落③类（实际: ${JSON.stringify(r.undeclared)}）`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// ── C4. 形态 B 之 B1 merge-base 分支 diff 源（分支存在时锚定对账）──
{
  const dir = mkRepo('tf-rec-4-')
  try {
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'src', 'a.js'), 'base')
    commitAll(dir, 'base')
    const change = 'tf-rec-4'
    git(dir, `branch sillyspec/${change}`) // 分支存在 → B1 merge-base 锚定 diff 生效

    writeCard(dir, change, 'task-01.md', fm('id: task-01\ntarget_files:\n- src/a.js'))
    writeFileSync(join(dir, 'src', 'a.js'), 'tracked mod（未 commit，diff <mergeBase> 对工作树可见）')

    const r = reconcileTargetFiles({ cwd: dir, changeName: change })
    assert(r.status === 'ok' && JSON.stringify(r.matched) === JSON.stringify(['src/a.js']),
      `B1 锚定 diff 捕 tracked 修改（实际: ${r.status}, ${JSON.stringify(r.matched)}）`)
    assert(r.sources.includes('main:diff-merge-base'), `B1 源在列（实际: ${JSON.stringify(r.sources)}）`)
    assert(r.sources.includes('main:status-porcelain(untracked-all)'), 'B2 源同在（并集口径）')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// ── C5. 形态 B 之 B3 apply-pathspec 兜底源（主仓全 commit 后唯一来源）──
{
  const dir = mkRepo('tf-rec-5-')
  try {
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'src', 'a.js'), 'base')
    const change = 'tf-rec-5'
    writeCard(dir, change, 'task-01.md', fm('id: task-01\ntarget_files:\n- src/from-pathspec.js'))
    commitAll(dir, 'base+card（status 清空，B1 无分支省略、B2 空）')

    // apply 落盘的精确清单（worktree-apply.js:1145 同源产物）
    const runtimeDir = join(dir, '.sillyspec', '.runtime')
    mkdirSync(runtimeDir, { recursive: true })
    mkdirSync(join(runtimeDir, 'state'), { recursive: true })
    writeFileSync(join(runtimeDir, 'state', `apply-pathspec-${change}.txt`), 'src/from-pathspec.js\n')

    const r = reconcileTargetFiles({ cwd: dir, changeName: change })
    assert(r.status === 'ok' && JSON.stringify(r.matched) === JSON.stringify(['src/from-pathspec.js']),
      `B3 pathspec 文件路径进交集（实际: ${r.status}, ${JSON.stringify(r.matched)}）`)
    assert(r.sources.includes('apply-pathspec'), `B3 源在列（实际: ${JSON.stringify(r.sources)}）`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// ── C6. 存量无声明 → skipped 不产差集（零红门禁）──
{
  const dir = mkRepo('tf-rec-6-')
  try {
    const change = 'tf-rec-6'
    writeCard(dir, change, 'task-01.md', fm('id: task-01\ngoal: x')) // 存量卡：无 target_files
    writeFileSync(join(dir, 'wip.txt'), 'x')

    const r = reconcileTargetFiles({ cwd: dir, changeName: change })
    assert(r.status === 'skipped', `全无声明 → skipped（实际: ${r.status}）`)
    assert(r.skipReason && r.skipReason.includes('未声明 target_files'), `skipReason 说明原因（实际: ${r.skipReason}）`)
    assert(r.missing.length === 0 && r.undeclared.length === 0, 'skipped 不产差集')
    assert(r.form === null, 'skipped 无 actual 形态')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// ── C6b. 无 changeName（quick 等场景）→ skipped ──
{
  const dir = mkRepo('tf-rec-6b-')
  try {
    const r = reconcileTargetFiles({ cwd: dir })
    assert(r.status === 'skipped' && r.missing.length === 0 && r.undeclared.length === 0,
      `无 changeName → skipped（实际: ${r.status}）`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// ── C7. 非 git 目录 → degraded（fail-soft 不误红）──
{
  const dir = mkDir('tf-rec-7-') // 无 git init
  try {
    const change = 'tf-rec-7'
    writeCard(dir, change, 'task-01.md', fm('id: task-01\ntarget_files:\n- src/a.js'))
    const r = reconcileTargetFiles({ cwd: dir, changeName: change })
    assert(r.status === 'degraded', `git 全不可用 → degraded（实际: ${r.status}）`)
    assert(r.skipReason && r.skipReason.includes('降级'), `skipReason 带降级原因（实际: ${r.skipReason}）`)
    assert(r.missing.length === 0 && r.undeclared.length === 0, 'degraded 不产差集（宁跳过不假红）')
    assert(r.form === 'post-apply', '形态判定仍产出（诊断可见性）')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

console.log('\n==================================================')
console.log(`✅ 通过: ${total - failed}  ❌ 失败: ${failed}`)
console.log('==================================================')
if (failed > 0) process.exit(1)

// ── C-P1 回归（2026-09-07 审查修复）：./ 前缀 / docs 交付物 / 平台 specBase 三假红场景 ──
console.log('\n=== C-P1. 声明 ./ 前缀 + 形态 A docs 交付物 + 平台 specBase ===\n')

// P1-1：声明 ./src/a.js（良性书写偏差）vs actual src/a.js → 归一后进交集，不再落②类假红
{
  const dir = mkRepo('tf-p11-')
  try {
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'src', 'a.js'), 'base')
    commitAll(dir, 'base')
    const baseHash = git(dir, 'rev-parse HEAD').trim()
    const change = 'tf-p11'
    writeCard(dir, change, 'task-01.md', fm('id: task-01\ntarget_files:\n- ./src/a.js'))
    writeMeta(dir, change, { baseHash, worktreePath: dir, mode: 'worktree' })
    writeFileSync(join(dir, 'src', 'a.js'), 'changed')
    const r = reconcileTargetFiles({ cwd: dir, changeName: change })
    assert(r.status === 'ok', `./ 前缀声明归一 → ok 不再假红（实际: ${r.status}, missing=${JSON.stringify(r.missing)}）`)
    assert(JSON.stringify(r.matched) === JSON.stringify(['src/a.js']), `交集归一命中（实际: ${JSON.stringify(r.matched)}）`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// P1-2：形态 A 下 .sillyspec/docs/** 是交付物（filterDeliverableFiles 口径）——声明模块文档不再假红；
//        .runtime/ 运行时面仍被滤除（不进③类噪音）
{
  const dir = mkRepo('tf-p12-')
  try {
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'src', 'a.js'), 'base')
    commitAll(dir, 'base')
    const baseHash = git(dir, 'rev-parse HEAD').trim()
    const change = 'tf-p12'
    writeCard(dir, change, 'task-01.md', fm('id: task-01\ntarget_files:\n- NEW:.sillyspec/docs/m/core.md'))
    writeMeta(dir, change, { baseHash, worktreePath: dir, mode: 'worktree' })
    // 实际：新建 docs 交付物（未跟踪）+ 运行时面残留（不应进任何差集）
    mkdirSync(join(dir, '.sillyspec', 'docs', 'm'), { recursive: true })
    writeFileSync(join(dir, '.sillyspec', 'docs', 'm', 'core.md'), 'doc')
    mkdirSync(join(dir, '.sillyspec', '.runtime', 'junk'), { recursive: true })
    writeFileSync(join(dir, '.sillyspec', '.runtime', 'junk', 'x.json'), '{}')
    const r = reconcileTargetFiles({ cwd: dir, changeName: change })
    assert(r.status === 'ok', `docs 交付物进 actual → 声明命中不再假红（实际: ${r.status}, missing=${JSON.stringify(r.missing)}）`)
    assert(JSON.stringify(r.matched) === JSON.stringify(['.sillyspec/docs/m/core.md']), `docs 交集命中（实际: ${JSON.stringify(r.matched)}）`)
    assert(!r.undeclared.some(u => u.path.startsWith('.sillyspec/.runtime/')), `.runtime 运行时面仍被滤除（实际: ${JSON.stringify(r.undeclared)}）`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// P1-3：平台模式（specBase 与 cwd 分离）——meta 在 specBase 下也能读到，形态 A 并入不失效
{
  const dir = mkRepo('tf-p13-')
  try {
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'src', 'a.js'), 'base')
    commitAll(dir, 'base')
    const baseHash = git(dir, 'rev-parse HEAD').trim()
    const specBase = mkDir('tf-p13-spec-') // 独立 specRoot（平台形态：cwd 无 .sillyspec）
    const change = 'tf-p13'
    // 平台 specBase 即 specRoot 本体（非其父目录）——卡片直写 specRoot/changes/，不走 writeCard 的 .sillyspec 前缀拼接
    const tasksDir = join(specBase, 'changes', change, 'tasks')
    mkdirSync(tasksDir, { recursive: true })
    writeFileSync(join(tasksDir, 'task-01.md'), fm('id: task-01\ntarget_files:\n- src/a.js'))
    // meta 写在 specBase 的 .runtime 下（修复前硬编码 join(cwd,'.sillyspec') 读不到 → 形态并入失效假红）
    const metaDir = join(specBase, '.runtime', 'worktrees', change)
    mkdirSync(metaDir, { recursive: true })
    writeFileSync(join(metaDir, 'meta.json'), JSON.stringify({ baseHash, worktreePath: dir, mode: 'worktree' }))
    writeFileSync(join(dir, 'src', 'a.js'), 'changed')
    const r = reconcileTargetFiles({ cwd: dir, changeName: change, specBase })
    assert(r.status === 'ok', `平台 specBase 下形态 A 并入生效 → ok（实际: ${r.status}, missing=${JSON.stringify(r.missing)}）`)
    assert(r.sources.includes('worktree:status-porcelain(uncommitted)'), `并入源在列（实际: ${JSON.stringify(r.sources)}）`)
    rmSync(specBase, { recursive: true, force: true })
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// P1-1 补（对抗复审 Q-1）：././ 双前缀也归一到底层
{
  const dir = mkRepo('tf-p11b-')
  try {
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'src', 'a.js'), 'base')
    commitAll(dir, 'base')
    const baseHash = git(dir, 'rev-parse HEAD').trim()
    const change = 'tf-p11b'
    writeCard(dir, change, 'task-01.md', fm('id: task-01\ntarget_files:\n- ././src/a.js'))
    writeMeta(dir, change, { baseHash, worktreePath: dir, mode: 'worktree' })
    writeFileSync(join(dir, 'src', 'a.js'), 'changed')
    const r = reconcileTargetFiles({ cwd: dir, changeName: change })
    assert(r.status === 'ok' && JSON.stringify(r.matched) === JSON.stringify(['src/a.js']),
      `././ 双前缀归一到底层（实际: ${r.status}, matched=${JSON.stringify(r.matched)}）`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// 尾部守卫：上方 C-P1 追加段在原汇总块之后执行，失败也必须反映到退出码
if (failed > 0) process.exit(1)

// ── D7. declared-rescue：变更分支锚定救赎（2026-09-24 R9/R11 四连拦根治钉）──
{
  // 夹具前提修正（2026-10-04-log-window-arity）：救赎路径只在「B1 merge-base 源缺席」形态下
  // 可达——主干叫 main 时 B1 diff 先命中 declared（rescuedCount=0，note 不发，断言永红：
  // 纯 HEAD 实证稳定失败）。本块用独立 init -b master 造「merge-base main 失败 → B1 跳过 →
  // porcelain 恒空 → 仅 B4 分支窗口可救」的真实前提（与注释声明的 isolated worktree 形态一致）。
  const dir = mkDir('tf-rescue-')
  try {
    git(dir, 'init -q -b master')
    git(dir, 'config user.email t@t.t')
    git(dir, 'config user.name t')
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'src', 'base.js'), 'b')
    commitAll(dir, 'base')
    const change = 'tf-rescue'
    // 变更分支上提交 per-task 文件（模拟 isolated worktree per-task commit 后 apply 到主线）
    execFileSync('git', ['checkout', '-q', '-b', `sillyspec/${change}`], { cwd: dir })
    writeFileSync(join(dir, 'src', 'r.js'), 'r')
    execFileSync('git', ['add', 'src/r.js'], { cwd: dir })
    execFileSync('git', ['commit', '-qm', 'task-01: r'], { cwd: dir })
    writeCard(dir, change, 'task-01.md', fm('id: task-01\ntarget_files:\n- src/r.js'))
    // 工作树干净（porcelain 空）+ 分支在场 → 分支锚定救赎命中
    const r = reconcileTargetFiles({ cwd: dir, changeName: change })
    assert(r.status === 'ok', `分支锚定救赎 → ok（实际: ${r.status}；missing=${JSON.stringify(r.missing)}）`)
    assert((r.notes || []).some(n => String(n).includes('救赎')), '救赎 note 在场')
    // 负例：声明了但分支上没有的文件仍 missing（不 blanket 救）
    writeCard(dir, change, 'task-02.md', fm('id: task-02\ntarget_files:\n- src/never.js'))
    const r2 = reconcileTargetFiles({ cwd: dir, changeName: change })
    assert(r2.status === 'missing_declared' && JSON.stringify(r2.missing).includes('src/never.js'), `未做文件不误救（实际: ${r2.status}）`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
