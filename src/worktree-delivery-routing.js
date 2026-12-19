/**
 * worktree-delivery-routing.js — 交付路径判定单源
 * （2026-12-18-master-worktree-delivery-routing task-01；D-001@v1 方案 A 用户裁决 / D-001@v2 parent_active 口径）。
 *
 * 背景（隔离仓真实 CLI 复现，2026-12-19）：MASTER 受管子包按 execute 收尾指引跑一次 `worktree assess`，
 * SAFE/WARNING 即以普通 applyWorktree(autoApply) 落盘主仓默认分支并 cleanup 删树；手动 apply（含 --force）
 * 同样直达——集成分支与 integrated[]/deliveryRoundId/expect-tip 账本被整条旁路。根因是 assess/apply/收口/
 * 归档门全部把任何变更当「合回主仓」，没有统一判定区分交付目标。
 *
 * 职责：按真实账本派生 lane 四态（派生判定，不落盘、不建第二套账本）：
 *   ordinary          普通变更（无受管关系；MASTER 父包自身变更亦走普通契约——D-001@v2）
 *   integration_branch MASTER 受管且非自举子包 → 交付目标是集成分支 sillyspec/master/<parentId>
 *   bootstrap_direct  受管自举子包（master-repos.json bootstrapDirect）→ 保留普通契约直合默认分支
 *   defect            归属损坏 / 目标不明 / 仓或分支歧义 → fail-closed：禁 apply 与 cleanup，指路人工核实
 * 判定依据（只读）：master-ownership.json → 父 master-repos.json → 父 master-branch.json → 轮次与 integrated[]
 *   → 父 master.json active.children 身份核验（归属不自证）→ Git ref 实际 tip。
 * 禁止按项目名 / 变更名 / 业务关键词 / 目录名猜测交付目标。
 *
 * 依赖方向（无静态环）：本模块静态 import master-manifest / master-branch-ops / master-status / git-helper，
 * 三者 import 链不回指 worktree-apply.js（master-status.js / master-branch-ops.js 以动态 import 回指——运行时加载
 * 不构成模块级环）；worktree-apply.js 静态 import 本模块（守卫须同步）。MUST NOT 引用 master-cli.js 与
 * worktree-target-apply.js（二者静态 import worktree-apply.js，引用即环）——readMasterReposFile 因此迁至
 * master-branch-ops.js 导出。
 *
 * 契约：nextCommand.argv 只产只读预检（--check-only --json，可被 next --apply 代跑）；正式写入命令只放
 * formalCommand / next 文本，不进 nextCommand（D-006@v1 rejected 防复潮：普通 apply 不得隐式变正式写入）。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve, dirname, isAbsolute } from 'node:path'
import yaml from 'js-yaml'
import { identifyManagedRelation, readMaster, resolveParentDir } from './master-manifest.js'
import { readMasterReposFile, loadMasterBranch } from './master-branch-ops.js'
import { ROUND_ID_RE } from './master-status.js'
import { gitQuiet } from './git-helper.js'
import { pathMatches } from './change-list.js'

export const DELIVERY_LANE = Object.freeze({
  ORDINARY: 'ordinary',
  INTEGRATION_BRANCH: 'integration_branch',
  BOOTSTRAP_DIRECT: 'bootstrap_direct',
  DEFECT: 'defect',
})

/** 集成分支命名空间（与 src/master-cli.js MASTER_INTEGRATION_PREFIX 同值；不引用该文件防环）。 */
const MASTER_PREFIX = 'sillyspec/master/'

const AUTO_APPLY_LANES = new Set([DELIVERY_LANE.ORDINARY, DELIVERY_LANE.BOOTSTRAP_DIRECT])

const DEFECT_NEXT = '归属/目标账本异常——禁止 apply 与 cleanup；请人工核实 master-ownership.json、父包 master.json / master-repos.json / master-branch.json 后重试'

/** lane ∈ {ordinary, bootstrap_direct} 才允许 assess 自动 apply（命令层分流 MUST 按本函数而非 decision 枚举）。 */
export function isAutoApplyLane(routing) {
  return AUTO_APPLY_LANES.has(routing && routing.lane)
}

const toPosix = (p) => String(p).replace(/\\/g, '/')

/**
 * 交付路径判定的 specBase 解析唯一口径（task-12 对抗审查返修 A/B 共同 P2）：
 *   ctx.platformOpts.specRoot → 平台指针 `<root>/.sillyspec-platform.json`.specRoot → `<root>/.sillyspec`。
 * 守卫（applyWorktree）、assessApplyRisk、归档门、execute 收口、continueStep、push、gates.js 就绪度、cleanup/doctor 文案
 * 全部经本函数——此前指引入口硬写 join(cwd,'.sillyspec') 与守卫三级链不一致：平台指针 specRoot 在仓外时指引入口把受管子包
 * 判 ordinary，归档门 checkOnly 被守卫拒且 changedFiles 恒空 → 假清洁放行归档（隔离仓实证）。
 * @param {{ cwd: string, platformSpecRoot?: string|null }} opts
 * @returns {string}
 */
export function resolveRoutingSpecBase({ cwd, platformSpecRoot = null } = {}) {
  const root = cwd || process.cwd()
  if (platformSpecRoot && typeof platformSpecRoot === 'string' && platformSpecRoot) return platformSpecRoot
  try {
    const p = join(root, '.sillyspec-platform.json')
    if (existsSync(p)) {
      const s = JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, ''))
      if (s && typeof s.specRoot === 'string' && s.specRoot) return s.specRoot
    }
  } catch { /* 指针损坏回退仓内 */ }
  return join(root, '.sillyspec')
}

/** 变更目录：活动优先、缺席回退归档（与 worktree-apply.js resolveActiveOrArchiveChangeDir 同口径；该函数为模块私有故此处同口径实现）。 */
function resolveChangeDir(specBase, changeName) {
  const active = join(specBase, 'changes', changeName)
  if (existsSync(active)) return active
  const archived = join(specBase, 'changes', 'archive', changeName)
  return existsSync(archived) ? archived : active
}

/**
 * 仓根注册表（同步读侧；口径与 src/master-cli.js loadRepoRoots 同源）：main → 主仓 cwd；
 * 其余取 <specBase>/local.yaml `repos.<key>`（字符串或 {path} 对象），相对路径相对 specBase 目录。未注册返回 null。
 */
function resolveRegisteredRepoRoot(specBase, cwd, repoKey) {
  if (!repoKey || repoKey === 'main') return resolve(cwd)
  let text = ''
  try { text = readFileSync(join(specBase, 'local.yaml'), 'utf8') } catch { return null }
  let doc
  try { doc = yaml.load(text) || {} } catch { return null }
  const repos = doc && typeof doc === 'object' ? doc.repos : null
  if (!repos || typeof repos !== 'object') return null
  const entry = repos[repoKey]
  const p = typeof entry === 'string' ? entry : (entry && typeof entry === 'object' && typeof entry.path === 'string' ? entry.path : null)
  if (!p) return null
  return isAbsolute(p) ? resolve(p) : resolve(dirname(specBase), p)
}

function branchTip(repoRoot, branchName) {
  const out = gitQuiet(repoRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${branchName}`], { timeout: 15000 })
  return out && /^[0-9a-f]{40}$/i.test(out) ? out : null
}

function precheckArgv(changeName, branchName, repoKey, tip, round) {
  return ['worktree', 'apply', changeName, '--target-branch', branchName, '--repo', repoKey, '--expect-tip', tip, '--expect-round', round, '--check-only', '--json']
}

function formalArgv(changeName, branchName, repoKey, tip, round) {
  return ['worktree', 'apply', changeName, '--target-branch', branchName, '--repo', repoKey, '--expect-tip', tip, '--expect-round', round, '--json']
}

const argvText = (argv) => 'sillyspec ' + argv.join(' ')

function baseResult(changeName) {
  return {
    lane: DELIVERY_LANE.ORDINARY, managed: false, code: 'not_managed', message: '', changeName,
    ownership: null, parentId: null, childId: null, repos: [], bootstrapDirect: false,
    targetBranch: null, targetBranches: [], deliveryRoundId: null, roundState: null,
    readyForApply: false, alreadyIntegrated: false, defects: [],
    nextCommand: null, formalCommand: null, next: '',
  }
}

function defectOf(base, code, defects, extra = {}) {
  return { ...base, lane: DELIVERY_LANE.DEFECT, code, managed: true, defects: [...new Set(defects)], readyForApply: false, alreadyIntegrated: false, nextCommand: null, formalCommand: null, next: DEFECT_NEXT, ...extra }
}

/**
 * 交付路径判定（纯读、同步、fail-closed）。
 * @param {{ specBase: string, cwd: string, changeName: string }} opts  specBase 由调用方解析（守卫与 applyToTargetBranch 同口径：
 *   ctx.platformOpts.specRoot → 平台指针 → <root>/.sillyspec），本函数不自行解析。
 * @returns {{ lane, managed, code, message, changeName, ownership, parentId, childId, repos, bootstrapDirect,
 *   targetBranch:{repo,name,tip,ledgerTip}|null, targetBranches:[], deliveryRoundId, roundState, readyForApply,
 *   alreadyIntegrated, defects:string[], nextCommand:{argv}|null, formalCommand:string[]|null, next }}
 */
export function resolveDeliveryRouting({ specBase, cwd, changeName } = {}) {
  if (!specBase || !cwd || !changeName) throw Object.assign(new Error('resolveDeliveryRouting 缺 specBase/cwd/changeName'), { code: 'invalid_payload' })
  const base = baseResult(changeName)
  // ── 步 1 受管关系（唯一识别源 identifyManagedRelation；抛错一律 defect）──
  let rel
  try { rel = identifyManagedRelation({ specBase, parentId: changeName, changeDir: resolveChangeDir(specBase, changeName) }) }
  catch (e) { return defectOf(base, 'identification_failed', [`identification_failed:${(e && e.code) || (e && e.message) || e}`]) }
  if (rel.code === 'not_managed') return { ...base, code: 'not_managed', message: rel.message }
  // D-001@v2：MASTER 父包自身变更走普通契约（父包不是被编排对象；判 defect 会与 applyToTargetBranch 的
  // not_managed_child 拒绝形成双拒死路）；子包目录被植入 master.json 洗白由 mixed_role 兜住
  if (rel.code === 'parent_active') return { ...base, code: 'parent_active', message: rel.message, next: 'MASTER 父包自身变更，走普通交付契约（集成分支编排只对子包生效）' }
  if (!(rel.code === 'child_ownership' && rel.kind === 'child')) return defectOf(base, rel.code, [rel.code], { message: rel.message })
  const own = rel.childOwnership.record
  const parentId = own.parentId
  const childId = own.childId
  const managed = { ...base, managed: true, code: 'child_ownership', message: rel.message, ownership: own, parentId, childId, deliveryRoundId: own.deliveryRoundId ?? null, roundState: own.roundState ?? null }
  // ── 步 2 仓映射与自举（父目录活动优先、归档回退）──
  const parentDir = resolveParentDir(specBase, parentId, { allowArchivedParent: true }).dir
  const reposFile = readMasterReposFile(parentDir)
  if (!reposFile.valid) return defectOf(managed, 'master_repos_unavailable', [`master_repos_unavailable:${reposFile.issue}`])
  const childRepos = reposFile.data.childRepos[childId]
  if (!Array.isArray(childRepos) || childRepos.length === 0 || childRepos.some((r) => typeof r !== 'string' || !r)) return defectOf(managed, 'child_repos_unregistered', ['child_repos_unregistered'])
  const bootstrapDirect = Array.isArray(reposFile.data.bootstrapDirect) && reposFile.data.bootstrapDirect.includes(childId)
  const lane = bootstrapDirect ? DELIVERY_LANE.BOOTSTRAP_DIRECT : DELIVERY_LANE.INTEGRATION_BRANCH
  const routed = { ...managed, lane, repos: [...childRepos], bootstrapDirect }
  // ── 步 3 父身份独立核验（归属不自证；对两种受管 lane 均执行，先于分支解析——身份是根基，fail-closed 方向一致）──
  let master
  try { master = readMaster({ specBase, parentId, allowArchivedParent: true }) }
  catch (e) { return defectOf(routed, 'parent_master_unavailable', [`parent_master_unavailable:${(e && e.code) || 'corrupted'}`]) }
  if (!master || !master.active || !Array.isArray(master.active.children)) return defectOf(routed, 'parent_master_unavailable', ['parent_master_unavailable:inactive'])
  if (!master.active.children.some((c) => c && String(c.id) === String(childId) && String(c.dir) === String(changeName))) return defectOf(routed, 'child_not_in_active', ['child_not_in_active'])
  if (bootstrapDirect) {
    return { ...routed, next: `受管自举子包（bootstrapDirect）${childId}：按原契约直合默认分支（assess/apply 与普通变更同款，含 5000 行保护）` }
  }
  // ── 步 4 集成分支目标（按 (name, repo) 逐仓匹配；多仓各一条不算歧义）──
  const branchName = `${MASTER_PREFIX}${parentId}`
  let mb
  try { mb = loadMasterBranch(parentDir, parentId) }
  catch (e) { return defectOf(routed, 'master_branch_corrupted', ['master_branch_corrupted']) }
  const perRepo = []
  for (const rk of childRepos) {
    const hits = (Array.isArray(mb.branches) ? mb.branches : []).filter((b) => b && b.name === branchName && (b.repo || 'main') === rk)
    if (hits.length > 1) return defectOf(routed, 'repo_ambiguous_for_branch', ['repo_ambiguous_for_branch'], { next: `${DEFECT_NEXT}（集成分支 ${branchName} 在仓 ${rk} 命中多条记录）` })
    if (hits.length === 1) perRepo.push({ repo: rk, entry: hits[0] })
  }
  if (perRepo.length === 0) return defectOf(routed, 'target_branch_not_in_ledger', ['target_branch_not_in_ledger'], { next: `父包账本无集成分支 ${branchName} 记录——先 sillyspec master branch create --change ${parentId}；禁止普通 apply 与 cleanup` })
  const targetBranches = []
  for (const { repo: rk, entry } of perRepo) {
    const repoRoot = resolveRegisteredRepoRoot(specBase, cwd, rk)
    if (!repoRoot || !existsSync(repoRoot)) return defectOf(routed, 'repo_unavailable', [`repo_unavailable:${rk}`])
    targetBranches.push({ repo: rk, name: branchName, tip: branchTip(repoRoot, branchName), ledgerTip: entry.tip ?? null })
  }
  const targetBranch = targetBranches[0]
  // 对抗审查返修（A 非阻断）：多仓交付时任一登记仓分支缺失即 defect（原仅核首仓，第二仓缺失会漏判）
  const missingRepo = targetBranches.find((t) => !t.tip)
  if (missingRepo) return defectOf(routed, 'integration_branch_missing', [`integration_branch_missing:${missingRepo.repo}`], { next: `集成分支 ${branchName} 在仓 ${missingRepo.repo} 物理缺失（账本有记录）——不自动重建；人工核实后 sillyspec master branch create 或修复分支；禁止 apply 与 cleanup` })
  const targeted = { ...routed, targetBranch, targetBranches }
  // ── 步 5 轮次与集成状态 ──
  const round = own.deliveryRoundId ?? null
  const roundState = own.roundState ?? null
  const sameRoundIntegrated = perRepo.some(({ entry }) => Array.isArray(entry.integrated) && entry.integrated.some((i) => i && i.childId === childId && i.deliveryRoundId === round))
  const alreadyIntegrated = roundState === 'delivered' && sameRoundIntegrated
  if (roundState === 'delivered' && !ROUND_ID_RE.test(String(round || ''))) return defectOf(targeted, 'delivery_round_invalid', ['delivery_round_invalid'])
  if (alreadyIntegrated) {
    const commit = (perRepo.find(({ entry }) => Array.isArray(entry.integrated) && entry.integrated.some((i) => i && i.childId === childId && i.deliveryRoundId === round))?.entry.integrated.find((i) => i && i.childId === childId && i.deliveryRoundId === round))?.commit ?? null
    return { ...targeted, alreadyIntegrated: true, readyForApply: false, next: `子包 ${childId} 轮次 ${round} 已集成到 ${branchName}${commit ? '@' + String(commit).slice(0, 8) : ''}，无需 apply；后续走父包 sync-main/merge-to-main，工作树可回收` }
  }
  const reposNote = targetBranches.length > 1 ? `（多仓交付：${targetBranches.map((t) => `${t.repo}→${t.name}`).join('、')}，逐仓 apply）` : ''
  if (roundState === 'delivered') {
    return {
      ...targeted, readyForApply: true,
      nextCommand: { argv: precheckArgv(changeName, branchName, targetBranch.repo, targetBranch.tip, round) },
      formalCommand: formalArgv(changeName, branchName, targetBranch.repo, targetBranch.tip, round),
      next: `受管子包 ${childId} 待集成到 ${branchName}（repo=${targetBranch.repo} round=${round}）${reposNote}——先预检：${argvText(precheckArgv(changeName, branchName, targetBranch.repo, targetBranch.tip, round))}；预检通过后正式交付（去掉 --check-only）`,
    }
  }
  if (roundState === 'cancelled') return { ...targeted, next: `子包 ${childId} 已取消（终态冻结，deliveryRoundId=${round || '无'}）——不得 apply --target-branch 与 cleanup；后续需求另立变更` }
  // pending / invalidated / 其他
  return { ...targeted, next: `子包 ${childId} 轮次 roundState=${roundState ?? 'none'}（deliveryRoundId=${round || '无'}）不可 apply --target-branch——先完成 run execute --done 由父包签发 deliveryRoundId；禁止 apply 与 cleanup` }
}

/** 可序列化投影（apply --json 与 assess --json 共同 schema；去 next 长文本，供 --json 回执与命令层透传）。 */
export function deliveryTargetView(r) {
  if (!r || typeof r !== 'object') return null
  return {
    lane: r.lane, code: r.code, parentId: r.parentId, childId: r.childId, repos: r.repos, bootstrapDirect: r.bootstrapDirect,
    targetBranch: r.targetBranch, targetBranches: r.targetBranches, deliveryRoundId: r.deliveryRoundId, roundState: r.roundState,
    readyForApply: r.readyForApply, alreadyIntegrated: r.alreadyIntegrated, defects: r.defects,
    nextCommand: r.nextCommand, formalCommand: r.formalCommand,
  }
}

// ── 规模分类（task-03 / D-002@v1 / D-002@v2）────────────────────────────────────────────

const SCALE_ATTRS = Object.freeze(['sillyspec-test', 'sillyspec-generated', 'linguist-generated'])
const CHECK_ATTR_BATCH_CHARS = 8000 // 与 worktree-apply.js chunkPaths 的 8000 字符/批同口径（对抗审查返修 A gap6：固定条数在超长路径下可溢出 argv）

/** 按 argv 字符预算分批（同 chunkPaths 口径）。 */
function chunkPathsByChars(paths, budget = CHECK_ATTR_BATCH_CHARS) {
  const batches = []; let cur = []; let len = 0
  for (const p of paths) { if (cur.length && len + p.length + 1 > budget) { batches.push(cur); cur = []; len = 0 } cur.push(p); len += p.length + 1 }
  if (cur.length) batches.push(cur)
  return batches
}

/** 读 worktree 分支的 .gitattributes：返回 Map(path → 'test' | 'generated')；仅记录被设为真的属性（unset/unspecified 忽略）。
 *  丢批（git 失败）记入 `hit.dropped` 供 sources 留痕（不静默）。 */
function collectAttributeHits(worktreePath, paths) {
  const hit = new Map(); const dropped = []
  for (const batch of chunkPathsByChars(paths)) {
    const raw = gitQuiet(worktreePath, ['check-attr', '-z', ...SCALE_ATTRS, '--', ...batch], { timeout: 30000 })
    if (!raw) { dropped.push(batch.length); continue }
    const parts = raw.split('\0')
    for (let j = 0; j + 2 < parts.length; j += 3) {
      const p = toPosix(parts[j]); const attr = parts[j + 1]; const val = parts[j + 2]
      if (!p || !val || val === 'unset' || val === 'unspecified') continue
      if (attr === 'sillyspec-test') hit.set(p, 'test')
      else if (!hit.has(p)) hit.set(p, 'generated')
    }
  }
  hit.dropped = dropped
  return hit
}

/**
 * 变更规模分类（只解释不门禁）。所有 git 调用在 worktreePath 执行（读 worktree 分支的 .gitattributes）。
 * - 行数唯一来源：`git diff --numstat --no-renames <diffBase>`（与 hasUnappliedChanges 的 name-only 口径同用 --no-renames，
 *   替代 shortstat 消除 rename 检测双口径）；未跟踪文件（ls-files --others，排除 .sillyspec/）计 files 不计行数。
 * - 归类优先级：numstat `-\t-` → unclassified（二进制）；.gitattributes 属性（sillyspec-test / sillyspec-generated /
 *   linguist-generated）→ test / generated；scalePolicy glob（local.yaml worktree.scale.*）→ test / generated；
 *   meta.supplyFiles → generated；其余文本：仓中存在至少一个分类依据 → other，零依据 → unclassified（D-002@v2）。
 *   未跟踪文件恒 unclassified。
 * @param {{ worktreePath: string, diffBase: string, repoRoot?: string, meta?: object, scalePolicy?: { testPatterns: string[], generatedPatterns: string[] } }} opts
 * @returns {{ files: number, additions: number, deletions: number, test: Bucket, generated: Bucket, other: Bucket, unclassified: Bucket, sources: string[] }}
 *   Bucket = { files, additions, deletions }；sources ∈ attributes / config / supplyFiles / none / numstat_unavailable。
 */
export function classifyChangeScale({ worktreePath, diffBase, meta = null, scalePolicy = null } = {}) {
  const bucket = () => ({ files: 0, additions: 0, deletions: 0 })
  const out = { files: 0, additions: 0, deletions: 0, test: bucket(), generated: bucket(), other: bucket(), unclassified: bucket(), sources: [] }
  if (!worktreePath || !diffBase || !existsSync(worktreePath)) return { ...out, sources: ['none'] }
  const policy = scalePolicy && typeof scalePolicy === 'object' ? scalePolicy : {}
  const testGlobs = Array.isArray(policy.testPatterns) ? policy.testPatterns.filter((g) => typeof g === 'string' && g) : []
  const genGlobs = Array.isArray(policy.generatedPatterns) ? policy.generatedPatterns.filter((g) => typeof g === 'string' && g) : []
  const supply = meta && Array.isArray(meta.supplyFiles) ? meta.supplyFiles.filter((g) => typeof g === 'string' && g) : []
  // 交付面口径与 hasUnappliedChanges 的 isDeliverable 同源：排除 .sillyspec/ 与 worktree 根 meta.json（运行时元数据非交付物）
  const isDeliverablePath = (p) => p && !p.startsWith('.sillyspec/') && p !== 'meta.json'
  // 1) 已跟踪变更：numstat 求和（git 失败 → 保守按空面并留痕 numstat_unavailable）
  const numstat = gitQuiet(worktreePath, ['diff', '--numstat', '--no-renames', diffBase], { timeout: 60000 })
  const tracked = []
  for (const line of (numstat || '').split('\n')) {
    if (!line) continue
    const tab1 = line.indexOf('\t'); const tab2 = line.indexOf('\t', tab1 + 1)
    if (tab1 === -1 || tab2 === -1) continue
    const a = line.slice(0, tab1); const d = line.slice(tab1 + 1, tab2); const p = line.slice(tab2 + 1)
    if (!isDeliverablePath(toPosix(p))) continue
    const binary = a === '-' && d === '-'
    tracked.push({ path: toPosix(p), additions: binary ? 0 : (parseInt(a, 10) || 0), deletions: binary ? 0 : (parseInt(d, 10) || 0), binary })
  }
  // 2) 未跟踪交付文件（非 .sillyspec/、非 meta.json）：无行数，恒 unclassified
  const others = gitQuiet(worktreePath, ['ls-files', '--others', '--exclude-standard'], { timeout: 30000 })
  const untracked = (others === null ? [] : others.split('\n')).map(toPosix).filter(isDeliverablePath)
  // 3) 属性（cwd=worktreePath，-z 分批）
  const attrHit = collectAttributeHits(worktreePath, [...tracked.map((e) => e.path), ...untracked])
  const hasEvidence = attrHit.size > 0 || testGlobs.length > 0 || genGlobs.length > 0 || supply.length > 0
  if (attrHit.size > 0) out.sources.push('attributes')
  if (attrHit.dropped && attrHit.dropped.length > 0) out.sources.push(`checkattr_batch_failed:${attrHit.dropped.reduce((a, b) => a + b, 0)}`)
  if (testGlobs.length > 0 || genGlobs.length > 0) out.sources.push('config')
  if (supply.length > 0) out.sources.push('supplyFiles')
  if (!hasEvidence) out.sources.push('none')
  const classifyText = (p) => {
    const a = attrHit.get(p)
    if (a) return a
    if (testGlobs.some((g) => pathMatches(p, g))) return 'test'
    if (genGlobs.some((g) => pathMatches(p, g)) || supply.some((g) => pathMatches(p, g))) return 'generated'
    return hasEvidence ? 'other' : 'unclassified'
  }
  for (const e of tracked) {
    out.files++; out.additions += e.additions; out.deletions += e.deletions
    const k = e.binary ? 'unclassified' : classifyText(e.path)
    out[k].files++; out[k].additions += e.additions; out[k].deletions += e.deletions
  }
  for (const p of untracked) { out.files++; out.unclassified.files++ }
  if (numstat === null) out.sources.push('numstat_unavailable')
  return out
}
