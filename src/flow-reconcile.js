/**
 * flow-reconcile.js — 审批声明与实际交付自动对账（2026-12-30-closure-no-rework-on-declaration-drift FR-02）。
 *
 * 背景：提交面夹带嫌疑 advisory 曾引导 agent 编辑已批准的 design「文件变更清单」，
 * 触发 v3 基线完整性失败 → 重新批准 → 验收/派发全失效的连环打回。本模块以证据（冻结补丁 +
 * 归属快照 + 审批声明）生成实际交付清单与差异，单独记录执行期补充（execution_supplements），
 * 不修改 design、不扩大批准范围、不作为归属凭据。
 *
 * 分类（四类）：
 *   - declared         匹配审批声明（design 清单 ∪ micro scope ∪ requirements 测试绑定）
 *   - auto_reconciled  合格测试文件：五条件全满足（测试路径 ∧ 本变更归属证据 ∧ 补丁段可证
 *                      新增文件或修改但经 classifyTestFileEdits 无弱化 ∧ 契约/验收清单/
 *                      批准范围/风险画像分量未变 ∧ 非 micro 越界）
 *   - undeclared       其他未声明文件（夹带嫌疑 / 非测试新文件）——保留原非阻断提醒，不自动对账
 *   - ownership_unknown 无本变更归属证据的未声明测试或非测试文件（归属不明，不自动对账）
 *
 * 纯只读计算（不写 flow-state）；execution_supplements 的落盘由调用方（flow done）追加。
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { scopeEntryMatches, resolveDeclaredDeliveryFace } from './change-list.js'
import { isTestPath, classifyTestFileEdits } from './flow-micro.js'
import { splitUnifiedDiffByFile } from './diff-split.js'

const norm = (p) => String(p || '').replace(/\\/g, '/').trim()

function sha256Text(s) {
  return createHash('sha256').update(String(s ?? '').replace(/\r\n/g, '\n'), 'utf8').digest('hex')
}

function patchPathsFromText(patchText) {
  const text = String(patchText || '')
  if (!text.trim()) return []
  const out = []
  const seen = new Set()
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line)
    if (!m) continue
    const p = norm(m[2]).replace(/^"|"$/g, '')
    if (!p || seen.has(p)) continue
    seen.add(p)
    out.push(p)
  }
  return out
}

/** 归属证据：ownership 快照里该文件是否含本变更 own 证据（文件级 or 任一 own hunk）。 */
export function hasOwnEvidence(ownership, path) {
  if (!ownership || typeof ownership !== 'object') return false
  const p = norm(path)
  const files = Array.isArray(ownership.files) ? ownership.files : []
  const e = files.find((f) => f && norm(f.path) === p)
  if (!e) return false
  if (e.attribution === 'own') return true
  if (Array.isArray(e.hunks) && e.hunks.some((h) => h && h.attribution === 'own')) return true
  return false
}

/** 解析 classifyTestFileEdits 的 checkedSignals 为逐文件判定。 */
function testDiffVerdicts(checkedSignals) {
  const verdict = new Map()
  for (const s of Array.isArray(checkedSignals) ? checkedSignals : []) {
    const str = String(s)
    let m
    if ((m = /^test_file:added:(.+)$/.exec(str))) verdict.set(norm(m[1]), { kind: 'new_test', eligible: true })
    else if ((m = /^test_file:weakened:([^:]+):(.+)$/.exec(str))) verdict.set(norm(m[1]), { kind: 'weakened', eligible: false, why: m[2] })
    else if ((m = /^test_file:deleted:(.+)$/.exec(str))) verdict.set(norm(m[1]), { kind: 'deleted', eligible: false })
    else if ((m = /^test_file:renamed:(.+)$/.exec(str))) verdict.set(norm(m[1]), { kind: 'renamed', eligible: false })
    else if ((m = /^test_file:unresolvable:(.+)$/.exec(str))) verdict.set(norm(m[1]), { kind: 'unresolvable', eligible: false })
    else if ((m = /^test_edit_checked:(.+)$/.exec(str))) verdict.set(norm(m[1]), { kind: 'additive_test', eligible: true })
  }
  return verdict
}

function basisUnchanged(approvalBasis, currentBasis) {
  if (!approvalBasis || !currentBasis) return { ok: false, reasons: ['basis_missing'] }
  const reasons = []
  if (approvalBasis.contractSha !== currentBasis.contractSha) reasons.push('behavior_changed')
  if (approvalBasis.inventorySha !== currentBasis.inventorySha) reasons.push('inventory_changed')
  if (approvalBasis.scopeSha !== currentBasis.scopeSha) reasons.push('scope_changed')
  if (approvalBasis.riskProfileSha !== currentBasis.riskProfileSha) reasons.push('risk_changed')
  return { ok: reasons.length === 0, reasons }
}

/**
 * 声明 vs 实际交付对账。
 * @param {{
 *   changeDir?: string|null, change?: string|null, st?: object|null,
 *   patchText?: string|null|undefined, frozenFiles?: string[]|undefined,
 *   ownership?: object|null, declaredPaths?: string[]|undefined, extraDeclaredPaths?: string[],
 *   approvalBasis?: object|null, currentBasis?: object|null,
 *   microScope?: string[]|undefined, head?: string|null, patchSha256?: string|null,
 * }} args
 * @returns {{
 *   approved: string[], actual: string[],
 *   classified: { declared: string[], auto_reconciled: Array<{path:string,kind:string,basis:string}>, undeclared: string[], ownership_unknown: string[] },
 *   supplements: Array<{path:string,kind:string,basis:string,change:string|null,head:string|null,patch_sha256:string|null}>,
 *   details: Record<string, { class: string, kind?: string, reason?: string }>,
 *   guard: { basisUnchanged: boolean, reasons: string[] },
 * }}
 */
export function reconcileDeclaration({
  changeDir = null, change = null, st = null,
  patchText = undefined, frozenFiles = undefined,
  ownership = null, declaredPaths = undefined, extraDeclaredPaths = [],
  approvalBasis = null, currentBasis = null,
  microScope = undefined, head = null, patchSha256 = null,
} = {}) {
  // 审批声明面：显式传入优先；缺省走单一源 resolveDeclaredDeliveryFace（design 清单 ∪ micro scope）
  let approved = []
  if (Array.isArray(declaredPaths)) approved = declaredPaths.map(norm).filter(Boolean)
  else if (changeDir) {
    try { approved = resolveDeclaredDeliveryFace({ changeDir, st }).paths.map(norm).filter(Boolean) } catch { approved = [] }
  }
  const extra = (Array.isArray(extraDeclaredPaths) ? extraDeclaredPaths : []).map(norm).filter(Boolean)
  const declaredAll = [...new Set([...approved, ...extra])]

  // 实际交付清单：显式 frozenFiles 优先；缺省从冻结补丁文本解析（未传则读 changeDir/change.patch）
  let actual = []
  let effPatchText = patchText
  if (effPatchText === undefined && changeDir) {
    try { effPatchText = readFileSync(join(changeDir, 'change.patch'), 'utf8') } catch { effPatchText = null }
  }
  if (Array.isArray(frozenFiles)) actual = frozenFiles.map(norm).filter(Boolean)
  else if (typeof effPatchText === 'string') actual = patchPathsFromText(effPatchText)
  actual = [...new Set(actual.filter((p) => p && !p.startsWith('.sillyspec/')))]

  const effPatch = typeof effPatchText === 'string' ? effPatchText : ''
  const effPatchSha = patchSha256 || (effPatch ? sha256Text(effPatch) : null)

  // 补丁段与弱化判定（复用 flow-micro 单源 classifyTestFileEdits）
  let splitMap = null
  let verdicts = new Map()
  if (effPatch.includes('diff --git ')) {
    try {
      splitMap = splitUnifiedDiffByFile(effPatch, { knownPaths: actual })
      const cls = classifyTestFileEdits({ patchText: effPatch, files: actual, split: splitMap })
      verdicts = testDiffVerdicts(cls.checkedSignals)
    } catch { splitMap = null; verdicts = new Map() }
  }

  const microScopes = Array.isArray(microScope)
    ? microScope.map((s) => norm(s).replace(/^NEW:/, '')).filter(Boolean)
    : []
  const guard = basisUnchanged(approvalBasis, currentBasis)

  const declared = []
  const autoReconciled = []
  const undeclared = []
  const ownershipUnknown = []
  const details = {}
  const supplements = []

  for (const p of actual) {
    const isDeclared = declaredAll.some((d) => scopeEntryMatches(p, d))
    if (isDeclared) {
      declared.push(p)
      details[p] = { class: 'declared' }
      continue
    }
    const testPath = isTestPath(p)
    const owned = hasOwnEvidence(ownership, p)
    if (!owned) {
      ownershipUnknown.push(p)
      details[p] = { class: 'ownership_unknown', reason: testPath ? 'no_ownership_evidence' : 'undeclared_no_ownership_evidence' }
      continue
    }
    // 自动对账资格：测试路径 ∧ 归属证据已有 ∧ 补丁段可证无弱化 ∧ 分量未变 ∧ 非 micro 越界
    const verdict = verdicts.get(p)
    const diffOk = Boolean(verdict && verdict.eligible)
    const outOfMicroScope = microScopes.length > 0 && !microScopes.some((s) => scopeEntryMatches(p, s))
    if (!testPath || !diffOk || !guard.ok || outOfMicroScope) {
      undeclared.push(p)
      let reason = 'non_test_undeclared'
      if (testPath && verdict && !verdict.eligible) reason = `test_${verdict.kind}`
      else if (testPath && !verdict) reason = 'test_diff_unverifiable'
      else if (testPath && !guard.ok) reason = `guard_${guard.reasons.join('+') || 'failed'}`
      else if (testPath && outOfMicroScope) reason = 'micro_out_of_scope'
      details[p] = { class: 'undeclared', kind: verdict ? verdict.kind : (testPath ? 'unknown_test' : 'non_test'), reason }
      continue
    }
    const rec = { path: p, kind: verdict.kind || 'additive_test', basis: 'ownership+additive+no-weakening' }
    autoReconciled.push(rec)
    details[p] = { class: 'auto_reconciled', kind: rec.kind, reason: 'eligible_test_file' }
    supplements.push({
      path: p,
      kind: rec.kind,
      basis: rec.basis,
      change: change || null,
      head: head || (ownership && typeof ownership.head === 'string' ? ownership.head : null),
      patch_sha256: effPatchSha,
    })
  }

  return {
    approved,
    actual,
    classified: { declared, auto_reconciled: autoReconciled, undeclared, ownership_unknown: ownershipUnknown },
    supplements,
    details,
    guard,
  }
}

/**
 * 执行期补充记账合并（append-only，按 path + patch_sha256 去重；保留历史条目不改写）。
 * @param {Array|undefined|null} existing
 * @param {Array} incoming
 * @param {{ at?: string, by?: string }} [meta]
 * @returns {{ merged: Array, added: Array }}
 */
export function mergeExecutionSupplements(existing, incoming, meta = {}) {
  const list = Array.isArray(existing) ? [...existing] : []
  const keyOf = (s) => `${norm(s && s.path)}|${String((s && s.patch_sha256) || '')}`
  const seen = new Set(list.map(keyOf))
  const at = meta.at || new Date().toISOString()
  const by = meta.by || process.env.SILLYSPEC_SESSION_ID || 'flow'
  const added = []
  for (const s of Array.isArray(incoming) ? incoming : []) {
    if (!s || !s.path) continue
    const rec = {
      path: norm(s.path),
      kind: s.kind || 'new_test',
      basis: s.basis || 'ownership+additive+no-weakening',
      change: s.change || null,
      head: s.head || null,
      patch_sha256: s.patch_sha256 || null,
      at,
      by,
    }
    const k = keyOf(rec)
    if (seen.has(k)) continue
    seen.add(k)
    list.push(rec)
    added.push(rec)
  }
  return { merged: list, added }
}

export default { reconcileDeclaration, mergeExecutionSupplements, hasOwnEvidence }
