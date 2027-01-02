/**
 * 交付证据共享模块（2026-12-20 r10 / D-040@v1）：子包交付面证据读取与存活性核验的**单一口径**。
 * 自 master-cli.js 原样抽出（blobId / readDeliveryEvidence / evaluateLiveness），供 master-cli（codeAvailable /
 * branch create 候选绑定 / attest / revalidate）与 master-branch-ops（verifyCurrentRoundIntegrated bootstrap 核验）同源消费——
 * 禁止两份 liveness 口径（r9 CRI 曾自造 bootstrap 核验读绑定上不存在的 base 字段，与生产写者契约分叉）。
 * 只读：不写 ref/账本/文件。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createHash } from 'node:crypto'
import yaml from 'js-yaml'
import { gitQuiet } from './git-helper.js'
import { readFlowState } from './flow-state.js'
import { runtimeStatePath } from './runtime-paths.js'
import { openDatabase } from './db-engine.js'

function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) }

function readJsonSafe(p) {
  try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null }
}

function gitOut(cwd, args) {
  try { return String(gitQuiet(cwd, args) ?? '').trim() } catch { return '' }
}

export function isDir(p) {
  try { return statSync(p).isDirectory() } catch { return false }
}

export function sha256File(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex')
}

export function relPosix(base, abs) {
  const r = relative(base, abs).replace(/\\/g, '/')
  return r
}

/** git 对象（blob/commit）id：`<rev>:<path>` 对象存在时返回其 hash，否则 null。内容指纹对比同源（blob id 等价于内容）。 */
export function blobId(repoRoot, rev, path) {
  if (!repoRoot || !rev || !path) return null
  const out = gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${rev}:${path}`])
  return out || null
}

/**
 * 子包交付面证据读取（活动目录优先/归档回退）：apply-manifest.json（T2 apply 产物，含 files/deleted/baseHash/branchTip/deliveryRoundId）
 * 或 change-patch.json（flow 收口产物，baseline..head 删除面按 diff 计算）。无证据 → kind:null。
 */
export function readDeliveryEvidence(specBase, childDir, repoRoot = null) {
  const activeDir = join(specBase, 'changes', childDir)
  const archivedDir = join(specBase, 'changes', 'archive', childDir)
  const changeDir = existsSync(activeDir) ? activeDir : (existsSync(archivedDir) ? archivedDir : null)
  if (!changeDir) return { kind: null, files: [], deleted: [], baseCommit: null, deleteFaceKnown: false }
  const manifestPath = join(changeDir, 'apply-manifest.json')
  if (existsSync(manifestPath)) {
    const m = readJsonSafe(manifestPath)
    if (!isPlainObject(m)) return { kind: 'apply-manifest', corrupted: true, files: [], deleted: [], baseCommit: null, deleteFaceKnown: false }
    const files = (Array.isArray(m.files) ? m.files : [])
      .map((e) => (typeof e === 'string' ? e : e?.path))
      .filter((x) => typeof x === 'string' && x)
    const deleted = (Array.isArray(m.deleted) ? m.deleted : [])
      .map((e) => (typeof e === 'string' ? e : e?.path))
      .filter((x) => typeof x === 'string' && x)
    return {
      kind: 'apply-manifest',
      files,
      deleted,
      baseCommit: typeof m.baseHash === 'string' && m.baseHash ? m.baseHash : null,
      deleteFaceKnown: Array.isArray(m.deleted),
      roundBound: typeof m.deliveryRoundId === 'string' ? m.deliveryRoundId : null,
      meta: m,
    }
  }
  const patchPath = join(changeDir, 'change-patch.json')
  if (existsSync(patchPath)) {
    const p = readJsonSafe(patchPath)
    if (!isPlainObject(p)) return { kind: 'change-patch', corrupted: true, files: [], deleted: [], baseCommit: null, deleteFaceKnown: false }
    const files = (Array.isArray(p.files) ? p.files : [])
      .map((e) => (typeof e === 'string' ? e : e?.path))
      .filter((x) => typeof x === 'string' && x)
    const baseCommit = typeof p.baseline === 'string' && p.baseline ? p.baseline : null
    const head = typeof p.head === 'string' && p.head ? p.head : null
    let deleted = []
    if (baseCommit && head) {
      const out = gitOut(repoRoot || join(specBase, '..'), ['diff', '--diff-filter=D', '--name-only', `${baseCommit}..${head}`])
      // r11 D-042@v1：删除面限定本子包交付面——diff 的整段 baseline..head 会包含其他变更的删除（删后恢复 → tip 存在 → 误判
      // delivery_delete_undone），只有 files 内的路径才算本子包交付的删除
      const fileSet = new Set(files)
      deleted = (out ? out.split(/\r?\n/).filter(Boolean) : []).filter((p) => fileSet.has(p))
    }
    return { kind: 'change-patch', files, deleted, baseCommit, deleteFaceKnown: true, head, roundBound: p.deliveryRoundId ?? null, meta: p }
  }
  return { kind: null, files: [], deleted: [], baseCommit: null, deleteFaceKnown: false }
}

/**
 * 交付面存活核验（D-011@v3 / D-033@v3）：只比 HEAD / M / base 三个 tree（不遍历历史、不按 revert 计数）。
 * 返回 { ok, reason, warnings }：任一 fail-closed → ok=false + reason（delivery_deleted:<f> 等）。
 */
export function evaluateLiveness({ specBase, childDir, evidenceCommit, repoRoot, defHead, baseCommitHint = null, evidence = null }) {
  const ev = evidence || readDeliveryEvidence(specBase, childDir, repoRoot)
  const warnings = []
  if (ev.corrupted) return { ok: false, reason: 'manifest_missing', warnings }
  if (ev.kind === null) return { ok: false, reason: 'manifest_missing', warnings }
  if (ev.files.length === 0 && ev.deleted.length === 0) return { ok: false, reason: 'empty_face', warnings }
  if (ev.kind === 'apply-manifest' && !ev.deleteFaceKnown) warnings.push('liveness_delete_face_unknown')
  const baseCommit = baseCommitHint || ev.baseCommit || null
  const M = evidenceCommit
  if (!M) return { ok: false, reason: 'binding_evidence_unresolved', warnings }
  // r11 D-042@v1：files∩deleted 的路径是删除交付（删除面），其是否被恢复由下方 deleted 循环判 delivery_delete_undone——
  // 不得在此按「HEAD 无该 blob」判 delivery_deleted（合法删除曾恒误判为交付丢失）
  const deletedSet = new Set(ev.deleted)
  for (const f of ev.files) {
    if (deletedSet.has(f)) continue
    const h = blobId(repoRoot, defHead, f)
    const mb = blobId(repoRoot, M, f)
    if (h === null) {
      if (mb !== null) return { ok: false, reason: `delivery_deleted:${f}`, warnings }
      // M 亦无该 blob（证据不一致）→ fail-closed
      return { ok: false, reason: `delivery_deleted:${f}`, warnings }
    }
    if (mb !== null && h === mb) continue // 存活
    // h ≠ M
    if (baseCommit) {
      const bb = blobId(repoRoot, baseCommit, f)
      if (bb !== null && h === bb) return { ok: false, reason: `delivery_reverted:${f}`, warnings }
      // r10 审查返修 P3（视角 A）：拆分 warning 语义——baseline 提交本身不可解析（gc 后，reverted 不可检测）vs 该文件在 baseline
      // 不存在（新增文件，恒命中；真实 T1/T2 每子包带 warning 无信号量）。仅前者是真正的核验盲区。
      if (bb === null) warnings.push(gitOut(repoRoot, ['rev-parse', '--verify', '--quiet', `${baseCommit}^{commit}`]) ? 'file_absent_at_baseline' : 'baseline_unresolvable')
    } else {
      warnings.push('baseline_unresolvable')
    }
    // 演进放行
  }
  for (const f of ev.deleted) {
    if (blobId(repoRoot, defHead, f) !== null) return { ok: false, reason: `delivery_delete_undone:${f}`, warnings }
  }
  return { ok: true, reason: null, warnings: [...new Set(warnings)] }
}

// ── 子包交付证据共享函数（2027-01-02-crossrepo-merge-integrated-gate）────────────────────────────────────
// 自 master-status.js 机械迁入（判定逻辑与文案逐字保持）：master-status.js 静态依赖 master-branch-ops.js，
// 后者不得静态回引 master-status.js（模块环）→ 共享函数落本叶子模块，inspectChild 与 CRI 跨仓直达核验
// （assessCrossRepoChildDelivery）同源消费。

/**
 * 进度库只读事实读取（四态，2026-12-30-master-status-consistency / D-004@v1）：
 *   { status:'ok', changeStatus, currentStage, stages } | { status:'no_db' } | { status:'no_row' } | { status:'read_error', error }
 * 四态让下游区分「库缺失 / 无行 / 读取异常 / 正常」——信息不可用不得默认判骨架。
 */
export function readProgressFacts(specBase, changeName) {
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
export function findStageReview(specBase, stage, changeName) {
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

function reviewPasses(review) {
  if (!review || typeof review !== 'object') return false
  if (review.specVerdict || review.qualityVerdict) {
    const sv = review.specVerdict === 'pass'
    const qv = review.qualityVerdict === undefined ? true : review.qualityVerdict === 'pass'
    return sv && qv
  }
  return review.verdict === 'pass'
}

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

// flow done 已登记的完整子步集（轻量收口链 artifacts→contract→acceptance→ledger→patch→review→probes→distill→archive→events）：
// 「全 done」须核心子步全部在场且为 done——中途失败/升厚未完成的 flow-state 只记录已完成子步，缺席键不得视作 done（E2E-5 实证）
const FLOW_CORE_SUBSTEPS = ['artifacts', 'contract', 'acceptance', 'ledger', 'patch', 'review', 'probes', 'distill', 'archive', 'events']

const SUBSTEP_KEYS_MANIFEST = ['artifacts', 'contract', 'ledger', 'acceptance', 'patch', 'risk-recheck', 'review', 'probes', 'distill', 'archive', 'events']
// 归档后生命周期子步（旧锚签发早于这两步落盘；anchor 缺席时现值 done 合法，其余键不豁免）
const POST_ANCHOR_SUBSTEPS = new Set(['archive', 'events'])

export function lighterSubstepsAllDone(flowState) {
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

/** 归档留档的 execute QA 副本（完整子包归档时由归档守卫从 .runtime/stage-reviews 复制进变更目录，随目录留存）。 */
const PRESERVED_QA_FILE = 'execute-qa-review.json'

export function readPreservedQa(specBase, baseDir) {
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
 * 归档锚（archive-manifest.json，2026-12-30 D-021@v1 防手改锚）语义一致性校验（自 inspectChild 内联块抽出共享）：
 * manifest 在场时 flow-state 语义字段（substeps + risk_recheck.status）须与签发锚一致；缺失（legacy 归档/签发失败）不追加约束。
 * 文案与 master-status inspectChild 逐字一致。@returns {{ ok: boolean, blockers: string[] }}
 */
export function checkArchiveManifest(archivedDir) {
  const blockers = []
  let ok = true
  const manifestPath = join(archivedDir, 'archive-manifest.json')
  if (!existsSync(manifestPath)) return { ok, blockers }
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
      ok = false
      blockers.push('归档 flow-state 与 archive-manifest.json 签发锚不一致（substeps/risk_recheck 语义字段在归档后被改动——D-021@v1 防手改锚，不得以手改翻转交付判定）')
    } else if (mf.escalated_from_micro && mf.risk_recheck_status !== 'done') {
      ok = false
      blockers.push(`归档锚记录升档风险复核未完成（risk_recheck_status=${mf.risk_recheck_status}）——半残归档不计交付（D-021@v1）`)
    }
  } catch {
    ok = false
    blockers.push('archive-manifest.json 解析失败——按锚不一致处理（D-021@v1）')
  }
  return { ok, blockers }
}

/**
 * 跨仓直达交付子包证据核验（2027-01-02-crossrepo-merge-integrated-gate）：verifyCurrentRoundIntegrated 对跨仓子包
 * （master-repos.json childRepos 首个非 main 归属仓）缺 integrated[] 当前条目时的替代判定——判据与 master-status.js
 * inspectChild 的跨仓 delivered 同源（lane 判定 + 证据齐备；子仓真实 specBase = <子仓根>/.sillyspec）：
 *   lightweight：归档目录（无活动目录）+ flow-state 子步全 done + close-receipt.md + change-patch.json + archive-manifest 语义锚一致；
 *   full：execute 完成（子仓进度库 stages execute completed，或已归档且留档 QA pass 推定）+ execute QA review pass（当前有效登记/归档留档）。
 * 只读纯同步。@returns {{ ok: boolean, lane: string|null, basis: string|null, evidence: object }}
 */
export function assessCrossRepoChildDelivery({ childSpecBase, childDir, roundState = null, deliveryRoundId = null } = {}) {
  const evidence = { activeExists: false, archivedExists: false, progress: 'no_specbase' }
  if (!childSpecBase || !isDir(childSpecBase)) return { ok: false, lane: null, basis: 'specbase_unavailable', evidence }
  const activeDir = join(childSpecBase, 'changes', childDir)
  const archivedDir = join(childSpecBase, 'changes', 'archive', childDir)
  const activeExists = isDir(activeDir)
  const archivedExists = isDir(archivedDir)
  evidence.activeExists = activeExists
  evidence.archivedExists = archivedExists
  // 与 inspectChild 同口径：活动与归档目录并存时证据只取活动目录（不回落归档目录）
  const baseDir = activeExists ? activeDir : (archivedExists ? archivedDir : null)
  if (!baseDir) return { ok: false, lane: null, basis: 'dir_missing', evidence }
  const flowState = readFlowState(baseDir)
  const progressFact = readProgressFacts(childSpecBase, childDir)
  evidence.progress = progressFact.status
  const progress = progressFact.status === 'ok' ? progressFact : null
  let runtimeQa = null
  if (activeExists) {
    const curQa = resolveCurrentExecuteQa(childSpecBase, childDir)
    if (curQa.state === 'ok') runtimeQa = { pass: curQa.qa.pass, specVerdict: curQa.qa.specVerdict, qualityVerdict: curQa.qa.qualityVerdict }
    else if (curQa.state !== 'missing') runtimeQa = { pass: false }
  }
  const preservedQa = (!activeExists && archivedExists) ? readPreservedQa(childSpecBase, archivedDir) : null
  const qaReview = runtimeQa || preservedQa
  const dbExecuteCompleted = Boolean(progress && Array.isArray(progress.stages) && progress.stages.some((s) => s.stage === 'execute' && s.status === 'completed'))
  const archivedExecuteCompleted = Boolean(!progress && archivedExists && !activeExists && roundState === 'delivered' && deliveryRoundId && preservedQa?.pass)
  const executeCompleted = dbExecuteCompleted || archivedExecuteCompleted
  const runPathStarted = Boolean(progress && Array.isArray(progress.stages) && progress.stages.some((s) => (s.stage === 'plan' || s.stage === 'execute') && typeof s.status === 'string' && s.status !== 'pending'))
  const substepsDone = lighterSubstepsAllDone(flowState)
  let lane = 'undecided'
  if (flowState && substepsDone) lane = 'lightweight'
  else if (executeCompleted || qaReview || runPathStarted) lane = 'full'
  else if (flowState) lane = 'lightweight'
  const closePatchOk = archivedExists && !activeExists && existsSync(join(archivedDir, 'close-receipt.md')) && existsSync(join(archivedDir, 'change-patch.json'))
  const manifestCheck = archivedExists ? checkArchiveManifest(archivedDir) : { ok: true, blockers: [] }
  evidence.substepsDone = substepsDone
  evidence.closePatchOk = closePatchOk
  evidence.manifestOk = manifestCheck.ok
  evidence.executeCompleted = executeCompleted
  evidence.qaPass = Boolean(qaReview && qaReview.pass)
  if (lane === 'lightweight') {
    if (!archivedExists) return { ok: false, lane, basis: 'not_archived', evidence }
    if (!closePatchOk) return { ok: false, lane, basis: 'close_patch_missing', evidence }
    if (!substepsDone) return { ok: false, lane, basis: 'substeps_incomplete', evidence }
    if (!manifestCheck.ok) return { ok: false, lane, basis: 'manifest_mismatch', evidence }
    return { ok: true, lane, basis: null, evidence }
  }
  if (lane === 'full') {
    if (!executeCompleted) return { ok: false, lane, basis: 'execute_incomplete', evidence }
    if (!qaReview) return { ok: false, lane, basis: 'qa_missing', evidence }
    if (!qaReview.pass) return { ok: false, lane, basis: 'qa_not_pass', evidence }
    return { ok: true, lane, basis: null, evidence }
  }
  return { ok: false, lane: 'undecided', basis: 'lane_undecided', evidence }
}
