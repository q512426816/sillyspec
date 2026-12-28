/**
 * worktree-reuse.js — 受管子包 start-child 既有工作树复用前诊断（P0-3，2026-12-28-master-lifecycle-recovery）。
 *
 * 叶子模块（不 import master-cli/worktree-apply/worktree，避免模块级环）：
 *  - classifyWorktreeChanges：git status 差异逐文件归因（可证明工具生成文件 vs 业务修改）
 *  - inspectExistingChildTree：元数据/分支/注册/基线三态/差异归因综合判定
 *  - inspectMissingMeta：无 meta 但目录/分支残留的状态诊断（不清理不重建）
 *
 * 原则：只读、不写盘；不确定/不可核验一律 fail-closed；白名单仅限根级 meta.json 与
 * SillySpec 指令资产目录（带 skill/card 尾锚），其余一律视为业务修改。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { probeGit } from './git-helper.js'
import { INSTRUCTION_TARGETS, SKILL_ANCHOR_RE, CARD_ANCHOR_RE } from './instruction-assets.js'

function normRel(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '')
}
function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
function samePath(a, b) {
  const ra = resolve(String(a || ''))
  const rb = resolve(String(b || ''))
  if (process.platform === 'win32') return ra.toLowerCase() === rb.toLowerCase()
  return ra === rb
}
function readTextSafe(p) {
  try { return readFileSync(p, 'utf8') } catch { return null }
}

const SKILL_ROOTS = Object.values(INSTRUCTION_TARGETS.skill || {}).map(normRel)
const CARD_ROOTS = Object.values(INSTRUCTION_TARGETS.card || {}).map(normRel)

function skillDirOf(relPath) {
  for (const root of SKILL_ROOTS) {
    const re = new RegExp(`^${escapeRe(root)}/(sillyspec-[^/]+)/`)
    const m = relPath.match(re)
    if (m) return `${root}/${m[1]}`
  }
  return null
}
function isInCardRoot(relPath) {
  return CARD_ROOTS.some((root) => relPath === root || relPath.startsWith(root + '/'))
}

/** 解析 git status --porcelain=v1 -z 输出（含 rename/copy 的第二个 NUL 字段）。 */
function parsePorcelainZ(out) {
  const tokens = String(out || '').split('\0')
  const entries = []
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (!t) continue
    if (t.length < 4) continue
    const xy = t.slice(0, 2)
    const path = normRel(t.slice(3))
    const isRename = xy.includes('R') || xy.includes('C')
    const entry = { status: xy, path }
    if (isRename && tokens[i + 1]) {
      entry.from = normRel(tokens[i + 1])
      i++
    }
    entries.push(entry)
  }
  return entries
}

/** 判断根 meta.json 是否可证明为本工具写出的 working-tree 元数据（而非业务文件）。 */
function isToolWorktreeMeta(worktreePath, changeName) {
  const txt = readTextSafe(join(worktreePath, 'meta.json'))
  if (!txt) return false
  let j
  try { j = JSON.parse(txt) } catch { return false }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return false
  const hasName = typeof j.branch === 'string' && typeof j.worktreePath === 'string'
  if (!hasName) return false
  return j.name_zh === 'worktree 元数据' || (typeof j.changeName === 'string' && j.changeName === changeName)
}

function skillDirHasAnchor(worktreePath, skillDir) {
  const cur = readTextSafe(join(worktreePath, skillDir, 'SKILL.md'))
  if (cur && SKILL_ANCHOR_RE.test(cur)) return true
  const head = probeGit(worktreePath, ['show', `HEAD:${skillDir}/SKILL.md`], { timeout: 8000 })
  return head.state === 'ok' && SKILL_ANCHOR_RE.test(head.value || '')
}

function cardFileHasAnchor(worktreePath, relPath) {
  const cur = readTextSafe(join(worktreePath, relPath))
  if (cur && CARD_ANCHOR_RE.test(cur)) return true
  const head = probeGit(worktreePath, ['show', `HEAD:${relPath}`], { timeout: 8000 })
  return head.state === 'ok' && CARD_ANCHOR_RE.test(head.value || '')
}

/**
 * 工作区差异逐文件归因。
 * @param {{ worktreePath: string, changeName: string, repoRoot?: string }} opts
 * @returns {{ gitAvailable: boolean, error: string|null, total: number, toolOwned: Array<{path:string,reason:string,detail?:string}>, userChanges: Array<{path:string,status:string}> }}
 */
function classifyWorktreeChanges({ worktreePath, changeName, repoRoot = null } = {}) {
  const st = probeGit(worktreePath, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { timeout: 15000, trim: false })
  if (st.state !== 'ok') {
    return { gitAvailable: false, error: st.reason || st.state, total: 0, toolOwned: [], userChanges: [] }
  }
  void repoRoot
  const entries = parsePorcelainZ(st.value || '')
  const toolOwned = []
  const userChanges = []
  const skillCache = new Map()
  for (const e of entries) {
    const p = e.path
    if (p === 'meta.json') {
      if (isToolWorktreeMeta(worktreePath, changeName)) toolOwned.push({ path: p, reason: 'worktree_meta' })
      else userChanges.push({ path: p, status: e.status })
      continue
    }
    const skillDir = skillDirOf(p)
    if (skillDir) {
      if (!skillCache.has(skillDir)) skillCache.set(skillDir, skillDirHasAnchor(worktreePath, skillDir))
      if (skillCache.get(skillDir)) {
        toolOwned.push({ path: p, reason: 'sillyspec_instruction_artifact', detail: skillDir })
        continue
      }
    }
    if (isInCardRoot(p) && cardFileHasAnchor(worktreePath, p)) {
      toolOwned.push({ path: p, reason: 'sillyspec_instruction_artifact', detail: p })
      continue
    }
    userChanges.push({ path: p, status: e.status })
  }
  return { gitAvailable: true, error: null, total: entries.length, toolOwned, userChanges }
}

/** 解析 `git worktree list --porcelain` 输出为 [{path, head, branch, detached}]。 */
function parseWorktreeListPorcelain(text) {
  const out = []
  let cur = null
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) { if (cur) { out.push(cur); cur = null } continue }
    const m = /^(\w+)\s*(.*)$/.exec(line)
    if (!m) continue
    const key = m[1]
    const val = m[2]
    if (key === 'worktree') { if (cur) out.push(cur); cur = { path: val, head: null, branch: null, detached: false } }
    else if (cur && key === 'HEAD') cur.head = val
    else if (cur && key === 'branch') cur.branch = val.replace(/^refs\/heads\//, '')
    else if (cur && key === 'detached') cur.detached = true
  }
  if (cur) out.push(cur)
  return out
}

function baseHeadBranch(meta, expectedBranch) {
  return expectedBranch || (meta && typeof meta.branch === 'string' ? meta.branch : null)
}

/** 无 meta 时的残留状态诊断（供 start-child 判断目录残留/遗留分支/他处注册，不删除任何东西）。 */
export function inspectMissingMeta({ wmCwd, worktreePath, childBranch }) {
  const diagnostics = { worktreePath, childBranch, dirExists: existsSync(worktreePath), dirEmpty: null, branchExists: null, branchHead: null, registeredPath: null, reasons: [] }
  if (diagnostics.dirExists) {
    try { diagnostics.dirEmpty = readdirSync(worktreePath).length === 0 } catch { diagnostics.dirEmpty = null }
    diagnostics.reasons.push(diagnostics.dirEmpty ? '目录存在但为空（无 meta.json）' : '目录存在但无 meta.json（部分创建或 meta 被删）')
  }
  const br = probeGit(wmCwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${childBranch}`], { timeout: 8000 })
  if (br.state === 'ok') { diagnostics.branchExists = true; diagnostics.branchHead = br.value }
  else if (br.state === 'negative') diagnostics.branchExists = false
  else diagnostics.branchProbeError = br.reason || 'unavailable'
  if (diagnostics.branchExists) {
    const wl = probeGit(wmCwd, ['worktree', 'list', '--porcelain'], { timeout: 15000 })
    if (wl.state === 'ok') {
      const hit = parseWorktreeListPorcelain(wl.value).find((w) => w.branch === childBranch)
      if (hit) { diagnostics.registeredPath = hit.path; diagnostics.reasons.push(`分支 ${childBranch} 已注册在另一工作树：${hit.path}`) }
    } else {
      diagnostics.worktreeListError = wl.reason || 'unavailable'
    }
  }
  return diagnostics
}

/**
 * 既有工作树复用检查（meta 存在时）。
 * @param {{ wmCwd: string, worktreePath: string, changeName: string, integrationBranch: string, integrationTip: string, expectedBranch?: string, meta: object }} opts
 * @returns {{ state: 'reusable'|'reusable_tool_dirty'|'blocked', code: string|null, message: string, recoverable: boolean, diagnostics: object }}
 */
export function inspectExistingChildTree({ wmCwd, worktreePath, changeName, integrationBranch, integrationTip, expectedBranch = null, meta } = {}) {
  const diagnostics = {
    worktreePath,
    changeName,
    branch: null,
    baseBranch: integrationBranch || null,
    baseHash: null,
    integrationTip: integrationTip || null,
    expectedBranch: expectedBranch || null,
    metaIssues: [],
    branchExists: null,
    branchHead: null,
    worktreeRegistered: null,
    registeredPath: null,
    baseIsAncestor: null,
    tipAdvanced: false,
    baseBehindTip: false,
    dirty: { total: 0, toolOwned: [], userChanges: [] },
    reasons: [],
  }
  const blocked = (code, message, recoverable = true) => ({ state: 'blocked', code, message, recoverable, diagnostics })
  if (!meta || typeof meta !== 'object') {
    diagnostics.reasons.push('meta 缺失')
    return blocked('worktree_meta_missing', '既有工作树缺 meta.json，需人工核实后恢复', false)
  }
  if (meta.provisioning === true) {
    diagnostics.reasons.push('meta 处于 provisioning 占位态（创建未完成）')
    return blocked('worktree_state_incomplete', '工作树处于创建中/未完成态（provisioning meta）——稍后重试或人工核实现场', true)
  }
  diagnostics.branch = meta.branch || null
  diagnostics.baseHash = meta.baseHash || null
  const branch = baseHeadBranch(meta, expectedBranch)
  diagnostics.expectedBranch = expectedBranch || branch
  if (!meta.changeName || meta.changeName !== changeName) diagnostics.metaIssues.push(`meta.changeName=${meta.changeName || '缺失'} 与当前 ${changeName} 不一致`)
  if (!branch || !String(branch).startsWith('sillyspec/')) diagnostics.metaIssues.push('meta.branch 缺失或非 sillyspec/ 分支')
  if (expectedBranch && meta.branch !== expectedBranch) diagnostics.metaIssues.push(`meta.branch=${meta.branch} ≠ 期望 ${expectedBranch}`)
  if (meta.baseBranch !== integrationBranch) diagnostics.metaIssues.push(`meta.baseBranch=${meta.baseBranch || '缺失'} ≠ 集成分支 ${integrationBranch}`)
  if (meta.baselineCommit !== null && meta.baselineCommit !== undefined) diagnostics.metaIssues.push('meta.baselineCommit 非 null（非 clean baseline）')
  if (Array.isArray(meta.baselineFiles) && meta.baselineFiles.length > 0) diagnostics.metaIssues.push('meta.baselineFiles 非空（非 clean baseline）')
  if (!meta.baseHash) diagnostics.metaIssues.push('meta.baseHash 缺失')
  if (meta.worktreePath && !samePath(meta.worktreePath, worktreePath)) diagnostics.metaIssues.push(`meta.worktreePath=${meta.worktreePath} ≠ 期望 ${worktreePath}`)
  if (!diagnostics.metaIssues.length && !existsSync(worktreePath)) diagnostics.metaIssues.push('meta 存在但工作树目录缺失')
  if (diagnostics.metaIssues.length) {
    diagnostics.reasons.push(...diagnostics.metaIssues)
    const baselineIssue = meta.baselineCommit !== null && meta.baselineCommit !== undefined || (Array.isArray(meta.baselineFiles) && meta.baselineFiles.length > 0) || meta.baseBranch !== integrationBranch
    const code = baselineIssue ? 'existing_tree_not_clean' : 'worktree_meta_mismatch'
    return blocked(code, `既有树元数据/基线不符合可复用条件：${diagnostics.metaIssues.join('；')}`, false)
  }
  // worktree 注册表一致性
  const wl = probeGit(wmCwd, ['worktree', 'list', '--porcelain'], { timeout: 15000 })
  if (wl.state !== 'ok') {
    diagnostics.reasons.push(`worktree 注册表核验不可用（${wl.reason || wl.state}）`)
    return blocked('git_unverifiable', `无法核验既有工作树注册状态（${wl.reason || 'git unavailable'}）——fail-closed 稍后重试`, true)
  }
  const list = parseWorktreeListPorcelain(wl.value)
  const atPath = list.find((w) => samePath(w.path, worktreePath))
  const sameBranchOther = list.find((w) => w.branch === branch && !samePath(w.path, worktreePath))
  if (sameBranchOther) {
    diagnostics.registeredPath = sameBranchOther.path
    diagnostics.worktreeRegistered = false
    diagnostics.reasons.push(`分支 ${branch} 已注册在另一工作树 ${sameBranchOther.path}`)
    return blocked('worktree_registered_elsewhere', `分支 ${branch} 已由另一工作树占用（${sameBranchOther.path}）——不创建第二棵树`, false)
  }
  if (!atPath) {
    diagnostics.worktreeRegistered = false
    diagnostics.reasons.push('工作树目录未注册到 git worktree list')
    return blocked('worktree_state_incomplete', '工作树目录存在但未注册为 git worktree（半创建/失注册）——需人工核实', true)
  }
  diagnostics.worktreeRegistered = true
  diagnostics.registeredPath = atPath.path
  if (atPath.branch !== branch) {
    diagnostics.reasons.push(`注册工作树分支=${atPath.branch || '(detached)'} ≠ meta.branch=${branch}`)
    return blocked('worktree_branch_mismatch', `工作树实际检出分支 ${atPath.branch || '(detached)'} 与 meta.branch ${branch} 不一致`, false)
  }
  // 子分支引用
  const br = probeGit(wmCwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { timeout: 8000 })
  if (br.state === 'unavailable') {
    diagnostics.reasons.push(`子分支核验不可用（${br.reason}）`)
    return blocked('git_unverifiable', `无法核验子分支 ${branch}（${br.reason}）`, true)
  }
  if (br.state === 'negative') {
    diagnostics.reasons.push(`子分支 refs/heads/${branch} 不存在`)
    return blocked('worktree_branch_missing', `工作树注册在但子分支 ${branch} 不存在——需人工核实恢复`, false)
  }
  diagnostics.branchExists = true
  diagnostics.branchHead = br.value
  // 基线提交与祖先关系（三态）
  const baseObj = probeGit(wmCwd, ['rev-parse', '--verify', '--quiet', `${meta.baseHash}^{commit}`], { timeout: 8000 })
  const tipObj = probeGit(wmCwd, ['rev-parse', '--verify', '--quiet', `${integrationTip}^{commit}`], { timeout: 8000 })
  if (baseObj.state === 'unavailable' || tipObj.state === 'unavailable') {
    diagnostics.reasons.push('基线/集成分支 tip 核验不可用')
    return blocked('git_unverifiable', `无法核验基线祖先关系（${baseObj.reason || tipObj.reason || 'git unavailable'}）`, true)
  }
  if (baseObj.state === 'negative' || tipObj.state === 'negative') {
    diagnostics.reasons.push('meta.baseHash 或集成分支 tip 不可解析为提交')
    return blocked('existing_tree_not_clean', '基线锚点或集成分支 tip 不可解析——无法证明可复用', false)
  }
  const anc = probeGit(wmCwd, ['merge-base', '--is-ancestor', meta.baseHash, integrationTip], { timeout: 15000 })
  if (anc.state === 'unavailable') {
    diagnostics.reasons.push(`基线祖先核验不可用（${anc.reason}）`)
    return blocked('git_unverifiable', `无法核验基线祖先关系（${anc.reason}）`, true)
  }
  if (anc.state === 'negative') {
    diagnostics.baseIsAncestor = false
    diagnostics.reasons.push('meta.baseHash 不是集成分支 tip 的祖先（基线漂移/改写）')
    return blocked('existing_tree_not_clean', '既有树基线已漂移（baseHash 非集成分支 tip 祖先）——请重建（不静默复用）', false)
  }
  diagnostics.baseIsAncestor = true
  diagnostics.tipAdvanced = String(integrationTip) !== String(meta.baseHash)
  diagnostics.baseBehindTip = diagnostics.tipAdvanced
  // 工作区差异归因
  const dirty = classifyWorktreeChanges({ worktreePath, changeName, repoRoot: wmCwd })
  diagnostics.dirty = { total: dirty.total, toolOwned: dirty.toolOwned, userChanges: dirty.userChanges }
  if (!dirty.gitAvailable) {
    diagnostics.reasons.push(`工作区差异核验不可用（${dirty.error}）`)
    return blocked('git_unverifiable', `无法核验既有工作树工作区差异（${dirty.error}）——fail-closed`, true)
  }
  if (dirty.userChanges.length > 0) {
    diagnostics.reasons.push(`存在业务修改/未归因差异 ${dirty.userChanges.length} 个（必须保留，不自动清理）`)
    return blocked('existing_tree_user_changes', `既有工作树含业务修改（${dirty.userChanges.slice(0, 6).map((x) => x.path).join('、')}${dirty.userChanges.length > 6 ? ` 等 ${dirty.userChanges.length} 个` : ''}）——已保留现场并阻断复用；请人工核实提交/备份后再重试`, true)
  }
  if (dirty.toolOwned.length > 0) {
    diagnostics.reasons.push(`仅工具生成文件差异 ${dirty.toolOwned.length} 个（可安全复用，不修改文件）`)
    return { state: 'reusable_tool_dirty', code: null, message: `复用既有工作树（仅工具文件差异：${dirty.toolOwned.map((x) => x.path).slice(0, 6).join('、')}）`, recoverable: true, diagnostics }
  }
  return { state: 'reusable', code: null, message: '复用既有 clean baseline 工作树', recoverable: true, diagnostics }
}
