/**
 * flow.js — 2-调用协议（R7 切片二 / D-002 D-003 D-007 / FR-03~06）。
 *
 * 协议形状属性（机械 harness 可验，非 agent 配额）：轻量跑道 CLI 必需交互 = 2——
 *   ① `flow start`（一次下发：建 change + 基线锚定 + 轻量变更说明 + 全部材料**路径**清单
 *      ——稳定前缀=缓存最优；已存在 change → 恢复简报（盘面状态：checkbox/提交/账本/
 *      dirty files → 做到哪、剩什么））；
 *   ② `flow done`（唯一裁决点：六子步幂等——工件校验/P2 账本对账+亲测/探针/distill/
 *      归档/事件收口）。
 * 中间零协议必需交互；agent 自愿 status/verify 合法不计入（D-007：协议记账单位=change 级
 * ≈ 一次 GSD Phase；task 卡是干活单位非协议检查点）。
 *
 * fail-closed 三句（用户裁定钉死）：①亲自实测失败=整单 FAIL exit≠0（不继续 distill/归档）；
 * ②实测超时=失败（同 quick 门，无部分成功当绿）；③半态可重入不可假绿——归档子步未完成前
 * change 仍 active，重入从断点续不新开 change。
 *
 * 配置（local.yaml，config-schema 注册；design 措辞 `flow: thin|legacy` 落地为单键
 * `flow.mode: thin|legacy`——YAML 单键形态语义一致）：缺省 thin（2026-09-25-thin-default-flip
 * 入口归一——D-010@v2 实验通道定位由轻量变更加固件【设计记录/测试绑定/patch 留档/预段收编】推翻，
 * quick 退役第 1 步）；legacy=显式回旧道，既有 run <stage> 全族逐字不动，flow start 拒跑并指路
 * （切回一行 yaml）。thin change 上跑 run <stage> =
 * 混跑回退（flow-state 落 legacy_fallback，flow done 按厚档裁决——两套记账不叠加）。
 *
 * 状态落文件不落 DB（红线）：.sillyspec/changes/<名>/flow-state.yaml（tier/baseline_commit/
 * 六子步完成标记/legacy_fallback/route_hint）——fs-atomic 原子写，缺文件=未参与 thin。
 * 幂等循 task-done 先例：子步各查自身完成标记，中断半态重入断点续，中段失败精确报告。
 */
import { existsSync, readFileSync, writeFileSync, readdirSync, appendFileSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { runtimeStatePath, runtimeTempPath } from './runtime-paths.js'
import { join, relative, dirname, isAbsolute } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import yaml from 'js-yaml'
import { git, gitQuiet, gitRead, readGitStatusZ, readGitNameOnlyZ, parseGitStatusZ } from './git-helper.js'
import { beginFlowSnapshot, endFlowSnapshot, sharedHead, snapshotStatusZ, sharedDiffNameOnlyPaths, sharedDiffNameOnlyRead, sharedCommitLogText } from './flow-snapshot.js'
import { scopeTelemetryRefs } from './knowledge-graph.js'
// 防复潮过滤单一源（2026-11-12-freeze-decision-recall FR-03）：两处注入面共用谓词，
// 防「改一处漏一处」的口径漂移。
import { isRecallRelevant, isRecallRelevantScored } from './knowledge-match.js'
import { writeAtomicSync } from './fs-atomic.js'
import { readDocTrackingFromRepo } from './config-schema.js'
import { readTddMode, renderTddPolicyLine } from './tdd-policy.js'
import { resolveLocalYaml } from './config-cat.js'
// 变更身份行单一来源（2026-11-15-change-key-visibility）：新建横幅与 adopt 收编两处接线
import { renderChangeIdentityLine } from './change-identity.js'
import { resolveRuntimeRoot, triggerSync, triggerSyncTerminalStrict, assertDatedChangeName } from './run/shared.js'
import { detectUiTouch, buildUiGuidanceLines, runUiVisualProbe, readUiVisualGate, UI_EVIDENCE_FILENAME } from './ui-visual.js'
import { runHunkAttributionGate, readHunkGate, renderHunkAttributionLines } from './hunk-attribution.js'
// 2026-10-13-thin-sync-stage：FLOW_STATE_FILE/readFlowState 单一源上移叶子模块 flow-state.js
// （progress.js 同步投影也要读；叶子化避免 progress.js 为读一个状态文件拉入本协议整条
// 依赖链——评审 P3 勘误：非静态循环依赖，本文件 import 闭包实测不达 progress.js）；
// re-export 保持 `import('../flow.js')`（run/command.js 既有动态引用）导出面不变。
import { FLOW_STATE_FILE, readFlowState, isMicroAutoTicked, projectVerifyPlanItems, resolveFlowPhase } from './flow-state.js'
// 交付边界（2026-12-14-delivery-boundary-review task-05 / FR-01、FR-04）：消费 task-01/02 共享底座——均为 fs/path 叶子方向，
// 静态 import 不引入环；本文件不长出第二套裁决解析（拆分确认统一经完整道 complete.js 的 parseDeliveryDecision）。
import { readProposal, readBoundaryLedger, detectLegacyMasterConflict, diffDelivery } from './delivery-boundary.js'
import { validateDeliveryStructure, computeManifestDigest, resolveCanonicalProjectIdentity, readBoundaryFreezeState } from './delivery-canonical.js'
import { validateArchitectureAssessment, renderMasterAlternative } from './delivery-architecture.js'
import { withStrictLock } from './delivery-lock.js'
export { FLOW_STATE_FILE, readFlowState }

const SUBSTEPS = ['artifacts', 'ledger', 'patch', 'review', 'probes', 'distill', 'archive', 'events']

/**
 * 阻断点结构化尾块（2026-12-24-agent-blackbox-contract task-04 / D-005@v1 / D-019@v1）：既有 console.error 散文
 * 原位保留（多行出路口与修复指引含既有测试断言短语），统一七段（⛔ 阻断 [code] / 当前阶段 / 阻断原因 / 缺失条件 /
 * 下一步 / 完成后 / 是否需要用户决策）追加其后并置 emitted（主入口兜底不再重复）；next_actions / resume_command 由
 * cli-result.resolveRecovery 按当前真实状态现算（D-001@v1，不在此硬编码恢复命令）；退出码仍由调用方既有 process.exit(N)
 * 决定（码表 exit 与之一致，D-015@v1 按命令面分码：flow 面 change_missing=1）。尾块失败不影响既有阻断。
 */
async function emitFlowBlock(opts) {
  try {
    const { block } = await import('./cli-result.js')
    await block({ command: opts.command || 'flow done', change: opts.change, stage: 'flow', task: opts.task || null, reasonCode: opts.reasonCode, reason: opts.reason || '', missing: opts.missing || [], requiresUser: opts.requiresUser ?? null, extra: opts.extra || null, cwd: opts.cwd }, { json: Boolean(opts.json) })
  } catch { /* 结构化尾块失败不影响既有阻断输出与退出码 */ }
}

/** 原子写 flow-state（patch 合并，幂等）。 */
export function writeFlowState(changeDir, patch) {
  const cur = readFlowState(changeDir) || {}
  writeAtomicSync(join(changeDir, FLOW_STATE_FILE), yaml.dump({
    tier: 'thin',
    legacy_fallback: false,
    // substeps 只在下方深合并行声明一次（2026-11-30-lint-undef-gate：此处曾有重复占位键，
    // 被最后的深合并键恒覆盖——no-dupe-keys 命中面，删除行为等价）
    ...cur,
    ...patch,
    substeps: { ...(cur.substeps || {}), ...(patch.substeps || {}) },
    updatedAt: new Date().toISOString(),
  }, { lineWidth: 120 }) + '\n')
}

/** 隔离旧 review.json（结论对着旧批准/旧补答/旧冻结面，不得作为当前评审结果复用）。 */
function quarantineReviewJson(changeDir, reason) {
  const reviewPath = join(changeDir, 'review.json')
  if (!existsSync(reviewPath)) return null
  const ts = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '')
  let target = `${reviewPath}.superseded-${ts}`
  let n = 1
  while (existsSync(target)) target = `${reviewPath}.superseded-${ts}-${n++}`
  renameSync(reviewPath, target)
  console.warn(`⚠️ ${reason}：旧 review.json 已隔离为 ${target}（旧评审结论失效，需重评）`)
  return target
}

/**
 * 已确认评审证据快照（2026-12-18-thin-flow-doc-protocol 七次复核返修）：评审投递
 * （review.json，评审者写）与已确认证据（review-evidence.json，CLI 唯一写入者）分离。
 * 登记校验通过时以同一次读取的 raw 固化；此后收据、review_binding 与最终归档
 * review.json 均以本快照为唯一权威源，close-receipt 落盘（证据冻结点）后对投递面的
 * 覆盖一律隔离不采信。失效评审（重批/基线漂移/补答变化/豁免切换）时同步删除。
 */
const REVIEW_EVIDENCE_FILE = 'review-evidence.json'
function writeReviewEvidence(changeDir, raw) {
  writeAtomicSync(join(changeDir, REVIEW_EVIDENCE_FILE), raw)
}
function removeReviewEvidence(changeDir) {
  try { unlinkSync(join(changeDir, REVIEW_EVIDENCE_FILE)) } catch { /* 无快照 */ }
}

/**
 * 冻结收据隔离（九次复核返修）：已冻结收据与冻结标记同生命周期——评审轮次更替
 * （重新派发/重冻结重评）或轮次身份验证失败时，旧收据必须隔离、标记必须清除，
 * 杜绝「新评审 + 旧冻结收据」混搭；不动快照（新轮次快照可能有效）。
 */
function quarantineFrozenReceipt(changeDir, reason) {
  const receiptPath = join(changeDir, 'close-receipt.md')
  if (existsSync(receiptPath)) {
    const ts = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '')
    let target = `${receiptPath}.superseded-${ts}`
    let n = 1
    while (existsSync(target)) target = `${receiptPath}.superseded-${ts}-${n++}`
    renameSync(receiptPath, target)
    console.warn(`⚠️ ${reason}：已冻结收据隔离为 ${target}（新轮次须重新冻结）`)
  }
  try { writeFlowState(changeDir, { review_evidence_frozen: null }) } catch { /* 无 flow-state（如仅清理残留）*/ }
}

/**
 * 评审证据整体失效（八次复核返修）：快照、冻结标记与已冻结收据同生命周期——收据的
 * 评审结论引用已失效快照时必须一并隔离，杜绝「重新派发的评审 + 旧冻结收据」混搭。
 * 凡使 review 结论失效的路径（缓存不可复用/重批/基线漂移/补答变化/豁免切换/turbo/
 * 冻结面漂移重评/新轮次重新登记）统一本入口，不再只删快照。
 */
function invalidateReviewEvidence(changeDir, reason) {
  removeReviewEvidence(changeDir)
  quarantineFrozenReceipt(changeDir, reason)
}

/**
 * 「已搬迁但评审证据终裁未完成」可恢复态识别（八次复核返修）：终裁失败阻断退出后目录
 * 已在归档区、archive 未标 done。重入时校验归档目录内快照与 review_binding 摘要一致
 * （信任根 = 随目录搬迁的 flow-state binding），即可从可信快照继续终裁——不要求人工搬回。
 */
function identifyPendingFinalize(destDir) {
  const st = readFlowState(destDir)
  if (!st || st.doc_protocol !== 'v3') return { ok: false, reason: '非 v3 归档态' }
  const b = st.review_binding
  if (!b || b.review_kind !== 'real' || !b.review_sha256) return { ok: false, reason: '无真实评审绑定（豁免/turbo 无终裁面）' }
  const ss = st.substeps || {}
  if (ss.archive === 'done') return { ok: false, reason: 'archive 已 done' }
  const notDone = Object.entries(ss).filter(([, v]) => v !== 'done').map(([k]) => k)
  const unexpected = notDone.filter((k) => k !== 'archive' && k !== 'events')
  if (unexpected.length > 0) return { ok: false, reason: `前置子步未完成：${unexpected.join('、')}` }
  const evPath = join(destDir, REVIEW_EVIDENCE_FILE)
  if (!existsSync(evPath)) return { ok: false, reason: '归档目录缺评审证据快照（review-evidence.json）' }
  let raw = ''
  try { raw = readFileSync(evPath, 'utf8') } catch { return { ok: false, reason: '归档目录评审证据快照不可读' } }
  const digest = sha256Text(raw)
  if (digest !== b.review_sha256) return { ok: false, reason: '归档目录快照与 review_binding 摘要不一致（不可信，需人工核对）' }
  if (b.review_verdict !== 'PASS') return { ok: false, reason: 'review_binding 结论非 PASS' }
  return { ok: true, reason: '搬迁已完成、终裁未完成', evidence: { raw, sha256: digest, dispatchId: b.dispatch_id ?? null } }
}

/**
 * v3 spec 依赖结果统一失效：审批/基线/补答内容变化时，artifacts/contract/acceptance/
 * risk-recheck/review 全部失效并隔离旧 review.json。ledger 实测与 patch 冻结与 spec 正文
 * 无关，保持 done 幂等跳过；risk_recheck 默认保留（补答重验需要 supplemented）。
 */
function invalidateSpecDependentResults(changeDir, reason, { clearRiskState = false } = {}) {
  quarantineReviewJson(changeDir, reason)
  invalidateReviewEvidence(changeDir, reason)
  writeFlowState(changeDir, {
    substeps: { artifacts: null, contract: null, acceptance: null, 'risk-recheck': null, review: null },
    acceptance: null,
    acceptance_rendered_at: null,
    accept_contract_drift: null,
    review_binding: null,
    review_dispatch: null,
    ...(clearRiskState ? { risk_recheck: {} } : {}),
  })
}

/**
 * P0-2 FR-03：按依赖分量失效计划执行选择性失效（替代全量清空）。
 * 只清 invalidated 列出的子步及其耦合字段；未列出的保持既有记录（含验收 carried_over）。
 */
function applySpecInvalidationPlan(changeDir, sel, { reason = '依赖分量变化' } = {}) {
  const invalidated = Array.isArray(sel && sel.invalidated) ? sel.invalidated : []
  const substeps = {}
  for (const k of invalidated) substeps[k] = null
  const patch = { substeps }
  if (sel.clearReview) {
    quarantineReviewJson(changeDir, reason)
    invalidateReviewEvidence(changeDir, reason)
    patch.review_binding = null
    patch.review_dispatch = null
  }
  if (sel.clearRiskState) patch.risk_recheck = {}
  if (invalidated.includes('acceptance')) {
    patch.acceptance = null
    patch.acceptance_rendered_at = null
  }
  if (invalidated.includes('contract')) patch.accept_contract_drift = null
  writeFlowState(changeDir, patch)
}

/** 批准通道取值（2026-10-12-approve-channel-attest）：flow done 回显与遥测同源——历史变更
 *  无 channel 字段时归一 unattested-legacy（2026-10-12 之前真批/自批不可区分的留痕形态），
 *  autopilot 是用户显式豁免通道非批准。三态封闭集（user-confirmed/agent-self/unattested）是
 *  治理域（谁在主张批准），不承载内容语义——开放内容走 spec_rejected_reason 自由文本。 */
// 2026-12-25-agent-efficiency-review-fix FR-04（D-006@v2）：铁律分栏单源（九条硬规则全形态恒在）
import { stageOutputHint, readOrderHint, hardRuleLines, inquiryRuleLine } from './output-slim.js'
import { needsUserQuestion, archiveEndAuthorized } from './ask-resume.js'

export function approveChannelOf(st) {
  const s = st || {}
  if (s.autopilot) return 'autopilot'
  if (s.spec_approved_channel) return String(s.spec_approved_channel)
  return s.spec_approved ? 'unattested-legacy' : 'none'
}

/**
 * 统一审批有效性判定（2026-12-29 D-017@v1）：
 * - 未升档 Micro 免规格审批（mode: micro，不写 spec_approved/approval）。
 * - 升档（escalated_from_micro）后按普通轻量 v3：必须 spec_approved=true 且显式 user-confirmed/user-instruction 通道；
 *   无 flag unattested / agent-self 不算有效（cmdFlowApprove 拒绝写入）。
 * - 非 micro 旧规则不变：拒绝优先、autopilot 豁免、spec_approved=true。
 */
function specApprovalValid(st) {
  const s = st || {}
  if (s.mode === 'micro' && !s.escalated_from_micro) return true
  if (s.spec_rejected === true && !s.spec_rejected_superseded_at) return false
  if (s.autopilot === true) return true
  if (s.spec_approved !== true) return false
  if (s.escalated_from_micro) {
    const ch = s.spec_approved_channel
    const trusted = ch === 'user-confirmed' || s.approval?.channel === 'user-instruction'
    if (!trusted) return false
  }
  return true
}

/** flow 侧 local.yaml 定位单一源：与 `config cat`（src/config-cat.js resolveLocalYaml）同候选链
 * （spec 根 → cwd 祖先链 → git common-dir）。2026-12-25 新工作区实测：平台 pointer 的 specRoot
 * 尚无 local.yaml 而仓内 `.sillyspec/local.yaml` 在场时，只直读 specBase 会误报「local.yaml
 * 不存在」拒启（config cat 却能读到）。传了 cwd 才走候选链，未命中/异常回落 specBase 原路径
 * （不传 cwd 的直调保持原口径，存量行为零变化）。 */
function resolveFlowLocalYamlPath(specBase, cwd = null) {
  if (cwd) {
    try {
      const hit = resolveLocalYaml(cwd, { specBase })
      if (hit.exists && hit.path) return hit.path
    } catch { /* 候选链异常 → 回落原口径 */ }
  }
  return join(specBase, 'local.yaml')
}

/** 读 flow 侧 local.yaml 文本（同 resolveFlowLocalYamlPath 口径；缺席/读失败返回空串）。 */
function readFlowLocalYamlText(specBase, cwd = null) {
  try { return readFileSync(resolveFlowLocalYamlPath(specBase, cwd), 'utf8') } catch { return '' }
}

/** 读 local.yaml 的 flow 配置（缺省 thin——2026-09-25-thin-default-flip 翻转：入口归一，
 * D-010@v2 实验通道定位由轻量变更加固件（设计记录/测试绑定/patch 留档/预段收编）的数据推翻；
 * 显式 mode: legacy 的仓维持旧道。文本级读同既有习惯）。 */
export function readFlowConfig(specBase, cwd = null) {
  try {
    const raw = readFileSync(resolveFlowLocalYamlPath(specBase, cwd), 'utf8')
    const m = raw.match(/^\s*mode\s*:\s*(thin|legacy)\s*$/m)
    let mode = m ? m[1] : 'thin'
    if (/^flow\s*:\s*(thin|legacy)\s*$/m.test(raw)) mode = raw.match(/^flow\s*:\s*(thin|legacy)\s*$/m)[1]
    const th = raw.match(/^\s*edit_ratio_threshold\s*:\s*([0-9.]+)\s*$/m)
    const en = raw.match(/^\s*edit_ratio_enforcement\s*:\s*(advisory|block)\s*$/m)
    // module_gate_ignore（2026-10-12-thin-module-gate-and-feed）：未登记目录软门的固定忽略清单，
    // 单行逗号串（目录前缀，posix）——列表块形态不支持，readFlowConfig 同款逐键正则防线
    const ig = raw.match(/^\s*module_gate_ignore\s*:\s*(.+)$/m)
    // turbo docs-auto 常设授权档（2026-10-23-turbo-docs-auto）：仓主一行声明纯文档面自动降档；
    // 逐键正则同款防线，未配置/坏值（turbo: off 等）fail-soft 恒 false
    const turboDocsAuto = /^\s*turbo\s*:\s*docs-auto\s*$/m.test(raw)
    // 智能选道授权开关（2026-12-25-intelligent-change-routing）：auto（缺省）= 允许 Agent 自动选
    // Micro；manual = 关闭回退仅用户显式授权。缺省/坏值 fail-soft 恒 auto。
    const routingRaw = raw.match(/^\s*routing\s*:\s*(auto|manual)\s*$/m)
    const routingMode = routingRaw ? routingRaw[1] : 'auto'
    // review_inline_wait（2026-10-23-review-inline-dispatch）：薄道评审平台单调用通道的等待
    // 预算秒数（1-600 正整数有效；缺省/坏值 0=off——回退现状任务书面零回归）
    const riw = raw.match(/^\s*review_inline_wait\s*:\s*([0-9]+)\s*$/m)
    // 评审预算键（2026-12-04-review-pipeline-tiers）：effort/max_tokens/timeout 注入任务书；
    // 三键均未配置 → null（任务书零差异）。
    const eff = raw.match(/^\s*review_effort\s*:\s*(low|medium|high)\s*$/m)
    const mt = raw.match(/^\s*review_max_tokens\s*:\s*([0-9]+)\s*$/m)
    const to = raw.match(/^\s*review_timeout_sec\s*:\s*([0-9]+)\s*$/m)
    const reviewBudget = (eff || mt || to)
      ? { effort: eff ? eff[1] : null, maxTokens: mt ? Number(mt[1]) : null, timeoutSec: to ? Number(to[1]) : null }
      : null
    const dpRaw = raw.match(/^doc_protocol\s*:\s*(v2|v3)\s*$/m)
    const docProtocol = dpRaw ? dpRaw[1] : 'v3'
    return {
      mode, docProtocol,
      editRatioThreshold: th ? Number(th[1]) : 0.5,
      editRatioEnforcement: en ? en[1] : 'advisory',
      moduleGateIgnore: ig ? ig[1].split(',').map((s) => s.trim()).filter(Boolean) : [],
      turboDocsAuto,
      routingMode,
      reviewInlineWaitSeconds: riw ? Math.min(600, Math.max(0, Number(riw[1]))) : 0,
      reviewBudget,
    }
  } catch {
    return { mode: 'thin', docProtocol: 'v3', editRatioThreshold: 0.5, editRatioEnforcement: 'advisory', moduleGateIgnore: [], turboDocsAuto: false, routingMode: 'auto', reviewInlineWaitSeconds: 0, reviewBudget: null }
  }
}

const sha256Text = (s) => createHash('sha256').update(String(s || '').replace(/\r\n/g, '\n'), 'utf8').digest('hex')

/** 评审上下文：design 正文摘要 + 冻结补丁指纹 + 评审内容指纹（派发/回收/复用/归档四环节同源）。 */
async function computeReviewContext(changeDir) {
  const st = readFlowState(changeDir) || {}
  let designText = ''
  try { designText = readFileSync(join(changeDir, 'design.md'), 'utf8') } catch { /* 无 design */ }
  let requirementsText = ''
  try { requirementsText = readFileSync(join(changeDir, 'requirements.md'), 'utf8') } catch { /* 无 requirements */ }
  let patchText = ''
  try { patchText = readFileSync(join(changeDir, 'change.patch'), 'utf8') } catch { /* 无主仓 patch */ }
  let meta = null
  try { meta = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8')) } catch { /* 无 meta */ }
  const { recheckRiskTriage } = await import('./risk-recheck.js')
  const { RISK_DIMENSIONS } = await import('./risk-triage.js')
  const fp = recheckRiskTriage({
    designText, anchor: null, patchTexts: patchText,
    changePatchMeta: { meta, substepsPatch: st.substeps?.patch || 'pending' },
    effectiveExpanded: RISK_DIMENSIONS.map((d) => d.key),
  }).patchFingerprint
  // 评审内容指纹（2026-12-30-review-fingerprint-idempotency FR-01）：判「是否需重评」只看评审员
  // 实际会看的内容（补丁正文/契约/风险/要求/依赖/基线），不看 savedAt/meta.head 等冻结呈现差异；
  // 冻结指纹 patch_fingerprint 保持原严格语义（审计/风险复核/归档）。fail-soft：算不出时缺省字段→旧口径。
  let reviewContent = { fingerprint: null, fields: null }
  try {
    const { computeReviewContentFingerprint } = await import('./review-fingerprint.js')
    const changeName = String(changeDir).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ''
    let effectivePatchText = patchText
    if (!effectivePatchText && meta && meta.scopeAudit && Array.isArray(meta.scopeAudit.repos)) {
      effectivePatchText = meta.scopeAudit.repos
        .filter((r) => r && typeof r.patch === 'string' && r.patch.length > 0)
        .map((r) => r.patch)
        .join('\n')
    }
    let lane = null
    try {
      const { classifyReviewNeed } = await import('./flow-review.js')
      lane = classifyReviewNeed({ changeDir, input: null, patchText: effectivePatchText || null, editRatio: st.edit_ratio ?? null, reviewForce: st.review_force ?? null, change: changeName }).lane || null
    } catch { /* 定档不可得 → lane 不入指纹 */ }
    let probeLines = null
    try {
      const { assembleProbeLinesForScope } = await import('./review-probes.js')
      const asm = assembleProbeLinesForScope(dirname(dirname(changeDir)), 'thin')
      probeLines = asm.lines.length > 0 ? asm.lines : null
    } catch { /* 探针面不可得 → null */ }
    let originalInput = ''
    try {
      const { extractFlowOriginalInput } = await import('./flow-review-pack.js')
      const oi = extractFlowOriginalInput(changeDir)
      originalInput = oi && oi.available !== false && typeof oi.text === 'string' ? oi.text : ''
    } catch { /* 原始需求不可得 → 空串 */ }
    let riskProfileSha = null
    try {
      const { computeSpecDependencyBasis } = await import('./flow-validity.js')
      riskProfileSha = computeSpecDependencyBasis({ changeDir, st, designText, requirementsText }).riskProfileSha || null
    } catch { /* 风险画像不可得 → null */ }
    let depsHash = null
    try {
      const { computeDepsFingerprint } = await import('./verify-plan.js')
      depsHash = computeDepsFingerprint({ cwd: process.env.SILLYSPEC_REPO_CWD || process.cwd() }) || null
    } catch { /* 依赖指纹不可得 → null */ }
    const rfp = computeReviewContentFingerprint({
      change: changeName,
      designText,
      requirementsText,
      patchText: effectivePatchText || '',
      changePatchMeta: meta,
      riskProfileSha,
      reviewRequirements: { lane, probeLines, originalInput },
      depsHash,
    })
    if (rfp && rfp.fingerprint) reviewContent = { fingerprint: rfp.fingerprint, fields: rfp.fields }
  } catch { /* 内容指纹 fail-soft：回退旧口径 */ }
  return {
    design_sha256: sha256Text(designText),
    patch_fingerprint: fp,
    ...(reviewContent.fingerprint
      ? { review_content_fingerprint: reviewContent.fingerprint, review_content_fields: reviewContent.fields }
      : {}),
  }
}

/** 写 review_binding：评审结果绑定当前 design/冻结补丁、派发 ID 与实际 review.json 内容摘要。 */
async function writeReviewBinding(changeDir, { dispatchId = null, kind = 'exempt', reviewSha256 = null, verdict = 'exempt' } = {}) {
  const ctx = await computeReviewContext(changeDir)
  writeFlowState(changeDir, {
    review_binding: {
      ...ctx,
      dispatch_id: dispatchId,
      review_kind: kind,
      review_sha256: reviewSha256,
      review_verdict: verdict,
      bound_at: new Date().toISOString(),
    },
  })
}

/**
 * 统一评审有效性判定：结果登记、缓存复用、归档守卫共用。
 * 校验派发身份、design 摘要、冻结补丁指纹、实际 review.json 内容摘要与结论；
 * 合法豁免（exempt/turbo）与真实评审（real）分型，豁免不得携带 review.json。
 */
/**
 * 真实评审证据一致性（登记/缓存复用/归档守卫共用）：同一次读取的 raw 完成 JSON 解析、schema
 * 校验、派发 ID 提取、结论判定与 SHA256；实际 review.reviewDispatchId、binding.dispatch_id、
 * dispatch.id 三者必须非空且一致，防止并发覆盖产生混合证据。
 */
export async function validateRealReviewEvidence({ raw, binding, dispatch, ctx, allowConsumed = false }) {
  if (typeof raw !== 'string' || raw.length === 0) {
    return { ok: false, reason: 'review.json 缺失/不可读', kind: 'real', quarantine: false, keepDispatch: false }
  }
  const digest = sha256Text(raw)
  const { validateReviewJsonText, isOpenFinding } = await import('./flow-review.js')
  const v = validateReviewJsonText(raw)
  if (!v.ok) return { ok: false, reason: `review.json 无效：${v.errors.join('；')}`, kind: 'real', quarantine: false, keepDispatch: true }
  const actualId = v.review && v.review.reviewDispatchId
  if (!actualId || typeof actualId !== 'string') {
    return { ok: false, reason: '实际 review.json 缺少 reviewDispatchId（派发 ID、绑定 ID、实际评审文件 ID 必须非空且一致）', kind: 'real', quarantine: true, keepDispatch: false }
  }
  if (!dispatch || !dispatch.id) {
    return { ok: false, reason: '真实评审缺少有效 review_dispatch（派发 ID 为空）', kind: 'real', quarantine: true, keepDispatch: false }
  }
  // P0-2 FR-04：派发状态校验——仅 active 可首次消费；consumed 仅允许既有证据复核
  // （validateReviewResultState 重入复活路径）；superseded/cancelled/expired 一律拒收隔离。
  if (dispatch.state && dispatch.state !== 'active') {
    if (!(allowConsumed && dispatch.state === 'consumed')) {
      return { ok: false, reason: `评审派发状态=${dispatch.state}（非 active 不可消费；旧派发迟到结果拒收）`, kind: 'real', quarantine: true, keepDispatch: false }
    }
  }
  if (!binding || !binding.dispatch_id) {
    return { ok: false, reason: 'review_binding.dispatch_id 缺失', kind: 'real', quarantine: true, keepDispatch: false }
  }
  if (actualId !== binding.dispatch_id || binding.dispatch_id !== dispatch.id) {
    return { ok: false, reason: `评审派发 ID 不一致（actual=${actualId} binding=${binding.dispatch_id} dispatch=${dispatch.id}）`, kind: 'real', quarantine: true, keepDispatch: false }
  }
  const verdict = v.review.verdict
  const openP1 = (v.review.findings || []).filter((f) => /^P1$/i.test(String(f.severity || '')) && isOpenFinding(f))
  if (verdict !== 'PASS') return { ok: false, reason: `评审结论非 PASS：${verdict}`, kind: 'real', verdict, openP1, quarantine: false, keepDispatch: true }
  if (openP1.length > 0) return { ok: false, reason: `开放 P1 ${openP1.length} 项`, kind: 'real', verdict, openP1, quarantine: false, keepDispatch: true }
  if (binding.review_sha256 !== digest) return { ok: false, reason: 'review.json 内容摘要与 review_binding 不一致（结果被覆盖/替换）', kind: 'real', digestMismatch: true, quarantine: true, keepDispatch: false }
  if (binding.review_verdict !== 'PASS') return { ok: false, reason: 'review_binding 结论非 PASS', kind: 'real', quarantine: false, keepDispatch: false }
  // 2026-12-30-review-fingerprint-idempotency FR-02/FR-05：新档（带评审内容指纹）按内容指纹比对——
  // 内容相同即有效（savedAt 重冻结/他侧无关提交致 HEAD 变化不影响）；旧档无该字段回退原冻结指纹比较。
  const hasContentFp = Boolean((binding && binding.review_content_fingerprint) || (dispatch && dispatch.review_content_fingerprint))
  if (hasContentFp) {
    const curContentFp = ctx && ctx.review_content_fingerprint
    if (!curContentFp) return { ok: false, reason: '评审内容指纹不可得（无法校验评审有效性）', kind: 'real', quarantine: false, keepDispatch: true }
    if (binding.review_content_fingerprint !== curContentFp) {
      return { ok: false, reason: 'review_binding 与当前评审内容指纹不一致（评审内容已变化，需重评）', kind: 'real', quarantine: false, keepDispatch: false }
    }
    if (dispatch.review_content_fingerprint !== curContentFp) {
      return { ok: false, reason: 'review_dispatch 评审内容已变化（派发后交付/契约内容已变，旧派发过期）', kind: 'real', quarantine: true, keepDispatch: false }
    }
  } else {
    if (binding.design_sha256 !== ctx.design_sha256 || binding.patch_fingerprint !== ctx.patch_fingerprint) {
      return { ok: false, reason: 'review_binding 与当前 design/冻结指纹不一致', kind: 'real', quarantine: false, keepDispatch: false }
    }
    if (dispatch.design_sha256 !== ctx.design_sha256 || dispatch.patch_fingerprint !== ctx.patch_fingerprint) {
      return { ok: false, reason: 'review_dispatch 上下文已过期（派发后 design/冻结补丁已变化）', kind: 'real', quarantine: true, keepDispatch: false }
    }
  }
  return { ok: true, kind: 'real', review: v.review, digest }
}

async function validateReviewResultState({ changeDir, st, cwd, binding = null, dispatch, policyRequired = null, frozen = false } = {}) {
  const b = binding || st?.review_binding || null
  const d = dispatch !== undefined ? dispatch : (st?.review_dispatch || null)
  const reviewPath = join(changeDir, 'review.json')
  const exists = existsSync(reviewPath)
  if (!b) return { ok: false, reason: 'review_binding 缺失', kind: 'missing', quarantine: false, keepDispatch: false }
  if (policyRequired === true && b.review_kind !== 'real') {
    return { ok: false, reason: '当前评审策略要求真实评审，豁免/turbo 缓存失效', kind: b.review_kind, quarantine: exists, keepDispatch: false }
  }
  if (b.review_kind === 'exempt' || b.review_kind === 'turbo') {
    if (exists) return { ok: false, reason: '豁免评审但 review.json 在场（豁免不得携带实际评审结果）', kind: b.review_kind, quarantine: true, keepDispatch: false }
    return { ok: true, kind: b.review_kind, review: null }
  }
  if (b.review_kind !== 'real') {
    return { ok: false, reason: `review_kind 非法或缺失：${b.review_kind ?? 'missing'}`, kind: 'unknown', quarantine: exists, keepDispatch: false }
  }
  const ctx = await computeReviewContext(changeDir)
  // 已确认快照优先（七次复核返修）：快照在场时它是唯一权威证据源——先校验快照本身
  // （三 ID/结论/摘要/指纹），再要求冻结前（close-receipt 生成前）活动投递文件与快照一致。
  let evidenceRaw = null
  const evidencePath = join(changeDir, REVIEW_EVIDENCE_FILE)
  if (existsSync(evidencePath)) {
    try { evidenceRaw = readFileSync(evidencePath, 'utf8') } catch { return { ok: false, reason: 'review-evidence.json 不可读（已确认评审证据损坏）', kind: 'real', quarantine: true, keepDispatch: false } }
  }
  if (evidenceRaw != null) {
    const check = await validateRealReviewEvidence({ raw: evidenceRaw, binding: b, dispatch: d, ctx, allowConsumed: true })
    if (!check.ok) return { ...check, reason: `已确认评审证据无效：${check.reason}` }
    // 冻结后（八次复核返修）：close-receipt 已落盘、证据已冻结——投递面与快照分叉属
    // 预期内迟到覆盖，不再按「冻结前冲突」阻断/删快照/重派发，留给归档终裁隔离重放。
    if (frozen) return { ...check, evidenceRaw, frozen: true }
    if (!exists) return { ok: false, reason: 'review.json 缺失（与已确认评审快照不一致，冻结前冲突）', kind: 'real', quarantine: false, keepDispatch: false }
    let activeRaw = ''
    try { activeRaw = readFileSync(reviewPath, 'utf8') } catch { return { ok: false, reason: 'review.json 不可读（与已确认评审快照不一致，冻结前冲突）', kind: 'real', quarantine: true, keepDispatch: false } }
    if (sha256Text(activeRaw) !== check.digest) {
      // 冻结前冲突：投递区与已确认证据分叉（并发污染或评审者改判均有可能），阻断并由
      // 调用方隔离重评——不自动采信任何一方。附投递面实际结论/派发 ID 供定位。
      const { validateReviewJsonText } = await import('./flow-review.js')
      const av = validateReviewJsonText(activeRaw)
      const note = av.ok ? `verdict=${av.review.verdict}` : '不可解析'
      const activeId = av.ok ? (av.review.reviewDispatchId ?? '缺失') : '—'
      return { ok: false, reason: `review.json 与已确认评审快照不一致（冻结前冲突：投递 ${note}，派发 ID=${activeId}）——投递区被覆盖，需重评或恢复为快照内容`, kind: 'real', digestMismatch: true, quarantine: true, keepDispatch: false }
    }
    return { ...check, evidenceRaw }
  }
  // 冻结后快照被删除属人为破坏：不得静默走存量自愈重建（冻结证据不可凭投递面再造）。
  if (frozen) return { ok: false, reason: '已冻结评审证据快照缺失（review-evidence.json 被删除），需重评', kind: 'real', quarantine: false, keepDispatch: false }
  // 存量自愈（升级前登记的真实评审无快照）：按活动文件校验，通过即由 CLI 补写快照——
  // 下一次判定起切换为快照优先，正常路径零新增操作。
  if (!exists) return { ok: false, reason: 'review.json 缺失', kind: 'real', quarantine: false, keepDispatch: false }
  let raw = ''
  try { raw = readFileSync(reviewPath, 'utf8') } catch { return { ok: false, reason: 'review.json 不可读', kind: 'real', quarantine: true, keepDispatch: false } }
  const check = await validateRealReviewEvidence({ raw, binding: b, dispatch: d, ctx, allowConsumed: true })
  if (check.ok) writeReviewEvidence(changeDir, raw)
  return check
}

/** 当前评审策略：与 review 子步同源 classifyReviewNeed；turbo 生效时评审按豁免处理。 */
async function currentReviewPolicy({ changeDir, st, change, specBase, cwd }) {
  let patchText = null
  try { patchText = readFileSync(join(changeDir, 'change.patch'), 'utf8') } catch { /* 无主仓 patch */ }
  if (patchText === null) {
    try {
      const meta = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8'))
      const repos = meta && meta.scopeAudit && Array.isArray(meta.scopeAudit.repos) ? meta.scopeAudit.repos : []
      const repoDiff = repos.filter((r) => r && typeof r.patch === 'string' && r.patch.length > 0).map((r) => r.patch).join('\n')
      if (repoDiff) patchText = repoDiff
    } catch { /* 无/坏 JSON → 保持 null */ }
  }
  const { classifyReviewNeed } = await import('./flow-review.js')
  const tier = classifyReviewNeed({ changeDir, input: null, patchText, editRatio: st?.edit_ratio ?? null, reviewForce: st?.review_force ?? null, change })
  let turbo = st?.turbo === true && st?.tier !== 'thick'
  if (!turbo && st?.tier !== 'thick') {
    try {
      if (readFlowConfig(specBase, cwd).turboDocsAuto === true) {
        const { readDirtyGateIgnore } = await import('./flow-parity.js')
        const { CODE_PATH_SEGMENT_RE, CODE_EXTENSION_RE } = await import('./run/quick-audit.js')
        const ignorePfx = readDirtyGateIgnore(specBase, cwd)
        const face = (changedFilesSinceBaseline(cwd, st?.baseline_commit) || []).filter((f) => !ignorePfx.some((p) => f.startsWith(p)))
        const docsOnly = face.length > 0 && !face.some((f) => CODE_PATH_SEGMENT_RE.test(f) || CODE_EXTENSION_RE.test(f))
        if (docsOnly) turbo = true
      }
    } catch { /* 面判定异常按非 turbo，交由 review 子步权威判定 */ }
  }
  return { required: tier.required === true && !turbo, tier, turbo }
}

/** v3：由 design 正文与 st 计算 effectiveRelevant（原始相关 ∪ supplemented）。 */
async function v3EffectiveRelevant(st, designText) {
  try {
    const { parseRiskTriage, computeEffectiveRelevant } = await import('./risk-triage.js')
    const triage = parseRiskTriage(designText || '')
    const supplemented = Array.isArray(st?.risk_recheck?.supplemented) ? st.risk_recheck.supplemented : []
    return computeEffectiveRelevant({ triage, supplemented })
  } catch { return [] }
}

/** v3：从 design 当前正文构造新 spec_baseline。 */
async function buildV3SpecBaseline(designText, source, by, extra = null) {
  const { splitDesignBlocks } = await import('./flow-draft.js')
  const split = splitDesignBlocks(designText || '')
  return {
    design_sha256: sha256Text(designText),
    blocks: split.blocks,
    order: split.order,
    recorded_at: new Date().toISOString(),
    recorded_by: by || 'flow',
    source: source || 'approve',
    ...(extra && typeof extra === 'object' ? {
      ...(Array.isArray(extra.declared_paths) ? { declared_paths: extra.declared_paths } : {}),
      ...(extra.dependency_basis && typeof extra.dependency_basis === 'object' ? { dependency_basis: extra.dependency_basis } : {}),
    } : {}),
  }
}

/** 基线以来变更文件（git diff 基线→HEAD + 工作区 dirty——flow done 测试门清单来源，D-003）。
 * 排除 .sillyspec/ 内部产物（观测对象≠交付物；spec 文件不触发测试门也不算 dirty 恢复信号）。 */
function changedFilesSinceBaseline(cwd, baselineCommit) {
  const files = new Set()
  const addIfDeliverable = (p) => {
    if (p && !p.replace(/\\/g, '/').startsWith('.sillyspec/')) files.add(p)
  }
  if (baselineCommit) {
    // A5：基线窗口 diff --name-only 走快照共享（无快照时回退等价 readGitNameOnlyZ 调用）
    const diffs = sharedDiffNameOnlyPaths(cwd, `${baselineCommit}..HEAD`)
    if (diffs) for (const p of diffs) addIfDeliverable(p)
  }
  // A3：status 走快照共享（无快照时回退等价 readGitStatusZ 调用）
  const entries = snapshotStatusZ(cwd)
  if (entries) for (const entry of entries) addIfDeliverable(entry.path)
  return [...files]
}

/** 递归取路径最新 mtime（目录取全体成员最大值——目录自身 mtime 只随成员增删动，不随成员内容写动）。
 * stat/readdir 失败与超帽一律返回 Infinity（=「新」，调用方保守保留——评审 P3 清偿：readdir
 * 抛错曾返回 stat 时刻的目录自身 mtime，窄角竞态下会把真被干活触及的目录误剔）。安全帽：walk
 * 预算 2000 条（巨型未跟踪树防遍历失控）。开放世界：时间戳是唯一裁判，不按路径形态设例外。
 * statFn 注入缝（resolveArchiveCommitPathspecs 的 existsFn 同款先例）：仅测试可达。 */
function newestMtime(p, budget = { left: 2000 }, statFn = statSync) {
  let st
  try { st = statFn(p) } catch { return Infinity }
  if (!st.isDirectory()) return st.mtimeMs
  let max = st.mtimeMs
  let entries
  try { entries = readdirSync(p, { withFileTypes: true }) } catch { return Infinity }
  for (const e of entries) {
    if (--budget.left < 0) return Infinity
    const m = newestMtime(join(p, e.name), budget, statFn)
    if (m > max) max = m
  }
  return max
}

/**
 * 重入路由面的未跟踪前置过滤（坑 resume-domain-flip，2026-10-06 轻量道实测）：resume 域路由
 * 复用 changedFilesSinceBaseline（fr-rot-precision ⑥ 口径——含未跟踪是对的：干活期创建未提交
 * 的交付文件必须路由），但 `git status --porcelain` 会把**先于变更存在**的他侧未跟踪遗留一并
 * 扫进来；重入早于干活时区间 diff 为空、本变更无工作树改动，路由面只剩这批垃圾 → 域被劫持成
 * 伪域、fresh 简报的 input 域与 FR 注入全丢。判据是时间不是路径形态：未跟踪（??）条目的最新
 * mtime 早于变更出生时刻 = 本变更存活期内从未写过 = 不属本变更的路由面，剔除。
 * 保守保留（行为同现状）：birthTs 空/非有限、stat 失败、walk 超帽。跟踪条目（区间 diff、M/D）
 * 不过此滤——提交与工作树修改是明确的变更事实。
 * @param {string} cwd 工作区根
 * @param {string[]} files changedFilesSinceBaseline 产出的路径面（含 `??` 原样目录条目）
 * @param {number|null} birthTs 变更出生时刻（epoch 毫秒；null=不过滤）
 * @param {{ statFn?: (p: string) => object }} [opts] 测试注入缝（statFn 缺省真 statSync）
 * @returns {string[]} 过滤后的路径面
 */
export function filterPreChangeUntracked(cwd, files, birthTs, opts = {}) {
  if (!Array.isArray(files) || files.length === 0) return Array.isArray(files) ? files : []
  if (typeof birthTs !== 'number' || !Number.isFinite(birthTs)) return files
  const entries = readGitStatusZ(cwd)
  if (!entries) return files
  const untracked = new Set()
  for (const entry of entries) {
    if (entry.x !== '?' || entry.y !== '?') continue
    if (entry.path) untracked.add(entry.path.replace(/\\/g, '/'))
  }
  if (untracked.size === 0) return files
  const statFn = typeof opts.statFn === 'function' ? opts.statFn : statSync
  return files.filter((f) => {
    const norm = String(f).replace(/\\/g, '/')
    if (!untracked.has(norm)) return true // 非 ?? 条目（跟踪/区间 diff）不滤
    return !(newestMtime(join(cwd, norm), { left: 2000 }, statFn) < birthTs) // 最新 mtime 早于出生时刻 → 剔除
  })
}

/** 材料路径清单（稳定前缀——缓存最优；按在场性列出，不读内容）。 */
function materialPaths(specBase, changeName, changeDir) {
  const paths = [
    join(changeDir, FLOW_STATE_FILE),
    join(specBase, 'docs', 'sillyspec', 'scan', 'PROJECT.md'),
    join(specBase, 'docs', 'sillyspec', 'scan', 'CONVENTIONS.md'),
    join(specBase, 'docs', 'sillyspec', 'modules', '_module-map.yaml'),
    join(specBase, 'knowledge', 'INDEX.md'),
  ]
  return paths.filter((p) => { try { return existsSync(p) } catch { return false } })
}

/** --input 语料中的路径样 token 提取（fresh 起点的域路由依据——best-effort：无 design/diff 时
 * 唯一可判材料；提取失败=空数组，走空域诚实提示）。 */
function extractInputPaths(input) {
  const out = new Set()
  for (const m of String(input || '').matchAll(/[\w.@+-]+(?:\/[\w.@+-]+)+/g)) {
    const p = m[0].replace(/\/+$/, '')
    if (p.length > 1) out.add(p.replace(/\\/g, '/'))
  }
  return [...out]
}

/**
 * 域路由用 input 路径样 token：在场或图内过滤（坑 module-map-list-leak 实测次生——散文斜杠词
 * git/DB/JSON 被当路径参与路由，冒充真域 server-parser）。判据：token 相对 cwd 在文件系统在场
 * （existsSync），或被模块图声明的路径覆盖（matchedModuleIds——图内尚不存在的目标文件照常路由，
 * thin-fr-inject-parity ④ 契约：--input 提到将新建的 src/cli/login.js 须命中 cli 域）。
 * 两判据都不建前缀/扩展名白名单——文件系统与仓内模块图即开放世界裁判；散文斜杠词两者皆不
 * 成立即出局（走「起点无依据」诚实提示）。绿地草案（bsPaths）不过滤：绿地语料允许指向
 * 尚不存在目标，模块图从零起草恰需它们。
 * @param {string} cwd 工作区根
 * @param {string} specBase .sillyspec 根
 * @param {string} input --input 语料
 * @returns {string[]} 在场或图内的路径样 token
 */
export async function extractRoutingInputPaths(cwd, specBase, input) {
  let moduleIndex = null
  let matchedModuleIds = null
  try {
    const dd = await import('./decision-distill.js')
    const fi = await import('./fr-index.js')
    moduleIndex = dd.discoverModuleIndex(join(specBase, 'knowledge'))
    matchedModuleIds = fi.matchedModuleIds
  } catch { /* best-effort：图缺席则只按在场判 */ }
  return extractInputPaths(input).filter((p) => {
    try { if (existsSync(join(cwd, p))) return true } catch { /* 落到图内判 */ }
    try { return (matchedModuleIds(moduleIndex, p) || []).length > 0 } catch { return false }
  })
}

/**
 * 轻量道知识注入查询串瘦身（2026-10-15-thin-query-slim）：--input 的「成功标准：」段是验收
 * 判据语料（文件路径/测试名/断言词——对知识匹配是纯噪音，且路径词会过触路由关键词把命中面
 * 撑爆：本仓实证整段 input 匹配出 76 条目、58 个 fr 域文件全命中）。查询只取动机段——
 * 「成功标准：」标记前正文；标记缺席=无标准段，全文照旧（兼容旧形态）；标记前为空白则退全 input。
 * @param {string} change 变更名（查询首行，既有口径）
 * @param {string} input --input 全文
 * @returns {string} 瘦身后的查询串
 */
export function thinKnowledgeQuery(change, input) {
  const raw = String(input || '')
  const markerIdx = raw.search(/成功标准[:：]/)
  const motivation = markerIdx >= 0 ? raw.slice(0, markerIdx) : raw
  const body = motivation.trim() || raw.trim()
  return `${change || ''}\n${body}`
}

/**
 * 轻量道知识注入段（2026-09-25-thin-fr-inject-parity）：默认快道读取面对齐——
 * {FR_INDEX_DIGEST}/{DECISION_HITS}/execute 知识命中报告此前只在 run 族装配，轻量道 fresh
 * 不经 brainstorm，knowledge/fr 现行 FR、否决决策、已知坑对 agent 全不可见（实证：FR-runtime-020
 * 与实现相反长期无人撞见）。域路由与 distill 同口径（resolveTouchedDomains 的 filesOverride
 * 旁路）：fresh=--input 提取路径、resume=基线 diff、adopt=design 工件交付清单。
 * 纯读 fail-open；注入段独立成块（材料清单稳定前缀不被动态内容污染）；空态留一行可见。
 * @returns {{ lines: string[], summary: { domains: string[], frCount: number, rejectedDecisions: number, knowledgeEntries: number } }}
 */
export async function flowKnowledgeDigest({ specBase, change, changeDir, input, filesOverride }) {
  const summary = { domains: [], frCount: 0, rejectedDecisions: 0, knowledgeEntries: 0 }
  const lines = []
  try {
    const knowledgeRoot = join(specBase, 'knowledge')
    const { discoverModuleIndex } = await import('./decision-distill.js')
    const { resolveTouchedDomains, readActiveFrDigest, rankFrDigestForInjection, deliverableFilesFromDesignText } = await import('./fr-index.js')
    const moduleIndex = discoverModuleIndex(knowledgeRoot)
    let domains = []
    let basis = ''
    let touched = []
    if (Array.isArray(filesOverride) && filesOverride.length > 0) {
      domains = resolveTouchedDomains(changeDir, moduleIndex, filesOverride, knowledgeRoot).filter((d) => d !== 'unmapped')
      basis = filesOverride.length > 0 ? 'input/diff 路径' : ''
      touched = filesOverride
    } else if (existsSync(join(changeDir, 'design.md'))) {
      domains = resolveTouchedDomains(changeDir, moduleIndex, null, knowledgeRoot).filter((d) => d !== 'unmapped')
      basis = 'design.md 交付清单'
      try {
        touched = deliverableFilesFromDesignText(readFileSync(join(changeDir, 'design.md'), 'utf8'))
      } catch { /* design 不可读=无触碰面 */ }
    }
    const frs = domains.length > 0 ? readActiveFrDigest(knowledgeRoot, domains) : []
    // 注入排序（2026-10-03-fr-inject-relevance-rank）：TierA 覆盖命中（🎯）置前、TierB 日期新→旧
    // ——取代文件序前 8（域增长后注入面恒为最老 8 条，新立规格永不可见）。触碰面与域路由同源；
    // fail-soft：两面皆缺=纯 TierB（保持 readActiveFrDigest 文件序）。
    let tierAIds = new Set()
    let frRanked = frs
    if (frs.length > 0 && touched.length > 0) {
      // 2026-12-31-flow-start-knowledge-perf FR-03：历史覆盖复用 P0-1 版本化摘要（状态 ok 才用；
      // 缺失/陈旧/损坏 → null，rank 侧走按 refs 指纹缓存的冷路径两步查询，不每次冷建全量索引）。
      let frHistoryLookup = null
      try {
        const { readFrHistorySummary, makeFrHistoryLookup } = await import('./fr-history-summary.js')
        const sumState = readFrHistorySummary(specBase, { cwd: dirname(specBase) })
        if (sumState.status === 'ok' && sumState.summary) frHistoryLookup = makeFrHistoryLookup(sumState.summary)
      } catch { /* 摘要不可用 → 缓存化历史冷路径 */ }
      ({ ranked: frRanked, tierAIds } = rankFrDigestForInjection({ archiveRoot: join(specBase, 'changes', 'archive'), frs, changed: touched, historyLookup: frHistoryLookup }))
    }
    // 骨架门（2026-10-03-fr-skeleton-gate）：纯骨架条目不占注入席位（TierA 命中例外——它可能是
    // 该文件唯一行为痕迹）；指针行披露骨架数。查重/rot/绑定面不滤。
    const injectable = frRanked.filter((f) => !f.skeleton || tierAIds.has(f.id))
    const skeletonHidden = frs.filter((f) => f.skeleton && !tierAIds.has(f.id)).length
    summary.domains = domains
    summary.frCount = frs.length
    lines.push(`🧠 知识注入（轻量道读取面——现行 FR/否决决策/已知坑，动手前扫一眼）：`)
    const scopedLines = []
    // 作用域注入（2026-10-23-knowledge-scope-inject）：①工具内置中立性行恒注入（规约 00——
    // 不依赖仓侧配置：语言锁定类设计错误在决策时点被提醒，2026-10-23 实证驱动的内置面）；
    // ②always/repo 条目恒注入（帽 5 条+溢出计数）；③module:<域> 条目仅触达域命中时注入；
    // ④无标记条目走关键词面（零改动）。解析/读取 fail-soft 零输出。
    try {
      const { collectScopedKnowledge, collectLayeredAlwaysKnowledge } = await import('./knowledge-scope.js')
      const scoped = collectScopedKnowledge(knowledgeRoot)
      const layeredAlways = collectLayeredAlwaysKnowledge(specBase)
      const alwaysRepo = [...layeredAlways, ...scoped.repo]
      summary.scopedEntries = alwaysRepo.length
      scopedLines.push('   🧭 工具中立性（内置规约 00，每变更恒注入）：不枚举定义开放世界、不锁死开发语言/框架——配置与机制用 CLI 自有分类（批类别/路径集合），新增语言只加探测适配。')
      scopedLines.push('   🧭 反例（任务词汇——违规现场词面相似即命中）：评测工具缺省写死两个仓的路径即违规——每条路径必须来自 --repo 参数或缺省当前仓；出现具体项目名/项目特定 env/硬编码仓表即违规（2026-11-02 用户原话纠正实证）。')
      for (const e of alwaysRepo.slice(0, 5)) {
        scopedLines.push(`   📌 [${e.scope}] ${e.id}：${e.summary}`)
      }
      if (alwaysRepo.length > 5) scopedLines.push(`   （+${alwaysRepo.length - 5} 条恒注入条目见 knowledge/）`)
      const moduleEntries = []
      for (const d of domains) for (const e of (scoped.modules[d] || [])) moduleEntries.push({ ...e, domain: d })
      for (const e of moduleEntries.slice(0, 3)) {
        scopedLines.push(`   📌 [module:${e.domain}] ${e.id}：${e.summary}`)
      }
      if (moduleEntries.length > 3) scopedLines.push(`   （+${moduleEntries.length - 3} 条触达域作用域条目见 knowledge/）`)
      lines.push(...scopedLines)
    } catch { /* 作用域注入 fail-soft：FR/关键词面不受影响 */ }
    if (domains.length === 0) {
      lines.push(`   触达域：起点无依据（--input 无路径语料、无 design 清单）——干活涉及 src 后 resume/收口会补查；`)
      lines.push(`   相关域现行 FR 可自行查 knowledge/fr/<域>.md（INDEX.md 有路由）。`)
    } else {
      lines.push(`   触达域（${basis}）：${domains.join('、')}`)
      if (frs.length === 0) {
        lines.push(`   现行 FR：（该域暂无 active FR 索引条目——本变更大概率是首批需求）`)
      } else {
        const renderedFr = injectable.slice(0, 8)
        for (const f of renderedFr) {
          lines.push(`   - ${f.id} ${f.title}${tierAIds.has(f.id) ? ' 🎯' : ''}${f.unconfirmed > 0 ? ` ⚪${f.unconfirmed}未确认绑定` : ''}`)
        }
        const hiddenCount = frs.length - renderedFr.length
        if (hiddenCount > 0) lines.push(`   （+${hiddenCount} 条见 knowledge/fr/ 对应域文件${skeletonHidden > 0 ? `；纯骨架 ${skeletonHidden} 条不注入` : ''}${tierAIds.size > 0 ? '；🎯=与本次触碰文件有覆盖交集' : ''}）`)
        // 抽查确认（2026-09-27-confirm-on-use 三层治理①层）：干活中本来就在消费这些条目——
        // 相符则收口前翻牌（机械防橡皮图章：--evidence 必须是可解析的真实测试路径），
        // 不符留给 knowledge digest 信号。至多点名 2 个（抽查式，防全勾仪式化）。
        const unconfirmed = injectable.filter((f) => f.unconfirmed > 0).slice(0, 2)
        if (unconfirmed.length > 0) {
          lines.push(`   🔍 抽查确认（至多 ${unconfirmed.length} 条，干活中顺带核）：${unconfirmed.map((f) => f.id).join('、')} —— 绑定与实态相符则收口前 \`sillyspec tests --confirm --anchor <id> --evidence <真实测试路径>\`（翻 active；--confirm 是 flag 非子命令——形态与 index.js 实现及其用法文案一致，2026-10-05-tests-confirm-hint 修正错形态静默空转）；不符则不动，留给 knowledge digest 信号`)
        }
      }
    }
    const { matchKnowledgeHybrid } = await import('./knowledge-vector.js')
    const { deathPathNote, decisionChangeQualifier } = await import('./knowledge-match.js')
    // scope 遍历召回（2026-10-08-knowledge-graph，FR-04）：touched=机器算的图查询键
    // （filesOverride ∪ design 交付表——上方既有变量），词面三层零命中时沿强边保底防复潮
    const kmQuery = thinKnowledgeQuery(change, input)
    const km = await matchKnowledgeHybrid(knowledgeRoot, kmQuery, { cwd: dirname(specBase), scopeFiles: touched })
    // 防复潮面 = 死路注记 ∪ 有主题重叠的 rejected（2026-09-28-knowledge-inject-ranking 起 rejected∪死路；
    // 2026-09-28-knowledge-gate-denoise 收紧：score 零的 rejected 与查询零主题重叠——空标题条目靠状态
    // 蹭进回显是行为实测三例的噪音源，不再注入）
    const rejected = (km.decisionHits || []).filter((h) => isRecallRelevantScored(h))
    summary.rejectedDecisions = rejected.length
    summary.knowledgeEntries = km.matched ? (km.entries || []).length : 0
    if (rejected.length > 0) {
      lines.push(`   ⚠️ 否决决策/死路注记（历史已否决或已记死路，防复潮——除非复潮条件满足勿重提，复潮须在本变更 decisions.md 记新版本；跨变更引用带变更名 变更名#D-xxx@vN）：`)
      for (const h of rejected.slice(0, 5)) {
        const note = h.status === 'rejected' ? (h.reason || '（未记录）') : `死路——${deathPathNote(h.reason)}`
        lines.push(`   - ${h.id} ${h.title}（${h.file}｜${decisionChangeQualifier(h.change)}）${h.status === 'rejected' ? '否决理由' : '⚰️'}：${note}`)
      }
    }
    if (km.matched && (km.entries || []).length > 0) {
      const src = km.entries.slice(0, 3).map((e) => (e.anchor ? `${e.file}#${e.anchor}` : e.file)).join('；')
      lines.push(`   📚 知识命中（INDEX 关键词，按需 Read）：${src}`)
    }
    // routeHits 指针行（FR-04，2026-11-02-knowledge-rank-denoise）：entries 移出 fr/decisions
    // 路由行后，implemented 决策与 FR 的可见性由这里承载（只指路不注入正文）。
    if (km.matched && (km.routeHits || []).length > 0) {
      const src = km.routeHits.slice(0, 3).map((e) => (e.anchor ? `${e.file}#${e.anchor}` : e.file)).join('；')
      lines.push(`   🧭 决策/FR 路由命中（专用通道，按需 Read）：${src}`)
    }
    // 融合增量（2026-11-02-knowledge-fusion FR-03）：scope 否决独立小节——路由 rejected top-5
    // 不被热文件历史否决挤占（独立语义：触碰过的文件曾被否决/记死路）
    const scopeRejected = (km.scopeDecisionHits || []).filter((h) => isRecallRelevant(h)).slice(0, 3)
    if (scopeRejected.length > 0) {
      lines.push(`   🧭 触达文件关联否决（scope 视角——触碰过的文件曾被否决/记死路，防复潮——除非复潮条件满足勿重提）：`)
      for (const h of scopeRejected) {
        const note = h.status === 'rejected' ? (h.reason || '（未记录）') : `死路——${deathPathNote(h.reason)}`
        lines.push(`   - ${h.id} ${h.title}（${h.file}｜${decisionChangeQualifier(h.change)}｜${h.via === 'two-hop' ? '两跳' : '直连'}）${h.status === 'rejected' ? '否决理由' : '⚰️'}：${note}`)
      }
    }
    const scopeEntries = km.scopeEntries || []
    if (scopeEntries.length > 0) {
      const src = scopeEntries.slice(0, 3).map((e) => (e.anchor ? `${e.file}#${e.anchor}` : e.file)).join('；')
      lines.push(`   📚 触达文件关联手工条目（按需 Read）：${src}`)
    }
    // 遥测导线（2026-10-15-thin-inject-telemetry）：轻量道注入此前不落 hits.jsonl——thin 常态化后
    // inject 事件流断流（本仓 10-09 后归零实证），knowledge stats 从未命中判定被盲区污染。
    // 分级字段（A2-lite）：injectedFiles=正文实际注入（thin 面恒空——只出按需 Read 行）、
    // mentionedFiles=显式展示给 agent 的锚点（📚 行 top-3）。既有 matchedFiles 口径不变
    // （knowledge-stats 消费面零回归）。仅命中面非空才落盘；fail-soft（R-04）不阻断注入。
    const thinMatchedFiles = km.matched ? [...(km.entries || []), ...(km.routeHits || [])].map((e) => (e.anchor ? `${e.file}#${e.anchor}` : e.file)) : []
    // scope 展示面遥测（FR-02）：独立字段 scopeMatchedFiles（不并入 matchedFiles——防 neverHit 失真）；
    // mentionedFiles 按实际展示集合（📚 top3 + 🧭 top3 + scope top3+3，去重）
    const scopeMatchedFiles = km.matched ? scopeTelemetryRefs(km) : []
    const mentionedFiles = [...new Set([
      ...(km.entries || []).slice(0, 3).map((e) => (e.anchor ? `${e.file}#${e.anchor}` : e.file)),
      ...(km.routeHits || []).slice(0, 3).map((e) => (e.anchor ? `${e.file}#${e.anchor}` : e.file)),
      ...scopeMatchedFiles,
    ])].slice(0, 12)
    // 遥测（FR-04，2026-11-05-knowledge-search-observability）：channel 单源记录（调优/画像
    // 数据地基）；真零命中也落盘（zeroHit 标记 + 空 matchedFiles——stats 文件矩阵零贡献，
    // 真实零命中率恰是向量层的目标场景，此前「仅命中才落盘」把它定义没了）。fail-soft 不阻断注入。
    try {
      const { appendKnowledgeHit } = await import('./knowledge-hits.js')
      const { resultChannel } = await import('./knowledge-vector.js')
      if (thinMatchedFiles.length > 0 || rejected.length > 0 || scopeMatchedFiles.length > 0) {
        appendKnowledgeHit(join(specBase, '.runtime'), {
          type: 'inject',
          change,
          query: kmQuery,
          matchedFiles: thinMatchedFiles,
          injectedFiles: [],
          mentionedFiles,
          ...(scopeMatchedFiles.length > 0 ? { scopeMatchedFiles } : {}),
          rejectedCount: rejected.length,
          channel: resultChannel(km),
          source: 'thin-start',
        })
      } else {
        appendKnowledgeHit(join(specBase, '.runtime'), {
          type: 'inject',
          change,
          query: kmQuery,
          matchedFiles: [],
          injectedFiles: [],
          mentionedFiles: [],
          rejectedCount: 0,
          channel: resultChannel(km),
          zeroHit: true,
          source: 'thin-start',
        })
      }
    } catch { /* 遥测 fail-soft（R-04）：hits 落盘失败不影响注入本体 */ }
    if (domains.length === 0 && rejected.length === 0 && !km.matched) {
      lines.length = 0
      lines.push(`🧠 知识注入（轻量道读取面）：语料未命中知识库（无触达域依据、无否决命中、INDEX 无对齐条目）——可自行查 knowledge/INDEX.md。`)
      if (scopedLines.length > 0) lines.push(...scopedLines) // 恒注入面不被空态折叠吞（2026-10-23-knowledge-scope-inject）
    }
    // 向量开关发现性提示（2026-10-15-vector-switch-discoverability）：零命中=正需要语义召回
    // 而未获得的时刻——平台已连接但开关未开（缺省关）时给一行可执行提示；有命中/未连接/
    // 已开启零新增（vectorSwitchHint 单源，同款提示也挂 knowledge search hint 键）。
    if (!km.matched && rejected.length === 0) {
      try {
        const { vectorSwitchHint } = await import('./knowledge-vector.js')
        const hint = vectorSwitchHint(dirname(specBase))
        if (hint) lines.push(`   ${hint}`)
      } catch { /* 提示 fail-open */ }
    }
    // 模块卡欠账提示前移（2026-10-12-thin-module-gate-and-feed 三档）：触碰命中模块 behind>0
    // 才出事实行——动手前看到「你要动的卡已落后」比收口时警告有效；computeDocsDebt（厚道
    // execute {DOCS_DEBT}）同源，空债/无图零输出，异常走外层 catch fail-open 不阻断 start。
    if (touched.length > 0) {
      try {
        const { renderThinDocsDebt } = await import('./flow-parity.js')
        const debtLines = renderThinDocsDebt({ specBase, projectRoot: dirname(specBase), changedFiles: touched })
        if (debtLines.length > 0) lines.push(...debtLines)
      } catch { /* 欠账计算 fail-open */ }
    }
  } catch (e) {
    lines.length = 0
    lines.push(`🧠 知识注入（轻量道读取面）：注入失败（${(e && e.message) || e}）——可自行读 knowledge/INDEX.md 与 knowledge/fr/`)
  }
  return { lines, summary }
}

/**
 * flow done 收口的 FR 腐烂 suspect（2026-09-25-thin-fr-inject-parity 起，fr-rot-precision 收紧）：
 * quick-done 钩子迁轻量道 + 按文件面交集判相关度（域级全标→三分判据，评审实测基线 131 条 →
 * strong 83 / unknown 8 / skip 40）。对触达域每条 active FR：coverage = frCoverageFiles(来源变更)
 * ∪ bindings，与本次归属文件面单向匹配（changed 恒文件级：相等 || changed.startsWith(cov 补/）：
 * 交集非空 → strong（只进收口 advisory 与遥测——2026-09-29-rot-retire-inject-cap 起不再落盘
 * 待复核标记：371 条零消费实证，持久化已拆）；coverage 空 → unknown（遥测
 * 单列——宁漏勿滥）；非空无交集 → skip。
 * 遥测 count 语义=strong（防污染 knowledge-stats 的 rotSuspectByDomain 消费读数，评审 P1-1）。
 * advisory 零阻断，fail-open。
 * @returns={{ warn: string|null, warnInfo?: string|null, domains: string[], strong: number, unknown: number, skip: number }}
 */
export async function rotSuspectFlow({ specBase, change, changeDir, files, cwd = null }) {
  // 查询核迁 fr-index.activeFrCoverageHits 单源（2026-09-26-dynamic-test-inference）——
  // 同一「覆盖面∩触碰文件」查询双消费：本函数出收口 advisory 与遥测（信号面）；verify 门
  // collectFrLinkedTests 反用为需求关联回归测试面。判据语义逐字不变。
  // 2026-12-30-fr-rot-summary-and-close-timing FR-01：历史覆盖改读版本化摘要（收口前台零 git 历史
  // 调用：不触发 git log --all / git rev-parse --all）；摘要缺失/损坏/陈旧或缺条目 → 待分析提示，
  // 不阻断、不伪报无问题。
  const { activeFrCoverageHits } = await import('./fr-index.js')
  const { readFrHistorySummary, makeFrHistoryLookup } = await import('./fr-history-summary.js')
  const sumState = readFrHistorySummary(specBase, { cwd })
  const lookup = sumState.status === 'ok' && sumState.summary ? makeFrHistoryLookup(sumState.summary) : null
  const q = activeFrCoverageHits({
    specBase, change, changeDir, files,
    // 摘要不可用时也传函数（一律 null → 待分析）：禁止回退原历史回溯
    historyLookup: lookup || (() => null),
  })
  const { domains, hits: strong, unknownSources, unknownFrCount, skip } = q
  const pending = q.pendingFrCount || 0
  const summaryStatus = sumState.status
  if (domains.length === 0) {
    return { warn: null, warnInfo: null, domains, strong: 0, unknown: 0, skip: 0, pending: 0, summaryStatus }
  }
  const { appendKnowledgeHit } = await import('./knowledge-hits.js')
  appendKnowledgeHit(join(specBase, '.runtime'), {
    type: 'fr-rot-suspect', change, domains,
    // unknown=覆盖面不可判定的 FR 条数（评审 P2-1 清偿：与旧版 frs.length-strong-skip 口径逐字等价，
    // 非来源变更数）；unknownSources 披露来源名单（FR 多条可共享一个来源变更）
    strong: strong.length, unknown: unknownFrCount, skip, count: strong.length, // count=strong：knowledge-stats 消费口径（评审 P1-1）
    unknownSources: [...unknownSources], source: 'flow-done',
    // frIds（2026-10-03-fr-governance-telemetry）：strong 命中条目 id 帽 20——L3 裁决从域级计数
    // 升为条目级有的放矢（stats 裁决候选视图的聚合键）。
    frIds: strong.slice(0, 20).map((h) => h.id),
    // 2026-12-30-fr-rot-summary-and-close-timing：摘要状态与待分析计数（纯增量字段）
    summary: summaryStatus, pending,
  })
  const warn = strong.length > 0
    ? `⚠️ [FR 腐烂 suspect·advisory] 触达 ${domains.join('、')} 域的 ${strong.length} 条 active FR 与本次交付文件面有覆盖交集——若改动影响这些行为，请在 requirements 承接/supersede 对账（收口提示即止，不留账）`
    : null
  let warnInfo = unknownFrCount > 0
    ? `ℹ️ 另有 ${unknownFrCount} 条 active FR 无法判定覆盖面（来源变更无归档件且无测试绑定，不计入 suspect）：${unknownSources.slice(0, 5).join('、')}${unknownSources.length > 5 ? ' 等' : ''}`
    : null
  if (pending > 0) {
    const stLabel = summaryStatus === 'missing' ? '缺失'
      : summaryStatus === 'stale' ? '陈旧'
        : summaryStatus === 'corrupt' ? '损坏'
          : '缺少对应来源条目'
    const reasonPart = sumState.reason ? `（${sumState.reason}）` : ''
    const pendLine = `⚠️ [FR 腐烂 suspect·advisory] 历史覆盖摘要${stLabel}${reasonPart}：${pending} 条 active FR 待分析（本次不做历史回溯，不计入 suspect）——运行 sillyspec knowledge fr-rot --refresh 生成/刷新摘要`
    warnInfo = warnInfo ? `${warnInfo}；${pendLine}` : pendLine
  }
  return { warn, warnInfo, domains, strong: strong.length, unknown: unknownFrCount, skip, pending, summaryStatus }
}

/**
 * flow done distill 前的 FR 重复嫌疑软门（2026-09-25-thin-fr-inject-parity）：brainstorm --done
 * 判据迁轻量道——新 FR（无承接）× 同域 active 条目标题 bigram 重叠 ≥0.6 → advisory warning +
 * fr-duplicate-warning 遥测。双出路：requirements 加承接行或改标题区分；不阻断。
 * @returns {{ warn: string|null, hits: Array<{ local: string, active: string, title: string }> }}
 */
export async function frDupGateFlow({ specBase, change, changeDir, files }) {
  const { parseChangeRequirements, resolveTouchedDomains, readActiveFrDigest, frTitleOverlap, FR_TITLE_OVERLAP_THRESHOLD } = await import('./fr-index.js')
  const req = parseChangeRequirements(changeDir)
  if (req.missing || req.frs.length === 0) return { warn: null, hits: [] }
  const knowledgeRoot = join(specBase, 'knowledge')
  const { discoverModuleIndex } = await import('./decision-distill.js')
  const moduleIndex = discoverModuleIndex(knowledgeRoot)
  const domains = resolveTouchedDomains(changeDir, moduleIndex, Array.isArray(files) ? files : []).filter((d) => d !== 'unmapped')
  if (domains.length === 0) return { warn: null, hits: [] }
  const active = readActiveFrDigest(knowledgeRoot, domains)
  const hits = []
  for (const fr of req.frs) {
    if ((fr.supersedes || []).length > 0 || !fr.title) continue
    // 取最高重叠对（fr-rot-precision：对齐 brainstorm 软门语义——多命中时指认最相近的，非首个过阈者）
    let hit = null
    for (const a of active) {
      const o = frTitleOverlap(fr.title, a.title)
      if (!hit || o > hit.o) hit = { a, o }
    }
    if (hit && hit.o >= FR_TITLE_OVERLAP_THRESHOLD) {
      const scen = (hit.a.scenarios || []).filter((s) => s && s !== '（无场景名）').join('；')
      hits.push({ local: fr.local, active: hit.a.id, title: hit.a.title, overlap: hit.o, scenarios: scen })
    }
  }
  if (hits.length === 0) return { warn: null, hits }
  const { appendKnowledgeHit } = await import('./knowledge-hits.js')
  appendKnowledgeHit(join(specBase, '.runtime'), { type: 'fr-duplicate-warning', change, hits: hits.length, source: 'flow-done' })
  const pairs = hits.map((h) => {
    const scen = h.scenarios ? `（场景：${h.scenarios}）` : ''
    return `${h.local}↔${h.active}「${h.title}」${scen}`
  }).join('、')
  const warn = `⚠️ [FR 重复嫌疑·advisory] ${hits.length} 条新 FR 与同域 active 条目标题高度重叠：${pairs}——双出路：requirements 加承接行（承接: FR-xxx，改写时对照上述场景）或改标题区分；本次放行不阻断`
  return { warn, hits }
}

/** 变更目录实际产物枚举（2026-09-25-flow-tick-prototype，adopt 路径必读面）：adopt 时头脑风暴
 * 产出的原型 HTML/决策清单等不在 materialPaths（那是稳定前缀 scan 面）——动态扫变更目录把实际
 * 在场产物列成必读清单，原型显式点名（agent 看不到就不会用）。 */
function changeArtifactPaths(changeDir) {
  const out = []
  try {
    for (const e of readdirSync(changeDir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (e.name === 'prototypes') {
          for (const f of readdirSync(join(changeDir, 'prototypes'))) out.push(join(changeDir, 'prototypes', f))
        }
        continue
      }
      if (/\.(md|html)$/i.test(e.name) && e.name !== FLOW_STATE_FILE) out.push(join(changeDir, e.name))
    }
  } catch { /* 目录异常 = 空清单 */ }
  return out.filter((p) => { try { return existsSync(p) } catch { return false } })
}

/**
 * flow start —— 第 1 次协议调用（建卡+下发）。已存在 change → 恢复简报（不新建不重置）。
 * @param {{change:string, input?:string, thick?:boolean, withTasks?:boolean, cwd:string, specBase:string, json?:boolean}} p
 */
/**
 * flow diff —— change 粒度文件统计只读查询（2026-10-13-flow-diff-cmd）。
 * 双态同构：归档态读 change-patch.json scopeAudit（冻结时点真相，含 verdict）；活跃态实时算
 * baseline→工作树 累计口径（与 patch 子步冻结面同规则：filterCommittedFace 剔 ownPrefix 治理件
 * 保 .sillyspec/docs/；行数 git numstat，untracked 按文件行数、二进制 ∅）。只读零副作用：
 * 不 pull（无 triggerPullActiveChange）、不写盘、不动状态机——scan diff 同纪律。
 * rows[].state：committed（工作树==HEAD）/ dirty（有未提交改动）/ untracked / archived。
 */
async function cmdFlowDiff({ change, cwd, specBase, json = false }) {
  const toPosix = (p) => String(p).replace(/\\/g, '/')
  const activeDir = join(specBase, 'changes', change)
  const archiveJson = join(specBase, 'changes', 'archive', change, 'change-patch.json')
  const rows = []
  let mode = null
  let baseline = null
  let degradedGit = false
  if (existsSync(archiveJson)) {
    mode = 'archived'
    try {
      const meta = JSON.parse(readFileSync(archiveJson, 'utf8'))
      const sa = meta.scopeAudit || {}
      for (const r of (sa.rows || [])) {
        if (!r || !r.path) continue
        rows.push({ path: toPosix(r.path), additions: Number.isFinite(r.additions) ? r.additions : null, deletions: Number.isFinite(r.deletions) ? r.deletions : null, state: 'archived', verdict: r.verdict || null })
      }
      const t = (sa.totals && sa.totals.files != null) ? sa.totals : meta.totals
      var archivedTotals = (t && typeof t === 'object') ? { files: t.files ?? rows.length, additions: t.additions ?? null, deletions: t.deletions ?? null } : null
    } catch { /* 损坏件 → 按活跃态兜底（下方 activeDir 分支不命中则报不存在） */
      mode = null
    }
  }
  if (mode === null && existsSync(join(activeDir, 'flow-state.yaml'))) {
    mode = 'active'
    const st = readFlowState(activeDir)
    baseline = st?.baseline_commit || null
    if (baseline) {
      const ownPrefix = `.sillyspec/changes/${change}/`
      // 门禁读侧提档（2026-11-30-git-read-failclosed FR-03）：cmdFlowDiff 是只读显示面（非门禁）
      // ——三读经 gitRead（30s 读档超时），失败降级 warn + json degradedGit:true，不阻断展示。
      const degrade = (which, err) => {
        degradedGit = true
        console.warn(`⚠️ flow diff ${which} 采集 git 读失败（${err || '未知错误'}）——展示面可能不完整`)
      }
      const committedList = readGitNameOnlyZ(cwd, ['diff', '--name-only', '-z', `${baseline}..HEAD`])
      if (committedList === null) degrade('已提交面', 'git diff --name-only -z 失败')
      const committedRaw = (committedList || []).map((s) => s.replace(/\\/g, '/')).filter(Boolean)
      const { filterCommittedFace } = await import('./flow-parity.js')
      let _declaredFace = []
      try {
        // 声明面单一源（2026-12-24-micro-scope-delivery-governance D-001@v1）：design 清单 ∪ micro_anchor.scope
        const { resolveDeclaredDeliveryFace } = await import('./change-list.js')
        _declaredFace = resolveDeclaredDeliveryFace({ changeDir: activeDir, st }).paths
      } catch { /* 清单缺失/不可解析 → 无声明面 → 原行为 */ }
      const committed = filterCommittedFace(committedRaw, ownPrefix, { cwd, specBase, baselineCommit: baseline, declaredPaths: _declaredFace })
      // dirty 面（含 untracked）：porcelain 全列，交付规则同冻结面（.sillyspec/ 剔、.sillyspec/docs/ 保、ownPrefix 剔）
      // ⚠ 行不可 trim——porcelain 前导状态码含空格（' M x'）；git() 默认整段 trim 会吃掉首行
      // 前导空格（实测 ' M work.txt' → 'M work.txt' → slice(3) 错位吃路径首字符），须 trim:false
      const porRes = gitRead(cwd, ['status', '--porcelain=v1', '-z', '-uall'], { trim: false })
      if (!porRes.ok) degrade('脏面', porRes.error)
      const por = porRes.ok ? parseGitStatusZ(porRes.value) : []
      const dirtyState = new Map() // path -> 'dirty' | 'untracked'
      for (const entry of por) {
        const path = toPosix(entry.path || '')
        if (!path || path.startsWith(ownPrefix)) continue
        if (path.startsWith('.sillyspec/') && !path.startsWith('.sillyspec/docs/')) continue
        dirtyState.set(path, entry.x === '?' && entry.y === '?' ? 'untracked' : 'dirty')
      }
      const face = [...new Set([...committed, ...dirtyState.keys()])]
      // 累计口径 numstat：baseline → 工作树（无 HEAD 上限，含未提交；untracked 不入 git diff 单独算）
      const tracked = face.filter((f) => dirtyState.get(f) !== 'untracked')
      const nsRes = tracked.length > 0 ? gitRead(cwd, ['diff', '--numstat', baseline, '--', ...tracked]) : { ok: true, value: '' }
      if (!nsRes.ok) degrade('行数统计', nsRes.error)
      const nsOut = nsRes.ok ? nsRes.value : ''
      const ns = new Map()
      for (const l of nsOut.split('\n').filter(Boolean)) {
        const [a, d, ...rest] = l.split('\t')
        if (rest.length === 0) continue
        ns.set(toPosix(rest.join('\t')), { additions: /^\d+$/.test(a) ? Number(a) : null, deletions: /^\d+$/.test(d) ? Number(d) : null })
      }
      for (const f of face) {
        const st3 = dirtyState.get(f)
        if (st3 === 'untracked') {
          try {
            const buf = readFileSync(join(cwd, f))
            const text = buf.toString('utf8')
            const lines = text.split('\n')
            if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
            rows.push({ path: f, additions: buf.includes(0) ? null : lines.length, deletions: null, state: 'untracked' })
          } catch { rows.push({ path: f, additions: null, deletions: null, state: 'untracked' }) }
        } else {
          const s = ns.get(f)
          rows.push({ path: f, additions: s ? s.additions : null, deletions: s ? s.deletions : null, state: st3 === 'dirty' ? 'dirty' : 'committed' })
        }
      }
    }
  }
  if (mode === null) {
    console.error(`❌ 变更「${change}」不存在（活跃 flow-state 与归档 change-patch.json 均未找到）`)
    console.error('   修复：sillyspec status 查变更列表核对拼写/日期前缀；归档变更名与归档目录名逐字一致')
    await emitFlowBlock({ change, command: 'flow diff', reasonCode: 'change_missing', reason: '变更不存在（活跃 flow-state 与归档 change-patch.json 均未找到）', missing: ['活跃 flow-state.yaml', '归档 change-patch.json'], json, cwd })
    process.exit(1)
  }
  const totals = mode === 'archived' && archivedTotals
    ? archivedTotals
    : { files: rows.length, additions: rows.reduce((s, r) => s + (r.additions || 0), 0), deletions: rows.reduce((s, r) => s + (r.deletions || 0), 0) }
  if (json) {
    console.log(JSON.stringify({ change, mode, baseline, rows, totals, ...(degradedGit ? { degradedGit: true } : {}) }))
    return
  }
  if (mode === 'active' && !baseline) {
    console.log(`📦 flow diff — ${change}（active）：无 git 基线（无历史仓）——无可对账面`)
    return
  }
  console.log(`📐 flow diff — ${change}（${mode}${mode === 'active' ? `｜baseline ${String(baseline).slice(0, 8)}→工作树` : '｜flow done 冻结件'}）`)
  for (const r of rows) {
    const a = r.additions == null ? '   ∅' : `+${String(r.additions).padStart(4)}`
    const d = r.deletions == null ? '   ∅' : `-${String(r.deletions).padStart(4)}`
    const tag = r.state === 'dirty' ? '（未提交）' : r.state === 'untracked' ? '（未跟踪·新文件）' : r.state === 'archived' && r.verdict ? `｜${r.verdict}` : ''
    console.log(`  ${a} ${d}  ${r.path}${tag}`)
  }
  console.log(`合计：${totals.files} 文件 +${totals.additions ?? '?'} -${totals.deletions ?? '?'}${mode === 'active' ? '（baseline→工作树累计口径，含未提交）' : ''}`)
}

/**
 * 升厚行值重置（坑 thin-upgrade-stale-stage-window，2026-10-13）：升厚只写 flow-state
 * 不碰 DB 行——行值残留 'thin'（平台 pull 往返透传形态）时，serializeForSync 的 thin 投影
 * 在首次 run <stage> 前持续误标平台「轻量」出身（短窗展示面失真）。升厚三写点统一调本
 * helper：行 current_stage 'thin' → 'brainstorm'（厚档起点，与 run 阶段机首写同值），
 * 仅 thin 值才动（其余行值不越权重置）。best-effort 不阻断升厚链。
 */
function resetThinStageRowOnUpgrade(cwd, change, specBase = null) {
  try {
    // cmdFlowDone 作用域无共享 ProgressManager——helper 直走底层数据库文件（node:sqlite）
    // 零依赖；specBase 优先（与 flow 侧锚定同口径，平台模式 specRoot 异位不迷路）
    const db = new DatabaseSync(join(specBase || join(cwd, '.sillyspec'), '.runtime', 'sillyspec.db'))
    try {
      const row = db.prepare('SELECT current_stage FROM changes WHERE name = ?').get(change)
      if (row && row.current_stage === 'thin') {
        db.prepare('UPDATE changes SET current_stage = ? WHERE name = ?').run('brainstorm', change)
        console.log('   ↺ 升厚重置 DB 行 current_stage: thin → brainstorm（防平台短窗误标轻量出身）')
      }
    } finally {
      try { db.close() } catch { /* 关闭失败不放大 */ }
    }
  } catch { /* 行值重置 best-effort，不阻断升厚 */ }
}

/**
 * flow start 三分支（adopt / resume / fresh）共用的运行时能力事实只读采集助手
 * （2026-12-14-runtime-capability-facts，子包 A / FR-03；亦作后续子包 B 在 flow 入口的单一编排锚）。
 * 绝不写入 flow-state 或修改 cross_baselines；读取异常降级为受控未知行，绝不阻断 flow start，
 * 也不与 knowledge digest 共享 try 块（知识库异常不得吞掉能力事实）。
 */
async function collectFlowCapabilityFacts({ cwd, specBase }) {
  try {
    const { readFacts, renderFacts, summarizeRegisteredRepos } = await import('./runtime-capability-facts.js')
    const facts = readFacts(cwd, { cwd, specBase })
    const summary = summarizeRegisteredRepos(facts)
    const rendered = renderFacts(facts)
    return { facts, summary, lines: rendered ? rendered.split('\n') : [] }
  } catch {
    const fallback = '🔎 运行时能力事实（只读观察失败）：当前能力与项目配置观察状态未知，不据此推断工具不支持跨仓。'
    return {
      facts: [],
      summary: { state: 'unknown', verifiedKeys: [], anomalousKeys: [], specOnlyKeys: [] },
      lines: [fallback],
    }
  }
}

// ══ 交付边界·轻量道接线（2026-12-14-delivery-boundary-review task-05 / FR-01、FR-04 / D-003@v1、D-007@v1）══
// 轻量道不承载拆分审批（不造第二套拆分审批流）：三分支只读自检（纯提示）、adopt 拒收拆分态、
// computeSpecFaceChecks（verify-drafts/approve 同源）与 flow done 前置复核硬拦拆分态并引导 --upgrade-thick，
// 单变更取舍/拒拆在 flow approve 通过后随 spec_approved 同批记入账本（轻量道唯一写账本点）。普通单目标零文件零拦截。

/** 只读检视在场提案/账本（损坏抛错由调用方 fail-closed）；零文件 → state 'none'。 */
async function flowBoundaryInspect({ changeDir }) {
  const hasProposal = existsSync(join(changeDir, 'delivery-proposal.json'))
  const hasLedger = existsSync(join(changeDir, 'delivery-boundary.json'))
  if (!hasProposal && !hasLedger) return { state: 'none', proposal: null, ledger: null, splitState: false, pending: false, describe: '无交付边界结构载体' }
  const proposal = hasProposal ? readProposal(changeDir) : null
  const ledger = hasLedger ? readBoundaryLedger(changeDir) : null
  if (proposal && detectLegacyMasterConflict(changeDir, proposal)) throw Object.assign(new Error('历史 MASTER.md（无 master_schema: v1 头）与新 delivery-proposal.json 并存——历史 MASTER 只读不自动迁移'), { code: 'legacy_master_conflict' })
  const ledgerMode = ledger?.mode ?? null
  const itemsSplit = (proposal?.items ?? []).some((i) => i.disposition === 'split-child') || (proposal?.children ?? []).length > 0 || proposal?.mode === 'split-proposal'
  const splitState = itemsSplit || ledgerMode === 'split-proposal' || ledgerMode === 'split-approved' || !!ledger?.baseline?.manifest?.children?.length
  const triage = (proposal?.items ?? []).some((i) => ['deferred', 'cancelled', 'tbd'].includes(i.disposition))
  const pending = !!ledger?.pendingQuestion || ledger?.reassessment?.status === 'pending_review'
  const state = splitState ? 'split' : ledgerMode === 'single-change-rejected-split' ? 'rejected-split' : triage ? 'triage' : proposal ? 'proposal' : 'ledger'
  return { state, proposal, ledger, splitState, pending, triage, describe: `mode=${ledgerMode ?? proposal?.mode ?? '未标'}，items ${proposal?.items?.length ?? 0}，children ${proposal?.children?.length ?? 0}` }
}

/** 结构硬校验（纯同步只读；复用 task-01 validateDeliveryStructure）→ { violations, advisories } */
function flowBoundaryStructureCheck({ changeDir, change, inspect }) {
  const violations = [], advisories = []
  const { proposal, ledger } = inspect
  const project = ledger?.project ?? 'project:unresolved'
  if (proposal) {
    const revision = ledger?.pendingQuestion?.revision ?? (ledger?.baseline ? ledger.baseline.revision + 1 : 1)
    const manifest = { project, parentId: change, revision, items: proposal.items ?? [], children: proposal.children ?? [], dependencies: proposal.dependencies ?? [], contracts: proposal.contracts ?? [] }
    const struct = validateDeliveryStructure(manifest, proposal.sourceRefs)
    for (const e of struct.errors) violations.push(`交付提案结构非法（proposal_invalid）：${e}`)
    // 整体交付架构评估证据块（D-010@v1）：轻量道统一前门校验——:1170 / :1191 两调用点覆盖 start / verify-drafts / approve / autopilot / 收口全部入口；
    // 无 deferred/cancelled 的提案 validateArchitectureAssessment 返回 ok，violations 零新增（普通单目标零触及）
    const arch = validateArchitectureAssessment(proposal)
    for (const e of arch.errors) violations.push(`整体交付架构评估校验失败（architecture_assessment_invalid）：${e}`)
    // 承诺级变动判定复用 task-02 diffDelivery（同一四类口径，禁第二套 stringify 判定）；拒修例外与 stage-contract 校验器同口径：
    // 盘上提案仍是那版被拒绝的草案（最新 rejected_revision 决策摘要 === 实时摘要）→ 已记 pendingRequests 不阻断；拒后再变 → 阻断。
    if (ledger?.baseline && !ledger.pendingQuestion && ledger.reassessment?.status !== 'pending_review') {
      let rejectedDraft = false
      if (ledger.reassessment?.status === 'rejected') {
        const lastReject = [...(ledger.decisions ?? [])].reverse().find((x) => x.outcome === 'rejected_revision') || null
        rejectedDraft = !!(lastReject?.digest && Number.isInteger(lastReject.revision) && computeManifestDigest({ project, parentId: change, revision: lastReject.revision, items: proposal.items ?? [], children: proposal.children ?? [], dependencies: proposal.dependencies ?? [], contracts: proposal.contracts ?? [] }) === lastReject.digest)
      }
      if (!rejectedDraft) {
        const d = diffDelivery(ledger.baseline.manifest, manifest)
        if (d.hasCommitmentChange) {
          const changed = [...d.addedItems, ...d.removedItems, ...d.movedItems, ...d.changedAcceptance, ...d.changedItemFields, ...d.changedDependencies, ...d.changedContracts, ...d.changedChildren].join('、') || '清单变化'
          violations.push(`交付提案在批准基线 r${ledger.baseline.revision} 后发生承诺级变动（${changed}）——旧批准不得用于新版，须回完整道经复评专属确认（--upgrade-thick）`)
        }
      }
    }
  }
  if (ledger?.baseline?.manifest && computeManifestDigest(ledger.baseline.manifest) !== ledger.baseline.digest) violations.push('交付边界账本基线摘要与清单不一致（手改或损坏）——fail-closed，请人工核实')
  return { violations, advisories }
}

/** 项目身份独立核验（D-014@v1）：账本自述 project 不得充当当前运行环境身份证明（历史账本可被复制到其他项目目录）。 */
function flowBoundaryIdentityIssue({ changeDir, cwd, specBase }) {
  let ledger = null
  try { ledger = readBoundaryLedger(changeDir) } catch { return null /* 损坏由既有结构校验路径报错 */ }
  if (!ledger) return null
  let current = null
  try { current = resolveCanonicalProjectIdentity({ cwd: cwd || specBase, specBase }) } catch { return '无法解析当前项目规范化身份（fail-closed）' /* 账本在场时解析失败不得放行 */ }
  if (ledger.project !== current) return `账本 project=${ledger.project} ≠ 当前项目 ${current}`
  const h = ledger.handoff
  if (h?.pendingManifest?.project && h.pendingManifest.project !== current) return `pendingManifest.project=${h.pendingManifest.project} ≠ 当前项目 ${current}`
  const ev = h?.pendingApproval ?? [...(ledger.decisions ?? [])].reverse().find((d) => d.outcome === 'approved' && !d.superseded)?.approval ?? null
  if (ev?.project && ev.project !== current) return `批准证据 project=${ev.project} ≠ 当前项目 ${current}`
  return null
}

/** 三分支只读自检行（纯提示不设门；普通单目标零输出） */
async function flowBoundarySelfCheckLines({ changeDir, cwd = null, specBase = null }) {
  try {
    const b = await flowBoundaryInspect({ changeDir })
    if (b.state === 'none') return []
    const idIssue = flowBoundaryIdentityIssue({ changeDir, cwd, specBase })
    if (idIssue) return [`⛔ 交付边界自检：项目身份失配（${idIssue}）——历史账本不得充当当前运行环境身份证明；verify-drafts/approve/done 将硬拦，请在原项目目录操作或人工核实账本归属`]
    if (b.splitState || b.pending) return [`⛔ 交付边界自检：检测到拆分态/待确认问题（${b.describe}）——轻量道不承载拆分审批：verify-drafts/approve/done 将硬拦；请继续完整流程或经用户显式 --upgrade-thick 转完整 brainstorm（用户「不拆」记拒拆后可按单变更继续）`]
    if (b.state === 'rejected-split') return [`✅ 交付边界自检：用户已明确不拆（single-change-rejected-split）——按单变更继续，评审最低进 L1 复核全量承诺`]
    if (b.state === 'triage') return [`⚠️ 交付边界自检：提案含延期/取消/待定取舍（${b.describe}）——tbd 不得冒充已覆盖（verify-drafts 硬拦）；flow approve 批准后取舍随 spec_approved 记入 delivery-boundary.json，评审最低进 L1`]
    return [`ℹ️ 交付边界自检：提案在场（${b.describe}，单目标无取舍）——结构校验归 verify-drafts/approve；评审最低进 L1`]
  } catch (e) {
    return [`⛔ 交付边界自检：账本/提案损坏或历史 MASTER 冲突（${e.code || e.message}）——verify-drafts/approve/done 将 fail-closed 阻断，请人工核实`]
  }
}

/** verify-drafts / approve / done 共用的交付边界门判定（严格只读零写盘；无载体零输出） */
async function flowBoundaryGateCheck({ changeDir, change, cwd = null, specBase = null }) {
  try {
    const inspect = await flowBoundaryInspect({ changeDir })
    if (inspect.state === 'none') return { violations: [], advisories: [] }
    const idIssue = flowBoundaryIdentityIssue({ changeDir, cwd, specBase })
    if (idIssue) return { violations: [`project_identity_mismatch：${idIssue}——历史账本不得充当当前运行环境身份证明，请在原项目目录操作或人工核实账本/提案归属`], advisories: [] }
    const r = flowBoundaryStructureCheck({ changeDir, change, inspect })
    if (inspect.splitState) r.violations.push(`交付边界拆分态（${inspect.describe}）：轻量道不承载拆分审批——须经完整 brainstorm 的 CLI 专属确认/拒拆，或由用户显式决定转厚：sillyspec run brainstorm --change ${change} --upgrade-thick`)
    if (inspect.pending) r.violations.push(`交付边界待确认/复评未裁决（pendingQuestion=${inspect.ledger?.pendingQuestion?.questionId ?? '无'}，reassessment=${inspect.ledger?.reassessment?.status ?? 'none'}）——轻量道不消费拆分/修订确认，回完整道受控裁决或 --upgrade-thick`)
    if (inspect.state === 'triage') r.advisories.push('交付取舍（deferred/cancelled）随 flow approve 批准记入 delivery-boundary.json（single-change-with-triage）')
    // 轻量道 MASTER 备选输出（D-011@v1 / D-002@v1）：证据块 masterAlternative.viable === true 时把备选块并入 triage advisory
    if (inspect.state === 'triage' && inspect.proposal?.architectureAssessment?.masterAlternative?.viable === true) {
      const alt = renderMasterAlternative({ masterAlternative: { viable: true, summary: inspect.proposal.architectureAssessment.masterAlternative.summary ?? null } })
      if (alt) r.advisories.push(alt)
    }
    if (inspect.state === 'rejected-split') r.advisories.push('用户已明确不拆（single-change-rejected-split）——按单变更继续，评审最低进 L1')
    if (inspect.ledger?.handoff?.status === 'pending_c_apply') r.advisories.push(`修订 r${inspect.ledger.handoff.revision} 已批准但待 C 应用（pending_c_apply）——未建包未生效，轻量道不迁移（归完整道阶段门）`)
    return r
  } catch (e) {
    return { violations: [`交付边界核对失败（${e.code || e.message}）——fail-closed：账本/提案损坏或历史 MASTER 冲突，请人工核实`], advisories: [] }
  }
}

/**
 * 轻量道唯一写账本点（task-05 / design §2）：flow approve 通过后随 spec_approved 同批——在场提案为单变更取舍
 * （single-change-with-triage）或账本已记拒拆时，把取舍映射固化为账本基线（CLI 独占写入：严格短锁 + writeAtomicSync）。
 * 拆分态永远到不了这里（approve 前门已硬拦）。无提案 → 零写盘。
 */
async function recordThinLaneBoundaryOnApprove({ changeDir, specBase, change, approvedBy, channel, cwd = null }) {
  const inspect = await flowBoundaryInspect({ changeDir })
  if (!inspect.proposal || inspect.splitState || inspect.pending) return null
  if (inspect.ledger?.baseline) return null // 已有基线（拒拆/既有取舍）——不重复写
  const struct = flowBoundaryStructureCheck({ changeDir, change, inspect })
  if (struct.violations.length > 0) return null // 前门已拦；此处不写半成品
  const project = inspect.ledger?.project ?? resolveCanonicalProjectIdentity({ cwd: cwd || specBase, specBase }) // 与 complete.js 同 cwd 口径（跨仓/非 git specBase 不漂移）
  const revision = 1
  const manifest = { project, parentId: change, revision, items: inspect.proposal.items ?? [], children: inspect.proposal.children ?? [], dependencies: inspect.proposal.dependencies ?? [], contracts: inspect.proposal.contracts ?? [] }
  const digest = computeManifestDigest(manifest)
  const nowStr = new Date().toISOString()
  const mode = inspect.ledger?.mode === 'single-change-rejected-split' ? 'single-change-rejected-split' : 'single-change-with-triage'
  // 轻量道留痕三态（D-011@v1 / D-010@v1）：shown 取 CLI 是否在 approve 输出渲染备选块（= 证据块 viable === true）；
  // cardPresented 恒 null（autopilot 无确认卡；审查按 not_shown 口径复核）
  const thinArch = inspect.proposal?.architectureAssessment
  const thinShown = thinArch?.masterAlternative?.viable === true
  const thinSummary = thinShown ? (thinArch.masterAlternative.summary ?? null) : null
  return withStrictLock({ kind: 'boundary', project, key: change, specBase, purpose: 'delivery-boundary' }, () => {
    const cur = readBoundaryLedger(changeDir) || { schemaVersion: 1, project, changeId: change, mode, sourceRefs: [], currentRevision: 0, maxSeenRevision: 0, baseline: null, activeDraft: null, pendingQuestion: null, reassessment: { status: 'none', baseRevision: null, targetRevision: null, digest: null, affectedIds: [], affectedChildIds: [], affectedContracts: [], pendingQuestionId: null, recordedAt: null }, pendingRequests: [], handoff: { status: 'none', revision: null, digest: null, approvalRef: null }, revisions: [], decisions: [] }
    if (cur.baseline) return { skipped: true, reason: 'baseline_exists' }
    const next = { ...cur, project, mode, sourceRefs: inspect.proposal.sourceRefs ?? [], activeDraft: null, pendingQuestion: null,
      baseline: { manifest, digest, revision }, currentRevision: Math.max(cur.currentRevision, revision), maxSeenRevision: Math.max(cur.maxSeenRevision, revision),
      revisions: [...(cur.revisions ?? []), { revision, digest, approvedAt: nowStr, answerRef: `flow approve（channel=${channel}）` }],
      decisions: [...(cur.decisions ?? []), { questionId: null, revision, digest, outcome: 'thin_approved', answerRef: 'flow approve', reason: `轻量道 spec 批准随批固化单变更取舍映射（by=${approvedBy}，channel=${channel}）`, recordedAt: nowStr,
        masterAlternativeShown: thinShown, masterAlternativeSummary: thinSummary, masterAlternativeCardPresented: null }] }
    writeAtomicSync(join(changeDir, 'delivery-boundary.json'), JSON.stringify(next, null, 2) + '\n')
    return { skipped: false, mode, revision, masterAlternativeShown: thinShown, masterAlternativeSummary: thinSummary }
  })
}

/**
 * 2026-12-29 D-017@v1/D-018@v1：禁止删除变更后同名重建规避升档/流程治理。
 * flow start 前检查 DB 同名 status=deleted 行；命中则拒绝（不自动复活/不覆盖）。
 */
function rejectDeletedChangeReuse(pm, cwd, change) {
  try {
    const row = pm._ensureDB(cwd).getDb().prepare('SELECT status FROM changes WHERE name = ?').get(change)
    if (row && row.status === 'deleted') {
      console.error(`❌ 变更 ${change} 已被删除（status=deleted）——禁止同名重建绕过升档/流程治理`)
      console.error('   请使用新的变更名；如属误删，请人工核实数据后再恢复，禁止 Agent 手工改库清理变更记录。')
      process.exit(2)
    }
  } catch { /* DB 不可读 fail-open：后续 initChange 自会有既有报错路径 */ }
}

export async function cmdFlowStart({ change, input, title: titleFlag = null, thick = false, withTasks = false, reviewForce = null, autopilot = false, prestageAck = false, turbo = false, cwd, specBase, runtimeRootOpt = null, json = false, docProtocol: docProtocolFlag = null, micro = false, scope = null, approach = null, risk = null, checks = [], verifyCmds = [], replaceVerify = false, authorized = null, routeBasis = null, routeBy = null }) {
  // 前置检查聚合（2026-12-30-init-and-spec-experience-p1-3 FR-03）：local.yaml / 参数 / 配置
  // 类阻断先一次收集全列（保留各条原文案），全通过才进分支与落盘——任何阻断零副作用。
  // 原 local.yaml 缺席 fail-fast（R22 实证）语义不变：恢复/adopt 变更目录已存在时豁免该门。
  const { collectFlowStartBlockers, formatFlowStartBlockers } = await import('./flow-start-preflight.js')
  const changesDir = join(specBase, 'changes')
  const changeDir = join(changesDir, change)
  const _localYaml = resolveFlowLocalYamlPath(specBase, cwd)
  const cfg = readFlowConfig(specBase, cwd)
  // 智能选道（2026-12-25-intelligent-change-routing D-001/D-008@v1）：local.yaml routing 开关 +
  // 路由留痕。auto（缺省）= 授权 Agent 在满足条件时自动选 Micro；manual = 回退仅用户显式授权。
  // auto 路径不写审批通道（不写 --authorized/spec_approved），spec 批准仍走既有 --authorized 或
  // Micro 免规格审批直接实施（D-017@v1）；authorization 三值不得由 input 关键词正则推导。
  const _microAuthorized = typeof authorized === 'string' && authorized.trim().length > 0
  const _routeBasisText = typeof routeBasis === 'string' && routeBasis.trim() ? routeBasis.trim().slice(0, 500) : null
  const _baseBlockers = collectFlowStartBlockers({
    routeBy, authorizedText: authorized, routeBasisText: _routeBasisText, docProtocolFlag,
    modeLegacy: cfg.mode === 'legacy',
    localYamlPath: _localYaml, changeDirExists: existsSync(changeDir),
  }).blockers
  // 全新路径（无变更目录或预建空目录）的阻断与基础阻断合并到下方 fresh 预检一次输出；
  // resume/adopt 等既有目录路径在此直接输出基础阻断。
  const _freshLike = (() => {
    if (!existsSync(changeDir)) return true
    try { return readdirSync(changeDir).length === 0 } catch { return false }
  })()
  if (_baseBlockers.length > 0 && !_freshLike) {
    for (const l of formatFlowStartBlockers(_baseBlockers)) console.error(l)
    process.exit(2)
  }
  if (_baseBlockers.length === 0) {
  if (_microAuthorized) {
    // P0 审批真实性（2026-12-29-minimum-sufficient-routing D-012@v1）：--micro --authorized 的
    // 引文必须真的含 micro 流程授权信号；禁止拿任务原话（如「帮我修一下」）冒充用户流程授权
    // 走零点击自批。非 micro 的 --authorized 不做 micro 词表校验（避免误伤 thin/full 原话）。
    if (micro) {
      try {
        const { hasMicroSignal } = await import('./instruction-freshness.js')
        if (!hasMicroSignal(authorized)) {
          console.error('❌ --authorized 引文未含 micro 授权信号（极简变更 / 走 micro / 不用写三件文档）——不能用任务原话冒充用户流程授权；自动选道请改用 --route-basis "<判定依据>"（Micro 免规格审批，直接实施，无需 flow approve）')
          process.exit(2)
        }
      } catch { /* import 异常不阻断（极罕见）；正常路径已硬拦 */ }
    }
  }
  if (routeBy === 'user') {
    // 声明通道回显（R-06 缓解）：--route-by user 由 agent 声明「用户原话指定了流程」，与用户原话授权通道可审计区分
    console.error('🧭 声明通道：确认用户原话含流程指定（--route-by user → decided_by: user / authorization: user-declared）')
  } else if (!micro && !thick && !_microAuthorized) {
    // D-025@v1 显式流程指定归因 fail-closed（task-35）：用户原话显式指定流程而 agent 未走结构化归因通道时，
    // 首写者胜会把用户指定记录成 auto-default（归因失真）——routing 落盘前拒绝立项，零写入。
    try {
      const { flowDeclarationHint } = await import('./instruction-freshness.js')
      const _decline = flowDeclarationHint(input, { routeBy, micro, authorized, thick })
      if (_decline) {
        console.error(_decline)
        process.exit(2)
      }
    } catch { /* 提示面缺失不阻断立项 */ }
  }
  // D-025@v2 契约维度自判（task-34）：auto 选 micro 的 --route-basis 必须显式作答契约维度——
  // 「需求明确」与「变更风险低」是两个独立维度（cov9 实证：数值明确被误当低风险）。
  // 需求明确只说明不需要头脑风暴，能否走 micro 还要看是否改变外部可观察行为/契约。
  // 已带 basis 即须含契约作答（含糊/自认契约变化 → 拒绝）；basis 缺失维持弱提示 + route-hindsight 事后统计兜底。
  if (micro && !_microAuthorized && _routeBasisText) {
    try {
      const { contractBasisCheck } = await import('./instruction-freshness.js')
      const _cb = contractBasisCheck(_routeBasisText)
      if (!_cb.ok) {
        if (_cb.missing === 'basis_absent') {
          console.error('❌ 智能选道自动选择 --micro 未带 --route-basis——判定依据必须可审计（routing 首写者胜不可补写）。请重跑并携带逐项判定依据：--route-basis "意图明确：…；范围局部：…；无方案取舍：…；契约评估：无契约变化 <依据>"')
        } else if (_cb.missing === 'declares_contract_change') {
          console.error('❌ --route-basis 自认存在契约变化（外部可观察行为/接口变化）仍选 micro 自相矛盾——契约变化属「需规格约束的行为变化」，请改走普通轻量：flow start（不带 --micro）')
        } else {
          console.error('❌ --route-basis 缺契约维度作答——「需求明确」与「变更风险低」是两个独立维度：数值/参数明确只说明无需讨论数值，不排除外部可观察行为变化（分页默认值/上限/错误响应语义等）。请重跑补契约评估段：…；契约评估：无契约变化 <依据>；若有契约变化请改走普通轻量（flow start 不带 --micro）')
        }
        process.exit(2)
      }
    } catch { /* 校验面缺失不阻断立项 */ }
  }
  if (cfg.routingMode === 'manual') {
    console.log('🧭 智能选道：已关闭（local.yaml routing: manual）——仅用户显式指定 Micro（--authorized / 用户原话）时自动选道，用户显式指定流程优先；Micro 仍免规格审批')
    if (micro && !_microAuthorized) {
      // 2026-12-30 D-023@v1（P1，cov8 实证）：manual 仓 --micro 无用户显式授权 = 智能选道关闭失效
      // （警告不阻断且头部告警会被客户端截断）——fail-closed：新立项 exit 2 零写入；存量变更重入
      //（目录已在：升档/恢复/收编路径）不拦，避免把恢复面锁死。
      if (!existsSync(join(specBase, 'changes', change))) {
        console.error('❌ 本仓已关闭智能选道（local.yaml routing: manual）：--micro 需用户显式授权——拒绝立项（零写入）：')
        console.error('   ① 用户原话显式要求 micro → sillyspec flow start --micro --change <名> --authorized "<用户原话摘要>" --input "<...>"')
        console.error('   ② 用户未指定 → 按最小充分阶梯走标准轻量变更：sillyspec flow start --change <名> --input "<...>"（需方案探索先 run brainstorm --change <名>）')
        console.error('   ③ 确要恢复智能选道：删除 .sillyspec/local.yaml 的 routing: manual 行（仅用户显式操作）')
        process.exit(2)
      }
      console.warn('⚠️ 本仓已关闭智能选道（local.yaml routing: manual）：--micro 需用户显式授权——本命令为存量变更重入（不拦），新立项将被拒绝')
    }
  } else {
    const _residentLine = '🧭 智能选道：默认开启（local.yaml routing: auto）——满足条件的小改动可直接 --micro --route-basis "<判定依据>"；用户显式指定流程优先；关闭写 routing: manual'
    // 弱提示（2026-12-29-minimum-sufficient-routing D-001@v1）：thin/thick 自动选且无 basis 时
    // 与既有常驻行同通道（stdout console.log）合并为一行——既有信息逐字保留、不新增行、不阻断
    const _needBasisHint = !micro && !_routeBasisText && !(_microAuthorized || routeBy === 'user')
    if (_needBasisHint) {
      console.log(_residentLine + '——未记录选道依据：满足 micro 准入的话本变更宜优先 --micro；下一变更可带 --route-basis（本次已写 routing 块，首写者胜不可补写）')
    } else {
      console.log(_residentLine)
    }
    if (micro && !_microAuthorized && !_routeBasisText) {
      console.warn('⚠️ 智能选道自动选择 --micro 未带 --route-basis——本次不阻断；协议要求自动选道带 --route-basis "<判定依据>" 记录选道依据（依据与授权来源须可审计）')
    }
    if (routeBy === 'user' && !_routeBasisText) {
      console.warn('⚠️ --route-by user 未带 --route-basis——建议 --route-basis "<用户原话摘要>" 让归因可审计（routing 首写者胜，本次落盘不可补写）')
    }
  }
  // 指引新鲜度提示已迁至全局命令入口（src/index.js main，2026-12-24-instruction-capability-sync D-012@v1）——
  // 此处不再单点输出 AGENTS.md 落后提示，防双提示。
  // micro 授权信号防呆（D-004@v1）：用户原话含显式授权信号但未带 --micro → stderr 恰一行提示；
  // 仅提示、不自动启用、不阻断。
  try {
    const { microAuthorizationHint } = await import('./instruction-freshness.js')
    const _mh = microAuthorizationHint(input, { micro })
    if (_mh) console.error(_mh)
  } catch { /* 提示面不阻断选道 */ }
  }
  const effectiveDocProtocol = micro ? 'v3' : (docProtocolFlag || cfg.docProtocol || 'v3')
  // PM 锚定 specBase（平台参数面修复：此前裸构锚 resolveSpecDir(cwd)——DB 行/change 目录落本地，
  // specBase 侧无目录 → writeFlowState ENOENT 崩溃、进度与工件分裂两处根）
  const { ProgressManager } = await import('./progress.js')
  const pm = new ProgressManager({ specDir: specBase })
  const runtimeRoot = resolveRuntimeRoot(runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {}, specBase)
  // 智能选道路由留痕（2026-12-29-minimum-sufficient-routing：全模式 always 写——plain thin 也留痕；
  // 首写者胜（重入不覆盖）；resume 路径早退不补写（旧协议豁免不破）；
  // authorization 三值 auto-default / user-declared / user-instruction 严格区分——auto 路径不写审批
  // 通道（approval/spec_approved 仍只由 --authorized 路径写）；selected 记立项档位，升档不改写。
  const _routingSelected = micro ? 'micro' : (thick ? 'thick' : 'thin')
  const _existingRouting = (() => { try { return (readFlowState(changeDir) || {}).routing || null } catch { return null } })()
  const _routingRecord = !_existingRouting
    ? {
        decided_by: (_microAuthorized || routeBy === 'user') ? 'user' : 'auto',
        selected: _routingSelected,
        basis: _routeBasisText,
        authorization: _microAuthorized ? 'user-instruction' : (routeBy === 'user' ? 'user-declared' : 'auto-default'),
        recorded_at: new Date().toISOString(),
      }
    : null

  // 事后信号一次性提醒（2026-12-29-minimum-sufficient-routing task-03 / D-003@v2）：thin-but-micro-shaped
  // 标记 → stderr 一行提醒，exit 0 不阻断（MUST NOT exit 2）。挂载在 resume 早退分支之前（fresh 与 resume 共用）。
  try {
    const { consumeRoutingHindsightReminder } = await import('./route-hindsight.js')
    const _rRemind = consumeRoutingHindsightReminder({ specBase })
    if (_rRemind) console.warn(_rRemind)
  } catch { /* 提醒 best-effort 不阻断 */ }

  let proceedFreshEmptyDir = false
  let _flowOwn = null
  if (existsSync(changeDir)) {
    // 受管子包恢复/收编前置核验（task-06 + Wave 7 / D-015@v1 唯一来源 childFlowLaneAdmission）：写任何 flow-state 前核对受管关系
    // （identifyManagedRelation：未发布骨架/归属损坏/mixed_role fail-closed）、父包 active 收录、真实流程身份（进度库 execute completed）
    // 与交付终态（roundState delivered）——已正式交付的完整子包不得被收编改写流程归属；未交付骨架仍可独立选道。
    const _flowOwnPath = join(changeDir, 'master-ownership.json')
    if (existsSync(_flowOwnPath)) { try { _flowOwn = JSON.parse(readFileSync(_flowOwnPath, 'utf8')) } catch { _flowOwn = null } }
    const _stExisting = readFlowState(changeDir)
    {
      const { childFlowLaneAdmission } = await import('./master-status.js')
      const _lane = childFlowLaneAdmission(specBase, change, { cwd })
      if (_lane.managed && !_lane.allowed) {
        // resume（flow-state 已在场）为已交付轻量子包的既定恢复面：只核受管关系与身份，交付终态类原因不拦重入简报
        const _blocking = _stExisting ? _lane.reasons.filter((r) => !['child_delivered_lane_frozen', 'child_run_path_completed'].includes(r)) : _lane.reasons
        if (_blocking.length) {
          console.error(`❌ 子包「${change}」轻量启动/收编被拒（${_blocking.join('、')}）：${_lane.next || '请先核实父子关系账本'}`)
          process.exit(2)
        }
      }
    }
    if (!existsSync(_flowOwnPath) && existsSync(join(changeDir, 'design.md')) && /<!--SKELETON:TODO/.test(readFileSync(join(changeDir, 'design.md'), 'utf8'))) {
      console.error(`❌ 子包「${change}」为未发布骨架（缺 master-ownership.json 归属凭据）——禁止启动/收编，请回父包完成门自动建包后再启动。`)
      process.exit(2)
    }
    const st = _stExisting
    if (!st) {
      // adopt 收编（2026-09-25-thin-brainstorm-prestage）：头脑风暴预段产物（proposal/design 在场、
      // 无 flow-state）收编进轻量变更——brainstorm 是 run 族预段，先跑后到不触发混跑守卫；产物原样
      // 保留，机器只补缺件与绑定面。无产物 = 真 legacy 既有变更，维持原拒收。
      const hasBsArtifacts = existsSync(join(changeDir, 'proposal.md')) || existsSync(join(changeDir, 'design.md'))
      if (hasBsArtifacts) {
        // task-06：已关联轻量子包恢复/收编豁免区分——纯骨架不豁免设计四节+批准门；只有真实本子包
        // brainstorm 完成记录且产物一致（非骨架标记）才走原收编豁免。文件存在或旧收编字段单独不足。
        let _isMasterSkeleton = false
        try {
          const _dText = existsSync(join(changeDir, 'design.md')) ? readFileSync(join(changeDir, 'design.md'), 'utf8') : ''
          _isMasterSkeleton = /<!--SKELETON:TODO/.test(_dText)
          if (!_isMasterSkeleton && _flowOwn) {
            let _progF = null
            try { _progF = pm.read(cwd, change) } catch { _progF = null }
            const _bsDone = _progF?.stages?.brainstorm?.status === 'completed'
            if (!_bsDone) _isMasterSkeleton = true
          }
        } catch { _isMasterSkeleton = Boolean(_flowOwn) }
        if (_isMasterSkeleton) {
          console.log(`🪜 已发布子骨架收编：${change}（骨架不豁免设计四节+批准门——须补齐输入、design 四/五节并 flow approve 后才动码；建议先 sillyspec run brainstorm --change ${change} 补齐设计）`)
        }
        // 交付边界 adopt 拒收拆分态（task-05 / FR-01 / D-003@v1）：头脑风暴产物含 split-proposal / 已批拆分账本 /
        // 待确认拆分问题时，轻量道不得收编为单变更（拆分审批只在完整道）——只读检测零写盘
        {
          const _idIssue = flowBoundaryIdentityIssue({ changeDir, cwd, specBase })
          if (_idIssue) {
            console.error(`❌ 头脑风暴产物的交付边界账本身份失配（${_idIssue}）——历史账本不得充当当前运行环境身份证明，拒绝收编：请在原项目目录操作或人工核实账本归属。`)
            process.exit(2)
          }
          const _bb = await flowBoundaryInspect({ changeDir })
          if (_bb.splitState || _bb.pending) {
            console.error(`❌ 头脑风暴产物含交付拆分态/待确认问题（${_bb.describe}）——轻量道不承载拆分审批，拒绝收编为单变更：`)
            console.error(`   出路：① 回完整流程（sillyspec run brainstorm --change ${change}）经 CLI 专属确认（approve token / 「不拆」/「拒绝修订」）后，拆分态按完整四阶段走、拒拆态再 flow start 收编；② 确需转厚由用户显式决定：sillyspec run brainstorm --change ${change} --upgrade-thick。`)
            process.exit(2)
          }
        }
        // 防归档残留误收编（2026-11-29-flow-robustness）：同名变更已归档（changes/archive/<name>
        // 在场=归档物理真相，与 DB status=archived 同步产生）时，changes/<name> 的残留目录不应
        // 重入 brainstorm 收编——否则静默覆盖 baseline_commit（写当前 HEAD）与标题（本仓 2026-11-29
        // 实证：重入后标题被改、baseline 由 84056e8e 改为 34b53409）。真预段（无归档目录）照常收编。
        if (existsSync(join(changesDir, 'archive', change))) {
          console.error(`❌ 变更「${change}」已归档（changes/archive/${change} 在场）——残留目录不应重入头脑风暴收编（会覆盖归档锚点与标题），请换一个新变更名重新立项。`)
          process.exit(2)
        }
        // 预段反馈闭环（2026-10-14-prestage-consent-gate）：走了头脑风暴预段=选道正确，
        // 消费 route-hindsight 标记（同意门的一次性豁免在这里用掉，无声明 flag 也放行）
        try {
          const { clearHindsightMark } = await import('./route-hindsight.js')
          if (clearHindsightMark({ specBase })) console.log('🕰️ 预段同意门：头脑风暴收编即选道正确，route-hindsight 标记已消费')
        } catch { /* 消费 best-effort */ }
        const head = gitQuiet(cwd, ['rev-parse', 'HEAD'])
        const baseline = typeof head === 'string' && head.trim() ? head.trim() : null
        // task-04（2026-12-29-minimum-sufficient-routing D-001@v1）：adopt --micro 收编——从 brainstorm 产物合成
        // micro_anchor；四件套不删不覆盖（后续 redraftMissingArtifacts 以 ledger schemaVersion 4 恒 no-op 保护）。
        const _adoptMicroAnchor = micro ? await buildAdoptMicroAnchor({ changeDir, change, input, title: titleFlag }) : null
        writeFlowState(changeDir, { tier: 'thin', born_face: 'thin', adopted_from: _isMasterSkeleton ? 'master-skeleton' : 'brainstorm', review_force: reviewForce, baseline_commit: baseline, substeps: {},
          // 极速模式留痕（2026-10-14-thin-turbo-mode D-005）：--turbo 用户显式触发声明性落盘；
          // flow done 读态以 turbo && tier!=='thick' 判定（D-007 升厚即失效）
          ...(turbo ? { turbo: true, turbo_since: new Date().toISOString() } : {}),
          ...(micro ? { mode: 'micro', micro_anchor: _adoptMicroAnchor } : {}),
          ...(_routingRecord ? { routing: _routingRecord } : {}) })
        if (micro) {
          try {
            const { draftMicroTasks, buildMicroSpecBaseline } = await import('./flow-micro.js')
            const _tasksPath = join(changeDir, 'tasks.md')
            if (!existsSync(_tasksPath)) {
              writeAtomicSync(_tasksPath, draftMicroTasks({ change, anchor: _adoptMicroAnchor }))
              console.log('📌 收编补生成 micro 唯一工作文档：tasks.md（brainstorm 未产）')
            }
            const _led = alignAdoptMicroLedger({ runtimeRoot, change, anchor: _adoptMicroAnchor })
            if (_led.written) console.log(`🧾 收编 ledger 对齐：draft-ledger schemaVersion 4 + mode: micro${_led.preserved ? '（既有条目保留）' : ''}`)
            const _tasksMdNow = readFileSync(_tasksPath, 'utf8')
            const _by = process.env.SILLYSPEC_SESSION_ID || 'flow'
            const _mpatch = { spec_baseline: buildMicroSpecBaseline({ tasksMd: _tasksMdNow, microAnchor: _adoptMicroAnchor, by: _by, source: 'adopt' }) }
            writeFlowState(changeDir, _mpatch)
          } catch (e) {
            console.warn(`⚠️ 收编 micro 初始化失败（best-effort）: ${(e && e.message) || e}`)
          }
        }
        try {
          const { redraftMissingArtifacts, ensureBindingSlots } = await import('./flow-draft.js')
          const r = redraftMissingArtifacts({ changeDir, change, input: null, runtimeRoot })
          if (r.drafted.length > 0) console.log(`📌 收编补生成缺失机器稿：${r.drafted.join('、')}（brainstorm 未产的工件机器补齐，criteria 从 proposal 成功标准回提；已存在文件未动）`)
          if (!micro) {
            const b = ensureBindingSlots({ changeDir })
            if (b.appended) console.log(`📌 收编追加验证方式槽 ${b.slots} 枚（brainstorm requirements 无验证方式面——动码前作答，flow done 校验）`)
          }
        } catch (e) { console.warn(`⚠️ 收编补件失败（best-effort）: ${(e && e.message) || e}`) }
        // route-hindsight 首版快照（收编时点=redraftMissingArtifacts 首次落盘后）：adopt 的
        // design 是头脑风暴产物、机器只补缺件——快照取收编时点内容，此后 agent 改写计入指标。
        try {
          const { snapshotBaseline, baselineSha256 } = await import('./route-hindsight.js')
          snapshotBaseline({ specBase, change, changeDir })
          const _bsha = baselineSha256({ specBase, change })
          if (_bsha && !(readFlowState(changeDir) || {}).baseline_sha256) writeFlowState(changeDir, { baseline_sha256: _bsha }) // 锚定首写者胜——重入不刷新
        } catch { /* 快照 best-effort（缺失=指标零信号） */ }
        try {
          const { spawnWatcher } = await import('./watcher.js')
          const w = await spawnWatcher(cwd, change, { specBase })
          if (w.status === 'spawned') console.log(`🔄 [watcher] 观测旁路已拉起：事件流 .sillyspec/.runtime/state/watcher-events-${change}.jsonl（恒带 provisional:true）`)
        } catch { /* 观测旁路 best-effort */ }
        // adopt 标题（2026-09-29；2026-10-16-short-change-title 提炼；2026-12-30 FR-02 长度降建议）：
        // 头脑风暴 proposal H1 人写语义标题（纯模板 H1 回退动机首句）→ --title 优先（归一化；
        // 超 30 字提炼展示标题并 ⚠️，不再 exit 2）→ --input 首行提炼 → 兜底变更名。
        try {
          const { deriveTitleFromLinkedChange, deriveShortChangeTitle, isValidChangeTitle, shortTitleRangeWarnLine, normalizeChangeTitle, distillShortTitleEx, shortTitleDistillWarnLine } = await import('./quicklog.js')
          let adoptTitle = null
          let _adoptOrig = null
          if (titleFlag) {
            const _norm = normalizeChangeTitle(titleFlag)
            if (_norm) {
              const _d = [..._norm].length > 30 ? distillShortTitleEx(_norm) : { title: _norm, hardCut: false }
              adoptTitle = _d.title
              if (adoptTitle !== _norm) _adoptOrig = _norm
            }
          }
          adoptTitle = adoptTitle || deriveTitleFromLinkedChange(specBase, change) || deriveShortChangeTitle(input) || change
          rejectDeletedChangeReuse(pm, cwd, change)
          pm.initChange(cwd, change, { title: adoptTitle })
          const _arow = pm._ensureDB(cwd).getDb().prepare('SELECT title FROM changes WHERE name = ?').get(change)
          if (_arow && !_arow.title) pm.updateChangeMeta(cwd, change, { title: adoptTitle })
          console.log(`🏷️ 变更标题：${adoptTitle}（收编自头脑风暴产物；建议 10-30 字、~20 字；重入 --title 可改）`)
          // 变更身份行（2026-11-15-change-key-visibility）：收编时点同款转述指令——推导失败随 try 块
          // 静默跳过（best-effort，横幅 🧲 行仍含 key）
          console.log(renderChangeIdentityLine(change, adoptTitle))
          if (_adoptOrig) console.log(shortTitleDistillWarnLine(_adoptOrig, adoptTitle))
          if (!isValidChangeTitle(adoptTitle)) console.log(shortTitleRangeWarnLine(adoptTitle))
        } catch { /* adopt 标题 best-effort */ }
        const materials = materialPaths(specBase, change, changeDir)
        const artifacts = changeArtifactPaths(changeDir)
        const prototypePaths = artifacts.filter((p) => /\.html$/i.test(p))
        // 知识注入（2026-09-25-thin-fr-inject-parity）：adopt 路径域路由走 design.md 交付清单
        let digestLines = []
        try { digestLines = (await flowKnowledgeDigest({ specBase, change, changeDir, input: null })).lines } catch { /* 注入 best-effort */ }
        // 运行时能力事实（2026-12-14-runtime-capability-facts FR-03）：独立采集，知识异常不吞事实
        const adoptCapFacts = await collectFlowCapabilityFacts({ cwd, specBase })
        console.log([
          `🧲 头脑风暴产物已收编进${micro ? ' micro 极简' : '轻量'}跑道: ${change}（adopted_from=${_isMasterSkeleton ? 'master-skeleton' : 'brainstorm'}${micro ? '，mode=micro，四件套保留不删不覆盖' : ''}，baseline=${baseline ? baseline.slice(0, 10) : '（无 git 历史）'}）`,
          // 极速指引行（2026-10-14-thin-turbo-mode FR-01）：--turbo 在场才输出，缺省路径逐字不变
          ...(turbo ? [`⚡ 极速模式（用户显式触发）：只产 spec+代码，收口自动跳过实测与重仪式门（必留面照常）；本次收口不含测试客观核验`] : []),
          `══════════════════════════════════════`,
          ...adoptCapFacts.lines,
          ...(await flowBoundarySelfCheckLines({ changeDir, cwd, specBase })),
          `📖 必读（头脑风暴产出——方案的承诺锚，先读完再动手）：`,
          ...artifacts.map((p) => `   - ${p}`),
          prototypePaths.length > 0
            ? `🖼️ 原型在场（${prototypePaths.length} 个 HTML）：实现前必看，界面/交互/流程按原型对齐；有出入以 design.md 承诺为准并在回复中说明。`
            : null,
          ...(micro ? [
            `【你要做的】micro 三步收口（无 spec 断点/无三断点/无独立评审——四件套保留不删不覆盖，按 micro 语义收口；验证通过自动翻格，task tick 对 micro 拒绝）：`,
            `   ① 改代码（含必要测试）——正式验证由第 ③ 步 flow done 执行一次；开发期自测跑最小相关测试即可，不必预跑同款命令；`,
            `   ② 提交交付（显式 pathspec，消息尾缀带 (${change})）——未声明范围时收口拦 dirty 缺口；`,
            `   ③ 收口：sillyspec flow done --change ${change} --verify "<实际验证命令>"（--verify 可多次；或 --check <local.yaml checks 项名>）`,
            `      · 规格审批：无需（Micro 免审批，直接实施）`,
            `      · 交付范围可在收口时补充：--scope "路径,路径"（声明后范围外 dirty 自动 advisory 免签收）`,
            `⚠️ 交付纪律（按仓形态）：worktree 内未提交交付自动并入、无需提交；共享主仓三选一（--accept-dirty-gap / --freeze-dirty / 显式 pathspec 提交）；.sillyspec gitignore 仓的勾选证据走侧车（勿 git add 被忽略路径）。`,
          ] : [
            `【你要做的】① spec 阶段先定稿任务面：把 tasks.md 改写为工作分解（每行=可独立完成并当场验证的一步：做什么+怎么验证；全 \`- [ ]\`——代码开动前工作队列先存在）；`,
            `🛑 断点①（机器门）：spec 面（任务面+验证方式槽）定稿后用 AskUserQuestion 把摘要与选项（批准开始实现/需要调整/否决）呈现给用户，不要用纯文字提问等回复 → 用户批准后 flow approve --change ${change}（或用户显式 --autopilot）——批准后才动码。${_isMasterSkeleton ? '纯骨架不豁免：design 四/五节须补齐，批准门照常。' : 'design 四节槽收编豁免（以 brainstorm design 为准）。'}`,
            `② 执行走任务循环：对 tasks.md 每个 pending 行——展示「Working on task N/M: <任务>」→ 做 → 测试绿后当场勾一格（\`- [ ]\`→\`- [x]\`：sillyspec task tick --change ${change} --task task-NN 或直接 Edit）→ 下一行；全勾后 flow done（收口硬门拒单拍多格勾选）。design/decisions 是本变更的承诺锚（flow done 豁免 design 四节槽，以其为准）。`,
            `requirements 验证方式槽（收编追加）每条 FR 至少一行作答（低风险可统一写一行 \`统一：<验证方式>\`）；写码前作答（动码前，与任务面定稿同批）。`,
            `✅ 任务面归你（工作分解契约）：tasks.md 是你的工作队列（机器种子可增删改，保持 \`- [ ] task-NN:\` 行形态）——CLI 以 checkbox 为进度状态机（task tick/flow status 实时读它），TodoWrite 类工具不替代；`,
            `   勾选是收口证据面（逐格核提交 token/review.json）：做一件 → 勾一格（task tick 即时回显进度与下一任务）→ 继续下一条，勿攒一把勾；勾选修改与任务交付同一提交入库（pathspec 带上本变更 tasks.md——task tick 回显给现成命令）；`,
            `   任务拟法：收口/推送/发布类动作不单列 task（协议自身承担，成功标准照写 requirements）；确需单列的，勾选前先有消息预埋 task-NN token 的交付提交（回执类证据写进提交消息）。`,
            `   flow status --change ${change} 为自愿查看/恢复面（非协议必需，D-007 中间零必需交互；恢复时给下一任务指针与进度）。`,
            `⚠️ 交付纪律（按仓形态）：worktree 内未提交交付自动并入、无需提交；共享主仓三选一（--accept-dirty-gap / --freeze-dirty / 显式 pathspec 提交）；.sillyspec gitignore 仓的 tasks.md 勾选证据走侧车（勿 git add 被忽略路径）。`,
            ``,
            `【协议调用 2/2（干完后）】sillyspec flow done --change ${change}`,
          ]),
          ``,
          `材料路径清单（按需 Read）：`,
          ...materials.map((p) => `  - ${p}`),
          ``,
          ...digestLines,
          ...(prototypePaths.length > 0 ? [
            `变更原型（头脑风暴产出，UI 实现前必看——中部 🖼️ 行的绝对尾部重列，防长输出截断丢指针）：`,
            ...prototypePaths.map((p) => `  - ${p}`),
          ] : []),
        ].filter(Boolean).join('\n'))
        try { await triggerSync(cwd, change) } catch { /* 同步绝不阻断协议面 */ }
        return { adopted: true, change, baseline }
      }
      // 平台 writer 预建空目录放行（平台参数面）：平台派发先建目录后 spawn——空目录=全新 thin
      // 起点而非 legacy 记账证据；非空且无头脑风暴产物才是真 legacy 拒收面
      let dirEmpty = false
      try { dirEmpty = readdirSync(changeDir).length === 0 } catch { dirEmpty = false }
      if (dirEmpty) {
        console.log('ℹ️ 预建空变更目录放行（平台 writer 形态）：按全新轻量跑道 start 处理')
        proceedFreshEmptyDir = true
      } else {
        console.error(`❌ change 目录已存在但无 ${FLOW_STATE_FILE}（legacy 记账的既有变更）——混跑回退：走 run <stage> 续跑，勿用 flow`)
        process.exit(2)
      }
    }
    if (!proceedFreshEmptyDir) {
    // 幂等补起草（2026-09-25-thin-dogfood-fixes 修复①）：draft 谱系是 start 时点快照，工具
    // 升级新增工件后重入补缺（已存在不碰、ledger 合并）——恢复简报前执行，简报读到补齐后的盘面。
    try {
      const { redraftMissingArtifacts } = await import('./flow-draft.js')
      const r = redraftMissingArtifacts({ changeDir, change, input, runtimeRoot })
      if (r.drafted.length > 0) {
        console.log(`📌 重入补生成缺失机器稿 ${r.drafted.length} 件：${r.drafted.join('、')}（工具升级晚于 start 的在途变更补件；已存在文件未动）`)
      }
    } catch (e) { console.warn(`⚠️ 补起草失败（不阻断恢复简报）: ${(e && e.message) || e}`) }
    // route-hindsight 首版快照（resume 补件后，首写者胜）：旧版本起步的在途变更此处首次取到
    // 快照（偏晚=少计早期改写，方向保守不误标）；恢复简报渲染零变化（快照静默落盘）。
    try {
      const { snapshotBaseline, baselineSha256 } = await import('./route-hindsight.js')
      snapshotBaseline({ specBase, change, changeDir })
      const _bsha2 = baselineSha256({ specBase, change })
      if (_bsha2 && !(readFlowState(changeDir) || {}).baseline_sha256) writeFlowState(changeDir, { baseline_sha256: _bsha2 }) // 锚定首写者胜——resume 重入不刷新（审查 P1：重锚洗白篡改）
    } catch { /* 快照 best-effort */ }
    // 声明通道 resume 生效（fr-governance-sweep 评审 P3 清偿）：--review/--no-review 对在途
    // 变更重入 start 时落盘 review_force——与新变更/adopt 两路口径一致（此前 resume 只打简报
    // 即 return，flag 静默失效）。幂等：未带 flag（null）不覆盖既有声明。
    if (reviewForce !== null) {
      writeFlowState(changeDir, { review_force: reviewForce })
      console.log(`⚖️ 已更新评审声明通道：review_force=${reviewForce}（resume 落盘）`)
    }
    // autopilot resume 声明（2026-10-04-thin-docs-v2）：重入带 --autopilot 补记豁免
    if (autopilot && !(readFlowState(changeDir) || {}).autopilot) {
      writeFlowState(changeDir, { autopilot: true })
      console.log(`🤖 已声明 autopilot：spec 断点人审豁免（用户显式声明留痕）`)
    }
    // 2026-12-24-micro-agent-experience：resume 带 --verify/--check 落盘（原静默丢弃——AI 跑
    // flow start --verify 恢复原变更必然空转，被迫读源码找 done 用法）。仅 micro 变更写
    // micro_anchor.checks（named 解析 + ad-hoc 续号，按 name/command 去重合并），anchor 变化
    // 同步重锚 spec_baseline（spec_approved 保留——交付面声明补充，需求面未动，同 done --scope
    // 裁决口径）；非 micro 变更回显去向（验证项是 done 时临时参数，不入声明面）。
    const _resumeVerify = (Array.isArray(verifyCmds) ? verifyCmds : []).filter((s) => typeof s === 'string' && s.trim())
    const _resumeChecks = (Array.isArray(checks) ? checks : []).filter((n) => typeof n === 'string' && n.trim())
    // D-026@v1 官方验证纠错路径（task-36）：--replace-verify 整体替换 ad-hoc 验证项（验证命令写错时的留痕修正）——
    // named 项目强制检查（local.yaml checks）不可删除（保留既有 named 并允许本次 --check 追加 named）；
    // 替换与追加同走基线完整性守卫（不得洗白漂移）。仅 micro 重入态支持（立项态 --verify 直接入 anchor）。
    const _rvActive = replaceVerify && st.mode === 'micro' && _resumeVerify.length > 0
    if (_resumeVerify.length > 0 || _resumeChecks.length > 0) {
      if (st.mode === 'micro') {
        try {
          const curAnchor = { ...((readFlowState(changeDir) || {}).micro_anchor || {}) }
          const prevChecks = Array.isArray(curAnchor.checks) ? curAnchor.checks : []
          const _chkCfgR = readChecksConfigFromLocal(specBase, cwd)
          const nextChecks = []
          const _added = []
          let replacedCount = 0
          if (_rvActive) {
            // 替换语义：named 全保留（既有+本次新增 named），ad-hoc 整体替换为本次 --verify
            const keptNamed = [...prevChecks.filter((c) => c && c.source === 'named')]
            replacedCount = prevChecks.filter((c) => c && c.source === 'ad-hoc').length
            for (const name of _resumeChecks) {
              if (keptNamed.some((c) => c.name === name)) continue
              const cfg = _chkCfgR[name]
              const cmd = typeof cfg === 'string' ? cfg : (cfg && typeof cfg.command === 'string' ? cfg.command : '')
              keptNamed.push({ name: String(name), source: 'named', command: cmd })
              _added.push(`--check ${name}${cmd ? '' : '（未解析到命令——done 时将阻断，请核对 local.yaml checks）'}`)
            }
            nextChecks.push(...keptNamed, ..._resumeVerify.map((cmd, i) => ({ name: `ad-hoc-${i + 1}`, source: 'ad-hoc', command: String(cmd) })))
          } else {
            nextChecks.push(...prevChecks)
            for (const name of _resumeChecks) {
              if (prevChecks.some((c) => c && c.source === 'named' && c.name === name)) continue
              const cfg = _chkCfgR[name]
              const cmd = typeof cfg === 'string' ? cfg : (cfg && typeof cfg.command === 'string' ? cfg.command : '')
              nextChecks.push({ name: String(name), source: 'named', command: cmd })
              _added.push(`--check ${name}${cmd ? '' : '（未解析到命令——done 时将阻断，请核对 local.yaml checks）'}`)
            }
            const _adhocBase = prevChecks.filter((c) => c && c.source === 'ad-hoc').length
            let _adhocI = 0
            for (const cmd of _resumeVerify) {
              if (prevChecks.some((c) => c && c.source === 'ad-hoc' && c.command === cmd)) continue
              _adhocI++
              nextChecks.push({ name: `ad-hoc-${_adhocBase + _adhocI}`, source: 'ad-hoc', command: String(cmd) })
              _added.push(`--verify "${cmd}"`)
            }
          }
          const _changed = _rvActive || _added.length > 0
          if (_changed) {
            // 2026-12-24-micro-baseline-supplement-guard FR-01/FR-02：写入前先验旧基线完整性——
            // resume 通道与 done --scope 同源守卫（P0 实测：重入 --verify 曾重锚洗白漂移后 done 归档）
            const _gResume = await assertMicroBaselineIntactOrDie({ changeDir, st: readFlowState(changeDir) || st })
            if (!_gResume.ok) {
              writeFlowState(changeDir, { spec_approved: false, spec_baseline_drift: true })
              // 独立复核返修：resume 通道补缓存隔离（与 done 侧两通道动作一致——防重批后复用漂移期旧结果）
              try { invalidateSpecDependentResults(changeDir, 'micro 基线漂移（resume 补充前置守卫）', { clearRiskState: false }) } catch { /* best-effort */ }
              console.error(`❌ micro ${_gResume.reason}——已清空 spec_approved；${_rvActive ? '替换' : '补充'}验证项不得洗白漂移，零写入——运行 sillyspec flow start --change ${change} 重锚基线后重跑（Micro 免审批）`)
              process.exit(1)
            }
            const microAnchorNext = { ...curAnchor, checks: nextChecks }
            const { buildMicroSpecBaseline } = await import('./flow-micro.js')
            // tasksMd 复用守卫已读值（TOCTOU 返修：守卫判定与重锚输入同源）
            const _tasksNow = _gResume.tasksMd || ''
            writeFlowState(changeDir, {
              micro_anchor: microAnchorNext,
              spec_baseline: buildMicroSpecBaseline({ tasksMd: _tasksNow, microAnchor: microAnchorNext, by: process.env.SILLYSPEC_SESSION_ID || 'flow', source: 'resume' }),
            })
            console.log(_rvActive
              ? `✅ 已替换 ad-hoc 验证项（作废 ${replacedCount} 项 → 新 ${_resumeVerify.length} 项；named 项目强制检查保留 ${nextChecks.filter((c) => c.source === 'named').length} 项）——旧验证证据随基线重锚失效，flow done 将重新实测：${_resumeVerify.join('；')}`
              : `✅ 恢复简报已补验证项（micro_anchor.checks 新增 ${_added.length} 项）：${_added.join('、')}——flow done 时自动进统一验证计划，无需重新立项`)
          } else {
            console.log('ℹ️ --verify/--check 与既有声明一致（零新增）——flow done 时照常执行')
          }
        } catch (e) { console.warn(`⚠️ 验证项补写失败（不阻断恢复简报）: ${(e && e.message) || e}`) }
      } else {
        console.log('ℹ️ 非 micro 变更的 --verify/--check 不入声明面——收口时带：sillyspec flow done --change <名> --verify "<命令>"（可多次）/ --check <名>')
      }
    }
    // 变更标题补写（2026-09-29 title=中文概括；2026-10-16-short-change-title 提炼 ≤30；
    // 2026-12-30 FR-02 长度降建议）——存量在途变更 title 空/缺失时的回填通道：
    // 显式 --title 恒生效（重入改标题；归一化 + 超长提炼展示标题 + ⚠️，不再 exit 2）；
    // 提炼补写仅当库内 title 为空才写（首写者胜），超短/超长仅 ⚠️。
    try {
      const { deriveShortChangeTitleEx, isValidChangeTitle, shortTitleRangeWarnLine, normalizeChangeTitle, distillShortTitleEx, shortTitleDistillWarnLine, SHORT_TITLE_HARDCUT_HINT } = await import('./quicklog.js')
      let _flagTitle = null
      let _flagOrig = null
      if (titleFlag) {
        const _norm = normalizeChangeTitle(titleFlag)
        if (_norm) {
          const _d = [..._norm].length > 30 ? distillShortTitleEx(_norm) : { title: _norm, hardCut: false }
          _flagTitle = _d.title
          if (_flagTitle !== _norm) _flagOrig = _norm
        }
      }
      const _row = pm._ensureDB(cwd).getDb().prepare('SELECT title FROM changes WHERE name = ?').get(change)
      const _cur = _row ? (_row.title || '') : ''
      const _derived = _flagTitle ? { title: _flagTitle, hardCut: false } : deriveShortChangeTitleEx(input)
      if (_derived && _derived.title && (_flagTitle || !_cur)) {
        pm.updateChangeMeta(cwd, change, { title: _derived.title })
        console.log(`🏷️ 变更标题${_flagTitle ? '已更新' : '已补写'}：${_derived.title}（面板显示用；建议 10-30 字、~20 字；重入 --title 可改）`)
        if (_flagOrig) console.log(shortTitleDistillWarnLine(_flagOrig, _derived.title))
        if (_derived.hardCut) console.log(SHORT_TITLE_HARDCUT_HINT)
        if (!isValidChangeTitle(_derived.title) && !_derived.hardCut) console.log(shortTitleRangeWarnLine(_derived.title))
      }
    } catch { /* 标题补写 best-effort */ }
    // 知识注入（2026-09-25-thin-fr-inject-parity）：resume 路径域路由走基线以来文件面——
    // changedFilesSinceBaseline（fr-rot-precision 评审 P2：含未提交工作树/untracked、剔 .sillyspec，
    // 与收口口径同源；裸 git diff 双提交区间会漏干活期未提交文件）；best-effort 不阻断恢复简报。
    let resumeDigest = { lines: [], summary: null }
    try {
      // 重入注入回填（2026-10-05-flow-tail-polish）：input:null 会把注入降级为「语料未命中」，
      // 首次 start 给的抽查确认指引断点恢复后丢失——flow-state.input 优先，proposal 动机
      // 「任务原话转写：」剥前缀回退（存量 change 无 input 字段走此路；「（未提供 --input）」占位视为空）。
      let resumeInput = typeof st.input === 'string' && st.input.trim() ? st.input : null
      if (!resumeInput) {
        try {
          const pText = readFileSync(join(changeDir, 'proposal.md'), 'utf8')
          const m = /任务原话转写：([^\n]+)/.exec(pText)
          if (m && !m[1].includes('（未提供 --input）')) resumeInput = m[1].trim()
        } catch { /* proposal 回退 best-effort */ }
      }
      // 路由面 = 过滤后的基线以来文件面 ∪ input 路径语料路由面（resume-domain-flip 修复：
      // 未跟踪遗留先于变更存在 → 时间过滤剔除；并集保证重入知识面 ⊇ fresh——重入早于干活时
      // 文件面只剩他侧垃圾，input 面是唯一真实依据）。出生时刻读进度库 changes.created_at
      // （best-effort：无 DB/无行/解析失败不过滤，行为同现状）。
      let birthTs = null
      try {
        const row = pm._ensureDB(cwd).getDb().prepare('SELECT created_at FROM changes WHERE name = ?').get(change)
        if (row && row.created_at) {
          const t = Date.parse(row.created_at)
          if (Number.isFinite(t)) birthTs = t
        }
      } catch { /* 出生时刻 best-effort */ }
      const diffFace = changedFilesSinceBaseline(cwd, st.baseline_commit)
      const inputFace = resumeInput ? (await extractRoutingInputPaths(cwd, specBase, resumeInput)) : []
      resumeDigest = await flowKnowledgeDigest({
        specBase, change, changeDir, input: resumeInput,
        filesOverride: [...new Set([...filterPreChangeUntracked(cwd, diffFace, birthTs), ...inputFace])],
      })
    } catch { /* 注入 best-effort */ }
    // 2026-12-29 D-017@v1：Micro 免审批恢复——缺 baseline / 漂移时 flow start 重入显式重锚
    //（不要求 flow approve；验证证据按五条件复核）。
    if (st.mode === 'micro' && !st.escalated_from_micro) {
      try {
        const { buildMicroSpecBaseline } = await import('./flow-micro.js')
        const _tasksPath = join(changeDir, 'tasks.md')
        if (existsSync(_tasksPath)) {
          const _tasksMd = readFileSync(_tasksPath, 'utf8')
          const _expected = buildMicroSpecBaseline({ tasksMd: _tasksMd, microAnchor: st.micro_anchor || {}, by: process.env.SILLYSPEC_SESSION_ID || 'flow', source: 'resume-reanchor' })
          const _cur = st.spec_baseline
          if (!_cur || _cur.tasks_head_sha256 !== _expected.tasks_head_sha256 || _cur.anchor_sha256 !== _expected.anchor_sha256) {
            writeFlowState(changeDir, { spec_baseline: _expected, spec_baseline_drift: false })
            st.spec_baseline = _expected
            st.spec_baseline_drift = false
            console.log('🔁 Micro spec_baseline 已按当前 tasks.md/micro_anchor 重锚（免审批恢复路径；既有验证证据将按五条件复核）')
          }
        }
      } catch (e) { console.warn(`⚠️ Micro 基线重锚失败（不阻断恢复简报）: ${(e && e.message) || e}`) }
    }
    // 恢复简报标题（2026-10-06-resume-title）：getChangeTitle 单源只读（与 flow status 同族），
    // best-effort——读取失败按无标题渲染（与现状输出一致）
    let resumeTitle = null
    try {
      resumeTitle = new ProgressManager({ specDir: specBase }).getChangeTitle(cwd, change)
    } catch { /* 标题 best-effort */ }
    // 运行时能力事实（A 包 FR-03）：恢复当次只读重读，绝不改动 cross_baselines 或 flow-state
    const resumeCapFacts = await collectFlowCapabilityFacts({ cwd, specBase })
    printRecoveryBriefing({ cwd, specBase, change, changeDir, runtimeRoot, st, digestLines: resumeDigest.lines, title: resumeTitle, factsLines: [...resumeCapFacts.lines, ...(await flowBoundarySelfCheckLines({ changeDir, cwd, specBase }))] })
    return { recovery: true }
    }
  }

  // 全新路径前置检查聚合（2026-12-30-init-and-spec-experience-p1-3 FR-03）：需求清晰度门
  // （2026-09-25-thin-brainstorm-prestage）/ 预段选道同意门（2026-10-14-prestage-consent-gate）/
  // 归档同名守卫（Wave 7 P1-1）一次收集全列——任何阻断在任何写入与标记消费之前 exit 2。
  // 预段同意门豁免面不变：resume/adopt 上方早退；平台 writer 预建空目录跳过；
  // --no-prestage 的标记消费延后到全部阻断清零之后（失败不再丢标记）。
  let _prestageMark = null
  if (!proceedFreshEmptyDir) {
    try {
      // 2026-12-29-minimum-sufficient-routing task-03（D-003@v2）：仅 brainstorm 类标记走同意门；
      // 纯 micro 类标记（thin-but-micro-shaped）不阻断——走一次性提醒通道（consumeRoutingHindsightReminder）。
      const { readHindsightMark, hindsightMarkHasBrainstormReason } = await import('./route-hindsight.js')
      const _pm = readHindsightMark({ specBase })
      _prestageMark = _pm && hindsightMarkHasBrainstormReason(_pm) ? _pm : null
    } catch { /* 标记读取 fail-open */ }
  }
  let _criteriaCount = 0
  if (input) {
    try {
      const { extractSuccessCriteria } = await import('./flow-draft.js')
      _criteriaCount = extractSuccessCriteria(input).length
    } catch { _criteriaCount = 0 }
  }
  {
    const _fresh = collectFlowStartBlockers({
      fresh: {
        input, micro, criteriaCount: _criteriaCount,
        prestageMark: _prestageMark, prestageAck, proceedFreshEmptyDir,
        archiveNameTaken: existsSync(join(changesDir, 'archive', change)),
        change,
      },
    })
    const _allBlockers = [..._baseBlockers, ..._fresh.blockers]
    if (_allBlockers.length > 0) {
      for (const l of formatFlowStartBlockers(_allBlockers)) console.error(l)
      process.exit(2)
    }
  }
  if (_prestageMark && prestageAck) {
    try {
      const { clearHindsightMark } = await import('./route-hindsight.js')
      clearHindsightMark({ specBase })
      console.log(`🕰️ 预段同意门：已按 --no-prestage 声明放行（本次需求已含决策，留痕 flow-state.prestage_ack；上个标记「${_prestageMark.change}」已消费）`)
    } catch { /* 标记消费 best-effort：失败不阻断（下次 start 再声明一次） */ }
  }

  // 升厚预判已删除（2026-09-25-thin-precheck-removal）：技术面关键词（数据库/迁移等）测错轴——
  // R16 实证碰迁移的变更轻量变更带评审最优收口，预判反诱发误升厚（臂 A 129M）与误报打断。选道只留
  // 形态信号：清晰度门管「需求说不清楚」（预段收编），升厚只留用户决策（--upgrade-thick 同意门）
  // 与运行时证据（实测失败升档/edit_ratio/评审——风险面在收口时点按承诺词/diff 原语/盲维判定）。

  // 变更标题解析（2026-10-16-title-range-gate 曾以 10-30 硬区间拒启；2026-12-30 FR-02 降为建议）：
  // --title 显式 > --input 首行提炼 > 变更名兜底；长度不再阻断（超长提炼展示标题、过短/回退仅 ⚠️）。
  let _st = null
  try {
    const _q = await import('./quicklog.js')
    _st = _q.resolveStartTitle({ titleFlag, input, change, enforce: !proceedFreshEmptyDir })
  } catch { /* quicklog 不可用（实践不可达）：降级保持旧行为兜底 */ _st = { title: titleFlag || change, ok: true, kind: titleFlag ? 'flag' : 'fallback', hardCut: false, originalTitle: null, warn: false } }
  const changeTitle = _st.title
  // micro 结构化声明权威锚（2026-12-21-micro-spec-core D-001@v1）：title / input / criteria /
  // scope（--scope 逗号条 + --input 路径 token 同口径并入）/ approach / risk / checks（named + ad-hoc）。
  let microAnchor = null
  if (micro) {
    let _criteria = []
    try {
      const { extractSuccessCriteria } = await import('./flow-draft.js')
      _criteria = extractSuccessCriteria(input) || []
    } catch { _criteria = [] }
    const _scopeRaw = typeof scope === 'string' ? scope.split(',').map((s) => s.trim()).filter(Boolean) : (Array.isArray(scope) ? scope : [])
    // 2026-12-29-minimum-sufficient-routing D-015@v1：显式 --scope 与 --input 自动候选分离——
    // 自动候选仅保留当前工作树真实存在的路径（executed/skipped/failed、react/display-name、
    // MarkdownText/pre 等技术术语/枚举样文本不再污染 scope）；显式声明原样保留。
    const _autoScope = extractInputPaths(input).filter((p) => {
      try { return existsSync(join(cwd, p)) } catch { return false }
    })
    const _scope = [...new Set([..._scopeRaw, ..._autoScope])]
    const _chkCfg = readChecksConfigFromLocal(specBase, cwd)
    const _namedChecks = (Array.isArray(checks) ? checks : []).filter(Boolean).map((name) => {
      const cfg = _chkCfg[name]
      const cmd = typeof cfg === 'string' ? cfg : (cfg && typeof cfg.command === 'string' ? cfg.command : '')
      return { name: String(name), source: 'named', command: cmd }
    })
    const _adHocChecks = (Array.isArray(verifyCmds) ? verifyCmds : []).filter(Boolean).map((cmd, i) => ({ name: `ad-hoc-${i + 1}`, source: 'ad-hoc', command: String(cmd) }))
    microAnchor = {
      title: changeTitle,
      input: typeof input === 'string' ? input : '',
      criteria: _criteria,
      scope: _scope,
      approach: typeof approach === 'string' ? approach : '',
      risk: typeof risk === 'string' ? risk : '',
      checks: [..._namedChecks, ..._adHocChecks],
    }
  }
  rejectDeletedChangeReuse(pm, cwd, change)
  pm.initChange(cwd, change, { title: changeTitle })
  console.log(`🏷️ 变更标题：${changeTitle}（面板显示用；建议 10-30 字、~20 字；重入 flow start --title 可改）`)
  try {
    const { isValidChangeTitle, shortTitleRangeWarnLine, shortTitleDistillWarnLine, SHORT_TITLE_HARDCUT_HINT } = await import('./quicklog.js')
    if (_st.originalTitle) console.log(shortTitleDistillWarnLine(_st.originalTitle, changeTitle))
    if (_st.hardCut) console.log(SHORT_TITLE_HARDCUT_HINT)
    if (!isValidChangeTitle(changeTitle) && !_st.hardCut) console.log(shortTitleRangeWarnLine(changeTitle))
  } catch { /* 提示行 best-effort */ }
  try {
    const { resolveSessionIdentity } = await import('./progress.js')
    const { session } = resolveSessionIdentity({ flagSession: null, cwd })
    pm.claimChangeOwner(cwd, change, session)
  } catch { /* claim 失败不阻断启动（fail-open，同 runCommand 接线） */ }

  // watcher 拉起（D-001：change 启动即观测——flow start 走 index.js 分发不经 runCommand，
  // 需在此独立接线；语义同 command.js 侧：无条件 spawn+单飞锁合并+best-effort 不阻断，
  // 未连接平台也 spawn（本地 jsonl 是事件唯一真相源）；SILLYSPEC_WATCHER=0 逃生阀）。
  try {
    const { spawnWatcher } = await import('./watcher.js')
    const r = await spawnWatcher(cwd, change, { specBase })
    if (r.status === 'spawned') console.log(`🔄 [watcher] 观测旁路已拉起：事件流 .sillyspec/.runtime/state/watcher-events-${change}.jsonl（恒带 provisional:true）`)
  } catch { /* 观测旁路 best-effort，绝不阻断协议面 */ }

  const head = gitQuiet(cwd, ['rev-parse', 'HEAD'])
  const baseline = typeof head === 'string' && head.trim() ? head.trim() : null
  writeFlowState(changeDir, {
    tier: thick ? 'thick' : 'thin',
    // born_face=工件面出身（R7 切片四修正：失败升厚改 tier 只升仪式不回溯出身——轻量面出身归档
    // 恒走 skipPlanCheck，防「升厚后无 plan.md 归档死锁」；厚面出身（--thick 起步）才要 plan.md）
    born_face: thick ? 'thick' : 'thin',
    with_tasks: Boolean(withTasks),
    review_force: reviewForce,
    // input 原文留存（2026-10-05-flow-tail-polish）：重入 start 知识注入回填的优先源
    // （增量字段——读侧缺省容错，存量 change 走 proposal 转写回退）
    input: typeof input === 'string' ? input : null,
    // autopilot（2026-10-04-thin-docs-v2 FR-06）：用户显式声明跳过 spec 断点人审（--autopilot）；
    // 缺省 false——flow done 要求 flow approve 批准证据（spec 断点机器化，护栏#2：零 prompt 劝说）
    autopilot: Boolean(autopilot),
    // 预段同意门声明留痕（2026-10-14-prestage-consent-gate）：hindsight 标记在场时全新 start
    // 以 --no-prestage 显式声明「本次需求已含决策」放行——审计面可区分「确认过」与「没被问过」
    prestage_ack: Boolean(prestageAck),
    // 极速模式留痕（2026-10-14-thin-turbo-mode D-005）：--turbo 用户显式触发声明性落盘；
    // flow done 读态以 turbo && tier!=='thick' 判定（D-007 升厚即失效）
    ...(turbo ? { turbo: true, turbo_since: new Date().toISOString() } : {}),
    baseline_commit: baseline,
    doc_protocol: effectiveDocProtocol,
    ...(micro ? { mode: 'micro', micro_anchor: microAnchor } : {}),
    ...(_routingRecord ? { routing: _routingRecord } : {}),
    substeps: {},
  })

  // 跨仓基线锚（2026-10-13-cross-repo-baseline-anchor）：thin 手工交付的跨仓对账此前无锚
  // （B 档 HEAD~1 单笔窗口，多提交交付漏文件+交错时序抓错面——fire-ledger 两笔交付实证）。
  // start 时点记各注册仓 HEAD（cross_baselines），收口窗口=基线..工作树（与主仓 baseline_commit
  // 同构）。首写者胜（对齐 baseline_sha256 模式：重入不刷新，防跨仓已有并行提交后重锚漂移窗口）。
  // 纯读 fail-soft：注册不可达/非 git 仓/rev-parse 失败 → 跳过该仓，绝不阻断 start。
  try {
    if (!(readFlowState(changeDir) || {}).cross_baselines) {
      const _yamlText = readFlowLocalYamlText(specBase, cwd)
      if (_yamlText) {
        const { parseRepoRegistry } = await import('./stages/plan-postcheck.js')
        const { isAbsolute: _isAbs, resolve: _res } = await import('node:path')
        const _repos = parseRepoRegistry(_yamlText)
        const _bl = {}
        for (const [k, rawPath] of _repos || []) {
          const rp = _isAbs(rawPath) ? rawPath : _res(cwd, rawPath)
          if (!rp || !existsSync(rp)) continue
          const sha = gitQuiet(rp, ['rev-parse', 'HEAD'], { timeout: 10_000 })
          const s = sha === null ? '' : String(sha).trim()
          if (/^[0-9a-f]{7,40}$/i.test(s)) _bl[k] = s
        }
        if (Object.keys(_bl).length > 0) {
          writeFlowState(changeDir, { cross_baselines: _bl })
          console.log(`🌐 跨仓基线锚：${Object.keys(_bl).length} 个注册仓 HEAD 已记入 flow-state（cross_baselines 首写者胜）——收口跨仓对账窗口=基线..工作树`)
        }
      }
    }
  } catch { /* 跨仓基线锚 best-effort：失败不阻断 start（收口回退既有档位） */ }

  // 全件机器起草（R7 切片三 / FR-07：工件回填轮=0——治理工件 CLI 写，agent 只裁例外）。
  // 任务卡分岔（用户裁定#3）：默认 thin+直写零任务卡；--thick/--with-tasks 才生成任务卡。
  let drafted = []
  if (micro) {
    try {
      const { draftMicroTasks, writeMicroDraftLedger, buildMicroSpecBaseline } = await import('./flow-micro.js')
      const tasksMd = draftMicroTasks({ change, anchor: microAnchor })
      writeAtomicSync(join(changeDir, 'tasks.md'), tasksMd)
      writeMicroDraftLedger({ runtimeRoot, change, anchor: microAnchor })
      drafted = ['tasks.md']
      const _by = process.env.SILLYSPEC_SESSION_ID || 'flow'
      const _baselineObj = buildMicroSpecBaseline({ tasksMd, microAnchor, by: _by, source: 'start' })
      writeFlowState(changeDir, { spec_baseline: _baselineObj })
    } catch (e) {
      console.warn(`⚠️ micro 起草失败（best-effort）: ${(e && e.message) || e}`)
    }
  } else {
    try {
      const { draftAll } = await import('./flow-draft.js')
      const r = draftAll({ changeDir, change, input, withTasks: thick || withTasks, runtimeRoot, protocol: effectiveDocProtocol })
      drafted = r.written
    } catch (e) {
      console.warn(`⚠️ 机器起草失败（轻量工件面降级为 flow done 默认验收；best-effort 不阻断）: ${(e && e.message) || e}`)
    }
  }

  // route-hindsight 首版快照（FR-02 后门，2026-09-28-unclear-req-to-brainstorm）：机器稿起草
  // 时点锚定 design/tasks 首版副本（首写者胜幂等；R-04——取晚会让改写比恒 0 闭环失效）。
  // 快照缺失=指标零信号（不误标），best-effort 不阻断 start。
  try {
    const { snapshotBaseline, baselineSha256 } = await import('./route-hindsight.js')
    snapshotBaseline({ specBase, change, changeDir })
    const _bsha3 = baselineSha256({ specBase, change })
    if (_bsha3) writeFlowState(changeDir, { baseline_sha256: _bsha3 })
  } catch { /* 快照 best-effort */ }

  // route-hindsight 历史提示（FR-02 前门同屏注入）：上个轻量变更被标记「疑似该走预段未走」
  // 时点名（渲染在下方自检段上方）。无标记文件 → null 零注入（未升级/新装仓输出与现状一致）。
  let hindsightHint = null
  try {
    const { readHindsightHint } = await import('./route-hindsight.js')
    hindsightHint = readHindsightHint({ specBase })
  } catch { /* 提示读取 best-effort 不阻断 start */ }

  const materials = materialPaths(specBase, change, changeDir)
  // 绿地 bootstrap（greenfield-bootstrap，R17 实证：无模块图仓 FR 全落伪域/unmapped，知识复利
  // 从第一条断流）：模块图缺席且 --input 有路径语料 → 机器起草初始 _module-map.yaml 草案（按
  // 目录段聚合 modules.<id>.paths；generator=flow-bootstrap-draft + status=draft 标识；不含
  // blast 段——判级对缺席有安全降级；不覆盖已有文件）。草案身份醒目提示，指路 scan 校准。
  try {
    const { discoverModuleIndex } = await import('./decision-distill.js')
    const knowledgeRoot = join(specBase, 'knowledge')
    if (discoverModuleIndex(knowledgeRoot) === null) {
      const bsPaths = extractInputPaths(input)
      if (bsPaths.length > 0) {
        const { draftModuleMap } = await import('./greenfield-bootstrap.js')
        const r = draftModuleMap({ cwd, specBase, paths: bsPaths })
        if (r.written) {
          console.log(`🗺️ [绿地草案] 模块图缺席——已起草初始 _module-map.yaml（${r.modules} 个模块：${r.moduleIds.join('、')}）→ ${r.path}`)
          console.log(`   草案身份（status: draft）：建议跑 sillyspec run scan 或 modules 校准后转正——不校准也可用，域路由按草案分流（不再全落 unmapped）`)
        }
      }
    }
  } catch (e) { console.warn(`⚠️ 绿地模块图草案起草失败（best-effort 不阻断 start）：${(e && e.message) || e}`) }
  // 知识注入（2026-09-25-thin-fr-inject-parity）：fresh 起点域路由用 --input 提取的路径样
  // token（best-effort）——brainstorm 的 {FR_INDEX_DIGEST}/{DECISION_HITS} 注入面对齐到轻量道。
  // 在场过滤（坑 module-map-list-leak）：散文斜杠词（git/DB/JSON）不参与路由。
  let digest = { lines: [], summary: { domains: [], frCount: 0, rejectedDecisions: 0, knowledgeEntries: 0 } }
  try {
    digest = await flowKnowledgeDigest({ specBase, change, changeDir, input, filesOverride: await extractRoutingInputPaths(cwd, specBase, input) })
  } catch { /* 注入 best-effort 不阻断 start */ }
  // 运行时能力事实（2026-12-14-runtime-capability-facts FR-03）：与 adopt/resume 共用同一只读读取器；
  // 独立于知识摘要（知识异常不吞事实）。下方跨仓清单写法提示的仓数与来源取同次事实，不再另读
  // specBase 冒充项目侧注册数（design §3）。
  const freshCapFacts = await collectFlowCapabilityFacts({ cwd, specBase })
  // 跨仓清单写法提示（2026-10-13-thin-empty-face-crosscheck；2026-12-14-runtime-capability-facts 对齐同源事实）：
  // 仅当项目侧已核验注册仓非空时输出段头写法提示（仅规范侧可见/异常键不计入项目侧已注册仓数）。
  const _verifiedRepoCount = freshCapFacts.summary.verifiedKeys.length
  const crossRepoHintLines = _verifiedRepoCount > 0 ? [
    `🌐 跨仓交付：清单跨仓文件另用段头「## <注册key> 仓变更」段内写仓根相对路径（或子段「### <注册key>」/条目前缀 cross-repo:<注册key>:）——key 以项目侧 .sillyspec/local.yaml repos 注册为准（本仓注册 ${_verifiedRepoCount} 个）；`,
    `   裸写「仓目录名/路径」前缀不触发跨仓对账与冻结（收口空面门将点名阻断）。`,
    ``,
  ] : []
  // FR 域预判（2026-10-13-batchtick-evidence-domain-hint）：--input 提及路径 × 模块图（discoverModuleIndex
  // 读 docs/<project>/modules/_module-map.yaml——与 distill 域路由同一匹配面）。第一次知道「路径未登记」
  // 不该是收口模块门（最贵时点）。纯提示不设门：input 路径可能不全，路由真相以实际交付文件为准；
  // 绿地无图/零路径 → 零新增输出（与模块门「绿地无图不拦」语义对齐）。fr-index.js 零编辑——
  // resolveTouchedDomains（内部即 pseudoDomainFromPaths+词典守卫）复用 distill 同一伪域回退链。
  let domainHintLines = []
  try {
    const _routingFace = await extractRoutingInputPaths(cwd, specBase, input)
    if (_routingFace.length > 0) {
      const { discoverModuleIndex } = await import('./decision-distill.js')
      const { matchedModuleIds, resolveTouchedDomains } = await import('./fr-index.js')
      const _knowledgeRoot = join(specBase, 'knowledge')
      const _moduleIndex = discoverModuleIndex(_knowledgeRoot)
      if (_moduleIndex && Object.keys(_moduleIndex).length > 0) {
        const _hitRows = []
        const _missFiles = []
        for (const f of _routingFace) {
          const ids = matchedModuleIds(_moduleIndex, f)
          if (ids.length > 0) _hitRows.push({ f, ids })
          else _missFiles.push(f)
        }
        if (_hitRows.length > 0 || _missFiles.length > 0) {
          const _lines = ['🗺️ FR 域预判（按 --input 提及路径；最终以收口实际交付文件路由为准）：']
          for (const r of _hitRows) _lines.push(`   ✓ ${r.f} → fr/${r.ids.join('、')}`)
          if (_missFiles.length > 0) {
            const _pseudo = (resolveTouchedDomains(changeDir, _moduleIndex, _missFiles, _knowledgeRoot)[0]) || 'unmapped'
            _lines.push(`   ⚠️ ${_missFiles.slice(0, 5).join('、')}${_missFiles.length > 5 ? ' 等' : ''} → 未命中知识模块图，FR 蒸馏将落域 ${_pseudo}（按 distill 同一伪域回退链预判——未吸附为 auto-<段>，词典吸附命中既有真域）`)
            _lines.push('   建议现在登记模块条目（docs/<project>/modules/_module-map.yaml 的 modules.<id>.paths 覆盖该目录）——登记后蒸馏自动落真域（收口模块门仍会兜底拦未登记目录）')
          }
          domainHintLines = _lines
        }
      }
    }
  } catch { /* 域预判 best-effort：图/路径读取失败零输出 */ }
  // 交付范围提示（task-05 / D-003@v1、D-010@v1）：复用 flow-draft extractSuccessCriteria 回显成功标准机械计数 +
  // 多目标/取舍出路指引（纯文本，不注入 Markup；fail-soft 零输出不阻断 start）
  let freshScopeLines = []
  try { const { draftScopeGuidanceLines } = await import('./flow-draft.js'); freshScopeLines = draftScopeGuidanceLines({ input: typeof input === 'string' ? input : null }) } catch { /* 指引 fail-soft */ }
  // 2026-12-31-test-policy-consistency-fixes：横幅不经 outputStep 占位符替换，当前 tdd 档位策略行
  // 直接嵌入（单一来源 tdd-policy.js；静态横幅不写死任何档位专属的测试先行规则）。
  const tddPolicyLine = renderTddPolicyLine(readTddMode(specBase))
  const lines = micro
    // 2026-12-24-micro-agent-experience FR-01：micro 专属精简输出——普通轻量道仪式指令
    // （spec 断点/design 五节红线/三断点纪律/task tick/评审定档）与 micro 机制冲突，整块不渲染
    ? renderMicroStartLines({
        change, changeTitle, scope: microAnchor?.scope || [],
        checks: microAnchor?.checks || [],
        capLines: freshCapFacts.lines, digestLines: digest.lines, specBase, cwd,
        boundaryLines: await flowBoundarySelfCheckLines({ changeDir, cwd, specBase }),
        reviewForce,
      })
    : [
    `🏃 flow start（${thick ? 'thick 厚档（--thick 显式声明，人声明不做启发式）' : 'thin 轻量跑道'}）: ${change}`,
    // 变更身份行（2026-11-15-change-key-visibility）：key+名称嵌行内 + 必须转述指令——
    // 用户痛点：创建变更后 agent 直接干活，用户不知道创建的变更名
    renderChangeIdentityLine(change, changeTitle),
    `══════════════════════════════════════`,
    // 极速指引行（2026-10-14-thin-turbo-mode FR-01；2026-10-14-turbo-guide-tier-copy 评审 P3
    // 清偿）：承诺文案随档位收窄——thick 起步时 done 读态 turbo 不生效（D-007），文案如实告知
    // 全量仪式，防「提示说 A 实现是 B」漂移（cli-copy-selfsufficient②）。缺省路径逐字不变。
    ...(turbo && !thick ? [`⚡ 极速模式（用户显式触发）：只产 spec+代码，收口自动跳过实测与重仪式门（必留面照常）；本次收口不含测试客观核验`]
      : turbo && thick ? [`⚡ 极速留痕已记（--turbo），但 --thick 厚档起步——收口走全量仪式，实测与仪式门照跑不跳过（升厚即失效）`] : []),
    ...(hindsightHint ? [hindsightHint, ''] : []),
    ...freshCapFacts.lines,
    ...(freshCapFacts.lines.length > 0 ? [''] : []),
    ...(await flowBoundarySelfCheckLines({ changeDir, cwd, specBase })),
    ...freshScopeLines,
    `🔎 选道自检——对本需求，你还有没有必须问用户才能动手的问题？`,
    `   有 → sillyspec run brainstorm --change ${change}（它就是结构化问询协议，产物随后 flow start 自动收编续跑）；`,
    `   无 → 继续轻量跑道。纯提示不阻断——不设声明 flag、不拦流程（选错了还有事后闭环指标兜底）。`,
    ``,
    `【协议调用 1/2（本次）】change 已建 + 基线锚定（baseline_commit=${baseline ? baseline.slice(0, 10) : '（无 git 历史）'}）${withTasks ? ' + 任务卡模式（--with-tasks：中间自愿用 task done，收尾仍 flow done）' : ''}`,
    // 2026-12-25-agent-efficiency-review-fix FR-04（D-006@v2）：九条硬规则全形态恒在（分栏单源 output-slim.js）
    `⚠️ 铁律（全形态恒在）：`,
    ...hardRuleLines({
      inquiryLine: inquiryRuleLine({ needsQuestion: needsUserQuestion('approved-task-done'), resumeHintText: `sillyspec next --change ${change}` }),
      slimLine: '- **输出精简与读码顺序**：' + stageOutputHint('v3') + ' ' + readOrderHint(),
      pathLine: `- **路径规则**：所有变更文件必须写入 ${join(specBase, 'changes', change)}/ 目录（材料清单见下方；不要自己拼路径）`,
    }),
    ``,
    // 顺序正典（2026-10-19-thin-order-canon）：行动句必须是顺序句——实证（artifact 时间戳
    // 还原+跨仓 14 例抽样）agent 跟从【你要做的】首义行动，旧句「直接干活」把动码提前、
    // 文档与批准沦为收口仪式；正典=先答 spec 面 → 批准 → 才动码（读代码探究不算动码）。
    // 2026-12-30-init-and-spec-experience-p1-3 FR-07：横幅按 doc_protocol 渲染——v3 按 v3 结构口径
    // （做法概述 + 风险自判表 + 相关维度节 + 文件变更清单；结构缺口可 --fix），v2 保留原五节文案。
    ...(effectiveDocProtocol === 'v2'
      ? [
          `【你要做的】先答 spec 面，批准后才动码：① 答 spec——requirements FR 行为句+验证方式行、design.md 五节作答（动码前；读代码探究不算动码）；② 断点①——用 AskUserQuestion 呈现摘要+选项（批准开始实现/需要调整/否决），用户批准后 flow approve --change ${change}（或用户显式 --autopilot）；③ 才干活——写测试、改代码（${tddPolicyLine}写前先查已有覆盖，已有测试能充分验证时直接复用、允许零新增；有缺口优先扩展已有用例/参数化/共享 fixture；每新增用例能说明独立防范的失败场景——完整引导见 templates/prompts/testcase-design.md）。治理工件骨架 CLI 已起草、收口机器做（协议记账单位=change 级）。`,
          // 收口拒收红线前置（2026-10-11-flow-start-redline-frontload）：钉死/空槽/绑定三面都是文档
          // 先行校验，实证第一次最容易踩（四问文本被改写、区间 task-NN 写法零证据被拒）——横幅
          // 头部先行告知，收口才暴露的规则前置到动笔前。
          `🚫 收口拒收红线（文档须先于动码——动笔前先读，第一次最容易踩的就是这三条）：`,
          `   ① design 五节问题/指引文本与 FR 标题锚逐字钉死勿改写——问题原文保持原样、答案写在问题下方，改写/删除即收口拒收（文档↔锚逐字对比）；`,
          `   ② design.md 五节（做法/接口契约/边界并发四问/风险/入口与边界）每节至少一行——空节拒收（写「不适用：<理由>」也算答；动码前作答）；`,
          `   ③ requirements 每条 FR 须有带强度词的行为句（必须/禁止/SHOULD）+ 验证方式行（\`## 验证方式\`；每条 FR 至少一行，低风险可统一一行）——缺任一即拒收（动码前作答）。`,
          `书写面（纯 markdown 起草）：requirements FR 正文/design 五节作答/验证方式行都直接写正文——`,
          `   文档内零指纹标记、零槽注释、零书写指导（规则以本横幅与命令卡为唯一源）；成功标准漂移只出 advisory 不拒收。`,
          `⚠️ design.md 五节动码前作答（它是断点① 批准的输入——后补属超期补写、留痕可审计）；列改动文件用独立「## 文件变更清单」节+表格（| 操作 | 路径 | 说明 |）`,
          `   ——勿写在「接口契约」节内（收口按节名解析声明面）。`,
          // 入口表与契约格式引导（2026-11-29-flow-entry-table-acceptance D-006@v2/D-002@v2/D-010@v1——横幅三行级增量 R-06，详细规则在命令卡）
          `🧭 第五节「入口与边界」表：逐行列出功能的所有操作入口×改动后预期行为×确定性——`,
          `   | 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |，如 | 新建会话 | 分屏组保持 | 高 | FR-xxx | — |；`,
          `   确定性：高=有既有 FR/文档/代码依据并在依据列注明，低=待用户裁决（approve 拒批——用 AskUserQuestion 问用户落 decisions.md D-xxx 后依据列引用该编号）；无行为入口写「不适用：<理由>」。`,
          `🧾 接口契约节动词前缀格式（done 按行 git grep 对账，偏离阻断）：- 新增 \`sym\` @src/path.js、- 删除 \`sym\` @src/path.js、- 改签名 \`old(params)\` → \`new(params)\` @src/path.js、- 行为：<自由文本>；无契约变更写「无接口变更」。`,
        ]
      : [
          `【你要做的】先答 spec 面，批准后才动码：① 答 spec——requirements FR 行为句+验证方式行、design 作答（做法概述 + 风险自判表 + 相关维度节 + 文件变更清单；动码前；读代码探究不算动码）；② 断点①——用 AskUserQuestion 呈现摘要+选项（批准开始实现/需要调整/否决），用户批准后 flow approve --change ${change}（或用户显式 --autopilot）；③ 才干活——写测试、改代码（${tddPolicyLine}写前先查已有覆盖，已有测试能充分验证时直接复用、允许零新增；有缺口优先扩展已有用例/参数化/共享 fixture；每新增用例能说明独立防范的失败场景——完整引导见 templates/prompts/testcase-design.md）。治理工件骨架 CLI 已起草、收口机器做（协议记账单位=change 级）。`,
          `🚫 收口拒收红线（文档须先于动码——动笔前先读，第一次最容易踩的就是这三条）：`,
          `   ① requirements 每条 FR 须有带强度词的行为句（必须/禁止/SHOULD）+ 验证方式行（\`## 验证方式\`；每条 FR 至少一行，低风险可统一一行）——缺任一即拒收（动码前作答）；`,
          `   ② design「风险自判」表四维逐行填「相关/不相关 + 依据」（表头 | 维度 | 相关性 | 依据 |；四维全不相关可单行「全部不相关：<依据>」，表格与简写不得混用）；判「相关」的维度须展开同名维度节并实质作答——缺节/空节拒收；`,
          `   ③ design「做法概述」须实质作答；列改动文件用独立「## 文件变更清单」节+表格（| 操作 | 路径 | 说明 |，勿写进其他节）——缺节/空表拒收。`,
          `书写面（纯 markdown 起草）：requirements FR 正文/design 各节作答/验证方式行都直接写正文——`,
          `   文档内零指纹标记、零槽注释、零书写指导（规则以本横幅与命令卡为唯一源）；成功标准漂移只出 advisory 不拒收。`,
          `🧩 结构缺口不必手抄模板：sillyspec flow verify-drafts --change ${change} --fix 只补齐缺失结构（相关维度节骨架/缺表行/缺章节标题/问题原文模板），不改写已有正文、不填相关性/依据/答案；`,
          `   维度节标题用四维全名（## 接口契约 / ## 边界与并发（盲维四问——每问必答，答不了即设计缺口） / ## 风险与死路 / ## 入口与边界）；`,
          `🧭 「入口与边界」维度节表（判相关时展开）：| 入口 | 预期行为 | 确定性 | 依据 | 对端约束 |，如 | 新建会话 | 分屏组保持 | 高 | FR-xxx | — |；`,
          `   确定性：高=有既有 FR/文档/代码依据并在依据列注明，低=待用户裁决（approve 拒批——用 AskUserQuestion 问用户落 decisions.md D-xxx 后依据列引用该编号）；无行为入口写「不适用：<理由>」。`,
          `🧾 接口契约节动词前缀格式（done 按行 git grep 对账，偏离阻断）：- 新增 \`sym\` @src/path.js、- 删除 \`sym\` @src/path.js、- 改签名 \`old(params)\` → \`new(params)\` @src/path.js、- 行为：<自由文本>；无契约变更写「无接口变更」。`,
        ]),
    ...crossRepoHintLines,
    `📜 requirements 每条 FR = 标题锚 + 行为句 + 按需场景块（#### 场景：名 + Given/When/Then）；`,
    `   验证方式节每条 FR 一行 \`FR-NN: <验证方式>\`（自动化测试 / 复用已有测试 / 命令验证 / 行为实测 / 人工验收 / 共享验证 / 无需独立验证；低风险可写一行 \`统一：<验证方式>\`）。`,
    `✅ 任务面归你（工作分解契约，2026-10-07-thin-tasks-v3）：tasks.md 是你的工作队列——机器种子按真实实现路径改写`,
    `   （每行=可独立完成并当场验证的一步：做什么+怎么验证；增删改随意，保持 \`- [ ] task-NN:\` 行形态）；`,
    `   执行循环：对每个未勾行 Working on task N/M → 做一件 → 测试绿后当场勾这一格 → 下一行——CLI 以 checkbox 为进度状态机`,
    `   （sillyspec task tick --change ${change} --task task-NN 即时回显进度 N/M 与下一任务指针，flow status 同源；或直接 Edit 翻格 \`- [ ]\`→\`- [x]\`），watcher 实时上平台。`,
    `   任务行可选阻塞标注（2026-11-22-tasks-blocked-by）：行尾 [blocked-by: task-MM/task-KK]（多值斜杠分隔）——tick 软门警告顺序存疑、下一任务指针跳过被阻塞者（frontier 语义）；无标注行为零变化。`,
    `   ⚠️ harness 的 TodoWrite 类工具是会话内便利面，不替代 tasks.md——平台进度/收口证据只读它（0/12 事故实证：todo 全 completed 而 tasks.md 0 勾）；`,
    `   勾选是收口证据面：每格勾选要有对应提交（消息带 task-NN——逐个列出或 /、，连写如 task-01/02/03，「task-01..task-05」区间写法不认；pathspec 带上本变更 tasks.md——勾选修改与任务交付同一提交入库，task tick 回显会给现成命令）或 review.json，全勾但零证据会被拒收；勿攒一把勾（收口硬门拒单拍多格）；`,
    // 任务拟法指引（2026-10-12-closeout-task-guidance，三次「哨兵抓收口型任务零证据」复盘）：
    // 成功标准≠工作分解——收口/推送/发布是协议自身承担的动作；单列则证据（token 提交）必须先于勾选存在。
    `   任务拟法：收口/推送/发布类动作不单列 task（提交、归档、推送是 flow start→done 协议自身承担的动作——成功标准照写 requirements，勿逐字搬进任务清单）；确需单列的收口/操作型任务，勾选前先做消息预埋 task-NN token 的交付提交——回执类证据（push/publish 回执、构建日志路径）写进提交消息，勿依赖勾选后补；`,
    `   flow status --change ${change} 为自愿查看/恢复面（恢复时给下一任务指针与进度）。`,
    // ADR 三条件门（mattpocock-absorb 票04，domain-modeling 三条件门吸收）：决策记录防通胀——
    // 缺任一条件建议跳过；提示词纪律不设机器硬拦（三条件是语义判断，CLI 不代判）。
    ``,
    (autopilot === true || ((existsSync(join(changeDir, FLOW_STATE_FILE)) ? readFlowState(changeDir) : null) || {}).autopilot === true)
      ? `🛑 三断点纪律：本变更已声明 autopilot（用户显式「直接跑完/不用问我」）——①②③人审全免（agent 自主跑到底，归档后直接汇报收口结果）：`
      : `🛑 三断点纪律（相位化渲染）：① spec 断点【机器门】未过不动码（见下）；② 执行断点 / ③ 归档断点为汇报点——其展开规则在 flow approve 输出与首次 flow done 入口按相位渲染（用户没说「全跑完」时到点必须汇报并等确认）：`,
    `   ① spec 断点【机器门】：填完 FR 区和 design 作答后，用 AskUserQuestion 把摘要（FR 条目+盲维作答+方案概述）与选项（批准开始实现/需要调整/否决）呈现给用户——不要用纯文字提问等回复；`,
    `      起草完先自查：sillyspec flow verify-drafts --change ${change}（与批准门同判定——自查通过再请批准，用户一次过；结构缺口可加 --fix 自动补齐）；`,
    `      用户在 AskUserQuestion 中确认批准后请其运行 sillyspec flow approve --change ${change}（批准留痕）再动手写代码——`,
    `      agent 代跑时如实声明通道：--user-confirmed（转述用户已确认）/ --self-approved（agent 自批），`,
    `      无 flag 按 unattested 留痕（审计面无法区分用户确认与自批）——2026-10-12-approve-channel-attest。`,
    `      方案错了返工最贵；批准是动码前置义务（未批准且未声明 --autopilot 时 flow done 亦拒收——2026-10-04-thin-docs-v2）；`,
    `      用户否掉方案 → flow reject --change ${change} --reason <理由>（拒后批准须显式通道再确认）。`,
    `   用户明确说「直接跑完/不用问我」→ 重跑 flow start --change ${change} --autopilot 声明豁免（用户显式授权、留痕——非 agent 自选补救通道），`,
    `   ①②③人审全免（agent 自主跑到底）。`,
    `   随时可查进度：sillyspec flow status --change ${change}`,
    ...(detectUiTouch(input)
      ? [...buildUiGuidanceLines(specBase), '']
      : []),
    ``,
    `【协议调用 2/2（干完后）】sillyspec flow done --change ${change}（首次入口渲染执行相规则：断点②/交付纪律/验收门预告/评审定档/冻结面——不在此重复）`,
    ``,
    `材料路径清单（稳定前缀，按需 Read）：`,
    ...materials.map((p) => `  - ${p}`),
    ``,
    ...digest.lines,
    ...(domainHintLines.length > 0 ? ['', ...domainHintLines] : []),
  ]
  if (json) {
    console.log(JSON.stringify({ change, tier: thick ? 'thick' : 'thin', baseline, materials, knowledgeDigest: digest.summary }))
  } else {
    console.log(lines.join('\n'))
  }
  // 平台同步（2026-09-22-thin-fr-distill-sync：flow 走 index.js 分发不经 runCommand，此前后台
  // spec-sync 从不触发——轻量变更 docs/knowledge 不推平台。对齐 run 族语义：尾部 best-effort 后台推）
  try { await triggerSync(cwd, change) } catch { /* 同步绝不阻断协议面 */ }
  return { change, baseline, materials }
}

/** 恢复简报：盘面状态（checkbox/提交/账本/dirty files）→ 做到哪、剩什么、下一步。
 * title（2026-10-06-resume-title）：进度库登记的变更标题（string|null）——仅非空时在头两行后渲染。
 * factsLines（2026-12-14-runtime-capability-facts FR-03）：当次运行时能力事实（只读刷新），先于「下一步」渲染。 */
/**
 * 从 brainstorm 产物合成 micro_anchor（2026-12-29-minimum-sufficient-routing task-04 D-001@v1）：
 * title=方案标题（proposal/design H1）、input=需求原文（proposal 动机/首节）、criteria=成功标准
 * （proposal 成功标准节）、scope=design 文件变更清单、approach=方案核心思路、risk=风险登记摘要。
 * 四件套缺失/缺节时逐项降级为空（micro 允许空 criteria / 无 scope），绝不抛错。
 */
async function buildAdoptMicroAnchor({ changeDir, change, input = null, title = null }) {
  const rd = (f) => { try { return readFileSync(join(changeDir, f), 'utf8') } catch { return '' } }
  const stripFm = (x) => String(x || '').replace(/^﻿?---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
  const h1 = (x) => { const m = stripFm(x).match(/^\s*#\s+(.+?)\s*$/m); return m ? m[1].trim() : '' }
  const sectionBody = (x, re) => {
    const lines = stripFm(x).replace(/\r\n/g, '\n').split('\n')
    const idx = lines.findIndex((l) => re.test(l))
    if (idx === -1) return ''
    const lvl = (lines[idx].match(/^(#{1,6})/) || ['', '##'])[1].length
    const out = []
    for (let i = idx + 1; i < lines.length; i++) {
      const h = lines[i].match(/^(#{1,6})\s/)
      if (h && h[1].length <= lvl) break
      out.push(lines[i])
    }
    return out.join('\n').trim()
  }
  const summarize = (text, n = 6) => String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, n).join('\n')
  const proposal = rd('proposal.md')
  const design = rd('design.md')
  const titleStr = (typeof title === 'string' && title.trim()) || h1(proposal) || h1(design) || change
  let inputStr = typeof input === 'string' && input.trim() ? input.trim() : ''
  if (!inputStr && proposal) {
    const motive = sectionBody(proposal, /^#{1,6}\s*(?:\d+[.)]\s*)?(动机|背景|需求|关键问题)/)
    const body = stripFm(proposal).replace(/^#\s+.*\n?/m, '').trim()
    inputStr = (motive || body || '').trim()
  }
  if (!inputStr) inputStr = titleStr
  let criteria = []
  try {
    const parseBullets = (body) => String(body || '').split('\n').map((l) => l.trim())
      .filter((l) => /^[-*•]/.test(l) || /^\d+[.)、]\s+/.test(l))
      .map((l) => l.replace(/^(?:[-*•]|\d+[.)、])\s*/, '').trim())
      .filter(Boolean)
    const propSection = sectionBody(proposal, /^#{1,6}\s*(?:\d+[.)]\s*)?(成功标准|验收标准|验收|acceptance)/i)
    criteria = parseBullets(propSection)
    if (criteria.length === 0 && proposal) {
      const { extractSuccessCriteria } = await import('./flow-draft.js')
      const fromProp = extractSuccessCriteria(proposal, { numberedChannel: false })
      criteria = Array.isArray(fromProp) ? fromProp : []
    }
    if (criteria.length === 0 && design) {
      criteria = parseBullets(sectionBody(design, /^#{1,6}\s*(?:\d+[.)]\s*)?(成功标准|验收标准|验收|acceptance)/i))
    }
  } catch { criteria = [] }
  let scope = []
  try {
    const { parseFileChangeList } = await import('./change-list.js')
    scope = [...parseFileChangeList(join(changeDir, 'design.md'))]
  } catch { scope = [] }
  const approach = summarize(sectionBody(design, /^#{1,6}\s*(?:\d+[.)]\s*)?(总体方案|方案|做法|设计目标)/))
  const risk = summarize(sectionBody(design, /^#{1,6}\s*(?:\d+[.)]\s*)?(风险登记|风险|风险与对策)/), 4)
  return { title: titleStr, input: inputStr, criteria, scope, approach, risk, checks: [] }
}

/**
 * 收编 micro 的 draft-ledger 对齐（task-04 七面契约之 2）：schemaVersion 4 + mode micro + anchor；
 * 既有条目（files/amendments/generatedAt 等）保留不重置；已对齐则幂等跳过零写入。
 */
function alignAdoptMicroLedger({ runtimeRoot, change, anchor }) {
  const p = runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`)
  let prev = null
  try { prev = JSON.parse(readFileSync(p, 'utf8')) } catch { prev = null }
  if (prev && typeof prev === 'object' && prev.schemaVersion === 4 && prev.mode === 'micro' && prev.anchor) {
    return { written: false, idempotent: true }
  }
  const merged = { ...(prev && typeof prev === 'object' ? prev : {}), schemaVersion: 4, mode: 'micro', change, anchor: anchor || {} }
  if (prev && typeof prev === 'object') {
    if (prev.generatedAt) merged.generatedAt = prev.generatedAt
    if (!merged.files || typeof merged.files !== 'object') merged.files = {}
    if (!Array.isArray(merged.amendments)) merged.amendments = []
  } else {
    merged.generatedAt = new Date().toISOString()
  }
  writeAtomicSync(p, JSON.stringify(merged, null, 2) + '\n')
  return { written: true, preserved: Boolean(prev) }
}

function printRecoveryBriefing({ cwd, specBase, change, changeDir, runtimeRoot, st, digestLines = [], title = null, factsLines = [] }) {
  const done = []
  const left = []
  for (const k of SUBSTEPS) (st.substeps?.[k] === 'done' ? done : left).push(k)
  let checked = 0, total = 0
  try {
    const t = readFileSync(join(changeDir, 'tasks.md'), 'utf8')
    checked = (t.match(/^- \[x\]/gm) || []).length
    total = (t.match(/^- \[( |x)\]/gm) || []).length
  } catch { /* 无 tasks.md = 零任务卡（thin 默认） */ }
  const commits = st.baseline_commit
    ? (gitQuiet(cwd, ['rev-list', '--count', `${st.baseline_commit}..HEAD`]) || '0').toString().trim()
    : '?'
  const dirty = changedFilesSinceBaseline(cwd, st.baseline_commit).length
  const hasLedger = existsSync(runtimeStatePath(runtimeRoot, `archive-quality-scan-${change}.json`))
  console.log([
    `🔁 flow start 恢复简报（重入）: ${change}（tier=${st.tier}${st.mode === 'micro' ? '，mode=micro（极简变更）' : ''}${st.legacy_fallback ? '，legacy_fallback=true 混跑回退中' : ''}）`,
    `══════════════════════════════════════════════════════`,
    ...(title ? [`- 标题：${title}`] : []),
    ...(st.mode === 'micro' ? [`- 模式：micro 极简变更${st.adopted_from === 'brainstorm' ? '（收编自头脑风暴，四件套保留不删不覆盖）' : ''}——flow done 按 micro 语义收口（无独立评审；验证通过自动翻格），task tick 对 micro 拒绝`] : []),
    `- 做到哪：任务勾选 ${checked}/${total}；基线以来提交 ${commits} 个；变更/dirty 文件 ${dirty} 个；P2 质量扫描记录 ${hasLedger ? '在场' : '无'}。`,
    `- 六子步标记：${done.length ? `已完成 ${done.join('/')}` : '（无）'}${left.length ? `；待办 ${left.join('/')}` : '；全部完成'}`,
    // 顺序正典（2026-10-19-thin-order-canon）：恢复面带批准状态——重入时 agent 只看简报，
    // 未批准时「下一步」必须指向补批而非「继续干活」（防先码后批在恢复路径复发）。
    ...(st.mode === 'micro' && !st.escalated_from_micro
      ? [`- 规格审批：✅ Micro 免规格审批（无需 flow approve / --authorized）`]
      : [`- spec 批准：${st.spec_approved ? `✅ 已批准（channel=${approveChannelOf(st)}）` : st.autopilot ? '🔑 autopilot 豁免（用户显式授权）' : '⬜ 未批准——动码前先过断点①（用 AskUserQuestion 呈请批准 → flow approve）'}`]),
    // 红线重申（2026-10-11-flow-start-redline-frontload）：重入不出首进横幅——钉死规则与
    // task-NN token 形态随简报补位，断点续跑生命周期内规则不丢。
    `- 红线重申：design 四问文本/FR 标题锚逐字钉死勿改写（改写即拒收）；勾选证据提交消息逐个带 task-NN 或 /、，连写（「task-01..task-05」区间写法不认）。`,
    `- 剩什么：${left.length === 0 && dirty === 0 ? '活已干完' : dirty > 0 ? '活未干完（继续改代码）' : '收尾待裁决'}`,
    // 运行时能力事实（A 包 FR-03）：恢复入口当次重读当前配置（旧事实不当当前证据），只读不改
    // cross_baselines/审批/任务；置于「下一步」之前——范围/选道判断先看事实。
    ...(factsLines.length > 0 ? factsLines : []),
    `- 下一步：${left.length === 0 ? `sillyspec flow done --change ${change}` : (st.mode === 'micro' && !st.escalated_from_micro) ? `直接实施；干完跑 flow done（断点续）` : !st.spec_approved && !st.autopilot ? `未批准先补批（用 AskUserQuestion 呈请批准 → sillyspec flow approve --change ${change}）；随后继续干活，干完跑 flow done（断点续）` : `继续干活；干完跑 flow done（断点续）`}`,
    ...(digestLines.length > 0 ? ['', ...digestLines] : []),
    // 尾部原型锚（2026-10-14-guide-anchor-adopt-proto）：收编/含原型变更重入时原型指针不隐身
    //（首进 adopt 输出的 🖼️ 行在会话切换后已丢，简报尾部补可发现面；置于 digestLines 后＝绝对
    // 尾部，长知识注入段也顶不掉——评审 P3-2 清偿）。无原型零输出。
    ...(() => {
      const protos = changeArtifactPaths(changeDir).filter((p) => /\.html$/i.test(p))
      return protos.length > 0
        ? [`- 变更原型在场（UI 实现前必看，界面/交互/流程按原型对齐）：`, ...protos.map((p) => `  - ${p}`)]
        : []
    })(),
  ].join('\n'))
}

/**
 * flow done —— 第 2 次协议调用（唯一裁决点，六子步幂等）。
 * 子步：artifacts（工件校验）→ ledger（账本对账+亲测）→ probes（探针）→ distill（决策提炼）
 * → archive（归档经 runArchiveChain，thin 轻量工件面跳过 plan.md 硬校验）→ events（事件收口）。
 */
/**
 * 中断简报「待办」计算（2026-10-06-archive-cmd-race-and-brief：陈旧读修复）。
 * 旧口径只看运行头快照 st.substeps——mark() 只写盘不回填内存快照，首轮运行时本轮刚
 * 完成/跳过的子步全被误列进待办（实测 flow-status-json 首轮：已完成 artifacts、ledger、
 * patch，待办仍列全部 8 子步）。正确口径 = 全部子步 − 盘上历史 done（快照）− 本轮
 * doneList（含 (skip) 后缀）− 中断子步；重入时历史 done 已含上轮标记，两口径收敛同值。
 * 纯函数，单测直接钉口径。
 */
export function remainingSubstepsAtFail({ snapshotSubsteps = {}, doneList = [], failed } = {}) {
  const doneNow = new Set((doneList || []).map((d) => String(d).replace(/\(skip\)$/, '')))
  return SUBSTEPS.filter((k) => k !== failed && snapshotSubsteps?.[k] !== 'done' && !doneNow.has(k))
}

/**
 * 绑定空槽自动补全（2026-11-30-flow-autobind-runtime-root）：从 `<runtimeRoot>/verify-runs`
 * 最近 3 个测试结果的 command 提取测试文件，补 v1 槽（`<!--AGENT:测试绑定` 后空行）与 v2
 * 待填行（`FR-NN: （待填…）`），原子写回 requirements.md。旧实现内联在 cmdFlowDone 并引用
 * 未声明 platformOpts——ReferenceError 被 fail-soft 吞掉，整块永不执行；抽函数后失败可见、
 * 可直测。返回补全数（0=无可补/异常，调用方走未作答拒收兜底）。
 * @param {{ runtimeRoot: string, changeDir: string }} opts
 * @returns {Promise<number>}
 */
export async function autoFillRequirementBindings({ runtimeRoot, changeDir }) {
  try {
    const runsDir = join(runtimeRoot, 'verify-runs')
    const testFiles = new Set()
    if (existsSync(runsDir)) {
      const runs = readdirSync(runsDir).sort().reverse()
      for (const rd of runs.slice(0, 3)) {
        const tr = join(runsDir, rd, 'test-result.json')
        if (!existsSync(tr)) continue
        try {
          const j = JSON.parse(readFileSync(tr, 'utf8'))
          // 从 command 解析测试文件路径（匹配 test_*.py / *.test.ts / *.spec.tsx 等）
          const cmd = String(j.command || '')
          for (const fm of cmd.matchAll(/([\w\/\\.-]+\.\w{1,5})/g)) {
            if (/test|spec/i.test(fm[1])) testFiles.add(fm[1].replace(/\\/g, '/'))
          }
          if (testFiles.size > 0) break
        } catch { /* 单个 run 结果坏 → 尝试下一个 */ }
      }
    }
    if (testFiles.size === 0) return 0
    const reqPath = join(changeDir, 'requirements.md')
    const lines = readFileSync(reqPath, 'utf8').split('\n')
    const bindingLine = [...testFiles].slice(0, 3).join('、')
    let filled = 0
    for (let li = 0; li < lines.length - 1; li++) {
      if (/^<!--\s*AGENT:测试绑定/.test(lines[li]) && !lines[li + 1].trim()) {
        lines[li + 1] = bindingLine
        filled++
        li++
      }
    }
    // v2 纯文本绑定行（2026-10-04-thin-docs-v2）：`FR-NN: （待填…）` → 测试结果补全
    for (let li = 0; li < lines.length; li++) {
      const bm = lines[li].match(/^(FR-\d{2}: )（待填[^）]*）\s*$/)
      if (bm) {
        lines[li] = bm[1] + bindingLine
        filled++
      }
    }
    if (filled > 0) {
      const { writeAtomicSync } = await import('./fs-atomic.js')
      writeAtomicSync(reqPath, lines.join('\n'))
      console.log(`✅ [自动绑定] ${filled} 个空绑定槽已从测试结果补全（${bindingLine.slice(0, 60)}）——agent 可覆盖`)
    }
    return filled
  } catch {
    return 0 // fail-soft：自动补全不可用不阻断（未作答门兜底）
  }
}

/** local.yaml checks 段读取（2026-12-21-micro-spec-core；缺省 / 坏配置按空对象——未配置零行为变化；
 * 定位走 resolveFlowLocalYamlPath：传 cwd 时与 config cat 同候选链）。 */
function readChecksConfigFromLocal(specBase, cwd = null) {
  try {
    const p = resolveFlowLocalYamlPath(specBase, cwd)
    if (!existsSync(p)) return {}
    const doc = yaml.load(readFileSync(p, 'utf8'))
    const c = doc && typeof doc === 'object' ? doc.checks : null
    return c && typeof c === 'object' && !Array.isArray(c) ? c : {}
  } catch { return {} }
}

/** 读 local.yaml 的 commands 节（test/lint/metrics；2026-12-29 D-018@v2：micro 立项按项目实际配置渲染可用验证方式）。 */
function readCommandsFromLocal(specBase, cwd = null) {
  try {
    const p = resolveFlowLocalYamlPath(specBase, cwd)
    if (!existsSync(p)) return {}
    const doc = yaml.load(readFileSync(p, 'utf8'))
    const c = doc && typeof doc === 'object' ? doc.commands : null
    return c && typeof c === 'object' && !Array.isArray(c) ? c : {}
  } catch { return {} }
}

/** local.yaml test_strategy 读取（micro 充分性/跳过策略透传用；同 resolveFlowLocalYamlPath 口径）。 */
function readTestStrategyFromLocal(specBase, cwd = null) {
  try {
    const m = /^test_strategy:\s*['"]?([a-zA-Z-]+)['"]?/m.exec(readFileSync(resolveFlowLocalYamlPath(specBase, cwd), 'utf8'))
    return m ? m[1] : null
  } catch { return null }
}

/**
 * 交付面内的他会话文件（2026-12-30-micro-escalation-precheck-recovery FR-03）：ownership 快照判
 * foreign/ambiguous 的文件（与最终冻结同一归属口径）——前置/最终风险判定传入 evaluateMicroEscalation
 * foreignFiles，命中升档 foreign_session_files。快照缺失/异常 → []（fail-open，不新造误报）。
 */
function microForeignFaceFiles(files = [], ownershipSnap = null) {
  try {
    if (!ownershipSnap || !Array.isArray(ownershipSnap.files)) return []
    const byPath = new Map(ownershipSnap.files.map((f) => [String(f && f.path || '').replace(/\\/g, '/'), f]))
    const out = []
    for (const f of Array.isArray(files) ? files : []) {
      const key = String(f || '').replace(/\\/g, '/')
      const e = byPath.get(key)
      // 仅显式 foreign（提交事实他侧）计入混入；ambiguous 是共享主仓 own+他侧同文件 hunk 常态（由 hunk 归属过滤处理）
      if (e && e.attribution === 'foreign') out.push(f)
    }
    return out
  } catch { return [] }
}

/**
 * 升档态统一恢复提示（2026-12-30-micro-escalation-precheck-recovery FR-04）：`flow done` 重试命中审批/拒绝门时
 * 与 next/status/resume_command 同一恢复路径——不再提示会撞门/已不合法的旧命令。
 */
function escalatedRecoveryLines(change, st) {
  const e = st && st.escalation && typeof st.escalation === 'object' ? st.escalation : {}
  const rejected = st && st.spec_rejected === true && !st.spec_rejected_superseded_at
  const lines = []
  const stageLabel = e.stage === 'precheck' ? '前置判定' : (e.stage === 'final' ? '最终冻结复核' : (e.stage || '升档'))
  lines.push(`   ℹ️ 本变更由 micro 升档 v3（${stageLabel}${Array.isArray(e.reasons) && e.reasons.length ? `：${e.reasons.slice(0, 4).join('、')}` : ''}）`)
  if (rejected) lines.push('   ⛔ 用户已拒绝升档——已停止（不自动归档、不伪造同意）；仅用户重新决定后才可显式重新确认')
  lines.push('   恢复路径（按序，复制即用）：')
  lines.push(`      ① sillyspec flow verify-drafts --change ${change}（自查并补齐 design/requirements 待填项）`)
  lines.push(`      ② sillyspec flow approve --change ${change} --user-confirmed（用户确认升档与规格；agent 不得代批）`)
  lines.push(`      ③ sillyspec flow done --change ${change} --acceptance <self|agent|skip>（--scope 已自动转 design 文件变更清单；--verify 原验证项继续可用）`)
  return lines
}

/**
 * micro 旧基线完整性守卫（2026-12-24-micro-baseline-supplement-guard FR-01/FR-02）。
 * 动机（P0 实测）：flow done --scope 与 resume --verify/--check 的补充写入点曾在 v3 门漂移
 * 守卫之前用「当前（可能已漂移的）」anchor 重建 spec_baseline——后续守卫比对恒一致放行，
 * 未授权需求漂移（criteria/title/input/tasks 头部）经补充参数洗进新批准基线并归档。
 * 判定与 v3 门内联守卫单源同构：当前 tasks.md 头部 + micro_anchor 全字段构建现值 baseline，
 * 逐 sha 比对存档 spec_baseline（anchor_sha256 全字段覆盖=「仅本次明确补充的字段允许变化」
 * 天然成立——守卫在补充写入前跑，补充字段尚未落盘）。零写盘纯判定，漂移动作由调用方渲染。
 */
async function assertMicroBaselineIntactOrDie({ changeDir, st }) {
  if (!st || st.mode !== 'micro') return { ok: true }
  const { buildMicroSpecBaseline } = await import('./flow-micro.js')
  // tasks.md 读取先于一切早退（增量复核返修：放行分支也携带 tasksMd——防写入点回退空串
  // 产出「空哈希基线」瞬态工件）；返回值供写入点复用（TOCTOU 返修：判定与重锚输入同源）
  let tasksMd = ''
  try { tasksMd = readFileSync(join(changeDir, 'tasks.md'), 'utf8') } catch { /* 缺 tasks.md → artifacts 拦 */ }
  // 2026-12-24 独立复核返修：已批准态基线缺失 fail-closed——CLI 自身产出恒为「批准与 baseline
  // 同一 patch」，缺失+批准有效仅经手改可达（与 P0 同权限级威胁模型）；flow approve 恒可重建
  // baseline，无死锁。未批准态缺失放行（后续审批有效性门必拦）。
  if (!st.spec_baseline) {
    // 2026-12-29 D-017@v1：Micro 免审批但基线缺失仍 fail-closed；恢复入口 = flow start 重入重锚（无需 flow approve）
    return specApprovalValid(st)
      ? { ok: false, reason: 'spec_baseline 缺失（疑似手改，fail-closed）——运行 sillyspec flow start --change 重锚基线后重跑（Micro 免审批）' }
      : { ok: true, tasksMd }
  }
  const now = buildMicroSpecBaseline({ tasksMd, microAnchor: st.micro_anchor || {}, by: 'guard', source: 'guard' })
  const sb = st.spec_baseline
  if (sb.tasks_head_sha256 !== now.tasks_head_sha256 || sb.anchor_sha256 !== now.anchor_sha256) {
    return { ok: false, reason: 'spec_baseline 漂移（tasks.md 头部块或 micro_anchor 被改动）' }
  }
  return { ok: true, tasksMd }
}

export async function cmdFlowDone({ change, cwd, specBase, runtimeRootOpt = null, confirmArchive = true, freezeDirty = false, acceptDirtyGap = false, acceptOrphanFace = false, allowBatchTick = false, acceptUnmapped = false, acceptEmptyFace = false, acceptContractDrift = false, acceptance = null, evidence = null, acceptRiskGap = null, verifyCmds = [], namedChecks = [], scopeSupplement = null, skipApply = false, redispatchReview = false, cancelReview = false, json = false }) {
  const changeDir = join(specBase, 'changes', change)
  const _doneJson = json === true
  const st = readFlowState(changeDir)
  // 2026-12-30-flow-snapshot-dedup：一次收口内的 Git 读快照（同参读取去重；SILLYSPEC_FLOW_SNAPSHOT=off 整条回退）。
  // 入口建立 / 结束清理；两处 ownershipSnapshotSig 仍逐次 fresh 读并在签名后通知本快照刷新/失效。
  try { beginFlowSnapshot({ cwd, specBase, change, baseline: st && st.baseline_commit ? st.baseline_commit : null }) } catch { /* 快照失败 fail-soft：全部回退原路径 */ }
  const runtimeRoot = resolveRuntimeRoot(runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {}, specBase)
  // 2026-12-30-fr-rot-summary-and-close-timing FR-03：本地收口分段计时 trace（单调时钟；fail-open）。
  // 入口即启动以覆盖 ownership 快照等首个子步之前的耗时；exit/SIGINT/SIGTERM 由模块内钩子 flush 部分记录。
  let _closeTrace = null
  try {
    const { startCloseTrace } = await import('./close-trace.js')
    _closeTrace = startCloseTrace({ runtimeRoot, change, entry: 'flow done' })
  } catch { _closeTrace = null }
  // 2026-12-25-agent-efficiency-review-fix FR-04（D-006@v2）：execute 相块三落点之三——首次 flow done（substeps 全空）入口
  // 渲染执行相规则（断点②/交付纪律/验收门预告/评审定档/冻结面）；重入（任一子步已标记）不重印；micro 不适用（自有精简横幅）。
  try {
    const _subs = st && st.substeps && typeof st.substeps === 'object' ? st.substeps : {}
    if (st && st.mode !== 'micro' && !Object.values(_subs).some((v) => v)) {
      for (const _l of executePhaseLines(change, { authorized: archiveEndAuthorized(st) })) console.log(_l)
    }
  } catch { /* 相位块渲染 fail-soft，不影响收口主流程 */ }
  // ownership 快照单次解析（2026-12-18-shared-repo-change-ownership task-04）：冻结面 filterCommittedFace/
  // collectFreezeFiles、hunk 归属门、评审漂移 detectPatchDrift/deliveryFaceAnchoredAfter 共用同一快照——
  // 预检（flow-preflight）自行解析同参数快照，保证预检与权威门归属一致（T32）。解析失败或
  // legacyFallback（无 git/baseline）→ null，各消费面回退旧口径（流程仍可继续，不新增门禁）。
  // 2026-12-31-flow-done-perf P1-10：解析推迟到全部便宜前置门（状态/审批/验收参数/准入）之后
  // （见下方「ownership 快照解析（推迟）」块）——被便宜门拦下的尝试零归属成本；此处仅声明容器。
  let ownershipSnap = null
  // 预检时点 dirty 缺口数（2026-11-19-closeout-noise-fix 负面③）：函数体级作用域——收口预检块
  // 与 patch 子步权威门分处不同子步骤块，解释行（两时点数字对比）须经函数级变量传递；
  // null=预检未算（patchDone 守卫跳过/异常 fail-safe）。
  let _preflightDirtyCount = null
  // P0-2：统一只读有效性判定结果从 v3 前置门传递到预检（同一次收口只算一次）
  let _validityForPreflight = undefined
  // 归属快照四分量签名与 micro 分支内预检标志（2026-12-24-micro-scope-delivery-governance D-005@v2 / D-012@v1）：
  // _preflightSig 由预检（micro 分支内或既有预检块）记录，patch 子步任何冻结计算前重算比对——任一分量漂移
  // 重解析留痕、无签名保守重解析留痕；_microPreflightPassed 置位后既有预检块对 micro 整块跳过（防重复预检）。
  let _preflightSig = null
  let _microPreflightPassed = false
  // 验证输入隔离排除面（2026-12-31-accept-dirty-gap-verify-isolation）：已签收面（stored）∪ 本轮
  // --accept-dirty-gap 将签收面（预检 face.dirtyWarned，与 patch 门 collectFreezeFiles 同源）——供 ledger
  // 验证快照把明确签收的 dirty 缺口排除（保持 HEAD 内容，不触发 ambiguous fail-closed）；签收时效仍由
  // patch 门 acceptedGapCovers 权威判定（签收后内容再改 → 重新进缺口阻断）。
  let _preflightDirtyWarned = []
  const _acceptedGapFilesForVerify = () => {
    const stored = st && st.accept_dirty_gap && Array.isArray(st.accept_dirty_gap.files) ? st.accept_dirty_gap.files : []
    const willAccept = acceptDirtyGap === true && Array.isArray(_preflightDirtyWarned) ? _preflightDirtyWarned : []
    return [...new Set([...stored, ...willAccept].map((f) => String(f).replace(/\\/g, '/')))].filter(Boolean)
  }
  // micro 升档统一出口（2026-12-30-micro-escalation-precheck-recovery FR-02/FR-04；D-003@v1 起点）：
  // 前置预检（stage=precheck）/ 最终 risk-recheck（stage=final）/ 越界预检共用——escalateToV3 幂等落盘
  // reasons+findings；统一渲染八项汇总要素与按序恢复命令（formatMicroEscalationSummary 单源）；越界路径另
  // 保留 ⛔ 越界文案与「出路（唯一）」句（既有消费面/测试断言）。禁止输出「编辑 micro_anchor.scope 重新
  // approve」类无效指引（返修 P1-2）。
  const escalateMicroToV3 = async ({ stage = 'final', ev = null, oos = null, fingerprint = null } = {}) => {
    const { escalateToV3, evaluateMicroEscalation, formatMicroEscalationSummary } = await import('./flow-micro.js')
    let _ev = ev
    if (!_ev && oos) {
      // 越界路径 reasons 以 out_of_scope 为主；对已提交面 best-effort 补扫内容/测试/路径信号并集（D-018@v2 口径；
      // scope 传空 = 不重复报越界）；补扫失败保持仅越界 reason。
      const _reasons = [`out_of_scope:${(oos.files || []).slice(0, 3).join(',')}`]
      const _findings = [{ rule: 'out-of-scope', type: 'out_of_scope', decision: 'auto', files: [...(oos.files || [])], evidence: [`冻结面含 ${oos.count ?? (oos.files || []).length} 个 scope 范围外文件`], reason: '实际交付越界（micro）' }]
      try {
        if (st?.baseline_commit) {
          const _face = changedFilesSinceBaseline(cwd, st.baseline_commit) || []
          const _diff = gitQuiet(cwd, ['diff', '--no-color', `${st.baseline_commit}..HEAD`], { trim: false })
          if (_diff && _face.length > 0) {
            const _ev2 = evaluateMicroEscalation({ cwd, patchText: _diff, frozenFiles: _face, scope: [], patchUnavailable: false })
            for (const _r of _ev2.reasons) if (!_r.startsWith('out_of_scope:') && !_reasons.includes(_r)) _reasons.push(_r)
            for (const _f of (_ev2.findings || [])) if (_f.type !== 'out_of_scope') _findings.push(_f)
          }
        }
      } catch { /* 补扫 best-effort：失败仅报越界 */ }
      _ev = { escalate: true, reasons: _reasons, findings: _findings }
    }
    const _reasons = Array.isArray(_ev?.reasons) ? _ev.reasons : []
    const r = await escalateToV3({ changeDir, runtimeRoot, change, reasons: _reasons, escalation: { stage, findings: _ev?.findings || [], fingerprint } })
    // 升档后缺口（只报告真正缺失的设计/风险内容；micro 信息已自动回填）
    let _gaps = null
    try {
      const { verifyFlowDrafts } = await import('./flow-draft.js')
      const _vr = verifyFlowDrafts({ changeDir, change, runtimeRoot, repair: false })
      const _viol = Array.isArray(_vr?.violations) ? _vr.violations : []
      _gaps = { design: _viol.filter((v) => /^design/.test(String(v))).length, bindings: _viol.filter((v) => /(测试绑定|验证方式)/.test(String(v))).length }
    } catch { _gaps = null }
    if (oos) {
      console.warn(`⬆️ micro 自动升档为 v3（${_reasons.join('、')}）：flow-state 已写 escalated_from_micro、删 mode、清 spec_approved；ledger schemaVersion 3 + 已补 v3 骨架${r.migrated ? '' : '（ledger 迁移未完成）'}`)
      const _extraNote = _reasons.length > 1 ? `（同时命中：${_reasons.slice(1).join('、')}——即使补全 scope 也不满足 Micro 条件）` : ''
      console.error(`⛔ 实际交付越界（micro，实测未启动）——冻结面含 ${oos.count} 个 micro_anchor.scope 范围外文件：${(oos.files || []).slice(0, 5).join('、')}${(oos.files || []).length > 5 ? ' 等' : ''}${_extraNote}`)
      console.error('   出路（唯一）：升档不可逆——mode 已删、ledger 已迁移 4→3，micro_anchor.scope 不再是声明面；范围修正在 v3 design「文件变更清单」进行（已按 scope 回填，含目录条目），补缺失项后 flow approve --user-confirmed 再 flow done')
    }
    let _summaryLines = []
    try {
      _summaryLines = formatMicroEscalationSummary({ change, stage, ev: _ev || { reasons: _reasons, findings: [] }, anchor: st.micro_anchor || null, verifyPlan: st.verify_plan || null, gaps: _gaps, oos })
      const _out = oos ? console.error : console.warn
      for (const l of _summaryLines) _out(l)
    } catch { /* 汇总渲染 best-effort：不阻断既有文案与退出码 */ }
    const _missing = [
      '补 design/requirements 缺口后 flow approve --user-confirmed（用户动作）',
      `用户确认升档（拒绝→ sillyspec flow reject --change ${change} --reason <理由> 后停止，不自动归档）`,
      ...(oos ? (oos.files || []).slice(0, 5) : _reasons.slice(0, 5)),
    ]
    await emitFlowBlock({ change, reasonCode: 'escalated_v3', reason: `${oos ? '实际交付越界（micro）' : `micro 升档 v3（${stage === 'precheck' ? '前置判定' : '最终冻结复核'}）`}——${_reasons.slice(0, 3).join('、')}`, missing: _missing, json: process.argv.includes('--json') })
    return r
  }
  const escalateMicroOutOfScope = async (oos) => {
    await escalateMicroToV3({ stage: 'precheck', oos })
  }
  if (!st) {
    console.error(`❌ ${change} 无 ${FLOW_STATE_FILE}（未参与 thin 协议）——走 run <stage> 既有流程`)
    // 归档完备恢复指引（坑 2026-11-13-flow-done-timeout-archive-half-state 建议③）：源目录被
    // 误删但归档件完整时，原报错只说「未参与 thin 协议」——用户不知道归档其实已完成，只差
    // 注销与留档提交。点出归档目录在场形态与核对路径（八项 done=已完成，直接提交归档件）。
    const archivedDir = join(specBase, 'changes', 'archive', change)
    if (existsSync(archivedDir)) {
      // 归档完成态判定（八次复核返修精确化）：archive/events 两终态子步必须显式 done——
      // 旧正则把「键不在场」当 done，会把待终裁可恢复态误报成「归档已完成」。
      let allDone = false
      let halfBrokenArchive = null
      try {
        const stA = readFlowState(archivedDir)
        const ssA = (stA && stA.substeps) || {}
        allDone = ssA.archive === 'done' && ssA.events === 'done'
        // 2026-12-30 D-021@v1（P0-1）：升档变更归档半残检测——risk-recheck 未真实完成不得报「归档已完成」
        if (allDone && stA && stA.escalated_from_micro) {
          const rrOk = stA.risk_recheck && stA.risk_recheck.status === 'done'
          const ssOk = ssA['risk-recheck'] === 'done'
          if (!rrOk || !ssOk) { allDone = false; halfBrokenArchive = { risk: (stA.risk_recheck && stA.risk_recheck.status) || 'missing', substep: ssA['risk-recheck'] ?? 'absent' } }
        }
      } catch { /* 归档 flow-state 不可读按未完成 */ }
      if (halfBrokenArchive) {
        console.error(`   ⛔ 归档半残（D-021@v1）：${archivedDir} 子步虽标 done，但升档风险复核未真实完成（risk_recheck.status=${halfBrokenArchive.risk}/substeps.risk-recheck=${halfBrokenArchive.substep}）——禁止手工补 done（父包按 archive-manifest.json 锚检出不一致仍判未交付）`)
        console.error('      出路：归档不可经 flow done 修补；由用户决策——① 复核确未做：把归档目录迁回 .sillyspec/changes/<名> 后按 flow done 正常重跑（复核+批准+归档）；② 不得用编辑 flow-state 字段的方式「修复」')
      } else if (allDone) {
        console.error(`   ℹ️ 检测到归档目录已存在且 flow-state 子步全 done（${archivedDir}）——归档实际已完成，无需重跑：直接以精确 pathspec 提交归档目录（chore(archive): ${change} 归档留档）；源目录不必重建`)
      } else {
        // 2026-12-25-thin-managed-skip-apply（评审 P1×2 恢复）：归档搬迁完成但 --skip-apply 轮次冻结
        // 中断（搬迁后、cancel 前窄窗口）——按归档 flow-state 的 skip_apply 意图 + 归档 ownership
        // 补做 cancelChildDeliveryRound（幂等）并补标 archive/events done，解除「已签发未交付轮次」毒化。
        // **两条归档在场恢复路径都要过它**（pend 终裁分支在 v3 真实评审配置下可能 pend.ok 为真、
        // 先 exit(0)——第二轮评审 P1：旧序在该分支不 cancel，轮次停 delivered 仍毒化父包门）。
        const recoverSkipApplyRound = async () => {
          try {
            const stA = readFlowState(archivedDir)
            const ownP = join(archivedDir, 'master-ownership.json')
            if (!(stA && stA.skip_apply === true && existsSync(ownP))) return 'na'
            const ownRec = JSON.parse(readFileSync(ownP, 'utf8'))
            let roundOk = Boolean(ownRec && ownRec.roundState === 'cancelled')
            if (ownRec && ownRec.roundState === 'delivered' && ownRec.deliveryRoundId) {
              const { cancelChildDeliveryRound } = await import('./master-status.js')
              const c = cancelChildDeliveryRound({ childDir: archivedDir, specBase, project: ownRec.project, parentId: ownRec.parentId, childId: ownRec.childId, reason: 'flow done --skip-apply 恢复：归档搬迁后轮次冻结中断补做（roundState=cancelled）', expectRound: ownRec.deliveryRoundId })
              roundOk = c.changed === true || c.ownership?.roundState === 'cancelled'
              if (roundOk) console.log(`♻️ 已补做 --skip-apply 轮次冻结：${ownRec.childId} ${ownRec.deliveryRoundId} → roundState=cancelled`)
              else console.warn(`⚠️ --skip-apply 轮次冻结恢复失败（${c.code || 'cancel_failed'}）：${c.error || ''}`)
            }
            if (!roundOk) return 'failed'
            writeFlowState(archivedDir, { substeps: { archive: 'done', events: 'done' } })
            // 暂存一致性（评审 P2：与 pend 终裁恢复同口径）——repo 模式补暂存归档目录，platform/never 短路
            try {
              const { archiveNarrowedGitAdd } = await import('./run/complete-handlers.js')
              archiveNarrowedGitAdd({ cwd, specBase, destDir: archivedDir, destName: change, extraDocs: null, docTracking: readDocTrackingFromRepo(cwd).value })
            } catch (e) { console.warn(`⚠️ 恢复后归档目录重暂存失败（不阻断，提交前手动 git add 归档目录）: ${(e && e.message) || e}`) }
            return 'ok'
          } catch (e) {
            console.warn(`⚠️ --skip-apply 恢复补做异常：${(e && e.message) || e}`)
            return 'failed'
          }
        }
        // 可恢复终裁态（八次复核返修）：搬迁已完成但评审证据终裁失败阻断退出——归档目录
        // 快照可验证则自动续终裁并走完归档链，不要求人工搬回目录。
        const pend = identifyPendingFinalize(archivedDir)
        if (pend.ok) {
          console.log(`🔁 检测到「已搬迁但评审证据终裁未完成」（${pend.reason}）——从归档目录可信快照自动恢复终裁，无需人工搬回`)
          const { ProgressManager } = await import('./progress.js')
          const { runArchiveChain } = await import('./run/complete-handlers.js')
          const pm = new ProgressManager()
          await runArchiveChain({
            pm, cwd, specBase, changeName: change,
            srcDir: changeDir, destDir: archivedDir,
            skipPlanCheck: true,
            // 四轮评审 P1：终裁恢复模式下闸门仍会跑（worktree meta 仍在），--skip-apply 归档的恢复
            // 必须带 skipApply（按归档 flow-state 的 skip_apply 意图派生），否则在闸门被 exit 1 拦死。
            skipApply: readFlowState(archivedDir)?.skip_apply === true,
            confirmedReviewEvidence: pend.evidence,
            resumeFinalize: true,
          })
          // 2026-12-25-thin-managed-skip-apply（三轮评审 P1）：恢复返回值必须消费——cancel 失败时
          // **不得**先写 done 再 exit 0（否则 ownership 仍 delivered → round_delivery_missing 永久化，
          // 且重入命中 allDone 分支不再补做）。fail-closed exit 1 显式提示人工处置。
          const srecPend = await recoverSkipApplyRound()
          if (srecPend === 'failed') {
            console.error(`❌ 归档终裁恢复后 --skip-apply 轮次冻结失败（roundState 仍 delivered 会毒化父包联验/合并门）——未标 archive/events done，fail-closed 中止；人工处置后重跑 flow done`)
            process.exit(1)
          }
          if (srecPend !== 'ok') writeFlowState(archivedDir, { substeps: { archive: 'done', events: 'done' } })
          // 暂存一致性（九次复核返修 P1-2）：runArchiveChain 内的窄化暂存发生在补标之前，
          // 暂存区 flow-state 停在「待终裁」版本（工作区 AM）——repo 模式下按同口径重新
          // 暂存归档目录，保证最终暂存内容与完成状态一致；platform/never 语义不变（短路）。
          try {
            const { archiveNarrowedGitAdd } = await import('./run/complete-handlers.js')
            archiveNarrowedGitAdd({ cwd, specBase, destDir: archivedDir, destName: change, extraDocs: null, docTracking: readDocTrackingFromRepo(cwd).value })
          } catch (e) { console.warn(`⚠️ 恢复后归档目录重暂存失败（不阻断，提交前手动 git add 归档目录）: ${(e && e.message) || e}`) }
          console.log(`✅ 归档终裁恢复完成：归档证据已从可信快照确认并以精确 pathspec 暂存——核对后提交归档目录（chore(archive): ${change} 归档留档）`)
          process.exit(0)
        }
        const srec = await recoverSkipApplyRound()
        if (srec === 'ok') {
          console.log(`✅ 归档恢复完成（--skip-apply）：${archivedDir} 轮次已冻结 + 子步补标 done——以精确 pathspec 提交归档目录（chore(archive): ${change} 归档留档）`)
          process.exit(0)
        }
        if (srec === 'failed') {
          console.error(`❌ --skip-apply 恢复轮次冻结失败（roundState 仍 delivered，已签发未交付轮次将毒化父包联验/合并门）——fail-closed 中止（未标子步 done）；人工处置后重跑，勿手改 ownership`)
          process.exit(1)
        }
        console.error(`   ℹ️ 归档目录 ${archivedDir} 在场但子步未全 done，且不满足可恢复终裁态（${pend.reason}）——核对归档件完整性后处置（勿直接删源目录外的任何东西）`)
      }
    }
    process.exit(2)
  }
  if (st.legacy_fallback) {
    console.error('❌ 本 change 已混跑回退 legacy（跑过 run <stage>）——剩余流程按厚档走 run <stage>，flow done 不再裁决')
    process.exit(2)
  }
  // P0-2 FR-04：显式取消 / 显式重派评审派发（独立于收口子步序列，仅动 review_dispatch）。
  if (cancelReview) {
    if (st.substeps?.review === 'done') {
      console.error('❌ --cancel-review 不可用于评审已登记完成的变更（review 子步已 done）')
      process.exit(2)
    }
    const { planReviewDispatch, withReviewDispatchLock } = await import('./review-dispatch.js')
    const res = withReviewDispatchLock(changeDir, () => {
      const cur = readFlowState(changeDir) || st
      const dec = planReviewDispatch({ existing: cur.review_dispatch || null, history: cur.review_dispatch_history || [], materialKey: '', cancel: true })
      if (dec.changed) writeFlowState(changeDir, { review_dispatch: dec.dispatch, review_dispatch_history: dec.history })
      return dec
    })
    if (res.action === 'cancelled') {
      console.log(`🛑 已取消评审派发 ${res.id}（state=cancelled）——旧派发迟到结果将被拒收；下次 flow done 将生成新派发 ID`)
    } else {
      console.log('ℹ️ 当前无 active 评审派发可取消（无变化）')
    }
    return
  }
  if (redispatchReview) {
    if (st.substeps?.review === 'done') {
      console.error('❌ --redispatch-review 不可用于评审已登记完成的变更（review 子步已 done）')
      process.exit(2)
    }
    if (existsSync(join(changeDir, 'review.json'))) {
      try { quarantineReviewJson(changeDir, '显式重派 --redispatch-review') } catch { /* 隔离失败按后续登记校验兜底 */ }
    }
  }
  // P0-2 FR-01：待评审派发提示（等待评审期间每次 done 可见——预检查询在 ledger 已完成续跑轮会被跳过）
  if (st.review_dispatch && st.review_dispatch.id && (st.review_dispatch.state || 'active') === 'active'
    && st.substeps?.review !== 'done' && !existsSync(join(changeDir, 'review.json'))) {
    console.log(`ℹ️ 待评审：有效派发 ID ${st.review_dispatch.id}（issued_at=${st.review_dispatch.issued_at || '?'}，expires_at=${st.review_dispatch.expires_at || '?'}）——同材料重入复用同一派发 ID`)
  }
  // P1-2 FR-03：默认先给状态 / 唯一续跑方式（必须做的事随预检阻断段输出；非阻断提醒合并见下）
  {
    const _subsNow = st.substeps || {}
    const _doneCount = Object.values(_subsNow).filter((v) => v === 'done').length
    console.log(`📌 状态：${change}｜${_doneCount === 0 ? '收口开始' : `收口续跑（已完成子步 ${_doneCount}）`}｜唯一续跑方式：sillyspec flow done --change ${change}${redispatchReview ? ' --redispatch-review' : ''}`)
  }

  // 2026-12-24-micro-agent-experience：flow done --scope 补充交付范围（仅 micro 通道）——
  // AI 立项时尚未查找代码、无法预知交付文件，无 scope 时 66 个 dirty 全算面内被保守阻断，
  // 实测被文案引导 --accept-dirty-gap 签收 64 个无关文件。写入 micro_anchor.scope +
  // scope_supplement 审计（previous/added/by/at/channel=done-flag）+ 同步重锚 spec_baseline
  // （spec_approved 保留——用户裁决：scope 是交付面声明非需求承诺，tasks.md 需求面未动）。
  // 必须先于下方 v3 漂移守卫执行（守卫按重锚后 baseline 比对，不放行旧 anchor 的漂移）。
  // 内存快照同步：st 是 const 绑定锁名不锁对象——后续消费点（named 解析/计划构建/范围声明
  // 判定/预检 dirtyOutsideFace）读新值；断点续跑同参数零新增幂等不重复审计。
  if (typeof scopeSupplement === 'string' && scopeSupplement.trim()) {
    if (st.mode !== 'micro') {
      if (st.escalated_from_micro) {
        // 升档恢复协议（FR-04）：--scope 自动转为 design「文件变更清单」声明面，不再报「仅 micro」死路
        const _addPaths = scopeSupplement.split(',').map((s) => s.trim()).filter(Boolean)
        const { resolveDeclaredDeliveryFace } = await import('./change-list.js')
        const _declaredPaths = (resolveDeclaredDeliveryFace({ changeDir, st }).paths || []).map((p) => String(p).replace(/\/+$/, ''))
        const _missing = _addPaths.filter((p) => !_declaredPaths.includes(String(p).replace(/\/+$/, '')))
        if (_missing.length === 0) {
          console.log(`ℹ️ 已升档 v3：--scope 已自动映射为 design「文件变更清单」声明（${_addPaths.length} 项一致、零新增）——照常继续收口（无需重传 --scope）`)
        } else if (!specApprovalValid(st)) {
          try {
            const _dPath = join(changeDir, 'design.md')
            let _dText = existsSync(_dPath) ? readFileSync(_dPath, 'utf8') : ''
            const _rows = _missing.map((p) => `| 修改 | ${p} | flow done --scope 升档恢复自动并入 |`).join('\n')
            if (/^##\s+文件变更清单\s*$/m.test(_dText)) _dText = `${_dText.replace(/\s*$/, '')}\n${_rows}\n`
            else _dText = `${_dText.replace(/\s*$/, '')}\n\n## 文件变更清单\n\n| 操作 | 文件路径 | 说明 |\n|---|---|---|\n${_rows}\n`
            writeAtomicSync(_dPath, _dText)
            console.log(`📐 已升档 v3：--scope 新增 ${_missing.length} 项自动并入 design「文件变更清单」（未批准态；随后 flow approve 建立新基线）：${_missing.slice(0, 5).join('、')}${_missing.length > 5 ? ' 等' : ''}`)
          } catch (e) {
            console.error(`❌ 已升档 v3：--scope 新增路径自动并入 design「文件变更清单」失败（${(e && e.message) || e}）——请把下列路径补入 design.md「文件变更清单」后重跑：${_missing.join('、')}`)
            process.exit(1)
          }
        } else {
          console.error(`❌ 已升档 v3：--scope 含 ${_missing.length} 项不在已批准的 design「文件变更清单」：${_missing.slice(0, 5).join('、')}${_missing.length > 5 ? ' 等' : ''}`)
          console.error(`   恢复路径（按序，复制即用）：① 把这些路径补入 design.md「文件变更清单」表 → ② sillyspec flow approve --change ${change} --user-confirmed → ③ sillyspec flow done --change ${change} --acceptance <self|agent|skip>`)
          process.exit(1)
        }
      } else {
        console.error('❌ --scope 补充交付范围仅 micro 极简变更通道——本变更非 micro（普通轻量道交付面以 design「文件变更清单」为声明面）')
        process.exit(2)
      }
    } else {
    const _addPaths = scopeSupplement.split(',').map((s) => s.trim()).filter(Boolean)
    const _prevScope = Array.isArray(st.micro_anchor?.scope) ? st.micro_anchor.scope : []
    const _newPaths = _addPaths.filter((p) => !_prevScope.includes(p))
    if (_newPaths.length === 0) {
      console.log('ℹ️ --scope 与既有声明一致（零新增）——照常收口')
    } else {
      // 2026-12-24-micro-baseline-supplement-guard FR-01/FR-02：写入前先验旧基线完整性——
      // 漂移在场时阻断+清审批，禁止补充参数把未授权需求漂移洗进新基线（P0 实测）
      const _gScope = await assertMicroBaselineIntactOrDie({ changeDir, st })
      if (!_gScope.ok) {
        writeFlowState(changeDir, { spec_approved: false, spec_baseline_drift: true })
        try { invalidateSpecDependentResults(changeDir, 'micro 基线漂移（补充通道前置守卫）', { clearRiskState: false }) } catch { /* best-effort */ }
        console.error(`❌ micro ${_gScope.reason}——已清空 spec_approved；补充参数不得洗白漂移，零写入——运行 sillyspec flow start --change ${change} 重锚基线后重跑（Micro 免审批）`)
        process.exit(1)
      }
      const microAnchorNext = { ...(st.micro_anchor || {}), scope: [..._prevScope, ..._newPaths] }
      const { buildMicroSpecBaseline } = await import('./flow-micro.js')
      // tasksMd 复用守卫已读值（TOCTOU 返修：守卫判定与重锚输入同源，无二次读窗口）
      const _tasksNowS = _gScope.tasksMd || ''
      const _blS = buildMicroSpecBaseline({ tasksMd: _tasksNowS, microAnchor: microAnchorNext, by: st.spec_baseline?.recorded_by || 'flow', source: 'done-scope-supplement' })
      const _suppRec = {
        at: new Date().toISOString(),
        by: process.env.SILLYSPEC_SESSION_ID || 'flow',
        channel: 'done-flag',
        previous: _prevScope,
        added: _newPaths,
      }
      writeFlowState(changeDir, { micro_anchor: microAnchorNext, spec_baseline: _blS, scope_supplement: _suppRec })
      st.micro_anchor = microAnchorNext
      st.spec_baseline = _blS
      st.scope_supplement = _suppRec
      console.log(`📐 已补充交付范围（micro_anchor.scope 新增 ${_newPaths.length} 项，审计留痕 scope_supplement）：${_newPaths.slice(0, 5).join('、')}${_newPaths.length > 5 ? ' 等' : ''}`)
      console.log('   spec_baseline 已同步重锚（spec_approved 保留——交付面声明补充，需求面未动）；范围外 dirty 将按 advisory 放行')
    }
    }
  }

  // ── 入口并列前置检查（2027-01-01-flow-done-precheck-micro-signals FR-03）──
  // 只读收集可静态判定的阻断项（spec/升档待确认、v3 漂移、tasks 未勾、零证据、验收缺参、面预检）：
  // ≥2 项同时存在 → 一次列全并 exit 1（不进入重活）；0/1 项 → 不拦，照旧走原门（原文案/exit 码零变）。
  // 只在已发现 ≥1 项便宜阻断时才补算面预检（dirty/越界，需 ownership 解析）——无阻断时零 ownership 成本（P1-10）。
  // --acceptance 非法/agent 缺 evidence 时跳过预检（由下方原参数校验报 exit 2，错误优先）。
  try {
    const _accInvalid = acceptance != null && !['self', 'agent', 'skip'].includes(acceptance)
    const _accAgentNoEv = acceptance === 'agent' && (!evidence || !String(evidence).trim())
    if (!_accInvalid && !_accAgentNoEv) {
      const { collectFlowDoneEntryBlockers, collectFacePreflightBlockers, renderFlowDoneEntryBlockers } = await import('./flow-entry-precheck.js')
      const _pre = await collectFlowDoneEntryBlockers({ cwd, specBase, change, runtimeRoot, st, specApproved: specApprovalValid(st), acceptance, evidence })
      const _entryBlockers = _pre && Array.isArray(_pre.blockers) ? [..._pre.blockers] : []
      if (_entryBlockers.length > 0) {
        let _anchorPre = null
        try { _anchorPre = JSON.parse(readFileSync(runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`), 'utf8'))?.anchor || null } catch { /* 无 ledger */ }
        const _faceBlockers = await collectFacePreflightBlockers({
          cwd, specBase, change, st, freezeDirty, acceptDirtyGap, acceptOrphanFace,
          turbo: st.turbo === true && st.tier !== 'thick',
          anchor: _anchorPre,
          designExists: existsSync(join(changeDir, 'design.md')),
          validity: _validityForPreflight,
        })
        for (const b of _faceBlockers) if (b && b.id && !_entryBlockers.some((x) => x.id === b.id)) _entryBlockers.push(b)
      }
      // 仅由既有收口预检（dirty-gap/orphan-face/acceptance/micro-out-of-scope）组成的组合 → 交给原预检门渲染
      // （4604/4162 本来即 fail-together，含验收清单渲染/双阻断合并序列等既有权语义——不重复造轮子）。
      const _legacyFaceIds = new Set(['dirty-gap', 'orphan-face', 'acceptance', 'micro-out-of-scope'])
      const _onlyLegacyFace = _entryBlockers.every((b) => _legacyFaceIds.has(b.id))
      if (_entryBlockers.length >= 2 && !_onlyLegacyFace) {
        for (const l of renderFlowDoneEntryBlockers({ change, blockers: _entryBlockers })) console.error(l)
        try {
          await emitFlowBlock({ change, reasonCode: 'entry_precheck', reason: `flow done 入口前置检查未过——${_entryBlockers.length} 项阻断同时存在（一次列全）`, missing: _entryBlockers.map((b) => b.id), json: _doneJson })
        } catch { /* 尾块失败不影响阻断输出 */ }
        process.exit(1)
      }
    }
  } catch { /* 前置检查 fail-safe：异常静默继续原流程（不新增失败面） */ }

  // 显式拒绝（任意代别）先于所有缓存跳过：reject 后不得借旧 artifacts/contract/review 结果归档。
  if (!specApprovalValid(st) && (st.doc_protocol === 'v3' || st.spec_rejected === true)) {
    if (st.escalated_from_micro) {
      console.error(`❌ ${st.spec_rejected === true && !st.spec_rejected_superseded_at ? '升档已被用户拒绝（已停止，不自动归档、不伪造同意）' : 'spec 断点未批准/已撤销'}：审批有效性先于所有缓存跳过`)
      for (const l of escalatedRecoveryLines(change, st)) console.error(l)
    } else {
      console.error(`❌ spec 断点未批准/已撤销（拒绝优先于历史 autopilot）：审批有效性先于所有缓存跳过——先 flow approve --change ${change}（或显式重新授权）后重跑`)
    }
    await emitFlowBlock({ change, reasonCode: 'spec_not_approved', reason: st.escalated_from_micro ? 'micro 升档 v3 待用户确认（或已被用户拒绝）' : 'spec 断点未批准/已撤销（拒绝优先于历史 autopilot）', missing: st.escalated_from_micro ? [`用户确认升档与规格：sillyspec flow approve --change ${change} --user-confirmed`, '拒绝则停止（不自动归档、不伪造同意）'] : ['spec 批准留痕：flow approve 或显式重新授权'] })
    process.exit(1)
  }
  // v3 审批/缓存结果有效性前置门：位于所有子步缓存跳过判断之前。审批被撤销、基线被破坏、
  // 补答内容变化或 review_binding 失配时，相关缓存结果不得复用（统一失效，不逐分支打补丁）。
  if (st.doc_protocol === 'v3') {
    let latestEarly = readFlowState(changeDir) || st
    if (!specApprovalValid(latestEarly)) {
      if (latestEarly.escalated_from_micro) {
        console.error(`❌ ${latestEarly.spec_rejected === true && !latestEarly.spec_rejected_superseded_at ? '升档已被用户拒绝（已停止，不自动归档、不伪造同意）' : 'spec 断点未批准/已撤销'}：审批有效性先于所有缓存跳过`)
        for (const l of escalatedRecoveryLines(change, latestEarly)) console.error(l)
      } else {
        console.error(`❌ spec 断点未批准/已撤销：审批有效性先于所有缓存跳过——先 sillyspec flow approve --change ${change}（或 autopilot）后重跑`)
      }
      await emitFlowBlock({ change, reasonCode: 'spec_not_approved', reason: latestEarly.escalated_from_micro ? 'micro 升档 v3 待用户确认（或已被用户拒绝）' : 'spec 断点未批准/已撤销：审批有效性先于所有缓存跳过', missing: latestEarly.escalated_from_micro ? [`用户确认升档与规格：sillyspec flow approve --change ${change} --user-confirmed`, '拒绝则停止（不自动归档、不伪造同意）'] : ['spec 批准留痕：flow approve 或 autopilot 显式豁免'] })
      process.exit(1)
    }
    const { computeSupplementDigest, draftLedgerPath } = await import('./flow-draft.js')
    let designQuestionsEarly = []
    try { designQuestionsEarly = JSON.parse(readFileSync(draftLedgerPath(runtimeRoot, change), 'utf8'))?.anchor?.designQuestions?.sections || [] } catch { /* 无 ledger */ }
    let designTextEarly = ''
    try { designTextEarly = readFileSync(join(changeDir, 'design.md'), 'utf8') } catch { /* 无 design */ }
    const baselineEarly = latestEarly.spec_baseline
    // P0-2 FR-01/FR-03：统一只读有效性判定（与 flow status / next 同源）。漂移/审批失效只读阻断，
    // 不再在本门提前写 spec_approved:false 或清空 acceptance / review_dispatch——失效只在用户实际
    // 重新批准（flow approve）时按依赖分量执行（见 flow-validity.js 与 approve 分支）。
    let _validityEarly = null
    try {
      const { evaluateSpecValidity } = await import('./flow-validity.js')
      _validityEarly = evaluateSpecValidity({ changeDir, change, st: latestEarly, cwd, designQuestions: designQuestionsEarly })
    } catch { _validityEarly = null }
    try { _closeTrace?.mark('validity') } catch { /* trace fail-open */ }
    _validityForPreflight = _validityEarly
    if (_validityEarly && !_validityEarly.current.valid) {
      const _driftReasons = (_validityEarly.current.reasons || []).filter((r) => r.code !== 'spec_not_approved' && r.code !== 'spec_rejected')
      const _isDrift = _validityEarly.current.state === 'drifted'
      if (_isDrift) {
        console.error('❌ v3 审批有效性前置门：spec 基线已漂移（只读判定阻断，未清空既有验收/评审记录——重新批准时按依赖分量失效）：')
        for (const r of _driftReasons) console.error(`   - ${r.detail}（${r.code}）`)
        if (latestEarly.mode === 'micro' && !latestEarly.escalated_from_micro) console.error(`   micro 免审批（D-017@v1）：无需 flow approve——运行 sillyspec flow start --change ${change} 重锚基线后重跑 flow done`)
      } else {
        console.error(`❌ spec 断点${_validityEarly.current.state === 'rejected' ? '被拒绝且未翻越' : '未批准/已撤销'}：审批有效性先于所有缓存跳过——先 sillyspec flow approve --change ${change}（或 autopilot）后重跑`)
      }
      await emitFlowBlock({
        change,
        reasonCode: _isDrift ? 'baseline_drift' : 'spec_not_approved',
        reason: _isDrift ? `spec 基线漂移（${_driftReasons.length} 项变化原因，只读阻断）` : 'spec 断点未批准/已撤销：审批有效性先于所有缓存跳过',
        missing: _isDrift ? _driftReasons.map((r) => r.detail) : ['spec 批准留痕：flow approve 或 autopilot 显式豁免'],
      })
      process.exit(1)
    }
    const suppNow = computeSupplementDigest({ designText: designTextEarly, specBaseline: baselineEarly, designQuestions: designQuestionsEarly })
    const storedDigest = latestEarly.risk_recheck?.supplemented_digest
    const supplementChanged = storedDigest != null ? storedDigest !== suppNow.digest : suppNow.keys.length > 0
    if (supplementChanged) {
      const oldRisk = latestEarly.risk_recheck || {}
      try {
        const { computeSpecDependencyBasis, planReapprovalInvalidation } = await import('./flow-validity.js')
        const oldBasis = latestEarly.spec_baseline && latestEarly.spec_baseline.dependency_basis ? latestEarly.spec_baseline.dependency_basis : null
        const newBasis = computeSpecDependencyBasis({ changeDir, st: latestEarly, designText: designTextEarly })
        const sel = planReapprovalInvalidation({ st: latestEarly, oldBasis, newBasis, cwd })
        if (sel.legacyFallback) {
          invalidateSpecDependentResults(changeDir, '补答内容变化', { clearRiskState: false })
        } else {
          if (sel.acceptanceAction !== 'none' && latestEarly.acceptance) {
            const hist = [...(Array.isArray(latestEarly.acceptance_history) ? latestEarly.acceptance_history : []), {
              ...latestEarly.acceptance,
              status: sel.acceptanceAction === 'carry_over' ? 'carried_over' : 'invalidated',
              ...(sel.acceptanceAction === 'carry_over'
                ? { carried_over_at: new Date().toISOString() }
                : { invalidated_at: new Date().toISOString(), reasons: sel.acceptanceReasons }),
            }]
            writeFlowState(changeDir, { acceptance_history: hist })
            latestEarly.acceptance_history = hist
          }
          applySpecInvalidationPlan(changeDir, sel, { reason: '补答内容变化' })
        }
        writeFlowState(changeDir, { risk_recheck: { ...oldRisk, supplemented_digest: suppNow.digest } })
        console.warn(`⚠️ 补答内容变化：按依赖分量失效（${sel.legacyFallback ? 'legacy 全量兼容' : (sel.invalidated.join('、') || '无子步失效')}）并隔离旧 review.json（supplemented=${suppNow.keys.join('、') || '无'}），本轮重新校验`)
      } catch (e) { console.error(`❌ 补答内容变化且旧结果隔离失败：${e?.message || e}`); process.exit(1) }
      latestEarly = readFlowState(changeDir) || latestEarly
    }
    if (latestEarly.substeps?.review === 'done') {
      const policyEarly = await currentReviewPolicy({ changeDir, st: latestEarly, change, specBase, cwd })
      // 冻结感知（八次复核返修）：收据已冻结（搬迁失败重入等）时投递面分叉不再按冲突失效
      const check = await validateReviewResultState({ changeDir, st: latestEarly, cwd, policyRequired: policyEarly.required, frozen: latestEarly.review_evidence_frozen != null })
      if (!check.ok) {
        if (check.quarantine) {
          try { quarantineReviewJson(changeDir, '评审结果不可复用') } catch (e) { console.error(`❌ 评审结果不可复用且旧 review.json 隔离失败：${e?.message || e}`); process.exit(1) }
        }
        invalidateReviewEvidence(changeDir, '评审结果不可复用')
        writeFlowState(changeDir, {
          substeps: { review: null },
          review_binding: null,
          ...(check.keepDispatch ? {} : { review_dispatch: null }),
        })
        console.warn(`⚠️ 评审结果不可复用：${check.reason}——review 子步已失效${check.keepDispatch ? '，保留派发供重登记' : '，需重评'}`)
      }
    }
    // 早期失效写盘后同步内存快照，避免后续子步仍按旧 done 标记跳过
    const stAfterEarly = readFlowState(changeDir)
    if (stAfterEarly) Object.assign(st, stAfterEarly)
  }

  // P0-2 FR-03：验收选择历史与当前适用性分离——已记录验收按当前依赖分量复核适用性；
  // 不适用则移入 acceptance_history（只追加）并清当前记录，本轮验收门重新询问（不静默沿用）。
  if (st.acceptance && acceptance == null && st.doc_protocol === 'v3') {
    try {
      const { computeSpecDependencyBasis, evaluateAcceptanceApplicability } = await import('./flow-validity.js')
      const basisNow = computeSpecDependencyBasis({ changeDir, st })
      const app = evaluateAcceptanceApplicability({ st, basisNow, cwd })
      if (app.recorded && app.state === 'stale') {
        const hist = [...(Array.isArray(st.acceptance_history) ? st.acceptance_history : []), {
          ...st.acceptance,
          status: 'invalidated',
          invalidated_at: new Date().toISOString(),
          reasons: app.reasons,
        }]
        writeFlowState(changeDir, {
          acceptance: null,
          acceptance_rendered_at: null,
          substeps: { acceptance: null },
          acceptance_history: hist,
        })
        st.acceptance = null
        st.acceptance_history = hist
        if (st.substeps) st.substeps.acceptance = null
        console.warn(`⚠️ 验收选择当前不适用，已移入 acceptance_history（历史保留、需重新确认）：${app.reasons.map((r) => r.detail).join('；')}`)
      }
    } catch { /* 适用性复核 fail-safe：异常按现状继续（权威验收门仍在） */ }
  }

  // 验收三态记录（2026-11-29-flow-entry-table-acceptance D-001@v1/D-010@v1 FR-10）：先校验后
  // 写盘，且先于一切子步（contract/实测门前生效）——agent 模式 evidence 空 exit 2 零落盘；
  // 通过则写 flow-state.acceptance（by=会话身份）并同步内存 st，预检与权威子步同轮放行。
  // 首轮带 flag 且无 acceptance_rendered_at → advisory（D-010 诚实文案：status 预呈现靠自证）。
  if (acceptance != null && st) {
    if (!['self', 'agent', 'skip'].includes(acceptance)) {
      console.error(`❌ --acceptance 取值非法：${acceptance}（合法：self=用户照单自验 / agent=agent 冒烟并附证据 / skip=留痕跳过）`)
      process.exit(2)
    }
    if (acceptance === 'agent' && (!evidence || !String(evidence).trim())) {
      console.error(`❌ --acceptance agent 需 --evidence <路径>（冒烟日志/截图证据落盘路径）——先校验后写盘，本次零落盘（flow-state 无 acceptance 字段）`)
      process.exit(2)
    }
    let by = 'user'
    try { const { resolveSessionIdentity } = await import('./progress.js'); by = (resolveSessionIdentity({ cwd }) || {}).session || 'user' } catch { /* 身份降级 */ }
    const acceptanceRecord = { mode: acceptance, at: new Date().toISOString(), by, ...(evidence ? { evidence: String(evidence) } : {}) }
    // P0-2 FR-03：验收记录固化依赖分量 basis（后续按行为/清单/范围/风险复核当前适用性）；agent 证据记内容摘要。
    try {
      const { computeSpecDependencyBasis } = await import('./flow-validity.js')
      const basis = computeSpecDependencyBasis({ changeDir, st })
      acceptanceRecord.basis = {
        contractSha: basis.contractSha,
        inventorySha: basis.inventorySha,
        scopeSha: basis.scopeSha,
        riskProfileSha: basis.riskProfileSha,
        requirementsSha: basis.requirementsSha,
      }
      if (acceptance === 'agent') {
        let evPath = String(evidence)
        if (!isAbsolute(evPath)) evPath = join(cwd, evPath)
        try { acceptanceRecord.basis.evidenceSha256 = createHash('sha256').update(readFileSync(evPath)).digest('hex') } catch { acceptanceRecord.basis.evidenceSha256 = null }
      }
    } catch { /* basis 固化 fail-soft：无 basis 记录属 legacy 兼容（沿用既有语义） */ }
    const _prevAcc = st.acceptance
    let _accHistPatch = {}
    if (_prevAcc && typeof _prevAcc === 'object') {
      const same = _prevAcc.mode === acceptanceRecord.mode
        && JSON.stringify(_prevAcc.basis || null) === JSON.stringify(acceptanceRecord.basis || null)
        && String(_prevAcc.evidence || '') === String(acceptanceRecord.evidence || '')
      if (!same) {
        _accHistPatch = {
          acceptance_history: [...(Array.isArray(st.acceptance_history) ? st.acceptance_history : []), {
            ..._prevAcc,
            status: 'superseded',
            superseded_at: acceptanceRecord.at,
            superseded_by: by,
          }],
        }
      }
    }
    writeFlowState(changeDir, { acceptance: acceptanceRecord, ..._accHistPatch })
    st.acceptance = acceptanceRecord
    if (_accHistPatch.acceptance_history) st.acceptance_history = _accHistPatch.acceptance_history
    if (!st.acceptance_rendered_at) {
      console.warn(`⚠️ 验收清单未经预检拦截渲染（advisory 留痕不阻断；若已经 flow status 预呈现清单可忽略）`)
    }
    console.log(`✍️ 验收已记录：mode=${acceptance}${evidence ? ` evidence=${evidence}` : ''}（by=${by}）——预检与权威子步本轮放行`)
  }
  // Wave 8 / D-016@v1：受管子包 flow done 入口 fail-fast 核依赖准入——按 flow 跑道覆盖的三阶段并核：
  // child-deliver@execute（实施依赖）、child-archive@archive（归档子步是 flow 跑道唯一的 archive 时点——审查 P1-1 返修）、
  // child-start@plan（修订追加的 plan 依赖对已入跑道子包仍生效——审查 P2-1）；任一未满足即在任何子步（实测门/契约/补起草等副作用）
  // 之前阻断；归档子步既有核验保留为双保险（同源 checkAdmission）
  if (existsSync(join(changeDir, 'master-ownership.json'))) {
    try {
      const { runMasterAdmission } = await import('./run/gates.js')
      const entryBlocks = []
      for (const [action, phase] of [['child-deliver', 'execute'], ['child-archive', 'archive'], ['child-start', 'plan']]) {
        const admEntry = await runMasterAdmission({ cwd, changeName: change, specBase, action, phase })
        // child-deliver：任一准入未满足即入口阻断（身份/缺陷/依赖同 fail-fast）；
        // child-archive/child-start 自带轮次/阶段前置核验（未签发轮次、未入阶段必拦）——入口只取依赖/冻结类原因，其余留给归档子步签发后核验
        const entryReasons = action === 'child-deliver'
          ? (admEntry.reasons || [])
          : (admEntry.reasons || []).filter((r) => r.startsWith('dependency_unmet:') || r.startsWith('dependency_freeze:') || r.startsWith('delivery_freeze:'))
        if (admEntry.managed && !admEntry.allowed && entryReasons.length) entryBlocks.push({ phase, reasons: entryReasons, next: admEntry.next })
      }
      if (entryBlocks.length) {
        const all = [...new Set(entryBlocks.flatMap((b) => b.reasons))]
        // 复核 P2-B：文案只取依赖/冻结类原因对应的说明段（checkAdmission.next 含被过滤的轮次类段落，会误导「先经 flow done」）
        const depHints = [...new Set(entryBlocks.flatMap((b) => String(b.next || '').split('；').filter((seg) => /依赖未满足|受待决复评冻结|复评待确认|请先处理/.test(seg)).map((seg) => seg.replace(/^请先处理：/, ''))))]
        console.error(`❌ flow done 入口准入阻断（${all.join('、')}）：${depHints.join('；') || '依赖/冻结条件未满足'}`)
        console.error('   零副作用停止（未执行任何收口子步）；先补齐上游交付或核实父子关系账本后重跑。')
        process.exit(1)
      }
    } catch (e) {
      console.error(`❌ flow done 入口准入核验异常（${e.code || e.message}）：${e.message || e}——fail-closed 中止`)
      process.exit(1)
    }
  }
  // 极速模式读态（2026-10-14-thin-turbo-mode FR-02/D-007）：turbo && tier!=='thick' 双条件——
  // 升厚（distill 异态/verify 失败/--thick 起步）后 turbo 残留不短路厚档仪式，重入即恢复全量校验
  // turbo 双源（2026-10-23-turbo-docs-auto）：旗标档（--turbo 用户显式）原样；未开且仓主常设
  // 授权 turbo: docs-auto 时按面自动降档——面=changedFilesSinceBaseline（提交∪脏面）经
  // dirty_gate_ignore 前缀剔除（与 dirty 门同一残渣口径）后非空且无文件命中代码分类器
  // （quick-audit 单一源）。fail-closed：面空/含代码/读取或判定异常一律走全量（不静默降档）；
  // 升厚即失效对双源同效（tier=thick 关）。授权权在仓主（local.yaml 一行），agent 仍无法自选。
  const turboFlag = st.turbo === true && st.tier !== 'thick'
  let turbo = turboFlag
  let turboSource = turboFlag ? 'flag' : null
  if (!turbo && st.tier !== 'thick') {
    try {
      if (readFlowConfig(specBase, cwd).turboDocsAuto === true) {
        const { readDirtyGateIgnore } = await import('./flow-parity.js')
        const { CODE_PATH_SEGMENT_RE, CODE_EXTENSION_RE } = await import('./run/quick-audit.js')
        const ignorePfx = readDirtyGateIgnore(specBase, cwd)
        const face = (changedFilesSinceBaseline(cwd, st.baseline_commit) || [])
          .filter((f) => !ignorePfx.some((p) => f.startsWith(p)))
        const docsOnly = face.length > 0 && !face.some((f) => CODE_PATH_SEGMENT_RE.test(f) || CODE_EXTENSION_RE.test(f))
        if (docsOnly) {
          turbo = true
          turboSource = 'docs-auto'
          console.log(`⚡ turbo(docs-auto)：提交/冻结面纯文档（${face.length} 文件）——实测/评审/UI 探针按极速档跳过（授权源 local.yaml turbo: docs-auto；升厚即失效）`)
        }
      }
    } catch { /* 面判定异常 fail-closed 走全量 */ }
  }
  // 实测门 reason 的授权源标签（防文案漂移：docs-auto 档不得显示「用户显式触发」）
  const turboLabel = turboSource === 'docs-auto'
    ? 'local.yaml turbo: docs-auto 常设授权（提交/冻结面纯文档）'
    : `用户显式触发 ${st.turbo_since || '时点未记'}`
  // 归属收窄清单（2026-09-25-thin-dogfood-fixes 修复②）：baseline..HEAD 不分作者——并行会话在
  // start..done 之间的提交会混入本变更实测面与 FR 域路由。复用 verify 对账同款切分器：他侧显式
  // 声明（quick --files / design 清单）的文件剔除归他者；未声明文件保留（fail-closed 不因并行漏跑）。
  // ledger 门与 distill 的 deliverableFiles 单源走这里（此前 distill 直取 git diff 未切分）。
  const attributedChangedFiles = async () => {
    let files = changedFilesSinceBaseline(cwd, st.baseline_commit)
    try {
      const { splitOwnVsForeignDiffFiles } = await import('./foreign-declared.js')
      const { own, foreign } = splitOwnVsForeignDiffFiles(cwd, change, files, { specBase })
      if (foreign.length > 0) {
        console.log(`🔗 归属收窄：剔除 ${foreign.length} 个他侧声明文件（${foreign.slice(0, 5).map((x) => x.file).join(', ')}${foreign.length > 5 ? ' 等' : ''}）——不进本变更实测面与 FR 域路由`)
        return own
      }
    } catch { /* 切分失败 fail-closed 保留全量 */ }
    return files
  }
  // P0-4：验证输入清单摘要（归属快照绑定）——选测/验证/证据 meta 共用同一清单口径。
  // 2026-12-30-closeout-evidence-head-drift-immunity FR-04：文件面先经 filterOwnFaceFiles(mode='evidence') 再算指纹
  //（只剔明确他侧：foreign 提交归属 / 他会话 claim；ambiguous 与无 claim 的 dirty own 文件保留参与——宁多失效
  // 不漏失效），selection 摘要同用过滤后文件集——他侧并行提交/脏改不再使 inputManifestSha 漂移（它是交付面证据
  // 唯一 own 内容绑定），own 面文件内容/清单变化仍必然失效；ownership 缺失回退全量（fail-closed）。
  const computeInputManifestSha = async (files) => {
    try {
      const { computeVerificationFingerprint, filterOwnFaceFiles } = await import('./run/verify-input.js')
      const norm = filterOwnFaceFiles(files, ownershipSnap, { mode: 'evidence' }).files.sort()
      return computeVerificationFingerprint({
        cwd, files: norm, baselineCommit: st.baseline_commit,
        selection: { changeName: change, files: norm },
      }).composite
    } catch { return null }
  }
  // micro 证据 meta 现值复算（D-020@v2 / P0-2 P1-1 P1-2 返修）：plan 由「本次 --check 选择 ∪
  // 项目强制项（checks.<name>.required:true）」+ 执行前解析的实际 inferred 命令构成；dirtyFaceHash
  // 绑定 dirty 代码文件实际内容（非路径列表）；meta 四元组用于漂移判定。
  const computeMicroMetaNow = async () => {
    const { buildVerifyPlan, bindVerifyEvidenceMeta, digestChecksConfig, resolveChecksSelection, computeCodeDirtyFace, computeDepsFingerprint } = await import('./verify-plan.js')
    const { resolveVerifyInferredEntries } = await import('./verify-postcheck.js')
    const anchor = st.micro_anchor || {}
    const allChecks = readChecksConfigFromLocal(specBase, cwd)
    // 2026-12-24-micro-agent-experience：done --check <名> 与 start 时 anchor 声明同名合并去重——
    // 未知名经 resolveChecksSelection.errors → plan.errors 走既有「named 不可解析阻断」门
    const selectedNames = [...new Set([
      ...(Array.isArray(anchor.checks) ? anchor.checks : [])
        .filter((c) => c && c.source === 'named' && typeof c.name === 'string')
        .map((c) => c.name),
      ...(Array.isArray(namedChecks) ? namedChecks.filter((n) => typeof n === 'string' && n.trim()) : []),
    ])]
    const _sel = resolveChecksSelection({ checksConfig: allChecks, selectedNames })
    const checksConfig = _sel.effective
    const adHoc = [...new Set([
      ...((Array.isArray(anchor.checks) ? anchor.checks : []).filter((c) => c && c.source === 'ad-hoc' && typeof c.command === 'string').map((c) => c.command)),
      ...(Array.isArray(verifyCmds) ? verifyCmds.filter((s) => typeof s === 'string' && s.trim()) : []),
    ])]
    const _changedForPlan = await attributedChangedFiles()
    const inferred = resolveVerifyInferredEntries({ cwd, specBase, changeName: change, changedFiles: _changedForPlan })
    const plan0 = buildVerifyPlan({ inferred, checksConfig, adHoc, cwd })
    if (_sel.errors.length > 0) plan0.errors = [..._sel.errors, ...plan0.errors]
    // 同轮覆盖裁剪（2026-12-30-verify-plan-dedup-and-reuse FR-01）：required 项（ad-hoc/named）等价
    // 测试 runner 命令覆盖 inferred 测试文件时裁剪推断项自身命令（全覆 skipped / 部分覆仅剩余文件，
    // 留在推断项原执行通道内）；不可证明等价或命令过长原样不裁剪。excludedTestFiles 供 gate 同口径剔除。
    const { applySameRoundCoverage } = await import('./verify-plan-dedup.js') /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
    const _cov = applySameRoundCoverage({ items: plan0.items, inferred }) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
    const plan = { ...plan0, ...(_cov.changed ? { items: _cov.items, planHash: _cov.planHash } : {}), coverage: _cov.decisions } /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
    const inferredEff = _cov.changed ? _cov.inferred : inferred /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
    // 代码树内容指纹取代 commit 哈希（2026-12-30-verify-plan-dedup-and-reuse FR-04）：amend/merge 仅改提交
    // 元信息时 tree 不变 → 证据不失效；内容真变 tree 必变（fail-closed）。
    const { computeCodeTreeHash } = await import('./verify-code-identity.js') /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
    const head = computeCodeTreeHash({ cwd }) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
    const dirtyFaceHash = computeCodeDirtyFace({ cwd }).dirtyFaceHash /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
    const inputManifestSha = await computeInputManifestSha(_changedForPlan) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
    const meta = bindVerifyEvidenceMeta({ /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      plan, head, patchSha256: null, dirtyFaceHash, /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      anchorHash: sha256Text(JSON.stringify(st.micro_anchor || {})), /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      checksConfigHash: digestChecksConfig(checksConfig), /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      depsHash: computeDepsFingerprint({ cwd }), /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      inputManifestSha, /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
    }) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
    return { plan, inferred: inferredEff, checksConfig, adHoc, meta, inputManifestSha, coverage: _cov.changed ? _cov.decisions : [], excludedTestFiles: Array.isArray(_cov.excludedTestFiles) ? _cov.excludedTestFiles : [] } /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
  }
  // v3/普通轻量证据 meta 现值复算（2026-12-30-verify-evidence-final-consistency FR-02）：ledger 执行主路径、
  // ledger 重入失效预检、归档守卫二次对账、close-receipt 证据判定四处共用同一份计划+meta 计算单源
  // （口径与 ledger v3 分支既有公式逐字一致：同轮覆盖裁剪 + 代码树/脏面内容指纹 + 输入清单摘要 + 语义锚）。
  const computeV3VerifyMetaNow = async ({ log = false } = {}) => {
    const { buildVerifyPlan, bindVerifyEvidenceMeta, digestChecksConfig, resolveChecksSelection, computeCodeDirtyFace, computeDepsFingerprint } = await import('./verify-plan.js')
    const { resolveVerifyInferredEntries } = await import('./verify-postcheck.js')
    const { applySameRoundCoverage } = await import('./verify-plan-dedup.js')
    const { computeCodeTreeHash, semanticAnchorHash } = await import('./verify-code-identity.js')
    const _changedForPlan = await attributedChangedFiles()
    const _sel = resolveChecksSelection({ checksConfig: readChecksConfigFromLocal(specBase, cwd), selectedNames: [] })
    const checksConfig = _sel.effective
    const adHoc = Array.isArray(verifyCmds) ? verifyCmds.filter((s) => typeof s === 'string' && s.trim()) : []
    let inferred = resolveVerifyInferredEntries({ cwd, specBase, changeName: change, changedFiles: _changedForPlan })
    let plan = buildVerifyPlan({ inferred, checksConfig, adHoc, cwd })
    if (_sel.errors.length > 0) plan.errors = [..._sel.errors, ...(plan.errors || [])]
    const cov = applySameRoundCoverage({ items: plan.items, inferred })
    if (cov.changed) {
      plan = { ...plan, items: cov.items, planHash: cov.planHash }
      inferred = cov.inferred
      if (log) {
        for (const _d of cov.decisions) {
          if (_d.action === 'covered-skipped') console.log(`♻️ 同轮覆盖裁剪（去重）：${_d.name} 全部 ${_d.coveredFiles ? _d.coveredFiles.length : 0} 文件已由 ${_d.coveredBy} 覆盖——不重复执行`)
          else if (_d.action === 'covered-pruned') console.log(`♻️ 同轮覆盖裁剪（去重）：${_d.name} 的 ${_d.coveredFiles ? _d.coveredFiles.length : 0} 文件已由 ${_d.coveredBy} 覆盖，推断命令裁剪为剩余 ${_d.remainingFiles ? _d.remainingFiles.length : 0} 文件`)
        }
      }
    }
    plan = { ...plan, coverage: cov.decisions }
    const head = computeCodeTreeHash({ cwd })
    const dirtyFaceHash = computeCodeDirtyFace({ cwd }).dirtyFaceHash
    const inputManifestSha = await computeInputManifestSha(_changedForPlan)
    const meta = bindVerifyEvidenceMeta({
      plan, head, patchSha256: null, dirtyFaceHash,
      anchorHash: semanticAnchorHash(st.spec_baseline),
      checksConfigHash: digestChecksConfig(checksConfig),
      depsHash: computeDepsFingerprint({ cwd }),
      inputManifestSha,
    })
    return { plan, inferred, checksConfig, adHoc, errors: _sel.errors, meta, inputManifestSha, coverage: cov.decisions, excludedTestFiles: Array.isArray(cov.excludedTestFiles) ? cov.excludedTestFiles : [], changedFiles: _changedForPlan }
  }
  // 统一验证计划 inferred 角色结果 → gate 预计算注入（P0-3 / task-02 返修）：合入 named/ad-hoc
  // shell 的 inferred test/lint 命令已由计划执行（或确实 skipped），gate 侧不得重跑同命令；
  // 传入真实状态后 gate 仍照常跑 metrics / 路由等侧门（未配 checks 判定不变）。
  const buildPrecomputedInferredRoles = (inferred, evidence) => {
    const entries = Array.isArray(inferred) ? inferred : []
    const list = Array.isArray(evidence) ? evidence : []
    const roles = {}
    for (const ent of entries) {
      if (!ent || (ent.name !== 'test' && ent.name !== 'lint')) continue
      if (ent.presetStatus === 'skipped') {
        roles[ent.name] = {
          status: 'skipped', exitCode: null, durationMs: 0,
          command: null, reason: ent.presetReason || '未实测',
        }
        continue
      }
      const resolved = Array.isArray(ent.resolvedCommands) && ent.resolvedCommands.length > 0
        ? ent.resolvedCommands
        : (typeof ent.command === 'string' && ent.command ? [ent.command] : [])
      if (resolved.length === 0) continue
      const joined = resolved.length === 1 ? resolved[0] : resolved.join(' && ')
      const matches = list.filter((e) => e && (e.command === joined || resolved.includes(e.command)))
      if (matches.length === 0) {
        roles[ent.name] = { status: 'skipped', exitCode: null, durationMs: 0, command: null, reason: '验证计划未产生该角色证据' }
        continue
      }
      const failed = matches.find((e) => e.status === 'failed' || (e.status === 'executed' && e.exitCode !== 0))
      if (failed) {
        roles[ent.name] = {
          status: 'failed',
          exitCode: typeof failed.exitCode === 'number' ? failed.exitCode : 1,
          durationMs: typeof failed.durationMs === 'number' ? failed.durationMs : 0,
          command: failed.command || joined,
          reason: failed.error || failed.reason || `exit ${failed.exitCode}`,
        }
      } else {
        const passed = matches.find((e) => e.status === 'executed' && e.exitCode === 0)
        if (passed) {
          roles[ent.name] = {
            status: 'passed', exitCode: 0,
            durationMs: typeof passed.durationMs === 'number' ? passed.durationMs : 0,
            command: passed.command || joined, reason: null,
          }
        } else {
          roles[ent.name] = {
            status: 'skipped', exitCode: null,
            durationMs: typeof matches[0].durationMs === 'number' ? matches[0].durationMs : 0,
            command: matches[0].command || null,
            reason: matches[0].reason || 'skipped',
          }
        }
      }
    }
    return Object.keys(roles).length > 0 ? roles : null
  }
  // 混合通道预计算（D-041 返修）：adapter role 交给 gate 实跑；其余（preset skipped 或已合入
  // named/ad-hoc shell 并由统一计划先前执行）从已执行证据映射 precomputedRoles，防同命令重复执行。
  const buildGatePrecomputedRoles = (inferred, plan, evidence) => {
    const items = Array.isArray(plan) ? plan : (plan && Array.isArray(plan.items) ? plan.items : [])
    const adapterCommands = new Set(items
      .filter((i) => i && i.execChannel === 'adapter' && typeof i.command === 'string')
      .map((i) => i.command))
    const nonAdapterEntries = (Array.isArray(inferred) ? inferred : []).filter((ent) => {
      if (!ent || (ent.name !== 'test' && ent.name !== 'lint')) return false
      if (ent.presetStatus === 'skipped') return true
      const resolved = Array.isArray(ent.resolvedCommands) && ent.resolvedCommands.length > 0
        ? ent.resolvedCommands
        : (typeof ent.command === 'string' && ent.command ? [ent.command] : [])
      if (resolved.length === 0) return true
      const joined = resolved.length === 1 ? resolved[0] : resolved.join(' && ')
      return !(adapterCommands.has(joined) || resolved.some((c) => adapterCommands.has(c)))
    })
    return buildPrecomputedInferredRoles(nonAdapterEntries, evidence)
  }
  // micro 证据失效回滚（P0-2/P0-3）：旧证据与依赖它的下游子步一律作废（含 patch/review 等），
  // 自动勾选回滚，确保后续重验与重建冻结补丁——不复用陈旧 patch/证据。
  const invalidateMicroEvidenceState = async (reason) => {
    let unticked = false
    try {
      const { untickTasksMd } = await import('./flow-micro.js')
      const tp = join(changeDir, 'tasks.md')
      const md = readFileSync(tp, 'utf8')
      const back = untickTasksMd({ tasksMd: md })
      if (back !== md) { writeAtomicSync(tp, back); unticked = true }
    } catch { /* best-effort */ }
    const _clears = ['ledger', 'patch', 'risk-recheck', 'review', 'probes', 'distill', 'archive']
    const _patchSub = {}
    for (const k of _clears) _patchSub[k] = null
    writeFlowState(changeDir, {
      substeps: _patchSub,
      auto_ticked: null,
      autopilot_ticked: null,
      verify_plan: null,
      gate_summary: null,
      risk_recheck: null,
    })
    if (st.substeps) for (const k of _clears) st.substeps[k] = null
    st.auto_ticked = null
    st.verify_plan = null
    st.risk_recheck = null
    console.log(`⚠️ ${reason}——ledger 及下游失效 + auto_ticked 回滚${unticked ? '（tasks.md 已还原）' : ''}，本轮重跑`)
  }
  // ── ownership 快照解析（2026-12-31-flow-done-perf P1-10；原位于入口顶部）──
  // 便宜前置门（状态/legacy/审阅参数/--scope/spec 审批有效性/验收参数/受管子包准入）全部通过后
  // 才付昂贵归属解析（大仓 13-27s，blame 为主）；走输入签名缓存（resolveChangeOwnershipCached）：
  // 同输入重入跨进程复用落盘快照，任一输入变化失效重解析（fail-closed）。
  try {
    const { resolveChangeOwnershipCached: _resolveOwnershipCached } = await import('./change-ownership.js')
    // 2026-12-30-verify-plan-dedup-and-reuse：maxBlameLines 抬至 20000——主仓大文件（flow.js 7.8k 行、
    // verify-postcheck.js 5.4k 行）超默认 5000 帽会 degraded → hunk 归属缺失 → 冻结面误丢本变更 own hunk。
    const _ownRes = await _resolveOwnershipCached({ cwd, specBase, change, opts: { maxBlameLines: 20000 } })
    if (_ownRes && _ownRes.snapshot) ownershipSnap = _ownRes.snapshot
    try { _closeTrace?.cache('ownershipSnapshot', _ownRes && _ownRes.cached ? 'hit' : 'miss', _ownRes && _ownRes.cached ? null : (_ownRes && _ownRes.reason) || null) } catch { /* trace fail-open */ }
  } catch { ownershipSnap = null }
  try { _closeTrace?.mark('ownership') } catch { /* trace fail-open */ }
  // micro 证据漂移复验（序 0 入口预检，P0-2/P0-3）：统一评估（结构 + 状态 + 充分性 + meta 四元组）
  // 任一无效（failed/缺失/损坏/不充分/内容漂移）→ 失效重跑；auto_ticked 不能豁免真实性。
  // 2026-12-25-agent-efficiency-review-fix FR-03（D-005@v2）：跨轮按项复用——整单失效前先用既有证据按预期计划逐项算可复用集
  //（五条件 fail-closed，src/verify-reuse.js planVerifyReuse），ledger 子步执行时仅跑不可复用项；对账语义与独立全量门不变。
  let _pendingReuse = null
  let _priorVerifyPlan = null
  if (st.mode === 'micro' && st.substeps?.ledger === 'done') {
    let _evEarly = null
    try {
      // 2026-12-30-closeout-evidence-head-drift-immunity FR-01：micro 复核切交付面口径（evaluateDeliveryEvidence
      // 忽略全仓 head/dirtyFaceHash——并行他侧提交/脏改不误伤；own 交付变化由 inputManifestSha 兜底），保持严格充分性。
      const { evaluateDeliveryEvidence } = await import('./flow-state.js')
      const { plan, meta } = await computeMicroMetaNow()
      _evEarly = evaluateDeliveryEvidence({ verifyPlan: st.verify_plan, metaNow: meta, expectedPlan: plan })
      if (!_evEarly.ok) {
        _priorVerifyPlan = st.verify_plan
        const { planVerifyReuse } = await import('./verify-reuse.js')
        _pendingReuse = planVerifyReuse({ priorVerifyPlan: _priorVerifyPlan, expectedPlan: plan, metaNow: meta })
        const reusedNames = _pendingReuse.decisions.filter((d) => d.reused).map((d) => d.name)
        const rerunNames = _pendingReuse.decisions.filter((d) => !d.reused).map((d) => d.name)
        console.log(`♻️ 验证证据按项复用（计划/环境漂移只重跑受影响项）：可复用 ${reusedNames.length}/${_pendingReuse.decisions.length}${reusedNames.length ? `（${reusedNames.join('、')}）` : ''}；重跑 ${rerunNames.length}${rerunNames.length ? `（${rerunNames.join('、')}）` : ''}`)
      }
    } catch (e) {
      _evEarly = { ok: false, reasons: [`evidence_recheck_error:${(e && e.message) || e}`] }
    }
    if (!_evEarly.ok) await invalidateMicroEvidenceState(`micro 验证证据失效（${_evEarly.reasons.join('、')}）`)
  }
  // v3/普通轻量证据失效重验（2026-12-30-verify-evidence-final-consistency FR-02）：ledger 已 done 的
  // 重入按当前交付面重算计划+meta 并用统一判定对账（verify_plan 缺失 / 代码面/命令/输入/依赖任一漂移
  // 即失效）→ 重置 ledger 子步本轮重新验证；保留 verify_plan 供五条件按项复用（漂移项不判可复用）。
  // micro / 升档走各自既有复核（上文 + 升档段）；极速模式显式跳过实测不在此列。
  if (!turbo && st.mode !== 'micro' && !(st.escalated_from_micro && st.micro_anchor) && st.substeps?.ledger === 'done') {
    let _evV3Bp = null
    try {
      const { evaluateDeliveryEvidence } = await import('./flow-state.js')
      const _nowV3 = await computeV3VerifyMetaNow()
      _evV3Bp = evaluateDeliveryEvidence({ verifyPlan: st.verify_plan, metaNow: _nowV3.meta, expectedPlan: _nowV3.plan, allowAllSkipped: true })
      if (!_evV3Bp.ok) {
        const { planVerifyReuse } = await import('./verify-reuse.js')
        const _rV3 = planVerifyReuse({ priorVerifyPlan: st.verify_plan, expectedPlan: _nowV3.plan, metaNow: _nowV3.meta })
        const _rn = _rV3.decisions.filter((d) => d.reused).map((d) => d.name)
        const _rr = _rV3.decisions.filter((d) => !d.reused).map((d) => d.name)
        console.log(`⚠️ 验证证据已失效（${_evV3Bp.reasons.join('、')}）——交付文件在验证后发生变化或证据缺失，ledger 失效重验（本轮按项可复用 ${_rn.length}/${_rV3.decisions.length}${_rn.length ? `：${_rn.join('、')}` : ''}，重跑 ${_rr.length}${_rr.length ? `：${_rr.join('、')}` : ''}）`)
      }
    } catch (e) {
      _evV3Bp = { ok: false, reasons: [`evidence_recheck_error:${(e && e.message) || e}`] }
      console.log(`⚠️ 验证证据复核异常（${_evV3Bp.reasons.join('、')}）——按失效处理，ledger 失效重验`)
    }
    if (!_evV3Bp.ok) {
      try { writeFlowState(changeDir, { substeps: { ledger: null } }) } catch { /* best-effort */ }
      if (st.substeps) st.substeps.ledger = null
    }
  }
  let markDir = changeDir
  // 子步计时（micro 收据「各子步计时」MUST，仅 micro 写 flow-state 字段——v3 零新增字段）：每步耗时=距
  // 上一 mark 的墙钟毫秒；已 done 跳过的步骤沿用持久化值。
  let _substepClockAt = Date.now()
  const _substepTimings = { ...(st.substep_timings && typeof st.substep_timings === 'object' ? st.substep_timings : {}) }
  // patch 子步内部分段计时（2026-12-28-ownership-snapshot-slim FR-04）：签名比对/重解析/冻结计算/补丁构建
  // 四段墙钟——47s 收口实证约 21s 落在子步计时盲区；细分键（patch:sig/resolve/freeze/build）随 mark('patch')
  // 入 substep_timings（micro 落盘，v3 thin 零新增字段不受影响），回执「子步计时」表可定位耗时段
  const _patchSeg = {}
  const mark = (k) => {
    const _nowMs = Date.now()
    try { _closeTrace?.mark(k) } catch { /* trace fail-open */ }
    if (st.mode === 'micro') {
      _substepTimings[k] = Math.max(0, _nowMs - _substepClockAt)
      writeFlowState(markDir, { substeps: { [k]: 'done' }, substep_timings: { ..._substepTimings } })
    } else {
      writeFlowState(markDir, { substeps: { [k]: 'done' } })
    }
    _substepClockAt = _nowMs
    doneList.push(k)
  }
  // 契约对账 items（2026-11-29-flow-entry-table-acceptance）：contract 子步算出后供 acceptance
  // 子步验收清单并入「需人判」行（断点续时从本子步重算，不持久化中间态）。
  let contractItemsForAcceptance = []
  // 验收门代别判定面（D-011/D-012）：预检块填充，acceptance 权威子步同源消费。
  let closeoutAnchor = null
  let closeoutDesignExists = false
  // 验收清单渲染单一源（D-001@v1 FR-09）：入口表逐行「☐ 入口 → 预期行为」+ 低行标注 +
  // 契约需人判行并入 + 全豁免文案（验收面=成功标准 N 条）。预检 finding 与权威子步共用。
  const { parseEntryTable: parseEntryTableDone, isEntryTableGeneration: isEntryGenDone } = await import('./entry-table.js')
  // 契约需人判行渲染单一源（2026-12-03-closeout-guidance-polish FR-04）：行为类折叠一行计数——
  // 与入口表「入口 → 预期行为」语义重叠且 📋 契约对账段已逐行显示，逐行并列是三重重复。
  const { renderManualContractLines } = await import('./contract-reconcile.js')
  const populateContractItemsForAcceptance = async () => {
    if (contractItemsForAcceptance.length > 0) return
    try {
      const { reconcileContract } = await import('./contract-reconcile.js')
      let anchor = null
      try { anchor = JSON.parse(readFileSync(runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`), 'utf8'))?.anchor } catch { /* 无 ledger */ }
      const dText = existsSync(join(changeDir, 'design.md')) ? readFileSync(join(changeDir, 'design.md'), 'utf8') : ''
      const rec = reconcileContract({ designText: dText, anchor, cwd })
      if (rec.enabled) contractItemsForAcceptance = rec.items
    } catch { /* best-effort：清单合并契约行失败不阻断 */ }
  }
  const renderAcceptanceChecklist = (anchor) => {
    console.error(`   ── 验收清单（入口 × 预期行为）──`)
    try {
      const dText = existsSync(join(changeDir, 'design.md')) ? readFileSync(join(changeDir, 'design.md'), 'utf8') : ''
      const { applicable, rows } = parseEntryTableDone(dText)
      if (!applicable && rows.length === 0) {
        const n = Array.isArray(anchor?.criteria) ? anchor.criteria.length : 0
        console.error(`   ☐ 入口表全豁免，验收面=成功标准 ${n} 条（逐条核对交付是否达成）`)
      } else {
        for (const r of rows) {
          console.error(`   ☐ ${r.entry} → ${r.behavior}${r.certainty === '低' ? `（低确定性·依据：${r.basis || '未填'}）` : ''}`)
        }
      }
      for (const l of renderManualContractLines(contractItemsForAcceptance)) console.error(l)
    } catch { /* 清单渲染异常不阻断门——三态说明仍输出 */ }
  }
  const doneList = []
  let riskGapAcceptedThisCall = false
  const skip = (k) => { doneList.push(`${k}(skip)`) }
  let reviewOutcome = null
  let gateSummaryText = null
  // 模块对账面（2026-10-12-thin-module-gate-and-feed）：patch 子步算出后供 distill 回写消费；
  // 断点续跑 patch 已 done 时从 change-patch.json files[] 回读重算（单一时点口径，不随图回写漂移）
  let moduleScope = null
  let changelogAppended = []
  // 遥测单点（2026-09-25-thin-parity-assets 修评审 P2①：失败路径 exit 前也要落账——校准信号
  // 不许在失败面丢失；成功收口走函数末尾同款记录，失败面只多不少）
  const appendTelemetry = (review) => {
    try {
      appendFileSync(runtimeTempPath(runtimeRoot, 'flow-telemetry.jsonl'), JSON.stringify({
        ts: new Date().toISOString(), change, protocolCalls: 2,
        draftAmendments: st.edit_ratio != null ? 1 : 0, editRatio: st.edit_ratio ?? null,
        routeHint: st.route_hint ?? null, tier: st.tier, upgraded: st.upgrade_reason ?? null,
        // 批准通道遥测（2026-10-12-approve-channel-attest）：与收口回显同源取值，校准
        // unattested/agent-self 占比用（dogfood 实证留痕不可区分 → 通道可聚合）。
        approveChannel: approveChannelOf(st),
        review,
      }) + '\n', 'utf8')
    } catch { /* 遥测 best-effort */ }
  }
  const reportMidFail = (failed) => {
    console.error(`❌ flow done 中断于子步「${failed}」。已完成：${doneList.length ? doneList.join('、') : '（无）'}；待办：${remainingSubstepsAtFail({ snapshotSubsteps: st.substeps, doneList, failed }).join('、') || '（无）'}`)
    console.error('   重入：修复后重跑同一条命令——已完成子步幂等跳过，从断点续（半态可重入不可假绿：归档子步未完成前 change 仍 active）')
  }
  // ── 验证失败诊断（2026-12-30-verify-failure-diagnosis）：首次失败输出即含失败项/用例/位置/错误/证据/
  //    复现/恢复；flow-state 写 verify_failure 摘要供 next / flow status / --json 只读同源消费。
  const _pickVerifyDiagnosis = ({ evidenceList = [], gateObj = null } = {}) => {
    const diags = []
    const seen = new Set()
    const addDiag = (d) => { if (d && typeof d === 'object' && !seen.has(d)) { seen.add(d); diags.push(d) } }
    for (const e of Array.isArray(evidenceList) ? evidenceList : []) addDiag(e && e.diagnosis)
    if (gateObj && typeof gateObj === 'object') {
      for (const k of ['test', 'lint', 'metrics', 'metricsRoutes']) {
        const r = gateObj[k]
        if (r && r.status === 'failed') addDiag(r.diagnosis)
      }
    }
    if (diags.length === 0) return null
    let diag
    if (diags.length === 1) diag = diags[0]
    else {
      const items = diags.flatMap((d) => (Array.isArray(d.items) ? d.items : []))
      const passed = diags.flatMap((d) => (Array.isArray(d.passed_items) ? d.passed_items : []))
      const first = diags[0]
      diag = {
        schema: typeof first.schema === 'number' ? first.schema : 1,
        change: first.change ?? change ?? null,
        run_id: diags.find((d) => d.run_id)?.run_id ?? null,
        ran_at: diags.find((d) => d.ran_at)?.ran_at ?? null,
        summary: `${items.map((i) => i.name).join('+')} 失败（${items.reduce((n, i) => n + (i.failures_total || 0), 0)} 失败）`.slice(0,400),
        items,
        passed_items: passed,
        attribution: first.attribution || { verdict: 'unknown', confidence: 'unknown', evidence: [] },
      }
    }
    // 已通过项补齐（2026-12-30-verify-failure-diagnosis）：单角色 diagnosis 只含自身通过项——
    // 从同轮 evidence / gate 结果补上其余通过角色（如 test 失败时 lint 已通过），不改原对象。
    try {
      const passed = Array.isArray(diag.passed_items) ? [...diag.passed_items] : []
      const seenNames = new Set(passed.map((p) => p && p.name))
      const addPassed = (name, command) => { if (name && !seenNames.has(name)) { seenNames.add(name); passed.push({ name, command: command ?? null }) } }
      for (const e of Array.isArray(evidenceList) ? evidenceList : []) {
        if (e && e.status === 'executed' && e.exitCode === 0) addPassed(e.name, e.command)
      }
      if (gateObj && typeof gateObj === 'object') {
        for (const k of ['test', 'lint', 'metrics', 'metricsRoutes']) {
          const r = gateObj[k]
          if (r && (r.status === 'passed' || r.status === 'executed') && (r.exitCode == null || r.exitCode === 0)) addPassed(k, r.command)
        }
      }
      if (passed.length !== (Array.isArray(diag.passed_items) ? diag.passed_items.length : 0)) {
        diag = { ...diag, passed_items: passed }
      }
    } catch { /* 通过项补齐 best-effort */ }
    return diag
  }
  const _reasonCodeFor = (names = []) => (names.includes('lint') && !names.includes('test')) ? 'verify_lint_failed' : 'verify_test_failed'
  const reportVerifyFailure = async ({ evidenceList = [], gateObj = null, reasonCode = 'verify_test_failed', reason = '', missing = [] } = {}) => {
    let summary = null
    try {
      const { formatVerifyFailureLines, summarizeVerifyFailure } = await import('./verify-diagnosis.js')
      const diag = _pickVerifyDiagnosis({ evidenceList, gateObj })
      if (diag) {
        for (const line of formatVerifyFailureLines(diag, { change, resumeCommand: `sillyspec flow done --change ${change}` })) console.error(line)
        summary = summarizeVerifyFailure(diag)
        if (summary) {
          try {
            const { appendVerifyFailureHistory } = await import('./flow-state.js')
            const _prevSt = readFlowState(changeDir) || {}
            const _hist = appendVerifyFailureHistory(_prevSt, summary)
            writeFlowState(changeDir, {
              verify_failure: summary,
              ...(_hist.length > 0 ? { verify_failure_history: _hist } : {}),
              gate_summary: null,
            })
          } catch { /* 摘要落盘 best-effort */ }
        }
      }
    } catch { /* 诊断渲染失败不影响阻断与退出码 */ }
    try {
      await emitFlowBlock({ change, reasonCode, reason: String(reason || '').slice(0, 300), missing, json: _doneJson, extra: summary ? { verify_failure: summary } : null, cwd })
    } catch { /* 尾块失败不影响既有阻断输出 */ }
    return summary
  }

  // P1-2 FR-03：非阻断提醒收集（供 collectCloseoutPreflight advisories 去重合并——同 message 合并为一条）
  const _preflightAdv = []
  // ⓪ 交付边界独立只读复核（task-05 / FR-01 / D-003@v1）：每次 flow done 必执行——前置于 substeps.artifacts==='done'
  //    判定，不受断点续跑 / v1 非 v2 轨 / --autopilot 绕过。普通单目标零文件直接跳过；存在提案/账本时核对：
  //    无拆分态（轻量道不承载，引导 --upgrade-thick）、无待确认/复评、结构合法、批准基线后无承诺级漂移。严格零写盘。
  {
    const _bg = await flowBoundaryGateCheck({ changeDir, change, cwd, specBase })
    if (_bg.violations.length > 0) {
      console.error(`❌ 交付边界复核拒收（flow done 前置，独立于续跑/autopilot/v1 轨；${_bg.violations.length} 处）：`)
      for (const v of _bg.violations) console.error(`   - ${v}`)
      console.error(`   出路：拆分态回完整流程（sillyspec run brainstorm --change ${change}）或用户显式 run <stage> --upgrade-thick；结构非法修 delivery-proposal.json；账本损坏人工核实（勿手改绕过）。`)
      reportMidFail('boundary')
      process.exit(1)
    }
    for (const a of _bg.advisories) {
      _preflightAdv.push({ id: 'delivery-boundary', message: `[交付边界] ${a}` })
    }
  }

  // ① artifacts：工件校验（双轨：v2 纯 markdown=文档↔锚对比+spec 断点机器门；v1 指纹=三态拒收）
  //    + 设计记录空槽拒收（v1；v2 的四节空答在 verifyThinDocsV2 内）。纯文档检查前置于实测门，
  //    秒级失败秒级返工。
  if (st.substeps?.artifacts === 'done') { skip('artifacts') } else {
    const { verifyFlowDrafts, verifyDesignRecordFilled } = await import('./flow-draft.js')
    // 头脑风暴预段设计豁免判定前置（v2 以 skipDesign 透传；v1 分支保留原日志）
    const adoptedDesign = st.adopted_from === 'brainstorm' && existsSync(join(changeDir, 'design.md'))
    let dTextArt = ''
    try { dTextArt = readFileSync(join(changeDir, 'design.md'), 'utf8') } catch { /* 无 design */ }
    const effArt = await v3EffectiveRelevant(st, dTextArt)
    const r = verifyFlowDrafts({ changeDir, change, runtimeRoot, skipDesign: adoptedDesign, specBaseline: st.doc_protocol === 'v3' ? st.spec_baseline : null, effectiveRelevant: effArt })
    if (r.applicable && r.schema === 3) {
      for (const p of r.repairs || []) console.log(`🔧 [design 问题行机器回填] ${p}`)
      if (r.violations.length > 0) {
        const drift = r.violations.some((v) => /spec_baseline/.test(v))
        if (drift) {
          try { writeFlowState(changeDir, { spec_approved: false, spec_baseline_drift: true }) } catch { /* best-effort */ }
          console.error('❌ v3 已批准正文被修改（spec_baseline_drift）——已清空 spec_approved；用户重新批准后建立新基线：sillyspec flow approve --change ' + change)
        }
        console.error(`❌ 工件校验拒收（v3 文档规范/基线）：`)
        for (const v of r.violations) console.error(`   - ${v}`)
        reportMidFail('artifacts')
        process.exit(1)
      }
      if (adoptedDesign) console.log('ℹ️ 头脑风暴预段设计在场——豁免 design 约束门（adopted_from=brainstorm）')
      if (!specApprovalValid(st)) {
        console.error('❌ spec 断点未批准：批准是动码前置义务——先 sillyspec flow approve --change ' + change + '（或用户显式 --autopilot）')
        await emitFlowBlock({ change, reasonCode: 'spec_not_approved', reason: 'spec 断点未批准：批准是动码前置义务', missing: ['spec 批准留痕（flow approve 或用户显式 --autopilot）'] })
        reportMidFail('artifacts')
        process.exit(1)
      }
      if ((st.autopilot || st.spec_approved) && st.doc_protocol === 'v3' && !st.spec_baseline && dTextArt) {
        try {
          const b = await buildV3SpecBaseline(dTextArt, st.autopilot ? 'first-artifacts' : 'approve', st.spec_approved_by || 'autopilot')
          writeFlowState(changeDir, { spec_baseline: b })
          st.spec_baseline = b
        } catch { /* best-effort */ }
      }
    } else if (r.applicable && r.schema === 2) {
      // v2 纯 markdown 轨（2026-10-04-thin-docs-v2）：violations 拒收 → 漂移 advisory → spec 断点机器门
      // 问题行机器回填留痕（2026-10-13-design-question-autorepair）：先于拒收渲染（评审 P3 清偿：
      // 混合拒收场景回填已落盘，若渲染在 exit(1) 之后则留痕不可达且幂等重跑后永久丢失）。
      for (const p of r.repairs || []) console.log(`🔧 [design 问题行机器回填] ${p}`)
      if (r.violations.length > 0) {
        console.error(`❌ 工件校验拒收（v2 文档↔锚对比）：`)
        for (const v of r.violations) console.error(`   - ${v}`)
        reportMidFail('artifacts')
        process.exit(1)
      }
      for (const a of r.advisories) {
        _preflightAdv.push({ id: 'post-guard-drift', message: `[门柱漂移 advisory] ${a}` })
      }
      if (adoptedDesign) console.log('ℹ️ 头脑风暴预段设计在场——豁免 design 四节槽门（adopted_from=brainstorm，设计承诺以 brainstorm design 为准）')
      // spec 断点机器门（FR-06/FR-07，护栏#2 零 prompt 劝说——advisory 断点在 0/12 勾选类事故
      // 实证下无牙；v2 起批准是收口硬前提，autopilot 是用户显式豁免通道）
      if (!specApprovalValid(st)) {
        console.error(`❌ spec 断点未批准：批准是动码前置义务（不是收口补救动作）——本变更缺方案确认留痕`)
        console.error(`   补批通道（留痕可审计）：用 AskUserQuestion 把 FR 条目+design 四节摘要与选项（批准/需要调整/否决）呈现给用户，用户批准后由用户运行：`)
        console.error(`     sillyspec flow approve --change ${change} [--user-confirmed|--self-approved]`)
        console.error(`   或用户显式豁免（须用户授权，非 agent 自选）：重跑 flow start --change ${change} --autopilot（声明留痕）`)
        await emitFlowBlock({ change, reasonCode: 'spec_not_approved', reason: 'spec 断点未批准：批准是动码前置义务（不是收口补救动作）——本变更缺方案确认留痕', missing: ['方案确认留痕：用户运行 flow approve，或用户显式 --autopilot 豁免'] })
        reportMidFail('artifacts')
        process.exit(1)
      }
      // 批准通道回显（2026-10-12-approve-channel-attest）：channel 是审计面第一公民——agent-self
      // 与 unattested 醒目（dogfood 实证：用户真批转述与 agent 自批在留痕层面曾不可区分）。
      if (st.autopilot) {
        console.log('🔑 spec 断点：autopilot 显式豁免（用户授权自主跑到底）')
      } else {
        const _ch = approveChannelOf(st)
        const _warn = _ch === 'agent-self' || _ch.startsWith('unattested')
        // 评审 P3② 清偿：翻越语只在 superseded 戳在场时陈述——并发窄窗混合态（approved 真 +
        // 拒绝未翻越）不得假称「已显式再确认」，按状态异常如实告警。
        const _rej = st.spec_rejected_reason
          ? (st.spec_rejected_superseded_at
            ? `（曾拒绝：${String(st.spec_rejected_reason).slice(0, 60)}→显式再确认翻越）`
            : `（⚠️ 存在未翻越拒绝记录（spec_rejected 未 superseded）——状态异常，请核查 flow-state）`)
          : ''
        console.log(`${_warn ? '⚠️' : '🔑'} spec 断点批准留痕：channel=${_ch}｜by=${st.spec_approved_by || '?'}${_rej}`)
      }
    } else {
      if (r.applicable && r.violations.length > 0) {
        console.error(`❌ 工件校验拒收（机器稿指纹三态）：`)
        for (const v of r.violations) console.error(`   - ${v}`)
        reportMidFail('artifacts')
        process.exit(1)
      }
      if (adoptedDesign) {
        console.log('ℹ️ 头脑风暴预段设计在场——豁免 design 四节槽门（adopted_from=brainstorm，设计承诺以 brainstorm design 为准）')
      } else {
        const dr = verifyDesignRecordFilled({ changeDir })
        if (dr.applicable && dr.emptySlots.length > 0) {
          console.error(`❌ 设计记录未作答：design.md 有 ${dr.emptySlots.length} 个空 AGENT 槽（${dr.emptySlots.join('、')}）`)
          console.error(`   每节至少写一行（小改动可写「不适用：<理由>」）——设计承诺是评审与 FR 对账的锚点，空槽=承诺未落盘`)
          console.error(`   恢复指引：槽标记（<!--AGENT:槽N）被删时，骨架原文永存于 .runtime/state/draft-ledger-${change}.json 的 files["design.md"].text（draft-ledger 机器稿首版永存——2026-10-23 实证修正：step-guides/ 只有阶段指引，从未缓存 flow design 骨架，旧指引指向不存在的缓存）；从 ledger 取槽标记与问题行原样补回（作答放问题行之后——槽在问题行前会被当成答案）；或删 design.md 后重入 flow start 补生成（criteria 从 proposal 回提，注意会重置为骨架态）`)
          reportMidFail('artifacts')
          process.exit(1)
        }
      }
    }
    mark('artifacts')
  }

  // ①.5 contract：接口契约节动词前缀行对账（2026-11-29-flow-entry-table-acceptance D-002@v2/D-009@v2）。
  // 代别判定 isContractFormatGeneration（存量自由文本 anchor 跳过零影响）；四类动词行 git grep
  // --untracked -F -e 对账（异常/超时行级 fail-closed 归 manual 不折叠 0 命中——R-13）；.md 命中
  // 归人判（用户 B-08 裁决）；drift>0 未签收阻断可 --accept-contract-drift 留痕续跑；turbo 降 advisory。
  if (st.substeps?.contract === 'done') {
    skip('contract')
  } else {
    try {
      const { reconcileContract } = await import('./contract-reconcile.js')
      let anchor = null
      try { anchor = JSON.parse(readFileSync(runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`), 'utf8'))?.anchor } catch { /* 无 ledger→存量跳过 */ }
      const dText = existsSync(join(changeDir, 'design.md')) ? readFileSync(join(changeDir, 'design.md'), 'utf8') : ''
      const rec = reconcileContract({ designText: dText, anchor, cwd })
      if (!rec.enabled) {
        console.log(`ℹ️ 契约对账跳过：本变更立项于契约对账机制之前（anchor 契约节无动词前缀格式）——存量零影响`)
      } else {
        contractItemsForAcceptance = rec.items
        const doneItems = rec.items.filter((i) => i.verdict === 'done')
        const driftItems = rec.items.filter((i) => i.verdict === 'drift')
        const manualItems = rec.items.filter((i) => i.verdict === 'manual')
        console.log(`📋 契约对账：做了 ${doneItems.length} / 偏离 ${driftItems.length} / 需人判 ${manualItems.length}`)
        for (const m of manualItems) console.log(`   🙋 [${m.kind}] ${m.symbol}${m.note ? `——${m.note}` : ''}`)
        if (driftItems.length > 0) {
          const signed = st.accept_contract_drift
          if (signed) {
            console.log(`ℹ️ 契约偏离 ${driftItems.length} 项已签收（accept_contract_drift @${signed.at || '?'} by ${signed.by || '?'}）——按签收续跑`)
          } else if (turbo) {
            console.warn(`⚠️ 契约偏离 ${driftItems.length} 项（turbo 降 advisory 不阻断）：${driftItems.map((d) => `[${d.kind}]${d.symbol}${d.path ? `@${d.path}` : ''}`).join('、')}`)
          } else if (acceptContractDrift) {
            let by = 'user'
            try { const { resolveSessionIdentity } = await import('./progress.js'); by = (resolveSessionIdentity({ cwd }) || {}).session || 'user' } catch { /* 身份降级 */ }
            writeFlowState(changeDir, { accept_contract_drift: { at: new Date().toISOString(), by } })
            console.log(`✍️ 契约偏离 ${driftItems.length} 项已按 --accept-contract-drift 签收留痕（by=${by}）——续跑`)
          } else {
            for (const d of driftItems) {
              console.error(`   ❌ [${d.kind}] ${d.symbol}${d.path ? ` @${d.path}` : ''}${d.note ? `——${d.note}` : ''}${Array.isArray(d.hits) && d.hits.length ? `（命中：${d.hits.slice(0, 5).join('、')}${d.hits.length > 5 ? ' 等' : ''}）` : ''}`)
            }
            console.error(`❌ 契约偏离 ${driftItems.length} 项——实现与 design「接口契约」节不一致（偏离阻断）。修复实现或契约后重跑；确需带偏离收口：sillyspec flow done --change ${change} --accept-contract-drift（留痕 accept_contract_drift 可审计）`)
            reportMidFail('contract')
            process.exit(1)
          }
        }
      }
    } catch (e) {
      console.warn(`⚠️ 契约对账异常跳过（fail-open 留痕）：${e?.message || e}——行级 grep 异常已在 reconcileContract 内归 manual，此处为模块级故障兜底`)
    }
    mark('contract')
  }

  // ② ledger：P2 账本对账+亲测（runQuickTestLintGate 同源：账本优先→真跑→recordTestLedger 落账）
  // micro 断点续补勾（D-017@v2）：ledger 已 done 时以 verify_plan.items + meta 四元组一致性为唯一依据
  // 幂等补勾；证据不可补勾则 ledger 失效重跑。
  let _microIdempotentTick = false
  if (st.mode === 'micro' && st.substeps?.ledger === 'done') {
    let _evBp = null
    try {
      const { evaluateDeliveryEvidence } = await import('./flow-state.js') /* 2026-12-30-closeout-evidence-head-drift-immunity FR-01：交付面口径 */
      const { plan, meta } = await computeMicroMetaNow()
      _evBp = evaluateDeliveryEvidence({ verifyPlan: st.verify_plan, metaNow: meta, expectedPlan: plan })
      if (!_evBp.ok && !_pendingReuse) {
        _priorVerifyPlan = st.verify_plan
        const { planVerifyReuse } = await import('./verify-reuse.js')
        _pendingReuse = planVerifyReuse({ priorVerifyPlan: _priorVerifyPlan, expectedPlan: plan, metaNow: meta })
      }
    } catch (e) {
      _evBp = { ok: false, reasons: [`evidence_recheck_error:${(e && e.message) || e}`] }
    }
    const cur = readFlowState(changeDir) || {}
    if (!_evBp.ok) {
      // P0-3：auto_ticked 已置位也不能豁免失效/失败/损坏/不充分证据——一律失效重跑
      await invalidateMicroEvidenceState(`micro ledger 已 done 但证据不可用（${_evBp.reasons.join('、')}）`)
    } else if (!cur.auto_ticked) {
      _microIdempotentTick = true
    }
  }
  // 升档后验证证据复核（2026-12-30-micro-escalation-precheck-recovery FR-04）：micro 升档 v3 时保留的 verify_plan
  // 若仍满足五条件（micro_anchor 保留、代码面/命令/输入未变）→ ledger 直接复用不重跑（流程切换不一律重跑）；
  // 交付面/代码变化致证据失效 → 重置 ledger 及下游并按项复用（planVerifyReuse）只重跑受影响项。
  let _escalatedReuse = null
  if (st.mode !== 'micro' && st.escalated_from_micro && st.substeps?.ledger === 'done') {
    try {
      const { evaluateDeliveryEvidence } = await import('./flow-state.js') /* 2026-12-30-closeout-evidence-head-drift-immunity FR-01：升档复核同交付面口径 */
      const { plan, meta } = await computeMicroMetaNow()
      const _evEsc = evaluateDeliveryEvidence({ verifyPlan: st.verify_plan, metaNow: meta, expectedPlan: plan })
      if (_evEsc.ok) {
        console.log('♻️ 升档后复用既有验证证据：verify_plan 五条件核对通过（代码面/命令/输入未变），ledger 不重跑')
      } else {
        const { planVerifyReuse } = await import('./verify-reuse.js')
        _escalatedReuse = planVerifyReuse({ priorVerifyPlan: st.verify_plan, expectedPlan: plan, metaNow: meta })
        const _rn = _escalatedReuse.decisions.filter((d) => d.reused).map((d) => d.name)
        const _rr = _escalatedReuse.decisions.filter((d) => !d.reused).map((d) => d.name)
        writeFlowState(changeDir, { substeps: { ledger: null, patch: null, acceptance: null, 'risk-recheck': null, review: null } })
        if (st.substeps) { st.substeps.ledger = null; st.substeps.patch = null; st.substeps.acceptance = null; st.substeps['risk-recheck'] = null; st.substeps.review = null }
        console.log(`⚠️ 升档后验证证据失效（${_evEsc.reasons.slice(0, 4).join('、')}）——ledger 及下游失效重跑；按项复用 ${_rn.length}/${_escalatedReuse.decisions.length}${_rn.length ? `（${_rn.join('、')}）` : ''}，重跑 ${_rr.length}${_rr.length ? `（${_rr.join('、')}）` : ''}`)
      }
    } catch { /* 校验异常 fail-safe：按既有跳过（不新造阻断面） */ }
  }
  if (st.substeps?.ledger === 'done') {
    skip('ledger')
    if (_microIdempotentTick) {
      try {
        const { autoTickAfterGate } = await import('./flow-micro.js')
        const _t = autoTickAfterGate({ changeName: change, cwd, specBase, runtimeRoot })
        console.log(`♻️ micro 幂等补勾：verify_plan.items + meta 一致 → 补勾 ${_t.total} 格 + auto_ticked`)
      } catch { /* best-effort */ }
    }
    // 实测面回填（2026-09-25-thin-r16-patches 修复③：断点续跑收口的回执不失忆——review 回填同族；
    // 2026-12-30-verify-evidence-final-consistency FR-01：flow-state 当前 gate_summary 优先，仅缺失才回落 verify-runs）
    if (!gateSummaryText) {
      try {
        const { backfillGateSummary, pickResumeGateSummary } = await import('./flow-parity.js')
        let _stGate = null
        try { _stGate = (readFlowState(changeDir) || {}).gate_summary || null } catch { /* 无 flow-state 记录 */ }
        const _bf = _stGate ? null : backfillGateSummary(runtimeRoot, change)
        gateSummaryText = pickResumeGateSummary({ stGateSummary: _stGate, backfill: _bf })
      } catch { /* 回填 best-effort */ }
    }
  } else {
    const { runQuickTestLintGate } = await import('./run/quick-audit.js')
    const changedFiles = await attributedChangedFiles()
    let _explicitAttrBlocked = [] /* 2026-12-30-closeout-evidence-head-drift-immunity：显式项归属阻断结论（fail 出口渲染） */
    let _explicitVerdicts = [] /* 2026-12-30-closeout-evidence-head-drift-immunity：显式项归属放行结论（gate_summary 并入，micro/v3 共用） */
    // 显式 shell 验证项（--verify ad-hoc / --check named）失败归属（2026-12-30-closeout-evidence-head-drift-immunity FR-03）：
    // 失败项先经 explicit-attribution 对照编排（subject' HEAD 主干快照 / 基线-only / revert-own → classifyVerifyFailure）；
    // allowed（B/C）→ 证据映射 executed ∧ exit 0 + attributionAllowed/Verdict（adapter P0-4 同款口径），归属留痕
    // verify-runs/<ts>/attribution.json；A/D/E/F → 打印归属行与处置提示后由既有失败出口阻断。micro / v3 两分支共用。
    const attributeExplicitFailures = async ({ evidence, plan, gate }) => {
      const planItems = Array.isArray(plan && plan.items) ? plan.items : []
      const shellNames = new Set(planItems.filter((it) => it && it.execChannel === 'shell').map((it) => it.name))
      const failedExplicit = (Array.isArray(evidence) ? evidence : []).filter((e) => e && e.status === 'failed' && shellNames.has(e.name))
      if (failedExplicit.length === 0) return { allowed: [], blocked: [] }
      const { attributeExplicitVerifyFailure } = await import('./run/explicit-attribution.js')
      const { formatAttributionLines } = await import('./run/verify-attribution.js')
      let runtimeRoot = null
      try { const { resolveRuntimeRoot } = await import('./run/shared.js'); runtimeRoot = resolveRuntimeRoot(null, specBase) } catch { runtimeRoot = null }
      const allowed = []
      const blocked = []
      for (const e of failedExplicit) {
        const item = planItems.find((it) => it && it.name === e.name) || null
        if (!item) continue
        console.log(`🔎 显式验证项失败归属（${e.name}）：提取失败签名并构建对照快照（仅失败路径付费；对照命令在快照内执行）…`)
        let r = null
        try {
          r = await attributeExplicitVerifyFailure({
            cwd, specBase, runtimeRoot, changeName: change, baselineCommit: st.baseline_commit,
            ownership: ownershipSnap, freezeDirty: freezeDirty === true, files: changedFiles,
            acceptedGapFiles: _acceptedGapFilesForVerify(),
            item, evidence: e, testResultPath: gate && gate.test && gate.test.resultPath ? gate.test.resultPath : null,
          })
        } catch (err) {
          r = { attempted: true, attribution: { verdict: 'F', allowed: false, reason: `归属编排异常：${(err && err.message) || err}` } }
        }
        const a = r && r.attribution ? r.attribution : null
        if (a) for (const line of formatAttributionLines(a)) console.log(`   ${line}`)
        if (a && a.allowed === true) {
          Object.assign(e, { status: 'executed', exitCode: 0, attributionAllowed: true, attributionVerdict: a.verdict, attributionReason: a.reason })
          allowed.push({ name: e.name, verdict: a.verdict })
        } else {
          blocked.push({ name: e.name, verdict: a ? a.verdict : 'F', reason: a ? a.reason : '归属未返回结论' })
        }
      }
      return { allowed, blocked }
    }
    if (st.mode === 'micro') {
      // micro 收口 ledger 子步固定序（D-017@v2 / D-018@v2 / D-028@v1 / D-029@v1）：
      // 充分性预判 → runVerifyPlan 执行 → required 非零/不可执行阻断 → 后置充分性判定 →
      // 证据 + meta 四元组先写 flow-state → substeps.ledger=done → 自动翻格 → 后置完成态校验。
      const { runVerifyPlan, assessVerifySufficiency } = await import('./verify-plan.js')
      const { verifyPlanRunnerAdapter } = await import('./run/quick-audit.js')
      const { autoTickAfterGate } = await import('./flow-micro.js')
      const _meta = await computeMicroMetaNow()
      const _testStrategy = readTestStrategyFromLocal(specBase, cwd)
      const _plan = _meta.plan
      if (Array.isArray(_meta.coverage) && _meta.coverage.length > 0) { /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
        for (const _d of _meta.coverage) { /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
          if (_d.action === 'covered-skipped') console.log(`♻️ 同轮覆盖裁剪（去重）：${_d.name} 全部 ${_d.coveredFiles ? _d.coveredFiles.length : 0} 文件已由 ${_d.coveredBy} 覆盖——不重复执行`) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
          else if (_d.action === 'covered-pruned') console.log(`♻️ 同轮覆盖裁剪（去重）：${_d.name} 的 ${_d.coveredFiles ? _d.coveredFiles.length : 0} 文件已由 ${_d.coveredBy} 覆盖，推断命令裁剪为剩余 ${_d.remainingFiles ? _d.remainingFiles.length : 0} 文件`) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
        } /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      } /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      // 失败轮次 / 中断残留的 verify_plan 按项复用（2026-12-30-verify-plan-dedup-and-reuse FR-03）：
      // 已通过且五条件全满足者 reused:true 不重跑，只重跑失败项与失效项（fail-closed）。
      if (!_pendingReuse && st.verify_plan) { /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
        try { /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
          const { planVerifyReuse } = await import('./verify-reuse.js') /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
          _pendingReuse = planVerifyReuse({ priorVerifyPlan: st.verify_plan, expectedPlan: _plan, metaNow: _meta.meta }) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
          const _rpNames = _pendingReuse.decisions.filter((d) => d.reused).map((d) => d.name) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
          const _rrNames = _pendingReuse.decisions.filter((d) => !d.reused).map((d) => d.name) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
          console.log(`♻️ 按项复用既有验证证据（上次失败轮/残留）：可复用 ${_rpNames.length}/${_pendingReuse.decisions.length}${_rpNames.length ? `（${_rpNames.join('、')}）` : ''}；重跑 ${_rrNames.length}${_rrNames.length ? `（${_rrNames.join('、')}）` : ''}`) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
        } catch { _pendingReuse = null } /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      }
      // 强制验证不静默降级（FR-03）：--check 未知名（start 时未解析到命令）或 named / ad-hoc 不可解析 → 阻断。
      // 2026-12-24-micro-agent-experience：阻断提示带完整可执行命令（复制即用，AI 不必读源码找参数）。
      const _missingNamed = (Array.isArray(st.micro_anchor?.checks) ? st.micro_anchor.checks : []).filter((c) => c && c.source === 'named' && !(typeof c.command === 'string' && c.command.trim()))
      if (_missingNamed.length > 0) {
        console.error(`❌ 显式验证项不可解析（named）——阻断收口：${_missingNamed.map((c) => `--check ${c.name}（local.yaml checks 无此项或未配置 command）`).join('、')}`)
        console.error('   处置（复制即用）：')
        console.error(`   · 在 .sillyspec/local.yaml checks.<名> 补 command 后重跑同一条命令；`)
        console.error(`   · 或改用临时验证项：sillyspec flow done --change ${change} --verify "<实际验证命令>"`)
        reportMidFail('ledger')
        process.exit(1)
      }
      if (Array.isArray(_plan.errors) && _plan.errors.length > 0) {
        console.error('❌ 显式验证项不可解析（named / ad-hoc）——阻断收口：')
        for (const e of _plan.errors) console.error(`   - ${e}`)
        console.error('   处置（复制即用）：')
        console.error(`   · 修正上述项后重跑同一条命令；或换临时验证项：sillyspec flow done --change ${change} --verify "<实际验证命令>"`)
        reportMidFail('ledger')
        process.exit(1)
      }
      // 2026-12-24-micro-agent-experience：验证计划空不在此处先行 exit——继续跑下方预检，
      // 与 dirty 缺口同轮并报（实测「验证不充分拦一轮、dirty 又拦一轮」是 flow done 跑 4 次的
      // 结构性原因）；预检放行后仍在验证执行前由 try 块后兜底拦截。
      const _runnable = _testStrategy === 'skip' ? _plan.items.filter((i) => i.required === true) : _plan.items
      let _planInsufficient = null
      if (_runnable.length === 0) {
        _planInsufficient = _testStrategy === 'skip'
          ? '验证计划无 required 项（test_strategy: skip 下推断项全被跳过）'
          : '验证计划无可执行项（零项 / 全部将被 skip 跳过）'
      }
      const _renderPlanInsufficient = () => {
        console.error(`⛔ 验证不充分（micro，实测未启动）：${_planInsufficient}——补充显式验证项后重跑（无需重新立项）：`)
        console.error(`   sillyspec flow done --change ${change} --verify "<实际验证命令>"`)
        console.error('   （--verify 可多次；或 --check <local.yaml checks 项名>；项目常设强制项用 .sillyspec/local.yaml checks.<名>.required: true）')
        console.error('   提示：正式验证由 flow done 执行一次即可——开发期自测跑最小相关测试，不必预跑同款命令')
      }
      // ── micro 分支内预检前移（2026-12-24-micro-scope-delivery-governance D-012@v1，返修 P0-1）──
      // micro 的 ledger 子步直接 runVerifyPlan，既有收口预检块位于其后——越界与范围内 dirty 都要付一轮
      // 完整实测才被拦。此处 runVerifyPlan 之前先跑同源预检（复用顶部快照；anchor=null 不套普通轻量验收门）：
      //   范围内 dirty 缺口 → 阻断 exit 1（零实测；处置后重跑同一条命令从断点续）
      //   实际交付越界（冻结面含 scope 外文件）→ escalateToV3 升档 exit 1（零实测；升档不可逆）
      // 两类同时在场时 dirty 缺口优先阻断（可逆处置动作先于不可逆写盘；越界文件仍一并列出预告）。
      // 通过 → 记录 _preflightSig 与 _microPreflightPassed，下方既有预检块对 micro 整块跳过（防重复预检）；
      // ledger 已 done 的续跑不进本分支 → 走既有预检块（签名记录与比对路径不变）。
      try {
        const { collectCloseoutPreflight } = await import('./flow-preflight.js')
        const _pre = await collectCloseoutPreflight({ cwd, specBase, change, st, freezeDirty, acceptDirtyGap, acceptOrphanFace, turbo, anchor: null, designExists: existsSync(join(changeDir, 'design.md')), ownership: ownershipSnap, advisories: _preflightAdv })
        _preflightDirtyCount = (_pre && typeof _pre.dirtyCount === 'number') ? _pre.dirtyCount : null
        _preflightSig = _pre ? _pre.snapshotSig : null
        _preflightDirtyWarned = (_pre && _pre.face && Array.isArray(_pre.face.dirtyWarned)) ? _pre.face.dirtyWarned : []
        if (_pre && Array.isArray(_pre.dirtyOutsideFace) && _pre.dirtyOutsideFace.length > 0) {
          console.log(`ℹ️ ${_pre.dirtyOutsideFace.length} 个交付面外 dirty 已按 advisory 放行（预检判定，不阻断收口）：${_pre.dirtyOutsideFace.slice(0, 5).join('、')}${_pre.dirtyOutsideFace.length > 5 ? ' 等' : ''}`)
        }
        // P1-2 FR-03：预检非阻断提醒（已按 message 合并去重）——micro 分支同样输出
        if (_pre && Array.isArray(_pre.advisories) && _pre.advisories.length > 0) {
          for (const a of _pre.advisories) console.log(`ℹ️ [非阻断提醒] ${a && a.message ? a.message : String(a)}`)
        }
        const _gap = _pre.findings.find((f) => f.id === 'dirty-gap')
        const _oos = _pre.findings.find((f) => f.id === 'micro-out-of-scope')
        if (_gap) {
          // 2026-12-24-micro-agent-experience：scope 未声明时从归属可信提交（消息带 (change)）提取
          // 候选交付面——有候选时 --scope 现成命令为第一出路（原「快速通道默认选①」文案正是
          // 64 个无关 dirty 被 --accept-dirty-gap 签收的直接诱因）。仅扫当前仓归属提交，不给全
          // dirty 列表；--scope 仍是显式 agent 动作（只提示不自动写，审计面与 --accept-dirty-gap 同级）。
          const _scopeDeclaredNow = Array.isArray(st.micro_anchor?.scope) && st.micro_anchor.scope.length > 0
          let _scopeCandidates = []
          if (!_scopeDeclaredNow) {
            try {
              const _logOut = gitQuiet(cwd, ['log', '--name-only', '--pretty=format:%H%x09%s', `${st.baseline_commit}..HEAD`])
              if (typeof _logOut === 'string' && _logOut.trim()) {
                const _cset = new Set()
                let _owned = false
                for (const _ln of _logOut.split('\n')) {
                  if (/^[0-9a-f]{40}\t/.test(_ln)) { _owned = _ln.includes(`(${change})`); continue }
                  const _f = _ln.trim()
                  if (_owned && _f) _cset.add(_f)
                }
                _scopeCandidates = [..._cset].filter((f) => existsSync(join(cwd, f)))
              }
            } catch { /* 候选提取 best-effort：失败按无候选走既有文案 */ }
          }
          console.error(`⛔ 收口预检未过（micro，实测未启动）——${_pre.findings.length} 项阻断条件（处置后重跑同一条命令从断点续）：`)
          // 以下 dirty-gap 文案与下方既有预检块逐字同步（文案即契约面，防两路口径漂移；
          // 候选 scope 行与降级快速通道行是 micro 专属增量——普通轻量道无 --scope 通道不适用）
          console.error(`   ▸ ${_gap.count} 个未提交交付文件未入冻结面${_gap.acceptedCount > 0 ? `（增量——另有 ${_gap.acceptedCount} 个已按签收免拦）` : ''}（共享主仓无法归属）——三选一：`)
          console.error(`⛔ 未提交交付缺口未显式处置——收口阻断（不归档；处置后重跑同一条命令从断点续）：`)
          console.error(`   ① 接受审计缺口：flow done --change ${change} --accept-dirty-gap（缺口数随 change-patch.json 留痕，不丢证据）`)
          console.error(`   ② 全部归属本变更：flow done --change ${change} --freeze-dirty（未提交文件全量并入冻结面）`)
          console.error(`   ③ 先 git commit 这些文件（显式 pathspec，信息尾缀带 (${change})）后重跑——提交面自动并入`)
          if (_scopeCandidates.length > 0) {
            console.error(`   ⭐ 首选（声明交付范围，范围外 dirty 自动 advisory 放行——零签收）：`)
            console.error(`      sillyspec flow done --change ${change} --scope "${_scopeCandidates.join(',')}" --verify "<验证命令>"`)
            console.error(`      （候选来自本变更归属提交：${_scopeCandidates.slice(0, 5).join('、')}${_scopeCandidates.length > 5 ? ' 等' : ''}）`)
            console.error(`   💡 --accept-dirty-gap 降为确认 dirty 全部与本变更无关时才用；交付面内文件务必先提交或 --freeze-dirty`)
          } else {
            console.error(`   💡 快速通道（默认选①）：dirty 全属自己本地工作且与本变更交付面无关时直接 --accept-dirty-gap；交付面内文件务必先提交或 --freeze-dirty`)
          }
          console.error(`   ④ 已知残渣固定忽略：.sillyspec/local.yaml 加 dirty_gate_ignore: <目录前缀>（单行逗号分隔，同 module_gate_ignore）`)
          console.error(`   ${_gap.files.slice(0, 3).join('、')}${_gap.files.length > 3 ? ' 等' : ''}`)
          if (_gap.files.length > 0 && _gap.files.length <= 20) {
            const quotePathspec = (p) => (/\s/.test(p) ? `"${p}"` : p)
            const list = _gap.files.map(quotePathspec).join(' ')
            console.error(`   📋 ③ 现成命令（pathspec=上述缺口文件全集，复制即用；消息请自拟）：`)
            console.error(`      git add -- ${list}`)
            console.error(`      git commit -m "<交付概括> (${change})" -- ${list}`)
          }
          if (_oos) console.error(`   ⚠️ 另有 ${_oos.count} 个实际交付文件在声明范围外（处置缺口后重跑将自动升档 v3）：${_oos.files.slice(0, 3).join('、')}${_oos.files.length > 3 ? ' 等' : ''}`)
          // 2026-12-24-micro-agent-experience：验证计划空与 dirty 缺口同轮并报（一轮列全，不分多轮暴露）
          if (_planInsufficient) _renderPlanInsufficient()
          await emitFlowBlock({ change, reasonCode: _gap ? 'dirty_gap' : 'gate_failed', reason: `收口预检未过（micro，实测未启动）——${_pre.findings.length} 项阻断条件，见上方逐项清单`, missing: _pre.findings.map((f) => f.id === 'dirty-gap' ? `${f.count} 个未提交交付文件未入冻结面` : String(f.id || '预检项')) })
          reportMidFail('ledger')
          process.exit(1)
        }
        // ── 前置风险判定（2026-12-30-micro-escalation-precheck-recovery FR-01）──
        // 低成本可信变更面（与最终冻结同口径的 freeze 文件面 + 同源 diff 构建，不做整包冻结）→ 同一
        // evaluateMicroEscalation；命中即可提前识别的风险即在 ledger 实测与 patch 冻结前升档（零验证执行）。
        // 预检异常 fail-safe：不阻断，最终 risk-recheck 仍以冻结 patch 权威复核。
        let _evCheap = null
        let _cheapFace = null
        try {
          const { buildMicroCheapFace } = await import('./micro-risk-face.js')
          const { evaluateMicroEscalation } = await import('./flow-micro.js')
          _cheapFace = buildMicroCheapFace({ cwd, baseline: st.baseline_commit, ownership: ownershipSnap, freeze: _pre ? _pre.face : null, freezeDirty })
          _evCheap = evaluateMicroEscalation({
            cwd,
            patchText: _cheapFace.diffText,
            frozenFiles: _cheapFace.files,
            scope: Array.isArray(st.micro_anchor?.scope) ? st.micro_anchor.scope : [],
            patchUnavailable: _cheapFace.patchUnavailable,
            foreignFiles: microForeignFaceFiles(_cheapFace.files, ownershipSnap),
          })
        } catch { _evCheap = null }
        if (_oos) {
          await escalateMicroOutOfScope(_oos)
          reportMidFail('ledger')
          process.exit(1)
        }
        if (_evCheap && _evCheap.escalate) {
          await escalateMicroToV3({ stage: 'precheck', ev: _evCheap, fingerprint: _cheapFace?.fingerprint || null })
          reportMidFail('ledger')
          process.exit(1)
        }
        if (_cheapFace && Array.isArray(_cheapFace.files) && _cheapFace.files.length > 0) {
          try {
            const _rec = { at: new Date().toISOString(), fingerprint: _cheapFace.fingerprint, files: _cheapFace.files.length, decision: 'pass', checkedSignals: (_evCheap?.checkedSignals || []).slice(0, 20) }
            writeFlowState(changeDir, { micro_precheck: _rec })
            st.micro_precheck = _rec
          } catch { /* 留痕 best-effort */ }
        }
        _microPreflightPassed = true
      } catch { /* 预检 fail-safe：异常静默放行（权威门仍在 patch 子步原序兜底） */ }
      // 兜底：预检放行（或 fail-safe 异常）但验证计划空——验证执行前仍拦（可逆处置优先于实测）
      if (_planInsufficient) {
        _renderPlanInsufficient()
        reportMidFail('ledger')
        process.exit(1)
      }
      let _gate = null
      const _runner = verifyPlanRunnerAdapter({
        cwd, specBase, changedFiles, changeName: change, skipSentinel: true,
        onGate: (g) => { _gate = g },
        precomputedRolesFor: ({ evidence }) => buildGatePrecomputedRoles(_meta.inferred, _plan, evidence),
        verifyInput: { baselineCommit: st.baseline_commit, ownership: ownershipSnap, freezeDirty: freezeDirty === true, acceptedGapFiles: _acceptedGapFilesForVerify() },
        // 2026-12-31-flow-done-perf P1-10：计划含显式 shell 项（--verify/--check）→ gate 不得短路隔离快照
        externalExecutable: (Array.isArray(_plan && _plan.items) ? _plan.items : []).some((it) => it && it.execChannel === 'shell'),
        ...(Array.isArray(_meta.excludedTestFiles) && _meta.excludedTestFiles.length > 0 ? { excludeTestFiles: _meta.excludedTestFiles } : {}),
      })
      const _evidence = await runVerifyPlan(_plan, {
        cwd, changeName: change, runner: _runner,
        ...(_testStrategy === 'skip' ? { testStrategy: 'skip' } : {}),
        ...(_pendingReuse && _pendingReuse.reusable && Object.keys(_pendingReuse.reusable).length > 0 ? { reusableEvidence: _pendingReuse.reusable } : {}),
      })
      const _reusedCount = _evidence.filter((e) => e && e.reused === true).length
      if (_reusedCount > 0) console.log(`♻️ 本轮复用既有验证证据 ${_reusedCount} 项（reused:true，五条件全满足；reusedFrom 见 verify_plan.items）`);
      // P0-3 / task-05 返修：零 runner 调用（inferred 全 skipped 或合入 shell）时 gate 仍须执行——
      // metrics / 路由等侧门不得静默跳过；已执行/已跳过的 test/lint 通过 precomputedRoles 注入防重复执行。
      if (!_gate) {
        _gate = await _runner.ensureGate({ precomputedRoles: buildPrecomputedInferredRoles(_meta.inferred, _evidence) })
      }
      // 显式 shell 项失败归属（FR-03）：allowed → 证据映射 executed/exit0（留痕 attributionAllowed/Verdict），其余阻断
      const _explicitAttr = await attributeExplicitFailures({ evidence: _evidence, plan: _meta.plan, gate: _gate })
      _explicitAttrBlocked = _explicitAttr.blocked
      _explicitVerdicts = _explicitAttr.allowed.map((x) => x.verdict)
      if (_explicitAttr.allowed.length > 0) {
        console.log(`♻️ 显式验证项按归属放行 ${_explicitAttr.allowed.length} 项（${_explicitAttr.allowed.map((x) => `${x.name}←${x.verdict}`).join('、')}）——证据映射 executed，归属留痕 verify-runs；跨轮可按五条件复用`)
      }
      const _explicitSummary = _explicitAttr.allowed.length > 0 ? `｜显式项归属 ${[...new Set(_explicitAttr.allowed.map((x) => x.verdict))].join('/')}` : '' /* 2026-12-30-closeout-evidence-head-drift-immunity */
      // 失败轮也落盘 verify_plan 证据（2026-12-30-verify-plan-dedup-and-reuse FR-03）：不置 ledger=done、
      // 不翻格（failed 项使 evaluateVerifyEvidence ok=false）；重入经 planVerifyReuse 只重跑失败/失效项。
      const _failedPlanRec = { items: _evidence, meta: _meta.meta, sufficiency: 'insufficient', expected_items: projectVerifyPlanItems(_meta.plan) } /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      const _persistFailedPlan = () => { try { writeFlowState(changeDir, { verify_plan: _failedPlanRec }) } catch { /* 留痕 best-effort */ } } /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      const _failedRequired = _evidence.filter((e) => e.required === true && e.status !== 'executed')
      if (_failedRequired.length > 0) {
        console.error(`❌ micro 验证失败（显式验证项非零 / 不可执行）——阻断收口：${_failedRequired.map((e) => `${e.name}（${e.status}${e.exitCode != null ? ` exit ${e.exitCode}` : ''}）`).join('、')}`)
        // D-026@v1：验证命令本身写错的官方纠错路径（rt-ctl-micro 实证手改 flow-state 的替代）——
        // 留痕替换 ad-hoc 验证项；named 项目强制检查不可删除；测试失败本身修代码，换命令不得绕过。
        const _adhocFailed = _failedRequired.filter((e) => String(e.name || '').startsWith('ad-hoc'))
        if (_adhocFailed.length > 0) {
          console.error(`   官方纠错路径：若失败原因是验证命令本身写错（而非代码错误），可留痕替换验证项——`)
          console.error(`   sillyspec flow start --change ${change} --verify "<修正后命令>" --replace-verify（整体替换 ad-hoc 验证项；local.yaml named 强制检查不可删除；替换后旧证据失效、重跑 flow done 重新实测）。测试失败本身请修代码，换命令不得绕过失败；禁止手改 flow-state.yaml。`)
        }
        for (const b of _explicitAttr.blocked) if (_failedRequired.some((e) => e.name === b.name)) console.error(`   ▸ 归属 ${b.verdict}：${b.reason}`) /* 2026-12-30-closeout-evidence-head-drift-immunity */
        _persistFailedPlan() /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
        await reportVerifyFailure({
          evidenceList: _failedRequired, gateObj: _gate,
          reasonCode: _reasonCodeFor(_failedRequired.map((e) => e.name)),
          reason: `micro 显式验证项失败：${_failedRequired.map((e) => `${e.name}（${e.status}${e.exitCode != null ? ` exit ${e.exitCode}` : ''}）`).join('、')}`,
          missing: _failedRequired.map((e) => `${e.name}（${e.status}${e.exitCode != null ? ` exit ${e.exitCode}` : ''}）`),
        })
        reportMidFail('ledger')
        process.exit(1)
      }
      // 统一验证计划「全绿」硬门（B-01）：任一验证项失败（含非 required 的 inferred test/lint）或底层
      // gate.action==='fail'（metrics 等未入计划的失败面）即阻断——不得由「另有通过项」凑出 sufficient。
      const _failedAny = _evidence.filter((e) => e.status === 'failed')
      if (_failedAny.length > 0 || (_gate && _gate.action === 'fail')) {
        const _failedNames = _failedAny.map((e) => `${e.name}（${e.status}${e.exitCode != null ? ` exit ${e.exitCode}` : ''}）`)
        if (_failedAny.length === 0 && _gate) {
          const _gf = Array.isArray(_gate.failed) && _gate.failed.length > 0 ? _gate.failed.join('+') : (_gate.reason || '未知')
          _failedNames.push(`门禁 FAIL：${_gf}`)
        }
        console.error(`❌ micro 验证失败（统一验证计划非全绿——任一验证项失败即阻断收口）：${_failedNames.join('、')}`)
        for (const b of _explicitAttr.blocked) if (_failedAny.some((e) => e.name === b.name)) console.error(`   ▸ 归属 ${b.verdict}：${b.reason}`) /* 2026-12-30-closeout-evidence-head-drift-immunity */
        _persistFailedPlan() /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
        await reportVerifyFailure({
          evidenceList: _evidence, gateObj: _gate,
          reasonCode: _reasonCodeFor([..._failedAny.map((e) => e.name), ...((_gate && Array.isArray(_gate.failed)) ? _gate.failed : [])]),
          reason: `micro 统一验证计划非全绿：${_failedNames.join('、')}`,
          missing: _failedNames,
        })
        reportMidFail('ledger')
        process.exit(1)
      }
      const _suf = assessVerifySufficiency(_evidence)
      if (!_suf.sufficient) {
        console.error(`❌ 验证不充分（micro）：${_suf.reason || '无 executed 且 exit 0 的验证项'}——补充显式验证项后重跑（无需重新立项）：`)
        console.error(`   sillyspec flow done --change ${change} --verify "<实际验证命令>"`)
        console.error('   （--verify 可多次；或 --check <local.yaml checks 项名>）')
        _persistFailedPlan() /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
        reportMidFail('ledger')
        process.exit(1)
      }
      const _verifyPlanRec = { items: _evidence, meta: _meta.meta, sufficiency: 'sufficient', expected_items: projectVerifyPlanItems(_meta.plan), coverage: Array.isArray(_meta.plan.coverage) ? _meta.plan.coverage : null }
      const { evaluateVerifyEvidence } = await import('./flow-state.js')
      const _evFinal = evaluateVerifyEvidence({ verifyPlan: _verifyPlanRec, metaNow: _meta.meta, expectedPlan: _meta.plan })
      if (!_evFinal.ok) {
        console.error(`❌ micro 验证证据校验失败（${_evFinal.reasons.join('、')}）——阻断收口`)
        reportMidFail('ledger')
        process.exit(1)
      }
      {
        const { appendVerifyFailureHistory } = await import('./flow-state.js')
        const _histMicro = appendVerifyFailureHistory(readFlowState(changeDir) || {}, null)
        writeFlowState(changeDir, {
          verify_plan: _verifyPlanRec,
          gate_summary: `micro: test ${(_gate && _gate.test && _gate.test.status) || '—'}｜lint ${(_gate && _gate.lint && _gate.lint.status) || '—'}｜验证项 ${_evidence.length}${_reusedCount > 0 ? `（复用 ${_reusedCount}）` : ''}${_gate && _gate.testEvidence ? `｜三态证据 ${_gate.testEvidence.status}${_gate.testEvidence.change ? `（${_gate.testEvidence.change}）` : ''}` : ''}${_gate && _gate.attribution ? `｜归属 ${_gate.attribution.verdict}` : ''}${_explicitSummary}`,
          verify_failure: null,
          ...(_histMicro.length > 0 ? { verify_failure_history: _histMicro } : {}),
        })
      }
      mark('ledger')
      const _tick = autoTickAfterGate({ changeName: change, cwd, specBase, runtimeRoot })
      const { isMicroAutoTicked } = await import('./flow-state.js')
      const _stAfter = readFlowState(changeDir) || {}
      if (!isMicroAutoTicked(_stAfter)) {
        console.error('❌ micro 自动翻格后完成态校验失败（isMicroAutoTicked 不成立）——阻断')
        reportMidFail('ledger')
        process.exit(1)
      }
      console.log(`✅ micro 验证通过并自动翻格：勾 ${_tick.checked} 格（共 ${_tick.total}）——哨兵/全勾门按共享谓词豁免（完成证据 = 该 gate run）`)
    } else {
    // 哨兵断言（2026-09-25-sentinel-wiring）：tasks.md 全勾但零完成证据（区间提交消息标题与正文
    // 均无 task-NN token 且无对应 review.json）→ 拒收——L0 硬门接线，两道收口同一哨兵（quick 侧同判）。
    let _sentinelNonMirrorTasks = null // 镜像豁免面外的任务数（null=哨兵未跑；0=纯镜像任务面——节奏 advisory 静默）
    let _sentinelEvidenceComplete = false // 哨兵证据完备（status=complete——每格已勾任务均有 token/review.json）：单拍降级判据（2026-10-13-batchtick-evidence-domain-hint）
    let _autopilotTicked = 0 // 机器代勾格数（>0 时勾选节奏门降 advisory——代勾是单拍多格机械写，非 agent 纪律面）
    // 勾选观测共享采集（2026-10-17-tick-timing-source）：watcher 事件流 + task-ticks.jsonl 侧车
    // 一次读取——时点判定与勾选节奏门同源消费（此前节奏门单独读，现两门一份数据；检测逻辑
    // 与优先序不变：事件流先判、空结果回退侧车突发）。侧车=CLI tick 逐格毫秒时戳事实源（随
    // 归档进 git、不受观测盲窗影响）。任一源缺失按空（fail-open），绝不阻断收口。
    const _tickObs = await (async () => {
      try {
        const { readWatcherEvents } = await import('./watcher.js')
        const { detectBatchCheckCadence, detectTickBurst } = await import('./sentinel-assertions.js')
        const stream = readWatcherEvents({ runtimeRoot, change })
        let ticks = []
        try { ticks = (await import('./timeline.js')).parseTickLog(readFileSync(join(changeDir, 'task-ticks.jsonl'), 'utf8')) } catch { /* 侧车缺失/不可读按空（fail-open） */ }
        let batch = stream.exists ? detectBatchCheckCadence(stream.events) : null
        if (!batch) batch = detectTickBurst(ticks)
        return { stream, ticks, batch }
      } catch { return { stream: { exists: false, events: [] }, ticks: [], batch: null } }
    })()
    // 证据面=整条提交消息（2026-09-25-thin-done-gate-calibration 坑2：%s 只取标题行，正文里的
    // token 被判零证据，与文案「提交带 task-NN」口径漂移）——%B%x1e 按提交切记录，advisory 的
    // 提交计数不因多行正文失真。
    // 归属与配对核验（2026-12-15-autotick-change-attribution，delivery-boundary-review D-013@v1）：
    // 全仓 baseline..HEAD 混入他变更提交，原「全文任意 task-(\d{1,2}) token 即代勾/即背书」把 A 包
    // 同号 task 提交算成 B 包证据。现共用一次 COMMIT_LOG_ARGS git log（parseCommitLog 带 sha/标题/
    // 正文/文件）：提交级归属 partitionCommitsByOwnership 只认 own（括号内变更名精确等于本变更，
    // 或无名 task 提交触及本变更目录）；任务级配对 pairTaskTokensToChange（括号段内「变更名 ∧ token」，
    // 无名段须单目录触及；散文段外 token 不计）。代勾只认 own × 配对；哨兵提交证据同口径（review.json
    // 两通道独立补足）。foreign/ambiguous 带 token 提交 advisory 点名（解锁写法）。
    let _ownCommits = []        // own 组（对象形态 {subject, body, files}），哨兵复用
    let _changesDirPrefix = ''  // 变更根前缀，哨兵无名段目录归属用
    try {
      // 共用 git log（代勾 + 哨兵一次采集）：COMMIT_LOG_ARGS 带 sha/作者/标题/正文/文件；baseline
      // 缺失 / git 不可用 → null（哨兵 fail-open 跳过，与旧 %B 口径一致）
      // A1：基线窗口 COMMIT_LOG 走快照共享（trim:true 同旧 gitQuiet 缺省；无快照/关闭时回退等价 safeGit 调用）
      const _tickLogRaw = st.baseline_commit ? sharedCommitLogText(cwd, `${st.baseline_commit}..HEAD`, { trim: true }) : null
      // 自动勾选（governance-autopilot）：哨兵检查前，解析区间提交的 task-NN token，
      // 自动勾选 tasks.md 中尚未勾选但有证据的条目——agent 零手工编辑 tasks.md。
      const _tasksMdPath = join(changeDir, 'tasks.md')
      if (existsSync(_tasksMdPath)) {
        if (_tickLogRaw) {
          const { parseCommitLog, partitionCommitsByOwnership, changesDirPrefixFor, commitHasTaskToken, formatCommitForDiag } = await import('./foreign-declared.js')
          const { pairTaskTokensToChange } = await import('./sentinel-assertions.js')
          _changesDirPrefix = changesDirPrefixFor(cwd, specBase)
          const _commits = parseCommitLog(_tickLogRaw)
          const { own, foreign, ambiguous } = partitionCommitsByOwnership(_commits, change, _changesDirPrefix)
          _ownCommits = own
          // 他变更 / 归属不明的带 token 提交点名（advisory，不阻断——只是不计入证据；保留尾部变更名段）
          const _fmt = formatCommitForDiag
          const _foreignTok = foreign.filter(commitHasTaskToken)
          const _ambiguousTok = ambiguous.filter(commitHasTaskToken)
          if (_foreignTok.length > 0) console.log(`ℹ️ [自动勾选] ${_foreignTok.length} 笔带 task token 的提交归属其他变更，不计入证据：${_foreignTok.map(_fmt).join('；')}`)
          if (_ambiguousTok.length > 0) console.log(`ℹ️ [自动勾选] ${_ambiguousTok.length} 笔带 task token 的提交归属不明（未写变更名且未触及变更目录），不代勾——解锁：提交标题带变更名 (<${change} task-NN>)：${_ambiguousTok.map(_fmt).join('；')}`)
          const _evidencedTasks = new Set()
          // 配对前连写组已由 pairTaskTokensToChange 内部 expandTaskShorthand 展开（坑
          // flow-done-sentinel-token-split：task-01/02/03 缩写不带 task- 前缀）
          for (const c of own) for (const t of pairTaskTokensToChange(c, change, _changesDirPrefix)) _evidencedTasks.add(t)
          if (_evidencedTasks.size > 0) {
            // 翻格复用 task tick 命令的生产解析器 tickTasksMd（2026-12-15-autotick-task-identity-hardening
            // FR-03）：只按 checkbox 后紧邻的正式任务 ID 定位（`] task-NN:` 精确、围栏感知、行内只动
            // checkbox 字符、已勾幂等 already）——与 execute autoTick 同源；此前「行内任意位置含 task-NN」
            // 正则会把描述引用其他任务的行勾错。
            let _tasksMd = readFileSync(_tasksMdPath, 'utf8')
            let _autoTicked = 0
            const { tickTasksMd } = await import('./task-tick.js')
            for (const id of _evidencedTasks) {
              const _r = tickTasksMd({ tasksMd: _tasksMd, taskId: id })
              if (_r.kind === 'ticked') { _tasksMd = _r.tasksMd; _autoTicked++ }
            }
            if (_autoTicked > 0) {
              const { writeAtomicSync } = await import('./fs-atomic.js')
              writeAtomicSync(_tasksMdPath, _tasksMd)
              _autopilotTicked = _autoTicked
              // 代勾事实持久化（二轮评审 P2-B）：重入时 tasks 已被代勾、本拍 _autoTicked=0，
              // 但首拍代勾写下的单拍跳事件仍在流里——不持久化会把重入误判成 agent 一把勾拒收
              try { writeFlowState(changeDir, { autopilot_ticked: _autoTicked }) } catch { /* 留痕 best-effort */ }
              console.log(`✅ [自动勾选] ${_autoTicked} 个任务有提交证据但未勾——已机器代勾（governance-autopilot）`)
            }
          }
        }
      }
      const { detectFakeCheckCompletion } = await import('./sentinel-assertions.js')
      const tasksPath = join(changeDir, 'tasks.md')
      if (existsSync(tasksPath)) {
        if (_tickLogRaw === null || _tickLogRaw === undefined) {
          console.log('ℹ️ 哨兵：git log 不可用，跳过（fail-open——空提交组照判会假拦）')
        } else { // 空串=区间零提交（哨兵照跑：零提交不豁免——角度 A 空转收口实证）
        // 提交证据=own 组对象形态（2026-12-15-autotick-change-attribution：哨兵内按配对判据取
        // token——他变更 / 归属不明提交不再为已勾任务背书；review.json 两通道独立补足）
        const commitMessages = _ownCommits
        // 证据判据统一（2026-10-07-thin-tasks-v3，镜像豁免/收口代勾退役）：tasks.md 是 agent
        // 工作分解队列，每格勾选一律按 per-task 证据判（提交 token / review.json /
        // task-evidence.jsonl 有效证据，2027-01-01-closeout-evidence-receipt-gaps）——不再读
        // 机器稿基线做镜像豁免（route-hindsight 基线快照仍供改写比指标，与哨兵解耦）。
        const sent = detectFakeCheckCompletion({ changeDir, tasksMd: readFileSync(tasksPath, 'utf8'), commits: commitMessages, opts: { changesDirPrefix: _changesDirPrefix } })
        if (sent.status === 'fake') {
          console.error(`🚫 哨兵断言拒收：tasks.md 全勾（${sent.checked}/${sent.claimTotal}）但 ${sent.missing.length} 个任务零完成证据（baseline..HEAD 内**归属本变更**的提交无配对交付标记、无 review.json、无 task-evidence.jsonl 有效证据）：${sent.missing.join('、')}`)
          if (Array.isArray(sent.unattributed) && sent.unattributed.length > 0) {
            console.error(`   其中 ${sent.unattributed.length} 笔本变更提交带 task token 但未与变更名配对（段外散文/多名段），不计入证据：${sent.unattributed.map((s) => { const t = String(s); return t.length > 72 ? `${t.slice(0, 30)}…${t.slice(-40)}` : t }).join('；')}`)
          }
          // token 合法形态写明（2026-10-11-flow-start-redline-frontload）：实证「task-01..task-05」
          // 区间写法被判零证据时才知道格式约束——拒收文案自释，减少一轮试错。
          console.error('   补证据（提交标题或正文带结构化交付标记 (<变更名> task-NN)——逐个列出或 /、，连写（如 task-01/02/03），「task-01..task-05」区间写法不认；散文句中的 task-NN 不算证据；或产 review.json / sillyspec task tick --evidence 补录——已勾任务也补写 task-evidence.jsonl，空串/占位串/失效 @路径不算证据）或取消勾选后重跑——假完成主张不许过门')
          // 扫描面透明化（2026-10-12-cli-friction-signal，dogfood 实证：跨仓交付的 agent 靠猜
          // 证据该落在哪）——声明哨兵只扫工作区仓与变更目录，跨仓仓提交天然不在面内。
          console.error(`   证据扫描面：工作区仓 git log ${st.baseline_commit ? String(st.baseline_commit).slice(0, 10) : 'baseline'}..HEAD 的提交消息（标题+正文）+ 变更目录内 review.json + task-evidence.jsonl（task tick --evidence 补录的有效证据）；`)
          console.error('   跨仓仓（register-repo 登记的外部仓）的提交不在扫描面——交付提交在其他仓时，须在工作区仓的提交消息带 task-NN（如治理工件提交）或产出 review.json 补证。')
          // 逐任务现成命令（2027-01-01-flow-done-precheck-micro-signals FR-02）：按 sent.missing 逐条给可照抄修复命令；
          // 任务多于 8 个给模板 + 缺失任务列表（保持输出精简）。
          {
            const _missingTasks = Array.isArray(sent.missing) ? sent.missing.filter(Boolean) : []
            console.error(`   ▸ 逐任务补证据（复制即用；缺失 ${_missingTasks.length} 个）：`)
            if (_missingTasks.length <= 8) {
              for (const id of _missingTasks) console.error(`     sillyspec task tick --change ${change} --task ${id} --evidence "<说明或 @证据路径>"`)
            } else {
              console.error(`     sillyspec task tick --change ${change} --task ${_missingTasks[0]} --evidence "<说明或 @证据路径>"`)
              console.error(`     …其余 ${_missingTasks.length - 1} 个（同格式换 --task）：${_missingTasks.slice(1).join('、')}`)
            }
            console.error('   ▸ 备选（任一即算证据）：交付提交消息带结构化交付标记 (<变更名> task-NN) / 产出 review.json / 取消勾选后重跑')
          }
          appendTelemetry({ sentinel: 'fake', missing: sent.missing.length })
          reportMidFail('ledger')
          process.exit(1)
        }
        _sentinelNonMirrorTasks = sent.claimTotal
        if (sent.status === 'complete') {
          _sentinelEvidenceComplete = true
          console.log(`🛡️ 哨兵：全勾 ${sent.checked}/${sent.claimTotal} 证据齐（提交 token/review.json/task-evidence.jsonl）`)
          // 勾选时点判定（2026-10-17-tick-timing-source 换源）：判据从「tasks.md git 首次提交
          // == 收口最后提交」整体退役——git 历史形态被官方允许的 reset --soft 压扁无声摧毁
          // （tick-timing-squash-blindspot 坑：并行会话压扁归档把边干边勾的渐进历史抹平，警告
          // 照出，结构性误报；且 tasks.md 不进交付 pathspec 的纪律下「untracked 直至归档」恒
          // 复现）。换源=task-ticks.jsonl 侧车墙钟时戳（detectTickTiming 纯函数：跨度超 120s
          // =边干边勾确认；挤 ≤120s 短窗且变更存活 ≥10×跨度=末尾集中勾选）——墙钟时戳是文件
          // 事实，压扁/rebase 不可改写，与「审计真相锚 change.patch sha256、不依赖 git 形态」
          // 口径对齐。节奏门已检出单拍跳/突发时让位（防双重警告——其判定覆盖同一批格子）；
          // 无侧车观测输出一行 task tick 教学（不再作结构性警告）；advisory 不阻断语义不变。
          try {
            if (_tickObs.batch) {
              /* 节奏门将报单拍多格/突发——时点判定让位 */
            } else {
              const _baseRaw = st && st.baseline_commit ? gitQuiet(cwd, ['show', '-s', '--format=%ct', String(st.baseline_commit)]) : null
              const _baseTs = Number(String(_baseRaw ?? '').trim())
              const { detectTickTiming } = await import('./sentinel-assertions.js')
              const t = detectTickTiming({ ticks: _tickObs.ticks, lifespanMs: Number.isFinite(_baseTs) && _baseTs > 0 ? Date.now() - _baseTs * 1000 : NaN })
              if (t.status === 'concentrated') {
                console.warn(`⚠️ 勾选时点：${t.count} 格勾选时戳集中在 ${Math.max(1, Math.round(t.spanMs / 1000))}s 短窗内（末尾集中勾选形态）——token 证据齐放行，但边干边勾是进度锚，下次完成单元即勾（task tick 回显含现成提交命令）`)
              } else if (t.status === 'spread') {
                console.log(`✅ 勾选时点：${t.count} 格勾选时戳跨度 ${Math.max(1, Math.round(t.spanMs / 60000))} 分钟——边干边勾确认（判据=task-ticks 侧车墙钟时戳，不受 git 压扁影响）`)
              } else if (t.status === 'no-ticks') {
                console.log(`ℹ️ 勾选时点：无 tick 时戳观测（未走 task tick）——下次勾选建议 sillyspec task tick --change ${change} --task task-NN（即时回显进度与现成提交命令）`)
              }
              /* 'single'/'no-anchor' 静默：单格无节奏可言；缺存活锚 fail-open 不判 */
            }
          } catch { /* 时点判定 fail-soft */ }
        }
        // 全勾硬门（2026-10-07-allticked-gate-docs-resync，openspec all_done 对齐）：tasks.md 是
        // 完成状态机——有任务行但未全勾即拒收（旧「勾选缺失 advisory 放行」退役：懒路径零勾也
        // 能归档教会了无视任务面）。出口：逐格 task tick（每格需提交 token 证据——哨兵同门）；
        // 任务面与实际不符可先改写 tasks.md（工作分解归 agent）再逐格勾。token 代勾（governance-
        // autopilot）已在上方先跑：有证据未勾的格子已代勾，此处拒的纯属零证据未完成面。
        if (sent.claimTotal > 0 && sent.checked < sent.claimTotal) {
          console.error(`🚫 任务未全勾（${sent.checked}/${sent.claimTotal}）——tasks.md 是完成状态机：完成一件勾一格（每格勾选需对应提交带 task-NN token 或 review.json；提交 pathspec 带上本变更 tasks.md——勾选修改与任务交付同一提交入库），全勾后重跑 flow done`)
          console.error('   任务面与实际实现路径不符时，先改写 tasks.md（工作分解归你，增删改随意）再逐格勾；查下一任务：sillyspec task tick --change ' + `${change}` + ' --task task-NN（回显进度与指针）')
          appendTelemetry({ sentinel: 'incomplete-tasks', checked: sent.checked, total: sent.claimTotal })
          reportMidFail('ledger')
          process.exit(1)
        }
        }
      }
    } catch (e) { console.warn(`⚠️ 哨兵断言失败（fail-open 放行，best-effort）: ${(e && e.message) || e}`) }
    // 勾选节奏门（2026-09-26-thin-check-cadence 起 advisory；2026-09-29-batch-tick-gate 升硬门）：
    // 事件流 task-done 单拍跳 ≥2 格 = 一把全勾——per-task 时间戳/进度信号面失真（39 条流零
    // 例外实证 + 三次复发 0→6/0→3）。逐格纪律的机器牙齿：任务面存在 → 拒收；
    // 采样去重（2026-10-07-thin-tasks-v3）：task tick 直写的精确事件（source:'task-tick'）为
    // 权威口径，watcher 3s 采样合并跳被去重——CLI 快速连续 tick 不再误伤；观测旁路缺席
    // （无流/读失败）→ 跳过（fail-open，watcher 非真相源）；--allow-batch-tick 显式旁路留痕。
    // 侧车突发回退（2026-10-14-tick-burst-sidecar-gate）：CLI 收口端快连点对事件流不可见（单格
    // 精确跳），空结果时回退 task-ticks.jsonl 毫秒时戳判突发——CLI 与直接 Edit 两条路径同判。
    try {
      const { resolveBatchTickAction } = await import('./sentinel-assertions.js')
      // 观测消费共享采集（2026-10-17-tick-timing-source）：事件流/侧车/突发判定已在前文哨兵段
      // 前置采集为 _tickObs（时点判定与节奏门同源一份数据；读取仅前移，检测逻辑与优先序不变
      // ——事件流先判、空结果回退侧车突发，侧车缺失按空 fail-open）。
      const stream = _tickObs.stream
      const batch = _tickObs.batch
      if (batch) {
        // 代勾计数取「本拍实时代勾 ∨ 持久化代勾」较大者（二轮 P2-B：重入漂移防护）；决策纯函数
        // 单源（resolveBatchTickAction）四态与豁免优先序见其 JSDoc——代勾须解释整跳才降级
        const _persistedAuto = Number(st?.autopilot_ticked) || 0
        const _autoN = Math.max(_autopilotTicked, _persistedAuto)
        const v = resolveBatchTickAction({ batchTick: batch, nonMirrorCount: _sentinelNonMirrorTasks, allowBatchTick, autopilotTicked: _autoN, evidenceComplete: _sentinelEvidenceComplete })
        const at = Number.isFinite(batch.ts) ? new Date(batch.ts).toLocaleTimeString() : '未知时刻'
        if (v.action === 'bypass') {
          try { writeFlowState(changeDir, { allow_batch_tick: true }) } catch { /* 留痕 best-effort */ }
          console.warn(`⚠️ --allow-batch-tick：单拍多格勾选（${batch.detail}，${at}）硬门显式旁路——留痕 flow-state 与平台时间线`)
        } else if (v.action === 'advisory') {
          // 证据完备降级（2026-10-13-batchtick-evidence-domain-hint）：同形态 git 时点检查（一把勾
          // 模式）因 token 证据齐放行——事件流门对齐该语义；损害只剩 per-task 时间戳信号面，advisory
          // + flow-state 留痕与损害对齐。证据缺失形态不走此态（哨兵先拒 / 决策函数维持 reject）。
          if (v.reason === 'evidence-complete') {
            try { writeFlowState(changeDir, { batch_ticked: true }) } catch { /* 留痕 best-effort */ }
            console.warn(`⚠️ 勾选节奏：单拍多格勾选（${batch.detail}，${at}）——哨兵证据完备（每格已勾任务均有 token 提交/review.json），降级提醒不拒（batch_ticked 已留痕；下次完成单元即勾）`)
          } else {
            const why = v.reason === 'autopilot-ticked'
              ? `机器代勾 ${_autoN} 格（governance-autopilot 单拍机械写，非 agent 纪律面；本拍 ${_autopilotTicked}/持久化 ${_persistedAuto}）`
              : '哨兵任务面未知（fail-open 防误拒）'
            console.warn(`⚠️ 勾选节奏：单拍多格勾选（${batch.detail}，${at}）——${why}，降级提醒不拒`)
          }
        } else if (v.action === 'reject') {
          const _via = batch.source === 'tick-burst' ? '侧车时戳观测到' : '事件流观测到'
          console.error(`🚫 单拍勾选拒收：${_via}一拍勾选 ${batch.detail}（${at}）——勾选纪律要求逐格（做一件→勾一格→下一个），勾选任务 ${_sentinelNonMirrorTasks} 格`)
          console.error('   出口：①节奏违例已既成——认知后重跑带 --allow-batch-tick 显式留痕过门（平台时间线可见旁路）；②疑观测误判→sillyspec doctor 核对事件流')
          appendTelemetry({ sentinel: 'batch-tick', jump: batch.detail })
          reportMidFail('ledger')
          process.exit(1)
        }
      }
    } catch { /* 节奏门 best-effort：读流失败静默（fail-open——观测缺席不阻断） */ }
    // ── 收口预检（fail-together 一次报全，2026-10-23-flow-done-preflight）：实测门前只读收集
    //    便宜阻断条件（dirty-gap/orphan 预判）——56% 触发率的 dirty 门不再每轮先付完整实测；
    //    命中即拦在付费实测之前，全部条件+处置出路一次报全（b1ab65b2「两条修复一次给全」
    //    模式升格）。全过静默零行为变化；判定与权威门同源同旗标镜像（collectCloseoutPreflight
    //    fail-safe：异常静默放行，权威门仍在原子步原序）。
    // micro 分支内已预检通过（D-012@v1）→ 整块跳过（防重复预检：多一次 git diff/status，无正确性影响但省调用）；
    // ledger 已 done 的 micro 续跑不进分支 → 走本块既有路径，签名记录与比对路径不变。
    if (!(st.mode === 'micro' && _microPreflightPassed)) {
      const { collectCloseoutPreflight } = await import('./flow-preflight.js')
      // 验收门代别判定面（D-011/D-012）：anchor 供 acceptanceRequired 同源谓词；design 在场镜像 skipDesign。
      try { closeoutAnchor = JSON.parse(readFileSync(runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`), 'utf8'))?.anchor } catch { /* 无 ledger→存量 */ }
      closeoutDesignExists = existsSync(join(changeDir, 'design.md'))
      // ownership 复用（2026-12-24-micro-scope-delivery-governance D-005@v2）：顶部快照直接传入，预检不再自解析
      // ——同次收口无漂移恰 1 次归属解析；其余入参逐字不变。
      const pre = await collectCloseoutPreflight({ cwd, specBase, change, st, freezeDirty, acceptDirtyGap, acceptOrphanFace, turbo, anchor: closeoutAnchor, designExists: closeoutDesignExists, ownership: ownershipSnap, validity: _validityForPreflight, advisories: _preflightAdv })
      try { _closeTrace?.mark('precheck') } catch { /* trace fail-open */ }
      // 预检时点缺口数（2026-11-19-closeout-noise-fix 负面③）：null=预检未算（patchDone 守卫
      // 跳过/异常 fail-safe）；数值供 patch 子步权威门对比——数字增大时输出时点快照解释行。
      _preflightDirtyCount = (pre && typeof pre.dirtyCount === 'number') ? pre.dirtyCount : null
      // 预检时点签名（D-005@v2）：patch 冻结计算前重算比对
      _preflightSig = (pre && pre.snapshotSig) ? pre.snapshotSig : null
      _preflightDirtyWarned = (pre && pre.face && Array.isArray(pre.face.dirtyWarned)) ? pre.face.dirtyWarned : []
      // FR-01 advisory 披露（预检侧与权威门同源，2026-11-28-dirty-gate-deliverable-scope）
      if (pre && Array.isArray(pre.dirtyOutsideFace) && pre.dirtyOutsideFace.length > 0) {
        console.log(`ℹ️ ${pre.dirtyOutsideFace.length} 个交付面外 dirty 已按 advisory 放行（预检判定，不阻断收口）：${pre.dirtyOutsideFace.slice(0, 5).join('、')}${pre.dirtyOutsideFace.length > 5 ? ' 等' : ''}`)
      }
      // P0-2 FR-01：待评审派发 / 非阻断提醒分组 / 执行期补充披露（预检汇总单源）
      if (pre && pre.pendingReview && pre.pendingReview.active) {
        console.log(`ℹ️ 待评审：有效派发 ID ${pre.pendingReview.dispatchId}（issued_at=${pre.pendingReview.issuedAt || '?'}，expires_at=${pre.pendingReview.expiresAt || '?'}）——同材料重入复用同一派发 ID`)
      }
      if (pre && Array.isArray(pre.supplements) && pre.supplements.length > 0) {
        console.log(`ℹ️ 执行期补充（已记录 ${pre.supplements.length} 项，不扩大批准范围）：${pre.supplements.slice(-5).map((s) => `${s.path}（${s.kind || 'test'}）`).join('、')}`)
      }
      if (pre && Array.isArray(pre.advisories) && pre.advisories.length > 0) {
        for (const a of pre.advisories) console.log(`ℹ️ [非阻断提醒] ${a && a.message ? a.message : String(a)}`)
      }
      if (pre.findings.length > 0) {
        console.error(`⛔ 收口预检未过——${pre.findings.length} 项必须做的事（fail-together 一次报全；实测未启动，处置后重跑同一条命令从断点续）：`)
        for (const f of pre.findings) {
          if (f.id === 'dirty-gap') {
            // 逐字复用 patch 子步权威门文案（防两路口径漂移——文案即契约面）；增量后缀同语义
            console.error(`   ▸ ${f.count} 个未提交交付文件未入冻结面${f.acceptedCount > 0 ? `（增量——另有 ${f.acceptedCount} 个已按签收免拦）` : ''}（共享主仓无法归属）——三选一：`)
            console.error(`⛔ 未提交交付缺口未显式处置——收口阻断（不归档；处置后重跑同一条命令从断点续）：`)
            console.error(`   ① 接受审计缺口：flow done --change ${change} --accept-dirty-gap（缺口数随 change-patch.json 留痕，不丢证据）`)
            console.error(`   ② 全部归属本变更：flow done --change ${change} --freeze-dirty（未提交文件全量并入冻结面）`)
            console.error(`   ③ 先 git commit 这些文件（显式 pathspec，信息尾缀带 (${change})）后重跑——提交面自动并入`)
            console.error(`   💡 快速通道（默认选①）：dirty 全属自己本地工作且与本变更交付面无关时直接 --accept-dirty-gap；交付面内文件务必先提交或 --freeze-dirty`)
            console.error(`   ④ 已知残渣固定忽略：.sillyspec/local.yaml 加 dirty_gate_ignore: <目录前缀>（单行逗号分隔，同 module_gate_ignore）`)
            console.error(`   ${f.files.slice(0, 3).join('、')}${f.files.length > 3 ? ' 等' : ''}`)
            // 坑 2026-12-10-flow-done-first-run-double-gate：③ 出路附现成提交命令——pathspec=
            // 缺口全集（含空格路径引号包裹，task tick 回显同款交互面），把「拼命令」换成
            // 「核对即抄」。超 20 个退回文字指引（超长命令抄写易错，核对责任归 agent）。
            if (f.files.length > 0 && f.files.length <= 20) {
              const quotePathspec = (p) => (/\s/.test(p) ? `"${p}"` : p)
              const list = f.files.map(quotePathspec).join(' ')
              console.error(`   📋 ③ 现成命令（pathspec=上述缺口文件全集，复制即用；消息请自拟）：`)
              console.error(`      git add -- ${list}`)
              console.error(`      git commit -m "<交付概括> (${change})" -- ${list}`)
            }
          } else if (f.id === 'orphan-face') {
            // 逐字复用 patch 子步权威门文案（防两路口径漂移——文案即契约面）
            console.error(`   ▸ 会话专属 worktree 冻结面外交付改动——三选一：`)
            console.error(`⛔ 会话专属 worktree 存在冻结面外交付改动：${f.commits.length} 个提交不在 HEAD 祖先链（patch-id 不等价）触及 ${f.count} 个交付文件——收口阻断（不归档；处置后重跑同一条命令从断点续）：`)
            console.error(`   提交：${f.commits.slice(0, 5).map((c) => c.slice(0, 10)).join('、')}${f.commits.length > 5 ? ' 等' : ''}`)
            console.error(`   文件：${f.files.slice(0, 5).join('、')}${f.files.length > 5 ? ' 等' : ''}`)
            console.error(`   ① git rebase/cherry-pick 这些提交到 HEAD（补齐冻结面）后重跑`)
            console.error(`   ② 确认放弃这些提交：清理对应分支/reflog 源后重跑`)
            console.error(`   ③ 接受缺口留痕：flow done --change ${change} --accept-orphan-face`)
          } else if (f.id === 'acceptance') {
            // 验收清单渲染（D-001@v1 FR-09）：入口表逐行 + 契约需人判行并入 + 全豁免文案 + 三态说明
            await populateContractItemsForAcceptance()
            renderAcceptanceChecklist(closeoutAnchor)
            writeFlowState(changeDir, { acceptance_rendered_at: new Date().toISOString() })
            st.acceptance_rendered_at = new Date().toISOString()
            console.error(`   ▸ 验收清单未记录——三选一后带 flag 重跑：`)
            console.error(`⛔ 验收门（self 闸门，D-001@v1）：收口前把「入口 × 预期行为」清单交用户验收——阻断（不归档；处置后重跑同一条命令从断点续）：`)
            console.error(`   💡 与断点②收口确认合并为同一次 AskUserQuestion（不连续问两次）：先 flow status --change ${change} 预呈现上述清单，一次问清测试结果+清单+选项（①/②/③ 或继续修），选定后首轮直接带 --acceptance <态> 重跑`)
            console.error(`   ① self：用户照单自验通过 → flow done --change ${change} --acceptance self`)
            console.error(`   ② agent：用户选「让 agent 冒烟」→ agent 真跑链路并把日志/截图落盘 → flow done --change ${change} --acceptance agent --evidence <证据路径>`)
            console.error(`   ③ skip：用户选跳过 → flow done --change ${change} --acceptance skip（留痕 flow-state.acceptance 可审计）`)
          } else if (f.id === 'micro-out-of-scope') {
            // micro 越界（ledger done 续跑路径走本块；首跑在 micro 分支内已拦）：渲染即升档（写盘唯一入口在闭包内）
            await escalateMicroOutOfScope(f)
          }
        }
        // 坑 2026-12-10-flow-done-first-run-double-gate：双阻断合并处置序列——两门处置动作
        // 在 flow done 之前完全可预知，一次给全「先 dirty 后验收」正典顺序（先提交交付面
        // 再问验收：--freeze-dirty 在共享主仓会卷并行会话脏文件，顺序不能倒），首跑即终跑。
        const _ids = new Set(pre.findings.map((x) => x.id))
        if (_ids.has('dirty-gap') && _ids.has('acceptance')) {
          console.error(`   💡 双阻断处置序列（处置后一次重跑即终跑）：① 先按上方现成命令提交交付面（或 dirty 三选一）→ ② 用 AskUserQuestion 呈验收清单三选一（与断点②合并为同一次询问，不连续问两次）→ ③ flow done --change ${change} --acceptance <self|agent|skip> 重跑`)
        }
        const _action = pre.nextAction || (pre.validity && pre.validity.nextAction) || null
        if (_action) console.error(`   👉 唯一下一操作：${_action.description}：${_action.command}`)
        await emitFlowBlock({ change, reasonCode: _ids.has('dirty-gap') ? 'dirty_gap' : (_ids.has('acceptance') ? 'acceptance_required' : 'gate_failed'), reason: `收口预检未过——${pre.findings.length} 项阻断条件，见上方逐项清单`, missing: pre.findings.map((f) => f.id === 'dirty-gap' ? `${f.count} 个未提交交付文件未入冻结面` : String(f.id || '预检项')) })
        reportMidFail('patch')
        process.exit(1)
      }
      // micro 续跑路径（ledger 已 done 走本块而非首跑预检）：补一次低成本可信变更面前置风险判定
      // （与首跑预检同函数同口径）——命中即可在 patch 冻结前升档（已有有效验证证据保留，批准后按五条件复用）。
      if (st.mode === 'micro' && !pre.findings.some((f) => f.id === 'micro-out-of-scope')) {
        try {
          const { buildMicroCheapFace } = await import('./micro-risk-face.js')
          const { evaluateMicroEscalation } = await import('./flow-micro.js')
          const _faceC = buildMicroCheapFace({ cwd, baseline: st.baseline_commit, ownership: ownershipSnap, freeze: pre.face, freezeDirty })
          if (_faceC && Array.isArray(_faceC.files) && _faceC.files.length > 0) {
            const _evC = evaluateMicroEscalation({
              cwd,
              patchText: _faceC.diffText,
              frozenFiles: _faceC.files,
              scope: Array.isArray(st.micro_anchor?.scope) ? st.micro_anchor.scope : [],
              patchUnavailable: _faceC.patchUnavailable,
              foreignFiles: microForeignFaceFiles(_faceC.files, ownershipSnap),
            })
            if (_evC.escalate) {
              await escalateMicroToV3({ stage: 'precheck', ev: _evC, fingerprint: _faceC.fingerprint })
              reportMidFail('patch')
              process.exit(1)
            }
          }
        } catch { /* fail-safe：最终 risk-recheck 仍以冻结 patch 权威复核 */ }
      }
    }
    // 极速模式实测门跳过（2026-10-14-thin-turbo-mode FR-02/D-002）：turbo 在场不调
    // runQuickTestLintGate，合成 gate 同形状 skipped 对象（带 status:'skipped' 完整形态——
    // 下方 fmt 对 null 显示 '—'，带形态才输出「skipped — 跳过原因」，审计可见；
    // 对齐 quick-audit env 逃生门 skip 形态先例 src/run/quick-audit.js:482）。
    // 失败升厚分支（下方 action==='fail'）turbo 下天然不触达——升厚语义不变。
    // ②b 统一验证计划执行器（2026-12-21-micro-spec-core Phase 0 / 父包 D-021@v2）：三源（inferred 既有
    // 动态子集推断经 runner 适配器 × named local.yaml checks × ad-hoc --verify 临时项）经
    // buildVerifyPlan → runVerifyPlan 单通道编排；未配置 checks / 未带 --verify 时行为与旧版逐字
    // 一致（test_strategy skip 等策略仍由 runQuickTestLintGate 内部处理）。turbo 跳过语义不变。
    let gate = null
    let _verifyPlanRecord = null
    if (turbo) {
      gate = { action: 'skip', failed: [], reason: `⚡ 极速模式（${turboLabel}）——test+lint 实测跳过（审计留痕；本次收口不含测试客观核验）`, test: { status: 'skipped', command: null, exitCode: null, durationMs: null, outputTail: null, reason: `⚡ 极速模式（${turboLabel}）——本次收口不含测试客观核验（审计留痕）`, resultPath: null }, lint: { status: 'skipped', command: null, exitCode: null, durationMs: null, outputTail: null, reason: '⚡ 极速模式——lint 实测跳过（审计留痕）', resultPath: null } }
    } else {
      const { verifyPlanRunnerAdapter } = await import('./run/quick-audit.js')
      const { runVerifyPlan, assessVerifySufficiency } = await import('./verify-plan.js')
      // P1-1：v3/完整道无 --check 选择时仅项目强制项（checks.<name>.required:true）进 named 源；
      // 其余 checks 定义是能力目录不得被隐式执行。P1-2：inferred 执行前解析为实际命令再进 plan 去重。
      // 升档自 micro 的变更复用 micro 同款计划/meta 口径（anchorHash=micro_anchor、含 depsHash）——fixture 级
      // 五条件核对与升档前证据同形，流程切换不导致一律重跑。
      // 2026-12-30-verify-evidence-final-consistency FR-02：非升档 v3 计划+meta 改由 computeV3VerifyMetaNow
      // 单源计算（与重入预检/归档守卫/回执判定同一口径），消除双写漂移。
      const _escMode = Boolean(st.escalated_from_micro && st.micro_anchor)
      let _inferredEntries
      let _plan
      let _exclude3 = []
      let _meta
      if (_escMode) {
        const _mm = await computeMicroMetaNow()
        _inferredEntries = _mm.inferred
        _plan = _mm.plan
        _exclude3 = Array.isArray(_mm.excludedTestFiles) ? _mm.excludedTestFiles : []
        _meta = _mm.meta
      } else {
        const _vn = await computeV3VerifyMetaNow({ log: true })
        _inferredEntries = _vn.inferred
        _plan = _vn.plan
        _exclude3 = _vn.excludedTestFiles
        _meta = _vn.meta
      }
      if (Array.isArray(_plan.errors) && _plan.errors.length > 0) {
        console.error('❌ 显式验证项不可解析（named / ad-hoc）——阻断收口：')
        for (const e of _plan.errors) console.error(`   - ${e}`)
        reportMidFail('ledger')
        process.exit(1)
      }
      // 按项复用（FR-03）：升档前证据（_escalatedReuse）优先；其余 v3 重入（失败轮/中断残留 verify_plan）
      // 同口径五条件判定（planVerifyReuse fail-closed：仅已通过且五条件全满足项 reused:true）。
      let _v3Reuse = _escalatedReuse /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      if (!_v3Reuse && st.verify_plan) { /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
        try { /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
          const { planVerifyReuse } = await import('./verify-reuse.js') /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
          _v3Reuse = planVerifyReuse({ priorVerifyPlan: st.verify_plan, expectedPlan: _plan, metaNow: _meta }) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
          const _r3n = _v3Reuse.decisions.filter((d) => d.reused).map((d) => d.name) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
          const _r3r = _v3Reuse.decisions.filter((d) => !d.reused).map((d) => d.name) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
          console.log(`♻️ 按项复用既有验证证据（v3 通道）：可复用 ${_r3n.length}/${_v3Reuse.decisions.length}${_r3n.length ? `（${_r3n.join('、')}）` : ''}；重跑 ${_r3r.length}${_r3r.length ? `（${_r3r.join('、')}）` : ''}`) /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
        } catch { _v3Reuse = null } /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      }
      const _runner = verifyPlanRunnerAdapter({
        cwd, specBase, changedFiles, changeName: change, skipSentinel: true,
        onGate: (g) => { gate = g },
        precomputedRolesFor: ({ evidence }) => buildGatePrecomputedRoles(_inferredEntries, _plan, evidence),
        verifyInput: { baselineCommit: st.baseline_commit, ownership: ownershipSnap, freezeDirty: freezeDirty === true, acceptedGapFiles: _acceptedGapFilesForVerify() },
        // 2026-12-31-flow-done-perf P1-10：计划含显式 shell 项（--verify/--check）→ gate 不得短路隔离快照
        externalExecutable: (Array.isArray(_plan && _plan.items) ? _plan.items : []).some((it) => it && it.execChannel === 'shell'),
        ...(Array.isArray(_exclude3) && _exclude3.length > 0 ? { excludeTestFiles: _exclude3 } : {}),
      })
      const _evidence = await runVerifyPlan(_plan, {
        cwd, changeName: change, runner: _runner,
        ...(_v3Reuse && _v3Reuse.reusable && Object.keys(_v3Reuse.reusable).length > 0 ? { reusableEvidence: _v3Reuse.reusable } : {}), /* 2026-12-30-verify-plan-dedup-and-reuse-own-hunk */
      })
      const _escReusedCount = _evidence.filter((e) => e && e.reused === true).length
      if (_escReusedCount > 0) console.log(`♻️ 本轮按项复用既有验证证据 ${_escReusedCount} 项（五条件满足，仅重跑受影响项）`)
      if (!gate) {
        gate = await _runner.ensureGate({ precomputedRoles: buildPrecomputedInferredRoles(_inferredEntries, _evidence) })
      }
      if (!gate) gate = { action: 'pass', failed: [], reason: '验证计划执行器完成', test: null, lint: null }
      // 显式 shell 项失败归属（FR-03，与 micro 分支同口径）：allowed → executed/exit0 留痕；其余阻断
      const _explicitAttrV3 = await attributeExplicitFailures({ evidence: _evidence, plan: _plan, gate })
      _explicitAttrBlocked = _explicitAttrV3.blocked
      _explicitVerdicts = _explicitAttrV3.allowed.map((x) => x.verdict)
      if (_explicitAttrV3.allowed.length > 0) {
        console.log(`♻️ 显式验证项按归属放行 ${_explicitAttrV3.allowed.length} 项（${_explicitAttrV3.allowed.map((x) => `${x.name}←${x.verdict}`).join('、')}）——证据映射 executed，归属留痕 verify-runs；跨轮可按五条件复用`)
      }
      const _failedRequired = _evidence.filter((e) => e.required === true && e.status !== 'executed')
      if (_failedRequired.length > 0 && gate.action !== 'fail') {
        gate = { ...gate, action: 'fail', reason: `显式验证项失败：${_failedRequired.map((e) => `${e.name}（${e.status}${e.exitCode != null ? ` exit ${e.exitCode}` : ''}）`).join('、')}` }
      }
      const _suf = assessVerifySufficiency(_evidence)
      _verifyPlanRecord = { items: _evidence, meta: _meta, sufficiency: _suf.sufficient ? 'sufficient' : 'insufficient', expected_items: projectVerifyPlanItems(_plan), coverage: Array.isArray(_plan.coverage) ? _plan.coverage : null }
    }
    if (gate && gate.action === 'fail') {
      // 失败轮也落盘 verify_plan（2026-12-30-verify-plan-dedup-and-reuse FR-03）：不置 ledger=done、不翻格；
      // 重入经 planVerifyReuse 只重跑失败/失效项。
      if (_verifyPlanRecord) { try { writeFlowState(changeDir, { verify_plan: _verifyPlanRecord }) } catch { /* 留痕 best-effort */ } }
      console.error(`❌ 测试门 FAIL（整单 FAIL——实测失败/超时=失败，不继续 distill/归档）：`)
      console.error(`   ${gate.reason || gate.message || JSON.stringify(gate)}`)
      // D-026@v1：验证命令本身写错的官方纠错路径——留痕替换 ad-hoc 验证项（禁止手改 flow-state；
      // named 项目强制检查不可删除；失败测试本身要修代码，不是换命令能绕的）
      try {
        const _stNow = readFlowState(join(specBase, 'changes', change))
        const _adhocN = (Array.isArray(_stNow?.micro_anchor?.checks) ? _stNow.micro_anchor.checks : []).filter((c) => c && c.source === 'ad-hoc').length
        if (_adhocN > 0) {
          console.error(`   官方纠错路径：若失败原因是验证命令本身写错（而非代码错误），可留痕替换验证项——`)
          console.error(`   sillyspec flow start --change ${change} --verify "<修正后命令>" --replace-verify（整体替换 ad-hoc 验证项 ${_adhocN} 项；local.yaml named 强制检查不可删除；替换后旧证据失效、flow done 重新实测）。测试失败本身请修代码，换命令不得绕过失败。`)
        }
      } catch { /* 提示面不阻断 */ }
      for (const b of _explicitAttrBlocked) console.error(`   ▸ 显式项 ${b.name} 归属 ${b.verdict}：${b.reason}`) /* 2026-12-30-closeout-evidence-head-drift-immunity */
      // FAIL 三件套（2026-09-28-split-guard-and-gate-report，P6）：失败行样本 + 结果文件全路径 +
      // 可粘贴重放的批命令——排障不再手翻 .runtime（快照模式回拷后同样可读）。
      try {
        const t = gate.test
        if (t && t.resultPath && existsSync(t.resultPath)) {
          const tr = JSON.parse(readFileSync(t.resultPath, 'utf8'))
          const rem = tr.failure_remaining || []
          if (rem.length > 0) {
            console.error(`   失败行（前 5，完整清单在结果文件 failure_remaining）：`)
            for (const l of rem.slice(0, 5)) console.error(`   - ${String(l).trim().slice(0, 140)}`)
          }
          for (const m of tr.modules || []) {
            if (m.status && m.status !== 'passed' && m.command) console.error(`   重放（快照内命令，主仓同命令可复跑）：${m.command}`)
          }
          console.error(`   结果文件：${t.resultPath}`)
        }
      } catch { /* 三件套 best-effort：读不到不阻断 FAIL 主输出 */ }
      // lint FAIL 件套（坑 flowdone-lint-fail-no-output，2026-10-03 实证：quick-audit 的
      // runVerifyLintCheck 全程静默、printVerifyLintCheck 未在 flow 路径调用——「命令与输出
      // 尾部见上」名不副实，agent 只能盲猜或直调同参复现）。对齐 test 三件套：命令 + 输出
      // 尾部 + 失败文件 + 结果文件（lint 结果已由 persistLintResult 并入 test-result.json
      // 或独立落盘，kind: 'lint'）。
      try {
        const l = gate.lint
        if (l && l.status === 'failed') {
          console.error(`   lint 命令：${l.command || '（未知）'}${l.reason ? `（${l.reason}）` : ''}`)
          const tail = String(l.outputTail || '')
          if (tail) {
            const lines = tail.split('\n').filter((x) => x.trim())
            console.error(`   lint 输出尾部（后 ${Math.min(lines.length, 15)} 行）：`)
            for (const line of lines.slice(-15)) console.error(`   | ${line.slice(0, 160)}`)
          }
          if (Array.isArray(l.failureFiles) && l.failureFiles.length > 0) {
            console.error(`   lint 失败文件（前 10）：${l.failureFiles.slice(0, 10).join('、')}${l.failureFiles.length > 10 ? ' 等' : ''}`)
          }
          if (l.resultPath) console.error(`   lint 结果文件：${l.resultPath}`)
        }
      } catch { /* lint 件套 best-effort */ }
      // 诊断渲染 + verify_failure 摘要 + 结构化尾块（2026-12-30-verify-failure-diagnosis）
      await reportVerifyFailure({
        gateObj: gate,
        reasonCode: _reasonCodeFor([
          ...(Array.isArray(gate.failed) ? gate.failed : []),
          ...(gate.test && gate.test.status === 'failed' ? ['test'] : []),
          ...(gate.lint && gate.lint.status === 'failed' ? ['lint'] : []),
        ]),
        reason: String(gate.reason || gate.message || '测试门 FAIL').slice(0, 300),
        missing: Array.isArray(gate.failed) && gate.failed.length ? gate.failed.map((x) => `${x} 验证未通过`) : ['验证未通过'],
      })
      // 失败触发升级（R7 切片四 / FR-10 / 护栏#4：不依赖 agent 主动）——剩余流程按厚档走
      writeFlowState(changeDir, { tier: 'thick', escalated_to: 'thick', upgrade_reason: `verify 实测失败（${gate.reason || 'test fail'}）——失败自动升厚` })
      resetThinStageRowOnUpgrade(cwd, change, specBase)
      console.error('   ⬆️ 已自动升厚档（tier=thick）：重入修复后剩余流程按厚档语义（归档不跳过 plan.md 校验）')
      reportMidFail('ledger')
      process.exit(1)
    }
    // 实测面对账（2026-09-25 修复③）：agent 可核对自己的测试有没有被扫到——命令/时长/结果文件
    // 一行打全（skip 路径 test/lint 为 null 显示 —；结果文件 test-result.json 含完整文件清单可回溯）。
    // skipped 标因（2026-09-25-platform-feedback-batch2 C）：跳过必须说为什么——环境缺件/无测试面/
    // 模块未命中/策略 skip 各有 reason，实测面透传首句让下游能区分。
    const fmt = (r) => r
      ? `${r.status}${r.command ? ` ← ${r.command}` : ''}${typeof r.durationMs === 'number' ? `（${(r.durationMs / 1000).toFixed(1)}s）` : ''}${r.resultPath ? ` 结果：${r.resultPath}` : ''}${r.status === 'skipped' && r.reason ? ` — 跳过原因：${String(r.reason).split('。')[0]}。` : ''}`
      : '—'
    gateSummaryText = `${turbo ? '⚡极速模式｜' : ''}test: ${fmt(gate && gate.test)}｜lint: ${fmt(gate && gate.lint)}｜门文件 ${Array.isArray(changedFiles) ? changedFiles.length : '?'} 个${gate && gate.testEvidence ? `｜三态证据 ${gate.testEvidence.status}${gate.testEvidence.change ? `（${gate.testEvidence.change}）` : ''}` : ''}${gate && gate.attribution ? `｜归属 ${gate.attribution.verdict}（${gate.attribution.allowed ? '放行留痕' : '阻断'}）` : ''}${_explicitVerdicts.length > 0 ? `｜显式项归属 ${[...new Set(_explicitVerdicts)].join('/')}` : ''}` /* 2026-12-30-closeout-evidence-head-drift-immunity：v3 分支 gate_summary 并入显式归属摘要（评审 P2）；2026-12-28-mm-t3-worktree-evidence FR-05：并入门禁证据三态（reused/executed/skipped，按变更） */
    console.log(`🧾 实测面对账 — ${gateSummaryText}`)
    try {
      const { appendVerifyFailureHistory } = await import('./flow-state.js')
      const _histSucc = appendVerifyFailureHistory(readFlowState(changeDir) || {}, null)
      writeFlowState(changeDir, {
        gate_summary: gateSummaryText,
        verify_failure: null,
        ...(_histSucc.length > 0 ? { verify_failure_history: _histSucc } : {}),
      })
    } catch { /* 存档 best-effort */ }
    if (_verifyPlanRecord) {
      try { writeFlowState(changeDir, { verify_plan: _verifyPlanRecord }) } catch { /* 存档 best-effort */ }
    }
    // FR 腐烂 suspect（2026-09-25-thin-fr-inject-parity）：quick-done 钩子迁轻量道（quick 退役后
    // 原侧悬空）——归属文件面触达域的 active FR 出收口 advisory 与遥测（2026-09-29 起不落盘）。advisory 不阻断。
    try {
      const rot = await rotSuspectFlow({ specBase, change, changeDir, files: changedFiles, cwd })
      try { _closeTrace?.cache('frRotSummary', rot.summaryStatus || 'unknown', rot.pending ? `pending=${rot.pending}` : null) } catch { /* trace fail-open */ }
      // P1-2 FR-03：FR 腐烂/待分析提醒合并为至多一行（原两行合并 + 附详情入口；换行归一为分号）
      const _rotMerged = [rot.warn, rot.warnInfo].filter(Boolean).map((s) => String(s).replace(/\s*\n\s*/g, '；'))
      if (_rotMerged.length > 0) console.warn(`${_rotMerged.join('；')}（详情：sillyspec knowledge fr-rot --change ${change}；详情：sillyspec flow status --change ${change} --json）`)
    } catch { /* rot fail-open */ }
    mark('ledger')

    // ── 绑定校验+自动补全（governance-autopilot，R21 实证 P1 修正：从 artifacts 移到 ledger
    //    之后——测试已跑、verify-runs/test-result.json 已生成，auto-bind 才有数据可读）──
    const { verifyRequirementBindings: _vrb } = await import('./flow-draft.js')
    let _rb = _vrb({ changeDir })
    if (_rb.applicable && _rb.emptySlots.length > 0) {
      // 2026-11-30-flow-autobind-runtime-root：改用本函数已解析的 runtimeRoot（原 platformOpts
      // 未声明 → ReferenceError 被吞 → 整块永不执行）；逻辑抽为可直测函数。
      let _autoFilled = 0
      try {
        _autoFilled = await autoFillRequirementBindings({ runtimeRoot, changeDir })
        if (_autoFilled > 0) _rb = _vrb({ changeDir })
      } catch { /* 自动补全 fail-soft */ }
      if (_rb.applicable && _rb.emptySlots.length > 0 && _autoFilled === 0) {
        console.error(`❌ 需求验证方式未作答：requirements.md ${_rb.emptySlots.length} 处（${_rb.emptySlots.slice(0, 4).join('、')}${_rb.emptySlots.length > 4 ? ' 等' : ''}）`)
        console.error(`   每条 FR 至少一行验证方式（自动化测试 / 复用已有测试 / 命令验证 / 行为实测 / 人工验收 / 共享验证 / 无需独立验证）；低风险可写一行 统一：<验证方式>；旧「不适用：<理由>」等价「无需独立验证」`)
        reportMidFail('ledger')
        process.exit(1)
      }
    }
    }
  }

  // ①.7b acceptance（v3 独立调度，2026-12-18-thin-flow-doc-protocol）：从 ledger 未完成分支移出——
  // 补答只重置 acceptance 而 ledger 保持 done 时，仍能重跑验收门（且不重跑 ledger 实测）。
  {
    const latestAcc = readFlowState(changeDir) || {}
    if (latestAcc.substeps?.acceptance === 'done') {
      skip('acceptance')
    } else {
      let accAnchor = null
      try { accAnchor = JSON.parse(readFileSync(runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`), 'utf8'))?.anchor } catch { /* 无 ledger */ }
      const accDesignExists = existsSync(join(changeDir, 'design.md'))
      const { acceptanceRequired: accRequired, isAdoptedBrainstormDesign: accAdopted } = await import('./flow-preflight.js')
      if (accRequired({ st: latestAcc, anchor: accAnchor, turbo, designExists: accDesignExists })) {
        if (contractItemsForAcceptance.length === 0) await populateContractItemsForAcceptance()
        renderAcceptanceChecklist(accAnchor)
        writeFlowState(changeDir, { acceptance_rendered_at: new Date().toISOString() })
        console.error(`⛔ 验收门（独立子步）：清单未记录，三选一后带 flag 重跑：`)
        console.error(`   💡 与断点②收口确认合并为同一次 AskUserQuestion（不连续问两次）：先 flow status --change ${change} 预呈现清单，一次问清测试结果+清单+选项`)
        console.error(`   ① self → flow done --change ${change} --acceptance self`)
        console.error(`   ② agent → flow done --change ${change} --acceptance agent --evidence <证据路径>`)
        console.error(`   ③ skip → flow done --change ${change} --acceptance skip`)
        await emitFlowBlock({ change, reasonCode: 'acceptance_required', reason: '验收门（独立子步）：清单未记录，三选一（self / agent / skip）后带 flag 重跑', missing: ['验收清单记录：flow done --acceptance <self|agent|skip>（与断点②合并为同一次询问）'] })
        reportMidFail('acceptance')
        process.exit(1)
      }
      if (turbo && !latestAcc.acceptance && isEntryGenDone(accAnchor) && !accAdopted(latestAcc, accDesignExists)) {
        writeFlowState(changeDir, { acceptance: { mode: 'skip', by: 'turbo', at: new Date().toISOString() } })
        console.log(`✍️ turbo 极速档验收留痕：acceptance={mode:skip, by:turbo}`)
      }
      mark('acceptance')
    }
  }

  // ②b patch：变更级 patch 留档（2026-09-25-thin-patch-bindings，noAI）：quicklog/patches 生态
  // 退役后审计件挂变更自身。范围=归属收窄后的本变更文件面（他侧声明剔除、含工作树未提交与
  // untracked 自拼 hunk），基=baseline，时点=done 冻结。fail-soft：失败只告警不阻断归档、
  // 不标 done（重入 done 重试）。
  let driftRefreeze = false
  // JSON-only 冻结形态（无主仓 change.patch，跨仓正文在 repos[]）——收口指引文案按它
  // 切换审计锚表述（2026-10-19-thin-empty-face-cross-repo-freeze）。
  let jsonOnlyFreeze = false
  // 本变更作者集（2026-11-24-token-commit-change-dir-attribution FR-07）：baseline..HEAD 窗口内目录
  // 规则层判 own 的提交（标题提及本变更名，或 task 提交触及本变更目录）的作者身份。供漂移检测、
  // 交付面锚定与两处「归属分不清」提示对分不清的无名 task 提交做作者补判——作者不在集内且集合
  // 非空 → 判他侧。best-effort：无基线/git 不可用/读取失败 → null（调用方维持保守 own）。
  let ownAuthorSet = null
  try {
    if (st.baseline_commit) {
      const { parseCommitLog, collectOwnAuthors, changesDirPrefixFor } = await import('./foreign-declared.js')
      const _ownLog = sharedCommitLogText(cwd, `${st.baseline_commit}..HEAD`, { trim: true })
      if (typeof _ownLog === 'string' && _ownLog) ownAuthorSet = collectOwnAuthors(parseCommitLog(_ownLog), change, changesDirPrefixFor(cwd, specBase))
    }
  } catch { ownAuthorSet = null }
  if (st.substeps?.patch === 'done') {
    // 处置漂移检测（2026-10-05-disposition-refreeze-drift，主清单 P1）：冻结后又有本变更交付
    // 提交时，幂等跳过会把 change.patch/review.json 停在处置前时点（归档审计件缺处置面，
    // 2026-10-05-flowdone-lintfail-output 收编活体复现）。漂移 → 自动重冻结（等价 --refreeze）
    // + review 已有结论则隔离旧 review.json（结论对着旧冻结面不作数）并重置标记强制重评。
    //
    // 冻结件存在性复查（2026-10-14-patch-refreeze-missing-artifact）：子步标记 done 而冻结件
    // 缺席（手工误删/上次写盘中断）时，旧逻辑 readFileSync 抛错被下方 catch 吞掉 → 幂等跳过
    // → 归档无审计冻结件（multi-agent-platform 2026-10-14 实证：verify-result 记「无冻结件」，
    // 只能按 git 手工重建）。存在性复查优先于子步状态：缺件按漂移同款自动重冻结（重冻面=
    // 当前 HEAD）；review 处置沿用漂移面同一隔离规则——缺基面无法判 governance-only，
    // 未锚定一律隔离（fail-safe 宁可多评）。
    const patchJsonPath = join(changeDir, 'change-patch.json')
    // 空面跨仓冻结（2026-10-19-thin-empty-face-cross-repo-freeze）：JSON-only 留档
    // （无 change.patch、repos[] 承载跨仓正文）是完整冻结，存在性复查不得判缺件。
    // 完整性以探针的 complete 为准（坏 JSON 即使 change.patch 在场也不可信）。
    const { missingFreezeLabels } = await import('./flow-parity.js')
    const missingFreeze = missingFreezeLabels(changeDir)
    let drifted = false
    let drift = null
    if (missingFreeze.length > 0) {
      drifted = true
      console.warn(`⚠️ 冻结件缺失：patch 子步标记 done 但 ${missingFreeze.join('、')} 不在——存在性复查优先于子步状态，按漂移同款自动重冻结（2026-10-14-patch-refreeze-missing-artifact）`)
    } else {
      try {
        const patchMeta = JSON.parse(readFileSync(patchJsonPath, 'utf8'))
        const { detectPatchDrift } = await import('./flow-parity.js')
        // 变更根前缀（2026-11-24-token-commit-change-dir-attribution）：无名 task 提交按触及的变更
        // 目录归属，目录口径取自 specBase（不写死 .sillyspec）。
        const { changesDirPrefixFor } = await import('./foreign-declared.js')
        // 声明面信号入参（2026-11-25-flow-patch-freeze-before-commit 族末路兜底）：design 文件
        // 变更清单（剥 NEW: 前缀）——归属四信号全失效形态下按声明文件在冻结后窗口 diff 的
        // 事实变动触发重冻结（detectPatchDrift 内判定，仅在零信号命中时介入）。
        let _declaredPaths = []
        try {
          // 声明面单一源（D-001@v1）：design 清单 ∪ micro_anchor.scope
          const { resolveDeclaredDeliveryFace } = await import('./change-list.js')
          _declaredPaths = resolveDeclaredDeliveryFace({ changeDir, st }).paths
        } catch { /* 清单缺失/不可解析 → 无声明面信号（走既有归属语义） */ }
        // ownership 口径（task-04 / FR-07）：冻结件带 ownershipDigest 且快照可用 → own 交付面 digest 比较
        //（他侧提交不触发漂移；ambiguous 提交触及 own/声明文件点名漂移）；旧冻结件缺字段 → 旧提交归属判定
        drift = detectPatchDrift({ cwd, change, freezeHead: patchMeta.head, changesDirPrefix: changesDirPrefixFor(cwd, specBase), ownAuthors: ownAuthorSet, declaredPaths: _declaredPaths, ownership: ownershipSnap, frozenDigest: patchMeta.ownershipDigest || null })
        if (drift.digestDrifted === true) {
          console.log(`   ℹ️ 漂移依据：own 交付面 digest 变化（冻结 ${String(drift.frozenDigest || '').slice(0, 12)} → 当前 ${String(drift.digestNow || '').slice(0, 12)}；他侧提交不改 own 行不触发）`)
        } else if (drift.digestDrifted === false && (drift.ambiguousTouches || []).length > 0) {
          console.log(`   ℹ️ 漂移依据：own 交付面 digest 未变，但归属不明提交触及本变更 own/声明文件（${drift.ambiguousTouches.slice(0, 2).join('；')}）`)
        }
        if (drift.drifted) {
          drifted = true
          console.warn(`⚠️ 审计时点漂移：patch 冻结（${String(patchMeta.head || '').slice(0, 8)}）后另有 ${drift.ownCommits.length} 个本变更交付提交（${drift.ownCommits.slice(0, 3).join('；')}${drift.ownCommits.length > 3 ? ' 等' : ''}）——幂等跳过会把审计件停在处置前时点`)
        }
        // 归属分不清提示（2026-11-24-token-commit-change-dir-attribution FR-06，advisory）：窗口内
        // 「分不清」形态的无名 task 提交点名——判定与评审处置不变，只让误判可见。置于漂移判定
        // 之外：FR-07 下被作者补判排除的提交不触发漂移，仍必须出现在提示里（漏判可见）。
        try {
          const { listAmbiguousTokenCommits, formatAmbiguousTokenCommits } = await import('./foreign-declared.js')
          const _ambAll = listAmbiguousTokenCommits({ cwd, sinceRef: patchMeta.head, changesDirPrefix: changesDirPrefixFor(cwd, specBase), ownAuthors: ownAuthorSet }) || []
          const _ambDrift = _ambAll.filter((c) => !c.byAuthorExcluded)
          const _ambExcluded = _ambAll.filter((c) => c.byAuthorExcluded)
          if (drift.drifted && _ambDrift.length > 0) {
            console.warn(`   ⚠️ [归属分不清·advisory] 冻结后有 ${_ambDrift.length} 笔带 task token、未写变更名、未触及任何变更目录——无法判断归属，已按本变更提交处理并触发漂移: ${formatAmbiguousTokenCommits(_ambDrift)}`)
            console.warn('   若属他侧，请其提交标题带上变更名（(<变更名> task-NN)）后重跑；本提示不改变归属与漂移判定')
          }
          if (_ambExcluded.length > 0) {
            console.warn(`   ℹ️ [归属分不清·advisory] 冻结后有 ${_ambExcluded.length} 笔同形态提交因作者与本变更自身提交不同已按他侧处理（不计入漂移）: ${formatAmbiguousTokenCommits(_ambExcluded)}`)
            console.warn('   若确属本变更（同一变更换了 git 身份提交），请其提交标题带上变更名（(<变更名> task-NN)）后重跑')
          }
        } catch { /* 提示失败不影响漂移处置 */ }
      } catch { /* 漂移检测失败按现状幂等跳过（fail-safe 不新造阻断面） */ }
    }
    if (drifted) {
      // 隔离先行（评审处置 P3：时间戳槽位防跨代覆盖——单槽 .superseded 在 Windows renameSync
      // 同名碰撞会抛错；隔离失败则整体退回现状幂等跳过（fail-safe：漂移处理要么完整交付要么
      // 不动，不留半套状态），指引人工处置后重跑）
      const reviewPath = join(changeDir, 'review.json')
      let quarantineOk = true
      if (existsSync(reviewPath)) {
        // 重冻结目标 HEAD：漂移面取 detectPatchDrift.head；缺件重冻面取当前 HEAD（重冻结将锚定该面）。
        // 锚定保留判定（2026-10-06-review-anchor-and-negation 实测竞态：复审对着当前 HEAD
        // 做的 PASS 结论落盘 26 秒后被「重冻结时刻在场=过期」口径误隔离）：reviewedAgainst
        // 命中重冻结目标 HEAD = 评审对象即最新交付面，结论有效——保留不隔离、review 标记不重置。
        // 缺省/读失败/格式非法按未锚定处理，隔离行为不变（fail-safe 宁可多评）。
        const refreezeHead = drift ? drift.head : String(gitQuiet(cwd, ['rev-parse', 'HEAD']) || '').trim()
        let anchoredToHead = false
        try {
          const { reviewAnchoredToHead } = await import('./flow-review.js')
          anchoredToHead = reviewAnchoredToHead(reviewPath, refreezeHead)
        } catch { /* 锚定判定失败按未锚定处理 */ }
        if (anchoredToHead) {
          console.log(`   review.json 已锚定当前 HEAD（reviewedAgainst 命中 ${String(refreezeHead || '').slice(0, 8)}）——评审对象即最新交付面，结论保留不隔离`)
        } else if (drift && drift.governanceOnly && !drift.touchedPromiseFace) {
          // 治理面等价保留（2026-10-10-drift-review-governance-keep，坑 drift-review-governance-loop
          // 用户实证）：评审结论的对象是交付面——窗口内本变更提交只碰 .sillyspec/** 治理文件且
          // 未触本变更 requirements/design（承诺面也是评审对象）时，结论对最新交付面逐字节等价，
          // 保留不隔离不重置标记；change.patch 仍走下方 driftRefreeze 自动重冻结（FR-01 后治理
          // 工件不入冻结面——治理修复的留档真相=归档目录本体文件，重冻结保交付面时点对齐）
          // （审计件覆盖最新提交面不变量不破）。此前任何后缀提交一律隔离重评——评审后修一个
          // P2 文档措辞也付整轮子代理评审费（循环，被迫手工重排执行顺序自赎）。
          console.log(`   review.json 保留不隔离——窗口内本变更提交仅触及治理文件（${drift.ownFiles.length} 个，未触 requirements/design），评审对象（交付面）未变，结论对最新面等价；change.patch 自动重冻结（治理工件不入冻结面，治理修复随归档目录本体留档）`)
        } else {
          // 交付面锚定（2026-10-24-flow-done-review-artifact-drift-loop，坑实证三连循环）：
          // 复审锚之后的 own 提交只碰治理文件（review.json 自身提交的典型形态）→ 评审对象
          // （交付面）自锚点起未变，保留。堵两保留路径的复合盲区：reviewAnchoredToHead 要求
          // 锚==当前 HEAD（隔着 review.json 提交即恒 false）；governanceOnly 聚合整个冻结窗
          // （复审已覆盖的更早修复提交把 ownFiles 拖进交付文件 → 恒 false）→ 隔离重评 →
          // 重评再提交 review.json 又前移……循环。度量单位从窗口换成锚点：锚后才是复审未见。
          let _deliveryAnchored = null
          try {
            const { extractAnchorSha } = await import('./flow-review.js')
            const { deliveryFaceAnchoredAfter } = await import('./flow-parity.js')
            const { changesDirPrefixFor } = await import('./foreign-declared.js')
            const _raw = JSON.parse(readFileSync(reviewPath, 'utf8'))
            const _anchor = extractAnchorSha(_raw && _raw.reviewedAgainst)
            // 声明面（ownership 口径下归属不明提交触及 own/声明文件的判据）与 drift 子步同源解析
            let _anchorDeclared = []
            try {
              const { resolveDeclaredDeliveryFace } = await import('./change-list.js')
              _anchorDeclared = resolveDeclaredDeliveryFace({ changeDir, st }).paths
            } catch { /* 清单缺失 → 空声明面 */ }
            _deliveryAnchored = _anchor ? deliveryFaceAnchoredAfter({ cwd, change, anchorSha: _anchor, changesDirPrefix: changesDirPrefixFor(cwd, specBase), ownAuthors: ownAuthorSet, ownership: ownershipSnap, declaredPaths: _anchorDeclared }) : null
          } catch { /* 锚读取/判定失败 → 走隔离（fail-safe 宁可多评） */ }
          if (_deliveryAnchored && _deliveryAnchored.ok) {
            console.log(`   review.json 保留不隔离——复审锚（reviewedAgainst）之后的本变更提交仅触及治理文件（${_deliveryAnchored.ownCount} 个提交，未触 requirements/design），评审对象（交付面）自锚点起未变，结论有效；change.patch 自动重冻结（治理工件不入冻结面）`)
          } else {
            const ts = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '')
            try {
              renameSync(reviewPath, `${reviewPath}.superseded-${ts}`)
              console.warn(`   旧 review.json 已隔离为 review.json.superseded-${ts}（评审结论对着旧冻结面）——重新执行评审任务书后再收口`)
            } catch (e) {
              quarantineOk = false
              console.error(`   ⚠️ 旧 review.json 隔离失败（${e.message}）——本次保持现状幂等跳过，手动删除/改名 ${reviewPath} 后重跑（将自动重冻结+重评）`)
            }
          }
        }
      }
      if (quarantineOk) {
        driftRefreeze = true
        if (st.substeps?.review === 'done' && !existsSync(reviewPath)) {
          // 双故障边界（评审 P3 处置披露）：writeFlowState 盘写失败时内存重置保本运行正确；
          // 极端双故障（隔离成功+盘写失败）下轮残留 done 且 review.json 缺席 → review 子步
          // backfill 按 exempt 误读——该窄路径未测（需 I/O 故障注入，design 边界披露）
          try { writeFlowState(changeDir, { substeps: { review: null, 'risk-recheck': null }, review_binding: null, review_dispatch: null }) } catch { /* 见上边界注释 */ }
          if (st.substeps) { st.substeps.review = null; st.substeps['risk-recheck'] = null }
          if (!existsSync(reviewPath)) console.warn('   review 豁免口径对着旧冻结面——review 子步标记已重置，本次重新定档')
          // 冻结面漂移重评 = 新轮次（九次复核返修 P0）：旧快照/冻结标记/已冻结收据整体失效
          // ——收据引用的补丁与评审摘要已过期，不得被新轮次沿用。
          invalidateReviewEvidence(changeDir, '冻结面漂移重评')
        }
      }
    }
    if (!driftRefreeze) {
      skip('patch')
      // 冻结时点披露（坑 2026-11-13-flow-done-patch-refreeze-skip-on-rework 建议③）：skip 语义
      // 是「幂等跳过」不是「内容最新」——冻结 head 落后当前 HEAD 时显式提示，返工/并行交付
      // 后审计件时点一目了然（窗口内本变更交付提交已由上方漂移检测自动重冻结；未触发重冻结
      // 而审计需覆盖最新面的场景给人工留档指引）。
      try {
        const _pm = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8'))
        const _curHead = gitQuiet(cwd, ['rev-parse', 'HEAD'])
        if (_pm && _pm.head && _curHead && String(_pm.head).trim() !== String(_curHead).trim()) {
          console.warn(`⚠️ patch 幂等跳过但冻结时点落后：冻结 head=${String(_pm.head).slice(0, 8)} ≠ 当前 HEAD=${String(_curHead).trim().slice(0, 8)}——冻结件不含此后提交（返工/他侧）。审计需覆盖最新面时以 git diff baseline..HEAD 人工留档并在归档说明注明冻结时点`)
        }
      } catch { /* 冻结件读取失败不追加提示 */ }
    }
  }
  if (st.substeps?.patch !== 'done' || driftRefreeze) {
    // patch 将重新冻结（含显式 --refreeze / 漂移重冻结）→ v3 旧 risk-recheck 结论失效
    if (st.doc_protocol === 'v3') {
      try { writeFlowState(changeDir, { substeps: { 'risk-recheck': null } }) } catch { /* best-effort */ }
      if (st.substeps) st.substeps['risk-recheck'] = null
    }
    let patchOk = false
    let orphanGapCount = 0
    try {
      // patch 面 = 本变更可归属的交付面（2026-10-12-close-trace-freeze-integrity FR-01 收敛）：
      // ①baseline..HEAD 提交面过滤 .sillyspec/（只留 docs/ 交付文档——治理工件目录不入冻，
      // 对齐 execute --done 沉淀资产面投影；工件真相随归档目录本体入库，patch 再冻是冗余且
      // 掩盖「可归属面为空」哨兵——ws-ref-ws-name +137/-0 全工件 0 代码实证）②独占树未提交
      // 交付面（worktree/--freeze-dirty）。他侧 quicklog/knowledge WIP 不入；提交面再过他侧
      // 声明切分（他侧同窗口提交的防线）。
      if (!st.baseline_commit) {
        console.log('📦 patch 留档跳过：无 git 基线（无历史仓）')
        patchOk = true
      } else {
        // ── 归属快照四分量签名比对（2026-12-24-micro-scope-delivery-governance D-005@v2 / FR-06 / R-03 P0）──
        // 本块 = 任何冻结计算（首次冻结 / 漂移或缺件触发的自动重冻结）的入口；幂等跳过路径不进此块（不重解析）。
        // 实时重算 ownershipSnapshotSig 与预检时点签名比对：全部一致 → 复用顶部快照（同次收口恰 1 次归属解析）；
        // 任一分量漂移 → 重新解析 1 次并留痕，新快照同时供 acceptedGapCovers（已签收文件实测窗口内再改 →
        // 新 hunk 锚点不落在签收集 → 重新进缺口，不被历史签收免拦）；无预检签名（预检被 patchDone 守卫跳过的
        // 续跑路径 / 预检异常）或签名不可得（git 失败）→ 无法证明无漂移，保守重解析 1 次并留痕（FR-06 明示例外）。
        try {
          if (ownershipSnap || _preflightSig) {
            const { ownershipSnapshotSig } = await import('./flow-preflight.js')
            let _tSeg = Date.now()
            const _sigNow = ownershipSnapshotSig({ cwd, specBase, ownership: ownershipSnap })
            _patchSeg['patch:sig'] = Date.now() - _tSeg
            const _SIG_KEYS = [['head', 'head'], ['status', 'statusSha'], ['content', 'contentSha'], ['claims', 'claimsSig']]
            const _driftParts = (_sigNow && _preflightSig) ? _SIG_KEYS.filter(([, k]) => _preflightSig[k] !== _sigNow[k]).map(([n]) => n) : []
            if (_sigNow && _preflightSig && _driftParts.length > 0) {
              const { resolveChangeOwnership: _reResolve } = await import('./change-ownership.js')
              _tSeg = Date.now()
              const _re = await _reResolve({ cwd, specBase, change, opts: { maxBlameLines: 20000 } })
              _patchSeg['patch:resolve'] = Date.now() - _tSeg
              if (_re && _re.legacyFallback !== true) ownershipSnap = _re
              console.log(`   ℹ️ 归属快照漂移重解析（${_driftParts.join('/')}）——实测窗口内归属输入面变化，按新快照冻结与签收判定`)
            } else if (!_sigNow || !_preflightSig) {
              const { resolveChangeOwnership: _reResolve } = await import('./change-ownership.js')
              _tSeg = Date.now()
              const _re = await _reResolve({ cwd, specBase, change, opts: { maxBlameLines: 20000 } })
              _patchSeg['patch:resolve'] = Date.now() - _tSeg
              if (_re && _re.legacyFallback !== true) ownershipSnap = _re
              console.log(`   ℹ️ 归属快照重解析（无预检签名${_sigNow ? '' : '，签名不可得'}，冻结前保守重解析）`)
            }
          }
        } catch { /* 签名比对失败 fail-safe：沿用顶部快照（权威门既有路径） */ }
        const _tSegFreeze = Date.now()
        const ownPrefix = `.sillyspec/changes/${change}/`
        // A5：冻结面提交清单走快照共享（与 changedFilesSinceBaseline/预检同源）
        const diffList = sharedDiffNameOnlyPaths(cwd, `${st.baseline_commit}..HEAD`)
        const committedRaw = (diffList || []).map((s) => s.replace(/\\/g, '/')).filter(Boolean)
        // 提交面过滤抽为 flow-parity.filterCommittedFace（2026-09-27-tool-debt-cleanup：
        // +.sillyspec/docs/ 交付文档保留——模块卡漏出审计 patch 的评审 P2 修复）
        const { filterCommittedFace } = await import('./flow-parity.js')
        // 交付面声明（2026-11-30-freeze-declared-governance-face）：design 文件变更清单显式
        // 声明的工具治理路径（如 .claude/skills/**）优先于噪音过滤进入冻结面；同一清单喂给
        // collectFreezeFiles 的交付面收窄（下方复用，不重复解析）。
        let _declaredFace = []
        try {
          // 声明面单一源（D-001@v1）：design 清单 ∪ micro_anchor.scope——micro 的 dirty 门 / 冻结面 / 预检同一声明面
          const { resolveDeclaredDeliveryFace } = await import('./change-list.js')
          _declaredFace = resolveDeclaredDeliveryFace({ changeDir, st }).paths
        } catch { /* 清单缺失/不可解析 → 无声明面 → 原行为 */ }
        // 显式传 cwd/specBase/baseline（2026-11-24-token-commit-change-dir-attribution）：提交归属按仓内
        // 变更根判定，`--dir <仓>` 从仓外调用时不得落到进程 cwd。
        // ownership 口径（2026-12-18-shared-repo-change-ownership task-04）：快照可用时只保留含本变更 own 证据的
        // 文件（文件级 own 或任一 hunk own 锚点）——被剔除面随 excludedHunks/提示留痕；未传保持旧行为。
        const committedRes = filterCommittedFace(committedRaw, ownPrefix, { cwd, specBase, baselineCommit: st.baseline_commit, declaredPaths: _declaredFace, ownership: ownershipSnap, returnExcluded: true })
        const committed = committedRes.files
        const committedExcluded = committedRes.excluded
        if (ownershipSnap && committedExcluded.length > 0) {
          console.log(`ℹ️ 冻结面剔除 ${committedExcluded.length} 个无本变更 own 证据的提交面文件（他侧/归属不明，不进 change.patch；reason 标注剔除段）：${committedExcluded.slice(0, 3).map((e) => `${e.path}（${e.reason}）`).join('、')}${committedExcluded.length > 3 ? ' 等' : ''}`)
        }
        // 提交面声明对账 + 非阻断提醒（P0-2 FR-02；坑 parallel-session-stale-snapshot-carried-in-commit，
        // 2026-09-26 实证：daemon 遥测主题提交整体夹带并行会话旧分叉 page.tsx，静默回滚 main 已落地
        // 三处功能——git 无冲突、聚焦测试不覆盖挂载面，绿灯直过）。实际交付由冻结面 + 归属快照生成，
        // 按证据分四类：declared / auto_reconciled（合格测试文件自动对账记 execution_supplements，
        // 不改 design 声明、不扩大批准范围）/ undeclared / ownership_unknown。提醒归「非阻断提醒」，
        // 不再引导编辑受管 design 正文；声明面全空时仍降为「无声明面」提示不指认夹带。
        try {
          // 声明面 = design 清单 ∪ micro_anchor.scope（resolveDeclaredDeliveryFace 单一源）∪ requirements 测试绑定；
          // 匹配按 scopeEntryMatches（D-011@v1 矩阵）——目录 scope 下真实交付不误报夹带。
          const declared = []
          const { resolveDeclaredDeliveryFace, scopeEntryMatches } = await import('./change-list.js')
          for (const p of resolveDeclaredDeliveryFace({ changeDir, st }).paths) declared.push(p)
          const { extractRequirementBindings } = await import('./flow-draft.js')
          const { testAnchorFile } = await import('./test-bindings.js')
          for (const row of extractRequirementBindings({ changeDir, change })) {
            for (const t of row.tests || []) declared.push(testAnchorFile(t))
          }
          const deliverables = committed.filter((f) => !f.startsWith('.sillyspec/'))
          const { reconcileDeclaration, mergeExecutionSupplements } = await import('./flow-reconcile.js')
          const { computeSpecDependencyBasis } = await import('./flow-validity.js')
          let basisNow = null
          try { basisNow = computeSpecDependencyBasis({ changeDir, st }) } catch { basisNow = null }
          const approvalBasis = st.spec_baseline && st.spec_baseline.dependency_basis ? st.spec_baseline.dependency_basis : basisNow
          // 补丁段证据只在存在未声明交付候选时取（避免大仓每轮多余 git diff）
          const unknownCandidates = deliverables.filter((f) => !declared.some((d) => scopeEntryMatches(f, d)))
          let patchSegText = ''
          if (unknownCandidates.length > 0 && unknownCandidates.length <= 50 && st.baseline_commit) {
            try {
              patchSegText = String(gitQuiet(cwd, ['diff', '-U0', '--no-color', `${st.baseline_commit}..HEAD`, '--', ...unknownCandidates]) || '')
            } catch { patchSegText = '' }
          }
          const rec = reconcileDeclaration({
            changeDir, change, st,
            patchText: patchSegText,
            frozenFiles: deliverables,
            ownership: ownershipSnap,
            declaredPaths: declared,
            approvalBasis,
            currentBasis: basisNow,
            microScope: st.mode === 'micro' && Array.isArray(st.micro_anchor?.scope) ? st.micro_anchor.scope : [],
            head: ownershipSnap?.head || null,
          })
          if (rec.supplements.length > 0) {
            const curSup = readFlowState(changeDir) || st
            const { merged, added } = mergeExecutionSupplements(curSup.execution_supplements, rec.supplements)
            if (added.length > 0) {
              writeFlowState(changeDir, { execution_supplements: merged })
              st.execution_supplements = merged
            }
            console.log(`ℹ️ 执行期补充自动对账（不修改 design 声明、不扩大批准范围）：${added.map((s) => `${s.path}（${s.kind}）`).join('、')} 已记入 execution_supplements；补充测试仍按新冻结补丁重新验证`)
          }
          const suspicious = [...rec.classified.undeclared, ...rec.classified.ownership_unknown]
          if (declared.length > 0 && suspicious.length > 0) {
            const unknownCnt = rec.classified.ownership_unknown.length
            console.warn(`⚠️ [非阻断提醒·提交面夹带嫌疑] ${suspicious.length} 个 baseline..HEAD 提交文件未被本变更声明面提及且未通过测试文件自动对账${unknownCnt > 0 ? `（其中 ${unknownCnt} 个归属不明）` : ''}: ${suspicious.slice(0, 5).join('、')}${suspicious.length > 5 ? ' 等' : ''}`)
            console.warn(`   仅提示不阻断：属并行会话在途 → 整文件覆盖即静默回滚风险，收口提交用显式 pathspec 隔离（AGENTS.md 规则 11）；确属本变更的测试文件需满足「归属证据 + 新增/无弱化 + 契约/清单/范围/风险未变」才会自动对账，非测试文件走显式重新批准（会重建基线并使依赖结果按分量失效），通常无需操作`)
          } else if (declared.length === 0 && deliverables.length > 0) {
            console.warn(`⚠️ [非阻断提醒] 本变更无任何文件声明面（design 无清单、micro 无 scope、requirements 无绑定），提交面 ${deliverables.length} 个交付文件无法归因——如需声明面锚点请经显式重新批准补 design「文件变更清单」`)
          }
        } catch { /* 声明面解析失败不阻断冻结 */ }
        // 归属分不清提示（2026-11-24-token-commit-change-dir-attribution FR-06，advisory）：窗口内
        // 「带 task token、未写变更名、未触及任何变更目录」的提交分不清是谁的，保守算本变更
        // ——其文件进了冻结面时点名，让误判可见可追。FR-07：被作者补判排除的另起一行注明已按
        // 他侧处理（其文件不进冻结面）。纯提示：不改归属/漂移判定、不阻断收口。
        try {
          const { listAmbiguousTokenCommits, formatAmbiguousTokenCommits, changesDirPrefixFor } = await import('./foreign-declared.js')
          const _ambPrefix = changesDirPrefixFor(cwd, specBase)
          const _ambAll = listAmbiguousTokenCommits({ cwd, sinceRef: st.baseline_commit, changesDirPrefix: _ambPrefix, ownAuthors: ownAuthorSet }) || []
          const _ambInFace = _ambAll.filter((c) => !c.byAuthorExcluded && (c.files || []).some((f) => committed.includes(f)))
          if (_ambInFace.length > 0) {
            console.warn(`⚠️ [归属分不清·advisory] 窗口内有 ${_ambInFace.length} 笔提交带 task token、未写变更名、未触及任何变更目录——无法判断归属，已按本变更处理（其文件进了冻结面）: ${formatAmbiguousTokenCommits(_ambInFace)}`)
            console.warn('   若属他侧，请其提交标题带上变更名（(<变更名> task-NN)）后重跑；本提示不改变归属与漂移判定')
          }
          const _ambExcluded = _ambAll.filter((c) => c.byAuthorExcluded)
          if (_ambExcluded.length > 0) {
            console.warn(`ℹ️ [归属分不清·advisory] 窗口内有 ${_ambExcluded.length} 笔同形态提交因作者与本变更自身提交不同已按他侧处理: ${formatAmbiguousTokenCommits(_ambExcluded)}`)
            console.warn('   若确属本变更（同一变更换了 git 身份提交），请其提交标题带上变更名（(<变更名> task-NN)）后重跑')
          }
        } catch { /* 提示失败不阻断冻结 */ }
        // 提交面不过 foreign 声明切分（2026-09-25-sentinel-evidence-freeze ⑤：已提交的文件就是
        // 本变更的——陈旧声明的旧变更不该抢走 baseline..HEAD 里我实际提交的文件，静默少文件+门禁
        // 静默 skipped 是平台狗粮实证。foreign 声明切分保留给 dirty 面与 attributedChangedFiles
        // （实测面/FR 域路由）——那里归属确实模糊。）
        // dirty 面切分 + 警告不再静默：
        let dirtyForeign = []
        try {
          const { splitOwnVsForeignDiffFiles } = await import('./foreign-declared.js')
          const statusEntries = snapshotStatusZ(cwd) || []
          const dirtyAll = statusEntries
            .map((entry) => entry && typeof entry.path === 'string' ? entry.path.replace(/\\/g, '/') : '')
            .filter((f) => f && !f.startsWith('.sillyspec/'))
          if (dirtyAll.length > 0) {
            const dirtySplit = splitOwnVsForeignDiffFiles(cwd, change, dirtyAll, { specBase })
            dirtyForeign = dirtySplit.foreign
          }
        } catch { /* dirty 切分失败不阻断 */ }
        if (dirtyForeign.length > 0) {
          console.warn(`⚠️ patch 留档：${dirtyForeign.length} 个 dirty 文件被其他活跃变更声明排除（${dirtyForeign.slice(0, 3).map((x) => `${x.file}←${x.owners[0]}`).join(', ')}${dirtyForeign.length > 3 ? ' 等' : ''}）——如有误（陈旧声明），清理该旧变更或用 --refreeze 重冻结`)
        }
        // 冻结面收集（2026-09-25-thin-r16-patches 修复①）：committed 为主；会话专属 worktree
        // （gate-snapshot 同款路径判定）下未提交 dirty 交付面一并入冻结——独占树内全归属本变更；
        // 共享主仓 dirty 无法归属只警告（他侧声明免警告），审计缺口显式化不再静默。
        let exclusiveFrom = null // 'flag' | 'worktree' | null——入冻路径来源（输出标签区分）
        if (freezeDirty === true) {
          exclusiveFrom = 'flag' // --freeze-dirty：显式声明非他侧声明 dirty 全归属本变更（独占树自动路径的手动版）
        } else {
          try {
            const { shouldSkipGateSnapshotForWorktree } = await import('./run/gate-snapshot.js')
            if (shouldSkipGateSnapshotForWorktree(cwd)) exclusiveFrom = 'worktree'
          } catch { /* 判定异常按共享主仓 */ }
        }
        const exclusive = exclusiveFrom != null
        let freeze = null
        // 交付面收窄（2026-11-28-dirty-gate-deliverable-scope FR-01~03）：design 文件变更清单
        // 非空时面外 dirty 降 advisory；清单缺失/不可解析 → declaredPaths 空 → 原 fail-closed。
        // 清单已在提交面过滤前解析（_declaredFace），此处直接复用。
        try {
          const { collectFreezeFiles } = await import('./flow-parity.js')
          freeze = collectFreezeFiles({ cwd, specBase, change, committed, exclusive, declaredPaths: _declaredFace, ownership: ownershipSnap, freezeDirty })
        } catch { freeze = { files: [...committed], dirtyAdded: [], dirtyWarned: [], dirtyOutsideFace: [], dirtyForeign: [], explicitDeclared: [] } }
        _patchSeg['patch:freeze'] = Date.now() - _tSegFreeze
        // --freeze-dirty 显式声明语义（P0-2 返修）：用户已确认 dirty 全归本变更 → 除他侧声明外，
        // 全部 dirty 交付文件并入冻结面（不再因「无声明面/存在归属快照」被静默留在 dirtyWarned 导致
        // 冻结补丁缺工作区内容、与已验证工作区不一致）；显式声明同时记录 freeze_dirty 内容哈希锚。
        if (freezeDirty === true && Array.isArray(freeze.dirtyWarned) && freeze.dirtyWarned.length > 0) {
          const _extra = freeze.dirtyWarned.filter((f) => typeof f === 'string' && f && !f.startsWith('.sillyspec/'))
          if (_extra.length > 0) {
            freeze.files = [...new Set([...(freeze.files || []), ..._extra])]
            freeze.dirtyAdded = [...new Set([...(freeze.dirtyAdded || []), ..._extra])]
            freeze.explicitDeclared = [...new Set([...(freeze.explicitDeclared || []), ..._extra])]
            freeze.dirtyWarned = []
          }
        }
        if (Array.isArray(freeze.dirtyForeign) && freeze.dirtyForeign.length > 0) {
          console.log(`ℹ️ ${freeze.dirtyForeign.length} 个 dirty 文件按 ownership 判他侧（提交事实）排除——不入冻结面也不计缺口：${freeze.dirtyForeign.slice(0, 3).join('、')}${freeze.dirtyForeign.length > 3 ? ' 等' : ''}`)
        }
        if (Array.isArray(freeze.dirtyOutsideFace) && freeze.dirtyOutsideFace.length > 0) {
          console.log(`ℹ️ ${freeze.dirtyOutsideFace.length} 个交付面外 dirty 已按 advisory 放行（不影响冻结面，非本变更交付缺失）：${freeze.dirtyOutsideFace.slice(0, 5).join('、')}${freeze.dirtyOutsideFace.length > 5 ? ' 等' : ''}`)
        }
        if (freeze.dirtyAdded.length > 0) {
          console.log(`🔒 ${exclusiveFrom === 'flag' ? '--freeze-dirty 显式声明' : '会话专属 worktree'}：${freeze.dirtyAdded.length} 个未提交交付文件一并入冻结面`)
        }
        // --freeze-dirty 显式声明记录（2026-12-18-shared-repo-change-ownership task-04 / D-004@v4 约束 4 / FR-06）：
        // 声明面内 ambiguous 文件以 explicit-declaration 并入时，把当次内容哈希 + 工作区 hunk 三元锚点写入
        // flow-state.freeze_dirty——resolver 仅对内容哈希/锚点与记录匹配的 hunk 赋 explicit-declaration；声明后
        // 文件再有新增修改 → 不匹配旧记录 → 重新判 ambiguous（需重新声明/提交/claim 覆盖），禁止一次声明永久认领。
        if (Array.isArray(freeze.explicitDeclared) && freeze.explicitDeclared.length > 0) {
          try {
            const { workingHunkAnchors } = await import('./change-ownership.js')
            const { createHash } = await import('node:crypto')
            const files = freeze.explicitDeclared.map((p) => {
              let sha = null
              try { sha = createHash('sha256').update(readFileSync(join(cwd, p))).digest('hex') } catch { sha = null }
              return { path: p, contentSha256: sha, anchors: ownershipSnap ? workingHunkAnchors(ownershipSnap, p) : undefined }
            })
            writeFlowState(changeDir, { freeze_dirty: { at: new Date().toISOString(), by: process.env.SILLYSPEC_SESSION_ID || null, files } })
            console.log(`📋 freeze_dirty 显式声明已记录 ${files.length} 个声明面内归属不明文件（绑定当次内容哈希/锚点——声明后再改需重新声明）：${files.map((f) => f.path).slice(0, 3).join('、')}${files.length > 3 ? ' 等' : ''}`)
          } catch (e) { console.warn(`⚠️ freeze_dirty 显式声明记录失败（本轮仍按显式声明并入冻结面；重跑可补记）：${(e && e.message) || e}`) }
        }
        // 已知残渣剔除留痕（2026-10-23-dirty-gate-ignore）：collectFreezeFiles 单一源剔除
        // dirty_gate_ignore 命中面——每轮一行可审计（配了什么、剔了几个），预检同源继承。
        if (Array.isArray(freeze.dirtyIgnored) && freeze.dirtyIgnored.length > 0) {
          console.log(`ℹ️ ${freeze.dirtyIgnored.length} 个 dirty 文件按 local.yaml dirty_gate_ignore 剔除（已知残渣面，不入冻结缺口）：${freeze.dirtyIgnored.slice(0, 3).join('、')}${freeze.dirtyIgnored.length > 3 ? ' 等' : ''}`)
        }
        if (freeze.dirtyWarned.length > 0) {
          // 签收面剔除（2026-11-19-closeout-noise-fix，负面③）：--accept-dirty-gap 持久化对齐
          // --accept-empty-face 语义——签收文件清单入 flow-state，断点续跑已签收面免拦（此前每轮
          // 都要重新带 flag 且缺口数字随时点漂移，「2 跳 31」的误判形态）；增量面（不在签收清单）
          // 仍拦——签收不随时间扩散。
          // 三元锚点覆盖（2026-12-18-shared-repo-change-ownership task-04 / FR-06 / T31）：签收记录带
          // hunks[path] 时，当前工作区 hunk 锚点须全部落在签收集内才算已签收——新增 hunk 或撤销后
          // 异位重现（同内容同上下文、lineNo 不同）重新进入缺口；旧式仅 files 清单按文件级判定。
          const _acceptedEntryRaw = st && st.accept_dirty_gap && typeof st.accept_dirty_gap === 'object' ? st.accept_dirty_gap : null
          // 锚点外置惰性加载（2026-12-24-dirty-gap-anchors-file）：摘要记录先回填 hunks 再判定——三元覆盖语义零变化；
          // 锚点文件缺失/损坏时 withAcceptedGapHunks 原样返回走既有文件级回退并 warn 留痕
          let _acceptedEntry = _acceptedEntryRaw
          if (_acceptedEntryRaw && !_acceptedEntryRaw.hunks) {
            try {
              const { withAcceptedGapHunks } = await import('./flow-parity.js')
              _acceptedEntry = withAcceptedGapHunks(_acceptedEntryRaw, changeDir)
            } catch { /* 加载面异常按原记录判定 */ }
          }
          const _accepted = _acceptedEntry && Array.isArray(_acceptedEntry.files) ? _acceptedEntry.files : null
          let _gaps = freeze.dirtyWarned
          if (_accepted) {
            const { acceptedGapCovers } = await import('./flow-parity.js')
            _gaps = freeze.dirtyWarned.filter((f) => !acceptedGapCovers(_acceptedEntry, f, ownershipSnap))
          }
          if (_gaps.length === 0) {
            console.log(`ℹ️ ${freeze.dirtyWarned.length} 个 dirty 缺口全部在此前 --accept-dirty-gap 签收清单内（增量 0）——按签收免拦，重跑不再要求重新处置（签收清单留痕 flow-state accept_dirty_gap）`)
          } else {
          console.warn(`⚠️ ${_gaps.length} 个未提交交付文件未入冻结面${_accepted ? `（增量——另有 ${freeze.dirtyWarned.length - _gaps.length} 个已按签收免拦）` : ''}（共享主仓无法归属）——三选一：`)
          console.warn(`   ① 先提交这些文件（信息尾缀带变更名）后重跑 ② 确认全部归属本变更：重跑 flow done --freeze-dirty 并入冻结 ③ 确认接受审计缺口：重跑 flow done --accept-dirty-gap（缺口数随 change-patch.json 留痕）。Git 中间提交归档后用 sillyspec push 压扁并推送（见收口指引）`)
          console.warn(`   ${_gaps.slice(0, 3).join('、')}${_gaps.length > 3 ? ' 等' : ''}`)
          // 时点快照解释行（2026-11-19-closeout-noise-fix，负面③）：预检（实测门前）与权威门
          // （实测门后）数字都是时点快照，中间隔完整实测+处置窗口——数字变大不是口径漂移。
          if (_preflightDirtyCount !== null && _preflightDirtyCount < freeze.dirtyWarned.length) {
            console.warn(`   ℹ️ 缺口数字是时点快照：收口预检（实测前）${_preflightDirtyCount} 个 → 权威门（实测后）${freeze.dirtyWarned.length} 个——实测窗口内 dirty 面新增（测试产物/并行会话/处置期改动都可能），非口径漂移`)
          }
          // 收口阻断门（2026-10-08-thin-done-dirty-gate-and-paren-attribution，坑①修复：
          // multi-agent-platform docs/sillyspec/thin-done-src-commit-order-and-attribution-paren.md）
          // ——旧行为警告后继续归档，autopilot 单跑到底把三选一变成不可达选项（归档即拒收重入）。
          // 缺口在场且未显式处置 → 停在 patch 子步标记之前（半态可重入，与 review 中断同款
          // exit 语义）：处置后重跑，patch 全量重建自动并入已提交 src。
          // 极速模式（2026-10-14-thin-turbo-mode FR-02/D-002）：缺口三选一阻断降 advisory——
          // 警告+缺口数留痕后放行，不 exit；非 turbo 路径逐字不变。
          if (turbo && !freezeDirty && !acceptDirtyGap) {
            console.warn(`⚡ 极速模式：未提交交付缺口未显式处置——降 advisory 放行（缺口数 ${freeze.dirtyWarned.length} 随收口输出留痕，审计自负）`)
          }
          if (!freezeDirty && !acceptDirtyGap && !turbo) {
            console.error('⛔ 未提交交付缺口未显式处置——收口阻断（不归档；处置后重跑同一条命令从断点续）：')
            console.error(`   ① 接受审计缺口：flow done --change ${change} --accept-dirty-gap（缺口数随 change-patch.json 留痕，不丢证据）`)
            console.error(`   ② 全部归属本变更：flow done --change ${change} --freeze-dirty（未提交文件全量并入冻结面）`)
            console.error(`   ③ 先 git commit 这些文件（显式 pathspec，信息尾缀带 (${change})）后重跑——提交面自动并入`)
            console.error(`   💡 快速通道（默认选①）：dirty 全属自己本地工作且与本变更交付面无关时直接 --accept-dirty-gap；交付面内文件务必先提交或 --freeze-dirty`)
            console.error(`   ④ 已知残渣固定忽略：.sillyspec/local.yaml 加 dirty_gate_ignore: <目录前缀>（单行逗号分隔，同 module_gate_ignore）`)
            await emitFlowBlock({ change, reasonCode: 'dirty_gap', reason: '未提交交付缺口未显式处置——收口阻断', missing: [`${freeze.dirtyWarned?.length ?? '若干'} 个未提交交付文件未入冻结面（见上方清单）`] })
            reportMidFail('patch')
            process.exit(1)
          }
          if (acceptDirtyGap) {
            // 双 flag 同给时 --freeze-dirty 优先（exclusive 路径 dirtyWarned 恒空，本分支不进
            // ——设计接口契约已披露；无告警代码即无死代码，二轮评审 P3 清偿）
            try {
              // 签收锚点记录（T31）：工作区 hunk 三元锚点随签收入档，重跑按三元键比对——
              // 锚点外置（2026-12-24-dirty-gap-anchors-file）：完整锚点写变更目录 dirty-gap-anchors.json，
              // flow-state.accept_dirty_gap 只存摘要（实证旧式内嵌 115 文件 1.08MB 占 99.29%）；内存对象仍挂 hunks 供本轮后续用
              const _hunks = {}
              if (ownershipSnap) {
                const { workingHunkAnchors, hunkAnchorsOmitted, workingUntrackedAnchors } = await import('./change-ownership.js')
                for (const f of freeze.dirtyWarned) {
                  let a = workingHunkAnchors(ownershipSnap, f)
                  if (a.length === 0 && hunkAnchorsOmitted(ownershipSnap, f)) {
                    // 2026-12-28-ownership-snapshot-slim 评审 P1 修复：省略锚点的非声明 untracked 文件首次签收，
                    // 现算与 buildHunk 同构的三元锚点入库——签收后内容再变三元键不同 → 重入缺口（不被恒覆盖）
                    try { a = workingUntrackedAnchors(f, readFileSync(join(cwd, f), 'utf8')) } catch { a = [] }
                  }
                  if (a.length > 0) _hunks[f] = a
                }
              }
              const { writeAcceptedGapAnchors } = await import('./flow-parity.js')
              const _record = writeAcceptedGapAnchors({ changeDir, change, files: freeze.dirtyWarned, hunks: _hunks, by: process.env.SILLYSPEC_SESSION_ID || null })
              writeFlowState(changeDir, { accept_dirty_gap: _record })
              st.accept_dirty_gap = { ..._record, ...(Object.keys(_hunks).length > 0 ? { hunks: _hunks } : {}) }
            } catch { /* 签收留痕 best-effort：写失败不阻断收口（本轮 flag 仍生效） */ }
            console.warn(`⚠️ --accept-dirty-gap：显式接受 ${freeze.dirtyWarned.length} 个未提交交付文件不进冻结面（签收清单持久化 flow-state accept_dirty_gap 摘要 + 变更目录 ${'dirty-gap-anchors.json'} 锚点——重跑已签收面免拦；缺口数随 change-patch.json acceptedDirtyGap 留痕）`)
          }
          }
        }
        // 收口留痕四名全排除（2026-10-09-close-trace-single-set 后只写 change.patch/
        // change-patch.json 两件，但旧轮冻结件里可能仍有 scope-audit.json/.patch——
        // legacy 防护保留）：上一轮留痕件作为 untracked 新文件被全文自嵌入即自引用循环
        // （旧 patch 内容混进新 patch，三评 P1 根因）。
        const ownFiles = [...new Set([...freeze.files])]
          .filter((f) => f && !f.endsWith('change.patch') && !f.endsWith('change-patch.json')
            && !f.endsWith('scope-audit.json') && !f.endsWith('scope-audit.patch'))
        // 独占 worktree 冻结完备性守卫（2026-10-12-close-trace-freeze-integrity FR-02）：
        // 事故形态（multi-agent-platform ws-ref-ws-name 取证）：实现提交在会话 worktree 内完成
        // 但不在 flow done 时点 HEAD 的祖先链（reset/detach/平行分支）——baseline..HEAD 提交面
        // 与 git status 脏面都看不到，冻结面静默缺实现。本 worktree 的 HEAD reflog 会话独占
        // （linked worktree 独立 reflog），扫全部轨迹：不在 HEAD 祖先链且触及交付面的提交，
        // patch-id 与 baseline..HEAD 提交等价（amend/rebase 残留）视为已覆盖；否则阻断收口
        // （与 dirty gate 同款断点续语义）。共享主仓路径明确不启用——reflog 混他侧会话操作
        // 无法归属，--freeze-dirty 手动声明只覆盖脏面不进 reflog 扫描。
        if (exclusiveFrom === 'worktree') {
          try {
            const { scanOrphanFace } = await import('./flow-parity.js')
            const orphan = scanOrphanFace(cwd, { baseline: st.baseline_commit })
            if (orphan.files.length > 0 && !acceptOrphanFace) {
              console.error(`⛔ 会话专属 worktree 存在冻结面外交付改动：${orphan.commits.length} 个提交不在 HEAD 祖先链（patch-id 不等价）触及 ${orphan.files.length} 个交付文件——收口阻断（不归档；处置后重跑同一条命令从断点续）：`)
              console.error(`   提交：${orphan.commits.slice(0, 5).map((c) => c.slice(0, 10)).join('、')}${orphan.commits.length > 5 ? ' 等' : ''}`)
              console.error(`   文件：${orphan.files.slice(0, 5).join('、')}${orphan.files.length > 5 ? ' 等' : ''}`)
              console.error(`   ① git rebase/cherry-pick 这些提交到 HEAD（补齐冻结面）后重跑`)
              console.error(`   ② 确认放弃这些提交：清理对应分支/reflog 源后重跑`)
              console.error(`   ③ 接受缺口留痕：flow done --change ${change} --accept-orphan-face`)
              reportMidFail('patch')
              process.exit(1)
            }
            if (orphan.files.length > 0 && acceptOrphanFace) {
              orphanGapCount = orphan.files.length
              console.warn(`⚠️ --accept-orphan-face：显式接受 ${orphan.commits.length} 个冻结面外提交的 ${orphan.files.length} 个交付文件不进冻结面（缺口数随 change-patch.json acceptedOrphanFace 留痕）`)
            }
          } catch { /* 守卫异常不阻断（fail-safe 不新造阻断面） */ }
        }
        // ── 声明面自证前置（2026-10-13-thin-empty-face-crosscheck）：planEntries 解析与跨仓防呆
        //    告警提到 ownFiles 判空之前——空面也要跑。fire-ledger-form-strict 实证（multi-agent-platform
        //    docs/sillyspec/thin-done-empty-face-no-declared-crosscheck.md 37c7d146b）：跨仓交付撞空面时
        //    本段整挂在非空 else 分支内从未执行，归档件永久缺 patch 且零告警；空面恰是高危形态。
        let planEntries = []
        try {
          // 声明面单一源（D-001@v1）：design 条目原样（detailed）∪ micro_anchor.scope 条目（{ path, repo: null } planned 行）
          const { resolveDeclaredDeliveryFace } = await import('./change-list.js')
          // repoKeys（2026-10-10-cross-repo-patch-freeze D-002@v1）：注册仓清单传入——跨仓
          // 子段/cross-repo: 前缀条目才带 repo 标注（不传则跨仓声明全落主仓口径， thin 跨仓
          // 对账无从谈起）
          const { loadRegisteredRepoKeys } = await import('./scope-audit.js')
          planEntries = resolveDeclaredDeliveryFace({ changeDir, st, detailed: true, keepSillyspecDocs: true, repoKeys: loadRegisteredRepoKeys(specBase) }).entries
        } catch { /* 清单缺失/不可解析 → 实际侧 only 快照行（无 verdict，与主链路降级同语义） */ }
        // 跨仓声明防呆（坑 design-filelist-crossrepo-prefix-silent-main）：嫌疑判定从「首段命中
        // 注册仓」放宽为「声明路径主仓不存在即点名」（仓根相对路径形态首段不命中是盲区）；
        // 首段命中注册仓的条目额外标注 key，点名+三种正确语法指引。
        const _declared = []
        for (const e of planEntries) {
          // NEW: 前缀剥除（坑 flow-done-new-prefix-crossrepo-ambiguity，scope-audit.js:1263 同款
          // 口径）：新建声明整串 NEW:<path> 当路径查主仓必 miss → 误落「疑似跨仓」；剥后存在性
          // 核验对真实路径（NEW 文件已提交则在盘），NEW 语义留给 design 门禁的原文校验。
          const pe = String((e && e.path) || '').split('\\').join('/').replace(/^NEW:/, '')
          if (!pe || pe.startsWith('.sillyspec/')) continue
          if (e.repo) continue
          _declared.push({ path: pe })
        }
        let _repoAliases = null
        try {
          const _yamlText = readFlowLocalYamlText(specBase, cwd)
          if (_yamlText) {
            const { parseRepoRegistry } = await import('./stages/plan-postcheck.js')
            const _repos = parseRepoRegistry(_yamlText)
            if (_repos && _repos.size > 0) {
              _repoAliases = new Map()
              for (const [k, v] of _repos) {
                _repoAliases.set(k, k)
                const norm = String(v || '').split('\\').join('/')
                const bn = norm.replace(/\/+$/, '').split('/').pop()
                if (bn) _repoAliases.set(bn, k)
              }
            }
          }
        } catch { /* 注册表读取失败 → 别名标注缺席，存在性判定不受影响 */ }
        const _suspects = []
        // 删除面跳过（2026-11-19-closeout-noise-fix，负面②）：删除类交付（已提交删除 ∪ 工作树
        // 未提交删除）主仓不在盘是删除语义而非跨仓嫌疑——existsSync 必 miss 的误点名噪音根除。
        // fail-safe：采集失败回空集 → 行为与现状一致（最多回到点名）。
        let _deletedFace = new Set()
        try {
          const { collectDeletedFace } = await import('./flow-parity.js')
          _deletedFace = collectDeletedFace(cwd, st.baseline_commit)
        } catch { /* 删除面缺席 → 现状点名 */ }
        const _deletedDeclared = _declared.filter((d) => _deletedFace.has(d.path))
        if (_deletedDeclared.length > 0) {
          console.log(`ℹ️ ${_deletedDeclared.length} 条声明为删除交付（主仓不在盘=删除语义），不按跨仓嫌疑点名：${_deletedDeclared.slice(0, 3).map((x) => x.path).join('、')}${_deletedDeclared.length > 3 ? ' 等' : ''}`)
        }
        for (const d of _declared) {
          if (existsSync(join(cwd, d.path))) continue
          if (_deletedFace.has(d.path)) continue
          _suspects.push({ path: d.path, key: (_repoAliases && _repoAliases.get(d.path.split('/')[0])) || null })
        }
        if (_suspects.length > 0) {
          console.warn(`⚠️ 疑似跨仓声明未按规范标注（${_suspects.length} 条已按主仓路径对账）：${_suspects.slice(0, 5).map((x) => `${x.path}（主仓不存在${x.key ? `，首段命中注册仓 ${x.key}` : ''}）`).join('、')}${_suspects.length > 5 ? ' 等' : ''}`)
          console.warn('   主仓无这些路径 → 冻结面将标「计划未动」、跨仓对账与 patch 冻结不触发。正确写法三选一：① 段头「## <注册key> 仓变更」段内写仓根相对路径；② 子段「### <注册key>」；③ 条目前缀 cross-repo:<注册key>:<仓根相对路径>——key 以 local.yaml repos 注册为准')
        }
        // ── 空面门：空冻结面 + 声明清单有未标注交付条目 → 阻断（三处置一次给全；fire-ledger-form-strict 形态补位）──
        if (ownFiles.length === 0 && _declared.length > 0 && !acceptEmptyFace && !st.accept_empty_face) {
          console.error(`❌ 冻结面为空但 design 声明清单有 ${_declared.length} 条未标注交付条目（实现不在冻结窗口——跨仓交付撞空面的实证形态）——收口阻断（不归档；处置后重跑同一条命令从断点续）：`)
          for (const x of _suspects.slice(0, 5)) console.error(`   - ${x.path}${x.key ? `（首段命中注册仓 ${x.key}）` : '（主仓不存在）'}`)
          console.error('   ① 实现在主仓：先提交后重跑')
          console.error('   ② 跨仓交付：清单按规范标注后重跑——正确写法三选一：段头「## <注册key> 仓变更」段内写仓根相对路径；子段「### <注册key>」；条目前缀 cross-repo:<注册key>:<仓根相对路径>（key 以 local.yaml repos 注册为准）')
          console.error(`   ③ 纯文档变更/清单误列：同步裁剪 design 清单后重跑；或显式签收：flow done --change ${change} --accept-empty-face（留痕 flow-state，重跑免重拦）`)
          reportMidFail('patch')
          process.exit(1)
        }
        if (ownFiles.length === 0 && _declared.length > 0 && (acceptEmptyFace || st.accept_empty_face)) {
          if (acceptEmptyFace && !st.accept_empty_face) {
            writeFlowState(changeDir, { accept_empty_face: { at: new Date().toISOString(), declaredCount: _declared.length, by: process.env.SILLYSPEC_SESSION_ID || null } })
            st.accept_empty_face = true
          }
          console.warn(`⚠️ --accept-empty-face：显式签收空冻结面与声明面矛盾（${_declared.length} 条声明交付不进冻结面，留痕 flow-state accept_empty_face）`)
        }
        // ── 未标注跨仓交付窗口探测（2026-10-19-undeclared-cross-repo-probe）──
        // 生产实证（消防工作区 4e9eb05b，2026-10-12..10-19 共 14 例）：design 无「文件
        // 变更清单」段、或清单裸写仓目录前缀时，主仓冻结面为空或只剩附件/治理模板，
        // 真实代码在注册跨仓窗口内却零告警。既有空面门只拦「清单有未标注条目」形态；
        // 本探测以真实跨仓 diff 为证据补位：无 repo 标注 + 注册仓非空 → 逐仓看
        // cross_baselines..工作树窗口，有交付改动才点名（advisory 不阻断）。纯文档变更/
        // 单仓工作区/窗口零改动 → 零输出。未提交面可能含并行会话改动，故文案用「疑似」。
        if (!planEntries.some((e) => e && e.repo)) {
          try {
            const { loadRegisteredRepoKeys } = await import('./scope-audit.js')
            const { collectRepoActual } = await import('./cross-repo-reconcile.js')
            const { filterDeliverableFiles } = await import('./worktree-apply.js')
            const { isToolGovernancePath } = await import('./flow-parity.js')
            const registeredKeys = loadRegisteredRepoKeys(specBase)
            const probeHits = []
            for (const repoKey of registeredKeys) {
              try {
                const actual = collectRepoActual({
                  repoKey, specBase, cwd,
                  runtimeRoot: resolveRuntimeRoot(runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {}, specBase),
                  changeName: change,
                  crossBaselines: (st && st.cross_baselines && typeof st.cross_baselines === 'object') ? st.cross_baselines : null,
                })
                if (!actual || actual.degradedReason) continue
                // 2026-12-11-cross-repo-probe-attribution：探测只点名可归属本变更的仓——零 token
                // 命中的全窗口回退（他侧未提交脏文件）不构成交付证据，消噪（verify 侧对账不受影响）。
                if (actual.attributed === false) continue
                const files = filterDeliverableFiles(actual.files || [])
                  .filter((f) => !isToolGovernancePath(f))
                if (files.length > 0) probeHits.push({ key: repoKey, count: files.length })
              } catch { /* 单仓探测失败不阻断（fail-soft） */ }
            }
            if (probeHits.length > 0) {
              console.warn(`⚠️ 注册跨仓窗口内有交付改动，但 design 清单未按规范标注（主仓冻结面为空/仅治理件时归档 patch 将缺失这些交付面）：${probeHits.map((h) => `${h.key}（${h.count} 文件）`).join('、')}`)
              console.warn('   疑似跨仓交付（未提交面可能含并行会话改动，请人工确认归属）。正确写法三选一：① 段头「## <注册key> 仓变更」段内写仓根相对路径；② 子段「### <注册key>」；③ 条目前缀 cross-repo:<注册key>:<仓根相对路径>——key 以 local.yaml repos 注册为准')
            }
          } catch { /* 探测整体失败不阻断（fail-soft 不新造阻断面） */ }
        }
        // 空面跨仓冻结（2026-10-19-thin-empty-face-cross-repo-freeze）：主仓冻结面为空且
        // 声明清单含规范跨仓标注时，跨仓交付面仍可留档——JSON 路线只写 change-patch.json，
        // scopeAudit.repos[] 承载各仓 patch 正文/sha256，不写 change.patch（主仓面确为空，
        // 混入跨仓正文会让按主仓 cwd 解析 hunk 的读方错位）。各仓窗口内无可归属交付时
        // 维持空面跳过（无清单段形态同此路，留给第 2 步的窗口探测点名）。
        let emptyFaceCrossRepos = []
        let emptyFaceCrossRows = undefined
        if (ownFiles.length === 0 && planEntries.some((e) => e && e.repo)) {
          try {
            const { reconcileCrossRepoPlan } = await import('./scope-audit.js')
            const recon = reconcileCrossRepoPlan({
              cwd, specBase,
              runtimeRoot: resolveRuntimeRoot(runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {}, specBase),
              changeName: change,
              planEntries,
              collectPatch: true,
              crossBaselines: (st && st.cross_baselines && typeof st.cross_baselines === 'object') ? st.cross_baselines : null,
            })
            emptyFaceCrossRows = recon.rows
            // 「有交付」判定按对账三态行，不按 totals.files——后者含声明未动的 untouched
            // 占位行（空仓也会得到 files>0，导致空面误落 JSON-only 留档）。判定只决定
            // 落不落件；落件时 repos[] 原样携带全部仓（含降级仓与 degradedReason——
            // 与非空主仓分支同口径，读侧可感知采集失败面）。
            const deliveredRepoKeys = new Set((Array.isArray(recon.rows) ? recon.rows : [])
              .filter((r) => r && r.crossRepo && r.verdict !== 'untouched')
              .map((r) => r.crossRepo))
            const hasDelivered = deliveredRepoKeys.size > 0
              || (recon.repos || []).some((r) => r && typeof r.patch === 'string' && r.patch.length > 0)
            emptyFaceCrossRepos = hasDelivered ? (recon.repos || []) : []
            for (const n of recon.notes) console.log(`   📎 ${n}`)
          } catch { /* 跨仓对账失败 → 退回空面跳过（fail-soft 不新造阻断面） */ }
        }
        if (ownFiles.length === 0 && emptyFaceCrossRepos.length > 0) {
          const { buildThinSnapshotRows, writeCloseTraceArtifacts } = await import('./flow-parity.js')
          const { rows: snapRows, totals: snapTotals } = buildThinSnapshotRows({ ownFiles: [], stats: new Map(), planEntries, crossRepoRows: emptyFaceCrossRows })
          const headCommit = String(sharedHead(cwd) || '').trim() || null
          // 先清旧 change.patch 再写 JSON：JSON-only 语义下残留旧正文与新 JSON（无顶级
          // patchSha256）互相矛盾。清理失败直接抛出（外层 catch → patch 子步不标 done，
          // 重入重试），不留「双件并存且复查判完整」的自愈盲区。
          const stalePatchPath = join(changeDir, 'change.patch')
          if (existsSync(stalePatchPath)) {
            try { unlinkSync(stalePatchPath) } catch (e) {
              throw new Error(`旧 change.patch 清理失败（${e.message}）——保持半态可重入，修复文件权限后重跑`)
            }
          }
          const closeTrace = writeCloseTraceArtifacts({
            changeDir,
            change,
            baseline: st.baseline_commit,
            head: headCommit,
            files: [],
            metaTotals: { files: 0, additions: 0, deletions: 0 },
            patchText: null,
            savedAt: new Date().toISOString(),
            patchStatus: 'ok',
            snapObj: {
              mode: 'full-flow', ok: true, degradedReason: null,
              baseAnchor: st.baseline_commit || null,
              totals: snapTotals,
              rows: snapRows,
              excluded: { foreignDeclared: [] },
              note: 'flow done 时点冻结（主仓冻结面为空；跨仓交付面见 repos[]）',
              closedBy: 'flow done',
              repos: emptyFaceCrossRepos,
            },
            meta: {
              note: 'flow done 时点冻结（主仓冻结面为空；跨仓交付面见 scopeAudit.repos[]——2026-10-19-thin-empty-face-cross-repo-freeze）',
              modules: [], uncoveredDirs: [], moduleMaps: [],
            },
          })
          jsonOnlyFreeze = true
          const frozenRepos = emptyFaceCrossRepos.filter((r) => r && typeof r.patch === 'string' && r.patch.length > 0).length
          console.log(`📦 空面跨仓 patch 留档：change-patch.json（主仓面为空，跨仓 ${emptyFaceCrossRepos.length} 仓、正文 ${frozenRepos}——diff 见 scopeAudit.repos[]）`)
          patchOk = closeTrace.patchStatus === 'ok'
        } else if (ownFiles.length === 0) {
          if (_declared.length === 0 && planEntries.some((e) => e && e.repo)) {
            console.warn('⚠️ 声明清单全部为跨仓规范标注且主仓冻结面为空——跨仓窗口内没有可归属交付，按空面跳过 patch 留档（如实现应在此，先提交后重跑）')
          }
          console.log('📦 patch 留档跳过：本变更可归属文件面为空（无交付面改动——治理工件不入冻结面；若实现代码应在此，先提交后重跑）')
          patchOk = true
        } else {
          const { buildFrozenPatch, collectNumstatByPath } = await import('./scope-audit.js')
          // 双口径冻结（2026-09-28-split-guard-and-gate-report 评审 P2 清偿）：交付面（committed）
          // 用 baseRef..HEAD 提交区间 diff——共享主仓里并行会话对同文件的未提交 hunk 不再漏进
          // 冻结件；独占树未提交交付（dirtyAdded）保留工作树口径（FR-01 后治理工件目录不再入冻，
          // 工作树口径集只剩 dirtyAdded）。重叠文件归提交区间，避免双 hunk。
          const headCommit = String(sharedHead(cwd) || '').trim() || null
          const toPosix = (p) => String(p).replace(/\\/g, '/')
          const worktreeSet = new Set([...((freeze.dirtyAdded) || [])].map(toPosix))
          const committedFace = freeze.files.map(toPosix).filter((f) => !worktreeSet.has(f))
          const _tSegBuild = Date.now()
          let frozenCommitted = buildFrozenPatch(cwd, committedFace, { baseRef: st.baseline_commit, headRef: headCommit })
          // ownership 口径（2026-12-18-shared-repo-change-ownership task-04 / FR-06 冻结面）：提交面补丁只含
          // own hunk（按 anchorOwnership；own+他侧确定混合 hunk 保留并留痕 mixedHunks、own+归属不明留痕
          // ambiguousHunks），无 own 锚点的 hunk 剔除并记 excludedHunks；对齐逐块 patchHash/Range 校验失配的
          // 文件整文件回退并留痕 fallbackWholeFile（Wave4 复审 W2）；ownershipDigest 写入 change-patch.json 供
          // 评审漂移比较（缺该字段的旧冻结件回退旧判定）；hunkFilteredFiles/applyHint 标注 -U0 形态（W3）。
          let ownHunkMeta = {}
          if (ownershipSnap) {
            try {
              const { buildOwnHunkPatch } = await import('./change-ownership.js')
              const o = buildOwnHunkPatch({ cwd, baseline: st.baseline_commit, head: headCommit, files: committedFace, ownership: ownershipSnap, gitFn: (args) => gitQuiet(cwd, args, { trim: false }) })
              frozenCommitted = o.patchText || ''
              ownHunkMeta = { ownershipDigest: ownershipSnap.digest, excludedHunks: o.excludedHunks, mixedHunks: o.mixedHunks, ambiguousHunks: o.ambiguousHunks, fallbackWholeFile: o.fallbackWholeFile, hunkFilteredFiles: o.hunkFilteredFiles, applyHint: o.applyHint }
              if (o.fallbackWholeFile.length > 0) {
                console.warn(`⚠️ change.patch ${o.fallbackWholeFile.length} 个文件按整文件冻结（快照与当前 HEAD 的 -U0 块对齐失配，补丁可能含他侧 hunk——评审前核对快照是否陈旧）：${o.fallbackWholeFile.slice(0, 3).map((x) => `${x.file}（${x.reason}）`).join('、')}${o.fallbackWholeFile.length > 3 ? ' 等' : ''}（fallbackWholeFile 留痕）`)
              }
              if (o.excludedHunks.length > 0 || o.mixedHunks.length > 0 || o.ambiguousHunks.length > 0) {
                console.log(`ℹ️ change.patch 按 anchorOwnership 只含 own hunk${o.applyHint ? `（-U0 形态，${o.applyHint}）` : ''}：剔除 ${o.excludedHunks.length} 个无 own 锚点 hunk（excludedHunks 留痕）${o.mixedHunks.length > 0 ? `；${o.mixedHunks.length} 个 own+他侧混合 hunk 保留并留痕 mixedHunks` : ''}${o.ambiguousHunks.length > 0 ? `；${o.ambiguousHunks.length} 个 own+归属不明混合 hunk 保留并留痕 ambiguousHunks` : ''}`)
              }
            } catch (e) { console.warn(`⚠️ own-hunk 补丁生成失败，回退整文件冻结补丁：${(e && e.message) || e}`) }
          }
          const frozenDir = buildFrozenPatch(cwd, [...worktreeSet], { baseRef: st.baseline_commit })
          _patchSeg['patch:build'] = Date.now() - _tSegBuild
          const frozen = [frozenCommitted, frozenDir].filter((p) => typeof p === 'string' && p).join('\n') || null
          const stats = collectNumstatByPath(cwd, ownFiles, { baseRef: st.baseline_commit })
          let additions = 0
          let deletions = 0
          for (const f of ownFiles) {
            const s = stats.get(f)
            if (s && Number.isFinite(s.additions)) additions += s.additions
            if (s && Number.isFinite(s.deletions)) deletions += s.deletions
          }
          const head = sharedHead(cwd)
          // 模块文档对账（2026-09-25-thin-parity-assets：厚道 module-impact 死信门的轻量变更 advisory
          // 等价物——模块文档是后续变更门禁收窄/知识注入的原料，失供是复利折旧）。
          // 2026-09-27-thin-module-scope-persist：调用前移至 meta 写盘前——结构化结果
          // （modules/uncoveredDirs/moduleMaps）随 change-patch.json 落盘供平台展示影响模块
          // 范围，单一计算喂 console 与落盘两处。ownFiles 传冻结面（与 files[] 同口径——
          // worktree/--freeze-dirty 场景 dirty 交付也计入模块命中；.sillyspec 治理面对账内部
          // 滤除）；三键恒在场（对账异常兜底空数组，评审 P3 清偿）；best-effort 不阻断。
          moduleScope = { modules: [], uncoveredDirs: [], moduleMaps: [] }
          try {
            const { reconcileModuleDocs } = await import('./flow-parity.js')
            const rec = reconcileModuleDocs({ cwd, specBase, ownFiles, committedRaw })
            if (rec.lines.length > 0) for (const l of rec.lines) console.log(l)
            moduleScope = { modules: rec.modules, uncoveredDirs: rec.uncoveredDirs, moduleMaps: rec.moduleMaps }
          } catch { /* 对账 best-effort（三键空数组兜底） */ }
          // 未登记目录软门（2026-10-12-thin-module-gate-and-feed 一档）：拦在 distill 之前——
          // indexRequirements 的域路由发生在 distill，拦在前面 FR 才不落伪域。拦但可签收：登记/
          // --accept-unmapped（缺口数留痕）/ module_gate_ignore 固定忽略三条出路；绿地无图不拦。
          // 门消费的是本子步刚算的对账面（与收口留痕同时点口径），失败在 mark('patch') 前——
          // 重入 done 从 patch 断点续，登记后重算自然通过。
          let moduleGate = { block: false, dirs: [], maps: [] }
          try {
            const { evaluateModuleGate } = await import('./flow-parity.js')
            moduleGate = evaluateModuleGate({ moduleScope, ignore: readFlowConfig(specBase, cwd).moduleGateIgnore })
          } catch { /* 门判定异常不拦（对账面空 → 无可拦事实，fail-open 同对账口径） */ }
          if (moduleGate.block && !acceptUnmapped) {
            const dirList = moduleGate.dirs.slice(0, 5).map((d) => `${d.dir}（${d.files} 文件）`).join('、') + (moduleGate.dirs.length > 5 ? ' 等' : '')
            console.error(`❌ 模块图未登记交付目录（门）：${dirList}——共 ${moduleGate.dirs.length} 个目录不在任何 _module-map.yaml 的 paths 下`)
            console.error('   未登记后果是静默的：FR 蒸馏将落伪域 auto-*、知识图谱模块侧边（module-files/describes/changelog-of）断供、模块上下文注入绕开这些目录。')
            console.error(`   ① 登记后重跑：在 docs/<project>/modules/_module-map.yaml 增补 modules.<id>（paths 指向该目录，可带 doc: modules/<id>.md）后重跑 flow done`)
            console.error(`   ② 确认无需登记：flow done --change ${change} --accept-unmapped（缺口数随 change-patch.json acceptedUnmappedDirs 留痕）`)
            console.error('   ③ 固定忽略（合法未登记面：根级脚本/配置等）：.sillyspec/local.yaml 加 module_gate_ignore: <目录>（单行逗号分隔，前缀匹配）')
            reportMidFail('patch')
            process.exit(1)
          }
          if (moduleGate.block && acceptUnmapped) {
            console.warn(`⚠️ --accept-unmapped：显式接受 ${moduleGate.dirs.length} 个未登记目录不进模块图（缺口数随 change-patch.json acceptedUnmappedDirs 留痕）`)
          }
          // 收口留痕单套写（2026-10-09-close-trace-single-set）：共用 writeCloseTraceArtifacts
          // 只写 change.patch + change-patch.json 两件——对账面数据并入 JSON 的 scopeAudit
          // 子对象（thin 通道同样有对账面），旧名 scope-audit.* 停写、读侧兼容兜存量归档。
          // planEntries 解析与跨仓防呆告警已前移至 ownFiles 判空之前（2026-10-13-thin-empty-face-crosscheck）。
          // 跨仓声明在场 → 共享集成层分仓对账 + patch 冻结（D-001/D-002@v1）：与 heavy 通道
          // （execute --done）同源 reconcileCrossRepoPlan，repos[]（锚点/计数/patch 正文）
          // 随 snapObj 进 change-patch.json；任何异常 fail-soft 退 ⊘ 补行现行为（不阻断收口）
          let crossRepos = []
          let crossRepoRows = undefined
          if (planEntries.some((e) => e && e.repo)) {
            try {
              const { reconcileCrossRepoPlan } = await import('./scope-audit.js')
              const recon = reconcileCrossRepoPlan({
                cwd, specBase,
                runtimeRoot: resolveRuntimeRoot(runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {}, specBase),
                changeName: change,
                planEntries,
                collectPatch: true,
                // 跨仓基线锚透传（2026-10-13-cross-repo-baseline-anchor）：flow start 记录的
                // cross_baselines → collectRepoActual 3c 档（基线..工作树窗口，token 归因主面）
                crossBaselines: (st && st.cross_baselines && typeof st.cross_baselines === 'object') ? st.cross_baselines : null,
              })
              crossRepoRows = recon.rows
              crossRepos = recon.repos
              for (const n of recon.notes) console.log(`   📎 ${n}`)
            } catch { /* 跨仓对账失败 → 退 ⊘ 补行（crossRepoRows 保持 undefined） */ }
          }
          const { buildThinSnapshotRows, writeCloseTraceArtifacts } = await import('./flow-parity.js')
          const { rows: snapRows, totals: snapTotals } = buildThinSnapshotRows({ ownFiles, stats, planEntries, crossRepoRows })
          const closeTrace = writeCloseTraceArtifacts({
            changeDir,
            change,
            baseline: st.baseline_commit,
            head: typeof head === 'string' ? head.trim() : null,
            files: ownFiles,
            metaTotals: { files: ownFiles.length, additions, deletions },
            patchText: typeof frozen === 'string' && frozen ? frozen : null,
            savedAt: new Date().toISOString(),
            snapObj: {
              mode: 'full-flow', ok: true, degradedReason: null,
              baseAnchor: st.baseline_commit || null,
              totals: snapTotals,
              rows: snapRows,
              excluded: { foreignDeclared: [] },
              note: 'flow done 时点冻结（本文件落盘时采集）',
              closedBy: 'flow done',
              ...(crossRepos.length > 0 ? { repos: crossRepos } : {}),
            },
            meta: {
              note: 'flow done 时点冻结（本变更可归属交付面：baseline..HEAD 提交面过滤 .sillyspec/ 只留 .sillyspec/docs/ 交付文档 + 独占树未提交交付；治理工件目录不入冻结——2026-10-12-close-trace-freeze-integrity FR-01）',
              // ownership 口径（task-04）：own 交付面 digest（评审漂移比较锚）+ 补丁剔除/混合 hunk 留痕
              ...ownHunkMeta,
              // 模块对账结构化面（2026-09-27-thin-module-scope-persist）：done 时点口径
              // （与 files[] 同时点语义，不随模块图后续变更回写）；modules[] 空≠无影响
              ...moduleScope,
              // dirty 缺口显式接受留痕（2026-10-08-thin-done-dirty-gate-and-paren-attribution）：
              // --accept-dirty-gap 放行时缺口数入档（审计面可见，非只 console）
              ...(acceptDirtyGap && freeze.dirtyWarned.length > 0 ? { acceptedDirtyGap: freeze.dirtyWarned.length } : {}),
              // 未登记目录签收留痕（2026-10-12-thin-module-gate-and-feed 一档）：同款显式接受语义
              ...(acceptUnmapped && moduleGate.dirs.length > 0 ? { acceptedUnmappedDirs: moduleGate.dirs.length } : {}),
              // 孤儿面缺口显式接受留痕（2026-10-12-close-trace-freeze-integrity FR-02）：
              // --accept-orphan-face 放行时缺口数入档
              ...(acceptOrphanFace && orphanGapCount > 0 ? { acceptedOrphanFace: orphanGapCount } : {}),
            },
          })
          console.log(`📦 变更 patch 留档（单套）：change.patch + change-patch.json（${ownFiles.length} 文件，+${additions}/-${deletions}，对账面并入 scopeAudit 子对象）${closeTrace.patchStatus === 'ok' ? '，sha256 已锚' : '——patch 采集失败已留痕'}`)
          if (crossRepos.length > 0) {
            const frozenRepos = crossRepos.filter((r) => r && r.patch).length
            const degradedRepos = crossRepos.filter((r) => r && r.degraded).length
            console.log(`   📦 跨仓 patch 冻结：${crossRepos.length} 仓（正文 ${frozenRepos}、降级 ${degradedRepos}）——锚点/计数/diff 正文见 change-patch.json scopeAudit.repos[]`)
          }
          // design 声明面自证（2026-09-25-platform-feedback-batch2 E）：design.md 文件变更清单
          // 声明的交付文件是否都在冻结面——不在=承诺改了但没交付（承诺未兑现面，advisory 不
          // 阻断——可能是范围裁剪了但 design 没同步更新）
          try {
            // 声明面单一源（D-001@v1）：design 清单 ∪ micro scope；目录条目按 scopeEntryMatches 核验（目录内任一文件入冻即兑现）
            const { resolveDeclaredDeliveryFace, scopeEntryMatches } = await import('./change-list.js')
            const declared = resolveDeclaredDeliveryFace({ changeDir, st }).paths
            const frozenList = ownFiles.map((f) => String(f).replace(/\\/g, '/'))
            const missing = declared.filter((p) => !p.startsWith('.sillyspec/') && !frozenList.some((f) => scopeEntryMatches(f, p)))
            if (missing.length > 0) {
              console.warn(`⚠️ design 声明面自证：${missing.length} 个声明文件不在冻结面（${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ' 等' : ''}）——声明了要改（design 清单 / micro scope）但交付里没有，确认是范围裁剪（请同步更新声明）还是遗漏`)
            }
          } catch { /* 自证 best-effort */ }
          patchOk = true
        }
      }
    } catch (e) {
      console.warn(`⚠️ patch 留档失败（fail-soft 不阻断归档；重入 flow done 从断点重试）：${(e && e.message) || e}`)
    }
    if (patchOk) {
      if (Object.keys(_patchSeg).length > 0) Object.assign(_substepTimings, _patchSeg)
      mark('patch')
    }
  }
  // 冻结形态复核（含重入 skip 路径——上轮评审 P2：断点续跑回合不执行 patch 分支，
  // jsonOnlyFreeze 会停在 false，收口指引误报 change.patch）。直接按在场冻结件判定。
  try {
    const { inspectFreezeArtifacts: inspectFinal } = await import('./flow-parity.js')
    const fsFinal = inspectFinal(changeDir)
    jsonOnlyFreeze = fsFinal.jsonOk && !fsFinal.hasText && fsFinal.repoPatchCount > 0
  } catch { /* best-effort */ }

  // ②b.5 risk-recheck（v3，2026-12-18-thin-flow-doc-protocol）：patch 后 review 前的硬门。
  if (st.mode === 'micro') {
    // micro 自动升档复核（父包 D-005@v2 / D-011@v2）：内容信号只扫 +/- 增删行；路径信号扫完整
    // 冻结文件清单；测试文件 / 越界声明范围 / patch unavailable 升档；范围未声明 advisory。
    let _pt = ''
    try { _pt = readFileSync(join(changeDir, 'change.patch'), 'utf8') } catch { /* 无 */ }
    let _frozenFiles = []
    let _hasMeta = false
    try {
      const mt = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8'))
      _frozenFiles = Array.isArray(mt.files) ? mt.files : []
      _hasMeta = true
    } catch { /* 无 */ }
    const _patchUnavailable = _pt === '' && !_hasMeta
    const { evaluateMicroEscalation } = await import('./flow-micro.js')
    const _ev = evaluateMicroEscalation({
      cwd,
      patchText: _pt,
      frozenFiles: _frozenFiles,
      scope: Array.isArray(st.micro_anchor?.scope) ? st.micro_anchor.scope : [],
      patchUnavailable: _patchUnavailable,
      foreignFiles: microForeignFaceFiles(_frozenFiles, ownershipSnap),
    })
    // FR-02：前置快照与最终冻结面比对（同函数同输入定义复核）——交付面在实测期间变化时留痕重新核验；
    // 最终评估始终是权威（前置通过而最终命中 → 照常升档并保留已有有效证据）。
    try {
      const _preFp = st.micro_precheck && typeof st.micro_precheck === 'object' ? st.micro_precheck.fingerprint : null
      const { hashMicroFace } = await import('./micro-risk-face.js')
      const _finalFp = hashMicroFace({ files: _frozenFiles, diffText: _pt })
      if (_preFp && _preFp !== _finalFp) {
        console.log('ℹ️ 前置风险快照与最终冻结面不同（交付面在实测期间变化）——已按最终冻结 patch 重新核验')
        const _rec = { ...(st.micro_precheck || {}), face_changed: true, final_fingerprint: _finalFp }
        writeFlowState(changeDir, { micro_precheck: _rec })
        st.micro_precheck = _rec
      }
    } catch { /* 指纹比较 best-effort */ }
    if (_ev.escalate) {
      await escalateMicroToV3({ stage: 'final', ev: _ev })
      // D-022@v1 真实确认纪律（2026-12-29-minimum-sufficient-routing task-27）：升档/关键决策出口补「无交互工具时结束本轮禁止代答」
      console.error('   🛑 真实确认纪律（D-022@v1）：升档确认必须来自用户真实回复——执行侧无交互工具时，把升档原因/文件/拟升流程输出给用户并结束本轮；禁止代答、禁止 --self-approved / --by 冒名')
      reportMidFail('risk-recheck')
      process.exit(1)
    }
    const _scopeDeclared = Array.isArray(st.micro_anchor?.scope) && st.micro_anchor.scope.length > 0
    writeFlowState(changeDir, { risk_recheck: { status: 'done', mode: 'micro', checkedSignals: _ev.checkedSignals, escalate: false, scope_declared: _scopeDeclared, at: new Date().toISOString() } })
    mark('risk-recheck')
  } else if (st.doc_protocol === 'v3' || st.escalated_from_micro) {
    // 2026-12-30 D-021@v1（P0-1，ctl-master 实证）：升档态（mode 已删 + escalated_from_micro）必须走 v3
    // 真实复核——MASTER 骨架收编的升档子包可能无 doc_protocol，旧条件两分支都不进 → 复核从未执行即归档。
    let latest = readFlowState(changeDir) || st
    let riskDoneSkip = false
    if (latest.substeps?.['risk-recheck'] === 'done' && latest.risk_recheck?.status === 'done') {
      try {
        const { recheckRiskTriage } = await import('./risk-recheck.js')
        const { RISK_DIMENSIONS } = await import('./risk-triage.js')
        const dtNow = existsSync(join(changeDir, 'design.md')) ? readFileSync(join(changeDir, 'design.md'), 'utf8') : ''
        let ptNow = ''
        try { ptNow = readFileSync(join(changeDir, 'change.patch'), 'utf8') } catch { /* 无 */ }
        let mtNow = null
        try { mtNow = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8')) } catch { /* 无 */ }
        const fpNow = recheckRiskTriage({ designText: dtNow, anchor: null, patchTexts: ptNow, changePatchMeta: { meta: mtNow, substepsPatch: latest.substeps?.patch || 'pending' }, effectiveExpanded: RISK_DIMENSIONS.map((d) => d.key) }).patchFingerprint
        riskDoneSkip = latest.risk_recheck.design_sha256 === sha256Text(dtNow)
          && latest.risk_recheck.patch_fingerprint === fpNow
          && latest.risk_recheck.patch_identity_reusable !== false
          && !latest.risk_recheck.drift
          && !latest.risk_recheck.bypassed
      } catch { riskDoneSkip = false }
    }
    if (!riskDoneSkip) {
      try {
        const { RISK_DIMENSIONS, parseRiskTriage, computeEffectiveRelevant } = await import('./risk-triage.js')
        const { recheckRiskTriage } = await import('./risk-recheck.js')
        const { splitDesignBlocks, validateSpecBaselineIntegrity, computeSupplementDigest, draftLedgerPath } = await import('./flow-draft.js')
        const designText = existsSync(join(changeDir, 'design.md')) ? readFileSync(join(changeDir, 'design.md'), 'utf8') : ''
        const D = sha256Text(designText)
        const triage = parseRiskTriage(designText)
        const supplemented = Array.isArray(latest.risk_recheck?.supplemented) ? latest.risk_recheck.supplemented : []
        const effectiveRelevant = computeEffectiveRelevant({ triage, supplemented })
        let patchText = ''
        try { patchText = readFileSync(join(changeDir, 'change.patch'), 'utf8') } catch { /* 无主仓 patch */ }
        let meta = null
        try { meta = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8')) } catch { /* 无 meta */ }
        const patchCheck = recheckRiskTriage({
          designText, anchor: null, patchTexts: patchText,
          changePatchMeta: { meta, substepsPatch: latest.substeps?.patch || 'pending' },
          effectiveExpanded: effectiveRelevant,
        })
        const P = patchCheck.patchFingerprint
        const baseline = latest.spec_baseline
        const curBlocks = splitDesignBlocks(designText)
        const dimHeadings = new Map([...RISK_DIMENSIONS.map((d) => [`## ${d.heading}`, d.key])])
        let designQuestions = []
        try { designQuestions = (JSON.parse(readFileSync(draftLedgerPath(runtimeRoot, change), 'utf8'))?.anchor?.designQuestions?.sections) || [] } catch { /* 无 ledger */ }
        for (const s of designQuestions) dimHeadings.set(`## ${s.heading}`, s.key)
        const suppDigest = computeSupplementDigest({ designText, specBaseline: baseline, designQuestions }).digest
        // 前置完整性校验（审批有效性/基线完整有序/重复受管标题）先于 lowGate、补答登记与 accept-risk-gap
        if (latest.substeps?.artifacts !== 'done' || latest.substeps?.contract !== 'done') {
          console.error('❌ risk-recheck 前置校验：artifacts/contract 尚未完成——先修复后重跑')
          await emitFlowBlock({ change, reasonCode: 'risk_gap', reason: 'risk-recheck 阻断：存在未展开风险维度或冻结 patch 不可得（见上方逐项）', missing: ((typeof curFresh !== 'undefined' && curFresh?.risk_recheck?.missed) || (typeof finalCheck !== 'undefined' && finalCheck?.missed) || []).map((m) => String(m.heading || m.id || '风险维度')) }); reportMidFail('risk-recheck'); process.exit(1)
        }
        if (!specApprovalValid(latest)) {
          console.error('❌ risk-recheck 前置校验：spec 未批准（审批有效性失败）——重跑 flow approve 后继续')
          await emitFlowBlock({ change, reasonCode: 'risk_gap', reason: 'risk-recheck 阻断：存在未展开风险维度或冻结 patch 不可得（见上方逐项）', missing: ((typeof curFresh !== 'undefined' && curFresh?.risk_recheck?.missed) || (typeof finalCheck !== 'undefined' && finalCheck?.missed) || []).map((m) => String(m.heading || m.id || '风险维度')) }); reportMidFail('risk-recheck'); process.exit(1)
        }
        if (!baseline || !baseline.blocks) {
          console.error('❌ risk-recheck 前置校验：v3 缺少 spec_baseline——先完成 flow approve（或有基线落盘）后重跑')
          await emitFlowBlock({ change, reasonCode: 'risk_gap', reason: 'risk-recheck 阻断：存在未展开风险维度或冻结 patch 不可得（见上方逐项）', missing: ((typeof curFresh !== 'undefined' && curFresh?.risk_recheck?.missed) || (typeof finalCheck !== 'undefined' && finalCheck?.missed) || []).map((m) => String(m.heading || m.id || '风险维度')) }); reportMidFail('risk-recheck'); process.exit(1)
        }
        const integ = validateSpecBaselineIntegrity({ designText, specBaseline: baseline, designQuestions })
        if (integ.violations.length > 0) {
          writeFlowState(changeDir, { spec_approved: false, spec_baseline_drift: true, risk_recheck: { status: 'blocked', design_sha256: D, patch_fingerprint: P, patch_identity_reusable: patchCheck.patchIdentityReusable, missed: patchCheck.missed, checkedSignals: patchCheck.checkedSignals, supplemented, supplemented_digest: suppDigest, drift: true } })
          console.error('❌ spec_baseline 完整性校验失败（已清空 spec_approved）：')
          for (const v of integ.violations) console.error(`   - ${v}`)
          console.error('   用户修复正文并重新批准建立新基线后重跑；该拦截先于 --accept-risk-gap')
          await emitFlowBlock({ change, reasonCode: 'risk_gap', reason: 'risk-recheck 阻断：存在未展开风险维度或冻结 patch 不可得（见上方逐项）', missing: ((typeof curFresh !== 'undefined' && curFresh?.risk_recheck?.missed) || (typeof finalCheck !== 'undefined' && finalCheck?.missed) || []).map((m) => String(m.heading || m.id || '风险维度')) }); reportMidFail('risk-recheck'); process.exit(1)
        }
        const unregistered = integ.extraDimensions.filter((k) => !supplemented.includes(k))
        const signalsMissed = patchCheck.missed
        // 有效集合低确定性入口行门前置校验：无新增节时同样执行（先于一切放行判定）
        const lowGate = await computeSpecFaceChecks({ changeDir, change, specBase, runtimeRootOpt, cwd, forApprove: true })
        if (lowGate.violations.length > 0) {
          const lowHit = lowGate.violations.some((v) => /确定性低|低确定性/.test(v))
          if (lowHit) writeFlowState(changeDir, { spec_approved: false })
          writeFlowState(changeDir, { risk_recheck: { status: 'blocked', design_sha256: D, patch_fingerprint: P, patch_identity_reusable: patchCheck.patchIdentityReusable, missed: signalsMissed, checkedSignals: patchCheck.checkedSignals, supplemented, supplemented_digest: suppDigest } })
          console.error('❌ risk-recheck 前置校验失败：')
          for (const v of lowGate.violations) console.error(`   - ${v}`)
          await emitFlowBlock({ change, reasonCode: 'risk_gap', reason: 'risk-recheck 阻断：存在未展开风险维度或冻结 patch 不可得（见上方逐项）', missing: ((typeof curFresh !== 'undefined' && curFresh?.risk_recheck?.missed) || (typeof finalCheck !== 'undefined' && finalCheck?.missed) || []).map((m) => String(m.heading || m.id || '风险维度')) }); reportMidFail('risk-recheck'); process.exit(1)
        }
        if (unregistered.length > 0) {
          const missedKeys = new Set(signalsMissed.map((m) => m.key))
          const outside = unregistered.filter((k) => !missedKeys.has(k))
          if (outside.length > 0) {
            writeFlowState(changeDir, { spec_approved: false, spec_baseline_drift: true, risk_recheck: { status: 'blocked', design_sha256: D, patch_fingerprint: P, patch_identity_reusable: patchCheck.patchIdentityReusable, missed: signalsMissed, checkedSignals: patchCheck.checkedSignals, supplemented, supplemented_digest: suppDigest, drift: true } })
            console.error(`❌ 补答范围越界：新增维度 ${outside.join('、')} 不属于当前 signalsMissed——已清空 spec_approved，重跑 flow approve 后重来`)
            await emitFlowBlock({ change, reasonCode: 'risk_gap', reason: 'risk-recheck 阻断：存在未展开风险维度或冻结 patch 不可得（见上方逐项）', missing: ((typeof curFresh !== 'undefined' && curFresh?.risk_recheck?.missed) || (typeof finalCheck !== 'undefined' && finalCheck?.missed) || []).map((m) => String(m.heading || m.id || '风险维度')) }); reportMidFail('risk-recheck'); process.exit(1)
          }
          const face = await computeSpecFaceChecks({ changeDir, change, specBase, runtimeRootOpt, cwd, forApprove: true })
          if (face.violations.length > 0) {
            const lowHit = face.violations.some((v) => /确定性低|低确定性/.test(v))
            if (lowHit) writeFlowState(changeDir, { spec_approved: false })
            writeFlowState(changeDir, { risk_recheck: { status: 'blocked', design_sha256: D, patch_fingerprint: P, patch_identity_reusable: patchCheck.patchIdentityReusable, missed: signalsMissed, checkedSignals: patchCheck.checkedSignals, supplemented, supplemented_digest: suppDigest } })
            console.error('❌ 补答前置校验失败：')
            for (const v of face.violations) console.error(`   - ${v}`)
            await emitFlowBlock({ change, reasonCode: 'risk_gap', reason: 'risk-recheck 阻断：存在未展开风险维度或冻结 patch 不可得（见上方逐项）', missing: ((typeof curFresh !== 'undefined' && curFresh?.risk_recheck?.missed) || (typeof finalCheck !== 'undefined' && finalCheck?.missed) || []).map((m) => String(m.heading || m.id || '风险维度')) }); reportMidFail('risk-recheck'); process.exit(1)
          }
          const newSupp = [...new Set([...supplemented, ...unregistered])]
          let by = 'flow'
          try { const { resolveSessionIdentity } = await import('./progress.js'); by = (resolveSessionIdentity({ cwd }) || {}).session || 'flow' } catch { /* 降级 */ }
          writeFlowState(changeDir, {
            risk_recheck: { status: 'pending-reverify', design_sha256: D, patch_fingerprint: P, patch_identity_reusable: patchCheck.patchIdentityReusable, missed: signalsMissed, checkedSignals: patchCheck.checkedSignals, supplemented: newSupp, supplemented_digest: computeSupplementDigest({ designText, specBaseline: baseline, designQuestions }).digest, supplemented_at: new Date().toISOString(), supplemented_by: by },
            substeps: { artifacts: 'pending', contract: 'pending', acceptance: 'pending', 'risk-recheck': 'pending' },
            acceptance: null,
            acceptance_rendered_at: null,
          })
          console.error(`📝 补答已登记（supplemented=${newSupp.join('、')}），前置子步已失效——重跑同一命令重验`)
          reportMidFail('risk-recheck')
          process.exit(1)
        }
        // accept-risk-gap：晚于前置校验，优先于 blocked 复述与 done 跳过
        const reason = acceptRiskGap != null ? String(acceptRiskGap).trim() : ''
        const presentDims = []
        for (const k of curBlocks.order) {
          const dimKey = dimHeadings.get(k)
          if (dimKey) presentDims.push(dimKey)
        }
        const effectiveExpanded = [...new Set([...effectiveRelevant, ...presentDims])]
        const finalCheck = recheckRiskTriage({ designText, anchor: null, patchTexts: patchText, changePatchMeta: { meta, substepsPatch: latest.substeps?.patch || 'pending' }, effectiveExpanded })
        const hadGap = finalCheck.missed.length > 0 || finalCheck.patchUnavailable
        if (acceptRiskGap != null) {
          if (!reason) { console.error('❌ --accept-risk-gap 需要非空理由'); process.exit(2) }
          if (hadGap) {
            let by = 'user'
            try { const { resolveSessionIdentity } = await import('./progress.js'); by = (resolveSessionIdentity({ cwd }) || {}).session || 'user' } catch { /* 降级 */ }
            const gap = { at: new Date().toISOString(), by, reason, design_sha256: D, patch_fingerprint: P, patch_unavailable: finalCheck.patchUnavailable, patch_identity_reusable: finalCheck.patchIdentityReusable, missed: finalCheck.missed.map((m) => ({ key: m.key, signals: m.signals })) }
            writeFlowState(changeDir, {
              accept_risk_gap: gap,
              risk_recheck: { status: 'done', design_sha256: D, patch_fingerprint: P, patch_identity_reusable: finalCheck.patchIdentityReusable, missed: finalCheck.missed, checkedSignals: finalCheck.checkedSignals, supplemented, supplemented_digest: suppDigest, bypassed: true, ...(finalCheck.patchUnavailable ? { patchUnavailable: true } : {}) },
            })
            riskGapAcceptedThisCall = true
            mark('risk-recheck')
            console.log(`⚠️ risk-recheck 已按 --accept-risk-gap 留痕放行（by=${by}）：${reason}`)
            latest = readFlowState(changeDir) || latest
          }
        }
        const curFresh = readFlowState(changeDir) || latest
        if (riskGapAcceptedThisCall) {
          // 本轮已按 valid --accept-risk-gap 签收并 mark('risk-recheck') → continue review
        } else {
          const reusable = finalCheck.patchIdentityReusable === true || finalCheck.patchUnavailable === false
          const sameDone = curFresh.risk_recheck?.status === 'done' && curFresh.risk_recheck?.design_sha256 === D && curFresh.risk_recheck?.patch_fingerprint === P && (curFresh.risk_recheck?.patch_identity_reusable !== false || reusable) && !curFresh.risk_recheck?.bypassed
          if (sameDone) {
            mark('risk-recheck')
          } else if (curFresh.risk_recheck?.status === 'blocked' && curFresh.risk_recheck?.design_sha256 === D && curFresh.risk_recheck?.patch_fingerprint === P && !curFresh.spec_baseline_drift) {
            console.error('❌ risk-recheck 未通过（与上轮同摘要，直接复述）：')
            for (const m of curFresh.risk_recheck.missed || []) console.error(`   - ${m.heading}：${(m.signals || []).join('；')}`)
            await emitFlowBlock({ change, reasonCode: 'risk_gap', reason: 'risk-recheck 阻断：存在未展开风险维度或冻结 patch 不可得（见上方逐项）', missing: ((typeof curFresh !== 'undefined' && curFresh?.risk_recheck?.missed) || (typeof finalCheck !== 'undefined' && finalCheck?.missed) || []).map((m) => String(m.heading || m.id || '风险维度')) }); reportMidFail('risk-recheck'); process.exit(1)
          } else if (!hadGap) {
            writeFlowState(changeDir, { risk_recheck: { status: 'done', design_sha256: D, patch_fingerprint: P, patch_identity_reusable: finalCheck.patchIdentityReusable, missed: [], checkedSignals: finalCheck.checkedSignals, supplemented, supplemented_digest: suppDigest } })
            mark('risk-recheck')
          } else {
            writeFlowState(changeDir, { risk_recheck: { status: 'blocked', design_sha256: D, patch_fingerprint: P, patch_identity_reusable: finalCheck.patchIdentityReusable, missed: finalCheck.missed, checkedSignals: finalCheck.checkedSignals, supplemented, supplemented_digest: suppDigest, ...(finalCheck.patchUnavailable ? { patchUnavailable: true } : {}) } })
            console.error('❌ risk-recheck 阻断：存在未展开风险维度或冻结 patch 不可得：')
            for (const m of finalCheck.missed) console.error(`   - ${m.heading}：${(m.signals || []).join('；')}`)
            if (finalCheck.patchUnavailable) console.error('   - 冻结 patch 不可得（fail-closed）；确需放行：--accept-risk-gap "<理由>"')
            await emitFlowBlock({ change, reasonCode: 'risk_gap', reason: 'risk-recheck 阻断：存在未展开风险维度或冻结 patch 不可得（见上方逐项）', missing: ((typeof curFresh !== 'undefined' && curFresh?.risk_recheck?.missed) || (typeof finalCheck !== 'undefined' && finalCheck?.missed) || []).map((m) => String(m.heading || m.id || '风险维度')) }); reportMidFail('risk-recheck'); process.exit(1)
          }
        }
      } catch (e) {
        if (e && e.code === 'ERR_EXIT') throw e
        console.error(`❌ risk-recheck 执行异常（fail-closed）：${e?.message || e}`)
        await emitFlowBlock({ change, reasonCode: 'risk_gap', reason: `risk-recheck 执行异常（fail-closed）：${e?.message || e}`, missing: [] }); reportMidFail('risk-recheck'); process.exit(1)
      }
    } else {
      skip('risk-recheck')
    }
    // 事后信号判定（2026-12-29-minimum-sufficient-routing task-03 FR-04 / D-003@v2）：risk-recheck 收口时点
    // 评估 thin-but-micro-shaped（只留痕+下次 start 一次性提醒，MUST NOT 阻断；异常 fail-open 不标）
    try {
      const { markRoutingHindsight } = await import('./route-hindsight.js')
      const _routingMode = readFlowConfig(specBase, cwd).routingMode
      const _mr = markRoutingHindsight({ cwd, specBase, change, routingMode: _routingMode })
      if (_mr && _mr.marked) {
        console.log('ℹ️ 事后信号：本变更自动选了 thin 但交付呈 micro 形态且未记录选道依据——已留痕（下次 flow start 一行提醒，不阻断）')
      }
    } catch { /* 事后信号 best-effort 不阻断 */ }
  }

  // ②c review：按需独立评审（2026-09-25-thin-review-slice；2026-12-30-review-on-demand-simplification
  // 按需化）：默认不要求独立评审——风险信号（承诺词/盲维实质作答/不可逆面/diff 原语/决策密度/
  // 交付边界载体）只作非阻断提示；仅显式 review_force=true（flow start --review）时进入评审任务书
  // →review.json→FAIL/开放 P1 阻断→PASS 归档链路（流程不变）。1/4 抽查采样已关闭。
  // 开放判定见 flow-review.js isOpenFinding（2026-10-24-flow-done-review-findings-status-blind）。
  if (st.substeps?.review === 'done') {
    skip('review')
    // 回填（修评审 P2②：续跑成功轮遥测不失忆——review 已发生但子步已标，从留档件回读结论）
    try {
      const { validateReviewJson, isOpenFinding } = await import('./flow-review.js')
      const rp = join(changeDir, 'review.json')
      if (existsSync(rp)) {
        const v = validateReviewJson(rp)
        reviewOutcome = v.ok
          ? { required: true, sampled: false, verdict: v.review.verdict, findingsP1: (v.review.findings || []).filter((f) => /^P1$/i.test(String(f.severity || '')) && isOpenFinding(f)).length, backfilled: true }
          : { required: true, sampled: false, verdict: 'invalid', backfilled: true }
      } else {
        reviewOutcome = { required: false, sampled: false, verdict: 'exempt', backfilled: true }
      }
    } catch { reviewOutcome = { required: null, verdict: 'done', backfilled: true } }
  } else if (st.mode === 'micro' && st.review_force !== true) {
    // micro 极简变更评审豁免（2026-12-21-micro-spec-core / 父包 D-004@v1）：默认 exempt reason=micro；
    // review_force / 仓主策略可强制（review_force=true 走常规评审）；升档后按 v3 tier。
    console.log('⚡ micro 极简变更：评审子步默认豁免（reason=micro）——review_force 可强制，升档后按 v3 tier')
    reviewOutcome = { required: false, sampled: false, verdict: 'exempt', microExempt: true }
    mark('review')
    try { quarantineReviewJson(changeDir, 'micro 豁免评审') } catch { /* 无旧件 */ }
    invalidateReviewEvidence(changeDir, 'micro 豁免评审')
    writeFlowState(changeDir, { review_dispatch: null })
    await writeReviewBinding(changeDir, { kind: 'micro', verdict: 'exempt' })
  } else if (turbo) {
    // 极速模式评审豁免（2026-10-14-thin-turbo-mode FR-02/D-001/D-002）：用户显式极速声明=
    // 风险自担留痕，跳过 classifyReviewNeed 强制豁免（telemetry src/flow.js 整对象 JSON
    // 序列化，turboExempt 字段无破坏——Grill X-003 探针已核）。
    console.log('⚡ 极速模式：评审子步豁免（用户显式极速声明=风险自担留痕）')
    reviewOutcome = { required: false, sampled: false, verdict: 'exempt', turboExempt: true }
    mark('review')
    try { quarantineReviewJson(changeDir, '极速豁免评审') } catch { /* 无旧件 */ }
    invalidateReviewEvidence(changeDir, '极速豁免评审')
    writeFlowState(changeDir, { review_dispatch: null })
    await writeReviewBinding(changeDir, { kind: 'turbo', verdict: 'exempt' })
  } else {
    const { classifyReviewNeed, renderReviewerTaskbook, renderQuickReviewTaskbook, validateReviewJsonText, filterReviewableFiles, factCheckFindings } = await import('./flow-review.js')
    let patchText = null
    try { patchText = readFileSync(join(changeDir, 'change.patch'), 'utf8') } catch { /* patch 子步 skip/失败面 */ }
    // JSON-only 跨仓冻结（2026-10-19-thin-empty-face-cross-repo-freeze）：无主仓
    // change.patch 时交付 diff 证据在 change-patch.json 的 scopeAudit.repos[].patch——
    // 不接上的话 classifyReviewNeed 恒判「交付 diff 不可得」，评审定档失真。
    if (patchText === null) {
      try {
        const meta = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8'))
        const repos = meta && meta.scopeAudit && Array.isArray(meta.scopeAudit.repos) ? meta.scopeAudit.repos : []
        const repoDiff = repos
          .filter((r) => r && typeof r.patch === 'string' && r.patch.length > 0)
          .map((r) => r.patch)
          .join('\n')
        if (repoDiff) patchText = repoDiff
      } catch { /* 无/坏 JSON → 保持 null（既有判定） */ }
    }
    const tier = classifyReviewNeed({ changeDir, input: null, patchText, editRatio: st.edit_ratio ?? null, reviewForce: st.review_force ?? null, change })
    // 登记块单一源（2026-10-23-review-inline-dispatch）：子代理重跑路径与平台 inline 回收
    // 路径同源消费——validateReviewJson+FAIL/P1 拦截+P2/P3 留债+PASS mark，无第二套判定。
    const registerReviewOutcome = async () => {
      // 同一次读取的 raw 完成 schema 校验、派发 ID 提取、结论判定与 SHA256，避免并发覆盖混用版本
      let reviewRaw
      try { reviewRaw = readFileSync(join(changeDir, 'review.json'), 'utf8') } catch {
        console.error('❌ review.json 不可读——按任务书 schema 修正后重跑')
        reviewOutcome = { required: true, sampled: tier.sampled, verdict: 'invalid' }
        appendTelemetry(reviewOutcome)
        reportMidFail('review')
        process.exit(1)
      }
      const v = validateReviewJsonText(reviewRaw)
      if (!v.ok) {
        console.error(`❌ review.json 校验失败（${v.errors.join('；')}）——按任务书 schema 修正后重跑`)
        reviewOutcome = { required: true, sampled: tier.sampled, verdict: 'invalid' }
        appendTelemetry(reviewOutcome) // 修评审 P2①
        reportMidFail('review')
        process.exit(1)
      }
      // 开放 P1 才阻断（2026-10-24-flow-done-review-findings-status-blind，坑实证）：增量复审
      // 保留历史条目并标 status（resolved/resolved-as-accepted/accepted/false-positive）——
      // 旧口径 findings.some(P1) 盲判 status，把 verdict=PASS 的增量复审恒拦在收口门。
      // 机械 fact-check（2026-12-04-review-pipeline-tiers）：行号漂移/证据不足降级为 warning，
      // 不改 verdict、不删 findings——收敛靠提示不靠静默改写评审结论。
      const fc = factCheckFindings(v.review, patchText)
      for (const w of fc.warnings) console.warn(`⚠️ 评审 fact-check：${w}`)
      const { isOpenFinding } = await import('./flow-review.js')
      const p1s = (v.review.findings || []).filter((f) => /^P1$/i.test(String(f.severity || '')) && isOpenFinding(f))
      const others = (v.review.findings || []).filter((f) => !p1s.includes(f))
      if (v.review.verdict === 'FAIL' || p1s.length > 0) {
        console.error(`❌ 独立评审未过（verdict=${v.review.verdict}，开放 P1 发现 ${p1s.length} 项）——承诺与实现不一致，不许归档：`)
        for (const f of [...p1s, ...others]) console.error(`   [${f.severity}${f.status ? `·${f.status}` : ''}] ${f.title} — ${f.evidence || ''}${f.location ? `（${f.location}）` : ''}`)
        console.error(`   修复后删除 review.json 并重新执行评审任务书（起子代理重评），再重跑 flow done（断点续）`)
        console.error(`   （增量复审提示：已解决/接受的历史条目保留并标 status=resolved/resolved-as-accepted/accepted/false-positive——阻断只计开放项，勿反复改 verdict）`)
        reviewOutcome = { required: true, sampled: tier.sampled, verdict: 'FAIL', findingsP1: p1s.length }
        appendTelemetry(reviewOutcome) // 修评审 P2①：sampled+FAIL 恰是误豁免率校准的最关键信号
        reportMidFail('review')
        process.exit(1)
      }
      if (others.length > 0) {
        console.warn(`⚠️ 评审非阻断发现 ${others.length} 项（P2/P3，随归档留档）：`)
        for (const f of others) console.warn(`   [${f.severity}] ${f.title} — ${f.evidence || ''}`)
        // 处置提示（2026-10-10-drift-review-governance-keep，坑 drift-review-governance-loop）：
        // P2/P3 非阻断可留债归档；要修则修复面决定是否重评——只碰治理文件不动本变更
        // requirements/design 的后缀提交触发治理面等价保留（评审保留+自动重冻结，零重评）；
        // 触及交付面或承诺面才隔离重评（任务书带前轮 findings，复审只验修复+新增）。
        console.warn(`   💡 处置参考：P2/P3 非阻断，可留债归档；要修——只碰治理文件（.sillyspec/**，不动本变更 requirements/design）的提交不触发重评；触及交付面或 requirements/design 需重评（复审只验修复+新增，非全量首评）`)
      }
      // 统一评审有效性判定（v3）：同一次读取的 raw 完成解析/校验/ID/结论/摘要，
      // 派发 ID、绑定 ID、实际文件 ID 三者非空且一致才登记 PASS。
      const reviewDigest = sha256Text(reviewRaw)
      const stRev = readFlowState(changeDir) || {}
      const dispatchNow = stRev.review_dispatch
      const ctxNow = await computeReviewContext(changeDir)
      const boundDispatchId = st.doc_protocol === 'v3'
        ? (dispatchNow?.id || null)
        : (v.review.reviewDispatchId || dispatchNow?.id || null)
      if (st.doc_protocol === 'v3') {
        const provisional = {
          ...ctxNow,
          dispatch_id: boundDispatchId,
          review_kind: 'real',
          review_sha256: reviewDigest,
          review_verdict: 'PASS',
        }
        const check = await validateRealReviewEvidence({ raw: reviewRaw, binding: provisional, dispatch: dispatchNow, ctx: ctxNow })
        if (!check.ok) {
          if (check.quarantine) {
            try { quarantineReviewJson(changeDir, '过期/不一致评审结果') } catch (e) { console.error(`❌ 过期/不一致评审结果隔离失败：${e?.message || e}`); process.exit(1) }
          }
          console.error(`❌ 评审结果不可登记：${check.reason}——旧结果不得绑定新冻结补丁，请按当前任务书重评`)
          reviewOutcome = { required: true, sampled: tier.sampled, verdict: 'invalid' }
          appendTelemetry(reviewOutcome)
          reportMidFail('review')
          process.exit(1)
        }
      }
      // 已确认证据固化（七次复核返修）：v3 校验通过的 raw（同一次读取）立即写为
      // review-evidence.json——CLI 是唯一写入者；此后收据/binding/归档证据均以快照为准，
      // 活动 review.json 降级为投递面（冻结后覆盖一律隔离不采信）。v2 无守卫/终裁链路，不写。
      // 新轮次登记（九次复核返修）：frozen 在场说明旧轮次冻结态残留未随失效路径清理
      // （评审重新登记必然开启新轮次）——先整体失效旧收据与标记，再固化新证据。
      if (st.doc_protocol === 'v3') {
        try { if (readFlowState(changeDir)?.review_evidence_frozen != null) invalidateReviewEvidence(changeDir, '评审重新登记（新轮次）') } catch { /* 读态失败按无残留 */ }
        writeReviewEvidence(changeDir, reviewRaw)
      }
      console.log(`✅ 独立评审通过（reviewer=${v.review.reviewer}）`)
      reviewOutcome = { required: true, sampled: tier.sampled, verdict: 'PASS', findingsP1: 0 }
      mark('review')
      await writeReviewBinding(changeDir, { dispatchId: boundDispatchId, kind: 'real', reviewSha256: reviewDigest, verdict: 'PASS' })
      // P0-2 FR-04：评审通过登记后派发标 consumed（已消费结果不可重复消费；迟到重复结果拒收）
      if (st.doc_protocol === 'v3') {
        try {
          const curConsume = readFlowState(changeDir) || {}
          if (curConsume.review_dispatch && curConsume.review_dispatch.id === boundDispatchId) {
            writeFlowState(changeDir, { review_dispatch: { ...curConsume.review_dispatch, state: 'consumed', consumed_at: new Date().toISOString() } })
          }
        } catch { /* best-effort */ }
      }
    }
    if (!tier.required) {
      // 按需独立评审（2026-12-30-review-on-demand-simplification）：默认豁免——风险信号只作
      // 非阻断提示（不阻塞收口）。显式 --no-review（review_force=false）尊重用户声明：不出
      // 风险提示与推销，只留一行豁免声明；未声明（null）照常出非阻断风险提示。
      const hints = Array.isArray(tier.riskHints) ? tier.riskHints : (tier.reasons || [])
      if (st.review_force === false) {
        console.log('⚖️ 独立评审已按显式 --no-review 声明豁免（review_force=false）')
      } else if (hints.length > 0) {
        console.log(`💡 风险提示（非阻断）：${hints.join('；')}`)
        console.log('   本变更已按需豁免独立评审；如需对后续变更启用独立评审，请在 flow start 时带 --review')
      } else {
        console.log(`⚖️ 独立评审按需豁免（默认不要求；未命中风险提示信号）：${tier.exemptEvidence.join('；')}`)
      }
      reviewOutcome = { required: false, sampled: false, verdict: 'exempt' }
      mark('review')
      try { quarantineReviewJson(changeDir, '评审豁免') } catch { /* 无旧件 */ }
      invalidateReviewEvidence(changeDir, '评审豁免')
      writeFlowState(changeDir, { review_dispatch: null })
      await writeReviewBinding(changeDir, { kind: 'exempt', verdict: 'exempt' })
    } else if (!existsSync(join(changeDir, 'review.json'))) {
      // 任务书标注评审对象 HEAD（2026-10-06-review-anchor-and-negation）：评审员照抄进
      // review.json.reviewedAgainst——处置提交后的重入重跑据此保留「对着最新面的刚完成评审」，
      // 不再被漂移重冻结误隔离（实测竞态修复）。rev-parse 失败传 null（任务书退引导形态）。
      let taskbookHead = null
      try { const h = sharedHead(cwd); if (h && /^[0-9a-f]{7,40}$/i.test(String(h).trim())) taskbookHead = String(h).trim() } catch { /* best-effort */ }
      // 平台单调用通道（2026-10-23-review-inline-dispatch）：review_inline_wait 键门控——键有效
      // 先试 inline（派发→有界等待→回收→同调用登记，missing→PASS 往返消灭）；任何失败回退
      // 现状任务书面（零治理损失）。键 off 时本分支与改动前逐字一致。
      const flowCfg = readFlowConfig(specBase, cwd)
      const inlineWaitSec = flowCfg.reviewInlineWaitSeconds
      const reviewBudget = flowCfg.reviewBudget
      const lane = tier.lane || (tier.required ? 'L2' : 'L0')
      const laneLabel = lane === 'L1' ? 'L1 快评' : 'L2 完整评审'
      if (inlineWaitSec > 0) {
        console.log(`⚖️ 本变更需要 ${laneLabel}（${tier.reasons.join('；')}）——平台单调用通道已启用（review_inline_wait=${inlineWaitSec}s），先试 inline 派发：`)
      } else {
        // 派发纪律（2026-10-19-thin-review-dispatch-verbatim）：横幅是主会话派发时最先读到的通道，
        // 明确「原样复制」——实测手写缩编会丢材料包（厚道 stage-review.js:803 同款指令的薄道对齐）。
        console.log(`⚖️ 本变更需要 ${laneLabel}（${tier.reasons.join('；')}）——评审任务书如下，任务书原样复制给子代理（勿自行改写增删）执行后重跑本命令：\n`)
      }
      // 项目评审探针装配（2026-10-12-review-probe-injection）：local.yaml 数据驱动的项目特有
      // 必查面注入任务书（未配置零注入；装载告警/帽留痕 best-effort 提示，不阻断渲染）。
      let _probeLines = null
      try {
        const { assembleProbeLinesForScope } = await import('./review-probes.js')
        const _assembled = assembleProbeLinesForScope(specBase, 'thin')
        for (const _w of _assembled.warnings) console.warn(`⚠️ review_probes：${_w}`)
        if (_assembled.lines.length > 0) _probeLines = _assembled.lines
      } catch { /* 探针面 fail-soft：装配失败零注入 */ }
      // 预消化材料包装配（2026-10-19-thin-review-material-pack）：机械抽取 FR↔测试绑定表 +
      // 冻结 patch 文件级摘要注入任务书——砍零上下文评审员的定位类读与大 patch 整吞 prefill；
      // 摘要只从冻结件本身算（不走活 git，防与评审员手里冻结面漂移）；fail-soft 零注入。
      // 归属切分（2026-10-19-thin-review-dispatch-verbatim）：三单源——声明面（design 变更清单 ∪
      // micro scope，resolveDeclaredDeliveryFace 单一源）、他侧归因（splitOwnVsForeignDiffFiles，与 patch 子步
      // 同源）、冻结面文件集（材料包同源解析）——砍评审员逐文件 git 考古（实测 22 次调用）。
      // 声明清单缺位/冻结面为空 → attribution=null（该子段零注入，FR 表/摘要不受影响）。
      let _attribution = null
      try {
        const { parseFrozenPatchSummary, buildFreezeAttribution } = await import('./flow-review-pack.js')
        const _freezeFiles = parseFrozenPatchSummary(patchText).map((f) => f.path)
        if (_freezeFiles.length > 0) {
          // 声明面单一源（D-001@v1）：design 清单 ∪ micro_anchor.scope
          const { resolveDeclaredDeliveryFace } = await import('./change-list.js')
          const _declared = resolveDeclaredDeliveryFace({ changeDir, st }).paths
          if (_declared.length > 0) {
            const { splitOwnVsForeignDiffFiles } = await import('./foreign-declared.js')
            const _split = splitOwnVsForeignDiffFiles(cwd, change, _freezeFiles, { specBase })
            _attribution = buildFreezeAttribution({ declaredFiles: _declared, freezeFiles: _freezeFiles, foreign: _split && _split.foreign })
          }
        }
      } catch { /* 归属面 fail-soft：装配失败零注入该子段 */ }
      let _packLines = null
      try {
        const { assembleReviewPack, findLatestTestReceipt } = await import('./flow-review-pack.js')
        // ledger 测试回执（2026-10-21-review-rerun-scope）：ledger 先于 review（SUBSTEPS 序），
        // verify-runs 最新本变更 test-result 作回执注入——评审从「自己重跑」变「回执基线抽验」。
        const _receipt = findLatestTestReceipt(join(specBase, '.runtime', 'verify-runs'), change)
        const _pack = assembleReviewPack({ changeDir, patchText, attribution: _attribution, testReceipt: _receipt })
        if (_pack && Array.isArray(_pack.lines) && _pack.lines.length > 0) _packLines = _pack.lines
      } catch { /* 材料包面 fail-soft：装配失败零注入 */ }
      // 交付边界原始需求直采（task-05 / FR-04 / D-010@v1）：flow-state.input 原文独立于材料包空包丢弃逻辑——
      // 独立 try 保证缺源结果（available:false + reason）照常进任务书显式告警，不被上方 fail-soft catch 吞掉
      let _originalInput = null
      try {
        const { extractFlowOriginalInput } = await import('./flow-review-pack.js')
        _originalInput = extractFlowOriginalInput(changeDir)
      } catch (e) { _originalInput = { available: false, text: '', reason: `flow-state.yaml 读取失败（${(e && e.message) || e}）` } }
      // 档位选任务书（2026-12-04-review-pipeline-tiers）：L1 快评（P1 + 目录规则集 + 交付范围完整性），
      // L2 完整（检查单 + 交付范围完整性）；预算键有配置时注入。两档均透传 originalInput（D-008@v2）。
      const baseTaskbookText = lane === 'L1'
        ? renderQuickReviewTaskbook({
          change, changeDir, head: taskbookHead,
          codeFiles: filterReviewableFiles(patchText).codeFiles,
          budget: reviewBudget, originalInput: _originalInput,
        })
        : renderReviewerTaskbook({ change, changeDir, head: taskbookHead, probeLines: _probeLines, packLines: _packLines, budget: reviewBudget, originalInput: _originalInput })
      // 评审派发幂等（P0-2 FR-04）：派发 ID 由材料指纹 × generation 确定性派生；同材料等待期间
      // 重入复用同一 active ID（不刷新 issued_at）；显式重派/取消/材料变化/过期才换新 ID 并把
      // 旧派发记入 review_dispatch_history。写路径由 .review-dispatch.lock 串行化（并发只建一次）。
      const taskbookBaseSha = sha256Text(baseTaskbookText)
      const reviewCtx = await computeReviewContext(changeDir)
      // FR-02（2026-12-30-review-fingerprint-idempotency）：材料键改由「变更 + 评审内容指纹」派生——
      // 排除 HEAD/savedAt/任务书纯格式（旧键含 HEAD/savedAt/taskbook 全文哈希 → 重冻结/他侧提交即换派发）。
      // 内容指纹不可得时回退旧口径（fail-closed 保旧语义）。
      const reviewContentFp = reviewCtx.review_content_fingerprint || null
      const materialKey = sha256Text(JSON.stringify(reviewContentFp
        ? { change, review_content_fingerprint: reviewContentFp }
        : {
          change,
          head: taskbookHead,
          design_sha256: reviewCtx.design_sha256,
          patch_fingerprint: reviewCtx.patch_fingerprint,
          requirements_sha256: taskbookBaseSha,
        }))
      const prevDispatchForDiff = (readFlowState(changeDir) || st).review_dispatch || null
      const { ensureReviewDispatch, resolveReviewDispatchTtlMs } = await import('./review-dispatch.js')
      const { renderReviewContentDiff } = await import('./review-fingerprint.js')
      const ttlMs = resolveReviewDispatchTtlMs(readFlowLocalYamlText(specBase, cwd))
      const dec = ensureReviewDispatch({
        changeDir,
        readState: () => readFlowState(changeDir) || st,
        writeState: (d) => {
          // 新派发 = 新轮次（九次复核返修）：旧轮次冻结残留（快照/标记/收据）整体失效
          invalidateReviewEvidence(changeDir, '评审重新派发')
          writeFlowState(changeDir, {
            review_dispatch: d.dispatch,
            ...(d.history ? { review_dispatch_history: d.history } : {}),
          })
        },
        materialKey,
        head: taskbookHead,
        designSha256: reviewCtx.design_sha256,
        patchFingerprint: reviewCtx.patch_fingerprint,
        requirementsSha256: taskbookBaseSha,
        ...(reviewContentFp ? { contentFingerprint: reviewContentFp, contentFields: reviewCtx.review_content_fields || null } : {}),
        explicitRedispatch: redispatchReview === true,
        ttlMs,
      })
      const dispatchId = dec.id
      if (dec.action === 'halted_same_content') {
        // FR-04：同一评审内容指纹已自动失效累计 ≥ MAX 次且内容未变化 → 停止自动派发，输出差异与人工处置。
        const prevFields = prevDispatchForDiff && prevDispatchForDiff.review_content_fields ? prevDispatchForDiff.review_content_fields : null
        const diffLine = prevFields && reviewCtx.review_content_fields
          ? renderReviewContentDiff(prevFields, reviewCtx.review_content_fields)
          : '评审内容未变化（旧记录无字段明细，内容指纹一致）'
        console.error(`⛔ 评审派发已停止：同一评审内容指纹已自动失效 ${dec.autoInvalidCount ?? '≥2'} 次且内容未变化——停止自动派发，避免循环重评`)
        console.error(`   ${diffLine}`)
        console.error('   人工处置：核对派发超时/时钟配置（local.yaml review_dispatch_ttl_hours），或显式重派：sillyspec flow done --change <名> --redispatch-review')
        reviewOutcome = { required: true, sampled: tier.sampled, verdict: 'halted' }
        appendTelemetry(reviewOutcome)
        reportMidFail('review')
        process.exit(1)
      }
      if (dec.action === 'reused') {
        const prevFields = prevDispatchForDiff && prevDispatchForDiff.review_content_fields ? prevDispatchForDiff.review_content_fields : null
        const reuseLine = prevFields && reviewCtx.review_content_fields
          ? renderReviewContentDiff(prevFields, reviewCtx.review_content_fields)
          : '评审结果可复用：评审内容未变化；冻结时间已更新不影响评审有效性'
        console.log(`♻️ 评审派发复用：材料未变（HEAD/设计/补丁/评审要求一致），沿用有效派发 ID ${dispatchId}（issued_at=${dec.dispatch.issued_at}，expires_at=${dec.dispatch.expires_at}）`)
        console.log(`   ${reuseLine}`)
      } else if (dec.reason) {
        console.log(`🔄 评审派发轮换（${dec.reason}）：新派发 ID ${dispatchId}（generation=${dec.dispatch.generation}）；旧派发已入 history 判失效，迟到结果将被拒收`)
        const prevFields = prevDispatchForDiff && prevDispatchForDiff.review_content_fields ? prevDispatchForDiff.review_content_fields : null
        if (prevFields && reviewCtx.review_content_fields) {
          console.log(`   ${renderReviewContentDiff(prevFields, reviewCtx.review_content_fields)}`)
        } else if (dec.reason === 'material_changed') {
          console.log('   评审内容变化字段：旧记录无字段明细（内容指纹已变化）')
        }
      }
      const dispatchLine = `\n\n【评审派发一致性】本次评审派发 ID：${dispatchId}。review.json 必须原样写入字段 "reviewDispatchId": "${dispatchId}"。派发后 design/冻结补丁变化或 ID 不匹配的迟到结果将被判过期并隔离，不得归档。\n`
      const taskbookText = baseTaskbookText + dispatchLine
      // P1-2 FR-04：评审任务书写入 changeDir（宿主派发/续跑读取；幂等覆盖同内容）
      try {
        const { writeAtomicSync } = await import('./fs-atomic.js')
        writeAtomicSync(join(changeDir, 'review-taskbook.md'), taskbookText)
      } catch { /* 任务书落盘 best-effort，不阻断匹配输出 */ }
      let inlineWritten = false
      if (inlineWaitSec > 0) {
        try {
          const { runThinReviewInline } = await import('./review-dispatch.js')
          const inline = await runThinReviewInline({
            cwd, specBase, change, changeDir, taskbookText,
            waitMs: Math.min(300_000, inlineWaitSec * 1000),
            log: (m) => console.log(m),
          })
          if (inline.ok) {
            console.log(`✅ 平台评审单调用回收（mission ${String(inline.missionId).slice(0, 8)}/worker ${String(inline.workerId).slice(0, 8)}，reviewer=platform-inline）——同调用登记结论（missing→PASS 往返消灭）`)
            inlineWritten = true
          } else {
            console.log(`ℹ️ 平台评审单调用未回收：${inline.reason}——回退评审任务书面`)
          }
        } catch (e) {
          console.log(`ℹ️ 平台评审单调用异常（${(e && e.message) || e}）——回退评审任务书面`)
        }
      }
      if (!inlineWritten) {
        if (inlineWaitSec > 0) {
          console.log(`⚖️ 回退评审任务书面——任务书原样复制给子代理（勿自行改写增删）执行后重跑本命令：\n`)
        }
        console.log(taskbookText)
        reviewOutcome = { required: true, sampled: tier.sampled, verdict: 'missing' }
        appendTelemetry(reviewOutcome) // 修评审 P2①：失败面先落账再 exit（校准信号不丢）
        reportMidFail('review')
        process.exit(1)
      }
      await registerReviewOutcome()
    } else {
      await registerReviewOutcome()
    }
  }

  // ②d hindsight：事后闭环指标接线（FR-02 / D-005，2026-09-28-unclear-req-to-brainstorm）——
  // patch/review 之后、archive 搬走 changeDir 之前：review.json（评审子步已定在场与否）、首版
  // 快照 vs 终稿、verify-runs 记录面 → 封闭面指标四元组（diff 比例与计数，零语义判定 D-003）；
  // 任一超阈 → per-repo 标记落库，下次 flow start 点名提示（「疑似」非定罪可无视）。
  // best-effort：异常仅 warn 不阻断收口（断点续跑重入本块幂等——标记整文件覆盖同值）。
  try {
    const { computeHindsightMetrics, markHindsight } = await import('./route-hindsight.js')
    let reviewJson = null
    try { reviewJson = JSON.parse(readFileSync(join(changeDir, 'review.json'), 'utf8')) } catch { /* 评审豁免/缺件 → null（盲维计 0） */ }
    const metrics = computeHindsightMetrics({ changeDir, reviewJson, flowState: st })
    const marked = markHindsight({ cwd, specBase, change, metrics })
    if (marked.marked) {
      console.warn(`🕰️ route-hindsight 标记：本变更疑似该走预段未走（${marked.reasons.join('；')}）——下次 flow start 将点名提示（过程形态信号非定罪）`)
    }
  } catch (e) { console.warn(`⚠️ route-hindsight 指标接线失败（best-effort 不阻断收口）: ${(e && e.message) || e}`) }

  // ③ probes：thin 轻量跑无 verify-result 骨架——探针产物面（probe1-8 事实核验）由 flow done
  // 裁决自含（测试门+工件指纹）；升厚（tier=thick）时原由 run verify 探针链承接的产物面
  // 已随阶段退役（收口实测门挂 run archive 首步）。本子步记账占位：thin=not-applicable 直过。
  if (st.substeps?.probes === 'done') { skip('probes') } else if (st.mode === 'micro') {
    // micro 极简变更：probes 子步跳过留痕（reason=micro-exempt；真实评审触发时照常注入）
    console.log('⚡ micro 极简变更：probes 子步跳过（reason=micro-exempt）')
    writeFlowState(changeDir, { probes: { skipped: true, reason: 'micro-exempt', at: new Date().toISOString() } })
    mark('probes')
  } else {
    if (st.tier === 'thick') console.log('ℹ️ 厚档探针链已随 verify 阶段退役（2026-11-26-verify-stage-retire）：收口实测门随 run archive 首步执行')
    // 探针 12 error 档收口拦截（2026-09-27-ui-visual-guidance：UI 视觉证据分级门——
    // 视觉降级无用户裁决留痕恒拦；ui_visual_gate=error 时缺 visual-evidence.md 亦拦；
    // 默认 warn 档只警告不拦。本处是 ui 视觉证据的收口执法单点——verify 退役后 run archive
    // 未挂该门，execute --done 侧仅 uiEvidenceExecuteAdvisory warn 级提示，不二算）。
    try {
      if (turbo) {
        // 极速模式（2026-10-14-thin-turbo-mode FR-02/D-002）：ui 视觉探针跳过留痕
        console.log('⚡ 极速模式：UI 视觉证据探针跳过（审计留痕）')
      } else {
      const uiProbe = runUiVisualProbe({ changeDir, gate: readUiVisualGate(specBase) })
      if (uiProbe.level === 'error') {
        console.error('\n❌ UI 视觉证据门（探针 12 error 档）阻断收口：')
        for (const n of uiProbe.notes) console.error(`   - ${n}`)
        console.error(`   修复：补渲染对照证据到 ${join(changeDir, UI_EVIDENCE_FILENAME)}；降级项补「用户裁决」留痕段后重跑（断点续，已完成子步幂等跳过）。`)
        reportMidFail('probes')
        process.exit(1)
      } else if (uiProbe.level === 'warn') {
        console.warn(`⚠️ UI 视觉证据（探针 12 warn 档）：${uiProbe.notes.join('；')}`)
      }
      }
    } catch (e) {
      console.warn(`⚠️ UI 视觉证据探针异常（fail-soft 降级放行）：${(e && e.message) || e}`)
    }
    // hunk 归属门（2026-09-27-hunk-attribution-gate：提交面行级对账——规则 11 文件级 pathspec
    // 防不住「同文件异行」的并行会话夹带，本会话 4f859053 实证。三类信号：未归因文件、跨变更
    // 竞争、在途残留；hunk_gate warn 默认（警告）/error（阻断）/off。与「提交面夹带嫌疑
    // advisory」互补：advisory 在冻结面采集处看文件名，本门在 probes 执法看 hunk 与竞争面。
    try {
      // 极速模式（2026-10-14-thin-turbo-mode FR-02/D-002）：hunk 门强制降 warn 档——
      // 判定链路照跑（三类信号照常渲染），仅 error 阻断档解除（降 advisory 留痕不阻断）。
      const gate = turbo ? 'warn' : readHunkGate(specBase)
      let committedForGate = []
      // 门禁读侧 fail-closed（2026-11-30-git-read-failclosed FR-02）：已提交面经 gitRead（30s
      // 读档超时），失败不再 `|| ''` 静默空面假绿——error 档阻断收口（断点续重跑），warn/off 档
      // 显式 warn 留漏检风险后跳过该门。
      try {
        const cg = sharedDiffNameOnlyRead(cwd, `${st.baseline_commit}..HEAD`)
        if (!cg.ok) {
          const msg = `已提交面不可判定（git 读失败：${cg.error || '未知错误'}）——hunk 归属门无法执法`
          if (gate === 'error') {
            console.error(`❌ ${msg}`)
            reportMidFail('probes')
            process.exit(1)
          }
          console.warn(`⚠️ ${msg}，本轮跳过（存在漏检风险）`)
        } else {
          committedForGate = String(cg.value || '').split('\0').map((x) => x.replace(/\\/g, '/')).filter(Boolean)
        }
      } catch { /* 无基线等异常 → 空面，模块内降级跳过（原语义） */ }
      const hunkResult = await runHunkAttributionGate({
        cwd, specBase, changeName: change, baselineCommit: st.baseline_commit,
        committedFiles: committedForGate, gitFn: gitQuiet, gate,
        // ownership 快照（task-04 接线 task-03 的可选参数）：按 anchorOwnership 细分他侧归因/同文件混合
        ownership: ownershipSnap,
      })
      // 渲染流按严重度选流；行内自带图标，不再叠加前缀（修复 ⚠️ ⚠️ / ❌ ⚠️ 重复图标）。
      // warn 默认聚合（完整明细在 changeDir/hunk-gate-report.json）；error 档与 --hunk-verbose 全量展开。
      const hunkVerbose = gate === 'error' || process.argv.includes('--hunk-verbose')
      for (const line of renderHunkAttributionLines(hunkResult, { verbose: hunkVerbose })) {
        const body = line.replace(/^- /, '')
        if (line.startsWith('- ✅') || line.startsWith('- ℹ️')) console.log(body)
        else if (line.startsWith('- ⚠️')) {
          if (gate === 'error') console.error(body)
          else console.warn(body)
        } else if (line.startsWith('- ❌')) console.error(body)
      }
      if (gate === 'error' && !hunkResult.ok) {
        console.error('   修复：未归因文件补 design 自声明或协调归属；竞争文件逐 hunk 核对后协调串行或拆分提交。清零后重跑（断点续）。')
        reportMidFail('probes')
        process.exit(1)
      }
    } catch (e) {
      console.warn(`⚠️ hunk 归属门异常（fail-soft 降级放行）：${(e && e.message) || e}`)
    }
    mark('probes')
  }

  // 模块对账面断点续跑回读（2026-10-12-thin-module-gate-and-feed 二档）：patch 子步已 done 的
  // 重入轮次上 moduleScope 为空（进程内变量不跨轮）——从 change-patch.json files[] 回读重算
  // （distill 回写与 archive 前的 extraDocs 推导共用；files[] 与冻结面同时点口径）。
  if (!moduleScope) {
    try {
      const pm = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8'))
      const filesArr = Array.isArray(pm && pm.files) ? pm.files : []
      if (filesArr.length > 0) {
        const { reconcileModuleDocs } = await import('./flow-parity.js')
        const rec = reconcileModuleDocs({ cwd, specBase, ownFiles: filesArr, committedRaw: [] })
        moduleScope = { modules: rec.modules, uncoveredDirs: rec.uncoveredDirs, moduleMaps: rec.moduleMaps }
      }
    } catch { /* 回读失败 → 空面（回写零命中静默） */ }
  }
  // ④ distill：决策提炼（needsWait 异态 → 升厚留人工裁决，不静默吞——判定 isDistillAbnormal
  //   单一源在 decision-distill.js，2026-10-20-distill-abnormal-upgrade-fix 修复幽灵触发器）+ FR 索引提炼
  // （2026-09-22-thin-fr-distill-sync：轻量变更此前只蒸馏 decisions 不调 indexRequirements——
  // requirements 永不进 knowledge/fr，知识复利在新默认道断流；轻量变更无 design.md，域路由
  // 以基线以来交付 diff 供 deliverableFiles，伪域回退同口径）
  if (st.substeps?.distill === 'done') { skip('distill') } else {
    // 蒸馏写入凭证台账（2026-12-18-shared-repo-change-ownership task-04 / FR-05 / T28、T37、T39）：
    // 本子步所有实际物理写入点（模块变更索引回写 / 决策提炼含 INDEX 路由与跨域清理 / FR 索引）经
    // withReceipt 产生 beforeHash/afterHash 凭证，统一写入 cli-claims-<change>.json（preStateTrusted 递归判定）；
    // 归档 pathspec/蒸馏暂存只认台账里可信且与磁盘一致的条目，不再按 .sillyspec/knowledge|docs 前缀扫描。
    const distillReceipts = []
    // 槽4收割已下线（2026-11-02-slot4-harvest-retire）：design 风险段不再合成伪决策条目——
    // 风险分析保留在 design.md 归档件（信息零丢失），底稿条目 4A 实证为纯模板噪声
    // 模块变更索引机械回写（2026-10-12-thin-module-gate-and-feed 二档）：命中模块的卡/sidecar
    // 追加一行本变更条目——零语义判断（日期/变更名/动机首行全已知），split-changelog 契约 sidecar
    // 优先、卡内「## 变更索引」节次之、变更名在场即跳过（断点续跑幂等）。moduleScope 由上方
    // 回读块保证在场（patch 本轮算出或 change-patch.json 回读）。
    try {
      if (moduleScope && Array.isArray(moduleScope.modules) && moduleScope.modules.length > 0) {
        const { appendChangeIndexEntries, motiveFromInput } = await import('./flow-parity.js')
        // 摘要与变更标题同源（2026-10-15-title-label-skip）：段头行（动机与背景：等）跳过取次行，
        // 空提取回退变更名——此前裸取首行致「动机与背景：」整行入摘要（stages.changelog 实证）。
        const motive = motiveFromInput(st.input, change)
        const wr = appendChangeIndexEntries({ specBase, modules: moduleScope.modules, change, summary: motive, date: new Date().toISOString().slice(0, 10) })
        for (const r of wr.receipts || []) distillReceipts.push({ ...r, source: 'module-index' })
        changelogAppended = wr.appended
        if (wr.appended.length > 0) console.log(`📖 模块变更索引回写：${wr.appended.length} 个目标（${wr.appended.join('、')}）——sidecar 优先/卡内节次之，随归档窄化入暂存`)
        const skippedReal = wr.skipped.filter((s) => !/已记录/.test(s.reason))
        if (skippedReal.length > 0) console.log(`   ↩️ 跳过 ${skippedReal.length} 个（${skippedReal.slice(0, 3).map((s) => `${s.id}：${s.reason}`).join('；')}${skippedReal.length > 3 ? ' 等' : ''}）`)
      }
    } catch (e) { console.warn(`⚠️ 变更索引回写失败（fail-soft 不阻断归档）：${(e && e.message) || e}`) }
    try {
      const { distillIntoKnowledge, isDistillAbnormal } = await import('./decision-distill.js')
      const knowledgeRoot = join(specBase, 'knowledge')
      const head = sharedHead(cwd)
      const res = distillIntoKnowledge(changeDir, knowledgeRoot, typeof head === 'string' ? head.trim() : '', null)
      for (const r of (res && res.receipts) || []) distillReceipts.push({ ...r, source: 'decision-distill' })
      const abnormal = isDistillAbnormal(res)
      if (abnormal) {
        writeFlowState(changeDir, { tier: 'thick', escalated_to: 'thick', upgrade_reason: `distill 异态（needsWait=${res.needsWait}）——升厚留人工裁决` })
        resetThinStageRowOnUpgrade(cwd, change, specBase)
        console.warn(`⚠️ distill 异态 → 已升厚档（tier=thick）。剩余流程按厚档走 run <stage> 完整仪式；归档子步仍将执行（厚档语义不跳过 plan.md 校验）。`)
      }
    } catch (e) {
      console.warn(`⚠️ distill best-effort 失败（不阻断归档链）: ${(e && e.message) || e}`)
    }
    // 测试绑定行落盘（2026-09-25-thin-patch-bindings）：requirements 绑定槽 → test-trace.json
    // （FR 局部锚/candidate/machine），紧接的 indexRequirements 发号后随既有归档提升铸全局。
    try {
      const { extractRequirementBindings } = await import('./flow-draft.js')
      const rows = extractRequirementBindings({ changeDir, change })
      if (rows.length > 0) {
        const { writeChangeTrace } = await import('./test-bindings.js')
        const w = writeChangeTrace(changeDir, change, rows)
        if (w.changed) console.log(`🔗 测试绑定行落盘：${rows.length} 行 → test-trace.json（随 indexRequirements 发号归档提升）`)
      }
    } catch (e) { console.warn(`⚠️ 测试绑定行落盘失败（fail-open）：${(e && e.message) || e}`) }
    try {
      const { indexRequirements } = await import('./fr-index.js')
      const knowledgeRoot = join(specBase, 'knowledge')
      const head = sharedHead(cwd)
      const deliverableFiles = await attributedChangedFiles()
      // FR 重复嫌疑软门（2026-09-25-thin-fr-inject-parity）：brainstorm --done 判据迁轻量道——
      // 新 FR × 同域 active 标题重叠 ≥0.6 → advisory（承接或改标题双出路），不阻断 distill。
      try {
        const dup = await frDupGateFlow({ specBase, change, changeDir, files: deliverableFiles })
        if (dup.warn) console.warn(dup.warn)
      } catch { /* 软门 fail-open */ }
      const r = indexRequirements({ changeDir, knowledgeRoot, headHash: typeof head === 'string' ? head.trim() : '', deliverableFiles })
      for (const x of (r && r.receipts) || []) distillReceipts.push({ ...x, source: 'fr-index' })
      if (r && Array.isArray(r.written) && r.written.length > 0) {
        console.log(`📚 FR 索引提炼：${r.written.map((w) => w.id).join('、')} → knowledge/fr/（域=${r.written[0].file}）`)
      }
    } catch (e) {
      console.warn(`⚠️ FR 索引提炼 best-effort 失败（不阻断归档链）: ${(e && e.message) || e}`)
    }
    // 台账落盘（即使零凭证也写——归档 epilogue 据此区分「本变更无蒸馏产物」与「无归属蒸馏台账」）
    try {
      const { appendCliClaimReceipts } = await import('./write-claims.js')
      appendCliClaimReceipts({ specBase, change, entries: distillReceipts, repoRoot: cwd })
      if (distillReceipts.length > 0) console.log(`🧾 蒸馏写入凭证入台账：${distillReceipts.length} 条（cli-claims-${change}.json；preStateTrusted 递归判定，不可信/与磁盘不一致条目不进自动暂存）`)
    } catch (e) { console.warn(`⚠️ 蒸馏凭证台账写入失败（归档面将提示无归属蒸馏台账，不回退前缀扫描）: ${(e && e.message) || e}`) }
    mark('distill')
  }

  // ⑤ archive：归档经 runArchiveChain（thin 轻量工件面跳过 plan.md 硬校验；thick 不跳）
  let _archiveManifestDir = null
  if (st.substeps?.archive === 'done') { skip('archive') } else {
    // 已确认评审证据（七次复核返修）：守卫确认的快照 raw 以内存传递给归档链——close-receipt
    // 落盘即证据冻结点，搬迁后 runArchiveChain 以此终裁归档 review.json（迟到覆盖隔离不采信）。
    let confirmedReviewEvidence = null
    // 归档前置守卫（v3，2026-12-18-thin-flow-doc-protocol）：先从磁盘重读最新落盘状态，且位于一切归档副作用之前。
    {
      const latestBeforeArchive = readFlowState(changeDir) || st
      if (latestBeforeArchive.mode === 'micro') {
        // micro 归档前置守卫（D-028@v1 / D-020@v2）：全部前置子步 done + risk_recheck done +
        // isMicroAutoTicked + verify_plan meta 四元组复验 + micro 基线复算（同序 0）。
        const failMicro = (msg) => {
          console.error(`❌ 归档守卫阻断（${msg}）——未产生任何归档副作用（无 close-receipt/归档目录/child round/回填）`)
          reportMidFail('archive')
          process.exit(1)
        }
        const ss = latestBeforeArchive.substeps || {}
        if (!specApprovalValid(latestBeforeArchive)) failMicro('spec 未批准/已撤销（审批有效性先于归档）')
        if (latestBeforeArchive.spec_baseline_drift) failMicro('spec_baseline_drift=true（已批准正文被改动，需重批）')
        for (const k of ['artifacts', 'contract', 'acceptance', 'risk-recheck', 'ledger', 'review', 'patch']) {
          if (ss[k] !== 'done') failMicro(`前置子步 ${k} 未 done（当前=${ss[k] ?? 'pending'}）`)
        }
        const rr = latestBeforeArchive.risk_recheck || {}
        if (rr.status !== 'done') failMicro(`risk_recheck.status=${rr.status ?? 'missing'}（非 done）`)
        if (!isMicroAutoTicked(latestBeforeArchive)) failMicro('isMicroAutoTicked 不成立（auto_ticked / gate run 缺失或证据无效）')
        // P0-3：归档守卫与首次登记/断点恢复共用统一证据评估（结构 + 状态 + 充分性）；
        // 2026-12-30-closeout-evidence-head-drift-immunity FR-01：meta 比对切交付面口径（忽略全仓 head/dirtyFaceHash）
        const { evaluateDeliveryEvidence } = await import('./flow-state.js')
        const { plan: expectedPlan, meta } = await computeMicroMetaNow()
        const _evArchive = evaluateDeliveryEvidence({ verifyPlan: latestBeforeArchive.verify_plan, metaNow: meta, expectedPlan })
        if (!_evArchive.ok) failMicro(`验证证据无效（${_evArchive.reasons.join('、')}）`)
        const { buildMicroSpecBaseline } = await import('./flow-micro.js')
        let _tNow = ''
        try { _tNow = readFileSync(join(changeDir, 'tasks.md'), 'utf8') } catch { /* 缺件按漂移 */ }
        const _bNow = buildMicroSpecBaseline({ tasksMd: _tNow, microAnchor: latestBeforeArchive.micro_anchor || {}, by: latestBeforeArchive.spec_baseline?.recorded_by || 'flow', source: latestBeforeArchive.spec_baseline?.source || 'start' })
        if (!latestBeforeArchive.spec_baseline || latestBeforeArchive.spec_baseline.tasks_head_sha256 !== _bNow.tasks_head_sha256 || latestBeforeArchive.spec_baseline.anchor_sha256 !== _bNow.anchor_sha256) failMicro('micro spec_baseline 漂移（tasks.md 头部块或 micro_anchor 被改动）')
      } else if (latestBeforeArchive.doc_protocol === 'v3' || latestBeforeArchive.escalated_from_micro) {
        // 2026-12-30 D-021@v1（P0-1）：升档变更必须过 v3 归档守卫（risk_recheck.status=done 等）——
        // MASTER 骨架升档子包无 doc_protocol 时旧条件不进 → 半残归档（ctl-master L807-830 实证）。
        const fail = (msg) => {
          console.error(`❌ 归档守卫阻断（${msg}）——未产生任何归档副作用（无 close-receipt/归档目录/child round/回填）`)
          reportMidFail('archive')
          process.exit(1)
        }
        const ss = latestBeforeArchive.substeps || {}
        if (!specApprovalValid(latestBeforeArchive)) fail('spec 未批准/已撤销（审批有效性先于归档）')
        if (latestBeforeArchive.spec_baseline_drift) fail('spec_baseline_drift=true（已批准正文被改动，需重批）')
        for (const k of ['artifacts', 'contract', 'acceptance', 'risk-recheck']) {
          if (ss[k] !== 'done') fail(`前置子步 ${k} 未 done（当前=${ss[k] ?? 'pending'}）`)
        }
        const rr = latestBeforeArchive.risk_recheck || {}
        if (rr.status !== 'done') fail(`risk_recheck.status=${rr.status ?? 'missing'}（非 done）`)
        let designTextNow = ''
        try { designTextNow = readFileSync(join(changeDir, 'design.md'), 'utf8') } catch { /* 缺件按不匹配 */ }
        const nowD = sha256Text(designTextNow)
        if (rr.design_sha256 !== nowD) fail('design 摘要与 risk_recheck 不一致（design 已变化，需重评）')
        let patchTextNow = ''
        try { patchTextNow = readFileSync(join(changeDir, 'change.patch'), 'utf8') } catch { /* 无主仓 patch */ }
        let metaNow = null
        try { metaNow = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8')) } catch { /* 无 meta */ }
        const { recheckRiskTriage } = await import('./risk-recheck.js')
        const { RISK_DIMENSIONS } = await import('./risk-triage.js')
        const fp = recheckRiskTriage({ designText: designTextNow, anchor: null, patchTexts: patchTextNow, changePatchMeta: { meta: metaNow, substepsPatch: ss.patch || 'pending' }, effectiveExpanded: RISK_DIMENSIONS.map((d) => d.key) })
        if (rr.patch_fingerprint !== fp.patchFingerprint) fail('冻结 patch 指纹与 risk_recheck 不一致（重新冻结后需重评）')
        const { validateSpecBaselineIntegrity: validateBaselineNow, computeSupplementDigest } = await import('./flow-draft.js')
        let designQuestionsNow = []
        try { designQuestionsNow = JSON.parse(readFileSync(runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`), 'utf8'))?.anchor?.designQuestions?.sections || [] } catch { /* 无 ledger */ }
        const basInteg = validateBaselineNow({ designText: designTextNow, specBaseline: latestBeforeArchive.spec_baseline, designQuestions: designQuestionsNow, supplemented: Array.isArray(rr.supplemented) ? rr.supplemented : [] })
        if (basInteg.violations.length > 0) fail(`spec_baseline 完整性失败：${basInteg.violations.join('；')}`)
        const suppNowArchive = computeSupplementDigest({ designText: designTextNow, specBaseline: latestBeforeArchive.spec_baseline, designQuestions: designQuestionsNow })
        if (rr.supplemented_digest != null ? rr.supplemented_digest !== suppNowArchive.digest : suppNowArchive.keys.length > 0) {
          fail(`补答内容摘要与 risk_recheck 不一致（supplemented=${suppNowArchive.keys.join('、') || '无'}，需重验）`)
        }
        if (ss.review !== 'done') fail('review 子步未 done（评审结果未登记）')
        const policyArchive = await currentReviewPolicy({ changeDir, st: latestBeforeArchive, change, specBase, cwd })
        const reviewCheck = await validateReviewResultState({ changeDir, st: latestBeforeArchive, cwd, policyRequired: policyArchive.required, frozen: latestBeforeArchive.review_evidence_frozen != null })
        if (!reviewCheck.ok) fail(`评审结果不可用：${reviewCheck.reason}`)
        if (reviewCheck.kind === 'real' && reviewCheck.evidenceRaw != null) {
          confirmedReviewEvidence = { raw: reviewCheck.evidenceRaw, sha256: reviewCheck.digest, dispatchId: reviewCheck.review?.reviewDispatchId ?? null }
        }
        if (ss.patch !== 'done' && !(latestBeforeArchive.accept_risk_gap && latestBeforeArchive.accept_risk_gap.patch_unavailable === true)) {
          fail('patch 子步未 done 且无 patch_unavailable 豁免')
        }
        if (fp.patchUnavailable) {
          const gap = latestBeforeArchive.accept_risk_gap
          if (!(rr.bypassed === true && gap && gap.patch_unavailable === true)) fail('patchUnavailable 未经 --accept-risk-gap 留痕豁免')
          if (gap.patch_identity_reusable === false && !riskGapAcceptedThisCall) fail('patch 无可用冻结元数据（patch_identity_reusable=false）——旧签收不可跨轮复用，须本轮重新 --accept-risk-gap')
        }
        if (Array.isArray(rr.supplemented) && rr.supplemented.length > 0 && !latestBeforeArchive.spec_baseline) fail('补答存在但 spec_baseline 缺失')
      }
    }
    // 验证证据 ↔ 最终交付一致性守卫（2026-12-30-verify-evidence-final-consistency FR-02/FR-03）：
    // 在一切归档副作用（close-receipt / 归档目录）之前按当前交付面重算计划与 meta 并对账 verify_plan；
    // 不匹配或缺失 → 阻断归档（重跑 flow done 会触发重入失效重验）；极速模式显式豁免并以「未验证」呈现。
    const _latestEv = readFlowState(changeDir) || st
    let _evidenceVerdict = null
    if (turbo) {
      _evidenceVerdict = { ok: false, turbo: true, reasons: ['极速模式跳过实测（不含测试客观核验）'] }
    } else if (_latestEv.mode === 'micro') {
      try {
        // 2026-12-30-closeout-evidence-head-drift-immunity FR-01：交付面口径（忽略全仓 head/dirtyFaceHash），保持严格充分性
        const { evaluateDeliveryEvidence } = await import('./flow-state.js')
        const { plan: _planM, meta: _metaM } = await computeMicroMetaNow()
        const _evM = evaluateDeliveryEvidence({ verifyPlan: _latestEv.verify_plan, metaNow: _metaM, expectedPlan: _planM })
        _evidenceVerdict = { ok: _evM.ok, reasons: _evM.reasons }
      } catch (e) {
        _evidenceVerdict = { ok: false, reasons: [`evidence_recheck_error:${(e && e.message) || e}`] }
      }
      if (!_evidenceVerdict.ok) {
        console.error(`❌ 归档守卫阻断（验证证据与最终交付不一致：${(_evidenceVerdict.reasons || []).join('、')}）——未产生任何归档副作用（无 close-receipt/归档目录/child round/回填）`)
        reportMidFail('archive')
        process.exit(1)
      }
    } else {
      try {
        const { evaluateDeliveryEvidence } = await import('./flow-state.js')
        const _escArch = Boolean(_latestEv.escalated_from_micro && _latestEv.micro_anchor)
        let _planArch
        let _metaArch
        if (_escArch) {
          const _mmA = await computeMicroMetaNow()
          _planArch = _mmA.plan
          _metaArch = _mmA.meta
        } else {
          const _vnA = await computeV3VerifyMetaNow()
          _planArch = _vnA.plan
          _metaArch = _vnA.meta
        }
        // 升档分支同交付面口径但保持严格充分性（allowAllSkipped=false）；非升档 v3 沿用 allowAllSkipped 既有口径
        const _evA = _escArch
          ? evaluateDeliveryEvidence({ verifyPlan: _latestEv.verify_plan, metaNow: _metaArch, expectedPlan: _planArch })
          : evaluateDeliveryEvidence({ verifyPlan: _latestEv.verify_plan, metaNow: _metaArch, expectedPlan: _planArch, allowAllSkipped: true })
        _evidenceVerdict = { ok: _evA.ok, reasons: _evA.reasons }
        if (!_evA.ok) {
          console.error(`❌ 归档守卫阻断（验证证据与最终交付不一致：${_evA.reasons.join('、')}）——验证后交付文件发生变化或验证证据缺失，重跑 flow done 重新验证后再归档；未产生任何归档副作用（无 close-receipt/归档目录/child round/回填）`)
          reportMidFail('archive')
          process.exit(1)
        }
      } catch (e) {
        console.error(`❌ 归档守卫阻断（验证证据复核异常：${(e && e.message) || e}）——fail-closed；未产生任何归档副作用（无 close-receipt/归档目录/child round/回填）`)
        reportMidFail('archive')
        process.exit(1)
      }
    }
    // verify-result 机器回执（2026-09-25-thin-parity-assets：人类可读收口结论，随归档留档）
    try {
      const { renderVerifyReceipt } = await import('./flow-parity.js')
      let patchMeta = null
      try { patchMeta = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8')) } catch { /* 无冻结件 */ }
      let traceCount = 0
      try { traceCount = (JSON.parse(readFileSync(join(changeDir, 'test-trace.json'), 'utf8')).rows || []).length } catch { /* 无锚行 */ }
      // 实测面回填（断点续跑 ledger 已 skip 时本轮 var 为 null——从 flow-state.gate_summary 回读。
      // 不回读 verify-runs/test-result.json：隔离快照模式的结果落在临时快照目录且收尾即清，不可靠）
      if (!gateSummaryText) {
        try {
          const stNow = readFlowState(changeDir)
          if (stNow && stNow.gate_summary) {
            const { pickResumeGateSummary } = await import('./flow-parity.js')
            gateSummaryText = pickResumeGateSummary({ stGateSummary: stNow.gate_summary })
          }
        } catch { /* 回读失败留 — */ }
      }
      const headNow = gitQuiet(cwd, ['rev-parse', 'HEAD'])
      const receiptPath = join(changeDir, 'close-receipt.md')
      // 冻结语义（八次复核返修）：close-receipt 落盘即评审证据冻结点。重用前验证轮次
      // 身份（九次复核返修 P0）：冻结标记的评审摘要/派发 ID/补丁摘要必须与当前
      // 确认快照、当前冻结面一致——不一致说明旧轮次收据残留（自动重冻结重评后沿用旧
      // 收据会让补丁/评审摘要与实际归档错配），隔离旧收据后重新合成冻结。
      let frozenBefore = null
      try { frozenBefore = (readFlowState(changeDir) || {}).review_evidence_frozen || null } catch { /* 无 flow-state */ }
      let patchShaNow = null
      try { patchShaNow = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8')).patchSha256 ?? null } catch { /* 无冻结件按 null */ }
      const frozenReusable = Boolean(frozenBefore
        && confirmedReviewEvidence
        && existsSync(receiptPath)
        && frozenBefore.sha256 === confirmedReviewEvidence.sha256
        && (frozenBefore.dispatch_id ?? null) === (confirmedReviewEvidence.dispatchId ?? null)
        && (frozenBefore.patch_sha256 ?? null) === (patchShaNow ?? null))
      if (frozenReusable) {
        console.log('🧾 收口回执已冻结在案（轮次身份一致：评审摘要/派发/补丁摘要），重入不重写：close-receipt.md')
      } else {
        if (frozenBefore && !frozenReusable) quarantineFrozenReceipt(changeDir, '冻结收据轮次身份不一致')
        // 故障注入钩子（仅测试 SILLYSPEC_TEST_FAULT_INJECT=receipt-write-eperm，生产零行为）
        if (process.env.SILLYSPEC_TEST_FAULT_INJECT === 'receipt-write-eperm') {
          const eInj = new Error('注入：收据写入 EPERM'); eInj.code = 'EPERM'; throw eInj
        }
        const _stReceipt = (() => { try { return readFlowState(changeDir) || {} } catch { return {} } })()
        writeFileSync(receiptPath, renderVerifyReceipt({
          change, baseline: st.baseline_commit, head: typeof headNow === 'string' ? headNow.trim() : null,
          gateSummary: gateSummaryText, review: reviewOutcome, traceCount, patchMeta,
          reviewEvidenceSha256: confirmedReviewEvidence?.sha256 ?? null,
          evidenceVerdict: _evidenceVerdict,
          verifyFailureHistory: Array.isArray(_stReceipt.verify_failure_history) ? _stReceipt.verify_failure_history : null,
          verifyPlan: _stReceipt.verify_plan || null,
          substepTimings: _stReceipt.substep_timings || null,
          acceptance: _stReceipt.acceptance || null,
          cwd,
          micro: _stReceipt.mode === 'micro' ? {
            anchor: _stReceipt.micro_anchor || null,
            diffstat: (() => {
              try {
                const t = JSON.parse(readFileSync(join(changeDir, 'change-patch.json'), 'utf8')).totals
                if (t && typeof t.files === 'number') return `${t.files} 文件 +${t.additions ?? 0}/-${t.deletions ?? 0}`
              } catch { /* 无冻结件 */ }
              return null
            })(),
            diffClip: null,
            riskNote: _stReceipt.risk_recheck
              ? `风险复核已记录（见 flow-state risk_recheck）${_stReceipt.risk_recheck.scope_declared === false ? '；范围未声明（advisory）' : ''}`
              : '—',
          } : null,
          generatedAt: new Date().toISOString(),
        }))
        console.log('🧾 收口回执已合成：close-receipt.md（随归档留档）')
        if (confirmedReviewEvidence) {
          writeFlowState(changeDir, { review_evidence_frozen: { at: new Date().toISOString(), sha256: confirmedReviewEvidence.sha256, dispatch_id: confirmedReviewEvidence.dispatchId ?? null, patch_sha256: patchShaNow ?? null } })
          console.log('🔒 评审证据已冻结（close-receipt 落盘即冻结点）：此后投递面覆盖一律隔离不采信，归档以确认快照终裁')
        }
      }
    } catch (e) {
      // v3 真实评审下收据是证据冻结点，必须可靠落盘——写失败阻断归档（搬迁前，零副作用）；
      // 豁免/turbo/v2 收据非冻结点，维持既有 fail-open 语义。
      if (confirmedReviewEvidence) {
        console.error(`❌ 收口回执（评审证据冻结点）写入失败——v3 真实评审收据必须可靠落盘，阻断归档：${(e && e.message) || e}`)
        reportMidFail('archive')
        process.exit(1)
      }
      console.warn(`⚠️ 回执合成失败（不阻断归档）：${(e && e.message) || e}`)
    }
    // 并发回归注入窗口（仅测试钩子，生产不设 env 零行为）：close-receipt 落盘即评审证据
    // 冻结点，此处等待 hold 文件出现再进入归档搬迁——供确定性并发回归在冻结后、搬迁前
    // 注入迟到覆盖，验证归档链以确认快照终裁（2026-12-18-thin-flow-doc-protocol）。
    const _archiveHoldFile = process.env.SILLYSPEC_TEST_ARCHIVE_HOLD_FILE
    if (_archiveHoldFile) {
      const _holdT0 = Date.now()
      while (!existsSync(_archiveHoldFile) && Date.now() - _holdT0 < 60_000) await new Promise((r) => setTimeout(r, 25))
    }
    const { ProgressManager } = await import('./progress.js')
    const { runArchiveChain } = await import('./run/complete-handlers.js')
    // extraDocs 断点续跑推导（评审 P3 清偿 2026-10-12-thin-module-gate-and-feed）：distill 已
    // done 的重入轮次上 changelogAppended 为空（进程内变量不跨轮）——从命中模块的卡/sidecar
    // 反查含本变更名的目标文件（幂等事实，判据与回写去重同款 text.includes(change)），
    // extraDocs 精确入暂存不靠目录级回退兜底。
    if (changelogAppended.length === 0 && moduleScope && Array.isArray(moduleScope.modules) && moduleScope.modules.length > 0) {
      try {
        const { deriveRecordedChangeIndexTargets } = await import('./flow-parity.js')
        changelogAppended = deriveRecordedChangeIndexTargets({ specBase, modules: moduleScope.modules, change })
      } catch { /* 推导失败 → extraDocs 空（目录级回退兜底） */ }
    }
    // 锚定同 start（平台参数面）
    const { archiveDestDirName } = await import('./stage-contract.js')
    const pm = new ProgressManager()
    const date = new Date().toISOString().slice(0, 10)
    const destName = archiveDestDirName(date, change)
    const destDir = join(specBase, 'changes', 'archive', destName)
    // 轻量子包归档子步内签发 deliveryRoundId（task-06：不受 --turbo/--autopilot 跳过，
    // runArchiveChain 之前；签发失败必须中止归档，不得带未签发归属文件移入 archive/）。
    let _archiveCtx = null
    {
      const _ownPathDone = join(changeDir, 'master-ownership.json')
      if (existsSync(_ownPathDone)) {
        let _ownDone = null
        try { _ownDone = JSON.parse(readFileSync(_ownPathDone, 'utf8')) } catch (e) {
          console.error(`❌ 轻量子包归属凭据损坏（${e.code || e.message}）：${_ownPathDone}——中止归档`)
          reportMidFail('archive')
          process.exit(1)
        }
        if (!_ownDone || typeof _ownDone !== 'object' || !_ownDone.parentId || !_ownDone.childId) {
          console.error(`❌ 轻量子包归属凭据字段不全：${_ownPathDone}——中止归档`)
          reportMidFail('archive')
          process.exit(1)
        }
        try {
          const { runMasterAdmission } = await import('./run/gates.js')
          const adm = await runMasterAdmission({ cwd, changeName: change, specBase, action: 'child-deliver', phase: 'execute' })
          if (adm.managed && !adm.allowed) {
            console.error(`❌ 轻量子包收口准入阻断（${(adm.reasons || []).join('、')}）：${adm.next || '请先满足父子关系/冻结/依赖条件'}`)
            reportMidFail('archive')
            process.exit(1)
          }
          // Wave 8 / D-016@v1（审查 P1-1 返修）：归档子步是 flow 跑道唯一的 archive 时点——按 archive 阶段核依赖（轮次此刻尚未签发，只取依赖/冻结类原因）
          const admArch = await runMasterAdmission({ cwd, changeName: change, specBase, action: 'child-archive', phase: 'archive' })
          const archDep = (admArch.reasons || []).filter((r) => r.startsWith('dependency_unmet:') || r.startsWith('dependency_freeze:') || r.startsWith('delivery_freeze:'))
          if (admArch.managed && !admArch.allowed && archDep.length) {
            console.error(`❌ 轻量子包归档准入阻断（${archDep.join('、')}）：${admArch.next || '归档阶段依赖未满足'}`)
            reportMidFail('archive')
            process.exit(1)
          }
        } catch (e) {
          console.error(`❌ 轻量子包收口准入核验异常（${e.code || e.message}）：${e.message || e}——中止归档`)
          reportMidFail('archive')
          process.exit(1)
        }
        try {
          const { issueChildDeliveryRound } = await import('./master-status.js')
          if (skipApply && _ownDone.roundState === 'cancelled' && _ownDone.deliveryRoundId) {
            // 2026-12-25-thin-skip-apply-pre-cancelled（FR-01）：cancel-child 先行处置、再补归档——轮次已终态
            // 冻结（cancelled 不可重签发）时按 --skip-apply 直接以既有轮次留痕归档（归档后 cancel 幂等确认）。
            // 未带旗标不走本分支（下方签发仍被 child_cancelled_terminal 拒——零放宽）。
            _archiveCtx = { parentId: _ownDone.parentId, childId: _ownDone.childId, project: _ownDone.project, deliveryRoundId: _ownDone.deliveryRoundId, roundSeq: _ownDone.roundSeq, lane: 'lightweight', reused: true, preCancelled: true, skipApply: true }
            console.log(`♻️ 轻量子包轮次已终态冻结（roundState=cancelled，${_ownDone.childId} ${_ownDone.deliveryRoundId}）——按 --skip-apply 留痕归档，不重新签发`)
          } else {
            const round = issueChildDeliveryRound({ childDir: changeDir, specBase, project: _ownDone.project, parentId: _ownDone.parentId, childId: _ownDone.childId })
            _archiveCtx = { parentId: _ownDone.parentId, childId: _ownDone.childId, project: _ownDone.project, deliveryRoundId: round.deliveryRoundId, roundSeq: round.roundSeq, lane: 'lightweight', reused: Boolean(round.reused), skipApply: Boolean(skipApply) }
            // T2 2026-12-16-sillyspec-worktree-target-branch D-015@v1：close-trace（change-patch.json）写入早于本签发——
            // 签发后回填 deliveryRoundId（长期证据机制 D-034③ 的 thin 半边；失败只 warn，不阻断签发/归档）
            try {
              const { backfillChangePatchRound } = await import('./flow-parity.js')
              if (!backfillChangePatchRound(changeDir, round.deliveryRoundId)) console.warn(`   ⚠️ change-patch.json.deliveryRoundId 回填未生效（文件缺失/损坏）——apply --target-branch 的 thin 证据将判 round_unbound`)
            } catch (e) { console.warn(`   ⚠️ change-patch.json.deliveryRoundId 回填异常：${e.message || e}`) }
            console.log(`✅ 轻量子包交付轮次签发：${_ownDone.childId} ${round.deliveryRoundId}（roundSeq=${round.roundSeq}${round.reused ? ' 滞留重试复用' : ''}）`)
          }
        } catch (e) {
          console.error(`❌ 轻量子包交付轮次签发失败（${e.code || e.message}）：${e.message || e}——签发失败中止归档，不得带未签发归属文件移入 archive/`)
          // 2026-12-25-thin-skip-apply-pre-cancelled：轮次已 cancelled 的死路口指路（签发对终态恒拒，留痕归档走旗标）
          if (e && e.code === 'child_cancelled_terminal') console.error(`   轮次已终态冻结（cancelled 不可重签发）——确认留痕归档请带旗标：sillyspec flow done --change ${change} --skip-apply（不重签发，归档后 cancel 幂等确认）`)
          reportMidFail('archive')
          process.exit(1)
        }
      }
    }
    // 2026-12-25-thin-managed-skip-apply（评审 P1 恢复标记）：--skip-apply 意图先落 flow-state——
    // 搬迁完成后、cancel 前中断的窄窗口里归档目录在场且轮次仍 delivered；重入走 !st 归档在场
    // 恢复分支读本标记补做 cancelChildDeliveryRound（幂等），不留「已签发未交付轮次」毒化态。
    if (skipApply && _archiveCtx) {
      try { writeFlowState(changeDir, { skip_apply: true }) } catch { /* best-effort：失败时恢复面走人工 */ }
    }
    await runArchiveChain({
      pm, cwd, specBase, changeName: change,
      srcDir: changeDir,
      destDir,
      skipPlanCheck: (st.born_face ?? st.tier) === 'thin',
      skipApply: Boolean(skipApply),
      // 二档回写文件随归档窄化精确入暂存（文件级 pathspec；空数组传 null 走既有零行为）
      extraDocs: changelogAppended.length > 0 ? changelogAppended.map((p) => join(specBase, p)) : null,
      archiveCtx: _archiveCtx,
      // 归档评审证据终裁（七次复核返修）：守卫确认的快照随链传递，搬迁后重放权威证据
      confirmedReviewEvidence,
    })
    // 归档后 changeDir 已搬走——后续子步标记随归档目录走（flow-state 随变更包留存审计）
    markDir = destDir
    _archiveManifestDir = destDir
    // 2026-12-25-thin-managed-skip-apply（FR-01/FR-02）：--skip-apply 显式跳过 apply 留痕归档——
    // 归档链完成后把当轮终态冻结（roundState=cancelled）：子包关闭但本轮未经正式交付，cancelled
    // 被联验轮检查跳过（master-branch-ops.js:564 口径），不毒化父包联验/合并门。**必须在归档链之后**
    //（归档终写守卫 verifyAndExecuteProtectedArchive 要求 roundState=delivered——归档前 cancel 会被
    //  child_round_not_delivered 拦）；ownership 随目录搬至 destDir，故 cancel 指向归档目录。
    // 无旗标零行为变化。
    if (skipApply && _archiveCtx) {
      try {
        // 2026-12-25-thin-skip-apply-pre-cancelled：归档侧轮次已 cancelled（cancel-child 先行 / 重入补做命中）
        // → 只做幂等确认不再调 cancel——终态不可逆，且父包已归档等冻结形态下 cancelChildDeliveryRound
        // 会返回无 ownership 的冻结结果而误报「冻结失败」。仍 delivered（含 preCancelled 后被手改回）→ 正常 cancel。
        const ownAfter = JSON.parse(readFileSync(join(destDir, 'master-ownership.json'), 'utf8'))
        if (ownAfter.roundState === 'cancelled' && ownAfter.deliveryRoundId === _archiveCtx.deliveryRoundId) {
          console.log(`✅ 轻量子包 --skip-apply：轮次 ${_archiveCtx.deliveryRoundId} ${_archiveCtx.preCancelled ? '此前已终态冻结（幂等确认，不重写 cancelReason）' : '已终态冻结'}（roundState=cancelled，不毒化父包联验/合并门）`)
        } else {
          const { cancelChildDeliveryRound } = await import('./master-status.js')
          const cancelled = cancelChildDeliveryRound({ childDir: destDir, specBase, project: _archiveCtx.project, parentId: _archiveCtx.parentId, childId: _archiveCtx.childId, reason: 'flow done --skip-apply：显式跳过 apply 留痕归档（内容已他路在场/确认无需交付）——轮次终态冻结', expectRound: _archiveCtx.deliveryRoundId })
          // 幂等：已 cancelled（重入补做路径命中）返回 changed:false + ownership，视为已冻结
          if (!cancelled.changed && cancelled.ownership?.roundState !== 'cancelled') {
            console.error(`❌ 轻量子包 --skip-apply 轮次冻结失败（${cancelled.code || 'cancel_failed'}）：${cancelled.error || ''}——归档已落盘但轮次未冻结（已签发未交付轮次将阻塞父包联验/合并门），请人工处置`)
            reportMidFail('archive')
            process.exit(1)
          }
          console.log(`✅ 轻量子包 --skip-apply：轮次 ${_archiveCtx.deliveryRoundId} 已终态冻结（roundState=cancelled，不毒化父包联验/合并门）`)
        }
      } catch (e) {
        console.error(`❌ 轻量子包 --skip-apply 轮次冻结异常（${e.code || e.message}）：${e.message || e}——归档已落盘但轮次未冻结，请人工处置`)
        reportMidFail('archive')
        process.exit(1)
      }
    }
    mark('archive')
  }

  // ⑥ events：事件收口（watcher 观测旁路 best-effort 读回，非真相源）
  if (st.substeps?.events === 'done') { skip('events') } else {
    try {
      const eventsPath = runtimeStatePath(runtimeRoot, `watcher-events-${change}.jsonl`)
      if (existsSync(eventsPath)) {
        const n = readFileSync(eventsPath, 'utf8').split('\n').filter(Boolean).length
        console.log(`📊 watcher 事件收口：${n} 条 provisional 事件在案（.runtime 留档，平台展示面）`)
      } else {
        console.log('📊 watcher 事件收口：无事件文件（观测旁路未在跑——best-effort，不影响裁决）')
      }
    } catch { /* 读回失败不阻断 */ }
    mark('events')
  }

  // 2026-12-30 D-021@v1（P0-1）防手改锚 / 2027-01-01-master-child-delivered-gaps：archive-manifest.json 须在
  // archive 与 events 子步终态落盘之后签发，substeps 才完整（旧形态锚缺 archive/events 由 master-status 兼容）。
  // 签发失败仅告警（父包按 legacy 口径判定），不阻断归档。
  if (_archiveManifestDir) {
    try {
      const _mfsText = readFileSync(join(_archiveManifestDir, FLOW_STATE_FILE), 'utf8')
      const _mst = readFlowState(_archiveManifestDir) || {}
      const manifest = {
        version: 1, change, archived_at: new Date().toISOString(),
        escalated_from_micro: _mst.escalated_from_micro || null,
        risk_recheck_status: (_mst.risk_recheck && _mst.risk_recheck.status) || null,
        substeps: _mst.substeps || {},
        flow_state_sha256: sha256Text(_mfsText),
      }
      writeFileSync(join(_archiveManifestDir, 'archive-manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
      console.log('🔒 归档防手改锚已签发：archive-manifest.json（flow-state sha256 + 子步终态 + risk_recheck 终态）')
    } catch (e) { console.warn(`⚠️ archive-manifest.json 签发失败（父包按 legacy 口径判定）：${e?.message || e}`) }
  }

  // ── 切片四收口面：路由信号醒目打印 + 遥测四列记一笔（advisory 定案——只记录不判罚）──
  const cfg = readFlowConfig(specBase, cwd)
  if (st.route_hint === 'thick') {
    console.warn(`🧭 route_hint: thick（机器稿改写比例 ${st.edit_ratio ?? '?'} > 阈值 ${cfg.editRatioThreshold}——决策覆盖度低，该走厚档；advisory 不强制，测绿已轻量档过）`)
    if (cfg.editRatioEnforcement === 'block') {
      console.error('❌ flow.edit_ratio_enforcement=block：超阈阻断 done（降阈/改走 thick/回退 advisory 三选一）')
      process.exit(1)
    }
  }
  appendTelemetry(reviewOutcome) // 成功收口（失败面已在各失败路径提前落账，appendTelemetry 单点）

  // 2026-12-01-flow-done-archive-landing-semantics：终态行按归档落库实态条件渲染——
  // repo 未落库时用「📦 已归档（半态）」替代「✅ flow done 完成」，根除 tail 消费的假成功。
  // 提前读一次 docTracking / computeArchiveLanding（repo 才重算），供尾部 epilogue 复用。
  const { value: docTracking } = readDocTrackingFromRepo(cwd)
  // 蒸馏台账 own 路径（task-04 / FR-05）：终态落库重算与蒸馏面指引共用——只认可信凭证且与磁盘一致的条目
  let ownedDistill = { ok: false, paths: [], excluded: [] }
  try {
    const { ownedDistillPathsFromLedger } = await import('./write-claims.js')
    ownedDistill = ownedDistillPathsFromLedger({ specBase, change, repoRoot: cwd })
  } catch { /* 台账读取失败按缺失（不回退前缀扫描） */ }
  let archiveLanding = null
  if (docTracking === 'repo') {
    const { computeArchiveLanding } = await import('./run/complete-handlers.js')
    archiveLanding = computeArchiveLanding({ cwd, changeName: change, ownedDistillPaths: ownedDistill.paths })
  }
  console.log(renderArchiveBreakpointLine({ st }))
  const { renderFlowDoneTerminalLine } = await import('./run/flow-done-terminal.js')
  console.log(renderFlowDoneTerminalLine({ change, subStepsLabel: `${SUBSTEPS.length} 子步 ${doneList.join('、')}`, docTracking, archiveLanded: archiveLanding ? archiveLanding.landed : null }))
  // P1-2 FR-03：按用户授权显示结束状态（不新增确认；授权态见 archiveEndAuthorized 单源）
  if (archiveEndAuthorized(st)) {
    console.log('📦 结束状态：已归档完成（按用户授权显示——无需新增结束确认）')
  }
  // Git 历史整理指引（2026-09-25-thin-freeze-git-hygiene）：多轮中间提交可压扁为单提交——审计
  // 真相在 change.patch（sha256 锚定）与归档产物，不依赖历史形态；baseline 在 change-patch.json。
  try {
    const finalHead = gitQuiet(cwd, ['rev-parse', 'HEAD'])
    if (st.baseline_commit && typeof finalHead === 'string' && finalHead.trim() && finalHead.trim() !== st.baseline_commit) {
      console.log(`🧹 推送前可用 sillyspec push 压扁本地未推送提交（默认 by-change；--mode one 合并为一笔；禁止 reset --soft / git push --force）`)
      console.log(`   审计真相已冻结在归档件 ${jsonOnlyFreeze ? 'change-patch.json（跨仓 repos[] 正文+sha256 锚定）' : 'change.patch（sha256 锚定）'} + verify-result + review.json，不依赖 git 历史；`)
      console.log(`   注：knowledge「最近确认」hash 为溯源快照，压扁后成孤儿引用属预期（非活引用）。`)
    }
  } catch { /* 指引 best-effort */ }
  // 平台同步（同 flow start 尾部接线——归档后的 docs/knowledge/FR 面随本轮回推平台）。
  // 终态强校验（2026-10-17-archive-half-state-location-stuck-active）：flow done 到此 =
  // 变更已归档，文件树推送失败不再静默半态（🚨 告警 + 自救命令 + exit 1）
  try { await triggerSyncTerminalStrict(cwd, change) } catch { /* 同步绝不阻断协议面 */ }
  // 2026-11-09-archive-landing-visibility FR-01：归档落库终态尾块——输出最后内容。
  // 动机：runArchiveChain 内的「🚨 未落库」打在中段，尾部消费（agent tail/人扫尾行）只见
  // 「✅ flow done 完成」假成功，归档件滞留共享暂存区（并行 index 手术可丢，同日三变更实证）。
  // 此处独立重算（不依赖归档子步中间变量——断点续跑轮归档子步 skip 同样生效）；
  // exit code 保持 0（未落库属设计内人工交接，不与收口失败的 exit≠0 语义混用）。
  // 2026-11-27-changes-dir-platform-default FR-02：doc_tracking 非 repo（不入库）时走两段式
  // ——changes/ 面不跑 git 重算（computeArchiveLanding 短路，省 ls-tree/diff 子进程）；knowledge/docs
  // 面有暂存则保留落库指引（该面出口不因枚举消失——D-004@v2）。repo 值现行为逐字不变。
  try {
    // docTracking / archiveLanding 已在终态行处读取计算（repo 才重算），此处复用，省 git 子进程。
    const { renderArchiveLandingEpilogue, renderDocTrackingEpilogue } = await import('./run/complete-handlers.js')
    if (docTracking !== 'repo') {
      // ownership 口径（2026-12-18-shared-repo-change-ownership task-04 / FR-05）：蒸馏面落库指引只列台账内
      // 可信且与磁盘一致的 own 路径（preStateTrusted && writeVerified && afterHash==磁盘），不再按
      // .sillyspec/knowledge|docs 前缀扫描整个暂存区；台账缺失 → 输出「无归属蒸馏台账」（不回退前缀扫描）。
      console.log(renderDocTrackingEpilogue({ docTracking, changeName: change, stagedKnowledgeCells: ownedDistill.paths, distillLedgerMissing: !ownedDistill.ok, distillExcluded: ownedDistill.excluded }))
    } else {
      console.log(renderArchiveLandingEpilogue(archiveLanding))
    }
  } catch { /* 尾块 best-effort，不阻断协议面 */ }
  // 2026-12-30-fr-rot-summary-and-close-timing FR-03：收口成功结束 → flush 完整 trace（归档态/结果）
  try {
    const _archived = doneList.some((d) => String(d).startsWith('archive')) || st.substeps?.archive === 'done'
    _closeTrace?.finish({ archived: _archived, outcome: _archived ? 'archived' : 'completed', exitCode: 0 })
  } catch { /* trace fail-open */ }
  try { endFlowSnapshot() } catch { /* 快照清理 no-op */ }
  return { change, substeps: doneList }
}

/** flow 命令族入口（index.js case 'flow' 接线）：flow start|done|amend-draft。 */
/**
 * spec 面完整性只读校验单一源（2026-10-23-flow-verify-drafts）：approve 批准门与
 * verify-drafts 自查命令同判定同源——verifyFlowDrafts repair:false 只读轨（不做 design 问题行
 * 自动回填，写盘修复属 done 面）+ ledger 机本位缺失降级（仅 v1 AGENT 槽形态跑空槽兜底）。
 * 纯计算零打印：调用方各自渲染（approve 文案钉死既有形态，verify-drafts 按新面渲染）。
 * 返回 { applicable, schema, violations, advisories, skipDesign, degraded, v1EmptySlots }。
 */
async function computeSpecFaceChecks({ changeDir, change, specBase, runtimeRootOpt = null, cwd = null, forApprove = false }) {
  const runtimeRoot = resolveRuntimeRoot(runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {}, specBase)
  const { verifyFlowDrafts, verifyDesignRecordFilled, draftLedgerPath } = await import('./flow-draft.js')
  const st = readFlowState(changeDir) || {}
  const adoptedDesign = st.adopted_from === 'brainstorm' && existsSync(join(changeDir, 'design.md'))
  let dTextV3 = ''
  try { dTextV3 = readFileSync(join(changeDir, 'design.md'), 'utf8') } catch { /* 无 design */ }
  const effV3 = await v3EffectiveRelevant(st, dTextV3)
  const r = verifyFlowDrafts({ changeDir, change, runtimeRoot, skipDesign: adoptedDesign, repair: false, specBaseline: forApprove ? null : (st.doc_protocol === 'v3' ? st.spec_baseline : null), effectiveRelevant: effV3 })
  const out = {
    applicable: r.applicable === true, schema: r.schema || null,
    violations: r.violations || [], advisories: r.advisories || [],
    skipDesign: adoptedDesign, degraded: false, v1EmptySlots: [], boundaryViolations: [],
    // 低确定性待裁决行（2026-11-29-flow-entry-table-acceptance D-007@v1）：approve 渲染待裁决问题块用
    pendingEntries: [],
  }
  // 低行裁决门（D-007@v1）：新代别（anchor 含 entries，D-011 fail-closed——无 ledger 跳过）时，
  // 入口表「确定性=低」行必须已裁决——依据列引用 decisions.md 实际存在的 D-xxx（裸号任一版本
  // 在场即算，含 superseded），或该行已改高填依据。未裁决 → violation + pendingEntries 供
  // cmdFlowApprove 渲染待裁决问题块。只读不写盘（repair:false 同轨）。
  if (!adoptedDesign && r.applicable) {
    try {
      const { parseEntryTable, isEntryTableGeneration } = await import('./entry-table.js')
      const anchor = JSON.parse(readFileSync(draftLedgerPath(runtimeRoot, change), 'utf8'))?.anchor
      if (isEntryTableGeneration(anchor)) {
        const dText = readFileSync(join(changeDir, 'design.md'), 'utf8')
        const { rows } = parseEntryTable(dText)
        const lowRows = rows.filter((row) => row.certainty === '低')
        if (lowRows.length > 0) {
          let knownDecisions = new Set()
          try {
            const decText = readFileSync(join(changeDir, 'decisions.md'), 'utf8')
            knownDecisions = new Set([...decText.matchAll(/^## (D-\d{3})@v\d+/gm)].map((m) => m[1]))
          } catch { /* 无 decisions.md——全部低行未裁决 */ }
          for (const row of lowRows) {
            const cited = /\b(D-\d{3})\b/.exec(row.basis || '')
            if (cited && knownDecisions.has(cited[1])) continue // 已裁决（依据引用实际存在的决策）
            out.violations.push(`入口〈${row.entry}〉确定性低且未裁决——用 AskUserQuestion 问用户后 sillyspec decisions add 落 D-xxx 并在依据列引用该编号（或确认无歧义改「高」并填依据）`)
            out.pendingEntries.push(row)
          }
        }
      }
    } catch { /* anchor/design/decisions 读取异常——低行门 fail-open（工件校验已拦结构面） */ }
  }
  if (!r.applicable) {
    // draft-ledger 机本位缺失（跨机/存量变更）：fail-open 降级——仅 v1（AGENT 槽形态）跑空槽
    // 兜底；v2 纯 markdown 无 ledger 无法对锚校验，如实降级（不假装能查）。
    out.degraded = true
    let v1Text = null
    try { v1Text = readFileSync(join(changeDir, 'design.md'), 'utf8') } catch { /* 无 design */ }
    if (v1Text && /<!--AGENT:槽\d+/.test(v1Text)) {
      const dr = verifyDesignRecordFilled({ changeDir })
      if (dr.applicable) out.v1EmptySlots = dr.emptySlots
    }
  }
  // 交付边界结构硬校验（task-05 / FR-01 / D-003@v1）：严格只读零写盘；普通单目标零文件零拦截（v2 advisory 语义保留）。
  // 拆分态/待确认/结构非法/批准后漂移 → violation（verify-drafts 与 approve 同判定）；独立字段 boundaryViolations
  // 供 approve 在 draft-ledger 降级（!applicable）时仍硬拦——交付边界门不受 spec 面降级影响。
  const boundary = await flowBoundaryGateCheck({ changeDir, change, cwd, specBase })
  out.boundaryViolations = boundary.violations
  out.violations.push(...boundary.violations)
  out.advisories.push(...boundary.advisories)
  return out
}

/**
 * flow verify-drafts（2026-10-23-flow-verify-drafts）：spec 面起草自查只读命令——起草完
 * 先自查（与批准门同判定同源 computeSpecFaceChecks）、通过再请用户批准，把「用户跑 approve
 * 被 exit 1 硬拒」的往返消灭在 agent 侧。零写盘、零状态副作用（通过≠批准——批准仍走 approve
 * 留痕）。--json 与人类渲染同判定同退出码（对齐 flow status --json 双态同源先例）。
 */
async function cmdFlowVerifyDrafts({ change, cwd, specBase, runtimeRootOpt = null, json = false, fix = false }) {
  const changeDir = join(specBase, 'changes', change)
  if (!existsSync(changeDir)) {
    const msg = `❌ 变更不存在：${change}（flow verify-drafts 在 flow start 之后、approve 之前运行——起草面自查）`
    if (json) console.log(JSON.stringify({ change, status: 'missing' }))
    else console.error(msg)
    process.exit(2)
  }
  // --fix（2026-12-30-init-and-spec-experience-p1-3 FR-04）：批准前 v3 设计草稿的结构自动补齐——
  // 只插入缺失结构件（受管章节/风险表行/维度节问题模板），不改写已有正文、不填相关性/依据/答案；
  // 已在 spec_baseline（已批准）或非 v3 ledger 一律拒绝写盘（不改冻结块、不绕基线漂移判定）。
  let fixInfo = { requested: fix === true, applied: false, inserted: [] }
  if (fix === true) {
    try {
      const runtimeRoot = resolveRuntimeRoot(runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {}, specBase)
      const { repairDesignStructure, draftLedgerPath, DRAFT_SCHEMA_V3 } = await import('./flow-draft.js')
      const st0 = readFlowState(changeDir) || {}
      let ledger = null
      try { ledger = JSON.parse(readFileSync(draftLedgerPath(runtimeRoot, change), 'utf8')) } catch { ledger = null }
      if (st0.doc_protocol === 'v3' && ledger && ledger.schemaVersion === DRAFT_SCHEMA_V3 && !st0.spec_baseline && st0.spec_approved !== true) {
        let dText = ''
        try { dText = readFileSync(join(changeDir, 'design.md'), 'utf8') } catch { dText = '' }
        const eff = await v3EffectiveRelevant(st0, dText)
        const rep = repairDesignStructure({ changeDir, ledger, effectiveRelevant: eff })
        if (rep.changed && typeof rep.text === 'string') {
          const { writeAtomicSync } = await import('./fs-atomic.js')
          writeAtomicSync(join(changeDir, 'design.md'), rep.text)
          fixInfo = { requested: true, applied: true, inserted: rep.inserted }
          if (!json) console.log(`🔧 已自动补齐设计结构（只插入、不改写已有正文、不填相关性/依据/答案）：${rep.inserted.join('、')}`)
        } else {
          fixInfo = { requested: true, applied: false, inserted: [] }
        }
      } else if (!json) {
        console.warn('⚠️ --fix 不适用：仅批准前的 v3 设计草稿支持结构自动补齐（已批准/spec_baseline 在场或非 v3 ledger 一律不改写）')
      }
    } catch (e) {
      if (!json) console.warn(`⚠️ --fix 结构补齐失败（best-effort 不阻断自查）: ${(e && e.message) || e}`)
    }
  }
  const r = await computeSpecFaceChecks({ changeDir, change, specBase, runtimeRootOpt, cwd })
  const hasViolations = r.applicable && r.violations.length > 0
  const hasBoundaryViolations = Array.isArray(r.boundaryViolations) && r.boundaryViolations.length > 0
  const hasEmptySlots = r.degraded && r.v1EmptySlots.length > 0
  const passed = !hasViolations && !hasBoundaryViolations && !hasEmptySlots
  if (json) {
    console.log(JSON.stringify({
      change, passed, applicable: r.applicable, schema: r.schema,
      violations: r.violations, advisories: r.advisories,
      skipDesign: r.skipDesign, degraded: r.degraded, v1EmptySlots: r.v1EmptySlots, boundaryViolations: r.boundaryViolations || [],
      fix: fixInfo,
    }))
    if (!passed) process.exit(1) // 与人类渲染同退出码（json 不分叉）
  } else if (passed) {
    for (const a of r.advisories) console.warn(`⚠️ [门柱漂移 advisory] ${a}（不阻断批准）`)
    if (r.degraded) console.log(`ℹ️ 自查降级：draft-ledger 不在此机（.runtime 机本位/存量变更）——空槽兜底校验通过（v2 纯 markdown 无法对锚校验，如实降级）`)
    console.log(`✅ spec 面自查通过（0 violations）——通过≠批准：用 AskUserQuestion 把摘要与选项（批准开始实现/需要调整/否决）呈现给用户，用户批准后 sillyspec flow approve --change ${change}（批准留痕后动码）`)
    // 重叠路由 advisory（2026-10-28-overlap-route FR-04）：批准前最后一个高频触点——当前
    // 变更声明与他人活跃变更相交时一行分流提示。fail-open 静默：检测异常不拦批准不影响退出码。
    try {
      const { overlapAdvisoryFor } = await import('./overlap-detect.js')
      const line = overlapAdvisoryFor(change, { cwd, specBase })
      if (line) console.warn(line)
    } catch { /* advisory 静默：检测失败不拦批准 */ }
  } else {
    for (const a of r.advisories) console.warn(`⚠️ [门柱漂移 advisory] ${a}（不阻断批准）`)
    if (hasViolations) {
      console.error(`❌ spec 面自查未通过——${r.violations.length} 处违规（与 flow approve 批准门同判定；一次全列，修复后重跑本命令）：`)
      for (const v of r.violations) console.error(`   - ${v}`)
      if (r.schema === 3 && fix !== true) console.error(`   结构类缺失（缺维度节/表行/章节标题/问题锚）可先自动补齐：sillyspec flow verify-drafts --change ${change} --fix（只插入不改写已有正文，实质作答仍须你自己写）`)
    }
    if (hasBoundaryViolations && !(r.applicable && r.violations.length > 0)) {
      console.error(`❌ spec 面自查未通过——交付边界 ${r.boundaryViolations.length} 处阻断（独立于 spec 面降级；与 flow approve 批准门同判定）：`)
      for (const v of r.boundaryViolations) console.error(`   - ${v}`)
    }
    if (hasEmptySlots) {
      console.error(`❌ spec 面自查未通过——design.md 有 ${r.v1EmptySlots.length} 个空 AGENT 槽（${r.v1EmptySlots.join('、')}）：每节至少一行（「不适用：<理由>」也算答）`)
    }
    console.error(`   修复后重跑：sillyspec flow verify-drafts --change ${change}——通过再请用户批准（flow approve），用户一次过`)
    process.exit(1)
  }
  return { change, passed }
}

/**
 * flow approve（2026-10-04-thin-docs-v2 FR-06）：spec 断点用户批准留痕——用户确认 FR+design
 * 方案后运行；写 flow-state {spec_approved,spec_approved_at,spec_approved_by}。flow done 的
 * v2 机器门消费该证据（未批准且未声明 autopilot → 拒收）。
 *
 * 通道 attest（2026-10-12-approve-channel-attest，dogfood 实证驱动：8 次 approve 中 2 次为
 * agent 自批、其中一次在用户明确拒绝方案后把重复催促反读为授权，且留痕层面用户真批转述与
 * agent 自批不可区分——spec_approved_by 恒为 agent session id）：
 *   --user-confirmed  agent 转述「用户已确认方案」（channel=user-confirmed）
 *   --self-approved   agent 自批如实声明（channel=agent-self）
 *   无 flag            默认路径行为不变（零破坏），channel=unattested 留痕+警示
 * 拒后派生授权硬拦：spec_rejected 在场且未被显式翻越（无 spec_rejected_superseded_at）时，
 * approve 必须带显式通道——「用户拒绝过方案」之后的无通道批准正是实证事故形态。
 * 诚实边界：同机 agent 仍可谎报 --user-confirmed（与 --by 同界）——通道的价值是必留痕+
 * 可区分+评审抽查兜底，非防伪；强凭据属平台层课题（CLI 直连用户问询），不在此层伪造。
 */
async function cmdFlowApprove({ change, cwd, specBase, by = null, channelFlag = null, runtimeRootOpt = null }) {
  const changeDir = join(specBase, 'changes', change)
  // 2026-12-30 D-022@v1（P0-2，ctl-master L735 实证 --by qinyi）：--by 由 agent 代填他人名即冒名——
  // 批准人身份只取环境会话标识；经办人区分由平台侧批注，CLI 不提供代填通道。
  if (by && String(by).trim()) {
    console.error('❌ flow approve 不接受 --by（批准人身份取自会话/环境标识，禁止 agent 代填他人名）：')
    console.error(`   重跑：sillyspec flow approve --change ${change} --user-confirmed（不带 --by；确认必须来自用户真实回复）`)
    console.error('   🛑 执行侧无交互工具时：把待确认事项输出给用户并结束本轮，等待用户回复后再批准')
    process.exit(2)
  }
  if (!existsSync(changeDir)) {
    console.error(`❌ 变更不存在：${change}（flow approve 在 flow start 之后运行）`)
    process.exit(2)
  }
  // Wave 7 / D-015@v1：无 flow-state 时本命令会创建它——写前核受管关系/真实流程身份/交付终态（已交付完整子包不得经旁路写入 flow-state）；
  // Wave 8 复核 P2-A：flow-state 在场时同样核 brainstorm+plan 阶段依赖与冻结（修订追加的依赖在 approve 时点生效）——
  // 已交付轻量子包的滞留重批不受交付终态类原因阻断，只取依赖/冻结/身份类原因
  {
    const { childFlowLaneAdmission } = await import('./master-status.js')
    const g = childFlowLaneAdmission(specBase, change, { cwd })
    const hasState = existsSync(join(changeDir, FLOW_STATE_FILE))
    const blocking = hasState
      ? g.reasons.filter((r) => r.startsWith('dependency_unmet:') || r.startsWith('dependency_freeze:') || r.startsWith('delivery_freeze:') || r === 'master_defect:mixed_role' || r.startsWith('ownership_') || r.startsWith('parent_master_unavailable') || r.startsWith('child_not_in_active'))
      : g.reasons
    if (g.managed && !g.allowed && blocking.length) {
      console.error(`❌ 子包「${change}」flow approve 被拒（${blocking.join('、')}）：${g.next || '请先核实父子关系账本'}`)
      process.exit(2)
    }
  }
  const st = readFlowState(changeDir) || {}
  // 2026-12-29 D-017@v1：Micro 免规格审批——flow approve 对 mode: micro 为显式无操作（不写盘）。
  if (st.mode === 'micro' && !st.escalated_from_micro) {
    console.log(`ℹ️ Micro 无需规格审批，无需 flow approve：直接实施，完成后运行 sillyspec flow done --change ${change}`)
    return
  }
  // 升档后（escalated_from_micro）按普通轻量 v3：必须显式用户确认通道（禁止 unattested/--self-approved 自批）
  if (st.escalated_from_micro && (!channelFlag || channelFlag === 'self-approved')) {
    console.error('❌ Micro 升档后必须先由用户确认：用 AskUserQuestion 说明升档原因/文件/拟升流程并获确认，再运行：')
    console.error(`   sillyspec flow approve --change ${change} --user-confirmed`)
    console.error('   （禁止无通道 unattested 或 --self-approved 自批）')
    process.exit(2)
  }
  if (st.spec_rejected && !st.spec_rejected_superseded_at && !channelFlag) {
    console.error(`❌ 本变更存在未翻越的拒绝记录（spec_rejected，reason=${String(st.spec_rejected_reason || '?').slice(0, 80)}）——拒绝后的批准必须显式声明通道：`)
    console.error(`   用 AskUserQuestion 征得用户重新确认后：sillyspec flow approve --change ${change} --user-confirmed（agent 转述用户确认）`)
    console.error(`   agent 自批如实声明：sillyspec flow approve --change ${change} --self-approved`)
    console.error(`   （拒绝后派生授权须显式再确认——2026-10-12-approve-channel-attest）`)
    process.exit(2)
  }
  // 批准前文档完整性校验（2026-10-19-approve-gate-tick-nudge FR-01/02）：批准=有内容的机器
  // 事实（批时文档必齐）。复用 done 门同源校验（verifyFlowDrafts 双轨）；repair:false——批准
  // 面只读，不做 design 问题行自动回填（写盘修复属 done 面）。诚实边界：本门证明「答在批前」，
  // 不证明「答在码前」——时序证据路线已实证不可行（批量收口下 git 时间戳说谎，thin-order-canon
  // 四路调查），不做假装能拦的检查。
  // 计算单一源 computeSpecFaceChecks（2026-10-23-flow-verify-drafts 抽取共享）——本块只保留
  // approve 面的渲染与退出，文案与退出码逐字保持（既有测试零改动作回归锚）。
  {
    // 2026-11-30-runtime-root-passthrough：approve 与 start 的 ledger 落点同源（否则降级放行）
    const r = await computeSpecFaceChecks({ changeDir, change, specBase, runtimeRootOpt, cwd, forApprove: true })
    for (const a of r.advisories || []) console.warn(`⚠️ [门柱漂移 advisory] ${a}（不阻断批准）`)
    // 交付边界拆分态/待确认/结构非法：独立于 spec 面降级硬拦（轻量道不承载拆分审批，引导 --upgrade-thick）
    if (Array.isArray(r.boundaryViolations) && r.boundaryViolations.length > 0 && !(r.applicable && r.violations.length > 0)) {
      console.error(`❌ spec 断点未批准——交付边界 ${r.boundaryViolations.length} 处阻断（轻量道不承载拆分审批）：`)
      for (const v of r.boundaryViolations) console.error(`   - ${v}`)
      console.error(`   出路：拆分态回完整流程（sillyspec run brainstorm --change ${change}）经专属确认/拒拆；或用户显式决定转厚：sillyspec run brainstorm --change ${change} --upgrade-thick`)
      await emitFlowBlock({ change, command: 'flow approve', reasonCode: 'spec_not_approved', reason: `spec 断点未批准——交付边界 ${r.boundaryViolations.length} 处阻断（轻量道不承载拆分审批）`, missing: r.boundaryViolations.map(String) })
      process.exit(1)
    }
    if (r.applicable && r.violations.length > 0) {
      console.error(`❌ spec 断点未批准——文档未齐（批准是动码前置，先答 spec 面再批）：`)
      for (const v of r.violations) console.error(`   - ${v}`)
      // 待裁决问题块（2026-11-29-flow-entry-table-acceptance D-007@v1 / FR-04）：低确定性行
      // 逐条渲染两条合法闭合路径——把「入口该怎样」摆到用户面前裁决，而不是 agent 自答。
      if (Array.isArray(r.pendingEntries) && r.pendingEntries.length > 0) {
        console.error(`   ── 待裁决问题块（${r.pendingEntries.length} 条低确定性行）──`)
        for (const row of r.pendingEntries) {
          console.error(`   ❓ 入口〈${row.entry}〉：改动后预期〈${row.behavior}〉`)
          console.error(`      闭合路径二选一：① AskUserQuestion 问用户 → sillyspec decisions add 落 D-xxx → 依据列填该编号；② 确认无歧义 → 确定性改「高」并填依据（既有 FR/文档/代码）`)
        }
      }
      console.error(`   作答齐备后重跑：sillyspec flow approve --change ${change} [--user-confirmed|--self-approved]`)
      await emitFlowBlock({ change, command: 'flow approve', reasonCode: 'spec_not_approved', reason: 'spec 断点未批准——文档未齐（批准是动码前置，先答 spec 面再批）', missing: r.violations.map(String) })
      process.exit(1)
    }
    if (!r.applicable) {
      // draft-ledger 机本位缺失（跨机批准/存量变更）：fail-open 降级——仅 v1（AGENT 槽形态）跑
      // 空槽兜底；v2 纯 markdown 无 ledger 无法对锚校验，如实降级放行（不假装能查）。
      if (r.v1EmptySlots.length > 0) {
        console.error(`❌ spec 断点未批准——design.md 有 ${r.v1EmptySlots.length} 个空 AGENT 槽（${r.v1EmptySlots.join('、')}）：每节至少一行（「不适用：<理由>」也算答）`)
        console.error(`   作答齐备后重跑：sillyspec flow approve --change ${change} [--user-confirmed|--self-approved]`)
        await emitFlowBlock({ change, command: 'flow approve', reasonCode: 'spec_not_approved', reason: `spec 断点未批准——design.md 有 ${r.v1EmptySlots.length} 个空 AGENT 槽`, missing: r.v1EmptySlots.map(String) })
        process.exit(1)
      }
      console.log(`ℹ️ 批准校验降级放行：draft-ledger 不在此机（.runtime 机本位/存量变更）——空槽兜底校验通过`)
    }
  }
  let approvedBy = by
  if (!approvedBy) {
    try {
      const { resolveSessionIdentity } = await import('./progress.js')
      approvedBy = (resolveSessionIdentity({ cwd }) || {}).session || 'user'
    } catch { approvedBy = 'user' }
  }
  const channel = channelFlag === 'user-confirmed' ? 'user-confirmed'
    : channelFlag === 'self-approved' ? 'agent-self' : 'unattested'
  const at = new Date().toISOString()
  const patch = {
    spec_approved: true, spec_approved_at: at, spec_approved_by: approvedBy,
    spec_approved_channel: channel,
  }
  if (channelFlag === 'user-confirmed') patch.confirmed_via = 'cli-flag' // D-022@v1：CLI 旗标不能证明用户确认（诚实标注，区别于平台交互确认）
  if (channelFlag) patch.spec_attested_by = approvedBy
  else patch.spec_attested_by = null // 评审 P3① 清偿：无通道再批准清除旧声明者，防 unattested 态残留陈旧 attest
  if (st.spec_rejected && !st.spec_rejected_superseded_at) patch.spec_rejected_superseded_at = at
  // v3：批准/重新批准建立当前正文基线；旧基线追加 history 留审计（旧基线不得永久阻断重批）
  if (st.doc_protocol === 'v3') {
    try {
      const designText = readFileSync(join(changeDir, 'design.md'), 'utf8')
      const { computeSpecDependencyBasis, planReapprovalInvalidation } = await import('./flow-validity.js')
      const newBasis = computeSpecDependencyBasis({ changeDir, st: { ...st, risk_recheck: {} }, designText })
      // 审批时声明快照 + 依赖分量落基线（后续验收适用性/补答失效比较的锚点）
      const nextBaseline = await buildV3SpecBaseline(designText, 'approve', approvedBy, {
        declared_paths: newBasis.declaredPaths,
        dependency_basis: {
          contractSha: newBasis.contractSha,
          inventorySha: newBasis.inventorySha,
          scopeSha: newBasis.scopeSha,
          riskProfileSha: newBasis.riskProfileSha,
          requirementsSha: newBasis.requirementsSha,
          designSha: newBasis.designSha,
        },
      })
      const oldBasis = st.spec_baseline && st.spec_baseline.dependency_basis ? st.spec_baseline.dependency_basis : null
      const sel = planReapprovalInvalidation({ st, oldBasis, newBasis, cwd })
      const history = Array.isArray(st.spec_baseline_history) ? [...st.spec_baseline_history] : []
      if (st.spec_baseline && typeof st.spec_baseline === 'object') {
        history.push({ ...st.spec_baseline, superseded_at: at, superseded_by: approvedBy })
      }
      patch.spec_baseline = nextBaseline
      patch.spec_baseline_history = history
      patch.spec_baseline_drift = false
      // P0-2 FR-03：验收历史（只追加）与当前适用性分离——适用保留（carried_over），不适用清当前入历史
      if (sel.acceptanceAction !== 'none' && st.acceptance) {
        const accHist = Array.isArray(st.acceptance_history) ? [...st.acceptance_history] : []
        accHist.push({
          ...st.acceptance,
          status: sel.acceptanceAction === 'carry_over' ? 'carried_over' : 'invalidated',
          ...(sel.acceptanceAction === 'carry_over'
            ? { carried_over_at: at, carried_over_by: approvedBy }
            : { invalidated_at: at, invalidated_by: approvedBy, reasons: sel.acceptanceReasons }),
        })
        patch.acceptance_history = accHist
        if (sel.acceptanceAction === 'invalidate') {
          patch.acceptance = null
          patch.acceptance_rendered_at = null
        }
      }
      if (sel.legacyFallback) {
        // 旧档无 dependency_basis：沿用旧全量失效兼容（不改历史档）
        invalidateSpecDependentResults(changeDir, '重新批准', { clearRiskState: true })
      } else {
        // 按依赖分量选择性失效：仅失效受影响子步（行为/清单/授权范围未变的验收选择保留）
        const substeps = {}
        for (const k of sel.invalidated) substeps[k] = null
        if (Object.keys(substeps).length > 0) patch.substeps = substeps
        if (sel.clearRiskState) { patch.risk_recheck = {}; patch.accept_risk_gap = null }
        if (sel.clearReview) {
          // 设计变化 = 评审材料变化：隔离旧评审与派发（新派发下次 done 按新 ID 生成）
          quarantineReviewJson(changeDir, '重新批准')
          invalidateReviewEvidence(changeDir, '重新批准')
          patch.review_binding = null
          patch.review_dispatch = null
        }
      }
      if (sel.acceptanceAction === 'carry_over') {
        console.log('♻️ 验收选择当前仍适用（行为/清单/授权范围未变）——保留原记录并记 carried_over 入 acceptance_history')
      } else if (sel.acceptanceAction === 'invalidate') {
        console.log(`⚠️ 验收选择当前不适用已入 acceptance_history（${(sel.acceptanceReasons || []).map((r) => r.detail).join('；')}）——需重新确认验收`)
      }
      if (sel.legacyFallback) console.log('ℹ️ 旧档无依赖分量基线：按 legacy 全量失效兼容处理')
    } catch (e) {
      console.error(`❌ v3 重新批准基线/旧审查失效处理失败（未写批准状态）：${e?.message || e}——修复后重跑 flow approve`)
      process.exit(1)
    }
  }
  writeFlowState(changeDir, patch)
  // 交付边界：单变更取舍/拒拆随 spec_approved 同批固化账本基线（轻量道唯一写账本点；拆分态前门已拦；无提案零写盘）
  try {
    const _tb = await recordThinLaneBoundaryOnApprove({ changeDir, specBase, change, approvedBy, channel, cwd })
    if (_tb && !_tb.skipped) console.log(`📋 交付边界：单变更取舍/拒拆映射已随批准记入 delivery-boundary.json（mode=${_tb.mode}，r${_tb.revision}）`)
    if (_tb && !_tb.skipped && _tb.masterAlternativeShown === true) {
      const alt = renderMasterAlternative({ masterAlternative: { viable: true, summary: _tb.masterAlternativeSummary } })
      if (alt) console.log(alt)
    }
  } catch (e) {
    console.error(`❌ 交付边界账本写入失败（${e.code || e.message}）——批准留痕已写但取舍映射未固化：重跑 flow approve 幂等补写；账本损坏请人工核实`)
    process.exit(1)
  }
  console.log(`✅ spec 断点已批准（change=${change}）`)
  const chLabel = channelFlag === 'user-confirmed' ? 'user-confirmed（agent 转述用户确认）'
    : channelFlag === 'self-approved' ? 'agent-self（agent 自批如实声明）' : 'unattested（未声明通道）'
  console.log(`   批准人：${approvedBy}｜时间：${at}｜通道：${chLabel}`)
  if (channelFlag === 'user-confirmed') console.warn('⚠️ D-022@v1：CLI 旗标不能证明用户确认（confirmed_via=cli-flag）——本批准仅在用户真实回复后执行；无人值守场景应停在待确认，真实确认以平台交互/用户回复为准')
  if (!channelFlag) {
    console.warn(`⚠️ 本次批准未带 attest 通道（--user-confirmed / --self-approved）——按 unattested 留痕，评审/审计无法区分用户确认与 agent 自批。`)
  }
  if (channelFlag === 'self-approved') {
    console.warn(`⚠️ agent 自批留痕：如用户实际未确认，请撤销——sillyspec flow reject --change ${change} --reason <理由>`)
  }
  if (patch.spec_rejected_superseded_at) console.log(`   已翻越既有拒绝记录（superseded_at=${patch.spec_rejected_superseded_at}，拒绝理由保留于 spec_rejected_reason）`)
  console.log(`   批准是动码前置义务：若尚未动码，现在可以开始写码；若已动码，本次属超期补批（留痕可审计）。flow done 断点门已满足。撤销：sillyspec flow reject --change ${change} --reason <理由>`)
  // 2026-12-25-agent-efficiency-review-fix FR-04（D-006@v2）：execute 相块三落点之一（用户运行 approve 时可见）；③ 行按授权态（FR-05）
  for (const _l of executePhaseLines(change, { authorized: archiveEndAuthorized(st) })) console.log(_l)
}

/**
 * flow reject（2026-10-12-approve-channel-attest）：spec 断点拒绝留痕——撤销既有批准并记录
 * 拒绝理由（审计可复原「批准→用户否掉→显式再确认」序）；此后 approve 必须带显式 attest 通道
 * （防「拒绝后派生授权」——dogfood 实证：用户拒绝方案后 agent 把重复催促反读为授权自批）。
 * spec_approved 撤销为显式 false（非删键）——重入读侧恒见；spec_rejected* 历史字段保留不删。
 */
async function cmdFlowReject({ change, cwd, specBase, reason }) {
  const changeDir = join(specBase, 'changes', change)
  if (!existsSync(changeDir)) {
    console.error(`❌ 变更不存在：${change}（flow reject 在 flow start 之后运行）`)
    process.exit(2)
  }
  // Wave 7 / D-015@v1：无 flow-state 时本命令会创建它——写前核受管关系/真实流程身份/交付终态
  if (!existsSync(join(changeDir, FLOW_STATE_FILE))) {
    const { childFlowLaneAdmission } = await import('./master-status.js')
    const g = childFlowLaneAdmission(specBase, change, { cwd })
    if (g.managed && !g.allowed) {
      console.error(`❌ 子包「${change}」flow reject 被拒（${g.reasons.join('、')}）：${g.next || '请先核实父子关系账本'}`)
      process.exit(2)
    }
  }
  const reasonText = String(reason || '').trim()
  if (!reasonText) {
    console.error('❌ flow reject 需要 --reason <文本>（拒绝理由，留痕供审计）')
    process.exit(2)
  }
  let rejectedBy = 'user'
  try {
    const { resolveSessionIdentity } = await import('./progress.js')
    rejectedBy = (resolveSessionIdentity({ cwd }) || {}).session || 'user'
  } catch { /* 缺省 user */ }
  const at = new Date().toISOString()
  writeFlowState(changeDir, {
    spec_approved: false,
    spec_rejected: true, spec_rejected_at: at,
    spec_rejected_reason: reasonText, spec_rejected_by: rejectedBy,
    spec_rejected_superseded_at: null, // 再拒绝重置翻越戳（上一轮「拒→显式确认」序已被新拒绝终结）
  })
  // 撤销批准使依赖审批的缓存结果失效（含旧 review.json 隔离），不得借缓存子步归档。
  try {
    invalidateSpecDependentResults(changeDir, 'spec 断点拒绝', { clearRiskState: true })
  } catch (e) {
    console.error(`❌ 拒绝后旧结果隔离失败（拒绝已留痕，但缓存结果未完整失效）：${e?.message || e}`)
    process.exit(1)
  }
  console.log(`🚫 spec 断点已拒绝留痕（change=${change}）`)
  console.log(`   理由：${reasonText}｜操作者：${rejectedBy}｜时间：${at}`)
  console.log(`   既有批准已撤销（spec_approved=false）——flow done 断点机器门将重新拦收。`)
  console.log(`   用户重新确认后批准须显式通道：flow approve --change ${change} --user-confirmed（agent 自批则 --self-approved 如实声明）`)
  // 平台终态上行（2026-12-01-flow-reject-platform-sync）：rejected 目录态不在终态补推枚举
  // （collectTerminalSyncPending 只认 archived/deleted——rejected 变更目录仍在 changes/ 下），
  // 漏接线则平台镜像滞留旧阶段（2026-12-01 实证：4 个 reject 后均需手动 platform sync 补推）。
  // 与 flow start 尾部先例同款 best-effort 后台推（同步绝不阻断协议面）。
  try { await triggerSync(cwd, change) } catch { /* 同步绝不阻断协议面 */ }
}

// ── flow 帮助旗标短路（2026-11-26-flow-help-flag-shortcircuit）────────────────────
// cmdFlow 只按 args[0] 分发，`--help` 留在 rest 里无人消费：start 分支以 `<日期>-flow-<随机>`
// 兜底变更名一路走到需求清晰度门（提示里带一个从未落盘的临时名），其余子命令报
//「需 --change <名>」（坑：multi-agent-platform 仓 docs/sillyspec/2026-11-25-flow-start-help-as-start-call）。帮助旗标在入口短路——先于
// 平台 spec 根解析（指针失效的 fail-closed exit 2）、agent 日志登记与任何落盘。

const FLOW_HELP_FLAGS = new Set(['--help', '-h']);

/**
 * 各子命令用法行。旗标集合＝cmdFlow 实际消费的集合（getFlag/hasFlag 调用点）——
 * test/flow-help-flag 对两者做双向相等断言：子命令增删旗标须同步改这里。
 */
const FLOW_SUBCOMMAND_USAGE = {
  start: 'sillyspec flow start --change <名> --input "<需求>" [--title <标题>] [--thick | --with-tasks] [--review | --no-review] [--autopilot] [--no-prestage] [--turbo] [--doc-protocol v2|v3] [--micro [--auto-name 仅兼容] [--authorized "<用户原话摘要>"] [--scope <a,b>] [--approach "<做法>"] [--risk "<风险>"]] [--route-basis "<判定依据>"] [--route-by auto|user] [--check <名>] [--verify "<命令>"] [--replace-verify] [--json]',
  done: 'sillyspec flow done --change <名> [--refreeze] [--freeze-dirty] [--accept-dirty-gap] [--accept-orphan-face] [--allow-batch-tick] [--accept-unmapped] [--accept-empty-face] [--accept-contract-drift] [--accept-risk-gap "<理由>"] [--acceptance <self|agent|skip>] [--evidence <路径>] [--verify "<命令>"] [--check <名>] [--scope <a,b>] [--skip-apply] [--redispatch-review] [--cancel-review]',
  status: 'sillyspec flow status --change <名> [--json]',
  'verify-drafts': 'sillyspec flow verify-drafts --change <名> [--json] [--fix]',
  diff: 'sillyspec flow diff --change <名> [--json]',
  approve: 'sillyspec flow approve --change <名> [--user-confirmed | --self-approved] [--by <标识>]',
  reject: 'sillyspec flow reject --change <名> --reason <理由>',
  'amend-draft': 'sillyspec flow amend-draft --change <名>',
};

const FLOW_SUBCOMMAND_NOTE = {
  start: '立项并起草治理工件（协议调用 1/2）；变更已存在则输出恢复简报',
  done: '收口归档（协议调用 2/2；CLI 亲测变更测试面）',
  status: '查看或恢复当前阶段、槽位与子步进度',
  'verify-drafts': 'spec 面只读自查（与批准门同判定，通过再请批准；--fix 批准前自动补齐 v3 缺失结构，只插入不改正文）',
  diff: '变更粒度文件统计（只读）',
  approve: 'spec 断点批准留痕（attest 通道二选一）',
  reject: '否决方案留痕',
  'amend-draft': '机器稿留痕重锚（重锚哈希 + ledger 审计）',
};

/** 是否为帮助请求：子命令位是 help / --help / -h，或 rest 里带 --help / -h 旗标。 */
export function isFlowHelpInvocation(sub, rest) {
  return sub === 'help' || FLOW_HELP_FLAGS.has(sub) || (rest || []).some((a) => FLOW_HELP_FLAGS.has(a));
}

/** 帮助目标子命令：`flow help <子命令>` 或 `flow <子命令> --help`；定位不到返回 null（输出通用用法）。 */
export function flowHelpTarget(sub, rest) {
  const known = (name) => Object.prototype.hasOwnProperty.call(FLOW_SUBCOMMAND_USAGE, name);
  if (known(sub)) return sub;
  const first = (rest || []).find((a) => typeof a === 'string' && !a.startsWith('-'));
  return known(first) ? first : null;
}

/**
 * 帮助文本行（纯函数）：八个子命令用法 + 通用旗标；目标为 start 或未指定时附 start 详注。
 */
export function flowHelpLines(target) {
  const lines = ['SillySpec flow — 轻量变更（两次协议调用：start 立项起草，done 收口归档）', '', '用法:'];
  for (const [name, usage] of Object.entries(FLOW_SUBCOMMAND_USAGE)) {
    lines.push(`  ${usage}`);
    lines.push(`        ${FLOW_SUBCOMMAND_NOTE[name]}`);
  }
  lines.push('  通用旗标（任意子命令可用）：--spec-root <路径>  --runtime-root <路径>');
  lines.push('  help [<子命令>]：查看本用法；任一子命令后带 --help 或 -h 同效');
  if (target === null || target === 'start') {
    lines.push('');
    // start 详注与兜底用法共用单一源（兜底形态带 6 空格缩进，帮助面去掉）
    for (const l of flowStartDetailLines()) lines.push(l.replace(/^      /, ''));
  }
  return lines;
}

/**
 * micro 立项输出精简渲染（2026-12-24-micro-agent-experience FR-01）。
 * 动机：micro 立项此前复用普通轻量道全量输出（实测 7876 字符，含 spec 断点①/design 五节
 * 红线/三断点纪律/task tick/评审定档等与 micro 机制冲突的仪式指令——AI 需自行调和）。
 * 只渲染 micro 专属指引（三步收口 + done --verify/--scope 用法 + 正式验证单次执行指引）；
 * 能力事实/边界自检/知识摘要行保留（防重复检索），材料只列 tasks.md 与 flow-state。
 */
function renderMicroStartLines({ change, changeTitle, scope = [], checks = [], capLines = [], digestLines = [], boundaryLines = [], specBase, cwd = null, reviewForce = null }) {
  const checkLines = (Array.isArray(checks) ? checks : []).map((c) => c && c.source === 'named'
    ? `   · --check ${c.name}${c.command ? ` → ${c.command}` : '（未解析到命令——核对 local.yaml checks）'}`
    : `   · --verify "${c?.command || ''}"`)
  // 2026-12-29 D-018@v2（收敛验收实测：local.yaml 无 checks 节的仓 agent 猜用 --check test/--check lint 被阻断）
  // ——按项目实际配置渲染可用验证方式与推荐收口命令，不再给「--check <checks 项名>」泛化提示。
  const _checksCfg = cwd ? readChecksConfigFromLocal(specBase, cwd) : {}
  const _cmds = cwd ? readCommandsFromLocal(specBase, cwd) : {}
  const _namedNames = Object.keys(_checksCfg || {}).filter((n) => _checksCfg[n] && typeof _checksCfg[n] === 'object')
  const _inferred = []
  if (typeof _cmds?.test === 'string' && _cmds.test !== 'unavailable') _inferred.push(`test → ${_cmds.test}`)
  if (typeof _cmds?.lint === 'string' && _cmds.lint !== 'unavailable') _inferred.push(`lint → ${_cmds.lint}`)
  let verifyLines
  if (checkLines.length > 0) {
    verifyLines = [...checkLines, ...(_namedNames.length > 0 ? [`   · 本项目 checks 命名项可用：${_namedNames.slice(0, 6).map((n) => `--check ${n}${_checksCfg[n].required ? '(必)' : ''}`).join('、')}`] : []), ...(_inferred.length > 0 ? [`   · 自动推断项（无需传参）：${_inferred.join('；')}`] : [])]
  } else if (_namedNames.length > 0) {
    verifyLines = [
      `   · 本项目 checks 命名项（--check <名>；required 项自动进计划）：${_namedNames.slice(0, 6).map((n) => `--check ${n}${_checksCfg[n].required ? '(必)' : ''}${_checksCfg[n].command ? ` → ${_checksCfg[n].command}` : ''}`).join('、')}`,
      ...(_inferred.length > 0 ? [`   · 自动推断项（无需传参，按变更测试面动态子集）：${_inferred.join('；')}`] : []),
      `   · 额外临时验证：--verify "<命令>"（可多次）`,
    ]
  } else if (_inferred.length > 0) {
    verifyLines = [
      `   · 自动推断项（无需传参，按变更测试面动态子集）：${_inferred.join('；')}`,
      `   · 本项目 local.yaml 未配置 checks 命名项——不要用 --check test / --check lint（显式验证项不可解析会阻断收口）；额外验证用 --verify "<命令>"`,
      `   · 变更面不在自动项范围时（如纯文档）flow done 会提示验证计划空——届时追加 --verify "<命令>"`,
    ]
  } else {
    verifyLines = [`   · 本项目未配置 commands.test/lint 与 checks——flow done 时必须 --verify "<实际验证命令>"（可多次）`]
  }
  const _hasNamed = _namedNames.length > 0
  const _doneTail = checkLines.length > 0
    ? ` --verify "<实际验证命令>"（--verify 可多次；或 --check <名>）`
    : _hasNamed
      ? ` [--check <名>...]（命名项见上；required 项自动进计划；额外验证 --verify "<命令>"）`
      : _inferred.length > 0
        ? ` --verify "<实际验证命令>"（本项目自动推断项已配置：变更面在其范围内时 --verify 可省略；flow done 提示验证计划空再追加）`
        : ` --verify "<实际验证命令>"（可多次）`
  return [
    `🏃 flow start（micro 极简变更）: ${change}`,
    renderChangeIdentityLine(change, changeTitle),
    `══════════════════════════════════════`,
    `⚡ micro 极简变更（mode: micro）：仅起草 tasks.md + micro_anchor（无三件规格文档）；规格审批：无需（Micro 免审批）`,
    `✅ 本次为 Micro，需求明确且符合极简变更条件，无需规格审批，直接实施；完成后执行 flow done。`,
    `⚠️ 铁律（全形态恒在）：`,
    ...hardRuleLines({
      inquiryLine: inquiryRuleLine({ needsQuestion: needsUserQuestion('approved-task-done'), resumeHintText: `sillyspec next --change ${change}` }),
      slimLine: '- **输出精简与读码顺序**：' + stageOutputHint('micro') + ' ' + readOrderHint(),
      pathLine: `- **路径规则**：本变更文件写入 ${join(specBase, 'changes', change)}/（tasks.md / flow-state.yaml）；源码改动写源码目录`,
    }),
    ``,
    `🧭 调查纪律：先定位目标业务文件与直接关联测试；依据足够即停止扩展调查；只有发现具体依赖、矛盾或风险才扩大阅读；禁止与本次需求无关的治理、整理和文档建设。`,
    `🧪 预计验证项（正式验证由 flow done 执行；开发期不要预跑同款命令）：`,
    ...verifyLines,
    `📦 收口纪律：只交付本次需求相关文件；发现工具缺陷只在收口汇报中说明，不在本变更内创建/提交无关文档。`,
    ``,
    reviewForce === true
      ? `【你要做的】三步收口（无 spec 断点/无三断点/已声明 --review：收口要求独立评审——验证通过自动翻格，task tick 对 micro 拒绝）：`
      : `【你要做的】三步收口（无 spec 断点/无三断点/无独立评审——验证通过自动翻格，task tick 对 micro 拒绝）：`,
    ...(reviewForce === true
      ? [`⚖️ 已声明 --review：收口时下发独立评审任务书（L2 完整评审），回收 review.json（verdict=PASS 且无开放 P1）后归档。`]
      : []),
    `   ① 改代码（含必要测试）——正式验证由第 ③ 步 flow done 执行一次；开发期自测跑最小相关测试即可，不必预跑同款命令；`,
    `   ② 提交交付（显式 pathspec，消息尾缀带 (${change})）——未提交且未声明范围时收口拦 dirty 缺口；`,
    `   ③ 收口：sillyspec flow done --change ${change}${_doneTail}`,
    `      · 交付范围可在收口时补充：--scope "路径,路径"（声明后范围外 dirty 自动 advisory 免签收）——立项时不必预知文件面${Array.isArray(scope) && scope.length > 0 ? `；本次已声明 ${scope.length} 项` : ''}。`,
    `      · scope 尽量覆盖全部交付文件（含会同步的文档/测试）：收口时实际交付超出声明范围会不可逆升档 v3。`,
    ``,
    ...capLines,
    ...(capLines.length > 0 ? [''] : []),
    ...boundaryLines,
    `【协议调用 2/2（干完后）】sillyspec flow done --change ${change}${_doneTail}`,
    ``,
    `材料路径（按需 Read）：`,
    `  - ${join(specBase, 'changes', change, 'tasks.md')}`,
    `  - ${join(specBase, 'changes', change, 'flow-state.yaml')}`,
    ``,
    ...digestLines,
  ]
}

/**
 * 交付纪律三行（execute 相块子集；task-03 首勾回显与 executePhaseLines 共用单源）。
 */
export function deliveryDisciplineLines(change) {
  return [
    `⚠️ 交付纪律（按仓形态，2026-11-28-dirty-gate-deliverable-scope）：提交不是唯一路径——`,
    `   · 会话专属 worktree：未提交交付自动并入冻结面，无需提交；`,
    `   · 共享主仓未提交交付：三选一（收口提示会给出——--accept-dirty-gap 接受缺口 / --freeze-dirty 全归属 / 显式 pathspec 提交），`,
    `     dirty 全在 design 交付面外时自动 advisory 放行；`,
    `   · tasks.md 一并显式 pathspec 提交仅当 .sillyspec 可入库（勾选证据进 git 历史——R19 实证；task tick 回显会给现成命令）；`,
    `     .sillyspec 被 gitignore 的仓：勾选证据走 task-ticks.jsonl / review.json 侧车，禁止 git add 被忽略路径（git 会以 paths are ignored 拒绝）。`,
  ]
}

/**
 * 执行相规则块（2026-12-25-agent-efficiency-review-fix FR-04，D-006@v2）：从 v3 首进横幅按相位移出——
 * 三落点：flow approve 成功输出 ∪ 首次 task tick 回显（交付纪律三行+指针）∪ 首次 flow done（substeps 全空）入口。
 * 行文案逐字沿用原横幅（只移位不改写）；映射表见 docs/sillyspec/agent-output-slim.md。
 */
function executePhaseLines(change, { reviewForce = null, authorized = false } = {}) {
  return [
    `📋 执行相规则（批准后 → flow done；按相位渲染，首进横幅不再重复）：`,
    `🛑 ② 执行断点（汇报点）：写完代码跑完测试后，用 AskUserQuestion 把测试结果（过了几个/挂了什么）与选项（确认收口/继续修/有问题）呈现给用户——验收门适用时与验收清单三选一合并为同一次 AskUserQuestion（先 flow status --change ${change} 预呈现清单，一次问清测试结果+清单+选项 self/agent/skip/继续修，选定后首轮直接 flow done --acceptance <态>），不再另起第二次问询；`,
    `      等用户选择再跑收口；汇报顺带对账执行期用户决策（decisions 条目列一下，无则说明无）。`,
    `🫸 验收门预告（收口时）：首次 flow done 会渲染「验收清单」拦下——与断点②收口确认合并为同一次 AskUserQuestion（不连续问两次）：先 flow status 预呈现清单，一次问清（测试结果+清单+选项 self=用户照单自验 / agent=agent 冒烟附证据 / skip=留痕跳过 / 继续修），选定后首轮直接带 --acceptance <态> 跑 flow done。`,
    ...deliveryDisciplineLines(change),
    `📦 冻结面在 flow done 时点采集（baseline..HEAD 提交面）：未提交交付文件——会话专属 worktree 自动并入；`,
    `   共享主仓可带 --freeze-dirty 显式声明并入；git 中间提交归档后用 sillyspec push 压扁并推送`,
    `   （审计真相在 change.patch 冻结件 sha256 锚定，不依赖 git 历史形态）。`,
    `⚖️ 独立评审按需（flow done 只做确定性检查，不自动要求独立评审）：风险信号（高危承诺词/盲维`,
    `   实质作答/diff 危险原语/决策密度/不可逆面/交付边界载体）仅出非阻断提示。要显式要求评审`,
    `   可重启时带 --review / --no-review${reviewForce === true ? '（本变更已声明 --review）' : reviewForce === false ? '（本变更已声明 --no-review）' : ''}。`,
    `💡 执行期用户插入决策方向（有实现影响、约束后续变更的取舍/否决/定调）→ 当场 sillyspec decisions add --change ${change} --id D-001 --title "…" 落盘（只留会话=收口档案不可见、跨变更复潮无防）；改变承诺面的同步 design/tasks 对应节。`,
    `   记录门槛三条件（缺一建议跳过——防决策记录通胀，纯提示不设硬拦）：难逆（改主意成本高） + 无上下文会惊讶（未来读者会问为什么） + 真权衡（存在真替代品）。`,
    `【协议调用 2/2（干完后）】sillyspec flow done --change ${change}`,
    `  测试对账：P2 账本优先，无记录 CLI 亲测（fail-closed：实测失败/超时=整单 FAIL exit≠0；中断重入断点续）。`,
    authorized
      ? `📦 归档断点③：本变更已授权（autopilot / user-instruction）——归档后无需结束问询，直接向用户汇报收口结果。`
      : `📦 归档断点③：flow done 跑完后用 AskUserQuestion 呈现结果与选项（结束/处理遗留问题）——归档断点行按授权态渲染。`,
  ]
}

/**
 * 归档断点行按授权态分岔（2026-12-24-micro-agent-experience FR-07）。
 * 动机：micro --authorized 零点击授权后收口仍被无条件要求「AskUserQuestion 结束问询」——
 * 用户已明确授权直接归档时该问询无决策价值（实测等待点击 22.5 秒）。
 * 仅 micro 变更豁免（user-instruction 或 autopilot）；非 micro 与未授权 micro 行为逐字不变。
 */
export function renderArchiveBreakpointLine({ st }) {
  // 2026-12-25-agent-efficiency-review-fix FR-05（D-007@v2）：授权谓词单源 archiveEndAuthorized（micro/v3 同口径），
  // 经 needsUserQuestion('authorized-archive-end', { authorized }) 分岔；micro 授权句逐字保持，v3 授权态同免结束问询。
  const authorized = archiveEndAuthorized(st)
  if (!needsUserQuestion('authorized-archive-end', { authorized })) {
    if (st && st.mode === 'micro') {
      return '📦 已按用户授权直接归档（micro + user-instruction/autopilot）——无需结束问询，直接向用户汇报收口结果。'
    }
    return '📦 已按用户授权直接归档（autopilot / user-instruction 授权）——无需结束问询，直接向用户汇报收口结果。'
  }
  return '📦 归档断点：全部子步完成，即将归档——agent 用 AskUserQuestion 把收口结果（子步清单+评审结论+验证回执）与选项（结束/处理遗留问题）呈现给用户。'
}

/** start 详注行组（--input 可照抄形态 + 预段同意门提示）：兜底用法与帮助面共用的单一源。 */
function flowStartDetailLines() {
  return [
    '      --input 可照抄形态（引号内换行合法）：',
    '      sillyspec flow start --change <名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景',
    '',
    '      成功标准：',
    '      - <可验证标准>"',
    '      命名统一（所有变更类型 micro / 轻量 / 完整流程 / MASTER）：变更名由 AI 根据实际需求生成 <YYYY-MM-DD>-英文语义短语（kebab-case，如 2026-12-25-add-project-readme），流程类型由元数据表达不占名称；--auto-name 仅保留向后兼容（自动生成 <YYYY-MM-DD>-micro-<8位hex>），不再推荐',
    '      预段同意门被拦时（上个轻量变更被 route-hindsight 标记「疑似该走预段未走」）：确认需求已含决策加 --no-prestage；不清晰则先 run brainstorm --change <名>，完成后回来 flow start 收编（标记自动消费）',
  ];
}

export async function cmdFlow(args, cwd, specDir = null, opts = {}) {
  const sub = args[0] || ''
  const rest = args.slice(1)
  // 帮助旗标短路：先于平台 spec 根解析、agent 日志登记与任何立项/提示逻辑（零落盘、不 process.exit）
  if (isFlowHelpInvocation(sub, rest)) {
    for (const line of flowHelpLines(flowHelpTarget(sub, rest))) console.log(line);
    return { help: true };
  }
  // 全局 --json 透传（2026-10-06-flow-status-json）：index.js 顶层把 --json 从 filteredArgs
  // 剥进全局变量，flow 族此前在真实 CLI 入口下永远收不到该 flag（in-process 直调 cmdFlow 带
  // --json 才生效）——cmdFlowStart 的 json 信封成了死代码、status 无机器可读面。统一入口
  // 形状：第 4 参 opts.json 由 index.js 传入，与 args 内残余 --json（直调/测试路径）取或，
  // 两路同语义不分叉。
  const jsonGlobal = opts.json === true
  // 平台参数面（2026-09-25-thin-platform-args，平台侧三子代理核对驱动）：specBase 统一走
  // resolvePlatformSpecDir——显式 --spec-dir/--spec-root > .sillyspec-platform.json 指针（fail-closed，
  // 指针失效报错不静默回退本地防状态分裂）> 本地。此前 flow 族零平台支持：--spec-dir 是 ENOENT
  // 崩溃路径、指针不读、--spec-root 静默忽略——平台 thin 派发被完全挡住。
  const getFlag = (name) => {
    const i = rest.indexOf(name)
    return i !== -1 && i + 1 < rest.length ? rest[i + 1] : null
  }
  const hasFlag = (name) => rest.includes(name)
  // 可重复 flag 取值（2026-12-21-micro-spec-core：flow done --verify 可多次）——按出现序全量收集
  const getAllFlags = (name) => {
    const out = []
    for (let i = 0; i < rest.length - 1; i++) if (rest[i] === name) out.push(rest[i + 1])
    return out
  }
  // 未知 flag 提示（2026-11-29-flow-robustness）：cmdFlow 用 getFlag/hasFlag 取已知 flag，此前
  // 拼错 flag（如 --turboo）被静默忽略、按非预期形态执行。此处按已知 flag 并集打可见 warning——
  // 与 run/push 的 exit 2 有意区分（flow flag 形态多、随版本演进，漏登记会硬拦正常用法；
  // advisory 只提示不阻断，误报代价仅一行）。`--xxx=value` 取 '=' 前 flag 名比对。
  {
    const KNOWN_FLOW_FLAGS = new Set([
      '--change', '--input', '--title', '--thick', '--with-tasks', '--no-prestage', '--turbo',
      '--no-review', '--review', '--upgrade-thick', '--autopilot', '--user-confirmed', '--self-approved', '--doc-protocol', '--accept-risk-gap',
      '--reason', '--json', '--spec-root', '--spec-dir', '--runtime-root', '--accept-dirty-gap',
      '--accept-empty-face', '--accept-orphan-face', '--accept-unmapped', '--allow-batch-tick',
      '--freeze-dirty', '--refreeze', '--by', '--help', '-h',
      // 2026-11-29-flow-entry-table-acceptance：契约签收 + 验收三态 + 证据
      '--accept-contract-drift', '--acceptance', '--evidence',
      // 2026-12-21-micro-spec-core：ad-hoc 临时验证项（可多次；仅 flow done --verify 进入）
      '--verify',
      // 2026-12-21-micro-spec-core：micro 极简变更入口参数（健康）与自动命名
      '--micro', '--scope', '--approach', '--risk', '--check', '--authorized', '--auto-name',
      // 2026-12-25-intelligent-change-routing：路由留痕（智能选道）
      '--route-basis', '--route-by',
      // 2026-12-25-thin-managed-skip-apply：轻量受管子包他路集成收口留痕（轮次 cancelled + skip-apply.record.json）
      '--skip-apply',
      // 2026-12-30-init-and-spec-experience-p1-3：verify-drafts 批准前 v3 结构自动补齐
      '--fix',
      // 2026-12-30-micro-contract-and-hunk-noise：hunk 归属门 warn 档强制全量展开（默认聚合）
      '--hunk-verbose',
      // 2026-12-31-merge-leftover-fixes：补登记已在用法/消费面但遗漏的 3 个 flag（D-026 纠错 / 评审重新派发·取消）
      '--replace-verify', '--redispatch-review', '--cancel-review',
    ])
    const _unknownFlags = rest.filter((t) => typeof t === 'string' && t.startsWith('--') && !KNOWN_FLOW_FLAGS.has(t.split('=')[0]))
    if (_unknownFlags.length > 0) {
      console.warn(`⚠️ 未识别的 flow 参数（已忽略）：${[...new Set(_unknownFlags)].join('、')}——已知参数见 sillyspec flow --help`)
    }
  }
  let specBase
  try {
    const { resolvePlatformSpecDir } = await import('./progress.js')
    specBase = resolvePlatformSpecDir(cwd, specDir || getFlag('--spec-root'))
  } catch (e) {
    console.error(`❌ 平台 spec 根解析失败（fail-closed，不回退本地防状态分裂）：${(e && e.message) || e}`)
    console.error('   修复：重跑平台 scan 重建 .sillyspec-platform.json 指针，或显式传 --spec-dir <specRoot>')
    process.exit(2)
  }
  // --runtime-root 透传（start/done 内部 resolveRuntimeRoot 优先取 platformOpts.runtimeRoot）
  const runtimeRootOpt = getFlag('--runtime-root') || null
  // 变更名白名单（平台核对实证：穿越名 ../evil 实测逃逸、default/quick-<hex> 形态崩溃）——
  // 词字符/点/横线/连字符/中文，拒路径分隔符与点穿越；default 与 quick-<8hex> 是进度库辅助键
  // 非实体变更，flow 层直接拒收
  const validateChangeName = (name, exitCode = 2) => {
    const bad = !name || name === 'default' || /^quick-[0-9a-f]{8}$/.test(name)
      || !/^[\w.\-一-鿿]{1,120}$/.test(name) || name.includes('..') || /[\/]/.test(name)
    if (bad) {
      console.error(`❌ 非法变更名「${name}」——flow 族要求：词字符/点/横线/中文，无路径分隔符与 ..，非 default/quick-<hex> 辅助键（平台键 <日期>-<slug>-<hex6> 天然合法）`)
      process.exit(exitCode)
    }
  }
  // ── agent 会话日志登记 + 上报（2026-09-29-flow-agent-log-report，对齐 run 族）──
  // runCommand 入口统一调 recordAgentLogInvocation（run/command.js 同款）——run 族全量覆盖；
  // flow 走本独立入口此前从未接入，轻量变更的本地会话路径不上报平台（平台只见 CLI 阶段信息，
  // 看不到 agent 实际执行日志）。各子命令 change 解析后 best-effort 调用：探测 agent 环境
  // （Claude Code / Codex / ZCode transcript / SILLYSPEC_AGENT_LOG 覆盖）登记
  // <runtimeRoot>/agent-session-log.json 并 REST 上报（POST /api/agent-logs，own 打标/推送
  // 收敛/互斥语义复用同实现）。context.changeKey=flow change 名（flow 无 quick 会话概念，
  // quickId 恒空）；hubSessionId 走 env SILLYHUB_SESSION_ID（daemon 注入通道，与 run 同源）。
  // 推送上限 5s（PUSH_TIMEOUT_MS）、失败静默留底——best-effort，绝不阻断协议面。
  const reportAgentLog = async (changeKey, subName) => {
    try {
      const { recordAgentLogInvocation } = await import('./agent-session-log.js')
      const hubSessionIdEnv = typeof process.env.SILLYHUB_SESSION_ID === 'string' ? process.env.SILLYHUB_SESSION_ID.trim() : ''
      await recordAgentLogInvocation({
        cwd,
        platformOpts: runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {},
        specBase,
        context: { hubSessionId: hubSessionIdEnv || null, changeKey: changeKey || null, quickId: null },
        // 只记 flag 名不记值（对齐 run 口径：--input 等 flag 值是 agent 工作文本，不进产物）
        command: [subName, ...rest.filter(t => typeof t === 'string' && t.startsWith('--'))].join(' '),
      })
    } catch { /* best-effort：登记失败不影响 flow 协议面 */ }
  }
  if (sub === 'start') {
    const isMicro = hasFlag('--micro')
    const autoName = hasFlag('--auto-name')
    let change = getFlag('--change')
    if (!change) {
      if (isMicro) {
        if (!autoName) {
          const today = new Date().toISOString().slice(0, 10)
          console.error(`❌ flow start --micro 未传 --change——请根据实际需求生成语义化变更名 <YYYY-MM-DD>-英文语义短语（kebab-case，如 ${today}-add-project-readme）后用 --change 传入`)
          process.exit(2)
        }
        change = `${new Date().toISOString().slice(0, 10)}-micro-${randomUUID().replace(/-/g, '').slice(0, 8)}`
        console.log(`🏷️ --auto-name 自动命名：${change}`)
      } else {
        change = `${new Date().toISOString().slice(0, 10)}-flow-${Math.random().toString(16).slice(2, 6)}`
      }
    }
    validateChangeName(change)
    // 变更名日期前缀门禁（对齐 run/command.js 净新建门与 change-rename 门，brainstorm step6
    // 规则 CLI 化）：轻量道此前无此门，roadmap-copy-purge 实证无前缀名被照单物化入档，打乱
    // 归档字典序时间线。只拦净新建（changes/<名> 与 changes/archive/<名> 均不存在）；恢复/
    // 头脑风暴收编/平台 writer 预建空目录均目录在场不追诉（旧无前缀存量照常可续跑）。
    if (!existsSync(join(specBase, 'changes', change)) && !existsSync(join(specBase, 'changes', 'archive', change))) {
      try {
        assertDatedChangeName(change)
      } catch (e) {
        console.error(`❌ ${e.message}`)
        // 可照抄实例（2026-10-05-input-teach-copyable）：引号内换行合法，行级 trim 容忍缩进
        console.error('   重试（--input 引号内换行合法，可照抄）：')
        console.error('   sillyspec flow start --change <YYYY-MM-DD-简短描述> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）；随后动机与背景')
        console.error('')
        console.error('   成功标准：')
        console.error('   - <可验证标准>"')
        process.exit(2) // 用法错（净新建变更名缺日期前缀/格式非法）→ exit 2
      }
    }
    await reportAgentLog(change, sub)
    return cmdFlowStart({
      change,
      input: getFlag('--input') || undefined,
      title: getFlag('--title') || null,
      thick: hasFlag('--thick'),
      withTasks: hasFlag('--with-tasks'),
      reviewForce: hasFlag('--review') ? true : hasFlag('--no-review') ? false : null,
      autopilot: hasFlag('--autopilot'),
      prestageAck: hasFlag('--no-prestage'),
      turbo: hasFlag('--turbo'),
      docProtocol: getFlag('--doc-protocol'),
      // 2026-12-21-micro-spec-core：micro 极简变更入口参数
      micro: isMicro,
      scope: getFlag('--scope'),
      approach: getFlag('--approach'),
      risk: getFlag('--risk'),
      checks: getAllFlags('--check'),
      verifyCmds: getAllFlags('--verify'),
      // D-026@v1 官方验证纠错：整体替换 ad-hoc 验证项（named 强制检查不可删）
      replaceVerify: hasFlag('--replace-verify'),
      authorized: getFlag('--authorized'),
      // 2026-12-25-intelligent-change-routing：路由依据与来源（auto|user）
      routeBasis: getFlag('--route-basis'),
      routeBy: getFlag('--route-by'),
      // 2026-11-30-runtime-root-passthrough：start 曾丢弃 --runtime-root，ledger 落 specBase 而
      // done/verify-drafts 从 X 读 → 校验降级。全链同源透传。
      runtimeRootOpt,
      cwd, specBase,
      json: hasFlag('--json') || jsonGlobal,
    })
  }
  if (sub === 'approve') {
    const change = getFlag('--change')
    if (!change) { console.error('❌ flow approve 需 --change <名>'); process.exit(2) }
    validateChangeName(change)
    // attest 通道（2026-10-12-approve-channel-attest）：互斥二选一，无 flag=unattested（留痕+警示）
    const userConfirmed = hasFlag('--user-confirmed')
    const selfApproved = hasFlag('--self-approved')
    if (getFlag('--authorized')) {
      console.error('❌ flow approve 不接受 --authorized（--authorized 仅用于 flow start 的用户原话记录）；请使用 --user-confirmed / --self-approved')
      process.exit(2)
    }
    if (userConfirmed && selfApproved) {
      console.error('❌ --user-confirmed 与 --self-approved 互斥（一次只能声明一个 attest 通道）')
      process.exit(2)
    }
    await reportAgentLog(change, sub)
    return cmdFlowApprove({ change, cwd, specBase, by: getFlag('--by') || null, channelFlag: userConfirmed ? 'user-confirmed' : (selfApproved ? 'self-approved' : null), runtimeRootOpt })
  }
  if (sub === 'reject') {
    const change = getFlag('--change')
    if (!change) { console.error('❌ flow reject 需 --change <名>'); process.exit(2) }
    validateChangeName(change)
    await reportAgentLog(change, sub)
    return cmdFlowReject({ change, cwd, specBase, reason: getFlag('--reason') })
  }
  if (sub === 'verify-drafts') {
    // spec 面起草自查只读面（2026-10-23-flow-verify-drafts）：与批准门同判定同源——起草完先
    // 自查、通过再请批准，用户被拒往返消灭在 agent 侧；零写盘零状态副作用。
    const change = getFlag('--change')
    if (!change) { console.error('❌ flow verify-drafts 需 --change <名>'); process.exit(2) }
    validateChangeName(change)
    await reportAgentLog(change, sub)
    return cmdFlowVerifyDrafts({ change, cwd, specBase, runtimeRootOpt, json: jsonGlobal || hasFlag('--json'), fix: hasFlag('--fix') })
  }
  if (sub === 'diff') {
    // 只读查询面（2026-10-13-flow-diff-cmd）：change 粒度文件统计双态口——与 status 同级自愿面
    const change = getFlag('--change')
    if (!change) { console.error('❌ flow diff 需 --change <名>'); process.exit(2) }
    validateChangeName(change)
    await reportAgentLog(change, sub)
    await cmdFlowDiff({ change, cwd, specBase, json: jsonGlobal || hasFlag('--json') })
    return
  }
  if (sub === 'status') {
    // 三断点配套（2026-09-25-flow-checkpoints）：随时可查当前变更阶段/槽位/子步进度
    const change = getFlag('--change')
    if (!change) { console.error('❌ flow status 需 --change <名>'); process.exit(2) }
    validateChangeName(change)
    await reportAgentLog(change, sub)
    const changeDir = join(specBase, 'changes', change)
    const st = readFlowState(changeDir)
    // --json（2026-10-06-flow-status-json）：机器可读单对象输出——事实与人类渲染同源同判定，
    // 退出码同点（missing=1，其余=0），程序化消费方不再 fragile 文本匹配。
    // 入口双路：jsonGlobal 来自 index.js 全局透传（真实 CLI），hasFlag 覆盖直调/测试路径
    const json = jsonGlobal || hasFlag('--json')
    if (!st) {
      // 归档检测：归档后目录搬至 changes/archive/<日期>-<名>（原目录不存在）——查 archive 目录
      const archiveDir = join(specBase, 'changes', 'archive')
      let isArchived = false
      try {
        if (existsSync(archiveDir)) isArchived = readdirSync(archiveDir).some((e) => e === change) // 精确匹配（fr-governance-sweep：归档目录名恒等 change 名，includes 子串会把 flow-check 误命中 flow-checkpoints）
      } catch { /* best-effort */ }
      // 前置形态先归一（archived/dir-no-state/missing）——--json 与人类渲染共用同一判定，防两路径各算各的漂移
      const form = isArchived ? 'archived' : (existsSync(changeDir) ? 'dir-no-state' : 'missing')
      if (json) {
        // CliResult 超集（2026-12-24-agent-blackbox-contract task-02 / D-016@v1）：旧 status 枚举原位保留，
        // CliResult 的 status 以 result_status 给出（同键冲突不可两全，旧消费方优先）；下一步与恢复命令现算
        const act = (description, command, requires_user = false) => ({ description, command, requires_user: requires_user })
        const cli = form === 'archived'
          ? { result_status: 'ok', stage: null, reason_code: null, next_actions: [act('查看全局下一步', 'sillyspec next')], resume_command: 'sillyspec next', required_reads: [], requires_user: false }
          : form === 'dir-no-state'
            ? { result_status: 'ok', stage: null, reason_code: null, next_actions: [act('查看该变更下一步', `sillyspec next --change ${change}`)], resume_command: `sillyspec next --change ${change}`, required_reads: [], requires_user: false }
            : { result_status: 'blocked', stage: null, reason_code: 'change_missing', next_actions: [act('列出变更核对拼写/日期前缀', 'sillyspec status'), act('查看全局下一步', 'sillyspec next')], resume_command: 'sillyspec status', required_reads: [], requires_user: false }
        console.log(JSON.stringify({ change, status: form, ...cli }))
      }
      else if (form === 'archived') console.log(`📦 ${change}：已归档`)
      else if (form === 'dir-no-state') console.log(`📁 ${change}：变更目录在场但无 flow-state（可能头脑风暴预段产物，尚未进入轻量变更）`)
      else console.log(`❓ ${change}：变更不存在`)
      // exit 1（2026-10-05-flow-tail-polish）：查询目标缺失=运行错——exit 0 时脚本无法区分
      // 「存在但无进度」与「不存在」；在场两形态（已归档/目录在场）仍走上方形态路径 exit 0。
      // --json 与人类路径同点退出（分叉会让脚本消费方无法复用退出码判定）
      if (form === 'missing') process.exit(1)
      return
    }
    const subDone = SUBSTEPS.filter((k) => st.substeps?.[k] === 'done')
    const subLeft = SUBSTEPS.filter((k) => st.substeps?.[k] !== 'done')
    // P0-2 FR-01：统一只读有效性判定（与 sillyspec next / flow done 前置门同源，零写盘）。
    // 分列「历史批准（下方 spec 批准行）/ 当前有效性 / 变化原因 / 下一操作」。
    let validity = null
    let validityLines = []
    try {
      const { evaluateSpecValidity, renderValidityLines } = await import('./flow-validity.js')
      const rrStatusV = resolveRuntimeRoot(runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {}, specBase)
      let _dqV = []
      try { _dqV = JSON.parse(readFileSync(runtimeStatePath(rrStatusV, `draft-ledger-${change}.json`), 'utf8'))?.anchor?.designQuestions?.sections || [] } catch { /* 无 ledger */ }
      validity = evaluateSpecValidity({ changeDir, change, st, cwd, designQuestions: _dqV })
      if (validity && !validity.legacy) {
        const rv = renderValidityLines(validity)
        validityLines = [rv.currentLine, ...rv.reasonLines]
      }
    } catch { validity = null }
    // 变更标题（2026-10-06-flow-status-title）：flow start/--title 写入进度库，status 只读回显
    // （getChangeTitle 前置判 DB 在场——只读查询不建库；读取失败按无标题渲染，输出与现状一致）
    let changeTitle = null
    try {
      const { ProgressManager } = await import('./progress.js')
      changeTitle = new ProgressManager({ specDir: specBase }).getChangeTitle(cwd, change)
    } catch { /* 标题 best-effort */ }
    // 槽位快检
    let designFilled = false, frFilled = false, bindingsFilled = 0, bindingsTotal = 0
    try {
      const dText = readFileSync(join(changeDir, 'design.md'), 'utf8')
      // 双格式判定单一源（2026-10-19-approve-gate-tick-nudge FR-03 上移 flow-review.js；
      // 判据与原内联逻辑逐字一致——status/tick 同源，行为零变化）
      const { designSectionsFilled } = await import('./flow-review.js')
      designFilled = designSectionsFilled(dText, { st })
    } catch { /* 无 design */ }
    try {
      const rText = readFileSync(join(changeDir, 'requirements.md'), 'utf8')
      frFilled = /### FR-\d+:/.test(rText.replace(/<!--[\s\S]*?-->/g, ''))
      if (/<!--AGENT:测试绑定FR-\d+/.test(rText)) {
        bindingsTotal = (rText.match(/<!--AGENT:测试绑定FR-\d+/g) || []).length
        bindingsFilled = (rText.match(/<!--AGENT:测试绑定FR-\d+[^\n]*-->\n\S/g) || []).length
      } else {
        // v2 纯文本行：`FR-NN: 内容`（（待填=未答）
        const _rows = [...rText.matchAll(/^(FR-\d{2}):\s*(.*)$/gm)]
        bindingsTotal = _rows.length
        bindingsFilled = _rows.filter((m) => m[2].trim() && !m[2].trim().startsWith('（待填')).length
      }
    } catch { /* 无 requirements */ }
    // 阶段推断（2026-10-19-thin-order-canon：相位看批准——docs 齐但未批准仍停 ① spec 待批准，
    // 防 status 中途查询面诱导「先执行后卡点」；autopilot 是用户显式豁免、进执行段带标注）
    const specApproved = st.spec_approved === true
    const autopilotOn = st.autopilot === true
    // 漂移态相位降回 ① spec（批准已失效——与当前有效性判定同源，防 phase 仍显示「② 执行（已批准）」误信号）
    const _stForPhase = (validity && validity.current && validity.current.state === 'drifted') ? { ...st, spec_approved: false } : st
    // 相位推断单源（2026-12-24-agent-blackbox-contract task-02）：自内联计算提取为 flow-state.js
    // resolveFlowPhase——flow status 与 next.js detectNextStep 同一状态同一判定；label 与原内联串逐字一致
    const phaseInfo = resolveFlowPhase(_stForPhase, { designFilled, frFilled, bindingsFilled, bindingsTotal, subDone })
    const phase = phaseInfo.label
    // 2026-12-25-agent-efficiency-review-fix FR-04：执行/归档相位给执行相规则指针（横幅首进不再含；跨会话恢复由此找回）
    const phaseRulePointer = (phase.startsWith('②') || phase.startsWith('③'))
      ? [`   📋 执行相规则（断点②/交付纪律/验收门预告/评审定档/冻结面）：flow approve 输出或首次 flow done 入口按相位渲染；跨会话恢复可重看本面`]
      : []
    // 2026-12-25-agent-efficiency-review-fix FR-05：归档相授权态提示（needsApproval 是 spec 相批准信号，不动）
    if (phase.startsWith('③') && archiveEndAuthorized(st)) phaseRulePointer.push(st.mode === 'micro' && !st.escalated_from_micro ? '   📦 Micro 免审批直接执行：归档后无需结束问询，直接汇报收口结果' : '   📦 已授权（autopilot / user-instruction）：归档后无需结束问询，直接汇报收口结果')
    // 任务心跳（2026-09-29-flow-task-heartbeat + d007-incontext 纠偏）：②执行阶段把「下一个任务」
    // 交给机器指——当场重读 tasks.md（唯一进度源）取第一个未勾行 + 进度。进度推进本身零 CLI
    // （做一件→勾一格→继续下一条，D-007 中间零协议必需交互）；本面是自愿查看/恢复面——用户
    // 问进度、断点续跑时一次调用拿到指针。全勾改指 flow done；勾选证据口径不变（哨兵逐 task）。
    let heartbeat = null
    try {
      if (phase.startsWith('②')) {
        const t = readFileSync(join(changeDir, 'tasks.md'), 'utf8')
        const c = (t.match(/^- \[x\]/gm) || []).length
        const tot = (t.match(/^- \[( |x)\]/gm) || []).length
        const next = t.split(/\r?\n/).find((l) => /^- \[ \] (task-\d+):/.test(l))
        if (tot > 0 && next) {
          const m = next.match(/^- \[ \] (task-\d+):\s*(.*)$/)
          heartbeat = [
            `   ⏭️ 下一任务：${m[1]} ${String(m[2] || '').slice(0, 60)}`,
            `   ✅ 进度：${c}/${tot}——边干边勾：做一件 → 勾一格（- [ ] → - [x]）→ 继续下一条（tasks.md 是进度源，勿攒一把勾；收口哨兵逐 task 核证据）。本面为自愿查看/恢复面——中间零协议必需交互（D-007）`,
          ]
        } else if (tot > 0 && c >= tot) {
          // 全勾判定用 c>=tot 而非「找不到未勾 task-NN 行」——行形态漂移（未勾行缺 task-NN
          // 前缀）时宁可静默不出心跳，不误刷「任务全勾」催 flow done（评审 P3）
          heartbeat = [`   ✅ 任务全勾（${c}/${tot}）——跑 flow done 收口（哨兵逐 task 核对提交 token/review.json 证据）`]
        }
      }
    } catch { /* 心跳 fail-soft */ }
    // 任务勾选预计算（--json 与人类渲染共用同源；正则与原内联 IIFE 逐字一致；hasTasks 保住
    // 「缺 tasks.md 时不渲染该行」的现状——人类输出不得因本变更变形）
    let tasksChecked = 0, tasksTotal = 0, hasTasks = false
    try {
      const t = readFileSync(join(changeDir, 'tasks.md'), 'utf8')
      hasTasks = true
      tasksChecked = (t.match(/^- \[x\]/gm) || []).length
      tasksTotal = (t.match(/^- \[( |x)\]/gm) || []).length
    } catch { /* 无 tasks.md */ }
    // 验收清单块（2026-11-29-flow-entry-table-acceptance D-010@v1 FR-11）：新代别未记录时渲染
    // 清单作首轮带 flag 前的预呈现面——status 只读零写盘（不写 acceptance_rendered_at，审计面
    // 只有预检拦截留痕）；已记录显示记录态（mode/by/at/evidence）；存量代别与 adopted 不渲染。
    let acceptanceLines = []
    try {
      const { acceptanceRequired: arFn } = await import('./flow-preflight.js')
      const { parseEntryTable: peFn, isEntryTableGeneration: ieFn } = await import('./entry-table.js')
      // 2026-11-30-runtime-root-passthrough：status 与 start/done 同源读 ledger 落点
      const rrStatus = resolveRuntimeRoot(runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {}, specBase)
      let anchorStatus = null
      try { anchorStatus = JSON.parse(readFileSync(runtimeStatePath(rrStatus, `draft-ledger-${change}.json`), 'utf8'))?.anchor } catch { /* 无 ledger→存量 */ }
      const designExistsStatus = existsSync(join(changeDir, 'design.md'))
      if (st.acceptance) {
        const a = st.acceptance
        let _accSuffix = ''
        const _accApp = validity && validity.dependencies ? validity.dependencies.acceptance : null
        if (_accApp && _accApp.state === 'stale') {
          _accSuffix = `；⚠️ 当前不适用（${(_accApp.reasons || []).map((r) => r.detail).join('；')}）`
        } else if (_accApp && _accApp.state === 'applicable') {
          _accSuffix = '；当前适用'
        }
        acceptanceLines.push(`   验收：✅ 已记录（mode=${a.mode}${a.evidence ? `，evidence=${a.evidence}` : ''}，by=${a.by || '?'}，at=${a.at || '?'})${_accSuffix}`)
      } else if (ieFn(anchorStatus) && st.adopted_from !== 'brainstorm') {
        const needNow = arFn({ st, anchor: anchorStatus, turbo: false, designExists: designExistsStatus })
        if (needNow) {
          const dTextStatus = readFileSync(join(changeDir, 'design.md'), 'utf8')
          const { applicable, rows } = peFn(dTextStatus)
          acceptanceLines.push(`   验收：⬜ 未记录（收口时渲染清单并拦——先用本命令预呈现清单，与断点②收口确认合并为同一次 AskUserQuestion，不连续问两次）`)
          if (!applicable && rows.length === 0) {
            const n = Array.isArray(anchorStatus?.criteria) ? anchorStatus.criteria.length : 0
            acceptanceLines.push(`     ☐ 入口表全豁免，验收面=成功标准 ${n} 条`)
          } else {
            for (const r of rows) acceptanceLines.push(`     ☐ ${r.entry} → ${r.behavior}${r.certainty === '低' ? `（低确定性·依据：${r.basis || '未填'}）` : ''}`)
          }
        }
      }
    } catch { /* 验收块 fail-safe 静默——status 是查询面不拦 */ }
    const _verifyPlan = Array.isArray(st.micro_anchor?.checks) ? st.micro_anchor.checks : []
    const _verifyPlanLines = st.mode === 'micro'
      ? [
          `   预计验证项（正式验证由 flow done 执行；开发期不要预跑同款命令）：`,
          ...(_verifyPlan.length > 0
            ? _verifyPlan.map((c) => c?.source === 'named'
              ? `     · --check ${c.name}${c.command ? ` → ${c.command}` : '（未解析到命令——核对 local.yaml checks）'}`
              : `     · --verify "${c?.command || ''}"`)
            : [`     · （未声明 --verify/--check；flow done 时必须提供验证命令）`]),
        ]
      : []
    // P0-4：最近一次验证归属摘要（只读 attribution.json，不重跑验证）
    let latestAttribution = null
    try {
      const { readLatestAttribution } = await import('./run/verify-attribution.js')
      const rrAttr = resolveRuntimeRoot(runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {}, specBase)
      latestAttribution = readLatestAttribution({ runtimeRoot: rrAttr, changeName: change })
    } catch { latestAttribution = null }
    if (json) {
      // CliResult 超集（2026-12-24-agent-blackbox-contract task-02 / D-016@v1）：旧字段原位（status:'active' 枚举不变），
      // CliResult 的 status 以 result_status 给出；next_actions / resume_command 经 resolveRecovery 按当前状态现算
      // （与 `sillyspec next` 同源，不在此硬编码恢复命令——D-001@v1）；查询成功退出码仍 0。
      let recovery = null
      try {
        const { resolveRecovery } = await import('./cli-result.js')
        recovery = await resolveRecovery({ changeName: change, stage: st.mode === 'micro' ? 'micro' : 'flow', reasonCode: null, command: 'flow status', cwd })
      } catch { /* 恢复现算失败不阻塞查询面：字段回落空值 */ }
      const docsFilled = designFilled && frFilled && bindingsFilled >= bindingsTotal && bindingsTotal > 0
      const needsApproval = (phaseInfo.key === 'spec' && docsFilled && !specApproved && !autopilotOn)
        || Boolean(validity && validity.current && validity.current.state === 'drifted')
      // P1-2 FR-04：待评审派发机读契约（宿主派发/续跑依据；无等待评审 → null）
      const _prDisp = st.review_dispatch && st.review_dispatch.id ? st.review_dispatch : null
      const _prDone = st.substeps?.review === 'done' || Boolean(st.review_binding)
      const _prJson = existsSync(join(changeDir, 'review.json'))
      const _prActive = Boolean(_prDisp && (_prDisp.state || 'active') === 'active' && !_prDone && !_prJson)
      const _prExpMs = _prDisp && _prDisp.expires_at ? Date.parse(_prDisp.expires_at) : NaN
      const pendingReview = _prActive ? {
        active: true,
        dispatchId: _prDisp.id,
        materialKey: _prDisp.material_key || null,
        designSha256: _prDisp.design_sha256 || null,
        patchFingerprint: _prDisp.patch_fingerprint || null,
        requirementsSha256: _prDisp.requirements_sha256 || null,
        issuedAt: _prDisp.issued_at || null,
        expiresAt: _prDisp.expires_at || null,
        expired: Number.isFinite(_prExpMs) ? _prExpMs <= Date.now() : false,
        generation: _prDisp.generation ?? 0,
        taskbookPath: join(changeDir, 'review-taskbook.md'),
      } : null
      // 2026-12-29-minimum-sufficient-routing task-05（FR-06 / D-009@v1）：选道投影字段源
      const _statusRouting = st.routing && typeof st.routing === 'object'
        ? {
            decided_by: st.routing.decided_by ?? null,
            selected: st.routing.selected ?? null,
            basis: st.routing.basis ?? null,
          }
        : null
      const _statusEscalations = Array.isArray(st.risk_recheck?.escalate_reasons)
        ? st.risk_recheck.escalate_reasons.map(String)
        : []
      console.log(JSON.stringify({
        change, status: 'active', phase, title: changeTitle,
        // 2026-12-29-minimum-sufficient-routing task-05（FR-06 / D-009@v1）：选道投影（只增不删；
        // 无 routing 块 / 非 micro fail-soft：routing=null / mode=null / escalate_reasons=[]）
        routing: _statusRouting,
        mode: typeof st.mode === 'string' ? st.mode : null,
        escalate_reasons: _statusEscalations,
        verify_plan: _verifyPlan.map((c) => ({ name: c?.name || null, source: c?.source || null, command: c?.command || null })),
        designFilled, frFilled, bindingsFilled, bindingsTotal,
        tasksChecked, tasksTotal,
        substeps: subDone, substepsTotal: SUBSTEPS.length,
        specApproved, specApprovedChannel: specApproved ? approveChannelOf(st) : null,
        approval_required: !(st.mode === 'micro' && !st.escalated_from_micro),
        pendingReview,
        ...(validity ? {
          specCurrentlyValid: validity.current.valid,
          specValidity: {
            protocol: validity.protocol,
            approval: validity.approval,
            current: validity.current,
            drift: validity.drift,
            dependencies: validity.dependencies,
            nextAction: validity.nextAction,
            legacy: validity.legacy,
          },
        } : {}),
        ...(st.legacy_fallback ? { legacyFallback: true } : {}),
        // 最近一次验证失败摘要（2026-12-30-verify-failure-diagnosis）：只读 flow-state，不重跑验证
        ...(st.verify_failure && typeof st.verify_failure === 'object' ? { verify_failure: st.verify_failure } : {}),
        // P0-4：最近一次验证归属摘要（只读 verify-runs 最近 attribution.json）
        ...(latestAttribution && latestAttribution.attribution ? {
          verify_attribution: {
            verdict: latestAttribution.attribution.verdict || null,
            allowed: latestAttribution.attribution.allowed === true,
            reason: latestAttribution.attribution.reason || null,
            path: latestAttribution.path || null,
          },
        } : {}),
        result_status: 'ok',
        stage: st.mode === 'micro' ? 'micro' : 'flow',
        reason_code: null,
        next_actions: recovery?.next_actions || [],
        resume_command: recovery?.resume_command || null,
        required_reads: recovery?.required_reads || [],
        requires_user: needsApproval,
      }))
      return
    }
    console.log([
      `📋 ${change}`,
      ...(changeTitle ? [`   标题：${changeTitle}`] : []),
      `   阶段：${phase}`,
      ...(st.mode === 'micro' && !st.escalated_from_micro
        ? ['   spec 批准：✅ Micro 免规格审批（无需 flow approve）']
        : [`   spec 批准：${specApproved ? '✅ 已批准' : autopilotOn ? '🔑 autopilot 豁免（用户显式授权）' : '⬜ 未批准（动码前先过断点①：用 AskUserQuestion 呈请批准）'}`]),
      ...validityLines,
      `   design 槽：${designFilled ? '✅ 已填' : '⬜ 未填'}｜FR 区：${frFilled ? '✅ 已填' : '⬜ 未填'}｜绑定槽：${bindingsFilled}/${bindingsTotal}`,
      hasTasks ? `   任务勾选：${tasksChecked}/${tasksTotal}` : null,
      ...(heartbeat || []),
      ..._verifyPlanLines,
      ...phaseRulePointer,
      ...(latestAttribution && latestAttribution.attribution ? [
        `   🔎 最近验证归属：${latestAttribution.attribution.verdict || '?'}（${latestAttribution.attribution.allowed === true ? '允许放行并留痕' : '阻断收口'}）${latestAttribution.attribution.reason ? ` — ${String(latestAttribution.attribution.reason).slice(0, 160)}` : ''}`,
        `      归属证据：${latestAttribution.path}`,
      ] : []),
      ...(st.verify_failure && typeof st.verify_failure === 'object' ? [
        `   🧪 最近验证失败：${st.verify_failure.summary || '（无摘要）'}`,
        ...(st.verify_failure.result_path
          ? [`      证据：${st.verify_failure.result_path}${st.verify_failure.run_id ? `（run ${st.verify_failure.run_id}${st.verify_failure.at ? `，${st.verify_failure.at}` : ''}）` : ''}${existsSync(st.verify_failure.result_path) ? '' : '（⚠️ 证据文件已清理/不可读——摘要来自 flow-state）'}`]
          : []),
        `      修复后重跑：sillyspec flow done --change ${change}（本查询只读，不重跑验证）`,
      ] : []),
      `   子步：${subDone.length}/${SUBSTEPS.length}${subDone.length > 0 ? `（${subDone.join('、')}）` : ''}`,
      subLeft.length > 0 ? `   待办：${subLeft.join('、')}` : '',
      ...acceptanceLines,
      st.legacy_fallback ? `   ⚠️ 已升厚（legacy_fallback）——剩余流程走 run <stage>` : '',
    ].filter(Boolean).join('\n'))
    return
  }
  if (sub === 'done') {
    const change = getFlag('--change')
    if (!change) { console.error('❌ flow done 需 --change <名>'); process.exit(2) }
    validateChangeName(change)
    await reportAgentLog(change, sub)
    // --refreeze（2026-09-25-sentinel-evidence-freeze ⑤）：重置 patch 子步标记强制下次重冻结
    // （冻结面归属有误时的人工逃生口——提交面已不过 foreign 切分，dirty 面排除有警告指引到此）
    if (hasFlag('--refreeze')) {
      const cd = join(specBase, 'changes', change)
      const stRf = readFlowState(cd)
      if (stRf) {
        writeFlowState(cd, { substeps: { patch: null, ...(stRf.doc_protocol === 'v3' ? { 'risk-recheck': null } : {}) }, review_binding: null, review_dispatch: null })
        console.log('🔄 --refreeze：patch 子步标记已重置，本次 done 将重新冻结（change.patch 按 baseline..HEAD 最新面重建）')
      }
    }
        // --acceptance 三态 + --evidence（2026-11-29-flow-entry-table-acceptance D-001@v1/D-010@v1）：
        // 验收记录先校验后写盘面在 cmdFlowDone 内（agent 模式 evidence 空 exit 2 不写盘）。
        const acceptanceRaw = getFlag('--acceptance')
        const acceptance = acceptanceRaw != null && ['self', 'agent', 'skip'].includes(acceptanceRaw)
          ? acceptanceRaw
          : (acceptanceRaw != null ? acceptanceRaw : null) // 非法值交 cmdFlowDone 校验面报错
        return cmdFlowDone({ change, cwd, specBase, runtimeRootOpt, freezeDirty: hasFlag('--freeze-dirty'), acceptDirtyGap: hasFlag('--accept-dirty-gap'), acceptOrphanFace: hasFlag('--accept-orphan-face'), allowBatchTick: hasFlag('--allow-batch-tick'), acceptUnmapped: hasFlag('--accept-unmapped'), acceptEmptyFace: hasFlag('--accept-empty-face'), acceptContractDrift: hasFlag('--accept-contract-drift'), acceptance, evidence: getFlag('--evidence'), acceptRiskGap: getFlag('--accept-risk-gap'), skipApply: hasFlag('--skip-apply'), redispatchReview: hasFlag('--redispatch-review'), cancelReview: hasFlag('--cancel-review'), verifyCmds: getAllFlags('--verify'), namedChecks: getAllFlags('--check'), scopeSupplement: getFlag('--scope'), json: jsonGlobal || hasFlag('--json') })
  }
  if (sub === 'amend-draft') {
    // 机器稿唯一留痕修改通道（R7 切片三 / FR-08）：重锚哈希 + ledger amendment 审计；
    // 首版原文 body 永存（切片四 editRatio 基准）。
    const change = getFlag('--change')
    if (!change) { console.error('❌ flow amend-draft 需 --change <名>'); process.exit(2) }
    // 变更名白名单与 start/status/done 同门（评审 P1 修复：amend-draft 此前无校验，未检字符串
    // 会经 reportAgentLog 的 context.change_key 进产物与平台上报——与「白名单名无注入面」的设计声明对齐）
    validateChangeName(change)
    await reportAgentLog(change, sub)
    const changeDir = join(specBase, 'changes', change)
    // 2026-11-30-runtime-root-passthrough：amend-draft 与 start/done 同源
    const runtimeRoot = resolveRuntimeRoot(runtimeRootOpt ? { runtimeRoot: runtimeRootOpt } : {}, specBase)
    const { amendFlowDraft } = await import('./flow-draft.js')
    const r = amendFlowDraft({ changeDir, change, runtimeRoot })
    if (r.reanchored.length === 0) {
      console.error('（无可重锚机器稿——draft ledger 不在案或稿件无标记段）')
      process.exit(1)
    }
    // 切片四：editRatio 路由信号（D-005 advisory 定案——测绿可轻量档过；超阈提示+route_hint 落档）
    const cfg = readFlowConfig(specBase, cwd)
    // 路由信号取段级最大改写比（任一段过半=该段决策未被输入覆盖——聚合比会被未改段稀释）；
    // 段级明细 sectionRatios 已随 amendment 入 ledger，遥测可见。
    const maxRatio = Math.max(0, ...Object.values(r.sectionRatios || {}))
    if (maxRatio > cfg.editRatioThreshold) {
      writeFlowState(changeDir, { route_hint: 'thick', edit_ratio: maxRatio })
      console.warn(`⚠️ route_hint: thick——机器稿段级最大改写比例 ${maxRatio}（阈值 ${cfg.editRatioThreshold}）：决策覆盖度低，该走厚档（advisory：测绿可轻量档过，不强制；flow done 将醒目提示+遥测记账）`)
    } else {
      writeFlowState(changeDir, { edit_ratio: maxRatio })
    }
    console.log(`✅ flow amend-draft 留痕重锚：${r.reanchored.join('、')}——ledger amendment 审计在案；editRatio=${maxRatio}（段级最大；基准=首版原文，AGENT 槽不计入）`)
    return r
  }
  console.error('用法: sillyspec flow start --change <名> --input "<一句 10-30 字中文概括（首行即变更标题，建议 10-30 字、~20 字；过长自动提炼，过短不阻断）＋动机与背景详述＋独立一行『成功标准：』＋每行一条『- 可验证标准』>" [--thick|--with-tasks] [--no-prestage（hindsight 标记在场时声明需求已含决策，留痕放行）] | sillyspec flow done --change <名> | sillyspec flow status --change <名> [--json] | sillyspec flow verify-drafts --change <名> [--json] [--fix]（spec 面只读自查，通过再请批准；--fix 批准前自动补齐 v3 缺失结构） | sillyspec flow diff --change <名> [--json]（只读文件统计）')
  for (const line of flowStartDetailLines()) console.error(line)
  process.exit(2)
}

export default { cmdFlow, cmdFlowStart, cmdFlowDone, readFlowState, writeFlowState, readFlowConfig }
