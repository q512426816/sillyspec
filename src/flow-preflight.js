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
import { gitQuiet } from './git-helper.js'
import { join } from 'node:path'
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

export async function collectCloseoutPreflight({ cwd, specBase, change, st, freezeDirty = false, acceptDirtyGap = false, acceptOrphanFace = false, turbo = false, anchor = null, designExists = false }) {
  const findings = []
  let dirtyCount = null
  let dirtyOutsideFace = [] // FR-01 advisory 披露面（不阻断）
  const patchDone = st?.substeps?.patch === 'done'
  // ── acceptance 预判（2026-11-29-flow-entry-table-acceptance D-012@v1）──
  // 与 acceptance 权威子步同源谓词（漏报由子步兜底）；零写盘；谓词异常 fail-safe 静默放行。
  try {
    if (acceptanceRequired({ st, anchor, turbo, designExists })) {
      findings.push({ id: 'acceptance' })
    }
  } catch { /* 预检 fail-safe：异常静默放行（权威子步仍在原序兜底） */ }
  // ── dirty-gap / orphan-face 预判（镜像 patch 子步判定链）──
  if (!patchDone && st?.baseline_commit) {
    try {
      let exclusiveFrom = freezeDirty === true ? 'flag' : null
      if (exclusiveFrom == null) {
        try {
          const { shouldSkipGateSnapshotForWorktree } = await import('./run/gate-snapshot.js')
          if (shouldSkipGateSnapshotForWorktree(cwd)) exclusiveFrom = 'worktree'
        } catch { /* 判定异常按共享主仓（权威门同款） */ }
      }
      const exclusive = exclusiveFrom != null
      const committedRaw = String(gitQuiet(cwd, ['diff', '--name-only', `${st.baseline_commit}..HEAD`]) || '')
        .split('\n').map((s) => s.trim().replace(/\\/g, '/')).filter(Boolean)
      // 声明优先（2026-11-30-freeze-declared-governance-face）：预检与权威门同口径，声明面
      // 一并喂给提交面过滤，避免预检冻结面/缺口计数漂移。
      // ownership 同源（2026-12-18-shared-repo-change-ownership task-04 / T32）：预检自行解析与权威门
      // 同参数的 ChangeOwnership 快照（声明面 / 三侧归属 / 签收三元锚点剔除同链），保证预检与正式冻结门
      // 归属结果一致；解析失败或 legacyFallback → null，两路同回退旧口径。
      let ownershipSnap = null
      try {
        const { resolveChangeOwnership } = await import('./change-ownership.js')
        const _snap = await resolveChangeOwnership({ cwd, specBase, change })
        if (_snap && _snap.legacyFallback !== true) ownershipSnap = _snap
      } catch { ownershipSnap = null }
      const { filterCommittedFace, collectFreezeFiles, scanOrphanFace, acceptedGapCovers } = await import('./flow-parity.js')
      const ownPrefix = `.sillyspec/changes/${change}/`
      // 交付面收窄（2026-11-28-dirty-gate-deliverable-scope）：与权威门同源——design 文件
      // 变更清单非空时面外 dirty 不进 dirtyWarned（不预拦）；清单缺失 → 空数组 → 原 fail-closed。
      let declaredFace = []
      try {
        const { parseFileChangeListDetailed } = await import('./change-list.js')
        const { join: pjoin } = await import('node:path')
        declaredFace = parseFileChangeListDetailed(pjoin(specBase, 'changes', change, 'design.md'))
          .map((e) => String(e.path).replace(/^NEW:/, ''))
          .filter((p) => p && !p.startsWith('.sillyspec/'))
      } catch { /* 清单缺失/不可解析 → 原行为 */ }
      const committedRes = filterCommittedFace(committedRaw, ownPrefix, { cwd, specBase, baselineCommit: st.baseline_commit, declaredPaths: declaredFace, ownership: ownershipSnap, returnExcluded: true })
      const committed = committedRes.files
      const freeze = collectFreezeFiles({ cwd, specBase, change, committed, exclusive, declaredPaths: declaredFace, ownership: ownershipSnap, freezeDirty })
      dirtyCount = freeze.dirtyWarned.length
      dirtyOutsideFace = Array.isArray(freeze.dirtyOutsideFace) ? freeze.dirtyOutsideFace : []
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
  }
  return { findings, dirtyCount, dirtyOutsideFace }
}

export default { collectCloseoutPreflight }
