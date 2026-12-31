// flow-state.yaml 单一源读取（2026-10-13-thin-sync-stage：自 flow.js 上移的叶子模块）。
// 依赖仅 node:fs / node:path / js-yaml——供 progress.js（同步投影）与 flow.js（协议主
// 实现，re-export 保持 `import('../flow.js')` 既有引用面）共享；叶子化让 progress.js
// 不必为读一个状态文件拉入 flow 协议整条依赖链（评审 P3：非循环依赖问题，flow.js 静态
// import 闭包实测不达 progress.js）。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import yaml from 'js-yaml'

export const FLOW_STATE_FILE = 'flow-state.yaml'

/** 读 flow-state（缺文件/损坏 → null = 未参与 thin）。 */
export function readFlowState(changeDir) {
  try {
    const raw = readFileSync(join(changeDir, FLOW_STATE_FILE), 'utf8')
    const obj = yaml.load(raw)
    return obj && typeof obj === 'object' ? obj : null
  } catch {
    return null
  }
}

/**
 * 验证失败历史维护（2026-12-30-verify-evidence-final-consistency FR-01）：当前 `verify_failure`
 * 与历史单列——写入新失败摘要或成功清空当前失败前，把旧当前失败移入 `verify_failure_history`
 * （最多保留 limit 条，按时间顺序追加）。与 nextSummary 完全同一条时不重复入史（幂等重写）。
 * @param {object|null} prevState 读到的既有 flow-state
 * @param {object|null} nextSummary 即将写入的新当前失败摘要（成功清空时传 null）
 * @returns {Array<object>} 新的历史数组（不含 nextSummary 本身）
 */
export function appendVerifyFailureHistory(prevState, nextSummary = null, { limit = 20 } = {}) {
  const prev = prevState && typeof prevState === 'object' ? prevState : {}
  const hist = Array.isArray(prev.verify_failure_history) ? [...prev.verify_failure_history] : []
  const cur = prev.verify_failure && typeof prev.verify_failure === 'object' ? prev.verify_failure : null
  if (cur) {
    const same = nextSummary && typeof nextSummary === 'object'
      && (cur.at ?? null) === (nextSummary.at ?? null)
      && (cur.summary ?? null) === (nextSummary.summary ?? null)
      && (cur.run_id ?? null) === (nextSummary.run_id ?? null)
    if (!same) {
      hist.push({
        at: cur.at ?? null,
        summary: cur.summary ?? null,
        run_id: cur.run_id ?? null,
        result_path: cur.result_path ?? null,
      })
    }
  }
  return hist.slice(-Math.max(1, Number.isFinite(limit) ? limit : 20))
}

/**
 * 证据 meta 四元组比对（verify-plan revalidateVerifyEvidence 与统一评估共用）：实质分量
 * 任一漂移即失效（时间戳 / 日志路径不在 meta 内，非实质漂移自然不失效）。
 */
export function compareVerifyEvidenceMeta(metaNow, metaStored) {
  const drift = []
  if (!metaStored || typeof metaStored !== 'object') return { valid: false, drift: ['meta_stored_missing'] }
  if (!metaNow || typeof metaNow !== 'object') return { valid: false, drift: ['meta_now_missing'] }
  const eq = (a, b) => (a ?? null) === (b ?? null)
  if (!eq(metaNow.planHash, metaStored.planHash)) drift.push('planHash')
  if (!eq(metaNow.anchorHash, metaStored.anchorHash)) drift.push('anchorHash')
  if (!eq(metaNow.checksConfigHash, metaStored.checksConfigHash)) drift.push('checksConfigHash')
  const a = metaNow.codeVersion || {}
  const b = metaStored.codeVersion || {}
  if (!eq(a.head, b.head)) drift.push('codeVersion.head')
  if (!eq(a.patchSha256, b.patchSha256)) drift.push('codeVersion.patchSha256')
  if (!eq(a.dirtyFaceHash, b.dirtyFaceHash)) drift.push('codeVersion.dirtyFaceHash')
  // 2026-12-25-agent-efficiency-review-fix FR-03（D-005@v2）：依赖指纹分量——stored 缺席视为漂移（fail-closed，旧记录一次性重跑后即带 depsHash）
  if (!eq(metaNow.depsHash, metaStored.depsHash)) drift.push('depsHash')
  // P0-4：验证输入清单摘要（归属快照绑定）——变化即证据不可复用
  if (!eq(metaNow.inputManifestSha, metaStored.inputManifestSha)) drift.push('inputManifestSha')
  return { valid: drift.length === 0, drift }
}

/**
 * 交付面证据 meta 比对（2026-12-30-verify-evidence-final-consistency FR-02）：用于「验证证据 ↔
 * 最终冻结交付」一致性判定（重入失效重验 / 归档守卫 / 回执结论），只绑定本变更交付面相关分量
 * （planHash / anchorHash / checksConfigHash / depsHash / inputManifestSha / codeVersion.patchSha256）。
 * 刻意忽略全仓口径的 codeVersion.head（HEAD^{tree} 随他侧并行提交漂移）与 dirtyFaceHash（含他侧
 * 未提交 WIP 文件内容）——own 交付文件的内容/清单/未提交改动已由 inputManifestSha 覆盖，共享仓
 * 并行他侧提交/脏改不误伤本变更证据。
 * 2026-12-30-closeout-evidence-head-drift-immunity：inputManifestSha 升格为 own 交付面唯一内容绑定，
 * 任一侧缺席（null / 旧存量无此字段）即判漂移（fail-closed，旧记录一次性重跑后即带非 null 值）——
 * 忽略 head/dirtyFaceHash 后不得再让 null===null 放行；micro 复核点同样走本口径（FR-01）。
 */
function compareDeliveryEvidenceMeta(metaNow, metaStored) {
  const drift = []
  if (!metaStored || typeof metaStored !== 'object') return { valid: false, drift: ['meta_stored_missing'] }
  if (!metaNow || typeof metaNow !== 'object') return { valid: false, drift: ['meta_now_missing'] }
  const eq = (a, b) => (a ?? null) === (b ?? null)
  if (!eq(metaNow.planHash, metaStored.planHash)) drift.push('planHash')
  if (!eq(metaNow.anchorHash, metaStored.anchorHash)) drift.push('anchorHash')
  if (!eq(metaNow.checksConfigHash, metaStored.checksConfigHash)) drift.push('checksConfigHash')
  if (!eq(metaNow.depsHash, metaStored.depsHash)) drift.push('depsHash')
  if (metaNow.inputManifestSha == null || metaStored.inputManifestSha == null || metaNow.inputManifestSha !== metaStored.inputManifestSha) drift.push('inputManifestSha')
  const a = metaNow.codeVersion || {}
  const b = metaStored.codeVersion || {}
  if (!eq(a.patchSha256, b.patchSha256)) drift.push('codeVersion.patchSha256')
  return { valid: drift.length === 0, drift }
}

/**
 * 交付面证据一致性的统一评估（v3 / 非 micro / 非升档）：结构+状态+充分性+预期计划对账（
 * evaluateVerifyEvidence，metaNow 传 null 避免全仓 meta 误伤）+ 交付面 meta 比对
 * （compareDeliveryEvidenceMeta）。allowAllSkipped 同 evaluateVerifyEvidence。
 */
export function evaluateDeliveryEvidence({ verifyPlan, metaNow = null, expectedPlan = null, allowAllSkipped = false } = {}) {
  const base = evaluateVerifyEvidence({ verifyPlan, metaNow: null, expectedPlan, allowAllSkipped })
  const reasons = [...base.reasons]
  if (metaNow != null) {
    const m = compareDeliveryEvidenceMeta(metaNow, verifyPlan && verifyPlan.meta)
    for (const d of m.drift) reasons.push(`meta_drift:${d}`)
  }
  const uniq = [...new Set(reasons)]
  return { ...base, ok: uniq.length === 0, reasons: uniq }
}

/**
 * 计划项身份投影（P0-2 r3）：统一比较当前预期计划项与持久化证据项的字段集。
 * 只取可判定身份字段（name/sources/required/repo/cwd/command/dedupKey/presetStatus），
 * 证据与预期计划经同一投影后逐项对账。
 */
export function projectVerifyPlanItem(it) {
  if (!it || typeof it !== 'object') return null
  const sources = Array.isArray(it.sources)
    ? [...new Set(it.sources.filter((s) => typeof s === 'string'))].sort()
    : []
  return {
    name: typeof it.name === 'string' ? it.name : '',
    sources,
    required: it.required === true,
    repo: it.repo ?? 'main',
    cwd: it.cwd ?? '',
    command: it.command ?? '',
    dedupKey: it.dedupKey ?? '',
    presetStatus: it.presetStatus ?? null,
  }
}

/** 计划对象 / items 数组 → 规范化预期项列表（落盘 expected_items 与对账共用）。 */
export function projectVerifyPlanItems(planOrItems) {
  const list = Array.isArray(planOrItems)
    ? planOrItems
    : (planOrItems && Array.isArray(planOrItems.items) ? planOrItems.items : [])
  return list.map(projectVerifyPlanItem).filter(Boolean)
}

function reconcileVerifyPlanItems(expectedItems, evidenceItems) {
  const reasons = []
  const exp = expectedItems.map(projectVerifyPlanItem).filter(Boolean)
  const ev = evidenceItems.map(projectVerifyPlanItem)
  const used = new Array(ev.length).fill(false)
  const keyOf = (x) => JSON.stringify(x)
  for (const e of exp) {
    const k = keyOf(e)
    const exact = ev.findIndex((x, i) => !used[i] && x && keyOf(x) === k)
    if (exact !== -1) { used[exact] = true; continue }
    const sameDedup = ev.findIndex((x, i) => !used[i] && x && e.dedupKey && x.dedupKey === e.dedupKey && x.name === e.name)
    if (sameDedup !== -1) {
      const x = ev[sameDedup]
      reasons.push(x.required !== e.required ? `required_downgrade:${e.name}` : `item_identity_mismatch:${e.name}`)
      used[sameDedup] = true
      continue
    }
    const sameName = ev.findIndex((x, i) => !used[i] && x && x.name === e.name)
    if (sameName !== -1) {
      reasons.push(`item_identity_mismatch:${e.name}`)
      used[sameName] = true
      continue
    }
    reasons.push(`plan_item_missing:${e.name}`)
  }
  for (let i = 0; i < ev.length; i++) {
    if (used[i] || !ev[i]) continue
    const x = ev[i]
    const matchesExpected = exp.some((e) => keyOf(e) === keyOf(x))
    reasons.push(matchesExpected ? `plan_item_duplicate:${x.name}` : `plan_item_unexpected:${x.name}`)
  }
  return reasons
}

/**
 * 统一验证证据有效性判定（2026-12-22 返修 P0-3；P0-2 r3 增预期计划逐项对账）：
 * 首次登记 / 断点恢复 / 缓存复用 / 归档守卫共同使用，单点定义于 Layer 安全的本模块。
 *
 * 判据（全部满足才 ok）：
 * - verify_plan 为非空 items 数组且 meta.planHash 在场（结构可信，不凭 gate_summary 文本）
 * - 每项形态合法（name 非空、status ∈ executed|skipped|failed）；executed 必须 exitCode===0
 * - 零 failed 项；全部 required 项 executed ∧ exitCode 0
 * - 至少一项 executed ∧ exitCode 0（零执行 / 全 skipped 不得视为充分）
 * - sufficiency === 'sufficient'
 * - **预期计划逐项对账**：expectedPlan（或持久化 expected_items）与 items 的
 *   {name,sources,required,repo,cwd,command,dedupKey,presetStatus} 多重集完全一致；
 *   缺失强制项/重复/替换/required 降级/身份不匹配均拒绝，无预期计划快照亦 fail-closed
 * - 提供 metaNow 时四元组一致（实质漂移即失效）；无 metaNow 仅做结构/状态判定
 * - allowAllSkipped（v3/v2 交付面一致性口径，2026-12-30-verify-evidence-final-consistency）：
 *   允许全部项 skipped（无测试面/未配置 lint 的合法跳过——失败/非零退出/required 未执行仍拒收），
 *   micro 首次登记/归档守卫保持默认严格（要求至少一项 executed ∧ exit 0）。
 * @returns {{ ok: boolean, reasons: string[], executedPassed: number, skippedCount: number, failedCount: number }}
 */
export function evaluateVerifyEvidence({ verifyPlan, metaNow = null, expectedPlan = null, allowAllSkipped = false } = {}) {
  const vp = verifyPlan
  if (!vp || typeof vp !== 'object' || !Array.isArray(vp.items) || vp.items.length === 0) {
    return { ok: false, reasons: ['verify_plan_missing'], executedPassed: 0, skippedCount: 0, failedCount: 0 }
  }
  const reasons = []
  if (!vp.meta || typeof vp.meta !== 'object' || typeof vp.meta.planHash !== 'string' || !vp.meta.planHash) reasons.push('meta_missing')
  let executedPassed = 0
  let skippedCount = 0
  let failedCount = 0
  for (let i = 0; i < vp.items.length; i++) {
    const it = vp.items[i]
    if (!it || typeof it !== 'object' || typeof it.name !== 'string' || !it.name.trim() || !['executed', 'skipped', 'failed'].includes(it.status)) {
      reasons.push(`item_corrupt:${i}`)
      continue
    }
    if (it.status === 'failed') {
      failedCount++
      reasons.push(`item_failed:${it.name}`)
    } else if (it.status === 'skipped') {
      skippedCount++
    } else if (it.status === 'executed') {
      if (it.exitCode === 0) executedPassed++
      else reasons.push(`item_invalid_exit:${it.name}`)
    }
    if (it.required === true && !(it.status === 'executed' && it.exitCode === 0)) {
      reasons.push(`required_item_failed:${it.name}`)
    }
  }
  // P0-2 r3：当前预期验证计划与持久化证据逐项身份对账（不能只信已有 items + meta.planHash）。
  const expectedSource = expectedPlan != null
    ? expectedPlan
    : (Array.isArray(vp.expected_items) ? { items: vp.expected_items } : null)
  if (!expectedSource) {
    reasons.push('expected_plan_missing')
  } else {
    const expectedList = Array.isArray(expectedSource)
      ? expectedSource
      : (expectedSource && Array.isArray(expectedSource.items) ? expectedSource.items : null)
    if (!expectedList) reasons.push('expected_plan_missing')
    else if (expectedList.length === 0) reasons.push('expected_plan_empty')
    else {
      if (!Array.isArray(expectedSource) && Array.isArray(expectedSource.errors) && expectedSource.errors.length > 0) {
        reasons.push('expected_plan_errors')
      }
      if (!Array.isArray(expectedSource) && typeof expectedSource.planHash === 'string' && expectedSource.planHash
        && typeof vp.meta?.planHash === 'string' && vp.meta.planHash && expectedSource.planHash !== vp.meta.planHash) {
        reasons.push('plan_hash_mismatch')
      }
      reasons.push(...reconcileVerifyPlanItems(expectedList, vp.items))
    }
  }
  if (!allowAllSkipped) {
    if (executedPassed === 0) reasons.push('sufficiency_insufficient')
    if (vp.sufficiency !== 'sufficient') reasons.push('sufficiency_insufficient')
  }
  if (metaNow != null) {
    const r = compareVerifyEvidenceMeta(metaNow, vp.meta)
    if (!r.valid) for (const d of r.drift) reasons.push(`meta_drift:${d}`)
  }
  const uniq = [...new Set(reasons)]
  return { ok: uniq.length === 0, reasons: uniq, executedPassed, skippedCount, failedCount }
}

/**
 * gate run 在场谓词（2026-12-21-micro-spec-core D-031@v1；2026-12-22 P0-3 返修统一判据）：
 * verify_plan 经统一证据评估为有效（非空 items、无 failed/损坏、required 全绿、至少一项
 * executed ∧ exit 0、sufficiency === sufficient、meta.planHash 在场）——failed/缺失/损坏/
 * 不充分证据不得被自动勾选豁免。
 */
export function hasGateRun(st) {
  return Boolean(st && evaluateVerifyEvidence({ verifyPlan: st.verify_plan }).ok)
}

/**
 * micro 自动翻格豁免共享谓词（D-031@v1）：单点定义于 Layer 安全的本模块（仅依赖
 * node:fs / node:path / js-yaml）——哨兵 / flow-review / flow-micro / flow.js 共用，不各处手写。
 * 精确式：(st.mode === 'micro' || Boolean(st.escalated_from_micro)) && st.auto_ticked === true && hasGateRun(st)。
 * 豁免粒度 = change 级（父包 R-07 口径）。
 */
export function isMicroAutoTicked(st) {
  if (!st || typeof st !== 'object') return false
  return (st.mode === 'micro' || Boolean(st.escalated_from_micro)) && st.auto_ticked === true && hasGateRun(st)
}

/**
 * flow 相位推断单源（2026-12-24-agent-blackbox-contract task-02：从 flow.js status 内联计算提取，
 * 供 flow status 与 next.js detectNextStep 共用——同一状态两处不再各算各的）。
 * label 与原 flow.js 内联中文串逐字一致（人类面零变化）；key 为机器面枚举 spec|execute|archive。
 * facts 由调用方传入现算事实（designSectionsFilled 来自 flow-review.js，本模块保持叶子性不引入它）：
 *   { designFilled, frFilled, bindingsFilled, bindingsTotal, subDone: string[] }
 * 相位看批准（2026-10-19-thin-order-canon）：docs 齐但未批准仍停 spec（防 status 中途查询面诱导先执行）；
 * autopilot 是用户显式豁免、进执行段。缺省/空 state 回落 spec 初相，不抛错。
 * @returns {{ key: 'spec'|'execute'|'archive', label: string }}
 */
export function resolveFlowPhase(state, facts = {}) {
  const st = state && typeof state === 'object' ? state : {}
  const {
    designFilled = false, frFilled = false, bindingsFilled = 0, bindingsTotal = 0,
    subDone = [],
  } = facts && typeof facts === 'object' ? facts : {}
  const specApproved = st.spec_approved === true
  const autopilotOn = st.autopilot === true
  // 2026-12-29 D-018@v2：升档后未批准态——ledger 虽在 micro 阶段已 done，仍须回到 spec 断点等用户批准，
  // 不得被下方归档判定覆盖成「③ 归档」（收敛验收实测：next 指向 flow done 而非 approve）。
  const escalatedUnapproved = st.escalated_from_micro != null && st.escalated_from_micro !== false && st.mode !== 'micro' && !specApproved && !autopilotOn
  const specFilled = designFilled && frFilled && bindingsFilled >= bindingsTotal && bindingsTotal > 0
  let key = 'spec'
  let label = '① spec（填 FR + design 槽）'
  if (st.mode === 'micro' && !st.escalated_from_micro) {
    // 2026-12-29 D-017@v1：Micro 免规格审批直接实施
    key = 'execute'; label = '② 执行（Micro 免审批·直接实施）'
  } else if (escalatedUnapproved) {
    key = 'spec'
    label = specFilled
      ? '① spec（升档 v3·待用户批准：flow approve --user-confirmed）'
      : '① spec（升档 v3·补 design 四节与 FR 绑定后 flow approve --user-confirmed）'
  } else if (specFilled) {
    if (specApproved) { key = 'execute'; label = '② 执行（已批准·写代码跑测试）' }
    else if (autopilotOn) { key = 'execute'; label = '② 执行（autopilot 豁免·写代码跑测试）' }
    else { key = 'spec'; label = '① spec（→ 待用户批准：摘要给用户后 flow approve）' }
  }
  if (Array.isArray(subDone) && subDone.includes('ledger') && !escalatedUnapproved) { key = 'archive'; label = '③ 归档（flow done 收口）' }
  return { key, label }
}
