/**
 * handoff.js —— 阶段跑者瘦会话交接块生成器（P1-5 v1，2026-09-20 对撞实验驱动）
 *
 * 为什么需要：单会话跑全流程时主上下文 ~300K 底座 × 每 CLI 往返重发一次——对撞实验
 * 实测 sillyspec 侧主会话 203 请求烧 63M（肥上下文编排税是最大浪费源）。而 CLI prompt
 * 本就自足（进度快照/模块命中/知识注入全由进度库与 prompt 渲染提供，新会话零背景可
 * 续跑）——「每阶段一个瘦会话」是零机制改动的省法，缺的只是把交接信息打成一块可粘贴。
 *
 * 定位：纯只读（ProgressManager 读路径 + 变更目录文本 + 环境探测），不写盘不动状态。输出：
 *   ① 新会话启动块（保持 SILLYSPEC_SESSION_ID 不变——变更所有权按此判定）；
 *   ② 下一阶段建议（当前阶段完成 → MAIN_FLOW_ORDER 后继；进行中 → 同阶段续跑）；
 *   ③ 当前状态摘要（阶段进度 + 停留步骤）；
 *   ④ 上下文三段（B4a 加厚，2026-09-21-r5 优化 C-2）：未决阻断（waiting/blocked/failed 步骤）/
 *      任务面（tasks.md checkbox 计数+待办清单）/ 决策 ID 清单（decisions.md D-xxx@vN，翻案先回源）——
 *      整块 80 行帽（HANDOFF_LINE_CAP），超限从上下文段尾截，粘贴块与警示行永不动。
 */
import { ProgressManager, resolveSpecDir } from './progress.js';
import { runtimeStatePath } from './runtime-paths.js'
import { MAIN_FLOW_ORDER, STAGE_LABELS } from './progress/shared.js';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { stageReviewMarkerPath, resolveStageReviewDir } from './stage-review.js'

/** 三阶段评审步骤名（D-012@v1 形态 C 判「评审步是否 --done 消费」用；与 stages 定义同名）。 */
const REVIEW_STEP_NAMES = Object.freeze({
  brainstorm: 'Design Grill 交叉审查',
  plan: '审查计划',
  execute: '代码审查',
})

/**
 * 评审恢复三形态检测（2026-12-30-master-status-consistency / D-012@v1，纯只读）：
 * 只查当前变更当前 stage 的登记（marker 归属，不全量扫全局 stage-reviews 目录）；已消费/无登记 → null。
 *   A = 登记在场但 review.json 缺失
 *   B = review.json 在场但 verdict 未落（含 register-stage-review 骨架占位：双 cannot_verify + 骨架 notes）→ MUST NOT 误判 C
 *   C = verdict 已落（含 fail）但评审步未 --done 消费（含 reviewPath）
 */
function detectReviewPending({ specRoot, changeName, currentStage, stageData }) {
  if (!changeName || !['brainstorm', 'plan', 'execute'].includes(currentStage)) return null
  const runtimeRoot = join(specRoot, '.runtime')
  let runId = null
  try {
    const markerPath = stageReviewMarkerPath(runtimeRoot, currentStage, changeName)
    if (!existsSync(markerPath)) return null
    const content = readFileSync(markerPath, 'utf8').trim()
    if (!/^review-/.test(content)) return null
    runId = content
  } catch { return null }
  // 已消费闭环：当前阶段已完成，或评审步骤已完成 → 不提示
  const steps = Array.isArray(stageData && stageData.steps) ? stageData.steps : []
  const reviewStepName = REVIEW_STEP_NAMES[currentStage]
  const reviewStep = steps.find((s) => s && (s.name === reviewStepName || s.stepName === reviewStepName))
  if ((stageData && stageData.status === 'completed') || (reviewStep && reviewStep.status === 'completed')) return null
  const reviewDir = resolveStageReviewDir(runtimeRoot, currentStage, runId)
  const reviewPath = join(reviewDir, 'review.json')
  if (!existsSync(reviewPath)) return { form: 'A', runId, reviewPath }
  let review = null
  try { review = JSON.parse(readFileSync(reviewPath, 'utf8')) } catch { review = null }
  if (!review || typeof review !== 'object') return { form: 'B', runId, reviewPath }
  const spec = typeof review.specVerdict === 'string' ? review.specVerdict.trim() : ''
  const quality = typeof review.qualityVerdict === 'string' ? review.qualityVerdict.trim() : ''
  const notes = String(review.reviewerNotes || '')
  const isSkeleton = spec === 'cannot_verify' && quality === 'cannot_verify' && notes.includes('骨架由 register-stage-review')
  if (isSkeleton || !spec || !quality) return { form: 'B', runId, reviewPath }
  return { form: 'C', runId, reviewPath, verdict: spec, qualityVerdict: quality }
}

/** 交接块总行数帽（优化方案 C-2 B4a：把「任务太大爆窗」从硬墙变操作规程——块本身不许变大到失控） */
const HANDOFF_LINE_CAP = 80;

function readChangeFile(specRoot, change, name) {
  try { return readFileSync(join(specRoot, 'changes', change, name), 'utf8'); } catch { return null; }
}

/**
 * 任务面摘要：tasks.md checkbox 行计数（done/total + 待办 ID 清单）。
 * @param {string|null} tasksMdText
 * @returns {string|null} 无 checkbox 行（非 execute 期/未落盘）返回 null
 */
export function summarizeTaskFace(tasksMdText) {
  if (!tasksMdText) return null;
  const boxes = [...tasksMdText.matchAll(/^-\s?\[([ xX])\]\s*(task-\d+)/gm)];
  if (!boxes.length) return null;
  const pending = boxes.filter((m) => m[1].toLowerCase() !== 'x').map((m) => m[2]);
  let line = `📦 任务面：${boxes.length - pending.length}/${boxes.length} 完成`;
  if (pending.length) {
    line += `（待办：${pending.slice(0, 8).join('、')}${pending.length > 8 ? ` 等 ${pending.length} 项` : ''}）`;
  }
  return line;
}

/**
 * 决策清单摘要：decisions.md 的 `## D-xxx@vN` 标题行 ID（跨会话恢复时按 ID 回源翻否决理由）。
 * @param {string|null} decisionsMdText
 * @returns {string|null}
 */
export function summarizeDecisions(decisionsMdText) {
  if (!decisionsMdText) return null;
  const ids = [...decisionsMdText.matchAll(/^##\s+(D-[\w-]+@v\d+)/gm)].map((m) => m[1]);
  if (!ids.length) return null;
  return `🧠 决策：${ids.slice(0, 10).join('、')}${ids.length > 10 ? ` 等 ${ids.length} 条` : ''}（翻案/复潮先读 decisions.md 对应条目）`;
}

/**
 * 未决阻断摘要：进度库步骤态 waiting/blocked/failed（--wait 决策点与门禁拦截点）。
 * @param {object|null} stageData
 * @returns {string|null}
 */
export function summarizeBlockers(stageData) {
  const steps = Array.isArray(stageData && stageData.steps) ? stageData.steps : [];
  const stuck = steps.filter((s) => s && (s.status === 'waiting' || s.status === 'blocked' || s.status === 'failed'));
  if (!stuck.length) return null;
  return `⛔ 未决：${stuck.slice(0, 3).map((s) => `「${String(s.name || s.stepName || s.title || `Step ${s.index ?? '?'}`).slice(0, 20)}」${s.status}`).join('；')}${stuck.length > 3 ? ` 等 ${stuck.length} 步` : ''}`;
}

/**
 * 解析下一阶段建议。
 * @param {string} currentStage - DB 当前阶段
 * @param {boolean} stageCompleted - 当前阶段是否已完成（进度库 stageData.status === 'completed'）
 * @returns {{ next: string, mode: 'advance' | 'resume', reason: string }}
 */
export function nextStageSuggestion(currentStage, stageCompleted) {
  if (!currentStage) return { next: 'brainstorm', mode: 'resume', reason: '无进度记录，从头脑风暴起步' };
  if (!stageCompleted) {
    return { next: currentStage, mode: 'resume', reason: `${STAGE_LABELS[currentStage] || currentStage} 进行中——新会话续跑本阶段（步骤态由进度库恢复）` };
  }
  const idx = MAIN_FLOW_ORDER.indexOf(currentStage);
  if (idx >= 0 && idx < MAIN_FLOW_ORDER.length - 1) {
    const next = MAIN_FLOW_ORDER[idx + 1];
    return { next, mode: 'advance', reason: `${STAGE_LABELS[currentStage] || currentStage} 已完成——新会话开跑下一阶段 ${STAGE_LABELS[next] || next}` };
  }
  if (currentStage === 'archive') {
    return { next: '', mode: 'done', reason: '流程已归档终态——无下一阶段（可 sillyspec progress show 复核或开新变更）' };
  }
  // 辅助阶段（quick/scan/explore/status/doctor）完成：建议回主流程或开新
  return { next: 'brainstorm', mode: 'resume', reason: `辅助阶段 ${STAGE_LABELS[currentStage] || currentStage} 完成——主流程变更请带 --change 续跑，或开新变更` };
}

/** 支持的 handoff 目标 shell（P0-1；pwsh 归一为 powershell）。 */
const HANDOFF_SHELLS = Object.freeze(['auto', 'bash', 'powershell', 'pwsh', 'cmd'])
function resolveHandoffShell(shell) {
  const raw = String(shell || 'auto').toLowerCase()
  if (!HANDOFF_SHELLS.includes(raw)) {
    throw new Error(`--shell 仅支持 ${HANDOFF_SHELLS.join('|')}，收到：${shell}`)
  }
  if (raw !== 'auto') return raw === 'pwsh' ? 'powershell' : raw
  const explicit = String(process.env.SILLYSPEC_SHELL || '').toLowerCase()
  if (explicit) return explicit === 'pwsh' ? 'powershell' : explicit
  const envShell = `${process.env.SHELL || ''} ${process.env.MSYSTEM || ''}`.toLowerCase()
  if (/bash|sh|mingw|msys/.test(envShell)) return 'bash'
  if (process.platform === 'win32') return process.env.PSModulePath ? 'powershell' : 'cmd'
  return 'bash'
}
function shQuoteBash(s) { return `'${String(s).replace(/'/g, "'\\''")}'` }
function shQuotePs(s) { return `'${String(s).replace(/'/g, "''")}'` }
function toPosixPath(p) { return String(p).replace(/\\/g, '/') }

/**
 * 生成交接块（human 模式行数组 / --json 由调用方取结构）。
 * @param {object} opts
 * @param {string} opts.cwd
 * @param {string} [opts.specBase] - 平台模式 specRoot；缺省 resolveSpecDir
 * @param {string} [opts.changeName] - 变更名；缺省取唯一活跃主流程变更
 * @param {string} [opts.shell] - 目标 shell（auto|bash|powershell|cmd）
 * @returns {Promise<{ok:true, change, currentStage, stageCompleted, suggestion, sessionId, lines:string[]}|{ok:false, error:string}>}
 */
export async function buildHandoff({ cwd, specBase, changeName, shell = 'auto' } = {}) {
  const specRoot = specBase || resolveSpecDir(cwd);
  const pm = new ProgressManager({ specDir: specRoot });

  let target = changeName;
  let picked = false;
  if (!target) {
    // 唯一活跃主流程变更自动选中（listChanges=目录+DB 联合口径，read 取 currentStage）；
    // 轻量变更（flow-state.yaml 在场）同样入候选——thin 变更也需要跨会话交接（评审 P3 清偿）
    const isThinChange = (cn) => existsSync(join(specRoot, 'changes', cn, 'flow-state.yaml'));
    const names = pm.listChanges(cwd) || [];
    const mains = [];
    for (const cn of names) {
      const p = pm.read(cwd, cn);
      if (p && (MAIN_FLOW_ORDER.includes(p.currentStage || '') || isThinChange(cn))) mains.push({ name: cn, stage: p.currentStage });
    }
    if (mains.length === 1) {
      target = mains[0].name;
      picked = true;
    } else if (mains.length > 1) {
      return { ok: false, error: `多活跃主流程变更（${mains.length} 个：${mains.map((m) => m.name).join('、')}）——请带 --change <名> 指定` };
    } else {
      return { ok: false, error: '无活跃主流程/轻量变更（quick/scan 会话或全部归档）——handoff 面向主流程与轻量变更交接' };
    }
  }

  const progress = pm.read(cwd, target);
  if (!progress) return { ok: false, error: `变更不存在: ${target}` };

  const currentStage = progress.currentStage || '';
  const stageData = (progress.stages && progress.stages[currentStage]) || null;
  const stageCompleted = !!(stageData && stageData.status === 'completed');
  let suggestion = nextStageSuggestion(currentStage, stageCompleted);
  // 轻量变更（thin/flow）感知（2026-09-25-quick-channel-retire 评审 P1）：flow-state.yaml 在场 =
  // 轻量变更，续跑/收口走 flow 协议——run <stage> 对 thin 变更会被混跑守卫拒（升厚须用户同意
  // 带 --upgrade-thick），交接命令改写为 flow 入口
  const isThin = existsSync(join(specRoot, 'changes', target, 'flow-state.yaml'));
  if (isThin) {
    suggestion = { next: 'flow', mode: 'resume', reason: '轻量变更（thin）——新会话重跑 flow start 看恢复简报，干完跑 flow done 收口；run <stage> 会被混跑守卫拒（升厚须用户同意带 --upgrade-thick）' };
  }
  // 受管 MASTER 目标（P0-1/P0-2）：复用 next 的统一状态评估，不用进度库线性推导覆盖
  const changeDirAbs = join(specRoot, 'changes', target);
  const isManaged = existsSync(join(changeDirAbs, 'master-ownership.json')) || existsSync(join(changeDirAbs, 'master.json'));
  // 评审恢复三形态检测（D-012@v1）：仅受管目标（FR-05 属受管会话评审恢复；FR-04 普通变更零新字段零行为变化）；
  // 只查当前变更当前 stage 的登记（marker 归属）；已消费/无登记 → null
  let reviewPending = null;
  if (isManaged) {
    try {
      reviewPending = detectReviewPending({ specRoot, changeName: target, currentStage, stageData });
    } catch { reviewPending = null; }
  }
  let managedNext = null;
  if (isManaged) {
    try {
      const { detectNextStep } = await import('./run/next.js');
      managedNext = detectNextStep({ cwd, specDir: specRoot, change: target });
    } catch { managedNext = null; }
  }
  const managedArgv = managedNext && managedNext.nextCommand && Array.isArray(managedNext.nextCommand.argv) && managedNext.nextCommand.argv.length > 0
    ? managedNext.nextCommand.argv
    : null;
  const managedCommand = managedArgv ? `sillyspec ${managedArgv.join(' ')}` : null;
  const managedStage = managedArgv
    ? (managedArgv[0] === 'run' ? (managedArgv[1] || 'run') : managedArgv[0] === 'flow' ? 'flow' : managedArgv[0])
    : null;
  if (managedNext) {
    suggestion = {
      next: managedStage || '',
      mode: 'resume',
      reason: managedNext.next || managedNext.state || '受管目标下一步见 next 评估',
    };
  }
  const shellResolved = resolveHandoffShell(shell);
  const sessionId = process.env.SILLYSPEC_SESSION_ID || null;

  const steps = Array.isArray(stageData && stageData.steps) ? stageData.steps : [];
  const doneSteps = steps.filter((s) => s && s.status === 'completed').length;

  // ── 上下文三段（B4a 加厚：任务面 / 未决 / 决策——进度库+变更目录机械抽取，仍纯只读）──
  const faceLine = summarizeTaskFace(readChangeFile(specRoot, target, 'tasks.md'));
  const decisionLine = summarizeDecisions(readChangeFile(specRoot, target, 'decisions.md'));
  const blockerLine = summarizeBlockers(stageData);
  const contextLines = [blockerLine, faceLine, decisionLine].filter(Boolean);

  const lines = [];
  lines.push('🔗 交接块（瘦会话模式——下一阶段/续跑在新会话执行，主会话收尾省上下文）');
  lines.push('');
  lines.push('# ── 在新会话粘贴以下内容 ──');
  const sidText = sessionId || '<本变更的会话标识——旧会话 echo $SILLYSPEC_SESSION_ID 取>';
  const cmdLine = isManaged && managedNext
    ? managedCommand
    : suggestion.next === 'flow'
      ? `sillyspec flow start --change ${target}`
      : suggestion.next
        ? `sillyspec run ${suggestion.next} --change ${target}`
        : null;
  if (shellResolved === 'powershell') {
    lines.push(`$env:SILLYSPEC_SESSION_ID = ${shQuotePs(sidText)}`);
    lines.push(`Set-Location -LiteralPath ${shQuotePs(cwd)}`);
  } else if (shellResolved === 'cmd') {
    lines.push(`set "SILLYSPEC_SESSION_ID=${sidText}"`);
    lines.push(`cd /d "${cwd}"`);
  } else {
    lines.push(`export SILLYSPEC_SESSION_ID=${shQuoteBash(sidText)}`);
    lines.push(`cd ${shQuoteBash(toPosixPath(cwd))}`);
  }
  if (cmdLine) lines.push(cmdLine);
  else if (isManaged && managedNext) lines.push('# （当前无推荐可执行命令：见下方尚未满足前提与需主控协调动作）');
  else lines.push('# （流程终态，无续跑命令）');
  // 其它 shell 等价写法（注释行）：跨 shell 可复制，同时保持既有 handoff 警示测试兼容
  lines.push(`# 其它 shell 等价：Bash  export SILLYSPEC_SESSION_ID=${shQuoteBash(sidText)} && cd ${shQuoteBash(toPosixPath(cwd))}`);
  lines.push(`# 其它 shell 等价：PowerShell  $env:SILLYSPEC_SESSION_ID = ${shQuotePs(sidText)}; Set-Location -LiteralPath ${shQuotePs(cwd)}`);
  lines.push(`# 其它 shell 等价：cmd  set "SILLYSPEC_SESSION_ID=${sidText}" && cd /d "${cwd}"（% 需写 %%，提示符字符需转义）`);
  // 所有权接缝预告（2026-10-21-p0-p1-hardening FR-05 / dsh z2 实证：新会话自拟新 SESSION_ID
  // 而非沿用交接块导出的旧 ID 时，首个写操作必撞 15 分钟活跃窗被迫 --takeover）：粘贴块内显式
  // 给出出路，消「交接块没预告接管」的设计缺口。单写者提示：同一 ID 只允许一个活跃写者。
  lines.push('# ⚠️ 若换用新的 SILLYSPEC_SESSION_ID（不推荐，旧会话须先停止写入）：首个写操作（--done/--answer 等）会撞所有权活跃窗——等窗过期自动接管，或首写带 --takeover 显式接管留痕');
  lines.push('# ── 交接块结束 ──');
  lines.push('');
  lines.push(`📋 ${target}：当前 ${STAGE_LABELS[currentStage] || currentStage}${steps.length > 0 ? `（步骤 ${doneSteps}/${steps.length}）` : ''}${stageCompleted ? ' ✅ 已完成' : ''}`);
  const contextStart = lines.length;
  for (const c of contextLines) lines.push(c);
  // 80 行帽：粘贴块（头）与警示行（尾）不动，超限从上下文段尾截（决策→任务面→未决，重要性递增反向丢）
  let truncated = false;
  while (lines.length + 3 > HANDOFF_LINE_CAP && lines.length > contextStart) {
    lines.splice(lines.length - 1, 1);
    truncated = true;
  }
  if (truncated) lines.push('…（上下文超 80 行帽截尾——任务面/决策明细回源 tasks.md 与 decisions.md）');
  // 机器预览态段（2026-09-23-watcher-preview-progress task-03 / FR-05）：watcher 投影的
  // 进行态参考——新会话据此快速恢复现场（证据引用可回源事件流）。无预览行时零输出（不添行）。
  try {
    const { readPreviewProgress } = await import('./progress.js');
    const pv = readPreviewProgress(specRoot, target);
    if (pv.exists && pv.stages.length > 0) {
      lines.push('');
      lines.push(`👀 机器预览态（watcher 推断 ${pv.stages.length} 行——非流程真相，权威以 progress show 为准）：`);
      for (const r of pv.stages) {
        const files = r.evidence && Array.isArray(r.evidence.files) ? r.evidence.files.join('/') : '';
        lines.push(`   [预览] ${r.stage} → ${r.status}${files ? `（依据：${files}）` : ''} 最后活动 ${r.startedAt || '?'}`);
      }
    }
  } catch { /* 预览段 best-effort，不影响交接块本体 */ }

  if (reviewPending) {
    if (reviewPending.form === 'C') {
      lines.push(`📋 评审结论已出待消费（${reviewPending.reviewPath || 'review.json'}，specVerdict=${reviewPending.verdict}；登记 ${reviewPending.runId}）——评审步骤未 --done 消费`)
      lines.push((reviewPending.verdict === 'fail' || reviewPending.qualityVerdict === 'fail')
        ? '👉 先读 review.json 阻断项按修复闭环处理，修复后增量复审（不要重跑评审）'
        : `👉 运行 sillyspec run ${currentStage} --change ${target} --done 收口评审步（消费已落盘结论；不要重跑评审）`)
    } else if (reviewPending.form === 'B') {
      lines.push(`⚠️ 独立评审未完成（评审登记 ${reviewPending.runId} 结论未落${reviewPending.reviewPath ? `，草稿：${reviewPending.reviewPath}` : ''}）——恢复命令：sillyspec run ${currentStage} --change ${target}（重跑当前步渲染评审任务书）`)
    } else {
      lines.push(`⚠️ 独立评审未完成（评审登记 ${reviewPending.runId} 无结果）——恢复命令：sillyspec run ${currentStage} --change ${target}（重跑当前步渲染评审任务书）`)
    }
  }
  lines.push(`➡️ ${suggestion.reason}`);
  if (isManaged && managedNext) {
    if (Array.isArray(managedNext.allowedActions) && managedNext.allowedActions.length > 0) {
      lines.push(`✅ 允许动作：${managedNext.allowedActions.map((a) => `${a.id}${a.command ? `（${a.command}）` : ''}`).join('；')}`);
    }
    if (Array.isArray(managedNext.preconditions) && managedNext.preconditions.length > 0) {
      lines.push(`⛔ 尚未满足前提：${managedNext.preconditions.map((p) => `${p.code}${p.met ? '（已满足）' : ''}`).join('；')}`);
    }
    if (Array.isArray(managedNext.masterCoordinationRequired) && managedNext.masterCoordinationRequired.length > 0) {
      lines.push(`🎛️ 需主控协调：${managedNext.masterCoordinationRequired.map((m) => `${m.action}${m.command ? `（${m.command}）` : ''}`).join('；')}`);
    }
  }
  lines.push('💡 为什么可行：CLI prompt 自足——进度快照/模块命中/知识注入由进度库与渲染提供，新会话零背景可续跑。');
  lines.push('⚠️ SILLYSPEC_SESSION_ID 必须保持不变（变更所有权/接管判定按此标识）；同一标识只允许一个活跃写者——旧会话须先停止写入，无法确认旧会话退场时改用新 ID 并按上方 --takeover 提示处理；缺省降级机器级标识只拦他机。');

  // handoffAt 切割凭证（R16-b 实证修正 2026-09-25）：stage.wall=hard 的墙按「前驱收口后
  // 是否执行过 handoff」判定硬续（SESSION_ID 是所有权标识非会话标识，handoff 要求新会话
  // 保持不变——SESSION_ID 相同不能当硬续证据）。本命令执行即切割：best-effort 给
  // stage-session ledger 盖 handoffAt 章，墙据此放行新会话的 execute/verify 首入。
  try {
    const ledgerPath = runtimeStatePath(join(specRoot, '.runtime'), `stage-session-ledger-${target}.json`);
    let ledger = null;
    try { ledger = JSON.parse(readFileSync(ledgerPath, 'utf8')); } catch { /* 无账本（阶段未收口）→ 无墙可放行，零动作 */ }
    if (ledger && typeof ledger === 'object') {
      ledger.handoffAt = new Date().toISOString();
      try {
        const { writeFileSync, mkdirSync } = await import('node:fs');
        mkdirSync(join(specRoot, '.runtime'), { recursive: true });
        writeFileSync(ledgerPath, JSON.stringify(ledger, null, 1) + '\n', 'utf8');
      } catch { /* 盖章失败不影响交接块本体 */ }
    }
  } catch { /* handoffAt 盖章 best-effort */ }

  // CliResult 加法字段（2026-12-24-agent-blackbox-contract task-02）：交接场景 ok + resume_command + required_reads；
  // 旧 suggestion / lines[] 原位不动；恢复命令与粘贴块同源（同一字符串，不各写一份）
  const resumeCommand = cmdLine;
  const changeDirForReads = join(specRoot, 'changes', target);
  const requiredReads = ['tasks.md', 'decisions.md']
    .map((f) => join(changeDirForReads, f))
    .filter((p) => existsSync(p));
  let cliFields = { status: 'ok', reason_code: null, next_actions: [], resume_command: resumeCommand, required_reads: requiredReads, requires_user: false };
  try {
    // 经契约层构造（required_reads 实现路径过滤单源；旧字段经 extra 原位保留）
    const { buildResult: buildCliResult } = await import('./cli-result.js');
    const built = buildCliResult({ command: 'handoff', change: target, stage: currentStage || null, resumeCommand, requiredReads, extra: { ok: true } });
    cliFields = { status: built.status, reason_code: built.reason_code, next_actions: built.next_actions, resume_command: built.resume_command, required_reads: built.required_reads, requires_user: built.requires_user };
  } catch { /* 契约层不可用时回落裸字段（交接块本体不受影响） */ }

  return {
    ok: true,
    change: target,
    autoPicked: picked,
    currentStage,
    stageCompleted,
    suggestion,
    sessionId,
    truncated,
    lines,
    shell: shellResolved,
    recommendedCommand: cmdLine,
    changeKind: managedNext ? (managedNext.changeKind || null) : null,
    allowedActions: managedNext && Array.isArray(managedNext.allowedActions) ? managedNext.allowedActions : [],
    preconditions: managedNext && Array.isArray(managedNext.preconditions) ? managedNext.preconditions : [],
    masterCoordinationRequired: managedNext && Array.isArray(managedNext.masterCoordinationRequired) ? managedNext.masterCoordinationRequired : [],
    ...(isManaged ? { reviewPending: reviewPending ? { form: reviewPending.form, runId: reviewPending.runId, ...(reviewPending.form === 'C' ? { verdict: reviewPending.verdict } : {}) } : null } : {}),
    ...cliFields,
  };
}
