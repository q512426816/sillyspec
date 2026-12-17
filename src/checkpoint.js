/**
 * checkpoint.js — 任务级影子提交存档（tick 即快照，2026-10-28-shadow-checkpoint）
 *
 * 定位：断点恢复从「进度级」（tasks.md 记做到哪）升级到「内容级」（工作区长什么样）——
 * task tick 成功翻格后落一个 git 影子提交到 refs/sillyspec/checkpoints/<change>，agent
 * 跑歪/改崩时 git restore --source 一键读档。git 对象库本身是内容寻址存储：增量成本=
 * 只哈希变化文件，相同内容全局一份——零新依赖即得 CAS 快照性质。
 *
 * 机制（多 agent 共享仓安全是第一约束）：
 *   - 临时索引 GIT_INDEX_FILE=.git/sillyspec-cp-index-<session>（会话隔离）——read-tree HEAD
 *     起底 → add -A（硬排除清单）→ write-tree → commit-tree 成链（父=上一存档，首档父=
 *     当时 HEAD）→ update-ref。共享 index 全程零读写（staged 面不可能被卷走，规则 11 纪律）。
 *   - 无变化 no-op：write-tree 结果与现 ref 树 SHA 相同即跳过（零对象零 ref 翻转）。
 *   - fail-open 铁律：本模块任何失败只返回 skipped（reason 留痕），绝不抛出阻断 tick。
 *
 * 边界：worktree 会话跳过（v1 主仓形态——git-dir ≠ common-dir 判定）；未忽略 untracked
 * 总量超阈值（缺省 200MB，checkpoint.maxUntrackedMB）早停跳过；.sillyspec/.runtime 与
 * 常见产物目录/.env* 硬排除不进快照（gitignore 之外的第二道防线）。
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { dirname, join, resolve as resolvePath } from 'path'
import { git, gitRead } from './git-helper.js'
import { runtimeStatePath } from './runtime-paths.js'

const REF_PREFIX = 'refs/sillyspec/checkpoints/'
const DEFAULT_MAX_UNTRACKED_MB = 200
const SUBJECT_PREFIX = 'sillyspec-cp: '
const NOOP_GUARD_TREE_TIMEOUT_MS = 60000
/** checkpoint 全部 git 调用的超时面（2026-12-03-closeout-guidance-polish FR-03）：此前读写两侧都走
 *  git-helper 的 5s 写侧缺省，2.5 万文件仓机器忙（实测门并行）时 ETIMEDOUT → skipped 每次 tick 刷一行。
 *  对齐 git-helper 读侧 30s 先例（GIT_READ_TIMEOUT_MS）并对 ETIMEDOUT 重试一次（与 run/shared 审计
 *  锚点同款）。read-tree/add/reset/update-ref 幂等可重试；commit-tree 重试产生的孤儿对象内容寻址
 *  去重、不进任何 ref。 */
const CP_GIT_TIMEOUT_MS = 30_000
/** 写侧 opts（展开进每个 git() 调用——源码守卫：checkpoint.js 不允许无 opts 的裸 git()）。 */
const CP_W = { timeout: CP_GIT_TIMEOUT_MS, retryOnTimeout: true }
/** 读侧：gitRead（缺省 30s）+ 重试；失败归 null（沿旧静默读语义，调用方 fail-open）。 */
const rq = (repoRoot, args) => { const r = gitRead(repoRoot, args, { retryOnTimeout: true }); return r.ok ? r.value : null }

/** 硬排除清单（add 后在临时索引上 reset 的路径）。目录用 glob 双星任意深度形态
 * （:(glob) 魔法 + 前置双星斜杠 + 尾部斜杠双星——实证 2.45：缺尾部 /** 时零匹配，
 * 根级与嵌套 packages/x/node_modules 一并排除，2026-10-28-cp-review-debt FR-01）；
 * .env* 与 .sillyspec/.runtime 维持根级语义。 */
const EXCLUDE_DIRS = ['node_modules', 'dist', 'build', 'target', '.venv', 'venv', '__pycache__', '.next', '.cache', 'coverage']
const RESET_SPECS = [...EXCLUDE_DIRS.map((d) => `:(glob)**/${d}/**`), '.env', '.env.*', '.sillyspec/.runtime', ':(glob).claude/**', ':(glob)docs/**', 'CLAUDE.md', 'AGENTS.md']

/** T2 task-06（R10-j-T2）：他人在途改动剔除面补齐——根级 .claude/、docs/、CLAUDE.md、AGENTS.md（与 worktree.js
 *  的 dirty-exclude 口径一致：多操作者 agent 指引/文档 churn 不进本变更 checkpoint 基线）。 */
const OTHER_INFLIGHT_EXCLUDE_PREFIXES = ['.claude/', 'docs/']
const OTHER_INFLIGHT_EXCLUDE_FILES = ['CLAUDE.md', 'AGENTS.md']
function isOtherInflightExcluded(p) {
  if (OTHER_INFLIGHT_EXCLUDE_FILES.includes(p)) return true
  return OTHER_INFLIGHT_EXCLUDE_PREFIXES.some((pre) => p.startsWith(pre))
}

/** 与 EXCLUDE_SPECS 同口径的 JS 判定（体积护栏用——只计真会进快照的文件）。 */
function isHardExcluded(p) {
  const segs = p.split('/')
  if (segs.some((s) => EXCLUDE_DIRS.includes(s))) return true
  const root = segs[0]
  if (root === '.env' || /^\.env\..+$/.test(root)) return true
  if (p === '.sillyspec/.runtime' || p.startsWith('.sillyspec/.runtime/')) return true
  if (isOtherInflightExcluded(p)) return true
  return false
}

const SAFE_CHANGE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/**
 * 读 .sillyspec/local.yaml 的 checkpoint 块（手解析单一键路径，沿 worktree supplyFiles
 * 先例零 yaml 依赖）。fail-open：文件缺失/解析异常一律返回缺省（enabled=true）。
 * @returns {{enabled: boolean, maxUntrackedMB: number}}
 */
export function readCheckpointConfig(repoRoot) {
  const defaults = { enabled: true, maxUntrackedMB: DEFAULT_MAX_UNTRACKED_MB }
  try {
    const p = join(repoRoot, '.sillyspec', 'local.yaml')
    if (!existsSync(p)) return defaults
    const vals = {}
    let inBlock = false
    for (const rawLine of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const line = rawLine.replace(/\t/g, '  ')
      if (/^checkpoint:\s*(#.*)?$/.test(line)) { inBlock = true; continue }
      if (!inBlock) continue
      if (/^\S/.test(line)) break // 出块：下一个顶层键
      const m = line.match(/^\s+([\w.-]+):\s*(.*?)\s*(#.*)?$/)
      if (m && m[2] !== '') vals[m[1]] = m[2]
    }
    const enabled = vals.enabled === undefined ? true : !/^(false|off|no|0)$/i.test(String(vals.enabled))
    const mb = Number(vals.maxUntrackedMB)
    return { enabled, maxUntrackedMB: Number.isFinite(mb) && mb > 0 ? mb : DEFAULT_MAX_UNTRACKED_MB }
  } catch {
    return defaults
  }
}

/** 主仓判定：worktree 会话（git-dir ≠ common-dir）v1 跳过存档。 */
function isWorktreeSession(repoRoot) {
  const gitDir = rq(repoRoot, ['rev-parse', '--absolute-git-dir'])
  const commonDir = rq(repoRoot, ['rev-parse', '--git-common-dir'])
  if (!gitDir || !commonDir) return false // 探测失败不拦（留给后续 git 调用自然 fail-open）
  if (commonDir === '.git') return false // 主仓：两者同指
  try {
    return resolvePath(repoRoot, gitDir) !== resolvePath(repoRoot, commonDir)
  } catch {
    return gitDir !== commonDir
  }
}

/**
 * 落一个影子提交（fail-open：任何失败返回 {kind:'skipped', reason}，绝不抛出）。
 * @param {{repoRoot: string, changeName: string, session?: string, taskId?: string}} opts
 * @returns {Promise<{kind:'created'|'noop'|'skipped', sha?: string, treeSha?: string,
 *   parent?: string, files?: number, reason?: string, detail?: string}>}
 */
/** 临时索引路径（2026-11-30-checkpoint-tick-scope）：session + pid + 随机段——同机两匿名
 * 并发 tick 共用 anon 会话时旧路径互删（半态/索引互踩）。 */
export function tmpIndexPathFor(gitDir, session) {
  const sessionId = String(session || process.env.SILLYSPEC_SESSION_ID || 'anon').replace(/[^A-Za-z0-9._-]/g, '_')
  // 零依赖纪律（shadow-checkpoint 测试钉：仅 fs/path/git-helper）：pid+毫秒+随机段，仅作临时索引名不需密码学随机
  const uniq = Math.random().toString(16).slice(2, 10)
  return join(gitDir, `sillyspec-cp-index-${sessionId}.${process.pid}.${Date.now().toString(36)}.${uniq}`)
}

/** 裸 add -A 的显式 pathspec 替代（2026-11-30-checkpoint-tick-scope）：diff HEAD ∪ untracked
 * （gitignore 外的），过 check-ignore 后分块 add——不再全仓索引重算；语义与 add -A 对非忽略
 * 文件等价，且路径清单可加体积/命令行长度护栏。 */
function collectSnapshotPaths(repoRoot) {
  const tracked = String(rq(repoRoot, ['diff', '--name-only', '-z', 'HEAD']) || '').split('\u0000')
  const untracked = String(rq(repoRoot, ['ls-files', '--others', '--exclude-standard', '-z']) || '').split('\u0000')
  const all = [...new Set([...tracked, ...untracked])].filter(Boolean)
  if (all.length === 0) return []
  let ignored = new Set()
  try {
    const out = git(repoRoot, ['check-ignore', '-z', '--stdin'], { input: all.join('\u0000'), ...CP_W })
    ignored = new Set(String(out || '').split('\u0000').filter(Boolean))
  } catch { /* check-ignore 非零=无忽略，保持空集 */ }
  return all.filter((p) => !ignored.has(p))
}

export async function createCheckpoint({ repoRoot, changeName, session, taskId }) {
  const name = String(changeName || '')
  if (!SAFE_CHANGE_NAME_RE.test(name)) return { kind: 'skipped', reason: 'invalid-change-name', detail: name }
  const cfg = readCheckpointConfig(repoRoot)
  if (!cfg.enabled) return { kind: 'skipped', reason: 'checkpoint-disabled' }
  if (isWorktreeSession(repoRoot)) return { kind: 'skipped', reason: 'worktree-session' }

  const ref = REF_PREFIX + name
  const sessionId = String(session || process.env.SILLYSPEC_SESSION_ID || 'anon').replace(/[^A-Za-z0-9._-]/g, '_')
  const gitDir = rq(repoRoot, ['rev-parse', '--absolute-git-dir'])
  if (!gitDir) return { kind: 'skipped', reason: 'not-a-git-repo' }
  const tmpIndex = tmpIndexPathFor(gitDir, session)
  // env 展开铁律（git-helper 终批-③）：裸替换丢 SystemRoot/TEMP 在 Windows 必炸
  const idxEnv = { ...process.env, GIT_INDEX_FILE: tmpIndex }
  const head = rq(repoRoot, ['rev-parse', 'HEAD'])
  if (!head) return { kind: 'skipped', reason: 'no-head-commit' }

  try {
    rmSync(tmpIndex, { force: true }) // 清上次中断残留（同会话同路径幂等）
    git(repoRoot, ['read-tree', 'HEAD'], { env: idxEnv, ...CP_W })

    // 体积护栏：只计真会进快照的 untracked（硬排除同口径），累计超限早停
    const maxBytes = cfg.maxUntrackedMB * 1024 * 1024
    const othersRaw = rq(repoRoot, ['ls-files', '--others', '--exclude-standard', '-z'])
    if (othersRaw) {
      let bytes = 0
      for (const p of othersRaw.split('\0')) {
        if (!p || isHardExcluded(p)) continue
        try {
          bytes += statSync(join(repoRoot, p)).size
        } catch { /* 文件瞬失：计 0 不拦 */}
        if (bytes > maxBytes) return { kind: 'skipped', reason: 'untracked-size-over-limit', detail: `${Math.round(bytes / 1048576)}MB > ${cfg.maxUntrackedMB}MB` }
      }
    }

    // 2026-11-30-checkpoint-tick-scope：diff HEAD ∪ untracked 显式 pathspec（分块）替代裸 add -A——
    // 非忽略文件语义等价，避免全仓索引重算；ignored 已由 check-ignore 过滤（显式 pathspec 遇
    // gitignored 会整体拒加）。硬排除随后 reset 收窄。
    // 2026-12-11-checkpoint-tracked-ignored：check-ignore 默认查 index——**已跟踪**文件即使命中
    // .gitignore 规则也不上报，忽略目录（如 .zcode/）下已跟踪文件的修改会留在列表，被
    // git add 以 "paths are ignored" 整体拒绝 → 存档 skipped(git-error)。列表内未跟踪 ignored
    // 已被 check-ignore 过滤，故 -f 只放行已跟踪文件，不扩大入快照面（checkpoint-tick-scope C3 钉住）。
    const snapPaths = collectSnapshotPaths(repoRoot)
    // T2 task-06（R10-j-T2）：他人在途改动剔除面补齐 .claude/、docs/、CLAUDE.md、AGENTS.md + advisory 清单
    const otherInflightExcluded = snapPaths.filter((p) => isOtherInflightExcluded(p))
    const snapshotPaths = snapPaths.filter((p) => !isOtherInflightExcluded(p))
    if (otherInflightExcluded.length > 0) {
      console.warn(`⚠️  [checkpoint] advisory：${otherInflightExcluded.length} 个他人在途改动按剔除面不进快照（.claude/、docs/、CLAUDE.md、AGENTS.md）：${otherInflightExcluded.slice(0, 10).join(', ')}${otherInflightExcluded.length > 10 ? ' …' : ''}`)
    }
    for (let i = 0; i < snapshotPaths.length; i += 200) {
      git(repoRoot, ['add', '-A', '-f', '--', ...snapshotPaths.slice(i, i + 200)], { env: idxEnv, timeout: NOOP_GUARD_TREE_TIMEOUT_MS, retryOnTimeout: true })
    }
    git(repoRoot, ['reset', '-q', '--', ...RESET_SPECS], { env: idxEnv, ...CP_W })
    const treeSha = git(repoRoot, ['write-tree'], { env: idxEnv, ...CP_W })

    const current = rq(repoRoot, ['rev-parse', '--verify', ref])
    if (current) {
      const currentTree = rq(repoRoot, ['rev-parse', `${ref}^{tree}`])
      if (currentTree === treeSha) return { kind: 'noop', treeSha } // 无变化：零对象零翻转
    }

    const parent = current || head
    const subject = `${SUBJECT_PREFIX}${name} ${taskId || '-'} ${new Date().toISOString()}`
    const message = `${subject}\n\nshadow checkpoint for ${name}\ntask: ${taskId || '-'}\nsession: ${sessionId}\n`
    // 身份兜底（沿 worktree baseline checkpoint 先例）：未配置 user.email 时注入临时身份，
    // 已配置则用真实身份——存档提交可归属
    const cpEnv = { ...process.env }
    if (!rq(repoRoot, ['config', 'user.email'])) {
      cpEnv.GIT_AUTHOR_NAME = 'sillyspec-checkpoint'
      cpEnv.GIT_AUTHOR_EMAIL = 'checkpoint@sillyspec.local'
      cpEnv.GIT_COMMITTER_NAME = 'sillyspec-checkpoint'
      cpEnv.GIT_COMMITTER_EMAIL = 'checkpoint@sillyspec.local'
    }
    const sha = git(repoRoot, ['commit-tree', treeSha, '-p', parent, '-F', '-'], { input: message, env: cpEnv, ...CP_W })
    git(repoRoot, ['update-ref', ref, sha], { ...CP_W })

    let files = 0
    const changed = rq(repoRoot, ['diff-tree', '--no-commit-id', '--name-only', '-r', sha])
    if (changed) files = changed.split('\n').filter(Boolean).length
    return { kind: 'created', sha, treeSha, parent, files, ...(otherInflightExcluded.length ? { advisoryExcluded: otherInflightExcluded } : {}) }
  } catch (e) {
    return { kind: 'skipped', reason: 'git-error', detail: e && e.message ? e.message : String(e) }
  } finally {
    try { rmSync(tmpIndex, { force: true }) } catch { /* 清理失败：同会话下次覆盖 */ }
  }
}

/**
 * 列出变更的存档链（按时间倒序；链尾混入主历史，按 subject 前缀过滤）。
 * @returns {Promise<Array<{sha: string, taskId: string|null, ts: number, files: number}>>}
 */
export async function listCheckpoints({ repoRoot, changeName }) {
  const name = String(changeName || '')
  if (!SAFE_CHANGE_NAME_RE.test(name)) return []
  const ref = REF_PREFIX + name
  const log = rq(repoRoot, ['log', '--format=%H%x09%at%x09%s', '-n', '200', ref])
  if (!log) return []
  const out = []
  for (const line of log.split('\n')) {
    if (!line) continue
    const [sha, at, subject] = line.split('\t')
    if (!subject || !subject.startsWith(SUBJECT_PREFIX)) continue // 链尾以下的主历史止步
    const m = /^sillyspec-cp: \S+ (task-\d+|-) /.exec(subject)
    const files = rq(repoRoot, ['diff-tree', '--no-commit-id', '--name-only', '-r', sha])
    out.push({ sha, taskId: m && m[1] !== '-' ? m[1] : null, ts: Number(at) * 1000, files: files ? files.split('\n').filter(Boolean).length : 0 })
  }
  return out
}

/**
 * 恢复预览：工作区 vs 存档点的 diff（patch 与 stat 各一份）。
 * @returns {Promise<{stat: string, patch: string}>}
 */
export async function previewRestore({ repoRoot, sha, paths = [] }) {
  const spec = ['--', ...(paths && paths.length ? paths : ['.'])]
  const stat = git(repoRoot, ['diff', '--stat', sha, ...spec], { ...CP_W })
  const patch = git(repoRoot, ['diff', sha, ...spec], { ...CP_W })
  return { stat, patch }
}

/**
 * 链内校验（无上限）：subject 前缀过滤全链——不复用 listCheckpoints 的 -n 200 显示帽
 * （截断解耦，2026-10-28-cp-review-debt FR-03：超帽旧档同样可读，主历史普通提交仍拒）。
 */
function isCheckpointInChain(repoRoot, ref, sha) {
  const subjects = rq(repoRoot, ['log', '--format=%H %s', ref])
  if (!subjects) return false
  for (const line of subjects.split('\n')) {
    if (!line) continue
    const commitSha = line.slice(0, 40)
    const subject = line.slice(41)
    if (!subject.startsWith(SUBJECT_PREFIX)) break // 链尾以下为主历史，止步
    if (commitSha === sha) return true
  }
  return false
}

/**
 * 读档：git restore --source（仅写工作区，零触碰 index）。调用方负责 --yes 确认纪律。
 * @param {{repoRoot: string, sha: string, paths?: string[], all?: boolean}} opts
 * @returns {Promise<{ok: boolean, reason?: string, restored: string[]}>}
 */
export async function restoreCheckpoint({ repoRoot, sha, changeName, paths = [], all = false }) {
  const name = String(changeName || '')
  const ref = REF_PREFIX + name
  if (!SAFE_CHANGE_NAME_RE.test(name) || !isCheckpointInChain(repoRoot, ref, sha)) {
    return { ok: false, reason: 'sha 不在该变更存档链中（用 checkpoint --change 列出可用 SHA）', restored: [] }
  }
  const target = (all || !paths.length) ? ['.'] : paths
  try {
    git(repoRoot, ['restore', `--source=${sha}`, '--', ...target], { ...CP_W })
    return { ok: true, restored: target }
  } catch (e) {
    return { ok: false, reason: e && e.message ? e.message : String(e), restored: [] }
  }
}

/** 删除变更的存档 ref（change-delete 清理步用；best-effort 不抛出）。 */
export function deleteCheckpointRef(repoRoot, changeName) {
  const name = String(changeName || '')
  if (!SAFE_CHANGE_NAME_RE.test(name)) return false
  try {
    git(repoRoot, ['update-ref', '-d', REF_PREFIX + name], { ...CP_W })
    return true
  } catch {
    return false
  }
}

/** ref 存在性探测（dry-run 报告面用）。 */
export function hasCheckpointRef(repoRoot, changeName) {
  const name = String(changeName || '')
  if (!SAFE_CHANGE_NAME_RE.test(name)) return false
  return Boolean(rq(repoRoot, ['rev-parse', '--verify', REF_PREFIX + name]))
}

// ── skip 同因计数（2026-12-03-closeout-guidance-polish FR-03）──
// 超时面加大后机器忙仍可能 skipped；task tick 对「同变更同原因」连续 skip 第 1 次照常提示、
// 第 2 次起静默（防每 tick 一行刷屏），原因变化重新提示一次，created/noop 重置。状态落
// .runtime/state（机本位，与 watcher-events 同族）；读写 fail-open——失败当无前态=照常提示，
// 宁多提示一次不少提示。纯函数 advance 与文件读写分离，便于单测钉口径。

/** skip 计数状态文件路径（`.runtime/state/checkpoint-skip-<change>.json`）。 */
export function checkpointSkipStatePath(runtimeRoot, changeName) {
  const safe = String(changeName || '').replace(/[^A-Za-z0-9._-]/g, '_') || 'unknown'
  return runtimeStatePath(runtimeRoot, `checkpoint-skip-${safe}.json`)
}

/**
 * skip 同因计数纯函数：前态 + 本次 reason → 新态 + muted（本次是否该静默）。
 * 同因第 2 次起 muted=true；原因变化 → count 重置 1；前态 null/损坏（无有限 count）当无前态。
 * @param {{reason?:string, count?:number, at?:number}|null} prev
 * @param {string} reason
 * @returns {{state:{reason:string,count:number,at:number}, muted:boolean}}
 */
export function advanceCheckpointSkipState(prev, reason, now = Date.now()) {
  const r = String(reason || 'unknown')
  const same = Boolean(prev) && typeof prev === 'object' && prev.reason === r && Number.isFinite(prev.count)
  const count = same ? prev.count + 1 : 1
  return { state: { reason: r, count, at: now }, muted: count >= 2 }
}

/** 读 skip 计数状态（缺失/损坏 → null，fail-open）。 */
export function readCheckpointSkipState(statePath) {
  try {
    const v = JSON.parse(readFileSync(statePath, 'utf8'))
    return v && typeof v === 'object' ? v : null
  } catch {
    return null
  }
}

/** 写 skip 计数状态（失败 → false，不抛）。 */
export function writeCheckpointSkipState(statePath, state) {
  try {
    mkdirSync(dirname(statePath), { recursive: true })
    writeFileSync(statePath, JSON.stringify(state) + '\n', 'utf8')
    return true
  } catch {
    return false
  }
}

/** 重置 skip 计数（created/noop 后调用；文件不存在也算成功）。 */
export function resetCheckpointSkipState(statePath) {
  try {
    rmSync(statePath, { force: true })
    return true
  } catch {
    return false
  }
}

export default { createCheckpoint, listCheckpoints, previewRestore, restoreCheckpoint, deleteCheckpointRef, hasCheckpointRef, readCheckpointConfig, checkpointSkipStatePath, advanceCheckpointSkipState, readCheckpointSkipState, writeCheckpointSkipState, resetCheckpointSkipState }
