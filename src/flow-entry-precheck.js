/**
 * flow-entry-precheck.js — flow done 入口并列前置检查（2027-01-01-flow-done-precheck-micro-signals FR-03/FR-04）。
 *
 * 背景（用户 2027-01-01 反馈 P1-14③）：实测 flow done 收口门串行暴露（升档确认 precheck → 任务未全勾 →
 * 任务无证据），同一批静态可判定的阻断要重入 3 次才过。本模块在 `flow done` 入口（--scope 补充处理后、
 * spec 审批早退门前）只读地一次性收集全部「可静态判定的阻断/待确认项」，由 flow.js 消费：
 *   - ≥2 项阻断同时存在 → 一次并列输出全部项（每项附修复命令）并 exit 1（不进入重活）；
 *   - 单项存在 / 全过 → 不拦，照旧走原门（原有文案与 exit 码零变——「单项存在照旧」）；
 *   - 各分项独立 fail-safe：异常静默不产出该项（不新增失败面）；
 *   - 全程零写盘（不写 flow-state / tasks.md / flow-state 无字段变化）；预检不替代任何原门。
 *
 * 分项（id）：
 *   - spec-approval      : spec 断点未批准 / micro 升档待确认（含 rejected）；非阻断场景不产出
 *   - validity-drift     : v3 审批有效性漂移（同源 evaluateSpecValidity；spec_not_approved/rejected 归 spec-approval 不重复）
 *   - tasks-incomplete   : 非 micro 且 tasks.md 仍有未勾任务（按「自动勾选模拟」后的预测文本判定，不写盘）
 *   - sentinel-evidence  : 非 micro 且全勾但有零完成证据任务（detectFakeCheckCompletion，四通道同源）
 *   - acceptance         : 验收门缺失（acceptanceRequired 同源谓词；本轮未带 --acceptance）
 *   - dirty-gap / orphan-face / micro-out-of-scope : 由 collectFacePreflightBlockers 复用 collectCloseoutPreflight
 *     （仅当已收集到 ≥1 项便宜阻断时调用方才会调用——无阻断时零 ownership 解析成本，保持 P1-10 契约）
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runtimeStatePath } from './runtime-paths.js'
import { sharedCommitLogText } from './flow-snapshot.js'
import { acceptanceRequired, collectCloseoutPreflight } from './flow-preflight.js'
import { detectFakeCheckCompletion } from './sentinel-assertions.js'
import { tickTasksMd } from './task-tick.js'

const OPEN_TASK_LINE_RE = /^[-*] \[( |x|X)\] (task-\d+)(?=:)/

function readLedgerAnchor(runtimeRoot, change) {
  try {
    const p = runtimeStatePath(runtimeRoot, `draft-ledger-${change}.json`)
    return JSON.parse(readFileSync(p, 'utf8'))?.anchor || null
  } catch { return null }
}

function readDesignQuestions(runtimeRoot, change) {
  try {
    const a = readLedgerAnchor(runtimeRoot, change)
    const secs = a?.designQuestions?.sections
    return Array.isArray(secs) ? secs : []
  } catch { return [] }
}

/** 从 tasksMd 文本解析未勾任务 id（与哨兵判集行锚同口径）。 */
function openTaskIds(tasksMd) {
  const out = []
  for (const line of String(tasksMd || '').split(/\r?\n/)) {
    const m = line.match(OPEN_TASK_LINE_RE)
    if (m && m[1] === ' ') out.push(m[2])
  }
  return out
}

/**
 * 收集 flow done 入口静态可判定阻断项（只读、失败各分项 fail-safe）。
 * @param {{ cwd: string, specBase: string, change: string, runtimeRoot: string, st: object, specApproved?: boolean, acceptance?: string|null, evidence?: string|null }} args
 * @returns {Promise<{ blockers: Array<{id: string, title: string, lines: string[], commands: string[]}> }>}
 */
export async function collectFlowDoneEntryBlockers({ cwd, specBase, change, runtimeRoot, st, specApproved = true, acceptance = null, evidence = null } = {}) {
  const blockers = []
  if (!st || typeof st !== 'object' || !change || !specBase) return { blockers }
  const changeDir = join(specBase, 'changes', change)
  const push = (b) => {
    if (b && b.id && !blockers.some((x) => x.id === b.id)) blockers.push(b)
  }

  // ── ① spec 断点未批准 / micro 升档待确认 ──
  try {
    if (specApproved === false && (st.doc_protocol === 'v3' || st.spec_rejected === true)) {
      const rejected = st.spec_rejected === true && !st.spec_rejected_superseded_at
      const esc = Boolean(st.escalated_from_micro)
      const lines = []
      const commands = []
      if (esc) {
        const e = st.escalation && typeof st.escalation === 'object' ? st.escalation : {}
        const stageLabel = e.stage === 'precheck' ? '前置判定' : (e.stage === 'final' ? '最终冻结复核' : (e.stage || '升档'))
        lines.push(`本变更由 micro 升档 v3（${stageLabel}${Array.isArray(e.reasons) && e.reasons.length ? `：${e.reasons.slice(0, 4).join('、')}` : ''}）——待用户确认升档与规格（spec 断点未批准${rejected ? '·用户已拒绝' : ''}）`)
        if (rejected) lines.push('⛔ 用户已拒绝升档——已停止（不自动归档、不伪造同意）；仅用户重新决定后才可显式重新确认')
        lines.push('恢复路径（按序，复制即用）：')
        lines.push(`① sillyspec flow verify-drafts --change ${change}（自查并补齐 design/requirements 待填项）`)
        lines.push(`② sillyspec flow approve --change ${change} --user-confirmed（用户确认升档与规格；agent 不得代批）`)
        lines.push(`③ sillyspec flow done --change ${change} --acceptance <self|agent|skip>（--scope 已自动转 design 文件变更清单；--verify 原验证项继续可用）`)
        commands.push(`sillyspec flow approve --change ${change} --user-confirmed`)
        commands.push(`sillyspec flow reject --change ${change} --reason <理由>`)
      } else {
        lines.push(`spec 断点未批准/已撤销${rejected ? '（用户已拒绝且未翻越）' : ''}——审批有效性先于所有缓存跳过，先补批准再重跑`)
        commands.push(`sillyspec flow approve --change ${change}`)
        commands.push(`sillyspec flow reject --change ${change} --reason <理由>`)
      }
      push({ id: 'spec-approval', title: esc ? 'micro 升档待确认 / spec 断点未批准' : 'spec 断点未批准', lines, commands })
    }
  } catch { /* fail-safe：不产出该项 */ }

  // ── ② v3 审批有效性漂移（只读同源 evaluateSpecValidity；spec_not_approved/rejected 归 ① 不重复） ──
  try {
    if (st.doc_protocol === 'v3') {
      const { evaluateSpecValidity } = await import('./flow-validity.js')
      const designQuestions = readDesignQuestions(runtimeRoot, change)
      const v = evaluateSpecValidity({ changeDir, change, st, cwd, designQuestions })
      if (v && v.current && v.current.valid === false) {
        const drift = (v.current.reasons || []).filter((r) => r.code !== 'spec_not_approved' && r.code !== 'spec_rejected')
        if (drift.length > 0) {
          const microExempt = st.mode === 'micro' && !st.escalated_from_micro
          push({
            id: 'validity-drift',
            title: 'v3 审批有效性前置门：spec 基线漂移（只读判定阻断）',
            lines: drift.map((r) => `${r.detail}（${r.code}）`),
            commands: [microExempt
              ? `sillyspec flow start --change ${change}` + '（micro 免审批：重锚基线后重跑 flow done）'
              : `sillyspec flow approve --change ${change}${st.escalated_from_micro ? ' --user-confirmed' : ''}`],
          })
        }
      }
    }
  } catch { /* fail-safe */ }

  // ── ③ tasks 未全勾 / ④ 任务零证据（同哨兵口径：仅非 micro；baseline 缺/git 不可用 → fail-open 跳过） ──
  try {
    if (st.mode !== 'micro') {
      const tasksPath = join(changeDir, 'tasks.md')
      if (existsSync(tasksPath)) {
        let tasksMd = readFileSync(tasksPath, 'utf8')
        const rawLog = st.baseline_commit ? sharedCommitLogText(cwd, `${st.baseline_commit}..HEAD`, { trim: true }) : null
        if (typeof rawLog === 'string') {
          const { parseCommitLog, partitionCommitsByOwnership, changesDirPrefixFor } = await import('./foreign-declared.js')
          const { pairTaskTokensToChange } = await import('./sentinel-assertions.js')
          const changesDirPrefix = changesDirPrefixFor(cwd, specBase)
          const { own } = partitionCommitsByOwnership(parseCommitLog(rawLog), change, changesDirPrefix)
          // 自动勾选模拟（与哨兵段前 autoTick 同口径，仅内存字符串不改盘）：有证据未勾 → 预测翻格后再判
          const evidenced = new Set()
          for (const c of own) for (const t of pairTaskTokensToChange(c, change, changesDirPrefix)) evidenced.add(t)
          if (evidenced.size > 0) {
            for (const id of evidenced) {
              const r = tickTasksMd({ tasksMd, taskId: id })
              if (r.kind === 'ticked') tasksMd = r.tasksMd
            }
          }
          const sent = detectFakeCheckCompletion({ changeDir, tasksMd, commits: own, opts: { changesDirPrefix } })
          if (sent.status === 'none' && sent.claimTotal > 0 && sent.checked < sent.claimTotal) {
            const open = openTaskIds(tasksMd)
            push({
              id: 'tasks-incomplete',
              title: `tasks 未全勾（${sent.checked}/${sent.claimTotal}）`,
              lines: [open.length > 0 ? `未勾任务：${open.join('、')}（完成一件勾一格；每格勾选需对应提交证据：token / review.json / task-evidence）` : '存在未勾任务行'],
              commands: open.map((id) => `sillyspec task tick --change ${change} --task ${id}`),
            })
          }
          // 已勾任务零证据：全勾 → sent=missing；未全勾 → 对「已勾子集」同函数再判一次（全勾硬门过后哨兵将拦的那些格）
          let missingEvidence = []
          let sentTotal = sent.claimTotal
          if (sent.status === 'fake') {
            missingEvidence = Array.isArray(sent.missing) ? sent.missing.filter(Boolean) : []
          } else if (sent.claimTotal > 0 && sent.checked > 0) {
            const checkedMd = tasksMd.split(/\r?\n/).filter((l) => /^[-*] \[[xX]\] task-\d+(?=:)/.test(l)).join('\n')
            if (checkedMd) {
              const ck = detectFakeCheckCompletion({ changeDir, tasksMd: checkedMd, commits: own, opts: { changesDirPrefix } })
              if (ck.status === 'fake' && Array.isArray(ck.missing) && ck.missing.length > 0) {
                missingEvidence = ck.missing.filter(Boolean)
                sentTotal = ck.claimTotal
              }
            }
          }
          if (missingEvidence.length > 0) {
            push({
              id: 'sentinel-evidence',
              title: `哨兵：${missingEvidence.length} 个已勾任务零完成证据（${missingEvidence.join('、')}）`,
              lines: [`已勾任务（${sentTotal} 格判集）中 ${missingEvidence.length} 格无完成证据：baseline..HEAD 内归属本变更的提交无配对交付标记、无 review.json、无 task-evidence.jsonl 有效证据`],
              commands: missingEvidence.map((id) => `sillyspec task tick --change ${change} --task ${id} --evidence "<说明或 @证据路径>"`),
            })
          }
        }
      }
    }
  } catch { /* fail-safe */ }

  // ── ⑤ 验收门缺失（同源谓词 acceptanceRequired；本轮未带 --acceptance 才判） ──
  try {
    if (acceptance == null) {
      const anchor = readLedgerAnchor(runtimeRoot, change)
      const designExists = existsSync(join(changeDir, 'design.md'))
      const turbo = st.turbo === true && st.tier !== 'thick'
      if (acceptanceRequired({ st, anchor, turbo, designExists })) {
        push({
          id: 'acceptance',
          title: '验收清单未记录（验收门）',
          lines: ['收口前把「入口 × 预期行为」清单交用户验收——三选一后带 --acceptance 重跑'],
          commands: [
            `sillyspec flow done --change ${change} --acceptance self`,
            `sillyspec flow done --change ${change} --acceptance agent --evidence <证据路径>`,
            `sillyspec flow done --change ${change} --acceptance skip`,
          ],
        })
      }
    }
  } catch { /* fail-safe */ }

  return { blockers }
}

/**
 * 把既有收口预检（collectCloseoutPreflight）的 findings 转成入口并列阻断项（dirty-gap / orphan-face / micro-out-of-scope）。
 * 仅供 flow.js 在「入口便宜预检已收集到 ≥1 项阻断」时调用——避免无阻断时提前付 ownership 解析成本（P1-10）。
 * 只读（collectCloseoutPreflight 自身零写盘）。异常 fail-safe 返回空数组。
 */
export async function collectFacePreflightBlockers({ cwd, specBase, change, st, freezeDirty = false, acceptDirtyGap = false, acceptOrphanFace = false, turbo = false, anchor = null, designExists = false, validity = undefined } = {}) {
  const out = []
  try {
    const pre = await collectCloseoutPreflight({ cwd, specBase, change, st, freezeDirty, acceptDirtyGap, acceptOrphanFace, turbo, anchor, designExists, validity })
    for (const f of (pre && Array.isArray(pre.findings) ? pre.findings : [])) {
      try {
        if (f.id === 'dirty-gap') {
          const files = Array.isArray(f.files) ? f.files : []
          const q = (p) => (/\s/.test(p) ? `"${p}"` : p)
          const dgLines = [
            `缺口文件：${files.slice(0, 5).join('、')}${files.length > 5 ? ' 等' : ''}`,
            '三选一：--accept-dirty-gap 接受缺口留痕 / --freeze-dirty 全量并入冻结面 / 先按显式 pathspec 提交这些文件后重跑',
          ]
          if (files.length > 0 && files.length <= 20) {
            const list = files.map(q).join(' ')
            dgLines.push('📋 ③ 现成命令（pathspec=上述缺口文件全集，复制即用；消息请自拟）：')
            dgLines.push(`git add -- ${list}`)
            dgLines.push(`git commit -m "<交付概括> (${change})" -- ${list}`)
          }
          out.push({
            id: 'dirty-gap',
            title: `${f.count} 个未提交交付文件未入冻结面（共享主仓无法归属）`,
            lines: dgLines,
            commands: [
              `sillyspec flow done --change ${change} --accept-dirty-gap`,
              `sillyspec flow done --change ${change} --freeze-dirty`,
            ],
          })
        } else if (f.id === 'orphan-face') {
          out.push({
            id: 'orphan-face',
            title: `会话专属 worktree 存在冻结面外交付改动（${f.count} 个文件）`,
            lines: [`涉及提交：${(f.commits || []).slice(0, 5).join('、')}`, '先 git rebase/cherry-pick 到 HEAD 或确认放弃后重跑'],
            commands: [`sillyspec flow done --change ${change} --accept-orphan-face`],
          })
        } else if (f.id === 'micro-out-of-scope') {
          out.push({
            id: 'micro-out-of-scope',
            title: `micro 越界：${f.count} 个实际交付文件在 micro_anchor.scope 声明范围外`,
            lines: [`越界文件：${(f.files || []).slice(0, 5).join('、')}${(f.files || []).length > 5 ? ' 等' : ''}`, '重跑 flow done 将自动升档 v3（升档不可逆）；升档后补 design「文件变更清单」并 flow approve --user-confirmed'],
            commands: [`sillyspec flow approve --change ${change} --user-confirmed`],
          })
        }
        /* acceptance finding 与 collectFlowDoneEntryBlockers 的 ⑤ 同谓词同项——不重复产出 */
      } catch { /* 单项转换异常跳过 */ }
    }
  } catch { /* fail-safe：面预检异常不阻断 */ }
  return out
}

/**
 * 渲染入口并列前置检查阻断清单（≥2 项时由 flow.js 一次性输出）。
 * @param {{ change: string, blockers: Array<{id: string, title: string, lines?: string[], commands?: string[]}> }} args
 * @returns {string[]}
 */
export function renderFlowDoneEntryBlockers({ change, blockers } = {}) {
  const list = Array.isArray(blockers) ? blockers : []
  const lines = []
  lines.push(`⛔ flow done 入口前置检查未过——${list.length} 项阻断同时存在（一次列全；处置后重跑同一条命令从断点续）：`)
  list.forEach((b, i) => {
    lines.push(`   ▸ [${i + 1}/${list.length}] ${b.title || b.id}`)
    for (const l of (Array.isArray(b.lines) ? b.lines : [])) lines.push(`       ${l}`)
    const cmds = Array.isArray(b.commands) ? b.commands.filter(Boolean) : []
    if (cmds.length > 0) {
      lines.push('       🔧 修复命令（复制即用）：')
      for (const c of cmds) lines.push(`          ${c}`)
    }
  })
  lines.push(`   幂等：处置后再跑 sillyspec flow done --change ${change}——已完成子步自动跳过；未处置项由原门兜底阻断`)
  return lines
}

export default { collectFlowDoneEntryBlockers, collectFacePreflightBlockers, renderFlowDoneEntryBlockers }
