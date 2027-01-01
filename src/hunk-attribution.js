/**
 * hunk-attribution —— 提交面行级归属门（2026-09-27-hunk-attribution-gate）。
 *
 * 背景事故（本仓 4f859053 实证）：两个会话并发编辑同一文件，文件级 pathspec 提交把并行
 * 会话 25 行在途代码夹带进冻结面——规则 11 的文件级对账防「别的文件」，防不住「同一文件
 * 里别人的行」。用户裁决：不默认挂工作树（合并税过重，wt-parallel-commit-race 等坑史为
 * 证），改为把对账升到 hunk 级归属门。
 *
 * 三类信号（诚实口径：机器无法判定「哪行是谁的」，门的目标是把静默混合变成显式中断）：
 *   ① 未归因文件：提交面文件不在本变更声明面（design 清单 ∪ requirements 测试绑定 ∪
 *      micro_anchor.scope ∪ flow-state execution_supplements，复用 parseFileChangeList /
 *      extractRequirementBindings / testAnchorFile 同源解析）；
 *      其中「窗口内全部提交均属他侧变更名」的文件改判他侧归因（提交事实，2026-10-05-
 *      hunk-gate-commit-attribution：归档他侧变更声明面不可见致误报——信息行不计数 ok 面）；
 *   ② 跨变更竞争：其他活跃变更的声明面与提交面相交——同文件无法按行归属，显式列出
 *      竞争文件、对方变更名与 hunk 数，收口前人工核对；
 *   ③ 在途残留：提交面文件当前工作树仍有未提交 diff——活跃并发 WIP 信号。
 *
 * 分级：local.yaml hunk_gate（warn 默认 / error / off）。error 档由接线方（flow.js probes
 * 子步）阻断收口；本模块只产结果不执法。fail-soft：非 git 环境与异常降级跳过。
 *
 * 并行降噪（2026-12-30-micro-contract-and-hunk-noise FR-04/05）：窗口提交面按互斥桶汇总（本变更声明面
 * 归因 / 他侧归因 / 同文件混合 / 未归因）；已被可靠判为纯他侧且不在声明面的窗口文件不再重复列入
 * 跨变更竞争，其工作树未提交修改（无本变更 working own 锚点）归 foreignWip 信息桶（不阻 ok、不报残留）；
 * 声明面内/混合/他侧提交叠加本变更 WIP（ownership working own 锚点）/无 ownership 或 degraded 保持 ⚠️；
 * warn 默认聚合同类条目（render opts.verbose 全量）。
 *
 * ownership 适配（2026-12-18-shared-repo-change-ownership task-03）：传入 ChangeOwnership 快照
 * （opts.ownership）时，①②按 hunk 级归属细分——提交面无本变更 own 行 → 他侧归因（ownership）；
 * 同文件同时含 own 行与他侧行 → 跨变更竞争（ownership 混合）；全部 own 但不在声明面 → 仍未归因
 * （声明缺口）。分桶（unattributed/foreignByCommit/contended/residue）与 warn|error|off 语义不变；
 * 快照 legacyFallback → 整体旧实现；单文件 degraded（超帽/有损/删除行未反查）→ 需要证据完整性的结论
 * （无 own 行 / 全 own）回退旧实现，仅保留「own 行与他侧行同时在场」这一确定的混合结论；未传时行为与现网一致。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomicSync } from './fs-atomic.js'
import { scopeEntryMatches } from './change-list.js'
import { readFlowState } from './flow-state.js'

/** local.yaml 读 hunk_gate（warn|error|off，默认 warn；CRLF 容错）。 */
export function readHunkGate(specBase) {
  try {
    const raw = readFileSync(join(specBase, 'local.yaml'), 'utf8')
    const m = raw.match(/^\s*hunk_gate\s*:\s*['\"]?(warn|error|off)['\"]?\s*$/m)
    return m ? m[1] : 'warn'
  } catch {
    return 'warn'
  }
}

function normalizePath(p) {
  return String(p).replace(/^NEW:\s*/, '').replace(/\\/g, '/').trim()
}

/**
 * 本变更声明面（design 清单 ∪ requirements 测试绑定路径 ∪ micro_anchor.scope〔仅 micro〕 ∪
 * flow-state execution_supplements[].path〔仅只读并入，不改 design/批准面〕）。解析器与
 * flow done 既有「提交面夹带嫌疑 advisory」同源（不二算口径一致）。
 * micro 并入（2026-12-24-micro-scope-delivery-governance D-001@v1 / D-014 执行期裁决）：无 design.md 时
 * 声明面权威源是 flow-state.micro_anchor.scope——目录 scope 下声明面内文件保留 declared 标签、不被归入
 * unattributed；scope 条目经 normalizePath 剥 NEW: 但**保留尾斜杠**（目录语义由 scopeEntryMatches 消费）。
 * execution_supplements 并入（2027-01-01-closeout-evidence-receipt-gaps FR-04）：flow done 按证据自动对账
 * 记入执行期补充的合格测试文件不再报「未归因」（真正不在任何声明面的文件仍告警）。
 * @returns {{ declared: Set<string>, parseFailed: boolean }}
 */
export async function collectDeclaredFace(changeDir, change) {
  const declared = new Set()
  let parseFailed = false
  try {
    const { parseFileChangeList } = await import('./change-list.js')
    for (const p of parseFileChangeList(join(changeDir, 'design.md'))) declared.add(normalizePath(p))
  } catch { parseFailed = true }
  try {
    const st = readFlowState(changeDir)
    if (st && st.mode === 'micro' && st.micro_anchor && Array.isArray(st.micro_anchor.scope)) {
      for (const p of st.micro_anchor.scope) {
        const n = normalizePath(p)
        if (n) declared.add(n)
      }
    }
    if (st && Array.isArray(st.execution_supplements)) {
      for (const s of st.execution_supplements) {
        const n = normalizePath(s && s.path)
        if (n) declared.add(n)
      }
    }
  } catch { /* flow-state 缺失/损坏 → 不并入 */ }
  try {
    const { extractRequirementBindings } = await import('./flow-draft.js')
    const { testAnchorFile } = await import('./test-bindings.js')
    for (const row of extractRequirementBindings({ changeDir, change })) {
      for (const t of row.tests || []) declared.add(normalizePath(testAnchorFile(t)))
    }
  } catch { parseFailed = true }
  return { declared, parseFailed }
}

/** 其他活跃变更的声明面（排除 archive 与本变更；design 缺失的变更跳过）。 */
async function collectForeignDeclarations(specBase, changeName) {
  const map = new Map() // file -> Set<changeName>
  const changesRoot = join(specBase, 'changes')
  let dirs
  try { dirs = readdirSync(changesRoot, { withFileTypes: true }) } catch { return map }
  const { parseFileChangeList } = await import('./change-list.js')
  for (const d of dirs) {
    if (!d.isDirectory()) continue
    if (d.name === 'archive' || d.name === changeName) continue
    const designPath = join(changesRoot, d.name, 'design.md')
    if (!existsSync(designPath)) continue
    try {
      for (const p of parseFileChangeList(designPath)) {
        const f = normalizePath(p)
        if (!map.has(f)) map.set(f, new Set())
        map.get(f).add(d.name)
      }
    } catch { /* 单变更解析失败跳过（fail-soft） */ }
  }
  return map
}

/** 数某文件 baseline..HEAD 的 hunk 数（二进制/重命名无 @@ 头计 0——按文件级处理）。 */
function countHunks(gitFn, cwd, baselineCommit, file) {
  try {
    const out = gitFn(cwd, ['diff', `${baselineCommit}..HEAD`, '--', file])
    const text = String(out || '')
    let n = 0
    for (const line of text.split('\n')) if (line.startsWith('@@')) n++
    return n
  } catch {
    return -1
  }
}

/** 当前工作树未提交修改文件集（M 状态；新增未跟踪不算——residue 只关心已提交文件的并发改动）。 */
function collectWorkingTreeModified(gitFn, cwd) {
  try {
    const out = gitFn(cwd, ['status', '--porcelain'])
    const set = new Set()
    for (const line of String(out || '').split('\n')) {
      const status = line.slice(0, 2)
      const path = normalizePath(line.slice(3).split(' -> ').pop())
      // porcelain XY 双列：X=暂存位 Y=工作树位（" M a.js" 是未暂存修改）——任一列 M/A 都算在途
      if ((status[0] === 'M' || status[0] === 'A' || status[1] === 'M' || status[1] === 'A') && path) set.add(path)
    }
    return set
  } catch {
    return null
  }
}

/**
 * 行级归属门主体。committedFiles 为 baseline..HEAD 提交面文件清单（相对路径正斜杠）。
 * @param {{ cwd: string, specBase: string, changeName: string, baselineCommit: string, committedFiles: string[], gitFn: Function, gate?: string, ownership?: object|null }} p
 *   ownership：ChangeOwnership 快照（可选）——传入且非 legacyFallback 时按 hunk 级归属细分（见文件头）；
 *   单文件 degraded 回退旧实现；未传时行为与现网一致。
 * @returns {{ ok: boolean, degraded: boolean, gate: string, unattributed: Array,
 *   contended: Array, residue: Array, notes: string[] }}
 */
export async function runHunkAttributionGate({ cwd, specBase, changeName, baselineCommit, committedFiles, gitFn, gate = 'warn', ownership = null }) {
  const result = { ok: true, degraded: false, gate, faceCount: 0, unattributed: [], foreignByCommit: [], contended: [], residue: [], foreignWip: [], summary: null, notes: [] }
  if (gate === 'off') {
    result.notes.push('hunk_gate=off——归属门关闭')
    return result
  }
  if (!baselineCommit || !Array.isArray(committedFiles) || committedFiles.length === 0) {
    result.notes.push('提交面为空或基线缺失——归属门跳过')
    return result
  }
  const changeDir = join(specBase, 'changes', changeName)
  const { declared } = await collectDeclaredFace(changeDir, changeName)

  const deliverables = committedFiles
    .map(normalizePath)
    .filter((f) => !f.startsWith('.sillyspec/'))
  result.faceCount = deliverables.length

  // ownership 快照（非 legacyFallback）可用时按 hunk 级归属细分；单文件 degraded → 该文件回退旧实现
  const ownFace = new Map()
  const ownCommits = new Map()
  if (ownership && ownership.legacyFallback !== true) {
    for (const f of ownership.files || []) ownFace.set(normalizePath(f.path), f)
    for (const c of ownership.commits || []) if (c && c.sha) ownCommits.set(c.sha, c)
  }
  let extractNames = null
  if (ownFace.size > 0) {
    try { const m = await import('./foreign-declared.js'); extractNames = m.extractChangeNames } catch { extractNames = null }
  }
  const ownOfFile = (f) => {
    const fe = ownFace.get(f)
    if (!fe) return null
    const hunks = fe.hunks || []
    const hasOwnAnchor = hunks.some((h) => (h.anchorOwnership || []).includes('own'))
    const hasOwn = fe.attribution === 'own' || hasOwnAnchor || Object.keys(fe.fileLevelOwned || {}).length > 0
    const hasForeign = fe.attribution === 'foreign' || hunks.some((h) => h.attribution === 'foreign' || (h.anchorOwnership || []).includes('foreign'))
    const foreignCommits = (fe.commits || []).filter((s) => (ownCommits.get(s) || {}).ownership === 'foreign')
    const owners = [...new Set(foreignCommits.flatMap((s) => (extractNames ? extractNames(ownCommits.get(s).subject || '') : [])))]
    // degraded（超帽/有损/删除行未反查）→ 证据不完整：「无 own 行」「全 own」等需要完整性的结论回退旧实现；
    // 只有「own 行与他侧行同时在场」是正向证据（缺失证据不会制造出这两种锚点），保留为确定的混合结论
    const certainMixedOnly = fe.degraded === true
    if (certainMixedOnly && !(hasOwn && hasForeign)) return null
    return { fe, hasOwn, hasForeign, foreignShas: foreignCommits.map((s) => s.slice(0, 8)), owners, hunks: hunks.length }
  }

  // ① 未归因文件（声明面全空时降为提示，不指认夹带——advisory 同口径）
  const declaredList = [...declared]
  const isDeclared = (f) => declaredList.some((d) => scopeEntryMatches(f, d))
  const ownershipUsable = Boolean(ownership && ownership.legacyFallback !== true)
  // ownership 可信纯他侧（无本变更 own 证据、非 degraded）——用于在途残留降噪（他侧 WIP 归 foreignWip 信息桶）
  const ownershipReliableForeign = (f) => {
    if (!ownershipUsable) return false
    const fe = ownFace.get(f)
    if (!fe || fe.degraded === true) return false
    const hasOwn = fe.attribution === 'own' || (fe.hunks || []).some((h) => (h.anchorOwnership || []).includes('own')) || Object.keys(fe.fileLevelOwned || {}).length > 0
    const hasForeign = fe.attribution === 'foreign' || (fe.hunks || []).some((h) => h.attribution === 'foreign' || (h.anchorOwnership || []).includes('foreign'))
    return hasForeign && !hasOwn
  }
  if (declared.size > 0) {
    const undeclared = deliverables.filter((f) => !isDeclared(f))
    // 他侧归因改判（提交事实，2026-10-05-hunk-gate-commit-attribution）：collectForeignDeclarations
    // 只扫活跃变更（排 archive/）——归档他侧交付落本窗口时报「未归因」，指引「pathspec 隔离/
    // 补 design 自声明」双误导（F-4 实证：他侧 546720ea 已归档交付被指为在途）。按提交 message
    // 变更名归属（commitAttributionForChange+isForeignByCommit，与 patch 冻结 filterCommittedFace
    // 同源）：窗口内全部提交均属他侧变更名 → 他侧归因（ℹ️ 信息行、不计 ok 阻断面）；
    // 2026-11-08-bare-commit-attribution-narrow 细分：纯裸提交（无名无 task token——release
    // 生成器/Merge/归档 chore 形态）touch 同判他侧归因（坑②污染源，owners 空数组——渲染走
    // 纯裸分支）；token 裸/本变更名提交触碰的文件保持未归因（fail-closed 原口径）。切分不可得
    // （非 git/git 失败 → null）保持全量未归因，不放宽。
    let attr = null
    let isForeign = null
    try {
      const m = await import('./foreign-declared.js')
      attr = m.commitAttributionForChange(cwd, specBase, changeName, baselineCommit)
      isForeign = m.isForeignByCommit
    } catch { /* 同源切分不可得 → 原口径 */ }
    for (const f of undeclared) {
      const o = ownOfFile(f)
      if (o) {
        if (!o.hasOwn && o.hasForeign) { result.foreignByCommit.push({ file: f, owners: o.owners, ownershipForeign: true }); continue }
        if (o.hasOwn && o.hasForeign) { result.contended.push({ file: f, by: o.owners.length ? o.owners : o.foreignShas, byOwnership: true, hunks: o.hunks }); continue }
        // 全部 own（或仅 own 证据）但不在声明面 → 声明缺口，仍未归因
        if (o.hasOwn) { result.unattributed.push({ file: f, hunks: o.hunks }); continue }
        // 无 own 无 foreign（仅 ambiguous 锚点）→ 旧口径
      }
      const entry = attr ? attr.get(f) : null
      if (isForeign && isForeign(entry, changeName)) {
        result.foreignByCommit.push({ file: f, owners: [...entry.owners] })
      } else {
        result.unattributed.push({ file: f, hunks: countHunks(gitFn, cwd, baselineCommit, f) })
      }
    }
    // 声明面内文件的 hunk 级混合/他侧：ownership 可得时按 hunk 归属判（混合/他侧）；
    // 旧口径（无 ownership 证据）也回看提交归属按本变更核对（commitAttributionForChange
    // 语义，2026-12-28-mm-t3-worktree-evidence task-04）——声明面内文件窗口提交全部属他侧
    // 变更名/纯裸 → 他侧归因，不借他会话提交凑本变更证据。
    for (const f of deliverables) {
      if (!isDeclared(f)) continue
      const o = ownOfFile(f)
      if (o) {
        if (o.hasOwn && o.hasForeign) result.contended.push({ file: f, by: o.owners.length ? o.owners : o.foreignShas, byOwnership: true, hunks: o.hunks, declared: true })
        else if (!o.hasOwn && o.hasForeign) result.foreignByCommit.push({ file: f, owners: o.owners, ownershipForeign: true, declared: true })
        continue
      }
      if (isForeign) {
        const entry = attr ? attr.get(f) : null
        if (isForeign(entry, changeName)) {
          result.foreignByCommit.push({ file: f, owners: [...entry.owners], declared: true })
        }
      }
    }
  } else {
    result.notes.push('本变更无文件声明面（design 无清单、requirements 无绑定）——未归因判定降为提示')
  }

  const foreignFileSet = new Set(result.foreignByCommit.map((x) => x.file))
  const mixedFileSet = new Set(result.contended.filter((c) => c.byOwnership).map((c) => c.file))

  // ② 跨变更竞争（同文件无法按行归属——显式暴露）；已按 ownership 判混合的文件不重复列；
  //    已可靠判为纯他侧且不在本变更声明面的窗口文件不属本变更交付面——不因其他活跃变更声明而重复报竞争。
  const foreign = await collectForeignDeclarations(specBase, changeName)
  for (const f of deliverables) {
    const by = foreign.get(f)
    if (!by || by.size === 0) continue
    if (result.contended.some((c) => c.file === f)) continue
    if (foreignFileSet.has(f) && !isDeclared(f)) continue
    result.contended.push({ file: f, by: [...by], hunks: countHunks(gitFn, cwd, baselineCommit, f) })
  }

  // ③ 在途残留：本变更相关（声明面/混合/未归因）文件 dirty 仍 ⚠️；纯他侧文件（非声明面 + ownership 可信
  //    纯他侧无 own 锚点）的 dirty 归他侧在途 WIP 信息桶（foreignWip，不重复报警）；「他侧提交叠加本变更
  //    未提交修改」时 ownership 因 working own 锚点判混合（不落 foreignFileSet）→ 仍走 residue；无 ownership
  //    快照或证据不完整（degraded）时保持旧口径 ⚠️（不放宽）。
  const modified = collectWorkingTreeModified(gitFn, cwd)
  if (modified) {
    for (const f of deliverables) {
      if (!modified.has(f)) continue
      if (foreignFileSet.has(f) && !isDeclared(f) && ownershipReliableForeign(f)) {
        result.foreignWip.push({ file: f })
        continue
      }
      result.residue.push({ file: f })
    }
  }

  // 汇总口径（互斥分桶）：窗口提交面 = 本变更声明面归因 + 他侧归因 + 同文件混合 + 未归因。
  result.summary = {
    windowFace: deliverables.length,
    declaredFace: declared.size > 0,
    declaredOwn: declared.size > 0
      ? Math.max(0, deliverables.length - result.foreignByCommit.length - mixedFileSet.size - result.unattributed.length)
      : null,
    foreign: result.foreignByCommit.length,
    mixed: mixedFileSet.size,
    unattributed: result.unattributed.length,
    contended: result.contended.filter((c) => !c.byOwnership).length,
    residue: result.residue.length,
    foreignWip: result.foreignWip.length,
  }

  result.ok = result.unattributed.length === 0 && result.contended.length === 0

  // 完整明细落盘（审计/明细查询面；warn 聚合渲染时据此查全量）：changeDir/hunk-gate-report.json，best-effort。
  try {
    if (specBase && changeName) {
      const reportDir = join(specBase, 'changes', changeName)
      if (existsSync(reportDir)) {
        writeAtomicSync(join(reportDir, 'hunk-gate-report.json'), JSON.stringify({
          schemaVersion: 1, at: new Date().toISOString(), gate, ...result,
        }, null, 2) + '\n')
      }
    }
  } catch { /* 报告落盘失败不阻断门禁结论 */ }
  return result
}

/**
 * 渲染（warn/error 由接线方选择输出流；本函数只产行）。
 * opts.verbose=true 时同类条目全量展开；缺省（warn）同类超过 MAX_INLINE 条时聚合（保留示例 + 总数 +
 * 完整明细指引「变更目录 hunk-gate-report.json / flow done --hunk-verbose」），减少并行开发刷屏。
 */
export function renderHunkAttributionLines(r, opts = {}) {
  const verbose = Boolean(opts && opts.verbose)
  const MAX_INLINE = 3
  const namesHint = (list, n = 5) => `${list.slice(0, n).join('、')}${list.length > n ? ' 等' : ''}`
  const fullHint = '完整明细见变更目录 hunk-gate-report.json 或重跑 flow done --hunk-verbose'
  const L = []
  if (!r || r.gate === 'off' || r.degraded) {
    L.push(`- 不适用（${r && r.gate === 'off' ? 'hunk_gate=off' : '降级跳过（非 git 环境或异常）'}）`)
    for (const n of (r && r.notes) || []) L.push(`- ℹ️ ${n}`)
    return L
  }
  const fb = r.foreignByCommit || []
  const un = r.unattributed || []
  const ct = r.contended || []
  const rs = r.residue || []
  const fw = r.foreignWip || []
  const s = r.summary || null
  if (s && s.declaredFace === false) {
    L.push(`- ℹ️ 提交窗口（baseline..HEAD）${s.windowFace} 个文件：本变更无文件声明面——未归因判定降为提示`)
  } else if (s) {
    L.push(`- ℹ️ 提交窗口（baseline..HEAD）${s.windowFace} 个文件：本变更声明面归因 ${s.declaredOwn}、他侧归因 ${s.foreign}、同文件混合 ${s.mixed}、未归因 ${s.unattributed}`)
  } else {
    // 旧形态（无 summary 字段，如外部采样对象）：按既有字段推算互斥口径
    const mixedN = new Set(ct.filter((c) => c.byOwnership).map((c) => c.file)).size
    const ownN = Math.max(0, (r.faceCount || 0) - un.length - fb.length - mixedN)
    L.push(`- ℹ️ 提交窗口（baseline..HEAD）${r.faceCount || 0} 个文件：本变更声明面归因 ${ownN}、他侧归因 ${fb.length}、同文件混合 ${mixedN}、未归因 ${un.length}`)
  }
  const renderForeign = (x) => {
    if (x.ownershipForeign) {
      return (x.owners || []).length > 0
        ? `- ℹ️ 他侧归因（ownership hunk 级）：\`${x.file}\` 提交面无本变更 own 行（窗口提交属 ${x.owners.join('、')}）——patch 冻结面同口径剔除`
        : `- ℹ️ 他侧归因（ownership hunk 级）：\`${x.file}\` 提交面无本变更 own 行（窗口提交未带变更名）——patch 冻结面同口径剔除；若确属本变更交付，带变更名重新提交或补 write-claims 证据`
    }
    return (x.owners || []).length > 0
      ? `- ℹ️ 他侧归因（提交事实）：\`${x.file}\` 窗口提交全部属 ${x.owners.join('、')}——非本变更交付（他侧变更），patch 冻结面同口径剔除`
      : `- ℹ️ 他侧归因（提交事实）：\`${x.file}\` 窗口内仅纯裸提交（无名无 task token——release 生成器/Merge/归档 chore 形态）触碰——坑②污染源剔除，patch 冻结面同口径剔除；若确属本变更交付，补 design 自声明或带 task token 重新提交`
  }
  if (fb.length <= MAX_INLINE || verbose) {
    for (const x of fb) L.push(renderForeign(x))
  } else {
    for (const x of fb.slice(0, MAX_INLINE)) L.push(renderForeign(x))
    L.push(`- ℹ️ 其余 ${fb.length - MAX_INLINE} 个他侧归因文件已聚合（${namesHint(fb.slice(MAX_INLINE).map((x) => x.file))}）——${fullHint}`)
  }
  const renderUn = (u) => `- ⚠️ 未归因：\`${u.file}\`（${u.hunks >= 0 ? `${u.hunks} hunk` : 'hunk 数不可得'}）不在 design 清单、requirements 测试绑定与 execution_supplements——属并行会话在途交付则须显式 pathspec 隔离并协调归属；属本变更则补 design 自声明`
  if (un.length <= MAX_INLINE || verbose) {
    for (const u of un) L.push(renderUn(u))
  } else {
    for (const u of un.slice(0, MAX_INLINE)) L.push(renderUn(u))
    L.push(`- ⚠️ 其余 ${un.length - MAX_INLINE} 个未归因文件已聚合（${namesHint(un.slice(MAX_INLINE).map((u) => u.file))}）——${fullHint}`)
  }
  const renderCt = (c) => {
    if (c.byOwnership) {
      return `- ⚠️ 同文件混合提交（ownership）：\`${c.file}\` 提交面同时含本变更 own 行与他侧行（${(c.by || []).join('、') || '他侧提交'}；${c.hunks >= 0 ? `${c.hunks} hunk` : '?'}）——收口前逐 hunk 核对；冻结面按 anchorOwnership 只取 own 行`
    }
    return `- ⚠️ 跨变更竞争：\`${c.file}\` 同时被活跃变更 ${c.by.join('、')} 声明（${c.hunks >= 0 ? `${c.hunks} hunk` : '?'}）——同文件无法按行归属，收口前逐 hunk 核对全部改动确属本变更，否则协调串行或拆分提交`
  }
  if (ct.length <= MAX_INLINE || verbose) {
    for (const c of ct) L.push(renderCt(c))
  } else {
    for (const c of ct.slice(0, MAX_INLINE)) L.push(renderCt(c))
    L.push(`- ⚠️ 其余 ${ct.length - MAX_INLINE} 个跨变更竞争/同文件混合条目已聚合（${namesHint(ct.slice(MAX_INLINE).map((c) => c.file))}）——${fullHint}`)
  }
  const renderRs = (x) => `- ⚠️ 在途残留：\`${x.file}\` 已进提交面但当前工作树仍有未提交修改——活跃并发 WIP 信号，确认无 interleaved 提交风险`
  if (rs.length <= MAX_INLINE || verbose) {
    for (const x of rs) L.push(renderRs(x))
  } else {
    for (const x of rs.slice(0, MAX_INLINE)) L.push(renderRs(x))
    L.push(`- ⚠️ 其余 ${rs.length - MAX_INLINE} 个在途残留文件已聚合（${namesHint(rs.slice(MAX_INLINE).map((x) => x.file))}）——${fullHint}`)
  }
  if (fw.length > 0) {
    const list = fw.map((x) => x.file)
    L.push(verbose || list.length <= 8
      ? `- ℹ️ 他侧在途 WIP：${list.length} 个纯他侧提交文件当前工作树仍有未提交修改（非本变更归属，不报本变更残留）：${list.join('、')}`
      : `- ℹ️ 他侧在途 WIP：${list.length} 个纯他侧提交文件当前工作树仍有未提交修改（非本变更归属，不报本变更残留）：${namesHint(list)}（${fullHint}）`)
  }
  if (un.length === 0 && ct.length === 0 && rs.length === 0) {
    L.push('- ✅ 提交窗口无本变更归属风险（无未归因、无跨变更竞争、无本变更在途残留）')
  }
  for (const n of r.notes || []) L.push(`- ℹ️ ${n}`)
  return L
}

// 2026-12-30-cli-tick-hint-and-review-prompt-slim own 最终态刷新：本文件属 baseline 后他侧 micro-contract-and-hunk-noise 接线面——隔离验证输入快照需含 HEAD 版（否则 hunk-attribution 并行噪音断言在快照内失效）。
