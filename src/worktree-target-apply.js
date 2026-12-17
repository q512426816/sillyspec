/**
 * worktree-target-apply.js — `worktree apply <change> --target-branch <集成分支>`（L1 单子包集成）
 * （2026-12-16-sillyspec-worktree-target-branch task-03；D-004@v1 / D-005@v1 / D-009@v1 / D-014@v1；
 * 父包 D-029@v2 / D-034@v1③）。
 *
 * 方案 A（对象库 plumbing）：子包 worktree 的交付 patch 经 plumbingApplyToRef 落到集成分支 tip 之上
 * （临时 index + apply --cached --3way + write-tree + commit-tree + update-ref CAS）——
 * 不切主仓 checkout、不写主仓 index/工作区；主仓工作区与暂存区零触碰。
 *
 * 写入面：
 * - apply-manifest.json（子包变更目录）：+ deliveryRoundId（子包 master-ownership）/ deleted[]（删除面）/ repo；
 *   files[].sha256 = 落分支后 blob 原始字节指纹（与 T1 blobSha256At 同基，liveness 核验直接可比）。
 * - master-branch.json.branches[repo].integrated[]：{ childId, deliveryRoundId, repo, commit, at }
 *   （写入前校验 deliveryRoundId == 子包当前轮次 ∧ roundState=delivered；commit == 本次 apply 产物）。
 *
 * 依赖方向：本模块单向 import worktree-apply.js（writeApplyManifest 以外的导出）；applyWorktree 命中
 * targetBranch 时在函数内动态 import 本模块（无模块级环，plan 审查 G7）。
 */
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve as pathResolve, dirname, isAbsolute } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { git, gitQuiet } from './git-helper.js'
import { writeAtomicSync } from './fs-atomic.js'
import { resolveSpecDir } from './run/shared.js'
import { WorktreeManager } from './worktree.js'
import { getCrossWorktreeMeta } from './worktree-cross.js'
import {
  withMainRepoLock, filterDeliverableFiles, resolveApplyAllowSet, resolvePatchFiles, chunkPaths,
  classifyAllowListViolations,
} from './worktree-apply.js'
import { loadMasterBranch, writeMasterBranch, plumbingApplyToRef, readJsonSafe, gitOut } from './master-branch-ops.js'

const ROUND_ID_RE = /^r(\d+)-[0-9a-f]{8}$/

function sha256Buf(buf) { return createHash('sha256').update(buf).digest('hex') }

/** 与 master-cli.js loadRepoRoots 同口径的仓根解析（main=主仓；其余按 local.yaml repos 注册表）。 */
async function loadRepoRoots({ specBase, cwd }) {
  const roots = { main: pathResolve(cwd) }
  try {
    const { parseRepoRegistry } = await import('./stages/plan-postcheck.js')
    const reg = parseRepoRegistry(readFileSync(join(specBase, 'local.yaml'), 'utf8'))
    if (reg && typeof reg.forEach === 'function') {
      for (const [key, p] of reg.entries()) {
        if (!key || typeof p !== 'string' || !p) continue
        roots[key] = isAbsolute(p) ? pathResolve(p) : pathResolve(dirname(specBase), p)
      }
    }
  } catch { /* local.yaml 解析失败按无注册仓（该仓解析失败由调用方 fail-closed） */ }
  return roots
}

/** 生成 worktree 交付 patch（tracked diff --binary base + untracked add/diff --cached/reset，Buffer 聚合；与主仓 step7 同款）。 */
function buildWorktreePatch({ worktreePath, deliverableBase, patchFiles }) {
  const tmpDir = mkdtempSync(join(tmpdir(), 'sillyspec-target-apply-'))
  const patchPath = join(tmpDir, 'apply.patch')
  const inTree = new Set((gitQuiet(worktreePath, ['ls-tree', '-r', '--name-only', deliverableBase]) || '').split('\n').filter(Boolean))
  const inIndexRaw = patchFiles.length > 0 ? (gitQuiet(worktreePath, ['ls-files', '--', ...patchFiles]) || '') : ''
  const inIndex = new Set(inIndexRaw.split('\n').filter(Boolean))
  const trackedFiles = patchFiles.filter((f) => inTree.has(f) || inIndex.has(f))
  const untrackedPatchFiles = patchFiles.filter((f) => !trackedFiles.includes(f))
  const parts = []
  try {
    if (trackedFiles.length > 0) {
      for (const batch of chunkPaths(trackedFiles)) parts.push(git(worktreePath, ['diff', '--binary', deliverableBase, '--', ...batch], { encoding: 'buffer', timeout: 60000 }))
    }
    if (untrackedPatchFiles.length > 0) {
      for (const batch of chunkPaths(untrackedPatchFiles)) git(worktreePath, ['add', '--', ...batch])
      try {
        for (const batch of chunkPaths(untrackedPatchFiles)) parts.push(git(worktreePath, ['diff', '--binary', '--cached', '--', ...batch], { encoding: 'buffer', timeout: 60000 }))
      } finally {
        for (const batch of chunkPaths(untrackedPatchFiles)) gitQuiet(worktreePath, ['reset', 'HEAD', '--', ...batch])
      }
    }
  } finally { /* tmpDir 由调用方清理 */ }
  const content = Buffer.concat(parts)
  if (content.length === 0) { try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ } return { patchPath: null, tmpDir: null, bytes: 0 } }
  writeFileSync(patchPath, content)
  return { patchPath, tmpDir, bytes: content.length }
}

/** 写 apply-manifest.json（target-branch 形态）：files[].sha256 = 落分支后 blob 原始字节（T1 blobSha256At 同基）。 */
function writeTargetApplyManifest({ repoRoot, specBase, changeName, repo, targetBranch, commit, baseHash, changedFiles, deletedFiles, deliveryRoundId }) {
  const changeDir = join(specBase, 'changes', changeName)
  const files = []
  for (const f of changedFiles) {
    if (deletedFiles.includes(f)) continue
    let sha256 = null
    try { sha256 = sha256Buf(git(repoRoot, ['show', `${commit}:${f}`], { encoding: 'buffer' })) } catch { sha256 = null }
    files.push(sha256 ? { path: f, sha256 } : { path: f, sha256: null, missing: true })
  }
  const manifest = {
    schemaVersion: 1,
    change: changeName,
    appliedAt: new Date().toISOString(),
    baseHash: baseHash || null,
    branch: targetBranch,
    branchTip: commit,
    repo,
    files,
    deliveryRoundId: deliveryRoundId ?? null,
    deleted: [...deletedFiles],
    target: 'integration-branch',
  }
  writeAtomicSync(join(changeDir, 'apply-manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  return files
}

/** overlap --against（task-05 落地前可选：模块未导出则跳过并留 warning）。 */
async function detectOverlaps({ cwd, specBase, branch }) {
  try {
    const mod = await import('./overlap-detect.js')
    if (typeof mod.detectOverlapsAgainstBranch !== 'function') return { overlaps: [], warnings: ['overlap --against 尚未落地（task-05），跳过重叠检测'] }
    const r = mod.detectOverlapsAgainstBranch({ cwd, specBase, branch })
    return { overlaps: Array.isArray(r?.overlaps) ? r.overlaps : [], warnings: r?.warnings || [] }
  } catch (e) { return { overlaps: [], warnings: [`重叠检测不可用（advisory 面静默退化）：${e.message}`] } }
}

/**
 * apply --target-branch 主流程。
 * @returns {Promise<{ ok: boolean, changeName, targetBranch, checkOnly, errors: string[], warnings: string[], conflicts: string[], overlaps: Array<{path,children}>, changedFiles: string[], deletedFiles: string[], commit?: string, integrated?: object, applyManifest?: string }>}
 */
export async function applyToTargetBranch(changeName, { cwd, checkOnly = false, targetBranch = null, ctx = null } = {}) {
  const projectRoot = cwd || process.cwd()
  const result = { ok: false, changeName, targetBranch, checkOnly, errors: [], warnings: [], conflicts: [], overlaps: [], changedFiles: [], deletedFiles: [] }
  const specBase = (ctx?.platformOpts?.specRoot) || resolveSpecDir(projectRoot) || join(projectRoot, '.sillyspec')
  const changeDir = join(specBase, 'changes', changeName)
  const own = readJsonSafe(join(changeDir, 'master-ownership.json'))
  if (!own || typeof own !== 'object' || !own.parentId || !own.childId) {
    result.errors.push(`not_managed_child：${changeName} 不是受管子包（缺 master-ownership.json 或 parent/child 缺失）——apply --target-branch 只对 MASTER 子包写 integrated[]；普通变更请走不带 --target-branch 的 apply`)
    return result
  }
  if (own.roundState !== 'delivered' || !ROUND_ID_RE.test(String(own.deliveryRoundId || ''))) {
    result.errors.push(`child_not_delivered：子包 ${own.childId} 当前 roundState=${own.roundState ?? 'none'} deliveryRoundId=${own.deliveryRoundId ?? 'none'}——L1 集成只对已签发轮次（delivered）的子包开放`)
    return result
  }
  const parentId = own.parentId
  const parentDir = join(specBase, 'changes', parentId)
  const mb = loadMasterBranch(parentDir, parentId)
  const branchName = targetBranch || `sillyspec/master/${parentId}`
  const entry = (mb.branches || []).find((b) => b && b.name === branchName)
  if (!entry) {
    result.errors.push(`target_branch_not_in_ledger：${parentDir}/master-branch.json 无 branches[].name=${branchName} 记录——先 sillyspec master branch create --change ${parentId}`)
    return result
  }
  const repoKey = entry.repo || 'main'
  const roots = await loadRepoRoots({ specBase, cwd: projectRoot })
  const repoRoot = roots[repoKey]
  if (!repoRoot || !existsSync(repoRoot)) {
    result.errors.push(`repo_unavailable：仓 ${repoKey} 不可达（main=主仓；其余须在 local.yaml repos 注册）`)
    return result
  }
  // 归属互证（T1 口径）：分支在场 ∧ git config 归属 = parentId
  const tip = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${branchName}`])
  if (!tip) { result.errors.push(`integration_branch_missing：仓 ${repoKey} 无分支 ${branchName}（账本有记录但分支缺失——不自动重建）`); return result }
  const ownerCfg = gitOut(repoRoot, ['config', '--get', `branch.${branchName}.sillyspec-master-parent`])
  if (ownerCfg !== parentId) { result.errors.push(`target_branch_unowned：分支 ${branchName} 归属标记=${ownerCfg || '无'} ≠ ${parentId}——拒绝把交付落到无归属分支`); return result }
  // 交付面来源：主仓 worktree 或跨仓 worktree（按 repoKey）
  let worktreePath = null; let deliverableBase = null
  if (repoKey === 'main') {
    const wm = new WorktreeManager({ cwd: projectRoot })
    const meta = wm.getMeta(changeName)
    if (!meta || !meta.worktreePath || !existsSync(meta.worktreePath)) {
      result.errors.push(`worktree_missing：子包 ${changeName} 的主仓 worktree 不在场（已 apply/cleanup？）——apply --target-branch 须在 worktree 清理前执行`)
      return result
    }
    worktreePath = meta.worktreePath
    deliverableBase = meta.actualBaseHash || meta.baselineCommit || meta.baseHash || null
  } else {
    const cm = getCrossWorktreeMeta(specBase, changeName, repoKey)
    if (!cm || !cm.isCross || !cm.worktreePath || !existsSync(cm.worktreePath)) {
      result.errors.push(`worktree_missing：子包 ${changeName} 的跨仓 worktree（${repoKey}）不在场——apply --target-branch 须在 worktree 清理前执行`)
      return result
    }
    worktreePath = cm.worktreePath
    deliverableBase = cm.baselineCommit || cm.baseHash || null
    if (cm.crossRepoRoot && pathResolve(cm.crossRepoRoot) !== pathResolve(repoRoot)) {
      result.warnings.push(`跨仓 worktree 记录的仓根 ${cm.crossRepoRoot} 与注册仓根 ${repoRoot} 不一致——按注册仓根执行`)
    }
  }
  if (!deliverableBase) { result.errors.push('base_anchor_missing：worktree meta 缺 baselineCommit/actualBaseHash/baseHash，无法生成交付 patch'); return result }
  // 交付集合（与 applyCrossRepoWorktrees 同口径：--name-status 捕 rename/delete + untracked，过滤基础设施文件）
  let changedFiles = []; const deletedFiles = []
  try {
    const statusRaw = git(worktreePath, ['diff', '--name-status', deliverableBase], { encoding: 'utf8', timeout: 60000 })
    const statusFiles = new Set()
    for (const line of String(statusRaw || '').split('\n').filter(Boolean)) {
      const parts = line.split('\t')
      if (parts.length >= 2) statusFiles.add(parts[parts.length - 1])
      if (parts.length >= 3) statusFiles.add(parts[parts.length - 2])
      if (String(parts[0]).startsWith('D')) deletedFiles.push(parts[parts.length - 1])
    }
    const untrackedRaw = gitQuiet(worktreePath, ['ls-files', '--others', '--exclude-standard']) || ''
    const allFiles = [...new Set([...statusFiles, ...untrackedRaw.split('\n').filter(Boolean)])]
    changedFiles = filterDeliverableFiles(allFiles)
    const dropped = allFiles.filter((f) => !changedFiles.includes(f))
    if (dropped.length > 0) result.warnings.push(`${dropped.length} 个工具/平台设施文件未纳入 apply（${dropped.slice(0, 5).join(', ')}${dropped.length > 5 ? ' 等' : ''}）——非交付物不回放`)
  } catch (e) {
    result.errors.push(`获取交付文件列表失败（${worktreePath}）: ${e.message}`)
    return result
  }
  if (changedFiles.length === 0) { result.warnings.push('无待 apply 的交付面（worktree 相对基线零变更）'); result.ok = true; return result }
  // 清单校验（per-repo 切片 allow 面；越界 fail-closed）
  const allowMap = resolveApplyAllowSet(projectRoot, changeName, { specBase })
  const allowSet = allowMap.get(repoKey) || new Set()
  let patchFiles = changedFiles
  if (allowSet.size > 0) {
    const violations = classifyAllowListViolations(changedFiles, allowSet)
    if (violations.length > 0) {
      result.errors.push(`allow_list_violation：${violations.length} 个交付文件不在声明面（design 清单/任务卡 allowed_paths）：${violations.slice(0, 10).join(', ')}${violations.length > 10 ? ' 等' : ''}`)
      return result
    }
    patchFiles = resolvePatchFiles(changedFiles, allowSet, true)
  }
  result.changedFiles = patchFiles; result.deletedFiles = deletedFiles.filter((f) => patchFiles.includes(f) || changedFiles.includes(f))
  // overlap --against（advisory）
  const ov = await detectOverlaps({ cwd: repoRoot, specBase, branch: branchName })
  result.overlaps = ov.overlaps; result.warnings.push(...ov.warnings)
  // patch 生成
  const { patchPath, tmpDir } = buildWorktreePatch({ worktreePath, deliverableBase, patchFiles })
  try {
    if (!patchPath) { result.warnings.push('交付 patch 为空（仅删除面或二进制不可 diff？）'); result.ok = true; return result }
    if (checkOnly) {
      // 只读探针：临时 index read-tree tip + git apply --cached --check（不写任何 ref/账本）
      const tmpIndex = join(mkdtempSync(join(tmpdir(), 'sillyspec-tb-check-')), 'idx')
      const env = { GIT_INDEX_FILE: tmpIndex }
      try {
        git(repoRoot, ['read-tree', tip], { env })
        try { git(repoRoot, ['apply', '--cached', '--check', patchPath], { env }) }
        catch (e) {
          // --check 不做 3way：退回 --3way 探针（临时 index 内落冲突 stages，仍不写 ref）
          try { git(repoRoot, ['apply', '--cached', '--3way', patchPath], { env }) }
          catch { /* 冲突在下方 ls-files -u 读出 */ }
          const u = gitQuiet(repoRoot, ['ls-files', '-u'], { env }) || ''
          const conflicts = [...new Set(u.split('\n').map((l) => l.split('\t')[1]).filter(Boolean))]
          result.conflicts = conflicts
          if (conflicts.length > 0) { result.error = 'target_branch_apply_conflict'; result.errors.push(`target_branch_apply_conflict：${conflicts.length} 个文件与集成分支已交付面冲突：${conflicts.join(', ')}`) }
        }
      } finally { try { rmSync(dirname(tmpIndex), { recursive: true, force: true }) } catch { /* ignore */ } }
      result.ok = result.errors.length === 0
      return result
    }
    // 真实路径：主仓锁内 plumbing 落提交 + 写 manifest + 写 integrated[]
    return await withMainRepoLock(projectRoot, parentId, 'target-branch-apply', async () => {
      const r = plumbingApplyToRef({
        repoRoot, targetBranch: branchName, patchPaths: [patchPath],
        message: `feat(master): ${own.childId} L1 integrate → ${branchName}（deliveryRoundId ${own.deliveryRoundId}；change ${changeName}）`,
      })
      if (!r.ok) {
        result.error = r.code || 'target_branch_apply_failed'
        if (r.code === 'target_branch_apply_conflict') { result.conflicts = r.conflicts || []; result.errors.push(`target_branch_apply_conflict：${(r.conflicts || []).join(', ')}`) }
        else result.errors.push(`${r.code}：${r.message || ''}`)
        return result
      }
      result.commit = r.commit
      result.changedFiles = [...(r.files?.added || []), ...(r.files?.modified || [])]
      result.deletedFiles = r.files?.deleted || []
      writeTargetApplyManifest({ repoRoot, specBase, changeName, repo: repoKey, targetBranch: branchName, commit: r.commit, baseHash: deliverableBase, changedFiles: result.changedFiles, deletedFiles: result.deletedFiles, deliveryRoundId: own.deliveryRoundId })
      result.applyManifest = join(changeDir, 'apply-manifest.json')
      // 账本：integrated[] upsert（同 childId 替换，轮次/commit 为本次真实产物）
      const mbNow = loadMasterBranch(parentDir, parentId)
      const rec = (mbNow.branches || []).find((b) => b && b.name === branchName)
      if (!rec) { result.errors.push('master_branch_record_lost：锁内重读账本失败（分支记录消失）'); return result }
      if (!Array.isArray(rec.integrated)) rec.integrated = []
      const prev = rec.integrated.find((i) => i && i.childId === own.childId)
      rec.integrated = rec.integrated.filter((i) => !(i && i.childId === own.childId))
      rec.integrated.push({ childId: own.childId, deliveryRoundId: own.deliveryRoundId, repo: repoKey, commit: r.commit, at: new Date().toISOString(), ...(prev && prev.commit !== r.commit ? { rebasedFrom: [prev.commit] } : {}) })
      rec.tip = r.commit
      writeMasterBranch(parentDir, mbNow)
      result.integrated = { childId: own.childId, deliveryRoundId: own.deliveryRoundId, repo: repoKey, commit: r.commit }
      // 轮次复核（TOCTOU）：写后再读 ownership，轮次已变 → 报错（账本已写，留 warning 让用户重跑）
      const ownNow = readJsonSafe(join(changeDir, 'master-ownership.json'))
      if (ownNow?.deliveryRoundId !== own.deliveryRoundId || ownNow?.roundState !== 'delivered') {
        result.errors.push(`round_changed_during_apply：子包轮次在 apply 期间变化（${own.deliveryRoundId} → ${ownNow?.deliveryRoundId ?? 'none'}）——请重跑 apply --target-branch`)
        return result
      }
      result.ok = true
      return result
    })
  } finally {
    if (tmpDir) { try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ } }
  }
}
