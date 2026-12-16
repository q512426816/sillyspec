/**
 * next.js — `sillyspec next` 项目状态探测（吸收 continue/resume 两个 skill 的手工探测表，
 * 2026-08-21 agent-手工产出审计第二批 G7/G8）。
 *
 * 两个 skill 各自维护一套「文件存在性状态机」推断表且内容重复，agent 每次手工跑
 * ls/cat 探测再查表——纯机械探测是 CLI 的本职。本模块输出「状态描述 + 下一步命令 +
 * 依据文件」，agent 按输出执行即可；skill 保留作兜底（CLI 不可用/输出异常时）。
 *
 * 纯 fs 探测（零 DB 依赖、零 token、快）：进度库的权威状态归 `sillyspec progress show`，
 * 本命令管「没有活跃进度时从产物文件反推该干什么」。决策表（两个 skill 合并）：
 *
 *   1. HANDOFF.json 存在 → 交接恢复
 *   2. 活跃变更（changes/ 非 archive）逐个推断：
 *      无文件→补 proposal / 无 design.md→brainstorm / 无 tasks.md→brainstorm 末步 /
 *      无 plan.md→plan / tasks.md 有未勾→execute / 全勾→archive（verify 已退役）
 *   3. 有 docs/<p>/scan/ 无活跃变更 → brainstorm（已扫描待开变更）
 *   4. 有 REQUIREMENTS.md/ROADMAP.md 无变更 → brainstorm（绿地已有需求）
 *   5. 什么都没有 → init（新项目）或 scan（棕地）
 */
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { resolveSpecDir } from './shared.js'
// Wave 8 / D-016@v1：MASTER 子包受阻判定与执行准入同源（inspectMaster/checkAdmission 纯同步只读；进度库只读直读经 master-status）
import { inspectMaster, checkAdmission } from '../master-status.js'

/**
 * 数 tasks.md checkbox：返回 { checked, total }（无文件 → {checked:0,total:0}）
 */
function countTasks(tasksPath) {
  if (!existsSync(tasksPath)) return { checked: 0, total: 0 }
  let checked = 0
  let total = 0
  for (const line of readFileSync(tasksPath, 'utf8').split('\n')) {
    const m = line.match(/^[-*]\s*\[([ xX])\]\s*task-\d+\b/)
    if (!m) continue
    total++
    if (m[1] !== ' ') checked++
  }
  return { checked, total }
}

/**
 * 单个活跃变更的产物推断：返回 { state, next, evidence }
 */
function inferChange(changeDir, name, specBase) {
  const has = (f) => existsSync(join(changeDir, f))
  // evidence 用真实 spec 根（平台模式=specRoot 绝对路径，此前硬编码 .sillyspec/ 前缀误导）
  const ev = (f) => join(specBase, 'changes', name, f)
  const t = countTasks(join(changeDir, 'tasks.md'))

  // MASTER 父包下一步建议（task-06）：plan 完成后指向可启动子包的 brainstorm（列可启动/受阻/缺件），
  // 不自动指向父包 execute。子包骨架/未启动由 master.json active 清单 + 子包目录实态派生。
  const masterPath = join(changeDir, 'master.json')
  if (existsSync(masterPath)) {
    try {
      const master = JSON.parse(readFileSync(masterPath, 'utf8'))
      if (master && master.active && Array.isArray(master.active.children)) {
        // Wave 8 / D-016@v1：受阻判定与真实执行准入同源——checkAdmission('child-start', phase plan) 按 dependencyAppliesToStage
        // 核上游真实交付（原「全部依赖目标一律标受阻且不核上游交付、并把受阻子包推荐为下一步」已退役）
        let summary = null
        try { summary = inspectMaster(name, null, { specBase }) } catch { summary = null }
        const childInfo = master.active.children.map((ch) => {
          const dir = String(ch.dir)
          const cdir = join(specBase, 'changes', dir)
          const adir = join(specBase, 'changes', 'archive', dir)
          const flow = existsSync(join(cdir, 'flow-state.yaml')) || existsSync(join(adir, 'flow-state.yaml'))
          let designText = ''
          if (existsSync(join(cdir, 'design.md'))) { try { designText = readFileSync(join(cdir, 'design.md'), 'utf8') } catch { /* ignore */ } }
          const skeleton = !designText || /<!--SKELETON:TODO/.test(designText)
          const started = flow || (!skeleton && (existsSync(join(cdir, 'plan.md')) || existsSync(join(adir, 'close-receipt.md'))))
          let blockedBy = null
          let blockedStages = []
          if (summary) {
            // 审查 P2-4 返修：启动前按 brainstorm+plan 两阶段并核（与 childFlowLaneAdmission / 完成门同源）——brainstorm 阶段依赖的子包同样标受阻
            const depSet = new Set()
            for (const ph of ['brainstorm', 'plan']) {
              const adm = checkAdmission(summary, 'child-start', { childId: String(ch.id), phase: ph })
              for (const r of adm.reasons || []) if (r.startsWith('dependency_unmet:')) { depSet.add(r.slice('dependency_unmet:'.length)); blockedStages.push(ph) }
            }
            if (depSet.size > 0) blockedBy = [...depSet]
          }
          return { id: String(ch.id), dir, required: ch.required !== false, blocked: Boolean(blockedBy), blockedBy, blockedStages: [...new Set(blockedStages)], started, exists: existsSync(cdir) || existsSync(adir), skeleton }
        })
        const pending = childInfo.filter((c) => !c.started)
        if (pending.length > 0) {
          const dirOf = (id) => { const ch = master.active.children.find((x) => String(x.id) === String(id)); return ch ? String(ch.dir) : String(id) }
          const phaseCodes = (summary?.dependencyDiagnostics || []).map((d) => d.code).filter((c) => c.startsWith('dependency_phase_'))
          // 复核 P2-C：owner_unresolved 诊断只追加到「to」归属的子包行并带 from→to
          const ownerDiags = summary?.dependencyDiagnostics || []
          const itemOwnerOf = (nodeId) => { const it = (master.active.items || []).find((x) => String(x.id) === String(nodeId)); return it && it.targetChildId ? String(it.targetChildId) : String(nodeId) }
          const ownerNoteOf = (childId) => {
            const hits = ownerDiags.filter((d) => d.code && d.code.startsWith('dependency_owner_unresolved:') && itemOwnerOf(d.to) === String(childId))
            return hits.length ? `；${hits.map((d) => `${d.code}（${d.from}→${d.to}）`).join('、')}：上游为父包自身交付项，无子包交付判定源（仅登记诊断，不阻断——如需强约束请以上游子包为依赖上游）` : ''
          }
          const phaseDiag = phaseCodes.length
            ? `（部分依赖 ${phaseCodes.join('、')} 按全阶段保守生效，重提案声明合法阶段后经修订批准可恢复并行）`
            : ''
          const lines = pending.map((c) => `- ${c.dir}（子包 ${c.id}）：${c.blocked ? `受阻（等待上游 ${(c.blockedBy || []).join('、')} 有效交付；受约束阶段 ${(c.blockedStages || []).join('/')}${phaseDiag}）` : (c.exists ? '骨架/未完成，待 brainstorm' : '目录缺失，待父包完成门自动建包')}${ownerNoteOf(c.id)}`)
          const free = pending.filter((c) => !c.blocked)
          const upstreamDirs = [...new Set(pending.flatMap((c) => c.blockedBy || []).map(dirOf))]
          return {
            state: `${name}：MASTER 父包（active r${master.active.revision}）待子包推进（${pending.length} 个未启动${free.length < pending.length ? `，${pending.length - free.length} 个受阻` : ''}）`,
            next: free.length > 0
              ? `sillyspec run brainstorm --change ${free[0].dir}（父包 plan 后先推进可启动子包，不自动进入父包 execute；受阻/缺件见 evidence）`
              : `先推进上游交付：${upstreamDirs.join('、') || '（见 evidence）'}（下游子包依赖其有效交付，交付后自动解除受阻；不自动进入父包 execute）`,
            evidence: [ev('master.json'), ...pending.map((c) => ev(`../${c.dir}`))],
            detailLines: lines,
          }
        }
      }
    } catch { /* master.json 损坏/不可读走常规推断 */ }
  }

  // 轻量变更（thin/flow）优先分支（2026-09-25-quick-channel-retire 评审 P1）：flow-state.yaml
  // 在场 = 轻量变更，续跑/收口走 flow 协议——run <stage> 对 thin 变更会被混跑守卫拒
  //（升厚须用户同意带 --upgrade-thick），按 task 勾选给恢复/收口两态
  if (has('flow-state.yaml')) {
    const state = t.total > 0 && t.checked >= t.total
      ? `${name}：轻量变更 task 全勾，待收口`
      : `${name}：轻量变更进行中（task ${t.checked}/${t.total}）`
    return {
      state,
      next: `sillyspec flow start --change ${name}（恢复简报；干完跑 flow done 收口）`,
      evidence: [ev('flow-state.yaml'), ev('tasks.md')],
    }
  }

  if (!has('proposal.md') && !has('design.md') && !has('tasks.md') && !has('plan.md')) {
    return { state: `${name}：变更目录为空`, next: 'sillyspec run brainstorm（完善 proposal）或清理该空目录', evidence: [ev('（无产物）')] }
  }
  if (!has('design.md')) {
    return { state: `${name}：有 proposal 缺 design.md`, next: `sillyspec run brainstorm --change ${name}（推进到设计产物）`, evidence: [ev('proposal.md')] }
  }
  if (!has('tasks.md')) {
    return { state: `${name}：有 design 缺 tasks.md`, next: `sillyspec run brainstorm --change ${name}（末步生成规范文件）`, evidence: [ev('design.md')] }
  }
  if (!has('plan.md')) {
    return { state: `${name}：有 tasks.md 缺 plan.md`, next: `sillyspec run plan --change ${name}`, evidence: [ev('tasks.md')] }
  }
  if (t.total > 0 && t.checked < t.total) {
    return {
      state: `${name}：执行中（task ${t.checked}/${t.total}）`,
      next: `sillyspec run execute --change ${name}`,
      evidence: [ev('plan.md'), ev('tasks.md')],
    }
  }
  // verify 阶段已退役（2026-11-26-verify-stage-retire）：task 全勾即待归档
  return { state: `${name}：task 全勾，待归档`, next: `sillyspec run archive --change ${name}`, evidence: [ev('tasks.md'), ev('plan.md')] }
}

/**
 * 探测当前项目状态与下一步命令。
 * @param {{ cwd: string, specDir?: string|null }} opts
 * @returns {{ state: string, next: string, evidence: string[], activeChanges: Array<{name,checked,total}> }}
 *   activeChanges 附带各变更 task 勾选进度（供 --json 消费）；evidence 为相对 spec 根的路径
 */
export function detectNextStep({ cwd, specDir = null }) {
  const specBase = resolveSpecDir(cwd, { specDir })
  const changesRoot = join(specBase, 'changes')

  // 1. HANDOFF 交接
  for (const handoff of [join(cwd, 'HANDOFF.json'), join(specBase, 'HANDOFF.json')]) {
    if (existsSync(handoff)) {
      return { state: '存在 HANDOFF.json（上次会话交接）', next: '读 HANDOFF.json 后从交接点继续（sillyspec progress show 看活跃进度）', evidence: [handoff], activeChanges: [] }
    }
  }

  // 2. 活跃变更（排除 archive）
  let active = []
  try {
    active = readdirSync(changesRoot, { withFileTypes: true })
      .filter(e => e.isDirectory() && e.name !== 'archive')
      .map(e => e.name)
      .sort()
  } catch { /* 无 changes/ 目录 */ }
  if (active.length > 0) {
    // 多活跃时逐个推断全报告，next 取第一个（字典序最前）的；调用方输出含全部状态行
    const inferences = active.map(name => inferChange(join(changesRoot, name), name, specBase))
    const progress = active.map((name, i) => {
      const t = countTasks(join(changesRoot, name, 'tasks.md'))
      return { name, checked: t.checked, total: t.total, state: inferences[i].state }
    })
    return { state: inferences.map(i => i.state).join('；'), next: inferences[0].next, evidence: inferences[0].evidence, activeChanges: progress, detailLines: inferences.flatMap(i => i.detailLines || []) }
  }

  // 3. 已扫描无变更
  const docsDir = join(specBase, 'docs')
  try {
    const scanned = readdirSync(docsDir, { withFileTypes: true })
      .filter(e => e.isDirectory() && existsSync(join(docsDir, e.name, 'scan')))
    if (scanned.length > 0) {
      return { state: `已扫描（${scanned.length} 个项目文档），无活跃变更`, next: 'sillyspec run brainstorm "你的想法"', evidence: [join('.sillyspec', 'docs', scanned[0].name, 'scan')], activeChanges: [] }
    }
  } catch { /* 无 docs/ */ }

  // 4. 绿地已有需求
  for (const f of ['REQUIREMENTS.md', 'ROADMAP.md']) {
    if (existsSync(join(specBase, f))) {
      return { state: `绿地项目已有 ${f}，无活跃变更`, next: 'sillyspec run brainstorm "你的想法"', evidence: [join('.sillyspec', f)], activeChanges: [] }
    }
  }

  // 5. 什么都没有
  return { state: '未初始化（无 .sillyspec 产物）', next: 'sillyspec init（新项目）或 sillyspec scan（棕地项目）', evidence: [], activeChanges: [] }
}
