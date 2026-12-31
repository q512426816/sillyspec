/**
 * worktree-guard.js — Hook 拦截判断逻辑
 *
 * 三重门禁：stageGate × locationGate × fileGate
 * 纯判断模块，不做实际的 hook 注入。
 *
 * thin 放行（2026-11-29-hook-thin-flow-passthrough）：阶段门只认 execute/quick，轻量变更
 * （tier=thin）已批准后在非 execute/quick 分支放行主仓源码写入与 Bash；未批准仍拦但提示
 * 指向 flow approve。判据三条件见 detectThinFlowState。
 *
 * P0 优化：
 * - 阶段检测：直读 sillyspec.db currentStage（task-10 废 gate-status.json 缓存双源）
 * - 拦截提示针对每个阶段给出具体修复建议
 */

import { existsSync, readFileSync, readdirSync } from 'fs'
import path from 'path'
import { createRequire } from 'node:module'
// design 文件变更清单解析（2026-11-30-thin-passthrough-parallel-execute：thin 归属护栏复用
// plan 覆盖对账同一解析口径 parseFileChangeList / pathMatches，不引入第二套解析器）。
import { parseFileChangeList, pathMatches } from '../change-list.js'

// ── 常量 ──

const WORKTREE_STAGES = ['execute'] // 这些阶段必须在 worktree 里

const FILE_WHITELIST_EXTS = ['.md']
// local.yaml/local.yml 不在白名单：同名文件只允许存在于 .sillyspec/ 下（shouldBlockWrite
// 规则 0 拦 .sillyspec/ 之外的写入，2026-08-21 root-local-yaml 治理）
const FILE_WHITELIST_NAMES = ['package.json', 'tsconfig.json']

/** docs/ 树下放行的数据产物扩展名（坑 2026-12-03-brainstorm-hook-blocks-csv-write）：
 * 分析报表类产物不是原型代码，brainstorm 期写 docs/analysis/*.csv 属正常文档工作流；
 * 仅限路径含 docs 目录段——代码树（src/ 等）下同名扩展可能是代码消费的数据/配置，
 * 不进白名单仍走阶段门。 */
const DOCS_DATA_EXTS = ['.csv', '.tsv', '.xlsx', '.json', '.geojson']

/** 只读命令（命令名） */
const READONLY_COMMANDS = new Set([
  'grep', 'rg', 'ag', 'find', 'ls', 'cat', 'head', 'tail', 'wc', 'stat',
  'echo', 'pwd', 'basename', 'dirname', 'realpath',
  'node', 'npm', 'npx', // 只允许 --version 等只读子命令，在 matchReadonlyWhitelist 中处理
])

/** 只读 git 子命令（stash/branch/worktree 不在此列：branch 的 -d/-D/-m/-M 破坏性、worktree
 *  的 remove --force 可删未提交工作区——各自在下方按参数细化放行） */
const READONLY_GIT_SUBS = new Set(['diff', 'status', 'log', 'show'])

/** 危险 git 子命令 */
const DANGER_GIT_SUBS = new Set([
  'add', 'commit', 'push', 'checkout', 'restore', 'reset', 'clean',
  'mv', 'rm',
])

/** thin 已批准时放行的 git 危险子命令（2026-11-29-hook-thin-flow-passthrough）：交付纪律所需的
 *  暂存 / 显式 pathspec 提交 / 重命名 / 删除——task tick 回显与 CLAUDE.md 都要求 agent 在主仓
 *  显式 pathspec 提交，拦它即与协议自相矛盾。push / checkout / restore / reset / clean 仍拦。 */
const THIN_ALLOWED_GIT_SUBS = ['add', 'commit', 'mv', 'rm']

/** git branch 的破坏性 flag（-d/-D 删分支、-m/-M 改名、-f 强建重指；含长形同义）——
 *  删/改分支会让 task review 的 base/head ref 引用悬空（gc 后真丢），2026-09-11 审查 P1 收口 */
const BRANCH_DESTRUCTIVE_RE = /^(?:-[dDmMf]|--delete|--force|--move|--edit-description)(?:=|$)/

function hasDestructiveBranchFlag(parts) {
  return parts.slice(2).some(tok => BRANCH_DESTRUCTIVE_RE.test(tok))
}

/** 危险 git stash 操作 */
const DANGER_STASH_ACTIONS = new Set(['drop', 'clear', 'pop'])

/** 危险命令前缀 */
const DANGER_PREFIXES = ['sudo', 'rm -rf', 'rm -r', 'rmdir']

// ── 阶段 → 拦截提示映射 ──

const STAGE_HINTS = {
  '(none)': [
    '没有检测到活跃的 SillySpec 流程。',
    '你需要先启动一个任务流程才能修改源码（调用对应的 sillyspec skill）：',
    '',
    '  轻量变更/BUG修复（默认快道，skill sillyspec-flow）——--input 引号内换行合法，下例可照抄：',
    '  sillyspec flow start --change <YYYY-MM-DD-名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景',
    '',
    '  成功标准：',
    '  - <可验证标准>"',
    '  逻辑变更(skill sillyspec-brainstorm)：sillyspec run brainstorm → plan → execute → archive（verify 已退役）',
    '  全自动模式(skill sillyspec-auto)：sillyspec run auto "任务描述"',
    '',
    '若在头脑风暴阶段做真原型（变更 key 已出）：sillyspec worktree create <变更名> 进隔离树写原型，',
    '已在 worktree 内则复用当前目录不重复创建；文档照常主树（worktree 内运行 sillyspec 自动锚回主仓根）。',
  ],
  'brainstorm': [
    '当前在 brainstorm（需求分析）阶段：spec 文档写主树；做真原型须先进隔离 worktree——变更 key 已出，运行 sillyspec worktree create <变更名>（已在 worktree 内则复用当前目录，不重复创建），原型代码写 worktree 内。',
    '文档不受影响：worktree 内运行 sillyspec 会自动锚回主仓根，文档照常落主树。',
    '完成 brainstorm 后，流程会自动推进到 plan → execute；execute 会复用已建的 worktree。',
  ],
  'plan': [
    '当前在 plan（计划制定）阶段，这个阶段只写计划文档和任务蓝图，不写代码。',
    '完成 plan 后，运行 sillyspec run execute 进入执行阶段。',
  ],
  'archive': [
    '当前在 archive（归档）阶段，不修改源码。',
    '如需修改，请开启新变更（--input 引号内换行合法，可照抄）：',
    '  sillyspec flow start --change <YYYY-MM-DD-名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景',
    '',
    '  成功标准：',
    '  - <可验证标准>"',
  ],
  'explore': [
    '当前在 explore（探索）阶段，只读不写。',
    '确认方案后使用：sillyspec run brainstorm，或小改动直接走轻量变更 sillyspec flow start',
  ],
  // 2026-11-29-hook-stage-hint-readstage-fix：db 真实存在但此前缺条目的两个取值。
  'scan': [
    '当前在 scan（代码库扫描）阶段，不修改源码。',
    '确认方案后使用：sillyspec run brainstorm，或小改动直接走轻量变更 sillyspec flow start',
  ],
  'thin': [
    '当前有轻量变更，但流程状态文件 flow-state.yaml 缺失或损坏——先查看并恢复：',
    '  sillyspec flow status --change <变更名>',
    '恢复后按提示答 spec 面、flow approve 批准，再在主仓改源码（轻量变更不建 worktree）。',
  ],
}

// ── 辅助函数 ──

function resolveWorktreeDir(cwd) {
  return path.join(cwd, '.sillyspec', '.runtime', 'worktrees')
}

function findProjectRoot(cwd) {
  let dir = path.resolve(cwd || process.cwd())
  while (true) {
    if (
      existsSync(path.join(dir, '.sillyspec', '.runtime', 'sillyspec.db')) ||
      existsSync(path.join(dir, '.sillyspec', 'local.yaml')) ||
      existsSync(path.join(dir, '.sillyspec', 'local.yml')) ||
      existsSync(path.join(dir, '.sillyspec', 'projects'))
    ) {
      return dir
    }
    const parent = path.dirname(dir)
    if (parent === dir) return path.resolve(cwd || process.cwd())
    dir = parent
  }
}

function safeChangeName(changeName) {
  return typeof changeName === 'string'
    && changeName
    && !changeName.includes('..')
    && !changeName.includes('/')
    && !changeName.includes('\\')
}

/**
 * 读变更目录 flow-state.yaml（2026-11-29-hook-thin-flow-passthrough）。
 * 解析器与 CLI 的 readFlowState（src/flow-state.js）同为 js-yaml——单一解析器防双写漂移；
 * js-yaml 走惰性 createRequire，只在「有活跃变更且文件存在」时才加载（无活跃变更的仓零开销；
 * 以本文件位置解析包名，不受 hook cwd 影响）。缺文件/损坏/非对象 → null（fail-closed）。
 */
function readFlowStateForHook(projectRoot, changeName) {
  const file = path.join(projectRoot, '.sillyspec', 'changes', changeName, 'flow-state.yaml')
  if (!existsSync(file)) return null
  try {
    const yaml = createRequire(import.meta.url)('js-yaml')
    const obj = yaml.load(readFileSync(file, 'utf8'))
    return obj && typeof obj === 'object' ? obj : null
  } catch {
    return null
  }
}

/** tier=thin 且可实施：Micro 免规格审批（未升档 mode: micro）或 spec_approved=true 或 autopilot=true。
 *  升档后 mode 被删除且 escalated_from_micro 在场 → 不命中（回到 v3 未批准拦截）。 */
function isThinApprovedState(st) {
  if (!st || st.tier !== 'thin') return false
  if (st.mode === 'micro' && !st.escalated_from_micro) return true
  return st.spec_approved === true || st.autopilot === true
}

/**
 * thin（轻量变更）判定（2026-11-29-hook-thin-flow-passthrough）。
 * 遍历 sillyspec.db 全部 active 变更（last_active 降序），读各自 flow-state.yaml：
 *   approved   = 首个 tier=thin 且已批准的变更名（命中即停，优先于 unapproved）
 *   unapproved = 首个 tier=thin 但未批准的变更名（last_active 最新的那个，用于拦截提示）
 * 三条件缺一不命中：DB status=active + tier=thin + 批准留痕。升厚（tier=thick）与归档
 * （status≠active）自然不命中。任一环节失败（DB 不可读 / 变更名非法 / 文件缺或损坏）
 * 按「无 thin」处理——fail-closed 回原拦截，绝不 fail-open。
 */
function detectThinFlowState(projectRoot) {
  const result = { approved: null, unapproved: null }
  const names = queryDbFirstColumn(projectRoot, "SELECT name FROM changes WHERE status='active' ORDER BY last_active DESC")
  if (!names) return result
  for (const name of names) {
    if (!safeChangeName(name)) continue
    const st = readFlowStateForHook(projectRoot, name)
    if (!st || st.tier !== 'thin') continue
    if (isThinApprovedState(st)) {
      result.approved = name
      break
    }
    if (!result.unapproved) result.unapproved = name
  }
  return result
}

function readWorktreeMeta(cwd, changeName) {
  if (!safeChangeName(changeName)) return null
  const metaPath = path.join(resolveWorktreeDir(cwd), changeName, 'meta.json')
  if (!existsSync(metaPath)) return null
  try {
    return JSON.parse(readFileSync(metaPath, 'utf8'))
  } catch {
    return null
  }
}

function isPathInside(child, parent) {
  if (!child || !parent) return false
  let absChild = path.resolve(child)
  let absParent = path.resolve(parent)
  // Windows 文件系统大小写不敏感：git worktree list / 编辑器给出的路径大小写可能与
  // 注册的 meta.worktreePath 不一致，敏感比较会把 worktree 内合法写入误判为越权（体检 BUG-09）
  if (process.platform === 'win32') {
    absChild = absChild.toLowerCase()
    absParent = absParent.toLowerCase()
  }
  return absChild === absParent || absChild.startsWith(absParent + path.sep)
}

function toPosixPath(filePath) {
  return filePath.replace(/\\/g, '/')
}

function parseFrontmatter(content) {
  if (!content.startsWith('---\n') && !content.startsWith('---\r\n')) return {}
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)
  if (!match) return {}
  const result = {}
  for (const line of match[1].split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!m) continue
    result[m[1]] = m[2].replace(/^['"]|['"]$/g, '').trim()
  }
  return result
}

function parseTimestamp(value) {
  if (!value) return null
  const time = Date.parse(value)
  return Number.isNaN(time) ? null : time
}

function getScanDocInfo(filePath) {
  const normalized = toPosixPath(path.resolve(filePath))
  const match = normalized.match(/^(.*)\/docs\/([^/]+)\/scan\/([^/]+\.md)$/)
  if (!match) return null
  return {
    specRoot: path.resolve(match[1]),
    projectName: match[2],
    docName: match[3],
  }
}

function readScanGuard(scanDocInfo, projectRoot) {
  const candidates = [
    path.join(scanDocInfo.specRoot, '.runtime', 'state', 'scan-guard.json'),
    path.join(projectRoot, '.sillyspec', '.runtime', 'state', 'scan-guard.json'),
  ]
  for (const p of candidates) {
    if (!existsSync(p)) continue
    try {
      return JSON.parse(readFileSync(p, 'utf8'))
    } catch (e) {
      // 半截 JSON（写入窗口读到 truncate 中间态等）不能静默当"无 guard"放行覆盖——
      // stderr 留痕便于诊断；放行语义不变（fail-open 是既定策略，见 DB 路径对照注释）
      console.error(`[sillyspec hook] scan-guard.json 解析失败（${e.message.split('\n')[0]}）：${p}`)
      return null
    }
  }
  return null
}

function shouldBlockScanDocOverwrite(filePath, projectRoot) {
  const scanDocInfo = getScanDocInfo(filePath)
  if (!scanDocInfo || !existsSync(filePath)) return { blocked: false }

  const guard = readScanGuard(scanDocInfo, projectRoot)
  if (!guard || guard.forceRescan) return { blocked: false }

  // 增量刷新会话态前置分支（2026-09-14-scan-incremental-refresh D-007@v1）：refresh ①拍写入
  // mode='scan-refresh' + refreshDocs 白名单——白名单内=本次刷新工单面，agent 手术编辑放行；
  // 白名单外的 scan 文档继续走原保护（非本次刷新面不放松）。存量 guard（无 mode 字段）不受影响。
  if (guard.mode === 'scan-refresh' && Array.isArray(guard.refreshDocs)) {
    const refreshRel = toPosixPath(path.relative(scanDocInfo.specRoot, filePath))
    if (guard.refreshDocs.includes(refreshRel)) return { blocked: false }
  }

  // 增量 scan 会话态分支（2026-11-14-scan-incremental D-006@v1）：scan 启动层探测可行时 guard 写
  // mode='scan-incremental' + incrementalDocs 白名单（=计划 guardDocs：重生成篇章+受影响模块卡+
  // _module-map/_module-map-audit/_facts）——白名单内=本次增量重生成面放行（新增文件无旧哈希=
  // 计划内新建，放行依据是 membership，Review Focus #2）；白名单外照常走原保护（增量模式下
  // 未受影响面的覆盖保护反而更强）。mode='scan-refresh' 分支与存量 guard（无 mode）不受影响。
  if (guard.mode === 'scan-incremental' && Array.isArray(guard.incrementalDocs)) {
    const incrRel = toPosixPath(path.relative(scanDocInfo.specRoot, filePath))
    if (guard.incrementalDocs.includes(incrRel)) return { blocked: false }
  }

  let frontmatter = {}
  try {
    frontmatter = parseFrontmatter(readFileSync(filePath, 'utf8'))
  } catch {
    return { blocked: false }
  }

  const relPath = toPosixPath(path.relative(projectRoot, filePath))
  // 归一化比对（D-007@v1 顺带修复）：guard 写入方用 40 位全哈希（run/stage.js rev-parse HEAD）、
  // frontmatter 盖章用 7 位短哈希（scan-postcheck.js --short）——旧精确比对恒不等，guard 存在
  // 即恒拦。两侧截 7 位后恢复「同基线放行 / 异基线拦截」设计本意。
  if (frontmatter.source_commit && guard.sourceCommit
    && String(frontmatter.source_commit).slice(0, 7) !== String(guard.sourceCommit).slice(0, 7)) {
    return {
      blocked: true,
      reason: [
        `scan 覆盖保护：${relPath} 的 source_commit=${frontmatter.source_commit} 与当前 scan source_commit=${guard.sourceCommit} 不一致。`,
        '如确认要重新生成，请重新运行 scan 并添加 --force-rescan。',
      ].join('\n')
    }
  }

  const existingUpdatedAt = parseTimestamp(frontmatter.updated_at)
  const scanStartedAt = parseTimestamp(guard.startedAt)
  if (existingUpdatedAt && scanStartedAt && existingUpdatedAt > scanStartedAt) {
    return {
      blocked: true,
      reason: [
        `scan 覆盖保护：${relPath} 的 updated_at 晚于本次 scan 开始时间，可能包含手工编辑。`,
        '如确认要覆盖，请重新运行 scan 并添加 --force-rescan。',
      ].join('\n')
    }
  }

  return { blocked: false }
}

function isInsideWorktreeStorage(filePath, cwd) {
  const absPath = path.isAbsolute(filePath) ? filePath : path.resolve(cwd || process.cwd(), filePath)
  return isPathInside(absPath, resolveWorktreeDir(cwd || process.cwd()))
}

/**
 * 打开只读 sillyspec.db 连接执行 fn（queryDbFirstCell / queryDbFirstColumn 共用底座）。
 *
 * 进程内 createRequire 同步加载 node:sqlite 的 DatabaseSync（2026-09-11 审查性能包②：旧实现
 * 每次查询 spawn 一个 node 子进程，Windows 100-300ms/次，hook 每次 Write/Edit/Bash 触发 1-2 次；
 * hook 自身就是同一 node 二进制，子进程无隔离收益只有延迟）：
 * - readOnly 打开只读连接（替代旧方案 readonly/fileMustExist 语义）：绝不写库；WAL 并发读不阻塞主进程写，
 *   且只读连接可看到已 commit 但未 checkpoint 的过渡态（修复旧 WASM 内存库裸读 .db
 *   看不见 WAL 的过渡态可见性窗口）。db 缺失/损坏由 open 异常自然触发 fail-closed（外层 catch）。
 *
 * 环境假设（R-09）：WAL 模式下只读连接仍需在 .runtime/ 目录建/更新 -shm 索引文件，故 .runtime
 * 必须可写（与主进程一致）——"只读"指不改 DB 数据，不等于不对 -shm 加索引。
 *
 * fail-closed：db 文件不存在 / 打开、查询异常 / node:sqlite 不可用——一律 console.warn
 * （含 e.stderr 详情）并返回 null，调用方（readCurrentStage/isNoWorktreeMode/detectThinFlowState）
 * 对 null 走 fail-closed，禁止 fail-open。
 *
 * @returns {any} fn 的返回值；任何异常 → null
 */
function withReadOnlyDb(cwd, fn) {
  const dbPath = path.join(cwd, '.sillyspec', '.runtime', 'sillyspec.db')
  if (!existsSync(dbPath)) {
    // db 文件不存在（findProjectRoot 命中 local.yaml/projects 但无 DB，或 DB 被删）：fail-closed。
    // warn 让异常（如 DB 误删）可见；正常空态在 findProjectRoot 未命中时根本不会进到这里。
    console.warn('⚠️ sillyspec.db 不存在，hook 降级 fail-closed: ' + dbPath)
    return null
  }
  // 进程内同步 require node:sqlite（DatabaseSync 同步 API；2026-09-11 审查性能包②：旧实现每次
  // hook 触发 spawn 一个 node 子进程查库，Windows 100-300ms/次×每 Write/Edit/Bash 1-2 次——
  // hook 自身就是同一 node 二进制，子进程无隔离收益只有延迟）。异常路径与旧子进程版同语义：
  // 捕获后 warn + 返回 null，调用方（readCurrentStage 等）对 null 走 fail-closed。
  try {
    const req = createRequire(import.meta.url)
    const { DatabaseSync } = req('node:sqlite')
    let db
    try {
      db = new DatabaseSync(dbPath, { readOnly: true })
      return fn(db)
    } finally {
      if (db) db.close()
    }
  } catch (e) {
    // DB 查询失败（db 损坏 / readOnly 打开失败 / node:sqlite 不可用）：降级返回 null，调用方
    //（readCurrentStage 等）对 null 走 fail-closed。补 warn 让 doctor/agent 能看到根因。
    const detail = (e && e.message) ? e.message : String(e)
    console.warn('⚠️ sillyspec.db 查询失败，hook 降级 fail-closed: ' + detail)
    return null
  }
}

/** 首行首列（既有语义不变）：无行 → null；空串 → null。 */
function queryDbFirstCell(cwd, sql) {
  return withReadOnlyDb(cwd, (db) => {
    const row = db.prepare(sql).get()
    const v = row === undefined ? undefined : Object.values(row)[0]
    return v === undefined ? null : (String(v ?? '') || null)
  })
}

/**
 * 首列多行（2026-11-29-hook-thin-flow-passthrough：detectThinFlowState 读全部 active 变更名）。
 * 行序 = SQL ORDER BY 的序（不依赖 group_concat 的聚合顺序）；DB 缺失/损坏 → null（fail-closed）。
 */
function queryDbFirstColumn(cwd, sql) {
  return withReadOnlyDb(cwd, (db) => {
    const rows = db.prepare(sql).all()
    if (!Array.isArray(rows)) return null
    return rows.map((r) => Object.values(r)[0]).filter((v) => v !== undefined && v !== null).map(String)
  })
}

export { queryDbFirstCell as _queryDbFirstCellForTest };
export {
  matchReadonlyWhitelist as _matchReadonlyWhitelistForTest,
  matchDangerBlacklist as _matchDangerBlacklistForTest,
  isSingleCommandReadonly as _isSingleCommandReadonlyForTest,
  analyzeCrossRepoCd as _analyzeCrossRepoCdForTest,
  CROSS_REPO_TEST_RE as _CROSS_REPO_TEST_REForTest,
};
/**
 * 从 sillyspec.db 读取 currentStage（直读 DB，task-10 废 gate-status.json 后为唯一来源）
 * @param {string} cwd
 * @returns {string|null} 阶段名，null 表示无法确定
 */
function readCurrentStage(cwd) {
  // 直读 sillyspec.db（node + node:sqlite 只读子进程，不依赖外部 sqlite3 CLI——Windows 默认没有）。
  // 2026-11-29-hook-stage-hint-readstage-fix：此前只认 execute/quick，其余阶段一律 null → stage
  // 落 (none)，STAGE_HINTS 的 brainstorm/plan/archive/explore 条目成死代码、提示永远误导成「没有
  // 检测到活跃流程」。现改成带优先级的单查询：有 execute/quick 活跃变更时优先返回它（与改前逐字
  // 一致，execute 期主仓写仍强制进 worktree、最严格），否则返回 newest active 变更的真实阶段
  // （brainstorm/plan/archive/scan/thin）。无 active 行时 ORDER BY/LIMIT 无行 → null（(none) 不变）。
  const v = queryDbFirstCell(cwd, "SELECT current_stage FROM changes WHERE status='active' ORDER BY CASE WHEN current_stage IN ('execute','quick') THEN 0 ELSE 1 END, last_active DESC LIMIT 1")
  return v || null
}

/**
 * 检查当前变更是否处于 noWorktree 模式（直读 sillyspec.db）
 * @param {string} cwd
 * @returns {boolean}
 */
function isNoWorktreeMode(cwd) {
  // 直读 sillyspec.db（node + node:sqlite，同 readCurrentStage）
  return queryDbFirstCell(cwd, "SELECT no_worktree FROM changes WHERE status='active' AND current_stage IN ('execute','quick') LIMIT 1") === '1'
}

/**
 * 判断路径是否在某已注册 worktree 内
 * @param {string} filePath - 绝对路径
 * @returns {boolean}
 */
function isInsideRegisteredWorktree(filePath, cwd) {
  const absPath = path.isAbsolute(filePath) ? filePath : path.resolve(cwd || process.cwd(), filePath)
  const effectiveCwd = cwd || process.cwd()

  // 已注册 worktree 名单来源：扫描 .runtime/worktrees/ 子目录（task-10 废 gate-status.json 后的权威来源）。
  // queryDbFirstCell 是单行单列，读不了多行 change 名单；目录扫描天然支持多 change 并发，
  // 且 worktree 目录存在性 == 注册态，比 DB changes 表更贴合“已注册 worktree”语义
  // （changes 表可能含 no_worktree 变更，它们没有 worktree 目录）。
  // 跨平台：isPathInside 用 path.sep 判定包含关系，Windows backslash / POSIX slash 均正确。
  const worktreeDir = resolveWorktreeDir(effectiveCwd)
  let changeNames = []
  try {
    const entries = readdirSync(worktreeDir, { withFileTypes: true })
    changeNames = entries.filter(e => e.isDirectory()).map(e => e.name)
  } catch { /* 目录不存在或不可读 → 无注册 worktree */ }

  for (const changeName of changeNames) {
    const meta = readWorktreeMeta(effectiveCwd, changeName)
    if (!meta?.worktreePath || !isPathInside(absPath, meta.worktreePath)) continue
    // 遗留自动降级 meta 不授权（2026-11-23-worktree-fallback-consent / FR-03）：in-place meta 的
    // worktreePath 即主仓根，照旧放行等于把整个主仓当隔离区——execute 期源码写入与 git commit
    // 全放行零拦截（2026-07-15 execute-in-place-windows-pitfalls 事故的放大器）。降级通道已改
    // 显式同意制：新 meta 带 explicit:true 维持授权（wt-commit 等照常）；无标记的历史遗留 meta
    // 一律不授权，回到阶段门禁——排雷存量直至 cleanup 清除。
    if (meta.mode === 'in-place-fallback' && meta.explicit !== true) continue
    return true
  }

  return false
}

/**
 * 文件白名单：文档类/配置类始终放行
 * @param {string} filePath - 绝对路径
 * @returns {boolean}
 */
function matchFileWhitelist(filePath) {
  // 路径以 .sillyspec/ 开头
  const parts = filePath.split(path.sep)
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === '.sillyspec') return true
  }

  // 路径在 .git/ 下
  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i] === '.git') return true
  }

  // 扩展名
  const ext = path.extname(filePath)
  if (FILE_WHITELIST_EXTS.includes(ext)) return true

  // docs/ 树下的数据产物（坑 2026-12-03-brainstorm-hook-blocks-csv-write）：.csv/.xlsx 等
  // 分析报表与 .md 同属文档面，brainstorm 期可写；分隔符双态兼容（绝对路径可能带正斜杠）。
  if (DOCS_DATA_EXTS.includes(ext) && filePath.split(/[\\/]/).includes('docs')) return true

  // 文件名
  const base = path.basename(filePath)
  if (FILE_WHITELIST_NAMES.includes(base)) return true

  return false
}

/**
 * 读取并解析 local.yaml（轻量手写解析，返回顶层对象）。
 * 消费方读嵌套段 worktree-hook.readonlyCommands（见 isSingleCommandReadonly 的 extraReadonlyCommands）。
 * @param {string} cwd
 * @returns {Record<string, any>} 解析后的 local.yaml 顶层对象（文件缺/解析失败 → {}）
 */
function loadLocalConfig(cwd) {
  const candidates = [
    path.join(cwd, '.sillyspec', 'local.yaml'),
    path.join(cwd, '.sillyspec', 'local.yml'),
    path.join(cwd, 'local.yaml'),
    path.join(cwd, 'local.yml'),
  ]
  for (const p of candidates) {
    if (!existsSync(p)) continue
    try {
      const content = readFileSync(p, 'utf8')
      return parseSimpleYaml(content)
    } catch {
      return {}
    }
  }
  return {}
}

function parseSimpleYaml(content) {
  const result = {}
  let topKey = null
  let childKey = null

  function parseValue(value) {
    const trimmed = value.trim()
    if (!trimmed) return ''
    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
      return trimmed.slice(1, -1)
    }
    if (trimmed === 'true') return true
    if (trimmed === 'false') return false
    return trimmed
  }

  // 原型污染防护：local.yaml 是 agent 可写输入。`__proto__:` 顶层标量行赋值被
  // setter 忽略但 topKey 落在 '__proto__'，随后缩进子键行经原型链读到的是
  // Object.prototype（typeof 'object' 跳过重建）直接全局污染——危险键整节拒绝，
  // 既不进结果也不作为子键挂载点。
  const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

  for (const line of content.split('\n')) {
    const noComment = line.replace(/\s+#.*$/, '')
    const trimmed = noComment.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const indent = noComment.length - noComment.trimStart().length

    if (indent === 0) {
      const topLevelMatch = trimmed.match(/^([^:]+):\s*(.*)$/)
      if (!topLevelMatch) continue
      const key = topLevelMatch[1]
      const value = topLevelMatch[2]
      if (UNSAFE_KEYS.has(key.trim())) {
        topKey = null
        childKey = null
        continue
      }
      topKey = key
      childKey = null

      if (value.trim()) {
        result[key] = parseValue(value)
      } else {
        result[key] = {}
      }
      continue
    }

    if (!topKey) continue

    if (indent === 2 && trimmed.startsWith('- ')) {
      if (!Array.isArray(result[topKey])) result[topKey] = []
      result[topKey].push(parseValue(trimmed.slice(2)))
      continue
    }

    if (indent === 2) {
      const childMatch = trimmed.match(/^([^:]+):\s*(.*)$/)
      if (!childMatch) continue
      if (UNSAFE_KEYS.has(childMatch[1].trim())) continue
      childKey = childMatch[1]
      const value = childMatch[2]
      if (typeof result[topKey] !== 'object' || Array.isArray(result[topKey])) result[topKey] = {}
      result[topKey][childKey] = value.trim() ? parseValue(value) : []
      continue
    }

    if (indent >= 4 && childKey && trimmed.startsWith('- ')) {
      if (typeof result[topKey] !== 'object' || Array.isArray(result[topKey])) result[topKey] = {}
      if (!Array.isArray(result[topKey][childKey])) result[topKey][childKey] = []
      result[topKey][childKey].push(parseValue(trimmed.slice(2)))
      continue
    }

    // indent>=4 的 `<子键>: <值>`（三层嵌套标量，坑 repo-inline-worktree-placement：repos 条目
    // 对象形态 `repos: → <key>: → path:/worktree:`）——空数组占位（indent2 无值条目）转对象后
    // 挂键。此前该形态被静默丢弃，analyzeCrossRepoCd 等消费方读不到三层配置。
    if (indent >= 4 && childKey) {
      const subMatch = trimmed.match(/^([^:]+):\s*(.*)$/)
      if (!subMatch) continue
      if (UNSAFE_KEYS.has(subMatch[1].trim())) continue
      if (typeof result[topKey] !== 'object' || Array.isArray(result[topKey])) result[topKey] = {}
      const cur = result[topKey][childKey]
      if (Array.isArray(cur) && cur.length === 0) result[topKey][childKey] = {}
      if (result[topKey][childKey] && typeof result[topKey][childKey] === 'object' && !Array.isArray(result[topKey][childKey])) {
        result[topKey][childKey][subMatch[1].trim()] = parseValue(subMatch[2])
      }
    }
  }

  for (const key of Object.keys(result)) {
    if (result[key] && typeof result[key] === 'object' && !Array.isArray(result[key])) {
      if (Object.keys(result[key]).length === 0) {
        result[key] = {}
      }
    }
  }

  return result
}

/**
 * 提取命令中第一个可执行命令名
 * @param {string} command
 * @returns {string}
 */
function extractCommandName(command) {
  const trimmed = command.trim()
  if (!trimmed) return ''
  return trimmed.split(/\s+/)[0]
}

/**
 * 判断单个命令片段是否匹配只读白名单
 * @param {string} cmd - 单个命令片段（不含管道/链式操作符）
 * @param {string[]} extraReadonlyCommands - local.yaml 扩展的只读命令
 * @returns {boolean}
 */
function isSingleCommandReadonly(cmd, extraReadonlyCommands = []) {
  const trimmed = cmd.trim()
  if (!trimmed) return true // 空片段放行

  const parts = trimmed.split(/\s+/)
  const cmdName = parts[0]

  // 纯命令名匹配
  if (READONLY_COMMANDS.has(cmdName)) {
    // node/npm/npx 需要进一步检查子命令
    if (cmdName === 'node' || cmdName === 'npm' || cmdName === 'npx') {
      const rest = parts.slice(1).join(' ')
      // 仅纯版本查询（`npm --version` / `node -v`，恰好两段）放行。
      // 不能用 rest.includes('--version')：`npx any-pkg --version` 会执行 any-pkg，
      // 旧实现因 && 优先级高于 || 使 --version 分支无长度约束，可绕过只读白名单。
      const isBareVersionQuery = parts.length === 2 && (parts[1] === '--version' || parts[1] === '-v')
      // npm test（含 npm run test / npm test -- 传参）放行；词边界收紧（坑 test-prefix-bypass）：
      // 旧实现 rest.startsWith('test') 使 `npx test-<任意包>`/`node test-<任意脚本>` 绕过白名单
      // 下载执行任意代码。npx/node 只保留纯版本查询。
      if (cmdName === 'npm') {
        return isBareVersionQuery || /^test(\s|$)/.test(rest) || /^run test([:\s]|$)/.test(rest)
      }
      return isBareVersionQuery
    }
    return true
  }

  // local.yaml 扩展：配置面文档化（config-schema），但 local.yaml 本身是 agent 可写路径——
  // 命中扩展而非内置白名单时 stderr 留痕，提醒人工复核该放行来源（防 agent 预写扩权静默生效）
  if (extraReadonlyCommands.includes(cmdName)) {
    console.error(`[sillyspec hook] 放行依据 = local.yaml worktreeHook.readonlyCommands 扩展（${cmdName}），非内置只读白名单`)
    return true
  }

  // git 只读子命令
  if (cmdName === 'git') {
    const sub = parts[1] || ''
    if (READONLY_GIT_SUBS.has(sub)) return true
    // git branch：裸查询/建分支放行；-d/-D/-m/-M/-f（含长形）破坏性不放行（按参数细化，不再整类放行）
    if (sub === 'branch' && !hasDestructiveBranchFlag(parts)) return true
    // git stash list
    if (sub === 'stash' && (parts[2] === 'list' || parts.length === 2)) return true
    // git worktree：仅 list（裸 worktree 同 list）。remove --force 可删含未提交改动的工作区、
    // 且 junction 会穿透删主仓 node_modules——add/remove/prune 一律走 sillyspec worktree 命令（内建护栏）
    if (sub === 'worktree' && (parts.length === 2 || parts[2] === 'list')) return true
    return false
  }

  // sillyspec 命令全部放行（CLI 工具本身安全）
  if (cmdName === 'sillyspec') return true

  return false
}

/**
 * 判断单个命令片段是否匹配危险黑名单
 * @param {string} cmd - 单个命令片段
 * @param {{ gitAllow?: string[] }} [opts] - gitAllow：命中 DANGER_GIT_SUBS 但应豁免的子命令
 *   （thin 已批准路径传 THIN_ALLOWED_GIT_SUBS；缺省/无 opts 行为逐字不变）
 * @returns {boolean}
 */
function isSingleCommandDangerous(cmd, opts = {}) {
  const trimmed = cmd.trim().toLowerCase()

  for (const prefix of DANGER_PREFIXES) {
    if (trimmed.startsWith(prefix)) return true
  }

  const parts = trimmed.split(/\s+/)
  const cmdName = parts[0]

  if (cmdName === 'git') {
    const sub = parts[1] || ''
    if (DANGER_GIT_SUBS.has(sub) && !(Array.isArray(opts.gitAllow) && opts.gitAllow.includes(sub))) return true
    // git branch -d/-D/-m/-M/-f（含长形）：删/改分支让 task review 的 base/head 引用悬空
    if (sub === 'branch' && hasDestructiveBranchFlag(parts)) return true
    // git worktree remove/prune：删工作区（可能含未提交改动）——清理走 sillyspec worktree cleanup
    if (sub === 'worktree' && ['remove', 'prune'].includes(parts[2] || '')) return true
    // git stash drop/clear/pop
    if (sub === 'stash' && DANGER_STASH_ACTIONS.has(parts[2] || '')) return true
  }

  // rm（不限于 -rf）
  if (cmdName === 'rm') return true

  return false
}

/**
 * 将命令按管道/链式操作符拆分为多个片段
 * @param {string} command
 * @returns {string[]}
 */
function splitCommandParts(command) {
  // 按管道、链式操作符、语句分隔、重定向拆分。
  // 必须覆盖 `||`/`&&`/`;`/`&`/`|`/`>`/`<`：否则 `echo foo; rm -rf x`、
  // `cat f > /etc/passwd` 会被当成单一片段，首命令命中只读白名单 → 整条放行，
  // 后半段的危险/写入操作绕过只读白名单与危险黑名单两道门。
  // （`$(...)`/反引号命令替换需 shell-token 化，与零依赖风格冲突，暂不覆盖。）
  return command.split(/\|\||&&|;|&|\||>|</g).map(s => s.trim()).filter(Boolean)
}

/**
 * 判断命令是否匹配只读白名单（含管道/链式检查）
 * @param {string} command
 * @param {string[]} extraReadonlyCommands
 * @returns {boolean}
 */
function matchReadonlyWhitelist(command, extraReadonlyCommands = []) {
  const parts = splitCommandParts(command)
  return parts.every(p => isSingleCommandReadonly(p, extraReadonlyCommands))
}

/**
 * 判断命令是否匹配危险黑名单（含管道/链式检查）
 * @param {string} command
 * @returns {boolean}
 */
/**
 * 危险拦截原因的定向指引（branch/worktree 的破坏形态有官方替代路径，提示同步到拦截消息）
 */
function dangerBlockHint(command) {
  const parts = String(command).trim().toLowerCase().split(/\s+/)
  if (parts[0] === 'git' && parts[1] === 'branch') {
    return '——分支删除/改名/强建会让 task review 的 base/head 引用悬空；分支管理走 sillyspec worktree 流程'
  }
  if (parts[0] === 'git' && parts[1] === 'worktree') {
    return '——worktree 清理走 sillyspec worktree cleanup（内建未落仓护栏），勿裸删工作区'
  }
  return ''
}

function matchDangerBlacklist(command, opts = {}) {
  const parts = splitCommandParts(command)
  return parts.some(p => isSingleCommandDangerous(p, opts))
}

/**
 * 构建阶段拦截提示
 * @param {string} stage
 * @returns {string}
 */
function buildStageHint(stage) {
  const hint = STAGE_HINTS[stage] || STAGE_HINTS['(none)']
  return hint.join('\n')
}

/**
 * thin 变更已立项未批准的拦截提示（2026-11-29-hook-thin-flow-passthrough）。
 * 此前该情形落到 STAGE_HINTS['(none)']——「没有检测到活跃的 SillySpec 流程」并叫人走 flow，
 * 而用户恰恰已经走了 flow：提示与事实矛盾，agent 被误导去 worktree create 绕行。
 * 只在「存在 tier=thin 变更且无任一已批准」时使用；其余情形仍走 buildStageHint。
 */
function buildThinUnapprovedHint(changeName) {
  return [
    `轻量变更 ${changeName} 已立项但 spec 面尚未批准，批准前不允许源码写入。`,
    '先答 spec 面（requirements FR 行为句 + 测试绑定行、design.md 四节作答），',
    '再用 AskUserQuestion 向用户呈请批准，用户确认后运行：',
    `  sillyspec flow approve --change ${changeName}`,
    '批准后即可在主仓直接改源码——轻量变更不建 worktree，无需 worktree create。',
  ].join('\n')
}

/**
 * 目标文件是否归属某活跃 execute/quick 变更的 design 交付清单（2026-11-30-thin-passthrough-parallel-execute）。
 * thin 放行前置到全局 stage 判定之前后，可能出现「并行 execute 变更 + 已批准 thin」窗口——若不放行
 * 就复现旧 bug（thin 被遮蔽），若无条件放行则可能让 thin 顺带改写 execute 变更的源码。归属护栏即此
 * 权衡：目标文件命中某 execute/quick 变更 design「文件变更清单」→ 不放行（返回归属变更名）；否则
 * 放行（返回 null）。解析复用 parseFileChangeList + pathMatches（plan 覆盖对账同一口径）。
 * fail-open：design 缺失/解析异常视为不拥有——execute 变更本应在其 worktree 内工作，本护栏是
 * defense-in-depth 而非唯一防线（见 design 风险节）。
 * @param {string} absPath - 目标文件绝对路径
 * @param {string} projectRoot
 * @returns {string|null} 归属的活跃 execute/quick 变更名，无归属返回 null
 */
function findOwningExecuteChange(absPath, projectRoot) {
  const names = queryDbFirstColumn(projectRoot, "SELECT name FROM changes WHERE status='active' AND current_stage IN ('execute','quick') ORDER BY last_active DESC")
  if (!names || names.length === 0) return null
  const rel = path.relative(projectRoot, absPath).split(path.sep).join('/')
  if (!rel || rel === '..' || rel.startsWith('../')) return null
  for (const name of names) {
    if (!safeChangeName(name)) continue
    const designPath = path.join(projectRoot, '.sillyspec', 'changes', name, 'design.md')
    if (!existsSync(designPath)) continue
    let declared
    try { declared = parseFileChangeList(designPath) } catch { continue }
    for (const p of declared) {
      if (pathMatches(rel, p)) return name
    }
  }
  return null
}

/** thin 已批准但目标文件归属某 execute/quick 变更交付清单的拦截提示（2026-11-30-thin-passthrough-parallel-execute）。 */
function buildThinOwnedBlockHint(thinChange, ownerChange) {
  return [
    `目标文件属于活跃 execute 变更「${ownerChange}」的 design 文件变更清单——已批准的轻量变更「${thinChange}」不放行，以防 thin 顺带改写 execute 变更的源码（并行隔离）。`,
    `处置：若该文件应归「${thinChange}」，先从「${ownerChange}」的 design 文件变更清单移除或等其收尾；`,
    `若确属「${ownerChange}」，请在其 worktree 隔离环境内修改（sillyspec worktree create ${ownerChange}）。`,
  ].join('\n')
}

/**
 * 读取并合并所有活跃 quick session 的 guard（D-002@v1）
 *
 * 为什么合并而不是读单个 session：
 * - hook 是独立进程（agent 写文件时触发，非 quick CLI），无法可靠知道当前 agent 属于哪个 quick session。
 * - `current-quick-run-id` 是单文件多会话覆盖，读到的可能是他者 session。
 * - 对策：读所有活跃 quick-sessions 下各 session 的 guard.json，合并 baselineFiles / allowedFiles 并集。
 *   多会话时保护范围过宽（保护所有 session 的 baseline），但不误拦任何 session 的合法写——安全侧倾斜。
 *
 * 兼容：旧版单文件 `.runtime/quick-guard.json`（task-03 前格式，无 session 目录）也并入合并。
 *
 * @param {string} projectRoot
 * @returns {{ baselineFiles: string[], allowedFiles: string[], hasGuard: boolean }}
 *   - baselineFiles/allowedFiles 为所有活跃 session 的并集（去重，保持首次出现顺序）
 *   - hasGuard 表示是否存在任何 guard（用于区分"无 quick 任务"与"有 guard 但列表为空"）
 */
function readAllQuickGuards(projectRoot) {
  const baselineSet = new Set()
  const allowedSet = new Set()
  let hasGuard = false

  const sessionsDir = path.join(projectRoot, '.sillyspec', '.runtime', 'quick-sessions')
  let sessionDirs = []
  try {
    const entries = readdirSync(sessionsDir, { withFileTypes: true })
    sessionDirs = entries.filter(e => e.isDirectory()).map(e => e.name)
  } catch { /* 目录不存在或不可读 → 无活跃 session */ }

  for (const sessionName of sessionDirs) {
    const guardFile = path.join(sessionsDir, sessionName, 'guard.json')
    if (!existsSync(guardFile)) continue
    let guard
    try {
      guard = JSON.parse(readFileSync(guardFile, 'utf8'))
    } catch { continue } // 损坏的 guard.json 跳过（不污染并集）
    hasGuard = true
    for (const f of Array.isArray(guard.baselineFiles) ? guard.baselineFiles : []) {
      if (typeof f === 'string' && f) baselineSet.add(f)
    }
    for (const f of Array.isArray(guard.allowedFiles) ? guard.allowedFiles : []) {
      if (typeof f === 'string' && f) allowedSet.add(f)
    }
  }

  // 兼容：旧版单文件 quick-guard.json（task-03 前格式，迁移期残留）
  const legacyGuardFile = path.join(projectRoot, '.sillyspec', '.runtime', 'quick-guard.json')
  if (existsSync(legacyGuardFile)) {
    try {
      const guard = JSON.parse(readFileSync(legacyGuardFile, 'utf8'))
      hasGuard = true
      for (const f of Array.isArray(guard.baselineFiles) ? guard.baselineFiles : []) {
        if (typeof f === 'string' && f) baselineSet.add(f)
      }
      for (const f of Array.isArray(guard.allowedFiles) ? guard.allowedFiles : []) {
        if (typeof f === 'string' && f) allowedSet.add(f)
      }
    } catch { /* 旧文件损坏，忽略 */ }
  }

  return {
    baselineFiles: [...baselineSet],
    allowedFiles: [...allowedSet],
    hasGuard,
  }
}

// ── 公共接口 ──

/**
 * 判断文件写入是否应被拦截
 *
 * 降级策略（无 worktree = 更严格）:
 * - noWorktree 模式下，execute/quick 阶段不允许源码写入（没有隔离环境）
 * - 除非同时设置 SILLYSPEC_DISABLE_HOOKS=1
 *
 * P0 优化：
 * - 使用 readCurrentStage() 直读 sillyspec.db 获取阶段
 * - 拦截提示按阶段给出具体修复建议
 *
 * @param {string} filePath - 目标文件绝对路径
 * @param {string} cwd - 当前工作目录
 * @returns {{ blocked: boolean, reason?: string }}
 */
export function shouldBlockWrite(filePath, cwd) {
  if (!filePath) return { blocked: true, reason: 'no file path' }

  const callerCwd = cwd || process.cwd()
  const projectRoot = findProjectRoot(callerCwd)
  const absPath = path.isAbsolute(filePath) ? filePath : path.resolve(callerCwd, filePath)

  // 0. local.yaml 位置门禁（2026-08-21 root-local-yaml 治理）：local.yaml 只允许存在于
  //    .sillyspec/ 下。agent 按根目录惯例找/建根级 local.yaml，而 loadLocalConfig 候选链
  //    真会读它 → 根级副本会遮蔽/分裂真实配置。阶段无关——任何阶段写 .sillyspec/ 之外的
  //    同名文件一律拦截并指路（真实读配置走 sillyspec config cat）。
  const yamlBase = path.basename(absPath)
  if ((yamlBase === 'local.yaml' || yamlBase === 'local.yml')
    && !absPath.split(path.sep).includes('.sillyspec')) {
    return {
      blocked: true,
      reason: [
        `local.yaml 只能存在于 .sillyspec/ 目录下（当前目标：${absPath}）。`,
        `真实配置：${path.join(projectRoot, '.sillyspec', 'local.yaml')}（gitignored，勿在别处建副本）。`,
        '读配置：sillyspec config cat（自动定位真实路径，worktree 内也解析到主仓）；键清单：sillyspec config schema。',
      ].join('\n'),
    }
  }

  // 1. 阶段门禁（直读 sillyspec.db）
  const stage = readCurrentStage(projectRoot) || '(none)'

  const scanGuardResult = shouldBlockScanDocOverwrite(absPath, projectRoot)
  if (scanGuardResult.blocked) return scanGuardResult

  // 2. 文件门禁：文档类/配置类始终放行，但 worktree 存储区内的源码必须继续走登记校验。
  if (!isInsideWorktreeStorage(absPath, projectRoot) && matchFileWhitelist(absPath)) return { blocked: false }

  // 2.5 位置豁免（2026-10-21-brainstorm-proto-worktree）：已注册 worktree（meta.json 登记）
  // 是隔离区——路径落在其内即放行，不问阶段，与 Bash 侧 worktree-cwd 全放行对称。
  // 头脑风暴期做真原型的协议出口：变更 key 已出 → sillyspec worktree create → 进树写原型。
  // 未登记的 worktrees 存储区子目录不沾此豁免（下方阶段门照拦）。
  if (isInsideRegisteredWorktree(absPath, projectRoot)) return { blocked: false }

  // thin 放行前置（2026-11-30-thin-passthrough-parallel-execute）：上一版把 thin 判定埋在
  // 「非 execute/quick」分支内，但 readCurrentStage 是项目级单值、execute/quick 优先——任一他变更
  // 处于 execute 即 stage=execute，thin 放行整段被跳过，已批准 thin 主仓写仍被拦、被迫建 worktree。
  // 现把 thin 判定提到 stage 判定之前：命中已批准即按 thin 语义放行；但目标文件命中某活跃
  // execute/quick 变更 design 交付清单时不允许（归属护栏，防 thin 顺带改写 execute 源码）。
  const thin = detectThinFlowState(projectRoot)
  if (thin.approved) {
    const owner = findOwningExecuteChange(absPath, projectRoot)
    if (owner) return { blocked: true, reason: buildThinOwnedBlockHint(thin.approved, owner) }
    // 并行 quick 存在时保留其 baseline 边界保护（不让 thin 绕过 quick 的既有防护，零回归）
    if (stage === 'quick') {
      const { baselineFiles } = readAllQuickGuards(projectRoot)
      const relTarget = path.relative(projectRoot, absPath).split(path.sep).join('/')
      if (baselineFiles.some(f => relTarget === f || relTarget.startsWith(f + '/'))) {
        return {
          blocked: true,
          reason: [
            `⚠️ quick 变更边界保护：${relTarget} 是 baseline 文件，不允许覆盖。`,
            `当前 quick 任务不能修改任务开始前已修改的文件。`,
            `如确需修改，请在 quick 完成后单独处理此文件。`,
          ].join('\n')
        }
      }
    }
    return { blocked: false }
  }

  if (!['execute', 'quick'].includes(stage)) {
    // 无已批准 thin：未批准 → 提示指向 flow approve；否则走真实阶段提示（原行为）。
    return {
      blocked: true,
      reason: thin.unapproved ? buildThinUnapprovedHint(thin.unapproved) : buildStageHint(stage)
    }
  }

  // quick 阶段：检查 baselineFiles（合并所有活跃 session guard 并集，D-002@v1）
  if (stage === 'quick') {
    const { baselineFiles } = readAllQuickGuards(projectRoot)
    // 归一为 forward-slash：baselineFiles 取自 guard.json（经 parsePorcelainPath 已是 /），
    // Windows 下 path.relative 产 backslash 会与 baseline 不匹配，导致实时防护被静默绕过
    const relTarget = path.relative(projectRoot, absPath).split(path.sep).join('/')
    // 如果目标是 baseline protected file，阻止写入（并集 = 保护所有 session 的 baseline）
    if (baselineFiles.some(f => relTarget === f || relTarget.startsWith(f + '/'))) {
      return {
        blocked: true,
        reason: [
          `⚠️ quick 变更边界保护：${relTarget} 是 baseline 文件，不允许覆盖。`,
          `当前 quick 任务不能修改任务开始前已修改的文件。`,
          `如确需修改，请在 quick 完成后单独处理此文件。`,
        ].join('\n')
      }
    }
    return { blocked: false }
  }

  // execute 阶段：位置门禁
  if (isInsideRegisteredWorktree(absPath, projectRoot)) return { blocked: false }

  // noWorktree 模式：无隔离环境，禁止源码写入（降级到更严格）
  if (isNoWorktreeMode(projectRoot)) {
    return {
      blocked: true,
      reason: [
        '当前变更处于无 worktree 隔离模式（changes.no_worktree=1），不允许源码写入。',
        '如需修改源码，请在 worktree 隔离环境中工作。',
        '若误入此模式，检查 sillyspec.db 该变更的 no_worktree 字段；紧急情况可设置 SILLYSPEC_DISABLE_HOOKS=1 绕过限制。',
      ].join('\n')
    }
  }

  return {
    blocked: true,
    reason: [
      '源码修改只能在 worktree 隔离环境中进行。',
      '',
      '你可能需要：',
      '  1. 确认 worktree 已创建并登记：sillyspec worktree list',
      '  2. 如未创建，先创建：sillyspec worktree create <变更名>',
      '  3. 在 worktree 目录中工作（子代理的 cwd 设为 worktree 路径）',
      '',
      '如果你在 execute 阶段，通常会自动创建 worktree。',
      '检查是否跳过了 "创建 worktree" 步骤。',
    ].join('\n')
  }
}

/**
 * 跨仓命令锚点感知（known-issues 2026-09-16 登记「worktree 隔离期跨仓命令锚定错位」兑现）：
 * EHS 三仓形态（主仓 + repos 注册兄弟仓）两处摩擦——①worktree 内 `cd ../<注册仓>` 解析到
 * `.sillyspec/.runtime/worktrees/` 存储目录而非真实兄弟仓（锚点错位，静默跑错地方）；②
 * verify 等非 execute/quick 阶段从主仓跑 `cd ../注册仓 && npx eslint` 属合法只读跨仓操作，
 * 但 cd 不在只读白名单 → 整条进 stage 门禁拦截。
 * 处置：①worktree cwd 本就全放行——不拦，只 stderr 纠偏留痕（真实兄弟仓路径）；②从严放行
 * （cd 目标命中 repos 注册根 + 其余片段全部测试/lint 类 + 危险黑名单不沾），写类/混合维持
 * 原判 fail-closed。
 */
const CROSS_REPO_TEST_RE = /^(?:npm (?:test|run test[\w:.-]*)|npx (?:eslint|tsc|jest|vitest|mocha|stylelint|prettier)(?:\s|$)|node --test)/i

/**
 * 解析复合命令中的 cd 目标并比对 repos 注册仓根。
 * @param {string} command 原始命令
 * @param {string} callerCwd 调用方 cwd（相对 cd 目标的解析基准之一）
 * @param {string} projectRoot 主仓根（worktree 形态下的正确锚点基准）
 * @param {boolean} inWorktree 调用方是否在 worktree 内（决定 ../ 的解析基准）
 * @returns {{hits: Array<{key:string,repoRoot:string,resolved:string,target:string}>, segments: string[]}|null}
 *   无 cd 段 / 无 repos 注册 / 无命中 → null
 */
function analyzeCrossRepoCd(command, callerCwd, projectRoot, inWorktree) {
  const segments = splitCommandParts(command)
  const cdTargets = []
  for (const seg of segments) {
    const m = seg.match(/^cd\s+([^\s&|;]+)/i)
    if (m) cdTargets.push(m[1])
  }
  if (cdTargets.length === 0) return null
  const repos = loadLocalConfig(projectRoot).repos
  if (!repos || typeof repos !== 'object') return null
  const hits = []
  for (const t of cdTargets) {
    // 双基准：shell 实际解析（callerCwd——worktree 内 ../ 即存储目录错位形态）与意图解析
    // （worktree 形态按主仓根、主仓 cwd 即 shell 本身）。注册命中按意图基准；纠偏提示按
    // 「shell 解析落在 worktree 存储目录」判定。
    const shellResolved = path.isAbsolute(t) ? t : path.resolve(callerCwd, t)
    const intended = path.isAbsolute(t) ? t : path.resolve(inWorktree ? projectRoot : callerCwd, t)
    for (const [key, raw] of Object.entries(repos)) {
      // 条目双形态（坑 repo-inline-worktree-placement）：'path' 字符串（parseSimpleYaml 原样）；
      // 块式对象 {path, worktree}（parseSimpleYaml 嵌套）；inline '{path: ..}' 字符串
      // （parseSimpleYaml 不解析 inline flow，原样字符串——手动提取 path 子键）
      let repoPath = null
      if (typeof raw === 'string' && raw) {
        const t = raw.trim()
        if (t.startsWith('{') && t.endsWith('}')) {
          for (const part of t.slice(1, -1).split(',')) {
            const idx = part.indexOf(':')
            if (idx !== -1 && part.slice(0, idx).trim() === 'path') { repoPath = part.slice(idx + 1).trim().replace(/^['"]|['"]$/g, ''); break }
          }
        } else {
          repoPath = raw
        }
      } else if (raw && typeof raw === 'object' && typeof raw.path === 'string' && raw.path) {
        repoPath = raw.path
      }
      if (!repoPath) continue
      const repoRoot = path.isAbsolute(repoPath) ? repoPath : path.resolve(projectRoot, repoPath)
      if (intended === repoRoot || isPathInside(intended, repoRoot)) {
        hits.push({ key, repoRoot, resolved: intended, shellResolved, target: t })
        break
      }
    }
  }
  return hits.length > 0 ? { hits, segments } : null
}

/**
 * 判断 Bash 命令是否应被拦截
 * @param {string} command - Bash 命令字符串
 * @param {string} cwd - 当前工作目录
 * @returns {{ blocked: boolean, reason?: string }}
 */
function shouldBlockBash(command, cwd) {
  if (!command || !command.trim()) return { blocked: false }

  const callerCwd = cwd || process.cwd()
  const projectRoot = findProjectRoot(callerCwd)

  // cwd 在 worktree 内 → 全部放行（跨仓锚点纠偏留痕：../注册仓 在 worktree 内解析到
  // worktrees 存储目录——不拦只纠正，known-issues③）
  if (isInsideRegisteredWorktree(callerCwd, projectRoot)) {
    try {
      const xr = analyzeCrossRepoCd(command, callerCwd, projectRoot, true)
      for (const h of (xr && xr.hits) || []) {
        if (isInsideWorktreeStorage(h.shellResolved, projectRoot)) {
          console.error(`[sillyspec hook] ℹ️ 跨仓锚点纠偏：cd ${h.target} 在 worktree 内实际会解析到 ${h.shellResolved}（worktrees 存储目录，非真实兄弟仓）。注册仓 ${h.key} 的真实路径：${h.repoRoot}——跨仓测试/构建请改用真实路径。`)
        }
      }
    } catch { /* 纠偏 fail-soft：解析异常不影响放行 */ }
    return { blocked: false }
  }

  // 阶段门禁（直读 sillyspec.db）
  const stage = readCurrentStage(projectRoot) || '(none)'

  // thin 放行前置（2026-11-30-thin-passthrough-parallel-execute，与 Write 侧对称）：thin 判定不再
  // 埋在「非 execute/quick」分支内——全局 stage 被并行 execute 遮蔽时，已批准 thin 的 git 交付
  // 命令仍应放行。已批准 → 危险黑名单收窄为破坏性子集（git add/commit/mv/rm 放行）、其余放行；
  // 破坏性 git/文件命令照拦。Bash 无目标文件可解析，不做 design 归属判定（见 design 风险节）。
  const thin = detectThinFlowState(projectRoot)
  if (thin.approved) {
    if (matchDangerBlacklist(command, { gitAllow: THIN_ALLOWED_GIT_SUBS })) {
      return { blocked: true, reason: `dangerous command blocked: ${command.trim()}${dangerBlockHint(command)}` }
    }
    return { blocked: false }
  }

  if (!['execute', 'quick'].includes(stage)) {
    // 非 execute/quick 阶段，只允许只读白名单
    const localConfig = loadLocalConfig(projectRoot)
    const extraReadonly = localConfig.worktreeHook?.readonlyCommands || localConfig['worktree-hook']?.readonlyCommands || []
    if (matchReadonlyWhitelist(command, extraReadonly)) return { blocked: false }
    // 跨仓注册仓测试类放行（known-issues③）：verify 等阶段从主仓跑兄弟仓测试/lint 是合法
    // 只读操作。从严三条件：cd 目标命中 repos 注册根 + 其余片段全部测试/lint 类 + 危险
    // 黑名单不沾——写类/混合命令维持 stage 门禁原判（fail-closed）。
    if (!matchDangerBlacklist(command)) {
      const xr = analyzeCrossRepoCd(command, callerCwd, projectRoot, false)
      if (xr && xr.segments.every(seg => /^cd\s+/i.test(seg) || CROSS_REPO_TEST_RE.test(seg))) {
        console.error(`[sillyspec hook] 放行依据 = 跨仓注册仓（${xr.hits.map(h => h.key).join('、')}）测试/lint 类命令（known-issues③ 锚点感知，其余片段全测试类+黑名单不沾）`)
        return { blocked: false }
      }
    }
    // 无已批准 thin：未批准 → 提示指向 flow approve；否则走真实阶段提示（原行为）。
    return {
      blocked: true,
      reason: thin.unapproved ? buildThinUnapprovedHint(thin.unapproved) : buildStageHint(stage)
    }
  }

  // quick 阶段：检查合并后的 baselineFiles（所有活跃 session guard 并集，D-002@v1）
  if (stage === 'quick') {
    // 危险黑名单仍然拦截
    if (matchDangerBlacklist(command)) {
      return { blocked: true, reason: `dangerous command blocked: ${command.trim()}${dangerBlockHint(command)}` }
    }
    // 检查命令是否会覆盖 baseline files（并集 = 保护所有 session 的 baseline）
    const { baselineFiles } = readAllQuickGuards(projectRoot)
    for (const f of baselineFiles) {
      if (command.includes(f) && (command.includes('> ') || command.includes(' tee ') || command.includes('sed ') || command.includes('mv '))) {
        return { blocked: true, reason: `quick 变更边界保护：命令可能覆盖 baseline 文件 ${f}` }
      }
    }
    return { blocked: false }
  }

  // execute 阶段 + 主工作区
  const localConfig = loadLocalConfig(projectRoot)
  const extraReadonly = localConfig.worktreeHook?.readonlyCommands || localConfig['worktree-hook']?.readonlyCommands || []

  // 危险黑名单
  if (matchDangerBlacklist(command)) {
    return { blocked: true, reason: `dangerous command blocked: ${command.trim()}${dangerBlockHint(command)}` }
  }

  // 只读白名单放行
  if (matchReadonlyWhitelist(command, extraReadonly)) return { blocked: false }

  // 不确定 → 放行
  return { blocked: false }
}

/**
 * 判断工具调用是否应被拦截
 * @param {{
 *   tool: 'Write' | 'Edit' | 'MultiEdit' | 'Bash',
 *   filePath?: string,
 *   filePaths?: string[],
 *   command?: string,
 *   cwd?: string
 * }} opts
 * @param {{ cwd?: string }} ctx
 * @returns {{ blocked: boolean, reason?: string }}
 */
export function shouldBlock(opts, ctx = {}) {
  // 逃生开关
  if (process.env.SILLYSPEC_DISABLE_HOOKS === '1') return { blocked: false }

  const cwd = opts.cwd || ctx.cwd || process.cwd()

  switch (opts.tool) {
    case 'Write':
    case 'Edit': {
      const fp = opts.filePath
      if (!fp) return { blocked: true, reason: 'no file path' }
      const absPath = path.isAbsolute(fp) ? fp : path.resolve(cwd, fp)
      return shouldBlockWrite(absPath, cwd)
    }
    case 'MultiEdit': {
      const filePaths = opts.filePaths
      if (!filePaths || filePaths.length === 0) return { blocked: true, reason: 'no file paths' }
      for (const fp of filePaths) {
        const absPath = path.isAbsolute(fp) ? fp : path.resolve(cwd, fp)
        const result = shouldBlockWrite(absPath, cwd)
        if (result.blocked) return result
      }
      return { blocked: false }
    }
    case 'Bash': {
      return shouldBlockBash(opts.command || '', cwd)
    }
    default:
      return { blocked: false }
  }
}
