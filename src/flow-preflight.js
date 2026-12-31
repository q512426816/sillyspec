/**
 * flow-preflight.js — 收口预检（fail-together 一次报全，2026-10-23-flow-done-preflight）
 *
 * 背景（收口画像实证）：621 次 flow done 调用/255 变更=2.44 次/变更，净浪费 152 次 RTT（24.5%）
 * 源于逐门 fail-fast 串行拒绝；dirty-gap 门在实测门之后——56% 触发率的门每次拦截都先付一轮
 * 完整实测（58s 起、大仓分钟级）。
 *
 * 本模块是纯前移报告层：实测门前只读收集「独立可算的便宜阻断条件」，由 flow.js 侧渲染一次
 * 报全后拦在付费实测之前。判定与权威门同源同判定（复用同一批函数而非重写），旗标与守卫
 * 逐条镜像 patch 子步：
 *   - dirty-gap 预判镜像 collectFreezeFiles dirtyWarned 非空 && !freezeDirty && !acceptDirtyGap
 *     && !turbo（turbo 下权威门降 advisory，镜像不拦）
 *   - orphan-face 预判镜像仅会话独占 worktree（shouldSkipGateSnapshotForWorktree）且
 *     !acceptOrphanFace
 *   - 守卫：baseline 缺席跳过（patch 子步整体跳过面）；patch 子步已 done 跳过——预检绝不
 *     重复拦已过权威门的面（断点续不误拦）
 *
 * 放弃项（评审已裁决，见 design 风险与死路）：review.json schema 预验不做——schema 违规的
 * 成本是「修正文件+重跑」一轮 RTT，与检测时点无关（同轮提前检测不省轮次）；且豁免轮
 * （--no-review）权威门不读文件，预检先验会多拦权威门不拦的面（判定漂移），三路皆负。
 *
 * fail-safe 单向：预检异常静默放行（返回空 findings）——漏报由权威门兜底（仍在原子步原序），
 * 预检不构成新失败面；全程零写盘（不落冻结件、不 mark 子步、不写 flow-state）。
 */
import { gitQuiet, readGitStatusZ } from './git-helper.js'
import { sharedDiffNameOnlyPaths, noteFlowSnapshotSignature } from './flow-snapshot.js'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { resolveDeclaredDeliveryFace, scopeEntryMatches } from './change-list.js'
// 验收门代别判定单一源（2026-11-29-flow-entry-table-acceptance D-011/D-012）。
import { isEntryTableGeneration as isEntryTableGenerationFn } from './entry-table.js'

/**
 * 收集收口预检阻断条件（纯计算零打印）。
 * @returns {{ findings: Array<{id:'dirty-gap',count:number,files:string[]} | {id:'orphan-face',commits:string[],count:number,files:string[]}>, dirtyCount: number|null }}
 *   dirtyCount：预检时点 dirty 缺口原始计数（2026-11-19-closeout-noise-fix 负面③——未经签收
 *   过滤的原始值，供权威门对比输出时点快照解释行；null=预检未算（patchDone 守卫跳过/异常））
 */
/**
 * adopted brainstorm 设计在场判定（2026-11-29-flow-entry-table-acceptance D-012@v1）：
 * 镜像 src/flow.js computeSpecFaceChecks / cmdFlowDone 的 skipDesign 判定
 * （st.adopted_from === 'brainstorm' && design.md 在场）——单一源供验收谓词复用，防两处判定漂移。
 */
export function isAdoptedBrainstormDesign(st, designExists) {
  return st?.adopted_from === 'brainstorm' && designExists === true
}

/**
 * 验收门谓词（D-001@v1 / D-012@v1 单一源）：预检层与 acceptance 权威子步同源复用。
 * 新代别（anchor 含 entries——D-011 fail-closed，无 anchor 恒 false）× 非 adopted brainstorm
 * 设计 × 未记录 acceptance × 非 turbo 才需要验收。
 * @param {{st?: object, anchor?: object|null, turbo?: boolean, designExists?: boolean}} opts
 */
export function acceptanceRequired({ st, anchor, turbo = false, designExists = false }) {
  let isEntryGeneration = false
  try { isEntryGeneration = isEntryTableGenerationFn(anchor) } catch { /* fail-safe */ }
  return isEntryGeneration
    && !isAdoptedBrainstormDesign(st, designExists)
    && !st?.acceptance
    && turbo !== true
}

export async function collectCloseoutPreflight({ cwd, specBase, change, st, freezeDirty = false, acceptDirtyGap = false, acceptOrphanFace = false, turbo = false, anchor = null, designExists = false, ownership = undefined, validity = undefined, advisories = [], reconcile = null }) {
  const findings = []
  let dirtyCount = null
  let dirtyOutsideFace = [] // FR-01 advisory 披露面（不阻断）
  let snapshotSig = null // 四分量签名（D-005@v2）：flow.js 冻结计算前比对，任一漂移重解析
  let face = null // 2026-12-30-micro-escalation-precheck-recovery：冻结面预览（与最终冻结同源；前置风险判定复用，零额外 git 调用）
  const patchDone = st?.substeps?.patch === 'done'
  // ── acceptance 预判（2026-11-29-flow-entry-table-acceptance D-012@v1）──
  // 与 acceptance 权威子步同源谓词（漏报由子步兜底）；零写盘；谓词异常 fail-safe 静默放行。
  // anchor 为 null（micro 分支内调用 / 存量无 ledger）→ isEntryTableGeneration 恒 false → 不判验收门。
  try {
    if (acceptanceRequired({ st, anchor, turbo, designExists })) {
      findings.push({ id: 'acceptance' })
    }
  } catch { /* 预检 fail-safe：异常静默放行（权威子步仍在原序兜底） */ }
  // ── dirty-gap / orphan-face 预判（镜像 patch 子步判定链）──
  if (!patchDone && st?.baseline_commit) {
    let ownershipSnap = null
    try {
      let exclusiveFrom = freezeDirty === true ? 'flag' : null
      if (exclusiveFrom == null) {
        try {
          const { shouldSkipGateSnapshotForWorktree } = await import('./run/gate-snapshot.js')
          if (shouldSkipGateSnapshotForWorktree(cwd)) exclusiveFrom = 'worktree'
        } catch { /* 判定异常按共享主仓（权威门同款） */ }
      }
      const exclusive = exclusiveFrom != null
      // 2026-12-30-flow-snapshot-dedup A5：基线窗口 diff --name-only 走快照共享数据源（统一 -z 解析；
      // 快照关闭/不可用时 sharedDiffNameOnlyPaths 回退原 git 调用，路径集合与旧非 -z 输出一致）
      const committedRaw = (sharedDiffNameOnlyPaths(cwd, `${st.baseline_commit}..HEAD`) || [])
        .map((s) => String(s).trim().replace(/\\/g, '/')).filter(Boolean)
      // 声明优先（2026-11-30-freeze-declared-governance-face）：预检与权威门同口径，声明面
      // 一并喂给提交面过滤，避免预检冻结面/缺口计数漂移。
      // ownership 同源（2026-12-18-shared-repo-change-ownership task-04 / T32）→ 复用（2026-12-24-micro-scope-delivery-governance
      // D-005@v2）：调用方传入 ownership（flow done 顶部快照，含显式 null）时直接复用不自解析——同次收口无漂移恰 1 次归属解析；
      // 未传（undefined）保留自解析，既有调用方零影响。legacyFallback 快照 → null，两路同回退旧口径。
      if (ownership !== undefined) {
        ownershipSnap = (ownership && ownership.legacyFallback !== true && Array.isArray(ownership.files)) ? ownership : null
      } else {
        try {
          const { resolveChangeOwnership } = await import('./change-ownership.js')
          const _snap = await resolveChangeOwnership({ cwd, specBase, change, opts: { maxBlameLines: 20000 } })
          if (_snap && _snap.legacyFallback !== true) ownershipSnap = _snap
        } catch { ownershipSnap = null }
      }
      const { filterCommittedFace, collectFreezeFiles, scanOrphanFace, acceptedGapCovers } = await import('./flow-parity.js')
      const ownPrefix = `.sillyspec/changes/${change}/`
      // 交付面收窄（2026-11-28-dirty-gate-deliverable-scope）：与权威门同源——声明面非空时面外 dirty 不进
      // dirtyWarned（不预拦）；声明面缺失 → 空数组 → 原 fail-closed。
      // 声明面单一源（D-001@v1）：design 清单 ∪ micro_anchor.scope（经 resolveDeclaredDeliveryFace），micro 不再恒空集。
      const changeDir = join(specBase, 'changes', change)
      const declaredFace = resolveDeclaredDeliveryFace({ changeDir, st }).paths
      const committedRes = filterCommittedFace(committedRaw, ownPrefix, { cwd, specBase, baselineCommit: st.baseline_commit, declaredPaths: declaredFace, ownership: ownershipSnap, returnExcluded: true })
      const committed = committedRes.files
      const freeze = collectFreezeFiles({ cwd, specBase, change, committed, exclusive, declaredPaths: declaredFace, ownership: ownershipSnap, freezeDirty })
      dirtyCount = freeze.dirtyWarned.length
      dirtyOutsideFace = Array.isArray(freeze.dirtyOutsideFace) ? freeze.dirtyOutsideFace : []
      // 冻结面预览（纯引用同一 freeze 对象字段，不新增 git 调用）：供 flow.js micro 前置风险判定构建低成本变更面
      face = {
        files: Array.isArray(freeze.files) ? [...freeze.files] : [],
        dirtyAdded: Array.isArray(freeze.dirtyAdded) ? [...freeze.dirtyAdded] : [],
        dirtyWarned: Array.isArray(freeze.dirtyWarned) ? [...freeze.dirtyWarned] : [],
      }
      // micro 越界预判（2026-12-24-micro-scope-delivery-governance D-003@v1 / D-012@v1）：scope 非空时冻结面文件不匹配
      // scope 者为越界——渲染层据此在实测前升档 v3（升档写盘在 flow.js；预检零写盘）。共享主仓 freeze.files =
      // 提交面；独占 worktree（exclusive 无 --freeze-dirty）含 ownDirty 全量——范围内外未提交交付同判（R-10）。
      const microScope = (st?.mode === 'micro' && st.micro_anchor && Array.isArray(st.micro_anchor.scope))
        ? st.micro_anchor.scope.map((s) => String(s || '').replace(/\\/g, '/').trim().replace(/^NEW:/, '')).filter(Boolean)
        : []
      if (microScope.length > 0) {
        const outside = freeze.files.filter((f) => !microScope.some((s) => scopeEntryMatches(f, s)))
        if (outside.length > 0) findings.push({ id: 'micro-out-of-scope', files: outside, count: outside.length })
      }
      // 已签收面剔除镜像（2026-11-19-closeout-noise-fix 负面③）：--accept-dirty-gap 持久化签收
      // 清单（flow-state accept_dirty_gap.files）在预检同款生效——已签收面不预拦，增量面照拦
      // （与 patch 子步权威门同判定链，防两路口径漂移）。签收记录带 hunks 锚点时按三元覆盖判定
      //（task-04 / T31、T32：新增或异位重现 hunk 仍进缺口，与权威门同函数）。
      const _acceptedEntryRaw = st?.accept_dirty_gap && typeof st.accept_dirty_gap === 'object' ? st.accept_dirty_gap : null
      // 锚点外置惰性加载（2026-12-24-dirty-gap-anchors-file）：与权威门同一函数同一口径
      let _acceptedEntry = _acceptedEntryRaw
      if (_acceptedEntryRaw && !_acceptedEntryRaw.hunks) {
        try {
          const { withAcceptedGapHunks } = await import('./flow-parity.js')
          _acceptedEntry = withAcceptedGapHunks(_acceptedEntryRaw, join(specBase, 'changes', change))
        } catch { /* 加载面异常按原记录判定 */ }
      }
      const _accepted = Array.isArray(_acceptedEntry?.files) ? _acceptedEntry.files : null
      const _gaps = _accepted ? freeze.dirtyWarned.filter((f) => !acceptedGapCovers(_acceptedEntry, f, ownershipSnap)) : freeze.dirtyWarned
      if (_gaps.length > 0 && !freezeDirty && !acceptDirtyGap && !turbo) {
        // acceptedCount：签收免拦计数（渲染层增量语义标注用——预检文案与权威门同语义）
        findings.push({ id: 'dirty-gap', count: _gaps.length, files: _gaps, acceptedCount: freeze.dirtyWarned.length - _gaps.length })
      }
      if (exclusiveFrom === 'worktree' && !acceptOrphanFace) {
        try {
          const orphan = scanOrphanFace(cwd, { baseline: st.baseline_commit })
          if (orphan.files.length > 0) {
            findings.push({ id: 'orphan-face', commits: orphan.commits, count: orphan.files.length, files: orphan.files })
          }
        } catch { /* orphan 预判 fail-safe（权威门同款不阻断） */ }
      }
    } catch { /* 预检 fail-safe：异常静默放行（权威门仍在 patch 子步原序原判定） */ }
    // 预检时点签名（D-005@v2）：与冻结计算前的重算比对；ownership 不可得 → null（续跑冻结路径保守重解析）
    snapshotSig = ownershipSnapshotSig({ cwd, specBase, ownership: ownershipSnap })
  }
  // P0-2 FR-01/FR-03：收口预检汇总扩展（旧字段 findings/dirtyCount/dirtyOutsideFace/snapshotSig 原样保留）
  // blockers / advisories / nextAction（唯一下一操作）/ pendingReview（待评审派发）/ supplements（执行期补充）
  // / validity（统一只读有效性判定）/ reconcile（对账结果，调用方装配时传入）。
  let _validity = validity
  if (_validity === undefined) {
    try {
      const { evaluateSpecValidity } = await import('./flow-validity.js')
      _validity = evaluateSpecValidity({ changeDir: join(specBase, 'changes', change), change, st, cwd })
    } catch { _validity = null }
  }
  const blockers = findings.map((f) => ({ ...f }))
  let nextAction = null
  const has = (id) => findings.some((f) => f.id === id)
  if (has('dirty-gap')) {
    nextAction = {
      description: '处置未提交交付缺口（三选一：--accept-dirty-gap / --freeze-dirty / 先 commit 后重跑）',
      command: `sillyspec flow done --change ${change} --accept-dirty-gap`,
      requiresUser: true,
    }
  } else if (has('acceptance')) {
    nextAction = {
      description: '向用户呈现验收清单三选一并带 --acceptance 重跑（与断点②合并为同一次 AskUserQuestion）',
      command: `sillyspec flow done --change ${change} --acceptance <self|agent|skip>`,
      requiresUser: true,
    }
  } else if (has('orphan-face')) {
    nextAction = {
      description: '处置会话专属 worktree 冻结面外交付（rebase/cherry-pick 或显式签收）',
      command: `sillyspec flow done --change ${change} --accept-orphan-face`,
      requiresUser: true,
    }
  } else if (has('micro-out-of-scope')) {
    nextAction = {
      description: '升档为 v3 并补 design 四节后重新批准',
      command: `sillyspec flow approve --change ${change}`,
      requiresUser: true,
    }
  } else if (_validity && _validity.nextAction) {
    nextAction = _validity.nextAction
  }
  const rd = st?.review_dispatch && st.review_dispatch.id ? st.review_dispatch : null
  const pendingReview = (rd && (rd.state || 'active') === 'active' && st.substeps?.review !== 'done')
    ? { active: true, dispatchId: rd.id, issuedAt: rd.issued_at || null, expiresAt: rd.expires_at || null, state: rd.state || 'active' }
    : null
  const supplements = Array.isArray(st?.execution_supplements) ? st.execution_supplements : []
  // P1-2 FR-03：非阻断提醒合并去重（同 message 只留一条；顺序稳定）
  // （own 文件最终态刷新：隔离验证输入按本变更 own 提交物化本文件——须含当前 HEAD 的 typeof face 守卫
  //   与 maxBlameLines 传参，否则快照内 ReferenceError: face is not defined，见 verify-runs/20261230075144）
  const _advisories = []
  const _seenAdv = new Set()
  for (const a of (Array.isArray(advisories) ? advisories : [])) {
    // 去重键按 message（同 message 不同 id 也合并为一条；无 message 回退 id）
    const key = typeof a === 'string' ? a : String((a && a.message) || (a && a.id) || '')
    if (!key || _seenAdv.has(key)) continue
    _seenAdv.add(key)
    _advisories.push(a)
  }
  return {
    // 2026-12-30-flow-snapshot-dedup：face 为 2026-12-30-micro-escalation-precheck-recovery 的冻结面预览字段；
    // 隔离验证输入按「最早 own 提交父」重建基线时可能无该声明——typeof 守卫兼容，主仓声明在场时行为不变。
    // eslint-disable-next-line no-undef
    findings, dirtyCount, dirtyOutsideFace, snapshotSig, ...(typeof face !== 'undefined' ? { face } : {}),
    blockers, advisories: _advisories, nextAction, pendingReview, supplements,
    validity: _validity, reconcile: reconcile || null,
  }
}

/**
 * 归属快照四分量签名（2026-12-24-micro-scope-delivery-governance D-005@v2 / FR-06 / R-03 P0）。
 * 背景：同一次 flow done 顶部快照到 patch 子步冻结之间隔着整轮实测，HEAD / 工作区可能漂移；HEAD+status
 * 两分量识别不了「同一 M 文件内容再变」「staged 内容变化」「claims 证据变化」→ 复用旧快照会把历史
 * --accept-dirty-gap 签收错误复用为免拦（独立实验实证）。本函数四分量任一变化即签名变化：
 *   - head：**实时** `git rev-parse HEAD`（禁止取快照记录的旧 head）
 *   - statusSha：`git status --porcelain -z -uall` 全量条目（xy/path/orig）序列 sha256
 *   - contentSha：交付 dirty 文件（status 条目按 collectFreezeFiles deliverable 同口径：剔 `.sillyspec/**`）
 *     的 worktree 字节内容串联 + `git ls-files -s -z -- <paths>` index blob 条目 sha256
 *     （工具治理路径不另剔——多一个敏感面方向保守；.sillyspec/ 必剔：变更目录随 flow done 写入会致恒漂移）
 *   - claimsSig：`.runtime/state/` 下 write-claims-*.jsonl / claims-*.jsonl / cli-claims-*.json 的 name:size:mtimeMs 序列
 * ownership 为 null / legacyFallback → null（无可复用快照，权威门自解析；调用方按保守分支处理）。
 * git 失败 → null（fail-safe：调用方视为「无签名」保守重解析）。
 * @param {{ cwd: string, specBase: string, ownership?: object|null }} args
 * @returns {{ head: string, statusSha: string, contentSha: string, claimsSig: string } | null}
 */
export function ownershipSnapshotSig({ cwd, specBase, ownership = null } = {}) {
  if (!ownership || ownership.legacyFallback === true || !Array.isArray(ownership.files)) return null
  try {
    const head = String(gitQuiet(cwd, ['rev-parse', 'HEAD']) || '').trim()
    if (!head) return null
    const entries = readGitStatusZ(cwd, { timeout: 30000 })
    if (entries === null) return null
    const sha = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex')
    const statusLines = []
    const dirtyDeliverable = []
    for (const e of entries) {
      if (!e || typeof e.path !== 'string') continue
      statusLines.push(`${e.x || ''}${e.y || ''}\0${e.path}\0${e.orig || ''}`)
      const p = e.path.replace(/\\/g, '/')
      if (p && !p.startsWith('.sillyspec/') && !dirtyDeliverable.includes(p)) dirtyDeliverable.push(p)
    }
    const contentParts = []
    for (const p of dirtyDeliverable) {
      // 逐文件流式哈希（2026-12-28-ownership-snapshot-slim）：不再把全文 toString('hex') 拼巨串——
      // 930+ dirty 文件时 hex 巨串（内容×2）是内存与墙钟放大器；Buffer 直灌 sha256 二进制安全，
      // 漂移检测语义不变（内容变 → 该文件 digest 变 → contentSha 变）。签名仅同进程比对、不持久化，无兼容面
      let digest = '<absent>'
      try { digest = createHash('sha256').update(readFileSync(join(cwd, p))).digest('hex') } catch { /* 删除态/不可读 → 占位 */ }
      contentParts.push(`${p}\0${digest}`)
    }
    if (dirtyDeliverable.length > 0) {
      try {
        contentParts.push('ls-files\0' + execFileSync('git', ['ls-files', '-s', '-z', '--', ...dirtyDeliverable], { cwd, encoding: 'utf8', timeout: 30000, windowsHide: true }))
      } catch { contentParts.push('ls-files\0<failed>') }
    }
    const claims = []
    try {
      const stateDir = join(specBase, '.runtime', 'state')
      for (const f of readdirSync(stateDir)) {
        if (!/^(?:write-claims-.*\.jsonl|claims-.*\.jsonl|cli-claims-.*\.json)$/.test(f)) continue
        const s = statSync(join(stateDir, f))
        claims.push(`${f}:${s.size}:${Math.floor(s.mtimeMs)}`)
      }
    } catch { /* state 目录缺席 → 空序列（目录出现即签名变化） */ }
    claims.sort()
    const sig = {
      head,
      statusSha: sha(statusLines.join('\n')),
      contentSha: sha(contentParts.join('\n')),
      claimsSig: sha(claims.join('\n')),
    }
    // 2026-12-30-flow-snapshot-dedup：签名成功后通知读快照（刷新 head、清 status 缓存、head 变则清 log/diff 缓存）；
    // 签名本身仍逐次 fresh 读（不缓存），通知仅用于让后续读取重取一次，不弱化验证。
    try { noteFlowSnapshotSignature({ cwd, head, entries }) } catch { /* 通知失败不影响签名 */ }
    return sig
  } catch { return null }
}

export default { collectCloseoutPreflight, ownershipSnapshotSig }
