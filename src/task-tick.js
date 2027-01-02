/**
 * task-tick.js — `sillyspec task tick` 轻量勾选动词（2026-10-03-voluntary-task-tick）。
 *
 * 定位：让「边干边勾」成为最顺手路径——做完一个任务单元，一条命令翻格并立即拿到机器
 * 确认（进度 N/M + 下一任务指针）。翻格产生的 tasks.md 变更由 watcher 既有 task-done
 * 事件链实时上平台——闭环确认是 OpenSpec apply 循环「勾后重询」的本地对等物（2026-10-03
 * local-usage-caliber-fix 0/12 事故的自愿路径修复：正反馈替代验证强制）。
 *
 * 事件直写（2026-10-07-thin-tasks-v3）：翻格成功后向本变更 watcher 事件流追加分级精确
 * task-done 事件（source:'task-tick'，checked N→M 逐格口径）——watcher 3s 轮询对快速连续
 * tick 只能采样出合并跳，收口节奏门以 CLI 精确事件为权威去重（detectBatchCheckCadence）。
 * best-effort：事件写失败不阻断翻格（节奏门退回采样判，fail 方向安全）。
 *
 * 边界：
 *   - 纯簿记动词：无 review/verdict/ownership 仪式（与 task done 四合一的分界——那是厚档
 *     任务卡的收尾件；本动词对 thin 工作分解面与覆写面同样适用，自愿使用不违 D-007）。
 *   - 幂等：已勾再勾走 already 分支（exit 0，零事件直写）——并发/重放零副作用；写盘走 writeAtomicSync。
 *     唯一例外：带 --evidence 时补录 task-evidence.jsonl（task+文本去重幂等，2027-01-01-closeout-evidence-receipt-gaps）。
 *   - 行内替换只动 checkbox 态字符，其余字节（含 CRLF）逐字保留。
 *   - 归档件只读：变更已归档时拒收（exit 2）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync } from 'node:fs'
import { runtimeStatePath, runtimeTempPath } from './runtime-paths.js'
import { fenceScan } from './md-fence.js'
import { dirname, join, relative } from 'node:path'
import { dirtyGapEntries, ownedWorkingFiles, ownershipSnapshotFresh, readOwnershipCache } from './change-ownership.js'
import { readFlowState } from './flow-state.js'

/** 任务行（宽容缩进/星号有序标记，与哨兵判集行锚同口径 + 缩进容差）。 */
const TASK_ROW_RE = /^(\s*[-*] \[)( |x|X)(\] task-(\d+):)(.*)$/

/** 归一 task id：task-1 → task-01（与 governance-autopilot 勾选 token 归一同口径）。 */
export function normalizeTaskId(id) {
  const m = /^task-(\d+)$/.exec(String(id || '').trim())
  return m ? `task-${String(Number(m[1])).padStart(2, '0')}` : null
}

/** 候选交付面上限：超过即退回占位符（大面积 dirty 时自动填充反而扩大误抄面）。 */
const CANDIDATE_DELIVERABLE_LIMIT = 40

/**
 * 候选交付面收集（2026-12-03-closeout-guidance-polish FR-02）：`git status --porcelain -uall`
 * 文本 → 工作区改动中非 .sillyspec/ 的文件。纯函数零 git 依赖（读数由调用方喂入）。
 * 解析口径与 watcher.parsePorcelainCodePaths / deriveFlowDeliverableFace 同源：XY 后取路径
 * （rename ` -> ` 取后格）、剥首尾引号、反斜杠归一；`.sillyspec/` 前缀滤除（已提交面无需
 * 再 add，故不并 baseline..HEAD——与 deriveFlowDeliverableFace 过滤口径同、范围不同）。
 * 多会话共享仓第一约束：候选只是「省拼」不是「免核对」——调用方标注「含他侧文件请删」。
 *
 * ownership 口径（2026-12-18-shared-repo-change-ownership task-03 / FR-04 零夹带）：传入
 * `ownership`（ChangeOwnership 快照）时候选只取 `ownedWorkingFiles(snapshot)`——本变更 own 且
 * 工作区有改动的文件；他侧（foreign）与归属不明（ambiguous）剔除并计数提示（`excluded`）。
 * 声明面本身不构成 own；legacyFallback（无 git/无 baseline）回退旧口径。未传 ownership 行为与现网一致。
 * @param {{statusPorcelain?: string, limit?: number, ownership?: object|null}} p
 * @returns {{candidates: string[], overLimit: boolean, ownershipFiltered?: boolean, excluded?: {foreign: number, ambiguous: number}}}
 */
export function collectCandidateDeliverables({ statusPorcelain, limit = CANDIDATE_DELIVERABLE_LIMIT, ownership = null } = {}) {
  if (ownership && ownership.legacyFallback === true) ownership = null // 环境性不可归属 → 旧口径
  if (ownership) {
    const candidates = ownedWorkingFiles(ownership)
    const gaps = dirtyGapEntries(ownership)
    const count = (list) => list.filter((p) => !String(p).startsWith('.sillyspec/')).length
    return {
      candidates,
      overLimit: candidates.length > limit,
      ownershipFiltered: true,
      excluded: { foreign: count(gaps.foreign), ambiguous: count(gaps.ambiguous) },
    }
  }
  const seen = new Set()
  const out = []
  for (const raw of String(statusPorcelain || '').split('\n')) {
    if (raw.length < 4) continue
    let p = raw.slice(3).trim()
    const arrow = p.indexOf(' -> ')
    if (arrow !== -1) p = p.slice(arrow + 4)
    p = p.replace(/^"|"$/g, '').replace(/\\/g, '/')
    if (!p || seen.has(p) || p.startsWith('.sillyspec/')) continue
    seen.add(p)
    out.push(p)
  }
  return { candidates: out, overLimit: out.length > limit }
}

/**
 * status porcelain 文本 → 路径全集（含 .sillyspec/，不滤）——ownership 快照新鲜度校验的
 * 当前读数（2026-12-30-task-tick-fast-path FR-01）。解析口径与 collectCandidateDeliverables
 * 旧分支同源（XY 后取路径、rename ` -> ` 取后格、剥引号、反斜杠归一），差别仅在不滤前缀不去重
 * 语义（快照 working 集本身含 .sillyspec/ 条目）。调用方读数须带 `-c core.quotepath=false`
 * （非 ASCII 路径否则被八进制转义引号包裹，与快照 UTF-8 路径恒不等 → 恒回退）。
 */
export function parseStatusPaths(statusPorcelain) {
  const out = []
  for (const raw of String(statusPorcelain || '').split('\n')) {
    if (raw.length < 4) continue
    let p = raw.slice(3).trim()
    const arrow = p.indexOf(' -> ')
    if (arrow !== -1) p = p.slice(arrow + 4)
    p = p.replace(/^"|"$/g, '').replace(/\\/g, '/')
    if (p) out.push(p)
  }
  return out
}

// ── 平台同步时间窗去抖（2026-12-30-task-tick-fast-path FR-03）──
// 连续 tick 每格 spawn 一次后台同步子进程（bg-sync 单飞锁只合并活轮内的请求）——同一变更
// 60s 窗内的重复 spawn 对平台面板无增量价值。窗内跳过并提示合并；收敛链 = 下条任意命令的
// triggerSync / flow done 必同步 / watcher 3s 轮询采样 task-done 事件（事件直写不去抖）。
// SILLYSPEC_TICK_SYNC_DEBOUNCE_MS 覆盖窗长，设 0 关闭去抖（逃生阀回退现网行为）。

/** 去抖窗缺省（毫秒）。 */
const TICK_SYNC_DEBOUNCE_DEFAULT_MS = 60_000

/** 窗长解析：env 缺省 → 60s；非负有限数 → env 值（0=关闭）；非法 → 缺省。 */
export function resolveTickSyncDebounceMs(env = process.env) {
  const raw = String((env && env.SILLYSPEC_TICK_SYNC_DEBOUNCE_MS) ?? '').trim()
  if (raw === '') return TICK_SYNC_DEBOUNCE_DEFAULT_MS
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : TICK_SYNC_DEBOUNCE_DEFAULT_MS
}

/**
 * 去抖判定纯函数：前态缺失/损坏、窗长非法/0、时钟回拨（now < at） → false（宁多同步不少同步）。
 * @param {{at?: number}|null} prev 上次同步尝试时刻状态
 * @param {number} nowMs 当前墙钟
 * @param {number} windowMs 窗长
 */
export function shouldDebounceTickSync(prev, nowMs, windowMs) {
  if (!prev || typeof prev !== 'object' || !Number.isFinite(prev.at)) return false
  const w = Number(windowMs)
  if (!Number.isFinite(w) || w <= 0) return false
  const delta = Number(nowMs) - prev.at
  if (!(delta >= 0)) return false
  return delta < w
}

/** 去抖状态文件路径（`.runtime/state/tick-sync-debounce-<change>.json`，机本位、与 checkpoint-skip 状态同族）。 */
export function tickSyncDebouncePath(runtimeRoot, changeName) {
  const safe = String(changeName || '').replace(/[^A-Za-z0-9._-]/g, '_') || 'unknown'
  return runtimeStatePath(runtimeRoot, `tick-sync-debounce-${safe}.json`)
}

function readTickSyncDebounce(statePath) {
  try {
    if (!existsSync(statePath)) return null
    const v = JSON.parse(readFileSync(statePath, 'utf8'))
    return v && typeof v === 'object' ? v : null
  } catch { return null }
}

function writeTickSyncDebounce(statePath, at) {
  try {
    mkdirSync(dirname(statePath), { recursive: true })
    const tmp = `${statePath}.tmp-${process.pid}`
    writeFileSync(tmp, JSON.stringify({ at }) + '\n', 'utf8')
    renameSync(tmp, statePath)
  } catch { /* 写失败：下次不去抖多同步一次，fail-open */ }
}

// ── 分阶段计时 trace（2026-12-30-task-tick-fast-path FR-04）──
// tick 是「边干边勾」最高频动作，重阶段（checkpoint/ownership/sync/hint）成本必须可复核。
// 轻量 JSONL（<runtimeRoot>/temp/task-tick-trace.jsonl，temp/ 可删产物，与 flow-done-trace
// 同族；close-trace 的 exit 钩子 + GIT_TRACE2 对短命令过重不复用）。SILLYSPEC_TICK_TRACE=off
// 关闭；一切写失败静默，不影响翻格与退出码。

/** trace 文件路径（`.runtime/temp/task-tick-trace.jsonl`）。 */
export function tickTracePath(runtimeRoot) {
  return runtimeTempPath(runtimeRoot, 'task-tick-trace.jsonl')
}

/** 追加一行 trace（fail-open）。 */
export function appendTickTrace(runtimeRoot, record) {
  try {
    if (String(process.env.SILLYSPEC_TICK_TRACE || '').trim().toLowerCase() === 'off') return
    const p = tickTracePath(runtimeRoot)
    mkdirSync(dirname(p), { recursive: true })
    appendFileSync(p, JSON.stringify(record) + '\n', 'utf8')
  } catch { /* trace 失败不影响主流程 */ }
}

/**
 * 任务行清单（行序即文档序）：[{id, checked, desc}]。
 * 围栏感知（2026-11-04-fence-aware-task-rows）：代码围栏内的示例任务行不计——
 * 文档围栏常含 `- [ ] task-N:` 形态示例，逐行正则会把它们当真实任务（幻影行污染
 * 进度 N/M 与下一任务指针）。按 fenceScan 行标记过滤，围栏语法口径见 md-fence.js。
 */
// 阻塞标注解析（2026-11-22-tasks-blocked-by，mattpocock 链路实测沉淀）：行尾可选
// [blocked-by: task-MM/task-KK]（多值斜杠分隔，裸数字归一 task-NN）。合法时剥出进
// blockedBy 数组、desc 留描述本体；空值等不合法形态按普通文本保留并置 _invalidBlockedBy
// （tickTasksMd 层 warn 一次）；无标注行为零变化（blockedBy 恒为空数组）。
const BLOCKED_BY_RE = /\[blocked-by:\s*([^\]]*)\]\s*$/
function parseBlockedBy(desc) {
  const raw = String(desc || '')
  const m = raw.match(BLOCKED_BY_RE)
  if (!m) return { desc: raw.trim(), blockedBy: [] }
  const ids = m[1].split('/').map((s) => s.trim()).filter(Boolean).map((s) =>
    /^\d+$/.test(s) ? `task-${String(Number(s)).padStart(2, '0')}` : s)
  if (ids.length === 0) return { desc: raw.trim(), blockedBy: [], invalid: m[0] }
  return { desc: raw.replace(BLOCKED_BY_RE, '').trim(), blockedBy: ids }
}

function collectRows(md) {
  const text = String(md || '')
  const { inFence } = fenceScan(text)
  const rows = []
  // 行切分口径：split(/\r?\n/) 与 fenceScan 的 split('\n') 行数恒等（\r 只附着前行段），
  // inFence 行索引直接对齐；行内容去 \r 是硬需求——JS 正则的 . 不匹配 \r，TASK_ROW_RE
  // 的 (.*)$ 咬不到带 \r 的行尾（CRLF 全漏检）。
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    if (inFence[i]) continue
    const m = lines[i].match(TASK_ROW_RE)
    if (m) {
      const pb = parseBlockedBy((m[5] || '').trim())
      rows.push({
        id: `task-${String(Number(m[4])).padStart(2, '0')}`,
        checked: m[2].toLowerCase() === 'x',
        desc: pb.desc,
        blockedBy: pb.blockedBy,
        ...(pb.invalid ? { _invalidBlockedBy: pb.invalid } : {}),
      })
    }
  }
  return rows
}

/**
 * 纯函数：翻格 + 进度回显材料。
 * @param {{tasksMd:string, taskId:string}} opts
 * @returns {{kind:'ticked'|'already', tasksMd:string, checked:number, total:number, next:{id:string,desc:string}|null, unclosedFence:boolean, unclosedFenceLine:number|null}
 *   |{kind:'unknown', available:string[], unclosedFence:boolean, unclosedFenceLine:number|null}}
 *   unclosedFence/unclosedFenceLine（2026-11-04-fence-aware-task-rows）：tasks.md 存在未闭合
 *   代码围栏及其 1 基起始行号——围栏内任务行按开栏即入栏不计，advisory 面（不阻断翻格）。
 */
export function tickTasksMd({ tasksMd, taskId }) {
  const id = normalizeTaskId(taskId)
  if (!id) return { kind: 'unknown', available: [], unclosedFence: false, unclosedFenceLine: null }
  const scanInfo = fenceScan(String(tasksMd || ''))
  const rows = collectRows(tasksMd)
  const target = rows.find((r) => r.id === id)
  if (!target) {
    return { kind: 'unknown', available: rows.map((r) => r.id), unclosedFence: scanInfo.unclosed, unclosedFenceLine: scanInfo.fenceStartLine }
  }
  let out = String(tasksMd || '')
  if (!target.checked) {
    // 行内替换（围栏感知）：只动目标行 checkbox 态字符，其余字节逐字保留（\r 留在行内，
    // 按 \n split 重 join 对 LF/CRLF 透明）；围栏内同 id 示例行不命中（inFence 行跳过）。
    const re = new RegExp(`^(\\s*[-*] \\[) (\\] ${id}:)`)
    const lines = out.split('\n')
    for (let i = 0; i < lines.length; i++) {
      if (scanInfo.inFence[i]) continue
      if (re.test(lines[i])) {
        lines[i] = lines[i].replace(re, '$1x$2')
        break
      }
    }
    out = lines.join('\n')
  }
  const after = collectRows(out)
  const checked = after.filter((r) => r.checked).length
  const checkedSet = new Set(after.filter((r) => r.checked).map((r) => r.id))
  // 软门（2026-11-22-tasks-blocked-by FR-02）：tick 目标被未勾任务阻塞时给 blockedWarning
  // 留痕——不阻断翻格（轻量软纪律）；前置全部已勾或无标注恒 null（零噪音）。
  const unfinishedBlockers = (target.blockedBy || []).filter((id) => !checkedSet.has(id))
  const blockedWarning = unfinishedBlockers.length > 0
    ? `被 ${unfinishedBlockers.join('、')} 阻塞（未勾）——已勾选但顺序存疑，确认前置完成`
    : null
  // 下一任务指针 frontier 化（FR-03）：优先未阻塞（blockedBy 全已勾或无标注）的最小号未勾；
  // 全部被阻塞时回退最小号未勾并带 blockedBy 注记；无标注场景与现状一致（第一个未勾行）。
  const pendingRows = after.filter((r) => !r.checked)
  let next = null
  if (pendingRows.length > 0) {
    const unblocked = pendingRows.find((r) => (r.blockedBy || []).every((id) => checkedSet.has(id)))
    const chosen = unblocked || pendingRows[0]
    next = { id: chosen.id, desc: chosen.desc }
    const chosenUnfinished = (chosen.blockedBy || []).filter((id) => !checkedSet.has(id))
    if (chosenUnfinished.length > 0) next.blockedBy = chosenUnfinished
  }
  return {
    kind: target.checked ? 'already' : 'ticked',
    tasksMd: out,
    checked,
    total: after.length,
    next,
    blockedWarning,
    unclosedFence: scanInfo.unclosed,
    unclosedFenceLine: scanInfo.fenceStartLine,
  }
}

/**
 * 证据解析（2026-10-12-tick-evidence-multi-anchor）：自由文本或 @路径 引用——@file 读文件内容
 * （帽 8KB，超帽截断留痕）；读取失败 fail-soft 原样登记「@路径」文本并告警（不拒翻格）。
 * 自 2027-01-01-closeout-evidence-receipt-gaps 起 task-evidence.jsonl 是收口哨兵
 * detectFakeCheckCompletion 的证据通道之一（有效非空判据在 sentinel-assertions.isValidTaskEvidence：
 * 空串/占位串/失效 @路径不计；读取失败仍按原样登记，是否计入由哨兵判据决定）。
 * dogfood 驱动：限流截断场景构建回执（/tmp 日志 exit 0）无法补录，恢复后只能重跑构建。
 */
export function resolveTickEvidence({ evidence }) {
  const raw = String(evidence ?? '').trim()
  if (!raw) return { text: null, warning: null }
  if (!raw.startsWith('@')) return { text: raw, warning: null }
  const path = raw.slice(1)
  try {
    let content = readFileSync(path, 'utf8')
    if (Buffer.byteLength(content, 'utf8') > 8192) {
      content = Buffer.from(content, 'utf8').subarray(0, 8192).toString('utf8') + '…（超 8KB 截断）'
    }
    const text = `@${path}\n${content.trim()}`
    if (!content.trim()) return { text: `@${path}（空文件）`, warning: `⚠️ 证据文件 ${path} 为空——原样登记引用` }
    return { text, warning: null }
  } catch (e) {
    return { text: raw, warning: `⚠️ 证据文件 ${path} 读取失败（${e && e.code ? e.code : '不可读'}）——原样登记引用文本，未拒翻格` }
  }
}

/**
 * 证据落盘 + 幂等去重（2027-01-01-closeout-evidence-receipt-gaps FR-01）：
 * 读现有 task-evidence.jsonl，按 task + evidence 文本去重——同任务同文已登记 → 跳过
 * （幂等可重入，重复补录不膨胀 JSONL）；新文本追加一行四键 JSONL（ts/task/evidence/source）。
 * 写失败抛出由调用方告警不阻断（翻格/幂等返回不受影响）。
 * @returns {{appended: boolean, deduped: boolean, path: string}}
 */
function appendTaskEvidence({ changesRoot, changeName, taskId, text }) {
  const evidencePath = join(changesRoot, changeName, 'task-evidence.jsonl')
  const task = normalizeTaskId(taskId) || taskId
  try {
    const raw = readFileSync(evidencePath, 'utf8')
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue
      try {
        const rec = JSON.parse(line)
        if (rec && (normalizeTaskId(rec.task) || rec.task) === task && String(rec.evidence ?? '') === text) {
          return { appended: false, deduped: true, path: evidencePath }
        }
      } catch { /* 坏行忽略——不阻断去重扫描 */ }
    }
  } catch { /* 文件不存在/不可读 → 视为无既有条目，直接追加 */ }
  appendFileSync(evidencePath, JSON.stringify({
    ts: Date.now(), task, evidence: text, source: 'task-tick',
  }) + '\n', 'utf8')
  return { appended: true, deduped: false, path: evidencePath }
}

/**
 * IO 编排（index.js 分派入口）：定位变更目录 → tickTasksMd → 原子写盘 → 回显。
 * exit 0=翻格/幂等；exit 2=未知 id / 缺 tasks.md / 已归档。
 * evidence（可选）：任务证据登记——ticked 翻格成功后追加，already 已勾任务也补写
 * task-evidence.jsonl（task+文本去重幂等，2027-01-01-closeout-evidence-receipt-gaps；
 * 哨兵 detectFakeCheckCompletion 有效非空证据通道之一）。
 */
/**
 * task tick 阻断结构化尾块（2026-12-24-agent-blackbox-contract task-06 / FR-02）：既有 console.error 散文原位保留，
 * 统一七段经 cli-result.block 追加 stderr；退出码仍由调用方既有 process.exit(2) 决定（TASK_TICK_EXIT 常量）。
 */
async function emitTickBlock(opts) {
  try {
    const { block } = await import('./cli-result.js')
    await block({ command: 'task tick', change: opts.change, stage: 'flow', reasonCode: opts.reasonCode, reason: opts.reason || '', missing: opts.missing || [], cwd: opts.cwd, task: opts.task || null }, { json: false })
  } catch { /* 尾块失败不影响既有输出与退出码 */ }
}

export async function runTaskTick({ changeName, cwd, taskId, specBase, evidence = null }) {
  // 分阶段计时（2026-12-30-task-tick-fast-path FR-04）：重阶段耗时落 trace 便于复核（fail-open）
  const tickT0 = Date.now()
  const tickPhases = {}
  let tickCheckpointKind = null
  let tickSyncDebounced = false
  let tickOwnershipSource = null
  const changesRoot = join(specBase, 'changes')
  const tasksPath = join(changesRoot, changeName, 'tasks.md')
  if (!existsSync(tasksPath)) {
    if (existsSync(join(changesRoot, 'archive', changeName))) {
      console.error(`❌ 变更 ${changeName} 已归档——归档件只读，不勾选`)
      await emitTickBlock({ change: changeName, reasonCode: 'change_archived', reason: `变更 ${changeName} 已归档——归档件只读，不勾选`, missing: ['归档变更改由 stupid 文档修订流程处理（归档件只读）'], cwd })
    } else {
      console.error(`❌ 未找到 ${tasksPath}——task tick 面向在途变更的任务注册表（确认 --change）`)
      await emitTickBlock({ change: changeName, reasonCode: 'usage_error', reason: `未找到 ${tasksPath}——task tick 面向在途变更的任务注册表`, missing: ['确认 --change 变更名与日期前缀（sillyspec status）'], cwd })
    }
    process.exit(2)
  }
  // micro 极简变更：任务勾选由 flow done 验证通过后自动完成（2026-12-21-micro-spec-core FR-04）——task tick 拒绝
  try {
    const _st = readFlowState(join(changesRoot, changeName))
    if (_st && _st.mode === 'micro') {
      console.error(`❌ 变更 ${changeName} 为 micro 极简变更（mode: micro）——任务勾选由 flow done 验证通过后自动完成，task tick 拒绝`)
      await emitTickBlock({ change: changeName, reasonCode: 'usage_error', reason: `变更 ${changeName} 为 micro 极简变更（mode: micro）——任务勾选由 flow done 验证通过后自动完成`, missing: ['对 micro 变更不要手工勾选：完成后直接跑 sillyspec flow done --change ' + changeName], cwd })
      process.exit(2)
    }
  } catch { /* 读态失败按常规处理 */ }
  const r = tickTasksMd({ tasksMd: readFileSync(tasksPath, 'utf8'), taskId })
  if (r.unclosedFence) {
    console.warn(`⚠️ tasks.md 存在未闭合代码围栏（第 ${r.unclosedFenceLine} 行起）——围栏内任务行不计入任务集（检查围栏开合）`)
  }
  if (r.kind === 'unknown') {
    const ids = (r.available || []).join('、') || '（tasks.md 无任务行）'
    console.error(`❌ tasks.md 中无 ${taskId}——可选任务：${ids}`)
    await emitTickBlock({ change: changeName, task: taskId, reasonCode: 'usage_error', reason: `tasks.md 中无 ${taskId}`, missing: [`可选任务：${ids}`], cwd })
    process.exit(2)
  }
  // 证据预解析（翻格前展开 @file——证据不先于事实：翻格失败不产生证据行）
  const ev = resolveTickEvidence({ evidence })
  if (ev.warning) console.warn(ev.warning)
  if (r.kind === 'ticked') {
    const { writeAtomicSync } = await import('./fs-atomic.js')
    writeAtomicSync(tasksPath, r.tasksMd)
    // 证据登记（2026-10-12-tick-evidence-multi-anchor；2027-01-01-closeout-evidence-receipt-gaps）：
    // 翻格成功后按 task+文本去重追加四键 JSONL；ticked 语义与原实现一致（新文本即落盘）。
    // task-evidence.jsonl 是收口哨兵 detectFakeCheckCompletion 的证据通道之一（有效非空证据才计入）。
    if (ev.text) {
      try {
        const rEv = appendTaskEvidence({ changesRoot, changeName, taskId, text: ev.text })
        if (rEv.appended) console.log(`📎 证据已登记：${rEv.path}（task ${normalizeTaskId(taskId) || taskId}）`)
        else console.log(`ℹ️ 证据已登记过（task ${normalizeTaskId(taskId) || taskId} 同文证据幂等跳过）`)
      } catch (e) {
        console.warn(`⚠️ 证据登记失败（${e && e.message ? e.message : e}）——翻格不受影响`)
      }
    }

    // 事件直写（2026-10-07-thin-tasks-v3）：精确单格跳进事件流，节奏门按 source 去重采样合并跳。
    try {
      const { resolveRuntimeRoot } = await import('./run/shared.js')
      const runtimeRoot = resolveRuntimeRoot({}, specBase)
      const eventsPath = runtimeStatePath(runtimeRoot, `watcher-events-${changeName}.jsonl`)
      const from = Math.max(0, r.checked - 1)
      appendFileSync(eventsPath, JSON.stringify({
        ts: Date.now(), kind: 'task-done', stage: 'tasks',
        detail: `checked ${from}→${r.checked}`, provisional: true, source: 'task-tick',
        ...(ev.text ? { evidence: ev.text.slice(0, 300) } : {}), // 事件面截 300 字符（全文在 task-evidence.jsonl）
      }) + '\n', 'utf8')
    } catch { /* 事件 best-effort：写失败翻格不受影响（节奏门退回采样判） */ }
    // 侧车勾选留痕（2026-10-14-timeline-ticktime-anchor-scope）：{ts,task,source} 追加进 change 目录
    // 的 task-ticks.jsonl——勾选时刻的事实源（timeline 任务面精确时刻），落 change 目录随归档进 git
    // 跨机可读，不随 .runtime 机本位/观测盲窗蒸发（2026-10-14-deploy-release-notes 实证：盲窗内
    // 勾选两个记录面全空）。事件面不带任务 id（节奏门只读 checked N→M），id 口径以本侧车为权威。
    // best-effort：写失败仅告警，翻格不受影响（timeline 退事件流推断）。
    try {
      appendFileSync(join(changesRoot, changeName, 'task-ticks.jsonl'), JSON.stringify({
        ts: Date.now(), task: normalizeTaskId(taskId) || taskId, source: 'task-tick',
      }) + '\n', 'utf8')
    } catch (e) {
      console.warn(`⚠️ 勾选留痕写失败（task-ticks.jsonl：${e && e.code ? e.code : e}）——翻格不受影响，timeline 勾选时刻退事件流推断`)
    }
    // 影子存档（2026-10-28-shadow-checkpoint）：勾选即快照——tasks.md 翻格+侧车落盘后落一个
    // git 影子提交到 refs/sillyspec/checkpoints/<change>，断点恢复从进度级升到内容级。
    // best-effort fail-open（模块内零抛出，此处再兜一层）：任何失败只回显一行，绝不影响翻格。
    // 同因连续 skip 静默（2026-12-03-closeout-guidance-polish FR-03）：大仓机器忙 git ETIMEDOUT 时
    // 每次 tick 一行「影子存档跳过」刷屏——同变更同原因第 1 次照常提示、第 2 次起静默（.runtime/state
    // 计数留痕）；原因变化重新提示一次；created/noop 重置。计数读写 fail-open（失败当无前态=照常提示）。
    const cpT = Date.now()
    try {
      const { createCheckpoint, advanceCheckpointSkipState, checkpointSkipStatePath, readCheckpointSkipState, writeCheckpointSkipState, resetCheckpointSkipState } = await import('./checkpoint.js')
      const { resolveRuntimeRoot } = await import('./run/shared.js')
      const cp = await createCheckpoint({
        repoRoot: cwd, changeName,
        session: process.env.SILLYSPEC_SESSION_ID,
        taskId: normalizeTaskId(taskId) || taskId,
        // 勾选簿记面（changes/ 前缀，仓根相对）不参与内容指纹：翻格本身必改 tasks.md/侧车，
        // 计入则连续 tick 永不短路（.sillyspec 入库仓形态）；非簿记变化照常触发完整存档
        fingerprintExclude: [relative(cwd, join(specBase, 'changes')).replace(/\\/g, '/') + '/'],
      })
      tickCheckpointKind = cp.deduped === true ? 'noop-deduped' : cp.kind
      const statePath = checkpointSkipStatePath(resolveRuntimeRoot({}, specBase), changeName)
      if (cp.kind === 'skipped') {
        const { state, muted } = advanceCheckpointSkipState(readCheckpointSkipState(statePath), cp.reason)
        writeCheckpointSkipState(statePath, state)
        if (!muted) console.log(`🗂️  影子存档跳过：${cp.reason}${cp.detail ? `（${cp.detail}）` : ''}`)
      } else {
        resetCheckpointSkipState(statePath)
        if (cp.kind === 'created') console.log(`🗂️  影子存档 ${String(cp.sha).slice(0, 8)}（${cp.files} 文件变更）→ refs/sillyspec/checkpoints/${changeName}`)
        else if (cp.deduped === true) console.log(`🗂️  影子存档 noop（指纹命中短路：工作区与上次存档一致，零索引操作）`)
        else console.log(`🗂️  影子存档 noop（工作区无变化，零对象）`)
      }
      tickPhases.checkpoint = Date.now() - cpT
    } catch (e) {
      tickPhases.checkpoint = Date.now() - cpT
      console.warn(`⚠️ 影子存档失败（不阻断勾选）：${e && e.message ? e.message : e}`)
    }
    // 工件即时重推（2026-10-07-allticked-gate-docs-resync）：翻格即任务面变更——顺带触发
    // spec-sync，平台不再停留 start 时点快照（真实会话实证：改写后平台恒显初稿）。best-effort。
    // 时间窗去抖（2026-12-30-task-tick-fast-path FR-03）：同变更窗内（缺省 60s，
    // SILLYSPEC_TICK_SYNC_DEBOUNCE_MS 覆盖/0 关闭）跳过 spawn——每 tick 一个后台子进程对
    // 平台面板无增量价值；收敛链 = 下条命令 / flow done / watcher 采样。
    const syncT = Date.now()
    try {
      const { resolveRuntimeRoot, triggerSync } = await import('./run/shared.js')
      const debounceMs = resolveTickSyncDebounceMs()
      const dbStatePath = tickSyncDebouncePath(resolveRuntimeRoot({}, specBase), changeName)
      if (shouldDebounceTickSync(readTickSyncDebounce(dbStatePath), Date.now(), debounceMs)) {
        tickSyncDebounced = true
        console.log(`🔄 [spec-sync] 平台同步已合并（${Math.round(debounceMs / 1000)}s 去抖窗内已同步过，本次跳过）——由下条命令 / flow done / watcher 收敛`)
      } else {
        await triggerSync(cwd, changeName, { specRoot: specBase })
        writeTickSyncDebounce(dbStatePath, Date.now())
      }
    } catch { /* 重推 best-effort：失败不影响翻格主流程 */ }
    tickPhases.sync = Date.now() - syncT
  }
  // 已勾任务证据补录（2027-01-01-closeout-evidence-receipt-gaps FR-01）：already 分支不再吞掉
  // --evidence——按 task+文本去重补写 task-evidence.jsonl（同文幂等跳过、异文追加）；无 --evidence
  // 时 already 行为与旧版逐字一致（零写盘）；写失败仅告警不影响幂等返回。
  // P1-15（2027-01-02-micro-escalation-false-positives FR-04）：补写成功时主行输出「证据已补写」
  // 语义——此前实际写了盘仍说「幂等跳过写盘」，输出与事实不符。
  let evidenceBackfilled = false
  if (r.kind === 'already' && ev.text) {
    try {
      const rEv = appendTaskEvidence({ changesRoot, changeName, taskId, text: ev.text })
      const tid = normalizeTaskId(taskId) || taskId
      if (rEv.appended) { evidenceBackfilled = true; console.log(`📎 证据已补录：${rEv.path}（task ${tid}，已勾任务补录）`) }
      else console.log(`ℹ️ 证据已登记过（task ${tid} 同文证据幂等跳过）`)
    } catch (e) {
      console.warn(`⚠️ 证据补录失败（${e && e.message ? e.message : e}）——已勾状态不受影响`)
    }
  }
  // 软门留痕（2026-11-22-tasks-blocked-by FR-02）：被未勾任务阻塞仍翻格成功——warn 提示顺序存疑
  if (r.blockedWarning) console.warn(`⚠️ ${r.blockedWarning}`)
  const nextTip = r.next
    ? `｜下一任务：${r.next.id} ${r.next.desc.slice(0, 40)}${r.next.desc.length > 40 ? '…' : ''}${r.next.blockedBy ? `（等 ${r.next.blockedBy.join('/')}…）` : ''}`
    : `｜🎉 ${r.total}/${r.total} 全勾——可收口：sillyspec flow done --change ${changeName}`
  const alreadyLabel = evidenceBackfilled ? 'ℹ️ 已是勾选态（证据已补写）' : 'ℹ️ 已是勾选态（幂等跳过写盘）'
  console.log(`${r.kind === 'ticked' ? '✅ 已勾' : alreadyLabel}（${r.checked}/${r.total}）${nextTip}`)
  // P1-15 FR-04：零证据勾选当场警告——收口哨兵 detectFakeCheckCompletion 拒收零证据勾选，
  // 此前参数名要等拒收后才首次出现（tick 时点静默）；警告只在 ticked 分支（翻格成功才有拒收面）。
  if (r.kind === 'ticked' && !ev.text) {
    console.log(`⚠️ 本次勾选未附证据——收口哨兵将拒收零证据勾选；建议补录：sillyspec task tick --change ${changeName} --task ${normalizeTaskId(taskId) || taskId} --evidence "<说明或 @路径>"`)
  }
  // 2026-12-25-agent-efficiency-review-fix FR-04（D-006@v2）：execute 相块三落点之二——首次勾选（0→1）回显交付纪律三行 + 指针
  if (r.kind === 'ticked' && r.checked === 1) {
    try {
      const { deliveryDisciplineLines } = await import('./flow.js')
      for (const l of deliveryDisciplineLines(changeName)) console.log(l)
      console.log('   📋 断点②/验收门预告/评审定档/冻结面规则：首次 flow done 入口按相位渲染（flow approve 输出亦含）')
    } catch { /* 相位块 fail-soft */ }
  }
  if (r.kind === 'ticked') {
    // 勾选随交付入库教学（2026-10-17-tick-timing-source，坑 tick-timing-squash-blindspot 根因 1/3
    // 断链处）：翻格后给现成提交命令——pathspec 含 tasks.md 与侧车（勾选修改与任务交付同一提交
    // 入库，消息占位带 task-NN token），把纪律变成可抄的命令；并当场提醒「此前勾选仍未进
    // git」（已勾 ≥2 格且 tasks.md 零提交）——反馈不再等到 flow done 终点。best-effort：
    // git 不可用（非 git 目录/失败返回 null）只给命令不给提醒，失败不影响翻格与 exit code。
    // 消息占位带变更名（2026-11-24-token-commit-change-dir-attribution）：括号内先写变更名再写
    // task token——照抄即得具名提交，收口的提交归属按名字定；只带 token 时共享仓并行会话下
    // 分不清是谁的 task（他侧任务提交曾被算成本变更的，冻结补丁与漂移检测双双失真）。
    try {
      const { gitQuiet } = await import('./git-helper.js')
      const sidecar = join(changesRoot, changeName, 'task-ticks.jsonl')
      // 候选交付面（2026-12-03-closeout-guidance-polish FR-02）：<交付文件…> 占位符要 agent 自拼——
      // CLI 读工作区改动面（非 .sillyspec/，collectCandidateDeliverables 口径）作候选填进 pathspec，
      // 把「拼」换成「删」。多会话共享仓第一约束：候选可能含他侧 dirty 文件——标注「含他侧文件
      // 请删」，核对责任仍在 agent（AGENTS.md 规则 11）；空/超限退回占位符。git 不可用（非 git
      // 目录/失败 null）同走占位符。trim:false 保首行前导空格（porcelain 状态码的一部分）。
      // ownership 口径（2026-12-18-shared-repo-change-ownership task-03）：候选只取本变更 own 且
      // 工作区有改动的文件（零夹带），他侧/归属不明剔除并计数提示；解析失败/legacyFallback 回退旧口径。
      // ownership 快路径（2026-12-30-task-tick-fast-path FR-01）：候选面是 advisory（「候选仍需核对后抄」），
      // 不再同步跑全量 resolveChangeOwnership（大仓 15-40s）——读落盘 ownership 快照（flow done / preflight
      // 任意一次归属解析的产物）+ 轻量新鲜度校验（HEAD 未变 + 工作区改动文件路径集合未变）即复用；
      // 缺失/陈旧/legacy 回退旧口径（未过滤 + 他侧提示）并留痕。权威门（flow done / preflight /
      // dirty 门）仍即时计算，不被本快路径替代。status 读数带 core.quotepath=false：非 ASCII 路径
      // 否则被八进制转义引号包裹，与快照 UTF-8 路径恒不等 → 恒回退。
      const ownT = Date.now()
      const statusPorcelain = gitQuiet(cwd, ['-c', 'core.quotepath=false', 'status', '--porcelain', '-uall'], { trim: false })
      let ownership = null
      let ownershipFresh = 'missing'
      try {
        const snap = readOwnershipCache({ specBase, change: changeName })
        ownershipFresh = ownershipSnapshotFresh(snap, { head: gitQuiet(cwd, ['rev-parse', 'HEAD']), statusPaths: parseStatusPaths(statusPorcelain) })
        if (ownershipFresh === 'fresh') ownership = snap
      } catch { ownership = null }
      tickOwnershipSource = ownershipFresh === 'fresh' ? 'cache' : `fallback:${ownershipFresh}`
      const cand = collectCandidateDeliverables({ statusPorcelain, ownership })
      const hasCand = cand.candidates.length > 0 && !cand.overLimit
      const quotePathspec = (p) => (/\s/.test(p) ? `"${p}"` : p)
      const deliverable = hasCand ? cand.candidates.map(quotePathspec).join(' ') : '<交付文件…>'
      if (ownershipFresh !== 'fresh') {
        // 提示只在候选面可能被消费时出（存在非 .sillyspec dirty）——零 dirty 场景无候选面可言，不出噪音行
        const dirtyNonSpec = parseStatusPaths(statusPorcelain).some((p) => !p.startsWith('.sillyspec/'))
        if (dirtyNonSpec) {
          const why = { missing: '快照缺失（首次 flow done 前无归属缓存）', 'stale-head': 'HEAD 已推进', 'stale-status': '工作区改动面已变', legacy: '环境性不可归属（无 git/无基线）' }[ownershipFresh] || ownershipFresh
          console.log(`   ℹ️ ownership 快照不可复用（${why}）——候选面未按归属过滤，归属判定由 flow done 即时重算：`)
        }
      }
      if (hasCand && cand.ownershipFiltered) {
        const ex = cand.excluded || { foreign: 0, ambiguous: 0 }
        const parts = [ex.foreign ? `剔除他侧 ${ex.foreign}` : '', ex.ambiguous ? `归属不明 ${ex.ambiguous}` : ''].filter(Boolean)
        console.log(`   候选面（本变更 own 且工作区改动的文件 ${cand.candidates.length} 个，ownership 过滤${parts.length ? `：${parts.join('、')}` : ''}）——候选仍需核对后抄：`)
      } else if (hasCand) {
        console.log(`   ⚠️ 候选面（工作区改动中非 .sillyspec/ 文件 ${cand.candidates.length} 个，自动收集）——含他侧文件请删后再抄：`)
      } else if (cand.ownershipFiltered && (cand.excluded?.foreign || cand.excluded?.ambiguous)) {
        const ex = cand.excluded
        const parts = [ex.foreign ? `他侧 ${ex.foreign}` : '', ex.ambiguous ? `归属不明 ${ex.ambiguous}` : ''].filter(Boolean)
        console.log(`   ⚠️ 候选面为空（工作区改动均非本变更 own：${parts.join('、')}）——请按本任务实际交付自拼 <交付文件…>：`)
      } else if (cand.overLimit) {
        console.log(`   ⚠️ 工作区改动面过大（非 .sillyspec/ 文件 ${cand.candidates.length} 个）——请按本任务实际交付自拼 <交付文件…>：`)
      }
      tickPhases.ownership = Date.now() - ownT
      // 跟踪/忽略感知唯一可执行提示（2026-12-30-cli-tick-hint-and-review-prompt-slim FR-01）：按
      // git ls-files/check-ignore 判定证据路径可入库性；被忽略未跟踪路径绝不进 git add/commit。
      const hintT = Date.now()
      const { resolveTickCommitHint, renderTickCommitHint } = await import('./tick-commit-hint.js')
      const hint = resolveTickCommitHint({ cwd, tasksPath, sidecarPath: sidecar })
      const rendered = renderTickCommitHint({ hint, deliverable, changeName, taskId: normalizeTaskId(taskId) || taskId, hasDeliverableCandidate: hasCand })
      for (const line of rendered.lines) console.log(line)
      tickPhases.hint = Date.now() - hintT
      const touched = gitQuiet(cwd, ['log', '-n', '1', '--format=%h', '--', tasksPath])
      if (r.checked >= 2 && touched === '') {
        if (rendered.tasksCommittable) {
          console.log(`ℹ️ tasks.md 尚无任何提交（此前勾选未随交付入库）——上面两行命令已把它带进清单，照抄即闭环`)
        } else {
          console.log(`ℹ️ tasks.md 尚无任何提交且当前不可入库（被忽略且未跟踪）——勾选证据走 task-ticks.jsonl 侧车与交付提交消息 token / review.json`)
        }
      }
    } catch { /* 教学面 best-effort：失败不影响翻格 */ }
  }
  // 顺序正典现场提醒（2026-10-19-approve-gate-tick-nudge FR-04，advisory）：勾选是「正在干活」
  // 的最高频时刻——spec 面未齐或未过断点① 时给一行警示（不阻断、不改既有行；读取失败静默，
  // 回显退化为现状）。判定与 flow status 同源（designSectionsFilled 单一源）。
  try {
    const dText = readFileSync(join(changesRoot, changeName, 'design.md'), 'utf8')
    const { designSectionsFilled } = await import('./flow-review.js')
    const fsText = readFileSync(join(changesRoot, changeName, 'flow-state.yaml'), 'utf8')
    const protoMatch = fsText.match(/^doc_protocol\s*:\s*['"]?(v\d+)['"]?\s*$/m)
    const suppMatch = fsText.match(/supplemented:\s*\[([^\]]*)\]/)
    const supplemented = suppMatch ? suppMatch[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean) : []
    const unanswered = !designSectionsFilled(dText, { st: { doc_protocol: protoMatch ? protoMatch[1] : undefined, risk_recheck: { supplemented } } })
    const unapproved = !/^spec_approved:\s*true/m.test(fsText) && !/^autopilot:\s*true/m.test(fsText)
    if (unanswered || unapproved) {
      const parts = []
      if (unanswered) parts.push('design 四节未答')
      if (unapproved) parts.push('未过断点①（flow approve）')
      console.log(`⚠️ spec 面未就位（${parts.join('、')}）——顺序正典：先答 spec 面并过批准，再继续勾任务`)
    }
  } catch { /* 提醒 best-effort：读取失败静默，不影响勾选回显与 exit code */ }
  // 执行期用户决策落盘提示（2026-10-20-thin-user-decision-record，advisory）：tick 是执行期
  // 对 agent 最高频触点——decisions.md 尚未落盘时提一句（用户中途给了实现影响方向可当场
  // decisions add 记录；缺席合法，纯提示不阻断；存在性判定即时读盘，在场分支零新增行）。
  if (!existsSync(join(changesRoot, changeName, 'decisions.md'))) {
    console.log(`💡 本变更 decisions.md 尚未落盘——执行期用户给过实现影响方向的话，当场 sillyspec decisions add --change ${changeName} --id D-001 --title "…" 记录（收口随蒸馏进知识防复潮；纯提示不阻断）`)
  }
  // 分阶段耗时 trace（2026-12-30-task-tick-fast-path FR-04）：ticked/already 两态都记一行
  //（already 走快路径零重阶段，phases 近空），供「勾选慢」复核归因。fail-open。
  try {
    const { resolveRuntimeRoot } = await import('./run/shared.js')
    appendTickTrace(resolveRuntimeRoot({}, specBase), {
      ts: new Date(tickT0).toISOString(), kind: 'task-tick-trace', version: 1,
      change: changeName, task: normalizeTaskId(taskId) || taskId, tick: r.kind,
      wallMs: Date.now() - tickT0, phases: tickPhases,
      checkpointKind: tickCheckpointKind, syncDebounced: tickSyncDebounced, ownershipSource: tickOwnershipSource,
    })
  } catch { /* trace fail-open：不影响翻格与退出码 */ }
  return r
}

export default { tickTasksMd, runTaskTick, normalizeTaskId, resolveTickEvidence, parseStatusPaths, resolveTickSyncDebounceMs, shouldDebounceTickSync, tickSyncDebouncePath, tickTracePath, appendTickTrace }
