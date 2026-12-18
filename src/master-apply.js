/**
 * master-apply.js — 获批清单自动建包 / 修订增量应用（2026-12-14-master-lifecycle task-02，D-001@v1/D-003@v1/D-008@v1）。
 *
 * 流程：precheckApply（只读）→ withMasterEditContext(master 锁) → 锁内重校 expectedRevision=active.revision
 * → 按 childId 升序持 child 锁 + acquireDirClaim → recordApplyIntent → 独占建目录/归属 → 写四件套骨架与父回链
 * → 复核摘要 → publishApproved（master-manifest 唯一写）→ 释放凭据与锁。
 * master-apply.js 零直写 master.json，禁止 import src/index.js。
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomicSync } from './fs-atomic.js'
import { canonicalizeManifest, computeManifestDigest, validateDeliveryStructure, resolveCanonicalProjectIdentity } from './delivery-canonical.js'
import { withStrictLock, acquireDirClaim } from './delivery-lock.js'
import { assertSafeChangeName, assertDatedChangeName } from './change-name-guard.js'
import { childSkeleton, scaffoldBundleDigest, parentMasterOutline } from './change-scaffold.js'
import { readMaster, readApprovalRecord, withMasterEditContext, recordApplyIntent, publishApproved } from './master-manifest.js'
import { invalidateRelationsCache } from './master-relations.js'

const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i

function ctxSpecBase(ctx = {}) {
  return ctx.specBase || join(ctx.cwd || process.cwd(), '.sillyspec')
}

function conflict(code, message, extra = {}) {
  return { code, message: String(message || code), ...extra }
}

function isDir(p) {
  try { return statSync(p).isDirectory() } catch { return false }
}

function safeLstat(p) {
  try { return lstatSync(p) } catch { return null }
}

function readOwnership(childDir) {
  const p = join(childDir, 'master-ownership.json')
  if (!existsSync(p)) return { exists: false, record: null, reason: 'missing' }
  let raw
  try { raw = readFileSync(p, 'utf8') } catch (e) { return { exists: true, record: null, reason: `unreadable:${e.code || e.message}` } }
  let j
  try { j = JSON.parse(raw) } catch { return { exists: true, record: null, reason: 'invalid_json' } }
  if (!j || typeof j !== 'object' || Array.isArray(j) || j.schemaVersion !== 1) return { exists: true, record: null, reason: 'invalid_schema' }
  for (const k of ['project', 'parentId', 'childId']) if (typeof j[k] !== 'string' || !j[k]) return { exists: true, record: null, reason: `missing_${k}` }
  if (!Number.isInteger(j.publishedRevision) || j.publishedRevision <= 0) return { exists: true, record: null, reason: 'invalid_publishedRevision' }
  if (!Number.isInteger(j.roundSeq) || j.roundSeq < 0) return { exists: true, record: null, reason: 'invalid_roundSeq' }
  if (!['pending', 'delivered', 'invalidated', 'cancelled'].includes(j.roundState)) return { exists: true, record: null, reason: 'invalid_roundState' }
  return { exists: true, record: j, reason: null }
}

function ownershipMatches(rec, { project, parentId, childId, revision = null }) {
  if (!rec) return false
  if (rec.project !== project || rec.parentId !== parentId || rec.childId !== childId) return false
  if (revision !== null && rec.publishedRevision > revision) return false
  return true
}

function childDirs(manifest) {
  return (manifest.children || []).map((ch) => ({ id: String(ch.id || ''), dir: String(ch.dir || ''), chan: ch }))
}

function validateChildDir(dir) {
  const issues = []
  try { assertSafeChangeName(dir, '子包目录') } catch (e) { issues.push(e.message) }
  try { assertDatedChangeName(dir, '子包目录') } catch (e) { issues.push(e.message) }
  if (WINDOWS_RESERVED.test(dir)) issues.push(`子包目录「${dir}」为 Windows 保留名`)
  if (/[ .]$/.test(dir)) issues.push(`子包目录「${dir}」不得以空格或点结尾`)
  return issues
}

function existingChangesEntries(specBase) {
  const changesDir = join(specBase, 'changes')
  if (!isDir(changesDir)) return []
  try { return readdirSync(changesDir) } catch { return [] }
}

function checkParentMaster(specBase, parentId) {
  const mp = join(specBase, 'changes', parentId, 'MASTER.md')
  if (!existsSync(mp)) return null
  let head = ''
  try { head = readFileSync(mp, 'utf8').slice(0, 600) } catch (e) { return conflict('parent_master_unreadable', `无法读取父 MASTER.md：${e.code || e.message}`) }
  if (!/^master_schema:\s*v1\b/m.test(head)) return conflict('legacy_master_conflict', '父包存在无 master_schema: v1 头部的历史 MASTER.md——只读不接管，禁止自动建包或改写')
  return null
}

function approvalFieldsValid(approval, { project, parentId, revision, digest }) {
  if (!approval || typeof approval !== 'object' || Array.isArray(approval)) return false
  for (const k of ['project', 'parentId', 'questionId', 'answerRef']) if (typeof approval[k] !== 'string' || !approval[k]) return false
  if (!Number.isInteger(approval.revision) || approval.revision !== revision) return false
  if (typeof approval.digest !== 'string' || approval.digest !== digest) return false
  return approval.project === project && approval.parentId === parentId
}

/**
 * 只读预检：校验结构/身份/摘要/回执/目录占用/归档重名/大小写碰撞/保留名/历史 MASTER 冲突。
 * 无任何写盘副作用。
 */
export function precheckApply(manifest, approval, expectedRevision, ctx = {}) {
  const conflicts = []
  if (!manifest || typeof manifest !== 'object') return { ok: false, conflicts: [conflict('invalid_payload', 'manifest 缺失或非对象')] }
  const specBase = ctxSpecBase(ctx)
  let canon
  try { canon = canonicalizeManifest(manifest) } catch (e) { return { ok: false, conflicts: [conflict('invalid_payload', e.message)] } }
  const project = canon.project, parentId = canon.parentId, revision = canon.revision
  if (!specBase) conflicts.push(conflict('invalid_payload', '缺 specBase'))
  if (!project || !parentId || !Number.isInteger(revision) || revision <= 0) conflicts.push(conflict('invalid_payload', 'manifest 缺 project/parentId/revision'))
  if (project && ctx.project && project !== ctx.project) {
    conflicts.push(conflict('root_mismatch', `manifest.project=${project} ≠ 调用上下文 project=${ctx.project}（禁止跨项目复制账本建包）`))
  }
  if (project && ctx.cwd) {
    try {
      const canonicalProject = resolveCanonicalProjectIdentity({ cwd: ctx.cwd, specBase })
      if (canonicalProject !== project) conflicts.push(conflict('root_mismatch', `manifest.project=${project} ≠ 当前项目规范身份 ${canonicalProject}（禁止跨项目复制账本建包）`))
    } catch { /* 身份解析失败由后续路径校验/错误码处理 */ }
  }
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) conflicts.push(conflict('invalid_payload', 'expectedRevision 须为非负整数'))
  let digest = null
  try { digest = computeManifestDigest(manifest) } catch (e) { conflicts.push(conflict('invalid_payload', `摘要计算失败：${e.message}`)) }
  if (digest && !approvalFieldsValid(approval, { project, parentId, revision, digest })) conflicts.push(conflict('invalid_payload', 'approval 6 必填字段与 manifest/摘要不一致'))
  const struct = validateDeliveryStructure(canon)
  if (!struct.ok) conflicts.push(...struct.errors.map((e) => conflict('invalid_structure', e)))
  if (conflicts.length > 0) return { ok: false, conflicts }

  const changeDir = join(specBase, 'changes', parentId)
  if (!isDir(changeDir)) conflicts.push(conflict('parent_change_missing', `父变更目录不存在：${changeDir}`))
  const legacy = checkParentMaster(specBase, parentId)
  if (legacy) conflicts.push(legacy)

  // 父目录 approvals/r<N>.json 回执真实在场且与清单吻合
  let approvalRecord = null
  try {
    approvalRecord = readApprovalRecord({ specBase, parentId, revision })
    if (!approvalRecord) conflicts.push(conflict('approval_receipt_missing', `缺批准回执 approvals/r${revision}.json——未批准不得建包`))
    else if (!approvalFieldsValid(approvalRecord, { project, parentId, revision, digest })) conflicts.push(conflict('digest_mismatch', `批准回执与目标 r${revision} 摘要/身份不吻合`))
  } catch (e) {
    conflicts.push(conflict(e.code || 'master_corrupted', e.message))
  }

  let master = null
  try { master = readMaster({ specBase, parentId }) } catch (e) { conflicts.push(conflict(e.code || 'master_corrupted', e.message)) }
  if (master === null && conflicts.every((c) => c.code !== 'master_corrupted')) conflicts.push(conflict('master_pending_missing', 'master.json 缺失：未登记获批 pending，禁止建包'))
  if (master) {
    if (master.project !== project || master.parentId !== parentId) conflicts.push(conflict('root_mismatch', 'master.json 归属与清单不一致'))
    const activeRev = master.active ? master.active.revision : 0
    if (expectedRevision !== activeRev) conflicts.push(conflict('revision_conflict', `expectedRevision=${expectedRevision} ≠ 当前 activeRevision=${activeRev}`))
    const activeSame = master.active && master.active.revision === revision && master.active.digest === digest
    if (!activeSame) {
      if (!master.pending) conflicts.push(conflict('pending_missing', 'master.json 无 pending，禁止建包'))
      else if (master.pending.revision !== revision || master.pending.digest !== digest) conflicts.push(conflict('revision_conflict', '待应用 pending 的 revision/digest 与清单不一致'))
      else if (master.pending.project !== project || master.pending.parentId !== parentId) conflicts.push(conflict('root_mismatch', 'pending 归属与清单不一致'))
    }
    if (master.intent && (master.intent.revision !== revision || master.intent.digest !== digest)) {
      conflicts.push(conflict('apply_intent_conflict', `残留 intent 指向 r${master.intent.revision}，与本次 r${revision} 不一致——先按原修订恢复/核实`))
    }
    // 子包目录与归属检查
    const oldActiveChildren = new Map(((master.active && master.active.children) || []).map((c) => [String(c.id), String(c.dir)]))
    const seenChildIds = new Set()
    const existingEntries = existingChangesEntries(specBase)
    const lowerMap = new Map(existingEntries.map((e) => [e.toLowerCase(), e]))
    for (const ch of childDirs(canon)) {
      if (!ch.id) { conflicts.push(conflict('invalid_structure', 'children 含缺 id 子包')); continue }
      if (seenChildIds.has(ch.id)) conflicts.push(conflict('duplicate_child_id', `子包 id 重复：${ch.id}`))
      seenChildIds.add(ch.id)
      const dirIssues = validateChildDir(ch.dir)
      if (dirIssues.length) { conflicts.push(...dirIssues.map((m) => conflict('invalid_child_dir', m))); continue }
      // 大小写碰撞：changes 根已有同名忽略大小写但不同大小写项
      const exactEntry = existingEntries.find((e) => e === ch.dir)
      const ciEntry = lowerMap.get(ch.dir.toLowerCase())
      if (!exactEntry && ciEntry && ciEntry !== ch.dir) conflicts.push(conflict('case_collision', `子包目录「${ch.dir}」与已存在目录「${ciEntry}」仅大小写不同`))
      const oldDir = oldActiveChildren.get(ch.id)
      const isOldActiveDir = oldDir === ch.dir
      const archivePath = join(specBase, 'changes', 'archive', ch.dir)
      if (!isOldActiveDir && existsSync(archivePath)) conflicts.push(conflict('archive_name_collision', `归档目录已存在同名「${ch.dir}」`))
      const target = join(specBase, 'changes', ch.dir)
      const lst = safeLstat(target)
      if (lst) {
        if (lst.isSymbolicLink()) { conflicts.push(conflict('unsafe_path', `子包目录「${ch.dir}」为符号链接/联接，禁止越界接管`)); continue }
        if (!lst.isDirectory()) { conflicts.push(conflict('directory_occupied', `子包路径「${ch.dir}」已被非目录文件占用`)); continue }
        const own = readOwnership(target)
        if (isOldActiveDir) {
          if (!own.exists || !own.record) conflicts.push(conflict('ownership_missing', `已发布子包「${ch.dir}」缺少合法 master-ownership.json（${own.reason || '损坏'}）`))
          else if (!ownershipMatches(own.record, { project, parentId, childId: ch.id, revision })) conflicts.push(conflict('ownership_mismatch', `已发布子包「${ch.dir}」归属与父包/项目不一致`))
        } else if (own.exists) {
          if (!own.record || !ownershipMatches(own.record, { project, parentId, childId: ch.id, revision })) conflicts.push(conflict('directory_occupied', `目录「${ch.dir}」已存在且归属不属于本次建包`))
          // 归属吻合但目录已存在：仅当有匹配 intent（中断恢复）允许；否则已存在占用
          else if (!master.intent) conflicts.push(conflict('directory_exists_without_intent', `目录「${ch.dir}」已存在同归属骨架但无残留 intent——停止并人工核实`))
        } else if (!master.intent) {
          conflicts.push(conflict('directory_exists_without_ownership', `目录「${ch.dir}」已存在但无归属凭据——不接管，请人工核实`))
        }
      } else if (isOldActiveDir) {
        const alst = safeLstat(archivePath)
        if (!alst || alst.isSymbolicLink() || !alst.isDirectory()) conflicts.push(conflict('published_child_missing', `已发布子包「${ch.dir}」既不在 changes/ 也不在 archive/`))
        else {
          const own = readOwnership(archivePath)
          if (!own.exists || !own.record) conflicts.push(conflict('ownership_missing', `已归档子包「${ch.dir}」缺少合法 master-ownership.json（${own.reason || '损坏'}）`))
          else if (!ownershipMatches(own.record, { project, parentId, childId: ch.id, revision })) conflicts.push(conflict('ownership_mismatch', `已归档子包「${ch.dir}」归属与父包/项目不一致`))
        }
      }
    }
  }
  return { ok: conflicts.length === 0, conflicts, manifest: canon, digest, approvalRecord }
}

/** 生成单个子包的四件套 + 归属记录 + 确定性摘要（纯函数）。 */
export function generateSkeleton({ manifest, child, revision = manifest?.revision, digest = manifest?.digest, createdAt, author } = {}) {
  const parentId = manifest?.parentId
  const files = childSkeleton({ parentId, child, revision, createdAt, ...(author ? { author } : {}) })
  const ownership = {
    schemaVersion: 1,
    project: manifest.project,
    parentId: manifest.parentId,
    childId: String(child.id),
    publishedRevision: revision,
    roundSeq: 0,
    deliveryRoundId: null,
    roundState: 'pending',
    deliveredAt: null,
    invalidatedAt: null,
  }
  return { dir: String(child.dir), childId: String(child.id), files, ownership, bundleDigest: scaffoldBundleDigest(files), manifestDigest: digest }
}

/**
 * 中断后同版重入的补缺写入（调用方须已持 master/child 锁与目录 claim）：
 * 仅补缺失归属与版本可证缺项；已写内容一致保留，人工修改/归属冲突立即停止。
 */
export function patchMissing({ specBase, project, parentId, revision, manifest, child, createdAt, expectedDigest, author } = {}) {
  const sk = generateSkeleton({ manifest: { ...(manifest || {}), project: project ?? manifest?.project, parentId: parentId ?? manifest?.parentId, revision }, child, revision, createdAt, ...(author ? { author } : {}) })
  const conflicts = []
  if (expectedDigest && sk.bundleDigest !== expectedDigest) {
    return { status: 'conflict', written: [], dir: sk.dir, bundleDigest: sk.bundleDigest, conflicts: [conflict('intent_digest_mismatch', `重算骨架摘要 ${sk.bundleDigest.slice(0, 8)} ≠ intent 记录 ${String(expectedDigest).slice(0, 8)}（intent 或模板被篡改）`)] }
  }
  const target = join(specBase, 'changes', sk.dir)
  const lst = safeLstat(target)
  let freshlyCreated = false
  if (!lst) {
    try { mkdirSync(target) } catch (e) { return { status: 'conflict', written: [], dir: sk.dir, bundleDigest: sk.bundleDigest, conflicts: [conflict('mkdir_failed', `创建子包目录「${sk.dir}」失败：${e.code || e.message}`)] } }
    freshlyCreated = true
  } else {
    if (lst.isSymbolicLink() || !lst.isDirectory()) return { status: 'conflict', written: [], dir: sk.dir, bundleDigest: sk.bundleDigest, conflicts: [conflict('unsafe_path', `子包路径「${sk.dir}」不是安全目录`)] }
  }
  // 归属凭据：缺失则可补；在场必须与本次建包一致
  const own = readOwnership(target)
  if (own.exists) {
    if (own.reason || !ownershipMatches(own.record, { project: sk.ownership.project, parentId: sk.ownership.parentId, childId: sk.ownership.childId, revision })) {
      return { status: 'conflict', written: [], dir: sk.dir, bundleDigest: sk.bundleDigest, conflicts: [conflict('ownership_conflict', `目录「${sk.dir}」已有归属凭据但与本包不一致或损坏（${own.reason || '字段不匹配'}）`)] }
    }
  } else {
    writeAtomicSync(join(target, 'master-ownership.json'), JSON.stringify(sk.ownership, null, 2) + '\n')
    // 目录已存在（断点续建补归属）时目录名集合不变，关系索引指纹不会变化——显式失效缓存供父包身份识别即时可见（task-09）
    if (!freshlyCreated) { try { invalidateRelationsCache(specBase) } catch { /* 缓存失效失败 fail-open：下次成员变化重扫 */ } }
  }
  const written = []
  for (const [name, content] of Object.entries(sk.files)) {
    const fp = join(target, name)
    if (existsSync(fp)) {
      let cur = null
      try { cur = readFileSync(fp, 'utf8') } catch (e) { return { status: 'conflict', written, dir: sk.dir, bundleDigest: sk.bundleDigest, conflicts: [conflict('skeleton_unreadable', `在建骨架「${sk.dir}/${name}」不可读：${e.code || e.message}`)] } }
      if (cur !== content) {
        return { status: 'conflict', written, dir: sk.dir, bundleDigest: sk.bundleDigest, conflicts: [conflict('skeleton_modified', `在建骨架「${sk.dir}/${name}」被人工修改——停止补写、保留现场待核实`)] }
      }
    } else {
      writeAtomicSync(fp, content)
      written.push(name)
    }
  }
  // 最终复核摘要（以实际文件重算）
  const finalFiles = {}
  for (const name of Object.keys(sk.files)) finalFiles[name] = readFileSync(join(target, name), 'utf8')
  const actualDigest = scaffoldBundleDigest(finalFiles)
  if (expectedDigest && actualDigest !== expectedDigest) {
    return { status: 'conflict', written, dir: sk.dir, bundleDigest: actualDigest, conflicts: [conflict('skeleton_digest_mismatch', `落地后摘要 ${actualDigest.slice(0, 8)} 与 intent 记录不一致`)] }
  }
  const status = freshlyCreated ? 'created' : (written.length > 0 ? 'resumed' : 'existing')
  return { status, written, dir: sk.dir, bundleDigest: actualDigest, ownership: sk.ownership, conflicts: [] }
}

function normalizeChildrenForLocks(manifest) {
  const list = (manifest.children || []).map((ch) => ({ id: String(ch.id || ''), dir: String(ch.dir || '') }))
  return list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

async function withChildLocksAndClaims({ children, project, specBase }, fn) {
  const sorted = normalizeChildrenForLocks({ children })
  const acquireLevel = async (idx) => {
    if (idx >= sorted.length) {
      const claims = []
      try {
        for (const ch of sorted) claims.push(acquireDirClaim({ dirKey: ch.dir, specBase, purpose: 'master-apply-dir-claim' }))
        return await fn()
      } finally {
        for (let i = claims.length - 1; i >= 0; i--) { try { claims[i].release() } catch { /* 尽力释放 */ } }
      }
    }
    return await withStrictLock({ kind: 'child', project, key: sorted[idx].id, specBase, purpose: 'master-apply' }, () => acquireLevel(idx + 1))
  }
  return await acquireLevel(0)
}

function activeChildrenConsistent(specBase, active, { project, parentId }) {
  const conflicts = []
  for (const ch of active?.children || []) {
    const dir = String(ch.dir)
    const activeTarget = join(specBase, 'changes', dir)
    const archivedTarget = join(specBase, 'changes', 'archive', dir)
    const target = isDir(activeTarget) ? activeTarget : (isDir(archivedTarget) ? archivedTarget : null)
    if (!target) { conflicts.push(conflict('published_child_missing', `已发布子包目录缺失（changes/ 与 archive/ 均无）：${dir}`)); continue }
    const own = readOwnership(target)
    if (!own.exists || !own.record) conflicts.push(conflict('published_ownership_missing', `已发布子包「${dir}」缺归属凭据（${own.reason || '缺失'}）`))
    else if (!ownershipMatches(own.record, { project, parentId, childId: String(ch.id), revision: active.revision })) conflicts.push(conflict('published_ownership_mismatch', `已发布子包「${dir}」归属记录不吻合`))
  }
  return conflicts
}

/**
 * 唯一建包/修订增量应用入口：applyApproved(manifest, approval, expectedRevision, ctx) → ApplyResult。
 * 同版已发布重入只核对不重置；半途中断重入仅补缺；人工修改/归属不明停止保留现场。
 */
export async function applyApproved(manifest, approval, expectedRevision, ctx = {}) {
  const specBase = ctxSpecBase(ctx)
  const pre = precheckApply(manifest, approval, expectedRevision, ctx)
  if (!pre.ok) {
    return { ok: false, errorCode: pre.conflicts[0]?.code || 'precheck_failed', conflicts: pre.conflicts, created: [], reused: [], status: 'blocked', next: null }
  }
  const canon = pre.manifest
  const project = canon.project, parentId = canon.parentId, revision = canon.revision, digest = pre.digest
  const created = [], reused = []
  try {
    return await withMasterEditContext({ project, parentId, specBase, purpose: 'master-apply' }, async (token) => {
      // 锁内重读 master 并重校 expectedRevision（CAS）；与 precheck 间可能被并发推进
      let master
      try { master = readMaster({ specBase, parentId }) } catch (e) {
        return { ok: false, errorCode: e.code || 'master_corrupted', conflicts: [conflict(e.code || 'master_corrupted', e.message)], created, reused, status: 'blocked', next: null }
      }
      if (!master) return { ok: false, errorCode: 'master_pending_missing', conflicts: [conflict('master_pending_missing', 'master.json 缺失')], created, reused, status: 'blocked', next: null }
      const activeRev = master.active ? master.active.revision : 0
      if (expectedRevision !== activeRev) {
        return { ok: false, errorCode: 'revision_conflict', conflicts: [conflict('revision_conflict', `锁内重校：expectedRevision=${expectedRevision} ≠ activeRevision=${activeRev}`)], created, reused, status: 'blocked', next: null }
      }
      // 已发布同版重入：只核对不重置
      if (master.active && master.active.revision === revision && master.active.digest === digest && !master.pending) {
        const issues = activeChildrenConsistent(specBase, master.active, { project, parentId })
        if (issues.length) return { ok: false, errorCode: issues[0].code, conflicts: issues, created, reused, status: 'blocked', next: null }
        return { ok: true, status: 'already_applied', created: [], reused: (master.active.children || []).map((c) => String(c.dir)), conflicts: [], next: master.active }
      }
      if (!master.pending || master.pending.revision !== revision || master.pending.digest !== digest) {
        return { ok: false, errorCode: 'revision_conflict', conflicts: [conflict('revision_conflict', '锁内重读 pending 与目标 revision/digest 不一致')], created, reused, status: 'blocked', next: null }
      }
      const receipt = readApprovalRecord({ specBase, parentId, revision })
      if (!receipt || !approvalFieldsValid(receipt, { project, parentId, revision, digest })) {
        return { ok: false, errorCode: 'approval_receipt_missing', conflicts: [conflict('approval_receipt_missing', '批准回执缺失或不吻合')], created, reused, status: 'blocked', next: null }
      }
      if (master.intent && (master.intent.revision !== revision || master.intent.digest !== digest)) {
        return { ok: false, errorCode: 'apply_intent_conflict', conflicts: [conflict('apply_intent_conflict', '残留 intent 指向其他修订')], created, reused, status: 'blocked', next: null }
      }
      return await withChildLocksAndClaims({ children: canon.children, project, specBase }, async () => {
        const oldActiveById = new Map(((master.active && master.active.children) || []).map((c) => [String(c.id), String(c.dir)]))
        const startedAt = master.intent?.startedAt || ctx.createdAt || new Date().toISOString()
        // 计算本次需建/补缺的子包及骨架预期摘要
        const plan = []
        for (const ch of canon.children) {
          const id = String(ch.id), dir = String(ch.dir)
          const oldDir = oldActiveById.get(id)
          if (oldDir === dir) {
            plan.push({ ch, id, dir, mode: 'reuse' })
            continue
          }
          const sk = generateSkeleton({ manifest: canon, child: ch, revision, digest, createdAt: startedAt, author: ctx.author })
          plan.push({ ch, id, dir, mode: 'create', sk })
        }
        let intent = master.intent
        if (!intent) {
          const expected = {}
          for (const p of plan) if (p.mode === 'create') expected[p.id] = p.sk.bundleDigest
          intent = recordApplyIntent({ revision, digest, startedAt, expectedSkeletonDigests: expected }, { lockedContext: token })
        }
        const conflicts = []
        // 逐子包落地
        for (const p of plan) {
          if (p.mode === 'reuse') {
            const activeTarget = join(specBase, 'changes', p.dir)
            const archivedTarget = join(specBase, 'changes', 'archive', p.dir)
            const target = isDir(activeTarget) ? activeTarget : (isDir(archivedTarget) ? archivedTarget : null)
            if (!target) { conflicts.push(conflict('published_child_missing', `已有子包目录缺失：${p.dir}`)); continue }
            const own = readOwnership(target)
            if (!own.exists || !own.record || !ownershipMatches(own.record, { project, parentId, childId: p.id, revision })) {
              conflicts.push(conflict('ownership_conflict', `已有子包「${p.dir}」归属不符：${own.reason || '字段不匹配'}`)); continue
            }
            reused.push(p.dir)
            continue
          }
          const expDigest = intent.expectedSkeletonDigests?.[p.id]
          // 若残留 intent 未包含该新增子包（理论不应发生），按其确定性摘要补入前先验证必须存在
          if (!expDigest) { conflicts.push(conflict('intent_digest_mismatch', `intent.expectedSkeletonDigests 缺子包 ${p.id}`)); continue }
          if (expDigest !== p.sk.bundleDigest) { conflicts.push(conflict('intent_digest_mismatch', `子包 ${p.id} 重算骨架摘要与 intent 记录不一致`)); continue }
          const r = patchMissing({ specBase, project, parentId, revision, manifest: canon, child: p.ch, createdAt: startedAt, expectedDigest: expDigest, author: ctx.author })
          if (r.status === 'conflict' || r.conflicts.length) { conflicts.push(...r.conflicts); continue }
          if (r.status === 'existing') reused.push(p.dir)
          else created.push(p.dir)
        }
        if (conflicts.length) {
          return { ok: false, errorCode: conflicts[0].code, conflicts, created, reused, status: 'blocked', next: null }
        }
        // 新建/补写父 MASTER.md（仅缺失时；已存在 v1 不覆写）
        const mp = join(specBase, 'changes', parentId, 'MASTER.md')
        if (!existsSync(mp)) {
          const legacy = checkParentMaster(specBase, parentId)
          if (legacy) return { ok: false, errorCode: legacy.code, conflicts: [legacy], created, reused, status: 'blocked', next: null }
          writeAtomicSync(mp, parentMasterOutline({ parentId, manifest: canon, createdAt: startedAt, author: ctx.author }))
        }
        let active
        try {
          active = publishApproved({ project, parentId, revision, digest, specBase, approvalRef: `approvals/r${revision}.json`, ...(ctx.publishedAt ? { publishedAt: ctx.publishedAt } : {}) }, { lockedContext: token })
        } catch (e) {
          return { ok: false, errorCode: e.code || 'publish_failed', conflicts: [conflict(e.code || 'publish_failed', e.message)], created, reused, status: 'blocked', next: null }
        }
        return { ok: true, status: master.intent ? 'resumed_published' : 'written', created, reused, conflicts: [], next: active }
      })
    })
  } catch (e) {
    return { ok: false, errorCode: e.code || 'master_apply_failed', conflicts: [conflict(e.code || 'master_apply_failed', e.message)], created, reused, status: 'blocked', next: null }
  }
}
