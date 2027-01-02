/**
 * tick-commit-hint.js — task tick 提交提示的仓跟踪/忽略感知（2026-12-30-cli-tick-hint-and-review-prompt-slim FR-01）。
 *
 * 背景（logs 562 / 收口调查）：task tick 无论仓形态都打印含 tasks.md 与 task-ticks.jsonl 的
 * git add/commit 示例；在 .gitignore 仓里两条路径均被忽略 → 照抄必失败（paths are ignored），
 * 且与相邻「禁止 git add 被忽略路径」的提示自相矛盾。本模块按实际跟踪态与忽略规则生成唯一
 * 可执行提示：已跟踪后加忽略仍可常规更新；仅一条可入库只给该条；均不可入库时不输出含被忽略
 * 路径的命令、不建议 git add -f 或改 .gitignore；保留任务证据与逐项勾选要求。
 *
 * 纯逻辑 + git 执行缝（gitRun 可注入）；git 不可用/非 git 仓 fail-safe 回退旧双路径提示。
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { relative } from 'node:path'

function defaultGitRun(cwd, args) {
  try {
    return { ok: true, out: execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000, windowsHide: true }) }
  } catch (e) {
    return { ok: false, status: typeof e?.status === 'number' ? e.status : null, out: String(e?.stdout || ''), err: String(e?.stderr || '') }
  }
}

function toRel(cwd, p) {
  try {
    const r = relative(cwd, p)
    return (r && !r.startsWith('..') ? r : p).replace(/\\/g, '/')
  } catch { return String(p).replace(/\\/g, '/') }
}

/**
 * 单路径跟踪/忽略分类。
 * @returns {{ path: string, rel: string, tracked: boolean|null, ignored: boolean|null, committable: boolean, note: string|null }}
 */
export function classifyRepoPath({ cwd, path, gitRun = defaultGitRun } = {}) {
  const trackedRes = gitRun(cwd, ['ls-files', '--error-unmatch', '--', path])
  const tracked = trackedRes.ok ? true : false
  const ignRes = gitRun(cwd, ['check-ignore', '-q', '--', path])
  // check-ignore: exit 0 = ignored；exit 1 = not ignored；其它 = 未知
  const ignored = ignRes.ok ? true : (ignRes.status === 1 ? false : null)
  let committable
  let note = null
  if (tracked) {
    committable = true
    if (ignored) note = 'tracked-ignored'
  } else if (ignored === false) {
    committable = true
  } else {
    committable = false
    if (ignored === true) note = 'ignored-untracked'
    else note = 'unknown'
  }
  return { path: String(path), rel: toRel(cwd, path), tracked, ignored, committable, note }
}

/**
 * 解析 task tick 的证据路径可入库集合。
 * @returns {{ fallback: boolean, entries: Array, committableEvidence: string[], blockedEvidence: string[], trackedIgnored: string[] }}
 */
export function resolveTickCommitHint({ cwd, tasksPath, sidecarPath, gitRun = defaultGitRun } = {}) {
  const inside = gitRun(cwd, ['rev-parse', '--is-inside-work-tree'])
  if (!inside.ok || String(inside.out || '').trim() !== 'true') {
    // 非 git 仓 / git 不可用：回退旧提示（不误判忽略；既有行为兼容）
    const entries = [
      { path: String(tasksPath), rel: toRel(cwd, tasksPath), role: 'tasks', tracked: null, ignored: null, committable: true, note: 'fallback' },
      { path: String(sidecarPath), rel: toRel(cwd, sidecarPath), role: 'sidecar', tracked: null, ignored: null, committable: true, note: 'fallback' },
    ]
    return { fallback: true, entries, committableEvidence: entries.map((e) => e.rel), blockedEvidence: [], trackedIgnored: [] }
  }
  const entries = []
  const sidecarExists = Boolean(sidecarPath) && existsSync(sidecarPath)
  const list = [{ role: 'tasks', path: tasksPath }]
  if (sidecarExists) list.push({ role: 'sidecar', path: sidecarPath })
  for (const it of list) {
    const c = classifyRepoPath({ cwd, path: it.path, gitRun })
    entries.push({ ...c, role: it.role })
  }
  const committableEvidence = entries.filter((e) => e.committable).map((e) => e.rel)
  const blockedEvidence = entries.filter((e) => !e.committable).map((e) => e.rel)
  const trackedIgnored = entries.filter((e) => e.note === 'tracked-ignored').map((e) => e.rel)
  return { fallback: false, entries, committableEvidence, blockedEvidence, trackedIgnored }
}

/**
 * 渲染唯一可执行提交提示（纯函数）。保留任务证据与逐项勾选要求。
 * @returns {{ lines: string[], addCommand: string|null, commitCommand: string|null, evidenceAdvice: string|null, tasksCommittable: boolean }}
 */
export function renderTickCommitHint({ hint, deliverable = '<交付文件…>', changeName = '<变更名>', taskId = 'task-NN', hasDeliverableCandidate = false } = {}) {
  const h = hint || { fallback: true, committableEvidence: [], blockedEvidence: [], trackedIgnored: [], entries: [] }
  const tasksEntry = (h.entries || []).find((e) => e.role === 'tasks')
  const tasksCommittable = tasksEntry ? tasksEntry.committable !== false : true
  const committable = Array.isArray(h.committableEvidence) ? h.committableEvidence : []
  const blocked = Array.isArray(h.blockedEvidence) ? h.blockedEvidence : []
  const msg = `(${changeName} ${taskId})`
  const lines = [`📦 勾选随交付入库（逐项勾选 + 任务证据；add 与 commit 用同一份 pathspec）：`]
  let addCommand = null
  let commitCommand = null
  let evidenceAdvice = null
  // 无候选交付时保留 <交付文件…> 占位符（2026-12-03-closeout-guidance-polish FR-02 旧契约：空/超限退回
  // 占位符；2026-12-30-cli-tick-hint-and-review-prompt-slim 跟踪/忽略感知不得丢占位符形态）。
  const deliverablePathspec = hasDeliverableCandidate ? deliverable : '<交付文件…>'

  if (h.fallback) {
    addCommand = `git add -- ${deliverable} ${committable.join(' ')}`
    commitCommand = `git commit -m "<本任务交付概括> ${msg}" -- ${deliverable} ${committable.join(' ')}`
    lines.push(`   ${addCommand}`)
    lines.push(`   ${commitCommand}`)
    return { lines, addCommand, commitCommand, evidenceAdvice, tasksCommittable }
  }

  if (committable.length > 0) {
    const pathspec = [deliverablePathspec, ...committable].filter(Boolean).join(' ')
    addCommand = `git add -- ${pathspec}`
    commitCommand = `git commit -m "<本任务交付概括> ${msg}" -- ${pathspec}`
    lines.push(`   ${addCommand}`)
    lines.push(`   ${commitCommand}`)
    if (blocked.length > 0) {
      lines.push(`   ℹ️ 未纳入 pathspec（被 git 忽略且未跟踪，不入库）：${blocked.join('、')}——其证据改由交付提交消息 ${msg} / review.json / 侧车留痕承担`)
    }
    if (Array.isArray(h.trackedIgnored) && h.trackedIgnored.length > 0) {
      lines.push(`   ℹ️ 已跟踪路径即使命中忽略规则仍按常规 git add 更新（无需 -f）：${h.trackedIgnored.join('、')}`)
    }
  } else {
    // 证据路径全不可入库：绝不输出含被忽略路径的 add/commit，也不建议 -f / 改 gitignore
    // P1-15：证据方式清单补 --evidence 文本证据通道（task-evidence.jsonl，哨兵有效非空证据通道之一）
    evidenceAdvice = `任务证据可达方式：交付提交消息带 ${msg}（提交交付文件），或 sillyspec task tick --change ${changeName} --task ${taskId} --evidence "<说明或 @路径>" 补录文本证据，或产出 review.json；逐项勾选已记 task-ticks.jsonl 侧车（不入库）`
    if (hasDeliverableCandidate && deliverablePathspec) {
      addCommand = `git add -- ${deliverablePathspec}`
      commitCommand = `git commit -m "<本任务交付概括> ${msg}" -- ${deliverablePathspec}`
      lines.push(`   ${addCommand}`)
      lines.push(`   ${commitCommand}`)
    }
    lines.push(`   ⚠️ 勾选证据路径均被 git 忽略且未跟踪（${blocked.join('、') || 'tasks.md / task-ticks.jsonl'}）——不输出含被忽略路径的 git add/commit，禁止 git add -f 强加忽略路径或改 .gitignore`)
    lines.push(`   ${evidenceAdvice}`)
  }
  return { lines, addCommand, commitCommand, evidenceAdvice, tasksCommittable }
}
