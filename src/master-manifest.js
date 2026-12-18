/**
 * master-manifest.js — C 域 master.json / approvals/r<N>.json 唯一写者（2026-12-14-master-lifecycle task-01，D-003@v1/D-008@v1）。
 *
 * 职责（design.md §1）：
 *   - master.json 全部写操作（submitApprovedPending / cancelPendingRevision / recordApplyIntent / publishApproved）集中在本模块；
 *     其他模块（master-apply / master-status / 阶段门）只读或经委托接口修改，禁止直写 master.json。
 *   - B→C 三项冻结契约（submitApprovedPending / cancelPendingRevision / inspectMasterRevision）逐字段、逐错误码对齐 B D-012@v1。
 *   - 唯一复用 B 共享底座：src/delivery-canonical.js（摘要/规范化/结构校验）与 src/delivery-lock.js（严格 O_EXCL 短锁）。
 *   - 锁序：本模块只取 master 锁；不得在调用方已持 master 锁的状态下重复进入（同键重入由 delivery-lock 抛 lock_order_violation）。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { writeAtomicSync } from './fs-atomic.js'
import { canonicalizeManifest, computeManifestDigest, validateDeliveryStructure } from './delivery-canonical.js'
import { withStrictLock, LockError } from './delivery-lock.js'
import { assertSafeChangeName } from './change-name-guard.js'
import { readOwnershipEvidence, findChildOwnershipForParent } from './master-relations.js'

const MASTER_SCHEMA_VERSION = 1
const HEX64 = /^[a-f0-9]{64}$/
const now = () => new Date().toISOString()

class MasterError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.name = 'MasterError'
    this.code = code
    Object.assign(this, extra)
  }
}

function sleepSync(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) } catch { /* 退化 */ }
}

function changeDirFor(specBase, parentId) { return join(specBase, 'changes', parentId) }
export function masterPathFor(specBase, parentId) { return join(changeDirFor(specBase, parentId), 'master.json') }
export function approvalPathFor(specBase, parentId, revision, { dir = null } = {}) { return join(dir || changeDirFor(specBase, parentId), 'approvals', `r${revision}.json`) }

function lockSpec(specBase, project, parentId, purpose) {
  return { kind: 'master', project, key: parentId, specBase, purpose: purpose || 'master-manifest' }
}

function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) }

function validManifestFields(m) {
  if (!isPlainObject(m)) return false
  if (typeof m.project !== 'string' || !m.project) return false
  if (typeof m.parentId !== 'string' || !m.parentId) return false
  if (!Number.isInteger(m.revision) || m.revision <= 0) return false
  for (const k of ['items', 'children', 'dependencies', 'contracts']) if (!Array.isArray(m[k])) return false
  return true
}

function corruptedError(message) {
  return Object.assign(new MasterError('master_corrupted', message), { defectState: 'corrupted' })
}

/** 读写原始 master（不抛锁层；缺文件返回 null；损坏抛 MasterError 带 defectState=corrupted|unreadable）。 */
function readMasterRaw(specBase, parentId, { retry = false, dir = null } = {}) {
  const p = dir ? join(dir, 'master.json') : masterPathFor(specBase, parentId)
  const attempts = retry ? 4 : 1
  let lastErr = null
  for (let i = 0; i < attempts; i++) {
    try {
      const raw = readFileSync(p, 'utf8')
      let j
      try { j = JSON.parse(raw) } catch { throw corruptedError(`master.json 非法 JSON：${p}`) }
      if (!isPlainObject(j) || j.schemaVersion !== MASTER_SCHEMA_VERSION) {
        throw corruptedError(`master.json 结构非法（schemaVersion 须为 ${MASTER_SCHEMA_VERSION}）：${p}`)
      }
      if (typeof j.project !== 'string' || !j.project || typeof j.parentId !== 'string' || !j.parentId) {
        throw corruptedError(`master.json 缺 project/parentId：${p}`)
      }
      if (!Number.isInteger(j.maxSeenRevision) || j.maxSeenRevision < 0) {
        throw corruptedError(`master.json maxSeenRevision 非法：${p}`)
      }
      if (j.active !== null && !validManifestFields(j.active)) throw corruptedError(`master.json active 清单字段非法：${p}`)
      if (j.pending !== null && !validManifestFields(j.pending)) throw corruptedError(`master.json pending 清单字段非法：${p}`)
      if (j.intent !== null && !isPlainObject(j.intent)) throw corruptedError(`master.json intent 非法：${p}`)
      if (!Array.isArray(j.history)) throw corruptedError(`master.json history 非数组：${p}`)
      return j
    } catch (e) {
      if (e && e.code === 'ENOENT') {
        lastErr = e
        if (i + 1 < attempts) { sleepSync(5); continue }
        return null
      }
      if (e instanceof MasterError) throw e
      // 非 ENOENT 的读取异常（EACCES/EISDIR/EMFILE…）：与「确实不存在」「内容损坏」区分，fail-closed 同向
      throw Object.assign(new MasterError('master_corrupted', `master.json 读取失败（${e && e.code ? e.code : e}）：${p}`), { defectState: 'unreadable', cause: e })
    }
  }
  if (lastErr) return null
  return null
}

/** 父包目录解析：活动 changes/<parentId>/ 优先；父包已归档（子包后归档场景）回退 changes/archive/<parentId>/（仅子包侧读父包时启用）。 */
export function resolveParentDir(specBase, parentId, { allowArchivedParent = false } = {}) {
  const active = changeDirFor(specBase, parentId)
  if (existsSync(join(active, 'master.json')) || isDir(active)) return { dir: active, archived: false }
  if (allowArchivedParent) {
    const archived = join(specBase, 'changes', 'archive', parentId)
    if (isDir(archived)) return { dir: archived, archived: true }
  }
  return { dir: active, archived: false }
}

function isDir(p) { try { return statSync(p).isDirectory() } catch { return false } }

/** 公开只读接口：读 master.json（缺文件 null；损坏抛 master_corrupted）。allowArchivedParent：父包已归档时回退归档目录读。 */
export function readMaster({ specBase, parentId, allowArchivedParent = false } = {}) {
  if (!specBase || !parentId) throw new MasterError('invalid_payload', 'readMaster 需要 specBase/parentId')
  const m = readMasterRaw(specBase, parentId, { retry: true })
  if (m !== null || !allowArchivedParent) return m
  const { dir, archived } = resolveParentDir(specBase, parentId, { allowArchivedParent: true })
  if (!archived) return null
  return readMasterRaw(specBase, parentId, { retry: true, dir })
}

function emptyMaster(project, parentId) {
  return {
    schemaVersion: MASTER_SCHEMA_VERSION, project, parentId,
    maxSeenRevision: 0, active: null, pending: null, intent: null, history: [],
  }
}

function listApprovalFiles(specBase, parentId, { dir = null } = {}) {
  const d = dir ? join(dir, 'approvals') : join(changeDirFor(specBase, parentId), 'approvals')
  if (!existsSync(d)) return []
  try { return readdirSync(d).filter((f) => /^r\d+\.json$/.test(f)).sort() } catch { return [] }
}

/** approvals/ 三态探测：missing（目录确实不存在）/ present（含 r<N>.json）/ unreadable（目录在场但不可列）/ empty（目录在场无回执）。 */
function probeApprovals(specBase, parentId, { dir = null } = {}) {
  const d = dir ? join(dir, 'approvals') : join(changeDirFor(specBase, parentId), 'approvals')
  if (!existsSync(d)) return { state: 'missing', files: [], reason: 'missing', dir: d }
  let entries
  try { entries = readdirSync(d) } catch (e) { return { state: 'unreadable', files: [], reason: `unreadable:${(e && e.code) || e}`, dir: d } }
  const files = entries.filter((f) => /^r\d+\.json$/.test(f)).sort()
  return { state: files.length > 0 ? 'present' : 'empty', files, reason: null, dir: d }
}

function hasAnyApproval(specBase, parentId) { return listApprovalFiles(specBase, parentId).length > 0 }

/**
 * 受管关系唯一识别源（task-09 / D-009@v1，纯同步只读）：三源证据各自三态后给出分类码。
 *   - master：missing（确实不存在）/ corrupted（非法 JSON 或结构）/ unreadable（EACCES、EISDIR 等读取异常）/ present
 *   - approvals：missing / present / empty / unreadable
 *   - relation：指向本父包的子包归属（活动 changes/ 各子目录 与 changes/archive/ 各子目录；经 master-relations 指纹缓存，普通变更零全量扫描）
 *   - childOwnership：本目录自身 master-ownership.json（本变更作为子包的证据）
 *   - joint：本目录 joint-acceptance.json 在场（仅在 master/approvals 皆缺时作为「清单丢失」证据）
 * code ∈ not_managed | parent_active | approval_without_master | parent_relation_lost | joint_without_master |
 *        master_corrupted | master_unreadable | approvals_unreadable | child_ownership | child_ownership_corrupted | child_ownership_unreadable
 * 识别只阻断不写盘：任何非 not_managed 均不得当普通变更放行；禁止从目录反向重建批准关系。
 */
export function identifyManagedRelation({ specBase, parentId, changeDir = null } = {}) {
  if (!specBase || !parentId) throw new MasterError('invalid_payload', 'identifyManagedRelation 缺 specBase/parentId')
  assertSafeChangeName(parentId, 'parentId')
  const dir = changeDir || changeDirFor(specBase, parentId)
  // ① master.json 三态
  let master = { state: 'missing', record: null, reason: 'missing', path: join(dir, 'master.json') }
  try {
    const m = readMasterRaw(specBase, parentId, { retry: false, dir })
    if (m) master = { state: 'present', record: m, reason: null, path: join(dir, 'master.json') }
  } catch (e) {
    master = { state: e.defectState === 'unreadable' ? 'unreadable' : 'corrupted', record: null, reason: e.message, path: join(dir, 'master.json') }
  }
  // ② approvals/ 三态
  const approvals = probeApprovals(specBase, parentId, { dir })
  // ③ 指向本父包的子包归属（活动 + 归档）
  let relation = { state: 'none', children: [], reason: null }
  try {
    const kids = findChildOwnershipForParent(specBase, parentId)
    relation = { state: kids.length > 0 ? 'present' : 'none', children: kids.map((k) => ({ dir: k.dir, archived: k.archived, state: k.state, childId: k.record?.childId ?? null })), reason: kids.unreadable ? 'relations_dir_unreadable' : null }
    if (kids.unreadable && kids.length === 0) relation.state = 'unreadable'
  } catch (e) {
    relation = { state: 'unreadable', children: [], reason: `relations_scan_failed:${(e && e.code) || e}` }
  }
  // ④ 本目录自身归属 / 联合验收记录
  const own = readOwnershipEvidence(join(dir, 'master-ownership.json'))
  const childOwnership = { state: own.state === 'missing' ? 'missing' : (own.state === 'ok' ? 'present' : own.state), record: own.record, reason: own.reason }
  const jointPath = join(dir, 'joint-acceptance.json')
  const joint = { state: existsSync(jointPath) ? 'present' : 'missing', path: jointPath }
  // 分类（优先级：损坏/不可读 > 角色混用 > 本目录作为子包 > 清单在场 > 回执在场 > 联验记录在场 > 子包归属 > 无关系）
  // 角色混用（对抗审查 P0-A / 终轮 P1-1 洗白变体）：同一目录既持父包证据（master.json/approvals/joint 或 **任一子包归属指向本目录**）
  // 又持本目录 master-ownership.json——父包与子包身份不可能并存，一律 fail-closed（mixed_role）；
  // 「删清单/回执/联验后植入归属洗白为子包」形态由 relation.state==='present' 兜住，消费方不得因归属在场而走子包分支
  const mixed = childOwnership.state !== 'missing' && (master.state !== 'missing' || approvals.state !== 'missing' || joint.state === 'present' || relation.state === 'present' || relation.state === 'unreadable')
  let code
  if (master.state === 'unreadable') code = 'master_unreadable'
  else if (master.state === 'corrupted') code = 'master_corrupted'
  else if (approvals.state === 'unreadable') code = 'approvals_unreadable'
  else if (mixed) code = 'mixed_role'
  else if (childOwnership.state === 'corrupted' && master.state !== 'present') code = 'child_ownership_corrupted'
  else if (childOwnership.state === 'unreadable' && master.state !== 'present') code = 'child_ownership_unreadable'
  else if (master.state === 'present') code = 'parent_active'
  else if (approvals.state === 'present' || approvals.state === 'empty') code = 'approval_without_master' // approvals/ 目录在场却无清单：回执可能已被删除，fail-closed 同判
  else if (joint.state === 'present') code = 'joint_without_master'
  else if (childOwnership.state === 'present') code = 'child_ownership'
  else if (relation.state === 'present') code = 'parent_relation_lost'
  else if (relation.state === 'unreadable') code = 'parent_relation_lost'
  else code = 'not_managed'
  const kind = (master.state === 'present' || ['mixed_role', 'approval_without_master', 'parent_relation_lost', 'joint_without_master', 'master_unreadable', 'master_corrupted', 'approvals_unreadable'].includes(code))
    ? 'parent'
    : (code.startsWith('child_ownership') ? 'child' : 'none')
  const messages = {
    not_managed: '未建立 master 关系（无清单/回执/归属）',
    mixed_role: `目录同时持有父包证据（master.json/approvals/joint）与 master-ownership.json——父包与子包身份不可并存（疑似植入/错位），一律阻断核实`,
    parent_active: 'master.json 在场（父包）',
    approval_without_master: approvals.state === 'present'
      ? `存在批准回执（${approvals.files.join('、')}）但 master.json 缺失（approval_without_master）——禁止当普通变更放行，请从可靠备份恢复 master.json 后复核`
      : `approvals/ 目录在场但无任何 r<N>.json 回执且 master.json 缺失（approval_without_master）——回执可能已被删除，禁止当普通变更放行，请从可靠备份恢复后复核`,
    parent_relation_lost: `存在指向父包 ${parentId} 的子包 master-ownership.json（${relation.children.map((c) => `${c.archived ? 'archive/' : ''}${c.dir}`).join('、') || '扫描异常'}），但父包 master.json 与 approvals/ 均缺失（清单与回执双灭失）——阻断核实恢复，禁止从目录反向重建批准关系`,
    joint_without_master: 'joint-acceptance.json 在场但 master.json 与 approvals/ 均缺失——清单丢失，阻断核实恢复',
    master_corrupted: `master.json 损坏：${master.reason}`,
    master_unreadable: `master.json 不可读（${master.reason}）——与确实不存在区分，fail-closed`,
    approvals_unreadable: `approvals/ 目录不可读（${approvals.reason}）——fail-closed`,
    child_ownership: '本目录持有 master-ownership.json（受管子包）',
    child_ownership_corrupted: `本目录 master-ownership.json 损坏（${childOwnership.reason}）`,
    child_ownership_unreadable: `本目录 master-ownership.json 不可读（${childOwnership.reason}）`,
  }
  return { code, kind, managed: code !== 'not_managed', mixed, message: messages[code], parentId, changeDir: dir, master, approvals, relation, childOwnership, joint }
}

function validApprovalRecord(rec, expected = null) {
  if (!isPlainObject(rec)) return false
  for (const k of ['project', 'parentId', 'questionId', 'answerRef']) {
    if (typeof rec[k] !== 'string' || !rec[k]) return false
  }
  if (!Number.isInteger(rec.revision) || rec.revision <= 0) return false
  if (typeof rec.digest !== 'string' || !HEX64.test(rec.digest)) return false
  if (expected) {
    if (rec.project !== expected.project || rec.parentId !== expected.parentId || rec.revision !== expected.revision || rec.digest !== expected.digest) return false
  }
  return true
}

function readApprovalSafe(specBase, parentId, revision, { dir = null } = {}) {
  const p = approvalPathFor(specBase, parentId, revision, { dir })
  if (!existsSync(p)) return { exists: false, record: null, reason: 'missing' }
  let raw
  try { raw = readFileSync(p, 'utf8') } catch (e) { return { exists: true, record: null, reason: `unreadable:${e.code || e.message}` } }
  let j
  try { j = JSON.parse(raw) } catch { return { exists: true, record: null, reason: 'invalid_json' } }
  if (!validApprovalRecord(j)) return { exists: true, record: null, reason: 'invalid_fields' }
  return { exists: true, record: j, reason: null }
}

/** 公开回执读取：缺文件 null；在场但损坏/字段非法抛 master_corrupted。allowArchivedParent：父包已归档时回退归档目录读。 */
export function readApprovalRecord({ specBase, parentId, revision, allowArchivedParent = false } = {}) {
  if (!specBase || !parentId || !Number.isInteger(revision)) throw new MasterError('invalid_payload', 'readApprovalRecord 需要 specBase/parentId/revision')
  let r = readApprovalSafe(specBase, parentId, revision)
  if (!r.exists && allowArchivedParent) {
    const { dir, archived } = resolveParentDir(specBase, parentId, { allowArchivedParent: true })
    if (archived) r = readApprovalSafe(specBase, parentId, revision, { dir })
  }
  if (!r.exists) return null
  if (!r.record) throw new MasterError('master_corrupted', `批准回执损坏或字段非法（${r.reason}）：${approvalPathFor(specBase, parentId, revision)}`)
  return r.record
}

function receiptRefIfValid(specBase, parentId, rev, digest, { dir = null } = {}) {
  const r = readApprovalSafe(specBase, parentId, rev, { dir })
  if (!r.exists || !r.record) return null
  const rec = r.record
  if (rec.parentId !== parentId || rec.revision !== rev || rec.digest !== digest) return null
  return `approvals/r${rev}.json`
}

function safeMaxSeen(specBase, parentId) {
  try {
    const m = readMasterRaw(specBase, parentId, { retry: false })
    return m && Number.isInteger(m.maxSeenRevision) ? m.maxSeenRevision : 0
  } catch { return 0 }
}

function fail(errorCode, maxSeenRevision, message) {
  return { ok: false, errorCode, maxSeenRevision: Number.isInteger(maxSeenRevision) ? maxSeenRevision : 0, message: String(message || '') }
}

/**
 * 契约一：submitApprovedPending（B approveDelivery / tryMigratePendingHandoff / reconcile 调用）。
 * 先幂等/冲突分支再版本守卫；expectedRevision 恒为 activeRevision（无 active 为 0）。
 */
export async function submitApprovedPending(args = {}) {
  const { project, parentId, revision, digest, manifest, approval, expectedRevision, specBase } = args
  let maxSeen = 0
  try {
    if (!specBase || !project || !parentId) return fail('invalid_payload', 0, 'submitApprovedPending 缺 specBase/project/parentId')
    assertSafeChangeName(parentId, 'parentId')
    maxSeen = safeMaxSeen(specBase, parentId)
    if (!Number.isInteger(revision) || revision <= 0) return fail('invalid_payload', maxSeen, 'revision 须为正整数')
    if (typeof digest !== 'string' || !HEX64.test(digest)) return fail('invalid_payload', maxSeen, 'digest 须为 64 位小写 sha256')
    if (!Number.isInteger(expectedRevision) || expectedRevision < 0) return fail('invalid_payload', maxSeen, 'expectedRevision 须为非负整数')
    if (!isPlainObject(manifest) || !validManifestFields(manifest)) return fail('invalid_payload', maxSeen, 'manifest 缺 8 必填字段或类型非法')
    if (!isPlainObject(approval)) return fail('invalid_payload', maxSeen, '缺 approval 批准载荷')
    for (const k of ['project', 'parentId', 'questionId', 'answerRef']) {
      if (typeof approval[k] !== 'string' || !approval[k]) return fail('invalid_payload', maxSeen, `approval 缺必填字段 ${k}`)
    }
    if (!Number.isInteger(approval.revision) || approval.revision <= 0) return fail('invalid_payload', maxSeen, 'approval.revision 非法')
    if (typeof approval.digest !== 'string' || !HEX64.test(approval.digest)) return fail('invalid_payload', maxSeen, 'approval.digest 非法')
    if (approval.project !== project || approval.parentId !== parentId || approval.revision !== revision || approval.digest !== digest) {
      return fail('invalid_payload', maxSeen, 'approval 与入参 project/parentId/revision/digest 不一致')
    }
    if (computeManifestDigest(manifest) !== digest) return fail('invalid_payload', maxSeen, 'manifest 摘要与 digest 不一致')
    if (manifest.project !== project || manifest.parentId !== parentId || manifest.revision !== revision) {
      return fail('invalid_payload', maxSeen, 'manifest 的 project/parentId/revision 与入参不一致')
    }
    const struct = validateDeliveryStructure(manifest)
    if (!struct.ok) return fail('invalid_payload', maxSeen, `manifest 结构非法：${struct.errors.join('；')}`)

    return await withStrictLock(lockSpec(specBase, project, parentId, 'master-manifest:submit'), async () => {
      if (!existsSync(changeDirFor(specBase, parentId)) && hasAnyApproval(specBase, parentId)) {
        return fail('master_corrupted', maxSeen, '存在批准回执但父变更目录缺失（approval_without_master）')
      }
      let master
      try { master = readMasterRaw(specBase, parentId, { retry: false }) } catch (e) {
        return fail(e.code || 'master_corrupted', safeMaxSeen(specBase, parentId), e.message)
      }
      if (master === null) {
        if (hasAnyApproval(specBase, parentId)) return fail('master_corrupted', maxSeen, '存在批准回执但 master.json 缺失（approval_without_master）')
        master = emptyMaster(project, parentId)
      } else {
        if (master.project !== project || master.parentId !== parentId) {
          return fail('invalid_payload', master.maxSeenRevision, `master.json 归属（${master.project}/${master.parentId}）与入参不一致`)
        }
      }
      maxSeen = master.maxSeenRevision
      const active = master.active
      const pending = master.pending
      const activeRev = active ? active.revision : 0
      // 幂等/冲突分支先于版本守卫；expectedRevision 路径对所有分支同样成立（= activeRevision）。
      if (expectedRevision !== activeRev) {
        return fail('revision_conflict', maxSeen, `expectedRevision=${expectedRevision} ≠ 当前 activeRevision=${activeRev}`)
      }
      if (active && active.revision === revision) {
        if (active.digest === digest) {
          const ref = receiptRefIfValid(specBase, parentId, revision, digest)
          if (!ref) return fail('master_corrupted', maxSeen, `already_applied 但 approvals/r${revision}.json 缺失或不吻合`)
          return { ok: true, status: 'already_applied', approvalRef: ref, masterRevision: revision, maxSeenRevision: maxSeen }
        }
        return fail('revision_abandoned_aba', maxSeen, `revision=${revision} 已被 active 占用且摘要不同（禁止复用修订号）`)
      }
      if (pending && pending.revision === revision) {
        if (pending.digest !== digest) return fail('pending_digest_conflict', maxSeen, `pending r${revision} 摘要 ${String(pending.digest).slice(0, 8)} ≠ 入参 ${digest.slice(0, 8)}`)
        const ref = `approvals/r${revision}.json`
        const existing = readApprovalSafe(specBase, parentId, revision)
        if (existing.exists && existing.record) {
          if (!validApprovalRecord(existing.record, { project, parentId, revision, digest })) {
            return fail('master_corrupted', maxSeen, `pending r${revision} 回执在场但内容不吻合`)
          }
          return { ok: true, status: 'already_submitted', approvalRef: ref, masterRevision: revision, maxSeenRevision: maxSeen }
        }
        // 窗口 1：pending 已写、回执尚未落盘——核对入参 approval 与 pending 四字段吻合后补写
        if (approval.project !== pending.project || approval.parentId !== pending.parentId || approval.revision !== pending.revision || approval.digest !== pending.digest) {
          return fail('invalid_payload', maxSeen, '窗口 1 补写：approval 与 pending 的 project/parentId/revision/digest 不吻合')
        }
        const receipt = { project, parentId, questionId: approval.questionId, revision, digest, answerRef: approval.answerRef, approvedAt: now() }
        writeAtomicSync(approvalPathFor(specBase, parentId, revision), JSON.stringify(receipt, null, 2) + '\n')
        const next = { ...master, history: [...master.history, { type: 'receipt_backfilled', revision, digest, at: now(), questionId: approval.questionId }] }
        writeAtomicSync(masterPathFor(specBase, parentId), JSON.stringify(next, null, 2) + '\n')
        return { ok: true, status: 'written', approvalRef: ref, masterRevision: revision, maxSeenRevision: maxSeen }
      }
      if (pending && pending.revision !== revision) {
        return fail('pending_already_exists', maxSeen, `已存在 pending r${pending.revision}；新修订 r${revision} 须等待其应用/撤销`)
      }
      if (revision <= maxSeen) {
        return fail('revision_abandoned_aba', maxSeen, `revision=${revision} ≤ maxSeenRevision=${maxSeen}（已用/已撤销修订号禁止复用）`)
      }
      if (master.maxSeenRevision === 0 && !active && revision !== 1) {
        return fail('invalid_payload', maxSeen, '首次提交要求 revision=1, expectedRevision=0')
      }
      if (active && active.revision >= revision) {
        return fail('revision_abandoned_aba', maxSeen, `revision=${revision} 未大于当前 active r${active.revision}`)
      }
      const canon = canonicalizeManifest(manifest)
      const ref = `approvals/r${revision}.json`
      const pendingEntry = {
        project: canon.project, parentId: canon.parentId, revision: canon.revision, digest,
        items: canon.items, children: canon.children, dependencies: canon.dependencies, contracts: canon.contracts,
        approvalRef: ref, submittedAt: now(),
      }
      const next = {
        ...master,
        project, parentId,
        maxSeenRevision: Math.max(maxSeen, revision),
        pending: pendingEntry,
        history: [...master.history, { type: 'pending_submitted', revision, digest, at: now() }],
      }
      writeAtomicSync(masterPathFor(specBase, parentId), JSON.stringify(next, null, 2) + '\n')
      const receipt = { project, parentId, questionId: approval.questionId, revision, digest, answerRef: approval.answerRef, approvedAt: now() }
      writeAtomicSync(approvalPathFor(specBase, parentId, revision), JSON.stringify(receipt, null, 2) + '\n')
      return { ok: true, status: 'written', approvalRef: ref, masterRevision: revision, maxSeenRevision: next.maxSeenRevision }
    })
  } catch (e) {
    const code = e instanceof LockError || (e && typeof e.code === 'string' && e.code) ? e.code : 'master_corrupted'
    return fail(code, maxSeen, e && e.message ? e.message : e)
  }
}

/**
 * 契约二：cancelPendingRevision——仅撤回未应用匹配 pending；绝不触碰 active、不删除已写回执、保 maxSeenRevision 防 ABA。
 */
export async function cancelPendingRevision(args = {}) {
  const { project, parentId, revision, digest, reason, answerRef, specBase } = args
  let maxSeen = 0
  try {
    if (!specBase || !project || !parentId) return fail('invalid_payload', 0, 'cancelPendingRevision 缺 specBase/project/parentId')
    assertSafeChangeName(parentId, 'parentId')
    maxSeen = safeMaxSeen(specBase, parentId)
    if (!Number.isInteger(revision) || revision <= 0) return fail('invalid_payload', maxSeen, 'revision 须为正整数')
    if (typeof digest !== 'string' || !HEX64.test(digest)) return fail('invalid_payload', maxSeen, 'digest 须为 64 位小写 sha256')
    if (typeof reason !== 'string' || !reason) return fail('invalid_payload', maxSeen, 'reason 须为非空字符串')
    if (typeof answerRef !== 'string' || !answerRef) return fail('invalid_payload', maxSeen, 'answerRef 须为非空字符串')
    return await withStrictLock(lockSpec(specBase, project, parentId, 'master-manifest:cancel'), () => {
      let master
      try { master = readMasterRaw(specBase, parentId, { retry: false }) } catch (e) {
        return fail(e.code || 'master_corrupted', safeMaxSeen(specBase, parentId), e.message)
      }
      if (master === null) {
        if (hasAnyApproval(specBase, parentId)) return fail('master_corrupted', maxSeen, '存在批准回执但 master.json 缺失（approval_without_master）')
        return { ok: true, status: 'not_found', maxSeenRevision: 0 }
      }
      if (master.project !== project || master.parentId !== parentId) {
        return fail('invalid_payload', master.maxSeenRevision, `master.json 归属（${master.project}/${master.parentId}）与入参不一致`)
      }
      maxSeen = master.maxSeenRevision
      if (master.active && master.active.revision === revision) {
        return fail('already_applied', maxSeen, `r${revision} 已升 active，禁止撤回`)
      }
      if (!master.pending) return { ok: true, status: 'not_found', maxSeenRevision: maxSeen }
      if (master.pending.revision !== revision) return { ok: true, status: 'not_found', maxSeenRevision: maxSeen }
      if (master.pending.digest !== digest) {
        return fail('pending_digest_conflict', maxSeen, `pending r${revision} 摘要与撤回目标不一致`)
      }
      const next = {
        ...master,
        pending: null,
        history: [...master.history, { type: 'pending_cancelled', revision, digest, reason, answerRef, at: now() }],
      }
      writeAtomicSync(masterPathFor(specBase, parentId), JSON.stringify(next, null, 2) + '\n')
      return { ok: true, status: 'cancelled', maxSeenRevision: maxSeen }
    })
  } catch (e) {
    const code = e instanceof LockError || (e && typeof e.code === 'string' && e.code) ? e.code : 'master_corrupted'
    return fail(code, maxSeen, e && e.message ? e.message : e)
  }
}

/**
 * 契约三：inspectMasterRevision——纯无锁原子只读；恒含 activeRevision/pendingRevision；
 * approvalRef 仅回执真实在场且吻合时非空；窗口 1 返 pending_match + approvalRef:null。
 */
export async function inspectMasterRevision(args = {}) {
  const { project, parentId, revision, digest, specBase } = args
  const base = { activeRevision: 0, pendingRevision: null, approvalRef: null, maxSeenRevision: 0 }
  try {
    if (!specBase || !project || !parentId) return { ok: false, state: 'corrupted', errorCode: 'invalid_payload', message: 'inspectMasterRevision 缺 specBase/project/parentId', ...base }
    assertSafeChangeName(parentId, 'parentId')
    if (!Number.isInteger(revision) || revision <= 0 || typeof digest !== 'string' || !HEX64.test(digest)) {
      return { ok: false, state: 'corrupted', errorCode: 'invalid_payload', message: 'inspectMasterRevision revision/digest 非法', ...base }
    }
    let master
    try { master = readMasterRaw(specBase, parentId, { retry: true }) } catch (e) {
      let ms = base.maxSeenRevision
      return { ok: false, state: 'corrupted', errorCode: 'master_corrupted', message: e.message, ...base, maxSeenRevision: ms }
    }
    if (master === null) {
      if (hasAnyApproval(specBase, parentId)) {
        return { ok: false, state: 'corrupted', errorCode: 'master_corrupted', message: '存在批准回执但 master.json 缺失（approval_without_master）', ...base }
      }
      return { ok: true, state: 'not_found', ...base }
    }
    if (master.project !== project || master.parentId !== parentId) {
      return {
        ok: false, state: 'corrupted', errorCode: 'master_corrupted',
        message: `master.json 归属（${master.project}/${master.parentId}）与查询身份（${project}/${parentId}）不一致`,
        ...base, maxSeenRevision: master.maxSeenRevision,
        activeRevision: master.active ? master.active.revision : 0,
        pendingRevision: master.pending ? master.pending.revision : null,
      }
    }
    const activeRevision = master.active ? master.active.revision : 0
    const pendingRevision = master.pending ? master.pending.revision : null
    const common = { activeRevision, pendingRevision, maxSeenRevision: master.maxSeenRevision }
    const active = master.active, pending = master.pending
    if (active && active.revision === revision) {
      if (active.digest === digest) {
        return { ok: true, state: 'active_match', approvalRef: receiptRefIfValid(specBase, parentId, revision, digest), ...common }
      }
      return { ok: true, state: 'active_digest_conflict', approvalRef: null, ...common }
    }
    if (pending && pending.revision === revision) {
      if (pending.digest === digest) {
        return { ok: true, state: 'pending_match', approvalRef: receiptRefIfValid(specBase, parentId, revision, digest), ...common }
      }
      return { ok: true, state: 'pending_digest_conflict', approvalRef: null, ...common }
    }
    return { ok: true, state: 'not_found', approvalRef: null, ...common }
  } catch (e) {
    return { ok: false, state: 'corrupted', errorCode: e && e.code ? e.code : 'master_corrupted', message: e && e.message ? e.message : String(e), ...base }
  }
}

/**
 * 缺件/损坏分类（只读；供 master-status / gates / 恢复提示）。返回：
 * { code, message, issues, master, activeRevision, pendingRevision, maxSeenRevision, approvalFiles }
 * code ∈ ok | not_found | corrupted | approval_without_master | root_mismatch | version_regression |
 *        active_without_approval | pending_without_approval | digest_mismatch | apply_interrupted
 */
export function classifyDefect({ specBase, parentId, project = null, changeDir = null, allowArchivedParent = false } = {}) {
  const issues = []
  let files = []
  // 父包目录：显式 changeDir > 活动 changes/<parentId>/ > （子包侧读已归档父包时）changes/archive/<parentId>/
  const dir = changeDir || resolveParentDir(specBase, parentId, { allowArchivedParent }).dir
  try {
    assertSafeChangeName(parentId, 'parentId')
    files = listApprovalFiles(specBase, parentId, { dir })
  } catch (e) {
    return { code: 'corrupted', message: e.message, issues: [e.message], master: null, activeRevision: 0, pendingRevision: null, maxSeenRevision: 0, approvalFiles: [], state: 'corrupted' }
  }
  let master
  try { master = readMasterRaw(specBase, parentId, { retry: true, dir }) } catch (e) {
    // 缺损（corrupted）与读取异常（unreadable）同 fail-closed，但 state 分别标注（D-009@v1 三态区分）
    const state = e.defectState === 'unreadable' ? 'unreadable' : 'corrupted'
    return { code: 'corrupted', message: e.message, issues: [e.message], master: null, activeRevision: 0, pendingRevision: null, maxSeenRevision: 0, approvalFiles: files, state }
  }
  if (master === null) {
    // task-09：无清单时的分类统一由 identifyManagedRelation 派生（回执在场 / 联验记录在场 / 活动或归档子包归属指向本父包），
    // 三者皆无才是 not_found；禁止从目录反向重建批准关系。
    const rel = identifyManagedRelation({ specBase, parentId, changeDir: dir })
    const common = { master: null, activeRevision: 0, pendingRevision: null, maxSeenRevision: 0, approvalFiles: files, relation: rel.relation }
    if (rel.code === 'mixed_role') return { code: 'mixed_role', message: rel.message + (rel.relation?.state === 'present' ? '（本目录仍有子包归属指向：不得通过植入归属洗白为子包）' : ''), issues: ['mixed_role'], ...common }
    if (rel.code === 'approval_without_master') return { code: 'approval_without_master', message: rel.message, issues: ['approval_without_master'], ...common }
    if (rel.code === 'joint_without_master') return { code: 'approval_without_master', message: rel.message, issues: ['joint_without_master', 'approval_without_master'], ...common }
    if (rel.code === 'parent_relation_lost') return { code: 'parent_relation_lost', message: rel.message, issues: ['parent_relation_lost'], ...common }
    if (rel.code === 'approvals_unreadable') return { code: 'corrupted', message: rel.message, issues: ['approvals_unreadable'], ...common, state: 'unreadable' }
    if (rel.code.startsWith('child_ownership')) {
      // 本目录作为子包的归属凭据损坏/不可读：交由子包侧校验报错，父包视角不建关系
      return { code: 'not_found', message: '尚未建立 master.json（无批准/无正式关系）', issues: [], ...common, childOwnership: rel.childOwnership }
    }
    return { code: 'not_found', message: '尚未建立 master.json（无批准/无正式关系）', issues: [], ...common }
  }
  // 角色混用（对抗审查 P0-A）：清单在场的父包目录又持有本目录 master-ownership.json → fail-closed
  {
    const ownEv = readOwnershipEvidence(join(dir, 'master-ownership.json'))
    if (ownEv.state !== 'missing') {
      return { code: 'mixed_role', message: `父包 ${parentId} 目录同时持有 master.json 与 master-ownership.json——父包与子包身份不可并存（疑似植入/错位），一律阻断核实`, issues: ['mixed_role'], master, activeRevision: master.active ? master.active.revision : 0, pendingRevision: master.pending ? master.pending.revision : null, maxSeenRevision: master.maxSeenRevision, approvalFiles: files }
    }
  }
  const activeRev = master.active ? master.active.revision : 0
  const pendingRev = master.pending ? master.pending.revision : null
  const common = { master, activeRevision: activeRev, pendingRevision: pendingRev, maxSeenRevision: master.maxSeenRevision, approvalFiles: files }
  if (project && master.project !== project) {
    issues.push(`master.json project=${master.project} ≠ 当前项目 ${project}`)
    return { code: 'root_mismatch', message: issues[0], issues, ...common }
  }
  if (master.maxSeenRevision < Math.max(activeRev, pendingRev || 0)) {
    issues.push(`maxSeenRevision=${master.maxSeenRevision} 小于当前版本（active=${activeRev} pending=${pendingRev ?? '无'}）——版本回退`)
    return { code: 'version_regression', message: issues[0], issues, ...common }
  }
  if (master.active) {
    const r = readApprovalSafe(specBase, parentId, master.active.revision, { dir })
    if (!r.exists || !r.record) {
      issues.push(`active r${master.active.revision} 缺批准回执 approvals/r${master.active.revision}.json`)
      return { code: 'active_without_approval', message: issues[0], issues, ...common }
    }
    if (!validApprovalRecord(r.record, { project: master.project, parentId, revision: master.active.revision, digest: master.active.digest })) {
      issues.push(`active r${master.active.revision} 回执 digest/身份与清单不吻合`)
      return { code: 'digest_mismatch', message: issues[0], issues, ...common }
    }
  }
  if (master.pending) {
    const r = readApprovalSafe(specBase, parentId, master.pending.revision, { dir })
    if (!r.exists || !r.record) {
      issues.push(`pending r${master.pending.revision} 缺批准回执（窗口 1 待补写）`)
      return { code: 'pending_without_approval', message: issues[0], issues, ...common }
    }
    if (!validApprovalRecord(r.record, { project: master.project, parentId, revision: master.pending.revision, digest: master.pending.digest })) {
      issues.push(`pending r${master.pending.revision} 回执 digest/身份与清单不吻合`)
      return { code: 'digest_mismatch', message: issues[0], issues, ...common }
    }
  }
  if (master.intent) {
    issues.push(`存在残留 intent（revision=${master.intent.revision}，startedAt=${master.intent.startedAt}）——上次建包中断待同版续建补缺`)
    return { code: 'apply_interrupted', message: issues[0], issues, ...common }
  }
  return { code: 'ok', message: '无缺件', issues: [], ...common }
}

// ── 受锁写委托接口（唯一写者内部 opaques）──

const activeContexts = new Map()

function resolveLockedContext(lockedContext, expectedParentId = null, specBase = null) {
  const entry = typeof lockedContext === 'string' ? activeContexts.get(lockedContext) : null
  if (!entry) throw new MasterError('lock_order_violation', 'recordApplyIntent/publishApproved 仅接受持有 master 锁回调内铸造的 lockedContext；伪造句柄拒绝')
  if (expectedParentId && entry.parentId !== expectedParentId) {
    throw new MasterError('lock_order_violation', `lockedContext parentId=${entry.parentId} 与目标 ${expectedParentId} 不匹配`)
  }
  if (specBase && entry.specBase !== specBase) {
    throw new MasterError('lock_order_violation', 'lockedContext specBase 与目标不匹配')
  }
  return entry
}

/**
 * applyApproved 专用写上下文：持 master 锁后把 opaque token 交给回调；回调内只能通过 recordApplyIntent/publishApproved 改 master.json。
 * 其他模块不可借此直接改文件（token 仅本模块校验且调用期间兑现）。
 */
export async function withMasterEditContext({ project, parentId, specBase, purpose = 'master-apply' }, fn) {
  if (!project || !parentId || !specBase) throw new MasterError('invalid_payload', 'withMasterEditContext 缺 project/parentId/specBase')
  assertSafeChangeName(parentId, 'parentId')
  return await withStrictLock(lockSpec(specBase, project, parentId, purpose), async () => {
    const token = `master-ctx:${randomBytes(12).toString('hex')}`
    activeContexts.set(token, { project, parentId, specBase })
    try {
      return await fn(token)
    } finally {
      activeContexts.delete(token)
    }
  })
}

/** 写委托一：记录/更新 intent（仅持 master 锁上下文内合法）。 */
export function recordApplyIntent(intent, { lockedContext } = {}) {
  const entry = resolveLockedContext(lockedContext)
  if (!isPlainObject(intent)) throw new MasterError('invalid_payload', 'recordApplyIntent intent 非法')
  if (!Number.isInteger(intent.revision) || intent.revision <= 0) throw new MasterError('invalid_payload', 'intent.revision 须为正整数')
  if (typeof intent.digest !== 'string' || !HEX64.test(intent.digest)) throw new MasterError('invalid_payload', 'intent.digest 非法')
  if (!isPlainObject(intent.expectedSkeletonDigests)) throw new MasterError('invalid_payload', 'intent.expectedSkeletonDigests 须为对象')
  let master
  try { master = readMasterRaw(entry.specBase, entry.parentId, { retry: false }) } catch (e) { throw new MasterError(e.code || 'master_corrupted', e.message) }
  if (!master) throw new MasterError('master_corrupted', 'recordApplyIntent：master.json 缺失')
  if (master.project !== entry.project || master.parentId !== entry.parentId) throw new MasterError('master_corrupted', 'recordApplyIntent：master.json 归属与锁上下文不一致')
  if (!master.pending || master.pending.revision !== intent.revision || master.pending.digest !== intent.digest) {
    throw new MasterError('revision_conflict', 'recordApplyIntent：intent 与当前 pending（revision/digest）不一致')
  }
  const normalizedIntent = {
    revision: intent.revision, digest: intent.digest,
    startedAt: typeof intent.startedAt === 'string' && intent.startedAt ? intent.startedAt : now(),
    expectedSkeletonDigests: { ...intent.expectedSkeletonDigests },
  }
  const next = { ...master, intent: normalizedIntent, history: [...master.history, { type: 'apply_intent', revision: intent.revision, digest: intent.digest, at: now() }] }
  writeAtomicSync(masterPathFor(entry.specBase, entry.parentId), JSON.stringify(next, null, 2) + '\n')
  return normalizedIntent
}

/** 写委托二：把已获批 pending 原子发布为 active（清 pending/intent；不删回执；留 history）。 */
export function publishApproved(payload, { lockedContext } = {}) {
  if (!isPlainObject(payload)) throw new MasterError('invalid_payload', 'publishApproved payload 非法')
  const entry = resolveLockedContext(lockedContext, payload.parentId || null, payload.specBase || null)
  if (payload.project && payload.project !== entry.project) throw new MasterError('invalid_payload', 'publishApproved project 与锁上下文不一致')
  if (!Number.isInteger(payload.revision) || payload.revision <= 0 || typeof payload.digest !== 'string' || !HEX64.test(payload.digest)) {
    throw new MasterError('invalid_payload', 'publishApproved revision/digest 非法')
  }
  let master
  try { master = readMasterRaw(entry.specBase, entry.parentId, { retry: false }) } catch (e) { throw new MasterError(e.code || 'master_corrupted', e.message) }
  if (!master) throw new MasterError('master_corrupted', 'publishApproved：master.json 缺失')
  if (master.project !== entry.project || master.parentId !== entry.parentId) throw new MasterError('master_corrupted', 'publishApproved：master.json 归属与锁上下文不一致')
  const active = master.active
  if (active && active.revision === payload.revision && active.digest === payload.digest && !master.pending) {
    const ref = receiptRefIfValid(entry.specBase, entry.parentId, payload.revision, payload.digest)
    if (!ref) throw new MasterError('master_corrupted', `publishApproved：active r${payload.revision} 缺批准回执`)
    return active
  }
  const pending = master.pending
  if (!pending || pending.revision !== payload.revision || pending.digest !== payload.digest) {
    throw new MasterError('revision_conflict', 'publishApproved：目标 revision/digest 与当前 pending 不一致')
  }
  const ref = pending.approvalRef || `approvals/r${payload.revision}.json`
  if (payload.approvalRef && payload.approvalRef !== ref) throw new MasterError('invalid_payload', 'publishApproved：approvalRef 与 pending 不一致')
  const validRef = receiptRefIfValid(entry.specBase, entry.parentId, payload.revision, payload.digest)
  if (!validRef) throw new MasterError('master_corrupted', `publishApproved：缺批准回执 approvals/r${payload.revision}.json`)
  const publishedAt = typeof payload.publishedAt === 'string' && payload.publishedAt ? payload.publishedAt : now()
  const activeEntry = {
    project: pending.project, parentId: pending.parentId, revision: pending.revision, digest: pending.digest,
    items: pending.items, children: pending.children, dependencies: pending.dependencies, contracts: pending.contracts,
    approvalRef: ref, publishedAt,
  }
  const next = {
    ...master,
    maxSeenRevision: Math.max(master.maxSeenRevision, pending.revision),
    active: activeEntry,
    pending: null,
    intent: null,
    history: [...master.history, { type: 'published', revision: pending.revision, digest: pending.digest, at: now() }],
  }
  writeAtomicSync(masterPathFor(entry.specBase, entry.parentId), JSON.stringify(next, null, 2) + '\n')
  return activeEntry
}

// ── 父子联动事件追加（T1/master-cli 用：start-child / branch create 审计留痕，不改 active/pending/digest）──

/** 事件 type 白名单（父包 D-004@v2 / design §4；binding_attested 承接 D-012@v1 --attest-child 审计）。 */
const HISTORY_EVENT_TYPES = Object.freeze([
  'child_start_requested',
  'child_start_admitted',
  'child_start_rejected',
  'integration_branch_created',
  'integration_branch_reused',
  'integration_branch_rejected',
  'binding_attested',
  'child-cancelled',
  'child-reverted',
  'merge-reverted',
  'child-reinstated',
])

/**
 * 追加 master.json.history 事件（T1；master-cli 在 branch create / start-child 成功或拒绝后调用）。
 * - master 锁（withStrictLock kind='master'）内：读账本 → 校验 project/parentId 与事件白名单 →
 *   追加 history → writeAtomicSync；MUST NOT 改 active/pending/intent/maxSeenRevision/digest。
 * - 事件只存摘要字段（type/childId/repo/reason/deliveryRoundId/at），MUST NOT 携带 revision/digest 改写。
 * - 调用方须在主仓锁（withMainRepoLock）释放之后调用（锁序 withMainRepoLock ⊃ master，禁止嵌套）。
 *
 * @param {{ project: string, parentId: string, specBase: string, event: { type: string, childId?: string, repo?: string, reason?: string, deliveryRoundId?: string } }} args
 * @returns {Promise<{ ok: true, event: { type: string, childId?: string, repo?: string, reason?: string, deliveryRoundId?: string, at: string } }>}
 * @throws {MasterError} invalid_payload（参数/事件非法）| master_corrupted（账本缺失/归属不符）| LockError（锁超时等）
 */
export async function appendMasterHistoryEvent({ project, parentId, specBase, event } = {}) {
  if (!project || typeof project !== 'string') throw new MasterError('invalid_payload', 'appendMasterHistoryEvent 需要 project')
  if (!parentId || typeof parentId !== 'string') throw new MasterError('invalid_payload', 'appendMasterHistoryEvent 需要 parentId')
  if (!specBase || typeof specBase !== 'string') throw new MasterError('invalid_payload', 'appendMasterHistoryEvent 需要 specBase')
  assertSafeChangeName(parentId, 'parentId')
  if (!isPlainObject(event) || typeof event.type !== 'string' || !HISTORY_EVENT_TYPES.includes(event.type)) {
    throw new MasterError('invalid_payload', `appendMasterHistoryEvent 事件类型不在白名单：${event && event.type}`)
  }
  if (Object.prototype.hasOwnProperty.call(event, 'revision') || Object.prototype.hasOwnProperty.call(event, 'digest')) {
    throw new MasterError('invalid_payload', 'appendMasterHistoryEvent 事件不得携带 revision/digest 字段')
  }
  const normalized = { type: event.type }
  for (const k of ['childId', 'repo', 'reason', 'deliveryRoundId', 'currentRoundId', 'approvalRoundId']) {
    if (event[k] !== undefined && event[k] !== null) {
      if (typeof event[k] !== 'string') throw new MasterError('invalid_payload', `appendMasterHistoryEvent 事件字段 ${k} 须为字符串`)
      normalized[k] = event[k]
    }
  }
  normalized.at = now()
  return await withStrictLock(lockSpec(specBase, project, parentId, 'master-history-append'), async () => {
    let master
    try {
      master = readMasterRaw(specBase, parentId, { retry: false })
    } catch (e) {
      throw new MasterError(e.code || 'master_corrupted', e.message)
    }
    if (!master) throw new MasterError('master_corrupted', 'appendMasterHistoryEvent：master.json 缺失')
    if (master.project !== project || master.parentId !== parentId) {
      throw new MasterError('master_corrupted', 'appendMasterHistoryEvent：master.json 归属与入参不一致')
    }
    const next = { ...master, history: [...master.history, normalized] }
    writeAtomicSync(masterPathFor(specBase, parentId), JSON.stringify(next, null, 2) + '\n')
    return { ok: true, event: normalized }
  })
}
