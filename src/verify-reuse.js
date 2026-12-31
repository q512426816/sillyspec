/**
 * verify-reuse.js — 验证证据复用五条件规则单源（2026-12-24-agent-verify-reuse，父包 I6）
 *
 * 为什么需要：同一验证重复执行是 Agent 最大的浪费面之一——当代码内容 / 命令与环境 / 输入与覆盖范围 /
 * 可信成功证据 / 依赖均未变时，已有成功证据应直接复用；漂移只重跑受影响项；独立全量门（pre-push/CI）保留。
 * 2026-12-25-agent-efficiency-review-fix FR-03（D-005@v2，复潮 D-002@v1）：接入 flow done micro 统一验证计划的真实执行路径——
 * planVerifyReuse 按预期项逐项评估五条件（evaluateReuseChecks），可复用项交 runVerifyPlan(reusableEvidence) 直接产出证据不执行；
 * 漂移只重跑受影响项；最终 evaluateVerifyEvidence 逐项对账与独立全量门（pre-push/CI）不变。v3 轻量道 P2 测试账本零改动。
 */

/** 五条件单源（任一不满足即不可复用） */
export const REUSE_CONDITIONS = Object.freeze([
  { key: 'codeSame', label: '相同代码内容' },
  { key: 'commandAndEnvSame', label: '相同验证命令及运行环境' },
  { key: 'inputAndScopeSame', label: '相同验证输入与覆盖范围' },
  { key: 'trustedPassedEvidence', label: '已有可信成功证据' },
  { key: 'depsUnchanged', label: '未发生影响结果的依赖变化' },
])

/**
 * 是否可复用已有验证证据：五条件全为 true 才 true；任一为假 / 缺省 / 非法入参一律 false（不抛错）。
 * @param {Record<string, boolean>|null|undefined} checks
 * @returns {boolean}
 */
export function canReuseEvidence(checks) {
  if (!checks || typeof checks !== 'object') return false
  return REUSE_CONDITIONS.every((c) => checks[c.key] === true)
}

/** 规则句（提示词 / 文档引用单源）：复用条件 + 漂移只重跑受影响项 + 独立全量门保留 */
export function describeReuseRule() {
  return '验证证据复用：只有' + REUSE_CONDITIONS.map((c) => c.label).join(' / ') + '五条件全部成立时才复用已有成功证据；发生漂移只重跑受影响项（不得借复用跳过受影响面）；独立全量门（pre-push / CI）始终保留。'
}

import { projectVerifyPlanItem } from './flow-state.js'

/** 项身份投影（排除 name——name 是位置标签，同命令不同序号仍同款）；其余字段与对账投影同源 */
export function itemIdentity(it) {
  const p = projectVerifyPlanItem(it)
  if (!p) return null
  const { name, ...rest } = p
  return rest
}

/**
 * 单项五条件评估（fail-closed：任一缺省/不满足即 false）。
 *   codeSame=codeVersion.patchSha256 全等（2026-12-30-closeout-evidence-head-drift-immunity FR-01：不再绑定
 *     全仓 codeVersion.{head,dirtyFaceHash}——HEAD^{tree} 随并行他侧提交漂移、dirtyFaceHash 含他侧未提交 WIP，
 *     共享仓下恒漂移使通过项永远不可复用；own 交付内容改由 inputAndScopeSame 的 inputManifestSha 兜底）；
 *   commandAndEnvSame=command+cwd+repo ∧ checksConfigHash 全等；
 *   inputAndScopeSame=项身份全等 ∧ anchorHash 全等 ∧ inputManifestSha（own 交付面内容绑定）双方在场且全等
 *     （缺席即不可复用——忽略 head/dirtyFaceHash 后 null===null 不得放行）；trustedPassedEvidence=executed∧exit0∧outputSha256 在场；
 *   depsUnchanged=meta.depsHash 双方在场且全等。每项经 canReuseEvidence 单源判定。
 */
export function evaluateReuseChecks({ priorItem = null, priorMeta = null, expectedItem = null, metaNow = null } = {}) {
  const eq = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  const pi = priorItem ? itemIdentity(priorItem) : null
  const ei = expectedItem ? itemIdentity(expectedItem) : null
  const pm = priorMeta && typeof priorMeta === 'object' ? priorMeta : {}
  const mn = metaNow && typeof metaNow === 'object' ? metaNow : {}
  const pmCv = pm.codeVersion && typeof pm.codeVersion === 'object' ? pm.codeVersion : {}
  const mnCv = mn.codeVersion && typeof mn.codeVersion === 'object' ? mn.codeVersion : {}
  const checks = {
    codeSame: Boolean(priorItem && expectedItem && pm.codeVersion != null && mn.codeVersion != null && eq(pmCv.patchSha256 ?? null, mnCv.patchSha256 ?? null)),
    commandAndEnvSame: Boolean(pi && ei && pi.command === ei.command && pi.cwd === ei.cwd && pi.repo === ei.repo && eq(pm.checksConfigHash, mn.checksConfigHash) && pm.checksConfigHash != null),
    inputAndScopeSame: Boolean(pi && ei && eq(pi, ei) && pm.anchorHash != null && eq(pm.anchorHash, mn.anchorHash)
      && typeof pm.inputManifestSha === 'string' && pm.inputManifestSha && typeof mn.inputManifestSha === 'string' && mn.inputManifestSha
      && pm.inputManifestSha === mn.inputManifestSha),
    trustedPassedEvidence: Boolean(priorItem && priorItem.status === 'executed' && priorItem.exitCode === 0 && typeof priorItem.outputSha256 === 'string' && priorItem.outputSha256),
    depsUnchanged: Boolean(typeof pm.depsHash === 'string' && pm.depsHash === mn.depsHash),
  }
  const reasons = REUSE_CONDITIONS.filter((c) => checks[c.key] !== true).map((c) => c.key)
  return { checks, reasons, reusable: canReuseEvidence(checks) }
}

/**
 * 按预期计划逐项决策复用：每项在既有证据里找首个五条件全满足者（每条既有证据至多消费一次）。
 * @param {{ priorVerifyPlan: object|null, expectedPlan: object|object[]|null, metaNow: object|null }} opts
 * @returns {{ reusable: Record<number, object>, decisions: Array<{name:string, reused:boolean, from?:string, reasons?:string[]}> }}
 */
export function planVerifyReuse({ priorVerifyPlan = null, expectedPlan = null, metaNow = null } = {}) {
  const priorItems = priorVerifyPlan && Array.isArray(priorVerifyPlan.items) ? priorVerifyPlan.items : []
  const priorMeta = priorVerifyPlan && priorVerifyPlan.meta ? priorVerifyPlan.meta : null
  const expectedList = Array.isArray(expectedPlan) ? expectedPlan : (expectedPlan && Array.isArray(expectedPlan.items) ? expectedPlan.items : [])
  const reusable = {}
  const decisions = []
  const used = new Set()
  expectedList.forEach((exp, idx) => {
    let match = -1
    let lastReasons = ['no_prior_evidence']
    for (let j = 0; j < priorItems.length; j++) {
      if (used.has(j)) continue
      const r = evaluateReuseChecks({ priorItem: priorItems[j], priorMeta, expectedItem: exp, metaNow })
      if (r.reusable) { match = j; break }
      lastReasons = r.reasons
    }
    if (match >= 0) {
      used.add(match)
      const p = priorItems[match]
      reusable[idx] = {
        name: exp.name, sources: [...(exp.sources || [])], required: exp.required === true, repo: exp.repo ?? 'main', cwd: exp.cwd || p.cwd,
        command: exp.command, dedupKey: exp.dedupKey ?? '', presetStatus: exp.presetStatus ?? null,
        exitCode: p.exitCode, durationMs: p.durationMs, outputSha256: p.outputSha256, logPath: p.logPath, status: 'executed',
        reused: true, reusedFrom: { name: p.name, planHash: priorMeta ? priorMeta.planHash : null },
      }
      decisions.push({ name: exp.name, reused: true, from: p.name })
    } else {
      decisions.push({ name: exp.name, reused: false, reasons: priorItems.length === 0 ? ['no_prior_evidence'] : lastReasons })
    }
  })
  return { reusable, decisions }
}
