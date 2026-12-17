/**
 * master-branch-ops.js — MASTER 集成分支命令族与共享 helpers
 * （2026-12-16-sillyspec-worktree-target-branch / T2；D-003@v1 字段分工、D-009@v1 方案 A 对象库 plumbing、
 * D-012@v1 四元组、D-013@v1 重放锚定 base）。
 *
 * 本模块只做「对象库」操作：不切主仓 checkout、不建临时 worktree、不产生 merge commit。
 * - 账本 helpers（masterBranchPath / loadMasterBranch / writeMasterBranch）：自 master-cli.js 迁出共享，
 *   schema 不变（T1 写 base/baseBindings/baseHistory/归属；T2 只写 integrated[]/lastMerge/lastJoint）。
 * - plumbingApplyToRef：临时 index（GIT_INDEX_FILE）+ git apply --cached --3way → write-tree → commit-tree
 *   → update-ref CAS，把 patch 落为目标分支 tip 之上的单父提交（主仓 index/工作区零触碰）。
 * - linearReplayOnto：以账本 branches[].base 为锚，git merge-tree --write-tree 逐提交线性重放到 onto 之上
 *   （无 merge commit；保留原 author/message；冲突/失祖 fail-closed 不推进 ref）。
 * - fourTupleCheck：读 joint-acceptance.json current 四元组（D-028@v1 / D-012@v1）逐项全等比较。
 *
 * 依赖方向：master-cli.js → 本模块（本模块不 import master-cli.js，避免循环）；命令层（syncMain /
 * mergeToMain / dropBranch / syncChildrenBases）由 task-04 追加。
 */
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { join, resolve, dirname, isAbsolute } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { git, gitQuiet } from './git-helper.js'
import { writeAtomicSync } from './fs-atomic.js'

const DEFAULT_GIT_TIMEOUT = 60000

/** 与 master-cli.js 同款 codedError（命令层/账本 helpers 共用）。 */
export function codedError(code, message) {
  const e = new Error(message || code)
  e.code = code
  return e
}

export function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) }

export function readJsonSafe(p) {
  try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null }
}

export function gitOut(cwd, args, opts = {}) {
  try { return String(gitQuiet(cwd, args, opts) ?? '').trim() } catch { return '' }
}

export function isAncestor(repoRoot, ancestor, descendant) {
  if (!repoRoot || !ancestor || !descendant) return false
  try { git(repoRoot, ['merge-base', '--is-ancestor', String(ancestor), String(descendant)]); return true } catch { return false }
}

/** 默认分支解析（与 master-cli.js 同口径）：origin/HEAD symbolic-ref → main → master；解析不到 null。 */
export function resolveDefaultBranch(repoRoot) {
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

export function sha256File(abs) {
  return createHash('sha256').update(readFileSync(abs)).digest('hex')
}

// ── 账本 helpers（自 master-cli.js:588-601 迁出；schema 不变）──────────────────────────────

export function masterBranchPath(parentDir) { return join(parentDir, 'master-branch.json') }

export function loadMasterBranch(parentDir, parentId) {
  const p = masterBranchPath(parentDir)
  if (!existsSync(p)) return { schemaVersion: 1, parent: parentId, branches: [], lastJoint: null }
  const j = readJsonSafe(p)
  if (!isPlainObject(j) || !Array.isArray(j.branches)) throw codedError('master_branch_corrupted', `master-branch.json 损坏：${p}`)
  if (!j.parent) j.parent = parentId
  return j
}

export function writeMasterBranch(parentDir, data) {
  writeAtomicSync(masterBranchPath(parentDir), JSON.stringify(data, null, 2) + '\n')
}

// ── plumbing：临时 index 落提交（方案 A，D-009@v1 / D-004@v1）──────────────────────────────

/** 临时 index 路径（os.tmpdir()，调用方 finally 清理）。 */
function tempIndexPath() {
  return join(tmpdir(), `sillyspec-tmp-index-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.idx`)
}

/** 子进程直跑 git（需要退出码/stderr 的场景：apply --cached、merge-tree）。 */
function runGitRaw(cwd, args, { env = null, timeout = DEFAULT_GIT_TIMEOUT, input = undefined } = {}) {
  try {
    const stdout = execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8', timeout, maxBuffer: 256 * 1024 * 1024, windowsHide: true,
      stdio: input === undefined ? ['ignore', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe'],
      ...(input === undefined ? {} : { input }),
      env: env ? { ...process.env, ...env, GIT_OPTIONAL_LOCKS: '0' } : { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    })
    return { status: 0, stdout, stderr: '' }
  } catch (e) {
    return { status: typeof e?.status === 'number' ? e.status : 1, stdout: String(e?.stdout ?? ''), stderr: String(e?.stderr ?? '') }
  }
}

/** 临时 index 下的未合并路径（apply --cached --3way 冲突面 / merge 冲突面）：`git ls-files -u` 去重。 */
export function listUnmergedPaths(repoRoot, env) {
  const out = gitOut(repoRoot, ['ls-files', '-u'], { env })
  const set = new Set()
  for (const line of out.split(/\r?\n/)) {
    const p = line.split('\t')[1]
    if (p) set.add(p)
  }
  return [...set]
}

/** 临时 index 相对 <against> 提交的变更面（name-status），供 manifest deleted[] / changed 记录。 */
function indexChangeSet(repoRoot, env, against) {
  const out = gitOut(repoRoot, ['diff', '--cached', '--name-status', against], { env })
  const added = [], modified = [], deleted = []
  for (const line of out.split(/\r?\n/)) {
    if (!line.trim()) continue
    const [st, ...rest] = line.split('\t')
    const p = rest[rest.length - 1]
    if (!p) continue
    if (st === 'A') added.push(p)
    else if (st === 'D') deleted.push(p)
    else modified.push(p)
  }
  return { added, modified, deleted }
}

/**
 * 把 patch 文件落为目标分支 tip 之上的单父提交（不切 checkout、不写主仓 index/工作区）。
 * @param {{ repoRoot: string, targetBranch: string, patchPaths: string[], message: string, author?: {name,email,date}? }} opts
 * @returns {{ ok: true, commit: string, tree: string, parent: string, files: {added:string[],modified:string[],deleted:string[]} }
 *          | { ok: false, code: 'target_branch_apply_conflict'|'target_branch_apply_failed'|'target_branch_cas_failed'|'target_branch_missing', conflicts?: string[], message?: string, commit?: string }}
 */
export function plumbingApplyToRef({ repoRoot, targetBranch, patchPaths, message, author = null }) {
  const tip = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${targetBranch}`])
  if (!tip) return { ok: false, code: 'target_branch_missing', message: `目标分支不存在：${targetBranch}` }
  if (!Array.isArray(patchPaths) || patchPaths.length === 0) return { ok: false, code: 'target_branch_apply_failed', message: 'patch 文件清单为空' }
  const tmpIndex = tempIndexPath()
  const env = { GIT_INDEX_FILE: tmpIndex }
  try {
    const rt = runGitRaw(repoRoot, ['read-tree', tip], { env })
    if (rt.status !== 0) return { ok: false, code: 'target_branch_apply_failed', message: rt.stderr.trim() || 'read-tree 失败' }
    const ap = runGitRaw(repoRoot, ['apply', '--cached', '--3way', ...patchPaths], { env })
    const conflicts = listUnmergedPaths(repoRoot, env)
    if (ap.status !== 0 || conflicts.length > 0) {
      if (conflicts.length > 0) return { ok: false, code: 'target_branch_apply_conflict', conflicts, message: ap.stderr.trim() }
      return { ok: false, code: 'target_branch_apply_failed', conflicts: [], message: (ap.stderr || ap.stdout).trim().slice(0, 2000) }
    }
    const files = indexChangeSet(repoRoot, env, tip)
    const tree = gitOut(repoRoot, ['write-tree'], { env })
    if (!tree) return { ok: false, code: 'target_branch_apply_failed', message: 'write-tree 失败' }
    const authorEnv = author && author.name ? { GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email || 'sillyspec@local', GIT_AUTHOR_DATE: author.date || '' } : {}
    const ct = runGitRaw(repoRoot, ['commit-tree', tree, '-p', tip], { env: { ...env, ...authorEnv }, input: message })
    const commit = ct.stdout.trim().split(/\r?\n/)[0]
    if (ct.status !== 0 || !commit) return { ok: false, code: 'target_branch_apply_failed', message: ct.stderr.trim() || 'commit-tree 失败' }
    const ur = runGitRaw(repoRoot, ['update-ref', `refs/heads/${targetBranch}`, commit, tip], { env })
    if (ur.status !== 0) return { ok: false, code: 'target_branch_cas_failed', commit, message: `update-ref CAS 失败（分支已被并发推进）：${ur.stderr.trim()}` }
    return { ok: true, commit, tree, parent: tip, files }
  } finally {
    try { if (existsSync(tmpIndex)) unlinkSync(tmpIndex) } catch { /* 临时 index 清理失败不掩盖主结果 */ }
  }
}

// ── plumbing：线性重放（sync-main 核心，D-013@v1）──────────────────────────────────────────

/** 解析 merge-tree 冲突输出：`CONFLICT (content): Merge conflict in <path>` → 去重路径。 */
export function parseMergeTreeConflicts(stdout) {
  const set = new Set()
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const m = /^CONFLICT \([^)]*\): Merge conflict in (.+)$/.exec(line.trim())
    if (m) set.add(m[1].trim())
  }
  return [...set]
}

/**
 * 以账本 `branches[].base` 为锚，把集成分支 `base..tip` 的提交逐个用 `git merge-tree --write-tree`
 * 重放到 `onto`（默认分支 HEAD）之上——线性、无 merge commit、保留原 author/message；全部成功才 update-ref CAS。
 * @returns {{ ok: true, newTip: string, oldTip: string, mapping: Array<{from:string,to:string,empty?:true}>, replayed: string[], noop?: true }
 *          | { ok: false, code: 'sync_main_base_orphaned'|'sync_main_conflict'|'integration_branch_missing'|'integration_branch_cas_failed'|'replay_base_missing', ... }}
 */
export function linearReplayOnto({ repoRoot, branch, base, onto }) {
  const tip = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])
  if (!tip) return { ok: false, code: 'integration_branch_missing', message: `集成分支不存在：${branch}` }
  if (!base || !onto) return { ok: false, code: 'sync_main_base_orphaned', message: '缺少 base 或 onto 锚点', base, onto, tip }
  if (!isAncestor(repoRoot, base, onto)) {
    return { ok: false, code: 'sync_main_base_orphaned', message: `base ${String(base).slice(0, 8)} 不是默认分支 HEAD ${String(onto).slice(0, 8)} 的祖先（main 历史被改写？）——不改 base/tip，请用户裁决丢弃重建`, base, onto, tip }
  }
  const commits = gitOut(repoRoot, ['rev-list', '--reverse', '--first-parent', `${base}..${tip}`]).split(/\r?\n/).filter(Boolean)
  let parent = onto
  const mapping = []
  const replayed = []
  for (const c of commits) {
    const cp = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${c}^`])
    if (!cp) return { ok: false, code: 'replay_base_missing', message: `提交 ${c.slice(0, 8)} 无父提交，无法确定重放基`, commit: c, tip }
    const mt = runGitRaw(repoRoot, ['merge-tree', '--write-tree', `--merge-base=${cp}`, parent, c])
    const tree = mt.stdout.split(/\r?\n/)[0].trim()
    const conflicts = parseMergeTreeConflicts(mt.stdout)
    if (mt.status !== 0 || conflicts.length > 0 || !tree) {
      return { ok: false, code: 'sync_main_conflict', commit: c, conflicts, message: mt.stderr.trim() || `重放 ${c.slice(0, 8)} 冲突`, tip }
    }
    const parentTree = gitOut(repoRoot, ['rev-parse', `${parent}^{tree}`])
    if (tree === parentTree) {
      // 空提交（重放后树与父相同）：不另建提交，映射到前一新提交（映射完整性优先）
      mapping.push({ from: c, to: parent, empty: true })
      continue
    }
    const an = gitOut(repoRoot, ['log', '-1', '--format=%an', c])
    const ae = gitOut(repoRoot, ['log', '-1', '--format=%ae', c])
    const ad = gitOut(repoRoot, ['log', '-1', '--format=%aD', c])
    const msg = gitOut(repoRoot, ['log', '-1', '--format=%B', c])
    const ct = runGitRaw(repoRoot, ['commit-tree', tree, '-p', parent], {
      env: { GIT_AUTHOR_NAME: an, GIT_AUTHOR_EMAIL: ae, GIT_AUTHOR_DATE: ad }, input: msg,
    })
    const nc = ct.stdout.trim().split(/\r?\n/)[0]
    if (ct.status !== 0 || !nc) return { ok: false, code: 'sync_main_conflict', commit: c, conflicts: [], message: ct.stderr.trim() || 'commit-tree 失败', tip }
    mapping.push({ from: c, to: nc })
    replayed.push(nc)
    parent = nc
  }
  if (parent === tip || commits.length === 0) {
    if (commits.length === 0 && parent !== tip) {
      // 集成分支无提交：tip 直接快进到 onto（仍是线性，无 merge commit）
      const ur = runGitRaw(repoRoot, ['update-ref', `refs/heads/${branch}`, parent, tip])
      if (ur.status !== 0) return { ok: false, code: 'integration_branch_cas_failed', message: ur.stderr.trim(), tip }
      return { ok: true, newTip: parent, oldTip: tip, mapping, replayed, fastForward: true }
    }
    return { ok: true, newTip: tip, oldTip: tip, mapping, replayed, noop: true }
  }
  const ur = runGitRaw(repoRoot, ['update-ref', `refs/heads/${branch}`, parent, tip])
  if (ur.status !== 0) return { ok: false, code: 'integration_branch_cas_failed', message: `update-ref CAS 失败（集成分支已被并发推进）：${ur.stderr.trim()}`, newTip: parent, oldTip: tip }
  return { ok: true, newTip: parent, oldTip: tip, mapping, replayed }
}

// ── 四元组重验（merge-to-main 前置，父包 D-028@v1 / D-012@v1）──────────────────────────────

/** 读 joint-acceptance.json current 四元组所需字段；缺失 → null（fail-closed 由调用方处理）。 */
export function readJointFourTuple(specBase, parentId) {
  const p = join(specBase, 'changes', parentId, 'joint-acceptance.json')
  if (!existsSync(p)) return { joint: null, current: null, missing: ['joint_acceptance'] }
  const j = readJsonSafe(p)
  const cur = j && isPlainObject(j) ? j.current : null
  if (!cur) return { joint: j, current: null, missing: ['current'] }
  const missing = []
  if (!isPlainObject(cur.mainHeadAtJoint)) missing.push('mainHeadAtJoint')
  if (!isPlainObject(cur.integrationTipAtJoint)) missing.push('integrationTipAtJoint')
  if (!Array.isArray(cur.childDeliveryRounds)) missing.push('childDeliveryRounds')
  if (!Array.isArray(cur.evidenceRefs)) missing.push('evidenceRefs')
  return { joint: j, current: cur, missing }
}

/**
 * 四元组全等比较：mainHeadAtJoint[repo] == 默认分支当前 HEAD；integrationTipAtJoint[repo] == 集成分支当前 tip；
 * childDeliveryRounds == 各子包 master-ownership 当前轮次；evidenceRefs 文件 sha256 未变。
 * @returns {{ ok: boolean, code: 'joint_four_tuple_missing'|'merge_four_tuple_mismatch'|null, mismatches: Array<object>, defBranch?: string, defHead?: string, tip?: string }}
 */
export function fourTupleCheck({ specBase, parentId, repoKey = 'main', repoRoot, branchRecord = null }) {
  const { current, missing } = readJointFourTuple(specBase, parentId)
  if (!current || missing.length > 0) {
    return { ok: false, code: 'joint_four_tuple_missing', mismatches: [{ which: 'joint-acceptance.json', reason: `四元组字段缺失：${missing.join('、') || 'current'}` }] }
  }
  const mismatches = []
  const defBranch = resolveDefaultBranch(repoRoot)
  const defHead = defBranch ? gitOut(repoRoot, ['rev-parse', '--verify', `refs/heads/${defBranch}`]) : null
  if (!defHead) mismatches.push({ which: 'defaultBranch', reason: `仓 ${repoKey} 默认分支不可解析` })
  const expMain = current.mainHeadAtJoint[repoKey]
  if (!expMain) mismatches.push({ which: 'mainHeadAtJoint', repo: repoKey, reason: '联验记录缺该仓键' })
  else if (defHead && expMain !== defHead) mismatches.push({ which: 'mainHeadAtJoint', repo: repoKey, expected: expMain, actual: defHead, mergeBaseDrifted: true })
  const tip = branchRecord?.name ? gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${branchRecord.name}`]) : null
  const expTip = current.integrationTipAtJoint[repoKey]
  if (!expTip) mismatches.push({ which: 'integrationTipAtJoint', repo: repoKey, reason: '联验记录缺该仓键' })
  else if (!tip) mismatches.push({ which: 'integrationTipAtJoint', repo: repoKey, reason: '集成分支不存在', expected: expTip })
  else if (expTip !== tip) mismatches.push({ which: 'integrationTipAtJoint', repo: repoKey, expected: expTip, actual: tip })
  // 各子包当前轮次（master.json active.children → dir → master-ownership.json）
  const master = readJsonSafe(join(specBase, 'changes', parentId, 'master.json'))
  const children = Array.isArray(master?.active?.children) ? master.active.children : []
  for (const r of current.childDeliveryRounds) {
    const child = children.find((c) => c && c.id === r.childId)
    const own = child?.dir ? readJsonSafe(join(specBase, 'changes', child.dir, 'master-ownership.json')) : null
    const curRound = own?.deliveryRoundId ?? null
    if (curRound !== r.deliveryRoundId || own?.roundState !== 'delivered') {
      mismatches.push({ which: 'childDeliveryRounds', childId: r.childId, expected: r.deliveryRoundId, actual: curRound, roundState: own?.roundState ?? null })
    }
  }
  for (const r of current.evidenceRefs) {
    const abs = join(specBase, String(r?.path ?? ''))
    if (!r?.path || !existsSync(abs)) { mismatches.push({ which: 'evidenceRefs', path: r?.path, reason: 'missing' }); continue }
    if (!/^[a-f0-9]{64}$/.test(String(r.sha256 || ''))) { mismatches.push({ which: 'evidenceRefs', path: r.path, reason: 'sha256_invalid' }); continue }
    const actual = sha256File(abs)
    if (actual !== r.sha256) mismatches.push({ which: 'evidenceRefs', path: r.path, expected: r.sha256, actual })
  }
  return { ok: mismatches.length === 0, code: mismatches.length ? 'merge_four_tuple_mismatch' : null, mismatches, defBranch, defHead, tip }
}

// ── 命令层（task-04：syncMain / mergeToMain / dropBranch / syncChildrenBases）──────────────────

/** 仓根解析（与 master-cli.js loadRepoRoots 同口径：main=主仓根；其余按 local.yaml repos 注册表）。 */
async function repoRootsForOps({ cwd, specBase }) {
  const roots = { main: resolve(cwd) }
  try {
    const { parseRepoRegistry } = await import('./stages/plan-postcheck.js')
    const reg = parseRepoRegistry(readFileSync(join(specBase, 'local.yaml'), 'utf8'))
    if (reg && typeof reg.forEach === 'function') {
      for (const [key, p] of reg.entries()) {
        if (!key || typeof p !== 'string' || !p) continue
        roots[key] = isAbsolute(p) ? resolve(p) : resolve(dirname(specBase), p)
      }
    }
  } catch { /* local.yaml 缺失/解析失败 → 仅 main（该仓解析失败由调用方 fail-closed） */ }
  return roots
}

const MAIN_LOCK_FN = () => import('./worktree-apply.js').then((m) => m.withMainRepoLock)

/**
 * `master branch sync-main --change <parentId> [--repo <key>]`（D-013@v1 / R10-g-T2）。
 * 主仓锁内逐仓：报告 behind/diverged；默认分支 HEAD 不是 tip 祖先 → 以 `branches[].base` 为锚
 * linearReplayOnto 线性重放到 defHead 之上（无 merge commit），更新 tip 与 integrated[].commit 重映射
 * （累计 rebasedFrom[]）；base 失祖 → fail-closed sync_main_base_orphaned（不改 base/tip）。
 * @returns {Promise<{ok:boolean, branches:Array<object>, errors:Array<object>, warnings:string[]}>}
 */
export async function syncMain({ cwd, specBase, parentId, repoKey = null }) {
  const out = { ok: true, branches: [], errors: [], warnings: [] }
  try {
    const withMainRepoLock = await MAIN_LOCK_FN()
    await withMainRepoLock(cwd, parentId, 'master-sync-main', async () => {
      const parentDir = join(specBase, 'changes', parentId)
      const mb = loadMasterBranch(parentDir, parentId)
      const roots = await repoRootsForOps({ cwd, specBase })
      const targets = (mb.branches || []).filter((b) => b && (!repoKey || b.repo === repoKey))
      if (targets.length === 0) { out.errors.push({ repo: repoKey || 'all', code: 'integration_branch_missing', message: 'master-branch.json 无匹配分支记录' }); return }
      let changed = false
      for (const rec of targets) {
        const rr = roots[rec.repo]
        if (!rr || !existsSync(rr)) { out.errors.push({ repo: rec.repo, code: 'repo_unavailable', message: `仓 ${rec.repo} 不可达（未注册或路径失效）` }); continue }
        const defBranch = resolveDefaultBranch(rr)
        const defHead = defBranch ? gitOut(rr, ['rev-parse', '--verify', '--quiet', `refs/heads/${defBranch}`]) : ''
        const tip = gitOut(rr, ['rev-parse', '--verify', '--quiet', `refs/heads/${rec.name}`])
        if (!tip) { out.errors.push({ repo: rec.repo, code: 'integration_branch_missing', message: `集成分支 ${rec.name} 不存在（不自动重建）` }); continue }
        if (!defHead) { out.errors.push({ repo: rec.repo, code: 'default_branch_unresolved', message: `仓 ${rec.repo} 默认分支不可解析` }); continue }
        const behindMain = Number(gitOut(rr, ['rev-list', '--count', `${rec.name}..${defBranch}`]) || 0)
        const ahead = Number(gitOut(rr, ['rev-list', '--count', `${defBranch}..${rec.name}`]) || 0)
        const info = { repo: rec.repo, name: rec.name, base: rec.base || null, tip, behind: behindMain, behindMain, diverged: behindMain > 0 && ahead > 0, replayed: [] }
        if (isAncestor(rr, defHead, tip)) { out.branches.push(info); continue }
        const r = linearReplayOnto({ repoRoot: rr, branch: rec.name, base: rec.base, onto: defHead })
        if (!r.ok) {
          out.errors.push({ repo: rec.repo, code: r.code, message: r.message || r.code, ...(Array.isArray(r.conflicts) && r.conflicts.length ? { conflicts: r.conflicts } : {}) })
          if (Array.isArray(r.conflicts) && r.conflicts.length) info.conflicts = r.conflicts
          out.branches.push(info)
          continue
        }
        const map = new Map((r.mapping || []).map((m) => [m.from, m.to]))
        for (const int of (rec.integrated || [])) {
          if (!int || !int.commit) continue
          if (map.has(int.commit)) {
            const to = map.get(int.commit)
            if (to && to !== int.commit) {
              int.rebasedFrom = Array.isArray(int.rebasedFrom) ? [...int.rebasedFrom, int.commit] : [int.commit]
              int.commit = to
            }
          } else if (!r.noop && !r.fastForward) {
            out.warnings.push(`integrated_anchor_not_in_replay:${int.childId}`)
          }
        }
        rec.tip = r.newTip
        changed = true
        info.tip = r.newTip
        info.replayed = r.mapping || []
        if (r.fastForward) info.fastForward = true
        if (r.noop) info.noop = true
        out.branches.push(info)
      }
      if (changed) writeMasterBranch(parentDir, mb)
    })
  } catch (e) {
    out.errors.push({ repo: repoKey || 'all', code: e && e.code ? e.code : 'sync_main_failed', message: e && e.message ? e.message : String(e) })
  }
  out.ok = out.errors.length === 0
  return out
}

/**
 * `master branch merge-to-main --change <parentId> [--repo <key>]`（父包 D-028@v1 / D-007@v1 / R10-f-T2）。
 * 主仓锁内逐仓：fourTupleCheck 全等才合入；merge-tree 算树 → 单父 commit-tree（parent=mainHead）→
 * update-ref CAS（main 侧线性、无 merge commit）；逐仓 lastMerge{status,commit,at}；部分失败 partialMerge[] 不自动回滚（T16）。
 * @returns {Promise<{ok:boolean, merged:Array<object>, partialMerge:Array<object>, mergeBaseDrifted:boolean, mismatches:Array<object>, errors:Array<object>, warnings:string[]}>}
 */
export async function mergeToMain({ cwd, specBase, parentId, repoKey = null }) {
  const out = { ok: true, merged: [], partialMerge: [], mergeBaseDrifted: false, mismatches: [], errors: [], warnings: [] }
  try {
    const withMainRepoLock = await MAIN_LOCK_FN()
    await withMainRepoLock(cwd, parentId, 'master-merge-to-main', async () => {
      const parentDir = join(specBase, 'changes', parentId)
      const mb = loadMasterBranch(parentDir, parentId)
      const roots = await repoRootsForOps({ cwd, specBase })
      const targets = (mb.branches || []).filter((b) => b && (!repoKey || b.repo === repoKey))
      if (targets.length === 0) { out.errors.push({ repo: repoKey || 'all', code: 'integration_branch_missing', message: 'master-branch.json 无匹配分支记录' }); return }
      let changed = false
      const nowIso = () => new Date().toISOString()
      for (const rec of targets) {
        const rr = roots[rec.repo]
        if (!rr || !existsSync(rr)) { out.errors.push({ repo: rec.repo, code: 'repo_unavailable', message: `仓 ${rec.repo} 不可达` }); continue }
        const defBranch = resolveDefaultBranch(rr)
        const curDefHead = defBranch ? gitOut(rr, ['rev-parse', '--verify', '--quiet', `refs/heads/${defBranch}`]) : ''
        // 幂等：该仓已 merged 且 commit 已进默认分支历史 → 跳过
        if (rec.lastMerge && rec.lastMerge.status === 'merged' && rec.lastMerge.commit && curDefHead && isAncestor(rr, rec.lastMerge.commit, curDefHead)) {
          out.merged.push({ repo: rec.repo, commit: rec.lastMerge.commit, status: 'already_merged' })
          continue
        }
        const ft = fourTupleCheck({ specBase, parentId, repoKey: rec.repo, repoRoot: rr, branchRecord: rec })
        if (!ft.ok) {
          const mainMismatch = (ft.mismatches || []).find((m) => m.which === 'mainHeadAtJoint')
          if (mainMismatch && mainMismatch.mergeBaseDrifted) out.mergeBaseDrifted = true
          out.mismatches.push(...(ft.mismatches || []).map((m) => ({ repo: rec.repo, ...m })))
          out.errors.push({ repo: rec.repo, code: ft.code, message: `四元组重验未通过：${JSON.stringify(ft.mismatches).slice(0, 400)}` })
          rec.lastMerge = { status: 'failed', error: ft.code, at: nowIso() }
          changed = true
          continue
        }
        if (!ft.tip || !ft.defHead || !ft.defBranch) {
          out.errors.push({ repo: rec.repo, code: 'missing_refs', message: 'tip 或默认分支 HEAD 缺失' })
          rec.lastMerge = { status: 'failed', error: 'missing_refs', at: nowIso() }
          changed = true
          continue
        }
        const mt = runGitRaw(rr, ['merge-tree', '--write-tree', ft.defHead, ft.tip])
        const tree = mt.stdout.split(/\r?\n/)[0].trim()
        const conflicts = parseMergeTreeConflicts(mt.stdout)
        if (mt.status !== 0 || conflicts.length > 0 || !tree) {
          const msg = `merge-tree 冲突/失败：${conflicts.join(', ') || mt.stderr.trim().slice(0, 300)}`
          out.errors.push({ repo: rec.repo, code: 'merge_conflict', message: msg, ...(conflicts.length ? { conflicts } : {}) })
          rec.lastMerge = { status: 'failed', error: msg.slice(0, 500), at: nowIso() }
          changed = true
          continue
        }
        const msgText = `feat(master): merge ${rec.name} → ${ft.defBranch}（${parentId}，四元组重验通过）`
        const ct = runGitRaw(rr, ['commit-tree', tree, '-p', ft.defHead], { input: msgText })
        const newCommit = ct.stdout.trim().split(/\r?\n/)[0]
        if (ct.status !== 0 || !newCommit) {
          out.errors.push({ repo: rec.repo, code: 'commit_tree_failed', message: ct.stderr.trim().slice(0, 300) })
          rec.lastMerge = { status: 'failed', error: 'commit_tree_failed', at: nowIso() }
          changed = true
          continue
        }
        const ur = runGitRaw(rr, ['update-ref', `refs/heads/${ft.defBranch}`, newCommit, ft.defHead])
        if (ur.status !== 0) {
          out.errors.push({ repo: rec.repo, code: 'merge_cas_failed', message: `默认分支 update-ref CAS 失败（被并发推进）：${ur.stderr.trim().slice(0, 200)}` })
          rec.lastMerge = { status: 'failed', error: 'merge_cas_failed', at: nowIso() }
          changed = true
          continue
        }
        rec.lastMerge = { status: 'merged', commit: newCommit, at: nowIso() }
        changed = true
        out.merged.push({ repo: rec.repo, commit: newCommit, status: 'merged' })
      }
      if (changed) writeMasterBranch(parentDir, mb)
    })
  } catch (e) {
    out.errors.push({ repo: repoKey || 'all', code: e && e.code ? e.code : 'merge_to_main_failed', message: e && e.message ? e.message : String(e) })
  }
  if (out.merged.length > 0 && out.errors.length > 0) {
    out.partialMerge = [
      ...out.merged.map((m) => ({ repo: m.repo, status: m.status })),
      ...out.errors.map((e) => ({ repo: e.repo, status: 'failed' })),
    ]
  }
  out.ok = out.errors.length === 0
  return out
}

/**
 * `master branch drop --change <parentId> [--force] [--repo <key>]`（R10-i-T2 / D-014@v1）。
 * 有未合入交付（integrated[] 有记录且 lastMerge 非 merged）时拒删；--force 先打 tag 锚
 * `sillyspec-drop-<parentId>-<repo>-<YYYYMMDDTHHMMSSZ>` 再删分支并删除 branches[] 中该 repo 条目。
 * @returns {Promise<{ok:boolean, dropped:Array<object>, refused:Array<object>, errors:Array<object>, warnings:string[]}>}
 */
export async function dropBranch({ cwd, specBase, parentId, repoKey = null, force = false }) {
  const out = { ok: true, dropped: [], refused: [], errors: [], warnings: [] }
  try {
    const withMainRepoLock = await MAIN_LOCK_FN()
    await withMainRepoLock(cwd, parentId, 'master-branch-drop', async () => {
      const parentDir = join(specBase, 'changes', parentId)
      const mb = loadMasterBranch(parentDir, parentId)
      const roots = await repoRootsForOps({ cwd, specBase })
      const targets = (mb.branches || []).filter((b) => b && (!repoKey || b.repo === repoKey))
      if (targets.length === 0) { out.errors.push({ repo: repoKey || 'all', code: 'integration_branch_missing', message: 'master-branch.json 无匹配分支记录' }); return }
      let changed = false
      for (const rec of targets) {
        const rr = roots[rec.repo]
        if (!rr || !existsSync(rr)) { out.errors.push({ repo: rec.repo, code: 'repo_unavailable', message: `仓 ${rec.repo} 不可达` }); continue }
        const unmerged = Array.isArray(rec.integrated) && rec.integrated.length > 0 && (!rec.lastMerge || rec.lastMerge.status !== 'merged')
        if (unmerged && !force) {
          out.refused.push({ repo: rec.repo, reason: '有未合入交付（integrated[] 有记录且 lastMerge 非 merged）——须 --force（并打 tag 锚）' })
          continue
        }
        const tip = gitOut(rr, ['rev-parse', '--verify', '--quiet', `refs/heads/${rec.name}`])
        let tag = null
        if (force && tip) {
          const ts = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
          tag = `sillyspec-drop-${parentId}-${rec.repo}-${ts}`
          const tr = runGitRaw(rr, ['tag', tag, tip])
          if (tr.status !== 0) { out.errors.push({ repo: rec.repo, code: 'tag_failed', message: tr.stderr.trim().slice(0, 300) }); continue }
        } else if (force && !tip) {
          out.warnings.push(`drop_tag_skipped:${rec.repo}:branch_missing`)
        }
        if (tip) {
          const dr = runGitRaw(rr, ['branch', '-D', rec.name])
          if (dr.status !== 0) { out.errors.push({ repo: rec.repo, code: 'branch_delete_failed', message: dr.stderr.trim().slice(0, 300) }); continue }
        } else {
          out.warnings.push(`branch_missing:${rec.repo}（账本有记录但分支缺失，仅删账本条目）`)
        }
        const idx = mb.branches.indexOf(rec)
        if (idx >= 0) { mb.branches.splice(idx, 1); changed = true }
        out.dropped.push({ repo: rec.repo, ...(tag ? { tag } : {}) })
      }
      if (changed) writeMasterBranch(parentDir, mb)
    })
  } catch (e) {
    out.errors.push({ repo: repoKey || 'all', code: e && e.code ? e.code : 'branch_drop_failed', message: e && e.message ? e.message : String(e) })
  }
  out.ok = out.errors.length === 0 && out.refused.length === 0
  return out
}

/**
 * `master sync-children-bases --change <parentId> [--child <id>…]`（R10-d-T2 批量形态）。
 * 逐受管子包走 WorktreeManager.syncBase 同一路径并汇总；单个失败不吞。
 * @returns {Promise<{ok:boolean, children:Array<object>, errors:Array<object>}>}
 */
export async function syncChildrenBases({ cwd, specBase, parentId, childIds = null }) {
  const out = { ok: true, children: [], errors: [] }
  const parentDir = join(specBase, 'changes', parentId)
  const from = `sillyspec/master/${parentId}`
  const master = readJsonSafe(join(parentDir, 'master.json'))
  const kids = (master && master.active && Array.isArray(master.active.children)) ? master.active.children : []
  if (kids.length === 0) { out.errors.push({ childId: null, code: 'no_children', message: `master.json active.children 为空（${parentId}）` }); out.ok = false; return out }
  const { WorktreeManager } = await import('./worktree.js')
  const wm = new WorktreeManager({ cwd })
  for (const k of kids) {
    if (!k || !k.dir) continue
    if (Array.isArray(childIds) && childIds.length > 0 && !childIds.includes(k.id) && !childIds.includes(k.dir)) continue
    let r
    try { r = wm.syncBase(k.dir, { from, specBase }) } catch (e) { r = { merged: false, conflicts: [], error: e && e.message ? e.message : String(e), code: e && e.code ? e.code : 'sync_base_failed' } }
    out.children.push({ childId: k.id || null, childDir: k.dir, ...r })
    if (!r.merged) {
      out.ok = false
      out.errors.push({ childId: k.id || null, code: r.code || 'sync_base_failed', message: r.error || (Array.isArray(r.conflicts) && r.conflicts.length ? `conflicts: ${r.conflicts.join(', ')}` : 'sync-base 失败') })
    }
  }
  return out
}
