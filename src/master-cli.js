/**
 * master-cli.js — MASTER 编排 CLI（`sillyspec master <status|branch create|start-child>`）。
 *
 * 来源：2026-12-16-sillyspec-master-status-and-start（T1；父包 2026-12-16-master-subchange-orchestration）。
 * 结构：D-006@v1 独立模块；index.js 只做 `case 'master'` 分发（不内联业务逻辑）。
 * 复用不重写：两门经真实入口 `runMasterAdmission`（src/run/gates.js）；依赖阶段协议/诊断沿用
 * `delivery-canonical.js` / `inspectMaster`；准入/轮次语义沿用 `master-status.js`。
 *
 * task-02：status（本文件当前实现）
 * task-03：branch create（证据三要素 + 存活核验 + --rebind + --attest-child）
 * task-04：start-child（master-repos 归属权威 + 任务书绑定 active + clean baseline）
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, dirname, isAbsolute } from 'node:path'
import { createHash } from 'node:crypto'
import { git, gitQuiet, probeGit } from './git-helper.js'
import { resolveSpecDir, assertSafeChangeName } from './run/shared.js'
import { runMasterAdmission } from './run/gates.js'
import { inspectMaster, isChildBrainstormIncomplete, childDeliveryTerminalGuard, validateJointRecord, ROUND_ID_RE, CHILD_PHASES, PHASE_LABELS, PHASE_BUCKETS, RESUMABLE_PHASES, childPhaseAction } from './master-status.js'
import { dependencyAppliesToStage, resolveCanonicalProjectIdentity } from './delivery-canonical.js'
import { readMaster, appendMasterHistoryEvent } from './master-manifest.js'
import { withMainRepoLock } from './worktree-apply.js'
import { WorktreeManager } from './worktree.js'
import { inspectExistingChildTree, inspectMissingMeta } from './worktree-reuse.js'
import { SillyHubMcpClient } from './sillyhub-mcp/client.js'
import { masterBranchPath, loadMasterBranch, writeMasterBranch, readMasterReposFile, syncMain, mergeToMain, dropBranch, syncChildrenBases, assessBranchDelivery, summarizeDelivery, waiveDelivery } from './master-branch-ops.js'
import { blobId, readDeliveryEvidence, evaluateLiveness } from './master-delivery-evidence.js'
import { cancelChild, revertChild, reinstateChild, revertMerge } from './master-lifecycle-ops.js'

/** 集成分支物理名命名空间（D-002@v3；供 T2 复用）。 */
export const MASTER_INTEGRATION_PREFIX = 'sillyspec/master/'

/** 集成分支物理名 `sillyspec/master/<parentId>`（D-002@v3）。 */
export function integrationBranchName(parentId) {
  return `${MASTER_INTEGRATION_PREFIX}${parentId}`
}

function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) }

function readJsonSafe(p) {
  try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null }
}

function gitOut(cwd, args) {
  try { return String(gitQuiet(cwd, args) ?? '').trim() } catch { return '' }
}

function isAncestor(repoRoot, ancestor, descendant) {
  if (!repoRoot || !ancestor || !descendant) return false
  try { git(repoRoot, ['merge-base', '--is-ancestor', String(ancestor), String(descendant)]); return true } catch { return false }
}

/**
 * 三态祖先关系（P0-4）：yes（已证明）/ no（已证明不是，含对象不可解析）/ unknown（无法核验）。
 * 环境/权限/spawn 故障不得伪报 no（否则误报 unowned/orphaned/base_rewritten）。
 */
function ancestorState(repoRoot, ancestor, descendant) {
  if (!repoRoot || !ancestor || !descendant) return { state: 'unknown', reason: 'missing_ref' }
  const ra = probeGit(repoRoot, ['rev-parse', '--verify', '--quiet', `${ancestor}^{commit}`], { timeout: 8000 })
  const rb = probeGit(repoRoot, ['rev-parse', '--verify', '--quiet', `${descendant}^{commit}`], { timeout: 8000 })
  if (ra.state === 'unavailable' || rb.state === 'unavailable') {
    return { state: 'unknown', reason: ra.reason || rb.reason || 'git_unavailable' }
  }
  if (ra.state === 'negative' || rb.state === 'negative') return { state: 'no', reason: 'invalid_commit' }
  const p = probeGit(repoRoot, ['merge-base', '--is-ancestor', String(ancestor), String(descendant)], { timeout: 15000 })
  if (p.state === 'ok') return { state: 'yes', reason: null }
  if (p.state === 'negative') return { state: 'no', reason: p.reason || null }
  return { state: 'unknown', reason: p.reason || 'git_unavailable' }
}

/**
 * 默认分支解析（D-002@v3 / design §2）：`git symbolic-ref --short refs/remotes/origin/HEAD` → main → master。
 * 解析不到返回 null（调用方 fail-closed，不猜 trunk/develop）。
 */
function resolveDefaultBranch(repoRoot) {
  const sym = gitOut(repoRoot, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
  if (sym) {
    const m = sym.replace(/^origin\//, '').trim()
    if (m) return m
  }
  for (const b of ['main', 'master']) {
    if (gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`])) return b
  }
  return null
}

function childOwnerOfNode(active, nodeId) {
  const id = String(nodeId ?? '')
  if (!id) return null
  const ids = new Set((active?.children || []).map((c) => String(c.id)))
  if (ids.has(id)) return id
  const it = (active?.items || []).find((i) => String(i.id) === id)
  return it && it.targetChildId ? String(it.targetChildId) : null
}

/** 父包解析：--change 显式优先；缺省时在 .sillyspec/changes/（排除 archive）中找到恰有一个含 master.json 的父包。 */
function resolveParentId({ explicit = null, specBase } = {}) {
  if (explicit) {
    assertSafeChangeName(explicit, '父包名')
    return explicit
  }
  const changesDir = join(specBase, 'changes')
  let entries = []
  try { entries = readdirSync(changesDir, { withFileTypes: true }) } catch { entries = [] }
  const cands = []
  for (const e of entries) {
    if (!e.isDirectory() || e.name === 'archive') continue
    if (existsSync(join(changesDir, e.name, 'master.json'))) cands.push(e.name)
  }
  if (cands.length === 1) return cands[0]
  if (cands.length === 0) {
    const err = new Error('未找到含 master.json 的父包（可显式 --change <父包>）')
    err.code = 'no_active_master'
    throw err
  }
  const candidates = cands.map((name) => {
    const m = readJsonSafe(join(changesDir, name, 'master.json')) || {}
    const active = m && typeof m === 'object' && m.active && typeof m.active === 'object' ? m.active : {}
    return {
      parentId: name,
      revision: Number.isInteger(active.revision) ? active.revision : 0,
      digest: typeof active.digest === 'string' ? active.digest : null,
    }
  })
  const err = new Error(`发现多个含 master.json 的父包（${cands.join('、')}）——请显式 --change <父包>`)
  err.code = 'multiple_active_masters'
  err.candidates = candidates
  throw err
}

// readMasterReposFile 已迁至 master-branch-ops.js 导出（2026-12-18-master-worktree-delivery-routing task-01，
// 供交付路径判定单源复用；本文件经上方 import 行引用，调用点零变化）。

/** 读 master-branch.json（T1 读侧；缺失/损坏返回 null）。 */
function readMasterBranchFile(parentDir) {
  const p = join(parentDir, 'master-branch.json')
  if (!existsSync(p)) return null
  const j = readJsonSafe(p)
  if (!isPlainObject(j) || !Array.isArray(j.branches)) return null
  return j
}

/** 仓根注册表：main → cwd；local.yaml repos: 注册仓 → 绝对路径。 */
async function loadRepoRoots({ specBase, cwd }) {
  const roots = { main: resolve(cwd) }
  const keys = ['main']
  let yamlText = ''
  try { yamlText = readFileSync(join(specBase, 'local.yaml'), 'utf8') } catch { yamlText = '' }
  if (yamlText) {
    try {
      const { parseRepoRegistry } = await import('./stages/plan-postcheck.js')
      const reg = parseRepoRegistry(yamlText)
      if (reg && typeof reg.forEach === 'function') {
        for (const [key, p] of reg.entries()) {
          if (!key || typeof p !== 'string' || !p) continue
          keys.push(key)
          roots[key] = isAbsolute(p) ? resolve(p) : resolve(dirname(specBase), p)
        }
      }
    } catch { /* local.yaml 解析失败按无注册仓（fail-soft） */ }
  }
  return { roots, registered: keys }
}

/** 校验 master-repos.json 与 active children / 仓注册表（读侧 fail-closed → childRepos=null + warning）。 */
function validateMasterRepos({ reposFile, children, registered }) {
  if (!reposFile.valid) return null
  const d = reposFile.data
  const childRepos = d.childRepos
  for (const c of children) {
    const rs = childRepos[c.childId]
    if (!Array.isArray(rs) || rs.length === 0) return null
    for (const r of rs) {
      if (!registered.includes(r)) return null
    }
  }
  const bd = Array.isArray(d.bootstrapDirect) ? d.bootstrapDirect : null
  if (!bd) return null
  const ids = new Set(children.map((c) => c.childId))
  for (const id of bd) if (!ids.has(id)) return null
  return childRepos
}

/** 子包 C 树基线（worktree meta actualBaseHash 回退 baseHash；C 无树 → 建树仓集成分支 tip）。 */
function resolveChildTreeBaseline({ child, repoKey, repoMap, branchEntries, cwdRoot }) {
  const repoRoot = repoMap[repoKey]
  if (!repoRoot) return null
  try {
    const wm = new WorktreeManager({ cwd: repoRoot })
    const meta = wm.getMeta(child.dir)
    if (meta) {
      if (typeof meta.actualBaseHash === 'string' && meta.actualBaseHash) return meta.actualBaseHash
      if (typeof meta.baseHash === 'string' && meta.baseHash) return meta.baseHash
    }
  } catch { /* 无 meta */ }
  const entry = branchEntries.find((b) => b && b.repo === repoKey)
  if (entry) {
    const tip = gitOut(repoRoot, ['rev-parse', '--verify', 'refs/heads/' + entry.name]) || entry.tip || null
    return tip || null
  }
  return null
}

/**
 * 单上游依赖的证据校验（integrated → by-base / cross-repo-base；D-001@v3 / D-009@v1 / D-011@v3）。
 * @returns {{ check: {upstream, repo, mode, ok, reason?}, warnings: string[] }}
 */
function checkUpstreamAvailability({ up, upRepo, cRepo, mode, entry, repoRoots, specBase, cTreeBaseline, branchEntries, bootstrapDirect }) {
  const warnings = []
  const repoRoot = repoRoots[upRepo]
  if (!repoRoot) return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'repo_unavailable' }, warnings }
  const defBranch = resolveDefaultBranch(repoRoot)
  const defHead = defBranch ? gitOut(repoRoot, ['rev-parse', '--verify', 'refs/heads/' + defBranch]) || gitOut(repoRoot, ['rev-parse', defBranch]) : null

  // ① integrated（同仓）：master-branch.json branches[C 仓].integrated[] 匹配轮次 ∧ commit ⊆ C 树基线
  if (cRepo && upRepo === cRepo) {
    const cEntry = branchEntries.find((b) => b && b.repo === cRepo)
    const rec = (Array.isArray(cEntry?.integrated) ? cEntry.integrated : []).find(
      (i) => i && i.childId === up.childId && i.deliveryRoundId === up.deliveryRoundId && i.commit
    )
    if (rec) {
      if (!cTreeBaseline) return { check: { upstream: up.childId, repo: cRepo, mode: 'integrated', ok: false, reason: 'integrated_commit_not_in_baseline' }, warnings }
      const anc = ancestorState(repoRoot, rec.commit, cTreeBaseline)
      if (anc.state === 'yes') return { check: { upstream: up.childId, repo: cRepo, mode: 'integrated', ok: true }, warnings }
      if (anc.state === 'unknown') { warnings.push('git_verification_failed'); return { check: { upstream: up.childId, repo: cRepo, mode: 'integrated', ok: false, reason: 'git_verification_failed' }, warnings } }
      return { check: { upstream: up.childId, repo: cRepo, mode: 'integrated', ok: false, reason: 'integrated_commit_not_in_baseline' }, warnings }
    }
  }

  // ② by-base / cross-repo-base（仅 bootstrapDirect 自举子包）
  if (!bootstrapDirect.includes(up.childId)) {
    return { check: { upstream: up.childId, repo: upRepo, mode: null, ok: false, reason: 'no_integrated_record' }, warnings }
  }
  if (!entry) {
    return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'integration_branch_metadata_missing' }, warnings }
  }
  const binding = (Array.isArray(entry.baseBindings) ? entry.baseBindings : []).find(
    (b) => b && b.childId === up.childId && b.deliveryRoundId === up.deliveryRoundId
  )
  if (!binding || !binding.evidence || !binding.evidence.commit) {
    warnings.push(`binding_evidence_unresolved:${up.childId}`)
    return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'binding_evidence_unresolved' }, warnings }
  }
  if (!defHead) {
    return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'default_branch_unresolved' }, warnings }
  }
  const evAnc = ancestorState(repoRoot, binding.evidence.commit, defHead)
  if (evAnc.state === 'unknown') {
    warnings.push('git_verification_failed')
    return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'git_verification_failed' }, warnings }
  }
  if (evAnc.state === 'no') {
    warnings.push('upstream_main_rewritten')
    return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'upstream_main_rewritten' }, warnings }
  }
  // 交付面存活核验（HEAD/M/base 三点内容比对）
  const live = evaluateLiveness({
    specBase,
    childDir: up.dir,
    evidenceCommit: binding.evidence.commit,
    repoRoot,
    defHead,
  })
  for (const w of live.warnings || []) warnings.push(w)
  if (!live.ok) {
    warnings.push(live.reason)
    return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: live.reason }, warnings }
  }
  // is-ancestor(base, tip)
  const tip = gitOut(repoRoot, ['rev-parse', '--verify', 'refs/heads/' + entry.name]) || entry.tip || null
  if (!entry.base || !tip) {
    warnings.push('integration_base_orphaned')
    return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'integration_base_orphaned' }, warnings }
  }
  const baseAnc = ancestorState(repoRoot, entry.base, tip)
  if (baseAnc.state === 'unknown') {
    warnings.push('git_verification_failed')
    return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'git_verification_failed' }, warnings }
  }
  if (baseAnc.state === 'no') {
    warnings.push('integration_base_orphaned')
    return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'integration_base_orphaned' }, warnings }
  }
  if (mode === 'by-base') {
    if (!cTreeBaseline) return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'base_not_ancestor_of_tree' }, warnings }
    const treeAnc = ancestorState(repoRoot, entry.base, cTreeBaseline)
    if (treeAnc.state === 'unknown') {
      warnings.push('git_verification_failed')
      return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'git_verification_failed' }, warnings }
    }
    if (treeAnc.state === 'no') return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'base_not_ancestor_of_tree' }, warnings }
  } else {
    // cross-repo-base：is-ancestor(branches[R′].base, R′ 默认分支当前 HEAD)（禁止比较两仓 commit）
    const defAnc = ancestorState(repoRoot, entry.base, defHead)
    if (defAnc.state === 'unknown') {
      warnings.push('git_verification_failed')
      return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'git_verification_failed' }, warnings }
    }
    if (defAnc.state === 'no') {
      warnings.push('upstream_main_rewritten')
      return { check: { upstream: up.childId, repo: upRepo, mode, ok: false, reason: 'upstream_main_rewritten' }, warnings }
    }
  }
  return { check: { upstream: up.childId, repo: upRepo, mode, ok: true }, warnings }
}

/** 某子包 C 的 codeAvailable 判定（design §1）。 */
function evaluateCodeAvailability({ child, childrenById, active, specBase, repoRoots, branchEntries, childRepos, bootstrapDirect }) {
  const detail = { by: null, checks: [], diagnostics: [] }
  const warnings = []
  // C 当前轮次有效（delivered → 有效轮次；未交付 → 非骨架且未失效）
  const selfValid = child.roundState === 'delivered'
    ? (ROUND_ID_RE.test(String(child.deliveryRoundId ?? '')) && child.identityOk !== false)
    : (child.roundState !== 'invalidated' && child.roundState !== 'cancelled' && !isChildBrainstormIncomplete(child))
  if (!selfValid) {
    detail.diagnostics.push(`self_round_invalid:${child.roundState ?? 'none'}`)
    return { codeAvailable: false, detail, warnings }
  }
  const deps = Array.isArray(active?.dependencies) ? active.dependencies : []
  const upIds = []
  for (const d of deps) {
    if (!dependencyAppliesToStage(d, 'execute')) continue
    const toOwner = childOwnerOfNode(active, d.to)
    if (toOwner !== child.childId) continue
    const fromOwner = childOwnerOfNode(active, d.from)
    if (!fromOwner || fromOwner === child.childId) continue
    if (!upIds.includes(fromOwner)) upIds.push(fromOwner)
  }
  if (upIds.length === 0) {
    // 无 execute 阶段上游依赖 → 仅看自身轮次有效
    return { codeAvailable: true, detail, warnings }
  }
  if (!childRepos) {
    detail.checks.push({ upstream: null, repo: null, mode: null, ok: false, reason: 'child_repos_unregistered' })
    return { codeAvailable: false, detail, warnings }
  }
  const cRepos = Array.isArray(childRepos[child.childId]) ? childRepos[child.childId] : []
  const cRepo = cRepos[0] || null
  let allOk = true
  for (const upId of upIds) {
    const up = childrenById.get(upId)
    if (!up) {
      detail.checks.push({ upstream: upId, repo: null, mode: null, ok: false, reason: 'upstream_missing' })
      allOk = false
      continue
    }
    if (up.roundState !== 'delivered') {
      detail.checks.push({ upstream: upId, repo: null, mode: null, ok: false, reason: 'upstream_not_delivered' })
      allOk = false
      continue
    }
    const upRepos = Array.isArray(childRepos[upId]) ? childRepos[upId] : []
    if (upRepos.length === 0) {
      detail.checks.push({ upstream: upId, repo: null, mode: null, ok: false, reason: 'child_repos_unregistered' })
      allOk = false
      continue
    }
    const upRepo = upRepos[0]
    const mode = upRepo === cRepo ? 'by-base' : 'cross-repo-base'
    const entry = branchEntries.find((b) => b && b.repo === upRepo) || null
    const cTreeBaseline = cRepo ? resolveChildTreeBaseline({ child, repoKey: cRepo, repoMap: repoRoots, branchEntries, cwdRoot: null }) : null
    const res = checkUpstreamAvailability({ up, upRepo, cRepo, mode, entry, repoRoots, specBase, cTreeBaseline, branchEntries, bootstrapDirect })
    detail.checks.push(res.check)
    for (const w of res.warnings) warnings.push(w)
    if (res.check.ok) {
      if (!detail.by) detail.by = res.check.mode
    } else {
      allOk = false
    }
  }
  return { codeAvailable: allOk, detail: allOk ? detail : { ...detail, by: null }, warnings }
}

/** 构建 `master status --json` 快照（契约 master-status-json v1；只读、无副作用；v1 增量字段：children[].required/reverted/revertedAt、integrationBranches[].revertedChild（2026-12-18））。 */
export async function buildMasterSnapshot({ cwd, specBase, parentId = null } = {}) {
  if (!cwd || !specBase) throw new Error('buildMasterSnapshot 需要 cwd/specBase')
  const parent = resolveParentId({ explicit: parentId, specBase })
  const summary = inspectMaster(parent, null, { specBase, cwd, project: null })
  const master = summary.master
  if (!master) {
    const code = summary.defect?.code || 'not_found'
    const err = new Error(`父包 ${parent} 不可用（${code}）：${summary.defect?.message || 'master.json 缺失'}`)
    err.code = code
    throw err
  }
  const parentDir = summary.changeDir
  const active = summary.active
  const warnings = new Set()
  for (const d of summary.dependencyDiagnostics || []) {
    if (d && typeof d.code === 'string') warnings.add(d.code)
  }
  const hasPhaseDiag = [...warnings].some((w) => w === 'dependency_phase_missing' || w.startsWith('dependency_phase_unknown:'))
  if (hasPhaseDiag) warnings.add('dependency_phase_invalid')
  if (master.pending && Number.isInteger(master.pending.revision)) warnings.add('pending_revision_pending_apply')

  const { roots: repoRoots, registered } = await loadRepoRoots({ specBase, cwd })
  const reposFile = readMasterReposFile(parentDir)
  const childRepos = validateMasterRepos({ reposFile, children: summary.children, registered })
  if (!childRepos) warnings.add('child_repos_unregistered')
  const bootstrapDirect = childRepos && Array.isArray(reposFile.data.bootstrapDirect) ? [...reposFile.data.bootstrapDirect] : []

  const mbFile = readMasterBranchFile(parentDir)
  const branchEntries = Array.isArray(mbFile?.branches) ? mbFile.branches : []
  if (!mbFile) warnings.add('integration_branch_metadata_missing')
  for (const b of branchEntries) {
    for (const bd of (Array.isArray(b?.baseBindings) ? b.baseBindings : [])) {
      if (bd && bd.evidence && (bd.evidence.by === 'user-attest' || bd.evidence.source === 'attest')) warnings.add('binding_evidence_by_attest')
    }
  }

  // integrationBranches（live 投影，Git 三态核验：proved/disproved/unknown——P0-4）
  const integrationBranches = []
  const verificationIssues = []
  for (const b of branchEntries) {
    if (!b || typeof b !== 'object' || !b.repo) continue
    const rr = repoRoots[b.repo] || null
    const repoReachable = Boolean(rr && existsSync(rr))
    const name = typeof b.name === 'string' && b.name ? b.name : integrationBranchName(parent)
    const tipProbe = repoReachable ? probeGit(rr, ['rev-parse', '--verify', 'refs/heads/' + name], { timeout: 8000 }) : { state: 'unavailable', value: null, reason: 'repo_unavailable' }
    const liveTip = tipProbe.state === 'ok' ? tipProbe.value : ''
    const tip = liveTip || (typeof b.tip === 'string' ? b.tip : null)
    let ownState = 'unknown'
    let ownReason = null
    let owned = false
    if (!repoReachable) {
      ownReason = 'repo_unavailable'
    } else {
      const op = probeGit(rr, ['config', '--get', `branch.${name}.sillyspec-master-parent`], { timeout: 8000 })
      if (op.state === 'unavailable') { ownReason = op.reason || 'unavailable' }
      else if (op.state === 'ok' && op.value === parent) { ownState = 'proved'; owned = true }
      else { ownState = 'disproved'; ownReason = op.state === 'ok' ? 'owner_mismatch' : 'config_missing' }
    }
    if (ownState === 'disproved') warnings.add('integration_branch_unowned')
    if (ownState === 'unknown') {
      warnings.add('integration_branch_verification_failed')
      verificationIssues.push({ code: 'integration_branch_verification_failed', repo: b.repo, branch: name, state: ownState, detail: ownReason })
    }
    let baseState = 'unknown'
    let baseReason = null
    let baseOrphaned = false
    if (!repoReachable) { baseReason = 'repo_unavailable' }
    else if (!b.base || !tip) { baseReason = 'base_or_tip_missing' }
    else {
      const anc = ancestorState(rr, b.base, tip)
      if (anc.state === 'yes') { baseState = 'proved'; baseReason = null }
      else if (anc.state === 'no') { baseState = 'disproved'; baseOrphaned = true; baseReason = anc.reason || null }
      else { baseReason = anc.reason || 'unavailable' }
    }
    if (baseState === 'disproved') warnings.add('integration_base_orphaned')
    if (baseState === 'unknown') {
      warnings.add('integration_base_verification_failed')
      verificationIssues.push({ code: 'integration_base_verification_failed', repo: b.repo, branch: name, state: baseState, detail: baseReason })
    }
    let behindMain = null
    let diverged = null
    const defBranch = repoReachable ? resolveDefaultBranch(rr) : null
    const mainProbe = rr && defBranch
      ? probeGit(rr, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + defBranch], { timeout: 8000 })
      : null
    const mainHead = mainProbe && mainProbe.state === 'ok' ? mainProbe.value : null
    if (rr && defBranch && tip && name) {
      const bProbe = probeGit(rr, ['rev-list', '--count', `${name}..${defBranch}`], { timeout: 8000 })
      const aProbe = probeGit(rr, ['rev-list', '--count', `${defBranch}..${name}`], { timeout: 8000 })
      const behind = bProbe.state === 'ok' ? Number(bProbe.value) : NaN
      const ahead = aProbe.state === 'ok' ? Number(aProbe.value) : NaN
      if (Number.isFinite(behind) && mainHead) behindMain = behind
      if (behindMain !== null && Number.isFinite(ahead)) diverged = behind > 0 && ahead > 0
    }
    integrationBranches.push({
      repo: b.repo,
      name,
      base: b.base ?? null,
      tip,
      mainHead,
      createdAt: b.createdAt ?? null,
      owned,
      baseOrphaned,
      behindMain,
      diverged,
      integrated: Array.isArray(b.integrated) ? b.integrated : [],
      revertedChild: Array.isArray(b.revertedChild) ? b.revertedChild : [],
      baseBindings: Array.isArray(b.baseBindings) ? b.baseBindings : [],
      lastMerge: b.lastMerge ?? null,
      verification: {
        repoReachable,
        git: { state: repoReachable && tipProbe.state !== 'unavailable' ? 'ok' : 'unavailable', reason: tipProbe.state === 'unavailable' ? (tipProbe.reason || null) : null },
        ownership: { state: ownState, reason: ownReason },
        base: { state: baseState, reason: baseReason },
      },
      // r6（D-027@v1 ③ / D-029@v1 ③）：交付处置同源投影——P3 patrol 据此判定「当前交付是否完整合入」，禁止再读 lastMerge.status 推断
      delivery: rr
        ? summarizeDelivery(assessBranchDelivery({ repoRoot: rr, rec: b, specBase }))
        : { state: 'unknown', rounds: [], pending: [], unmanagedCount: 0, boundChildren: [], waiver: null, waiverInvalid: 'repo_unavailable' },
    })
  }

  const childrenById = new Map(summary.children.map((c) => [c.childId, c]))
  const revertedByChildRound = new Map()
  for (const b of branchEntries) {
    for (const r of (Array.isArray(b?.revertedChild) ? b.revertedChild : [])) {
      if (!r || !r.childId || !r.deliveryRoundId || r.reinstatedAt) continue
      revertedByChildRound.set(`${r.childId}|${r.deliveryRoundId}`, r.at || null)
    }
  }
  const children = []
  const ready = []
  const readyForExecute = []
  const blocked = []

  for (const c of summary.children) {
    const bGate = await runMasterAdmission({ cwd, specBase, changeName: c.dir, action: 'child-start', phase: 'brainstorm' })
    const eGate = await runMasterAdmission({ cwd, specBase, changeName: c.dir, action: 'child-deliver', phase: 'execute' })
    const bReasons = Array.isArray(bGate.reasons) ? [...bGate.reasons] : []
    const eReasons = Array.isArray(eGate.reasons) ? [...eGate.reasons] : []
    // lifecycle（互斥；顺序 archived > frozen > cancelled > invalidated > delivered > skeleton > in_progress）
    const guard = childDeliveryTerminalGuard(specBase, c.dir)
    let lifecycle
    if ((c.archivedExists && !c.activeExists) || (guard.frozen && guard.code === 'child_delivery_frozen_parent_archived')) {
      lifecycle = 'archived'
    } else if ((guard.frozen && ['parent_unresolved', 'parent_joint_unreadable'].includes(guard.code)) || bReasons.some((r) => String(r).startsWith('delivery_freeze:'))) {
      lifecycle = 'frozen'
    } else if (c.roundState === 'cancelled') {
      lifecycle = 'cancelled'
    } else if (c.roundState === 'invalidated') {
      lifecycle = 'invalidated'
    } else if (c.roundState === 'delivered' && ROUND_ID_RE.test(String(c.deliveryRoundId ?? '')) && c.identityOk !== false) {
      lifecycle = 'delivered'
    } else if (c.crossRepo && c.crossRepo.available === true && c.delivered === true) {
      // 跨仓子包交付（2026-12-29 r14 / D-002@v1）：父 ownership 非终态 + 子仓真实 specBase 证据齐备 → delivered
      lifecycle = 'delivered'
    } else if (isChildBrainstormIncomplete(c)) {
      lifecycle = 'skeleton'
    } else {
      lifecycle = 'in_progress'
    }
    // codeAvailable
    const ca = evaluateCodeAvailability({ child: c, childrenById, active, specBase, repoRoots, branchEntries: branchEntries, childRepos, bootstrapDirect })
    for (const w of ca.warnings) warnings.add(w)
    // gates
    const bAllowed = bGate.allowed === true
    const eAllowed = eGate.allowed === true
    const canReady = (lifecycle === 'skeleton' || lifecycle === 'in_progress') && bAllowed
    const canReadyForExecute = lifecycle === 'in_progress' && eAllowed && ca.codeAvailable === true
    if (canReady) ready.push(c.childId)
    if (canReadyForExecute) readyForExecute.push(c.childId)
    const union = [...new Set([...bReasons, ...eReasons])]
    const lifecycleNote = `lifecycle:${lifecycle}`
    const blockedReasons = [...union]
    if (lifecycle !== 'skeleton' && lifecycle !== 'in_progress') blockedReasons.push(lifecycleNote)
    else if (!canReady && !union.includes(lifecycleNote)) blockedReasons.push(lifecycleNote)
    if (blockedReasons.length > 0) {
      blocked.push({ id: c.childId, reasons: blockedReasons, gates: { brainstorm: bReasons, execute: eReasons } })
    }
    const dependsOn = (Array.isArray(active?.dependencies) ? active.dependencies : [])
      .filter((d) => childOwnerOfNode(active, d.to) === c.childId)
      .map((d) => childOwnerOfNode(active, d.from) || String(d.from ?? ''))
    const revKey = c.deliveryRoundId ? `${c.childId}|${c.deliveryRoundId}` : null
    const reverted = Boolean(revKey && revertedByChildRound.has(revKey))
    const revertedAt = reverted ? (revertedByChildRound.get(revKey) ?? null) : null
    const resumeAction = childPhaseAction(c)
    children.push({
      id: c.childId,
      dir: c.dir,
      lane: c.lane,
      lifecycle,
      phase: c.phase ?? null,
      phaseReason: c.phaseReason ?? null,
      resumeCommand: resumeAction ? resumeAction.display : null,
      stage: c.progress ? c.progress.currentStage : null,
      progress: c.progress ? { currentStage: c.progress.currentStage, stages: c.progress.stages } : null,
      delivered: Boolean(c.delivered),
      deliveryRoundId: c.deliveryRoundId ?? null,
      required: c.required !== false,
      reverted,
      revertedAt,
      codeAvailable: Boolean(ca.codeAvailable),
      codeAvailableDetail: ca.detail,
      blockers: Array.isArray(c.blockers) ? c.blockers : [],
      dependsOn,
    })
  }

  // 准入与建议分列（D-004@v1 / D-007@v1）：dispatchable=ready∩phase=skeleton_pending；resumable=phase∈RESUMABLE_PHASES；
  // phaseSummary=10 态全量计数（机器面）。既有 ready/readyForExecute/codeAvailable 语义零变化。
  const phaseById = new Map(children.map((c) => [c.id, c]))
  const dispatchable = ready.filter((id) => phaseById.get(id)?.phase === 'skeleton_pending')
  const resumable = children.filter((c) => RESUMABLE_PHASES.includes(c.phase)).map((c) => c.id)
  const phaseSummary = {}
  for (const p of CHILD_PHASES) phaseSummary[p] = children.filter((c) => c.phase === p).length

  // joint（只读 present / validity）：轮次失效（joint_round_* 全族）单独标 stale_round，其他原因保持原口径
  const jointRaw = summary.joint
  const jointReasons = jointRaw && jointRaw.current && !jointRaw.corrupted && jointRaw.raw
    ? validateJointRecord(jointRaw.raw, summary, { parentId: parent })
    : []
  const jointRoundOnly = jointReasons.length > 0 && jointReasons.every((r) => /^joint_round_(?:stale|not_delivered):/.test(String(r)))
  let joint
  if (!jointRaw || !jointRaw.exists) joint = { valid: false, reason: 'missing' }
  else if (jointRaw.corrupted) joint = { valid: false, reason: 'corrupted' }
  else if (!jointRaw.current) joint = { valid: false, reason: 'missing' }
  else if (jointRoundOnly) joint = { valid: false, reason: 'stale_round' }
  else if (!summary.jointCurrentValid) joint = { valid: false, reason: 'stale' }
  else {
    // 2026-12-22-master-session-auto-takeover（D-007@v3 / D-008@v3）：有效时透传真实联验锚
    // （joint-acceptance.json current.acceptedAt / digest）；无效分支不带两字段。
    const cur = jointRaw.current && typeof jointRaw.current === 'object' ? jointRaw.current : {}
    joint = {
      valid: true,
      acceptedAt: typeof cur.acceptedAt === 'string' && cur.acceptedAt ? cur.acceptedAt : null,
      digest: typeof cur.digest === 'string' && cur.digest ? cur.digest : null,
    }
  }

  return {
    project: master.project ?? summary.project ?? null,
    parentId: parent,
    revision: active?.revision ?? 0,
    digest: active?.digest ?? null,
    pendingRevision: master.pending?.revision ?? null,
    children,
    ready,
    readyForExecute,
    dispatchable,
    resumable,
    phaseSummary,
    blocked,
    warnings: [...warnings],
    verificationIssues,
    integrationBranches,
    repos: {
      registered,
      childRepos,
    },
    joint,
  }
}

// ── branch create（task-03：D-002@v3 / D-009@v1 / D-011@v3 / D-012@v1）─────────────────────────

function codedError(code, message) {
  const e = new Error(message || code)
  e.code = code
  return e
}

// 账本 helpers（masterBranchPath / loadMasterBranch / writeMasterBranch）自本文件迁出至
// master-branch-ops.js 共享（T2 2026-12-16-sillyspec-worktree-target-branch task-01，D-003@v1 字段分工：
// T1 写 base/baseBindings/归属，T2 写 integrated[]/lastMerge/lastJoint；schema 不变）。

function sha256OfBuf(buf) { return createHash('sha256').update(buf).digest('hex') }

function blobSha256At(repoRoot, commit, path) {
  if (!repoRoot || !commit || !path) return null
  try {
    const buf = git(repoRoot, ['show', `${commit}:${path}`], { encoding: 'buffer' })
    return sha256OfBuf(Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf)))
  } catch { return null }
}

function findCandidateCommits(repoRoot, defBranch, { sinceIso = null, grepText = null, max = 200 } = {}) {
  const build = (extra) => {
    const out = gitOut(repoRoot, ['log', '--format=%H', ...extra, defBranch])
    return out ? out.split(/\r?\n/).filter(Boolean) : []
  }
  let list = []
  if (sinceIso || grepText) {
    const extra = []
    if (sinceIso) extra.push(`--since=${sinceIso}`)
    if (grepText) extra.push('--fixed-strings', `--grep=${String(grepText)}`)
    list = build(extra)
  }
  if (list.length === 0) list = build(['-n', String(max)])
  return [...new Set(list)]
}

/** 内容指纹定位默认分支历史中的 M（manifest.files 全匹配；squash 后 M′ 亦命中）。 */
function findManifestCommit({ repoRoot, defBranch, manifest, sinceHint = null }) {
  const files = (Array.isArray(manifest?.files) ? manifest.files : [])
    .filter((e) => e && typeof e === 'object' && typeof e.path === 'string' && typeof e.sha256 === 'string')
  if (files.length === 0) return { ok: false, reason: 'manifest_missing' }
  const tryList = (cands) => {
    for (const c of cands) {
      let all = true
      for (const f of files) {
        const got = blobSha256At(repoRoot, c, f.path)
        if (got === null || got !== f.sha256) { all = false; break }
      }
      if (all) return c
    }
    return null
  }
  let hit = tryList(findCandidateCommits(repoRoot, defBranch, { sinceIso: sinceHint, grepText: manifest.change || null }))
  if (!hit) hit = tryList(findCandidateCommits(repoRoot, defBranch, {}))
  if (hit) return { ok: true, commit: hit }
  return { ok: false, reason: 'content_not_in_default_branch' }
}

/** 证据三要素（a 轮次绑定 / b 内容指纹定位 / c ancestry）+ 交付面存活核验（D-011@v3）。 */
function evaluateBindingEvidence({ specBase, up, repoRoot, defBranch, defHead }) {
  if (!up || up.roundState !== 'delivered') return { ok: false, reason: 'round_unbound' }
  const ev = readDeliveryEvidence(specBase, up.dir, repoRoot)
  if (ev.corrupted) return { ok: false, reason: 'manifest_missing' }
  if (ev.kind === null) return { ok: false, reason: 'manifest_missing' }
  if (ev.kind === 'apply-manifest') {
    if (ev.roundBound !== up.deliveryRoundId) return { ok: false, reason: 'round_unbound' }
    const appliedAt = typeof ev.meta?.appliedAt === 'string' ? Date.parse(ev.meta.appliedAt) : NaN
    const sinceHint = Number.isFinite(appliedAt) ? new Date(appliedAt - 24 * 3600 * 1000).toISOString() : null
    const located = findManifestCommit({ repoRoot, defBranch, manifest: ev.meta, sinceHint })
    if (!located.ok) return { ok: false, reason: located.reason }
    const M = located.commit
    if (!isAncestor(repoRoot, M, defHead)) return { ok: false, reason: 'content_not_in_default_branch' }
    const live = evaluateLiveness({ specBase, childDir: up.dir, evidenceCommit: M, repoRoot, defHead, evidence: ev })
    if (!live.ok) return { ok: false, reason: live.reason, warnings: live.warnings }
    return {
      ok: true,
      binding: { childId: up.childId, deliveryRoundId: up.deliveryRoundId, base: defHead, evidence: { commit: M, by: 'manifest+content', source: 'apply-manifest', verifiedAt: new Date().toISOString() } },
      warnings: live.warnings || [],
    }
  }
  // thin change-patch：无逐文件指纹 → evidence.commit = head（不扫历史）
  if (ev.roundBound !== up.deliveryRoundId) return { ok: false, reason: 'round_unbound' }
  if (!Array.isArray(ev.files) || ev.files.length === 0) return { ok: false, reason: 'manifest_missing' }
  const M = ev.head
  if (!M || !isAncestor(repoRoot, M, defHead)) return { ok: false, reason: 'content_not_in_default_branch' }
  const live = evaluateLiveness({ specBase, childDir: up.dir, evidenceCommit: M, repoRoot, defHead, evidence: ev })
  if (!live.ok) return { ok: false, reason: live.reason, warnings: live.warnings }
  return {
    ok: true,
    // 2026-12-20-bootstrap-binding-base-field：绑定自带 base（= 写入时默认分支 HEAD）——T2 合入门 verifyCurrentRoundIntegrated
    // 按绑定 base 判「默认分支 HEAD 祖先」（master-branch-ops.js），缺字段恒报 round_delivery_bootstrap_base_stale
    binding: { childId: up.childId, deliveryRoundId: up.deliveryRoundId, base: defHead, evidence: { commit: M, by: 'change-patch-head', source: 'change-patch', verifiedAt: new Date().toISOString() } },
    warnings: live.warnings || [],
  }
}

/** 既有绑定轻量重验：ancestry → 失败时 squash 后未演进子集重扫 M′（命中重绑）。 */
function revalidateExistingBinding({ specBase, up, repoRoot, defBranch, defHead, binding }) {
  const M = binding?.evidence?.commit
  if (!M || !up) return { ok: false, reason: 'manifest_missing' }
  // 2026-12-20-bootstrap-binding-base-field：存量绑定（本修复前 CLI 写出）无 base 字段 → 重验通过即回填当前默认分支 HEAD
  // （重验已按 defHead 做 ancestry + 存活核验，回填值与写入时语义一致）；已有 base 的绑定原样保留
  const withBase = (b) => (b && typeof b.base === 'string' && b.base ? b : { ...b, base: defHead })
  if (isAncestor(repoRoot, M, defHead)) {
    const live = evaluateLiveness({ specBase, childDir: up.dir, evidenceCommit: M, repoRoot, defHead })
    if (!live.ok) return { ok: false, reason: live.reason }
    return { ok: true, binding: withBase(binding) }
  }
  // squash 失祖 → 未演进子集（HEAD:f == M:f）重扫默认分支一次
  const ev = readDeliveryEvidence(specBase, up.dir, repoRoot)
  if (ev.kind !== 'apply-manifest' || !Array.isArray(ev.meta?.files)) return { ok: false, reason: 'content_not_in_default_branch' }
  const unEvolved = ev.meta.files.filter((f) => {
    if (!f || !f.path || !f.sha256) return false
    const h = blobId(repoRoot, defHead, f.path)
    const m = blobId(repoRoot, M, f.path)
    return h !== null && m !== null && h === m
  })
  if (unEvolved.length === 0) return { ok: false, reason: 'content_not_in_default_branch' }
  const located = findManifestCommit({ repoRoot, defBranch, manifest: { files: unEvolved, change: ev.meta.change }, sinceHint: null })
  if (!located.ok) return { ok: false, reason: 'content_not_in_default_branch' }
  const M2 = located.commit
  if (!isAncestor(repoRoot, M2, defHead)) return { ok: false, reason: 'content_not_in_default_branch' }
  const live = evaluateLiveness({ specBase, childDir: up.dir, evidenceCommit: M2, repoRoot, defHead, evidence: ev })
  if (!live.ok) return { ok: false, reason: live.reason }
  return { ok: true, rescanned: true, binding: withBase({ ...binding, evidence: { ...binding.evidence, commit: M2, verifiedAt: new Date().toISOString() } }) }
}

function computeCandidateBindings({ specBase, summary, repoKey, childRepos, bootstrapDirect, defBranch, defHead, repoRoot }) {
  const out = { bindings: [], unresolved: [], warnings: [] }
  const childrenById = new Map(summary.children.map((c) => [c.childId, c]))
  for (const childId of bootstrapDirect) {
    const up = childrenById.get(childId)
    if (!up) continue
    const upRepos = Array.isArray(childRepos?.[childId]) ? childRepos[childId] : []
    if (!upRepos.includes(repoKey)) continue
    if (up.roundState !== 'delivered') continue
    const r = evaluateBindingEvidence({ specBase, up, repoRoot, defBranch, defHead })
    for (const w of r.warnings || []) out.warnings.push(w)
    if (r.ok && r.binding) out.bindings.push(r.binding)
    else out.unresolved.push({ childId, reason: r.reason || 'binding_evidence_unresolved' })
  }
  return out
}

/** 受控确认 token：`approve:delivery-attest:<childId>:<digest8>`（D-012@v1：无 token 不写）。 */
function attestTokenFor(childId, evidenceDigest) {
  return `approve:delivery-attest:${childId}:${String(evidenceDigest || '').slice(0, 8)}`
}

/** `--attest-child` 证明材料与绑定（Agent 定位候选 + 存活核验 + 受控确认；只替代 (a)）。 */
function computeAttestFlow({ specBase, parentId, project, summary, repoRoots, childRepos, bootstrapDirect, childId, attestAnswer = null }) {
  const out = { childId, candidates: [], evidenceDigest: null, wait: 'delivery-attest' }
  const childrenById = new Map(summary.children.map((c) => [c.childId, c]))
  const up = childrenById.get(childId)
  if (!up) { out.error = 'attest_unknown_child'; return out }
  if (!bootstrapDirect.includes(childId)) { out.error = 'attest_not_bootstrap_child'; return out }
  if (up.roundState !== 'delivered' || !up.deliveryRoundId) { out.error = 'attest_round_unbound'; return out }
  const repoKey = Array.isArray(childRepos?.[childId]) && childRepos[childId][0] ? childRepos[childId][0] : null
  if (!repoKey) { out.error = 'child_repos_unregistered'; return out }
  const repoRoot = repoRoots[repoKey]
  if (!repoRoot) { out.error = 'repo_unavailable'; return out }
  const defBranch = resolveDefaultBranch(repoRoot)
  const defHead = defBranch ? gitOut(repoRoot, ['rev-parse', defBranch]) : null
  if (!defHead) { out.error = 'default_branch_unresolved'; return out }
  const deliveredMs = Date.parse(up.ownership?.deliveredAt || '')
  const sinceDate = Number.isFinite(deliveredMs) ? new Date(deliveredMs - 24 * 3600 * 1000).toISOString() : null
  const candSet = new Set()
  for (const c of findCandidateCommits(repoRoot, defBranch, { sinceIso: sinceDate, grepText: up.dir })) candSet.add(c)
  const ev = readDeliveryEvidence(specBase, up.dir, repoRoot)
  if (ev.kind === 'apply-manifest' && Array.isArray(ev.meta?.files) && ev.meta.files.length > 0) {
    const files = ev.meta.files.filter((f) => f && f.path && f.sha256)
    if (files.length > 0) {
      for (const c of findCandidateCommits(repoRoot, defBranch, {})) {
        if (files.every((f) => blobSha256At(repoRoot, c, f.path) === f.sha256)) { candSet.add(c); break }
      }
    }
  } else if (ev.kind === 'change-patch' && ev.head) {
    candSet.add(ev.head)
  }
  if (candSet.size === 0) {
    out.candidates = []
    out.windowCommits = findCandidateCommits(repoRoot, defBranch, { sinceIso: sinceDate, grepText: null, max: 20 })
    out.error = 'attest_candidate_not_found'
    out.wait = 'delivery-attest'
    return out
  }
  const candidates = []
  for (const c of candSet) {
    let live
    if (!isAncestor(repoRoot, c, defHead)) live = { ok: false, issues: ['not_in_default_branch'] }
    else {
      const lv = evaluateLiveness({ specBase, childDir: up.dir, evidenceCommit: c, repoRoot, defHead })
      // r10 审查返修 P1-2：候选须承载全部交付文件面（liveness 对「M 无该文件」演进放行——init 等旧提交不得被选为 evidence.commit）
      const notCarried = ev.files.find((fp) => !ev.deleted.includes(fp) && blobId(repoRoot, c, fp) === null)
      live = { ok: lv.ok && !notCarried, issues: [...(lv.ok ? [] : [lv.reason]), ...(notCarried ? [`evidence_not_carried:${notCarried}`] : [])] }
    }
    candidates.push({
      commit: c,
      subject: gitOut(repoRoot, ['show', '-s', '--format=%s', c]),
      author: gitOut(repoRoot, ['show', '-s', '--format=%an', c]),
      committedAt: gitOut(repoRoot, ['show', '-s', '--format=%cI', c]),
      liveness: live,
    })
  }
  candidates.sort((a, b) => String(a.committedAt || '').localeCompare(String(b.committedAt || '')))
  out.candidates = candidates
  const digest = createHash('sha256').update(JSON.stringify({
    project, parentId, childId, repo: repoKey, deliveryRoundId: up.deliveryRoundId,
    candidates: candidates.map((c) => c.commit),
  })).digest('hex')
  out.evidenceDigest = digest
  out.repo = repoKey
  const expectedToken = attestTokenFor(childId, digest)
  if (!attestAnswer) { out.wait = 'delivery-attest'; return out }
  if (attestAnswer !== expectedToken) {
    out.wait = 'delivery-attest'
    out.invalidToken = true
    out.error = 'attest_token_invalid'
    return out
  }
  const chosen = candidates.find((c) => c.liveness.ok)
  if (!chosen) { out.wait = 'delivery-attest'; out.error = 'attest_candidate_not_live'; return out }
  out.wait = null
  out.binding = {
    childId,
    deliveryRoundId: up.deliveryRoundId,
    // 2026-12-20-bootstrap-binding-base-field：与证据三要素绑定同形（合入门按绑定 base 判 ancestor）
    base: defHead,
    evidence: { commit: chosen.commit, by: 'user-attest', source: 'attest', evidenceDigest: digest, approvedAt: new Date().toISOString() },
  }
  return out
}

/** 单仓 branch create / reuse / rebind 处理（锁内；纯同步）。返回 { info?, record?, changed, errors, warnings, events }。 */
function handleRepoBranch({ specBase, repoKey, repoRoot, parentId, summary, childRepos, bootstrapDirect, existingRecord, rebind }) {
  const errors = []
  const warnings = []
  const events = []
  if (!repoRoot) { errors.push({ repo: repoKey, code: 'repo_unavailable', message: '仓根不可用' }); return { errors, warnings, events } }
  const name = integrationBranchName(parentId)
  const defBranch = resolveDefaultBranch(repoRoot)
  if (!defBranch) { errors.push({ repo: repoKey, code: 'default_branch_unresolved', message: '默认分支无法解析（symbolic-ref → main → master 均失败）' }); return { errors, warnings, events } }
  const defHead = gitOut(repoRoot, ['rev-parse', defBranch])
  if (!defHead) { errors.push({ repo: repoKey, code: 'default_branch_unresolved', message: `默认分支 ${defBranch} 无法解析 HEAD` }); return { errors, warnings, events } }
  // ① 命名空间占用检测
  const ns1 = `refs/heads/${MASTER_INTEGRATION_PREFIX.replace(/\/$/, '')}` // refs/heads/sillyspec
  const ns2 = `refs/heads/${MASTER_INTEGRATION_PREFIX.replace(/\/$/, '')}/master` // refs/heads/sillyspec/master
  if (gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', ns1]) || gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', ns2])) {
    errors.push({ repo: repoKey, code: 'integration_branch_namespace_conflict', message: `命名空间占用（${ns1} 或 ${ns2} 已存在）` })
    return { errors, warnings, events }
  }
  const branchRef = `refs/heads/${name}`
  const branchExists = Boolean(gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', branchRef]))
  if (branchExists) {
    const ownerCfg = gitOut(repoRoot, ['config', '--get', `branch.${name}.sillyspec-master-parent`])
    if (ownerCfg !== parentId || !existingRecord) {
      errors.push({ repo: repoKey, code: 'integration_branch_unowned_conflict', message: `同名分支 ${name} 无归属标记或归属不匹配 / 无账本记录——拒绝收编（不自动删除/不重建）` })
      return { errors, warnings, events }
    }
  } else if (existingRecord) {
    errors.push({ repo: repoKey, code: 'integration_branch_missing', message: `账本有记录但分支 ${name} 不存在——不自动重建（丢弃/重建需用户审批）` })
    return { errors, warnings, events }
  }
  const reused = branchExists
  const now = new Date().toISOString()
  const record = existingRecord
    ? JSON.parse(JSON.stringify(existingRecord))
    : {
        repo: repoKey, name, base: defHead, tip: defHead, createdAt: now,
        ownershipConfigKey: `branch.${name}.sillyspec-master-parent`,
        baseBindings: [], baseHistory: [], baseOrphaned: false, integrated: [], lastMerge: null,
      }
  if (!reused) {
    try {
      git(repoRoot, ['branch', name, defHead])
      git(repoRoot, ['config', `branch.${name}.sillyspec-master-parent`, parentId])
      git(repoRoot, ['config', `branch.${name}.description`, `SillySpec MASTER integration branch for ${parentId}`])
    } catch (e) {
      errors.push({ repo: repoKey, code: 'branch_create_failed', message: e.message })
      return { errors, warnings, events }
    }
  }
  const tip = gitOut(repoRoot, ['rev-parse', branchRef]) || defHead
  record.name = name
  record.tip = tip
  if (!Array.isArray(record.baseBindings)) record.baseBindings = []
  if (!Array.isArray(record.baseHistory)) record.baseHistory = []
  if (!record.base) record.base = defHead

  const childrenById = new Map(summary.children.map((c) => [c.childId, c]))
  let rebindMode = null
  let unresolvedOut = []
  const cand = computeCandidateBindings({ specBase,summary, repoKey, childRepos, bootstrapDirect, defBranch, defHead, repoRoot })
  for (const w of cand.warnings) warnings.push(w)

  if (!rebind) {
    if (!reused) {
      record.createdAt = now
      record.base = defHead
      record.baseBindings = cand.bindings
      unresolvedOut = cand.unresolved
    } else {
      // 复用：不改写 base / 不新增绑定；对既有绑定做轻量重验（失祖 → 子集重扫；不成立 → 移除并 warning）
      const kept = []
      for (const b of record.baseBindings) {
        const up = childrenById.get(b.childId)
        if (!up || up.roundState !== 'delivered') { warnings.push(`binding_evidence_unresolved:${b.childId}`); continue }
        const rv = revalidateExistingBinding({ specBase,up, repoRoot, defBranch, defHead, binding: b })
        if (rv.ok) kept.push(rv.binding)
        else warnings.push(`binding_evidence_unresolved:${rv.reason || 'stale'}`)
      }
      record.baseBindings = kept
    }
  } else {
    // --rebind：前置 sync-main（默认分支当前 HEAD ⊆ tip）
    if (!isAncestor(repoRoot, defHead, tip)) {
      errors.push({ repo: repoKey, code: 'rebind_requires_sync_main', message: `--rebind 前置不满足：默认分支 HEAD ${defHead.slice(0, 8)} 不是集成分支 tip ${String(tip).slice(0, 8)} 的祖先——先执行 sync-main（T2）后重试` })
      return { errors, warnings, events }
    }
    const boundIds = new Set((record.baseBindings || []).filter((b) => b && typeof b.childId === 'string').map((b) => b.childId))
    const newly = cand.bindings.filter((b) => !boundIds.has(b.childId))
    const stillUnresolved = cand.unresolved
    unresolvedOut = stillUnresolved
    if (defHead === record.base) {
      if (newly.length === 0 && stillUnresolved.length === 0) {
        rebindMode = 'noop'
        // noop 仍对既有绑定做存活核验
        const kept = []
        for (const b of record.baseBindings) {
          const up = childrenById.get(b.childId)
          if (!up || up.roundState !== 'delivered') { kept.push(b); continue }
          const rv = revalidateExistingBinding({ specBase, up, repoRoot, defBranch, defHead, binding: b })
          if (rv.ok) kept.push(rv.binding)
          else { kept.push(b); warnings.push(`binding_evidence_unresolved:${rv.reason || 'stale'}`) }
        }
        record.baseBindings = kept
      } else {
        rebindMode = 'reverify'
        // 同 base 补绑：对候选重跑三要素 + 存活核验补绑（不改 base；禁止仅换轮次 ID）
        // 2026-12-20-bootstrap-binding-base-field：既有绑定同样走轻量重验（与 noop 路径同款）——
        // 重验通过回填 base 等字段（存量无 base 绑定经此补齐），失败保留原样并 warning
        const byChild = new Map()
        for (const b of record.baseBindings) {
          const up = childrenById.get(b.childId)
          if (!up || up.roundState !== 'delivered') { byChild.set(b.childId, b); continue }
          const rv = revalidateExistingBinding({ specBase, up, repoRoot, defBranch, defHead, binding: b })
          if (rv.ok) byChild.set(b.childId, rv.binding)
          else { byChild.set(b.childId, b); warnings.push(`binding_evidence_unresolved:${rv.reason || 'stale'}`) }
        }
        for (const nb of newly) byChild.set(nb.childId, nb)
        record.baseBindings = [...byChild.values()]
        record.baseHistory.push({ reason: 'reverify', at: now, bound: newly.map((b) => b.childId), unresolved: stillUnresolved })
      }
    } else {
      rebindMode = 'applied'
      record.baseHistory.push({ fromBase: record.base, toBase: defHead, at: now, reason: 'rebind', unresolved: cand.unresolved })
      record.base = defHead
      record.baseBindings = cand.bindings
      if (Array.isArray(record.integrated)) {
        for (const int of record.integrated) {
          if (!int || typeof int !== 'object') continue
          if (int.commit && !isAncestor(repoRoot, int.commit, defHead)) int.stale = true
        }
      }
    }
  }
  record.baseOrphaned = Boolean(record.base && tip && !isAncestor(repoRoot, record.base, tip))
  if (record.baseOrphaned) warnings.push('integration_base_orphaned')

  const info = {
    repo: repoKey,
    name,
    base: record.base,
    tip,
    createdAt: record.createdAt || now,
    reused,
    owned: true,
    baseOrphaned: record.baseOrphaned,
    baseBindings: record.baseBindings,
    // T2 task-04（R10-g-T2 / D-014@v1）：branch create 输出集成分支相对默认分支的 behindMain/diverged
    ...(defHead ? (() => { const behind = Number(gitOut(repoRoot, ['rev-list', '--count', `${name}..${defBranch}`]) || 0); const ahead = Number(gitOut(repoRoot, ['rev-list', '--count', `${defBranch}..${name}`]) || 0); return { behindMain: behind, diverged: behind > 0 && ahead > 0 } })() : {}),
    ...(record.baseHistory.length ? { baseHistory: record.baseHistory } : {}),
    ...(rebind ? { rebind: rebindMode } : {}),
    ...(unresolvedOut.length ? { unresolved: unresolvedOut } : {}),
    ...(rebind ? { liveness: { ok: !warnings.some((w) => /^delivery_|^liveness_/.test(w)), issues: warnings.filter((w) => /^delivery_/.test(w)).map((code) => ({ code })) } } : {}),
  }
  events.push({ type: reused ? 'integration_branch_reused' : 'integration_branch_created', repo: repoKey, reason: rebindMode ? `rebind:${rebindMode}` : undefined })
  return { info, record, changed: true, errors, warnings, events }
}

async function branchCreateCommand(args, ctx, opts = {}) {
  const parsed = parseMasterArgs(args)
  if (parsed.errors.length) {
    for (const e of parsed.errors) console.error(`❌ master branch create 参数错误：${e}`)
    return 1
  }
  const specBase = ctx.specBase
  let parentId
  try { parentId = parsed.change || resolveParentId({ explicit: null, specBase }) } catch (e) { console.error(`❌ ${e.message}`); return 1 }
  const summary = inspectMaster(parentId, null, { specBase, cwd: ctx.dir, project: null })
  const master = summary.master
  if (!master) { console.error(`❌ 父包 ${parentId} 不可用：${summary.defect?.message || 'master.json 缺失'}`); return 1 }
  const parentDir = summary.changeDir
  const project = master.project || summary.project
  const { roots: repoRoots, registered } = await loadRepoRoots({ specBase, cwd: ctx.dir })
  const reposFile = readMasterReposFile(parentDir)
  let childRepos = null
  let bootstrapDirect = []
  if (reposFile.valid) {
    const rawCr = reposFile.data.childRepos
    let valid = true
    for (const [, arr] of Object.entries(rawCr)) {
      if (!Array.isArray(arr)) { valid = false; break }
      for (const r of arr) {
        if (!registered.includes(r)) {
          console.error(`❌ master-repos.json 含未注册仓 key：${r}（child_repos_unregistered）`)
          return 1
        }
      }
    }
    if (valid) {
      childRepos = rawCr
      bootstrapDirect = Array.isArray(reposFile.data.bootstrapDirect) ? [...reposFile.data.bootstrapDirect] : []
    }
  }
  let targetRepos
  if (parsed.flags.repo) {
    if (!registered.includes(parsed.flags.repo)) { console.error(`❌ --repo ${parsed.flags.repo} 未在 local.yaml repos: 注册`); return 1 }
    targetRepos = [parsed.flags.repo]
  } else {
    targetRepos = [...registered]
  }
  // --attest-child：保证其仓在目标集合内
  if (parsed.flags.attestChild && childRepos) {
    const ar = Array.isArray(childRepos[parsed.flags.attestChild]) ? childRepos[parsed.flags.attestChild][0] : null
    if (ar && !targetRepos.includes(ar)) targetRepos.push(ar)
  }

  const result = { ok: true, branches: [], errors: [] }
  const warnings = []
  const events = []
  let attestOut = null
  await withMainRepoLock(ctx.dir, parentId, 'master-branch-create', async () => {
      const mb = loadMasterBranch(parentDir, parentId)
      let changed = false
      for (const repoKey of targetRepos) {
        const existingRecord = mb.branches.find((b) => b && b.repo === repoKey) || null
        let out
        try {
          out = handleRepoBranch({ specBase, repoKey, repoRoot: repoRoots[repoKey], parentId, summary, childRepos, bootstrapDirect, existingRecord, rebind: Boolean(parsed.flags.rebind) })
        } catch (e) {
          out = { errors: [{ repo: repoKey, code: e.code || 'branch_error', message: e.message }], warnings: [], events: [] }
        }
        for (const e of out.errors || []) result.errors.push(e)
        for (const w of out.warnings || []) warnings.push(w)
        for (const ev of out.events || []) events.push(ev)
        if (out.errors && out.errors.length && !out.record) {
          // 拒绝类事件（仅一次）
          if (out.errors.some((e) => e.code !== 'rebind_requires_sync_main')) events.push({ type: 'integration_branch_rejected', repo: repoKey, reason: out.errors[0].code })
          continue
        }
        if (out.info && out.record) {
          const idx = mb.branches.findIndex((b) => b && b.repo === repoKey)
          if (idx >= 0) mb.branches[idx] = out.record
          else mb.branches.push(out.record)
          result.branches.push(out.info)
          changed = true
        }
      }
      // --attest-child 受控确认流程（D-012@v1）
      if (parsed.flags.attestChild) {
        attestOut = computeAttestFlow({
          specBase, parentId, project, summary, repoRoots, childRepos, bootstrapDirect,
          childId: parsed.flags.attestChild, attestAnswer: parsed.flags.attestAnswer || null,
        })
        if (attestOut.binding) {
          const repoKey = attestOut.repo
          const idx = mb.branches.findIndex((b) => b && b.repo === repoKey)
          if (idx >= 0) {
            const rec = mb.branches[idx]
            const others = (Array.isArray(rec.baseBindings) ? rec.baseBindings : []).filter((b) => b && b.childId !== attestOut.binding.childId)
            rec.baseBindings = [...others, attestOut.binding]
            changed = true
            // 同步刷新 result.branches 对应条目的 baseBindings
            const binfo = result.branches.find((b) => b.repo === repoKey)
            if (binfo) binfo.baseBindings = rec.baseBindings
          }
          events.push({
            type: 'binding_attested', childId: attestOut.childId, repo: repoKey,
            reason: `commit=${attestOut.binding.evidence.commit.slice(0, 12)} digest=${String(attestOut.evidenceDigest || '').slice(0, 8)}`,
          })
        }
      }
      if (changed) writeMasterBranch(parentDir, mb)
    })
  // 主仓锁释放后再追加 master.json.history 事件（锁序：withMainRepoLock ⊃ master 锁，禁止嵌套）
  for (const ev of events) {
    const event = { type: ev.type }
    if (ev.childId) event.childId = ev.childId
    if (ev.repo) event.repo = ev.repo
    if (ev.reason) event.reason = String(ev.reason)
    try { await appendMasterHistoryEvent({ project, parentId, specBase, event }) }
    catch (e) { warnings.push(`history_event_failed:${e.code || e.message}`) }
  }
  result.ok = result.errors.length === 0
  if (!result.ok) process.exitCode = 1
  if (attestOut) result.attest = attestOut
  if (warnings.length) result.warnings = [...new Set(warnings)]
  if (!opts.silent) {
    const asJson = parsed.json || ctx.json === true
    if (asJson) process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    else {
      for (const b of result.branches) {
        console.log(`${b.reused ? '♻️  复用' : '✅ 创建'} ${b.repo}: ${b.name} base=${String(b.base).slice(0, 8)} tip=${String(b.tip).slice(0, 8)} bindings=${(b.baseBindings || []).length}${b.rebind ? ` rebind=${b.rebind}` : ''}`)
      }
      if (attestOut) {
        if (attestOut.binding) console.log(`🔐 attest 绑定：${attestOut.childId} → ${attestOut.binding.evidence.commit.slice(0, 12)}`)
        else if (attestOut.error) console.log(`⏸️  attest 待确认（${attestOut.error}）: child=${attestOut.childId} digest=${String(attestOut.evidenceDigest || '').slice(0, 8)} 候选=${attestOut.candidates.length}`)
      }
      for (const e of result.errors) console.error(`❌ ${e.repo}: [${e.code}] ${e.message}`)
      for (const w of result.warnings || []) console.warn(`⚠️  ${w}`)
    }
  }
  return result.errors.length > 0 ? 1 : 0
}

// ── start-child（task-04：D-003@v3 / D-008@v1 / D-010@v1 / D-004@v2）────────────────────────────

/** 纯 JSON 输出到 stdout（不受 console.log 重定向影响）。 */
function printJsonOut(obj) { process.stdout.write(JSON.stringify(obj, null, 2) + '\n') }

function sha256File(p) {
  try { return createHash('sha256').update(readFileSync(p)).digest('hex') } catch { return null }
}

function extractSectionText(mdText, headingRe) {
  const lines = String(mdText || '').split(/\r?\n/)
  const start = lines.findIndex((l) => headingRe.test(l))
  if (start < 0) return null
  const out = []
  for (let i = start; i < lines.length; i++) {
    if (i > start && /^##\s+/.test(lines[i])) break
    out.push(lines[i])
  }
  return out.join('\n').slice(0, 4000)
}

function readChildDeclaredRepo(changeDir) {
  try {
    const t = readFileSync(join(changeDir, 'design.md'), 'utf8')
    const fm = t.match(/^---\r?\n([\s\S]*?)\r?\n---/)
    if (!fm) return null
    const m = fm[1].match(/^repo:\s*['"]?([^'"\r\n]+?)['"]?\s*$/m)
    return m ? m[1].trim() : null
  } catch { return null }
}

async function startChildCommand(args, ctx) {
  const parsed = parseMasterArgs(args)
  if (parsed.errors.length) {
    for (const e of parsed.errors) console.error(`❌ master start-child 参数错误：${e}`)
    return 1
  }
  const childDirName = parsed.positionals[0]
  if (!childDirName) { console.error('❌ 用法: sillyspec master start-child <child> [--json]'); return 1 }
  try { assertSafeChangeName(childDirName, '子包目录名') } catch (e) { console.error(`❌ ${e.message}`); return 1 }
  // stdout 只输出任务书 JSON：内部过程日志（集成分支创建 / worktree 建树）改道 stderr
  const origLog = console.log
  console.log = (...a) => { console.error(...a) }
  try {
    return await startChildCore(parsed, childDirName, ctx)
  } finally {
    console.log = origLog
  }
}

async function startChildCore(parsed, childDirName, ctx) {
  const specBase = ctx.specBase
  const changeDir = join(specBase, 'changes', childDirName)
  const own = readJsonSafe(join(changeDir, 'master-ownership.json'))
  if (!isPlainObject(own) || !own.parentId || !own.childId) {
    printJsonOut({ ok: false, admitted: false, error: { code: 'not_managed_child', message: `${childDirName} 不是 MASTER 受管子包（缺 master-ownership.json）` } })
    return 1
  }
  const parentId = own.parentId
  const childId = own.childId
  const project = own.project || null
  const warnings = []
  const emitEvent = async (event) => {
    try { await appendMasterHistoryEvent({ project, parentId, specBase, event: { childId, ...event } }) }
    catch (e) { warnings.push(`history_event_failed:${e.code || e.message}`) }
  }
  await emitEvent({ type: 'child_start_requested' })
  const summary = inspectMaster(parentId, null, { specBase, cwd: ctx.dir, project: null })
  const master = summary.master
  if (!master) {
    await emitEvent({ type: 'child_start_rejected', reason: 'parent_unavailable' })
    printJsonOut({ ok: false, admitted: false, child: { id: childId, dir: childDirName, parentId }, error: { code: 'parent_unavailable', message: `父包 ${parentId} master.json 不可用` } })
    return 1
  }
  const parentDir = summary.changeDir
  const reject = async (code, message, extra = {}) => {
    await emitEvent({ type: 'child_start_rejected', reason: code })
    // 结构化 Tail（2026-12-24-agent-blackbox-contract task-06 / FR-02 / D-008@v2）：准入 reasons → admission_* 族，
    // 旧 ok/admitted/child/error 字段原位保留；下一步与恢复命令现算（不硬编码）
    const out = { ok: false, admitted: false, child: { id: childId, dir: childDirName, parentId }, error: { code, message, ...(extra && extra.details ? { details: extra.details } : {}) }, ...extra, ...(warnings.length ? { warnings: [...new Set(warnings)] } : {}) }
    try {
      const { buildResult, ACTION_SKELETONS } = await import('./cli-result.js')
      const reasons = Array.isArray(extra.reasons) ? extra.reasons.map(String) : []
      const reasonCode = code === 'admission_rejected' ? 'admission_blocked' : (code === 'parent_unavailable' || code === 'parent_not_active' || code === 'parent_defect') ? 'change_missing' : (code === 'child_repos_unregistered' || code === 'multi_repo_child_unsupported' || code === 'repo_declaration_conflict') ? 'usage_error' : 'unclassified_blocked'
      const actions = (ACTION_SKELETONS[reasonCode] || ACTION_SKELETONS.unclassified_blocked)({ change: parentId, command: 'master start-child', stage: 'master', resume: `sillyspec master start-child ${childId} --change ${parentId}` })
      const res = buildResult({ command: 'master start-child', change: parentId, stage: 'master', reasonCode, reason: message, missing: reasons, nextActions: actions, resumeCommand: `sillyspec master start-child ${childId} --change ${parentId}`, errors: [message] })
      out.status = res.status; out.reason_code = res.reason_code; out.next_actions = res.next_actions; out.resume_command = res.resume_command; out.required_reads = res.required_reads; out.requires_user = false
    } catch { /* 结构化失败不影响既有回执 */ }
    printJsonOut(out)
    return 1
  }
  // 仓库归属（D-003@v3）：master-repos.json 为权威
  const { roots: repoRoots, registered } = await loadRepoRoots({ specBase, cwd: ctx.dir })
  const reposFile = readMasterReposFile(parentDir)
  if (!reposFile.valid) {
    return await reject('child_repos_unregistered', `父包 master-repos.json 缺失/不完整——请补登记（模板：{"schemaVersion":1,"project":"…","parentId":"${parentId}","bootstrapDirect":[],"childRepos":{"${childId}":["main"]}}）`)
  }
  const childReposMap = reposFile.data.childRepos
  const repos = childReposMap[childId]
  if (!Array.isArray(repos) || repos.length === 0) {
    return await reject('child_repos_unregistered', `子包 ${childId} 未在 master-repos.json.childRepos 登记（模板：{"${childId}":["main"]}）`)
  }
  if (repos.length > 1) {
    return await reject('multi_repo_child_unsupported', `子包 ${childId} 登记了多仓（${repos.join('、')}）——v1 不支持一子变更跨多仓（归 T2/后续）`)
  }
  const repoKey = repos[0]
  if (repoKey !== 'main' && !registered.includes(repoKey)) {
    return await reject('child_repos_unregistered', `子包 ${childId} 的仓 key ${repoKey} 未在 local.yaml repos: 注册`)
  }
  const declared = readChildDeclaredRepo(changeDir)
  if (declared && declared !== repoKey) {
    return await reject('repo_declaration_conflict', `子包 design.md frontmatter repo: ${declared} 与 master-repos.json 登记 ${repoKey} 不一致`)
  }
  // T2 task-04（R10-c-T2）：跨仓子包（repoKey ≠ main）不再拒绝——建树仓 = 目标仓 R′，以 R′ 集成分支 tip
  // 为基线在 R′ 建 `<child>--<repoKey>` 树（clean baseline）；进度/任务书仍在本仓 MASTER 账本。
  // 准入：runMasterAdmission child-start 同源
  const adm = await runMasterAdmission({ cwd: ctx.dir, specBase, changeName: childDirName, action: 'child-start', phase: 'brainstorm' })
  if (!adm.managed || !adm.allowed) {
    return await reject('admission_rejected', adm.next || 'child-start 准入未通过', { reasons: adm.reasons || [], next: adm.next || '' })
  }
  // 懒创建集成分支（复用 master branch create 全流程，静默输出）
  const bcExit = await branchCreateCommand(['--change', parentId], ctx, { silent: true })
  if (bcExit !== 0) {
    return await reject('integration_branch_create_failed', `集成分支创建失败（master branch create exit=${bcExit}）`)
  }
  const mb = loadMasterBranch(parentDir, parentId)
  const branchRec = mb.branches.find((b) => b && b.repo === repoKey)
  if (!branchRec || !branchRec.name) return await reject('integration_branch_missing', `集成分支记录缺失（repo=${repoKey}）`)
  const branchName = branchRec.name
  const tip = gitOut(repoRoots[repoKey], ['rev-parse', '--verify', `refs/heads/${branchName}`]) || branchRec.tip || null
  if (!tip) return await reject('integration_branch_missing', `集成分支 ${branchName} 不存在`)
  // 任务书绑定 master.json.active（D-008@v1）
  if (summary.defect?.code !== 'ok') {
    return await reject('parent_defect', `父包清单状态非 ok：${summary.defect?.code}（${summary.defect?.message || ''}）`)
  }
  const active = summary.active
  if (!active) return await reject('parent_not_active', '父包尚无 active 批准清单')
  const binding = {
    project: active.project || master.project || project,
    parentId,
    revision: active.revision,
    digest: active.digest,
    approvalRef: active.approvalRef || `approvals/r${active.revision}.json`,
  }
  if (master.pending && Number.isInteger(master.pending.revision)) {
    binding.pendingRevision = master.pending.revision
    warnings.push('pending_revision_pending_apply')
  }
  const designPathAbs = join(parentDir, 'design.md')
  const decisionsPathAbs = join(parentDir, 'decisions.md')
  const masterMdPathAbs = join(parentDir, 'MASTER.md')
  const designText = existsSync(designPathAbs) ? readFileSync(designPathAbs, 'utf8') : ''
  const decisionsText = existsSync(decisionsPathAbs) ? readFileSync(decisionsPathAbs, 'utf8') : ''
  const injection = {
    contracts: Array.isArray(active.contracts) ? active.contracts : [],
    design: { path: `changes/${parentId}/design.md`, sha256: sha256File(designPathAbs), summary: designText ? designText.slice(0, 300) : null },
    decisions: { path: `changes/${parentId}/decisions.md`, sha256: sha256File(decisionsPathAbs), summary: decisionsText ? decisionsText.slice(0, 300) : null },
  }
  if (existsSync(masterMdPathAbs)) {
    const mdText = readFileSync(masterMdPathAbs, 'utf8')
    injection.authorizationBoundary = {
      path: `changes/${parentId}/MASTER.md`,
      sha256: sha256File(masterMdPathAbs),
      section: extractSectionText(mdText, /^##\s*7([\s.、:*]|$)|^##\s*.*授权边界/),
    }
  }
  const constraints = ['不得重新推断需求', '不得重复询问已批准项', 'CLI 等待态不得用 AskUserQuestion 重复转呈', '契约以 binding 所指 active 版本为准']
  // TOCTOU：任务书内容全部由 active 快照派生；输出前重读比对
  const fresh = readMaster({ specBase, parentId, allowArchivedParent: true })
  if (!fresh || !fresh.active || fresh.active.revision !== active.revision || fresh.active.digest !== active.digest) {
    return await reject('revision_changed_during_generation', '任务书生成期间 active revision/digest 发生变化——作废重提（不建树）')
  }
  // 建树：clean baseline（D-010@v1）——跨仓子包在建树仓 R′ 建 `<child>--<repoKey>` 树（R10-c-T2 / D-014@v1）
  const wmCwd = repoRoots[repoKey] || ctx.dir
  const wmName = repoKey === 'main' ? childDirName : `${childDirName}--${repoKey}`
  const wm = new WorktreeManager({ cwd: wmCwd })
  const wmPath = wm.getWorktreePath(wmName)
  const expectedChildBranch = `sillyspec/${wmName}`
  const reuseInfoOf = (meta, insp) => ({
    path: meta.worktreePath,
    branch: meta.branch,
    base: branchName,
    baselineCommit: null,
    reused: true,
    state: insp.state === 'reusable_tool_dirty' ? 'reused_tool_dirty' : 'reused_clean',
    ...(insp.diagnostics && insp.diagnostics.baseBehindTip ? { baseBehindTip: true } : {}),
    ...(insp.diagnostics && insp.diagnostics.dirty && insp.diagnostics.dirty.toolOwned.length ? { toolOwnedChanges: insp.diagnostics.dirty.toolOwned } : {}),
    ...(repoKey !== 'main' ? { repo: repoKey } : {}),
  })
  const existingMeta = wm.getMeta(wmName)
  let worktreeInfo
  if (existingMeta) {
    const insp = inspectExistingChildTree({ wmCwd, worktreePath: wmPath, changeName: wmName, integrationBranch: branchName, integrationTip: tip, expectedBranch: expectedChildBranch, meta: existingMeta })
    if (insp.state === 'blocked') {
      return await reject(insp.code || 'existing_tree_not_clean', insp.message, { details: insp.diagnostics })
    }
    worktreeInfo = reuseInfoOf(existingMeta, insp)
  } else {
    const miss = inspectMissingMeta({ wmCwd, worktreePath: wmPath, childBranch: expectedChildBranch })
    if (miss.dirExists) {
      return await reject('worktree_state_incomplete', `工作树目录已存在但无 meta.json（${(miss.reasons || []).join('；') || '部分创建/元数据丢失'}）——不删除不重建，请人工核实`, { details: miss })
    }
    if (miss.branchProbeError || miss.worktreeListError) {
      return await reject('git_unverifiable', `无法核验遗留分支/工作树注册状态（${miss.branchProbeError || miss.worktreeListError}）——fail-closed 稍后重试`, { details: miss })
    }
    if (miss.registeredPath) {
      return await reject('worktree_registered_elsewhere', `子分支 ${expectedChildBranch} 已注册在另一工作树（${miss.registeredPath}）——不创建第二棵树`, { details: miss })
    }
    if (miss.branchExists) {
      return await reject('leftover_branch_conflict', `遗留同名分支 ${expectedChildBranch} 存在而树不存在——fail-closed：确认作废后 git branch -D，或显式走 adopt 路径`, { details: miss })
    }
    try {
      wm.create(wmName, { base: branchName, cleanBaseline: true })
    } catch (e) {
      // 并发重试：短轮询 ≤3s 等另一进程完成 provisioning 后复用其树（不制造第二棵树）
      let recovered = null
      const deadline = Date.now() + 3000
      while (Date.now() <= deadline) {
        const m = wm.getMeta(wmName)
        if (m) {
          const insp = inspectExistingChildTree({ wmCwd, worktreePath: wmPath, changeName: wmName, integrationBranch: branchName, integrationTip: tip, expectedBranch: expectedChildBranch, meta: m })
          if (insp.state !== 'blocked' || insp.code !== 'worktree_state_incomplete') { recovered = { meta: m, insp }; break }
        }
        await new Promise((r) => setTimeout(r, 250))
      }
      if (recovered && recovered.insp.state !== 'blocked') {
        worktreeInfo = reuseInfoOf(recovered.meta, recovered.insp)
      } else if (recovered && recovered.insp.state === 'blocked') {
        return await reject(recovered.insp.code || 'worktree_state_incomplete', recovered.insp.message, { details: recovered.insp.diagnostics })
      } else {
        const m2 = wm.getMeta(wmName)
        if (m2 && m2.provisioning === true) return await reject('worktree_state_incomplete', '另一进程正在创建工作树（provisioning）——稍后重试', { details: { worktreePath: wmPath } })
        return await reject('worktree_create_failed', e.message)
      }
    }
    if (!worktreeInfo) {
      const meta = wm.getMeta(wmName)
      if (!meta || meta.baselineCommit !== null || !Array.isArray(meta.baselineFiles) || meta.baselineFiles.length !== 0 || meta.baseHash !== tip) {
        return await reject('clean_baseline_selfcheck_failed', `clean baseline 自检失败：${JSON.stringify({ baselineCommit: meta && meta.baselineCommit, baselineFiles: meta && meta.baselineFiles, baseHash: meta && meta.baseHash })}`)
      }
      worktreeInfo = { path: meta.worktreePath, branch: meta.branch, base: branchName, baselineCommit: null, reused: false, state: 'created', ...(repoKey !== 'main' ? { repo: repoKey } : {}) }
    }
  }
  const ci = summary.children.find((c) => c.dir === childDirName)
  let lifecycle = 'in_progress'
  if (ci) {
    if (ci.roundState === 'invalidated') lifecycle = 'invalidated'
    else if (ci.roundState === 'delivered') lifecycle = 'delivered'
    else if (isChildBrainstormIncomplete(ci)) lifecycle = 'skeleton'
  }
  await emitEvent({ type: 'child_start_admitted', repo: repoKey })
  const out = {
    ok: true,
    admitted: true,
    child: { id: childId, dir: childDirName, parentId },
    lifecycle,
    integrationBranch: { repo: repoKey, name: branchName, tip },
    binding,
    injection,
    constraints,
    taskPrompt: `sillyspec run brainstorm --change ${childDirName}`,
    worktree: worktreeInfo,
    ...(warnings.length ? { warnings: [...new Set(warnings)] } : {}),
  }
  printJsonOut(out)
  return 0
}

function parseMasterArgs(args) {
  const out = { change: null, json: false, push: false, positionals: [], errors: [], flags: {} }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--change') {
      const v = args[i + 1]
      if (!v || v.startsWith('-')) { out.errors.push('--change 缺少值'); break }
      out.change = v; i++; continue
    }
    if (a.startsWith('--change=')) { out.change = a.slice('--change='.length); continue }
    if (a === '--json') { out.json = true; continue }
    if (a === '--push') { out.push = true; continue }
    if (a === '--attest-child') {
      const v = args[i + 1]
      if (!v || v.startsWith('-')) { out.errors.push('--attest-child 缺少值'); break }
      out.flags.attestChild = v; i++; continue
    }
    if (a === '--rebind') { out.flags.rebind = true; continue }
    if (a === '--repo') {
      const v = args[i + 1]
      if (!v || v.startsWith('-')) { out.errors.push('--repo 缺少值'); break }
      out.flags.repo = v; i++; continue
    }
    if (a === '--attest-answer') {
      const v = args[i + 1]
      if (!v || v.startsWith('-')) { out.errors.push('--attest-answer 缺少值'); break }
      out.flags.attestAnswer = v; i++; continue
    }
    if (a === '--force') { out.flags.force = true; continue }
    if (a === '--all-repos') { out.flags.allRepos = true; continue }
    // r6（D-028@v1）：waive-delivery——正式放弃审批文件路径 + 显式撤销
    if (a === '--revoke') { out.flags.revoke = true; continue }
    if (a === '--approval') {
      const v = args[i + 1]
      if (!v || v.startsWith('-')) { out.errors.push('--approval 缺少值（审批文件路径）'); break }
      out.flags.approval = v; i++; continue
    }
    if (a === '--expect-tip' || a === '--expect-main-head') {
      const v = args[i + 1]
      if (!v || v.startsWith('-')) { out.errors.push(`${a} 缺少值`); break }
      if (!/^[0-9a-f]{7,40}$/.test(String(v))) { out.errors.push(`${a} 形态非法（期望 7-40 位小写十六进制 SHA）：${v}`); break }
      if (a === '--expect-tip') out.flags.expectTip = v
      else out.flags.expectMainHead = v
      i++; continue
    }
    if (a === '--expect-round') {
      const v = args[i + 1]
      if (!v || v.startsWith('-')) { out.errors.push('--expect-round 缺少值'); break }
      if (!ROUND_ID_RE.test(String(v))) { out.errors.push(`--expect-round 形态非法（期望 rN-xxxxxxxx）：${v}`); break }
      out.flags.expectRound = v; i++; continue
    }
    if (a === '--integrated-round') {
      const v = args[i + 1]
      if (!v || v.startsWith('-')) { out.errors.push('--integrated-round 缺少值'); break }
      if (!ROUND_ID_RE.test(String(v))) { out.errors.push(`--integrated-round 形态非法（期望 rN-xxxxxxxx）：${v}`); break }
      out.flags.integratedRound = v; i++; continue
    }
    if (a === '--reason') {
      const v = args[i + 1]
      if (!v || v.startsWith('-')) { out.errors.push('--reason 缺少值'); break }
      out.flags.reason = v; i++; continue
    }
    if (a === '--commit') {
      const v = args[i + 1]
      if (!v || v.startsWith('-')) { out.errors.push('--commit 缺少值'); break }
      if (!/^[0-9a-f]{7,40}$/.test(String(v))) { out.errors.push(`--commit 形态非法（期望 7-40 位小写十六进制 SHA）：${v}`); break }
      out.flags.commit = v; i++; continue
    }
    if (a === '--child') {
      const v = args[i + 1]
      if (!v || v.startsWith('-')) { out.errors.push('--child 缺少值'); break }
      if (!Array.isArray(out.flags.children)) out.flags.children = []
      out.flags.children.push(v); i++; continue
    }
    if (a.startsWith('-')) { out.errors.push(`未知参数 ${a}`); break }
    out.positionals.push(a)
  }
  return out
}

async function runStatusCommand(args, ctx) {
  const parsed = parseMasterArgs(args)
  if (parsed.errors.length) {
    for (const e of parsed.errors) console.error(`❌ master status 参数错误：${e}`)
    return 1
  }
  const specBase = ctx.specBase
  const asJson = parsed.json || ctx.json === true
  // 2026-12-25-agent-efficiency-review-fix FR-04：master 形态按阶段精简——只给子包状态/下一可启动子包/联验事实 + 九条硬规则恒在
  //（人类可读面在快照成功/失败路径皆渲染；--json 面不渲染）
  if (!asJson) {
    const { stageOutputHint, hardRuleLines, inquiryRuleLine, readOrderHint } = await import('./output-slim.js')
    const { needsUserQuestion } = await import('./ask-resume.js')
    console.log(`📋 ${stageOutputHint('master')}`)
    console.log('⚠️ 铁律（全形态恒在）：')
    for (const l of hardRuleLines({
      inquiryLine: inquiryRuleLine({ needsQuestion: needsUserQuestion('approved-task-done'), resumeHintText: `sillyspec next --change ${parsed.change || '<父包>'}` }),
      slimLine: '- **输出精简与读码顺序**：' + stageOutputHint('master') + ' ' + readOrderHint(),
      pathLine: '- **路径规则**：子包变更文件写入各子包目录（changes/<子包>/），父包文件写入父包目录；不写源码目录',
    })) console.log(l)
  }
  let snapshot
  try {
    snapshot = await buildMasterSnapshot({ cwd: ctx.dir, specBase, parentId: parsed.change })
  } catch (e) {
    console.error(`❌ ${e.message}`)
    if (asJson && (e.code === 'no_active_master' || e.code === 'multiple_active_masters')) {
      const error = { code: e.code }
      if (Array.isArray(e.candidates)) error.candidates = e.candidates
      printJsonOut({ ok: false, error })
    }
    return 1
  }
  if (parsed.push) {
    try {
      const client = new SillyHubMcpClient({ cwd: ctx.dir })
      const r = await client.pushMasterSnapshot(snapshot)
      if (!r || r.ok !== true) {
        const why = r && r.error ? r.error : 'unknown'
        snapshot.warnings = [...(snapshot.warnings || []), `push_failed:${why}`]
      }
    } catch (e) {
      snapshot.warnings = [...(snapshot.warnings || []), `push_failed:${e && e.message ? e.message : String(e)}`]
    }
  }
  if (asJson) {
    process.stdout.write(JSON.stringify(snapshot, null, 2) + '\n')
    return 0
  }
  console.log(`MASTER ${snapshot.parentId}（r${snapshot.revision}${snapshot.pendingRevision ? ` / pending r${snapshot.pendingRevision}` : ''}，digest ${String(snapshot.digest || '').slice(0, 8)}）`)
  // Phase 2 文本分桶摘要 + 分列建议（主会话消费面；机器细节留 --json）——N 桶归并消费 PHASE_BUCKETS 常量单源
  const bucketCounts = PHASE_BUCKETS.map((b) => ({ b, count: b.phases.reduce((n, p) => n + (snapshot.phaseSummary?.[p] ?? 0), 0) }))
  const bucketLine = bucketCounts.filter(({ b, count }) => count > 0 || b.key === 'unknown').map(({ b, count }) => `${b.label} ${count}`).join(' · ')
  console.log(`${snapshot.children.length} 子包 = ${bucketLine}`)
  const resumableDisplay = (snapshot.resumable || []).map((id) => {
    const c = snapshot.children.find((x) => x.id === id)
    return c ? `${id}（${PHASE_LABELS[c.phase] || c.phase}）` : id
  }).join('、')
  console.log(`👉 可派发：${snapshot.dispatchable && snapshot.dispatchable.length ? snapshot.dispatchable.join('、') : '无'}    🔄 可续跑：${resumableDisplay || '无'}`)
  for (const c of snapshot.children) {
    const phaseText = c.phase === 'unknown' ? `状态不可核验（${c.phaseReason || 'unknown'}）` : (PHASE_LABELS[c.phase] || c.phase || '')
    console.log(`  - ${c.id} ${c.dir} [${c.lifecycle}] ready=${snapshot.ready.includes(c.id)} readyForExecute=${snapshot.readyForExecute.includes(c.id)} codeAvailable=${c.codeAvailable} ${phaseText}`)
  }
  if (snapshot.warnings.length) console.log(`  warnings: ${snapshot.warnings.join(', ')}`)
  return 0
}

// ── T2 task-04：branch sync-main|merge-to-main|drop 与 sync-children-bases 分发 ─────────────

async function branchOpsCommand(sub, args, ctx) {
  const parsed = parseMasterArgs(args)
  if (parsed.errors.length) {
    for (const e of parsed.errors) console.error(`❌ master branch ${sub} 参数错误：${e}`)
    return 1
  }
  const specBase = ctx.specBase
  let parentId
  try { parentId = parsed.change || resolveParentId({ explicit: null, specBase }) } catch (e) { console.error(`❌ ${e.message}`); return 1 }
  const flags = parsed.flags
  const repoKeysFromLedger = () => {
    const mb = loadMasterBranch(join(specBase, 'changes', parentId), parentId)
    return [...new Set((Array.isArray(mb.branches) ? mb.branches : []).map((b) => b && typeof b.repo === 'string' ? b.repo : null).filter(Boolean))]
  }
  let repoKeys = []
  let scopeError = null
  if (sub === 'waive-delivery') {
    // r6 D-028@v1：正式放弃未合入交付——逐仓显式（禁 --all-repos），审批文件须在父包目录内
    if (flags.allRepos) scopeError = { repo: null, code: 'repo_scope_all_forbidden', message: 'waive-delivery 不接受 --all-repos，请逐仓指定 --repo <key>（审批须针对具体仓）' }
    else if (!flags.repo) scopeError = { repo: null, code: 'repo_scope_required', message: 'waive-delivery 需显式 --repo <key>' }
    else repoKeys = [flags.repo]
    if (!scopeError && !flags.revoke && !flags.approval) scopeError = { repo: null, code: 'waiver_approval_required', message: '放弃交付须提供正式审批文件：--approval <父包目录内 approvals/*.json>（或 --revoke 撤销既有 waiver）' }
  } else if (sub === 'sync-main') {
    if (flags.repo && flags.allRepos) scopeError = { repo: flags.repo || null, code: 'repo_scope_required', message: '--repo 与 --all-repos 不可同时使用' }
    else if (flags.repo) repoKeys = [flags.repo]
    else if (flags.allRepos) {
      try {
        repoKeys = repoKeysFromLedger()
        if (repoKeys.length === 0) scopeError = { repo: null, code: 'integration_branch_missing', message: 'master-branch.json 无分支记录，--all-repos 无可执行仓' }
      } catch (e) { scopeError = { repo: null, code: e.code || 'master_branch_corrupted', message: e.message } }
    } else scopeError = { repo: null, code: 'repo_scope_required', message: 'sync-main 需显式 --repo <key> 或 --all-repos' }
  } else {
    if (flags.allRepos) scopeError = { repo: flags.repo || null, code: 'repo_scope_all_forbidden', message: `${sub} 不接受 --all-repos，请逐仓指定 --repo <key>` }
    else if (!flags.repo) scopeError = { repo: null, code: 'repo_scope_required', message: `${sub} 需显式 --repo <key>` }
    else repoKeys = [flags.repo]
  }
  if (!scopeError && (flags.expectTip || flags.expectMainHead) && repoKeys.length > 1) {
    scopeError = { repo: null, code: 'precondition_requires_single_repo', message: '--expect-tip/--expect-main-head 与多仓同用非法，请逐仓调用' }
  }
  let result
  if (scopeError) {
    result = { ok: false, repos: repoKeys, branches: [], merged: [], partialMerge: [], mergeBaseDrifted: false, mismatches: [], dropped: [], refused: [], errors: [scopeError], warnings: [], waiver: null, pending: [], approval: null }
  } else {
    try {
      if (sub === 'waive-delivery') {
        const w = await waiveDelivery({ cwd: ctx.dir, specBase, parentId, repoKey: repoKeys[0], approvalRef: flags.approval || null, reason: flags.reason || null, expectTip: flags.expectTip || null, revoke: Boolean(flags.revoke) })
        result = { ok: w.ok, repos: repoKeys, branches: [], merged: [], partialMerge: [], mergeBaseDrifted: false, mismatches: [], dropped: [], refused: [], errors: w.ok ? [] : [w], warnings: [], waiver: w.waiver ?? null, pending: w.pending || [], approval: w.approval ?? null }
      }
      else if (sub === 'sync-main') result = await syncMain({ cwd: ctx.dir, specBase, parentId, repoKeys, expectTip: flags.expectTip || null })
      else if (sub === 'merge-to-main') result = await mergeToMain({ cwd: ctx.dir, specBase, parentId, repoKeys, expectTip: flags.expectTip || null, expectMainHead: flags.expectMainHead || null })
      else if (sub === 'drop') result = await dropBranch({ cwd: ctx.dir, specBase, parentId, repoKeys, force: Boolean(flags.force), expectTip: flags.expectTip || null })
      else { console.error(`❌ 未知 master branch 子命令：${sub}`); return 1 }
    } catch (e) {
      console.error(`❌ master branch ${sub} 失败：${e && e.message ? e.message : e}`)
      return 1
    }
  }
  // r6：waive-delivery 失败回执顶层带机器码（与 apply --json 同口径：P3 直读 code/error，不解析 errors[] 文本）
  if (sub === 'waive-delivery' && result && !result.ok && Array.isArray(result.errors) && result.errors[0]) {
    result.code = result.errors[0].code || 'waive_delivery_failed'
    result.error = result.errors[0].error || result.errors[0].message || result.code
    if (result.errors[0].expected) { result.expected = result.errors[0].expected; result.actual = result.errors[0].actual }
  }
  const asJson = parsed.json || ctx.json === true
  if (asJson) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  } else if (sub === 'sync-main') {
    for (const b of result.branches || []) console.log(`${b.repo}: ${b.name} tip=${String(b.tip).slice(0, 8)} behindMain=${b.behindMain} diverged=${b.diverged} replayed=${(b.replayed || []).length}${Array.isArray(b.skipped) && b.skipped.length ? ` skipped=${b.skipped.length}（已在默认分支历史，不重复重放）` : ''}${Array.isArray(b.skippedEquivalent) && b.skippedEquivalent.length ? ` skippedEquivalent=${b.skippedEquivalent.length}（内容已等价存在于默认分支，已跳过）` : ''}${Array.isArray(b.skippedEquivalent) && b.skippedEquivalent.some((e) => e && e.reason === 'tree_equivalent') ? `（其中 tree_equivalent=${b.skippedEquivalent.filter((e) => e && e.reason === 'tree_equivalent').length}：分支树已与默认分支一致，整体跳过）` : ''}${b.noop ? ' noop' : ''}${b.alreadyMerged ? ' alreadyMerged' : ''}${b.fastForward ? ' fastForward' : ''}${b.delivery ? ` delivery=${b.delivery.state}${(b.delivery.pending || []).length ? ` pending=${b.delivery.pending.join(',')}` : ''}` : ''}${Array.isArray(b.conflicts) && b.conflicts.length ? ` conflicts=${b.conflicts.join(',')}` : ''}`)
    for (const e of result.errors || []) {
      console.error(`❌ ${e.repo}: [${e.code}] ${e.message}`)
      if (e.code === 'sync_main_conflict' && e.suggestion) console.error(`   → ${e.suggestion}`)
    }
    for (const w of result.warnings || []) console.warn(`⚠️  ${w}`)
  } else if (sub === 'merge-to-main') {
    for (const m of result.merged || []) console.log(`✅ ${m.repo}: ${m.status} ${String(m.commit || '').slice(0, 8)}${m.defaultBranchMode ? ` (${m.defaultBranchMode})` : ''}${m.evidence ? ` rounds=${(m.evidence.rounds || []).map((r) => r.deliveryRoundId).join(',') || '-'} assessed=${m.evidence.assessed}` : ''}`)
    for (const e of result.errors || []) {
      console.error(`❌ ${e.repo}: [${e.code}] ${e.message}`)
      // r7 D-030@v1：联验无效明细逐行透传（与归档门同 reason 字符串；--json 走结构化 errors[].reasons 不经此处）
      if (e.code === 'merge_joint_invalid' && Array.isArray(e.reasons)) {
        const seen = new Set()
        for (const r of e.reasons) { if (seen.has(r)) continue; seen.add(r); console.error(`     - ${r}`) }
        console.error('   → 恢复：修复子包交付/证据或父 QA 登记后重跑联合验收（父包 execute --done / accept-joint），再执行 merge-to-main')
      }
      // r8 D-033：每仓推进前完整重验失效（r7 merge_joint_changed_during_merge 统一并入）——reasons 透传此刻判定源结论
      if (e.code === 'merge_joint_invalidated_during_merge') {
        if (Array.isArray(e.reasons)) for (const r of e.reasons.slice(0, 5)) console.error(`     - ${r}`)
        console.error(`   → 联验在合入过程中失效${e.changed ? `（${e.changed} 被改写）` : ''}：本仓默认分支未推进${result.stopped === 'joint_invalidated' ? '，已停止后续仓写入' : ''}；已合入仓不自动回滚（需要时经 revert-merge 由用户裁决），核实后对各仓重跑 merge-to-main`)
      }
    }
    if (result.stopped === 'joint_invalidated') console.error(`⛔ stopped: joint_invalidated——后续仓未尝试（partialMerge 标 skipped）：${(result.skippedRepos || []).join('、') || '无'}`)
    if (result.mergeBaseDrifted) console.log('⚠️  mergeBaseDrifted: main HEAD 已推进（相对 joint-acceptance 记录）——须重 sync-main + 重跑联验（T17）')
    for (const p of result.partialMerge || []) console.log(`   partialMerge ${p.repo}: ${p.status}`)
    for (const w of result.warnings || []) console.warn(`⚠️  ${w}`)
    // r5（D-025@v1）后续引导：归档会把 master-branch.json 随目录迁入 archive/，之后集成分支不可再 sync/merge；already_merged 幂等重跑同样提示（审查 P3-1）
    if (result.ok && (result.merged || []).some((m) => m.status === 'merged' || m.status === 'already_merged')) console.log(`   → 后续：sillyspec master branch drop --change ${parentId} --repo <key>（清理集成分支，可选）；归档父包前须各仓集成交付已处置（status --json integrationBranches[].delivery.state ∈ none/fully_merged/waived；归档硬门阻断未处置交付）`)
  } else if (sub === 'waive-delivery') {
    if (result.ok) {
      if (result.waiver && !flags.revoke) console.log(`✅ ${result.approval?.approver ? `${result.approval.approver} ` : ''}已登记放弃交付审批：${repoKeys[0]} pending=${(result.pending || []).join(',') || '-'}（approval ${result.waiver.approvalRef} sha256=${String(result.waiver.approvalSha256 || '').slice(0, 12)}…）——该仓交付视为已处置（waived），归档/drop 放行；新轮次再交付将自动失效`)
      else console.log(`✅ 已撤销 ${repoKeys[0]} 的放弃交付审批（waiver）`)
    }
    for (const e of result.errors || []) console.error(`❌ ${e.repo ?? repoKeys[0]}: [${e.code}] ${e.error || e.message || e.code}`)
  } else if (sub === 'drop') {
    for (const d of result.dropped || []) console.log(`✅ dropped ${d.repo}${d.tag ? ` (tag ${d.tag})` : ''}${d.cleanupOnly ? '（仅清理分支，不构成 main 回退）' : ''}${d.deliveryWaived ? '（经正式放弃审批 waive-delivery 放行）' : ''}${d.delivery ? ` delivery=${d.delivery.state}` : ''}`)
    for (const r of result.refused || []) console.error(`🚫 refused ${r.repo}${r.code ? ` [${r.code}]` : ''}: ${r.reason}`)
    for (const e of result.errors || []) console.error(`❌ ${e.repo}: [${e.code}] ${e.message}`)
    for (const w of result.warnings || []) console.warn(`⚠️  ${w}`)
  }
  return result.ok ? 0 : 1
}

async function cancelChildCommand(args, ctx) {
  const parsed = parseMasterArgs(args)
  if (parsed.errors.length) {
    for (const e of parsed.errors) console.error(`❌ master cancel-child 参数错误：${e}`)
    return 1
  }
  const specBase = ctx.specBase
  const childDir = parsed.positionals[0] || null
  if (!childDir) {
    console.error('❌ 用法: sillyspec master cancel-child <childDir> --change <父包> --reason <文本> [--expect-round <rN-xxxxxxxx>] [--json]')
    return 1
  }
  const asJson = parsed.json || ctx.json === true
  if (!parsed.flags.reason) { console.error('❌ cancel-child 需 --reason <文本>'); return 1 }
  let parentId
  try { parentId = parsed.change || resolveParentId({ explicit: null, specBase }) } catch (e) { console.error(`❌ ${e.message}`); return 1 }
  let result
  try {
    result = await cancelChild({ cwd: ctx.dir, specBase, parentId, childDir, reason: parsed.flags.reason, expectRound: parsed.flags.expectRound || null })
  } catch (e) {
    console.error(`❌ master cancel-child 失败：${e && e.message ? e.message : e}`)
    return 1
  }
  if (asJson) process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  else if (result.ok) console.log(`✅ cancel-child ${result.childId}: roundState=${result.roundState}${result.deliveryRoundId ? ` deliveryRoundId=${result.deliveryRoundId}` : ''}`)
  else console.error(`❌ [${result.code || 'error'}] ${result.error || result.code || 'cancel-child 失败'}`)
  return result.ok ? 0 : 1
}

async function branchLifecycleCommand(bsub, args, ctx) {
  const parsed = parseMasterArgs(args)
  if (parsed.errors.length) {
    for (const e of parsed.errors) console.error(`❌ master branch ${bsub} 参数错误：${e}`)
    return 1
  }
  const specBase = ctx.specBase
  const flags = parsed.flags
  const asJson = parsed.json || ctx.json === true
  let parentId
  try { parentId = parsed.change || resolveParentId({ explicit: null, specBase }) } catch (e) { console.error(`❌ ${e.message}`); return 1 }
  let scopeError = null
  if (flags.allRepos) scopeError = { repo: flags.repo || null, code: 'repo_scope_all_forbidden', message: `${bsub} 不接受 --all-repos，请逐仓指定 --repo <key>` }
  else if (!flags.repo) scopeError = { repo: null, code: 'repo_scope_required', message: `${bsub} 需显式 --repo <key>` }
  if (scopeError) {
    const result = { ok: false, repos: flags.repo ? [flags.repo] : [], errors: [scopeError] }
    if (asJson) process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    else console.error(`❌ [${scopeError.code}] ${scopeError.message}`)
    return 1
  }
  const childId = Array.isArray(flags.children) && flags.children.length > 0 ? flags.children[0] : null
  let result
  try {
    if (bsub === 'revert-child') {
      if (!childId) { console.error('❌ revert-child 需 --child <childId>'); return 1 }
      result = await revertChild({ cwd: ctx.dir, specBase, parentId, childId, repoKey: flags.repo, expectTip: flags.expectTip || null, expectRound: flags.expectRound || null, integratedRound: flags.integratedRound || null })
    } else if (bsub === 'reinstate-child') {
      if (!childId) { console.error('❌ reinstate-child 需 --child <childId>'); return 1 }
      result = await reinstateChild({ cwd: ctx.dir, specBase, parentId, childId, repoKey: flags.repo, expectTip: flags.expectTip || null, expectRound: flags.expectRound || null, reason: flags.reason || null })
    } else if (bsub === 'revert-merge') {
      if (!flags.commit) { console.error('❌ revert-merge 需 --commit <mergeCommit>'); return 1 }
      result = await revertMerge({ cwd: ctx.dir, specBase, parentId, repoKey: flags.repo, commit: flags.commit, expectMainHead: flags.expectMainHead || null })
    } else { console.error(`❌ 未知 master branch 生命周期子命令：${bsub}`); return 1 }
  } catch (e) {
    console.error(`❌ master branch ${bsub} 失败：${e && e.message ? e.message : e}`)
    return 1
  }
  if (asJson) process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  else if (result && result.ok) console.log(`✅ master branch ${bsub} 完成${result.noop ? `（noop=${result.noop}）` : ''}`)
  else {
    if (result && (result.code || result.error)) console.error(`❌ [${result.code || 'error'}] ${result.error || result.code}`)
    for (const e of (result && Array.isArray(result.errors) ? result.errors : [])) {
      if (typeof e === 'string') console.error(`   ${e}`)
      else console.error(`   [${e.code || 'error'}] ${e.message || ''}`)
    }
  }
  return result && result.ok ? 0 : 1
}

async function syncChildrenBasesCommand(args, ctx) {
  const parsed = parseMasterArgs(args)
  if (parsed.errors.length) {
    for (const e of parsed.errors) console.error(`❌ master sync-children-bases 参数错误：${e}`)
    return 1
  }
  const specBase = ctx.specBase
  let parentId
  try { parentId = parsed.change || resolveParentId({ explicit: null, specBase }) } catch (e) { console.error(`❌ ${e.message}`); return 1 }
  const result = await syncChildrenBases({ cwd: ctx.dir, specBase, parentId, childIds: Array.isArray(parsed.flags.children) ? parsed.flags.children : null })
  const asJson = parsed.json || ctx.json === true
  if (asJson) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  } else {
    for (const c of result.children || []) {
      console.log(`${c.childId || c.childDir}: ${c.merged ? `merged syncedFrom=${String(c.syncedFrom?.tip || '').slice(0, 8)}` : `failed${Array.isArray(c.conflicts) && c.conflicts.length ? ` conflicts=${c.conflicts.join(',')}` : ''}${c.error ? ` ${c.error}` : ''}`}`)
    }
    for (const e of result.errors || []) console.error(`❌ ${e.childId || ''} [${e.code}] ${e.message}`)
  }
  return result.ok ? 0 : 1
}

/**
 * `sillyspec master ...` 入口（由 src/index.js `case 'master'` 调用）。
 * @param {{ args?: string[], dir?: string, specDir?: string|null, json?: boolean }} opts
 * @returns {Promise<number>} exit code
 */
export async function runMasterCli({ args = [], dir, specDir = null, json = false } = {}) {
  const sub = args[0]
  const cwd = dir || process.cwd()
  const specBase = resolveSpecDir(cwd, { specDir })
  const ctx = { dir: cwd, specDir, specBase, json: Boolean(json) }
  if (!sub || sub === 'help' || sub === '--help' || sub === '-h') {
    console.log('用法: sillyspec master <status|cancel-child|branch|start-child|sync-children-bases> [options]')
    console.log('  master status [--change <父包>] [--json] [--push]')
    console.log('  master cancel-child <childDir> --change <父包> --reason <文本> [--expect-round <rN-xxxxxxxx>] [--json]')
    console.log('  master branch create --change <父包> [--repo <key>] [--rebind] [--attest-child <childId>]')
    console.log('  master branch sync-main --change <父包> (--repo <key> | --all-repos) [--expect-tip <sha>] [--json]')
    console.log('  master branch merge-to-main --change <父包> --repo <key> [--expect-tip <sha>] [--expect-main-head <sha>] [--json]')
    console.log('  master branch drop --change <父包> --repo <key> [--force] [--expect-tip <sha>] [--json]')
    console.log('  master branch waive-delivery --change <父包> --repo <key> --approval <父包目录内 approvals/*.json> --reason <文本> [--expect-tip <sha>] [--revoke] [--json]')
    console.log('  master branch revert-child --change <父包> --child <childId> --repo <key> [--expect-tip <sha>] [--expect-round <r>] [--integrated-round <r>] [--json]')
    console.log('  master branch reinstate-child --change <父包> --child <childId> --repo <key> [--expect-tip <sha>] [--expect-round <r>] [--reason <文本>] [--json]')
    console.log('  master branch revert-merge --change <父包> --repo <key> --commit <sha> [--expect-main-head <sha>] [--json]')
    console.log('  master sync-children-bases --change <父包> [--child <id>…] [--json]')
    console.log('  master start-child <child> [--json]')
    return 0
  }
  if (sub === 'status') {
    return await runStatusCommand(args.slice(1), ctx)
  }
  if (sub === 'cancel-child') {
    return await cancelChildCommand(args.slice(1), ctx)
  }
  if (sub === 'branch') {
    const bsub = args[1]
    if (bsub === 'create') return await branchCreateCommand(args.slice(2), ctx)
    if (bsub === 'sync-main' || bsub === 'merge-to-main' || bsub === 'drop' || bsub === 'waive-delivery') return await branchOpsCommand(bsub, args.slice(2), ctx)
    if (bsub === 'revert-child' || bsub === 'reinstate-child' || bsub === 'revert-merge') return await branchLifecycleCommand(bsub, args.slice(2), ctx)
    console.error('❌ 用法: sillyspec master branch <create|sync-main|merge-to-main|drop|waive-delivery|revert-child|reinstate-child|revert-merge> --change <父包> [--repo <key>] [--rebind] [--attest-child <childId>] [--attest-answer <token>] [--force] [--json]')
    return 1
  }
  if (sub === 'sync-children-bases') {
    return await syncChildrenBasesCommand(args.slice(1), ctx)
  }
  if (sub === 'start-child') {
    return await startChildCommand(args.slice(1), ctx)
  }
  console.error(`❌ 未知 master 子命令：${sub}`)
  return 1
}
