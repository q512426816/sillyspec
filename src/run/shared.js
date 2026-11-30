/**
 * run.js 共享纯工具（W6 Step1 从 run.js 抽出）。
 *
 * 安全锚：run.js 始终是 barrel。这些函数搬至此模块后，run.js import 回来；
 * parsePorcelainPath + auditQuickCompletion 被 test 直接 import，run.js 必须 re-export。
 *
 * 路径修正（相对 src/run/）：
 *   - resolvePromptIncludes 的 templates/prompts 在仓库根 → __dirname 上两层
 *   - triggerSync 的动态 import './sync.js' → '../sync.js'（src/sync.js）
 *   - safeGit 已收口到 src/git-helper.js（单一公共 git 调用入口，数组形式不经 shell），
 *     本模块仅 re-export，run/ 层现有调用方路径与行为不变。
 */
import { basename, join, resolve, dirname, sep } from 'node:path'
import { timedAsync } from '../timing.js'
import { runtimeTempPath } from '../runtime-paths.js'
import { writeAtomicSync } from '../fs-atomic.js'
import { existsSync, readdirSync, readFileSync, statSync, mkdirSync, writeFileSync, appendFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import os from 'node:os'

// safeGit 收口至 src/git-helper.js：import 建本地词法绑定（本模块内部 L128/130/431 调用）+
// re-export 供 run/ 层现有调用方继续从 shared.js 引用（pure re-export 不建本地绑定，会致内部 ReferenceError）。
// unquoteGitPath 同理：parsePorcelainPath 内部消费 + re-export。
import { safeGit, unquoteGitPath } from '../git-helper.js'
import { createHash } from 'node:crypto'
// 分级门禁画像信号层（2026-09-14-quick-exit-tiered-gates task-01 / FR-02）：纯函数零 IO，
// 仅依赖 change-risk-profile，无环——auditQuickCompletion 静态 import 安全（task-02 接线）。
import { computeGateProfile, resolveGateThresholds } from '../quick-gate-profile.js'
import { loadSpanRiskPatterns } from '../span-risk-surface.js'
export { safeGit, unquoteGitPath }

const __dirname = dirname(fileURLToPath(import.meta.url))

// ── Wait State Constants ──（W6 Step3 从 run.js 搬入：prompt.js outputStep 与 run.js wait-detection 共用）
// 正则匹配：只识别独立一行的标记，避免误伤文档正文引用
export const WAIT_MARKER_RE = /^\s*\[(WAIT_FOR_USER|NEEDS_CONFIRM|NEEDS_DECISION)\]\s*$/m

// ── did-you-mean（命令级 + flag 级 typo 建议，零依赖）──
// 历史：agent 打错命令名/flag 名只报「未知」+整屏列表，要自己捞正确拼写。
export function levenshtein(a, b) {
  const m = String(a).length, n = String(b).length
  if (!m) return n; if (!n) return m
  let prev = Array.from({ length: n + 1 }, (_, i) => i)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[n]
}
export function didYouMean(input, candidates) {
  if (!input) return null
  let best = null, bestD = Infinity
  for (const c of candidates) {
    const d = levenshtein(String(input).toLowerCase(), String(c).toLowerCase())
    if (d < bestD) { bestD = d; best = c }
  }
  return (best !== null && bestD <= Math.max(1, Math.floor(String(input).length / 2))) ? best : null
}

// ── 变更名路径穿越消毒（F6）──
// change 名会被 join 进 .sillyspec/changes/<name>/ 当目录用。若含 ../ 或路径分隔符，
// 会逃出 changes/ 写到任意位置（如 --change ../../etc/x 把 proposal.md 写到 changes 同级之外）。
// 在 --change 解析边界统一消毒，比在每个 join 点守卫更集中。合法名：字母/数字/._-/CJK，
// 禁分隔符与 ..
// 2026-10-11-sync-conflict-tri-fix FR-03：字符集扩 CJK（一-鿿，与下方 assertDatedChangeName
// slug 同集）——本守卫的本职是路径穿越消毒，ASCII 限制是历史误伤：磁盘既有中文名变更
//（实测 2026-10-10-取消LTC宽表校验规则）被拒致 platform sync/resolve 无法操作。
// 新建变更名仍受 assertDatedChangeName 日期前缀门约束，不因本放宽回归。
export function assertSafeChangeName(name, label = '变更名') {
  if (name == null) return
  const s = String(name)
  // 2026-11-30-cli-rejection-matrix：用法错误统一 exit 2——抛错带 usage 标记，main catch 据此
  // 输出 2（原文案与抛出点不变；命令内显式 try/catch 的站点仍自管退出码）。
  const usageError = (msg) => { const e = new Error(msg); e.usage = true; return e }
  if (s === '') throw usageError(`${label}不能为空`)
  // 含路径分隔符 或 父目录穿越段 → 拒绝（Windows 下 \\ 也算）
  if (/[\\/]/.test(s) || /(^|[/\\])\.\.(?=$|[/\\])/.test(s) || s === '..' || s.includes('..')) {
    throw usageError(`${label}「${s}」含路径分隔符或 ..，禁止路径穿越（变更名只能是 .sillyspec/changes/ 下的一个目录名，不能逃出）`)
  }
  if (!/^[\w.\-一-鿿]+$/.test(s)) {
    throw usageError(`${label}「${s}」含非法字符（仅允许字母、数字、._-、中文）`)
  }
}

// ── 变更名日期前缀门禁（brainstorm step6 规则 CLI 化）──
// 规则出处：stages/brainstorm.js step6「变更名格式 YYYY-MM-DD-<简短描述>」此前只是 prompt 约束，
// agent 自拟/重命名丢日期前缀时 CLI 照单全收静默物化（2026-09-11 实证：friction-signal-hint）。
// 语义：只拦「新建/改名」——调用方须先确认名字未物化（无 DB 行、无 changes/ 目录含归档），
// 历史 DB/目录已存在的旧变更不追诉（归档里 auto-flow-optimization 等 10 个无前缀名照常可读）。
// 豁免：quick-<8hex> 会话 key 与 default 兜底 key 是系统生成名，非 agent 自拟描述名。
// 日期只校验形状（月 01-12 日 01-31），不校验「当天」——跨天续跑/次日重命名不应被拦。
// slug 首字符放宽含 CJK（一-鿿，与 flow 族 validateChangeName 同字符集）：flow start 2026-09-28
// 起复用本校验器，中文名（平台键 2026-09-25-中文名-a1b2c3 形态）是 flow 族既有测试特性；
// 上游 assertSafeChangeName 自 2026-10-11-sync-conflict-tri-fix 起同放行 CJK（此前 ASCII
// 限宽拦中文名，属历史误伤，见该守卫注释）。
const DATED_CHANGE_NAME_RE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])-[a-zA-Z0-9一-鿿][\w.\-一-鿿]*$/
export function assertDatedChangeName(name, label = '变更名') {
  if (name == null) return
  const s = String(name)
  if (s === 'default' || /^quick-[0-9a-f]{8}$/.test(s)) return
  if (DATED_CHANGE_NAME_RE.test(s)) return
  const now = new Date()
  const pad = n => String(n).padStart(2, '0')
  const example = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-<简短描述>`
  throw new Error(
    `${label}「${s}」缺少日期前缀或格式非法——新变更名必须形如 YYYY-MM-DD-<简短描述>（例如 ${example}）。` +
    `此为 brainstorm step6 既定规则，现由 CLI 强制：格式不合规不予执行。已存在的旧名变更不受影响`
  )
}

import { buildExecuteSteps } from '../stages/execute.js'
import { buildPlanSteps } from '../stages/plan.js'
// stageRegistry 不静态引 stages/index.js（2026-10-28-stages-cycle-root-fix）：execute.js 子树
// （knowledge-hits → agent-session-log → run/shared）回边使 index.js 首次求值 stageRegistry
// 时 execute 绑定仍在 TDZ（execute.js:19-21 注释记载的坑形态再犯）——唯一使用点
// getStageSteps 已是 async，点用动态 import 断环（同函数 await import 惰性先例）。
import { parseRepo, parseRepoRegistry } from '../stages/plan-postcheck.js'
import { MultiRepoContext } from './multi-repo-context.js'

/**
 * 解析 prompt 中的 {{include: <name>}} 占位符：读包内 templates/prompts/<name>.md 注入。
 * 把 stage step prompt 里 self-contained 的大块抽到外部模板，CLI 端组装时注入——
 * agent 收到的仍是自包含 prompt 字符串，无需自己 Read。单次替换（不递归）；
 * 模板缺失则保留占位符并 warn，便于发现配置错误。
 */
// 参数化语法扩展（2026-11-22-include-param-primitives，批 3b）：
//   {{include: name}}                      —— 无参写法，向后兼容
//   {{include: name|key=value|key2=value2}} —— 参数化：模板内 {{param:key}} 占位被实参替换
// key 匹配 [\w-]+；value 允许中文/字母/数字/空格/短横线/斜杠（不含 | { }）；无值参数段忽略（fail-soft）。
// 模板缺失：整占位符（含参数段）保留并 warn；带参但模板内 {{param:key}} 无对应实参：占位原样保留并 warn。
const INCLUDE_PARAM_RE = /\{\{include:\s*([\w.-]+)((?:\|[^|{}]*)*)\s*\}\}/g

function parseIncludeArgs(seg) {
  const out = {}
  if (!seg) return out
  for (const part of seg.split('|')) {
    const s = part.trim()
    if (!s) continue
    const eq = s.indexOf('=')
    if (eq <= 0) continue // 无值参数段（裸 key）忽略——fail-soft 不炸
    out[s.slice(0, eq).trim()] = s.slice(eq + 1).trim()
  }
  return out
}

// ── 项目名占位回退（2026-11-30-scan-toolchain-fixes FR-01）────────────────────
// 进度库 project 名为历史占位 "project"（init 时 basename 为空落下的默认值）时，
// 渲染/路径推导须回退 basename(cwd)——否则 scan 的 {DOCS_ROOT} 错渲染 docs/project/。
const PLACEHOLDER_PROJECT_NAMES = new Set(['project'])

/** 项目名是否为占位（空 / 空白 / 占位集合命中） */
export function isPlaceholderProjectName(name) {
  const n = String(name ?? '').trim()
  return n === '' || PLACEHOLDER_PROJECT_NAMES.has(n)
}

/** 解析渲染用项目名：占位回退 basename(cwd)，正常名原样 */
export function resolveProjectName(dbProjectName, cwd) {
  return isPlaceholderProjectName(dbProjectName) ? basename(cwd) : String(dbProjectName).trim()
}

export function resolvePromptIncludes(text) {
  return text.replace(INCLUDE_PARAM_RE, (match, name, argSeg) => {
    // shared.js 在 src/run/，templates/prompts 在仓库根 → 上两层
    const tplPath = join(__dirname, '..', '..', 'templates', 'prompts', `${name}.md`)
    if (!existsSync(tplPath)) {
      console.warn(`⚠️ prompt include 模板缺失: ${name} (期望: ${tplPath})`)
      return match
    }
    let tpl = readFileSync(tplPath, 'utf8')
    const args = parseIncludeArgs(argSeg || '')
    if (Object.keys(args).length > 0) {
      tpl = tpl.replace(/\{\{param:\s*([\w-]+)\s*\}\}/g, (pm, key) => {
        if (key in args) return args[key]
        console.warn(`⚠️ prompt include 参数缺失: ${name} 的 {{param:${key}}} 无实参——占位原样保留`)
        return pm
      })
    }
    return tpl
  })
}

/**
 * 找 .sillyspec 祖先目录：用户指定 specDir 优先，否则从 cwd 向上找。
 * home 拒绝守卫：home 下的 .sillyspec 恒不命中——历史污染源（smoke 测试在 home 下临时目录
 * 跑 CLI，_ensureDB 读路径即建库，~/.sillyspec 长出一整套平行进度库后，任何 home 子目录
 * 跑命令都会向上撞它，污染自我延续）。撞 home 即停，回退 cwd/.sillyspec（子目录自建）。
 * tmpdir 硬边界（坑 temp-root-stray-sillyspec，2026-09-16-friction5-hardening verify 移交项①
 * 实证）：某次 cwd=%TEMP% 直系的调用在 Temp 根遗留游离 .sillyspec 后，所有 temp 夹具的祖先
 * 链都被它劫持（agent-automation-batch4『add frontend 建档』/feedback-batch2 两测试假败的真
 * 根因——specBase 解析到 Temp\.sillyspec，夹具内断言读自身路径 ENOENT）。temp 下合法的
 * .sillyspec 只会在夹具自身内部：起点在 tmpdir 子树内时，tmpdir 层及其上永不检查、走到即停
 * （比 home 守卫更硬：home 是「跳过一层继续走」，tmp 是「整段封顶」——tmpdir 之上无合法项目根）。
 * @param {string} cwd
 * @param {object} [opts]
 * @param {string} [opts.specDir] - 用户指定的 specDir（通过 --spec-dir 或 --spec-root）
 * @returns {string} 规范目录的绝对路径
 */
export function resolveSpecDir(cwd, opts = {}) {
  if (opts.specDir) return resolve(opts.specDir)
  const home = os.homedir()
  const tmp = os.tmpdir()
  const origin = resolve(cwd)
  const originBelowHome = origin.startsWith(home + sep) // 严格子目录，不含 home 自身
  const originInTmp = origin === tmp || origin.startsWith(tmp + sep) // 含 tmpdir 自身
  let dir = origin
  let passedHome = false
  while (true) {
    // tmpdir 硬边界：起点在 tmpdir 子树内时，走到 tmpdir 层即封顶（该层及其上是游离库温床，永不命中）
    if (originInTmp && dir === tmp) break
    // home 拒绝守卫：起点在 home 子树内时，home 层不检查 .sillyspec，
    // 防止 home 子目录遍历经过 home 误命中 ~/.sillyspec；
    // passedHome：经过 home 后不再检查（覆盖遍历到真实 home 的场景）。
    if (!(passedHome || (dir === home && originBelowHome))) {
      // 嵌套回环防护（坑 2026-09-27-spec-sync-413 根因2，2026-08-15 遗留实证）：
      // .sillyspec 的合法布局恒为 <root>/.sillyspec（.runtime 在其内层），<…>/.runtime/
      // .sillyspec 是历史残骸形态（内部常再递归 .runtime/，目录遍历/状态采集进圈即卡死
      // 30s 超时）——该层候选不判命中，继续上溯真根。
      if (basename(dir) !== '.runtime') {
        const candidate = join(dir, '.sillyspec')
        if (existsSync(candidate)) return candidate
      }
    }
    if (dir === home) passedHome = true
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return join(origin, '.sillyspec')
}

/**
 * 枚举 cwd 祖先链（含自身）上所有 .sillyspec 目录的绝对路径，上界 = git root。
 *
 * 返回顺序：从 cwd 最近开始向上到 git root（含两端命中项）。单实例项目任意子目录恒返回 [自身]。
 *
 * 上界 = git root（monorepo 天然边界）。必须有限上界：一路数到文件系统根会撞 home 等
 * 无关祖先的孤立 .sillyspec（home 下任何项目都被误报多实例）。非 git 仓库：不向上数，
 * 只看 cwd 自身（≤1，永不误报）。
 *
 * 被 countAncestorSpecDirs（漂移提醒 warn）与 locateQuickSessionGuard（quick 漂移 fail-fast
 * 守卫，坑 quick-cwd-drift-splits-specdir）共用 —— 单一真相源，避免两处各自重写祖先枚举漂移。
 */
// 祖先链 ceiling（git 主仓根）按 cwd 进程级缓存：每条 stage 命令必经（countAncestorSpecDirs
// 漂移提醒 + quick 漂移守卫两条路径），此前固定 2 次串行 git spawn（Windows 60-200ms）。
// 只缓存"git root 已找到"的结果——非 git 仓库不缓存，防测试流程中途 git init 后读到陈旧 null。
const _ancestorCeilingCache = new Map()

export function resolveAncestorCeiling(resolved) {
  if (_ancestorCeilingCache.has(resolved)) return _ancestorCeilingCache.get(resolved)
  // 一次 spawn 拿两值（rev-parse 按参数序输出，每值一行）
  const out = safeGit(resolved, ['rev-parse', '--show-toplevel', '--git-common-dir']).value
  let ceiling = null
  if (out) {
    const lines = out.split('\n')
    const topLevel = (lines[0] || '').trim()
    if (topLevel) ceiling = resolve(topLevel)
    const commonDir = (lines[1] || '').trim()
    if (commonDir) {
      const absCommonDir = resolve(resolved, commonDir)
      if (existsSync(absCommonDir) && statSync(absCommonDir).isDirectory()) {
        const mainRoot = dirname(absCommonDir)
        // 主仓根是 worktree 根的祖先时取它(更靠上);monorepo/单仓两者相等不替换,行为不变
        if (!ceiling || resolve(ceiling).startsWith(resolve(mainRoot) + sep)) ceiling = mainRoot
      }
    }
  }
  if (ceiling) _ancestorCeilingCache.set(resolved, ceiling)
  return ceiling
}

export function ancestorSpecDirs(cwd) {
  const resolved = resolve(cwd)
  // 上界 = git root。但 linked worktree 内 --show-toplevel 返回 worktree 根(非主仓根),
  // 祖先链到不了主仓 .sillyspec → 漂移提醒/quick 守卫全哑(坑 worktree-execute-spec-drift)。
  // 复刻 worktree.js _resolveMainRepoRoot:--git-common-dir 的 dirname 才是主仓根,取更靠上者作 ceiling。
  // (git 可能返回相对路径,须 resolve(cwd, commonDir) 绝对化,否则相对 process.cwd 误解析。)
  const ceiling = resolveAncestorCeiling(resolved)
  const dirs = []
  let dir = resolved
  while (true) {
    if (existsSync(join(dir, '.sillyspec'))) dirs.push(join(dir, '.sillyspec'))
    if (!ceiling || resolve(dir) === resolve(ceiling)) break
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return dirs
}

/**
 * 统计 cwd 祖先链上有多少个 .sillyspec 目录（= ancestorSpecDirs(cwd).length）。
 *
 * ≥2 个 = monorepo 多实例（子项目独立 .sillyspec + 根 .sillyspec 并存），resolveSpecDir 命中的
 * 「最近」实例未必是用户意图的项目（如 cd 进被独立 scan 的子项目跑测试后忘回根）→ 漂移风险。
 * 单实例项目在任意子目录工作恒返回 1，不误报。
 */
export function countAncestorSpecDirs(cwd) {
  return ancestorSpecDirs(cwd).length
}

/**
 * 在 cwd 祖先链的各 specBase 中查找 quick 会话 guard.json（坑 quick-cwd-drift-splits-specdir）。
 *
 * sessionId（quick-<uuid8>）全局唯一，但 guard.json 按 specBase 分散落盘
 * （<specBase>/.runtime/quick-sessions/<sessionId>/guard.json）。cd 漂移到子项目后，当前 specBase
 * 下读不到本 session 的 guard，但祖先链别处的 specBase（创建 session 的根）仍有它 → 据此定位
 * session 真正归属，供 detectQuickSessionDrift 的 fail-fast 守卫判断。
 *
 * 遍历顺序 = ancestorSpecDirs（cwd 最近 → git root），返回第一个命中。
 *
 * @param {string} cwd
 * @param {string} sessionId - quick-<uuid8>
 * @returns {{ specBase: string, guard: object } | null}
 */
export function locateQuickSessionGuard(cwd, sessionId) {
  if (!sessionId) return null
  for (const specBase of ancestorSpecDirs(cwd)) {
    const guardFile = join(specBase, '.runtime', 'quick-sessions', sessionId, 'guard.json')
    if (existsSync(guardFile)) {
      try {
        const guard = JSON.parse(readFileSync(guardFile, 'utf8'))
        return { specBase, guard }
      } catch {
        // guard.json 损坏：当作不存在，继续找下一个（不阻断主流程）
      }
    }
  }
  return null
}

/**
 * 检测 quick 会话是否跨 specDir 漂移（坑 quick-cwd-drift-splits-specdir）。
 *
 * quick 被 validateChangeExists 的 sessionId 豁免（quick-<8hex> 不在 changes/ 下），故 quick
 * 漂移除 countAncestorSpecDirs 的 warn 外无硬守卫 → 无声分裂（progress/artifact/QUICKLOG 落
 * 子项目、根 session 停滞）。本函数补这个口：
 *   - 当前 specBase 已有本 session guard → null（同一 specDir，无漂移）
 *   - 当前 specBase 没有，但祖先链别处有同 sessionId guard → 判漂移，返回引导信息供调用方 fail-fast
 *   - 别处也没有 → null（真·新会话首次启动，guard 尚未建，放行 —— 不误伤子项目主动启新 quick）
 *
 * 风格仿 validateChangeExists：null = 通过，对象 = 失败（含 message）。
 *
 * @param {string} cwd
 * @param {string} currentSpecBase - 当前命中的 specBase
 * @param {string} sessionId - quick-<uuid8>
 * @returns {{ realSpecBase: string, message: string } | null}
 */
export function detectQuickSessionDrift(cwd, currentSpecBase, sessionId) {
  if (!sessionId || !currentSpecBase) return null
  // 当前 specBase 已有本 session guard → 同一 specDir，无漂移
  const currentGuard = join(currentSpecBase, '.runtime', 'quick-sessions', sessionId, 'guard.json')
  if (existsSync(currentGuard)) return null
  // 当前没有 → 看祖先链别处有没有同 sessionId 的 guard
  const located = locateQuickSessionGuard(cwd, sessionId)
  if (!located) return null // 别处也没有 = 真·新会话首次启动，放行
  return {
    realSpecBase: located.specBase,
    message: `quick 会话 "${sessionId}" 创建于 ${located.specBase}，当前 cwd 解析到 ${currentSpecBase}（跨 specDir 漂移）。` +
      `继续会把 progress/artifact/QUICKLOG 写到错误的 spec，与原会话分裂。` +
      `排查：① cd 回 ${dirname(located.specBase)}（原 spec 所属项目根）再跑；② 或显式 --spec-dir ${located.specBase} 指定原 spec。`,
  }
}

/**
 * 检测 specBase 是否命中 worktree 内 checkout 出来的 .sillyspec 副本（坑 worktree-execute-spec-drift）。
 *
 * worktree 根 = <mainRepo>/.sillyspec/.runtime/worktrees/<changeName>/（worktree.js WORKTREES_REL）。
 * worktree 是主仓完整 checkout,若 .sillyspec/changes/ 被跟踪 → 副本里 change 目录真实存在,
 * validateChangeExists 被骗放行 → 进度/产出写进副本,与主仓 .sillyspec 分裂(副本随工作树清理丢失)。
 *
 * 判据:specBase 路径含 `.sillyspec/.runtime/worktrees/<seg>/.sillyspec`。主仓 specBase=<mainRepo>/.sillyspec
 * 无此段 → null,零误伤。返回 null=通过;对象=漂移(含 mainSpecBase/changeName/message),风格仿
 * validateChangeExists。覆盖 plan/execute/archive(同 Set)——都要求 change 已存在、都会被副本骗过。
 * 平台模式/--spec-dir 已明确指定,由调用方跳过。
 */
export function detectWorktreeSpecDrift(specBase) {
  if (!specBase) return null
  const seg = resolve(specBase).split(sep)
  // specBase 恒以 .sillyspec 结尾(command.js specBase=join(cwd,'.sillyspec'))。worktree 副本形如
  // <mainRepo>/.sillyspec/.runtime/worktrees/<change>/.sillyspec —— 尾段也须是 .sillyspec,
  // 否则 worktree 根目录本身(<.../worktrees/<change>>)会被误判(它不是 spec,不会作 specBase 传入)。
  if (seg[seg.length - 1] !== '.sillyspec') return null
  for (let i = 0; i + 3 < seg.length; i++) {
    if (seg[i] === '.sillyspec' && seg[i + 1] === '.runtime' && seg[i + 2] === 'worktrees') {
      const changeName = seg[i + 3]
      const mainSpec = seg.slice(0, i + 1).join(sep) // <mainRepo>/.sillyspec
      return {
        changeName,
        mainSpecBase: mainSpec,
        message: `当前 spec 命中 worktree 副本(${specBase})——这是 ${changeName} 隔离工作树内 checkout 出来的 .sillyspec,不是主仓 spec。\n` +
          `   在此跑 plan/execute/archive 会把进度与产出写到副本,与主仓 .sillyspec 分裂(副本随工作树清理而丢失)。\n` +
          `   排查:① cd 回 ${dirname(mainSpec)}(主仓根)再跑;② 或 --spec-dir ${mainSpec} 显式指定主仓 spec。`,
      }
    }
  }
  return null
}

/**
 * 判定「目录在 sillyspec 管理的隔离 worktree 内」（坑 worktree-cwd-silent-split，2026-08-29 用户实证：
 * Bash cwd 残留两次误在 worktree 内跑 sillyspec——第一次走 status 类命令完全静默，进度险些写进
 * worktree 副本 .sillyspec 与主仓进度库分裂）。
 *
 * 与 detectWorktreeSpecDrift 的分工：那边判 specBase（恒以 .sillyspec 结尾，runCommand 内自动
 * 锚定用，只覆盖 plan/execute/archive 三 stage）；这边判任意目录（CLI 入口硬拦用，目录
 * 可以是 worktree 根或其任意子目录，无尾段要求）。
 *
 * @param {string} dir 目标目录（通常为 process.cwd() 或 --dir 显式值）
 * @returns {{ changeName: string, mainRepoRoot: string, worktreeRoot: string } | null} null=不在 worktree 内
 */
export function detectCwdInsideWorktree(dir) {
  if (!dir) return null
  const seg = resolve(dir).split(sep)
  for (let i = 0; i + 3 < seg.length; i++) {
    if (seg[i] === '.sillyspec' && seg[i + 1] === '.runtime' && seg[i + 2] === 'worktrees' && seg[i + 3]) {
      return {
        changeName: seg[i + 3],
        mainRepoRoot: seg.slice(0, i).join(sep),
        worktreeRoot: seg.slice(0, i + 4).join(sep),
      }
    }
  }
  return null
}

// ── 未初始化目录硬拦（坑：agent 在未初始化/错误目录跑非 init 命令，fail-soft 散点报错不说
//    正确 cwd，agent 多轮试错）──
// 豁免面 = 按设计可在未初始化目录运行的命令。每项豁免依据（勿凭感觉增删）：
//   init/scan      初始化器与棕地入口，未初始化目录是本职（scan 亦是 monorepo 子项目独立建实例的合法入口）
//   doctor/status/progress/next/workspace 未初始化是它们的设计输出态（run/next.js
//                  '未初始化（无 .sillyspec 产物）'、workspace.js '未初始化（无 .sillyspec）'）
//   setup/config   自带候选链 fail-closed 报错（'请先运行 sillyspec init'）
//   knowledge      知识目录缺失走友好空态（stages/knowledge.js）
//   local          纯 fs 嗅探生成 local.yaml，设计上 init 前可用
//   mcp/dashboard/platform 服务/平台设施，自有路径解析
//   wt-commit      子代理 workdir=worktree 内合法（worktree cwd 硬拦同款豁免）
//   agent-log      --detect 现场探测不落盘，自有解析链
export const UNINIT_CWD_GATE_EXEMPT = new Set([
  'init', 'scan', 'doctor', 'status', 'progress', 'next', 'workspace',
  'setup', 'knowledge', 'local', 'config', 'mcp', 'dashboard', 'platform',
  'wt-commit', 'push', 'agent-log',
])

/**
 * CLI 入口「未初始化目录」判定（与 detectCwdInsideWorktree 分工：那边判「在隔离 worktree
 * 内」，文案更具体故先拦；这边判「任何形式的 spec 都解析不到」——覆盖未初始化目录与非
 * sillspec 项目的误跑两类）。
 *
 * 判定复用 resolveSpecDir 全套守卫（home 拒绝 / tmp 边界 / .runtime 回环防护）——不重写
 * 遍历，否则已修复的坑（2026-09-27-spec-sync-413 .runtime 回环等）会回归。
 *
 * 返回（风格仿 detectCwdInsideWorktree）：
 *   { verdict: 'exempt' }            豁免命令 / 无命令（usage 已早退，保险不拦），不拦不锚
 *   { verdict: 'skip' }              显式意图（--spec-dir、平台 flag、平台 pointer/接管声明在
 *                                    dir）——spec 解析与错误面归命令自身的 fail-closed 文案
 *                                    （PointerUnreachableError 等），本门不重复判、更不能拿
 *                                    「dir 里没有 .sillyspec」误拦平台项目
 *   { verdict: 'pass', anchor }      命中已初始化上下文。anchor=spec 根父目录（供调用方重锚定，
 *                                    修裸 join(dir,'.sillyspec') 调用点如 review status rsSpecBase
 *                                    的子目录漂移）；linked worktree  rescued 场景 anchor=null——
 *                                    主仓 spec 不在 cwd 祖先链上，锚定交命令层自有逻辑
 *                                    （如 endpoints baseline 的主仓锚定），本门不越俎
 *   { verdict: 'block', gitRoot }    全链未命中 → 调用方硬报错 exit 2；gitRoot 供文案指路
 *                                    （未初始化目录无 ground truth，只能给锚点不能断言唯一 cwd）
 *
 * @param {string} command 顶层命令名
 * @param {{ dir?: string, specDir?: string, platformFlags?: unknown, helpRequest?: boolean }} opts
 *   dir=目标目录（cwd 或 --dir）；specDir=显式 --spec-dir；platformFlags=--workspace-id/
 *   --runtime-root/--spec-root 任一显式给出即为真值（平台模式显式意图）；helpRequest=帮助请求
 *   （2026-11-26-flow-help-flag-shortcircuit）——命令层对帮助旗标零副作用短路打印用法，未初始化
 *   目录下同样放行到命令层（帮助零写入，不该被本门拦成「未初始化」报错）；是否为帮助请求由
 *   调用方按命令判定（只有具备该短路的命令族才可声明，其余命令的帮助分支按子命令位判定）
 */
export function resolveUninitCwdGate(command, { dir, specDir, platformFlags, helpRequest = false } = {}) {
  if (!command || UNINIT_CWD_GATE_EXEMPT.has(command)) return { verdict: 'exempt' }
  if (helpRequest || specDir || platformFlags) return { verdict: 'skip' }
  const resolvedDir = resolve(dir || process.cwd())
  if (existsSync(join(resolvedDir, '.sillyspec-platform.json')) || existsSync(join(resolvedDir, PLATFORM_MANAGED_FILENAME))) {
    return { verdict: 'skip' }
  }
  const spec = resolveSpecDir(resolvedDir)
  if (existsSync(spec)) return { verdict: 'pass', anchor: dirname(spec) }
  // linked worktree 兜底（判据同 resolveEffectiveDir P1-1 / worktree.js _resolveMainRepoRoot：
  // --git-dir ≠ --git-common-dir 且非 submodule）：主仓 .sillyspec 不在 cwd 祖先链上（如
  // `git worktree add` 到兄弟路径的副本），resolveSpecDir 必 miss 但项目实为已初始化——
  // 误拦会打断 endpoints baseline 等命令层自有的主仓锚定逻辑。放行不重锚：锚定归命令层。
  const gd = safeGit(resolvedDir, ['rev-parse', '--git-dir'])
  const gcd = safeGit(resolvedDir, ['rev-parse', '--git-common-dir'])
  const superProj = safeGit(resolvedDir, ['rev-parse', '--show-superproject-working-tree'])
  if (gd.value && gcd.value && gd.value !== gcd.value && !superProj.value) {
    // common-dir 可能是相对路径，须相对 resolvedDir 绝对化（与 worktree.js 同坑同解）
    const absCommonDir = resolve(resolvedDir, gcd.value)
    if (existsSync(absCommonDir)) {
      const mainRoot = dirname(absCommonDir)
      if (mainRoot !== resolvedDir && existsSync(join(mainRoot, '.sillyspec'))) {
        return { verdict: 'pass', anchor: null }
      }
    }
  }
  const gitRoot = safeGit(resolvedDir, ['rev-parse', '--show-toplevel']).value || null
  // 跨仓标记指路（2026-10-12-cli-friction-signal）：该仓被 register-repo 登记过（标记在 .git/ 内，
  // registerRepoInLocalYaml 写入）→ block 态附 crossRepo 事实，index.js 门文案据此精确指回工作区
  // （dogfood：agent 在跨仓子仓跑 CLI 三连跑错目录靠人工发现）。标记损坏/缺失按无标记零变化。
  if (gitRoot) {
    try {
      const markerPath = join(gitRoot, '.git', 'sillyspec-crossrepo.json')
      if (existsSync(markerPath)) {
        const m = JSON.parse(readFileSync(markerPath, 'utf8'))
        if (m && typeof m.workspace === 'string' && m.workspace) {
          return { verdict: 'block', gitRoot, crossRepo: { workspace: m.workspace, key: typeof m.key === 'string' ? m.key : null } }
        }
      }
    } catch { /* 标记损坏按无标记 */ }
  }
  return { verdict: 'block', gitRoot }
}

/**
 * 统一解析 .runtime 根目录（坑 execute-runs-isolation）。
 *
 * 优先级：平台模式 runtimeRoot > drift 锚点 specDriftAnchor > 本地 specBase/.runtime。
 * specDriftAnchor 仅在此处消费，不参与平台 sentinel（specRoot||runtimeRoot）判定，
 * 避免误跳 triggerSync（:286）/ checkApproval（:313）/ 平台渲染分支（D-02）。
 *
 * 历史：drift 守卫（command.js）命中时只重写本地 specBase/specRoot/specDir/pm（progress 落主仓），
 * 但漏设 platformOpts 字段——下游 15 处 runtimeRoot 解析从 cwd（仍 worktree）重算 → execute-runs /
 * stage-reviews 落 worktree，被 cleanup 整目录删。本函数 + specDriftAnchor 锚点堵此源头。
 *
 * @param {object} [platformOpts] - { runtimeRoot?, specDriftAnchor?, ... }（可 null/undefined）
 * @param {string} localSpecBase - 本地 specBase（cwd/.sillyspec），兜底落点
 * @returns {string} .runtime 根目录绝对路径
 */
export function resolveRuntimeRoot(platformOpts, localSpecBase) {
  if (platformOpts?.runtimeRoot) return platformOpts.runtimeRoot
  if (platformOpts?.specDriftAnchor) return join(platformOpts.specDriftAnchor, '.runtime')
  return join(localSpecBase, '.runtime')
}

/**
 * quick 会话目录（.runtime/quick-sessions）的单一解析入口（multi-agent-review Q4）。
 *
 * 历史 bug：stage.js 写 guard 用 `specBase/.runtime/quick-sessions/`，收尾 handleQuickStageCompletion
 * 读/清理用 `resolveRuntimeRoot`（runtimeRoot 被设时返回 runtimeRoot）。两者在平台模式（runtimeRoot 与
 * specBase/.runtime 不同）下分裂——guard 写到 specBase/.runtime、收尾从 runtimeRoot 读不到 → guard=null
 * brownfield 分支整体跳过边界审计 + 兜底重分配 qlId + session 目录清错位置。
 *
 * 收敛到此函数后，写/读/清理三处共用同一解析（基于 resolveRuntimeRoot），任何平台/漂移模式都对齐。
 *
 * @param {object} [platformOpts] - { runtimeRoot?, specDriftAnchor?, ... }（可 null/undefined）
 * @param {string} localSpecBase - 本地 specBase（cwd/.sillyspec），兜底落点
 * @returns {string} quick-sessions 目录绝对路径
 */
export function resolveQuickSessionsDir(platformOpts, localSpecBase) {
  return join(resolveRuntimeRoot(platformOpts, localSpecBase), 'quick-sessions')
}

// 他者会话声明豁免的僵尸阈值：超龄会话的声明不再作为豁免依据。与 doctor 幽灵清理
// GHOST_EMPTY_DIR_STALE_MS 同口径（7 天）——正常并发会话间隔在分钟/小时级，7 天未收尾的
// 会话按僵尸处理，防崩溃残留的 guard 永久「认领」文件侵蚀危险门。
const FOREIGN_SESSION_STALE_MS = 7 * 24 * 60 * 60 * 1000
// 空壳会话点名宽限期：零步骤完成但启动未满此时长的不列（进行中会话的正常起步态）
const EMPTY_SHELL_GRACE_MS = 10 * 60 * 1000

/**
 * 枚举其他 active quick 会话的显式文件声明（坑 foreign-session-declared-false-block）。
 *
 * 多 agent 并发时，并行 quick 会话在**本会话启动后**改的文件不在本会话 baseline →
 * auditQuickCompletion 把它算进本会话窗口 → 命中危险清单（src/run/、package.json 等）或
 * .sillyspec/ 判定即 blocked，只能 --force-baseline 无差别逃生。豁免口径 = 他者会话的
 * **显式声明**（guard.allowedFiles，--files 传入）——他者的 baselineFiles 是「启动时已脏」
 * 快照而非所有权声明，不作豁免依据（否则任何预存脏文件都能被洗白）。
 *
 * fail-open：目录不存在/损坏 guard.json/超龄僵尸/任何异常 → 跳过或整体返回 []，
 * 采集失败回到无豁免现状（不放大豁免面）。
 *
 * @param {object} [platformOpts] 平台选项（resolveQuickSessionsDir 同参）
 * @param {string} localSpecBase 本地 specBase（resolveQuickSessionsDir 同参）
 * @param {string} currentSessionId 当前会话 sessionId（quick-<hex8>），枚举时排除
 * @param {number} [nowMs] 当前时间戳（可注入，测试用）
 * @returns {Array<{sessionId: string, files: string[]}>} 其他 active 会话的声明清单
 */
export function collectOtherQuickSessionDeclarations(platformOpts, localSpecBase, currentSessionId, nowMs = Date.now()) {
  const out = []
  try {
    const sessionsDir = resolveQuickSessionsDir(platformOpts, localSpecBase)
    let sessionDirs = []
    try {
      sessionDirs = readdirSync(sessionsDir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name)
    } catch { return out } // 目录不存在/不可读 → 无他者会话
    for (const sessionName of sessionDirs) {
      if (sessionName === currentSessionId) continue
      const guardFile = join(sessionsDir, sessionName, 'guard.json')
      let guard = null
      try { guard = JSON.parse(readFileSync(guardFile, 'utf8')) } catch { continue } // 损坏/缺失跳过
      // 僵尸防御：超龄会话（崩溃残留，--done/--cancel 都不会再走）的声明不再认领文件
      if (guard.startedAt) {
        const startedAtMs = Date.parse(guard.startedAt)
        if (Number.isFinite(startedAtMs) && nowMs - startedAtMs > FOREIGN_SESSION_STALE_MS) continue
      }
      const files = (Array.isArray(guard.allowedFiles) ? guard.allowedFiles : []).filter(f => typeof f === 'string' && f)
      if (files.length === 0) continue
      out.push({ sessionId: guard.sessionId || sessionName, files })
    }
  } catch { /* fail-open：整体异常返回已采集部分 */ }
  return out
}

/**
 * quick 边界 --files 追加并入（stage.js 恢复路径与 --done 收尾共用，坑
 * quick-audit-warning-no-guidance 2026-09-03）：追加不替换、去重保序；同时点录
 * allowedFilesHash 供同文件并发检测（文件不存在跳过——预声明将新建文件与启动时同语义）。
 * 就地修改 guard，返回 added 清单（空数组 = 无新增，调用方免打印免持久化）。
 */
export function mergeQuickBoundaryFiles(guard, quickFiles, cwd) {
  const known = new Set(guard.allowedFiles || [])
  const added = (Array.isArray(quickFiles) ? quickFiles : []).filter((f) => f && !known.has(f))
  if (added.length === 0) return { guard, added: [] }
  guard.allowedFiles = [...(guard.allowedFiles || []), ...added]
  guard.allowedFilesHash = { ...(guard.allowedFilesHash || {}) }
  for (const f of added) {
    try { guard.allowedFilesHash[f] = createHash('sha256').update(readFileSync(join(cwd, f))).digest('hex') }
    catch { /* 预声明将新建的文件，与启动时 allowedFilesHash 同语义：不存在跳过 */ }
  }
  return { guard, added }
}

/**
 * 空壳 quick 会话探测（坑 quick-duplicate-empty-shell，2026-09-03 用户实证：一次输出被吞
 * → agent 误判失败重跑 → 重复空壳会话，此前只能手工 reset + 删骨架）。判定：会话目录
 * guard 存在、7 天内启动（超龄按僵尸跳过，与 collectOtherQuickSessionDeclarations 同口径）、
 * 进度库中该会话有步骤记录但零步骤完成（全 pending——刚起步即中断的形态）。
 * fail-open：进度读不到/无步骤记录的会话不列（宁可漏报不误报，并行真会话不误伤）。
 */
export function detectEmptyShellQuickSessions(platformOpts, localSpecBase, currentSessionId, pm, cwd, nowMs = Date.now()) {
  const out = []
  try {
    const sessionsDir = resolveQuickSessionsDir(platformOpts, localSpecBase)
    let sessionDirs = []
    try {
      sessionDirs = readdirSync(sessionsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
    } catch { return out }
    for (const sessionName of sessionDirs) {
      if (sessionName === currentSessionId) continue
      let guard = null
      try { guard = JSON.parse(readFileSync(join(sessionsDir, sessionName, 'guard.json'), 'utf8')) } catch { continue }
      if (!guard || !guard.startedAt) continue
      const startedAtMs = Date.parse(guard.startedAt)
      if (!Number.isFinite(startedAtMs) || nowMs - startedAtMs > FOREIGN_SESSION_STALE_MS) continue
      // 宽限期（2026-09-09 §7-4，会话实证：2 分钟前刚启动的进行中会话被点名疑似空壳）：
      // 零步骤完成对刚起步的会话是正常态，不满 10 分钟不列（宁可漏报不误报的同款取向）。
      if (nowMs - startedAtMs < EMPTY_SHELL_GRACE_MS) continue
      try {
        const p = pm.read(cwd, sessionName)
        if (!p || !p.stages) continue
        const allSteps = Object.values(p.stages).flatMap((s) => (Array.isArray(s.steps) ? s.steps : []))
        if (allSteps.length === 0) continue // 无步骤记录：无法判定空壳，不列
        if (allSteps.some((s) => s.completedAt)) continue // 有完成步骤 = 真实在用
        out.push({ sessionId: guard.sessionId || sessionName, startedAt: guard.startedAt })
      } catch { continue }
    }
  } catch { /* fail-open：探测失败不打扰 quick 启动 */ }
  return out
}

/**
 * 平台指针三写（单一数据源，runCommand scan 与 cmdInit 平台模式共用）。
 *
 * 写三处：
 *   1. <specRoot>/.runtime/platform-scan.json — 主持久化文件（后续 run/--done 恢复）
 *   2. <cwd>/.sillyspec-platform.json — 轻量恢复指针（供裸调——不带 --spec-root——找回 specDir）
 *   3. <cwd>/.sillyspec-platform-managed — 平台接管声明（无过期，独立于指针生命周期；
 *      指针被 cleanup/STALE 清理后它仍在，resolvePlatformSpecDir/runCommand 恢复链靠它
 *      fail-closed 防静默落本地库。唯一删除路径 = platform disconnect）
 *
 * status 字段语义（POINTER_STATUS）：
 *   - init 落盘时传 status: 'active'（已接入未 scan，24h STALE 清理不作用于它）
 *   - scan 完成时 complete-handlers 升级为 'scan_completed'
 *   - 不传 status 则省略（与 runCommand 历史行为一致）
 *
 * 写失败静默（不阻断主流程），返回 true/false 供调用方决定是否提示。
 *
 * @param {string} cwd - 恢复指针落盘目录（= 调用方命令的 cwd，通常为项目根）
 * @param {object} platformOpts - { specRoot, runtimeRoot?, workspaceId?, scanRunId? }
 * @param {object} [extra] - 追加字段（如 { status: 'active' }，只进指针/主文件不进声明）
 * @returns {boolean} 是否全部写入成功
 */
export const PLATFORM_MANAGED_FILENAME = '.sillyspec-platform-managed'

// ── 自指指针警告降频（2026-09-10 驾驭小结第五批①，「自指平台指针警告频出」）──
// daemon junction 形态下（specRoot 经 junction 指回本地 .sillyspec），每条 CLI 命令的
// 恢复链/写入链都会命中自指检测并 warn——同一事实每进程重复刷屏。跨进程 10min 窗口
// marker（与 sync-noise 的失败噪音闸同款机制）：窗口内静默，窗口外首报完整展示并续窗。
const SELFREF_WARN_WINDOW_MS = 10 * 60 * 1000
const SELFREF_WARN_MARKER = 'selfref-pointer-warn.json'

export function warnSelfRefPointerOnce(cwd, specRoot, message) {
  try {
    const dir = join(cwd, '.sillyspec', '.runtime')
    mkdirSync(dir, { recursive: true })
    const markerPath = runtimeTempPath(dir, SELFREF_WARN_MARKER)
    const now = Date.now()
    try {
      const m = JSON.parse(readFileSync(markerPath, 'utf8'))
      if (m && Number.isFinite(m.at) && now - m.at < SELFREF_WARN_WINDOW_MS) return
    } catch { /* 无 marker / 损坏 → 首报 */ }
    writeFileSync(markerPath, JSON.stringify({ at: now, specRoot: specRoot || null }) + '\n')
  } catch { /* marker 落盘失败 → 照常 warn（降频是优化不是语义） */ }
  console.warn(message)
}

export function writePlatformPointer(cwd, platformOpts, extra = {}) {
  if (!platformOpts || (!platformOpts.specRoot && !platformOpts.runtimeRoot)) return false
  // 自指写入拦截（FR-4，变更 2026-08-23-repo-native-spec-backfill）：specRoot 经 realpath
  // 解析回本地 .sillyspec（repo-native junction 回环）时拒绝三写（主文件/指针/声明全不落盘）。
  // 单点收口同时覆盖 runCommand 与 cmdInit(writeInitPlatformPointer) 两调用方——旧模板
  // scan flag / init 平台模式显式传自指 specRoot 也不再重新投毒。runtimeRoot-only 组合
  // 无 specRoot 可判（isSelfReferentialSpecRoot 对 null 恒 false），原语义不变。
  // 警告经 warnSelfRefPointerOnce 跨进程窗口降频（junction 形态下每命令命中的重复噪音）。
  if (isSelfReferentialSpecRoot(cwd, platformOpts.specRoot)) {
    warnSelfRefPointerOnce(cwd, platformOpts.specRoot,
      `⚠️ 检测到自指平台指针（repo-native junction 回环，specRoot 指回本地 .sillyspec），已跳过指针写入并按本地模式运行: ${platformOpts.specRoot}（10 分钟内不重复提示）`)
    return false
  }
  // temp 残留写侧守卫（2026-09-08 temp 投毒治理，防患于未然）：specRoot 在系统 temp 且
  // 项目 cwd 不在 temp → 拒绝三写。真实平台 spec 根永不在 temp；此类组合只可能来自
  // 测试/联调以临时 specRoot 在真实项目根跑平台模式命令——指针/声明一旦落盘，指针被
  // 清理后残留声明会让全命令 fail-closed（读侧 isTempResidueSpecRoot 降级兜底已存在
  // 的污染，此处从源头断新增）。cwd 同在 temp（套件隔离正常形态）不拦，平台模式
  // 测试不受影响。
  if (isTempResidueSpecRoot(cwd, platformOpts.specRoot)) {
    console.warn(`⚠️ 拒绝写入平台指针：specRoot 指向系统 temp 目录（${platformOpts.specRoot}）而项目不在 temp 下——测试/联调残留特征，已跳过三写并按本地模式运行`)
    return false
  }
  // HUB-05：合并保留既有生命周期字段。scan 完成时指针被写入 status/completedAt/scanStatus
  //（complete-handlers），但下一次任何平台模式 run（含只读 --status）都会重写指针——
  // 恢复链只回填 specRoot 等四字段，不保留 status → 指针永远回 active、isPointerStale
  // 恒 false、`platform pointer --cleanup` 的 STALE 分支不可达。extra 显式传值仍可覆盖。
  let preserved = {}
  try {
    const existing = JSON.parse(readFileSync(join(cwd, '.sillyspec-platform.json'), 'utf8'))
    if (existing && typeof existing === 'object') {
      for (const k of ['status', 'completedAt', 'scanStatus']) {
        if (existing[k] !== undefined && extra[k] === undefined) preserved[k] = existing[k]
      }
    }
  } catch { /* 无既有指针/损坏 → 全新写入 */ }
  const payload = {
    specRoot: platformOpts.specRoot || null,
    runtimeRoot: platformOpts.runtimeRoot || null,
    workspaceId: platformOpts.workspaceId || null,
    scanRunId: platformOpts.scanRunId || null,
    savedAt: new Date().toISOString(),
    ...preserved,
    ...extra,
  }
  // 声明文件字段集独立于指针 payload（D-E@v2 四字段：无 status/savedAt/scanRunId——
  // 声明语义是"项目归平台管"这一持久事实，非 scan 会话状态）
  const declaration = {
    managed: true,
    specRoot: platformOpts.specRoot || null,
    workspaceId: platformOpts.workspaceId || null,
    declaredAt: new Date().toISOString(),
  }
  try {
    // platform-scan.json 只在 specRoot 存在时可写（坑 pointer-runtime-root-only-null-join）：
    // runtimeRoot-only 平台组合（command.js 明确允许）下 specRoot 为 null，此前 join(null,…)
    // 抛 ERR_INVALID_ARG_TYPE 落入总 catch → 指针与接管声明也一并静默未写，双入口 fail-closed
    // 对该组合整体失效。分步写：specRoot 缺失只跳过 platform-scan.json，指针/声明照写。
    if (platformOpts.specRoot) {
      mkdirSync(join(platformOpts.specRoot, '.runtime'), { recursive: true })
      writeAtomicSync(join(platformOpts.specRoot, '.runtime', 'platform-scan.json'), JSON.stringify(payload, null, 2) + '\n')
    }
    // 2026-11-30-platform-pointer-atomic-write：三写原子（tmp+rename）——裸 writeFileSync 分次写
    // 时进程被杀/并发读者会读到半截 JSON，所有平台命令硬失败需人工重扫。
    writeAtomicSync(join(cwd, '.sillyspec-platform.json'), JSON.stringify(payload, null, 2) + '\n')
    writeAtomicSync(join(cwd, PLATFORM_MANAGED_FILENAME), JSON.stringify(declaration, null, 2) + '\n')
    return true
  } catch {
    return false
  }
}

/**
 * 读平台接管声明（读侧宽容：任何异常情况返回 null = 视同无声明，不抛错）。
 * 供 resolvePlatformSpecDir / runCommand 恢复链 / doctor 诊断三处消费。
 *
 * @param {string} cwd - 项目根（声明查找目录）
 * @returns {{managed:true, specRoot, workspaceId, declaredAt}|null}
 *   文件不存在 / JSON 损坏 / managed 非 true → null
 */
export function checkPlatformManaged(cwd) {
  const p = join(resolve(cwd), PLATFORM_MANAGED_FILENAME)
  if (!existsSync(p)) return null
  try {
    const decl = JSON.parse(readFileSync(p, 'utf8'))
    if (!decl || decl.managed !== true) return null
    return {
      managed: true,
      specRoot: decl.specRoot || null,
      workspaceId: decl.workspaceId || null,
      declaredAt: decl.declaredAt || null,
    }
  } catch {
    return null
  }
}

/**
 * 平台模式产物落点指针（坑 platform-docs-dual-location，2026-09-15 EHS 生产实证：
 * 变更 9 文档落 daemon specs 目录，工作树 .sillyspec/ 只剩旧变更残留、worktree 无
 * .sillyspec——人类在工作树里找变更文档扑空，只有平台 changes files API 能读，双位置
 * 造成「文件去哪了」困惑）。阶段 --done 完成时在工作树 .sillyspec/ 落一份人类可读指针
 * PLATFORM-DOCS-POINTER.md：specRoot/runtimeRoot 物理路径 + workspaceId + 本变更文档
 * 清单（.md 文件名+mtime + tasks/ 计数）+ 获取方式提示。
 *
 * 口径与 writePlatformPointer 三写同款豁免：本地模式（无 specRoot/runtimeRoot）零行为；
 * 自指回环（repo-native junction 指回 cwd/.sillyspec）不写；temp 残留形态（specRoot 在
 * 系统 temp 而项目不在）不写。fail-soft：任何写失败只 warn 不抛（对齐 user-inputs.md
 * 追加先例）——指针是便利件，绝不阻断阶段完成。
 *
 * @param {string} cwd 项目根（指针落 cwd/.sillyspec/）
 * @param {string|null} changeName 变更名（可空——无变更上下文时只写根路径头部）
 * @param {{specRoot?: string|null, runtimeRoot?: string|null, workspaceId?: string|null}} [platformOpts]
 * @param {string|null} [stageName] 触发阶段（展示用）
 * @returns {{written: boolean, reason?: string, path?: string, error?: string}}
 */
export function writePlatformDocsPointer(cwd, changeName, platformOpts = {}, stageName = null) {
  try {
    const specRoot = platformOpts?.specRoot || null
    const runtimeRoot = platformOpts?.runtimeRoot || null
    if (!specRoot && !runtimeRoot) return { written: false, reason: 'local-mode' }
    if (specRoot && isSelfReferentialSpecRoot(cwd, specRoot)) return { written: false, reason: 'self-referential' }
    if (isTempResidueSpecRoot(cwd, specRoot)) return { written: false, reason: 'temp-residue' }
    const localSpecDir = join(cwd, '.sillyspec')
    mkdirSync(localSpecDir, { recursive: true })
    const ts = new Date().toLocaleString('zh-CN', { hour12: false })
    const lines = [
      '<!-- sillyspec 平台模式产物落点指针（CLI 在阶段 --done 完成时自动维护；本地模式不生成本文件） -->',
      '# 变更文档实际落点（工作树 .sillyspec/ 不是本仓权威数据面）',
      '',
      `- 平台 spec 根（proposal/design/verify-result 等变更文档）: ${specRoot || '（未指定）'}`,
      `- 运行时根（worktrees/contract-artifacts/verify-logs）: ${runtimeRoot || '（未指定）'}`,
      platformOpts?.workspaceId ? `- 工作区 ID: ${platformOpts.workspaceId}` : null,
      `- 最近更新: ${stageName || '?'} 阶段完成 @ ${ts}${changeName ? `（change: ${changeName}）` : ''}`,
    ].filter(Boolean)
    const changeDir = (specRoot && changeName) ? join(specRoot, 'changes', changeName) : null
    if (changeDir && existsSync(changeDir)) {
      const docs = []
      for (const f of readdirSync(changeDir)) {
        if (!f.endsWith('.md')) continue
        try {
          const mtime = statSync(join(changeDir, f)).mtime.toLocaleString('zh-CN', { hour12: false })
          docs.push(`- ${f}（mtime ${mtime}）`)
        } catch { docs.push(`- ${f}`) }
      }
      const tasksDir = join(changeDir, 'tasks')
      if (existsSync(tasksDir)) {
        const cards = readdirSync(tasksDir).filter(f => f.endsWith('.md'))
        if (cards.length > 0) docs.push(`- tasks/（${cards.length} 张任务卡）`)
      }
      if (docs.length > 0) lines.push('', `## 本变更文档（${changeName}）`, ...docs)
    }
    lines.push('', '获取方式：直接读上行物理路径，或经平台 changes files API（/changes/{id}/files/raw?path=...）逐文件下载。')
    const pointerPath = join(localSpecDir, 'PLATFORM-DOCS-POINTER.md')
    writeFileSync(pointerPath, lines.join('\n') + '\n')
    return { written: true, path: pointerPath }
  } catch (e) {
    console.warn('⚠️ 平台产物落点指针写入失败（不阻断）:', e && e.message ? e.message : e)
    return { written: false, reason: 'error', error: e && e.message }
  }
}

/**
 * 自指 specRoot 判定（repo-native junction 回环检测，变更 2026-08-23-repo-native-spec-backfill）。
 *
 * daemon repo-native 工作区把缓存目录（--spec-root 入参，~/.sillyhub/daemon/specs/{ws}）以
 * junction/symlink 指回源项目 <cwd>/.sillyspec——该 specRoot 经 realpath 解析后与本地
 * .sillyspec 同物理目录，属"自指回环"：不应让 CLI 进入平台模式（内置 sync / auto-pull
 * 按本地模式语义运行，断链修复见 design.md Phase 2）。
 *
 * 双方 fs.realpathSync（native，junction/symlink 跨平台穿透）后严格相等 → true；
 * specRoot 空 / 任一路径不存在 / realpath 抛错 → false（按外部目录处理，保守不干预）。
 * 约束：cwd 必须为项目根（与指针查找 join(cwd,'.sillyspec-platform.json') 同基准）。
 *
 * @param {string} cwd - 项目根
 * @param {string|null} [specRoot] - 平台 specRoot（可 null/undefined/空串）
 * @returns {boolean} 是否自指回环
 */
export function isSelfReferentialSpecRoot(cwd, specRoot) {
  if (!specRoot || typeof specRoot !== 'string') return false
  try {
    return realpathSync(specRoot) === realpathSync(join(cwd, '.sillyspec'))
  } catch {
    return false
  }
}

/**
 * temp 残留 specRoot 判定（temp 投毒治理，2026-09-08：multi-agent-platform 工作台
 * 「总览不可用」排障实证——Git Bash mktemp 临时 specRoot 的平台模式命令在真实项目根
 * 写下指针+声明，指针随后被 cleanup/STALE 清理，声明按设计存活（唯一删除路径 =
 * platform disconnect）→ 全命令 fail-closed，且 disconnect 会连带清 local.yaml
 * platform 段误伤真实平台连接）。
 *
 * 判定：specRoot 位于系统 temp 目录 **且** cwd 不在 temp 下 → true。两个条件缺一不可：
 * 真实平台的 spec 根永不在 temp（daemon 用 ~/.sillyhub/daemon/specs/{ws}，服务器用
 * /data/spec-workspaces）；测试/联调的 temp specRoot 只允许配 temp 项目 cwd（套件隔离
 * 正常形态，见 test/run-tests.mjs childEnv 与 platform-managed-declaration 夹具——
 * cwd 与 spec 同在 temp 下时本函数返回 false，既有 fail-closed 测试语义不变）。
 *
 * 与 isSelfReferentialSpecRoot 并列为声明的两类「可证伪残留」：自指回环（repo-native
 * junction 投毒）已有降级先例（run/command.js:429），本函数补 temp 残留这一类。
 * 口径对齐 progress.js 指针路径的 temp 警告（resolve() 前缀比较，不 realpath——temp
 * 判定是残留启发式，无需穿透 junction 的强一致）。
 *
 * @param {string} cwd - 项目根（与 isSelfReferentialSpecRoot 同基准）
 * @param {string|null} [specRoot] - 平台 specRoot（可 null/undefined/空串）
 * @returns {boolean} 是否 temp 残留（写侧应拒绝三写，读侧应降级本地并清理声明）
 */
export function isTempResidueSpecRoot(cwd, specRoot) {
  if (!specRoot || typeof specRoot !== 'string') return false
  const tmp = resolve(os.tmpdir())
  const sr = resolve(specRoot)
  if (sr !== tmp && !sr.startsWith(tmp + sep)) return false
  const c = resolve(cwd)
  if (c === tmp || c.startsWith(tmp + sep)) return false
  return true
}

/**
 * 平台模式判定单一数据源（自指免疫，变更 2026-08-23-repo-native-spec-backfill）。
 *
 * 语义：(specRoot || runtimeRoot) 存在且非自指 → 平台模式；自指回环（repo-native
 * junction）按本地模式处理。本模块内平台模式门禁统一经本函数，裸表达式仅此一处
 * （grep 验证：triggerPull/triggerPullActiveChange/checkApproval 三处收敛；triggerSync
 * 已放行——平台模式上行回传经 env 凭据通道（sync.js _getPlatform），下行 pull 与审批
 * 检查仍跳过，daemon 是权威数据面）。
 * runtimeRoot 落在 specRoot 内，自指判定以 specRoot 为准即可覆盖；runtimeRoot-only
 * 组合无 specRoot 可判，不触发自指豁免（保持平台模式）。
 *
 * @param {object} [platformOpts] - { specRoot?, runtimeRoot?, ... }（可 null/undefined）
 * @param {string} cwd - 项目根（isSelfReferentialSpecRoot 同基准）
 * @returns {boolean}
 */
export function isPlatformMode(platformOpts, cwd) {
  return Boolean((platformOpts?.specRoot || platformOpts?.runtimeRoot) && !isSelfReferentialSpecRoot(cwd, platformOpts?.specRoot))
}

/**
 * 统一查找变更目录（与 progress.js 的变更检测逻辑一致）。
 */
export function resolveChangeDir(cwd, progress, specDir = null) {
  const changesDir = join(specDir || resolveSpecDir(cwd), 'changes')
  if (!existsSync(changesDir)) return null

  // 1. 优先用 currentChange
  if (progress.currentChange) {
    const target = join(changesDir, progress.currentChange)
    if (existsSync(target)) return target
  }

  // 2. fallback：唯一非 archive 目录
  const entries = readdirSync(changesDir, { withFileTypes: true })
    .filter(e => e.isDirectory() && e.name !== 'archive')
  if (entries.length === 1) return join(changesDir, entries[0].name)

  return null
}

/**
 * 触发 sync（本地/平台模式都执行：平台模式凭据经 env 通道，见函数头注释）。
 */
// sync 总超时熔断：sync.js 是 best-effort 后台回传（每请求已有 10s 超时），但 sync() 可能串行多次
// fetchJson 累积等待、阻塞 --done。给 8s 总超时，超时放弃（best-effort，失败不影响正确性，下次 --done 重试）。
// 历史痛点：--done 在 sync 慢时体感 hang，用户被迫用外部 timeout 兜底。
// HUB-09：熔断超时时必须 abort 底层在飞请求（opts.signal 一路传到 fetch）——否则熔断后请求
// 仍在跑，平台可能已接受推送而客户端当作超时放弃（spec 树推送无 base_ts 自愈兜底）。
const SYNC_TOTAL_TIMEOUT_MS = 8_000

// 熔断总预算 env 开关（坑 spec-sync-aborted-looks-exception / 债 E22b 场景实证，2026-09-07）：
// 真实平台执行环境后端偶发 >8s 响应，8s 熔断间歇触发（warn 文案见 spec-sync.js
// describeSyncError）。SILLYSPEC_SYNC_TIMEOUT_MS 允许平台环境放宽总预算；代价是 --done
// 最坏等待同比例变长（e2c9f90 治的体感 hang 需自行权衡）。整数毫秒，[1000, 120000]，
// 非法/越界一律回退默认 8s。raceWithAbort 默认参数逐次求值——进程内改 env 即时生效。
export function resolveSyncTotalTimeoutMs() {
  const raw = Number(process.env.SILLYSPEC_SYNC_TIMEOUT_MS)
  if (Number.isInteger(raw) && raw >= 1_000 && raw <= 120_000) return raw
  return SYNC_TOTAL_TIMEOUT_MS
}

/**
 * 熔断 race + 确定性取消：超时触发 controller.abort() 并 resolve，在飞 fetch 收到
 * AbortError 后自然失败（各调用方 catch 返回降级值，进程不挂起）。
 * @param {() => Promise} op 接收 { signal } 的异步操作
 * @param {number} timeoutMs 熔断时长（测试可缩短）
 */
async function raceWithAbort(op, timeoutMs = resolveSyncTotalTimeoutMs()) {
  const controller = new AbortController()
  let timer
  try {
    // 透传 op 结果（2026-10-17 终态强校验消费）：历史调用方（triggerSync 等）忽略返回值
    // 不受影响；超时分支 resolve(null)——消费方以 null 判「预算熔断」。
    return await Promise.race([
      op({ signal: controller.signal }),
      new Promise((resolve) => { timer = setTimeout(() => { controller.abort(); resolve(null) }, timeoutMs) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

// quick 会话 ID 形态（quick-<hex8>）。与 run/command.js QUICK_SID_RE、progress.js
// initChange 的跳过实体目录判断同源；shared.js 不反向 import command.js（重模块），
// 局部复制正则保持轻载——改形态时三处同改（prompt.js 经本导出消费，勿再复制一份）。
export const QUICK_SID_RE = /^quick-[0-9a-f]{8}$/

// 未连接平台显眼告警（坑 2026-09-27-spec-sync-413-and-nested-runtime：主仓 local.yaml 无
// platform 段 → --done 自动同步静默 no-op，用户误判「已同步」——平台断档 8 天才发现）。
// 节流每日至多一次：本地独立使用是合法默认状态（sync.js 头注「不每步」契约保持），告警
// 只破「静默」不变骚扰；marker 落 runtimeRoot（跨进程同源），读写失败不拦告警本身。
function warnPlatformNotConnectedDaily(cwd, platformOpts = {}) {
  const specBase = platformOpts?.specRoot || join(cwd, '.sillyspec')
  try {
    const runtimeRoot = resolveRuntimeRoot(platformOpts, specBase)
    const marker = join(runtimeRoot, 'platform-not-connected-notice.date')
    const today = new Date().toISOString().slice(0, 10)
    if (existsSync(marker) && readFileSync(marker, 'utf8').trim() === today) return
    mkdirSync(runtimeRoot, { recursive: true })
    writeFileSync(marker, today, 'utf8')
  } catch { /* marker 失败仍告警（宁可重复不静默） */ }
  // 走 stdout 而非 stderr：advisory 性质；且顶层别名 vs run 前缀的字节级 stderr 平价
  // 契约（cli-top-level-aliases）不被首报/复报差异打破。
  console.log('⚠️ [spec-sync] 未连接平台——本命令的进度与 spec 树不会同步到平台（平台面板将停更）。')
  console.log('   如需同步：sillyspec platform connect <平台地址> --token <token> 连接一次，此后 --done 自动增量同步；本地独立使用可忽略（本提示每日至多一次）。')
}

export async function triggerSync(cwd, changeName, platformOpts = {}, opts = {}) {
  return timedAsync('sync', () => triggerSyncImpl(cwd, changeName, platformOpts, opts))
}

async function triggerSyncImpl(cwd, changeName, platformOpts = {}, opts = {}) {
  // ── 后台异步化（2026-09-20 用户反馈：--done 被网络尾巴拖住分钟级）──
  // 默认把同步整体挪进 detached 后台子进程：17 个调用点全部 fire-and-forget，但进程
  // 退出要等事件循环排空，在飞 fetch 拖住命令返回。回落 inline 的三条件：
  //   opts.inline（bg 子进程自身回环调用/测试断言进程内行为）
  //   env SILLYSPEC_SYNC_BG=0（逃生阀，回退旧行为）
  //   env SILLYSPEC_BG_SYNC_CWD 在场（本进程已是后台子进程，防 fork 链）
  // spawn 决策（未连接预判/单飞锁/rerunQueued 合并/日志）见 bg-sync.js；bg 机制任何
  // 异常降级 inline，绝不因后台化阻断主流程。
  if (!opts.inline && changeName
    && process.env.SILLYSPEC_SYNC_BG !== '0'
    && !process.env.SILLYSPEC_BG_SYNC_CWD) {
    try {
      // 终态 marker 补报消费（2026-11-09-terminal-sync-background）：上一轮归档/删除的
      // 终态推送结果在此对用户可见——ok 静默清理、failed 🚨+自救、超时 pending 验证后
      // 处置。挂在后台化分支（每条带同步的命令必经），全程容错不阻断本轮同步。
      try {
        const { consumeFinalSyncMarkers } = await import('../final-sync.js')
        await consumeFinalSyncMarkers(cwd, platformOpts)
      } catch { /* marker 消费失败不阻断主同步 */ }
      const bg = await import('./bg-sync.js')
      const r = await bg.spawnBackgroundSync(cwd, changeName, platformOpts, opts)
      if (r.status === 'spawned') {
        console.log(`🔄 [spec-sync] 平台同步转后台执行（不阻塞本命令返回；输出与结果见 ${r.logPath}）`)
        return
      }
      if (r.status === 'coalesced') return // 活后台轮在跑，本轮状态已并入其下一轮
      // not-connected → 完成时刻显眼告警（每日一次，坑 2026-09-27-spec-sync-413；opts.completion
      // 由 complete.js 步进/收口调用点传——渲染/诊断类调用点不告警，防顶层别名 vs run 前缀的
      // 字节级输出平价契约被节流态首报/复报差异打破）+ 落回 inline（内部静默 no-op，旧行为）
      if (r.status === 'not-connected') {
        if (opts.completion) {
          try { warnPlatformNotConnectedDaily(cwd, platformOpts) } catch { /* 告警失败不阻断 */ }
        }
      }
    } catch { /* 后台化失败降级 inline（best-effort 契约不变） */ }
  }
  // 平台模式不再整体跳过（2026-08-26 用户决策）：上行回传（进度 + 四件套 + spec 树）
  // 在平台模式同样执行，凭据经 env SILLYHUB_PLATFORM_URL/TOKEN（预留通道，daemon 未
  // 实现注入——需外部显式 export，sync.js _getPlatform，链路 D 同款）或 local.yaml
  // platform 段；两者皆缺时 sync() 内部静默跳过（合法状态）。下行 pull / 审批检查仍走
  // 平台自有链路（见各自门禁）。
  try {
    // ql-20260818-011：quick 会话按设计无实体变更目录（progress.js initChange 同款
    // 跳过建目录），progress/四件套上行对它是孤儿数据；但 spec 树增量（QUICKLOG/
    // 模块文档的上行通道）以服务器清单为锚，与变更目录无关——降级只推 spec 树。
    // 存在性检查按平台 specRoot（A4 同族）：平台模式下实体目录在 specRoot/changes。
    const tsSpecBase = platformOpts?.specRoot || join(cwd, '.sillyspec')
    if (changeName && QUICK_SID_RE.test(changeName) && !existsSync(join(tsSpecBase, 'changes', changeName))) {
      // shared.js 在 src/run/，sync.js 在 src/ → 退一层
      const syncMod = await import('../sync.js')
      await raceWithAbort((sig) => syncMod.syncSpecTreeOnly(changeName, cwd, sig), opts.timeoutMs)
      return
    }
    // 目录缺失的非 quick 变更不再静默 return（archive-final-state-sync）：归档把
    // changes/<name>/ 移到 changes/archive/<name>/ 并注销 DB 行后，第 4/5 步收尾的
    // triggerSync 仍会触发——DB 里的终态（steps 完成态 + status='archived'）与文件树
    // 移动必须推平台，否则平台进度永远停在移动前的最后一步。sync() 内部对目录缺失
    // 本就是 warn-and-continue（serializeForSync 从 DB 读不依赖目录）；真实拼错名时
    // 无 DB 行，sync() 在发出任何 HTTP 前即 return，仅多一行 warn（未连接平台则完全静默）。
    // shared.js 在 src/run/，sync.js 在 src/ → 退一层
    const syncMod = await import('../sync.js')
    // 2026-11-30-sync-tails-background：stepStart 口径随 opts 透传到 sync（后台子进程同源）
    await raceWithAbort((sig) => syncMod.sync(changeName, cwd, { ...sig, ...(opts.stepStart ? { stepStart: true } : {}) }), opts.timeoutMs)
  } catch (e) {
    // sync.js 不存在或同步失败，静默跳过
    console.warn('⚠️ 同步失败:', e.message)
  }
}

/**
 * 终态强校验同步（2026-10-17-archive-half-state-location-stuck-active；2026-11-09-terminal-sync-background 后台化改造）。
 *
 * 背景（坑档案 docs/sillyspec/archive-half-state-location-stuck-active.md，生产实证）：
 * triggerSync 全链 best-effort + 后台化，重试是事件驱动（「下一条命令」）——而归档/删除
 * 是变更生命周期最后一个动作，之后大概率没有下一条命令。平台慢窗口内 DB 通道
 * （status=archived）成功而文件树通道（location）失败 → 半态：平台「进行中」列表
 * 幽灵滞留已归档变更，无人再碰则无限期。
 *
 * 与 triggerSync 的差异（2026-11-09 后台化后）：
 *   1. **终态判定驱动**：仅当 DB 该变更 status ∈ (archived, deleted) 才走强校验；
 *      非终态（普通阶段完成的 completion 同步等）原样委托 triggerSync（后台化不变，
 *      零行为变化）。
 *   2. **主路径转后台 marker 化**：终态推送委托 detached 后台通道（不卡前台——多会话
 *      并行仓冻结面常含并行提交，change.patch MB 级时内联 45s 必熔断），前台落 pending
 *      marker；bg 子进程按 sync treeOk 收敛 ok/failed，下一条命令消费补报（final-sync.js）。
 *      返回 delegated:'background'，exit code 不再反映终态推送结果。
 *   3. **逃生阀/降级保留内联旧语义**：SILLYSPEC_SYNC_BG=0（用户自救）或后台 spawn 异常/
 *      不可用时回退内联有界同步（预算 max(env,45s) + treeOk fail-closed 判定 + 🚨 +
 *      exitCode=1，契约原样——失败显性化先例保留）。
 *
 * @returns {{confirmed: boolean, delegated?: boolean|string, skipped?: string, result?: object}}
 */
export async function triggerSyncTerminalStrict(cwd, changeName, platformOpts = {}, opts = {}) {
  return timedAsync('sync', () => triggerSyncTerminalStrictImpl(cwd, changeName, platformOpts, opts))
}

async function triggerSyncTerminalStrictImpl(cwd, changeName, platformOpts = {}, opts = {}) {
  // quick 会话无实体变更目录（无归档/删除终态）——沿用既有 best-effort 语义
  if (changeName && QUICK_SID_RE.test(changeName)) {
    await triggerSyncImpl(cwd, changeName, platformOpts, opts)
    return { confirmed: false, delegated: true }
  }
  const syncMod = await import('../sync.js')
  // 未连接平台：静默 no-op（本地合法状态；强校验只在平台模式下有意义）
  if (!syncMod.peekPlatformConnected(cwd, platformOpts)) {
    return { confirmed: false, skipped: 'not-connected' }
  }
  // 终态判定（fail-open：DB 读不到/解析失败 → 非终态委托既有语义，不因校验层故障阻断主链）
  // opts.changeStatus / opts.syncImpl：测试注入缝（对齐 bakeArchiveTimeline writeImpl 惯例）
  let dbStatus = opts.changeStatus ?? null
  if (dbStatus === null) {
    try {
      const { resolvePlatformSpecDir, ProgressManager } = await import('../progress.js')
      const specDir = resolvePlatformSpecDir(cwd)
      if (specDir && existsSync(join(specDir, '.runtime', 'sillyspec.db'))) {
        const pm = new ProgressManager({ specDir })
        const row = pm._ensureDB(cwd).getDb().prepare(
          'SELECT status FROM changes WHERE name = ?'
        ).get(changeName)
        dbStatus = row ? row.status : null
      }
    } catch { /* 判定失败按非终态处理 */ }
  }
  if (dbStatus !== 'archived' && dbStatus !== 'deleted') {
    await triggerSync(cwd, changeName, platformOpts, opts)
    return { confirmed: false, delegated: true }
  }
  // 终态：内联有界同步（2026-11-09-terminal-sync-background 起降级为逃生阀/降级路径——
  // 主路径转后台 marker 化，见下方分支；本闭包 = 旧强校验语义原样保留）
  const terminalInline = async () => {
    const timeoutMs = opts.timeoutMs ?? Math.max(resolveSyncTotalTimeoutMs(), 45_000)
    let result = null
    try {
      // raceWithAbort 向 op 传入 { signal } 形状对象（非裸 AbortSignal，与既有 triggerSync
      // 内联用法 `sync(name, cwd, sig)` 同一形状）——默认路径原样透传，禁止二次包装
      //（dogfood 实证：包装成 { signal: sig } 会把套娃对象传进 AbortSignal.any → TypeError，
      //  强校验当场以 🚨 告警兜住——安全网本身工作正常，此处修被网住的 bug）。
      const runSync = opts.syncImpl || ((syncOpts) => syncMod.sync(changeName, cwd, syncOpts))
      result = await raceWithAbort(runSync, timeoutMs)
    } catch (e) {
      result = { synced: 0, errors: [(e && e.message) || String(e)] }
    }
    if (result === null) result = { synced: 0, errors: [`同步总预算 ${timeoutMs}ms 熔断`] }
    // 未决冲突：已有 resolve 处置横幅（syncSpecTree 冲突分支自带），不重复告警
    if (result.conflict === true) return { confirmed: false, skipped: 'conflict', result }
    const confirmed = result.treeOk === true
    if (!confirmed) {
      const detail = ((result.errors && result.errors[0]) || '文件树通道未确认收敛（见上方 [spec-sync]/[sync] 行）').slice(0, 200)
      console.error(`🚨 [终态同步] 本地${dbStatus === 'deleted' ? '删除' : '归档'}已完成，但平台文件树推送未确认：${detail}`)
      console.error(`   平台变更中心可能滞留「进行中」半态。自救（幂等）：sillyspec platform sync --change ${changeName}`)
      if (opts.exitOnUnconfirmed !== false) process.exitCode = 1
    }
    return { confirmed, result }
  }
  // 2026-11-09-terminal-sync-background：主路径转后台 marker 化——多会话并行仓冻结面常含
  // 并行提交，change.patch 达 MB 级（生产实证 5.66MB×1Mbps），内联 45s 预算必熔断且卡收口。
  // 逃生阀（SILLYSPEC_SYNC_BG=0，用户自救通道）与 spawn 失败降级保留内联旧语义。
  if (process.env.SILLYSPEC_SYNC_BG !== '0') {
    let bgResult = null
    try {
      // bgImpl 注入缝：函数形状（对齐 syncImpl 惯例）或模块形状（默认动态 import）
      const spawnFn = typeof opts.bgImpl === 'function' ? opts.bgImpl : (await import('./bg-sync.js')).spawnBackgroundSync
      bgResult = await spawnFn(cwd, changeName, platformOpts, opts)
    } catch { bgResult = null } // spawn 任意异常 → 降级内联（绝不因后台化阻断终态推送）
    if (bgResult && (bgResult.status === 'spawned' || bgResult.status === 'coalesced')) {
      try {
        const { writeFinalSyncMarker } = await import('../final-sync.js')
        await writeFinalSyncMarker(cwd, platformOpts, changeName, 'pending')
      } catch { /* marker 落盘失败不阻断后台化（残留无 marker 的推送由 bg 轮自愈） */ }
      if (bgResult.status === 'spawned') {
        console.log(`🔄 [终态同步] 已转后台推送（不阻塞命令返回；结果经下一条命令补报，输出见 ${bgResult.logPath || 'bg 日志'}）`)
      }
      return { confirmed: false, delegated: 'background' }
    }
  }
  return await terminalInline()
}

/**
 * 触发步骤开始上报（X3 / design §8.2，变更 2026-08-29-change-delete-closure-and-spec-pull task-13）。
 *
 * 步骤启动时同端点同结构补推一次 progress：CLI 状态机的步骤行 DB 侧种子是 pending，
 * 本推送在载荷层把 current_stage 的第一个未完成步投影为 in-progress（sync.js
 * _projectStepStart，不写 DB，--done 推送路径不受影响）。真实效果 = 平台
 * last_pushed_at 以步骤起点刷新（投影 current_step_status 对下一个 pending 步本就
 * 推导为 active，X3 不改变其值，只让「最后信号」时间可信，停滞判定不再失真）。
 * 与 triggerSync 同款契约：quick 会话降级跳过（无 progress 实体）、未连接平台在
 * sync() 内部静默跳过、8s 总熔断（raceWithAbort + abort 在飞请求）、失败只 warn 不抛。
 *
 * 接线说明：已接线——run/prompt.js outputStep 步骤渲染前段 fire-and-forget 调用本钩子
 * （task-13 当时 allowed_paths 不含渲染层，遗留活跃坑由 2026-08-29 docs/sillyspec
 * 定期收口补上）；execute 阶段的任务粒度信号另由 X4（stages/execute.js Wave prompt
 * 每任务上报指引）覆盖。
 */
export async function triggerStepStartSync(cwd, changeName, platformOpts = {}, opts = {}) {
  return timedAsync('sync', () => triggerStepStartSyncImpl(cwd, changeName, platformOpts, opts))
}

async function triggerStepStartSyncImpl(cwd, changeName, platformOpts = {}, opts = {}) {
  try {
    // 无 changeName（渲染层个别路径/测试 fixture）直接静默——sync(null) 只会打 warn 噪音
    if (!changeName) return
    const tsSpecBase = platformOpts?.specRoot || join(cwd, '.sillyspec')
    if (changeName && QUICK_SID_RE.test(changeName) && !existsSync(join(tsSpecBase, 'changes', changeName))) {
      return // quick 会话无 progress 实体（与 triggerSync 同判），无步骤可报
    }
    // 2026-11-30-sync-tails-background：优先转后台（与 triggerSync 同款契约）——子进程按
    // SILLYSPEC_BG_SYNC_STEP_START 以 stepStart 口径上报；spawn 异常/未连接落回内联。
    if (process.env.SILLYSPEC_SYNC_BG !== '0') {
      try {
        const spawnFn = typeof opts.bgImpl === 'function' ? opts.bgImpl : (await import('./bg-sync.js')).spawnBackgroundSync
        const r = await spawnFn(cwd, changeName, platformOpts, { ...opts, stepStart: true })
        if (r && (r.status === 'spawned' || r.status === 'coalesced')) return
      } catch { /* 降级内联（best-effort 契约不变） */ }
    }
    if (typeof opts.syncImpl === 'function') {
      await opts.syncImpl({ changeName, cwd, stepStart: true })
      return
    }
    // shared.js 在 src/run/，sync.js 在 src/ → 退一层
    const syncMod = await import('../sync.js')
    await raceWithAbort((sig) => syncMod.sync(changeName, cwd, { ...sig, stepStart: true }), opts.timeoutMs)
  } catch (e) {
    // Best Effort：步骤开始上报失败不影响主流程（下次 --done 的 triggerSync 兜底）
    console.warn('⚠️ 步骤开始上报失败:', e.message)
  }
}

/**
 * 自动 pull 节流（体检 PERF-02）：triggerPull/triggerPullActiveChange 在每条 stage 命令
 * 启动时注入，agent 命令往往是秒级连发——每次都发 HTTP GET（daemon 挂/慢时单命令最多
 * 阻塞 8s）。跨进程 marker 节流：10s 内已有自动 pull 则跳过（手动 `platform pull` 不走
 * 此门，语义不变）。错过窗口的平台更新由下一条 >10s 的命令或 push 409 自愈兜底。
 */
const AUTO_PULL_THROTTLE_MS = 10_000

// 自动 pull 专属熔断（2026-08-21 性能审查 PERF-04）：自动注入点（stage 命令分发前 / approve 前）
// 在打印任何输出前 await，daemon 慢/挂时每 10s 窗口首条命令硬等上限即体感 hang——降为 2s。
// 手动 `platform pull` 不经此路径（用户显式发起，等待 8s 合理）。超时语义与 8s 版一致：
// abort 在飞请求（HUB-09），错过窗口的平台更新由下一条 >10s 命令或 push 409 自愈兜底。
const AUTO_PULL_TIMEOUT_MS = 2_000

function _autoPullThrottlePath(cwd) {
  // 2026-10-18 布局分层：节流戳是可再生产物归 temp/；路径助手自带 mkdir-p
  return runtimeTempPath(join(cwd, '.sillyspec', '.runtime'), 'auto-pull-throttle.json')
}

function _autoPullRecently(cwd) {
  try {
    const t = JSON.parse(readFileSync(_autoPullThrottlePath(cwd), 'utf8'))
    return typeof t.at === 'number' && Date.now() - t.at < AUTO_PULL_THROTTLE_MS
  } catch {
    return false
  }
}

function _stampAutoPull(cwd) {
  try {
    mkdirSync(dirname(_autoPullThrottlePath(cwd)), { recursive: true })
    writeFileSync(_autoPullThrottlePath(cwd), JSON.stringify({ at: Date.now() }) + '\n', 'utf8')
  } catch { /* best-effort：节流失效仅退化为逐次 pull */ }
}

/**
 * 触发 pull（下行同步，task-10 / D-009 / FR-04 / FR-06）。
 * 熔断走 AUTO_PULL_TIMEOUT_MS（2s，见常量注释）与 Best Effort 语义；未连接平台静默跳过（与现状一致）。
 * 注入时机：stage 命令启动（顶层别名 + case 'run'，ql-20260818-008 补齐后者）+ 关键决策点
 * （approve 前）+ 手动 platform pull。不在每步 pull（避免高频写入与网络压力），仅低频边界点。
 * 自动注入走 skipIfLocalDirty 保守守卫：本地有未同步改动时 pull 内部跳过 import，
 * 防「本地领先」被平台旧快照覆盖（手动 platform pull 不受影响）。
 * @param {string} cwd
 * @param {string} changeName - 当前活跃变更（多变更时传 null 跳过，避免误拉）
 * @param {object} [platformOpts] - 平台模式 opts（specRoot/runtimeRoot 存在则跳过，走平台自有链路）
 */
export async function triggerPull(cwd, changeName, platformOpts = {}, opts = {}) {
  // 平台模式（SillyHub）走自己的链路，跳过；自指回环（repo-native junction）按本地模式处理
  if (isPlatformMode(platformOpts, cwd)) return
  try {
    const syncMod = await import('../sync.js')
    const sm = new syncMod.SyncManager(cwd)
    // 未连接平台静默跳过（本地独立用户合法状态，不噪音）——节流 stamp 必须在此之后：
    // 否则未连接的项目每次 run 都写 .sillyspec/.runtime/ 标记（凭空造目录）
    if (!sm._getPlatform()) return
    if (_autoPullRecently(cwd)) return
    _stampAutoPull(cwd)
    // autoPull：噪音闸标识（sync.js pull 的失败 warn 走跨进程静默窗口，见 sync-noise.js）
    await raceWithAbort((sig) => sm.pull(changeName, { skipIfLocalDirty: true, signal: sig.signal, autoPull: true }), opts.timeoutMs ?? AUTO_PULL_TIMEOUT_MS)
  } catch (e) {
    // pull 失败静默跳过（Best Effort，失败不影响正确性）
    console.warn('⚠️ 拉取失败:', e.message)
  }
}

/**
 * triggerPull 的便捷封装：未显式传 changeName 时自动推导单活跃变更（task-10）。
 * 多活跃 / 无活跃变更时跳过（无法确定目标，避免误拉）；其余语义同 triggerPull。
 * 供 index.js 在 stage 命令（run/--done/archive）与 approve 决策点注入一行调用。
 */
export async function triggerPullActiveChange(cwd, platformOpts = {}) {
  return timedAsync('sync', () => triggerPullActiveChangeImpl(cwd, platformOpts))
}

async function triggerPullActiveChangeImpl(cwd, platformOpts = {}) {
  // 平台模式走自己的链路，跳过；自指回环（repo-native junction）按本地模式处理
  if (isPlatformMode(platformOpts, cwd)) return
  // 先检查是否连接平台：未连接直接 return，避免 _ensureDB 在无 local.yaml 的 cwd 创建空 DB 污染
  let sm = null
  try {
    const syncMod = await import('../sync.js')
    sm = new syncMod.SyncManager(cwd)
    if (!sm._getPlatform()) return
  } catch {
    return
  }
  // PERF-02 节流（连接确认后才 stamp——未连接项目不得凭空写 .sillyspec/.runtime/）：
  // 与 triggerPull 共用同一 marker（本函数与它在同一命令启动链上互斥出现）
  if (_autoPullRecently(cwd)) return
  _stampAutoPull(cwd)
  let cn = null
  try {
    const { ProgressManager } = await import('../progress.js')
    const pm = new ProgressManager({})
    const changes = pm.listChanges(cwd)
    if (changes.length === 1) cn = changes[0]
  } catch {
    // progress 不可达则跳过（Best Effort）
  }
  if (!cn) return
  // 已确认连接 + 单活跃变更，调 pull（自动注入 2s 熔断 + abort（HUB-09）；skipIfLocalDirty 保守守卫
  // 同 triggerPull——本地脏时跳过 import，防平台旧快照覆盖本地领先进度，ql-20260818-008）。
  // autoPull：噪音闸标识（sync.js pull 的失败 warn 走跨进程静默窗口，见 sync-noise.js）
  try {
    await raceWithAbort((sig) => sm.pull(cn, { skipIfLocalDirty: true, signal: sig.signal, autoPull: true }), AUTO_PULL_TIMEOUT_MS)
  } catch (e) {
    console.warn('⚠️ 拉取失败:', e.message)
  }
}

/**
 * 审批状态 unknown（体检 HUB-07）的统一处置：醒目多行警告 + 落 .runtime/approval-unknown.log 留痕。
 *
 * 语义边界：unknown = 已连接平台但 404/断网/超时/非 JSON——**不是审批通过**。放行是
 * fail-open 的既定取舍（网络故障不应硬阻断每一条 execute），但静默放行会让团队审批
 * 形同虚设且无迹可查；至少要（a）让操作者当场看见（b）留下可审计记录。
 * 留痕选 .runtime 日志而非 QUICKLOG：QUICKLOG 是 quick 会话的任务记录，run 流程的
 * 审批事件写进去会污染 quick 语义与边界审计。
 * @param {string} cwd
 * @param {string} changeName
 * @param {string} reason checkApproval 返回的 reason
 */
export function warnApprovalUnknown(cwd, changeName, reason) {
  console.warn('')
  console.warn('⚠️⚠️⚠️══════════════════════════════════════════════')
  console.warn(`⚠️ 审批状态未知：变更「${changeName}」无法核实审批（${reason || '请求失败'}）`)
  console.warn('⚠️ 本次 execute 按 fail-open 放行——这不是审批通过；平台恢复后请到平台复核审批记录')
  console.warn('⚠️ 排查：平台服务是否可达（sillyspec platform status）/ 网络代理；确认无需审批可 --skip-approval 显式跳过')
  console.warn('⚠️ 本次放行已记录：.sillyspec/.runtime/approval-unknown.log')
  console.warn('⚠️⚠️══════════════════════════════════════════════')
  try {
    const logDir = join(cwd, '.sillyspec', '.runtime')
    mkdirSync(logDir, { recursive: true })
    appendFileSync(join(logDir, 'approval-unknown.log'),
      `${new Date().toISOString()} | change=${changeName} | reason=${reason || 'unknown'}\n`, 'utf8')
  } catch { /* 留痕失败不阻断流程（警告横幅已输出） */ }
}

/**
 * 审批检查：execute 阶段启动前检查（W6 Step8a 从 run.js 搬入，runStage + runAutoMode 共用）。
 * 平台模式走自己的链路，跳过；否则 await import sync.js。
 * 返回语义：null = 平台模式有意跳过；{status:'unknown'} = 检查链路意外失败——调用方走
 * warnApprovalUnknown 横幅 + approval-unknown.log 留痕（HUB-07）。异常折叠成 null 会绕过
 * unknown 留痕静默放行（2026-09-11 审查）。
 * @returns {{ status: string, reason?: string } | null}
 */export async function checkApproval(cwd, changeName, platformOpts = {}, { loadSyncMod = null } = {}) {
  // 平台模式不需要 CLI 内置审批检查；自指回环（repo-native junction）按本地模式处理
  if (isPlatformMode(platformOpts, cwd)) return null
  const load = loadSyncMod || (() => import('../sync.js'))
  try {
    // shared.js 在 src/run/，sync.js 在 src/ → 退一层；loadSyncMod 为测试缝（注入抛错验证 unknown 路由）
    const syncMod = await load()
    return await syncMod.checkApproval(changeName, cwd)
  } catch (e) {
    return { status: 'unknown', reason: `审批检查异常: ${e?.message || e}` }
  }
}

/**
 * 解析 git status --porcelain 单行 → 文件路径（去引号/处理 rename/归一化）。
 * 注意：line.slice(3) —— porcelain 行前 2 字符是状态码 + 1 空格，路径从 index 3 开始。
 */
export function parsePorcelainPath(line) {
  if (!line) return ''
  let path = line.slice(3).trim()
  if (path.length >= 2 && path.startsWith('"') && path.endsWith('"')) {
    // unquoteGitPath：\\ \" \n \t 与 \NNN 八进制字节聚合 UTF-8 解码——原 \\(.) 逐字符
    // 解引会把 "\346\226\207.md" 拆成 "346226207.md"。git-helper 已统一 core.quotepath=false
    // （非 ASCII 路径裸输出），此处兜底仍会被引号转义的路径（含控制字符等）。
    path = unquoteGitPath(path.slice(1, -1))
  }
  const arrow = path.indexOf(' -> ')
  if (arrow !== -1) path = path.slice(arrow + 4)
  return path.replace(/\\/g, '/')
}

/**
 * quick 自身写入的 .sillyspec/ 元数据判定（auditQuickCompletion 审计豁免的单一真相源）。
 * 注意：QUICKLOG「文件：」行回填**不再直接复用**本谓词——记录面与审计豁免面已分叉
 * （模块卡 + changelog sidecar 审计照旧放行、但要进文件行），见 isQuicklogFileLineNoise。
 *
 * 归类口径：
 * - quicklog/.runtime/modules/_module-map/knowledge-uncategorized 等 quick 自身产物 → 元数据
 * - .sillyspec/changes/：quick 自己没有该目录，其下文件要么是关联变更（reverse-sync），
 *   要么是并发他者会话的工作。非关联变更目录整体视为元数据放行；关联变更文件不算（属本 quick 真实改动）
 *
 * 「并发工作 vs 偷建变更」的意图软判定留给 sillyhub，确定性校验只做路径归类。
 *
 * @param {string} p 文件路径（容错 \ / 混用）
 * @param {string[]} [linkedChanges] 关联变更名列表（影响 changes/ 归类）
 * @returns {boolean} true=quick 元数据，应从业务文件列表过滤掉
 */
export function isQuickMetadata(p, linkedChanges = []) {
  const normalizeGitPath = (x) => String(x).replace(/\\/g, '/')
  const file = normalizeGitPath(p)
  if (file.startsWith('.sillyspec/quicklog/')
    || file.startsWith('.sillyspec/.runtime/')
    // 知识库整体白名单（2026-09-15 用户实测反馈：登记知识条目是 quick 收尾常规动作，此前
    // INDEX/known-issues/patterns/conventions/decisions 非元数据 → 危险门 blocked 只能 --force-baseline，
    // 且 perFileNotes 强制 --file-notes 覆盖）：knowledge/ 是 CLI 自管面（classify append-only +
    // validate 守门），与 quicklog 同级。可追溯性靠 quicklog 结构化条目 + git diff，不靠文件行。
    // 前缀带尾斜杠：knowledge-base/ 等相近目录不命中。
    || file.startsWith('.sillyspec/knowledge/')
    || (/^\.sillyspec\/docs\/[^/]+\/modules\/[^/]+\.md$/.test(file))
    || (/^\.sillyspec\/docs\/[^/]+\/modules\/_module-map\.yaml$/.test(file))) return true
  if (file.startsWith('.sillyspec/changes/')) {
    const linkedChangeNames = new Set((Array.isArray(linkedChanges) ? linkedChanges : []).map(c => normalizeGitPath(c)))
    const m = file.match(/^\.sillyspec\/changes\/([^/]+)(\/|$)/)
    // bare 折叠 token（git 把全新未跟踪 changes/ 折叠成 `changes/`）或具体但非关联的变更 → 放行
    if (!m || !linkedChangeNames.has(m[1])) return true
  }
  return false
}

/**
 * QUICKLOG「文件：」行回填过滤——isQuickMetadata 的**记录面**变体（2026-09-08 用户反馈①：
 * 审计按 .sillyspec/ 放行规则整体豁免没问题，但模块卡 + changelog sidecar 恰是收尾必改项，
 * 被同一谓词从文件行滤掉后每回都得手工补录）。审计豁免面（isQuickMetadata）与记录面在此
 * 分叉：quick 自身元数据（quicklog/.runtime/知识库未归类）照旧不入文件行，但本 quick 实际
 * 改动的模块卡（`modules/<id>.md`）与 sidecar（`modules/<id>.changelog.md`，同被上方
 * `[^/]+\.md$` 覆盖）保留——它们是真实收尾工作的一部分。`_module-map.yaml` 仍滤：CLI
 * （module-resolve）维护的索引，非 agent 手工改动。
 * @param {string} p 文件路径（容错 \ / 混用）
 * @param {string[]} [linkedChanges] 关联变更名列表（透传 isQuickMetadata）
 * @returns {boolean} true=元数据噪音，应从「文件：」行过滤掉
 */
export function isQuicklogFileLineNoise(p, linkedChanges = []) {
  const file = String(p).replace(/\\/g, '/')
  if (/^\.sillyspec\/docs\/[^/]+\/modules\/[^/]+\.md$/.test(file)) return false
  return isQuickMetadata(p, linkedChanges)
}

// 危险文件清单（auditQuickCompletion 危险门与 predictProtectedQuickFiles 预告共用单一真相源）。
// SillySpec 核心流程代码。W6 重构后 src/run.js（23 行 barrel）/ src/progress.js（facade）
// 把真正逻辑下沉到 src/run/、src/progress/ 子目录——旧的精确文件名匹配
// （file === 'src/run.js'）命中不到 src/run/command.js（. 与 / 不可混同），致危险文件门
// 静默失效。改用「目录前缀（带尾斜杠，startsWith 不会误伤 src/runtime-* 等同名前缀）+
// barrel/facade 本体精确名」双重覆盖。重构 src/ 模块时须同步本清单（multi-agent-review Q5）。
const QUICK_DANGEROUS_PATTERNS = [
  'package.json',
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  '.eslintrc',
  'tsconfig.json',
  'src/run.js',
  'src/run/',
  'src/progress.js',
  'src/progress/',
  'src/db.js',
  'src/stage-contract.js',
  'src/stage-contract-spec.js',
  'src/worktree.js',
  'src/worktree-apply.js',
  'src/hooks/',
]

/**
 * 预告：--files 声明中哪些文件会在 --done 审计被危险/基线门拦截（坑 quick-protected-late-hint，
 * 2026-08-28 用户实证：scan 类文档 ARCHITECTURE/CONCERNS 属受保护基线，--files 声明了照样拦、
 * 必须 --force-baseline——设计合理但提示太晚，要等审计轮才发现，白跑一轮往返）。
 * 判定与 auditQuickCompletion 危险门逐字同口径（isQuickMetadata 豁免 + 关联变更目录退栈 +
 * DANGEROUS_PATTERNS 前缀/精确匹配），forceBaseline 已带 → 无预告。
 * @param {string[]} files 声明文件（--files）
 * @param {{ linkedChanges?: string[], forceBaseline?: boolean }} opts
 * @returns {string[]} 将被拦截的声明文件子集
 */
export function predictProtectedQuickFiles(files, { linkedChanges = [], forceBaseline = false } = {}) {
  if (forceBaseline) return []
  const linked = (Array.isArray(linkedChanges) ? linkedChanges : []).map(c => String(c).replace(/\\/g, '/'))
  const isUnderLinkedChange = (f) => linked.some(lc => f.startsWith(`.sillyspec/changes/${lc}/`))
  return (files || [])
    .filter(Boolean)
    .map(f => String(f).replace(/\\/g, '/'))
    .filter(f => {
      if (f.startsWith('.sillyspec/') && !isQuickMetadata(f, linked) && !isUnderLinkedChange(f)) return true
      return QUICK_DANGEROUS_PATTERNS.some(p => p === f || f.startsWith(p))
    })
}

/**
 * 软归属匹配（2026-09-10 用户反馈：--file-notes 括注只落声明文件，同模块测试文件漏声明时审计行
 * 有提示但文件行不自动补齐，连续多批需手工核对）：窗口内未声明的**测试文件**按 basename stem 对上
 * 声明文件 stem → 软归属候选。stem 相等或「声明 stem + 分隔符(- _ .)」前缀（src/change-list.js ↔
 * test/change-list-operation.test.mjs 两种布局均命中）。测试文件判定：tests/__tests__/specs? 目录内
 * 任意文件，或 basename 带 .test./_test./-test./.spec. 标记（JS/TS/Go/Python 主流命名，前缀式
 * test_foo.py 仅在测试目录内才认——防 src/test-utils.js 这类助手误判）。
 * 只出候选，不动 attributedFiles——硬归属口径仍是「声明即归属」（2026-08-18 误归属修复），软归属
 * 错认可由审计行 🔍 追溯后手工剔除。
 * @param {string[]} declaredFiles 声明边界（allowedFiles）
 * @param {string[]} undeclaredFiles 窗口内未声明脏文件
 * @returns {string[]} undeclaredFiles 的软归属子集（正斜杠归一、保序去重）
 */
export function matchSameModuleTestFiles(declaredFiles, undeclaredFiles) {
  const TEST_DIR_RE = /(^|\/)(tests?|__tests__|specs?)\//i
  const TEST_BASENAME_RE = /[._-](test|spec)\.[^.]+$/i
  const stemOf = (p) => {
    const base = basename(String(p).replace(/\\/g, '/'))
    const dot = base.lastIndexOf('.')
    let stem = dot > 0 ? base.slice(0, dot) : base
    stem = stem.replace(/[._-](test|spec)$/i, '').replace(/^(test|spec)[._-]/i, '')
    return stem.toLowerCase()
  }
  const anchors = (Array.isArray(declaredFiles) ? declaredFiles : [])
    .map(stemOf).filter((s) => s !== '')
  if (anchors.length === 0) return []
  const out = []
  for (const f of (Array.isArray(undeclaredFiles) ? undeclaredFiles : [])) {
    const posix = String(f).replace(/\\/g, '/')
    const base = posix.slice(posix.lastIndexOf('/') + 1)
    if (!base) continue
    if (!TEST_DIR_RE.test(posix) && !TEST_BASENAME_RE.test(base)) continue
    const stem = stemOf(posix)
    const hit = anchors.some((a) => stem === a || stem.startsWith(a + '-') || stem.startsWith(a + '_') || stem.startsWith(a + '.'))
    if (hit && !out.includes(posix)) out.push(posix)
  }
  return out
}

/**
 * quick 完成审计：对比 baseline 与实际变更。
 * @returns {{ status: 'safe'|'warning'|'blocked', reasons: string[], changedFiles: string[], newFiles: string[], deletedFiles: string[], baselineHit: string[], stagedTotal: number, attributedFiles: string[], undeclaredFiles: string[], softTestFiles: string[], foreignSessionDeclared: Array<{file: string, sessions: string[]}>, gateProfile: object|null }}
 */
/**
 * D-8 O-1 模块归属（2026-08-15 docs-signals-o12）：quick 欠账 hint 从"改了 N 文件"升级为
 * "涉及哪些模块卡"。只做归属（matchFilesToModules 纯函数零 git），不算 behind——对账是
 * execute Wave [docs-debt] 的职责（design D-001 轻量边界）。map 缺失/解析空/异常 → 空数组
 * 降级（hint 仍打，modules 省略），不报错不阻断。
 * 动态 import docs-debt.js/modules.js：prompt.js 已静态 import shared（本模块），静态互引成 ESM 环。
 */
async function matchQuickModules(srcChanged, specBase, projectName) {
  if (!specBase || !projectName || srcChanged.length === 0) return []
  try {
    const idx = await loadQuickModuleIndex(specBase, projectName)
    if (!idx) return []
    const { matchFilesToModules } = await import('../docs-debt.js')
    const cardsDir = join(specBase, 'docs', projectName, 'modules')
    const { byModule } = matchFilesToModules(srcChanged, idx, { cardsDir })
    return [...byModule.entries()].map(([id, e]) => ({ id, doc: e.doc }))
  } catch {
    return []
  }
}

/**
 * quick 审计链的 _module-map.yaml 原始索引加载（2026-09-14-quick-exit-tiered-gates task-02 抽取）：
 * D-8 模块归属（matchQuickModules）与门禁画像（auditQuickCompletion 挂 review.gateProfile）的
 * 同源单一加载点——路径 <specBase>/docs/<projectName>/modules/_module-map.yaml，解析
 * parseModuleMapSimple（canonical）。缺失/解析空/specBase 缺参/异常 → null（画像走 degraded
 * 降级档：span 退出判级，兼容策略第 1 条——未 scan/无 module-map 的存量项目零强制变化）。
 * join/existsSync/readFileSync 用本模块顶部静态 import（auditQuickCompletion 既有同款）。
 * @param {string} specBase .sillyspec 目录（guard 透传）
 * @param {string} projectName 项目名（progress.project）
 * @returns {Promise<object|null>} 模块索引（扁平 { id: {...} }）；不可得 → null
 */
// quick 资产尾②（changelog 边车）消费：complete-handlers 动态 import 解构取用——
// 缺 export 曾致「loadQuickModuleIndex is not a function」fail-open 死路（R4-S-Q 实证）。
export async function loadQuickModuleIndex(specBase, projectName) {
  if (!specBase || !projectName) return null
  try {
    const mapPath = join(specBase, 'docs', projectName, 'modules', '_module-map.yaml')
    if (!existsSync(mapPath)) return null
    const { parseModuleMapSimple } = await import('../modules.js')
    const idx = parseModuleMapSimple(readFileSync(mapPath, 'utf8'))
    return idx && Object.keys(idx).length > 0 ? idx : null
  } catch {
    return null
  }
}

// ── task-03（2026-08-16-state-split-fixes）: 活文档漂移提示辅助 ──
// 背景：platform-interface-map.md 等活文档持续维护 src 主入口的 file:line 映射；并行会话改
// src/ 后引用行号静默失效，docs gate 只能事后拦到别人的流程上。审计（auditQuickCompletion）
// 当场检测「本次改动的 src 文件是否被活文档引用」并提示（advisory 不阻断，docs gate 语义不变）。

/** 缺省活文档：src 主入口 ↔ 文档接口映射（file:line 锚点密度最高的持续维护文档）。 */
export const DEFAULT_LIVING_DOC = 'docs/sillyspec/platform-interface-map.md'

/**
 * 解析活文档集合：local.yaml `docs-check.living-docs` 列表【只追加不覆盖】缺省集合。
 * 与 docs-check.paths 的覆盖语义刻意不同——paths 是扫描范围（配了即整体替换缺省），
 * living-docs 是监控点登记（配了是加哨兵，不该把缺省监控点挤掉）。读配置走本模块现成的
 * readLocalYamlRaw + js-yaml 动态 import（readDocsCheckConfig 不回 living-docs 键；动态
 * import 与上方 docs-check 的隔离约定一致）；坏 YAML / 非数组 / 读失败 → 仅缺省。
 * @param {string} cwd 仓库根（local.yaml 在 <cwd>/.sillyspec/local.yaml）
 * @returns {Promise<string[]>} 去重后的活文档相对路径（仓库根相对 POSIX）
 */
export async function resolveLivingDocs(cwd) {
  let configured = []
  const raw = readLocalYamlRaw(cwd)
  if (raw) {
    try {
      const mod = await import('js-yaml')
      const yamlLoad = mod.load || mod.default?.load
      const doc = yamlLoad(raw)
      const dc = doc && typeof doc === 'object' ? doc['docs-check'] : null
      const ld = dc && typeof dc === 'object' ? dc['living-docs'] : null
      if (Array.isArray(ld)) configured = ld.filter((s) => typeof s === 'string' && s.trim() !== '')
    } catch { /* 坏 YAML → 忽略配置，仅缺省 */ }
  }
  return [...new Set([DEFAULT_LIVING_DOC, ...configured])]
}

/**
 * 纯函数：活文档引用的源码文件与本次改动的 src/ 文件求交。
 * 匹配口径对齐 docs-check resolveCandidates 的三形态（纯路径比对，不查盘）：
 *   ①仓库根相对：changed === ref（如 src/a.js）
 *   ②src 内部相对：changed === 'src/' + ref（如 run/b.js → src/run/b.js）
 *   ③裸名/中缀后缀：changed.endsWith('/' + ref)（如 b.js；前导斜杠防 aa.js 被引用 a.js 误吃）
 * changedFiles 口径 = git status porcelain 归一后的仓库根相对 POSIX 路径（parsePorcelainPath 产物）。
 * 同名多文件时后缀形态可能多报——与 docs-check 多候选宽容同向，advisory 仅提示可接受。
 * @param {string[]} srcChangedFiles changedFiles 中 src/ 前缀的文件
 * @param {Array<{file: string}>} refs collectDocRefs(md) 产物（只用 .file）
 * @returns {string[]} 命中的 srcChangedFiles 子集（去重保序）
 */
export function matchLivingDocRefs(srcChangedFiles, refs) {
  const hit = new Set()
  for (const c of srcChangedFiles) {
    if (refs.some((r) => r && typeof r.file === 'string' &&
      (c === r.file || c === 'src/' + r.file || c.endsWith('/' + r.file)))) {
      hit.add(c)
    }
  }
  return [...hit]
}

/**
 * 纯函数：docs check invalid 条目与本次改动 src 文件求交（2026-08-18 漂移提示精度对齐）。
 * runDocsCheck 的 invalid 只带 ref 全串（`path:line(-end)`）——剥尾部行号段还原引用文件，
 * 再按 matchLivingDocRefs 同款三形态匹配（仓库根相对 / src 内部相对 / 裸名后缀）。
 * ref 空串（文档不存在条目）不匹配。
 * @param {Array<{ref?: string, doc?: string, docLine?: number, reason?: string}>} invalidRefs runDocsCheck().invalid
 * @param {string[]} srcChangedFiles changedFiles 中 src/ 前缀的文件
 * @returns {Array<{changed: string, doc: string, docLine: number, ref: string, reason: string}>} 真失效且指向本次改动文件的引用
 */
export function matchInvalidRefsToChanged(invalidRefs, srcChangedFiles) {
  const out = []
  for (const x of Array.isArray(invalidRefs) ? invalidRefs : []) {
    if (!x || typeof x.ref !== 'string' || x.ref === '') continue
    const refFile = x.ref.replace(/:\d+(-\d+)?$/, '')
    const changed = srcChangedFiles.find((c) => c === refFile || c === 'src/' + refFile || c.endsWith('/' + refFile))
    if (changed) out.push({ changed, doc: x.doc || '', docLine: x.docLine || 0, ref: x.ref, reason: x.reason || '' })
  }
  return out
}

export async function auditQuickCompletion(cwd, guard, options = {}) {
  const { baselineFiles, allowedFiles = [], allowNew = false, forceBaseline = false, allowDelete = false, specBase = null, projectName = null } = guard
  // noDocs/fileNotes（task-02）：--no-docs 显式豁免与 --file-notes 解析结果经 options 进审计链
  // （command.js knownFlags 登记 → complete.js → complete-handlers 透传；scope-audit 重放不传 →
  // noDocs/fileNotes 缺省的纯默认画像）。
  const { isConfirm, noDocs = false, fileNotes = null } = options
  // stagedTotal：当前所有非 quick 元数据的未提交条目（含前序 baseline 残留）。
  // 与 changedFiles（扣 baseline 后的本轮新增）区分，供审计文案同时展示「本轮新增 vs 累计暂存」，
  // 避免叠加 quick 会话时把前序会话未提交文件误读为「本会话只动了 N 个」。
  const result = { status: 'safe', reasons: [], changedFiles: [], newFiles: [], deletedFiles: [], baselineHit: [], stagedTotal: 0, attributedFiles: [], undeclaredFiles: [], softTestFiles: [], foreignSessionDeclared: [], gateProfile: null }

  try {
    // safeGit 带 -c safe.directory，避免 linked worktree/容器异 uid/挂载点下裸 `git status` 抛错被
    // 外层 catch 吞成 warning（multi-agent-review Q3）。safeGit 返回 {value,error} 不抛；若仍有 error
    // 说明真读不到 git 状态，保守阻断（审计无锚点不能放行），不静默降级。
    // trim:false 必传：porcelain 首行前导空格是状态码一部分，trim 会削掉致 parsePorcelainPath 丢首字符。
    // timeout 15000 + retryOnTimeout：机器忙时 git 子进程启动慢，默认 5s 偏紧易瞬时超时（ETIMEDOUT），
    // 审计锚点失败即 blocked 中断 quick。加大到 15s 并对 ETIMEDOUT 重试一次（重试 30s），消化绝大多数
    // 瞬时抖动，免去用户手工重跑（实测反馈：审计 git 偶发 ETIMEDOUT，重试即过）。
    const statusResult = safeGit(cwd, ['status', '--porcelain'], { trim: false, timeout: 15000, retryOnTimeout: true })
    if (statusResult.error) {
      result.reasons.push(`审计失败（git status）: ${statusResult.error}`)
      result.status = 'blocked'
      return result
    }
    const gitStatus = statusResult.value || ''
    // 不对整段 .trim()：会削首行前导空格致首文件路径丢首字符（见 parsePorcelainPath 注释）。
    const currentEntries = gitStatus.split('\n').filter(Boolean)

    // EOL-only 噪声过滤（坑 eol-rewrite-fake-mtime-noise，2026-09-12 驾驭第十六批②，用户实证
    // gen:types 重写行尾制造假 M）：git diff --ignore-cr-at-eol HEAD 的变更名单是「真实内容变更」
    // 集——tracked 修改出现在 porcelain 但不在此集 = 纯行尾重写。单次对照调用，剔出 changedFiles
    // 归 eolOnlyFiles 软警告（.gitattributes 指引），不再计入文件行/触发各门。
    // 探测必须走 --numstat：--name-only 不吃 --ignore-cr-at-eol（git 实测怪癖——git ≤2.43 仍把
    // 行尾-only 文件列进名单，Debian 12 git 2.39.5 / Ubuntu 24.04 git 2.43.0 实测；git ≥2.54 才
    // 听话），走 --name-only 会让本过滤在老 git 上静默失效、假 M 坑复活。同
    // verify-postcheck reconcileActualFiles 的 eolOnlyFiles 探测同口径（该处已按此结论实装）。
    // 注意：gitQuiet 不在本模块 import 面（safeGit 才是）——首版用 gitQuiet 触发
    // ReferenceError 被 catch 吞成 null，又被 new Set(null) 包装成空集 → 全部 tracked 修改
    // 被误判 EOL-only 剔除（audit-quick-completion 回归抓出）。改用 safeGit（已 import，
    // 返回 {value,error}），失败显式落 null 透传不过滤。
    // -z 记录文法（od 实测，git 2.39.5 与 2.54 同形）：普通条目 `<A>\t<D>\t<path>\0`；
    // rename `<A>\t<D>\t\0<old>\0<new>\0`（计数后路径字段为空，旧/新名各占一个 NUL 字段）——
    // 按位置取新名。非 -z 的 `old => new` 文本形态与「文件名里字面含 ` => `」不可区分（实测
    // `sub/a => b.js` 真实内容变更会被误判 rename 而剔出 changedFiles——审计放宽），-z 消歧。
    // -z 同时不做引号/C 转义，路径原样出（与 porcelain 侧键更一致）。
    const numstatZPaths = (out) => {
      const toks = String(out).split('\0')
      const paths = []
      for (let i = 0; i < toks.length; i++) {
        const m = toks[i].match(/^(?:\d+|-)\t(?:\d+|-)\t(.*)$/s)
        if (!m) continue
        if (m[1] === '') { paths.push(String(toks[i + 2] || '')); i += 2 }
        else paths.push(m[1])
      }
      return paths.filter(Boolean)
    }
    const eolRawList = (() => {
      try {
        const res = safeGit(cwd, ['diff', '--numstat', '-z', '--ignore-cr-at-eol', 'HEAD'], { timeout: 30000 })
        if (!res || res.error) return null
        return numstatZPaths(String(res.value || ''))
      } catch { return null }
    })()
    const eolRealChanged = eolRawList === null ? null : new Set(eolRawList)

    const normalizeGitPath = (p) => p.replace(/\\/g, '/')
    // step1 启动时记录的全量脏文件 = 预存改动（非本次 quick 产生）。审计必须排除它们，
    // 否则脏工作区下预存文件持续留在 git status → 命中 baselineFiles → 误判「覆盖 baseline」
    // → 永远 blocked（--force-baseline 也救不回来，因为 status 判定看 baselineHit 数组）。
    // 前缀匹配：baseline 录入时未跟踪目录会被 git 折叠成 `dir/`（带尾斜杠）token，审计时若该
    // 目录下文件被跟踪则展开成文件级 `dir/file`——精确匹配对不上，故尾斜杠 token 按目录前缀放行。
    const normBaseline = (baselineFiles || []).map(f => normalizeGitPath(f))
    const baselineExact = new Set(normBaseline.filter(f => !f.endsWith('/')))
    const baselineDirs = normBaseline.filter(f => f.endsWith('/'))
    const isBaselineFile = (p) => {
      const f = normalizeGitPath(p)
      return baselineExact.has(f) || baselineDirs.some(d => f.startsWith(d))
    }
    // 他者 active 会话声明索引（坑 foreign-session-declared-false-block，2026-08-23 实证：多 agent
    // 并发时并行会话窗口内改的文件——尤其命中危险清单的（daemon/router.py 之于本仓是 src/run/*、
    // package.json）或 .sillyspec/ 下的——不在本会话 baseline，被算进本会话窗口直接 blocked，
    // 只能 --force-baseline 无差别逃生）。声明即归属的他向版本：他者会话显式声明（--files）的文件
    // 退栈归该会话审计。本会话也声明同一文件（--files 重叠）时不退栈——同文件并发归本会话审计
    // （sameFileHits advisory 管辖）。豁免面 = 他者显式声明，不含他者 baseline 快照（那是「启动时
    // 已脏」非所有权声明，当豁免依据会洗白任何预存脏文件）。
    const ownDeclaredNorm = new Set((allowedFiles || []).map(f => normalizeGitPath(f)))
    const foreignDeclaredIndex = new Map()
    for (const s of Array.isArray(guard.otherSessionsDeclared) ? guard.otherSessionsDeclared : []) {
      if (!s || typeof s !== 'object') continue
      for (const f of Array.isArray(s.files) ? s.files : []) {
        const nf = normalizeGitPath(f)
        if (!nf || ownDeclaredNorm.has(nf)) continue
        if (!foreignDeclaredIndex.has(nf)) foreignDeclaredIndex.set(nf, [])
        if (!foreignDeclaredIndex.get(nf).includes(s.sessionId)) foreignDeclaredIndex.get(nf).push(s.sessionId)
      }
    }
    const findForeignDeclaredOwner = (p) => {
      const f = normalizeGitPath(p)
      if (f.endsWith('/')) {
        // 折叠目录 token（porcelain 把全新未跟踪目录折成 `dir/`）：目录下任一文件被他者声明 →
        // 整目录归他者；但本会话在同目录下有声明时不退栈——目录内混有双方文件，留给各门判定
        // （fail-closed：宁可误拦不可漏放，误拦有 --files 追加声明的明确出口）。
        if ([...ownDeclaredNorm].some(x => x.startsWith(f))) return null
        for (const [nf, owners] of foreignDeclaredIndex) {
          if (nf.startsWith(f)) return owners
        }
        return null
      }
      return foreignDeclaredIndex.get(f) || null
    }
    const DANGEROUS_PATTERNS = QUICK_DANGEROUS_PATTERNS

    for (const entry of currentEntries) {
      // porcelain 两字符状态码（X=暂存区 Y=工作区）不能先 trim：' D'.trim()==='D' 使第二分支恒假、
      // 'DD'/'AD' 等 trim 后不等于 'D' 而漏检——--allow-delete 门对此类删除静默放行（体检 BUG-04）。
      // 用原始两字符判定任一侧为 D 即删除。
      const rawStatus = entry.slice(0, 2)
      const status = rawStatus.trim()
      const file = parsePorcelainPath(entry)   // 已去引号/处理 rename/归一化，修正首行丢首字符
      if (!file) continue

      // 累计暂存计数：所有非 quick 元数据的未提交条目（含下方将被 baseline 跳过的前序残留）。
      // 放在 isBaselineFile 跳过之前，确保 baseline 内文件也计入「累计暂存」。
      if (!isQuickMetadata(file, guard.linkedChanges)) result.stagedTotal++

      // 预存脏文件：step1 baseline 已记录，非本次 quick 产生，跳过审计（含折叠目录前缀匹配）
      if (isBaselineFile(file)) continue

      // 他者 active 会话已声明 → 完全退栈归该会话审计（危险/删除/新增/越界/baseline 全部门跳过），
      // 收进 foreignSessionDeclared 供 printQuickAuditReview 软警告——放行可见可审计不静默
      // （与 linkedChangeLeftovers 同哲学）。stagedTotal 已在上方计数，累计暂存口径不受退栈影响。
      const foreignOwners = findForeignDeclaredOwner(file)
      if (foreignOwners) {
        result.foreignSessionDeclared.push({ file, sessions: foreignOwners })
        continue
      }

      // EOL-only（坑 eol-rewrite-fake-mtime-noise）：tracked 修改但真实内容零变化（仅行尾重写）
      // → 剔出审计归属（changedFiles/各门），归 eolOnlyFiles 软警告。untracked（??）不经此径。
      if (eolRealChanged instanceof Set && status !== '??' && rawStatus[0] !== 'D' && rawStatus[1] !== 'D'
        && !eolRealChanged.has(file)) {
        result.eolOnlyFiles = result.eolOnlyFiles || []
        result.eolOnlyFiles.push(file)
        continue
      }
      result.changedFiles.push(file)
      if (rawStatus[0] === 'D' || rawStatus[1] === 'D') result.deletedFiles.push(file)
      if (status === '??') result.newFiles.push(file)

      // 检查是否命中 baseline protected files
      if (baselineFiles.includes(file)) {
        result.baselineHit.push(file)
      }

      // 检查危险文件（除非 force-baseline）
      if (file.startsWith('.sillyspec/') && !isQuickMetadata(file, guard.linkedChanges) && !forceBaseline) {
        // 关联变更目录遗留放行（坑 linked-change-leftover-false-block，2026-08-22 实证：并发下
        // 关联变更目录里他者/上个 session 的遗留脏文件——审计时不在本会话 baseline（启动后出现）
        // 且 isQuickMetadata 对关联变更目录不豁免 → 落「危险文件」blocked，只能 --force-baseline。
        // quick 无法区分「他者遗留」与「本次偷改」，按用户裁决放行降 warning：完全剔除出本会话
        // 归属（changedFiles/newFiles/deletedFiles 均退栈），不计文件行、不触发危险/新增/越界
        // 三道门，遗留给关联变更自己的流程收尾。非关联的 .sillyspec/ 仍 blocked。
        const linkedDir = (Array.isArray(guard.linkedChanges) ? guard.linkedChanges : [])
          .find(lc => file.startsWith(`.sillyspec/changes/${String(lc).replace(/\\/g, '/')}/`))
        if (linkedDir) {
          result.changedFiles.pop()
          if (status === '??') result.newFiles.pop()
          if (rawStatus[0] === 'D' || rawStatus[1] === 'D') result.deletedFiles.pop()
          result.linkedChangeLeftovers = result.linkedChangeLeftovers || []
          result.linkedChangeLeftovers.push(file)
          continue
        }
        result.reasons.push(`危险文件变更: ${file}`)
      }

      if (DANGEROUS_PATTERNS.some(p => p === file || file.startsWith(p)) && !forceBaseline) {
        result.reasons.push(`危险文件变更: ${file}`)
      }
    }

    // 检查 deleted files（--allow-delete 显式放行：删除是破坏性操作，默认 fail-closed，flag 即知情 opt-in）
    // spec 共享面降级（坑 foreign-spec-churn-fail-closed，2026-09-12 驾驭第十六批①，用户实证
    // 并行会话归档移动 docs/sillyspec + changes/ 被拦只能 --allow-delete）：.sillyspec/ 与 docs/
    // 是多会话共享 spec 面——非本会话声明的删除在此面发生时，归因「并行他者 spec 收尾/归档移动」
    // 降级软警告不阻断（src/test 交付面删除仍 fail-closed——那是本会话可支配域）。
    const isSpecSharedPath = (p) => {
      const n = p.replace(/\\/g, '/')
      return n.startsWith('.sillyspec/') || n.startsWith('docs/')
    }
    if (!allowDelete) {
      const stillBlocked = []
      for (const f of result.deletedFiles) {
        if (isSpecSharedPath(f) && !ownDeclaredNorm.has(f.replace(/\\/g, '/'))) {
          result.foreignSpecChurn = result.foreignSpecChurn || []
          result.foreignSpecChurn.push(f)
          continue
        }
        stillBlocked.push(f)
      }
      // 整栈退（对齐 linkedChangeLeftovers 模式）：归他者的 spec 面删除从 deletedFiles 移除——
      // 下方 status 判定与 --allow-delete 渲染均不再见它（否则 blocked-with-empty-reasons）
      result.deletedFiles = stillBlocked
      for (const f of stillBlocked) {
        result.reasons.push(`删除文件: ${f}`)
      }
    }

    // 检查 baseline hit（除非 force-baseline）
    if (!forceBaseline) {
      for (const f of result.baselineHit) {
        result.reasons.push(`覆盖 baseline 文件: ${f}`)
      }
    }

    // 检查 new files（除非 allow-new）
    if (!allowNew) {
      for (const f of result.newFiles) {
        if (!isQuickMetadata(f, guard.linkedChanges)) {
          // mtime 归因（坑 foreign-spec-churn-fail-closed 配套，用户建议「按 quick 启动后
          // mtime 软判定」）：早于会话启动 = 预存残留（baseline 漏记或并行会话预存，非本
          // 会话窗口新建）——reason 标注供裁决，门语义不变（新增本就 warning 档）。
          let mtimeNote = ''
          try {
            const st = statSync(join(cwd, f))
            const startedAtMs = guard.startedAt ? new Date(guard.startedAt).getTime() : 0
            if (startedAtMs && st.mtimeMs < startedAtMs) {
              mtimeNote = '（mtime 早于会话启动——预存残留/并行预存，非本会话新建；--files 声明归属或忽略）'
            }
          } catch { /* stat 失败无注记 */ }
          result.reasons.push(`新增文件（需 --allow-new）: ${f}${mtimeNote}`)
        }
      }
    }

    // 检查 allowedFiles 范围
    if (allowedFiles.length > 0) {
      for (const f of result.changedFiles) {
        if (!allowedFiles.includes(f) && !isQuickMetadata(f, guard.linkedChanges)) {
          result.reasons.push(`超出 allowedFiles: ${f}`)
        }
      }
    }

    // 判定结果（force-baseline 降级 baselineHit → 非 blocked；allow-new 降级新增文件 → 非 warning；
    // allow-delete 降级删除文件 → 非 blocked。reasons 文案本就受 flag 控制，但原判定直接看数组长度，
    // 致 flag 对 status 失效。）
    if ((!forceBaseline && result.baselineHit.length > 0) || (!allowDelete && result.deletedFiles.length > 0) || result.reasons.some(r => r.startsWith('危险') || r.startsWith('删除'))) {
      result.status = 'blocked'
    } else if ((!allowNew && result.newFiles.some(f => !isQuickMetadata(f, guard.linkedChanges))) || (allowedFiles.length > 0 && result.reasons.some(r => r.startsWith('超出')))) {
      // newFiles 按元数据过滤后判定（坑 quick-metadata-warning-no-reason）：.sillyspec/ 被 git
      // 跟踪的仓库里 quick 新建的 quicklog/*.md 是合法元数据，不过滤会 status=warning 而
      // reasons 为空（reasons 侧已过滤），打印空原因的 WARNING 噪声。
      result.status = 'warning'
    }

    // quicklog 存在性检查（specBase 感知：平台模式 quicklog 写在 specRoot 下，stage.js
    // allocateQuicklogEntry 同源；硬编码 cwd/.sillyspec 会恒误报「目录不存在」抬 warning）
    try {
      const quicklogDir = join(specBase || join(cwd, '.sillyspec'), 'quicklog')
      if (existsSync(quicklogDir)) {
        const qlFiles = readdirSync(quicklogDir).filter(f => f.endsWith('.md'))
        if (qlFiles.length === 0) {
          result.reasons.push('quicklog 目录为空（无任务记录）')
          if (result.status === 'safe') result.status = 'warning'
        }
      } else {
        result.reasons.push('quicklog 目录不存在（agent 未创建任务记录）')
        if (result.status === 'safe') result.status = 'warning'
      }
    } catch {}

    // D-8 文档欠账显性化（advisory）：本次改动含源码文件但不含任何文档文件 → 打标记 warn。
    // quick 是低摩擦通道（不强制文档同步），但欠账要显性化——72% 流量 86% 不动文档是系统性欠账
    // 主通道（doc-consistency-debt D-8）。不阻断不改 status，只 warn + 记 reasons 供 QUICKLOG 追溯。
    const isDocFile = (f) =>
      f.endsWith('.md') || f.endsWith('.yaml') || f.endsWith('.yml') ||
      f.startsWith('docs/') || f.startsWith('.sillyspec/docs/')
    const srcChanged = result.changedFiles.filter(f => !isDocFile(f) && !isQuickMetadata(f, guard.linkedChanges))
    const docChanged = result.changedFiles.filter(isDocFile)
    if (srcChanged.length > 0 && docChanged.length === 0) {
      result.reasons.push(`本次未同步模块文档（${srcChanged.length} 个源码文件改动，无文档文件）`)
      result.docSyncHint = { touchedSource: srcChanged.length, docFiles: [], modules: await matchQuickModules(srcChanged, specBase, projectName) }
    } else if (srcChanged.length > 0 && docChanged.length > 0) {
      result.docSyncHint = { touchedSource: srcChanged.length, docFiles: docChanged }
    }

    // docs check advisory（doc-consistency-debt D-6 后续）：本次改动的 .md 文档跑 file:line
    // 引用校验，失效即 warn + reasons——检测能力落地后欠账只涨不跌的最后一公里。只查本次
    // changedFiles 的文档（归因到本次改动），不扫全仓历史欠账（那是存量问题，quick 不背锅）。
    // 排除删除文件（troubleshooting #9）：删除的 .md 不在盘，runDocsCheck 只会报「文档不存在」
    // 假失效——删除语义归 --allow-delete 管，无引用校验可言（并行会话的删除尤其不该归属本会话）。
    // docs-check 是 IO 面（walkGlob/existsSync），动态 import 隔离；任何异常 fail-open 只跳过。
    const deletedSet = new Set(result.deletedFiles)
    const mdChanged = result.changedFiles.filter((f) => f.endsWith('.md') && !deletedSet.has(f) && !isQuickMetadata(f, guard.linkedChanges))
    if (mdChanged.length > 0) {
      try {
        const { runDocsCheck, readDocsCheckConfig } = await import('../docs-check.js')
        // HUB-06：补传 crossRepoRoots（与 docs gate / index.js docs check 同口径）——
        // 否则 repo:// 跨仓引用在这条链路恒跳过；无 local.yaml 配置时 undefined = 不启用
        let quickCfg = {}
        try { quickCfg = readDocsCheckConfig(cwd) || {} } catch { quickCfg = {} }
        const dc = runDocsCheck({ projectRoot: cwd, docs: mdChanged, crossRepoRoots: quickCfg.crossRepoRoots })
        if (!dc.ok) {
          result.reasons.push(`本次改动文档含 ${dc.invalid.length} 处失效 file:line 引用（sillyspec docs check 可复现）`)
          // invalidRefs 明细（2026-09-11 用户实证：只报计数 N/M 不指名哪处，四轮才定位到一处
          // 预存债——门禁输出直接带 文件:行号，另跑 docs check 复现是逃生不是定位）：封顶 10 条
          result.docsCheckHint = {
            invalid: dc.invalid.length, total: dc.total,
            invalidRefs: dc.invalid.slice(0, 10).map(i => ({ doc: i.doc, docLine: i.docLine, ref: i.ref, reason: String(i.reason || '').slice(0, 120) })),
            invalidTruncated: dc.invalid.length > 10,
          }
          if (result.status === 'safe') result.status = 'warning'
        }
      } catch { /* docs-check 不可用（老版本包等）→ 静默跳过，不阻断 quick */ }
    }

    // task-03: 活文档漂移提示（advisory，不阻断不改 status，docs gate 语义不变）。
    // 方向与上方 docsCheckHint 相反：那是「本次改的文档引用失效吗」，这是「本次改的 src 被活文档
    // 引用吗」——并行会话改 src/ 主入口后 platform-interface-map.md 的 file:line 行号静默失效，
    // gate 事后拦到别人流程上。fail-open：活文档缺失/读失败/校验机器不可用 → 静默跳过（不误报不阻断）。
    // 2026-08-18 精度对齐：原路径级「被引用即提示」在行号锚未真断时误报（实测 advisory 报漂移、
    // docs check 417/417 全过）。升级为复用 runDocsCheck 分层真校验（存在 + 行界 + 关键词窗口），
    // 只报「真失效且指向本次改动文件」的引用；全过 → 零输出（与 docs check 结论同源）。
    // matchLivingDocRefs 留作廉价预过滤：该文档不引用任何本次改动文件时跳过整档真校验（省 IO）。
    const srcChangedFiles = result.changedFiles.filter((f) => f.startsWith('src/') && !deletedSet.has(f))
    if (srcChangedFiles.length > 0) {
      try {
        const { collectDocRefs, runDocsCheck, readDocsCheckConfig } = await import('../docs-check.js')
        // HUB-06：活文档（platform-interface-map.md 等最可能写 repo:// 引用的文档）同样补传
        // crossRepoRoots；配置读一次提到循环外（per-cwd 恒同）
        let livingCfg = {}
        try { livingCfg = readDocsCheckConfig(cwd) || {} } catch { livingCfg = {} }
        const livingDocs = await resolveLivingDocs(cwd)
        const files = []
        const docs = []
        const invalidAll = []
        for (const docRel of livingDocs) {
          let md
          try { md = readFileSync(join(cwd, docRel), 'utf8') } catch { continue } // 活文档缺失/读失败 → 跳过
          const hit = matchLivingDocRefs(srcChangedFiles, collectDocRefs(md))
          if (hit.length === 0) continue
          files.push(...hit)
          docs.push(docRel)
          const r = runDocsCheck({ projectRoot: cwd, docs: [docRel], keywordAssert: true, crossRepoRoots: livingCfg.crossRepoRoots })
          for (const x of r.invalid) invalidAll.push({ ...x, doc: docRel })
        }
        const invalid = matchInvalidRefsToChanged(invalidAll, srcChangedFiles)
        if (invalid.length > 0) {
          const uniqFiles = [...new Set(files)]
          result.docsCheckHint = { ...(result.docsCheckHint || {}), livingDocDrift: { files: uniqFiles, docs, total: srcChangedFiles.length, invalid } }
          result.reasons.push(`活文档引用真失效: ${invalid.length} 处指向本次改动文件的引用校验失败（${docs.join(', ')}）`)
        }
      } catch { /* 校验机器不可用 → 静默跳过 */ }
    }

    // task-02: 同文件并发检测——allowedFile 在 baseline（他者改过）且当前 hash ≠ step1 hash（我也改了）
    // → commit 整文件 pathspec 会夹带他者 hunk，warn 给分离指引（advisory，不阻断，D-002）
    // sameFileHits 提升到本层作用域：下方归属切分要把「baseline 声明文件且我也改了」并入
    // attributedFiles（这类文件先被 isBaselineFile 跳过不进 changedFiles，但确属本会话产物）。
    const sameFileHits = []
    if (allowedFiles.length > 0 && guard.allowedFilesHash) {
      for (const f of allowedFiles) {
        if (isBaselineFile(f) && guard.allowedFilesHash[f] !== undefined) {
          try {
            const cur = createHash('sha256').update(readFileSync(join(cwd, f))).digest('hex')
            if (cur !== guard.allowedFilesHash[f]) sameFileHits.push(f)
          } catch {} // 文件读失败（删除等）跳过
        }
      }
      if (sameFileHits.length > 0) {
        result.reasons.push(`同文件并发: ${sameFileHits.length} 个 allowedFile 含他者+你的改动（${sameFileHits.join(', ')}）`)
        console.warn(`\n⚠️ 同文件并发（${sameFileHits.length} 个 allowedFile 含他者改动+你的改动，commit 整文件会夹带他者 hunk）：`)
        for (const f of sameFileHits) {
          console.warn(`   - ${f}`)
          console.warn(`     分离：git add -p ${f}（交互选你的 hunk）或 git diff ${f} > mine.patch（编辑留你的）+ git apply --cached mine.patch`)
        }
        // 宽严差异明示（坑 concurrent-policy-inconsistency，2026-08-22 实证：quick 同文件并发只
        // warn 不阻断、plan 阶段同 Wave 同文件却硬拦——两阶段宽严不一致易误判边界）。差异是设计
        // 使然：quick 是轻量流程无子代理并行，同文件并发最坏后果是 commit 夹带他者 hunk（git 可
        // 分离，提示分离命令即可）；plan 的同 Wave 同文件会让 execute 的并行子代理互相覆盖（不可
        // 自动恢复），必须设计期硬拦。
        console.warn(`   ℹ️ 边界说明：quick 对同文件并发只提示不阻断（最坏后果=commit 夹带他者 hunk，git 可分离）；`)
        console.warn(`      plan 阶段同 Wave 同文件是硬错误（execute 并行子代理会互相覆盖，不可自动恢复）——两阶段宽严不同是设计使然，勿以 quick 的宽松推断 plan 的边界。`)
      }
    }

    // 归属切分（2026-08-18 误归属修复，ql-20260818-003 实证）：窗口 diff（changedFiles）在多 agent
    // 并发仓库分不清「本会话改」与「他者窗口内改」，他者文件会污染 QUICKLOG「文件：」行。声明即归属：
    // allowedFiles 非空时 attributedFiles = 窗口∩声明 ∪ sameFileHits（同文件并发 = 我也改了），
    // undeclaredFiles = 窗口−声明（他者或漏声明，供「审计：」行落盘追溯——不静默丢，防漏声明时
    // 真实改动被挤走无痕）。未声明会话无归属信息不猜，维持全量口径（attributed = changed）。
    const declaredNorm = new Set(allowedFiles.map(f => normalizeGitPath(f)))
    if (declaredNorm.size > 0) {
      const own = result.changedFiles.filter(f => declaredNorm.has(normalizeGitPath(f)))
      for (const f of sameFileHits) if (!own.includes(f)) own.push(f)
      result.attributedFiles = own
      result.undeclaredFiles = result.changedFiles.filter(f => !declaredNorm.has(normalizeGitPath(f)))
      // 软归属（2026-09-10 用户反馈）：未声明测试文件 stem 对上声明 stem → softTestFiles（收尾
      // 补入文件行带「软归属」括注 + 审计行单列 🔍，与 ⚖️ 真未知区分，错认可追溯剔除）。
      result.softTestFiles = matchSameModuleTestFiles(allowedFiles, result.undeclaredFiles)
    } else {
      result.attributedFiles = result.changedFiles
      result.undeclaredFiles = []
      result.softTestFiles = []
    }

    // ── 分级门禁画像（FR-03，2026-09-14-quick-exit-tiered-gates task-02）：照 docSyncHint 先例
    // 挂 review.gateProfile（audit result 即 printQuickAuditReview 的 review / progress.lastQuickReview
    // / scope-audit 重放的 audit），全部 advisory——不改 status 三态 / reasons / exit code（D-003），
    // fail-open：任何异常只跳过（内层 try/catch，绝不落外层 catch 的 warning 语义）。
    // 输入纪律：
    //   - changedFiles = 本函数已算的 git 事实窗口（非 --files 自声明）；先经 isQuicklogFileLineNoise
    //     滤会话簿记（quicklog/.runtime/_module-map 等）但保留模块卡与 changelog sidecar——模块卡恰是
    //     L2 docClaim 的认领对象，用 isQuickMetadata 会把 claimed 判死成 missing（记录面谓词分叉）；
    //   - moduleIndex 复用 matchQuickModules 同源加载（loadQuickModuleIndex，单点）；
    //   - 阈值经 resolveGateThresholds 合并 local.yaml quick-gate 段覆写（读取走 readLocalYamlRaw +
    //     js-yaml 动态 import，与 resolveLivingDocs 同款链路；未配置/坏 YAML → 纯默认，D-009）；
    //   - noDocs/fileNotes 由 options 透传（--no-docs 豁免 / --file-notes 覆盖率）。
    // 不加 git 子进程（约束：画像纯字符串运算，R-04）；未声明脏文件维持上方归属分流不并入
    // docClaim 判定（D-005）——级判（span/files/risk）仍用 git 事实全窗口（防 37.1% 未声明面
    // 漏判级），docClaim 单独用归属口径重算覆盖（他者窗口内改模块卡不得伪造成「已认领」）。
    try {
      let thresholds = null
      const rawLocalYaml = readLocalYamlRaw(cwd)
      if (rawLocalYaml) {
        try {
          const mod = await import('js-yaml')
          const yamlLoad = mod.load || mod.default?.load
          const cfg = yamlLoad(rawLocalYaml)
          if (cfg && typeof cfg === 'object') thresholds = resolveGateThresholds(cfg)
        } catch { /* 坏 YAML → 纯默认阈值 */ }
      }
      const gateFiles = result.changedFiles.filter(f => !isQuicklogFileLineNoise(f, guard.linkedChanges))
      // span 声明面装载（2026-09-19-span-risk-pattern-migration task-03）：与 loadQuickModuleIndex 同
      // specBase/projectName 上下文（_module-map.yaml 顶层 span_risk 段）→ gateOpts.riskTable；
      // 无声明项目 → 空表（riskTable 已默认 []，此处显式装载与其他声明面入参同风格，D-003）
      const riskTable = loadSpanRiskPatterns({ specBase, project: projectName })
      const gateOpts = {
        ...(thresholds ? { thresholds } : {}),
        ...(noDocs ? { noDocs: true } : {}),
        ...(Array.isArray(fileNotes) && fileNotes.length > 0 ? { fileNotes } : {}),
        riskTable,
      }
      const moduleIndex = await loadQuickModuleIndex(specBase, projectName)
      result.gateProfile = computeGateProfile(gateFiles, moduleIndex, gateOpts)
      if (result.undeclaredFiles.length > 0) {
        const undeclaredNorm = new Set(result.undeclaredFiles.map(f => String(f).replace(/\\/g, '/')))
        const attrGateFiles = gateFiles.filter(f => !undeclaredNorm.has(String(f).replace(/\\/g, '/')))
        result.gateProfile.checks.docClaim = computeGateProfile(attrGateFiles, moduleIndex, gateOpts).checks.docClaim
      }
      // ── FR 写面腐烂 suspect 遥测（钩子 #1，L3 裁决数据，advisory 零阻断）──
      // quick 永不归档 → FR 索引对 quick 改动无感知（L1 显式划出覆盖面），改掉 FR 覆盖行为后
      // 条目仍标 active——账本从 quick 路径腐烂且今天完全不可见。此钩子把它量出来：changedFiles
      // 经 moduleIndex 路径匹配得触达域（与 computeGateProfile 同 join），域内有 active FR 即记
      // fr-rot-suspect 事件+一行 warn（只提醒不阻断——看得见约束≠声明取代，L3 才有裁决权）。
      // 盲区预登（评审要求）：①unmapped 文件静默漏 join（新路径未录 map 即无信号）②map 文件
      // 清单自身漂移——**无信号 ≠ 无腐烂**。fail-open：异常跳过不碰审计结论。
      try {
        const { readActiveFrDigest } = await import('../fr-index.js')
        const { appendKnowledgeHit } = await import('../knowledge-hits.js')
        const gateFilesNorm = gateFiles.map(f => String(f).replace(/\\/g, '/'))
        const touchedDomains = new Set()
        for (const [modId, mod] of Object.entries(moduleIndex || {})) {
          const prefixes = [...(mod && Array.isArray(mod.paths) ? mod.paths : []), ...(mod && Array.isArray(mod.core_files) ? mod.core_files : [])]
          for (const raw of prefixes) {
            const p = String(raw).replace(/\\/g, '/').replace(/\/+$/, '')
            if (p && gateFilesNorm.some(f => f === p || f.startsWith(p + '/'))) { touchedDomains.add(modId); break }
          }
        }
        if (touchedDomains.size > 0) {
          const frs = readActiveFrDigest(join(specBase, 'knowledge'), [...touchedDomains])
          if (frs.length > 0) {
            appendKnowledgeHit(join(specBase, '.runtime'), {
              type: 'fr-rot-suspect', change: guard.changeName || null,
              domains: [...touchedDomains], count: frs.length, source: 'quick-done',
            })
            // 持久打标已拆（2026-09-29-rot-retire-inject-cap：371 条零消费实证）——
            // 遥测 + 当场 warn 即止，不留账。fail-open 同块。
            console.warn(`⚠️ [FR 腐烂 suspect·advisory] 本次 quick 触达 ${[...touchedDomains].join('、')} 域的 ${frs.length} 条 active FR——quick 不走归档，若改动影响这些行为，索引不会自动 supersede（L3 声明义务；盲区：unmapped 文件/map 漂移不报警）`)
          }
        }
      } catch { /* fail-open：遥测异常不影响审计 */ }
    } catch { /* 画像 fail-open：异常只跳过（gateProfile 保持 null，D-003 不碰 status） */ }

    // --confirm 模式：展示 diff 并等待确认
    if (isConfirm && (result.status === 'warning' || result.status === 'blocked')) {
      console.log(`\n📋 quick 变更概览：`)
      console.log(`   新增: ${result.newFiles.length}, 修改: ${result.changedFiles.length - result.newFiles.length - result.deletedFiles.length}, 删除: ${result.deletedFiles.length}`)
      if (result.changedFiles.length > 0) {
        console.log(`\n   变更文件：`)
        for (const f of result.changedFiles) {
          const isBaseline = baselineFiles.includes(f)
          const isDangerous = DANGEROUS_PATTERNS.some(p => f.includes(p))
          const marker = isBaseline ? '🔴' : isDangerous ? '⚠️' : '  '
          console.log(`   ${marker} ${f}`)
        }
      }
      console.log(`\n   状态: ${result.status.toUpperCase()}`)
      if (result.reasons.length > 0) {
        console.log(`   原因:`)
        for (const r of result.reasons) {
          console.log(`     - ${r}`)
        }
      }
      if (result.deletedFiles.length > 0) {
        if (guard.allowDelete) {
          console.log(`\n   ℹ️ 已确认删除文件 ${result.deletedFiles.length} 个（--allow-delete 显式解锁）：${result.deletedFiles.join(', ')}`)
        } else {
          console.log(`\n   ⛔ 本次含删除文件 ${result.deletedFiles.length} 个——删除是破坏性操作默认 fail-closed，确认删除请带 --allow-delete 显式解锁：`)
          console.log(`     sillyspec run quick --done --allow-delete --change <id> --output "..."`)
          console.log(`     （--force-baseline / --allow-new 不能解锁删除；不确认请 git restore 撤回删除后再 --done，或走完整流程 execute 由 review 把关）`)
        }
      } else {
        console.log(`\n   如确认接受这些变更，重新运行 --done 时带上对应 flag 即可解锁：`)
        console.log(`     sillyspec run quick --done --force-baseline --allow-new --change <id> --output "..."`)
        console.log(`     （--force-baseline 覆盖受保护/危险文件如 src/run.js；--allow-new 允许新增文件；--allow-delete 允许删除文件）`)
        console.log(`   或在首个 sillyspec run quick 启动（step 1）时就声明这些 flag，持久化进 guard。`)
      }
    }
  } catch (e) {
    result.reasons.push(`审计失败: ${e.message}`)
    result.status = 'warning'
  }

  return result
}

// ── Step 处理辅助（W6 Step7a 从 run.js 搬入：getStageSteps/formatWaitOptions 被 run.js + complete.js 共用）──
/**
 * 格式化 waitOptions 为人类可读字符串
 */
export function formatWaitOptions(raw) {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed.join(', ')
    return raw
  } catch {
    return raw
  }
}


/**
 * 进程级 MultiRepoContext 缓存（D-013 G2：execute 启动构造一次，贯穿 execute/apply/verify 不重建）。
 *
 * key = `${cwd} ${changeName}`（cwd 隔离防多仓并发串扰；changeName 隔离防同进程多 change 切换串扰）。
 * 跨 CLI 命令（execute vs apply vs verify 各是独立进程）各自构造——design §7.2 G2 明确 apply/verify
 * 「复用 execute 实例，**或**从 review.json.repo + local.yaml repos 反推」，进程级缓存指同一 CLI 命令内复用。
 *
 * 失效语义：ctx 是纯内存对象（task-01 不持久化），进程结束自动释放。无需手动清理。
 * 缓存命中场景：execute 单次 --done 内 getStageSteps（派发）+ completeStageGates（gate）+ 阶段完成
 * 收尾多次取同一 ctx；apply/verify 同理。fail-closed 抛错不缓存（下次重试重新构造）。
 */
const _multiRepoCtxCache = new Map()

/**
 * 读 local.yaml 原始文本（best-effort，不存在/读失败返 ''）。
 * 与 sync.js readLocalYamlRaw 同风格，但本模块不引 sync.js（避免循环依赖 + sync.js 非 export）。
 * local.yaml 路径 = `<cwd>/.sillyspec/local.yaml`（与 sync.js/config-schema.js 一致）。
 * @param {string} cwd
 * @returns {string}
 */
function readLocalYamlRaw(cwd) {
  const p = join(cwd, '.sillyspec', 'local.yaml')
  if (!existsSync(p)) return ''
  try {
    return readFileSync(p, 'utf8')
  } catch {
    return ''
  }
}

/**
 * 读 stage.burst 开关（2026-09-22-stage-burst-fold D-001/D-007，FR-01/FR-04）：local.yaml
 * `stage.burst === true` 开启旧流程阶段折叠（burst）；env SILLYSPEC_STAGE_BURST=0 强制关 /
 * =1 强制开（优先于配置，逃生阀）；**缺省 OFF**——读失败/坏 YAML/解析异常一律 false
 * （fail-safe，burst 缺省不翻是 D-001 边界：全量测试面零迁移）。读取走本模块 readLocalYamlRaw
 * + js-yaml 动态 import（resolveLivingDocs 同款范式，绕开 parseSimpleYaml 缩进坑——known-issues
 * 实证）。锚定 cwd 而非 specBase：burst 是仓库本地开发偏好，不随平台/worktree specRoot 漂移。
 * @param {string} cwd 仓库根（local.yaml 在 <cwd>/.sillyspec/local.yaml）
 * @returns {Promise<boolean>}
 */
export async function readStageBurst(cwd) {
  const env = process.env.SILLYSPEC_STAGE_BURST
  if (env === '0') return false
  if (env === '1') return true
  const raw = readLocalYamlRaw(cwd)
  if (!raw) return false
  try {
    const mod = await import('js-yaml')
    const yamlLoad = mod.load || mod.default?.load
    const doc = yamlLoad(raw)
    const stage = doc && typeof doc === 'object' ? doc.stage : null
    return stage && typeof stage === 'object' ? stage.burst === true : false
  } catch { /* 坏 YAML / js-yaml 不可用 → 缺省 OFF */ }
  return false
}

/**
 * burst 作用域白名单（D-006）：三主阶段。quick 排除（末步四字段硬契约与 P0-2 事实合成不兼容，
 * complete.js:224 已把 quick 列为合成豁免）；archive 任务书明确不动（--init --draft 与
 * 就绪度已压到 1-2 次调用）；辅助阶段（scan/doctor/explore）不在本轮验收面。渲染侧（stage.js
 * renderStageBurst 门）与完成侧（command.js --done 分发门）共用本单一事实源。
 * verify 已退役（2026-11-26-verify-stage-retire；本清单随 2026-11-29-verify-retire-residual-sweep
 * 去除幽灵条目，与 MAIN_FLOW_ORDER 四阶段同口径）。
 */
export const STAGE_BURST_STAGES = ['brainstorm', 'plan', 'execute', 'archive']

/**
 * 阶段墙档位（R16 减负批次 A 相位，2026-09-24）：advisory（缺省——阶段完成时提示可 handoff
 * 换会话，不阻断）| hard（同会话刚收口前驱阶段后硬续墙后阶段 → run <stage> 拒启动，
 * --same-session 逃生口）。墙后阶段 = STAGE_WALL_STAGES（execute——上下文最贵一段，
 * R15 实测 execute 均轮 263K，断崖拆会话后回落 120-170K；verify 已退役，2026-11-29 残留清扫
 * 去除该条目）。env SILLYSPEC_STAGE_WALL 强制。
 */
export async function readStageWall(cwd) {
  const env = process.env.SILLYSPEC_STAGE_WALL
  if (env === 'hard') return 'hard'
  if (env === 'advisory') return 'advisory'
  const raw = readLocalYamlRaw(cwd)
  if (!raw) return 'advisory'
  try {
    const mod = await import('js-yaml')
    const yamlLoad = mod.load || mod.default?.load
    const doc = yamlLoad(raw)
    const stage = doc && typeof doc === 'object' ? doc.stage : null
    return stage && typeof stage === 'object' && stage.wall === 'hard' ? 'hard' : 'advisory'
  } catch { /* 坏 YAML / js-yaml 不可用 → 缺省 advisory */ }
  return 'advisory'
}

/** 墙后阶段（runStage 入口 hard 门的作用面；stage-session ledger 判定「同会话刚收口前驱」） */
export const STAGE_WALL_STAGES = ['execute']
/** 墙后阶段的直接前驱（execute←plan；verify 已退役无条目） */
export const STAGE_WALL_PREDECESSOR = { execute: 'plan' }

/**
 * 阶段墙拦截判定（纯函数，R16-b 实证修正 2026-09-25）：
 * SILLYSPEC_SESSION_ID 是**变更所有权标识**（handoff 协议要求新会话保持不变）——它相同
 * 不能当「同会话硬续」的证据。真切割的充分信号 = 前驱收口（ledger.at）之后执行过
 * `sillyspec handoff`（ledger.handoffAt 更新）：交接块生成动作即切割凭证。墙只拦
 * 「前驱刚收口、无更新 handoff、目标阶段首次进入」一种形态。
 * @param {object} p
 * @param {object|null} p.ledger        - stage-session ledger（缺 → 放行 fail-open）
 * @param {string} p.curSession         - 当前 SILLYSPEC_SESSION_ID（空 → 放行）
 * @param {string} p.stageName          - 目标阶段（须 ∈ STAGE_WALL_STAGES）
 * @param {boolean} p.stageHasData      - 目标阶段已有进度（reopen/复跑重入 → 放行）
 * @returns {boolean} true=拦截（runStage 应 exit 1 并指引 handoff）
 */
export function isStageWallBlocked({ ledger, curSession, stageName, stageHasData }) {
  if (!STAGE_WALL_STAGES.includes(stageName)) return false
  if (!ledger || typeof ledger !== 'object') return false
  if (!curSession || ledger.sessionId !== curSession) return false
  if (ledger.lastStage !== STAGE_WALL_PREDECESSOR[stageName]) return false
  if (stageHasData) return false
  if (ledger.handoffAt && (!ledger.at || String(ledger.handoffAt) > String(ledger.at))) return false
  return true
}

/**
 * 从 plan.md 内容聚合所有 task 卡片声明的 repo:（去重，含 'main' 隐式）。
 *
 * design §5.4 execute 启动段 + §7.2：扫 plan.md 所有 task 卡片 frontmatter，用 parseRepo 解析
 * repo: 字段（缺省='main'），去重后返回数组。'main' 永远隐式在列（主仓 task 不写 repo: 也算主仓）。
 *
 * 聚合策略：plan.md 由 plan 阶段生成，task 卡片 frontmatter 形如 `---\nrepo: sillyspec\n...\n---`
 * （与 task-NN.md 同源）。本函数全局匹配所有 frontmatter 块（`/^---\n([\s\S]*?)\n---/mg`），
 * 每块重新拼成完整 frontmatter 喂 parseRepo（parseRepo 内部 `^---\n...\n---` 锚开头）。
 *
 * @param {string} planContent
 * @returns {string[]} 去重后的 repo 数组（至少含 'main'）
 */
export function aggregateDeclaredRepos(planContent) {
  const seen = new Set(['main']) // main 永远隐式
  if (!planContent) return ['main']
  // 全局匹配所有 frontmatter 块（m 标志让 ^ 匹配每行行首，但此处 ^--- 要求行首 ---，
  // 配合 [\s\S]*? 非贪婪到下一个 ---）。每块重新拼完整 frontmatter 喂 parseRepo。
  const fmRegex = /^---\r?\n([\s\S]*?)\r?\n---/gm
  let match
  while ((match = fmRegex.exec(planContent)) !== null) {
    const fmBody = match[1]
    // 重新拼成 parseRepo 期望的完整 frontmatter（---\n<body>\n---）
    const repo = parseRepo(`---\n${fmBody}\n---`)
    if (repo && !seen.has(repo)) seen.add(repo)
  }
  return Array.from(seen)
}

/**
 * 坑7 补扫：读 tasks/task-NN.md 独立卡片，拼成可被 aggregateDeclaredRepos 的 frontmatter
 * 正则识别的文本（每张卡内容原样拼接，卡内容自带的 ---\n…\n--- frontmatter 会被同一正则命中）。
 *
 * plan 阶段标准产出形态是 plan.md 内联卡片块 + tasks/ 独立卡片双写，但实际执行中 plan.md
 * 可能只留 checkbox 行（卡片全在 tasks/）——此时 plan.md 聚合不到跨仓 repo，跨仓 review
 * 误报伪造。本函数读 tasks/ 目录兜底，任一文件读失败跳过（fail-open，兜底源不引入新阻断）。
 *
 * @param {string} specDir - spec 根（change 目录的父级）
 * @param {string} changeName
 * @returns {string} 拼接文本（无 tasks/ 或全空 → ''，plan.md 原行为零回归）
 */
function collectTaskCardReposFallback(specDir, changeName) {
  const tasksDir = join(specDir, 'changes', changeName, 'tasks')
  if (!existsSync(tasksDir)) return ''
  let merged = ''
  for (const f of readdirSync(tasksDir)) {
    if (!/^task-\d+\.md$/i.test(f)) continue
    const p = join(tasksDir, f)
    // CRLF 卡片：\r?\n 容差在 aggregateDeclaredRepos 正则里，这里只管拼接不归一
    try {
      merged += '\n' + readFileSync(p, 'utf8') + '\n'
    } catch {
      // 单文件读失败跳过——兜底源缺失不该阻断主聚合
    }
  }
  return merged
}

/**
 * 构造或取进程级 MultiRepoContext 单例（D-013 G2）。
 *
 * design §5.4 execute 启动段 + §7.2 G2 + 决策 D-001/D-013：
 *   - 读 local.yaml repos: 段（parseRepoRegistry）→ repoRegistry Map（main 隐式不注册）
 *   - 扫 plan.md 所有 task 卡片 repo:（aggregateDeclaredRepos）→ declaredRepos（含 'main'）
 *   - 构造 MultiRepoContext（约束② fail-closed：未注册 repo / 跨仓 git 不可用抛错阻断）
 *   - 按 `${cwd} ${changeName}` 缓存，同进程同 change 复用
 *
 * **单仓退化**（design §7.2 「main 隐式为 cwd 不用注册」）：local.yaml 无 repos: 段 + 单仓 change
 * （declaredRepos=['main']）→ repoRegistry=空 Map，MultiRepoContext 退化为 {main:{...}} 单值 map，
 * hasCrossRepo()=false，所有 ctx 透传点缺省行为零回归（task-01/04/05/06/07/08 各模块 ctx=null 等价）。
 *
 * **跨仓 fail-closed**（约束② D-007）：declaredRepos 含 local.yaml 未注册的 repo key，或跨仓仓
 * git rev-parse 失败 → MultiRepoContext 构造抛错，本函数**不缓存**该错误，原样上抛阻断 execute 启动。
 *
 * 缓存语义：命中返回已构造实例；未命中且构造成功则缓存后返回；构造失败不缓存（下次重试重新构造）。
 *
 * @param {Object} opts
 * @param {string} opts.cwd - 主仓 cwd
 * @param {string} opts.changeName - 当前 change 名
 * @param {Object} [opts.platformOpts] - 平台选项（specRoot 等，透传给 MultiRepoContext 预留）
 * @param {boolean} [opts.noCache=false] - 跳过缓存（测试 / 显式重建场景）
 * @returns {MultiRepoContext|null} changeName/cwd 缺失或无 plan.md 时返回 null（单仓退化，调用方按 ctx=null 处理）
 * @throws {Error} MultiRepoContext 构造 fail-closed（约束②未注册/跨仓git不可用）
 */
export async function getOrCreateMultiRepoContext({ cwd, changeName, platformOpts = {}, noCache = false } = {}) {
  if (!cwd || !changeName) return null
  const cacheKey = `${cwd} ${changeName}`
  if (!noCache && _multiRepoCtxCache.has(cacheKey)) {
    return _multiRepoCtxCache.get(cacheKey)
  }

  // 读 plan.md（execute 启动入口的 change 目录），无 plan.md → 无法聚合 declaredRepos → 退化 null
  const specDir = platformOpts?.specRoot || resolveSpecDir(cwd)
  const planFile = join(specDir, 'changes', changeName, 'plan.md')
  let planContent = ''
  if (existsSync(planFile)) {
    try {
      planContent = readFileSync(planFile, 'utf8')
    } catch {
      planContent = ''
    }
  }
  if (!planContent) {
    // 无 plan.md（plan 未完成 / brainstorm 阶段 / quick 等场景）→ 无 task 卡片可扫，
    // 不构造 ctx（返 null 退化单仓）。跨仓 task 必须 plan.md 落地后才进 execute，此处安全。
    return null
  }

  // 聚合 declaredRepos（扫 plan.md task 卡片 repo:）+ 读 local.yaml repos: 段
  // 坑7 兼扫 tasks/task-NN.md：plan 阶段把卡片写到 tasks/、plan.md 只留 checkbox 行时，
  // plan.md 内联 frontmatter 聚合不到跨仓 repo → ctx 不含跨仓 entry → 跨仓 review 退回主仓
  // gitDir 校验，误报「base 不是真实 commit — 疑似伪造」（真实 commit 在跨仓仓可达）。
  // 两源并入同一聚合：plan.md 内联块（原行为，零回归）+ tasks/ 独立卡片（坑7 补扫）。
  const declaredRepos = aggregateDeclaredRepos(
    planContent + collectTaskCardReposFallback(specDir, changeName)
  )
  const repoRegistry = parseRepoRegistry(readLocalYamlRaw(cwd))

  // 构造 WorktreeManager（主仓 meta 读取；与 getStageSteps 同源范式）
  let worktreeManager
  try {
    const { WorktreeManager } = await import('../worktree.js')
    worktreeManager = new WorktreeManager({ cwd })
  } catch {
    // WorktreeManager 不可用 → 退化为最小桩（in-place-fallback 兜底 cwd）
    worktreeManager = { getMeta: () => null }
  }

  const ctx = new MultiRepoContext({
    cwd,
    changeName,
    platformOpts,
    declaredRepos,
    repoRegistry,
    worktreeManager,
  })

  if (!noCache) {
    _multiRepoCtxCache.set(cacheKey, ctx)
  }
  return ctx
}

/**
 * 清除进程级 MultiRepoContext 缓存（测试隔离用）。生产代码不需手动清。
 * @param {string} [cwd]
 * @param {string} [changeName]
 */
export function _clearMultiRepoCtxCache(cwd, changeName) {
  if (cwd && changeName) {
    _multiRepoCtxCache.delete(`${cwd} ${changeName}`)
  } else {
    _multiRepoCtxCache.clear()
  }
}


/**
 * 退役自动道步骤表形态判定（2026-10-14-brainstorm-auto-retire）：brainstorm 4 步 auto 表
 *（首名「进度确认与上下文加载」——与主模式首步「进度确认」字面可区分）。检测到时调用方必须
 * 报退役指引并退出：防止 ensureStageSteps 把 auto 表判「漂移」静默重种清零存量进度。
 * --reset/--reopen 走 resetStage 内联重种（不经此判定）——即指引中的恢复出路。
 */
export function isRetiredAutoBrainstormTable(steps) {
  return Array.isArray(steps) && steps.length === 4
    && steps[0]?.name === '进度确认与上下文加载'
}

/** 退役拒绝文案（单一真相源：ensureStageSteps / getStageStepsAutoAware / ensureAutoStage 三入口共用）。 */
export function printRetiredAutoBrainstormRefusal(changeName) {
  console.error(`⛔ 该变更的 brainstorm 步骤表来自已退役的自动道（4 步 auto 表，brainstorm-auto 已于 2026-10-14 删除——其设计产物流程无原型分级/真码口径，且双轨步骤表机制易互踩）。`)
  console.error(`   处置：① sillyspec run brainstorm --change ${changeName || '<变更名>'} --reset（重种主模式 8 步表从头开始——brainstorm 尚未收口时适用）② sillyspec doctor（诊断后处置）。`)
  console.error(`   进度未被修改（拒绝不写盘，不静默重种）。`)
}


/**
 * 获取阶段的步骤定义（execute 需要动态构建）
 */
export async function getStageSteps(stageName, cwd, progress, specDir = null) {
  if (stageName === 'execute') {
    const changeDir = resolveChangeDir(cwd, progress, specDir)
    let planFile = null
    let worktreePath = null
    let changeName = null
    if (changeDir) {
      const p = join(changeDir, 'plan.md')
      if (existsSync(p)) planFile = p
      changeName = basename(changeDir)
      // 自动检测 worktree 路径，注入 Wave prompt 的 workdir 指令
      // 修复：之前未传 worktreePath 给 buildExecuteSteps，导致 Wave prompt 缺失工作目录指令，
      // 子代理可能把文件写到主工作区而非 worktree 内，破坏隔离。
      try {
        const { WorktreeManager } = await import('../worktree.js')
        const wm = new WorktreeManager({ cwd })
        const meta = wm.getMeta(changeName)
        if (meta?.worktreePath && existsSync(meta.worktreePath)) {
          worktreePath = meta.worktreePath
        }
      } catch {
        // 无 worktree meta 不阻断——可能是首次启动或 in-place 模式
      }
    }
    // W3 task-09：execute 启动入口构造 MultiRepoContext 单例（D-013 G2），贯穿 execute/apply/verify。
    // 单仓 change（无 repo: / 无 local.yaml repos 段）→ ctx=null 退化单仓零回归（task-08 buildExecuteSteps 缺省 null）。
    // 跨仓 change 缺注册 / 跨仓 git 不可用 → getOrCreateMultiRepoContext 抛错阻断 execute 启动（约束②）。
    let ctx = null
    if (changeName) {
      try {
        ctx = await getOrCreateMultiRepoContext({ cwd, changeName, platformOpts: specDir ? { specRoot: specDir } : {} })
      } catch (e) {
        // fail-closed 阻断：execute 启动期 ctx 构造失败（未注册 repo / 跨仓 git 不可用），
        // 抛错让上层 runCommand 把错误返回给 Agent（不降级单仓跑——跨仓 apply 走错仓=数据所有权事故）。
        throw new Error(`execute 启动失败：跨仓 MultiRepoContext 构造失败（${e.message}）`)
      }
    }
    return buildExecuteSteps(planFile, { worktreePath, ctx })
  }
  if (stageName === 'plan') {
    const changeDir = resolveChangeDir(cwd, progress, specDir)
    return buildPlanSteps(changeDir)
  }
  if (stageName === 'scan') {
    // quick 档感知（坑 scan-quick-profile-step-mismatch）：scan 的 scanProfile 在首进程
    // runStage 里算出并持久化（stageData.scanProfile），quick 档把 11 步注册表裁成 3 步。
    // 此处恒返回注册表会让后续进程 ensureStageSteps 见 3 vs 11 触发漂移重播种（quick 已完成
    // 步丢失、从未执行的注册表步骤被 --done），同进程 outputStep 也用错位 defSteps 渲染。
    // quick 档 → 与 applyScanProfileSteps 同源返回 3 步表；standard/deep 与注册表同长度零影响。
    if (progress?.stages?.scan?.scanProfile?.mode === 'quick') {
      const { buildQuickScanSteps } = await import('./scan-profile.js')
      return buildQuickScanSteps()
    }
  }
  // 动态取注册表（断环点，见文件头 import 区注释）：首次求值时机后移到调用点，
  // 此处到达时 stages/index.js 及其全部阶段定义必已完成初始化
  const { stageRegistry } = await import('../stages/index.js')
  const def = stageRegistry[stageName]
  return def ? def.steps : null
}


/**
 * 平台模式产物双写镜像（坑 platform-init-artifact-daemon-dir-only，2026-09-10 驾驭小结
 * 第三批②，用户两次实锤）：agent 在平台接管项目（pointer 存在）本地跑 design-init /
 * verify-probes --init 时，spec 根解析为 hub/daemon specs 同步目录——产物只落镜像根，
 * 主仓 changeDir 要等 spec-sync 回程才可见（同步失败即失联）。双写：镜像根照写（平台
 * 权威数据面不动），同时把内容镜像到 cwd 本地主仓 changes/<change>/<file>——本地即时
 * 可见可核对，不再单点依赖 spec-sync 兜底。
 * 跳过条件（任一）：非平台模式（platformBase 空）/ 显式 --spec-dir（daemon 上下文——
 * cwd 不是主仓，镜像会写错地方）/ 本地主仓 changeDir 不存在（不凭空建目录）/ 镜像与
 * 本地同路径（本地模式正常态）。
 * @param {{ cwd: string, changeName: string, file: string, content: string,
 *   platformBase: string|null, specDirExplicit?: boolean|string }} opts
 * @returns {string|null} 镜像落盘路径（跳过返回 null）
 */
export function mirrorPlatformArtifactToMainRepo({ cwd, changeName, file, content, platformBase, specDirExplicit = false, ensureParentDir = false }) {
  if (!platformBase || specDirExplicit) return null
  const localPath = join(cwd, '.sillyspec', 'changes', changeName, file)
  const mirrorPath = join(platformBase, 'changes', changeName, file)
  if (resolve(localPath) === resolve(mirrorPath)) return null
  if (!existsSync(dirname(localPath))) {
    // ensureParentDir（taskcard 等子目录产物用，2026-09-10 驾驭小结第六批①）：本地 changeDir
    // 在而子目录（tasks/）未建时建子目录——守卫仍在 changeDir 层（不凭空建变更目录）。
    if (!ensureParentDir || !existsSync(dirname(dirname(localPath)))) return null
    try { mkdirSync(dirname(localPath), { recursive: true }) } catch { return null }
  }
  try {
    writeFileSync(localPath, content)
    console.log(`📎 平台模式产物已双写镜像主仓: ${localPath}（不再单点依赖 spec-sync 回程）`)
    return localPath
  } catch (e) {
    console.warn(`⚠️ 平台产物镜像主仓失败（不阻断，仍以 ${mirrorPath} 为权威）: ${e && e.message ? e.message : e}`)
    return null
  }
}
