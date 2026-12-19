/**
 * master-lifecycle-ops.js — MASTER 集成分支生命周期命令层（cancel / revert / reinstate / revert-merge）。
 *
 * 职责边界：只承载生命周期命令编排（cancelChild / revertChild / reinstateChild / revertMerge），
 * 不承载快照、准入、体检逻辑；状态只写既有 master-ownership.json / master-branch.json，
 * history 事件在锁释放后经 appendMasterHistoryEvent 追加（避免同键重入 lock_order_violation）。
 *
 * 依赖方向：master-cli.js → 本模块；本模块复用 master-branch-ops.js / master-status.js 的
 * 账本、前置条件与对象库原语，不新建第二套交付状态权威。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve as pathResolve, dirname, isAbsolute } from 'node:path'
import { git, gitCapture } from './git-helper.js'
import { withMainRepoLock } from './worktree-apply.js'
import { withStrictLock } from './delivery-lock.js'
import { appendMasterHistoryEvent } from './master-manifest.js'
import { readJsonSafe, loadMasterBranch, writeMasterBranch, verifyPreconditions, advanceDefaultBranch, isAncestor, parseMergeTreeConflicts, resolveDefaultBranch, gitOut, assessBranchDelivery, isPlainObject } from './master-branch-ops.js'
import { cancelChildDeliveryRound } from './master-status.js'

async function resolveRepoRoot({ cwd, specBase, repoKey }) {
  if (!repoKey) return null
  if (repoKey === 'main') return pathResolve(cwd || process.cwd())
  try {
    const { parseRepoRegistry } = await import('./stages/plan-postcheck.js')
    const reg = parseRepoRegistry(readFileSync(join(specBase, 'local.yaml'), 'utf8'))
    let p = null
    if (reg && typeof reg.get === 'function') p = reg.get(repoKey)
    if (typeof p === 'string' && p) return isAbsolute(p) ? pathResolve(p) : pathResolve(dirname(specBase), p)
  } catch { /* 未注册/解析失败 → 调用方 fail-closed */ }
  return null
}

function findChildEntry(parentDir, childId) {
  const master = readJsonSafe(join(parentDir, 'master.json'))
  const active = master?.active || null
  const kids = Array.isArray(active?.children) ? active.children : []
  const key = String(childId ?? '')
  const hit = kids.find((c) => c && (String(c.id) === key || String(c.dir) === key))
  return { master, active, hit, childId: hit ? String(hit.id ?? key) : key, dir: hit ? String(hit.dir ?? '') : '' }
}

function downstreamIntegratedFor(active, childId, mb) {
  const integratedIds = new Set()
  for (const b of (Array.isArray(mb?.branches) ? mb.branches : [])) {
    for (const i of (Array.isArray(b?.integrated) ? b.integrated : [])) if (i && i.childId) integratedIds.add(String(i.childId))
  }
  const out = []
  for (const d of (Array.isArray(active?.dependencies) ? active.dependencies : [])) {
    if (childOwnerOfNode(active, d?.from) !== String(childId)) continue
    const to = childOwnerOfNode(active, d?.to)
    if (to && to !== String(childId) && integratedIds.has(to) && !out.includes(to)) out.push(to)
  }
  return out
}

function preFailFromMismatches(pre, repoKey, extra = {}) {
  const mm = pre.mismatches[0] || { which: 'tip', expected: null, actual: null }
  const code = mm.which === 'round' ? 'precondition_round_mismatch' : mm.which === 'mainHead' ? 'precondition_main_head_mismatch' : 'precondition_tip_mismatch'
  return {
    ok: false, code, expected: mm.expected, actual: mm.actual, mismatches: pre.mismatches,
    error: `前置条件未满足（${mm.which}）：${mm.actual ?? '无'} ≠ 预期 ${mm.expected}`,
    repo: repoKey, conflicts: [], advisory: { downstreamIntegrated: [] }, ...extra,
  }
}

function childOwnerOfNode(active, nodeId) {
  const id = String(nodeId ?? '')
  if (!id) return null
  const ids = new Set((active?.children || []).map((c) => String(c && c.id)))
  if (ids.has(id)) return id
  const item = (active?.items || []).find((i) => String(i && i.id) === id)
  return item && item.targetChildId ? String(item.targetChildId) : null
}

function downstreamFor(active, childId) {
  const out = []
  for (const d of (Array.isArray(active?.dependencies) ? active.dependencies : [])) {
    if (childOwnerOfNode(active, d?.from) !== childId) continue
    const to = childOwnerOfNode(active, d?.to)
    if (to && to !== childId && !out.includes(to)) out.push(to)
  }
  return out
}

/**
 * 取消受管子包当前交付轮次（命令层）：定位子包目录/轮次→写 ownership（终态 cancelled）→锁外追加 history。
 * @param {{ cwd?: string, specBase: string, parentId: string, childDir?: string|null, childId?: string|null, reason: string, expectRound?: string|null }} opts
 */
async function cancelChild({ cwd = process.cwd(), specBase, parentId, childDir = null, childId = null, reason, expectRound = null } = {}) {
  if (!specBase || !parentId) return { ok: false, code: 'invalid_payload', error: 'cancelChild 需要 specBase/parentId' }
  const reasonText = typeof reason === 'string' && reason.trim() ? reason.trim() : null
  if (!reasonText) return { ok: false, code: 'invalid_payload', error: 'cancel-child 需 --reason <文本>' }
  const parentDir = join(specBase, 'changes', parentId)
  const master = readJsonSafe(join(parentDir, 'master.json'))
  const active = master?.active || null
  const kids = Array.isArray(active?.children) ? active.children : []
  const keyDir = childDir !== null && childDir !== undefined ? String(childDir) : null
  const keyId = childId !== null && childId !== undefined ? String(childId) : null
  const hit = kids.find((c) => c && ((keyDir && (String(c.dir) === keyDir || String(c.id) === keyDir)) || (keyId && String(c.id) === keyId)))
  if (!hit) {
    return { ok: false, code: 'child_not_in_active', error: `子包 ${keyDir || keyId || '(缺失)'} 未列入父包 ${parentId} 的 active.children`, childId: keyId, deliveryRoundId: null, roundState: null, integrated: false, downstreamBlocked: [] }
  }
  const actualChildId = String(hit.id ?? '')
  const actualDir = String(hit.dir ?? '')
  const childDirAbs = join(specBase, 'changes', actualDir)
  const own = readJsonSafe(join(childDirAbs, 'master-ownership.json'))
  const project = own?.project || master?.project || null
  if (!project) {
    return { ok: false, code: 'ownership_project_missing', error: `子包 ${actualDir} 缺 project（ownership/master.json 均无）`, childId: actualChildId, deliveryRoundId: own?.deliveryRoundId ?? null, roundState: own?.roundState ?? null, integrated: false, downstreamBlocked: [] }
  }
  const r = cancelChildDeliveryRound({ childDir: childDirAbs, specBase, project, parentId, childId: actualChildId, reason: reasonText, expectRound })
  const downstreamBlocked = downstreamFor(active, actualChildId)
  if (r && r.code) {
    return {
      ok: false, code: r.code, error: r.error || r.code, expected: r.expected, actual: r.actual,
      childId: actualChildId, deliveryRoundId: r.ownership?.deliveryRoundId ?? own?.deliveryRoundId ?? null,
      roundState: r.ownership?.roundState ?? own?.roundState ?? null,
      integrated: r.code === 'cancel_child_integrated' || r.code === 'cancel_child_integrated_round_mismatch', downstreamBlocked,
      ...(r.repo ? { repo: r.repo } : {}), ...(r.branch ? { branch: r.branch } : {}),
      ...(r.integratedRound !== undefined ? { integratedRound: r.integratedRound } : {}),
      ...(Array.isArray(r.integratedRounds) ? { integratedRounds: r.integratedRounds } : {}),
      ...(r.currentRound !== undefined ? { currentRound: r.currentRound } : {}),
    }
  }
  const next = r?.ownership || own || {}
  const warnings = []
  if (r?.changed) {
    try {
      await appendMasterHistoryEvent({
        project, parentId, specBase,
        event: { type: 'child-cancelled', childId: actualChildId, reason: reasonText, deliveryRoundId: next.deliveryRoundId ?? null },
      })
    } catch (e) {
      warnings.push(`history_event_failed:${e && e.code ? e.code : (e && e.message) || e}`)
    }
  }
  return {
    ok: true, childId: actualChildId, deliveryRoundId: next.deliveryRoundId ?? null,
    roundState: 'cancelled', integrated: false, changed: Boolean(r?.changed), downstreamBlocked,
    ...(next.cancelledAt ? { cancelledAt: next.cancelledAt } : {}),
    ...(warnings.length ? { warnings } : {}),
  }
}

/**
 * 回退已集成子包在集成分支上的全部轮次（对象库链式反向合并；保留兄弟交付；冲突 fail-closed）。
 * @param {{ cwd?: string, specBase: string, parentId: string, childId: string, repoKey: string, expectTip?: string|null, expectRound?: string|null, integratedRound?: string|null }} opts
 */
async function revertChild({ cwd = process.cwd(), specBase, parentId, childId, repoKey, expectTip = null, expectRound = null, integratedRound = null } = {}) {
  const emptyAdvisory = { downstreamIntegrated: [] }
  if (!specBase || !parentId || !childId) return { ok: false, code: 'invalid_payload', error: 'revertChild 需要 specBase/parentId/childId', repo: repoKey || null, conflicts: [], advisory: emptyAdvisory }
  if (!repoKey) return { ok: false, code: 'repo_scope_required', error: 'revert-child 需 --repo <key>', conflicts: [], advisory: emptyAdvisory }
  const parentDir = join(specBase, 'changes', parentId)
  const childInfo = findChildEntry(parentDir, childId)
  const actualChildId = childInfo.childId
  const childDirName = childInfo.dir || actualChildId
  const ownPath = join(specBase, 'changes', childDirName, 'master-ownership.json')
  const preOwn = readJsonSafe(ownPath)
  const project = preOwn?.project || childInfo.master?.project || null
  if (!project) return { ok: false, code: 'ownership_project_missing', error: `子包 ${childDirName} 缺 project`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
  const repoRoot = await resolveRepoRoot({ cwd, specBase, repoKey })
  if (!repoRoot || !existsSync(repoRoot)) return { ok: false, code: 'repo_unavailable', error: `仓 ${repoKey} 不可达`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
  const branchName = `sillyspec/master/${parentId}`
  let locked
  try {
    locked = await withMainRepoLock(cwd, parentId, 'revert-child', async () =>
      withStrictLock({ kind: 'master', project, key: parentId, specBase, purpose: 'revert-child' }, async () => {
        const mb = loadMasterBranch(parentDir, parentId)
        const rec = (mb.branches || []).find((b) => b && b.name === branchName && b.repo === repoKey)
        if (!rec) return { ok: false, code: 'revert_child_not_integrated', error: `master-branch.json 无 repo=${repoKey} name=${branchName} 集成分支记录`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
        const ownNow = readJsonSafe(ownPath)
        if (!ownNow || !['delivered', 'cancelled'].includes(ownNow.roundState)) {
          return { ok: false, code: 'revert_child_not_integrated', error: `子包 ${actualChildId} 当前 roundState=${ownNow?.roundState ?? 'none'}，无集成记录可回退`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
        }
        const tip = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${rec.name}`])
        if (!tip) return { ok: false, code: 'integration_branch_missing', error: `集成分支 ${rec.name} 不存在`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
        const pre = verifyPreconditions({ repoRoot, branch: rec.name, expectTip, expectRound, ownership: ownNow })
        if (!pre.ok) return preFailFromMismatches(pre, repoKey)
        // r6（D-027@v1 ③）：「已合入默认分支」改按判定源的当前轮次 disposition 判定（entry 解析后）——
        // 不再以 lastMerge.status=merged 整体拒绝（r1 合入后新 apply 的 r2 未合入，须允许在集成分支回退）
        const entries = (rec.integrated || []).filter((i) => i && i.childId === actualChildId)
        if (entries.length === 0) return { ok: false, code: 'revert_child_not_integrated', error: `集成分支 ${rec.name} integrated[] 无子包 ${actualChildId} 记录`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
        const providedIntegratedRound = integratedRound !== null && integratedRound !== undefined ? String(integratedRound) : null
        let entry = null
        if (entries.length === 1) entry = entries[0]
        else if (providedIntegratedRound !== null) {
          const matched = entries.filter((i) => String(i.deliveryRoundId ?? '') === providedIntegratedRound)
          if (matched.length === 1) entry = matched[0]
        }
        if (!entry) {
          const integratedRounds = [...new Set(entries.map((i) => i.deliveryRoundId ?? null))]
          return {
            ok: false, code: 'revert_child_round_mismatch',
            error: `revert-child 轮次错位/多集成条目不唯一：子包 ${actualChildId} 当前轮次 ${ownNow.deliveryRoundId ?? '无'}，integrated[] 同 childId 存在 ${entries.length} 条（轮次 ${integratedRounds.join(', ')}）——必须先显式传 --integrated-round <唯一实际集成轮次>，禁止一次清空全部条目`,
            currentRound: ownNow.deliveryRoundId ?? null, integratedRound: null, integratedRounds,
            expectRound: expectRound ?? null, repo: repoKey, conflicts: [], advisory: emptyAdvisory,
            expected: ownNow.deliveryRoundId ?? null, actual: integratedRounds,
            mismatches: [{ which: 'integratedRound', expected: ownNow.deliveryRoundId ?? null, actual: integratedRounds }],
          }
        }
        const currentRound = ownNow.deliveryRoundId ?? null
        const integratedRoundActual = entry.deliveryRoundId ?? null
        if (integratedRoundActual === null && currentRound !== null) {
          return {
            ok: false, code: 'revert_child_round_mismatch',
            error: `revert-child 拒绝含混回退：integrated[] 记录缺少 deliveryRoundId（无法确定实际集成轮次），当前 ownership 轮次 ${currentRound}——请人工核对账本后修复记录`,
            currentRound, integratedRound: null, expectRound: expectRound ?? null,
            ...(providedIntegratedRound !== null ? { providedIntegratedRound } : {}),
            expected: currentRound, actual: null,
            mismatches: [{ which: 'integratedRound', expected: currentRound, actual: null }],
            repo: repoKey, conflicts: [], advisory: emptyAdvisory,
          }
        }
        const roundMismatch = (which, expected, actual, msg) => ({
          ok: false, code: 'revert_child_round_mismatch', error: msg,
          currentRound, integratedRound: integratedRoundActual, expectRound: expectRound ?? null,
          ...(providedIntegratedRound !== null ? { providedIntegratedRound } : {}),
          expected, actual,
          mismatches: [{ which, expected, actual }],
          repo: repoKey, conflicts: [], advisory: emptyAdvisory,
        })
        if (providedIntegratedRound !== null && providedIntegratedRound !== String(integratedRoundActual ?? '')) {
          return roundMismatch('integratedRound', providedIntegratedRound, integratedRoundActual,
            `revert-child 显式 --integrated-round ${providedIntegratedRound} ≠ 实际集成轮次 ${integratedRoundActual ?? '无'}——拒绝撤销非目标轮次（零写）`)
        }
        if (providedIntegratedRound === null && String(currentRound ?? '') !== String(integratedRoundActual ?? '')) {
          return roundMismatch('round', integratedRoundActual, currentRound,
            `revert-child 轮次错位：当前 ownership 轮次 ${currentRound ?? '无'} ≠ integrated[] 实际集成轮次 ${integratedRoundActual ?? '无'}——默认禁止含混回退（零写）；确认回退旧集成轮次请显式传 --integrated-round ${integratedRoundActual ?? '<实际轮次>'}`)
        }
        const assess = assessBranchDelivery({ repoRoot, rec, specBase })
        const curDisp = assess.rounds.find((r) => !r.prior && r.childId === actualChildId && r.deliveryRoundId === (integratedRoundActual ?? ownNow.deliveryRoundId) && r.commit === (entry.commit ?? null)) || null
        if (curDisp && curDisp.disposition === 'merged') {
          return { ok: false, code: 'revert_child_requires_revert_merge', error: `子包 ${actualChildId} 当前轮次 ${integratedRoundActual ?? ''} 的交付已合入默认分支——先执行 master branch revert-merge 回退 main，再回退集成分支`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
        }
        if (curDisp && curDisp.disposition === 'unknown') {
          // 既有契约码保持（P3 已消费）：当前轮次 commit 不可证明为 tip 祖先（脱链/不可读）——fail-closed
          return { ok: false, code: 'revert_child_commit_not_ancestor', error: `子包 ${actualChildId} 当前轮次 commit 无法在集成分支第一父链上定位（${curDisp.basis}）——拒绝回退（fail-closed），请先修复账本/集成分支`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
        }
        // 已合入默认分支的 priorRounds 轮次不参与反向：集成分支上撤销对 main 无效，且会被后续 squash 合入当作「删除」带入 main
        const mergedRoundsInMain = []
        const elements = [entry, ...(Array.isArray(entry.priorRounds) ? entry.priorRounds : [])].filter((el) => {
          if (!el || el === entry) return true
          const d = assess.rounds.find((r) => r.prior && r.childId === entry.childId && r.deliveryRoundId === el.deliveryRoundId && r.commit === (el.commit ?? null))
          if (d && d.disposition === 'merged') { if (!mergedRoundsInMain.includes(el.deliveryRoundId)) mergedRoundsInMain.push(el.deliveryRoundId); return false }
          return true
        })
        if (elements.some((el) => el && el.replayEmpty === true)) {
          return { ok: false, code: 'revert_child_replay_empty', error: '回退链含 replayEmpty 重放空映射条目（不承载该子包内容），拒绝反向撤销，请人工核对', repo: repoKey, conflicts: [], advisory: emptyAdvisory }
        }
        const realElements = elements.filter((el) => el && !el.empty && el.commit)
        // r8 D-032@v1 ④：同内容复用轮次（reusedContent）不参与反向——其 commit 指向上一轮载体（与 priorRounds 对应元素同值），
        // 反向它等于把上一轮的反向再反向（恢复内容）；内容归上一轮载体，回退上一轮即回退该内容。advisory 列出复用轮次
        const reusedRounds = realElements.filter((el) => el.reusedContent === true).map((el) => el.deliveryRoundId)
        const dedupedElements = realElements.filter((el) => el.reusedContent !== true)
        for (const el of dedupedElements) {
          if (!isAncestor(repoRoot, el.commit, tip)) {
            return { ok: false, code: 'revert_child_commit_not_ancestor', error: `集成分支记录 commit ${el.commit} 不是当前 tip ${String(tip).slice(0, 8)} 的祖先`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
          }
        }
        let currentParent = tip
        let finalTree = null
        let revertedRounds = 0
        for (let idx = 0; idx < dedupedElements.length; idx++) {
          const el = dedupedElements[idx]
          const cp = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${el.commit}^`])
          if (!cp) return { ok: false, code: 'revert_child_conflict', error: `提交 ${el.commit} 无父提交，无法反向合并`, conflicts: [], repo: repoKey, advisory: emptyAdvisory }
          const mt = gitCapture(repoRoot, ['merge-tree', '--write-tree', `--merge-base=${el.commit}`, currentParent, `${el.commit}^1`], { timeout: 60000 })
          const tree = String(mt.stdout || '').split(/\r?\n/)[0].trim()
          const conflicts = parseMergeTreeConflicts(mt.stdout)
          if (!mt.ok || conflicts.length > 0 || !tree) {
            return { ok: false, code: 'revert_child_conflict', error: `反向合并提交 ${String(el.commit).slice(0, 8)} 冲突/失败${conflicts.length ? `：${conflicts.join(', ')}` : ''}`, conflicts, repo: repoKey, advisory: emptyAdvisory }
          }
          finalTree = tree
          revertedRounds += 1
          if (idx < dedupedElements.length - 1) {
            try {
              const synthetic = String(git(repoRoot, ['commit-tree', tree, '-p', currentParent], { input: 'sillyspec-revert-intermediate' }) || '').trim()
              if (!synthetic) return { ok: false, code: 'revert_child_conflict', error: '中间反向树提交失败', conflicts: [], repo: repoKey, advisory: emptyAdvisory }
              currentParent = synthetic
            } catch (e) {
              return { ok: false, code: 'revert_child_conflict', error: `中间反向树提交失败：${e && e.message ? e.message : e}`, conflicts: [], repo: repoKey, advisory: emptyAdvisory }
            }
          }
        }
        let newCommit = null
        if (revertedRounds > 0) {
          try {
            const msg = `revert(master): child ${actualChildId} round ${integratedRoundActual ?? ownNow.deliveryRoundId}`
            const created = String(git(repoRoot, ['commit-tree', finalTree, '-p', tip], { input: msg }) || '').trim()
            if (!created) return { ok: false, code: 'revert_child_conflict', error: 'commit-tree 生成反向提交失败', conflicts: [], repo: repoKey, advisory: emptyAdvisory }
            const ur = gitCapture(repoRoot, ['update-ref', `refs/heads/${rec.name}`, created, tip])
            if (!ur.ok) return { ok: false, code: 'target_branch_cas_failed', error: `集成分支 update-ref CAS 失败：${String(ur.stderr || '').trim().slice(0, 200)}`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
            newCommit = created
          } catch (e) {
            return { ok: false, code: 'revert_child_conflict', error: `生成反向提交失败：${e && e.message ? e.message : e}`, conflicts: [], repo: repoKey, advisory: emptyAdvisory }
          }
        }
        const at = new Date().toISOString()
        const revertRoundId = integratedRoundActual ?? ownNow.deliveryRoundId
        const roundMismatched = String(currentRound ?? '') !== String(integratedRoundActual ?? '')
        const revertRec = {
          childId: actualChildId, deliveryRoundId: revertRoundId,
          from: entry.commit ?? null, priorRounds: Array.isArray(entry.priorRounds) ? entry.priorRounds : [],
          to: newCommit, revertedRounds, ...(entry.empty ? { empty: true } : {}), at,
        }
        // 只移除本次实际选中的 integrated 条目；多条 legacy 记录中未回退条目保留可见、不得静默清空
        rec.integrated = (rec.integrated || []).filter((i) => i !== entry)
        if (!Array.isArray(rec.revertedChild)) rec.revertedChild = []
        rec.revertedChild.push(revertRec)
        if (roundMismatched && currentRound) {
          rec.revertedChild.push({
            childId: actualChildId, deliveryRoundId: currentRound,
            from: null, priorRounds: [], to: newCommit, revertedRounds: 0,
            suppressionOnly: true, actualRevertedRound: integratedRoundActual, at,
          })
        }
        if (newCommit) rec.tip = newCommit
        writeMasterBranch(parentDir, mb)
        const advisory = { downstreamIntegrated: downstreamIntegratedFor(childInfo.active, actualChildId, mb), ...(mergedRoundsInMain.length ? { mergedRoundsInMain } : {}), ...(reusedRounds.length ? { reusedRounds } : {}) }
        const approvalRound = expectRound ?? null
        return {
          ok: true, repo: repoKey, commit: newCommit, reverted: entry.commit ?? null, revertedRounds,
          tip: newCommit || tip, conflicts: [], advisory,
          deliveryRoundId: revertRoundId, currentRound, integratedRound: integratedRoundActual,
          approvalRound, suppressedRound: roundMismatched ? currentRound : null,
          ...(revertedRounds === 0 ? { noop: 'empty_delivery' } : {}),
          __history: {
            project, parentId, specBase,
            event: {
              type: 'child-reverted', childId: actualChildId, repo: repoKey,
              deliveryRoundId: revertRoundId,
              ...(currentRound ? { currentRoundId: currentRound } : {}),
              ...(approvalRound ? { approvalRoundId: approvalRound } : {}),
              reason: `round=${revertRoundId} currentRound=${currentRound ?? 'none'} approvalRound=${approvalRound ?? 'none'} revertedRounds=${revertedRounds} commit=${newCommit || 'empty'}`,
            },
          },
        }
      }, { timeoutMs: 30000 }))
  } catch (e) {
    return { ok: false, code: e && e.code ? e.code : 'revert_child_failed', error: e && e.message ? e.message : String(e), repo: repoKey, conflicts: [], advisory: emptyAdvisory }
  }
  return await finishHistoryOutsideLock(locked)
}

async function finishHistoryOutsideLock(locked) {
  if (!locked || typeof locked !== 'object') return locked
  if (!locked.__history) return locked
  const { __history: hist, ...rest } = locked
  try { await appendMasterHistoryEvent(hist) } catch (e) {
    rest.warnings = [...(Array.isArray(rest.warnings) ? rest.warnings : []), `history_event_failed:${e && e.code ? e.code : (e && e.message) || e}`]
  }
  return rest
}

/**
 * 同一轮次受控重新启用已回退子包（给 revertedChild tombstone 写 reinstatedAt，不删条目）。
 * @param {{ cwd?: string, specBase: string, parentId: string, childId: string, repoKey: string, expectTip?: string|null, expectRound?: string|null, reason?: string|null }} opts
 */
async function reinstateChild({ cwd = process.cwd(), specBase, parentId, childId, repoKey, expectTip = null, expectRound = null, reason = null } = {}) {
  const emptyAdvisory = { downstreamIntegrated: [] }
  if (!specBase || !parentId || !childId) return { ok: false, code: 'invalid_payload', error: 'reinstateChild 需要 specBase/parentId/childId', repo: repoKey || null, conflicts: [], advisory: emptyAdvisory }
  if (!repoKey) return { ok: false, code: 'repo_scope_required', error: 'reinstate-child 需 --repo <key>', conflicts: [], advisory: emptyAdvisory }
  const parentDir = join(specBase, 'changes', parentId)
  const childInfo = findChildEntry(parentDir, childId)
  const actualChildId = childInfo.childId
  const childDirName = childInfo.dir || actualChildId
  const ownPath = join(specBase, 'changes', childDirName, 'master-ownership.json')
  const preOwn = readJsonSafe(ownPath)
  const project = preOwn?.project || childInfo.master?.project || null
  if (!project) return { ok: false, code: 'ownership_project_missing', error: `子包 ${childDirName} 缺 project`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
  const repoRoot = await resolveRepoRoot({ cwd, specBase, repoKey })
  if (!repoRoot || !existsSync(repoRoot)) return { ok: false, code: 'repo_unavailable', error: `仓 ${repoKey} 不可达`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
  const branchName = `sillyspec/master/${parentId}`
  let locked
  try {
    locked = await withMainRepoLock(cwd, parentId, 'reinstate-child', async () =>
      withStrictLock({ kind: 'master', project, key: parentId, specBase, purpose: 'reinstate-child' }, async () => {
        const ownNow = readJsonSafe(ownPath)
        if (ownNow?.roundState === 'cancelled') {
          return { ok: false, code: 'child_cancelled_terminal', error: '子包已取消（终态冻结），不得 reinstate——恢复须另立变更', repo: repoKey, conflicts: [], advisory: emptyAdvisory }
        }
        if (!ownNow || ownNow.roundState !== 'delivered') {
          return { ok: false, code: 'reinstate_round_not_delivered', error: `子包 ${actualChildId} 当前 roundState=${ownNow?.roundState ?? 'none'}，reinstate 仅对 delivered 轮次开放`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
        }
        const mb = loadMasterBranch(parentDir, parentId)
        const rec = (mb.branches || []).find((b) => b && b.name === branchName && b.repo === repoKey)
        if (!rec) return { ok: false, code: 'reinstate_record_missing', error: `master-branch.json 无 repo=${repoKey} name=${branchName} 集成分支记录`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
        const pre = verifyPreconditions({ repoRoot, branch: rec.name, expectTip, expectRound, ownership: ownNow })
        if (!pre.ok) return preFailFromMismatches(pre, repoKey)
        const entry = (Array.isArray(rec.revertedChild) ? rec.revertedChild : []).find((r) => r && r.childId === actualChildId && r.deliveryRoundId === ownNow.deliveryRoundId && !r.reinstatedAt)
        if (!entry) return { ok: false, code: 'reinstate_record_missing', error: `revertedChild 无 (childId=${actualChildId}, round=${ownNow.deliveryRoundId}) 未 reinstate 条目`, repo: repoKey, conflicts: [], advisory: emptyAdvisory }
        const reinstatedAt = new Date().toISOString()
        entry.reinstatedAt = reinstatedAt
        entry.reinstateReason = typeof reason === 'string' && reason.trim() ? reason.trim() : null
        writeMasterBranch(parentDir, mb)
        return {
          ok: true, repo: repoKey, childId: actualChildId, deliveryRoundId: ownNow.deliveryRoundId, reinstatedAt,
          ...(entry.reinstateReason ? { reinstatedReason: entry.reinstateReason } : {}),
          removedRevert: { from: entry.from ?? null, priorRounds: Array.isArray(entry.priorRounds) ? entry.priorRounds : [], to: entry.to ?? null, at: entry.at ?? null },
          __history: {
            project, parentId, specBase,
            event: { type: 'child-reinstated', childId: actualChildId, repo: repoKey, deliveryRoundId: ownNow.deliveryRoundId, ...(entry.reinstateReason ? { reason: entry.reinstateReason } : {}) },
          },
        }
      }, { timeoutMs: 30000 }))
  } catch (e) {
    return { ok: false, code: e && e.code ? e.code : 'reinstate_failed', error: e && e.message ? e.message : String(e), repo: repoKey, conflicts: [], advisory: emptyAdvisory }
  }
  return await finishHistoryOutsideLock(locked)
}

/**
 * 回退已合入默认分支的本工具 merge commit（对象库反向提交，保留后续提交；经 advanceDefaultBranch 保护检出树）。
 * @param {{ cwd?: string, specBase: string, parentId: string, repoKey: string, commit: string, expectMainHead?: string|null }} opts
 */
async function revertMerge({ cwd = process.cwd(), specBase, parentId, repoKey, commit, expectMainHead = null, hooks = null } = {}) {
  if (!specBase || !parentId || !repoKey || !commit) return { ok: false, code: 'invalid_payload', error: 'revertMerge 需要 specBase/parentId/repoKey/commit', repo: repoKey || null, conflicts: [] }
  const parentDir = join(specBase, 'changes', parentId)
  const master = readJsonSafe(join(parentDir, 'master.json'))
  const project = master?.project || master?.active?.project || null
  if (!project) return { ok: false, code: 'ownership_project_missing', error: `父包 ${parentId} 缺 project（master.json）`, repo: repoKey, conflicts: [] }
  const repoRoot = await resolveRepoRoot({ cwd, specBase, repoKey })
  if (!repoRoot || !existsSync(repoRoot)) return { ok: false, code: 'repo_unavailable', error: `仓 ${repoKey} 不可达`, repo: repoKey, conflicts: [] }
  const branchName = `sillyspec/master/${parentId}`
  let locked
  try {
    locked = await withMainRepoLock(cwd, parentId, 'revert-merge', async () =>
      withStrictLock({ kind: 'master', project, key: parentId, specBase, purpose: 'revert-merge' }, async () => {
        const mb = loadMasterBranch(parentDir, parentId)
        const rec = (mb.branches || []).find((b) => b && b.name === branchName && b.repo === repoKey)
        if (!rec) return { ok: false, code: 'revert_merge_not_merged', error: `master-branch.json 无 repo=${repoKey} name=${branchName} 记录`, repo: repoKey, conflicts: [] }
        const lm = rec.lastMerge
        const defBranch = resolveDefaultBranch(repoRoot)
        const defHeadNow = defBranch ? gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${defBranch}`]) : ''
        if (lm && lm.status === 'reverted') {
          if (String(commit) !== String(lm.reverted ?? '')) {
            return { ok: false, code: 'revert_merge_commit_mismatch', error: `已回退记录原 merge=${lm.reverted ?? '无'} ≠ --commit ${commit}`, repo: repoKey, conflicts: [] }
          }
          return { ok: true, repo: repoKey, commit: lm.commit ?? null, reverted: lm.reverted ?? null, defHead: defHeadNow || lm.commit || null, noop: 'already_reverted', conflicts: [] }
        }
        if (!lm || lm.status !== 'merged') {
          return { ok: false, code: 'revert_merge_not_merged', error: `lastMerge.status=${lm?.status ?? 'none'}，仅 merged 状态可回退`, repo: repoKey, conflicts: [] }
        }
        if (String(commit) !== String(lm.commit ?? '')) {
          return { ok: false, code: 'revert_merge_commit_mismatch', error: `--commit ${commit} ≠ 账本 lastMerge.commit ${lm.commit ?? '无'}`, repo: repoKey, conflicts: [] }
        }
        if (!defBranch || !defHeadNow) return { ok: false, code: 'merge_cas_failed', error: '默认分支不可解析或 HEAD 缺失', repo: repoKey, conflicts: [] }
        const pre = verifyPreconditions({ repoRoot, expectMainHead, defBranch })
        if (!pre.ok) return preFailFromMismatches(pre, repoKey)
        const mergeCommit = lm.commit
        const cp = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${mergeCommit}^`])
        if (!cp) return { ok: false, code: 'revert_merge_not_merged', error: `merge commit ${mergeCommit} 无父提交，无法反向合并`, repo: repoKey, conflicts: [] }
        const mt = gitCapture(repoRoot, ['merge-tree', '--write-tree', `--merge-base=${mergeCommit}`, defHeadNow, `${mergeCommit}^1`], { timeout: 60000 })
        const tree = String(mt.stdout || '').split(/\r?\n/)[0].trim()
        const conflicts = parseMergeTreeConflicts(mt.stdout)
        if (!mt.ok || conflicts.length > 0 || !tree) {
          return { ok: false, code: 'revert_merge_conflict', error: `反向合并冲突/失败${conflicts.length ? `：${conflicts.join(', ')}` : ''}`, conflicts, repo: repoKey }
        }
        let created = null
        try {
          created = String(git(repoRoot, ['commit-tree', tree, '-p', defHeadNow], { input: `revert(master): revert merge ${mergeCommit}` }) || '').trim()
        } catch (e) {
          return { ok: false, code: 'revert_merge_conflict', error: `commit-tree 失败：${e && e.message ? e.message : e}`, conflicts: [], repo: repoKey }
        }
        if (!created) return { ok: false, code: 'revert_merge_conflict', error: '反向提交生成失败', conflicts: [], repo: repoKey }
        const adv = advanceDefaultBranch({ repoRoot, defBranch, defHead: defHeadNow, newCommit: created, casFailedCode: 'merge_cas_failed', hooks })
        if (!adv.ok) {
          return {
            ok: false, code: adv.code || 'merge_cas_failed', error: adv.message || adv.code || '默认分支推进失败',
            message: adv.message, conflicts: [], repo: repoKey,
            ...(adv.mode ? { mode: adv.mode } : {}),
            defBranch: adv.defBranch ?? defBranch,
            defHead: adv.defHead ?? defHeadNow,
            commit: adv.newCommit ?? created,
            reverted: mergeCommit,
            ...(adv.worktreePath ? { worktreePath: adv.worktreePath } : {}),
            ...(adv.topologyChanged ? { topologyChanged: true } : {}),
            ...(adv.expectedCandidates ? { expectedCandidates: adv.expectedCandidates } : {}),
            ...(adv.actualCandidates ? { actualCandidates: adv.actualCandidates } : {}),
            ...(adv.actualBranch !== undefined ? { actualBranch: adv.actualBranch } : {}),
            ...(Array.isArray(adv.unexpectedAdvances) ? { unexpectedAdvances: adv.unexpectedAdvances } : {}),
            ...(adv.refAdvanced ? { refAdvanced: true } : {}),
            ...(adv.writeState ? { writeState: adv.writeState } : {}),
            ...(adv.recovery ? { recovery: adv.recovery } : {}),
          }
        }
        rec.lastMerge = { status: 'reverted', commit: created, reverted: mergeCommit, at: new Date().toISOString() }
        // r6 审查返修 P2-1：持久标记被撤销的历史合入条目（排除不再依赖易失的 lastMerge.reverted——再合入后旧条目不复活）
        for (const h of (Array.isArray(rec.mergeHistory) ? rec.mergeHistory : [])) {
          if (h && h.commit === mergeCommit && !h.revertedAt) h.revertedAt = rec.lastMerge.at
        }
        // 复审 P3-8：lastSuccessfulMerge 同步标记（与 mergeHistory 条目一致；单条存量形态同样被 effectiveMergeHistory 排除）
        if (rec.lastSuccessfulMerge && isPlainObject(rec.lastSuccessfulMerge) && rec.lastSuccessfulMerge.commit === mergeCommit && !rec.lastSuccessfulMerge.revertedAt) rec.lastSuccessfulMerge.revertedAt = rec.lastMerge.at
        writeMasterBranch(parentDir, mb)
        return {
          ok: true, repo: repoKey, commit: created, reverted: mergeCommit, defHead: created,
          defaultBranchMode: adv.mode, conflicts: [],
          ...(adv.worktreePath ? { worktreePath: adv.worktreePath } : {}),
          __history: {
            project, parentId, specBase,
            event: { type: 'merge-reverted', repo: repoKey, reason: `commit=${created} reverted=${mergeCommit}` },
          },
        }
      }, { timeoutMs: 30000 }))
  } catch (e) {
    return { ok: false, code: e && e.code ? e.code : 'revert_merge_failed', error: e && e.message ? e.message : String(e), repo: repoKey, conflicts: [] }
  }
  return await finishHistoryOutsideLock(locked)
}

export { cancelChild, revertChild, reinstateChild, revertMerge }
