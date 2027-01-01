/**
 * master-status.js — 父子准入、局部冻结、轮次签发/失效与联合验收落盘（2026-12-14-master-lifecycle task-03）。
 *
 * 约束（design.md §3/§4）：
 *   - 只读部分纯同步：inspectMaster / checkAdmission / computeJointVerdict；不静态导入 progress 层
 *     （进度库经只读 SQLite 叶子 src/db-engine.js 直读；或上下文注入的只读快照）。
 *   - checkAdmission 同步消费 B 共享底座 src/delivery-canonical.js:readBoundaryFreezeState（损坏抛 boundary_file_corrupted）。
 *   - 轮次签发/失效用 withStrictLockSync 持 master 锁（调用方须保证不在 db.transaction 内）。
 *   - acceptJoint / collectAndAcceptJoint 异步持 master 锁重验并原子落盘 joint-acceptance.json。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, isAbsolute, dirname, basename, resolve } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { writeAtomicSync } from './fs-atomic.js'
import yaml from 'js-yaml'
import { readMaster, classifyDefect, resolveParentDir, identifyManagedRelation } from './master-manifest.js'
import { verifyDeliveriesDisposed, verifyCurrentRoundIntegrated, readMasterReposFile } from './master-branch-ops.js'
import { parseRepoRegistry } from './stages/plan-postcheck.js'
import { findChildOwnershipForParent } from './master-relations.js'
import { readBoundaryFreezeState, dependencyAppliesToStage, resolveDependencyPhase, DEPENDENCY_PHASES, computeManifestDigest } from './delivery-canonical.js'
import { withStrictLock, withStrictLockSync } from './delivery-lock.js'
import { readFlowState } from './flow-state.js'
import { runtimeStatePath } from './runtime-paths.js'
import { openDatabase } from './db-engine.js'

const now = () => new Date().toISOString()

function ctxSpecBase(ctx = {}) {
  return ctx.specBase || join(ctx.cwd || process.cwd(), '.sillyspec')
}

function isDir(p) {
  try { return statSync(p).isDirectory() } catch { return false }
}

function sha256File(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex')
}

function relPosix(base, abs) {
  const r = relative(base, abs).replace(/\\/g, '/')
  return r
}

function resolveRefPath(specBase, ref, ctx = {}) {
  if (!ref || typeof ref !== 'string') return null
  if (isAbsolute(ref) && existsSync(ref)) return ref
  const tries = [join(specBase, ref)]
  const cwd = ctx.cwd || dirname(specBase)
  tries.push(join(cwd, ref))
  tries.push(join(cwd, '.sillyspec', ref))
  for (const t of tries) { try { if (existsSync(t)) return t } catch { /* continue */ } }
  return tries[0]
}

function readOwnershipFrom(dir) {
  const p = join(dir, 'master-ownership.json')
  if (!existsSync(p)) return { exists: false, record: null, reason: 'missing' }
  let j
  try { j = JSON.parse(readFileSync(p, 'utf8')) } catch { return { exists: true, record: null, reason: 'invalid_json' } }
  if (!j || typeof j !== 'object' || Array.isArray(j) || j.schemaVersion !== 1) return { exists: true, record: null, reason: 'invalid_schema' }
  for (const k of ['project', 'parentId', 'childId']) if (typeof j[k] !== 'string' || !j[k]) return { exists: true, record: null, reason: `missing_${k}` }
  if (!Number.isInteger(j.publishedRevision) || j.publishedRevision <= 0) return { exists: true, record: null, reason: 'invalid_publishedRevision' }
  if (!Number.isInteger(j.roundSeq) || j.roundSeq < 0) return { exists: true, record: null, reason: 'invalid_roundSeq' }
  if (!['pending', 'delivered', 'invalidated', 'cancelled'].includes(j.roundState)) return { exists: true, record: null, reason: 'invalid_roundState' }
  return { exists: true, record: j, reason: null }
}

/**
 * 进度库只读事实读取（四态，2026-12-30-master-status-consistency / D-004@v1）：
 *   { status:'ok', changeStatus, currentStage, stages } | { status:'no_db' } | { status:'no_row' } | { status:'read_error', error }
 * 四态让下游区分「库缺失 / 无行 / 读取异常 / 正常」——信息不可用不得默认判骨架。
 * 模块内部函数（非导出），全仓两个内部调用点：inspectChild 与 childFlowLaneAdmission。
 */
function readProgressFacts(specBase, changeName) {
  const dbPath = join(specBase, '.runtime', 'sillyspec.db')
  if (!existsSync(dbPath)) return { status: 'no_db' }
  let db = null
  try {
    db = openDatabase(dbPath, { readOnly: true })
    const row = db.prepare('SELECT id, current_stage, status FROM changes WHERE name = ?').get(changeName)
    if (!row) return { status: 'no_row' }
    const stages = db.prepare('SELECT stage, status, completed_at FROM stages WHERE change_id = ? ORDER BY id').all(row.id)
    return { status: 'ok', changeStatus: row.status, currentStage: row.current_stage, stages }
  } catch (e) {
    return { status: 'read_error', error: String((e && e.message) || e) }
  } finally {
    try { if (db && typeof db.close === 'function') db.close() } catch { /* ignore */ }
  }
}

/** 10 态互斥 phase 枚举（流程轴）——与 lifecycle（交付/生命周期轴）正交；判定序见 classifyChildPhase。 */
export const CHILD_PHASES = Object.freeze([
  'archived', 'cancelled', 'delivered', 'skeleton_pending', 'unknown',
  'flow_in_progress', 'brainstorming', 'planning', 'plan_completed', 'executing',
])

/** 续跑集合（已有流程应继续；依赖受阻不剔除——受阻在 blockers/preconditions 表达）。 */
export const RESUMABLE_PHASES = Object.freeze(['brainstorming', 'planning', 'plan_completed', 'executing', 'flow_in_progress'])

/** phase 文案单源（master-cli 文本渲染 / next childStageLabel / blockers 文案共用）。 */
export const PHASE_LABELS = Object.freeze({
  archived: '已归档',
  cancelled: '已取消',
  delivered: '已交付',
  skeleton_pending: '骨架未启动',
  unknown: '状态不可核验',
  flow_in_progress: '轻量流程进行中',
  brainstorming: 'brainstorm 进行中',
  planning: 'plan 进行中',
  plan_completed: 'plan 已完成，待执行',
  executing: '执行中',
})

/** 文本渲染 N 桶归并单源（10 态全覆盖、桶和 = 子包总数）；master-cli 与 run/next 同 import，禁止各自硬编码映射。 */
export const PHASE_BUCKETS = Object.freeze([
  Object.freeze({ key: 'archived', label: '已归档', phases: Object.freeze(['archived']) }),
  Object.freeze({ key: 'cancelled', label: '已取消', phases: Object.freeze(['cancelled']) }),
  Object.freeze({ key: 'delivered', label: '已交付', phases: Object.freeze(['delivered']) }),
  Object.freeze({ key: 'designing', label: '设计中', phases: Object.freeze(['brainstorming', 'planning']) }),
  Object.freeze({ key: 'plan_completed', label: '计划完成', phases: Object.freeze(['plan_completed']) }),
  Object.freeze({ key: 'executing', label: '执行中', phases: Object.freeze(['executing']) }),
  Object.freeze({ key: 'flow_in_progress', label: '轻量进行中', phases: Object.freeze(['flow_in_progress']) }),
  Object.freeze({ key: 'skeleton_pending', label: '未启动', phases: Object.freeze(['skeleton_pending']) }),
  Object.freeze({ key: 'unknown', label: '不可核验', phases: Object.freeze(['unknown']) }),
])

/** next 摘要 4 桶归并（消费 PHASE_BUCKETS.key，与 PHASE_BUCKETS 同为单一源；不遗漏任何 bucket）。 */
export const PHASE_SUMMARY_GROUPS = Object.freeze([
  Object.freeze({ key: 'delivered', label: '已交付', buckets: Object.freeze(['delivered', 'archived', 'cancelled']) }),
  Object.freeze({ key: 'in_progress', label: '进行中', buckets: Object.freeze(['designing', 'plan_completed', 'executing', 'flow_in_progress']) }),
  Object.freeze({ key: 'skeleton_pending', label: '未启动', buckets: Object.freeze(['skeleton_pending']) }),
  Object.freeze({ key: 'unknown', label: '不可核验', buckets: Object.freeze(['unknown']) }),
])

/** 未进入 lane（undecided）时的 blockers 文案：skeleton 保留原文案，其余按 phase 细分（展示面，不动准入判定）。 */
function undecidedBlockerText(phaseInfo) {
  const { phase, phaseReason } = phaseInfo || {}
  if (!phase || phase === 'skeleton_pending') return '子包尚未进入轻量或完整流程（骨架未启动）'
  if (phase === 'unknown') return `子包状态不可核验（${phaseReason || 'unknown'}），不可进入交付`
  const word = { brainstorming: 'brainstorm', planning: 'plan', plan_completed: 'plan', executing: 'execute', flow_in_progress: '轻量流程' }[phase] || phase
  return `子包 ${word} 未完成，不可进入交付（当前 ${PHASE_LABELS[phase] || phase}）`
}

/**
 * 子包 phase 判定单源（纯函数，2026-12-30-master-status-consistency / D-004@v1）。
 * 输入=inspectChild 已采集事实（或调用方按同形构造的纯对象）。输出互斥 10 态之一 + phaseReason。
 * 判定序（从上到下，先中先停）：
 *   1 archived     归档目录在场且活动目录不在场
 *   2 cancelled    roundState === 'cancelled'
 *   3 delivered    inspectChild 既有 delivered 事实（轮次签发≠集成，合入看 integrated[]）
 *   5a crossRepo   crossRepo.available === false（跨仓 specBase 不可用，r14 fail-closed 同源）
 *   4 skeleton_pending 早判：纯 CLI 骨架目录且无进度行（即使 no_db 也判未启动）→ scaffold_no_progress
 *   5 unknown      活动目录在场且非纯骨架，但进度不可核验（no_db / read_error / no_row）→ 机器可读原因
 *   6 flow_in_progress  flowStatePresent
 *   7 brainstorming    brainstorm in-progress
 *   8 planning         brainstorm completed 且 plan 未完成
 *   10 executing       execute/archive in-progress 或 execute 已 completed（未交付）
 *   9 plan_completed   plan completed 且 execute 未完成（也未开始）
 *   11 skeleton_pending 进度行全 pending（all_pending）/ 目录缺失且无轮次记录（dir_missing）
 * 未匹配的异常形态 fail-closed → unknown（unclassified）。
 */
export function classifyChildPhase(child) {
  const c = child && typeof child === 'object' ? child : {}
  const stages = c.progress && Array.isArray(c.progress.stages) ? c.progress.stages : []
  const stageStatus = (name) => {
    const row = stages.find((s) => s && s.stage === name)
    return row && typeof row.status === 'string' ? row.status : null
  }
  const progressStatus = typeof c.progressStatus === 'string' ? c.progressStatus : (c.progress ? 'ok' : null)
  // 1 已归档
  if (c.archivedExists && !c.activeExists) return { phase: 'archived', phaseReason: null }
  // 2 已取消
  if (c.roundState === 'cancelled') return { phase: 'cancelled', phaseReason: null }
  // 3 已交付（inspectChild 既有 delivered 事实）
  if (c.delivered === true) return { phase: 'delivered', phaseReason: null }
  // 5a 跨仓 specBase 不可用 → unknown（fail-closed，与 r14 同源）
  if (c.crossRepo && c.crossRepo.available === false) return { phase: 'unknown', phaseReason: 'cross_repo_specbase_unavailable' }
  // 4 早判 skeleton：纯 CLI 骨架目录且无进度行（即使 no_db 也判未启动）
  if (c.scaffold === true && progressStatus !== 'ok' && progressStatus !== 'read_error') {
    return { phase: 'skeleton_pending', phaseReason: 'scaffold_no_progress' }
  }
  // 5 unknown：活动目录在场且非纯骨架，但进度不可核验（机器可读原因）
  if (c.activeExists) {
    if (progressStatus === 'no_db') return { phase: 'unknown', phaseReason: 'progress_db_missing' }
    if (progressStatus === 'read_error') {
      const err = c.progressError ? String(c.progressError).replace(/\s+/g, ' ').slice(0, 120) : 'unknown'
      return { phase: 'unknown', phaseReason: `read_error:${err}` }
    }
    if (progressStatus === 'no_row') return { phase: 'unknown', phaseReason: 'unregistered' }
  }
  // 6 轻量进行中
  if (c.flowStatePresent) return { phase: 'flow_in_progress', phaseReason: null }
  // 7 brainstorm 进行中
  const bs = stageStatus('brainstorm')
  const pl = stageStatus('plan')
  const ex = stageStatus('execute')
  const ar = stageStatus('archive')
  if (bs === 'in-progress') return { phase: 'brainstorming', phaseReason: null }
  // 8 plan 进行中（brainstorm completed 且 plan 未完成）
  if (bs === 'completed' && pl !== 'completed') return { phase: 'planning', phaseReason: null }
  // 10 执行中（execute/archive in-progress，或 execute 已 completed 未交付）
  if (bs === 'completed' && pl === 'completed' && (ex === 'in-progress' || ex === 'completed' || ar === 'in-progress' || ar === 'completed')) {
    return { phase: 'executing', phaseReason: null }
  }
  // 9 plan 已完成，待执行
  if (bs === 'completed' && pl === 'completed') return { phase: 'plan_completed', phaseReason: null }
  // 11 初始化未开跑（进度行全 pending）
  if (progressStatus === 'ok') {
    const allPending = stages.length === 0 || stages.every((s) => !s || s.status === 'pending' || s.status == null)
    if (allPending) return { phase: 'skeleton_pending', phaseReason: c.scaffold === true ? 'scaffold_no_progress' : 'all_pending' }
  }
  // 11 目录缺失（未派发）
  if (!c.activeExists && !c.archivedExists) {
    const hasRoundRecord = Boolean(c.roundState) || Boolean(c.deliveryRoundId)
    if (!hasRoundRecord) return { phase: 'skeleton_pending', phaseReason: 'dir_missing' }
    return { phase: 'unknown', phaseReason: 'unregistered' }
  }
  // 兜底：异常形态 fail-closed 显式 unknown
  return { phase: 'unknown', phaseReason: 'unclassified' }
}

function readTasksFacts(dir) {
  if (!dir) return { total: 0, checked: 0 }
  const p = join(dir, 'tasks.md')
  if (!existsSync(p)) return { total: 0, checked: 0 }
  let text = ''
  try { text = readFileSync(p, 'utf8') } catch { return { total: 0, checked: 0 } }
  const lines = text.split(/\r?\n/)
  let total = 0, checked = 0
  for (const l of lines) {
    if (/^\s*-\s*\[[ xX]\]\s*task-\w+/i.test(l)) {
      total++
      if (/^\s*-\s*\[[xX]\]\s*task-\w+/i.test(l)) checked++
    }
  }
  return { total, checked }
}

/** 评审目录读侧归一（镜像 src/stage-review.js:resolveStageReviewDir，不引入其导入链防环）：规范 → 双前缀 → 裸 runId。 */
function stageReviewDirCandidates(reviewsDir, stage, runId) {
  return [join(reviewsDir, `${stage}-${runId}`), join(reviewsDir, `${stage}-review-${runId}`), join(reviewsDir, runId)]
}

/** execute QA 评审身份归属：reviewType 须 acceptance 且 reviewedFiles[0] 锚定本变更 design.md（登记指向他人评审 = 指向错误）。 */
function executeQaIdentityIssues(review, changeName) {
  const issues = []
  if (!review || typeof review !== 'object' || Array.isArray(review)) return ['not_object']
  if (review.reviewType !== 'acceptance') issues.push('review_type')
  const rf = Array.isArray(review.reviewedFiles) ? review.reviewedFiles : []
  const r0 = typeof rf[0] === 'string' ? rf[0].replace(/\\/g, '/') : ''
  if (r0 !== `changes/${changeName}/design.md`) issues.push('foreign_review')
  return issues
}

/**
 * marker 回拨检测：扫描 stage-reviews 中归属本变更且 runId 字典序更新（更新登记）的 execute 评审目录，返回其 runId 或 null。
 * 目录名归一（对抗审查 P2-A/P2-B）：规范 execute-<id> / 双前缀 execute-review-<id>（读侧 resolveStageReviewDir 容错形态）/ 裸 <id>
 * 三形态统一还原为 id 后比较——同 runId 的错位残留不算更新登记；非规范命名的孤儿目录不参与（避免把登记自己判成回拨）。
 */
function newerOwnedReviewDir(specBase, changeName, markerRunId) {
  const reviewsDir = join(specBase, '.runtime', 'stage-reviews')
  if (!existsSync(reviewsDir)) return null
  let entries = []
  try { entries = readdirSync(reviewsDir) } catch { return null }
  const normalize = (name) => {
    if (name.startsWith('execute-')) {
      const rest = name.slice('execute-'.length)
      return rest.startsWith('review-review-') ? rest.slice('review-'.length) : rest
    }
    return name.startsWith('review-') ? name : null
  }
  let newest = null
  for (const name of entries) {
    const id = normalize(name)
    if (!id || !/^review-[A-Za-z0-9-]+$/.test(id)) continue
    if (!(id > markerRunId)) continue
    let review
    try { review = JSON.parse(readFileSync(join(reviewsDir, name, 'review.json'), 'utf8')) } catch { continue }
    if (executeQaIdentityIssues(review, changeName).length) continue
    if (!newest || id > newest) newest = id
  }
  return newest
}

/**
 * 发现某阶段某变更的 review.json。marker 在场即权威：命中的评审须归属本变更（reviewedFiles[0] 含 changes/<change>/），
 * 指向他人评审或 run 目录丢失一律返回 null 且不回退目录扫描（D-013@v1：防登记指向错误与历史 pass 回退）；
 * marker 缺席才按目录扫描取最新归属本变更的评审（与 Stage Review Gate 读侧同源）。
 */
function findStageReview(specBase, stage, changeName) {
  const runtimeRoot = join(specBase, '.runtime')
  const reviewsDir = join(runtimeRoot, 'stage-reviews')
  const markerPath = runtimeStatePath(runtimeRoot, `current-stage-review-run-id-${stage}-${changeName}`)
  let runId = null
  try { if (existsSync(markerPath)) { const c = readFileSync(markerPath, 'utf8').trim(); if (/^review-/.test(c)) runId = c } } catch { /* ignore */ }
  const tryDir = (d) => {
    const rp = join(d, 'review.json')
    if (!existsSync(rp)) return null
    try {
      const review = JSON.parse(readFileSync(rp, 'utf8'))
      return { path: rp, review }
    } catch { return null }
  }
  const toHit = (hit, id) => ({ ...hit, runId: id.replace(/^review-/, ''), relPath: relPosix(specBase, hit.path), sha256: sha256File(hit.path), pass: reviewPasses(hit.review), specVerdict: hit.review?.specVerdict ?? null, qualityVerdict: hit.review?.qualityVerdict ?? null })
  const ownedBy = (review) => {
    const r0 = Array.isArray(review?.reviewedFiles) ? String(review.reviewedFiles[0] || '') : ''
    return r0.includes(`changes/${changeName}/`)
  }
  if (runId) {
    for (const d of stageReviewDirCandidates(reviewsDir, stage, runId)) {
      const hit = tryDir(d)
      if (!hit) continue
      if (!ownedBy(hit.review)) return null // 登记指向他人评审：不认、不回退
      return toHit(hit, runId)
    }
    return null // marker 在场但 run 目录丢失：不回退扫描（旧 pass 目录不得顶替当前登记）
  }
  if (!existsSync(reviewsDir)) return null
  let entries = []
  try { entries = readdirSync(reviewsDir).filter((n) => n.startsWith(`${stage}-review-`) || n.startsWith('review-')).sort().reverse() } catch { return null }
  for (const name of entries) {
    const hit = tryDir(join(reviewsDir, name))
    if (!hit) continue
    if (!ownedBy(hit.review)) continue
    return toHit(hit, name.startsWith(`${stage}-review-`) ? name.slice(stage.length + 1) : name)
  }
  return null
}

/** 只读发现某变更的 execute QA review（供完成门双保险时序校验/联验采集共用）。 */
export function findExecuteReview(specBase, changeName) {
  return findStageReview(specBase, 'execute', changeName)
}

// ============ 当前有效父 QA 登记同源核验（Wave 7 / D-013@v1） ============

/**
 * 当前有效 execute QA 登记（纯同步只读，唯一来源）：登记 = marker ↔ run 目录 ↔ review.json 三件自洽。
 * marker 在场即权威——前缀 review-、run 目录与 review.json 在场可解析、reviewType=acceptance、reviewedFiles[0] 锚定本变更 design.md；
 * 任一不满足按类给码（registration_invalid / registration_lost / corrupted）且 fail-closed 不回退目录扫描；
 * marker 缺席才按目录扫描取最新归属本变更的评审（与 Stage Review Gate 读侧同源）；全无 → missing。
 * 旧 QA 文件在场且 SHA 一致不能单独证明当前 QA 有效——本函数的返回才是「当前登记」。
 */
export function resolveCurrentExecuteQa(specBase, changeName) {
  const runtimeRoot = join(specBase, '.runtime')
  const fail = (state, reasons) => ({ state, qa: null, reasons })
  const markerPath = runtimeStatePath(runtimeRoot, `current-stage-review-run-id-execute-${changeName}`)
  if (existsSync(markerPath)) {
    let runId = ''
    try { runId = readFileSync(markerPath, 'utf8').trim() } catch (e) { return fail('registration_invalid', [`parent_qa_registration_invalid:marker_unreadable:${(e && e.code) || e}`]) }
    if (!/^review-[A-Za-z0-9-]+$/.test(runId)) return fail('registration_invalid', [`parent_qa_registration_invalid:marker_format:${runId.slice(0, 40) || '空'}`])
    let rp = null
    for (const d of stageReviewDirCandidates(join(runtimeRoot, 'stage-reviews'), 'execute', runId)) { if (existsSync(join(d, 'review.json'))) { rp = join(d, 'review.json'); break } }
    if (!rp) return fail('registration_lost', [`parent_qa_registration_lost:${runId}`])
    let review
    try { review = JSON.parse(readFileSync(rp, 'utf8')) } catch { return fail('corrupted', [`parent_qa_corrupted:${relPosix(specBase, rp)}`]) }
    if (!review || typeof review !== 'object' || Array.isArray(review)) return fail('corrupted', [`parent_qa_corrupted:${relPosix(specBase, rp)}`])
    const identity = executeQaIdentityIssues(review, changeName)
    if (identity.length) return fail('registration_invalid', identity.map((x) => `parent_qa_registration_invalid:${x}:${relPosix(specBase, rp)}`))
    // 对抗审查 P2-6：marker 单文件回拨——存在归属本变更且 runId 更新的评审目录而 marker 指向旧登记 → 回拨嫌疑 fail-closed
    // （runId 为 review-YYYY-MM-DD-HHMMSS 字典序可比；登记写序「先目录后 marker」的并发窗口属瞬时态，重跑即自洽）
    const rewound = newerOwnedReviewDir(specBase, changeName, runId)
    if (rewound) return fail('registration_invalid', [`parent_qa_registration_rewound:${rewound}`])
    return { state: 'ok', reasons: [], qa: { path: rp, relPath: relPosix(specBase, rp), sha256: sha256File(rp), pass: reviewPasses(review), specVerdict: review.specVerdict ?? null, qualityVerdict: review.qualityVerdict ?? null, reviewType: review.reviewType ?? null, reviewedFiles: Array.isArray(review.reviewedFiles) ? review.reviewedFiles : [], source: 'marker', review } }
  }
  const hit = findStageReview(specBase, 'execute', changeName)
  if (!hit) return fail('missing', ['parent_qa_review_missing'])
  return { state: 'ok', reasons: [], qa: { path: hit.path, relPath: hit.relPath, sha256: hit.sha256, pass: hit.pass, specVerdict: hit.specVerdict, qualityVerdict: hit.qualityVerdict, reviewType: hit.review?.reviewType ?? null, reviewedFiles: Array.isArray(hit.review?.reviewedFiles) ? hit.review.reviewedFiles : [], source: 'scan', review: hit.review } }
}

const normRef = (p) => { const s = String(p || '').replace(/\\/g, '/'); return process.platform === 'win32' ? s.toLowerCase() : s }

/**
 * 以当前有效登记核对 joint.current（纯同步只读）：当前 QA 非 pass → parent_qa_not_pass；登记路径 ≠ joint.parentQaRef → parent_qa_superseded
 * （存在更新登记，旧联合结论失效须重验——即使新登记亦 pass）；同路径 SHA ≠ joint.parentQaSha256 → parent_qa_evidence_replaced；
 * 登记缺失/无效/丢失/损坏 → parent_qa_review_missing / parent_qa_registration_invalid|_lost / parent_qa_corrupted。全部命中项一并列出。
 */
export function verifyParentQaCurrent(specBase, parentId, jointCurrent) {
  const cur = resolveCurrentExecuteQa(specBase, parentId)
  if (cur.state !== 'ok') return [...cur.reasons]
  const reasons = []
  const qa = cur.qa
  if (!qa.pass) reasons.push(`parent_qa_not_pass:spec=${qa.specVerdict}/quality=${qa.qualityVerdict}`)
  const ref = jointCurrent?.parentQaRef
  const sha = jointCurrent?.parentQaSha256
  if (typeof ref !== 'string' || !ref) reasons.push('parent_qa_missing')
  else if (normRef(ref) !== normRef(qa.relPath)) reasons.push(`parent_qa_superseded:${qa.relPath}`)
  else if (sha !== qa.sha256) reasons.push(`parent_qa_evidence_replaced:${qa.relPath}`)
  return reasons
}

function reviewPasses(review) {
  if (!review || typeof review !== 'object') return false
  if (review.specVerdict || review.qualityVerdict) {
    const sv = review.specVerdict === 'pass'
    const qv = review.qualityVerdict === undefined ? true : review.qualityVerdict === 'pass'
    return sv && qv
  }
  return review.verdict === 'pass'
}

// flow done 已登记的完整子步集（轻量收口链 artifacts→contract→acceptance→ledger→patch→review→probes→distill→archive→events）：
// 「全 done」须核心子步全部在场且为 done——中途失败/升厚未完成的 flow-state 只记录已完成子步，缺席键不得视作 done（E2E-5 实证）
const FLOW_CORE_SUBSTEPS = ['artifacts', 'contract', 'acceptance', 'ledger', 'patch', 'review', 'probes', 'distill', 'archive', 'events']

const SUBSTEP_KEYS_MANIFEST = ['artifacts', 'contract', 'ledger', 'acceptance', 'patch', 'risk-recheck', 'review', 'probes', 'distill', 'archive', 'events']
// 归档后生命周期子步（旧锚签发早于这两步落盘；anchor 缺席时现值 done 合法，其余键不豁免）
const POST_ANCHOR_SUBSTEPS = new Set(['archive', 'events'])

function lighterSubstepsAllDone(flowState) {
  if (!flowState) return false
  const sub = flowState.substeps
  if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
    const vals = Object.values(sub)
    if (vals.length === 0) return false
    if (!vals.every((v) => v === 'done')) return false
    return FLOW_CORE_SUBSTEPS.every((k) => sub[k] === 'done')
  }
  return false
}

export const ROUND_ID_RE = /^r([1-9]\d*)-[a-f0-9]{8}$/ // 不接受前导零（r01-… 与 roundSeq 数值化后撞车）

/**
 * phase×形态 感知的续跑/协调命令单源（2026-12-30-master-status-consistency / D-004@v1）：
 * master-cli 的 resumeCommand 与 next 子包推荐命令同源消费。dir_missing（未派发）/unknown/终态 → null。
 */
export function childPhaseAction(child) {
  const dir = child && child.dir ? String(child.dir) : ''
  const phase = child && child.phase ? String(child.phase) : ''
  if (!dir || !phase) return null
  const run = (stage) => ({ argv: ['run', stage, '--change', dir], display: `sillyspec run ${stage} --change ${dir}` })
  if (phase === 'brainstorming') return run('brainstorm')
  if (phase === 'planning') return run('plan')
  if (phase === 'plan_completed' || phase === 'executing') return run('execute')
  if (phase === 'flow_in_progress') return { argv: ['flow', 'start', '--change', dir], display: `sillyspec flow start --change ${dir}` }
  if (phase === 'skeleton_pending') {
    if (child.phaseReason === 'dir_missing') return null
    return run('brainstorm')
  }
  return null
}

/**
 * 子包归属身份独立核验（task-10 / D-010@v1，纯同步只读）：ownership 不自证——以当前规范化项目身份、
 * 父包 active 清单条目（id/dir）与目录位置为独立依据逐字段比对；活动与归档目录并存不拼接证据。
 * @returns {{ ok: boolean, conflicts: string[] }}
 */
export function verifyChildOwnershipIdentity(specBase, child, own, { project = null, parentId = null, active = null, activeExists = false, archivedExists = false } = {}) {
  const conflicts = []
  const dir = String(child?.dir ?? '')
  // 未启动形态身份豁免（2026-12-30-master-status-consistency）：目录缺失 ∧ 无轮次记录时，
  // identity_conflict:dir_missing 与 identity_conflict:ownership_unavailable 是同一事实的重复噪声
  // （无目录即无归属文件），一并不再推送、返回 ok:true。有轮次记录而目录缺失仍保留双冲突码（fail-closed）；
  // 该形态交付类门禁仍被 isChildBrainstormIncomplete 骨架门恒拦（brainstorm 无 completed），不会误放行。
  const rec0 = own && own.record ? own.record : null
  const hasRoundRecord = rec0 ? (Boolean(rec0.roundState) || Boolean(rec0.deliveryRoundId)) : false
  if (!activeExists && !archivedExists && !hasRoundRecord) return { ok: true, conflicts: [] }
  // 目录位置判定独立于归属文件是否可读（活动/归档并存、目录缺失都要如实列出，不被归属缺位掩盖）
  if (activeExists && archivedExists) conflicts.push('identity_conflict:dir_duplicated')
  if (!activeExists && !archivedExists) conflicts.push('identity_conflict:dir_missing')
  if (!own || !own.exists || !own.record) {
    conflicts.unshift('identity_conflict:ownership_unavailable')
    return { ok: false, conflicts }
  }
  const rec = own.record
  if (!project) conflicts.push('identity_conflict:project_unresolved')
  else if (rec.project !== project) conflicts.push('identity_conflict:project')
  if (!parentId || rec.parentId !== parentId) conflicts.push('identity_conflict:parentId')
  if (String(child?.id ?? '') === '' || rec.childId !== String(child.id)) conflicts.push('identity_conflict:childId')
  const activeRev = active?.revision
  if (!Number.isInteger(activeRev)) conflicts.push('identity_conflict:active_unavailable')
  else if (!Number.isInteger(rec.publishedRevision) || rec.publishedRevision < 1 || rec.publishedRevision > activeRev) conflicts.push('identity_conflict:publishedRevision')
  if (rec.roundState === 'delivered') {
    const m = ROUND_ID_RE.exec(String(rec.deliveryRoundId ?? ''))
    if (!m) conflicts.push('identity_conflict:deliveryRoundId')
    else if (Number(m[1]) !== rec.roundSeq || !Number.isInteger(rec.roundSeq) || rec.roundSeq < 1) conflicts.push('identity_conflict:roundSeq')
  }
  if (dir && rec.childId && active && Array.isArray(active.children)) {
    const entry = active.children.find((c) => String(c.id) === rec.childId)
    if (!entry) conflicts.push('identity_conflict:not_in_active')
    else if (String(entry.dir) !== dir) conflicts.push('identity_conflict:dir')
  }
  return { ok: conflicts.length === 0, conflicts }
}

/** 归档留档的 execute QA 副本（完整子包归档时由归档守卫从 .runtime/stage-reviews 复制进变更目录，随目录留存）。 */
const PRESERVED_QA_FILE = 'execute-qa-review.json'

function readPreservedQa(specBase, baseDir) {
  if (!baseDir) return null
  const p = join(baseDir, PRESERVED_QA_FILE)
  if (!existsSync(p)) return null
  let review
  try { review = JSON.parse(readFileSync(p, 'utf8')) } catch { return null }
  if (!review || typeof review !== 'object') return null
  const pass = reviewPasses(review)
  return { path: p, relPath: relPosix(specBase, p), sha256: sha256File(p), pass, specVerdict: review.specVerdict ?? null, qualityVerdict: review.qualityVerdict ?? null, preserved: true }
}

/** 归档留档 QA 副本路径（供归档守卫复制与证据路径回退共用）。 */
export function preservedQaPathFor(childDir) { return join(childDir, PRESERVED_QA_FILE) }

/**
 * micro 极简变更子包归档态判定（2026-12-21-micro-spec-core）：归档目录 flow-state mode: micro
 * → 子包交付证据按 micro 形态（tasks.md + close-receipt.md + change-patch；无三件规格文档）。
 */
export function isMicroChildArchiveDir(dir) {
  try {
    const st = readFlowState(dir)
    return Boolean(st && st.mode === 'micro')
  } catch { return false }
}

/** 跨仓子包「真实 specBase」解析（2026-12-29 r14 / D-001@v1）：master-repos.json childRepos[childId] 含非 main 仓 key
 *  → 仓根 = repoRoots[repoKey]（父 specBase local.yaml repos 注册）→ <repoRoot>/.sillyspec。
 *  无跨仓上下文 / 非跨仓 → crossRepo=null、effectiveSpecBase=父 specBase（旧行为零变化）。 */
function resolveChildSpecBase({ specBase, childId, repoRoots = null, childRepos = null } = {}) {
  if (!childRepos || typeof childRepos !== 'object' || !Array.isArray(childRepos[childId])) return { crossRepo: null, effectiveSpecBase: specBase }
  const otherKey = childRepos[childId].find((k) => typeof k === 'string' && k && k !== 'main') || null
  if (!otherKey) return { crossRepo: null, effectiveSpecBase: specBase }
  const repoRoot = repoRoots && typeof repoRoots === 'object' ? (repoRoots[otherKey] || null) : null
  const crossRepoSpecBase = repoRoot ? join(repoRoot, '.sillyspec') : null
  const available = Boolean(crossRepoSpecBase && isDir(crossRepoSpecBase))
  return { crossRepo: { repo: otherKey, specBase: crossRepoSpecBase, available }, effectiveSpecBase: available ? crossRepoSpecBase : specBase }
}

/** 跨仓聚合默认上下文（inspectChildren ctx 缺省时自加载，2026-12-29 r14 / D-001@v1）：repoRoots 读 specBase/local.yaml
 *  的 repos:；childRepos 读父包目录 master-repos.json。读失败 → null（回退旧行为，不抛）。 */
function loadChildAggregationContext({ specBase, parentId }) {
  let repoRoots = null
  try {
    const reg = parseRepoRegistry(readFileSync(join(specBase, 'local.yaml'), 'utf8'))
    if (reg && typeof reg.forEach === 'function') {
      const roots = { main: dirname(specBase) }
      for (const [key, p] of reg.entries()) {
        if (!key || typeof p !== 'string' || !p) continue
        roots[key] = isAbsolute(p) ? resolve(p) : resolve(dirname(specBase), p)
      }
      repoRoots = roots
    }
  } catch { repoRoots = null }
  let childRepos = null
  try {
    const parentDir = resolveParentDir(specBase, parentId, { allowArchivedParent: true }).dir
    const rf = readMasterReposFile(parentDir)
    if (rf && rf.valid && rf.data && typeof rf.data === 'object' && rf.data.childRepos && typeof rf.data.childRepos === 'object') childRepos = rf.data.childRepos
  } catch { childRepos = null }
  return { repoRoots, childRepos }
}

function inspectChild(specBase, child, { project = null, parentId = null, active = null, repoRoots = null, childRepos = null } = {}) {
  const dir = String(child.dir)
  const childId = String(child.id)
  // 跨仓子包：变更面读子仓真实 specBase（D-001@v1）；父 specBase 仍保留 ownership/identity。
  const { crossRepo, effectiveSpecBase } = resolveChildSpecBase({ specBase, childId, repoRoots, childRepos })
  const activeDir = join(effectiveSpecBase, 'changes', dir)
  const archivedDir = join(effectiveSpecBase, 'changes', 'archive', dir)
  const activeExists = isDir(activeDir)
  const archivedExists = isDir(archivedDir)
  // 活动与归档目录并存 → 不拼接证据（task-10 / D-010@v1）：证据只取活动目录，缺件即冲突，不回落归档目录
  const baseDir = activeExists ? activeDir : (archivedExists ? archivedDir : null)
  const flowState = baseDir ? readFlowState(baseDir) : null
  const progressFact = readProgressFacts(effectiveSpecBase, dir)
  const progress = progressFact.status === 'ok' ? progressFact : null
  const scaffoldPresent = baseDir ? isManagedSkeletonScaffold(baseDir) : false
  const tasks = readTasksFacts(baseDir)
  // ownership 读父 specBase 子包目录（跨仓时父骨架持 master-ownership.json；非跨仓 ownBaseDir=baseDir 原样）
  let ownBaseDir = baseDir
  if (crossRepo) {
    const parentActive = join(specBase, 'changes', dir)
    const parentArchived = join(specBase, 'changes', 'archive', dir)
    ownBaseDir = isDir(parentActive) ? parentActive : (isDir(parentArchived) ? parentArchived : null)
  }
  // Wave 9 / D-017@v1：活动/归档目录均缺失（目录缺失子包）时不得对 null 调 path.join 抛错——fail-closed 仍按缺归属处理
  const own = ownBaseDir ? readOwnershipFrom(ownBaseDir) : { exists: false, record: null, reason: 'missing' }
  const ownership = own.record
  const ownershipIssue = own.exists && !own.record ? `master-ownership.json 损坏（${own.reason}）` : (!own.exists ? '缺 master-ownership.json' : null)
  // execute QA：活动子包以当前有效登记为准（Wave 7 对抗审查 P2-E：与终写守卫同源——marker 回拨/指向他人评审/类型错误在入口即不计 pass，
  // 登记缺失才算「缺评审」）；已归档子包的 runtime 取证随归档回收，改读归档目录内留档副本 execute-qa-review.json（task-12）
  let runtimeQa = null
  if (activeExists) {
    const curQa = resolveCurrentExecuteQa(effectiveSpecBase, dir)
    if (curQa.state === 'ok') runtimeQa = { path: curQa.qa.path, relPath: curQa.qa.relPath, sha256: curQa.qa.sha256, pass: curQa.qa.pass, specVerdict: curQa.qa.specVerdict, qualityVerdict: curQa.qa.qualityVerdict }
    else if (curQa.state !== 'missing') runtimeQa = { path: null, relPath: `.runtime/state/current-stage-review-run-id-execute-${dir}`, sha256: '0'.repeat(64), pass: false, specVerdict: null, qualityVerdict: null, registrationState: curQa.state, registrationReasons: curQa.reasons }
  }
  const preservedQa = (!activeExists && archivedExists) ? readPreservedQa(effectiveSpecBase, archivedDir) : null
  const qaReview = runtimeQa || preservedQa
  const rState0 = ownership?.roundState ?? null
  const dbExecuteCompleted = Boolean(progress && Array.isArray(progress.stages) && progress.stages.some((s) => s.stage === 'execute' && s.status === 'completed'))
  // 已归档完整子包：进度库行已随归档注销——execute 完成事实由 CLI 签发的 delivered 轮次（仅经 execute --done 完成门签发）+ 留档 QA 推定
  const archivedExecuteCompleted = Boolean(!progress && archivedExists && !activeExists && rState0 === 'delivered' && ownership?.deliveryRoundId && preservedQa?.pass)
  const executeCompleted = dbExecuteCompleted || archivedExecuteCompleted
  // run 路径事实须为「已启动」的 plan/execute 阶段记录（status 非 pending——进度库对所有阶段都预置 pending 行，不算启动）
  const runPathStarted = Boolean(progress && Array.isArray(progress.stages) && progress.stages.some((s) => (s.stage === 'plan' || s.stage === 'execute') && typeof s.status === 'string' && s.status !== 'pending'))
  const substepsDone = lighterSubstepsAllDone(flowState)
  // lane 按真实完成路径判定（task-11 / D-011@v1）：flow-state 子步全 done → flow 路径完成（tier 无关）；
  // 否则 run 路径事实（execute completed / QA / 进度库已有 plan|execute 阶段）→ full；flow-state 在场未完成 → flow 进行中
  let lane = 'undecided'
  let laneReason = 'undecided'
  if (flowState && substepsDone) { lane = 'lightweight'; laneReason = 'flow_completed' }
  else if (executeCompleted || qaReview || runPathStarted) { lane = 'full'; laneReason = 'run_path' }
  else if (flowState) { lane = 'lightweight'; laneReason = 'flow_in_progress' }
  const blockers = []
  if (crossRepo && !crossRepo.available) blockers.push(`cross_repo_specbase_unavailable:${crossRepo.repo}:${crossRepo.specBase || 'repo_unregistered'}`)
  if (ownershipIssue) blockers.push(ownershipIssue)
  const identity = verifyChildOwnershipIdentity(specBase, child, own, { project, parentId, active, activeExists, archivedExists })
  for (const c of identity.conflicts) blockers.push(c)
  const rState = ownership?.roundState ?? null
  const deliveryRoundId = ownership?.deliveryRoundId ?? null
  // 跨仓子包交付判据（2026-12-29 r14 / D-002@v1）：父 ownership 非终态 + 子仓真实 specBase 证据齐备
  // （与既有 lightweight/full 证据同源）；roundState/deliveryRoundId 仍读父 ownership 原样透出（不改写）。
  const crossRepoDeliverable = Boolean(crossRepo && crossRepo.available && identity.ok && rState !== 'cancelled' && rState !== 'invalidated')
  let delivered = false
  const closePatchOk = archivedExists && !activeExists && existsSync(join(archivedDir, 'close-receipt.md')) && existsSync(join(archivedDir, 'change-patch.json'))
  // micro 极简变更子包证据（2026-12-21-micro-spec-core）：接受 micro 形态——归档件 flow-state mode: micro
  // 时证据 = tasks.md + close-receipt.md（+ flow-state / change-patch），无三件规格文档。
  const isMicroChild = archivedExists && isMicroChildArchiveDir(archivedDir)
  if (lane === 'lightweight') {
    if (!archivedExists) blockers.push('轻量子包滞留 changes/ 未归档，尚不可计入交付')
    if (!closePatchOk) blockers.push('轻量子包缺 close-receipt.md 或 change-patch.json')
    if (isMicroChild && archivedExists && !existsSync(join(archivedDir, 'tasks.md'))) blockers.push('micro 子包缺 tasks.md（唯一工作文档）')
    if (!substepsDone) {
      const pending = flowState?.substeps && typeof flowState.substeps === 'object' ? Object.entries(flowState.substeps).filter(([, v]) => v !== 'done').map(([k]) => k) : []
      blockers.push(`轻量子包 flow-state 子步未全部 done${pending.length ? `（未齐：${pending.join('、')}）` : ''}`)
    }
    // 2026-12-30 D-021@v1（P0-1）防手改锚：CLI 归档时签发 archive-manifest.json；manifest 在场时校验
    // flow-state 现值与签发锚一致——手工 sed 翻转 substeps/risk 字段（ctl-master L829 实证）会因 sha
    // 不一致判未交付。manifest 缺失（legacy 归档/签发失败）保持既有口径，不追加阻断。
    let manifestOk = true
    const manifestPath = join(archivedDir, 'archive-manifest.json')
    if (archivedExists && existsSync(manifestPath)) {
      try {
        const mf = JSON.parse(readFileSync(manifestPath, 'utf8'))
        // 2026-12-30 D-021@v1 语义级校验（复测修正）：归档链 distill/events 子步在锚签发后仍会写
        // flow-state（updatedAt 漂移）——全文 sha 比较会误伤合法归档，改比语义字段（substeps +
        // risk_recheck.status）：手改 substeps/risk 字段（ctl-master L829 sed 形态）仍被检出。
        let cur = null
        try { cur = yaml.load(readFileSync(join(archivedDir, 'flow-state.yaml'), 'utf8')) } catch { cur = null }
        const curSub = cur && typeof cur.substeps === 'object' && cur.substeps ? cur.substeps : {}
        const curRisk = cur && cur.risk_recheck && typeof cur.risk_recheck === 'object' ? (cur.risk_recheck.status ?? null) : null
        const anchorSub = mf.substeps && typeof mf.substeps === 'object' ? mf.substeps : {}
        // 2027-01-01-master-child-delivered-gaps：archive-manifest 在 archive/events 子步落盘前签发（旧锚/断点续形态），
        // 两键在 anchor 缺席属合法后置生命周期（现值 done 或不后来者不判不一致）；其余键（review 等）与锚已有键值仍严格比对。
        const subMismatch = SUBSTEP_KEYS_MANIFEST.some((k) => {
          const a = anchorSub[k] ?? null
          const c = curSub[k] ?? null
          if (a === null && POST_ANCHOR_SUBSTEPS.has(k)) return !(c === null || c === 'done')
          return c !== a
        })
        const riskMismatch = (curRisk ?? null) !== (mf.risk_recheck_status ?? null)
        if (subMismatch || riskMismatch) {
          manifestOk = false
          blockers.push('归档 flow-state 与 archive-manifest.json 签发锚不一致（substeps/risk_recheck 语义字段在归档后被改动——D-021@v1 防手改锚，不得以手改翻转交付判定）')
        } else if (mf.escalated_from_micro && mf.risk_recheck_status !== 'done') {
          manifestOk = false
          blockers.push(`归档锚记录升档风险复核未完成（risk_recheck_status=${mf.risk_recheck_status}）——半残归档不计交付（D-021@v1）`)
        }
      } catch {
        manifestOk = false
        blockers.push('archive-manifest.json 解析失败——按锚不一致处理（D-021@v1）')
      }
    }
    delivered = Boolean(identity.ok && rState === 'delivered' && deliveryRoundId && archivedExists && closePatchOk && substepsDone && manifestOk)
      || Boolean(crossRepoDeliverable && archivedExists && closePatchOk && substepsDone && manifestOk)
  } else if (lane === 'full') {
    if (!executeCompleted) blockers.push('完整子包 execute 阶段未 completed')
    if (!qaReview) blockers.push('缺 execute QA review.json')
    else if (qaReview.registrationState) blockers.push(`execute QA 当前登记无效（${(qaReview.registrationReasons || []).join('、')}）`)
    else if (!qaReview.pass) blockers.push(`execute QA review 未 pass（spec=${qaReview.specVerdict} quality=${qaReview.qualityVerdict}）`)
    delivered = Boolean(identity.ok && rState === 'delivered' && deliveryRoundId && executeCompleted && qaReview?.pass)
      || Boolean(crossRepoDeliverable && executeCompleted && qaReview?.pass)
  } else {
    // phase 未定前的占位文案：classifyChildPhase 计算后按 phase 细分替换（skeleton 保留原文案）
    blockers.push('__undecided_placeholder__')
  }
  const evidenceRefs = []
  const addEv = (abs) => {
    if (!abs || !existsSync(abs)) return
    const rel = relPosix(effectiveSpecBase, abs)
    if (!evidenceRefs.some((e) => e.path === rel)) evidenceRefs.push({ path: rel, sha256: sha256File(abs) })
  }
  if (lane === 'lightweight' && archivedExists && !activeExists) {
    const _evFiles = isMicroChild ? ['flow-state.yaml', 'tasks.md', 'close-receipt.md', 'change-patch.json'] : ['flow-state.yaml', 'close-receipt.md', 'change-patch.json', 'requirements.md', 'design.md']
    for (const f of _evFiles) addEv(join(archivedDir, f))
  } else if (lane === 'full') {
    const d = activeExists ? activeDir : archivedDir
    for (const f of ['plan.md', 'design.md', 'requirements.md', 'tasks.md']) addEv(join(d, f))
    if (qaReview) addEv(qaReview.path)
  }
  // phase 判定单源（D-004@v1）：三面（master status / next / handoff）同源消费
  const phaseInfo = classifyChildPhase({
    activeExists, archivedExists,
    roundState: rState, deliveryRoundId,
    delivered, flowStatePresent: Boolean(flowState),
    progress, progressStatus: progressFact.status, progressError: progressFact.error ?? null,
    scaffold: scaffoldPresent, crossRepo,
  })
  if (lane === 'undecided') {
    const idx = blockers.indexOf('__undecided_placeholder__')
    if (idx >= 0) blockers[idx] = undecidedBlockerText(phaseInfo)
  }
  return {
    childId, dir, required: child.required !== false,
    phase: phaseInfo.phase, phaseReason: phaseInfo.phaseReason,
    responsibility: child.responsibility ?? null, acceptanceRefs: Array.isArray(child.acceptanceRefs) ? child.acceptanceRefs : [],
    activeDir, archivedDir, baseDir, activeExists, archivedExists,
    lane, laneReason, path: lane === 'full' ? 'run' : (flowState ? 'flow' : null),
    flowTier: flowState?.tier ?? null, upgradeReason: flowState?.upgrade_reason ?? null,
    governance: lane === 'full' ? 'run' : (flowState?.upgrade_reason ? 'auto_thickened' : (flowState ? 'flow' : null)),
    delivered, deliveryRoundId, roundSeq: ownership?.roundSeq ?? null, roundState: rState,
    publishedRevision: ownership?.publishedRevision ?? null,
    identityOk: identity.ok, identityConflicts: identity.conflicts,
    ownership, ownershipIssue, flowStatePresent: Boolean(flowState), substepsDone,
    executeCompleted, qaReview: qaReview ? { path: qaReview.relPath, sha256: qaReview.sha256, pass: qaReview.pass, specVerdict: qaReview.specVerdict, qualityVerdict: qaReview.qualityVerdict, ...(qaReview.registrationState ? { registrationState: qaReview.registrationState, registrationReasons: qaReview.registrationReasons } : {}) } : null,
    tasks, progress: progress ? { currentStage: progress.currentStage, stages: progress.stages } : null,
    evidenceRefs, blockers,
    crossRepo,
  }
}

function safeReadJoint(specBase, parentDir, parentId) {
  const p = join(parentDir, 'joint-acceptance.json')
  if (!existsSync(p)) return { exists: false, current: null, history: [], corrupted: false, path: p }
  let j
  try { j = JSON.parse(readFileSync(p, 'utf8')) } catch { return { exists: true, current: null, history: [], corrupted: true, path: p } }
  if (!j || typeof j !== 'object' || Array.isArray(j) || j.schemaVersion !== 1) return { exists: true, current: null, history: [], corrupted: true, path: p }
  return { exists: true, current: j.current ?? null, history: Array.isArray(j.history) ? j.history : [], corrupted: false, path: p, raw: j }
}

/** 全部 active 子包真实进度/身份/证据派生（inspectMaster 与归档锁内重验共用，task-10 同源）。
 *  跨仓子包聚合上下文（repoRoots/childRepos）缺省时自加载（2026-12-29 r14 / D-001@v1），读失败回退旧行为。 */
export function inspectChildren(specBase, parentId, master, { project = null, repoRoots = null, childRepos = null } = {}) {
  const active = master?.active ?? null
  const children = []
  if (active && Array.isArray(active.children)) {
    if (!repoRoots || !childRepos) {
      const auto = loadChildAggregationContext({ specBase, parentId })
      if (!repoRoots) repoRoots = auto.repoRoots
      if (!childRepos) childRepos = auto.childRepos
    }
    for (const ch of active.children) children.push(inspectChild(specBase, ch, { project: project ?? master?.project ?? null, parentId, active, repoRoots, childRepos }))
  }
  return children
}

/** orphan 归属检测（task-10 / D-010@v1）：指向本父包却不在 active 清单的归属凭据（活动或归档）。 */
export function collectRelationConflicts(specBase, parentId, active) {
  const relationConflicts = []
  if (!active) return relationConflicts
  try {
    for (const k of findChildOwnershipForParent(specBase, parentId)) {
      const listed = active.children.some((c) => String(c.dir) === k.dir)
      if (!listed) relationConflicts.push(`orphan_child_ownership:${k.archived ? 'archive/' : ''}${k.dir}${k.state !== 'ok' ? `（${k.state}）` : ''}`)
    }
  } catch (e) {
    relationConflicts.push(`relation_scan_failed:${(e && e.code) || e}`)
  }
  return relationConflicts
}

/**
 * 纯同步只读汇总：master 状态 + 全部子包真实进度/证据/轮次 + 当前联合结论（不写盘、不静态导入 progress 层）。
 * @returns Summary
 */
export function inspectMaster(parentId, revision = null, ctx = {}) {
  const specBase = ctxSpecBase(ctx)
  // 父包目录：显式 ctx.changeDir > 活动 changes/<parentId>/ > 已归档 changes/archive/<parentId>/（子包后归档场景，对抗审查 P1-B）
  const changeDir = ctx.changeDir || resolveParentDir(specBase, parentId, { allowArchivedParent: true }).dir
  let master = null
  let readError = null
  try { master = readMaster({ specBase, parentId, allowArchivedParent: true }) } catch (e) { readError = e }
  let defect
  try { defect = classifyDefect({ specBase, parentId, project: ctx.project ?? null, changeDir, allowArchivedParent: true }) } catch (e) { defect = { code: 'corrupted', message: e.message, issues: [e.message] } }
  if (readError) defect = { code: 'corrupted', message: readError.message, issues: [readError.message], state: readError.defectState === 'unreadable' ? 'unreadable' : 'corrupted' }
  // 父包清单与回执双灭失 / 仅有回执 / 仅有联验记录 的分类已由 classifyDefect 经唯一识别源
  // master-manifest.js:identifyManagedRelation 派生（含活动与已归档子包归属证据，task-09 / D-009@v1）；此处不再内联扫描。
  const active = master?.active ?? null
  const pending = master?.pending ?? null
  const children = inspectChildren(specBase, parentId, master, { project: ctx.project ?? master?.project ?? null, repoRoots: ctx.repoRoots ?? null, childRepos: ctx.childRepos ?? null })
  // orphan 检测（task-10 / D-010@v1）：指向本父包却不在 active 清单的归属凭据（活动或归档）——不得计入交付、不得联验/归档
  const relationConflicts = collectRelationConflicts(specBase, parentId, active)
  const joint = safeReadJoint(specBase, changeDir, parentId)
  // Wave 7 / D-013@v1：父包当前有效 execute QA 登记与 joint.current 的登记核验结论随 summary 下发（checkAdmission 父级动作同判）
  const parentQa = resolveCurrentExecuteQa(specBase, parentId)
  const jointQaReasons = joint.current ? verifyParentQaCurrent(specBase, parentId, joint.current) : []
  return {
    parentId, specBase, changeDir,
    requestedRevision: revision,
    project: master?.project ?? ctx.project ?? null,
    master, defect,
    active, activeRevision: active?.revision ?? 0, pending,
    intent: master?.intent ?? null,
    children, relationConflicts,
    requiredChildren: children.filter((c) => c.required),
    // Wave 8 / D-016@v1：依赖阶段诊断（缺失/非法值按全阶段保守生效）随 summary 下发，next/展示与准入同源
    dependencyDiagnostics: dependencyDiagnosticsOf(active),
    joint, parentQa, jointQaReasons,
    jointCurrentValid: Boolean(joint.current && active && joint.current.revision === active.revision && joint.current.digest === active.digest),
  }
}

function childOwnerOfNode(manifest, nodeId) {
  const id = String(nodeId ?? '')
  if (!id) return null
  const childIds = new Set((manifest?.children || []).map((c) => String(c.id)))
  if (childIds.has(id)) return id
  const item = (manifest?.items || []).find((i) => String(i.id) === id)
  return item && item.targetChildId ? String(item.targetChildId) : null
}

/** 子包动作隐含的有效阶段（调用方漏传 ctx.phase 时推导；推导不出 → null = 全阶段 fail-closed）。 */
const ACTION_IMPLIED_STAGE = Object.freeze({ 'child-deliver': 'execute', 'child-archive': 'archive', 'child-start': 'plan' })

function effectiveStageOf(action, ctx) {
  if (ctx && ctx.phase) return String(ctx.phase)
  return ACTION_IMPLIED_STAGE[String(action)] ?? null
}

/**
 * Wave 9 / D-017@v1：受管骨架子包（未完成 brainstorm）判定唯一来源。
 * 未交付、无 flow-state（合法轻量收编保留）且进度库 brainstorm 阶段非 completed（无进度行亦为 true）。
 * 消费：checkAdmission（child-step@plan / child-deliver@execute / child-archive@archive）、next 与 run 入口同源。
 */
export function isChildBrainstormIncomplete(child) {
  if (!child || child.delivered) return false
  // 已签发 delivered 轮次（合法格式 + 归属身份未冲突）不属骨架（C-E11 手工签发轮次夹具兼容）
  if (child.roundState === 'delivered' && typeof child.deliveryRoundId === 'string' && /^r\d+-[0-9a-f]{8}$/.test(child.deliveryRoundId) && child.identityOk !== false) return false
  if (child.flowStatePresent) return false
  const sts = child.progress && Array.isArray(child.progress.stages) ? child.progress.stages : []
  const bs = sts.find((s) => s && s.stage === 'brainstorm')
  return !(bs && bs.status === 'completed')
}

/**
 * Wave 9 / D-017@v1：扫描活跃父包 master.json active.children，判断目录是否被列为其受管子包（只读）。
 * 用于 ownership 缺失/损坏时仍识别「受管子包」身份（fail-closed，不因缺归属文件误当普通变更）。
 */
/** 受管骨架特征（变更目录 design.md 含 CLI 生成标记）——ownership 缺失且父包不可读时用于 fail-closed 识别，避免误当普通变更。 */
export function isManagedSkeletonScaffold(changeDir) {
  try {
    const p = join(changeDir, 'design.md')
    if (!existsSync(p)) return false
    const t = readFileSync(p, 'utf8').slice(0, 4000)
    return /generated_by:\s*sillyspec-master-apply/.test(t) || /<!--SKELETON:TODO/.test(t)
  } catch { return false }
}

export function findActiveParentChildEntry(specBase, childDirName) {
  const changesRoot = join(specBase, 'changes')
  if (!existsSync(changesRoot)) return null
  let entries = []
  try { entries = readdirSync(changesRoot, { withFileTypes: true }) } catch { return null }
  for (const e of entries) {
    if (!e.isDirectory() || e.name === 'archive') continue
    const mp = join(changesRoot, e.name, 'master.json')
    if (!existsSync(mp)) continue
    try {
      const m = JSON.parse(readFileSync(mp, 'utf8'))
      const ch = (Array.isArray(m && m.active && m.active.children) ? m.active.children : []).find((c) => String(c && c.dir) === String(childDirName))
      if (ch) return { parentId: e.name, childId: String(ch.id ?? '') }
    } catch { /* skip corrupt parent */ }
  }
  return null
}

/** 依赖阶段诊断（随 inspectMaster 下发，供 next/展示同源）：缺失与非法值按全阶段保守生效并留码；上游不可归属到子包（父包自身交付项）留 dependency_owner_unresolved（无交付判定源，不静默）。 */
function dependencyDiagnosticsOf(active) {
  const out = []
  for (const d of active?.dependencies || []) {
    const r = resolveDependencyPhase(d?.phase)
    if (r.kind === 'all') out.push({ from: String(d?.from ?? ''), to: String(d?.to ?? ''), phase: d?.phase ?? null, kind: 'all', reason: r.reason, raw: r.raw ?? null, code: r.reason === 'missing' ? 'dependency_phase_missing' : `dependency_phase_unknown:${r.raw}` })
    if (!childOwnerOfNode(active, d?.from)) out.push({ from: String(d?.from ?? ''), to: String(d?.to ?? ''), phase: d?.phase ?? null, kind: 'owner_unresolved', reason: 'from_not_child_owned', raw: null, code: `dependency_owner_unresolved:${String(d?.from ?? '')}` })
  }
  return out
}

/**
 * 依赖阶段匹配（Wave 8 / D-016@v1）：唯一来源 delivery-canonical.js:dependencyAppliesToStage——合法阶段精确匹配；
 * 缺失（历史清单）与非法值（如 build）按全阶段保守生效；调用方漏传阶段亦全阶段（fail-closed）。
 * 原 phaseMatches 的 `action.includes(phase)` 字符串匹配已退役（build 永不匹配即静默失效、step/child 碰撞误拦/漏拦）。
 */

/**
 * 纯同步只读准入判定（普通完成/恢复/旁路/查询共用）。同步消费 readBoundaryFreezeState；
 * 账本损坏抛 boundary_file_corrupted（fail-closed，不吞）。
 * actions: child-step / child-start / child-deliver / parent-execute / parent-close / accept-joint / archive / apply-resume
 */
export function checkAdmission(summary, action, ctx = {}) {
  const reasons = []
  const nextParts = []
  const specBase = summary?.specBase || ctxSpecBase(ctx)
  if (!summary || typeof summary !== 'object') {
    return { allowed: false, reasons: ['summary_missing'], next: '无法读取父包关联概况——fail-closed 阻断', freeze: null }
  }
  const act = String(action || '')
  const defectCode = summary.defect?.code || 'not_found'
  const managed = Boolean(summary.master) || defectCode !== 'not_found'
  // 局部冻结（纯同步无锁只读；损坏直接抛 boundary_file_corrupted）
  let freezeDir = ctx.changeDir || null
  if (!freezeDir) {
    if (/^(parent|accept|archive)/.test(act) || act === 'parent-execute' || act === 'parent-close') freezeDir = summary.changeDir || join(specBase, 'changes', summary.parentId)
    else if (ctx.childDir) freezeDir = join(specBase, 'changes', ctx.childDir)
  }
  const freeze = freezeDir ? readBoundaryFreezeState(freezeDir) : { present: false, hasPendingReassessment: false, affectedChildIds: [] }
  if (managed) {
    if (['corrupted', 'root_mismatch', 'version_regression', 'approval_without_master', 'active_without_approval', 'digest_mismatch', 'parent_relation_lost', 'mixed_role'].includes(defectCode)) {
      reasons.push(`master_defect:${defectCode}`)
      nextParts.push(`父包关系账本异常（${defectCode}）：${summary.defect?.message || '需人工核实恢复'}——停止推进并保留现场`)
    } else if (defectCode === 'apply_interrupted' && act !== 'apply-resume') {
      reasons.push('apply_interrupted')
      nextParts.push('父包存在残留 apply intent：先按同版续建补缺后重试')
    }
  }
  const isParentClose = ['parent-close', 'archive'].includes(act)
  if (freeze.present) {
    if (freeze.hasPendingReassessment) {
      const target = ctx.childId || ctx.childDir || ctx.changeName || null
      const affected = Array.isArray(freeze.affectedChildIds) ? freeze.affectedChildIds : []
      if (/^(parent|accept|archive)/.test(act) || act === 'parent-execute' || act === 'parent-close') {
        reasons.push(`delivery_reassessment_pending:${freeze.targetRevision ?? '?'}`)
        nextParts.push(`父包交付范围复评待确认（r${freeze.targetRevision ?? '?'}）——先经 B 专属确认，禁止总体关闭/推进`)
      } else if (target && affected.includes(String(target))) {
        reasons.push(`delivery_freeze:${freeze.targetRevision ?? '?'}`)
        nextParts.push(`子包 ${target} 受待决复评冻结（affectedChildIds=${affected.join('、') || '无'}）——待确认后继续`)
      }
      // affectedChildIds 外的无关子包继续推进（仅冻结命中子包）
    }
    if (isParentClose && freeze.handoffStatus === 'pending_c_apply') {
      reasons.push('delivery_handoff_pending_c_apply')
      nextParts.push('父包修订仍待 C 应用（pending_c_apply）——先迁移/应用并核验')
    }
  }
  const active = summary.active
  const required = Array.isArray(summary.requiredChildren) ? summary.requiredChildren : (summary.children || []).filter((c) => c.required !== false)
  const parentLevel = isParentClose || act === 'parent-execute' || act === 'accept-joint'
  if (parentLevel && summary.pending) {
    reasons.push('pending_revision_unconfirmed')
    nextParts.push('存在已获批待应用的新修订 pending——先完成 C 增量应用再总体推进/联验')
  }
  // 子包归属身份冲突 / orphan 归属（task-10 / D-010@v1）：父级动作一律阻断并列明字段
  if (parentLevel) {
    for (const c of required) {
      if (c.identityOk === false) {
        reasons.push(`child_identity_conflict:${c.dir}`)
        nextParts.push(`子包 ${c.dir} 归属身份冲突（${(c.identityConflicts || []).map((x) => x.replace(/^identity_conflict:/, '')).join('、')}）——以当前项目身份/父 active 清单/目录位置独立核验失败，不计交付`)
      }
      if (c.roundState === 'cancelled') {
        reasons.push(`required_child_cancelled:${c.dir}`)
        nextParts.push(`必需子包 ${c.dir} 已取消（终态冻结）——须呈用户裁决（重提案或另立变更）`)
      }
    }
    for (const rc of summary.relationConflicts || []) {
      reasons.push(rc)
      nextParts.push(`${rc.replace(/^orphan_child_ownership:/, '归属凭据指向本父包却不在 active 清单：')}——疑似篡改/错位归属，阻断联验与关闭`)
    }
  }
  if (isParentClose) {
    if (!active) { reasons.push('master_not_active'); nextParts.push('父包尚未发布 active 清单，禁止联验/关闭') }
    else if (defectCode !== 'ok') { reasons.push(`master_defect:${defectCode}`); nextParts.push('父包清单状态非 ok，禁止联验/关闭') }
    const missing = required.filter((c) => !c.delivered && c.roundState !== 'cancelled')
    for (const c of missing) {
      reasons.push(`required_child_not_delivered:${c.dir}`)
      nextParts.push(`必需子包 ${c.dir} 未有效交付：${c.blockers.join('；') || '缺交付证据'}`)
    }
    if (act === 'parent-close' || act === 'archive') {
      if (!summary.jointCurrentValid) {
        reasons.push('joint_acceptance_stale')
        nextParts.push(`缺当前版本有效联合验收（active r${active?.revision ?? '?'}）——先以父包 run execute --done 重跑联合验收`)
      }
      // Wave 7 / D-013@v1：联验后追加新登记（pass/fail）/登记丢失/指向错误 → 旧联合结论失效（parent_qa_* 同源列入）
      for (const r of summary.jointQaReasons || []) { reasons.push(r); nextParts.push(`父包当前有效 QA 登记核验未通过（${r}）——旧联合结论失效，以当前登记重验后重跑父包 run execute --done`) }
    }
    // r6 D-028@v1：父包归档硬门（与归档入口/终写守卫/自愈/旁路 change-delete 同源 verifyDeliveriesDisposed）——
    // 存在受管集成交付事实且当前交付未处置（pending/unknown/waiver 失效）→ archive 阻断；parent-close（联验）仅提示不阻断（联验必须先于合入）
    try {
      const dd = verifyDeliveriesDisposed({ specBase, parentId: summary.parentId, parentDir: summary.changeDir || join(specBase, 'changes', summary.parentId), cwd: ctx.cwd || null })
      if (!dd.ok) {
        if (act === 'archive') {
          for (const r of dd.reasons) reasons.push(r)
          nextParts.push(`当前集成交付未处置（${dd.reasons.join('；')}）——先 sync-main + merge-to-main 合入默认分支，或经正式放弃审批 waive-delivery（审批文件须在父包目录内）后再归档`)
        } else {
          nextParts.push(`提示：当前集成交付未处置（${dd.reasons.join('；')}）——归档前须 sync-main + merge-to-main（或正式放弃审批 waive-delivery）`)
        }
      }
    } catch (e) {
      if (act === 'archive') reasons.push(`delivery_unknown:${summary.parentId}:${e && e.code ? e.code : 'verify_failed'}`)
      nextParts.push(`交付处置核验异常（${e && e.code ? e.code : e?.message}）——归档前请核实 master-branch.json 与仓可达性`)
    }
  } else if (act === 'parent-execute' || act === 'accept-joint') {
    if (!active) { reasons.push('master_not_active'); nextParts.push('父包尚未发布 active 清单') }
    else if (defectCode !== 'ok') { reasons.push(`master_defect:${defectCode}`); nextParts.push('父包清单状态非 ok') }
    const missing = required.filter((c) => !c.delivered && c.roundState !== 'cancelled')
    for (const c of missing) {
      reasons.push(`required_child_not_delivered:${c.dir}`)
      nextParts.push(`必需子包 ${c.dir} 未有效交付：${c.blockers.join('；') || '缺交付证据'}`)
    }
  } else if (act.startsWith('child')) {
    const targetKey = ctx.childId || ctx.childDir || ctx.changeName || null
    if (active && targetKey) {
      const child = (summary.children || []).find((c) => c.childId === String(targetKey) || c.dir === String(targetKey))
      if (!child) {
        // 归属指向父包却不在 active 清单（orphan/错位归属）——全部 child-* 动作（含 plan/execute 入口）fail-closed 阻断
        const orphan = (summary.relationConflicts || []).find((r) => r.includes(String(ctx.changeName || targetKey)))
        reasons.push(orphan || `child_not_in_active:${String(targetKey)}`)
        nextParts.push(`子包 ${String(targetKey)} 的归属指向父包 ${summary.parentId} 但不在其 active 清单（orphan/错位归属）——禁止${act === 'child-archive' ? '归档' : '推进'}，先核实父包关系账本`)
      }
      if (child) {
        const effStage = effectiveStageOf(act, ctx)
        // Wave 9 / D-017@v1：受管骨架子包（未完成 brainstorm）禁止直接进入 plan/execute/archive（同源判定；
        // child-start/flow 收编与 brainstorm 阶段不受限；flowStatePresent 轻量子包合法收编保留）。
        // 仅真实入口（runMasterAdmission / next / step-store / 完成门）传 ctx.enforceSkeletonGate:true；
        // 内部逻辑级调用保持原有语义以免影响既有依赖/冻结单测（新规则由真实入口与新增用例覆盖）。
        if (ctx && ctx.enforceSkeletonGate === true && ['child-step', 'child-deliver', 'child-archive'].includes(act) && ['plan', 'execute', 'archive'].includes(effStage) && isChildBrainstormIncomplete(child)) {
          reasons.push(`child_brainstorm_incomplete:${child.dir}`)
          nextParts.push(`子包 ${child.dir} 仍是受管骨架（尚未完成 brainstorm，进度库无 completed 的 brainstorm 阶段）——禁止直接进入 ${effStage}；请先运行 sillyspec run brainstorm --change ${child.dir}（若曾误入 plan 且该阶段无已完成步骤，该命令会自动回退误入阶段，无需手动 reset）`)
        }
        // 受管子包归档入口前置核验（对抗审查 P2-1）：须已签发有效 delivered 轮次，避免实测门/决策蒸馏在终写守卫前产生副作用
        if (act === 'child-archive' && (child.roundState !== 'delivered' || !child.deliveryRoundId || child.identityOk === false)) {
          reasons.push(`child_round_not_delivered:${child.dir}`)
          nextParts.push(`子包 ${child.dir} 尚未签发有效 deliveryRoundId（roundState=${child.roundState ?? '无'}）或归属身份冲突——禁止归档，先经 execute --done / flow done 正式交付`)
        }
        // 对抗审查 P2-3/P2-4：完整（run 路径）子包归档须当前有效 QA 在场且 pass（与 inspectChild 同源：marker 指向丢失目录/被改写或新登记 fail
        // 即 qaReview 缺席或非 pass）——不得归档封存失真留档；轻量子包滞留归档由终写守卫按 flow 证据核验，不在此拦
        if (act === 'child-archive' && child.lane === 'full' && (!child.qaReview || !child.qaReview.pass)) {
          reasons.push(`child_round_not_delivered:${child.dir}`)
          nextParts.push(`完整子包 ${child.dir} 当前 execute QA 登记无效或未 pass：${(child.blockers || []).filter((b) => /QA/.test(b)).join('；') || '缺 execute QA review.json'}——禁止归档，先经 register-stage-review 核实当前登记`)
        }
        const targetChildId = child.childId
        for (const d of active.dependencies || []) {
          if (!dependencyAppliesToStage(d, effStage)) continue
          const toOwner = childOwnerOfNode(active, d.to)
          if (toOwner !== targetChildId) continue
          const fromOwner = childOwnerOfNode(active, d.from)
          if (!fromOwner || fromOwner === targetChildId) continue
          const fromChild = (summary.children || []).find((c) => c.childId === fromOwner)
          if (fromChild && fromChild.roundState === 'cancelled') {
            reasons.push(`required_child_cancelled:${fromChild.dir}`)
            nextParts.push(`子包 ${child.dir} 依赖的上游 ${fromOwner} 已取消（终态冻结）——禁止推进`)
          }
          if (!fromChild || !fromChild.delivered) {
            reasons.push(`dependency_unmet:${fromOwner}`)
            // Wave 8 / D-016@v1：缺失/非法阶段按全阶段保守生效时给出诊断码与重提案指引（绝不静默；也不静默改写既有批准语义）
            const pr = resolveDependencyPhase(d.phase)
            const stageLabel = effStage && DEPENDENCY_PHASES.includes(effStage) ? effStage : '全阶段（调用方未指定阶段）'
            const diag = pr.kind === 'all'
              ? `；依赖 ${d.from}→${d.to} 的 phase「${pr.reason === 'missing' ? '缺失' : pr.raw}」非工具生命周期阶段（brainstorm|plan|execute|archive），按全阶段保守生效（${pr.reason === 'missing' ? 'dependency_phase_missing' : `dependency_phase_unknown:${pr.raw}`}）——恢复合法并行须重提案声明合法阶段并经修订批准`
              : `（依赖阶段 ${pr.stage}）`
            nextParts.push(`子包 ${child.dir} 依赖未满足：${fromOwner} 尚未有效交付，当前 ${stageLabel}${diag}`)
          }
        }
      }
    }
  }
  const allowed = reasons.length === 0
  return {
    allowed, reasons, freeze,
    // r6：放行时若存在 advisory（如 parent-close 的交付未处置提示）一并带出——提示不阻断
    next: allowed ? `${act || 'action'} 准入通过${nextParts.length ? `；提示：${nextParts.join('；')}` : ''}` : `请先处理：${nextParts.join('；')}`,
  }
}

/** 纯计算联合验收结论（不写盘）。summary=inspectMaster 结果；evidenceRefs={parentQaRef,parentQaSha256,acceptanceReportRefs,childDeliveries}。 */
export function computeJointVerdict(summary, evidenceRefs = {}) {
  const reasons = []
  const blockedChildren = []
  if (!summary || !summary.active) reasons.push('master_not_active')
  if (summary?.defect && summary.defect.code && summary.defect.code !== 'ok') reasons.push(`master_defect:${summary.defect.code}`)
  if (summary?.pending) reasons.push('pending_revision_unconfirmed')
  if (summary?.intent) reasons.push('apply_interrupted')
  const required = (summary?.children || []).filter((c) => c.required !== false)
  for (const rc of summary?.relationConflicts || []) reasons.push(rc)
  for (const c of required) {
    if (c.identityOk === false) reasons.push(`child_identity_conflict:${c.dir}`)
    if (!c.delivered) { blockedChildren.push(c.dir); reasons.push(`child_not_delivered:${c.dir}`) }
  }
  if (!evidenceRefs || typeof evidenceRefs !== 'object') reasons.push('evidence_refs_missing')
  else {
    if (!evidenceRefs.parentQaRef || !evidenceRefs.parentQaSha256) reasons.push('parent_qa_missing')
    if (!Array.isArray(evidenceRefs.acceptanceReportRefs) || evidenceRefs.acceptanceReportRefs.length === 0) reasons.push('acceptance_report_refs_empty')
    const cds = Array.isArray(evidenceRefs.childDeliveries) ? evidenceRefs.childDeliveries : []
    for (const c of required) {
      const cd = cds.find((x) => x && (x.childId === c.childId || x.childDir === c.dir))
      if (!cd) { reasons.push(`child_evidence_missing:${c.dir}`); continue }
      if (!cd.deliveryRoundId || cd.deliveryRoundId !== c.deliveryRoundId) reasons.push(`child_round_mismatch:${c.dir}`)
      if (!Array.isArray(cd.evidenceRefs) || cd.evidenceRefs.length === 0) reasons.push(`child_evidence_refs_empty:${c.dir}`)
    }
  }
  return { ok: reasons.length === 0, verdict: reasons.length === 0 ? 'accepted' : 'blocked', reasons, blockedChildren: [...new Set(blockedChildren)] }
}

function verifyEvidenceRef(specBase, ref, ctx, { altAbs = [] } = {}) {
  if (!ref || typeof ref !== 'object' || typeof ref.path !== 'string' || !ref.path) return { ok: false, reason: 'evidence_ref_invalid' }
  if (typeof ref.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(ref.sha256)) return { ok: false, reason: `evidence_sha_missing:${ref.path}` }
  let abs = resolveRefPath(specBase, ref.path, ctx)
  // 子包先于父独立归档：.runtime/stage-reviews 取证随归档回收 → 回退归档目录内留档副本（原字节 SHA-256 仍须一致）
  if ((!abs || !existsSync(abs))) {
    for (const alt of Array.isArray(altAbs) ? altAbs : []) { if (alt && existsSync(alt)) { abs = alt; break } }
  }
  if (!abs || !existsSync(abs)) return { ok: false, reason: `evidence_missing:${ref.path}` }
  let actual
  try { actual = sha256File(abs) } catch (e) { return { ok: false, reason: `evidence_unreadable:${ref.path}` } }
  if (actual !== ref.sha256) return { ok: false, reason: `evidence_sha_mismatch:${ref.path}` }
  return { ok: true, abs, path: relPosix(specBase, abs), sha256: actual }
}

/** 子包证据的归档回退路径：① QA 评审引用（.runtime/stage-reviews）→ 归档目录留档副本；② changes/<child>/… 引用 → 子包先于父归档后的 changes/archive/<child>/…（原字节 SHA-256 仍须一致）。 */
function qaAltForChild(specBase, childDir, refPath) {
  const rp = typeof refPath === 'string' ? refPath.replace(/\\/g, '/') : ''
  const alts = []
  if (!childDir || !rp) return alts
  if (/^\.runtime\/stage-reviews\//.test(rp)) alts.push(preservedQaPathFor(join(specBase, 'changes', 'archive', String(childDir))))
  const m = /^changes\/([^/]+)\/(.+)$/.exec(rp)
  if (m && m[1] !== 'archive') alts.push(join(specBase, 'changes', 'archive', m[1], m[2]))
  return alts
}

class VerdictError extends Error {
  constructor(reasons, message) {
    const arr = Array.isArray(reasons) ? reasons : [String(reasons)]
    super(message || arr.join('；'))
    this.name = 'VerdictError'
    this.reasons = arr
    this.code = arr[0] || 'accept_blocked'
  }
}

// ============ 联合验收报告结构化准入（task-11 / D-012@v1） ============

const JOINT_REPORT_KIND = 'joint-acceptance-report'
const DESIGN_BASIS_FILES = ['design.md', 'requirements.md', 'tasks.md', 'plan.md']

/**
 * 解析联验报告（.md 须带 YAML frontmatter；.json 同键对象等效）。
 * 只做结构化绑定校验，不按散文关键词猜合格性；非报告文件（无 kind）返回 isReport=false。
 * @returns {{ isReport: boolean, ok: boolean, issues: string[], binding: null | { parentId, revision, digest, children: [{childId, deliveryRoundId}], verdict } }}
 */
export function parseJointAcceptanceReport(absPath) {
  let text
  try { text = readFileSync(absPath, 'utf8') } catch (e) { return { isReport: false, ok: false, issues: [`report_unreadable:${(e && e.code) || e}`], binding: null } }
  let meta = null
  if (/\.json$/i.test(absPath)) {
    try { meta = JSON.parse(text) } catch { return { isReport: false, ok: false, issues: ['report_invalid_json'], binding: null } }
  } else if (/\.md$/i.test(absPath)) {
    const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
    if (!m) return { isReport: false, ok: false, issues: [], binding: null }
    try { meta = yaml.load(m[1]) } catch (e) { return { isReport: false, ok: false, issues: [`report_frontmatter_invalid:${(e && e.message) || e}`], binding: null } }
  } else {
    return { isReport: false, ok: false, issues: [], binding: null }
  }
  if (!meta || typeof meta !== 'object' || Array.isArray(meta) || meta.kind !== JOINT_REPORT_KIND) return { isReport: false, ok: false, issues: [], binding: null }
  const issues = []
  if (meta.schemaVersion !== 1) issues.push('schemaVersion')
  if (typeof meta.parentId !== 'string' || !meta.parentId) issues.push('parentId')
  if (!Number.isInteger(meta.revision) || meta.revision <= 0) issues.push('revision')
  if (typeof meta.digest !== 'string' || !/^[a-f0-9]{64}$/.test(meta.digest)) issues.push('digest')
  // 2026-12-21-master-joint-gate-zero-children：children 须为数组——空数组合法（single-change-with-triage 零子包父包的唯一
  // 合法形态，原「非空」要求与 jointReportBindingIssues 的 children_extra 互斥 = 零子包父包死锁）；null / 非数组仍拒（须显式 []）。
  // 零子包父包是否允许空数组由绑定侧按 requiredChildren 裁决（非零子包父包缺条目 → children_missing）。
  const children = Array.isArray(meta.children) ? meta.children : null
  if (!children) issues.push('children')
  else for (const c of children) {
    if (!c || typeof c !== 'object' || typeof c.childId !== 'string' || !c.childId || typeof c.deliveryRoundId !== 'string' || !c.deliveryRoundId) { issues.push('children[]'); break }
  }
  if (!['accepted', 'rejected'].includes(meta.verdict)) issues.push('verdict')
  return { isReport: true, ok: issues.length === 0, issues, binding: { parentId: meta.parentId, revision: meta.revision, digest: meta.digest, children: children || [], verdict: meta.verdict } }
}

/** 报告绑定与当前 active/必需子包轮次比对（inspectMaster 同源 summary）。 */
function jointReportBindingIssues(binding, summary) {
  const issues = []
  const active = summary?.active
  if (!binding || !active) return ['active_unavailable']
  if (binding.parentId !== summary.parentId) issues.push('parentId')
  if (binding.revision !== active.revision) issues.push('revision')
  if (binding.digest !== active.digest) issues.push('digest')
  const required = (summary.requiredChildren || []).filter((c) => c.required !== false)
  const byId = new Map()
  for (const c of binding.children || []) {
    if (byId.has(c.childId)) { issues.push(`children_duplicate:${c.childId}`); continue }
    byId.set(c.childId, c)
  }
  for (const c of required) {
    const e = byId.get(c.childId)
    if (!e) { issues.push(`children_missing:${c.childId}`); continue }
    // 子包已重开/轮次失效（不再 delivered）→ 报告绑定的旧轮次即失配
    if (!c.delivered || e.deliveryRoundId !== c.deliveryRoundId) issues.push(`round_mismatch:${c.childId}`)
    byId.delete(c.childId)
  }
  for (const extra of byId.keys()) issues.push(`children_extra:${extra}`)
  if (binding.verdict === 'rejected') issues.push('rejected')
  return issues
}

function jointReportReasonOf(issues) {
  const arr = Array.isArray(issues) ? issues : [String(issues)]
  if (arr.includes('rejected')) return 'joint_acceptance_report_rejected'
  if (arr.some((x) => ['parentId', 'revision', 'digest', 'active_unavailable'].includes(x))) return 'joint_acceptance_report_stale'
  return 'joint_acceptance_report_mismatch'
}

/** 绑定模板：缺报告时打印，供父包 execute 期间的 agent 照抄写入（值为当前真实 revision/digest/轮次）。 */
function jointReportBindingTemplate(summary) {
  const active = summary?.active
  const lines = [
    '---',
    `kind: ${JOINT_REPORT_KIND}`,
    'schemaVersion: 1',
    `parentId: ${summary?.parentId ?? '<parentId>'}`,
    `revision: ${active?.revision ?? '<revision>'}`,
    `digest: "${active?.digest ?? '<digest>'}"`,
    // 零子包父包（single-change-with-triage）必须渲染 children: []——原裸 `children:` 为 null，照抄也过不了解析（死锁根因之一）
    ...((summary?.requiredChildren || []).length === 0
      ? ['children: []']
      : ['children:', ...(summary.requiredChildren.map((c) => `  - childId: ${c.childId}\n    deliveryRoundId: "${c.deliveryRoundId || '<deliveryRoundId>'}"`))]),
    'verdict: accepted',
    '---',
  ]
  return lines.join('\n')
}

/**
 * 发现联验报告与设计依据：候选=父变更目录 *.md/*.json + 父 QA reviewedFiles；
 * 只认结构化绑定吻合且 verdict=accepted 的报告为 acceptanceReportRefs；四件套另记 designBasisRefs（追溯用）。
 */
function discoverJointAcceptanceReports(specBase, parentId, summary, { changeDir = null, qaReviewedFiles = [], ctx = {} } = {}) {
  const pDir = changeDir || join(specBase, 'changes', parentId)
  const candidates = []
  const seen = new Set()
  const push = (abs) => {
    if (!abs) return
    const lp = abs.replace(/\\/g, '/').toLowerCase()
    if (seen.has(lp)) return
    seen.add(lp)
    candidates.push(abs)
  }
  try {
    for (const f of readdirSync(pDir)) {
      if (!/\.(?:md|json)$/i.test(f)) continue
      if (/^(?:master\.json|joint-acceptance\.json|delivery-boundary\.json|delivery-proposal\.json)$/i.test(f)) continue
      push(join(pDir, f))
    }
  } catch { /* 目录不可读 → 仅凭 QA reviewedFiles */ }
  for (const rf of Array.isArray(qaReviewedFiles) ? qaReviewedFiles : []) {
    if (!rf || typeof rf !== 'string') continue
    const abs = resolveRefPath(specBase, rf, ctx)
    if (abs && existsSync(abs)) push(abs)
  }
  const reports = []
  const reportIssues = []
  const designBasisRefs = []
  for (const abs of candidates) {
    const parsed = parseJointAcceptanceReport(abs)
    const rel = relPosix(specBase, abs)
    if (!parsed.isReport) {
      if (DESIGN_BASIS_FILES.includes(basename(abs))) designBasisRefs.push({ path: rel, sha256: sha256File(abs) })
      continue
    }
    if (!parsed.ok) { reportIssues.push({ path: rel, issues: parsed.issues }); continue }
    const issues = jointReportBindingIssues(parsed.binding, summary)
    if (issues.length) { reportIssues.push({ path: rel, issues }); continue }
    reports.push({ path: rel, sha256: sha256File(abs), verdict: parsed.binding.verdict })
  }
  return { reports, reportIssues, designBasisRefs }
}

/** 归档前重验/锁内重验共用：对 joint-acceptance.json 登记的报告引用重解析并比对当前绑定（resolveRef 可注入归档重映射）。 */
export function checkJointReportRefs(specBase, refs, summary, { resolveRef = null } = {}) {
  const reasons = []
  const list = Array.isArray(refs) ? refs : []
  if (list.length === 0) { reasons.push('joint_acceptance_report_missing'); return reasons }
  for (const r of list) {
    const abs = resolveRef ? resolveRef(r?.path) : resolveRefPath(specBase, r?.path, {})
    if (!abs || !existsSync(abs)) { reasons.push(`joint_acceptance_report_missing:${r?.path}`); continue }
    const parsed = parseJointAcceptanceReport(abs)
    if (!parsed.isReport || !parsed.ok) { reasons.push(`joint_acceptance_report_invalid:${r.path}`); continue }
    const issues = jointReportBindingIssues(parsed.binding, summary)
    if (issues.length) reasons.push(`${jointReportReasonOf(issues)}:${r.path}`)
  }
  return reasons
}

/**
 * 在 master 锁内重验并原子落盘 joint-acceptance.json（父包 execute --done 自动路径）。
 * evidenceRefs: { project, parentQaRef, parentQaSha256, acceptanceReportRefs:[{path,sha256}], childDeliveries:[{childId,childDir,lane,deliveryRoundId,contractVersion,evidenceRefs}] }
 */
export async function acceptJoint(parentId, revision, digest, evidenceRefs = {}, ctx = {}) {
  const specBase = ctxSpecBase(ctx)
  const fail = (reasons, message) => ({ ok: false, verdict: 'blocked', reasons: Array.isArray(reasons) ? reasons : [String(reasons)], message: message || '', path: null })
  if (!parentId || !Number.isInteger(revision) || typeof digest !== 'string') return fail(['invalid_payload'], 'acceptJoint 参数非法')
  let project = ctx.project || evidenceRefs?.project || null
  if (!project) {
    try { project = readMaster({ specBase, parentId })?.project ?? null } catch { project = null }
  }
  if (!project) return fail(['project_unresolved'], '无法确定父包项目身份')
  try {
    return await withStrictLock({ kind: 'master', project, key: parentId, specBase, purpose: 'accept-joint' }, () => {
      const defects = []
      let master
      try { master = readMaster({ specBase, parentId }) } catch (e) { throw new VerdictError([e.code || 'master_corrupted'], e.message) }
      if (!master) throw new VerdictError(['master_missing'], '父包 master.json 缺失')
      if (master.project !== project || master.parentId !== parentId) throw new VerdictError(['root_mismatch'], 'master.json 归属与父包/项目不一致')
      if (!master.active) throw new VerdictError(['master_not_active'], '父包无 active 清单')
      if (master.active.revision !== revision) throw new VerdictError(['revision_conflict'], `active r${master.active.revision} ≠ 目标 r${revision}`)
      if (master.active.digest !== digest) throw new VerdictError(['digest_mismatch'], 'active 摘要与目标 digest 不一致')
      if (master.pending) throw new VerdictError(['pending_revision_unconfirmed'], '存在未确认/未应用的新 pending 修订，禁止以旧版联验盖章')
      if (master.intent) throw new VerdictError(['apply_interrupted'], '存在残留 apply intent，先完成同版续建补缺')
      const freeze = readBoundaryFreezeState(join(specBase, 'changes', parentId))
      if (freeze.present && freeze.hasPendingReassessment) throw new VerdictError([`delivery_reassessment_pending:${freeze.targetRevision ?? '?'}`], '父包存在待确认交付范围复评——禁止联合验收')
      if (freeze.present && freeze.handoffStatus === 'pending_c_apply') throw new VerdictError(['delivery_handoff_pending_c_apply'], '父包修订仍待 C 应用——禁止联合验收')
      const summary = inspectMaster(parentId, revision, { ...ctx, specBase, project })
      if (summary.defect?.code && summary.defect.code !== 'ok') throw new VerdictError([`master_defect:${summary.defect.code}`], summary.defect.message || '父包清单异常')
      const calc = computeJointVerdict(summary, evidenceRefs)
      if (!calc.ok) throw new VerdictError(calc.reasons, `联合验收条件未满足：${calc.reasons.join('；')}`)
      // 父 QA review 与验收报告引用：文件真实存在 + 原字节 SHA-256 一致
      if (!evidenceRefs.parentQaRef || !evidenceRefs.parentQaSha256) throw new VerdictError(['parent_qa_missing'], '缺父包 QA review 引用')
      const qaCheck = verifyEvidenceRef(specBase, { path: evidenceRefs.parentQaRef, sha256: evidenceRefs.parentQaSha256 }, ctx)
      if (!qaCheck.ok) throw new VerdictError([qaCheck.reason], `父包 QA review 证据校验失败：${qaCheck.reason}`)
      // Wave 7 / D-013@v1：锁内以当前有效登记核对调用方传入的 parentQaRef（锁外锁内漂移/手造自洽引用一律拒）
      const qaCurrent = verifyParentQaCurrent(specBase, parentId, { parentQaRef: evidenceRefs.parentQaRef, parentQaSha256: evidenceRefs.parentQaSha256 })
      if (qaCurrent.length) throw new VerdictError(qaCurrent, `父包当前有效 QA 登记核验失败：${qaCurrent.join('；')}`)
      const reportChecks = []
      for (const r of evidenceRefs.acceptanceReportRefs) {
        const c = verifyEvidenceRef(specBase, r, ctx)
        if (!c.ok) { defects.push(c.reason); continue }
        reportChecks.push({ path: c.path, sha256: c.sha256, abs: c.abs })
      }
      if (defects.length) throw new VerdictError(defects, `验收报告证据校验失败：${defects.join('；')}`)
      if (reportChecks.length === 0) throw new VerdictError(['acceptance_report_refs_empty'], '验收报告引用为空')
      // task-11 / D-012@v1：锁内重解析每份报告并与锁内 summary 比对绑定（防锁外锁内漂移）；四件套等非报告文件不得混入
      for (const rc of reportChecks) {
        const parsed = parseJointAcceptanceReport(rc.abs)
        if (!parsed.isReport || !parsed.ok) throw new VerdictError([`joint_acceptance_report_invalid:${rc.path}`], `验收报告引用不是结构化联验报告或字段不全：${rc.path}`)
        const issues = jointReportBindingIssues(parsed.binding, summary)
        if (issues.length) throw new VerdictError([`${jointReportReasonOf(issues)}:${rc.path}`], `验收报告绑定与当前 active/子包轮次不吻合（${issues.join('、')}）：${rc.path}`)
      }
      // 设计依据（四件套等）另记，仅追溯不作为联验依据
      const basisChecks = []
      for (const r of Array.isArray(evidenceRefs.designBasisRefs) ? evidenceRefs.designBasisRefs : []) {
        const c = verifyEvidenceRef(specBase, r, ctx)
        if (c.ok) basisChecks.push({ path: c.path, sha256: c.sha256 })
      }
      const required = summary.requiredChildren
      const normalizedChildren = []
      for (const rc of summary.relationConflicts || []) defects.push(rc)
      for (const c of required) {
        if (c.identityOk === false) { defects.push(`child_identity_conflict:${c.dir}`); continue }
        if (c.roundState === 'cancelled') { defects.push(`child_round_cancelled:${c.dir}`); continue }
        if (!c.delivered) { defects.push(`child_not_delivered:${c.dir}`); continue }
        const cd = (evidenceRefs.childDeliveries || []).find((x) => x && (x.childId === c.childId || x.childDir === c.dir))
        if (!cd) { defects.push(`child_evidence_missing:${c.dir}`); continue }
        if (cd.deliveryRoundId !== c.deliveryRoundId) { defects.push(`child_round_mismatch:${c.dir}`); continue }
        if (c.roundState !== 'delivered') { defects.push(`child_round_not_delivered:${c.dir}`); continue }
        const evChecks = []
        for (const r of cd.evidenceRefs || []) {
          const ck = verifyEvidenceRef(specBase, r, ctx, { altAbs: qaAltForChild(specBase, c.dir, r?.path) })
          if (!ck.ok) { defects.push(`${c.dir}:${ck.reason}`); continue }
          evChecks.push({ path: ck.path, sha256: ck.sha256 })
        }
        if (evChecks.length === 0) { defects.push(`child_evidence_refs_empty:${c.dir}`); continue }
        // Wave 7 / D-013@v1：证据集合派生匹配——须与按子包真实交付身份/轮次/路径派生的集合一一对应（自造自洽引用不算）
        for (const r of childEvidenceCoverage(specBase, c, master.active, cd)) defects.push(r)
        normalizedChildren.push({
          childId: c.childId, childDir: c.dir, lane: cd.lane || c.lane, required: c.required,
          deliveryRoundId: c.deliveryRoundId, contractVersion: cd.contractVersion ?? null, evidenceRefs: evChecks,
        })
      }
      if (defects.length) throw new VerdictError(defects, `子包交付证据校验失败：${defects.join('；')}`)
      // r9 D-035@v1 / FR-18 ②：签发前核验归属仓 integrated 当前条目的**交付提交有效**（复用 CRI——脱链/不可读/分支缺失由 r6 判定源
      // assess 承担；squash 合入锚 / sync-main 重映射 / empty / reusedContent 由判定源既有逻辑兼容）——不得让无效联验落盘后推进默认分支。
      // 只拦交付提交失效（unknown 族）；「当前轮次缺条目」（r8 missing 族）维持合入门拦截语义（r8 D-032 既有决策：联验可签、合入门拒）
      const criPre = verifyCurrentRoundIntegrated({ specBase, parentId, parentDir: join(specBase, 'changes', parentId), cwd: ctx?.cwd || null })
      const commitInvalid = criPre.reasons.filter((r) => r.startsWith('round_delivery_commit_unknown:'))
      if (commitInvalid.length) throw new VerdictError(commitInvalid, `当前轮次交付提交失效：${commitInvalid.join('；')}`)
      const jointPath = join(specBase, 'changes', parentId, 'joint-acceptance.json')
      let history = []
      if (existsSync(jointPath)) {
        let old
        try { old = JSON.parse(readFileSync(jointPath, 'utf8')) } catch { throw new VerdictError(['joint_acceptance_corrupted'], '既有 joint-acceptance.json 损坏——fail-closed 请人工核实') }
        if (!old || old.schemaVersion !== 1) throw new VerdictError(['joint_acceptance_corrupted'], '既有 joint-acceptance.json 结构非法')
        history = Array.isArray(old.history) ? old.history : []
        if (old.current) history = [...history, old.current]
      }
      const acceptedAt = now()
      // T2 2026-12-16-sillyspec-worktree-target-branch D-012@v1（父包 D-028@v1）：四元组——merge-to-main 互斥重验的锚点。
      // mainHeadAtJoint / integrationTipAtJoint 多仓按 repo 分桶（来源 evidenceRefs.branchAnchors，缺省空对象兼容旧调用）；
      // childDeliveryRounds 由 normalizedChildren 派生；evidenceRefs = QA + 报告 + 设计依据 + 子包证据按 path 聚合去重。
      const anchors = Array.isArray(evidenceRefs.branchAnchors) ? evidenceRefs.branchAnchors.filter((a) => a && typeof a.repo === 'string' && a.repo) : []
      const mainHeadAtJoint = {}
      const integrationTipAtJoint = {}
      for (const a of anchors) {
        if (typeof a.mainHead === 'string' && a.mainHead) mainHeadAtJoint[a.repo] = a.mainHead
        if (typeof a.integrationTip === 'string' && a.integrationTip) integrationTipAtJoint[a.repo] = a.integrationTip
      }
      const evidenceRefsAll = []
      const pushRef = (r) => {
        if (!r || typeof r.path !== 'string' || !r.path) return
        if (!evidenceRefsAll.some((x) => x.path === r.path)) evidenceRefsAll.push({ path: r.path, sha256: r.sha256 })
      }
      pushRef({ path: qaCheck.path, sha256: qaCheck.sha256 })
      for (const r of reportChecks) pushRef(r)
      for (const r of basisChecks) pushRef(r)
      for (const cd of normalizedChildren) for (const r of cd.evidenceRefs) pushRef(r)
      const current = {
        revision, digest, acceptedAt,
        parentQaRef: qaCheck.path, parentQaSha256: qaCheck.sha256,
        acceptanceReportRefs: reportChecks.map(({ path, sha256 }) => ({ path, sha256 })),
        ...(basisChecks.length ? { designBasisRefs: basisChecks } : {}),
        childDeliveries: normalizedChildren,
        verdict: { ok: true, status: 'accepted', requiredChildren: required.length, deliveredChildren: normalizedChildren.length, checkedAt: acceptedAt },
        // T2 D-012@v1 四元组（向后兼容：schemaVersion 仍 1；读侧缺失即 fail-closed）
        mainHeadAtJoint, integrationTipAtJoint,
        childDeliveryRounds: normalizedChildren.map((c) => ({ childId: c.childId, deliveryRoundId: c.deliveryRoundId })),
        evidenceRefs: evidenceRefsAll,
      }
      const next = { schemaVersion: 1, project, parentId, current, history }
      writeAtomicSync(jointPath, JSON.stringify(next, null, 2) + '\n')
      return { ok: true, verdict: 'accepted', reasons: [], path: jointPath, relPath: relPosix(specBase, jointPath), current, joint: next }
    })
  } catch (e) {
    if (e instanceof VerdictError) return fail(e.reasons, e.message)
    return fail([e?.code || 'accept_failed'], e?.message || String(e))
  }
}

function buildChildDeliveryEvidence(specBase, child, manifest) {
  const ev = []
  const add = (abs) => {
    if (!abs || !existsSync(abs)) return
    const path = relPosix(specBase, abs)
    if (!ev.some((x) => x.path === path)) ev.push({ path, sha256: sha256File(abs) })
  }
  if (child.lane === 'lightweight') {
    const d = child.archivedDir
    for (const f of ['flow-state.yaml', 'close-receipt.md', 'change-patch.json', 'requirements.md', 'design.md']) add(join(d, f))
  } else {
    const d = child.baseDir
    for (const f of ['plan.md', 'design.md', 'requirements.md', 'tasks.md']) add(join(d, f))
    // QA 证据：已归档子包用归档目录内留档副本（稳定路径）；活动子包用 runtime 评审（后续归档由 qaAltForChild 回退留档副本）
    // child.qaReview.path 为 specBase 相对路径（relPath）——须以 specBase 解析后再登记（QA 审查 gap 1c：相对路径按 cwd 解析失败被静默跳过）
    if (child.qaReview?.path) add(join(specBase, child.qaReview.path))
    if (!child.qaReview?.preserved) { const alt = preservedQaPathFor(d); if (existsSync(alt)) add(alt) }
  }
  let contractVersion = null
  for (const c of manifest?.contracts || []) {
    if (String(c.provider) === child.childId || String(c.consumer) === child.childId) { contractVersion = c.version ?? null; break }
  }
  return { childId: child.childId, childDir: child.dir, lane: child.lane, deliveryRoundId: child.deliveryRoundId, contractVersion, evidenceRefs: ev }
}

/**
 * 子包证据集合派生匹配（Wave 7 / D-013@v1，纯同步只读）：以 buildChildDeliveryEvidence 按子包真实交付身份/轮次/路径重新派生
 * 应有证据集合；joint 记录的 childDeliveries[].evidenceRefs 逐条经同一解析器（qaAltForChild 留档副本回退 + 调用方归档重映射）
 * 解析为绝对路径后，派生集合每项须被覆盖（缺 → child_evidence_incomplete），joint 多出项 → child_evidence_unexpected。
 * 不接受任意内容自洽的引用替代派生证据；SHA 原字节校验仍由 verifyEvidenceRef 承担。
 */
export function childEvidenceCoverage(specBase, child, manifest, childDelivery, { resolveRef = null } = {}) {
  const reasons = []
  const resolveOne = (p) => {
    if (!p || typeof p !== 'string') return null
    let abs = resolveRef ? resolveRef(p) : resolveRefPath(specBase, p, {})
    if (!abs || !existsSync(abs)) {
      for (const alt of qaAltForChild(specBase, child.dir, p)) { if (existsSync(alt)) { abs = alt; break } }
    }
    return abs && existsSync(abs) ? abs : null
  }
  const key = (abs) => { try { return normRef(resolve(abs)) } catch { return normRef(abs) } }
  const expected = buildChildDeliveryEvidence(specBase, child, manifest).evidenceRefs.map((e) => ({ path: e.path, abs: resolveOne(e.path) }))
  const actual = (Array.isArray(childDelivery?.evidenceRefs) ? childDelivery.evidenceRefs : []).map((r) => ({ path: r?.path, abs: resolveOne(r?.path) }))
  for (const ex of expected) {
    if (!ex.abs || !actual.some((a) => a.abs && key(a.abs) === key(ex.abs))) reasons.push(`child_evidence_incomplete:${ex.path}`)
  }
  for (const a of actual) {
    if (!a.abs) continue // 不可解析引用由 verifyEvidenceRef 报 evidence_missing
    if (!expected.some((ex) => ex.abs && key(ex.abs) === key(a.abs))) reasons.push(`child_evidence_unexpected:${a.path}`)
  }
  return reasons
}

/**
 * 父包 execute --done 自动入口：采集 master.active、必需子包真实终态/证据、父 QA review 与验收报告引用
 * （从父包 execute/QA 产物发现，不硬编码项目路径），调 acceptJoint 锁内重验落盘。
 */
export async function collectAndAcceptJoint({ cwd, specBase, parentId, changeDir, project = null } = {}) {
  const sb = specBase || ctxSpecBase({ cwd })
  const ctx = { cwd: cwd || dirname(sb), specBase: sb, project }
  let summary = inspectMaster(parentId, null, ctx)
  if (!summary.active) return { ok: false, verdict: 'blocked', reasons: ['master_not_active'], message: '父包无 active 清单' }
  const masterProject = summary.master?.project || project
  if (!masterProject) return { ok: false, verdict: 'blocked', reasons: ['project_unresolved'], message: '无法解析项目身份' }
  // Wave 7 / D-013@v1：父 QA 以当前有效登记为准（登记三件自洽；旧文件在场不算有效）——缺失/无效/丢失/损坏/非 pass 一律阻断
  const curQa = resolveCurrentExecuteQa(sb, parentId)
  if (curQa.state !== 'ok') return { ok: false, verdict: 'blocked', reasons: [...curQa.reasons], message: `父包 execute QA 当前登记无效（${curQa.reasons.join('；')}）——请经 sillyspec register-stage-review --change ${parentId} --stage execute 重新登记有效评审后重跑 execute --done` }
  const parentQa = curQa.qa
  if (!parentQa.pass) return { ok: false, verdict: 'blocked', reasons: ['parent_qa_not_pass'], message: `父包 execute QA review 未 pass（spec=${parentQa.specVerdict} quality=${parentQa.qualityVerdict}；当前登记 ${parentQa.relPath}）` }
  // 子包身份/交付前置核验（task-10）：身份冲突、未交付、orphan 归属先于报告发现列出（更根本的阻断先暴露）
  {
    const pre = computeJointVerdict(summary, { parentQaRef: 'pending', parentQaSha256: '0'.repeat(64), acceptanceReportRefs: [{ path: 'pending', sha256: '0'.repeat(64) }], childDeliveries: summary.requiredChildren.map((c) => ({ childId: c.childId, childDir: c.dir, deliveryRoundId: c.deliveryRoundId, evidenceRefs: [{ path: 'pending', sha256: '0'.repeat(64) }] })) })
    const hard = pre.reasons.filter((r) => r.startsWith('child_identity_conflict:') || r.startsWith('child_not_delivered:') || r.startsWith('orphan_child_ownership:') || r.startsWith('relation_scan_failed:') || r === 'master_not_active' || r.startsWith('master_defect:') || r === 'pending_revision_unconfirmed' || r === 'apply_interrupted')
    if (hard.length) {
      const detail = summary.requiredChildren.filter((c) => !c.delivered || c.identityOk === false).map((c) => `${c.dir}：${(c.blockers || []).join('、') || '缺交付证据'}`).join('；')
      return { ok: false, verdict: 'blocked', reasons: hard, message: `子包交付/身份前置核验未通过：${hard.join('；')}（${detail}）` }
    }
  }
  const parentQaRef = parentQa.relPath
  const parentQaSha256 = parentQa.sha256
  const pDir = changeDir || join(sb, 'changes', parentId)
  // task-11 / D-012@v1：联验报告只认结构化 frontmatter 绑定（kind: joint-acceptance-report + parentId/revision/digest/children[].deliveryRoundId/verdict）；
  // 四件套与文件名关键词不作联验依据（四件套另记 designBasisRefs）；缺失/过期/失配/拒绝一律阻断 accepted 并打印绑定模板
  const disc = discoverJointAcceptanceReports(sb, parentId, summary, { changeDir: pDir, qaReviewedFiles: parentQa.reviewedFiles, ctx })
  if (disc.reports.length === 0) {
    const issueList = disc.reportIssues
    const reason = issueList.length === 0
      ? 'joint_acceptance_report_missing'
      : jointReportReasonOf(issueList.flatMap((x) => x.issues))
    const detail = issueList.length
      ? `候选报告绑定不吻合：${issueList.map((x) => `${x.path}（${x.issues.join('、')}）`).join('；')}`
      : `父变更目录 ${relPosix(sb, pDir)}/ 与父 QA reviewedFiles 中未发现带 frontmatter（kind: ${JOINT_REPORT_KIND}）的联验报告（设计四件套不作为联验依据）`
    const template = [
      `${reason}：${detail}`,
      '请在父包 execute 期间写入联合验收报告（.md 带 YAML frontmatter，或 .json 同键对象；可复用既有真实验收产物加 frontmatter），绑定当前 active 与各必需子包当前轮次后重跑 sillyspec run execute --done：',
      jointReportBindingTemplate(summary),
      // 2026-12-23-execute-closeout-friction-fixes task-01：模板只给 frontmatter 不给落点，agent 得读源码
      // 才知道「变更目录内任一 .md/.json 带该 frontmatter 即可被识别」——补建议路径与文件名不限说明。
      `建议落盘：${relPosix(sb, pDir)}/joint-acceptance-report.md（文件名不限——父变更目录内任一 .md/.json 带上述 frontmatter 即可被识别；零子包父包 children 必须显式写 []）`,
    ].join('\n')
    return { ok: false, verdict: 'blocked', reasons: [reason], message: template, bindingTemplate: jointReportBindingTemplate(summary), reportIssues: issueList }
  }
  const childDeliveries = []
  for (const c of summary.requiredChildren) {
    if (!c.delivered) continue
    childDeliveries.push(buildChildDeliveryEvidence(sb, c, summary.active))
  }
  const ev = { project: masterProject, parentQaRef, parentQaSha256, acceptanceReportRefs: disc.reports.map(({ path, sha256 }) => ({ path, sha256 })), designBasisRefs: disc.designBasisRefs, childDeliveries }
  // T2 D-012@v1：采集四元组锚（master-branch.json 各仓集成分支 tip + 各仓默认分支 HEAD）；无账本/仓不可达 → 空锚（merge-to-main 读侧 fail-closed）
  ev.branchAnchors = await collectBranchAnchors({ cwd: ctx.cwd, specBase: sb, parentId, changeDir: pDir })
  const accepted = await acceptJoint(parentId, summary.active.revision, summary.active.digest, ev, ctx)
  if (accepted.ok) await writeLastJointAfterAccept({ cwd: ctx.cwd, specBase: sb, parentId, changeDir: pDir, anchors: ev.branchAnchors, acceptedAt: accepted.current?.acceptedAt })
  return accepted
}

/**
 * T2 D-012@v1：按 master-branch.json 已登记仓集合采集四元组锚——每仓 { repo, branch, mainHead（默认分支 HEAD）, integrationTip }。
 * 仓根解析与 master-cli.js loadRepoRoots 同口径（main=cwd；其余按 local.yaml repos 注册表，相对路径以 specBase 为基）。
 * 无 master-branch.json / 仓不可达 → 返回 []（不抛；merge-to-main 读侧对缺仓键 fail-closed）。
 */
async function collectBranchAnchors({ cwd, specBase, parentId, changeDir }) {
  const anchors = []
  try {
    const { loadMasterBranch, gitOut, resolveDefaultBranch } = await import('./master-branch-ops.js')
    const pDir = changeDir || join(specBase, 'changes', parentId)
    const mb = loadMasterBranch(pDir, parentId)
    if (!Array.isArray(mb.branches) || mb.branches.length === 0) return anchors
    const roots = { main: resolve(cwd || dirname(specBase)) }
    try {
      const reg = parseRepoRegistry(readFileSync(join(specBase, 'local.yaml'), 'utf8'))
      if (reg && typeof reg.forEach === 'function') {
        for (const [key, p] of reg.entries()) {
          if (!key || typeof p !== 'string' || !p) continue
          roots[key] = isAbsolute(p) ? resolve(p) : resolve(dirname(specBase), p)
        }
      }
    } catch { /* local.yaml 解析失败按无注册仓（fail-soft；该仓锚缺席由读侧 fail-closed） */ }
    for (const b of mb.branches) {
      if (!b || typeof b.repo !== 'string') continue
      const root = roots[b.repo]
      if (!root) continue
      const defBranch = resolveDefaultBranch(root)
      const mainHead = defBranch ? gitOut(root, ['rev-parse', '--verify', `refs/heads/${defBranch}`]) : null
      const integrationTip = b.name ? gitOut(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${b.name}`]) : null
      anchors.push({ repo: b.repo, branch: b.name || null, mainHead: mainHead || null, integrationTip: integrationTip || null })
    }
  } catch { /* 无账本/读账本失败 → 空锚（不阻断联验落盘） */ }
  return anchors
}

/**
 * T2 D-012@v1：acceptJoint 成功返回（master 锁已释放）后在主仓锁内写 master-branch.json.lastJoint
 * = { tip: {[repo]: 集成分支 tip}, acceptedAt }（锁不嵌套；只写 lastJoint，D-003@v1）。失败只 warn 不回滚联验。
 */
async function writeLastJointAfterAccept({ cwd, specBase, parentId, changeDir, anchors, acceptedAt }) {
  try {
    const pDir = changeDir || join(specBase, 'changes', parentId)
    const [{ withMainRepoLock }, { loadMasterBranch, writeMasterBranch }] = await Promise.all([import('./worktree-apply.js'), import('./master-branch-ops.js')])
    await withMainRepoLock(cwd || dirname(specBase), parentId, 'master-last-joint', () => {
      const mb = loadMasterBranch(pDir, parentId)
      mb.lastJoint = { tip: Object.fromEntries((anchors || []).filter((a) => a.integrationTip).map((a) => [a.repo, a.integrationTip])), acceptedAt: acceptedAt || now() }
      writeMasterBranch(pDir, mb)
    })
  } catch { /* lastJoint 写失败不阻断联验落盘（merge-to-main 以 joint-acceptance 四元组为准） */ }
}

function assertOwnershipUsable(own, { project, parentId, childId }) {
  if (!own.exists) throw Object.assign(new Error(`子包归属凭据缺失：${childId}`), { code: 'ownership_missing' })
  if (!own.record) throw Object.assign(new Error(`子包归属凭据损坏（${own.reason}）：${childId}`), { code: 'ownership_invalid' })
  if (own.record.project !== project || own.record.parentId !== parentId || own.record.childId !== childId) {
    throw Object.assign(new Error(`子包归属记录与父包/项目/子包不一致：${childId}`), { code: 'ownership_mismatch' })
  }
  return own.record
}

// ============ 父包归档后子包交付终态保护（Wave 7 / D-014@v1） ============

const TERMINAL_GUIDE = '历史交付保留（轮次已纳入已归档父包的正式联合结论），不得重开/改写轮次；后续需求另立新变更，或经父包修订版新建子包'

/**
 * 子包交付终态冻结判定（纯同步只读，唯一来源）：父包归档目录 changes/archive/<parent>/ 在场（以归档目录为据，不以活动目录是否
 * 复活为据——空目录/flow start 复活/拷回 master.json 均不改变历史结论，对抗审查 P1-1）且其 joint-acceptance.json
 * current.childDeliveries 收录本子包（按 childDir/childId 身份，与当前 ownership 轮次状态无关——轮次被改写恰是要拦的事实）
 * → frozen child_delivery_frozen_parent_archived；归档父包 joint 缺失/损坏/不可读 → fail-closed parent_joint_unreadable；
 * 父包未归档或未收录 → 不冻结。消费点：invalidateReopenedRound / invalidateChildDeliveryRound / issueChildDeliveryRound（新轮次）/
 * assertProgressAdmission（非 archive 阶段）/ run --reopen、--reset 与 progress reset 入口 / flow 收编守卫；
 * 子包 archive 阶段与终写守卫子包分支不受冻结影响。
 */
export function childDeliveryTerminalGuard(specBase, changeName) {
  const notFrozen = { frozen: false, code: null, parentArchived: false, jointRoundId: null, message: '' }
  if (!specBase || !changeName) return notFrozen
  // 归属凭据：活动目录优先，缺席回退归档目录（子包自身已归档后仍可判定——活动与归档并存时活动独占）
  const ownPath = [join(specBase, 'changes', changeName, 'master-ownership.json'), join(specBase, 'changes', 'archive', changeName, 'master-ownership.json')].find((p) => existsSync(p))
  if (!ownPath) return notFrozen
  let own
  try { own = JSON.parse(readFileSync(ownPath, 'utf8')) } catch { return notFrozen } // 损坏由各入口既有归属校验处理
  const parentId = own?.parentId ?? null
  const childId = own?.childId ?? null
  if (!parentId || !childId) return notFrozen
  // 「父包已归档」以 changes/archive/<parent>/ 目录在场为准（对抗审查 P1-1：resolveParentDir 对活动路径任意目录—even 空—都判活动，
  // 复活空目录/flow start 复活/拷回清单即击穿冻结；归档目录一旦存在，历史联合结论即成立，活动目录复活不改变它）
  const archivedPDir = join(specBase, 'changes', 'archive', parentId)
  if (!isDir(archivedPDir)) {
    // 父身份独立核验（对抗审查 P2-F：ownership 自述不自证）——无归档父目录时，活动 master.json 须可读且收录本子包（id+dir），
    // 否则「parentId 被改为幽灵父」即绕过冻结：fail-closed（parent_unresolved）
    let listed = false
    try {
      const m = readMaster({ specBase, parentId })
      listed = Boolean(m && m.active && Array.isArray(m.active.children) && m.active.children.some((c) => String(c.dir) === changeName && String(c.id) === String(childId)))
    } catch { listed = false }
    if (!listed) return { frozen: true, code: 'parent_unresolved', parentArchived: false, jointRoundId: null, message: `子包 ${changeName} 归属指向父包 ${parentId}，但既无归档父目录、活动 master.json 又不可用或未收录本子包——父身份无法独立核验，fail-closed 冻结重开/改写轮次；请先核实父包关系账本。${TERMINAL_GUIDE}` }
    return notFrozen
  }
  const unreadable = (why) => ({ frozen: true, code: 'parent_joint_unreadable', parentArchived: true, jointRoundId: null, message: `父包 ${parentId} 已归档但其联合验收记录不可读（${why}）——无法证明本子包交付未纳入正式联合结论，fail-closed 冻结重开/改写轮次；${TERMINAL_GUIDE}` })
  const jp = join(archivedPDir, 'joint-acceptance.json')
  if (!existsSync(jp)) return unreadable('joint-acceptance.json 缺失')
  let j
  try { j = JSON.parse(readFileSync(jp, 'utf8')) } catch (e) { return unreadable(`解析失败：${(e && e.message) || e}`) }
  if (!j || typeof j !== 'object' || Array.isArray(j) || j.schemaVersion !== 1 || !j.current || !Array.isArray(j.current.childDeliveries)) return unreadable('结构非法')
  const hit = j.current.childDeliveries.find((cd) => cd && typeof cd === 'object' && (cd.childDir === changeName || (cd.childId && String(cd.childId) === String(childId))))
  if (!hit) return { frozen: false, code: null, parentArchived: true, jointRoundId: null, message: '' }
  return { frozen: true, code: 'child_delivery_frozen_parent_archived', parentArchived: true, jointRoundId: hit.deliveryRoundId ?? null, message: `子包 ${changeName} 的交付轮次 ${hit.deliveryRoundId ?? '?'} 已纳入已归档父包 ${parentId} 的正式联合结论——${TERMINAL_GUIDE}` }
}

function assertNotTerminalFrozen(specBase, childDir) {
  const g = childDeliveryTerminalGuard(specBase, basename(childDir))
  if (g.frozen) throw Object.assign(new Error(g.message), { code: g.code })
  return g
}

/**
 * 达标签发不可复用 deliveryRoundId（同步，持 master 锁，须在 db.transaction 之外调用）。
 * 已 delivered（滞留重试）复用现有轮次不递增；pending/invalidated 递增 roundSeq 并签发新轮次。
 * Wave 7 / D-014@v1：父包归档且本子包已纳入正式联合结论 → 新轮次签发一律拒绝（delivered 滞留复用不变，零状态变化）。
 */
export function issueChildDeliveryRound({ childDir, specBase, project, parentId, childId } = {}) {
  if (!childDir || !specBase || !project || !parentId || !childId) throw Object.assign(new Error('issueChildDeliveryRound 缺参数'), { code: 'invalid_payload' })
  return withStrictLockSync({ kind: 'master', project, key: parentId, specBase, purpose: 'issue-child-delivery-round' }, () => {
    const ownPath = join(childDir, 'master-ownership.json')
    const own = readOwnershipFrom(childDir)
    const rec = assertOwnershipUsable(own, { project, parentId, childId })
    if (rec.roundState === 'cancelled') throw Object.assign(new Error(`子包 ${childId} 已取消（终态不可逆），不得重新签发轮次`), { code: 'child_cancelled_terminal' })
    if (rec.roundState === 'delivered' && rec.deliveryRoundId) {
      return { ...rec, reused: true }
    }
    assertNotTerminalFrozen(specBase, childDir)
    const roundSeq = rec.roundSeq + 1
    const deliveryRoundId = `r${roundSeq}-${randomBytes(4).toString('hex')}`
    const next = {
      ...rec,
      roundSeq,
      deliveryRoundId,
      roundState: 'delivered',
      deliveredAt: now(),
      invalidatedAt: null,
    }
    writeAtomicSync(ownPath, JSON.stringify(next, null, 2) + '\n')
    return { ...next, reused: false }
  })
}

/**
 * 重开时同步失效子包轮次（同步，持 master 锁，须在 db.transaction 之外调用）。
 * roundState==='pending'（未交付）不写；已 delivered 置 invalidated；已 invalidated 幂等零写。
 * Wave 7 / D-014@v1：父包归档且本子包已纳入正式联合结论 → 失效写一律拒绝（不得静默改变原交付轮次使历史联合结论失去依据）。
 */
export function invalidateChildDeliveryRound({ childDir, specBase, project, parentId, childId } = {}) {
  if (!childDir || !specBase || !project || !parentId || !childId) throw Object.assign(new Error('invalidateChildDeliveryRound 缺参数'), { code: 'invalid_payload' })
  return withStrictLockSync({ kind: 'master', project, key: parentId, specBase, purpose: 'invalidate-child-delivery-round' }, () => {
    const ownPath = join(childDir, 'master-ownership.json')
    const rec = assertOwnershipUsable(readOwnershipFrom(childDir), { project, parentId, childId })
    if (rec.roundState === 'cancelled') throw Object.assign(new Error(`子包 ${childId} 已取消（终态不可逆），不得失效重开`), { code: 'child_cancelled_terminal' })
    assertNotTerminalFrozen(specBase, childDir)
    if (rec.roundState === 'pending') return { changed: false, ownership: rec }
    if (rec.roundState === 'invalidated') return { changed: false, ownership: rec }
    if (rec.roundState !== 'delivered') return { changed: false, ownership: rec }
    const next = { ...rec, roundState: 'invalidated', invalidatedAt: now() }
    writeAtomicSync(ownPath, JSON.stringify(next, null, 2) + '\n')
    return { changed: true, ownership: next }
  })
}

/**
 * 取消子包当前交付轮次（终态冻结，不可逆）：持 master 锁内复核 expectRound、终态冻结守卫与
 * 已集成拦截（读父 master-branch.json integrated[] 只读），写 roundState='cancelled' 并保留
 * deliveryRoundId/cancelledAt/cancelReason。仅写 ownership；父 history 由命令层在锁外追加。
 * @returns {{ changed: boolean, ownership?: object, code?: string, error?: string, expected?: any, actual?: any, repo?: string|null, branch?: string|null }}
 */
function cancelChildDeliveryRound({ childDir, specBase, project, parentId, childId, reason, expectRound } = {}) {
  if (!childDir || !specBase || !project || !parentId || !childId) throw Object.assign(new Error('cancelChildDeliveryRound 缺参数'), { code: 'invalid_payload' })
  return withStrictLockSync({ kind: 'master', project, key: parentId, specBase, purpose: 'cancel-child-delivery-round' }, () => {
    const ownPath = join(childDir, 'master-ownership.json')
    let rec
    try {
      rec = assertOwnershipUsable(readOwnershipFrom(childDir), { project, parentId, childId })
    } catch (e) {
      return { changed: false, code: e.code || 'ownership_mismatch', error: e.message }
    }
    if (expectRound !== undefined && expectRound !== null && String(expectRound) !== String(rec.deliveryRoundId ?? '')) {
      return {
        changed: false, code: 'precondition_round_mismatch',
        error: `子包 ${childId} 当前轮次 ${rec.deliveryRoundId ?? '无'} ≠ 预期 ${expectRound}`,
        expected: expectRound, actual: rec.deliveryRoundId ?? null,
      }
    }
    const guard = childDeliveryTerminalGuard(specBase, basename(childDir))
    if (guard.frozen) return { changed: false, code: guard.code || 'child_delivery_frozen_parent_archived', error: guard.message }
    // 已集成拦截：读父 master-branch.json 必须在同一 master 锁内（D-015 并发窗口）
    const mbPath = join(specBase, 'changes', parentId, 'master-branch.json')
    if (existsSync(mbPath)) {
      let mb
      try { mb = JSON.parse(readFileSync(mbPath, 'utf8')) } catch (e) {
        return { changed: false, code: 'master_branch_corrupted', error: `master-branch.json 损坏：${mbPath}（${e && e.message ? e.message : e}）` }
      }
      if (mb && Array.isArray(mb.branches)) {
        const currentRound = rec.deliveryRoundId ?? null
        const mismatched = []
        for (const b of mb.branches) {
          if (!b || !Array.isArray(b.integrated)) continue
          for (const i of b.integrated) {
            if (!i || i.childId !== childId) continue
            const intRound = i.deliveryRoundId ?? null
            if (intRound === currentRound) {
              return {
                changed: false, code: 'cancel_child_integrated',
                error: `子包 ${childId} 轮次 ${rec.deliveryRoundId ?? '无'} 已集成到 ${b.name || '集成分支'}（repo=${b.repo || 'main'}）——先执行 master branch revert-child 回退，或整支 drop`,
                repo: b.repo ?? null, branch: b.name ?? null,
                integratedRound: intRound, currentRound,
              }
            }
            mismatched.push({ repo: b.repo ?? null, branch: b.name ?? null, integratedRound: intRound, currentRound })
          }
        }
        if (mismatched.length > 0) {
          const first = mismatched[0]
          const integratedRounds = [...new Set(mismatched.map((m) => m.integratedRound))]
          return {
            changed: false, code: 'cancel_child_integrated_round_mismatch',
            error: `子包 ${childId} 当前轮次 ${currentRound ?? '无'} 未集成，但父账本存在旧轮次集成记录（integratedRound=${integratedRounds.join(', ')}，repo=${first.repo ?? 'main'}，branch=${first.branch ?? '集成分支'}）——不得静默取消并隐瞒旧轮次残留代码；请先显式执行 master branch revert-child --expect-round ${currentRound ?? '<当前轮>'} --integrated-round <实际集成轮次> 回退旧轮次，再取消当前轮`,
            repo: first.repo, branch: first.branch,
            integratedRound: first.integratedRound, integratedRounds, currentRound,
          }
        }
      }
    }
    if (rec.roundState === 'cancelled') return { changed: false, ownership: rec }
    const next = { ...rec, roundState: 'cancelled', cancelledAt: now(), cancelReason: reason ?? null }
    writeAtomicSync(ownPath, JSON.stringify(next, null, 2) + '\n')
    return { changed: true, ownership: next }
  })
}

// ============ 已交付子包流程归属保护（Wave 7 / D-015@v1） ============

/**
 * flow 收编守卫（纯同步只读，唯一来源）：flow start/approve/reject 写 flow-state 前核对受管关系、真实流程身份与交付终态。
 * identifyManagedRelation not_managed → 非受管放行（普通变更行为不变）；父包角色目录（MASTER 父包自身）由交付边界拆分态前门处理；
 * mixed_role / 归属损坏不可读 / 父清单不可用 / 未列入父 active → fail-closed；roundState=delivered（含有效 deliveryRoundId）→ child_delivered_lane_frozen；
 * 进度库 execute 阶段 completed → child_run_path_completed；未交付骨架/在途 → 放行（合法未交付骨架仍可独立选择轻量或完整流程）。
 */
export function childFlowLaneAdmission(specBase, changeName, { cwd = null } = {}) {
  const base = { delivered: false, runPathCompleted: false }
  const changeDir = join(specBase, 'changes', changeName)
  let rel
  try { rel = identifyManagedRelation({ specBase, parentId: changeName, changeDir }) } catch (e) {
    return { managed: true, allowed: false, reasons: [`master_defect:${(e && e.code) || 'corrupted'}`], next: `受管关系识别异常（${e && e.message ? e.message : e}）——fail-closed，禁止启动/收编`, ...base }
  }
  if (rel.code === 'not_managed') return { managed: false, allowed: true, reasons: [], next: '', ...base }
  if (rel.code === 'mixed_role') return { managed: true, allowed: false, reasons: ['master_defect:mixed_role'], next: rel.message, ...base }
  if (rel.kind !== 'child') return { managed: false, allowed: true, reasons: [], next: '', ...base }
  const own = rel.childOwnership
  if (!own.record || typeof own.record !== 'object' || !own.record.parentId || !own.record.childId) {
    const why = own.state === 'unreadable' ? 'ownership_unreadable' : (/invalid_json|invalid_schema/.test(String(own.reason)) ? 'ownership_corrupted' : 'ownership_invalid')
    return { managed: true, allowed: false, reasons: [why], next: `子包归属凭据字段不全/损坏（${own.reason || ''}）：${join(changeDir, 'master-ownership.json')}——禁止启动/收编，请人工核实后重试`, ...base }
  }
  let master = null
  try { master = readMaster({ specBase, parentId: own.record.parentId, allowArchivedParent: true }) } catch (e) {
    return { managed: true, allowed: false, reasons: [`parent_master_unavailable:${(e && e.code) || 'master_corrupted'}`], next: `父包 ${own.record.parentId} 的 master.json 不可用（${(e && e.code) || e.message}）——子包不得启动/收编，请先恢复父包关系账本`, ...base }
  }
  const inActive = Boolean(master && master.active && (master.active.children || []).some((c) => String(c.id) === String(own.record.childId) && String(c.dir) === String(changeName)))
  if (!inActive) return { managed: true, allowed: false, reasons: [`child_not_in_active:${changeName}`], next: `子包「${changeName}」未列入父包 ${own.record.parentId} 的 active 清单（或父包未发布）——未正式发布骨架不得启动/收编，请回父包完成门处理`, ...base }
  const delivered = own.record.roundState === 'delivered' && Boolean(own.record.deliveryRoundId)
  const cancelled = own.record.roundState === 'cancelled'
  const progressFact = readProgressFacts(specBase, changeName)
  const progress = progressFact.status === 'ok' ? progressFact : null
  const runPathCompleted = Boolean(progress && Array.isArray(progress.stages) && progress.stages.some((s) => s.stage === 'execute' && s.status === 'completed'))
  const reasons = []
  if (cancelled) reasons.push('child_cancelled_lane_frozen')
  if (delivered) reasons.push('child_delivered_lane_frozen')
  if (runPathCompleted) reasons.push('child_run_path_completed')
  let next = reasons.length
    ? (cancelled
      ? `子包「${changeName}」已取消（终态冻结，deliveryRoundId=${own.record.deliveryRoundId || '无'}）——不得启动/收编改写流程归属（不写入 flow-state）；后续需求另立新变更`
      : `子包「${changeName}」已正式交付（deliveryRoundId=${own.record.deliveryRoundId || '无'}${runPathCompleted ? '，完整流程 execute 已完成' : ''}）——不得收编改写流程归属（不写入 flow-state）；后续需求另立新变更，原交付经父包联合验收与归档留档`)
    : ''
  // Wave 8 / D-016@v1（审查 P1-1 返修）：进入轻量跑道视作 brainstorm+plan 两阶段——按两阶段核依赖（与 checkAdmission 同源；
  // 实施依赖 execute 与归档依赖 archive 留给 flow done 入口/归档子步）
  if (reasons.length === 0) {
    const summary = inspectMaster(own.record.parentId, null, { specBase, cwd, project: own.record.project })
    const blocks = []
    for (const ph of ['brainstorm', 'plan']) {
      // changeDir 透传使父包 delivery-boundary.json 的待决复评冻结（affectedChildIds 命中）对 flow 入口同样生效（复核观察 3）
      const adm = checkAdmission(summary, 'child-start', { childId: own.record.childId, phase: ph, changeDir: summary.changeDir })
      if (!adm.allowed) blocks.push({ ph, reasons: adm.reasons, next: adm.next })
    }
    if (blocks.length) {
      for (const b of blocks) for (const r of b.reasons) if (!reasons.includes(r)) reasons.push(r)
      next = blocks.map((b) => b.next).join('；')
    }
  }
  return { managed: true, allowed: reasons.length === 0, reasons, next, delivered, runPathCompleted }
}

/** 归档前置联合证据重验（供 task-07 三入口统一守卫消费；纯读）。 */
/**
 * joint-acceptance.json 记录结构严格校验（对抗审查 P1-A：手造/残缺记录不得通过归档入口与终写重验）。
 * 以 inspectMaster 同源 summary 为独立依据：project/parentId、verdict 块（ok=true/accepted/计数齐全）、
 * childDeliveries 逐子包（childId/lane/轮次与 inspected 一致、证据引用结构合法）、QA/报告引用在场。
 */
export function validateJointRecord(j, summary, { parentId = null } = {}) {
  const reasons = []
  if (!j || typeof j !== 'object' || Array.isArray(j)) return ['joint_acceptance_corrupted']
  if (j.schemaVersion !== 1) reasons.push('joint_acceptance_schema_invalid')
  if (summary?.master && j.project !== summary.master.project) reasons.push(`joint_acceptance_project_mismatch:${j.project ?? '缺'}≠${summary.master.project}`)
  if (parentId && j.parentId !== parentId) reasons.push(`joint_acceptance_parent_mismatch:${j.parentId ?? '缺'}`)
  const cur = j.current
  if (!cur || typeof cur !== 'object') { reasons.push('joint_acceptance_current_missing'); return reasons }
  // T2 D-012@v1：四元组字段「存在时校验形态、缺失时容忍」（旧记录兼容）——merge-to-main 读侧对缺失 fail-closed
  for (const key of ['mainHeadAtJoint', 'integrationTipAtJoint']) {
    if (cur[key] === undefined) continue
    if (!cur[key] || typeof cur[key] !== 'object' || Array.isArray(cur[key])) reasons.push(`joint_four_tuple_invalid:${key}`)
    else for (const [repo, sha] of Object.entries(cur[key])) {
      if (!/^[a-f0-9]{40}$/.test(String(sha))) reasons.push(`joint_four_tuple_invalid:${key}:${repo}`)
    }
  }
  if (cur.childDeliveryRounds !== undefined) {
    if (!Array.isArray(cur.childDeliveryRounds)) reasons.push('joint_four_tuple_invalid:childDeliveryRounds')
    else for (const r of cur.childDeliveryRounds) {
      if (!r || typeof r.childId !== 'string' || typeof r.deliveryRoundId !== 'string') reasons.push('joint_four_tuple_invalid:childDeliveryRounds:entry')
    }
  }
  if (cur.evidenceRefs !== undefined) {
    if (!Array.isArray(cur.evidenceRefs)) reasons.push('joint_four_tuple_invalid:evidenceRefs')
    else for (const r of cur.evidenceRefs) {
      if (!r || typeof r.path !== 'string' || !/^[a-f0-9]{64}$/.test(String(r.sha256 || ''))) reasons.push('joint_four_tuple_invalid:evidenceRefs:entry')
    }
  }
  const v = cur.verdict
  if (!v || typeof v !== 'object' || v.ok !== true || v.status !== 'accepted') reasons.push('joint_acceptance_verdict_invalid')
  const required = (summary?.requiredChildren || []).filter((c) => c.required !== false)
  if (v && typeof v === 'object') {
    if (v.requiredChildren !== required.length) reasons.push(`joint_acceptance_count_mismatch:required=${v.requiredChildren}≠${required.length}`)
    if (v.deliveredChildren !== required.length) reasons.push(`joint_acceptance_count_mismatch:delivered=${v.deliveredChildren}≠${required.length}`)
  }
  if (typeof cur.parentQaRef !== 'string' || !/^[a-f0-9]{64}$/.test(String(cur.parentQaSha256 || ''))) reasons.push('parent_qa_missing')
  if (!Array.isArray(cur.acceptanceReportRefs) || cur.acceptanceReportRefs.length === 0) reasons.push('acceptance_report_refs_empty')
  const cds = Array.isArray(cur.childDeliveries) ? cur.childDeliveries : null
  if (!cds) { reasons.push('child_evidence_missing:all'); return reasons }
  if (cds.length !== required.length) reasons.push(`joint_acceptance_count_mismatch:deliveries=${cds.length}≠${required.length}`)
  for (const c of required) {
    const cd = cds.find((x) => x && (x.childId === c.childId || x.childDir === c.dir))
    if (!cd) { reasons.push(`child_evidence_missing:${c.dir}`); continue }
    if (cd.childId !== c.childId || cd.childDir !== c.dir) reasons.push(`joint_acceptance_child_identity:${c.dir}`)
    if (cd.lane !== c.lane) reasons.push(`joint_acceptance_lane_mismatch:${c.dir}:${cd.lane}≠${c.lane}`)
    if (cd.deliveryRoundId !== c.deliveryRoundId) reasons.push(`joint_round_stale:${c.dir}`)
    if (c.roundState !== 'delivered') reasons.push(`joint_round_not_delivered:${c.dir}`)
    if (!Array.isArray(cd.evidenceRefs) || cd.evidenceRefs.length === 0) reasons.push(`child_evidence_refs_empty:${c.dir}`)
    else for (const r of cd.evidenceRefs) {
      if (!r || typeof r.path !== 'string' || !r.path || typeof r.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(r.sha256)) { reasons.push(`child_evidence_ref_invalid:${c.dir}`); break }
    }
  }
  if (!Array.isArray(j.history)) reasons.push('joint_acceptance_history_invalid')
  return reasons
}

export function verifyJointBeforeArchive({ specBase, parentId, changeDir, project = null, ctx: extraCtx = {} } = {}) {
  const sb = specBase || ctxSpecBase(extraCtx)
  const ctx = { ...extraCtx, specBase: sb, project }
  const summary = inspectMaster(parentId, null, ctx)
  const reasons = []
  if (!summary.active) reasons.push('master_not_active')
  if (summary.defect?.code && summary.defect.code !== 'ok') reasons.push(`master_defect:${summary.defect.code}`)
  if (summary.pending) reasons.push('pending_revision_unconfirmed')
  if (summary.intent) reasons.push('apply_interrupted')
  const freeze = readBoundaryFreezeState(changeDir || join(sb, 'changes', parentId))
  if (freeze.hasPendingReassessment) reasons.push(`delivery_reassessment_pending:${freeze.targetRevision ?? '?'}`)
  const jointPath = join(sb, 'changes', parentId, 'joint-acceptance.json')
  if (!existsSync(jointPath)) reasons.push('joint_acceptance_missing')
  else {
    let j
    try { j = JSON.parse(readFileSync(jointPath, 'utf8')) } catch { reasons.push('joint_acceptance_corrupted'); j = null }
    if (j && summary.active) {
      if (!j.current || j.current.revision !== summary.active.revision || j.current.digest !== summary.active.digest) reasons.push('joint_acceptance_stale')
      else {
        // 记录结构严格校验（对抗审查 P1-A）：project/parentId/verdict/计数/子包 lane 与身份/证据引用结构
        for (const r of validateJointRecord(j, summary, { parentId })) reasons.push(r)
        const qa = verifyEvidenceRef(sb, { path: j.current.parentQaRef, sha256: j.current.parentQaSha256 }, ctx)
        if (!qa.ok) reasons.push(qa.reason)
        // Wave 7 / D-013@v1：当前有效父 QA 登记核验——旧 QA 文件在场且 SHA 一致不算有效；新登记（pass/fail）/丢失/指向错误一律失效
        for (const r of verifyParentQaCurrent(sb, parentId, j.current)) reasons.push(r)
        for (const r of j.current.acceptanceReportRefs || []) { const ck = verifyEvidenceRef(sb, r, ctx); if (!ck.ok) reasons.push(ck.reason) }
        // task-11 / D-012@v1：报告绑定重验——子包重开/轮次变化后旧报告即过期，不得再放行归档
        for (const rr of checkJointReportRefs(sb, j.current.acceptanceReportRefs || [], summary, {})) reasons.push(rr)
        const required = summary.requiredChildren
        const cds = j.current.childDeliveries || []
        for (const rc of summary.relationConflicts || []) reasons.push(rc)
        for (const c of required) {
          if (c.identityOk === false) { reasons.push(`child_identity_conflict:${c.dir}`); continue }
          if (!c.delivered) { reasons.push(`child_not_delivered:${c.dir}`); continue }
          const cd = cds.find((x) => x.childId === c.childId || x.childDir === c.dir)
          if (!cd) { reasons.push(`child_evidence_missing:${c.dir}`); continue }
          if (cd.deliveryRoundId !== c.deliveryRoundId) { reasons.push(`child_round_mismatch:${c.dir}`); continue }
          for (const r of cd.evidenceRefs || []) { const ck = verifyEvidenceRef(sb, r, ctx, { altAbs: qaAltForChild(sb, c.dir, r?.path) }); if (!ck.ok) reasons.push(`${c.dir}:${ck.reason}`) }
          // Wave 7 / D-013@v1：子包证据集合须与派生集合一一对应（自造自洽引用不算）
          for (const r of childEvidenceCoverage(sb, c, summary.active, cd)) reasons.push(r)
        }
      }
    }
  }
  // r6 D-028@v1：父包归档硬门（与准入/终写守卫/自愈/旁路 change-delete 同源）——当前集成交付未处置则拒绝归档
  for (const r of verifyDeliveriesDisposed({ specBase: sb, parentId, parentDir: changeDir || join(sb, 'changes', parentId), cwd: ctx.cwd || null }).reasons) reasons.push(r)
  // r8 D-032@v1：当前轮次交付证据裸形态（与合入门 verifyJointForMerge ⑧ 同 reason 字符串；disposed 内为 delivery_round_unintegrated: 前缀形态）
  // r9 D-035@v1：传 cwd——交付提交有效性（disposition）在归档门同源核验
  for (const r of verifyCurrentRoundIntegrated({ specBase: sb, parentId, parentDir: changeDir || join(sb, 'changes', parentId), cwd: ctx?.cwd || null }).reasons) reasons.push(r)
  return { ok: reasons.length === 0, reasons, summary }
}

/** 子包归属记录读取（只读辅助，供归档/状态查询）。 */
export function readChildOwnership(childDir) {
  return readOwnershipFrom(childDir)
}

/**
 * 合入前联合验收统一判定源（r7 D-030@v1；同步纯读、与仓无关——mergeToMain 主仓锁 ⊃ master 锁内跑一次，D-031@v1）。
 * 复用既有权威能力（禁止另写宽松 fallback）：inspectMaster 账本健康（活动/归档父目录、defect/pending/intent/relationConflicts）、
 * joint.current.revision/digest 时效、validateJointRecord 结构与 verdict、verifyParentQaCurrent 父 QA 当前登记、
 * checkJointReportRefs 报告绑定、verifyEvidenceRef 逐条证据 sha（子包证据经 qaAltForChild 归档留档回退）、
 * childEvidenceCoverage 派生集合覆盖；新增：必需子包集合与 childDeliveryRounds 按 childId 双向精确对应
 * （空/缺失/重复/多余/不在 active 清单一律拒）+ 逐必需子包身份（inspectChild 同源，已归档子包按归档目录计入——
 * 活动与归档并存为 identity_conflict）∧ delivered ∧ roundState=delivered ∧ 轮次一致。
 * 语义区分（D-031@v1）：本函数是「联验有效性」唯一源，git 四元组由调用方按仓另验（fourTupleCheck）；归档重验
 * verifyJointBeforeArchive 不含 git 锚（合入推进 main 后归档不得永久失效）——两入口共享本函数与 validateJointRecord 的 reason 字符串。
 * @returns {{ ok: boolean, code: 'merge_joint_invalid'|null, reasons: string[], summary: object, snapshot: { jointSha256: string|null, ownershipSha256: Record<string, string|null> } }}
 */
export function verifyJointForMerge({ specBase, parentId, cwd = null } = {}) {
  const sb = specBase || ctxSpecBase({ cwd })
  const ctx = { cwd: cwd || null, specBase: sb, project: null }
  const reasons = []
  const summary = inspectMaster(parentId, null, ctx)
  // ① 账本健康（inspectMaster 同源）
  if (!summary.active) reasons.push('master_not_active')
  if (summary.defect?.code && summary.defect.code !== 'ok') reasons.push(`master_defect:${summary.defect.code}`)
  if (summary.pending) reasons.push('pending_revision_unconfirmed')
  if (summary.intent) reasons.push('apply_interrupted')
  for (const rc of summary.relationConflicts || []) reasons.push(rc)
  // ①-bis 交付边界冻结（r7 审查返修 P2-B：与 acceptJoint/归档门/准入同源）——复评待确认或 C 应用待完成期间禁止推进默认分支；
  // 账本损坏 fail-closed 转 reason（不吞、不放行）
  try {
    const freeze = readBoundaryFreezeState(summary.changeDir || join(sb, 'changes', parentId))
    if (freeze.present && freeze.hasPendingReassessment) reasons.push(`delivery_reassessment_pending:${freeze.targetRevision ?? '?'}`)
    if (freeze.present && freeze.handoffStatus === 'pending_c_apply') reasons.push('delivery_handoff_pending_c_apply')
  } catch (e) { reasons.push((e && e.code) || 'boundary_file_corrupted') }
  // ①-ter 清单根锚（r7 审查返修 P2-A）：active 内容重算 digest 须等于存储 digest——master.json 手工篡改
  // （如翻转 children[].required 收窄联验范围）虽可令 joint/报告自洽，但与人工批准回执锚定的 digest 失配
  if (summary.active) {
    let recomputed = null
    try { recomputed = computeManifestDigest(summary.active) } catch { recomputed = null }
    if (recomputed !== summary.active.digest) reasons.push('master_manifest_tampered')
  }
  // 写前复核快照（D-031@v1）：joint 与各必需子包 ownership 原字节 sha256——mergeToMain 在 advanceDefaultBranch 前重算对比
  const safeSha = (p) => { try { return existsSync(p) ? sha256File(p) : null } catch { return null } }
  const jointPath = join(summary.changeDir || join(sb, 'changes', parentId), 'joint-acceptance.json')
  const snapshot = { jointSha256: safeSha(jointPath), ownershipSha256: {} }
  for (const c of summary.requiredChildren || []) snapshot.ownershipSha256[c.childId] = c.baseDir ? safeSha(join(c.baseDir, 'master-ownership.json')) : null
  const done = () => {
    const uniq = [...new Set(reasons)]
    return { ok: uniq.length === 0, code: uniq.length ? 'merge_joint_invalid' : null, reasons: uniq, summary, snapshot }
  }
  // ② joint 在场且可读
  if (!existsSync(jointPath)) { reasons.push('joint_acceptance_missing'); return done() }
  let j = null
  try { j = JSON.parse(readFileSync(jointPath, 'utf8')) } catch { reasons.push('joint_acceptance_corrupted') }
  if (!j || typeof j !== 'object') return done()
  // ③ 时效：revision/digest 对齐当前 active（子包重开/父清单变更后旧联验即过期）
  if (!summary.active || !j.current || j.current.revision !== summary.active.revision || j.current.digest !== summary.active.digest) reasons.push('joint_acceptance_stale')
  // ④ 结构严格校验（schema/project/parentId/verdict=accepted/计数/子包身份 lane 轮次/证据引用结构/QA/报告在场）
  for (const r of validateJointRecord(j, summary, { parentId })) reasons.push(r)
  const cur = j.current
  if (!cur || typeof cur !== 'object') return done()
  // ⑤ 证据有效：父 QA 当前登记 + 证据 sha（归档留档回退）+ 报告绑定
  for (const r of verifyParentQaCurrent(sb, parentId, cur)) reasons.push(r)
  const qa = verifyEvidenceRef(sb, { path: cur.parentQaRef, sha256: cur.parentQaSha256 }, ctx)
  if (!qa.ok) reasons.push(qa.reason)
  const reports = Array.isArray(cur.acceptanceReportRefs) ? cur.acceptanceReportRefs : []
  for (const r of reports) { const ck = verifyEvidenceRef(sb, r, ctx); if (!ck.ok) reasons.push(ck.reason) }
  for (const r of checkJointReportRefs(sb, reports, summary, {})) reasons.push(r)
  const altDirs = (summary.requiredChildren || []).map((c) => c.dir)
  const refsAll = Array.isArray(cur.evidenceRefs) ? cur.evidenceRefs : []
  for (const r of refsAll) {
    const altAbs = altDirs.flatMap((d) => qaAltForChild(sb, d, r?.path))
    const ck = verifyEvidenceRef(sb, r, ctx, { altAbs })
    if (!ck.ok) reasons.push(ck.reason)
  }
  // ⑤-bis 聚合证据集合精确对应（来源合法且完整——acceptJoint 聚合口径 :1088-1096 同源）：
  // current.evidenceRefs == {parentQaRef} ∪ acceptanceReportRefs ∪ designBasisRefs ∪ childDeliveries[].evidenceRefs 按 path 去重；
  // 空数组/缺项/混入任意来源引用一律拒（逐条 sha 校验对空集与自洽子集天然失明）
  const cds = Array.isArray(cur.childDeliveries) ? cur.childDeliveries : []
  {
    const expectedPaths = new Map() // normPath → 聚合登记 sha（供条目一致性比对）
    const addP = (p, sha) => { const k = normRef(p); if (typeof p === 'string' && p && k) { if (!expectedPaths.has(k)) expectedPaths.set(k, typeof sha === 'string' ? sha : null); else if (expectedPaths.get(k) == null && typeof sha === 'string') expectedPaths.set(k, sha) } }
    addP(cur.parentQaRef, cur.parentQaSha256)
    for (const r of reports) addP(r?.path, r?.sha256)
    // designBasisRefs 来源重派生（r7 审查返修 P3）：仅父包目录内四件套（与 acceptJoint 发现来源 DESIGN_BASIS_FILES 同口径）——`..` 越界/他包路径不进期望集
    const parentDirNorm = normRef(`changes/${parentId}/`)
    for (const r of Array.isArray(cur.designBasisRefs) ? cur.designBasisRefs : []) {
      const k = normRef(r?.path)
      const base = typeof r?.path === 'string' ? basename(r.path.replace(/\\/g, '/')) : ''
      if (!k || !k.startsWith(parentDirNorm) || !DESIGN_BASIS_FILES.includes(base)) { reasons.push(`joint_design_basis_invalid:${r?.path ?? ''}`); continue }
      addP(r.path, r.sha256)
    }
    for (const cd of cds) for (const r of Array.isArray(cd?.evidenceRefs) ? cd.evidenceRefs : []) addP(r?.path, r?.sha256)
    const actualPaths = new Map(refsAll.map((r) => [normRef(r?.path), r?.sha256]))
    for (const [p] of expectedPaths) if (!actualPaths.has(p)) reasons.push(`joint_evidence_incomplete:${p}`)
    for (const p of actualPaths.keys()) if (!expectedPaths.has(p)) reasons.push(`joint_evidence_unexpected:${p}`)
    // 条目一致性（r7 审查返修 P3）：childDeliveries[].evidenceRefs / 报告条目 sha 须与聚合同 path 条目一致（分叉即记录内部不自洽——归档门逐条可察，合入门同源）
    for (const cd of cds) for (const r of Array.isArray(cd?.evidenceRefs) ? cd.evidenceRefs : []) {
      const agg = actualPaths.get(normRef(r?.path))
      if (agg !== undefined && agg !== r?.sha256) reasons.push(`joint_evidence_entry_mismatch:${r?.path}`)
    }
    for (const r of reports) { const agg = actualPaths.get(normRef(r?.path)); if (agg !== undefined && agg !== r?.sha256) reasons.push(`joint_evidence_entry_mismatch:${r?.path}`) }
    for (const r of Array.isArray(cur.designBasisRefs) ? cur.designBasisRefs : []) { const agg = actualPaths.get(normRef(r?.path)); if (agg !== undefined && agg !== r?.sha256) reasons.push(`joint_evidence_entry_mismatch:${r?.path}`) } // 复审 P4-1：追溯字段同口径（不进放行判据，但记录内部不自洽须可察）
  }
  // ⑥ 必需子包集合精确对应（空集/缺失/重复/多余/不在 active 清单一律拒；可选子包不进联验）
  const required = summary.requiredChildren || []
  const rounds = Array.isArray(cur.childDeliveryRounds) ? cur.childDeliveryRounds : null
  if (!rounds || rounds.length === 0) {
    if (required.length > 0) reasons.push('joint_child_rounds_empty')
  } else {
    const seen = new Set()
    const reqIds = new Set(required.map((c) => c.childId))
    for (const r of rounds) {
      if (!r || typeof r.childId !== 'string') continue // 结构非法由 validateJointRecord 报 joint_four_tuple_invalid
      if (seen.has(r.childId)) reasons.push(`joint_child_rounds_duplicate:${r.childId}`)
      seen.add(r.childId)
      if (!reqIds.has(r.childId)) reasons.push(`joint_child_rounds_unknown:${r.childId}`)
    }
    for (const c of required) if (!seen.has(c.childId)) reasons.push(`joint_child_rounds_missing:${c.childId}`)
  }
  // ⑦ 逐必需子包：身份（inspectChild 同源——已归档子包按归档目录计入）∧ 交付 ∧ 轮次 ∧ 派生证据覆盖
  for (const c of required) {
    if (c.identityOk === false) reasons.push(`child_identity_conflict:${c.dir}`)
    if (!c.delivered) reasons.push(`child_not_delivered:${c.dir}`)
    if (c.roundState !== 'delivered') reasons.push(`joint_round_not_delivered:${c.dir}`)
    const r = rounds?.find((x) => x && x.childId === c.childId)
    if (r && r.deliveryRoundId !== c.deliveryRoundId) reasons.push(`joint_round_stale:${c.dir}`)
    const cd = cds.find((x) => x && x.childId === c.childId)
    if (cd) for (const rr of childEvidenceCoverage(sb, c, summary.active, cd)) reasons.push(rr)
  }
  // ⑧ 当前轮次交付证据（r8 D-032@v1 / FR-17）：⑦ 已比 joint 轮次 ↔ ownership 当前轮次，⑧ 补 ownership 当前轮次 ↔ 归属仓 integrated 当前条目
  // ——链路闭合。r2 已签发未 apply 时 joint/ownership 都是 r2 而集成分支只有 r1：此前无一处可察（独立复现 .runtime/logs/r8-repro.log）
  // r9 D-035@v1：传 cwd → CRI 按仓根消费判定源 disposition——integrated 当前条目脱链/不可读/分支缺失同样拒（独立复现 r9-repro P0-2）
  for (const r of verifyCurrentRoundIntegrated({ specBase: sb, parentId, parentDir: summary.changeDir || join(sb, 'changes', parentId), cwd }).reasons) reasons.push(r)
  return done()
}

export { cancelChildDeliveryRound }
