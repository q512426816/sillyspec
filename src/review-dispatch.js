/**
 * review-dispatch — tier=independent 独立审查的平台派发核心（2026-09-10-review-dispatch task-03 / FR-01~04 / D-001~003@1）
 *
 * 定位：纯逻辑核心 + 注入式编排。MCP 调用全部经注入的 client（SillyHubMcpClient 实例，
 * probe 同款依赖注入风格——本模块不 import client.js，测试零网络）；probe 经参数注入
 * （默认真 probeSillyHub，测试传 stub）。
 *
 * 三链（runReviewDispatch 总入口，task-04 薄壳消费）：
 *   create —— probe 三层前置 → createMission(external) → dispatchWorker(read_only)
 *             → 在途记录（O_EXCL 防双开）→ 立即返回（异步，D-002）
 *   status —— listWorkers 状态迁移 → detectStall（queued 不计时，D-003）
 *             → 终态回收（getWorkerResult → artifacts 提取 → persistStageReview 落盘
 *                既有 stage-reviews 路径 + reviewer.channel=platform 落款）
 *   kill   —— 清本地在途记录 + 平台处置指引（不自动 kill 任何东西，D-003）
 *
 * 失败全链路有出口（design 风险登记）：probe 不可用/网络异常 → {ok:false, reason,
 * guidance}（guidance 按 channel_priority 去 platform 剩余序渲染），绝不抛穿。
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, openSync, closeSync, writeSync, statSync, unlinkSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { runtimeStatePath } from './runtime-paths.js'
import { join, dirname } from 'node:path'
import jsYaml from 'js-yaml'
import { writeAtomicSync } from './fs-atomic.js'
import { REVIEW_CHECKLISTS } from './stage-review-checklist.js'
import { assembleProbeLinesForScope } from './review-probes.js'
import { CEREMONY_TIERS } from './ceremony-tier.js'
import { readFlowState } from './flow-state.js'
import { MAX_SAME_CONTENT_AUTO_DISPATCH } from './review-fingerprint.js'
import { withFileLock } from './quicklog.js'
import {
  renderReviewJsonContract,
  validateStageReviewSchema,
  computeDocHash,
  readReviewChannelPriority,
} from './stage-review.js'

// stage → 主审查文档（与 stage-review.js STAGE_MAIN_DOC 同映射；该常量未导出——本地声明并
// 与 design.md 模块设计对齐，persistStageReview 消费方算 docHash 用）
const STAGE_MAIN_DOC = { brainstorm: 'design.md', plan: 'plan.md', execute: 'design.md' }

/** 在途记录状态机（design 生命周期契约表）：五态，终态即清记录（无 terminalAt 字段）。 */
const DISPATCH_STATES = ['dispatching', 'in-flight', 'completed', 'failed', 'abandoned']

/**
 * completed 后产出可见性宽限窗（2026-11-30-review-dispatch-extract-grace）：
 * 平台 get_worker_result 的 artifacts/answer 在 worker status=completed 之后**异步可见**
 * （实证 2026-11-30 mission cbe5044f / worker 95a371d1：14:41 首查为空判 completed-no-artifact，
 * 15:07 同一 worker 可读完整 summary）。旧实现立即判终态并引导降级 → 真独立审查被误降级
 * self 自审。宽限窗内按「在途」引导继续轮询，超窗才落回终态出口。
 * 默认 180s；`SILLYSPEC_REVIEW_EXTRACT_GRACE_MS` 可调（0 = 恢复旧行为）。
 */
const COMPLETED_EXTRACT_GRACE_DEFAULT_MS = 180_000
export function resolveExtractGraceMs(env = process.env) {
  const v = Number(env && env.SILLYSPEC_REVIEW_EXTRACT_GRACE_MS)
  return Number.isFinite(v) && v >= 0 ? v : COMPLETED_EXTRACT_GRACE_DEFAULT_MS
}

/** 在途记录路径：{SPEC_ROOT}/.runtime/review-dispatch-<change>.json */
function dispatchRecordPath(specBase, changeName) {
  return runtimeStatePath(join(specBase, '.runtime'), `review-dispatch-${changeName}.json`)
}

/** 读在途记录（无/坏 → null，fail-open 调用方按无在途处理）。 */
export function readDispatchRecord(specBase, changeName) {
  try {
    const p = dispatchRecordPath(specBase, changeName)
    if (!existsSync(p)) return null
    const r = JSON.parse(readFileSync(p, 'utf8'))
    return r && typeof r === 'object' && typeof r.missionId === 'string' ? r : null
  } catch { return null }
}

/**
 * 创建在途记录（O_EXCL 语义：已存在即拒绝——防双 CLI 并发双开，D-002 附带契约）。
 * @returns {{created: boolean, existing?: object}} created=false 时带 existing 供调用方给指引。
 */
export function createDispatchRecord(specBase, changeName, record) {
  const p = dispatchRecordPath(specBase, changeName)
  mkdirSync(join(specBase, '.runtime'), { recursive: true })
  try {
    writeFileSync(p, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' })
    return { created: true }
  } catch (e) {
    if (e && (e.code === 'EEXIST' || e.code === 'EPERM')) {
      // Windows 上 wx 对已存在文件可能抛 EPERM——两者都按「已存在」处理
      return { created: false, existing: readDispatchRecord(specBase, changeName) }
    }
    throw e
  }
}

/** 更新在途记录（原子替换；无记录时 no-op 返回 false）。 */
function updateDispatchRecord(specBase, changeName, patch) {
  const cur = readDispatchRecord(specBase, changeName)
  if (!cur) return false
  writeAtomicSync(dispatchRecordPath(specBase, changeName), JSON.stringify({ ...cur, ...patch }, null, 2) + '\n')
  return true
}

/** 清在途记录（终态回收 / kill / 失败后调用；设计口径「终态即清」——删除文件不留 tombstone，
 *  review.json（completed）与命令输出（missionId）是持久真相）。不存在 no-op。 */
export function clearDispatchRecord(specBase, changeName) {
  const p = dispatchRecordPath(specBase, changeName)
  try { if (existsSync(p)) { rmSync(p); return true } return false } catch { return false }
}

/**
 * 停滞判定（D-003）：queued 不计时（排队慢是正常形态）；running 后 lastStateAt 超窗 → stalled。
 * @returns {{stalled: boolean, queuedWait: boolean, hint: string}}
 */
export function detectStall(record, nowMs, stallMs) {
  const lastState = record && typeof record.lastState === 'string' ? record.lastState : ''
  const lastAt = record && typeof record.lastStateAt === 'number' ? record.lastStateAt : null
  if (lastState === 'queued' || lastState === 'pending' || lastAt === null) {
    return { stalled: false, queuedWait: lastState === 'queued' || lastState === 'pending', hint: '' }
  }
  const stalled = nowMs - lastAt > stallMs
  return {
    stalled,
    queuedWait: false,
    hint: stalled
      ? `疑似停滞（${lastState} 超 ${Math.round(stallMs / 60000)} 分钟无状态迁移）。三选项：①继续等（慢模型/长任务属正常）②sillyspec review-dispatch --kill 显式处置 ③按通道优先序降级（宿主子代理/降级自审）`
      : '',
  }
}

/**
 * 围栏代码块候选（坑 2026-11-09-review-dispatch-summary-json-extractor）：read_only worker
 * 不能写文件，LLM 最自然的 JSON 产出形态是 ```json 代码块包裹——原三通道只做裸平衡扫描，
 * 代码块前若有任何不可解析的 {...}（占位符/示例/尾逗号），首段解析失败即整体放弃，三通道
 * 全空 → worker 成果被判「提取失败」误降级自审（实证 verdict 反转漏 3 个 P1）。
 * 本函数收集 ```json / 裸 ``` 围栏内以 { 开头的整段文本（trim 后），按出现序返回。
 */
function collectFencedJsonCandidates(text) {
  const t = String(text)
  const out = []
  for (const m of t.matchAll(/```[ \t]*(?:json)?[ \t]*\r?\n([\s\S]*?)```/g)) {
    const inner = m[1].trim()
    if (inner.startsWith('{')) out.push(inner)
  }
  return out
}

/**
 * 平衡扫描多候选化（同坑修复②）：收集文本中**全部**平衡 {...} 子串并逐段 JSON.parse——
 * 原实现首个平衡段 parse 失败即 return null（前导噪声段一票否决后续真 JSON）。
 * 仅返回可解析为对象的候选，按出现序。
 */
function collectBalancedJsonObjects(text) {
  const t = String(text)
  const out = []
  let i = 0
  while (i < t.length) {
    const start = t.indexOf('{', i)
    if (start === -1) break
    let depth = 0, inStr = false, esc = false
    let closedAt = -1
    for (let j = start; j < t.length; j++) {
      const ch = t[j]
      if (esc) { esc = false; continue }
      if (ch === '\\') { esc = true; continue }
      if (ch === '"') { inStr = !inStr; continue }
      if (inStr) continue
      if (ch === '{') depth++
      else if (ch === '}') {
        depth--
        if (depth === 0) { closedAt = j; break }
      }
    }
    if (closedAt === -1) break // 未闭合：后续不会再有完整对象
    const slice = t.slice(start, closedAt + 1)
    try {
      const obj = JSON.parse(slice)
      if (obj && typeof obj === 'object') out.push(obj)
    } catch { /* 该段不可解析——继续下一候选（不再一票否决） */ }
    i = closedAt + 1
  }
  return out
}

/** review 形态标记（候选排序用，非门禁——validateStageReview 才是 schema 权威）。 */
function looksLikeReviewObject(obj) {
  return obj && typeof obj === 'object' &&
    (obj.schemaVersion !== undefined || obj.reviewType !== undefined || obj.specVerdict !== undefined)
}

/** 单文本提取：围栏候选优先（LLM 自然形态）→ 平衡多候选；review 形态标记优先于首个对象。 */
function parseFirstReviewJson(text) {
  const t = String(text)
  if (!t) return null
  const fencedObjs = []
  for (const c of collectFencedJsonCandidates(t)) {
    try {
      const obj = JSON.parse(c)
      if (obj && typeof obj === 'object') fencedObjs.push(obj)
    } catch { /* 围栏内容非纯 JSON——落平衡扫描候选 */ }
  }
  const balancedObjs = collectBalancedJsonObjects(t)
  const all = [...fencedObjs, ...balancedObjs]
  return all.find(looksLikeReviewObject) || all[0] || null
}

/**
 * 从 artifacts / answer 提取 review JSON（通道容错，design 风险登记「平台 artifacts 形态演进」）：
 * ① kind 含 review/review_json 的 artifact，content/content_ref/text 字段 JSON.parse 优先；
 * ② 兜底任一 artifact 文本字段（含 summary 的 content_ref——2026-11-09 实证该字段承载正文）
 *   提取 JSON：围栏 ```json 块候选优先 + 平衡 {...} 多候选续扫（首段噪声不再一票否决）；
 * ③ answer 正文扫描（2026-10-21-review-dispatch-answer-salvage / dsh 会话实证：worker 把完整
 *   review JSON 放回答正文而非 artifacts——任务书已明示该兜底形态）。
 * 候选排序：review 形态标记（schemaVersion/reviewType/specVerdict）优先于首个对象——
 * 摘要正文里先出现的示例 JSON 不抢真评审结果的位置。
 * 第二参可缺省——只传 artifacts 时行为与改前逐字一致（向后兼容）。全失败 → null（调用方给 --salvage 兜底指引）。
 */
export function extractReviewFromArtifacts(artifacts, answer) {
  const texts = []
  if (Array.isArray(artifacts)) {
    for (const a of artifacts) {
      if (!a || typeof a !== 'object') continue
      const kind = String(a.kind || '')
      const text = typeof a.content === 'string' ? a.content
        : typeof a.content_ref === 'string' ? a.content_ref
        : typeof a.text === 'string' ? a.text : null
      if (text === null) continue
      if (/review/i.test(kind)) {
        try {
          const obj = JSON.parse(text)
          if (obj && typeof obj === 'object') return obj
        } catch { /* 该条不是合法 JSON，落兜底通道 */ }
      }
      texts.push(text)
    }
  }
  if (typeof answer === 'string' && answer) texts.push(answer)
  for (const t of texts) {
    const obj = parseFirstReviewJson(t)
    if (obj) return obj
  }
  return null
}

/**
 * 组装 reviewer 任务书（FR-01 派发质量的核心）：四要素——①单源清单（前缀按 checklist
 * docblock 规则）②review.json 契约（与 gate 同源）③期望产出方式（read_only worker：
 * 结论经 artifacts 返回，**不写任何文件**——落盘归 CLI；宿主不支持 artifacts 时放回答正文
 * 首个 ```json 块，回收链第三通道兜底）④铁律段（禁改文件/禁 git commit）。
 */
export function buildReviewerTaskBook({ stage, changeDir, reviewRunId, channelPriority, probeLines = null }) {
  const mainDoc = STAGE_MAIN_DOC[stage] || 'design.md'
  const items = (REVIEW_CHECKLISTS[stage] || []).map((t, i) => `${i + 1}. ${t}`).join('\n')
  const contract = renderReviewJsonContract({ stage, changeDir, reviewRunId, tier: 'independent', channelPriority })
  // 项目评审探针（2026-10-12-review-probe-injection）：local.yaml 数据驱动注入，缺省零变化。
  const probeSection = Array.isArray(probeLines) && probeLines.length > 0
    ? ['', '## 项目评审探针（local.yaml 注入——逐条 pass/gap/fail + 证据锚点，未答=未审）', ...probeLines.map((l) => `- ${l}`)]
    : []
  const workerPrompt = [
    `你是独立审查者（platform 通道派发）。审查对象：${changeDir ? join(changeDir, mainDoc) : mainDoc}`,
    '',
    '## 审查清单（逐条给 pass/gap/fail + 证据锚点）',
    items,
    ...probeSection,
    '',
    contract,
    '',
    '## 产出方式（read_only 约束）',
    '- **禁止修改任何文件、禁止 git commit、禁止写盘**——你只读文档与必要的源码佐证。',
    '- 把**完整 review.json 文本**（按上方契约 schema，含 reviewer: {"channel":"platform"}）作为产出返回（artifacts 里的 content 字段放纯 JSON 文本）。',
    '- 宿主/平台不支持 artifacts 回传时，把**完整 review.json 文本**放进回答正文的**首个 ```json 代码块**（CLI 回收链会从回答正文扫描兜底）。',
    '- docHash 可占位（调度方 CLI 会按主文档机械重算），其余字段照实填写。',
  ].join('\n')
  return {
    objective: `独立审查 ${mainDoc}（stage=${stage}，清单 ${items.split('\n').length} 条）并产出 review.json 结论`,
    workerPrompt,
  }
}

/**
 * 落盘 stage review（FR-04 终态回收）：reviewer 落款补 channel=platform + missionId；
 * docHash 机械重算（worker 只读无盘，占位 hash 由真值替换——与 gate auto-refresh 同哲学）；
 * schema 校验不过 → 返回错误（不落盘坏 review）。
 * @returns {{ok: boolean, reviewPath?: string, errors?: string[]}}
 */
export function persistStageReview({ runtimeRoot, stage, changeName, reviewRunId, reviewObj, missionId, mainDocPath }) {
  const review = {
    ...reviewObj,
    reviewer: { channel: 'platform', missionId: missionId || null, model: (reviewObj && reviewObj.reviewer && reviewObj.reviewer.model) || null },
  }
  if (mainDocPath && existsSync(mainDocPath)) {
    const h = computeDocHash(mainDocPath)
    if (h) review.docHash = h
  }
  // ql-20260915-001 修复③：透传 stage——schema 错误文案给本 stage 期望 reviewType
  const schema = validateStageReviewSchema(review, stage)
  if (!schema.ok) return { ok: false, errors: schema.errors }
  review.reviewedFiles = Array.isArray(review.reviewedFiles) && review.reviewedFiles.length > 0
    ? review.reviewedFiles
    : [`changes/${changeName}/${STAGE_MAIN_DOC[stage] || 'design.md'}`]
  const dir = join(runtimeRoot, 'stage-reviews', `${stage}-${reviewRunId}`)
  mkdirSync(dir, { recursive: true })
  const reviewPath = join(dir, 'review.json')
  writeAtomicSync(reviewPath, JSON.stringify(review, null, 2) + '\n')
  return { ok: true, reviewPath }
}

/**
 * worker 终态原文落盘（2026-10-21-review-dispatch-answer-salvage FR-04 证据链）：completed
 * 回收路径统一调用——answer 原文优先，缺省序列化 artifacts 原文；两者皆空返回 null（无原文
 * 可落，调用方走「确无结果」口径）。与 review.json 同 run 目录（结构化结论 + 原文证据并存，
 * dsh 事故里人工只能靠平台 UI 贴回原文——原文必须本地在场）。best-effort：写失败 warn 不抛。
 * @returns {string|null} 落盘绝对路径；无内容/写失败 null
 */
function writeWorkerAnswer({ runtimeRoot, stage, reviewRunId, gr }) {
  try {
    const answer = gr && typeof gr.answer === 'string' && gr.answer
      ? gr.answer
      : gr && Array.isArray(gr.artifacts) && gr.artifacts.length > 0
        ? JSON.stringify(gr.artifacts, null, 2) + '\n'
        : null
    if (!answer) return null
    const dir = join(runtimeRoot, 'stage-reviews', `${stage}-${reviewRunId}`)
    mkdirSync(dir, { recursive: true })
    const p = join(dir, 'worker-answer.md')
    writeAtomicSync(p, answer.endsWith('\n') ? answer : answer + '\n')
    return p
  } catch (e) {
    console.warn(`[sillyspec] worker-answer.md 落盘失败（不阻断回收）: ${e && e.message ? e.message : String(e)}`)
    return null
  }
}

/**
 * 发起会话展示锚点（2026-11-13-review-dispatch-origin-session / 主仓
 * 2026-11-12-review-dispatch-session-display 跨仓契约）。
 *
 * 读 env SILLYHUB_SESSION_ID（daemon 托管会话内注入——spawn-env.ts:244；agent-session-log.js:1130
 * 同源消费先例）。非空 → { originSessionId, originKind }（kind 由调用方给，厚道/薄道/影子
 * 三链路恒 'review'）；空（手工终端 CLI / 未注入）→ null 静默不传（回退现状，平台端点空转零噪音）。
 * **影子链路（dispatchShadowReview）同样调用本函数**（2026-12-20-shadow-review-origin-anchor
 * D-001 推翻 2026-11-13 FR-06「静默不进会话页」——影子是真实消耗 token 的平台会话，用户须在
 * 主会话可见；objective 另加「[影子审查] 」前缀供卡片区分）。
 */
function originAnchorFromEnv(kind) {
  const v = typeof process.env.SILLYHUB_SESSION_ID === 'string'
    ? process.env.SILLYHUB_SESSION_ID.trim()
    : '';
  if (!v) return null;
  return { originSessionId: v, originKind: kind };
}

/**
 * 回收成功后的 best-effort 收口（converge_mission 纯置位）。
 * external mission 平台侧跳过 finalize merge/cleanup 只置 converged_at；失败仅告警
 * 不影响回收结果（展示状态不依赖 converged_at——主仓 D-010）。client 未注入或无
 * convergeMission 方法（旧 mock/测试桩）时静默跳过。
 */
async function convergeMissionBestEffort(client, missionId) {
  try {
    if (!client || typeof client.convergeMission !== 'function' || !missionId) return;
    const r = await client.convergeMission({ missionId });
    if (!r || r.ok !== true) console.warn(`[sillyspec] converge_mission 收口未成功（不影响回收结果；平台任务列表语义未收口，可平台 UI 处理）: mission ${missionId}`);
  } catch (e) {
    console.warn(`[sillyspec] converge_mission 收口异常（best-effort 吞掉）: ${e && e.message ? e.message : String(e)}`);
  }
}

/** 降级指引（channel_priority 去 platform 的剩余序渲染；probe 失败 / worker 失败共用）。 */
export function renderFallbackGuidance(cwd) {
  const rest = readReviewChannelPriority(cwd).filter((c) => c !== 'platform')
  const DESC = {
    'agent-tool': '宿主 Agent tool 派独立子代理（subagent_type: general）',
    'host-mcp': '宿主自有 MCP 派独立执行者',
    'self': '降级自审：reviewerNotes 首行记「降级：环境无子代理可用」+ reviewer.channel="self"（gate ⚠️ 留痕）',
  }
  return rest.map((c, i) => `${i + 1}. ${c} —— ${DESC[c] || c}`).join('\n')
}

/**
 * 总入口（task-04 薄壳消费契约）：三链编排。
 * @param {object} opts
 *   mode: 'create'|'status'|'kill'；cwd/specBase/changeName 必填；stage（create 必填）；
 *   client: SillyHubMcpClient 实例（create/status 用）；probe: 可注入（默认真 probeSillyHub）；
 *   budgetUsd（默认 1.0）；stallMs（默认 900000）；reviewRunId（status 回收时缺省读 marker）；
 *   salvage（status 专用，默认 false——completed 提取失败时返回 salvagePath + --from 回收指引，
 *   在途记录不清可重试；CLI 形态 `--status --salvage`）。
 * @returns {Promise<{ok: boolean, ...}>} 永不抛——所有异常转 {ok:false, reason}
 */
export async function runReviewDispatch(opts = {}) {
  const {
    mode = 'create', cwd = process.cwd(), specBase, changeName,
    stage, client, probe, budgetUsd = 1.0, stallMs = 900_000, reviewRunId, salvage = false,
  } = opts
  if (!specBase || !changeName) return { ok: false, reason: '缺少 specBase/changeName' }

  try {
    if (mode === 'kill') {
      const rec = readDispatchRecord(specBase, changeName)
      clearDispatchRecord(specBase, changeName)
      return {
        ok: true,
        killedLocally: true,
        platformHint: rec
          ? `本地在途记录已清。平台侧 mission ${rec.missionId} 的 lease 请在平台 UI 处置（或等 daemon 自然回收）——本命令不自动 kill（D-003 处置权在人）。后续走通道降级：\n${renderFallbackGuidance(cwd)}`
          : '无在途记录（已清或从未派发）。',
      }
    }

    if (mode === 'create') {
      if (!stage || !STAGE_MAIN_DOC[stage]) return { ok: false, reason: `stage 必填 ∈ ${Object.keys(STAGE_MAIN_DOC).join('|')}` }
      // 幂等闸：已有 in-flight/dispatching 记录拒双开
      const cur = readDispatchRecord(specBase, changeName)
      if (cur && (cur.state === 'in-flight' || cur.state === 'dispatching')) {
        return { ok: false, reason: `已有在途派发（mission ${cur.missionId}，state ${cur.state}）`, existing: cur, guidance: '先 sillyspec review-dispatch --status 轮询；或 --kill 显式放弃后重派。' }
      }
      if (!client || !client.probeDaemon) {
        return { ok: false, reason: 'client 未注入（SillyHubMcpClient 实例）' }
      }
      // probe 三层前置（no-config / daemon-unreachable / daemon-offline 任一 → 非零退 + 降级指引）
      const probeFn = probe || (await import('./dispatch/probe.js')).probeSillyHub
      const pr = await probeFn({ client, worktreePath: null, cwd })
      if (!pr || pr.available !== true) {
        const why = pr && pr.reason ? pr.reason : 'probe 异常'
        // token 失效给「重连再配对」出口（2026-09-11 用户实测：gateway/daemon 都活着，
        // 死的只是凭据——一把 platform connect 就能救活平台通道，比直接降级更对症）。
        const tokenHint = why === 'mcp-token-invalid'
          ? `mcp token 已失效（吊销/过期）——重跑 \`sillyspec platform connect ${client && client._url ? client._url : '<平台url>'} --token <user级token>\` 重连（connect 会成对签发 read+dispatch 新 token 自动覆盖写 mcp 段），然后重试平台通道。\n若暂不重连，按通道优先序降级：\n`
          : ''
        return { ok: false, reason: `平台通道不可用（${why}）`, guidance: tokenHint + renderFallbackGuidance(cwd) }
      }
      // reviewRunId：优先复用 marker（与 prompt/gate 同链，勿手算）
      let runId = reviewRunId
      if (!runId) {
        const { getLatestStageReviewRunId, generateStageReviewRunId, stageReviewMarkerPath } = await import('./stage-review.js')
        const runtimeRoot = join(specBase, '.runtime')
        runId = getLatestStageReviewRunId(runtimeRoot, stage, changeName) || generateStageReviewRunId()
        try {
          mkdirSync(runtimeRoot, { recursive: true })
          writeAtomicSync(stageReviewMarkerPath(runtimeRoot, stage, changeName), runId + '\n')
        } catch { /* marker 写失败不阻断派发（status 回收时再补） */ }
      }
      const changeDir = join(specBase, 'changes', changeName)
      const book = buildReviewerTaskBook({ stage, changeDir, reviewRunId: runId, channelPriority: readReviewChannelPriority(cwd), probeLines: probeLinesForThick(specBase) })
      // 展示锚点（env 缺失 → null 不传，回退现状）
      const origin = originAnchorFromEnv('review')
      const mission = await client.createMission({ objective: book.objective, orchestrationMode: 'external', budgetUsd, ...(origin || {}) })
      const missionId = mission && mission.missionId
      if (!missionId) return { ok: false, reason: 'create_mission 未返回 missionId', guidance: renderFallbackGuidance(cwd) }
      const cr = createDispatchRecord(specBase, changeName, {
        change: changeName, stage, missionId, workerId: null, state: 'dispatching',
        createdAt: new Date().toISOString(), lastState: 'dispatching', lastStateAt: Date.now(), reviewRunId: runId,
      })
      if (!cr.created) {
        return { ok: false, reason: '并发双开被拒（O_EXCL）', existing: cr.existing, guidance: '先 --status 或 --kill。' }
      }
      let worker = null
      try {
        worker = await client.dispatchWorker({
          missionId, objective: book.objective, readOnly: true,
          worktreePath: cwd, workerPrompt: book.workerPrompt,
        })
      } catch (e) {
        updateDispatchRecord(specBase, changeName, { state: 'abandoned', errorCode: 'dispatch_worker_threw' })
        return { ok: false, reason: `dispatch_worker 异常: ${e && e.message}`, guidance: '记录已转 abandoned——可重派；平台侧 mission 请在 UI 核对。' }
      }
      const workerId = worker && worker.workerId
      if (!workerId) {
        updateDispatchRecord(specBase, changeName, { state: 'abandoned', errorCode: 'no_worker_id' })
        return { ok: false, reason: 'dispatch_worker 未返回 workerId', guidance: '记录已转 abandoned；可重派或降级：\n' + renderFallbackGuidance(cwd) }
      }
      updateDispatchRecord(specBase, changeName, { workerId, state: 'in-flight', lastState: 'queued', lastStateAt: Date.now() })
      return {
        ok: true, missionId, workerId, reviewRunId: runId,
        nextStep: `已异步派发（D-002，不阻塞等待）。轮询：sillyspec review-dispatch --status --change ${changeName}`,
      }
    }

    if (mode === 'status') {
      const rec = readDispatchRecord(specBase, changeName)
      if (!rec) return { ok: false, reason: '无在途记录——先 create（缺省形态）派发。' }
      if (!client || !client.listWorkers) return { ok: false, reason: 'client 未注入' }
      const workers = await client.listWorkers(rec.missionId)
      const w = Array.isArray(workers) ? workers.find((x) => x && (x.id === rec.workerId || x.worker_id === rec.workerId)) : null
      const st = w ? String(w.status || '') : 'unknown'
      const statusLine = `mission ${rec.missionId} worker ${rec.workerId}: ${st}（最近迁移 ${new Date(rec.lastStateAt).toLocaleString('zh-CN')}）`
      // 状态迁移更新（同态不刷时间戳——停滞计时基于真实迁移）
      if (w && st && st !== rec.lastState) {
        updateDispatchRecord(specBase, changeName, { lastState: st, lastStateAt: Date.now() })
        rec.lastState = st; rec.lastStateAt = Date.now()
      }
      if (st === 'completed') {
        const gr = await client.getWorkerResult({ missionId: rec.missionId, workerId: rec.workerId })
        const runtimeRoot = join(specBase, '.runtime')
        // 终态原文先落盘再提取（FR-04：无论提取成败，原文证据与 review.json 同 run 目录在场）
        const answerPath = writeWorkerAnswer({ runtimeRoot, stage: rec.stage, reviewRunId: rec.reviewRunId, gr })
        const review = extractReviewFromArtifacts(gr && gr.artifacts, gr && gr.answer)
        if (!review) {
          // 完成产出可见性宽限窗（2026-11-30-review-dispatch-extract-grace）：completed 但产物暂不可读
          // 时先按在途引导重试，不判终态、不引导降级——避免把异步可见的产出误判为缺失。
          const graceMs = resolveExtractGraceMs()
          if (typeof rec.completedAt !== 'number') {
            try {
              updateDispatchRecord(specBase, changeName, { completedAt: Date.now() })
              rec.completedAt = Date.now()
            } catch { /* 记录写失败不阻断判定（退化为本次即窗口起点） */ }
          }
          const readyAt = typeof rec.completedAt === 'number' ? rec.completedAt : Date.now()
          const waitLeft = graceMs - (Date.now() - readyAt)
          if (waitLeft > 0) {
            const salvageHint = salvage && answerPath ? `；原文暂存 ${answerPath}` : ''
            return {
              ok: true, state: 'completed-extracting', statusLine,
              nextStep: `worker 已完成但产出（answer/artifacts）暂未就绪——平台异步可见窗口，约 ${Math.ceil(waitLeft / 1000)}s 后重试 --status（宽限 ${Math.round(graceMs / 1000)}s；窗口内勿降级通道${salvageHint}）`,
            }
          }
          // 两步出口（dsh 事故复盘：旧文案「--kill 降级」混写处置与降级，误导 agent 跳过回收直接自审）：
          // ① --salvage 兜底回收（落盘原文 + --from 指引）② 确认平台确无结果才降级
          const reason = 'worker completed 但三通道（artifacts kind / artifacts 文本 / answer 正文）均提取不到 review JSON'
          if (salvage) {
            return {
              ok: false, state: 'completed-no-artifact', statusLine, salvagePath: answerPath, reason,
              guidance: answerPath
                ? `① worker 终态原文已落盘 ${answerPath}——人工核对/修整出 review.json 后运行 sillyspec register-stage-review --change ${changeName} --stage ${rec.stage} --from <修整后的review.json> 回收\n② 确认平台确无结果（UI 核对 mission ${rec.missionId}）才按通道优先序降级：\n${renderFallbackGuidance(cwd)}`
                : `① 平台未回传任何终态原文（answer 与 artifacts 均空）——若 worker 刚转为 completed，请等待 1-3 分钟后重试 --status（平台产出异步可见，宽限窗内不应降级）；在平台 UI 核对 mission ${rec.missionId} / worker ${rec.workerId}\n② 确认确无结果才按通道优先序降级：\n${renderFallbackGuidance(cwd)}`,
            }
          }
          return {
            ok: false, state: 'completed-no-artifact', statusLine, reason,
            guidance: `① 回收兜底：sillyspec review-dispatch --status --salvage --change ${changeName}（自动落盘 worker-answer.md 并提示 register-stage-review --from 回收；平台 UI 可先核对 mission ${rec.missionId}）\n② 确认平台确无结果才按通道优先序降级：\n${renderFallbackGuidance(cwd)}`,
          }
        }
        const mainDocPath = join(specBase, 'changes', changeName, STAGE_MAIN_DOC[rec.stage] || 'design.md')
        const p = persistStageReview({
          runtimeRoot, stage: rec.stage, changeName, reviewRunId: rec.reviewRunId,
          reviewObj: review, missionId: rec.missionId, mainDocPath,
        })
        if (!p.ok) {
          return { ok: false, state: 'bad-review', statusLine, errors: p.errors, guidance: `① 提取到的 review 不符 schema——按契约修整（终态原文参考：${answerPath || '同目录 worker-answer.md'}）后运行 sillyspec register-stage-review --change ${changeName} --stage ${rec.stage} --from <修整后的review.json> 回收\n② 确认平台确无结果才按通道优先序降级：\n${renderFallbackGuidance(cwd)}` }
        }
        clearDispatchRecord(specBase, changeName)
        // 回收成功 → best-effort 收口（converge_mission 纯置位；失败仅告警不影响回收）
        await convergeMissionBestEffort(client, rec.missionId)
        return { ok: true, state: 'completed', statusLine, reviewPath: p.reviewPath, verdict: `${review.specVerdict}/${review.qualityVerdict}`, nextStep: answerPath ? `终态原文已留存 ${answerPath}` : undefined }
      }
      if (st === 'failed' || st === 'killed') {
        // 2026-12-22-review-dispatch-retry-on-provider-error（FR-01）：worker 因模型层
        // 瞬时错误（error_detail.type=provider_error，典型 pi 静默断流 [silent stream
        // truncation]）失败 → 自动重派 1 次（新 mission 新 worker，避免同 mission 多
        // run 污染成败统计）；重试预算记在在途记录 retryCount（缺省 0）。error_type
        // 来自平台 list_workers 返回项（2026-12-22-external-worker-stats-and-error-type）；
        // 字段缺失（旧平台）按非 provider_error 不重派（零回归）。
        const tried = Number.isFinite(rec.retryCount) ? rec.retryCount : 0
        if (st === 'failed' && w && w.error_type === 'provider_error' && tried < 1) {
          try {
            const changeDir = join(specBase, 'changes', changeName)
            const book = buildReviewerTaskBook({
              stage: rec.stage, changeDir, reviewRunId: rec.reviewRunId,
              channelPriority: readReviewChannelPriority(cwd), probeLines: probeLinesForThick(specBase),
            })
            const origin = originAnchorFromEnv('review')
            const nm = await client.createMission({ objective: book.objective, orchestrationMode: 'external', budgetUsd, ...(origin || {}) })
            const newMissionId = nm && nm.missionId
            const nw = newMissionId
              ? await client.dispatchWorker({
                  missionId: newMissionId, objective: book.objective, readOnly: true,
                  worktreePath: cwd, workerPrompt: book.workerPrompt,
                })
              : null
            const newWorkerId = nw && nw.workerId
            if (newMissionId && newWorkerId) {
              updateDispatchRecord(specBase, changeName, {
                missionId: newMissionId, workerId: newWorkerId, state: 'in-flight',
                lastState: 'queued', lastStateAt: Date.now(),
                retryCount: tried + 1, retriedFrom: rec.workerId,
              })
              return {
                ok: true, state: 'retrying',
                statusLine: `mission ${newMissionId} worker ${newWorkerId}: queued（provider_error 自动重派 ${tried + 1}/1）`,
                nextStep: `worker 因 provider_error 失败，已自动重派 1/1（新 mission ${newMissionId} / worker ${newWorkerId}）——继续 sillyspec review-dispatch --status --change ${changeName} 轮询；若再次失败将按通道优先序降级`,
              }
            }
          } catch { /* 重派失败 → 回落既有 failed 分支（清记录 + 降级指引） */ }
        }
        clearDispatchRecord(specBase, changeName)
        return { ok: false, state: st, statusLine, reason: `worker 终态 ${st}`, guidance: '降级：\n' + renderFallbackGuidance(cwd) }
      }
      // 在途：停滞检测（queued 不计时）
      const stall = detectStall(rec, Date.now(), stallMs)
      return {
        ok: true, state: st || 'in-flight', statusLine,
        stalled: stall.stalled, stallHint: stall.hint,
        nextStep: stall.stalled ? stall.hint : '继续轮询 --status（或稍后重查）。',
      }
    }

    return { ok: false, reason: `未知 mode: ${mode}` }
  } catch (e) {
    return { ok: false, reason: `review-dispatch 异常: ${e && e.message ? e.message : String(e)}` }
  }
}

// ════════ 薄道评审平台单调用派发（2026-10-23-review-inline-dispatch）════════
/**
 * 薄道（thin flow）review 子步的平台单调用通道：flow done 评审缺席分支经 local.yaml
 * review_inline_wait 键门控调用——薄道任务书（renderReviewerTaskbook 产物+平台产出方式
 * 尾注，任务书生产权仍在 CLI）派发平台 readOnly worker，有界轮询至完成/超时，三通道
 * 提取复用厚道 extractReviewFromArtifacts（JSON 对象提取与 schema 无关）+ 薄道
 * validateReviewJson 同一源校验，通过才落 changeDir/review.json（reviewer=platform-inline
 * 如实标注）——成功后调用方同调用继续登记子步，missing→PASS 往返消灭。
 * 任何失败返回 {ok:false, reason}——调用方回退现状任务书面（零治理损失）。
 * 不写 dispatch record（那是厚道跨命令异步形态；单调用在途态只随返回值与输出留痕）。
 */
export async function runThinReviewInline(opts = {}) {
  const {
    cwd = process.cwd(), specBase, change, changeDir, taskbookText,
    waitMs = 60_000, pollIntervalMs = 5_000, budgetUsd = 1.0,
    client = null, probe = null, log = null,
  } = opts
  const say = typeof log === 'function' ? log : () => {}
  if (!specBase || !change || !changeDir || typeof taskbookText !== 'string' || !taskbookText.trim()) {
    return { ok: false, reason: '缺少 specBase/change/changeDir/taskbookText' }
  }
  let cl = client
  if (!cl) {
    try {
      const { SillyHubMcpClient } = await import('./sillyhub-mcp/client.js')
      cl = new SillyHubMcpClient({ cwd })
    } catch (e) {
      return { ok: false, reason: `client 构建失败（${(e && e.message) || e}）` }
    }
  }
  if (!cl || typeof cl.createMission !== 'function' || typeof cl.dispatchWorker !== 'function'
    || typeof cl.listWorkers !== 'function' || typeof cl.getWorkerResult !== 'function') {
    return { ok: false, reason: 'client 不具备平台派发接口（create/dispatch/list/result）' }
  }
  try {
    const probeFn = probe || (await import('./dispatch/probe.js')).probeSillyHub
    const pr = await probeFn({ client: cl, worktreePath: null, cwd })
    if (!pr || pr.available !== true) {
      return { ok: false, reason: `平台通道不可用（${pr && pr.reason ? pr.reason : 'probe 异常'}）` }
    }
    const objective = `轻量变更独立评审（${change}）——按任务书产出 review.json 结论`
    const workerPrompt = taskbookText + '\n' + [
      '',
      '【平台通道产出方式（read_only 约束——覆盖上方「写到文件」指引）】',
      '- 平台 worker 禁止写任何文件、禁止 git 操作：把完整 review.json 文本（上方 schema）作为产出返回。',
      '- 优先放 artifacts（kind 含 review，content 字段放纯 JSON 文本）；宿主不支持 artifacts 时放回答正文首个 ```json 代码块（CLI 回收链三通道兜底）。',
    ].join('\n')
    const mission = await cl.createMission({ objective, orchestrationMode: 'external', budgetUsd, ...(originAnchorFromEnv('review') || {}) })
    const missionId = mission && mission.missionId
    if (!missionId) return { ok: false, reason: 'create_mission 未返回 missionId' }
    // 披露行格式契约（2026-12-20-shadow-review-origin-anchor FR-04）：「已派发：mission <完整 uuid>」
    // 与 index.js 厚道派发行同款——主仓前端 review-tool-anchor.ts 按 tool result 文本把评审卡内嵌到
    // 触发工具段下方（原括号形态 + 截 8 位锚不上，尾部兜底区已移除即整卡消失）。
    say(`🛰️ 平台评审已派发：mission ${missionId}——有界等待 ${Math.round(waitMs / 1000)}s（review_inline_wait）`)
    let worker = null
    try {
      worker = await cl.dispatchWorker({ missionId, objective, readOnly: true, worktreePath: cwd, workerPrompt })
    } catch (e) {
      return { ok: false, reason: `dispatch_worker 异常（${(e && e.message) || e}）`, missionId }
    }
    const workerId = worker && worker.workerId
    if (!workerId) return { ok: false, reason: 'dispatch_worker 未返回 workerId', missionId }
    const deadline = Date.now() + Math.max(1000, waitMs)
    let lastState = ''
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, Math.max(200, Math.min(pollIntervalMs, deadline - Date.now()))))
      let w = null
      try {
        const workers = await cl.listWorkers(missionId)
        w = Array.isArray(workers) ? workers.find((x) => x && (x.id === workerId || x.worker_id === workerId)) : null
      } catch { /* 单次轮询抖动按在途继续（下轮重试） */ }
      const st = w ? String(w.status || '') : 'unknown'
      if (st !== lastState) {
        say(`🛰️ 平台评审状态：${st}（剩 ${Math.max(0, Math.ceil((deadline - Date.now()) / 1000))}s）`)
        lastState = st
      }
      if (st === 'failed' || st === 'killed') return { ok: false, reason: `worker 终态 ${st}`, missionId, workerId }
      if (st === 'completed') {
        const gr = await cl.getWorkerResult({ missionId, workerId })
        const extracted = extractReviewFromArtifacts(gr && gr.artifacts, gr && gr.answer)
        if (!extracted || typeof extracted !== 'object') {
          // 产出异步可见（见 COMPLETED_EXTRACT_GRACE_DEFAULT_MS 注释）——未到 deadline 继续轮询，不提前失败
          if (Date.now() < deadline) { lastState = ''; continue }
          return { ok: false, reason: 'worker completed 但三通道提取不到 review JSON（artifacts kind/文本、answer 正文）——平台 UI 可回看 mission', missionId, workerId }
        }
        // reviewer 如实标注（覆盖 worker 任意填法）；change 对齐本变更；其余字段产物原样不改写
        const candidate = { ...extracted, change, reviewer: 'platform-inline' }
        const reviewPath = join(changeDir, 'review.json')
        writeAtomicSync(reviewPath, JSON.stringify(candidate, null, 2) + '\n')
        const { validateReviewJson } = await import('./flow-review.js')
        const v = validateReviewJson(reviewPath)
        if (!v.ok) {
          try { rmSync(reviewPath, { force: true }) } catch { /* 删件失败由下轮覆盖兜底 */ }
          return { ok: false, reason: `提取的 review 不符薄道 schema（${v.errors.join('；')}）——原文可参考平台 mission UI`, missionId, workerId }
        }
        // 校验通过落盘成功 → best-effort 收口（纯置位；失败仅告警不影响本路结果）
        await convergeMissionBestEffort(cl, missionId)
        return { ok: true, missionId, workerId, reviewPath }
      }
    }
    return { ok: false, reason: `等待 ${Math.round(waitMs / 1000)}s 未完成（在途 mission ${missionId} 可在平台 UI 回看；本轮回退任务书面）`, missionId, workerId }
  } catch (e) {
    return { ok: false, reason: `inline 派发异常（${(e && e.message) || String(e)}）` }
  }
}

// ════════ 影子期派发（2026-09-18-ceremony-risk-pricing task-06 / FR-04 / D-007@v1 / R-04 / R-06）════════
// 依据：design.md「总体方案 Phase 3」+「风险登记 R-04/R-06」+ plan.md「Wave 4」+ 全局硬约束 2。
// 定位：S0/S1 轻档变更在明面轻仪主线外，后台静默派发重仪式独立评审**只记账不阻断**——
// 影子 verdict 任何取值不回流任何 gate / verify / archive 判定面，为轻仪转正攒对照数据证据。
//
// 隔离面双通道（R-06，缺一不可）：
//   ① 目录隔离——影子产物一律落 .runtime/stage-reviews-shadow/<change>-<stage>-<ts>/review.json，
//     与主线 .runtime/stage-reviews/<stage>-review-* 物理分离（目录名模式亦不匹配主线
//     `${stage}-review-` 前缀扫描，双保险）；
//   ② marker 写入隔离——getLatestStageReviewRunId 优先读 current-stage-review-run-id-* marker
//     （stage-review.js:377-390），本节任何代码**绝不调用 stageReviewMarkerPath / 绝不写主线
//     marker**，影子 runId 独立生成（shadow- 前缀）不复用主线 marker ID。
//
// 通道复用口径：CLI 可自动派发的独立通道是 platform（agent-tool / host-mcp 是宿主侧通道，
// CLI 无法代为派发——缺 client / probe 不可用时按 skip 留痕，不渲染交互式降级指引防噪音）。

/** 影子命名空间目录名（挂在 runtimeRoot 下，随 .runtime 生命周期回收——design 对照账落盘契约） */
export const SHADOW_NAMESPACE_DIR = 'stage-reviews-shadow'
/** 影子派发覆盖的轻档（task-03 档位契约：S0/S1 轻仪、S2/S3 本就是重仪式无影子意义） */
const SHADOW_LIGHT_TIERS = ['S0', 'S1']
/** 转正判据样本目标（design Phase 3：N=10 轻档变更对照样本；计数逻辑消费方在 doctor 维度） */
export const SHADOW_PROMOTION_SAMPLE_TARGET = 10
/** skip 留痕上限（防高频 skip 无界膨胀；entries 是对照证据不截断） */
const SHADOW_LEDGER_MAX_SKIPS = 100

/** 影子对照账路径：{runtimeRoot}/stage-reviews-shadow/shadow-ledger.json（doctor 影子对照维度经 readShadowLedger 同源读取） */
function shadowLedgerPath(runtimeRoot) {
  return join(runtimeRoot, SHADOW_NAMESPACE_DIR, 'shadow-ledger.json')
}

/**
 * 读影子对照账（doctor 影子对照维度消费；best-effort 绝不抛）。
 * @returns {{schemaVersion: number, entries: object[], skips: object[]}} 无/坏账 → 空账壳
 */
export function readShadowLedger(runtimeRoot) {
  try {
    const p = shadowLedgerPath(runtimeRoot)
    if (!existsSync(p)) return { schemaVersion: 1, entries: [], skips: [] }
    const doc = JSON.parse(readFileSync(p, 'utf8'))
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { schemaVersion: 1, entries: [], skips: [] }
    return {
      schemaVersion: 1,
      entries: Array.isArray(doc.entries) ? doc.entries : [],
      skips: Array.isArray(doc.skips) ? doc.skips : [],
    }
  } catch {
    return { schemaVersion: 1, entries: [], skips: [] }
  }
}

/**
 * 对照账读改写（withFileLock + writeAtomicSync，多会话并发追加安全——对齐 gates.js 档位文件
 * 锁口径）。mutator 直接改 ledger 对象；skips 段自动截尾。锁/写失败 warn 后吞（fire-and-forget
 * 语义：影子链路任何失败只留日志，不向调用方抛）。
 */
async function mutateShadowLedger(runtimeRoot, mutator) {
  const p = shadowLedgerPath(runtimeRoot)
  try {
    await withFileLock(p + '.lock', () => {
      const ledger = readShadowLedger(runtimeRoot)
      mutator(ledger)
      ledger.skips = (Array.isArray(ledger.skips) ? ledger.skips : []).slice(-SHADOW_LEDGER_MAX_SKIPS)
      mkdirSync(dirname(p), { recursive: true })
      writeAtomicSync(p, JSON.stringify(ledger, null, 2) + '\n')
      return ledger
    })
  } catch (e) {
    console.warn(`[sillyspec] 影子对照账写入失败（只记账不阻断）: ${e && e.message ? e.message : String(e)}`)
  }
}

/** skip 留痕（前置不满足 / 平台通道不可用——acceptance「skip 留痕可查」落点） */
function appendShadowLedgerSkip(runtimeRoot, skip) {
  return mutateShadowLedger(runtimeRoot, (ledger) => {
    ledger.skips.push({ at: new Date().toISOString(), ...skip })
  })
}

/**
 * 读档位文件（task-03 契约消费：.runtime/ceremony-tier-<change>.json {tier,components,reasons,transitions[]}）。
 * gates.js readCeremonyTierDoc 未导出——本地镜像同一容错口径（缺失/坏 JSON/非对象/tier 不在
 * S0~S3 序 → null，不修复不报错）。影子只读不写：升档判定与迁移记录归 gates 阶段门。
 */
function readCeremonyTierForShadow(runtimeRoot, changeName) {
  try {
    const p = runtimeStatePath(runtimeRoot, `ceremony-tier-${changeName}.json`)
    if (!existsSync(p)) return null
    const doc = JSON.parse(readFileSync(p, 'utf8'))
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null
    return CEREMONY_TIERS.includes(doc.tier) ? doc : null
  } catch {
    return null
  }
}

/** 影子 runId 独立生成（shadow- 前缀 + 毫秒尾——不与主线 review- 前缀 marker 格式互通） */
function generateShadowReviewRunId() {
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `shadow-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${String(now.getMilliseconds()).padStart(3, '0')}`
}

// ── 影子在途记录（独立于主线 review-dispatch-<change>.json——互不触发对方幂等闸，
//    stage-review.js:751 的主线在途提示内联读的也是主线文件名，不会被影子记录污染）──

function shadowRecordPath(specBase, changeName) {
  return runtimeStatePath(join(specBase, '.runtime'), `review-dispatch-shadow-${changeName}.json`)
}

function readShadowRecord(specBase, changeName) {
  try {
    const p = shadowRecordPath(specBase, changeName)
    if (!existsSync(p)) return null
    const r = JSON.parse(readFileSync(p, 'utf8'))
    return r && typeof r === 'object' && typeof r.missionId === 'string' ? r : null
  } catch { return null }
}

function createShadowRecord(specBase, changeName, record) {
  const p = shadowRecordPath(specBase, changeName)
  mkdirSync(join(specBase, '.runtime'), { recursive: true })
  try {
    writeFileSync(p, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' })
    return { created: true }
  } catch (e) {
    if (e && (e.code === 'EEXIST' || e.code === 'EPERM')) {
      return { created: false, existing: readShadowRecord(specBase, changeName) }
    }
    throw e
  }
}

function updateShadowRecord(specBase, changeName, patch) {
  const cur = readShadowRecord(specBase, changeName)
  if (!cur) return false
  writeAtomicSync(shadowRecordPath(specBase, changeName), JSON.stringify({ ...cur, ...patch }, null, 2) + '\n')
  return true
}

function clearShadowRecord(specBase, changeName) {
  const p = shadowRecordPath(specBase, changeName)
  try { if (existsSync(p)) { rmSync(p); return true } return false } catch { return false }
}

// ── 对照账口径：catch = checklist result ∈ {fail, gap} 的项（与 collectSameStagePriorReview
//    openFindings 同口径）；漏检 = 影子 catch 项的主线侧文本不匹配项（主线 S0/S1 轻仪通常无
//    review.json → caught 空 → 影子全部 catch 记为漏检——这正是要攒的证据）──────────────────

function normalizeShadowItemKey(item) {
  return String(item || '').replace(/\s+/g, ' ').trim()
}

function extractCaughtItems(review) {
  const out = []
  for (const c of (Array.isArray(review && review.checklist) ? review.checklist : [])) {
    if (!c || typeof c !== 'object' || !c.item) continue
    if (c.result === 'fail' || c.result === 'gap') {
      out.push({
        item: String(c.item).replace(/\s+/g, ' ').trim().slice(0, 200),
        result: c.result === 'fail' ? 'fail' : 'gap',
        note: c.note ? String(c.note).replace(/\s+/g, ' ').slice(0, 160) : '',
      })
    }
  }
  return out
}

/**
 * 主线轻仪结论快照（派发时点定妆，此后主线改判不影响对照口径）。
 * 有主线 review.json（轻档降级自审等场景）→ 采其 verdict + caught；无 → light-cli 形态
 * （S0/S1 CLI 清单核验无 review.json，按零 catch 记账——漏检判据的保守侧）。
 */
async function collectMainlineLightConclusion(runtimeRoot, stage, changeName) {
  try {
    const { getLatestStageReviewRunId } = await import('./stage-review.js')
    const runId = getLatestStageReviewRunId(runtimeRoot, stage, changeName)
    if (runId) {
      const rp = join(runtimeRoot, 'stage-reviews', `${stage}-${runId}`, 'review.json')
      if (existsSync(rp)) {
        const review = JSON.parse(readFileSync(rp, 'utf8'))
        if (review && typeof review === 'object') {
          const r0 = Array.isArray(review.reviewedFiles) ? String(review.reviewedFiles[0]) : ''
          // cross-change 防护同 getLatestStageReviewRunId 口径；空 reviewedFiles 的存量容过
          if (!r0 || r0.includes(`changes/${changeName}/`)) {
            return {
              source: 'review.json', reviewRunId: runId,
              specVerdict: String(review.specVerdict || ''), qualityVerdict: String(review.qualityVerdict || ''),
              caught: extractCaughtItems(review),
            }
          }
        }
      }
    }
  } catch { /* best-effort 快照，失败按 light-cli 记账 */ }
  return {
    source: 'light-cli', reviewRunId: null, specVerdict: '', qualityVerdict: '', caught: [],
    note: 'S0/S1 轻仪主线（CLI 清单核验）无 review.json——按零 catch 记账',
  }
}

/**
 * 落盘影子 stage review（R-06 隔离双通道的目录通道）。
 *
 * ⚠️ 与 persistStageReview 的三处刻意差异：①目录落 stage-reviews-shadow/<change>-<stage>-<ts>/
 * （独立命名空间，目录名模式不匹配主线 `${stage}-review-` 前缀扫描）；②reviewer 落款带
 * shadow: true 标记；③**绝不触碰 stageReviewMarkerPath / 主线 marker**（marker 写入通道隔离）。
 * schema 不过 → 不落 review.json（影子命名空间同样不放宽 schema），原始产物存 review-raw.json
 * 供人工核对、errors 返回记账。
 * @returns {{ok: boolean, reviewPath?: string, rawPath?: string, errors?: string[]}}
 */
function persistShadowStageReview({ runtimeRoot, stage, changeName, shadowRunId, reviewObj, missionId, mainDocPath }) {
  const review = {
    ...reviewObj,
    reviewer: {
      channel: 'platform', shadow: true,
      missionId: missionId || null,
      model: (reviewObj && reviewObj.reviewer && reviewObj.reviewer.model) || null,
    },
  }
  if (mainDocPath && existsSync(mainDocPath)) {
    const h = computeDocHash(mainDocPath)
    if (h) review.docHash = h
  }
  const schema = validateStageReviewSchema(review, stage)
  const ts = String(shadowRunId || '').startsWith('shadow-') ? String(shadowRunId).slice('shadow-'.length) : String(shadowRunId || Date.now())
  const dir = join(runtimeRoot, SHADOW_NAMESPACE_DIR, `${changeName}-${stage}-${ts}`)
  mkdirSync(dir, { recursive: true })
  if (!schema.ok) {
    const rawPath = join(dir, 'review-raw.json')
    writeAtomicSync(rawPath, JSON.stringify(reviewObj, null, 2) + '\n')
    return { ok: false, rawPath, errors: schema.errors }
  }
  review.reviewedFiles = Array.isArray(review.reviewedFiles) && review.reviewedFiles.length > 0
    ? review.reviewedFiles
    : [`changes/${changeName}/${STAGE_MAIN_DOC[stage] || 'design.md'}`]
  const reviewPath = join(dir, 'review.json')
  writeAtomicSync(reviewPath, JSON.stringify(review, null, 2) + '\n')
  return { ok: true, reviewPath }
}

/**
 * 影子期派发总入口（task-06 落地；gates.js 阶段门接线归收尾批次——本函数只导出不挂载）。
 *
 * 调用协议（gates 阶段门 / task-07 接线用）：
 *   await dispatchShadowReview({
 *     mode: 'create',            // 'create' | 'status' | 'kill'（与 runReviewDispatch 同形）
 *     cwd, specBase, changeName, // 必填；stage（create 必填）∈ brainstorm|plan|execute
 *     client,                    // SillyHubMcpClient 实例（create/status 用；缺 → skip 留痕不报错）
 *     probe,                     // 可注入（默认真 probeSillyHub，测试传 stub）
 *     budgetUsd, stallMs,        // 缺省读 readReviewDispatchConfig（local.yaml review_dispatch 段）
 *     mainline,                  // 可选：主线轻仪结论快照注入 {specVerdict, qualityVerdict, caught:[{item,result,note}]}；
 *                                //   缺省自动采（collectMainlineLightConclusion）
 *   })
 * 建议挂点：阶段完成门升档检查点（escalateCeremonyTierAtGate）之后 fire-and-forget 调用
 * （不 await 阻塞门判定亦可用——返回值只用于日志，任何 {ok:false}/{skipped} 形态都不是错误）。
 *
 * 前置校验两项硬条件（acceptance）：① .runtime/ceremony-tier-<change>.json 当前档 ∈ {S0, S1}；
 * ② local.yaml ceremony.shadow ≠ false（task-05 readCeremonyLocalConfig 契约，缺省 true）。
 * 不满足 → skip 留痕（对照账 skips 段）+ {ok:true, skipped:true}，不报错不阻断主线。
 *
 * 只记账不阻断（FR-04）：本函数永不抛（异常吞掉留 warning 日志）；影子 verdict / 影子结论
 * 不进入任何主线 gate、verify、archive 判定面——对照数据只落 stage-reviews-shadow/ 命名空间。
 *
 * @returns {Promise<{ok: boolean, shadow: true, ...}>}
 */
export async function dispatchShadowReview(opts = {}) {
  const {
    mode = 'create', cwd = process.cwd(), specBase, changeName, stage,
    client, probe, budgetUsd, stallMs, mainline,
  } = opts
  try {
    if (!specBase || !changeName) return { ok: false, shadow: true, reason: '缺少 specBase/changeName' }
    const cfg = readReviewDispatchConfig(cwd)
    const budget = typeof budgetUsd === 'number' && budgetUsd > 0 ? budgetUsd : cfg.budget_usd
    const stall = typeof stallMs === 'number' && stallMs > 0 ? stallMs : cfg.stall_ms
    const runtimeRoot = join(specBase, '.runtime')

    if (mode === 'kill') {
      const rec = readShadowRecord(specBase, changeName)
      if (rec) {
        await mutateShadowLedger(runtimeRoot, (ledger) => {
          const e = ledger.entries.find((x) => x && x.shadowRunId === rec.shadowRunId)
          if (e && e.state !== 'completed') {
            e.state = 'failed'
            e.failReason = `人工 kill（影子在途放弃——平台 mission ${rec.missionId} 处置权在人）`
          }
        })
      }
      clearShadowRecord(specBase, changeName)
      return { ok: true, shadow: true, killedLocally: true, platformHint: rec ? `影子在途记录已清；平台侧 mission ${rec.missionId} 请在平台 UI 处置。` : '无影子在途记录（已清或从未派发）。' }
    }

    if (mode === 'create') {
      if (!stage || !STAGE_MAIN_DOC[stage]) return { ok: false, shadow: true, reason: `stage 必填 ∈ ${Object.keys(STAGE_MAIN_DOC).join('|')}` }
      const tierDoc = readCeremonyTierForShadow(runtimeRoot, changeName)
      const skip = async (reason) => {
        await appendShadowLedgerSkip(runtimeRoot, { change: changeName, stage, tier: tierDoc ? tierDoc.tier : null, reason })
        return { ok: true, shadow: true, skipped: true, reason }
      }
      // 前置⓪：形态免评审门（2026-11-21-shadow-dispatch-form-respect，用户裁决「形态压过旁路+保留」）：
      // 声明 --no-review（review_force=false）/ --turbo（turbo=true）的 thin 变更，收口影子不再派发——
      // 用户对评审形态的显式选择压过旁路对照数据采集（主会话如实报告「不派平台评审」时，任何通道
      // 含数据采集旁路都不派）。留痕归因 form-review-exempt；flow-state 缺失（run 跑道）/损坏 →
      // readFlowState fail-soft 返 null 不命中，既有链零改动；review_force=true 强制档不豁免。
      const formState = readFlowState(join(specBase, 'changes', changeName))
      if (formState && (formState.review_force === false || formState.turbo === true)) {
        const formDesc = formState.turbo === true ? '--turbo（turbo: true）' : '--no-review（review_force: false）'
        return skip(`form-review-exempt（变更声明免评审形态 ${formDesc}——形态压过旁路，不派影子对照）`)
      }
      // 前置①：档位 ∈ S0/S1（task-03 档位文件契约；无档位文件 = 未定价变更，不开影子）
      if (!tierDoc) return skip('tier-file-missing（.runtime/ceremony-tier-<change>.json 不存在——影子派发只对已定价的轻档变更开跑）')
      if (!SHADOW_LIGHT_TIERS.includes(tierDoc.tier)) return skip(`tier-not-light（当前档 ${tierDoc.tier}——影子派发只覆盖 S0/S1 轻档，S2/S3 本就是重仪式）`)
      // 前置②：ceremony.shadow ≠ false（task-05 readCeremonyLocalConfig；动态 import 防静态环）
      const { readCeremonyLocalConfig } = await import('./run/prompt.js')
      const ceremony = readCeremonyLocalConfig(cwd)
      if (ceremony && ceremony.shadow === false) return skip('shadow-off（local.yaml ceremony.shadow: off——轻仪已转正，影子期关闭）')
      // 幂等闸（影子记录独立文件，与主线派发并行不互斥）
      const cur = readShadowRecord(specBase, changeName)
      if (cur && (cur.state === 'in-flight' || cur.state === 'dispatching')) {
        return { ok: false, shadow: true, reason: `已有在途影子派发（mission ${cur.missionId}，state ${cur.state}）`, existing: cur }
      }
      if (!client || !client.probeDaemon) {
        return skip('platform-client-missing（影子派发复用 platform 通道；agent-tool/host-mcp 是宿主侧通道 CLI 无法自动派发——宿主可自行派重仪式对照，结论不入本账）')
      }
      const probeFn = probe || (await import('./dispatch/probe.js')).probeSillyHub
      const pr = await probeFn({ client, worktreePath: null, cwd })
      if (!pr || pr.available !== true) {
        return skip(`platform-unavailable（${pr && pr.reason ? pr.reason : 'probe 异常'}——影子链路不渲染交互式降级指引，静默记账）`)
      }
      // 主线轻仪结论快照（派发时点定妆；调用方可经 mainline 注入覆盖自动采集）
      const mainlineSnapshot = mainline && typeof mainline === 'object'
        ? { source: 'caller-injected', specVerdict: String(mainline.specVerdict || ''), qualityVerdict: String(mainline.qualityVerdict || ''), caught: extractCaughtItems({ checklist: mainline.caught }) }
        : await collectMainlineLightConclusion(runtimeRoot, stage, changeName)
      // 影子 runId 独立生成（R-06 隔离通道②：绝不读写主线 marker / stageReviewMarkerPath）
      const shadowRunId = generateShadowReviewRunId()
      const changeDir = join(specBase, 'changes', changeName)
      const book = buildReviewerTaskBook({ stage, changeDir, reviewRunId: shadowRunId, channelPriority: readReviewChannelPriority(cwd), probeLines: probeLinesForThick(specBase) })
      const workerPrompt = book.workerPrompt + '\n（影子审查：本结论将由 CLI 回收到 stage-reviews-shadow/ 独立命名空间做轻/重对照记账，不影响主线任何判定。）\n'
      // objective「[影子审查] 」前缀（D-001）：会话页卡片名称取 objective、类型标签取 kind——
      // kind 复用 'review' 不扩平台枚举，靠前缀与正式评审卡区分；workerPrompt 不加前缀。
      const objective = `[影子审查] ${book.objective}`
      // 展示锚点（env 缺失 → null 不传，回退现状；与厚道 create / 薄道 inline 同源）
      const origin = originAnchorFromEnv('review')
      const mission = await client.createMission({ objective, orchestrationMode: 'external', budgetUsd: budget, ...(origin || {}) })
      const missionId = mission && mission.missionId
      if (!missionId) return skip('create-mission-no-id（平台未返回 missionId）')
      const cr = createShadowRecord(specBase, changeName, {
        change: changeName, stage, shadow: true, missionId, workerId: null, state: 'dispatching',
        createdAt: new Date().toISOString(), lastState: 'dispatching', lastStateAt: Date.now(), shadowRunId,
      })
      if (!cr.created) {
        return { ok: false, shadow: true, reason: '并发双开被拒（O_EXCL，影子记录）', existing: cr.existing }
      }
      let worker = null
      try {
        worker = await client.dispatchWorker({
          missionId, objective, readOnly: true,
          worktreePath: cwd, workerPrompt,
        })
      } catch (e) {
        updateShadowRecord(specBase, changeName, { state: 'abandoned', errorCode: 'dispatch_worker_threw' })
        await mutateShadowLedger(runtimeRoot, (ledger) => {
          ledger.entries.push({
            id: shadowRunId, change: changeName, stage, tier: tierDoc.tier, shadowRunId,
            at: new Date().toISOString(), state: 'abandoned', failReason: `dispatch_worker 异常: ${e && e.message ? e.message : String(e)}`,
            mainline: mainlineSnapshot,
          })
        })
        clearShadowRecord(specBase, changeName)
        console.warn(`[sillyspec] 影子派发失败（只记账不阻断）: dispatch_worker 异常 ${e && e.message ? e.message : String(e)}`)
        return { ok: false, shadow: true, reason: 'dispatch_worker 异常（已记对照账 abandoned）' }
      }
      const workerId = worker && worker.workerId
      if (!workerId) {
        updateShadowRecord(specBase, changeName, { state: 'abandoned', errorCode: 'no_worker_id' })
        await mutateShadowLedger(runtimeRoot, (ledger) => {
          ledger.entries.push({
            id: shadowRunId, change: changeName, stage, tier: tierDoc.tier, shadowRunId,
            at: new Date().toISOString(), state: 'abandoned', failReason: 'dispatch_worker 未返回 workerId',
            mainline: mainlineSnapshot,
          })
        })
        clearShadowRecord(specBase, changeName)
        return { ok: false, shadow: true, reason: 'dispatch_worker 未返回 workerId（已记对照账 abandoned）' }
      }
      updateShadowRecord(specBase, changeName, { workerId, state: 'in-flight', lastState: 'queued', lastStateAt: Date.now() })
      // 对照账登记（in-flight 态——回收时补影子结论与 catch 差异）
      await mutateShadowLedger(runtimeRoot, (ledger) => {
        ledger.entries.push({
          id: shadowRunId, change: changeName, stage, tier: tierDoc.tier, shadowRunId,
          at: new Date().toISOString(), state: 'in-flight',
          missionId, mainline: mainlineSnapshot,
        })
      })
      return {
        ok: true, shadow: true, missionId, workerId, shadowRunId,
        nextStep: '影子派发 fire-and-forget：只记账不阻断——status 回收随主线检查点顺带跑（dispatchShadowReview mode="status"）或由 doctor 影子对照维度报告在途。',
      }
    }

    if (mode === 'status') {
      const rec = readShadowRecord(specBase, changeName)
      if (!rec) return { ok: false, shadow: true, reason: '无影子在途记录——先 create。' }
      if (!client || !client.listWorkers) return { ok: false, shadow: true, reason: 'client 未注入' }
      const workers = await client.listWorkers(rec.missionId)
      const w = Array.isArray(workers) ? workers.find((x) => x && (x.id === rec.workerId || x.worker_id === rec.workerId)) : null
      const st = w ? String(w.status || '') : 'unknown'
      const statusLine = `影子 mission ${rec.missionId} worker ${rec.workerId}: ${st}`
      if (w && st && st !== rec.lastState) {
        updateShadowRecord(specBase, changeName, { lastState: st, lastStateAt: Date.now() })
        rec.lastState = st; rec.lastStateAt = Date.now()
      }
      if (st === 'completed') {
        const gr = await client.getWorkerResult({ missionId: rec.missionId, workerId: rec.workerId })
        // 通道③同步受益（answer 正文——主线同款；影子 accounting-only 不加 salvage 交互面）
        const review = extractReviewFromArtifacts(gr && gr.artifacts, gr && gr.answer)
        if (!review) {
          await mutateShadowLedger(runtimeRoot, (ledger) => {
            const e = ledger.entries.find((x) => x && x.shadowRunId === rec.shadowRunId)
            if (e && e.state !== 'completed') { e.state = 'failed'; e.failReason = 'completed-no-artifact（worker completed 但 artifacts 提取不到 review JSON）' }
          })
          clearShadowRecord(specBase, changeName)
          return { ok: false, shadow: true, state: 'completed-no-artifact', statusLine, accountingOnly: true }
        }
        const mainDocPath = join(specBase, 'changes', changeName, STAGE_MAIN_DOC[rec.stage] || 'design.md')
        const p = persistShadowStageReview({
          runtimeRoot, stage: rec.stage, changeName, shadowRunId: rec.shadowRunId,
          reviewObj: review, missionId: rec.missionId, mainDocPath,
        })
        // 对照账补全：影子重仪式结论 + catch 差异（漏检 = 影子抓到而主线轻仪没抓到）
        await mutateShadowLedger(runtimeRoot, (ledger) => {
          const e = ledger.entries.find((x) => x && x.shadowRunId === rec.shadowRunId)
          if (!e) return
          const shadowCaught = extractCaughtItems(review)
          const mainlineCaught = e.mainline && Array.isArray(e.mainline.caught) ? e.mainline.caught : []
          const mainKeys = new Set(mainlineCaught.map((c) => normalizeShadowItemKey(c.item)))
          const missedByLight = shadowCaught
            .filter((c) => !mainKeys.has(normalizeShadowItemKey(c.item)))
            .map((c) => ({ item: c.item, result: c.result, note: c.note }))
          const shadowFailed = review.specVerdict === 'fail' || review.qualityVerdict === 'fail'
          const lightFailed = (e.mainline && (e.mainline.specVerdict === 'fail' || e.mainline.qualityVerdict === 'fail')) || false
          e.state = p.ok ? 'completed' : 'bad-review'
          e.completedAt = new Date().toISOString()
          e.shadow = {
            specVerdict: String(review.specVerdict || ''), qualityVerdict: String(review.qualityVerdict || ''),
            caught: shadowCaught,
          }
          e.diff = {
            missedByLight,
            shadowFailed,
            lightFailed,
            verdictDelta: shadowFailed && !lightFailed,
          }
          e.reviewPath = p.ok ? p.reviewPath : p.rawPath
          if (!p.ok) e.schemaErrors = p.errors
        })
        clearShadowRecord(specBase, changeName)
        return {
          ok: p.ok, shadow: true, state: p.ok ? 'completed' : 'bad-review', statusLine,
          reviewPath: p.reviewPath || p.rawPath, verdict: `${review.specVerdict}/${review.qualityVerdict}`,
          errors: p.errors, accountingOnly: true,
        }
      }
      if (st === 'failed' || st === 'killed') {
        await mutateShadowLedger(runtimeRoot, (ledger) => {
          const e = ledger.entries.find((x) => x && x.shadowRunId === rec.shadowRunId)
          if (e && e.state !== 'completed') { e.state = 'failed'; e.failReason = `worker 终态 ${st}` }
        })
        clearShadowRecord(specBase, changeName)
        return { ok: false, shadow: true, state: st, statusLine, accountingOnly: true }
      }
      const stallInfo = detectStall(rec, Date.now(), stall)
      return {
        ok: true, shadow: true, state: st || 'in-flight', statusLine,
        stalled: stallInfo.stalled, stallHint: stallInfo.hint, accountingOnly: true,
      }
    }

    return { ok: false, shadow: true, reason: `未知 mode: ${mode}` }
  } catch (e) {
    // fire-and-forget 兜底：影子链路任何异常吞掉留 warning，绝不向主线抛（FR-04 只记账不阻断）
    console.warn(`[sillyspec] 影子派发异常（只记账不阻断）: ${e && e.message ? e.message : String(e)}`)
    return { ok: false, shadow: true, reason: `影子派发异常: ${e && e.message ? e.message : String(e)}` }
  }
}

// task-06 消费契约预留（配置读取在该 task 落地；此处常量为缺省值单一来源）
const DEFAULT_REVIEW_DISPATCH_CONFIG = { budget_usd: 1.0, stall_ms: 900_000, timeout_ms: 0 }
/** 厚档任务书探针装配（2026-10-12-review-probe-injection）：失败/未配置返回 null（零注入零阻断）。 */
function probeLinesForThick(specBase) {
  try {
    const { lines, warnings } = assembleProbeLinesForScope(specBase, 'thick')
    for (const w of warnings) console.warn(`⚠️ review_probes：${w}`)
    return lines.length > 0 ? lines : null
  } catch { return null }
}

export function readReviewDispatchConfig(cwd) {
  try {
    const p = join(cwd || process.cwd(), '.sillyspec', 'local.yaml')
    if (!existsSync(p)) return { ...DEFAULT_REVIEW_DISPATCH_CONFIG }
    const doc = jsYaml.load(readFileSync(p, 'utf8'))
    const rd = doc && typeof doc === 'object' && doc.review_dispatch && typeof doc.review_dispatch === 'object' ? doc.review_dispatch : {}
    const num = (v, dflt) => (typeof v === 'number' && v >= 0 ? v : dflt)
    return {
      budget_usd: num(rd.budget_usd, DEFAULT_REVIEW_DISPATCH_CONFIG.budget_usd),
      stall_ms: num(rd.stall_ms, DEFAULT_REVIEW_DISPATCH_CONFIG.stall_ms),
      timeout_ms: num(rd.timeout_ms, DEFAULT_REVIEW_DISPATCH_CONFIG.timeout_ms),
    }
  } catch { return { ...DEFAULT_REVIEW_DISPATCH_CONFIG } }
}

// ── P0-2 FR-04 评审派发幂等（2026-12-30-closure-no-rework-on-declaration-drift）──
// 派发 ID 由材料指纹（change + HEAD + design 摘要 + 补丁指纹 + 任务书要求指纹）× generation
// 确定性派生（替代每次 randomUUID）——同材料等待期间重入复用同一有效 ID；显式重派 / 取消 /
// 材料变化 / 过期才 generation+1 生成新 ID 并把旧派发入 history。写路径经独占锁文件串行化，
// 同材料并发重入算得同一 ID 且记录幂等。validateRealReviewEvidence 增派发状态校验（仅 active
// 可首次消费；consumed 仅允许既有证据复核；superseded/cancelled/expired 一律拒收隔离）。

export const REVIEW_DISPATCH_TTL_DEFAULT_HOURS = 24

/** local.yaml 可选键 review_dispatch_ttl_hours（正整数小时；缺省/坏值 fail-soft 回缺省 24h）。 */
export function resolveReviewDispatchTtlMs(yamlText = '') {
  const m = /^\s*review_dispatch_ttl_hours\s*:\s*(\d+)\s*$/m.exec(String(yamlText || ''))
  const h = m ? Number(m[1]) : NaN
  const hours = Number.isFinite(h) && h > 0 ? h : REVIEW_DISPATCH_TTL_DEFAULT_HOURS
  return hours * 3600 * 1000
}

/** 确定性派发 ID（UUID 形态的 sha256 截取；同一 materialKey+generation 恒等）。 */
export function reviewDispatchIdFor(materialKey, generation = 0) {
  const hex = createHash('sha256').update(`sillyspec-review-dispatch\n${materialKey}\n${generation}`, 'utf8').digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

/**
 * 派发决策纯函数（不写盘；由调用方在锁内消费并写回 flow-state）。
 * @param {{
 *   existing?: object|null, history?: Array|null, materialKey: string,
 *   head?: string|null, designSha256?: string|null, patchFingerprint?: string|null, requirementsSha256?: string|null,
 *   explicitRedispatch?: boolean, cancel?: boolean, ttlMs?: number, nowMs?: number,
 * }} args
 * @returns {{ action: string, id: string|null, state: string|null, dispatch: object|null, history: Array, changed: boolean, reason: string|null }}
 */
export function planReviewDispatch({
  existing = null, history = null, materialKey = '',
  head = null, designSha256 = null, patchFingerprint = null, requirementsSha256 = null,
  contentFingerprint = null, contentFields = null,
  explicitRedispatch = false, cancel = false,
  ttlMs = REVIEW_DISPATCH_TTL_DEFAULT_HOURS * 3600 * 1000,
  nowMs = Date.now(),
} = {}) {
  const nowIso = new Date(nowMs).toISOString()
  const hist = Array.isArray(history) ? [...history] : []
  const ex = existing && typeof existing === 'object' && existing.id ? existing : null
  const exState = ex ? (ex.state || 'active') : null
  if (cancel) {
    if (!ex || exState !== 'active') {
      return { action: 'cancel_noop', id: ex ? ex.id : null, state: exState, dispatch: ex, history: hist, changed: false, reason: null }
    }
    const cancelled = { ...ex, state: 'cancelled', cancelled_at: nowIso }
    hist.push({ id: ex.id, state: 'cancelled', material_key: ex.material_key || null, generation: ex.generation ?? 0, issued_at: ex.issued_at || null, superseded_at: nowIso, reason: 'cancelled', ...(ex.review_content_fingerprint ? { review_content_fingerprint: ex.review_content_fingerprint } : {}) })
    while (hist.length > 50) hist.shift()
    return { action: 'cancelled', id: ex.id, state: 'cancelled', dispatch: cancelled, history: hist, changed: true, reason: 'cancelled' }
  }
  const exActive = Boolean(ex && exState === 'active')
  const exExpired = Boolean(ex && ex.expires_at && Number.isFinite(Date.parse(ex.expires_at)) && Date.parse(ex.expires_at) <= nowMs)
  const sameMaterial = Boolean(ex && typeof ex.material_key === 'string' && ex.material_key === materialKey)
  if (exActive && sameMaterial && !exExpired && !explicitRedispatch) {
    return { action: 'reused', id: ex.id, state: 'active', dispatch: ex, history: hist, changed: false, reason: null }
  }
  // FR-04（2026-12-30-review-fingerprint-idempotency）：同一评审内容指纹已被自动判失效（superseded/expired，
  // 非显式重派）累计 ≥ MAX_SAME_CONTENT_AUTO_DISPATCH 次时停止自动派发——不生成新派发、不改 state，
  // 交调用方输出「内容未变化」差异与人工处置指引；显式 --redispatch-review 不受限。
  if (ex && !explicitRedispatch && typeof contentFingerprint === 'string' && contentFingerprint
    && ex.review_content_fingerprint === contentFingerprint) {
    const isAutoInvalid = (st, r) => (st === 'expired' || st === 'superseded') && r !== 'explicit_redispatch' && r !== 'cancelled'
    const histAuto = hist.filter((h) => h && h.review_content_fingerprint === contentFingerprint && isAutoInvalid(h.state, h.reason)).length
    const existingAuto = (exActive && exExpired) || isAutoInvalid(exState, ex.rotated_reason || null)
    const autoInvalidCount = histAuto + (existingAuto ? 1 : 0)
    if (autoInvalidCount >= MAX_SAME_CONTENT_AUTO_DISPATCH) {
      return { action: 'halted_same_content', id: ex.id, state: exState, dispatch: ex, history: hist, changed: false, halted: true, reason: 'same_content_auto_invalid', autoInvalidCount }
    }
  }
  let reason = 'created'
  if (ex) {
    if (explicitRedispatch) reason = 'explicit_redispatch'
    else if (exState !== 'active') reason = `after_${exState}`
    else if (!sameMaterial) reason = 'material_changed'
    else if (exExpired) reason = 'expired'
    else reason = 'rotated'
  }
  const generation = ex ? (Number.isInteger(ex.generation) ? ex.generation : 0) + 1 : 0
  const id = reviewDispatchIdFor(materialKey, generation)
  const expiresAt = new Date(nowMs + ttlMs).toISOString()
  const dispatch = {
    id, state: 'active', generation, material_key: materialKey,
    design_sha256: designSha256, patch_fingerprint: patchFingerprint, head,
    requirements_sha256: requirementsSha256,
    ...(typeof contentFingerprint === 'string' && contentFingerprint ? { review_content_fingerprint: contentFingerprint } : {}),
    ...(contentFields && typeof contentFields === 'object' ? { review_content_fields: contentFields } : {}),
    issued_at: nowIso, expires_at: expiresAt,
    rotated_reason: ex ? reason : null,
  }
  if (ex) {
    const oldState = reason === 'expired' ? 'expired' : 'superseded'
    hist.push({ id: ex.id, state: oldState, material_key: ex.material_key || null, generation: ex.generation ?? 0, issued_at: ex.issued_at || null, superseded_at: nowIso, reason, ...((ex.review_content_fingerprint || contentFingerprint) ? { review_content_fingerprint: ex.review_content_fingerprint || contentFingerprint } : {}) })
    while (hist.length > 50) hist.shift()
  }
  return { action: ex ? `rotated:${reason}` : 'created', id, state: 'active', dispatch, history: hist, changed: true, reason: ex ? reason : null }
}

/**
 * 评审派发幂等入口（锁内 读→决策→写）：相同有效材料等待期间重入复用同一 active 派发 ID；
 * 显式重派 / 取消 / 材料变化 / 过期才 generation+1 换新 ID 并写 history。
 * 调用方注入 readState/writeState（本模块不直接读写 flow-state，保持可测与低耦合）。
 * @param {{ changeDir: string, readState: () => object, writeState: (dec: object) => void } & Parameters<typeof planReviewDispatch>[0]} opts
 */
export function ensureReviewDispatch({ changeDir, readState, writeState, ...planOpts } = {}) {
  return withReviewDispatchLock(changeDir, () => {
    const cur = (typeof readState === 'function' ? readState() : null) || {}
    const dec = planReviewDispatch({
      ...planOpts,
      existing: cur.review_dispatch || null,
      history: cur.review_dispatch_history || [],
    })
    if (dec.action !== 'reused' && dec.changed && typeof writeState === 'function') writeState(dec)
    return dec
  })
}

/**
 * 派发记录写路径独占锁（.review-dispatch.lock，O_EXCL 原子创建 + mtime 陈旧回收，同步退避等待）。
 * 保证并发重入的「读-决策-写」串行化；同材料算得同一确定性 ID 且写记录幂等、只产生一条 active。
 */
export function withReviewDispatchLock(changeDir, fn, { staleMs = 30_000, waitMs = 3_000 } = {}) {
  const lockPath = join(changeDir, '.review-dispatch.lock')
  const deadline = Date.now() + waitMs
  let fd = null
  for (;;) {
    try {
      fd = openSync(lockPath, 'wx')
      try { writeSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() })) } catch { /* 内容 best-effort */ }
      break
    } catch (e) {
      if (!(e && (e.code === 'EEXIST' || e.code === 'EPERM'))) throw e
      try {
        const st = statSync(lockPath)
        if (Date.now() - st.mtimeMs > staleMs) { try { unlinkSync(lockPath) } catch { /* race */ } ; continue }
      } catch { continue /* 锁刚被释放 → 立即重试 */ }
      if (Date.now() > deadline) throw new Error(`review_dispatch_lock_timeout: ${lockPath}`)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
    }
  }
  try {
    return fn()
  } finally {
    try { if (fd != null) closeSync(fd) } catch { /* close best-effort */ }
    try { unlinkSync(lockPath) } catch { /* release best-effort */ }
  }
}
