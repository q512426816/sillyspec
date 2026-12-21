/**
 * 交付证据共享模块（2026-12-20 r10 / D-040@v1）：子包交付面证据读取与存活性核验的**单一口径**。
 * 自 master-cli.js 原样抽出（blobId / readDeliveryEvidence / evaluateLiveness），供 master-cli（codeAvailable /
 * branch create 候选绑定 / attest / revalidate）与 master-branch-ops（verifyCurrentRoundIntegrated bootstrap 核验）同源消费——
 * 禁止两份 liveness 口径（r9 CRI 曾自造 bootstrap 核验读绑定上不存在的 base 字段，与生产写者契约分叉）。
 * 只读：不写 ref/账本/文件。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gitQuiet } from './git-helper.js'

function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) }

function readJsonSafe(p) {
  try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null }
}

function gitOut(cwd, args) {
  try { return String(gitQuiet(cwd, args) ?? '').trim() } catch { return '' }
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
