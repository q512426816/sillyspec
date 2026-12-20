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
import { loadMasterBranch, writeMasterBranch, plumbingApplyToRef, readJsonSafe, gitOut, isAncestor } from './master-branch-ops.js'
import { withStrictLock } from './delivery-lock.js'
import { ROUND_ID_RE } from './master-status.js'
import { parseFileChangeListDetailed, readFileListSection } from './change-list.js'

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

/** 解析 `git diff --name-status -z` 输出为 [{status, path}]（--no-renames 场景单字母状态）。 */
function parseNameStatusZ(raw) {
  const out = []
  const tokens = String(raw || '').split('\0')
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const status = String(tokens[i] || '').trim()
    const path = tokens[i + 1]
    if (!status || !path) continue
    out.push({ status, path })
  }
  return out
}

/** 解析 `git ls-files -z --others --exclude-standard` 输出为路径数组（NUL 分隔，兼容空格/换行）。 */
function untrackedPaths(worktreePath) {
  const raw = gitQuiet(worktreePath, ['ls-files', '-z', '--others', '--exclude-standard']) || ''
  return String(raw).split('\0').filter(Boolean)
}

/**
 * 多轮 apply 单一基线计算（D-018@v1）：
 * 同一基线同时产出 patchBase / 候选路径 / changedFiles / deletedFiles / 交付集合。
 * patchBase 取 [当前 integrated 条目, ...priorRounds] 中最新非空且非 replayEmpty 的真实 commit；
 * sync-base 后 deliverableBase 已包含该旧轮次内容（isAncestor）时改用 deliverableBase。
 * 候选路径只包含当前 worktree 相对 deliverableBase 的变更 + 历史 integrated/priorRounds commit
 * 触及的路径 + 当前未跟踪文件，禁止对整工作树/整 patchBase 做无路径限制 diff（避免误撤兄弟代码）。
 * forceBase（r9 D-034@v1）：同内容复用不成立时以当前集成分支 tip 为 patchBase 重算交付集——worktree 相对 tip
 * 的变更仍限定在候选集内（兄弟独有路径不入交付面），走正常 plumbing apply 恢复子包交付（兄弟删 A 的文件 → 新增；
 * 兄弟加回 A 删的文件 → 删除）。forceBase 下 baseContainsPrev 恒 false、prevRealCommit 仍为载体（重算结果只消费 patchBase/交付集，
 * 不参与形态 A 入口判定——入口判定用首次计算的 computed；apply-manifest baseHash 仍记 deliverableBase=worktree 基线，证据面不含 tip 基线）。
 */
function computeApplyDelivery({ repoRoot, worktreePath, deliverableBase, rec, childId, currentRound = null, forceBase = null }) {
  const entries = (Array.isArray(rec?.integrated) ? rec.integrated : []).filter((i) => i && i.childId === childId)
  let entry = null
  if (entries.length === 1) entry = entries[0]
  else if (entries.length > 1) {
    const exact = entries.filter((i) => String(i.deliveryRoundId ?? '') === String(currentRound ?? ''))
    if (exact.length === 1) entry = exact[0]
    else {
      throw Object.assign(new Error(`integrated[] 同 childId ${childId} 存在多条且无法唯一匹配当前轮次 ${currentRound ?? '无'}（轮次 ${[...new Set(entries.map((i) => i.deliveryRoundId ?? null))].join(', ')}）`), { code: 'integrated_history_ambiguous' })
    }
  }
  const elements = entry ? [entry, ...(Array.isArray(entry.priorRounds) ? entry.priorRounds : [])] : []
  const realElements = elements.filter((el) => el && el.commit && !el.empty && !el.replayEmpty)
  const untracked = new Set(untrackedPaths(worktreePath))
  const currentRaw = new Set()
  const statusRaw = git(worktreePath, ['diff', '--name-status', '--no-renames', '-z', deliverableBase], { encoding: 'utf8', trim: false, timeout: 60000 })
  for (const e of parseNameStatusZ(statusRaw)) currentRaw.add(e.path)
  for (const p of untracked) currentRaw.add(p)
  const owned = new Set()
  for (const el of realElements) {
    const c = String(el.commit)
    try {
      const raw = git(repoRoot, ['diff', '--name-status', '--no-renames', '-z', `${c}^`, c], { encoding: 'utf8', trim: false, timeout: 60000 })
      for (const e of parseNameStatusZ(raw)) owned.add(e.path)
    } catch (e) {
      throw Object.assign(new Error(`历史 integrated/priorRounds commit ${c} 路径读取失败（不猜索引，fail-closed）：${e && e.message ? e.message : e}`), { code: 'integrated_history_unreadable' })
    }
  }
  const allCandidates = filterDeliverableFiles([...new Set([...currentRaw, ...owned])])
  const candidateSet = new Set(allCandidates)
  const dropped = [...currentRaw].filter((f) => !candidateSet.has(f))
  const prevRealCommit = realElements.length > 0 ? String(realElements[0].commit) : null
  let patchBase = forceBase || deliverableBase
  let baseContainsPrev = false
  if (prevRealCommit && !forceBase) {
    try { baseContainsPrev = isAncestor(repoRoot, prevRealCommit, deliverableBase) } catch { baseContainsPrev = false }
    patchBase = baseContainsPrev ? deliverableBase : prevRealCommit
  }
  const changed = new Set()
  const deleted = new Set()
  if (allCandidates.length > 0) {
    for (const batch of chunkPaths(allCandidates)) {
      const raw = git(worktreePath, ['diff', '--name-status', '--no-renames', '-z', patchBase, '--', ...batch], { encoding: 'utf8', trim: false, timeout: 60000 })
      for (const e of parseNameStatusZ(raw)) {
        if (e.status === 'D') deleted.add(e.path)
        else changed.add(e.path)
      }
    }
  }
  // 未跟踪文件相对 patchBase 作为新增/替换面（git diff <commit> -- <untracked> 不输出）
  for (const p of untracked) {
    if (!candidateSet.has(p)) continue
    if (existsSync(join(worktreePath, p))) changed.add(p)
  }
  const changedFiles = [...changed].sort()
  const deletedFiles = [...deleted].sort()
  const deliveryPaths = [...new Set([...changedFiles, ...deletedFiles])].sort()
  return { patchBase, changedFiles, deletedFiles, deliveryPaths, dropped, prevRealCommit, baseContainsPrev }
}

/** 候选 commit 中某路径的 blob OID（ls-tree -z 精确路径；不存在或非 blob 返回 null）。 */
function blobOidAtCommit(repoRoot, commit, filePath) {
  try {
    const raw = git(repoRoot, ['ls-tree', '-z', commit, '--', filePath], { trim: false, timeout: 60000 })
    const first = String(raw || '').split('\0')[0] || ''
    const tab = first.indexOf('\t')
    if (tab < 0) return null
    const meta = first.slice(0, tab).split(' ')
    if (meta[1] !== 'blob') return null
    return meta[2] || null
  } catch { return null }
}

/**
 * 零交付合法空交付证据（D-004@v1 四分类；2026-12-18 r4 D-021@v1 重写）：
 * 复用 change-list 权威解析器（readFileListSection 节边界 + parseFileChangeListDetailed keepSillyspecDocs）
 * 与 apply 同款 filterDeliverableFiles，无法确定交付面时 fail-closed——解析失败 ≠ 合法空交付。
 * 判定序：design 缺失/不可读 → 节缺失 → 节体空白 → 解析器丢弃但含路径样 token（audit.unparsed）
 * → 声明交付路径非空 → 证据缺 → 允许。此前自写 `/m` 正则配合行尾 `$` 使节体在首行即截断，
 * 表格数据行从未解析（外部在 fa389e4f 复现：表格声明 src/app.js 仍写 empty integrated）。
 */
function inspectZeroDeliveryEvidence(changeDir, { repoKeys = null } = {}) {
  const dp = join(changeDir, 'design.md')
  if (!existsSync(dp)) return { ok: false, reason: 'design_missing' }
  let section
  try { section = readFileListSection(dp) } catch { return { ok: false, reason: 'design_unreadable' } }
  if (!section) return { ok: false, reason: 'change_list_missing' }
  if (!section.lines.some((l) => l.trim())) return { ok: false, reason: 'change_list_empty' }
  // r4 独立审查 P1-2：多个「文件变更清单」节时解析器只读首个——首个「无」节会掩盖后续表格节的交付声明，fail-closed
  if (Number(section.sectionCount) > 1) return { ok: false, reason: 'change_list_unparseable', paths: [`多个「文件变更清单」节（${section.sectionCount}）`] }
  const audit = { unparsed: [] }
  let detailed
  try { detailed = parseFileChangeListDetailed(dp, { keepSillyspecDocs: true, audit, repoKeys }) } catch { return { ok: false, reason: 'design_unreadable' } }
  if (audit.unparsed.length > 0) {
    return { ok: false, reason: 'change_list_unparseable', paths: audit.unparsed.slice(0, 3).flatMap((u) => u.tokens).slice(0, 5) }
  }
  // 声明路径剥 NEW:/MOD:/DEL:/REN: 前缀后按 apply 回放同口径过滤（.sillyspec/changes|.runtime|quicklog、meta.json、platform 设施不计交付面）
  const declared = filterDeliverableFiles(detailed.map((e) => String(e.path || '').replace(/^(NEW|MOD|DEL|REN):/i, '')))
  if (declared.length > 0) return { ok: false, reason: 'declares_changes', paths: declared }
  const hasClose = existsSync(join(changeDir, 'close-receipt.md'))
  const hasPatch = existsSync(join(changeDir, 'change-patch.json'))
  if (!hasClose && !hasPatch) return { ok: false, reason: 'evidence_missing' }
  return { ok: true }
}

/** integrated[] 同 childId 新轮次 upsert 累积 priorRounds（新→旧，保留 empty/replayEmpty）；不写账本。 */
function upsertIntegratedRecord(rec, { childId, deliveryRoundId, repo, commit, at, extra = {} }) {
  if (!Array.isArray(rec.integrated)) rec.integrated = []
  const prev = rec.integrated.find((i) => i && i.childId === childId)
  const priorRounds = prev
    ? [
      {
        deliveryRoundId: prev.deliveryRoundId,
        commit: prev.commit ?? null,
        at: prev.at ?? null,
        ...(prev.empty ? { empty: true } : {}),
        ...(prev.replayEmpty ? { replayEmpty: true } : {}),
        // r8 审查返修 P3-2：复用标志随载体推进 priorRounds（丢失会让 revert-child 对同载体反向两次、revertedRounds 虚高）
        ...(prev.reusedContent ? { reusedContent: true, reusedFrom: prev.reusedFrom } : {}),
      },
      ...(Array.isArray(prev.priorRounds) ? prev.priorRounds : []),
    ]
    : []
  rec.integrated = rec.integrated.filter((i) => !(i && i.childId === childId))
  const record = {
    childId, deliveryRoundId, repo, commit, at,
    ...(prev && prev.commit && prev.commit !== commit ? { rebasedFrom: [prev.commit] } : {}),
    ...(priorRounds.length ? { priorRounds } : {}),
    ...extra,
  }
  rec.integrated.push(record)
  return record
}

/** 回执 integrated 视图：去掉账本内部 at 时间戳（保持既有 T2 回执字段契约）。 */
function publicIntegrated(record) {
  if (!record || typeof record !== 'object') return record
  const { at: _at, ...rest } = record
  return rest
}

/** 崩溃恢复候选提交核验（D-014@v2）：双锚唯一命中 + 第一父链祖先 + --no-renames -z 集合 + Git blob OID。 */
function resolveCrashRecoveryCandidate({ repoRoot, branchName, tip, childId, deliveryRoundId, deliveryPaths, worktreePath }) {
  const mismatch = (msg) => ({ ok: false, code: 'integrated_commit_content_mismatch', message: msg })
  let logOut
  try {
    logOut = git(repoRoot, [
      'log', tip, '--format=%H', '-F', '--all-match',
      `--grep=${childId} L1 integrate`, `--grep=deliveryRoundId ${deliveryRoundId}`,
    ], { trim: true, timeout: 60000 })
  } catch {
    return { ok: false, code: 'integrated_commit_unresolved', message: '崩溃恢复双锚检索失败' }
  }
  const hits = String(logOut || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
  if (hits.length === 0) return { ok: false, code: 'integrated_commit_unresolved', message: `崩溃恢复双锚未命中（childId=${childId}, round=${deliveryRoundId}）` }
  if (hits.length > 1) return { ok: false, code: 'integrated_commit_ambiguous', message: `崩溃恢复双锚命中 ${hits.length} 条，拒绝猜测：${hits.slice(0, 5).join(', ')}` }
  const candidate = hits[0]
  let firstParents = []
  try { firstParents = String(git(repoRoot, ['rev-list', '--first-parent', tip], { trim: true, timeout: 60000 }) || '').split(/\r?\n/).filter(Boolean) } catch { firstParents = [] }
  if (!firstParents.includes(candidate)) return mismatch(`候选 ${candidate} 不是 tip 第一父链祖先`)
  let diffRaw
  try { diffRaw = git(repoRoot, ['diff', '--name-status', '--no-renames', '-z', `${candidate}^`, candidate], { trim: false, timeout: 60000 }) } catch { return mismatch(`候选 ${candidate} 无父提交或 diff 失败`) }
  const entries = parseNameStatusZ(diffRaw)
  if (entries.some((e) => !['A', 'M', 'D'].includes(e.status))) return mismatch('候选变更集合含非 A/M/D 状态（如类型变更 T）')
  const statusMap = new Map(entries.map((e) => [e.path, e.status]))
  const deliverySet = new Set(deliveryPaths)
  if (statusMap.size !== deliverySet.size) return mismatch(`候选变更集合大小 ${statusMap.size} ≠ 交付集合 ${deliverySet.size}`)
  for (const p of deliverySet) if (!statusMap.has(p)) return mismatch(`候选缺少交付路径：${p}`)
  for (const p of statusMap.keys()) if (!deliverySet.has(p)) return mismatch(`候选含非交付路径：${p}`)
  for (const e of entries) {
    const abs = join(worktreePath, e.path)
    if (e.status === 'D') {
      if (blobOidAtCommit(repoRoot, candidate, e.path) !== null) return mismatch(`删除面路径仍在候选提交中：${e.path}`)
      if (existsSync(abs)) return mismatch(`删除面文件在工作树重新出现：${e.path}`)
    } else {
      if (!existsSync(abs)) return mismatch(`交付文件在工作树缺失：${e.path}`)
      let wtOid = null
      try { wtOid = String(git(worktreePath, ['hash-object', `--path=${e.path}`, '--', e.path], { trim: true, timeout: 60000 }) || '').trim() } catch { return mismatch(`工作树文件无法读取/规范化：${e.path}`) }
      const cOid = blobOidAtCommit(repoRoot, candidate, e.path)
      if (!wtOid || !cOid || wtOid !== cOid) return mismatch(`工作树内容与候选提交 blob OID 不一致：${e.path}`)
    }
  }
  return { ok: true, candidate }
}

/**
 * 当前 tip 实际内容核验（r9 D-034@v1 / FR-18 ①；形态 A/B 单一判定源）：路径集上逐路径
 * worktree `hash-object --path` blob == `blobOidAtCommit(tip)`；删除面：tip 无 ∧ worktree 无。
 * 内容核验与崩溃恢复同口径（.gitattributes/autocrlf 走 clean 过滤）。
 * 返回 mismatches[].kind：`content`（两边都有但 blob ≠ = 兄弟改同文件，真实内容冲突）、
 * `tip_missing_worktree_has`（兄弟删了子包文件）、`tip_has_worktree_missing`（兄弟加回子包删的文件）、
 * `worktree_unreadable`（文件在场但无法规范化——fail-closed 按拒处理）。
 */
function recognizeReusedOnTip({ repoRoot, tip, worktreePath, pathSet }) {
  const mismatches = []
  for (const p of pathSet) {
    const abs = join(worktreePath, p)
    const tipOid = blobOidAtCommit(repoRoot, tip, p)
    if (!existsSync(abs)) {
      if (tipOid !== null) mismatches.push({ path: p, kind: 'tip_has_worktree_missing' })
      continue
    }
    if (tipOid === null) { mismatches.push({ path: p, kind: 'tip_missing_worktree_has' }); continue }
    let wtOid = null
    try { wtOid = String(git(worktreePath, ['hash-object', `--path=${p}`, '--', p], { trim: true, timeout: 60000 }) || '').trim() } catch { mismatches.push({ path: p, kind: 'worktree_unreadable' }); continue }
    if (!wtOid || wtOid !== tipOid) mismatches.push({ path: p, kind: 'content' })
  }
  return { ok: mismatches.length === 0, mismatches }
}

/** 载体提交相对其父的变更路径集（A/M/D）；载体不可读/含非 A/M/D 状态返回 null（fail-closed：不进复用）。 */
function carrierChangePaths(repoRoot, carrier) {
  let raw
  try { raw = git(repoRoot, ['diff', '--name-status', '--no-renames', '-z', `${carrier}^`, carrier], { trim: false, timeout: 60000 }) } catch { return null }
  const entries = parseNameStatusZ(raw)
  if (entries.length === 0 || entries.some((e) => !['A', 'M', 'D'].includes(e.status))) return null
  return entries.map((e) => e.path)
}

/**
 * 载体内容核验（r8 审查返修 P2-2；r9 保留为 reusedFrom 语义条件）：按载体提交相对其父的变更集（A/M/D）∪ extraPaths
 * 逐路径比对 worktree 当前内容 == 载体 blob（载体无该路径：worktree 须无）。复用记录 commit=载体 的语义是「本轮内容所在」——
 * 同步后工作树含兄弟对子包路径的修改时 tip == worktree 但 ≠ 载体，写复用会让账本证据指向不含本轮内容的提交（不得复用）。
 * r10 审查返修 P0-1（视角 B）：extraPaths = 本轮 delta 路径——形态 B 下 delta 落在载体变更集之外时，只核载体变更集
 * 会让「载体不含 delta」的复用成立（两核验各自覆盖不同子集，并集 ≠ 本轮交付面）。
 */
function recognizeReusedAgainstCarrier({ repoRoot, carrier, worktreePath, extraPaths = [] }) {
  const carrierPaths = carrierChangePaths(repoRoot, carrier)
  if (!carrierPaths) return false
  const paths = [...new Set([...carrierPaths, ...extraPaths])]
  for (const p of paths) {
    const abs = join(worktreePath, p)
    const cOid = blobOidAtCommit(repoRoot, carrier, p)
    if (cOid === null) { if (existsSync(abs)) return false; continue }
    if (!existsSync(abs)) return false
    let wtOid = null
    try { wtOid = String(git(worktreePath, ['hash-object', `--path=${p}`, '--', p], { trim: true, timeout: 60000 }) || '').trim() } catch { return false }
    if (!wtOid || wtOid !== cOid) return false
  }
  return true
}

/**
 * 形态 B 复用判定（r10 D-041@v1 + 审查返修 P0-1；锁内正式路径与 --check-only 同源）：patch 对集成分支 3-way 落空且
 * 崩溃恢复双锚未命中时的唯一分类入口。路径集 = 载体变更集 ∪ 本轮 delta（recoveryPaths）——**同一合取**：
 * ① tip 核验（recognizeReusedOnTip）：内容差异（兄弟改了载体路径）→ `conflict`（与形态 A 同口径零写）；
 *    存在性差异 → `unresolved`（fail-closed 保持 integrated_commit_unresolved）；
 * ② 载体核验（recognizeReusedAgainstCarrier 含 extraPaths=delta）：载体不含本轮 delta 内容 → `no_carrier`（兄弟承载）；
 * ③ 两者皆真 → `reuse`（reusedFrom.commit 真含本轮全部交付内容——后代基线形态下仍可合法复用）。
 * 无上一轮载体 → `unresolved`（r8 既有 fail-closed）。
 */
function classifyFormBReuse({ repoRoot, worktreePath, tip, prevCarrier, recoveryPaths, declared = { ok: true, paths: [] }, deletedDelta = [] }) {
  if (!prevCarrier || !prevCarrier.commit || !tip) return { kind: 'unresolved' }
  const carrierPaths = carrierChangePaths(repoRoot, prevCarrier.commit)
  if (!carrierPaths) return { kind: 'unresolved' }
  // r10 复审追修（复审 N-1 ii 纵深）：删除类 delta 须 ∈ 载体变更集（载体从未含该路径的「删除」不是可复用交付——正式路径 apply 硬失败不可达，预检同源）
  const deletedOutside = deletedDelta.filter((p) => recoveryPaths.includes(p) && !carrierPaths.includes(p))
  if (deletedOutside.length > 0) return { kind: 'no_carrier', carrier: prevCarrier.commit, basis: `deleted_outside_carrier:${deletedOutside.join(',')}` }
  // 声明了载体变更集之外的路径 → 不复用（与形态 A 同一约束）
  if (!declared.ok) return { kind: 'unresolved', basis: declared.reason }
  const declaredOutside = declared.paths.filter((p) => !carrierPaths.includes(p) && recoveryPaths.includes(p))
  if (declaredOutside.length > 0) return { kind: 'no_carrier', carrier: prevCarrier.commit, basis: `declared_outside_carrier:${declaredOutside.join(',')}` }
  const pathSet = [...new Set([...carrierPaths, ...recoveryPaths])].sort()
  const tipCheck = recognizeReusedOnTip({ repoRoot, tip, worktreePath, pathSet })
  if (!tipCheck.ok) {
    const blocking = tipCheck.mismatches.filter((m) => m.kind === 'content' || m.kind === 'worktree_unreadable')
    if (blocking.length > 0) return { kind: 'conflict', conflicts: blocking.map((m) => m.path), mismatches: tipCheck.mismatches }
    return { kind: 'unresolved', mismatches: tipCheck.mismatches }
  }
  if (!recognizeReusedAgainstCarrier({ repoRoot, carrier: prevCarrier.commit, worktreePath, extraPaths: recoveryPaths })) return { kind: 'no_carrier', carrier: prevCarrier.commit }
  return { kind: 'reuse' }
}

/** 同内容重新交付不成立 → conflict 零写回执（形态 A/B 共用文案）。 */
function applyConflictResult(cls, result) {
  result.ok = false
  result.error = 'target_branch_apply_conflict'
  result.conflicts = cls.conflict
  result.errors.push(`target_branch_apply_conflict：同内容重新交付不成立——兄弟提交改动了子包交付路径（${cls.conflict.join(', ')}），当前集成分支 tip 内容 ≠ worktree 内容；复用会丢失子包交付、真实 apply 会覆盖兄弟交付——零写，请 sync-base 同步工作树或人工解决后重跑`)
  return result
}

/** 形态 B 回执（同源文案）：no_carrier / conflict 分类出口；其余（reuse/unresolved）返回 null 由调用方处理。 */
function applyFormBResult(cls, { branchName, result }) {
  if (cls.kind === 'conflict') return applyConflictResult({ conflict: cls.conflicts }, result)
  if (cls.kind === 'no_carrier') {
    result.ok = false
    result.error = 'same_content_no_carrier'
    result.errors.push(`same_content_no_carrier：worktree 内容已在集成分支 ${branchName} tip 上，但由兄弟提交承载——本子包上一轮载体 ${String(cls.carrier).slice(0, 8)} 不含本轮交付内容（reusedFrom 不得指向不含本轮内容的载体）。出路：内容已由兄弟子包交付时请 worktree sync-base 同步后重新 apply（本轮无新交付 → 清单声明「无」走 empty_delivery；清单仍声明该路径则 zero_diff_no_evidence 拒——内容归兄弟子包）；需独立交付时请在 worktree 做真实修改后重新 apply；兄弟交付被回退（revert-child）后本 worktree 相对 tip 产生真实 delta，重新 apply 即可真实落地`)
    return result
  }
  return null
}

/**
 * 声明交付面（r10 复审追修）：design.md「文件变更清单」声明的可交付路径（与零交付四分类同口径解析：
 * readFileListSection 节边界 + parseFileChangeListDetailed + filterDeliverableFiles）。design 缺失/无清单/不可解析 → []
 * （复用证据由载体核验承担，清单只是追加约束——只有明确声明了载体变更集之外的路径才阻止复用）。
 */
function declaredDeliveryPaths(changeDir, { repoKeys = null } = {}) {
  const dp = join(changeDir, 'design.md')
  if (!existsSync(dp)) return { ok: true, paths: [] }
  let section
  try { section = readFileListSection(dp) } catch { return { ok: true, paths: [] } }
  if (!section || !section.lines.some((l) => l.trim())) return { ok: true, paths: [] }
  // stage review gap ④：解析器丢弃但含路径样 token（audit.unparsed）或多节 → 声明面不可判定，fail-closed（ok:false）——
  // 与零交付四分类 inspectZeroDeliveryEvidence 拒 change_list_unparseable 对称（曾不可解析 → [] 由载体核验承担，畸形行可绕过声明约束）
  if (Number(section.sectionCount) > 1) return { ok: false, reason: 'change_list_unparseable', paths: [] }
  const audit = { unparsed: [] }
  let detailed
  try { detailed = parseFileChangeListDetailed(dp, { keepSillyspecDocs: true, audit, repoKeys }) } catch { return { ok: true, paths: [] } }
  if (audit.unparsed.length > 0) return { ok: false, reason: 'change_list_unparseable', paths: audit.unparsed.slice(0, 3).flatMap((u) => u.tokens).slice(0, 5) }
  return { ok: true, paths: filterDeliverableFiles(detailed.map((e) => String(e.path || '').replace(/^(NEW|MOD|DEL|REN):/i, ''))) }
}

/**
 * 同内容重新交付形态 A 判定与出路分类（r9 D-034@v1 / FR-18 ①；--check-only 与锁内正式路径同源）：
 * 入口 = worktree 相对 patchBase 零 diff ∧ 上一轮非空载体在场（patchBase == 载体 或 基线已含载体）。
 * 语义重定义：复用的合法前提是「当前集成分支 tip 上，交付路径集的实际内容 == worktree 内容」∧「载体上 == worktree」
 * （后者保证 reusedFrom.commit 真含本轮内容）。路径集 = 载体变更集 ∪ worktree 相对当前 tip 的变更（候选集同源）。
 * 出路：两者皆真 → { reuse:true }；tip 核验含内容差异（兄弟改同文件）→ { conflict } 零写（不得覆盖兄弟交付，用户解决后重跑）；
 * 仅存在性差异（兄弟删 A 的文件 / 加回 A 删的文件）或载体不符 → { recomputed }（以 tip 为 patchBase 重算的交付集，
 * 走正常 plumbing apply 恢复子包交付；重算为空则落零交付四分类既有语义）。
 */
function classifySameContentRedelivery({ repoRoot, worktreePath, tip, prevCarrier, computed, recomputer, declared = { ok: true, paths: [] } }) {
  if (!tip || !prevCarrier || !prevCarrier.commit) return { reuse: false, skip: true }
  const onPatchBase = computed.patchBase === prevCarrier.commit || (computed.baseContainsPrev && computed.prevRealCommit === prevCarrier.commit)
  if (!onPatchBase) return { reuse: false, skip: true }
  const carrierPaths = carrierChangePaths(repoRoot, prevCarrier.commit)
  if (!carrierPaths) return { reuse: false, skip: true }
  // r10 复审追修：本轮 design 清单声明的交付路径 MUST ⊆ 载体变更集——声明了载体之外（由兄弟承载）的路径时，
  // 复用记录 reusedFrom=X1 不含该交付（sync-base 出路后兄弟回退即静默丢失，独立实证）→ 不复用，落零交付四分类（declares_changes 拒）
  if (!declared.ok) return { reuse: false, declaredUnparseable: declared.reason }
  const declaredOutside = declared.paths.filter((p) => !carrierPaths.includes(p))
  if (declaredOutside.length > 0) return { reuse: false, declaredOutsideCarrier: declaredOutside }
  const recomputed = recomputer(tip)
  const pathSet = [...new Set([...carrierPaths, ...recomputed.deliveryPaths])].sort()
  const tipCheck = recognizeReusedOnTip({ repoRoot, tip, worktreePath, pathSet })
  if (tipCheck.ok && recognizeReusedAgainstCarrier({ repoRoot, carrier: prevCarrier.commit, worktreePath, extraPaths: recomputed.deliveryPaths })) return { reuse: true }
  const blocking = tipCheck.mismatches.filter((m) => m.kind === 'content' || m.kind === 'worktree_unreadable')
  if (blocking.length > 0) return { reuse: false, conflict: blocking.map((m) => m.path), mismatches: tipCheck.mismatches }
  return { reuse: false, recomputed, mismatches: tipCheck.mismatches }
}

/** 同内容复用记录落账本（当前条目=本轮轮次、commit=上一轮载体、reusedFrom 留痕；上一轮按既有 upsert 累积进 priorRounds）+ apply-manifest。 */
function commitReusedContentRecord({ rec, parentDir, mbNow, writeLedger, changeDir, repoRoot, specBase, changeName, repoKey, targetBranch, own, prevEntry, tipNow, result }) {
  let record
  try {
    record = upsertIntegratedRecord(rec, {
      childId: own.childId, deliveryRoundId: own.deliveryRoundId, repo: repoKey, commit: prevEntry.commit,
      at: new Date().toISOString(), extra: { reusedContent: true, reusedFrom: { deliveryRoundId: prevEntry.deliveryRoundId, commit: prevEntry.commit } },
    })
    rec.tip = tipNow || rec.tip || null
    writeLedger(parentDir, mbNow)
  } catch (e) {
    result.ok = false
    result.error = 'integrated_ledger_write_failed'
    result.errors.push(`integrated_ledger_write_failed：${e && e.message ? e.message : e}`)
    return false
  }
  const reusedFrom = { deliveryRoundId: prevEntry.deliveryRoundId, commit: prevEntry.commit }
  // 自审返修（r8）：manifest 的 files/deleted 按载体提交变更集派生（integrated 条目无 changedFiles 字段，曾写空——
  // doctor-diagnostics 以 apply-manifest.json 为「apply 指纹面」，空 files 会让复用子包被判无指纹面）
  try {
    const carrierChanges = parseNameStatusZ(git(repoRoot, ['diff', '--name-status', '--no-renames', '-z', `${prevEntry.commit}^`, prevEntry.commit], { trim: false, timeout: 60000 }))
    const changedFiles = carrierChanges.filter((e) => e.status !== 'D').map((e) => e.path)
    const deletedFiles = carrierChanges.filter((e) => e.status === 'D').map((e) => e.path)
    writeTargetApplyManifest({ repoRoot, specBase, changeName, repo: repoKey, targetBranch, commit: prevEntry.commit, baseHash: rec.base, changedFiles, deletedFiles, deliveryRoundId: own.deliveryRoundId })
  } catch { /* manifest 为证据副本，失败不阻断账本（既有成功路径同样 best-effort） */ }
  result.ok = true
  result.noop = 'reused_content'
  result.commit = prevEntry.commit
  result.reusedFrom = reusedFrom
  result.integrated = publicIntegrated(record)
  result.applyManifest = join(changeDir, 'apply-manifest.json')
  return true
}

/** 生成 worktree 交付 patch（tracked diff --binary base + untracked add/diff --cached/reset，Buffer 聚合；与主仓 step7 同款）。 */
function buildWorktreePatch({ worktreePath, deliverableBase, patchFiles }) {
  const tmpDir = mkdtempSync(join(tmpdir(), 'sillyspec-target-apply-'))
  const patchPath = join(tmpDir, 'apply.patch')
  const inTree = new Set((gitQuiet(worktreePath, ['ls-tree', '-r', '--name-only', deliverableBase]) || '').split('\n').filter(Boolean))
  const inIndexRaw = patchFiles.length > 0 ? (gitQuiet(worktreePath, ['ls-files', '--', ...patchFiles]) || '') : ''
  const inIndex = new Set(inIndexRaw.split('\n').filter(Boolean))
  const existsWt = (f) => existsSync(join(worktreePath, f))
  // 删除面文件不在工作树且可能不在 base（多轮次 base=prevCommit 时 old.js 已被前轮删除）：仍按 tracked 走 diff（无差异则无 hunk），避免误当 untracked add
  const trackedFiles = patchFiles.filter((f) => inTree.has(f) || inIndex.has(f) || !existsWt(f))
  const untrackedPatchFiles = patchFiles.filter((f) => !trackedFiles.includes(f) && existsWt(f))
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
export async function applyToTargetBranch(changeName, { cwd, checkOnly = false, targetBranch = null, ctx = null, expectTip = null, expectRound = null, repoKey: requestedRepo = null } = {}) {
  const projectRoot = cwd || process.cwd()
  const result = { ok: false, changeName, targetBranch, checkOnly, errors: [], warnings: [], conflicts: [], overlaps: [], changedFiles: [], deletedFiles: [] }
  // 可选测试注入钩子（缺省无行为；仅供单测确定性注入写账本失败/空 patch 等极难触达的防御分支）
  const testHooks = ctx && typeof ctx === 'object' && ctx.testHooks && typeof ctx.testHooks === 'object' ? ctx.testHooks : null
  const writeLedger = (dir, data) => (testHooks && typeof testHooks.writeMasterBranch === 'function') ? testHooks.writeMasterBranch(dir, data) : writeMasterBranch(dir, data)
  const buildPatch = (params) => (testHooks && typeof testHooks.buildWorktreePatch === 'function') ? testHooks.buildWorktreePatch(params) : buildWorktreePatch(params)
  const specBase = (ctx?.platformOpts?.specRoot) || resolveSpecDir(projectRoot) || join(projectRoot, '.sillyspec')
  const changeDir = join(specBase, 'changes', changeName)
  const own = readJsonSafe(join(changeDir, 'master-ownership.json'))
  if (!own || typeof own !== 'object' || !own.parentId || !own.childId) {
    result.error = 'not_managed_child'
    result.errors.push(`not_managed_child：${changeName} 不是受管子包（缺 master-ownership.json 或 parent/child 缺失）——apply --target-branch 只对 MASTER 子包写 integrated[]；普通变更请走不带 --target-branch 的 apply`)
    return result
  }
  if (typeof own.project !== 'string' || !own.project.trim()) {
    result.error = 'ownership_project_missing'
    result.errors.push(`ownership_project_missing：子包 ${own.childId} 的 master-ownership.json 缺 project（apply 取 master 锁前必填校验）`)
    return result
  }
  if (own.roundState === 'cancelled') {
    result.error = 'child_cancelled'
    result.errors.push(`child_cancelled：子包 ${own.childId} 当前轮次已取消（终态冻结），不得执行 apply --target-branch`)
    return result
  }
  if (own.roundState !== 'delivered' || !ROUND_ID_RE.test(String(own.deliveryRoundId || ''))) {
    result.error = 'child_not_delivered'
    result.errors.push(`child_not_delivered：子包 ${own.childId} 当前 roundState=${own.roundState ?? 'none'} deliveryRoundId=${own.deliveryRoundId ?? 'none'}——L1 集成只对已签发轮次（delivered）的子包开放`)
    return result
  }
  const parentId = own.parentId
  const parentDir = join(specBase, 'changes', parentId)
  const mb = loadMasterBranch(parentDir, parentId)
  const branchName = targetBranch || `sillyspec/master/${parentId}`
  // 复审 P3：锁外按 (b.repo || 'main') === requestedRepo 归一化——与锁内 rec 匹配同口径（legacy 无 repo 字段记录 + 显式 --repo main 曾被误导拒绝）
  const matches = (mb.branches || []).filter((b) => b && b.name === branchName && (!requestedRepo || (b.repo || 'main') === requestedRepo))
  if (matches.length > 1) {
    result.error = 'repo_ambiguous_for_branch'
    result.errors.push(`repo_ambiguous_for_branch：集成分支 ${branchName} 命中多仓记录（候选 repo=${matches.map((b) => b.repo).join(', ')}）——请显式传 --repo <key>`)
    return result
  }
  const entry = matches[0]
  if (!entry) {
    result.error = 'target_branch_not_in_ledger'
    result.errors.push(`target_branch_not_in_ledger：${parentDir}/master-branch.json 无 branches[].name=${branchName}${requestedRepo ? ` repo=${requestedRepo}` : ''} 记录——先 sillyspec master branch create --change ${parentId}`)
    return result
  }
  const repoKey = entry.repo || 'main'
  const roots = await loadRepoRoots({ specBase, cwd: projectRoot })
  const repoRoot = roots[repoKey]
  if (!repoRoot || !existsSync(repoRoot)) {
    result.error = 'repo_unavailable'
    result.errors.push(`repo_unavailable：仓 ${repoKey} 不可达（main=主仓；其余须在 local.yaml repos 注册）`)
    return result
  }
  // 归属互证（T1 口径）：分支在场 ∧ git config 归属 = parentId
  const tip = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${branchName}`])
  if (!tip) { result.error = 'integration_branch_missing'; result.errors.push(`integration_branch_missing：仓 ${repoKey} 无分支 ${branchName}（账本有记录但分支缺失——不自动重建）`); return result }
  const ownerCfg = gitOut(repoRoot, ['config', '--get', `branch.${branchName}.sillyspec-master-parent`])
  if (ownerCfg !== parentId) { result.error = 'target_branch_unowned'; result.errors.push(`target_branch_unowned：分支 ${branchName} 归属标记=${ownerCfg || '无'} ≠ ${parentId}——拒绝把交付落到无归属分支`); return result }
  // 交付面来源：主仓 worktree 或跨仓 worktree（按 repoKey）
  let worktreePath = null; let deliverableBase = null
  if (repoKey === 'main') {
    const wm = new WorktreeManager({ cwd: projectRoot })
    const meta = wm.getMeta(changeName)
    if (!meta || !meta.worktreePath || !existsSync(meta.worktreePath)) {
      result.error = 'worktree_missing'
      result.errors.push(`worktree_missing：子包 ${changeName} 的主仓 worktree 不在场（已 apply/cleanup？）——apply --target-branch 须在 worktree 清理前执行`)
      return result
    }
    worktreePath = meta.worktreePath
    deliverableBase = meta.actualBaseHash || meta.baselineCommit || meta.baseHash || null
  } else {
    const cm = getCrossWorktreeMeta(specBase, changeName, repoKey)
    if (!cm || !cm.isCross || !cm.worktreePath || !existsSync(cm.worktreePath)) {
      result.error = 'worktree_missing'
      result.errors.push(`worktree_missing：子包 ${changeName} 的跨仓 worktree（${repoKey}）不在场——apply --target-branch 须在 worktree 清理前执行`)
      return result
    }
    worktreePath = cm.worktreePath
    deliverableBase = cm.baselineCommit || cm.baseHash || null
    if (cm.crossRepoRoot && pathResolve(cm.crossRepoRoot) !== pathResolve(repoRoot)) {
      result.warnings.push(`跨仓 worktree 记录的仓根 ${cm.crossRepoRoot} 与注册仓根 ${repoRoot} 不一致——按注册仓根执行`)
    }
  }
  if (!deliverableBase) { result.error = 'base_anchor_missing'; result.errors.push('base_anchor_missing：worktree meta 缺 baselineCommit/actualBaseHash/baseHash，无法生成交付 patch'); return result }
  // 多轮 apply 单一基线（D-018@v1）：changedFiles/deletedFiles/patchBase/patchFiles/交付集合同源；
  // 外层 checkOnly 与锁内实际路径都重新计算（锁内重算额外关闭 TOCTOU）。
  const allowMap = resolveApplyAllowSet(projectRoot, changeName, { specBase })
  const allowSet = allowMap.get(repoKey) || new Set()
  const computeDeliveryNow = (recForDelivery, roundForDelivery = own.deliveryRoundId ?? null, forceBase = null) => computeApplyDelivery({
    repoRoot, worktreePath, deliverableBase, rec: recForDelivery, childId: own.childId, currentRound: roundForDelivery, forceBase,
  })
  // r9 D-034@v1：上一轮非空载体（同 childId、有 commit、非 empty/replayEmpty、非当前轮次）——同内容复用判定的前提
  const findPrevCarrier = (recForCarrier, roundNow) => (Array.isArray(recForCarrier?.integrated) ? recForCarrier.integrated : []).find((i) => i && i.childId === own.childId && i.commit && !i.empty && !i.replayEmpty && i.deliveryRoundId !== roundNow) || null
  // 同内容重新交付形态 A 同源判定（--check-only 与锁内正式路径共用；差异仅在写入）
  const classifyRedeliveryNow = (recForClassify, roundNow, computedSoFar, tipForCheck) => {
    const prevCarrier = findPrevCarrier(recForClassify, roundNow)
    if (computedSoFar.deliveryPaths.length !== 0 || !prevCarrier) return { reuse: false, skip: true }
    return classifySameContentRedelivery({
      repoRoot, worktreePath, tip: tipForCheck, prevCarrier, computed: computedSoFar,
      recomputer: (base) => computeDeliveryNow(recForClassify, roundNow, base),
      declared: declaredDeliveryPaths(changeDir, { repoKeys: Object.keys(roots) }),
    })
  }
  // 模块级 applyConflictResult(cls, result) 的 result 绑定形态（形态 A 两处调用）
  const conflictResult = (cls) => applyConflictResult(cls, result)
  const resolveAllowedPatch = (computed) => {
    const allPaths = computed.deliveryPaths
    if (allowSet.size === 0) return { ok: true, patchFiles: allPaths }
    const violations = classifyAllowListViolations(allPaths, allowSet)
    if (violations.length > 0) {
      return {
        ok: false,
        errors: [`allow_list_violation：${violations.length} 个交付文件不在声明面（design 清单/任务卡 allowed_paths）：${violations.slice(0, 10).join(', ')}${violations.length > 10 ? ' 等' : ''}`],
      }
    }
    return { ok: true, patchFiles: resolvePatchFiles(allPaths, allowSet, true) }
  }
  const pushDeliveryWarnings = (computed) => {
    if (computed.dropped.length > 0) result.warnings.push(`${computed.dropped.length} 个工具/平台设施文件未纳入 apply（${computed.dropped.slice(0, 5).join(', ')}${computed.dropped.length > 5 ? ' 等' : ''}）——非交付物不回放`)
  }
  // overlap --against（advisory）
  const ov = await detectOverlaps({ cwd: repoRoot, specBase, branch: branchName })
  result.overlaps = ov.overlaps; result.warnings.push(...ov.warnings)
  // checkOnly 只读探针：临时 index read-tree tip + git apply --cached --check（不写任何 ref/账本）
  if (checkOnly) {
    let computed
    try { computed = computeDeliveryNow(entry) } catch (e) {
      if (e && e.code) result.error = e.code
      if (!result.error) result.error = 'delivery_compute_failed'
      result.errors.push(`获取交付文件列表失败（${worktreePath}）: ${e.message}`)
      return result
    }
    pushDeliveryWarnings(computed)
    // r9 D-034@v1：同内容重新交付形态 A 与锁内正式路径同源判定——复用成立只预告（noop 预检零写），
    // 内容差异同报 conflict，存在性差异以 tip 重算后继续走 patch --check
    let cls
    try { cls = classifyRedeliveryNow(entry, own.deliveryRoundId ?? null, computed, tip) } catch (e) {
      result.error = e && e.code ? e.code : 'delivery_compute_failed'
      result.errors.push(`同内容复用判定失败（${worktreePath}）: ${e.message}`)
      return result
    }
    if (cls.reuse) { result.ok = true; result.noop = 'reused_content'; return result }
    if (cls.conflict) return conflictResult(cls)
    if (cls.recomputed) computed = cls.recomputed
    const allowed = resolveAllowedPatch(computed)
    if (!allowed.ok) { result.error = 'allow_list_violation'; result.errors.push(...allowed.errors); return result }
    result.changedFiles = allowed.patchFiles.filter((p) => !computed.deletedFiles.includes(p))
    result.deletedFiles = computed.deletedFiles.filter((f) => allowed.patchFiles.includes(f))
    // 零交付证据与锁内真实路径同口径（r4 D-021@v1）：预检不能对「声明了交付却零 diff」放行
    if (computed.deliveryPaths.length === 0) {
      const ev = inspectZeroDeliveryEvidence(changeDir, { repoKeys: Object.keys(roots) })
      if (!ev.ok) {
        result.ok = false
        result.error = 'zero_diff_no_evidence'
        result.errors.push(`zero_diff_no_evidence：零交付但证据不足（${ev.reason}${Array.isArray(ev.paths) && ev.paths.length ? `；样本=${ev.paths.slice(0, 5).join(', ')}` : ''}）`)
        return result
      }
    }
    const { patchPath, tmpDir } = buildPatch({ worktreePath, deliverableBase: computed.patchBase, patchFiles: allowed.patchFiles })
    try {
      if (!patchPath) { result.warnings.push('交付 patch 为空（仅删除面或二进制不可 diff？）'); result.ok = true; return result }
      const tmpIndex = join(mkdtempSync(join(tmpdir(), 'sillyspec-tb-check-')), 'idx')
      const env = { GIT_INDEX_FILE: tmpIndex }
      try {
        git(repoRoot, ['read-tree', tip], { env })
        try { git(repoRoot, ['apply', '--cached', '--check', patchPath], { env }) }
        catch (e) {
          // --check 不做 3way：退回 --3way 探针判定「能否三方自动合并」。
          // 2026-12-18-master-worktree-delivery-routing task-05（D-008@v1）：原 `git apply --cached --3way` 在主仓跑——
          // --3way 隐含 --index，冲突时会把文件写进主仓工作区（隔离仓实测 `?? deliver.txt`），「只读预检」有副作用。
          // 改为临时 detached worktree 内探针：3way 只落临时工作区，主仓 index/工作区零触碰；用后 remove --force。
          const tmpWt = mkdtempSync(join(tmpdir(), 'sillyspec-tb-3way-'))
          let added = false
          try {
            git(repoRoot, ['worktree', 'add', '--detach', '-q', tmpWt, tip]); added = true
            let applyHardFailed = false
            try { git(tmpWt, ['apply', '--3way', patchPath]) }
            catch { applyHardFailed = true /* 冲突在下方 ls-files -u 读出；无 unmerged 则为硬失败 */ }
            const u = gitQuiet(tmpWt, ['ls-files', '-u']) || ''
            const conflicts = [...new Set(u.split('\n').map((l) => l.split('\t')[1]).filter(Boolean))]
            result.conflicts = conflicts
            if (conflicts.length > 0) { result.error = 'target_branch_apply_conflict'; result.errors.push(`target_branch_apply_conflict：${conflicts.length} 个文件与集成分支已交付面冲突：${conflicts.join(', ')}`) }
            else if (applyHardFailed) {
              // 复审 N-1（i）：`git apply --3way` 硬失败（退出码非 0 且无 unmerged——删除面已不存在等）——正式路径走崩溃恢复双锚，
              // 未命中即 integrated_commit_unresolved；预检同码（曾因 status 为空被当作「落空」或放行 ok:true）
              result.ok = false
              result.error = 'integrated_commit_unresolved'
              result.errors.push('integrated_commit_unresolved：交付 patch 对集成分支 tip 无法应用（非冲突形态：删除面已不存在/索引不符等）——正式 apply 将走崩溃恢复双锚核验，未命中即 unresolved 零写')
            }
            else if ((gitQuiet(tmpWt, ['status', '--porcelain']) || '') === '') {
              // r10 审查返修 P2-1（视角 B）：3-way 落空（应用后工作树 == tip 树）= 形态 B 入口——预检与锁内正式路径同源判定
              // （classifyFormBReuse）：复用成立 → 预告 noop 零写；兄弟承载 → 同报 same_content_no_carrier；载体路径被兄弟改 → conflict。
              // 此前预检对形态 B 场景回执 ok:true（只看 unmerged 不看落空），与正式 apply 拒不同源。
              const rp = computed.deliveryPaths.filter((p) => allowed.patchFiles.includes(p))
              const cls = classifyFormBReuse({ repoRoot, worktreePath, tip, prevCarrier: findPrevCarrier(entry, own.deliveryRoundId ?? null), recoveryPaths: rp, declared: declaredDeliveryPaths(changeDir, { repoKeys: Object.keys(roots) }), deletedDelta: computed.deletedFiles.filter((p) => rp.includes(p)) })
              if (cls.kind === 'reuse') { result.ok = true; result.noop = 'reused_content'; return result }
              const formB = applyFormBResult(cls, { branchName, result })
              if (formB) return formB
              // 复审 N-1（i）：形态 B 入口但 tip 存在性差异/无载体 → 与锁内正式路径同码（曾落到 ok:true）
              result.ok = false
              result.error = 'integrated_commit_unresolved'
              result.errors.push('integrated_commit_unresolved：patch 对集成分支 3-way 落空但复用判定不成立（无上一轮载体或 tip 存在性差异）——正式 apply 走崩溃恢复双锚核验，未命中即零写')
            }
          } finally {
            if (added) { try { git(repoRoot, ['worktree', 'remove', '--force', tmpWt]) } catch { /* 下面兜底 */ } }
            try { rmSync(tmpWt, { recursive: true, force: true }) } catch { /* ignore */ }
            try { gitQuiet(repoRoot, ['worktree', 'prune']) } catch { /* ignore */ }
          }
        }
      } finally { try { rmSync(dirname(tmpIndex), { recursive: true, force: true }) } catch { /* ignore */ } }
      result.ok = result.errors.length === 0
      return result
    } finally {
      if (tmpDir) { try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ } }
    }
  }
  // 真实路径：主仓锁内嵌 master 锁（锁序 main-repo→master，master 锁显式 30s；main-repo.lock 不在 checkOrder 体系）
  return await withMainRepoLock(projectRoot, parentId, 'target-branch-apply', async () =>
    withStrictLock({ kind: 'master', project: own.project, key: parentId, specBase, purpose: 'target-apply-round-check' }, async () => {
      // 锁内第一步重读 ownership 复核轮次（TOCTOU 关闭；写后复核已删除）
      const ownNow = readJsonSafe(join(changeDir, 'master-ownership.json'))
      if (!ownNow || ownNow.roundState !== 'delivered' || ownNow.deliveryRoundId !== own.deliveryRoundId) {
        result.error = 'round_changed_during_apply'
        result.errors.push(`round_changed_during_apply：子包轮次在 apply 期间变化（${own.deliveryRoundId} → ${ownNow?.deliveryRoundId ?? 'none'}，roundState=${ownNow?.roundState ?? 'none'}）——请重跑 apply --target-branch`)
        return result
      }
      const mbNow = loadMasterBranch(parentDir, parentId)
      // r9 审查返修 P1-2：锁内按 name+repo 取记录（与锁外 entry 同一匹配口径）——多仓同名集成分支时曾按 name 取首条，
      // integrated 写进非归属仓记录（git 侧正确、账本漂移，重跑命中错记录无法自愈）
      const rec = (mbNow.branches || []).find((b) => b && b.name === branchName && (b.repo || 'main') === repoKey)
      if (!rec) { result.error = 'master_branch_record_lost'; result.errors.push(`master_branch_record_lost：锁内重读账本失败（分支 ${branchName}@${repoKey} 记录消失）`); return result }
      const tipNow = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${branchName}`])
      if (expectTip !== null && expectTip !== undefined && String(expectTip) !== String(tipNow || '')) {
        result.error = 'precondition_tip_mismatch'
        result.expected = expectTip
        result.actual = tipNow || null
        result.mismatches = [{ which: 'tip', expected: String(expectTip), actual: tipNow || null }]
        result.errors.push(`precondition_tip_mismatch：集成分支 tip ${tipNow || '无'} ≠ 预期 ${expectTip}（锁内重验）`)
        return result
      }
      if (expectRound !== null && expectRound !== undefined && String(expectRound) !== String(ownNow.deliveryRoundId ?? '')) {
        result.error = 'precondition_round_mismatch'
        result.expected = expectRound
        result.actual = ownNow.deliveryRoundId ?? null
        result.mismatches = [{ which: 'round', expected: String(expectRound), actual: ownNow.deliveryRoundId ?? null }]
        result.errors.push(`precondition_round_mismatch：子包当前轮次 ${ownNow.deliveryRoundId ?? '无'} ≠ 预期 ${expectRound}（锁内重验）`)
        return result
      }
      // tombstone：同轮次未 reinstate 的 revertedChild 拒绝自动再集成（零写零 git）
      const tomb = (Array.isArray(rec.revertedChild) ? rec.revertedChild : []).find((r) => r && r.childId === own.childId && r.deliveryRoundId === ownNow.deliveryRoundId && !r.reinstatedAt)
      if (tomb) {
        result.error = 'reverted_round_requires_reinstate'
        result.errors.push(`reverted_round_requires_reinstate：子包 ${own.childId} 轮次 ${ownNow.deliveryRoundId} 已被 revert-child 回退（tombstone 在场）——同轮次需先 master branch reinstate-child，或签发新轮次`)
        return result
      }
      // 同轮次幂等早退：integrated[] 记录在场且 commit 为 tip 祖先（或空交付 commit=null）→ 零 git
      const existing = (Array.isArray(rec.integrated) ? rec.integrated : []).find((i) => i && i.childId === own.childId && i.deliveryRoundId === ownNow.deliveryRoundId)
      if (existing) {
        if (existing.commit && !isAncestor(repoRoot, existing.commit, tipNow || tip)) {
          result.error = 'integrated_anchor_orphaned'
          result.errors.push(`integrated_anchor_orphaned：integrated[] 记录的 commit ${existing.commit} 不是集成分支 tip 祖先（账本漂移，请人工核实）`)
          return result
        }
        result.ok = true
        result.noop = 'already_integrated'
        result.integrated = publicIntegrated(existing)
        if (existing.commit) result.commit = existing.commit
        return result
      }
      // 锁内重算多轮交付集合（同源 patchBase/路径/交付集合；allow-set 锁内重验；D-018@v1）
      let computed
      try { computed = computeDeliveryNow(rec, ownNow.deliveryRoundId ?? null) } catch (e) {
        result.ok = false
        if (e && e.code) result.error = e.code
        if (!result.error) result.error = 'delivery_compute_failed'
        result.errors.push(`获取交付文件列表失败（${worktreePath}）: ${e.message}`)
        return result
      }
      pushDeliveryWarnings(computed)
      // r8 D-032@v1 ④ / r9 D-034@v1：本子包上一轮非空 integrated 载体（同 childId、有 commit、非 empty/replayEmpty、非当前轮次）
      const prevCarrier = findPrevCarrier(rec, ownNow.deliveryRoundId)
      // 同内容重新交付形态 A（r9 语义重定义：复用前提 = 当前 tip 上交付路径实际内容 == worktree ∧ 载体上 == worktree）：
      // 相对 patchBase 零 diff 只是入口，不再构成「内容同上一轮」证据——兄弟在载体之后改同文件/删 A 的文件/加回 A 删的文件时
      // tip ≠ worktree 仍复用会让本轮交付静默丢失（外部 r9 复现 P0-1）。与 --check-only 同源（classifySameContentRedelivery）：
      // 复用成立 → 写轮次复用记录；内容差异 → conflict 零写（不得覆盖兄弟交付）；存在性差异 → 以 tip 为 patchBase 重算走真实 apply。
      let cls
      try { cls = classifyRedeliveryNow(rec, ownNow.deliveryRoundId ?? null, computed, tipNow || tip) } catch (e) {
        result.ok = false
        result.error = e && e.code ? e.code : 'delivery_compute_failed'
        result.errors.push(`同内容复用判定失败（${worktreePath}）: ${e.message}`)
        return result
      }
      if (cls.reuse) {
        if (commitReusedContentRecord({ rec, parentDir, mbNow, writeLedger, changeDir, repoRoot, specBase, changeName, repoKey, targetBranch: branchName, own: { childId: own.childId, deliveryRoundId: ownNow.deliveryRoundId }, prevEntry: prevCarrier, tipNow, result })) return result
        return result
      }
      if (cls.conflict) return conflictResult(cls)
      if (cls.recomputed) {
        computed = cls.recomputed
        if (computed.deliveryPaths.length > 0) {
          // 恢复子包交付（兄弟删 A 的文件 → 新增 / 加回 A 删的文件 → 删除）：留痕供审计
          result.warnings.push(`same_content_reuse_rejected:${(cls.mismatches || []).map((m) => `${m.kind}:${m.path}`).join(', ')}——以当前 tip 重算交付集走真实 apply`)
        } else {
          // 审查返修 P2-2：tip == worktree 但 ≠ 载体（同步后工作树含兄弟对子包路径的修改）——落零交付四分类前给出达意提示
          result.warnings.push('same_content_reuse_rejected:carrier_mismatch——worktree 内容已在集成本分支 tip 上（含兄弟对子包路径的修改）但与上一轮载体不同，本轮相对 tip 无新增交付；如确无新增请把 design 变更清单声明为「无」')
        }
      }
      const allowed = resolveAllowedPatch(computed)
      if (!allowed.ok) { result.ok = false; result.error = 'allow_list_violation'; result.errors.push(...allowed.errors); return result }
      const patchFiles = allowed.patchFiles
      const patchBase = computed.patchBase
      result.changedFiles = patchFiles.filter((p) => !computed.deletedFiles.includes(p))
      result.deletedFiles = computed.deletedFiles.filter((f) => patchFiles.includes(f))
      const recoveryPaths = computed.deliveryPaths.filter((p) => patchFiles.includes(p))
      // 审查返修 P2-1（advisory）：非零 diff 轮次不进复用分类——上一轮载体路径若在 tip 上已被兄弟改动/删除且不在本轮交付集，
      // 本轮 apply 不会恢复它（标准合并语义：本轮未触碰），留痕提示核实（子包工作树仍以为该文件/内容在）
      if (prevCarrier && computed.deliveryPaths.length > 0) {
        const tipRef = tipNow || tip
        for (const p of carrierChangePaths(repoRoot, prevCarrier.commit) || []) {
          if (computed.deliveryPaths.includes(p)) continue
          const abs = join(worktreePath, p)
          const tipOid = blobOidAtCommit(repoRoot, tipRef, p)
          const wtHas = existsSync(abs)
          if (!wtHas && tipOid === null) continue
          let wtOid = null
          if (wtHas) { try { wtOid = String(git(worktreePath, ['hash-object', `--path=${p}`, '--', p], { trim: true, timeout: 60000 }) || '').trim() } catch { wtOid = null } }
          if (wtOid !== tipOid) result.warnings.push(`prior_round_path_drifted_on_tip:${p}（上一轮载体路径在集成分支 tip 上与本工作树不一致且不在本轮交付集——兄弟改动/删除未由本轮恢复，请核实）`)
        }
      }
      // 零交付四分类（D-004@v1）：仅在锁内且已完成 tombstone / 同轮次幂等判定后分类
      if (computed.deliveryPaths.length === 0) {
        const ev = inspectZeroDeliveryEvidence(changeDir, { repoKeys: Object.keys(roots) })
        if (!ev.ok) {
          result.ok = false
          result.error = 'zero_diff_no_evidence'
          result.errors.push(`zero_diff_no_evidence：零交付但证据不足（${ev.reason}${Array.isArray(ev.paths) && ev.paths.length ? `；声明路径=${ev.paths.slice(0, 5).join(', ')}` : ''}）`)
          return result
        }
        let record
        try {
          record = upsertIntegratedRecord(rec, {
            childId: own.childId, deliveryRoundId: ownNow.deliveryRoundId, repo: repoKey, commit: null,
            at: new Date().toISOString(), extra: { empty: true },
          })
          rec.tip = tipNow || rec.tip || null
          writeLedger(parentDir, mbNow)
        } catch (e) {
          result.ok = false
          result.error = 'integrated_ledger_write_failed'
          result.errors.push(`integrated_ledger_write_failed：${e && e.message ? e.message : e}`)
          return result
        }
        result.integrated = publicIntegrated(record)
        result.ok = true
        result.noop = 'empty_delivery'
        return result
      }
      const recoverFromHistory = (tipCandidate) => {
        const recRes = resolveCrashRecoveryCandidate({
          repoRoot, branchName, tip: tipCandidate || tipNow || tip,
          childId: own.childId, deliveryRoundId: ownNow.deliveryRoundId,
          deliveryPaths: recoveryPaths, worktreePath,
        })
        if (!recRes.ok) return { ok: false, code: recRes.code, message: recRes.message }
        let record
        try {
          record = upsertIntegratedRecord(rec, {
            childId: own.childId, deliveryRoundId: ownNow.deliveryRoundId, repo: repoKey, commit: recRes.candidate,
            at: new Date().toISOString(), extra: { recovered: true },
          })
          rec.tip = tipNow || tipCandidate || rec.tip || recRes.candidate
          writeLedger(parentDir, mbNow)
        } catch (e) {
          return { ok: false, code: 'integrated_ledger_write_failed', message: e && e.message ? e.message : String(e), commit: recRes.candidate }
        }
        result.ok = true
        result.noop = 'recovered_ledger'
        result.commit = recRes.candidate
        result.integrated = publicIntegrated(record)
        return { ok: true }
      }
      const { patchPath, tmpDir } = buildPatch({ worktreePath, deliverableBase: patchBase, patchFiles })
      try {
        if (!patchPath) {
          result.ok = false
          result.error = 'empty_patch_anomaly'
          result.errors.push(`empty_patch_anomaly：changedFiles=${computed.deliveryPaths.length} 非空但交付 patch 为空（仅删除面/二进制不可 diff 或异常）`)
          return result
        }
        const r = plumbingApplyToRef({
          repoRoot, targetBranch: branchName, patchPaths: [patchPath],
          message: `feat(master): ${own.childId} L1 integrate → ${branchName}（deliveryRoundId ${own.deliveryRoundId}；change ${changeName}）`,
        })
        if (!r.ok) {
          // 补丁已落但账本丢失时（含删除面已不存在于 index 导致 apply 报错），先尝试崩溃恢复内容核验
          const recTry = recoverFromHistory(tipNow || tip)
          if (recTry.ok) return result
          if (recTry.code && recTry.code !== 'integrated_commit_unresolved') {
            result.ok = false
            result.error = recTry.code
            result.errors.push(`${recTry.code}：${recTry.message}`)
            if (recTry.code === 'integrated_ledger_write_failed') result.commit = recTry.commit
            return result
          }
          if (recTry.code === 'integrated_commit_unresolved' && r.code !== 'target_branch_apply_conflict') {
            result.ok = false
            result.error = recTry.code
            result.errors.push(`${recTry.code}：${recTry.message}`)
            return result
          }
          result.error = r.code || 'target_branch_apply_failed'
          if (r.code === 'target_branch_apply_conflict') {
            result.conflicts = r.conflicts || []
            result.errors.push(`target_branch_apply_conflict：${(r.conflicts || []).join(', ')}`)
            try {
              const histHit = gitOut(repoRoot, ['log', tipNow || tip, '--format=%H', '-F', '--max-count=1', `--grep=${own.childId} L1 integrate`])
              if (histHit) result.hint = 'possible_recovered_apply'
            } catch { /* hint 探测失败不影响冲突拒绝 */ }
          } else result.errors.push(`${r.code}：${r.message || ''}`)
          return result
        }
        // 空树 noop：git 已推进但账本未写的崩溃恢复补写（D-014@v2）
        if (r.noop === true) {
          const recTry = recoverFromHistory(r.parent || tipNow || tip)
          if (!recTry.ok) {
            // r8 D-032@v1 ④ 同内容重新交付形态 B：patch 3-way 落空且崩溃恢复双锚未命中 → 复用判定（classifyFormBReuse 单一入口）
            // r10 D-041@v1（用户裁决方案 A）+ 审查返修 P0-1（视角 B）：与形态 A **同一合取**，路径集 = 载体变更集 ∪ 本轮 delta——
            // 只核 delta 路径 + 只核载体变更集会让「delta 落在载体变更集之外、由兄弟承载」的复用成立（两核验各自覆盖不同子集，
            // 并集 ≠ 本轮交付面 → 兄弟回退后本轮交付静默丢失）。tip 内容差异 → conflict 零写；载体不含 delta → same_content_no_carrier。
            if (recTry.code === 'integrated_commit_unresolved' && prevCarrier) {
              const cls = classifyFormBReuse({ repoRoot, worktreePath, tip: tipNow || tip, prevCarrier, recoveryPaths, declared: declaredDeliveryPaths(changeDir, { repoKeys: Object.keys(roots) }), deletedDelta: computed.deletedFiles })
              if (cls.kind === 'reuse') {
                if (commitReusedContentRecord({ rec, parentDir, mbNow, writeLedger, changeDir, repoRoot, specBase, changeName, repoKey, targetBranch: branchName, own: { childId: own.childId, deliveryRoundId: ownNow.deliveryRoundId }, prevEntry: prevCarrier, tipNow, result })) return result
                return result // 账本写失败已记录
              }
              const formB = applyFormBResult(cls, { branchName, result })
              if (formB) return formB
            }
            result.ok = false
            result.error = recTry.code
            result.errors.push(`${recTry.code}：${recTry.message}`)
            if (recTry.code === 'integrated_ledger_write_failed') result.commit = recTry.commit
          }
          return result
        }
        result.commit = r.commit
        result.changedFiles = [...(r.files?.added || []), ...(r.files?.modified || [])]
        result.deletedFiles = r.files?.deleted || []
        // 写序（④）：git 推进 → master-branch.json 权威账本 → apply-manifest.json 证据
        let record
        try {
          record = upsertIntegratedRecord(rec, {
            childId: own.childId, deliveryRoundId: ownNow.deliveryRoundId, repo: repoKey, commit: r.commit,
            at: new Date().toISOString(),
          })
          rec.tip = r.commit
          writeLedger(parentDir, mbNow)
        } catch (e) {
          result.ok = false
          result.error = 'integrated_ledger_write_failed'
          result.commit = r.commit
          result.errors.push(`integrated_ledger_write_failed：git 已推进（commit=${r.commit}）但账本写入失败：${e && e.message ? e.message : e}`)
          return result
        }
        result.integrated = publicIntegrated(record)
        try {
          writeTargetApplyManifest({ repoRoot, specBase, changeName, repo: repoKey, targetBranch: branchName, commit: r.commit, baseHash: deliverableBase, changedFiles: result.changedFiles, deletedFiles: result.deletedFiles, deliveryRoundId: ownNow.deliveryRoundId })
          result.applyManifest = join(changeDir, 'apply-manifest.json')
        } catch (e) {
          result.warnings.push(`manifest_write_failed:${e && e.message ? e.message : e}`)
        }
        result.ok = true
        return result
      } finally {
        if (tmpDir) { try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ } }
      }
    }, { timeoutMs: 30_000 })
  )
}
