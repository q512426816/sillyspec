/**
 * SillySpec Task Review — execute 阶段任务级评审（Task Review 层已于 2026-09-26 退役）
 *
 * 退役后本模块保留导出作兼容读侧：review.json 格式校验、历史回放、backfill-reviews 手动命令与
 * 归档完成度读侧（显式 verdict 的读取/展示）。execute --done 不再要求 review.json，也不自动补
 * cannot_verify 草稿（generateTaskReviewDrafts 仅保留作 backfill-reviews 手动入口）。
 * 归档完成度真相源已改为确定性证据（见 summarizeTaskCompletion）。
 *
 * 目录结构：
 *   .sillyspec/.runtime/execute-runs/<runId>/tasks/<taskId>/review.json
 */

import { existsSync, readFileSync, mkdirSync, writeFileSync, readdirSync, statSync } from 'fs'
import { runtimeStatePath } from './runtime-paths.js'
import { join, resolve, basename, dirname } from 'path'
import { execFileSync } from 'child_process'
import { git, unquoteGitPath } from './git-helper.js'
import { pathMatches } from './change-list.js'
import { parseAllowedPaths, parseRepo, parseBaseCommit, parseHeadCommit } from './stages/plan-postcheck.js'
import { resolveVerifyChangedFiles } from './verify-postcheck.js'
import { splitOwnVsForeignDiffFiles, COMMIT_LOG_ARGS, parseCommitLog, partitionCommitsByOwnership, changesDirPrefixFor } from './foreign-declared.js'
import { pairTaskTokensToChange } from './sentinel-assertions.js'
import { readFlowState, isMicroAutoTicked } from './flow-state.js'
import { WorktreeManager } from './worktree.js'
import { resolveRuntimeRoot } from './run/shared.js'
import { DB } from './db.js'
// 锚点解析单源（2026-12-28-mm-t3-worktree-evidence task-04）：task-review 不授权读 evidenceBase；
// 锚点链统一为 baselineCommit > actualBaseHash > baseHash（原内联缺 actualBaseHash 档，口径对齐）
import { resolveWorktreeBase } from './worktree-evidence.js'

// ── review.json schema version ──
//
// design §7.4 / R-07：task-review 的 review.json schemaVersion 1→2（新增可选 repo 字段），
// 旧 v1（无 repo）向后兼容视 'main'，不阻断既有 change archive。
//
// 关于常量与"1→2"：REVIEW_SCHEMA_VERSION 常量被 stage-review.js（文档型阶段评审）共享——
// stage-review.test.mjs:358 + register.test.mjs:40 断言其值 === 1，且 stage-review.js 不在本次
// 变更的 allowed_paths 内。两个 schema（task code-review / stage doc-review）逻辑独立，但历史共享
// 同一常量。本期保持 REVIEW_SCHEMA_VERSION=1 作 stage-review 写侧默认值（不破坏 stage-review），
// 同时用 REVIEW_SCHEMA_VERSIONS_ACCEPTED=[1,2] 表达"读侧接受两版"——validateReviewSchema 兼容 v1/v2，
// 跨仓 task 写 review.json 可用 v2 带 repo 字段，单仓/旧 change 仍用 v1。后续可拆分 stage-review 专用
// 常量，本期遵循 allowed_paths 约束不扩散到 stage-review.js。
export const REVIEW_SCHEMA_VERSION = 1

/**
 * review.json 写入溯源戳（坑 review-json-mystery-overwrite，2026-09-12 驾驭第十七批①，
 * 用户实证 task-04 review 被覆写成空壳、gate 报零改动伪造重写恢复——四个 writer 均有
 * 覆盖守卫，无堆栈钉不死覆写者）：每次写入附 writtenBy（写入通道 + PID）+ writtenAt，
 * emptyDiff 伪造 error 直显两字段——下次复现自曝身份，事后可归因。
 */
function reviewProvenanceStamp(channel) {
  return { writtenBy: `${channel}#pid${process.pid}`, writtenAt: new Date().toISOString() }
}
const REVIEW_SCHEMA_VERSIONS_ACCEPTED = [1, 2]
// repo 缺省值（review.repo / task 卡 repo 缺省时统一按 'main' 处理）。design §7.2 / §7.4。
const DEFAULT_REPO_KEY = 'main'

/**
 * 规范化 review.repo / task 卡 repo 字段为有效 repoKey。
 * 缺省 / 非字符串 / 空串 → 'main'（向后兼容旧 v1 review + 无 repo 声明的单仓 task）。
 * @param {any} repo
 * @returns {string}
 */
export function normalizeRepoKey(repo) {
  if (typeof repo !== 'string' || repo.trim() === '') return DEFAULT_REPO_KEY
  return repo.trim()
}

// ── 合法 verdict 枚举 ──
export const VALID_VERDICTS = ['pass', 'fail', 'cannot_verify']

/**
 * 解析 tasks.md/plan.md 中的任务行（id + 勾选态，文档序去重）。
 * @param {string} planContent
 * @returns {Array<{id:string, checked:boolean}>}
 */
function parseTaskRows(planContent) {
  if (!planContent) return []
  const rows = []
  const seen = new Set()
  const re = /^\s*[-*]\s*\[([ xX])\]\s*task-(\d+)/gm
  let m
  while ((m = re.exec(String(planContent))) !== null) {
    const id = `task-${m[2].padStart(2, '0')}`
    if (seen.has(id)) continue
    seen.add(id)
    rows.push({ id, checked: m[1].toLowerCase() === 'x' })
  }
  return rows
}

/**
 * 解析 plan.md 中的 task 列表
 * @param {string} planContent - plan.md 文件内容
 * @returns {string[]} task id 列表，如 ['task-01', 'task-02']
 */
function parseTaskIdsFromPlan(planContent) {
  return parseTaskRows(planContent).map(r => r.id).sort()
}

/**
 * 读取 JSONL 侧车里的 task 清单（task-ticks.jsonl / task-evidence.jsonl）。
 * 坏行/缺文件/读失败按空（fail-safe，不抛）。
 * @param {string} filePath
 * @returns {Set<string>} 归一的 task-NN 集合
 */
function readJsonlTaskSet(filePath) {
  const out = new Set()
  try {
    if (!existsSync(filePath)) return out
    for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
      const t = line.trim()
      if (!t) continue
      try {
        const obj = JSON.parse(t)
        const raw = typeof obj?.task === 'string' ? obj.task.trim() : ''
        const m = /^task-(\d+)$/.exec(raw)
        if (m) out.add(`task-${String(Number(m[1])).padStart(2, '0')}`)
      } catch { /* 坏行忽略 */ }
    }
  } catch { /* 读取失败按空 */ }
  return out
}

/**
 * review.json 是否为 generateTaskReviewDrafts 自动草稿（cannot_verify 兜底草稿，已退役任务评审层残留）。
 * 显式 CLI 写入（writeTaskReview / adopt 通道）一律不算草稿（与 isExplicitReviewWrite 同口径）。
 * @param {object|null} review
 * @returns {boolean}
 */
function isReviewDraft(review) {
  if (!review || typeof review !== 'object') return false
  if (isExplicitReviewWrite(review)) return false
  if (typeof review.writtenBy === 'string' && review.writtenBy.startsWith('generateTaskReviewDrafts')) return true
  return typeof review.reviewerNotes === 'string' && review.reviewerNotes.includes('auto-generated draft')
}

/**
 * 提交 task token 完成证据（确定性证据之一）：baseline..HEAD 内归属本变更的提交 × 任务配对。
 * 复用哨兵/代勾同一套判定（foreign-declared partitionCommitsByOwnership + sentinel-assertions
 * pairTaskTokensToChange），口径零漂移。git 不可用/无基线/异常 → 空集 + scanned=false（fail-safe）。
 * @param {{ cwd?: string|null, changeName?: string, specBase?: string, baseline?: string }} opts
 * @returns {{ tasks: Set<string>, scanned: boolean, reason: string }}
 */
function collectCommitTaskEvidence({ cwd, changeName, specBase, baseline }) {
  const tasks = new Set()
  if (!cwd) return { tasks, scanned: false, reason: '无 cwd' }
  if (!baseline) return { tasks, scanned: false, reason: '无 baseline_commit（flow-state）' }
  try {
    const logText = git(cwd, [...COMMIT_LOG_ARGS, `${baseline}..HEAD`], { trim: false })
    if (!logText || !String(logText).trim()) return { tasks, scanned: true, reason: '' }
    const commits = parseCommitLog(logText)
    const prefix = changesDirPrefixFor(cwd, specBase)
    const { own } = partitionCommitsByOwnership(commits, changeName, prefix)
    for (const c of own) {
      for (const t of pairTaskTokensToChange(c, changeName, prefix)) tasks.add(t)
    }
    return { tasks, scanned: true, reason: '' }
  } catch (e) {
    return { tasks, scanned: false, reason: `git log 失败: ${(e && e.message) || e}` }
  }
}

/**
 * 汇总变更的任务完成度 —— archive「任务完成度判定」的确定性真相源。
 *
 * 口径（2027-01-01-archive-taskreview-legacy）：以确定性证据为准——tasks.md 每格勾选 [x]
 * 且具备任一完成证据才算完成：
 *   - task-ticks.jsonl / task-evidence.jsonl 侧车（task tick 留痕）
 *   - 本变更归属提交的 task token 配对（baseline..HEAD，复用哨兵口径）
 *   - 显式 review.json verdict 非 fail（pass / cannot_verify；fail 仍判未通过）
 *   - micro 自动翻格闸门（flow-state isMicroAutoTicked：verify 回执 = 该 gate run）
 * review.json 的 cannot_verify 自动草稿（generateTaskReviewDrafts 产物）仅作信息注记——不要求
 * 派子代理复核、不计 pending、不阻断归档（Task Review 层已退役，草稿属残留）。
 * 失败/缺失 review.json 不再是待办：无 review.json 时按上述确定性证据判定即可。
 *
 * fail-safe：无 plan/tasks → no-plan；无 task 行 → no-tasks；任何异常不抛。
 *
 * @param {{ changeDir: string, runtimeRoot: string, changeName: string, cwd?: string|null }} opts
 * @returns {{ source: string, total: number, completed: number, pending: Array<{id:string,reason:string}>, report: string, runId?: string|null, cannotVerify?: number, cannotVerifyDrafts?: number }}
 *   source: 'task-evidence'（确定性证据）/ 'no-plan' / 'no-tasks'
 *   report: 人类可读报告，供 prompt {TASK_COMPLETION_REPORT} 注入
 */
export function summarizeTaskCompletion({ changeDir, runtimeRoot, changeName, cwd = null }) {
  const noPlan = {
    source: 'no-plan', total: 0, completed: 0, pending: [],
    report: '⚠️ 未找到 plan.md/tasks.md，无法计算任务完成度。请确认变更目录完整。'
  }
  if (!changeDir) return noPlan

  // 2026-08-20-task-truth-unify：任务清单唯一真相在 tasks.md，优先读注册表；plan.md 回退
  // （旧归档变更兼容读侧——新契约 plan.md 为纯 ID 引用行，无 checkbox 可解析）
  const planPath = join(changeDir, 'plan.md')
  const tasksPath = join(changeDir, 'tasks.md')
  let planContent = null
  if (existsSync(tasksPath)) planContent = readFileSync(tasksPath, 'utf8')
  else if (existsSync(planPath)) planContent = readFileSync(planPath, 'utf8')
  else return noPlan

  const rows = parseTaskRows(planContent)
  if (rows.length === 0) {
    return { source: 'no-tasks', total: 0, completed: 0, pending: [],
      report: '⚠️ tasks.md 未解析出任何 task-NN 条目（任务注册表可能未按规范写 checkbox 列表）。' }
  }
  const taskIds = rows.map(r => r.id)
  const specBase = dirname(dirname(changeDir))

  // ── 确定性完成证据采集 ──
  const tickEvidence = readJsonlTaskSet(join(changeDir, 'task-ticks.jsonl'))
  const statedEvidence = readJsonlTaskSet(join(changeDir, 'task-evidence.jsonl'))
  let flowState = null
  try { flowState = readFlowState(changeDir) } catch { flowState = null }
  let microGate = false
  try { microGate = isMicroAutoTicked(flowState) } catch { microGate = false }
  const baseline = flowState && typeof flowState.baseline_commit === 'string' ? flowState.baseline_commit.trim() : ''
  const commitEvidence = collectCommitTaskEvidence({ cwd, changeName, specBase, baseline })

  // review.json 读侧（信息注记 + 显式 verdict 证据）：runId 归属化解析（坑 worktree-cleanup-marker-chain）
  const resolved = resolveExecuteRunForChange({ runtimeRoot, changeName, taskIds })
  const runId = resolved ? resolved.runId : null
  if (resolved && resolved.relocated) {
    console.warn(`[sillyspec] execute run 归属修正：marker 指向的 run 对变更 ${changeName} 零覆盖，改用 ${resolved.origin === 'stamp' ? 'change 戳' : '覆盖度'}命中的 run ${runId}（真实 review 所在）`)
  }

  const completed = []
  const pending = []
  let cannotVerifyCount = 0
  let draftCount = 0
  const explicitCounts = { pass: 0, fail: 0, cannot_verify: 0 }

  for (const row of rows) {
    const { id, checked } = row
    let review = null
    if (runId) {
      const r = readReview(join(runtimeRoot, 'execute-runs', runId, 'tasks', id, 'review.json'))
      if (r.ok && r.review) review = r.review
    }
    const draft = isReviewDraft(review)
    const reviewFail = !!review && (review.specVerdict === 'fail' || review.qualityVerdict === 'fail')
    const reviewCannotVerify = !!review && (review.specVerdict === 'cannot_verify' || review.qualityVerdict === 'cannot_verify')
    if (review) {
      if (reviewCannotVerify) cannotVerifyCount++
      if (draft) draftCount++
      else if (reviewFail) explicitCounts.fail++
      else if (reviewCannotVerify) explicitCounts.cannot_verify++
      else explicitCounts.pass++
    }

    const evidence = []
    if (tickEvidence.has(id)) evidence.push('task-tick')
    if (statedEvidence.has(id)) evidence.push('task-evidence')
    if (commitEvidence.tasks.has(id)) evidence.push('commit-token')
    if (microGate) evidence.push('verify-gate')
    if (review && !draft && !reviewFail) evidence.push('review.json')

    if (!checked) {
      pending.push({ id, reason: '未勾选（tasks.md checkbox 未勾）' })
      continue
    }
    if (!draft && reviewFail) {
      pending.push({ id, reason: `显式 review.json verdict 未通过（spec=${review.specVerdict}, quality=${review.qualityVerdict}）` })
      continue
    }
    if (evidence.length === 0) {
      pending.push({ id, reason: '已勾选但无完成证据（无 task tick 侧车 / 无本变更提交 task token / 无显式 review.json）' })
      continue
    }
    completed.push(id)
  }

  const pendingLines = pending.length > 0
    ? pending.map(p => `  - ${p.id}: ${p.reason}`).join('\n')
    : '  （无）'
  const draftLine = draftCount > 0
    ? `- review.json 注记：cannot_verify 自动草稿 ${draftCount}（已退役 Task Review 层残留，仅信息注记——不要求派子代理复核，不阻断归档）\n`
    : ''
  const explicitTotal = explicitCounts.pass + explicitCounts.fail + explicitCounts.cannot_verify
  const explicitLine = explicitTotal > 0
    ? `- 显式 review.json verdict：pass ${explicitCounts.pass} / cannot_verify ${explicitCounts.cannot_verify} / fail ${explicitCounts.fail}（读侧展示；fail 仍判未通过）\n`
    : ''
  const commitNote = !commitEvidence.scanned
    ? `- 注：提交 task token 证据未扫描（${commitEvidence.reason}）\n`
    : ''
  let runNote = ''
  if (!runId) {
    let runCount = 0
    try {
      const runsDir = join(runtimeRoot, 'execute-runs')
      if (existsSync(runsDir)) runCount = readdirSync(runsDir).filter(e => { try { return statSync(join(runsDir, e)).isDirectory() } catch { return false } }).length
    } catch { runCount = 0 }
    runNote = runCount > 0
      ? `- 注：execute-runs 有 ${runCount} 个 run 但无法归属到本变更（review.json 读侧不可用；确定性证据判定不受影响）\n`
      : '- 注：无 execute-run（review.json 读侧不可用；确定性证据判定不受影响）\n'
  }

  return {
    source: 'task-evidence',
    total: rows.length,
    completed: completed.length,
    pending,
    runId,
    cannotVerify: cannotVerifyCount,
    cannotVerifyDrafts: draftCount,
    report:
      `任务完成度（真相源 = 确定性证据：tasks.md 勾选 × 完成证据[task tick 侧车 / 提交 task token / 显式 review.json]${runId ? `；execute runId=${runId}${resolved.origin !== 'marker' ? `，归属=${resolved.origin}` : ''}` : ''}）:\n` +
      `- 总任务：${rows.length}\n` +
      `- 已完成（已勾 + 有完成证据）：${completed.length}\n` +
      `- 未完成 / 缺证据：${pending.length}\n` +
      `- 未完成列表:\n${pendingLines}\n` +
      draftLine + explicitLine + commitNote + runNote +
      '注：判定以确定性证据为准；review.json 的 cannot_verify 自动草稿属已退役任务评审层残留，仅信息注记——不要求派子代理复核，不阻断归档。'
  }
}

/**
 * 校验单个 review.json 文件
 *
 * schema 版本（design §7.4 / R-07）：接受 v1（无 repo，单仓向后兼容）+ v2（新增可选 repo 字段，
 * 跨仓 task 标记 repo: <key>）。repo 缺省 / 非字符串 → 视 'main'（normalizeRepoKey），不阻断。
 * repo 的真实存在性（local.yaml repos 注册）由 MultiRepoContext 约束② fail-closed 兜底，schema 层
 * 只做"非字符串时不阻断"的宽松类型校验（review.json 是 agent 手写产物，宽松避免误杀）。
 *
 * @param {object} review - 解析后的 JSON 对象
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateReviewSchema(review) {
  const errors = []
  if (!review || typeof review !== 'object') {
    errors.push('review.json 不是有效 JSON 对象')
    return { ok: false, errors }
  }

  if (!REVIEW_SCHEMA_VERSIONS_ACCEPTED.includes(review.schemaVersion)) {
    errors.push(`schemaVersion 应为 ${REVIEW_SCHEMA_VERSIONS_ACCEPTED.join(' 或 ')}，实际为 ${review.schemaVersion}`)
  }

  if (!review.task || typeof review.task !== 'string') {
    errors.push('缺少 task 字段（应为 "task-XX" 格式）')
  }

  // repo（可选，v2 新增）：类型宽松校验。非字符串 / 空串 → 视 'main'，不阻断 schema。
  // 跨仓 repo 的注册存在性由 MultiRepoContext 构造时 fail-closed 校验（约束②）。
  if (review.repo !== undefined && typeof review.repo !== 'string') {
    errors.push(`repo 字段（若提供）应为字符串，实际类型为 ${typeof review.repo}`)
  }

  if (!VALID_VERDICTS.includes(review.specVerdict)) {
    errors.push(`specVerdict 无效：${review.specVerdict}（应为 ${VALID_VERDICTS.join('/')})`)
  }

  if (!VALID_VERDICTS.includes(review.qualityVerdict)) {
    errors.push(`qualityVerdict 无效：${review.qualityVerdict}（应为 ${VALID_VERDICTS.join('/')})`)
  }

  // cannot_verify 必须提供 requiredEvidence
  if (review.specVerdict === 'cannot_verify' || review.qualityVerdict === 'cannot_verify') {
    if (!Array.isArray(review.requiredEvidence) || review.requiredEvidence.length === 0) {
      errors.push('cannot_verify 的 verdict 必须提供非空的 requiredEvidence 数组')
    }
  }

  // base/head 非空检查
  if (!review.base || typeof review.base !== 'string') {
    errors.push('缺少 base 字段（git commit hash）')
  }
  if (!review.head || typeof review.head !== 'string') {
    errors.push('缺少 head 字段（git commit hash）')
  }

  // diffPaths（可选，统一 commit 模式）：路径限定评审范围。主代理统一 commit（全部 task 一个
  // commit）下 per-task 提交区间不存在，base..head 只能取整变更区间——diffPaths=本 task 的
  // allowed_paths，评审/校验 diff 收窄为 git diff base..head -- diffPaths 的路径限定切片
  // （坑 task-review-unified-commit-scope，2026-09-01 实证：此前任务边界只靠 changedFiles
  // 「归属说明」，gate 无法机器验证本 task 切片非空）。缺省=不过滤（per-task commit 模式
  // base..head 本就是任务区间，行为零变化）。
  if (review.diffPaths !== undefined) {
    if (!Array.isArray(review.diffPaths) || review.diffPaths.length === 0
        || !review.diffPaths.every(p => typeof p === 'string' && p.trim())) {
      errors.push('diffPaths（若提供）应为非空字符串数组（路径限定评审范围，统一 commit 模式填本 task 的 allowed_paths；per-task commit 模式无需此字段）')
    }
  }

  return { ok: errors.length === 0, errors }
}

/**
 * 增强 JSON.parse 失败的定位：从 V8 的 "at position N" 算出 line:col + 出错行上下文，
 * 并对常见非法转义（正则的反斜杠序列误入 JSON 字符串）给针对性修复指引。
 * @param {string} raw  原始文件内容
 * @param {string} message  V8 抛出的错误消息
 * @returns {string} 增强后的可读消息
 */
export function enrichJsonParseError(raw, message) {
  const m = /at position (\d+)/.exec(message)
  if (!m) return message
  const pos = Math.min(Number(m[1]), raw.length)
  let line = 1, col = 1
  for (let i = 0; i < pos; i++) {
    if (raw[i] === '\n') { line++; col = 1 } else { col++ }
  }
  const lineStart = raw.lastIndexOf('\n', pos - 1) + 1
  const nlAfter = raw.indexOf('\n', pos)
  const lineEnd = nlAfter === -1 ? raw.length : nlAfter
  const snippet = raw.slice(lineStart, lineEnd)
  const caret = ' '.repeat(Math.max(0, col - 1)) + '^'
  // 单行注释内的反斜杠序列是纯文本，不触发块注释终止；正则字面量在函数体内正常解析。
  let out = message + '\n  → 第 ' + line + ' 行第 ' + col + ' 列：\n    ' + snippet + '\n    ' + caret
  // 先移除合法的成对反斜杠（JSON 中 \\ 表字面 \），否则 "\\z" 会被逐字符正则误判为 "\z" 非法转义
  const hasBadEscape = message.includes('Bad escaped character') || /\\[^"\\/bfnrtu]/.test(snippet.replace(/\\\\/g, ''))
  if (hasBadEscape) {
    out += '\n  → 疑似正则转义（如 \\s \\d \\w）混入 JSON 字符串。修复：双写反斜杠（\\\\s），或用 JSON.stringify(obj) 重写 review.json。'
  }
  return out
}

/**
 * 读取单个 task 的 review.json
 * @param {string} reviewPath - review.json 文件路径
 * @returns {{ ok: boolean, review: object|null, errors: string[] }}
 */
export function readReview(reviewPath) {
  if (!existsSync(reviewPath)) {
    return { ok: false, review: null, errors: ['review.json 不存在'] }
  }

  let raw
  try {
    raw = readFileSync(reviewPath, 'utf8')
  } catch (e) {
    return { ok: false, review: null, parseError: true, errors: [`review.json 读取失败: ${e.message}`] }
  }

  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (e) {
    // 文件存在但 JSON 非法：review 设为 null 但标记 parseError=true，错误消息带行列定位 + 转义修复指引
    return { ok: false, review: null, parseError: true, errors: [`review.json 解析失败: ${enrichJsonParseError(raw, e.message)}`] }
  }

  const schemaResult = validateReviewSchema(parsed)
  if (!schemaResult.ok) {
    return { ok: false, review: parsed, schemaError: true, errors: schemaResult.errors }
  }

  return { ok: true, review: parsed, errors: [] }
}

/**
 * 判定 review 是否经显式 CLI 命令式写入（`sillyspec review write` → writeTaskReview）。
 * （ql-20260915-001 修复②，坑 review-write-draft-marker-stuck：execute 期间反复
 * 「草稿 review changedFiles 为空，跳过自动勾选」，主仓文档面任务自动勾选断链。）
 *
 * 判据：reviewProvenanceStamp 落的 writtenBy 以显式写入通道前缀开头——writeTaskReview
 * （`sillyspec review write`，含 ':force' 变体）或 adoptTaskReviewMechanics（adopt 通道
 * 一键重算代填，落 writtenBy=adoptTaskReviewMechanics#pid；task-05 / FR-08 补入：该通道
 * 合并写入的 review 带 agent 供给 verdict，此前被判草稿、跨仓 task 自动勾选断链）。
 * 两通道均为显式写入（非草稿兜底通道），即使 reviewerNotes 字面残留
 * 'auto-generated draft'（agent 升级草稿时 --notes 引用/复述草稿文案、或 adopt 通道合并
 * 保留旧 notes 的变体）也一律按非草稿处理——verdict 判定不再受草稿零 diff 守卫限制。
 *
 * 无 writtenBy 的存量 review（provenance 机制引入前手写）按非显式处理，走原 notes
 * 启发式判定（向后兼容，行为不回退）。
 *
 * @param {object|null} review readReview 返回的 review 对象
 * @returns {boolean}
 */
const EXPLICIT_REVIEW_WRITE_PREFIXES = ['writeTaskReview', 'adoptTaskReviewMechanics']

export function isExplicitReviewWrite(review) {
  if (typeof review?.writtenBy !== 'string') return false
  return EXPLICIT_REVIEW_WRITE_PREFIXES.some(p => review.writtenBy.startsWith(p))
}

/**
 * 校验 plan.md 里所有「已勾选 [x]」task 的 review.json 是否 schema 完整（坑 review-json-field-gap）。
 *
 * Task Review Gate（validateTaskReviews）只在 execute 整阶段完成时跑，单 task --done 不校验 →
 * 子代理勾了 checkbox 却漏写/漏字段 review.json，要到收尾才暴露，用户被迫事后批量补。本函数供
 * enforceReviewJsonGate 在每次 execute --done 调用：已勾 [x] = 声称完成 = 必有完整 review.json；
 * 未勾 task 不校验（还没做）。readReview 已区分 missing/parseError/schemaError，这里只聚合。
 *
 * @param {{ planContent: string, runtimeRoot: string, executeRunId: string }} opts
 * @returns {{ ok: boolean, failures: Array<{ taskId:string, reviewPath:string, kind:string, errors:string[] }> }}
 *   kind ∈ missing（review.json 不存在）/ parseError（JSON 坏）/ schemaError（字段缺）
 */
export function validateCheckedTaskReviews({ planContent, runtimeRoot, executeRunId }) {
  const failures = []
  const re = /^\s*[-*]\s*\[x\]\s*task-(\d+)/gim
  let m
  while ((m = re.exec(planContent)) !== null) {
    const taskId = `task-${m[1].padStart(2, '0')}`
    const reviewPath = join(runtimeRoot, 'execute-runs', executeRunId, 'tasks', taskId, 'review.json')
    const r = readReview(reviewPath)
    if (!r.ok) {
      const kind = r.parseError ? 'parseError' : (r.schemaError ? 'schemaError' : 'missing')
      failures.push({ taskId, reviewPath, kind, errors: r.errors })
    }
  }
  return { ok: failures.length === 0, failures }
}

/**
 * execute --done 时的 task review 总校验
 *
 * 规则：
 *   - 每个 plan task 必须有 review.json
 *   - specVerdict 或 qualityVerdict 为 fail → 整体 fail
 *   - specVerdict 或 qualityVerdict 为 cannot_verify → warning（requiredEvidence 非空；仅信息注记，不要求补复核）
 *   - cannot_verify + requiredEvidence 为空 → fail（agent 逃避判断）
 *   - cannot_verify 的 requiredEvidence 汇总到 requiredEvidence 字段（信息展示用）
 *
 * @param {object} opts
 * @param {string} opts.planContent - plan.md 内容
 * @param {string} opts.runtimeRoot - .sillyspec/.runtime 的绝对路径
 * @param {string} opts.executeRunId - execute run id（如 'exec-2026-06-23-131400'）
 * @param {boolean} [opts.allowCannotVerify=true] - 是否允许 cannot_verify（默认允许，给 warning）
 * @param {string} [opts.changeDir] - change 目录（读 task-NN.md frontmatter 判 low_risk）
 * @param {string} [opts.gitDir] - 主仓 git 工作目录（单仓 review 真实性校验 cwd；无 ctx 时用此）
 * @param {object} [opts.ctx] - MultiRepoContext 实例（D-013：缺省/null → 走 opts.gitDir 单仓零回归；
 *   有 ctx 时按 review.repo（缺省 'main'）从 ctx.resolve(repo).gitDir 取每条 review 的校验 cwd，
 *   跨仓 gitDir=跨仓仓根，使 base..head diff 在正确仓跑——design §6 task-review A1 行）
 * @returns {{ ok: boolean, errors: string[], warnings: string[], requiredEvidence: Array<{task: string, verdict: string, evidence: string[]}> }}
 */
/**
 * 读取 task-XX.md frontmatter，判断是否声明 low_risk: true（type-only/机械迁移等低逻辑风险）。
 * 声明 low_risk 的 task 缺 review.json 时只 warning 不 error（B2：免逐个评审仪式）。
 */
function isTaskLowRisk(changeDir, taskId) {
  if (!changeDir) return false
  const taskFile = join(changeDir, 'tasks', `${taskId}.md`)
  if (!existsSync(taskFile)) return false
  try {
    const content = readFileSync(taskFile, 'utf8')
    // \r? 容错（Windows 卡片 CRLF）：与下方 isTaskVerification 同款——硬锚 ^---\n 在 CRLF
    // 文件上失配 → low_risk 豁免静默失效，缺 review.json 会被误判 error
    const fm = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)
    if (!fm) return false
    return /^low_risk:\s*true\s*$/im.test(fm[1])
  } catch {
    return false
  }
}

/**
 * 纯验证 task 判定（坑 verification-task-zero-diff，2026-08-21 实证）：task-10/11 类
 * 「跑测试/部署验证/观测确认」型任务无代码 diff 是本质属性而非伪造——emptyDiff 判伪造
 * 对它们必误杀，此前只能引用验证区间并手工披露归属绕过。task 卡 frontmatter 显式声明
 * `task_type: verification`（或 `verification_only: true`）即走合法零 diff 通道：
 * emptyDiff 不判伪造（转 warning），但 review 必须带非空 requiredEvidence（披露验证
 * 区间/结论出处）——不能拿声明逃掉披露义务。
 * @returns {boolean}
 */
function isTaskVerification(changeDir, taskId) {
  if (!changeDir) return false
  const taskFile = join(changeDir, 'tasks', `${taskId}.md`)
  if (!existsSync(taskFile)) return false
  try {
    const content = readFileSync(taskFile, 'utf8')
    const fm = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)
    if (!fm) return false
    return /^task_type:\s*['"]?verification['"]?\s*$/im.test(fm[1])
      || /^verification_only:\s*true\s*$/im.test(fm[1])
  } catch {
    return false
  }
}

export function validateTaskReviews(opts) {
  const { planContent, runtimeRoot, executeRunId, allowCannotVerify = true, changeDir = null, gitDir = null, ctx = null } = opts

  const taskIds = parseTaskIdsFromPlan(planContent)

  // 如果 plan 里没有 task，跳过校验（向后兼容）
  if (taskIds.length === 0) {
    return { ok: true, errors: [], warnings: [], requiredEvidence: [] }
  }

  const errors = []
  const warnings = []
  const requiredEvidence = []
  // PERF-01：整个循环共享一份 git 结果缓存（同 gitDir 的探测/status、同 (base,head) 的
  // diff 在多 task 间高度重复；N task 从 5N 个 git 子进程降到 ~2+去重后数量）
  const evidenceCache = {}

  for (const taskId of taskIds) {
    const reviewDir = join(runtimeRoot, 'execute-runs', executeRunId, 'tasks', taskId)
    const reviewPath = join(reviewDir, 'review.json')

    const result = readReview(reviewPath)

    if (!result.ok) {
      if (result.parseError) {
        // review.json 存在但 JSON 非法
        errors.push(`${taskId}: review.json 解析失败 — ${result.errors.join('; ')}`)
      } else if (result.schemaError) {
        // review.json 存在且 JSON 合法，但 schema 校验失败
        errors.push(`${taskId}: review.json 校验失败 — ${result.errors.join('; ')}`)
      } else {
        // review.json 不存在：声明 low_risk 的 task 豁免（B2：type-only/机械迁移免逐个评审）
        if (isTaskLowRisk(changeDir, taskId)) {
          warnings.push(`${taskId}: 缺少 review.json — task 声明 low_risk: true，已豁免评审（type-only/机械迁移）`)
        } else {
          errors.push(`${taskId}: 缺少 review.json — task 未经过评审（期望路径：${reviewPath}，execute run ID: ${executeRunId}）`)
        }
      }
      continue
    }

    const review = result.review

    // 检查 review.task 是否与 plan 中的 taskId 一致
    if (review.task && review.task !== taskId) {
      errors.push(`${taskId}: review.json 中的 task 字段为 "${review.task}"，与 plan 不一致（应为 "${taskId}"）— agent 可能复制模板未修改`)
      continue
    }

    // 检查 fail verdict
    if (review.specVerdict === 'fail' || review.qualityVerdict === 'fail') {
      errors.push(`${taskId}: review 未通过 — spec: ${review.specVerdict}, quality: ${review.qualityVerdict}`)
      if (review.reviewerNotes) {
        errors.push(`${taskId}: ${review.reviewerNotes}`)
      }
      continue
    }

    // ── git 真实性交叉校验：base/head 必须是真实 commit，diff 不能为空 ──
    // D-013 + design §6 A1：有 ctx 时按 review.repo（缺省 'main'）切 gitDir——跨仓 review 的
    // base/head 是跨仓仓 commit，必须在跨仓仓根跑 rev-parse/diff，否则判伪造误杀。无 ctx 时退回
    // opts.gitDir（单仓零回归）。reviewGitDir 为 null 则跳过证据校验（与原逻辑一致）。
    let reviewGitDir = gitDir
    if (ctx) {
      const repoKey = normalizeRepoKey(review.repo)
      const entry = ctx.resolve(repoKey)
      if (entry && entry.gitDir) {
        reviewGitDir = entry.gitDir
      } else if (repoKey !== 'main') {
        // 跨仓 repo 在 ctx 中未注册 → 不应发生（MultiRepoContext 构造已 fail-closed 拦截未注册），
        // 防御性降级为 warning 提示，不阻断（review.json schema 已过，仓库解析交给 ctx 上游负责）。
        // 坑7 教训：此分支发生时后续主仓校验必报「疑似伪造」，文案须直接指向真实排查方向。
        warnings.push(`${taskId}: review.repo="${repoKey}" 在 MultiRepoContext 未解析到 entry，退回主仓 gitDir 校验——下方若报 commit 不真实/疑似伪造，先查 repo 声明（plan.md 内联块或 tasks/task-NN.md 的 repo:）与 local.yaml repos: 注册，非 review 伪造`)
      }
    }
    if (reviewGitDir) {
      const evidence = verifyReviewGitEvidence(review, reviewGitDir, evidenceCache, {
        mainGitDir: gitDir,
        changeName: changeDir ? basename(changeDir) : null,
        specBase: changeDir ? dirname(dirname(changeDir)) : null,
      })
      for (const w of evidence.warnings) warnings.push(`${taskId}: ${w}`)
      if (!evidence.ok) {
        for (const err of evidence.errors) errors.push(`${taskId}: ${err}`)
        continue
      }
      if (evidence.emptyDiff) {
        if (isTaskLowRisk(changeDir, taskId)) {
          warnings.push(`${taskId}: base..head 无代码变更（task 声明 low_risk: true，不阻断）`)
        } else if (isTaskVerification(changeDir, taskId)) {
          // 纯验证 task 零 diff 通道（坑 verification-task-zero-diff）：声明 task_type: verification
          // 的「跑测试/部署验证/观测」型任务无代码 diff 是本质属性——不判伪造，但披露义务不豁免：
          // requiredEvidence 为空 → error（声明不能替代证据）
          if (Array.isArray(review.requiredEvidence) && review.requiredEvidence.length > 0) {
            warnings.push(`${taskId}: base..head 无代码变更 — task 声明 task_type: verification（纯验证任务），零 diff 合法；requiredEvidence 已披露验证区间/结论出处`)
          } else {
            errors.push(`${taskId}: 纯验证 task（task_type: verification）零 diff 合法，但 review 缺 requiredEvidence（须披露验证区间/命令/结论出处）——声明不能替代披露`)
          }
        } else {
          const scopeNote = Array.isArray(review.diffPaths) && review.diffPaths.length > 0
            ? `（diffPaths 路径限定切片为空——统一 commit 模式下 diffPaths 应为本 task 的 allowed_paths；task 确未实现请把 verdict 回 fail）`
            : ''
          const prov = (review.writtenBy || review.writtenAt) ? `［写入溯源：${review.writtenBy || '?'} @ ${review.writtenAt || '?'}］` : '［无写入溯源—— older writer 产物］'
          errors.push(`${taskId}: base..head（${review.base.slice(0, 8)}..${review.head.slice(0, 8)}）无任何代码变更 — 评审了一个零改动的任务，review 疑似伪造${scopeNote}${prov}`)
          continue
        }
      }
    }

    // 检查 cannot_verify
    if (review.specVerdict === 'cannot_verify' || review.qualityVerdict === 'cannot_verify') {
      if (!allowCannotVerify) {
        errors.push(`${taskId}: cannot_verify 不被允许 — 必须提供评审结果`)
        continue
      }

      if (review.requiredEvidence && review.requiredEvidence.length > 0) {
        const verdicts = []
        if (review.specVerdict === 'cannot_verify') verdicts.push('spec')
        if (review.qualityVerdict === 'cannot_verify') verdicts.push('quality')
        warnings.push(`${taskId}: ${verdicts.join('+')}=cannot_verify（信息注记；任务评审层已退役，不要求补复核）`)
        requiredEvidence.push({
          task: taskId,
          verdict: verdicts.join('+'),
          evidence: review.requiredEvidence,
        })
      } else {
        // cannot_verify + 空 requiredEvidence = agent 逃避判断
        errors.push(`${taskId}: cannot_verify 但 requiredEvidence 为空 — 这是无效评审`)
      }
    }
  }

  // 额外检查：扫描 execute-runs/<runId>/tasks/ 下是否有 plan 里没有的 task review
  // （agent 可能写错了 task id）
  try {
    const tasksDir = join(runtimeRoot, 'execute-runs', executeRunId, 'tasks')
    if (existsSync(tasksDir)) {
      const taskDirs = readdirSync(tasksDir, { withFileTypes: true })
        .filter(e => e.isDirectory())
        .map(e => e.name)
      const taskIdSet = new Set(taskIds)
      for (const dirName of taskDirs) {
        if (!taskIdSet.has(dirName) && existsSync(join(tasksDir, dirName, 'review.json'))) {
          warnings.push(`${dirName}: 存在 review.json 但不在 plan.md 的 task 列表中（可能是多余文件）`)
        }
      }
    }
  } catch (e) {
    warnings.push(`task review extra-check 异常: ${e.message}`)
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    requiredEvidence,
  }
}

// ── Git 真实性交叉校验 ──

// QUAL-01 收口：原为本地 execFileSync('git')（无 safe.directory、与 git-helper 口径分裂），
// 现走统一入口；抛错/trim 语义不变，timeout 15000 保留（rev-parse/diff 大仓余量）
function runGit(gitDir, args, opts = {}) {
  return git(gitDir, args, { timeout: 15000, ...opts })
}

// porcelain 状态行 → 变更文件路径（对齐 shared.js:343 parsePorcelainPath：`XY path`、引号包裹、
// rename `R old -> new` 取箭头后）。未 commit 的 working-tree 改动对账用。
// ⚠️ 入参必须是【未 trim】的原始输出（git(..., {trim:false})）——porcelain 行首空格是状态码
// 一部分，git() 默认 trim 会把 ' M feature.js' 削成 'M feature.js'，slice(3) 再咬掉路径首字符
// （实测 'eature.js'）→ 未提交文件对账全错位（verifyReviewGitEvidence 相交比对误判「完全不相交」）。
function parsePorcelainFiles(statusOut) {
  const files = []
  for (const line of String(statusOut).split('\n')) {
    if (line.trim() === '') continue
    let p = line.slice(3).trim()
    if (p.length >= 2 && p.startsWith('"') && p.endsWith('"')) p = unquoteGitPath(p.slice(1, -1))
    const arrow = p.indexOf(' -> ')
    if (arrow !== -1) p = p.slice(arrow + 4)
    if (p) files.push(p.replace(/\\/g, '/'))
  }
  return files
}

/**
 * 校验 review.json 的 base/head 是否指向真实 git 提交，且 diff 非空。
 *
 * 历史漏洞：base/head 只做非空字符串检查，agent 可以填任意假 hash 批量伪造
 * review.json 通过 Task Review Gate。此函数用 git 做客观交叉校验：
 *   1. base/head 必须是仓库中可解析的真实 commit
 *   2. base..head 的 diff 不能为空（评审一个零改动的"任务"无意义）
 *   3. review.changedFiles（如提供）必须与实际 diff 文件有交集
 * 带 diffPaths（统一 commit 模式）时 2/3 在 `base..head -- diffPaths` 的路径限定切片上跑
 * （坑 task-review-unified-commit-scope）：整变更区间下机器可验「本 task 切片非空」。
 *
 * git 环境不可用（非 git 仓库 / git 缺失）时返回 unavailable，由调用方降级为
 * warning——不因环境问题误杀，但记录在输出中。
 *
/**
 * @param {object} review - 已通过 schema 校验的 review 对象
 * @param {string} gitDir - 执行 git 命令的目录（worktree 优先，回退主仓库）
 * @param {object} [cache] - 进程内单次校验批的共享缓存（体检 PERF-01：N task × 5 个 git
 *   子进程去重——gitDir 探测与 status --porcelain 结果按 gitDir 恒同，commit 校验按
 *   (gitDir,hash)、diff 按 (gitDir,base,head) 在多 task 间高度重复。validateTaskReviews
 *   整个循环传同一份；不传则退化为逐次执行（单测/独立调用零回归）。缓存生命周期 =
 *   一次校验批：working-tree status 是快照语义，跨批复用会读到陈旧状态。
 * @returns {{ ok: boolean, emptyDiff: boolean, errors: string[], warnings: string[], unavailable: boolean }}
 */
export function verifyReviewGitEvidence(review, gitDir, cache = null, opts = {}) {
  const errors = []
  const warnings = []
  const c = cache || (cache = {})
  c.gitOk = c.gitOk || new Map()
  c.verified = c.verified || new Set()
  c.diffs = c.diffs || new Map()
  c.wtStatus = c.wtStatus || new Map()

  // git 环境探测：失败即 unavailable，交由调用方降级（同 gitDir 结果恒同，批内缓存）
  if (!c.gitOk.has(gitDir)) {
    try {
      runGit(gitDir, ['rev-parse', '--git-dir'])
      c.gitOk.set(gitDir, true)
    } catch (e) {
      c.gitOk.set(gitDir, false)
      return {
        ok: true,
        emptyDiff: false,
        errors: [],
        warnings: [`git 环境不可用（${gitDir}），跳过 review 真实性交叉校验: ${e.message?.split('\n')[0] || e.message}`],
        unavailable: true,
      }
    }
  } else if (c.gitOk.get(gitDir) === false) {
    return {
      ok: true,
      emptyDiff: false,
      errors: [],
      warnings: [`git 环境不可用（${gitDir}），跳过 review 真实性交叉校验（批内缓存判定）`],
      unavailable: true,
    }
  }

  for (const field of ['base', 'head']) {
    const hash = review[field]
    const vkey = `${gitDir}\u0000${hash}`
    if (c.verified.has(vkey)) continue
    try {
      runGit(gitDir, ['rev-parse', '--verify', '--quiet', `${hash}^{commit}`])
      c.verified.add(vkey)
    } catch {
      // 可执行指引（坑 review-head-real-commit-late，2026-08-22 实证：head 必须真实 commit 的
      // 要求撞门才知道——报错直接给操作序列：worktree 改动先 commit，取 HEAD 作 head）
      errors.push(`${field} "${hash}" 不是仓库中的真实 commit — review.json 疑似伪造。` +
        `head/base 必须是 git rev-parse 可解析的 commit hash：worktree 内先 sillyspec wt-commit --change <变更名> -m "<task-NN>" -- <本 task 精确路径>（串行锁 + pathspec，防卷入并行兄弟 WIP；退路 git add -- <精确路径> && git commit，禁 add -A），` +
        `再取 git rev-parse HEAD 作 head（base 用 task 卡锡点或基线 commit）；不要填分支名/伪 hash/working-tree 描述`)
    }
  }
  if (errors.length > 0) {
    return { ok: false, emptyDiff: false, errors, warnings, unavailable: false }
  }

  let diffFiles = []
  const dkey = `${gitDir}\u0000${review.base}\u0000${review.head}`
  if (c.diffs.has(dkey)) {
    diffFiles = c.diffs.get(dkey)
  } else {
    try {
      const out = runGit(gitDir, ['diff', '--name-only', `${review.base}..${review.head}`])
      diffFiles = out ? out.split('\n').filter(Boolean) : []
      c.diffs.set(dkey, diffFiles)
    } catch (e) {
      warnings.push(`git diff ${review.base}..${review.head} 执行失败，跳过 diff 校验: ${e.message?.split('\n')[0] || e.message}`)
      return { ok: true, emptyDiff: false, errors, warnings, unavailable: false }
    }
  }

  // 并入 working-tree 未提交改动（execute 复盘 a）：子代理默认不 commit，base..head 无 commit diff 时
  // diffFiles 留空 → 下方交叉比对拿空集对非空 changedFiles 必判「完全不相交」伪造，逼 agent 强制 commit
  // + 改 7 个 review head。对齐 checkExecuteCodeEvidence（stage-contract.js 同时查 working-tree）语义，
  // 未提交改动也算有效对账源。working-tree 有改动时无条件并入（覆盖「部分 commit + 未提交」）。
  // PERF-01：同 gitDir 的 status 快照按批缓存（单次校验批内恒同，跨批复用会读到陈旧状态）
  const commitDiffFiles = diffFiles.slice()
  try {
    let wtStatus = c.wtStatus.get(gitDir)
    if (wtStatus === undefined) {
      wtStatus = runGit(gitDir, ['status', '--porcelain', '--untracked-files=all'], { trim: false })
      c.wtStatus.set(gitDir, wtStatus)
    }
    if (wtStatus && wtStatus.trim().length > 0) {
      let wtFiles = parsePorcelainFiles(wtStatus)
      // 归属过滤（2026-09-12 审查批 A-①，坑 task-review-foreign-wip-blindspot）：主仓 in-place
      // 模式下 wtStatus 含**全部**并行会话的未提交文件——他者 WIP 稀释 diffFiles 使 emptyDiff
      // （零改动→伪造 ERROR）在共享仓永不触发、交叉比对更易混过。对齐 verify-postcheck
      // resolveMainChangedFiles 的 splitOwnVsForeignDiffFiles 剔除口径（他者声明文件归他者）。
      // 仅主仓 gitDir 过滤（跨仓/worktree 无主 specBase 声明源，行为不变）；无 opts 零回归。
      if (wtFiles.length > 0 && opts.mainGitDir && opts.changeName
          && resolve(gitDir) === resolve(opts.mainGitDir)) {
        try {
          const { own, foreign } = splitOwnVsForeignDiffFiles(gitDir, opts.changeName, wtFiles, { specBase: opts.specBase })
          if (foreign.length > 0) {
            wtFiles = own
            warnings.push(`working-tree 并入已排除 ${foreign.length} 个并行会话声明的文件（${foreign.slice(0, 3).map(x => x.file).join(', ')}${foreign.length > 3 ? ' 等' : ''}）`)
          }
        } catch { /* 归属过滤失败退回全量并入（fail-open 与旧口径一致） */ }
      }
      if (wtFiles.length > 0) diffFiles = diffFiles.concat(wtFiles)
      if (commitDiffFiles.length === 0) {
        warnings.push(`base..head 无 commit diff（${review.base.slice(0, 8)}..${review.head.slice(0, 8)}），交叉对账并入 working-tree 未提交改动 ${wtFiles.length} 个文件 —— 按有效改动处理，不判零改动伪造`)
      }
    }
  } catch {}
  diffFiles = [...new Set(diffFiles)].filter(Boolean)

  // ── diffPaths 路径限定切片（坑 task-review-unified-commit-scope，2026-09-01 实证）──
  // 主代理统一 commit（全部 task 一个 commit）下 per-task 提交区间不存在，10 个 task 的
  // review 只能共用同一对 base..head（整变更区间）——任务边界此前只靠 changedFiles「归属
  // 说明」，本函数无法机器验证「本 task 的切片非空」。diffPaths（=task 的 allowed_paths）
  // 把 emptyDiff/交叉比对收窄到切片：统一 commit 模式成为一等公民（per-task commit 模式
  // 不填 diffPaths，行为零变化）。切片在 commit diff ∪ working-tree 并集之后过滤（与
  // 归属口径同源：generateTaskReviewDrafts 的 allowed_paths 过滤用 pathMatches）。
  const scopePaths = Array.isArray(review.diffPaths) && review.diffPaths.length > 0
    ? review.diffPaths.filter(p => typeof p === 'string' && p.trim())
    : null
  const scopeNote = scopePaths ? `，diffPaths 切片 ${scopePaths.length} 路径` : ''
  if (scopePaths) diffFiles = diffFiles.filter(f => scopePaths.some(p => pathMatches(f, p)))

  const emptyDiff = diffFiles.length === 0

  // changedFiles 交叉比对：完全不相交 = review 描述的改动与实际 diff 无关（diffFiles 已含 working-tree，
  // 有 diffPaths 时已收窄为路径限定切片）
  if (!emptyDiff && Array.isArray(review.changedFiles) && review.changedFiles.length > 0) {
    // 注记剥离（坑 changedfiles-annotation-suffix-mismatch，2026-08-22 实证：changedFiles 带
    // 「src/a.js（新增）」类注记后缀被判完全不相交，agent 用正则修还贪婪吞了路径段两轮才对）。
    // 结构化剥法：只剥「路径尾部」的注记形态——全角/半角括号注记、// 与 # 行内注释、空白后的
    // 说明文字；注记本身不参与匹配（想写说明放 reviewerNotes/requiredEvidence）。
    const normalize = (p) => String(p)
      .replace(/^\.\//, '')
      .replace(/[（(][^（()）]*[)）]\s*$/, '')   // 尾部（注记）/(note)——中段括号（路径段）不动
      .replace(/\s+(\/\/|#).*$/, '')              // 空格后的 // 或 # 注释
      .trim()
    const diffSet = new Set(diffFiles.map(normalize))
    const hasOverlap = review.changedFiles.some(f => {
      const nf = normalize(f)
      if (!nf) return false
      // 兼容 review 写相对/部分路径：前后缀匹配即可
      return diffSet.has(nf) || diffFiles.some(d => d.endsWith(nf) || nf.endsWith(d))
    })
    if (!hasOverlap) {
      errors.push(`changedFiles 与实际 git diff（${review.base.slice(0, 8)}..${review.head.slice(0, 8)}${scopeNote}，${diffFiles.length} 个文件）完全不相交 — review 内容与代码变更无关。` +
        `检查：changedFiles 必须是纯文件路径（注记/说明写 reviewerNotes，不拼进路径数组）；路径拼写与 diff 对照` +
        (scopePaths ? `；diffPaths 是否覆盖了 changedFiles 所在路径（切片按 diffPaths 过滤）` : ''))
    }
  }

  return { ok: errors.length === 0, emptyDiff, errors, warnings, unavailable: false }
}

// writeVerifyRequiredEvidence（cannot_verify 证据落盘 verify-required-evidence.json）已随
// Task Review 层退役删除（2026-09-26-task-review-retire，唯一调用方 Execute Task Review Gate）：
// 新变更停写该文件；verify 侧 runVerifyRequiredEvidenceCheck 兼容读在场存量（缺席=无 cannot_verify 任务）。

/**
 * 生成 execute run id。
 * changeName 给定时附 change 名 FNV-1a 哈希后缀（坑 exec-run-id-same-second-collision
 * 结构化隔离层，2026-09-10 驾驭小结第三批①，用户建议「run 目录取 change 名哈希隔离」）：
 * 两变更同秒启动 execute 必得不同 runId（run 目录天然分家），与 claimExecuteRunId 的
 * 排他认领互补——认领治「同 ID 两主」，哈希治「不同变更天生同 ID」。同变更重试（marker
 * 断裂 regenerate）哈希恒同，幂等；无参调用保持裸秒级形态（向后兼容/测试注入）。
 * @param {string|null} [changeName] 变更名（缺省=裸秒级形态，无哈希后缀）
 * @returns {string} 如 'exec-2026-06-23-131400' / 'exec-2026-06-23-131400-3fa2c1'
 */
export function generateExecuteRunId(changeName = null) {
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const base = `exec-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  if (!changeName) return base
  return `${base}-${changeNameHash(changeName)}`
}

/** change 名 → 6 位小写十六进制哈希（FNV-1a 32bit 截断；确定性、字符集落在 runId 后缀合法域 [a-z0-9]） */
function changeNameHash(name) {
  let h = 0x811c9dc5
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(6, '0').slice(0, 6)
}

/**
 * 排他认领 execute run 目录（坑 exec-run-id-same-second-collision，2026-09-10 用户两次实锤）：
 * generateExecuteRunId 是秒级时间戳，并行会话（不同 change）同秒启动 execute 会生成同一
 * runId——两变更的 tasks/task-NN/review.json 落进同一 execute-runs/<runId>/ 互相覆盖。
 * 认领靠非递归 mkdir 的原子性：目录已存在（EEXIST）= 他者已认领同秒 ID → 附随机短后缀
 * 重试；真实 fs 障碍（execute-runs 被普通文件占用等）原样上抛，由四处写入点既有分层 fail
 * 语义接管（stage throw / gates 直穿 fail-closed / prompt+task-review catch 降级，
 * execute-run-dir-fail-loud.test.mjs 锁定）。认领成功即含 tasks/ 子目录（不变量：认领则在，
 * 后续 marker 写入点 mkdir 为幂等 no-op）。
 * @param {string} runtimeRoot .sillyspec/.runtime 绝对路径
 * @param {string|null} [baseId] 认领基准 ID（须为裸秒级形态；缺省现取 generateExecuteRunId()。
 *   测试注入定值以确定性模拟「同秒两会话」，消除跨秒抖动）
 * @returns {string} 已认领的 runId（无碰撞=原样秒级形态；碰撞=带 -<rand4> 后缀）
 */
export function claimExecuteRunId(runtimeRoot, baseId = null) {
  const base = baseId || generateExecuteRunId()
  mkdirSync(join(runtimeRoot, 'execute-runs'), { recursive: true })
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = attempt === 0 ? base : `${base}-${randomRunIdSuffix()}`
    try {
      mkdirSync(join(runtimeRoot, 'execute-runs', candidate)) // 非递归=排他：EEXIST 即同秒碰撞
      mkdirSync(join(runtimeRoot, 'execute-runs', candidate, 'tasks'), { recursive: true })
      return candidate
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
  }
  // 极端拥挤兜底：放弃排他返回带后缀 ID（调用方 marker 写入点的 recursive mkdir 兜住；
  // 同秒 8 次随机后缀连续碰撞的概率可忽略，行为不劣于修复前）
  return `${base}-${randomRunIdSuffix()}`
}

function randomRunIdSuffix() {
  return Math.random().toString(36).slice(2, 6).padEnd(4, '0')
}

/**
 * execute run id 格式校验：exec-YYYY-MM-DD-HHMMSS（可选 1-2 段小写字母数字短后缀）。
 * marker 文件是 agent 可写内容，读回后既注入 prompt（{EXECUTE_RUN_ID}）又拼进
 * join(runtimeRoot, 'execute-runs', runId) 路径——格式校验同时防提示词注入与路径穿越
 * （对齐 stage-review marker 的 review- 前缀校验范式）。
 * 后缀两段语义：①change 哈希段（generateExecuteRunId(changeName)，坑
 * exec-run-id-same-second-collision 结构化隔离）；②claim 碰撞随机段（claimExecuteRunId
 * 同秒认领冲突换道）。存量无后缀 ID（历史 run）继续通过，读侧全形态兼容。
 * @param {string} runId
 * @returns {boolean}
 */
export function isValidExecuteRunId(runId) {
  return typeof runId === 'string'
    && /^exec-\d{4}-\d{2}-\d{2}-\d{6}(?:-[a-z0-9]{1,8}){0,2}$/.test(runId)
}

/**
 * 解析最新 execute run id：优先 current-execute-run-id-<changeName> marker；
 * marker 缺失/为空则扫描 execute-runs/ 下子目录、取 mtime 最新的（尽力定位已有 run）。
 *
 * 与 getLatestStageReviewRunId 的目录扫描兜底同语义——避免 marker 丢失（cleanup/并行/手删）
 * 而 agent 已用旧 runId 落了 execute-runs/<旧ID>/ 时，调用方直接 generate 新 ID 找不到旧 review、
 * 误判缺 review.json（gates.js execute 完成门坑）。返回 null 表示既无 marker 也无既有 run 目录。
 *
 * @param {{ runtimeRoot: string, changeName: string }} opts
 * @returns {string|null} runId（exec- 前缀），无则 null
 */
/**
 * 扫描 execute-runs/，返回 mtime 最新且真正含 tasks/ 子目录的 runId。
 *
 * 专治 execute run marker 漂移（prompt-control-debt.md gate-atom-a）：generateExecuteRunId 只写
 * marker 字符串、run 目录由 ensureTaskReviewDir 在写 review.json 时才建，marker 漂到「尚未建目录 /
 * 未写任何 task review」的新 run 后，旧 run 里齐备的 review.json 全部失联。resolveLatestExecuteRunId
 * 见 marker 非空即原样返回（不校验目录），接不住这种漂移；本函数无视 marker、只看真实目录内容，
 * 供 enforceReviewJsonGate 在 marker 指向的 run 缺 tasks/ 时兜底重定位，避免误报「review.json 不存在」。
 * 全部 run 都无 tasks/（真没写 review）返回 null——调用方维持原阻断，不误放行。
 *
 * @param {{ runtimeRoot: string }} opts
 * @returns {string|null} 含 tasks/ 的最新 runId，无则 null
 */
export function resolveLatestExecuteRunIdWithTasks({ runtimeRoot, changeName = null }) {
  try {
    const runsDir = join(runtimeRoot, 'execute-runs')
    if (!existsSync(runsDir)) return null
    const entries = readdirSync(runsDir)
      .map(e => ({ e, p: join(runsDir, e) }))
      .filter(x => { try { return statSync(x.p).isDirectory() } catch { return false } })
      .filter(x => { try { return statSync(join(x.p, 'tasks')).isDirectory() } catch { return false } })
      .map(x => ({ e: x.e, mtime: statSync(x.p).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime)
    if (entries.length === 0) return null
    // changeName 给定时优先 change 戳等值的 run（坑 worktree-cleanup-marker-chain：mtime 最新
    // 会错拿其他变更的 run）；无戳命中退 mtime 最新——但排除「戳属他变更」的有主 run（坑
    // exec-run-id-same-second-collision 收尾，2026-09-10 驾驭小结第二批②：与
    // resolveExecuteRunForChange / resolveLatestExecuteRunId 同语义，戳存在且不等值 = 有明确
    // 主人，误拿即串台）。无 changeName（旧行为，调用方 marker 漂移兜底）纯 mtime 零回归。
    if (changeName) {
      for (const x of entries) {
        try {
          const c = readFileSync(join(runsDir, x.e, 'change'), 'utf8').trim()
          if (c === changeName) return x.e
        } catch {}
      }
      const ownerless = entries.find(x => {
        try { return !existsSync(join(runsDir, x.e, 'change')) } catch { return true }
      })
      if (ownerless) return ownerless.e
      return null
    }
    return entries[0].e
  } catch {
    return null
  }
}

export function resolveLatestExecuteRunId({ runtimeRoot, changeName }) {
  const marker = runtimeStatePath(runtimeRoot, `current-execute-run-id-${changeName}`)
  try {
    if (existsSync(marker)) {
      const c = readFileSync(marker, 'utf8').trim()
      if (c && !isValidExecuteRunId(c)) console.warn(`[sillyspec] execute run marker 内容非法（期望 exec-YYYY-MM-DD-HHMMSS，实得 ${JSON.stringify(c.slice(0, 60))}），忽略并回退目录扫描`)
      if (isValidExecuteRunId(c)) return c
    }
  } catch {}
  // marker 缺失（worktree cleanup / 归档清理 / 并行会话误删——坑 worktree-cleanup-marker-chain）
  // 时不再盲目取 mtime 最新（会拿到其他变更的 run）：先按 change 归属戳过滤，命中才返回；
  // 无戳（旧 run）退 mtime 最新——但排除「戳属他变更」的有主 run（坑
  // exec-run-id-same-second-collision 收尾，2026-09-10 驾驭小结第二批②：writeTaskReview 在
  // marker 缺失场景靠本函数定位 run，误拿有主 run 即把本变更 review.json 写进他变更 run 的
  // tasks/——串台残余入口。与 resolveExecuteRunForChange 的覆盖度启发排除同语义）；全部 run
  // 有主 → null（宁缺毋错，调用方走「无 run」分支而非错写）。
  try {
    const candidates = listExecuteRunCandidates(runtimeRoot, changeName)
    if (candidates.stamped.length > 0) return candidates.stamped[0]
    const ownerless = candidates.all.find(runId => readExecuteRunChangeStamp(runtimeRoot, runId) === null)
    if (ownerless) return ownerless
  } catch {}
  return null
}

// ── execute run 的 change 归属戳（坑 worktree-cleanup-marker-chain 根治）──
//
// 背景：run 目录 execute-runs/<runId>/ 本身不带变更身份，change→run 的唯一链接是
// current-execute-run-id-<change> marker；worktree cleanup / 归档 marker 清理 / 并行会话
// 误删后链即断，各 fallback（mtime 最新）会错拿其他变更的 run → archive 完成度报告把
// 已实现 task 全报「review.json 缺失」，只能手工回填。
// 修法：marker 写入点同步在 run 目录落 `change` 戳；marker 断裂后按戳精确归属，
// 旧 run（无戳）退回覆盖度启发式（run 的 tasks/ 含本变更 task-NN review 才算命中）。

/**
 * 在 run 目录写入 change 归属戳（execute-runs/<runId>/change，内容为 changeName）。
 * 与 marker 写入点同步调用（stage.js 主点 + gates.js/task-review.js 补写点）。
 * best-effort：失败仅 warn 不抛（戳是归属优化的载体，缺了退回覆盖度启发式，不阻断主流程）。
 * @param {string} runtimeRoot
 * @param {string} runId
 * @param {string} changeName
 */
export function stampExecuteRunChange(runtimeRoot, runId, changeName) {
  if (!runtimeRoot || !runId || !changeName) return
  try {
    // run 目录可能尚未创建（本 helper 先于 review 落盘调用的路径）——mkdir 保证自洽
    mkdirSync(join(runtimeRoot, 'execute-runs', runId), { recursive: true })
    writeFileSync(join(runtimeRoot, 'execute-runs', runId, 'change'), changeName + '\n')
  } catch (e) {
    console.warn(`[sillyspec] execute run change 戳写入失败（归属 fallback 退回覆盖度启发式，不阻断）: ${e.message}`)
  }
}

/**
 * 读 run 目录的 change 归属戳。
 * @returns {string|null} 戳内容（trim 后非空），无戳/读失败返回 null
 */
export function readExecuteRunChangeStamp(runtimeRoot, runId) {
  try {
    const c = readFileSync(join(runtimeRoot, 'execute-runs', runId, 'change'), 'utf8').trim()
    return c || null
  } catch { return null }
}

/**
 * 扫描 execute-runs/ 候选 run（mtime 最新优先），按 change 归属戳分组。
 * @returns {{ stamped: string[], all: string[] }} stamped=戳等 changeName 的 runId（新→旧）；
 *   all=全部 runId（新→旧，含无戳旧 run，供覆盖度启发式与向后兼容 fallback）
 */
function listExecuteRunCandidates(runtimeRoot, changeName) {
  const runsDir = join(runtimeRoot, 'execute-runs')
  const out = { stamped: [], all: [] }
  if (!existsSync(runsDir)) return out
  const entries = readdirSync(runsDir)
    .map(e => ({ e, p: join(runsDir, e) }))
    .filter(x => { try { return statSync(x.p).isDirectory() } catch { return false } })
    .map(x => ({ e: x.e, mtime: statSync(x.p).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)
  for (const x of entries) {
    out.all.push(x.e)
    if (changeName && readExecuteRunChangeStamp(runtimeRoot, x.e) === changeName) out.stamped.push(x.e)
  }
  return out
}

/**
 * 判定 run 对本变更 taskIds 的覆盖度：tasks/ 下存在多少个 task-NN/review.json ∈ taskIds。
 * taskIds 为空时退化为「tasks/ 下存在任意 task-NN/review.json」（保守启发）。
 * @returns {number} 命中的 review 数
 */
function executeRunCoverage(runtimeRoot, runId, taskIds) {
  try {
    const tasksDir = join(runtimeRoot, 'execute-runs', runId, 'tasks')
    if (!existsSync(tasksDir)) return 0
    const entries = readdirSync(tasksDir).filter(e => /^task-\d+$/.test(e))
    if (taskIds.length > 0) return entries.filter(e => taskIds.includes(e) && existsSync(join(tasksDir, e, 'review.json'))).length
    return entries.filter(e => existsSync(join(tasksDir, e, 'review.json'))).length
  } catch { return 0 }
}

/**
 * 归属化解析本变更的 execute run（marker 链断裂的根治入口）。
 *
 * 解析顺序：
 *   1. marker（格式校验）指向的 run，若其对本变更有覆盖（tasks/ 有本变更 review）或戳匹配 → 用它；
 *   2. marker 缺失/非法/零覆盖（坑10 型漂移：marker 指向空 run）→ 扫描候选：
 *      a. change 戳等值的最新的 run；
 *      b.（旧 run 无戳）覆盖度 ≥1 的最新 run；
 *   3. 都不命中 → null（调用方降级，报告明确「run 无法归属」而非「review 全缺」）。
 *
 * fail-safe：任何异常 → null，绝不抛。
 * @param {{ runtimeRoot: string, changeName: string, taskIds?: string[] }} opts
 * @returns {{ runId: string, origin: 'marker'|'stamp'|'coverage', relocated?: boolean }|null}
 */
export function resolveExecuteRunForChange({ runtimeRoot, changeName, taskIds = [] }) {
  try {
    // 1. marker
    let markerRunId = null
    try {
      const marker = runtimeStatePath(runtimeRoot, `current-execute-run-id-${changeName}`)
      if (existsSync(marker)) {
        const c = readFileSync(marker, 'utf8').trim()
        if (c && !isValidExecuteRunId(c)) console.warn(`[sillyspec] execute run marker 内容非法（期望 exec-YYYY-MM-DD-HHMMSS，实得 ${JSON.stringify(c.slice(0, 60))}），忽略并回退归属扫描`)
        if (isValidExecuteRunId(c)) markerRunId = c
      }
    } catch {}
    if (markerRunId) {
      const stamped = readExecuteRunChangeStamp(runtimeRoot, markerRunId) === changeName
      const covered = executeRunCoverage(runtimeRoot, markerRunId, taskIds)
      if (stamped || covered > 0) return { runId: markerRunId, origin: 'marker' }
      // marker 零覆盖且无戳：疑似漂移（坑10：marker 在、真实 review 在别的 run），下探扫描
    }

    // 2. 扫描：戳优先 → 覆盖度启发（旧 run）。
    // 覆盖度启发跳过「戳属他变更」的 run：task-NN 命名跨变更同构（都从 task-01 起），只看覆盖度
    // 会把他变更 run 的 task-01 review 误配给本变更；戳存在且不等值 = 该 run 有明确主人，排除。
    const candidates = listExecuteRunCandidates(runtimeRoot, changeName)
    if (candidates.stamped.length > 0) {
      return { runId: candidates.stamped[0], origin: 'stamp', relocated: markerRunId ? markerRunId !== candidates.stamped[0] : true }
    }
    for (const runId of candidates.all) {
      const stamp = readExecuteRunChangeStamp(runtimeRoot, runId)
      if (stamp && stamp !== changeName) continue
      if (executeRunCoverage(runtimeRoot, runId, taskIds) > 0) {
        return { runId, origin: 'coverage', relocated: markerRunId ? markerRunId !== runId : true }
      }
    }
    return null
  } catch {
    return null
  }
}

// ── 归因模式分流（2026-09-14-change-ownership-guards task-03 / D-004@v1 / FR-03）──
// 草稿/changedFiles 归因的取数源路由：判定源=changes.isolation_mode 列（DB 读，meta 缺失也可判，
// 与 change-registry.readChangeIsolation 同列；此处直连 db.js 读——task-review 是叶子模块，
// 静态 import progress.js 会成环 progress→consistency-doctor→task-review）。进程内按
// dbPath+change 缓存（CLI 短进程生命周期内 isolation_mode 不变，避免重复 open/init）。
const _isolationModeCache = new Map()

/**
 * 读 changes.isolation_mode（只读；无库/无行/读失败 → null）。DB 路径候选序：
 * platformOpts.specRoot > specDriftAnchor > specBase > cwd/.sillyspec（首个存在 sillyspec.db 的根）。
 * 模块内函数（非 export——check-syntax 22e-b 死码门禁：无跨文件消费不导出）。
 * @param {{ cwd: string, specBase: string, platformOpts?: object, changeName: string }} opts
 * @returns {string|null} isolation_mode（'worktree'|'native-worktree'|'in-place-fallback'）或 null
 */
function readChangeIsolationMode({ cwd, specBase, platformOpts = {}, changeName }) {
  if (!changeName) return null
  const roots = []
  const addRoot = (r) => { if (r && !roots.includes(r)) roots.push(r) }
  addRoot(platformOpts && platformOpts.specRoot)
  addRoot(platformOpts && platformOpts.specDriftAnchor)
  addRoot(specBase)
  addRoot(join(cwd, '.sillyspec'))
  for (const root of roots) {
    const dbPath = join(root, '.runtime', 'sillyspec.db')
    if (!existsSync(dbPath)) continue
    const key = dbPath + '::' + changeName
    if (_isolationModeCache.has(key)) return _isolationModeCache.get(key)
    let mode = null
    try {
      const db = new DB(dbPath)
      db.init()
      const row = db.getDb().prepare('SELECT isolation_mode FROM changes WHERE name = ?').get(changeName)
      mode = (row && typeof row.isolation_mode === 'string' && row.isolation_mode) || null
    } catch { mode = null }
    _isolationModeCache.set(key, mode)
    return mode
  }
  return null
}

/**
 * 归因取数源路由（单一入口，草稿生成 generateTaskReviewDrafts 与 mechanics 代算 writeTaskReview
 * 两处共用）。判定优先级（D-004）：
 *   1. DB isolation_mode ∈ {worktree, native-worktree} → worktree 归因：worktree 目录活则原口径
 *      （resolveVerifyChangedFiles meta 路径 + porcelain 并入，零回归）；meta 缺失/in-place meta/
 *      目录已删 → 分支 ref 口径（merge-base(主仓 HEAD, 分支 tip)..tip 的 commit diff + worktree
 *      目录在则 porcelain 并入，与 verify reconcile 同口径）。分支 ref 也已删（cleanup 后态）→
 *      fail-closed 空集 +「不可归因（worktree 已清理）」注记，绝不回退主仓窗口（复审残留①）。
 *   2. DB in-place-fallback 但 meta 判 worktree 且目录活 → 仍取 worktree（fail-safe：不因 DB 行
 *      陈旧切向主仓共享脏窗口——归因源只会更隔离不会更共享），注记不一致。
 *   3. 其余（DB in-place / NULL）→ 主仓窗口原行为零回归；NULL 且 meta 缺失加存量路由注记
 *      （存量态不追求完美只保安全，D-004 残留②/R-04）。
 * meta 在时交叉校验不一致以 DB 为准（方向 1 的 worktree 覆盖）；返回 notes 逐条说明路由依据。
 *
 * @param {{ cwd: string, changeName: string, specBase: string, platformOpts?: object }} opts
 * @returns {{ mode: 'worktree'|'worktree-branch'|'worktree-cleaned'|'main-window', diffFiles: string[]|null, notes: string[], meta: object|null, mergeGitDir: string|null, branch?: string, branchBase?: string, branchHead?: string }}
 */
function resolveAttributionDiffFiles({ cwd, changeName, specBase, platformOpts = {} }) {
  const notes = []
  const wm = new WorktreeManager({ cwd })
  let meta = null
  try { meta = wm.getMeta(changeName) } catch { meta = null }
  const iso = readChangeIsolationMode({ cwd, specBase, platformOpts, changeName })
  const isoWorktree = iso === 'worktree' || iso === 'native-worktree'

  if (isoWorktree) {
    const wtGitDir = (meta && meta.worktreePath && meta.mode !== 'in-place-fallback' && existsSync(meta.worktreePath))
      ? meta.worktreePath
      : null
    if (wtGitDir) {
      if (meta.mode !== iso) notes.push(`meta.mode=${meta.mode} 与 DB isolation_mode=${iso} 不一致——以 DB 为准（同属 worktree 族，归因源不变）`)
      return { mode: 'worktree', diffFiles: resolveVerifyChangedFiles(cwd, changeName, null, { specBase }), notes, meta, mergeGitDir: wtGitDir }
    }
    // meta 缺失 / in-place meta / worktree 目录已删：分支 ref 判定（不落主仓窗口）
    const branch = (meta && meta.branch) || `sillyspec/${changeName}`
    let branchTip = null
    try { branchTip = runGit(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]) } catch { branchTip = null }
    if (!branchTip) {
      notes.push(`不可归因（worktree 已清理）——DB 判 worktree（isolation_mode=${iso}）但分支 ref ${branch} 不存在（cleanup 后态），fail-closed 空集，不回退主仓窗口`)
      return { mode: 'worktree-cleaned', diffFiles: [], notes, meta, mergeGitDir: null }
    }
    let branchBase = null
    let files = []
    try {
      const mainHead = runGit(cwd, ['rev-parse', 'HEAD'])
      const mb = mainHead ? runGit(cwd, ['merge-base', branchTip, mainHead]) : null
      branchBase = mb || mainHead || null
      if (branchBase) {
        files = String(runGit(cwd, ['diff', '--name-only', branchBase, branchTip]) || '')
          .split('\n').map(p => p.replace(/^"|"$/g, '').replace(/\\/g, '/').trim())
          .filter(p => p && p !== '.sillyspec' && !p.startsWith('.sillyspec/'))
      }
    } catch { /* 已提交口径 git 失败 → 空集 fail-closed（不回退主仓窗口） */ }
    // 未提交并入：约定路径 worktree 目录仍在（meta 失联孤儿）→ porcelain（与 verify reconcile 同口径）
    const wtDirGuess = join(wm.worktreeBase, changeName)
    if (existsSync(wtDirGuess)) {
      try {
        const st = runGit(wtDirGuess, ['status', '--porcelain', '--untracked-files=all'], { trim: false })
        const wtFiles = parsePorcelainFiles(st)
          .map(p => String(p).replace(/\\/g, '/'))
          .filter(p => p !== '.sillyspec' && !p.startsWith('.sillyspec/'))
        files = [...new Set([...files, ...wtFiles])]
      } catch { /* porcelain 失败退回 commit diff 口径 */ }
    }
    notes.push(`meta 缺失/失效，DB isolation_mode=${iso} 判 worktree——归因源=worktree 分支 ${branch} diff（base..HEAD+porcelain，与 verify reconcile 同口径），不落主仓共享脏窗口`)
    return { mode: 'worktree-branch', diffFiles: files, notes, meta, mergeGitDir: null, branch, branchBase, branchHead: branchTip }
  }

  if (iso === 'in-place-fallback' && meta && meta.mode !== 'in-place-fallback'
    && meta.worktreePath && existsSync(meta.worktreePath)) {
    notes.push(`DB isolation_mode=in-place-fallback 但 meta.mode=${meta.mode}——worktree 分支仍是隔离归因源（fail-safe：不因 DB 行陈旧切向主仓共享窗口），按 meta 取 worktree 归因`)
    return { mode: 'worktree', diffFiles: resolveVerifyChangedFiles(cwd, changeName, null, { specBase }), notes, meta, mergeGitDir: meta.worktreePath }
  }

  // in-place（DB 或 meta）与 NULL 存量：主仓窗口（原行为零回归）
  if (!meta && iso === null) {
    notes.push('isolation_mode 未登记（存量变更/无 DB 行）且 worktree meta 缺失——按主仓窗口归因（存量兼容路由，D-004 残留②：不追求完美只保安全）')
  }
  const mergeGitDir = meta
    ? ((meta.worktreePath && meta.mode !== 'in-place-fallback' && existsSync(meta.worktreePath)) ? meta.worktreePath : cwd)
    : null
  return { mode: 'main-window', diffFiles: resolveVerifyChangedFiles(cwd, changeName, null, { specBase }), notes, meta, mergeGitDir }
}

/**
 * worktree/in-place 改动文件集：porcelain 未提交 ∪ committed merge-base 补齐——口径单一化。
 * 口径出处：D-004@v1（worktree 归因唯一事实源 = worktree 分支 diff + porcelain，决策库
 * decisions/worktree.md）+ 变更 2026-09-15-worktree-dual-truth-gates §4 / FR-04；坑④
 * worktree-tick-guard-commit-only（2026-09-15 实证）：勾选守卫 prefetchDiffFileSet
 * （run/complete.js）只算 base..head（已提交），子代理默认不 commit 时守卫恒空跳过勾选——
 * 本 helper 是「草稿归属并入段（generateTaskReviewDrafts）」与「勾选守卫（prefetchDiffFileSet）」
 * 两处的单一真相。已知残留 R-09：resolveVerifyChangedFiles（verify-postcheck.js）内另有同型
 * 补齐段（form A 专属：滤网保 .sillyspec/docs/** 交付物，与本 helper 的整前缀滤网不同），
 * 本次不动，待该函数下次触碰时统一。
 *
 * 行为契约：
 *   - meta 缺省时内部 WorktreeManager.getMeta 自取（try/catch → null）。
 *   - gitDir = meta.worktreePath（mode 非 in-place-fallback 且目录存在）否则 cwd——
 *     in-place 退化取 cwd（保住现状 in-place 主仓 porcelain 并入，不丢，R-08）；
 *     meta 完全缺失时同样取 cwd（与被并入段 mergeGitDir 语义一致）。
 *   - porcelain：status --porcelain --untracked-files=all（parsePorcelainFiles 解析），
 *     滤 .sillyspec 前缀（与被替换的草稿并入段同口径）。
 *   - committed 补齐（仅 gitDir !== cwd，防双并）：merge-base(主仓 HEAD, wtHEAD)..wtHEAD
 *     的 diff --name-only——worktree 内已 commit 的改动对主仓 base..head 与 status 双不可见
 *     （「先提交则 diff 空」时序两难）；git 失败 fail-open 忽略。
 *   - 返回正斜杠归一去重数组；任何 git 异常 → 已收集部分或 []（fail-open，不阻断调用方）。
 *
 * @param {string} cwd 主仓根
 * @param {string} changeName 变更名
 * @param {object|null} [meta] 预取的 worktree meta（缺省内部 getMeta 自取）
 * @param {object} [opts] 预留（对齐 design 接口签名）
 * @returns {string[]} 正斜杠归一文件集（git 失败 → 已收集部分或 []，fail-open）
 */
export function collectWorktreeChangedFiles(cwd, changeName, meta = null, opts = {}) {
  const files = new Set()
  if (!cwd || !changeName) return []
  let m = meta
  if (m == null) {
    try { m = new WorktreeManager({ cwd }).getMeta(changeName) } catch { m = null }
  }
  const gitDir = (m?.worktreePath && m.mode !== 'in-place-fallback' && existsSync(m.worktreePath))
    ? m.worktreePath
    : cwd
  const keep = (p) => p && p !== '.sillyspec' && !p.startsWith('.sillyspec/')
  // 未提交：worktree（in-place 退化=主仓）porcelain 全量（含 untracked）
  try {
    const st = runGit(gitDir, ['status', '--porcelain', '--untracked-files=all'], { trim: false })
    for (const p of parsePorcelainFiles(st)) if (keep(p)) files.add(p)
  } catch { /* porcelain 失败 → 返回已收集部分（fail-open） */ }
  // 已提交补齐：merge-base(主仓 HEAD, wtHEAD)（= 创建锚点）..wtHEAD 的 commit diff。
  // in-place（gitDir===cwd）时已提交改动在主仓 diff 内，跳过防双并；失败 fail-open 忽略。
  if (gitDir !== cwd) {
    try {
      const mainHead = runGit(cwd, ['rev-parse', 'HEAD'])
      const wtHead = runGit(gitDir, ['rev-parse', 'HEAD'])
      const mb = (mainHead && wtHead) ? runGit(gitDir, ['merge-base', wtHead, mainHead]) : null
      if (mb) {
        const out = String(runGit(gitDir, ['diff', '--name-only', mb, wtHead]) || '')
        for (let p of out.split('\n')) {
          p = p.replace(/^"|"$/g, '').replace(/\\/g, '/').trim()
          if (keep(p)) files.add(p)
        }
      }
    } catch { /* 已提交补齐失败忽略（fail-open，不拖垮未提交并入） */ }
  }
  return [...files]
}

/**
 * worktree execute「主 agent 直接实现」模式收尾兜底：per-task review.json 缺失时，
 * 据 git diff base..head 按 task allowed_paths 归属，自动落盘 cannot_verify 草稿。
 *
 * 根因（坑 worktree-execute-apply-friction 坑2）：per-task review.json 无程序化 writer，
 * 全靠子代理手写；主 agent 统一实现强依赖链/机械 task 时不走子代理 review 流程 →
 * review.json 全缺，execute --done 的 Task Review Gate 报「task-XX 缺少 review.json」阻断。
 *
 * 复用（与 Task Review Gate / verify 同源，单一真相）：
 *   - resolveVerifyChangedFiles（worktree-aware，meta.json 为权威）→ base..head diff 文件集
 *   - WorktreeManager.getMeta → baseHash（base）+ worktreePath（决定 head/gitDir，同 gates.js reviewGitDir）
 *   - parseAllowedPaths + pathMatches（同 worktree-apply Gate2 口径）→ task 文件归属
 *   - exec-id 解析同 gates.js:269 / autoCheckPlanFromReviews：current-execute-run-id-<change> marker，
 *     缺失则 generateExecuteRunId + 落盘（保证草稿与后续 gate 读同一 run 目录）
 *
 * 行为：
 *   - 仅 review.json 不存在时写（幂等，已有人工/子代理 verdict 一律跳过，绝不覆盖）
 *   - changedFiles 为空的 task 不生成（verifyReviewGitEvidence 判空 diff 伪造，留给 agent）
 *   - 草稿 verdict=cannot_verify + 非空 requiredEvidence（过 schema，流转 archive 归档前兑现）
 *   - 不属任何 task 的文件累计 unattributed（顺带修复/非源码），不强塞某 task
 *
 * fail-open：任何异常 → 返回统计，仅 console.warn，不阻断 execute 完成（草稿是兜底，
 * 缺了也只是退回原状——gate 报缺 review.json，agent 手补，不比修复前差）。
 *
 * @param {{ changeName: string, cwd: string, platformOpts?: object, ctx?: object|null }} opts
 * @returns {Promise<{ generated: number, skipped: number, unattributed: string[], reason?: string, executeRunId?: string }>}
 */
export async function generateTaskReviewDrafts({ changeName, cwd, platformOpts = {}, ctx = null }) {
  const specBase = platformOpts.specRoot || join(cwd, '.sillyspec')
  const runtimeRoot = resolveRuntimeRoot(platformOpts, specBase)
  const changeDir = join(specBase, 'changes', changeName)
  const tasksDir = join(changeDir, 'tasks')

  if (!changeName) {
    return { generated: 0, skipped: 0, unattributed: [], reason: '无 changeName' }
  }
  // 无 task 卡片目录 → 非多 task 变更，无需补草稿
  if (!existsSync(tasksDir)) {
    return { generated: 0, skipped: 0, unattributed: [], reason: '无 tasks/ 目录' }
  }

  // exec-id：与 Task Review Gate（gates.js:269）/ autoCheckPlanFromReviews 同源
  const runIdFile = runtimeStatePath(runtimeRoot, 'current-execute-run-id-' + changeName)
  let executeRunId = ''
  try {
    if (existsSync(runIdFile)) {
      const c = readFileSync(runIdFile, 'utf8').trim()
      if (c && !isValidExecuteRunId(c)) console.warn(`[sillyspec] execute run marker 内容非法（期望 exec-YYYY-MM-DD-HHMMSS，实得 ${JSON.stringify(c.slice(0, 60))}），视为缺失重新生成`)
      if (isValidExecuteRunId(c)) executeRunId = c
    }
  } catch {}
  if (!executeRunId) {
    executeRunId = generateExecuteRunId(changeName)
    // D-001#1 fallback 写入点：mkdir execute-runs/<runId>/tasks 先于 marker（不变量：marker 在则目录在）。
    // 保留 fail-open 契约（调用方 catch 降级）——只去静默：失败 console.error 留痕，不 throw
    //（草稿兜底缺了也只是退回 gate 报缺 review.json，不比修复前差）。
    try {
      // 排他认领（坑 exec-run-id-same-second-collision）：并行会话同秒 runId 碰撞在认领处消解
      executeRunId = claimExecuteRunId(runtimeRoot, executeRunId)
      mkdirSync(join(runtimeRoot, 'execute-runs', executeRunId, 'tasks'), { recursive: true })
      writeFileSync(runIdFile, executeRunId + '\n')
      stampExecuteRunChange(runtimeRoot, executeRunId, changeName)
    } catch (e) {
      console.error(`[sillyspec] execute run marker/目录写入失败（降级继续，草稿落盘仍尝试）: ${e.message}`)
    }
  }

  // ── 归因模式分流（task-03 / D-004@v1）：判定源=changes.isolation_mode（DB 读）──
  // worktree 模式（含 meta 缺失回退态）归因唯一源=worktree 分支 diff（绝不落主仓共享脏窗口，
  // troubleshooting §65 事件②根因）；in-place 维持主仓窗口；NULL 存量按 meta 在场路由。
  // 分流自身异常 → 退回原 resolveVerifyChangedFiles 口径（fail-open，不比修复前差）。
  let attribution
  try {
    attribution = resolveAttributionDiffFiles({ cwd, changeName, specBase, platformOpts })
  } catch (e) {
    attribution = { mode: 'main-window', diffFiles: resolveVerifyChangedFiles(cwd, changeName, null, { specBase }), notes: [`归因分流解析异常（${e && e.message ? e.message : e}）——退回原口径`], meta: null, mergeGitDir: null }
  }
  for (const note of attribution.notes) console.log(`[sillyspec] 归因注记：${note}`)
  // base..head diff 文件集（worktree-aware；null=git 不可用，[]=无 commit diff）
  let diffFiles = attribution.diffFiles
  // ⚠️ 并入 worktree 未提交改动（坑 draft-attribution-uncommitted-worktree，2026-08-21 实证）：
  // 子代理默认不 commit（execute 复盘 a 同源事实），真实改动全在 worktree working-tree——只看
  // base..HEAD commit diff 时归属恒空，9/9 草稿全成「无归属」靠主代理手写升级。与
  // verifyReviewGitEvidence 的 working-tree 并入口径同源：status --porcelain 文件（排除
  // .sillyspec/ 运行时产物）并入归属集，按 allowed_paths 正常路径归属；review.head 仍为 HEAD
  // commit——evidence 校验对「commit diff 空 + working-tree 有改动」明示不判伪造，语义一致。
  // D-004 后仅在归因源指向活跃 worktree 目录 / in-place meta（mergeGitDir）时执行——
  // worktree-branch/cleaned 归因的未提交并入已在 resolveAttributionDiffFiles 内按同口径完成。
  if (attribution.mergeGitDir) {
    try {
      // D-004@v1 口径单一化（坑④ worktree-tick-guard-commit-only，2026-09-15 实证）：原手写
      // 并入段（porcelain 未提交 + committed merge-base 补齐两段）收口为
      // collectWorktreeChangedFiles 单一真相——勾选守卫 prefetchDiffFileSet（run/complete.js）
      // 与本草稿归属自此消费同一口径（原「两处口径须同步改」注记就此作废，单一真相在 helper）。
      // in-place（mergeGitDir===cwd）时 helper 同取 cwd porcelain（现状主仓并入不丢）。
      // resolveVerifyChangedFiles（verify-postcheck.js）内另有同型补齐段（form A 专属，滤网保
      // .sillyspec/docs/** 交付物），已知残留 R-09，本次不动。
      const mergedFiles = collectWorktreeChangedFiles(cwd, changeName, attribution.meta)
      if (mergedFiles.length > 0) {
        diffFiles = [...new Set([...(Array.isArray(diffFiles) ? diffFiles : []), ...mergedFiles])]
        console.log(`[sillyspec] 草稿归属并入 worktree 改动 ${mergedFiles.length} 个（未提交 porcelain + 已提交 merge-base 补齐，按 allowed_paths 归属）`)
      }
    } catch { /* working-tree 并入失败退回 commit diff 口径（fail-open，不阻断草稿） */ }
  }
  // 单仓模式（无 ctx）：主仓无 diff 即无任何 task 可生成 → 提前返回（原逻辑零回归）。
  // 有 ctx：主仓无 diff 不阻断——跨仓 task 的 diff 在跨仓仓根独立取（per-task），主仓 task 自然跳过（空 changedFiles）。
  // 终态空源（D-004）：worktree-cleaned（DB 判 worktree 但分支 ref 已删）空集的 reason 显式
  // 注记「不可归因」，与普通「无 diff」区分——绝不回退主仓窗口补救。
  if (!ctx && (!diffFiles || diffFiles.length === 0)) {
    return {
      generated: 0, skipped: 0, unattributed: [], executeRunId,
      reason: attribution.mode === 'worktree-cleaned'
        ? '不可归因（worktree 已清理）——DB 判 worktree 但分支 ref 已删，fail-closed 空集（不回退主仓窗口）'
        : 'base..head 无代码 diff（改动未 commit？）',
    }
  }

  // base/head + gitDir：与 gates.js reviewGitDir 同源（worktree 优先，in-place 回退 cwd）
  // 有 ctx 时主仓 base/head 仅供主仓 task 用；ctx 主仓 entry 也可提供 base（meta.baseHash 同源）。
  // 主仓 base/head 解析失败 + 无 ctx → 提前返回（原逻辑）；有 ctx → 仅记 null，主仓 task 后续跳过（不阻断跨仓 task）。
  let base = null
  let head = null
  let reviewGitDir = cwd
  try {
    const wm = new WorktreeManager({ cwd })
    const meta = wm.getMeta(changeName)
    base = (meta && resolveWorktreeBase(meta).base) || null
    if (meta && meta.worktreePath && meta.mode !== 'in-place-fallback' && existsSync(meta.worktreePath)) {
      reviewGitDir = meta.worktreePath
    }
  } catch {}
  if (!base) {
    if (!ctx) {
      return { generated: 0, skipped: 0, unattributed: diffFiles, executeRunId, reason: '无 worktree meta.baseHash（无法定 base/head）' }
    }
    // 有 ctx：主仓 base 缺失（主仓无 worktree / 单纯跨仓 change）→ 主仓 task 后续跳过，跨仓 task 照常
  } else {
    try {
      head = runGit(reviewGitDir, ['rev-parse', 'HEAD'])
    } catch {
      if (!ctx) {
        return { generated: 0, skipped: 0, unattributed: diffFiles, executeRunId, reason: 'git rev-parse HEAD 失败（' + reviewGitDir + '）' }
      }
      // 有 ctx：主仓 HEAD 失败不阻断跨仓 task；head 留 null，主仓 task 后续按空 changedFiles 跳过
    }
  }
  // worktree-branch 归因的 base/head 锚定（task-03 / D-004）：meta 缺失但分支 ref 活着时用
  // merge-base(主仓 HEAD, 分支 tip)=创建锚点..分支 tip 锚定——DB 判 worktree 的回退态仍能
  // 生成带真实 git 锚点的草稿（否则上方「无 meta.baseHash」早退白费分支归因成果）。分支 ref
  // 在主仓共享 .git 内，reviewGitDir=cwd 可解析，evidence 校验的 base..head diff 与归因同源。
  if (!base && attribution.branchBase && attribution.branchHead) {
    base = attribution.branchBase
    head = attribution.branchHead
    reviewGitDir = cwd
  }

  const taskFiles = readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f)).sort()
  let generated = 0
  let skipped = 0
  let noAttributionCount = 0
  const attributed = new Set()

  for (const tf of taskFiles) {
    const taskId = tf.replace(/\.md$/, '')
    const reviewDir = join(runtimeRoot, 'execute-runs', executeRunId, 'tasks', taskId)
    const reviewPath = join(reviewDir, 'review.json')

    // 幂等：review.json 已存在（无论合法/解析错/schema 错）一律跳过，绝不覆盖人工/子代理 verdict
    // 双重守卫：readReview 判定 + existsSync 兜底（坑 task-review-draft-overwrite：已存在真实
    // review 仍被草稿覆盖的变体——readReview 路径/权限异常时 existsSync 作为最后防线）
    const existing = readReview(reviewPath)
    if (existing.ok || existing.parseError || existing.schemaError) {
      skipped++
      continue
    }
    if (existsSync(reviewPath)) {
      // readReview 未捕获但文件存在（极端：权限/路径长度等）→ 宁跳不覆盖
      skipped++
      continue
    }

    const content = readFileSync(join(tasksDir, tf), 'utf8')
    const allowedPaths = parseAllowedPaths(content)

    // ── 多仓分支（design §6 A2 / D-006 / D-010）：跨仓 task 用 task 卡双锡点 + 跨仓仓 diff ──
    const taskRepo = normalizeRepoKey(parseRepo(content))
    const crossEntry = (ctx && taskRepo !== DEFAULT_REPO_KEY) ? ctx.resolve(taskRepo) : null
    let taskBase = base
    let taskHead = head
    let taskChangedFiles
    let draftRepo

    if (crossEntry) {
      // 跨仓 task：base/head 必须读 task 卡锡点（跨仓仓无 meta.json）。缺任一 → 跳过留给 agent。
      const baseCommit = parseBaseCommit(content)
      const headCommit = parseHeadCommit(content)
      if (!baseCommit || !headCommit) {
        skipped++
        continue
      }
      taskBase = baseCommit
      taskHead = headCommit
      draftRepo = taskRepo
      // 跨仓 diff 在跨仓仓根跑（base..head 锡点锚定，非瞬时 HEAD——D-010 head 精度）
      let crossDiffFiles = []
      try {
        const out = runGit(crossEntry.gitDir, ['diff', '--name-only', `${baseCommit}..${headCommit}`])
        crossDiffFiles = out ? out.split('\n').filter(Boolean).map(p => p.replace(/\\/g, '/')) : []
      } catch {
        // git diff 失败（锡点非真实 commit 等）→ 不生成伪造草稿，留给 agent 手补
        skipped++
        continue
      }
      taskChangedFiles = allowedPaths.length > 0
        ? crossDiffFiles.filter(f => allowedPaths.some(p => pathMatches(f, p)))
        : crossDiffFiles
    } else {
      // 主仓 task（taskRepo='main' 或无 ctx 跨仓解析失败 → 退单仓口径）
      // diffFiles 可能为 null（git 不可用）——有 ctx 时主仓 git 异常不阻断跨仓 task，主仓 task 自然跳过。
      const mainDiff = Array.isArray(diffFiles) ? diffFiles : []
      taskChangedFiles = allowedPaths.length > 0
        ? mainDiff.filter(f => allowedPaths.some(p => pathMatches(f, p)))
        : []
    }

    // 主仓 task 缺 base/head（meta 缺失 / HEAD 解析失败，见上方 :968-981 注释承诺的"后续跳过"）：
    // 跳过留给 agent 手补。此前 null.slice(0,8) 直接 TypeError 崩掉整个草稿生成（体检 BUG-06）
    if (!crossEntry && (!taskBase || !taskHead)) {
      skipped++
      continue
    }
    // unattributed 只统计主仓 diff（跨仓 diff 路径相对跨仓仓根，与主仓 unattributed 语义无关）
    if (!crossEntry) {
      taskChangedFiles.forEach(f => attributed.add(f))
    }

    // 空 changedFiles 的 task 也生成「无归属」草稿（坑 task-review-draft-skip-leak，2026-08-21
    // 实证：task-08/task-10 两次都因 allowed_paths 未命中 diff 被静默跳过，--done gate 拦截后
    // agent 只能从零手写 review.json）。cannot_verify 草稿本就待复核（archive 归档前兑现
    // requiredEvidence），空 changedFiles 不触发 emptyDiff 伪造误判（该判定看真实 git diff 而非
    // review.changedFiles），shouldAutoCheckTask 零 diff 守卫也保证不会被自动勾选——草稿从
    // 「漏了让 agent 从零写」变成「给了骨架让 agent 升级 verdict」。
    if (taskChangedFiles.length === 0) {
      const draft = {
        schemaVersion: REVIEW_SCHEMA_VERSION,
        task: taskId,
        base: taskBase,
        head: taskHead,
        changedFiles: [],
        specVerdict: 'cannot_verify',
        qualityVerdict: 'cannot_verify',
        requiredEvidence: ['auto-generated draft (no-attributed-diff): ' + taskId +
          ' 的 allowed_paths 未命中本次 diff 任何文件（task 未实现 / 改动与他人同文件 / 路径不匹配 / 纯验证任务）——' +
          '需人工确认实际改动后升级 verdict，确属未实现则回 fail；若是纯验证任务（跑测试/部署验证/观测，无代码 diff 是本质属性），' +
          'task 卡 frontmatter 声明 task_type: verification + review 披露验证区间即走合法零 diff 通道'],
        reviewerNotes: 'auto-generated draft from git diff ' + taskBase.slice(0, 8) + '..' + taskHead.slice(0, 8) +
          ';verdict=未评审（无归属 diff 兜底草稿，坑 task-review-draft-skip-leak）',
      }
      if (draftRepo) draft.repo = draftRepo
      Object.assign(draft, reviewProvenanceStamp('generateTaskReviewDrafts:no-attribution'))
      // fail-open（对齐函数头契约 + execute-run-dir-fail-loud 测试锁定的「写失败返回统计不抛」）：
      // 无归属草稿写入失败（如 tasks/ 被普通文件占位 ENOTDIR）降级 skipped，不崩整个草稿生成
      try {
        mkdirSync(reviewDir, { recursive: true })
        writeFileSync(reviewPath, JSON.stringify(draft, null, 2) + '\n')
        generated++
        noAttributionCount++
      } catch (e) {
        console.error(`[sillyspec] task ${taskId} 无归属草稿落盘失败（降级留给 agent 手补）: ${e.message}`)
        skipped++
      }
      continue
    }

    const draft = {
      schemaVersion: REVIEW_SCHEMA_VERSION,
      task: taskId,
      base: taskBase,
      head: taskHead,
      changedFiles: taskChangedFiles,
      // 统一 commit 模式（坑 task-review-unified-commit-scope）：base..head 是整变更区间时，
      // diffPaths 把证据校验切片收窄到本 task 的 allowed_paths。仅在有归属切片时带
      // （无归属草稿 changedFiles 为空，带 diffPaths 会让切片空 → emptyDiff 误判伪造，
      // 与「留给 agent 复核升级」的草稿语义冲突）。
      ...(allowedPaths.length > 0 ? { diffPaths: allowedPaths } : {}),
      specVerdict: 'cannot_verify',
      qualityVerdict: 'cannot_verify',
      requiredEvidence: ['auto-generated draft: 待 agent 对照 ' + taskId + ' brief + diff 复核后升级为 pass/fail'],
      reviewerNotes: 'auto-generated draft from git diff ' + taskBase.slice(0, 8) + '..' + taskHead.slice(0, 8) + ';verdict=未评审（worktree execute 主 agent 实现模式兜底，坑2）',
    }
    if (draftRepo) draft.repo = draftRepo
    Object.assign(draft, reviewProvenanceStamp('generateTaskReviewDrafts'))
    mkdirSync(reviewDir, { recursive: true })
    writeFileSync(reviewPath, JSON.stringify(draft, null, 2) + '\n')
    generated++
  }

  const unattributed = (Array.isArray(diffFiles) ? diffFiles : []).filter(f => !attributed.has(f))
  return { generated, skipped, noAttribution: noAttributionCount, unattributed, executeRunId }
}

/**
 * adoptTaskReviewMechanics —— 已存在 review.json 的 mechanics 字段一键重算代填（保 verdict）。
 *
 * 背景（2026-08-21 agent-手工产出审计项①）：review.json 里 schemaVersion/task/base/head/
 * changedFiles(/repo) 全部可由 CLI 从 git + task 卡机械推导（generateTaskReviewDrafts 已证明），
 * agent/子代理手算 hash、手抄 diff 清单是纯错误面——而 gate（verifyReviewGitEvidence）校验的
 * 恰是这些字段。与草稿生成互补：草稿只补「缺失」，adopt 修「已存在但 mechanics 错/缺」——
 * 保留人工语义字段（specVerdict/qualityVerdict/requiredEvidence/reviewerNotes），只重写 mechanics。
 *
 * verdict 保护策略（不猜 agent 本意）：
 * - 合法 verdict（VALID_VERDICTS）原样保留；
 * - 非法/缺失 verdict 降级 cannot_verify，reviewerNotes 追加标记，requiredEvidence 缺失补占位
 *  （schema 要求 cannot_verify 必带非空 requiredEvidence）；
 * - JSON 解析失败的 review 不救（无法可信保留任何字段），报出来留给 agent 修 JSON 后重跑。
 *
 * fail-open：与草稿生成同契约——缺数据返回统计与 reasons，不抛。
 *
 * @param {{ changeName: string, cwd: string, platformOpts?: object, ctx?: object|null }} opts
 * @returns {Promise<{ adopted: number, unchanged: number, skipped: number, missing: number,
 *                     downgraded: string[], reasons: string[], executeRunId?: string }>}
 */
export async function adoptTaskReviewMechanics({ changeName, cwd, platformOpts = {}, ctx = null }) {
  const specBase = platformOpts.specRoot || join(cwd, '.sillyspec')
  const runtimeRoot = resolveRuntimeRoot(platformOpts, specBase)
  const tasksDir = join(specBase, 'changes', changeName, 'tasks')
  const reasons = []

  if (!changeName) {
    return { adopted: 0, unchanged: 0, skipped: 0, missing: 0, downgraded: [], reasons: ['无 changeName'] }
  }
  if (!existsSync(tasksDir)) {
    return { adopted: 0, unchanged: 0, skipped: 0, missing: 0, downgraded: [], reasons: ['无 tasks/ 目录'] }
  }

  // executeRunId：与草稿/gate 同源 marker。缺 marker 不新建 run——adopt 修的是当前 run 里
  // 已存在的 review，marker 丢失说明无「当前 run」语义，无对象可修（gate 对 marker 缺失放行，
  // 下游 Task Review Gate 兜底，这里同口径不造 run）。
  const runIdFile = runtimeStatePath(runtimeRoot, 'current-execute-run-id-' + changeName)
  let executeRunId = ''
  try {
    if (existsSync(runIdFile)) {
      const c = readFileSync(runIdFile, 'utf8').trim()
      if (isValidExecuteRunId(c)) executeRunId = c
    }
  } catch {}
  if (!executeRunId) {
    return { adopted: 0, unchanged: 0, skipped: 0, missing: 0, downgraded: [], reasons: ['无 execute run marker——无当前 run，adopt 无对象'] }
  }

  // base/head + diff：与 generateTaskReviewDrafts 同源口径（meta 锡点 + worktree rev-parse +
  // resolveVerifyChangedFiles），保证 adopt 产物与 gate 校验输入一致。
  const diffFiles = resolveVerifyChangedFiles(cwd, changeName, null, { specBase })
  let base = null
  let head = null
  let reviewGitDir = cwd
  try {
    const wm = new WorktreeManager({ cwd })
    const meta = wm.getMeta(changeName)
    base = (meta && resolveWorktreeBase(meta).base) || null
    if (meta && meta.worktreePath && meta.mode !== 'in-place-fallback' && existsSync(meta.worktreePath)) {
      reviewGitDir = meta.worktreePath
    }
  } catch {}
  if (base) {
    try {
      head = runGit(reviewGitDir, ['rev-parse', 'HEAD'])
    } catch {
      head = null
    }
  }

  const taskFiles = readdirSync(tasksDir).filter(f => /^task-\d+\.md$/.test(f)).sort()
  let adopted = 0
  let unchanged = 0
  let skipped = 0
  let missing = 0
  const downgraded = []

  for (const tf of taskFiles) {
    const taskId = tf.replace(/\.md$/, '')
    const reviewPath = join(runtimeRoot, 'execute-runs', executeRunId, 'tasks', taskId, 'review.json')
    if (!existsSync(reviewPath)) {
      missing++
      continue
    }

    const existing = readReview(reviewPath)
    if (existing.parseError) {
      skipped++
      reasons.push(`${taskId}: JSON 解析失败，adopt 不猜字段——先修 JSON 再重跑`)
      continue
    }
    const prev = existing.review || {}

    const content = readFileSync(join(tasksDir, tf), 'utf8')
    const allowedPaths = parseAllowedPaths(content)
    const taskRepo = normalizeRepoKey(parseRepo(content))
    const crossEntry = (ctx && taskRepo !== DEFAULT_REPO_KEY) ? ctx.resolve(taskRepo) : null
    let taskBase = base
    let taskHead = head
    let taskChangedFiles
    let draftRepo

    if (crossEntry) {
      const baseCommit = parseBaseCommit(content)
      const headCommit = parseHeadCommit(content)
      if (!baseCommit || !headCommit) {
        skipped++
        reasons.push(`${taskId}: 跨仓 task 卡缺 base/head 锡点，无法 adopt`)
        continue
      }
      taskBase = baseCommit
      taskHead = headCommit
      draftRepo = taskRepo
      let crossDiffFiles = []
      try {
        const out = runGit(crossEntry.gitDir, ['diff', '--name-only', `${baseCommit}..${headCommit}`])
        crossDiffFiles = out ? out.split('\n').filter(Boolean).map(p => p.replace(/\\/g, '/')) : []
      } catch {
        skipped++
        reasons.push(`${taskId}: 跨仓 git diff 失败（${crossEntry.gitDir}）`)
        continue
      }
      taskChangedFiles = allowedPaths.length > 0
        ? crossDiffFiles.filter(f => allowedPaths.some(p => pathMatches(f, p)))
        : crossDiffFiles
    } else {
      // 坑 backfill-reviews-adopt-empties-changedfiles（2026-09-08 实证）：主仓 task 同样
      // 优先卡锚点切片（base_commit/head_commit），不再共用「worktree 基线..当前 HEAD」——
      // per-task commit 模式下 base 必须是本 task 起点commit，diff 才与 allowed_paths 对齐
      // （跨仓路径本就按卡切片）；卡无锚点回落 change 级切片（旧语义，兼容 wave 级提交）。
      const cardHead = parseHeadCommit(content)
      const cardBase = parseBaseCommit(content)
      let mainDiff = Array.isArray(diffFiles) ? diffFiles : []
      if (cardHead) {
        taskHead = cardHead
        taskBase = cardBase || taskBase
        try {
          const out = runGit(reviewGitDir, ['diff', '--name-only', `${taskBase}..${taskHead}`])
          mainDiff = out ? out.split('\n').filter(Boolean).map(p => p.replace(/\\/g, '/')) : []
        } catch { /* 锚点不可解析（如卡记短 hash 仓内无引用）→ 回落 change 级切片 */ }
      }
      taskChangedFiles = allowedPaths.length > 0
        ? mainDiff.filter(f => allowedPaths.some(p => pathMatches(f, p)))
        : []
    }

    if (!crossEntry && (!taskBase || !taskHead)) {
      skipped++
      reasons.push(`${taskId}: 主仓缺 worktree meta base/head，无法 adopt`)
      continue
    }

    // 切片空不冲声明（2026-09-08 用户反馈：backfill-reviews --adopt 冲掉 review）：task 卡
    // 无 allowed_paths、或 allowed_paths 与 change 级 diff 的路径形态失配时，上方过滤产出
    // 空 changedFiles——旧代码照样整字段覆写，reviewer 已声明且过证据校验的 changedFiles
    // 被清空，gate（verifyReviewGitEvidence）随即按空集误判。adopt 的职责是重算 mechanics，
    // 不是降级声明：计算切片为空而原声明非空时保留原声明并留 reason 可追溯。
    if (taskChangedFiles.length === 0 && Array.isArray(prev.changedFiles) && prev.changedFiles.length > 0) {
      taskChangedFiles = prev.changedFiles
      reasons.push(`${taskId}: allowed_paths 未切出任何 diff 文件（卡无声明/路径形态失配），保留原 changedFiles ${prev.changedFiles.length} 条不冲空`)
    }

    const merged = { ...prev }
    merged.schemaVersion = REVIEW_SCHEMA_VERSION
    merged.task = taskId
    merged.base = taskBase
    merged.head = taskHead
    merged.changedFiles = taskChangedFiles
    // diffPaths（统一 commit 模式，坑 task-review-unified-commit-scope）：与草稿同口径——仅
    // 有归属切片（taskChangedFiles 非空）时带 allowed_paths，空归属不带（防切片恒空 →
    // emptyDiff 误判伪造）。
    if (taskChangedFiles.length > 0 && allowedPaths.length > 0) {
      merged.diffPaths = allowedPaths
    } else {
      delete merged.diffPaths
    }
    if (draftRepo) merged.repo = draftRepo

    let verdictTouched = false
    for (const v of ['specVerdict', 'qualityVerdict']) {
      if (!VALID_VERDICTS.includes(merged[v])) {
        merged[v] = 'cannot_verify'
        verdictTouched = true
      }
    }
    if (verdictTouched) downgraded.push(taskId)
    let evidenceFilled = false
    if ((merged.specVerdict === 'cannot_verify' || merged.qualityVerdict === 'cannot_verify')
      && (!Array.isArray(merged.requiredEvidence) || merged.requiredEvidence.length === 0)) {
      merged.requiredEvidence = [`adopt 代填：原 review 缺 requiredEvidence（verdict=${merged.specVerdict}/${merged.qualityVerdict}），待人工复核补证据`]
      evidenceFilled = true
    }
    if (verdictTouched) {
      merged.reviewerNotes = String(merged.reviewerNotes || '') + (merged.reviewerNotes ? '; ' : '')
        + 'adopt: 原 verdict 非法/缺失已降级 cannot_verify（不猜本意）'
    }

    const mechanicsChanged = prev.schemaVersion !== merged.schemaVersion
      || prev.base !== merged.base
      || prev.head !== merged.head
      || JSON.stringify(prev.changedFiles ?? null) !== JSON.stringify(merged.changedFiles)
      || JSON.stringify(prev.diffPaths ?? null) !== JSON.stringify(merged.diffPaths ?? null)
      || prev.repo !== merged.repo

    try {
      if (mechanicsChanged || verdictTouched || evidenceFilled) {
        Object.assign(merged, reviewProvenanceStamp('adoptTaskReviewMechanics'))
        writeFileSync(reviewPath, JSON.stringify(merged, null, 2) + '\n')
        adopted++
      } else {
        unchanged++
      }
    } catch (e) {
      skipped++
      reasons.push(`${taskId}: 写回失败 ${e.message}`)
    }
  }

  return { adopted, unchanged, skipped, missing, downgraded, reasons, executeRunId }
}

/**
 * writeTaskReview —— 单 task review.json 的命令式写入（`sillyspec review write`，2026-09-07）。
 *
 * 背景（noAI 主流程批次 T2-4）：task 级 review.json 此前由 agent/子代理手拼 JSON + 手算
 * base/head + 手抄 changedFiles——schemaVersion/目录创建/executeRunId 解析/git 锡点全部是
 * 纯机械活（generateTaskReviewDrafts/adoptTaskReviewMechanics 已证明 CLI 可代算），agent 只
 * 应贡献判断字段（verdict/notes/evidence）。命令式写入消灭「手拼 JSON→gate 拒→重写」循环。
 *
 * 职责分工：
 *   - CLI 代算（mechanics）：executeRunId（marker 优先）、base/head（worktree meta 优先，
 *     --base/--head 显式覆盖）、changedFiles（diff × allowed_paths 归属切片，--changed-files
 *     显式覆盖）、diffPaths（allowed_paths 非空时）、repo 锡点（task 卡）。
 *   - agent 供给（判断）：--spec/--quality verdict、--notes、--evidence。
 *
 * 防伪/防误写：
 *   - review.json 已存在 → 拒绝覆盖（--force 显式越过，控制台留痕）——保护独立 reviewer 产物。
 *   - verdict=cannot_verify 且未给 --evidence → 报错（schema 硬要求非空 requiredEvidence），
 *     不静默填占位（与草稿语义不同：草稿是兜底待复核，这里是 agent 明确结论）。
 *   - 归属切片为空（allowed_paths 未命中 diff）→ 报错并列出 diff 候选与 task allowed_paths
 *     （帮 agent 当场发现「改了声明外文件 / 路径写错」），--changed-files 显式越过。
 *
 * @param {object} opts
 * @param {string} opts.changeName
 * @param {string} opts.cwd
 * @param {string} opts.taskId - 形如 task-NN
 * @param {string} opts.specVerdict - pass | fail | cannot_verify
 * @param {string} opts.qualityVerdict - 同上
 * @param {string} [opts.reviewerNotes]
 * @param {string[]} [opts.requiredEvidence]
 * @param {string|null} [opts.baseOverride] - 显式 base 锡点（无 worktree meta 时必填）
 * @param {string|null} [opts.headOverride]
 * @param {string[]|null} [opts.changedFilesOverride]
 * @param {boolean} [opts.force] - 覆盖已存在 review.json
 * @param {object} [opts.platformOpts]
 * @returns {Promise<{ok: boolean, reviewPath?: string, executeRunId?: string, errors: string[], warnings: string[]}>}
 */
// ── ql-20260915-003 修复③（坑 interrupted-residue-detect，2026-09-15 用户实证：中断的
// execute 子代理在工作区留下半成品 import 语法坏文件，无自动检测靠人工 diff 发现）──
//
// 对 changedFiles 中的 .js/.mjs/.cjs 逐个 `node --check`（子进程数组形式不经 shell，单文件
// 5s 超时；总数 >60 抽样前 60 并提示——大变更全量查的耗时不可接受）。
//
// 判定分层（Node v24 实测：.js 的 file-check 受最近 package.json type 影响——无 type 时
// ESM 半成品可能静默通过、合法 ESM 又会报 import 语句误错）：
//   - .mjs/.cjs：file-check 权威（对应 module/commonjs 全量解析）
//   - .js：file-check **与** stdin `--input-type=module` check 双跑，两者都报 SyntaxError
//     才判残留（合法 ESM / 合法 CJS（含 sloppy-mode）必有一路通过，零假阳；真断档半成品
//     两路都挂）。stdin check 不可用/无 SyntaxError 字样 → fail-open 跳过该文件。
//
// 语法失败 → 返回「疑似中断残留」warning（advisory：只提醒，不改 verdict / 勾选语义 /
// 落盘行为——quick --done 的 test/lint 实测硬门才是卡点，这里补「中断半成品」的可见性）。
// 文件在候选根下不存在（diff 里的删除态文件等）直接跳过；超时（e.killed）无法定论不报警。
// 仅 review write 时点执行一次，非热路径。
const SYNTAX_CHECK_EXT_RE = /\.(?:js|mjs|cjs)$/
const SYNTAX_CHECK_MAX_FILES = 60
// 严格 .js（.mjs/.cjs 也 endsWith('.js')，须排除——否则 sloppy-mode .cjs 会误入 stdin ESM
// 复核路径产生假阳）
const isPlainJs = (f) => f.endsWith('.js') && !f.endsWith('.mjs') && !f.endsWith('.cjs')
function _syntaxErrLine(e) {
  const raw = String((e.stderr && e.stderr.toString()) || e.message || '')
  const line = raw.split('\n').find(l => l.includes('SyntaxError'))
  return line ? line.trim() : null
}
function detectInterruptedSyntaxResidue(changedFiles, candidateRoots) {
  const warnings = []
  const jsFiles = (Array.isArray(changedFiles) ? changedFiles : [])
    .filter(f => typeof f === 'string' && SYNTAX_CHECK_EXT_RE.test(f))
  if (jsFiles.length === 0) return warnings
  const overCap = jsFiles.length > SYNTAX_CHECK_MAX_FILES
  for (const f of overCap ? jsFiles.slice(0, SYNTAX_CHECK_MAX_FILES) : jsFiles) {
    let abs = null
    for (const root of candidateRoots) {
      if (!root) continue
      const p = join(root, f)
      if (existsSync(p)) { abs = p; break }
    }
    if (!abs) continue
    try {
      execFileSync(process.execPath, ['--check', abs], { timeout: 5000, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
      if (isPlainJs(f)) {
        // 无 type:module 上下文的 .js：file-check 通过不代表语法完整（Node v24 实测假阴），
        // 再跑 stdin ESM 全量解析兜底——两路都挂才判残留
        let src = ''
        try { src = readFileSync(abs, 'utf8') } catch { continue }
        try {
          execFileSync(process.execPath, ['--input-type=module', '--check'], { input: src, timeout: 5000, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
        } catch (e2) {
          if (e2 && e2.killed) continue
          const line = _syntaxErrLine(e2)
          if (!line) continue // 非 SyntaxError（如版本不支持 stdin check）→ fail-open
          warnings.push(`⚠️ 疑似中断残留：${f} 语法错误（${line}）——子代理异常退出可能留下半成品，请 diff 该文件确认还原或补完`)
        }
      }
    } catch (e) {
      if (e && e.killed) continue // 单文件超时：无法定论，不产假阳 warning
      if (!isPlainJs(f)) {
        const line = _syntaxErrLine(e)
        if (line) warnings.push(`⚠️ 疑似中断残留：${f} 语法错误（${line}）——子代理异常退出可能留下半成品，请 diff 该文件确认还原或补完`)
        continue
      }
      // .js file-check 挂可能是模块口径误错（合法 ESM 在无 type 上下文报 import 语句）——
      // stdin ESM 解析仲裁：也挂才算真残留
      let src = ''
      try { src = readFileSync(abs, 'utf8') } catch { continue }
      try {
        execFileSync(process.execPath, ['--input-type=module', '--check'], { input: src, timeout: 5000, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
      } catch (e2) {
        if (e2 && e2.killed) continue
        const line = _syntaxErrLine(e2) || _syntaxErrLine(e)
        if (line) warnings.push(`⚠️ 疑似中断残留：${f} 语法错误（${line}）——子代理异常退出可能留下半成品，请 diff 该文件确认还原或补完`)
      }
    }
  }
  if (overCap) {
    warnings.push(`⚠️ 中断残留检测抽样：changedFiles 含 ${jsFiles.length} 个 .js 系文件，仅语法检查前 ${SYNTAX_CHECK_MAX_FILES} 个（interrupted-residue-detect）`)
  }
  return warnings
}

export async function writeTaskReview({
  changeName, cwd, taskId, specVerdict, qualityVerdict,
  reviewerNotes = '', requiredEvidence = [],
  baseOverride = null, headOverride = null, changedFilesOverride = null,
  force = false, platformOpts = {},
}) {
  const errors = []
  const warnings = []
  const specBase = platformOpts.specRoot || join(cwd, '.sillyspec')
  const runtimeRoot = resolveRuntimeRoot(platformOpts, specBase)
  const changeDir = join(specBase, 'changes', changeName)

  // ── 入参校验 ──
  if (!changeName || typeof changeName !== 'string') errors.push('缺少 --change <变更名>')
  if (!taskId || !/^task-\d+$/.test(taskId)) errors.push(`--task 格式应为 task-NN（实际 ${taskId}）`)
  if (!VALID_VERDICTS.includes(specVerdict)) errors.push(`--spec verdict 无效：${specVerdict}（应为 ${VALID_VERDICTS.join('/')}）`)
  if (!VALID_VERDICTS.includes(qualityVerdict)) errors.push(`--quality verdict 无效：${qualityVerdict}（应为 ${VALID_VERDICTS.join('/')}）`)
  if ((specVerdict === 'cannot_verify' || qualityVerdict === 'cannot_verify')
    && (!Array.isArray(requiredEvidence) || requiredEvidence.filter(Boolean).length === 0)) {
    errors.push('verdict=cannot_verify 必须给 --evidence "<非空说明>"（schema 硬要求 requiredEvidence 非空）')
  }
  if (errors.length > 0) return { ok: false, errors, warnings }

  // ── task 卡与 executeRunId 解析（与草稿生成同源）──
  const taskCardPath = join(changeDir, 'tasks', `${taskId}.md`)
  if (!existsSync(taskCardPath)) {
    return { ok: false, errors: [`task 卡不存在：${taskCardPath}（先由 plan 阶段生成或手建）`], warnings }
  }
  const markerFile = runtimeStatePath(runtimeRoot, 'current-execute-run-id-' + changeName)
  let executeRunId = ''
  try {
    if (existsSync(markerFile)) {
      const c = readFileSync(markerFile, 'utf8').trim()
      if (isValidExecuteRunId(c)) executeRunId = c
    }
  } catch {}
  if (!executeRunId) {
    executeRunId = resolveLatestExecuteRunId({ runtimeRoot, changeName }) || ''
  }
  if (!executeRunId) {
    executeRunId = generateExecuteRunId(changeName)
    try {
      // 排他认领（坑 exec-run-id-same-second-collision）+ 幂等 mkdir，认领碰撞换后缀
      executeRunId = claimExecuteRunId(runtimeRoot, executeRunId)
      mkdirSync(join(runtimeRoot, 'execute-runs', executeRunId, 'tasks'), { recursive: true })
      try { mkdirSync(dirname(markerFile), { recursive: true }); } catch { /* fail-open */ }
      writeFileSync(markerFile, executeRunId + '\n')
      stampExecuteRunChange(runtimeRoot, executeRunId, changeName)
      warnings.push(`无 execute run marker——已生成新 runId ${executeRunId} 并建目录（正常应先跑过 execute Wave 步）`)
    } catch (e) {
      return { ok: false, errors: [`execute run 目录/marker 写入失败：${e.message}`], warnings }
    }
  }

  const reviewDir = join(runtimeRoot, 'execute-runs', executeRunId, 'tasks', taskId)
  const reviewPath = join(reviewDir, 'review.json')

  // ── 已存在保护（--force 越过）──
  if (existsSync(reviewPath) && !force) {
    return { ok: false, errors: [`review.json 已存在：${reviewPath}——拒绝覆盖（保护既有 reviewer 结论）；确认重写加 --force`], warnings }
  }
  if (existsSync(reviewPath)) warnings.push(`--force 覆盖已存在 review：${reviewPath}`)

  // ── mechanics 代算：base/head（worktree meta 优先，显式覆盖次之，flow-state baseline 回退）──
  let base = baseOverride
  let head = headOverride
  let reviewGitDir = cwd
  let baseFromFlowState = false
  if (!base || !head) {
    try {
      const wm = new WorktreeManager({ cwd })
      const meta = wm.getMeta(changeName)
      if (!base) base = (meta && resolveWorktreeBase(meta).base) || null
      if (meta && meta.worktreePath && meta.mode !== 'in-place-fallback' && existsSync(meta.worktreePath)) {
        reviewGitDir = meta.worktreePath
      }
    } catch { /* meta 读取失败走显式覆盖路径 */ }
  }
  // worktree 清理后 meta 已删：回退变更目录（活跃/归档）flow-state.yaml 的 baseline_commit
  //（2026-11-25-freeze-face-body-attribution-and-review-base-fallback FR-03）。
  if (!base) {
    for (const dir of [changeDir, join(specBase, 'changes', 'archive', changeName)]) {
      try {
        const st = readFileSync(join(dir, 'flow-state.yaml'), 'utf8')
        const m = /^baseline_commit:\s*(\S+)/m.exec(st)
        if (m) { base = m[1]; baseFromFlowState = true; break }
      } catch { /* 无 flow-state → 下一候选 */ }
    }
  }
  if (baseFromFlowState) warnings.push(`base 回退 flow-state.baseline_commit=${String(base).slice(0, 8)}（worktree meta 不可得）`)
  if (!head) {
    try { head = runGit(reviewGitDir, ['rev-parse', 'HEAD']) } catch { head = null }
  }
  // 仅 --changed-files（纯验证任务）：base/head 缺省回退 HEAD（FR-04）——用户显式给了改动面，
  // 不再以「无法确定 base/head」拒绝。
  if ((!base || !head) && Array.isArray(changedFilesOverride)) {
    try { if (!head) head = runGit(cwd, ['rev-parse', 'HEAD']) } catch { /* 保持 null */ }
    if (!base) base = head
    if (base && head) warnings.push('base/head 未显式提供且无 worktree meta / flow-state baseline——已回退 HEAD（仅 --changed-files 模式）')
  }
  if (!base || !head) {
    return {
      ok: false,
      errors: [`无法确定 base/head（无 worktree meta / flow-state baseline 且未显式覆盖）——用 --base <commit> --head <commit> 显式给出（git rev-parse 取值），或仅用 --changed-files 走 HEAD 兜底`],
      warnings,
    }
  }

  // ── mechanics 代算：changedFiles（diff × allowed_paths 归属切片；显式覆盖优先）──
  const content = readFileSync(taskCardPath, 'utf8')
  // 跨仓 task 守卫：base/head/changedFiles 的跨仓口径（task 卡锡点 + 跨仓仓 diff）本函数未实现
  //（草稿生成有专门分支）——显式拒绝并引导既有路径，防主仓锡点被误配到跨仓改动上
  const guardRepo = normalizeRepoKey(parseRepo(content))
  if (guardRepo && guardRepo !== 'main') {
    return {
      ok: false,
      errors: [`task 卡声明 repo=${guardRepo}（跨仓 task）——review write 暂不支持跨仓口径，请手写 review.json 后跑 sillyspec backfill-reviews --change ${changeName} --adopt 代填 mechanics（base/head 从 task 卡锡点取）`],
      warnings,
    }
  }
  const allowedPaths = parseAllowedPaths(content)
  let changedFiles = null
  if (Array.isArray(changedFilesOverride)) {
    // 显式覆盖（含空数组=纯验证任务的合法零 diff 声明）
    changedFiles = changedFilesOverride.map(p => String(p).replace(/\\/g, '/'))
    warnings.push(`changedFiles 采用显式覆盖（${changedFiles.length} 个）——evidence 校验仍会与 git diff 相交比对`)
  } else {
    // ── 归因模式分流（task-03 / D-004@v1）：与草稿生成同源路由（判定源=changes.isolation_mode）──
    // worktree 模式（含 meta 缺失回退态）取 worktree 分支 diff，绝不落主仓共享脏窗口；
    // in-place/NULL 存量维持主仓窗口原口径。分流异常退回原 resolveVerifyChangedFiles（fail-open）。
    let attribution
    try {
      attribution = resolveAttributionDiffFiles({ cwd, changeName, specBase, platformOpts })
    } catch (e) {
      attribution = { mode: 'main-window', diffFiles: resolveVerifyChangedFiles(cwd, changeName, null, { specBase }), notes: [`归因分流解析异常（${e && e.message ? e.message : e}）——退回原口径`], meta: null, mergeGitDir: null }
    }
    for (const note of attribution.notes) warnings.push(`归因注记：${note}`)
    let diffFiles = attribution.diffFiles
    // worktree 已清理（归因面空）：按 base..HEAD 提交面 + 主仓未提交面回退，后续按 task 卡
    // allowed_paths 切片（FR-03）。只在无归因面时兜底，不覆盖正常归因结果。
    if ((!Array.isArray(diffFiles) || diffFiles.length === 0) && base && head) {
      try {
        const committed = runGit(reviewGitDir, ['diff', '--name-only', `${base}..${head}`], { trim: false })
        let fb = String(committed || '').split('\n').map((l) => l.trim().replace(/\\/g, '/')).filter(Boolean)
        try {
          const wt = parsePorcelainFiles(runGit(cwd, ['status', '--porcelain', '--untracked-files=all'], { trim: false }))
            .map((p) => String(p).replace(/\\/g, '/'))
            .filter((p) => p !== '.sillyspec' && !p.startsWith('.sillyspec/'))
          if (wt.length > 0) fb = [...new Set([...fb, ...wt])]
        } catch { /* 未提交面不可得 → 仅提交面 */ }
        if (fb.length > 0) {
          diffFiles = fb
          warnings.push('归因面为空（worktree 已清理）——回退 base..HEAD 提交面 + 主仓未提交面（按 task 卡 allowed_paths 切片）')
        }
      } catch { /* git 不可得 → 保持空面（下方报错引导 --changed-files） */ }
    }
    // 并入 worktree 未提交改动（与草稿生成同源口径：子代理默认不 commit）。D-004 后仅在
    // 归因源指向活跃 worktree 目录 / in-place meta（mergeGitDir）时执行——worktree-branch/
    // cleaned 归因的未提交并入已在 resolveAttributionDiffFiles 内按同口径完成。
    if (attribution.mergeGitDir) {
      try {
        const wtGitDir = attribution.mergeGitDir
        const wtStatus = runGit(wtGitDir, ['status', '--porcelain', '--untracked-files=all'], { trim: false })
        const wtFiles = parsePorcelainFiles(wtStatus)
          .map(p => String(p).replace(/\\/g, '/'))
          .filter(p => p !== '.sillyspec' && !p.startsWith('.sillyspec/'))
        if (wtFiles.length > 0) diffFiles = [...new Set([...(Array.isArray(diffFiles) ? diffFiles : []), ...wtFiles])]
      } catch { /* 退回 commit diff 口径 */ }
    }
    const mainDiff = Array.isArray(diffFiles) ? diffFiles : []
    changedFiles = allowedPaths.length > 0
      ? mainDiff.filter(f => allowedPaths.some(p => pathMatches(f, p)))
      : []
    if (changedFiles.length === 0) {
      return {
        ok: false,
        errors: [
          `归属切片为空：task 卡 allowed_paths ${JSON.stringify(allowedPaths)} 未命中本次 diff 任何文件。` +
          `本变更 diff 共 ${mainDiff.length} 个文件：${mainDiff.slice(0, 10).join('、')}${mainDiff.length > 10 ? '…' : ''}。` +
          `确认改动确属本 task → 用 --changed-files <a,b> 显式给出；纯验证任务（无代码 diff 是本质属性）用 --changed-files ""（空覆盖）+ --evidence 披露验证区间`,
        ],
        warnings,
      }
    }
  }

  // ── ql-20260915-003 修复③（坑 interrupted-residue-detect）：changedFiles 定稿后的
  // 语法检查（advisory warning，见 detectInterruptedSyntaxResidue 注释）。候选根依次试
  // reviewGitDir（meta 活跃时的 worktree 根）、cwd、worktree-branch 归因的孤儿目录兜底。
  for (const w of detectInterruptedSyntaxResidue(changedFiles, [
    reviewGitDir,
    cwd,
    join(cwd, '.sillyspec', '.runtime', 'worktrees', changeName),
  ])) warnings.push(w)

  // ── 组装 + schema 自检 + 落盘 ──
  const review = {
    schemaVersion: REVIEW_SCHEMA_VERSION,
    task: taskId,
    // 变更归属戳（坑 execute-runs-orphan-review-false-check 建议②，2026-11-23 实证）：
    // review 件与其变更结构性绑定——autoCheckPlanFromReviews 消费侧校验 change 不匹配即
    // 拒用（runId 目录若被跨变更复用/遗物混入，认领在字段面不可能）。schema 对额外字段
    // 容忍（存量件无此字段 → 消费侧按缺失放行，向后兼容）。
    change: changeName,
    base,
    head,
    changedFiles,
    ...(allowedPaths.length > 0 ? { diffPaths: allowedPaths } : {}),
    specVerdict,
    qualityVerdict,
    ...(requiredEvidence.filter(Boolean).length > 0 ? { requiredEvidence: requiredEvidence.filter(Boolean) } : {}),
    reviewerNotes: reviewerNotes || `written by sillyspec review write (${base.slice(0, 8)}..${head.slice(0, 8)})`,
  }
  Object.assign(review, reviewProvenanceStamp('writeTaskReview' + (force ? ':force' : '')))
  const schemaResult = validateReviewSchema(review)
  if (!schemaResult.ok) {
    return { ok: false, errors: schemaResult.errors, warnings }
  }
  try {
    mkdirSync(reviewDir, { recursive: true })
    writeFileSync(reviewPath, JSON.stringify(review, null, 2) + '\n')
  } catch (e) {
    return { ok: false, errors: [`review.json 落盘失败：${e.message}`], warnings }
  }
  return { ok: true, reviewPath, executeRunId, errors: [], warnings }
}
// 注：跨仓 task（repo≠main）在上方 mechanics 段前置守卫拒绝——review.repo 恒为 main，不再单独赋值

/**
 * 获取当前（或最新）execute run id
 * 从 runtime 目录下查找 execute-runs/ 子目录
 *
 * @param {string} runtimeRoot - .sillyspec/.runtime 路径
 * @returns {string|null} 最新 run id，null 表示无任何 run
 */
/**
 * 获取当前 execute run id
 * 优先从 current-execute-run-id 标记文件读取（execute 阶段启动时写入），
 * fallback 到 execute-runs/ 下最新的 exec- 前缀目录。
 *
 * @param {string} runtimeRoot - .sillyspec/.runtime 路径
 * @returns {string|null} 当前 run id，null 表示无任何 run
 */
export function getLatestExecuteRunId(runtimeRoot) {
  // 优先读标记文件（execute 阶段启动时由 run.js 写入，生命周期内不变）
  const markerPath = join(runtimeRoot, 'current-execute-run-id')
  try {
    if (existsSync(markerPath)) {
      const content = readFileSync(markerPath, 'utf8').trim()
      if (content && !isValidExecuteRunId(content)) console.warn(`[sillyspec] execute run marker 内容非法（期望 exec-YYYY-MM-DD-HHMMSS，实得 ${JSON.stringify(content.slice(0, 60))}），忽略并回退目录扫描`)
      if (isValidExecuteRunId(content)) return content
    }
  } catch {}

  // fallback：扫描 execute-runs/ 目录
  const runsDir = join(runtimeRoot, 'execute-runs')
  if (!existsSync(runsDir)) return null

  try {
    const entries = readdirSync(runsDir, { withFileTypes: true })
      .filter(e => e.isDirectory() && e.name.startsWith('exec-'))
      .map(e => e.name)
      .sort()
      .reverse()
    return entries[0] || null
  } catch {
    return null
  }
}

/**
 * 确保 task review 目录存在
 * @param {string} runtimeRoot
 * @param {string} executeRunId
 * @param {string} taskId
 * @returns {string} task review 目录路径
 */
export function ensureTaskReviewDir(runtimeRoot, executeRunId, taskId) {
  const dir = join(runtimeRoot, 'execute-runs', executeRunId, 'tasks', taskId)
  mkdirSync(dir, { recursive: true })
  return dir
}

// printReviewResult（Task Review 校验结果打印）已随 Task Review 层退役删除
// （2026-09-26-task-review-retire，调用方 gates.js 两个门均已退役）。
